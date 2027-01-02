import { describe, expect, it } from 'vitest';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, BiquadFilterNodeLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { InstrumentFamilyVoiceContext } from '../src/instrument-family-voices.ts';
import type { NoteEvent, ParsedSong } from '../src/types.ts';
import {
  ACOUSTIC_GUITAR_NYLON_PROFILE,
  ACOUSTIC_GUITAR_STEEL_PROFILE,
  ELECTRIC_BASS_FINGER_PROFILE,
  ELECTRIC_BASS_PICK_PROFILE,
  ELECTRIC_GUITAR_CLEAN_PROFILE,
  ELECTRIC_GUITAR_MUTED_PROFILE,
  FRETLESS_BASS_PROFILE,
  GUITAR_BASS_VOICES,
  acousticGuitarVoice,
  electricBassVoice,
  electricGuitarCleanVoice,
} from '../src/guitar-bass-voices.ts';

function createNode(): AudioNodeLike {
  return { connect: (destination) => destination };
}

function createRecordingAudioParam(initial: number): AudioParamLike {
  const param: AudioParamLike = {
    value: initial,
    setValueAtTime(value) {
      param.value = value;
      return param;
    },
    linearRampToValueAtTime(value) {
      param.value = value;
      return param;
    },
    exponentialRampToValueAtTime(value) {
      param.value = value;
      return param;
    },
  };
  return param;
}

function createAudioContext() {
  const oscillatorFrequencies: number[] = [];
  const biquadFiltersCreated: BiquadFilterNodeLike[] = [];
  const bufferSourceCount = { value: 0 };

  const context: AudioContextLike & { oscillatorFrequencies: number[]; biquadFiltersCreated: BiquadFilterNodeLike[]; bufferSourceCount: typeof bufferSourceCount } = {
    currentTime: 0,
    sampleRate: 44100,
    destination: createNode(),
    oscillatorFrequencies,
    biquadFiltersCreated,
    bufferSourceCount,
    createGain(): GainNodeLike {
      return { ...createNode(), gain: createRecordingAudioParam(1) };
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
      return {
        ...createNode(),
        type: 'sine',
        frequency: wrapped,
        onended: null,
        start() {},
        stop() {},
      };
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
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 25,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 1,
    ...overrides,
  };
}

function makeEmptySong(): ParsedSong {
  return {
    format: 1,
    trackCount: 1,
    division: 480,
    duration: 1,
    events: [],
    infoEvents: [],
    trackSummaries: [],
    textMetadata: { copyright: [], text: [], instrument: [] },
    tempoMap: [],
  };
}

function makeContext(): InstrumentFamilyVoiceContext {
  return {
    song: makeEmptySong(),
    trackSoundMap: {},
    profile: 'gm',
    startAt: 0,
  };
}

describe('GM program range coverage', () => {
  it('acousticGuitarVoice covers exactly GM 24-25 (nylon, steel)', () => {
    expect(acousticGuitarVoice.programRange).toEqual([24, 25]);
  });

  it('electricGuitarCleanVoice covers exactly GM 27-28 (clean, muted) -- skipping 26 (jazz)', () => {
    expect(electricGuitarCleanVoice.programRange).toEqual([27, 28]);
  });

  it('electricBassVoice covers exactly GM 33-35 (finger, pick, fretless)', () => {
    expect(electricBassVoice.programRange).toEqual([33, 35]);
  });

  it('GUITAR_BASS_VOICES exposes all three handlers', () => {
    expect(GUITAR_BASS_VOICES).toHaveLength(3);
    expect(GUITAR_BASS_VOICES).toContain(acousticGuitarVoice);
    expect(GUITAR_BASS_VOICES).toContain(electricGuitarCleanVoice);
    expect(GUITAR_BASS_VOICES).toContain(electricBassVoice);
  });
});

describe('acousticGuitarVoice.schedule', () => {
  it('program 24 (nylon) gets a softer/darker profile than program 25 (steel)', () => {
    expect(ACOUSTIC_GUITAR_NYLON_PROFILE.brightnessMultiplier).toBeLessThan(ACOUSTIC_GUITAR_STEEL_PROFILE.brightnessMultiplier);
  });

  it('schedules partialCount oscillators and a body-resonance filter for a nylon note (program 24)', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 24, note: 60, start: 0, duration: 1 });
    const voiceContext = makeContext();
    acousticGuitarVoice.schedule(context, event, event, { mode: 'silent' }, voiceContext, new Map());

    expect(context.oscillatorFrequencies).toHaveLength(ACOUSTIC_GUITAR_NYLON_PROFILE.partialCount);
    // Nylon also gets a pluck noise-burst lowpass filter, so two biquad
    // filters total: body resonance (peaking) first, noise burst second.
    expect(context.biquadFiltersCreated).toHaveLength(2);
    expect(context.biquadFiltersCreated[0]!.type).toBe('peaking');
  });

  it('schedules a brighter-sounding note for steel (program 25) than nylon (program 24)', () => {
    const steelContext = createAudioContext();
    acousticGuitarVoice.schedule(
      steelContext,
      makeNoteEvent({ program: 25 }),
      makeNoteEvent({ program: 25 }),
      { mode: 'silent' },
      makeContext(),
      new Map()
    );
    expect(steelContext.biquadFiltersCreated[0]!.frequency.value).toBe(ACOUSTIC_GUITAR_STEEL_PROFILE.bodyResonance!.frequencyHz);

    const nylonContext = createAudioContext();
    acousticGuitarVoice.schedule(
      nylonContext,
      makeNoteEvent({ program: 24 }),
      makeNoteEvent({ program: 24 }),
      { mode: 'silent' },
      makeContext(),
      new Map()
    );
    expect(nylonContext.biquadFiltersCreated[0]!.frequency.value).toBe(ACOUSTIC_GUITAR_NYLON_PROFILE.bodyResonance!.frequencyHz);
  });
});

describe('electricGuitarCleanVoice.schedule', () => {
  it('program 27 (clean) and 28 (muted) both get NO body-resonance filter (solid body)', () => {
    expect(ELECTRIC_GUITAR_CLEAN_PROFILE.bodyResonance).toBeNull();
    expect(ELECTRIC_GUITAR_MUTED_PROFILE.bodyResonance).toBeNull();

    const cleanContext = createAudioContext();
    electricGuitarCleanVoice.schedule(
      cleanContext,
      makeNoteEvent({ program: 27 }),
      makeNoteEvent({ program: 27 }),
      { mode: 'silent' },
      makeContext(),
      new Map()
    );
    // Clean still gets a pluck noise-burst lowpass filter (a different
    // biquad use than body resonance); zero PEAKING filters specifically
    // is the actual "no body resonance" assertion.
    expect(cleanContext.biquadFiltersCreated.filter((filter) => filter.type === 'peaking')).toHaveLength(0);
  });

  it('muted (28) decays much faster than clean (27)', () => {
    expect(ELECTRIC_GUITAR_MUTED_PROFILE.fundamentalDecaySeconds).toBeLessThan(ELECTRIC_GUITAR_CLEAN_PROFILE.fundamentalDecaySeconds);
  });

  it('electric guitar clean sustains LONGER than the acoustic steel profile (no soundboard radiating energy away)', () => {
    expect(ELECTRIC_GUITAR_CLEAN_PROFILE.fundamentalDecaySeconds).toBeGreaterThan(ACOUSTIC_GUITAR_STEEL_PROFILE.fundamentalDecaySeconds);
  });
});

describe('electricBassVoice.schedule', () => {
  it('pick bass (34) is brighter than finger bass (33): higher brightnessMultiplier and a pluck noise burst', () => {
    expect(ELECTRIC_BASS_PICK_PROFILE.brightnessMultiplier).toBeGreaterThan(ELECTRIC_BASS_FINGER_PROFILE.brightnessMultiplier);
    expect(ELECTRIC_BASS_PICK_PROFILE.includePluckNoiseBurst).toBe(true);
    expect(ELECTRIC_BASS_FINGER_PROFILE.includePluckNoiseBurst).toBe(false);
  });

  it('pick bass has a faster attack than finger bass', () => {
    expect(ELECTRIC_BASS_PICK_PROFILE.attackSeconds).toBeLessThan(ELECTRIC_BASS_FINGER_PROFILE.attackSeconds);
  });

  it('fretless bass (35) resolves to its own darker profile, distinct from pick/finger', () => {
    const context = createAudioContext();
    electricBassVoice.schedule(
      context,
      makeNoteEvent({ program: 35, note: 40 }),
      makeNoteEvent({ program: 35, note: 40 }),
      { mode: 'silent' },
      makeContext(),
      new Map()
    );
    expect(context.oscillatorFrequencies).toHaveLength(FRETLESS_BASS_PROFILE.partialCount);
  });

  it('none of the electric-bass variants use body resonance (no acoustic solid body)', () => {
    expect(ELECTRIC_BASS_FINGER_PROFILE.bodyResonance).toBeNull();
    expect(ELECTRIC_BASS_PICK_PROFILE.bodyResonance).toBeNull();
    expect(FRETLESS_BASS_PROFILE.bodyResonance).toBeNull();
  });

  it('schedules the correct note frequency for each partial of a bass note', () => {
    const context = createAudioContext();
    // note 40 = E2, ~82.41Hz
    electricBassVoice.schedule(
      context,
      makeNoteEvent({ program: 34, note: 40, start: 0, duration: 1 }),
      makeNoteEvent({ program: 34, note: 40, start: 0, duration: 1 }),
      { mode: 'silent' },
      makeContext(),
      new Map()
    );
    expect(context.oscillatorFrequencies[0]).toBeCloseTo(82.41, 1);
    expect(context.oscillatorFrequencies[1]).toBeCloseTo(82.41 * 2, 1);
  });
});
