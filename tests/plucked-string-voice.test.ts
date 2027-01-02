import { describe, expect, it } from 'vitest';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, BiquadFilterNodeLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { NoteEvent } from '../src/types.ts';
import {
  createPluckNoiseBurst,
  harmonicDecaySeconds,
  pluckPositionPartialGain,
  schedulePluckedStringVoice,
  type PluckedStringProfile,
} from '../src/plucked-string-voice.ts';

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

interface RecordedBiquadFilter extends BiquadFilterNodeLike {
  __frequencyLog: RecordedParamCall[];
  __gainLog: RecordedParamCall[];
}

function createRecordingAudioContext() {
  const gainLogsByOscillatorIndex: RecordedParamCall[][] = [];
  const oscillatorsCreated: { frequencyHz: number; stopAt: number | null }[] = [];
  const biquadFiltersCreated: RecordedBiquadFilter[] = [];
  const bufferSourcesCreated: { start: number | null; stop: number | null }[] = [];

  const context = {
    currentTime: 0,
    sampleRate: 44100,
    destination: createNode(),
    gainLogsByOscillatorIndex,
    oscillatorsCreated,
    biquadFiltersCreated,
    bufferSourcesCreated,
    createGain(): GainNodeLike {
      const log: RecordedParamCall[] = [];
      gainLogsByOscillatorIndex.push(log);
      return { ...createNode(), gain: createRecordingAudioParam(1, log) };
    },
    createOscillator(): OscillatorNodeLike {
      const record = { frequencyHz: 0, stopAt: null as number | null };
      oscillatorsCreated.push(record);
      const frequencyLog: RecordedParamCall[] = [];
      const freqParam = createRecordingAudioParam(440, frequencyLog);
      const wrappedFreqParam: AudioParamLike = {
        ...freqParam,
        setValueAtTime(value, time) {
          record.frequencyHz = value;
          return freqParam.setValueAtTime(value, time);
        },
      };
      return {
        ...createNode(),
        type: 'sine',
        frequency: wrappedFreqParam,
        onended: null,
        start() {},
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
      const frequencyLog: RecordedParamCall[] = [];
      const gainLog: RecordedParamCall[] = [];
      const filter: RecordedBiquadFilter = {
        ...createNode(),
        type: 'peaking',
        frequency: createRecordingAudioParam(350, frequencyLog),
        Q: createRecordingAudioParam(1, []),
        gain: createRecordingAudioParam(0, gainLog),
        __frequencyLog: frequencyLog,
        __gainLog: gainLog,
      };
      biquadFiltersCreated.push(filter);
      return filter;
    },
  };
  return context;
}

function makeNoteEvent(overrides: Partial<NoteEvent> = {}): NoteEvent {
  return {
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 25,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 1,
    ...overrides,
  };
}

const TEST_PROFILE: PluckedStringProfile = {
  name: 'test-profile',
  partialCount: 5,
  pluckPositionFraction: 0.2,
  fundamentalDecaySeconds: 2,
  decayHarmonicExponent: 1,
  bodyResonance: { frequencyHz: 100, q: 1.2, gainDb: 6 },
  brightnessMultiplier: 1,
  attackSeconds: 0.004,
  includePluckNoiseBurst: true,
};

describe('pluckPositionPartialGain (ideal plucked-string harmonic law)', () => {
  it('nulls out harmonics whose index is a multiple of 1/p (comb-filter notch)', () => {
    // p = 0.2 -> every 5th harmonic (5, 10, 15, ...) has sin(n*pi*0.2) = 0.
    expect(pluckPositionPartialGain(5, 0.2)).toBeCloseTo(0, 10);
    expect(pluckPositionPartialGain(10, 0.2)).toBeCloseTo(0, 10);
  });

  it('gives the fundamental a non-zero amplitude for a non-degenerate pluck position', () => {
    expect(pluckPositionPartialGain(1, 0.2)).toBeGreaterThan(0);
  });

  it('plucking at the midpoint (p=0.5) nulls every even harmonic', () => {
    expect(pluckPositionPartialGain(2, 0.5)).toBeCloseTo(0, 10);
    expect(pluckPositionPartialGain(4, 0.5)).toBeCloseTo(0, 10);
    expect(pluckPositionPartialGain(1, 0.5)).toBeGreaterThan(0);
    expect(pluckPositionPartialGain(3, 0.5)).toBeGreaterThan(0);
  });

  it('a pluck closer to the bridge keeps relatively more upper-harmonic energy than near the middle', () => {
    // Compare the 3rd harmonic's amplitude relative to the fundamental at
    // two pluck positions: near the bridge (p small) should retain more
    // relative high-harmonic content than near the middle (sul tasto).
    const nearBridgeRatio = pluckPositionPartialGain(3, 0.12) / pluckPositionPartialGain(1, 0.12);
    const nearMiddleRatio = pluckPositionPartialGain(3, 0.45) / pluckPositionPartialGain(1, 0.45);
    expect(nearBridgeRatio).toBeGreaterThan(nearMiddleRatio);
  });
});

describe('harmonicDecaySeconds (per-harmonic decay, faster for higher partials)', () => {
  it('the fundamental decays exactly at fundamentalDecaySeconds (ratio=1)', () => {
    expect(harmonicDecaySeconds(1, 2.5, 1.2)).toBeCloseTo(2.5, 10);
  });

  it('higher harmonics decay strictly faster than the fundamental when the exponent is positive', () => {
    const fundamental = harmonicDecaySeconds(1, 3, 1.1);
    const second = harmonicDecaySeconds(2, 3, 1.1);
    const fifth = harmonicDecaySeconds(5, 3, 1.1);
    expect(second).toBeLessThan(fundamental);
    expect(fifth).toBeLessThan(second);
  });

  it('a larger decayHarmonicExponent shortens upper-harmonic decay more aggressively', () => {
    const gentle = harmonicDecaySeconds(4, 2, 0.5);
    const steep = harmonicDecaySeconds(4, 2, 2.0);
    expect(steep).toBeLessThan(gentle);
  });
});

describe('schedulePluckedStringVoice', () => {
  it('schedules one oscillator per partial at frequencies that are whole-number multiples of the fundamental', () => {
    const context = createRecordingAudioContext();
    const event = makeNoteEvent({ note: 69, start: 0, duration: 1 }); // A4 = 440Hz
    schedulePluckedStringVoice(context, event, TEST_PROFILE);

    expect(context.oscillatorsCreated).toHaveLength(TEST_PROFILE.partialCount);
    for (let i = 0; i < TEST_PROFILE.partialCount; i += 1) {
      expect(context.oscillatorsCreated[i]!.frequencyHz).toBeCloseTo(440 * (i + 1), 1);
    }
  });

  it('connects a peaking-filter body resonance node when the profile specifies one', () => {
    const context = createRecordingAudioContext();
    const event = makeNoteEvent();
    // Isolate the body-resonance filter from the (also biquad-filtered)
    // pluck noise burst by disabling the burst for this assertion.
    schedulePluckedStringVoice(context, event, { ...TEST_PROFILE, includePluckNoiseBurst: false });

    expect(context.biquadFiltersCreated).toHaveLength(1);
    const bodyFilter = context.biquadFiltersCreated[0]!;
    expect(bodyFilter.type).toBe('peaking');
    expect(bodyFilter.frequency.value).toBe(100);
    expect(bodyFilter.gain.value).toBe(6);
  });

  it('creates NO body-resonance filter for a solid-body (bodyResonance: null) profile', () => {
    const context = createRecordingAudioContext();
    const event = makeNoteEvent();
    // Also disable the noise burst (a separate lowpass biquad filter) so
    // this assertion isolates the body-resonance filter specifically.
    const solidBodyProfile: PluckedStringProfile = { ...TEST_PROFILE, bodyResonance: null, includePluckNoiseBurst: false };
    schedulePluckedStringVoice(context, event, solidBodyProfile);

    expect(context.biquadFiltersCreated).toHaveLength(0);
  });

  it('gives each partial its own, faster-for-higher-harmonics stop time derived from harmonicDecaySeconds', () => {
    const context = createRecordingAudioContext();
    const event = makeNoteEvent({ start: 0, duration: 1 });
    const voice = schedulePluckedStringVoice(context, event, TEST_PROFILE);

    const noteOffTime = voice.noteOffTime;
    expect(noteOffTime).toBeCloseTo(1, 10);

    // Fundamental's own oscillator.stop() time should be noteOff + its own
    // (longest) decay; higher partials should each stop strictly earlier.
    const stopTimes = context.oscillatorsCreated.map((osc) => osc.stopAt!);
    for (let i = 1; i < stopTimes.length; i += 1) {
      expect(stopTimes[i]!).toBeLessThan(stopTimes[i - 1]!);
    }
    expect(stopTimes[0]!).toBeCloseTo(noteOffTime + TEST_PROFILE.fundamentalDecaySeconds + 0.02, 5);
  });

  it('the whole-voice stopTime matches the fundamental partial (the longest-ringing one)', () => {
    const context = createRecordingAudioContext();
    const event = makeNoteEvent({ start: 0, duration: 1 });
    const voice = schedulePluckedStringVoice(context, event, TEST_PROFILE);
    expect(voice.stopTime).toBeCloseTo(voice.noteOffTime + TEST_PROFILE.fundamentalDecaySeconds, 10);
  });

  it('clamps a late note to audioContext.currentTime instead of scheduling in the past', () => {
    const context = createRecordingAudioContext();
    context.currentTime = 5;
    const event = makeNoteEvent({ start: 0, duration: 1 }); // already "in the past" relative to currentTime
    const voice = schedulePluckedStringVoice(context, event, TEST_PROFILE);
    expect(voice.startTime).toBe(5);
    expect(voice.noteOffTime).toBe(6);
  });

  it('creates a pluck noise-burst transient when the profile requests one, and none when it does not', () => {
    const withBurst = createRecordingAudioContext();
    schedulePluckedStringVoice(withBurst, makeNoteEvent(), TEST_PROFILE);
    expect(withBurst.bufferSourcesCreated).toHaveLength(1);

    const withoutBurst = createRecordingAudioContext();
    schedulePluckedStringVoice(withoutBurst, makeNoteEvent(), { ...TEST_PROFILE, includePluckNoiseBurst: false });
    expect(withoutBurst.bufferSourcesCreated).toHaveLength(0);
  });

  it('scales the overall note gain by velocity, clamped into its floor/ceiling range', () => {
    const quiet = createRecordingAudioContext();
    schedulePluckedStringVoice(quiet, makeNoteEvent({ velocity: 1 }), TEST_PROFILE);
    const quietNoteGainLog = quiet.gainLogsByOscillatorIndex[0]!; // noteGain is the first createGain() call

    const loud = createRecordingAudioContext();
    schedulePluckedStringVoice(loud, makeNoteEvent({ velocity: 127 }), TEST_PROFILE);
    const loudNoteGainLog = loud.gainLogsByOscillatorIndex[0]!;

    expect(quietNoteGainLog[0]!.value).toBeLessThan(loudNoteGainLog[0]!.value);
  });
});

describe('createPluckNoiseBurst', () => {
  it('returns null when the profile does not request a noise burst', () => {
    const context = createRecordingAudioContext();
    const burst = createPluckNoiseBurst(context, context.destination, 0, 100, { ...TEST_PROFILE, includePluckNoiseBurst: false });
    expect(burst).toBeNull();
  });

  it('uses a lowpass filter whose cutoff sits above the piano hammer-transient range (brighter pick-noise spectrum)', () => {
    const context = createRecordingAudioContext();
    const burst = createPluckNoiseBurst(context, context.destination, 0, 100, TEST_PROFILE);
    expect(burst).not.toBeNull();
    expect(burst!.cutoffHz).toBeGreaterThan(800);
  });

  it('a brighter profile (higher brightnessMultiplier) gets a higher noise-burst cutoff', () => {
    const context = createRecordingAudioContext();
    const dark = createPluckNoiseBurst(context, context.destination, 0, 100, { ...TEST_PROFILE, brightnessMultiplier: 0.3 });
    const bright = createPluckNoiseBurst(context, context.destination, 0, 100, { ...TEST_PROFILE, brightnessMultiplier: 1.5 });
    expect(bright!.cutoffHz).toBeGreaterThan(dark!.cutoffHz);
  });
});
