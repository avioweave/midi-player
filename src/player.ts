/**
 * Transport-control player: a stateful controller layered on top of the
 * same note-scheduling logic `engine.ts`'s `scheduleSong()` uses, but able
 * to pause/resume/seek/stop a song mid-playback, control per-track volume,
 * and run a real 3-band EQ (low-shelf / mid-peaking / high-shelf
 * `BiquadFilterNode`s) in the signal chain. `scheduleSong()` itself is left
 * completely unchanged for backward compatibility — this is an additive
 * module, not a replacement.
 *
 * Provenance note on the offset-tracking approach: Lewis pointed at
 * bworlds' own internal music-composer debug instrumentation
 * (`apps/web/src/music-debug-playback-offset.ts` /
 * `music-debug-transport.ts`) as prior art for the "current playback
 * position" math — a base offset captured at the last (re)start, plus
 * elapsed clock time since then, clamped into `[0, duration]`. That
 * bworlds code is private/internal to bworlds' own composer and is NOT
 * imported, required, or copied here in any form (no file reference, no
 * verbatim function). `computeCurrentTimeMs()` below is an independent,
 * from-scratch reimplementation of that same clamping idea, written
 * against this package's own `AudioContextLike` types and note-scheduling
 * model (bworlds tracks wall-clock `Date.now()`-style `nowMs`; this module
 * tracks `audioContext.currentTime`, which is the correct clock for Web
 * Audio scheduling).
 */
import type { NoteEvent, ParsedSong, ProgramProfile, TrackSoundMap } from './types.ts';
import { resolvePlaybackAssignment } from './sample-bank.ts';
import type {
  AudioContextLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
} from './engine.ts';

export type PlayerState = 'idle' | 'playing' | 'paused' | 'stopped';

export interface EqBandOptions {
  /** Gain in dB, typically -24..24. */
  gainDb?: number;
}

export interface EqOptions {
  low?: EqBandOptions;
  mid?: EqBandOptions;
  high?: EqBandOptions;
}

export interface PlayerOptions {
  trackSoundMap?: TrackSoundMap;
  profile?: ProgramProfile;
  /** Per-track-index volume multiplier, 0..1+ (1 = unchanged). Defaults to
   * 1 for every track found in `song.trackSummaries`. */
  trackVolumes?: Record<number, number>;
  eq?: EqOptions;
}

interface ActiveVoice {
  trackIndex: number;
  oscillator: OscillatorNodeLike;
  gainNode: GainNodeLike;
}

const MIN_ATTACK_SECONDS = 0.005;
const MIN_RELEASE_SECONDS = 0.03;
const LOW_SHELF_FREQUENCY_HZ = 320;
const MID_PEAK_FREQUENCY_HZ = 1000;
const MID_PEAK_Q = 0.9;
const HIGH_SHELF_FREQUENCY_HZ = 3200;

export interface EqBandControl {
  readonly filter: BiquadFilterNodeLike;
  getGainDb(): number;
  setGainDb(db: number): void;
}

export interface PlayerController {
  play(): void;
  pause(): void;
  resume(): void;
  stop(): void;
  seek(ms: number): void;
  getCurrentTimeMs(): number;
  getDurationMs(): number;
  getState(): PlayerState;
  /** Registers a callback fired with the current position (ms) whenever it
   * changes (seek/stop immediately; during playback, on a ~100ms timer).
   * Returns an unsubscribe function. */
  onTimeUpdate(callback: (ms: number) => void): () => void;
  setTrackVolume(trackIndex: number, volume: number): void;
  getTrackVolume(trackIndex: number): number;
  readonly eq: { low: EqBandControl; mid: EqBandControl; high: EqBandControl };
  /** For tests/inspection: how many oscillator voices are currently live. */
  getActiveVoiceCount(): number;
  /** Stops the internal time-update timer; call when the player is
   * discarded so nothing keeps it alive. */
  dispose(): void;
}

/**
 * Builds a transport-controllable player for `song` against `audioContext`.
 * Notes are (re)scheduled from the requested offset every time playback
 * starts/resumes/seeks-while-playing — Web Audio has no native
 * pause/resume/seek for already-scheduled oscillator nodes, so this is the
 * standard workaround: stop whatever's currently sounding and re-schedule
 * the remainder of the song from the new position.
 */
export function createPlayer(
  audioContext: AudioContextLike,
  song: ParsedSong,
  options: PlayerOptions = {}
): PlayerController {
  const trackSoundMap = options.trackSoundMap ?? {};
  const profile = options.profile ?? 'gm';
  const durationMs = Math.max(0, song.duration * 1000);

  // --- EQ chain: every note's gain node feeds into this chain, which
  // feeds the real destination. low-shelf -> mid-peaking -> high-shelf. ---
  const lowFilter = audioContext.createBiquadFilter();
  lowFilter.type = 'lowshelf';
  lowFilter.frequency.setValueAtTime(LOW_SHELF_FREQUENCY_HZ, audioContext.currentTime);
  lowFilter.gain.setValueAtTime(options.eq?.low?.gainDb ?? 0, audioContext.currentTime);

  const midFilter = audioContext.createBiquadFilter();
  midFilter.type = 'peaking';
  midFilter.frequency.setValueAtTime(MID_PEAK_FREQUENCY_HZ, audioContext.currentTime);
  midFilter.Q.setValueAtTime(MID_PEAK_Q, audioContext.currentTime);
  midFilter.gain.setValueAtTime(options.eq?.mid?.gainDb ?? 0, audioContext.currentTime);

  const highFilter = audioContext.createBiquadFilter();
  highFilter.type = 'highshelf';
  highFilter.frequency.setValueAtTime(HIGH_SHELF_FREQUENCY_HZ, audioContext.currentTime);
  highFilter.gain.setValueAtTime(options.eq?.high?.gainDb ?? 0, audioContext.currentTime);

  lowFilter.connect(midFilter);
  midFilter.connect(highFilter);
  highFilter.connect(audioContext.destination);

  function makeEqBandControl(filter: BiquadFilterNodeLike): EqBandControl {
    return {
      filter,
      getGainDb() {
        return filter.gain.value;
      },
      setGainDb(db) {
        filter.gain.setValueAtTime(db, audioContext.currentTime);
      },
    };
  }

  const eq = {
    low: makeEqBandControl(lowFilter),
    mid: makeEqBandControl(midFilter),
    high: makeEqBandControl(highFilter),
  };

  // --- Per-track volume ---
  const trackVolumes = new Map<number, number>();
  for (const summary of song.trackSummaries) {
    trackVolumes.set(summary.index, options.trackVolumes?.[summary.index] ?? 1);
  }

  // --- Playback state ---
  let state: PlayerState = 'idle';
  let baseOffsetMs = 0; // song position (ms) captured at the last (re)schedule
  let startedAtAudioTime = 0; // audioContext.currentTime at the last (re)schedule
  let activeVoices: ActiveVoice[] = [];
  const timeUpdateCallbacks = new Set<(ms: number) => void>();
  let timeUpdateTimer: ReturnType<typeof setInterval> | null = null;

  function clampMs(ms: number): number {
    return Math.min(durationMs, Math.max(0, ms));
  }

  function computeCurrentTimeMs(): number {
    if (state !== 'playing') {
      return clampMs(baseOffsetMs);
    }
    const elapsedMs = Math.max(0, (audioContext.currentTime - startedAtAudioTime) * 1000);
    return clampMs(baseOffsetMs + elapsedMs);
  }

  function stopActiveVoices(): void {
    for (const voice of activeVoices) {
      try {
        voice.oscillator.stop(audioContext.currentTime);
      } catch {
        // Some real/mock oscillators throw if stop() is called twice or
        // after the node already ended naturally; either way it's already
        // not sounding, so this is safe to ignore.
      }
      voice.oscillator.onended = null;
    }
    activeVoices = [];
  }

  function noteIsAudible(event: NoteEvent, offsetSeconds: number): boolean {
    return event.start + event.duration > offsetSeconds;
  }

  /** (Re)starts every still-relevant note from `offsetMs`, clipping notes
   * that started before the offset to begin immediately. */
  function scheduleFrom(offsetMs: number): void {
    stopActiveVoices();
    const offsetSeconds = offsetMs / 1000;
    const startAt = audioContext.currentTime;

    for (const event of song.events) {
      if (!noteIsAudible(event, offsetSeconds)) continue;

      const assignment = resolvePlaybackAssignment(event, trackSoundMap, profile);
      if (assignment.mode === 'silent') continue;

      const eventStartOffsetSeconds = Math.max(0, event.start - offsetSeconds);
      // Same clamp as `engine.ts`'s `scheduleSong()` / `piano-acoustic-voice.ts`'s
      // `schedulePianoVoice()`: this loop builds every still-relevant note's
      // Web Audio graph synchronously, so its own wall-clock cost can push
      // past a note's originally-intended absolute time before its turn
      // comes up on a long song. Clamp `when` to `audioContext.currentTime`
      // and derive `stopAt` from the clamped value so a late note keeps its
      // full intended duration instead of Web Audio silently collapsing
      // both start and stop onto the same already-past instant.
      const when = Math.max(startAt + eventStartOffsetSeconds, audioContext.currentTime);
      const remainingDurationSeconds = event.start + event.duration - Math.max(event.start, offsetSeconds);
      const stopAt = when + Math.max(0.04, remainingDurationSeconds);

      const gainNode = audioContext.createGain();
      gainNode.connect(lowFilter);

      const oscillator = audioContext.createOscillator();
      oscillator.type = assignment.waveform;
      oscillator.frequency.setValueAtTime(assignment.frequencyHz, when);
      oscillator.connect(gainNode);

      const baseGain = assignment.baseGain;
      const velocityScale = Math.max(0.08, Math.min(1, event.velocity / 110));
      const volumeScale = Math.max(0, Math.min(1, event.channelVolume / 127));
      const trackVolume = trackVolumes.get(event.trackIndex) ?? 1;
      const dynamicGain = baseGain * velocityScale * volumeScale * trackVolume;
      const attack = MIN_ATTACK_SECONDS;
      const release = MIN_RELEASE_SECONDS;

      gainNode.gain.setValueAtTime(0.0001, when);
      gainNode.gain.linearRampToValueAtTime(dynamicGain, when + attack);
      gainNode.gain.setValueAtTime(dynamicGain, Math.max(when + attack, stopAt - release));
      gainNode.gain.exponentialRampToValueAtTime(0.0001, stopAt);

      oscillator.start(when);
      oscillator.stop(stopAt + 0.02);

      activeVoices.push({ trackIndex: event.trackIndex, oscillator, gainNode });
    }

    baseOffsetMs = offsetMs;
    startedAtAudioTime = startAt;
  }

  function emitTimeUpdate(ms: number): void {
    for (const cb of timeUpdateCallbacks) cb(ms);
  }

  function startTimeUpdateLoop(): void {
    if (timeUpdateTimer !== null) return;
    timeUpdateTimer = setInterval(() => {
      if (state !== 'playing') return;
      const ms = computeCurrentTimeMs();
      emitTimeUpdate(ms);
      if (ms >= durationMs) stop();
    }, 100);
  }

  function stopTimeUpdateLoop(): void {
    if (timeUpdateTimer !== null) {
      clearInterval(timeUpdateTimer);
      timeUpdateTimer = null;
    }
  }

  function play(): void {
    scheduleFrom(0);
    state = 'playing';
    startTimeUpdateLoop();
    emitTimeUpdate(0);
  }

  function pause(): void {
    if (state !== 'playing') return;
    const ms = computeCurrentTimeMs();
    stopActiveVoices();
    baseOffsetMs = ms;
    state = 'paused';
    emitTimeUpdate(ms);
  }

  function resume(): void {
    if (state !== 'paused') return;
    scheduleFrom(baseOffsetMs);
    state = 'playing';
    startTimeUpdateLoop();
  }

  function stop(): void {
    stopActiveVoices();
    baseOffsetMs = 0;
    state = 'stopped';
    stopTimeUpdateLoop();
    emitTimeUpdate(0);
  }

  function seek(ms: number): void {
    const clamped = clampMs(ms);
    if (state === 'playing') {
      scheduleFrom(clamped);
    } else {
      baseOffsetMs = clamped;
    }
    emitTimeUpdate(clamped);
  }

  return {
    play,
    pause,
    resume,
    stop,
    seek,
    getCurrentTimeMs: computeCurrentTimeMs,
    getDurationMs: () => durationMs,
    getState: () => state,
    onTimeUpdate(callback) {
      timeUpdateCallbacks.add(callback);
      return () => timeUpdateCallbacks.delete(callback);
    },
    setTrackVolume(trackIndex, volume) {
      trackVolumes.set(trackIndex, volume);
    },
    getTrackVolume(trackIndex) {
      return trackVolumes.get(trackIndex) ?? 1;
    },
    eq,
    getActiveVoiceCount: () => activeVoices.length,
    dispose: stopTimeUpdateLoop,
  };
}
