/**
 * Prototype, opt-in piano voice: a register-aware multi-oscillator note with
 * real damper/sustain-pedal (MIDI CC64) behavior, instead of the fixed
 * note-off-ends-the-note release `scheduleSong()` uses today.
 *
 * This is deliberately additive and separate from `engine.ts` /
 * `sample-bank.ts`: it does not change `scheduleSong()`, `parseMidiFile()`,
 * or any existing exported type. Forgotten Staves (and anything else already
 * depending on this package) keeps working unmodified. A caller opts into
 * this voice explicitly by calling `schedulePianoSong()` / `schedulePianoVoice()`
 * instead of `scheduleSong()`.
 *
 * Grounding: see `docs/piano-acoustics-research.md` for the cited acoustic
 * claims this file encodes (damper-pedal behavior, register-dependent decay
 * and string count, stretched/inharmonic partials, and velocity-driven
 * brightness). Every numeric constant/profile below is a simplified,
 * representative approximation of the cited literature, not a measurement
 * of a specific real piano -- see the research doc's "What this prototype
 * does not do" section for the explicitly scoped-out follow-up work
 * (sostenuto/soft-pedal wiring, full 88-key register table, measured
 * per-note inharmonicity, two-stage soundboard decay).
 */
import type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
} from './engine.ts';
import { midiNoteToFrequencyHz } from './pitch.ts';
import type { InfoEvent, NoteEvent, ParsedSong } from './types.ts';
import {
  centsToRatio,
  referencePitchRatio,
  resolveUnisonStringPlan,
  totalBiasCentsForNote,
  wobbleAppliesFor,
  type TuningProfile,
} from './tuning-profile.ts';

const SUSTAIN_PEDAL_CONTROLLER = 64;
/** MIDI switch convention used by CC64/66/67: 0-63 = off/up, 64-127 = on/down. */
const PEDAL_DOWN_THRESHOLD = 64;

const MIN_ATTACK_SECONDS = 0.005;
/**
 * Output level of one full-velocity piano note, as a fraction of full
 * scale. A piano is polyphonic and its notes ring on through their decay,
 * so many voices always overlap; at the earlier level of 1.0 per note the
 * summed output of the two demo pieces peaked at 5.21 (Evening Star March)
 * and 4.99 (El Dorado Polka) -- measured by rendering each whole piece
 * through Chromium's `OfflineAudioContext` -- which the destination
 * hard-clips (8.2% and 6.2% of all samples were over full scale). 0.16
 * brings those peaks to about 0.83 and 0.80, and puts the piano's loudness
 * in line with the flat-oscillator voices (`WAVEFORM_DEFS`, 0.15-0.24 per
 * note). Applied to the note envelope and the hammer transient alike, so
 * the balance between them is unchanged. A denser piece than these can
 * still exceed full scale; route through `destination` to add a master
 * gain or limiter if you need a guarantee.
 */
export const PIANO_VOICE_LEVEL = 0.16;
/** Safety cap so a song that never sends a pedal-up before it ends still
 * stops cleanly instead of scheduling an oscillator to run forever. */
const MAX_PEDAL_HANG_SECONDS = 20;

/** A single sustain-pedal (CC64) transition on one MIDI channel, with its
 * time in seconds (same time base as `NoteEvent.start`/`ParsedSong.infoEvents`). */
export interface PedalEvent {
  channel: number;
  /** Seconds from the start of the song. */
  start: number;
  /** true = pedal pressed (dampers lifted, value >= 64); false = released. */
  down: boolean;
}

/**
 * Pulls every CC64 (damper/sustain) transition for a channel out of a
 * `ParsedSong`'s already-parsed `infoEvents` -- no changes to
 * `midi-parser.ts` needed, because `parseMidiFile()` already records every
 * control-change event with full timing (see
 * docs/piano-acoustics-research.md section 1).
 */
export function extractSustainPedalEvents(song: ParsedSong, channel?: number): PedalEvent[] {
  return song.infoEvents
    .filter((event): event is InfoEvent & { channel: number; value: number } =>
      event.type === 'controlChange' &&
      event.controller === SUSTAIN_PEDAL_CONTROLLER &&
      event.channel !== undefined &&
      event.value !== undefined &&
      (channel === undefined || event.channel === channel)
    )
    .map((event) => ({ channel: event.channel, start: event.start, down: event.value >= PEDAL_DOWN_THRESHOLD }))
    .sort((left, right) => left.start - right.start);
}

/**
 * The real acoustic rule (see docs/piano-acoustics-research.md section 2.1):
 * the damper/sustain pedal lifts every damper for as long as it's held, so a
 * note keeps ringing past its own note-off if the pedal is down at that
 * moment -- it only actually starts releasing once the pedal comes back up
 * (or never, if the pedal is never released; callers should clamp with
 * `MAX_PEDAL_HANG_SECONDS` or their own cap). Pure function, no AudioContext
 * needed, so it's directly unit-testable.
 */
export function resolveSustainReleaseTime(pedalEvents: PedalEvent[], channel: number, noteOffTime: number): number {
  const channelEvents = pedalEvents.filter((event) => event.channel === channel);

  let pedalDownAtNoteOff = false;
  for (const event of channelEvents) {
    if (event.start <= noteOffTime) pedalDownAtNoteOff = event.down;
    else break;
  }

  if (!pedalDownAtNoteOff) return noteOffTime;

  const nextRelease = channelEvents.find((event) => event.start > noteOffTime && !event.down);
  return nextRelease ? nextRelease.start : noteOffTime + MAX_PEDAL_HANG_SECONDS;
}

/** Bass / tenor-mid / treble split and per-register synthesis profile. MIDI
 * note 48 = C3, note 72 = C5 -- rough, representative breakpoints (see
 * docs/piano-acoustics-research.md section 4.1 for the real string-count
 * transitions this approximates; a production version would want the real
 * per-key table for a specific instrument, not a 3-bucket split). */
export interface PianoRegisterProfile {
  /** Seconds for the note to decay naturally once actually released (pedal
   * up, or pedal was never down). Longer in the bass, much shorter in the
   * treble -- real, well-documented piano behavior (section 4.1). */
  naturalDecaySeconds: number;
  /** How many physical strings this register's notes normally have, used
   * only to decide how many slightly-detuned unison oscillators to add. */
  unisonStrings: 1 | 2 | 3;
  /** Cents of detune between unison strings (beating/chorus character). */
  unisonDetuneCents: number;
  /** Fletcher's stiff-string inharmonicity coefficient B in
   * f_n = n * f0 * sqrt(1 + B*n^2) -- larger for the stiffer, shorter
   * treble strings, smaller for the long wound bass strings (section 4.2). */
  inharmonicityCoefficient: number;
  /** Relative gain of each harmonic partial (ratio 1 = fundamental) at
   * moderate velocity, before the velocity/brightness adjustment below. */
  partials: { ratio: number; gain: number }[];
}

const BASS_PROFILE: PianoRegisterProfile = {
  naturalDecaySeconds: 6.5,
  unisonStrings: 1,
  unisonDetuneCents: 1.5,
  inharmonicityCoefficient: 0.00015,
  partials: [
    { ratio: 1, gain: 1 },
    { ratio: 2, gain: 0.85 },
    { ratio: 3, gain: 0.55 },
    { ratio: 4, gain: 0.3 },
  ],
};

const MID_PROFILE: PianoRegisterProfile = {
  naturalDecaySeconds: 3.2,
  unisonStrings: 3,
  unisonDetuneCents: 3,
  inharmonicityCoefficient: 0.0006,
  partials: [
    { ratio: 1, gain: 1 },
    { ratio: 2, gain: 0.6 },
    { ratio: 3, gain: 0.3 },
  ],
};

const TREBLE_PROFILE: PianoRegisterProfile = {
  naturalDecaySeconds: 1.1,
  unisonStrings: 3,
  unisonDetuneCents: 5,
  inharmonicityCoefficient: 0.0022,
  partials: [
    { ratio: 1, gain: 1 },
    { ratio: 2, gain: 0.35 },
  ],
};

/** MIDI note breakpoints for the bass/mid/treble split (roughly C3 and C5). */
const BASS_TOP_NOTE = 47;
const MID_TOP_NOTE = 71;

/** Resolves the bass/tenor-mid/treble register profile for a MIDI note
 * number. See `PianoRegisterProfile` docs and
 * docs/piano-acoustics-research.md section 4 for the acoustic grounding and
 * explicit caveats about this being a 3-bucket approximation. */
export function getPianoRegisterProfile(note: number): PianoRegisterProfile {
  if (note <= BASS_TOP_NOTE) return BASS_PROFILE;
  if (note <= MID_TOP_NOTE) return MID_PROFILE;
  return TREBLE_PROFILE;
}

/**
 * Harder hammer strikes excite more energy in the upper partials, not just
 * more overall loudness (docs/piano-acoustics-research.md section 3,
 * Fletcher 1992/1999; Askenfelt & Jansson 1993). Returns a 0..1 brightness
 * coefficient from a 0-127 MIDI velocity, used to scale upper-partial gain
 * independently of the note's overall gain.
 */
export function velocityToBrightness(velocity: number): number {
  return Math.max(0, Math.min(1, (velocity - 20) / 100));
}

/** Fletcher's stiff-string stretched-partial frequency:
 * f_n = n * f0 * sqrt(1 + B*n^2) (docs/piano-acoustics-research.md section 4.2). */
export function stretchedPartialFrequencyHz(fundamentalHz: number, partialRatio: number, inharmonicityCoefficient: number): number {
  return partialRatio * fundamentalHz * Math.sqrt(1 + inharmonicityCoefficient * partialRatio * partialRatio);
}

/** One oscillator+gain pair the voice created for a single harmonic
 * partial or unison string, kept so a caller/test can inspect it. */
export interface PianoVoiceOscillator {
  oscillator: OscillatorNodeLike;
  gain: GainNodeLike;
  partialRatio: number;
  detuneCents: number;
}

/** Everything `schedulePianoVoice()` built and scheduled for one note. */
export interface ScheduledPianoVoice {
  event: NoteEvent;
  registerProfile: PianoRegisterProfile;
  startTime: number;
  /** The note's own note-off time -- when the key was released. */
  noteOffTime: number;
  /** When the note actually starts releasing: equal to `noteOffTime` unless
   * the sustain pedal was down at note-off, in which case it's the later
   * pedal-up time (or `noteOffTime + MAX_PEDAL_HANG_SECONDS` if the pedal
   * never comes back up) -- this is the field that proves sustain-pedal
   * behavior differs from plain note-off. */
  releaseStartTime: number;
  /** When the oscillators are actually stopped (after the release tail). */
  stopTime: number;
  oscillators: PianoVoiceOscillator[];
  noteGain: GainNodeLike;
  /** The hammer-strike transient's own source/filter/gain nodes, or null
   * if the audio context doesn't support buffer sources (defensive --
   * every real/mock `AudioContextLike` used by this package does). */
  hammerTransient: HammerTransient | null;
}

/** A short, bright noise burst at note-on modeling the hammer-felt
 * striking the string -- real piano attacks are a percussive click, not a
 * pure tone fading in (docs/piano-acoustics-research.md section 3: a
 * harder/shorter hammer contact excites more high-frequency energy).
 * Implemented as filtered white noise (not a sample) through a highpass
 * filter whose cutoff and level both rise with hammer velocity. */
export interface HammerTransient {
  noiseSource: AudioBufferSourceNodeLike;
  filter: BiquadFilterNodeLike;
  gain: GainNodeLike;
  /** Seconds: how long the noise burst itself lasts (short -- a click,
   * not a sustained hiss). */
  durationSeconds: number;
  /** Highpass cutoff actually used, Hz (brighter for harder strikes and
   * for the treble register, matching the bell-like high-partial energy
   * of real hammer strikes -- see research doc section 3/4.2). */
  cutoffHz: number;
}

const HAMMER_TRANSIENT_DURATION_SECONDS = 0.02;
/** Base highpass cutoff for a soft strike; velocity pushes this higher. */
const HAMMER_CUTOFF_BASE_HZ = 1800;
const HAMMER_CUTOFF_VELOCITY_RANGE_HZ = 4500;

/**
 * Builds and schedules the hammer-strike noise transient for one note:
 * a short white-noise burst, highpass-filtered (cutoff rises with
 * velocity/brightness so harder strikes sound brighter, not just louder),
 * with its own fast-decaying gain envelope, mixed into `destination`
 * alongside the note's harmonic partials. Returns null only if the
 * context can't build buffer sources (never true for a real or mock
 * `AudioContextLike` in this package, but kept defensive).
 */
/** A worn-through/missing hammer felt strikes more like bare wood (or a
 * mallet on a drumhead) than a padded hammer: shorter contact time, more
 * high-frequency energy, and a distinct low-frequency "clack/thud" from
 * the harder wood-on-string impact that a felt-covered hammer damps out
 * (Fletcher 1999, hammer-felt compliance/contact-time discussion; see
 * docs/tuning-fault-research.md section 3.4). `missingFelt` brightens the
 * existing noise transient (higher highpass cutoff, more gain) and adds a
 * second, short lowpass-filtered "thud" burst the normal hammer doesn't
 * have -- this is a timbre effect only, no pitch change. */
const MISSING_FELT_CUTOFF_BONUS_HZ = 2200;
const MISSING_FELT_GAIN_MULTIPLIER = 1.6;
const THUD_DURATION_SECONDS = 0.035;
const THUD_CUTOFF_HZ = 220;

function scheduleHammerTransient(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  velocity: number,
  brightness: number,
  missingFelt = false
): HammerTransient | null {
  if (typeof audioContext.createBufferSource !== 'function' || typeof audioContext.createBuffer !== 'function') {
    return null;
  }

  const sampleRate = audioContext.sampleRate || 44100;
  const length = Math.max(1, Math.round(HAMMER_TRANSIENT_DURATION_SECONDS * sampleRate));
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }

  const noiseSource = audioContext.createBufferSource();
  noiseSource.buffer = buffer;

  const filter = audioContext.createBiquadFilter();
  filter.type = 'highpass';
  const cutoffHz = HAMMER_CUTOFF_BASE_HZ + brightness * HAMMER_CUTOFF_VELOCITY_RANGE_HZ + (missingFelt ? MISSING_FELT_CUTOFF_BONUS_HZ : 0);
  filter.frequency.setValueAtTime(cutoffHz, startTime);
  filter.Q.setValueAtTime(0.7, startTime);

  const gain = audioContext.createGain();
  // Harder strikes get a louder, not just brighter, transient click --
  // scaled by velocity directly (0.08..1, same clamp shape as the note's
  // overall velocityGain) so pp strikes barely click and ff strikes snap.
  const velocityGain = Math.max(0.08, Math.min(1, velocity / 110));
  const peakGain = PIANO_VOICE_LEVEL * (0.06 + 0.16 * velocityGain) * (missingFelt ? MISSING_FELT_GAIN_MULTIPLIER : 1);
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + HAMMER_TRANSIENT_DURATION_SECONDS);

  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);

  noiseSource.start(startTime);
  noiseSource.stop(startTime + HAMMER_TRANSIENT_DURATION_SECONDS + 0.01);

  if (missingFelt) {
    scheduleHammerThud(audioContext, destination, startTime, velocityGain);
  }

  return { noiseSource, filter, gain, durationSeconds: HAMMER_TRANSIENT_DURATION_SECONDS, cutoffHz };
}

/** The low, bare-wood "thud" component of a missing-felt hammer strike --
 * a short lowpassed noise burst layered under the (now brighter) main
 * transient, distinct from it so the fault is audible as an extra
 * percussive knock, not just a brightness change. Returns nothing (fire-
 * and-forget, like the main transient's own buffer source) since callers
 * only need `scheduleHammerTransient()`'s main return value to inspect. */
function scheduleHammerThud(audioContext: AudioContextLike, destination: AudioNodeLike, startTime: number, velocityGain: number): void {
  const sampleRate = audioContext.sampleRate || 44100;
  const length = Math.max(1, Math.round(THUD_DURATION_SECONDS * sampleRate));
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }

  const noiseSource = audioContext.createBufferSource();
  noiseSource.buffer = buffer;

  const filter = audioContext.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(THUD_CUTOFF_HZ, startTime);
  filter.Q.setValueAtTime(0.9, startTime);

  const gain = audioContext.createGain();
  const peakGain = PIANO_VOICE_LEVEL * (0.1 + 0.18 * velocityGain);
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + THUD_DURATION_SECONDS);

  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);

  noiseSource.start(startTime);
  noiseSource.stop(startTime + THUD_DURATION_SECONDS + 0.01);
}

export interface SchedulePianoVoiceOptions {
  /** CC64 transitions for this note's channel (e.g. from
   * `extractSustainPedalEvents()`). Omit/empty to ignore the pedal
   * entirely, which reduces to note-off-ends-the-note, same as
   * `scheduleSong()`. */
  pedalEvents?: PedalEvent[];
  /** Overrides the resolved register profile (mainly for tests). */
  registerProfile?: PianoRegisterProfile;
  /** Player-level mistuning configuration (see `tuning-profile.ts`).
   * Omitted/undefined is exactly today's behavior: A440, no faults. This
   * composes with (never replaces) the register profile's own physical
   * inharmonicity/unison-string model above. */
  tuningProfile?: TuningProfile;
  /** Where the note's output (partials and hammer transient) is connected.
   * Defaults to `audioContext.destination`. */
  destination?: AudioNodeLike;
}

/**
 * Schedules one piano note as several detuned/harmonic oscillators (instead
 * of `scheduleSong()`'s single plain oscillator), with a release that
 * honors the damper/sustain pedal rather than always starting at note-off.
 * Opt-in and additive: does not touch `scheduleSong()`/`AudioContextLike`.
 */
export function schedulePianoVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  options: SchedulePianoVoiceOptions = {}
): ScheduledPianoVoice {
  const registerProfile = options.registerProfile ?? getPianoRegisterProfile(event.note);
  const pedalEvents = options.pedalEvents ?? [];

  // `event.start` is an absolute time computed once, up front, by the
  // caller (e.g. `scheduleSong()`'s single `startAt` snapshot plus this
  // note's own song-relative offset) -- but `schedulePianoVoice()` itself
  // is not cheap (several oscillators, gain nodes, and a noise buffer
  // built/filled sample-by-sample for the hammer transient), and a real
  // song schedules every one of its notes synchronously in one JS loop.
  // If that loop's own real wall-clock cost pushes past a note's
  // `event.start` before this function actually gets to it (many notes,
  // a slow device, GC pressure), `event.start` is already in the past by
  // the time `oscillator.start(startTime)` below runs. Per the Web Audio
  // spec, a past `start()`/`stop()` time is clamped to `currentTime` --
  // and because the old code derived `stopTime` from the *original*,
  // already-stale `event.start`-based `noteOffTime`, a sufficiently-late
  // note got BOTH its start and stop clamped to essentially the same
  // instant, producing a few milliseconds of sound with no thrown error
  // (exactly the previously-reported bug). Clamping `startTime` itself to
  // `audioContext.currentTime` and then deriving every downstream time
  // (`noteOffTime`, `releaseStartTime`, `stopTime`) from *that* clamped
  // value -- instead of from the stale `event.start` -- means a late note
  // starts a little later than requested (unavoidable once scheduling has
  // genuinely fallen behind) but always keeps its full intended duration.
  const startTime = Math.max(event.start, audioContext.currentTime);
  const noteOffTime = startTime + event.duration;
  const releaseStartTime = resolveSustainReleaseTime(pedalEvents, event.channel, noteOffTime);
  const stopTime = releaseStartTime + registerProfile.naturalDecaySeconds;

  const tuningProfile = options.tuningProfile;
  // Reference pitch (section 1 of tuning-profile.ts): a global Hz-shifting
  // ratio applied to the whole note BEFORE inharmonic stretch/unison/drift
  // math, exactly like a real piano re-tuned to a different concert-pitch
  // standard -- every partial and every unison string moves together by
  // this ratio, on top of which the per-string/per-register faults below
  // still apply independently.
  const fundamentalHz = midiNoteToFrequencyHz(event.note) * referencePitchRatio(tuningProfile?.referencePitch);
  const brightness = velocityToBrightness(event.velocity);
  const velocityGain = PIANO_VOICE_LEVEL * Math.max(0.08, Math.min(1, event.velocity / 110));

  // Stretched-octave exaggeration (section 3 of tuning-profile.ts):
  // multiplies the SAME Fletcher `inharmonicityCoefficient` the register
  // profile already supplies, so a mistuned piano's octaves stretch
  // further (or less, or invert) than the physics-only baseline -- not a
  // second, parallel stretch mechanism.
  const effectiveInharmonicityCoefficient = registerProfile.inharmonicityCoefficient * (tuningProfile?.stretchMultiplier ?? 1);

  // Overall bias (register-drift curve + loose/tight wire bias), in cents,
  // evaluated once for this note's MIDI number -- "uneven drift across
  // registers" is register-DEPENDENT, so it's computed from `event.note`,
  // not a flat constant.
  const biasCents = totalBiasCentsForNote(tuningProfile, event.note);
  const biasRatio = centsToRatio(biasCents);

  const hasWobble = wobbleAppliesFor(tuningProfile?.wireTension);
  const wobbleDepthCents = tuningProfile?.wireTension?.wobbleDepthCents ?? 0;
  const wobbleRateHz = tuningProfile?.wireTension?.wobbleRateHz ?? 4;

  const destination = options.destination ?? audioContext.destination;
  const noteGain = audioContext.createGain();
  noteGain.connect(destination);

  const oscillators: PianoVoiceOscillator[] = [];

  // Normalize by this register's total partial-gain weight so a single
  // note's summed partials peak near 1.0 (before the overall velocityGain
  // envelope), not at the raw sum of `partials[].gain` -- which for the
  // bass profile (1 + 0.85 + 0.55 + 0.3 = 2.7) clipped hard on its own,
  // independent of polyphony, the first time this was actually rendered
  // to real audio (see the render script's own normalization comment for
  // the measured clipping this caused before this fix). Also makes
  // loudness consistent across registers that happen to define different
  // partial counts (2 for treble, 4 for bass) -- that was never meant to
  // be a loudness knob.
  const partialGainSum = registerProfile.partials.reduce((sum, partial) => sum + partial.gain, 0);

  for (const partial of registerProfile.partials) {
    // Harder strikes (higher brightness) boost upper partials relative to
    // the fundamental -- the velocity-is-a-timbre-control behavior cited in
    // docs/piano-acoustics-research.md section 3, not just a volume knob.
    const isFundamental = partial.ratio === 1;
    const brightnessWeight = isFundamental ? 1 : 0.4 + 0.6 * brightness;
    const partialGain = (partial.gain * brightnessWeight) / partialGainSum;
    const partialFrequencyHz =
      stretchedPartialFrequencyHz(fundamentalHz, partial.ratio, effectiveInharmonicityCoefficient) * biasRatio;

    // Missing-string / lost-grip-unison faults (section 3.3 of
    // tuning-profile.ts) only make physical sense on the fundamental --
    // they're about how many/how-aligned the note's own strings are, not
    // about upper harmonic partials, which aren't separate strings.
    const unisonCount = isFundamental ? registerProfile.unisonStrings : 1;
    const unisonPlan = isFundamental
      ? resolveUnisonStringPlan(registerProfile, unisonCount, tuningProfile?.unisonFault)
      : [{ originalIndex: 0, detuneCents: 0 }];
    const soundingStringCount = unisonPlan.length;

    for (const { detuneCents } of unisonPlan) {
      const detunedFrequencyHz = partialFrequencyHz * Math.pow(2, detuneCents / 1200);

      const oscillator = audioContext.createOscillator();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(detunedFrequencyHz, startTime);

      // Very loose wire: the pin keeps creeping/slipping rather than
      // holding still, so the fundamental's own pitch audibly wanders
      // within the note. Approximated with a handful of linear ramps
      // across the note's held duration (a simple, cheap substitute for a
      // true LFO, which `AudioParamLike` doesn't expose) alternating the
      // frequency by +/-wobbleDepthCents around its resolved value --
      // audible as a slow waver, not a tone.
      if (isFundamental && hasWobble) {
        const wobbleRatioUp = Math.pow(2, wobbleDepthCents / 1200);
        const wobbleRatioDown = Math.pow(2, -wobbleDepthCents / 1200);
        const cycleSeconds = 1 / Math.max(0.5, wobbleRateHz);
        const heldSeconds = Math.max(0, releaseStartTime - startTime);
        const steps = Math.max(1, Math.min(40, Math.floor(heldSeconds / (cycleSeconds / 2))));
        for (let step = 1; step <= steps; step += 1) {
          const t = startTime + step * (cycleSeconds / 2);
          if (t >= stopTime) break;
          const ratio = step % 2 === 1 ? wobbleRatioUp : wobbleRatioDown;
          oscillator.frequency.linearRampToValueAtTime(detunedFrequencyHz * ratio, t);
        }
      }

      const partialGainNode = audioContext.createGain();
      partialGainNode.gain.setValueAtTime(partialGain / soundingStringCount, startTime);
      oscillator.connect(partialGainNode);
      partialGainNode.connect(noteGain);

      oscillator.start(startTime);
      oscillator.stop(stopTime + 0.02);

      oscillators.push({ oscillator, gain: partialGainNode, partialRatio: partial.ratio, detuneCents });
    }
  }

  // Overall envelope: attack, hold through (at least) the note's own
  // duration, then release starting at the *resolved* release time (which
  // moves later than note-off whenever the sustain pedal is held) and decay
  // over the register's natural decay time instead of a fixed short tail.
  noteGain.gain.setValueAtTime(0.0001, startTime);
  noteGain.gain.linearRampToValueAtTime(velocityGain, startTime + MIN_ATTACK_SECONDS);
  noteGain.gain.setValueAtTime(velocityGain, Math.max(startTime + MIN_ATTACK_SECONDS, releaseStartTime));
  noteGain.gain.exponentialRampToValueAtTime(0.0001, stopTime);

  const hammerTransient = scheduleHammerTransient(
    audioContext,
    destination,
    startTime,
    event.velocity,
    brightness,
    tuningProfile?.hammerFelt?.missingFelt ?? false
  );

  return { event, registerProfile, startTime, noteOffTime, releaseStartTime, stopTime, oscillators, noteGain, hammerTransient };
}

export interface SchedulePianoSongOptions {
  /** Restrict to one MIDI channel; omit to schedule every channel's notes
   * (each channel's CC64 events are resolved independently). */
  channel?: number;
  startAt?: number;
  /** Per-track tuning profile (see `tuning-profile.ts`) -- the same
   * `.mid` file's piano track can be rendered pristine or badly out of
   * tune purely by what's set here, keyed by `NoteEvent.trackIndex`.
   * Notes whose track has no entry use `tuningProfileDefault` (or
   * undefined/pristine if that's also omitted). */
  tuningProfileByTrack?: Record<number, TuningProfile>;
  /** Fallback tuning profile for any track not present in
   * `tuningProfileByTrack`. */
  tuningProfileDefault?: TuningProfile;
  /** Where every note's output is connected; `audioContext.destination`
   * when omitted. */
  destination?: AudioNodeLike;
}

/**
 * Convenience wrapper: schedules every note in a `ParsedSong` with
 * `schedulePianoVoice()`, resolving each channel's CC64 sustain-pedal
 * events once up front. Additive alongside `scheduleSong()` -- callers
 * choose one or the other per use case; nothing here is called by
 * `scheduleSong()` or exported as a replacement for it.
 */
export function schedulePianoSong(
  audioContext: AudioContextLike,
  song: ParsedSong,
  options: SchedulePianoSongOptions = {}
): ScheduledPianoVoice[] {
  const startAt = options.startAt ?? audioContext.currentTime;
  const pedalEventsByChannel = new Map<number, PedalEvent[]>();

  const events = options.channel === undefined ? song.events : song.events.filter((event) => event.channel === options.channel);

  const voices: ScheduledPianoVoice[] = [];
  for (const event of events) {
    if (!pedalEventsByChannel.has(event.channel)) {
      const shiftedPedalEvents = extractSustainPedalEvents(song, event.channel).map((pedal) => ({ ...pedal, start: pedal.start + startAt }));
      pedalEventsByChannel.set(event.channel, shiftedPedalEvents);
    }
    const shiftedEvent: NoteEvent = { ...event, start: event.start + startAt };
    const tuningProfile = options.tuningProfileByTrack?.[event.trackIndex] ?? options.tuningProfileDefault;
    voices.push(
      schedulePianoVoice(audioContext, shiftedEvent, { pedalEvents: pedalEventsByChannel.get(event.channel), tuningProfile, destination: options.destination })
    );
  }
  return voices;
}

export type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
};
export type { TuningProfile } from './tuning-profile.ts';
