import { describe, expect, it } from 'vitest';
import { generateSong } from '../src/generator.ts';
import { listGenreIds } from '../src/genres.ts';

describe('generator', () => {
  it('is deterministic: same seed + genre + mood + length always reproduces the same song', () => {
    const optionsA = { seed: 1234, genre: '80s' as const, mood: 'bright' as const };
    const songA1 = generateSong(optionsA);
    const songA2 = generateSong(optionsA);
    expect(songA1.durationMs).toBe(songA2.durationMs);
    expect(songA1.notes.length).toBe(songA2.notes.length);
    expect(songA1.notes).toEqual(songA2.notes);
  });

  it('different seeds produce different songs for the same genre', () => {
    const songA = generateSong({ seed: 1, genre: 'lounge-jazz' });
    const songB = generateSong({ seed: 2, genre: 'lounge-jazz' });
    expect(songA.notes).not.toEqual(songB.notes);
  });

  it('string seeds and numeric seeds both work and are independently deterministic', () => {
    const bySeedString = generateSong({ seed: 'radio-station-42', genre: 'aerobics' });
    const bySeedStringAgain = generateSong({ seed: 'radio-station-42', genre: 'aerobics' });
    expect(bySeedString.notes).toEqual(bySeedStringAgain.notes);
  });

  it('produces every declared genre without error, each with notes and a positive duration', () => {
    for (const genre of listGenreIds()) {
      const song = generateSong({ seed: 7, genre });
      expect(song.durationMs).toBeGreaterThan(0);
      expect(song.notes.length).toBeGreaterThan(0);
      expect(song.phraseCount).toBeGreaterThanOrEqual(1);
    }
  });

  it('honors an explicit lengthMs override', () => {
    const song = generateSong({ seed: 9, genre: '80s', lengthMs: 30_000 });
    expect(song.durationMs).toBe(30_000);
  });

  it('every note has sane MIDI values', () => {
    const song = generateSong({ seed: 3, genre: '80s' });
    for (const note of song.notes) {
      expect(note.midiNote).toBeGreaterThanOrEqual(0);
      expect(note.midiNote).toBeLessThanOrEqual(127);
      expect(note.velocity).toBeGreaterThanOrEqual(1);
      expect(note.velocity).toBeLessThanOrEqual(127);
      expect(note.startMs).toBeGreaterThanOrEqual(0);
      expect(note.durationMs).toBeGreaterThan(0);
    }
  });

  it('rejects an unknown genre clearly', () => {
    // @ts-expect-error intentionally invalid genre for the runtime check
    expect(() => generateSong({ seed: 1, genre: 'polka' })).toThrow(/Unknown genre/);
  });
});
