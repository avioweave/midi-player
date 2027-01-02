import { describe, expect, it } from 'vitest';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { NoteEvent, PlaybackAssignment } from '../src/types.ts';
import {
  FREE_REED_LOCK_IN_SECONDS,
  FREE_REED_PARTIALS,
  FREE_REED_VOICES,
  accordionVoice,
  createFreeReedNoiseBed,
  harmonicaVoice,
  reedOrganVoice,
  scheduleFreeReedVoice,
  tangoAccordionVoice,
  velocityToFreeReedGain,
} from '../src/free-reed-voice.ts';
import type { InstrumentFamilyVoiceContext } from '../src/instrument-family-voices.ts';

/** Same recording-mock pattern as tests/calliope-voice.test.ts. */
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
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 21,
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

describe('velocityToFreeReedGain: wide, bellows/breath-pressure-driven dynamic range', () => {
  it('spans a noticeably wider ratio than the organ/calliope voices (bellows pressure really is loudness)', () => {
    const low = velocityToFreeReedGain(1);
    const high = velocityToFreeReedGain(127);
    expect(high).toBeGreaterThan(low);
    expect(high / low).toBeGreaterThan(2);
  });
});

describe('FREE_REED_PARTIALS: near-harmonic, reed-colored spectrum', () => {
  it('is a full integer harmonic series (1-5), not an odd-only stopped-pipe series', () => {
    const ratios = FREE_REED_PARTIALS.map((p) => p.ratio).sort((a, b) => a - b);
    expect(ratios).toEqual([1, 2, 3, 4, 5]);
  });

  it('gain decreases monotonically for higher partials', () => {
    const sorted = [...FREE_REED_PARTIALS].sort((a, b) => a.ratio - b.ratio);
    for (let i = 1; i < sorted.length; i += 1) {
      expect(sorted[i]!.gain).toBeLessThan(sorted[i - 1]!.gain);
    }
  });
});

describe('scheduleFreeReedVoice: reed attack instability (overshoot-then-settle lock-in)', () => {
  it('starts the oscillator frequency ABOVE the resolved pitch (overshoot), unlike the organ\'s monotonic scoop up from flat', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleFreeReedVoice(audioContext, makeNoteEvent({ note: 69, duration: 1 }), SILENT_ASSIGNMENT, 'accordion');

    const firstOscLog = audioContext.oscillatorFrequencyLogs[0]!;
    const initialSet = firstOscLog.find((c) => c.kind === 'setValueAtTime')!;
    expect(initialSet.value).toBeGreaterThan(voice.fundamentalHz);
  });

  it('settles to the exact resolved fundamental by the end of the (short) lock-in window', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleFreeReedVoice(audioContext, makeNoteEvent({ note: 69, duration: 1 }), SILENT_ASSIGNMENT, 'accordion');
    const firstOscLog = audioContext.oscillatorFrequencyLogs[0]!;
    const rampCalls = firstOscLog.filter((c) => c.kind === 'linearRampToValueAtTime');
    const settleRamp = rampCalls[rampCalls.length - 1]!;
    expect(settleRamp.value).toBeCloseTo(voice.fundamentalHz, 5);
    expect(settleRamp.time).toBeCloseTo(voice.startTime + FREE_REED_LOCK_IN_SECONDS, 5);
  });

  it('lock-in is much briefer than the calliope\'s slow pressure-build attack', () => {
    expect(FREE_REED_LOCK_IN_SECONDS).toBeLessThan(0.03);
  });
});

describe('scheduleFreeReedVoice: oscillator bank, one sawtooth per partial', () => {
  it('schedules one oscillator per FREE_REED_PARTIALS entry', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleFreeReedVoice(audioContext, makeNoteEvent(), SILENT_ASSIGNMENT, 'harmonica');
    expect(voice.oscillators.length).toBe(FREE_REED_PARTIALS.length);
    for (const osc of voice.oscillators) {
      expect(osc.oscillator.type).toBe('sawtooth');
    }
  });
});

describe('createFreeReedNoiseBed: breath/bellows noise, LOWPASS (not bandpass like the calliope)', () => {
  it('uses a lowpass filter', () => {
    const audioContext = createRecordingAudioContext();
    const bed = createFreeReedNoiseBed(audioContext, audioContext.destination, 0, 1, 440, 1, 'harmonica');
    expect(bed!.filter.type).toBe('lowpass');
  });

  it('spans (close to) the note\'s whole duration, like the calliope\'s continuous bed', () => {
    const audioContext = createRecordingAudioContext();
    const bed = createFreeReedNoiseBed(audioContext, audioContext.destination, 0, 2, 440, 1, 'accordion');
    expect(bed).not.toBeNull();
    const record = audioContext.bufferSourcesCreated[0]!;
    expect(record.start).toBe(0);
    expect(record.stop).toBeGreaterThanOrEqual(2);
  });

  it('harmonica gets more breath noise than reed organ at the same velocity (direct mouth breath vs. cabinet-damped bellows)', () => {
    const harmonicaAudio = createRecordingAudioContext();
    const reedOrganAudio = createRecordingAudioContext();
    const harmonicaVoiceResult = scheduleFreeReedVoice(harmonicaAudio, makeNoteEvent({ duration: 1 }), SILENT_ASSIGNMENT, 'harmonica');
    const reedOrganVoiceResult = scheduleFreeReedVoice(reedOrganAudio, makeNoteEvent({ duration: 1 }), SILENT_ASSIGNMENT, 'reed-organ');

    const harmonicaLog = (harmonicaVoiceResult.noiseBed!.gain.gain as AudioParamLike & { __log: RecordedParamCall[] }).__log;
    const reedOrganLog = (reedOrganVoiceResult.noiseBed!.gain.gain as AudioParamLike & { __log: RecordedParamCall[] }).__log;
    const harmonicaPeak = harmonicaLog.find((c) => c.kind === 'linearRampToValueAtTime')!.value;
    const reedOrganPeak = reedOrganLog.find((c) => c.kind === 'linearRampToValueAtTime')!.value;

    expect(harmonicaPeak).toBeGreaterThan(reedOrganPeak);
  });
});

describe('scheduleFreeReedVoice: clamps against audioContext.currentTime', () => {
  it('keeps the note intact when currentTime has already passed event.start', () => {
    const audioContext = createRecordingAudioContext();
    audioContext.currentTime = 5;
    const event = makeNoteEvent({ start: 1, duration: 0.5 });
    const voice = scheduleFreeReedVoice(audioContext, event, SILENT_ASSIGNMENT, 'accordion');
    expect(voice.startTime).toBe(5);
    expect(voice.stopTime - voice.startTime).toBeGreaterThanOrEqual(event.duration);
  });
});

describe('Free-reed family handlers: InstrumentFamilyVoiceHandler shape, correct GM program ranges', () => {
  it('covers exactly GM programs 20-23 across the four handlers', () => {
    expect(reedOrganVoice.programRange).toEqual([20, 20]);
    expect(accordionVoice.programRange).toEqual([21, 21]);
    expect(harmonicaVoice.programRange).toEqual([22, 22]);
    expect(tangoAccordionVoice.programRange).toEqual([23, 23]);
  });

  it('FREE_REED_VOICES contains exactly these four handlers in GM order', () => {
    expect(FREE_REED_VOICES.map((h) => h.name)).toEqual(['reed-organ', 'accordion', 'harmonica', 'tango-accordion']);
  });

  it('schedule() returns a ScheduledVoice-shaped object preserving the caller\'s own event', () => {
    const audioContext = createRecordingAudioContext();
    const event = makeNoteEvent({ program: 22 });
    const shiftedEvent = { ...event };
    const voice = harmonicaVoice.schedule(audioContext, event, shiftedEvent, SILENT_ASSIGNMENT, makeContext(), new Map());
    expect(voice.event).toBe(event);
    expect(typeof voice.startTime).toBe('number');
    expect(typeof voice.stopTime).toBe('number');
  });
});
