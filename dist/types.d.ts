/**
 * Shared types for the parsed MIDI song model and playback assignment.
 *
 * This model is a direct TypeScript port of the plain-object shape produced
 * by `parseMidiFile()` in Lewis's original
 * the original player `soundtrack/soundtrack-webaudio.js`
 * (the "Shoomi's Soundtrack" player) — see README "Reference: the original
 * player" for where this came from.
 */
export type MidiEventType = 'noteOn' | 'noteOff' | 'program' | 'controlChange' | 'pitchBend' | 'tempo' | 'trackName' | 'instrumentName' | 'text' | 'lyric' | 'lyricDuration' | 'copyright' | 'timeSignature' | 'keySignature' | 'sequencerSpecific';
/** A single paired (note-on -> note-off) playable note, fully resolved with
 * the channel/controller state in effect at the moment it started. */
export interface NoteEvent {
    trackIndex: number;
    channel: number;
    note: number;
    velocity: number;
    program: number;
    bankMsb: number;
    bankLsb: number;
    dataEntryMsb: number;
    channelVolume: number;
    expression: number;
    pan: number;
    sostenuto: number;
    softPedal: number;
    resonance: number;
    releaseTime: number;
    attackTime: number;
    brightness: number;
    reverbSend: number;
    tremoloDepth: number;
    chorusSend: number;
    celesteDepth: number;
    modulation: number;
    nrpnLsb: number;
    nrpnMsb: number;
    rpnLsb: number;
    rpnMsb: number;
    pitchBendSensitivity: number;
    pitchBendValue: number;
    fineTuneSemitones: number;
    coarseTuneSemitones: number;
    /** Seconds from the start of the song. */
    start: number;
    /** Seconds. */
    duration: number;
}
/** A non-note "info" event (program change, lyric, tempo, etc.), kept with
 * timing for metadata display / tooltips / the Track Sound Mapper. */
export interface InfoEvent {
    type: MidiEventType;
    trackIndex: number;
    start: number;
    channel?: number;
    program?: number;
    controller?: number;
    value?: number;
    label?: string;
    text?: string;
}
export interface TrackSummary {
    index: number;
    name: string;
    hasPlayableNotes: boolean;
    noteCount: number;
    lyricCount: number;
    programCount: number;
    controlChangeCount: number;
    tempoCount: number;
    sysexCount: number;
    metaCount: number;
    programValues: number[];
    controlNumbers: number[];
    descriptions: string[];
}
export interface TempoMapEntry {
    tick: number;
    microsecondsPerQuarter: number;
    secondsAtTick: number;
}
export interface TextMetadata {
    copyright: string[];
    text: string[];
    instrument: {
        trackIndex: number;
        text: string;
    }[];
}
export interface ParsedSong {
    format: number;
    trackCount: number;
    division: number;
    /** Total song duration in seconds. */
    duration: number;
    events: NoteEvent[];
    infoEvents: InfoEvent[];
    trackSummaries: TrackSummary[];
    textMetadata: TextMetadata;
    tempoMap: TempoMapEntry[];
}
/** General MIDI / Roland GS / Yamaha XG / game-heuristic program-meaning
 * profile. See `program-profiles.ts`. */
export type ProgramProfile = 'gm' | 'gs' | 'xg' | 'game';
export type WaveformName = 'sine' | 'triangle' | 'square' | 'sawtooth';
/** A per-track manual override as stored/edited by the Track Sound Mapper.
 * Mirrors the original `soundtrack/index-mapper.js` `trackSoundMap` entry
 * shape (string shorthand or an explicit drum-kit config object). */
export type TrackSoundChoice = `program:${number}` | `wave:${WaveformName}` | 'drumkit' | {
    mode: 'drumkit';
    drumNote: number | null;
    drumMap: Record<number, number>;
};
export type TrackSoundMap = Record<number, TrackSoundChoice>;
/** Fully normalized form of a `TrackSoundChoice`, used internally once a
 * choice has been resolved against an actual event/summary. */
export interface NormalizedSoundChoice {
    mode: 'program' | 'wave' | 'drumkit';
    program: number;
    waveform: WaveformName;
    drumNote: number | null;
    drumMap: Record<number, number>;
}
/** What the playback engine resolved for a given note: either play (a
 * pitch-shifted slice of) a recorded/synthesized sample, or fall back to an
 * oscillator waveform, or play a drum-kit sample verbatim (drums are never
 * pitch-shifted into melodic territory). */
export type PlaybackAssignment = {
    mode: 'sample';
    sampleId: string;
    rootNote: number;
    playbackRate: number;
    baseGain: number;
    loop: boolean;
} | {
    mode: 'wave';
    waveform: WaveformName;
    frequencyHz: number;
    baseGain: number;
} | {
    mode: 'drum';
    sampleId: string;
    baseGain: number;
} | {
    mode: 'silent';
};
