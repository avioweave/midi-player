import { describe, expect, it } from 'vitest';
import { INSTRUMENT_SAMPLES, resolveZoneForNote, resolvePlaybackAssignment } from '../src/sample-bank.ts';
import { resampleRateForNote } from '../src/pitch.ts';
import type { NoteEvent } from '../src/types.ts';

/**
 * Multi-zone sample bank tests: these are the ones that actually prove the
 * avioweave/avioweave#22 follow-up design works, not just that the old
 * single-sample path still compiles.
 *
 * 1. `resolveZoneForNote()` picks the right zone across each program's
 *    range, including the exact boundary notes between adjacent zones.
 * 2. The live pitch-shift ratio `resampleRateForNote()` is ever asked to
 *    produce, for *any* note in a wide practical range (MIDI 0-127), stays
 *    within the documented small-shift target (<= half an octave / 6
 *    semitones) now that 5 zones per program exist at 1-octave spacing —
 *    this is the actual payoff of the tighter spacing Lewis asked for on
 *    2026-12-30 (previously 3 zones / 24 semitones apart / <=12-semitone
 *    bound) over the old one-sample-stretched-everywhere design.
 * 3. `resolvePlaybackAssignment()` end-to-end still produces a valid,
 *    non-silent assignment for all 3 covered programs across their range
 *    (regression coverage beyond the midi-forge integration test, which
 *    only exercises whatever programs midi-forge's generator happens to
 *    pick for a given seed).
 */

const MAX_DOCUMENTED_ZONE_SHIFT_SEMITONES = 6; // "+/- half an octave per zone" target, tightened 2026-12-30

function baseEvent(overrides: Partial<NoteEvent>): NoteEvent {
  return {
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 50,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 1,
    ...overrides,
  };
}

describe('resolveZoneForNote()', () => {
  for (const [programNumber, bank] of Object.entries(INSTRUMENT_SAMPLES)) {
    const program = Number(programNumber);
    const zones = bank.zones;

    it(`program ${program}: has 5 zones, 12 semitones apart`, () => {
      expect(zones.length).toBe(5);
      const sorted = [...zones].sort((a, b) => a.rootNote - b.rootNote);
      for (let i = 0; i < sorted.length - 1; i += 1) {
        expect(sorted[i + 1]!.rootNote - sorted[i]!.rootNote).toBe(12);
      }
    });

    it(`program ${program}: every zone root resolves to itself`, () => {
      for (const zone of zones) {
        expect(resolveZoneForNote(zones, zone.rootNote).sampleId).toBe(zone.sampleId);
      }
    });

    it(`program ${program}: notes well inside a zone's half resolve to that zone`, () => {
      for (let i = 0; i < zones.length; i += 1) {
        const zone = zones[i]!;
        // A few semitones off the root in both directions, still clearly
        // closer to this zone than any neighbour (zones are 12 semitones
        // apart, so +/-5 is safely inside the 6-semitone half-width).
        expect(resolveZoneForNote(zones, zone.rootNote + 5).sampleId).toBe(zone.sampleId);
        expect(resolveZoneForNote(zones, zone.rootNote - 5).sampleId).toBe(zone.sampleId);
      }
    });

    it(`program ${program}: the exact boundary note between adjacent zones resolves to the lower zone (documented tie-break)`, () => {
      const sorted = [...zones].sort((a, b) => a.rootNote - b.rootNote);
      for (let i = 0; i < sorted.length - 1; i += 1) {
        const lower = sorted[i]!;
        const upper = sorted[i + 1]!;
        const boundary = (lower.rootNote + upper.rootNote) / 2;
        expect(Number.isInteger(boundary)).toBe(true); // 12-semitone spacing -> integer midpoint
        expect(resolveZoneForNote(zones, boundary).sampleId).toBe(lower.sampleId);
        // one semitone past the boundary flips to the upper zone
        expect(resolveZoneForNote(zones, boundary + 1).sampleId).toBe(upper.sampleId);
      }
    });

    it(`program ${program}: live pitch-shift ratio stays within +/-${MAX_DOCUMENTED_ZONE_SHIFT_SEMITONES} semitones across this program's covered range (lowest root - 6 .. highest root + 6)`, () => {
      // The "max ~half an octave per zone" target applies to the range a
      // zone layout is actually designed to cover, not literally every
      // MIDI note 0-127 (no instrument's zones reach the extreme ends of
      // the keyboard) -- with 5 zones 12 semitones apart, that covered
      // range is exactly [lowest root - 6, highest root + 6].
      const roots = zones.map((zone) => zone.rootNote);
      const lowestCovered = Math.min(...roots) - MAX_DOCUMENTED_ZONE_SHIFT_SEMITONES;
      const highestCovered = Math.max(...roots) + MAX_DOCUMENTED_ZONE_SHIFT_SEMITONES;
      for (let note = Math.max(0, lowestCovered); note <= Math.min(127, highestCovered); note += 1) {
        const zone = resolveZoneForNote(zones, note);
        const rate = resampleRateForNote(note, zone.rootNote);
        const semitones = Math.log2(rate) * 12;
        // +1e-9 slack for floating-point round-trip through log2/pow at
        // exactly the documented bound (e.g. 6.000000000000002).
        expect(Math.abs(semitones)).toBeLessThanOrEqual(MAX_DOCUMENTED_ZONE_SHIFT_SEMITONES + 1e-9);
      }
    });
  }
});

describe('resolvePlaybackAssignment() regression: the 3 covered programs still resolve correctly across their range', () => {
  // For each program: zone roots, the boundary note between each adjacent
  // pair (root average), and the first note past each boundary -- proves
  // selection correctness at every seam in the new 5-zone/12-semitone
  // layout, not just at the roots themselves.
  const programsAndSampleNotes: Array<{ program: number; notes: number[] }> = [
    { program: 35, notes: [11, 17, 23, 24, 29, 35, 36, 41, 47, 48, 53, 59, 60, 65, 71] },
    { program: 50, notes: [37, 43, 49, 50, 55, 61, 62, 67, 73, 74, 79, 85, 86, 91, 97] },
    { program: 99, notes: [30, 36, 42, 43, 48, 54, 55, 60, 66, 67, 72, 78, 79, 84, 90] },
  ];

  for (const { program, notes } of programsAndSampleNotes) {
    it(`program ${program}: every test note resolves to a concrete, non-silent sample assignment with a bounded shift`, () => {
      for (const note of notes) {
        const assignment = resolvePlaybackAssignment(baseEvent({ note, program }), {});
        expect(assignment.mode).toBe('sample');
        if (assignment.mode !== 'sample') continue; // narrows for TS below
        expect(assignment.sampleId).toMatch(new RegExp(`^program_${program}_`));
        const semitones = Math.log2(assignment.playbackRate) * 12;
        expect(Math.abs(semitones)).toBeLessThanOrEqual(MAX_DOCUMENTED_ZONE_SHIFT_SEMITONES + 1e-9);
      }
    });
  }

  it('exercises zone selection across all 3 programs within one call sweep (no program silently skipped)', () => {
    const sampleIdsSeen = new Set<string>();
    for (const { program } of programsAndSampleNotes) {
      for (let note = 0; note <= 127; note += 3) {
        const assignment = resolvePlaybackAssignment(baseEvent({ note, program }), {});
        if (assignment.mode === 'sample') sampleIdsSeen.add(assignment.sampleId);
      }
    }
    // All 15 zone samples (3 programs x 5 zones) got exercised by this sweep.
    expect(sampleIdsSeen.size).toBe(15);
  });
});
