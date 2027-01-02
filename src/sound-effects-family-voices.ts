/**
 * GM Sound Effects family, GM programs 120-127 (0-indexed): Guitar Fret
 * Noise, Breath Noise, Seashore, Bird Tweet, Telephone Ring, Helicopter,
 * Applause, Gunshot.
 *
 * Per `docs/families/sound-effects.md` (pre-existing research notes,
 * unchanged by this file): this is the hardest GM family to justify as
 * "real instruments" -- none of these eight programs has a fundamental-
 * plus-harmonics pitched-oscillator structure. This module is explicit,
 * in both these comments and `docs/sound-effects-family-research.md`,
 * about which programs are genuinely pitched/periodic (Bird Tweet,
 * Telephone Ring) vs. which are pure noise-based Foley techniques with
 * NO legitimate oscillator model (Seashore, Applause, Gunshot, Guitar
 * Fret Noise, Breath Noise, Helicopter) -- every one of the eight still
 * gets a genuine, named noise/synthesis technique rather than a flat
 * oscillator standing in for something it physically isn't.
 *
 * Deliberately additive: does not modify `engine.ts`, `drum-kit-
 * voice.ts`, `synth-electronic-voice.ts`, or any other existing file. A
 * caller wires `SOUND_EFFECTS_FAMILY_VOICES` into `instrument-family-
 * voices.ts`'s registry with one line.
 */
import type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
  ScheduledVoice,
} from './engine.ts';
import { midiNoteToFrequencyHz } from './pitch.ts';
import type { NoteEvent, PlaybackAssignment } from './types.ts';
import type { InstrumentFamilyVoiceContext, InstrumentFamilyVoiceHandler } from './instrument-family-voices.ts';

export const GUITAR_FRET_NOISE_PROGRAM = 120;
export const BREATH_NOISE_PROGRAM = 121;
export const SEASHORE_PROGRAM = 122;
export const BIRD_TWEET_PROGRAM = 123;
export const TELEPHONE_RING_PROGRAM = 124;
export const HELICOPTER_PROGRAM = 125;
export const APPLAUSE_PROGRAM = 126;
export const GUNSHOT_PROGRAM = 127;

const SILENCE_FLOOR = 0.0001;
const MIN_ATTACK_SECONDS = 0.002;

/** Per-note full-scale output fraction at full velocity -- same un-
 * measured-demo-piece caveat every other family states plainly. */
export const SOUND_EFFECTS_VOICE_LEVEL = 0.2;

function velocityGain(velocity: number): number {
  return Math.max(0.12, Math.min(1, velocity / 110));
}

function fillWhiteNoiseBuffer(audioContext: AudioContextLike, durationSeconds: number) {
  const sampleRate = audioContext.sampleRate || 44100;
  const length = Math.max(1, Math.round(durationSeconds * sampleRate));
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}

/** Brown/red noise (integrated white noise, normalized): the standard,
 * well-documented technique for a darker, surf-like noise texture than
 * plain white noise -- random-walk integration concentrates energy at
 * low frequencies (a 1/f^2 power spectrum) the way real ocean-wave
 * broadband noise is dominated by its low end, far more than a flat-
 * spectrum white-noise burst would be (docs/sound-effects-family-
 * research.md section 3, citing the standard DSP "random walk ->
 * brownian/red noise" derivation). Normalized back into [-1, 1] after
 * integration so it behaves like any other noise buffer downstream.
 */
function fillBrownNoiseBuffer(audioContext: AudioContextLike, durationSeconds: number) {
  const sampleRate = audioContext.sampleRate || 44100;
  const length = Math.max(1, Math.round(durationSeconds * sampleRate));
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  let acc = 0;
  let peak = SILENCE_FLOOR;
  for (let i = 0; i < data.length; i += 1) {
    acc += (Math.random() * 2 - 1) * 0.08;
    acc = Math.max(-1, Math.min(1, acc));
    data[i] = acc;
    peak = Math.max(peak, Math.abs(acc));
  }
  for (let i = 0; i < data.length; i += 1) data[i] = data[i]! / peak;
  return buffer;
}

interface BuiltNoiseBurst {
  source: AudioBufferSourceNodeLike;
  filter: BiquadFilterNodeLike;
  gain: GainNodeLike;
}

function canBuildNoise(audioContext: AudioContextLike): boolean {
  return typeof audioContext.createBufferSource === 'function' && typeof audioContext.createBuffer === 'function';
}

// ---------------------------------------------------------------------
// Guitar Fret Noise (120): filtered noise "scrape" with a short
// upward pitch-glide-like spectral sweep.
// ---------------------------------------------------------------------

/**
 * A guitarist's fret/finger-slide squeak is a short burst of broadband
 * contact noise whose perceived pitch glides as the finger moves along
 * the string -- the real excitation is the same broadband noise
 * component present in any plucked-string attack transient
 * (`plucked-string-voice.ts`'s pluck-noise burst, off-limits to import
 * directly here since that file belongs to a sibling subagent's scope,
 * so this reimplements the same *technique*: a filtered noise burst,
 * not a pitched tone), with a bandpass filter's center frequency swept
 * upward across the burst to stand in for the slide's changing contact
 * point -- a real, standard "spectral sweep on noise" sound-design
 * device for simulating a scrape (docs/sound-effects-family-research.md
 * section 1).
 */
export interface GuitarFretNoiseProfile {
  durationSeconds: number;
  startHz: number;
  endHz: number;
}

export const GUITAR_FRET_NOISE_PROFILE: GuitarFretNoiseProfile = {
  durationSeconds: 0.22,
  startHz: 600,
  endHz: 3200,
};

function scheduleGuitarFretNoiseVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: GuitarFretNoiseProfile = GUITAR_FRET_NOISE_PROFILE,
  options: { destination?: AudioNodeLike } = {}
): ScheduledVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const destination = options.destination ?? audioContext.destination;
  // A narrow bandpass sweep (matching the real scrape's thin, whistly
  // character) passes only a fraction of the underlying white-noise
  // burst's energy through -- boosted here relative to this family's
  // other noise voices so the AUDIBLE scrape is still clearly present
  // rather than buried under the narrow-band filter's own attenuation.
  const peak = SOUND_EFFECTS_VOICE_LEVEL * velocityGain(event.velocity) * 2.2;
  const stopTime = startTime + profile.durationSeconds;

  if (canBuildNoise(audioContext)) {
    const source = audioContext.createBufferSource();
    source.buffer = fillWhiteNoiseBuffer(audioContext, profile.durationSeconds);

    const filter = audioContext.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(3, startTime);
    filter.frequency.setValueAtTime(profile.startHz, startTime);
    filter.frequency.linearRampToValueAtTime(profile.endHz, stopTime);

    const gain = audioContext.createGain();
    gain.gain.setValueAtTime(SILENCE_FLOOR, startTime);
    gain.gain.linearRampToValueAtTime(peak, startTime + MIN_ATTACK_SECONDS);
    gain.gain.exponentialRampToValueAtTime(SILENCE_FLOOR, stopTime);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(destination);
    source.start(startTime);
    source.stop(stopTime + 0.01);
  }

  return { event, startTime, stopTime: stopTime + 0.02, assignment: { mode: 'silent' }, source: null };
}

// ---------------------------------------------------------------------
// Breath Noise (121): gentle filtered noise, formant-ish mid-band peak
// ---------------------------------------------------------------------

/**
 * Audible breath on a wind instrument is broadband air-turbulence
 * noise shaped by the player's vocal tract/instrument bore -- the same
 * "chiff" noise-burst concept `synth-electronic-voice.ts`'s
 * `noiseBurstAttack` already uses for Lead 4 (chiff), but here it is
 * the ENTIRE sound (a gentle, longer attack/decay envelope rather than
 * a quick transient riding under a sustained tone) with an added mid-
 * frequency peaking-filter "formant" standing in for the vocal-tract/
 * bore resonance real breath noise is colored by
 * (docs/sound-effects-family-research.md section 2).
 */
export interface BreathNoiseProfile {
  attackSeconds: number;
  decaySeconds: number;
  lowpassHz: number;
  formantHz: number;
  formantQ: number;
  formantGainDb: number;
}

export const BREATH_NOISE_PROFILE: BreathNoiseProfile = {
  attackSeconds: 0.08,
  decaySeconds: 0.35,
  lowpassHz: 3500,
  formantHz: 900,
  formantQ: 2.5,
  formantGainDb: 6,
};

function scheduleBreathNoiseVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: BreathNoiseProfile = BREATH_NOISE_PROFILE,
  options: { destination?: AudioNodeLike } = {}
): ScheduledVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const destination = options.destination ?? audioContext.destination;
  const duration = Math.max(profile.attackSeconds + profile.decaySeconds, event.duration);
  const peak = SOUND_EFFECTS_VOICE_LEVEL * velocityGain(event.velocity) * 0.7;
  const stopTime = startTime + duration;

  if (canBuildNoise(audioContext)) {
    const source = audioContext.createBufferSource();
    source.buffer = fillWhiteNoiseBuffer(audioContext, duration);

    const lowpass = audioContext.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(profile.lowpassHz, startTime);
    lowpass.Q.setValueAtTime(0.7, startTime);

    const formant = audioContext.createBiquadFilter();
    formant.type = 'peaking';
    formant.frequency.setValueAtTime(profile.formantHz, startTime);
    formant.Q.setValueAtTime(profile.formantQ, startTime);
    formant.gain.setValueAtTime(profile.formantGainDb, startTime);

    const gain = audioContext.createGain();
    gain.gain.setValueAtTime(SILENCE_FLOOR, startTime);
    gain.gain.linearRampToValueAtTime(peak, startTime + profile.attackSeconds);
    gain.gain.exponentialRampToValueAtTime(SILENCE_FLOOR, stopTime);

    source.connect(lowpass);
    lowpass.connect(formant);
    formant.connect(gain);
    gain.connect(destination);
    source.start(startTime);
    source.stop(stopTime + 0.02);
  }

  return { event, startTime, stopTime: stopTime + 0.02, assignment: { mode: 'silent' }, source: null };
}

// ---------------------------------------------------------------------
// Seashore (122): filtered brown/pink-ish noise, slow wave-like swell
// ---------------------------------------------------------------------

/**
 * Ocean/surf noise synthesis is a real, well-documented technique:
 * heavily low-weighted (brown/pink) broadband noise, slowly amplitude-
 * modulated to mimic the rise-and-fall of successive waves
 * (docs/sound-effects-family-research.md section 3). The slow swell is
 * approximated as a handful of `linearRampToValueAtTime` points (same
 * "ramps approximate an LFO" device `calliope-voice.ts`/`mallet-
 * percussion-voice.ts`'s tremolo already use, since `AudioParamLike`
 * has no native LFO node), cycling at roughly one wave every 2-3
 * seconds, scaled to this note's own duration.
 */
export interface SeashoreProfile {
  lowpassHz: number;
  waveCycleSeconds: number;
  swellDepth: number;
}

export const SEASHORE_PROFILE: SeashoreProfile = {
  lowpassHz: 1800,
  waveCycleSeconds: 2.4,
  swellDepth: 0.55,
};

function scheduleSeashoreVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: SeashoreProfile = SEASHORE_PROFILE,
  options: { destination?: AudioNodeLike } = {}
): ScheduledVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const destination = options.destination ?? audioContext.destination;
  const duration = Math.max(1.2, event.duration);
  const peak = SOUND_EFFECTS_VOICE_LEVEL * velocityGain(event.velocity) * 0.7;
  const stopTime = startTime + duration;

  if (canBuildNoise(audioContext)) {
    const source = audioContext.createBufferSource();
    source.buffer = fillBrownNoiseBuffer(audioContext, duration);

    const lowpass = audioContext.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(profile.lowpassHz, startTime);
    lowpass.Q.setValueAtTime(0.7, startTime);

    const gain = audioContext.createGain();
    gain.gain.setValueAtTime(SILENCE_FLOOR, startTime);
    gain.gain.linearRampToValueAtTime(peak, startTime + 0.3);

    const halfCycle = profile.waveCycleSeconds / 2;
    let t = startTime + 0.3;
    let low = false;
    while (t < stopTime) {
      t += halfCycle;
      const target = low ? peak : peak * (1 - profile.swellDepth);
      gain.gain.linearRampToValueAtTime(target, Math.min(t, stopTime));
      low = !low;
    }
    gain.gain.linearRampToValueAtTime(SILENCE_FLOOR, stopTime);

    source.connect(lowpass);
    lowpass.connect(gain);
    gain.connect(destination);
    source.start(startTime);
    source.stop(stopTime + 0.02);
  }

  return { event, startTime, stopTime: stopTime + 0.02, assignment: { mode: 'silent' }, source: null };
}

// ---------------------------------------------------------------------
// Bird Tweet (123): fast frequency-modulated sine chirps
// ---------------------------------------------------------------------

/**
 * Real birdsong is characteristically a series of very fast frequency
 * sweeps -- bioacoustics spectrograms of most songbird calls show
 * rapid upward or downward FM glides lasting tens of milliseconds, very
 * different from a sustained musical tone (docs/sound-effects-family-
 * research.md section 4). Modeled as 2-4 short sine-oscillator chirps
 * scattered across the note, each with its own fast
 * `exponentialRampToValueAtTime` frequency sweep -- genuinely pitched
 * (unlike every other program in this family), so `event.note` sets the
 * chirp register.
 */
export interface BirdTweetProfile {
  chirpCount: number;
  chirpDurationSeconds: number;
  sweepRatio: number;
}

export const BIRD_TWEET_PROFILE: BirdTweetProfile = {
  chirpCount: 3,
  chirpDurationSeconds: 0.09,
  sweepRatio: 1.8,
};

function scheduleBirdTweetVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: BirdTweetProfile = BIRD_TWEET_PROFILE,
  options: { destination?: AudioNodeLike } = {}
): ScheduledVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const destination = options.destination ?? audioContext.destination;
  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const peak = SOUND_EFFECTS_VOICE_LEVEL * velocityGain(event.velocity);
  const noteDuration = Math.max(profile.chirpDurationSeconds * profile.chirpCount * 1.4, event.duration);
  const span = Math.max(0.05, noteDuration - profile.chirpDurationSeconds);

  let stopTime = startTime + profile.chirpDurationSeconds;
  for (let i = 0; i < profile.chirpCount; i += 1) {
    const chirpStart = startTime + (span * i) / Math.max(1, profile.chirpCount - 1 || 1);
    const chirpStop = chirpStart + profile.chirpDurationSeconds;
    stopTime = Math.max(stopTime, chirpStop);

    const oscillator = audioContext.createOscillator();
    oscillator.type = 'sine';
    const sweepUp = i % 2 === 0;
    const low = fundamentalHz;
    const high = fundamentalHz * profile.sweepRatio;
    oscillator.frequency.setValueAtTime(sweepUp ? low : high, chirpStart);
    oscillator.frequency.exponentialRampToValueAtTime(sweepUp ? high : low, chirpStop);

    const gain = audioContext.createGain();
    gain.gain.setValueAtTime(SILENCE_FLOOR, chirpStart);
    gain.gain.linearRampToValueAtTime(peak, chirpStart + profile.chirpDurationSeconds * 0.2);
    gain.gain.exponentialRampToValueAtTime(SILENCE_FLOOR, chirpStop);

    oscillator.connect(gain);
    gain.connect(destination);
    oscillator.start(chirpStart);
    oscillator.stop(chirpStop + 0.02);
  }

  return { event, startTime, stopTime: stopTime + 0.02, assignment: { mode: 'silent' }, source: null };
}

// ---------------------------------------------------------------------
// Telephone Ring (124): two-tone dual-sine ringing tone, gated cadence
// ---------------------------------------------------------------------

/**
 * The classic North American telephone ringing tone is a well-
 * documented, specific signal: two sine tones at 440Hz and 480Hz summed
 * together, gated on and off in a 2-seconds-on / 4-seconds-off cadence
 * (ANSI/Telcordia US network "ringback"/ringing-tone convention --
 * see e.g. ITU-T E.180/E.182 supplementary tone specs and the long-
 * standing North American 440+480Hz / 2s-on-4s-off ringing-signal
 * convention documented across telecom engineering references)
 * (docs/sound-effects-family-research.md section 5, which states this
 * convention plainly rather than inventing numbers). `event.note`'s
 * pitch is NOT used here -- the real ringing tone's two frequencies are
 * fixed by the telecom convention itself, not by the MIDI note played,
 * the one honest exception to this family's otherwise-pitched voices.
 */
export interface TelephoneRingProfile {
  toneHzLow: number;
  toneHzHigh: number;
  onSeconds: number;
  offSeconds: number;
}

export const TELEPHONE_RING_PROFILE: TelephoneRingProfile = {
  toneHzLow: 440,
  toneHzHigh: 480,
  onSeconds: 2.0,
  offSeconds: 4.0,
};

function scheduleTelephoneRingVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: TelephoneRingProfile = TELEPHONE_RING_PROFILE,
  options: { destination?: AudioNodeLike } = {}
): ScheduledVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const destination = options.destination ?? audioContext.destination;
  const peak = SOUND_EFFECTS_VOICE_LEVEL * velocityGain(event.velocity) * 0.5;
  const cycleSeconds = profile.onSeconds + profile.offSeconds;
  // At least one full "on" burst, scaled up to the note's own requested
  // duration if it spans more than one cadence cycle.
  const totalDuration = Math.max(profile.onSeconds, event.duration);
  const stopTime = startTime + totalDuration + 0.05;

  const gain = audioContext.createGain();
  gain.gain.setValueAtTime(SILENCE_FLOOR, startTime);
  let t = startTime;
  while (t < stopTime) {
    const onStart = t;
    const onEnd = Math.min(onStart + profile.onSeconds, stopTime);
    gain.gain.setValueAtTime(peak, onStart);
    gain.gain.setValueAtTime(peak, Math.max(onStart, onEnd - 0.01));
    gain.gain.linearRampToValueAtTime(SILENCE_FLOOR, onEnd);
    t = onStart + cycleSeconds;
  }
  gain.connect(destination);

  for (const toneHz of [profile.toneHzLow, profile.toneHzHigh]) {
    const oscillator = audioContext.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(toneHz, startTime);
    oscillator.connect(gain);
    oscillator.start(startTime);
    oscillator.stop(stopTime + 0.02);
  }

  return { event, startTime, stopTime: stopTime + 0.02, assignment: { mode: 'silent' }, source: null, gainNode: gain };
}

// ---------------------------------------------------------------------
// Helicopter (125): filtered noise with rotor-blade-chop rhythmic AM
// ---------------------------------------------------------------------

/**
 * A helicopter's characteristic "chop" is the acoustic signature of its
 * rotor blades periodically passing through the listener's direction --
 * essentially broadband noise run through a rhythmic tremolo/chopper at
 * the blade-passing rate (a real, standard synthesis approach for
 * helicopter/propeller effects: noise plus periodic amplitude gating,
 * docs/sound-effects-family-research.md section 6). Modeled as lowpass-
 * filtered noise gated by a train of short linear ramps at a
 * representative rotor-passing rate.
 */
export interface HelicopterProfile {
  lowpassHz: number;
  chopRateHz: number;
  chopDepth: number;
}

export const HELICOPTER_PROFILE: HelicopterProfile = {
  lowpassHz: 900,
  chopRateHz: 14,
  chopDepth: 0.75,
};

function scheduleHelicopterVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: HelicopterProfile = HELICOPTER_PROFILE,
  options: { destination?: AudioNodeLike } = {}
): ScheduledVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const destination = options.destination ?? audioContext.destination;
  const duration = Math.max(0.8, event.duration);
  const peak = SOUND_EFFECTS_VOICE_LEVEL * velocityGain(event.velocity);
  const stopTime = startTime + duration;

  if (canBuildNoise(audioContext)) {
    const source = audioContext.createBufferSource();
    source.buffer = fillWhiteNoiseBuffer(audioContext, duration);

    const lowpass = audioContext.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(profile.lowpassHz, startTime);
    lowpass.Q.setValueAtTime(0.8, startTime);

    const gain = audioContext.createGain();
    const chopHalfPeriod = 1 / (2 * Math.max(1, profile.chopRateHz));
    gain.gain.setValueAtTime(peak * (1 - profile.chopDepth), startTime);
    let t = startTime;
    let high = true;
    while (t < stopTime) {
      t += chopHalfPeriod;
      const target = high ? peak : peak * (1 - profile.chopDepth);
      gain.gain.linearRampToValueAtTime(target, Math.min(t, stopTime));
      high = !high;
    }
    gain.gain.linearRampToValueAtTime(SILENCE_FLOOR, stopTime);

    source.connect(lowpass);
    lowpass.connect(gain);
    gain.connect(destination);
    source.start(startTime);
    source.stop(stopTime + 0.02);
  }

  return { event, startTime, stopTime: stopTime + 0.02, assignment: { mode: 'silent' }, source: null };
}

// ---------------------------------------------------------------------
// Applause (126): dense, randomized overlapping noise-burst "claps"
// ---------------------------------------------------------------------

/**
 * Crowd applause is the sum of many individual, independently-timed
 * hand-clap transients -- a real, well-documented granular/stochastic-
 * burst synthesis technique for crowd noise is to layer dozens of
 * short, randomly-timed, randomly-filtered noise clicks rather than one
 * single enveloped burst (docs/sound-effects-family-research.md
 * section 7). Modeled as `clapCount` short highpass noise bursts with
 * randomized onset times and randomized (but bounded) filter cutoffs,
 * densely scattered across the note's duration.
 */
export interface ApplauseProfile {
  clapCount: number;
  clapDurationSeconds: number;
  cutoffHzRange: [number, number];
}

export const APPLAUSE_PROFILE: ApplauseProfile = {
  clapCount: 40,
  clapDurationSeconds: 0.03,
  cutoffHzRange: [2200, 6000],
};

function scheduleApplauseVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: ApplauseProfile = APPLAUSE_PROFILE,
  options: { destination?: AudioNodeLike } = {}
): ScheduledVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const destination = options.destination ?? audioContext.destination;
  const duration = Math.max(0.6, event.duration);
  const peak = SOUND_EFFECTS_VOICE_LEVEL * velocityGain(event.velocity) * 0.5;
  let stopTime = startTime + duration;

  if (canBuildNoise(audioContext)) {
    for (let i = 0; i < profile.clapCount; i += 1) {
      const clapStart = startTime + Math.random() * duration;
      const clapStop = clapStart + profile.clapDurationSeconds;
      stopTime = Math.max(stopTime, clapStop);
      const cutoffHz = profile.cutoffHzRange[0] + Math.random() * (profile.cutoffHzRange[1] - profile.cutoffHzRange[0]);

      const source = audioContext.createBufferSource();
      source.buffer = fillWhiteNoiseBuffer(audioContext, profile.clapDurationSeconds);

      const filter = audioContext.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(cutoffHz, clapStart);
      filter.Q.setValueAtTime(1, clapStart);

      const gain = audioContext.createGain();
      const clapPeak = peak * (0.5 + Math.random() * 0.5);
      gain.gain.setValueAtTime(SILENCE_FLOOR, clapStart);
      gain.gain.linearRampToValueAtTime(clapPeak, clapStart + profile.clapDurationSeconds * 0.15);
      gain.gain.exponentialRampToValueAtTime(SILENCE_FLOOR, clapStop);

      source.connect(filter);
      filter.connect(gain);
      gain.connect(destination);
      source.start(clapStart);
      source.stop(clapStop + 0.01);
    }
  }

  return { event, startTime, stopTime: stopTime + 0.02, assignment: { mode: 'silent' }, source: null };
}

// ---------------------------------------------------------------------
// Gunshot (127): single sharp broadband transient, resonant "crack"
// ---------------------------------------------------------------------

/**
 * A gunshot is a single, very short, very loud broadband noise
 * transient -- an impulsive pressure spike with fast attack and
 * exponential decay, the simplest and most legitimate noise-burst model
 * in this whole family (docs/sound-effects-family-research.md section
 * 8). A short resonant bandpass "crack" formant is layered on top,
 * standing in for the brief resonant ringing a real gunshot's initial
 * shockwave can excite in its surroundings.
 */
export interface GunshotProfile {
  durationSeconds: number;
  lowpassHz: number;
  crackHz: number;
  crackQ: number;
}

export const GUNSHOT_PROFILE: GunshotProfile = {
  durationSeconds: 0.25,
  lowpassHz: 5000,
  crackHz: 1800,
  crackQ: 3,
};

function scheduleGunshotVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: GunshotProfile = GUNSHOT_PROFILE,
  options: { destination?: AudioNodeLike } = {}
): ScheduledVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const destination = options.destination ?? audioContext.destination;
  const peak = SOUND_EFFECTS_VOICE_LEVEL * velocityGain(event.velocity) * 1.3;
  const stopTime = startTime + profile.durationSeconds;

  if (canBuildNoise(audioContext)) {
    const source = audioContext.createBufferSource();
    source.buffer = fillWhiteNoiseBuffer(audioContext, profile.durationSeconds);

    const lowpass = audioContext.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(profile.lowpassHz, startTime);
    lowpass.Q.setValueAtTime(0.7, startTime);

    const crack = audioContext.createBiquadFilter();
    crack.type = 'bandpass';
    crack.frequency.setValueAtTime(profile.crackHz, startTime);
    crack.Q.setValueAtTime(profile.crackQ, startTime);

    const gain = audioContext.createGain();
    // Impulsive: essentially instant attack, fast exponential decay.
    gain.gain.setValueAtTime(peak, startTime);
    gain.gain.exponentialRampToValueAtTime(SILENCE_FLOOR, stopTime);

    source.connect(lowpass);
    lowpass.connect(crack);
    crack.connect(gain);
    gain.connect(destination);
    source.start(startTime);
    source.stop(stopTime + 0.01);
  }

  return { event, startTime, stopTime: stopTime + 0.02, assignment: { mode: 'silent' }, source: null };
}

// ---------------------------------------------------------------------
// Registry wiring
// ---------------------------------------------------------------------

function scheduleAsVoice(event: NoteEvent, assignment: PlaybackAssignment, voice: ScheduledVoice): ScheduledVoice {
  return { ...voice, event, assignment };
}

export const guitarFretNoiseVoice: InstrumentFamilyVoiceHandler = {
  name: 'guitar-fret-noise',
  programRange: [GUITAR_FRET_NOISE_PROGRAM, GUITAR_FRET_NOISE_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    return scheduleAsVoice(event, assignment, scheduleGuitarFretNoiseVoice(audioContext, shiftedEvent, GUITAR_FRET_NOISE_PROFILE, { destination: context.destination }));
  },
};

export const breathNoiseVoice: InstrumentFamilyVoiceHandler = {
  name: 'breath-noise',
  programRange: [BREATH_NOISE_PROGRAM, BREATH_NOISE_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    return scheduleAsVoice(event, assignment, scheduleBreathNoiseVoice(audioContext, shiftedEvent, BREATH_NOISE_PROFILE, { destination: context.destination }));
  },
};

export const seashoreVoice: InstrumentFamilyVoiceHandler = {
  name: 'seashore',
  programRange: [SEASHORE_PROGRAM, SEASHORE_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    return scheduleAsVoice(event, assignment, scheduleSeashoreVoice(audioContext, shiftedEvent, SEASHORE_PROFILE, { destination: context.destination }));
  },
};

export const birdTweetVoice: InstrumentFamilyVoiceHandler = {
  name: 'bird-tweet',
  programRange: [BIRD_TWEET_PROGRAM, BIRD_TWEET_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    return scheduleAsVoice(event, assignment, scheduleBirdTweetVoice(audioContext, shiftedEvent, BIRD_TWEET_PROFILE, { destination: context.destination }));
  },
};

export const telephoneRingVoice: InstrumentFamilyVoiceHandler = {
  name: 'telephone-ring',
  programRange: [TELEPHONE_RING_PROGRAM, TELEPHONE_RING_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    return scheduleAsVoice(event, assignment, scheduleTelephoneRingVoice(audioContext, shiftedEvent, TELEPHONE_RING_PROFILE, { destination: context.destination }));
  },
};

export const helicopterVoice: InstrumentFamilyVoiceHandler = {
  name: 'helicopter',
  programRange: [HELICOPTER_PROGRAM, HELICOPTER_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    return scheduleAsVoice(event, assignment, scheduleHelicopterVoice(audioContext, shiftedEvent, HELICOPTER_PROFILE, { destination: context.destination }));
  },
};

export const applauseVoice: InstrumentFamilyVoiceHandler = {
  name: 'applause',
  programRange: [APPLAUSE_PROGRAM, APPLAUSE_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    return scheduleAsVoice(event, assignment, scheduleApplauseVoice(audioContext, shiftedEvent, APPLAUSE_PROFILE, { destination: context.destination }));
  },
};

export const gunshotVoice: InstrumentFamilyVoiceHandler = {
  name: 'gunshot',
  programRange: [GUNSHOT_PROGRAM, GUNSHOT_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    return scheduleAsVoice(event, assignment, scheduleGunshotVoice(audioContext, shiftedEvent, GUNSHOT_PROFILE, { destination: context.destination }));
  },
};

/** All eight handlers this module adds, in program order. */
export const SOUND_EFFECTS_FAMILY_VOICES: readonly InstrumentFamilyVoiceHandler[] = [
  guitarFretNoiseVoice,
  breathNoiseVoice,
  seashoreVoice,
  birdTweetVoice,
  telephoneRingVoice,
  helicopterVoice,
  applauseVoice,
  gunshotVoice,
];

// Exported for tests/debugging, same convention as other family files.
export {
  scheduleGuitarFretNoiseVoice,
  scheduleBreathNoiseVoice,
  scheduleSeashoreVoice,
  scheduleBirdTweetVoice,
  scheduleTelephoneRingVoice,
  scheduleHelicopterVoice,
  scheduleApplauseVoice,
  scheduleGunshotVoice,
};

export type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
};
