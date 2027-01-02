# Brass family research notes (GM programs 56-63)

**Status:** GM 56-61 (the acoustic lip-reed instruments) have a real
voice model — see `docs/brass-research.md` and `brass-voice.ts`/
`brass-family-voices.ts`. GM 62-63 (Synth Brass 1/2) also now have a
real voice model — a classic analog subtractive-synth emulation, NOT the
acoustic lip-reed model — see `docs/synth-brass-research.md` and
`synth-brass-voices.ts`. The rest of this page's acoustic-research notes
on 56-61 are unchanged from before either model existed.

## Instruments in this family

| Program | Name |
|---|---|
| 56 | Trumpet |
| 57 | Trombone |
| 58 | Tuba |
| 59 | Muted Trumpet |
| 60 | French Horn |
| 61 | Brass Section |
| 62 | Synth Brass 1 |
| 63 | Synth Brass 2 |

## What's known about this family's acoustics

Brass instruments (56-60) are **lip-reed aerophones**: the player's own
lips act as a pressure-controlled valve vibrating against the
mouthpiece, driven by breath pressure, with the attached tube/bell
resonator selecting which lip-vibration frequency actually sustains
(the "regime of oscillation" the lips lock onto is set by the horn's
resonance peaks, which is why a single fixed-length brass instrument can
play a whole harmonic series of notes by the player changing lip
tension/aperture, with valves/slide changing the effective tube length
for notes *between* that harmonic series) [1].

A specific, well-documented nonlinear effect unique to brass among this
catalog's wind instruments: at high dynamic levels, the pressure wave
inside the narrow brass tube **steepens as it propagates** (nonlinear
wave propagation, not just a louder version of the same waveform),
adding substantial extra high-harmonic energy that isn't present in a
quiet note at the same pitch — this is the physically real basis for
the perceptual "brassy"/edgy timbre brass players and recordings
describe at forte/fortissimo, and it means loudness and brightness are
*not* independent for brass the way they're closer to independent for,
say, a flute [2].

- **Muted Trumpet (59)**: a mute inserted in or over the bell changes the
  horn's resonance/impedance curve, altering which harmonics the lip
  regime locks onto and adding its own resonant/formant coloration — a
  genuinely different acoustic load on the same lip-reed source, not a
  simple volume or low-pass filter.
- **French Horn (60)**: much longer, more conical tubing than trumpet/
  trombone gives it a noticeably mellower, less brassy-at-forte timbre
  than the cylindrical-bore brass instruments, for the same stick-slip-
  analogous reason described above (the degree of nonlinear steepening
  depends on the bore profile).
- **Brass Section (61)** is an ensemble of the above (see the Ensemble
  family's chorus/detune note, `ensemble.md`); **Synth Brass 1/2 (62-63)**
  are synthesizer targets evoking brass timbre electronically, not
  acoustic brass sources.

## Voice model status in this codebase

**Real model for all eight programs.** GM 56-61 use the additive
lip-reed model in `brass-voice.ts`/`brass-family-voices.ts` (see
`docs/brass-research.md`). GM 62-63 (Synth Brass 1/2) use a real
classic-analog subtractive-synth emulation in `synth-brass-voices.ts`
(see `docs/synth-brass-research.md`) instead of the flat oscillator --
appropriately, since these two GM patches are themselves electronic
synthesizer targets, not acoustic brass sources.

## References

1. Fletcher, N.H. & Rossing, T.D., *The Physics of Musical Instruments*,
   2nd ed., Springer, 1998 — Ch. 13 "Brass Instruments: Lip-Reed
   Sources" (lip-valve regime of oscillation, horn resonance selecting
   playable frequencies).
2. Hirschberg, A., Gilbert, J., Msallam, R. & Wijnands, A.P.J., "Shock
   Waves in Trombones," *J. Acoust. Soc. Am.* 99, 1754 (1996); see also
   Myers, A. et al. on nonlinear propagation in brass instrument bores —
   the standard citation trail (also summarized in Fletcher & Rossing
   Ch. 13) for loudness-dependent nonlinear brightening ("brassy" tone)
   in brass instruments specifically.
