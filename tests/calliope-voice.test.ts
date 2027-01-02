import { describe, expect, it } from 'vitest';
import { createMockAudioContext } from '../test-support/audio-context-mock.ts';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { NoteEvent, PlaybackAssignment } from '../src/types.ts';
import {
  CALLIOPE_PARTIALS,
  calliopeAttackSeconds,
  calliopeFamilyVoice,
  createCalliopeNoiseBed,
  scheduleCalliopeVoice,
  velocityToCalliopeGain,
} from '../src/calliope-voice.ts';
import type { InstrumentFamilyVoiceContext } from '../src/instrument-family-voices.ts';

/**
 * Local recording mock (same pattern as tests/piano-acoustic-voice.test.ts'
 * `createRecordingAudioContext()`): the shared `test-support` mock doesn't
 * log *when* gain/frequency automation calls happen, only start/stop
 * times, and several assertions below need the actual scheduled times.
 */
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

  const context: Omit<AudioContextLike, 'currentTime'> & {
    currentTime: number;
    noteGainLogs: RecordedParamCall[][];
    oscillatorFrequencyLogs: RecordedParamCall[][];
    oscillatorStarts: number[];
    oscillatorStops: number[];
    bufferSourcesCreated: typeof bufferSourcesCreated;
  } = {
    currentTime: 0,
    sampleRate: 44100,
    destination: createNode(),
    noteGainLogs,
    oscillatorFrequencyLogs,
    oscillatorStarts,
    oscillatorStops,
    bufferSourcesCreated,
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
      return {
        ...createNode(),
        type: 'bandpass',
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
    trackIndex: 0, channel: 0, note: 72, velocity: 100, program: 80,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 1,
    ...overrides,
  };
}

const SILENT_ASSIGNMENT: PlaybackAssignment = { mode: 'silent' };

describe('velocityToCalliopeGain: conservative, narrow velocity response (not a wide piano-like range)', () => {
  it('stays within a narrow band across the whole velocity range', () => {
    const low = velocityToCalliopeGain(1);
    const high = velocityToCalliopeGain(127);

    expect(high).toBeGreaterThan(low);
    // The whole range should be well under a 2x ratio -- in deliberate
    // contrast to the piano voice's >12x velocity-to-gain ratio
    // (piano-acoustic-voice.ts's 0.08..1 clamp).
    expect(high / low).toBeLessThan(2);
  });

  it('never drops below a high floor, because the valve is functionally open or shut', () => {
    expect(velocityToCalliopeGain(0)).toBeGreaterThanOrEqual(0.75);
    expect(velocityToCalliopeGain(127)).toBeLessThanOrEqual(1.0);
  });
});

describe('calliopeAttackSeconds: slow, register-dependent pressure-build chiff', () => {
  it('is much slower than the piano voice\'s 5ms attack ramp', () => {
    expect(calliopeAttackSeconds(60)).toBeGreaterThan(0.005 * 5);
  });

  it('lower (physically larger-pipe) notes get a longer attack than higher notes', () => {
    const low = calliopeAttackSeconds(24);
    const high = calliopeAttackSeconds(96);
    expect(low).toBeGreaterThan(high);
  });
});

describe('CALLIOPE_PARTIALS: odd-harmonic series (closed/stopped steam-whistle bell), not full integer series', () => {
  it('contains only odd harmonic ratios', () => {
    for (const partial of CALLIOPE_PARTIALS) {
      expect(partial.ratio % 2).toBe(1);
    }
  });

  it('does not include any even harmonic (e.g. the 2nd partial)', () => {
    expect(CALLIOPE_PARTIALS.some((partial) => partial.ratio === 2)).toBe(false);
  });

  it('gain decreases for higher partials', () => {
    const sorted = [...CALLIOPE_PARTIALS].sort((a, b) => a.ratio - b.ratio);
    for (let i = 1; i < sorted.length; i += 1) {
      expect(sorted[i]!.gain).toBeLessThan(sorted[i - 1]!.gain);
    }
  });
});

describe('scheduleCalliopeVoice: odd-harmonic oscillator bank actually scheduled', () => {
  it('schedules multiple detuned oscillators per odd partial (unison, not one bare oscillator)', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleCalliopeVoice(audioContext, makeNoteEvent(), SILENT_ASSIGNMENT);

    expect(voice.oscillators.length).toBe(CALLIOPE_PARTIALS.length * 2); // 2-oscillator unison per partial
    const ratiosUsed = new Set(voice.oscillators.map((osc) => osc.partialRatio));
    expect(ratiosUsed).toEqual(new Set(CALLIOPE_PARTIALS.map((p) => p.ratio)));
    // Every oscillator is a sawtooth (the jet-drive-rich carrier), not a sine.
    for (const osc of voice.oscillators) {
      expect(osc.oscillator.type).toBe('sawtooth');
    }
  });

  it('every oscillator starts at the clamped start time and stops at/after stopTime', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleCalliopeVoice(audioContext, makeNoteEvent({ start: 2, duration: 1 }), SILENT_ASSIGNMENT);

    for (const startAt of audioContext.oscillatorStarts) {
      expect(startAt).toBe(voice.startTime);
    }
    for (const stopAt of audioContext.oscillatorStops) {
      expect(stopAt).toBeGreaterThanOrEqual(voice.stopTime);
    }
  });
});

describe('scheduleCalliopeVoice: slow pressure-build attack with an upward pitch scoop', () => {
  it('ramps each oscillator\'s frequency UP from a flat starting point to the resolved pitch across the attack window', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleCalliopeVoice(audioContext, makeNoteEvent({ note: 72, duration: 2 }), SILENT_ASSIGNMENT);

    const firstOscLog = audioContext.oscillatorFrequencyLogs[0]!;
    const initialSet = firstOscLog.find((call) => call.kind === 'setValueAtTime')!;
    const scoopRamp = firstOscLog.find((call) => call.kind === 'exponentialRampToValueAtTime')!;

    expect(initialSet.value).toBeLessThan(scoopRamp.value); // starts flat, scoops up
    expect(scoopRamp.time).toBeCloseTo(voice.startTime + voice.attackSeconds, 5);
  });

  it('the attack window is not instantaneous (unlike a clean organ chiff, this one is slow)', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleCalliopeVoice(audioContext, makeNoteEvent(), SILENT_ASSIGNMENT);
    expect(voice.attackSeconds).toBeGreaterThan(0.02);
  });
});

describe('scheduleCalliopeVoice: continuous pitch wobble for the whole held note (not optional/opt-in)', () => {
  it('schedules more than just the initial scoop ramp -- ongoing wobble ramps after the attack', () => {
    const audioContext = createRecordingAudioContext();
    scheduleCalliopeVoice(audioContext, makeNoteEvent({ duration: 3 }), SILENT_ASSIGNMENT);

    const firstOscLog = audioContext.oscillatorFrequencyLogs[0]!;
    const rampCalls = firstOscLog.filter((call) => call.kind === 'linearRampToValueAtTime');
    // The scoop itself is an exponential ramp; any linearRampToValueAtTime
    // calls are wobble steps -- a long-enough note should have several.
    expect(rampCalls.length).toBeGreaterThan(2);
  });

  it('wobble ramps alternate the frequency above and below the resolved pitch', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleCalliopeVoice(audioContext, makeNoteEvent({ note: 72, duration: 3 }), SILENT_ASSIGNMENT);
    const resolvedFrequencyHz = voice.fundamentalHz; // partial ratio 1, unison ~1.0

    const firstOscLog = audioContext.oscillatorFrequencyLogs[0]!;
    const rampCalls = firstOscLog.filter((call) => call.kind === 'linearRampToValueAtTime');

    const above = rampCalls.some((call) => call.value > resolvedFrequencyHz);
    const below = rampCalls.some((call) => call.value < resolvedFrequencyHz);
    expect(above).toBe(true);
    expect(below).toBe(true);
  });

  it('a very short note still gets scheduled without throwing (wobble step count degrades gracefully)', () => {
    const audioContext = createRecordingAudioContext();
    expect(() => scheduleCalliopeVoice(audioContext, makeNoteEvent({ duration: 0.05 }), SILENT_ASSIGNMENT)).not.toThrow();
  });
});

describe('scheduleCalliopeVoice: conservative, narrow velocity-to-gain (timbre/loudness barely changes)', () => {
  it('a very soft and a very hard note have nearly the same peak note gain', () => {
    const audioContext = createRecordingAudioContext();
    const soft = scheduleCalliopeVoice(audioContext, makeNoteEvent({ velocity: 1 }), SILENT_ASSIGNMENT);
    const hard = scheduleCalliopeVoice(audioContext, makeNoteEvent({ velocity: 127 }), SILENT_ASSIGNMENT);

    const softLog = (soft.noteGain.gain as AudioParamLike & { __log: RecordedParamCall[] }).__log;
    const hardLog = (hard.noteGain.gain as AudioParamLike & { __log: RecordedParamCall[] }).__log;
    const softPeak = softLog.find((call) => call.kind === 'linearRampToValueAtTime')!.value;
    const hardPeak = hardLog.find((call) => call.kind === 'linearRampToValueAtTime')!.value;

    expect(hardPeak).toBeGreaterThan(softPeak);
    expect(hardPeak / softPeak).toBeLessThan(2); // narrow band, not a piano-like wide dynamic range
  });
});

describe('createCalliopeNoiseBed: continuous turbulent-jet noise, not a short attack transient', () => {
  it('schedules a real noise-buffer source spanning (close to) the note\'s whole duration', () => {
    const audioContext = createRecordingAudioContext();
    const startTime = 0;
    const stopTime = 2;
    const bed = createCalliopeNoiseBed(audioContext, audioContext.destination, startTime, stopTime, 440, 1);

    expect(bed).not.toBeNull();
    expect(audioContext.bufferSourcesCreated).toHaveLength(1);
    const record = audioContext.bufferSourcesCreated[0]!;
    expect(record.start).toBe(startTime);
    expect(record.stop).toBeGreaterThanOrEqual(stopTime);
  });

  it('uses a BANDPASS filter (not lowpass/highpass) centered near the fundamental\'s own region', () => {
    const audioContext = createRecordingAudioContext();
    const bed = createCalliopeNoiseBed(audioContext, audioContext.destination, 0, 1, 440, 1);
    expect(bed!.filter.type).toBe('bandpass');
  });

  it('the noise buffer actually contains noise (not silence / not a flat DC value)', () => {
    const audioContext = createRecordingAudioContext();
    let capturedBuffer: Float32Array | null = null;
    const originalCreateBuffer = audioContext.createBuffer.bind(audioContext);
    audioContext.createBuffer = (channels, length, sampleRate) => {
      const buffer = originalCreateBuffer(channels, length, sampleRate);
      capturedBuffer = buffer.getChannelData(0);
      return buffer;
    };

    createCalliopeNoiseBed(audioContext, audioContext.destination, 0, 1, 440, 1);

    expect(capturedBuffer).not.toBeNull();
    const samples = capturedBuffer as unknown as Float32Array;
    const distinctValues = new Set(Array.from(samples)).size;
    expect(distinctValues).toBeGreaterThan(samples.length / 2);
  });

  it('scheduleCalliopeVoice wires a noise bed into every note, mixed alongside the harmonic partials', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleCalliopeVoice(audioContext, makeNoteEvent(), SILENT_ASSIGNMENT);
    expect(voice.noiseBed).not.toBeNull();
  });
});

describe('scheduleCalliopeVoice() clamps against audioContext.currentTime (same regression class as the piano voice)', () => {
  it('keeps the note intact (full duration) when currentTime has already passed event.start', () => {
    const audioContext = createRecordingAudioContext();
    audioContext.currentTime = 5;
    const event = makeNoteEvent({ start: 1, duration: 0.5 });

    const voice = scheduleCalliopeVoice(audioContext, event, SILENT_ASSIGNMENT);

    expect(voice.startTime).toBe(5);
    expect(voice.stopTime - voice.startTime).toBeGreaterThanOrEqual(event.duration);
    for (const stopAt of audioContext.oscillatorStops) {
      expect(stopAt - voice.startTime).toBeGreaterThan(0.01);
    }
  });
});

describe('calliopeFamilyVoice: shaped like InstrumentFamilyVoiceHandler, scoped to program 80 only', () => {
  it('has an inclusive single-program range [80, 80]', () => {
    expect(calliopeFamilyVoice.programRange).toEqual([80, 80]);
  });

  it('schedule() returns a ScheduledVoice-shaped object with calliope-specific detail attached', () => {
    const audioContext = createRecordingAudioContext();
    const event = makeNoteEvent({ program: 80 });
    const shiftedEvent = { ...event };
    const context: InstrumentFamilyVoiceContext = {
      song: { format: 1, trackCount: 1, division: 480, duration: 5, events: [], infoEvents: [], trackSummaries: [], textMetadata: { copyright: [], text: [], instrument: [] }, tempoMap: [] },
      trackSoundMap: {},
      profile: 'gm',
      startAt: 0,
    };
    const cache = new Map<string, unknown>();

    const voice = calliopeFamilyVoice.schedule(audioContext, event, shiftedEvent, SILENT_ASSIGNMENT, context, cache);

    expect(voice.event).toBe(event);
    expect(typeof voice.startTime).toBe('number');
    expect(typeof voice.stopTime).toBe('number');
    expect('oscillators' in voice).toBe(true);
    expect('noiseBed' in voice).toBe(true);
  });
});
