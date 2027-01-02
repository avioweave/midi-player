# Synth Effects family research notes (GM programs 96-103)

**Status:** overview-level notes only. This family has no real acoustic
instrument behind it at all — it is pure electronic sound-design
vocabulary. All eight programs (96-103) now have real, named
synthesis-technique voice models (filtered-noise droplets, FM
sidebands, exact sine ring modulation, discrete echo taps, continuous
pitch sweeps, filter sweeps) — see `docs/synth-effects-research.md` for
the full per-program breakdown and `src/synth-effects-family-voices.ts`
for the implementation. This page's own stated honesty standard still
holds: none of this is acoustic-instrument research, since none of
these eight programs names a real instrument.

## Instruments in this family

| Program | Name |
|---|---|
| 96 | FX 1 (rain) |
| 97 | FX 2 (soundtrack) |
| 98 | FX 3 (crystal) |
| 99 | FX 4 (atmosphere) |
| 100 | FX 5 (brightness) |
| 101 | FX 6 (goblins) |
| 102 | FX 7 (echoes) |
| 103 | FX 8 (sci-fi) |

## What's known about this family (honestly: nothing acoustic applies)

None of these eight programs names a real musical instrument. GM defines
them as descriptive *sound-design* categories for synthesizer/sampler
patches used as atmospheric or textural effects in a mix — "rain,"
"crystal," "goblins," "sci-fi," and so on describe the *mood/character*
a sound designer should aim for, not a physical sound-production
mechanism. There is no acoustics literature to cite for "FX 6
(goblins)" the way there is for, say, a clarinet's bore shape — the
honest statement for this entire family is that acoustic-instrument
research simply does not apply here, and pretending otherwise by
inventing plausible-sounding "harmonic structure" detail for these eight
programs would be fabrication, not research.

## Voice model status in this codebase

**All eight (96-103) now have dedicated voice models** (see
`docs/synth-effects-research.md`) — a specific synthesis recipe was
picked per program (filtered noise + pitched droplets for "rain", FM
sidebands for "crystal", exact sine ring modulation for "goblins",
discrete echo taps for "echoes", a continuous pitch sweep for
"sci-fi", etc.) as a design decision per this page's own framing, not
acoustic research, since none of these eight programs names a real
instrument.

## References

`docs/synth-effects-research.md` (per-program synthesis-technique
citations — FM sideband Bessel-function spectrum, the ring-modulation
product-to-sum identity, etc.). Beyond that: no acoustic-instrument
source applies here, per this page's own honesty standard.
