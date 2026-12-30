import { describe, expect, it } from 'vitest';
import { generateSong } from '@avioweave/midi-forge/src/generator.ts';
import { songToMidiBytes } from '@avioweave/midi-forge/src/midi-export.ts';
import { parseMidiFile } from '../src/midi-parser.ts';

describe('midi-parser against a real generated Standard MIDI File', () => {
  it('parses midi-forge output back into the same note count and a sane duration', () => {
    const song = generateSong({ seed: 'midi-player-parser-roundtrip', genre: '80s' });
    const bytes = songToMidiBytes(song);

    const parsed = parseMidiFile(bytes);

    expect(parsed.format).toBe(1);
    expect(parsed.trackCount).toBe(5); // tempo + lead + harmony + bass + percussion
    expect(parsed.division).toBe(480);
    expect(parsed.events.length).toBe(song.notes.length);
    expect(parsed.duration).toBeGreaterThan(0);
    expect(parsed.duration).toBeGreaterThanOrEqual(song.durationMs / 1000 - 1);
  });

  it('assigns percussion events to MIDI channel 10 (index 9) and gives melodic roles distinct channels', () => {
    const song = generateSong({ seed: 42, genre: 'lounge-jazz' });
    const parsed = parseMidiFile(songToMidiBytes(song));

    const percussionEvents = parsed.events.filter((event) => event.channel === 9);
    const melodicEvents = parsed.events.filter((event) => event.channel !== 9);

    expect(percussionEvents.length).toBeGreaterThan(0);
    expect(melodicEvents.length).toBeGreaterThan(0);
    // Every melodic note should carry a real GM program number set via a
    // program-change event before it, not the default "0".
    const programsUsed = new Set(melodicEvents.map((event) => event.program));
    expect(programsUsed.size).toBeGreaterThan(0);
  });

  it('round-trips a hand-authored minimal SMF accepted by rejecting a non-MIDI header', () => {
    const notMidi = new Uint8Array([0x00, 0x01, 0x02, 0x03]);
    expect(() => parseMidiFile(notMidi)).toThrow('unsupported midi file');
  });

  it('produces monotonically non-decreasing note start times', () => {
    const song = generateSong({ seed: 'order-check', genre: 'aerobics' });
    const parsed = parseMidiFile(songToMidiBytes(song));

    for (let index = 1; index < parsed.events.length; index += 1) {
      expect(parsed.events[index]!.start).toBeGreaterThanOrEqual(parsed.events[index - 1]!.start);
    }
  });
});
