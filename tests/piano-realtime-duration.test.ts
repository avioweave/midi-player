import { describe, expect, it, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { AudioContext } from 'node-web-audio-api';
import { parseMidiFile } from '../src/midi-parser.ts';
import { scheduleSong } from '../src/engine.ts';
import type { AudioContextLike, AudioNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { NoteEvent, ParsedSong } from '../src/types.ts';

/**
 * Regression coverage for the "piano notes play for a few milliseconds"
 * bug, using GENUINE realtime playback instead of the two methods that
 * previously "validated" the fa0b1df/0069c44 fix without ever being able
 * to exercise the real bug mechanism:
 *
 *  - `OfflineAudioContext` (used by `scripts/render-to-wav.ts`) has no
 *    wall-clock concept at all: its `currentTime` stays frozen for the
 *    entire synchronous `scheduleSong()` loop, so it's structurally
 *    incapable of reproducing a scheduling-fell-behind bug.
 *  - A hand-mocked `AudioContextLike` with `currentTime` advanced
 *    manually proves the fix's *own* arithmetic is internally
 *    consistent, but can't prove anything about how a REAL Web Audio
 *    implementation actually behaves when `oscillator.start(when)` /
 *    `.stop(when)` is called with a `when` that's in the past relative
 *    to the engine's OWN real, independent clock.
 *
 * Crucially: measuring `ScheduledVoice`'s own `startTime`/`stopTime` JS
 * numbers (what earlier attempts at this exact regression test did) is
 * ALSO not sufficient by itself, even against a real engine: those are
 * just the `when` arguments this package intends to pass to
 * `start()`/`stop()`. The actual audible duration is whatever the real
 * engine's internal scheduler does with those arguments -- and per the
 * Web Audio spec, `start(when)`/`stop(when)` with a `when` earlier than
 * the engine's real, independently-ticking `currentTime` AT THE MOMENT
 * OF THE CALL is clamped to that real current time, not to the `when`
 * value. `node-web-audio-api`'s `AudioContext` (non-offline) is a real,
 * native (Rust/cpal) implementation with a real wall clock, so this
 * file wraps it to record the *actual* `currentTime` reading at the
 * instant every `start()`/`stop()` call happens and computes the real
 * *effective* (post-engine-clamp) start/stop time as the spec does --
 * `max(when, currentTimeAtCall)` -- which is the only way to prove what
 * the engine really did, not just what this package asked for.
 */

interface RecordedCall {
  when: number;
  ctxTimeAtCall: number;
}

/** Wraps a real `AudioContextLike` so every oscillator's `start()`/
 * `stop()` call is recorded with the real engine's own `currentTime` at
 * the exact moment of that call -- letting the test compute the
 * engine's actual effective (spec-clamped) start/stop time, not just
 * the `when` argument this package passed in. */
function instrumentRealAudioContext(ctx: any): {
  audioContext: AudioContextLike;
  oscillatorCalls: { start: RecordedCall; stop: RecordedCall }[];
} {
  const oscillatorCalls: { start: RecordedCall; stop: RecordedCall }[] = [];
  const audioContext: AudioContextLike = {
    get currentTime() {
      return ctx.currentTime;
    },
    get destination() {
      return ctx.destination;
    },
    get sampleRate() {
      return ctx.sampleRate;
    },
    createGain: () => ctx.createGain(),
    createBuffer: (n: number, len: number, sr: number) => ctx.createBuffer(n, len, sr),
    createBufferSource: () => ctx.createBufferSource(),
    createBiquadFilter: () => ctx.createBiquadFilter(),
    createOscillator(): OscillatorNodeLike {
      const real = ctx.createOscillator();
      const record: { start: RecordedCall; stop: RecordedCall } = {
        start: { when: NaN, ctxTimeAtCall: NaN },
        stop: { when: NaN, ctxTimeAtCall: NaN },
      };
      oscillatorCalls.push(record);
      return {
        get type() {
          return real.type;
        },
        set type(value: string) {
          real.type = value;
        },
        frequency: real.frequency,
        onended: null,
        connect: (destination: AudioNodeLike) => real.connect(destination as any),
        start(when = 0) {
          record.start = { when, ctxTimeAtCall: ctx.currentTime };
          return real.start(when);
        },
        stop(when = 0) {
          record.stop = { when, ctxTimeAtCall: ctx.currentTime };
          return real.stop(when);
        },
      } as OscillatorNodeLike;
    },
  };
  return { audioContext, oscillatorCalls };
}

/** The real engine's actual effective time per the Web Audio spec: a
 * `start()`/`stop()` call whose `when` is already before the engine's
 * own `currentTime` at the moment of the call is clamped to that real
 * current time, not honored as-is. */
function effectiveTime(call: RecordedCall): number {
  return Math.max(call.when, call.ctxTimeAtCall);
}

function loadRealSong(relativePath: string): ParsedSong {
  const bytes = new Uint8Array(readFileSync(new URL(`../docs/assets/${relativePath}`, import.meta.url)));
  return parseMidiFile(bytes);
}

/** Duplicates a real song's notes across extra synthetic "copies" (same
 * pitches/timing per copy) so many notes share nearly the same intended
 * absolute time while the synchronous scheduling loop burns real wall
 * time working through the PREVIOUS copy -- the exact "scheduling fell
 * behind for notes clustered early in their own copy's timeline"
 * precondition the original bug needed, built from real song data (not
 * a 2-3 note toy). */
function multiplySong(song: ParsedSong, copies: number): ParsedSong {
  const events: NoteEvent[] = [];
  for (let copy = 0; copy < copies; copy += 1) {
    for (const event of song.events) {
      events.push({ ...event, trackIndex: event.trackIndex + copy * 1000 });
    }
  }
  return { ...song, events };
}

const openContexts: AudioContext[] = [];
function realAudioContext(): AudioContext {
  const ctx = new AudioContext();
  openContexts.push(ctx);
  return ctx;
}

afterEach(async () => {
  while (openContexts.length > 0) {
    const ctx = openContexts.pop()!;
    try {
      await ctx.close();
    } catch {
      /* already closed */
    }
  }
}, 20_000);

describe('scheduleSong() against a REAL (non-offline) AudioContext: no piano-voice duration collapse', () => {
  it('a synthetic 4x-multiplied real song (3600+ notes): every oscillator keeps its real, ENGINE-EFFECTIVE duration above the natural-decay floor', () => {
    const baseSong = loadRealSong('el-dorado-polka.mid');
    const heavySong = multiplySong(baseSong, 4);
    const realCtx = realAudioContext();
    const { audioContext, oscillatorCalls } = instrumentRealAudioContext(realCtx);

    const beforeCtxTime = realCtx.currentTime;
    const voices = scheduleSong(audioContext, heavySong, { profile: 'gm' });
    const afterCtxTime = realCtx.currentTime;

    const ctxDriftSeconds = afterCtxTime - beforeCtxTime;
    console.log(`[real AudioContext] real currentTime drift during scheduling: ${ctxDriftSeconds.toFixed(3)}s across ${voices.length} voices, ${oscillatorCalls.length} oscillators`);
    // Proves the loop's own cost genuinely advanced the real clock --
    // the exact precondition the original bug needed. OfflineAudioContext
    // can never satisfy this (currentTime is frozen during scheduling).
    expect(ctxDriftSeconds).toBeGreaterThan(0.2);

    let minEffectiveDuration = Infinity;
    let collapsedCount = 0;
    for (const call of oscillatorCalls) {
      if (Number.isNaN(call.start.when) || Number.isNaN(call.stop.when)) continue; // defensive
      const effectiveStart = effectiveTime(call.start);
      const effectiveStop = effectiveTime(call.stop);
      const effectiveDuration = effectiveStop - effectiveStart;
      if (effectiveDuration < minEffectiveDuration) minEffectiveDuration = effectiveDuration;
      if (effectiveDuration < 0.1) collapsedCount += 1; // the pre-fix "few milliseconds" signature
    }
    console.log(`[real AudioContext] minimum REAL engine-effective oscillator duration: ${minEffectiveDuration.toFixed(4)}s, collapsed-to-<100ms: ${collapsedCount}/${oscillatorCalls.length}`);
    expect(collapsedCount).toBe(0);
    expect(minEffectiveDuration).toBeGreaterThan(0.1);
  }, 30_000);

  it('El Dorado Polka (913 real notes) and Evening Star March (2655 real notes): every real engine-effective oscillator duration stays above the natural-decay floor', async () => {
    for (const fixture of ['el-dorado-polka.mid', 'evening-star-march.mid']) {
      const song = loadRealSong(fixture);
      const realCtx = realAudioContext();
      const { audioContext, oscillatorCalls } = instrumentRealAudioContext(realCtx);

      const voices = scheduleSong(audioContext, song, { profile: 'gm' });
      const pianoVoices = voices.filter((v) => v.pianoVoice);
      expect(pianoVoices.length).toBe(song.events.length); // the whole piece is piano-family

      let minEffectiveDuration = Infinity;
      for (const call of oscillatorCalls) {
        const effectiveDuration = effectiveTime(call.stop) - effectiveTime(call.start);
        minEffectiveDuration = Math.min(minEffectiveDuration, effectiveDuration);
      }
      console.log(`[real AudioContext] ${fixture}: minimum real engine-effective duration across ${oscillatorCalls.length} oscillators: ${minEffectiveDuration.toFixed(4)}s`);
      expect(minEffectiveDuration).toBeGreaterThan(0.1);

      // Close this fixture's context before moving to the next one
      // instead of leaving multiple real native AudioContexts open at
      // once, which otherwise slows/stalls teardown.
      openContexts.splice(openContexts.indexOf(realCtx), 1);
      await realCtx.close();
    }
  }, 30_000);
});
