// Real-time probe: clicks real demo buttons in real Chromium and records,
// once per 100 ms, the level actually reaching the destination and how far
// the audio clock (ctx.currentTime) has got against the wall clock. An
// overloaded audio thread shows up as ctxTime falling behind the `sec`
// column while state still reads "running" -- the blip-then-silence bug.
//
// usage: node scripts/browser-probes/realtime.mjs <url> <buttonId[,buttonId...]> <totalSeconds>
//   e.g. node scripts/browser-probes/realtime.mjs http://127.0.0.1:18931/index.html btn-piano-song-new 250
// Needs playwright-core and a Chromium it can launch. Neither is a dependency
// of this package; point PLAYWRIGHT_CORE at an installed copy's index.mjs:
//   PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core/index.mjs node scripts/browser-probes/...
// and serve docs/ first:  (cd docs && python3 -m http.server 18931 --bind 127.0.0.1)
const { chromium } = await import(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
const [,, url, buttonIds, secondsArg, headed] = process.argv;
const seconds = Number(secondsArg ?? 30);
const browser = await chromium.launch({ headless: !headed, args: [] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE.ERROR', m.text()); });
await page.addInitScript(() => {
  const RealAC = window.AudioContext;
  const taps = new WeakMap();
  window.__probe = { samples: [], capacity: [], ctxs: [], longTasks: [] };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__probe.longTasks.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ entryTypes: ['longtask'] }); } catch {}
  const origConnect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...rest) {
    const tap = dest instanceof AudioDestinationNode ? taps.get(dest.context) : null;
    if (tap && this !== tap.master) return origConnect.call(this, tap.master, ...rest);
    return origConnect.call(this, dest, ...rest);
  };
  window.AudioContext = class extends RealAC {
    constructor(...a) {
      super(...a);
      const master = this.createGain();
      const analyser = this.createAnalyser();
      analyser.fftSize = 2048;
      origConnect.call(master, this.destination);
      origConnect.call(master, analyser);
      taps.set(this, { master, analyser });
      const idx = window.__probe.ctxs.length;
      window.__probe.ctxs.push(this);
      const buf = new Float32Array(2048);
      const t0 = performance.now();
      if (this.renderCapacity) {
        this.renderCapacity.addEventListener('update', (e) => window.__probe.capacity.push({ idx, t: +((performance.now() - t0) / 1000).toFixed(2), avg: +e.averageLoad.toFixed(3), peak: +e.peakLoad.toFixed(3), underrun: +e.underrunRatio.toFixed(3) }));
        this.renderCapacity.start({ updateInterval: 1 });
      }
      setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        let sum = 0, peak = 0, nan = 0;
        for (const v of buf) { if (Number.isNaN(v)) { nan++; continue; } sum += v * v; if (Math.abs(v) > peak) peak = Math.abs(v); }
        window.__probe.samples.push({ idx, wall: +((performance.now() - t0) / 1000).toFixed(2), ct: +this.currentTime.toFixed(2), state: this.state, rms: Math.sqrt(sum / buf.length), peak, nan });
      }, 100);
    }
  };
});
await page.goto(url);
const ids = buttonIds.split(',');
const per = seconds / ids.length;
for (const id of ids) {
  await page.waitForSelector('#' + id);
  const wall = await page.evaluate(() => (window.__probe.samples.at(-1)?.wall ?? 0));
  console.log(`clicking #${id} at probe wall ~${wall}s`);
  await page.click('#' + id);
  await page.waitForTimeout(per * 1000);
}
const out = await page.evaluate(() => ({ samples: window.__probe.samples, capacity: window.__probe.capacity, longTasks: window.__probe.longTasks, nctx: window.__probe.ctxs.length, log: document.getElementById('log')?.textContent, diag: document.getElementById('piano-diagnostics')?.textContent }));
console.log('contexts created:', out.nctx);
console.log('LOG:\n' + out.log);
console.log('DIAG:\n' + out.diag);
console.log('long tasks [startMs,durMs]:', JSON.stringify(out.longTasks));
const bySec = new Map();
for (const s of out.samples) { const k = Math.floor(s.wall); const b = bySec.get(k) ?? { n: 0, rms: 0, peak: 0, nan: 0, ct: 0, state: '' }; b.n++; b.rms = Math.max(b.rms, s.rms); b.peak = Math.max(b.peak, s.peak); b.nan += s.nan; b.ct = s.ct; b.state = s.state; bySec.set(k, b); }
console.log('sec  ctxTime state   maxRMS   peak   nan   | capacity avg/peak/underrun');
for (const [k, b] of bySec) { const c = out.capacity.filter((c) => Math.floor(c.t) === k).map((c) => `${c.avg}/${c.peak}/${c.underrun}`).join(' '); console.log(String(k).padStart(3), String(b.ct).padStart(7), b.state.padEnd(8), b.rms.toFixed(4), b.peak.toFixed(3), b.nan, '|', c); }
await browser.close();
