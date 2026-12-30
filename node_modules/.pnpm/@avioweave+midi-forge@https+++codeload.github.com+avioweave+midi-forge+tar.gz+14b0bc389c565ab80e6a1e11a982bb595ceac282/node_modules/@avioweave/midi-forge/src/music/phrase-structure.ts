/**
 * Phrase/cadence structure. Ported verbatim from bworlds'
 * `procedural-music-phrase-structure.ts` — already generic.
 */
export const PHRASE_MEASURE_COUNT = 8;
export const STEPS_PER_MEASURE = 8;

const CADENCE_WINDOW_STEPS = 4;

export type PhraseCadence = 'question' | 'answer' | 'neutral';

export function resolvePhraseCadence(options: {
  themeStepCount: number;
  stepIndex: number;
}): PhraseCadence {
  const phraseStepCount = resolvePhraseStepCount(options.themeStepCount);
  const phraseStep = resolvePhraseStep(options);
  const questionEndStep = Math.max(0, Math.floor(phraseStepCount / 2) - 1);
  const questionStartStep = Math.max(
    0,
    questionEndStep - (CADENCE_WINDOW_STEPS - 1)
  );
  const answerEndStep = phraseStepCount - 1;
  const answerStartStep = Math.max(
    questionEndStep + 1,
    answerEndStep - (CADENCE_WINDOW_STEPS - 1)
  );

  if (phraseStep >= questionStartStep && phraseStep <= questionEndStep) {
    return 'question';
  }
  if (phraseStep >= answerStartStep && phraseStep <= answerEndStep) {
    return 'answer';
  }
  return 'neutral';
}

export function resolvePhraseStepCount(themeStepCount: number): number {
  return Math.max(1, themeStepCount) * PHRASE_MEASURE_COUNT;
}

export function resolvePhraseStep(options: {
  themeStepCount: number;
  stepIndex: number;
}): number {
  const phraseStepCount = resolvePhraseStepCount(options.themeStepCount);
  return (
    ((options.stepIndex % phraseStepCount) + phraseStepCount) % phraseStepCount
  );
}
