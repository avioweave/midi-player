# Piano family research notes (GM programs 0-7)

**Status:** real, deep research + a working voice model — the one family
in this codebase that isn't a stub. This page is the index-page entry
point; the actual physics/sourcing/charts live in
[`../piano-acoustics-research.md`](../piano-acoustics-research.md) and
are rendered in full on the main demo page
(`docs/index.html`, section "4. Piano-acoustics research").

## Instruments in this family (GM programs 0-7)

| Program | Name |
|---|---|
| 0 | Acoustic Grand Piano |
| 1 | Bright Acoustic Piano |
| 2 | Electric Grand Piano |
| 3 | Honky-tonk Piano |
| 4 | Electric Piano 1 |
| 5 | Electric Piano 2 |
| 6 | Harpsichord |
| 7 | Clavi |

## Voice model status in this codebase

**Real model, not a placeholder.** `src/instrument-family-voices.ts`
registers `pianoFamilyVoice` for this entire program range. Every note in
0-7 is routed through `schedulePianoVoice()`
(`src/piano-acoustic-voice.ts`): register-dependent inharmonic partials
(`f_n = n·f0·sqrt(1+B·n²)`), velocity-driven brightness (hammer-strike
spectral tilt), a hammer-strike noise transient, and sustain-pedal
(CC64)-aware release timing instead of a fixed note-off decay.

One honest caveat scoped correctly in the research doc itself: the model
was built and validated against **acoustic grand piano** physics
specifically (program 0). Programs 1-3 (bright/electric-grand/honky-tonk
acoustic-piano variants) currently reuse the *same* acoustic model —
reasonable for 1 and 3 (both are still hammered acoustic strings, just
brighter voicing or intentionally-detuned unisons) but a simplification
for 2 (an electric grand, a different — tine/pickup — physical
mechanism). Programs 4-7 (electric piano 1/2, harpsichord, clavinet) are
genuinely different instrument *families* mechanically (electromechanical
tine/reed pickups for 4/5, a plucked-not-hammered string for 6/7) that
happen to share this GM program block by historical GM convention, not by
shared acoustic mechanism — they are not yet given their own dedicated
physical model; they ride on the piano voice's hammered-string model,
which is the least accurate for 6/7 (harpsichord/clavinet, no hammer at
all) among the eight.

## Real-world confirmation (user-reported, not an academic source)

The project owner plays a **Roland FP-30X** digital piano and reports
that its modeled acoustic behavior audibly changes character as you
play higher up the keyboard — he attributes this to the real physics
Roland's own modeling is emulating changing on the physically
shorter/thinner higher strings. That's exactly the **register-dependent
inharmonicity** this repo's piano voice already implements:
`getPianoRegisterProfile()` varies the stiff-string coefficient `B` from
roughly `0.00015` in the bass register up to `0.0022` in the treble
register (see the inharmonicity chart on the main demo page,
`docs/index.html` section 3). A commercial digital piano's own
register-dependent physical modeling audibly doing the same kind of
thing is useful **independent real-world confirmation that this
approach is directionally correct** — but it's a user observation about
one consumer instrument's behavior, not a citable acoustic-physics
source, and is kept clearly separate here from the Fletcher/Blackham/
Stratton-grounded academic citations below, which remain the actual
basis for the `B` values and the `f_n = n·f0·sqrt(1+B·n²)` model itself.

## References

See the full, fully cited reference list (13 sources: Fletcher, Blackham
& Stratton 1962; Fletcher 1964/1992/1999; Askenfelt & Jansson 1993;
Chabassier et al. 2025; the MIDI Association CC spec; etc.) at the end of
[`../piano-acoustics-research.md`](../piano-acoustics-research.md).
