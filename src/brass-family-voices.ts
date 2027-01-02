/**
 * Thin per-program wiring over `brass-voice.ts`'s shared model:
 * instantiates `InstrumentFamilyVoiceHandler`-shaped exports for the GM
 * Brass family's acoustic instruments (GM 56-61), so
 * `instrument-family-voices.ts`'s registry wiring (which this file does
 * NOT touch) is a short list of one-line additions.
 *
 * See `docs/brass-research.md` for the acoustic grounding (including
 * each instrument's approximate bore length/fundamental range) and
 * `brass-voice.ts` for the shared physical model every handler below
 * just parameterizes differently.
 *
 * GM program coverage (0-indexed program numbers):
 *   - 56 Trumpet: shortest, narrowest (mostly cylindrical) bore of the
 *     family -> brightest baseline AND the steepest velocity-driven
 *     brightening (docs/brass-research.md section 2-3: narrow/
 *     cylindrical bores have the highest "brassiness potential").
 *   - 57 Trombone: also predominantly cylindrical, similar brightening
 *     behavior to the trumpet but a longer bore/lower register.
 *   - 58 Tuba: by far the longest, most CONICAL (expanding) bore of the
 *     family -> darkest baseline AND the SLOWEST velocity-driven
 *     brightening -- the cited literature's explicit example of a
 *     conical-bore brass instrument whose "brassy" timbre may not
 *     develop even at fortissimo (section 2).
 *   - 59 Muted Trumpet: the trumpet profile plus a harmonic-mute comb
 *     filter (section 4) -- same underlying instrument, different
 *     radiated spectrum from the mute's own resonant cavity.
 *   - 60 French Horn: long conical bore and the hand-stopping tradition
 *     give it the mellowest/most "veiled" baseline timbre of the whole
 *     family, plus (like the tuba) a comparatively gentle velocity-
 *     driven brightening (section 3).
 *   - 61 Brass Section: an ENSEMBLE of brass players, not a single
 *     instrument -- modeled as a trumpet/trombone-like blend with a
 *     slight unison detune for section-of-players thickness (same
 *     device `calliope-voice.ts` uses for a single pipe's unison, reused
 *     here for multiple, never-perfectly-synchronized players).
 *
 * Deliberately NOT covered here (see `brass-voice.ts`'s top-of-file docs
 * and the task's own framing for why):
 *   - 62 Synth Brass 1, 63 Synth Brass 2: explicitly synthetic/non-
 *     acoustic GM patches -- not a lip-reed/bore instrument at all, so
 *     out of scope for a physically-modeled brass voice. Stubbed out
 *     entirely: no profile, no registry entry: notes on these two
 *     programs keep falling back to the flat single-oscillator voice in
 *     `engine.ts`, same as before this file existed.
 */
import type { NoteEvent, PlaybackAssignment } from './types.ts';
import type { AudioContextLike, ScheduledVoice } from './engine.ts';
import type { InstrumentFamilyVoiceContext, InstrumentFamilyVoiceHandler } from './instrument-family-voices.ts';
import { scheduleBrassVoice, type BrassProfile } from './brass-voice.ts';

/** GM program numbers (0-indexed) this module dispatches on. */
const TRUMPET_PROGRAM = 56;
const TROMBONE_PROGRAM = 57;
const TUBA_PROGRAM = 58;
const MUTED_TRUMPET_PROGRAM = 59;
const FRENCH_HORN_PROGRAM = 60;
const BRASS_SECTION_PROGRAM = 61;

/**
 * Trumpet, GM program 56: a short (roughly 1.4-1.5m of tubing, mostly
 * cylindrical bore before the flare), narrow-bore instrument -- per the
 * cited "brassiness potential" literature (docs/brass-research.md
 * section 2-3), narrow/cylindrical-bore brass instruments have the
 * HIGHEST brassiness potential of the family: bright baseline, and the
 * steepest brightening as dynamic level rises.
 */
export const TRUMPET_PROFILE: BrassProfile = {
  name: 'trumpet',
  partialCount: 12,
  harmonicRolloffExponent: 1.3,
  dynamicBrightnessGrowth: 0.75,
  lipBuzzSeconds: 0.02,
  releaseSeconds: 0.05,
  lipBuzzNoiseCutoffHz: 3500,
  unisonDetuneRatios: [1],
  muteComb: null,
};

/**
 * Trombone, GM program 57: also predominantly cylindrical bore (hence a
 * similarly steep brightening behavior to the trumpet), but a longer
 * tube (roughly 2.7m unextended) and lower register -- slightly darker
 * baseline and a slightly slower lip-buzz settling time than the
 * trumpet.
 */
export const TROMBONE_PROFILE: BrassProfile = {
  name: 'trombone',
  partialCount: 11,
  harmonicRolloffExponent: 1.4,
  dynamicBrightnessGrowth: 0.7,
  lipBuzzSeconds: 0.028,
  releaseSeconds: 0.06,
  lipBuzzNoiseCutoffHz: 3000,
  unisonDetuneRatios: [1],
  muteComb: null,
};

/**
 * Tuba, GM program 58: the longest (roughly 5.5m+) and most
 * predominantly CONICAL (expanding) bore in the family -- per the cited
 * literature's own explicit example (docs/brass-research.md section 2),
 * the tuba's brassy timbre "may not develop even at the fortissimo
 * level" because nonlinear spectral enrichment during a crescendo is
 * much slower in conical/expanding-bore instruments than cylindrical
 * ones. Encoded as the DARKEST baseline rolloff AND by far the smallest
 * `dynamicBrightnessGrowth` of the family -- a loud tuba note stays
 * comparatively mellow where a loud trumpet note turns blazing.
 */
export const TUBA_PROFILE: BrassProfile = {
  name: 'tuba',
  partialCount: 8,
  harmonicRolloffExponent: 2.0,
  dynamicBrightnessGrowth: 0.3,
  lipBuzzSeconds: 0.05,
  releaseSeconds: 0.09,
  lipBuzzNoiseCutoffHz: 1500,
  unisonDetuneRatios: [1],
  muteComb: null,
};

/**
 * Muted Trumpet, GM program 59: the SAME trumpet physics as
 * `TRUMPET_PROFILE` (same bore, same lips), with a harmonic-mute comb
 * filter layered on top -- a straight/harmon-style mute's small internal
 * cavity reflects sound at frequencies tied to its own short air-column
 * length, carving several comb-like notches into the radiated spectrum
 * (docs/brass-research.md section 4). The notch frequencies below are a
 * representative, evenly-spaced-ish comb (not a measured response curve
 * for any specific mute model) -- stated plainly per this prototype's
 * own honesty convention, same as every other approximated filter in
 * this package.
 */
export const MUTED_TRUMPET_PROFILE: BrassProfile = {
  ...TRUMPET_PROFILE,
  name: 'muted-trumpet',
  lipBuzzNoiseCutoffHz: 4500,
  muteComb: [
    { frequencyHz: 900, q: 3, gainDb: 6 },
    { frequencyHz: 1800, q: 3, gainDb: -8 },
    { frequencyHz: 2700, q: 3, gainDb: 5 },
    { frequencyHz: 4200, q: 2.5, gainDb: -6 },
  ],
};

/**
 * French Horn, GM program 60: a very long (roughly 3.6-5.5m depending on
 * how it's measured) predominantly CONICAL bore, plus the long-standing
 * hand-stopping-in-the-bell playing tradition -- together the
 * well-documented source of the horn's distinctively mellow/"veiled"
 * timbre (docs/brass-research.md section 3). Darkest baseline of the
 * whole family after the tuba, and (like the tuba) a comparatively
 * gentle velocity-driven brightening.
 */
export const FRENCH_HORN_PROFILE: BrassProfile = {
  name: 'french-horn',
  partialCount: 9,
  harmonicRolloffExponent: 2.2,
  dynamicBrightnessGrowth: 0.4,
  lipBuzzSeconds: 0.04,
  releaseSeconds: 0.08,
  lipBuzzNoiseCutoffHz: 1800,
  unisonDetuneRatios: [1],
  muteComb: null,
};

/**
 * Brass Section, GM program 61: an ensemble of several brass players
 * (trumpets/trombones most typically), not one instrument -- modeled as
 * a trumpet/trombone-blended baseline with a 2-voice unison detune for
 * section-of-players thickness (no two real players are perfectly in
 * tune/sync, the same justification `calliope-voice.ts`'s
 * `UNISON_DETUNE_RATIOS` gives for one pipe reading as a real instrument
 * rather than a clean synth tone).
 */
export const BRASS_SECTION_PROFILE: BrassProfile = {
  name: 'brass-section',
  partialCount: 10,
  harmonicRolloffExponent: 1.5,
  dynamicBrightnessGrowth: 0.65,
  lipBuzzSeconds: 0.025,
  releaseSeconds: 0.055,
  lipBuzzNoiseCutoffHz: 3200,
  unisonDetuneRatios: [0.997, 1.003],
  muteComb: null,
};

/** Resolves which profile a note within `brassFamilyVoice`'s program
 * range uses. */
function resolveBrassProfile(program: number): BrassProfile {
  if (program === TROMBONE_PROGRAM) return TROMBONE_PROFILE;
  if (program === TUBA_PROGRAM) return TUBA_PROFILE;
  if (program === MUTED_TRUMPET_PROGRAM) return MUTED_TRUMPET_PROFILE;
  if (program === FRENCH_HORN_PROGRAM) return FRENCH_HORN_PROFILE;
  if (program === BRASS_SECTION_PROGRAM) return BRASS_SECTION_PROFILE;
  return TRUMPET_PROFILE;
}

/** Builds the `ScheduledVoice` shape `createSongNoteScheduler()` expects
 * from the brass model's own return value -- same adaptation
 * `bowed-string-family-voices.ts`'s `scheduleBowedAsVoice()` does. */
function scheduleBrassAsVoice(
  event: NoteEvent,
  assignment: PlaybackAssignment,
  brassVoice: ReturnType<typeof scheduleBrassVoice>
): ScheduledVoice {
  return {
    event,
    startTime: brassVoice.startTime,
    stopTime: brassVoice.stopTime,
    assignment,
    source: null,
  };
}

/** Brass family slice (GM 56-61: trumpet, trombone, tuba, muted trumpet,
 * French horn, brass section). Deliberately excludes 62-63 (Synth Brass
 * 1/2) -- see this module's top-of-file docs. */
export const brassFamilyVoice: InstrumentFamilyVoiceHandler = {
  name: 'brass',
  programRange: [TRUMPET_PROGRAM, BRASS_SECTION_PROGRAM],
  schedule(audioContext: AudioContextLike, event, shiftedEvent, assignment, context: InstrumentFamilyVoiceContext) {
    const profile = resolveBrassProfile(event.program);
    const brassVoice = scheduleBrassVoice(audioContext, shiftedEvent, profile, { destination: context.destination });
    return scheduleBrassAsVoice(event, assignment, brassVoice);
  },
};

/** Single-entry array, kept for symmetry with
 * `BOWED_STRING_FAMILY_VOICES`/`GUITAR_BASS_VOICES` so a caller can
 * splice every one of this module's handlers into
 * `INSTRUMENT_FAMILY_VOICES` (`instrument-family-voices.ts`) at once --
 * that file itself is not touched here. */
export const BRASS_FAMILY_VOICES: readonly InstrumentFamilyVoiceHandler[] = [brassFamilyVoice];
