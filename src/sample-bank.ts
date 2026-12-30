/**
 * The sample bank: one recorded/synthesized sample per covered GM program,
 * a dedicated drum-kit sample set, and oscillator waveform fallbacks — the
 * "alter one sound for all the notes" design from avioweave/avioweave#22,
 * ported from the original player's `soundtrack-webaudio.js`
 * (`instrumentSamples`, `drumSamples`, `drumFallbackMap`, `waveformDefs`).
 *
 * This module is pure data + pure resolution logic (no AudioContext/DOM):
 * given a note event and the active Track Sound Mapper overrides, decide
 * *what* should play it (sample id + pitch-shift rate, or an oscillator
 * waveform, or a drum sample) without touching Web Audio. `engine.ts` is
 * the thin runtime layer that actually renders a `PlaybackAssignment`.
 */
import { isPercussionEvent } from './program-profiles.ts';
import { midiNoteToFrequencyHz, pitchBendValueToSemitones, resampleRateForNote } from './pitch.ts';
import type {
  NormalizedSoundChoice,
  NoteEvent,
  PlaybackAssignment,
  ProgramProfile,
  TrackSoundChoice,
  TrackSoundMap,
  WaveformName,
} from './types.ts';

/** A single recorded/derived "zone" sample: one root note plus the loop
 * points and gain to play it back at. One instrument program now maps to
 * an ARRAY of these (see `InstrumentSampleBank`) instead of exactly one —
 * see the multi-zone design note below `INSTRUMENT_SAMPLES`. */
export interface SampleZone {
  sampleId: string;
  rootNote: number;
  loop: boolean;
  loopStart?: number;
  loopEnd?: number;
  baseGain: number;
}

/** @deprecated kept as an alias for `SampleZone` so any external code built
 * against the pre-multi-zone single-sample-per-program shape still compiles
 * (the field shape is identical — only the *collection* changed from "one
 * `SampleDefinition` per program" to "one `SampleZone[]` per program"). New
 * code should use `SampleZone`. */
export type SampleDefinition = SampleZone;

/** One GM program's sample bank: an ordered, non-empty list of zones,
 * each a small recorded/derived sample at its own root note. Keep this
 * sorted ascending by `rootNote` — `resolveZoneForNote()` relies on it for
 * nothing more than a nearest-neighbour scan, but ascending order keeps the
 * data readable/debuggable. */
export interface InstrumentSampleBank {
  zones: readonly SampleZone[];
}

export interface DrumSampleDefinition {
  sampleId: string;
  note: number;
  baseGain: number;
}

/**
 * Multi-zone sample bank per covered GM program (avioweave/avioweave#22
 * follow-up: Lewis confirmed this direction — see README "Sound design:
 * multi-zone samples" for the full rationale). Still exactly 3 covered
 * programs, still a handful of small
 * files — but each program now has 5 "zone" samples instead of 1, each
 * recorded/derived at its own root note and only responsible for a local
 * slice of the MIDI note range. `resolvePlaybackAssignment()` picks the
 * *nearest* zone root to the note actually being played
 * (`resolveZoneForNote()` below) before handing off to
 * `resampleRateForNote()`, so the live pitch-shift ratio requested from
 * `pitch.ts` is always small (see the per-program root notes: adjacent
 * zones are 12 semitones / exactly 1 octave apart, so no note is ever more
 * than 6 semitones / half an octave from its nearest zone's root — the
 * tighter "max ~6 semitones per zone" target Lewis asked for on
 * 2026-12-30, up from the previous 3-zone/24-semitone-spacing design's
 * ~12-semitone bound).
 *
 * The four new zones per program (two octave-steps below, two octave-steps
 * above the original single sample — replacing the 2 that existed before
 * at the 2-octave extremes, which are kept, plus 2 brand-new ones at the
 * 1-octave midpoints) were derived OFFLINE from the original 3 real
 * recordings using ffmpeg's `rubberband` audio filter (phase-vocoder
 * time/pitch library, `formant=preserved` so the shifted zones don't get a
 * "chipmunk/demon" formant shift, `smoothing=on` for sustained tones), the
 * two new midpoint zones per program each exactly +/-12 semitones (pitch
 * factor 2.0 / 0.5) from that program's original root sample — NOT a cheap
 * linear resample. NOTE: despite the naming/comments elsewhere, the 3
 * underlying source samples these zones are derived from are third-party
 * unverified third-party patches with unaudited per-file licensing, not Lewis's own
 * recordings — see README "Known licensing issue" before treating any of
 * this bank as license-clean. See the main README for the exact ffmpeg
 * invocation.
 *
 * - **Program 35 "Fretless Bass"**: zones at F0 (note 17), F1 (note 29),
 *   F2 (note 41, the original source sample), F3 (note 53), F4 (note 65).
 * - **Program 50 "String Ensemble 1"**: zones at G2 (note 43), G3 (note 55),
 *   G4 (note 67, the original source sample), G5 (note 79), G6 (note 91).
 * - **Program 99 "FX 6 (goblins)"**: zones at C2 (note 36), C3 (note 48),
 *   C4 (note 60, the original source sample), C5 (note 72), C6 (note 84).
 */
export const INSTRUMENT_SAMPLES: Readonly<Record<number, InstrumentSampleBank>> = {
  35: {
    zones: [
      { sampleId: 'program_35_fretless_bass_f0', rootNote: 17, loop: true, loopStart: 0.34, loopEnd: 3.55, baseGain: 0.48 },
      { sampleId: 'program_35_fretless_bass_f1', rootNote: 29, loop: true, loopStart: 0.34, loopEnd: 3.55, baseGain: 0.48 },
      { sampleId: 'program_35_fretless_bass_f2', rootNote: 41, loop: true, loopStart: 0.34, loopEnd: 3.55, baseGain: 0.48 },
      { sampleId: 'program_35_fretless_bass_f3', rootNote: 53, loop: true, loopStart: 0.34, loopEnd: 3.55, baseGain: 0.48 },
      { sampleId: 'program_35_fretless_bass_f4', rootNote: 65, loop: true, loopStart: 0.34, loopEnd: 3.55, baseGain: 0.48 },
    ],
  },
  50: {
    zones: [
      { sampleId: 'program_50_string_ensemble_g2', rootNote: 43, loop: true, loopStart: 0.72, loopEnd: 7.8, baseGain: 0.42 },
      { sampleId: 'program_50_string_ensemble_g3', rootNote: 55, loop: true, loopStart: 0.72, loopEnd: 7.8, baseGain: 0.42 },
      { sampleId: 'program_50_string_ensemble_g4', rootNote: 67, loop: true, loopStart: 0.72, loopEnd: 7.8, baseGain: 0.42 },
      { sampleId: 'program_50_string_ensemble_g5', rootNote: 79, loop: true, loopStart: 0.72, loopEnd: 7.8, baseGain: 0.42 },
      { sampleId: 'program_50_string_ensemble_g6', rootNote: 91, loop: true, loopStart: 0.72, loopEnd: 7.8, baseGain: 0.42 },
    ],
  },
  99: {
    zones: [
      { sampleId: 'program_99_goblins_unicorn_c2', rootNote: 36, loop: true, loopStart: 0.68, loopEnd: 8.15, baseGain: 0.46 },
      { sampleId: 'program_99_goblins_unicorn_c3', rootNote: 48, loop: true, loopStart: 0.68, loopEnd: 8.15, baseGain: 0.46 },
      { sampleId: 'program_99_goblins_unicorn_c4', rootNote: 60, loop: true, loopStart: 0.68, loopEnd: 8.15, baseGain: 0.46 },
      { sampleId: 'program_99_goblins_unicorn_c5', rootNote: 72, loop: true, loopStart: 0.68, loopEnd: 8.15, baseGain: 0.46 },
      { sampleId: 'program_99_goblins_unicorn_c6', rootNote: 84, loop: true, loopStart: 0.68, loopEnd: 8.15, baseGain: 0.46 },
    ],
  },
};

/** Picks the zone in `zones` whose `rootNote` is closest to `targetNote`
 * (ties broken toward the lower root note), so the caller only ever needs
 * a small live pitch-shift from `pitch.ts`'s `resampleRateForNote()`. With
 * the current 12-semitone zone spacing, the furthest any note ever sits
 * from its nearest zone root is 6 semitones (half an octave) — e.g. for
 * roots [17, 29, 41, 53, 65], note 23 is exactly the 17/29 boundary
 * (6 semitones from each) and resolves to zone 17 (the lower one, by the
 * tie-break rule). Never returns undefined as long as `zones` is
 * non-empty. */
export function resolveZoneForNote(zones: readonly SampleZone[], targetNote: number): SampleZone {
  let best = zones[0]!;
  let bestDistance = Math.abs(targetNote - best.rootNote);
  for (let i = 1; i < zones.length; i += 1) {
    const zone = zones[i]!;
    const distance = Math.abs(targetNote - zone.rootNote);
    if (distance < bestDistance) {
      best = zone;
      bestDistance = distance;
    }
  }
  return best;
}

export const DRUM_SAMPLES: Readonly<Record<number, DrumSampleDefinition>> = {
  42: { sampleId: 'drum_42_closed_hihat', note: 42, baseGain: 0.24 },
  46: { sampleId: 'drum_46_open_hihat', note: 46, baseGain: 0.28 },
  49: { sampleId: 'drum_49_crash_cymbal', note: 49, baseGain: 0.34 },
  51: { sampleId: 'drum_51_ride_cymbal', note: 51, baseGain: 0.28 },
  54: { sampleId: 'drum_54_tambourine', note: 54, baseGain: 0.22 },
  69: { sampleId: 'drum_69_cabasa', note: 69, baseGain: 0.34 },
};

/** Maps any GM drum note (35-81) to the nearest available drum sample, so
 * drum tracks using notes we didn't record still get a sane-ish hit instead
 * of silence. Direct port of the original's `drumFallbackMap`. */
export const DRUM_FALLBACK_MAP: Readonly<Record<number, number>> = {
  35: 49, 36: 49, 38: 54, 40: 54, 41: 51, 42: 42, 43: 51, 44: 42, 45: 51, 46: 46,
  47: 51, 48: 51, 49: 49, 50: 51, 51: 51, 52: 49, 53: 51, 54: 54, 55: 49, 56: 54,
  57: 49, 58: 69, 59: 51, 60: 69, 61: 69, 62: 69, 63: 69, 64: 69, 65: 54, 66: 54,
  67: 54, 68: 54, 69: 69,
};

export const WAVEFORM_DEFS: Readonly<Record<WaveformName, { baseGain: number }>> = {
  sine: { baseGain: 0.24 },
  square: { baseGain: 0.18 },
  triangle: { baseGain: 0.22 },
  sawtooth: { baseGain: 0.15 },
};

/** Resolves the drum sample for an arbitrary GM drum note: exact hit if we
 * recorded it, else the fallback map, else nearest-by-distance. Never
 * returns null as long as `DRUM_SAMPLES` has at least one entry — drums
 * never get pitch-shifted into melodic territory, they always play one of
 * the recorded drum samples. */
export function resolveDrumSample(note: number): DrumSampleDefinition {
  const direct = DRUM_SAMPLES[note];
  if (direct) return direct;

  const mapped = DRUM_FALLBACK_MAP[note];
  if (mapped !== undefined && DRUM_SAMPLES[mapped]) return DRUM_SAMPLES[mapped]!;

  const available = Object.keys(DRUM_SAMPLES)
    .map(Number)
    .sort((left, right) => Math.abs(left - note) - Math.abs(right - note));
  return DRUM_SAMPLES[available[0]!]!;
}

/** Normalizes a `TrackSoundChoice` (string shorthand or explicit object)
 * into a fully-specified `NormalizedSoundChoice`. Direct port of the
 * original's `normalizeTrackSoundChoice()` string-parsing branches. */
export function normalizeTrackSoundChoice(choice: TrackSoundChoice | undefined): NormalizedSoundChoice {
  if (choice && typeof choice === 'object') {
    return {
      mode: 'drumkit',
      program: 0,
      waveform: 'sine',
      drumNote: choice.drumNote,
      drumMap: { ...choice.drumMap },
    };
  }

  if (choice === 'drumkit') {
    return { mode: 'drumkit', program: 0, waveform: 'sine', drumNote: null, drumMap: {} };
  }

  if (typeof choice === 'string' && choice.startsWith('program:')) {
    return { mode: 'program', program: Number(choice.split(':')[1]) || 50, waveform: 'sine', drumNote: null, drumMap: {} };
  }

  if (typeof choice === 'string' && choice.startsWith('wave:')) {
    const waveform = (choice.split(':')[1] as WaveformName) || 'sine';
    return { mode: 'wave', program: 50, waveform, drumNote: null, drumMap: {} };
  }

  return { mode: 'program', program: 50, waveform: 'sine', drumNote: null, drumMap: {} };
}

/**
 * Resolves what should play a given note event: an explicit Track Sound
 * Mapper override if one is set for this track, else the program's
 * recorded sample (or the GM percussion kit for channel 10 / bank-selected
 * drums), else the sine-wave fallback. Mirrors the original's
 * `resolveSampleDef()`, but returns a typed `PlaybackAssignment` rather
 * than mutating closures — pure, independent of Web Audio.
 */
export function resolvePlaybackAssignment(
  event: NoteEvent,
  trackSoundMap: TrackSoundMap,
  profile: ProgramProfile = 'gm'
): PlaybackAssignment {
  const override = trackSoundMap[event.trackIndex];
  const isPercussion = isPercussionEvent(event, profile);

  const pitchBendSemitones = pitchBendValueToSemitones(event.pitchBendValue, event.pitchBendSensitivity);
  const tuning = { coarseTuneSemitones: event.coarseTuneSemitones, fineTuneSemitones: event.fineTuneSemitones, pitchBendSemitones };

  if (override !== undefined) {
    const normalized = normalizeTrackSoundChoice(override);

    if (normalized.mode === 'drumkit') {
      const sourceNote = event.note;
      const mappedNote = normalized.drumMap[sourceNote] ?? normalized.drumNote ?? sourceNote;
      const drum = resolveDrumSample(mappedNote);
      return { mode: 'drum', sampleId: drum.sampleId, baseGain: drum.baseGain };
    }

    if (normalized.mode === 'wave') {
      const waveform = normalized.waveform;
      return {
        mode: 'wave',
        waveform,
        frequencyHz: midiNoteToFrequencyHz(event.note) * semitoneAdjustmentMultiplier(tuning),
        baseGain: WAVEFORM_DEFS[waveform].baseGain,
      };
    }

    const bank = INSTRUMENT_SAMPLES[normalized.program];
    if (bank) {
      const zone = resolveZoneForNote(bank.zones, event.note);
      return {
        mode: 'sample',
        sampleId: zone.sampleId,
        rootNote: zone.rootNote,
        playbackRate: resampleRateForNote(event.note, zone.rootNote, tuning),
        baseGain: zone.baseGain,
        loop: zone.loop,
      };
    }
    return { mode: 'silent' };
  }

  if (isPercussion) {
    const drum = resolveDrumSample(event.note);
    return { mode: 'drum', sampleId: drum.sampleId, baseGain: drum.baseGain };
  }

  const bank = INSTRUMENT_SAMPLES[event.program];
  if (bank) {
    const zone = resolveZoneForNote(bank.zones, event.note);
    return {
      mode: 'sample',
      sampleId: zone.sampleId,
      rootNote: zone.rootNote,
      playbackRate: resampleRateForNote(event.note, zone.rootNote, tuning),
      baseGain: zone.baseGain,
      loop: zone.loop,
    };
  }

  return {
    mode: 'wave',
    waveform: 'sine',
    frequencyHz: midiNoteToFrequencyHz(event.note) * semitoneAdjustmentMultiplier(tuning),
    baseGain: WAVEFORM_DEFS.sine.baseGain,
  };
}

function semitoneAdjustmentMultiplier(tuning: { coarseTuneSemitones?: number; fineTuneSemitones?: number; pitchBendSemitones?: number }): number {
  const total = (tuning.coarseTuneSemitones ?? 0) + (tuning.fineTuneSemitones ?? 0) + (tuning.pitchBendSemitones ?? 0);
  return Math.pow(2, total / 12);
}
