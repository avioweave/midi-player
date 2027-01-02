import { describe, expect, it } from 'vitest';
import { createMockAudioContext } from '../test-support/audio-context-mock.ts';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { NoteEvent } from '../src/types.ts';
import {
  CLAVINET_PARTIALS,
  CLAVINET_RELEASE_SECONDS,
  clavinetVoice,
  scheduleClavinetVoice,
} from '../src/plucked-keyboard-voice.ts';
import { BRIGHT_ACOUSTIC_PROFILE, scheduleStruckStringVoice } from '../src/struck-string-piano-voice.ts';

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
    trackIndex: 0, channel: 0, note: 48, velocity: 100, program: 7,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 1,
    ...overrides,
  };
}

describe('Clavinet release: fixed mechanical mute stop, not a natural decay tail', () => {
  it('stops almost immediately at note-off (CLAVINET_RELEASE_SECONDS), unlike a piano natural decay', () => {
    const audioContext = createBasicAudioContext();
    const voice = scheduleClavinetVoice(audioContext, makeNoteEvent({ start: 0, duration: 1 }));

    expect(voice.noteOffTime).toBe(1);
    expect(voice.stopTime).toBe(1 + CLAVINET_RELEASE_SECONDS);
    expect(voice.stopTime - voice.noteOffTime).toBeLessThan(0.05);
  });

  it('is released far faster than a struck-string piano voice of the same duration', () => {
    const audioContext = createBasicAudioContext();
    const clavinet = scheduleClavinetVoice(audioContext, makeNoteEvent({ start: 0, duration: 1 }));
    const piano = scheduleStruckStringVoice(audioContext, makeNoteEvent({ start: 0, duration: 1 }), BRIGHT_ACOUSTIC_PROFILE);

    const clavinetTail = clavinet.stopTime - clavinet.noteOffTime;
    const pianoTail = piano.stopTime - piano.noteOffTime;
    expect(clavinetTail).toBeLessThan(pianoTail);
  });
});

describe('pickup-position comb-filter approximation', () => {
  it('attenuates a partial near the modeled comb null more than the reinforced low partials', () => {
    const fourth = CLAVINET_PARTIALS.find((p) => p.ratio === 4)!;
    const second = CLAVINET_PARTIALS.find((p) => p.ratio === 2)!;
    expect(fourth.pickupCombGain).toBeLessThan(second.pickupCombGain);
  });

  it('schedules a biquad notch filter (the comb-null approximation) in the note signal path', () => {
    const audioContext = createBasicAudioContext();
    const voice = scheduleClavinetVoice(audioContext, makeNoteEvent());
    expect(voice.combNotchFilter).not.toBeNull();
    expect(voice.combNotchFilter!.type).toBe('peaking');
    expect(voice.combNotchFilter!.gain.value).toBeLessThan(0); // a cut, approximating a comb null
  });
});

describe('pluck transient: rubber hammer, shorter/brighter than a piano felt hammer', () => {
  it('produces a real noise-buffer-driven transient with a lowpass filter', () => {
    const audioContext = createBasicAudioContext();
    const voice = scheduleClavinetVoice(audioContext, makeNoteEvent());
    expect(voice.pluckTransient).not.toBeNull();
    expect(voice.pluckTransient!.filter.type).toBe('lowpass');
  });

  it('a harder strike yields a higher (brighter, shorter-contact) cutoff than a soft strike', () => {
    const audioContext = createBasicAudioContext();
    const soft = scheduleClavinetVoice(audioContext, makeNoteEvent({ velocity: 20 }));
    const hard = scheduleClavinetVoice(audioContext, makeNoteEvent({ velocity: 120 }));
    expect(hard.pluckTransient!.cutoffHz).toBeGreaterThan(soft.pluckTransient!.cutoffHz);
  });

  it('is short -- a click, not a sustained hiss', () => {
    const audioContext = createBasicAudioContext();
    const voice = scheduleClavinetVoice(audioContext, makeNoteEvent());
    expect(voice.pluckTransient!.durationSeconds).toBeLessThan(0.02);
  });
});

describe('near-harmonic partial structure (Clavinet strings are far less inharmonic than a piano)', () => {
  it('schedules several partials at near-integer ratios of the fundamental', () => {
    const audioContext = createBasicAudioContext();
    const voice = scheduleClavinetVoice(audioContext, makeNoteEvent({ note: 69 })); // A4, 440Hz
    const fundamental = voice.oscillators.find((osc) => osc.partialRatio === 1)!;
    const second = voice.oscillators.find((osc) => osc.partialRatio === 2)!;
    expect(fundamental.oscillator.frequency.value).toBeCloseTo(440, -1);
    // Near-harmonic: the 2nd partial is close to (not wildly stretched
    // away from) exactly double the fundamental, unlike a piano's
    // noticeably sharp stretched partials.
    expect(second.oscillator.frequency.value / fundamental.oscillator.frequency.value).toBeCloseTo(2, 2);
  });
});

describe('clavinetVoice handler (InstrumentFamilyVoiceHandler shape)', () => {
  it('covers exactly GM program 7', () => {
    expect(clavinetVoice.programRange).toEqual([7, 7]);
  });

  it('schedule() returns a ScheduledVoice with null oscillator source and a gainNode', () => {
    const audioContext = createMockAudioContext();
    const event = makeNoteEvent();
    const voice = clavinetVoice.schedule(
      audioContext,
      event,
      event,
      { mode: 'wave', waveform: 'sine', frequencyHz: 130.8, baseGain: 0.2 },
      { song: { format: 1, trackCount: 1, division: 480, duration: 1, events: [], infoEvents: [], trackSummaries: [], textMetadata: { copyright: [], text: [], instrument: [] }, tempoMap: [] }, trackSoundMap: {}, profile: 'gm', startAt: 0 },
      new Map()
    );
    expect(voice.source).toBeNull();
    expect(voice.gainNode).toBeDefined();
    expect(voice.stopTime).toBeGreaterThan(voice.startTime);
    expect(voice.stopTime - voice.startTime).toBeLessThan(event.duration + 0.05); // fast release, no long tail
  });
});
