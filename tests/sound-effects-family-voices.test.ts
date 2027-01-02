import { describe, expect, it } from 'vitest';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, BiquadFilterNodeLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { InstrumentFamilyVoiceContext } from '../src/instrument-family-voices.ts';
import type { NoteEvent, ParsedSong } from '../src/types.ts';
import {
  APPLAUSE_PROFILE,
  BIRD_TWEET_PROFILE,
  GUITAR_FRET_NOISE_PROFILE,
  GUNSHOT_PROFILE,
  SOUND_EFFECTS_FAMILY_VOICES,
  TELEPHONE_RING_PROFILE,
  applauseVoice,
  birdTweetVoice,
  gunshotVoice,
  helicopterVoice,
  scheduleApplauseVoice,
  scheduleBirdTweetVoice,
  scheduleGuitarFretNoiseVoice,
  scheduleGunshotVoice,
  scheduleHelicopterVoice,
  scheduleSeashoreVoice,
  scheduleTelephoneRingVoice,
  seashoreVoice,
  telephoneRingVoice,
} from '../src/sound-effects-family-voices.ts';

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
  const gainNodesCreated: (GainNodeLike & { gain: AudioParamLike & { __calls: { value: number }[] } })[] = [];
  const biquadFiltersCreated: (BiquadFilterNodeLike & { frequency: AudioParamLike & { __calls: { value: number }[] } })[] = [];
  const bufferSourceCount = { value: 0 };

  const context: AudioContextLike & {
    oscillatorFrequencies: number[];
    gainNodesCreated: typeof gainNodesCreated;
    biquadFiltersCreated: typeof biquadFiltersCreated;
    bufferSourceCount: typeof bufferSourceCount;
  } = {
    currentTime: 0,
    sampleRate: 44100,
    destination: createNode(),
    oscillatorFrequencies,
    gainNodesCreated,
    biquadFiltersCreated,
    bufferSourceCount,
    createGain(): GainNodeLike {
      const gain = { ...createNode(), gain: createRecordingAudioParam(1) as AudioParamLike & { __calls: { value: number }[] } };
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
      const filter = {
        ...createNode(),
        type: 'peaking',
        frequency: createRecordingAudioParam(350) as AudioParamLike & { __calls: { value: number }[] },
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
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 120,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 0.4,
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

describe('GM program range coverage (Sound Effects family, 120-127)', () => {
  it('covers exactly one handler per program 120-127', () => {
    const programs = SOUND_EFFECTS_FAMILY_VOICES.map((h) => h.programRange[0]);
    expect(programs).toEqual([120, 121, 122, 123, 124, 125, 126, 127]);
    for (const h of SOUND_EFFECTS_FAMILY_VOICES) expect(h.programRange[0]).toBe(h.programRange[1]);
  });
});

describe('Guitar Fret Noise (120): bandpass-swept noise burst', () => {
  it('sweeps the bandpass filter frequency upward across the burst', () => {
    const context = createAudioContext();
    scheduleGuitarFretNoiseVoice(context, makeNoteEvent({ program: 120 }), GUITAR_FRET_NOISE_PROFILE);
    expect(context.bufferSourceCount.value).toBe(1);
    const filter = context.biquadFiltersCreated[0]!;
    expect(filter.type).toBe('bandpass');
    const calls = filter.frequency.__calls;
    expect(calls[calls.length - 1]!.value).toBeGreaterThan(calls[0]!.value);
  });
});

describe('Seashore (122): filtered noise with a slow amplitude swell', () => {
  it('produces many gain ramp points across the note (the wave-swell LFO approximation)', () => {
    const context = createAudioContext();
    scheduleSeashoreVoice(context, makeNoteEvent({ program: 122, duration: 5 }));
    expect(context.bufferSourceCount.value).toBe(1);
    const gain = context.gainNodesCreated[context.gainNodesCreated.length - 1]!;
    expect(gain.gain.__calls.length).toBeGreaterThan(3);
  });
});

describe('Bird Tweet (123): fast FM sine chirps, genuinely pitched', () => {
  it('schedules multiple short chirp oscillators with a fast frequency sweep each', () => {
    const context = createAudioContext();
    scheduleBirdTweetVoice(context, makeNoteEvent({ program: 123, note: 72 }), BIRD_TWEET_PROFILE);
    expect(context.oscillatorFrequencies.length).toBe(BIRD_TWEET_PROFILE.chirpCount);
  });

  it('does not throw via the registry handler', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 123, note: 72 });
    expect(() => birdTweetVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });
});

describe('Telephone Ring (124): two fixed sine tones, NOT note-pitch-tracking', () => {
  it('always schedules exactly the 440Hz and 480Hz North American ring tones regardless of event.note', () => {
    const lowContext = createAudioContext();
    const highContext = createAudioContext();
    scheduleTelephoneRingVoice(lowContext, makeNoteEvent({ note: 36 }), TELEPHONE_RING_PROFILE);
    scheduleTelephoneRingVoice(highContext, makeNoteEvent({ note: 96 }), TELEPHONE_RING_PROFILE);
    expect(lowContext.oscillatorFrequencies.sort((a, b) => a - b)).toEqual([440, 480]);
    expect(highContext.oscillatorFrequencies.sort((a, b) => a - b)).toEqual([440, 480]);
  });

  it('gates the tone on/off in a 2s-on/4s-off cadence', () => {
    const context = createAudioContext();
    scheduleTelephoneRingVoice(context, makeNoteEvent({ duration: 7 }), TELEPHONE_RING_PROFILE);
    const gain = context.gainNodesCreated[0]!;
    // Expect at least 2 "on" bursts worth of ramp points within a 7s note.
    expect(gain.gain.__calls.length).toBeGreaterThan(4);
  });

  it('does not throw via the registry handler', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 124 });
    expect(() => telephoneRingVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });
});

describe('Helicopter (125): rotor-chop rhythmic amplitude modulation', () => {
  it('produces many alternating gain ramp points (the chop) across the note', () => {
    const context = createAudioContext();
    scheduleHelicopterVoice(context, makeNoteEvent({ program: 125, duration: 1 }));
    const gain = context.gainNodesCreated[context.gainNodesCreated.length - 1]!;
    expect(gain.gain.__calls.length).toBeGreaterThan(8);
  });

  it('does not throw via the registry handler', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 125 });
    expect(() => helicopterVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });
});

describe('Applause (126): dense, randomized overlapping noise clicks', () => {
  it('schedules clapCount independent noise-burst sources', () => {
    const context = createAudioContext();
    scheduleApplauseVoice(context, makeNoteEvent({ program: 126 }), APPLAUSE_PROFILE);
    expect(context.bufferSourceCount.value).toBe(APPLAUSE_PROFILE.clapCount);
  });

  it('does not throw via the registry handler', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 126 });
    expect(() => applauseVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });
});

describe('Gunshot (127): single impulsive transient with fast attack/exponential decay', () => {
  it('schedules exactly one noise source with an essentially-instant attack', () => {
    const context = createAudioContext();
    scheduleGunshotVoice(context, makeNoteEvent({ program: 127 }), GUNSHOT_PROFILE);
    expect(context.bufferSourceCount.value).toBe(1);
    const gain = context.gainNodesCreated[context.gainNodesCreated.length - 1]!;
    // First call sets the peak immediately (no ramp-up), second decays.
    expect(gain.gain.__calls.length).toBe(2);
    expect(gain.gain.__calls[1]!.value).toBeLessThan(gain.gain.__calls[0]!.value);
  });

  it('does not throw via the registry handler', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 127 });
    expect(() => gunshotVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });
});

describe('Seashore / Guitar Fret Noise registry handlers do not throw', () => {
  it('seashoreVoice.schedule', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 122 });
    expect(() => seashoreVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });
});
