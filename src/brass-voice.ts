/**
 * Prototype, opt-in brass voice: a shared, parameterized physical model
 * for the GM Brass family's acoustic instruments (trumpet, trombone,
 * tuba, muted trumpet, French horn, brass section -- GM 56-61),
 * following the same structural pattern as `bowed-string-voice.ts` but
 * built on a genuinely different self-sustaining excitation: a player's
 * LIPS acting as a pressure-controlled valve (the lip-reed), not a bow.
 *
 * Like a bowed string, a blown brass note is SELF-SUSTAINING for as long
 * as the player keeps blowing/buzzing -- so this model shares the same
 * wind-instrument-like envelope shape as `bowed-string-voice.ts`: a flat
 * sustain with almost no natural decay while held, and a fast release
 * tied to note-off. What's genuinely different about brass physics,
 * encoded here:
 *
 * 1. The lip-reed valve: unlike a bowed string (the bow drives the
 *    string, which drives the body) or a woodwind's fixed cane reed or a
 *    flute's edge tone, a brass player's lips are a PRESSURE-CONTROLLED
 *    valve whose own vibration frequency is predominantly locked to and
 *    set by the instrument's bore resonances, not an independent
 *    mechanical resonator (docs/brass-research.md section 1, citing
 *    Fletcher & Rossing's brass chapter). This model doesn't simulate
 *    the bore's standing-wave physics directly (same additive-oscillator
 *    style as every other voice in this package), but encodes the
 *    lip-reed's OWN characteristic output behavior: a short, semi-noisy
 *    "buzz-locking" attack transient (`createLipBuzzTransient()`) as the
 *    lips settle onto the bore's resonance, analogous in role to the
 *    bowed-string model's bow-scrape settling transient but a
 *    structurally different noise source (breath/lip buzz, not bow-hair
 *    friction).
 * 2. Brightness that increases SHARPLY with dynamic level: brass's most
 *    famous, well-documented spectral behavior. At quiet dynamics a
 *    brass note's energy concentrates in the first few harmonics; as the
 *    player blows harder, upper harmonics grow disproportionately
 *    faster than the fundamental -- the signature "brassy"/"cuivre"
 *    timbre, caused by NONLINEAR wave propagation inside the bore at
 *    high internal sound-pressure levels (docs/brass-research.md section
 *    2, citing Hirschberg/Myers et al.'s "brassiness potential"
 *    literature). This is a genuinely different velocity-to-brightness
 *    relationship than every other voice in this package: much steeper
 *    than the bowed-string model's modest effect
 *    (`bowed-string-voice.ts`), and present at all (unlike the piano's
 *    velocity-driven brightness, which is a hammer-contact-time effect,
 *    a different physical cause). `brassEffectiveRolloffExponent()`
 *    encodes this as a per-instrument-tunable fraction of the baseline
 *    rolloff exponent shaved off as velocity rises.
 *
 * Grounding: see `docs/brass-research.md` for the cited acoustic claims
 * and each instrument's approximate bore-length/fundamental-range/
 * brightness-growth reasoning (`brass-family-voices.ts`). Every numeric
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

const MIN_ATTACK_FLOOR_SECONDS = 0.01;
const MIN_NOTE_DURATION_SECONDS = 0.05;

/** Output level of one full-velocity brass note -- same un-measured-
 * demo-piece caveat as `BOWED_STRING_VOICE_LEVEL`. */
export const BRASS_VOICE_LEVEL = 0.17;

/** One harmonic-mute comb-filter notch: the harmon/straight-mute cavity
 * reflects sound back into the bore at frequencies related to the
 * mute's own internal air-column length, carving comb-like notches and
 * peaks into the radiated spectrum (docs/brass-research.md section 4).
 * Modeled as a simple peaking/notch biquad, same structural device as
 * `plucked-string-voice.ts`'s body-resonance filter, applied in a SERIES
 * chain (not a single filter) since a real mute's comb has several
 * notches, not one. */
export interface MuteCombNotch {
  frequencyHz: number;
  q: number;
  gainDb: number;
}

/** One instrument's physical brass parameters. */
export interface BrassProfile {
  /** Label for debugging/tests, not shown to end users. */
  name: string;
  /** How many harmonic partials to synthesize above (and including) the
   * fundamental. */
  partialCount: number;
  /** Baseline (quiet-dynamic) per-harmonic amplitude rolloff exponent --
   * same role as `BowedStringProfile.harmonicRolloffExponent`. Larger =
   * darker/mellower baseline (fewer audible upper harmonics at low
   * volume), e.g. the French horn's long conical bore and hand-stopping
   * tradition (docs/brass-research.md section 3). */
  harmonicRolloffExponent: number;
  /** How much of `harmonicRolloffExponent` gets shaved off as velocity
   * rises to full (0-1 fraction) -- the brass-specific, STEEP velocity-
   * to-brightness effect (module docs point 2). Cylindrical-bore
   * instruments (trumpet, trombone) get a LARGE value here; predominantly
   * conical/expanding-bore instruments (tuba, French horn) get a much
   * SMALLER one, per the cited "brassiness potential" literature's
   * bore-geometry-dependent enrichment rate (docs/brass-research.md
   * section 2). */
  dynamicBrightnessGrowth: number;
  /** Seconds for the lip-reed to settle into stable buzzing locked to
   * the bore's resonance (register-scaled lower by
   * `lipBuzzSecondsForNote()`, the same register-dependent-transient
   * framing the bowed-string model's bow-settling time uses). Larger
   * instruments with a longer air column (tuba) take longer to settle
   * than a trumpet. */
  lipBuzzSeconds: number;
  /** Fast release tied to note-off -- the same self-sustaining-
   * oscillator envelope shape as `bowed-string-voice.ts`: once the
   * player stops blowing, the tone dies quickly, no natural decay tail
   * while held. */
  releaseSeconds: number;
  /** Bandpass-ish center for the lip-buzz/breath-noise attack
   * transient. */
  lipBuzzNoiseCutoffHz: number;
  /** Slight unison detune ratios (length 1 = no unison) -- used by the
   * Brass Section ensemble profile for thickness, same device
   * `calliope-voice.ts`'s `UNISON_DETUNE_RATIOS` uses for a single
   * instrument reading as a real pipe rather than a clean synth tone;
   * here it's reused for an ENSEMBLE of several brass players who are
   * never perfectly in tune/sync with each other. */
  unisonDetuneRatios: readonly number[];
  /** Harmonic-mute comb-filter notches (muted trumpet only), applied in
   * series after the note's own gain stage. `null` for every unmuted
   * instrument. */
  muteComb: readonly MuteCombNotch[] | null;
}

/**
 * Resolves the velocity(dynamic-level)-adjusted rolloff exponent: higher
 * velocity shaves a (per-instrument-tunable) fraction of the baseline
 * exponent off, clamped so it never goes unphysically flat. Deliberately
 * a MUCH larger effect than `bowed-string-voice.ts`'s
 * `bowedEffectiveRolloffExponent()` for cylindrical-bore instruments --
 * see `BrassProfile.dynamicBrightnessGrowth` docs and
 * docs/brass-research.md section 2.
 */
export function brassEffectiveRolloffExponent(profile: BrassProfile, velocityNorm: number): number {
  const reduction = profile.dynamicBrightnessGrowth * Math.max(0, Math.min(1, velocityNorm));
  return Math.max(0.3, profile.harmonicRolloffExponent * (1 - reduction));
}

/** Same power-law per-harmonic amplitude device as
 * `bowed-string-voice.ts`'s `bowedHarmonicGain()` -- shared structure,
 * different physical justification (lip-reed/bore nonlinearity here vs.
 * Helmholtz motion there). */
export function brassHarmonicGain(ratio: number, exponent: number): number {
  return 1 / Math.pow(ratio, exponent);
}

/**
 * Register-scaled lip-buzz settling time: lower notes on a larger
 * instrument (longer air column) take a little longer for the lip-reed
 * to lock onto the bore's resonance than high notes, mirroring
 * `bowed-string-voice.ts`'s `bowSettlingSecondsForNote()`.
 */
export function lipBuzzSecondsForNote(note: number, baseSeconds: number): number {
  const REFERENCE_NOTE = 48;
  const SPAN_NOTES = 48;
  const notesAboveReference = Math.max(0, note - REFERENCE_NOTE);
  const taper = Math.max(0, 1 - notesAboveReference / SPAN_NOTES);
  return baseSeconds * (1 + 0.5 * taper);
}

export interface BrassOscillator {
  oscillator: OscillatorNodeLike;
  gain: GainNodeLike;
  partialRatio: number;
}

/** The lip-buzz settling transient's own nodes, or null if the context
 * can't build buffer sources. Same structural role as
 * `bowed-string-voice.ts`'s `BowScrapeTransient`: spans the whole attack
 * window and fades as the tone locks in, rather than a short fixed
 * burst. */
export interface LipBuzzTransient {
  noiseSource: AudioBufferSourceNodeLike;
  filter: BiquadFilterNodeLike;
  gain: GainNodeLike;
  durationSeconds: number;
}

export interface ScheduledBrassVoice {
  event: NoteEvent;
  profile: BrassProfile;
  startTime: number;
  noteOffTime: number;
  stopTime: number;
  attackSeconds: number;
  oscillators: BrassOscillator[];
  noteGain: GainNodeLike;
  muteCombFilters: BiquadFilterNodeLike[];
  lipBuzz: LipBuzzTransient | null;
}

export interface ScheduleBrassVoiceOptions {
  destination?: AudioNodeLike;
}

const LIP_BUZZ_GAIN_SCALE = 0.22;

/**
 * Builds and schedules the lip-buzz settling transient for one note: a
 * noise burst, lowpass-filtered at `profile.lipBuzzNoiseCutoffHz`, fading
 * out across the whole settling window as the lip-reed locks onto the
 * bore's resonance -- see module docs point 1. Returns null if the
 * context can't build buffer sources.
 */
export function createLipBuzzTransient(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  durationSeconds: number,
  velocityGain: number,
  profile: BrassProfile
): LipBuzzTransient | null {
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
  filter.frequency.setValueAtTime(profile.lipBuzzNoiseCutoffHz, startTime);
  filter.Q.setValueAtTime(0.5, startTime);

  const gain = audioContext.createGain();
  const peakGain = BRASS_VOICE_LEVEL * LIP_BUZZ_GAIN_SCALE * velocityGain;
  gain.gain.setValueAtTime(peakGain, startTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSeconds);

  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);

  noiseSource.start(startTime);
  noiseSource.stop(startTime + durationSeconds + 0.01);

  return { noiseSource, filter, gain, durationSeconds };
}

/**
 * Schedules one brass note: an additive bank of harmonic partials whose
 * amplitude rolloff SHARPLY brightens with velocity (dynamic level --
 * module docs point 2), optional unison detune for an ensemble profile,
 * a register-scaled lip-buzz settling attack, a series chain of
 * harmonic-mute comb-filter notches when `profile.muteComb` is set, and
 * a FLAT sustain with a fast release tied to note-off (the same
 * self-sustaining-oscillator envelope shape as
 * `bowed-string-voice.ts`'s bowed model). Opt-in and additive: does not
 * touch `engine.ts`/`scheduleSong()`.
 */
export function scheduleBrassVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: BrassProfile,
  options: ScheduleBrassVoiceOptions = {}
): ScheduledBrassVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const duration = Math.max(MIN_NOTE_DURATION_SECONDS, event.duration);
  const noteOffTime = startTime + duration;

  const attackSeconds = Math.min(
    lipBuzzSecondsForNote(event.note, Math.max(MIN_ATTACK_FLOOR_SECONDS, profile.lipBuzzSeconds)),
    duration * 0.6
  );
  const stopTime = noteOffTime + profile.releaseSeconds;

  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const velocityNorm = Math.max(0.08, Math.min(1, event.velocity / 110));
  const velocityGain = BRASS_VOICE_LEVEL * velocityNorm;
  const effectiveExponent = brassEffectiveRolloffExponent(profile, velocityNorm);

  const destination = options.destination ?? audioContext.destination;

  // Harmonic-mute comb filter (muted trumpet only): a series chain of
  // notches between the note's own gain stage and `destination`.
  const muteCombFilters: BiquadFilterNodeLike[] = [];
  let chainOutput: AudioNodeLike = destination;
  if (profile.muteComb) {
    // Build the chain in reverse so the LAST filter connects to
    // `destination` and each earlier one feeds into the next -- mirrors
    // how a real mute's several resonant cavities are encountered by the
    // sound wave in series, one after another.
    for (let i = profile.muteComb.length - 1; i >= 0; i -= 1) {
      const notch = profile.muteComb[i]!;
      const filter = audioContext.createBiquadFilter();
      filter.type = 'peaking';
      filter.frequency.setValueAtTime(notch.frequencyHz, startTime);
      filter.Q.setValueAtTime(notch.q, startTime);
      filter.gain.setValueAtTime(notch.gainDb, startTime);
      filter.connect(chainOutput);
      chainOutput = filter;
      muteCombFilters.unshift(filter);
    }
  }

  const noteGain = audioContext.createGain();
  noteGain.connect(chainOutput);

  const rawPartialGains: number[] = [];
  for (let ratio = 1; ratio <= profile.partialCount; ratio += 1) {
    rawPartialGains.push(brassHarmonicGain(ratio, effectiveExponent));
  }
  const partialGainSum = rawPartialGains.reduce((sum, gain) => sum + gain, 0) || 1;

  const unisonRatios = profile.unisonDetuneRatios.length > 0 ? profile.unisonDetuneRatios : [1];
  const oscillators: BrassOscillator[] = [];

  for (let ratio = 1; ratio <= profile.partialCount; ratio += 1) {
    const partialGain = rawPartialGains[ratio - 1]! / partialGainSum / unisonRatios.length;
    const partialFrequencyHz = fundamentalHz * ratio;

    const partialGainNode = audioContext.createGain();
    partialGainNode.gain.setValueAtTime(0.0001, startTime);
    partialGainNode.gain.linearRampToValueAtTime(partialGain, startTime + attackSeconds);
    // FLAT sustain, same device as the bowed-string model: held at the
    // same gain from the end of the attack through note-off, then a
    // fast release -- no natural decay while the player keeps blowing.
    partialGainNode.gain.setValueAtTime(partialGain, Math.max(startTime + attackSeconds, noteOffTime));
    partialGainNode.gain.exponentialRampToValueAtTime(0.0001, stopTime);
    partialGainNode.connect(noteGain);

    for (const detuneRatio of unisonRatios) {
      const oscillator = audioContext.createOscillator();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(partialFrequencyHz * detuneRatio, startTime);
      oscillator.connect(partialGainNode);
      oscillator.start(startTime);
      oscillator.stop(stopTime + 0.02);
      oscillators.push({ oscillator, gain: partialGainNode, partialRatio: ratio });
    }
  }

  noteGain.gain.setValueAtTime(velocityGain, startTime);

  const lipBuzz = createLipBuzzTransient(audioContext, chainOutput, startTime, attackSeconds, velocityGain, profile);

  return { event, profile, startTime, noteOffTime, stopTime, attackSeconds, oscillators, noteGain, muteCombFilters, lipBuzz };
}

export type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
};
