/**
 * A minimal, faithful-enough `AudioContextLike` mock for exercising the
 * real `engine.ts` scheduling code in plain Node (no browser, no audio
 * hardware). It implements exactly the methods/params `engine.ts` calls —
 * creating/connecting nodes, setting gain/frequency AudioParams, and
 * start/stop — and records every call so tests can assert on what the
 * engine actually did (nodes created, start times, gain values) without
 * needing to render real audio. There is no buffer-source mock: the
 * engine only ever creates oscillator voices.
 */
import type {
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  GainNodeLike,
  OscillatorNodeLike,
} from '../src/engine.ts';

export interface RecordedCall {
  kind: 'oscillator.start' | 'oscillator.stop';
  when: number;
}

function createAudioParam(initial: number): AudioParamLike {
  const param: AudioParamLike = {
    value: initial,
    setValueAtTime(value, _time) {
      param.value = value;
      return param;
    },
    linearRampToValueAtTime(value, _time) {
      param.value = value;
      return param;
    },
    exponentialRampToValueAtTime(value, _time) {
      param.value = value;
      return param;
    },
  };
  return param;
}

function createNode(): AudioNodeLike {
  return {
    connect(destination) {
      return destination;
    },
  };
}

export interface MockAudioContext extends AudioContextLike {
  currentTime: number;
  calls: RecordedCall[];
  oscillatorsCreated: number;
  gainNodesCreated: number;
}

export function createMockAudioContext(): MockAudioContext {
  const calls: RecordedCall[] = [];
  const context: MockAudioContext = {
    currentTime: 0,
    destination: createNode(),
    calls,
    oscillatorsCreated: 0,
    gainNodesCreated: 0,
    createGain(): GainNodeLike {
      context.gainNodesCreated += 1;
      return { ...createNode(), gain: createAudioParam(1) };
    },
    createOscillator(): OscillatorNodeLike {
      context.oscillatorsCreated += 1;
      const node: OscillatorNodeLike = {
        ...createNode(),
        type: 'sine',
        frequency: createAudioParam(440),
        onended: null,
        start(when = 0) {
          calls.push({ kind: 'oscillator.start', when });
        },
        stop(when = 0) {
          calls.push({ kind: 'oscillator.stop', when });
        },
      };
      return node;
    },
  };
  return context;
}
