/**
 * Renders the tuning-fault demo phrase through `schedulePianoSong()` with
 * different `TuningProfile`s, to real WAV files, using the same real
 * `node-web-audio-api` `OfflineAudioContext` backend (and the same WAV
 * encoder/normalization approach) as `render-to-wav.ts` -- proof this
 * feature produces real, different audio, not just passing unit tests.
 *
 * Usage: node scripts/render-tuning-demo.mjs <outputDir>
 * (Built from this file via esbuild -- see `npm run build:render-tuning-demo`.)
 */
import { OfflineAudioContext } from 'node-web-audio-api';
import { writeFileSync, mkdirSync } from 'node:fs';
import { schedulePianoSong } from '../src/piano-acoustic-voice.ts';
import {
  PRISTINE_TUNING_PROFILE,
  BADLY_OUT_OF_TUNE_SALOON_PROFILE,
  MOSTLY_FINE_ONE_WEAK_STRING_PROFILE,
} from '../src/tuning-profile.ts';

const SAMPLE_RATE = 44100;
const CHANNELS = 2;

function encodeWav(audioBuffer, sampleRate, numberOfChannels) {
  const numFrames = audioBuffer.length;
  const bytesPerSample = 2;
  const blockAlign = numberOfChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;

  const buffer = Buffer.alloc(44 + dataSize);
  let offset = 0;
  buffer.write('RIFF', offset); offset += 4;
  buffer.writeUInt32LE(36 + dataSize, offset); offset += 4;
  buffer.write('WAVE', offset); offset += 4;
  buffer.write('fmt ', offset); offset += 4;
  buffer.writeUInt32LE(16, offset); offset += 4;
  buffer.writeUInt16LE(1, offset); offset += 2;
  buffer.writeUInt16LE(numberOfChannels, offset); offset += 2;
  buffer.writeUInt32LE(sampleRate, offset); offset += 4;
  buffer.writeUInt32LE(sampleRate * blockAlign, offset); offset += 4;
  buffer.writeUInt16LE(blockAlign, offset); offset += 2;
  buffer.writeUInt16LE(16, offset); offset += 2;
  buffer.write('data', offset); offset += 4;
  buffer.writeUInt32LE(dataSize, offset); offset += 4;

  const channelData = [];
  for (let channel = 0; channel < numberOfChannels; channel += 1) channelData.push(audioBuffer.getChannelData(channel));

  let peak = 0;
  for (let channel = 0; channel < numberOfChannels; channel += 1) {
    const data = channelData[channel];
    for (let i = 0; i < data.length; i += 1) {
      const abs = Math.abs(data[i]);
      if (abs > peak) peak = abs;
    }
  }
  const targetPeak = 0.891;
  const normalizationScale = peak > targetPeak ? targetPeak / peak : 1;
  if (normalizationScale !== 1) {
    console.log(`  Peak was ${peak.toFixed(3)} (would clip) -- normalizing by x${normalizationScale.toFixed(4)}.`);
  }

  for (let frame = 0; frame < numFrames; frame += 1) {
    for (let channel = 0; channel < numberOfChannels; channel += 1) {
      const sample = Math.max(-1, Math.min(1, channelData[channel][frame] * normalizationScale));
      const intSample = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
      buffer.writeInt16LE(Math.round(intSample), offset);
      offset += 2;
    }
  }
  return buffer;
}

/** A short, recognizable phrase across bass/mid/treble -- same notes for
 * every profile, so the only difference between renders is the tuning
 * profile, not the material. */
function buildPhraseEvents() {
  const notes = [36, 43, 48, 52, 55, 60, 64, 67, 72, 76, 79, 84, 91, 96];
  return notes.map((note, index) => ({
    trackIndex: 0, channel: 0, note, velocity: 100, program: 0,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: index * 0.4, duration: 0.55,
  }));
}

function buildPhraseSong() {
  const events = buildPhraseEvents();
  const duration = events.reduce((m, e) => Math.max(m, e.start + e.duration), 0);
  return {
    format: 1, trackCount: 1, division: 480, duration,
    events, infoEvents: [],
    trackSummaries: [{
      index: 0, name: 'Tuning demo phrase', hasPlayableNotes: true, noteCount: events.length,
      lyricCount: 0, programCount: 1, controlChangeCount: 0, tempoCount: 0, sysexCount: 0, metaCount: 0,
      programValues: [0], controlNumbers: [], descriptions: [],
    }],
    textMetadata: { copyright: [], text: [], instrument: [] },
    tempoMap: [],
  };
}

async function renderProfile(song, outputPath, tuningProfileByTrack) {
  const extraTailSeconds = 8;
  const totalSeconds = song.duration + extraTailSeconds;
  const totalFrames = Math.ceil(totalSeconds * SAMPLE_RATE);
  const offlineContext = new OfflineAudioContext(CHANNELS, totalFrames, SAMPLE_RATE);

  const voices = schedulePianoSong(offlineContext, song, { tuningProfileByTrack });
  console.log(`  Scheduled ${voices.length} piano voice(s).`);

  const renderedBuffer = await offlineContext.startRendering();
  console.log(`  Rendered ${renderedBuffer.duration.toFixed(2)}s @ ${renderedBuffer.sampleRate}Hz, ${renderedBuffer.numberOfChannels}ch.`);

  const wavBytes = encodeWav(renderedBuffer, renderedBuffer.sampleRate, renderedBuffer.numberOfChannels);
  writeFileSync(outputPath, wavBytes);
  console.log(`  Wrote ${outputPath} (${wavBytes.length} bytes).`);
}

async function main() {
  const [, , outputDirArg] = process.argv;
  const outputDir = outputDirArg || '.';
  mkdirSync(outputDir, { recursive: true });

  const song = buildPhraseSong();
  console.log(`Phrase: ${song.events.length} notes, ${song.duration.toFixed(2)}s.`);

  console.log('\n--- Rendering: pristine (A440, no faults) ---');
  await renderProfile(song, `${outputDir}/tuning-demo-pristine.wav`, { 0: PRISTINE_TUNING_PROFILE });

  console.log('\n--- Rendering: badly out-of-tune saloon piano ---');
  await renderProfile(song, `${outputDir}/tuning-demo-badly-out-of-tune-saloon.wav`, { 0: BADLY_OUT_OF_TUNE_SALOON_PROFILE });

  console.log('\n--- Rendering: mostly fine, one weak string ---');
  await renderProfile(song, `${outputDir}/tuning-demo-mostly-fine-one-weak-string.wav`, { 0: MOSTLY_FINE_ONE_WEAK_STRING_PROFILE });

  console.log('\nDone.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
