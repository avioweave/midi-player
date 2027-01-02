/**
 * Thin per-program wiring over `bowed-string-voice.ts`'s shared model:
 * instantiates `InstrumentFamilyVoiceHandler`-shaped exports for the GM
 * Strings family's BOWED instruments (violin, viola, cello, contrabass --
 * GM 40-43) plus pizzicato strings (GM 45), so
 * `instrument-family-voices.ts`'s registry wiring (which this file does
 * NOT touch) is a short list of one-line additions.
 *
 * See `docs/bowed-string-research.md` for the acoustic grounding and
 * `bowed-string-voice.ts` for the shared physical model every bowed
 * handler below just parameterizes differently.
 *
 * GM program coverage (0-indexed program numbers):
 *   - 40 Violin, 41 Viola, 42 Cello, 43 Contrabass -> bowed-string model,
 *     each with its own body-resonance frequency (section 4) and
 *     register-appropriate brightness/partial-count baseline.
 *   - 45 Pizzicato Strings -> NOT bowed. This is a genuinely different,
 *     PLUCKED excitation (the task's own framing), so it is wired to
 *     REUSE this repo's existing plucked-string model
 *     (`plucked-string-voice.ts`) instead of the bowed model in this
 *     file -- a thin variant profile, not a new physical model.
 *
 * Deliberately NOT covered here (see `docs/bowed-string-research.md`
 * "What this prototype does not do" for why):
 *   - 44 Tremolo Strings: tremolo is a BOWING TECHNIQUE (rapid up/down
 *     bow strokes) layered on top of the same bowed-string physics
 *     modeled here, not a different excitation -- it needs its own
 *     rapid-retrigger/amplitude-modulation treatment to sound right,
 *     which this prototype explicitly defers rather than just aliasing
 *     it to one long bowed note.
 */
import type { NoteEvent, PlaybackAssignment } from './types.ts';
import type { AudioContextLike, ScheduledVoice } from './engine.ts';
import type { InstrumentFamilyVoiceContext, InstrumentFamilyVoiceHandler } from './instrument-family-voices.ts';
import { scheduleBowedStringVoice, type BowedStringProfile } from './bowed-string-voice.ts';
import { schedulePluckedStringVoice, type PluckedStringProfile } from './plucked-string-voice.ts';

/** GM program numbers (0-indexed) this module dispatches on. */
const VIOLIN_PROGRAM = 40;
const VIOLA_PROGRAM = 41;
const CELLO_PROGRAM = 42;
const CONTRABASS_PROGRAM = 43;
const PIZZICATO_STRINGS_PROGRAM = 45;

/**
 * Violin, GM program 40: the smallest, highest-pitched, and brightest
 * member of the family -- most partials, shallowest rolloff exponent
 * (richest in upper harmonics), and the highest body-resonance frequency
 * of the four (docs/bowed-string-research.md section 4: the violin's
 * main air/"A0" resonance is well documented in the ~270-280Hz range).
 */
export const VIOLIN_PROFILE: BowedStringProfile = {
  name: 'violin',
  partialCount: 12,
  harmonicRolloffExponent: 1.0,
  velocityBrightnessGrowth: 0.25,
  bodyResonance: { frequencyHz: 275, q: 1.4, gainDb: 5 },
  bowSettlingSeconds: 0.02,
  releaseSeconds: 0.05,
  bowNoiseCutoffHz: 5500,
};

/**
 * Viola, GM program 41: a fourth below the violin, slightly darker and
 * slightly slower to settle -- body-resonance frequency scaled down from
 * the violin's per the violin-family's well-documented size-vs-resonance
 * relationship (docs/bowed-string-research.md section 4), not a measured
 * value for a specific instrument.
 */
export const VIOLA_PROFILE: BowedStringProfile = {
  name: 'viola',
  partialCount: 11,
  harmonicRolloffExponent: 1.1,
  velocityBrightnessGrowth: 0.22,
  bodyResonance: { frequencyHz: 230, q: 1.3, gainDb: 5 },
  bowSettlingSeconds: 0.022,
  releaseSeconds: 0.055,
  bowNoiseCutoffHz: 5000,
};

/**
 * Cello, GM program 42: an octave below the viola, substantially darker
 * baseline timbre and a noticeably lower body resonance (docs/bowed-
 * string-research.md section 4 cites commonly-reported cello main-air
 * resonance figures in roughly the 100-110Hz range, well below the
 * violin/viola).
 */
export const CELLO_PROFILE: BowedStringProfile = {
  name: 'cello',
  partialCount: 10,
  harmonicRolloffExponent: 1.3,
  velocityBrightnessGrowth: 0.2,
  bodyResonance: { frequencyHz: 105, q: 1.2, gainDb: 6 },
  bowSettlingSeconds: 0.028,
  releaseSeconds: 0.07,
  bowNoiseCutoffHz: 4000,
};

/**
 * Contrabass (double bass), GM program 43: the largest, lowest, and
 * darkest member of the family, with the slowest bow-settling attack
 * (the biggest string mass takes the longest to lock into stable
 * Helmholtz motion) and the lowest body resonance of the four (docs/
 * bowed-string-research.md section 4 cites representative double-bass
 * main-air-resonance figures well under 100Hz, roughly in the 50-65Hz
 * range for a standard-size instrument -- stated as a simplifying
 * assumption, not a measured value, per the research doc).
 */
export const CONTRABASS_PROFILE: BowedStringProfile = {
  name: 'contrabass',
  partialCount: 8,
  harmonicRolloffExponent: 1.5,
  velocityBrightnessGrowth: 0.18,
  bodyResonance: { frequencyHz: 60, q: 1.1, gainDb: 6 },
  bowSettlingSeconds: 0.035,
  releaseSeconds: 0.09,
  bowNoiseCutoffHz: 3000,
};

/**
 * Pizzicato Strings, GM program 45: reuses the EXISTING plucked-string
 * model (`plucked-string-voice.ts`) rather than the bowed model above --
 * per the task's own framing, pizzicato is a genuinely different,
 * plucked excitation, not a bowing-technique variant. Profile values are
 * a violin-family-appropriate plucked-string preset: plucked nearer the
 * middle of the string than a guitar pick normally digs in (orchestral
 * pizzicato is usually played with the fleshy pad of the finger, not a
 * plectrum), a fast decay (pizzicato notes are characteristically short
 * and don't ring the way an open guitar string does), and no acoustic
 * body-resonance peaking filter distinct from the bowed instruments'
 * (left flat/null here -- this prototype does not attempt to reuse the
 * bowed profiles' body-resonance data for the plucked case).
 */
export const PIZZICATO_STRINGS_PROFILE: PluckedStringProfile = {
  name: 'pizzicato-strings',
  partialCount: 8,
  pluckPositionFraction: 0.2,
  fundamentalDecaySeconds: 0.5,
  decayHarmonicExponent: 1.6,
  bodyResonance: null,
  brightnessMultiplier: 0.85,
  attackSeconds: 0.004,
  includePluckNoiseBurst: true,
};

/** Resolves which bowed profile a note within `bowedStringFamilyVoice`'s
 * program range uses. */
function resolveBowedStringProfile(program: number): BowedStringProfile {
  if (program === VIOLA_PROGRAM) return VIOLA_PROFILE;
  if (program === CELLO_PROGRAM) return CELLO_PROFILE;
  if (program === CONTRABASS_PROGRAM) return CONTRABASS_PROFILE;
  return VIOLIN_PROFILE;
}

/** Builds the `ScheduledVoice` shape `createSongNoteScheduler()` expects
 * from the bowed-string model's own return value -- same adaptation
 * `guitar-bass-voices.ts`'s `scheduleAsVoice()` does for
 * `ScheduledPluckedStringVoice`. */
function scheduleBowedAsVoice(
  event: NoteEvent,
  assignment: PlaybackAssignment,
  bowedVoice: ReturnType<typeof scheduleBowedStringVoice>
): ScheduledVoice {
  return {
    event,
    startTime: bowedVoice.startTime,
    stopTime: bowedVoice.stopTime,
    assignment,
    source: null,
  };
}

/** Bowed-string family slice (GM 40-43: violin, viola, cello,
 * contrabass). Deliberately excludes 44 (Tremolo Strings) -- see this
 * module's top-of-file docs. */
export const bowedStringFamilyVoice: InstrumentFamilyVoiceHandler = {
  name: 'bowed-string',
  programRange: [VIOLIN_PROGRAM, CONTRABASS_PROGRAM],
  schedule(audioContext: AudioContextLike, event, shiftedEvent, assignment, context: InstrumentFamilyVoiceContext) {
    const profile = resolveBowedStringProfile(event.program);
    const bowedVoice = scheduleBowedStringVoice(audioContext, shiftedEvent, profile, { destination: context.destination });
    return scheduleBowedAsVoice(event, assignment, bowedVoice);
  },
};

/** Pizzicato Strings (GM program 45 only): reuses the plucked-string
 * model (see `PIZZICATO_STRINGS_PROFILE` docs above). */
export const pizzicatoStringsVoice: InstrumentFamilyVoiceHandler = {
  name: 'pizzicato-strings',
  programRange: [PIZZICATO_STRINGS_PROGRAM, PIZZICATO_STRINGS_PROGRAM],
  schedule(audioContext: AudioContextLike, event, shiftedEvent, assignment, context: InstrumentFamilyVoiceContext) {
    const pluckedVoice = schedulePluckedStringVoice(audioContext, shiftedEvent, PIZZICATO_STRINGS_PROFILE, {
      destination: context.destination,
    });
    return {
      event,
      startTime: pluckedVoice.startTime,
      stopTime: pluckedVoice.stopTime,
      assignment,
      source: null,
    };
  },
};

/** Both handlers in program order, convenient for a caller that wants to
 * splice every one of this module's handlers into
 * `INSTRUMENT_FAMILY_VOICES` (`instrument-family-voices.ts`) at once --
 * that file itself is not touched here. */
export const BOWED_STRING_FAMILY_VOICES: readonly InstrumentFamilyVoiceHandler[] = [
  bowedStringFamilyVoice,
  pizzicatoStringsVoice,
];
