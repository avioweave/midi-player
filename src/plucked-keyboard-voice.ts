/**
 * GM program 7, "Clavinet" (the Hohner Clavinet D6 is the de facto GM
 * reference instrument for this slot): a PLUCKED, not struck, metal
 * string -- a rubber-tipped hammer flicks the string and then, crucially,
 * STOPS it dead against a mechanical mute bar the instant the key is
 * released, instead of a piano's felt damper letting the string ring down
 * naturally over seconds. See docs/electric-piano-clavinet-research.md
 * for the full citation list; summary:
 *
 * - **Excitation**: "each key operating an individual string through a
 *   mechanical action... the force with which a key was struck directly
 *   [affected] harmonic content and response to articulation"
 *   (vintagedigital.com.au, "Hohner Clavinet D6 Electromechanical
 *   Keyboard"). The hammer tip is rubber, not felt -- harder and smaller
 *   than even a "bright" piano hammer, so the excitation pulse is shorter
 *   and its `fc ~= 1/contactSeconds` cutoff (same Askenfelt & Jansson
 *   1993 derivation `piano-acoustic-voice.ts` and
 *   `struck-string-piano-voice.ts` use) sits higher -- a sharper, more
 *   percussive "pluck" click than either piano voice in this package.
 * - **Release**: "a mechanical mute control... moving the slider... brought
 *   a damping mechanism into contact with the strings, reducing their
 *   sustain" and the same source places the mute in the signal path
 *   "across all pickup and filter combinations" (same vintagedigital.com.au
 *   source) -- i.e. on a real Clavinet D6 the string's ring is cut off by
 *   direct mechanical contact on key release, not an exponential decay.
 *   Modeled here as a FAST fixed release (tens of milliseconds), the one
 *   clear physical contrast with every other voice in this codebase,
 *   which all have a multi-second natural-decay tail.
 * - **Pickup comb filtering**: "the pickup position... applies a comb
 *   pattern," with the D6's measured spectrum showing "a comb-like
 *   pattern given by the pickup position at approximately 544 Hz and
 *   multiple frequencies" (Gabrielli, Bonada & ... "A digital
 *   waveguide-based approach for Clavinet modeling and synthesis,"
 *   EURASIP J. Audio Speech Music Process. 2013:103) -- physically, a
 *   pickup positioned partway along the string attenuates whichever
 *   harmonics have a node near that position (a guitar-pickup-placement
 *   effect, same principle the D6's actual two-pickup system exploits:
 *   "One pickup was located towards the hammer mechanism... the other
 *   positioned closer to the bridge... the pickup closer to the hammer
 *   mechanism provided a fuller sound... [the bridge] pickup produced a
 *   brighter and more sharply defined response," vintagedigital.com.au).
 *   A TRUE comb filter needs a delay line (a notch at every multiple of
 *   `1 / (2 * pickupPositionSeconds)`), which this package's
 *   `AudioContextLike` doesn't expose (no `createDelay()` -- only
 *   gain/oscillator/bufferSource/biquad nodes, see `engine.ts`). This is
 *   the one place in this file that's an explicit SIMPLIFYING ASSUMPTION
 *   rather than a direct model of the measurement: instead of a real comb
 *   filter, each partial near a documented cancellation/reinforcement
 *   region gets a fixed per-partial gain multiplier (`pickupCombGain`
 *   below) approximating the shape of the measured comb pattern, and a
 *   single `peaking` biquad notch approximates the first strong null.
 */
import type { AudioContextLike, AudioNodeLike, BiquadFilterNodeLike, GainNodeLike, OscillatorNodeLike, ScheduledVoice } from './engine.ts';
import { midiNoteToFrequencyHz } from './pitch.ts';
import type { NoteEvent } from './types.ts';
import type { InstrumentFamilyVoiceHandler } from './instrument-family-voices.ts';

const MIN_ATTACK_SECONDS = 0.003;
export const CLAVINET_VOICE_LEVEL = 0.17;

/** Clavinet strings are plain steel over a short scale and run much
 * closer to harmonic than a piano's wound/stiff strings -- the D6
 * literature's own spectral analysis treats the partials as
 * near-integer-multiple and attributes the instrument's characteristic
 * "comb" shaping to the PICKUP position, not string inharmonicity (see
 * file header, Gabrielli et al. 2013). A small residual inharmonicity
 * constant is still applied (same Fletcher stiff-string shape reused
 * elsewhere in this package) since a real steel string is never
 * perfectly harmonic, but it's an order of magnitude smaller than either
 * piano voice's. */
const INHARMONICITY_COEFFICIENT = 0.00008;

export function stretchedPartialFrequencyHz(fundamentalHz: number, partialRatio: number, inharmonicityCoefficient: number): number {
  return partialRatio * fundamentalHz * Math.sqrt(1 + inharmonicityCoefficient * partialRatio * partialRatio);
}

/** One harmonic partial's ratio, baseline gain, and the pickup-comb-model
 * multiplier approximating whether this partial falls near a measured
 * pickup-position node (attenuated) or antinode (reinforced) -- see file
 * header's "SIMPLIFYING ASSUMPTION" paragraph for why this is a fixed
 * per-partial table instead of a true comb filter. */
export interface ClavinetPartial {
  ratio: number;
  gain: number;
  pickupCombGain: number;
}

/**
 * Representative comb-shaped partial table: strong fundamental, a
 * reinforced 2nd partial (the hammer-mechanism-side pickup reads "a
 * fuller sound" -- more low-harmonic content), a partially-cancelled 4th
 * partial (a node of the pickup position lands near here, per the
 * general guitar/Clavinet pickup-placement comb principle cited above),
 * and a reinforced, brighter higher partial (6th) giving the bridge-side
 * "brighter and more sharply defined" character. This is a simplified,
 * representative shape -- not a measured transcription of the 544Hz comb
 * figure from Gabrielli et al. 2013, which is note/pickup-setting
 * specific. */
export const CLAVINET_PARTIALS: readonly ClavinetPartial[] = [
  { ratio: 1, gain: 1, pickupCombGain: 1 },
  { ratio: 2, gain: 0.65, pickupCombGain: 1.15 },
  { ratio: 3, gain: 0.4, pickupCombGain: 0.9 },
  { ratio: 4, gain: 0.3, pickupCombGain: 0.35 },
  { ratio: 6, gain: 0.22, pickupCombGain: 0.8 },
];

/** Biquad notch approximating the pickup position's first strong comb
 * null -- a representative mid/upper-mid frequency, not derived per-note
 * from an actual string length (see file header). */
const COMB_NOTCH_HZ = 1400;
const COMB_NOTCH_GAIN_DB = -6;
const COMB_NOTCH_Q = 1.4;

/** Fast, fixed mechanical-mute release -- the one clear acoustic contrast
 * with every piano voice in this package (multi-second natural decay
 * there vs. a near-instant damped stop here). See file header. */
export const CLAVINET_RELEASE_SECONDS = 0.02;

export function velocityToBrightness(velocity: number): number {
  return Math.max(0, Math.min(1, (velocity - 20) / 100));
}

export const PLUCK_CUTOFF_MIN_HZ = 400;
export const PLUCK_CUTOFF_MAX_HZ = 7000;
/** Rubber-hammer contact is shorter than even a "bright" piano's hard
 * felt (see file header) -- these baseline/hard contact times are
 * shorter than `BRIGHT_ACOUSTIC_PROFILE`'s in `struck-string-piano-voice.ts`. */
const PLUCK_CONTACT_SECONDS_SOFT = 0.0009;
const PLUCK_CONTACT_SECONDS_HARD = 0.00045;

export interface PluckTransient {
  filter: BiquadFilterNodeLike;
  cutoffHz: number;
  durationSeconds: number;
}

function createPluckTransient(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  velocity: number,
  brightness: number
): PluckTransient | null {
  if (typeof audioContext.createBufferSource !== 'function' || typeof audioContext.createBuffer !== 'function') return null;

  const contactSeconds = PLUCK_CONTACT_SECONDS_SOFT - (PLUCK_CONTACT_SECONDS_SOFT - PLUCK_CONTACT_SECONDS_HARD) * brightness;
  const cutoffHz = Math.max(PLUCK_CUTOFF_MIN_HZ, Math.min(PLUCK_CUTOFF_MAX_HZ, 1 / contactSeconds));
  const durationSeconds = Math.max(0.003, Math.min(0.009, contactSeconds * 3));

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
  filter.Q.setValueAtTime(0.8, startTime);

  const gain = audioContext.createGain();
  const velocityGain = Math.max(0.08, Math.min(1, velocity / 110));
  const peakGain = CLAVINET_VOICE_LEVEL * 0.6 * (0.1 + 0.2 * velocityGain);
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + durationSeconds * 0.3);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSeconds);

  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);

  noiseSource.start(startTime);
  noiseSource.stop(startTime + durationSeconds + 0.01);

  return { filter, cutoffHz, durationSeconds };
}

export interface ClavinetVoiceOscillator {
  oscillator: OscillatorNodeLike;
  gain: GainNodeLike;
  partialRatio: number;
}

export interface ScheduledClavinetVoice {
  event: NoteEvent;
  startTime: number;
  noteOffTime: number;
  /** Equal to `noteOffTime + CLAVINET_RELEASE_SECONDS` -- unlike every
   * piano voice's `stopTime`, this is always a short, fixed offset past
   * note-off, never a multi-second natural-decay tail. */
  stopTime: number;
  oscillators: ClavinetVoiceOscillator[];
  noteGain: GainNodeLike;
  combNotchFilter: BiquadFilterNodeLike | null;
  pluckTransient: PluckTransient | null;
}

export interface ScheduleClavinetVoiceOptions {
  destination?: AudioNodeLike;
}

/**
 * Schedules one Clavinet note: a near-harmonic partial bank shaped by the
 * fixed pickup-comb gain table (plus one biquad notch approximating the
 * comb's first strong null), a short high-cutoff pluck transient from the
 * rubber-hammer contact time, and -- the instrument's one real contrast
 * with the piano voices in this package -- a fast, FIXED release tied
 * directly to note-off (the mechanical mute stopping the string), never a
 * multi-second natural decay and never pedal-extended (the Clavinet has
 * no sustain pedal in the piano sense).
 */
export function scheduleClavinetVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  options: ScheduleClavinetVoiceOptions = {}
): ScheduledClavinetVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const noteOffTime = startTime + event.duration;
  const stopTime = noteOffTime + CLAVINET_RELEASE_SECONDS;

  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const brightness = velocityToBrightness(event.velocity);
  const velocityGain = CLAVINET_VOICE_LEVEL * Math.max(0.08, Math.min(1, event.velocity / 110));

  const destination = options.destination ?? audioContext.destination;

  const combNotchFilter = audioContext.createBiquadFilter();
  combNotchFilter.type = 'peaking';
  combNotchFilter.frequency.setValueAtTime(COMB_NOTCH_HZ, startTime);
  combNotchFilter.Q.setValueAtTime(COMB_NOTCH_Q, startTime);
  combNotchFilter.gain.setValueAtTime(COMB_NOTCH_GAIN_DB, startTime);
  combNotchFilter.connect(destination);

  const noteGain = audioContext.createGain();
  noteGain.connect(combNotchFilter);

  const gainSum = CLAVINET_PARTIALS.reduce((sum, partial) => sum + partial.gain * partial.pickupCombGain, 0);
  const oscillators: ClavinetVoiceOscillator[] = [];
  for (const partial of CLAVINET_PARTIALS) {
    const partialGain = (partial.gain * partial.pickupCombGain) / gainSum;
    const frequencyHz = stretchedPartialFrequencyHz(fundamentalHz, partial.ratio, INHARMONICITY_COEFFICIENT);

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

  // Sharp attack, held steady, then a FAST release at note-off -- no
  // multi-second decay tail: the mute bar physically stops the string.
  noteGain.gain.setValueAtTime(0.0001, startTime);
  noteGain.gain.linearRampToValueAtTime(velocityGain, startTime + MIN_ATTACK_SECONDS);
  noteGain.gain.setValueAtTime(velocityGain, Math.max(startTime + MIN_ATTACK_SECONDS, noteOffTime));
  noteGain.gain.exponentialRampToValueAtTime(0.0001, stopTime);

  const pluckTransient = createPluckTransient(audioContext, combNotchFilter, startTime, event.velocity, brightness);

  return { event, startTime, noteOffTime, stopTime, oscillators, noteGain, combNotchFilter, pluckTransient };
}

/** GM program 7 ("Clavinet") handler -- same shape as
 * `InstrumentFamilyVoiceHandler` in `instrument-family-voices.ts` so the
 * registry there can add it with a one-line push. */
export const clavinetVoice: InstrumentFamilyVoiceHandler = {
  name: 'clavinet',
  programRange: [7, 7],
  schedule(audioContext, event, shiftedEvent, assignment, context): ScheduledVoice {
    const voice = scheduleClavinetVoice(audioContext, shiftedEvent, { destination: context.destination });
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
