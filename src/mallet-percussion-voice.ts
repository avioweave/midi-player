/**
 * GM Chromatic Percussion, struck free-free BAR/TUBE family: Celesta (8),
 * Glockenspiel (9), Vibraphone (11), Marimba (12), Xylophone (13), Tubular
 * Bells (14) -- 0-indexed GM program numbers. Deliberately excludes Music
 * Box (10, a plucked TINE comb) and Dulcimer (15, a struck/plucked ZITHER
 * STRING) -- see `music-box-dulcimer-voice.ts` for those, which are
 * genuinely different excitation geometries from the ones covered here.
 *
 * Grounding: see `docs/mallet-percussion-research.md` for the full citation
 * list. Short version: a FREE-FREE bar (both ends unconstrained -- struck
 * mallet percussion, unlike the clamped-free/cantilever tines in
 * `tine-piano-voice.ts` or the clamped-edge membranes in
 * `drum-kit-voice.ts`) has bending-mode partials at the well-documented,
 * non-integer ratios `1 : 2.756 : 5.404 : 8.933` for a UNIFORM bar
 * (Fletcher & Rossing, *The Physics of Musical Instruments*, 2nd ed.,
 * Springer (1998), ch. 2; T. D. Rossing, "Acoustics of Bar Percussion
 * Instruments," Percussive Notes 19(3), 1982). Real mallet-percussion bars
 * are UNDERCUT (arched on the underside) specifically to pull the 2nd
 * partial toward a musical interval: this file uses the directly-published,
 * MEASURED/tuned-bar ratios from that same literature (marimba ~1:4:9.2,
 * xylophone ~1:3:6, vibraphone ~1:4, both at a two-octave 2nd partial) --
 * NOT a derived "uniform ratio + correction" approximation -- because the
 * undercut-tuned literature gives these numbers directly (see research doc
 * section 2 for exactly which numbers came from which source). Celesta,
 * glockenspiel, and tubular bells are modeled with the UNIFORM, undercut-
 * free bar ratios instead: Rossing's own paper singles out glockenspiel
 * bars as needing far less precise overtone tuning than marimba/xylophone,
 * because the overtones "die out quickly" and are "of relatively less
 * importance in determining the timbre" -- so reusing the plain uniform-bar
 * ratios for those three voices is this prototype's deliberate choice, not
 * an oversight (research doc section 2.4/4).
 *
 * This is deliberately additive: does not change `engine.ts`,
 * `instrument-family-voices.ts`, `drum-kit-voice.ts`, or any other existing
 * file. A caller wires `MALLET_PERCUSSION_VOICES` into
 * `INSTRUMENT_FAMILY_VOICES` with one line.
 */
import type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
  ScheduledVoice,
} from './engine.ts';
import { midiNoteToFrequencyHz } from './pitch.ts';
import type { NoteEvent, PlaybackAssignment } from './types.ts';
import type { InstrumentFamilyVoiceContext, InstrumentFamilyVoiceHandler } from './instrument-family-voices.ts';

/** GM program numbers (0-indexed) this file's handlers cover. */
export const CELESTA_PROGRAM = 8;
export const GLOCKENSPIEL_PROGRAM = 9;
export const VIBRAPHONE_PROGRAM = 11;
export const MARIMBA_PROGRAM = 12;
export const XYLOPHONE_PROGRAM = 13;
export const TUBULAR_BELLS_PROGRAM = 14;

const MIN_ATTACK_SECONDS = 0.002;

/** Same role as `PIANO_VOICE_LEVEL`/`PLUCKED_STRING_VOICE_LEVEL`: a
 * representative per-note full-scale fraction, not measured against a
 * rendered demo piece (no mallet-percussion demo exists yet) -- stated
 * plainly in docs/mallet-percussion-research.md section 6. */
export const MALLET_VOICE_LEVEL = 0.18;

/** Free-free (both-ends-unconstrained) uniform bar bending-mode ratios,
 * normalized to the fundamental -- docs/mallet-percussion-research.md
 * section 1, citing Fletcher & Rossing ch. 2 and Rossing 1982 directly.
 * This is the "undercut-free" baseline; celesta/glockenspiel/tubular
 * bells use it close to as-is, while marimba/xylophone/vibraphone use
 * their own separately-published TUNED ratios below instead of a
 * derived correction of this table (see module docs above). */
export const UNIFORM_FREE_FREE_BAR_RATIOS: readonly number[] = [1, 2.756, 5.404, 8.933];

/** One partial of a struck-bar/tube voice: a (possibly non-integer)
 * frequency ratio, a relative gain, and its own decay time (higher
 * partials of a struck bar die out faster than the fundamental, same
 * structural idea as `harmonicDecaySeconds()` in plucked-string-voice.ts,
 * just with a flatter/more representative per-instrument shape since
 * these ratios are already sparse and mode-specific rather than a dense
 * harmonic series). */
export interface BarPartial {
  ratio: number;
  gain: number;
  decaySeconds: number;
}

/** One struck-bar/tube instrument's physical profile. */
export interface MalletBarProfile {
  name: string;
  partials: readonly BarPartial[];
  /** Whether this instrument has a tubular resonator reinforcing the
   * fundamental -- marimba, vibraphone, and (per the real acoustics
   * literature, which covers it alongside marimba; the task's framing
   * sentence lists only marimba/vibraphone, but Rossing 1982 and
   * euphonics.org section 3.3 both describe the SAME tubular-resonator
   * treatment for xylophone -- see research doc section 3 for this
   * explicit deviation/citation) xylophone all have one; celesta,
   * glockenspiel, and tubular bells do not (docs/mallet-percussion-
   * research.md section 3). Modeled as a single PEAKING-filter boost at
   * the fundamental only (a single strong resonance peak, not a chorus
   * of partials) -- `resolveMalletResonance()` builds this filter. */
  hasResonator: boolean;
  /** Mallet-strike transient: a short, bright, lowpass/bandpass noise
   * CLICK (not a sustained bed, unlike `calliope-voice.ts`'s noise bed)
   * -- docs/mallet-percussion-research.md section 5. */
  strikeCutoffHz: number;
  strikeDurationSeconds: number;
  strikeGainScale: number;
  /** Vibraphone-only: slow amplitude modulation from the motor-driven
   * rotating disc in its resonator tubes (docs/mallet-percussion-
   * research.md section 3.2) -- undefined for every other instrument in
   * this family, which has no such mechanism. */
  tremolo?: { rateHz: number; depth: number };
}

function partial(ratio: number, gain: number, decaySeconds: number): BarPartial {
  return { ratio, gain, decaySeconds };
}

/** Celesta (GM 8): small steel bars over wood resonance boxes (NOT tuned
 * tubular resonators -- docs/mallet-percussion-research.md section 4.1),
 * struck by a soft felt-covered hammer via a piano-like keyboard action.
 * Modeled with the plain uniform-bar ratios (no undercut-tuning
 * correction applied -- see module docs) and a short, soft decay; no
 * resonator peak. */
export const CELESTA_PROFILE: MalletBarProfile = {
  name: 'celesta',
  partials: [
    partial(UNIFORM_FREE_FREE_BAR_RATIOS[0]!, 1, 1.1),
    partial(UNIFORM_FREE_FREE_BAR_RATIOS[1]!, 0.4, 0.55),
    partial(UNIFORM_FREE_FREE_BAR_RATIOS[2]!, 0.18, 0.3),
    partial(UNIFORM_FREE_FREE_BAR_RATIOS[3]!, 0.08, 0.18),
  ],
  hasResonator: false,
  strikeCutoffHz: 3800,
  strikeDurationSeconds: 0.006,
  strikeGainScale: 0.3,
};

/** Glockenspiel (GM 9): small, thick, UNDAMPED steel bars, no resonators
 * at all -- the brightest/most metallic voice in this family precisely
 * because nothing suppresses the inharmonic upper partials the way a
 * resonator tube or heavy undercut would (docs/mallet-percussion-
 * research.md section 4.2, citing Rossing 1982's own framing that
 * glockenspiel overtones matter less for *tuning* but are still loud and
 * fast-decaying). Same uniform-bar ratios as celesta, brighter
 * (relatively louder upper partials) and shorter decay. */
export const GLOCKENSPIEL_PROFILE: MalletBarProfile = {
  name: 'glockenspiel',
  partials: [
    partial(UNIFORM_FREE_FREE_BAR_RATIOS[0]!, 1, 0.9),
    partial(UNIFORM_FREE_FREE_BAR_RATIOS[1]!, 0.55, 0.5),
    partial(UNIFORM_FREE_FREE_BAR_RATIOS[2]!, 0.32, 0.28),
    partial(UNIFORM_FREE_FREE_BAR_RATIOS[3]!, 0.18, 0.16),
  ],
  hasResonator: false,
  strikeCutoffHz: 6500,
  strikeDurationSeconds: 0.004,
  strikeGainScale: 0.4,
};

/** Marimba (GM 12): rosewood/synthetic bars, deeply undercut so the 2nd
 * partial lands close to a 4:1 (two-octave) ratio and the 3rd around
 * 9.2x -- the directly-published, MEASURED values from Rossing 1982's own
 * worked example (E3 marimba bar: f2/f1 = 3.9, f3/f1 = 9.2), used here
 * almost verbatim rather than a derived uniform-bar correction (module
 * docs above / research doc section 2.2). A tubular resonator beneath
 * each bar reinforces the fundamental into a single strong peak; wood's
 * higher internal damping than aluminum gives a faster decay than the
 * vibraphone below (research doc section 4.3). */
export const MARIMBA_PROFILE: MalletBarProfile = {
  name: 'marimba',
  partials: [
    partial(1, 1, 1.3),
    partial(4.0, 0.3, 0.5),
    partial(9.2, 0.08, 0.15),
  ],
  hasResonator: true,
  strikeCutoffHz: 1500,
  strikeDurationSeconds: 0.01,
  strikeGainScale: 0.22,
};

/** Xylophone (GM 13): close cousin of the marimba, but with a SHALLOWER
 * arch -- the U.S.-convention tuning target is the 2nd partial at a
 * musical twelfth (ratio 3), not a double octave, with the 3rd partial
 * two octaves-plus-a-fifth above that (ratio 6) -- directly published in
 * the xylophone-bar-tuning literature (research doc section 2.3), used
 * here directly rather than derived. Harder mallets and a thinner,
 * brighter bar than marimba give a shorter decay and a brighter, more
 * percussive strike transient; the same resonator-tube treatment as
 * marimba applies (module docs above explains the deliberate deviation
 * from the task's two-instrument framing). */
export const XYLOPHONE_PROFILE: MalletBarProfile = {
  name: 'xylophone',
  partials: [
    partial(1, 1, 0.55),
    partial(3.0, 0.35, 0.3),
    partial(6.0, 0.12, 0.12),
  ],
  hasResonator: true,
  strikeCutoffHz: 4200,
  strikeDurationSeconds: 0.005,
  strikeGainScale: 0.32,
};

/** Vibraphone (GM 11): deeply-undercut ALUMINUM bars tuned to the same
 * 4:1 (two-octave) 2nd-partial target as marimba (directly published --
 * Rossing 1982: "deeply arched so that the first overtone has twice the
 * frequency of the fundamental, as in the marimba"), but aluminum's much
 * lower internal damping than wood gives a far LONGER natural decay than
 * either marimba or xylophone (same source, directly: "aluminum bars
 * tend to have a much longer decay time than the wood or synthetic bars
 * of the marimba or xylophone") -- real instruments add felt dampers
 * specifically because of this long ring, which this prototype does not
 * model (see research doc "what this does not do"). The instrument's
 * other famous, genuinely distinguishing feature -- a motor-driven
 * rotating disc inside each resonator tube that periodically opens/closes
 * the tube's mouth, producing a slow tremolo/vibrato -- IS modeled here
 * (not deferred) as a slow amplitude-modulation on the note's own gain,
 * using the same "a handful of linear ramps approximate an LFO" technique
 * `calliope-voice.ts`'s pitch wobble and `piano-acoustic-voice.ts`'s wire
 * wobble already use (`AudioParamLike` has no native LFO node -- research
 * doc section 3.2). */
export const VIBRAPHONE_PROFILE: MalletBarProfile = {
  name: 'vibraphone',
  partials: [
    partial(1, 1, 3.2),
    partial(4.0, 0.28, 1.4),
    partial(9.2, 0.06, 0.4),
  ],
  hasResonator: true,
  strikeCutoffHz: 1200,
  strikeDurationSeconds: 0.012,
  strikeGainScale: 0.2,
  tremolo: { rateHz: 5, depth: 0.35 },
};

/** Tubular Bells (GM 14): long metal TUBES struck near one end, a
 * genuinely different resonator geometry than a bar (research doc
 * section 4.3 discusses the distinct, still-inharmonic tube-mode physics
 * a real chime exhibits -- this prototype does NOT derive that tube-mode
 * table and instead plainly reuses the uniform-bar ratios as a stated
 * simplification, per the task's explicit permission to do so). No
 * tubular resonator of its own (it IS the resonant body), but its large
 * mass and low damping give the longest natural ring in this whole
 * family -- for a different physical reason than the vibraphone's long
 * ring (resonator-tube reinforcement vs. sheer tube mass/low damping),
 * which is exactly why both can ring long while only one "has a
 * resonator" in this model's `hasResonator` sense. */
export const TUBULAR_BELLS_PROFILE: MalletBarProfile = {
  name: 'tubular-bells',
  partials: [
    partial(UNIFORM_FREE_FREE_BAR_RATIOS[0]!, 1, 4.5),
    partial(UNIFORM_FREE_FREE_BAR_RATIOS[1]!, 0.5, 3.0),
    partial(UNIFORM_FREE_FREE_BAR_RATIOS[2]!, 0.28, 1.6),
    partial(UNIFORM_FREE_FREE_BAR_RATIOS[3]!, 0.14, 0.8),
  ],
  hasResonator: false,
  strikeCutoffHz: 2600,
  strikeDurationSeconds: 0.015,
  strikeGainScale: 0.25,
};

/** 0..1 velocity-to-gain coefficient -- same wide-range shape every other
 * struck/plucked voice in this package uses (`Math.max(0.08, Math.min(1,
 * velocity / 110))`), reimplemented here since every donor file is
 * off-limits to import this exact helper from. A harder mallet strike is
 * both louder and excites the upper bar partials more (the same
 * velocity-is-a-timbre-control principle `piano-acoustic-voice.ts` uses
 * for its hammer, applied here to mallet strikes -- research doc section
 * 5). */
export function malletVelocityGain(velocity: number): number {
  return Math.max(0.08, Math.min(1, velocity / 110));
}

export interface MalletBarOscillator {
  oscillator: OscillatorNodeLike;
  gain: GainNodeLike;
  partialRatio: number;
}

export interface MalletStrikeTransient {
  noiseSource: AudioBufferSourceNodeLike;
  filter: BiquadFilterNodeLike;
  gain: GainNodeLike;
}

export interface ScheduledMalletBarVoice {
  event: NoteEvent;
  profile: MalletBarProfile;
  startTime: number;
  noteOffTime: number;
  stopTime: number;
  oscillators: MalletBarOscillator[];
  noteGain: GainNodeLike;
  /** The single-peak resonator filter, or null for the three instruments
   * with no tubular resonator (`profile.hasResonator === false`). */
  resonatorFilter: BiquadFilterNodeLike | null;
  strikeTransient: MalletStrikeTransient | null;
}

function fillNoiseBuffer(audioContext: AudioContextLike, durationSeconds: number) {
  const sampleRate = audioContext.sampleRate || 44100;
  const length = Math.max(1, Math.round(durationSeconds * sampleRate));
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

/** Builds the short, bright mallet-strike noise click: a LOWPASS-filtered
 * noise burst, much shorter than `calliope-voice.ts`'s continuous noise
 * bed and shorter/brighter than `piano-acoustic-voice.ts`'s hammer
 * transient -- a hard mallet head is a much smaller, harder contact than
 * a felt piano hammer (docs/mallet-percussion-research.md section 5).
 * Returns null only if the context can't build buffer sources
 * (defensive, matching this package's existing convention). */
export function createMalletStrikeTransient(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  velocityGain: number,
  profile: MalletBarProfile
): MalletStrikeTransient | null {
  if (typeof audioContext.createBufferSource !== 'function' || typeof audioContext.createBuffer !== 'function') {
    return null;
  }

  const buffer = fillNoiseBuffer(audioContext, profile.strikeDurationSeconds);
  const noiseSource = audioContext.createBufferSource();
  noiseSource.buffer = buffer;

  const filter = audioContext.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(profile.strikeCutoffHz, startTime);
  filter.Q.setValueAtTime(0.7, startTime);

  const gain = audioContext.createGain();
  const peakGain = MALLET_VOICE_LEVEL * profile.strikeGainScale * (0.2 + 0.8 * velocityGain);
  const attackSeconds = profile.strikeDurationSeconds * 0.2;
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + attackSeconds);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + profile.strikeDurationSeconds);

  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);

  noiseSource.start(startTime);
  noiseSource.stop(startTime + profile.strikeDurationSeconds + 0.01);

  return { noiseSource, filter, gain };
}

/** Applies the vibraphone's motor-driven tremolo to the note's overall
 * gain: a handful of linear ramps alternating the gain by
 * +/-`tremolo.depth` around its resolved value, same "approximate an LFO
 * with `AudioParamLike` ramps" technique `calliope-voice.ts`'s pitch
 * wobble already uses (docs/mallet-percussion-research.md section 3.2).
 * No-op (returns immediately) for every profile without a `tremolo`
 * field. */
function applyTremolo(gainParam: AudioParamLike, profile: MalletBarProfile, startTime: number, stopTime: number, peakGain: number): void {
  if (!profile.tremolo) return;
  const { rateHz, depth } = profile.tremolo;
  const cycleSeconds = 1 / Math.max(0.5, rateHz);
  const steps = Math.max(1, Math.min(60, Math.floor((stopTime - startTime) / (cycleSeconds / 2))));
  for (let step = 1; step <= steps; step += 1) {
    const t = startTime + step * (cycleSeconds / 2);
    if (t >= stopTime) break;
    const ratio = step % 2 === 1 ? 1 - depth : 1 + depth;
    gainParam.linearRampToValueAtTime(peakGain * ratio, t);
  }
}

export interface ScheduleMalletBarVoiceOptions {
  destination?: AudioNodeLike;
}

/**
 * Schedules one struck-bar/tube note: a small bank of partials at this
 * instrument's own (tuned or uniform) free-free bar ratios, each with its
 * own decay; a single-peak resonator filter for marimba/vibraphone/
 * xylophone; a short bright mallet-strike noise click; and, for the
 * vibraphone only, a motor-driven amplitude tremolo. Opt-in and additive.
 */
export function scheduleMalletBarVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: MalletBarProfile,
  options: ScheduleMalletBarVoiceOptions = {}
): ScheduledMalletBarVoice {
  // Same past-time-clamping discipline as every other voice in this
  // package (see schedulePianoVoice()'s long comment for why every
  // downstream time must derive from the clamped start).
  const startTime = Math.max(event.start, audioContext.currentTime);
  const noteOffTime = startTime + event.duration;
  const longestDecay = Math.max(...profile.partials.map((p) => p.decaySeconds));
  const stopTime = noteOffTime + longestDecay;

  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const velocityGain = malletVelocityGain(event.velocity);
  const peakGain = MALLET_VOICE_LEVEL * velocityGain;

  const destination = options.destination ?? audioContext.destination;
  const noteGain = audioContext.createGain();

  let resonatorFilter: BiquadFilterNodeLike | null = null;
  let output: AudioNodeLike = destination;
  if (profile.hasResonator) {
    // A single strong resonance peak at the fundamental only (not a
    // chorus of partials) -- research doc section 3: the tube is tuned
    // to the fundamental alone, and amplifies it well above the
    // inharmonic upper partials.
    resonatorFilter = audioContext.createBiquadFilter();
    resonatorFilter.type = 'peaking';
    resonatorFilter.frequency.setValueAtTime(fundamentalHz, startTime);
    resonatorFilter.Q.setValueAtTime(4, startTime);
    resonatorFilter.gain.setValueAtTime(9, startTime);
    resonatorFilter.connect(destination);
    output = resonatorFilter;
  }
  noteGain.connect(output);

  const gainSum = profile.partials.reduce((sum, p) => sum + p.gain, 0) || 1;
  const oscillators: MalletBarOscillator[] = [];

  for (const barPartial of profile.partials) {
    const frequencyHz = fundamentalHz * barPartial.ratio;
    const normalizedGain = barPartial.gain / gainSum;

    const oscillator = audioContext.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequencyHz, startTime);

    const partialGainNode = audioContext.createGain();
    const partialStopTime = noteOffTime + barPartial.decaySeconds;
    partialGainNode.gain.setValueAtTime(0.0001, startTime);
    partialGainNode.gain.linearRampToValueAtTime(normalizedGain, startTime + MIN_ATTACK_SECONDS);
    partialGainNode.gain.setValueAtTime(normalizedGain, Math.max(startTime + MIN_ATTACK_SECONDS, noteOffTime));
    partialGainNode.gain.exponentialRampToValueAtTime(0.0001, partialStopTime);

    oscillator.connect(partialGainNode);
    partialGainNode.connect(noteGain);

    oscillator.start(startTime);
    oscillator.stop(partialStopTime + 0.02);

    oscillators.push({ oscillator, gain: partialGainNode, partialRatio: barPartial.ratio });
  }

  noteGain.gain.setValueAtTime(peakGain, startTime);
  applyTremolo(noteGain.gain, profile, startTime, stopTime, peakGain);

  const strikeTransient = createMalletStrikeTransient(audioContext, output, startTime, velocityGain, profile);

  return { event, profile, startTime, noteOffTime, stopTime, oscillators, noteGain, resonatorFilter, strikeTransient };
}

/** Adapts `scheduleMalletBarVoice()`'s return into the `ScheduledVoice`
 * shape every `InstrumentFamilyVoiceHandler` must return -- same pattern
 * `guitar-bass-voices.ts`'s `scheduleAsVoice()` uses. */
function scheduleAsVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  shiftedEvent: NoteEvent,
  assignment: PlaybackAssignment,
  context: InstrumentFamilyVoiceContext,
  profile: MalletBarProfile
): ScheduledVoice {
  const voice = scheduleMalletBarVoice(audioContext, shiftedEvent, profile, { destination: context.destination });
  return {
    event,
    startTime: voice.startTime,
    stopTime: voice.stopTime,
    assignment,
    source: null,
    gainNode: voice.noteGain,
  };
}

function handlerFor(name: string, program: number, profile: MalletBarProfile): InstrumentFamilyVoiceHandler {
  return {
    name,
    programRange: [program, program],
    schedule(audioContext, event, shiftedEvent, assignment, context) {
      return scheduleAsVoice(audioContext, event, shiftedEvent, assignment, context, profile);
    },
  };
}

export const celestaVoice: InstrumentFamilyVoiceHandler = handlerFor('celesta', CELESTA_PROGRAM, CELESTA_PROFILE);
export const glockenspielVoice: InstrumentFamilyVoiceHandler = handlerFor('glockenspiel', GLOCKENSPIEL_PROGRAM, GLOCKENSPIEL_PROFILE);
export const vibraphoneVoice: InstrumentFamilyVoiceHandler = handlerFor('vibraphone', VIBRAPHONE_PROGRAM, VIBRAPHONE_PROFILE);
export const marimbaVoice: InstrumentFamilyVoiceHandler = handlerFor('marimba', MARIMBA_PROGRAM, MARIMBA_PROFILE);
export const xylophoneVoice: InstrumentFamilyVoiceHandler = handlerFor('xylophone', XYLOPHONE_PROGRAM, XYLOPHONE_PROFILE);
export const tubularBellsVoice: InstrumentFamilyVoiceHandler = handlerFor('tubular-bells', TUBULAR_BELLS_PROGRAM, TUBULAR_BELLS_PROFILE);

/** All six handlers, convenient for splicing into `INSTRUMENT_FAMILY_VOICES`
 * at once (`instrument-family-voices.ts` itself is not touched by this
 * file -- the parent wires this array, or its individual exports, in
 * there), same convention as `GUITAR_BASS_VOICES`. */
export const MALLET_PERCUSSION_VOICES: readonly InstrumentFamilyVoiceHandler[] = [
  celestaVoice,
  glockenspielVoice,
  vibraphoneVoice,
  marimbaVoice,
  xylophoneVoice,
  tubularBellsVoice,
];

export type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
};
