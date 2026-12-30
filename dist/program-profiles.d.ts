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
export declare const GENERAL_MIDI_PROGRAM_NAMES: readonly string[];
export declare const DRUM_NAMES: Readonly<Record<number, string>>;
export declare function getDrumName(note: number): string;
/** Human-readable "program N <name>" style label for a GM program number
 * under a given profile. The underlying GM table is the same across
 * profiles (GS/XG keep GM-compatible program numbers); the profile only
 * annotates which convention is assumed, matching the original's labeling. */
export declare function getProgramMeaning(program: number, profile?: ProgramProfile): string;
/** GS/XG both reserve bank MSB or LSB 120/126/127 for drum kits on any
 * channel (not just channel 10/index 9). */
export declare function isDrumBankSelected(bankMsb: number, bankLsb: number): boolean;
/** Decides whether a `NoteEvent` should be treated as a drum/percussion
 * event under the given profile: channel 10 always is; GS/XG/game also
 * honor bank-select drum conventions (`isDrumBankSelected`). */
export declare function isPercussionEvent(event: Pick<NoteEvent, 'channel' | 'bankMsb' | 'bankLsb'>, profile: ProgramProfile): boolean;
/**
 * Resolves the "effective" GM program for a note under the given profile.
 * Under `gm`/`gs`/`xg` this is just the note's own program number (GS/XG
 * reuse the GM table). Under `game`, a mislabeled or missing instrument
 * name is allowed to override the raw program number via keyword matching
 * — the "game/chip heuristic" option from the design doc, since many
 * game-MIDI rips don't follow GM program assignment at all.
 */
export declare function resolveEffectiveProgram(event: Pick<NoteEvent, 'program'>, profile: ProgramProfile, trackOrInstrumentName?: string): number;
