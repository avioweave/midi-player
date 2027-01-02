# Percussive family research notes (GM programs 112-119)

**Status:** overview-level research only — not a per-instrument deep
dive. No dedicated voice model exists for this family; every note here
falls back to the flat single-oscillator voice in `engine.ts`.

## Instruments in this family

| Program | Name |
|---|---|
| 112 | Tinkle Bell |
| 113 | Agogo |
| 114 | Steel Drums |
| 115 | Woodblock |
| 116 | Taiko Drum |
| 117 | Melodic Tom |
| 118 | Synth Drum |
| 119 | Reverse Cymbal |

## What's known about this family's acoustics

- **Tinkle Bell (112) and Agogo (113)** are small, unpitched or
  loosely-pitched struck metal idiophones — acoustically related to the
  Chromatic Percussion family's bell/bar physics (`chromatic-percussion.md`)
  but without that family's deliberate tuning precision; agogo
  specifically is a pair of differently-pitched metal bells/cones struck
  with a stick, common in Afro-Brazilian percussion.
- **Steel Drums (114, "steelpan")** are a genuinely well-researched case:
  a single sheet-metal pan is hammered ("sunk" and "tuned") into
  multiple separate concave note areas, each independently struck and
  each with its own set of partials deliberately tuned so the 2nd and
  3rd partials land close to harmonic multiples of that area's
  fundamental — a remarkable hand-tuning achievement on what starts as
  an acoustically messy flat/curved metal sheet, and one of the more
  thoroughly studied modern percussion-acoustics topics specifically
  because of how unusual it is for a struck-plate instrument to be
  tuned this precisely [1].
- **Woodblock (115)**: a solid wood block struck with a mallet — a very
  short, sharply-damped, broadband transient with little sustained pitch
  content, acoustically about as far from a tuned resonator as this
  catalog gets.
- **Taiko Drum (116)**: a large Japanese membranophone, typically played
  with substantial force, producing a low-pitched, high-energy transient
  with a long low-frequency decay tail — shares the general membranophone
  physics noted for Timpani (`strings.md`) but without timpani's
  deliberate air-loading pitch-clarity tuning, so taiko reads
  perceptually as "powerful thud" rather than "clear pitch."
- **Melodic Tom (117)**: GM's name for a pitched tom-tom drum run
  chromatically/melodically rather than as a standard drum-kit
  accompaniment part — acoustically an ordinary membranophone, same
  general physics as taiko/timpani at a smaller size and lighter
  tension.
- **Synth Drum (118) and Reverse Cymbal (119)** are studio-production
  effects, not acoustic instruments: synth drum is an electronic
  drum-module patch (typically a pitched sine/noise-burst hybrid with a
  fast pitch-envelope sweep, the classic "808/909"-style sound); reverse
  cymbal is literally a recorded cymbal hit played backwards, a editing
  technique rather than a sound source with its own physics.

## Voice model status in this codebase

**No dedicated voice model.** All eight programs fall back to the flat
oscillator, which cannot reproduce the steelpan's carefully-tuned
multi-partial note areas, any membranophone's characteristic decay
shape, or a reversed-envelope effect like 119.

## References

1. Rossing, T.D., "The Acoustics of the Steel Drum," *Physics Today* 49,
   44 (1996); and Rossing, T.D., Hansen, U.J. & Hampton, D.S., "Music
   from oil drums: The physics of the steel pan," Acoustics Today /
   ASA (various) — the standard, frequently-cited physics-of-steelpan
   literature documenting the deliberate harmonic-partial tuning
   described above.
