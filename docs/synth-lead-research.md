# Synth Lead voice model (GM programs 80-87)

**Status:** 81-87 now have real, named synthesis-technique models
(`src/synth-lead-family-voices.ts`, built on the shared engine in
`src/synth-electronic-voice.ts`). Program 80 (Lead 1, square) is left
untouched -- see the mapping note below.

This family has no real acoustic source (see
`docs/families/synth-lead.md` for why that's the honest framing); the
"research" here is real synthesizer patch-design literature (classic
analog-synth sound design, FM/subtractive textbook technique), cited per
program below.

## A pre-existing program-number mapping note (80 vs. 82)

GM program 80 is "Lead 1 (square)"; GM program 82 is "Lead 3
(calliope)". `src/calliope-voice.ts` defines `CALLIOPE_PROGRAM = 80` and
is wired into `INSTRUMENT_FAMILY_VOICES` at program 80 -- so
`buildGmInstrumentCatalog()` reports program 80 (Lead 1, square) as
modeled by a handler literally named `"calliope"`, while program 82
(the actual calliope slot) was, before this pass, unmodeled. This
appears to be a pre-existing off-by-one bug, unrelated to this task.
`calliope-voice.ts` is outside this task's allowed touch set, so it is
**not fixed here** -- flagged for the parent's review. This task
therefore:
  - does **not** add a competing handler for program 80 (first-match-
    wins registry order means it wouldn't fire anyway), and
  - models program 82 **independently** as "Lead 3 (calliope)" using
    GM's own framing (a bright, whistle-like synth tone -- see
    `docs/families/synth-lead.md`), not by reusing/importing the
    mistargeted acoustic calliope model.

## Per-program synthesis technique

| Program | Name | Technique |
|---|---|---|
| 80 | Lead 1 (square) | *(already modeled elsewhere -- see note above; not touched by this pass)* |
| 81 | Lead 2 (sawtooth) | Plain sawtooth oscillator (the program name literally names the raw waveform -- per the task's own framing, this IS the correct model), punchy ADSR (6ms attack, 80ms release), 3-voice +/-8-cent unison detune for "supersaw"-style thickness. |
| 82 | Lead 3 (calliope) | Triangle core through a narrow (Q~3.2), bright bandpass filter centered ~1.9kHz -- GM's own "bright, whistle-like synth tone" framing, independent of the acoustic calliope model (see mapping note). |
| 83 | Lead 4 (chiff) | Triangle core plus a genuine lowpass-filtered noise-burst attack transient (~60ms, ~5.2kHz cutoff) -- "chiff" is a standard synth-design term for exactly this breathy onset noise. |
| 84 | Lead 5 (charang) | Sawtooth core (2-voice detune) plus extra odd-harmonic partials (3rd/5th/7th) layered on top -- approximates soft-clip distortion's well-documented odd-harmonic-enrichment signature (no `WaveShaperNode` in this engine's minimal `AudioContextLike`, see `synth-electronic-voice.ts` module docs). |
| 85 | Lead 6 (voice) | Sawtooth core through two vowel-formant peaking filters (~700Hz/1200Hz, an "ah"-ish pair) -- the standard vocal-formant synth-lead trick. |
| 86 | Lead 7 (fifths) | Fundamental sawtooth plus an extra oscillator a perfect fifth (7 semitones, equal temperament) above it, at half gain -- a real, well-documented synth-lead patch-design device named directly after what it does. |
| 87 | Lead 8 (bass + lead) | Lead sawtooth (2-voice detune) plus a sub-oscillator one octave below at 0.6 gain -- the "bass+lead" layering convention the name describes. |

## Shared engine

All seven use `scheduleSynthElectronicVoice()`
(`src/synth-electronic-voice.ts`); see that file's module docs for the
full citation list (Chowning's FM sideband formula, the ring-modulation
product-to-sum identity, etc. -- the ones actually used by the Pad/FX
families, reused here where relevant) and for why no `DelayNode`/
`WaveShaperNode` was added to `engine.ts`'s `AudioContextLike` in this
pass (three subagents editing the same shared interface concurrently).

## Tests and verification

- `tests/synth-electronic-voice.test.ts`: the shared engine's envelope/
  oscillator/filter/noise-burst/FM-sideband/ring-mod/echo/pitch-sweep
  scheduling, in isolation.
- `tests/synth-lead-family-voices.test.ts`: per-program profile checks
  (waveform, unison count, formants, noise burst, interval stacking)
  and GM-range coverage (81-87, explicitly NOT 80).
- `scripts/verify-new-voices.ts`: real `OfflineAudioContext` render
  proof that every one of 81-87 is non-silent and spectrally distinct
  from its siblings.
