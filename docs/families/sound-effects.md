# Sound Effects family research notes (GM programs 120-127)

**Status:** overview-level notes only. This family is not musical
instruments at all — it's Foley/sample effects — so "acoustic voice
model" doesn't really apply the way it does for the rest of the
catalog. No dedicated voice model exists; every note here falls back to
the flat single-oscillator voice in `engine.ts`, which is a poor fit for
nearly all eight.

## Instruments in this family

| Program | Name |
|---|---|
| 120 | Guitar Fret Noise |
| 121 | Breath Noise |
| 122 | Seashore |
| 123 | Bird Tweet |
| 124 | Telephone Ring |
| 125 | Helicopter |
| 126 | Applause |
| 127 | Gunshot |

## What's known about this family (honestly: none of it is a tonal instrument)

Every program in this GM category is a **non-pitched sound effect or
recorded-sample target**, not a musical instrument with a
fundamental-plus-harmonics structure the way every other family above
has (even the noisiest instrument in this catalog, e.g. breath-heavy
shakuhachi, still has a real playable pitch):

- **Guitar Fret Noise (120) and Breath Noise (121)** are genuinely
  *performance-technique artifacts* of real instruments (left-hand
  fret/string squeak on guitar; audible breath on wind instruments) —
  they have a real physical source, but it's a broadband transient
  noise burst, not a tone, so they don't fit a pitched-oscillator model
  at all.
- **Seashore (122), Bird Tweet (123), Applause (126)** are
  environmental/recorded sounds — broadband or complex time-varying
  noise (surf, a crowd clapping) or a genuinely pitched but
  non-instrumental natural sound (birdsong, which *does* have real,
  interesting acoustics in the ornithology/bioacoustics literature, but
  that's a different research domain from instrument acoustics).
- **Telephone Ring (124) and Helicopter (125)** are mechanical/electronic
  sounds with their own real (and very different) physics — a ringer's
  electromagnetic bell/piezo tone vs. a helicopter rotor's periodic
  blade-pass acoustic signature — neither remotely resembling a musical
  instrument's harmonic structure.
- **Gunshot (127)** is an impulsive broadband transient (a very short,
  very loud, mostly-noise pressure spike), acoustically about as far
  from "a note with a pitch and timbre" as a sound can be.

## Voice model status in this codebase

**No dedicated voice model, and a flat sine/triangle/square/sawtooth
oscillator is a genuinely poor fit for essentially the entire family**
— these are better served by short noise bursts or actual sample
playback than by any pitched-oscillator synthesis, acoustic or
otherwise. If this family is ever prioritized, the right next step is a
noise-burst/sample-trigger fallback specifically for programs 120-127
rather than trying to model any of them as a tonal "voice."

## References

None in the instrument-acoustics sense — these are non-instrumental
sounds; citing instrument-acoustics literature for "Gunshot" or
"Helicopter" would be a category error, not real grounding.
