/**
 * The Track Sound Mapper's suggestion logic and save/load (de)serialization.
 *
 * Port of the original's `soundtrack/index-mapper.js` `suggestSoundChoice()`
 * keyword/program heuristics, plus a JSON-serializable save/load format for
 * a `TrackSoundMap` (the original persisted this into its own session/URL
 * state via `index-session.js`; here it's a small explicit API any host
 * app can wire to localStorage, a file, a query param, etc). The
 * `program:N` shorthand no longer selects a sample (there is no sample
 * bank) — it's kept as a role/label hint for a Track Sound Mapper UI; every
 * note ultimately plays through the oscillator fallback.
 */
import type { NormalizedSoundChoice, TrackSoundChoice, TrackSoundMap, TrackSummary, WaveformName } from './types.ts';
import { normalizeTrackSoundChoice } from './sample-bank.ts';

const LOW_BASS_FALLBACK_PROGRAMS = new Set([42, 43, 57, 58, 67, 68, 69, 70]);
const AMBIENT_BELL_PROGRAMS = new Set([8, 9, 10, 11, 12, 13, 14, 46]);

/**
 * Suggests a default `TrackSoundChoice` for a track that has no manual
 * override yet, based on its GM program number and/or its track/instrument
 * name (useful when the name is more descriptive than a wrong/missing
 * program number — common on game-MIDI rips). Direct port of the
 * original's `suggestSoundChoice()`.
 */
export function suggestSoundChoice(
  summary: Pick<TrackSummary, 'name'> | undefined,
  event: { program: number; channel: number; bankMsb?: number; bankLsb?: number } | undefined
): TrackSoundChoice {
  const name = (summary?.name ?? '').toLowerCase();
  const program = event ? event.program : -1;

  if (event && (event.channel === 9 || isDrumBank(event.bankMsb, event.bankLsb))) {
    return 'drumkit';
  }

  if (program === 47 || name.includes('timpani')) {
    return 'drumkit';
  }

  if (program === 35 || program === 36 || (program >= 32 && program <= 39) || name.includes('bass')) {
    return 'program:35';
  }

  if (LOW_BASS_FALLBACK_PROGRAMS.has(program) || /\b(cello|trombone|tuba|oboe)\b/.test(name)) {
    return 'program:35';
  }

  if (
    AMBIENT_BELL_PROGRAMS.has(program) ||
    /\b(harp|glock|xylophone|vibraphone|celesta|music box|bell)\b/.test(name)
  ) {
    return 'program:99';
  }

  if (program === 50 || program === 48 || (program >= 48 && program <= 55) || name.includes('string')) {
    return 'program:50';
  }

  if (program === 99 || program >= 96 || /\b(atmos|fx|pad)\b/.test(name)) {
    return 'program:99';
  }

  if (/\b(drum|percussion|gunshot)\b/.test(name)) {
    return 'drumkit';
  }

  if (/\b(melody|lead|theme)\b/.test(name)) {
    return 'program:50';
  }

  return 'program:50';
}

function isDrumBank(bankMsb: number | undefined, bankLsb: number | undefined): boolean {
  return [120, 126, 127].includes(bankMsb ?? -1) || [120, 126, 127].includes(bankLsb ?? -1);
}

const ROLE_BY_CHOICE = (config: NormalizedSoundChoice): string => {
  if (config.mode === 'program' && config.program === 35) return 'Bass';
  if (config.mode === 'program' && config.program === 50) return 'Strings';
  if (config.mode === 'program' && config.program === 99) return 'Atmosphere';
  if (config.mode === 'wave' && config.waveform === 'triangle') return 'Bass';
  if (config.mode === 'wave' && (config.waveform === 'square' || config.waveform === 'sawtooth')) return 'Lead';
  if (config.mode === 'wave' && config.waveform === 'sine') return 'Tone';
  if (config.mode === 'drumkit') return 'Drums';
  return 'Audio';
};

/** Human-readable role label for a (possibly-defaulted) sound choice —
 * used to group/label tracks in a Track Sound Mapper UI. */
export function getSoundChoiceRole(choice: TrackSoundChoice | undefined): string {
  return ROLE_BY_CHOICE(normalizeTrackSoundChoice(choice));
}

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
export function saveTrackSoundMapper(trackSoundMap: TrackSoundMap, profile: string): string {
  const file: TrackSoundMapperSaveFile = { formatVersion: 1, profile, trackSoundMap: { ...trackSoundMap } };
  return JSON.stringify(file);
}

/**
 * Parses a save file produced by `saveTrackSoundMapper`. Throws on
 * malformed JSON or an unrecognized `formatVersion` so callers can
 * distinguish "no saved mapping" from "corrupt saved mapping" rather than
 * silently falling back to defaults.
 */
export function loadTrackSoundMapper(serialized: string): TrackSoundMapperSaveFile {
  const parsed: unknown = JSON.parse(serialized);
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    (parsed as { formatVersion?: unknown }).formatVersion !== 1 ||
    typeof (parsed as { trackSoundMap?: unknown }).trackSoundMap !== 'object'
  ) {
    throw new Error('unrecognized Track Sound Mapper save file');
  }
  const file = parsed as TrackSoundMapperSaveFile;
  return { formatVersion: 1, profile: file.profile, trackSoundMap: { ...file.trackSoundMap } };
}

export type { WaveformName };
