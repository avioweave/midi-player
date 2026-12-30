/**
 * Oscillator-only playback resolution: given a note event and the active
 * Track Sound Mapper overrides, decide *what* should play it — always an
 * oscillator waveform, for melodic notes and percussion alike.
 *
 * This module is pure data + pure resolution logic (no AudioContext/DOM):
 * `engine.ts` is the thin runtime layer that actually renders a
 * `PlaybackAssignment`.
 *
 * This package previously shipped a small recorded/derived sample bank for
 * 3 GM programs plus a handful of drum hits, pitch-shifted per note. That
 * sample bank (and its backing audio files) has been fully removed,
 * including from this repository's git history, because the audio's
 * origin could not be confirmed as properly licensed for redistribution.
 * Every program and every drum note now resolves to a synthesized
 * oscillator voice instead. See the README for the full explanation.
 */
import { isPercussionEvent } from './program-profiles.ts';
import { midiNoteToFrequencyHz, pitchBendValueToSemitones } from './pitch.ts';
import type {
  NormalizedSoundChoice,
  NoteEvent,
  PlaybackAssignment,
  ProgramProfile,
  TrackSoundChoice,
  TrackSoundMap,
  WaveformName,
} from './types.ts';

export const WAVEFORM_DEFS: Readonly<Record<WaveformName, { baseGain: number }>> = {
  sine: { baseGain: 0.24 },
  square: { baseGain: 0.18 },
  triangle: { baseGain: 0.22 },
  sawtooth: { baseGain: 0.15 },
};

/** A synthesized (never sample-backed) percussion voice: a fixed waveform
 * and frequency standing in for a given GM drum note, so a drum track still
 * gets a sane, audibly distinct hit instead of silence. */
export interface DrumWaveformDefinition {
  waveform: WaveformName;
  frequencyHz: number;
  baseGain: number;
}

/** Synthesized stand-ins for the 6 most common GM drum notes this package
 * previously had recorded hits for. Deliberately simple (a single
 * oscillator burst per hit) — this is a fallback, not a drum synthesizer. */
export const DRUM_WAVEFORM_DEFS: Readonly<Record<number, DrumWaveformDefinition>> = {
  42: { waveform: 'square', frequencyHz: 820, baseGain: 0.2 }, // closed hi-hat
  46: { waveform: 'sawtooth', frequencyHz: 640, baseGain: 0.22 }, // open hi-hat
  49: { waveform: 'sawtooth', frequencyHz: 420, baseGain: 0.3 }, // crash cymbal
  51: { waveform: 'sawtooth', frequencyHz: 500, baseGain: 0.26 }, // ride cymbal
  54: { waveform: 'triangle', frequencyHz: 900, baseGain: 0.2 }, // tambourine
  69: { waveform: 'triangle', frequencyHz: 700, baseGain: 0.24 }, // cabasa
};

/** Maps any GM drum note (35-81) to the nearest available synthesized drum
 * voice, so drum tracks using notes we don't have a dedicated voice for
 * still get a sane-ish hit instead of silence. Same fallback shape as the
 * package's original (sample-backed) drum kit, just pointing at synthesized
 * voices now. */
export const DRUM_FALLBACK_MAP: Readonly<Record<number, number>> = {
  35: 49, 36: 49, 38: 54, 40: 54, 41: 51, 42: 42, 43: 51, 44: 42, 45: 51, 46: 46,
  47: 51, 48: 51, 49: 49, 50: 51, 51: 51, 52: 49, 53: 51, 54: 54, 55: 49, 56: 54,
  57: 49, 58: 69, 59: 51, 60: 69, 61: 69, 62: 69, 63: 69, 64: 69, 65: 54, 66: 54,
  67: 54, 68: 54, 69: 69,
};

/** Resolves the synthesized drum voice for an arbitrary GM drum note:
 * direct hit if defined, else the fallback map, else nearest-by-distance.
 * Never returns undefined as long as `DRUM_WAVEFORM_DEFS` has at least one
 * entry. */
export function resolveDrumWaveform(note: number): DrumWaveformDefinition {
  const direct = DRUM_WAVEFORM_DEFS[note];
  if (direct) return direct;

  const mapped = DRUM_FALLBACK_MAP[note];
  if (mapped !== undefined && DRUM_WAVEFORM_DEFS[mapped]) return DRUM_WAVEFORM_DEFS[mapped]!;

  const available = Object.keys(DRUM_WAVEFORM_DEFS)
    .map(Number)
    .sort((left, right) => Math.abs(left - note) - Math.abs(right - note));
  return DRUM_WAVEFORM_DEFS[available[0]!]!;
}

/** Normalizes a `TrackSoundChoice` (string shorthand or explicit object)
 * into a fully-specified `NormalizedSoundChoice`. A `program:N` override no
 * longer selects a sample — every program resolves through the oscillator
 * fallback, so this only tracks the override for bookkeeping/role-labeling
 * purposes (see `track-mapper.ts`). */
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
 * Mapper override if one is set for this track, else the GM percussion kit
 * for channel 10 / bank-selected drums, else the sine-wave fallback. Every
 * path now resolves to a synthesized oscillator voice — there is no sample
 * bank. Pure, independent of Web Audio.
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
      const drum = resolveDrumWaveform(mappedNote);
      return { mode: 'wave', waveform: drum.waveform, frequencyHz: drum.frequencyHz, baseGain: drum.baseGain };
    }

    const waveform = normalized.mode === 'wave' ? normalized.waveform : 'sine';
    return {
      mode: 'wave',
      waveform,
      frequencyHz: midiNoteToFrequencyHz(event.note) * semitoneAdjustmentMultiplier(tuning),
      baseGain: WAVEFORM_DEFS[waveform].baseGain,
    };
  }

  if (isPercussion) {
    const drum = resolveDrumWaveform(event.note);
    return { mode: 'wave', waveform: drum.waveform, frequencyHz: drum.frequencyHz, baseGain: drum.baseGain };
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
