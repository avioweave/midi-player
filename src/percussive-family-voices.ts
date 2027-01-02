/**
 * GM Percussive family, GM programs 112-119 (0-indexed): Tinkle Bell,
 * Agogo, Steel Drums, Woodblock, Taiko Drum, Melodic Tom, Synth Drum,
 * Reverse Cymbal.
 *
 * Unlike channel-10 percussion (`drum-kit-voice.ts`), every program in
 * this family is played at a specific MIDI note pitch -- a melodic tom
 * run chromatically, a steel pan playing a tune, etc. Every voice below
 * therefore derives its fundamental from `midiNoteToFrequencyHz(event.note)`
 * the same way every pitched voice elsewhere in this package does,
 * instead of the fixed per-drum-note frequency table `drum-kit-voice.ts`
 * uses for kit percussion.
 *
 * Several of these ARE physically the same excitation mechanism as an
 * existing channel-10 model (a melodic tom IS a tuned membrane; a
 * woodblock IS a wood-strike resonance; a reverse cymbal IS a metal-
 * strike cluster played with its envelope reversed) -- this file reuses
 * `drum-kit-voice.ts`'s own researched mode-ratio tables
 * (`MEMBRANE_MODE_RATIOS`/`MEMBRANE_MODE_GAINS`, `METAL_CLUSTER_RATIOS`)
 * rather than re-deriving them, and just re-parameterizes the strike
 * around a per-note fundamental instead of a fixed drum-map frequency.
 * `drum-kit-voice.ts` itself is read-only here -- not modified.
 *
 * See `docs/percussive-family-research.md` for the full per-program
 * citation list. This file is purely additive: it does not modify
 * `engine.ts`, `drum-kit-voice.ts`, `mallet-percussion-voice.ts`, or any
 * other existing file. A caller wires `PERCUSSIVE_FAMILY_VOICES` into
 * `instrument-family-voices.ts`'s registry with one line.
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
import { MEMBRANE_MODE_RATIOS, MEMBRANE_MODE_GAINS, METAL_CLUSTER_RATIOS } from './drum-kit-voice.ts';

/** GM program numbers (0-indexed) this file's handlers cover. */
export const TINKLE_BELL_PROGRAM = 112;
export const AGOGO_PROGRAM = 113;
export const STEEL_DRUMS_PROGRAM = 114;
export const WOODBLOCK_PROGRAM = 115;
export const TAIKO_DRUM_PROGRAM = 116;
export const MELODIC_TOM_PROGRAM = 117;
export const SYNTH_DRUM_PROGRAM = 118;
export const REVERSE_CYMBAL_PROGRAM = 119;

const MIN_ATTACK_SECONDS = 0.002;
const SILENCE_FLOOR = 0.0001;

/** Per-note full-scale output fraction at full velocity -- same
 * un-measured-demo-piece caveat every other family in this package
 * states plainly (see e.g. `MALLET_VOICE_LEVEL`). */
export const PERCUSSIVE_VOICE_LEVEL = 0.2;

function velocityGain(velocity: number): number {
  return Math.max(0.1, Math.min(1, velocity / 110));
}

function fillNoiseBuffer(audioContext: AudioContextLike, durationSeconds: number) {
  const sampleRate = audioContext.sampleRate || 44100;
  const length = Math.max(1, Math.round(durationSeconds * sampleRate));
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}

interface NoiseBurstResult {
  source: AudioBufferSourceNodeLike;
  filter: BiquadFilterNodeLike;
  gain: GainNodeLike;
}

/** A generic enveloped noise burst, reused across several of this
 * family's voices (strike transients, reverse-cymbal body, synth-drum
 * click). `envelope` lets callers choose a decaying ('decay') or rising
 * ('rise', the reverse-cymbal case) amplitude shape. Returns null only
 * if the context can't build buffer sources (defensive, matching
 * `drum-kit-voice.ts`'s own convention). */
function scheduleNoiseBurst(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  durationSeconds: number,
  filterType: 'lowpass' | 'highpass' | 'bandpass',
  filterHz: number,
  peakGain: number,
  envelope: 'decay' | 'rise' = 'decay'
): NoiseBurstResult | null {
  if (typeof audioContext.createBufferSource !== 'function' || typeof audioContext.createBuffer !== 'function') {
    return null;
  }
  const buffer = fillNoiseBuffer(audioContext, durationSeconds);
  const source = audioContext.createBufferSource();
  source.buffer = buffer;

  const filter = audioContext.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(filterHz, startTime);
  filter.Q.setValueAtTime(filterType === 'bandpass' ? 4 : 0.7, startTime);

  const gain = audioContext.createGain();
  if (envelope === 'decay') {
    gain.gain.setValueAtTime(SILENCE_FLOOR, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + MIN_ATTACK_SECONDS);
    gain.gain.exponentialRampToValueAtTime(SILENCE_FLOOR, startTime + durationSeconds);
  } else {
    // Reverse-cymbal swell: the real production technique this models
    // (module docs / docs/percussive-family-research.md section 8) is a
    // cymbal recording played backwards -- its natural sharp attack/
    // slow decay becomes a slow linear RISE into a hard cutoff at the
    // (former) strike instant. A plain `linearRampToValueAtTime` climb
    // from near-silence straight to peak, ending the burst right at the
    // envelope's top instead of decaying back down, is exactly that
    // shape played forward.
    gain.gain.setValueAtTime(SILENCE_FLOOR, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + durationSeconds);
    gain.gain.setValueAtTime(SILENCE_FLOOR, startTime + durationSeconds + 0.005);
  }

  source.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  source.start(startTime);
  source.stop(startTime + durationSeconds + 0.01);

  return { source, filter, gain };
}

function scheduleDecayingPartial(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  waveform: 'sine' | 'triangle' | 'square' | 'sawtooth',
  frequencyHz: number,
  startTime: number,
  decaySeconds: number,
  peakGain: number,
  pitchDrop?: { startMultiplier: number; durationSeconds: number }
): { oscillator: OscillatorNodeLike; gain: GainNodeLike } {
  const oscillator = audioContext.createOscillator();
  oscillator.type = waveform;
  const stopTime = startTime + decaySeconds;

  if (pitchDrop) {
    oscillator.frequency.setValueAtTime(frequencyHz * pitchDrop.startMultiplier, startTime);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, frequencyHz), startTime + pitchDrop.durationSeconds);
  } else {
    oscillator.frequency.setValueAtTime(frequencyHz, startTime);
  }

  const gain = audioContext.createGain();
  gain.gain.setValueAtTime(SILENCE_FLOOR, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + MIN_ATTACK_SECONDS);
  gain.gain.exponentialRampToValueAtTime(SILENCE_FLOOR, stopTime);

  oscillator.connect(gain);
  gain.connect(destination);
  oscillator.start(startTime);
  oscillator.stop(stopTime + 0.02);

  return { oscillator, gain };
}

// ---------------------------------------------------------------------
// Tinkle Bell (112) / Agogo (113): small struck-metal bell/cone voices.
// Both reuse the same small-inharmonic-partial-bank shape, with
// different ratio sets and decay lengths -- see docs/percussive-family-
// research.md sections 1-2 for why each ratio table was chosen.
// ---------------------------------------------------------------------

export interface MetalBellProfile {
  name: string;
  /** Inharmonic partial ratios, normalized to the fundamental. */
  partialRatios: readonly number[];
  partialGains: readonly number[];
  decaySeconds: number;
  strikeCutoffHz: number;
  strikeDurationSeconds: number;
}

/** Tinkle Bell (112): modeled as a brighter, higher, much shorter-decay
 * relative of the glockenspiel/celesta bell-like resonator already in
 * `mallet-percussion-voice.ts` -- the task's own framing ("reuse/extend
 * the mallet-percussion bell-like resonator model"). Rather than import
 * that file's celesta/glockenspiel profile objects directly (they're
 * tied to `MalletBarProfile`'s own scheduling function, which has its
 * own resonator/tremolo plumbing this voice doesn't need), this table
 * reuses the SAME underlying free-free uniform-bar ratio family
 * documented there (Fletcher & Rossing ch.2: 1, 2.756, 5.404, 8.933)
 * since a small tinkle bell is still a struck free-free metal body, not
 * a clamped membrane or plate -- just smaller, thinner, and far less
 * damped by a resonator than celesta/glockenspiel are, giving a
 * brighter (louder upper partials) and SHORTER decay. */
export const TINKLE_BELL_PROFILE: MetalBellProfile = {
  name: 'tinkle-bell',
  partialRatios: [1, 2.756, 5.404, 8.933],
  partialGains: [1, 0.6, 0.38, 0.22],
  decaySeconds: 0.5,
  strikeCutoffHz: 7000,
  strikeDurationSeconds: 0.003,
};

/** Agogo (113): a pair of differently-pitched metal bells/cones struck
 * with a stick (Afro-Brazilian/Latin percussion) -- acoustically a
 * struck metal idiophone like the tinkle bell above, but real agogo
 * bells are simple hand-forged cones, NOT precision-tuned orchestral
 * bar stock, so their partials are less cleanly related to the
 * fundamental -- a more clangy, less "pure bell" character
 * (docs/percussive-family-research.md section 2). Modeled with a
 * denser, more irregular (non-simply-related) partial set borrowed
 * from the same non-integer inharmonic-cluster idea
 * `drum-kit-voice.ts`'s `METAL_CLUSTER_RATIOS` already uses for
 * hi-hats/cymbals, rather than the tidy free-free-bar table above, and
 * a slightly longer, noisier strike transient standing in for a
 * harder, less-damped cone strike. */
export const AGOGO_PROFILE: MetalBellProfile = {
  name: 'agogo',
  partialRatios: METAL_CLUSTER_RATIOS,
  partialGains: [1, 0.5, 0.42, 0.28, 0.2, 0.14],
  decaySeconds: 0.4,
  strikeCutoffHz: 5500,
  strikeDurationSeconds: 0.005,
};

function scheduleMetalBellVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: MetalBellProfile,
  options: { destination?: AudioNodeLike } = {}
): ScheduledVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const destination = options.destination ?? audioContext.destination;
  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const vGain = velocityGain(event.velocity);
  const peak = PERCUSSIVE_VOICE_LEVEL * vGain;

  const noteGain = audioContext.createGain();
  noteGain.gain.setValueAtTime(1, startTime);
  noteGain.connect(destination);

  const gainSum = profile.partialGains.reduce((sum, g) => sum + g, 0) || 1;
  let stopTime = startTime + profile.decaySeconds;
  profile.partialRatios.forEach((ratio, index) => {
    const gain = (profile.partialGains[index] ?? 0.1) / gainSum;
    const partialDecay = profile.decaySeconds / Math.pow(ratio, 0.35);
    scheduleDecayingPartial(audioContext, noteGain, 'sine', fundamentalHz * ratio, startTime, partialDecay, peak * gain);
    stopTime = Math.max(stopTime, startTime + partialDecay);
  });

  scheduleNoiseBurst(audioContext, noteGain, startTime, profile.strikeDurationSeconds, 'highpass', profile.strikeCutoffHz, 0.4 * peak);

  return { event, startTime, stopTime: stopTime + 0.02, assignment: { mode: 'silent' }, source: null, gainNode: noteGain };
}

// ---------------------------------------------------------------------
// Steel Drums (114): tuned-partial steelpan model
// ---------------------------------------------------------------------

/**
 * A real steelpan note area is hammered ("sunk" and "tuned") so its
 * 2nd and 3rd partials land CLOSE to harmonic multiples (roughly an
 * octave and an octave-plus-a-fifth above the fundamental) of that
 * area's fundamental -- a deliberate, well-documented tuning
 * achievement that makes steelpan acoustically distinct from every
 * other metal percussion instrument in this catalog (which are all
 * modeled as genuinely INHARMONIC clusters above): Rossing, T.D., "The
 * Acoustics of the Steel Drum," Physics Today 49, 44 (1996); Rossing,
 * Hansen & Hampton, "Music from oil drums: The physics of the steel
 * pan," Acoustics Today. `docs/percussive-family-research.md` section 3
 * has the full citation. These ratios are deliberately NOT exact
 * integers (2.0, 3.0, ...) -- "close to but not exactly harmonic" is
 * the literature's own framing, so a small detuning offset on each
 * partial is what actually distinguishes this from a plain harmonic
 * additive tone.
 */
export const STEEL_PAN_PARTIAL_RATIOS: readonly number[] = [1, 2.01, 2.99, 4.05, 5.97];
export const STEEL_PAN_PARTIAL_GAINS: readonly number[] = [1, 0.55, 0.32, 0.16, 0.08];

export interface SteelDrumProfile {
  name: string;
  decaySeconds: number;
  strikeCutoffHz: number;
  strikeDurationSeconds: number;
}

export const STEEL_DRUMS_PROFILE: SteelDrumProfile = {
  name: 'steel-drums',
  decaySeconds: 1.4,
  strikeCutoffHz: 3200,
  strikeDurationSeconds: 0.008,
};

function scheduleSteelDrumsVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: SteelDrumProfile = STEEL_DRUMS_PROFILE,
  options: { destination?: AudioNodeLike } = {}
): ScheduledVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const destination = options.destination ?? audioContext.destination;
  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const vGain = velocityGain(event.velocity);
  const peak = PERCUSSIVE_VOICE_LEVEL * vGain;

  const noteGain = audioContext.createGain();
  noteGain.gain.setValueAtTime(1, startTime);
  noteGain.connect(destination);

  const gainSum = STEEL_PAN_PARTIAL_GAINS.reduce((sum, g) => sum + g, 0) || 1;
  let stopTime = startTime + profile.decaySeconds;
  STEEL_PAN_PARTIAL_RATIOS.forEach((ratio, index) => {
    const gain = (STEEL_PAN_PARTIAL_GAINS[index] ?? 0.05) / gainSum;
    const partialDecay = profile.decaySeconds / Math.pow(ratio, 0.3);
    scheduleDecayingPartial(audioContext, noteGain, 'sine', fundamentalHz * ratio, startTime, partialDecay, peak * gain);
    stopTime = Math.max(stopTime, startTime + partialDecay);
  });

  scheduleNoiseBurst(audioContext, noteGain, startTime, profile.strikeDurationSeconds, 'lowpass', profile.strikeCutoffHz, 0.3 * peak);

  return { event, startTime, stopTime: stopTime + 0.02, assignment: { mode: 'silent' }, source: null, gainNode: noteGain };
}

// ---------------------------------------------------------------------
// Woodblock (115): short wood-body strike, reusing drum-kit-voice.ts's
// "single sharply-damped resonance" wood model, tracking the note pitch
// ---------------------------------------------------------------------

/**
 * A solid wood block has no membrane and no significant inharmonic
 * partial cluster -- `drum-kit-voice.ts`'s own wood model (section 5.3
 * of `docs/drum-kit-research.md`) captures this as a single sharply-
 * damped high-register resonance plus a brief filtered-noise "click"
 * formant for the mallet contact. This voice reuses that same physical
 * picture, but -- because Percussive-family woodblock is played at
 * specific MIDI pitches rather than a fixed drum-map note -- the single
 * resonance now tracks `event.note` instead of a hardcoded Hz value.
 */
export interface WoodblockProfile {
  name: string;
  decaySeconds: number;
  clickCutoffHz: number;
  clickDurationSeconds: number;
}

export const WOODBLOCK_PROFILE: WoodblockProfile = {
  name: 'woodblock',
  decaySeconds: 0.09,
  clickCutoffHz: 4200,
  clickDurationSeconds: 0.006,
};

function scheduleWoodblockVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: WoodblockProfile = WOODBLOCK_PROFILE,
  options: { destination?: AudioNodeLike } = {}
): ScheduledVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const destination = options.destination ?? audioContext.destination;
  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const vGain = velocityGain(event.velocity);
  const peak = PERCUSSIVE_VOICE_LEVEL * vGain;

  const noteGain = audioContext.createGain();
  noteGain.gain.setValueAtTime(1, startTime);
  noteGain.connect(destination);

  scheduleDecayingPartial(audioContext, noteGain, 'triangle', fundamentalHz, startTime, profile.decaySeconds, peak);
  scheduleNoiseBurst(audioContext, noteGain, startTime, profile.clickDurationSeconds, 'bandpass', profile.clickCutoffHz, 0.5 * peak);

  const stopTime = startTime + Math.max(profile.decaySeconds, profile.clickDurationSeconds) + 0.02;
  return { event, startTime, stopTime, assignment: { mode: 'silent' }, source: null, gainNode: noteGain };
}

// ---------------------------------------------------------------------
// Taiko Drum (116) / Melodic Tom (117): struck-membrane voices tracking
// MIDI pitch, both reusing drum-kit-voice.ts's MEMBRANE_MODE_RATIOS/
// MEMBRANE_MODE_GAINS (the circular-membrane Bessel-mode family), just
// at a note-derived fundamental instead of a fixed per-drum-note Hz.
// ---------------------------------------------------------------------

export interface MembraneToneProfile {
  name: string;
  decaySeconds: number;
  strikeCutoffHz: number;
  strikeDurationSeconds: number;
  strikeGainFraction: number;
}

/** Taiko Drum (116): a large Japanese membranophone played with
 * substantial force -- a deep, low-pitched, high-energy strike with a
 * long low-frequency decay tail (docs/percussive-family-research.md
 * section 5). Reuses `MEMBRANE_MODE_RATIOS`/`MEMBRANE_MODE_GAINS`
 * (the same circular-membrane Bessel-mode ratios `drum-kit-voice.ts`'s
 * kick/snare/tom models use) with a much longer decay and a bigger,
 * lower-cutoff strike transient than any standard kit tom, reflecting
 * taiko's much larger membrane mass and harder beater. */
export const TAIKO_DRUM_PROFILE: MembraneToneProfile = {
  name: 'taiko-drum',
  decaySeconds: 1.1,
  strikeCutoffHz: 700,
  strikeDurationSeconds: 0.02,
  strikeGainFraction: 0.55,
};

/** Melodic Tom (117): GM's name for a pitched tom-tom run
 * chromatically/melodically -- acoustically an ordinary membranophone,
 * the same physics as a standard kit tom at a smaller size/lighter
 * tension than taiko, just explicitly pitch-tracking `event.note`
 * instead of sitting at a fixed drum-map note the way kit toms in
 * `drum-kit-voice.ts` do (docs/percussive-family-research.md section
 * 6). */
export const MELODIC_TOM_PROFILE: MembraneToneProfile = {
  name: 'melodic-tom',
  decaySeconds: 0.38,
  strikeCutoffHz: 3200,
  strikeDurationSeconds: 0.006,
  strikeGainFraction: 0.35,
};

function scheduleMembraneToneVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: MembraneToneProfile,
  options: { destination?: AudioNodeLike } = {}
): ScheduledVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const destination = options.destination ?? audioContext.destination;
  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const vGain = velocityGain(event.velocity);
  const peak = PERCUSSIVE_VOICE_LEVEL * vGain;

  const noteGain = audioContext.createGain();
  noteGain.gain.setValueAtTime(1, startTime);
  noteGain.connect(destination);

  let stopTime = startTime + profile.decaySeconds;
  MEMBRANE_MODE_RATIOS.forEach((ratio, index) => {
    const modeGain = MEMBRANE_MODE_GAINS[index] ?? 0.1;
    const modeDecay = profile.decaySeconds / Math.pow(ratio, 0.25);
    scheduleDecayingPartial(audioContext, noteGain, 'sine', fundamentalHz * ratio, startTime, modeDecay, peak * modeGain * 0.6);
    stopTime = Math.max(stopTime, startTime + modeDecay);
  });

  scheduleNoiseBurst(
    audioContext,
    noteGain,
    startTime,
    profile.strikeDurationSeconds,
    'lowpass',
    profile.strikeCutoffHz,
    profile.strikeGainFraction * peak
  );

  return { event, startTime, stopTime: stopTime + 0.02, assignment: { mode: 'silent' }, source: null, gainNode: noteGain };
}

// ---------------------------------------------------------------------
// Synth Drum (118): ELECTRONIC drum-machine pitch-sweep thump
// ---------------------------------------------------------------------

/**
 * Synth Drum is an electronic drum-module patch, not an acoustic
 * instrument: the classic analog-drum-machine ("808/909"-style) synth
 * tom/kick technique is a sine oscillator whose pitch sweeps rapidly
 * downward right at the start of the hit, into a fast exponential
 * amplitude decay -- the same pitch-drop DEVICE `drum-kit-voice.ts`'s
 * kick model uses for a real membrane's tension release, but here it's
 * the entire sound (no membrane-mode partial bank at all: a genuine
 * single-oscillator electronic patch is the honest model, not an
 * approximation of a physical instrument) (docs/percussive-family-
 * research.md section 7, citing standard analog-drum-machine synthesis
 * design writeups of the 808/909 VCO-pitch-envelope-into-VCA
 * technique). `event.note` sets the resting (post-sweep) pitch, same
 * pitch-tracking convention as every other voice in this family.
 */
export interface SynthDrumProfile {
  name: string;
  decaySeconds: number;
  pitchDropStartMultiplier: number;
  pitchDropSeconds: number;
  clickGainFraction: number;
}

export const SYNTH_DRUM_PROFILE: SynthDrumProfile = {
  name: 'synth-drum',
  decaySeconds: 0.32,
  pitchDropStartMultiplier: 4,
  pitchDropSeconds: 0.045,
  clickGainFraction: 0.25,
};

function scheduleSynthDrumVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: SynthDrumProfile = SYNTH_DRUM_PROFILE,
  options: { destination?: AudioNodeLike } = {}
): ScheduledVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const destination = options.destination ?? audioContext.destination;
  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const vGain = velocityGain(event.velocity);
  const peak = PERCUSSIVE_VOICE_LEVEL * vGain;

  const noteGain = audioContext.createGain();
  noteGain.gain.setValueAtTime(1, startTime);
  noteGain.connect(destination);

  scheduleDecayingPartial(audioContext, noteGain, 'sine', fundamentalHz, startTime, profile.decaySeconds, peak, {
    startMultiplier: profile.pitchDropStartMultiplier,
    durationSeconds: profile.pitchDropSeconds,
  });
  // A short lowpass click standing in for the VCA's initial fast
  // transient -- the same short-noise-click device every struck/
  // electronic-drum voice in this package uses for its initial attack
  // snap, just a brief accent rather than a physical beater contact.
  scheduleNoiseBurst(audioContext, noteGain, startTime, 0.01, 'lowpass', 2500, profile.clickGainFraction * peak);

  return { event, startTime, stopTime: startTime + profile.decaySeconds + 0.02, assignment: { mode: 'silent' }, source: null, gainNode: noteGain };
}

// ---------------------------------------------------------------------
// Reverse Cymbal (119): metallic noise-burst with an INVERTED (rising)
// amplitude envelope -- a cymbal recording played backwards.
// ---------------------------------------------------------------------

/**
 * Reverse Cymbal is literally a real, well-known studio-production
 * technique: take a normal cymbal hit (sharp attack, slow decay) and
 * play the recording backwards, producing a slow amplitude swell that
 * peaks right at the (former) strike instant instead of decaying away
 * from it -- "reverse cymbal" / "reverse crash" is the actual named
 * technique used in music production (e.g. as a transition effect into
 * a downbeat), not an invented approximation
 * (docs/percussive-family-research.md section 8). Modeled here as the
 * SAME inharmonic metal-oscillator cluster `drum-kit-voice.ts` uses for
 * cymbals (`METAL_CLUSTER_RATIOS` through a highpass filter) plus a
 * highpass noise bed, both given a RISING (`scheduleNoiseBurst`'s
 * `'rise'` envelope / a matching rising oscillator-gain ramp) amplitude
 * shape instead of every other voice's decaying one -- the one voice in
 * this whole package whose defining feature is literally an inverted
 * envelope, which is exactly the real effect.
 */
export interface ReverseCymbalProfile {
  name: string;
  swellSeconds: number;
  highpassHz: number;
}

export const REVERSE_CYMBAL_PROFILE: ReverseCymbalProfile = {
  name: 'reverse-cymbal',
  swellSeconds: 0.9,
  highpassHz: 3000,
};

function scheduleReverseCymbalVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: ReverseCymbalProfile = REVERSE_CYMBAL_PROFILE,
  options: { destination?: AudioNodeLike } = {}
): ScheduledVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const destination = options.destination ?? audioContext.destination;
  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const vGain = velocityGain(event.velocity);
  const peak = PERCUSSIVE_VOICE_LEVEL * vGain;

  const noteGain = audioContext.createGain();
  noteGain.gain.setValueAtTime(1, startTime);
  noteGain.connect(destination);

  const clusterFilter = audioContext.createBiquadFilter();
  clusterFilter.type = 'highpass';
  clusterFilter.frequency.setValueAtTime(profile.highpassHz, startTime);
  clusterFilter.Q.setValueAtTime(0.7, startTime);
  clusterFilter.connect(noteGain);

  METAL_CLUSTER_RATIOS.forEach((ratio) => {
    const oscillator = audioContext.createOscillator();
    oscillator.type = 'sawtooth';
    oscillator.frequency.setValueAtTime(fundamentalHz * ratio, startTime);

    const gain = audioContext.createGain();
    // The rising (NOT decaying) envelope that is this voice's entire
    // point: near-silent at the strike-swell's start, climbing to peak
    // right at the swell's end (the "moment of impact" a forward
    // cymbal would have started from), then a hard stop -- a reversed
    // cymbal decay played forward in time.
    gain.gain.setValueAtTime(SILENCE_FLOOR, startTime);
    gain.gain.linearRampToValueAtTime(peak * 0.12, startTime + profile.swellSeconds);
    gain.gain.setValueAtTime(SILENCE_FLOOR, startTime + profile.swellSeconds + 0.01);

    oscillator.connect(gain);
    gain.connect(clusterFilter);
    oscillator.start(startTime);
    oscillator.stop(startTime + profile.swellSeconds + 0.03);
  });

  scheduleNoiseBurst(audioContext, noteGain, startTime, profile.swellSeconds, 'highpass', profile.highpassHz, 0.5 * peak, 'rise');

  return { event, startTime, stopTime: startTime + profile.swellSeconds + 0.03, assignment: { mode: 'silent' }, source: null, gainNode: noteGain };
}

// ---------------------------------------------------------------------
// Registry wiring
// ---------------------------------------------------------------------

function scheduleAsVoice(
  event: NoteEvent,
  assignment: PlaybackAssignment,
  voice: ScheduledVoice
): ScheduledVoice {
  return { ...voice, event, assignment };
}

export const tinkleBellVoice: InstrumentFamilyVoiceHandler = {
  name: TINKLE_BELL_PROFILE.name,
  programRange: [TINKLE_BELL_PROGRAM, TINKLE_BELL_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const voice = scheduleMetalBellVoice(audioContext, shiftedEvent, TINKLE_BELL_PROFILE, { destination: context.destination });
    return scheduleAsVoice(event, assignment, voice);
  },
};

export const agogoVoice: InstrumentFamilyVoiceHandler = {
  name: AGOGO_PROFILE.name,
  programRange: [AGOGO_PROGRAM, AGOGO_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const voice = scheduleMetalBellVoice(audioContext, shiftedEvent, AGOGO_PROFILE, { destination: context.destination });
    return scheduleAsVoice(event, assignment, voice);
  },
};

export const steelDrumsVoice: InstrumentFamilyVoiceHandler = {
  name: STEEL_DRUMS_PROFILE.name,
  programRange: [STEEL_DRUMS_PROGRAM, STEEL_DRUMS_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const voice = scheduleSteelDrumsVoice(audioContext, shiftedEvent, STEEL_DRUMS_PROFILE, { destination: context.destination });
    return scheduleAsVoice(event, assignment, voice);
  },
};

export const woodblockVoice: InstrumentFamilyVoiceHandler = {
  name: WOODBLOCK_PROFILE.name,
  programRange: [WOODBLOCK_PROGRAM, WOODBLOCK_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const voice = scheduleWoodblockVoice(audioContext, shiftedEvent, WOODBLOCK_PROFILE, { destination: context.destination });
    return scheduleAsVoice(event, assignment, voice);
  },
};

export const taikoDrumVoice: InstrumentFamilyVoiceHandler = {
  name: TAIKO_DRUM_PROFILE.name,
  programRange: [TAIKO_DRUM_PROGRAM, TAIKO_DRUM_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const voice = scheduleMembraneToneVoice(audioContext, shiftedEvent, TAIKO_DRUM_PROFILE, { destination: context.destination });
    return scheduleAsVoice(event, assignment, voice);
  },
};

export const melodicTomVoice: InstrumentFamilyVoiceHandler = {
  name: MELODIC_TOM_PROFILE.name,
  programRange: [MELODIC_TOM_PROGRAM, MELODIC_TOM_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const voice = scheduleMembraneToneVoice(audioContext, shiftedEvent, MELODIC_TOM_PROFILE, { destination: context.destination });
    return scheduleAsVoice(event, assignment, voice);
  },
};

export const synthDrumVoice: InstrumentFamilyVoiceHandler = {
  name: SYNTH_DRUM_PROFILE.name,
  programRange: [SYNTH_DRUM_PROGRAM, SYNTH_DRUM_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const voice = scheduleSynthDrumVoice(audioContext, shiftedEvent, SYNTH_DRUM_PROFILE, { destination: context.destination });
    return scheduleAsVoice(event, assignment, voice);
  },
};

export const reverseCymbalVoice: InstrumentFamilyVoiceHandler = {
  name: REVERSE_CYMBAL_PROFILE.name,
  programRange: [REVERSE_CYMBAL_PROGRAM, REVERSE_CYMBAL_PROGRAM],
  schedule(audioContext, event, shiftedEvent, assignment, context) {
    const voice = scheduleReverseCymbalVoice(audioContext, shiftedEvent, REVERSE_CYMBAL_PROFILE, { destination: context.destination });
    return scheduleAsVoice(event, assignment, voice);
  },
};

/** All eight handlers this module adds, in program order -- convenient
 * for splicing into `INSTRUMENT_FAMILY_VOICES` (`instrument-family-
 * voices.ts` itself is not touched by this file). */
export const PERCUSSIVE_FAMILY_VOICES: readonly InstrumentFamilyVoiceHandler[] = [
  tinkleBellVoice,
  agogoVoice,
  steelDrumsVoice,
  woodblockVoice,
  taikoDrumVoice,
  melodicTomVoice,
  synthDrumVoice,
  reverseCymbalVoice,
];

// Exported for tests/debugging: the internal per-voice schedule
// functions, same convention `strings-tail-voices.ts` uses for
// `scheduleTimpaniVoice`/`scheduleTremoloStringsVoice`.
export {
  scheduleMetalBellVoice,
  scheduleSteelDrumsVoice,
  scheduleWoodblockVoice,
  scheduleMembraneToneVoice,
  scheduleSynthDrumVoice,
  scheduleReverseCymbalVoice,
};

export type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
};
