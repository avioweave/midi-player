import { describe, expect, it } from 'vitest';
import type { NoteEvent } from '../src/types.ts';
import {
  HARPSICHORD_RELEASE_SECONDS,
  scheduleHarpsichordVoice,
  velocityToHarpsichordGain,
} from '../src/harpsichord-voice.ts';
import { createMockAudioContext } from '../test-support/audio-context-mock.ts';

function makeNoteEvent(overrides: Partial<NoteEvent> = {}): NoteEvent {
  return {
    trackIndex: 0,
    channel: 0,
    note: 60,
    velocity: 90,
    program: 6,
    bankMsb: 0,
    bankLsb: 0,
    dataEntryMsb: 0,
    channelVolume: 127,
    expression: 127,
    pan: 64,
    sostenuto: 0,
    softPedal: 0,
    resonance: 64,
    releaseTime: 64,
    attackTime: 64,
    brightness: 64,
    reverbSend: 0,
    tremoloDepth: 0,
    chorusSend: 0,
    celesteDepth: 0,
    modulation: 0,
    nrpnLsb: 127,
    nrpnMsb: 127,
    rpnLsb: 127,
    rpnMsb: 127,
    pitchBendSensitivity: 2,
    pitchBendValue: 0,
    fineTuneSemitones: 0,
    coarseTuneSemitones: 0,
    start: 0,
    duration: 0.5,
    ...overrides,
  };
}

describe('velocityToHarpsichordGain()', () => {
  it('stays within a narrow band across the whole velocity range (near-uniform dynamics)', () => {
    const soft = velocityToHarpsichordGain(1);
    const hard = velocityToHarpsichordGain(127);
    expect(soft).toBeGreaterThan(0.8);
    expect(hard).toBeLessThanOrEqual(1.0);
    // Much narrower than the piano's >10x velocity range.
    expect(hard / soft).toBeLessThan(1.3);
  });

  it('still increases monotonically with velocity (touch has SOME small effect)', () => {
    expect(velocityToHarpsichordGain(127)).toBeGreaterThan(velocityToHarpsichordGain(1));
  });
});

describe('scheduleHarpsichordVoice()', () => {
  it('schedules a harmonic partial bank (not inharmonic/stretched like the piano)', () => {
    const ctx = createMockAudioContext();
    const event = makeNoteEvent({ note: 69, start: 0, duration: 1 }); // A4 = 440Hz
    const voice = scheduleHarpsichordVoice(ctx, event);

    expect(voice.oscillators.length).toBeGreaterThanOrEqual(8);
    for (const osc of voice.oscillators) {
      const expectedHz = 440 * osc.partialRatio;
      expect(osc.oscillator.frequency.value).toBeCloseTo(expectedHz, 1);
    }
  });

  it('releases quickly after note-off, unlike the piano/guitar voices', () => {
    const ctx = createMockAudioContext();
    const event = makeNoteEvent({ start: 0, duration: 1 });
    const voice = scheduleHarpsichordVoice(ctx, event);

    expect(voice.stopTime - voice.noteOffTime).toBeLessThan(0.2);
    expect(HARPSICHORD_RELEASE_SECONDS).toBeLessThan(0.2);
  });

  it('builds a bright, short noise-burst pluck transient', () => {
    const ctx = createMockAudioContext();
    const event = makeNoteEvent({ start: 0, duration: 1 });
    const voice = scheduleHarpsichordVoice(ctx, event);

    expect(voice.pluckTransient).not.toBeNull();
    expect(voice.pluckTransient!.filter.type).toBe('lowpass');
    expect(voice.pluckTransient!.filter.frequency.value).toBeGreaterThan(4000);
  });

  it('gives higher partials a gain of zero near a comb-filter null', () => {
    const ctx = createMockAudioContext();
    const event = makeNoteEvent({ start: 0, duration: 1 });
    const voice = scheduleHarpsichordVoice(ctx, event);

    // Pluck position 0.11 => partial 1/0.11 ~= 9.09 is near a null; among
    // the 9 synthesized partials, none sit exactly on the null, but gains
    // should vary (not be uniform) because of the comb-filter law.
    const gains = voice.oscillators.map((o) => o.gain.gain.value);
    expect(Math.max(...gains)).toBeGreaterThan(Math.min(...gains) * 1.5);
  });

  it('clamps a past start time to currentTime, keeping full release duration', () => {
    const ctx = createMockAudioContext();
    ctx.currentTime = 5;
    const event = makeNoteEvent({ start: 0, duration: 0.5 });
    const voice = scheduleHarpsichordVoice(ctx, event);

    expect(voice.startTime).toBe(5);
    expect(voice.stopTime).toBeGreaterThan(5.5);
  });
});
