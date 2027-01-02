/**
 * GM Chromatic Percussion: Music Box (GM 10) and Dulcimer (GM 15),
 * 0-indexed -- deliberately split out from `mallet-percussion-voice.ts`
 * because both are genuinely different excitation geometries from the
 * struck free-free bars/tubes covered there:
 *
 * - Music Box (10): a PLUCKED comb of tuned metal TINES -- a rotating
 *   pinned cylinder plucks each tine's free end as it passes. A tine
 *   fixed at its base and free at its tip is a CANTILEVER (clamped-free)
 *   beam, the same structural geometry already modeled independently in
 *   `tine-piano-voice.ts` for the Rhodes/Wurlitzer electric piano tines --
 *   per this repo's convention (small, deliberate per-family duplication
 *   over cross-family imports), this file reimplements the same
 *   public-domain cantilever-beam eigenvalue ratios on its own rather than
 *   importing `tine-piano-voice.ts`.
 * - Dulcimer (15): GM's own instrument name is ambiguous between a
 *   HAMMERED dulcimer (struck with small handheld mallets -- a
 *   percussion-family zither) and an Appalachian (plucked/strummed)
 *   dulcimer. This file picks the HAMMERED reading (see section 2 below
 *   for why) and models it as a simple, near-harmonic plucked/struck
 *   zither string, reusing `plucked-string-voice.ts`'s
 *   `pluckPositionPartialGain()`/`harmonicDecaySeconds()` directly (the
 *   same reuse `harpsichord-voice.ts` already established for a different
 *   plucked-string family member), with its own short, bright
 *   mallet-strike transient instead of a plectrum-pluck noise burst.
 *
 * Grounding: see `docs/mallet-percussion-research.md` section 5 (music
 * box) and section 6 (dulcimer) for the full citation list.
 *
 * Deliberately additive: does not change `engine.ts`,
 * `instrument-family-voices.ts`, `tine-piano-voice.ts`, or
 * `plucked-string-voice.ts`. A caller wires `MUSIC_BOX_DULCIMER_VOICES`
 * into `INSTRUMENT_FAMILY_VOICES` with one line.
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
import { harmonicDecaySeconds, pluckPositionPartialGain } from './plucked-string-voice.ts';
import type { InstrumentFamilyVoiceContext, InstrumentFamilyVoiceHandler } from './instrument-family-voices.ts';

export const MUSIC_BOX_PROGRAM = 10;
export const DULCIMER_PROGRAM = 15;

const MIN_ATTACK_SECONDS = 0.002;
export const MUSIC_BOX_DULCIMER_VOICE_LEVEL = 0.17;

/**
 * 1. MUSIC BOX
 *
 * Euler-Bernoulli fixed-free ("clamped-free"/cantilever) beam eigenvalue
 * ratios, same public-domain result `tine-piano-voice.ts`'s
 * `CANTILEVER_OVERTONE_RATIOS` cites (any beam-vibration table's
 * "clamped-free" row; Fletcher & Rossing, *The Physics of Musical
 * Instruments*, 2nd ed., the bars/beams chapter) -- reimplemented here
 * independently per this repo's per-family-duplication convention, not
 * imported. A music-box tine (a thin steel comb tooth, fixed at the
 * comb's spine and free at the tip the plucking pin strikes) is the same
 * structural geometry as a Rhodes tine, just plucked rather than struck
 * by a hammer -- the physical reason this ratio table is identical.
 */
export const MUSIC_BOX_TINE_OVERTONE_RATIOS: readonly number[] = [1, 6.267, 17.548];

/** Music box tines are thin, lightly-damped, and plucked by a small,
 * hard metal pin -- a bright, clean, FAST-decaying tone with the
 * cantilever's inharmonic overtone prominent right at the pluck (same
 * "short-lived inharmonic overtone at attack" behavior `tine-piano-
 * voice.ts`'s module docs describe for the Rhodes bark, here even
 * shorter-lived and brighter since there is no soundboard/pickup coloring
 * the spectrum -- docs/mallet-percussion-research.md section 5). */
export interface MusicBoxPartial {
  ratio: number;
  gain: number;
  decaySeconds: number;
}

export const MUSIC_BOX_PARTIALS: readonly MusicBoxPartial[] = [
  { ratio: MUSIC_BOX_TINE_OVERTONE_RATIOS[0]!, gain: 1, decaySeconds: 0.7 },
  { ratio: MUSIC_BOX_TINE_OVERTONE_RATIOS[1]!, gain: 0.4, decaySeconds: 0.08 },
  { ratio: MUSIC_BOX_TINE_OVERTONE_RATIOS[2]!, gain: 0.12, decaySeconds: 0.03 },
];

export interface MusicBoxOscillator {
  oscillator: OscillatorNodeLike;
  gain: GainNodeLike;
  partialRatio: number;
}

export interface ScheduledMusicBoxVoice {
  event: NoteEvent;
  startTime: number;
  noteOffTime: number;
  stopTime: number;
  oscillators: MusicBoxOscillator[];
  noteGain: GainNodeLike;
  pluckTransient: { noiseSource: AudioBufferSourceNodeLike; filter: BiquadFilterNodeLike; gain: GainNodeLike } | null;
}

function fillNoiseBuffer(audioContext: AudioContextLike, durationSeconds: number) {
  const sampleRate = audioContext.sampleRate || 44100;
  const length = Math.max(1, Math.round(durationSeconds * sampleRate));
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

const MUSIC_BOX_PLUCK_CUTOFF_HZ = 7000;
const MUSIC_BOX_PLUCK_DURATION_SECONDS = 0.004;

/** The pin-on-tine pluck transient: a bright, short lowpass noise click,
 * the same structural device every voice in this package uses for its
 * own attack transient (research doc section 5). */
function createMusicBoxPluckTransient(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  velocityGain: number
): ScheduledMusicBoxVoice['pluckTransient'] {
  if (typeof audioContext.createBufferSource !== 'function' || typeof audioContext.createBuffer !== 'function') {
    return null;
  }
  const buffer = fillNoiseBuffer(audioContext, MUSIC_BOX_PLUCK_DURATION_SECONDS);
  const noiseSource = audioContext.createBufferSource();
  noiseSource.buffer = buffer;

  const filter = audioContext.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(MUSIC_BOX_PLUCK_CUTOFF_HZ, startTime);
  filter.Q.setValueAtTime(0.7, startTime);

  const gain = audioContext.createGain();
  const peakGain = MUSIC_BOX_DULCIMER_VOICE_LEVEL * 0.35 * velocityGain;
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + MUSIC_BOX_PLUCK_DURATION_SECONDS * 0.2);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + MUSIC_BOX_PLUCK_DURATION_SECONDS);

  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);

  noiseSource.start(startTime);
  noiseSource.stop(startTime + MUSIC_BOX_PLUCK_DURATION_SECONDS + 0.01);

  return { noiseSource, filter, gain };
}

export interface ScheduleMusicBoxVoiceOptions {
  destination?: AudioNodeLike;
}

/** Schedules one music-box note: a small bank of cantilever-tine
 * partials (fast-decaying inharmonic overtones over a longer-ringing
 * fundamental), plus a bright pin-pluck noise click. */
export function scheduleMusicBoxVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  options: ScheduleMusicBoxVoiceOptions = {}
): ScheduledMusicBoxVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const noteOffTime = startTime + event.duration;
  const longestDecay = Math.max(...MUSIC_BOX_PARTIALS.map((p) => p.decaySeconds));
  const stopTime = noteOffTime + longestDecay;

  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const velocityGain = Math.max(0.08, Math.min(1, event.velocity / 110));
  const peakGain = MUSIC_BOX_DULCIMER_VOICE_LEVEL * velocityGain;

  const destination = options.destination ?? audioContext.destination;
  const noteGain = audioContext.createGain();
  noteGain.connect(destination);

  const gainSum = MUSIC_BOX_PARTIALS.reduce((sum, p) => sum + p.gain, 0);
  const oscillators: MusicBoxOscillator[] = [];

  for (const p of MUSIC_BOX_PARTIALS) {
    const oscillator = audioContext.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(fundamentalHz * p.ratio, startTime);

    const partialGainNode = audioContext.createGain();
    const normalizedGain = p.gain / gainSum;
    const partialStopTime = noteOffTime + p.decaySeconds;
    partialGainNode.gain.setValueAtTime(0.0001, startTime);
    partialGainNode.gain.linearRampToValueAtTime(normalizedGain, startTime + MIN_ATTACK_SECONDS);
    partialGainNode.gain.setValueAtTime(normalizedGain, Math.max(startTime + MIN_ATTACK_SECONDS, noteOffTime));
    partialGainNode.gain.exponentialRampToValueAtTime(0.0001, partialStopTime);

    oscillator.connect(partialGainNode);
    partialGainNode.connect(noteGain);
    oscillator.start(startTime);
    oscillator.stop(partialStopTime + 0.02);

    oscillators.push({ oscillator, gain: partialGainNode, partialRatio: p.ratio });
  }

  noteGain.gain.setValueAtTime(peakGain, startTime);

  const pluckTransient = createMusicBoxPluckTransient(audioContext, destination, startTime, velocityGain);

  return { event, startTime, noteOffTime, stopTime, oscillators, noteGain, pluckTransient };
}

/**
 * 2. DULCIMER (hammered)
 *
 * GM program 15's name "Dulcimer" is ambiguous between the struck
 * (hammered) zither-type instrument and the plucked/strummed Appalachian
 * dulcimer. This prototype picks the HAMMERED reading deliberately: GM's
 * Chromatic Percussion FAMILY groups programs 8-15 specifically because
 * every other member (celesta, glockenspiel, music box, vibraphone,
 * marimba, xylophone, tubular bells) is struck, not plucked by a
 * fingerstyle/plectrum technique -- the hammered dulcimer (struck with
 * small wool- or leather-wrapped mallets) fits that family pattern, while
 * the fingerstyle Appalachian dulcimer's excitation mechanism belongs
 * with the guitar/plucked-string family instead (docs/mallet-percussion-
 * research.md section 6). Physically, a hammered dulcimer is still a
 * STRUCK STRING over a soundboard -- not a bar/tube/tine -- so this file
 * reuses the existing ideal-plucked/struck-string harmonic law
 * (`pluckPositionPartialGain()`/`harmonicDecaySeconds()` from
 * `plucked-string-voice.ts`, the same functions `harpsichord-voice.ts`
 * already reuses for its own, differently-excited member of that
 * family) rather than this file's own bar/tine partial tables.
 */
export const DULCIMER_PARTIAL_COUNT = 9;
/** Struck near one end, similar order of magnitude to the harpsichord's
 * near-the-nut pluck position but a touch further in (a small hammer
 * head is a less point-like excitation than a harpsichord plectrum) --
 * bright, with the same kind of comb-filter partial emphasis the ideal
 * plucked/struck string law predicts (research doc section 6). */
export const DULCIMER_STRIKE_POSITION_FRACTION = 0.15;
export const DULCIMER_FUNDAMENTAL_DECAY_SECONDS = 2.4;
export const DULCIMER_DECAY_HARMONIC_EXPONENT = 1.0;
/** No sustain-pedal/damper-pad equivalent; a struck string over an open
 * soundboard (unlike the harpsichord's prompt felt damper) rings for a
 * while after the mallet bounces off, closer to a guitar's natural decay
 * than the harpsichord's short, fixed release. */
export const DULCIMER_RELEASE_SECONDS = 0.3;

const DULCIMER_STRIKE_CUTOFF_HZ = 4800;
const DULCIMER_STRIKE_DURATION_SECONDS = 0.007;

export interface DulcimerOscillator {
  oscillator: OscillatorNodeLike;
  gain: GainNodeLike;
  partialRatio: number;
}

export interface ScheduledDulcimerVoice {
  event: NoteEvent;
  startTime: number;
  noteOffTime: number;
  stopTime: number;
  oscillators: DulcimerOscillator[];
  noteGain: GainNodeLike;
  strikeTransient: { noiseSource: AudioBufferSourceNodeLike; filter: BiquadFilterNodeLike; gain: GainNodeLike } | null;
}

/** A bright, short hammer-strike noise click -- structurally identical
 * to the music box's pin-pluck transient above and the mallet-strike
 * click in `mallet-percussion-voice.ts`, but with its own cutoff/duration
 * (a small wool-wrapped dulcimer hammer vs. a bare metal pin vs. a hard
 * mallet head) since this file must not import either of those. */
function createDulcimerStrikeTransient(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  velocityGain: number
): ScheduledDulcimerVoice['strikeTransient'] {
  if (typeof audioContext.createBufferSource !== 'function' || typeof audioContext.createBuffer !== 'function') {
    return null;
  }
  const buffer = fillNoiseBuffer(audioContext, DULCIMER_STRIKE_DURATION_SECONDS);
  const noiseSource = audioContext.createBufferSource();
  noiseSource.buffer = buffer;

  const filter = audioContext.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(DULCIMER_STRIKE_CUTOFF_HZ, startTime);
  filter.Q.setValueAtTime(0.7, startTime);

  const gain = audioContext.createGain();
  const peakGain = MUSIC_BOX_DULCIMER_VOICE_LEVEL * 0.3 * velocityGain;
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + DULCIMER_STRIKE_DURATION_SECONDS * 0.2);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + DULCIMER_STRIKE_DURATION_SECONDS);

  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);

  noiseSource.start(startTime);
  noiseSource.stop(startTime + DULCIMER_STRIKE_DURATION_SECONDS + 0.01);

  return { noiseSource, filter, gain };
}

export interface ScheduleDulcimerVoiceOptions {
  destination?: AudioNodeLike;
}

/** Schedules one hammered-dulcimer note: `DULCIMER_PARTIAL_COUNT`
 * harmonic partials weighted by the shared ideal-struck/plucked-string
 * comb-filter law (`pluckPositionPartialGain()`), each decaying at its
 * own per-harmonic rate (`harmonicDecaySeconds()`), plus a bright
 * hammer-strike noise click. */
export function scheduleDulcimerVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  options: ScheduleDulcimerVoiceOptions = {}
): ScheduledDulcimerVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const noteOffTime = startTime + event.duration;
  const fundamentalDecay = harmonicDecaySeconds(1, DULCIMER_FUNDAMENTAL_DECAY_SECONDS, DULCIMER_DECAY_HARMONIC_EXPONENT);
  const stopTime = noteOffTime + Math.min(DULCIMER_RELEASE_SECONDS + fundamentalDecay, fundamentalDecay);

  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const velocityGain = Math.max(0.08, Math.min(1, event.velocity / 110));
  const peakGain = MUSIC_BOX_DULCIMER_VOICE_LEVEL * velocityGain;

  const destination = options.destination ?? audioContext.destination;
  const noteGain = audioContext.createGain();
  noteGain.connect(destination);

  const rawPartialGains: number[] = [];
  for (let ratio = 1; ratio <= DULCIMER_PARTIAL_COUNT; ratio += 1) {
    rawPartialGains.push(pluckPositionPartialGain(ratio, DULCIMER_STRIKE_POSITION_FRACTION));
  }
  const partialGainSum = rawPartialGains.reduce((sum, g) => sum + g, 0) || 1;

  const oscillators: DulcimerOscillator[] = [];
  for (let ratio = 1; ratio <= DULCIMER_PARTIAL_COUNT; ratio += 1) {
    const partialGain = rawPartialGains[ratio - 1]! / partialGainSum;
    const decaySeconds = harmonicDecaySeconds(ratio, DULCIMER_FUNDAMENTAL_DECAY_SECONDS, DULCIMER_DECAY_HARMONIC_EXPONENT);
    const partialStopTime = noteOffTime + Math.min(DULCIMER_RELEASE_SECONDS, decaySeconds) + 0.02;

    const oscillator = audioContext.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(fundamentalHz * ratio, startTime);

    const partialGainNode = audioContext.createGain();
    partialGainNode.gain.setValueAtTime(partialGain, startTime);
    oscillator.connect(partialGainNode);
    partialGainNode.connect(noteGain);

    oscillator.start(startTime);
    oscillator.stop(partialStopTime);

    oscillators.push({ oscillator, gain: partialGainNode, partialRatio: ratio });
  }

  noteGain.gain.setValueAtTime(0.0001, startTime);
  noteGain.gain.linearRampToValueAtTime(peakGain, startTime + MIN_ATTACK_SECONDS);
  noteGain.gain.setValueAtTime(peakGain, Math.max(startTime + MIN_ATTACK_SECONDS, noteOffTime));
  noteGain.gain.exponentialRampToValueAtTime(0.0001, noteOffTime + DULCIMER_RELEASE_SECONDS);

  const strikeTransient = createDulcimerStrikeTransient(audioContext, destination, startTime, velocityGain);

  return { event, startTime, noteOffTime, stopTime, oscillators, noteGain, strikeTransient };
}

/** GM program 10 ("Music Box") handler -- `InstrumentFamilyVoiceHandler`
 * shape so `instrument-family-voices.ts`'s registry can add it with a
 * one-line push. */
export const musicBoxVoice: InstrumentFamilyVoiceHandler = {
  name: 'music-box',
  programRange: [MUSIC_BOX_PROGRAM, MUSIC_BOX_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment: PlaybackAssignment, context: InstrumentFamilyVoiceContext): ScheduledVoice {
    const voice = scheduleMusicBoxVoice(audioContext, shiftedEvent, { destination: context.destination });
    return { event, startTime: voice.startTime, stopTime: voice.stopTime, assignment, source: null, gainNode: voice.noteGain };
  },
};

/** GM program 15 ("Dulcimer") handler. */
export const dulcimerVoice: InstrumentFamilyVoiceHandler = {
  name: 'dulcimer',
  programRange: [DULCIMER_PROGRAM, DULCIMER_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment: PlaybackAssignment, context: InstrumentFamilyVoiceContext): ScheduledVoice {
    const voice = scheduleDulcimerVoice(audioContext, shiftedEvent, { destination: context.destination });
    return { event, startTime: voice.startTime, stopTime: voice.stopTime, assignment, source: null, gainNode: voice.noteGain };
  },
};

/** Both handlers, convenient for splicing into `INSTRUMENT_FAMILY_VOICES`
 * at once, same convention as `GUITAR_BASS_VOICES`/`MALLET_PERCUSSION_VOICES`. */
export const MUSIC_BOX_DULCIMER_VOICES: readonly InstrumentFamilyVoiceHandler[] = [musicBoxVoice, dulcimerVoice];

export type { AudioBufferSourceNodeLike, AudioContextLike, AudioNodeLike, BiquadFilterNodeLike, GainNodeLike, OscillatorNodeLike };
