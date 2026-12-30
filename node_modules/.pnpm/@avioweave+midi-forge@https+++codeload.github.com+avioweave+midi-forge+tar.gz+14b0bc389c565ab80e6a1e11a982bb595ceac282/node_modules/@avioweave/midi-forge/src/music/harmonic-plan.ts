/**
 * Harmonic plan: chord timeline entries annotated with concrete
 * root/third/fifth/passing semitones for a scale. Ported from bworlds'
 * `procedural-music-harmonic-plan.ts`, swapping theme/cluster for
 * genre/seed.
 */
import { resolveChordTimeline, type ChordTimelineEntry } from './chord-timeline.ts';
import { getScaleDegreeSemitones } from './scale.ts';
import type { MusicSeed } from '../hash/seed.ts';
import { PHRASE_MEASURE_COUNT } from './phrase-structure.ts';

export type HarmonicPlanTheme = {
  id: string;
  scale: readonly number[];
  stepPattern: readonly number[];
};

export type HarmonicPlanEntry = ChordTimelineEntry & {
  rootSemitones: number;
  thirdSemitones: number;
  fifthSemitones: number;
  passingSemitones: number;
};

const harmonicPlanCache = new Map<string, readonly HarmonicPlanEntry[]>();

export function resolveHarmonicPlan(
  theme: HarmonicPlanTheme,
  seed: MusicSeed
): readonly HarmonicPlanEntry[] {
  const cacheKey = [
    theme.id,
    theme.stepPattern.length,
    seed.a,
    seed.b,
    theme.scale.join(','),
  ].join(':');
  const cached = harmonicPlanCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const timeline = resolveChordTimeline({
    genreId: theme.id,
    themeStepCount: theme.stepPattern.length,
    seed,
  });
  const plan = timeline.map((entry) => createHarmonicPlanEntry(theme, entry));

  harmonicPlanCache.set(cacheKey, plan);
  return plan;
}

export function resolveHarmonicPlanEntryAtStep(
  theme: HarmonicPlanTheme,
  stepIndex: number,
  seed: MusicSeed
): HarmonicPlanEntry {
  const plan = resolveHarmonicPlan(theme, seed);
  const phraseStepCount = Math.max(1, theme.stepPattern.length) * PHRASE_MEASURE_COUNT;
  const normalizedStepIndex =
    ((stepIndex % phraseStepCount) + phraseStepCount) % phraseStepCount;

  return (
    plan.find(
      (entry) =>
        normalizedStepIndex >= entry.startStepIndex &&
        normalizedStepIndex < entry.endStepIndex
    ) ??
    plan[0] ?? {
      progressionIndex: 0,
      degreeIndex: 0,
      startStepIndex: 0,
      endStepIndex: 4,
      startMeasure: 1,
      endMeasure: 1,
      rootSemitones: 0,
      thirdSemitones: 4,
      fifthSemitones: 7,
      passingSemitones: 2,
    }
  );
}

function createHarmonicPlanEntry(
  theme: HarmonicPlanTheme,
  timelineEntry: ChordTimelineEntry
): HarmonicPlanEntry {
  const degreeIndex = timelineEntry.degreeIndex;
  return {
    ...timelineEntry,
    rootSemitones: getScaleDegreeSemitones(theme.scale, degreeIndex),
    thirdSemitones: getScaleDegreeSemitones(theme.scale, degreeIndex + 2),
    fifthSemitones: getScaleDegreeSemitones(theme.scale, degreeIndex + 4),
    passingSemitones: getScaleDegreeSemitones(theme.scale, degreeIndex + 1),
  };
}
