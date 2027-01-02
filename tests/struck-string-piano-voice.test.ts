import { describe, expect, it } from 'vitest';
import { createMockAudioContext } from '../test-support/audio-context-mock.ts';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { NoteEvent } from '../src/types.ts';
import {
  BRIGHT_ACOUSTIC_PROFILE,
  ELECTRIC_GRAND_PROFILE,
  brightAcousticPianoVoice,
  electricGrandPianoVoice,
  inharmonicityAt,
  scheduleStruckStringVoice,
  stretchedPartialFrequencyHz,
  velocityToBrightness,
} from '../src/struck-string-piano-voice.ts';

function createNode(): AudioNodeLike {
  return { connect: (destination) => destination };
}

function createAudioParam(initial: number): AudioParamLike {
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

function createBasicAudioContext(): AudioContextLike {
  return {
    currentTime: 0,
    sampleRate: 44100,
    destination: createNode(),
    createGain(): GainNodeLike {
      return { ...createNode(), gain: createAudioParam(1) };
    },
    createOscillator(): OscillatorNodeLike {
      return { ...createNode(), type: 'sine', frequency: createAudioParam(440), onended: null, start() {}, stop() {} };
    },
    createBuffer(numberOfChannels, length, sampleRate) {
      const channels: Float32Array[] = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
      return { numberOfChannels, length, sampleRate, getChannelData: (channel: number) => channels[channel]! };
    },
    createBufferSource() {
      return { ...createNode(), buffer: null, start() {}, stop() {} };
    },
    createBiquadFilter() {
      return { ...createNode(), type: 'lowpass', frequency: createAudioParam(350), Q: createAudioParam(1), gain: createAudioParam(0) };
    },
  };
}

function makeNoteEvent(overrides: Partial<NoteEvent> = {}): NoteEvent {
  return {
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 1,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 1,
    ...overrides,
  };
}

describe('stretchedPartialFrequencyHz (Fletcher stiff-string formula, reimplemented)', () => {
  it('stretches partials sharp of integer harmonics, increasingly for higher partials', () => {
    const second = stretchedPartialFrequencyHz(440, 2, 0.001);
    const tenth = stretchedPartialFrequencyHz(440, 10, 0.001);
    expect(second).toBeGreaterThan(880);
    expect((tenth - 4400) / 4400).toBeGreaterThan((second - 880) / 880);
  });
});

describe('inharmonicityAt: register-dependent B, same directional shape as the acoustic grand', () => {
  it('is larger for treble notes than bass notes', () => {
    expect(inharmonicityAt(BRIGHT_ACOUSTIC_PROFILE, 96)).toBeGreaterThan(inharmonicityAt(BRIGHT_ACOUSTIC_PROFILE, 33));
    expect(inharmonicityAt(ELECTRIC_GRAND_PROFILE, 96)).toBeGreaterThan(inharmonicityAt(ELECTRIC_GRAND_PROFILE, 33));
  });
});

describe('velocityToBrightness', () => {
  it('increases with velocity, clamped to 0..1', () => {
    expect(velocityToBrightness(110)).toBeGreaterThan(velocityToBrightness(40));
  });
});

describe('Bright Acoustic vs Electric Grand: same string physics, different operating points', () => {
  it('Bright Acoustic is more velocity-brightness-sensitive than Electric Grand (harder felt)', () => {
    expect(BRIGHT_ACOUSTIC_PROFILE.brightnessSensitivity).toBeGreaterThan(ELECTRIC_GRAND_PROFILE.brightnessSensitivity);
  });

  it('Bright Acoustic has shorter hammer contact times (harder felt) than Electric Grand', () => {
    expect(BRIGHT_ACOUSTIC_PROFILE.hammerContactSecondsAtFf).toBeLessThan(ELECTRIC_GRAND_PROFILE.hammerContactSecondsAtFf);
    expect(BRIGHT_ACOUSTIC_PROFILE.hammerContactSecondsAtPp).toBeLessThan(ELECTRIC_GRAND_PROFILE.hammerContactSecondsAtPp);
  });

  it('Electric Grand has a shorter natural decay than a standard acoustic register decay would suggest (no soundboard)', () => {
    // Regression against itself: both variants decay faster than a real
    // piano's multi-second bass sustain (piano-acoustic-voice.ts's own
    // BASS_PROFILE.naturalDecaySeconds is 6.5) -- these are shorter,
    // simplified single-profile registers, by design (see file header).
    expect(ELECTRIC_GRAND_PROFILE.naturalDecaySeconds).toBeLessThan(6.5);
    expect(BRIGHT_ACOUSTIC_PROFILE.naturalDecaySeconds).toBeLessThan(6.5);
  });

  it('only Electric Grand has a pickup EQ chain (presence boost + low-end tighten); Bright Acoustic has none', () => {
    expect(ELECTRIC_GRAND_PROFILE.pickupEq).toBeDefined();
    expect(BRIGHT_ACOUSTIC_PROFILE.pickupEq).toBeUndefined();

    const audioContext = createBasicAudioContext();
    const electricGrandVoice = scheduleStruckStringVoice(audioContext, makeNoteEvent(), ELECTRIC_GRAND_PROFILE);
    const brightVoice = scheduleStruckStringVoice(audioContext, makeNoteEvent(), BRIGHT_ACOUSTIC_PROFILE);

    expect(electricGrandVoice.presenceFilter).not.toBeNull();
    expect(electricGrandVoice.lowTightenFilter).not.toBeNull();
    expect(electricGrandVoice.lowTightenFilter!.type).toBe('highpass');
    expect(electricGrandVoice.presenceFilter!.type).toBe('peaking');
    expect(electricGrandVoice.presenceFilter!.gain.value).toBeGreaterThan(0); // a boost, not a cut

    expect(brightVoice.presenceFilter).toBeNull();
    expect(brightVoice.lowTightenFilter).toBeNull();
  });

  it('a harder strike yields a higher (brighter) hammer-transient cutoff for both variants', () => {
    const audioContext = createBasicAudioContext();
    const soft = scheduleStruckStringVoice(audioContext, makeNoteEvent({ velocity: 20 }), BRIGHT_ACOUSTIC_PROFILE);
    const hard = scheduleStruckStringVoice(audioContext, makeNoteEvent({ velocity: 120 }), BRIGHT_ACOUSTIC_PROFILE);
    expect(hard.hammerTransient!.cutoffHz).toBeGreaterThan(soft.hammerTransient!.cutoffHz);
  });

  it('schedules multiple harmonic-ish partials, not a single oscillator', () => {
    const audioContext = createBasicAudioContext();
    const voice = scheduleStruckStringVoice(audioContext, makeNoteEvent(), ELECTRIC_GRAND_PROFILE);
    expect(voice.oscillators.length).toBeGreaterThan(1);
  });
});

describe('brightAcousticPianoVoice / electricGrandPianoVoice handlers', () => {
  it('cover exactly GM program 1 and 2 respectively', () => {
    expect(brightAcousticPianoVoice.programRange).toEqual([1, 1]);
    expect(electricGrandPianoVoice.programRange).toEqual([2, 2]);
  });

  it('schedule() returns a ScheduledVoice with null oscillator source and a gainNode', () => {
    const audioContext = createMockAudioContext();
    const event = makeNoteEvent({ program: 2 });
    const voice = electricGrandPianoVoice.schedule(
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
