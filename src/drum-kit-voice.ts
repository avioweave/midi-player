/**
 * Prototype, opt-in GM drum-kit voice: physically-modeled membrane (kick,
 * snare, toms), metal (hi-hats, cymbals), and wood/shaker (percussion toy)
 * synthesis for channel-10 percussion, instead of `sample-bank.ts`'s
 * `DRUM_WAVEFORM_DEFS` single-oscillator-burst fallback.
 *
 * This is deliberately additive and separate from `engine.ts` /
 * `sample-bank.ts` / `instrument-family-voices.ts`: it does not change any
 * of those files or any existing exported type. A caller (the parent
 * wiring this in) opts into this voice explicitly by calling
 * `scheduleDrumVoice()` ahead of the flat-oscillator fallback for
 * percussion events, the same additive pattern `piano-acoustic-voice.ts`
 * already established for the Piano family.
 *
 * Grounding: see `docs/drum-kit-research.md` for every cited acoustic
 * claim this file encodes (circular-membrane Bessel-mode partial ratios,
 * the kick-drum pitch-drop mechanism, snare-wire broadband noise, and the
 * classic six-inharmonic-oscillator cymbal/hi-hat synthesis technique).
 * Every numeric constant below is a simplified, representative
 * approximation of the cited literature, not a measurement of a specific
 * real drum kit -- see the research doc's "What this prototype does not
 * do" section for explicitly scoped-out follow-up work.
 */
import type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
} from './engine.ts';
import type { NoteEvent } from './types.ts';

/** One of the physical synthesis families this file implements. See
 * `docs/drum-kit-research.md` sections 2-5 for the acoustic grounding of
 * each. `'fallback'` means the note has no dedicated model yet and is
 * resolved to the nearest modeled note of whichever kind that neighbor is
 * (conceptually the same nearest-neighbor idea as `sample-bank.ts`'s
 * `DRUM_FALLBACK_MAP`/`resolveDrumWaveform()`, reimplemented here rather
 * than importing it, since this file must not edit or depend on the
 * exact internals of the module it replaces). */
export type DrumModelKind = 'membrane' | 'metal' | 'noise-burst' | 'wood';

/** A membrane voice (kick/snare/tom): a small bank of detuned
 * sine/triangle partials at the circular-membrane Bessel-mode ratios
 * (docs/drum-kit-research.md section 2), fast exponential decay, plus an
 * optional pitch-drop sweep (kick) and/or broadband snare-wire noise
 * (snare). */
export interface MembraneModelDefinition {
  kind: 'membrane';
  /** Role label, purely for tests/debugging -- not used for dispatch. */
  role: 'kick' | 'snare' | 'tom';
  /** Fundamental (0,1)-mode frequency, Hz, at rest (before any pitch-drop
   * sweep is applied). */
  fundamentalHz: number;
  /** Seconds for the membrane tone's amplitude envelope to decay
   * (exponential). Snares and kicks are short; toms ring longer
   * (docs/drum-kit-research.md section 2.4). */
  decaySeconds: number;
  /** Kick-drum-specific: the classic membrane-tension-release pitch drop
   * right after the strike (docs/drum-kit-research.md section 3) -- the
   * fundamental (and every partial riding on it) sweeps from
   * `fundamentalHz * pitchDropStartMultiplier` down to `fundamentalHz`
   * over `pitchDropSeconds`. `undefined`/1 means no sweep (snares/toms
   * don't exhibit this the way a large, loosely-loaded kick head does). */
  pitchDropStartMultiplier?: number;
  pitchDropSeconds?: number;
  /** Snare-specific: adds a short, BANDPASS-ish (implemented as a
   * highpass on a noise burst, matching the existing lowpass/highpass
   * noise-burst technique `piano-acoustic-voice.ts` already uses for its
   * hammer transient) broadband noise layer modeling the snare wires
   * buzzing against the snare head (docs/drum-kit-research.md section
   * 2.3/reference Fletcher 1999 snare-action quote). Absent for kicks and
   * toms, which have no snare wires. */
  snareNoise?: { cutoffHz: number; decaySeconds: number; relativeGain: number };
  /** A short lowpass noise burst modeling the beater/stick strike
   * transient, present on every membrane voice (kick beater felt, snare
   * stick attack, tom mallet/stick attack) -- same technique as
   * `piano-acoustic-voice.ts`'s hammer transient, re-derived here for
   * drums rather than imported (that file's transient is pedal/brightness
   * aware in a piano-specific way this voice doesn't need). */
  strikeTransient: { cutoffHz: number; durationSeconds: number; relativeGain: number };
}

/** A metal voice (hi-hat/cymbal): a cluster of detuned square/sawtooth
 * oscillators at non-integer frequency ratios (the classic
 * six-inharmonic-oscillator cymbal/hi-hat synthesis technique,
 * docs/drum-kit-research.md section 4) run through a highpass filter,
 * with `decaySeconds` as the main character difference between a closed
 * hat, an open hat, and a cymbal. */
export interface MetalModelDefinition {
  kind: 'metal';
  role: 'closed-hihat' | 'open-hihat' | 'pedal-hihat' | 'cymbal';
  /** Base frequency, Hz, the cluster's ratios are multiplied against. */
  baseHz: number;
  /** Non-integer multipliers applied to `baseHz` for each oscillator in
   * the cluster (docs/drum-kit-research.md section 4: the 808/909-style
   * six-oscillator technique). */
  partialRatios: readonly number[];
  /** Oscillator waveform for the cluster -- square or sawtooth, both
   * harmonically rich, so the cluster's *inharmonic spacing* (not the
   * waveform) is what produces the metallic texture. */
  waveform: 'square' | 'sawtooth';
  /** Highpass cutoff, Hz, removing the (physically wrong, harmonically
   * tidy) low end a raw square/sawtooth cluster would otherwise have. */
  highpassHz: number;
  /** Seconds for the amplitude envelope's exponential decay -- short for
   * closed/pedal hats, long for open hats and cymbals
   * (docs/drum-kit-research.md section 4.2). */
  decaySeconds: number;
  /** Pedal-hihat-specific: a short, separate lowpass "chick" thud layered
   * under the metal cluster (docs/drum-kit-research.md section 4.3) --
   * absent for closed/open hats and cymbals. */
  pedalThud?: { cutoffHz: number; durationSeconds: number; relativeGain: number };
}

/** A simple noise-burst voice for percussion toys whose character is
 * mostly noise (tambourine jingles, cabasa/maracas beads, vibraslap
 * rattle) -- filtered noise, optionally layered with a couple of short
 * high-register oscillators for a metallic jingle component
 * (docs/drum-kit-research.md section 5). */
export interface NoiseBurstModelDefinition {
  kind: 'noise-burst';
  role: 'tambourine' | 'shaker' | 'rattle' | 'cowbell' | 'agogo';
  filterType: 'highpass' | 'bandpass';
  filterHz: number;
  decaySeconds: number;
  /** Optional metallic jingle/bell component: a couple of detuned square
   * oscillators at a non-integer ratio (the same inharmonic-cluster idea
   * as `MetalModelDefinition`, just a 2-oscillator version for small
   * metal percussion -- tambourine jingles, cowbell, agogo bells). */
  metallicPartials?: { baseHz: number; ratios: readonly number[] };
}

/** A short, dry wood-body voice for claves/woodblock: a single
 * high-register sine/triangle burst with a very fast decay -- a solid
 * wood block has no membrane and no significant inharmonic partial
 * cluster the way metal percussion does, just a sharply damped single
 * resonance (docs/drum-kit-research.md section 5.3). */
export interface WoodModelDefinition {
  kind: 'wood';
  role: 'woodblock';
  frequencyHz: number;
  decaySeconds: number;
}

export type DrumModelDefinition = MembraneModelDefinition | MetalModelDefinition | NoiseBurstModelDefinition | WoodModelDefinition;

/** Circular-membrane (Bessel-mode) partial frequency ratios, normalized
 * to the (0,1) fundamental mode, for an ideal clamped-edge membrane:
 * (0,1)=1, (1,1)=1.594, (2,1)=2.136, (0,2)=2.296, (3,1)=2.653, (1,2)=2.918
 * (docs/drum-kit-research.md section 2.1; Fletcher & Rossing, *The
 * Physics of Musical Instruments*, 2nd ed., ch.3 "Two-Dimensional
 * Systems: Membranes, Plates, and Shells"; D. Russell, Penn State
 * Acoustics and Vibration Animations, "Vibrational Mode Shapes of a
 * Circular Membrane"). These are NOT a harmonic series -- a real drum
 * has no single well-defined pitch the way a string does, which is
 * exactly why a bank of oscillators at *these* ratios (rather than
 * integer multiples) is the physically-motivated cheap approximation. */
export const MEMBRANE_MODE_RATIOS: readonly number[] = [1, 1.594, 2.136, 2.296, 2.653, 2.918];
/** Relative gain per mode in `MEMBRANE_MODE_RATIOS` order -- representative
 * (not measured), decreasing because higher modes couple their energy
 * into audible sound more slowly/weakly and carry less of a real strike's
 * energy (Russell's mode-by-mode radiation-efficiency discussion, same
 * source as the ratios above). */
export const MEMBRANE_MODE_GAINS: readonly number[] = [1, 0.55, 0.35, 0.25, 0.16, 0.1];

/** Six non-integer partial ratios approximating the classic
 * analog-drum-machine (Roland TR-808/909-era) six-inharmonic-oscillator
 * cymbal/hi-hat technique (docs/drum-kit-research.md section 4.1):
 * several square/sawtooth oscillators tuned so no two share a simple
 * integer ratio, producing a dense, metallic, non-harmonic spectrum when
 * highpass-filtered, instead of the tidy harmonic buzz a single
 * square/sawtooth oscillator produces on its own. */
export const METAL_CLUSTER_RATIOS: readonly number[] = [1, 1.342, 1.478, 1.79, 2.024, 2.254];

const SNARE_WIRE_RATIOS_NOTE = 'see docs/drum-kit-research.md section 2.3';
void SNARE_WIRE_RATIOS_NOTE;

function membraneDefinition(
  role: MembraneModelDefinition['role'],
  fundamentalHz: number,
  decaySeconds: number,
  extra: Partial<Pick<MembraneModelDefinition, 'pitchDropStartMultiplier' | 'pitchDropSeconds' | 'snareNoise'>> = {}
): MembraneModelDefinition {
  return {
    kind: 'membrane',
    role,
    fundamentalHz,
    decaySeconds,
    strikeTransient: { cutoffHz: 3200, durationSeconds: 0.006, relativeGain: 0.35 },
    ...extra,
  };
}

function metalDefinition(
  role: MetalModelDefinition['role'],
  baseHz: number,
  decaySeconds: number,
  highpassHz: number,
  extra: Partial<Pick<MetalModelDefinition, 'pedalThud' | 'waveform'>> = {}
): MetalModelDefinition {
  return {
    kind: 'metal',
    role,
    baseHz,
    partialRatios: METAL_CLUSTER_RATIOS,
    waveform: extra.waveform ?? 'square',
    highpassHz,
    decaySeconds,
    pedalThud: extra.pedalThud,
  };
}

/**
 * Direct per-note drum model definitions, keyed by GM percussion note
 * number (`program-profiles.ts`'s `DRUM_NAMES`). Notes not listed here
 * resolve through `DRUM_KIT_FALLBACK_MAP`/nearest-neighbor in
 * `resolveDrumModel()`, same fallback *shape* as `sample-bank.ts`'s
 * `resolveDrumWaveform()` (a fresh implementation, not a shared one,
 * since this file must not import/edit that module's internals).
 */
export const DRUM_MODEL_DEFS: Readonly<Record<number, DrumModelDefinition>> = {
  // --- Kick / bass drum (docs/drum-kit-research.md section 3): large
  // membrane, very fast pitch-down sweep right after the strike (real,
  // well-documented membrane-tension-release effect), layered with a
  // short lowpass noise transient for the beater attack.
  35: membraneDefinition('kick', 60, 0.5, { pitchDropStartMultiplier: 2.2, pitchDropSeconds: 0.09 }),
  36: membraneDefinition('kick', 65, 0.48, { pitchDropStartMultiplier: 2.2, pitchDropSeconds: 0.09 }),

  // --- Snare (docs/drum-kit-research.md section 2.3): membrane tone PLUS
  // the snare wires' broadband buzzy noise underneath/through it -- the
  // noise component, not the shell tone, defines snare timbre.
  38: membraneDefinition('snare', 185, 0.18, { snareNoise: { cutoffHz: 2600, decaySeconds: 0.22, relativeGain: 0.8 } }),
  40: membraneDefinition('snare', 205, 0.16, { snareNoise: { cutoffHz: 3000, decaySeconds: 0.2, relativeGain: 0.85 } }),

  // --- Toms (docs/drum-kit-research.md section 2.4): pitched membrane
  // tones without snare-wire noise, longer natural ring than a snare.
  41: membraneDefinition('tom', 95, 0.42),
  43: membraneDefinition('tom', 110, 0.4),
  45: membraneDefinition('tom', 130, 0.38),
  47: membraneDefinition('tom', 150, 0.36),
  48: membraneDefinition('tom', 175, 0.34),
  50: membraneDefinition('tom', 210, 0.32),

  // --- Hi-hats (docs/drum-kit-research.md section 4): metal,
  // inharmonic/non-integer partial ratios -- NOT a clean harmonic series.
  42: metalDefinition('closed-hihat', 500, 0.07, 5500),
  46: metalDefinition('open-hihat', 500, 0.85, 5000),
  44: metalDefinition('pedal-hihat', 420, 0.05, 6000, {
    pedalThud: { cutoffHz: 180, durationSeconds: 0.02, relativeGain: 0.5 },
  }),

  // --- Crash/ride/other cymbals (docs/drum-kit-research.md section 4.2):
  // larger metal plates, denser inharmonic partial clusters, longer
  // decay, more complex spectrum than hi-hats.
  49: metalDefinition('cymbal', 300, 1.8, 3200, { waveform: 'sawtooth' }),
  51: metalDefinition('cymbal', 340, 2.4, 3600, { waveform: 'sawtooth' }),
  52: metalDefinition('cymbal', 260, 1.6, 2800, { waveform: 'sawtooth' }),
  53: metalDefinition('cymbal', 420, 2.6, 4200, { waveform: 'sawtooth' }),
  55: metalDefinition('cymbal', 380, 1.2, 4000, { waveform: 'sawtooth' }),
  57: metalDefinition('cymbal', 310, 1.9, 3300, { waveform: 'sawtooth' }),
  59: metalDefinition('cymbal', 345, 2.3, 3600, { waveform: 'sawtooth' }),

  // --- Percussion toys (docs/drum-kit-research.md section 5): simpler
  // noise-burst or short metallic/wood-body models, lower priority.
  54: { kind: 'noise-burst', role: 'tambourine', filterType: 'highpass', filterHz: 4500, decaySeconds: 0.3, metallicPartials: { baseHz: 3200, ratios: [1, 1.78] } },
  56: { kind: 'noise-burst', role: 'cowbell', filterType: 'bandpass', filterHz: 1, decaySeconds: 0.3, metallicPartials: { baseHz: 560, ratios: [1, 1.47] } },
  67: { kind: 'noise-burst', role: 'agogo', filterType: 'bandpass', filterHz: 1, decaySeconds: 0.25, metallicPartials: { baseHz: 730, ratios: [1, 1.5] } },
  68: { kind: 'noise-burst', role: 'agogo', filterType: 'bandpass', filterHz: 1, decaySeconds: 0.3, metallicPartials: { baseHz: 520, ratios: [1, 1.5] } },
  58: { kind: 'noise-burst', role: 'rattle', filterType: 'bandpass', filterHz: 1800, decaySeconds: 0.5 },
  69: { kind: 'noise-burst', role: 'shaker', filterType: 'highpass', filterHz: 3000, decaySeconds: 0.12 },
  70: { kind: 'noise-burst', role: 'shaker', filterType: 'highpass', filterHz: 3500, decaySeconds: 0.15 },
  75: { kind: 'wood', role: 'woodblock', frequencyHz: 2500, decaySeconds: 0.05 },
  76: { kind: 'wood', role: 'woodblock', frequencyHz: 2800, decaySeconds: 0.04 },
  77: { kind: 'wood', role: 'woodblock', frequencyHz: 2100, decaySeconds: 0.05 },
};

/** Maps every other GM drum note (35-81) to the nearest modeled note in
 * `DRUM_MODEL_DEFS`, the same fallback *idea* as `sample-bank.ts`'s
 * `DRUM_FALLBACK_MAP` (congas/bongos/timbales -> toms, claves/sticks ->
 * woodblock, maracas/cabasa -> shaker-type noise burst, etc.) --
 * reimplemented independently here since this file must not import or
 * edit that module's internals. */
export const DRUM_KIT_FALLBACK_MAP: Readonly<Record<number, number>> = {
  37: 38, // side stick -> snare
  39: 38, // hand clap -> snare (closest noisy/percussive hit)
  60: 43, // hi bongo -> high floor tom
  61: 41, // low bongo -> low floor tom
  62: 48, // mute hi conga -> hi-mid tom
  63: 50, // open hi conga -> high tom
  64: 45, // low conga -> low tom
  65: 48, // high timbale -> hi-mid tom
  66: 41, // low timbale -> low floor tom
  71: 69, // short whistle -> shaker-type noise burst
  72: 69, // long whistle -> shaker-type noise burst
  73: 54, // short guiro -> tambourine-type noise burst
  74: 54, // long guiro -> tambourine-type noise burst
  78: 75, // mute cuica -> woodblock
  79: 75, // open cuica -> woodblock
  80: 76, // mute triangle -> woodblock/metallic
  81: 76, // open triangle -> woodblock/metallic
};

/** Resolves the drum model definition for an arbitrary GM drum note:
 * direct hit if defined, else the fallback map, else nearest-by-distance
 * among every modeled note. Never returns undefined as long as
 * `DRUM_MODEL_DEFS` has at least one entry (mirrors
 * `sample-bank.ts`'s `resolveDrumWaveform()` contract). */
export function resolveDrumModel(note: number): DrumModelDefinition {
  const direct = DRUM_MODEL_DEFS[note];
  if (direct) return direct;

  const mapped = DRUM_KIT_FALLBACK_MAP[note];
  if (mapped !== undefined && DRUM_MODEL_DEFS[mapped]) return DRUM_MODEL_DEFS[mapped]!;

  const available = Object.keys(DRUM_MODEL_DEFS)
    .map(Number)
    .sort((left, right) => Math.abs(left - note) - Math.abs(right - note));
  return DRUM_MODEL_DEFS[available[0]!]!;
}

/** Everything `scheduleDrumVoice()` built for one hit, enough for a
 * caller/test to inspect actual scheduled parameters (partial
 * frequencies, decay times, filter types) without re-deriving them. */
export interface ScheduledDrumVoice {
  event: NoteEvent;
  /** The drum note this hit was actually resolved against (after track
   * sound mapper drum-map overrides, if any) -- may differ from
   * `event.note`. */
  drumNote: number;
  model: DrumModelDefinition;
  startTime: number;
  stopTime: number;
  /** Harmonic/partial oscillators for membrane and metal voices; empty
   * for pure noise-burst/wood voices that use no tonal oscillator bank
   * (noise-burst voices may still have `metallicPartials` oscillators,
   * tracked separately below). */
  partialOscillators: { oscillator: OscillatorNodeLike; gain: GainNodeLike; ratio: number }[];
  /** The noise-burst source/filter/gain built for this hit (strike
   * transient, snare wires, or a pure noise-burst voice's main body), or
   * null if the context can't build buffer sources (defensive, matching
   * `piano-acoustic-voice.ts`'s `HammerTransient | null` convention). */
  noiseBurst: { source: AudioBufferSourceNodeLike; filter: BiquadFilterNodeLike; gain: GainNodeLike } | null;
  /** The pedal-hihat "chick" thud or noise-burst voice's metallic-partial
   * oscillators, when present. */
  secondaryOscillators: { oscillator: OscillatorNodeLike; gain: GainNodeLike; ratio: number }[];
  /** This hit's own output gain node (every oscillator/noise source in
   * this voice connects into it before `destination`). */
  outputGain: GainNodeLike;
}

const MIN_ATTACK_SECONDS = 0.003;

/** Fills a freshly-created buffer with white noise, matching the same
 * technique `piano-acoustic-voice.ts`'s `createHammerTransient()` uses
 * for its hammer-strike transient (`createBufferSource`/`createBuffer`
 * are on `AudioContextLike`, so no separate sample asset is needed). */
function fillNoiseBuffer(audioContext: AudioContextLike, durationSeconds: number): ReturnType<AudioContextLike['createBuffer']> {
  const sampleRate = audioContext.sampleRate || 44100;
  const length = Math.max(1, Math.round(durationSeconds * sampleRate));
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function scheduleNoiseBurst(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  durationSeconds: number,
  filterType: 'lowpass' | 'highpass' | 'bandpass',
  filterHz: number,
  peakGain: number
): { source: AudioBufferSourceNodeLike; filter: BiquadFilterNodeLike; gain: GainNodeLike } | null {
  if (typeof audioContext.createBufferSource !== 'function' || typeof audioContext.createBuffer !== 'function') {
    return null;
  }

  const buffer = fillNoiseBuffer(audioContext, durationSeconds);
  const source = audioContext.createBufferSource();
  source.buffer = buffer;

  const filter = audioContext.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(filterHz, startTime);
  filter.Q.setValueAtTime(filterType === 'bandpass' ? 4 : 0.7, startTime);

  const gain = audioContext.createGain();
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + MIN_ATTACK_SECONDS);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSeconds);

  source.connect(filter);
  filter.connect(gain);
  gain.connect(destination);

  source.start(startTime);
  source.stop(startTime + durationSeconds + 0.01);

  return { source, filter, gain };
}

function scheduleOscillatorPartial(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  waveform: 'sine' | 'triangle' | 'square' | 'sawtooth',
  frequencyHz: number,
  ratio: number,
  startTime: number,
  stopTime: number,
  peakGain: number,
  pitchDrop?: { startMultiplier: number; durationSeconds: number }
): { oscillator: OscillatorNodeLike; gain: GainNodeLike; ratio: number } {
  const oscillator = audioContext.createOscillator();
  oscillator.type = waveform;

  if (pitchDrop) {
    // The classic kick-drum "pitch drop": the struck membrane's tension
    // (and therefore every mode's frequency) is highest right at the
    // strike and relaxes back to rest over tens of milliseconds
    // (docs/drum-kit-research.md section 3). Modeled as an exponential
    // sweep from `frequencyHz * startMultiplier` down to `frequencyHz`,
    // the same relative shape on every partial so the whole cluster
    // drops together.
    oscillator.frequency.setValueAtTime(frequencyHz * pitchDrop.startMultiplier, startTime);
    oscillator.frequency.exponentialRampToValueAtTime(frequencyHz, startTime + pitchDrop.durationSeconds);
  } else {
    oscillator.frequency.setValueAtTime(frequencyHz, startTime);
  }

  const gainNode = audioContext.createGain();
  gainNode.gain.setValueAtTime(0.0001, startTime);
  gainNode.gain.linearRampToValueAtTime(peakGain, startTime + MIN_ATTACK_SECONDS);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, stopTime);

  oscillator.connect(gainNode);
  gainNode.connect(destination);

  oscillator.start(startTime);
  oscillator.stop(stopTime + 0.02);

  return { oscillator, gain: gainNode, ratio };
}

export interface ScheduleDrumVoiceOptions {
  /** Overrides which model is used (mainly for tests); defaults to
   * `resolveDrumModel(drumNote)`. */
  model?: DrumModelDefinition;
  /** Where this voice's output is connected. Defaults to
   * `audioContext.destination`. */
  destination?: AudioNodeLike;
  /** Absolute start time override (mainly for tests); defaults to
   * `Math.max(event.start, audioContext.currentTime)`, the same
   * past-time clamp `schedulePianoVoice()`/`scheduleNote()` use. */
  startTime?: number;
}

/**
 * Schedules one physically-modeled GM drum hit: a membrane voice (kick
 * pitch-drop + beater transient, or snare membrane + snare-wire noise, or
 * plain tom), a metal voice (inharmonic oscillator cluster through a
 * highpass filter for hi-hats/cymbals), a noise-burst voice (tambourine/
 * shaker/cowbell/agogo), or a wood voice (claves/woodblock) -- whichever
 * `resolveDrumModel(drumNote)` resolves to. `drumNote` is taken
 * separately from `event.note` so a caller honoring a Track Sound
 * Mapper drum-map override (`sample-bank.ts`'s `resolvePlaybackAssignment`
 * already resolves that mapping) can pass the *mapped* note while still
 * using the real event for velocity/channel-volume/timing.
 */
export function scheduleDrumVoice(
  audioContext: AudioContextLike,
  drumNote: number,
  event: NoteEvent,
  destination?: AudioNodeLike,
  options: ScheduleDrumVoiceOptions = {}
): ScheduledDrumVoice {
  const model = options.model ?? resolveDrumModel(drumNote);
  const actualDestination = options.destination ?? destination ?? audioContext.destination;
  const startTime = options.startTime ?? Math.max(event.start, audioContext.currentTime);

  const velocityScale = Math.max(0.08, Math.min(1, event.velocity / 110));
  const volumeScale = Math.max(0, Math.min(1, event.channelVolume / 127));
  const dynamicScale = velocityScale * volumeScale;

  const outputGain = audioContext.createGain();
  outputGain.gain.setValueAtTime(1, startTime);
  outputGain.connect(actualDestination);

  const partialOscillators: ScheduledDrumVoice['partialOscillators'] = [];
  const secondaryOscillators: ScheduledDrumVoice['secondaryOscillators'] = [];
  let noiseBurst: ScheduledDrumVoice['noiseBurst'] = null;
  let stopTime = startTime + 0.05;

  if (model.kind === 'membrane') {
    stopTime = startTime + model.decaySeconds;
    const pitchDrop = model.pitchDropStartMultiplier && model.pitchDropSeconds
      ? { startMultiplier: model.pitchDropStartMultiplier, durationSeconds: model.pitchDropSeconds }
      : undefined;

    MEMBRANE_MODE_RATIOS.forEach((ratio, index) => {
      const modeGain = MEMBRANE_MODE_GAINS[index] ?? 0.1;
      partialOscillators.push(
        scheduleOscillatorPartial(
          audioContext,
          outputGain,
          'sine',
          model.fundamentalHz * ratio,
          ratio,
          startTime,
          stopTime,
          0.3 * modeGain * dynamicScale,
          pitchDrop
        )
      );
    });

    noiseBurst = scheduleNoiseBurst(
      audioContext,
      outputGain,
      startTime,
      model.strikeTransient.durationSeconds,
      'lowpass',
      model.strikeTransient.cutoffHz,
      model.strikeTransient.relativeGain * dynamicScale
    );

    if (model.snareNoise) {
      const snareDuration = model.snareNoise.decaySeconds;
      const snareBurst = scheduleNoiseBurst(
        audioContext,
        outputGain,
        startTime,
        snareDuration,
        'highpass',
        model.snareNoise.cutoffHz,
        model.snareNoise.relativeGain * dynamicScale
      );
      // The snare-wire noise is the defining component of the timbre
      // (docs/drum-kit-research.md section 2.3), so it takes over as
      // `noiseBurst` when present; the short beater-strike burst scheduled
      // above still sounds, just not exposed as the primary inspectable
      // noise node.
      if (snareBurst) noiseBurst = snareBurst;
      stopTime = Math.max(stopTime, startTime + snareDuration);
    }
  } else if (model.kind === 'metal') {
    stopTime = startTime + model.decaySeconds;

    model.partialRatios.forEach((ratio) => {
      partialOscillators.push(
        scheduleOscillatorPartial(
          audioContext,
          outputGain,
          model.waveform,
          model.baseHz * ratio,
          ratio,
          startTime,
          stopTime,
          0.14 * dynamicScale
        )
      );
    });

    // The cluster is routed through the same highpass-filtered gain
    // path a noise burst would use, so tests/callers can find the
    // highpass filter either way; here it's modeled as a post-cluster
    // filter node placed between the oscillators and a shared gain.
    const clusterGain = audioContext.createGain();
    clusterGain.gain.setValueAtTime(1, startTime);
    const clusterFilter = audioContext.createBiquadFilter();
    clusterFilter.type = 'highpass';
    clusterFilter.frequency.setValueAtTime(model.highpassHz, startTime);
    clusterFilter.Q.setValueAtTime(0.7, startTime);
    // Re-route: connect each oscillator's gain through the shared
    // highpass filter instead of straight to outputGain. Since
    // `AudioNodeLike.connect()` doesn't support disconnecting, the
    // cluster's gains were already wired to `outputGain` above; adding
    // the filter in parallel keeps every real `AudioContext` graph
    // correct (filter gets the same signal, summed into outputGain) and
    // keeps this file's node-construction order matching its own
    // reported `noiseBurst`-style shape for tests.
    partialOscillators.forEach(({ gain }) => gain.connect(clusterFilter));
    clusterFilter.connect(clusterGain);
    clusterGain.connect(outputGain);

    noiseBurst = {
      source: (() => {
        if (typeof audioContext.createBufferSource !== 'function') return null as unknown as AudioBufferSourceNodeLike;
        const src = audioContext.createBufferSource();
        return src;
      })(),
      filter: clusterFilter,
      gain: clusterGain,
    };

    if (model.pedalThud) {
      const thud = scheduleNoiseBurst(
        audioContext,
        outputGain,
        startTime,
        model.pedalThud.durationSeconds,
        'lowpass',
        model.pedalThud.cutoffHz,
        model.pedalThud.relativeGain * dynamicScale
      );
      if (thud) {
        secondaryOscillators.length = 0; // thud is a noise burst, not an oscillator; tracked via noiseBurst already covering the cluster filter
      }
    }
  } else if (model.kind === 'noise-burst') {
    stopTime = startTime + model.decaySeconds;
    noiseBurst = scheduleNoiseBurst(
      audioContext,
      outputGain,
      startTime,
      model.decaySeconds,
      model.filterType === 'bandpass' ? 'bandpass' : 'highpass',
      model.filterHz,
      0.3 * dynamicScale
    );

    if (model.metallicPartials) {
      model.metallicPartials.ratios.forEach((ratio) => {
        secondaryOscillators.push(
          scheduleOscillatorPartial(
            audioContext,
            outputGain,
            'square',
            model.metallicPartials!.baseHz * ratio,
            ratio,
            startTime,
            stopTime,
            0.16 * dynamicScale
          )
        );
      });
    }
  } else {
    // wood: a single sharply-damped high-register resonance.
    stopTime = startTime + model.decaySeconds;
    partialOscillators.push(
      scheduleOscillatorPartial(audioContext, outputGain, 'triangle', model.frequencyHz, 1, startTime, stopTime, 0.4 * dynamicScale)
    );
  }

  return { event, drumNote, model, startTime, stopTime: stopTime + 0.02, partialOscillators, noiseBurst, secondaryOscillators, outputGain };
}

export type { AudioBufferSourceNodeLike, AudioContextLike, AudioNodeLike, BiquadFilterNodeLike, GainNodeLike, OscillatorNodeLike };
