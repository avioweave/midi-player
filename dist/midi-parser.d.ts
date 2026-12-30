/**
 * Standard MIDI File (SMF) reader.
 *
 * A TypeScript port of `parseMidiFile()` and its helpers from Lewis's
 * original the original player
 * `soundtrack/soundtrack-webaudio.js` ("Shoomi's Soundtrack"). The parsing
 * algorithm (running-status handling, meta-event decoding, note-on/off
 * pairing, controller/RPN/NRPN/pitch-bend timelines resolved per note-on
 * tick, tempo-map-based tick->seconds conversion) is carried over faithfully;
 * this file just gives it real types and splits it out of the original's
 * monolithic closure so it can be unit tested and reused headlessly (no
 * `window`/`AudioContext` needed to parse a file).
 */
import type { ParsedSong } from './types.ts';
/** Parses raw Standard MIDI File bytes into a fully resolved `ParsedSong`
 * (paired note events with per-note controller/pitch-bend/tuning state,
 * tempo map, and track summaries). Throws if the header is not `MThd`. */
export declare function parseMidiFile(input: ArrayBuffer | Uint8Array): ParsedSong;
