import type { NormalizedSoundChoice, NoteEvent, PlaybackAssignment, ProgramProfile, TrackSoundChoice, TrackSoundMap, WaveformName } from './types.ts';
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
export declare const INSTRUMENT_SAMPLES: Readonly<Record<number, SampleDefinition>>;
export declare const DRUM_SAMPLES: Readonly<Record<number, DrumSampleDefinition>>;
/** Maps any GM drum note (35-81) to the nearest available drum sample, so
 * drum tracks using notes we didn't record still get a sane-ish hit instead
 * of silence. Direct port of the original's `drumFallbackMap`. */
export declare const DRUM_FALLBACK_MAP: Readonly<Record<number, number>>;
export declare const WAVEFORM_DEFS: Readonly<Record<WaveformName, {
    baseGain: number;
}>>;
/** Resolves the drum sample for an arbitrary GM drum note: exact hit if we
 * recorded it, else the fallback map, else nearest-by-distance. Never
 * returns null as long as `DRUM_SAMPLES` has at least one entry — drums
 * never get pitch-shifted into melodic territory, they always play one of
 * the recorded drum samples. */
export declare function resolveDrumSample(note: number): DrumSampleDefinition;
/** Normalizes a `TrackSoundChoice` (string shorthand or explicit object)
 * into a fully-specified `NormalizedSoundChoice`. Direct port of the
 * original's `normalizeTrackSoundChoice()` string-parsing branches. */
export declare function normalizeTrackSoundChoice(choice: TrackSoundChoice | undefined): NormalizedSoundChoice;
/**
 * Resolves what should play a given note event: an explicit Track Sound
 * Mapper override if one is set for this track, else the program's
 * recorded sample (or the GM percussion kit for channel 10 / bank-selected
 * drums), else the sine-wave fallback. Mirrors the original's
 * `resolveSampleDef()`, but returns a typed `PlaybackAssignment` rather
 * than mutating closures — pure, independent of Web Audio.
 */
export declare function resolvePlaybackAssignment(event: NoteEvent, trackSoundMap: TrackSoundMap, profile?: ProgramProfile): PlaybackAssignment;
