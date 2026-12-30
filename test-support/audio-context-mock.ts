/**
 * A minimal, faithful-enough `AudioContextLike` mock for exercising the
 * real `engine.ts` scheduling code in plain Node (no browser, no audio
 * hardware). It implements exactly the methods/params `engine.ts` calls —
 * creating/connecting nodes, setting gain/playbackRate/frequency
 * AudioParams, and start/stop — and records every call so tests can
 * assert on what the engine actually did (nodes created, start times,
 * gain values) without needing to render real audio.
 */
import type {
  AudioBufferLike,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  BufferSourceNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
} from '../src/engine.ts';

export interface RecordedCall {
  kind: 'bufferSource.start' | 'bufferSource.stop' | 'oscillator.start' | 'oscillator.stop';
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
  bufferSourcesCreated: number;
  oscillatorsCreated: number;
  gainNodesCreated: number;
}

export function createMockAudioContext(): MockAudioContext {
  const calls: RecordedCall[] = [];
  const context: MockAudioContext = {
    currentTime: 0,
    destination: createNode(),
    calls,
    bufferSourcesCreated: 0,
    oscillatorsCreated: 0,
    gainNodesCreated: 0,
    createGain(): GainNodeLike {
      context.gainNodesCreated += 1;
      return { ...createNode(), gain: createAudioParam(1) };
    },
    createBufferSource(): BufferSourceNodeLike {
      context.bufferSourcesCreated += 1;
      const node: BufferSourceNodeLike = {
        ...createNode(),
        buffer: null,
        playbackRate: createAudioParam(1),
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        onended: null,
        start(when = 0) {
          calls.push({ kind: 'bufferSource.start', when });
        },
        stop(when = 0) {
          calls.push({ kind: 'bufferSource.stop', when });
        },
      };
      return node;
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

/** A fake decoded sample buffer — only `duration` matters to `engine.ts`. */
export function createMockAudioBuffer(durationSeconds: number): AudioBufferLike {
  return { duration: durationSeconds };
}
