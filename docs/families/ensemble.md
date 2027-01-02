# Ensemble family research notes (GM programs 48-55)

**Status:** overview-level research only — not a per-instrument deep
dive. No dedicated voice model exists for this family; every note here
falls back to the flat single-oscillator voice in `engine.ts`.

## Instruments in this family

| Program | Name |
|---|---|
| 48 | String Ensemble 1 |
| 49 | String Ensemble 2 |
| 50 | Synth Strings 1 |
| 51 | Synth Strings 2 |
| 52 | Choir Aahs |
| 53 | Voice Oohs |
| 54 | Synth Voice |
| 55 | Orchestra Hit |

## What's known about this family's acoustics

This family mixes three unrelated sources under one GM category:

- **String Ensemble 1/2 (48-49)** are the same bowed-string physics as
  the Strings family (see `strings.md`), but as an *ensemble* of many
  players rather than one instrument. The acoustically distinct trait
  ensembles add beyond a single bowed string is **chorus-like detuning
  and timing spread** — many real bows never produce exactly the same
  pitch or stick-slip timing simultaneously, so the combined sound has a
  natural, slightly-random amplitude/pitch modulation ("ensemble chorus
  effect") that a single violin never has, which is why orchestral string
  patches are so often approximated electronically with an explicit
  chorus/unison-detune effect rather than just "one violin, louder" [1].
- **Synth Strings 1/2 (50-51) and Synth Voice (54)** are synthesizer
  targets designed to *evoke* the string-ensemble/vocal chorus effect
  above electronically (typically detuned sawtooth unisons through a
  slow filter envelope) — not acoustic sources themselves.
- **Choir Aahs and Voice Oohs (52-53)** are the human voice: a
  fundamentally different production mechanism from every other program
  in this catalog — vibrating vocal folds (a self-sustained relaxation
  oscillator, not a string or air column resonator) as the source, shaped
  by the vocal tract's moving formant resonances, which is what gives
  "aah" vs. "ooh" their distinct timbre at the same pitch (the vowel is a
  formant-filter difference, not a different source) [2].
- **Orchestra Hit (55)** is a sampled/synthesized sting effect (a short,
  sharp orchestral stab used as a single percussive event), not a
  sustained instrument voice at all — closer in kind to the Sound
  Effects family than to anything else in this block.

## Voice model status in this codebase

**No dedicated voice model.** All eight programs fall back to the flat
oscillator, which has no ensemble-detune/chorus modulation, no
formant-filtered vocal-tract modeling, and treats "Orchestra Hit" as an
ordinary sustained tone rather than the short percussive stab it
actually represents.

## References

1. Fletcher, N.H. & Rossing, T.D., *The Physics of Musical Instruments*,
   2nd ed., Springer, 1998 — Ch. 9 (bowed-string physics, as the basis
   for why multi-player ensembles add detuning/timing spread beyond a
   single instrument's own tone).
2. Fletcher, N.H. & Rossing, T.D., *The Physics of Musical Instruments*,
   2nd ed., Springer, 1998 — Ch. 15 "The Voice" (vocal-fold source,
   vocal-tract formant filtering, vowel timbre as formant shift rather
   than source change).
