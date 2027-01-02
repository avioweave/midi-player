# Bass family tail research: GM 32, 36-39

**Status:** research + a small opt-in prototype (`src/bass-extended-voices.ts`,
`src/subtractive-synth-voice.ts`). Companion to `docs/plucked-string-research.md`,
which explicitly scoped these five programs out (see its section 5).

## 1. Acoustic (upright/double) Bass, GM 32

The same plucked-string physics `guitar-bass-voices.ts` uses for electric
bass, but with a body resonance RESTORED: an upright bass's large
violin-family box genuinely radiates string energy acoustically, unlike a
solid-body electric's slab (the same 3.1/3.2 reasoning
`plucked-string-research.md` gives for why solid-body electrics have NO
body resonance and can sustain longer than an acoustic of similar design)
[1]. `ACOUSTIC_BASS_PROFILE.bodyResonance.frequencyHz` (65Hz) sits well
below any guitar-body profile in this package, consistent with the
instrument's much larger box; the pluck itself is modeled as a soft
fingertip-pad attack (low brightness, slower attack, no pick-noise burst) --
upright bass is essentially always played with the bare fingers, not a
plectrum [1].

## 2. Slap Bass 1/2, GM 36-37: a percussive technique, not a brighter pluck

Slap-bass technique strikes the string against the fretboard with the side
of the thumb (the "slap", a broadband, low-centered rattle/thump as the
string bounces against the frets) and/or yanks a string away from the
fretboard and lets it snap back ("pop", a brighter, snappier click) [1][2].
Both are genuinely PERCUSSIVE excitations layered on top of (not instead of)
the normal string pluck -- `createSlapTransient()` adds exactly that: a
short low-frequency lowpass-filtered noise burst (the thump) plus a shorter,
higher bandpass-filtered noise burst (the click), summed alongside the
unchanged plucked-string tone, the same structural device
`plucked-string-voice.ts`'s own pluck-noise burst uses for pick/finger
contact noise, just tuned for a much louder, lower-centered percussive
event specific to this technique.

Slap Bass 2 (GM 37) is modeled with a brighter pluck profile and a
pop-leaning transient (stronger click, weaker thump relative to Slap Bass
1) -- most GM soundbanks give the "2" patch a snappier, pop-forward
character relative to "1"'s thumb-slap-forward character.

**Honesty about rigor here:** [1]'s general treatment of a string struck
against a rigid surface, and standard player-facing slap/pop technique
descriptions [2], establish the qualitative mechanism (a percussive
broadband transient layered on the pluck) clearly; the SPECIFIC cutoff
frequencies and gain scales in `SLAP_BASS_1_TRANSIENT`/`SLAP_BASS_2_TRANSIENT`
are this prototype's own reasonable approximation of that direction, not a
measured transient spectrum for a specific real slap-bass recording.

## 3. Synth Bass 1/2, GM 38-39: real analog subtractive synthesis

Unlike every acoustic model in this package, a classic "Synth Bass" GM patch
IS an electronic instrument -- there is no physical resonator to model at
all. `subtractive-synth-voice.ts` implements the real VCO -> VCF -> VCA
subtractive-synthesis signal path a Minimoog/Roland-style analog bass patch
actually uses [3][4]: a harmonically-rich sawtooth or square oscillator
through a RESONANT low-pass filter whose cutoff follows its own
attack/decay/sustain/release envelope (the classic "filter sweep" that gives
an analog bass patch its percussive, plucky character, independent of the
amplitude envelope), then a standard ADSR amplitude envelope.

- **Synth Bass 1** (`SYNTH_BASS_1_PROFILE`): a bright sawtooth (rich in both
  odd and even harmonics) with a wide, fast filter sweep from a dark base
  cutoff -- the textbook Minimoog-style "plucky" analog bass patch shape
  [3][4].
- **Synth Bass 2** (`SYNTH_BASS_2_PROFILE`): a square-wave (odd-harmonics-
  only, thinner/more hollow) source with a narrower, faster sweep and a
  slight two-oscillator detune (`secondOscillatorDetuneCents`) for a touch
  of movement -- most GM soundbanks give their "2" patch a more
  digital/percussive character than "1".

This is a genuinely DIFFERENT architecture from the additive-harmonic-
partial-bank style every acoustic voice in this package uses, by design:
the oscillator itself IS the sound source (already harmonically rich), and
the filter SUBTRACTS from it, rather than the additive models' oscillator
bank each contributing one harmonic partial directly.

## 4. What this prototype does not do

- **No measured per-patch filter-envelope parameters** -- `filterBaseHz`,
  `filterEnvAmountHz`, etc. are this prototype's own reasonable
  approximation of the classic analog-bass-patch SHAPE [3][4], not measured
  from a specific real synthesizer's patch settings.
- **No measured slap/pop transient spectrum** (section 2's honesty note).
- **No fretless-specific or continuous-pitch modeling** for acoustic bass
  (same scope-out `plucked-string-research.md` states for fretless electric
  bass).

## References

[1] Fletcher, N. H. & Rossing, T. D., *The Physics of Musical Instruments*,
    2nd ed., Springer-Verlag, 1998 -- double-bass/upright-bass acoustic
    background, and general string-struck-against-a-rigid-surface physics.

[2] Standard player-facing slap/pop bass-technique descriptions (e.g.
    Bass Player magazine-style technique guides), describing the thumb-
    slap/finger-pop mechanism consistently with [1]'s general physics.

[3] Moog, R. A., "Voltage-Controlled Electronic Music Modules," *Journal of
    the Audio Engineering Society*, 13(3), 200-206, 1965 -- the foundational
    VCO/VCF/VCA subtractive-synthesis architecture this file implements.

[4] Vail, M., *The Synthesizer: A Comprehensive Guide to Understanding,
    Programming, Playing, and Recording the Ultimate Electronic Music
    Instrument*, 2nd ed., Oxford University Press, 2014 -- classic
    analog-bass-patch design conventions (resonant-filter-swept sawtooth/
    square sources).
