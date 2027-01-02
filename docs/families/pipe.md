# Pipe family research notes (GM programs 72-79)

**Status:** overview-level research only — not a per-instrument deep
dive. No dedicated voice model exists for this family; every note here
falls back to the flat single-oscillator voice in `engine.ts`.

## Instruments in this family

| Program | Name |
|---|---|
| 72 | Piccolo |
| 73 | Flute |
| 74 | Recorder |
| 75 | Pan Flute |
| 76 | Blown Bottle |
| 77 | Shakuhachi |
| 78 | Whistle |
| 79 | Ocarina |

## What's known about this family's acoustics

Most of this family (72-75, 77-78) are **edge-tone (air-jet) excited**
aerophones: the player directs a thin air jet across a sharp edge
(flute/piccolo embouchure hole, recorder/whistle fipple, pan-flute pipe
rim), and the jet's own oscillating instability — not a vibrating reed
or lip — drives the resonator. This excitation mechanism is
comparatively "clean": edge-tone instruments typically produce a
spectrum dominated by the fundamental and second harmonic with weaker
upper partials than reed or lip-reed instruments, plus an audible
breath-noise component especially at soft dynamics (the "airy" quality
flute players describe) [1].

- **Piccolo (72)** is the same flute mechanism transposed an octave up;
  **Recorder (74)** and **Whistle (78)** use a fixed fipple/duct to
  generate the air jet automatically (no embouchure skill needed to form
  the jet, unlike flute), which is why recorders are comparatively easy
  to produce a first tone on but have less player control over the
  jet's exact angle/speed than an open-embouchure flute.
- **Pan Flute (75)** is an array of separately-tuned closed pipes (one
  pipe per pitch) rather than one pipe with finger holes — each pipe is
  acoustically independent, which is why pan-flute timbre/tuning can
  vary noticeably note-to-note in a way a single-bore flute's doesn't.
- **Shakuhachi (77)** is an end-blown edge-tone pipe (no fipple) whose
  playing technique deliberately emphasizes breath-noise and pitch-bend
  as expressive elements rather than treating them as artifacts to
  minimize, unlike the Western flute tradition — acoustically still
  edge-tone excitation, but the *intended* spectral/noise balance is
  different.
- **Blown Bottle (76) and Ocarina (79)** are **not pipes at all**
  acoustically, despite being grouped here by GM convention — both are
  **Helmholtz resonators**: a bottle's neck/body or an ocarina's chamber
  and finger holes form a cavity-and-port resonator whose pitch is set
  by cavity volume and total open-hole area, not by a column length the
  way every other instrument in this family works. A Helmholtz
  resonator's natural output is close to a pure sine tone (very weak
  harmonics), acoustically the "purest"/least harmonically rich source
  in this entire GM catalog [1].

## Voice model status in this codebase

**No dedicated voice model.** All eight programs fall back to the flat
oscillator, which already happens to be a reasonably close *first*
approximation specifically for the Helmholtz-resonator programs (76, 79)
given how close their real spectra are to a pure sine — but it still
has no breath-noise component and treats every program in this family
identically despite 76/79 being a physically different mechanism from
the other six.

## References

1. Fletcher, N.H. & Rossing, T.D., *The Physics of Musical Instruments*,
   2nd ed., Springer, 1998 — Ch. 11 (edge-tone/air-jet excitation,
   breath-noise component) and Ch. 8 "Helmholtz Resonators" (cavity/port
   resonance, pure-sine-like output, ocarina and blown-bottle cited
   explicitly as real-world Helmholtz-resonator examples).
