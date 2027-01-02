/**
 * Thin per-program wiring over `plucked-string-voice.ts`'s shared model:
 * instantiates several `InstrumentFamilyVoiceHandler`-shaped exports for
 * the GM Guitar (24-31) and Bass (32-39) families, so
 * `instrument-family-voices.ts`'s registry wiring (which this file does
 * NOT touch) is a short list of one-line additions.
 *
 * See `docs/plucked-string-research.md` for the acoustic grounding and
 * `plucked-string-voice.ts` for the shared physical model every handler
 * below just parameterizes differently.
 *
 * GM program coverage (0-indexed program numbers; this package's own
 * `InstrumentFamilyVoiceHandler.programRange` convention):
 *   - 24 Acoustic Guitar (nylon), 25 Acoustic Guitar (steel)  -> `acousticGuitarVoice`
 *   - 27 Electric Guitar (clean), 28 Electric Guitar (muted)  -> `electricGuitarCleanVoice`
 *   - 33 Electric Bass (finger), 34 Electric Bass (pick),
 *     35 Fretless Bass                                        -> `electricBassVoice`
 *
 * Deliberately NOT covered here (see module-level docs in each handler
 * and the research doc's "What this prototype does not do" section for
 * why):
 *   - 26 Electric Guitar (jazz): sits between the two covered guitar
 *     ranges; left for a future pass rather than forced into either
 *     existing profile without its own research pass.
 *   - 29 Electric Guitar (overdriven), 30 Electric Guitar (distortion):
 *     distortion is a NONLINEAR waveshaping process (asymmetric clipping
 *     reshapes the harmonic series itself, adding intermodulation
 *     products a linear pluck-and-decay model can't produce) -- a
 *     genuinely different synthesis technique, not a parameter tweak of
 *     this model.
 *   - 31 Guitar Harmonics: artificial/pinch harmonics work by damping out
 *     the fundamental and lower partials at a node (not just changing the
 *     pluck point), a distinct technique from the normal-pluck model here.
 *   - 32 Acoustic Bass (upright/double bass): also plucked, but the
 *     much longer open string, different body (violin-family box, not a
 *     guitar soundboard), and usually-bowed-or-plucked-with-the-pad-of-
 *     the-finger technique deserve their own profile/research rather than
 *     reusing the electric-bass profile by default.
 *   - 36 Slap Bass 1, 37 Slap Bass 2: slap/pop is a PERCUSSIVE technique
 *     (the string is struck against the fretboard, or popped away from
 *     it) layered on top of a pluck, not just a brighter pluck -- needs
 *     its own transient model.
 *   - 38 Synth Bass 1, 39 Synth Bass 2: not an acoustic instrument at all;
 *     out of scope for a physically-modeled plucked-string voice.
 */
import type { NoteEvent, PlaybackAssignment } from './types.ts';
import type { AudioContextLike, ScheduledVoice } from './engine.ts';
import type { InstrumentFamilyVoiceContext, InstrumentFamilyVoiceHandler } from './instrument-family-voices.ts';
import { schedulePluckedStringVoice, type PluckedStringProfile } from './plucked-string-voice.ts';

/** GM program numbers (0-indexed) this module's handlers dispatch on
 * within their own ranges -- kept as named constants instead of magic
 * numbers scattered through each `schedule()` below. */
const ACOUSTIC_GUITAR_NYLON_PROGRAM = 24;
const ACOUSTIC_GUITAR_STEEL_PROGRAM = 25;
const ELECTRIC_GUITAR_CLEAN_PROGRAM = 27;
const ELECTRIC_GUITAR_MUTED_PROGRAM = 28;
const ELECTRIC_BASS_FINGER_PROGRAM = 33;
const ELECTRIC_BASS_PICK_PROGRAM = 34;
const FRETLESS_BASS_PROGRAM = 35;

/**
 * Acoustic Guitar (nylon), GM program 24: a softer, rounder pluck (bare
 * fingertip/fingernail on nylon strings, not a hard plectrum) plucked
 * closer to the middle of the string (sul tasto-ish) -- docs/
 * plucked-string-research.md section 2 (Traube & Depalle 2003's
 * sul-tasto-vs-sul-ponticello description) and section 4 (finger vs.
 * plectrum brightness). Moderate soundboard resonance, slightly lower
 * and broader than steel-string (nylon-string "classical" bodies are
 * typically a little larger/more heavily built than steel-string
 * "dreadnought"-style bodies, which -- combined with nylon's own higher
 * mass/lower tension for a given pitch -- gives a warmer, less
 * bridge-coupled low-midrange resonance; see research doc section 3.1).
 */
const ACOUSTIC_GUITAR_NYLON_PROFILE: PluckedStringProfile = {
  name: 'acoustic-guitar-nylon',
  partialCount: 8,
  pluckPositionFraction: 0.28,
  fundamentalDecaySeconds: 2.6,
  decayHarmonicExponent: 0.9,
  bodyResonance: { frequencyHz: 95, q: 1.1, gainDb: 5 },
  brightnessMultiplier: 0.75,
  attackSeconds: 0.006,
  includePluckNoiseBurst: true,
};

/**
 * Acoustic Guitar (steel), GM program 25: a harder pluck (plectrum or
 * fingernail on steel strings) closer to the bridge than the nylon
 * profile -- brighter, more upper-harmonic content, and a shorter
 * per-harmonic decay exponent (steel strings sustain their fundamental
 * relatively well but shed upper harmonics quickly, standard
 * plucked-string behavior; research doc section 3). Soundboard
 * resonance centered a little higher than the nylon profile (typical
 * steel-string "dreadnought"/"OM"-class body main-air resonance is
 * commonly cited in the ~90-110Hz range, similar order to classical
 * guitars but usually driven harder by the stiffer steel strings --
 * research doc section 3.1 states this as a reasonable representative
 * choice, not a measured value for a specific instrument).
 */
const ACOUSTIC_GUITAR_STEEL_PROFILE: PluckedStringProfile = {
  name: 'acoustic-guitar-steel',
  partialCount: 10,
  pluckPositionFraction: 0.14,
  fundamentalDecaySeconds: 3.0,
  decayHarmonicExponent: 1.1,
  bodyResonance: { frequencyHz: 100, q: 1.3, gainDb: 6 },
  brightnessMultiplier: 1.1,
  attackSeconds: 0.004,
  includePluckNoiseBurst: true,
};

/**
 * Electric Guitar (clean), GM program 27: solid body, so NO acoustic
 * body resonance couples any energy away into the room (`bodyResonance:
 * null` -- research doc section 3.2/3.3) -- decay instead comes from
 * string damping plus the pickup/amp's own (here, simplified-flat)
 * frequency response, and that decay is LONGER than an acoustic guitar
 * of the same pluck, precisely because there's no soundboard radiating
 * the string's energy away (research doc section 3.3's explicit physical
 * claim). Pluck point is a plectrum near the bridge pickup, similar to
 * the steel-string acoustic's bridge-ish pluck position.
 */
const ELECTRIC_GUITAR_CLEAN_PROFILE: PluckedStringProfile = {
  name: 'electric-guitar-clean',
  partialCount: 10,
  pluckPositionFraction: 0.12,
  fundamentalDecaySeconds: 4.2,
  decayHarmonicExponent: 1.0,
  bodyResonance: null,
  brightnessMultiplier: 1.0,
  attackSeconds: 0.003,
  includePluckNoiseBurst: true,
};

/**
 * Electric Guitar (muted), GM program 28: the SAME solid-body/no-
 * body-resonance physics as clean, but with the palm (or fret hand)
 * resting lightly on the string right after the pluck -- a heavily
 * damped variant, not a different excitation. Modeled as a much shorter
 * fundamental decay and a steeper per-harmonic decay exponent (upper
 * harmonics die out almost immediately, leaving a short, dull "thump"),
 * per the task's framing of muted as "a heavily-damped variant of
 * clean." No pluck-noise burst: the palm contact itself damps out most
 * of the transient pick noise along with the string's ring.
 */
const ELECTRIC_GUITAR_MUTED_PROFILE: PluckedStringProfile = {
  name: 'electric-guitar-muted',
  partialCount: 6,
  pluckPositionFraction: 0.12,
  fundamentalDecaySeconds: 0.35,
  decayHarmonicExponent: 2.2,
  bodyResonance: null,
  brightnessMultiplier: 0.6,
  attackSeconds: 0.003,
  includePluckNoiseBurst: false,
};

/**
 * Electric Bass (finger), GM program 33: fingerstyle pluck -- softer
 * attack, fewer high harmonics than a pick (research doc section 4,
 * citing the well-documented pick-vs-finger brightness difference from
 * Yamaha's and Fender's own player-facing technique guides; this
 * specific magnitude is this prototype's own reasonable inference from
 * that qualitative literature, stated plainly rather than invented as a
 * precise measured number). No solid-body resonance (same electric
 * reasoning as the guitar), pluck position closer to the neck (typical
 * fingerstyle position over/near the neck pickup) than a pick player
 * usually digs in at.
 */
const ELECTRIC_BASS_FINGER_PROFILE: PluckedStringProfile = {
  name: 'electric-bass-finger',
  partialCount: 8,
  pluckPositionFraction: 0.22,
  fundamentalDecaySeconds: 2.8,
  decayHarmonicExponent: 1.3,
  bodyResonance: null,
  brightnessMultiplier: 0.7,
  attackSeconds: 0.007,
  includePluckNoiseBurst: false,
};

/**
 * Electric Bass (pick), GM program 34: brighter, faster attack, more
 * upper-harmonic energy than fingerstyle (research doc section 4) --
 * same underlying string/no-body-resonance physics as finger bass, just
 * a harder/sharper exciter at a position a touch closer to the bridge
 * (pick players commonly dig in nearer the bridge pickup for definition).
 */
const ELECTRIC_BASS_PICK_PROFILE: PluckedStringProfile = {
  name: 'electric-bass-pick',
  partialCount: 10,
  pluckPositionFraction: 0.16,
  fundamentalDecaySeconds: 2.6,
  decayHarmonicExponent: 1.1,
  bodyResonance: null,
  brightnessMultiplier: 1.15,
  attackSeconds: 0.003,
  includePluckNoiseBurst: true,
};

/**
 * Fretless Bass, GM program 35: same finger-plucked, no-body-resonance
 * electric-bass physics as the finger profile above (fretless is almost
 * always played fingerstyle) -- the only change this prototype models is
 * a slightly warmer/darker timbre and a touch longer sustain, since
 * without frets pressing the string against hard metal the string
 * doesn't pick up the same fret-buzz brightness a fretted bass gets.
 * Genuine fretless-specific behavior this does NOT model: the smooth
 * pitch glides (no fret quantization) and audible finger/string "mwah"
 * tonal character players associate with fretless -- left for later (see
 * research doc "What this prototype does not do").
 */
const FRETLESS_BASS_PROFILE: PluckedStringProfile = {
  name: 'fretless-bass',
  partialCount: 8,
  pluckPositionFraction: 0.24,
  fundamentalDecaySeconds: 3.0,
  decayHarmonicExponent: 1.4,
  bodyResonance: null,
  brightnessMultiplier: 0.62,
  attackSeconds: 0.008,
  includePluckNoiseBurst: false,
};

/** Resolves which profile a note within `acousticGuitarVoice`'s program
 * range uses. Defaults to the steel profile for any program in range
 * this function doesn't explicitly recognize (defensive; today the range
 * is exactly [24, 25], so this only matters if the range is widened
 * later without updating this switch). */
function resolveAcousticGuitarProfile(program: number): PluckedStringProfile {
  if (program === ACOUSTIC_GUITAR_NYLON_PROGRAM) return ACOUSTIC_GUITAR_NYLON_PROFILE;
  return ACOUSTIC_GUITAR_STEEL_PROFILE;
}

/** Resolves which profile a note within `electricGuitarCleanVoice`'s
 * program range uses. */
function resolveElectricGuitarProfile(program: number): PluckedStringProfile {
  if (program === ELECTRIC_GUITAR_MUTED_PROGRAM) return ELECTRIC_GUITAR_MUTED_PROFILE;
  return ELECTRIC_GUITAR_CLEAN_PROFILE;
}

/** Resolves which profile a note within `electricBassVoice`'s program
 * range uses. */
function resolveElectricBassProfile(program: number): PluckedStringProfile {
  if (program === ELECTRIC_BASS_FINGER_PROGRAM) return ELECTRIC_BASS_FINGER_PROFILE;
  if (program === FRETLESS_BASS_PROGRAM) return FRETLESS_BASS_PROFILE;
  return ELECTRIC_BASS_PICK_PROFILE;
}

/** Builds the `ScheduledVoice` shape `createSongNoteScheduler()` expects
 * from every instrument-family handler, reusing
 * `schedulePluckedStringVoice()`'s own return value -- structurally the
 * same adaptation `pianoFamilyVoice.schedule()` does for
 * `ScheduledPianoVoice` in `instrument-family-voices.ts`, just without a
 * `pianoVoice`-shaped field (this package doesn't have a dedicated
 * `ScheduledVoice.pluckedStringVoice` field; the resolved nodes are still
 * reachable for tests via this function's own return, exactly like the
 * piano handler's `pianoVoice` field adds one the flat oscillator path
 * doesn't have -- callers that need to inspect a plucked-string voice's
 * internals should call `schedulePluckedStringVoice()` directly, the same
 * way `piano-acoustic-voice.test.ts` calls `schedulePianoVoice()`
 * directly instead of going through the registry for its assertions). */
function scheduleAsVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  shiftedEvent: NoteEvent,
  assignment: PlaybackAssignment,
  context: InstrumentFamilyVoiceContext,
  profile: PluckedStringProfile
): ScheduledVoice {
  const pluckedStringVoice = schedulePluckedStringVoice(audioContext, shiftedEvent, profile, {
    destination: context.destination,
  });
  return {
    event,
    startTime: pluckedStringVoice.startTime,
    stopTime: pluckedStringVoice.stopTime,
    assignment,
    source: null,
  };
}

/** Acoustic Guitar family slice (GM 24-25: nylon, steel). */
export const acousticGuitarVoice: InstrumentFamilyVoiceHandler = {
  name: 'acoustic-guitar',
  programRange: [ACOUSTIC_GUITAR_NYLON_PROGRAM, ACOUSTIC_GUITAR_STEEL_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    return scheduleAsVoice(audioContext, event, shiftedEvent, assignment, context, resolveAcousticGuitarProfile(event.program));
  },
};

/** Electric Guitar (clean/muted) family slice (GM 27-28). Deliberately
 * excludes 26 (jazz) and 29-31 (overdrive/distortion/harmonics) -- see
 * this module's top-of-file docs for why. */
export const electricGuitarCleanVoice: InstrumentFamilyVoiceHandler = {
  name: 'electric-guitar-clean',
  programRange: [ELECTRIC_GUITAR_CLEAN_PROGRAM, ELECTRIC_GUITAR_MUTED_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    return scheduleAsVoice(audioContext, event, shiftedEvent, assignment, context, resolveElectricGuitarProfile(event.program));
  },
};

/** Electric Bass family slice (GM 33-35: finger, pick, fretless).
 * Deliberately excludes 32 (acoustic/upright bass) and 36-39
 * (slap bass 1/2, synth bass 1/2) -- see this module's top-of-file docs
 * for why. */
export const electricBassVoice: InstrumentFamilyVoiceHandler = {
  name: 'electric-bass',
  programRange: [ELECTRIC_BASS_FINGER_PROGRAM, FRETLESS_BASS_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    return scheduleAsVoice(audioContext, event, shiftedEvent, assignment, context, resolveElectricBassProfile(event.program));
  },
};

/** All three handlers in program order, convenient for a caller that
 * wants to splice every one of this module's handlers into
 * `INSTRUMENT_FAMILY_VOICES` at once (`instrument-family-voices.ts`
 * itself is not touched by this file -- the parent wires this array, or
 * its individual exports, in there). */
export const GUITAR_BASS_VOICES: readonly InstrumentFamilyVoiceHandler[] = [
  acousticGuitarVoice,
  electricGuitarCleanVoice,
  electricBassVoice,
];

export {
  ACOUSTIC_GUITAR_NYLON_PROFILE,
  ACOUSTIC_GUITAR_STEEL_PROFILE,
  ELECTRIC_GUITAR_CLEAN_PROFILE,
  ELECTRIC_GUITAR_MUTED_PROFILE,
  ELECTRIC_BASS_FINGER_PROFILE,
  ELECTRIC_BASS_PICK_PROFILE,
  FRETLESS_BASS_PROFILE,
};
