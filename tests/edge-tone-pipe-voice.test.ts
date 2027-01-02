import { describe, expect, it } from 'vitest';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { NoteEvent, PlaybackAssignment } from '../src/types.ts';
import {
  BLOWN_BOTTLE_PARTIALS,
  EDGE_TONE_PIPE_VOICES,
  FIPPLE_DUCT_PARTIALS,
  OPEN_FLUTE_PARTIALS,
  PAN_FLUTE_PARTIALS,
  PIPE_LOCK_IN_SECONDS,
  SHAKUHACHI_PARTIALS,
  blownBottleVoice,
  createEdgeToneChiff,
  createPipeBreathNoiseBed,
  fluteVoice,
  panFluteVoice,
  pipeMechanismForKind,
  pipePartialsForKind,
  scheduleEdgeTonePipeVoice,
  shakuhachiVoice,
  velocityToPipeGain,
} from '../src/edge-tone-pipe-voice.ts';
import type { InstrumentFamilyVoiceContext } from '../src/instrument-family-voices.ts';

/** Same recording-mock pattern as tests/calliope-voice.test.ts /
 * tests/reed-woodwind-voice.test.ts. */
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
  const oscillatorStarts: number[] = [];
  const oscillatorStops: number[] = [];
  const bufferSourcesCreated: { start: number | null; stop: number | null }[] = [];
  const biquadFiltersCreated: { type: string }[] = [];

  const context: Omit<AudioContextLike, 'currentTime'> & {
    currentTime: number;
    noteGainLogs: RecordedParamCall[][];
    oscillatorFrequencyLogs: RecordedParamCall[][];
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
      return {
        ...createNode(),
        type: 'sine',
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
      const record = { type: 'bandpass' };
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
    trackIndex: 0, channel: 0, note: 72, velocity: 100, program: 73,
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

describe('pipeMechanismForKind: five genuinely different edge-tone sub-mechanisms', () => {
  it('routes piccolo/flute to open-flute', () => {
    expect(pipeMechanismForKind('piccolo')).toBe('open-flute');
    expect(pipeMechanismForKind('flute')).toBe('open-flute');
  });

  it('routes recorder/whistle/ocarina to fipple-duct', () => {
    expect(pipeMechanismForKind('recorder')).toBe('fipple-duct');
    expect(pipeMechanismForKind('whistle')).toBe('fipple-duct');
    expect(pipeMechanismForKind('ocarina')).toBe('fipple-duct');
  });

  it('routes pan-flute to its own stopped-pipe mechanism', () => {
    expect(pipeMechanismForKind('pan-flute')).toBe('stopped-pipe');
  });

  it('routes blown-bottle to helmholtz and shakuhachi to breathy-end-blown', () => {
    expect(pipeMechanismForKind('blown-bottle')).toBe('helmholtz');
    expect(pipeMechanismForKind('shakuhachi')).toBe('breathy-end-blown');
  });
});

describe('OPEN_FLUTE_PARTIALS vs FIPPLE_DUCT_PARTIALS: full series vs. narrower, sine-like tone', () => {
  it('open flute has more partials than fipple/duct', () => {
    expect(OPEN_FLUTE_PARTIALS.length).toBeGreaterThan(FIPPLE_DUCT_PARTIALS.length);
  });

  it('open flute carries proportionally more upper-harmonic energy than fipple/duct', () => {
    const upperSum = (partials: readonly { ratio: number; gain: number }[]) =>
      partials.filter((p) => p.ratio > 1).reduce((s, p) => s + p.gain, 0);
    expect(upperSum(OPEN_FLUTE_PARTIALS)).toBeGreaterThan(upperSum(FIPPLE_DUCT_PARTIALS));
  });
});

describe('PAN_FLUTE_PARTIALS: stopped-cylindrical-pipe even-harmonic suppression', () => {
  it('contains no even-ratio partials at all (odd-only, like the clarinet)', () => {
    const evens = PAN_FLUTE_PARTIALS.filter((p) => p.ratio % 2 === 0);
    expect(evens.length).toBe(0);
  });

  it('is a different shape from the open flute\'s full harmonic series', () => {
    expect(pipePartialsForKind('pan-flute')).toBe(PAN_FLUTE_PARTIALS);
    expect(pipePartialsForKind('pan-flute')).not.toBe(OPEN_FLUTE_PARTIALS);
  });
});

describe('BLOWN_BOTTLE_PARTIALS: Helmholtz resonator, nearly pure sine', () => {
  it('has the fewest partials and the lowest upper-harmonic gain of any kind', () => {
    expect(BLOWN_BOTTLE_PARTIALS.length).toBeLessThanOrEqual(2);
    const upperGain = BLOWN_BOTTLE_PARTIALS.filter((p) => p.ratio > 1).reduce((s, p) => s + p.gain, 0);
    const openFlyteUpperGain = OPEN_FLUTE_PARTIALS.filter((p) => p.ratio > 1).reduce((s, p) => s + p.gain, 0);
    const fippleUpperGain = FIPPLE_DUCT_PARTIALS.filter((p) => p.ratio > 1).reduce((s, p) => s + p.gain, 0);
    expect(upperGain).toBeLessThan(openFlyteUpperGain);
    expect(upperGain).toBeLessThan(fippleUpperGain);
  });
});

describe('velocityToPipeGain: breath-pressure-driven dynamics', () => {
  it('increases with velocity', () => {
    const low = velocityToPipeGain(1);
    const high = velocityToPipeGain(127);
    expect(high).toBeGreaterThan(low);
  });
});

describe('scheduleEdgeTonePipeVoice: gentle jet-lock-in attack, flat sustain', () => {
  it('ramps the note gain up to a held plateau within PIPE_LOCK_IN_SECONDS', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleEdgeTonePipeVoice(audioContext, makeNoteEvent({ duration: 1 }), SILENT_ASSIGNMENT, 'flute');
    const log = (voice.noteGain.gain as AudioParamLike & { __log: RecordedParamCall[] }).__log;
    const ramp = log.find((c) => c.kind === 'linearRampToValueAtTime')!;
    expect(ramp.time).toBeCloseTo(voice.startTime + PIPE_LOCK_IN_SECONDS, 5);
  });

  it('is gentler/faster than the calliope\'s 45-95ms slow pressure-build chiff', () => {
    expect(PIPE_LOCK_IN_SECONDS).toBeLessThan(0.02);
  });

  it('uses a sine carrier for every oscillator (all harmonic shaping done via the partial gain bank)', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleEdgeTonePipeVoice(audioContext, makeNoteEvent({ duration: 1 }), SILENT_ASSIGNMENT, 'ocarina');
    for (const osc of voice.oscillators) {
      expect(osc.oscillator.type).toBe('sine');
    }
  });
});

describe('scheduleEdgeTonePipeVoice: oscillator bank matches the kind\'s partial bank', () => {
  it('flute gets OPEN_FLUTE_PARTIALS.length oscillators', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleEdgeTonePipeVoice(audioContext, makeNoteEvent(), SILENT_ASSIGNMENT, 'flute');
    expect(voice.oscillators.length).toBe(OPEN_FLUTE_PARTIALS.length);
  });

  it('pan flute gets PAN_FLUTE_PARTIALS.length oscillators (different count/shape than flute)', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleEdgeTonePipeVoice(audioContext, makeNoteEvent(), SILENT_ASSIGNMENT, 'pan-flute');
    expect(voice.oscillators.length).toBe(PAN_FLUTE_PARTIALS.length);
  });

  it('blown bottle gets BLOWN_BOTTLE_PARTIALS.length oscillators (the sparsest bank)', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleEdgeTonePipeVoice(audioContext, makeNoteEvent(), SILENT_ASSIGNMENT, 'blown-bottle');
    expect(voice.oscillators.length).toBe(BLOWN_BOTTLE_PARTIALS.length);
  });

  it('shakuhachi gets SHAKUHACHI_PARTIALS.length oscillators', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleEdgeTonePipeVoice(audioContext, makeNoteEvent(), SILENT_ASSIGNMENT, 'shakuhachi');
    expect(voice.oscillators.length).toBe(SHAKUHACHI_PARTIALS.length);
  });
});

describe('createEdgeToneChiff: gentle, cleaner chiff attack than the calliope\'s noisy steam chiff', () => {
  it('uses a bandpass filter around the fundamental', () => {
    const audioContext = createRecordingAudioContext();
    const chiff = createEdgeToneChiff(audioContext, audioContext.destination, 0, 440, 1, 'flute');
    expect(chiff!.filter.type).toBe('bandpass');
  });

  it('is a short burst (not the calliope\'s continuous noise bed), stops well before 1 full second', () => {
    const audioContext = createRecordingAudioContext();
    createEdgeToneChiff(audioContext, audioContext.destination, 0, 440, 1, 'piccolo');
    const record = audioContext.bufferSourcesCreated[0]!;
    expect(record.stop).toBeLessThan(0.1);
  });
});

describe('createPipeBreathNoiseBed: shakuhachi carries far more breath noise than any other pipe', () => {
  it('spans the note\'s whole duration', () => {
    const audioContext = createRecordingAudioContext();
    const bed = createPipeBreathNoiseBed(audioContext, audioContext.destination, 0, 2, 440, 1, 'shakuhachi');
    expect(bed).not.toBeNull();
    const record = audioContext.bufferSourcesCreated[0]!;
    expect(record.start).toBe(0);
    expect(record.stop).toBeGreaterThanOrEqual(2);
  });

  it('shakuhachi peak noise level is greater than flute\'s at the same velocity', () => {
    const shakuhachiAudio = createRecordingAudioContext();
    const fluteAudio = createRecordingAudioContext();
    const shakuhachiResult = scheduleEdgeTonePipeVoice(shakuhachiAudio, makeNoteEvent({ duration: 1 }), SILENT_ASSIGNMENT, 'shakuhachi');
    const fluteResult = scheduleEdgeTonePipeVoice(fluteAudio, makeNoteEvent({ duration: 1 }), SILENT_ASSIGNMENT, 'flute');

    const shakuhachiLog = (shakuhachiResult.noiseBed!.gain.gain as AudioParamLike & { __log: RecordedParamCall[] }).__log;
    const fluteLog = (fluteResult.noiseBed!.gain.gain as AudioParamLike & { __log: RecordedParamCall[] }).__log;
    const shakuhachiPeak = shakuhachiLog.find((c) => c.kind === 'linearRampToValueAtTime')!.value;
    const flutePeak = fluteLog.find((c) => c.kind === 'linearRampToValueAtTime')!.value;

    expect(shakuhachiPeak).toBeGreaterThan(flutePeak);
  });

  it('blown bottle carries the least breath noise of all eight kinds at the same velocity', () => {
    const kinds = ['piccolo', 'flute', 'recorder', 'pan-flute', 'blown-bottle', 'shakuhachi', 'whistle', 'ocarina'] as const;
    const peaks = kinds.map((kind) => {
      const audioContext = createRecordingAudioContext();
      const voice = scheduleEdgeTonePipeVoice(audioContext, makeNoteEvent({ duration: 1 }), SILENT_ASSIGNMENT, kind);
      const log = (voice.noiseBed!.gain.gain as AudioParamLike & { __log: RecordedParamCall[] }).__log;
      return log.find((c) => c.kind === 'linearRampToValueAtTime')!.value;
    });
    const blownBottleIndex = kinds.indexOf('blown-bottle');
    const minPeak = Math.min(...peaks);
    expect(peaks[blownBottleIndex]).toBe(minPeak);
  });
});

describe('InstrumentFamilyVoiceHandler wiring', () => {
  it('EDGE_TONE_PIPE_VOICES has 8 handlers covering GM 72-79 in order, no gaps/overlaps', () => {
    expect(EDGE_TONE_PIPE_VOICES.length).toBe(8);
    const ranges = EDGE_TONE_PIPE_VOICES.map((h) => h.programRange);
    for (let i = 0; i < ranges.length; i += 1) {
      expect(ranges[i]![0]).toBe(ranges[i]![1]);
      expect(ranges[i]![0]).toBe(72 + i);
    }
  });

  it('fluteVoice.schedule routes through the open-flute partial bank', () => {
    const audioContext = createRecordingAudioContext();
    const context = makeContext();
    const event = makeNoteEvent({ program: 73 });
    const voice = fluteVoice.schedule(audioContext, event, event, SILENT_ASSIGNMENT, context, new Map());
    expect((voice as ReturnType<typeof scheduleEdgeTonePipeVoice>).oscillators.length).toBe(OPEN_FLUTE_PARTIALS.length);
  });

  it('panFluteVoice.schedule routes through the stopped-pipe partial bank', () => {
    const audioContext = createRecordingAudioContext();
    const context = makeContext();
    const event = makeNoteEvent({ program: 75 });
    const voice = panFluteVoice.schedule(audioContext, event, event, SILENT_ASSIGNMENT, context, new Map());
    expect((voice as ReturnType<typeof scheduleEdgeTonePipeVoice>).oscillators.length).toBe(PAN_FLUTE_PARTIALS.length);
  });

  it('blownBottleVoice.schedule routes through the Helmholtz partial bank', () => {
    const audioContext = createRecordingAudioContext();
    const context = makeContext();
    const event = makeNoteEvent({ program: 76 });
    const voice = blownBottleVoice.schedule(audioContext, event, event, SILENT_ASSIGNMENT, context, new Map());
    expect((voice as ReturnType<typeof scheduleEdgeTonePipeVoice>).oscillators.length).toBe(BLOWN_BOTTLE_PARTIALS.length);
  });

  it('shakuhachiVoice.schedule routes through the breathy-end-blown partial bank', () => {
    const audioContext = createRecordingAudioContext();
    const context = makeContext();
    const event = makeNoteEvent({ program: 77 });
    const voice = shakuhachiVoice.schedule(audioContext, event, event, SILENT_ASSIGNMENT, context, new Map());
    expect((voice as ReturnType<typeof scheduleEdgeTonePipeVoice>).oscillators.length).toBe(SHAKUHACHI_PARTIALS.length);
  });
});

describe('scheduleEdgeTonePipeVoice: clamps against audioContext.currentTime', () => {
  it('keeps the note intact when currentTime has already passed event.start', () => {
    const audioContext = createRecordingAudioContext();
    audioContext.currentTime = 5;
    const voice = scheduleEdgeTonePipeVoice(audioContext, makeNoteEvent({ start: 0, duration: 1 }), SILENT_ASSIGNMENT, 'piccolo');
    expect(voice.startTime).toBe(5);
    expect(voice.stopTime).toBeGreaterThan(voice.startTime);
  });
});
