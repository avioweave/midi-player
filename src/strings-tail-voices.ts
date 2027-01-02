/**
 * Strings-family tail GM programs 44 (Tremolo Strings), 46 (Orchestral
 * Harp), and 47 (Timpani) -- the three programs `bowed-string-family-
 * voices.ts` explicitly left out (see that file's top-of-file docs).
 * Kept in its own file rather than appended to that one to avoid two
 * subagents editing the same file at once; wired into the registry
 * exclusively through `instrument-family-voices.ts`.
 *
 * Tremolo Strings is a BOWING TECHNIQUE (rapid alternating bow strokes)
 * layered on top of the existing bowed-string model via amplitude
 * modulation -- not a new excitation. Orchestral Harp reuses the
 * plucked-string model with harp-appropriate parameters. Timpani is a
 * genuinely different physical system: a STRUCK MEMBRANE over a
 * resonating air cavity, whose vibrational modes are NOT a harmonic
 * series -- modeled with its own small inharmonic-mode additive voice.
 *
 * See `docs/strings-tail-research.md` for citations.
 */
import type { NoteEvent, PlaybackAssignment } from './types.ts';
import type { AudioContextLike, AudioNodeLike, GainNodeLike, ScheduledVoice } from './engine.ts';
import type { InstrumentFamilyVoiceContext, InstrumentFamilyVoiceHandler } from './instrument-family-voices.ts';
import { scheduleBowedStringVoice, type BowedStringProfile } from './bowed-string-voice.ts';
import { VIOLIN_PROFILE, VIOLA_PROFILE } from './bowed-string-family-voices.ts';
import { schedulePluckedStringVoice, type PluckedStringProfile } from './plucked-string-voice.ts';
import { midiNoteToFrequencyHz } from './pitch.ts';

const TREMOLO_STRINGS_PROGRAM = 44;
const ORCHESTRAL_HARP_PROGRAM = 46;
const TIMPANI_PROGRAM = 47;

// ---------------------------------------------------------------------
// Tremolo Strings, GM 44: amplitude-modulated bowed-string technique
// ---------------------------------------------------------------------

/**
 * Tremolo bowing rapidly alternates up-bow and down-bow strokes on a
 * held note, producing a characteristic fast amplitude "shiver" rather
 * than the single, flat-sustain stroke `bowed-string-voice.ts` models by
 * default -- a well-documented orchestral string technique (`docs/
 * strings-tail-research.md` section 1, citing standard orchestration
 * references for typical tremolo stroke rates of roughly 8-14 strokes
 * per second). Modeled here as periodic amplitude modulation layered on
 * top of the UNCHANGED bowed-string voice: `scheduleBowedStringVoice()`
 * itself is not modified; this file wraps its output through its own
 * gain node and schedules a train of short linear ramps at the tremolo
 * rate across the note's sustain, each dipping to a shallow (not full)
 * minimum -- real tremolo bowing keeps the string excited throughout
 * (the bow never fully leaves the string), it's a rate/pressure
 * variation, not a series of fully separate attacks.
 */
export interface TremoloStringsProfile {
  bowedProfile: BowedStringProfile;
  /** Bow-stroke alternations per second. */
  tremoloRateHz: number;
  /** Fraction (0-1) of peak gain the modulation dips to at each stroke
   * boundary -- 0 would be a full re-attack per stroke (too choppy for
   * a held tremolo), 1 would be no modulation at all. */
  modulationDepth: number;
}

export const TREMOLO_STRINGS_PROFILE: TremoloStringsProfile = {
  bowedProfile: VIOLIN_PROFILE,
  tremoloRateHz: 11,
  modulationDepth: 0.4,
};

/** Schedules a Tremolo Strings note: the UNCHANGED bowed-string voice,
 * routed through a wrapping gain node this function itself periodically
 * modulates at `tremoloRateHz` across the note's held sustain. */
export function scheduleTremoloStringsVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: TremoloStringsProfile = TREMOLO_STRINGS_PROFILE,
  options: { destination?: AudioNodeLike } = {}
): ScheduledVoice {
  const destination = options.destination ?? audioContext.destination;
  const tremoloGain: GainNodeLike = audioContext.createGain();
  tremoloGain.connect(destination);

  const bowedVoice = scheduleBowedStringVoice(audioContext, event, profile.bowedProfile, { destination: tremoloGain });
  const strokeSeconds = 1 / Math.max(1, profile.tremoloRateHz);
  const minGain = Math.max(0.05, profile.modulationDepth);

  tremoloGain.gain.setValueAtTime(1, bowedVoice.startTime);
  let t = bowedVoice.startTime;
  let peak = true;
  while (t < bowedVoice.noteOffTime) {
    t += strokeSeconds / 2;
    tremoloGain.gain.linearRampToValueAtTime(peak ? minGain : 1, Math.min(t, bowedVoice.noteOffTime));
    peak = !peak;
  }
  tremoloGain.gain.linearRampToValueAtTime(1, bowedVoice.stopTime);

  return { event, startTime: bowedVoice.startTime, stopTime: bowedVoice.stopTime, assignment: { mode: 'silent' }, source: null };
}

export const tremoloStringsVoice: InstrumentFamilyVoiceHandler = {
  name: 'tremolo-strings',
  programRange: [TREMOLO_STRINGS_PROGRAM, TREMOLO_STRINGS_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const voice = scheduleTremoloStringsVoice(audioContext, shiftedEvent, TREMOLO_STRINGS_PROFILE, { destination: context.destination });
    return { ...voice, event, assignment };
  },
};

// ---------------------------------------------------------------------
// Orchestral Harp, GM 46: plucked string, long decay, no fret/pickup
// ---------------------------------------------------------------------

/**
 * Orchestral Harp, GM program 46: the same plucked-string physics as
 * the guitar/bass family, but with the parameters a harp's construction
 * and playing technique actually call for (`docs/strings-tail-research.
 * md` section 2, citing Fletcher & Rossing's dedicated harp chapter):
 * an exceptionally long natural decay (harp strings have very little
 * damping once plucked -- no frets, no fingers left resting on the
 * string, and a resonant soundbox that sustains rather than immediately
 * draining energy), a mid-string pluck position (harpists normally pluck
 * with the fleshy pad of the finger roughly a third of the way along an
 * open string, giving the harp's characteristically warm, harmonically
 * FULL tone rather than a guitar's near-bridge brightness), and a gentle
 * (not sharply peaked) body resonance standing in for the harp's large,
 * comparatively lightly-built soundbox.
 */
export const ORCHESTRAL_HARP_PROFILE: PluckedStringProfile = {
  name: 'orchestral-harp',
  partialCount: 9,
  pluckPositionFraction: 0.34,
  fundamentalDecaySeconds: 5.5,
  decayHarmonicExponent: 1.0,
  bodyResonance: { frequencyHz: 130, q: 0.9, gainDb: 3 },
  brightnessMultiplier: 0.8,
  attackSeconds: 0.004,
  includePluckNoiseBurst: true,
};

export const orchestralHarpVoice: InstrumentFamilyVoiceHandler = {
  name: 'orchestral-harp',
  programRange: [ORCHESTRAL_HARP_PROGRAM, ORCHESTRAL_HARP_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const voice = schedulePluckedStringVoice(audioContext, shiftedEvent, ORCHESTRAL_HARP_PROFILE, { destination: context.destination });
    return { event, startTime: voice.startTime, stopTime: voice.stopTime, assignment, source: null };
  },
};

// ---------------------------------------------------------------------
// Timpani, GM 47: struck membrane over a resonating kettle (inharmonic)
// ---------------------------------------------------------------------

/**
 * A timpani's skin is a two-dimensional circular MEMBRANE, not a
 * one-dimensional string, and its kettle shell acoustically couples
 * (air-loads) the membrane's vibration -- the combination produces a
 * set of vibrational modes that are famously close to, but NOT exactly,
 * a harmonic series [1][2]. This is the single most important physical
 * difference this file encodes versus every string-based voice in this
 * package: `TIMPANI_MODE_RATIOS` below are NOT `1, 2, 3, 4, ...`
 * (harmonic) -- they are the classic near-harmonic-but-inharmonic mode
 * family long documented for an air-loaded kettledrum membrane [1][2],
 * which is exactly why a real timpani's pitch perception is subtle (it
 * locks onto the spacing PATTERN of these modes, not a single clean
 * fundamental the way a string does).
 */
export const TIMPANI_MODE_RATIOS: readonly number[] = [1, 1.5, 1.72, 2, 2.4, 2.6];

/** Each mode's own decay time relative to the principal (`1.5`) mode's
 * -- lower-order circular-membrane modes generally ring longer than
 * higher ones (the same higher-modes-damp-faster direction every other
 * voice in this package encodes, here applied to membrane modes instead
 * of string harmonics) [1]. */
function timpaniModeDecaySeconds(modeRatio: number, baseDecaySeconds: number): number {
  return baseDecaySeconds / Math.pow(modeRatio, 0.7);
}

/** Each mode's relative amplitude: the low/near-fundamental-pitch modes
 * (1, 1.5, 1.72, 2) carry most of a real timpani strike's energy; the
 * higher modes (2.4, 2.6) are present but quieter [1][2]. */
function timpaniModeGain(modeRatio: number): number {
  return 1 / Math.pow(modeRatio, 1.6);
}

export interface TimpaniProfile {
  name: string;
  /** The membrane's perceived pitch, expressed the same way every other
   * voice in this package derives its fundamental: from the note's MIDI
   * pitch. All `TIMPANI_MODE_RATIOS` are multiplied by this. */
  fundamentalDecaySeconds: number;
  strikeNoiseCutoffHz: number;
  strikeNoiseDurationSeconds: number;
  attackSeconds: number;
  level: number;
}

export const TIMPANI_PROFILE: TimpaniProfile = {
  name: 'timpani',
  fundamentalDecaySeconds: 1.8,
  strikeNoiseCutoffHz: 900,
  strikeNoiseDurationSeconds: 0.02,
  attackSeconds: 0.002,
  level: 0.22,
};

/** Mallet-strike transient: a felt mallet head hitting a large membrane
 * produces a much LOWER-centered broadband thump than a piano's
 * felt-hammer-on-wire-string transient or a guitar pick's contact noise
 * (a bigger, softer contact area moving a much larger membrane mass) --
 * `docs/strings-tail-research.md` section 3. Structurally the same
 * device as `piano-acoustic-voice.ts`'s hammer transient and
 * `plucked-string-voice.ts`'s pluck-noise burst, with its own lower
 * cutoff range and a longer duration (the membrane's own initial
 * broadband "thwack" before the tuned modes take over is longer than a
 * string's near-instant pluck-noise decay).
 */
function createTimpaniStrikeTransient(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  velocity: number,
  profile: TimpaniProfile
): void {
  if (typeof audioContext.createBufferSource !== 'function' || typeof audioContext.createBuffer !== 'function') return;
  const velocityGain = Math.max(0.15, Math.min(1, velocity / 110));
  const sampleRate = audioContext.sampleRate || 44100;
  const length = Math.max(1, Math.round(profile.strikeNoiseDurationSeconds * sampleRate));
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;

  const noiseSource = audioContext.createBufferSource();
  noiseSource.buffer = buffer;
  const filter = audioContext.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(profile.strikeNoiseCutoffHz, startTime);
  filter.Q.setValueAtTime(0.7, startTime);

  const gain = audioContext.createGain();
  const peak = profile.level * 0.6 * velocityGain;
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peak, startTime + profile.strikeNoiseDurationSeconds * 0.2);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + profile.strikeNoiseDurationSeconds);

  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  noiseSource.start(startTime);
  noiseSource.stop(startTime + profile.strikeNoiseDurationSeconds + 0.005);
}

/**
 * Schedules one timpani strike: additive oscillators at
 * `TIMPANI_MODE_RATIOS * fundamentalHz` (the inharmonic membrane-mode
 * series, NOT a harmonic series), each with its own mode-dependent gain
 * and decay, plus the mallet-strike broadband transient. A struck
 * membrane is a DECAYING system once hit (no self-sustaining excitation
 * the way a bow/lip-reed is), so -- like the plucked-string model, and
 * unlike the bowed/brass models -- this uses a fast attack into an
 * exponential per-mode decay rather than a flat sustain.
 */
export function scheduleTimpaniVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: TimpaniProfile = TIMPANI_PROFILE,
  options: { destination?: AudioNodeLike } = {}
): ScheduledVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const noteOffTime = startTime + event.duration;
  const longestDecay = timpaniModeDecaySeconds(TIMPANI_MODE_RATIOS[0]!, profile.fundamentalDecaySeconds);
  const stopTime = noteOffTime + longestDecay;

  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const velocityGain = profile.level * Math.max(0.12, Math.min(1, event.velocity / 110));
  const destination = options.destination ?? audioContext.destination;

  const noteGain = audioContext.createGain();
  noteGain.gain.setValueAtTime(velocityGain, startTime);
  noteGain.connect(destination);

  const rawGains = TIMPANI_MODE_RATIOS.map((ratio) => timpaniModeGain(ratio));
  const gainSum = rawGains.reduce((sum, value) => sum + value, 0) || 1;

  TIMPANI_MODE_RATIOS.forEach((ratio, index) => {
    const modeGain = rawGains[index]! / gainSum;
    const decaySeconds = timpaniModeDecaySeconds(ratio, profile.fundamentalDecaySeconds);
    const modeStop = noteOffTime + decaySeconds;

    const oscillator = audioContext.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(fundamentalHz * ratio, startTime);

    const modeGainNode = audioContext.createGain();
    modeGainNode.gain.setValueAtTime(0.0001, startTime);
    modeGainNode.gain.linearRampToValueAtTime(modeGain, startTime + Math.max(0.001, profile.attackSeconds));
    modeGainNode.gain.setValueAtTime(modeGain, noteOffTime);
    modeGainNode.gain.exponentialRampToValueAtTime(0.0001, modeStop);

    oscillator.connect(modeGainNode);
    modeGainNode.connect(noteGain);
    oscillator.start(startTime);
    oscillator.stop(modeStop + 0.02);
  });

  createTimpaniStrikeTransient(audioContext, destination, startTime, event.velocity, profile);

  return { event, startTime, stopTime, assignment: { mode: 'silent' }, source: null };
}

export const timpaniVoice: InstrumentFamilyVoiceHandler = {
  name: 'timpani',
  programRange: [TIMPANI_PROGRAM, TIMPANI_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const voice = scheduleTimpaniVoice(audioContext, shiftedEvent, TIMPANI_PROFILE, { destination: context.destination });
    return { ...voice, event, assignment };
  },
};

/** All three handlers this module adds, in program order. */
export const STRINGS_TAIL_VOICES: readonly InstrumentFamilyVoiceHandler[] = [tremoloStringsVoice, orchestralHarpVoice, timpaniVoice];

// Re-exported so `ensemble-family-voices.ts` (Orchestra Hit, GM 55) can
// layer a real timpani strike into its sforzando burst without this
// module needing to know about the ensemble family at all.
export { VIOLIN_PROFILE, VIOLA_PROFILE };
