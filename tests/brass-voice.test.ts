import { describe, expect, it } from 'vitest';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, BiquadFilterNodeLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { NoteEvent } from '../src/types.ts';
import {
  brassEffectiveRolloffExponent,
  brassHarmonicGain,
  createLipBuzzTransient,
  lipBuzzSecondsForNote,
  scheduleBrassVoice,
  type BrassProfile,
} from '../src/brass-voice.ts';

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
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 56,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 1,
    ...overrides,
  };
}

const TEST_PROFILE: BrassProfile = {
  name: 'test-brass',
  partialCount: 8,
  harmonicRolloffExponent: 1.3,
  dynamicBrightnessGrowth: 0.75,
  lipBuzzSeconds: 0.02,
  releaseSeconds: 0.05,
  lipBuzzNoiseCutoffHz: 3500,
  unisonDetuneRatios: [1],
  muteComb: null,
};

describe('brassEffectiveRolloffExponent: SHARP dynamic-level brightening', () => {
  it('higher velocity produces a much smaller (brighter) exponent than quiet', () => {
    const quiet = brassEffectiveRolloffExponent(TEST_PROFILE, 0.05);
    const loud = brassEffectiveRolloffExponent(TEST_PROFILE, 1.0);
    expect(loud).toBeLessThan(quiet);
    // With dynamicBrightnessGrowth=0.75, loud can drop to ~25% of quiet's exponent.
    expect(loud / quiet).toBeLessThan(0.5);
  });

  it('never clamps below the safety floor even at extreme growth', () => {
    const extreme: BrassProfile = { ...TEST_PROFILE, dynamicBrightnessGrowth: 1 };
    expect(brassEffectiveRolloffExponent(extreme, 1)).toBeGreaterThanOrEqual(0.3);
  });
});

describe('brassHarmonicGain: same power-law device as the bowed-string model, different magnitude', () => {
  it('is strictly decreasing for higher partials', () => {
    const gains = [1, 2, 3, 4].map((ratio) => brassHarmonicGain(ratio, 1.3));
    for (let i = 1; i < gains.length; i += 1) {
      expect(gains[i]!).toBeLessThan(gains[i - 1]!);
    }
  });
});

describe('lipBuzzSecondsForNote: register-scaled lip-reed settling time', () => {
  it('lower notes get a longer settling time than higher notes', () => {
    const low = lipBuzzSecondsForNote(36, 0.02);
    const high = lipBuzzSecondsForNote(96, 0.02);
    expect(low).toBeGreaterThan(high);
  });
});

describe('scheduleBrassVoice: full harmonic-partial bank', () => {
  it('schedules one oscillator per partial at whole-number multiples of the fundamental (no unison by default)', () => {
    const context = createRecordingAudioContext();
    const event = makeNoteEvent({ note: 69, start: 0, duration: 1 }); // A4 = 440Hz
    const voice = scheduleBrassVoice(context, event, TEST_PROFILE);

    expect(voice.oscillators).toHaveLength(TEST_PROFILE.partialCount);
    for (let i = 0; i < TEST_PROFILE.partialCount; i += 1) {
      expect(context.oscillatorsCreated[i]!.frequencyLog[0]!.value).toBeCloseTo(440 * (i + 1), 1);
    }
  });

  it('doubles oscillator count for a 2-voice unison profile (Brass Section)', () => {
    const context = createRecordingAudioContext();
    const unisonProfile: BrassProfile = { ...TEST_PROFILE, unisonDetuneRatios: [0.997, 1.003] };
    const voice = scheduleBrassVoice(context, makeNoteEvent(), unisonProfile);
    expect(voice.oscillators).toHaveLength(TEST_PROFILE.partialCount * 2);
  });
});

describe('scheduleBrassVoice: a louder note is measurably brighter than a quiet one', () => {
  it('the same upper partial carries relatively more gain at high velocity than at low velocity', () => {
    const quietContext = createRecordingAudioContext();
    scheduleBrassVoice(quietContext, makeNoteEvent({ velocity: 1 }), TEST_PROFILE);
    const loudContext = createRecordingAudioContext();
    scheduleBrassVoice(loudContext, makeNoteEvent({ velocity: 127 }), TEST_PROFILE);

    // Compare the 6th harmonic's peak gain, relative to the
    // fundamental's peak gain, in each context -- the loud note's
    // upper-harmonic-to-fundamental ratio should be larger.
    function relativeUpperGain(gainLogs: RecordedParamCall[][]) {
      // gainLogs[0] is noteGain; partial gain nodes follow in order.
      const fundamentalPeak = gainLogs[1]!.find((c) => c.kind === 'linearRampToValueAtTime')!.value;
      const upperPeak = gainLogs[6]!.find((c) => c.kind === 'linearRampToValueAtTime')!.value;
      return upperPeak / fundamentalPeak;
    }

    const quietRatio = relativeUpperGain(quietContext.gainLogs);
    const loudRatio = relativeUpperGain(loudContext.gainLogs);
    expect(loudRatio).toBeGreaterThan(quietRatio);
  });
});

describe('scheduleBrassVoice: wind-instrument-like flat sustain + fast release', () => {
  it('holds each partial at the same gain from attack end through note-off', () => {
    const context = createRecordingAudioContext();
    const event = makeNoteEvent({ start: 0, duration: 2 });
    const voice = scheduleBrassVoice(context, event, TEST_PROFILE);
    void voice;

    const log = context.gainLogs[1]!; // partial 1's gain node
    const attackRamp = log.find((c) => c.kind === 'linearRampToValueAtTime')!;
    const holdSet = log.filter((c) => c.kind === 'setValueAtTime').pop()!;
    expect(holdSet.value).toBeCloseTo(attackRamp.value, 10);
  });

  it('releases quickly after note-off', () => {
    const context = createRecordingAudioContext();
    const voice = scheduleBrassVoice(context, makeNoteEvent({ duration: 1 }), TEST_PROFILE);
    expect(voice.stopTime - voice.noteOffTime).toBeCloseTo(TEST_PROFILE.releaseSeconds, 5);
    expect(voice.stopTime - voice.noteOffTime).toBeLessThan(0.2);
  });
});

describe('scheduleBrassVoice: harmonic-mute comb filter (muted trumpet only)', () => {
  it('creates only the lip-buzz noise filter (no mute-comb notches) when muteComb is null', () => {
    const context = createRecordingAudioContext();
    const voice = scheduleBrassVoice(context, makeNoteEvent(), TEST_PROFILE);
    expect(voice.muteCombFilters).toHaveLength(0);
    // The one biquad filter that DOES exist is the lip-buzz transient's
    // own lowpass, not a mute-comb notch.
    expect(context.biquadFiltersCreated).toHaveLength(1);
    expect(context.biquadFiltersCreated[0]!.type).toBe('lowpass');
  });

  it('creates one extra biquad filter per muteComb notch, chained in series, when set', () => {
    const context = createRecordingAudioContext();
    const mutedProfile: BrassProfile = {
      ...TEST_PROFILE,
      muteComb: [
        { frequencyHz: 900, q: 3, gainDb: 6 },
        { frequencyHz: 1800, q: 3, gainDb: -8 },
      ],
    };
    const voice = scheduleBrassVoice(context, makeNoteEvent(), mutedProfile);
    // 2 mute-comb notches + 1 lip-buzz noise filter = 3 total.
    expect(context.biquadFiltersCreated).toHaveLength(3);
    expect(voice.muteCombFilters).toHaveLength(2);
    expect(voice.muteCombFilters[0]!.frequency.value).toBe(900);
    expect(voice.muteCombFilters[1]!.frequency.value).toBe(1800);
  });
});

describe('createLipBuzzTransient: settling noise spans the whole attack window', () => {
  it('schedules a buffer source whose stop is at/after the given duration', () => {
    const context = createRecordingAudioContext();
    const burst = createLipBuzzTransient(context, context.destination, 0, 0.03, 0.5, TEST_PROFILE);
    expect(burst).not.toBeNull();
    expect(context.bufferSourcesCreated[0]!.stop).toBeGreaterThanOrEqual(0.03);
  });
});
