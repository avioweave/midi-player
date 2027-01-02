# Guitar distortion/jazz/harmonics research: GM 26, 29-31

**Status:** research + a small opt-in prototype (`src/guitar-distortion-voice.ts`).
Companion to `docs/plucked-string-research.md`, which explicitly scoped these
four programs out (see its section 5). Every physical claim below is sourced;
see the reference list at the end.

## 1. Electric Guitar (jazz), GM 26

A thin parameter variant of the existing plucked-string model
(`JAZZ_ELECTRIC_GUITAR_PROFILE`): the same solid-body, no-soundboard physics
as `ELECTRIC_GUITAR_CLEAN_PROFILE`/`ELECTRIC_GUITAR_MUTED_PROFILE` in
`guitar-bass-voices.ts`, sitting between them on the brightness axis. This is
technique/equipment, not new physics: a humbucker pickup (which, by
cancelling hum via two coils wired out of phase, also rolls off some very
high-frequency content relative to a single-coil pickup) combined with the
tone control rolled toward its dark setting and little/no amp gain -- a
widely-documented combination for the classic "jazz guitar" clean-but-warm
electric tone [1].

## 2. Overdriven (29) / Distortion (30) Guitar: real waveshaping distortion

`plucked-string-research.md` section 5 is explicit that a linear
pluck-and-decay model structurally cannot produce real distortion timbre,
because distortion is nonlinear WAVESHAPING: the output is some nonlinear
function `y = f(x)` of the clean input `x`, and that nonlinearity is exactly
what reshapes a clean harmonic series into a distorted one and generates
intermodulation products a linear system never could [2][3].

Two real, well-documented distortion-circuit behaviors `distortionHarmonicGain()`
encodes:

- **Soft clipping** (diode/op-amp "overdrive" circuits, e.g. the classic
  Tube Screamer-style topology): a smooth, continuous nonlinearity. Its
  harmonic output is dominated by a handful of low-order harmonics that
  still fall off fairly quickly with harmonic number [2][3].
- **Hard clipping** (fuzz-style circuits, or any soft-clip driven hard enough
  to approach its own clipping rails): a near-discontinuous transfer
  function that tends toward a square wave as drive increases, whose Fourier
  series falls off much more slowly (`1/n` on odd harmonics only for an
  ideal square wave) [2][3] -- audibly buzzier, more harmonically dense than
  soft clipping at the same drive setting.
- **Asymmetric clipping leaks even harmonics.** A real guitar amp/pedal's
  clipping threshold is rarely perfectly symmetric about zero (different
  diode characteristics, bias points, etc.), which generates EVEN harmonics
  in addition to the odd ones a perfectly symmetric clip would produce alone
  [2][3]. Real fuzz circuits are commonly built with more strongly
  asymmetric clipping stages than a symmetric op-amp overdrive design, so
  `distortionHarmonicGain()` gives hard clipping a bigger even-harmonic
  "leak" term than soft clipping at the same drive.

`scheduleDistortedGuitarVoice()` multiplies this waveshaping-derived growth
law by the SAME clean pluck-position law (`pluckPositionPartialGain()`,
reused unchanged from `plucked-string-voice.ts`) -- the distortion is
modeled as happening to the guitar's own plucked-string excitation, not as a
wholesale replacement of it. A small intermodulation floor is added on top
(`intermodFloor` in the code) to represent the real fact that nonlinear
waveshaping partially fills in the clean law's comb-filter nulls -- it
creates new frequency content from PRODUCTS of the input partials, something
a purely linear rescaling of each partial individually cannot do.

The envelope is also genuinely different from the clean model: distortion
pedals/amps apply heavy compression, which flattens a note's natural decay
into a longer, more level sustain before release (`sustainHoldSeconds`) --
distinct from the clean plucked-string model's immediate exponential
per-harmonic decay from the attack peak.

Sullivan's 1990 Computer Music Journal paper is the most directly relevant
prior art for this exact architecture: it extends Karplus-Strong plucked-
string synthesis (the same lineage `plucked-string-research.md` cites for
`harmonicDecaySeconds()`) specifically to synthesize distorted electric
guitar by passing the plucked-string excitation through a nonlinear
waveshaper [4] -- conceptually the same "pluck excitation, then nonlinear
reshaping" structure this file uses, just implemented additively (matching
this package's existing style) rather than via a literal waveguide +
sample-level waveshaper.

## 3. Guitar Harmonics, GM 31: artificial/pinch harmonic

A natural/artificial ("pinch") harmonic is produced by touching the string
at a node -- a fraction `1/nodeDivisor` of its length -- at the moment it's
plucked. Every vibrational mode WITHOUT a node at that point is damped out
almost instantly; only the harmonic family whose nodes line up with the
touch point keeps ringing [1][5]. This produces a bell-like, overtone-only
timbre structurally different from a normal pluck, where the fundamental and
every harmonic are free to ring.

`scheduleGuitarHarmonicVoice()` models this by pitch-shifting the note by
`12*log2(nodeDivisor)` semitones and rendering it through the EXISTING
plucked-string model at that shifted pitch -- the "virtual string" the
touched node effectively behaves as. `nodeDivisor = 4` (touching at the
quarter point, producing the 4th mode, two octaves above the open-string
pitch) is this prototype's default specifically because 24 semitones is an
EXACT equal-tempered interval; the 1/3-node's 3rd-harmonic (an octave plus a
fifth above the fundamental) can only be approximated by equal temperament
(19 semitones ≈ a ratio of 2.9966, not exactly 3), so this prototype avoids
that extra approximation by choosing the node that doesn't need it.

## 4. What this prototype does not do

- **No true nonlinear sample-level waveshaping.** `distortionHarmonicGain()`
  is a simplified, representative harmonic-amplitude-growth LAW, not a
  literal waveshaper function (`y = tanh(k*x)` or similar) applied to a
  synthesized waveform sample-by-sample, the way `WaveShaperNode` or
  Sullivan's original implementation would. This package's additive-
  oscillator architecture (shared with every other voice model here) makes
  the harmonic-law approach the natural fit; the underlying acoustic
  behavior (odd/even harmonic growth with drive, soft-vs-hard-clip rolloff
  difference) is the same either way, but the SPECIFIC numeric exponents in
  `distortionHarmonicGain()` are this prototype's own reasonable
  approximation of the cited qualitative direction, not measured/derived
  from a specific real circuit's transfer function.
- **No 1/3-node (3rd harmonic) or other non-exact-semitone pinch-harmonic
  positions** -- only the exact-octave 2-octave (`nodeDivisor=4`) harmonic
  is modeled; see section 3.
- **No rendered-song-measured output level**, same caveat every other
  prototype voice level in this package carries.

## References

[1] Fletcher, N. H. & Rossing, T. D., *The Physics of Musical Instruments*,
    2nd ed., Springer-Verlag, 1998 -- string harmonics/node-damping and
    electric-guitar pickup/tone-control background.

[2] Pakarinen, J. & Yeh, D. T., "A Review of Digital Techniques for Modeling
    Vacuum-Tube Guitar Amplifiers," *Computer Music Journal*, 33(2), 85-100,
    2009 -- soft-clip vs. hard-clip harmonic generation, symmetric vs.
    asymmetric clipping and even-harmonic generation.

[3] General nonlinear-waveshaping-distortion literature consistent with [2]:
    a smooth (soft) nonlinearity concentrates energy in low-order harmonics,
    while a sharp/discontinuous (hard) nonlinearity approaches a square
    wave's slowly-decaying odd-harmonic series as drive increases.

[4] Sullivan, D. A., "Extending the Karplus-Strong Algorithm to Synthesize
    Electric Guitar Timbres with Distortion and Feedback," *Computer Music
    Journal*, 14(3), 26-37, 1990 -- the direct prior-art precedent for
    "plucked-string excitation through a nonlinear waveshaper" as a
    distorted-electric-guitar synthesis technique.

[5] Standard string-harmonics technique description (node damping producing
    an overtone-only timbre), consistent with [1]'s general string-mode
    treatment.
