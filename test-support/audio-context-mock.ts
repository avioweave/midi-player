/**
 * A minimal, faithful-enough `AudioContextLike` mock for exercising the
 * real `engine.ts` / `player.ts` scheduling code in plain Node (no browser,
 * no audio hardware). It implements exactly the methods/params that code
 * calls — creating/connecting nodes, setting gain/frequency/Q AudioParams,
 * biquad filters, buffer sources (for the additive piano voice's
 * hammer-strike transient), and start/stop — and records every call so
 * tests can assert on what the engine actually did (nodes created, start
 * times, gain values, which node connects to which) without needing to
 * render real audio.
 */
import type {
  AudioBufferLike,
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
} from '../src/engine.ts';

export interface RecordedCall {
  kind: 'oscillator.start' | 'oscillator.stop' | 'bufferSource.start' | 'bufferSource.stop';
  when: number;
}

export interface RecordedConnection {
  from: AudioNodeLike;
  to: AudioNodeLike;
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

function createNode(connections: RecordedConnection[]): AudioNodeLike {
  return {
    // Regular function (not an arrow) so `this` resolves to whatever
    // object the method is actually called on — important because every
    // concrete node (gain/oscillator/biquad) below is built by spreading
    // this base node's `connect` into a *new* object; closing over the
    // base object here instead of using `this` would record the wrong
    // (never-otherwise-referenced) node identity in `connections`.
    connect(destination: AudioNodeLike) {
      connections.push({ from: this as AudioNodeLike, to: destination });
      return destination;
    },
  };
}

export interface MockAudioContext extends AudioContextLike {
  currentTime: number;
  calls: RecordedCall[];
  connections: RecordedConnection[];
  oscillatorsCreated: number;
  gainNodesCreated: number;
  bufferSourcesCreated: number;
  biquadFiltersCreated: number;
}

export function createMockAudioContext(): MockAudioContext {
  const calls: RecordedCall[] = [];
  const connections: RecordedConnection[] = [];
  const context: MockAudioContext = {
    currentTime: 0,
    sampleRate: 44100,
    destination: createNode(connections),
    calls,
    connections,
    oscillatorsCreated: 0,
    gainNodesCreated: 0,
    bufferSourcesCreated: 0,
    biquadFiltersCreated: 0,
    createGain(): GainNodeLike {
      context.gainNodesCreated += 1;
      return { ...createNode(connections), gain: createAudioParam(1) };
    },
    createOscillator(): OscillatorNodeLike {
      context.oscillatorsCreated += 1;
      const node: OscillatorNodeLike = {
        ...createNode(connections),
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
    createBuffer(numberOfChannels: number, length: number, sampleRate: number): AudioBufferLike {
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
    createBufferSource(): AudioBufferSourceNodeLike {
      context.bufferSourcesCreated += 1;
      return {
        ...createNode(connections),
        buffer: null,
        start(when = 0) {
          calls.push({ kind: 'bufferSource.start', when });
        },
        stop(when = 0) {
          calls.push({ kind: 'bufferSource.stop', when });
        },
      };
    },
    createBiquadFilter(): BiquadFilterNodeLike {
      context.biquadFiltersCreated += 1;
      return {
        ...createNode(connections),
        type: 'peaking',
        frequency: createAudioParam(1000),
        Q: createAudioParam(1),
        gain: createAudioParam(0),
      };
    },
  };
  return context;
}
