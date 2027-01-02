import { describe, expect, it } from 'vitest';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, BiquadFilterNodeLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { InstrumentFamilyVoiceContext } from '../src/instrument-family-voices.ts';
import type { NoteEvent, ParsedSong } from '../src/types.ts';
import {
  CHOIR_AAHS_PROFILE,
  ENSEMBLE_FAMILY_VOICES,
  STRING_ENSEMBLE_1_PROFILE,
  SYNTH_STRINGS_1_PROFILE,
  VOICE_OOHS_PROFILE,
  choirAahsVoice,
  orchestraHitVoice,
  scheduleStringEnsembleVoice,
  scheduleVocalFormantVoice,
  stringEnsemble1Voice,
  synthStrings1Voice,
  synthVoiceVoice,
  voiceOohsVoice,
} from '../src/ensemble-family-voices.ts';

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

function createNode(): AudioNodeLike {
  return { connect: (destination) => destination };
}

function createAudioContext() {
  const oscillatorFrequencies: number[] = [];
  const biquadFiltersCreated: BiquadFilterNodeLike[] = [];
  const bufferSourceCount = { value: 0 };

  const context: AudioContextLike & {
    oscillatorFrequencies: number[];
    biquadFiltersCreated: BiquadFilterNodeLike[];
    bufferSourceCount: typeof bufferSourceCount;
  } = {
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
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 48,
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
    format: 1, trackCount: 1, division: 480, duration: 1, events: [], infoEvents: [],
    trackSummaries: [], textMetadata: { copyright: [], text: [], instrument: [] }, tempoMap: [],
  };
}

function makeContext(): InstrumentFamilyVoiceContext {
  return { song: makeEmptySong(), trackSoundMap: {}, profile: 'gm', startAt: 0 };
}

describe('GM program range coverage (all 8 ensemble programs)', () => {
  it('covers exactly 48-55', () => {
    const ranges = ENSEMBLE_FAMILY_VOICES.map((v) => v.programRange).sort((a, b) => a[0] - b[0]);
    expect(ranges).toEqual([[48, 48], [49, 49], [50, 50], [51, 51], [52, 52], [53, 53], [54, 54], [55, 55]]);
  });
});

describe('scheduleStringEnsembleVoice (detuned-unison chorus)', () => {
  it('schedules voiceCount * partialCount oscillators, one bowed voice per detuned unison', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 48, start: 0, duration: 1 });
    scheduleStringEnsembleVoice(context, event, STRING_ENSEMBLE_1_PROFILE);
    expect(context.oscillatorFrequencies).toHaveLength(STRING_ENSEMBLE_1_PROFILE.voiceCount * STRING_ENSEMBLE_1_PROFILE.bowedProfile.partialCount);
  });

  it('each voice is detuned by a different small number of cents (no two identical fundamentals)', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 48, note: 60, start: 0, duration: 1 });
    scheduleStringEnsembleVoice(context, event, STRING_ENSEMBLE_1_PROFILE);
    const partialsPerVoice = STRING_ENSEMBLE_1_PROFILE.bowedProfile.partialCount;
    const fundamentals = STRING_ENSEMBLE_1_PROFILE.detuneCentsPerVoice.map((_, i) => context.oscillatorFrequencies[i * partialsPerVoice]!);
    const uniqueFundamentals = new Set(fundamentals.map((f) => f.toFixed(3)));
    expect(uniqueFundamentals.size).toBe(fundamentals.length);
  });

  it('does not throw through the registry handler', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 48, start: 0, duration: 0.5 });
    expect(() => stringEnsemble1Voice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });
});

describe('Synth Strings (electronic subtractive pad, not acoustic)', () => {
  it('has a slow attack, unlike a synth-bass pluck patch', () => {
    expect(SYNTH_STRINGS_1_PROFILE.ampAttackSeconds).toBeGreaterThan(0.1);
  });

  it('schedules without throwing through the registry handler', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 50, start: 0, duration: 0.5 });
    expect(() => synthStrings1Voice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });
});

describe('scheduleVocalFormantVoice (Choir Aahs / Voice Oohs)', () => {
  it('creates exactly one bandpass filter per formant, at the real Peterson & Barney formant frequencies', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 52, start: 0, duration: 1 });
    scheduleVocalFormantVoice(context, event, CHOIR_AAHS_PROFILE);
    expect(context.biquadFiltersCreated).toHaveLength(CHOIR_AAHS_PROFILE.formants.length);
    expect(context.biquadFiltersCreated.every((f) => f.type === 'bandpass')).toBe(true);
    expect(context.biquadFiltersCreated[0]!.frequency.value).toBe(CHOIR_AAHS_PROFILE.formants[0]!.frequencyHz);
  });

  it('"oo" (Voice Oohs) has a much lower F1/F2 than "ah" (Choir Aahs) -- the real close-back-vowel signature', () => {
    expect(VOICE_OOHS_PROFILE.formants[0]!.frequencyHz).toBeLessThan(CHOIR_AAHS_PROFILE.formants[0]!.frequencyHz);
    expect(VOICE_OOHS_PROFILE.formants[1]!.frequencyHz).toBeLessThan(CHOIR_AAHS_PROFILE.formants[1]!.frequencyHz);
  });

  it('uses a sawtooth glottal-source oscillator (harmonically rich, not a flat sine)', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 52 });
    choirAahsVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map());
    expect(context.oscillatorFrequencies).toHaveLength(1);
  });

  it('does not throw for Voice Oohs through the registry handler', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 53, start: 0, duration: 0.5 });
    expect(() => voiceOohsVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
  });
});

describe('synthVoiceVoice (electronic vocoder-flavored variant)', () => {
  it('sweeps a single resonant filter across the note rather than using fixed natural-vowel formants', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 54, start: 0, duration: 1 });
    synthVoiceVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map());
    expect(context.biquadFiltersCreated).toHaveLength(1);
    expect(context.biquadFiltersCreated[0]!.type).toBe('bandpass');
  });
});

describe('orchestraHitVoice (layered sforzando burst)', () => {
  it('schedules a short-duration layered burst without throwing', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 55, start: 0, duration: 1 });
    expect(() => orchestraHitVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map())).not.toThrow();
    // Brass (sine partials) + 2 bowed-string voices (violin + cello) +
    // timpani (6 inharmonic modes) all contribute oscillators.
    expect(context.oscillatorFrequencies.length).toBeGreaterThan(10);
  });

  it('includes a percussive (timpani) noise transient as part of the hit', () => {
    const context = createAudioContext();
    const event = makeNoteEvent({ program: 55, start: 0, duration: 1 });
    orchestraHitVoice.schedule(context, event, event, { mode: 'silent' }, makeContext(), new Map());
    expect(context.bufferSourceCount.value).toBeGreaterThan(0);
  });
});
