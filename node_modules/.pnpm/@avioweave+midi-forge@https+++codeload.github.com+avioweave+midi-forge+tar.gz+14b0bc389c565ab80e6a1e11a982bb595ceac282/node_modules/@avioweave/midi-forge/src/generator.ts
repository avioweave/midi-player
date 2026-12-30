/**
 * Generator core — the new seed + genre + mood/length API.
 *
 * This is the direct replacement for bworlds' tile-driven entry points
 * (`resolveMusicTheme`, `createProceduralMusicSong`,
 * `resolveProceduralMusicSongDurationMs`). See README "Old vs new API"
 * for the full before/after signature comparison and the structural
 * equivalence check.
 *
 * Composition approach: this reuses the ported harmony/rhythm/phrase
 * machinery faithfully (chord progression -> chord timeline ->
 * harmonic plan -> rhythm grid -> phrase cadence, all unchanged
 * algorithms from bworlds). What it does NOT port is bworlds'
 * `procedural-music-harmony.ts` melodic contour/motif engine — a
 * ~58KB file whose "where is the melody allowed to go next" logic was
 * tightly coupled to world-position motif memory
 * (`procedural-music-location-memory.ts`) and NPC motifs
 * (`procedural-music-npc-motif.ts`), neither of which has any meaning
 * outside a tile world. In its place, this generator walks the genre's
 * `stepPattern` (a scale-degree contour, same *shape* of input bworlds'
 * per-region `stepPattern` always was) and layers a small seed-driven
 * embellishment on top. See README "left behind" for the full list.
 */
import { deriveSeed, hash2DWithSeed, registerHashLabel, type MusicSeed } from './hash/seed.ts';
import { resolveRootMidiNote, resolveScaleDegreeMidiNote, type ScaleMap, createScaleMap } from './music/scale.ts';
import { resolvePhraseCadence, resolvePhraseStep, PHRASE_MEASURE_COUNT } from './music/phrase-structure.ts';
import { resolveRhythmicGridStep } from './music/rhythm-grid.ts';
import { resolveHarmonicPlanEntryAtStep, type HarmonicPlanTheme } from './music/harmonic-plan.ts';
import { createPercussionNotes, type PercussionNote } from './music/percussion.ts';
import { resolveGeneralMidiMetadataForRole, type InstrumentRole } from './music/general-midi.ts';
import { resolveGenrePreset, modeScaleFor, type GenreId, type GenrePreset } from './genres.ts';

export type Mood = 'bright' | 'mellow' | 'tense';

export type GenerateOptions = {
  /** Any number or string. Same seed + same genre + same mood/length always produces the same song. */
  seed: number | string;
  genre: GenreId;
  mood?: Mood;
  /** Overrides the genre's default duration range when given. */
  lengthMs?: number;
};

export type GeneratedNote = {
  role: InstrumentRole;
  /** MIDI note number (0-127), already includes octave placement. */
  midiNote: number;
  /** MIDI velocity (1-127). */
  velocity: number;
  startMs: number;
  durationMs: number;
  /** General MIDI program number for this role/genre (null for percussion, which uses channel 10). */
  programNumber: number | null;
};

export type SongSection = {
  id: 'intro' | 'a' | 'b' | 'outro';
  label: string;
  startMs: number;
  durationMs: number;
};

export type GeneratedSong = {
  seed: MusicSeed;
  seedInput: number | string;
  genre: GenreId;
  mood: Mood;
  tempoBpm: number;
  durationMs: number;
  rootMidiNote: number;
  phraseCount: number;
  sections: readonly SongSection[];
  notes: readonly GeneratedNote[];
};

const MOOD_SEED = registerHashLabel('midi-forge-mood-tempo');
const EMBELLISH_SEED = registerHashLabel('midi-forge-melody-embellish');
const OCTAVE_BOOST_SEED = registerHashLabel('midi-forge-octave-boost');
const DURATION_SEED = registerHashLabel('midi-forge-song-duration');

const MOOD_TEMPO_MULTIPLIER: Record<Mood, number> = {
  bright: 1.04,
  mellow: 0.88,
  tense: 1.12,
};
const MOOD_VOLUME_MULTIPLIER: Record<Mood, number> = {
  bright: 1,
  mellow: 0.82,
  tense: 1.06,
};

function roundToNearestThousand(value: number): number {
  return Math.max(1_000, Math.round(value / 1_000) * 1_000);
}

/** Generic role-selection cycle. Same 8-step pattern bworlds used ( selectInstrumentRole). */
function selectInstrumentRole(stepIndex: number): InstrumentRole {
  const phase = ((stepIndex % 8) + 8) % 8;
  if (phase === 0 || phase === 4) return 'bass';
  if (phase === 1 || phase === 5) return 'harmony';
  if (phase === 2 || phase === 6) return 'lead';
  return 'percussion';
}

function resolveSongDurationMs(preset: GenrePreset, seed: MusicSeed, override?: number): number {
  if (override !== undefined) {
    return roundToNearestThousand(override);
  }
  const signal = hash2DWithSeed(
    DURATION_SEED,
    seed.a + preset.id.length * 17,
    seed.b - preset.id.length * 13
  );
  const value = preset.minDurationMs + (preset.maxDurationMs - preset.minDurationMs) * signal;
  return roundToNearestThousand(value);
}

function buildSections(durationMs: number): SongSection[] {
  // Intro / A / B(repeated) / Outro, proportioned like a radio-length
  // instrumental: short intro and outro bookending roughly equal A/B halves.
  const introMs = Math.round(durationMs * 0.08);
  const outroMs = Math.round(durationMs * 0.08);
  const bodyMs = durationMs - introMs - outroMs;
  const aMs = Math.round(bodyMs * 0.5);
  const bMs = bodyMs - aMs;
  let cursor = 0;
  const sections: SongSection[] = [];
  const push = (id: SongSection['id'], label: string, length: number) => {
    sections.push({ id, label, startMs: cursor, durationMs: length });
    cursor += length;
  };
  push('intro', 'Intro', introMs);
  push('a', 'A', aMs);
  push('b', 'B', bMs);
  push('outro', 'Outro', outroMs);
  return sections;
}

/**
 * Generates a full instrumental for the given seed + genre (+ optional
 * mood/length). Deterministic: identical input always returns an
 * identical song (verified in tests/determinism.test.ts).
 */
export function generateSong(options: GenerateOptions): GeneratedSong {
  const seed = deriveSeed(options.seed);
  const preset = resolveGenrePreset(options.genre);
  const mood: Mood = options.mood ?? 'bright';
  const scale = modeScaleFor(preset);
  const rootMidiNote = resolveRootMidiNote(preset.rootHz);
  const scaleMap: ScaleMap = createScaleMap({ rootMidiNote, scale });
  const durationMs = resolveSongDurationMs(preset, seed, options.lengthMs);
  const tempoMultiplier = MOOD_TEMPO_MULTIPLIER[mood];
  const volumeMultiplier = MOOD_VOLUME_MULTIPLIER[mood];
  const tempoBpm = Math.round(preset.tempoBpm * tempoMultiplier);

  const harmonicTheme: HarmonicPlanTheme = {
    id: preset.id,
    scale,
    stepPattern: preset.stepPattern,
  };
  const rhythmTheme = { noteDurationMs: 60_000 / preset.tempoBpm, rhythmPattern: preset.rhythmPattern };

  const notes: GeneratedNote[] = [];
  let elapsedMs = 0;
  let stepIndex = 0;
  let phraseCount = 0;
  let lastPhraseStep = -1;

  while (elapsedMs < durationMs) {
    const rhythmStep = resolveRhythmicGridStep({
      theme: rhythmTheme,
      stepIndex,
      tempoMultiplier,
    });
    const phraseStep = resolvePhraseStep({
      themeStepCount: preset.stepPattern.length,
      stepIndex,
    });
    if (phraseStep < lastPhraseStep) {
      phraseCount += 1;
    }
    lastPhraseStep = phraseStep;
    const cadence = resolvePhraseCadence({
      themeStepCount: preset.stepPattern.length,
      stepIndex,
    });
    const harmonicEntry = resolveHarmonicPlanEntryAtStep(harmonicTheme, stepIndex, seed);
    const role = selectInstrumentRole(stepIndex);
    const startMs = Math.round(elapsedMs);

    if (role === 'percussion') {
      const hitCount = createPercussionNotes({
        grooveDensity: preset.grooveDensity,
        stepIndex,
        phraseStep,
        cadence,
        chordChange: harmonicEntry.startStepIndex === stepIndex,
        startMs,
        stepDurationMs: rhythmStep.stepDurationMs,
        rootMidiNote,
        baseInstrumentId: `${preset.id}:percussion`,
        baseVolume: 0.55 * volumeMultiplier,
        seed,
      });
      for (const hitNote of hitCount) {
        notes.push(toGeneratedNote(hitNote));
      }
    } else {
      const degreeOffset = resolveMelodyDegreeOffset({
        preset,
        role,
        stepIndex,
        harmonicDegreeIndex: harmonicEntry.degreeIndex,
        seed,
      });
      const midiNote = clampMidiNote(
        resolveScaleDegreeMidiNote({ scaleMap, degreeIndex: degreeOffset }) +
          roleOctaveShift(role) +
          resolveOctaveBoost({ role, cadence, seed, stepIndex })
      );
      const velocity = resolveVelocity({ role, cadence, volumeMultiplier });
      const durationMs2 = Math.round(
        rhythmStep.stepDurationMs * roleDurationRatio(role)
      );
      notes.push({
        role,
        midiNote,
        velocity,
        startMs,
        durationMs: Math.max(60, durationMs2),
        programNumber: resolveProgramNumber(preset, role),
      });
    }

    elapsedMs += rhythmStep.stepDurationMs;
    stepIndex += 1;
  }

  return {
    seed,
    seedInput: options.seed,
    genre: options.genre,
    mood,
    tempoBpm,
    durationMs,
    rootMidiNote,
    phraseCount: Math.max(1, phraseCount),
    sections: buildSections(durationMs),
    notes,
  };
}

function toGeneratedNote(perc: PercussionNote): GeneratedNote {
  return {
    role: 'percussion',
    midiNote: perc.midiNote,
    velocity: perc.velocity,
    startMs: perc.startMs,
    durationMs: perc.durationMs,
    programNumber: null,
  };
}

function resolveMelodyDegreeOffset(options: {
  preset: GenrePreset;
  role: InstrumentRole;
  stepIndex: number;
  harmonicDegreeIndex: number;
  seed: MusicSeed;
}): number {
  const patternIndex = ((options.stepIndex % options.preset.stepPattern.length) +
    options.preset.stepPattern.length) % options.preset.stepPattern.length;
  const contourDegree = options.preset.stepPattern[patternIndex] ?? 0;

  if (options.role === 'bass') {
    // Bass anchors to the chord's harmonic root degree, dropped an octave.
    return options.harmonicDegreeIndex - 7;
  }
  if (options.role === 'harmony') {
    // Harmony states the chord root a third above (a simple triadic voicing).
    return options.harmonicDegreeIndex + 2;
  }

  // Lead: walk the genre contour, nudged toward the active chord tone
  // and lightly embellished by the seed so repeated phrases vary.
  const embellishSignal = hash2DWithSeed(
    EMBELLISH_SEED,
    options.seed.a + options.stepIndex * 11,
    options.seed.b - options.stepIndex * 7
  );
  const embellishment = embellishSignal > 0.82 ? 1 : embellishSignal < 0.12 ? -1 : 0;
  return contourDegree + options.harmonicDegreeIndex + embellishment;
}

function resolveOctaveBoost(options: {
  role: InstrumentRole;
  cadence: ReturnType<typeof resolvePhraseCadence>;
  seed: MusicSeed;
  stepIndex: number;
}): number {
  if (options.role !== 'lead' || options.cadence !== 'question') {
    return 0;
  }
  const signal = hash2DWithSeed(
    OCTAVE_BOOST_SEED,
    options.seed.a + options.stepIndex,
    options.seed.b
  );
  return signal > 0.92 ? 12 : 0;
}

function roleOctaveShift(role: InstrumentRole): number {
  switch (role) {
    case 'bass':
      return -12;
    case 'harmony':
      return -12;
    default:
      return 0;
  }
}

function roleDurationRatio(role: InstrumentRole): number {
  switch (role) {
    case 'bass':
      return 1.08;
    case 'harmony':
      return 1.18;
    default:
      return 0.92;
  }
}

function resolveVelocity(options: {
  role: InstrumentRole;
  cadence: ReturnType<typeof resolvePhraseCadence>;
  volumeMultiplier: number;
}): number {
  const base = options.role === 'lead' ? 100 : options.role === 'bass' ? 92 : 78;
  const cadenceBoost = options.cadence === 'answer' ? 1.08 : options.cadence === 'question' ? 1.02 : 1;
  return Math.max(1, Math.min(127, Math.round(base * cadenceBoost * options.volumeMultiplier)));
}

function resolveProgramNumber(preset: GenrePreset, role: InstrumentRole): number | null {
  const override = preset.programOverrides[role];
  if (override !== undefined) return override;
  return resolveGeneralMidiMetadataForRole(role).programNumber;
}

function clampMidiNote(midiNote: number): number {
  return Math.max(0, Math.min(127, Math.round(midiNote)));
}
