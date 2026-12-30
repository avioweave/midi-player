/**
 * GM / Roland GS / Yamaha XG / "game-heuristic" program-meaning profiles.
 *
 * Carried forward from the design captured in avioweave/avioweave#22 and
 * the original player's `soundtrack/index-shared.js` (`getProgramMeaning`)
 * plus the drum-bank detection in `soundtrack-webaudio.js`
 * (`isDrumBankSelected`). Different MIDI sources assign program numbers
 * under different conventions:
 *  - GM (General MIDI): the canonical 128-program table.
 *  - GS (Roland Sound Canvas): GM-compatible program *numbers*, but bank
 *    select (CC0/CC32) picks GS-specific variation banks, and GS reserves
 *    bank MSB 120/126/127 (or LSB 120/126/127) for drum kits on any
 *    channel, not just channel 10.
 *  - XG (Yamaha): same idea, GM-compatible base table, its own bank
 *    conventions for variations/drum kits.
 *  - "game": many 90s/2000s game and chiptune-derived MIDI rips don't
 *    follow GM program assignment at all (programs reused for unrelated
 *    sounds, drums on non-10 channels via bank select, instrument names
 *    that describe the real sound better than the program number does).
 *    This profile adds a name-based heuristic on top of the raw program
 *    number, the same spirit as the original's `suggestSoundChoice()`
 *    keyword matching.
 */
import type { NoteEvent, ProgramProfile } from './types.ts';

export const GENERAL_MIDI_PROGRAM_NAMES: readonly string[] = [
  'Acoustic Grand Piano', 'Bright Acoustic Piano', 'Electric Grand Piano', 'Honky-tonk Piano',
  'Electric Piano 1', 'Electric Piano 2', 'Harpsichord', 'Clavi',
  'Celesta', 'Glockenspiel', 'Music Box', 'Vibraphone',
  'Marimba', 'Xylophone', 'Tubular Bells', 'Dulcimer',
  'Drawbar Organ', 'Percussive Organ', 'Rock Organ', 'Church Organ',
  'Reed Organ', 'Accordion', 'Harmonica', 'Tango Accordion',
  'Acoustic Guitar (nylon)', 'Acoustic Guitar (steel)', 'Electric Guitar (jazz)', 'Electric Guitar (clean)',
  'Electric Guitar (muted)', 'Overdriven Guitar', 'Distortion Guitar', 'Guitar Harmonics',
  'Acoustic Bass', 'Electric Bass (finger)', 'Electric Bass (pick)', 'Fretless Bass',
  'Slap Bass 1', 'Slap Bass 2', 'Synth Bass 1', 'Synth Bass 2',
  'Violin', 'Viola', 'Cello', 'Contrabass',
  'Tremolo Strings', 'Pizzicato Strings', 'Orchestral Harp', 'Timpani',
  'String Ensemble 1', 'String Ensemble 2', 'Synth Strings 1', 'Synth Strings 2',
  'Choir Aahs', 'Voice Oohs', 'Synth Voice', 'Orchestra Hit',
  'Trumpet', 'Trombone', 'Tuba', 'Muted Trumpet',
  'French Horn', 'Brass Section', 'Synth Brass 1', 'Synth Brass 2',
  'Soprano Sax', 'Alto Sax', 'Tenor Sax', 'Baritone Sax',
  'Oboe', 'English Horn', 'Bassoon', 'Clarinet',
  'Piccolo', 'Flute', 'Recorder', 'Pan Flute',
  'Blown Bottle', 'Shakuhachi', 'Whistle', 'Ocarina',
  'Lead 1 (square)', 'Lead 2 (sawtooth)', 'Lead 3 (calliope)', 'Lead 4 (chiff)',
  'Lead 5 (charang)', 'Lead 6 (voice)', 'Lead 7 (fifths)', 'Lead 8 (bass + lead)',
  'Pad 1 (new age)', 'Pad 2 (warm)', 'Pad 3 (polysynth)', 'Pad 4 (choir)',
  'Pad 5 (bowed)', 'Pad 6 (metallic)', 'Pad 7 (halo)', 'Pad 8 (sweep)',
  'FX 1 (rain)', 'FX 2 (soundtrack)', 'FX 3 (crystal)', 'FX 4 (atmosphere)',
  'FX 5 (brightness)', 'FX 6 (goblins)', 'FX 7 (echoes)', 'FX 8 (sci-fi)',
  'Sitar', 'Banjo', 'Shamisen', 'Koto',
  'Kalimba', 'Bag pipe', 'Fiddle', 'Shanai',
  'Tinkle Bell', 'Agogo', 'Steel Drums', 'Woodblock',
  'Taiko Drum', 'Melodic Tom', 'Synth Drum', 'Reverse Cymbal',
  'Guitar Fret Noise', 'Breath Noise', 'Seashore', 'Bird Tweet',
  'Telephone Ring', 'Helicopter', 'Applause', 'Gunshot',
];

export const DRUM_NAMES: Readonly<Record<number, string>> = {
  35: 'Acoustic BD', 36: 'Bass Drum 1', 38: 'Acoustic Snare', 40: 'Electric Snare',
  41: 'Low Floor Tom', 42: 'Closed HH', 43: 'High Floor Tom', 44: 'Pedal HH',
  45: 'Low Tom', 46: 'Open HH', 47: 'Low-Mid Tom', 48: 'Hi-Mid Tom',
  49: 'Crash', 50: 'High Tom', 51: 'Ride', 52: 'Chinese Cym',
  53: 'Ride Bell', 54: 'Tambourine', 55: 'Splash Cym', 56: 'Cowbell',
  57: 'Crash 2', 58: 'Vibraslap', 59: 'Ride 2', 60: 'Hi Bongo',
  61: 'Low Bongo', 62: 'Mute Hi Conga', 63: 'Open Hi Conga', 64: 'Low Conga',
  65: 'High Timbale', 66: 'Low Timbale', 67: 'High Agogo', 68: 'Low Agogo', 69: 'Cabasa',
};

export function getDrumName(note: number): string {
  return DRUM_NAMES[note] ?? 'Percussion';
}

/** Human-readable "program N <name>" style label for a GM program number
 * under a given profile. The underlying GM table is the same across
 * profiles (GS/XG keep GM-compatible program numbers); the profile only
 * annotates which convention is assumed, matching the original's labeling. */
export function getProgramMeaning(program: number, profile: ProgramProfile = 'gm'): string {
  const name = GENERAL_MIDI_PROGRAM_NAMES[program];
  if (!name) return '(unknown)';
  if (profile === 'gs') return `(${name}, GS base)`;
  if (profile === 'xg') return `(${name}, XG base)`;
  if (profile === 'game') return `(${name}, game hint)`;
  return `(${name})`;
}

/** GS/XG both reserve bank MSB or LSB 120/126/127 for drum kits on any
 * channel (not just channel 10/index 9). */
export function isDrumBankSelected(bankMsb: number, bankLsb: number): boolean {
  return [120, 126, 127].includes(bankMsb) || [120, 126, 127].includes(bankLsb);
}

const GAME_HEURISTIC_KEYWORD_TO_PROGRAM: readonly { pattern: RegExp; program: number }[] = [
  { pattern: /\bbass\b/i, program: 35 },
  { pattern: /\b(cello|trombone|tuba|oboe)\b/i, program: 35 },
  { pattern: /\b(harp|glock|xylophone|vibraphone|celesta|music ?box|bell)\b/i, program: 99 },
  { pattern: /\bstring/i, program: 50 },
  { pattern: /\b(atmos|fx|pad)\b/i, program: 99 },
];

/** Decides whether a `NoteEvent` should be treated as a drum/percussion
 * event under the given profile: channel 10 always is; GS/XG/game also
 * honor bank-select drum conventions (`isDrumBankSelected`). */
export function isPercussionEvent(event: Pick<NoteEvent, 'channel' | 'bankMsb' | 'bankLsb'>, profile: ProgramProfile): boolean {
  if (event.channel === 9) return true;
  if (profile === 'gs' || profile === 'xg' || profile === 'game') {
    return isDrumBankSelected(event.bankMsb, event.bankLsb);
  }
  return false;
}

/**
 * Resolves the "effective" GM program for a note under the given profile.
 * Under `gm`/`gs`/`xg` this is just the note's own program number (GS/XG
 * reuse the GM table). Under `game`, a mislabeled or missing instrument
 * name is allowed to override the raw program number via keyword matching
 * — the "game/chip heuristic" option from the design doc, since many
 * game-MIDI rips don't follow GM program assignment at all.
 */
export function resolveEffectiveProgram(
  event: Pick<NoteEvent, 'program'>,
  profile: ProgramProfile,
  trackOrInstrumentName?: string
): number {
  if (profile === 'game' && trackOrInstrumentName) {
    const name = trackOrInstrumentName.toLowerCase();
    for (const { pattern, program } of GAME_HEURISTIC_KEYWORD_TO_PROGRAM) {
      if (pattern.test(name)) return program;
    }
  }
  return event.program;
}
