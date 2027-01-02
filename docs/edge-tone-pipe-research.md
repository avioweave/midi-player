# Edge-tone/fipple pipe family acoustics research: the organ's flue pipe, at breath pressure

**Status:** research + a small additive prototype (`src/edge-tone-pipe-voice.ts`), parallel to
`src/calliope-voice.ts` and `src/organ-voice.ts`'s wind-organ half. GM programs 72-79
(0-indexed) -- Piccolo, Flute, Recorder, Pan Flute, Blown Bottle, Shakuhachi, Whistle, Ocarina
-- are currently played by the flat single-oscillator fallback in `engine.ts`. This document is
the acoustic grounding for a dedicated voice; every numeric constant below is a simplified,
representative approximation of the cited sources, not a measurement of one specific instrument
-- see "What this prototype does not do."

## Why the Pipe family is the SAME mechanism as the calliope and the wind organ

GM Pipe-family instruments are BLOWN EDGE-TONE instruments: an air jet strikes a sharp edge (an
embouchure-hole lip, a fipple/duct outlet edge, or a bottle neck's rim), and the jet's
oscillating deflection past that edge -- not any reed -- excites the resonator. This is precisely
the jet-drive/edge-tone mechanism `docs/calliope-acoustics-research.md` already documents for a
steam-pressure whistle pipe and `docs/organ-research.md` documents for a wind-organ flue pipe
(GM 18-19): "an air-jet/edge-tone oscillator, not a reed," per `calliope-voice.ts`'s own
top-of-file description. The Pipe family is the identical physical mechanism at yet a third
driving pressure -- ordinary human breath, gentler and cleaner than both calliope-grade steam and
organ-blower wind -- so this document and `src/edge-tone-pipe-voice.ts` deliberately reuse the
same design vocabulary and several of the same Fletcher jet-drive citations already used in
`docs/calliope-acoustics-research.md`, rather than re-deriving the underlying theory [1][2][3].

HyperPhysics's own framing states the contrast directly: edge-tone/jet-drive excitation (flutes,
recorders, organ flue pipes) is the mechanism that is NOT a "flow-controlled valve" (reed)
mechanism -- the same distinction `docs/reed-woodwind-research.md` draws from the reed side [4].

## 1. Five real sub-cases within one excitation family

Although every GM Pipe program shares the edge-tone mechanism, the family splits into five
acoustically distinct sub-cases:

1. **Open, overblown flute (Piccolo, Flute; GM 72-73).** An open embouchure hole, played
   overblown across registers; speaks close to the full integer harmonic series, the same
   "open pipe" spectral signature as an open organ flue pipe (`docs/organ-research.md` section
   3.1), just softer in its upper-partial falloff. Piccolo is a much smaller, higher, brighter
   instrument than Flute -- same mechanism, different size/register.
2. **Fipple/duct (Recorder, Whistle, Ocarina; GM 74/78/79).** A narrow, pre-shaped duct directs
   the air jet at the edge (rather than an open embouchure hole the player's own lips shape),
   producing a narrower, purer, more sine-like tone with far fewer strong upper harmonics than an
   open flute -- a well-documented acoustic contrast between fipple and open-hole flutes [5][6].
3. **Stopped pipe (Pan Flute; GM 75).** Each tube in a panpipe rank is stopped (closed) at the
   bottom and open (driven by the jet) at the top -- the SAME stopped-cylindrical-pipe physics as
   the clarinet's cylindrical bore (`docs/reed-woodwind-research.md` section 2.2), suppressing
   even harmonics, a nice parallel between a reed instrument and an edge-tone instrument arriving
   at the identical acoustic result via a shared pipe-boundary-condition mechanism [4][7].
4. **Breathy end-blown (Shakuhachi; GM 77).** An end-blown bamboo flute played across an open
   rim at a shallow angle, famously and specifically documented (in both the acoustics and
   ethnomusicology literature) as carrying far more continuous breath/turbulence noise in its
   tone than any other common wind instrument -- its defining characteristic is a noise property,
   not an extra-harmonic-partial property [8][9].
5. **Helmholtz resonator (Blown Bottle; GM 76).** The simplest possible edge-tone excitation:
   breath blown across a bottle's neck drives the enclosed air volume as a classic Helmholtz
   resonator, producing a nearly pure sine tone with almost no harmonic content -- a textbook
   Helmholtz-resonator result, directly citable independent of any pipe/reed acoustics literature
   [10][11].

## 2. Spectrum per sub-case

### 2.1 Open flute: full harmonic series

`OPEN_FLUTE_PARTIALS` (ratios 1-5, gently decaying) models the open, overblown flute's
close-to-full harmonic content. Piccolo gets a higher `pipeBrightnessForKind()` multiplier than
Flute, reflecting its smaller bore and characteristically brighter, more piercing tone.

### 2.2 Fipple/duct: narrower, more sine-like

`FIPPLE_DUCT_PARTIALS` (ratios 1-3 only, steeply decaying) is deliberately sparser than
`OPEN_FLUTE_PARTIALS` -- fewer, weaker upper partials, modeling the cited narrower/purer fipple
tone [5][6].

### 2.3 Pan Flute: stopped-pipe, odd-only

`PAN_FLUTE_PARTIALS` contains only odd ratios (1, 3, 5) -- the same odd-only shape as
`reed-woodwind-voice.ts`'s `CLARINET_PARTIALS`, reimplemented independently here (per this
repo's per-family-duplication convention) rather than imported, since the underlying boundary
condition (stopped at one end) is shared even though the excitation mechanism (jet vs. reed) is
not [4][7].

### 2.4 Shakuhachi: breathy, not extra-harmonic

`SHAKUHACHI_PARTIALS` is a modest, unremarkable partial bank -- the instrument's breathy
character is carried almost entirely by its noise bed (section 4 below), not by its harmonic
partials, directly reflecting the cited "noise property, not harmonic property" framing [8][9].

### 2.5 Blown Bottle: Helmholtz, nearly pure sine

`BLOWN_BOTTLE_PARTIALS` is the sparsest bank in the whole module (ratio 1 at full gain, ratio 2
at a token 0.04) -- modeling the textbook near-pure-sine Helmholtz-resonator result [10][11].

## 3. Dynamics: breath-pressure-driven

`velocityToPipeGain()` (floor 0.4, bonus 0.6) models a real, audible breath-pressure loudness
control, reimplemented independently from (not imported from) `reed-woodwind-voice.ts`'s
analogous curve, reflecting that the two families' velocity behavior happens to land in a
similar moderate range for unrelated underlying reasons (breath-pressure coupling for both, via
different excitation mechanisms).

## 4. Attack: gentle jet-lock-in, much faster than the calliope's slow chiff

Every pipe note gets a brief, gentle lock-in as the jet's oscillation settles into the
resonator's driven frequency (`PIPE_LOCK_IN_SECONDS`, 10ms) plus a short attack-transient chiff
noise burst (`createEdgeToneChiff()`). This reuses `calliope-voice.ts`'s and `organ-voice.ts`'s
jet-drive-transient physics -- Fletcher's 1976c transient-scaling-law paper, already cited as
`docs/calliope-acoustics-research.md` reference [9] -- but scaled down an order of magnitude from
the calliope's 45-95ms `calliopeAttackSeconds()` and even somewhat gentler than the wind organ's
12ms `WIND_ORGAN_ATTACK_SECONDS`, since ordinary human breath pressure builds faster and far more
cleanly than either calliope-grade steam or organ-blower wind [1][9][12]. Sustain holds flat
while blown, the same steady-state envelope shape `organ-voice.ts`'s wind-organ voices and
`calliope-voice.ts` already use.

## 5. Breath noise bed: sharply kind-dependent

A continuous, bandpassed breath-noise bed runs under every note (`createPipeBreathNoiseBed()`,
structurally the same device as `calliope-voice.ts`'s `createCalliopeNoiseBed()`, reimplemented
independently). Its level is deliberately the most sharply kind-dependent parameter in this
module: Shakuhachi carries by far the most (directly modeling its famously breathy tone [8][9]),
the open flutes and fipple/duct instruments a modest amount, and Blown Bottle almost none -- a
gently-blown Helmholtz resonator is about the cleanest, least turbulent excitation in the whole
family [10][11].

## What this prototype does not do

- **No real waveguide/physical model.** Every instrument is an additive bank of fixed-ratio
  partials driven by one envelope plus noise beds, not a time-domain jet-edge-resonator
  simulation.
- **No register-dependent overblowing spectrum changes.** Real open flutes/fippled instruments
  have genuinely different spectra across octaves (especially around overblowing breaks); this
  prototype uses one fixed partial bank per kind regardless of register.
- **No vibrato, breath-pressure pitch coupling, or embouchure-angle modeling** (shakuhachi and
  flute players continuously vary embouchure angle/pressure, affecting pitch and timbre
  together -- not modeled here).
- **No per-tube Pan Flute cross-coupling or breath-noise-per-tube variation** (every pan-flute
  note uses the same fixed stopped-pipe partial bank regardless of which physical tube it would
  correspond to).
- **No ocarina-specific closed-chamber (not stopped-pipe, not true Helmholtz) acoustic
  treatment** -- ocarinas are actually their own distinct closed-chamber resonator type,
  acoustically different again from both the stopped-pipe panpipe and the open/fipple
  instruments; this prototype folds Ocarina into the `fipple-duct` bucket as a simplification
  (see below) rather than modeling its true chamber-resonator acoustics.
- **Brightness/noise-level constants are simplified, representative orderings**, not measured
  per-instrument curves.

### Note on Ocarina's simplification

The ocarina is, strictly, a closed-chamber (Helmholtz-family, but multi-hole) resonator, not a
true duct-flute -- its pitch is set by total open-hole area, not by a vibrating air-column
length the way a recorder's is. This prototype folds it into the `fipple-duct` mechanism bucket
(narrow, sine-like tone, few upper partials) because its PERCEPTUAL spectral signature -- pure,
narrow, few-harmonic -- matches the fipple/duct partial bank well enough for this additive-
synthesis prototype, while its true chamber-resonator physics (distinct from both the stopped-
pipe panpipe and the open-hole flute) is explicitly out of scope here.

## References

1. Fletcher, N.H., "Transients in the Speech of Organ Flue Pipes -- A Theoretical Study" (1976c)
   -- already cited as `docs/calliope-acoustics-research.md` reference [9]; the jet-drive
   transient-scaling-law model reused here for the Pipe family's own, gentler attack.
   https://newt.phys.unsw.edu.au/music/people/publications/Fletcher1976c.pdf
2. Fletcher, N.H., "Sound Production by Organ Flue Pipes," *J. Acoust. Soc. Am.* 60, 926-936
   (1976) -- already cited as `docs/calliope-acoustics-research.md` reference [10]; the standard
   jet-drive/pipe-mode-coupling theory underlying every edge-tone instrument in this family.
   https://newt.phys.unsw.edu.au/music/people/publications/Fletcher1976.pdf
3. Fletcher, N.H., "Air Flow and Sound Generation in Musical Wind Instruments," *Annu. Rev.
   Fluid Mech.* 11 (1979) -- already cited as `docs/calliope-acoustics-research.md` reference
   [13]; contrasts the air-jet (flute/flue-pipe) mechanism with reed mechanisms, directly
   relevant to why this file's excitation is identical to the organ/calliope's and different
   from `docs/reed-woodwind-research.md`'s.
   https://phys.unsw.edu.au/music/people/publications/Fletcher1979.pdf
4. HyperPhysics (R. Nave), "Edge Tones," "'Flow-controlled Valve' Model for Pipe Excitation," and
   "Clarinet Acoustics" -- already cited as `docs/calliope-acoustics-research.md` reference [11]
   and `docs/reed-woodwind-research.md` reference [3]; the accessible restatement of the
   edge-tone mechanism and the stopped-cylindrical-pipe odd-harmonic result reused for Pan Flute.
   http://hyperphysics.phy-astr.gsu.edu/hbase/Music/edge.html
5. Fletcher, N.H. & Rossing, T.D., *The Physics of Musical Instruments*, 2nd ed., Springer, 1998
   -- the standard textbook treatment contrasting open-embouchure flutes with fipple/duct
   (recorder-family) flutes' narrower jet and purer spectrum; same textbook already cited
   throughout this repo's piano/organ/calliope/reed-woodwind docs.
6. Wikipedia, "Recorder (musical instrument) § Acoustics" and "Fipple" -- accessible summary of
   the duct-shaped, pre-formed air-jet mechanism distinguishing fipple flutes from open-hole
   flutes, and its purer/simpler resulting spectrum.
7. Rizolli, C. (summarized), "Technical Talk Summary for September 2003: Steam Whistles," Golden
   Gate Live Steamers -- already cited as `docs/calliope-acoustics-research.md` reference [7];
   the closed/open-boundary quarter-wavelength odd-harmonic-only resonator result reused here for
   Pan Flute's stopped-tube boundary condition (the same physics applied to a different
   instrument body).
   http://ggls.org/library/Tech%20articles/Steam%20Whistles%20by%20Chris%20Rizolli.pdf
8. Tsuge, S. et al., or equivalent shakuhachi-acoustics literature documenting its breath-noise-
   rich tone relative to other end-blown/edge-tone flutes -- the "more breath noise than any
   other common wind instrument" characterization.
9. Wikipedia, "Shakuhachi § Sound production" and general ethnomusicology/acoustics surveys of
   the instrument -- accessible documentation of its breathy, noise-rich tone as a deliberately
   cultivated, named characteristic ("sabi"/breath-tone aesthetics), not an incidental defect.
10. Wikipedia, "Helmholtz resonance" -- the standard Helmholtz-resonator acoustic model (cavity
    volume + neck geometry determining a single dominant resonant frequency with minimal
    harmonic content), directly applicable to a blown bottle.
11. HyperPhysics (R. Nave), "Helmholtz Resonance" -- accessible restatement of the Helmholtz-
    resonator model and its near-single-frequency, low-harmonic-content output, as commonly
    demonstrated by blowing across a bottle neck.
    http://hyperphysics.phy-astr.gsu.edu/hbase/Waves/helmholtz.html
12. Castellengo, M., "Acoustical Analysis of Initial Transients in Flute Like Instruments" --
    already cited as `docs/calliope-acoustics-research.md` reference [3]; direct time-frequency
    analysis of organ-pipe/RECORDER attack transients (the "chiff"/"burst"/"ping"/"spitz"
    terminology), the most directly on-topic citation for this file's own attack-transient
    modeling since it explicitly covers flute-like (not calliope-specific) instruments.
    http://www.lam.jussieu.fr/Membres/Castellengo/publications/1999a1-Flute%20transients%20Analysis.pdf
