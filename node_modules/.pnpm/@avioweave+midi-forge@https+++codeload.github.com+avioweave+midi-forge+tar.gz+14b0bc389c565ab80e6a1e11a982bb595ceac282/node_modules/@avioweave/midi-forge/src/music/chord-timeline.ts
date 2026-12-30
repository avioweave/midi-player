/**
 * Chord timeline (which progression degree is "active" across the
 * phrase). Ported from bworlds' `procedural-music-chord-timeline.ts`,
 * swapping `{ themeId, clusterX, clusterY }` for `{ genreId, seed }`.
 */
import { resolveChordProgression } from './chord-progression.ts';
import { PHRASE_MEASURE_COUNT, resolvePhraseCadence } from './phrase-structure.ts';
import type { MusicSeed } from '../hash/seed.ts';

export const CHORD_TIMELINE_SPAN_STEPS = 4;
const STEPS_PER_MEASURE = CHORD_TIMELINE_SPAN_STEPS;

export type ChordTimelineEntry = {
  progressionIndex: number;
  degreeIndex: number;
  startStepIndex: number;
  endStepIndex: number;
  startMeasure: number;
  endMeasure: number;
};

const chordTimelineCache = new Map<string, readonly ChordTimelineEntry[]>();

export function resolveChordTimeline(options: {
  genreId: string;
  themeStepCount: number;
  seed: MusicSeed;
  preferredProfileIds?: readonly string[];
}): readonly ChordTimelineEntry[] {
  const normalizedThemeStepCount = Math.max(1, options.themeStepCount);
  const phraseStepCount = normalizedThemeStepCount * PHRASE_MEASURE_COUNT;
  const cacheKey = [
    options.genreId,
    normalizedThemeStepCount,
    options.seed.a,
    options.seed.b,
  ].join(':');
  const cached = chordTimelineCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const progression = resolveChordProgression({
    genreId: options.genreId,
    seed: options.seed,
    preferredProfileIds: options.preferredProfileIds,
  });
  const timeline: ChordTimelineEntry[] = [];

  for (
    let startStepIndex = 0;
    startStepIndex < phraseStepCount;
    startStepIndex += CHORD_TIMELINE_SPAN_STEPS
  ) {
    const progressionIndex =
      Math.floor(startStepIndex / CHORD_TIMELINE_SPAN_STEPS) % progression.length;
    const endStepIndex = Math.min(
      phraseStepCount,
      startStepIndex + CHORD_TIMELINE_SPAN_STEPS
    );
    const degreeIndex = progression[progressionIndex] ?? progression[0] ?? 0;

    timeline.push({
      progressionIndex,
      degreeIndex: isDominantLikeAnswerSetupEntry({
        themeStepCount: normalizedThemeStepCount,
        startStepIndex,
        endStepIndex,
      })
        ? 4
        : degreeIndex,
      startStepIndex,
      endStepIndex,
      startMeasure: Math.floor(startStepIndex / STEPS_PER_MEASURE) + 1,
      endMeasure: Math.ceil(endStepIndex / STEPS_PER_MEASURE) || 1,
    });
  }

  chordTimelineCache.set(cacheKey, timeline);
  return timeline;
}

function isDominantLikeAnswerSetupEntry(options: {
  themeStepCount: number;
  startStepIndex: number;
  endStepIndex: number;
}): boolean {
  return (
    resolvePhraseCadence({
      themeStepCount: options.themeStepCount,
      stepIndex: options.endStepIndex,
    }) === 'answer' &&
    resolvePhraseCadence({
      themeStepCount: options.themeStepCount,
      stepIndex: options.startStepIndex,
    }) !== 'answer'
  );
}

export function resolveChordTimelineEntryAtStep(options: {
  genreId: string;
  themeStepCount: number;
  stepIndex: number;
  seed: MusicSeed;
  preferredProfileIds?: readonly string[];
}): ChordTimelineEntry {
  const timeline = resolveChordTimeline(options);
  const phraseStepCount = Math.max(1, options.themeStepCount) * PHRASE_MEASURE_COUNT;
  const normalizedStepIndex =
    ((options.stepIndex % phraseStepCount) + phraseStepCount) % phraseStepCount;
  return (
    timeline.find(
      (entry) =>
        normalizedStepIndex >= entry.startStepIndex &&
        normalizedStepIndex < entry.endStepIndex
    ) ??
    timeline[0] ?? {
      progressionIndex: 0,
      degreeIndex: 0,
      startStepIndex: 0,
      endStepIndex: CHORD_TIMELINE_SPAN_STEPS,
      startMeasure: 1,
      endMeasure: 1,
    }
  );
}
