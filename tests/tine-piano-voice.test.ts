import { describe, expect, it } from 'vitest';
import { createMockAudioContext } from '../test-support/audio-context-mock.ts';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { NoteEvent } from '../src/types.ts';
import {
  CANTILEVER_OVERTONE_RATIOS,
  RHODES_PROFILE,
  WURLITZER_PROFILE,
  electricPiano1Voice,
  electricPiano2Voice,
  scheduleTineVoice,
  tineVelocityBoost,
} from '../src/tine-piano-voice.ts';

/** Local recording mock (same pattern as tests/piano-acoustic-voice.test.ts):
 * records every gain-automation call with its value/time so tests can
 * inspect the PEAK scheduled value of a partial, not just whatever the
 * final decayed value happens to be. */
interface RecordedGainCall {
  kind: 'setValueAtTime' | 'linearRampToValueAtTime' | 'exponentialRampToValueAtTime';
  value: number;
  time: number;
}

function createRecordingAudioParam(initial: number, log: RecordedGainCall[]): AudioParamLike {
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

function createRecordingAudioContext() {
  const gainLogsByNode = new Map<GainNodeLike, RecordedGainCall[]>();
  const context: AudioContextLike & { gainLogsByNode: typeof gainLogsByNode } = {
    currentTime: 0,
    sampleRate: 44100,
    destination: createNode(),
    gainLogsByNode,
    createGain(): GainNodeLike {
      const log: RecordedGainCall[] = [];
      const node: GainNodeLike = { ...createNode(), gain: createRecordingAudioParam(1, log) };
      gainLogsByNode.set(node, log);
      return node;
    },
    createOscillator(): OscillatorNodeLike {
      return {
        ...createNode(),
        type: 'sine',
        frequency: createRecordingAudioParam(440, []),
        onended: null,
        start() {},
        stop() {},
      };
    },
    createBuffer(numberOfChannels, length, sampleRate) {
      const channels: Float32Array[] = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
      return { numberOfChannels, length, sampleRate, getChannelData: (channel: number) => channels[channel]! };
    },
    createBufferSource() {
      return { ...createNode(), buffer: null, start() {}, stop() {} };
    },
    createBiquadFilter() {
      return {
        ...createNode(),
        type: 'lowpass',
        frequency: createRecordingAudioParam(350, []),
        Q: createRecordingAudioParam(1, []),
        gain: createRecordingAudioParam(0, []),
      };
    },
  };
  return context;
}

function makeNoteEvent(overrides: Partial<NoteEvent> = {}): NoteEvent {
  return {
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 4,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 1,
    ...overrides,
  };
}

describe('cantilever beam overtone ratios (public-domain beam physics)', () => {
  it('are inharmonic -- not integer multiples of the fundamental', () => {
    expect(CANTILEVER_OVERTONE_RATIOS[0]).toBe(1);
    expect(CANTILEVER_OVERTONE_RATIOS[1]).toBeCloseTo(6.267, 2);
    expect(Number.isInteger(CANTILEVER_OVERTONE_RATIOS[1])).toBe(false);
  });
});

describe('tineVelocityBoost', () => {
  it('increases with velocity, clamped to 0..1', () => {
    expect(tineVelocityBoost(120)).toBeGreaterThan(tineVelocityBoost(30));
    expect(tineVelocityBoost(0)).toBe(0);
    expect(tineVelocityBoost(200)).toBe(1);
  });
});

describe('scheduleTineVoice: Rhodes (EP1) vs Wurlitzer (EP2) are physically distinct', () => {
  it('Rhodes partials include the cantilever bark ratio and a 2nd-harmonic pickup-voicing partial', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleTineVoice(audioContext, makeNoteEvent(), RHODES_PROFILE);
    const ratios = voice.oscillators.map((osc) => osc.partialRatio);
    expect(ratios).toContain(1);
    expect(ratios).toContain(2);
    expect(ratios.some((ratio) => Math.abs(ratio - 6.267) < 0.01)).toBe(true);
  });

  it('Wurlitzer partials are odd-harmonic biased (3rd and 5th), not the Rhodes 2nd-harmonic coloration', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleTineVoice(audioContext, makeNoteEvent(), WURLITZER_PROFILE);
    const ratios = voice.oscillators.map((osc) => osc.partialRatio);
    expect(ratios).toContain(3);
    expect(ratios).toContain(5);
    expect(ratios).not.toContain(2);
  });

  it('Rhodes sustains longer than Wurlitzer (bell-like tine vs. buzzier/faster-decaying reed)', () => {
    expect(RHODES_PROFILE.releaseTailSeconds).toBeGreaterThan(WURLITZER_PROFILE.releaseTailSeconds);
    const rhodesFundamental = RHODES_PROFILE.partials.find((p) => p.ratio === 1)!;
    const wurlitzerFundamental = WURLITZER_PROFILE.partials.find((p) => p.ratio === 1)!;
    expect(rhodesFundamental.decaySeconds).toBeGreaterThan(wurlitzerFundamental.decaySeconds);
  });

  it('frequencies are set from the cantilever ratio times the MIDI fundamental, not integer harmonics for the bark', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleTineVoice(audioContext, makeNoteEvent({ note: 69 }), RHODES_PROFILE); // A4 = 440Hz
    const bark = voice.oscillators.find((osc) => Math.abs(osc.partialRatio - 6.267) < 0.01)!;
    expect(bark.oscillator.frequency.value).toBeCloseTo(440 * 6.267, 0);
  });
});

describe('velocity-sensitive partials (the "bark"/"growl") grow with velocity, beyond plain loudness', () => {
  it('Wurlitzer odd-harmonic partial gain is higher for a hard strike than a soft one, relative to the fundamental', () => {
    const softContext = createRecordingAudioContext();
    const hardContext = createRecordingAudioContext();
    const soft = scheduleTineVoice(softContext, makeNoteEvent({ velocity: 25 }), WURLITZER_PROFILE);
    const hard = scheduleTineVoice(hardContext, makeNoteEvent({ velocity: 120 }), WURLITZER_PROFILE);

    // Read the PEAK (post-attack-ramp) gain each oscillator's gain node
    // was scheduled to -- the node's final `.value` reflects the last
    // scheduled call (the release decay target), so the actual peak has
    // to come from the recorded automation log's own
    // `linearRampToValueAtTime` call instead.
    function peakGainFor(voice: typeof soft, context: typeof softContext, ratio: number): number {
      const osc = voice.oscillators.find((o) => o.partialRatio === ratio)!;
      const log = context.gainLogsByNode.get(osc.gain)!;
      return log.find((call) => call.kind === 'linearRampToValueAtTime')!.value;
    }

    const softThird = peakGainFor(soft, softContext, 3);
    const hardThird = peakGainFor(hard, hardContext, 3);
    const softFundamental = peakGainFor(soft, softContext, 1);
    const hardFundamental = peakGainFor(hard, hardContext, 1);

    expect(hardThird / hardFundamental).toBeGreaterThan(softThird / softFundamental);
  });
});

describe('electricPiano1Voice / electricPiano2Voice handlers (InstrumentFamilyVoiceHandler shape)', () => {
  it('cover exactly GM program 4 and 5 respectively, disjoint ranges', () => {
    expect(electricPiano1Voice.programRange).toEqual([4, 4]);
    expect(electricPiano2Voice.programRange).toEqual([5, 5]);
  });

  it('schedule() returns a ScheduledVoice with a null oscillator source and a populated gainNode', () => {
    const audioContext = createMockAudioContext();
    const event = makeNoteEvent({ program: 4 });
    const voice = electricPiano1Voice.schedule(
      audioContext,
      event,
      event,
      { mode: 'wave', waveform: 'sine', frequencyHz: 261.6, baseGain: 0.2 },
      { song: { format: 1, trackCount: 1, division: 480, duration: 1, events: [], infoEvents: [], trackSummaries: [], textMetadata: { copyright: [], text: [], instrument: [] }, tempoMap: [] }, trackSoundMap: {}, profile: 'gm', startAt: 0 },
      new Map()
    );
    expect(voice.source).toBeNull();
    expect(voice.gainNode).toBeDefined();
    expect(voice.stopTime).toBeGreaterThan(voice.startTime);
  });
});
