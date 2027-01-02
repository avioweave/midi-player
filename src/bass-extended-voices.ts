/**
 * Bass GM programs 32 (Acoustic Bass), 36-37 (Slap Bass 1/2), and 38-39
 * (Synth Bass 1/2) -- the four programs `guitar-bass-voices.ts`
 * explicitly left out of its Electric Bass slice (see that file's
 * top-of-file docs for why). Kept in its own file rather than appended
 * to `guitar-bass-voices.ts` to avoid two subagents editing that file at
 * once; wired into the registry exclusively through
 * `instrument-family-voices.ts`.
 *
 * Acoustic (upright) Bass reuses the plucked-string model with a lower,
 * longer-ringing profile. Slap Bass layers a percussive thumb-slap
 * transient on top of the same plucked excitation. Synth Bass 1/2 are
 * legitimately electronic: real analog subtractive-synth bass patches
 * (`subtractive-synth-voice.ts`), not a physical string model at all.
 *
 * See `docs/bass-extended-research.md` for citations.
 */
import type { NoteEvent, PlaybackAssignment } from './types.ts';
import type { AudioContextLike, AudioNodeLike, ScheduledVoice } from './engine.ts';
import type { InstrumentFamilyVoiceContext, InstrumentFamilyVoiceHandler } from './instrument-family-voices.ts';
import { schedulePluckedStringVoice, type PluckedStringProfile } from './plucked-string-voice.ts';
import { scheduleSubtractiveSynthVoice, type SubtractiveSynthProfile } from './subtractive-synth-voice.ts';

const ACOUSTIC_BASS_PROGRAM = 32;
const SLAP_BASS_1_PROGRAM = 36;
const SLAP_BASS_2_PROGRAM = 37;
const SYNTH_BASS_1_PROGRAM = 38;
const SYNTH_BASS_2_PROGRAM = 39;

// ---------------------------------------------------------------------
// Acoustic (upright/double) Bass, GM 32
// ---------------------------------------------------------------------

/**
 * Acoustic Bass, GM program 32: the same plucked-string physics as the
 * electric-bass profiles in `guitar-bass-voices.ts`, but with a body
 * resonance restored (an upright bass's large violin-family box DOES
 * radiate string energy acoustically, unlike a solid-body electric --
 * `docs/bass-extended-research.md` section 1, same reasoning
 * `bowed-string-voice.ts`'s contrabass profile uses for its own body
 * resonance), a much lower resonance frequency than any guitar body
 * (consistent with the instrument's much larger box), a soft
 * fingertip-pad pluck (no pick -- low brightness, slow attack, no pluck
 * noise burst), and a long natural decay typical of the thick, low-
 * tension gut/steel strings and large resonant body.
 */
export const ACOUSTIC_BASS_PROFILE: PluckedStringProfile = {
  name: 'acoustic-bass',
  partialCount: 8,
  pluckPositionFraction: 0.28,
  fundamentalDecaySeconds: 3.4,
  decayHarmonicExponent: 1.4,
  bodyResonance: { frequencyHz: 65, q: 1.1, gainDb: 6 },
  brightnessMultiplier: 0.5,
  attackSeconds: 0.012,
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

export const acousticBassVoice: InstrumentFamilyVoiceHandler = {
  name: 'acoustic-bass',
  programRange: [ACOUSTIC_BASS_PROGRAM, ACOUSTIC_BASS_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    return scheduleAsVoice(audioContext, shiftedEvent, assignment, context, ACOUSTIC_BASS_PROFILE);
  },
};

// ---------------------------------------------------------------------
// Slap Bass 1/2, GM 36-37: percussive thumb-slap/pop transient + pluck
// ---------------------------------------------------------------------

/**
 * Slap bass technique strikes the string against the fretboard with the
 * side of the thumb (the "slap", producing a low, broadband percussive
 * thump as the string rattles against the frets/fretboard) and/or yanks
 * a string away from the fretboard and lets it snap back ("pop",
 * producing a brighter, snappier click) -- a genuinely PERCUSSIVE
 * excitation layered on top of the normal string pluck, not just a
 * brighter pick attack (`docs/bass-extended-research.md` section 2,
 * citing Fletcher & Rossing's general treatment of a string struck
 * against a rigid surface, and standard player-facing slap/pop technique
 * descriptions). Modeled as the normal plucked-string tone PLUS a short,
 * two-band percussive transient: a low thump (the thumb/string-against-
 * fret impact) and a higher click (fret/fingerboard rattle and pop
 * brightness), structurally the same device as
 * `plucked-string-voice.ts`'s pluck-noise burst but louder, lower-
 * centered for the thump component, and NOT derived from the pluck
 * model's own `brightnessMultiplier` alone.
 */
export interface SlapTransientProfile {
  thumpCutoffHz: number;
  thumpDurationSeconds: number;
  thumpGainScale: number;
  clickCutoffHz: number;
  clickDurationSeconds: number;
  clickGainScale: number;
}

const SLAP_BASS_1_PLUCKED_PROFILE: PluckedStringProfile = {
  name: 'slap-bass-1',
  partialCount: 10,
  pluckPositionFraction: 0.18,
  fundamentalDecaySeconds: 2.0,
  decayHarmonicExponent: 1.2,
  bodyResonance: null,
  brightnessMultiplier: 1.3,
  attackSeconds: 0.002,
  includePluckNoiseBurst: false,
};

const SLAP_BASS_1_TRANSIENT: SlapTransientProfile = {
  thumpCutoffHz: 220,
  thumpDurationSeconds: 0.03,
  thumpGainScale: 0.55,
  clickCutoffHz: 3800,
  clickDurationSeconds: 0.01,
  clickGainScale: 0.3,
};

/** Slap Bass 2, GM 37: a slightly brighter/snappier pop-forward variant
 * -- the "2" patch in most GM soundbanks leans more toward the pop
 * technique's click than slap's thump relative to Slap Bass 1. */
const SLAP_BASS_2_PLUCKED_PROFILE: PluckedStringProfile = {
  ...SLAP_BASS_1_PLUCKED_PROFILE,
  name: 'slap-bass-2',
  brightnessMultiplier: 1.5,
  pluckPositionFraction: 0.14,
};

const SLAP_BASS_2_TRANSIENT: SlapTransientProfile = {
  thumpCutoffHz: 260,
  thumpDurationSeconds: 0.022,
  thumpGainScale: 0.4,
  clickCutoffHz: 4800,
  clickDurationSeconds: 0.009,
  clickGainScale: 0.45,
};

function createNoiseBurst(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  durationSeconds: number,
  cutoffHz: number,
  peakGain: number
): void {
  if (typeof audioContext.createBufferSource !== 'function' || typeof audioContext.createBuffer !== 'function') return;
  const sampleRate = audioContext.sampleRate || 44100;
  const length = Math.max(1, Math.round(durationSeconds * sampleRate));
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;

  const noiseSource = audioContext.createBufferSource();
  noiseSource.buffer = buffer;
  const filter = audioContext.createBiquadFilter();
  filter.type = cutoffHz < 1000 ? 'lowpass' : 'bandpass';
  filter.frequency.setValueAtTime(cutoffHz, startTime);
  filter.Q.setValueAtTime(0.8, startTime);

  const gain = audioContext.createGain();
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + durationSeconds * 0.15);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSeconds);

  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  noiseSource.start(startTime);
  noiseSource.stop(startTime + durationSeconds + 0.005);
}

/** Schedules the slap/pop percussive transient (thump + click) on its
 * own, layered alongside (not replacing) the normal plucked-string tone
 * -- see `SlapTransientProfile` docs above. */
export function createSlapTransient(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  velocity: number,
  profile: SlapTransientProfile,
  level: number
): void {
  const velocityGain = Math.max(0.15, Math.min(1, velocity / 110));
  createNoiseBurst(audioContext, destination, startTime, profile.thumpDurationSeconds, profile.thumpCutoffHz, level * profile.thumpGainScale * velocityGain);
  createNoiseBurst(audioContext, destination, startTime, profile.clickDurationSeconds, profile.clickCutoffHz, level * profile.clickGainScale * velocityGain);
}

function scheduleSlapBassVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  assignment: PlaybackAssignment,
  context: InstrumentFamilyVoiceContext,
  pluckedProfile: PluckedStringProfile,
  transientProfile: SlapTransientProfile
): ScheduledVoice {
  const destination = context.destination ?? audioContext.destination;
  const voice = schedulePluckedStringVoice(audioContext, event, pluckedProfile, { destination });
  createSlapTransient(audioContext, destination, voice.startTime, event.velocity, transientProfile, pluckedProfile.brightnessMultiplier > 0 ? 0.2 : 0.2);
  return { event, startTime: voice.startTime, stopTime: voice.stopTime, assignment, source: null };
}

export const slapBass1Voice: InstrumentFamilyVoiceHandler = {
  name: 'slap-bass-1',
  programRange: [SLAP_BASS_1_PROGRAM, SLAP_BASS_1_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    return scheduleSlapBassVoice(audioContext, shiftedEvent, assignment, context, SLAP_BASS_1_PLUCKED_PROFILE, SLAP_BASS_1_TRANSIENT);
  },
};

export const slapBass2Voice: InstrumentFamilyVoiceHandler = {
  name: 'slap-bass-2',
  programRange: [SLAP_BASS_2_PROGRAM, SLAP_BASS_2_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    return scheduleSlapBassVoice(audioContext, shiftedEvent, assignment, context, SLAP_BASS_2_PLUCKED_PROFILE, SLAP_BASS_2_TRANSIENT);
  },
};

// ---------------------------------------------------------------------
// Synth Bass 1/2, GM 38-39: real analog subtractive synthesis
// ---------------------------------------------------------------------

/**
 * Synth Bass 1, GM 38: a classic resonant-filter-swept sawtooth bass
 * patch in the Minimoog/Roland analog-bass tradition [1][2] -- a bright
 * sawtooth (rich in both odd and even harmonics, unlike a square/pulse)
 * through a low-pass filter whose envelope sweeps well above the base
 * cutoff on the attack then settles to a darker sustain, the textbook
 * "plucky" analog bass patch shape.
 */
export const SYNTH_BASS_1_PROFILE: SubtractiveSynthProfile = {
  name: 'synth-bass-1',
  waveform: 'sawtooth',
  secondOscillatorDetuneCents: 0,
  filterBaseHz: 180,
  filterEnvAmountHz: 2200,
  filterEnvAttackSeconds: 0.004,
  filterEnvDecaySeconds: 0.18,
  filterSustainFraction: 0.18,
  filterReleaseSeconds: 0.08,
  resonanceQ: 6,
  ampAttackSeconds: 0.003,
  ampDecaySeconds: 0.12,
  ampSustainLevel: 0.75,
  ampReleaseSeconds: 0.08,
  level: 0.2,
};

/** Synth Bass 2, GM 39: most GM soundbanks give this a slightly more
 * "digital"/percussive, lower-sustain character than Synth Bass 1 --
 * modeled here as a square (pulse-like, odd-harmonics-only source, a
 * thinner/more hollow timbre than the sawtooth) with a faster, narrower
 * filter sweep and a two-oscillator slight detune for a touch of
 * movement/beating absent from patch 1. */
export const SYNTH_BASS_2_PROFILE: SubtractiveSynthProfile = {
  name: 'synth-bass-2',
  waveform: 'square',
  secondOscillatorDetuneCents: 9,
  filterBaseHz: 220,
  filterEnvAmountHz: 1500,
  filterEnvAttackSeconds: 0.002,
  filterEnvDecaySeconds: 0.1,
  filterSustainFraction: 0.12,
  filterReleaseSeconds: 0.05,
  resonanceQ: 9,
  ampAttackSeconds: 0.002,
  ampDecaySeconds: 0.08,
  ampSustainLevel: 0.6,
  ampReleaseSeconds: 0.05,
  level: 0.2,
};

function scheduleSynthBassVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  assignment: PlaybackAssignment,
  context: InstrumentFamilyVoiceContext,
  profile: SubtractiveSynthProfile
): ScheduledVoice {
  const voice = scheduleSubtractiveSynthVoice(audioContext, event, profile, { destination: context.destination });
  return { event, startTime: voice.startTime, stopTime: voice.stopTime, assignment, source: null };
}

export const synthBass1Voice: InstrumentFamilyVoiceHandler = {
  name: 'synth-bass-1',
  programRange: [SYNTH_BASS_1_PROGRAM, SYNTH_BASS_1_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    return scheduleSynthBassVoice(audioContext, shiftedEvent, assignment, context, SYNTH_BASS_1_PROFILE);
  },
};

export const synthBass2Voice: InstrumentFamilyVoiceHandler = {
  name: 'synth-bass-2',
  programRange: [SYNTH_BASS_2_PROGRAM, SYNTH_BASS_2_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    return scheduleSynthBassVoice(audioContext, shiftedEvent, assignment, context, SYNTH_BASS_2_PROFILE);
  },
};

/** All five handlers this module adds, in program order. */
export const BASS_EXTENDED_VOICES: readonly InstrumentFamilyVoiceHandler[] = [
  acousticBassVoice,
  slapBass1Voice,
  slapBass2Voice,
  synthBass1Voice,
  synthBass2Voice,
];
