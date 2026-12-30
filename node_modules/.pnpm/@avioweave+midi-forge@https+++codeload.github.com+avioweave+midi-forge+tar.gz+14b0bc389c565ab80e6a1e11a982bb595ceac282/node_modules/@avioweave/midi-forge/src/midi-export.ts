/**
 * Standard MIDI File (SMF, type 1) writer.
 *
 * This is a fresh implementation, not a port: bworlds' MIDI byte
 * writer lived in `music-debug-midi.ts` (~24KB) deeply wired into its
 * own debug-snapshot/validation pipeline (`music-debug-midi-audit.ts`,
 * `music-debug-midi-export-variant.ts`, etc.) which this repo does not
 * reproduce. Standard MIDI File encoding itself is a well-specified,
 * stable format, so writing it directly here (header chunk + one
 * track chunk per role + note-on/note-off pairs + end-of-track) is
 * more maintainable than trying to transplant bworlds' debug-coupled
 * version. Correctness is verified structurally in
 * `tests/midi-export.test.ts` (chunk headers, running note count,
 * event ordering) — see README "what correctness looks like" for how
 * that maps to bworlds' own debug-page checks.
 */
import type { GeneratedNote, GeneratedSong } from './generator.ts';

const TICKS_PER_QUARTER_NOTE = 480;
const PERCUSSION_CHANNEL = 9; // MIDI channel 10 (0-indexed 9), GM percussion convention

function writeVariableLengthQuantity(value: number): number[] {
  let buffer = value & 0x7f;
  const bytes: number[] = [];
  let remaining = value >> 7;
  while (remaining > 0) {
    buffer <<= 8;
    buffer |= (remaining & 0x7f) | 0x80;
    remaining >>= 7;
  }
  while (true) {
    bytes.push(buffer & 0xff);
    if (buffer & 0x80) {
      buffer >>= 8;
    } else {
      break;
    }
  }
  return bytes;
}

function uint32Bytes(value: number): number[] {
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
}

function uint16Bytes(value: number): number[] {
  return [(value >>> 8) & 0xff, value & 0xff];
}

type MidiEvent = { tick: number; order: number; bytes: number[] };

function msToTicks(ms: number, tempoBpm: number): number {
  const quarterNoteMs = 60_000 / tempoBpm;
  return Math.round((ms / quarterNoteMs) * TICKS_PER_QUARTER_NOTE);
}

function buildTrackChunk(events: MidiEvent[], trackName: string): number[] {
  const sorted = [...events].sort((left, right) =>
    left.tick !== right.tick ? left.tick - right.tick : left.order - right.order
  );
  const body: number[] = [];

  // Track name meta event at tick 0.
  const nameBytes = Array.from(trackName).map((char) => char.charCodeAt(0));
  body.push(...writeVariableLengthQuantity(0), 0xff, 0x03, ...writeVariableLengthQuantity(nameBytes.length), ...nameBytes);

  let previousTick = 0;
  for (const event of sorted) {
    const delta = Math.max(0, event.tick - previousTick);
    body.push(...writeVariableLengthQuantity(delta), ...event.bytes);
    previousTick = event.tick;
  }
  // End of track meta event.
  body.push(0x00, 0xff, 0x2f, 0x00);

  return [
    0x4d, 0x54, 0x72, 0x6b, // "MTrk"
    ...uint32Bytes(body.length),
    ...body,
  ];
}

const ROLE_CHANNEL: Record<GeneratedNote['role'], number> = {
  lead: 0,
  harmony: 1,
  bass: 2,
  percussion: PERCUSSION_CHANNEL,
};

/**
 * Renders a `GeneratedSong` to a Standard MIDI File (type 1), one
 * track per role (lead/harmony/bass/percussion), plus a tempo-only
 * track 0. Returns raw bytes.
 */
export function songToMidiBytes(song: GeneratedSong): Uint8Array {
  const roles: GeneratedNote['role'][] = ['lead', 'harmony', 'bass', 'percussion'];
  const tracksByRole = new Map<GeneratedNote['role'], MidiEvent[]>(
    roles.map((role) => [role, []])
  );
  const programsSetByRole = new Set<GeneratedNote['role']>();

  for (const note of song.notes) {
    const events = tracksByRole.get(note.role)!;
    const channel = ROLE_CHANNEL[note.role];
    const startTick = msToTicks(note.startMs, song.tempoBpm);
    const endTick = msToTicks(note.startMs + note.durationMs, song.tempoBpm);

    if (note.programNumber !== null && !programsSetByRole.has(note.role)) {
      events.push({ tick: 0, order: -1, bytes: [0xc0 | channel, note.programNumber] });
      programsSetByRole.add(note.role);
    }
    events.push({ tick: startTick, order: 0, bytes: [0x90 | channel, note.midiNote, note.velocity] });
    events.push({ tick: Math.max(startTick + 1, endTick), order: 1, bytes: [0x80 | channel, note.midiNote, 0] });
  }

  const tempoMicrosPerQuarter = Math.round(60_000_000 / song.tempoBpm);
  const tempoTrack = buildTrackChunk(
    [
      {
        tick: 0,
        order: -2,
        bytes: [
          0xff, 0x51, 0x03,
          (tempoMicrosPerQuarter >>> 16) & 0xff,
          (tempoMicrosPerQuarter >>> 8) & 0xff,
          tempoMicrosPerQuarter & 0xff,
        ],
      },
    ],
    `${song.genre} (${song.mood}) - tempo`
  );

  const roleTracks = roles.map((role) =>
    buildTrackChunk(tracksByRole.get(role) ?? [], `${song.genre}:${role}`)
  );

  const headerChunk = [
    0x4d, 0x54, 0x68, 0x64, // "MThd"
    ...uint32Bytes(6),
    ...uint16Bytes(1), // format 1
    ...uint16Bytes(1 + roleTracks.length),
    ...uint16Bytes(TICKS_PER_QUARTER_NOTE),
  ];

  return new Uint8Array([...headerChunk, ...tempoTrack, ...roleTracks.flat()]);
}

/** Lightweight structural readback used by tests/debug tooling (no full SMF parser needed). */
export function inspectMidiBytes(bytes: Uint8Array): {
  isValidHeader: boolean;
  formatType: number;
  trackCount: number;
  ticksPerQuarterNote: number;
  trackChunkCount: number;
} {
  const headerTag = String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!);
  const formatType = (bytes[8]! << 8) | bytes[9]!;
  const trackCount = (bytes[10]! << 8) | bytes[11]!;
  const ticksPerQuarterNote = (bytes[12]! << 8) | bytes[13]!;

  let offset = 14;
  let trackChunkCount = 0;
  while (offset + 8 <= bytes.length) {
    const tag = String.fromCharCode(
      bytes[offset]!, bytes[offset + 1]!, bytes[offset + 2]!, bytes[offset + 3]!
    );
    if (tag !== 'MTrk') break;
    const length =
      (bytes[offset + 4]! << 24) |
      (bytes[offset + 5]! << 16) |
      (bytes[offset + 6]! << 8) |
      bytes[offset + 7]!;
    trackChunkCount += 1;
    offset += 8 + length;
  }

  return {
    isValidHeader: headerTag === 'MThd',
    formatType,
    trackCount,
    ticksPerQuarterNote,
    trackChunkCount,
  };
}
