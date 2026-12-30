/**
 * Chord progression selection.
 *
 * Ported from bworlds' `procedural-music-chord-progression.ts`. The
 * progression *math* (the four 4-chord profiles, the chord-quality
 * inference) is unchanged. What changed is the key used to pick a
 * progression and to drive the hash:
 *
 *   bworlds:    { themeId, clusterX, clusterY }   (world position)
 *   MIDI Forge: { genre, seed }                    (explicit seed)
 *
 * `THEME_PROGRESSIONS`'s per-region weighting became `GENRE_PROGRESSIONS`'
 * per-genre weighting (see genres.ts) — same mechanism, new axis.
 */
import { hash2DWithSeed, registerHashLabel, type MusicSeed } from '../hash/seed.ts';
import { getScaleDegreeSemitones } from './scale.ts';

const PROGRESSION_SEED = registerHashLabel('midi-forge-progression');

export type ChordProgressionProfile = {
  id:
    | 'tonic-dominant-submediant-tonic'
    | 'tonic-subdominant-dominant-tonic'
    | 'tonic-submediant-dominant-tonic'
    | 'tonic-dominant-subdominant-tonic';
  label: '1-5-6-1' | '1-4-5-1' | '1-6-5-1' | '1-5-4-1';
  degrees: readonly number[];
};

export const CHORD_PROGRESSION_PROFILES = [
  { id: 'tonic-dominant-submediant-tonic', label: '1-5-6-1', degrees: [0, 4, 5, 0] },
  { id: 'tonic-subdominant-dominant-tonic', label: '1-4-5-1', degrees: [0, 3, 4, 0] },
  { id: 'tonic-submediant-dominant-tonic', label: '1-6-5-1', degrees: [0, 5, 4, 0] },
  { id: 'tonic-dominant-subdominant-tonic', label: '1-5-4-1', degrees: [0, 4, 3, 0] },
] as const satisfies readonly ChordProgressionProfile[];

export function resolveChordProgressionProfile(options: {
  genreId: string;
  seed: MusicSeed;
  preferredProfileIds?: readonly string[];
}): ChordProgressionProfile {
  const profileIds =
    options.preferredProfileIds ??
    CHORD_PROGRESSION_PROFILES.map((profile) => profile.id);
  const profileIndex = Math.floor(
    hash2DWithSeed(
      PROGRESSION_SEED,
      options.seed.a + options.genreId.length * 17,
      options.seed.b - options.genreId.length * 13
    ) * profileIds.length
  );
  const selectedProfileId = profileIds[profileIndex] ?? profileIds[0];
  return (
    CHORD_PROGRESSION_PROFILES.find((profile) => profile.id === selectedProfileId) ??
    CHORD_PROGRESSION_PROFILES[0]
  );
}

export function resolveChordProgression(options: {
  genreId: string;
  seed: MusicSeed;
  preferredProfileIds?: readonly string[];
}): readonly number[] {
  return resolveChordProgressionProfile(options).degrees;
}

export type ChordQuality = 'major' | 'minor' | 'diminished' | 'augmented' | 'modal';

export function describeChordQuality(
  scale: readonly number[],
  degreeIndex: number
): ChordQuality {
  const root = getScaleDegreeSemitones(scale, degreeIndex);
  const third = getScaleDegreeSemitones(scale, degreeIndex + 2);
  const fifth = getScaleDegreeSemitones(scale, degreeIndex + 4);
  const thirdInterval = normalizePitchClass(third - root);
  const fifthInterval = normalizePitchClass(fifth - root);

  if (thirdInterval === 4 && fifthInterval === 7) return 'major';
  if (thirdInterval === 3 && fifthInterval === 7) return 'minor';
  if (thirdInterval === 3 && fifthInterval === 6) return 'diminished';
  if (thirdInterval === 4 && fifthInterval === 8) return 'augmented';
  return 'modal';
}

export function describeChordProgression(
  scale: readonly number[],
  degrees: readonly number[]
): string[] {
  return degrees.map((degreeIndex) => {
    const degreeLabel = degreeIndex + 1;
    const quality = describeChordQuality(scale, degreeIndex);
    return `${degreeLabel} ${quality}`;
  });
}

function normalizePitchClass(semitones: number): number {
  return ((Math.round(semitones) % 12) + 12) % 12;
}
