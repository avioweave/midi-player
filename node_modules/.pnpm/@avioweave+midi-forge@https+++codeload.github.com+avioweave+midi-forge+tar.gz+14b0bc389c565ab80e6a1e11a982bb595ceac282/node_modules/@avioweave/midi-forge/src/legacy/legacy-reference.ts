/**
 * Legacy reference calculator — NOT part of the generator's public API.
 *
 * Reproduces just enough of bworlds' tile-driven duration logic
 * (`resolveMusicTheme`'s region-selection branches +
 * `resolveProceduralMusicSongDurationMs`'s duration-range/hash math,
 * both read verbatim from
 * apps/web/src/procedural-music.ts and procedural-music-song.ts) so
 * tests can compute "what would the old (tileKind, contextType,
 * clusterX, clusterY) system have produced" without pulling in
 * bworlds' full app (Web Audio sink, `@kognabo/*` packages, etc.).
 *
 * Used only by tests/legacy-comparison.test.ts, to back the
 * old-vs-new structural-equivalence check the porting task required.
 */
import { hash2DWithSeed, registerHashLabel } from '../hash/seed.ts';

export type LegacyThemeId =
  | 'frontier-plains' | 'deep-forest' | 'coastal-shore' | 'town-square'
  | 'ridge-pass' | 'cavern-echo' | 'interior-hall';

const LEGACY_THEME_STEP_COUNTS: Record<LegacyThemeId, number> = {
  'frontier-plains': 8,
  'deep-forest': 8,
  'coastal-shore': 8,
  'town-square': 8,
  'ridge-pass': 8,
  'cavern-echo': 8,
  'interior-hall': 8,
};

/** Verbatim port of resolveMusicTheme's region-selection branches. */
export function resolveLegacyThemeId(options: {
  tileKind?: string;
  contextType?: string;
  poiType?: string;
}): LegacyThemeId {
  const resolvedKind = options.poiType ?? options.tileKind;
  if (
    options.contextType === 'cave' || options.contextType === 'dungeon' ||
    resolvedKind === 'cave' || resolvedKind === 'dungeon'
  ) {
    return 'cavern-echo';
  }
  if (
    options.contextType === 'building' || resolvedKind === 'floor' ||
    resolvedKind === 'shop' || resolvedKind === 'stairsUp' || resolvedKind === 'stairsDown'
  ) {
    return 'interior-hall';
  }
  if (options.contextType === 'town' || resolvedKind === 'town') {
    return 'town-square';
  }
  if (resolvedKind === 'forest') {
    return 'deep-forest';
  }
  if (
    resolvedKind === 'shore' || resolvedKind === 'dock' || resolvedKind === 'ocean' ||
    resolvedKind === 'ship' || resolvedKind === 'lighthouse'
  ) {
    return 'coastal-shore';
  }
  if (resolvedKind === 'mountain' || resolvedKind === 'observatory' || resolvedKind === 'quarry') {
    return 'ridge-pass';
  }
  return 'frontier-plains';
}

const LEGACY_DURATION_SEED = registerHashLabel('music-song-duration');

type LegacyEncounterMode = 'ambient' | 'battle' | 'boss';

/** Verbatim port of getMusicSongDurationRange's branches. */
function legacyDurationRange(options: {
  tileKind?: string;
  contextType?: string;
  encounterMode?: LegacyEncounterMode;
}): { minDurationMs: number; maxDurationMs: number } {
  const encounterMode = options.encounterMode ?? 'ambient';
  if (encounterMode === 'battle') return { minDurationMs: 60_000, maxDurationMs: 120_000 };
  if (encounterMode === 'boss') return { minDurationMs: 180_000, maxDurationMs: 360_000 };
  if (options.contextType === 'town' || options.tileKind === 'town') {
    return { minDurationMs: 120_000, maxDurationMs: 180_000 };
  }
  if (options.contextType === 'overworld') return { minDurationMs: 120_000, maxDurationMs: 180_000 };
  if (options.contextType === 'building') return { minDurationMs: 90_000, maxDurationMs: 135_000 };
  return { minDurationMs: 96_000, maxDurationMs: 150_000 };
}

function roundToNearestThousand(value: number): number {
  return Math.max(1_000, Math.round(value / 1_000) * 1_000);
}

/** Verbatim port of resolveProceduralMusicSongDurationMs. */
export function resolveLegacySongDurationMs(options: {
  tileKind?: string;
  contextType?: string;
  clusterX?: number;
  clusterY?: number;
  encounterMode?: LegacyEncounterMode;
}): number {
  const themeId = resolveLegacyThemeId(options);
  const { minDurationMs, maxDurationMs } = legacyDurationRange(options);
  const clusterX = options.clusterX ?? 0;
  const clusterY = options.clusterY ?? 0;
  const durationSignal = hash2DWithSeed(
    LEGACY_DURATION_SEED,
    clusterX + themeId.length * 17,
    clusterY - themeId.length * 13
  );
  const unroundedDuration = minDurationMs + (maxDurationMs - minDurationMs) * durationSignal;
  return roundToNearestThousand(unroundedDuration);
}

export function legacyThemeStepCount(themeId: LegacyThemeId): number {
  return LEGACY_THEME_STEP_COUNTS[themeId];
}

/**
 * Deterministic string key for a legacy (tileKind, contextType, clusterX,
 * clusterY) combo, usable directly as a MIDI Forge string seed so a test
 * can compare "the old combo" against "the new seed" for the same input.
 */
export function legacyPositionToSeedInput(options: {
  tileKind?: string;
  contextType?: string;
  clusterX?: number;
  clusterY?: number;
}): string {
  return [
    options.tileKind ?? '',
    options.contextType ?? '',
    options.clusterX ?? 0,
    options.clusterY ?? 0,
  ].join(':');
}
