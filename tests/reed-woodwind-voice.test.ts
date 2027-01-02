import { describe, expect, it } from 'vitest';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { NoteEvent, PlaybackAssignment } from '../src/types.ts';
import {
  CLARINET_PARTIALS,
  DOUBLE_REED_PARTIALS,
  REED_LOCK_IN_SECONDS,
  REED_WOODWIND_VOICES,
  SAXOPHONE_PARTIALS,
  clarinetVoice,
  createReedBreathNoiseBed,
  oboeVoice,
  reedMechanismForKind,
  reedPartialsForKind,
  scheduleReedWoodwindVoice,
  sopranoSaxVoice,
  velocityToReedGain,
} from '../src/reed-woodwind-voice.ts';
import type { InstrumentFamilyVoiceContext } from '../src/instrument-family-voices.ts';

/** Same recording-mock pattern as tests/free-reed-voice.test.ts. */
interface RecordedParamCall {
  kind: 'setValueAtTime' | 'linearRampToValueAtTime' | 'exponentialRampToValueAtTime';
  value: number;
  time: number;
}

function createRecordingAudioParam(initial: number, log: RecordedParamCall[]): AudioParamLike & { __log: RecordedParamCall[] } {
  const param: AudioParamLike & { __log: RecordedParamCall[] } = {
    value: initial,
    __log: log,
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

function createRecordingAudioContext() {
  const noteGainLogs: RecordedParamCall[][] = [];
  const oscillatorFrequencyLogs: RecordedParamCall[][] = [];
  const oscillatorTypes: string[] = [];
  const oscillatorStarts: number[] = [];
  const oscillatorStops: number[] = [];
  const bufferSourcesCreated: { start: number | null; stop: number | null }[] = [];
  const biquadFiltersCreated: { type: string }[] = [];

  const context: Omit<AudioContextLike, 'currentTime'> & {
    currentTime: number;
    noteGainLogs: RecordedParamCall[][];
    oscillatorFrequencyLogs: RecordedParamCall[][];
    oscillatorTypes: string[];
    oscillatorStarts: number[];
    oscillatorStops: number[];
    bufferSourcesCreated: typeof bufferSourcesCreated;
    biquadFiltersCreated: typeof biquadFiltersCreated;
  } = {
    currentTime: 0,
    sampleRate: 44100,
    destination: createNode(),
    noteGainLogs,
    oscillatorFrequencyLogs,
    oscillatorTypes,
    oscillatorStarts,
    oscillatorStops,
    bufferSourcesCreated,
    biquadFiltersCreated,
    createGain(): GainNodeLike {
      const log: RecordedParamCall[] = [];
      noteGainLogs.push(log);
      return { ...createNode(), gain: createRecordingAudioParam(1, log) };
    },
    createOscillator(): OscillatorNodeLike {
      const log: RecordedParamCall[] = [];
      oscillatorFrequencyLogs.push(log);
      const record = { type: 'sine' };
      oscillatorTypes.push(record.type);
      return {
        ...createNode(),
        get type() {
          return record.type;
        },
        set type(value: string) {
          record.type = value;
          oscillatorTypes[oscillatorTypes.length - 1] = value;
        },
        frequency: createRecordingAudioParam(440, log),
        onended: null,
        start(when = 0) {
          oscillatorStarts.push(when);
        },
        stop(when = 0) {
          oscillatorStops.push(when);
        },
      };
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
      const record = { start: null as number | null, stop: null as number | null };
      bufferSourcesCreated.push(record);
      return {
        ...createNode(),
        buffer: null,
        start(when = 0) {
          record.start = when;
        },
        stop(when = 0) {
          record.stop = when;
        },
      };
    },
    createBiquadFilter() {
      const record = { type: 'lowpass' };
      biquadFiltersCreated.push(record);
      return {
        ...createNode(),
        get type() {
          return record.type;
        },
        set type(value: string) {
          record.type = value;
        },
        frequency: createRecordingAudioParam(1000, []),
        Q: createRecordingAudioParam(1, []),
        gain: createRecordingAudioParam(0, []),
      };
    },
  };
  return context;
}

function makeNoteEvent(overrides: Partial<NoteEvent> = {}): NoteEvent {
  return {
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 71,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 1,
    ...overrides,
  };
}

const SILENT_ASSIGNMENT: PlaybackAssignment = { mode: 'silent' };

function makeContext(): InstrumentFamilyVoiceContext {
  return {
    song: { format: 1, trackCount: 1, division: 480, duration: 5, events: [], infoEvents: [], trackSummaries: [], textMetadata: { copyright: [], text: [], instrument: [] }, tempoMap: [] },
    trackSoundMap: {},
    profile: 'gm',
    startAt: 0,
  };
}

describe('reedMechanismForKind: three genuinely different reed mechanisms', () => {
  it('routes all four saxophones to single-reed-conical', () => {
    expect(reedMechanismForKind('soprano-sax')).toBe('single-reed-conical');
    expect(reedMechanismForKind('alto-sax')).toBe('single-reed-conical');
    expect(reedMechanismForKind('tenor-sax')).toBe('single-reed-conical');
    expect(reedMechanismForKind('baritone-sax')).toBe('single-reed-conical');
  });

  it('routes oboe/english-horn/bassoon to double-reed', () => {
    expect(reedMechanismForKind('oboe')).toBe('double-reed');
    expect(reedMechanismForKind('english-horn')).toBe('double-reed');
    expect(reedMechanismForKind('bassoon')).toBe('double-reed');
  });

  it('routes clarinet to its own single-reed-cylindrical mechanism, distinct from the saxophones', () => {
    expect(reedMechanismForKind('clarinet')).toBe('single-reed-cylindrical');
    expect(reedMechanismForKind('clarinet')).not.toBe(reedMechanismForKind('alto-sax'));
  });
});

describe('CLARINET_PARTIALS: stopped-cylindrical-pipe even-harmonic suppression', () => {
  it('has much weaker even-ratio partials than odd-ratio partials', () => {
    const evens = CLARINET_PARTIALS.filter((p) => p.ratio % 2 === 0);
    const odds = CLARINET_PARTIALS.filter((p) => p.ratio % 2 === 1 && p.ratio !== 1);
    expect(evens.length).toBeGreaterThan(0);
    expect(odds.length).toBeGreaterThan(0);
    const maxEvenGain = Math.max(...evens.map((p) => p.gain));
    const minOddGain = Math.min(...odds.map((p) => p.gain));
    expect(maxEvenGain).toBeLessThan(minOddGain);
  });

  it('is a different, odd-biased shape from the saxophone\'s full harmonic series', () => {
    const saxEven = SAXOPHONE_PARTIALS.find((p) => p.ratio === 2)!.gain;
    const clarinetEven = CLARINET_PARTIALS.find((p) => p.ratio === 2)!.gain;
    expect(clarinetEven).toBeLessThan(saxEven);
  });
});

describe('DOUBLE_REED_PARTIALS: denser, more nasal/buzzy than a single reed of similar size', () => {
  it('carries more total upper-harmonic energy than the saxophone single-reed bank', () => {
    const sum = (partials: readonly { gain: number }[]) => partials.reduce((s, p) => s + p.gain, 0);
    expect(sum(DOUBLE_REED_PARTIALS)).toBeGreaterThan(sum(SAXOPHONE_PARTIALS));
  });

  it('does not suppress even harmonics the way the clarinet does', () => {
    const evenRatio2 = DOUBLE_REED_PARTIALS.find((p) => p.ratio === 2)!.gain;
    const oddRatio3 = DOUBLE_REED_PARTIALS.find((p) => p.ratio === 3)!.gain;
    // Both substantial, and comparable in magnitude -- not an odd-biased shape.
    expect(evenRatio2).toBeGreaterThan(0.5);
    expect(oddRatio3 / evenRatio2).toBeLessThan(1.5);
  });

  it('reedPartialsForKind resolves oboe/english-horn/bassoon to this bank', () => {
    expect(reedPartialsForKind('oboe')).toBe(DOUBLE_REED_PARTIALS);
    expect(reedPartialsForKind('english-horn')).toBe(DOUBLE_REED_PARTIALS);
    expect(reedPartialsForKind('bassoon')).toBe(DOUBLE_REED_PARTIALS);
  });
});

describe('velocityToReedGain: breath-pressure-driven, moderate-wide dynamic range', () => {
  it('increases with velocity and spans more than a narrow organ-style band', () => {
    const low = velocityToReedGain(1);
    const high = velocityToReedGain(127);
    expect(high).toBeGreaterThan(low);
    expect(high / low).toBeGreaterThan(1.5);
  });
});

describe('scheduleReedWoodwindVoice: reed-lock-in attack (overshoot-then-settle)', () => {
  it('starts the oscillator frequency above the resolved pitch', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleReedWoodwindVoice(audioContext, makeNoteEvent({ note: 69, duration: 1 }), SILENT_ASSIGNMENT, 'tenor-sax');
    const firstOscLog = audioContext.oscillatorFrequencyLogs[0]!;
    const initialSet = firstOscLog.find((c) => c.kind === 'setValueAtTime')!;
    expect(initialSet.value).toBeGreaterThan(voice.fundamentalHz);
  });

  it('settles to the exact resolved fundamental by the end of the lock-in window', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleReedWoodwindVoice(audioContext, makeNoteEvent({ note: 69, duration: 1 }), SILENT_ASSIGNMENT, 'clarinet');
    const firstOscLog = audioContext.oscillatorFrequencyLogs[0]!;
    const rampCalls = firstOscLog.filter((c) => c.kind === 'linearRampToValueAtTime');
    const settleRamp = rampCalls[rampCalls.length - 1]!;
    expect(settleRamp.value).toBeCloseTo(voice.fundamentalHz, 5);
    expect(settleRamp.time).toBeCloseTo(voice.startTime + REED_LOCK_IN_SECONDS, 5);
  });

  it('is briefer than the free reed\'s lock-in window', () => {
    expect(REED_LOCK_IN_SECONDS).toBeLessThan(0.02);
  });
});

describe('scheduleReedWoodwindVoice: near-flat sustain while blown', () => {
  it('holds a flat gain plateau between attack and release', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleReedWoodwindVoice(audioContext, makeNoteEvent({ duration: 1 }), SILENT_ASSIGNMENT, 'oboe');
    const log = (voice.noteGain.gain as AudioParamLike & { __log: RecordedParamCall[] }).__log;
    const setCalls = log.filter((c) => c.kind === 'setValueAtTime');
    // At least the attack's final setValueAtTime target equals the held plateau's setValueAtTime target.
    const held = setCalls[setCalls.length - 1]!;
    const ramp = log.find((c) => c.kind === 'linearRampToValueAtTime')!;
    expect(held.value).toBeCloseTo(ramp.value, 6);
  });
});

describe('scheduleReedWoodwindVoice: oscillator bank matches the kind\'s partial bank, one sawtooth per partial', () => {
  it('saxophone gets SAXOPHONE_PARTIALS.length oscillators, all sawtooth', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleReedWoodwindVoice(audioContext, makeNoteEvent(), SILENT_ASSIGNMENT, 'alto-sax');
    expect(voice.oscillators.length).toBe(SAXOPHONE_PARTIALS.length);
    for (const osc of voice.oscillators) {
      expect(osc.oscillator.type).toBe('sawtooth');
    }
  });

  it('clarinet gets CLARINET_PARTIALS.length oscillators (a different count than saxophone)', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleReedWoodwindVoice(audioContext, makeNoteEvent(), SILENT_ASSIGNMENT, 'clarinet');
    expect(voice.oscillators.length).toBe(CLARINET_PARTIALS.length);
  });

  it('double reed (bassoon) gets DOUBLE_REED_PARTIALS.length oscillators', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleReedWoodwindVoice(audioContext, makeNoteEvent(), SILENT_ASSIGNMENT, 'bassoon');
    expect(voice.oscillators.length).toBe(DOUBLE_REED_PARTIALS.length);
  });
});

describe('createReedBreathNoiseBed: quieter than the free reed\'s bellows bed, lowpass-filtered', () => {
  it('uses a lowpass filter (controlled breath, not bandpassed turbulence)', () => {
    const audioContext = createRecordingAudioContext();
    const bed = createReedBreathNoiseBed(audioContext, audioContext.destination, 0, 1, 440, 1, 'oboe');
    expect(bed!.filter.type).toBe('lowpass');
  });

  it('spans the note\'s whole duration', () => {
    const audioContext = createRecordingAudioContext();
    const bed = createReedBreathNoiseBed(audioContext, audioContext.destination, 0, 2, 440, 1, 'bassoon');
    expect(bed).not.toBeNull();
    const record = audioContext.bufferSourcesCreated[0]!;
    expect(record.start).toBe(0);
    expect(record.stop).toBeGreaterThanOrEqual(2);
  });

  it('bassoon carries more breath noise than clarinet at the same velocity', () => {
    const bassoonAudio = createRecordingAudioContext();
    const clarinetAudio = createRecordingAudioContext();
    const bassoonVoiceResult = scheduleReedWoodwindVoice(bassoonAudio, makeNoteEvent({ duration: 1 }), SILENT_ASSIGNMENT, 'bassoon');
    const clarinetVoiceResult = scheduleReedWoodwindVoice(clarinetAudio, makeNoteEvent({ duration: 1 }), SILENT_ASSIGNMENT, 'clarinet');

    const bassoonLog = (bassoonVoiceResult.noiseBed!.gain.gain as AudioParamLike & { __log: RecordedParamCall[] }).__log;
    const clarinetLog = (clarinetVoiceResult.noiseBed!.gain.gain as AudioParamLike & { __log: RecordedParamCall[] }).__log;
    const bassoonPeak = bassoonLog.find((c) => c.kind === 'linearRampToValueAtTime')!.value;
    const clarinetPeak = clarinetLog.find((c) => c.kind === 'linearRampToValueAtTime')!.value;

    expect(bassoonPeak).toBeGreaterThan(clarinetPeak);
  });
});

describe('InstrumentFamilyVoiceHandler wiring', () => {
  it('REED_WOODWIND_VOICES has 8 handlers covering GM 64-71 in order, no gaps/overlaps', () => {
    expect(REED_WOODWIND_VOICES.length).toBe(8);
    const ranges = REED_WOODWIND_VOICES.map((h) => h.programRange);
    for (let i = 0; i < ranges.length; i += 1) {
      expect(ranges[i]![0]).toBe(ranges[i]![1]);
      expect(ranges[i]![0]).toBe(64 + i);
    }
  });

  it('sopranoSaxVoice.schedule routes through the saxophone partial bank', () => {
    const audioContext = createRecordingAudioContext();
    const context = makeContext();
    const event = makeNoteEvent({ program: 64 });
    const voice = sopranoSaxVoice.schedule(audioContext, event, event, SILENT_ASSIGNMENT, context, new Map());
    expect((voice as ReturnType<typeof scheduleReedWoodwindVoice>).oscillators.length).toBe(SAXOPHONE_PARTIALS.length);
  });

  it('clarinetVoice.schedule routes through the clarinet partial bank', () => {
    const audioContext = createRecordingAudioContext();
    const context = makeContext();
    const event = makeNoteEvent({ program: 71 });
    const voice = clarinetVoice.schedule(audioContext, event, event, SILENT_ASSIGNMENT, context, new Map());
    expect((voice as ReturnType<typeof scheduleReedWoodwindVoice>).oscillators.length).toBe(CLARINET_PARTIALS.length);
  });

  it('oboeVoice.schedule routes through the double-reed partial bank', () => {
    const audioContext = createRecordingAudioContext();
    const context = makeContext();
    const event = makeNoteEvent({ program: 68 });
    const voice = oboeVoice.schedule(audioContext, event, event, SILENT_ASSIGNMENT, context, new Map());
    expect((voice as ReturnType<typeof scheduleReedWoodwindVoice>).oscillators.length).toBe(DOUBLE_REED_PARTIALS.length);
  });
});

describe('scheduleReedWoodwindVoice: clamps against audioContext.currentTime', () => {
  it('keeps the note intact when currentTime has already passed event.start', () => {
    const audioContext = createRecordingAudioContext();
    audioContext.currentTime = 5;
    const voice = scheduleReedWoodwindVoice(audioContext, makeNoteEvent({ start: 0, duration: 1 }), SILENT_ASSIGNMENT, 'alto-sax');
    expect(voice.startTime).toBe(5);
    expect(voice.stopTime).toBeGreaterThan(voice.startTime);
  });
});
