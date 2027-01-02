/**
 * Verification-only helpers for `scripts/verify-hammer-spectrum.ts`:
 * build the isolated hammer-strike noise graph in a real
 * `OfflineAudioContext`, once using the REAL, currently-shipped NEW
 * implementation (`createHammerTransient()` from
 * `src/piano-acoustic-voice.ts`) and once using a frozen replica of the
 * OLD (pre-fix) implementation it replaced, so the before/after spectral
 * comparison is against actual shipped code on the NEW side, not a
 * second reimplementation that could drift from it.
 */
import { createHammerTransient, getPianoRegisterProfile, velocityToBrightness, PIANO_VOICE_LEVEL } from '../src/piano-acoustic-voice.ts';

/** Builds the NEW (real, shipped) hammer transient directly into
 * `offlineContext.destination`, using the actual production function. */
export function createHammerTransientForVerification(offlineContext: any, velocity: number, note: number): void {
  const registerProfile = getPianoRegisterProfile(note);
  const brightness = velocityToBrightness(velocity);
  createHammerTransient(offlineContext, offlineContext.destination, 0, velocity, brightness, registerProfile, false);
}

/**
 * Frozen replica of the OLD hammer transient this fix replaced (prior to
 * this change, `scheduleHammerTransient()` in
 * `src/piano-acoustic-voice.ts`): fixed 20ms white-noise burst, HIGHPASS
 * filtered at `1800 + brightness*4500`Hz, 2ms linear attack then
 * exponential decay. Kept here, not in production, purely so this
 * before/after comparison has a real, byte-for-byte match of what
 * shipped before instead of a paraphrase.
 */
export function createOldHighpassHammerTransientForVerification(offlineContext: any, velocity: number): void {
  const OLD_DURATION_SECONDS = 0.02;
  const OLD_CUTOFF_BASE_HZ = 1800;
  const OLD_CUTOFF_VELOCITY_RANGE_HZ = 4500;

  const brightness = velocityToBrightness(velocity);
  const sampleRate = offlineContext.sampleRate || 44100;
  const length = Math.max(1, Math.round(OLD_DURATION_SECONDS * sampleRate));
  const buffer = offlineContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }

  const noiseSource = offlineContext.createBufferSource();
  noiseSource.buffer = buffer;

  const filter = offlineContext.createBiquadFilter();
  filter.type = 'highpass';
  const cutoffHz = OLD_CUTOFF_BASE_HZ + brightness * OLD_CUTOFF_VELOCITY_RANGE_HZ;
  filter.frequency.setValueAtTime(cutoffHz, 0);
  filter.Q.setValueAtTime(0.7, 0);

  const gain = offlineContext.createGain();
  const velocityGain = Math.max(0.08, Math.min(1, velocity / 110));
  const peakGain = PIANO_VOICE_LEVEL * (0.06 + 0.16 * velocityGain);
  gain.gain.setValueAtTime(0.0001, 0);
  gain.gain.linearRampToValueAtTime(peakGain, 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, OLD_DURATION_SECONDS);

  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(offlineContext.destination);

  noiseSource.start(0);
  noiseSource.stop(OLD_DURATION_SECONDS + 0.01);
}
