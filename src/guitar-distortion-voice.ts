/**
 * Electric-guitar GM programs 26 (Jazz), 29 (Overdriven), 30 (Distortion),
 * and 31 (Guitar Harmonics) -- the four programs `guitar-bass-voices.ts`
 * explicitly left out of its Electric Guitar slice (see that file's
 * top-of-file docs for why). Kept in its own file rather than appended to
 * `guitar-bass-voices.ts` to avoid two subagents editing that file at
 * once; wired into the registry exclusively through
 * `instrument-family-voices.ts`.
 *
 * Jazz Guitar (26) is a thin parameter variant of the existing plucked-
 * string model (warmer/more-damped electric guitar -- see
 * `JAZZ_ELECTRIC_GUITAR_PROFILE` docs). Guitar Harmonics (31) reuses the
 * same plucked-string model with a pitch-shifted "virtual fundamental"
 * (see `scheduleGuitarHarmonicVoice()` docs). Overdriven/Distortion (29,
 * 30) are NOT a parameter variant: distortion is nonlinear waveshaping,
 * which reshapes the harmonic series itself rather than just re-weighting
 * the clean pluck-position law -- `scheduleDistortedGuitarVoice()` below
 * is a genuinely separate additive model that multiplies the clean pluck
 * law by a waveshaping-derived harmonic-growth law.
 *
 * See `docs/guitar-distortion-research.md` for the full citations.
 */
import type { NoteEvent, PlaybackAssignment } from './types.ts';
import type { AudioContextLike, AudioNodeLike, ScheduledVoice } from './engine.ts';
import type { InstrumentFamilyVoiceContext, InstrumentFamilyVoiceHandler } from './instrument-family-voices.ts';
import {
  harmonicDecaySeconds,
  pluckPositionPartialGain,
  schedulePluckedStringVoice,
  PLUCKED_STRING_VOICE_LEVEL,
  type PluckedStringProfile,
} from './plucked-string-voice.ts';
import { midiNoteToFrequencyHz } from './pitch.ts';

const ELECTRIC_GUITAR_JAZZ_PROGRAM = 26;
const OVERDRIVEN_GUITAR_PROGRAM = 29;
const DISTORTION_GUITAR_PROGRAM = 30;
const GUITAR_HARMONICS_PROGRAM = 31;

/**
 * Electric Guitar (jazz), GM program 26: sits between the existing clean
 * (27) and muted (28) electric-guitar profiles in `guitar-bass-voices.ts`
 * -- a warmer, more heavily-damped full-body tone typical of a humbucker
 * pickup with the tone pot rolled off and minimal/no overdrive (the
 * task's own framing). Same solid-body (`bodyResonance: null`) physics as
 * the other two electrics; the only axis this changes is brightness
 * (lower than clean, higher than muted) and decay (shorter than clean --
 * the tone-rolloff/humbucker combination damps upper harmonics faster,
 * but nowhere near as abruptly as a palm-muted note).
 */
export const JAZZ_ELECTRIC_GUITAR_PROFILE: PluckedStringProfile = {
  name: 'electric-guitar-jazz',
  partialCount: 8,
  pluckPositionFraction: 0.22,
  fundamentalDecaySeconds: 2.6,
  decayHarmonicExponent: 1.7,
  bodyResonance: null,
  brightnessMultiplier: 0.42,
  attackSeconds: 0.006,
  includePluckNoiseBurst: false,
};

function scheduleAsVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  assignment: PlaybackAssignment,
  context: InstrumentFamilyVoiceContext,
  profile: PluckedStringProfile
): ScheduledVoice {
  const voice = schedulePluckedStringVoice(audioContext, event, profile, { destination: context.destination });
  return { event, startTime: voice.startTime, stopTime: voice.stopTime, assignment, source: null };
}

/** GM program 26 (Electric Guitar, jazz): reuses the plucked-string model
 * directly with `JAZZ_ELECTRIC_GUITAR_PROFILE`, exactly the same pattern
 * `guitar-bass-voices.ts` uses for clean/muted. */
export const jazzElectricGuitarVoice: InstrumentFamilyVoiceHandler = {
  name: 'electric-guitar-jazz',
  programRange: [ELECTRIC_GUITAR_JAZZ_PROGRAM, ELECTRIC_GUITAR_JAZZ_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    return scheduleAsVoice(audioContext, shiftedEvent, assignment, context, JAZZ_ELECTRIC_GUITAR_PROFILE);
  },
};

// ---------------------------------------------------------------------
// Guitar Harmonics (GM 31): artificial/pinch harmonic
// ---------------------------------------------------------------------

/**
 * A natural/artificial ("pinch") harmonic is produced by touching the
 * string at a node (a fraction `1/nodeDivisor` of its length) while it's
 * plucked: every mode WITHOUT a node there (including the fundamental)
 * is damped out almost instantly, leaving only the harmonic family whose
 * nodes line up with the touch point ringing on -- a bell-like,
 * overtone-only timbre, structurally different from just plucking
 * normally (docs/guitar-distortion-research.md section 3, citing
 * Fletcher & Rossing's string-harmonics/node-damping description).
 * `nodeDivisor=4` (touching at the quarter point) is this prototype's
 * default -- the 4th mode (two octaves above the open-string pitch) is a
 * common, easily-reached "pinch harmonic" register in real playing, and
 * 24 semitones is an EXACT equal-tempered interval (unlike e.g. the
 * 1/3-node's 3rd-harmonic octave-plus-fifth, which equal temperament can
 * only approximate), so this prototype picks it to stay exact rather than
 * introduce a slightly-mistuned approximation.
 */
export interface GuitarHarmonicProfile {
  name: string;
  /** Which string-length fraction is touched; the harmonic produced is
   * `nodeDivisor` times the open string's fundamental. */
  nodeDivisor: number;
  partialCount: number;
  fundamentalDecaySeconds: number;
  decayHarmonicExponent: number;
  attackSeconds: number;
}

export const GUITAR_HARMONIC_PROFILE: GuitarHarmonicProfile = {
  name: 'guitar-harmonics',
  nodeDivisor: 4,
  partialCount: 5,
  fundamentalDecaySeconds: 1.6,
  decayHarmonicExponent: 1.9,
  attackSeconds: 0.002,
};

/** The plucked-string profile the harmonic's own partial series is
 * rendered through: plucking at the node point itself (`p=0.5` in the
 * RE-PITCHED series) nulls every even harmonic of the harmonic tone --
 * the extra "hollow"/chime quality real pinch harmonics have on top of
 * their already-thin, overtone-only spectrum -- and a short, soft noise
 * transient models the thumb/finger "pinch" contact (quieter and higher
 * than a normal pick attack, since it's mostly a light finger-nail/thumb
 * tap, not a full pick stroke). */
function guitarHarmonicPluckedProfile(profile: GuitarHarmonicProfile): PluckedStringProfile {
  return {
    name: profile.name,
    partialCount: profile.partialCount,
    pluckPositionFraction: 0.5,
    fundamentalDecaySeconds: profile.fundamentalDecaySeconds,
    decayHarmonicExponent: profile.decayHarmonicExponent,
    bodyResonance: null,
    brightnessMultiplier: 1.3,
    attackSeconds: profile.attackSeconds,
    includePluckNoiseBurst: true,
  };
}

/** Schedules a Guitar Harmonics note: pitch-shifts the note by
 * `12*log2(nodeDivisor)` semitones (exact for `nodeDivisor=4`, see
 * `GuitarHarmonicProfile` docs) and renders it through the existing
 * plucked-string model at that pitch, so the rest of this model's
 * machinery (pluck-position comb law, per-harmonic decay) is reused
 * unchanged for the RE-PITCHED "virtual string" the harmonic behaves as. */
export function scheduleGuitarHarmonicVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: GuitarHarmonicProfile = GUITAR_HARMONIC_PROFILE,
  options: { destination?: AudioNodeLike } = {}
): ScheduledVoice {
  const semitoneShift = 12 * Math.log2(profile.nodeDivisor);
  const harmonicEvent: NoteEvent = { ...event, note: event.note + semitoneShift };
  const voice = schedulePluckedStringVoice(audioContext, harmonicEvent, guitarHarmonicPluckedProfile(profile), {
    destination: options.destination,
  });
  return {
    event,
    startTime: voice.startTime,
    stopTime: voice.stopTime,
    assignment: { mode: 'silent' },
    source: null,
  };
}

export const guitarHarmonicsVoice: InstrumentFamilyVoiceHandler = {
  name: 'guitar-harmonics',
  programRange: [GUITAR_HARMONICS_PROGRAM, GUITAR_HARMONICS_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const voice = scheduleGuitarHarmonicVoice(audioContext, shiftedEvent, GUITAR_HARMONIC_PROFILE, { destination: context.destination });
    return { ...voice, event, assignment };
  },
};

// ---------------------------------------------------------------------
// Overdriven (29) / Distortion (30) Guitar: real waveshaping distortion
// ---------------------------------------------------------------------

export type ClippingCurve = 'soft' | 'hard';

/** Output level for the distortion voices, same un-measured-demo-piece
 * caveat as `PLUCKED_STRING_VOICE_LEVEL` (no rendered overdrive demo
 * piece exists to measure clipping headroom against). Distortion
 * circuits also compress dynamics heavily, so this sits a little below
 * the clean plucked-string level to leave headroom for the extra
 * harmonic energy `distortionHarmonicGain()` adds on top of the clean
 * pluck law. */
export const DISTORTED_GUITAR_VOICE_LEVEL = PLUCKED_STRING_VOICE_LEVEL * 0.85;

/**
 * Per-harmonic amplitude GROWTH a waveshaping distortion stage adds on
 * top of a clean excitation's own `1/n^2`-ish pluck-position falloff.
 * Grounded in two real, well-cited results (docs/guitar-distortion-
 * research.md section 2):
 *
 * 1. Soft clipping (diode/op-amp "overdrive" pedals, e.g. the classic
 *    Tube Screamer-style circuit) is a smooth, continuous nonlinearity --
 *    its harmonic spectrum is dominated by a few LOW-ORDER harmonics that
 *    still fall off fairly quickly with harmonic number [1][2]. Modeled
 *    as a rolloff exponent that only shrinks modestly toward 1 as `drive`
 *    increases.
 * 2. Hard clipping (a sharp-cornered, near-discontinuous transfer
 *    function -- fuzz-style circuits, or a soft-clip pushed into its
 *    asymptote) approaches a SQUARE wave as drive increases, whose
 *    Fourier series falls off as a slow `1/n` on ODD harmonics only
 *    [1][2] -- far more upper-harmonic energy than soft clipping at the
 *    same drive. Modeled with a shallower rolloff exponent at the same
 *    drive setting than the soft-clip case.
 *
 * Both curves also leak EVEN harmonics when the clipping is asymmetric
 * (a real guitar amp/pedal's clipping threshold is rarely perfectly
 * symmetric about zero) [1] -- modeled as a `drive`-scaled even-harmonic
 * floor, stronger for hard clipping (real fuzz circuits are typically
 * built from more strongly asymmetric clipping stages than a symmetric
 * op-amp soft-clip design) [2].
 */
export function distortionHarmonicGain(ratio: number, driveAmount: number, curve: ClippingCurve): number {
  const drive = Math.max(0, Math.min(1, driveAmount));
  const isOdd = ratio % 2 === 1;
  if (curve === 'soft') {
    const exponent = Math.max(1.1, 2.1 - 0.7 * drive);
    const oddGain = 1 / Math.pow(ratio, exponent);
    return isOdd ? oddGain : oddGain * 0.22 * drive;
  }
  const exponent = Math.max(0.75, 1.6 - 0.75 * drive);
  const oddGain = 1 / Math.pow(ratio, exponent);
  return isOdd ? oddGain : oddGain * 0.45 * drive;
}

export interface DistortedGuitarProfile {
  name: string;
  partialCount: number;
  pluckPositionFraction: number;
  /** 0 (barely overdriven) - 1 (maximally clipped). */
  driveAmount: number;
  clippingType: ClippingCurve;
  attackSeconds: number;
  /** Distortion pedals/amps compress the signal hard, so (unlike the
   * clean plucked-string model's immediate per-harmonic exponential
   * decay) the note holds close to full level for a while after the
   * attack before releasing -- see `docs/guitar-distortion-research.md`
   * section 2's compression discussion. */
  sustainHoldSeconds: number;
  releaseSeconds: number;
  brightnessMultiplier: number;
}

export const OVERDRIVEN_GUITAR_PROFILE: DistortedGuitarProfile = {
  name: 'overdriven-guitar',
  partialCount: 12,
  pluckPositionFraction: 0.16,
  driveAmount: 0.45,
  clippingType: 'soft',
  attackSeconds: 0.003,
  sustainHoldSeconds: 0.5,
  releaseSeconds: 0.5,
  brightnessMultiplier: 1.1,
};

export const DISTORTION_GUITAR_PROFILE: DistortedGuitarProfile = {
  name: 'distortion-guitar',
  partialCount: 14,
  pluckPositionFraction: 0.13,
  driveAmount: 0.85,
  clippingType: 'hard',
  attackSeconds: 0.002,
  sustainHoldSeconds: 0.8,
  releaseSeconds: 0.4,
  brightnessMultiplier: 1.35,
};

/** Short, fizzy "clipping edge" noise burst: the same structural role as
 * `plucked-string-voice.ts`'s pluck-noise burst, but with a cutoff that
 * climbs with `driveAmount` (the nonlinearity spreads pick-attack noise
 * energy upward too, not just the tonal partials). */
function createDistortionNoiseBurst(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  velocity: number,
  profile: DistortedGuitarProfile
): void {
  if (typeof audioContext.createBufferSource !== 'function' || typeof audioContext.createBuffer !== 'function') return;
  const velocityGain = Math.max(0.08, Math.min(1, velocity / 110));
  const durationSeconds = 0.012;
  const sampleRate = audioContext.sampleRate || 44100;
  const length = Math.max(1, Math.round(durationSeconds * sampleRate));
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;

  const noiseSource = audioContext.createBufferSource();
  noiseSource.buffer = buffer;
  const filter = audioContext.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.setValueAtTime(1500 + 3000 * profile.driveAmount, startTime);
  filter.Q.setValueAtTime(0.5, startTime);

  const gain = audioContext.createGain();
  const peak = DISTORTED_GUITAR_VOICE_LEVEL * 0.25 * velocityGain * profile.brightnessMultiplier;
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peak, startTime + durationSeconds * 0.25);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSeconds);

  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  noiseSource.start(startTime);
  noiseSource.stop(startTime + durationSeconds + 0.005);
}

/**
 * Schedules one overdriven/distortion guitar note: additive partials
 * whose gain is the CLEAN pluck-position law (`pluckPositionPartialGain`,
 * reused from `plucked-string-voice.ts`) multiplied by the waveshaping-
 * derived `distortionHarmonicGain()` growth factor -- the nonlinear
 * reshaping this module's top-of-file docs describe, layered on top of
 * (not replacing) the same physical pluck excitation every other guitar
 * voice in this package uses. Envelope is compression-flattened (see
 * `DistortedGuitarProfile.sustainHoldSeconds`) rather than the clean
 * model's immediate per-harmonic decay.
 */
export function scheduleDistortedGuitarVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: DistortedGuitarProfile,
  options: { destination?: AudioNodeLike } = {}
): ScheduledVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const noteOffTime = startTime + event.duration;
  const holdTime = Math.max(startTime + profile.attackSeconds, Math.min(noteOffTime, startTime + profile.sustainHoldSeconds));
  const stopTime = Math.max(noteOffTime, holdTime) + profile.releaseSeconds;

  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const velocityGain = DISTORTED_GUITAR_VOICE_LEVEL * Math.max(0.12, Math.min(1, event.velocity / 110));
  const destination = options.destination ?? audioContext.destination;

  const noteGain = audioContext.createGain();
  noteGain.connect(destination);
  noteGain.gain.setValueAtTime(velocityGain, startTime);

  const rawGains: number[] = [];
  for (let ratio = 1; ratio <= profile.partialCount; ratio += 1) {
    const cleanGain = pluckPositionPartialGain(ratio, profile.pluckPositionFraction);
    const distortedGrowth = distortionHarmonicGain(ratio, profile.driveAmount, profile.clippingType);
    // A small intermodulation floor: real nonlinear waveshaping partially
    // fills in the clean pluck law's comb-filter nulls (it generates new
    // frequency content from products of the INPUT partials, not just
    // rescaling each one individually), unlike a purely linear model --
    // docs/guitar-distortion-research.md section 2.
    const intermodFloor = distortedGrowth * 0.08 * profile.driveAmount;
    rawGains.push(Math.max(cleanGain * distortedGrowth, intermodFloor));
  }
  const gainSum = rawGains.reduce((sum, value) => sum + value, 0) || 1;

  for (let ratio = 1; ratio <= profile.partialCount; ratio += 1) {
    const partialGain = (rawGains[ratio - 1]! / gainSum) * profile.brightnessMultiplier;
    const decaySeconds = harmonicDecaySeconds(ratio, profile.releaseSeconds, 1.3);

    const oscillator = audioContext.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(fundamentalHz * ratio, startTime);

    const partialGainNode = audioContext.createGain();
    partialGainNode.gain.setValueAtTime(0.0001, startTime);
    partialGainNode.gain.linearRampToValueAtTime(partialGain, startTime + Math.max(0.001, profile.attackSeconds));
    // Compression-flattened hold, in contrast to the clean model's
    // immediate decay from the attack peak.
    partialGainNode.gain.setValueAtTime(partialGain, holdTime);
    const partialStop = holdTime + decaySeconds;
    partialGainNode.gain.exponentialRampToValueAtTime(0.0001, partialStop);

    oscillator.connect(partialGainNode);
    partialGainNode.connect(noteGain);
    oscillator.start(startTime);
    oscillator.stop(partialStop + 0.02);
  }

  createDistortionNoiseBurst(audioContext, destination, startTime, event.velocity, profile);

  return { event, startTime, stopTime, assignment: { mode: 'silent' }, source: null };
}

export const overdrivenGuitarVoice: InstrumentFamilyVoiceHandler = {
  name: 'overdriven-guitar',
  programRange: [OVERDRIVEN_GUITAR_PROGRAM, OVERDRIVEN_GUITAR_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const voice = scheduleDistortedGuitarVoice(audioContext, shiftedEvent, OVERDRIVEN_GUITAR_PROFILE, { destination: context.destination });
    return { ...voice, event, assignment };
  },
};

export const distortionGuitarVoice: InstrumentFamilyVoiceHandler = {
  name: 'distortion-guitar',
  programRange: [DISTORTION_GUITAR_PROGRAM, DISTORTION_GUITAR_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const voice = scheduleDistortedGuitarVoice(audioContext, shiftedEvent, DISTORTION_GUITAR_PROFILE, { destination: context.destination });
    return { ...voice, event, assignment };
  },
};

/** All four handlers this module adds, in program order -- convenient
 * for `instrument-family-voices.ts` to splice in at once. */
export const GUITAR_DISTORTION_VOICES: readonly InstrumentFamilyVoiceHandler[] = [
  jazzElectricGuitarVoice,
  overdrivenGuitarVoice,
  distortionGuitarVoice,
  guitarHarmonicsVoice,
];
