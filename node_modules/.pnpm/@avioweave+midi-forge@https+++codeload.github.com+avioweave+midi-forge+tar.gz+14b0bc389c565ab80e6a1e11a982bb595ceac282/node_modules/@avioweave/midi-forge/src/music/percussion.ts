/**
 * Percussion groove engine.
 *
 * Adapted from bworlds' `procedural-music-percussion.ts`. Kept: the
 * core groove mechanics — hash-driven pattern selection, cadence-aware
 * fills ("answer" cadences get busier fills), a ghost-hit insertion,
 * a cymbal-swell on strong question-phrase endings, and kick
 * reinforcement on chord changes. All genuinely reusable rhythm logic,
 * unchanged in spirit.
 *
 * Changed: bworlds hardcoded three *per-region* pattern families
 * (`deep-forest` got sparse "forest" patterns, `town-square` got
 * upbeat "town" patterns, everything else got "generic" patterns) —
 * that was really a bootleg genre-styling mechanism wearing a
 * tile-theme costume. MIDI Forge makes that explicit: patterns are
 * selected by `grooveDensity` (a genre preset knob, see genres.ts)
 * instead of by region id. `clusterX/clusterY` become `seed`.
 *
 * Dropped: the Web Audio timbre/brightness/waveform shaping bworlds
 * applied per-hit (that only matters for its custom synth voices, not
 * a General MIDI export) — see README "left behind".
 */
import { hash2DWithSeed, registerHashLabel, type MusicSeed } from '../hash/seed.ts';
import type { PhraseCadence } from './phrase-structure.ts';
import {
  resolvePercussionVoice,
  type PercussionFamily,
} from './percussion-voices.ts';

export type GrooveRole = 'kick' | 'accent' | 'pulse' | 'texture';
export type GrooveDensity = 'sparse' | 'medium' | 'busy';

export type PercussionHit = {
  grooveRole: GrooveRole;
  ghost?: boolean;
  cymbalSwell?: boolean;
  semitones: number;
  offsetRatio: number;
  durationRatio: number;
  volumeMultiplier: number;
};

export type PercussionNote = {
  role: 'percussion';
  instrumentId: string;
  startMs: number;
  durationMs: number;
  midiNote: number;
  velocity: number;
  grooveRole: GrooveRole;
};

const PATTERN_SEED = registerHashLabel('midi-forge-percussion-pattern');
const GHOST_NOTE_SEED = registerHashLabel('midi-forge-percussion-ghost');
const VELOCITY_SEED = registerHashLabel('midi-forge-percussion-velocity');
const VOICE_VARIATION_SEED = registerHashLabel('midi-forge-percussion-voice-variation');
const MEASURE_CYCLE_LENGTH = 2;

function hit(
  grooveRole: GrooveRole,
  semitones: number,
  offsetRatio: number,
  durationRatio: number,
  volumeMultiplier: number,
  overrides: Partial<Pick<PercussionHit, 'ghost' | 'cymbalSwell'>> = {}
): PercussionHit {
  return {
    grooveRole,
    semitones,
    offsetRatio,
    durationRatio,
    volumeMultiplier,
    ghost: overrides.ghost ?? false,
    cymbalSwell: overrides.cymbalSwell ?? false,
  };
}

const SPARSE_PULSE_PATTERNS: readonly (readonly PercussionHit[])[] = [
  [hit('kick', -12, 0, 0.18, 0.84), hit('pulse', 0, 0.5, 0.14, 1.0)],
  [hit('kick', -12, 0, 0.16, 0.82), hit('texture', -3, 0.74, 0.16, 0.9)],
];
const MEDIUM_PULSE_PATTERNS: readonly (readonly PercussionHit[])[] = [
  [hit('kick', -12, 0, 0.2, 0.86), hit('texture', -2, 0.34, 0.16, 1), hit('pulse', 0, 0.68, 0.12, 1.1)],
  [hit('texture', -3, 0.22, 0.18, 0.92), hit('pulse', 0, 0.3, 0.12, 1.1), hit('accent', -1, 0.62, 0.16, 1.0)],
];
const BUSY_PULSE_PATTERNS: readonly (readonly PercussionHit[])[] = [
  [hit('kick', -12, 0, 0.16, 0.84), hit('pulse', 0, 0.18, 0.12, 1.1), hit('texture', -3, 0.42, 0.16, 0.9), hit('pulse', 0, 0.7, 0.12, 1.14)],
  [hit('kick', -12, 0, 0.18, 0.84), hit('accent', -1, 0.26, 0.14, 1.0), hit('pulse', 0, 0.5, 0.12, 1.12), hit('texture', -3, 0.74, 0.14, 0.9)],
];

const PULSE_PATTERNS_BY_DENSITY: Record<GrooveDensity, readonly (readonly PercussionHit[])[]> = {
  sparse: SPARSE_PULSE_PATTERNS,
  medium: MEDIUM_PULSE_PATTERNS,
  busy: BUSY_PULSE_PATTERNS,
};

function fillPatternFor(density: GrooveDensity): readonly PercussionHit[] {
  switch (density) {
    case 'sparse':
      return [
        hit('kick', -12, 0, 0.2, 0.86),
        hit('pulse', 0, 0.5, 0.14, 1.0),
        hit('accent', 7, 0.84, 0.18, 1.04, {}),
      ];
    case 'busy':
      return [
        hit('kick', -12, 0, 0.24, 0.9),
        hit('texture', -3, 0.3, 0.16, 1.02),
        hit('accent', -1, 0.56, 0.16, 1.06),
        hit('pulse', 0, 0.76, 0.12, 1.16),
        hit('accent', 7, 0.88, 0.14, 1.08, {}),
      ];
    case 'medium':
    default:
      return [
        hit('kick', -12, 0, 0.22, 0.88),
        hit('pulse', 0, 0.22, 0.12, 1.14),
        hit('accent', -1, 0.5, 0.18, 1.08),
        hit('texture', -3, 0.76, 0.14, 1.02),
      ];
  }
}

/** Builds one step's worth of percussion notes for the given groove settings. */
export function createPercussionNotes(options: {
  grooveDensity: GrooveDensity;
  stepIndex: number;
  phraseStep: number;
  cadence: PhraseCadence;
  chordChange?: boolean;
  startMs: number;
  stepDurationMs: number;
  rootMidiNote: number;
  baseInstrumentId: string;
  baseVolume: number;
  seed: MusicSeed;
}): PercussionNote[] {
  const basePattern = resolvePercussionPattern(options);
  const withGhost = addGhostHit(basePattern, options);
  const withSwell = addCymbalSwell(withGhost, options);
  const pattern = alignToChordChange(withSwell, options.chordChange === true);

  const notes: PercussionNote[] = [];
  for (let index = 0; index < pattern.length; index += 1) {
    const hitEntry = pattern[index]!;
    const family = familyForGrooveRole(hitEntry);
    const voiceCycleOffset = resolveVoiceCycleOffset({
      family,
      grooveRole: hitEntry.grooveRole,
      stepIndex: options.stepIndex,
      phraseStep: options.phraseStep,
      seed: options.seed,
    });
    const voice = resolvePercussionVoice({ family, noteIndex: index + voiceCycleOffset });
    const velocitySignal = hash2DWithSeed(
      VELOCITY_SEED,
      options.seed.a + options.stepIndex * 17 + index * 31,
      options.seed.b + options.phraseStep * 23
    );
    const [velocityMin, velocityMax] = velocityRangeForRole(hitEntry.grooveRole);
    const velocityJitter = velocityMin + (velocityMax - velocityMin) * velocitySignal;
    const fillBoost = options.cadence === 'answer' ? fillBoostForRole(hitEntry.grooveRole) : 1;
    const rawVelocity =
      options.baseVolume *
      hitEntry.volumeMultiplier *
      voice.velocityMultiplier *
      velocityJitter *
      fillBoost;
    const velocity = Math.max(1, Math.min(127, Math.round(rawVelocity * 127)));

    notes.push({
      role: 'percussion',
      instrumentId: `${options.baseInstrumentId}:perc-${voice.id}:${index}:groove-${hitEntry.grooveRole}${hitEntry.ghost ? ':ghost' : ''}${hitEntry.cymbalSwell ? ':swell' : ''}`,
      startMs: Math.round(options.startMs + options.stepDurationMs * hitEntry.offsetRatio),
      durationMs: Math.max(
        24,
        Math.round(options.stepDurationMs * hitEntry.durationRatio * voice.durationMultiplier)
      ),
      midiNote: voice.midiNote,
      velocity,
      grooveRole: hitEntry.grooveRole,
    });
  }
  return notes;
}

function resolvePercussionPattern(options: {
  grooveDensity: GrooveDensity;
  cadence: PhraseCadence;
  seed: MusicSeed;
  stepIndex: number;
  phraseStep: number;
}): readonly PercussionHit[] {
  if (options.cadence === 'answer') {
    return fillPatternFor(options.grooveDensity);
  }
  const pool = PULSE_PATTERNS_BY_DENSITY[options.grooveDensity];
  const measureIndex = Math.floor(options.stepIndex / 4) % MEASURE_CYCLE_LENGTH;
  const phraseVariation = Math.floor(Math.floor(options.phraseStep / 4) / 4) % 2;
  const baseIndex = Math.floor(
    hash2DWithSeed(PATTERN_SEED, options.seed.a + measureIndex * 13, options.seed.b - measureIndex * 5) *
      pool.length
  );
  return pool[(baseIndex + phraseVariation) % pool.length] ?? pool[0]!;
}

function addGhostHit(
  pattern: readonly PercussionHit[],
  options: { cadence: PhraseCadence; seed: MusicSeed; stepIndex: number; phraseStep: number }
): readonly PercussionHit[] {
  if (options.cadence !== 'neutral') return pattern;
  if (options.stepIndex % 4 !== 3 || options.phraseStep % 8 !== 5) return pattern;
  const signal = hash2DWithSeed(
    GHOST_NOTE_SEED,
    options.seed.a + options.stepIndex * 19,
    options.seed.b + options.phraseStep * 29
  );
  return [...pattern, hit('texture', -7, signal > 0.74 ? 0.88 : 0.12, 0.08, 1.2, { ghost: true })].sort(
    (left, right) => left.offsetRatio - right.offsetRatio
  );
}

function addCymbalSwell(
  pattern: readonly PercussionHit[],
  options: { cadence: PhraseCadence; phraseStep: number }
): readonly PercussionHit[] {
  if (options.cadence !== 'question' || options.phraseStep % 8 !== 7) return pattern;
  return [...pattern, hit('accent', 5, 0.88, 0.28, 0.92, { cymbalSwell: true })].sort(
    (left, right) => left.offsetRatio - right.offsetRatio
  );
}

function alignToChordChange(
  pattern: readonly PercussionHit[],
  chordChange: boolean
): readonly PercussionHit[] {
  if (!chordChange) return pattern;
  const aligned = pattern.map((entry) => ({ ...entry }));
  const downbeatKickIndex = aligned.findIndex(
    (entry) => entry.grooveRole === 'kick' && entry.offsetRatio <= 0.08
  );
  if (downbeatKickIndex >= 0) {
    aligned[downbeatKickIndex] = {
      ...aligned[downbeatKickIndex]!,
      volumeMultiplier: aligned[downbeatKickIndex]!.volumeMultiplier * 1.18,
    };
    return aligned;
  }
  return [hit('kick', -12, 0, 0.18, 0.92), ...aligned];
}

function familyForGrooveRole(entry: PercussionHit): PercussionFamily {
  switch (entry.grooveRole) {
    case 'kick':
      return 'kick';
    case 'pulse':
      return 'shaker';
    case 'texture':
      return 'hand-percussion';
    case 'accent':
      return entry.cymbalSwell || entry.offsetRatio >= 0.74 ? 'cymbals' : 'snare';
  }
}

function velocityRangeForRole(role: GrooveRole): [number, number] {
  switch (role) {
    case 'kick':
      return [0.92, 1.1];
    case 'accent':
      return [0.98, 1.16];
    case 'pulse':
      return [0.72, 1.14];
    case 'texture':
      return [0.64, 1.08];
  }
}

function fillBoostForRole(role: GrooveRole): number {
  switch (role) {
    case 'kick':
      return 1.08;
    case 'accent':
      return 1.2;
    case 'pulse':
      return 1.14;
    case 'texture':
      return 1.1;
  }
}

function resolveVoiceCycleOffset(options: {
  family: PercussionFamily;
  grooveRole: GrooveRole;
  stepIndex: number;
  phraseStep: number;
  seed: MusicSeed;
}): number {
  const cycleIndex = Math.floor(options.stepIndex / MEASURE_CYCLE_LENGTH);
  const signal = hash2DWithSeed(
    VOICE_VARIATION_SEED,
    options.seed.a + cycleIndex * 17 + options.family.length * 29 + options.grooveRole.length * 37,
    options.seed.b + options.phraseStep * 13
  );
  return cycleIndex + Math.floor(signal * 3);
}
