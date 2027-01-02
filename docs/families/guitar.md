# Guitar family research notes (GM programs 24-31)

**Status:** overview-level research only — not a per-instrument deep
dive. No dedicated voice model exists for this family; every note here
falls back to the flat single-oscillator voice in `engine.ts`.

## Instruments in this family

| Program | Name |
|---|---|
| 24 | Acoustic Guitar (nylon) |
| 25 | Acoustic Guitar (steel) |
| 26 | Electric Guitar (jazz) |
| 27 | Electric Guitar (clean) |
| 28 | Electric Guitar (muted) |
| 29 | Overdriven Guitar |
| 30 | Distortion Guitar |
| 31 | Guitar Harmonics |

## What's known about this family's acoustics

All eight programs are **plucked strings**, which physically behave like
a damped harmonic comb: pluck position and plectrum/finger hardness set
the *initial* relative strength of each harmonic (plucking nearer the
bridge emphasizes higher harmonics; nearer the middle suppresses even
harmonics close to the pluck node), and each harmonic then decays
roughly exponentially at its own rate (higher harmonics generally decay
faster), which is the acoustic basis of the classic "bright attack,
darker sustain" plucked-string envelope shape [1].

- **Nylon vs. steel strings (24-25)**: nylon strings have much lower
  stiffness and a softer attack (finger-plucked, no pick), producing a
  warmer spectrum with faster high-harmonic decay; steel strings (usually
  pick- or finger-picked) are stiffer and brighter, with string
  *inharmonicity* (the same `B`-coefficient stiff-string effect
  documented for piano in this repo's real piano research) measurably
  present though smaller in magnitude than on a piano's much shorter,
  thicker wound bass strings [1][2].
- **Electric guitars (26-30)** add a second, independent acoustic
  variable: **pickup position**. A pickup placed nearer the bridge senses
  a string point closer to a vibration node for low harmonics and an
  antinode for high ones, so it electrically emphasizes upper partials
  (brighter tone) relative to a neck pickup at the same pluck — this is
  why "bridge pickup" and "neck pickup" are reliably described as
  brighter/darker even for the identical plucked string [1].
- **Overdriven and Distortion Guitar (29-30)** are defined by a
  *nonlinear* amplifier/circuit stage, not by the string at all: clipping
  the waveform adds new harmonic content (characteristically odd
  harmonics from symmetric clipping), compresses the dynamic range, and
  extends sustain by feeding back energy — an electronics effect layered
  on top of the same plucked-string source, not a different string
  mechanism [1].
- **Guitar Harmonics (31)** refers to the "artificial/natural harmonics"
  playing technique (lightly touching a string at a node, e.g. 12th or
  7th fret, to suppress the fundamental and lower partials and let only
  a higher harmonic ring) — acoustically a deliberate harmonic-series
  filter applied by the player, not a separate instrument.

## Voice model status in this codebase

**No dedicated voice model.** All eight programs fall back to the flat
oscillator, which reproduces none of the pluck-position harmonic
weighting, per-harmonic decay-rate differences, pickup-position
filtering, or amp nonlinearity described above. A real model (plausibly
a Karplus-Strong-style plucked-string synthesis as the shared core,
plus a distortion/clipping post-stage for 29-30) is future work, not yet
started.

## References

1. Fletcher, N.H. & Rossing, T.D., *The Physics of Musical Instruments*,
   2nd ed., Springer, 1998 — Ch. 9 "String Instruments: Plucked Strings"
   (pluck-position harmonic weighting, per-harmonic decay, pickup
   position effects referenced in the electric-guitar literature this
   chapter cites).
2. Fletcher, H., Blackham, E.D. & Stratton, R., "Quality of Piano Tones,"
   *J. Acoust. Soc. Am.* 34, 749 (1962) — the same stiff-string
   inharmonicity model this repo already uses for piano; cited here only
   to note the same physical effect (smaller in magnitude) applies to
   any stiff metal string, steel guitar strings included.
