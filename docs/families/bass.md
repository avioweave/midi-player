# Bass family research notes (GM programs 32-39)

**Status:** overview-level research only — not a per-instrument deep
dive. No dedicated voice model exists for this family; every note here
falls back to the flat single-oscillator voice in `engine.ts`.

## Instruments in this family

| Program | Name |
|---|---|
| 32 | Acoustic Bass |
| 33 | Electric Bass (finger) |
| 34 | Electric Bass (pick) |
| 35 | Fretless Bass |
| 36 | Slap Bass 1 |
| 37 | Slap Bass 2 |
| 38 | Synth Bass 1 |
| 39 | Synth Bass 2 |

## What's known about this family's acoustics

Programs 32-37 share the Guitar family's core plucked-string physics
(see `guitar.md`) at a lower register, with a few bass-specific
distinctions documented in the lutherie/acoustics literature:

- **Finger vs. pick plucking (33 vs. 34)**: a bare finger is a softer,
  lower-stiffness "plectrum" than a plastic pick, exciting fewer/weaker
  high harmonics at the same loudness — the standard explanation for why
  finger-style electric bass is described as rounder/warmer than
  pick-style at equal pitch and pluck position [1].
- **Fretless bass (35)**: with no frets, the string is stopped directly
  by the finger against the fingerboard rather than against a hard fret
  edge. This removes the fret's sharp termination point (changing the
  effective string length very slightly and removing fret-buzz as a
  possible artifact) and makes continuous pitch glide (portamento)
  between notes physically natural rather than an added effect — the
  defining perceptual trait of fretless bass recordings [1].
- **Slap Bass 1/2 (36-37)**: the "slap" (thumb striking the string
  against the fretboard) and "pop" (string pulled hard and released to
  snap back against the frets) techniques are percussive excitations
  layered on top of the normal plucked-string tone — they add a sharp,
  broadband transient (string-against-fret impact noise) at the onset
  that is acoustically closer to a percussion hit than to a clean pluck,
  which is why slap bass is perceptually much more "clicky"/percussive
  than finger-style at the same pitch [1].
- **Synth Bass 1/2 (38-39)**: these are **not acoustic instruments at
  all** — GM defines them as synthesizer-oscillator targets (typically a
  filtered sawtooth/square with a fast low-pass envelope sweep on the
  cutoff, the classic "TB-303"/analog-synth-bass sound). There is no
  acoustic mechanism to research here; the relevant reference point is
  synthesizer sound design, not instrument acoustics.

## Voice model status in this codebase

**No dedicated voice model.** All eight programs fall back to the flat
oscillator. A real model for 32-37 would extend whatever plucked-string
model the Guitar family eventually gets (transposed to bass register,
plus a slap-transient noise layer for 36-37); 38-39 would need a
filter-envelope synth-bass patch instead of acoustic modeling, since
they were never acoustic to begin with.

## References

1. Fletcher, N.H. & Rossing, T.D., *The Physics of Musical Instruments*,
   2nd ed., Springer, 1998 — Ch. 9 "String Instruments: Plucked Strings"
   (plectrum/finger stiffness vs. excited harmonic content, fret vs.
   fretless stopping, percussive onset transients in plucked/slapped
   strings).
