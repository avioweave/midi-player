import { describe, expect, it } from 'vitest';
import {
  GM_FAMILIES,
  buildGmInstrumentCatalog,
  catalogEntriesForFamily,
  gmFamilyBySlug,
} from '../src/gm-instrument-catalog.ts';
import { GENERAL_MIDI_PROGRAM_NAMES } from '../src/program-profiles.ts';

describe('GM instrument catalog (128-program index, 16-family grouping)', () => {
  it('defines exactly 16 families covering 0-127 with no gaps or overlaps, 8 programs each', () => {
    expect(GM_FAMILIES).toHaveLength(16);
    const sorted = [...GM_FAMILIES].sort((a, b) => a.programRange[0] - b.programRange[0]);
    let expectedStart = 0;
    for (const family of sorted) {
      expect(family.programRange[0]).toBe(expectedStart);
      expect(family.programRange[1] - family.programRange[0]).toBe(7); // 8 programs, inclusive
      expectedStart = family.programRange[1] + 1;
    }
    expect(expectedStart).toBe(128);
  });

  it('every family has a unique id and a unique URL-safe slug', () => {
    const ids = new Set(GM_FAMILIES.map((f) => f.id));
    const slugs = new Set(GM_FAMILIES.map((f) => f.slug));
    expect(ids.size).toBe(16);
    expect(slugs.size).toBe(16);
    for (const slug of slugs) expect(slug).toMatch(/^[a-z0-9-]+$/);
  });

  it('the first family is Piano at programs 0-7 and the last is Sound Effects at 120-127', () => {
    const piano = GM_FAMILIES.find((f) => f.id === 0)!;
    expect(piano.name).toBe('Piano');
    expect(piano.programRange).toEqual([0, 7]);
    const last = GM_FAMILIES.find((f) => f.id === 15)!;
    expect(last.name).toBe('Sound Effects');
    expect(last.programRange).toEqual([120, 127]);
  });

  it('builds exactly 128 catalog rows, one per GM program, in program order', () => {
    const catalog = buildGmInstrumentCatalog();
    expect(catalog).toHaveLength(128);
    catalog.forEach((entry, index) => {
      expect(entry.program).toBe(index);
      expect(entry.name).toBe(GENERAL_MIDI_PROGRAM_NAMES[index]);
    });
  });

  it('assigns every row to the correct family by program range', () => {
    const catalog = buildGmInstrumentCatalog();
    expect(catalog[0].family.name).toBe('Piano');
    expect(catalog[7].family.name).toBe('Piano');
    expect(catalog[8].family.name).toBe('Chromatic Percussion');
    expect(catalog[23].family.name).toBe('Organ');
    expect(catalog[24].family.name).toBe('Guitar');
    expect(catalog[127].family.name).toBe('Sound Effects');
  });

  it('only programs 0-7 (Piano) report a real voice model today; everything else is the oscillator fallback', () => {
    const catalog = buildGmInstrumentCatalog();
    for (const entry of catalog) {
      if (entry.program <= 7) {
        expect(entry.hasVoiceModel).toBe(true);
        expect(entry.voiceModelName).toBe('piano');
      } else {
        expect(entry.hasVoiceModel).toBe(false);
        expect(entry.voiceModelName).toBeNull();
      }
    }
  });

  it('catalogEntriesForFamily returns exactly that family\'s 8 programs, in order', () => {
    const guitar = catalogEntriesForFamily(3);
    expect(guitar.map((e) => e.program)).toEqual([24, 25, 26, 27, 28, 29, 30, 31]);
    expect(guitar.every((e) => e.family.slug === 'guitar')).toBe(true);
  });

  it('gmFamilyBySlug resolves a known slug and returns null for an unknown one', () => {
    expect(gmFamilyBySlug('brass')?.programRange).toEqual([56, 63]);
    expect(gmFamilyBySlug('not-a-real-family')).toBeNull();
  });
});
