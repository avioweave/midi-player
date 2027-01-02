# Chromatic Percussion family research notes (GM programs 8-15)

**Status:** overview-level research only — not yet a per-instrument deep
dive like Piano's. No dedicated voice model exists for any program in
this family; every note here currently falls back to the flat
single-oscillator voice in `engine.ts` (`src/instrument-family-voices.ts`
only registers a handler for Piano 0-7 today).

## Instruments in this family

| Program | Name |
|---|---|
| 8 | Celesta |
| 9 | Glockenspiel |
| 10 | Music Box |
| 11 | Vibraphone |
| 12 | Marimba |
| 13 | Xylophone |
| 14 | Tubular Bells |
| 15 | Dulcimer |

## What's known about this family's acoustics

Programs 8-14 are all **struck idiophones** — tuned bars, tines, or
tubes, not strings or air columns — so their defining acoustic trait is
an **inharmonic** overtone spectrum fixed by the resonator's *shape*, not
a near-integer harmonic series:

- **Marimba and xylophone** use free-free wooden bars with an undercut
  arch on the underside; the undercut is specifically profiled to tune
  the bar's 2nd partial close to 4× the fundamental (marimba) so the tube
  resonator mounted below can reinforce it, giving a comparatively
  "musical" (though still inharmonic) struck-bar tone [1].
- **Glockenspiel, celesta, and tubular bells** use straight (non-undercut)
  metal bars/tubes whose natural partials sit at much less tidy ratios —
  this is the well-documented reason orchestral bells/chimes sound
  "bell-like" rather than pitched-note-like even when tuned to a
  nominal fundamental [1].
- **Vibraphone** adds a further mechanism neither marimba nor
  glockenspiel has: motor-driven rotating discs inside each tube
  resonator that periodically occlude the tube opening, producing the
  instrument's signature amplitude tremolo — an effect with no string-
  or bar-physics analogue, closer to a rotating-baffle Leslie speaker
  than to anything else in this family [1].
- **Celesta and music box** are both small hammered/plucked-tine
  mechanisms (a piano-style hammer-and-keyboard action for celesta; a
  rotating pinned cylinder plucking a steel comb for music box) over a
  small wood resonator box, giving a softer, more damped attack than the
  larger concert bars above.
- **Dulcimer** (GM's naming is ambiguous between the struck *hammered
  dulcimer*, a trapezoidal zither struck with small mallets, and the
  fretted Appalachian dulcimer, which is bowed/strummed) is the one
  instrument in this family built on **strings over a soundboard**
  rather than a free bar — its spectrum is accordingly much closer to
  harmonic than the rest of the family, more like a small hammered
  piano/zither than like a glockenspiel.

## Voice model status in this codebase

**No dedicated voice model.** All eight programs fall back to
`engine.ts`'s flat single-oscillator voice via the fixed `MIN_RELEASE_SECONDS`
exponential-decay envelope — there is no bar-mode/inharmonic-partial
synthesis, no vibraphone tremolo, and no hammer/mallet transient for any
of them. A real model for this family (likely split at minimum into
"undercut wooden bar" vs. "straight metal bar/tube" vs. "struck/plucked
string" sub-groups, given how different those three mechanisms are
acoustically) is future work, not yet started.

## References

1. Fletcher, N.H. & Rossing, T.D., *The Physics of Musical Instruments*,
   2nd ed., Springer, 1998 — Ch. 19 "Percussion Instruments: Bars and
   Plates" (undercut-bar tuning, bar/tube inharmonic partial ratios,
   vibraphone tremolo mechanism).
