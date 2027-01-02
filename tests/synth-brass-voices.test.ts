import { describe, expect, it } from 'vitest';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, BiquadFilterNodeLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { InstrumentFamilyVoiceContext } from '../src/instrument-family-voices.ts';
import type { NoteEvent, ParsedSong } from '../src/types.ts';
import {
  SYNTH_BRASS_1_PROFILE,
  SYNTH_BRASS_2_PROFILE,
  SYNTH_BRASS_VOICES,
  synthBrassFamilyVoice,
} from '../src/synth-brass-voices.ts';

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

function createNode(): AudioNodeLike {
  return { connect: (destination) => destination };
}

function createAudioContext() {
  const oscillatorFrequencies: number[] = [];
  const oscillatorTypes: string[] = [];
  const biquadFiltersCreated: BiquadFilterNodeLike[] = [];

  const context: AudioContextLike & {
    oscillatorFrequencies: number[];
    oscillatorTypes: string[];
    biquadFiltersCreated: BiquadFilterNodeLike[];
  } = {
    currentTime: 0,
    sampleRate: 44100,
    destination: createNode(),
    oscillatorFrequencies,
    oscillatorTypes,
    biquadFiltersCreated,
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
      const osc: OscillatorNodeLike = { ...createNode(), type: 'sine', frequency: wrapped, onended: null, start() {}, stop() {} };
      const proxy = new Proxy(osc, {
        set(target, prop, value) {
          if (prop === 'type') oscillatorTypes.push(value as string);
          (target as any)[prop] = value;
          return true;
        },
      });
      return proxy;
    },
    createBuffer(numberOfChannels, length, sampleRate) {
      const channels: Float32Array[] = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
      return { numberOfChannels, length, sampleRate, getChannelData: (c: number) => channels[c]! };
    },
    createBufferSource() {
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
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 62,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 1,
    ...overrides,
  };
}

function makeEmptySong(): ParsedSong {
  return {
    format: 1, trackCount: 1, division: 480, duration: 1, events: [], infoEvents: [],
    trackSummaries: [], textMetadata: { copyright: [], text: [], instrument: [] }, tempoMap: [],
  };
}

function makeContext(): InstrumentFamilyVoiceContext {
  return { song: makeEmptySong(), trackSoundMap: {}, profile: 'gm', startAt: 0 };
}

describe('GM program range coverage', () => {
  it('synthBrassFamilyVoice covers exactly GM 62-63 -- the gap brassFamilyVoice deliberately leaves', () => {
    expect(synthBrassFamilyVoice.programRange).toEqual([62, 63]);
  });

  it('SYNTH_BRASS_VOICES exposes the one handler', () => {
    expect(SYNTH_BRASS_VOICES).toHaveLength(1);
    expect(SYNTH_BRASS_VOICES).toContain(synthBrassFamilyVoice);
  });
});

describe('Synth Brass profiles: real electronic subtractive synthesis, not an acoustic model', () => {
  it('both patches use a sawtooth VCO through a resonant lowpass VCF (the real subtractive-synth technique)', () => {
    expect(SYNTH_BRASS_1_PROFILE.waveform).toBe('sawtooth');
    expect(SYNTH_BRASS_2_PROFILE.waveform).toBe('sawtooth');
    expect(SYNTH_BRASS_1_PROFILE.resonanceQ).toBeGreaterThan(0);
    expect(SYNTH_BRASS_2_PROFILE.resonanceQ).toBeGreaterThan(0);
  });

  it('has a moderate (brass-swell-like) filter/amp attack, not a near-instant pluck attack like synth bass', () => {
    // Synth Bass 1/2 use attacks in the 2-4ms range (bass-extended-research.md);
    // synth brass should be an order of magnitude slower, modeling a breath-driven swell.
    expect(SYNTH_BRASS_1_PROFILE.ampAttackSeconds).toBeGreaterThan(0.02);
    expect(SYNTH_BRASS_2_PROFILE.ampAttackSeconds).toBeGreaterThan(0.02);
  });

  it('sustains at a high level once attacked (a held/blown chord shape, not a fast pluck decay)', () => {
    expect(SYNTH_BRASS_1_PROFILE.ampSustainLevel).toBeGreaterThan(0.8);
    expect(SYNTH_BRASS_2_PROFILE.ampSustainLevel).toBeGreaterThan(0.8);
  });

  it('Synth Brass 2 stacks a second detuned oscillator for section-like thickness; Synth Brass 1 does not', () => {
    expect(SYNTH_BRASS_1_PROFILE.secondOscillatorDetuneCents).toBe(0);
    expect(SYNTH_BRASS_2_PROFILE.secondOscillatorDetuneCents).not.toBe(0);
  });
});

describe('synthBrassFamilyVoice.schedule', () => {
  it('schedules Synth Brass 1 (program 62) with one oscillator', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 62, note: 60 });
    synthBrassFamilyVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map());
    expect(context.oscillatorFrequencies).toHaveLength(1);
    expect(context.oscillatorTypes.every((t) => t === 'sawtooth')).toBe(true);
  });

  it('schedules Synth Brass 2 (program 63) with two oscillators (the detuned pair)', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 63, note: 60 });
    synthBrassFamilyVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map());
    expect(context.oscillatorFrequencies).toHaveLength(2);
  });

  it('creates exactly one resonant lowpass filter (the VCF) regardless of oscillator count', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 62, note: 60 });
    synthBrassFamilyVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map());
    expect(context.biquadFiltersCreated).toHaveLength(1);
    expect(context.biquadFiltersCreated[0]!.type).toBe('lowpass');
  });

  it('does not throw when scheduled through the registry handler for either program', () => {
    const context = createAudioContext();
    const event62 = makeNoteEvent({ program: 62, note: 60, start: 0, duration: 0.4 });
    expect(() => synthBrassFamilyVoice.schedule(context, event62, event62, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
    const context2 = createAudioContext();
    const event63 = makeNoteEvent({ program: 63, note: 60, start: 0, duration: 0.4 });
    expect(() => synthBrassFamilyVoice.schedule(context2, event63, event63, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });
});
