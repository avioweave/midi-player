/**
 * Pure pitch-shift math: converts a semitone distance (target MIDI note
 * minus a sample's recorded root note, plus tuning/pitch-bend offsets) into
 * a Web Audio `playbackRate` or oscillator frequency. Same formula the
 * original player used inline in `scheduleEvent()`
 * (`Math.pow(2, (note - rootNote + tuning) / 12)`), pulled out here as a
 * standalone, fully unit-testable function — this is the heart of the
 * "alter one sample for all the notes" approach.
 */
/** Semitone distance converted to a linear playback-rate multiplier
 * (2^(semitones/12)). 0 semitones -> 1.0 (unchanged speed/pitch). */
export declare function semitonesToPlaybackRate(semitones: number): number;
/**
 * The playback rate needed to pitch-shift a sample recorded at `rootNote`
 * so it sounds like `targetNote`, including fractional fine-tune and
 * pitch-bend semitone offsets (both already converted to semitones by the
 * caller — see `midi-parser.ts`'s `fineTuneSemitones`/pitch-bend handling).
 */
export declare function resampleRateForNote(targetNote: number, rootNote: number, options?: {
    coarseTuneSemitones?: number;
    fineTuneSemitones?: number;
    pitchBendSemitones?: number;
}): number;
/** Standard MIDI-note-number -> frequency (Hz) conversion (12-TET, A4=440Hz),
 * used for the oscillator fallback path. */
export declare function midiNoteToFrequencyHz(note: number): number;
/** Computes a channel pitch-bend's semitone offset from its raw 14-bit
 * value (8192 = center/no bend) and the channel's RPN0 pitch-bend-range
 * sensitivity in semitones — same formula as the original's
 * `scheduleEvent()` pitch-bend handling. */
export declare function pitchBendValueToSemitones(pitchBendValue: number, pitchBendSensitivitySemitones: number): number;
