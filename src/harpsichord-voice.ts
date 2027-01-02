/**
 * Prototype, opt-in Harpsichord voice (GM program index 6).
 *
 * Reuses the shared plucked-string harmonic model in `plucked-string-voice.ts`
 * (pluck-position comb-filter law, per-harmonic decay) but does NOT reuse
 * `schedulePluckedStringVoice()` directly, because a harpsichord's dynamics
 * behavior is qualitatively different from a guitar/bass pluck in one
 * specific, well-documented way (see section 2 below) that the shared
 * function's fixed velocity curve doesn't express.
 *
 * Grounding (see docs/harpsichord-research.md for the full writeup):
 *
 * 1. EXCITATION: a harpsichord key raises a "jack" carrying a small plectrum
 *    (historically a bird-quill, today often a synthetic material such as
 *    Delrin) that plucks the string as the jack rises, then falls past it
 *    silently (released by a pivoting tongue) on key-up. This is a genuinely
 *    different excitation from a piano's felt-hammer STRIKE and closer to
 *    (but mechanically distinct from) a guitar's finger/pick PLUCK --
 *    Fletcher & Rossing, *The Physics of Musical Instruments*, 2nd ed.
 *    (1998), ch. 12 ("Plucked stringed instruments") and ch. 13 covers
 *    harpsichord/piano design specifically contrasting the two actions.
 * 2. DYNAMICS (THE defining harpsichord limitation): because the plectrum's
 *    plucking force is set almost entirely by the jack geometry and the
 *    quill's own stiffness, NOT by how hard the key is struck, a harpsichord
 *    cannot make a given note meaningfully louder or softer by touch alone --
 *    the historically-cited reason the piano ("pianoforte", literally
 *    "soft-loud") was invented to replace it for dynamically expressive
 *    playing. This is treated here as a near-flat velocity-to-gain curve
 *    (`HARPSICHORD_VELOCITY_GAIN_FLOOR`/`_CEILING` below, a much narrower
 *    band than the piano's 0.08-1.0 full-scale range in
 *    `piano-acoustic-voice.ts`), not zero-variation (real players and
 *    instruments do have SOME small dynamic range from pluck-to-string
 *    timing/voicing and the room/body response), and not the same mechanism
 *    the calliope voice uses for its own different "can't dynamically
 *    control loudness" limitation (a steam valve that's functionally
 *    open/shut, vs. here a lever whose force floor/ceiling is fixed by the
 *    mechanism) -- see docs/harpsichord-research.md section 2 for sourcing.
 * 3. SPECTRUM: the pluck point is typically close to one end of the string
 *    (strongly "sul ponticello"-like, near the nut on most historical
 *    designs) which emphasizes upper harmonics and produces the
 *    instrument's characteristic bright, thin, slightly nasal/buzzy timbre
 *    -- modeled with the same ideal-plucked-string harmonic law used for
 *    guitar/bass (`pluckPositionPartialGain()` in `plucked-string-voice.ts`,
 *    itself citing Fletcher & Rossing and Traube & Depalle 2003), just with
 *    a harpsichord-appropriate pluck-position fraction much closer to 0
 *    than any guitar/bass profile in this package uses.
 * 4. RELEASE: harpsichords have their own small felt/leather dampers that
 *    drop onto the string promptly on key-up (no sustain-pedal equivalent
 *    lifting all dampers at once the way a piano's right pedal does), so
 *    notes stop considerably faster after release than a piano's -- modeled
 *    as a short, fixed release (`HARPSICHORD_RELEASE_SECONDS`), not a
 *    register-dependent multi-second natural-decay table.
 * 5. ATTACK TRANSIENT: the plectrum's pluck is a sharp, high-frequency-rich
 *    transient (sharper/brighter than a finger pluck, though not a metallic
 *    hammer-felt strike) -- modeled the same structural way as every other
 *    voice's own transient (a short bandpassed noise burst), reusing
 *    `plucked-string-voice.ts`'s `createPluckNoiseBurst()` directly since
 *    the underlying physical device (a short noise transient shaped by a
 *    filter) is the same, only the cutoff/gain differ.
 *
 * This is deliberately additive: does not touch `engine.ts`,
 * `instrument-family-voices.ts`, `piano-acoustic-voice.ts`, or
 * `plucked-string-voice.ts`. A caller opts in via `scheduleHarpsichordVoice()`
 * directly, or via the `harpsichordVoice` `InstrumentFamilyVoiceHandler`
 * export below, which `instrument-family-voices.ts`'s registry wires in
 * with a one-line addition.
 */
import type {
  AudioContextLike,
  AudioNodeLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
  ScheduledVoice,
} from './engine.ts';
import { midiNoteToFrequencyHz } from './pitch.ts';
import type { NoteEvent, PlaybackAssignment } from './types.ts';
import { harmonicDecaySeconds, pluckPositionPartialGain } from './plucked-string-voice.ts';
import type { InstrumentFamilyVoiceContext, InstrumentFamilyVoiceHandler } from './instrument-family-voices.ts';

/** GM program index for Harpsichord (GM spec numbers this program 7;
 * this package's 0-indexed `programRange` convention uses 6). */
export const HARPSICHORD_PROGRAM = 6;

const MIN_ATTACK_SECONDS = 0.002;

/** Same role as `PIANO_VOICE_LEVEL`/`PLUCKED_STRING_VOICE_LEVEL`: a
 * representative per-note full-scale fraction, not measured against a
 * rendered demo piece (no harpsichord demo exists yet) -- stated plainly
 * in docs/harpsichord-research.md. */
export const HARPSICHORD_VOICE_LEVEL = 0.17;

/** Near-uniform dynamics (section 2 above): velocity moves gain across
 * only this narrow band, instead of the piano/guitar voices' much wider
 * 0.08-1.0 range -- the closest this model gets to "touch has almost no
 * effect on loudness" while still giving a test something non-constant to
 * assert on (a real harpsichordist's touch DOES have a small effect via
 * pluck-to-string timing/voicing, per docs/harpsichord-research.md). */
const HARPSICHORD_VELOCITY_GAIN_FLOOR = 0.85;
const HARPSICHORD_VELOCITY_GAIN_CEILING = 1.0;

export function velocityToHarpsichordGain(velocity: number): number {
  const normalized = Math.max(0, Math.min(1, velocity / 127));
  return HARPSICHORD_VELOCITY_GAIN_FLOOR + normalized * (HARPSICHORD_VELOCITY_GAIN_CEILING - HARPSICHORD_VELOCITY_GAIN_FLOOR);
}

/** How many harmonic partials to synthesize. Harpsichord strings are
 * thin/light-gauge and close to an ideal harmonic series (no stretched
 * inharmonicity table the way `piano-acoustic-voice.ts` needs). */
const HARPSICHORD_PARTIAL_COUNT = 9;

/** Pluck point close to the nut (section 3 above) -- much closer to 0
 * than any guitar/bass profile in `guitar-bass-voices.ts` (which range
 * 0.16-0.32), giving proportionally more upper-harmonic energy and more
 * (and higher) comb-filter nulls across the same partial count. */
const HARPSICHORD_PLUCK_POSITION_FRACTION = 0.11;

/** Harpsichord strings decay faster (lighter gauge, lower tension, and
 * the prompt felt/leather damper on release) than a guitar's -- the
 * fundamental's OWN natural decay if never damped is still a few seconds,
 * but `HARPSICHORD_RELEASE_SECONDS` below (the damper dropping on
 * key-up) almost always cuts a held note off well before this. */
const HARPSICHORD_FUNDAMENTAL_DECAY_SECONDS = 2.2;
const HARPSICHORD_DECAY_HARMONIC_EXPONENT = 1.1;

/** Section 4 above: a fixed, short release once the key (and its damper)
 * lifts -- no register-dependent table, no sustain-pedal-style hang. */
export const HARPSICHORD_RELEASE_SECONDS = 0.12;

/** Section 5: a brighter, slightly shorter noise-burst transient than a
 * guitar pick's (a plectrum pluck is a harder, more instantaneous release
 * than a finger/pick pluck), reusing `createPluckNoiseBurst()`'s own
 * clamp range. */
const HARPSICHORD_NOISE_CUTOFF_HZ = 5200;
const HARPSICHORD_NOISE_DURATION_SECONDS = 0.006;
const HARPSICHORD_NOISE_GAIN_SCALE = 0.4;

export interface HarpsichordOscillator {
  oscillator: OscillatorNodeLike;
  gain: GainNodeLike;
  partialRatio: number;
}

export interface HarpsichordPluckTransient {
  noiseSource: ReturnType<AudioContextLike['createBufferSource']>;
  filter: BiquadFilterNodeLike;
  gain: GainNodeLike;
}

export interface ScheduledHarpsichordVoice {
  event: NoteEvent;
  startTime: number;
  noteOffTime: number;
  stopTime: number;
  oscillators: HarpsichordOscillator[];
  noteGain: GainNodeLike;
  pluckTransient: HarpsichordPluckTransient | null;
}

/** Builds the bright, short noise-burst pluck transient (section 5 of
 * this file's docs): its own small inline implementation, NOT a reuse of
 * `plucked-string-voice.ts`'s `createPluckNoiseBurst()` (that function
 * takes a full `PluckedStringProfile`, a different shape than this
 * voice's own parameters), but the same structural technique every other
 * voice in this package uses for its own attack transient (a short
 * lowpass-filtered noise burst -- see `piano-acoustic-voice.ts`'s
 * `createHammerTransient()`). */
function createHarpsichordPluckTransient(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  velocityGain: number
): HarpsichordPluckTransient | null {
  if (typeof audioContext.createBufferSource !== 'function' || typeof audioContext.createBuffer !== 'function') {
    return null;
  }

  const sampleRate = audioContext.sampleRate || 44100;
  const length = Math.max(1, Math.round(HARPSICHORD_NOISE_DURATION_SECONDS * sampleRate));
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }

  const noiseSource = audioContext.createBufferSource();
  noiseSource.buffer = buffer;

  const filter = audioContext.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(HARPSICHORD_NOISE_CUTOFF_HZ, startTime);
  filter.Q.setValueAtTime(0.7, startTime);

  const gain = audioContext.createGain();
  const peakGain = HARPSICHORD_NOISE_GAIN_SCALE * velocityGain;
  const attackSeconds = HARPSICHORD_NOISE_DURATION_SECONDS * 0.2;
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + attackSeconds);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + HARPSICHORD_NOISE_DURATION_SECONDS);

  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);

  noiseSource.start(startTime);
  noiseSource.stop(startTime + HARPSICHORD_NOISE_DURATION_SECONDS + 0.01);

  return { noiseSource, filter, gain };
}

export interface ScheduleHarpsichordVoiceOptions {
  destination?: AudioNodeLike;
}

/**
 * Schedules one harpsichord note: `HARPSICHORD_PARTIAL_COUNT` harmonic
 * partials weighted by the pluck-position comb-filter law, a near-flat
 * velocity-to-gain mapping (section 2), a fixed short release on note-off
 * (section 4, no pedal/decay-table dependence), and a bright noise-burst
 * pluck transient (section 5).
 */
export function scheduleHarpsichordVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  options: ScheduleHarpsichordVoiceOptions = {}
): ScheduledHarpsichordVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const noteOffTime = startTime + event.duration;
  const stopTime = noteOffTime + HARPSICHORD_RELEASE_SECONDS + 0.02;

  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const velocityGain = HARPSICHORD_VOICE_LEVEL * velocityToHarpsichordGain(event.velocity);

  const destination = options.destination ?? audioContext.destination;
  const noteGain = audioContext.createGain();
  noteGain.connect(destination);

  const rawPartialGains: number[] = [];
  for (let ratio = 1; ratio <= HARPSICHORD_PARTIAL_COUNT; ratio += 1) {
    rawPartialGains.push(pluckPositionPartialGain(ratio, HARPSICHORD_PLUCK_POSITION_FRACTION));
  }
  const partialGainSum = rawPartialGains.reduce((sum, gain) => sum + gain, 0) || 1;

  const oscillators: HarpsichordOscillator[] = [];
  for (let ratio = 1; ratio <= HARPSICHORD_PARTIAL_COUNT; ratio += 1) {
    const partialGain = rawPartialGains[ratio - 1]! / partialGainSum;
    // Each harmonic decays faster than the one below it (same law as
    // plucked-string-voice.ts's harmonicDecaySeconds()), but the note is
    // almost always cut off by HARPSICHORD_RELEASE_SECONDS at note-off
    // long before this natural decay matters -- kept anyway so a held
    // note past its own sustain still behaves physically.
    const naturalDecay = harmonicDecaySeconds(ratio, HARPSICHORD_FUNDAMENTAL_DECAY_SECONDS, HARPSICHORD_DECAY_HARMONIC_EXPONENT);

    const oscillator = audioContext.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(fundamentalHz * ratio, startTime);

    const partialGainNode = audioContext.createGain();
    partialGainNode.gain.setValueAtTime(partialGain, startTime);
    oscillator.connect(partialGainNode);
    partialGainNode.connect(noteGain);

    const partialStopTime = Math.min(stopTime, noteOffTime + Math.min(HARPSICHORD_RELEASE_SECONDS, naturalDecay) + 0.02);
    oscillator.start(startTime);
    oscillator.stop(partialStopTime);

    oscillators.push({ oscillator, gain: partialGainNode, partialRatio: ratio });
  }

  noteGain.gain.setValueAtTime(0.0001, startTime);
  noteGain.gain.linearRampToValueAtTime(velocityGain, startTime + MIN_ATTACK_SECONDS);
  noteGain.gain.setValueAtTime(velocityGain, Math.max(startTime + MIN_ATTACK_SECONDS, noteOffTime));
  noteGain.gain.exponentialRampToValueAtTime(0.0001, noteOffTime + HARPSICHORD_RELEASE_SECONDS);

  const pluckTransient = createHarpsichordPluckTransient(audioContext, destination, startTime, velocityGain);

  return { event, startTime, noteOffTime, stopTime, oscillators, noteGain, pluckTransient };
}

/** GM program 6 ("Harpsichord") handler -- `InstrumentFamilyVoiceHandler`
 * shape so `instrument-family-voices.ts`'s registry can add it with a
 * one-line push. */
export const harpsichordVoice: InstrumentFamilyVoiceHandler = {
  name: 'harpsichord',
  programRange: [HARPSICHORD_PROGRAM, HARPSICHORD_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment: PlaybackAssignment, context: InstrumentFamilyVoiceContext): ScheduledVoice {
    const voice = scheduleHarpsichordVoice(audioContext, shiftedEvent, { destination: context.destination });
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

export type { AudioContextLike, AudioNodeLike, BiquadFilterNodeLike, GainNodeLike, OscillatorNodeLike };
