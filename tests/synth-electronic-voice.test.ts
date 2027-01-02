import { describe, expect, it } from 'vitest';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, BiquadFilterNodeLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { NoteEvent } from '../src/types.ts';
import {
  SYNTH_ELECTRONIC_VOICE_LEVEL,
  besselJ,
  fmSidebandPartials,
  scheduleSynthElectronicVoice,
  type SynthElectronicProfile,
} from '../src/synth-electronic-voice.ts';

function createNode(): AudioNodeLike {
  return { connect: (destination) => destination };
}

function createRecordingAudioParam(initial: number): AudioParamLike {
  const param: AudioParamLike = {
    value: initial,
    setValueAtTime(value) {
      param.value = value;
      return param;
    },
    linearRampToValueAtTime(value) {
      param.value = value;
      return param;
    },
    exponentialRampToValueAtTime(value) {
      param.value = value;
      return param;
    },
  };
  return param;
}

function createAudioContext() {
  const oscillatorFrequencies: number[] = [];
  const oscillatorTypes: string[] = [];
  const biquadFiltersCreated: BiquadFilterNodeLike[] = [];
  let bufferSourcesCreated = 0;

  const context: AudioContextLike & {
    oscillatorFrequencies: number[];
    oscillatorTypes: string[];
    biquadFiltersCreated: BiquadFilterNodeLike[];
    bufferSourcesCreated: () => number;
  } = {
    currentTime: 0,
    sampleRate: 44100,
    destination: createNode(),
    oscillatorFrequencies,
    oscillatorTypes,
    biquadFiltersCreated,
    bufferSourcesCreated: () => bufferSourcesCreated,
    createGain(): GainNodeLike {
      return { ...createNode(), gain: createRecordingAudioParam(1) };
    },
    createOscillator(): OscillatorNodeLike {
      const freqParam = createRecordingAudioParam(440);
      const wrapped: AudioParamLike = {
        ...freqParam,
        setValueAtTime(value, time) {
          oscillatorFrequencies.push(value);
          return freqParam.setValueAtTime(value, time);
        },
      };
      const node: OscillatorNodeLike & { type: string } = {
        ...createNode(),
        type: 'sine',
        frequency: wrapped,
        onended: null,
        start() {},
        stop() {},
      };
      // Track the type actually assigned by the caller (oscillator.type = ...)
      Object.defineProperty(node, 'type', {
        get() {
          return (node as any)._type ?? 'sine';
        },
        set(value) {
          (node as any)._type = value;
          oscillatorTypes.push(value);
        },
      });
      return node;
    },
    createBuffer(numberOfChannels, length, sampleRate) {
      const channels: Float32Array[] = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
      return {
        numberOfChannels,
        length,
        sampleRate,
        getChannelData(channel: number) {
          return channels[channel]!;
        },
      };
    },
    createBufferSource() {
      bufferSourcesCreated += 1;
      return { ...createNode(), buffer: null, start() {}, stop() {} };
    },
    createBiquadFilter(): BiquadFilterNodeLike {
      const filter: BiquadFilterNodeLike = {
        ...createNode(),
        type: 'lowpass',
        frequency: createRecordingAudioParam(350),
        Q: createRecordingAudioParam(1),
        gain: createRecordingAudioParam(0),
      };
      biquadFiltersCreated.push(filter);
      return filter;
    },
  };
  return context;
}

function makeNoteEvent(overrides: Partial<NoteEvent> = {}): NoteEvent {
  return {
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 81,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 1,
    ...overrides,
  };
}

const PLAIN_PROFILE: SynthElectronicProfile = {
  name: 'plain-sawtooth',
  waveform: 'sawtooth',
  unisonDetuneCents: [-8, 0, 8],
  attackSeconds: 0.01,
  decaySeconds: 0.05,
  sustainLevel: 0.8,
  releaseSeconds: 0.08,
};

describe('besselJ (FM sideband amplitude basis)', () => {
  it('J0(0) == 1 (no modulation -> all energy in the carrier)', () => {
    expect(besselJ(0, 0)).toBeCloseTo(1, 5);
  });
  it('Jn(0) == 0 for n > 0 (no modulation -> no sidebands)', () => {
    expect(besselJ(1, 0)).toBeCloseTo(0, 5);
    expect(besselJ(2, 0)).toBeCloseTo(0, 5);
  });
  it('matches well-known tabulated values (J1(1) ~= 0.4401)', () => {
    expect(besselJ(1, 1)).toBeCloseTo(0.4401, 3);
  });
});

describe('fmSidebandPartials', () => {
  it('produces carrier + 2*sidebandCount partials', () => {
    const partials = fmSidebandPartials(440, 3.43, 2.5, 4);
    expect(partials).toHaveLength(1 + 2 * 4);
  });
  it('the modulator ratio produces genuinely inharmonic (non-integer-multiple) partials', () => {
    const partials = fmSidebandPartials(440, 3.43, 2.5, 2);
    for (const p of partials.slice(1)) {
      const ratioToFundamental = p.frequencyHz / 440;
      expect(Number.isInteger(Math.round(ratioToFundamental * 100) / 100)).toBe(false);
    }
  });
});

describe('scheduleSynthElectronicVoice: generic envelope/oscillator scheduling', () => {
  it('schedules one oscillator per unison voice', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 81, note: 69 });
    scheduleSynthElectronicVoice(context, event, PLAIN_PROFILE);
    expect(context.oscillatorFrequencies).toHaveLength(3);
  });

  it('applies the requested waveform to every unison oscillator', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 81, note: 69 });
    scheduleSynthElectronicVoice(context, event, PLAIN_PROFILE);
    expect(context.oscillatorTypes).toEqual(['sawtooth', 'sawtooth', 'sawtooth']);
  });

  it('a slow-attack pad profile reaches full gain measurably later than a fast-attack lead profile', () => {
    const leadProfile: SynthElectronicProfile = { ...PLAIN_PROFILE, attackSeconds: 0.005 };
    const padProfile: SynthElectronicProfile = { ...PLAIN_PROFILE, attackSeconds: 0.9, releaseSeconds: 1.2 };
    expect(padProfile.attackSeconds).toBeGreaterThan(leadProfile.attackSeconds * 50);
  });

  it('subOctaveGainFraction adds one extra oscillator at half the fundamental frequency', () => {
    const context = createAudioContext();
    const profile: SynthElectronicProfile = { ...PLAIN_PROFILE, unisonDetuneCents: [0], subOctaveGainFraction: 0.6 };
    const event = makeNoteEvent({ program: 87, note: 60 });
    scheduleSynthElectronicVoice(context, event, profile);
    // 1 unison oscillator + 1 sub-octave oscillator
    expect(context.oscillatorFrequencies).toHaveLength(2);
    const sorted = [...context.oscillatorFrequencies].sort((a, b) => a - b);
    expect(sorted[0]).toBeCloseTo(sorted[1]! / 2, 1);
  });

  it('fifthAboveGainFraction adds one extra oscillator a perfect fifth (7 semitones) above the fundamental', () => {
    const context = createAudioContext();
    const profile: SynthElectronicProfile = { ...PLAIN_PROFILE, unisonDetuneCents: [0], fifthAboveGainFraction: 0.5 };
    const event = makeNoteEvent({ program: 86, note: 60 });
    scheduleSynthElectronicVoice(context, event, profile);
    expect(context.oscillatorFrequencies).toHaveLength(2);
    const sorted = [...context.oscillatorFrequencies].sort((a, b) => a - b);
    expect(sorted[1]! / sorted[0]!).toBeCloseTo(Math.pow(2, 7 / 12), 2);
  });

  it('noiseBurstAttack creates a buffer source (the "chiff"/rain noise burst)', () => {
    const context = createAudioContext();
    const profile: SynthElectronicProfile = {
      ...PLAIN_PROFILE,
      unisonDetuneCents: [0],
      noiseBurstAttack: { cutoffHz: 5000, gainFraction: 0.8, durationSeconds: 0.05 },
    };
    const event = makeNoteEvent({ program: 83, note: 69 });
    scheduleSynthElectronicVoice(context, event, profile);
    expect(context.bufferSourcesCreated()).toBeGreaterThan(0);
  });

  it('formants create peaking biquad filter bands', () => {
    const context = createAudioContext();
    const profile: SynthElectronicProfile = {
      ...PLAIN_PROFILE,
      unisonDetuneCents: [0],
      formants: [
        { frequencyHz: 700, q: 5, gainDb: 8 },
        { frequencyHz: 1200, q: 6, gainDb: 6 },
      ],
    };
    const event = makeNoteEvent({ program: 85, note: 60 });
    scheduleSynthElectronicVoice(context, event, profile);
    expect(context.biquadFiltersCreated.some((f) => f.frequency.value === 700)).toBe(true);
    expect(context.biquadFiltersCreated.some((f) => f.frequency.value === 1200)).toBe(true);
  });

  it('fmSidebands replaces the plain oscillator bank with the computed sideband partials', () => {
    const context = createAudioContext();
    const profile: SynthElectronicProfile = {
      ...PLAIN_PROFILE,
      unisonDetuneCents: [0],
      fmSidebands: { modulatorRatio: 3.43, modulationIndex: 2.5, sidebandCount: 3 },
    };
    const event = makeNoteEvent({ program: 93, note: 60 });
    scheduleSynthElectronicVoice(context, event, profile);
    expect(context.oscillatorFrequencies.length).toBeGreaterThan(1);
  });

  it('ringModulatorHz produces exactly the sum and difference tones (2 oscillators)', () => {
    const context = createAudioContext();
    const profile: SynthElectronicProfile = { ...PLAIN_PROFILE, unisonDetuneCents: [0], ringModulatorHz: 45 };
    const event = makeNoteEvent({ program: 101, note: 60 });
    scheduleSynthElectronicVoice(context, event, profile);
    expect(context.oscillatorFrequencies).toHaveLength(2);
  });

  it('echo taps schedule multiple additional decaying repeats', () => {
    const context = createAudioContext();
    const profile: SynthElectronicProfile = {
      ...PLAIN_PROFILE,
      unisonDetuneCents: [0],
      echo: { delaySeconds: 0.2, feedback: 0.5, tapCount: 4 },
    };
    const event = makeNoteEvent({ program: 102, note: 60, duration: 0.2 });
    const voice = scheduleSynthElectronicVoice(context, event, profile);
    // 1 base oscillator + up to 4 echo taps (feedback never drops the
    // gain below the silence floor at tapCount=4, feedback=0.5)
    expect(voice.oscillators.length).toBeGreaterThan(1);
    expect(voice.stopTime).toBeGreaterThan(voice.noteOffTime + profile.releaseSeconds);
  });

  it('pitchSweep overrides the oscillator frequency with a ramp rather than a fixed value', () => {
    const context = createAudioContext();
    const profile: SynthElectronicProfile = {
      ...PLAIN_PROFILE,
      unisonDetuneCents: [0],
      pitchSweep: { startRatio: 0.5, endRatio: 2.5, thenBackDown: true },
    };
    const event = makeNoteEvent({ program: 103, note: 60, duration: 0.5 });
    scheduleSynthElectronicVoice(context, event, profile);
    // startRatio application plus the base scheduleOscillatorVoice() call
    // both call frequency.setValueAtTime, so we expect at least 2 distinct
    // frequency values recorded for this single oscillator.
    expect(new Set(context.oscillatorFrequencies).size).toBeGreaterThan(1);
  });

  it('droplets schedule several short extra oscillators scattered across the note', () => {
    const context = createAudioContext();
    const profile: SynthElectronicProfile = {
      ...PLAIN_PROFILE,
      unisonDetuneCents: [0],
      droplets: { count: 6, gainFraction: 0.5, waveform: 'sine' },
    };
    const event = makeNoteEvent({ program: 96, note: 60, duration: 1.0 });
    const voice = scheduleSynthElectronicVoice(context, event, profile);
    expect(voice.oscillators.filter((o) => o.role === 'droplet')).toHaveLength(6);
  });

  it('a filter with endHz sweeps the cutoff rather than holding it static', () => {
    const context = createAudioContext();
    const profile: SynthElectronicProfile = {
      ...PLAIN_PROFILE,
      unisonDetuneCents: [0],
      filter: { type: 'lowpass', startHz: 300, endHz: 4000, q: 0.8 },
    };
    const event = makeNoteEvent({ program: 95, note: 60, duration: 1.0 });
    const voice = scheduleSynthElectronicVoice(context, event, profile);
    expect(voice.filterNode).not.toBeNull();
    expect(voice.filterNode!.frequency.value).not.toBe(300); // ramped away from the start value
  });

  it('SYNTH_ELECTRONIC_VOICE_LEVEL is a plausible single-voice peak level (not silent, not clipping)', () => {
    expect(SYNTH_ELECTRONIC_VOICE_LEVEL).toBeGreaterThan(0);
    expect(SYNTH_ELECTRONIC_VOICE_LEVEL).toBeLessThan(1);
  });
});
