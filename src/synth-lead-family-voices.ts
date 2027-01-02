/**
 * Thin per-program wiring over `synth-electronic-voice.ts`'s shared
 * synthesis core for the GM Synth Lead family (GM 81-87 -- 80, Lead 1
 * "square", is already claimed, see note below). See
 * `docs/synth-lead-research.md` for the synthesis-technique citations
 * and `synth-electronic-voice.ts`'s module docs for the shared building
 * blocks every profile below just recombines differently.
 *
 * GM program coverage (0-indexed program numbers):
 *   - 80 Lead 1 (square): NOT covered by this file. `buildGmInstrument
 *     Catalog()` already reports program 80 as `hasVoiceModel: true`
 *     (handler name `"calliope"`, `calliope-voice.ts`'s
 *     `CALLIOPE_PROGRAM = 80`). That is very likely an existing,
 *     pre-this-task off-by-one bug -- GM program 80 is "Lead 1
 *     (square)", and "Lead 3 (calliope)" is program 82, not 80 -- but
 *     `calliope-voice.ts` is outside this task's allowed touch set, so
 *     it is NOT fixed here, only flagged for the parent's review. Per
 *     this task's own "only model the gaps" instruction, this file does
 *     not add a second, competing handler for program 80 (the registry
 *     match is first-range-wins, so it would never fire anyway).
 *   - 81 Lead 2 (sawtooth): literally named after its raw oscillator
 *     waveform -- a plain sawtooth IS the correct model here, per the
 *     task's own framing, with a punchy lead ADSR (fast attack, short
 *     decay, no real sustain, quick release) and a light 3-voice
 *     unison/"supersaw"-style detune for thickness.
 *   - 82 Lead 3 (calliope): the GM program the name actually describes
 *     (see the 80/82 note above). Modeled independently of
 *     `calliope-voice.ts`'s acoustic-pressure-pipe model (out of this
 *     file's scope to import/reuse) as GM's own "bright, whistle-like
 *     synth tone" framing (`docs/families/synth-lead.md`): a triangle
 *     core through a narrow, bright bandpass filter.
 *   - 83 Lead 4 (chiff): a sine/triangle tonal core plus a genuine
 *     noise-burst attack transient -- "chiff" names exactly this
 *     synth-design element (a short breathy noise burst at note onset
 *     imitating a flute/organ-pipe's breathy attack).
 *   - 84 Lead 5 (charang): a distorted/overdriven sawtooth lead --
 *     modeled via extra odd-harmonic partials layered onto the core
 *     oscillator, approximating soft-clip distortion's well-documented
 *     harmonic-enrichment signature (see `synth-electronic-voice.ts`'s
 *     `extraOddHarmonics` docs for why, instead of a literal
 *     WaveShaperNode curve).
 *   - 85 Lead 6 (voice): a sawtooth core through two vowel-formant
 *     peaking filters -- the standard "vocal-formant synth lead" patch-
 *     design trick.
 *   - 86 Lead 7 (fifths): the fundamental plus an extra oscillator a
 *     perfect fifth (7 semitones) above it -- a real, well-documented
 *     synth-lead patch-design trick named directly after what it does.
 *   - 87 Lead 8 (bass + lead): the lead tone plus a sub-oscillator one
 *     octave below -- the classic "bass+lead" layering convention the
 *     program name describes.
 */
import type { InstrumentFamilyVoiceHandler } from './instrument-family-voices.ts';
import { scheduleSynthElectronicVoice, type SynthElectronicProfile } from './synth-electronic-voice.ts';

/** GM program numbers (0-indexed) this module dispatches on. */
const LEAD_2_SAWTOOTH_PROGRAM = 81;
const LEAD_3_CALLIOPE_PROGRAM = 82;
const LEAD_4_CHIFF_PROGRAM = 83;
const LEAD_5_CHARANG_PROGRAM = 84;
const LEAD_6_VOICE_PROGRAM = 85;
const LEAD_7_FIFTHS_PROGRAM = 86;
const LEAD_8_BASS_LEAD_PROGRAM = 87;

export const LEAD_2_SAWTOOTH_PROFILE: SynthElectronicProfile = {
  name: 'lead-2-sawtooth',
  waveform: 'sawtooth',
  unisonDetuneCents: [-8, 0, 8],
  attackSeconds: 0.006,
  decaySeconds: 0.05,
  sustainLevel: 0.85,
  releaseSeconds: 0.08,
};

export const LEAD_3_CALLIOPE_PROFILE: SynthElectronicProfile = {
  name: 'lead-3-calliope-synth',
  waveform: 'triangle',
  unisonDetuneCents: [0],
  filter: { type: 'bandpass', startHz: 1900, q: 3.2 },
  attackSeconds: 0.03,
  decaySeconds: 0.1,
  sustainLevel: 0.8,
  releaseSeconds: 0.15,
};

export const LEAD_4_CHIFF_PROFILE: SynthElectronicProfile = {
  name: 'lead-4-chiff',
  waveform: 'triangle',
  unisonDetuneCents: [0],
  noiseBurstAttack: { cutoffHz: 5200, gainFraction: 0.9, durationSeconds: 0.06 },
  attackSeconds: 0.018,
  decaySeconds: 0.08,
  sustainLevel: 0.8,
  releaseSeconds: 0.12,
};

export const LEAD_5_CHARANG_PROFILE: SynthElectronicProfile = {
  name: 'lead-5-charang',
  waveform: 'sawtooth',
  unisonDetuneCents: [-5, 5],
  extraOddHarmonics: { count: 3, gainFraction: 0.65 },
  attackSeconds: 0.004,
  decaySeconds: 0.05,
  sustainLevel: 0.8,
  releaseSeconds: 0.07,
};

export const LEAD_6_VOICE_PROFILE: SynthElectronicProfile = {
  name: 'lead-6-voice',
  waveform: 'sawtooth',
  unisonDetuneCents: [0],
  formants: [
    { frequencyHz: 700, q: 5, gainDb: 8 },
    { frequencyHz: 1200, q: 6, gainDb: 6 },
  ],
  attackSeconds: 0.02,
  decaySeconds: 0.08,
  sustainLevel: 0.75,
  releaseSeconds: 0.1,
};

export const LEAD_7_FIFTHS_PROFILE: SynthElectronicProfile = {
  name: 'lead-7-fifths',
  waveform: 'sawtooth',
  unisonDetuneCents: [0],
  fifthAboveGainFraction: 0.5,
  attackSeconds: 0.005,
  decaySeconds: 0.05,
  sustainLevel: 0.8,
  releaseSeconds: 0.08,
};

export const LEAD_8_BASS_LEAD_PROFILE: SynthElectronicProfile = {
  name: 'lead-8-bass-lead',
  waveform: 'sawtooth',
  unisonDetuneCents: [-6, 6],
  subOctaveGainFraction: 0.6,
  attackSeconds: 0.005,
  decaySeconds: 0.05,
  sustainLevel: 0.85,
  releaseSeconds: 0.09,
};

function profileForProgram(program: number): SynthElectronicProfile {
  switch (program) {
    case LEAD_3_CALLIOPE_PROGRAM:
      return LEAD_3_CALLIOPE_PROFILE;
    case LEAD_4_CHIFF_PROGRAM:
      return LEAD_4_CHIFF_PROFILE;
    case LEAD_5_CHARANG_PROGRAM:
      return LEAD_5_CHARANG_PROFILE;
    case LEAD_6_VOICE_PROGRAM:
      return LEAD_6_VOICE_PROFILE;
    case LEAD_7_FIFTHS_PROGRAM:
      return LEAD_7_FIFTHS_PROFILE;
    case LEAD_8_BASS_LEAD_PROGRAM:
      return LEAD_8_BASS_LEAD_PROFILE;
    default:
      return LEAD_2_SAWTOOTH_PROFILE;
  }
}

/** One handler per program (rather than one [81,87]-range handler with
 * internal dispatch) so `instrument-family-voices.ts`'s registry keeps
 * its existing "one handler per program/profile" convention
 * (`bowedStringFamilyVoice` is the one range-based exception, for a
 * shared physical model; these seven programs are genuinely seven
 * different synthesis recipes, not profile variants of one). */
function makeLeadHandler(program: number, name: string): InstrumentFamilyVoiceHandler {
  return {
    name,
    programRange: [program, program],
    schedule(audioContext, event, shiftedEvent, assignment, context) {
      const voice = scheduleSynthElectronicVoice(audioContext, shiftedEvent, profileForProgram(event.program), {
        destination: context.destination,
      });
      return { event, startTime: voice.startTime, stopTime: voice.stopTime, assignment, source: null };
    },
  };
}

export const lead2SawtoothVoice = makeLeadHandler(LEAD_2_SAWTOOTH_PROGRAM, LEAD_2_SAWTOOTH_PROFILE.name);
export const lead3CalliopeSynthVoice = makeLeadHandler(LEAD_3_CALLIOPE_PROGRAM, LEAD_3_CALLIOPE_PROFILE.name);
export const lead4ChiffVoice = makeLeadHandler(LEAD_4_CHIFF_PROGRAM, LEAD_4_CHIFF_PROFILE.name);
export const lead5CharangVoice = makeLeadHandler(LEAD_5_CHARANG_PROGRAM, LEAD_5_CHARANG_PROFILE.name);
export const lead6VoiceVoice = makeLeadHandler(LEAD_6_VOICE_PROGRAM, LEAD_6_VOICE_PROFILE.name);
export const lead7FifthsVoice = makeLeadHandler(LEAD_7_FIFTHS_PROGRAM, LEAD_7_FIFTHS_PROFILE.name);
export const lead8BassLeadVoice = makeLeadHandler(LEAD_8_BASS_LEAD_PROGRAM, LEAD_8_BASS_LEAD_PROFILE.name);

/** Every handler in this module, in program order -- convenient for a
 * caller that wants to splice all seven into `INSTRUMENT_FAMILY_VOICES`
 * (`instrument-family-voices.ts`) at once; that file itself is not
 * touched here. */
export const SYNTH_LEAD_FAMILY_VOICES: readonly InstrumentFamilyVoiceHandler[] = [
  lead2SawtoothVoice,
  lead3CalliopeSynthVoice,
  lead4ChiffVoice,
  lead5CharangVoice,
  lead6VoiceVoice,
  lead7FifthsVoice,
  lead8BassLeadVoice,
];
