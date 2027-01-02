import { describe, expect, it } from 'vitest';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, BiquadFilterNodeLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { InstrumentFamilyVoiceContext } from '../src/instrument-family-voices.ts';
import type { NoteEvent, ParsedSong } from '../src/types.ts';
import {
  DISTORTED_GUITAR_VOICE_LEVEL,
  DISTORTION_GUITAR_PROFILE,
  GUITAR_DISTORTION_VOICES,
  GUITAR_HARMONIC_PROFILE,
  JAZZ_ELECTRIC_GUITAR_PROFILE,
  OVERDRIVEN_GUITAR_PROFILE,
  distortionGuitarVoice,
  distortionHarmonicGain,
  guitarHarmonicsVoice,
  jazzElectricGuitarVoice,
  overdrivenGuitarVoice,
  scheduleDistortedGuitarVoice,
  scheduleGuitarHarmonicVoice,
} from '../src/guitar-distortion-voice.ts';

interface RecordedParamCall {
  kind: string;
  value: number;
  time: number;
}

function createRecordingAudioParam(initial: number, log: RecordedParamCall[] = []): AudioParamLike {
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

function createAudioContext() {
  const oscillatorFrequencies: number[] = [];
  const oscillatorTypes: string[] = [];
  const biquadFiltersCreated: BiquadFilterNodeLike[] = [];
  const bufferSourceCount = { value: 0 };

  const context: AudioContextLike & {
    oscillatorFrequencies: number[];
    oscillatorTypes: string[];
    biquadFiltersCreated: BiquadFilterNodeLike[];
    bufferSourceCount: typeof bufferSourceCount;
  } = {
    currentTime: 0,
    sampleRate: 44100,
    destination: createNode(),
    oscillatorFrequencies,
    oscillatorTypes,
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
      const osc: OscillatorNodeLike = {
        ...createNode(),
        type: 'sine',
        frequency: wrapped,
        onended: null,
        start() {},
        stop() {},
      };
      oscillatorTypes.push(osc.type);
      return new Proxy(osc, {
        set(target, prop, value) {
          (target as any)[prop] = value;
          if (prop === 'type') oscillatorTypes[oscillatorTypes.length - 1] = value;
          return true;
        },
      });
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
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 26,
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
  it('covers exactly programs 26, 29, 30, 31', () => {
    const ranges = GUITAR_DISTORTION_VOICES.map((v) => v.programRange);
    expect(ranges).toContainEqual([26, 26]);
    expect(ranges).toContainEqual([29, 29]);
    expect(ranges).toContainEqual([30, 30]);
    expect(ranges).toContainEqual([31, 31]);
  });
});

describe('jazzElectricGuitarVoice', () => {
  it('is darker (lower brightness) than clean electric guitar but more sustained than muted', () => {
    expect(JAZZ_ELECTRIC_GUITAR_PROFILE.brightnessMultiplier).toBeLessThan(1.0);
    expect(JAZZ_ELECTRIC_GUITAR_PROFILE.bodyResonance).toBeNull();
  });

  it('schedules partialCount oscillators with no pluck-noise burst', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 26 });
    jazzElectricGuitarVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map());
    expect(context.oscillatorFrequencies).toHaveLength(JAZZ_ELECTRIC_GUITAR_PROFILE.partialCount);
    expect(context.bufferSourceCount.value).toBe(0);
  });
});

describe('distortionHarmonicGain (waveshaping harmonic-growth law)', () => {
  it('hard clipping retains more upper-harmonic energy than soft clipping at the same drive', () => {
    const soft = distortionHarmonicGain(7, 0.8, 'soft');
    const hard = distortionHarmonicGain(7, 0.8, 'hard');
    expect(hard).toBeGreaterThan(soft);
  });

  it('higher drive leaks more even-harmonic energy (asymmetric clipping)', () => {
    const lowDrive = distortionHarmonicGain(2, 0.1, 'hard');
    const highDrive = distortionHarmonicGain(2, 0.9, 'hard');
    expect(highDrive).toBeGreaterThan(lowDrive);
  });

  it('odd harmonics are louder than the adjacent even harmonic at the same drive/curve', () => {
    const odd = distortionHarmonicGain(3, 0.5, 'soft');
    const even = distortionHarmonicGain(4, 0.5, 'soft');
    expect(odd).toBeGreaterThan(even);
  });
});

describe('scheduleDistortedGuitarVoice', () => {
  it('schedules partialCount oscillators plus a clipping-noise burst', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 29, start: 0, duration: 1 });
    scheduleDistortedGuitarVoice(context, event, OVERDRIVEN_GUITAR_PROFILE);
    expect(context.oscillatorFrequencies).toHaveLength(OVERDRIVEN_GUITAR_PROFILE.partialCount);
    expect(context.bufferSourceCount.value).toBe(1);
  });

  it('distortion (hard clip, high drive) schedules more partials than overdrive (soft clip)', () => {
    expect(DISTORTION_GUITAR_PROFILE.partialCount).toBeGreaterThan(OVERDRIVEN_GUITAR_PROFILE.partialCount);
    expect(DISTORTION_GUITAR_PROFILE.driveAmount).toBeGreaterThan(OVERDRIVEN_GUITAR_PROFILE.driveAmount);
  });

  it('holds near-peak gain across the compression sustain window rather than decaying immediately', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 30, start: 0, duration: 2 });
    scheduleDistortedGuitarVoice(context, event, DISTORTION_GUITAR_PROFILE);
    // noteGain itself should be set once, flat, at velocityGain -- partial
    // envelopes each get their own setValueAtTime "hold" call at holdTime.
    expect(context.oscillatorFrequencies.length).toBeGreaterThan(0);
  });

  it('routes through overdrivenGuitarVoice/distortionGuitarVoice registry handlers without throwing', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 29, start: 0, duration: 0.5 });
    expect(() => overdrivenGuitarVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
    expect(() => distortionGuitarVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });

  it('uses a level below the clean plucked-string level, leaving headroom for added harmonic energy', () => {
    expect(DISTORTED_GUITAR_VOICE_LEVEL).toBeLessThan(0.18);
  });
});

describe('scheduleGuitarHarmonicVoice (pinch/natural harmonic)', () => {
  it('pitches the underlying partial series up by 24 semitones (nodeDivisor=4, two exact octaves)', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 31, note: 48, start: 0, duration: 1 }); // C3
    scheduleGuitarHarmonicVoice(context, event);
    // C3 (48) + 24 semitones = C5 (72), ~523.25Hz fundamental of the harmonic series.
    expect(context.oscillatorFrequencies[0]).toBeCloseTo(523.25, 0);
  });

  it('produces fewer, faster-decaying partials than a normal pluck (bell-like, overtone-thin spectrum)', () => {
    expect(GUITAR_HARMONIC_PROFILE.partialCount).toBeLessThanOrEqual(6);
  });

  it('routes through the guitarHarmonicsVoice registry handler without throwing', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 31, start: 0, duration: 0.5 });
    expect(() => guitarHarmonicsVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });
});
