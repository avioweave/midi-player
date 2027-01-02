// Offline probe: renders a .mid through this package in real Chromium's
// OfflineAudioContext and reports what came out (per-second RMS/peak, NaN,
// clipped and denormal sample counts) and how fast it rendered relative to
// real time. realtimeFactor below 1 means a live AudioContext could not
// keep up with the same graph.
//
// usage: node scripts/browser-probes/offline.mjs <file.mid> <new|old> <renderSeconds|full> <all|pump|N> [bucketSeconds]
//   new|old  additive piano voice, or every track forced to the flat sine oscillator
//   all      scheduleSong(): the whole song's graph built up front
//   pump     startSongScheduler() in manual mode, pumped once per rendered second
//   N        scheduleSong() with only the notes that start in the first N seconds
// Needs playwright-core and a Chromium it can launch. Neither is a dependency
// of this package; point PLAYWRIGHT_CORE at an installed copy's index.mjs:
//   PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core/index.mjs node scripts/browser-probes/...
// and serve docs/ first:  (cd docs && python3 -m http.server 18931 --bind 127.0.0.1)
const { chromium } = await import(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const [,, mid, mode, renderArg, windowArg, bucketArg] = process.argv;
const entry = fileURLToPath(new URL('../../src/index.ts', import.meta.url));
const built = await build({ stdin: { contents: `import * as mp from ${JSON.stringify(entry)}; window.mp = mp;`, resolveDir: process.cwd() }, bundle: true, format: 'iife', target: 'es2020', write: false, logLevel: 'warning' });
const bundle = built.outputFiles[0].text;
const midiB64 = readFileSync(mid).toString('base64');
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto(process.env.PROBE_PAGE ?? 'http://127.0.0.1:18931/instruments.html');
await page.addScriptTag({ content: bundle });
const result = await page.evaluate(async ({ midiB64, mode, renderArg, windowArg, bucket }) => {
  const mp = window.mp;
  const bytes = Uint8Array.from(atob(midiB64), (c) => c.charCodeAt(0));
  const song = mp.parseMidiFile(bytes);
  const sr = 44100;
  const renderSeconds = renderArg === 'full' ? Math.ceil(song.duration + 8) : Number(renderArg);
  const ctx = new OfflineAudioContext(2, sr * renderSeconds, sr);
  const trackSoundMap = {};
  if (mode === 'old') for (const t of song.trackSummaries) trackSoundMap[t.index] = 'wave:sine';
  const pumpMode = windowArg === 'pump';
  const scheduled = windowArg === 'all' || pumpMode ? song : { ...song, events: song.events.filter((e) => e.start < Number(windowArg)) };
  let counts = { osc: 0, gain: 0, biquad: 0, buf: 0 };
  for (const [k, m] of [['osc', 'createOscillator'], ['gain', 'createGain'], ['biquad', 'createBiquadFilter'], ['buf', 'createBufferSource']]) {
    const orig = ctx[m].bind(ctx); ctx[m] = (...a) => { counts[k]++; return orig(...a); };
  }
  const t0 = performance.now();
  let error = null, voices = [];
  let scheduler = null, pumps = 0;
  try {
    if (pumpMode) {
      scheduler = mp.startSongScheduler(ctx, scheduled, { profile: 'gm', trackSoundMap, manual: true });
      for (let t = 1; t < renderSeconds; t += 1) ctx.suspend(t).then(() => { scheduler.pump(); pumps++; ctx.resume(); });
    } else voices = mp.scheduleSong(ctx, scheduled, { profile: 'gm', trackSoundMap });
  } catch (e) { error = String(e); }
  const scheduleMs = performance.now() - t0;
  const t1 = performance.now();
  let buf;
  try { buf = await ctx.startRendering(); } catch (e) { return { error: 'render threw: ' + e }; }
  const renderMs = performance.now() - t1;
  const ch = buf.getChannelData(0);
  const buckets = [];
  const n = Math.round(sr * bucket);
  let gPeak = 0, gNan = 0, clipped = 0, denorm = 0;
  for (let s = 0; s < ch.length; s += n) {
    let sum = 0, peak = 0, nan = 0;
    const end = Math.min(ch.length, s + n);
    for (let i = s; i < end; i++) { const v = ch[i]; if (Number.isNaN(v)) { nan++; continue; } const a = Math.abs(v); sum += v * v; if (a > peak) peak = a; if (a > 1) clipped++; if (a > 0 && a < 1.18e-38) denorm++; }
    buckets.push({ t: s / sr, rms: Math.sqrt(sum / (end - s)), peak, nan });
    gPeak = Math.max(gPeak, peak); gNan += nan;
  }
  return { pumps, schedulerScheduled: scheduler?.getScheduledNoteCount(), schedulerPeakActive: scheduler?.getPeakActiveVoiceCount(), schedulerFinished: scheduler?.isFinished(), error, notesInSong: song.events.length, notesScheduled: scheduled.events.length, voices: voices.length, songDuration: song.duration, renderedFrames: buf.length, renderedSeconds: buf.length / sr, requestedSeconds: renderSeconds, counts, scheduleMs, renderMs, realtimeFactor: (buf.length / sr) / (renderMs / 1000), gPeak, gNan, clippedSamples: clipped, clippedPct: 100 * clipped / ch.length, denormSamples: denorm, buckets };
}, { midiB64, mode, renderArg, windowArg, bucket: Number(bucketArg ?? 1) });
const { buckets, ...summary } = result;
console.log(JSON.stringify(summary, null, 1));
if (buckets) {
  const silent = buckets.filter((b) => b.rms < 1e-4);
  console.log(`buckets: ${buckets.length}, silent(<1e-4 rms): ${silent.length} at t=[${silent.map((b) => b.t).join(',')}]`);
  if (process.env.BUCKETS !== '0') console.log(buckets.map((b) => `${b.t.toFixed(0)}:${b.rms.toFixed(3)}/${b.peak.toFixed(2)}`).join('  '));
}
await browser.close();
