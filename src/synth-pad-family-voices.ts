/**
 * Thin per-program wiring over `synth-electronic-voice.ts`'s shared
 * synthesis core for the GM Synth Pad family (GM 88-95). See
 * `docs/synth-pad-research.md` for the synthesis-technique citations and
 * `synth-electronic-voice.ts`'s module docs for the shared building
 * blocks every profile below just recombines differently.
 *
 * The one thing every GM "Pad" program has in common by definition is a
 * slow attack and a long release (the defining characteristic of a synth
 * pad sound) -- every profile below sets `attackSeconds` well above a
 * lead/pluck voice's and `releaseSeconds` into the ~1 second range, then
 * differs only in waveform/filter/extra-layer choice for each program's
 * own timbral character:
 *
 *   - 88 Pad 1 (new age): soft triangle core, slow LFO-style filter
 *     wobble (`synth-electronic-voice.ts`'s `ElectronicFilterProfile.
 *     wobbleCycles`) -- the "slow LFO-modulated filter sweep" the task
 *     itself calls for.
 *   - 89 Pad 2 (warm): lowpass-filtered sawtooth with the cutoff rolled
 *     down low (literally what "warm" means for a filtered subtractive
 *     pad).
 *   - 90 Pad 3 (polysynth): a 4-voice detuned sawtooth unison stack --
 *     the quintessential classic-analog-polysynth chorus/pad sound.
 *   - 91 Pad 4 (choir): a sawtooth core through two vowel-formant
 *     peaking filters -- a lighter version of Lead 6 (voice)'s same
 *     device, padded with a slow ADSR instead of a lead's punchy one.
 *   - 92 Pad 5 (bowed): a sustained sawtooth with a slow bow-like
 *     amplitude swell (this repo's real bowed-string model,
 *     `bowed-string-voice.ts`, belongs to a different subagent's scope
 *     this pass and is not imported here -- see the task's own fallback
 *     framing for this program).
 *   - 93 Pad 6 (metallic): the shared FM-sideband spectrum
 *     (`synth-electronic-voice.ts`'s `fmSidebands`) with a non-integer
 *     carrier:modulator ratio -- real FM synthesis technique, produces
 *     genuinely inharmonic, bell-like partials.
 *   - 94 Pad 7 (halo): a long, airy release plus a handful of quiet
 *     decaying echo taps (`synth-electronic-voice.ts`'s `echo`) standing
 *     in for reverb-like tail/feedback-delay ambience.
 *   - 95 Pad 8 (sweep): a lowpass filter cutoff swept slowly upward
 *     across the note -- literally the synthesis technique the name
 *     describes.
 */
import type { InstrumentFamilyVoiceHandler } from './instrument-family-voices.ts';
import { scheduleSynthElectronicVoice, type SynthElectronicProfile } from './synth-electronic-voice.ts';

/** GM program numbers (0-indexed) this module dispatches on. */
const PAD_1_NEW_AGE_PROGRAM = 88;
const PAD_2_WARM_PROGRAM = 89;
const PAD_3_POLYSYNTH_PROGRAM = 90;
const PAD_4_CHOIR_PROGRAM = 91;
const PAD_5_BOWED_PROGRAM = 92;
const PAD_6_METALLIC_PROGRAM = 93;
const PAD_7_HALO_PROGRAM = 94;
const PAD_8_SWEEP_PROGRAM = 95;

export const PAD_1_NEW_AGE_PROFILE: SynthElectronicProfile = {
  name: 'pad-1-new-age',
  waveform: 'triangle',
  unisonDetuneCents: [0],
  filter: { type: 'lowpass', startHz: 1200, endHz: 2200, q: 0.8, wobbleCycles: 2 },
  attackSeconds: 0.8,
  decaySeconds: 0.3,
  sustainLevel: 0.8,
  releaseSeconds: 1.2,
};

export const PAD_2_WARM_PROFILE: SynthElectronicProfile = {
  name: 'pad-2-warm',
  waveform: 'sawtooth',
  unisonDetuneCents: [0],
  filter: { type: 'lowpass', startHz: 850, q: 0.7 },
  attackSeconds: 0.6,
  decaySeconds: 0.3,
  sustainLevel: 0.75,
  releaseSeconds: 1.0,
};

export const PAD_3_POLYSYNTH_PROFILE: SynthElectronicProfile = {
  name: 'pad-3-polysynth',
  waveform: 'sawtooth',
  unisonDetuneCents: [-14, -5, 5, 14],
  filter: { type: 'lowpass', startHz: 3200, q: 0.7 },
  attackSeconds: 0.5,
  decaySeconds: 0.25,
  sustainLevel: 0.8,
  releaseSeconds: 0.9,
};

export const PAD_4_CHOIR_PROFILE: SynthElectronicProfile = {
  name: 'pad-4-choir',
  waveform: 'sawtooth',
  unisonDetuneCents: [0],
  formants: [
    { frequencyHz: 800, q: 5, gainDb: 6 },
    { frequencyHz: 1150, q: 6, gainDb: 5 },
  ],
  attackSeconds: 0.7,
  decaySeconds: 0.3,
  sustainLevel: 0.78,
  releaseSeconds: 1.1,
};

export const PAD_5_BOWED_PROFILE: SynthElectronicProfile = {
  name: 'pad-5-bowed',
  waveform: 'sawtooth',
  unisonDetuneCents: [0],
  filter: { type: 'lowpass', startHz: 2500, q: 0.7 },
  // Slow bow-like amplitude swell: an even slower attack than this
  // family's own baseline, approximating the gradual build of a bow
  // drawn across a string rather than a plucked/struck onset.
  attackSeconds: 1.0,
  decaySeconds: 0.4,
  sustainLevel: 0.85,
  releaseSeconds: 1.0,
};

export const PAD_6_METALLIC_PROFILE: SynthElectronicProfile = {
  name: 'pad-6-metallic',
  waveform: 'sine',
  unisonDetuneCents: [0],
  fmSidebands: { modulatorRatio: 3.43, modulationIndex: 2.5, sidebandCount: 4 },
  attackSeconds: 0.3,
  decaySeconds: 0.3,
  sustainLevel: 0.7,
  releaseSeconds: 1.3,
};

export const PAD_7_HALO_PROFILE: SynthElectronicProfile = {
  name: 'pad-7-halo',
  waveform: 'triangle',
  unisonDetuneCents: [0],
  filter: { type: 'highpass', startHz: 300, q: 0.6 },
  echo: { delaySeconds: 0.18, feedback: 0.55, tapCount: 5 },
  attackSeconds: 0.9,
  decaySeconds: 0.4,
  sustainLevel: 0.7,
  releaseSeconds: 1.5,
};

export const PAD_8_SWEEP_PROFILE: SynthElectronicProfile = {
  name: 'pad-8-sweep',
  waveform: 'sawtooth',
  unisonDetuneCents: [-6, 6],
  filter: { type: 'lowpass', startHz: 300, endHz: 4000, q: 0.8 },
  attackSeconds: 0.5,
  decaySeconds: 0.3,
  sustainLevel: 0.8,
  releaseSeconds: 1.0,
};

function profileForProgram(program: number): SynthElectronicProfile {
  switch (program) {
    case PAD_2_WARM_PROGRAM:
      return PAD_2_WARM_PROFILE;
    case PAD_3_POLYSYNTH_PROGRAM:
      return PAD_3_POLYSYNTH_PROFILE;
    case PAD_4_CHOIR_PROGRAM:
      return PAD_4_CHOIR_PROFILE;
    case PAD_5_BOWED_PROGRAM:
      return PAD_5_BOWED_PROFILE;
    case PAD_6_METALLIC_PROGRAM:
      return PAD_6_METALLIC_PROFILE;
    case PAD_7_HALO_PROGRAM:
      return PAD_7_HALO_PROFILE;
    case PAD_8_SWEEP_PROGRAM:
      return PAD_8_SWEEP_PROFILE;
    default:
      return PAD_1_NEW_AGE_PROFILE;
  }
}

function makePadHandler(program: number, name: string): InstrumentFamilyVoiceHandler {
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

export const pad1NewAgeVoice = makePadHandler(PAD_1_NEW_AGE_PROGRAM, PAD_1_NEW_AGE_PROFILE.name);
export const pad2WarmVoice = makePadHandler(PAD_2_WARM_PROGRAM, PAD_2_WARM_PROFILE.name);
export const pad3PolysynthVoice = makePadHandler(PAD_3_POLYSYNTH_PROGRAM, PAD_3_POLYSYNTH_PROFILE.name);
export const pad4ChoirVoice = makePadHandler(PAD_4_CHOIR_PROGRAM, PAD_4_CHOIR_PROFILE.name);
export const pad5BowedVoice = makePadHandler(PAD_5_BOWED_PROGRAM, PAD_5_BOWED_PROFILE.name);
export const pad6MetallicVoice = makePadHandler(PAD_6_METALLIC_PROGRAM, PAD_6_METALLIC_PROFILE.name);
export const pad7HaloVoice = makePadHandler(PAD_7_HALO_PROGRAM, PAD_7_HALO_PROFILE.name);
export const pad8SweepVoice = makePadHandler(PAD_8_SWEEP_PROGRAM, PAD_8_SWEEP_PROFILE.name);

/** Every handler in this module, in program order -- convenient for a
 * caller that wants to splice all eight into `INSTRUMENT_FAMILY_VOICES`
 * (`instrument-family-voices.ts`) at once; that file itself is not
 * touched here. */
export const SYNTH_PAD_FAMILY_VOICES: readonly InstrumentFamilyVoiceHandler[] = [
  pad1NewAgeVoice,
  pad2WarmVoice,
  pad3PolysynthVoice,
  pad4ChoirVoice,
  pad5BowedVoice,
  pad6MetallicVoice,
  pad7HaloVoice,
  pad8SweepVoice,
];
