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

  it('reports a real voice model for every researched program (piano, chromatic percussion, organ, free-reed, guitar, bass, strings, ensemble, brass, reed, pipe, synth lead/pad/effects); everything else is still the oscillator fallback', () => {
    const catalog = buildGmInstrumentCatalog();
    const modeled = new Set([
      0, 1, 2, 3, 4, 5, 6, 7, // piano family
      8, 9, 10, 11, 12, 13, 14, 15, // chromatic percussion (mallets + music box + dulcimer)
      16, 17, 18, 19, // organ
      20, 21, 22, 23, // free-reed
      24, 25, 26, 27, 28, 29, 30, 31, // guitar (full family)
      32, 33, 34, 35, 36, 37, 38, 39, // bass (full family)
      40, 41, 42, 43, 44, 45, 46, 47, // strings (full family)
      48, 49, 50, 51, 52, 53, 54, 55, // ensemble (full family)
      56, 57, 58, 59, 60, 61, // brass
      64, 65, 66, 67, 68, 69, 70, 71, // reed woodwinds
      72, 73, 74, 75, 76, 77, 78, 79, // pipe woodwinds
      80, // calliope (see synth-lead-family-voices.ts for the 80/82 mapping note)
      81, 82, 83, 84, 85, 86, 87, // synth lead
      88, 89, 90, 91, 92, 93, 94, 95, // synth pad
      96, 97, 98, 99, 100, 101, 102, 103, // synth effects
      62, 63, // synth brass (gap in the brass family)
      104, 105, 106, 107, 108, 109, 110, 111, // ethnic (full family)
      112, 113, 114, 115, 116, 117, 118, 119, // percussive (full family)
      120, 121, 122, 123, 124, 125, 126, 127, // sound effects (full family)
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
      26: 'electric-guitar-jazz',
      27: 'electric-guitar-clean',
      28: 'electric-guitar-clean',
      29: 'overdriven-guitar',
      30: 'distortion-guitar',
      31: 'guitar-harmonics',
      32: 'acoustic-bass',
      33: 'electric-bass',
      34: 'electric-bass',
      35: 'electric-bass',
      36: 'slap-bass-1',
      37: 'slap-bass-2',
      38: 'synth-bass-1',
      39: 'synth-bass-2',
      40: 'bowed-string',
      41: 'bowed-string',
      42: 'bowed-string',
      43: 'bowed-string',
      44: 'tremolo-strings',
      45: 'pizzicato-strings',
      46: 'orchestral-harp',
      47: 'timpani',
      48: 'string-ensemble-1',
      49: 'string-ensemble-2',
      50: 'synth-strings-1',
      51: 'synth-strings-2',
      52: 'choir-aahs',
      53: 'voice-oohs',
      54: 'synth-voice',
      55: 'orchestra-hit',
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
      81: 'lead-2-sawtooth',
      82: 'lead-3-calliope-synth',
      83: 'lead-4-chiff',
      84: 'lead-5-charang',
      85: 'lead-6-voice',
      86: 'lead-7-fifths',
      87: 'lead-8-bass-lead',
      88: 'pad-1-new-age',
      89: 'pad-2-warm',
      90: 'pad-3-polysynth',
      91: 'pad-4-choir',
      92: 'pad-5-bowed',
      93: 'pad-6-metallic',
      94: 'pad-7-halo',
      95: 'pad-8-sweep',
      96: 'fx-1-rain',
      97: 'fx-2-soundtrack',
      98: 'fx-3-crystal',
      99: 'fx-4-atmosphere',
      100: 'fx-5-brightness',
      101: 'fx-6-goblins',
      102: 'fx-7-echoes',
      103: 'fx-8-sci-fi',
      62: 'synth-brass',
      63: 'synth-brass',
      104: 'sitar',
      105: 'banjo',
      106: 'shamisen',
      107: 'koto',
      108: 'kalimba',
      109: 'bag-pipe',
      110: 'fiddle',
      111: 'shanai',
      112: 'tinkle-bell',
      113: 'agogo',
      114: 'steel-drums',
      115: 'woodblock',
      116: 'taiko-drum',
      117: 'melodic-tom',
      118: 'synth-drum',
      119: 'reverse-cymbal',
      120: 'guitar-fret-noise',
      121: 'breath-noise',
      122: 'seashore',
      123: 'bird-tweet',
      124: 'telephone-ring',
      125: 'helicopter',
      126: 'applause',
      127: 'gunshot',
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
