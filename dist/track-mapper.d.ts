/**
 * The Track Sound Mapper's suggestion logic and save/load (de)serialization.
 *
 * Port of the original's `soundtrack/index-mapper.js` `suggestSoundChoice()`
 * keyword/program heuristics, plus a JSON-serializable save/load format for
 * a `TrackSoundMap` (the original persisted this into its own session/URL
 * state via `index-session.js`; here it's a small explicit API any host
 * app can wire to localStorage, a file, a query param, etc).
 */
import type { TrackSoundChoice, TrackSoundMap, TrackSummary, WaveformName } from './types.ts';
/**
 * Suggests a default `TrackSoundChoice` for a track that has no manual
 * override yet, based on its GM program number and/or its track/instrument
 * name (useful when the name is more descriptive than a wrong/missing
 * program number — common on game-MIDI rips). Direct port of the
 * original's `suggestSoundChoice()`.
 */
export declare function suggestSoundChoice(summary: Pick<TrackSummary, 'name'> | undefined, event: {
    program: number;
    channel: number;
    bankMsb?: number;
    bankLsb?: number;
} | undefined): TrackSoundChoice;
/** Human-readable role label for a (possibly-defaulted) sound choice —
 * used to group/label tracks in a Track Sound Mapper UI. */
export declare function getSoundChoiceRole(choice: TrackSoundChoice | undefined): string;
/** Serializable save file for a Track Sound Mapper session: the per-track
 * overrides plus which GM profile was in effect when they were made (so a
 * reload can detect a profile mismatch rather than silently misapplying
 * saved overrides from a different profile). */
export interface TrackSoundMapperSaveFile {
    formatVersion: 1;
    profile: string;
    trackSoundMap: TrackSoundMap;
}
/** Serializes the current Track Sound Mapper state to a JSON string a host
 * app can persist anywhere (localStorage, a file, a query param, ...). */
export declare function saveTrackSoundMapper(trackSoundMap: TrackSoundMap, profile: string): string;
/**
 * Parses a save file produced by `saveTrackSoundMapper`. Throws on
 * malformed JSON or an unrecognized `formatVersion` so callers can
 * distinguish "no saved mapping" from "corrupt saved mapping" rather than
 * silently falling back to defaults.
 */
export declare function loadTrackSoundMapper(serialized: string): TrackSoundMapperSaveFile;
export type { WaveformName };
