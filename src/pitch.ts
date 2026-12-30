/**
 * Pure pitch-shift math: converts a semitone distance (target note minus a
 * reference root note, plus tuning/pitch-bend offsets) into a linear rate
 * multiplier or an oscillator frequency. Same formula the original player
 * used inline in `scheduleEvent()` (`Math.pow(2, (note - rootNote +
 * tuning) / 12)`), pulled out here as a standalone, fully unit-testable
 * function. `resampleRateForNote()` is kept as a general-purpose utility;
 * the oscillator-only playback engine (`sample-bank.ts`) computes its own
 * frequency directly via `midiNoteToFrequencyHz()`.
 */

const A4_MIDI_NOTE = 69;
const A4_FREQUENCY_HZ = 440;

/** Semitone distance converted to a linear playback-rate multiplier
 * (2^(semitones/12)). 0 semitones -> 1.0 (unchanged speed/pitch). */
export function semitonesToPlaybackRate(semitones: number): number {
  return Math.pow(2, semitones / 12);
}

/**
 * The playback rate needed to pitch-shift a sample recorded at `rootNote`
 * so it sounds like `targetNote`, including fractional fine-tune and
 * pitch-bend semitone offsets (both already converted to semitones by the
 * caller — see `midi-parser.ts`'s `fineTuneSemitones`/pitch-bend handling).
 */
export function resampleRateForNote(
  targetNote: number,
  rootNote: number,
  options: { coarseTuneSemitones?: number; fineTuneSemitones?: number; pitchBendSemitones?: number } = {}
): number {
  const totalSemitones =
    targetNote - rootNote + (options.coarseTuneSemitones ?? 0) + (options.fineTuneSemitones ?? 0) + (options.pitchBendSemitones ?? 0);
  return semitonesToPlaybackRate(totalSemitones);
}

/** Standard MIDI-note-number -> frequency (Hz) conversion (12-TET, A4=440Hz),
 * used for the oscillator fallback path. */
export function midiNoteToFrequencyHz(note: number): number {
  return A4_FREQUENCY_HZ * Math.pow(2, (note - A4_MIDI_NOTE) / 12);
}

/** Computes a channel pitch-bend's semitone offset from its raw 14-bit
 * value (8192 = center/no bend) and the channel's RPN0 pitch-bend-range
 * sensitivity in semitones — same formula as the original's
 * `scheduleEvent()` pitch-bend handling. */
export function pitchBendValueToSemitones(pitchBendValue: number, pitchBendSensitivitySemitones: number): number {
  return ((pitchBendValue - 8192) / 8192) * pitchBendSensitivitySemitones;
}
