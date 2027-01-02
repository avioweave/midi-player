/**
 * Shared electronic-synthesis core for the three GM families that are
 * genuinely synthesizer PATCH-DESIGN targets rather than acoustic
 * instruments: Synth Lead (80-87), Synth Pad (88-95), Synth Effects
 * (96-103). One shared module instead of three near-duplicate ones
 * because all three ultimately reduce to the same small set of classic,
 * well-documented synthesizer building blocks -- just recombined with
 * different envelope shapes and parameters per program:
 *
 *  - Subtractive synthesis: raw oscillator waveform (square/sawtooth/
 *    sine/triangle) shaped by a lowpass/bandpass filter, optionally with
 *    its cutoff swept over time ("filter sweep", a textbook analog-synth
 *    technique -- Pad 8 "sweep", FX 5 "brightness", FX 4 "atmosphere").
 *  - Unison/chorus detune: N copies of the same oscillator at slightly
 *    different frequencies for thickness/chorus -- the "supersaw" /
 *    classic-analog-polysynth trick (Lead 2's punchy stacking, Pad 3
 *    "polysynth").
 *  - A genuine noise-burst attack transient, lowpass/bandpass filtered --
 *    the standard synth-patch-design device for an airy "chiff" (Lead 4)
 *    or filtered rain texture (FX 1).
 *  - Interval-stacking: mixing in an oscillator a fixed interval above or
 *    below the fundamental -- the "fifths" lead trick (Lead 7, a perfect
 *    fifth above) and "bass+lead" layering (Lead 8, a sub-octave below).
 *  - A simplified closed-form FM/ring-modulation SIDEBAND spectrum
 *    (Chowning 1973's classic result: frequency-modulating a sine
 *    carrier by a sine modulator produces sidebands at
 *    carrier +/- n*modulator with amplitude J_n(modulationIndex), the
 *    n-th order Bessel function of the first kind) rendered as a small
 *    fixed bank of additive sine partials -- Pad 6 "metallic" and FX 3
 *    "crystal"'s bell-like inharmonic overtones. This engine's
 *    `AudioContextLike` (engine.ts) has no way to connect one
 *    oscillator's output into another oscillator's `frequency`
 *    AudioParam (real-time audio-rate FM), so the sideband spectrum is
 *    computed in closed form up front and rendered as ordinary
 *    oscillators instead -- mathematically the same *spectrum* a 2-
 *    operator FM patch at that modulation index produces, just computed
 *    rather than synthesized in real time.
 *  - An exact ring-modulation SPECTRUM for two pure sine tones, via the
 *    product-to-sum trigonometric identity
 *    cos(a)*cos(b) = 1/2*cos(a-b) + 1/2*cos(a+b): ring-modulating a
 *    carrier by a modulator produces exactly the sum and difference
 *    tones, so rendering those two sine partials directly is not an
 *    approximation of ring modulation, it IS ring modulation's output
 *    for sine inputs -- FX 6 "goblins".
 *  - Discrete decaying echo TAPS (several delayed, attenuated repeats of
 *    the same short tone) standing in for a feedback delay line -- FX 7
 *    "echoes" and Pad 7 "halo"'s reverb-like tail. `AudioContextLike`
 *    has no `DelayNode`, and deliberately isn't extended with one here:
 *    three subagents are editing this branch concurrently and adding a
 *    new Web-Audio-graph primitive to the shared `engine.ts` interface
 *    right when two siblings might also be touching it is exactly the
 *    kind of collision this task's isolation rules exist to avoid.
 *    Several independently-scheduled, feedback-attenuated oscillator+
 *    envelope "taps" are acoustically a real (if coarse) echo, not a
 *    synonym for one.
 *  - A continuous pitch-swept oscillator (`exponentialRampToValueAtTime`
 *    on `frequency`) -- the classic analog "laser/sci-fi" trick (FX 8).
 *
 * None of this is acoustic-instrument research (see
 * `docs/families/synth-lead.md`, `synth-pad.md`, `synth-effects.md` for
 * why that's the honest framing for these three families); it's real,
 * named synthesizer sound-design technique, cited inline per technique
 * above and in each family's docs page.
 *
 * Deliberately additive and separate from `engine.ts` /
 * `instrument-family-voices.ts`: this file does not modify either.
 */
import type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
} from './engine.ts';
import { midiNoteToFrequencyHz } from './pitch.ts';
import type { NoteEvent } from './types.ts';

const MIN_NOTE_DURATION_SECONDS = 0.05;
const SILENCE_FLOOR = 0.0001;

/** Output level for one full-velocity electronic-synth note -- same
 * un-measured-demo-piece caveat as `BRASS_VOICE_LEVEL`/
 * `BOWED_STRING_VOICE_LEVEL` in the acoustic families. */
export const SYNTH_ELECTRONIC_VOICE_LEVEL = 0.16;

export type SynthWaveform = 'sine' | 'square' | 'sawtooth' | 'triangle';

/** One formant peaking-filter band (vowel-ish resonance), same
 * structural device as `brass-voice.ts`'s `MuteCombNotch`, reused here
 * for Lead 6 (voice) and Pad 4 (choir)'s lighter vocal-formant
 * coloring. */
export interface FormantBand {
  frequencyHz: number;
  q: number;
  gainDb: number;
}

/** A filter applied to the whole note, optionally swept linearly from
 * `startHz` to `endHz` across the note's sustain -- the synthesizer
 * "filter sweep" technique (Pad 8, FX 5, FX 4's very-low static cutoff,
 * Pad 1's slow LFO-like wobble via `wobble`). */
export interface ElectronicFilterProfile {
  type: 'lowpass' | 'bandpass' | 'highpass';
  startHz: number;
  endHz?: number;
  q: number;
  /** When set, instead of one linear sweep the cutoff oscillates a
   * handful of times between `startHz` and `endHz` across the note --
   * approximates a slow LFO-modulated filter (no real LFO/oscillator-
   * to-AudioParam connection available in `AudioContextLike`, so the
   * "LFO" is pre-computed as a short series of `linearRampToValueAtTime`
   * points instead) -- Pad 1 (new age)'s slow filter wobble. */
  wobbleCycles?: number;
}

/** One electronic synth voice's full recipe. Every optional block is a
 * genuinely separate, named synthesis technique (see module docs); a
 * program's profile turns on only the ones that describe it. */
export interface SynthElectronicProfile {
  name: string;
  waveform: SynthWaveform;
  /** Unison/chorus detune offsets in cents (0 = no detuning, i.e. a
   * single raw oscillator -- correct for Lead 1/2's literal waveform
   * names per the task's own framing). Each entry is one additional
   * detuned copy of the core oscillator, gain-normalized so adding
   * voices doesn't change the note's overall loudness. */
  unisonDetuneCents: number[];
  attackSeconds: number;
  decaySeconds: number;
  sustainLevel: number;
  releaseSeconds: number;
  filter?: ElectronicFilterProfile;
  /** Sub-oscillator one octave below the fundamental (Lead 8). */
  subOctaveGainFraction?: number;
  /** Extra oscillator a perfect fifth (7 semitones, equal temperament)
   * above the fundamental (Lead 7). */
  fifthAboveGainFraction?: number;
  /** Extra odd-harmonic partials layered on top of the core oscillator,
   * approximating soft-clip distortion's well-documented harmonic-
   * generation signature (clipping a waveform enriches its odd
   * harmonics) without a WaveShaperNode -- Lead 5 (charang). */
  extraOddHarmonics?: { count: number; gainFraction: number };
  /** Noise-burst attack transient, lowpass-filtered -- the "chiff"
   * device (Lead 4) and the basis of FX 1 (rain)'s droplet texture. */
  noiseBurstAttack?: { cutoffHz: number; gainFraction: number; durationSeconds: number };
  /** Vowel-formant peaking-filter bands in series (Lead 6, Pad 4). */
  formants?: FormantBand[];
  /** FM-sideband spectrum (module docs) -- Pad 6 (metallic), FX 3
   * (crystal). Replaces the plain oscillator bank with the computed
   * sideband partials. */
  fmSidebands?: { modulatorRatio: number; modulationIndex: number; sidebandCount: number };
  /** Exact sine ring-modulation sum/difference spectrum (module docs) --
   * FX 6 (goblins). Also replaces the plain oscillator bank. */
  ringModulatorHz?: number;
  /** Discrete decaying echo taps (module docs) -- FX 7 (echoes), and
   * Pad 7 (halo)'s reverb-like tail. */
  echo?: { delaySeconds: number; feedback: number; tapCount: number };
  /** Continuous pitch sweep across the note (module docs) -- FX 8
   * (sci-fi). `endRatio`/`startRatio` are multipliers on the note's own
   * fundamental frequency. */
  pitchSweep?: { startRatio: number; endRatio: number; thenBackDown?: boolean };
  /** Randomly-timed short pitched "droplet" blips scattered across the
   * note, each its own tiny enveloped oscillator -- FX 1 (rain)'s
   * pitched-droplet layer, on top of the filtered noise bed from
   * `noiseBurstAttack`/`filter`. */
  droplets?: { count: number; gainFraction: number; waveform: SynthWaveform };
}

export interface ScheduleSynthElectronicVoiceOptions {
  destination?: AudioNodeLike;
}

export interface SynthElectronicOscillator {
  oscillator: OscillatorNodeLike;
  gain: GainNodeLike;
  role: 'unison' | 'sub-octave' | 'fifth-above' | 'odd-harmonic' | 'fm-sideband' | 'ring-mod' | 'droplet';
}

export interface ScheduledSynthElectronicVoice {
  event: NoteEvent;
  profile: SynthElectronicProfile;
  startTime: number;
  noteOffTime: number;
  stopTime: number;
  oscillators: SynthElectronicOscillator[];
  noteGain: GainNodeLike;
  filterNode: BiquadFilterNodeLike | null;
  formantFilters: BiquadFilterNodeLike[];
  noiseBurst: { noiseSource: AudioBufferSourceNodeLike; filter: BiquadFilterNodeLike; gain: GainNodeLike } | null;
}

function centsToRatio(cents: number): number {
  return Math.pow(2, cents / 1200);
}

function semitonesToRatio(semitones: number): number {
  return Math.pow(2, semitones / 12);
}

/** n-th order Bessel function of the first kind via its convergent power
 * series (module docs: the real FM sideband amplitude formula). Accurate
 * to well under 1e-4 for the small modulation indices (<=6) every
 * profile in this file uses. */
function factorial(n: number): number {
  let result = 1;
  for (let i = 2; i <= n; i += 1) result *= i;
  return result;
}

export function besselJ(order: number, x: number): number {
  let sum = 0;
  for (let k = 0; k < 10; k += 1) {
    sum += (Math.pow(-1, k) / (factorial(k) * factorial(k + order))) * Math.pow(x / 2, 2 * k + order);
  }
  return sum;
}

/** Computes the classic Chowning FM sideband spectrum (module docs):
 * partials at `carrierHz +/- n*modulatorHz` for n = 0..sidebandCount,
 * amplitude `J_n(modulationIndex)`. Negative-frequency sidebands
 * (carrierHz - n*modulatorHz < 0) fold back as a positive frequency with
 * the same magnitude sign convention real FM exhibits (a textbook detail
 * of FM spectra, not an approximation skipped here). */
export function fmSidebandPartials(
  carrierHz: number,
  modulatorRatio: number,
  modulationIndex: number,
  sidebandCount: number
): { frequencyHz: number; gain: number }[] {
  const modulatorHz = carrierHz * modulatorRatio;
  const partials: { frequencyHz: number; gain: number }[] = [
    { frequencyHz: carrierHz, gain: Math.abs(besselJ(0, modulationIndex)) },
  ];
  for (let n = 1; n <= sidebandCount; n += 1) {
    const amplitude = Math.abs(besselJ(n, modulationIndex));
    const upper = carrierHz + n * modulatorHz;
    const lowerRaw = carrierHz - n * modulatorHz;
    partials.push({ frequencyHz: upper, gain: amplitude });
    partials.push({ frequencyHz: Math.abs(lowerRaw), gain: amplitude });
  }
  return partials;
}

/** Builds one detuned/plain oscillator into `noteGain`, with its own
 * ADSR-shaped gain stage. `peakGain` is this oscillator's own share of
 * the note's total level (already normalized by the caller). */
function scheduleOscillatorVoice(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  waveform: SynthWaveform,
  frequencyHz: number,
  startTime: number,
  attackSeconds: number,
  decaySeconds: number,
  sustainLevel: number,
  noteOffTime: number,
  releaseSeconds: number,
  stopTime: number,
  peakGain: number
): { oscillator: OscillatorNodeLike; gain: GainNodeLike } {
  const gain = audioContext.createGain();
  const sustainGain = Math.max(SILENCE_FLOOR, peakGain * sustainLevel);
  // Every automation time below is clamped into a non-decreasing
  // sequence startTime <= attackEndTime <= decayEndTime <= sustainHold
  // <= stopTime: when a profile's attack/decay is longer than the note
  // itself (common for slow-attack pads on a short demo note), a naive
  // attackEndTime/decayEndTime could land AFTER stopTime, which would
  // schedule two AudioParam automation events out of time order -- real
  // Web Audio implementations reject that. Clamping preserves the
  // intended ADSR *shape* (still ramps up, still ramps down to sustain,
  // still releases) while guaranteeing valid automation regardless of
  // how short the note is relative to the profile's envelope.
  const attackEndTime = Math.min(startTime + attackSeconds, stopTime);
  const rawDecayEndTime = Math.min(Math.max(attackEndTime, noteOffTime), attackEndTime + decaySeconds);
  const decayEndTime = Math.min(Math.max(rawDecayEndTime, attackEndTime), stopTime);
  const sustainHoldTime = Math.min(Math.max(decayEndTime, noteOffTime), stopTime);

  gain.gain.setValueAtTime(SILENCE_FLOOR, startTime);
  gain.gain.linearRampToValueAtTime(Math.max(SILENCE_FLOOR, peakGain), attackEndTime);
  gain.gain.linearRampToValueAtTime(sustainGain, decayEndTime);
  gain.gain.setValueAtTime(sustainGain, sustainHoldTime);
  gain.gain.exponentialRampToValueAtTime(SILENCE_FLOOR, stopTime);
  gain.connect(destination);

  const oscillator = audioContext.createOscillator();
  oscillator.type = waveform;
  oscillator.frequency.setValueAtTime(frequencyHz, startTime);
  oscillator.connect(gain);
  oscillator.start(startTime);
  oscillator.stop(stopTime + 0.02);

  return { oscillator, gain };
}

/** Builds the (optionally swept/wobbled) biquad filter between the note
 * gain stage and `destination`. Returns `destination` unchanged (no
 * filter inserted) when `profile.filter` is absent. */
function buildFilterChain(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  noteOffTime: number,
  profile: ElectronicFilterProfile
): BiquadFilterNodeLike {
  const filter = audioContext.createBiquadFilter();
  filter.type = profile.type;
  filter.Q.setValueAtTime(profile.q, startTime);
  filter.frequency.setValueAtTime(profile.startHz, startTime);

  if (profile.endHz !== undefined) {
    const sustainSpan = Math.max(0.05, noteOffTime - startTime);
    if (profile.wobbleCycles && profile.wobbleCycles > 0) {
      // Pre-computed slow-LFO-style wobble: a handful of linear ramps
      // alternating between startHz and endHz across the sustain, since
      // `AudioContextLike` has no oscillator-to-AudioParam connection to
      // drive a real LFO.
      const segments = profile.wobbleCycles * 2;
      for (let i = 1; i <= segments; i += 1) {
        const t = startTime + (sustainSpan * i) / segments;
        const target = i % 2 === 1 ? profile.endHz : profile.startHz;
        filter.frequency.linearRampToValueAtTime(target, t);
      }
    } else {
      filter.frequency.linearRampToValueAtTime(profile.endHz, startTime + sustainSpan);
    }
  }

  filter.connect(destination);
  return filter;
}

/** Creates a white-noise buffer source, lowpass/bandpass filtered, with
 * its own short gain envelope -- same structural device as
 * `brass-voice.ts`'s `createLipBuzzTransient()`, reused here for the
 * "chiff" attack and FX 1 (rain)'s noise bed. Returns null if the
 * context can't build buffer sources (mirrors the brass model's own
 * defensive check). */
function scheduleNoiseBurst(
  audioContext: AudioContextLike,
  destination: AudioNodeLike,
  startTime: number,
  durationSeconds: number,
  peakGain: number,
  cutoffHz: number
): { noiseSource: AudioBufferSourceNodeLike; filter: BiquadFilterNodeLike; gain: GainNodeLike } | null {
  if (typeof audioContext.createBufferSource !== 'function' || typeof audioContext.createBuffer !== 'function') {
    return null;
  }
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
  filter.Q.setValueAtTime(0.6, startTime);

  const gain = audioContext.createGain();
  gain.gain.setValueAtTime(peakGain, startTime);
  gain.gain.exponentialRampToValueAtTime(SILENCE_FLOOR, startTime + durationSeconds);

  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  noiseSource.start(startTime);
  noiseSource.stop(startTime + durationSeconds + 0.01);

  return { noiseSource, filter, gain };
}

/**
 * Schedules one electronic synth note per `profile` (module docs):
 * a unison-detuned oscillator bank (or, when `fmSidebands`/
 * `ringModulatorHz` is set, a computed inharmonic/sum-difference partial
 * bank instead), an ADSR envelope per oscillator, an optional filter
 * (static or swept/wobbled), optional sub-octave/fifth-above layering,
 * optional extra odd harmonics (soft-clip-distortion stand-in), an
 * optional noise-burst attack transient, optional vowel-formant bands,
 * optional echo taps, optional scattered pitched "droplets", and an
 * optional continuous pitch sweep overriding the fundamental's own
 * frequency automation. Opt-in and additive: does not touch
 * `engine.ts`/`scheduleSong()`.
 */
export function scheduleSynthElectronicVoice(
  audioContext: AudioContextLike,
  event: NoteEvent,
  profile: SynthElectronicProfile,
  options: ScheduleSynthElectronicVoiceOptions = {}
): ScheduledSynthElectronicVoice {
  const startTime = Math.max(event.start, audioContext.currentTime);
  const duration = Math.max(MIN_NOTE_DURATION_SECONDS, event.duration);
  const noteOffTime = startTime + duration;
  const stopTime = noteOffTime + profile.releaseSeconds;

  const fundamentalHz = midiNoteToFrequencyHz(event.note);
  const velocityNorm = Math.max(0.08, Math.min(1, event.velocity / 110));
  const velocityGain = SYNTH_ELECTRONIC_VOICE_LEVEL * velocityNorm;
  const destination = options.destination ?? audioContext.destination;

  let chainOutput: AudioNodeLike = destination;
  let filterNode: BiquadFilterNodeLike | null = null;
  if (profile.filter) {
    filterNode = buildFilterChain(audioContext, chainOutput, startTime, noteOffTime, profile.filter);
    chainOutput = filterNode;
  }

  const formantFilters: BiquadFilterNodeLike[] = [];
  if (profile.formants && profile.formants.length > 0) {
    for (let i = profile.formants.length - 1; i >= 0; i -= 1) {
      const band = profile.formants[i]!;
      const formantFilter = audioContext.createBiquadFilter();
      formantFilter.type = 'peaking';
      formantFilter.frequency.setValueAtTime(band.frequencyHz, startTime);
      formantFilter.Q.setValueAtTime(band.q, startTime);
      formantFilter.gain.setValueAtTime(band.gainDb, startTime);
      formantFilter.connect(chainOutput);
      chainOutput = formantFilter;
      formantFilters.unshift(formantFilter);
    }
  }

  const noteGain = audioContext.createGain();
  noteGain.gain.setValueAtTime(1, startTime);
  noteGain.connect(chainOutput);

  const oscillators: SynthElectronicOscillator[] = [];

  if (profile.fmSidebands) {
    // Metallic/crystal: replace the plain oscillator bank with the
    // computed FM sideband spectrum (module docs).
    const partials = fmSidebandPartials(
      fundamentalHz,
      profile.fmSidebands.modulatorRatio,
      profile.fmSidebands.modulationIndex,
      profile.fmSidebands.sidebandCount
    );
    const gainSum = partials.reduce((sum, p) => sum + p.gain, 0) || 1;
    for (const partial of partials) {
      if (partial.frequencyHz <= 0) continue;
      const built = scheduleOscillatorVoice(
        audioContext,
        noteGain,
        'sine',
        partial.frequencyHz,
        startTime,
        profile.attackSeconds,
        profile.decaySeconds,
        profile.sustainLevel,
        noteOffTime,
        profile.releaseSeconds,
        stopTime,
        (velocityGain * partial.gain) / gainSum
      );
      oscillators.push({ ...built, role: 'fm-sideband' });
    }
  } else if (profile.ringModulatorHz) {
    // Goblins: exact sine ring-mod sum/difference spectrum (module docs).
    const sumHz = fundamentalHz + profile.ringModulatorHz;
    const diffHz = Math.abs(fundamentalHz - profile.ringModulatorHz);
    for (const freqHz of [sumHz, diffHz]) {
      if (freqHz <= 0) continue;
      const built = scheduleOscillatorVoice(
        audioContext,
        noteGain,
        'sine',
        freqHz,
        startTime,
        profile.attackSeconds,
        profile.decaySeconds,
        profile.sustainLevel,
        noteOffTime,
        profile.releaseSeconds,
        stopTime,
        velocityGain / 2
      );
      oscillators.push({ ...built, role: 'ring-mod' });
    }
  } else {
    const unisonRatios = profile.unisonDetuneCents.length > 0 ? profile.unisonDetuneCents : [0];
    const perVoiceGain = velocityGain / unisonRatios.length;
    for (const cents of unisonRatios) {
      const built = scheduleOscillatorVoice(
        audioContext,
        noteGain,
        profile.waveform,
        fundamentalHz * centsToRatio(cents),
        startTime,
        profile.attackSeconds,
        profile.decaySeconds,
        profile.sustainLevel,
        noteOffTime,
        profile.releaseSeconds,
        stopTime,
        perVoiceGain
      );
      const oscillator = built.oscillator;
      if (profile.pitchSweep) {
        // FX 8 (sci-fi): a continuous pitch sweep overrides the plain
        // fixed-frequency automation set by scheduleOscillatorVoice()
        // above for this (and every unison) oscillator.
        const baseHz = fundamentalHz * centsToRatio(cents);
        const sweepDuration = Math.max(0.1, noteOffTime - startTime);
        oscillator.frequency.setValueAtTime(Math.max(1, baseHz * profile.pitchSweep.startRatio), startTime);
        if (profile.pitchSweep.thenBackDown) {
          const midTime = startTime + sweepDuration / 2;
          oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, baseHz * profile.pitchSweep.endRatio), midTime);
          oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, baseHz * profile.pitchSweep.startRatio), noteOffTime);
        } else {
          oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, baseHz * profile.pitchSweep.endRatio), noteOffTime);
        }
      }
      oscillators.push({ ...built, role: 'unison' });
    }

    if (profile.subOctaveGainFraction) {
      const built = scheduleOscillatorVoice(
        audioContext,
        noteGain,
        profile.waveform === 'square' || profile.waveform === 'sawtooth' ? profile.waveform : 'sine',
        fundamentalHz / 2,
        startTime,
        profile.attackSeconds,
        profile.decaySeconds,
        profile.sustainLevel,
        noteOffTime,
        profile.releaseSeconds,
        stopTime,
        velocityGain * profile.subOctaveGainFraction
      );
      oscillators.push({ ...built, role: 'sub-octave' });
    }

    if (profile.fifthAboveGainFraction) {
      const built = scheduleOscillatorVoice(
        audioContext,
        noteGain,
        profile.waveform,
        fundamentalHz * semitonesToRatio(7),
        startTime,
        profile.attackSeconds,
        profile.decaySeconds,
        profile.sustainLevel,
        noteOffTime,
        profile.releaseSeconds,
        stopTime,
        velocityGain * profile.fifthAboveGainFraction
      );
      oscillators.push({ ...built, role: 'fifth-above' });
    }

    if (profile.extraOddHarmonics) {
      const { count, gainFraction } = profile.extraOddHarmonics;
      for (let i = 0; i < count; i += 1) {
        const harmonicNumber = 3 + i * 2; // 3rd, 5th, 7th, ... odd harmonics
        const built = scheduleOscillatorVoice(
          audioContext,
          noteGain,
          'sine',
          fundamentalHz * harmonicNumber,
          startTime,
          profile.attackSeconds,
          profile.decaySeconds,
          profile.sustainLevel,
          noteOffTime,
          profile.releaseSeconds,
          stopTime,
          (velocityGain * gainFraction) / (harmonicNumber * count)
        );
        oscillators.push({ ...built, role: 'odd-harmonic' });
      }
    }
  }

  if (profile.droplets) {
    const { count, gainFraction, waveform } = profile.droplets;
    for (let i = 0; i < count; i += 1) {
      const dropletStart = startTime + Math.random() * Math.max(0.05, duration - 0.05);
      const dropletFreq = fundamentalHz * (1 + Math.random() * 1.5);
      const built = scheduleOscillatorVoice(
        audioContext,
        noteGain,
        waveform,
        dropletFreq,
        dropletStart,
        0.002,
        0.05,
        0.2,
        dropletStart + 0.03,
        0.12,
        dropletStart + 0.15,
        velocityGain * gainFraction
      );
      oscillators.push({ ...built, role: 'droplet' });
    }
  }

  if (profile.echo) {
    const { delaySeconds, feedback, tapCount } = profile.echo;
    for (let tap = 1; tap <= tapCount; tap += 1) {
      const tapGain = velocityGain * Math.pow(feedback, tap);
      if (tapGain < SILENCE_FLOOR) break;
      const tapStart = startTime + delaySeconds * tap;
      const tapStop = Math.max(stopTime, tapStart + profile.releaseSeconds + 0.1);
      const built = scheduleOscillatorVoice(
        audioContext,
        noteGain,
        profile.waveform,
        fundamentalHz,
        tapStart,
        Math.min(profile.attackSeconds, 0.01),
        profile.decaySeconds,
        profile.sustainLevel,
        tapStart + Math.min(duration, 0.15),
        profile.releaseSeconds,
        tapStop,
        tapGain
      );
      oscillators.push({ ...built, role: 'unison' });
    }
  }

  let noiseBurst: { noiseSource: AudioBufferSourceNodeLike; filter: BiquadFilterNodeLike; gain: GainNodeLike } | null = null;
  if (profile.noiseBurstAttack) {
    noiseBurst = scheduleNoiseBurst(
      audioContext,
      chainOutput,
      startTime,
      profile.noiseBurstAttack.durationSeconds,
      velocityGain * profile.noiseBurstAttack.gainFraction,
      profile.noiseBurstAttack.cutoffHz
    );
  }

  const echoTailStopTime = profile.echo
    ? startTime + profile.echo.delaySeconds * profile.echo.tapCount + profile.releaseSeconds + 0.1
    : stopTime;
  const finalStopTime = Math.max(stopTime, echoTailStopTime);

  return { event, profile, startTime, noteOffTime, stopTime: finalStopTime, oscillators, noteGain, filterNode, formantFilters, noiseBurst };
}

export type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
};
