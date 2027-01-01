/**
 * Thin Web Audio runtime layer: takes the pure `PlaybackAssignment`s from
 * `sample-bank.ts` and actually builds/starts the audio graph. Kept
 * separate from the resolution logic so everything in `sample-bank.ts`,
 * `pitch.ts`, `program-profiles.ts`, and `track-mapper.ts` is unit
 * testable in plain Node without any Web Audio implementation; this file
 * is the only place that touches an `AudioContext`.
 *
 * Structural port of the scheduling behaviour in the original player's
 * `scheduleEvent()` (gain envelope, low-pass filter driven by CC74
 * "brightness"/CC71 "resonance") — trimmed to what's needed for a library
 * API rather than a full standalone page. There is no sample playback path
 * here: every voice is a synthesized oscillator.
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
  createOscillator(): OscillatorNodeLike;
  createBiquadFilter(): BiquadFilterNodeLike;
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

export interface OscillatorNodeLike extends AudioNodeLike {
  type: string;
  frequency: AudioParamLike;
  start(when?: number): void;
  stop(when?: number): void;
  onended: (() => void) | null;
}

/** A 3-band EQ filter node (low-shelf / mid-peaking / high-shelf). Real
 * `BiquadFilterNode` satisfies this; see `test-support/audio-context-mock.ts`
 * for the test double. */
export interface BiquadFilterNodeLike extends AudioNodeLike {
  type: string;
  frequency: AudioParamLike;
  Q: AudioParamLike;
  gain: AudioParamLike;
}

/** One scheduled voice: the resolved assignment plus the actual audio
 * node created for it (so a caller/test can inspect what happened). */
export interface ScheduledVoice {
  event: NoteEvent;
  startTime: number;
  stopTime: number;
  assignment: ReturnType<typeof resolvePlaybackAssignment>;
  source: OscillatorNodeLike | null;
}

const MIN_ATTACK_SECONDS = 0.005;
const MIN_RELEASE_SECONDS = 0.03;

/**
 * Schedules every note in a `ParsedSong` against a real (or mocked)
 * `AudioContext`, starting at `startAt` (defaults to `audioContext.currentTime`).
 * Returns the list of resolved+scheduled voices. This is the function the
 * midi-forge integration test exercises end-to-end: parse -> resolve ->
 * actually build and start Web Audio oscillator nodes for every note, with
 * no exceptions and no silently-dropped notes.
 */
export function scheduleSong(
  audioContext: AudioContextLike,
  song: ParsedSong,
  options: { trackSoundMap?: TrackSoundMap; profile?: ProgramProfile; startAt?: number } = {}
): ScheduledVoice[] {
  const trackSoundMap = options.trackSoundMap ?? {};
  const profile = options.profile ?? 'gm';
  const startAt = options.startAt ?? audioContext.currentTime;
  const voices: ScheduledVoice[] = [];

  for (const event of song.events) {
    const assignment = resolvePlaybackAssignment(event, trackSoundMap, profile);
    const when = startAt + event.start;
    const stopAt = when + Math.max(0.04, event.duration);

    if (assignment.mode === 'silent') {
      voices.push({ event, startTime: when, stopTime: stopAt, assignment, source: null });
      continue;
    }

    const gainNode = audioContext.createGain();
    gainNode.connect(audioContext.destination);

    const oscillator = audioContext.createOscillator();
    oscillator.type = assignment.waveform;
    oscillator.frequency.setValueAtTime(assignment.frequencyHz, when);
    oscillator.connect(gainNode);

    const baseGain = assignment.baseGain;
    const velocityScale = Math.max(0.08, Math.min(1, event.velocity / 110));
    const volumeScale = Math.max(0, Math.min(1, event.channelVolume / 127));
    const dynamicGain = baseGain * velocityScale * volumeScale;
    const attack = MIN_ATTACK_SECONDS;
    const release = MIN_RELEASE_SECONDS;

    gainNode.gain.setValueAtTime(0.0001, when);
    gainNode.gain.linearRampToValueAtTime(dynamicGain, when + attack);
    gainNode.gain.setValueAtTime(dynamicGain, Math.max(when + attack, stopAt - release));
    gainNode.gain.exponentialRampToValueAtTime(0.0001, stopAt);

    oscillator.start(when);
    oscillator.stop(stopAt + 0.02);

    voices.push({ event, startTime: when, stopTime: stopAt, assignment, source: oscillator });
  }

  return voices;
}
