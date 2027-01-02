# Strings family research notes (GM programs 40-47)

**Status:** overview-level research only — not a per-instrument deep
dive. No dedicated voice model exists for this family; every note here
falls back to the flat single-oscillator voice in `engine.ts`.

## Instruments in this family

| Program | Name |
|---|---|
| 40 | Violin |
| 41 | Viola |
| 42 | Cello |
| 43 | Contrabass |
| 44 | Tremolo Strings |
| 45 | Pizzicato Strings |
| 46 | Orchestral Harp |
| 47 | Timpani |

## What's known about this family's acoustics

- **Bowed strings (40-44, violin family + tremolo)**: a bow excites a
  string through **stick-slip friction** — the string sticks to the bow
  hair and is dragged until tension overcomes friction, then slips back,
  repeating periodically. This is the classical "Helmholtz motion"
  description of a bowed string and produces a source waveform much
  closer to a *sawtooth* than to a sine wave, which is why bowed strings
  are harmonically rich with strong high partials compared to a plucked
  or struck string of the same pitch, even though the sustain behavior
  (continuous, player-controlled, no natural decay as long as the bow
  keeps moving) is completely different from plucked strings [1].
  "Tremolo Strings" (44) is this same bowing mechanism played as rapid
  up-down bow strokes, not a different acoustic source.
- **Pizzicato Strings (45)** switches the same instruments to plucked
  excitation — acoustically much closer to the Guitar/Bass families'
  plucked-string physics than to the bowed programs it's grouped with in
  GM, since plucking removes the continuous stick-slip energy input and
  the string instead decays freely from the pluck transient [1].
- **Orchestral Harp (46)** is also a plucked string, with a body
  resonance structure (open soundboard, no fretboard) and — notably —
  a **damping mechanism the player controls directly with the other
  hand** (harpists damp strings manually rather than relying on a
  damper pedal/mechanism like a piano), so sustain length in real
  playing varies far more by performance choice than on most other
  plucked strings.
- **Timpani (47)** is the one non-string instrument in this GM
  category: a **tuned membranophone**. An ordinary circular membrane's
  overtones are *not* harmonic (Bessel-function mode ratios like
  1:1.59:2.14:2.30...), but air loading inside the timpani's kettle
  shifts the lowest few modes close enough to a 2:3:4 integer ratio
  relative to the fundamental that timpani are perceived as having a
  clear, nearly-pitched tone despite the membrane physics that would
  otherwise make that impossible — this air-loading effect is one of
  the most frequently cited results in percussion acoustics [2].

## Voice model status in this codebase

**No dedicated voice model.** All eight programs fall back to the flat
oscillator, which has none of: the sawtooth-like bowed-string source
spectrum, pizzicato's separate decay-from-pluck behavior, or timpani's
air-loaded near-harmonic membrane modes. Future work would need at
minimum a three-way split (bowed, plucked, membranophone) rather than
one shared "strings" voice.

## References

1. Fletcher, N.H. & Rossing, T.D., *The Physics of Musical Instruments*,
   2nd ed., Springer, 1998 — Ch. 9 "String Instruments: Bowed Strings"
   and the companion plucked-string chapter (stick-slip/Helmholtz bowed
   motion, sawtooth-like source spectrum, plucked-vs.-bowed decay
   contrast).
2. Fletcher, N.H. & Rossing, T.D., *The Physics of Musical Instruments*,
   2nd ed., Springer, 1998 — Ch. 18 "Drums and Membranes" (circular
   membrane non-harmonic Bessel mode ratios; air-loading shift toward
   near-harmonic ratios specifically documented for timpani).
