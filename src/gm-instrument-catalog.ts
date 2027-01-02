/**
 * The full General MIDI 128-program catalog, grouped into the 16
 * standard GM families of 8 programs each, cross-referenced against
 * `INSTRUMENT_FAMILY_VOICES` (`instrument-family-voices.ts`) to report
 * which programs actually have a dedicated synthesis model today vs.
 * which still fall back to the flat single-oscillator voice in
 * `engine.ts`.
 *
 * This module is deliberately mechanical: the 16 family boundaries and
 * names are the fixed GM 1 spec (MMA/AMEI "General MIDI Level 1 Sound
 * Set", https://midi.org/general-midi — programs 1-128 in the 1-indexed
 * spec, 0-127 here to match this package's 0-indexed `NoteEvent.program`
 * and `GENERAL_MIDI_PROGRAM_NAMES`), and the per-program voice-model
 * status is *derived* from `INSTRUMENT_FAMILY_VOICES` rather than
 * hand-maintained, so it can never silently drift out of sync with the
 * engine: the day a second family (organ, strings, ...) gets a real
 * voice handler registered there, this catalog reflects it automatically
 * with no edit required here.
 */
import { GENERAL_MIDI_PROGRAM_NAMES } from './program-profiles.ts';
import { INSTRUMENT_FAMILY_VOICES } from './instrument-family-voices.ts';

/** One of the 16 standard GM families: an inclusive 0-indexed program
 * range of 8 programs, a stable URL-safe slug (used for per-family
 * research page filenames), and the GM-spec family name. */
export interface GmFamily {
  id: number;
  slug: string;
  name: string;
  programRange: readonly [number, number];
}

export const GM_FAMILIES: readonly GmFamily[] = [
  { id: 0, slug: 'piano', name: 'Piano', programRange: [0, 7] },
  { id: 1, slug: 'chromatic-percussion', name: 'Chromatic Percussion', programRange: [8, 15] },
  { id: 2, slug: 'organ', name: 'Organ', programRange: [16, 23] },
  { id: 3, slug: 'guitar', name: 'Guitar', programRange: [24, 31] },
  { id: 4, slug: 'bass', name: 'Bass', programRange: [32, 39] },
  { id: 5, slug: 'strings', name: 'Strings', programRange: [40, 47] },
  { id: 6, slug: 'ensemble', name: 'Ensemble', programRange: [48, 55] },
  { id: 7, slug: 'brass', name: 'Brass', programRange: [56, 63] },
  { id: 8, slug: 'reed', name: 'Reed', programRange: [64, 71] },
  { id: 9, slug: 'pipe', name: 'Pipe', programRange: [72, 79] },
  { id: 10, slug: 'synth-lead', name: 'Synth Lead', programRange: [80, 87] },
  { id: 11, slug: 'synth-pad', name: 'Synth Pad', programRange: [88, 95] },
  { id: 12, slug: 'synth-effects', name: 'Synth Effects', programRange: [96, 103] },
  { id: 13, slug: 'ethnic', name: 'Ethnic', programRange: [104, 111] },
  { id: 14, slug: 'percussive', name: 'Percussive', programRange: [112, 119] },
  { id: 15, slug: 'sound-effects', name: 'Sound Effects', programRange: [120, 127] },
] as const;

/** One catalog row: a single GM program (0-127) with its name, the
 * family it belongs to, and whether `INSTRUMENT_FAMILY_VOICES` currently
 * gives it a real synthesis model or it still falls back to the flat
 * oscillator. */
export interface GmInstrumentCatalogEntry {
  program: number;
  name: string;
  family: GmFamily;
  /** True only for programs actually covered by a registered
   * `InstrumentFamilyVoiceHandler` (today: Piano 0-7 only). */
  hasVoiceModel: boolean;
  /** Name of the handler covering this program, or null if none does
   * (flat-oscillator fallback). */
  voiceModelName: string | null;
}

function familyForProgram(program: number): GmFamily {
  const family = GM_FAMILIES.find((f) => program >= f.programRange[0] && program <= f.programRange[1]);
  if (!family) throw new Error(`GM program ${program} out of range 0-127`);
  return family;
}

function voiceHandlerForProgram(program: number) {
  return INSTRUMENT_FAMILY_VOICES.find((h) => program >= h.programRange[0] && program <= h.programRange[1]) ?? null;
}

/** Builds all 128 catalog rows fresh each call (cheap — 128 small
 * objects) so it always reflects the live `INSTRUMENT_FAMILY_VOICES`
 * registry rather than a snapshot that could go stale. */
export function buildGmInstrumentCatalog(): GmInstrumentCatalogEntry[] {
  const entries: GmInstrumentCatalogEntry[] = [];
  for (let program = 0; program < 128; program += 1) {
    const handler = voiceHandlerForProgram(program);
    entries.push({
      program,
      name: GENERAL_MIDI_PROGRAM_NAMES[program] ?? `Program ${program}`,
      family: familyForProgram(program),
      hasVoiceModel: handler !== null,
      voiceModelName: handler?.name ?? null,
    });
  }
  return entries;
}

/** All catalog rows belonging to one family, in program order. */
export function catalogEntriesForFamily(familyId: number): GmInstrumentCatalogEntry[] {
  return buildGmInstrumentCatalog().filter((e) => e.family.id === familyId);
}

export function gmFamilyBySlug(slug: string): GmFamily | null {
  return GM_FAMILIES.find((f) => f.slug === slug) ?? null;
}
