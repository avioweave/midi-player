# Synth Pad family research notes (GM programs 88-95)

**Status:** overview-level notes only, and — like Synth Lead — this
family has no real acoustic source to research; it's synthesizer
patch-design vocabulary. All eight programs (88-95) now have real,
named synthesis-technique voice models (slow-attack/long-release ADSR
plus per-program filter sweeps, detuned-unison stacks, FM-sideband
metallic partials, vocal formants, and echo taps) — see
`docs/synth-pad-research.md` for the full per-program breakdown and
`src/synth-pad-family-voices.ts` for the implementation.

## Instruments in this family

| Program | Name |
|---|---|
| 88 | Pad 1 (new age) |
| 89 | Pad 2 (warm) |
| 90 | Pad 3 (polysynth) |
| 91 | Pad 4 (choir) |
| 92 | Pad 5 (bowed) |
| 93 | Pad 6 (metallic) |
| 94 | Pad 7 (halo) |
| 95 | Pad 8 (sweep) |

## What's known about this family (honestly: patch-design vocabulary, not acoustics)

All eight are sustained synthesizer "pad" patch-design targets, each
named after either a synthesis technique or a real instrument/voice
being *evoked* electronically rather than modeled physically:

- **Pad 1 (new age, 88), Pad 2 (warm, 89), Pad 3 (polysynth, 90)**: no
  real-instrument referent at all — these describe a general timbral
  character (soft/atmospheric, low-pass-filtered warmth, classic
  analog-polysynth chorus) with no acoustic source to cite.
- **Pad 4 (choir, 91)** evokes the human voice (real acoustics: see
  `ensemble.md`'s vocal-fold/formant note) as a synth target, same
  caveat as Synth Lead's "voice" program — not a request to model vocal
  physics directly.
- **Pad 5 (bowed, 92)** evokes bowed strings (real acoustics: see
  `strings.md`'s stick-slip/Helmholtz-motion note) as a synth target,
  same caveat.
- **Pad 6 (metallic, 93)**: a synthesis-technique name (typically FM or
  ring-modulation-style inharmonic partials meant to sound "metallic,"
  conceptually related to the Chromatic Percussion family's real
  inharmonic bar/tube spectra, `chromatic-percussion.md`, but as an
  electronic imitation rather than a physical resonator).
- **Pad 7 (halo, 94)**: a pure sound-design descriptor (typically a
  slow-attack, reverberant, choir-adjacent texture) with no specific
  real-instrument referent.
- **Pad 8 (sweep, 95)**: names a synthesis *technique* (a slowly swept
  filter cutoff or oscillator pitch), not a sound source at all.

## Voice model status in this codebase

**All eight (88-95) now have dedicated voice models** (see
`docs/synth-pad-research.md`) — the synth sound-design work this page
previously flagged as the real gap (chorus/detune, slow filter
envelopes, FM-sideband inharmonic partials for "metallic") is now
implemented, not acoustic-instrument research, since most of these
programs have no real acoustic instrument behind them at all.

## References

`docs/synth-pad-research.md` (per-program synthesis-technique
citations). Beyond that: this family remains out of scope for
acoustic-instrument citation for the reason stated above (synthesizer
patch-design vocabulary, not real instruments), except where explicitly
noted (choir/bowed) pointing back to the real research on those sources
in sibling family pages.
