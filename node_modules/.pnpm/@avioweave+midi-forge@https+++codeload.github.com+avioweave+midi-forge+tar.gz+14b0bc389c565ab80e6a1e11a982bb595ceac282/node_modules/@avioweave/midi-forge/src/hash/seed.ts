/**
 * Deterministic seed/hash primitives.
 *
 * Ported faithfully from bworlds' `@kognabo/foundation/hash` package
 * (apps/web via packages/foundation/src/hash/*.ts). The algorithm itself
 * (FNV-1a style mixing + a final uint32 normalization to [0, 1)) is
 * unchanged bit-for-bit from the source; only the *inputs* change.
 *
 * In bworlds, `hash2DWithSeed(seed, x, y)` was fed `clusterX`/`clusterY`
 * (a tile-world position) as the "2D" coordinate. That positional pair
 * was, in effect, the only real entropy source baked into the whole
 * generator: two different tile positions gave two different songs,
 * two visits to the *same* tile position gave the identical song back.
 *
 * MIDI Forge keeps that exact hashing scheme but removes the "position"
 * framing. A `MusicSeed` here is just two signed 32-bit integers (think
 * of them as "seedA" / "seedB" - they still get run through the same
 * 2D hash function internally, but callers no longer need to pretend
 * they're world coordinates). See `resolveSeedSignal` / `deriveSeed`.
 */

export type HashSeed = number;

const FNV_OFFSET_BASIS = 2166136261;
const FNV_PRIME = 16777619;
const UINT32_RANGE = 4294967296; // 2 ** 32
const HASH_PART_SEPARATOR = 58; // ':' char code, matches bworlds exactly
const HASH_LABEL_CACHE_LIMIT = 4096;

function mixHashCharacter(hash: number, charCode: number): number {
  hash ^= charCode;
  return Math.imul(hash, FNV_PRIME);
}

function mixHashNumber(hash: number, value: number): number {
  // Byte-for-byte port of bworlds' mixHashNumber: truncate to an integer
  // and fold it in as four little-endian bytes.
  let normalized = Number.isFinite(value) ? Math.trunc(value) : 0;
  hash = mixHashCharacter(hash, normalized & 255);
  normalized >>= 8;
  hash = mixHashCharacter(hash, normalized & 255);
  normalized >>= 8;
  hash = mixHashCharacter(hash, normalized & 255);
  normalized >>= 8;
  return mixHashCharacter(hash, normalized & 255);
}

function normalizeHash(hash: number): number {
  return (hash >>> 0) / UINT32_RANGE;
}

const registeredHashLabels = new Map<string, number>();

/** Registers (and caches) a stable hash seed for a string label. */
export function registerHashLabel(label: string): HashSeed {
  const cached = registeredHashLabels.get(label);
  if (cached !== undefined) {
    return cached;
  }

  let hash = FNV_OFFSET_BASIS;
  for (let index = 0; index < label.length; index += 1) {
    hash = mixHashCharacter(hash, label.charCodeAt(index));
  }

  const normalizedHash = hash >>> 0;
  registeredHashLabels.set(label, normalizedHash);
  if (registeredHashLabels.size > HASH_LABEL_CACHE_LIMIT) {
    const oldest = registeredHashLabels.keys().next().value;
    if (oldest !== undefined) {
      registeredHashLabels.delete(oldest);
    }
  }
  return normalizedHash;
}

/** Registers several labels at once, returned as a lookup object keyed by label. */
export function registerHashSeeds<const TLabels extends readonly string[]>(
  labels: TLabels
): { [K in TLabels[number]]: HashSeed } {
  const result = {} as { [K in TLabels[number]]: HashSeed };
  for (const label of labels) {
    (result as Record<string, HashSeed>)[label] = registerHashLabel(label);
  }
  return result;
}

/** Appends another registered label's hash onto an existing seed. */
export function appendHashSeedLabel(
  seedHash: HashSeed,
  labelHash: number
): HashSeed {
  return appendHashSeedNumber(seedHash, labelHash);
}

/** Appends an arbitrary numeric part onto an existing seed. */
export function appendHashSeedPart(
  seedHash: HashSeed,
  value: number
): HashSeed {
  return appendHashSeedNumber(seedHash, value);
}

function appendHashSeedNumber(seedHash: HashSeed, value: number): HashSeed {
  return mixHashNumber(mixHashCharacter(seedHash >>> 0, HASH_PART_SEPARATOR), value);
}

/**
 * The core 2D hash: given a seed and two integer coordinates, returns a
 * deterministic value in [0, 1). bworlds called this with (clusterX,
 * clusterY); MIDI Forge calls it with (seedA + offsets, seedB + offsets)
 * instead — same function, different meaning for the two integers.
 */
export function hash2DWithSeed(seedHash: HashSeed, x: number, y: number): number {
  let hash = appendHashSeedNumber(seedHash, x);
  hash = appendHashSeedNumber(hash, y);
  return normalizeHash(hash);
}

/**
 * A MIDI Forge "seed": two signed integers derived deterministically from
 * the caller-supplied seed input (a number or string). This is the direct
 * generic replacement for bworlds' (clusterX, clusterY) pair — see the
 * module doc comment and README "Old vs new API" section.
 */
export type MusicSeed = Readonly<{ a: number; b: number }>;

const SEED_SPLIT_LABEL = registerHashLabel('midi-forge-seed-split');

/**
 * Turns a single seed value (number or string) into the two-integer
 * `MusicSeed` the rest of the generator's hashing expects. Any seed input
 * produces the same two integers every time (determinism requirement).
 */
export function deriveSeed(seed: number | string): MusicSeed {
  if (typeof seed === 'string') {
    const label = registerHashLabel(seed);
    return {
      a: label | 0,
      b: appendHashSeedPart(SEED_SPLIT_LABEL, label) | 0,
    };
  }
  const intSeed = Math.trunc(seed) | 0;
  return {
    a: intSeed,
    b: appendHashSeedPart(SEED_SPLIT_LABEL, intSeed) | 0,
  };
}
