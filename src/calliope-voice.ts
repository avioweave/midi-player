/**
 * Prototype, opt-in calliope voice for GM program 80 ("Lead 3 (calliope)",
 * 0-indexed): a steam-pressure-driven whistle-pipe model instead of the
 * flat single-oscillator fallback `engine.ts` uses for every unmodeled
 * program.
 *
 * A steam calliope is NOT a synth lead and not a normal organ pipe either:
 * it's a pressure-driven whistle-pipe instrument, acoustically in the same
 * family as an organ flue pipe / flute embouchure (an edge-tone/air-jet
 * oscillator, not a reed) but driven by steam at far higher pressure than a
 * player's breath or an organ's bellows wind. That difference in driving
 * pressure is the direct physical cause of every design choice below:
 * louder and harsher, noisier (more broadband turbulent-jet energy mixed
 * continuously into the tone, not just at the attack), and -- critically --
 * much less touch-controllable than a piano or even a normally-voiced
 * organ with expression: once the steam valve opens, a note plays at
 * roughly the same loudness regardless of how hard the key was struck.
 * Real calliopes (and the steam-whistle literature generally) are also
 * famous for a slow, noisy pressure-build attack (a "chiff," but slower and
 * noisier than an organ pipe's) and a continuously wavering pitch from
 * fluctuating steam pressure/temperature -- part of the instrument's
 * character, not a fault to suppress.
 *
 * Grounding: see `docs/calliope-acoustics-research.md` for the cited
 * acoustic claims this file encodes. Every numeric constant/profile below
 * is a simplified, representative approximation of the cited literature,
 * not a measurement of a specific real calliope -- see the research doc's
 * "What this prototype does not do" section for explicitly scoped-out
 * follow-up work (per-note waveguide/physical modeling, shared-boiler
 * pressure-sag simulation across simultaneous notes).
 *
 * Deliberately additive and separate from `engine.ts` / `instrument-family-
 * voices.ts`: this file does not modify either. A caller wires it in by
 * pushing `calliopeFamilyVoice` onto `INSTRUMENT_FAMILY_VOICES`
 * (`instrument-family-voices.ts`) -- a one-line addition left to the
 * parent, per this file's own scope.
 */
import type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
  ScheduledVoice,
} from './engine.ts';
import { midiNoteToFrequencyHz } from './pitch.ts';
import type { NoteEvent, PlaybackAssignment } from './types.ts';
import type { InstrumentFamilyVoiceHandler } from './instrument-family-voices.ts';

/** GM program 80 (0-indexed), "Lead 3 (calliope)" -- the only program this
 * handler claims; GM's broader Synth Lead family (80-87) covers many
 * electronic lead timbres that have nothing to do with a steam whistle, so
 * (unlike the piano family's 8-program range) this handler is deliberately
 * scoped to exactly one program. */
const CALLIOPE_PROGRAM = 80;

/**
 * Output level of one full-"velocity" calliope note, as a fraction of full
 * scale. Chosen in the same spirit as `PIANO_VOICE_LEVEL`
 * (`piano-acoustic-voice.ts`) -- low enough that several overlapping notes
 * (this is a melodic lead voice, so usually 1-2 at a time, occasionally a
 * chord) don't hard-clip `destination` -- but a calliope voice carries more
 * of its perceived loudness in a continuous noise bed than the piano's
 * short transient does (docs/calliope-acoustics-research.md section 4.2),
 * so the harmonic-partial level here is kept modest to leave headroom for
 * that noise bed, which is mixed at its own independent level below.
 */
export const CALLIOPE_VOICE_LEVEL = 0.16;

const MIN_DEFAULT_DURATION_SECONDS = 0.04;

/**
 * Velocity is overwhelmingly a NOTE-SELECTION signal on a real calliope,
 * not a loudness control: the steam valve is functionally open or shut, so
 * a note plays at roughly the same level regardless of how hard it was
 * struck (docs/calliope-acoustics-research.md section 2, citing the
 * "historically, volume was not controllable as steam or air flow was
 * either open or closed" account and the whistle-design literature's
 * binary-output framing). Modeled as a NARROW gain band -- a high floor
 * plus a small bonus -- in deliberate contrast to the piano voice's wide
 * `Math.max(0.08, Math.min(1, velocity / 110))` range (piano-acoustic-
 * voice.ts), which spans more than a 12x ratio; this spans well under 2x.
 */
const CALLIOPE_VELOCITY_GAIN_FLOOR = 0.75;
const CALLIOPE_VELOCITY_GAIN_BONUS = 0.25;

/** Maps a 0-127 MIDI velocity to the calliope's own, deliberately
 * conservative 0..1 gain/brightness coefficient (see the constants above
 * and docs/calliope-acoustics-research.md section 2). Exported so
 * tests/instrumentation can assert the real shipped curve directly. */
export function velocityToCalliopeGain(velocity: number): number {
  const normalized = Math.max(0, Math.min(1, velocity / 110));
  return CALLIOPE_VELOCITY_GAIN_FLOOR + CALLIOPE_VELOCITY_GAIN_BONUS * normalized;
}

/**
 * A steam-whistle bell is, per the cited steam-whistle construction
 * literature, closed at one end (the top/bell) and open at the other (the
 * arch where the jet impinges) -- a quarter-wavelength resonator that
 * therefore speaks only the ODD harmonics (f, 3f, 5f, ...), not the full
 * integer series an open-open organ flue pipe would (docs/calliope-
 * acoustics-research.md section 4.1). `ratio` is the harmonic number,
 * `gain` the relative amplitude at a representative, moderate blowing
 * pressure before velocity/brightness adjustment.
 */
export interface CalliopePartial {
  ratio: number;
  gain: number;
}

export const CALLIOPE_PARTIALS: readonly CalliopePartial[] = [
  { ratio: 1, gain: 1 },
  { ratio: 3, gain: 0.5 },
  { ratio: 5, gain: 0.22 },
  { ratio: 7, gain: 0.1 },
];

/**
 * Two slightly-detuned sawtooth oscillators per partial (not one sine),
 * for the same reason the piano voice uses multiple unison strings: a
 * single clean oscillator reads as a synth tone, not a physical pipe. A
 * sawtooth (not a sine) is used as the carrier because the jet-drive
 * excitation couples energy into many of the pipe's own partials at once
 * (section 1/4.1 of the research doc) -- closer to a harmonically rich
 * waveform than a pure tone, even before this file's own explicit
 * per-partial oscillator bank adds the odd-harmonic weighting on top.
 */
const UNISON_DETUNE_RATIOS: readonly number[] = [0.996, 1.004];

/**
 * The attack is a SLOW, NOISY pressure-build chiff, not a clean, fast organ
 * chiff: steam pressure has to build through a valve and pipe foot before
 * the jet stabilizes (docs/calliope-acoustics-research.md section 3.1).
 * Modeled as notably slower than the piano voice's 5ms `MIN_ATTACK_SECONDS`
 * attack, and slower still for lower (physically larger-pipe) notes --
 * Fletcher's transient-scaling-law paper [9] is cited directly for treating
 * attack behavior as frequency/register-dependent, not a single constant.
 */
const BASE_ATTACK_SECONDS = 0.045;
/** Extra attack time added for the lowest notes, tapering to ~0 by the top
 * of the keyboard -- a simplified stand-in for "bigger pipes take longer
 * to build pressure," not a measured curve. */
const MAX_REGISTER_ATTACK_BONUS_SECONDS = 0.05;
const ATTACK_REGISTER_REFERENCE_NOTE = 36; // ~C2: notes at/below this get the full bonus.
const ATTACK_REGISTER_SPAN_NOTES = 48; // bonus tapers to 0 by 48 semitones above the reference.

/** Resolves this note's attack duration: the base slow chiff plus a
 * register-dependent bonus for lower (physically larger-pipe) notes. */
export function calliopeAttackSeconds(note: number): number {
  const notesAboveReference = Math.max(0, note - ATTACK_REGISTER_REFERENCE_NOTE);
  const taper = Math.max(0, 1 - notesAboveReference / ATTACK_REGISTER_SPAN_NOTES);
  return BASE_ATTACK_SECONDS + MAX_REGISTER_ATTACK_BONUS_SECONDS * taper;
}

/**
 * Steam-pressure build also scoops the PITCH up into the note, not just
 * the gain -- the same "steam scooping up into the pitch" effect the
 * informally-designed `county-sim` steamboat-calliope prototype already
 * uses (docs/calliope-acoustics-research.md section 6), independently
 * grounded here in the organ/whistle pressure-vs-pitch literature (a flue
 * pipe's effective acoustic length/pitch shifts with operating pressure,
 * section 3.2). The scoop starts this fraction flat and ramps up to pitch
 * across the note's own (slow, register-dependent) attack window.
 */
const PITCH_SCOOP_START_RATIO = 0.93;

/**
 * Continuous pitch WOBBLE for the whole sounding duration of every note --
 * NOT an optional, player-facing mistuning preset the way the piano
 * voice's `tuning-profile.ts` wobble is (that models a specific piano's
 * tuning faults, opt-in per track). Steam-pressure/temperature pitch
 * wavering is an intrinsic, always-on property of this instrument family
 * (docs/calliope-acoustics-research.md section 3.2, citing measured
 * steam-vs-air pitch differences of 5%-40%+ across a whistle survey, and
 * the "variance of pitch... a trademark of the instrument" account) --
 * so it's baked into this voice unconditionally. Implemented the same way
 * the piano voice's wobble is (`AudioParamLike` has no LFO, so a handful of
 * linear ramps approximate one): alternating +/-`WOBBLE_DEPTH_CENTS`
 * around the resolved pitch.
 */
const WOBBLE_DEPTH_CENTS = 9;
const WOBBLE_RATE_HZ = 4.2;
const WOBBLE_MAX_STEPS = 40;

/** One oscillator+gain pair for a single harmonic partial/unison voice,
 * kept so a caller/test can inspect it (mirrors `PianoVoiceOscillator`). */
export interface CalliopeVoiceOscillator {
  oscillator: OscillatorNodeLike;
  gain: GainNodeLike;
  partialRatio: number;
}

/** The continuous turbulent-jet noise bed mixed under the harmonic tone
 * for the note's whole duration (not just a short attack transient, unlike
 * the piano voice's `HammerTransient`) -- docs/calliope-acoustics-research.md
 * section 4.2: a steam jet at calliope pressures is a genuinely noisier,
 * steady-state excitation than a well-voiced organ pipe's gentle air jet. */
export interface CalliopeNoiseBed {
  noiseSource: AudioBufferSourceNodeLike;
  filter: BiquadFilterNodeLike;
  gain: GainNodeLike;
}

/** Everything `scheduleCalliopeVoice()` built and scheduled for one note. */
export interface ScheduledCalliopeVoice extends ScheduledVoice {
  fundamentalHz: number;
  attackSeconds: number;
  oscillators: CalliopeVoiceOscillator[];
  noiseBed: CalliopeNoiseBed | null;
  noteGain: GainNodeLike;
}

export interface ScheduleCalliopeVoiceOptions {
  /** Where the note's output (partials and noise bed) is connected.
   * Defaults to `audioContext.destination`. */
  destination?: AudioNodeLike;
}

/**
 * Builds and schedules the continuous turbulent-jet noise bed for one
 * note: white noise, bandpass-filtered around (a clamped multiple of) the
 * fundamental, running for the note's whole duration rather than a short
 * burst -- see `CalliopeNoiseBed` docs above. Returns null only if the
 * context can't build buffer sources (defensive, never true for a real or
 * mock `AudioContextLike` in this package).
 */
export function createCalliopeNoiseBed(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  stopTime: number,
  fundamentalHz: number,
  velocityGain: number
): CalliopeNoiseBed | null {
  if (typeof audioContext.createBufferSource !== 'function' || typeof audioContext.createBuffer !== 'function') {
    return null;
  }

  const sampleRate = audioContext.sampleRate || 44100;
  const durationSeconds = Math.max(0.05, stopTime - startTime);
  const length = Math.max(1, Math.round(durationSeconds * sampleRate));
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }

  const noiseSource = audioContext.createBufferSource();
  noiseSource.buffer = buffer;

  // Centered a few partials up from the fundamental -- turbulent jet noise
  // in the cited steam-kettle/whistle aeroacoustics sits broadband around
  // the driven tone's own frequency region, not as a separate high "hiss"
  // band (docs/calliope-acoustics-research.md section 4.2/reference [8]).
  const filter = audioContext.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(Math.min(6000, fundamentalHz * 3), startTime);
  filter.Q.setValueAtTime(1.1, startTime);

  const gain = audioContext.createGain();
  // A steady-state feature of the turbulent jet, so it's present for the
  // whole note at a level that tracks the (conservative) velocity gain,
  // not a fast attack/decay transient envelope.
  const peakGain = CALLIOPE_VOICE_LEVEL * 0.5 * velocityGain;
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.03);
  gain.gain.setValueAtTime(peakGain, Math.max(startTime + 0.03, stopTime - 0.03));
  gain.gain.exponentialRampToValueAtTime(0.0001, stopTime);

  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);

  noiseSource.start(startTime);
  noiseSource.stop(stopTime + 0.02);

  return { noiseSource, filter, gain };
}

/**
 * Schedules one calliope note: an odd-harmonic-weighted bank of detuned
 * sawtooth oscillators (the jet-drive/edge-tone tone), a slow noisy
 * pressure-build attack with an upward pitch scoop, a continuous pitch
 * wobble for the note's whole duration, a conservative velocity-to-gain
 * curve, and a continuous broadband noise bed under the tone. Opt-in and
 * additive: does not touch `scheduleSong()` / `engine.ts`.
 */
export function scheduleCalliopeVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  assignment: PlaybackAssignment,
  options: ScheduleCalliopeVoiceOptions = {}
): ScheduledCalliopeVoice {
  // Same past-time-clamping discipline as `schedulePianoVoice()`
  // (piano-acoustic-voice.ts) -- see that function's own long comment for
  // why deriving every downstream time from the CLAMPED start matters.
  const startTime = Math.max(event.start, audioContext.currentTime);
  const duration = Math.max(MIN_DEFAULT_DURATION_SECONDS, event.duration);
  const stopTime = startTime + duration;

  const destination = options.destination ?? audioContext.destination;
  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const attackSeconds = Math.min(calliopeAttackSeconds(event.note), duration);
  const velocityGain = velocityToCalliopeGain(event.velocity);

  const noteGain = audioContext.createGain();
  noteGain.connect(destination);

  const partialGainSum = CALLIOPE_PARTIALS.reduce((sum, partial) => sum + partial.gain, 0);
  const oscillators: CalliopeVoiceOscillator[] = [];

  for (const partial of CALLIOPE_PARTIALS) {
    const partialFrequencyHz = fundamentalHz * partial.ratio;
    const partialGainNode = audioContext.createGain();
    const normalizedPartialGain = (partial.gain * CALLIOPE_VOICE_LEVEL) / partialGainSum;
    partialGainNode.gain.setValueAtTime(normalizedPartialGain / UNISON_DETUNE_RATIOS.length, startTime);
    partialGainNode.connect(noteGain);

    for (const detuneRatio of UNISON_DETUNE_RATIOS) {
      const targetFrequencyHz = partialFrequencyHz * detuneRatio;

      const oscillator = audioContext.createOscillator();
      oscillator.type = 'sawtooth';

      // Pressure-build pitch scoop (section 3.2): starts flat and ramps up
      // to the resolved pitch across the note's own slow attack window --
      // only the fundamental's scoop audibly reads as "the pitch," but
      // applying it to every partial/unison oscillator keeps them all in
      // tune with each other throughout the scoop.
      oscillator.frequency.setValueAtTime(targetFrequencyHz * PITCH_SCOOP_START_RATIO, startTime);
      oscillator.frequency.exponentialRampToValueAtTime(targetFrequencyHz, startTime + attackSeconds);

      // Continuous steam-pressure pitch wobble (section 3.2): always on,
      // for the note's whole held duration -- see `WOBBLE_DEPTH_CENTS` docs.
      const wobbleRatioUp = Math.pow(2, WOBBLE_DEPTH_CENTS / 1200);
      const wobbleRatioDown = Math.pow(2, -WOBBLE_DEPTH_CENTS / 1200);
      const cycleSeconds = 1 / WOBBLE_RATE_HZ;
      const heldSeconds = Math.max(0, stopTime - (startTime + attackSeconds));
      const steps = Math.max(1, Math.min(WOBBLE_MAX_STEPS, Math.floor(heldSeconds / (cycleSeconds / 2))));
      for (let step = 1; step <= steps; step += 1) {
        const t = startTime + attackSeconds + step * (cycleSeconds / 2);
        if (t >= stopTime) break;
        const ratio = step % 2 === 1 ? wobbleRatioUp : wobbleRatioDown;
        oscillator.frequency.linearRampToValueAtTime(targetFrequencyHz * ratio, t);
      }

      oscillator.connect(partialGainNode);
      oscillator.start(startTime);
      oscillator.stop(stopTime + 0.02);

      oscillators.push({ oscillator, gain: partialGainNode, partialRatio: partial.ratio });
    }
  }

  // Overall envelope: the slow, noisy pressure-build attack (section 3.1)
  // into a steady hold at the conservative velocity-derived gain (section
  // 2), then a short release at note-off -- a calliope has no sustain
  // pedal/damper to hold past note-off the way the piano voice does
  // (docs/calliope-acoustics-research.md section 7): the steam valve
  // simply closes, so release is always tied to this note's own stopTime.
  const peakGain = CALLIOPE_VOICE_LEVEL * velocityGain;
  noteGain.gain.setValueAtTime(0.0001, startTime);
  noteGain.gain.linearRampToValueAtTime(peakGain, startTime + attackSeconds);
  noteGain.gain.setValueAtTime(peakGain, Math.max(startTime + attackSeconds, stopTime - 0.02));
  noteGain.gain.exponentialRampToValueAtTime(0.0001, stopTime);

  const noiseBed = createCalliopeNoiseBed(audioContext, destination, startTime, stopTime, fundamentalHz, velocityGain);

  return {
    event,
    startTime,
    stopTime,
    assignment,
    source: oscillators[0]?.oscillator ?? null,
    gainNode: noteGain,
    fundamentalHz,
    attackSeconds,
    oscillators,
    noiseBed,
    noteGain,
  };
}

/**
 * The Calliope family (GM program 80 only): routes every note through
 * `scheduleCalliopeVoice()` -- odd-harmonic jet-drive partials, a slow
 * noisy pressure-build attack with pitch scoop, continuous steam-pressure
 * pitch wobble, a conservative velocity-to-gain curve, and a continuous
 * turbulent-jet noise bed -- instead of the flat oscillator every other
 * unmodeled program falls back to. Shaped exactly like
 * `InstrumentFamilyVoiceHandler` (`instrument-family-voices.ts`) so the
 * parent can wire it in with a one-line addition to
 * `INSTRUMENT_FAMILY_VOICES` -- this file does not push onto that registry
 * itself.
 */
export const calliopeFamilyVoice: InstrumentFamilyVoiceHandler = {
  name: 'calliope',
  programRange: [CALLIOPE_PROGRAM, CALLIOPE_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const calliopeVoice = scheduleCalliopeVoice(audioContext, shiftedEvent, assignment, { destination: context.destination });
    // Same convention `pianoFamilyVoice.schedule()` uses (instrument-family-
    // voices.ts): the returned `ScheduledVoice.event` is the caller's own
    // (un-shifted) event, not the internally time-shifted copy this
    // function actually scheduled against.
    return { ...calliopeVoice, event };
  },
};

export type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
};
