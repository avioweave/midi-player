# Bowed-string acoustics research: violin-family voice synthesis

**Status:** research + a small opt-in prototype (`src/bowed-string-voice.ts`,
`src/bowed-string-family-voices.ts`). Companion to
`docs/plucked-string-research.md` and `docs/piano-acoustics-research.md` for
the GM Strings family's BOWED instruments (40-43) plus Pizzicato Strings
(45) -- a genuinely different excitation from either the piano's hammer
strike or the guitar/bass's pluck. Every physical claim below is sourced;
see the reference list at the end.

## Why a separate model from both the piano and the plucked-string family

A bowed string is **self-sustaining**: the bow continuously feeds energy
into the string via friction for as long as it's drawn, the same structural
category as a blown wind instrument (a flute's air jet, a reed's buzz) and
genuinely unlike every other voice in this package so far, all of which are
struck or plucked and then left to ring out and decay:

1. **No natural decay while held.** The piano's hammer strike and the
   guitar/bass's pluck are one-shot events; the string rings out afterward
   and the whole model (register-dependent decay times, per-harmonic decay)
   exists to capture THAT ringing-out behavior. A bowed note has almost none
   of that: while the bow is drawn, the tone holds at a steady level, and it
   stops quickly once the bow lifts. This is the single biggest reason this
   needed its own file rather than reusing `plucked-string-voice.ts` with
   different numbers.
2. **Helmholtz motion, not a simple vibrating string.** A bow doesn't just
   displace the string once (a pluck) or hit it (a hammer) -- it drives a
   specific, self-sustaining stick-slip cycle whose bridge-force waveform is
   an (idealized) sawtooth, richer in upper harmonics than a plucked note of
   the same pitch.
3. **A brief, audibly unstable attack before the tone locks in.** Real bow
   attacks show a few periods of irregular motion before settling into
   clean, periodic Helmholtz motion -- a different kind of transient from
   either the piano's short hammer-strike noise burst or the plucked-string
   model's near-instantaneous pluck.
4. **A body resonance every instrument in the family has** (unlike the
   guitar/bass family, where solid-body electrics explicitly have none).

## 1. Helmholtz motion and the sawtooth bridge-force waveform

Helmholtz first described how a bowed string doesn't vibrate sinusoidally:
a single kink -- the "Helmholtz corner" -- travels back and forth along the
string, reversing orientation each time it reflects off an end. As the
corner passes the bow, it triggers alternating stick/slip friction: the
string sticks to the bow hair for the majority of each cycle (while the
corner travels the long way to the player's finger and back) and slips
rapidly across the bow hair during the shorter trip to the bridge and back
[1][2]. The resulting transverse force the string exerts on the bridge is,
for ideal Helmholtz motion, a **sawtooth wave**: the force ramps up (or
down) linearly, then snaps back sharply each time the corner reflects from
the bridge [1][2][3].

A sawtooth's harmonic series falls off much more slowly than a plucked
string's `sin(n*pi*p)/n^2` comb-filtered law -- a bowed note is
characteristically richer in upper harmonics than a plucked note of the
same pitch. This prototype encodes that directly: `bowedHarmonicGain(ratio,
exponent)` uses a shallow power-law rolloff (`harmonicRolloffExponent`
around 1.0-1.5 across the family's profiles in
`bowed-string-family-voices.ts`) in clear contrast to the plucked-string
model's effective `n^2` falloff, while staying in this package's existing
explicit per-partial additive-oscillator style rather than switching to a
literal sawtooth carrier (the same structural choice `piano-acoustic-
voice.ts` and `plucked-string-voice.ts` already made).

**Velocity(bow-pressure)-to-brightness:** real bowed strings do get
modestly brighter under a harder bow stroke, but nowhere near as
dramatically as brass's lip-reed-driven brightening (`docs/brass-
research.md` section 2) -- `bowedEffectiveRolloffExponent()` shaves at most
`velocityBrightnessGrowth` (a small fraction, 0.18-0.25 across this
prototype's profiles) off the baseline exponent at full velocity, a
deliberately modest effect stated plainly as this prototype's own
simplification, not a measured bowed-string dynamic-brightness curve.

## 2. The bow-scrape settling attack

Establishing stable Helmholtz motion is not instantaneous. Woodhouse &
Galluzzo's review of bowed-string research describes and shows measured
examples of bow-attack transients: some attacks establish the sawtooth
waveform immediately ("a perfect attack"), while others show "a transient
which eventually settles into Helmholtz motion but with a few
period-lengths of irregular motion first" [4]. Schelleng's classic playability
analysis and its modern refinements (the minimum/maximum bow-force limits,
and the "wolf note" phenomenon near a strong body resonance) are built
entirely around the physical requirement that the player's bow force/speed
fall in a specific window for Helmholtz motion to establish and sustain
itself at all -- outside that window the string produces "surface" (too
little force, multiple slips per cycle) or "raucous/crunchy" (too much
force) sound instead of the clean sawtooth [5].

This prototype encodes the settling transient as TWO structural devices,
both confined to the attack window only (unlike `calliope-voice.ts`'s
continuous whole-note steam-pressure wobble):

- **A filtered noise burst** (`createBowScrapeTransient()`) that fades out
  across the whole settling window, representing the audible "scrape"/
  "surface sound" character of the not-yet-locked-in string.
- **A couple of small pitch perturbations** on every oscillator
  (`PITCH_INSTABILITY_STEPS`/`PITCH_INSTABILITY_CENTS` in
  `bowed-string-voice.ts`) that resolve to the true pitch exactly at the end
  of the attack window -- a simplified stand-in for the irregular pre-lock
  motion [4] describes, not a literal simulation of slip-stick transients.

**Register-dependent settling time:** lower notes (physically longer,
heavier strings) are modeled as taking a little longer to settle
(`bowSettlingSecondsForNote()`), the same register-dependent-transient
framing `calliope-voice.ts`'s `calliopeAttackSeconds()` uses for its own
(different, pressure-build) reason -- this prototype's own reasonable
inference from the general physical direction, not a measured curve.

## 3. The self-sustaining, near-flat envelope

Because the bow keeps feeding energy into the string for as long as it's
drawn, a bowed note's gain envelope is fundamentally different from every
other voice in this package: attack, then a FLAT hold at the same level
through to note-off, then a FAST release (tens of milliseconds, set by
`BowedStringProfile.releaseSeconds`) -- not the plucked-string model's
multi-second, per-harmonic-varying natural decay tail, and not the piano's
register-dependent decay either. `scheduleBowedStringVoice()` implements
this with an explicit re-assertion of the same gain value right at
note-off (the same device `calliope-voice.ts`'s own wind-like envelope
uses), so a test can assert the hold is genuinely flat rather than
inferring it from two endpoints of a ramp.

## 4. Body resonance per instrument size

Every bowed string in the violin family couples energy into its own body's
resonant modes, most famously the Helmholtz-like "main air" resonance
(commonly labeled **A0**) -- a genuinely measured, well-documented acoustic
feature, unlike the guitar/bass family where a solid-body electric has NO
such resonance at all. The violin's A0 is widely and consistently reported
in the ~270-280Hz range across independent studies: ~275Hz in a
double-symmetrical violin-body study [6], ~270-282Hz across several
holography/modal-testing measurements of a specific research violin [7],
and ~270Hz cited directly in Helmholtz-resonance modeling work [8].

For viola, cello, and contrabass, this prototype does NOT have equally
precise, widely-replicated single-number citations the way the violin's A0
is documented -- the main-air-resonance frequency scales down with body
size across the family, but published figures vary by specific instrument,
body style, and measurement method (Hutchins' violin-octet scaling work
gives illustrative numbers for her NEW, non-standard octet instruments, not
conventional violas/cellos/basses, and one informal summary source gives
viola main-air resonances in the ~220-230Hz range and cello figures around
~100-110Hz, without the same rigor as the violin A0 citations above) [6][9].
This prototype states PLAINLY that its viola (~230Hz), cello (~105Hz), and
contrabass (~60Hz) body-resonance constants
(`bowed-string-family-voices.ts`) are simplifying, representative
assumptions following the correct qualitative direction (larger body =
lower resonance, scaling roughly with the family's size progression), not
measured values for any specific real instrument -- the same honesty
convention `docs/plucked-string-research.md` section 3.1 and this package's
other research docs already use for their own approximated filter
constants.

Modeled, same as `plucked-string-voice.ts`'s `BodyResonanceProfile`, as ONE
peaking-filter boost rather than the full coupled multi-mode body transfer
function a real instrument has (which includes multiple air and wood/plate
modes, e.g. A0, A1, B1-/B1+ for the violin [7][9]) -- an explicit,
deliberate simplification.

## 5. Why the velocity-brightness effect is deliberately SMALL here

The task's framing calls out brass's spectral-brightness-vs-dynamic-level
relationship as genuinely different from strings' (and every other voice's)
-- see `docs/brass-research.md` section 2 for the much larger, well-measured
brass effect. Bowed strings do have SOME comparable effect (harder bowing
couples a little more energy into upper partials), but this prototype
deliberately keeps `velocityBrightnessGrowth` small (0.18-0.25) across every
bowed profile specifically so the two families read as structurally
different in code, not just differently tuned -- consistent with the task's
explicit instruction to make brass's dynamic-brightness relationship
"genuinely different."

## 6. Pizzicato Strings (GM 45): reuses the plucked-string model, not this one

Per the task's own framing, pizzicato is a genuinely different, PLUCKED
excitation from bowing -- so `bowed-string-family-voices.ts`'s
`pizzicatoStringsVoice` reuses the EXISTING `schedulePluckedStringVoice()`
model (`plucked-string-voice.ts`) with a violin-family-appropriate preset
(`PIZZICATO_STRINGS_PROFILE`: plucked nearer the middle of the string than a
guitar pick, a fast decay since pizzicato notes are characteristically
short) rather than reusing any of this file's bowed-model code or body-
resonance data. This is a thin wiring choice, not a new physical model --
see `guitar-bass-voices.ts`'s own precedent for thin per-program wiring over
a shared model.

## 7. What this prototype does not do

- **No measured per-harmonic-decay or slip-stick waveguide simulation.**
  This stays in the additive-oscillator style every other voice in this
  package uses; it does not implement a literal delay-line/waveguide bowed-
  string model (e.g. a digital waveguide with a friction-curve nonlinearity
  in the loop).
- **No wolf-note modeling.** The cited literature's wolf-note phenomenon
  (strong interaction between the bowed string and a body resonance near
  the played pitch, especially on cello) [5] is not simulated -- this
  prototype's single peaking-filter body resonance has no frequency-
  dependent coupling back into the bowing dynamics.
- **No sul ponticello / sul tasto / other bow-position technique
  modeling.** Unlike `plucked-string-voice.ts`'s pluck-position parameter
  (directly modeling a real player choice), this prototype has no
  equivalent bow-position parameter; every note of a given instrument uses
  the same harmonic-rolloff baseline regardless of where along the string a
  real player would bow.
- **No vibrato.** A genuinely common, expressive bowed-string technique,
  left for a future pass -- this prototype's only pitch modulation is the
  brief, non-optional settling-transient perturbation (section 2), not a
  player-controlled vibrato.
- **No measured per-instrument body-resonance data for viola/cello/
  contrabass** (section 4's explicit honesty statement) -- only the
  violin's A0 is grounded in multiple independently-replicated citations.
- **No rendered-song measurement behind `BOWED_STRING_VOICE_LEVEL`** --
  same caveat as `plucked-string-voice.ts`'s `PLUCKED_STRING_VOICE_LEVEL`.
- **No Tremolo Strings (GM 44) model** -- tremolo is a bowing TECHNIQUE
  (rapid alternating up/down bow strokes) layered on top of the same
  physics modeled here, not a different excitation; it needs its own
  rapid-retrigger/amplitude-modulation treatment, deferred (see
  `bowed-string-family-voices.ts`'s top-of-file docs).

## References

[1] Woodhouse, J., "The acoustics of the violin: a review," *Reports on
    Progress in Physics*, 77(11), 115901, 2014 -- Helmholtz motion
    description, the sawtooth bridge-force waveform, and the violin body's
    normal-mode/resonance behavior.

[2] Güttler, K. & Askenfelt, A. (and the broader bowed-string-physics
    literature collected in) Galluzzo, P., "The Bowed String As We Know It
    Today," *Acta Acustica united with Acustica*, 90(4), 579-589, 2004 --
    Helmholtz-corner description and measured "perfect" vs. "settling" bow-
    attack transients (cited directly in section 2).

[3] Schelleng, J. C. & the SMAC 2023 restatement in "Mapping Playability:
    The Schelleng Diagram and Its Relatives for Bowed Strings and Wind
    Instruments," *Proc. SMC/SMAC 2023* -- simulated Helmholtz-motion bridge-
    force/bow-velocity waveforms (the sawtooth force / stick-slip velocity
    pair this doc's section 1 describes).

[4] Galluzzo, P. (see [2]) -- the specific "eventually settles into
    Helmholtz motion but with a few period-lengths of irregular motion
    first" attack-transient description cited directly in section 2.

[5] Woodhouse, J. & (minimum-bow-force analysis) "On Minimum Bow Force for
    Bowed Strings," *Acta Acustica*, 2020 (doi:10.3813/aaa.919060) --
    Schelleng's minimum/maximum bow-force playability limits and the wolf-
    note phenomenon near a strong body resonance (cello C2 string example).

[6] Hutchins, C. M., "A 30-year experiment in the acoustical and musical
    development of violin-family instruments," *J. Acoust. Soc. Am.*, 92(2),
    1992 -- violin-family body-size/resonance scaling (the "main air"/A0 and
    "main wood" resonance framework this doc's section 4 summarizes; her
    specific numeric tables describe her NEW octet instruments, used here
    only for the qualitative size-vs-resonance direction).

[7] Rossing, T. D. & Hansen, U. J., "Normal Modes of Vibration in a
    Violin," Proc. 137th Meeting, Acoustical Society of America, 1999 --
    modal-testing measurements giving the violin's A0 (f-hole/Helmholtz)
    mode at ~279-286Hz on a specific research instrument.

[8] Coffey, J., "Air Cavity, f-holes and Helmholtz Resonance of a Violin or
    Viola," 2013 (LISA FEA modeling report) -- states the violin A0
    resonance at "about 270 Hz," independently consistent with [6][7].

[9] Jansson, E. V. (summarized via general violin-acoustics references) --
    background for the general air (A0, A1) / wood (B1-, B1+) resonance-
    mode framework; this doc's viola/cello/contrabass numeric approximations
    are this prototype's own representative inference from the qualitative
    size-scaling direction this framework establishes, not measurements
    drawn from this specific reference (see section 4's honesty statement).
