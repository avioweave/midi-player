/**
 * Prototype, opt-in plucked-string voice: a shared, parameterized physical
 * model for fretted/plucked instruments (acoustic/electric guitar, electric
 * bass), following the same pattern as `piano-acoustic-voice.ts` but built
 * on a genuinely different excitation than the piano's felt-hammer strike.
 *
 * This is deliberately additive and separate from `engine.ts` /
 * `instrument-family-voices.ts` / `piano-acoustic-voice.ts`: it does not
 * change any existing exported type or function. A caller opts in by
 * calling `schedulePluckedStringVoice()` (directly, or via
 * `guitar-bass-voices.ts`'s `InstrumentFamilyVoiceHandler`s).
 *
 * Grounding: see `docs/plucked-string-research.md` for the cited acoustic
 * claims this file encodes (pluck-position comb filtering, per-harmonic
 * decay, body-resonance-vs-solid-body, pick-vs-finger brightness). Every
 * numeric constant/profile below is a simplified, representative
 * approximation of the cited literature, not a measurement of a specific
 * real instrument -- see the research doc's "What this prototype does not
 * do" section for explicitly scoped-out follow-up work (distortion/
 * overdrive waveshaping, slap-bass percussive technique, measured
 * per-instrument body resonances, fret-buzz/string-to-string coupling).
 */
import type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
} from './engine.ts';
import { midiNoteToFrequencyHz } from './pitch.ts';
import type { NoteEvent } from './types.ts';

const MIN_ATTACK_SECONDS = 0.002;

/**
 * Output level of one full-velocity plucked-string note, as a fraction of
 * full scale -- same role as `piano-acoustic-voice.ts`'s `PIANO_VOICE_LEVEL`,
 * picked to sit in line with the flat-oscillator voices' own 0.15-0.24
 * per-note level (`WAVEFORM_DEFS` in `engine.ts`/`sample-bank.ts`) rather
 * than measured against a specific rendered song (no guitar/bass demo
 * piece exists yet to render and measure against, unlike the piano level's
 * derivation -- see `docs/plucked-string-research.md` section 5 for this
 * caveat stated plainly).
 */
export const PLUCKED_STRING_VOICE_LEVEL = 0.18;

/**
 * Describes one body-resonance peak a plucked string's energy couples
 * into (the soundboard of an acoustic guitar, or none at all for a solid-
 * body electric -- see `docs/plucked-string-research.md` section 3).
 * Modeled as a single peaking-filter boost near the instrument's main
 * air/top resonance, not a full multi-mode body transfer function.
 */
export interface BodyResonanceProfile {
  frequencyHz: number;
  q: number;
  gainDb: number;
}

/** One instrument's physical plucked-string parameters -- the inputs
 * `schedulePluckedStringVoice()` needs to differ between e.g. nylon vs.
 * steel acoustic guitar, clean vs. muted electric guitar, and pick vs.
 * finger electric bass, all through the SAME shared model. */
export interface PluckedStringProfile {
  /** Label for debugging/tests, not shown to end users. */
  name: string;
  /** How many harmonic partials to synthesize above (and including) the
   * fundamental. More partials cost more oscillators per note; plucked
   * strings are already much closer to harmonic than the piano's
   * stretched partials (section 1), so there is no inharmonicity
   * coefficient here, unlike `PianoRegisterProfile`. */
  partialCount: number;
  /** Relative pluck position along the string, as a fraction of string
   * length measured FROM THE BRIDGE (0 < p < 1) -- see
   * `pluckPositionPartialGain()` docs and research doc section 2. Smaller
   * (closer to the bridge) = brighter, more upper harmonics; larger
   * (closer to the middle/neck) = mellower, fewer upper harmonics. */
  pluckPositionFraction: number;
  /** Seconds for the FUNDAMENTAL partial to decay once released (natural
   * decay, analogous to `PianoRegisterProfile.naturalDecaySeconds`).
   * Higher partials decay faster than this -- see
   * `harmonicDecaySeconds()`/`decayHarmonicExponent` below (research doc
   * section 3). */
  fundamentalDecaySeconds: number;
  /** Exponent controlling how much faster each successive harmonic decays
   * relative to the fundamental: `decaySeconds(n) = fundamentalDecaySeconds
   * / n^decayHarmonicExponent`. Larger = harder-damped/brighter-attack-but-
   * duller-sustain instruments (research doc section 3, citing Fleischer
   * 2002's per-harmonic exponential-decay-constant model as referenced in
   * Fastl & Völk). */
  decayHarmonicExponent: number;
  /** Body/soundboard resonance to apply, or `null` for a solid-body
   * electric with no acoustic body radiating energy (research doc section
   * 3.2/3.3: this is also why `fundamentalDecaySeconds` can legitimately be
   * LONGER for an electric than an acoustic of the same design -- no
   * soundboard carrying energy away into the room). */
  bodyResonance: BodyResonanceProfile | null;
  /** Multiplies upper-partial gain and shortens/sharpens the pluck
   * transient -- the pick-vs-finger (or hard-pick-vs-soft-pick) brightness
   * axis (research doc section 4). 1 = this profile's own baseline
   * brightness; >1 brighter/harder attack, <1 darker/softer attack. */
  brightnessMultiplier: number;
  /** Pluck/pick attack time in seconds -- much faster than the piano's
   * felt-hammer contact time (research doc section 1: an idealized pluck
   * is treated as a near-instantaneous release in the classic
   * Fletcher & Rossing derivation; real plectrum/finger attacks still take
   * a few milliseconds, captured here). */
  attackSeconds: number;
  /** Whether to add a short, filtered noise-burst transient at the pluck
   * (pick scrape / fret-hand string noise) on top of the harmonic partials
   * -- same structural device as the piano's hammer transient
   * (`createHammerTransient()`), but representing a different physical
   * source (pick/finger contact noise, not felt-hammer impact). */
  includePluckNoiseBurst: boolean;
}

/** MIDI note breakpoints aren't needed here (unlike the piano's
 * bass/mid/treble split): a plucked string's decay/brightness behavior is
 * set per INSTRUMENT (profile), not per register, because a guitar/bass's
 * whole playable range sits on a handful of physically similar strings
 * rather than spanning three structurally different piano registers. */

/**
 * The ideal-plucked-string harmonic-amplitude law: plucking an ideal,
 * lossless string at a point a fraction `pluckPositionFraction` of its
 * length away from one end produces a triangular initial shape whose
 * Fourier decomposition gives the nth harmonic a relative amplitude of
 * `sin(n*pi*p) / n^2` (docs/plucked-string-research.md section 2, citing
 * Fletcher & Rossing, *The Physics of Musical Instruments*, 2nd ed.
 * (1998), and Traube & Depalle's 2003 DAFx restatement of the same
 * formula for guitar pluck-point estimation). Harmonics with a node at
 * the pluck point (`n*p` an integer) vanish entirely -- the comb-filter-
 * like spectral notches the task calls out. Returns the RAW (unnormalized)
 * relative amplitude; callers normalize across the partial set they
 * actually synthesize (see `schedulePluckedStringVoice()`).
 */
export function pluckPositionPartialGain(partialRatio: number, pluckPositionFraction: number): number {
  const sinTerm = Math.sin(partialRatio * Math.PI * pluckPositionFraction);
  return Math.abs(sinTerm) / (partialRatio * partialRatio);
}

/**
 * Per-harmonic decay time: higher harmonics decay faster than the
 * fundamental, standard plucked-string behavior distinct from the piano's
 * per-REGISTER (not per-harmonic) decay-time table
 * (docs/plucked-string-research.md section 3, citing Fleischer 2002's
 * per-harmonic exponential decay-constant model, referenced via Fastl &
 * Völk 2008, and the same harmonic-dependent damping a Karplus-Strong
 * lowpass-in-the-loop digital plucked-string model produces structurally
 * -- Karplus & Strong, "Digital Synthesis of Plucked-String and Drum
 * Timbres," Computer Music Journal 7(2), 1983).
 */
export function harmonicDecaySeconds(partialRatio: number, fundamentalDecaySeconds: number, decayHarmonicExponent: number): number {
  return fundamentalDecaySeconds / Math.pow(partialRatio, decayHarmonicExponent);
}

/** One oscillator+gain pair for a single harmonic partial, kept so a
 * caller/test can inspect it -- same shape/purpose as
 * `PianoVoiceOscillator`. */
export interface PluckedStringOscillator {
  oscillator: OscillatorNodeLike;
  gain: GainNodeLike;
  partialRatio: number;
  decaySeconds: number;
}

/** The pluck-noise-burst transient's own nodes, or null if the context
 * can't build buffer sources, or the profile doesn't request one. Same
 * structural role as the piano's `HammerTransient`. */
export interface PluckNoiseBurst {
  noiseSource: AudioBufferSourceNodeLike;
  filter: BiquadFilterNodeLike;
  gain: GainNodeLike;
  durationSeconds: number;
  cutoffHz: number;
}

/** Everything `schedulePluckedStringVoice()` built and scheduled for one
 * note. */
export interface ScheduledPluckedStringVoice {
  event: NoteEvent;
  profile: PluckedStringProfile;
  startTime: number;
  noteOffTime: number;
  stopTime: number;
  oscillators: PluckedStringOscillator[];
  noteGain: GainNodeLike;
  bodyResonanceFilter: BiquadFilterNodeLike | null;
  pluckNoiseBurst: PluckNoiseBurst | null;
}

const PLUCK_NOISE_MIN_DURATION_SECONDS = 0.003;
const PLUCK_NOISE_MAX_DURATION_SECONDS = 0.015;
/** Pluck/pick contact noise sits higher in the spectrum than the piano's
 * felt-hammer noise (a pick or fingernail is a much harder, smaller
 * contact than a felt-covered hammer -- docs/plucked-string-research.md
 * section 4), so the cutoff range here is deliberately higher than
 * `piano-acoustic-voice.ts`'s `HAMMER_CUTOFF_MIN_HZ`/`HAMMER_CUTOFF_MAX_HZ`. */
export const PLUCK_NOISE_CUTOFF_MIN_HZ = 800;
export const PLUCK_NOISE_CUTOFF_MAX_HZ = 9000;
const PLUCK_NOISE_GAIN_SCALE = 0.35;

/**
 * Builds and schedules the pluck-noise-burst transient for one note: a
 * short white-noise burst, lowpass-filtered with a cutoff driven by this
 * profile's `brightnessMultiplier` (brighter instrument/technique = wider
 * burst spectrum, same direction as the piano's velocity-driven hammer
 * cutoff but driven by instrument/technique here instead of per-note
 * velocity), mixed into `destination` alongside the note's harmonic
 * partials. Returns null if the context can't build buffer sources, or
 * the profile doesn't request a noise burst at all (e.g. a very heavily
 * muted electric guitar where the noise would just be masking).
 */
export function createPluckNoiseBurst(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  velocity: number,
  profile: PluckedStringProfile
): PluckNoiseBurst | null {
  if (!profile.includePluckNoiseBurst) return null;
  if (typeof audioContext.createBufferSource !== 'function' || typeof audioContext.createBuffer !== 'function') {
    return null;
  }

  const velocityGain = Math.max(0.08, Math.min(1, velocity / 110));
  const cutoffHz = Math.max(
    PLUCK_NOISE_CUTOFF_MIN_HZ,
    Math.min(PLUCK_NOISE_CUTOFF_MAX_HZ, PLUCK_NOISE_CUTOFF_MIN_HZ + (PLUCK_NOISE_CUTOFF_MAX_HZ - PLUCK_NOISE_CUTOFF_MIN_HZ) * profile.brightnessMultiplier * 0.5)
  );
  const durationSeconds = Math.max(
    PLUCK_NOISE_MIN_DURATION_SECONDS,
    Math.min(PLUCK_NOISE_MAX_DURATION_SECONDS, profile.attackSeconds * 2.5)
  );

  const sampleRate = audioContext.sampleRate || 44100;
  const length = Math.max(1, Math.round(durationSeconds * sampleRate));
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }

  const noiseSource = audioContext.createBufferSource();
  noiseSource.buffer = buffer;

  const filter = audioContext.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(cutoffHz, startTime);
  filter.Q.setValueAtTime(0.7, startTime);

  const gain = audioContext.createGain();
  const peakGain = PLUCKED_STRING_VOICE_LEVEL * PLUCK_NOISE_GAIN_SCALE * (0.1 + 0.2 * velocityGain) * profile.brightnessMultiplier;
  const attackSeconds = durationSeconds * 0.2;
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + attackSeconds);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSeconds);

  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);

  noiseSource.start(startTime);
  noiseSource.stop(startTime + durationSeconds + 0.01);

  return { noiseSource, filter, gain, durationSeconds, cutoffHz };
}

export interface SchedulePluckedStringVoiceOptions {
  /** Where the note's output (partials, body-resonance filter, and pluck
   * noise burst) is connected. Defaults to `audioContext.destination`. */
  destination?: AudioNodeLike;
}

/**
 * Schedules one plucked-string note as several harmonic-partial
 * oscillators (one per partial, no per-partial unison -- plucked strings
 * here are modeled as a single string per note, unlike the piano's
 * multi-string unisons), summed through an optional body-resonance
 * peaking filter, with a release that decays each partial at its OWN
 * rate (`harmonicDecaySeconds()`) rather than one shared note-level decay.
 * Opt-in and additive: does not touch `engine.ts`/`scheduleSong()`.
 */
export function schedulePluckedStringVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: PluckedStringProfile,
  options: SchedulePluckedStringVoiceOptions = {}
): ScheduledPluckedStringVoice {
  // Clamp to currentTime for the same reason `schedulePianoVoice()` does
  // (see its comment): a late-scheduled note keeps its full intended
  // duration instead of Web Audio's past-time clamping collapsing start
  // and stop onto the same instant.
  const startTime = Math.max(event.start, audioContext.currentTime);
  const noteOffTime = startTime + event.duration;

  // The longest-decaying partial (almost always the fundamental, since
  // `harmonicDecayExponent` only ever shortens higher harmonics) sets how
  // long this note's graph needs to stay alive.
  const fundamentalDecay = harmonicDecaySeconds(1, profile.fundamentalDecaySeconds, profile.decayHarmonicExponent);
  const stopTime = noteOffTime + fundamentalDecay;

  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const velocityGain = PLUCKED_STRING_VOICE_LEVEL * Math.max(0.08, Math.min(1, event.velocity / 110));

  const destination = options.destination ?? audioContext.destination;
  const noteGain = audioContext.createGain();

  let bodyResonanceFilter: BiquadFilterNodeLike | null = null;
  let filterOutput: AudioNodeLike = destination;
  if (profile.bodyResonance) {
    bodyResonanceFilter = audioContext.createBiquadFilter();
    bodyResonanceFilter.type = 'peaking';
    bodyResonanceFilter.frequency.setValueAtTime(profile.bodyResonance.frequencyHz, startTime);
    bodyResonanceFilter.Q.setValueAtTime(profile.bodyResonance.q, startTime);
    bodyResonanceFilter.gain.setValueAtTime(profile.bodyResonance.gainDb, startTime);
    bodyResonanceFilter.connect(destination);
    filterOutput = bodyResonanceFilter;
  }
  noteGain.connect(filterOutput);

  const oscillators: PluckedStringOscillator[] = [];

  // Raw (unnormalized) partial gains from the pluck-position law, so the
  // note's overall loudness doesn't depend on how many partials happen to
  // land near a comb-filter null for this particular pluck position --
  // same reasoning as the piano's `partialGainSum` normalization.
  const rawPartialGains: number[] = [];
  for (let ratio = 1; ratio <= profile.partialCount; ratio += 1) {
    rawPartialGains.push(pluckPositionPartialGain(ratio, profile.pluckPositionFraction));
  }
  const partialGainSum = rawPartialGains.reduce((sum, gain) => sum + gain, 0) || 1;

  for (let ratio = 1; ratio <= profile.partialCount; ratio += 1) {
    const isFundamental = ratio === 1;
    // Brightness (pick-vs-finger, or instrument-baseline) boosts upper
    // partials relative to the fundamental, same device as the piano's
    // velocity-driven `brightnessWeight` -- see research doc section 4.
    const brightnessWeight = isFundamental ? 1 : Math.max(0.05, Math.min(3, profile.brightnessMultiplier));
    const partialGain = (rawPartialGains[ratio - 1]! * brightnessWeight) / partialGainSum;
    const decaySeconds = harmonicDecaySeconds(ratio, profile.fundamentalDecaySeconds, profile.decayHarmonicExponent);
    const partialStopTime = noteOffTime + decaySeconds;

    const oscillator = audioContext.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(fundamentalHz * ratio, startTime);

    const partialGainNode = audioContext.createGain();
    // Each partial decays on its OWN exponential tail from note-off,
    // rather than sharing one note-level envelope -- the defining
    // plucked-string behavior the piano model doesn't need (its partials
    // all share one per-register decay time).
    partialGainNode.gain.setValueAtTime(0.0001, startTime);
    partialGainNode.gain.linearRampToValueAtTime(partialGain, startTime + Math.max(MIN_ATTACK_SECONDS, profile.attackSeconds));
    partialGainNode.gain.setValueAtTime(partialGain, noteOffTime);
    partialGainNode.gain.exponentialRampToValueAtTime(0.0001, partialStopTime);

    oscillator.connect(partialGainNode);
    partialGainNode.connect(noteGain);

    oscillator.start(startTime);
    oscillator.stop(partialStopTime + 0.02);

    oscillators.push({ oscillator, gain: partialGainNode, partialRatio: ratio, decaySeconds });
  }

  noteGain.gain.setValueAtTime(velocityGain, startTime);

  const pluckNoiseBurst = createPluckNoiseBurst(audioContext, filterOutput, startTime, event.velocity, profile);

  return { event, profile, startTime, noteOffTime, stopTime, oscillators, noteGain, bodyResonanceFilter, pluckNoiseBurst };
}

export type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
};
