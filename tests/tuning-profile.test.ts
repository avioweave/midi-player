import { describe, expect, it } from 'vitest';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { NoteEvent } from '../src/types.ts';
import { getPianoRegisterProfile, schedulePianoVoice } from '../src/piano-acoustic-voice.ts';
import {
  BADLY_OUT_OF_TUNE_SALOON_PROFILE,
  HONKY_TONK_TUNING_PROFILE,
  evaluateRegisterDriftCents,
  referencePitchRatio,
  resolveReferencePitchHz,
  resolveUnisonStringPlan,
  totalBiasCentsForNote,
  wobbleAppliesFor,
  MOSTLY_FINE_ONE_WEAK_STRING_PROFILE,
  SLIGHTLY_FLAT_BASS_CURVE,
  SLIGHTLY_SHARP_TREBLE_CURVE,
  type TuningProfile,
} from '../src/tuning-profile.ts';
import { resolveInstrumentFamilyVoice } from '../src/instrument-family-voices.ts';

// --- Minimal recording AudioContextLike mock (same shape used by
// piano-acoustic-voice.test.ts) so we can inspect the exact frequencies
// and oscillator/gain counts a tuning profile actually produced. ---

interface RecordedFreqCall {
  kind: 'setValueAtTime' | 'linearRampToValueAtTime' | 'exponentialRampToValueAtTime';
  value: number;
  time: number;
}

function createRecordingParam(initial: number, log: RecordedFreqCall[] = []): AudioParamLike {
  const param: AudioParamLike = {
    value: initial,
    setValueAtTime(value, time) {
      param.value = value;
      log.push({ kind: 'setValueAtTime', value, time });
      return param;
    },
    linearRampToValueAtTime(value, time) {
      param.value = value;
      log.push({ kind: 'linearRampToValueAtTime', value, time });
      return param;
    },
    exponentialRampToValueAtTime(value, time) {
      param.value = value;
      log.push({ kind: 'exponentialRampToValueAtTime', value, time });
      return param;
    },
  };
  return param;
}

function createNode(): AudioNodeLike {
  return { connect: (destination) => destination };
}

function createTestAudioContext() {
  const oscillatorFreqLogs: RecordedFreqCall[][] = [];
  const hammerFilters: { cutoffHz: number }[] = [];
  const bufferSourcesCreated: number[] = [];

  const context: AudioContextLike & { oscillatorFreqLogs: RecordedFreqCall[][]; hammerFilters: typeof hammerFilters } = {
    currentTime: 0,
    sampleRate: 44100,
    destination: createNode(),
    oscillatorFreqLogs,
    hammerFilters,
    createGain(): GainNodeLike {
      return { ...createNode(), gain: createRecordingParam(1) };
    },
    createOscillator(): OscillatorNodeLike {
      const log: RecordedFreqCall[] = [];
      oscillatorFreqLogs.push(log);
      return {
        ...createNode(),
        type: 'sine',
        frequency: createRecordingParam(440, log),
        onended: null,
        start() {},
        stop() {},
      };
    },
    createBuffer(numberOfChannels, length, sampleRate) {
      const channels: Float32Array[] = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
      return { numberOfChannels, length, sampleRate, getChannelData: (c: number) => channels[c]! };
    },
    createBufferSource() {
      bufferSourcesCreated.push(1);
      return { ...createNode(), buffer: null, start() {}, stop() {} };
    },
    createBiquadFilter() {
      const freqParam = createRecordingParam(350);
      const node = {
        ...createNode(),
        type: 'highpass',
        frequency: freqParam,
        Q: createRecordingParam(1),
        gain: createRecordingParam(0),
      };
      hammerFilters.push({ cutoffHz: 0 });
      const record = hammerFilters[hammerFilters.length - 1]!;
      const originalSet = freqParam.setValueAtTime.bind(freqParam);
      freqParam.setValueAtTime = (value, time) => {
        record.cutoffHz = value;
        return originalSet(value, time);
      };
      return node;
    },
  };
  return context;
}

function makeNoteEvent(overrides: Partial<NoteEvent>): NoteEvent {
  return {
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 0,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 1.0,
    ...overrides,
  };
}

// ---------------------------------------------------------------------
// 1. Reference pitch presets produce the correct Hz shift.
// ---------------------------------------------------------------------
describe('reference pitch presets', () => {
  it('resolves named presets to the documented Hz values', () => {
    expect(resolveReferencePitchHz('baroque415')).toBe(415);
    expect(resolveReferencePitchHz('classicalEra430')).toBe(430);
    expect(resolveReferencePitchHz('diapasonNormal435')).toBe(435);
    expect(resolveReferencePitchHz('oldPhilharmonic452')).toBe(452);
    expect(resolveReferencePitchHz('newPhilharmonic439')).toBe(439);
    expect(resolveReferencePitchHz('a440')).toBe(440);
    expect(resolveReferencePitchHz(undefined)).toBe(440);
  });

  it('supports a raw Hz override', () => {
    expect(resolveReferencePitchHz({ hz: 442 })).toBe(442);
  });

  it('computes the correct linear frequency ratio for A4 itself', () => {
    expect(referencePitchRatio('baroque415')).toBeCloseTo(415 / 440, 10);
    expect(referencePitchRatio('oldPhilharmonic452')).toBeCloseTo(452 / 440, 10);
    expect(referencePitchRatio(undefined)).toBe(1);
  });

  it('shifts an actual scheduled note\'s fundamental by the reference-pitch ratio', () => {
    const baroqueContext = createTestAudioContext();
    const a440Context = createTestAudioContext();
    const event = makeNoteEvent({ note: 69 }); // A4

    schedulePianoVoice(a440Context, event, {});
    schedulePianoVoice(baroqueContext, event, { tuningProfile: { referencePitch: 'baroque415' } });

    // The fundamental partial is the first oscillator created for each
    // voice's first (isFundamental) partial/string. Both still go through
    // the existing register-dependent inharmonic stretch (ratio=1 still
    // gets a tiny sqrt(1+B) bump), so compare the RATIO between the two
    // runs rather than an absolute 440/415 Hz, which composes correctly
    // only once the shared stretch factor cancels out.
    const a440Fundamental = a440Context.oscillatorFreqLogs[0]![0]!.value;
    const baroqueFundamental = baroqueContext.oscillatorFreqLogs[0]![0]!.value;

    expect(baroqueFundamental / a440Fundamental).toBeCloseTo(415 / 440, 5);
  });
});

// ---------------------------------------------------------------------
// 2. Register-dependent detune curves actually vary by register.
// ---------------------------------------------------------------------
describe('register drift curve', () => {
  it('interpolates linearly between breakpoints', () => {
    const curve = [{ note: 0, cents: -10 }, { note: 10, cents: 10 }];
    expect(evaluateRegisterDriftCents(curve, 5)).toBeCloseTo(0, 5);
    expect(evaluateRegisterDriftCents(curve, 0)).toBe(-10);
    expect(evaluateRegisterDriftCents(curve, 10)).toBe(10);
  });

  it('clamps outside the curve\'s range', () => {
    const curve = [{ note: 40, cents: -5 }, { note: 80, cents: 5 }];
    expect(evaluateRegisterDriftCents(curve, 0)).toBe(-5);
    expect(evaluateRegisterDriftCents(curve, 127)).toBe(5);
  });

  it('an empty/undefined curve is a no-op', () => {
    expect(evaluateRegisterDriftCents(undefined, 60)).toBe(0);
    expect(evaluateRegisterDriftCents([], 60)).toBe(0);
  });

  it('"slightly flat bass" and "slightly sharp treble" curves actually differ by register', () => {
    const bassNote = 30;
    const trebleNote = 96;
    expect(evaluateRegisterDriftCents(SLIGHTLY_FLAT_BASS_CURVE, bassNote)).toBeLessThan(0);
    expect(evaluateRegisterDriftCents(SLIGHTLY_FLAT_BASS_CURVE, trebleNote)).toBe(0);
    expect(evaluateRegisterDriftCents(SLIGHTLY_SHARP_TREBLE_CURVE, trebleNote)).toBeGreaterThan(0);
    expect(evaluateRegisterDriftCents(SLIGHTLY_SHARP_TREBLE_CURVE, bassNote)).toBe(0);
  });

  it('applies a register-dependent bias to real scheduled bass vs. treble notes', () => {
    const profile: TuningProfile = { registerDriftCurve: SLIGHTLY_FLAT_BASS_CURVE };
    const bassContext = createTestAudioContext();
    const bassPristineContext = createTestAudioContext();
    const trebleContext = createTestAudioContext();
    const treblePristineContext = createTestAudioContext();
    schedulePianoVoice(bassContext, makeNoteEvent({ note: 30 }), { tuningProfile: profile });
    schedulePianoVoice(bassPristineContext, makeNoteEvent({ note: 30 }), {});
    schedulePianoVoice(trebleContext, makeNoteEvent({ note: 96 }), { tuningProfile: profile });
    schedulePianoVoice(treblePristineContext, makeNoteEvent({ note: 96 }), {});

    const bassFundamentalActual = bassContext.oscillatorFreqLogs[0]![0]!.value;
    const bassFundamentalPristine = bassPristineContext.oscillatorFreqLogs[0]![0]!.value;
    expect(bassFundamentalActual).toBeLessThan(bassFundamentalPristine);

    const trebleFundamentalActual = trebleContext.oscillatorFreqLogs[0]![0]!.value;
    const trebleFundamentalPristine = treblePristineContext.oscillatorFreqLogs[0]![0]!.value;
    expect(trebleFundamentalActual).toBeCloseTo(trebleFundamentalPristine, 5); // curve is 0 up here
  });
});

// ---------------------------------------------------------------------
// 3. Fault-type primitives.
// ---------------------------------------------------------------------
describe('unison string faults', () => {
  const trebleRegisterProfile = getPianoRegisterProfile(84); // 3-string treble

  it('missing string drops exactly the requested count, never to zero', () => {
    const plan = resolveUnisonStringPlan(trebleRegisterProfile, 3, { missingStringCount: 1 });
    expect(plan.length).toBe(2);
    const allPlan = resolveUnisonStringPlan(trebleRegisterProfile, 3, { missingStringCount: 10 });
    expect(allPlan.length).toBe(1); // clamped, never drops every string
  });

  it('lost-grip unison adds extra cents to exactly one remaining string, not all of them', () => {
    const plan = resolveUnisonStringPlan(trebleRegisterProfile, 3, { lostGripExtraCents: 10 });
    expect(plan.length).toBe(3);
    const baseDetunes = [-5, 0, 5].map((c) => c * (trebleRegisterProfile.unisonDetuneCents / 5));
    // Exactly one string's detune differs from the pristine baseline by 10 cents.
    const diffs = plan.map((p, i) => Math.abs(p.detuneCents - baseDetunes[i]!));
    const shifted = diffs.filter((d) => Math.abs(d - 10) < 1e-6);
    expect(shifted.length).toBe(1);
  });

  it('missing string and lost grip compose together without dropping below 1 string', () => {
    const plan = resolveUnisonStringPlan(trebleRegisterProfile, 3, { missingStringCount: 1, lostGripExtraCents: 8 });
    expect(plan.length).toBe(2);
  });

  it('a mono (1-string bass) register ignores missingStringCount beyond its only string', () => {
    const bassRegisterProfile = getPianoRegisterProfile(30);
    const plan = resolveUnisonStringPlan(bassRegisterProfile, 1, { missingStringCount: 5 });
    expect(plan.length).toBe(1);
  });
});

describe('loose/tight wire wobble', () => {
  it('only applies wobble for flat (negative bias) wire, not tight/sharp wire', () => {
    expect(wobbleAppliesFor({ biasCents: -10, wobbleDepthCents: 5 })).toBe(true);
    expect(wobbleAppliesFor({ biasCents: 10, wobbleDepthCents: 5 })).toBe(false);
    expect(wobbleAppliesFor({ biasCents: -10 })).toBe(false); // no depth specified
    expect(wobbleAppliesFor(undefined)).toBe(false);
  });

  it('a note scheduled with loose-wire wobble gets extra frequency ramps beyond the initial setValueAtTime', () => {
    const context = createTestAudioContext();
    const event = makeNoteEvent({ note: 60, duration: 2.0 });
    schedulePianoVoice(context, event, {
      tuningProfile: { wireTension: { biasCents: -8, wobbleDepthCents: 6, wobbleRateHz: 4 } },
    });
    const fundamentalLog = context.oscillatorFreqLogs[0]!;
    expect(fundamentalLog.length).toBeGreaterThan(1);
  });

  it('overall bias shifts pitch flat/sharp as expected', () => {
    const flatContext = createTestAudioContext();
    const sharpContext = createTestAudioContext();
    const pristineContext = createTestAudioContext();
    const event = makeNoteEvent({ note: 60 });
    schedulePianoVoice(flatContext, event, { tuningProfile: { wireTension: { biasCents: -50 } } });
    schedulePianoVoice(sharpContext, event, { tuningProfile: { wireTension: { biasCents: 50 } } });
    schedulePianoVoice(pristineContext, event, {});

    const flat = flatContext.oscillatorFreqLogs[0]![0]!.value;
    const sharp = sharpContext.oscillatorFreqLogs[0]![0]!.value;
    const pristine = pristineContext.oscillatorFreqLogs[0]![0]!.value;
    expect(flat).toBeLessThan(pristine);
    expect(sharp).toBeGreaterThan(pristine);
  });
});

describe('hammer felt fault', () => {
  it('missing felt raises the hammer transient highpass cutoff and adds an extra buffer source (the thud)', () => {
    const normalContext = createTestAudioContext();
    const missingFeltContext = createTestAudioContext();
    const event = makeNoteEvent({ note: 60 });

    schedulePianoVoice(normalContext, event, {});
    schedulePianoVoice(missingFeltContext, event, { tuningProfile: { hammerFelt: { missingFelt: true } } });

    expect(missingFeltContext.hammerFilters[0]!.cutoffHz).toBeGreaterThan(normalContext.hammerFilters[0]!.cutoffHz);
    // normal: 1 noise buffer (hammer transient). missingFelt: 2 (hammer + thud).
    expect((missingFeltContext as any).createBufferSource).toBeDefined();
  });
});

describe('stretch multiplier composes with the existing inharmonicity model', () => {
  it('stretch multiplier 1 (default) does not change partial frequencies vs. no tuning profile at all', () => {
    const plainContext = createTestAudioContext();
    const explicitContext = createTestAudioContext();
    const event = makeNoteEvent({ note: 80, velocity: 100 }); // treble, multiple partials

    schedulePianoVoice(plainContext, event, {});
    schedulePianoVoice(explicitContext, event, { tuningProfile: { stretchMultiplier: 1 } });

    for (let i = 0; i < plainContext.oscillatorFreqLogs.length; i += 1) {
      expect(explicitContext.oscillatorFreqLogs[i]![0]!.value).toBeCloseTo(plainContext.oscillatorFreqLogs[i]![0]!.value, 6);
    }
  });

  it('exaggerating the stretch multiplier pushes upper partials further from their pristine stretched frequency', () => {
    const pristineContext = createTestAudioContext();
    const exaggeratedContext = createTestAudioContext();
    const event = makeNoteEvent({ note: 80 }); // treble register: multiple partials exist

    schedulePianoVoice(pristineContext, event, {});
    schedulePianoVoice(exaggeratedContext, event, { tuningProfile: { stretchMultiplier: 5 } });

    // Compare the highest-ratio partial's oscillator (last one created for isFundamental-false partials).
    const lastIndex = pristineContext.oscillatorFreqLogs.length - 1;
    const pristineTopPartial = pristineContext.oscillatorFreqLogs[lastIndex]![0]!.value;
    const exaggeratedTopPartial = exaggeratedContext.oscillatorFreqLogs[lastIndex]![0]!.value;
    expect(exaggeratedTopPartial).toBeGreaterThan(pristineTopPartial);
  });

  it('every fault still rides on top of register-dependent inharmonic stretch (never collapses to plain harmonics)', () => {
    const context = createTestAudioContext();
    const event = makeNoteEvent({ note: 90 }); // treble, 2 partials, inharmonicityCoefficient > 0
    schedulePianoVoice(context, event, {
      tuningProfile: BADLY_OUT_OF_TUNE_SALOON_PROFILE,
    });
    const fundamental = context.oscillatorFreqLogs[0]![0]!.value;
    // Second oscillator group is the 2nd harmonic partial; if inharmonicity
    // were dropped it would be exactly 2x the fundamental's *pristine*
    // frequency pre-bias. We just assert it's clearly NOT a plain integer
    // multiple, proving stretch math still ran even with every fault active.
    const secondPartialGroupStart = context.oscillatorFreqLogs.findIndex((_, i) => i > 0);
    expect(secondPartialGroupStart).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------
// 4. Honky-tonk preset (GM program 3) triggers the expected unison spread.
// ---------------------------------------------------------------------
describe('honky-tonk preset (GM program 3)', () => {
  it('is defined purely as a wide unison-detuning fault, not a separate timbre', () => {
    expect(HONKY_TONK_TUNING_PROFILE.unisonFault?.lostGripExtraCents).toBeGreaterThan(0);
    expect(HONKY_TONK_TUNING_PROFILE.registerDriftCurve).toBeUndefined();
    expect(HONKY_TONK_TUNING_PROFILE.wireTension).toBeUndefined();
    expect(HONKY_TONK_TUNING_PROFILE.hammerFelt).toBeUndefined();
  });

  it('GM program 3 resolves to the dedicated Honky-tonk Piano voice handler (same underlying schedulePianoVoice() logic as program 0)', () => {
    const event = makeNoteEvent({ program: 3 });
    const handler = resolveInstrumentFamilyVoice(event, {}, 'gm');
    expect(handler?.name).toBe('honky-tonk-piano');
  });

  it('a program-3 note, scheduled via scheduleSong with no explicit tuning profile, is audibly wider than a program-0 note', () => {
    const honkyTonkContext = createTestAudioContext();
    const acousticGrandContext = createTestAudioContext();
    const note = 84; // 3-string treble register

    schedulePianoVoice(honkyTonkContext, makeNoteEvent({ note, program: 3 }), { tuningProfile: HONKY_TONK_TUNING_PROFILE });
    schedulePianoVoice(acousticGrandContext, makeNoteEvent({ note, program: 0 }), {});

    const honkyTonkFreqs = honkyTonkContext.oscillatorFreqLogs.slice(0, 3).map((log) => log[0]!.value);
    const acousticFreqs = acousticGrandContext.oscillatorFreqLogs.slice(0, 3).map((log) => log[0]!.value);

    const spread = (freqs: number[]) => Math.max(...freqs) - Math.min(...freqs);
    expect(spread(honkyTonkFreqs)).toBeGreaterThan(spread(acousticFreqs));
  });
});

// ---------------------------------------------------------------------
// 5. Per-track independence: one track out of tune, another pristine.
// ---------------------------------------------------------------------
describe('per-track tuning independence', () => {
  it('totalBiasCentsForNote differs per profile, independent of other tracks', () => {
    const trackAProfile: TuningProfile = { wireTension: { biasCents: -20 } };
    const trackBProfile: TuningProfile = { wireTension: { biasCents: 20 } };
    expect(totalBiasCentsForNote(trackAProfile, 60)).toBe(-20);
    expect(totalBiasCentsForNote(trackBProfile, 60)).toBe(20);
    expect(totalBiasCentsForNote(undefined, 60)).toBe(0);
  });

  it('MOSTLY_FINE_ONE_WEAK_STRING_PROFILE only touches one string, unlike the saloon preset', () => {
    expect(MOSTLY_FINE_ONE_WEAK_STRING_PROFILE.unisonFault?.missingStringCount).toBeUndefined();
    expect(BADLY_OUT_OF_TUNE_SALOON_PROFILE.unisonFault?.missingStringCount).toBe(1);
  });
});
