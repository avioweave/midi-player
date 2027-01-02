import { describe, expect, it } from 'vitest';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, BiquadFilterNodeLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { InstrumentFamilyVoiceContext } from '../src/instrument-family-voices.ts';
import type { NoteEvent, ParsedSong } from '../src/types.ts';
import {
  BOWED_STRING_FAMILY_VOICES,
  CELLO_PROFILE,
  CONTRABASS_PROFILE,
  PIZZICATO_STRINGS_PROFILE,
  VIOLA_PROFILE,
  VIOLIN_PROFILE,
  bowedStringFamilyVoice,
  pizzicatoStringsVoice,
} from '../src/bowed-string-family-voices.ts';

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
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 40,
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
  it('bowedStringFamilyVoice covers exactly GM 40-43 (violin, viola, cello, contrabass)', () => {
    expect(bowedStringFamilyVoice.programRange).toEqual([40, 43]);
  });

  it('pizzicatoStringsVoice covers exactly GM 45, skipping 44 (Tremolo Strings)', () => {
    expect(pizzicatoStringsVoice.programRange).toEqual([45, 45]);
  });

  it('BOWED_STRING_FAMILY_VOICES exposes both handlers', () => {
    expect(BOWED_STRING_FAMILY_VOICES).toHaveLength(2);
    expect(BOWED_STRING_FAMILY_VOICES).toContain(bowedStringFamilyVoice);
    expect(BOWED_STRING_FAMILY_VOICES).toContain(pizzicatoStringsVoice);
  });
});

describe('bowedStringFamilyVoice.schedule: per-instrument profile resolution', () => {
  it('program 40 (violin) uses the brightest profile (lowest rolloff exponent) of the four', () => {
    expect(VIOLIN_PROFILE.harmonicRolloffExponent).toBeLessThan(VIOLA_PROFILE.harmonicRolloffExponent);
    expect(VIOLA_PROFILE.harmonicRolloffExponent).toBeLessThan(CELLO_PROFILE.harmonicRolloffExponent);
    expect(CELLO_PROFILE.harmonicRolloffExponent).toBeLessThan(CONTRABASS_PROFILE.harmonicRolloffExponent);
  });

  it('body-resonance frequency decreases violin > viola > cello > contrabass', () => {
    expect(VIOLIN_PROFILE.bodyResonance.frequencyHz).toBeGreaterThan(VIOLA_PROFILE.bodyResonance.frequencyHz);
    expect(VIOLA_PROFILE.bodyResonance.frequencyHz).toBeGreaterThan(CELLO_PROFILE.bodyResonance.frequencyHz);
    expect(CELLO_PROFILE.bodyResonance.frequencyHz).toBeGreaterThan(CONTRABASS_PROFILE.bodyResonance.frequencyHz);
  });

  it('schedules a violin note (program 40) with the violin\'s own partial count and body-resonance filter', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 40, note: 69 });
    bowedStringFamilyVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map());

    expect(context.oscillatorFrequencies).toHaveLength(VIOLIN_PROFILE.partialCount);
    expect(context.biquadFiltersCreated.some((f) => f.frequency.value === VIOLIN_PROFILE.bodyResonance.frequencyHz)).toBe(true);
  });

  it('schedules a contrabass note (program 43) with the contrabass\'s own body-resonance frequency', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 43, note: 36 });
    bowedStringFamilyVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map());

    expect(context.biquadFiltersCreated.some((f) => f.frequency.value === CONTRABASS_PROFILE.bodyResonance.frequencyHz)).toBe(true);
  });
});

describe('pizzicatoStringsVoice.schedule: reuses the plucked-string model, not the bowed model', () => {
  it('schedules partialCount oscillators per PIZZICATO_STRINGS_PROFILE', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 45, note: 60 });
    pizzicatoStringsVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map());
    expect(context.oscillatorFrequencies).toHaveLength(PIZZICATO_STRINGS_PROFILE.partialCount);
  });

  it('decays much faster than a bowed note would hold (pizzicato does not sustain)', () => {
    // Pizzicato's fundamentalDecaySeconds should be short -- nowhere near
    // a bowed note's ability to sustain indefinitely while the bow is
    // drawn (the bowed model has no comparable "fundamentalDecaySeconds"
    // field at all, since it doesn't naturally decay while held).
    expect(PIZZICATO_STRINGS_PROFILE.fundamentalDecaySeconds).toBeLessThan(1);
  });
});
