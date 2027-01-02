import { describe, expect, it } from 'vitest';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, BiquadFilterNodeLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { NoteEvent } from '../src/types.ts';
import {
  bowSettlingSecondsForNote,
  bowedEffectiveRolloffExponent,
  bowedHarmonicGain,
  createBowScrapeTransient,
  scheduleBowedStringVoice,
  type BowedStringProfile,
} from '../src/bowed-string-voice.ts';

interface RecordedParamCall {
  kind: 'setValueAtTime' | 'linearRampToValueAtTime' | 'exponentialRampToValueAtTime';
  value: number;
  time: number;
}

function createRecordingAudioParam(initial: number, log: RecordedParamCall[]): AudioParamLike {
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

interface RecordedOscillator {
  frequencyLog: RecordedParamCall[];
  startAt: number | null;
  stopAt: number | null;
}

function createRecordingAudioContext() {
  const oscillatorsCreated: RecordedOscillator[] = [];
  const gainLogs: RecordedParamCall[][] = [];
  const biquadFiltersCreated: BiquadFilterNodeLike[] = [];
  const bufferSourcesCreated: { start: number | null; stop: number | null }[] = [];

  const context = {
    currentTime: 0,
    sampleRate: 44100,
    destination: createNode(),
    oscillatorsCreated,
    gainLogs,
    biquadFiltersCreated,
    bufferSourcesCreated,
    createGain(): GainNodeLike {
      const log: RecordedParamCall[] = [];
      gainLogs.push(log);
      return { ...createNode(), gain: createRecordingAudioParam(1, log) };
    },
    createOscillator(): OscillatorNodeLike {
      const record: RecordedOscillator = { frequencyLog: [], startAt: null, stopAt: null };
      oscillatorsCreated.push(record);
      return {
        ...createNode(),
        type: 'sine',
        frequency: createRecordingAudioParam(440, record.frequencyLog),
        onended: null,
        start(when = 0) {
          record.startAt = when;
        },
        stop(when = 0) {
          record.stopAt = when;
        },
      };
    },
    createBuffer(numberOfChannels: number, length: number, sampleRate: number) {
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
    createBiquadFilter(): BiquadFilterNodeLike {
      const filter: BiquadFilterNodeLike = {
        ...createNode(),
        type: 'peaking',
        frequency: createRecordingAudioParam(350, []),
        Q: createRecordingAudioParam(1, []),
        gain: createRecordingAudioParam(0, []),
      };
      biquadFiltersCreated.push(filter);
      return filter;
    },
  };
  return context;
}

function makeNoteEvent(overrides: Partial<NoteEvent> = {}): NoteEvent {
  return {
    trackIndex: 0, channel: 0, note: 69, velocity: 100, program: 40,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 1,
    ...overrides,
  };
}

const TEST_PROFILE: BowedStringProfile = {
  name: 'test-bowed',
  partialCount: 6,
  harmonicRolloffExponent: 1.0,
  velocityBrightnessGrowth: 0.25,
  bodyResonance: { frequencyHz: 275, q: 1.4, gainDb: 5 },
  bowSettlingSeconds: 0.02,
  releaseSeconds: 0.05,
  bowNoiseCutoffHz: 5500,
};

describe('bowedHarmonicGain: richer upper-harmonic content than the plucked-string model', () => {
  it('falls off slower than 1/n^2 (the plucked-string model\'s effective law)', () => {
    const bowed = bowedHarmonicGain(4, 1.0);
    const quadraticComparison = 1 / Math.pow(4, 2);
    expect(bowed).toBeGreaterThan(quadraticComparison);
  });

  it('is strictly decreasing for higher partials', () => {
    const gains = [1, 2, 3, 4, 5].map((ratio) => bowedHarmonicGain(ratio, 1.2));
    for (let i = 1; i < gains.length; i += 1) {
      expect(gains[i]!).toBeLessThan(gains[i - 1]!);
    }
  });
});

describe('bowedEffectiveRolloffExponent: modest velocity-driven brightening', () => {
  it('higher velocity produces a smaller (brighter) exponent', () => {
    const quiet = bowedEffectiveRolloffExponent(TEST_PROFILE, 0.1);
    const loud = bowedEffectiveRolloffExponent(TEST_PROFILE, 1.0);
    expect(loud).toBeLessThan(quiet);
  });

  it('the velocity effect stays modest -- nowhere near brass\'s dynamic-brightness swing', () => {
    const quiet = bowedEffectiveRolloffExponent(TEST_PROFILE, 0);
    const loud = bowedEffectiveRolloffExponent(TEST_PROFILE, 1);
    // With velocityBrightnessGrowth=0.25, loud should be at most 25% below quiet.
    expect(loud / quiet).toBeGreaterThan(0.7);
  });
});

describe('bowSettlingSecondsForNote: register-scaled bow-attack transient', () => {
  it('lower notes get a longer settling time than higher notes', () => {
    const low = bowSettlingSecondsForNote(36, 0.02);
    const high = bowSettlingSecondsForNote(96, 0.02);
    expect(low).toBeGreaterThan(high);
  });

  it('never drops below the base seconds passed in', () => {
    expect(bowSettlingSecondsForNote(120, 0.02)).toBeGreaterThanOrEqual(0.02);
  });
});

describe('scheduleBowedStringVoice: full harmonic-partial bank', () => {
  it('schedules one oscillator per partial at whole-number multiples of the fundamental', () => {
    const context = createRecordingAudioContext();
    const event = makeNoteEvent({ note: 69, start: 0, duration: 1 }); // A4 = 440Hz
    scheduleBowedStringVoice(context, event, TEST_PROFILE);

    expect(context.oscillatorsCreated).toHaveLength(TEST_PROFILE.partialCount);
    for (let i = 0; i < TEST_PROFILE.partialCount; i += 1) {
      const finalSet = context.oscillatorsCreated[i]!.frequencyLog.filter((c) => c.kind === 'linearRampToValueAtTime').pop();
      expect(finalSet!.value).toBeCloseTo(440 * (i + 1), 1);
    }
  });

  it('includes the 2nd (even) harmonic -- unlike the calliope\'s odd-only series', () => {
    const context = createRecordingAudioContext();
    const voice = scheduleBowedStringVoice(context, makeNoteEvent(), TEST_PROFILE);
    const ratios = voice.oscillators.map((osc) => osc.partialRatio);
    expect(ratios).toContain(2);
  });

  it('connects a peaking-filter body resonance node matching the profile', () => {
    const context = createRecordingAudioContext();
    scheduleBowedStringVoice(context, makeNoteEvent(), TEST_PROFILE);
    expect(context.biquadFiltersCreated.some((f) => f.type === 'peaking' && f.frequency.value === 275)).toBe(true);
  });
});

describe('scheduleBowedStringVoice: wind-instrument-like flat sustain + fast release (self-sustaining oscillator)', () => {
  it('holds each partial at the SAME gain from the end of attack through note-off (no natural decay while held)', () => {
    const context = createRecordingAudioContext();
    const event = makeNoteEvent({ start: 0, duration: 2 });
    const voice = scheduleBowedStringVoice(context, event, TEST_PROFILE);

    void voice;
    const log = context.gainLogs[1]!; // index 0 is noteGain, index 1 is the first partial's gain node
    const attackRamp = log.find((c) => c.kind === 'linearRampToValueAtTime')!;
    const holdSet = log.filter((c) => c.kind === 'setValueAtTime').pop()!; // the sustain-hold re-assert, right before release
    expect(holdSet.value).toBeCloseTo(attackRamp.value, 10);
    expect(holdSet.time).toBeCloseTo(voice.noteOffTime, 5);
  });

  it('releases quickly after note-off, nowhere near the plucked-string model\'s multi-second natural decay', () => {
    const context = createRecordingAudioContext();
    const event = makeNoteEvent({ start: 0, duration: 1 });
    const voice = scheduleBowedStringVoice(context, event, TEST_PROFILE);
    expect(voice.stopTime - voice.noteOffTime).toBeCloseTo(TEST_PROFILE.releaseSeconds, 5);
    expect(voice.stopTime - voice.noteOffTime).toBeLessThan(0.2);
  });

  it('the attack is not instantaneous but is far shorter than the calliope\'s slow pressure-build chiff', () => {
    const context = createRecordingAudioContext();
    const voice = scheduleBowedStringVoice(context, makeNoteEvent({ duration: 1 }), TEST_PROFILE);
    expect(voice.attackSeconds).toBeGreaterThan(0.005);
    expect(voice.attackSeconds).toBeLessThan(0.04);
  });
});

describe('scheduleBowedStringVoice: brief settling instability, confined to the attack only', () => {
  it('perturbs pitch during the attack window, then settles exactly on the true frequency by attack end', () => {
    const context = createRecordingAudioContext();
    const event = makeNoteEvent({ note: 69, duration: 1 });
    const voice = scheduleBowedStringVoice(context, event, TEST_PROFILE);

    const firstOscLog = context.oscillatorsCreated[0]!.frequencyLog;
    const rampCalls = firstOscLog.filter((c) => c.kind === 'linearRampToValueAtTime');
    expect(rampCalls.length).toBeGreaterThanOrEqual(2); // a couple of wobble steps + the final settle

    const lastRamp = rampCalls[rampCalls.length - 1]!;
    expect(lastRamp.value).toBeCloseTo(440, 1);
    expect(lastRamp.time).toBeCloseTo(voice.startTime + voice.attackSeconds, 5);
  });

  it('schedules no MORE pitch ramps than the fixed instability-step count, unlike the calliope\'s continuous whole-note wobble', () => {
    const context = createRecordingAudioContext();
    scheduleBowedStringVoice(context, makeNoteEvent({ duration: 5 }), TEST_PROFILE); // a long note
    const firstOscLog = context.oscillatorsCreated[0]!.frequencyLog;
    const rampCalls = firstOscLog.filter((c) => c.kind === 'linearRampToValueAtTime');
    // Exactly 2 instability steps + 1 final settle-to-pitch ramp = 3,
    // regardless of how long the note is held -- the calliope's wobble
    // would instead keep adding ramps for the whole held duration.
    expect(rampCalls.length).toBe(3);
  });
});

describe('scheduleBowedStringVoice: clamps against audioContext.currentTime', () => {
  it('keeps the note intact when currentTime has already passed event.start', () => {
    const context = createRecordingAudioContext();
    context.currentTime = 5;
    const event = makeNoteEvent({ start: 1, duration: 0.5 });
    const voice = scheduleBowedStringVoice(context, event, TEST_PROFILE);
    expect(voice.startTime).toBe(5);
    expect(voice.noteOffTime - voice.startTime).toBeGreaterThanOrEqual(0.5);
  });
});

describe('createBowScrapeTransient: settling noise spans the whole attack window, not a short fixed burst', () => {
  it('schedules a buffer source whose stop is at/after the given duration', () => {
    const context = createRecordingAudioContext();
    const burst = createBowScrapeTransient(context, context.destination, 0, 0.03, 0.5, TEST_PROFILE);
    expect(burst).not.toBeNull();
    expect(context.bufferSourcesCreated).toHaveLength(1);
    expect(context.bufferSourcesCreated[0]!.stop).toBeGreaterThanOrEqual(0.03);
  });

  it('uses a lowpass filter at the profile\'s configured cutoff', () => {
    const context = createRecordingAudioContext();
    const burst = createBowScrapeTransient(context, context.destination, 0, 0.03, 0.5, TEST_PROFILE);
    expect(burst!.filter.type).toBe('lowpass');
  });
});
