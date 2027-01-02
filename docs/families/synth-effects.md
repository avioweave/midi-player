# Synth Effects family research notes (GM programs 96-103)

**Status:** overview-level notes only. This family has no real acoustic
instrument behind it at all — it is pure electronic sound-design
vocabulary. No dedicated voice model exists; every note here falls back
to the flat single-oscillator voice in `engine.ts`.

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

**No dedicated voice model**, and arguably none is meaningfully
well-defined for this family in the way it is for, say, Piano or even
Synth Lead's literal waveform names — "what does Acoustic Grand Piano's
voice sound like" has a real, researchable answer; "what does FX 6
(goblins)'s voice sound like" is an open creative/sound-design
question, not a research question. If this family is ever prioritized,
the right next step is picking a specific synthesis recipe per program
(granular/noise layers, ring modulation, reverse envelopes, etc.) as a
design decision, not acoustic research.

## References

None — deliberately, per this page's own honesty standard: there is no
real source to cite for synthesizer sound-effect *mood* categories.
