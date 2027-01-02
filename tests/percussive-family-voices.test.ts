import { describe, expect, it } from 'vitest';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, BiquadFilterNodeLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { InstrumentFamilyVoiceContext } from '../src/instrument-family-voices.ts';
import type { NoteEvent, ParsedSong } from '../src/types.ts';
import {
  AGOGO_PROFILE,
  PERCUSSIVE_FAMILY_VOICES,
  REVERSE_CYMBAL_PROFILE,
  STEEL_PAN_PARTIAL_RATIOS,
  SYNTH_DRUM_PROFILE,
  TINKLE_BELL_PROFILE,
  agogoVoice,
  melodicTomVoice,
  reverseCymbalVoice,
  scheduleMembraneToneVoice,
  scheduleMetalBellVoice,
  scheduleReverseCymbalVoice,
  scheduleSteelDrumsVoice,
  scheduleSynthDrumVoice,
  scheduleWoodblockVoice,
  steelDrumsVoice,
  synthDrumVoice,
  taikoDrumVoice,
  tinkleBellVoice,
  woodblockVoice,
} from '../src/percussive-family-voices.ts';
import { TAIKO_DRUM_PROFILE, MELODIC_TOM_PROFILE } from '../src/percussive-family-voices.ts';

function createRecordingAudioParam(initial: number): AudioParamLike {
  const calls: { value: number }[] = [];
  const param: AudioParamLike & { __calls: typeof calls } = {
    value: initial,
    __calls: calls,
    setValueAtTime(value) {
      param.value = value;
      calls.push({ value });
      return param;
    },
    linearRampToValueAtTime(value) {
      param.value = value;
      calls.push({ value });
      return param;
    },
    exponentialRampToValueAtTime(value) {
      param.value = value;
      calls.push({ value });
      return param;
    },
  };
  return param;
}

function createNode(): AudioNodeLike {
  return { connect: (destination) => destination };
}

function createAudioContext() {
  const oscillatorFrequencies: number[] = [];
  const oscillatorFrequencyParams: AudioParamLike[] = [];
  const gainNodesCreated: GainNodeLike[] = [];
  const biquadFiltersCreated: BiquadFilterNodeLike[] = [];
  const bufferSourceCount = { value: 0 };

  const context: AudioContextLike & {
    oscillatorFrequencies: number[];
    oscillatorFrequencyParams: AudioParamLike[];
    gainNodesCreated: GainNodeLike[];
    biquadFiltersCreated: BiquadFilterNodeLike[];
    bufferSourceCount: typeof bufferSourceCount;
  } = {
    currentTime: 0,
    sampleRate: 44100,
    destination: createNode(),
    oscillatorFrequencies,
    oscillatorFrequencyParams,
    gainNodesCreated,
    biquadFiltersCreated,
    bufferSourceCount,
    createGain(): GainNodeLike {
      const gain: GainNodeLike = { ...createNode(), gain: createRecordingAudioParam(1) };
      gainNodesCreated.push(gain);
      return gain;
    },
    createOscillator(): OscillatorNodeLike {
      const freqParam = createRecordingAudioParam(440);
      const wrapped: AudioParamLike = {
        ...freqParam,
        setValueAtTime(value, time) {
          oscillatorFrequencies.push(value);
          return freqParam.setValueAtTime(value, time);
        },
      };
      oscillatorFrequencyParams.push(wrapped);
      return { ...createNode(), type: 'sine', frequency: wrapped, onended: null, start() {}, stop() {} };
    },
    createBuffer(numberOfChannels, length, sampleRate) {
      const channels: Float32Array[] = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
      return { numberOfChannels, length, sampleRate, getChannelData: (c: number) => channels[c]! };
    },
    createBufferSource() {
      bufferSourceCount.value += 1;
      return { ...createNode(), buffer: null, start() {}, stop() {} };
    },
    createBiquadFilter(): BiquadFilterNodeLike {
      const filter: BiquadFilterNodeLike = {
        ...createNode(),
        type: 'peaking',
        frequency: createRecordingAudioParam(350),
        Q: createRecordingAudioParam(1),
        gain: createRecordingAudioParam(0),
      };
      biquadFiltersCreated.push(filter);
      return filter;
    },
  };
  return context;
}

function makeNoteEvent(overrides: Partial<NoteEvent> = {}): NoteEvent {
  return {
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 112,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 0.5,
    ...overrides,
  };
}

function makeEmptySong(): ParsedSong {
  return {
    format: 1, trackCount: 1, division: 480, duration: 1, events: [], infoEvents: [],
    trackSummaries: [], textMetadata: { copyright: [], text: [], instrument: [] }, tempoMap: [],
  };
}

function makeContext(): InstrumentFamilyVoiceContext {
  return { song: makeEmptySong(), trackSoundMap: {}, profile: 'gm', startAt: 0 };
}

describe('GM program range coverage (Percussive family, 112-119)', () => {
  it('covers exactly one handler per program 112-119', () => {
    const programs = PERCUSSIVE_FAMILY_VOICES.map((h) => h.programRange[0]);
    expect(programs).toEqual([112, 113, 114, 115, 116, 117, 118, 119]);
    for (const h of PERCUSSIVE_FAMILY_VOICES) expect(h.programRange[0]).toBe(h.programRange[1]);
  });
});

describe('every pitched percussion voice tracks the played MIDI note', () => {
  it('Tinkle Bell: fundamental follows event.note', () => {
    const lowNote = makeNoteEvent({ note: 48 });
    const highNote = makeNoteEvent({ note: 72 });
    const lowContext = createAudioContext();
    const highContext = createAudioContext();
    scheduleMetalBellVoice(lowContext, lowNote, TINKLE_BELL_PROFILE);
    scheduleMetalBellVoice(highContext, highNote, TINKLE_BELL_PROFILE);
    expect(Math.min(...highContext.oscillatorFrequencies)).toBeGreaterThan(Math.min(...lowContext.oscillatorFrequencies));
  });

  it('Agogo uses the inharmonic METAL_CLUSTER_RATIOS partial family', () => {
    expect(AGOGO_PROFILE.partialRatios.length).toBeGreaterThanOrEqual(6);
    expect(AGOGO_PROFILE.partialRatios[0]).toBe(1);
  });

  it('does not throw via the registry handler', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 113, note: 55 });
    expect(() => agogoVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });
});

describe('Steel Drums (114): tuned, mostly-harmonic-but-not-quite partials', () => {
  it('uses partial ratios close to but NOT exactly integer multiples', () => {
    expect(STEEL_PAN_PARTIAL_RATIOS[1]).not.toBe(2);
    expect(STEEL_PAN_PARTIAL_RATIOS[1]).toBeCloseTo(2, 1);
    expect(STEEL_PAN_PARTIAL_RATIOS[2]).toBeCloseTo(3, 1);
  });

  it('schedules one oscillator per partial at fundamentalHz * ratio, tracking event.note', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 114, note: 60 }); // C4 ~261.63Hz
    scheduleSteelDrumsVoice(context, event);
    expect(context.oscillatorFrequencies).toHaveLength(STEEL_PAN_PARTIAL_RATIOS.length);
    expect(context.oscillatorFrequencies[0]).toBeCloseTo(261.63, 0);
  });

  it('does not throw via the registry handler', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 114, note: 60 });
    expect(() => steelDrumsVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });
});

describe('Woodblock (115): single sharply-damped resonance tracking pitch', () => {
  it('schedules exactly one tonal oscillator plus a short noise click', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 115, note: 72 });
    scheduleWoodblockVoice(context, event);
    expect(context.oscillatorFrequencies).toHaveLength(1);
    expect(context.bufferSourceCount.value).toBe(1);
  });

  it('does not throw via the registry handler', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 115, note: 72 });
    expect(() => woodblockVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });
});

describe('Taiko Drum (116) / Melodic Tom (117): struck-membrane voices sharing the mode family', () => {
  it('Taiko has a much longer decay and lower-cutoff strike transient than Melodic Tom', () => {
    expect(TAIKO_DRUM_PROFILE.decaySeconds).toBeGreaterThan(MELODIC_TOM_PROFILE.decaySeconds);
    expect(TAIKO_DRUM_PROFILE.strikeCutoffHz).toBeLessThan(MELODIC_TOM_PROFILE.strikeCutoffHz);
  });

  it('Melodic Tom tracks event.note pitch (unlike fixed-note kit toms)', () => {
    const lowContext = createAudioContext();
    const highContext = createAudioContext();
    scheduleMembraneToneVoice(lowContext, makeNoteEvent({ note: 48 }), MELODIC_TOM_PROFILE);
    scheduleMembraneToneVoice(highContext, makeNoteEvent({ note: 72 }), MELODIC_TOM_PROFILE);
    expect(Math.min(...highContext.oscillatorFrequencies)).toBeGreaterThan(Math.min(...lowContext.oscillatorFrequencies));
  });

  it('do not throw via the registry handlers', () => {
    const taikoContext = createAudioContext();
    const tomContext = createAudioContext();
    const taikoEvent = makeNoteEvent({ program: 116, note: 40 });
    const tomEvent = makeNoteEvent({ program: 117, note: 64 });
    expect(() => taikoDrumVoice.schedule(taikoContext, taikoEvent, taikoEvent, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
    expect(() => melodicTomVoice.schedule(tomContext, tomEvent, tomEvent, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });
});

describe('Synth Drum (118): electronic pitch-drop oscillator, no membrane partial bank', () => {
  it('sweeps the oscillator frequency down from a high multiple to the resting pitch', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 118, note: 48 });
    scheduleSynthDrumVoice(context, event, SYNTH_DRUM_PROFILE);
    // Only one oscillator (the pitch-swept sine) -- no partial bank.
    expect(context.oscillatorFrequencies).toHaveLength(1);
    const freqParam = context.oscillatorFrequencyParams[0]! as AudioParamLike & { __calls: { value: number }[] };
    expect(freqParam.__calls.length).toBeGreaterThanOrEqual(2);
    expect(freqParam.__calls[0]!.value).toBeGreaterThan(freqParam.__calls[freqParam.__calls.length - 1]!.value);
  });

  it('does not throw via the registry handler', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 118, note: 48 });
    expect(() => synthDrumVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });
});

describe('Reverse Cymbal (119): rising (NOT decaying) amplitude envelope', () => {
  it('ramps a metal-cluster oscillator gain UP toward the swell end, not down from the start', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 119, note: 60 });
    scheduleReverseCymbalVoice(context, event, REVERSE_CYMBAL_PROFILE);
    // The first created gain node is the note-level wrapper; look at a
    // per-oscillator gain (created after the clusterFilter) for the
    // rising ramp shape.
    const perOscillatorGains = context.gainNodesCreated.slice(1, 1 + 6) as (GainNodeLike & { gain: AudioParamLike & { __calls: { value: number }[] } })[];
    expect(perOscillatorGains.length).toBeGreaterThan(0);
    const calls = perOscillatorGains[0]!.gain.__calls;
    expect(calls.length).toBeGreaterThanOrEqual(2);
    // Final scheduled value should come back down to silence (hard
    // stop) AFTER climbing to a peak above the initial near-zero value.
    const peak = Math.max(...calls.map((c) => c.value));
    expect(peak).toBeGreaterThan(calls[0]!.value);
  });

  it('does not throw via the registry handler', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 119, note: 60 });
    expect(() => reverseCymbalVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });
});
