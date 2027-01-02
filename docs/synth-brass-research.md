# Synth Brass 1/2 synthesis (GM programs 62-63)

**Status:** opt-in prototype (`src/synth-brass-voices.ts`), reusing the
shared classic-analog subtractive-synth engine (`src/subtractive-synth-
voice.ts`, see `docs/subtractive-synth-research.md`). Companion to
`docs/brass-research.md`, which deliberately excludes these two programs
from its physically-modeled lip-reed brass family.

## Why these two programs are NOT the acoustic brass model

`brass-voice.ts`/`brass-family-voices.ts` model trumpet/trombone/tuba/
muted trumpet/French horn/brass section as real lip-reed aerophones: a
player's lips acting as a pressure-controlled valve, additive harmonic
partials, nonlinear loudness-dependent brightening. Synth Brass 1/2 are,
by GM-spec name and by decades of synthesizer-patch convention, an
ELECTRONIC EMULATION of a brass section's timbre -- a classic analog-synth
patch type, not a physical lip-reed/bore instrument at all. `brass-
family-voices.ts`'s own top-of-file docs state this exclusion explicitly
("62 Synth Brass 1, 63 Synth Brass 2: explicitly synthetic/non-acoustic
GM patches -- not a lip-reed/bore instrument at all, so out of scope for
a physically-modeled brass voice").

This is architecturally the same situation `bass-extended-research.md`
already documents for Synth Bass 1/2: real subtractive-synth bass
patches reuse `subtractive-synth-voice.ts` directly rather than getting a
second additive/physical model bolted on next to the real one.

## Classic "synth brass" patch design

Polyphonic analog synthesizers of the late 1970s/1980s (Oberheim,
Sequential Circuits, Roland Jupiter/JX-series, etc.) popularized a
recognizable "synth brass" preset built from the same VCO -> VCF -> VCA
subtractive architecture `subtractive-synth-voice.ts` already implements
for bass/pad patches [1][2], with three brass-evoking design choices this
file's two profiles encode:

1. **A bright sawtooth (or detuned pair) through a resonant lowpass.** The
   same raw oscillator/filter combination every other subtractive-synth
   voice in this package uses -- already harmonically dense on its own,
   unlike an additive model that would need many partials to approximate
   the same density [1][2].
2. **A MODERATE filter/amplitude attack, not a near-instant pluck.**
   `SYNTH_BASS_1_PROFILE`/`SYNTH_BASS_2_PROFILE` (`bass-extended-
   research.md`) use 2-4ms amplitude attacks -- the percussive "pluck"
   shape a plucked-string-evoking bass patch needs. A brass-evoking patch
   needs the opposite: a player's breath-driven swell into a note takes
   real time. `SYNTH_BRASS_1_PROFILE.ampAttackSeconds` (0.04s) and
   `SYNTH_BRASS_2_PROFILE.ampAttackSeconds` (0.03s) are an order of
   magnitude slower than the synth-bass attacks, reflecting that swell
   [1][2].
3. **A SUSTAINED hold at a high level, not a fast decay.** Classic synth-
   brass patches are played like sustained chords/stabs -- the electronic
   analogue of a brass section continuing to blow for as long as the
   note is held, rather than a plucked-string-like decay once struck.
   `ampSustainLevel` is set high (0.92/0.95) for both profiles, in
   contrast to the synth-bass profiles' lower sustain fractions (0.6-0.75)
   [1][2].

`SYNTH_BRASS_2_PROFILE` additionally stacks a second oscillator detuned by
11 cents (`secondOscillatorDetuneCents`), the same "stacked-oscillator"
device `SYNTH_BASS_2_PROFILE` and several `ensemble-family-voices.ts` pad
profiles use -- here standing in for a whole electronic "section" of
voices, since most GM soundbank implementations give program 63 a
slightly thicker/more chorused variant of program 62's single-oscillator
patch.

## What this file does not do

- **No measured per-patch parameters** for any specific real synthesizer
  -- same honesty caveat `docs/subtractive-synth-research.md` already
  states for Synth Bass 1/2 and the ensemble-family synth pads: these are
  this prototype's own reasonable approximation of the classic analog
  "synth brass" patch SHAPE, not a reverse-engineered preset from a
  specific real instrument.
- **No real section-unison-of-lip-reed-players model.** The physically
  modeled Brass Section (GM 61, `BRASS_SECTION_PROFILE` in
  `brass-family-voices.ts`) detunes real additive lip-reed oscillators for
  several-players thickness; this file's detune (Synth Brass 2 only) is
  between two SYNTH oscillators standing in for an electronic "ensemble"
  patch, a different (and genuinely electronic) mechanism, not a second
  copy of the same acoustic reasoning.

## References

[1] Moog, R. A., "Voltage-Controlled Electronic Music Modules," *Journal
    of the Audio Engineering Society*, 13(3), 200-206, 1965 -- the
    foundational VCO/VCF/VCA subtractive-synthesis architecture this
    file's two profiles reuse via `subtractive-synth-voice.ts`.

[2] Vail, M., *The Synthesizer: A Comprehensive Guide to Understanding,
    Programming, Playing, and Recording the Ultimate Electronic Music
    Instrument*, 2nd ed., Oxford University Press, 2014 -- classic analog
    patch design conventions, including the polyphonic-synth "brass"
    preset's characteristic moderate-attack/sustained-hold envelope shape
    and multi-oscillator detune for section-like thickness.
