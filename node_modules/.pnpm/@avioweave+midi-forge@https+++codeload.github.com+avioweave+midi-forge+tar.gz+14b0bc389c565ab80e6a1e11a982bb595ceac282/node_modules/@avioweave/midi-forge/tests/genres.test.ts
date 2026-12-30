import { describe, expect, it } from 'vitest';
import { GENRE_PRESETS, listGenreIds, resolveGenrePreset, modeScaleFor } from '../src/genres.ts';

describe('genres', () => {
  it('declares the three proof-of-extensibility presets matching Airwaves station concepts', () => {
    expect([...listGenreIds()].sort()).toEqual(['80s', 'aerobics', 'lounge-jazz']);
  });

  it('every preset has a valid mode and a non-empty step/rhythm pattern', () => {
    for (const id of listGenreIds()) {
      const preset = resolveGenrePreset(id);
      expect(modeScaleFor(preset).length).toBeGreaterThan(0);
      expect(preset.stepPattern.length).toBeGreaterThan(0);
      expect(preset.rhythmPattern.length).toBeGreaterThan(0);
      expect(preset.minDurationMs).toBeLessThanOrEqual(preset.maxDurationMs);
      expect(preset.tempoBpm).toBeGreaterThan(0);
    }
  });

  it('throws clearly for an unregistered genre id', () => {
    // @ts-expect-error intentional bad input
    expect(() => resolveGenrePreset('disco')).toThrow(/Unknown genre/);
  });
});
