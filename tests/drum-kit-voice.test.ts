import { describe, expect, it } from 'vitest';
import type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
} from '../src/engine.ts';
import type { NoteEvent } from '../src/types.ts';
import {
  DRUM_MODEL_DEFS,
  MEMBRANE_MODE_RATIOS,
  METAL_CLUSTER_RATIOS,
  resolveDrumModel,
  scheduleDrumVoice,
  type MembraneModelDefinition,
  type MetalModelDefinition,
} from '../src/drum-kit-voice.ts';

/** Local mock following tests/piano-acoustic-voice.test.ts's pattern:
 * records every scheduled oscillator frequency/gain call and every
 * buffer-source/filter creation, so assertions can inspect the actual
 * Web Audio graph this file builds, not just its return value. */
interface RecordedParamCall {
  kind: 'setValueAtTime' | 'linearRampToValueAtTime' | 'exponentialRampToValueAtTime';
  value: number;
  time: number;
}

function createRecordingAudioParam(initial: number): AudioParamLike & { __log: RecordedParamCall[] } {
  const log: RecordedParamCall[] = [];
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
  const oscillatorsCreated: { type: string; frequency: AudioParamLike & { __log: RecordedParamCall[] }; starts: number[]; stops: number[] }[] = [];
  const biquadFiltersCreated: { type: string; frequency: AudioParamLike & { __log: RecordedParamCall[] } }[] = [];
  const bufferSourcesCreated: { start: number | null; stop: number | null; buffer: unknown }[] = [];

  const context: Omit<AudioContextLike, 'currentTime'> & {
    currentTime: number;
    oscillatorsCreated: typeof oscillatorsCreated;
    biquadFiltersCreated: typeof biquadFiltersCreated;
    bufferSourcesCreated: typeof bufferSourcesCreated;
  } = {
    currentTime: 0,
    sampleRate: 44100,
    destination: createNode(),
    oscillatorsCreated,
    biquadFiltersCreated,
    bufferSourcesCreated,
    createGain(): GainNodeLike {
      return { ...createNode(), gain: createRecordingAudioParam(1) };
    },
    createOscillator(): OscillatorNodeLike {
      const frequency = createRecordingAudioParam(440);
      const record = { type: 'sine', frequency, starts: [] as number[], stops: [] as number[] };
      oscillatorsCreated.push(record);
      return {
        ...createNode(),
        get type() {
          return record.type;
        },
        set type(value: string) {
          record.type = value;
        },
        frequency,
        onended: null,
        start(when = 0) {
          record.starts.push(when);
        },
        stop(when = 0) {
          record.stops.push(when);
        },
      } as OscillatorNodeLike;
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
    createBufferSource(): AudioBufferSourceNodeLike {
      const record = { start: null as number | null, stop: null as number | null, buffer: null as unknown };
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
      const frequency = createRecordingAudioParam(350);
      const record = { type: 'highpass', frequency };
      biquadFiltersCreated.push(record);
      return {
        ...createNode(),
        get type() {
          return record.type;
        },
        set type(value: string) {
          record.type = value;
        },
        frequency,
        Q: createRecordingAudioParam(1),
        gain: createRecordingAudioParam(0),
      } as BiquadFilterNodeLike;
    },
  };
  return context;
}

function makeNoteEvent(overrides: Partial<NoteEvent> = {}): NoteEvent {
  return {
    trackIndex: 0, channel: 9, note: 36, velocity: 100, program: 0,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 0.2,
    ...overrides,
  };
}

describe('resolveDrumModel', () => {
  it('resolves every directly-defined note to itself', () => {
    for (const noteKey of Object.keys(DRUM_MODEL_DEFS)) {
      const note = Number(noteKey);
      expect(resolveDrumModel(note)).toBe(DRUM_MODEL_DEFS[note]);
    }
  });

  it('never returns undefined for any GM percussion note in range', () => {
    for (let note = 27; note <= 87; note += 1) {
      expect(resolveDrumModel(note)).toBeDefined();
    }
  });

  it('maps an undefined note (e.g. hand clap 39) to a sane fallback, not crashing', () => {
    const model = resolveDrumModel(39);
    expect(model).toBeDefined();
    expect(model.kind).toBe('membrane');
  });

  it('maps congas to toms via the fallback map', () => {
    const model = resolveDrumModel(63); // open hi conga -> high tom (50)
    expect(model).toBe(DRUM_MODEL_DEFS[50]);
  });
});

describe('kick drum (35/36): membrane partials + pitch-drop sweep + strike transient', () => {
  it('schedules a bank of sine partials at the circular-membrane Bessel-mode ratios', () => {
    const audioContext = createRecordingAudioContext();
    const event = makeNoteEvent({ note: 36 });
    const voice = scheduleDrumVoice(audioContext, 36, event);

    expect(voice.model.kind).toBe('membrane');
    expect(voice.partialOscillators).toHaveLength(MEMBRANE_MODE_RATIOS.length);
    const model = voice.model as MembraneModelDefinition;

    voice.partialOscillators.forEach((partial, index) => {
      expect(partial.ratio).toBeCloseTo(MEMBRANE_MODE_RATIOS[index]!, 5);
    });

    // Fundamental (ratio 1) partial's resting frequency matches the model.
    const fundamental = voice.partialOscillators.find((p) => p.ratio === 1)!;
    const log = (fundamental.oscillator.frequency as unknown as { __log: RecordedParamCall[] }).__log;
    const lastCall = log[log.length - 1]!;
    expect(lastCall.value).toBeCloseTo(model.fundamentalHz, 5);
  });

  it('sweeps the fundamental DOWN from a higher starting pitch (the kick pitch-drop)', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleDrumVoice(audioContext, 36, makeNoteEvent({ note: 36 }));
    const model = voice.model as MembraneModelDefinition;
    const fundamental = voice.partialOscillators.find((p) => p.ratio === 1)!;
    const log = (fundamental.oscillator.frequency as unknown as { __log: RecordedParamCall[] }).__log;

    const setCall = log.find((c) => c.kind === 'setValueAtTime')!;
    const rampCall = log.find((c) => c.kind === 'exponentialRampToValueAtTime')!;

    expect(setCall.value).toBeGreaterThan(rampCall.value); // starts sharp, drops down
    expect(rampCall.value).toBeCloseTo(model.fundamentalHz, 5); // settles at the model's resting pitch
    expect(rampCall.time).toBeGreaterThan(setCall.time);
  });

  it('includes a lowpass noise-burst strike transient for the beater attack', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleDrumVoice(audioContext, 36, makeNoteEvent({ note: 36 }));
    expect(voice.noiseBurst).not.toBeNull();
    expect(voice.noiseBurst!.filter.type).toBe('lowpass');
    expect(audioContext.bufferSourcesCreated.length).toBeGreaterThan(0);
  });

  it('has a short overall decay (well under a second), not a sustained ring', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleDrumVoice(audioContext, 36, makeNoteEvent({ note: 36 }));
    expect(voice.stopTime - voice.startTime).toBeLessThan(1);
  });
});

describe('snare (38/40): membrane tone PLUS broadband snare-wire noise', () => {
  it('schedules both the membrane partial bank and a highpass snare-wire noise burst', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleDrumVoice(audioContext, 38, makeNoteEvent({ note: 38 }));

    expect(voice.model.kind).toBe('membrane');
    expect(voice.partialOscillators.length).toBeGreaterThan(1);
    expect(voice.noiseBurst).not.toBeNull();
    expect(voice.noiseBurst!.filter.type).toBe('highpass');
  });

  it('the snare-wire noise is louder/more prominent than the kick strike transient (dominant component)', () => {
    const model38 = DRUM_MODEL_DEFS[38] as MembraneModelDefinition;
    expect(model38.snareNoise).toBeDefined();
    expect(model38.snareNoise!.relativeGain).toBeGreaterThan(model38.strikeTransient.relativeGain);
  });

  it('snare has no pitch-drop sweep (unlike the kick)', () => {
    const model38 = DRUM_MODEL_DEFS[38] as MembraneModelDefinition;
    expect(model38.pitchDropStartMultiplier).toBeUndefined();
  });

  it('snare decays much faster than an open hi-hat/cymbal (short, percussive hit)', () => {
    const model38 = DRUM_MODEL_DEFS[38] as MembraneModelDefinition;
    const openHat = DRUM_MODEL_DEFS[46] as MetalModelDefinition;
    expect(model38.decaySeconds).toBeLessThan(openHat.decaySeconds);
  });
});

describe('toms: pitched membrane tones without snare-wire noise', () => {
  it('no tom note has a snareNoise component', () => {
    for (const note of [41, 43, 45, 47, 48, 50]) {
      const model = DRUM_MODEL_DEFS[note] as MembraneModelDefinition;
      expect(model.snareNoise).toBeUndefined();
    }
  });

  it('toms ring longer than the snare', () => {
    const snareDecay = (DRUM_MODEL_DEFS[38] as MembraneModelDefinition).decaySeconds;
    for (const note of [41, 43, 45, 47, 48, 50]) {
      const tomDecay = (DRUM_MODEL_DEFS[note] as MembraneModelDefinition).decaySeconds;
      expect(tomDecay).toBeGreaterThan(snareDecay);
    }
  });

  it('low floor tom is pitched lower than the high tom', () => {
    const lowFloor = DRUM_MODEL_DEFS[41] as MembraneModelDefinition;
    const high = DRUM_MODEL_DEFS[50] as MembraneModelDefinition;
    expect(lowFloor.fundamentalHz).toBeLessThan(high.fundamentalHz);
  });
});

describe('closed hi-hat (42): metal inharmonic cluster, short decay', () => {
  it('schedules an oscillator cluster at the non-integer METAL_CLUSTER_RATIOS', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleDrumVoice(audioContext, 42, makeNoteEvent({ note: 42 }));

    expect(voice.model.kind).toBe('metal');
    expect(voice.partialOscillators).toHaveLength(METAL_CLUSTER_RATIOS.length);
    voice.partialOscillators.forEach((partial, index) => {
      expect(partial.ratio).toBeCloseTo(METAL_CLUSTER_RATIOS[index]!, 5);
    });

    // None of the ratios are simple integers -- proving this is not a
    // harmonic series.
    for (const ratio of METAL_CLUSTER_RATIOS) {
      if (ratio !== 1) expect(Number.isInteger(ratio)).toBe(false);
    }
  });

  it('uses square or sawtooth oscillators (harmonically rich sources for the cluster)', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleDrumVoice(audioContext, 42, makeNoteEvent({ note: 42 }));
    for (const record of audioContext.oscillatorsCreated) {
      expect(['square', 'sawtooth']).toContain(record.type);
    }
  });

  it('is routed through a highpass filter', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleDrumVoice(audioContext, 42, makeNoteEvent({ note: 42 }));
    expect(voice.noiseBurst).not.toBeNull();
    expect(voice.noiseBurst!.filter.type).toBe('highpass');
  });

  it('decays much faster than an open hi-hat', () => {
    const closed = DRUM_MODEL_DEFS[42] as MetalModelDefinition;
    const open = DRUM_MODEL_DEFS[46] as MetalModelDefinition;
    expect(closed.decaySeconds).toBeLessThan(open.decaySeconds);
  });
});

describe('open hi-hat (46): same metal cluster, much longer ring', () => {
  it('has a far longer decay than the closed hat and the pedal hat', () => {
    const open = DRUM_MODEL_DEFS[46] as MetalModelDefinition;
    const closed = DRUM_MODEL_DEFS[42] as MetalModelDefinition;
    const pedal = DRUM_MODEL_DEFS[44] as MetalModelDefinition;
    expect(open.decaySeconds).toBeGreaterThan(closed.decaySeconds * 5);
    expect(open.decaySeconds).toBeGreaterThan(pedal.decaySeconds * 5);
  });

  it('shares the same underlying inharmonic ratio cluster as the closed hat (same physical source)', () => {
    const open = DRUM_MODEL_DEFS[46] as MetalModelDefinition;
    const closed = DRUM_MODEL_DEFS[42] as MetalModelDefinition;
    expect(open.partialRatios).toEqual(closed.partialRatios);
  });
});

describe('pedal hi-hat (44): very short, thuddy', () => {
  it('is the shortest of the three hi-hat variants', () => {
    const pedal = DRUM_MODEL_DEFS[44] as MetalModelDefinition;
    const closed = DRUM_MODEL_DEFS[42] as MetalModelDefinition;
    const open = DRUM_MODEL_DEFS[46] as MetalModelDefinition;
    expect(pedal.decaySeconds).toBeLessThanOrEqual(closed.decaySeconds);
    expect(pedal.decaySeconds).toBeLessThan(open.decaySeconds);
  });

  it('has an extra low-passed "chick" thud the other hi-hat variants do not', () => {
    const pedal = DRUM_MODEL_DEFS[44] as MetalModelDefinition;
    const closed = DRUM_MODEL_DEFS[42] as MetalModelDefinition;
    const open = DRUM_MODEL_DEFS[46] as MetalModelDefinition;
    expect(pedal.pedalThud).toBeDefined();
    expect(closed.pedalThud).toBeUndefined();
    expect(open.pedalThud).toBeUndefined();
  });
});

describe('crash cymbal (49): larger metal plate, dense cluster, long decay', () => {
  it('decays far longer than any hi-hat variant', () => {
    const crash = DRUM_MODEL_DEFS[49] as MetalModelDefinition;
    const closed = DRUM_MODEL_DEFS[42] as MetalModelDefinition;
    expect(crash.decaySeconds).toBeGreaterThan(closed.decaySeconds * 10);
  });

  it('schedules the full inharmonic oscillator cluster through a real Web Audio graph', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleDrumVoice(audioContext, 49, makeNoteEvent({ note: 49 }));
    expect(voice.partialOscillators).toHaveLength(METAL_CLUSTER_RATIOS.length);
    expect(voice.noiseBurst!.filter.type).toBe('highpass');
    // Every oscillator was actually started and will be stopped.
    for (const record of audioContext.oscillatorsCreated) {
      expect(record.starts.length).toBeGreaterThan(0);
      expect(record.stops.length).toBeGreaterThan(0);
    }
  });

  it('ride cymbal (51) rings even longer than crash (49), a real documented ride/crash distinction', () => {
    const crash = DRUM_MODEL_DEFS[49] as MetalModelDefinition;
    const ride = DRUM_MODEL_DEFS[51] as MetalModelDefinition;
    expect(ride.decaySeconds).toBeGreaterThan(crash.decaySeconds);
  });
});

describe('percussion toys (tambourine/cowbell/cabasa/woodblock): lower-priority simpler models', () => {
  it('tambourine (54) is a noise-burst voice with a metallic jingle layer', () => {
    const model = DRUM_MODEL_DEFS[54];
    expect(model.kind).toBe('noise-burst');
    if (model.kind === 'noise-burst') {
      expect(model.metallicPartials).toBeDefined();
    }
  });

  it('cabasa (69) is a short noise-burst shaker with no metallic partials', () => {
    const model = DRUM_MODEL_DEFS[69];
    expect(model.kind).toBe('noise-burst');
    if (model.kind === 'noise-burst') {
      expect(model.metallicPartials).toBeUndefined();
      expect(model.decaySeconds).toBeLessThan(0.3);
    }
  });

  it('woodblock (76) is a wood-body voice: single short high-register resonance', () => {
    const model = DRUM_MODEL_DEFS[76];
    expect(model.kind).toBe('wood');
    if (model.kind === 'wood') {
      expect(model.frequencyHz).toBeGreaterThan(1000);
      expect(model.decaySeconds).toBeLessThan(0.1);
    }
  });

  it('schedules a real noise-burst graph for cabasa end to end', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleDrumVoice(audioContext, 69, makeNoteEvent({ note: 69 }));
    expect(voice.noiseBurst).not.toBeNull();
    expect(audioContext.bufferSourcesCreated.length).toBeGreaterThan(0);
  });
});

describe('velocity/channel-volume scaling applies to drum hits', () => {
  it('a harder hit produces a louder fundamental partial gain than a soft one', () => {
    const audioContext = createRecordingAudioContext();
    const soft = scheduleDrumVoice(audioContext, 38, makeNoteEvent({ note: 38, velocity: 20 }));
    const hard = scheduleDrumVoice(audioContext, 38, makeNoteEvent({ note: 38, velocity: 127 }));

    // Read the PEAK (attack-ramp) gain from the log, not the final `.value`
    // -- by the time scheduling finishes, the decay ramp has already set
    // the param's live value down to its resting floor (0.0001).
    const softLog = (soft.partialOscillators.find((p) => p.ratio === 1)!.gain.gain as unknown as { __log: RecordedParamCall[] }).__log;
    const hardLog = (hard.partialOscillators.find((p) => p.ratio === 1)!.gain.gain as unknown as { __log: RecordedParamCall[] }).__log;
    const softPeak = softLog.find((c) => c.kind === 'linearRampToValueAtTime')!.value;
    const hardPeak = hardLog.find((c) => c.kind === 'linearRampToValueAtTime')!.value;
    expect(hardPeak).toBeGreaterThan(softPeak);
  });
});

describe('scheduleDrumVoice clamps against audioContext.currentTime', () => {
  it('starts at currentTime when event.start is already in the past', () => {
    const audioContext = createRecordingAudioContext();
    audioContext.currentTime = 5;
    const event = makeNoteEvent({ note: 36, start: 1 });

    const voice = scheduleDrumVoice(audioContext, 36, event);
    expect(voice.startTime).toBe(5);
  });

  it('schedules normally when currentTime has not caught up', () => {
    const audioContext = createRecordingAudioContext();
    const event = makeNoteEvent({ note: 36, start: 2 });
    const voice = scheduleDrumVoice(audioContext, 36, event);
    expect(voice.startTime).toBe(2);
  });
});
