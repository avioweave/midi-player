/**
 * GM programs 1 ("Bright Acoustic Piano") and 2 ("Electric Grand Piano"):
 * both are, mechanically, the SAME excitation type as `piano-acoustic-voice.ts`
 * -- a felt hammer striking a stretched, stiff string -- so both reuse the
 * same public-domain stiff-string physics (Fletcher, Blackham & Stratton,
 * "Quality of Piano Tones," JASA 34, 749 (1962); `f_n = n*f0*sqrt(1+B*n^2)`,
 * reimplemented independently here since `piano-acoustic-voice.ts` is
 * off-limits to import from). What differs is NOT the string physics, it's
 * what happens at/after the hammer and at/after the pickup:
 *
 * - **Bright Acoustic Piano**: a real acoustic grand/upright voiced with
 *   HARDER hammer felt than a standard concert grand. Harder felt -> a
 *   shorter hammer-string contact time at a given velocity (the same
 *   felt-stiffness mechanism Fletcher describes for velocity itself --
 *   "denser felt... reduces the length of time the hammer spends in
 *   contact with the string" -- N.H. Fletcher, "The nonlinear physics of
 *   musical instruments," Rep. Prog. Phys. 62 (1999) 723-764, sec. 11; see
 *   also docs/piano-acoustics-research.md reference [5]) -> a higher
 *   `fc ~= 1/contactSeconds` spectral cutoff on the excitation, and
 *   therefore more energy reaching the upper partials for the same key
 *   velocity. "Bright" voicing is thus modeled as the acoustic-grand
 *   hammer-transient math from `piano-acoustic-voice.ts` with shorter
 *   baseline contact times and a partial table weighted further toward
 *   the upper partials -- no new physics, just a harder-felt operating
 *   point of the identical stiff-string model.
 * - **Electric Grand Piano**: the GM slot's real-world reference is an
 *   instrument like the Yamaha CP-70/CP-80 -- a genuine struck-string
 *   grand-piano action (hammers, strings, standard mechanical damper
 *   pedal) but built into a shallow cabinet with NO acoustic soundboard,
 *   instead reading each string with an independent piezoelectric pickup
 *   element per note: "the compact scale and reduced body resonance gave
 *   notes a shorter decay than on a conventional acoustic grand... through
 *   the pickups, the attack remained clear" and the instrument ships
 *   "Bass, middle and treble controls... [and] a separate three-position
 *   brilliance switch" on the pickup signal path (vintagedigital.com.au,
 *   "Yamaha CP-80 Electric Grand Piano," see doc references). Modeled
 *   here as the same struck-string partial/hammer model with (a) a
 *   shorter natural decay (no soundboard to keep the strings' energy
 *   ringing), and (b) a fixed EQ coloration on the note's output bus: a
 *   presence-region boost and a tightened low end, matching the
 *   bass/mid/treble + brilliance controls these real instruments are
 *   built around and commonly run bright ("I always have the treble at
 *   10 and brilliance at max" -- gearspace.com CP-70/80 owner thread,
 *   also in the doc references).
 */
import type { AudioContextLike, AudioNodeLike, BiquadFilterNodeLike, GainNodeLike, OscillatorNodeLike, ScheduledVoice } from './engine.ts';
import { midiNoteToFrequencyHz } from './pitch.ts';
import type { NoteEvent } from './types.ts';
import type { InstrumentFamilyVoiceHandler } from './instrument-family-voices.ts';

const MIN_ATTACK_SECONDS = 0.005;
/** Same philosophy as `PIANO_VOICE_LEVEL`/`TINE_VOICE_LEVEL` -- tuned so a
 * single full-velocity note doesn't dominate a polyphonic mix, kept as its
 * own constant since this file doesn't import either sibling's. */
export const STRUCK_STRING_VOICE_LEVEL = 0.16;

/** Fletcher's stiff-string stretched-partial formula, reimplemented (the
 * formula itself is public-domain physics; see file header and
 * docs/piano-acoustics-research.md section 4.2 for the original
 * derivation/citation this mirrors). */
export function stretchedPartialFrequencyHz(fundamentalHz: number, partialRatio: number, inharmonicityCoefficient: number): number {
  return partialRatio * fundamentalHz * Math.sqrt(1 + inharmonicityCoefficient * partialRatio * partialRatio);
}

/** A single partial's ratio and relative gain at moderate velocity. */
export interface StruckStringPartial {
  ratio: number;
  gain: number;
}

export interface StruckStringVariantProfile {
  name: string;
  /** Seconds for the note to decay naturally once released. */
  naturalDecaySeconds: number;
  /** Fletcher inharmonicity coefficient `B`, interpolated by register the
   * same directional way `piano-acoustic-voice.ts` does (small in the
   * bass, larger in the treble) -- `inharmonicityAt(note)` below. */
  inharmonicityBass: number;
  inharmonicityTreble: number;
  partials: StruckStringPartial[];
  /** How much extra gain weight non-fundamental partials get per unit of
   * velocity brightness (0..1) -- larger for the bright/harder-felt
   * voicing, matching the "more upper-partial energy at a given velocity"
   * claim in the file header. */
  brightnessSensitivity: number;
  /** Hammer-string contact time (seconds) at soft/hard strike, same
   * `fc ~= 1/contactSeconds` derivation `piano-acoustic-voice.ts` uses
   * (Askenfelt & Jansson 1993) -- shorter across the board for the
   * harder-felt bright voicing. */
  hammerContactSecondsAtPp: number;
  hammerContactSecondsAtFf: number;
  /** Electric Grand only: a presence-boost + low-end-tightening EQ chain
   * modeling the pickup/preamp coloration described in the file header.
   * Undefined for Bright Acoustic, which has no pickup in the signal path. */
  pickupEq?: { presenceHz: number; presenceGainDb: number; presenceQ: number; lowTightenHz: number };
}

const BASS_TOP_NOTE = 47;
const MID_TOP_NOTE = 71;

/** Bright Acoustic Piano (GM program 1): standard acoustic stiff-string
 * physics, but harder felt -> shorter contact -> brighter partial balance
 * at a given velocity than a standard acoustic grand. */
export const BRIGHT_ACOUSTIC_PROFILE: StruckStringVariantProfile = {
  name: 'bright-acoustic-piano',
  naturalDecaySeconds: 2.4,
  inharmonicityBass: 0.0002,
  inharmonicityTreble: 0.0026,
  partials: [
    { ratio: 1, gain: 1 },
    { ratio: 2, gain: 0.75 },
    { ratio: 3, gain: 0.5 },
    { ratio: 4, gain: 0.3 },
  ],
  brightnessSensitivity: 0.85,
  // Harder felt: shorter contact at both ends of the velocity range than
  // the standard acoustic grand's mid-register values in
  // piano-acoustics-research.md (2.1ms/1.5ms) -- see file header.
  hammerContactSecondsAtPp: 0.0016,
  hammerContactSecondsAtFf: 0.0010,
};

/** Electric Grand Piano (GM program 2): same struck-string physics as a
 * standard grand, simplified to one generic register profile (the real
 * reference instruments are genuinely shorter-scaled than a concert
 * grand, so a single profile is a reasonable simplification rather than
 * a full 3-bucket table -- see "What this file simplifies" in the
 * accompanying research doc), plus the pickup/preamp EQ coloration. */
export const ELECTRIC_GRAND_PROFILE: StruckStringVariantProfile = {
  name: 'electric-grand-piano',
  // Shorter than a standard acoustic grand: no soundboard to sustain the
  // strings' energy (file header, CP-80 citation).
  naturalDecaySeconds: 1.8,
  inharmonicityBass: 0.00025,
  inharmonicityTreble: 0.0018,
  partials: [
    { ratio: 1, gain: 1 },
    { ratio: 2, gain: 0.6 },
    { ratio: 3, gain: 0.35 },
  ],
  brightnessSensitivity: 0.6,
  hammerContactSecondsAtPp: 0.0022,
  hammerContactSecondsAtFf: 0.0015,
  pickupEq: { presenceHz: 3200, presenceGainDb: 5, presenceQ: 0.9, lowTightenHz: 110 },
};

/** Interpolates `B` by MIDI note, same directional shape as
 * `getPianoRegisterProfile()`'s bass/mid/treble buckets but continuous
 * instead of stepped, to keep this file's single generic profile simple. */
export function inharmonicityAt(profile: StruckStringVariantProfile, note: number): number {
  const t = Math.max(0, Math.min(1, (note - 21) / (108 - 21)));
  return profile.inharmonicityBass + (profile.inharmonicityTreble - profile.inharmonicityBass) * t;
}

export function velocityToBrightness(velocity: number): number {
  return Math.max(0, Math.min(1, (velocity - 20) / 100));
}

export const HAMMER_CUTOFF_MIN_HZ = 150;
export const HAMMER_CUTOFF_MAX_HZ = 5000;

export interface HammerTransient {
  filter: BiquadFilterNodeLike;
  cutoffHz: number;
  durationSeconds: number;
}

function createHammerTransient(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  velocity: number,
  brightness: number,
  profile: StruckStringVariantProfile
): HammerTransient | null {
  if (typeof audioContext.createBufferSource !== 'function' || typeof audioContext.createBuffer !== 'function') return null;

  const contactSeconds =
    profile.hammerContactSecondsAtPp - (profile.hammerContactSecondsAtPp - profile.hammerContactSecondsAtFf) * brightness;
  const cutoffHz = Math.max(HAMMER_CUTOFF_MIN_HZ, Math.min(HAMMER_CUTOFF_MAX_HZ, 1 / contactSeconds));
  const durationSeconds = Math.max(0.004, Math.min(0.012, contactSeconds * 3));

  const sampleRate = audioContext.sampleRate || 44100;
  const length = Math.max(1, Math.round(durationSeconds * sampleRate));
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;

  const noiseSource = audioContext.createBufferSource();
  noiseSource.buffer = buffer;

  const filter = audioContext.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(cutoffHz, startTime);
  filter.Q.setValueAtTime(0.7, startTime);

  const gain = audioContext.createGain();
  const velocityGain = Math.max(0.08, Math.min(1, velocity / 110));
  const peakGain = STRUCK_STRING_VOICE_LEVEL * 0.5 * (0.06 + 0.16 * velocityGain);
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + durationSeconds * 0.25);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSeconds);

  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);

  noiseSource.start(startTime);
  noiseSource.stop(startTime + durationSeconds + 0.01);

  return { filter, cutoffHz, durationSeconds };
}

export interface StruckStringVoiceOscillator {
  oscillator: OscillatorNodeLike;
  gain: GainNodeLike;
  partialRatio: number;
}

export interface ScheduledStruckStringVoice {
  event: NoteEvent;
  profile: StruckStringVariantProfile;
  startTime: number;
  noteOffTime: number;
  stopTime: number;
  oscillators: StruckStringVoiceOscillator[];
  noteGain: GainNodeLike;
  presenceFilter: BiquadFilterNodeLike | null;
  lowTightenFilter: BiquadFilterNodeLike | null;
  hammerTransient: HammerTransient | null;
}

export interface ScheduleStruckStringVoiceOptions {
  destination?: AudioNodeLike;
}

/**
 * Schedules one struck-string note for either variant: stretched
 * (inharmonic) partials via the same Fletcher stiff-string formula as the
 * acoustic grand, a lowpass hammer-noise transient sized from hammer-
 * string contact time, and -- only for the Electric Grand profile -- a
 * presence-boost/low-tighten EQ chain modeling pickup/preamp coloration.
 * No sustain-pedal handling (out of scope for this task's 4 programs;
 * both real reference instruments DO have a mechanical damper pedal, but
 * wiring CC64 through here would duplicate `piano-acoustic-voice.ts`'s
 * pedal logic rather than model anything new about these two programs).
 */
export function scheduleStruckStringVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: StruckStringVariantProfile,
  options: ScheduleStruckStringVoiceOptions = {}
): ScheduledStruckStringVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const noteOffTime = startTime + event.duration;
  const stopTime = noteOffTime + profile.naturalDecaySeconds;

  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const inharmonicityCoefficient = inharmonicityAt(profile, event.note);
  const brightness = velocityToBrightness(event.velocity);
  const velocityGain = STRUCK_STRING_VOICE_LEVEL * Math.max(0.08, Math.min(1, event.velocity / 110));

  const destination = options.destination ?? audioContext.destination;

  let presenceFilter: BiquadFilterNodeLike | null = null;
  let lowTightenFilter: BiquadFilterNodeLike | null = null;
  let busOutput: AudioNodeLike = destination;
  if (profile.pickupEq) {
    presenceFilter = audioContext.createBiquadFilter();
    presenceFilter.type = 'peaking';
    presenceFilter.frequency.setValueAtTime(profile.pickupEq.presenceHz, startTime);
    presenceFilter.Q.setValueAtTime(profile.pickupEq.presenceQ, startTime);
    presenceFilter.gain.setValueAtTime(profile.pickupEq.presenceGainDb, startTime);

    lowTightenFilter = audioContext.createBiquadFilter();
    lowTightenFilter.type = 'highpass';
    lowTightenFilter.frequency.setValueAtTime(profile.pickupEq.lowTightenHz, startTime);
    lowTightenFilter.Q.setValueAtTime(0.7, startTime);

    lowTightenFilter.connect(presenceFilter);
    presenceFilter.connect(destination);
    busOutput = lowTightenFilter;
  }

  const noteGain = audioContext.createGain();
  noteGain.connect(busOutput);

  const gainSum = profile.partials.reduce((sum, partial) => sum + partial.gain, 0);
  const oscillators: StruckStringVoiceOscillator[] = [];
  for (const partial of profile.partials) {
    const isFundamental = partial.ratio === 1;
    const brightnessWeight = isFundamental ? 1 : 1 - profile.brightnessSensitivity + profile.brightnessSensitivity * brightness;
    const partialGain = (partial.gain * brightnessWeight) / gainSum;
    const frequencyHz = stretchedPartialFrequencyHz(fundamentalHz, partial.ratio, inharmonicityCoefficient);

    const oscillator = audioContext.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequencyHz, startTime);

    const partialGainNode = audioContext.createGain();
    partialGainNode.gain.setValueAtTime(partialGain, startTime);
    oscillator.connect(partialGainNode);
    partialGainNode.connect(noteGain);

    oscillator.start(startTime);
    oscillator.stop(stopTime + 0.02);

    oscillators.push({ oscillator, gain: partialGainNode, partialRatio: partial.ratio });
  }

  noteGain.gain.setValueAtTime(0.0001, startTime);
  noteGain.gain.linearRampToValueAtTime(velocityGain, startTime + MIN_ATTACK_SECONDS);
  noteGain.gain.setValueAtTime(velocityGain, Math.max(startTime + MIN_ATTACK_SECONDS, noteOffTime));
  noteGain.gain.exponentialRampToValueAtTime(0.0001, stopTime);

  const hammerTransient = createHammerTransient(audioContext, busOutput, startTime, event.velocity, brightness, profile);

  return { event, profile, startTime, noteOffTime, stopTime, oscillators, noteGain, presenceFilter, lowTightenFilter, hammerTransient };
}

function handlerFor(
  name: string,
  programRange: readonly [number, number],
  profile: StruckStringVariantProfile
): InstrumentFamilyVoiceHandler {
  return {
    name,
    programRange,
    schedule(audioContext, event, shiftedEvent, assignment, context): ScheduledVoice {
      const voice = scheduleStruckStringVoice(audioContext, shiftedEvent, profile, { destination: context.destination });
      return {
        event,
        startTime: voice.startTime,
        stopTime: voice.stopTime,
        assignment,
        source: null,
        gainNode: voice.noteGain,
      };
    },
  };
}

/** GM program 1 ("Bright Acoustic Piano") handler. */
export const brightAcousticPianoVoice: InstrumentFamilyVoiceHandler = handlerFor('bright-acoustic-piano', [1, 1], BRIGHT_ACOUSTIC_PROFILE);

/** GM program 2 ("Electric Grand Piano") handler. */
export const electricGrandPianoVoice: InstrumentFamilyVoiceHandler = handlerFor('electric-grand-piano', [2, 2], ELECTRIC_GRAND_PROFILE);
