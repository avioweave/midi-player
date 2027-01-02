/**
 * Evidence script (not part of the test suite): renders ONE note from
 * every newly-added instrument-family voice through a real
 * `OfflineAudioContext` (node-web-audio-api's native Web Audio
 * implementation, the same one `scripts/render-to-wav.ts` uses), via the
 * REAL, SHIPPED `scheduleSong()` path in `src/engine.ts` -- not a
 * reimplementation of any voice's internals. Notes are scheduled one at a
 * time, each on its own channel, sequentially in time, so this script can
 * slice the rendered buffer into per-note windows and report real
 * measured energy (RMS) and spectral centroid for each -- proof the new
 * voices actually produce distinct, non-silent audio, not just that the
 * code "compiles" or schedules without throwing.
 *
 * Usage: npm run build:verify-new-voices && node scripts/verify-new-voices.mjs
 */
import { OfflineAudioContext } from 'node-web-audio-api';
import { scheduleSong } from '../src/engine.ts';
import type { NoteEvent, ParsedSong } from '../src/types.ts';

const SAMPLE_RATE = 44100;
const NOTE_DURATION = 0.6;
// Several new pad/FX profiles have releases up to ~1.8s (module docs:
// the defining "slow attack / long release" pad characteristic, plus
// FX 4 "atmosphere"'s deliberately even slower envelope) -- a bigger
// gap between slots than the original 0.4s keeps one voice's release
// tail from bleeding into the NEXT case's measurement window and
// skewing its RMS/centroid reading.
const GAP = 2.2;
const SLOT = NOTE_DURATION + GAP;

interface Case {
  label: string;
  program: number;
  note: number;
  channel: number;
  drum?: boolean;
}

const CASES: Case[] = [
  { label: 'Acoustic Grand Piano (unchanged)', program: 0, note: 60, channel: 0 },
  { label: 'Bright Acoustic Piano', program: 1, note: 60, channel: 1 },
  { label: 'Electric Grand Piano', program: 2, note: 60, channel: 2 },
  { label: 'Honky-tonk Piano', program: 3, note: 60, channel: 3 },
  { label: 'Electric Piano 1 (Rhodes)', program: 4, note: 60, channel: 4 },
  { label: 'Electric Piano 2 (Wurlitzer)', program: 5, note: 60, channel: 5 },
  { label: 'Harpsichord', program: 6, note: 60, channel: 6 },
  { label: 'Clavinet', program: 7, note: 60, channel: 7 },
  { label: 'Acoustic Guitar (steel)', program: 25, note: 57, channel: 8 },
  { label: 'Electric Guitar (clean)', program: 27, note: 57, channel: 10 },
  { label: 'Electric Bass (pick)', program: 34, note: 40, channel: 11 },
  { label: 'Lead 3 (calliope)', program: 80, note: 67, channel: 12 },
  { label: 'Drawbar Organ', program: 16, note: 60, channel: 13 },
  { label: 'Rock Organ', program: 18, note: 60, channel: 14 },
  { label: 'Church Organ', program: 19, note: 60, channel: 15 },
  { label: 'Accordion', program: 21, note: 60, channel: 16 },
  { label: 'Harmonica', program: 22, note: 60, channel: 17 },
  { label: 'Violin', program: 40, note: 69, channel: 18 },
  { label: 'Cello', program: 42, note: 48, channel: 19 },
  { label: 'Pizzicato Strings', program: 45, note: 60, channel: 20 },
  { label: 'Trumpet', program: 56, note: 65, channel: 21 },
  { label: 'Tuba', program: 58, note: 36, channel: 22 },
  { label: 'French Horn', program: 60, note: 55, channel: 23 },
  { label: 'Celesta', program: 8, note: 72, channel: 24 },
  { label: 'Marimba', program: 12, note: 55, channel: 25 },
  { label: 'Vibraphone', program: 11, note: 64, channel: 26 },
  { label: 'Music Box', program: 10, note: 76, channel: 27 },
  { label: 'Soprano Sax', program: 64, note: 69, channel: 28 },
  { label: 'Clarinet', program: 71, note: 62, channel: 29 },
  { label: 'Bassoon', program: 70, note: 43, channel: 30 },
  { label: 'Flute', program: 73, note: 74, channel: 31 },
  { label: 'Pan Flute', program: 75, note: 69, channel: 32 },
  { label: 'Blown Bottle', program: 76, note: 60, channel: 33 },
  { label: 'Lead 2 (sawtooth)', program: 81, note: 69, channel: 34 },
  { label: 'Lead 3 (calliope synth)', program: 82, note: 67, channel: 35 },
  { label: 'Lead 4 (chiff)', program: 83, note: 72, channel: 36 },
  { label: 'Lead 5 (charang)', program: 84, note: 64, channel: 37 },
  { label: 'Lead 6 (voice)', program: 85, note: 60, channel: 38 },
  { label: 'Lead 7 (fifths)', program: 86, note: 60, channel: 39 },
  { label: 'Lead 8 (bass + lead)', program: 87, note: 48, channel: 40 },
  { label: 'Pad 1 (new age)', program: 88, note: 60, channel: 41 },
  { label: 'Pad 2 (warm)', program: 89, note: 60, channel: 42 },
  { label: 'Pad 3 (polysynth)', program: 90, note: 60, channel: 43 },
  { label: 'Pad 4 (choir)', program: 91, note: 60, channel: 44 },
  { label: 'Pad 5 (bowed)', program: 92, note: 55, channel: 45 },
  { label: 'Pad 6 (metallic)', program: 93, note: 60, channel: 46 },
  { label: 'Pad 7 (halo)', program: 94, note: 67, channel: 47 },
  { label: 'Pad 8 (sweep)', program: 95, note: 55, channel: 48 },
  { label: 'FX 1 (rain)', program: 96, note: 72, channel: 49 },
  { label: 'FX 2 (soundtrack)', program: 97, note: 48, channel: 50 },
  { label: 'FX 3 (crystal)', program: 98, note: 76, channel: 51 },
  { label: 'FX 4 (atmosphere)', program: 99, note: 43, channel: 52 },
  { label: 'FX 5 (brightness)', program: 100, note: 60, channel: 53 },
  { label: 'FX 6 (goblins)', program: 101, note: 55, channel: 54 },
  { label: 'FX 7 (echoes)', program: 102, note: 69, channel: 55 },
  { label: 'FX 8 (sci-fi)', program: 103, note: 60, channel: 56 },
  // --- BEGIN appended by guitar/bass/strings/ensemble subagent ---
  { label: 'Electric Guitar (jazz)', program: 26, note: 57, channel: 57 },
  { label: 'Overdriven Guitar', program: 29, note: 57, channel: 58 },
  { label: 'Distortion Guitar', program: 30, note: 57, channel: 59 },
  { label: 'Guitar Harmonics', program: 31, note: 57, channel: 60 },
  { label: 'Acoustic Bass', program: 32, note: 40, channel: 61 },
  { label: 'Slap Bass 1', program: 36, note: 40, channel: 62 },
  { label: 'Slap Bass 2', program: 37, note: 40, channel: 63 },
  { label: 'Synth Bass 1', program: 38, note: 36, channel: 64 },
  { label: 'Synth Bass 2', program: 39, note: 36, channel: 65 },
  { label: 'Tremolo Strings', program: 44, note: 69, channel: 66 },
  { label: 'Orchestral Harp', program: 46, note: 60, channel: 67 },
  { label: 'Timpani', program: 47, note: 48, channel: 68 },
  { label: 'String Ensemble 1', program: 48, note: 60, channel: 69 },
  { label: 'String Ensemble 2', program: 49, note: 60, channel: 70 },
  { label: 'Synth Strings 1', program: 50, note: 60, channel: 71 },
  { label: 'Synth Strings 2', program: 51, note: 60, channel: 72 },
  { label: 'Choir Aahs', program: 52, note: 60, channel: 73 },
  { label: 'Voice Oohs', program: 53, note: 60, channel: 74 },
  { label: 'Synth Voice', program: 54, note: 60, channel: 75 },
  { label: 'Orchestra Hit', program: 55, note: 60, channel: 76 },
  // --- END appended by guitar/bass/strings/ensemble subagent ---
  // --- BEGIN appended by percussive/sound-effects subagent ---
  { label: 'Tinkle Bell', program: 112, note: 84, channel: 77 },
  { label: 'Agogo', program: 113, note: 67, channel: 78 },
  { label: 'Steel Drums', program: 114, note: 64, channel: 79 },
  { label: 'Woodblock', program: 115, note: 72, channel: 80 },
  { label: 'Taiko Drum', program: 116, note: 41, channel: 81 },
  { label: 'Melodic Tom', program: 117, note: 60, channel: 82 },
  { label: 'Synth Drum', program: 118, note: 48, channel: 83 },
  { label: 'Reverse Cymbal', program: 119, note: 60, channel: 84 },
  { label: 'Guitar Fret Noise', program: 120, note: 60, channel: 85 },
  { label: 'Breath Noise', program: 121, note: 60, channel: 86 },
  { label: 'Seashore', program: 122, note: 60, channel: 87 },
  { label: 'Bird Tweet', program: 123, note: 72, channel: 88 },
  { label: 'Telephone Ring', program: 124, note: 60, channel: 89 },
  { label: 'Helicopter', program: 125, note: 60, channel: 90 },
  { label: 'Applause', program: 126, note: 60, channel: 91 },
  { label: 'Gunshot', program: 127, note: 60, channel: 92 },
  // --- END appended by percussive/sound-effects subagent ---
  // --- BEGIN appended by synth-brass/ethnic subagent ---
  { label: 'Synth Brass 1', program: 62, note: 60, channel: 93 },
  { label: 'Synth Brass 2', program: 63, note: 60, channel: 94 },
  { label: 'Sitar', program: 104, note: 67, channel: 95 },
  { label: 'Banjo', program: 105, note: 64, channel: 96 },
  { label: 'Shamisen', program: 106, note: 62, channel: 97 },
  { label: 'Koto', program: 107, note: 60, channel: 98 },
  { label: 'Kalimba', program: 108, note: 72, channel: 99 },
  { label: 'Bag pipe', program: 109, note: 69, channel: 100 },
  { label: 'Fiddle', program: 110, note: 69, channel: 101 },
  { label: 'Shanai', program: 111, note: 65, channel: 102 },
  // --- END appended by synth-brass/ethnic subagent ---
  { label: 'Drum: Kick (35)', program: 0, note: 36, channel: 9, drum: true },
  { label: 'Drum: Snare (38)', program: 0, note: 38, channel: 9, drum: true },
  { label: 'Drum: Closed HH (42)', program: 0, note: 42, channel: 9, drum: true },
  { label: 'Drum: Open HH (46)', program: 0, note: 46, channel: 9, drum: true },
  { label: 'Drum: Crash (49)', program: 0, note: 49, channel: 9, drum: true },
];

function makeNoteEvent(overrides: Partial<NoteEvent>): NoteEvent {
  return {
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 0,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 127, nrpnMsb: 127, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 0,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: NOTE_DURATION,
    ...overrides,
  };
}

function rms(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) sum += samples[i]! * samples[i]!;
  return Math.sqrt(sum / samples.length);
}

function spectralCentroidHz(samples: Float32Array, sampleRate: number, maxFreqHz = 8000): number {
  const n = Math.min(samples.length, 4410); // cap DFT cost
  const maxBin = Math.floor((maxFreqHz / sampleRate) * n);
  let weightedSum = 0;
  let magnitudeSum = 0;
  for (let k = 1; k <= maxBin; k += 1) {
    let re = 0;
    let im = 0;
    for (let t = 0; t < n; t += 1) {
      const angle = (-2 * Math.PI * k * t) / n;
      re += samples[t]! * Math.cos(angle);
      im += samples[t]! * Math.sin(angle);
    }
    const magnitude = Math.sqrt(re * re + im * im);
    const freqHz = (k * sampleRate) / n;
    weightedSum += freqHz * magnitude;
    magnitudeSum += magnitude;
  }
  return magnitudeSum > 0 ? weightedSum / magnitudeSum : 0;
}

async function main() {
  const events: NoteEvent[] = CASES.map((c, index) =>
    makeNoteEvent({
      trackIndex: index,
      channel: c.channel,
      note: c.note,
      program: c.program,
      start: index * SLOT,
      duration: NOTE_DURATION,
    })
  );

  const song: ParsedSong = {
    format: 1,
    trackCount: CASES.length,
    division: 480,
    duration: CASES.length * SLOT + 1,
    events,
    infoEvents: [],
    trackSummaries: [],
    textMetadata: { copyright: [], text: [], instrument: [] },
    tempoMap: [],
  };

  const totalSeconds = CASES.length * SLOT + 1;
  const audioContext = new OfflineAudioContext(1, Math.ceil(totalSeconds * SAMPLE_RATE), SAMPLE_RATE);

  const voices = scheduleSong(audioContext as any, song, { profile: 'gm' });
  if (voices.length !== CASES.length) {
    throw new Error(`Expected ${CASES.length} scheduled voices, got ${voices.length}`);
  }
  for (const voice of voices) {
    if (voice.assignment.mode === 'silent') throw new Error(`Voice for note ${voice.event.note} resolved silent`);
  }

  const rendered = await (audioContext as any).startRendering();
  const channelData: Float32Array = rendered.getChannelData(0);

  console.log(`Rendered ${totalSeconds.toFixed(1)}s, ${channelData.length} samples. Per-voice measurements:\n`);
  let failures = 0;
  for (let i = 0; i < CASES.length; i += 1) {
    const c = CASES[i]!;
    const startSample = Math.round(i * SLOT * SAMPLE_RATE);
    const endSample = Math.round((i * SLOT + NOTE_DURATION + 2.0) * SAMPLE_RATE); // include the (possibly long) release tail
    const window = channelData.slice(startSample, Math.min(endSample, channelData.length));
    const energy = rms(window);
    const centroid = spectralCentroidHz(window, SAMPLE_RATE);
    const ok = energy > 0.001;
    if (!ok) failures += 1;
    console.log(
      `${ok ? 'OK  ' : 'FAIL'} ${c.label.padEnd(30)} RMS=${energy.toFixed(4)}  centroid=${centroid.toFixed(0)}Hz${c.drum ? '  (drum)' : ''}`
    );
  }

  if (failures > 0) {
    console.error(`\n${failures} voice(s) produced silence.`);
    process.exit(1);
  }
  console.log('\nAll new voices produced real, non-silent audio.');

  // Extra proof for the task's own requirement: pad envelopes should be
  // measurably slower-attack than lead envelopes IN THE RENDERED AUDIO,
  // not just in the profile constants. Measures the time from note-on to
  // 90%-of-this-voice's-own-peak RMS (50ms sliding frames) for one lead
  // and one pad case and asserts the pad's attack is meaningfully slower.
  function timeToNinetyPercentPeakSeconds(caseIndex: number): number {
    const startSample = Math.round(caseIndex * SLOT * SAMPLE_RATE);
    const endSample = Math.round((caseIndex * SLOT + NOTE_DURATION + 2.0) * SAMPLE_RATE);
    const window = channelData.slice(startSample, Math.min(endSample, channelData.length));
    const frameSize = Math.round(0.05 * SAMPLE_RATE);
    const frameRmsValues: number[] = [];
    for (let offset = 0; offset < window.length; offset += frameSize) {
      frameRmsValues.push(rms(window.slice(offset, offset + frameSize)));
    }
    const peak = Math.max(...frameRmsValues);
    const threshold = peak * 0.9;
    const frameIndex = frameRmsValues.findIndex((value) => value >= threshold);
    return ((frameIndex >= 0 ? frameIndex : frameRmsValues.length) * frameSize) / SAMPLE_RATE;
  }

  const leadCaseIndex = CASES.findIndex((c) => c.program === 81 && !c.drum);
  const padCaseIndex = CASES.findIndex((c) => c.program === 89 && !c.drum);
  if (leadCaseIndex >= 0 && padCaseIndex >= 0) {
    const leadAttackSeconds = timeToNinetyPercentPeakSeconds(leadCaseIndex);
    const padAttackSeconds = timeToNinetyPercentPeakSeconds(padCaseIndex);
    console.log(
      `\nAttack-time proof: Lead 2 (sawtooth) reaches 90% of its own peak at ${leadAttackSeconds.toFixed(3)}s; ` +
        `Pad 2 (warm) reaches 90% of its own peak at ${padAttackSeconds.toFixed(3)}s.`
    );
    if (padAttackSeconds <= leadAttackSeconds) {
      console.error('FAIL: pad attack was not measurably slower than the lead attack in the rendered audio.');
      process.exit(1);
    }
    console.log('OK: the pad genuinely ramps up slower than the lead in the rendered audio, not just in profile constants.');
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
