import { describe, expect, it } from 'vitest';
import { generateSong } from '../src/generator.ts';
import { songToMidiBytes, inspectMidiBytes } from '../src/midi-export.ts';

describe('midi-export', () => {
  it('writes a structurally valid SMF type-1 file with one track per role plus a tempo track', () => {
    const song = generateSong({ seed: 55, genre: 'lounge-jazz' });
    const bytes = songToMidiBytes(song);
    const inspected = inspectMidiBytes(bytes);

    expect(inspected.isValidHeader).toBe(true);
    expect(inspected.formatType).toBe(1);
    expect(inspected.trackCount).toBe(5); // tempo + lead + harmony + bass + percussion
    expect(inspected.trackChunkCount).toBe(inspected.trackCount);
    expect(inspected.ticksPerQuarterNote).toBe(480);
  });

  it('produces identical bytes for identical input (deterministic export)', () => {
    const songA = generateSong({ seed: 'export-determinism', genre: '80s' });
    const songB = generateSong({ seed: 'export-determinism', genre: '80s' });
    expect(songToMidiBytes(songA)).toEqual(songToMidiBytes(songB));
  });

  it('produces a non-trivial byte count proportional to note count', () => {
    const song = generateSong({ seed: 1, genre: 'aerobics' });
    const bytes = songToMidiBytes(song);
    // Header (14) + at least a few bytes of track overhead/events per note.
    expect(bytes.length).toBeGreaterThan(14 + song.notes.length * 3);
  });
});
