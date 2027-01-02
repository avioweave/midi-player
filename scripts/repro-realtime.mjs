// Real-time (non-offline) repro: parses a real .mid, opens a REAL
// node-web-audio-api AudioContext (genuine wall-clock currentTime), and
// calls the real scheduleSong() path exactly like the live demo's
// "NEW (piano timbre)" button does. Measures actual voice durations.
import { AudioContext } from 'node-web-audio-api';
import { readFileSync } from 'node:fs';
import { parseMidiFile } from '../src/midi-parser.ts';
import { scheduleSong } from '../src/engine.ts';

const inputPath = process.argv[2];
const artificialDelayMs = Number(process.argv[3] ?? 0); // per-note busy-wait to simulate a slow loop

const midiBytes = new Uint8Array(readFileSync(inputPath));
const song = parseMidiFile(midiBytes);
console.log(`Parsed ${inputPath}: ${song.events.length} notes, duration ${song.duration.toFixed(2)}s`);

const ctx = new AudioContext();
console.log('Real AudioContext currentTime at start:', ctx.currentTime);

function busyWaitMs(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) { /* spin */ }
}

// Monkey-patch: if artificialDelayMs>0, we need the scheduling loop
// itself to burn wall time per note. scheduleSong() doesn't expose a
// hook, so we wrap resolvePlaybackAssignment via a slow MIDI event array
// isn't possible without touching engine internals -- instead we busy
// wait once before calling scheduleSong to let currentTime tick, then
// separately test scheduleSong's per-note cost for a real dense song.
const beforeSchedule = Date.now();
const voices = scheduleSong(ctx, song, { profile: 'gm' });
const scheduleWallMs = Date.now() - beforeSchedule;
console.log(`scheduleSong() itself took ${scheduleWallMs}ms wall-clock for ${voices.length} voices.`);
console.log('currentTime after scheduling:', ctx.currentTime);

const pianoVoices = voices.filter((v) => v.pianoVoice);
console.log(`${pianoVoices.length} piano-family voices, ${voices.length - pianoVoices.length} flat-oscillator voices.`);

let minDuration = Infinity;
let minDurationVoice = null;
for (const v of pianoVoices) {
  const dur = v.pianoVoice.stopTime - v.pianoVoice.startTime;
  if (dur < minDuration) { minDuration = dur; minDurationVoice = v; }
}
console.log('Minimum piano-voice (stopTime - startTime):', minDuration.toFixed(4), 's');
if (minDurationVoice) {
  console.log('  note', minDurationVoice.event.note, 'start', minDurationVoice.pianoVoice.startTime, 'stop', minDurationVoice.pianoVoice.stopTime, 'noteOffTime', minDurationVoice.pianoVoice.noteOffTime, 'releaseStartTime', minDurationVoice.pianoVoice.releaseStartTime);
}

// Now actually let it render for a couple seconds to see real playback alive.
await new Promise((resolve) => setTimeout(resolve, 2000));
console.log('currentTime 2s later (real wall clock advanced):', ctx.currentTime);
await ctx.close();
