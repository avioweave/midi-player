# Synth Lead family research notes (GM programs 80-87)

**Status:** overview-level research only — not a per-instrument deep
dive, and by its nature this family has no real acoustic source to
research at all. Programs 81-87 now have real, named synthesis-
technique voice models (detuned-unison sawtooth, noise-burst "chiff",
soft-clip-distortion stand-in, vocal-formant filtering, interval
stacking) — see `docs/synth-lead-research.md` for the full per-program
breakdown and `src/synth-lead-family-voices.ts` for the implementation.
Program 80 (Lead 1, square) already reports a voice model via a
pre-existing mapping (see `docs/synth-lead-research.md`'s "mapping
note" for details); everything else in GM falls back to the flat
single-oscillator voice in `engine.ts`.

## Instruments in this family

| Program | Name |
|---|---|
| 80 | Lead 1 (square) |
| 81 | Lead 2 (sawtooth) |
| 82 | Lead 3 (calliope) |
| 83 | Lead 4 (chiff) |
| 84 | Lead 5 (charang) |
| 85 | Lead 6 (voice) |
| 86 | Lead 7 (fifths) |
| 87 | Lead 8 (bass + lead) |

## What's known about this family (honestly: not much acoustics applies)

Unlike every family above, Synth Lead is **not** a set of real
instruments with physical acoustics to research — GM defines these as
synthesizer *patch-design targets*, and the names directly describe
synthesizer building blocks rather than physical sound sources:

- **Lead 1 (square, 80) and Lead 2 (sawtooth, 81)** are literally named
  after classic analog-synth oscillator waveforms — the "research" here
  is just the waveform's own harmonic content (square = odd harmonics
  only at 1/n amplitude rolloff; sawtooth = full harmonic series at 1/n
  rolloff), which is textbook synthesis, not instrument acoustics.
- **Lead 3 (calliope, 82)** evokes a steam calliope (an organ-like
  instrument played with actual steam whistles) — a real acoustic
  referent, but GM's own use of the name is clearly "a bright,
  whistle-like synth tone reminiscent of one," not a request to model
  steam-whistle physics specifically.
- **Lead 4 (chiff, 83)** names a specific synth-design element (a short
  noise/transient "chiff" at note onset, imitating an organ pipe's or
  flute's breathy attack) layered onto a tone — again a synthesizer
  design idiom, not an instrument.
- **Lead 5 (charang, 84)** and **Lead 7 (fifths, 86)** are GM-era synth
  patch names without a clear real-instrument referent at all (charang
  is typically a distorted/detuned lead patch; fifths stacks a tone with
  its own fifth interval) — there's no acoustic instrument to cite.
- **Lead 6 (voice, 85)** evokes the human voice (see the Ensemble
  family's real vocal-acoustics note, `ensemble.md`) but, like calliope
  above, as a synth-patch target rather than a request to model vocal
  folds/formants.
- **Lead 8 (bass + lead, 87)** names a layering convention (a lead tone
  doubled an octave down with a bass-register tone), a mixing/arranging
  idea, not an acoustic source.

## Voice model status in this codebase

**81-87 now have dedicated voice models** (see
`docs/synth-lead-research.md`). Lead 2 (81, sawtooth) is deliberately
still a plain oscillator, per this family's own framing — it's named
after the raw waveform, so that IS the correct model, just with a
punchy ADSR and a light unison detune added for thickness. 80 reports a
model too, but via what looks like a pre-existing off-by-one mapping
bug routing it through the calliope voice instead of a square-wave
lead; see the research doc's mapping note (out of scope to fix in this
pass).

## References

`docs/synth-lead-research.md` (per-program synthesis-technique
citations: classic analog-synth sound design, Chowning's FM sideband
formula where reused, soft-clip-distortion's harmonic-enrichment
signature). Beyond that: general synthesizer-waveform textbook facts
(square/sawtooth harmonic content) — this family remains out of scope
for acoustic-instrument citation the way every other family above is.
