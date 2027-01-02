/**
 * Just-in-time ("lookahead") song scheduling for real-time playback.
 *
 * Why this exists: `scheduleSong()` builds the audio graph for every note
 * in the song before the first one sounds. A real-time `AudioContext`
 * pulls every node connected to its destination on every 128-frame render
 * quantum, whether or not that node has started yet, so the per-quantum
 * cost is set by the size of the whole song, not by what is audible. The
 * additive piano voice needs about 12 nodes per note; Evening Star March
 * (2655 notes) therefore put roughly 33,000 nodes in the graph at once and
 * Chromium's audio thread could only render it at about 0.09x real time
 * (measured both ways: `OfflineAudioContext` took 54 s to render 5 s of it,
 * and the live context's `currentTime` advanced 4.5 s in 40 s of wall
 * clock). Audible result: a blip, then silence, with `state === 'running'`
 * and no error anywhere. Scheduling only the same 5 seconds' worth of
 * notes rendered 48x faster and produced the same audio.
 *
 * So this scheduler keeps the graph small instead: on a timer it creates
 * only the notes that start within the next `lookaheadSeconds`, and it
 * releases each voice once it has finished. The graph size is then bounded
 * by how dense the music is, not by how long it is. This is the standard
 * Web Audio pattern (a coarse JS timer feeding the sample-accurate audio
 * clock); note start times are still exact because each note is handed to
 * the audio clock ahead of time, not started from the timer itself.
 *
 * It uses the same per-note code as `scheduleSong()`
 * (`createSongNoteScheduler()`), so every note gets identical start/stop
 * times and identical nodes either way.
 */
import { createSongNoteScheduler, type AudioContextLike, type ScheduledVoice, type ScheduleSongOptions } from './engine.ts';
import type { NoteEvent, ParsedSong } from './types.ts';

/** How far ahead of `audioContext.currentTime` notes are created. Browsers
 * throttle timers in background tabs to about one tick per second, so this
 * has to stay comfortably above 1 s or a hidden tab would start notes late. */
export const DEFAULT_LOOKAHEAD_SECONDS = 3;
/** How often the scheduler wakes up to top up the lookahead window. */
export const DEFAULT_TICK_INTERVAL_MS = 100;

const RELEASE_MARGIN_SECONDS = 0.1;
const STOP_FADE_SECONDS = 0.015;

export interface SongSchedulerOptions extends ScheduleSongOptions {
  /** Seconds of music kept scheduled ahead of the audio clock.
   * Default `DEFAULT_LOOKAHEAD_SECONDS`. */
  lookaheadSeconds?: number;
  /** Milliseconds between scheduler ticks. Default `DEFAULT_TICK_INTERVAL_MS`. */
  tickIntervalMs?: number;
  /** When true no timer is started and the caller drives the scheduler by
   * calling `pump()` itself. This is how an `OfflineAudioContext` render
   * uses it (from `suspend()` callbacks), and how the tests step time. */
  manual?: boolean;
  /** Called once, after the last note has been scheduled and every voice
   * has finished sounding. Not called if `stop()` ends playback early. */
  onEnded?: () => void;
}

export interface SongScheduler {
  /** The `audioContext.currentTime` the song's time zero maps to. */
  readonly startAt: number;
  /** Number of notes in the song. */
  readonly totalNoteCount: number;
  /** How many of the song's notes have been handed to the audio clock so far. */
  getScheduledNoteCount(): number;
  /** Voices that have been scheduled and have not finished yet. */
  getActiveVoices(): readonly ScheduledVoice[];
  /** The largest number of unfinished voices held at any one time so far --
   * the figure that bounds the size of the audio graph. */
  getPeakActiveVoiceCount(): number;
  /** Schedules every note that starts within the lookahead window and
   * releases finished voices. Returns the number of notes newly scheduled.
   * Called automatically on a timer unless `manual` is set. */
  pump(): number;
  /** Silences everything still sounding (short fade, no click) and
   * schedules nothing further. Safe to call more than once. */
  stop(): void;
  /** True once every note has been scheduled and has finished, or after `stop()`. */
  isFinished(): boolean;
}

interface CancellableParam {
  value: number;
  cancelScheduledValues?(time: number): unknown;
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
}

function disconnect(node: unknown): void {
  try {
    (node as { disconnect?(): void } | null | undefined)?.disconnect?.();
  } catch {
    // Already disconnected, or a mock without disconnect(): nothing to release.
  }
}

/** When this voice's last node has stopped producing sound. */
function voiceEndTime(voice: ScheduledVoice): number {
  return voice.stopTime + RELEASE_MARGIN_SECONDS;
}

/** Takes a finished voice's nodes out of the graph explicitly, so the
 * graph shrinks on a known schedule instead of whenever the browser's
 * garbage collector gets to it. */
function releaseVoice(voice: ScheduledVoice): void {
  disconnect(voice.gainNode);
  if (voice.pianoVoice) {
    disconnect(voice.pianoVoice.noteGain);
    disconnect(voice.pianoVoice.hammerTransient?.gain);
  }
}

function fadeOut(param: CancellableParam, now: number, alreadySounding: boolean): void {
  try {
    param.cancelScheduledValues?.(now);
    if (alreadySounding) {
      param.setValueAtTime(param.value, now);
      param.linearRampToValueAtTime(0.0001, now + STOP_FADE_SECONDS);
    } else {
      param.setValueAtTime(0, now);
    }
  } catch {
    // The stop() calls below silence the voice regardless.
  }
}

function silenceVoice(voice: ScheduledVoice, now: number): void {
  const alreadySounding = voice.startTime <= now;
  const stopAt = now + STOP_FADE_SECONDS;
  if (voice.gainNode) fadeOut(voice.gainNode.gain as unknown as CancellableParam, now, alreadySounding);
  try {
    voice.source?.stop(stopAt);
  } catch {
    // Already stopped or ended on its own.
  }
  if (voice.pianoVoice) {
    fadeOut(voice.pianoVoice.noteGain.gain as unknown as CancellableParam, now, alreadySounding);
    for (const partial of voice.pianoVoice.oscillators) {
      try {
        partial.oscillator.stop(stopAt);
      } catch {
        // Already stopped or ended on its own.
      }
    }
    try {
      voice.pianoVoice.hammerTransient?.noiseSource.stop(now);
    } catch {
      // The hammer click is 20 ms long and has usually ended already.
    }
  }
}

/**
 * Starts playing `song` on `audioContext`, creating each note's audio
 * nodes only shortly before the note is due. Use this instead of
 * `scheduleSong()` for real-time playback of anything longer than a few
 * dozen notes. Returns a handle to inspect progress and to stop playback.
 */
export function startSongScheduler(
  audioContext: AudioContextLike,
  song: ParsedSong,
  options: SongSchedulerOptions = {}
): SongScheduler {
  const lookaheadSeconds = Math.max(0.05, options.lookaheadSeconds ?? DEFAULT_LOOKAHEAD_SECONDS);
  const tickIntervalMs = Math.max(1, options.tickIntervalMs ?? DEFAULT_TICK_INTERVAL_MS);
  const { startAt, scheduleNote } = createSongNoteScheduler(audioContext, song, options);

  // A multi-track file's events are not guaranteed to be in time order
  // (tracks can be concatenated), and the cursor below relies on it.
  // Array.prototype.sort is stable, so simultaneous notes keep file order.
  const pending: NoteEvent[] = [...song.events].sort((left, right) => left.start - right.start);

  let nextIndex = 0;
  let activeVoices: ScheduledVoice[] = [];
  let peakActiveVoiceCount = 0;
  let stopped = false;
  let ended = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  function clearTimer(): void {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  }

  function pump(): number {
    if (stopped || ended) return 0;
    const now = audioContext.currentTime;

    // Release first, so a tick that both retires and adds voices never
    // holds more than it needs to.
    if (activeVoices.length > 0) {
      const stillActive: ScheduledVoice[] = [];
      for (const voice of activeVoices) {
        if (voiceEndTime(voice) < now) releaseVoice(voice);
        else stillActive.push(voice);
      }
      activeVoices = stillActive;
    }

    const horizon = now + lookaheadSeconds;
    let scheduledNow = 0;
    while (nextIndex < pending.length && startAt + pending[nextIndex]!.start < horizon) {
      const voice = scheduleNote(pending[nextIndex]!);
      nextIndex += 1;
      scheduledNow += 1;
      if (voice.assignment.mode !== 'silent') activeVoices.push(voice);
    }
    if (activeVoices.length > peakActiveVoiceCount) peakActiveVoiceCount = activeVoices.length;

    if (nextIndex >= pending.length && activeVoices.length === 0) {
      ended = true;
      clearTimer();
      options.onEnded?.();
    }
    return scheduledNow;
  }

  function stop(): void {
    if (stopped) return;
    stopped = true;
    clearTimer();
    const now = audioContext.currentTime;
    const silenced = activeVoices;
    activeVoices = [];
    for (const voice of silenced) silenceVoice(voice, now);
    if (silenced.length === 0) return;
    if (options.manual || typeof setTimeout !== 'function') {
      // Nobody will call back later in manual mode; the nodes have been
      // stopped, so the engine drops them on its own once the fade ends.
      return;
    }
    setTimeout(() => {
      for (const voice of silenced) releaseVoice(voice);
    }, (STOP_FADE_SECONDS + RELEASE_MARGIN_SECONDS) * 1000);
  }

  pump();
  if (!options.manual && !ended) {
    timer = setInterval(pump, tickIntervalMs);
  }

  return {
    startAt,
    totalNoteCount: pending.length,
    getScheduledNoteCount: () => nextIndex,
    getActiveVoices: () => activeVoices,
    getPeakActiveVoiceCount: () => peakActiveVoiceCount,
    pump,
    stop,
    isFinished: () => stopped || ended,
  };
}
