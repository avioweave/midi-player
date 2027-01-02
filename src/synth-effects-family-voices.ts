/**
 * Thin per-program wiring over `synth-electronic-voice.ts`'s shared
 * synthesis core for the GM Synth Effects family (GM 96-103). See
 * `docs/synth-effects-research.md` for the synthesis-technique
 * citations and `synth-electronic-voice.ts`'s module docs for the
 * shared building blocks every profile below just recombines
 * differently.
 *
 * This family has no real acoustic instrument behind any of its eight
 * programs (`docs/families/synth-effects.md`), but most of them DO have
 * a well-known, named synthesizer sound-design trick worth implementing
 * rather than an arbitrary oscillator -- per program:
 *
 *   - 96 FX 1 (rain): a filtered noise bed (`noiseBurstAttack`) plus
 *     several randomly-timed short pitched "droplet" blips
 *     (`synth-electronic-voice.ts`'s `droplets`) scattered across the
 *     note.
 *   - 97 FX 2 (soundtrack): a sustained, detuned-unison sawtooth drone --
 *     deliberately built on the SAME pad-style slow-attack engine as the
 *     Synth Pad family (the task's own framing: "similar to Pad
 *     textures"), just its own profile/parameters, not a new technique.
 *   - 98 FX 3 (crystal): the shared FM-sideband spectrum (`fmSidebands`,
 *     same real technique as Pad 6 "metallic"), with a brief, fast-decay
 *     pluck-style envelope instead of a pad's sustained one -- bright,
 *     bell-like, and short.
 *   - 99 FX 4 (atmosphere): a very slow, dark, heavily lowpass-filtered
 *     pad -- the same slow-attack/long-release engine as Pad 7 "halo",
 *     darker (lower filter cutoff) and slower (longer attack) still.
 *   - 100 FX 5 (brightness): a lowpass filter cutoff swept UPWARD across
 *     the note (same `filter.endHz` sweep device as Pad 8 "sweep"), so
 *     the tone gets brighter as it sustains.
 *   - 101 FX 6 (goblins): the shared exact sine ring-modulation sum/
 *     difference spectrum (`ringModulatorHz`) plus two vowel-formant
 *     bands and a slow filter wobble, for a genuinely "voice-like but
 *     weird" character -- ring modulation is a real, well-documented
 *     synthesis technique, not an arbitrary effect.
 *   - 102 FX 7 (echoes): a short plucked tone through discrete decaying
 *     echo taps (`echo`) -- an actually-implemented delay/feedback
 *     repeat, not just a name (see `synth-electronic-voice.ts`'s module
 *     docs for why discrete taps rather than a real `DelayNode`).
 *   - 103 FX 8 (sci-fi): a continuous rising-then-falling pitch sweep
 *     (`pitchSweep`) -- the classic analog "laser/sci-fi" synth trick.
 */
import type { InstrumentFamilyVoiceHandler } from './instrument-family-voices.ts';
import { scheduleSynthElectronicVoice, type SynthElectronicProfile } from './synth-electronic-voice.ts';

/** GM program numbers (0-indexed) this module dispatches on. */
const FX_1_RAIN_PROGRAM = 96;
const FX_2_SOUNDTRACK_PROGRAM = 97;
const FX_3_CRYSTAL_PROGRAM = 98;
const FX_4_ATMOSPHERE_PROGRAM = 99;
const FX_5_BRIGHTNESS_PROGRAM = 100;
const FX_6_GOBLINS_PROGRAM = 101;
const FX_7_ECHOES_PROGRAM = 102;
const FX_8_SCI_FI_PROGRAM = 103;

export const FX_1_RAIN_PROFILE: SynthElectronicProfile = {
  name: 'fx-1-rain',
  waveform: 'sine',
  unisonDetuneCents: [0],
  noiseBurstAttack: { cutoffHz: 2600, gainFraction: 1.0, durationSeconds: 1.2 },
  droplets: { count: 6, gainFraction: 0.5, waveform: 'sine' },
  attackSeconds: 0.01,
  decaySeconds: 0.1,
  sustainLevel: 0.25,
  releaseSeconds: 0.2,
};

export const FX_2_SOUNDTRACK_PROFILE: SynthElectronicProfile = {
  name: 'fx-2-soundtrack',
  waveform: 'sawtooth',
  unisonDetuneCents: [-10, 0, 10],
  filter: { type: 'lowpass', startHz: 2000, q: 0.7 },
  attackSeconds: 0.6,
  decaySeconds: 0.3,
  sustainLevel: 0.8,
  releaseSeconds: 1.0,
};

export const FX_3_CRYSTAL_PROFILE: SynthElectronicProfile = {
  name: 'fx-3-crystal',
  waveform: 'sine',
  unisonDetuneCents: [0],
  fmSidebands: { modulatorRatio: 1.41, modulationIndex: 3.5, sidebandCount: 5 },
  attackSeconds: 0.005,
  decaySeconds: 0.2,
  sustainLevel: 0.15,
  releaseSeconds: 0.4,
};

export const FX_4_ATMOSPHERE_PROFILE: SynthElectronicProfile = {
  name: 'fx-4-atmosphere',
  waveform: 'triangle',
  unisonDetuneCents: [0],
  filter: { type: 'lowpass', startHz: 280, q: 0.7 },
  attackSeconds: 1.2,
  decaySeconds: 0.5,
  sustainLevel: 0.65,
  releaseSeconds: 1.8,
};

export const FX_5_BRIGHTNESS_PROFILE: SynthElectronicProfile = {
  name: 'fx-5-brightness',
  waveform: 'sawtooth',
  unisonDetuneCents: [-6, 6],
  filter: { type: 'lowpass', startHz: 400, endHz: 6000, q: 0.8 },
  attackSeconds: 0.5,
  decaySeconds: 0.3,
  sustainLevel: 0.8,
  releaseSeconds: 1.0,
};

export const FX_6_GOBLINS_PROFILE: SynthElectronicProfile = {
  name: 'fx-6-goblins',
  waveform: 'sine',
  unisonDetuneCents: [0],
  ringModulatorHz: 45,
  formants: [
    { frequencyHz: 750, q: 4, gainDb: 5 },
    { frequencyHz: 1300, q: 4, gainDb: 4 },
  ],
  filter: { type: 'lowpass', startHz: 1000, endHz: 2200, q: 1, wobbleCycles: 2 },
  attackSeconds: 0.05,
  decaySeconds: 0.2,
  sustainLevel: 0.7,
  releaseSeconds: 0.3,
};

export const FX_7_ECHOES_PROFILE: SynthElectronicProfile = {
  name: 'fx-7-echoes',
  waveform: 'square',
  unisonDetuneCents: [0],
  echo: { delaySeconds: 0.22, feedback: 0.5, tapCount: 4 },
  attackSeconds: 0.005,
  decaySeconds: 0.1,
  sustainLevel: 0.1,
  releaseSeconds: 0.15,
};

export const FX_8_SCI_FI_PROFILE: SynthElectronicProfile = {
  name: 'fx-8-sci-fi',
  waveform: 'sawtooth',
  unisonDetuneCents: [0],
  pitchSweep: { startRatio: 0.5, endRatio: 2.5, thenBackDown: true },
  attackSeconds: 0.02,
  decaySeconds: 0.1,
  sustainLevel: 0.8,
  releaseSeconds: 0.2,
};

function profileForProgram(program: number): SynthElectronicProfile {
  switch (program) {
    case FX_2_SOUNDTRACK_PROGRAM:
      return FX_2_SOUNDTRACK_PROFILE;
    case FX_3_CRYSTAL_PROGRAM:
      return FX_3_CRYSTAL_PROFILE;
    case FX_4_ATMOSPHERE_PROGRAM:
      return FX_4_ATMOSPHERE_PROFILE;
    case FX_5_BRIGHTNESS_PROGRAM:
      return FX_5_BRIGHTNESS_PROFILE;
    case FX_6_GOBLINS_PROGRAM:
      return FX_6_GOBLINS_PROFILE;
    case FX_7_ECHOES_PROGRAM:
      return FX_7_ECHOES_PROFILE;
    case FX_8_SCI_FI_PROGRAM:
      return FX_8_SCI_FI_PROFILE;
    default:
      return FX_1_RAIN_PROFILE;
  }
}

function makeFxHandler(program: number, name: string): InstrumentFamilyVoiceHandler {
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

export const fx1RainVoice = makeFxHandler(FX_1_RAIN_PROGRAM, FX_1_RAIN_PROFILE.name);
export const fx2SoundtrackVoice = makeFxHandler(FX_2_SOUNDTRACK_PROGRAM, FX_2_SOUNDTRACK_PROFILE.name);
export const fx3CrystalVoice = makeFxHandler(FX_3_CRYSTAL_PROGRAM, FX_3_CRYSTAL_PROFILE.name);
export const fx4AtmosphereVoice = makeFxHandler(FX_4_ATMOSPHERE_PROGRAM, FX_4_ATMOSPHERE_PROFILE.name);
export const fx5BrightnessVoice = makeFxHandler(FX_5_BRIGHTNESS_PROGRAM, FX_5_BRIGHTNESS_PROFILE.name);
export const fx6GoblinsVoice = makeFxHandler(FX_6_GOBLINS_PROGRAM, FX_6_GOBLINS_PROFILE.name);
export const fx7EchoesVoice = makeFxHandler(FX_7_ECHOES_PROGRAM, FX_7_ECHOES_PROFILE.name);
export const fx8SciFiVoice = makeFxHandler(FX_8_SCI_FI_PROGRAM, FX_8_SCI_FI_PROFILE.name);

/** Every handler in this module, in program order -- convenient for a
 * caller that wants to splice all eight into `INSTRUMENT_FAMILY_VOICES`
 * (`instrument-family-voices.ts`) at once; that file itself is not
 * touched here. */
export const SYNTH_EFFECTS_FAMILY_VOICES: readonly InstrumentFamilyVoiceHandler[] = [
  fx1RainVoice,
  fx2SoundtrackVoice,
  fx3CrystalVoice,
  fx4AtmosphereVoice,
  fx5BrightnessVoice,
  fx6GoblinsVoice,
  fx7EchoesVoice,
  fx8SciFiVoice,
];
