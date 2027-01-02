/**
 * GM programs 4 ("Electric Piano 1", Rhodes-style) and 5 ("Electric Piano 2",
 * Wurlitzer-style): STRUCK METAL TINE/REED instruments sensed by an
 * electromagnetic (Rhodes) or electrostatic/capacitive (Wurlitzer) pickup --
 * physically nothing like a struck *string* (no soundboard, no stretched-
 * string inharmonicity). See `docs/electric-piano-clavinet-research.md` for
 * the full citation list this file encodes; the short version:
 *
 * - Both instruments' tone generator is, mechanically, a CANTILEVER BEAM
 *   (Rhodes: a cylindrical steel rod "tine" + coupled brass "tonebar"
 *   resonator; Wurlitzer: a flat spring-steel "reed"), not a string. A
 *   cantilever beam's transverse-vibration overtones are NOT integer
 *   multiples of the fundamental -- they follow the Euler-Bernoulli
 *   fixed-free eigenvalue ratios `1 : 6.267 : 17.55 : 34.39 : 56.84`
 *   (`CANTILEVER_OVERTONE_RATIOS` below), a textbook result completely
 *   independent of this project (see e.g. the fixed-free/"clamped-free" row
 *   of any beam-vibration table, or Fletcher & Rossing, *The Physics of
 *   Musical Instruments*, 2nd ed., the bars/beams chapter).
 * - This inharmonic beam overtone is what's actually measured as the
 *   instrument's characteristic fast-decaying "bell"/"bark" attack
 *   transient, NOT a separate percussive noise layer the way the acoustic
 *   piano's felt-hammer transient is: "the tine acts as a generator...
 *   despite extremely different and much lower eigenfrequencies the
 *   tonebar is enslaved by the tine... responsible for the timbre of the
 *   initial transient. It adds the glockenspiel sound to the transient"
 *   (Stulov/collaborators' Rhodes self-organization study, JASA 136(4)
 *   Suppl., 2164, 2014) and "the tine settles in to simple harmonic motion
 *   with most of its vibrational energy at the fundamental... [the]
 *   inharmonic overtones are short lived, [giving] a somewhat bell-like
 *   timbre during the attack" (Shear, UCSB thesis, 2011, section 2.1.2).
 *   So the bark here is modeled as a genuine PITCHED partial at the
 *   cantilever overtone ratio with a short decay -- not noise.
 * - The two instruments differ in which harmonics the PICKUP favors once
 *   the beam has settled into near-sinusoidal motion, because the pickups
 *   are physically different sensors: the Rhodes's inductive pickup sits
 *   near the tine and its output's harmonic content depends on the tine's
 *   vertical alignment relative to the magnet ("voicing") -- centered
 *   alignment gives an output at roughly TWICE the fundamental
 *   ("When aligned perfectly centered, the produced sound behind the
 *   pickup is twice the fundamental of the tine", i.e. harmonic ratio 2
 *   dominates; Tone production of the Wurlitzer and Rhodes E-Pianos,
 *   DAGA 2017 / Fettweis et al., Springer 2017 chapter). The Wurlitzer's
 *   capacitive reed-and-charged-plate pickup instead produces ODD-harmonic
 *   growth that gets stronger with strike velocity ("Higher velocity
 *   results in a richer harmonic sound than playing softly", same DAGA
 *   2017 source; corroborated by the symmetric electrostatic-comb clipping
 *   analysis in the `bark-ep` open model, which documents Wurlitzer's
 *   odd-harmonic-dominant (`H3 > H2`, `H5 > H4`) "growl" as distinct from
 *   the Rhodes's even-harmonic-dominant (`H2`) "bark").
 *
 * Neither real instrument is literally FM synthesis -- that's a separate,
 * later *emulation* technique (Chowning, "The Synthesis of Complex Audio
 * Spectra by Means of Frequency Modulation," JAES 21(7), 1973, the basis of
 * the classic DX7 E.PIANO patches) chosen historically because it's cheap
 * to compute a fast-decaying inharmonic sideband cluster with two
 * oscillators. This file instead builds the inharmonic bark as an explicit
 * additive partial at the real cantilever-beam overtone ratio, which needs
 * no audio-rate modulation routing (`AudioContextLike`/`OscillatorNodeLike`
 * here, same as `engine.ts`, has no node that feeds an audio signal into
 * another node's frequency -- only fixed-per-note `AudioParamLike`
 * automation) and stays closer to the measured physical mechanism than an
 * FM emulation of it.
 */
import type {
  AudioContextLike,
  AudioNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
  ScheduledVoice,
} from './engine.ts';
import { midiNoteToFrequencyHz } from './pitch.ts';
import type { NoteEvent } from './types.ts';
import type { InstrumentFamilyVoiceHandler } from './instrument-family-voices.ts';

const MIN_ATTACK_SECONDS = 0.004;
/** Output level per full-velocity note, same philosophy/measurement
 * approach as `PIANO_VOICE_LEVEL` in `piano-acoustic-voice.ts` (kept
 * independently here since that constant isn't exported for reuse across
 * instrument families) -- tuned low enough that several overlapping notes
 * don't push a plain destination node into hard clipping. */
export const TINE_VOICE_LEVEL = 0.16;

/** Euler-Bernoulli fixed-free ("clamped-free"/cantilever) beam eigenvalue
 * ratios `(beta_n L)^2` normalized to the fundamental: `1.875104^2 : 4.694091^2
 * : 7.854757^2 : 10.995541^2 : 14.137168^2` -- public-domain vibration-theory
 * result (any beam-vibration table's "clamped-free" row; see
 * docs/electric-piano-clavinet-research.md reference list), reimplemented
 * here (not imported) since `piano-acoustic-voice.ts` is off-limits and its
 * own stiff-STRING formula is a different physical model anyway. */
export const CANTILEVER_OVERTONE_RATIOS: readonly number[] = [1, 6.267, 17.548, 34.386, 56.84];

/** A single partial's ratio (relative to the cantilever beam's measured
 * fundamental, NOT necessarily an integer) and relative gain. */
export interface TinePartial {
  ratio: number;
  gain: number;
  /** Seconds for this partial alone to decay once released -- the bark
   * partial decays far faster than the body/sustain partials (see file
   * header: "short lived" inharmonic overtones vs. a long near-sinusoidal
   * sustain). */
  decaySeconds: number;
  /** If true, this partial's gain scales up with velocity beyond the
   * plain note-level velocity gain -- models the Wurlitzer's measured
   * "higher velocity -> richer (odd) harmonics" growl, and the Rhodes's
   * bark being most prominent on a harder strike. */
  velocitySensitive: boolean;
}

export interface TineVoiceProfile {
  name: string;
  partials: TinePartial[];
  /** How long the voice rings after release (its own sustain tail, on
   * top of note-off), dominated by the slowest (fundamental) partial. */
  releaseTailSeconds: number;
}

/** GM program 4: Rhodes-style "Electric Piano 1". Long near-sinusoidal
 * sustain (fundamental + a centered-voicing-style 2nd-harmonic pickup
 * coloration per the DAGA 2017 source above) plus a short, prominent
 * cantilever-overtone "bark" at attack -- the "glockenspiel"/bell
 * character repeatedly described in the Rhodes literature. */
export const RHODES_PROFILE: TineVoiceProfile = {
  name: 'electric-piano-1-rhodes',
  partials: [
    { ratio: 1, gain: 1, decaySeconds: 3.2, velocitySensitive: false },
    // Pickup-voicing-driven harmonic (not a string overtone): centered
    // tine/magnet alignment reads as roughly 2x the fundamental.
    { ratio: 2, gain: 0.3, decaySeconds: 2.6, velocitySensitive: false },
    // The cantilever beam's own 2nd mode (ratio 6.267): the measured
    // "bell"/"bark" attack transient, short-lived and stronger on a
    // harder strike.
    { ratio: CANTILEVER_OVERTONE_RATIOS[1]!, gain: 0.55, decaySeconds: 0.09, velocitySensitive: true },
  ],
  releaseTailSeconds: 0.6,
};

/** GM program 5: Wurlitzer-style "Electric Piano 2". Shorter, buzzier
 * sustain with strong ODD-harmonic growth on harder strikes (the reed's
 * electrostatic-pickup-driven "growl", per DAGA 2017's direct velocity
 * claim and the `bark-ep` odd-harmonic-dominant analysis cited above) --
 * audibly distinct from the Rhodes's even-harmonic/bell character above. */
export const WURLITZER_PROFILE: TineVoiceProfile = {
  name: 'electric-piano-2-wurlitzer',
  partials: [
    { ratio: 1, gain: 1, decaySeconds: 1.6, velocitySensitive: false },
    // Odd-harmonic growl: 3rd and 5th partials, growing disproportionately
    // with velocity (the reed/electrostatic-comb nonlinearity).
    { ratio: 3, gain: 0.35, decaySeconds: 1.1, velocitySensitive: true },
    { ratio: 5, gain: 0.18, decaySeconds: 0.75, velocitySensitive: true },
    // The reed is still a cantilever beam, so it has the same structural
    // overtone as the Rhodes tine, but it reads as part of the growl
    // rather than a separate bell partial -- smaller and decays faster.
    { ratio: CANTILEVER_OVERTONE_RATIOS[1]!, gain: 0.25, decaySeconds: 0.05, velocitySensitive: true },
  ],
  releaseTailSeconds: 0.35,
};

/** 0..1 velocity-sensitivity coefficient, same clamp shape as
 * `velocityToBrightness()` in `piano-acoustic-voice.ts` (reimplemented
 * independently here; that file is off-limits to edit/import from). */
export function tineVelocityBoost(velocity: number): number {
  return Math.max(0, Math.min(1, (velocity - 20) / 100));
}

export interface TineVoiceOscillator {
  oscillator: OscillatorNodeLike;
  gain: GainNodeLike;
  partialRatio: number;
}

export interface ScheduledTineVoice {
  event: NoteEvent;
  profile: TineVoiceProfile;
  startTime: number;
  noteOffTime: number;
  stopTime: number;
  oscillators: TineVoiceOscillator[];
  noteGain: GainNodeLike;
}

export interface ScheduleTineVoiceOptions {
  destination?: AudioNodeLike;
}

/**
 * Schedules one struck-tine/reed electric-piano note: an additive bank of
 * oscillators at the profile's (mostly-inharmonic) partial ratios, each
 * with its OWN decay rate (the bark decays far faster than the body), fed
 * by a per-note velocity boost for the velocity-sensitive partials. No
 * sustain-pedal handling -- these instruments have no damper pedal in the
 * acoustic-piano sense; release is a fixed, fairly short tail dominated by
 * the fundamental's own decay once the key/damper-pad stops the beam.
 */
export function scheduleTineVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: TineVoiceProfile,
  options: ScheduleTineVoiceOptions = {}
): ScheduledTineVoice {
  // Same past-time clamp rationale as `schedulePianoVoice()` -- see that
  // file's `startTime` comment for the full explanation of why deriving
  // every downstream time from the clamped start (not the raw
  // `event.start`) matters once a long note-scheduling loop falls behind.
  const startTime = Math.max(event.start, audioContext.currentTime);
  const noteOffTime = startTime + event.duration;
  const longestTail = Math.max(...profile.partials.map((partial) => partial.decaySeconds), profile.releaseTailSeconds);
  const stopTime = noteOffTime + longestTail;

  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const velocityBoost = tineVelocityBoost(event.velocity);
  const velocityGain = TINE_VOICE_LEVEL * Math.max(0.08, Math.min(1, event.velocity / 110));

  const destination = options.destination ?? audioContext.destination;
  const noteGain = audioContext.createGain();
  noteGain.connect(destination);

  const gainSum = profile.partials.reduce((sum, partial) => sum + partial.gain, 0);

  const oscillators: TineVoiceOscillator[] = [];
  for (const partial of profile.partials) {
    const frequencyHz = fundamentalHz * partial.ratio;
    // Velocity-sensitive partials (the bark/growl) get an extra boost on
    // top of the plain velocity-gain scale the whole note already has --
    // models "higher velocity -> richer harmonic sound" (DAGA 2017) as a
    // TIMBRE effect, not just a loudness one, same design principle the
    // acoustic piano voice uses for its own brightness coefficient.
    const velocityWeight = partial.velocitySensitive ? 0.35 + 0.65 * velocityBoost : 1;
    const partialGain = (partial.gain * velocityWeight) / gainSum;

    const oscillator = audioContext.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequencyHz, startTime);

    const partialGainNode = audioContext.createGain();
    oscillator.connect(partialGainNode);
    partialGainNode.connect(noteGain);

    const partialStopTime = noteOffTime + partial.decaySeconds;
    partialGainNode.gain.setValueAtTime(0.0001, startTime);
    partialGainNode.gain.linearRampToValueAtTime(partialGain, startTime + MIN_ATTACK_SECONDS);
    partialGainNode.gain.setValueAtTime(partialGain, Math.max(startTime + MIN_ATTACK_SECONDS, noteOffTime));
    partialGainNode.gain.exponentialRampToValueAtTime(0.0001, partialStopTime);

    oscillator.start(startTime);
    oscillator.stop(partialStopTime + 0.02);

    oscillators.push({ oscillator, gain: partialGainNode, partialRatio: partial.ratio });
  }

  noteGain.gain.setValueAtTime(velocityGain, startTime);

  return { event, profile, startTime, noteOffTime, stopTime, oscillators, noteGain };
}

function handlerFor(name: string, programRange: readonly [number, number], profile: TineVoiceProfile): InstrumentFamilyVoiceHandler {
  return {
    name,
    programRange,
    schedule(audioContext, event, shiftedEvent, assignment, context): ScheduledVoice {
      const tineVoice = scheduleTineVoice(audioContext, shiftedEvent, profile, { destination: context.destination });
      return {
        event,
        startTime: tineVoice.startTime,
        stopTime: tineVoice.stopTime,
        assignment,
        source: null,
        gainNode: tineVoice.noteGain,
      };
    },
  };
}

/** GM program 4 ("Electric Piano 1") handler -- same shape as
 * `InstrumentFamilyVoiceHandler` in `instrument-family-voices.ts` so the
 * registry there can add it with a one-line push, without this file
 * touching that registry itself. */
export const electricPiano1Voice: InstrumentFamilyVoiceHandler = handlerFor('electric-piano-1', [4, 4], RHODES_PROFILE);

/** GM program 5 ("Electric Piano 2") handler. */
export const electricPiano2Voice: InstrumentFamilyVoiceHandler = handlerFor('electric-piano-2', [5, 5], WURLITZER_PROFILE);
