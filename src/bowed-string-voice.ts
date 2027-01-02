/**
 * Prototype, opt-in bowed-string voice: a shared, parameterized physical
 * model for the GM violin family (violin, viola, cello, contrabass),
 * following the same pattern as `piano-acoustic-voice.ts` and
 * `plucked-string-voice.ts` but built on a genuinely different excitation
 * than either: a BOW, not a hammer or a pluck.
 *
 * A bowed string is SELF-SUSTAINING: the bow continuously feeds energy
 * into the string via stick-slip friction for as long as it's drawn, so
 * (unlike the piano's struck string or the guitar/bass's plucked string,
 * both of which ring out and decay once the exciting event is over) a
 * bowed note has almost no natural decay while held -- it only stops
 * quickly once the bow lifts or the player damps the string. That is the
 * single biggest structural difference from `plucked-string-voice.ts`:
 * this model's envelope is wind-instrument-like (flat sustain, fast
 * release tied to note-off), not the plucked model's per-harmonic
 * exponential decay tail.
 *
 * Two more genuinely bowed-specific behaviors this model encodes:
 *
 * 1. Helmholtz motion: a bowed string doesn't vibrate sinusoidally. The
 *    "Helmholtz corner" -- a single kink -- travels back and forth along
 *    the string, triggering the alternating stick/slip friction that
 *    sustains the motion. The resulting force the string exerts on the
 *    bridge is (ideally) a SAWTOOTH wave, which is why a bowed string's
 *    spectrum is much richer in upper harmonics than a plucked note of
 *    the same pitch (docs/bowed-string-research.md section 1, citing
 *    Fletcher & Rossing and Woodhouse & Galluzzo). This prototype encodes
 *    that richness as a shallower per-harmonic amplitude rolloff
 *    (`bowedHarmonicGain()`, exponent ~1) than the plucked-string model's
 *    `1/n^2` law, while staying in this package's existing explicit
 *    per-partial additive-oscillator style rather than switching to a
 *    literal sawtooth carrier.
 * 2. Bow-scrape settling attack: establishing Helmholtz motion takes a
 *    brief, audibly unstable moment -- real bow-attack measurements show
 *    a few periods of irregular motion before the tone locks into the
 *    clean sawtooth cycle (docs/bowed-string-research.md section 2,
 *    citing Woodhouse & Galluzzo's measured "perfect" vs. "settling"
 *    attack transients). Modeled as a short filtered-noise burst PLUS a
 *    couple of small pitch perturbations on each oscillator that resolve
 *    to the true pitch by the end of the attack window -- structurally
 *    similar to the calliope voice's continuous wobble
 *    (`calliope-voice.ts`), except here the instability is confined to
 *    the attack only, not sustained for the whole note (a bowed string
 *    that has locked into Helmholtz motion holds pitch steadily, unlike
 *    a calliope's continuously fluctuating steam pressure).
 *
 * Grounding: see `docs/bowed-string-research.md` for the cited acoustic
 * claims this file encodes, including the per-instrument body-resonance
 * approximations used by `bowed-string-family-voices.ts`. Every numeric
 * constant/profile is a simplified, representative approximation of the
 * cited literature, not a measurement of a specific real instrument.
 *
 * Deliberately additive and separate from `engine.ts` /
 * `instrument-family-voices.ts`: this file does not modify either.
 */
import type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
} from './engine.ts';
import { midiNoteToFrequencyHz } from './pitch.ts';
import type { NoteEvent } from './types.ts';

const MIN_ATTACK_FLOOR_SECONDS = 0.008;
const MIN_NOTE_DURATION_SECONDS = 0.05;

/** Output level of one full-velocity bowed-string note, picked in the
 * same spirit as `PLUCKED_STRING_VOICE_LEVEL`/`PIANO_VOICE_LEVEL` -- no
 * rendered bowed-string demo piece exists to measure clipping against
 * yet, so this sits near the piano's 0.16 and the plucked-string
 * family's 0.18, not independently measured. */
export const BOWED_STRING_VOICE_LEVEL = 0.17;

/** Describes one instrument's body-resonance peak, same structural role
 * as `plucked-string-voice.ts`'s `BodyResonanceProfile` -- a single
 * peaking-filter approximation of the violin family's real "main air"
 * (A0, Helmholtz) resonance, not a full multi-mode body transfer
 * function. See `docs/bowed-string-research.md` section 4. */
export interface BodyResonanceProfile {
  frequencyHz: number;
  q: number;
  gainDb: number;
}

/** One instrument's physical bowed-string parameters. */
export interface BowedStringProfile {
  /** Label for debugging/tests, not shown to end users. */
  name: string;
  /** How many harmonic partials to synthesize above (and including) the
   * fundamental. */
  partialCount: number;
  /** Baseline per-harmonic amplitude rolloff exponent: amplitude of
   * partial `n` is proportional to `1/n^harmonicRolloffExponent`. Smaller
   * = richer in upper harmonics (brighter, more sawtooth-like, per
   * Helmholtz motion -- section 1); kept well below the plucked-string
   * model's effective `n^2` falloff for exactly that reason. */
  harmonicRolloffExponent: number;
  /** Modest velocity(bow-pressure)-to-brightness effect: fraction (0-1)
   * of `harmonicRolloffExponent` shaved off at full velocity. Real bowed
   * strings do get a little brighter under a harder bow stroke, but far
   * less dramatically than brass's lip-reed-driven brightening
   * (`brass-voice.ts`) -- see docs/bowed-string-research.md section 5 for
   * why this is deliberately a SMALL number per profile, in contrast to
   * brass's large one. */
  velocityBrightnessGrowth: number;
  /** Body/soundboard resonance this instrument's box couples string
   * energy into -- every bowed string in this family has one (unlike the
   * guitar/bass family's solid-body electrics with `bodyResonance: null`
   * -- section 4). */
  bodyResonance: BodyResonanceProfile;
  /** Base bow-scrape settling time in seconds (register-scaled lower for
   * lower notes by `bowSettlingSecondsForNote()`) -- section 2. */
  bowSettlingSeconds: number;
  /** Fast release tied to note-off: this is the wind-instrument-like
   * envelope shape the whole file exists to encode -- once the bow lifts,
   * the string's own damping (plus the player's fingers/bow stopping the
   * string) kills the tone quickly, nothing like the plucked-string
   * model's multi-second natural decay tail. */
  releaseSeconds: number;
  /** Lowpass cutoff for the bow-scrape noise transient. */
  bowNoiseCutoffHz: number;
}

/**
 * The per-harmonic amplitude law this model uses in place of the
 * plucked-string model's pluck-position comb-filter law: a simple power
 * rolloff, `1/ratio^exponent`. A bowed string's Helmholtz sawtooth
 * carries energy across many more harmonics than a plucked string's
 * `1/n^2` falloff would (docs/bowed-string-research.md section 1) --
 * callers use a shallower `exponent` (closer to 1) than the plucked
 * model's effective 2 to encode that directly.
 */
export function bowedHarmonicGain(ratio: number, exponent: number): number {
  return 1 / Math.pow(ratio, exponent);
}

/**
 * Resolves the velocity(bow-pressure)-adjusted rolloff exponent: higher
 * velocity shaves a fraction of the baseline exponent off (richer upper
 * harmonics), clamped so it never goes unphysically flat. Deliberately a
 * SMALL effect relative to `brass-voice.ts`'s `brassEffectiveRolloffExponent`
 * -- see `BowedStringProfile.velocityBrightnessGrowth` docs.
 */
export function bowedEffectiveRolloffExponent(profile: BowedStringProfile, velocityNorm: number): number {
  const reduction = profile.velocityBrightnessGrowth * Math.max(0, Math.min(1, velocityNorm));
  return Math.max(0.4, profile.harmonicRolloffExponent * (1 - reduction));
}

/**
 * Register-scaled bow-scrape settling time: lower (physically longer/
 * thicker-string) notes take a little longer to settle into stable
 * Helmholtz motion than high notes, the same register-dependent-transient
 * framing `calliope-voice.ts`'s `calliopeAttackSeconds()` uses for a
 * different (pressure-build) reason. Tapers to the unmodified base value
 * by 48 semitones above the reference note.
 */
export function bowSettlingSecondsForNote(note: number, baseSeconds: number): number {
  const REFERENCE_NOTE = 48;
  const SPAN_NOTES = 48;
  const notesAboveReference = Math.max(0, note - REFERENCE_NOTE);
  const taper = Math.max(0, 1 - notesAboveReference / SPAN_NOTES);
  return baseSeconds * (1 + 0.6 * taper);
}

export interface BowedStringOscillator {
  oscillator: OscillatorNodeLike;
  gain: GainNodeLike;
  partialRatio: number;
}

/** The bow-scrape settling transient's own nodes, or null if the context
 * can't build buffer sources. Unlike the plucked-string model's short,
 * fixed-duration pluck-noise burst, this one spans the WHOLE attack
 * window and fades out as the tone locks into Helmholtz motion -- see
 * module docs point 2. */
export interface BowScrapeTransient {
  noiseSource: AudioBufferSourceNodeLike;
  filter: BiquadFilterNodeLike;
  gain: GainNodeLike;
  durationSeconds: number;
}

export interface ScheduledBowedStringVoice {
  event: NoteEvent;
  profile: BowedStringProfile;
  startTime: number;
  noteOffTime: number;
  stopTime: number;
  attackSeconds: number;
  oscillators: BowedStringOscillator[];
  noteGain: GainNodeLike;
  bodyResonanceFilter: BiquadFilterNodeLike;
  bowScrape: BowScrapeTransient | null;
}

export interface ScheduleBowedStringVoiceOptions {
  destination?: AudioNodeLike;
}

const BOW_SCRAPE_GAIN_SCALE = 0.3;

/**
 * Builds and schedules the bow-scrape settling transient for one note: a
 * noise burst, lowpass-filtered at `profile.bowNoiseCutoffHz`, that fades
 * out across the WHOLE settling window (not a short fixed burst) as the
 * harmonic partials ramp up into stable Helmholtz motion. Returns null if
 * the context can't build buffer sources.
 */
export function createBowScrapeTransient(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  durationSeconds: number,
  velocityGain: number,
  profile: BowedStringProfile
): BowScrapeTransient | null {
  if (typeof audioContext.createBufferSource !== 'function' || typeof audioContext.createBuffer !== 'function') {
    return null;
  }

  const sampleRate = audioContext.sampleRate || 44100;
  const length = Math.max(1, Math.round(durationSeconds * sampleRate));
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }

  const noiseSource = audioContext.createBufferSource();
  noiseSource.buffer = buffer;

  const filter = audioContext.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(profile.bowNoiseCutoffHz, startTime);
  filter.Q.setValueAtTime(0.6, startTime);

  const gain = audioContext.createGain();
  const peakGain = BOWED_STRING_VOICE_LEVEL * BOW_SCRAPE_GAIN_SCALE * velocityGain;
  gain.gain.setValueAtTime(peakGain, startTime);
  // Fades out across the whole settling window, not a short transient --
  // the noisy "surface sound" recedes as the Helmholtz corner locks into
  // its stable cycle (module docs point 2).
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSeconds);

  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);

  noiseSource.start(startTime);
  noiseSource.stop(startTime + durationSeconds + 0.01);

  return { noiseSource, filter, gain, durationSeconds };
}

const PITCH_INSTABILITY_STEPS = 2;
const PITCH_INSTABILITY_CENTS = 12;

/**
 * Schedules one bowed-string note: an additive bank of harmonic partials
 * whose amplitude follows a shallow (Helmholtz-sawtooth-informed) rolloff
 * that brightens modestly with bow pressure/velocity, a body-resonance
 * peaking filter, a register-scaled bow-scrape settling attack with a
 * couple of small pitch perturbations that resolve to true pitch, and a
 * FLAT sustain with a fast release tied to note-off (no natural decay
 * while held -- the defining self-sustaining-oscillator behavior this
 * whole file exists to encode). Opt-in and additive: does not touch
 * `engine.ts`/`scheduleSong()`.
 */
export function scheduleBowedStringVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: BowedStringProfile,
  options: ScheduleBowedStringVoiceOptions = {}
): ScheduledBowedStringVoice {
  // Same past-time-clamping discipline as `schedulePianoVoice()`/
  // `schedulePluckedStringVoice()` -- see their comments for why deriving
  // every downstream time from the clamped start matters.
  const startTime = Math.max(event.start, audioContext.currentTime);
  const duration = Math.max(MIN_NOTE_DURATION_SECONDS, event.duration);
  const noteOffTime = startTime + duration;

  const attackSeconds = Math.min(
    bowSettlingSecondsForNote(event.note, Math.max(MIN_ATTACK_FLOOR_SECONDS, profile.bowSettlingSeconds)),
    duration * 0.6
  );
  // Fast release: the note stops shortly after note-off, NOT a long
  // natural decay tail -- the structural contrast with every plucked/
  // struck voice in this repo.
  const stopTime = noteOffTime + profile.releaseSeconds;

  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const velocityNorm = Math.max(0.08, Math.min(1, event.velocity / 110));
  const velocityGain = BOWED_STRING_VOICE_LEVEL * velocityNorm;
  const effectiveExponent = bowedEffectiveRolloffExponent(profile, velocityNorm);

  const destination = options.destination ?? audioContext.destination;

  const bodyResonanceFilter = audioContext.createBiquadFilter();
  bodyResonanceFilter.type = 'peaking';
  bodyResonanceFilter.frequency.setValueAtTime(profile.bodyResonance.frequencyHz, startTime);
  bodyResonanceFilter.Q.setValueAtTime(profile.bodyResonance.q, startTime);
  bodyResonanceFilter.gain.setValueAtTime(profile.bodyResonance.gainDb, startTime);
  bodyResonanceFilter.connect(destination);

  const noteGain = audioContext.createGain();
  noteGain.connect(bodyResonanceFilter);

  const rawPartialGains: number[] = [];
  for (let ratio = 1; ratio <= profile.partialCount; ratio += 1) {
    rawPartialGains.push(bowedHarmonicGain(ratio, effectiveExponent));
  }
  const partialGainSum = rawPartialGains.reduce((sum, gain) => sum + gain, 0) || 1;

  const oscillators: BowedStringOscillator[] = [];
  const instabilityUpRatio = Math.pow(2, PITCH_INSTABILITY_CENTS / 1200);
  const instabilityDownRatio = Math.pow(2, -PITCH_INSTABILITY_CENTS / 1200);

  for (let ratio = 1; ratio <= profile.partialCount; ratio += 1) {
    const partialGain = rawPartialGains[ratio - 1]! / partialGainSum;
    const targetFrequencyHz = fundamentalHz * ratio;

    const oscillator = audioContext.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(targetFrequencyHz, startTime);

    // Brief bow-settling instability: a couple of small pitch
    // perturbations that resolve to the TRUE pitch by the end of the
    // attack window, then nothing -- unlike the calliope's continuous
    // whole-note wobble, this instability is confined to the settling
    // transient only (module docs point 2).
    for (let step = 1; step <= PITCH_INSTABILITY_STEPS; step += 1) {
      const t = startTime + (attackSeconds * step) / (PITCH_INSTABILITY_STEPS + 1);
      const wobbleRatio = step % 2 === 1 ? instabilityUpRatio : instabilityDownRatio;
      oscillator.frequency.linearRampToValueAtTime(targetFrequencyHz * wobbleRatio, t);
    }
    oscillator.frequency.linearRampToValueAtTime(targetFrequencyHz, startTime + attackSeconds);

    const partialGainNode = audioContext.createGain();
    partialGainNode.gain.setValueAtTime(0.0001, startTime);
    partialGainNode.gain.linearRampToValueAtTime(partialGain, startTime + attackSeconds);
    // FLAT sustain: held at the same gain from the end of the attack all
    // the way to note-off -- no natural decay while the bow keeps
    // feeding energy in. This explicit re-assertion (rather than relying
    // on the ramp's own end value) is what a test can assert against
    // directly, same device `engine.ts`'s own flat-oscillator envelope
    // and `calliope-voice.ts` use for their own held sustains.
    partialGainNode.gain.setValueAtTime(partialGain, Math.max(startTime + attackSeconds, noteOffTime));
    partialGainNode.gain.exponentialRampToValueAtTime(0.0001, stopTime);

    oscillator.connect(partialGainNode);
    partialGainNode.connect(noteGain);

    oscillator.start(startTime);
    oscillator.stop(stopTime + 0.02);

    oscillators.push({ oscillator, gain: partialGainNode, partialRatio: ratio });
  }

  noteGain.gain.setValueAtTime(velocityGain, startTime);

  const bowScrape = createBowScrapeTransient(audioContext, bodyResonanceFilter, startTime, attackSeconds, velocityGain, profile);

  return { event, profile, startTime, noteOffTime, stopTime, attackSeconds, oscillators, noteGain, bodyResonanceFilter, bowScrape };
}

export type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
};
