import { describe, expect, it } from 'vitest';
import { resolvePhraseCadence, resolvePhraseStep, PHRASE_MEASURE_COUNT } from '../src/music/phrase-structure.ts';
import { resolveRhythmicGridStep } from '../src/music/rhythm-grid.ts';

describe('music/phrase-structure', () => {
  const themeStepCount = 8;

  it('cycles phraseStep within [0, phraseStepCount)', () => {
    const phraseStepCount = themeStepCount * PHRASE_MEASURE_COUNT;
    for (const stepIndex of [0, 1, phraseStepCount - 1, phraseStepCount, phraseStepCount * 3 + 2]) {
      const step = resolvePhraseStep({ themeStepCount, stepIndex });
      expect(step).toBeGreaterThanOrEqual(0);
      expect(step).toBeLessThan(phraseStepCount);
    }
  });

  it('labels the first half of a phrase as question and the tail as answer', () => {
    const phraseStepCount = themeStepCount * PHRASE_MEASURE_COUNT;
    const questionCadence = resolvePhraseCadence({
      themeStepCount,
      stepIndex: Math.floor(phraseStepCount / 2) - 2,
    });
    const answerCadence = resolvePhraseCadence({
      themeStepCount,
      stepIndex: phraseStepCount - 1,
    });
    expect(questionCadence).toBe('question');
    expect(answerCadence).toBe('answer');
  });
});

describe('music/rhythm-grid', () => {
  it('scales step duration by the rhythm pattern and tempo multiplier', () => {
    const theme = { noteDurationMs: 400, rhythmPattern: [1, 2, 0.5] };
    const step0 = resolveRhythmicGridStep({ theme, stepIndex: 0, tempoMultiplier: 1 });
    const step1 = resolveRhythmicGridStep({ theme, stepIndex: 1, tempoMultiplier: 1 });
    expect(step0.stepDurationMs).toBe(400);
    expect(step1.stepDurationMs).toBe(800);

    const sped = resolveRhythmicGridStep({ theme, stepIndex: 0, tempoMultiplier: 2 });
    expect(sped.stepDurationMs).toBe(200);
  });
});
