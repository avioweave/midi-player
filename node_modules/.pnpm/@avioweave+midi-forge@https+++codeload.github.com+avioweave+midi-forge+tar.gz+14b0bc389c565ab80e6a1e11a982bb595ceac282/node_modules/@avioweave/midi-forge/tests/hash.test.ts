import { describe, expect, it } from 'vitest';
import { hash2DWithSeed, registerHashLabel, deriveSeed, appendHashSeedLabel, appendHashSeedPart } from '../src/hash/seed.ts';

describe('hash/seed', () => {
  it('registerHashLabel is deterministic and distinct per label', () => {
    expect(registerHashLabel('foo')).toBe(registerHashLabel('foo'));
    expect(registerHashLabel('foo')).not.toBe(registerHashLabel('bar'));
  });

  it('hash2DWithSeed returns a stable value in [0, 1) for the same inputs', () => {
    const seed = registerHashLabel('test-seed');
    const a = hash2DWithSeed(seed, 3, 7);
    const b = hash2DWithSeed(seed, 3, 7);
    expect(a).toBe(b);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(1);
  });

  it('hash2DWithSeed is sensitive to each coordinate independently', () => {
    const seed = registerHashLabel('test-seed-2');
    const base = hash2DWithSeed(seed, 1, 1);
    expect(hash2DWithSeed(seed, 2, 1)).not.toBe(base);
    expect(hash2DWithSeed(seed, 1, 2)).not.toBe(base);
  });

  it('appendHashSeedLabel/Part change the seed deterministically', () => {
    const base = registerHashLabel('base');
    const withLabel = appendHashSeedLabel(base, registerHashLabel('extra'));
    const withPart = appendHashSeedPart(base, 42);
    expect(withLabel).not.toBe(base);
    expect(withPart).not.toBe(base);
    expect(appendHashSeedLabel(base, registerHashLabel('extra'))).toBe(withLabel);
  });

  it('deriveSeed is deterministic for numbers and strings, and distinct per input', () => {
    expect(deriveSeed(42)).toEqual(deriveSeed(42));
    expect(deriveSeed('hello')).toEqual(deriveSeed('hello'));
    expect(deriveSeed(42)).not.toEqual(deriveSeed(43));
    expect(deriveSeed('hello')).not.toEqual(deriveSeed('world'));
    expect(deriveSeed(42)).not.toEqual(deriveSeed('42'));
  });
});
