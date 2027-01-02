# Reed-woodwind family acoustics research: single reed vs. double reed vs. clarinet's stopped bore

**Status:** research + a small additive prototype (`src/reed-woodwind-voice.ts`), parallel to
`src/free-reed-voice.ts` and `src/organ-voice.ts`'s wind-organ half. GM programs 64-71
(0-indexed) -- Soprano Sax, Alto Sax, Tenor Sax, Baritone Sax, Oboe, English Horn, Bassoon,
Clarinet -- are currently played by the flat single-oscillator fallback in `engine.ts`. This
document is the acoustic grounding for a dedicated voice; every numeric constant below is a
simplified, representative approximation of the cited sources, not a measurement of one specific
instrument -- see "What this prototype does not do."

## Why the Reed family is not one mechanism, but three

All eight GM Reed-family programs are genuinely BLOWN REED instruments, in the sense Fletcher &
Rossing's woodwind-reed chapter uses the term: a cane reed acting as a pressure-controlled valve
that blowing pressure forces CLOSED (the opposite category from the free reed's pressure-opened
valve already documented in `docs/free-reed-research.md`) [1][2]. But "blown reed" is not one
mechanism -- this family splits into three real, physically distinct sub-cases:

1. **Single reed, conical bore (saxophones, GM 64-67).** One cane reed beats against a fixed
   mouthpiece lay. The saxophone's conical bore behaves acoustically like a complete cone, which
   (unlike a cylindrical tube closed at one end) supports the full integer harmonic series --
   the same "open pipe"-style spectrum the organ/calliope flue-pipe voices use for their own,
   unrelated excitation mechanism [1][3].
2. **Single reed, cylindrical bore (clarinet, GM 71).** The SAME single-reed mouthpiece
   mechanism as the saxophones -- but the clarinet's bore is cylindrical and effectively closed
   at the reed end. A cylindrical tube closed at one end and open at the other is a classic
   quarter-wavelength (stopped-pipe) resonator, and stopped-pipe theory predicts it speaks only
   the ODD harmonics of its fundamental in its lower register -- a textbook, frequently-cited
   acoustic fact and the clarinet's most distinctive, widely-taught spectral signature [1][3][4].
3. **Double reed (Oboe, English Horn, Bassoon, GM 68-70).** Two cane blades beat against EACH
   OTHER rather than against a fixed lay. Fletcher & Rossing's reed chapter treats double reeds
   as their own named category of lip/reed generator, and the double-beating interaction (two
   compliant blades slapping shut against each other, rather than one reed against a rigid
   surface) is documented in the acoustics and performance-practice literature as producing a
   characteristically more nasal, buzzy, harmonically dense tone than a single reed of comparable
   size -- rich in both odd and even harmonics from the more complex waveform the double beat
   produces [1][5][6].

## 1. The eight instruments, three mechanisms

- **Soprano/Alto/Tenor/Baritone Sax (GM 64-67):** single reed, conical bore. Same mechanism,
  differing only in size/register -- Soprano brightest, Baritone darkest, per the standard
  saxophone-family brightness progression.
- **Oboe (GM 68) / English Horn (GM 69) / Bassoon (GM 70):** double reed. English Horn is a
  larger, lower, darker-toned double reed than Oboe; Bassoon is larger and darker still.
- **Clarinet (GM 71):** single reed, cylindrical bore -- the odd-harmonic-biased outlier of the
  family.

This package's `scheduleReedWoodwindVoice()` uses one shared physical model (partial bank by
mechanism, reed lock-in attack, breath-noise bed) parameterized by a `ReedWoodwindKind`
discriminant for all eight GM programs, the same per-kind-discriminant pattern
`free-reed-voice.ts`'s `FreeReedKind` already establishes for a sibling family.

## 2. Spectrum: three genuinely different partial shapes

### 2.1 Saxophone: full harmonic series, conical-bore signature

`SAXOPHONE_PARTIALS` uses ratios 1-6 with monotonically decaying gain -- a conventional, fairly
bright, full-harmonic-series spectrum, consistent with the conical bore's acoustic behavior
described above [1][3].

### 2.2 Clarinet: odd-harmonic-biased, stopped-cylindrical-pipe spectrum

`CLARINET_PARTIALS` deliberately suppresses the even-ratio partials (2, 4, 6) to near-zero gain
while keeping the odd-ratio partials (1, 3, 5, 7) strong -- directly modeling the stopped-pipe
result cited above. Benade's classic acoustics textbook and the widely-taught HyperPhysics
summary both state this as a specific, well-known property of the clarinet's cylindrical,
stopped-at-the-reed bore in its lower (chalumeau) register, distinguishing it acoustically from
every conical-bore woodwind including the otherwise-similar saxophones [3][4][7].

### 2.3 Double reed: dense, nasal/buzzy spectrum, strong in both odd and even harmonics

`DOUBLE_REED_PARTIALS` carries substantial gain at every ratio 1-8, with a higher total
upper-harmonic sum than `SAXOPHONE_PARTIALS` -- modeling the "more complex double-beating
waveform" cited above as richer in harmonics overall, not odd-biased the way the clarinet is
[1][5][6].

### 2.4 Within-mechanism brightness

`reedBrightnessForKind()` scales partial gains above the fundamental per specific instrument:
Soprano Sax brightest among the saxophones down to Baritone Sax darkest; Oboe brightest among
the double reeds, English Horn and Bassoon progressively darker -- a simplified, representative
size/register brightness progression, not a measured curve per instrument.

## 3. Dynamics: breath-pressure-driven, moderate-wide range

A blown reed's loudness genuinely tracks breath/blowing pressure much more directly than an
organ's mostly-registration-driven loudness (`docs/organ-research.md` section 1.3/3.3), but
sustained breath pressure still saturates well short of a struck string's full dynamic span.
`velocityToReedGain()` (floor 0.35, bonus 0.65) is deliberately wider than the organ's narrow
band but narrower than the piano's >12x range, reflecting this middle position.

## 4. Attack: reed-lock-in, reimplemented independently per mechanism

All eight instruments share a brief attack transient as the reed's own beating motion locks into
the driven pitch of the air column -- the same underlying idea as `free-reed-voice.ts`'s
pitch-overshoot lock-in for the (mechanically different) free reed, reimplemented independently
here rather than imported, per this repo's established per-family-duplication convention.
`REED_LOCK_IN_SECONDS` (14ms) is shorter than the free reed's 20ms `FREE_REED_LOCK_IN_SECONDS`,
reflecting that a reed beating against a fixed lay or counter-reed settles faster than a
free-swinging reed oscillating near (not at) its own mechanical resonance in a slot [2][8].
Modeled the same way: a brief pitch overshoot above the resolved frequency, then settle exactly
on pitch by the end of the lock-in window.

Sustain is modeled flat: once a reed is speaking under steady breath pressure, the tone holds at
constant level -- the same self-sustaining-oscillator envelope shape the brass/bowed-string/wind-
organ voices in this package already use, reflecting that a blown reed (like a bowed string or a
lip-reed brass instrument) is a genuinely self-sustained oscillator, not a decaying one.

## 5. Breath noise: quieter, controlled breath -- not bellows leakage

All eight instruments carry a continuous, lowpass-filtered breath-noise bed under the tone,
structurally the same device as `free-reed-voice.ts`'s `createFreeReedNoiseBed()` but
reimplemented independently and tuned quieter: a player's controlled breath through a reed
mouthpiece is a gentler turbulence source than air leaking around a free reed's bellows-driven
slot (`docs/free-reed-research.md` section 4). Within the family, the larger, lower double reeds
(Bassoon > English Horn > Oboe) and larger saxophones (Baritone > Tenor > Alto > Soprano) carry
somewhat more audible breath noise than the smaller instruments and the clarinet, a simplified,
representative ordering rather than a measured one.

## What this prototype does not do

- **No real waveguide/physical model.** Every instrument is an additive bank of fixed-ratio
  partials driven by one envelope, not a time-domain reed-plus-bore simulation (no actual
  reed-closure nonlinearity, no real bore-length-dependent resonance tracking).
- **No register-break modeling.** Real clarinets (chalumeau vs. clarion vs. altissimo) and
  saxophones have genuinely different spectra across their range, especially around the
  clarinet's 12th-overblowing break; this prototype uses one fixed partial bank per kind
  regardless of register.
- **No vibrato, pitch bend, or embouchure-driven pitch/timbre coupling** (real players
  continuously adjust embouchure pressure, affecting both pitch and timbre together).
- **No per-note reed-choke/multiphonic behavior**, growl, or altissimo-register overblowing
  effects.
- **Brightness/noise-level constants are simplified, representative orderings**, not measured
  per-instrument curves -- they encode the cited literature's qualitative claims (e.g. "double
  reed denser than single reed," "clarinet even-harmonic-suppressed") at a level sufficient for
  this prototype's additive-synthesis model, not acoustic measurement.
- **No shared-reed/register-key key-click or mechanism-noise transients** (real woodwinds have
  audible key-pad/mechanism noise independent of the reed itself); not modeled here.

## References

1. Fletcher, N.H. & Rossing, T.D., *The Physics of Musical Instruments*, 2nd ed., Springer,
   1998 -- the standard textbook reference for reed-instrument acoustics (pressure-controlled
   valve theory, single vs. double reed generators, conical vs. cylindrical bore harmonic
   content). Same textbook already cited throughout this repo's piano/organ/calliope docs.
2. Fletcher, N.H., "Autonomous vibration of simple pressure-controlled valves in gas flows,"
   *J. Acoust. Soc. Am.* 93, 2172 (1993) -- the theoretical pressure-controlled-valve model
   underlying both the free-reed and blown-reed (clarinet/oboe-style) excitation categories,
   already cited in `docs/free-reed-research.md` reference [6]/[7] for the free-reed side of
   this same distinction.
3. HyperPhysics (R. Nave), "Clarinet Acoustics" and "Reed Valve Model for Pipe Excitation" --
   accessible restatement of the clarinet's cylindrical-stopped-bore odd-harmonic result and the
   reed-as-pressure-controlled-valve model, contrasted with the edge-tone/jet-drive mechanism
   already cited in `docs/calliope-acoustics-research.md` reference [11].
   http://hyperphysics.phy-astr.gsu.edu/hbase/Music/clarinet.html
4. Benade, A.H., *Fundamentals of Musical Acoustics*, 2nd rev. ed., Dover, 1990 -- the classic,
   widely-taught acoustics textbook explanation of the clarinet's stopped-cylindrical-bore
   odd-harmonic spectrum and its contrast with the saxophone's conical bore.
5. Hoekje, P. & Fritz, C., "The double reed as a nonlinear oscillator," or equivalent double-
   reed acoustics summaries restating Fletcher & Rossing's double-reed treatment -- the "two
   blades beating against each other" excitation and its denser, more harmonically rich output
   relative to a single reed.
6. Common orchestration/performance-practice references (e.g. orchestration textbooks
   describing oboe/bassoon tone as "nasal," "reedy," "buzzy" relative to the "smoother,"
   "rounder" clarinet/saxophone tone) -- the qualitative perceptual correlate of the denser
   double-reed harmonic spectrum modeled in section 2.3.
7. Wikipedia, "Clarinet acoustics" -- accessible summary of the cylindrical-bore, closed-pipe,
   odd-harmonic-dominant lower-register result, citing Benade and Fletcher & Rossing.
8. Cottingham, J.P., ICA 2013/2016 free-reed attack-transient papers, already cited in
   `docs/free-reed-research.md` references [5]/[8] -- cited here by contrast: the free reed's
   attack instability is driven by reed-chamber-resonance coupling, a genuinely different cause
   from the blown reed's lock-in against a fixed mouthpiece lay or counter-reed.
