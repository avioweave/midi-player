/**
 * GM Pipe family, GM programs 72-79 (0-indexed): Piccolo, Flute,
 * Recorder, Pan Flute, Blown Bottle, Shakuhachi, Whistle, Ocarina. All
 * eight are BLOWN EDGE-TONE/FIPPLE instruments -- an air jet striking an
 * edge, no reed at all -- the SAME excitation family `calliope-voice.ts`
 * models for a steam-pressure whistle-pipe and `organ-voice.ts` models
 * for wind-organ flue pipes (GM 18-19), just at ordinary human-breath
 * pressure instead of steam or bellows-driven organ wind. This file
 * reuses that design vocabulary (gentler, cleaner chiff attack; flat
 * sustained hold; the same Fletcher jet-drive citations already used in
 * `docs/calliope-acoustics-research.md`) while distinguishing FIVE real
 * acoustic sub-cases within the family:
 *
 *  - OPEN FLUTE (Piccolo, Flute, GM 72-73): open, overblown instruments
 *    speaking close to the full harmonic series; Piccolo is much
 *    higher/brighter/smaller than Flute.
 *  - FIPPLE/DUCT (Recorder, Whistle, Ocarina, GM 74/78/79): a narrower,
 *    purer, more sine-like tone with far fewer strong upper harmonics
 *    than an open flute.
 *  - STOPPED PIPE (Pan Flute, GM 75): each tube stopped at one end --
 *    the same stopped-cylindrical-pipe physics as the clarinet
 *    (`reed-woodwind-voice.ts`), suppressing even harmonics.
 *  - BREATHY END-BLOWN (Shakuhachi, GM 77): a famously breathy,
 *    noise-rich tone -- more continuous breath noise than any other
 *    pipe instrument in this family.
 *  - HELMHOLTZ RESONATOR (Blown Bottle, GM 76): the simplest possible
 *    edge-tone excitation, nearly pure sine with almost no harmonics.
 *
 * See `docs/edge-tone-pipe-research.md` for the full citation-backed
 * grounding (shares several Fletcher/HyperPhysics jet-drive sources
 * already cited in `docs/calliope-acoustics-research.md`). Deliberately
 * additive and separate from `engine.ts` / `instrument-family-voices.ts`:
 * this file does not modify either. A caller wires the exported handlers
 * in by pushing `EDGE_TONE_PIPE_VOICES` (or the individual consts) onto
 * `INSTRUMENT_FAMILY_VOICES` (`instrument-family-voices.ts`) -- a
 * one-line addition left to the parent, per this file's own scope.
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
const PICCOLO_PROGRAM = 72;
const FLUTE_PROGRAM = 73;
const RECORDER_PROGRAM = 74;
const PAN_FLUTE_PROGRAM = 75;
const BLOWN_BOTTLE_PROGRAM = 76;
const SHAKUHACHI_PROGRAM = 77;
const WHISTLE_PROGRAM = 78;
const OCARINA_PROGRAM = 79;

const MIN_DEFAULT_DURATION_SECONDS = 0.05;

/** The eight GM Pipe-family instruments -- drives which partial bank,
 * brightness factor, and breath-noise level a note gets below. */
export type EdgeTonePipeKind =
  | 'piccolo'
  | 'flute'
  | 'recorder'
  | 'pan-flute'
  | 'blown-bottle'
  | 'shakuhachi'
  | 'whistle'
  | 'ocarina';

/** Which of the five edge-tone sub-mechanisms a `EdgeTonePipeKind` uses
 * -- `pipeMechanismForKind()` below is the single place this mapping is
 * made. */
export type EdgeTonePipeMechanism = 'open-flute' | 'fipple-duct' | 'stopped-pipe' | 'breathy-end-blown' | 'helmholtz';

export function pipeMechanismForKind(kind: EdgeTonePipeKind): EdgeTonePipeMechanism {
  switch (kind) {
    case 'piccolo':
    case 'flute':
      return 'open-flute';
    case 'pan-flute':
      return 'stopped-pipe';
    case 'blown-bottle':
      return 'helmholtz';
    case 'shakuhachi':
      return 'breathy-end-blown';
    case 'recorder':
    case 'whistle':
    case 'ocarina':
    default:
      return 'fipple-duct';
  }
}

export interface PipePartial {
  ratio: number;
  gain: number;
}

/**
 * Open flute (Piccolo/Flute): open, overblown instruments speaking
 * close to the full integer harmonic series -- the same open-pipe
 * acoustic signature the wind-organ flue pipes use (docs/organ-
 * research.md section 3.1), just at breath pressure and with a softer
 * upper-partial falloff than a pipe-organ rank (docs/edge-tone-pipe-
 * research.md section 2.1).
 */
export const OPEN_FLUTE_PARTIALS: readonly PipePartial[] = [
  { ratio: 1, gain: 1 },
  { ratio: 2, gain: 0.5 },
  { ratio: 3, gain: 0.3 },
  { ratio: 4, gain: 0.18 },
  { ratio: 5, gain: 0.1 },
];

/**
 * Fipple/duct (Recorder, Whistle, Ocarina): a narrower, purer, more
 * sine-like tone with far fewer strong upper harmonics than an open
 * flute -- the fipple duct pre-shapes the air jet into a narrower,
 * cleaner stream than an open embouchure hole, a well-documented
 * acoustic difference (docs/edge-tone-pipe-research.md section 2.2).
 */
export const FIPPLE_DUCT_PARTIALS: readonly PipePartial[] = [
  { ratio: 1, gain: 1 },
  { ratio: 2, gain: 0.22 },
  { ratio: 3, gain: 0.1 },
];

/**
 * Pan Flute: each tube is STOPPED at one end, the same stopped-
 * cylindrical-pipe physics as the clarinet's cylindrical bore
 * (`reed-woodwind-voice.ts`'s `CLARINET_PARTIALS`) -- even harmonics
 * strongly suppressed relative to the odd series (docs/edge-tone-pipe-
 * research.md section 2.3). Reimplemented independently here rather
 * than imported, per this repo's per-family-duplication convention.
 */
export const PAN_FLUTE_PARTIALS: readonly PipePartial[] = [
  { ratio: 1, gain: 1 },
  { ratio: 3, gain: 0.35 },
  { ratio: 5, gain: 0.12 },
];

/**
 * Shakuhachi: similar underlying partial content to the other fipple-
 * less open pipes, but this instrument's defining character is carried
 * far more by its breath-noise bed (see `breathNoiseLevelForKind()`)
 * than by extra harmonic partials -- the famously breathy, noise-rich
 * tone is a NOISE property, not a spectral-partial property (docs/edge-
 * tone-pipe-research.md section 2.4).
 */
export const SHAKUHACHI_PARTIALS: readonly PipePartial[] = [
  { ratio: 1, gain: 1 },
  { ratio: 2, gain: 0.3 },
  { ratio: 3, gain: 0.15 },
];

/**
 * Blown Bottle: the simplest possible edge-tone excitation -- a
 * Helmholtz resonator driven by breath across its neck -- nearly pure
 * sine with almost no harmonic content at all (docs/edge-tone-pipe-
 * research.md section 2.5). Deliberately the sparsest partial bank in
 * this entire module.
 */
export const BLOWN_BOTTLE_PARTIALS: readonly PipePartial[] = [
  { ratio: 1, gain: 1 },
  { ratio: 2, gain: 0.04 },
];

export function pipePartialsForKind(kind: EdgeTonePipeKind): readonly PipePartial[] {
  const mechanism = pipeMechanismForKind(kind);
  switch (mechanism) {
    case 'stopped-pipe':
      return PAN_FLUTE_PARTIALS;
    case 'helmholtz':
      return BLOWN_BOTTLE_PARTIALS;
    case 'breathy-end-blown':
      return SHAKUHACHI_PARTIALS;
    case 'fipple-duct':
      return FIPPLE_DUCT_PARTIALS;
    case 'open-flute':
    default:
      return OPEN_FLUTE_PARTIALS;
  }
}

/** Within each mechanism, register/instrument size still shapes
 * brightness -- Piccolo reads much brighter than Flute for the same
 * open-flute mechanism (docs/edge-tone-pipe-research.md section 2.1) --
 * scales each partial's gain above the fundamental. */
function pipeBrightnessForKind(kind: EdgeTonePipeKind): number {
  switch (kind) {
    case 'piccolo':
      return 1.3;
    case 'flute':
      return 1.0;
    case 'whistle':
      return 1.1;
    case 'ocarina':
      return 0.75;
    case 'recorder':
      return 0.9;
    case 'pan-flute':
      return 1.0;
    case 'shakuhachi':
      return 0.8;
    case 'blown-bottle':
    default:
      return 0.6;
  }
}

/** Breath-pressure-driven dynamics, reimplemented independently from
 * (not imported from) `reed-woodwind-voice.ts`'s analogous curve -- a
 * real, audible loudness control but not as wide as a struck-string
 * voice's strike-force range (docs/edge-tone-pipe-research.md section
 * 3). */
const PIPE_VELOCITY_GAIN_FLOOR = 0.4;
const PIPE_VELOCITY_GAIN_BONUS = 0.6;

export function velocityToPipeGain(velocity: number): number {
  const normalized = Math.max(0, Math.min(1, velocity / 110));
  return PIPE_VELOCITY_GAIN_FLOOR + PIPE_VELOCITY_GAIN_BONUS * normalized;
}

/**
 * Edge-tone "lock-in": the air jet's oscillation against the edge takes
 * a brief moment to settle into the pipe's driven resonant frequency --
 * the same idea as the reed instruments' reed-lock-in transient
 * (`reed-woodwind-voice.ts`), reimplemented independently here since the
 * physical mechanism (jet-edge interaction, not a vibrating reed) is
 * different (docs/edge-tone-pipe-research.md section 4, citing the same
 * Fletcher jet-drive papers as docs/calliope-acoustics-research.md
 * reference [9]). Deliberately brief and GENTLE: this is ordinary
 * human-breath pressure, not calliope-grade steam, so there is no slow
 * pressure-build chiff here (`calliopeAttackSeconds()` in
 * `calliope-voice.ts` is 45-95ms; this is an order of magnitude faster).
 */
export const PIPE_LOCK_IN_SECONDS = 0.01;
const RELEASE_SECONDS = 0.03;

/**
 * Gentle attack-transient chiff noise burst: present only briefly at
 * note-on (unlike the calliope's continuous steam-jet noise bed), the
 * same jet-drive-transient physics as `organ-voice.ts`'s
 * `createWindOrganChiff()` and `calliope-voice.ts`'s noisy steam chiff,
 * but cleaner/quieter still, since ordinary breath pressure builds even
 * faster and more cleanly than organ-blower wind (docs/edge-tone-pipe-
 * research.md section 4, citing the same Fletcher 1976c transient-
 * scaling-law paper already referenced by docs/calliope-acoustics-
 * research.md reference [9]).
 */
export interface EdgeToneChiffTransient {
  noiseSource: AudioBufferSourceNodeLike;
  filter: BiquadFilterNodeLike;
  gain: GainNodeLike;
}

const CHIFF_DURATION_SECONDS = 0.015;

function chiffLevelForKind(kind: EdgeTonePipeKind): number {
  switch (kind) {
    case 'piccolo':
      return 0.045;
    case 'flute':
      return 0.04;
    case 'recorder':
    case 'whistle':
    case 'ocarina':
      return 0.03;
    case 'pan-flute':
      return 0.035;
    case 'shakuhachi':
      return 0.025;
    case 'blown-bottle':
    default:
      return 0.012;
  }
}

export function createEdgeToneChiff(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  fundamentalHz: number,
  velocityGain: number,
  kind: EdgeTonePipeKind
): EdgeToneChiffTransient | null {
  if (typeof audioContext.createBufferSource !== 'function' || typeof audioContext.createBuffer !== 'function') {
    return null;
  }

  const sampleRate = audioContext.sampleRate || 44100;
  const length = Math.max(1, Math.round(CHIFF_DURATION_SECONDS * sampleRate));
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }

  const noiseSource = audioContext.createBufferSource();
  noiseSource.buffer = buffer;

  // Bandpass around the fundamental, the same shape as the calliope/
  // wind-organ chiff -- same underlying jet-drive-transient physics.
  const filter = audioContext.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(Math.min(7000, fundamentalHz * 2.5), startTime);
  filter.Q.setValueAtTime(1.2, startTime);

  const gain = audioContext.createGain();
  const peakGain = chiffLevelForKind(kind) * velocityGain;
  gain.gain.setValueAtTime(peakGain, startTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + CHIFF_DURATION_SECONDS);

  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);

  noiseSource.start(startTime);
  noiseSource.stop(startTime + CHIFF_DURATION_SECONDS + 0.01);

  return { noiseSource, filter, gain };
}

/**
 * Continuous breath-noise bed: structurally the same device as
 * `calliope-voice.ts`'s `createCalliopeNoiseBed()` (bandpassed noise for
 * the note's whole duration), reimplemented independently here. Level
 * varies sharply by kind: Shakuhachi carries by far the most (its
 * famously breathy, noise-rich end-blown tone, docs/edge-tone-pipe-
 * research.md section 2.4), the fipple/duct instruments and open flutes
 * a modest amount, and Blown Bottle almost none -- a Helmholtz resonator
 * driven gently across a bottle neck is about the cleanest, least
 * turbulent edge-tone excitation in the whole family (docs/edge-tone-
 * pipe-research.md section 2.5).
 */
export interface PipeBreathNoiseBed {
  noiseSource: AudioBufferSourceNodeLike;
  filter: BiquadFilterNodeLike;
  gain: GainNodeLike;
}

function breathNoiseLevelForKind(kind: EdgeTonePipeKind): number {
  switch (kind) {
    case 'shakuhachi':
      return 0.05;
    case 'piccolo':
      return 0.02;
    case 'flute':
      return 0.022;
    case 'recorder':
      return 0.015;
    case 'whistle':
      return 0.012;
    case 'ocarina':
      return 0.013;
    case 'pan-flute':
      return 0.017;
    case 'blown-bottle':
    default:
      return 0.003;
  }
}

export function createPipeBreathNoiseBed(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  stopTime: number,
  fundamentalHz: number,
  velocityGain: number,
  kind: EdgeTonePipeKind
): PipeBreathNoiseBed | null {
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

  // Bandpass around the fundamental region, same family of device as
  // the calliope's noise bed -- turbulent jet/breath noise reading
  // broadband around the driven tone's own frequency, not as a separate
  // high "hiss" band.
  const filter = audioContext.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(Math.min(6000, fundamentalHz * 2.2), startTime);
  filter.Q.setValueAtTime(0.9, startTime);

  const gain = audioContext.createGain();
  const peakGain = breathNoiseLevelForKind(kind) * velocityGain;
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.015);
  gain.gain.setValueAtTime(peakGain, Math.max(startTime + 0.015, stopTime - 0.025));
  gain.gain.exponentialRampToValueAtTime(0.0001, stopTime);

  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);

  noiseSource.start(startTime);
  noiseSource.stop(stopTime + 0.02);

  return { noiseSource, filter, gain };
}

export interface PipeOscillator {
  oscillator: OscillatorNodeLike;
  gain: GainNodeLike;
  partialRatio: number;
}

export interface ScheduledEdgeTonePipeVoice extends ScheduledVoice {
  fundamentalHz: number;
  kind: EdgeTonePipeKind;
  mechanism: EdgeTonePipeMechanism;
  oscillators: PipeOscillator[];
  chiff: EdgeToneChiffTransient | null;
  noiseBed: PipeBreathNoiseBed | null;
  noteGain: GainNodeLike;
}

export interface ScheduleEdgeTonePipeVoiceOptions {
  destination?: AudioNodeLike;
}

/**
 * Schedules one edge-tone/fipple pipe note for the given `kind`: the
 * partial bank for that instrument's sub-mechanism (open-flute, fipple-
 * duct, stopped-pipe, breathy-end-blown, or helmholtz), a brief gentle
 * jet-lock-in attack plus a short attack-transient chiff burst, a
 * near-flat sustained hold while blown, and a continuous breath-noise
 * bed under the tone whose level is sharply kind-dependent.
 */
export function scheduleEdgeTonePipeVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  assignment: PlaybackAssignment,
  kind: EdgeTonePipeKind,
  options: ScheduleEdgeTonePipeVoiceOptions = {}
): ScheduledEdgeTonePipeVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const duration = Math.max(MIN_DEFAULT_DURATION_SECONDS, event.duration);
  const stopTime = startTime + duration;

  const destination = options.destination ?? audioContext.destination;
  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const velocityGain = velocityToPipeGain(event.velocity);
  const lockInSeconds = Math.min(PIPE_LOCK_IN_SECONDS, duration / 2);
  const mechanism = pipeMechanismForKind(kind);
  const brightness = pipeBrightnessForKind(kind);
  const partials = pipePartialsForKind(kind);

  const noteGain = audioContext.createGain();
  noteGain.connect(destination);

  const voiceLevel = mechanism === 'helmholtz' ? 0.16 : 0.13;
  const peakGain = voiceLevel * velocityGain;
  // Flat sustained hold while blown: attack to the held level, flat
  // hold, release -- the same steady-state envelope shape as the wind-
  // organ flue pipes / calliope voice, since an edge-tone pipe keeps
  // speaking at constant level as long as breath pressure is maintained
  // (docs/edge-tone-pipe-research.md section 4).
  noteGain.gain.setValueAtTime(0.0001, startTime);
  noteGain.gain.linearRampToValueAtTime(peakGain, startTime + lockInSeconds);
  noteGain.gain.setValueAtTime(peakGain, Math.max(startTime + lockInSeconds, stopTime - RELEASE_SECONDS));
  noteGain.gain.exponentialRampToValueAtTime(0.0001, stopTime);

  const partialGainSum = partials.reduce((sum, partial) => sum + partial.gain, 0);
  const oscillators: PipeOscillator[] = [];

  for (const partial of partials) {
    const targetFrequencyHz = fundamentalHz * partial.ratio;
    const partialGainNode = audioContext.createGain();
    const weightedGain = partial.ratio === 1 ? partial.gain : partial.gain * brightness;
    partialGainNode.gain.setValueAtTime(weightedGain / partialGainSum, startTime);
    partialGainNode.connect(noteGain);

    const oscillator = audioContext.createOscillator();
    // An edge-tone pipe's own jet-drive excitation is genuinely closer
    // to a sine than a reed instrument's beating waveform, ESPECIALLY
    // for the fipple/duct and helmholtz mechanisms (a pre-shaped, narrow
    // jet couples far less broadband energy into the resonator than an
    // open embouchure hole) -- unlike the reed/free-reed/calliope voices'
    // sawtooth carriers, this module uses a sine carrier for every
    // mechanism and lets the explicit per-partial gain bank (above) do
    // all of the harmonic-richness shaping (docs/edge-tone-pipe-research.md
    // section 2).
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(targetFrequencyHz, startTime);

    oscillator.connect(partialGainNode);
    oscillator.start(startTime);
    oscillator.stop(stopTime + 0.02);

    oscillators.push({ oscillator, gain: partialGainNode, partialRatio: partial.ratio });
  }

  const chiff = createEdgeToneChiff(audioContext, destination, startTime, fundamentalHz, velocityGain, kind);
  const noiseBed = createPipeBreathNoiseBed(audioContext, destination, startTime, stopTime, fundamentalHz, velocityGain, kind);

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
    chiff,
    noiseBed,
    noteGain,
  };
}

// ---------------------------------------------------------------------
// InstrumentFamilyVoiceHandler wiring
// ---------------------------------------------------------------------

function makePipeHandler(name: string, program: number, kind: EdgeTonePipeKind): InstrumentFamilyVoiceHandler {
  return {
    name,
    programRange: [program, program],
    schedule(audioContext, event, shiftedEvent, assignment, context) {
      const voice = scheduleEdgeTonePipeVoice(audioContext, shiftedEvent, assignment, kind, { destination: context.destination });
      return { ...voice, event };
    },
  };
}

export const piccoloVoice: InstrumentFamilyVoiceHandler = makePipeHandler('piccolo', PICCOLO_PROGRAM, 'piccolo');
export const fluteVoice: InstrumentFamilyVoiceHandler = makePipeHandler('flute', FLUTE_PROGRAM, 'flute');
export const recorderVoice: InstrumentFamilyVoiceHandler = makePipeHandler('recorder', RECORDER_PROGRAM, 'recorder');
export const panFluteVoice: InstrumentFamilyVoiceHandler = makePipeHandler('pan-flute', PAN_FLUTE_PROGRAM, 'pan-flute');
export const blownBottleVoice: InstrumentFamilyVoiceHandler = makePipeHandler('blown-bottle', BLOWN_BOTTLE_PROGRAM, 'blown-bottle');
export const shakuhachiVoice: InstrumentFamilyVoiceHandler = makePipeHandler('shakuhachi', SHAKUHACHI_PROGRAM, 'shakuhachi');
export const whistleVoice: InstrumentFamilyVoiceHandler = makePipeHandler('whistle', WHISTLE_PROGRAM, 'whistle');
export const ocarinaVoice: InstrumentFamilyVoiceHandler = makePipeHandler('ocarina', OCARINA_PROGRAM, 'ocarina');

/** All eight Pipe-family handlers (GM 72-79), in GM program order -- a
 * caller can spread this onto `INSTRUMENT_FAMILY_VOICES`
 * (`instrument-family-voices.ts`), mirroring `GUITAR_BASS_VOICES`'s
 * convention in `guitar-bass-voices.ts`. */
export const EDGE_TONE_PIPE_VOICES: readonly InstrumentFamilyVoiceHandler[] = [
  piccoloVoice,
  fluteVoice,
  recorderVoice,
  panFluteVoice,
  blownBottleVoice,
  shakuhachiVoice,
  whistleVoice,
  ocarinaVoice,
];

export type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
};
