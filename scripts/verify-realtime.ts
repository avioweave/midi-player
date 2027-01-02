/**
 * Realtime (non-offline) verification: parses a real .mid file and
 * schedules it through this package's actual `scheduleSong()` path using
 * `node-web-audio-api`'s REAL `AudioContext` (not `OfflineAudioContext`)
 * -- a genuine wall-clock-driven Web Audio implementation, the same
 * class of engine a real browser tab uses. Unlike `render-to-wav.ts`
 * (which uses `OfflineAudioContext`, whose `currentTime` never advances
 * during scheduling and so can never exhibit a "scheduling fell behind
 * real time" bug), this script proves what the REAL engine actually did
 * with every `oscillator.start()`/`.stop()` call -- including cases
 * where the requested `when` was already in the past by the time the
 * call happened, which the Web Audio spec silently clamps to the
 * engine's own real `currentTime` at that exact moment (not to `when`).
 *
 * Usage:
 *   node scripts/verify-realtime.mjs <input.mid> [copies]
 *
 * `copies` (default 1) duplicates the song's notes across that many
 * synthetic extra "copies" to inflate the synchronous scheduling loop's
 * own real wall-clock cost -- reproducing the exact "many notes share a
 * similar intended time while scheduling has fallen behind" precondition
 * the original "piano notes play for a few milliseconds" bug needed.
 *
 * See tests/piano-realtime-duration.test.ts for the same technique as an
 * automated regression test (and for why measuring this package's own
 * `ScheduledVoice.startTime`/`stopTime` numbers is NOT sufficient by
 * itself -- those are just the requested `when` values, not what the
 * real engine actually did with them).
 */
import { AudioContext } from 'node-web-audio-api';
import { readFileSync } from 'node:fs';
import { parseMidiFile } from '../src/midi-parser.ts';
import { scheduleSong } from '../src/engine.ts';

function instrumentRealAudioContext(ctx) {
  const oscillatorCalls = [];
  return {
    audioContext: {
      get currentTime() { return ctx.currentTime; },
      get destination() { return ctx.destination; },
      get sampleRate() { return ctx.sampleRate; },
      createGain: () => ctx.createGain(),
      createBuffer: (n, len, sr) => ctx.createBuffer(n, len, sr),
      createBufferSource: () => ctx.createBufferSource(),
      createBiquadFilter: () => ctx.createBiquadFilter(),
      createOscillator() {
        const real = ctx.createOscillator();
        const record = { start: null, stop: null };
        oscillatorCalls.push(record);
        return {
          get type() { return real.type; },
          set type(value) { real.type = value; },
          frequency: real.frequency,
          onended: null,
          connect: (destination) => real.connect(destination),
          start(when = 0) {
            record.start = { when, ctxTimeAtCall: ctx.currentTime };
            return real.start(when);
          },
          stop(when = 0) {
            record.stop = { when, ctxTimeAtCall: ctx.currentTime };
            return real.stop(when);
          },
        };
      },
    },
    oscillatorCalls,
  };
}

function effectiveTime(call) {
  return Math.max(call.when, call.ctxTimeAtCall);
}

function multiplySong(song, copies) {
  const events = [];
  for (let copy = 0; copy < copies; copy += 1) {
    for (const event of song.events) {
      events.push({ ...event, trackIndex: event.trackIndex + copy * 1000 });
    }
  }
  return { ...song, events };
}

async function main() {
  const [, , inputPath, copiesArg] = process.argv;
  if (!inputPath) {
    console.error('Usage: node scripts/verify-realtime.mjs <input.mid> [copies]');
    process.exit(1);
  }
  const copies = copiesArg ? Number(copiesArg) : 1;

  const midiBytes = new Uint8Array(readFileSync(inputPath));
  const baseSong = parseMidiFile(midiBytes);
  const song = copies > 1 ? multiplySong(baseSong, copies) : baseSong;
  console.log(`Parsed ${inputPath}: ${baseSong.events.length} notes x${copies} copies = ${song.events.length} notes, duration ${baseSong.duration.toFixed(2)}s`);

  const ctx = new AudioContext();
  const { audioContext, oscillatorCalls } = instrumentRealAudioContext(ctx);

  const beforeCtxTime = ctx.currentTime;
  const beforeWallMs = Date.now();
  const voices = scheduleSong(audioContext, song, { profile: 'gm' });
  const wallMs = Date.now() - beforeWallMs;
  const afterCtxTime = ctx.currentTime;

  const pianoVoiceCount = voices.filter((v) => v.pianoVoice).length;
  console.log(`Scheduled ${voices.length} voices (${pianoVoiceCount} through the additive piano-timbre voice) in ${wallMs}ms wall time.`);
  console.log(`Real AudioContext.currentTime drift during scheduling: ${(afterCtxTime - beforeCtxTime).toFixed(3)}s (this is impossible with OfflineAudioContext).`);

  let minEffectiveDuration = Infinity;
  let collapsedCount = 0;
  for (const call of oscillatorCalls) {
    if (!call.start || !call.stop) continue;
    const duration = effectiveTime(call.stop) - effectiveTime(call.start);
    if (duration < minEffectiveDuration) minEffectiveDuration = duration;
    if (duration < 0.1) collapsedCount += 1;
  }
  console.log(`Minimum REAL engine-effective oscillator duration across ${oscillatorCalls.length} oscillators: ${minEffectiveDuration.toFixed(4)}s`);
  console.log(`Oscillators collapsed to < 100ms (the pre-fix bug signature): ${collapsedCount}`);

  await ctx.close();
  if (collapsedCount > 0) {
    console.error('FAIL: at least one oscillator collapsed to a near-zero real engine-effective duration.');
    process.exit(1);
  }
  console.log('PASS: no oscillator collapsed.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
