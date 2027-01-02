# Free-reed family acoustics research: reeds, not organ flue pipes

**Status:** research + a small additive prototype (`src/free-reed-voice.ts`), parallel to
`src/organ-voice.ts` and `src/calliope-voice.ts`. GM programs 20-23 (0-indexed) -- Reed Organ,
Accordion, Harmonica, Tango Accordion -- are currently played by the flat single-oscillator
fallback in `engine.ts`. This document is the acoustic grounding for a dedicated voice; every
numeric constant below is a simplified, representative approximation of the cited sources, not
a measurement of one specific instrument -- see "What this prototype does not do."

## Why free reeds are a third, genuinely different mechanism

`docs/organ-research.md` already draws the line between Hammond's electromechanical tonewheel
mechanism (GM 16-17) and a real wind-driven flue pipe organ (GM 18-19). GM programs 20-23 are a
**third** mechanism, different from both: a **free reed** -- a thin metal or cane tongue that
vibrates near (but not exactly at) its own fixed mechanical resonance while a flow of air from
bellows (reed organ, accordion, tango accordion) or breath (harmonica) passes it.

Fletcher & Rossing's own reed-instrument chapter draws the key theoretical distinction directly:
reed generators are "pressure-controlled valves," and there are two fundamentally different
types -- reeds the blowing pressure forces **open** (the human larynx, brass players' lips,
and **harmonium/free reeds**) vs. reeds the blowing pressure forces **closed** (clarinet/oboe-
style reeds, and organ reed pipes). The opening type, which includes free reeds, "can act as a
sound generator over only a very narrow fundamental frequency range just above the resonance
frequency of the reed, and can do so in some cases even without the aid of a resonant pipe" --
and the text names exactly this family: *"reeds, which are used in instruments such as the
harmonium, mouth organ, and accordion, can be blown either by pressure or by suction"* [1][2][3].
This is categorically different from an organ FLUE pipe's air-jet/edge-tone excitation
(`docs/organ-research.md` section 2.1, `docs/calliope-acoustics-research.md` section 1) -- a
free reed needs no jet impinging on an edge at all; the reed itself is the vibrating, pressure-
controlled valve.

## 1. The four instruments, one shared mechanism

- **Reed Organ (GM 20):** bellows-driven (foot-pumped or hand-pumped), each note its own fixed
  free reed in a chamber, no pipe resonator.
- **Accordion (GM 21) / Tango Accordion (GM 23):** hand-bellows-driven, reeds mounted in small
  individual chambers ("reed blocks"); "Tango Accordion" (bandoneón-style registration in GM)
  shares the identical reed-excitation physics, differing only in body/registration, not
  mechanism.
- **Harmonica (GM 22):** breath-driven (player's own lungs, not bellows), reeds mounted directly
  in slots on a reed plate the player's mouth seals against.

Cottingham's survey paper on free-reed acoustics groups exactly these instruments together as
"Western free-reed instruments," contrasted with the Asian mouth-organ tradition that (unlike
the accordion/harmonica/reed organ) requires a pipe resonator to function at all [4]. This
package's `scheduleFreeReedVoice()` uses one shared physical model (partial bank, reed lock-in
attack, breath/bellows noise bed) parameterized by a `FreeReedKind` discriminant for the four
GM programs, mirroring exactly how Cottingham's own literature review treats them as one family
with per-instrument variations.

## 2. Spectrum and attack: reed-colored, not a clean organ-pipe tone

### 2.1 Reed lock-in: a brief pitch/amplitude instability as the reed locks into driven frequency

A free reed's self-sustained oscillation is driven by its coupling to the airflow through the
slot it partially covers, not by a separate resonator selecting its pitch the way an organ pipe
does. Cottingham's ICA 2013 paper on transient phenomena in free-reed instruments describes the
reed's motion as "dominated by the fundamental transverse beam mode, but higher transverse modes
and the first torsional mode are usually present during steady oscillation, even at low
amplitude," and separately documents that "interaction of the reed with a resonance in the
instrument can result in unusual effects" -- i.e. the reed's settling behavior at note onset is
genuinely more complex and less monotonic than a simple ramp-up-to-pitch [5]. Fletcher's own
theoretical free-reed-instability model (applied specifically to a free reed in a rigid chamber,
as in the harmonica/accordion/reed-organ family) is the standard reference for this reed-self-
excitation behavior, described in detail (and its predictions compared against careful
experiments) in the Euphonics online restatement of Fletcher's and Tarnopolsky/Fletcher/Lai's
published work [6][7]. Cottingham's companion ICA 2016 paper on "Reed chamber resonances and
attack transients in free reed instruments" focuses specifically on the attack: small reed-
chamber cavities have resonances that, for higher-pitched reeds especially, sit close enough to
the reed's own vibration frequency to perturb (and in extreme "choking" cases, even suppress) the
reed's onset -- direct evidence that the attack is its own distinct, sometimes-unstable physical
event, not an instantaneous pitch lock [8].

**Design implication:** model the attack as a brief OVERSHOOT-then-settle pitch instability
(start above the resolved pitch, briefly undershoot, then settle exactly on pitch), rather than
the organ pipe's monotonic upward scoop (`docs/calliope-acoustics-research.md` section 3.2,
`docs/organ-research.md` section 2.2) -- reflecting the cited literature's description of a
reed's onset as a multi-mode, sometimes-interfered-with settling process rather than a clean
ramp. `FREE_REED_LOCK_IN_SECONDS` (20ms) is deliberately brief: shorter than even the gentle
wind-organ chiff (`WIND_ORGAN_ATTACK_SECONDS`, 12ms, is actually close, reflecting that both are
genuinely fast physical events at ordinary playing pressure) and far shorter than the calliope's
slow steam pressure-build (45-95ms).

### 2.2 Harmonic-rich, reed-colored spectrum -- brighter for harmonica than for bellows reeds

A free reed's airflow modulation (the reed tongue alternately opening and closing the slot) is
a strongly nonlinear, nearly on/off process, which is why free-reed instruments are documented
as producing a harmonically rich tone rather than a clean sine -- closer in spectral character
to the buzzy excitation this package's own calliope/wind-organ voices already model with a
sawtooth carrier (sections 4.1 of `docs/calliope-acoustics-research.md`) than to the Hammond
organ's deliberately-sine tonewheel partials (`docs/organ-research.md` section 1.1). Harmonica
reeds are smaller, stiffer, and driven at comparatively high breath pressure directly against
the player's mouth cavity, which the literature on harmonica playing describes as producing a
brighter, more aggressive reed tone than the larger, more heavily bellows-buffered reeds of an
accordion or reed organ (consistent with Cottingham's general free-reed acoustics overview
noting reed size/stiffness and driving pressure as the key spectral-shaping variables across
the Western free-reed family) [4][9].

**Design implication:** `FREE_REED_PARTIALS` (ratios 1-5, full integer series, decreasing gain)
is shared across all four instruments as the base spectrum; `freeReedBrightnessForKind()`
scales upper-partial gain up for harmonica (1.15x) and down for reed organ (0.85x), reflecting
the cited breath-vs-bellows driving-pressure/reed-size distinction without inventing a separate
spectral model per instrument.

## 3. Velocity: a wide, bellows/breath-pressure-driven dynamic range

Unlike either organ mechanism (`docs/organ-research.md` section 3) or the calliope's essentially
binary valve (`docs/calliope-acoustics-research.md` section 2), a free-reed instrument's loudness
genuinely does track how hard the player drives air through it: harder bellows pressure or
stronger breath really does produce a louder, more reed-saturated tone, not just a different
registration choice. Fletcher & Rossing's reed-generator theory frames this directly: the
generator is a pressure-controlled valve whose behavior (including amplitude) is a continuous
function of the driving (blowing) pressure, not a binary switch [1][2]. Cottingham's accordion
pitch-bending paper corroborates this from a player-technique angle, discussing how real
accordionists vary blowing pressure continuously to control both pitch and dynamics [9].

**Design implication:** `velocityToFreeReedGain()` uses a wide band (`FREE_REED_VELOCITY_GAIN_
FLOOR = 0.3`, `...BONUS = 0.7`) spanning more than a 2x ratio across the MIDI velocity range --
deliberately closer to the piano voice's wide dynamic range than to either organ mechanism's
moderate band or the calliope's near-flat valve behavior.

## 4. Breath/bellows noise: a continuous, quieter, lowpass-filtered noise bed

All four instruments have audible airflow noise under the reed tone -- turbulence from the
player's breath (harmonica) or from bellows air forced through the reed chamber (accordion,
tango accordion, reed organ) -- structurally the same phenomenon as the calliope's continuous
turbulent-jet noise bed (`docs/calliope-acoustics-research.md` section 4.2) but at far lower
pressure and filtered differently: a gentle, muffled airflow hiss rather than a bandpassed
texture centered on the driven tone. This matches the reed-chamber-resonance literature's own
framing of free-reed instruments' reed chambers/cavities as small, secondary acoustic spaces
that shape but do not themselves generate a resonant, tone-centered acoustic signature the way
a calliope bell or organ pipe does [8][10].

**Design implication:** `createFreeReedNoiseBed()` uses a LOWPASS filter (not the calliope's
bandpass), and is mixed at per-`FreeReedKind` levels reflecting how directly and forcefully air
moves past the reed: harmonica highest (`0.045`, direct mouth breath into the reed plate),
accordion/tango accordion moderate (`0.03`, bellows through a chamber), reed organ lowest
(`0.015`, bellows mechanism further damped by the instrument's own cabinet).

## 5. What this prototype does *not* do (explicitly scoped out)

- No musette/wet-tuning model (the classic accordion "chorus" effect of two or three reeds per
  note, deliberately detuned from each other by a few cents) -- a real, well-documented
  accordion/musette-registration feature, but a separate per-instrument registration choice
  layered on top of this shared single-reed-per-note model, not implemented here.
- No reed-chamber-resonance "choking" interaction Cottingham's ICA2016 paper documents for
  higher-pitched reeds -- a real but second-order effect specific to particular reed/chamber
  geometry combinations, out of scope for this representative per-note model.
- No vocal-tract/embouchure pitch-bending model for Harmonica (a real, heavily technique-
  dependent playing effect Cottingham's ISMA2010 paper studies directly [9]) -- MIDI pitch-bend
  data, if present in a song, is handled by the existing engine-level pitch-bend path, not by
  this voice's own synthesis.
- No per-reed physical simulation of the reed's own bending-mode mechanics (no waveguide/
  physical model of the reed-plus-chamber system) -- same additive-oscillator-plus-noise
  approximation level the calliope and piano voices already use for their own excitation
  mechanisms.
- No shared bellows-pressure-sag simulation across simultaneous notes on one bellows (a real
  accordion/reed-organ chord does interact pneumatically) -- each note is synthesized
  independently, same scope boundary `docs/calliope-acoustics-research.md` section 7 already
  draws for the calliope's single boiler.

## References

1. Fletcher, N.H. & Rossing, T.D., *The Physics of Musical Instruments*, 2nd ed., Springer,
   1998, Chapter 13 ("Sound Generation by Reed and Lip Vibrations") -- the pressure-controlled-
   valve framework distinguishing opening-type reeds (human larynx, lips, **harmonium/free
   reeds**) from closing-type reeds (clarinet/oboe, organ reed pipes), and Section 13.4 "Free
   Reeds" explicitly naming the harmonium/mouth-organ/accordion family.
   https://link.springer.com/book/10.1007/978-0-387-21603-4
2. Fletcher, N.H. & Rossing, T.D., *The Physics of Musical Instruments* -- full-text PDF mirror
   of the same Chapter 13 reed-generator material cited above (table of contents/chapter text
   cross-check).
   https://csclub.uwaterloo.ca/~pbarfuss/The_Physics_of_Musical_Instruments.pdf
3. Fletcher, N.H. & Rossing, T.D., *The Physics of Musical Instruments* -- Academia.edu-hosted
   table of contents confirming "13.4. Free Reeds" as its own numbered section within the
   reed-and-lip-vibration chapter.
   https://www.academia.edu/1878863/The_physics_of_musical_instruments
4. Cottingham, J., "Acoustics of free-reed instruments," *Physics Today*, DOI 10.1063/1.3563819
   -- groups harmonica, accordion, concertina, and reed organ/harmonium as "Western free-reed
   instruments," contrasted with the pipe-resonator-requiring Asian mouth-organ tradition.
   https://physicstoday.aip.org/features/acoustics-of-free-reed-instruments
5. Cottingham, J., "Modes of reed vibration and transient phenomena in free reed instruments,"
   *Proc. Mtgs. Acoust.* 19, 035061 (2013), ICA 2013 Montreal -- reed motion dominated by the
   fundamental transverse mode with higher modes/torsional mode present even at low amplitude;
   reed-cavity-resonance interference effects, specifically for harmonica/accordion/reed organ.
   https://pubs.aip.org/asa/poma/article/19/1/035061/839040/
6. Tarnopolsky, A., Fletcher, N.H. & Lai, J.C.S. (summarized), "Fletcher's model for free-reed
   instability," Euphonics online textbook -- restatement of Fletcher's theoretical free-reed-
   in-a-chamber instability model and its experimental validation.
   https://euphonics.org/11-6-1-fletchers-model-for-free-reed-instability/
7. Fletcher, N.H., theoretical free-reed generator papers as summarized/cited in [6] --
   foundational linearized-instability analysis for a nonlinear valve (a free reed) under mean
   flow with acoustic feedback.
8. Cottingham, J., "Reed chamber resonances and attack transients in free reed instruments,"
   Proc. ICA 2016, Buenos Aires, paper ICA2016-748 -- reed-chamber cavity resonances and their
   effect on attack transients/pitch, including documented "choking" interference for
   higher-pitched accordion/harmonica reeds.
   http://www.ica2016.org.ar/ica2016proceedings/ica2016/ICA2016-0748.pdf
9. Cottingham, J., "Pitch bending and multiple-mode reed vibration in mechanically-blown free
   reed instruments," Proc. ISMA 2010, paper p33 -- player-controlled blowing-pressure/pitch
   interaction in accordion and related mechanically-blown free-reed instruments.
   https://acoustics.asn.au/conference_proceedings/ICA2010/cdrom-ISMA2010/papers/p33.pdf
10. Cottingham, J., "Resonators in free reed instruments: Good, bad, and unusual effects,"
    *J. Acoust. Soc. Am.* 155(3_Suppl), A149 (2024) -- reed-chamber resonances as a distinct,
    secondary acoustic element from the reed itself, contrasted with true pipe resonators.
    https://pubs.aip.org/asa/jasa/article/155/3_Supplement/A149/3301704/
