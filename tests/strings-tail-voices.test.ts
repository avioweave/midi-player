import { describe, expect, it } from 'vitest';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, BiquadFilterNodeLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { InstrumentFamilyVoiceContext } from '../src/instrument-family-voices.ts';
import type { NoteEvent, ParsedSong } from '../src/types.ts';
import {
  ORCHESTRAL_HARP_PROFILE,
  STRINGS_TAIL_VOICES,
  TIMPANI_MODE_RATIOS,
  TIMPANI_PROFILE,
  orchestralHarpVoice,
  scheduleTimpaniVoice,
  scheduleTremoloStringsVoice,
  timpaniVoice,
  tremoloStringsVoice,
} from '../src/strings-tail-voices.ts';

function createRecordingAudioParam(initial: number): AudioParamLike {
  const calls: { value: number }[] = [];
  const param: AudioParamLike & { __calls: typeof calls } = {
    value: initial,
    __calls: calls,
    setValueAtTime(value) {
      param.value = value;
      calls.push({ value });
      return param;
    },
    linearRampToValueAtTime(value) {
      param.value = value;
      calls.push({ value });
      return param;
    },
    exponentialRampToValueAtTime(value) {
      param.value = value;
      calls.push({ value });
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
  const gainNodesCreated: GainNodeLike[] = [];
  const biquadFiltersCreated: BiquadFilterNodeLike[] = [];
  const bufferSourceCount = { value: 0 };

  const context: AudioContextLike & {
    oscillatorFrequencies: number[];
    gainNodesCreated: GainNodeLike[];
    biquadFiltersCreated: BiquadFilterNodeLike[];
    bufferSourceCount: typeof bufferSourceCount;
  } = {
    currentTime: 0,
    sampleRate: 44100,
    destination: createNode(),
    oscillatorFrequencies,
    gainNodesCreated,
    biquadFiltersCreated,
    bufferSourceCount,
    createGain(): GainNodeLike {
      const gain: GainNodeLike = { ...createNode(), gain: createRecordingAudioParam(1) };
      gainNodesCreated.push(gain);
      return gain;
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
      return { ...createNode(), type: 'sine', frequency: wrapped, onended: null, start() {}, stop() {} };
    },
    createBuffer(numberOfChannels, length, sampleRate) {
      const channels: Float32Array[] = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
      return { numberOfChannels, length, sampleRate, getChannelData: (c: number) => channels[c]! };
    },
    createBufferSource() {
      bufferSourceCount.value += 1;
      return { ...createNode(), buffer: null, start() {}, stop() {} };
    },
    createBiquadFilter(): BiquadFilterNodeLike {
      const filter: BiquadFilterNodeLike = {
        ...createNode(),
        type: 'peaking',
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
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 44,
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
  it('covers exactly 44, 46, 47', () => {
    expect(STRINGS_TAIL_VOICES.map((v) => v.programRange)).toEqual([[44, 44], [46, 46], [47, 47]]);
  });
});

describe('scheduleTremoloStringsVoice', () => {
  it('modulates a wrapping gain node periodically across the held note (not a flat sustain)', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 44, start: 0, duration: 1 });
    scheduleTremoloStringsVoice(context, event);
    // The first gain node created is the tremolo wrapper; it should have
    // several ramp calls across the note, not just one flat value.
    const tremoloGain = context.gainNodesCreated[0]! as GainNodeLike & { gain: AudioParamLike & { __calls: { value: number }[] } };
    expect(tremoloGain.gain.__calls.length).toBeGreaterThan(3);
  });

  it('does not throw via the registry handler', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 44, start: 0, duration: 0.5 });
    expect(() => tremoloStringsVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });
});

describe('orchestralHarpVoice', () => {
  it('has a much longer natural decay than any guitar/bass plucked-string profile', () => {
    expect(ORCHESTRAL_HARP_PROFILE.fundamentalDecaySeconds).toBeGreaterThan(4);
  });

  it('schedules partialCount oscillators through the registry handler', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 46 });
    orchestralHarpVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map());
    expect(context.oscillatorFrequencies).toHaveLength(ORCHESTRAL_HARP_PROFILE.partialCount);
  });
});

describe('scheduleTimpaniVoice (inharmonic struck-membrane model)', () => {
  it('uses the task-specified inharmonic membrane-mode ratios, NOT a harmonic series', () => {
    expect(TIMPANI_MODE_RATIOS).toEqual([1, 1.5, 1.72, 2, 2.4, 2.6]);
  });

  it('schedules one oscillator per membrane mode at fundamentalHz * ratio', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 47, note: 48, start: 0, duration: 0.5 }); // C3, ~130.81Hz
    scheduleTimpaniVoice(context, event, TIMPANI_PROFILE);
    expect(context.oscillatorFrequencies).toHaveLength(TIMPANI_MODE_RATIOS.length);
    expect(context.oscillatorFrequencies[0]).toBeCloseTo(130.81, 0);
    expect(context.oscillatorFrequencies[1]).toBeCloseTo(130.81 * 1.5, 0);
  });

  it('includes a mallet-strike noise transient', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 47, start: 0, duration: 0.5 });
    scheduleTimpaniVoice(context, event, TIMPANI_PROFILE);
    expect(context.bufferSourceCount.value).toBe(1);
  });

  it('does not throw via the registry handler', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 47, start: 0, duration: 0.3 });
    expect(() => timpaniVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });
});
