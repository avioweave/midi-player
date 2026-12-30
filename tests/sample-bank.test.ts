import { describe, expect, it } from 'vitest';
import { normalizeTrackSoundChoice, resolveDrumWaveform, resolvePlaybackAssignment, DRUM_WAVEFORM_DEFS } from '../src/sample-bank.ts';
import type { NoteEvent } from '../src/types.ts';

/**
 * Oscillator-fallback resolution tests. This package has no sample bank —
 * every GM program and every drum note resolves to a synthesized
 * oscillator voice. These tests prove that degrades cleanly: never
 * silent, never an attempt to reference a sample id or fetch a file.
 */

function baseEvent(overrides: Partial<NoteEvent>): NoteEvent {
  return {
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 50,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 1,
    ...overrides,
  };
}

describe('resolvePlaybackAssignment() — pure oscillator fallback, no sample bank', () => {
  it('resolves every GM program (0-127) to a non-silent oscillator voice', () => {
    for (let program = 0; program <= 127; program += 1) {
      const assignment = resolvePlaybackAssignment(baseEvent({ program, channel: 0 }), {});
      expect(assignment.mode).toBe('wave');
    }
  });

  it('the previously-sampled programs (35, 50, 99) now resolve exactly like any other program', () => {
    for (const program of [35, 50, 99]) {
      const assignment = resolvePlaybackAssignment(baseEvent({ program, note: 60 }), {});
      expect(assignment.mode).toBe('wave');
      if (assignment.mode === 'wave') {
        expect(assignment.waveform).toBe('sine');
        expect(assignment.frequencyHz).toBeGreaterThan(0);
      }
    }
  });

  it('percussion (channel 10) resolves to a synthesized drum voice, never silent', () => {
    for (let note = 35; note <= 81; note += 1) {
      const assignment = resolvePlaybackAssignment(baseEvent({ channel: 9, note }), {});
      expect(assignment.mode).toBe('wave');
    }
  });

  it('a pitch bend / tuning offset shifts the oscillator frequency up or down', () => {
    const flat = resolvePlaybackAssignment(baseEvent({ note: 60, coarseTuneSemitones: 0 }), {});
    const sharp = resolvePlaybackAssignment(baseEvent({ note: 60, coarseTuneSemitones: 12 }), {});
    expect(flat.mode).toBe('wave');
    expect(sharp.mode).toBe('wave');
    if (flat.mode === 'wave' && sharp.mode === 'wave') {
      expect(sharp.frequencyHz).toBeCloseTo(flat.frequencyHz * 2, 6);
    }
  });

  it('an explicit wave: override always wins and uses the requested waveform', () => {
    const assignment = resolvePlaybackAssignment(baseEvent({ note: 60, trackIndex: 3 }), { 3: 'wave:square' });
    expect(assignment).toMatchObject({ mode: 'wave', waveform: 'square' });
  });

  it('a program: override no longer implies a sample — still resolves to a sine oscillator', () => {
    const assignment = resolvePlaybackAssignment(baseEvent({ note: 60, trackIndex: 1 }), { 1: 'program:35' });
    expect(assignment).toMatchObject({ mode: 'wave', waveform: 'sine' });
  });

  it('normalizeTrackSoundChoice still reports a program override for role-labeling, even though it no longer selects a sample', () => {
    const normalized = normalizeTrackSoundChoice('program:35');
    expect(normalized.mode).toBe('program');
    expect(normalized.program).toBe(35);
  });
});

describe('resolveDrumWaveform()', () => {
  it('returns a direct hit for every note with a dedicated synthesized voice', () => {
    for (const note of Object.keys(DRUM_WAVEFORM_DEFS).map(Number)) {
      expect(resolveDrumWaveform(note)).toBe(DRUM_WAVEFORM_DEFS[note]);
    }
  });

  it('falls back to the nearest-match voice for a note with no dedicated entry', () => {
    const voice = resolveDrumWaveform(1);
    expect(Object.values(DRUM_WAVEFORM_DEFS)).toContain(voice);
  });
});
