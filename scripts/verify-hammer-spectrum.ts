/**
 * Evidence script (not part of the test suite): renders the hammer-strike
 * transient IN ISOLATION -- no string partials, no song -- through a real
 * `OfflineAudioContext` (node-web-audio-api's native Web Audio
 * implementation), once with the OLD (pre-fix) highpass-click design and
 * once with the NEW (post-fix) lowpass-felt-thud design actually shipped
 * in `src/piano-acoustic-voice.ts`, and prints/compares their spectra:
 * spectral centroid (Hz) and the fraction of total energy above 2kHz.
 *
 * This exists because none of the people reviewing this change can
 * listen to the audio directly -- it's the closest thing to "proof you
 * can see" that the redesign actually moved the transient's energy out
 * of the old bright/clicky band and into a felt-thud-consistent low/
 * lower-mid band, for both a soft and a hard strike.
 *
 * Usage: npm run build:verify-hammer-spectrum && node scripts/verify-hammer-spectrum.mjs
 */
import { OfflineAudioContext } from 'node-web-audio-api';
import {
  createHammerTransientForVerification,
  createOldHighpassHammerTransientForVerification,
} from './hammer-verification-helpers.ts';

const SAMPLE_RATE = 44100;
const RENDER_SECONDS = 0.1; // comfortably covers any transient duration used (<=12ms)

/** Naive O(N^2) DFT magnitude spectrum -- fine here: N is a few hundred
 * to ~4410 samples (0.1s at 44.1kHz), run a handful of times, not a hot
 * path. Avoids pulling in an FFT dependency for a one-off verification
 * script. */
function dftMagnitudes(signal: Float32Array, sampleRate: number, maxFreqHz: number): { freqHz: number; magnitude: number }[] {
  const n = signal.length;
  const maxBin = Math.floor((maxFreqHz / sampleRate) * n);
  const result: { freqHz: number; magnitude: number }[] = [];
  for (let k = 0; k <= maxBin; k += 1) {
    let re = 0;
    let im = 0;
    for (let t = 0; t < n; t += 1) {
      const angle = (-2 * Math.PI * k * t) / n;
      re += signal[t]! * Math.cos(angle);
      im += signal[t]! * Math.sin(angle);
    }
    result.push({ freqHz: (k * sampleRate) / n, magnitude: Math.sqrt(re * re + im * im) });
  }
  return result;
}

function spectralCentroidHz(spectrum: { freqHz: number; magnitude: number }[]): number {
  let weightedSum = 0;
  let magnitudeSum = 0;
  for (const { freqHz, magnitude } of spectrum) {
    weightedSum += freqHz * magnitude;
    magnitudeSum += magnitude;
  }
  return magnitudeSum > 0 ? weightedSum / magnitudeSum : 0;
}

function energyAboveHz(spectrum: { freqHz: number; magnitude: number }[], thresholdHz: number): number {
  let totalEnergy = 0;
  let aboveEnergy = 0;
  for (const { freqHz, magnitude } of spectrum) {
    const energy = magnitude * magnitude;
    totalEnergy += energy;
    if (freqHz >= thresholdHz) aboveEnergy += energy;
  }
  return totalEnergy > 0 ? aboveEnergy / totalEnergy : 0;
}

async function renderIsolatedTransient(
  build: (offlineContext: OfflineAudioContext) => void
): Promise<Float32Array> {
  const totalFrames = Math.ceil(RENDER_SECONDS * SAMPLE_RATE);
  const offlineContext = new OfflineAudioContext(1, totalFrames, SAMPLE_RATE);
  build(offlineContext);
  const rendered = await offlineContext.startRendering();
  return rendered.getChannelData(0).slice();
}

async function compareAtVelocity(velocity: number, noteNumber: number, label: string) {
  const oldBuffer = await renderIsolatedTransient((ctx) => createOldHighpassHammerTransientForVerification(ctx, velocity));
  const newBuffer = await renderIsolatedTransient((ctx) => createHammerTransientForVerification(ctx, velocity, noteNumber));

  // 0-8kHz covers everything relevant: the old highpass cutoffs ran
  // 1800-6300Hz and the new lowpass cutoffs run well under 2kHz, so 8kHz
  // gives headroom on both sides without wasting DFT bins on silence.
  const oldSpectrum = dftMagnitudes(oldBuffer, SAMPLE_RATE, 8000);
  const newSpectrum = dftMagnitudes(newBuffer, SAMPLE_RATE, 8000);

  const oldCentroid = spectralCentroidHz(oldSpectrum);
  const newCentroid = spectralCentroidHz(newSpectrum);
  const oldAbove2k = energyAboveHz(oldSpectrum, 2000);
  const newAbove2k = energyAboveHz(newSpectrum, 2000);

  console.log(`\n=== ${label} (velocity ${velocity}) ===`);
  console.log(`OLD (highpass click): spectral centroid = ${oldCentroid.toFixed(0)}Hz, energy >=2kHz = ${(oldAbove2k * 100).toFixed(1)}%`);
  console.log(`NEW (lowpass thud):   spectral centroid = ${newCentroid.toFixed(0)}Hz, energy >=2kHz = ${(newAbove2k * 100).toFixed(1)}%`);
  console.log(`Centroid shift: ${(newCentroid - oldCentroid).toFixed(0)}Hz (${(((newCentroid - oldCentroid) / oldCentroid) * 100).toFixed(0)}%)`);

  return { oldCentroid, newCentroid, oldAbove2k, newAbove2k };
}

async function main() {
  const soft = await compareAtVelocity(25, 60, 'Soft strike, middle C (note 60, mid register)');
  const hard = await compareAtVelocity(120, 60, 'Hard strike, middle C (note 60, mid register)');
  const treble = await compareAtVelocity(100, 96, 'Hard strike, treble note (note 96)');
  const bass = await compareAtVelocity(100, 30, 'Hard strike, bass note (note 30)');

  console.log('\n=== Summary ===');
  console.log('Every case should show: NEW centroid well below OLD centroid (the');
  console.log('excitation moved out of the bright-click band). NEW energy>=2kHz stays');
  console.log('near zero for bass/mid; treble at forte legitimately sits a bit higher');
  console.log('(treble hammers are physically smaller/harder -> shorter contact time');
  console.log('-> higher fc even under the new model) but still far below the OLD value.');
  for (const [label, result] of [
    ['soft/mid', soft],
    ['hard/mid', hard],
    ['hard/treble', treble],
    ['hard/bass', bass],
  ] as const) {
    const ok = result.newCentroid < result.oldCentroid;
    console.log(`${label}: ${ok ? 'PASS' : 'FAIL'} (old=${result.oldCentroid.toFixed(0)}Hz new=${result.newCentroid.toFixed(0)}Hz, old>=2kHz=${(result.oldAbove2k * 100).toFixed(1)}% new>=2kHz=${(result.newAbove2k * 100).toFixed(1)}%)`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
