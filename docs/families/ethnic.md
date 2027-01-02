# Ethnic family research notes (GM programs 104-111)

**Status:** real voice model for all eight programs now exists —
`src/ethnic-family-voices.ts`, reusing the plucked-string, cantilevered-
tine, free-reed-partial, and bowed-string engines per instrument, plus
`reed-woodwind-voice.ts`'s double-reed partial bank for the shanai. See
`docs/ethnic-research.md` for the full per-instrument grounding. The
instrument-by-instrument acoustic notes below predate that model and are
kept as the underlying research; the model built from them follows the
same "no shared ethnic acoustic trait" framing this page already argued.

## Instruments in this family

| Program | Name |
|---|---|
| 104 | Sitar |
| 105 | Banjo |
| 106 | Shamisen |
| 107 | Koto |
| 108 | Kalimba |
| 109 | Bag pipe |
| 110 | Fiddle |
| 111 | Shanai |

(GM's own naming here — inherited verbatim in `GENERAL_MIDI_PROGRAM_NAMES`
— groups together instruments from several unrelated musical traditions
under one "Ethnic" category label; the honest framing is instrument-by-
instrument acoustics, not a shared "ethnic" acoustic trait, which
doesn't exist.)

## What's known about this family's acoustics

- **Sitar (104)**: a plucked long-necked lute with, distinctively,
  **sympathetic strings** that resonate un-struck alongside the played
  strings, and a curved "jawari" bridge that the main strings buzz
  against in a controlled way — the buzz is not a defect but the
  intentional source of the sitar's characteristic timbre, extensively
  documented in classical acoustics literature on Indian string
  instruments [1].
- **Banjo (106... wait)**: a plucked string instrument with a
  drum-like membrane (not a solid soundboard) as its resonating surface,
  giving it a characteristically bright, fast-decaying, percussive pluck
  compared to a wood-bodied guitar/lute at the same pitch — the membrane
  radiates and damps differently from a solid top.
- **Shamisen (106) and Koto (107)**: shamisen is a three-string plucked
  lute, often played with a large plectrum (bachi), with a skin-covered
  body broadly analogous in *mechanism* (membrane resonator) to the
  banjo above though from an unrelated tradition; koto is a long
  plucked zither with movable bridges per string, each bridge
  individually retunable — acoustically closer to the Chromatic
  Percussion/Strings families' plucked-zither relatives (e.g. the
  "Dulcimer" program, `chromatic-percussion.md`) than to a lute.
- **Kalimba (108)**: a lamellophone — plucked metal tines of different
  lengths anchored over a resonating box/cavity, acoustically a
  struck/plucked-bar idiophone much like a music box comb
  (`chromatic-percussion.md`) rather than a string instrument at all.
- **Bag pipe (109)**: a free-reed or single-reed-driven aerophone with a
  constant-pressure air reservoir (the bag, inflated by a blowpipe or
  bellows) feeding one or more drone pipes plus a fingered melody pipe
  (chanter) continuously and simultaneously — the drone(s) sound
  continuously regardless of what the chanter plays, a texture no other
  single instrument in this catalog produces on its own.
- **Fiddle (110)**: acoustically the *same instrument* as Violin
  (program 40, see `strings.md`) — "fiddle" names a playing style/genre
  context (folk/traditional vs. classical), not a different physical
  instrument, so the real research citation for this program is
  identical to Violin's.
- **Shanai/Shehnai (111)**: a double-reed conical aerophone, the same
  excitation/bore-shape combination as Oboe/English Horn/Bassoon (see
  `reed.md`) from an unrelated (South Asian) instrument-building
  tradition — loud and bright, frequently used for continuous,
  circular-breathing-sustained outdoor/ceremonial playing.

## Voice model status in this codebase

**Real model for all eight programs.** `src/ethnic-family-voices.ts`
models each instrument by its real mechanism rather than one shared
"ethnic" voice, exactly per this page's own prediction: sitar/banjo/
shamisen/koto reuse the plucked-string engine, kalimba reuses the
cantilevered-tine engine (the lamellophone family), bag pipe reuses the
free-reed partial bank with a sustained/drone envelope, fiddle reuses the
violin/bowed-string model directly (the exact duplicate noted above), and
shanai reuses the double-reed partial bank with an added nasal-formant
boost. See `docs/ethnic-research.md` for the full grounding.

## References

1. C.V. Raman's classical Indian-musical-instrument acoustics papers
   (e.g. Raman, C.V., "On some Indian stringed instruments," *Proc.
   Indian Assoc. Cultivation Sci.* 7, 29 (1921)) are the foundational,
   frequently-cited source for sitar/tanpura sympathetic-string and
   bridge-buzz ("jawari") acoustics; summarized in general organology
   references covering South Asian instruments.
2. Fletcher, N.H. & Rossing, T.D., *The Physics of Musical Instruments*,
   2nd ed., Springer, 1998 — relevant chapters on plucked strings, free
   reeds, and double-reed instruments (banjo/shamisen membrane-resonator
   mechanism, bagpipe drone/reed mechanism, shanai double-reed/conical
   bore) apply across these traditions even though the book's own
   regional-instrument coverage is uneven.
