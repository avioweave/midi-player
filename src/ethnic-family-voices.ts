/**
 * GM Ethnic family, GM programs 104-111 (0-indexed): Sitar, Banjo,
 * Shamisen, Koto, Kalimba, Bag pipe, Fiddle, Shanai.
 *
 * GM's own "Ethnic" label lumps together eight instruments from several
 * unrelated musical traditions with NO shared acoustic mechanism -- see
 * `docs/families/ethnic.md` (updated by this file's companion research
 * doc, `docs/ethnic-research.md`) for that framing, already stated in this
 * repo before this file existed. The honest approach taken here is the
 * same one the rest of this package uses: model each instrument by its
 * REAL physical excitation, reusing an existing shared engine wherever the
 * physics genuinely matches, rather than inventing one "ethnic" voice:
 *
 *  - Sitar (104), Banjo (105), Shamisen (106), Koto (107): all four are
 *    genuinely PLUCKED STRINGS -- reuse `plucked-string-voice.ts`'s shared
 *    model (the same engine `guitar-bass-voices.ts`/`bass-extended-
 *    voices.ts` use), parameterized per instrument, plus a couple of small
 *    LOCAL (not imported, per this repo's per-family-duplication
 *    convention -- see e.g. `reed-woodwind-voice.ts`'s own note on this)
 *    noise-layer additions for the sitar's bridge-buzz and the shamisen's
 *    plectrum-strike transient, since the shared plucked-string model has
 *    no buzz/percussive-transient-layering primitive of its own.
 *  - Kalimba (108): a LAMELLOPHONE -- a cantilevered metal tine plucked by
 *    the thumb, not a string under tension at all. Reuses
 *    `tine-piano-voice.ts`'s cantilever-beam tine model (the same
 *    Euler-Bernoulli fixed-free eigenvalue physics underlies ANY thin
 *    cantilevered metal tine regardless of how it's excited -- struck by a
 *    Rhodes/Wurlitzer hammer, or plucked by a kalimba thumb), not the
 *    plucked-STRING model, exactly per this task's own physical reasoning.
 *  - Bag pipe (109): a continuous, constant-dynamic-level reed aerophone
 *    with a simultaneous drone -- reuses `free-reed-voice.ts`'s exported
 *    reed-partial bank and velocity-to-gain helper (NOT its `FreeReedKind`-
 *    bound `scheduleFreeReedVoice()`, which has no "bagpipe" kind and isn't
 *    this file's to extend), with its own sustained/non-decaying envelope
 *    and an added simultaneous drone oscillator.
 *  - Fiddle (110): acoustically IDENTICAL to Violin (GM 40) -- reuses
 *    `bowed-string-voice.ts`'s shared bowed-string model directly with
 *    `bowed-string-family-voices.ts`'s own `VIOLIN_PROFILE`, spread with a
 *    slightly more aggressive bow-pressure/brightness default for a
 *    genuine (if modest) folk-fiddle differentiation from the orchestral
 *    violin voice.
 *  - Shanai (111): acoustically close to Oboe/English Horn/Bassoon (GM
 *    68-70, `reed-woodwind-voice.ts`'s double-reed mechanism) -- reuses
 *    that file's exported `DOUBLE_REED_PARTIALS` bank directly, with its
 *    own buzzier/more nasal formant coloring on top (a genuinely different
 *    envelope/filter treatment, not just a copy of the oboe profile).
 *    Continuous pitch glides (meend), a defining shanai PERFORMANCE
 *    technique, are a note-to-note/portamento behavior this single-note
 *    voice model does not and cannot implement -- documented honestly
 *    below and in `docs/ethnic-research.md` rather than faked.
 *
 * See `docs/ethnic-research.md` for the full citation-backed grounding.
 * Deliberately additive and separate from `engine.ts` /
 * `instrument-family-voices.ts` / every file it reuses: this file does not
 * modify any of them. A caller wires the exported handlers in by pushing
 * `ETHNIC_FAMILY_VOICES` onto `INSTRUMENT_FAMILY_VOICES`
 * (`instrument-family-voices.ts`) -- a one-line addition left to the
 * parent, per this file's own scope.
 */
import type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  ScheduledVoice,
} from './engine.ts';
import { midiNoteToFrequencyHz } from './pitch.ts';
import type { NoteEvent, PlaybackAssignment } from './types.ts';
import type { InstrumentFamilyVoiceContext, InstrumentFamilyVoiceHandler } from './instrument-family-voices.ts';
import { schedulePluckedStringVoice, type PluckedStringProfile } from './plucked-string-voice.ts';
import { scheduleTineVoice, CANTILEVER_OVERTONE_RATIOS, type TineVoiceProfile } from './tine-piano-voice.ts';
import { scheduleBowedStringVoice, type BowedStringProfile } from './bowed-string-voice.ts';
import { VIOLIN_PROFILE } from './bowed-string-family-voices.ts';
import { FREE_REED_PARTIALS, velocityToFreeReedGain } from './free-reed-voice.ts';
import { DOUBLE_REED_PARTIALS } from './reed-woodwind-voice.ts';

/** GM program numbers (0-indexed) this module's handlers dispatch on. */
const SITAR_PROGRAM = 104;
const BANJO_PROGRAM = 105;
const SHAMISEN_PROGRAM = 106;
const KOTO_PROGRAM = 107;
const KALIMBA_PROGRAM = 108;
const BAG_PIPE_PROGRAM = 109;
const FIDDLE_PROGRAM = 110;
const SHANAI_PROGRAM = 111;

const MIN_DEFAULT_DURATION_SECONDS = 0.05;

// ---------------------------------------------------------------------
// Shared local noise-burst helper, reimplemented here (not imported) per
// this repo's established per-family-duplication convention (see
// `reed-woodwind-voice.ts`'s own top-of-file note on reimplementing
// `free-reed-voice.ts`'s lock-in transient independently rather than
// importing it) -- every other family's own noise-burst/noise-bed helper
// (`createLipBuzzTransient`, `createBowScrapeTransient`,
// `createPluckNoiseBurst`, `createFreeReedNoiseBed`, ...) is private to its
// own file for the same reason, so this file gets its own rather than
// reaching into those internals.
// ---------------------------------------------------------------------

function createFilteredNoiseBurst(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  durationSeconds: number,
  filterType: 'lowpass' | 'bandpass',
  cutoffHz: number,
  q: number,
  peakGain: number
): void {
  if (typeof audioContext.createBufferSource !== 'function' || typeof audioContext.createBuffer !== 'function') return;
  const sampleRate = audioContext.sampleRate || 44100;
  const length = Math.max(1, Math.round(durationSeconds * sampleRate));
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;

  const noiseSource: AudioBufferSourceNodeLike = audioContext.createBufferSource();
  noiseSource.buffer = buffer;

  const filter: BiquadFilterNodeLike = audioContext.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(cutoffHz, startTime);
  filter.Q.setValueAtTime(q, startTime);

  const gain: GainNodeLike = audioContext.createGain();
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + durationSeconds * 0.15);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSeconds);

  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  noiseSource.start(startTime);
  noiseSource.stop(startTime + durationSeconds + 0.01);
}

/** A SUSTAINED (not a decaying transient) filtered-noise bed spanning the
 * whole note -- used for the sitar's continuous bridge buzz and the
 * shamisen's continuous sawari buzz, both of which (per the cited
 * organology literature, `docs/ethnic-research.md` section 1) are a
 * continuous string-against-bridge-surface contact effect that persists
 * for as long as the string is sounding, not a one-off attack transient
 * the way a pick/hammer noise burst is. */
function createSustainedBuzzBed(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  stopTime: number,
  centerHz: number,
  q: number,
  peakGain: number
): void {
  if (typeof audioContext.createBufferSource !== 'function' || typeof audioContext.createBuffer !== 'function') return;
  const sampleRate = audioContext.sampleRate || 44100;
  const durationSeconds = Math.max(0.05, stopTime - startTime);
  const length = Math.max(1, Math.round(durationSeconds * sampleRate));
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;

  const noiseSource: AudioBufferSourceNodeLike = audioContext.createBufferSource();
  noiseSource.buffer = buffer;

  const filter: BiquadFilterNodeLike = audioContext.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(centerHz, startTime);
  filter.Q.setValueAtTime(q, startTime);

  const gain: GainNodeLike = audioContext.createGain();
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.015);
  gain.gain.setValueAtTime(peakGain, Math.max(startTime + 0.015, stopTime - 0.04));
  gain.gain.exponentialRampToValueAtTime(0.0001, stopTime);

  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  noiseSource.start(startTime);
  noiseSource.stop(stopTime + 0.02);
}

// ---------------------------------------------------------------------
// Sitar, Shamisen, Banjo, Koto (GM 104-107): plucked-string reuse
// ---------------------------------------------------------------------

/**
 * Sitar, GM program 104: the shared plucked-string model (near-bridge
 * pluck position for brightness, a long, sympathetic-string-like sustain,
 * and a shallow per-harmonic decay exponent so upper partials ring nearly
 * as long as the fundamental -- the sitar's distinctive bank of unstruck
 * sympathetic strings keeps energy circulating in the instrument far
 * longer than a guitar's discrete pluck-and-decay, `docs/ethnic-
 * research.md` section 1), PLUS a sustained bandpass-noise "buzz" bed
 * layered on top for the curved jawari bridge's characteristic
 * string-against-bridge buzzing contact -- a real, well-documented,
 * intentional (not a defect) source of the sitar's timbre (section 1).
 */
export const SITAR_PROFILE: PluckedStringProfile = {
  name: 'sitar',
  partialCount: 11,
  pluckPositionFraction: 0.12,
  fundamentalDecaySeconds: 4.5,
  decayHarmonicExponent: 0.75,
  bodyResonance: { frequencyHz: 150, q: 1.2, gainDb: 4 },
  brightnessMultiplier: 1.35,
  attackSeconds: 0.003,
  includePluckNoiseBurst: true,
};

/**
 * Banjo, GM program 105: the shared plucked-string model with a much
 * SHORTER fundamental decay and a steeper per-harmonic decay exponent than
 * a guitar of the same pluck -- a banjo's drum-like stretched membrane
 * head (not a solid wooden soundboard) absorbs/radiates the string's
 * energy away much faster than a guitar top does, the same "body coupling
 * drains string energy faster" principle `docs/plucked-string-
 * research.md` section 3.2 already establishes for acoustic-vs-electric
 * guitar, applied here in the OTHER direction (a thin membrane couples
 * EVEN more efficiently -- and therefore damps even faster -- than a
 * guitar's wooden top) -- see `docs/ethnic-research.md` section 2. No
 * dedicated membrane-resonance peaking filter is modeled (the shared
 * model's single-peak `BodyResonanceProfile` approximates a soundboard's
 * main air/top resonance, not a stretched membrane's very different,
 * higher-mode-dense modal behavior) -- left `null` and stated plainly as
 * a simplification, not a measured banjo-head response. No fifth-string
 * drone overtone is modeled either (explicitly scoped out per the task's
 * own "otherwise the core pluck+fast-decay is sufficient" framing).
 */
export const BANJO_PROFILE: PluckedStringProfile = {
  name: 'banjo',
  partialCount: 9,
  pluckPositionFraction: 0.18,
  fundamentalDecaySeconds: 0.9,
  decayHarmonicExponent: 1.6,
  bodyResonance: null,
  brightnessMultiplier: 1.3,
  attackSeconds: 0.002,
  includePluckNoiseBurst: true,
};

/**
 * Shamisen, GM program 106: the shared plucked-string model (short,
 * banjo-like decay -- also a skin-membrane-covered body, `docs/ethnic-
 * research.md` section 3) with the shared model's own pluck-noise burst
 * turned OFF (`includePluckNoiseBurst: false`) because this profile
 * layers its OWN, sharper plectrum (bachi) strike transient and a
 * continuous sawari buzz bed on top instead (`scheduleShamisenVoice()`
 * below) -- the task's own framing of the bachi attack as "similar idea to
 * banjo/slap-bass's percussive-attack layering," i.e. a dedicated layered
 * transient rather than the shared model's own softer noise burst.
 */
export const SHAMISEN_PROFILE: PluckedStringProfile = {
  name: 'shamisen',
  partialCount: 9,
  pluckPositionFraction: 0.15,
  fundamentalDecaySeconds: 1.3,
  decayHarmonicExponent: 1.3,
  bodyResonance: null,
  brightnessMultiplier: 1.2,
  attackSeconds: 0.002,
  includePluckNoiseBurst: false,
};

/**
 * Koto, GM program 107: a long plucked zither with a warmer, ROUNDER
 * harmonic profile than a guitar. The shared plucked-string model has NO
 * inharmonicity coefficient at all for any instrument (`docs/plucked-
 * string-research.md` section 1 states this plainly: every plucked-string
 * profile in this package treats partials as exactly harmonic), so a
 * literal "lower inharmonicity coefficient" parameter does not exist to
 * tune here -- stated honestly rather than inventing one. What this
 * profile DOES do, faithful to the shared model's actual knobs: a larger
 * `pluckPositionFraction` (closer to the string's middle, per
 * `docs/plucked-string-research.md` section 2's sul-tasto direction --
 * mellower, rounder-sounding) combined with a much SHALLOWER
 * `decayHarmonicExponent` than the guitar profiles (upper partials decay
 * almost as slowly as the fundamental, rather than guitar's faster-fading
 * highs) and a long fundamental decay -- together reading as a warmer,
 * more evenly-sustained, rounder tone than a guitar of the same pluck,
 * which is the audible effect the task is actually asking for even though
 * the mechanism encoding it is pluck-position/decay-shape, not an
 * inharmonicity number (`docs/ethnic-research.md` section 4).
 */
export const KOTO_PROFILE: PluckedStringProfile = {
  name: 'koto',
  partialCount: 10,
  pluckPositionFraction: 0.24,
  fundamentalDecaySeconds: 4.0,
  decayHarmonicExponent: 0.65,
  bodyResonance: { frequencyHz: 100, q: 1.0, gainDb: 4 },
  brightnessMultiplier: 0.8,
  attackSeconds: 0.006,
  includePluckNoiseBurst: true,
};

function scheduleEthnicPluckedAsVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  assignment: PlaybackAssignment,
  context: InstrumentFamilyVoiceContext,
  profile: PluckedStringProfile
): ScheduledVoice {
  const voice = schedulePluckedStringVoice(audioContext, event, profile, { destination: context.destination });
  return { event, startTime: voice.startTime, stopTime: voice.stopTime, assignment, source: null };
}

export const sitarVoice: InstrumentFamilyVoiceHandler = {
  name: 'sitar',
  programRange: [SITAR_PROGRAM, SITAR_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const voice = scheduleEthnicPluckedAsVoice(audioContext, shiftedEvent, assignment, context, SITAR_PROFILE);
    const destination = context.destination ?? audioContext.destination;
    const fundamentalHz = midiNoteToFrequencyHz(shiftedEvent.note);
    const velocityGain = Math.max(0.1, Math.min(1, shiftedEvent.velocity / 110));
    // Continuous jawari bridge-buzz bed, centered a few octaves above the
    // fundamental (the buzz is a broadband contact-noise effect, not a
    // tuned resonance) -- module docs / `docs/ethnic-research.md` section 1.
    createSustainedBuzzBed(audioContext, destination, voice.startTime, voice.stopTime, fundamentalHz * 3, 1.5, 0.035 * velocityGain);
    return voice;
  },
};

export const banjoVoice: InstrumentFamilyVoiceHandler = {
  name: 'banjo',
  programRange: [BANJO_PROGRAM, BANJO_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    return scheduleEthnicPluckedAsVoice(audioContext, shiftedEvent, assignment, context, BANJO_PROFILE);
  },
};

export const shamisenVoice: InstrumentFamilyVoiceHandler = {
  name: 'shamisen',
  programRange: [SHAMISEN_PROGRAM, SHAMISEN_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const voice = scheduleEthnicPluckedAsVoice(audioContext, shiftedEvent, assignment, context, SHAMISEN_PROFILE);
    const destination = context.destination ?? audioContext.destination;
    const fundamentalHz = midiNoteToFrequencyHz(shiftedEvent.note);
    const velocityGain = Math.max(0.15, Math.min(1, shiftedEvent.velocity / 110));
    // Bachi (plectrum) strike transient: a short, sharp, broadband click --
    // the same structural device as `bass-extended-voices.ts`'s slap-bass
    // click, a separate percussive layer on top of the pluck, reimplemented
    // locally here (module docs) rather than imported.
    createFilteredNoiseBurst(audioContext, destination, voice.startTime, 0.01, 'bandpass', 4500, 1.0, 0.09 * velocityGain);
    // Sawari buzz: a continuous, quieter buzz bed than the sitar's (the
    // shamisen's sawari mechanism is a smaller, subtler rattling contact
    // than the sitar's jawari bridge) -- `docs/ethnic-research.md` section 3.
    createSustainedBuzzBed(audioContext, destination, voice.startTime, voice.stopTime, fundamentalHz * 2.5, 2.0, 0.018 * velocityGain);
    return voice;
  },
};

export const kotoVoice: InstrumentFamilyVoiceHandler = {
  name: 'koto',
  programRange: [KOTO_PROGRAM, KOTO_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    return scheduleEthnicPluckedAsVoice(audioContext, shiftedEvent, assignment, context, KOTO_PROFILE);
  },
};

// ---------------------------------------------------------------------
// Kalimba (GM 108): cantilevered-tine reuse (NOT a plucked string)
// ---------------------------------------------------------------------

/**
 * Kalimba, GM program 108: a lamellophone -- a cantilevered metal tine
 * plucked by the thumb, physically a CANTILEVER BEAM exactly like the
 * Rhodes tine/Wurlitzer reed `tine-piano-voice.ts` already models (same
 * Euler-Bernoulli fixed-free eigenvalue ratios, `CANTILEVER_OVERTONE_
 * RATIOS` -- a textbook beam-vibration result independent of HOW the beam
 * is excited), NOT a string under tension, which is exactly the task's own
 * stated reasoning for reusing the tine model over the plucked-string
 * model here (`docs/ethnic-research.md` section 5). The excitation is
 * gentler than a piano action's felt hammer (a bare thumb pluck, not a
 * struck hammer), so the cantilever-mode "bark" partial is modeled smaller
 * and the fundamental's sustain longer than either electric-piano profile
 * -- a plucked, undamped metal tine genuinely rings longer than a
 * hammer-struck one damped by the instrument's own felt/mechanism.
 */
export const KALIMBA_PROFILE: TineVoiceProfile = {
  name: 'kalimba',
  partials: [
    { ratio: 1, gain: 1, decaySeconds: 2.4, velocitySensitive: false },
    { ratio: 2, gain: 0.18, decaySeconds: 2.0, velocitySensitive: false },
    // The cantilever beam's own 2nd mode, same ratio the electric-piano
    // tines use -- smaller here (gentler thumb-pluck excitation) and still
    // short-lived, per the cited beam-mode literature (`tine-piano-
    // voice.ts` module docs, reused here for the same physical reason).
    { ratio: CANTILEVER_OVERTONE_RATIOS[1]!, gain: 0.12, decaySeconds: 0.05, velocitySensitive: true },
  ],
  releaseTailSeconds: 2.4,
};

export const kalimbaVoice: InstrumentFamilyVoiceHandler = {
  name: 'kalimba',
  programRange: [KALIMBA_PROGRAM, KALIMBA_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const tineVoice = scheduleTineVoice(audioContext, shiftedEvent, KALIMBA_PROFILE, { destination: context.destination });
    return {
      event,
      startTime: tineVoice.startTime,
      stopTime: tineVoice.stopTime,
      assignment,
      source: null,
      gainNode: tineVoice.noteGain,
    };
  },
};

// ---------------------------------------------------------------------
// Bag pipe (GM 109): free-reed-partial reuse, sustained drone envelope
// ---------------------------------------------------------------------

const BAGPIPE_RELEASE_SECONDS = 0.06;
const BAGPIPE_ATTACK_SECONDS = 0.03;
/** A bagpipe chanter reed, once the bag is pressurized, sustains at
 * essentially ONE dynamic level regardless of how hard the player's arm
 * squeezes -- the bag's own elasticity and the player's steady blowing
 * keep pressure (and therefore loudness) nearly constant note-to-note,
 * unlike a normal breath/bellows-driven instrument's wide playable
 * dynamic range (`docs/ethnic-research.md` section 6). Modeled as a very
 * NARROW velocity-to-gain band -- deliberately much narrower than
 * `free-reed-voice.ts`'s own `FREE_REED_VELOCITY_GAIN_FLOOR`/`_BONUS` --
 * reusing `velocityToFreeReedGain()`'s 0-1 normalized shape but rescaled
 * into this narrow band rather than importing a second, wider gain curve.
 */
const BAGPIPE_GAIN_FLOOR = 0.82;
const BAGPIPE_GAIN_BONUS = 0.18;
const BAGPIPE_VOICE_LEVEL = 0.14;
/** The drone pipe(s) sound a fixed pitch continuously and simultaneously
 * with whatever the chanter plays -- a real, well-documented bagpipe
 * texture no other instrument in this catalog produces alone (`docs/
 * ethnic-research.md` section 6). Modeled as a constant ratio below the
 * chanter's own fundamental (an octave-and-a-fifth down, a common drone
 * interval choice) rather than a fixed absolute pitch, so the drone stays
 * musically related to whatever note is actually requested.
 */
const BAGPIPE_DRONE_RATIO = 1 / 3;
const BAGPIPE_DRONE_LEVEL_FRACTION = 0.5;

export interface ScheduledBagpipeVoice extends ScheduledVoice {
  fundamentalHz: number;
  noteGain: GainNodeLike;
}

/**
 * Schedules one bagpipe chanter note, reusing `free-reed-voice.ts`'s
 * exported `FREE_REED_PARTIALS` bank (the same reed-colored near-harmonic
 * partial set every free-reed instrument in this package shares) and
 * `velocityToFreeReedGain()`'s normalized 0-1 shape, but with a near-flat,
 * essentially NON-DECAYING sustained envelope (module docs) instead of
 * `scheduleFreeReedVoice()`'s own envelope, PLUS a simultaneous drone
 * oscillator -- see module docs for why this isn't just a call to
 * `scheduleFreeReedVoice()` with a new `kind`.
 */
export function scheduleBagpipeVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  assignment: PlaybackAssignment,
  destination: AudioNodeLike
): ScheduledBagpipeVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const duration = Math.max(MIN_DEFAULT_DURATION_SECONDS, event.duration);
  const stopTime = startTime + duration;

  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const normalizedVelocity = velocityToFreeReedGain(event.velocity); // 0-1-ish shape reused, rescaled below.
  const narrowVelocityGain = BAGPIPE_GAIN_FLOOR + BAGPIPE_GAIN_BONUS * Math.max(0, Math.min(1, normalizedVelocity - 0.3));

  const noteGain: GainNodeLike = audioContext.createGain();
  noteGain.connect(destination);

  const peakGain = BAGPIPE_VOICE_LEVEL * narrowVelocityGain;
  // Sustained/non-decaying: quick rise straight to the held level, flat
  // hold for the whole note, quick release -- no per-note dynamic swell or
  // decay while the bag stays pressurized (module docs).
  noteGain.gain.setValueAtTime(0.0001, startTime);
  noteGain.gain.linearRampToValueAtTime(peakGain, startTime + BAGPIPE_ATTACK_SECONDS);
  noteGain.gain.setValueAtTime(peakGain, Math.max(startTime + BAGPIPE_ATTACK_SECONDS, stopTime - BAGPIPE_RELEASE_SECONDS));
  noteGain.gain.exponentialRampToValueAtTime(0.0001, stopTime);

  const partialGainSum = FREE_REED_PARTIALS.reduce((sum, partial) => sum + partial.gain, 0);
  for (const partial of FREE_REED_PARTIALS) {
    const partialGainNode: GainNodeLike = audioContext.createGain();
    // Chanter reeds read buzzier/brighter than a reed organ's (double-reed
    // conical chanter bore, loud outdoor ceremonial/military instrument) --
    // a flatter (less brightness-scaled) weighting than `free-reed-
    // voice.ts`'s own per-kind brightness factors gives a simpler, buzzier
    // partial bank here.
    partialGainNode.gain.setValueAtTime(partial.gain / partialGainSum, startTime);
    partialGainNode.connect(noteGain);

    const oscillator = audioContext.createOscillator();
    // A reed's own near-on/off airflow modulation reads closer to a
    // sawtooth than a sine -- same carrier choice `free-reed-voice.ts`
    // makes for its own reed partials.
    oscillator.type = 'sawtooth';
    oscillator.frequency.setValueAtTime(fundamentalHz * partial.ratio, startTime);
    oscillator.connect(partialGainNode);
    oscillator.start(startTime);
    oscillator.stop(stopTime + 0.02);
  }

  // Simultaneous drone: a fixed-ratio-below oscillator sounding for the
  // whole note, independent of the chanter partial bank above (module
  // docs / `docs/ethnic-research.md` section 6).
  const droneGain: GainNodeLike = audioContext.createGain();
  droneGain.gain.setValueAtTime(0.0001, startTime);
  droneGain.gain.linearRampToValueAtTime(peakGain * BAGPIPE_DRONE_LEVEL_FRACTION, startTime + BAGPIPE_ATTACK_SECONDS);
  droneGain.gain.setValueAtTime(peakGain * BAGPIPE_DRONE_LEVEL_FRACTION, Math.max(startTime + BAGPIPE_ATTACK_SECONDS, stopTime - BAGPIPE_RELEASE_SECONDS));
  droneGain.gain.exponentialRampToValueAtTime(0.0001, stopTime);
  droneGain.connect(destination);

  const droneOscillator = audioContext.createOscillator();
  droneOscillator.type = 'sawtooth';
  droneOscillator.frequency.setValueAtTime(fundamentalHz * BAGPIPE_DRONE_RATIO, startTime);
  droneOscillator.connect(droneGain);
  droneOscillator.start(startTime);
  droneOscillator.stop(stopTime + 0.02);

  return { event, startTime, stopTime, assignment, source: null, gainNode: noteGain, fundamentalHz, noteGain };
}

export const bagPipeVoice: InstrumentFamilyVoiceHandler = {
  name: 'bag-pipe',
  programRange: [BAG_PIPE_PROGRAM, BAG_PIPE_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const destination = context.destination ?? audioContext.destination;
    return scheduleBagpipeVoice(audioContext, shiftedEvent, assignment, destination);
  },
};

// ---------------------------------------------------------------------
// Fiddle (GM 110): direct bowed-string-voice.ts / VIOLIN_PROFILE reuse
// ---------------------------------------------------------------------

/**
 * Fiddle, GM program 110: acoustically the SAME instrument as Violin (GM
 * 40) -- "fiddle" names a folk/traditional playing style and repertoire,
 * not a physically different instrument (`docs/ethnic-research.md` section
 * 7, `docs/families/ethnic.md`'s pre-existing note on this program). This
 * profile is `VIOLIN_PROFILE` (`bowed-string-family-voices.ts`) spread
 * with a slightly more aggressive bow-pressure/brightness default --
 * `velocityBrightnessGrowth` raised and `bowNoiseCutoffHz` raised -- for a
 * genuine (if modest) audible differentiation from the orchestral violin
 * voice, reflecting the harder-driven, less legato-bow-control style
 * typical of folk fiddling, while keeping every other physical parameter
 * (body resonance, partial count, bow-settling time) IDENTICAL, since it
 * is legitimately the same physical instrument.
 */
export const FIDDLE_PROFILE: BowedStringProfile = {
  ...VIOLIN_PROFILE,
  name: 'fiddle',
  velocityBrightnessGrowth: 0.38,
  bowNoiseCutoffHz: 6500,
};

export const fiddleVoice: InstrumentFamilyVoiceHandler = {
  name: 'fiddle',
  programRange: [FIDDLE_PROGRAM, FIDDLE_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const bowedVoice = scheduleBowedStringVoice(audioContext, shiftedEvent, FIDDLE_PROFILE, { destination: context.destination });
    return { event, startTime: bowedVoice.startTime, stopTime: bowedVoice.stopTime, assignment, source: null };
  },
};

// ---------------------------------------------------------------------
// Shanai (GM 111): DOUBLE_REED_PARTIALS reuse, buzzier/nasal formant
// ---------------------------------------------------------------------

const SHANAI_LOCK_IN_SECONDS = 0.012;
const SHANAI_LOCK_IN_OVERSHOOT_RATIO = 1.025;
const SHANAI_RELEASE_SECONDS = 0.03;
const SHANAI_VOICE_LEVEL = 0.12;
const SHANAI_VELOCITY_GAIN_FLOOR = 0.4;
const SHANAI_VELOCITY_GAIN_BONUS = 0.6;
/** Nasal-formant boost: a peaking filter emphasizing the upper-midrange
 * band real double-reed conical-bore instruments concentrate energy in
 * when played buzzy/loud (the shanai's reputation as louder and more
 * nasal/buzzy than an oboe of similar mechanism -- `docs/ethnic-
 * research.md` section 8), layered AFTER the reed-partial additive bank,
 * the same structural device `brass-voice.ts`'s harmonic-mute comb filter
 * uses for its own post-partial-bank spectral shaping, reused here for a
 * resonance boost instead of a mute's notch.
 */
const SHANAI_NASAL_FORMANT_HZ = 2600;
const SHANAI_NASAL_FORMANT_Q = 2.2;
const SHANAI_NASAL_FORMANT_GAIN_DB = 7;

export interface ScheduledShanaiVoice extends ScheduledVoice {
  fundamentalHz: number;
  noteGain: GainNodeLike;
  formantFilter: BiquadFilterNodeLike;
}

/**
 * Schedules one shanai note: reuses `reed-woodwind-voice.ts`'s exported
 * `DOUBLE_REED_PARTIALS` bank directly (the shanai is mechanically a
 * double-reed conical-bore instrument, the same family as oboe/English
 * horn/bassoon), with its OWN brief reed-lock-in attack (reimplemented
 * locally, same per-family-duplication convention `reed-woodwind-voice.ts`
 * itself follows relative to `free-reed-voice.ts`) and its own nasal-
 * formant peaking boost for a buzzier, more nasal tone than the oboe
 * profile. Continuous pitch glides (meend) between notes -- a defining
 * shanai PERFORMANCE technique -- are explicitly NOT modeled here: this
 * function synthesizes one discrete, fixed-pitch note at a time, same as
 * every other voice in this package, and a note-to-note glide is a
 * scheduling/portamento behavior outside a single note's own synthesis
 * (`docs/ethnic-research.md` section 8 states this limitation plainly).
 */
export function scheduleShanaiVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  assignment: PlaybackAssignment,
  destination: AudioNodeLike
): ScheduledShanaiVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const duration = Math.max(MIN_DEFAULT_DURATION_SECONDS, event.duration);
  const stopTime = startTime + duration;

  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const normalizedVelocity = Math.max(0, Math.min(1, event.velocity / 110));
  const velocityGain = SHANAI_VELOCITY_GAIN_FLOOR + SHANAI_VELOCITY_GAIN_BONUS * normalizedVelocity;
  const lockInSeconds = Math.min(SHANAI_LOCK_IN_SECONDS, duration / 2);

  const formantFilter: BiquadFilterNodeLike = audioContext.createBiquadFilter();
  formantFilter.type = 'peaking';
  formantFilter.frequency.setValueAtTime(SHANAI_NASAL_FORMANT_HZ, startTime);
  formantFilter.Q.setValueAtTime(SHANAI_NASAL_FORMANT_Q, startTime);
  formantFilter.gain.setValueAtTime(SHANAI_NASAL_FORMANT_GAIN_DB, startTime);
  formantFilter.connect(destination);

  const noteGain: GainNodeLike = audioContext.createGain();
  noteGain.connect(formantFilter);

  const peakGain = SHANAI_VOICE_LEVEL * velocityGain;
  noteGain.gain.setValueAtTime(0.0001, startTime);
  noteGain.gain.linearRampToValueAtTime(peakGain, startTime + lockInSeconds);
  noteGain.gain.setValueAtTime(peakGain, Math.max(startTime + lockInSeconds, stopTime - SHANAI_RELEASE_SECONDS));
  noteGain.gain.exponentialRampToValueAtTime(0.0001, stopTime);

  const partialGainSum = DOUBLE_REED_PARTIALS.reduce((sum, partial) => sum + partial.gain, 0);
  for (const partial of DOUBLE_REED_PARTIALS) {
    const targetFrequencyHz = fundamentalHz * partial.ratio;
    const partialGainNode: GainNodeLike = audioContext.createGain();
    // Extra upper-partial weighting beyond the shared double-reed bank's
    // own gains -- the buzzier/more-nasal-than-oboe character this
    // profile exists to add (module docs).
    const weightedGain = partial.ratio === 1 ? partial.gain : partial.gain * 1.2;
    partialGainNode.gain.setValueAtTime(weightedGain / partialGainSum, startTime);
    partialGainNode.connect(noteGain);

    const oscillator = audioContext.createOscillator();
    oscillator.type = 'sawtooth';
    oscillator.frequency.setValueAtTime(targetFrequencyHz * SHANAI_LOCK_IN_OVERSHOOT_RATIO, startTime);
    oscillator.frequency.linearRampToValueAtTime(targetFrequencyHz / SHANAI_LOCK_IN_OVERSHOOT_RATIO, startTime + lockInSeconds * 0.5);
    oscillator.frequency.linearRampToValueAtTime(targetFrequencyHz, startTime + lockInSeconds);
    oscillator.connect(partialGainNode);
    oscillator.start(startTime);
    oscillator.stop(stopTime + 0.02);
  }

  return { event, startTime, stopTime, assignment, source: null, gainNode: noteGain, fundamentalHz, noteGain, formantFilter };
}

export const shanaiVoice: InstrumentFamilyVoiceHandler = {
  name: 'shanai',
  programRange: [SHANAI_PROGRAM, SHANAI_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const destination = context.destination ?? audioContext.destination;
    return scheduleShanaiVoice(audioContext, shiftedEvent, assignment, destination);
  },
};

/** All eight Ethnic-family handlers (GM 104-111), in GM program order --
 * a caller can spread this onto `INSTRUMENT_FAMILY_VOICES`
 * (`instrument-family-voices.ts`), mirroring `FREE_REED_VOICES`'s/
 * `REED_WOODWIND_VOICES`'s convention. */
export const ETHNIC_FAMILY_VOICES: readonly InstrumentFamilyVoiceHandler[] = [
  sitarVoice,
  banjoVoice,
  shamisenVoice,
  kotoVoice,
  kalimbaVoice,
  bagPipeVoice,
  fiddleVoice,
  shanaiVoice,
];

export type { AudioBufferSourceNodeLike, AudioContextLike, AudioNodeLike, BiquadFilterNodeLike, GainNodeLike };
