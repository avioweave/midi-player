/**
 * Shared, parameterized classic analog-subtractive-synthesizer voice:
 * one or two detuned oscillators (sawtooth or square) through a
 * resonant low-pass filter with its OWN envelope, feeding an amplitude
 * envelope -- the textbook VCO -> VCF -> VCA subtractive-synthesis
 * signal path [1][2], used for every genuinely ELECTRONIC (not
 * acoustically-modeled) GM voice this task's three subagents build:
 * Synth Bass 1/2 (`bass-extended-voices.ts`), Synth Strings 1/2 and
 * Synth Voice (`ensemble-family-voices.ts`).
 *
 * This is deliberately a DIFFERENT architecture from every acoustic
 * model in this package (`piano-acoustic-voice.ts`,
 * `plucked-string-voice.ts`, `bowed-string-voice.ts`, `brass-voice.ts`,
 * ...), which are all additive banks of harmonic-partial oscillators
 * standing in for a physical resonator. A classic analog bass/pad patch
 * is not modeling a physical resonator at all -- it IS a sawtooth/square
 * oscillator (already harmonically rich on its own) shaped by a
 * resonant filter sweep, so this file uses the real subtractive
 * technique directly: `oscillator.type` set to `'sawtooth'`/`'square'`
 * (both legal `OscillatorNodeLike.type` strings this engine already
 * supports) through a single resonant `BiquadFilterNodeLike` lowpass
 * whose cutoff frequency is itself an ADSR-style envelope, not a static
 * EQ tilt.
 *
 * See `docs/subtractive-synth-research.md` for citations.
 */
import type {
  AudioContextLike,
  AudioNodeLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
} from './engine.ts';
import { midiNoteToFrequencyHz } from './pitch.ts';
import type { NoteEvent } from './types.ts';

const MIN_ATTACK_SECONDS = 0.002;

/** One analog-subtractive-synth patch's parameters. */
export interface SubtractiveSynthProfile {
  name: string;
  /** Oscillator waveform -- the raw, harmonically-rich source the filter
   * subtracts from. Real `'sawtooth'`/`'square'` types the Web Audio
   * spec (and this engine's `OscillatorNodeLike.type: string`) support
   * directly [1]. */
  waveform: 'sawtooth' | 'square';
  /** A second oscillator detuned by this many cents, summed with the
   * first, for the thicker "stacked-oscillator" analog-bass/pad sound
   * real instruments like the Minimoog commonly used [2]. 0 disables it. */
  secondOscillatorDetuneCents: number;
  /** Filter cutoff at rest (Hz), before the filter envelope's own
   * contribution -- the classic VCF's base cutoff setting. */
  filterBaseHz: number;
  /** How far above `filterBaseHz` the filter envelope's attack peak
   * reaches (Hz) -- the "filter sweep" that gives a plucky/percussive
   * analog-bass patch its characteristic pitch-independent timbral
   * attack transient [1][2]. */
  filterEnvAmountHz: number;
  filterEnvAttackSeconds: number;
  filterEnvDecaySeconds: number;
  /** Fraction (0-1) of `filterEnvAmountHz` the filter holds at during
   * the sustained portion of the note, after the attack/decay stage. */
  filterSustainFraction: number;
  filterReleaseSeconds: number;
  /** Resonance (Q) at the filter's cutoff -- higher values emphasize the
   * cutoff frequency itself, the other half of the classic "resonant
   * low-pass" analog-filter sound [1]. */
  resonanceQ: number;
  ampAttackSeconds: number;
  ampDecaySeconds: number;
  /** Sustain level as a fraction (0-1) of the peak amplitude. */
  ampSustainLevel: number;
  ampReleaseSeconds: number;
  /** Per-note output level at full velocity, same role as
   * `PLUCKED_STRING_VOICE_LEVEL`/`BOWED_STRING_VOICE_LEVEL`. */
  level: number;
}

export interface SubtractiveSynthOscillator {
  oscillator: OscillatorNodeLike;
  gain: GainNodeLike;
}

export interface ScheduledSubtractiveSynthVoice {
  event: NoteEvent;
  profile: SubtractiveSynthProfile;
  startTime: number;
  noteOffTime: number;
  stopTime: number;
  oscillators: SubtractiveSynthOscillator[];
  filter: BiquadFilterNodeLike;
  ampGain: GainNodeLike;
}

export interface ScheduleSubtractiveSynthVoiceOptions {
  destination?: AudioNodeLike;
}

/**
 * Schedules one classic-subtractive-synth note: one or two
 * sawtooth/square oscillators, a resonant low-pass filter whose cutoff
 * follows its own attack/decay/sustain/release envelope (independent of
 * the amplitude envelope -- the defining "filter sweep" behavior this
 * file exists to encode [1][2]), and a standard ADSR amplitude envelope.
 * Opt-in and additive: does not touch `engine.ts`/`scheduleSong()`.
 */
export function scheduleSubtractiveSynthVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: SubtractiveSynthProfile,
  options: ScheduleSubtractiveSynthVoiceOptions = {}
): ScheduledSubtractiveSynthVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const noteOffTime = startTime + event.duration;
  const stopTime = noteOffTime + profile.filterReleaseSeconds + profile.ampReleaseSeconds + 0.05;

  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const velocityNorm = Math.max(0.1, Math.min(1, event.velocity / 110));
  const peakAmplitude = profile.level * velocityNorm;

  const destination = options.destination ?? audioContext.destination;

  const filter = audioContext.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.setValueAtTime(profile.resonanceQ, startTime);
  const filterSustainHz = profile.filterBaseHz + profile.filterEnvAmountHz * profile.filterSustainFraction;
  const filterAttackEnd = startTime + Math.max(MIN_ATTACK_SECONDS, profile.filterEnvAttackSeconds);
  const filterDecayEnd = filterAttackEnd + profile.filterEnvDecaySeconds;
  filter.frequency.setValueAtTime(profile.filterBaseHz, startTime);
  filter.frequency.linearRampToValueAtTime(profile.filterBaseHz + profile.filterEnvAmountHz, filterAttackEnd);
  filter.frequency.linearRampToValueAtTime(filterSustainHz, Math.max(filterAttackEnd, filterDecayEnd));
  filter.frequency.setValueAtTime(filterSustainHz, Math.max(filterDecayEnd, noteOffTime));
  filter.frequency.linearRampToValueAtTime(profile.filterBaseHz, noteOffTime + profile.filterReleaseSeconds);
  filter.connect(destination);

  const ampGain = audioContext.createGain();
  const ampAttackEnd = startTime + Math.max(MIN_ATTACK_SECONDS, profile.ampAttackSeconds);
  const ampDecayEnd = ampAttackEnd + profile.ampDecaySeconds;
  const sustainLevel = peakAmplitude * Math.max(0, Math.min(1, profile.ampSustainLevel));
  ampGain.gain.setValueAtTime(0.0001, startTime);
  ampGain.gain.linearRampToValueAtTime(peakAmplitude, ampAttackEnd);
  ampGain.gain.linearRampToValueAtTime(sustainLevel, Math.max(ampAttackEnd, ampDecayEnd));
  ampGain.gain.setValueAtTime(sustainLevel, Math.max(ampDecayEnd, noteOffTime));
  ampGain.gain.exponentialRampToValueAtTime(0.0001, noteOffTime + profile.ampReleaseSeconds);
  ampGain.connect(filter);

  const oscillatorCount = profile.secondOscillatorDetuneCents !== 0 ? 2 : 1;
  const oscillators: SubtractiveSynthOscillator[] = [];
  for (let i = 0; i < oscillatorCount; i += 1) {
    const detuneRatio = i === 0 ? 1 : Math.pow(2, profile.secondOscillatorDetuneCents / 1200);
    const oscillator = audioContext.createOscillator();
    oscillator.type = profile.waveform;
    oscillator.frequency.setValueAtTime(fundamentalHz * detuneRatio, startTime);

    const oscGain = audioContext.createGain();
    oscGain.gain.setValueAtTime(1 / oscillatorCount, startTime);
    oscillator.connect(oscGain);
    oscGain.connect(ampGain);

    oscillator.start(startTime);
    oscillator.stop(stopTime + 0.02);
    oscillators.push({ oscillator, gain: oscGain });
  }

  return { event, profile, startTime, noteOffTime, stopTime, oscillators, filter, ampGain };
}

export type { AudioContextLike, AudioNodeLike, BiquadFilterNodeLike, GainNodeLike, OscillatorNodeLike };
