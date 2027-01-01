/**
 * Offline, file-to-WAV renderer: parses a real .mid file and renders it
 * through this package's actual `scheduleSong()` playback path (the same
 * code every browser consumer, including Forgotten Staves, calls) using
 * a real `OfflineAudioContext` -- `node-web-audio-api`'s native (Rust/cpal
 * via napi-rs) implementation of the Web Audio API spec, not a hand-rolled
 * shim. No sample playback, no browser: this is Node calling the real
 * Web Audio graph (oscillators, gains, buffer sources, biquad filters)
 * and rendering it to a PCM buffer, which is then written out as a
 * standard 16-bit PCM WAV file.
 *
 * Usage:
 *   node scripts/render-to-wav.mjs <input.mid> <output.wav> [extraTailSeconds]
 *
 * (Built from scripts/render-to-wav.ts via esbuild -- see
 * `npm run render:wav` in package.json. `node-web-audio-api` is a native
 * addon, so it's marked external in the esbuild config and loaded
 * directly by Node, not bundled.)
 */
import { OfflineAudioContext } from 'node-web-audio-api';
import { writeFileSync, readFileSync } from 'node:fs';
import { parseMidiFile } from '../src/midi-parser.ts';
import { scheduleSong } from '../src/engine.ts';

const SAMPLE_RATE = 44100;
const CHANNELS = 2;

function encodeWav(audioBuffer, sampleRate, numberOfChannels) {
  const numFrames = audioBuffer.length;
  const bytesPerSample = 2; // 16-bit PCM
  const blockAlign = numberOfChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;

  const buffer = Buffer.alloc(44 + dataSize);
  let offset = 0;

  buffer.write('RIFF', offset); offset += 4;
  buffer.writeUInt32LE(36 + dataSize, offset); offset += 4;
  buffer.write('WAVE', offset); offset += 4;
  buffer.write('fmt ', offset); offset += 4;
  buffer.writeUInt32LE(16, offset); offset += 4; // PCM fmt chunk size
  buffer.writeUInt16LE(1, offset); offset += 2; // audio format = PCM
  buffer.writeUInt16LE(numberOfChannels, offset); offset += 2;
  buffer.writeUInt32LE(sampleRate, offset); offset += 4;
  buffer.writeUInt32LE(sampleRate * blockAlign, offset); offset += 4; // byte rate
  buffer.writeUInt16LE(blockAlign, offset); offset += 2;
  buffer.writeUInt16LE(16, offset); offset += 2; // bits per sample
  buffer.write('data', offset); offset += 4;
  buffer.writeUInt32LE(dataSize, offset); offset += 4;

  const channelData = [];
  for (let channel = 0; channel < numberOfChannels; channel += 1) {
    channelData.push(audioBuffer.getChannelData(channel));
  }

  // Real, measured problem on the first render of a full multi-voice
  // piece: summing many simultaneous additive-piano partials/unison
  // strings (and their hammer transients) across a real polyphonic song
  // regularly exceeds +/-1.0 full scale -- 25-30% of samples hard-clipped
  // at int16 full scale before this normalization pass was added. This is
  // an ordinary final-mix gain-staging step (every real mixing console
  // needs a master trim/limiter when many voices sum), not a change to
  // any individual voice's synthesis: find the true peak across every
  // channel/frame and, only if it would clip, scale the whole render
  // down uniformly (preserving relative dynamics) to -1 dBFS headroom.
  let peak = 0;
  for (let channel = 0; channel < numberOfChannels; channel += 1) {
    const data = channelData[channel];
    for (let i = 0; i < data.length; i += 1) {
      const abs = Math.abs(data[i]);
      if (abs > peak) peak = abs;
    }
  }
  const targetPeak = 0.891; // -1 dBFS
  const normalizationScale = peak > targetPeak ? targetPeak / peak : 1;
  if (normalizationScale !== 1) {
    console.log(`Peak was ${peak.toFixed(3)} (would clip) -- normalizing by x${normalizationScale.toFixed(4)} to ${targetPeak} peak.`);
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

async function main() {
  const [, , inputPath, outputPath, extraTailArg] = process.argv;
  if (!inputPath || !outputPath) {
    console.error('Usage: node render-to-wav.mjs <input.mid> <output.wav> [extraTailSeconds]');
    process.exit(1);
  }

  const extraTailSeconds = extraTailArg ? Number(extraTailArg) : 12; // cover bass natural-decay + pedal hang tails

  const midiBytes = new Uint8Array(readFileSync(inputPath));
  const song = parseMidiFile(midiBytes);
  console.log(`Parsed ${inputPath}: ${song.events.length} notes, duration ${song.duration.toFixed(2)}s`);

  const totalSeconds = song.duration + extraTailSeconds;
  const totalFrames = Math.ceil(totalSeconds * SAMPLE_RATE);

  const offlineContext = new OfflineAudioContext(CHANNELS, totalFrames, SAMPLE_RATE);
  const voices = scheduleSong(offlineContext, song, { profile: 'gm' });

  const pianoVoiceCount = voices.filter((voice) => voice.pianoVoice).length;
  console.log(`Scheduled ${voices.length} voices (${pianoVoiceCount} through the additive piano-timbre voice).`);

  const renderedBuffer = await offlineContext.startRendering();
  console.log(`Rendered ${renderedBuffer.duration.toFixed(2)}s @ ${renderedBuffer.sampleRate}Hz, ${renderedBuffer.numberOfChannels}ch.`);

  const wavBytes = encodeWav(renderedBuffer, renderedBuffer.sampleRate, renderedBuffer.numberOfChannels);
  writeFileSync(outputPath, wavBytes);
  console.log(`Wrote ${outputPath} (${wavBytes.length} bytes).`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
