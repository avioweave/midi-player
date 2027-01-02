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

  it('reports a real voice model for every researched program (piano, chromatic percussion, guitar/bass, calliope, organ, free-reed, bowed strings, brass, reed, pipe); everything else is still the oscillator fallback', () => {
    const catalog = buildGmInstrumentCatalog();
    const modeled = new Set([
      0, 1, 2, 3, 4, 5, 6, 7, // piano family
      8, 9, 10, 11, 12, 13, 14, 15, // chromatic percussion (mallets + music box + dulcimer)
      16, 17, 18, 19, // organ
      20, 21, 22, 23, // free-reed
      24, 25, 27, 28, // guitar
      33, 34, 35, // bass
      40, 41, 42, 43, 45, // bowed strings (40-43) + pizzicato (45); tremolo (44) deferred
      56, 57, 58, 59, 60, 61, // brass
      64, 65, 66, 67, 68, 69, 70, 71, // reed woodwinds
      72, 73, 74, 75, 76, 77, 78, 79, // pipe woodwinds
      80, // calliope
    ]);
    const expectedNameByProgram: Record<number, string> = {
      0: 'piano',
      1: 'bright-acoustic-piano',
      2: 'electric-grand-piano',
      3: 'honky-tonk-piano',
      4: 'electric-piano-1',
      5: 'electric-piano-2',
      6: 'harpsichord',
      7: 'clavinet',
      8: 'celesta',
      9: 'glockenspiel',
      10: 'music-box',
      11: 'vibraphone',
      12: 'marimba',
      13: 'xylophone',
      14: 'tubular-bells',
      15: 'dulcimer',
      16: 'drawbar-organ',
      17: 'percussive-organ',
      18: 'rock-organ',
      19: 'church-organ',
      20: 'reed-organ',
      21: 'accordion',
      22: 'harmonica',
      23: 'tango-accordion',
      24: 'acoustic-guitar',
      25: 'acoustic-guitar',
      27: 'electric-guitar-clean',
      28: 'electric-guitar-clean',
      33: 'electric-bass',
      34: 'electric-bass',
      35: 'electric-bass',
      40: 'bowed-string',
      41: 'bowed-string',
      42: 'bowed-string',
      43: 'bowed-string',
      45: 'pizzicato-strings',
      56: 'brass',
      57: 'brass',
      58: 'brass',
      59: 'brass',
      60: 'brass',
      61: 'brass',
      64: 'soprano-sax',
      65: 'alto-sax',
      66: 'tenor-sax',
      67: 'baritone-sax',
      68: 'oboe',
      69: 'english-horn',
      70: 'bassoon',
      71: 'clarinet',
      72: 'piccolo',
      73: 'flute',
      74: 'recorder',
      75: 'pan-flute',
      76: 'blown-bottle',
      77: 'shakuhachi',
      78: 'whistle',
      79: 'ocarina',
      80: 'calliope',
    };
    for (const entry of catalog) {
      if (modeled.has(entry.program)) {
        expect(entry.hasVoiceModel).toBe(true);
        expect(entry.voiceModelName).toBe(expectedNameByProgram[entry.program]);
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
