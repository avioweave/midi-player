/**
 * Genre presets — the new styling dimension MIDI Forge adds on top of
 * the ported generic core.
 *
 * bworlds had no concept of "genre" at all: a tile's `tileKind` /
 * `contextType` picked one of seven fixed *regional* themes (frontier
 * plains, deep forest, coastal shore, town square, ridge pass, cavern
 * echo, interior hall), each hardcoding a root pitch, a mode, a step
 * pattern and a rhythm pattern together. There was no separate "pick a
 * mode" vs "pick a tempo" vs "pick instruments" axis — one region id
 * decided all of it at once, and the only way to get a new flavor was
 * to add a new region with its own bespoke tuning.
 *
 * A `GenrePreset` here is that same bundle of knobs, generalized and
 * named by *musical style* instead of *map region*: tempo, a scale
 * mode, a step/rhythm pattern pair (reused verbatim from the ported
 * rhythm-grid/phrase-structure modules), a groove density for the
 * percussion engine, and a per-role General MIDI program override.
 * Adding a new genre is adding one object to `GENRE_PRESETS` — no
 * changes to the generator core.
 */
import { MODES, type ModeId } from './music/modes.ts';
import type { GrooveDensity } from './music/percussion.ts';
import type { InstrumentRole } from './music/general-midi.ts';

export type GenreId = '80s' | 'lounge-jazz' | 'aerobics';

export type GenrePreset = Readonly<{
  id: GenreId;
  label: string;
  /** Matches an AvioWeave Airwaves station concept 1:1 (see that repo's README). */
  stationFit: string;
  modeId: ModeId;
  rootHz: number;
  tempoBpm: number;
  /** Scale-degree walk the lead cycles through, one entry per step. */
  stepPattern: readonly number[];
  /** Per-step duration multipliers, same shape rhythm-grid.ts expects. */
  rhythmPattern: readonly number[];
  grooveDensity: GrooveDensity;
  minDurationMs: number;
  maxDurationMs: number;
  /** General MIDI program number override per role (falls back to general-midi.ts defaults). */
  programOverrides: Partial<Record<InstrumentRole, number>>;
}>;

export const GENRE_PRESETS: Record<GenreId, GenrePreset> = {
  '80s': {
    id: '80s',
    label: '80s',
    stationFit: 'Airwaves "80s hits" station',
    modeId: 'mixolydian',
    rootHz: 220, // A3
    tempoBpm: 126,
    stepPattern: [0, 2, 4, 2, 5, 4, 2, 0],
    rhythmPattern: [1, 1, 0.75, 1.25, 1, 0.75, 1, 1],
    grooveDensity: 'busy',
    minDurationMs: 150_000,
    maxDurationMs: 210_000,
    programOverrides: { lead: 81, harmony: 50, bass: 38 }, // synth lead 2, synth strings 2, synth bass 1
  },
  'lounge-jazz': {
    id: 'lounge-jazz',
    label: 'Lounge Jazz',
    stationFit: 'Airwaves "hold / lounge jazz" station',
    modeId: 'formal-major',
    rootHz: 207.65, // G#3
    tempoBpm: 92,
    stepPattern: [0, 4, 2, 5, 4, 2, 1, 0],
    rhythmPattern: [1.25, 0.75, 1, 1.5, 0.75, 1, 1.25, 0.75],
    grooveDensity: 'sparse',
    minDurationMs: 150_000,
    maxDurationMs: 240_000,
    programOverrides: { lead: 66, harmony: 0, bass: 32 }, // tenor sax, acoustic grand, acoustic bass
  },
  aerobics: {
    id: 'aerobics',
    label: 'Aerobics',
    stationFit: 'Airwaves "aerobics / workout" station',
    modeId: 'major-pentatonic',
    rootHz: 261.63, // C4
    tempoBpm: 138,
    stepPattern: [0, 2, 4, 5, 4, 2, 4, 5],
    rhythmPattern: [1, 0.5, 1, 0.5, 1, 0.5, 1, 0.5],
    grooveDensity: 'busy',
    minDurationMs: 120_000,
    maxDurationMs: 180_000,
    programOverrides: { lead: 80, harmony: 50, bass: 38 }, // synth lead 1, synth strings 2, synth bass 1
  },
};

export function resolveGenrePreset(genre: GenreId): GenrePreset {
  const preset = GENRE_PRESETS[genre];
  if (!preset) {
    throw new Error(
      `Unknown genre "${genre}". Known genres: ${Object.keys(GENRE_PRESETS).join(', ')}`
    );
  }
  return preset;
}

export function listGenreIds(): readonly GenreId[] {
  return Object.keys(GENRE_PRESETS) as GenreId[];
}

export function modeScaleFor(genre: GenrePreset): readonly number[] {
  return MODES[genre.modeId];
}
