# Classic analog subtractive-synthesis engine

**Status:** shared opt-in engine (`src/subtractive-synth-voice.ts`), used by
Synth Bass 1/2 (`docs/bass-extended-research.md`) and Synth Strings 1/2
(`docs/ensemble-research.md`). Not acoustic-physical-modeling research --
this file documents the electronic-synthesis design it implements.

## Why this is architecturally different from every other voice model here

Every acoustic model in this package (`piano-acoustic-voice.ts`,
`plucked-string-voice.ts`, `bowed-string-voice.ts`, `brass-voice.ts`, ...)
is an ADDITIVE bank of harmonic-partial sine oscillators standing in for a
physical resonator's own vibrational modes. A classic analog bass/pad synth
patch is not modeling a physical resonator at all -- it genuinely IS a
harmonically-rich oscillator (sawtooth or square) shaped by a SUBTRACTIVE
resonant filter, so this file implements the real technique directly rather
than an additive approximation of it:

- `oscillator.type` set to `'sawtooth'`/`'square'` (both real
  `OscillatorNodeLike.type` values this engine already supports) --
  already rich in the harmonics a physical model would otherwise need many
  additive partials to approximate.
- A single resonant low-pass `BiquadFilterNodeLike`, whose CUTOFF
  FREQUENCY is itself an attack/decay/sustain/release envelope (a "filter
  sweep"), independent of the separate amplitude ADSR envelope -- the
  textbook VCO -> VCF -> VCA subtractive-synthesis signal path [1][2].

This is the classic "subtractive synthesis" architecture by name: you start
from a source that's ALREADY too bright/harmonically dense, and subtract
(filter away) part of its spectrum, rather than additively building a
spectrum up from nothing the way the acoustic models in this package do.

## Design choices

- **Filter-envelope "sweep" independent of amplitude.** A classic plucky
  analog-bass patch's defining character is the filter cutoff sweeping from
  a bright attack peak down to a darker sustain WHILE the amplitude itself
  may still be near its own peak -- a timbral transient independent of a
  loudness transient. `scheduleSubtractiveSynthVoice()`'s `filter` and
  `ampGain` nodes are driven by two separate envelopes for exactly this
  reason, rather than one shared gain/brightness curve.
- **Optional second detuned oscillator.** Real analog-bass/pad instruments
  (the Minimoog being the most famous example) commonly stack two or three
  oscillators with a slight detune for a thicker, slightly animated tone
  [1][2]. `secondOscillatorDetuneCents` makes this optional per profile
  (Synth Bass 2 and several ensemble-family pads use it; Synth Bass 1 does
  not).
- **Resonance (Q).** The filter's `resonanceQ` emphasizes energy right at
  the cutoff frequency -- the other defining half of the "resonant low-pass"
  analog-filter sound alongside the cutoff sweep itself [1][2].

## What this file does not do

- **No measured per-patch parameters** for any specific real synthesizer --
  every profile (`SYNTH_BASS_1_PROFILE`, `SYNTH_STRINGS_1_PROFILE`, etc.,
  defined in the files that USE this engine) is this prototype's own
  reasonable approximation of the classic analog-patch SHAPE, not a
  measured/reverse-engineered patch from a specific real instrument.
- **No filter-type variety** -- only a resonant LOWPASS is implemented
  (the most common analog-bass/pad filter mode); real analog synths
  commonly also offer highpass/bandpass/notch modes this prototype doesn't
  model.
- **No velocity-to-filter-envelope-amount mapping** -- velocity here only
  scales amplitude (`peakAmplitude`), not how far the filter sweep opens;
  many real synth-bass patches also map velocity to filter-envelope depth.

## References

[1] Moog, R. A., "Voltage-Controlled Electronic Music Modules," *Journal of
    the Audio Engineering Society*, 13(3), 200-206, 1965 -- the
    foundational VCO/VCF/VCA subtractive-synthesis architecture.

[2] Vail, M., *The Synthesizer: A Comprehensive Guide to Understanding,
    Programming, Playing, and Recording the Ultimate Electronic Music
    Instrument*, 2nd ed., Oxford University Press, 2014 -- classic
    analog-bass/pad patch design conventions (resonant-filter-swept
    sawtooth/square sources, multi-oscillator detune).
