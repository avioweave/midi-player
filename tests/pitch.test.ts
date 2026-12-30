import { describe, expect, it } from 'vitest';
import { resampleRateForNote, semitonesToPlaybackRate, midiNoteToFrequencyHz, pitchBendValueToSemitones } from '../src/pitch.ts';

describe('pitch-shift resampling', () => {
  it('returns 1.0 (unchanged speed) at zero semitone distance', () => {
    expect(semitonesToPlaybackRate(0)).toBe(1);
  });

  it('doubles playback rate exactly one octave up (12 semitones)', () => {
    expect(semitonesToPlaybackRate(12)).toBeCloseTo(2, 10);
  });

  it('halves playback rate exactly one octave down (-12 semitones)', () => {
    expect(semitonesToPlaybackRate(-12)).toBeCloseTo(0.5, 10);
  });

  it('resamples a sample recorded at its own root note back to rate 1.0', () => {
    // program 35 Fretless Bass was recorded at MIDI note 41 (F2).
    expect(resampleRateForNote(41, 41)).toBe(1);
  });

  it('resamples up and down correctly from a non-zero root note', () => {
    // 53 semitones above root 41 -> 7 octaves... use a smaller, checkable interval.
    expect(resampleRateForNote(53, 41)).toBeCloseTo(semitonesToPlaybackRate(12), 10); // +1 octave
    expect(resampleRateForNote(29, 41)).toBeCloseTo(semitonesToPlaybackRate(-12), 10); // -1 octave
  });

  it('applies coarse/fine tune and pitch-bend semitone offsets on top of the base interval', () => {
    const rate = resampleRateForNote(60, 60, { coarseTuneSemitones: 2, fineTuneSemitones: 0.5, pitchBendSemitones: -1 });
    expect(rate).toBeCloseTo(semitonesToPlaybackRate(1.5), 10);
  });

  it('round-trips note -> frequency using A4=440Hz 12-TET', () => {
    expect(midiNoteToFrequencyHz(69)).toBeCloseTo(440, 6);
    expect(midiNoteToFrequencyHz(81)).toBeCloseTo(880, 6); // +1 octave
    expect(midiNoteToFrequencyHz(57)).toBeCloseTo(220, 6); // -1 octave
  });

  it('converts centered pitch bend (8192) to zero semitones regardless of sensitivity', () => {
    expect(pitchBendValueToSemitones(8192, 2)).toBe(0);
    expect(pitchBendValueToSemitones(8192, 12)).toBe(0);
  });

  it('converts full-up pitch bend (16383) to (almost) the full sensitivity range', () => {
    const semis = pitchBendValueToSemitones(16383, 2);
    expect(semis).toBeCloseTo(2, 2);
  });

  it('converts full-down pitch bend (0) to the negative full sensitivity range', () => {
    const semis = pitchBendValueToSemitones(0, 2);
    expect(semis).toBeCloseTo(-2, 2);
  });
});
