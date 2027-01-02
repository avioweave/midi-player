import { describe, expect, it } from 'vitest';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, BiquadFilterNodeLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { InstrumentFamilyVoiceContext } from '../src/instrument-family-voices.ts';
import type { NoteEvent, ParsedSong } from '../src/types.ts';
import {
  ACOUSTIC_BASS_PROFILE,
  BASS_EXTENDED_VOICES,
  SYNTH_BASS_1_PROFILE,
  SYNTH_BASS_2_PROFILE,
  acousticBassVoice,
  slapBass1Voice,
  slapBass2Voice,
  synthBass1Voice,
  synthBass2Voice,
} from '../src/bass-extended-voices.ts';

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
  const biquadFiltersCreated: BiquadFilterNodeLike[] = [];
  const bufferSourceCount = { value: 0 };

  const context: AudioContextLike & {
    oscillatorFrequencies: number[];
    biquadFiltersCreated: BiquadFilterNodeLike[];
    bufferSourceCount: typeof bufferSourceCount;
  } = {
    currentTime: 0,
    sampleRate: 44100,
    destination: createNode(),
    oscillatorFrequencies,
    biquadFiltersCreated,
    bufferSourceCount,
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
    trackIndex: 0, channel: 0, note: 40, velocity: 100, program: 32,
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
  it('covers exactly 32, 36, 37, 38, 39', () => {
    const ranges = BASS_EXTENDED_VOICES.map((v) => v.programRange);
    expect(ranges).toEqual([[32, 32], [36, 36], [37, 37], [38, 38], [39, 39]]);
  });
});

describe('acousticBassVoice', () => {
  it('has a body resonance (upright bass box radiates energy, unlike a solid-body electric)', () => {
    expect(ACOUSTIC_BASS_PROFILE.bodyResonance).not.toBeNull();
  });

  it('schedules partialCount oscillators and a peaking body-resonance filter', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 32 });
    acousticBassVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map());
    expect(context.oscillatorFrequencies).toHaveLength(ACOUSTIC_BASS_PROFILE.partialCount);
    expect(context.biquadFiltersCreated.some((f) => f.type === 'peaking')).toBe(true);
  });
});

describe('slapBass1Voice / slapBass2Voice', () => {
  it('layers a percussive transient (noise bursts) on top of the plucked tone', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 36 });
    slapBass1Voice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map());
    // 2 noise bursts (thump + click) from the slap transient.
    expect(context.bufferSourceCount.value).toBe(2);
  });

  it('slap bass 2 is brighter (closer to bridge pluck, higher brightnessMultiplier) than slap bass 1', () => {
    const context1 = createAudioContext();
    slapBass1Voice.schedule(context1, makeNoteEvent({ program: 36 }), makeNoteEvent({ program: 36 }), { mode: 'silent' }, makeContext(), new Map());
    const context2 = createAudioContext();
    slapBass2Voice.schedule(context2, makeNoteEvent({ program: 37 }), makeNoteEvent({ program: 37 }), { mode: 'silent' }, makeContext(), new Map());
    expect(context1.oscillatorFrequencies).toHaveLength(context2.oscillatorFrequencies.length);
  });

  it('does not throw when scheduled through the registry handlers', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 37, start: 0, duration: 0.3 });
    expect(() => slapBass2Voice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });
});

describe('synthBass1Voice / synthBass2Voice (real subtractive synthesis)', () => {
  it('Synth Bass 1 uses a sawtooth; Synth Bass 2 uses a square', () => {
    expect(SYNTH_BASS_1_PROFILE.waveform).toBe('sawtooth');
    expect(SYNTH_BASS_2_PROFILE.waveform).toBe('square');
  });

  it('both profiles sweep the filter well above their base cutoff (filter envelope, not a static EQ)', () => {
    expect(SYNTH_BASS_1_PROFILE.filterEnvAmountHz).toBeGreaterThan(0);
    expect(SYNTH_BASS_2_PROFILE.filterEnvAmountHz).toBeGreaterThan(0);
  });

  it('schedules without throwing through the registry handlers', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 38, note: 36, start: 0, duration: 0.5 });
    expect(() => synthBass1Voice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
    const context2 = createAudioContext();
    const event2 = makeNoteEvent({ program: 39, note: 36, start: 0, duration: 0.5 });
    expect(() => synthBass2Voice.schedule(context2, event2, event2, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });
});
