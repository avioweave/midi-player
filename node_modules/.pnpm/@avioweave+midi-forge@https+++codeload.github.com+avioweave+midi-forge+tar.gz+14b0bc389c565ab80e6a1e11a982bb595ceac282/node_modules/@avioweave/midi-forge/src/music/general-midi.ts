/**
 * General MIDI program table. Ported verbatim from bworlds'
 * `general-midi.ts` — this data has no world/tile coupling at all,
 * only the `ProceduralInstrumentRole` type import changes (now a local
 * type instead of coming from the big ambient-engine `procedural-music.ts`).
 */
export type InstrumentFamily =
  | 'vocals'
  | 'lead-guitar'
  | 'violin'
  | 'flute'
  | 'trumpet'
  | 'synth-lead'
  | 'piano'
  | 'guitar'
  | 'organ'
  | 'strings'
  | 'synth-pad'
  | 'bass-guitar'
  | 'upright-bass'
  | 'bass-synth'
  | 'tuba'
  | 'kick'
  | 'snare'
  | 'cymbals'
  | 'shaker'
  | 'hand-percussion';

export type InstrumentRole = 'lead' | 'harmony' | 'bass' | 'percussion';

export type GeneralMidiInstrumentMetadata = Readonly<{
  programNumber: number | null;
  instrumentName: string;
  familyName: string;
  patchFamily: InstrumentFamily | null;
}>;

export type GeneralMidiProgram = Readonly<{
  programNumber: number;
  instrumentName: string;
  familyName: string;
  patchFamily: InstrumentFamily;
}>;

export type GeneralMidiFamilyGroup = Readonly<{
  familyName: string;
  programs: readonly GeneralMidiProgram[];
}>;

const GENERAL_MIDI_FAMILIES = [
  {
    familyName: 'Piano',
    instrumentNames: [
      'Acoustic Grand Piano', 'Bright Acoustic Piano', 'Electric Grand Piano',
      'Honky-tonk Piano', 'Electric Piano 1', 'Electric Piano 2', 'Harpsichord', 'Clavinet',
    ],
    patchFamilies: ['piano', 'piano', 'piano', 'piano', 'piano', 'piano', 'organ', 'piano'],
  },
  {
    familyName: 'Chromatic Percussion',
    instrumentNames: [
      'Celesta', 'Glockenspiel', 'Music Box', 'Vibraphone', 'Marimba', 'Xylophone',
      'Tubular Bells', 'Dulcimer',
    ],
    patchFamilies: ['piano', 'piano', 'synth-pad', 'piano', 'piano', 'piano', 'synth-pad', 'guitar'],
  },
  {
    familyName: 'Organ',
    instrumentNames: [
      'Drawbar Organ', 'Percussive Organ', 'Rock Organ', 'Church Organ', 'Reed Organ',
      'Accordion', 'Harmonica', 'Tango Accordion',
    ],
    patchFamilies: ['organ', 'organ', 'organ', 'organ', 'organ', 'organ', 'flute', 'organ'],
  },
  {
    familyName: 'Guitar',
    instrumentNames: [
      'Acoustic Guitar (nylon)', 'Acoustic Guitar (steel)', 'Electric Guitar (jazz)',
      'Electric Guitar (clean)', 'Electric Guitar (muted)', 'Overdriven Guitar',
      'Distortion Guitar', 'Guitar Harmonics',
    ],
    patchFamilies: ['guitar', 'guitar', 'lead-guitar', 'lead-guitar', 'lead-guitar', 'lead-guitar', 'lead-guitar', 'lead-guitar'],
  },
  {
    familyName: 'Bass',
    instrumentNames: [
      'Acoustic Bass', 'Electric Bass (finger)', 'Electric Bass (pick)', 'Fretless Bass',
      'Slap Bass 1', 'Slap Bass 2', 'Synth Bass 1', 'Synth Bass 2',
    ],
    patchFamilies: ['upright-bass', 'bass-guitar', 'bass-guitar', 'upright-bass', 'bass-guitar', 'bass-guitar', 'bass-synth', 'bass-synth'],
  },
  {
    familyName: 'Strings',
    instrumentNames: [
      'Violin', 'Viola', 'Cello', 'Contrabass', 'Tremolo Strings', 'Pizzicato Strings',
      'Orchestral Harp', 'Timpani',
    ],
    patchFamilies: ['violin', 'violin', 'strings', 'upright-bass', 'strings', 'strings', 'piano', 'kick'],
  },
  {
    familyName: 'Ensemble',
    instrumentNames: [
      'String Ensemble 1', 'String Ensemble 2', 'SynthStrings 1', 'SynthStrings 2',
      'Choir Aahs', 'Voice Oohs', 'Synth Voice', 'Orchestra Hit',
    ],
    patchFamilies: ['strings', 'strings', 'synth-pad', 'synth-pad', 'vocals', 'vocals', 'vocals', 'trumpet'],
  },
  {
    familyName: 'Brass',
    instrumentNames: [
      'Trumpet', 'Trombone', 'Tuba', 'Muted Trumpet', 'French Horn', 'Brass Section',
      'SynthBrass 1', 'SynthBrass 2',
    ],
    patchFamilies: ['trumpet', 'trumpet', 'tuba', 'trumpet', 'trumpet', 'trumpet', 'synth-lead', 'synth-lead'],
  },
  {
    familyName: 'Reed',
    instrumentNames: [
      'Soprano Sax', 'Alto Sax', 'Tenor Sax', 'Baritone Sax', 'Oboe', 'English Horn',
      'Bassoon', 'Clarinet',
    ],
    patchFamilies: ['trumpet', 'trumpet', 'trumpet', 'tuba', 'flute', 'flute', 'tuba', 'flute'],
  },
  {
    familyName: 'Pipe',
    instrumentNames: [
      'Piccolo', 'Flute', 'Recorder', 'Pan Flute', 'Blown Bottle', 'Shakuhachi',
      'Whistle', 'Ocarina',
    ],
    patchFamilies: ['flute', 'flute', 'flute', 'flute', 'flute', 'flute', 'flute', 'flute'],
  },
  {
    familyName: 'Synth Lead',
    instrumentNames: [
      'Lead 1 (square)', 'Lead 2 (sawtooth)', 'Lead 3 (calliope)', 'Lead 4 (chiff)',
      'Lead 5 (charang)', 'Lead 6 (voice)', 'Lead 7 (fifths)', 'Lead 8 (bass + lead)',
    ],
    patchFamilies: ['synth-lead', 'synth-lead', 'synth-lead', 'synth-lead', 'lead-guitar', 'vocals', 'synth-lead', 'bass-synth'],
  },
  {
    familyName: 'Synth Pad',
    instrumentNames: [
      'Pad 1 (new age)', 'Pad 2 (warm)', 'Pad 3 (polysynth)', 'Pad 4 (choir)',
      'Pad 5 (bowed)', 'Pad 6 (metallic)', 'Pad 7 (halo)', 'Pad 8 (sweep)',
    ],
    patchFamilies: ['synth-pad', 'synth-pad', 'synth-pad', 'vocals', 'strings', 'synth-pad', 'synth-pad', 'synth-pad'],
  },
  {
    familyName: 'Synth Effects',
    instrumentNames: [
      'FX 1 (rain)', 'FX 2 (soundtrack)', 'FX 3 (crystal)', 'FX 4 (atmosphere)',
      'FX 5 (brightness)', 'FX 6 (goblins)', 'FX 7 (echoes)', 'FX 8 (sci-fi)',
    ],
    patchFamilies: ['synth-pad', 'synth-pad', 'synth-lead', 'synth-pad', 'synth-lead', 'synth-lead', 'synth-pad', 'synth-lead'],
  },
  {
    familyName: 'Ethnic',
    instrumentNames: ['Sitar', 'Banjo', 'Shamisen', 'Koto', 'Kalimba', 'Bag pipe', 'Fiddle', 'Shanai'],
    patchFamilies: ['lead-guitar', 'guitar', 'guitar', 'guitar', 'piano', 'flute', 'violin', 'trumpet'],
  },
  {
    familyName: 'Percussive',
    instrumentNames: [
      'Tinkle Bell', 'Agogo', 'Steel Drums', 'Woodblock', 'Taiko Drum', 'Melodic Tom',
      'Synth Drum', 'Reverse Cymbal',
    ],
    patchFamilies: ['cymbals', 'hand-percussion', 'hand-percussion', 'hand-percussion', 'kick', 'snare', 'kick', 'cymbals'],
  },
  {
    familyName: 'Sound Effects',
    instrumentNames: [
      'Guitar Fret Noise', 'Breath Noise', 'Seashore', 'Bird Tweet', 'Telephone Ring',
      'Helicopter', 'Applause', 'Gunshot',
    ],
    patchFamilies: ['guitar', 'flute', 'synth-pad', 'flute', 'synth-lead', 'synth-lead', 'cymbals', 'kick'],
  },
] as const satisfies readonly {
  familyName: string;
  instrumentNames: readonly string[];
  patchFamilies: readonly InstrumentFamily[];
}[];

const GENERAL_MIDI_PROGRAMS: readonly GeneralMidiProgram[] =
  GENERAL_MIDI_FAMILIES.flatMap((family, familyIndex) =>
    family.instrumentNames.map((instrumentName, instrumentIndex) => ({
      programNumber: familyIndex * 8 + instrumentIndex,
      instrumentName,
      familyName: family.familyName,
      patchFamily: family.patchFamilies[instrumentIndex] ?? 'piano',
    }))
  );

const GENERAL_MIDI_PROGRAMS_BY_NUMBER = new Map(
  GENERAL_MIDI_PROGRAMS.map((program) => [program.programNumber, program])
);

const GENERAL_MIDI_ROLE_METADATA: Record<InstrumentRole, GeneralMidiInstrumentMetadata> = {
  lead: { programNumber: 80, instrumentName: 'Lead 1 (square)', familyName: 'Synth Lead', patchFamily: 'synth-lead' },
  harmony: { programNumber: 48, instrumentName: 'String Ensemble 1', familyName: 'Ensemble', patchFamily: 'strings' },
  bass: { programNumber: 33, instrumentName: 'Electric Bass (finger)', familyName: 'Bass', patchFamily: 'bass-guitar' },
  percussion: { programNumber: null, instrumentName: 'Standard Drum Kit', familyName: 'Percussion Kit', patchFamily: null },
};

export function listGeneralMidiPrograms(): readonly GeneralMidiProgram[] {
  return GENERAL_MIDI_PROGRAMS;
}

export function listGeneralMidiFamilyNames(): readonly string[] {
  return GENERAL_MIDI_FAMILIES.map((family) => family.familyName);
}

export function listGeneralMidiProgramsByFamily(): readonly GeneralMidiFamilyGroup[] {
  return GENERAL_MIDI_FAMILIES.map((family) => ({
    familyName: family.familyName,
    programs: GENERAL_MIDI_PROGRAMS.filter((program) => program.familyName === family.familyName),
  }));
}

export function resolveGeneralMidiProgram(programNumber: number): GeneralMidiProgram | null {
  return GENERAL_MIDI_PROGRAMS_BY_NUMBER.get(programNumber) ?? null;
}

export function resolveGeneralMidiMetadataForRole(
  role: InstrumentRole
): GeneralMidiInstrumentMetadata {
  return GENERAL_MIDI_ROLE_METADATA[role];
}
