/**
 * Thin Web Audio runtime layer: takes the pure `PlaybackAssignment`s from
 * `sample-bank.ts` and actually builds/starts the audio graph. Kept
 * separate from the resolution logic so everything in `sample-bank.ts`,
 * `pitch.ts`, `program-profiles.ts`, and `track-mapper.ts` is unit
 * testable in plain Node without any Web Audio implementation; this file
 * is the only place that touches an `AudioContext`.
 *
 * Structural port of the scheduling behaviour in the original player's
 * `scheduleEvent()` (gain envelope, loop points, stereo pan, low-pass
 * filter driven by CC74 "brightness"/CC71 "resonance") — trimmed to what's
 * needed for a library API rather than a full standalone page.
 */
import type { NoteEvent, ParsedSong, ProgramProfile, TrackSoundMap } from './types.ts';
import { resolvePlaybackAssignment } from './sample-bank.ts';
/** The minimal subset of the Web Audio API this engine needs. Real
 * `AudioContext`/`OfflineAudioContext` satisfy this; tests can supply a
 * lightweight mock (see `test-support/audio-context-mock.ts`) without
 * pulling in a full browser audio stack. */
export interface AudioContextLike {
    readonly currentTime: number;
    readonly destination: AudioNodeLike;
    createGain(): GainNodeLike;
    createBufferSource(): BufferSourceNodeLike;
    createOscillator(): OscillatorNodeLike;
}
export interface AudioParamLike {
    value: number;
    setValueAtTime(value: number, time: number): AudioParamLike;
    linearRampToValueAtTime(value: number, time: number): AudioParamLike;
    exponentialRampToValueAtTime(value: number, time: number): AudioParamLike;
}
export interface AudioNodeLike {
    connect(destination: AudioNodeLike): AudioNodeLike;
}
export interface GainNodeLike extends AudioNodeLike {
    gain: AudioParamLike;
}
export interface AudioBufferLike {
    duration: number;
}
export interface BufferSourceNodeLike extends AudioNodeLike {
    buffer: AudioBufferLike | null;
    playbackRate: AudioParamLike;
    loop: boolean;
    loopStart: number;
    loopEnd: number;
    start(when?: number, offset?: number, duration?: number): void;
    stop(when?: number): void;
    onended: (() => void) | null;
}
export interface OscillatorNodeLike extends AudioNodeLike {
    type: string;
    frequency: AudioParamLike;
    start(when?: number): void;
    stop(when?: number): void;
    onended: (() => void) | null;
}
/** One scheduled voice: the resolved assignment plus the actual audio
 * nodes created for it (so a caller/test can inspect what happened). */
export interface ScheduledVoice {
    event: NoteEvent;
    startTime: number;
    stopTime: number;
    assignment: ReturnType<typeof resolvePlaybackAssignment>;
    source: BufferSourceNodeLike | OscillatorNodeLike | null;
}
/**
 * Schedules every note in a `ParsedSong` against a real (or mocked)
 * `AudioContext`, starting at `startAt` (defaults to `audioContext.currentTime`).
 * Returns the list of resolved+scheduled voices. This is the function the
 * midi-forge integration test exercises end-to-end: parse -> resolve ->
 * actually build and start Web Audio nodes for every note, with no
 * exceptions and no silently-dropped notes.
 */
export declare function scheduleSong(audioContext: AudioContextLike, sampleBuffers: Readonly<Record<string, AudioBufferLike>>, song: ParsedSong, options?: {
    trackSoundMap?: TrackSoundMap;
    profile?: ProgramProfile;
    startAt?: number;
}): ScheduledVoice[];
