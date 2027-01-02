# Synth Pad voice model (GM programs 88-95)

**Status:** all eight programs now have real, named synthesis-technique
models (`src/synth-pad-family-voices.ts`, built on the shared engine in
`src/synth-electronic-voice.ts`).

Like Synth Lead, this family has no real acoustic source (see
`docs/families/synth-pad.md`); every profile below is built on the one
thing every GM "Pad" patch genuinely has in common -- a slow attack and
a long release (the defining characteristic of a pad sound) -- then
differs by timbral technique per program.

## Per-program synthesis technique

| Program | Name | Technique |
|---|---|---|
| 88 | Pad 1 (new age) | Soft triangle core, lowpass filter with a slow LFO-style cutoff wobble (pre-computed ramp points between 1.2kHz and 2.2kHz, since this engine has no oscillator-to-AudioParam connection for a real LFO -- see `synth-electronic-voice.ts`). |
| 89 | Pad 2 (warm) | Lowpass-filtered sawtooth, cutoff rolled down to ~850Hz -- "warm" is literally what a low filter cutoff does to a subtractive-synth sawtooth. |
| 90 | Pad 3 (polysynth) | 4-voice detuned-unison sawtooth stack (+/-5 and +/-14 cents) -- the quintessential classic-analog-polysynth chorus pad. |
| 91 | Pad 4 (choir) | Sawtooth core through two vowel-formant peaking filters (~800Hz/1150Hz) -- a lighter, slow-attack version of Lead 6 (voice)'s same device. |
| 92 | Pad 5 (bowed) | Sustained sawtooth with the slowest attack of the family (1.0s), approximating a bow's gradual amplitude swell. The repo's real bowed-string model (`bowed-string-voice.ts`) belongs to a different subagent's scope this pass and is intentionally not imported here. |
| 93 | Pad 6 (metallic) | FM-sideband spectrum (`fmSidebands`, carrier:modulator ratio 3.43 -- non-integer, so genuinely inharmonic) for bell-like metallic overtones -- real FM synthesis technique (Chowning 1973). |
| 94 | Pad 7 (halo) | Long (1.5s) release plus 5 decaying echo taps (180ms apart, 0.55 feedback) standing in for a reverb-like ambient tail, highpass-filtered for airiness. |
| 95 | Pad 8 (sweep) | Lowpass filter cutoff linearly swept from 300Hz to 4kHz across the note's sustain -- literally the "filter sweep" technique the name describes. |

## Shared engine

See `docs/synth-lead-research.md`/`src/synth-electronic-voice.ts` for
the shared scheduling engine and full technique citations.

## Tests and verification

- `tests/synth-pad-family-voices.test.ts`: per-program profile checks,
  and explicitly asserts every pad's attack is >=20x a lead's and every
  pad's release is >=5x a lead's -- the family-defining envelope
  contrast, checked quantitatively rather than just asserted in prose.
- `scripts/verify-new-voices.ts`: real `OfflineAudioContext` render
  proof, including a measured-attack-time comparison showing pads
  genuinely ramp up to full level slower than leads in the rendered
  audio (not just in the profile constants).
