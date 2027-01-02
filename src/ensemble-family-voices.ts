/**
 * The whole GM Ensemble family, GM 48-55 (previously entirely
 * unmodeled): String Ensemble 1/2, Synth Strings 1/2, Choir Aahs, Voice
 * Oohs, Synth Voice, Orchestra Hit. Wired into the registry exclusively
 * through `instrument-family-voices.ts`.
 *
 * Four genuinely different synthesis techniques live here:
 * - String Ensemble 1/2 (48-49): several DETUNED copies of the existing
 *   bowed-string model, modeling the real acoustic chorus/beating effect
 *   of many players not playing in perfect unison.
 * - Synth Strings 1/2 (50-51): real electronic analog-synth pads
 *   (`subtractive-synth-voice.ts`), not acoustic string modeling at all.
 * - Choir Aahs / Voice Oohs (52-53): vowel-FORMANT synthesis, using real
 *   measured formant frequencies, not a flat oscillator.
 * - Synth Voice (54): an electronic vocoder-flavored variant of the same
 *   formant idea, through a synth oscillator with a swept resonant
 *   filter instead of fixed natural-vowel formant bands.
 * - Orchestra Hit (55): a short, dense, fast-decaying layered burst of
 *   brass + strings + a timpani strike this package has ALREADY built
 *   (`brass-voice.ts`, `bowed-string-voice.ts`, `strings-tail-voices.ts`)
 *   -- a real sforzando stab, not a sine blip.
 *
 * See `docs/ensemble-research.md` for citations.
 */
import type { NoteEvent, PlaybackAssignment } from './types.ts';
import type { AudioContextLike, AudioNodeLike, BiquadFilterNodeLike, GainNodeLike, ScheduledVoice } from './engine.ts';
import type { InstrumentFamilyVoiceContext, InstrumentFamilyVoiceHandler } from './instrument-family-voices.ts';
import { scheduleBowedStringVoice, type BowedStringProfile } from './bowed-string-voice.ts';
import { VIOLIN_PROFILE, VIOLA_PROFILE, CELLO_PROFILE } from './bowed-string-family-voices.ts';
import { scheduleSubtractiveSynthVoice, type SubtractiveSynthProfile } from './subtractive-synth-voice.ts';
import { scheduleBrassVoice } from './brass-voice.ts';
import { BRASS_SECTION_PROFILE } from './brass-family-voices.ts';
import { scheduleTimpaniVoice, TIMPANI_PROFILE } from './strings-tail-voices.ts';
import { midiNoteToFrequencyHz } from './pitch.ts';

const STRING_ENSEMBLE_1_PROGRAM = 48;
const STRING_ENSEMBLE_2_PROGRAM = 49;
const SYNTH_STRINGS_1_PROGRAM = 50;
const SYNTH_STRINGS_2_PROGRAM = 51;
const CHOIR_AAHS_PROGRAM = 52;
const VOICE_OOHS_PROGRAM = 53;
const SYNTH_VOICE_PROGRAM = 54;
const ORCHESTRA_HIT_PROGRAM = 55;

// ---------------------------------------------------------------------
// String Ensemble 1/2, GM 48-49: detuned-unison bowed-string chorus
// ---------------------------------------------------------------------

/**
 * A real string SECTION is many individual players bowing the "same"
 * note, each with slightly different pitch, timing, and bow-noise detail
 * -- the combined, slightly-detuned, slightly-decorrelated sum is what
 * gives an ensemble its characteristic lush, chorused quality, distinct
 * from a single soloist's clean tone (`docs/ensemble-research.md`
 * section 1, citing the well-documented "chorus effect" of multiple
 * detuned oscillators/players, e.g. analog chorus-pedal design
 * literature and the classic observation that electronic "ensemble"/
 * string-machine effects units exist specifically to emulate this
 * acoustic phenomenon). Modeled here as `voiceCount` independent calls
 * into the UNCHANGED `scheduleBowedStringVoice()`, each detuned by a
 * different small number of cents, summed through a shared gain node
 * scaled by `1/sqrt(voiceCount)` -- the standard decorrelated-sum
 * loudness compensation (N incoherent equal-amplitude sources sum to
 * `sqrt(N)` times one source's amplitude, not `N` times).
 */
export interface StringEnsembleProfile {
  bowedProfile: BowedStringProfile;
  voiceCount: number;
  /** Per-voice detune offsets in cents, length must equal `voiceCount`. */
  detuneCentsPerVoice: number[];
}

export const STRING_ENSEMBLE_1_PROFILE: StringEnsembleProfile = {
  bowedProfile: VIOLIN_PROFILE,
  voiceCount: 4,
  detuneCentsPerVoice: [-9, -3, 4, 10],
};

/** String Ensemble 2: a darker section (violas/cellos-leaning) with a
 * slightly wider detune spread -- most GM soundbanks give "2" a lower,
 * warmer character than "1". */
export const STRING_ENSEMBLE_2_PROFILE: StringEnsembleProfile = {
  bowedProfile: VIOLA_PROFILE,
  voiceCount: 4,
  detuneCentsPerVoice: [-12, -4, 5, 13],
};

export function scheduleStringEnsembleVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: StringEnsembleProfile,
  options: { destination?: AudioNodeLike } = {}
): ScheduledVoice {
  const destination = options.destination ?? audioContext.destination;
  const ensembleGain: GainNodeLike = audioContext.createGain();
  const scale = 1 / Math.sqrt(Math.max(1, profile.voiceCount));
  ensembleGain.gain.setValueAtTime(scale, 0);
  ensembleGain.connect(destination);

  let startTime = 0;
  let stopTime = 0;
  profile.detuneCentsPerVoice.forEach((cents, index) => {
    const detunedEvent: NoteEvent = { ...event, note: event.note + cents / 100 };
    const voice = scheduleBowedStringVoice(audioContext, detunedEvent, profile.bowedProfile, { destination: ensembleGain });
    if (index === 0) startTime = voice.startTime;
    stopTime = Math.max(stopTime, voice.stopTime);
  });

  return { event, startTime, stopTime, assignment: { mode: 'silent' }, source: null };
}

function makeStringEnsembleHandler(name: string, program: number, profile: StringEnsembleProfile): InstrumentFamilyVoiceHandler {
  return {
    name,
    programRange: [program, program],
    schedule(audioContext, event, shiftedEvent, assignment, context) {
      const voice = scheduleStringEnsembleVoice(audioContext, shiftedEvent, profile, { destination: context.destination });
      return { ...voice, event, assignment };
    },
  };
}

export const stringEnsemble1Voice = makeStringEnsembleHandler('string-ensemble-1', STRING_ENSEMBLE_1_PROGRAM, STRING_ENSEMBLE_1_PROFILE);
export const stringEnsemble2Voice = makeStringEnsembleHandler('string-ensemble-2', STRING_ENSEMBLE_2_PROGRAM, STRING_ENSEMBLE_2_PROFILE);

// ---------------------------------------------------------------------
// Synth Strings 1/2, GM 50-51: electronic analog-synth pad
// ---------------------------------------------------------------------

/**
 * Unlike String Ensemble (an emulation of an ACOUSTIC section), a
 * "Synth Strings" patch is itself an electronic instrument -- the same
 * subtractive VCO/VCF/VCA architecture as the synth-bass patches in
 * `bass-extended-voices.ts`, just with a slow attack/release pad
 * envelope instead of a plucky bass-transient one, and a gentler
 * (lower-resonance, less-swept) filter, which is what gives classic
 * analog string-synth patches their smooth, washy character rather than
 * a bass patch's percussive pluck.
 */
export const SYNTH_STRINGS_1_PROFILE: SubtractiveSynthProfile = {
  name: 'synth-strings-1',
  waveform: 'sawtooth',
  secondOscillatorDetuneCents: 7,
  filterBaseHz: 900,
  filterEnvAmountHz: 1800,
  filterEnvAttackSeconds: 0.35,
  filterEnvDecaySeconds: 0.4,
  filterSustainFraction: 0.65,
  filterReleaseSeconds: 0.35,
  resonanceQ: 1.2,
  ampAttackSeconds: 0.3,
  ampDecaySeconds: 0.2,
  ampSustainLevel: 0.85,
  ampReleaseSeconds: 0.4,
  level: 0.16,
};

/** Synth Strings 2: a brighter, slightly faster-attack variant, the same
 * "2" relationship most GM banks give their paired pad patches. */
export const SYNTH_STRINGS_2_PROFILE: SubtractiveSynthProfile = {
  ...SYNTH_STRINGS_1_PROFILE,
  name: 'synth-strings-2',
  filterBaseHz: 1200,
  filterEnvAmountHz: 2400,
  filterEnvAttackSeconds: 0.18,
  ampAttackSeconds: 0.15,
  resonanceQ: 2,
};

function makeSynthStringsHandler(name: string, program: number, profile: SubtractiveSynthProfile): InstrumentFamilyVoiceHandler {
  return {
    name,
    programRange: [program, program],
    schedule(audioContext, event, shiftedEvent, assignment, context) {
      const voice = scheduleSubtractiveSynthVoice(audioContext, shiftedEvent, profile, { destination: context.destination });
      return { event, startTime: voice.startTime, stopTime: voice.stopTime, assignment, source: null };
    },
  };
}

export const synthStrings1Voice = makeSynthStringsHandler('synth-strings-1', SYNTH_STRINGS_1_PROGRAM, SYNTH_STRINGS_1_PROFILE);
export const synthStrings2Voice = makeSynthStringsHandler('synth-strings-2', SYNTH_STRINGS_2_PROGRAM, SYNTH_STRINGS_2_PROFILE);

// ---------------------------------------------------------------------
// Choir Aahs / Voice Oohs, GM 52-53: vowel-formant synthesis
// ---------------------------------------------------------------------

/**
 * The SOURCE-FILTER model of the human voice [1]: vocal-fold vibration
 * produces a buzzy, harmonically-rich source (approximated here by a
 * sawtooth oscillator, the same "already harmonically rich" excitation
 * `subtractive-synth-voice.ts` uses, standing in for the glottal pulse
 * train), which the vocal tract then shapes into resonant peaks called
 * FORMANTS -- a small number of frequency bands (F1, F2, F3...) specific
 * to each vowel that the ear uses to identify it. Real measured formant
 * frequencies for English vowels are classic, widely-cited acoustic-
 * phonetics data [2]; this prototype models exactly two of those vowels
 * -- "ah" (as in "father"), GM's "Choir Aahs", and "oo" (as in "boot"),
 * GM's "Voice Oohs" -- as THREE parallel bandpass filters at each
 * vowel's F1/F2/F3, fed from the same sawtooth source and summed.
 */
export interface FormantBand {
  frequencyHz: number;
  q: number;
}

export interface VocalFormantProfile {
  name: string;
  formants: readonly FormantBand[];
  attackSeconds: number;
  releaseSeconds: number;
  level: number;
}

/** "Ah" vowel (/ɑ/, as in "father") -- representative adult-voice
 * formant frequencies from Peterson & Barney's classic measurements [2],
 * as commonly republished (e.g. in Ladefoged's phonetics textbooks):
 * F1 ~ 730Hz, F2 ~ 1090Hz, F3 ~ 2440Hz. */
export const CHOIR_AAHS_PROFILE: VocalFormantProfile = {
  name: 'choir-aahs',
  formants: [
    { frequencyHz: 730, q: 8 },
    { frequencyHz: 1090, q: 10 },
    { frequencyHz: 2440, q: 12 },
  ],
  attackSeconds: 0.25,
  releaseSeconds: 0.3,
  level: 0.17,
};

/** "Oo" vowel (/u/, as in "boot") -- Peterson & Barney [2]: F1 ~ 300Hz,
 * F2 ~ 870Hz, F3 ~ 2240Hz. A much lower F1/F2 than "ah", the classic
 * acoustic signature of a close, back, rounded vowel. */
export const VOICE_OOHS_PROFILE: VocalFormantProfile = {
  name: 'voice-oohs',
  formants: [
    { frequencyHz: 300, q: 10 },
    { frequencyHz: 870, q: 10 },
    { frequencyHz: 2240, q: 12 },
  ],
  attackSeconds: 0.22,
  releaseSeconds: 0.3,
  level: 0.17,
};

export interface ScheduledVocalFormantVoice {
  event: NoteEvent;
  startTime: number;
  noteOffTime: number;
  stopTime: number;
  formantFilters: BiquadFilterNodeLike[];
  sourceGain: GainNodeLike;
}

/** Schedules one vowel-formant voice: a sawtooth glottal-source
 * approximation through `formants.length` parallel bandpass filters
 * (one per formant), summed into a slow choir-like attack/release
 * envelope (singers/choirs swell in and out, unlike a plucked/struck
 * voice's instant attack). `options.filterType` lets `synthVoice()`
 * below reuse this same structure with a lowpass sweep instead of fixed
 * bandpass formants for its more electronic character. */
export function scheduleVocalFormantVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: VocalFormantProfile,
  options: { destination?: AudioNodeLike } = {}
): ScheduledVocalFormantVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const noteOffTime = startTime + event.duration;
  const stopTime = noteOffTime + profile.releaseSeconds + 0.05;

  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const peakLevel = profile.level * Math.max(0.12, Math.min(1, event.velocity / 110));
  const destination = options.destination ?? audioContext.destination;

  const sourceGain = audioContext.createGain();
  const attackEnd = startTime + Math.max(0.01, profile.attackSeconds);
  sourceGain.gain.setValueAtTime(0.0001, startTime);
  sourceGain.gain.linearRampToValueAtTime(peakLevel, attackEnd);
  sourceGain.gain.setValueAtTime(peakLevel, noteOffTime);
  sourceGain.gain.exponentialRampToValueAtTime(0.0001, noteOffTime + profile.releaseSeconds);

  const oscillator = audioContext.createOscillator();
  oscillator.type = 'sawtooth';
  oscillator.frequency.setValueAtTime(fundamentalHz, startTime);
  oscillator.connect(sourceGain);
  oscillator.start(startTime);
  oscillator.stop(stopTime);

  const formantFilters: BiquadFilterNodeLike[] = profile.formants.map((formant) => {
    const filter = audioContext.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(formant.frequencyHz, startTime);
    filter.Q.setValueAtTime(formant.q, startTime);
    sourceGain.connect(filter);
    filter.connect(destination);
    return filter;
  });

  return { event, startTime, noteOffTime, stopTime, formantFilters, sourceGain };
}

function makeVocalFormantHandler(program: number, profile: VocalFormantProfile): InstrumentFamilyVoiceHandler {
  return {
    name: profile.name,
    programRange: [program, program],
    schedule(audioContext, event, shiftedEvent, assignment, context) {
      const voice = scheduleVocalFormantVoice(audioContext, shiftedEvent, profile, { destination: context.destination });
      return { event, startTime: voice.startTime, stopTime: voice.stopTime, assignment, source: null };
    },
  };
}

export const choirAahsVoice = makeVocalFormantHandler(CHOIR_AAHS_PROGRAM, CHOIR_AAHS_PROFILE);
export const voiceOohsVoice = makeVocalFormantHandler(VOICE_OOHS_PROGRAM, VOICE_OOHS_PROFILE);

// ---------------------------------------------------------------------
// Synth Voice, GM 54: vocoder-flavored electronic voice
// ---------------------------------------------------------------------

/**
 * GM's "Synth Voice" is meant to sound deliberately ELECTRONIC/robotic
 * -- a vocoder-through-a-synth aesthetic [3], not a natural vowel. This
 * prototype encodes that distinction by NOT using `VocalFormantProfile`'s
 * fixed natural-vowel bands: instead a square-wave source (a more
 * buzzed, less "breathy" timbre than the choir's sawtooth) drives a
 * SINGLE resonant bandpass filter that SWEEPS across a formant-ish range
 * during the note, loosely suggesting a vocoder analysis band sliding
 * rather than a fixed natural vowel shape -- intentionally more
 * synthetic/swept than `choirAahsVoice`/`voiceOohsVoice`.
 */
export const SYNTH_VOICE_PROFILE = {
  name: 'synth-voice',
  sweepStartHz: 500,
  sweepEndHz: 1400,
  q: 14,
  attackSeconds: 0.08,
  releaseSeconds: 0.15,
  level: 0.16,
};

export const synthVoiceVoice: InstrumentFamilyVoiceHandler = {
  name: 'synth-voice',
  programRange: [SYNTH_VOICE_PROGRAM, SYNTH_VOICE_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const profile = SYNTH_VOICE_PROFILE;
    const startTime = Math.max(shiftedEvent.start, audioContext.currentTime);
    const noteOffTime = startTime + shiftedEvent.duration;
    const stopTime = noteOffTime + profile.releaseSeconds + 0.05;
    const fundamentalHz = midiNoteToFrequencyHz(shiftedEvent.note);
    const peakLevel = profile.level * Math.max(0.12, Math.min(1, shiftedEvent.velocity / 110));
    const destination = context.destination ?? audioContext.destination;

    const filter = audioContext.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(profile.q, startTime);
    filter.frequency.setValueAtTime(profile.sweepStartHz, startTime);
    filter.frequency.linearRampToValueAtTime(profile.sweepEndHz, noteOffTime);
    filter.connect(destination);

    const gain = audioContext.createGain();
    const attackEnd = startTime + Math.max(0.01, profile.attackSeconds);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakLevel, attackEnd);
    gain.gain.setValueAtTime(peakLevel, noteOffTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, noteOffTime + profile.releaseSeconds);
    gain.connect(filter);

    const oscillator = audioContext.createOscillator();
    oscillator.type = 'square';
    oscillator.frequency.setValueAtTime(fundamentalHz, startTime);
    oscillator.connect(gain);
    oscillator.start(startTime);
    oscillator.stop(stopTime);

    return { event, startTime, stopTime, assignment, source: null };
  },
};

// ---------------------------------------------------------------------
// Orchestra Hit, GM 55: layered brass + strings + timpani sforzando
// ---------------------------------------------------------------------

/**
 * A real GM "Orchestra Hit" sample is a short, sampled, full-orchestra
 * sforzando stab -- not a lead/pad sound. Rather than invent a new
 * synthesis model, this models the real MUSICAL event a sforzando hit
 * actually is: several sections of a real orchestra playing a single,
 * loud, very short note together [4]. Composed from voices this package
 * has ALREADY built -- `scheduleBrassVoice()` (brass section profile),
 * `scheduleBowedStringVoice()` (violin + cello, an octave apart for
 * width), and `scheduleTimpaniVoice()` (the percussive low-end thwack) --
 * each given a deliberately SHORT note duration so their own existing
 * note-off-triggered release produces the hit's fast decay, exactly the
 * same envelope machinery each model already has for a normal sustained
 * note, just triggered briefly.
 */
const ORCHESTRA_HIT_DURATION_SECONDS = 0.12;
const ORCHESTRA_HIT_LEVEL_SCALE = 0.8;

export const orchestraHitVoice: InstrumentFamilyVoiceHandler = {
  name: 'orchestra-hit',
  programRange: [ORCHESTRA_HIT_PROGRAM, ORCHESTRA_HIT_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const destination = context.destination ?? audioContext.destination;
    const hitGain: GainNodeLike = audioContext.createGain();
    hitGain.gain.setValueAtTime(ORCHESTRA_HIT_LEVEL_SCALE, 0);
    hitGain.connect(destination);

    const hitEvent: NoteEvent = { ...shiftedEvent, duration: ORCHESTRA_HIT_DURATION_SECONDS };
    const brassVoice = scheduleBrassVoice(audioContext, hitEvent, BRASS_SECTION_PROFILE, { destination: hitGain });
    const violinVoice = scheduleBowedStringVoice(audioContext, hitEvent, VIOLIN_PROFILE, { destination: hitGain });
    const celloEvent: NoteEvent = { ...hitEvent, note: hitEvent.note - 12 };
    const celloVoice = scheduleBowedStringVoice(audioContext, celloEvent, CELLO_PROFILE, { destination: hitGain });
    const timpaniVoiceResult = scheduleTimpaniVoice(audioContext, hitEvent, TIMPANI_PROFILE, { destination: hitGain });

    const startTime = brassVoice.startTime;
    const stopTime = Math.max(brassVoice.stopTime, violinVoice.stopTime, celloVoice.stopTime, timpaniVoiceResult.stopTime);
    return { event, startTime, stopTime, assignment, source: null };
  },
};

/** All eight handlers this module adds, in program order. */
export const ENSEMBLE_FAMILY_VOICES: readonly InstrumentFamilyVoiceHandler[] = [
  stringEnsemble1Voice,
  stringEnsemble2Voice,
  synthStrings1Voice,
  synthStrings2Voice,
  choirAahsVoice,
  voiceOohsVoice,
  synthVoiceVoice,
  orchestraHitVoice,
];
