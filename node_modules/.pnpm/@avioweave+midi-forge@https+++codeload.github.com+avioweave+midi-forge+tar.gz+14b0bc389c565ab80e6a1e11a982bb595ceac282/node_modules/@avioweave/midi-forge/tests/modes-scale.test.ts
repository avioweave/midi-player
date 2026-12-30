import { describe, expect, it } from 'vitest';
import { MODES, MODE_MIXOLYDIAN, MODE_NATURAL_MINOR } from '../src/music/modes.ts';
import {
  resolveRootMidiNote,
  resolveMidiNoteFrequency,
  getScaleDegreeSemitones,
  resolveScaleDegreeMidiNote,
  createScaleMap,
  validateModePitchOffsets,
} from '../src/music/scale.ts';

describe('music/modes', () => {
  it('every mode has unique, sorted-enough semitone offsets', () => {
    for (const [id, scale] of Object.entries(MODES)) {
      expect(() => validateModePitchOffsets(scale)).not.toThrow();
      expect(new Set(scale).size).toBe(scale.length);
    }
  });

  it('mixolydian and natural minor match bworlds exactly', () => {
    expect(MODE_MIXOLYDIAN).toEqual([0, 2, 4, 5, 7, 9, 10]);
    expect(MODE_NATURAL_MINOR).toEqual([0, 2, 3, 5, 7, 8, 10]);
  });
});

describe('music/scale', () => {
  it('round-trips root Hz to MIDI note and back approximately', () => {
    const midiNote = resolveRootMidiNote(440); // A4 = MIDI 69
    expect(midiNote).toBe(69);
    expect(resolveMidiNoteFrequency(69)).toBeCloseTo(440, 5);
  });

  it('wraps scale degrees into octaves correctly', () => {
    const scale = MODE_MAJOR_PENTATONIC_LOCAL();
    expect(getScaleDegreeSemitones(scale, 0)).toBe(0);
    expect(getScaleDegreeSemitones(scale, scale.length)).toBe(12);
    expect(getScaleDegreeSemitones(scale, -1)).toBe(scale[scale.length - 1]! - 12);
  });

  it('resolves a scale degree to an absolute MIDI note using the root', () => {
    const scaleMap = createScaleMap({ rootMidiNote: 60, scale: [0, 2, 4, 5, 7, 9, 11] });
    expect(resolveScaleDegreeMidiNote({ scaleMap, degreeIndex: 0 })).toBe(60);
    expect(resolveScaleDegreeMidiNote({ scaleMap, degreeIndex: 7 })).toBe(72);
  });

  function MODE_MAJOR_PENTATONIC_LOCAL() {
    return [0, 2, 4, 7, 9];
  }
});
