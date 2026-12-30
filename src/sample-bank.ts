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

export interface SampleDefinition {
  sampleId: string;
  rootNote: number;
  loop: boolean;
  loopStart?: number;
  loopEnd?: number;
  baseGain: number;
}

export interface DrumSampleDefinition {
  sampleId: string;
  note: number;
  baseGain: number;
}

/** One sample per covered GM program, each recorded/synthesized at a single
 * root note and pitch-shifted to cover every other note that program needs
 * — program 35 "Fretless Bass" at F2, program 50 "String Ensemble 1" at G4,
 * program 99 "FX 6 (goblins)" at C4, exactly as shipped in the original. */
export const INSTRUMENT_SAMPLES: Readonly<Record<number, SampleDefinition>> = {
  35: { sampleId: 'program_35_fretless_bass_f2', rootNote: 41, loop: true, loopStart: 0.34, loopEnd: 3.55, baseGain: 0.48 },
  50: { sampleId: 'program_50_string_ensemble_g4', rootNote: 67, loop: true, loopStart: 0.72, loopEnd: 7.8, baseGain: 0.42 },
  99: { sampleId: 'program_99_goblins_unicorn_c4', rootNote: 60, loop: true, loopStart: 0.68, loopEnd: 8.15, baseGain: 0.46 },
};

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

    const sample = INSTRUMENT_SAMPLES[normalized.program];
    if (sample) {
      return {
        mode: 'sample',
        sampleId: sample.sampleId,
        rootNote: sample.rootNote,
        playbackRate: resampleRateForNote(event.note, sample.rootNote, tuning),
        baseGain: sample.baseGain,
        loop: sample.loop,
      };
    }
    return { mode: 'silent' };
  }

  if (isPercussion) {
    const drum = resolveDrumSample(event.note);
    return { mode: 'drum', sampleId: drum.sampleId, baseGain: drum.baseGain };
  }

  const sample = INSTRUMENT_SAMPLES[event.program];
  if (sample) {
    return {
      mode: 'sample',
      sampleId: sample.sampleId,
      rootNote: sample.rootNote,
      playbackRate: resampleRateForNote(event.note, sample.rootNote, tuning),
      baseGain: sample.baseGain,
      loop: sample.loop,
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
