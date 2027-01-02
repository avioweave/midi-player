# Reed family research notes (GM programs 64-71)

**Status:** overview-level research only — not a per-instrument deep
dive. No dedicated voice model exists for this family; every note here
falls back to the flat single-oscillator voice in `engine.ts`.

## Instruments in this family

| Program | Name |
|---|---|
| 64 | Soprano Sax |
| 65 | Alto Sax |
| 66 | Tenor Sax |
| 67 | Baritone Sax |
| 68 | Oboe |
| 69 | English Horn |
| 70 | Bassoon |
| 71 | Clarinet |

## What's known about this family's acoustics

All eight are **reed aerophones**, but this family actually covers two
physically distinct reed mechanisms plus two different bore shapes —
the interaction of those two variables is the main thing that
distinguishes the members' timbres:

- **Single reed, cylindrical bore — Clarinet (71)**: a single cane reed
  beats against a fixed mouthpiece facing, and the bore is cylindrical
  (constant diameter) rather than flared. This specific combination is
  one of the most-cited results in wind-instrument acoustics: a
  cylindrical bore driven by a single reed acts approximately like a
  pipe closed at one end, which strongly suppresses even-numbered
  harmonics — the clarinet's low register is the textbook example of a
  near-odd-harmonics-only ("quasi-square-wave") wind timbre, audibly
  hollower than a conical instrument at the same pitch [1].
- **Single reed, conical bore — Saxophones (64-67)**: same single-reed
  excitation as clarinet, but a conical (flaring) bore, which behaves
  acoustically like an open pipe and therefore supports the *full*
  harmonic series rather than suppressing even harmonics — this bore
  difference, not anything about the reed, is the primary physical
  reason saxophones sound fuller/less hollow than a clarinet despite
  sharing the same single-reed excitation mechanism [1].
- **Double reed, conical bore — Oboe, English Horn, Bassoon (68-70)**:
  two cane reeds beating against each other (no mouthpiece at all)
  drive a conical bore. The double-reed excitation is a narrower,
  "buzzier" pressure source than a single reed against a mouthpiece,
  giving oboe/English horn/bassoon their characteristically reedy,
  harmonically-rich, nasal-leaning tone — on top of the same
  full-harmonic-series conical-bore behavior the saxophones also get [1].
  English horn is pitched a fifth below oboe with a bulb-shaped bell;
  bassoon is the bass-register double reed with a folded (not straight)
  conical bore for practical length.

## Voice model status in this codebase

**No dedicated voice model.** All eight programs fall back to the flat
oscillator, which produces the same harmonic content regardless of bore
shape or reed type — it has no odd-harmonic suppression for clarinet's
cylindrical bore and no reed-type distinction between single- and
double-reed sources at all.

## References

1. Fletcher, N.H. & Rossing, T.D., *The Physics of Musical Instruments*,
   2nd ed., Springer, 1998 — Ch. 11 "Woodwind Reed Instruments"
   (single- vs. double-reed excitation, cylindrical-bore even-harmonic
   suppression specifically for the clarinet, conical-bore full-harmonic
   behavior for saxophone/oboe/bassoon).
