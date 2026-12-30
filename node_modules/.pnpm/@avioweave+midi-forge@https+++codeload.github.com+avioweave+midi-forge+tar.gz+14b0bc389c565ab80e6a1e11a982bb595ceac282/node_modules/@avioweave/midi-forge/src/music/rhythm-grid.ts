/**
 * Rhythmic grid stepping. Ported verbatim from bworlds'
 * `procedural-music-rhythm-grid.ts` — already generic (the `theme`
 * parameter was already a plain data shape, not a world/tile type).
 */
export type RhythmicGridTheme = {
  noteDurationMs: number;
  rhythmPattern: readonly number[];
};

export type RhythmicGridStep = {
  stepDurationMultiplier: number;
  stepDurationMs: number;
};

export function resolveRhythmicGridStep(options: {
  theme: RhythmicGridTheme;
  stepIndex: number;
  tempoMultiplier: number;
}): RhythmicGridStep {
  const stepDurationMultiplier =
    options.theme.rhythmPattern[
      options.stepIndex % options.theme.rhythmPattern.length
    ] ?? 1;

  return {
    stepDurationMultiplier,
    stepDurationMs:
      (options.theme.noteDurationMs * stepDurationMultiplier) /
      Math.max(0.01, options.tempoMultiplier),
  };
}
