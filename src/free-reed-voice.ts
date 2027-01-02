/**
 * GM Free-Reed family, GM programs 20-23 (0-indexed): Reed Organ,
 * Accordion, Harmonica, Tango Accordion. All four are genuinely FREE-REED
 * instruments -- a thin reed vibrates near a slot at a frequency close to
 * (but not exactly) its own fixed mechanical resonance, driven by air
 * pressure from bellows (reed organ, accordion, tango accordion) or
 * breath (harmonica) -- a different excitation mechanism from both the
 * electromechanical tonewheel organ (GM 16-17) and the wind-driven flue
 * pipe organ (GM 18-19) modeled in `organ-voice.ts`.
 *
 * See `docs/free-reed-research.md` for the full citation-backed
 * grounding. Deliberately additive and separate from `engine.ts` /
 * `instrument-family-voices.ts`: this file does not modify either. A
 * caller wires the exported handlers in by pushing `FREE_REED_VOICES`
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
const REED_ORGAN_PROGRAM = 20;
const ACCORDION_PROGRAM = 21;
const HARMONICA_PROGRAM = 22;
const TANGO_ACCORDION_PROGRAM = 23;

const MIN_DEFAULT_DURATION_SECONDS = 0.05;

/** Which of the four free-reed instruments a note belongs to -- drives
 * the breath/bellows noise-bed level and partial brightness below, since
 * all four share one excitation mechanism but differ in driving force
 * (breath vs. bellows) and body/registration. */
export type FreeReedKind = 'reed-organ' | 'accordion' | 'harmonica' | 'tango-accordion';

/**
 * A free reed's spectrum is close to harmonic but REED-COLORED: the
 * reed's own damped mechanical response and its interaction with the air
 * column shape a spectrum richer in low/mid harmonics than a pure tone,
 * without the organ flue pipe's clean register-dependent partial
 * selection (docs/free-reed-research.md section 2). One shared partial
 * set is used for all four instruments; only the fundamental's relative
 * weighting and brightness differ per `FreeReedKind` (see
 * `freeReedBrightnessForKind()`).
 */
export interface FreeReedPartial {
  ratio: number;
  gain: number;
}

export const FREE_REED_PARTIALS: readonly FreeReedPartial[] = [
  { ratio: 1, gain: 1 },
  { ratio: 2, gain: 0.55 },
  { ratio: 3, gain: 0.4 },
  { ratio: 4, gain: 0.22 },
  { ratio: 5, gain: 0.15 },
];

/** Harmonica reeds (small, stiff, breath-driven at comparatively high
 * pressure) read brighter than the larger bellows-driven reeds of a reed
 * organ or accordion (docs/free-reed-research.md section 2.2) -- scales
 * each partial's gain above the fundamental by this per-kind factor. */
function freeReedBrightnessForKind(kind: FreeReedKind): number {
  switch (kind) {
    case 'harmonica':
      return 1.15;
    case 'accordion':
    case 'tango-accordion':
      return 1.0;
    case 'reed-organ':
    default:
      return 0.85;
  }
}

/** Free reeds are driven continuously by bellows/breath pressure, which
 * DOES scale a player's control over loudness much more directly than
 * either organ mechanism above (a harder-pumped bellows or harder breath
 * really is louder, not just "more stops pulled") -- so velocity maps
 * across a genuinely wide band here, docs/free-reed-research.md section
 * 3, in deliberate contrast to `organ-voice.ts`'s moderate band and the
 * calliope's near-flat valve behavior. */
const FREE_REED_VELOCITY_GAIN_FLOOR = 0.3;
const FREE_REED_VELOCITY_GAIN_BONUS = 0.7;

export function velocityToFreeReedGain(velocity: number): number {
  const normalized = Math.max(0, Math.min(1, velocity / 110));
  return FREE_REED_VELOCITY_GAIN_FLOOR + FREE_REED_VELOCITY_GAIN_BONUS * normalized;
}

/**
 * A free reed does not speak instantly at its final, stable pitch: it
 * takes a brief moment for the reed's own oscillation to "lock in" to
 * the frequency the air column drives it toward, during which pitch and
 * amplitude are both briefly unstable (overshoot-and-settle, not a
 * monotonic ramp) before the reed locks into its steady driven frequency
 * (docs/free-reed-research.md section 2.1). This is a short, reed-sized
 * instability -- far briefer than the calliope's slow pressure-build
 * scoop or even the gentle wind-organ chiff in `organ-voice.ts`.
 */
export const FREE_REED_LOCK_IN_SECONDS = 0.02;
const LOCK_IN_OVERSHOOT_RATIO = 1.03;
const RELEASE_SECONDS = 0.04;

/**
 * Breath/bellows noise bed: structurally the same device as the
 * calliope's continuous turbulent-jet noise bed (a band-filtered noise
 * source running for the note's whole duration, not just a transient),
 * but quieter and lowpass- rather than bandpass-filtered, because a
 * player's breath/bellows airflow under a free reed is a gentler,
 * lower-pressure turbulence source than a calliope's steam jet
 * (docs/free-reed-research.md section 4). Harmonica carries the most
 * (direct mouth breath into the reed plate); accordion/tango accordion a
 * moderate amount (bellows through a chamber); reed organ the least
 * (similar bellows mechanism, but typically enclosed/damped further by
 * the instrument's cabinet).
 */
export interface FreeReedNoiseBed {
  noiseSource: AudioBufferSourceNodeLike;
  filter: BiquadFilterNodeLike;
  gain: GainNodeLike;
}

function noiseBedLevelForKind(kind: FreeReedKind): number {
  switch (kind) {
    case 'harmonica':
      return 0.045;
    case 'accordion':
    case 'tango-accordion':
      return 0.03;
    case 'reed-organ':
    default:
      return 0.015;
  }
}

export function createFreeReedNoiseBed(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  stopTime: number,
  fundamentalHz: number,
  velocityGain: number,
  kind: FreeReedKind
): FreeReedNoiseBed | null {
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

  // Lowpass, not bandpass: breath/bellows airflow noise under a free
  // reed reads as a gentle, muffled hiss rather than a tone-centered
  // bandpassed texture (docs/free-reed-research.md section 4) -- the
  // clearest acoustic-model distinction from the calliope's noise bed.
  const filter = audioContext.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(Math.max(600, Math.min(2500, fundamentalHz * 1.5)), startTime);
  filter.Q.setValueAtTime(0.5, startTime);

  const gain = audioContext.createGain();
  const peakGain = noiseBedLevelForKind(kind) * velocityGain;
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.02);
  gain.gain.setValueAtTime(peakGain, Math.max(startTime + 0.02, stopTime - 0.03));
  gain.gain.exponentialRampToValueAtTime(0.0001, stopTime);

  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);

  noiseSource.start(startTime);
  noiseSource.stop(stopTime + 0.02);

  return { noiseSource, filter, gain };
}

export interface FreeReedOscillator {
  oscillator: OscillatorNodeLike;
  gain: GainNodeLike;
  partialRatio: number;
}

export interface ScheduledFreeReedVoice extends ScheduledVoice {
  fundamentalHz: number;
  kind: FreeReedKind;
  oscillators: FreeReedOscillator[];
  noiseBed: FreeReedNoiseBed | null;
  noteGain: GainNodeLike;
}

export interface ScheduleFreeReedVoiceOptions {
  destination?: AudioNodeLike;
}

/**
 * Schedules one free-reed note (Reed Organ, Accordion, Harmonica, or
 * Tango Accordion per `kind`): a near-harmonic, reed-colored partial
 * bank, a brief reed-lock-in pitch/amplitude overshoot at the attack, a
 * wide bellows/breath-driven velocity-to-gain curve, and a continuous
 * breath/bellows noise bed under the tone (level/filtering tuned per
 * `kind`).
 */
export function scheduleFreeReedVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  assignment: PlaybackAssignment,
  kind: FreeReedKind,
  options: ScheduleFreeReedVoiceOptions = {}
): ScheduledFreeReedVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const duration = Math.max(MIN_DEFAULT_DURATION_SECONDS, event.duration);
  const stopTime = startTime + duration;

  const destination = options.destination ?? audioContext.destination;
  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const velocityGain = velocityToFreeReedGain(event.velocity);
  const lockInSeconds = Math.min(FREE_REED_LOCK_IN_SECONDS, duration / 2);
  const brightness = freeReedBrightnessForKind(kind);

  const noteGain = audioContext.createGain();
  noteGain.connect(destination);

  const voiceLevel = 0.15;
  const peakGain = voiceLevel * velocityGain;
  noteGain.gain.setValueAtTime(0.0001, startTime);
  noteGain.gain.linearRampToValueAtTime(peakGain, startTime + lockInSeconds);
  noteGain.gain.setValueAtTime(peakGain, Math.max(startTime + lockInSeconds, stopTime - RELEASE_SECONDS));
  noteGain.gain.exponentialRampToValueAtTime(0.0001, stopTime);

  const partialGainSum = FREE_REED_PARTIALS.reduce((sum, partial) => sum + partial.gain, 0);
  const oscillators: FreeReedOscillator[] = [];

  for (const partial of FREE_REED_PARTIALS) {
    const targetFrequencyHz = fundamentalHz * partial.ratio;
    const partialGainNode = audioContext.createGain();
    const weightedGain = partial.ratio === 1 ? partial.gain : partial.gain * brightness;
    partialGainNode.gain.setValueAtTime(weightedGain / partialGainSum, startTime);
    partialGainNode.connect(noteGain);

    const oscillator = audioContext.createOscillator();
    // A free reed's own waveform (driven by the reed's near-on/off
    // airflow modulation against the slot) reads closer to a sawtooth
    // than a clean sine -- the same "richer than a pure tone" carrier
    // choice the calliope/wind-organ voices make for their own jet-drive
    // excitation, applied here for the reed's own buzz instead
    // (docs/free-reed-research.md section 2).
    oscillator.type = 'sawtooth';

    // Reed lock-in: a brief pitch OVERSHOOT-then-settle, not the organ
    // pipe's monotonic upward scoop -- the reed briefly overshoots its
    // eventual driven frequency before settling, per the cited free-reed
    // attack-transient literature (docs/free-reed-research.md section
    // 2.1). Modeled with three ramp points: overshoot, undershoot-back,
    // settle.
    oscillator.frequency.setValueAtTime(targetFrequencyHz * LOCK_IN_OVERSHOOT_RATIO, startTime);
    oscillator.frequency.linearRampToValueAtTime(targetFrequencyHz / LOCK_IN_OVERSHOOT_RATIO, startTime + lockInSeconds * 0.5);
    oscillator.frequency.linearRampToValueAtTime(targetFrequencyHz, startTime + lockInSeconds);

    oscillator.connect(partialGainNode);
    oscillator.start(startTime);
    oscillator.stop(stopTime + 0.02);

    oscillators.push({ oscillator, gain: partialGainNode, partialRatio: partial.ratio });
  }

  const noiseBed = createFreeReedNoiseBed(audioContext, destination, startTime, stopTime, fundamentalHz, velocityGain, kind);

  return {
    event,
    startTime,
    stopTime,
    assignment,
    source: oscillators[0]?.oscillator ?? null,
    gainNode: noteGain,
    fundamentalHz,
    kind,
    oscillators,
    noiseBed,
    noteGain,
  };
}

// ---------------------------------------------------------------------
// InstrumentFamilyVoiceHandler wiring
// ---------------------------------------------------------------------

export const reedOrganVoice: InstrumentFamilyVoiceHandler = {
  name: 'reed-organ',
  programRange: [REED_ORGAN_PROGRAM, REED_ORGAN_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const voice = scheduleFreeReedVoice(audioContext, shiftedEvent, assignment, 'reed-organ', { destination: context.destination });
    return { ...voice, event };
  },
};

export const accordionVoice: InstrumentFamilyVoiceHandler = {
  name: 'accordion',
  programRange: [ACCORDION_PROGRAM, ACCORDION_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const voice = scheduleFreeReedVoice(audioContext, shiftedEvent, assignment, 'accordion', { destination: context.destination });
    return { ...voice, event };
  },
};

export const harmonicaVoice: InstrumentFamilyVoiceHandler = {
  name: 'harmonica',
  programRange: [HARMONICA_PROGRAM, HARMONICA_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const voice = scheduleFreeReedVoice(audioContext, shiftedEvent, assignment, 'harmonica', { destination: context.destination });
    return { ...voice, event };
  },
};

export const tangoAccordionVoice: InstrumentFamilyVoiceHandler = {
  name: 'tango-accordion',
  programRange: [TANGO_ACCORDION_PROGRAM, TANGO_ACCORDION_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const voice = scheduleFreeReedVoice(audioContext, shiftedEvent, assignment, 'tango-accordion', { destination: context.destination });
    return { ...voice, event };
  },
};

/** All four Free-Reed-family handlers (GM 20-23), in GM program order --
 * a caller can spread this onto `INSTRUMENT_FAMILY_VOICES`
 * (`instrument-family-voices.ts`), mirroring `GUITAR_BASS_VOICES`'s
 * convention in `guitar-bass-voices.ts`. */
export const FREE_REED_VOICES: readonly InstrumentFamilyVoiceHandler[] = [
  reedOrganVoice,
  accordionVoice,
  harmonicaVoice,
  tangoAccordionVoice,
];

export type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
};
