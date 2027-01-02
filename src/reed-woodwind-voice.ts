/**
 * GM Reed family, GM programs 64-71 (0-indexed): Soprano Sax, Alto Sax,
 * Tenor Sax, Baritone Sax, Oboe, English Horn, Bassoon, Clarinet. All
 * eight are genuinely BLOWN-REED instruments -- a cane reed vibrating
 * against a mouthpiece/counter-reed under breath pressure -- but split
 * into THREE genuinely different sub-mechanisms rather than one
 * palette-swapped model, mirroring `organ-voice.ts`'s two-mechanism
 * split and `free-reed-voice.ts`'s `FreeReedKind`-parameterized single
 * mechanism:
 *
 *  - SINGLE REED, CONICAL BORE (Soprano/Alto/Tenor/Baritone Sax, GM
 *    64-67): one cane reed beats against a fixed mouthpiece lay, acting
 *    as a pressure-controlled valve; the saxophone's conical bore speaks
 *    close to the full integer harmonic series.
 *  - SINGLE REED, CYLINDRICAL BORE (Clarinet, GM 71): the SAME reed
 *    mechanism as the saxophones, but a cylindrical bore closed at the
 *    reed end acoustically behaves like a stopped pipe -- suppressing
 *    even harmonics far more strongly than the conical saxophones, a
 *    real and well-documented acoustic distinction (Fletcher & Rossing).
 *  - DOUBLE REED (Oboe, English Horn, Bassoon, GM 68-70): two cane
 *    blades beat against EACH OTHER rather than against a fixed lay --
 *    a more complex double-beating waveform historically documented as
 *    more nasal/buzzy and harmonically denser (strong in both odd and
 *    even harmonics) than a single reed of comparable size.
 *
 * All eight share: a brief reed-lock-in attack transient (the same idea
 * as `free-reed-voice.ts`'s pitch-overshoot lock-in, reimplemented
 * independently here rather than imported, per this repo's per-family-
 * duplication convention), a near-flat sustain while blown (the same
 * self-sustaining-oscillator envelope shape the brass/bowed-string/wind-
 * organ voices use), and breath-pressure-driven dynamics with an audible
 * breath-noise component -- quieter than `free-reed-voice.ts`'s bellows
 * noise bed, since this is a player's controlled breath, not bellows
 * leakage.
 *
 * See `docs/reed-woodwind-research.md` for the full citation-backed
 * grounding. Deliberately additive and separate from `engine.ts` /
 * `instrument-family-voices.ts`: this file does not modify either. A
 * caller wires the exported handlers in by pushing `REED_WOODWIND_VOICES`
 * (or the individual consts) onto `INSTRUMENT_FAMILY_VOICES`
 * (`instrument-family-voices.ts`) -- a one-line addition left to the
 * parent, per this file's own scope.
 */
import type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
  ScheduledVoice,
} from './engine.ts';
import { midiNoteToFrequencyHz } from './pitch.ts';
import type { NoteEvent, PlaybackAssignment } from './types.ts';
import type { InstrumentFamilyVoiceHandler } from './instrument-family-voices.ts';

/** GM program numbers (0-indexed) this module's handlers dispatch on. */
const SOPRANO_SAX_PROGRAM = 64;
const ALTO_SAX_PROGRAM = 65;
const TENOR_SAX_PROGRAM = 66;
const BARITONE_SAX_PROGRAM = 67;
const OBOE_PROGRAM = 68;
const ENGLISH_HORN_PROGRAM = 69;
const BASSOON_PROGRAM = 70;
const CLARINET_PROGRAM = 71;

const MIN_DEFAULT_DURATION_SECONDS = 0.05;

/** The eight GM Reed-family instruments -- drives which partial bank,
 * brightness factor, and noise-bed level a note gets below. */
export type ReedWoodwindKind =
  | 'soprano-sax'
  | 'alto-sax'
  | 'tenor-sax'
  | 'baritone-sax'
  | 'oboe'
  | 'english-horn'
  | 'bassoon'
  | 'clarinet';

/** Which of the three genuinely different reed-excitation mechanisms a
 * `ReedWoodwindKind` uses -- `reedMechanismForKind()` below is the single
 * place this mapping is made. */
export type ReedMechanism = 'single-reed-conical' | 'single-reed-cylindrical' | 'double-reed';

export function reedMechanismForKind(kind: ReedWoodwindKind): ReedMechanism {
  switch (kind) {
    case 'clarinet':
      return 'single-reed-cylindrical';
    case 'oboe':
    case 'english-horn':
    case 'bassoon':
      return 'double-reed';
    case 'soprano-sax':
    case 'alto-sax':
    case 'tenor-sax':
    case 'baritone-sax':
    default:
      return 'single-reed-conical';
  }
}

export interface ReedPartial {
  ratio: number;
  gain: number;
}

/**
 * Saxophone (single reed, CONICAL bore): close to the full integer
 * harmonic series, the conical bore's acoustic signature (docs/reed-
 * woodwind-research.md section 2.1) -- in deliberate contrast to the
 * clarinet's odd-only bank below, even though both are single-reed
 * instruments.
 */
export const SAXOPHONE_PARTIALS: readonly ReedPartial[] = [
  { ratio: 1, gain: 1 },
  { ratio: 2, gain: 0.6 },
  { ratio: 3, gain: 0.45 },
  { ratio: 4, gain: 0.3 },
  { ratio: 5, gain: 0.2 },
  { ratio: 6, gain: 0.12 },
];

/**
 * Clarinet (single reed, CYLINDRICAL bore closed at the reed end): the
 * classic stopped-cylindrical-pipe result -- even harmonics strongly
 * suppressed relative to the odd series, a real and specifically
 * documented acoustic fact distinguishing the clarinet from every other
 * single-reed woodwind (docs/reed-woodwind-research.md section 2.2). The
 * `gain` values at ratios 2/4/6 are deliberately near-zero, not merely
 * smaller than the odd ratios.
 */
export const CLARINET_PARTIALS: readonly ReedPartial[] = [
  { ratio: 1, gain: 1 },
  { ratio: 2, gain: 0.04 },
  { ratio: 3, gain: 0.55 },
  { ratio: 4, gain: 0.03 },
  { ratio: 5, gain: 0.28 },
  { ratio: 6, gain: 0.02 },
  { ratio: 7, gain: 0.14 },
];

/**
 * Double reed (Oboe/English Horn/Bassoon): two cane blades beating
 * against each other produce a more complex double-beating waveform,
 * historically documented as more nasal/buzzy and harmonically denser --
 * rich in BOTH odd and even harmonics, with proportionally more upper-
 * harmonic energy than a single reed of comparable size (docs/reed-
 * woodwind-research.md section 2.3). Every ratio carries substantial
 * gain, unlike the saxophone bank's steadily-decaying series or the
 * clarinet's even-harmonic suppression.
 */
export const DOUBLE_REED_PARTIALS: readonly ReedPartial[] = [
  { ratio: 1, gain: 1 },
  { ratio: 2, gain: 0.75 },
  { ratio: 3, gain: 0.7 },
  { ratio: 4, gain: 0.55 },
  { ratio: 5, gain: 0.5 },
  { ratio: 6, gain: 0.4 },
  { ratio: 7, gain: 0.32 },
  { ratio: 8, gain: 0.25 },
];

export function reedPartialsForKind(kind: ReedWoodwindKind): readonly ReedPartial[] {
  const mechanism = reedMechanismForKind(kind);
  if (mechanism === 'single-reed-cylindrical') return CLARINET_PARTIALS;
  if (mechanism === 'double-reed') return DOUBLE_REED_PARTIALS;
  return SAXOPHONE_PARTIALS;
}

/** Within each mechanism, register size still shapes brightness: a
 * soprano sax's small reed/bore reads brighter than a baritone's large
 * one, and an English Horn/Bassoon read progressively darker than an
 * Oboe for the same double-reed mechanism (docs/reed-woodwind-research.md
 * section 2.4) -- scales each partial's gain above the fundamental. */
function reedBrightnessForKind(kind: ReedWoodwindKind): number {
  switch (kind) {
    case 'soprano-sax':
      return 1.15;
    case 'alto-sax':
      return 1.0;
    case 'tenor-sax':
      return 0.88;
    case 'baritone-sax':
      return 0.72;
    case 'oboe':
      return 1.05;
    case 'english-horn':
      return 0.85;
    case 'bassoon':
      return 0.65;
    case 'clarinet':
    default:
      return 0.95;
  }
}

/** Breath-pressure-driven dynamics: a real, audible loudness control
 * (unlike the organ's mostly-registration-driven velocity band) but not
 * as wide as the piano's strike-force range, since sustained breath
 * pressure saturates a reed's response well short of the piano's full
 * dynamic span (docs/reed-woodwind-research.md section 3). */
const REED_VELOCITY_GAIN_FLOOR = 0.35;
const REED_VELOCITY_GAIN_BONUS = 0.65;

export function velocityToReedGain(velocity: number): number {
  const normalized = Math.max(0, Math.min(1, velocity / 110));
  return REED_VELOCITY_GAIN_FLOOR + REED_VELOCITY_GAIN_BONUS * normalized;
}

/**
 * Reed lock-in: a brief pitch overshoot-then-settle as the reed's own
 * vibration locks into the air column's driven frequency, reimplemented
 * independently from (not imported from) `free-reed-voice.ts`'s analogous
 * `FREE_REED_LOCK_IN_SECONDS` transient, per this repo's per-family-
 * duplication convention -- shorter than the free reed's 20ms, since a
 * blown reed against a fixed lay/counter-reed settles faster than a
 * free-swinging reed in a slot (docs/reed-woodwind-research.md section
 * 4).
 */
export const REED_LOCK_IN_SECONDS = 0.014;
const LOCK_IN_OVERSHOOT_RATIO = 1.02;
const RELEASE_SECONDS = 0.035;

/**
 * Breath-noise bed: structurally the same device as `free-reed-voice.ts`'s
 * `createFreeReedNoiseBed()` (continuous, lowpass-filtered noise for the
 * note's whole duration) but reimplemented independently here and tuned
 * quieter -- a player's controlled breath through a reed mouthpiece is a
 * gentler turbulence source than bellows leakage under a free reed
 * (docs/reed-woodwind-research.md section 5).
 */
export interface ReedBreathNoiseBed {
  noiseSource: AudioBufferSourceNodeLike;
  filter: BiquadFilterNodeLike;
  gain: GainNodeLike;
}

function breathNoiseLevelForKind(kind: ReedWoodwindKind): number {
  switch (kind) {
    case 'bassoon':
      return 0.018;
    case 'english-horn':
      return 0.014;
    case 'oboe':
      return 0.012;
    case 'baritone-sax':
      return 0.013;
    case 'tenor-sax':
      return 0.011;
    case 'alto-sax':
      return 0.009;
    case 'soprano-sax':
      return 0.008;
    case 'clarinet':
    default:
      return 0.007;
  }
}

export function createReedBreathNoiseBed(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  stopTime: number,
  fundamentalHz: number,
  velocityGain: number,
  kind: ReedWoodwindKind
): ReedBreathNoiseBed | null {
  if (typeof audioContext.createBufferSource !== 'function' || typeof audioContext.createBuffer !== 'function') {
    return null;
  }

  const sampleRate = audioContext.sampleRate || 44100;
  const durationSeconds = Math.max(0.05, stopTime - startTime);
  const length = Math.max(1, Math.round(durationSeconds * sampleRate));
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }

  const noiseSource = audioContext.createBufferSource();
  noiseSource.buffer = buffer;

  // Lowpass, same shape as the free-reed breath/bellows bed: a gentle
  // turbulent hiss under the tone, not a bandpassed texture centered on
  // a resonance (docs/reed-woodwind-research.md section 5).
  const filter = audioContext.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(Math.max(700, Math.min(3000, fundamentalHz * 1.8)), startTime);
  filter.Q.setValueAtTime(0.5, startTime);

  const gain = audioContext.createGain();
  const peakGain = breathNoiseLevelForKind(kind) * velocityGain;
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.015);
  gain.gain.setValueAtTime(peakGain, Math.max(startTime + 0.015, stopTime - 0.03));
  gain.gain.exponentialRampToValueAtTime(0.0001, stopTime);

  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);

  noiseSource.start(startTime);
  noiseSource.stop(stopTime + 0.02);

  return { noiseSource, filter, gain };
}

export interface ReedOscillator {
  oscillator: OscillatorNodeLike;
  gain: GainNodeLike;
  partialRatio: number;
}

export interface ScheduledReedWoodwindVoice extends ScheduledVoice {
  fundamentalHz: number;
  kind: ReedWoodwindKind;
  mechanism: ReedMechanism;
  oscillators: ReedOscillator[];
  noiseBed: ReedBreathNoiseBed | null;
  noteGain: GainNodeLike;
}

export interface ScheduleReedWoodwindVoiceOptions {
  destination?: AudioNodeLike;
}

/**
 * Schedules one reed-woodwind note for the given `kind`: the partial
 * bank for that instrument's reed mechanism (single-reed-conical,
 * single-reed-cylindrical, or double-reed), a brief reed-lock-in
 * pitch-overshoot attack, a near-flat sustained hold while blown, and a
 * continuous breath-noise bed under the tone.
 */
export function scheduleReedWoodwindVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  assignment: PlaybackAssignment,
  kind: ReedWoodwindKind,
  options: ScheduleReedWoodwindVoiceOptions = {}
): ScheduledReedWoodwindVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const duration = Math.max(MIN_DEFAULT_DURATION_SECONDS, event.duration);
  const stopTime = startTime + duration;

  const destination = options.destination ?? audioContext.destination;
  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const velocityGain = velocityToReedGain(event.velocity);
  const lockInSeconds = Math.min(REED_LOCK_IN_SECONDS, duration / 2);
  const mechanism = reedMechanismForKind(kind);
  const brightness = reedBrightnessForKind(kind);
  const partials = reedPartialsForKind(kind);

  const noteGain = audioContext.createGain();
  noteGain.connect(destination);

  const voiceLevel = mechanism === 'double-reed' ? 0.12 : 0.14;
  const peakGain = voiceLevel * velocityGain;
  // Near-flat sustain while blown: attack straight to the held level,
  // flat hold, release -- the same self-sustaining-oscillator envelope
  // shape the brass/bowed-string/wind-organ voices use, since a blown
  // reed keeps speaking at constant level as long as breath pressure is
  // maintained (docs/reed-woodwind-research.md section 4).
  noteGain.gain.setValueAtTime(0.0001, startTime);
  noteGain.gain.linearRampToValueAtTime(peakGain, startTime + lockInSeconds);
  noteGain.gain.setValueAtTime(peakGain, Math.max(startTime + lockInSeconds, stopTime - RELEASE_SECONDS));
  noteGain.gain.exponentialRampToValueAtTime(0.0001, stopTime);

  const partialGainSum = partials.reduce((sum, partial) => sum + partial.gain, 0);
  const oscillators: ReedOscillator[] = [];

  for (const partial of partials) {
    const targetFrequencyHz = fundamentalHz * partial.ratio;
    const partialGainNode = audioContext.createGain();
    const weightedGain = partial.ratio === 1 ? partial.gain : partial.gain * brightness;
    partialGainNode.gain.setValueAtTime(weightedGain / partialGainSum, startTime);
    partialGainNode.connect(noteGain);

    const oscillator = audioContext.createOscillator();
    // A blown reed's own beating waveform reads closer to a sawtooth
    // than a clean sine -- the pressure-controlled-valve excitation
    // couples energy into many partials at once, same carrier choice as
    // the free-reed/wind-organ/calliope voices for their own richer-
    // than-sine excitations (docs/reed-woodwind-research.md section 2).
    oscillator.type = 'sawtooth';

    // Reed lock-in: overshoot-then-settle, reimplemented independently
    // from `free-reed-voice.ts`'s analogous transient per this repo's
    // per-family-duplication convention (docs/reed-woodwind-research.md
    // section 4).
    oscillator.frequency.setValueAtTime(targetFrequencyHz * LOCK_IN_OVERSHOOT_RATIO, startTime);
    oscillator.frequency.linearRampToValueAtTime(targetFrequencyHz / LOCK_IN_OVERSHOOT_RATIO, startTime + lockInSeconds * 0.5);
    oscillator.frequency.linearRampToValueAtTime(targetFrequencyHz, startTime + lockInSeconds);

    oscillator.connect(partialGainNode);
    oscillator.start(startTime);
    oscillator.stop(stopTime + 0.02);

    oscillators.push({ oscillator, gain: partialGainNode, partialRatio: partial.ratio });
  }

  const noiseBed = createReedBreathNoiseBed(audioContext, destination, startTime, stopTime, fundamentalHz, velocityGain, kind);

  return {
    event,
    startTime,
    stopTime,
    assignment,
    source: oscillators[0]?.oscillator ?? null,
    gainNode: noteGain,
    fundamentalHz,
    kind,
    mechanism,
    oscillators,
    noiseBed,
    noteGain,
  };
}

// ---------------------------------------------------------------------
// InstrumentFamilyVoiceHandler wiring
// ---------------------------------------------------------------------

function makeReedHandler(name: string, program: number, kind: ReedWoodwindKind): InstrumentFamilyVoiceHandler {
  return {
    name,
    programRange: [program, program],
    schedule(audioContext, event, shiftedEvent, assignment, context) {
      const voice = scheduleReedWoodwindVoice(audioContext, shiftedEvent, assignment, kind, { destination: context.destination });
      return { ...voice, event };
    },
  };
}

export const sopranoSaxVoice: InstrumentFamilyVoiceHandler = makeReedHandler('soprano-sax', SOPRANO_SAX_PROGRAM, 'soprano-sax');
export const altoSaxVoice: InstrumentFamilyVoiceHandler = makeReedHandler('alto-sax', ALTO_SAX_PROGRAM, 'alto-sax');
export const tenorSaxVoice: InstrumentFamilyVoiceHandler = makeReedHandler('tenor-sax', TENOR_SAX_PROGRAM, 'tenor-sax');
export const baritoneSaxVoice: InstrumentFamilyVoiceHandler = makeReedHandler('baritone-sax', BARITONE_SAX_PROGRAM, 'baritone-sax');
export const oboeVoice: InstrumentFamilyVoiceHandler = makeReedHandler('oboe', OBOE_PROGRAM, 'oboe');
export const englishHornVoice: InstrumentFamilyVoiceHandler = makeReedHandler('english-horn', ENGLISH_HORN_PROGRAM, 'english-horn');
export const bassoonVoice: InstrumentFamilyVoiceHandler = makeReedHandler('bassoon', BASSOON_PROGRAM, 'bassoon');
export const clarinetVoice: InstrumentFamilyVoiceHandler = makeReedHandler('clarinet', CLARINET_PROGRAM, 'clarinet');

/** All eight Reed-family handlers (GM 64-71), in GM program order -- a
 * caller can spread this onto `INSTRUMENT_FAMILY_VOICES`
 * (`instrument-family-voices.ts`), mirroring `GUITAR_BASS_VOICES`'s
 * convention in `guitar-bass-voices.ts`. */
export const REED_WOODWIND_VOICES: readonly InstrumentFamilyVoiceHandler[] = [
  sopranoSaxVoice,
  altoSaxVoice,
  tenorSaxVoice,
  baritoneSaxVoice,
  oboeVoice,
  englishHornVoice,
  bassoonVoice,
  clarinetVoice,
];

export type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
};
