# Synth Lead family research notes (GM programs 80-87)

**Status:** overview-level research only — not a per-instrument deep
dive, and by its nature this family has no real acoustic source to
research at all. No dedicated voice model exists for this family; every
note here falls back to the flat single-oscillator voice in `engine.ts`.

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

**No dedicated voice model**, though honestly this is the family where
"flat oscillator fallback" is closest to actually correct by definition
for 80-81 (they're named after raw oscillator waveforms) — `engine.ts`'s
fallback specifically needs to check it's really emitting a square wave
for 80 and a sawtooth for 81 rather than always the same waveform
regardless of program (not verified in this pass; worth checking
`sample-bank.ts`'s `WAVEFORM_DEFS`/`resolvePlaybackAssignment()` mapping
as a follow-up). For 82-87, there is no real acoustic target to model
at all — the gap, if any, is synth sound-design (filter/noise/chiff
layering), not acoustics research.

## References

None beyond general synthesizer-waveform textbook facts (square/sawtooth
harmonic content) — this family is explicitly out of scope for
acoustic-instrument citation the way every other family above is.
