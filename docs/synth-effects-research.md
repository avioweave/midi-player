# Synth Effects voice model (GM programs 96-103)

**Status:** all eight programs now have real, named synthesis-technique
models (`src/synth-effects-family-voices.ts`, built on the shared
engine in `src/synth-electronic-voice.ts`).

This family has no real acoustic instrument behind any of its eight
programs at all (see `docs/families/synth-effects.md`), but most of
them have a well-known, named synthesizer sound-design trick worth
implementing instead of an arbitrary flat oscillator. None of the eight
below is a bare, unjustified oscillator.

## Per-program synthesis technique

| Program | Name | Technique |
|---|---|---|
| 96 | FX 1 (rain) | Lowpass-filtered noise bed (~2.6kHz cutoff) plus 6 randomly-timed, randomly-pitched short "droplet" blips scattered across the note -- a standard filtered-noise-plus-transients rain-patch recipe. |
| 97 | FX 2 (soundtrack) | A sustained, 3-voice detuned sawtooth drone through a static lowpass filter -- deliberately the SAME pad-style slow-attack engine as the Synth Pad family (the task's own framing: "similar to Pad textures"), just its own profile. |
| 98 | FX 3 (crystal) | The same FM-sideband spectrum as Pad 6 (metallic) (ratio 1.41, non-integer -> inharmonic), but with a brief (5ms attack, fast-decaying, low-sustain) pluck envelope instead of a pad's sustained one -- bright, bell-like, and short. |
| 99 | FX 4 (atmosphere) | A very slow (1.2s attack, 1.8s release), heavily lowpass-filtered (~280Hz cutoff) triangle pad -- darker and slower than Pad 7 (halo), per the task's framing. |
| 100 | FX 5 (brightness) | Lowpass filter cutoff swept UPWARD from 400Hz to 6kHz across the note (same device as Pad 8's sweep) -- the tone audibly brightens as it sustains. |
| 101 | FX 6 (goblins) | Exact sine ring-modulation sum/difference spectrum (`ringModulatorHz`, via the product-to-sum trigonometric identity -- see `synth-electronic-voice.ts` module docs) plus two vowel-formant bands and a slow filter wobble, for a genuinely "voice-like but weird/wobbling" character. Ring modulation is a real, well-documented synthesis technique, not an arbitrary effect. |
| 102 | FX 7 (echoes) | A short (low-sustain) square-wave pluck through 4 discrete decaying echo taps (220ms apart, 0.5 feedback) -- an actually-implemented delay/feedback repeat (see `synth-electronic-voice.ts`'s module docs for why discrete taps rather than a real `DelayNode` in this pass). |
| 103 | FX 8 (sci-fi) | A continuous pitch sweep from 0.5x to 2.5x the note's fundamental and back down (`pitchSweep`, `thenBackDown: true`) -- the classic analog "laser/sci-fi" synth trick. |

## Shared engine

See `docs/synth-lead-research.md`/`src/synth-electronic-voice.ts` for
the shared scheduling engine and full technique citations (FM sideband
Bessel-function formula, the ring-modulation identity, etc.).

## Tests and verification

- `tests/synth-effects-family-voices.test.ts`: per-program profile
  checks (noise+droplets, FM sidebands, ring-mod, echo taps, pitch
  sweep, filter sweep direction) and GM-range coverage (96-103).
- `scripts/verify-new-voices.ts`: real `OfflineAudioContext` render
  proof that every one of 96-103 is non-silent and spectrally/
  temporally distinct from its siblings.
