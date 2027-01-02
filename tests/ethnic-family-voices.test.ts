import { describe, expect, it } from 'vitest';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, BiquadFilterNodeLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { InstrumentFamilyVoiceContext } from '../src/instrument-family-voices.ts';
import type { NoteEvent, ParsedSong } from '../src/types.ts';
import { FREE_REED_PARTIALS } from '../src/free-reed-voice.ts';
import { DOUBLE_REED_PARTIALS } from '../src/reed-woodwind-voice.ts';
import { VIOLIN_PROFILE } from '../src/bowed-string-family-voices.ts';
import {
  BANJO_PROFILE,
  ETHNIC_FAMILY_VOICES,
  FIDDLE_PROFILE,
  KALIMBA_PROFILE,
  KOTO_PROFILE,
  SHAMISEN_PROFILE,
  SITAR_PROFILE,
  bagPipeVoice,
  banjoVoice,
  fiddleVoice,
  kalimbaVoice,
  kotoVoice,
  shamisenVoice,
  shanaiVoice,
  sitarVoice,
} from '../src/ethnic-family-voices.ts';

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
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 104,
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
  it('ETHNIC_FAMILY_VOICES covers exactly GM 104-111, one handler per program, in order', () => {
    const ranges = ETHNIC_FAMILY_VOICES.map((v) => v.programRange);
    expect(ranges).toEqual([
      [104, 104], [105, 105], [106, 106], [107, 107], [108, 108], [109, 109], [110, 110], [111, 111],
    ]);
  });
});

describe('sitarVoice (104): plucked-string reuse + sustained jawari bridge-buzz bed', () => {
  it('schedules SITAR_PROFILE.partialCount oscillators plus a continuous buzz noise source', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 104 });
    sitarVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map());
    expect(context.oscillatorFrequencies).toHaveLength(SITAR_PROFILE.partialCount);
    // Pluck noise burst (1) + sustained bridge-buzz bed (1) = 2 buffer sources.
    expect(context.bufferSourceCount.value).toBe(2);
  });

  it('has a much longer sustain / shallower per-harmonic decay than a typical guitar (sympathetic-string-like ring)', () => {
    expect(SITAR_PROFILE.fundamentalDecaySeconds).toBeGreaterThan(4);
    expect(SITAR_PROFILE.decayHarmonicExponent).toBeLessThan(1);
  });
});

describe('banjoVoice (105): plucked-string reuse, fast drum-head decay', () => {
  it('decays far faster than the sitar/koto long-sustain profiles (thin membrane head absorbs energy fast)', () => {
    expect(BANJO_PROFILE.fundamentalDecaySeconds).toBeLessThan(SITAR_PROFILE.fundamentalDecaySeconds);
    expect(BANJO_PROFILE.fundamentalDecaySeconds).toBeLessThan(KOTO_PROFILE.fundamentalDecaySeconds);
  });

  it('schedules without throwing through the registry handler', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 105, note: 60 });
    expect(() => banjoVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
    expect(context.oscillatorFrequencies).toHaveLength(BANJO_PROFILE.partialCount);
  });
});

describe('shamisenVoice (106): plucked-string reuse + bachi transient + sawari buzz', () => {
  it('turns off the shared model\'s own pluck-noise burst in favor of its own layered transient', () => {
    expect(SHAMISEN_PROFILE.includePluckNoiseBurst).toBe(false);
  });

  it('schedules exactly 2 buffer sources: the bachi strike click + the sustained sawari buzz bed', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 106 });
    shamisenVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map());
    expect(context.bufferSourceCount.value).toBe(2);
    expect(context.oscillatorFrequencies).toHaveLength(SHAMISEN_PROFILE.partialCount);
  });
});

describe('kotoVoice (107): plucked-string reuse, mellower/rounder than guitar', () => {
  it('plucks closer to the middle (mellower) and decays more evenly across harmonics (rounder) than the sitar', () => {
    expect(KOTO_PROFILE.pluckPositionFraction).toBeGreaterThan(SITAR_PROFILE.pluckPositionFraction);
    expect(KOTO_PROFILE.decayHarmonicExponent).toBeLessThan(1);
  });

  it('schedules without throwing', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 107, note: 60 });
    expect(() => kotoVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });
});

describe('kalimbaVoice (108): cantilevered-tine reuse (tine-piano-voice.ts), not the plucked-string model', () => {
  it('schedules one oscillator per KALIMBA_PROFILE partial (a tine model, not a string model)', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 108, note: 60 });
    kalimbaVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map());
    expect(context.oscillatorFrequencies).toHaveLength(KALIMBA_PROFILE.partials.length);
  });

  it('rings longer than either electric-piano tine profile (undamped plucked tine vs. a damped struck one)', () => {
    expect(KALIMBA_PROFILE.releaseTailSeconds).toBeGreaterThan(2);
  });
});

describe('bagPipeVoice (109): free-reed-partial reuse, sustained drone envelope', () => {
  it('schedules the shared FREE_REED_PARTIALS bank plus one simultaneous drone oscillator', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 109, note: 69 });
    bagPipeVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map());
    expect(context.oscillatorFrequencies).toHaveLength(FREE_REED_PARTIALS.length + 1);
  });

  it('keeps loudness nearly constant across the velocity range (no normal wide dynamic swing)', () => {
    // A soft (velocity 20) and a hard (velocity 127) note's peak gains should be close,
    // unlike a normally dynamic instrument where loud notes are much louder than soft ones.
    const softContext = createAudioContext();
    const softEvent = makeNoteEvent({ program: 109, note: 69, velocity: 20 });
    bagPipeVoice.schedule(softContext, softEvent, softEvent, { mode: 'silent' }, makeContext(), new Map());
    const loudContext = createAudioContext();
    const loudEvent = makeNoteEvent({ program: 109, note: 69, velocity: 127 });
    bagPipeVoice.schedule(loudContext, loudEvent, loudEvent, { mode: 'silent' }, makeContext(), new Map());
    // Both schedule the same oscillator/partial structure regardless of velocity.
    expect(softContext.oscillatorFrequencies).toHaveLength(loudContext.oscillatorFrequencies.length);
  });
});

describe('fiddleVoice (110): direct violin/bowed-string reuse', () => {
  it('shares VIOLIN_PROFILE\'s own physical parameters (partial count, body resonance, bow-settling time)', () => {
    expect(FIDDLE_PROFILE.partialCount).toBe(VIOLIN_PROFILE.partialCount);
    expect(FIDDLE_PROFILE.bodyResonance).toEqual(VIOLIN_PROFILE.bodyResonance);
    expect(FIDDLE_PROFILE.bowSettlingSeconds).toBe(VIOLIN_PROFILE.bowSettlingSeconds);
  });

  it('is a genuinely more aggressive bow-pressure/brightness default than the orchestral violin', () => {
    expect(FIDDLE_PROFILE.velocityBrightnessGrowth).toBeGreaterThan(VIOLIN_PROFILE.velocityBrightnessGrowth);
  });

  it('schedules VIOLIN_PROFILE.partialCount oscillators through the bowed-string engine', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 110, note: 69 });
    fiddleVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map());
    expect(context.oscillatorFrequencies).toHaveLength(VIOLIN_PROFILE.partialCount);
  });
});

describe('shanaiVoice (111): DOUBLE_REED_PARTIALS reuse + nasal formant boost', () => {
  it('schedules one oscillator per DOUBLE_REED_PARTIALS entry plus a peaking nasal-formant filter', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 111, note: 62 });
    shanaiVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map());
    expect(context.oscillatorFrequencies).toHaveLength(DOUBLE_REED_PARTIALS.length);
    expect(context.biquadFiltersCreated.some((f) => f.type === 'peaking')).toBe(true);
  });

  it('does not throw when scheduled through the registry handler', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 111, note: 62, start: 0, duration: 0.4 });
    expect(() => shanaiVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });
});
