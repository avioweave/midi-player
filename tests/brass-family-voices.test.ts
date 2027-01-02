import { describe, expect, it } from 'vitest';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, BiquadFilterNodeLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { InstrumentFamilyVoiceContext } from '../src/instrument-family-voices.ts';
import type { NoteEvent, ParsedSong } from '../src/types.ts';
import {
  BRASS_FAMILY_VOICES,
  BRASS_SECTION_PROFILE,
  FRENCH_HORN_PROFILE,
  MUTED_TRUMPET_PROFILE,
  TROMBONE_PROFILE,
  TRUMPET_PROFILE,
  TUBA_PROFILE,
  brassFamilyVoice,
} from '../src/brass-family-voices.ts';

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
  const biquadFiltersCreated: BiquadFilterNodeLike[] = [];

  const context: AudioContextLike & { oscillatorFrequencies: number[]; biquadFiltersCreated: BiquadFilterNodeLike[] } = {
    currentTime: 0,
    sampleRate: 44100,
    destination: createNode(),
    oscillatorFrequencies,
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
      return { ...createNode(), type: 'sine', frequency: wrapped, onended: null, start() {}, stop() {} };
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
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 56,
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
    format: 1,
    trackCount: 1,
    division: 480,
    duration: 1,
    events: [],
    infoEvents: [],
    trackSummaries: [],
    textMetadata: { copyright: [], text: [], instrument: [] },
    tempoMap: [],
  };
}

function makeContext(): InstrumentFamilyVoiceContext {
  return { song: makeEmptySong(), trackSoundMap: {}, profile: 'gm', startAt: 0 };
}

describe('GM program range coverage', () => {
  it('brassFamilyVoice covers exactly GM 56-61, skipping 62-63 (Synth Brass 1/2)', () => {
    expect(brassFamilyVoice.programRange).toEqual([56, 61]);
  });

  it('BRASS_FAMILY_VOICES exposes the one handler', () => {
    expect(BRASS_FAMILY_VOICES).toHaveLength(1);
    expect(BRASS_FAMILY_VOICES).toContain(brassFamilyVoice);
  });
});

describe('brassFamilyVoice.schedule: per-instrument profile resolution', () => {
  it('trumpet (56) brightens with velocity much more steeply than tuba (58) -- cylindrical vs. conical bore', () => {
    expect(TRUMPET_PROFILE.dynamicBrightnessGrowth).toBeGreaterThan(TUBA_PROFILE.dynamicBrightnessGrowth);
  });

  it('French horn (60) has the darkest or near-darkest baseline and gentle brightening, matching its mellow/veiled reputation', () => {
    expect(FRENCH_HORN_PROFILE.harmonicRolloffExponent).toBeGreaterThan(TRUMPET_PROFILE.harmonicRolloffExponent);
    expect(FRENCH_HORN_PROFILE.dynamicBrightnessGrowth).toBeLessThan(TRUMPET_PROFILE.dynamicBrightnessGrowth);
  });

  it('muted trumpet (59) is the trumpet profile plus a comb filter, trumpet itself has none', () => {
    expect(TRUMPET_PROFILE.muteComb).toBeNull();
    expect(MUTED_TRUMPET_PROFILE.muteComb).not.toBeNull();
    expect(MUTED_TRUMPET_PROFILE.muteComb!.length).toBeGreaterThan(0);
    expect(MUTED_TRUMPET_PROFILE.harmonicRolloffExponent).toBe(TRUMPET_PROFILE.harmonicRolloffExponent);
  });

  it('brass section (61) uses a 2-voice unison detune for section thickness; solo instruments do not', () => {
    expect(BRASS_SECTION_PROFILE.unisonDetuneRatios.length).toBe(2);
    expect(TRUMPET_PROFILE.unisonDetuneRatios.length).toBe(1);
    expect(TROMBONE_PROFILE.unisonDetuneRatios.length).toBe(1);
  });

  it('schedules a trumpet note (program 56) with the trumpet\'s own partial count', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 56, note: 69 });
    brassFamilyVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map());
    expect(context.oscillatorFrequencies).toHaveLength(TRUMPET_PROFILE.partialCount);
  });

  it('schedules a muted-trumpet note (program 59) with extra comb-filter biquads beyond the oscillator bank', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 59, note: 69 });
    brassFamilyVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map());
    // mute-comb notches + 1 lip-buzz noise filter.
    expect(context.biquadFiltersCreated.length).toBe(MUTED_TRUMPET_PROFILE.muteComb!.length + 1);
  });

  it('schedules a brass-section note (program 61) with double the oscillator count (unison)', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 61, note: 60 });
    brassFamilyVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map());
    expect(context.oscillatorFrequencies).toHaveLength(BRASS_SECTION_PROFILE.partialCount * 2);
  });
});
