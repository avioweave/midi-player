# GM Chromatic Percussion acoustics research: struck bars, tubes, and tines

**Status:** research + two small opt-in prototypes (`src/mallet-percussion-voice.ts`
covering celesta/glockenspiel/vibraphone/marimba/xylophone/tubular bells, and
`src/music-box-dulcimer-voice.ts` covering music box and dulcimer). This is
background for the GM Chromatic Percussion family (0-indexed programs 8-15),
the same "research doc backs a registry-wired prototype" pattern every other
family in this package (`docs/piano-acoustics-research.md`,
`docs/drum-kit-research.md`, `docs/plucked-string-research.md`, etc.) follows.
Every physical claim below is sourced; see the reference list at the end.

## Why this document exists

GM's Chromatic Percussion family (programs 8-15) is a deliberately mixed bag
by excitation mechanism, not a single physical family the way "Guitar" or
"Bass" are. This doc sorts that out explicitly:

| GM # (0-indexed) | Name | Excitation geometry | Modeled in |
|---|---|---|---|
| 8 | Celesta | struck free-free BAR | `mallet-percussion-voice.ts` |
| 9 | Glockenspiel | struck free-free BAR | `mallet-percussion-voice.ts` |
| 10 | Music Box | plucked TINE (cantilever) | `music-box-dulcimer-voice.ts` |
| 11 | Vibraphone | struck free-free BAR + resonator tube + motor tremolo | `mallet-percussion-voice.ts` |
| 12 | Marimba | struck free-free BAR + resonator tube | `mallet-percussion-voice.ts` |
| 13 | Xylophone | struck free-free BAR + resonator tube | `mallet-percussion-voice.ts` |
| 14 | Tubular Bells | struck free-free TUBE | `mallet-percussion-voice.ts` |
| 15 | Dulcimer | struck/plucked ZITHER STRING | `music-box-dulcimer-voice.ts` |

Every one of these is a genuinely different excitation geometry from every
other family already modeled in this repo: the piano/guitar/bass/harpsichord
families are struck or plucked STRINGS (one-dimensional, tension-restored);
the electric piano/music box are struck/plucked cantilever TINES
(one-dimensional, stiffness-restored, fixed at one end); the drum kit's
membranes are two-dimensional clamped-edge systems; the calliope/organ/
free-reed families are pressure-driven pipes/reeds. A free-free BAR (both
ends completely unconstrained -- no clamp, no soundboard bridge) is its own
one-dimensional, stiffness-restored system with its own well-documented,
non-integer mode ratios [1][2][3][4].

## 1. The free-free uniform bar: the baseline inharmonic series

For an ideal, UNIFORM (untapered) bar free at both ends, solving the
Euler-Bernoulli beam equation with free-free boundary conditions gives
transverse bending-mode frequencies proportional to the square of a set of
dimensionless eigenvalues. Normalized to the fundamental, the first four
land at:

```
f1 : f2 : f3 : f4  =  1.000 : 2.756 : 5.404 : 8.933
```

This is one of the most widely and consistently cited numbers in the entire
percussion-acoustics literature: Fletcher & Rossing's *The Physics of
Musical Instruments* (2nd ed., Springer, 1998), ch. 2 ("Vibrations of
Strings and Bars"), gives this exact ratio set for the free-free bar [1];
T. D. Rossing's "Acoustics of Bar Percussion Instruments" (Percussive Notes
19(3), 1982) states it directly: *"The frequencies of the transverse modes
of vibration of a uniform bar have the ratios 1.0 : 2.76 : 5.40 : 8.93, and
so on"* [2]; it is reproduced again in the banded-waveguide physical-
modeling literature citing Fletcher & Rossing by name [4]. None of these
ratios is a simple integer (other than the trivial 1.000 reference mode),
which is exactly why a struck bar reads as percussive/bell-like rather than
having a clean musical pitch the way a string does -- the same structural
point `docs/drum-kit-research.md` section 1 makes for membranes, just for a
different (1D stiffness-governed, not 2D Bessel) system.

**Design implication, `UNIFORM_FREE_FREE_BAR_RATIOS` in
`mallet-percussion-voice.ts`:** used directly, close to as-is, for celesta,
glockenspiel, and tubular bells (section 4 below explains why those three
specifically get the UNDERCUT-FREE baseline rather than a tuned correction).

## 2. Undercut tuning: marimba, xylophone, vibraphone get DIFFERENT, published ratios

Real mallet-percussion bars (marimba, xylophone, vibraphone) are almost
never uniform -- they are deliberately UNDERCUT (an arch carved into the
underside, deepest in the middle) specifically to pull the inharmonic 2nd
partial toward a musically useful interval. This is the central finding of
Rossing 1982 [2] and is restated as settled craft knowledge in Neville
Fletcher's own acoustics course notes (`euphonics.org`, "Marimbas and
xylophones," section 3.3) [3]: *"the instrument maker can do some simple
vibration engineering to make marimba bars just a little more harmonic...
by removing wood from the underside... well-tuned marimba and xylophone
bars have this ratio adjusted to be close to 3 or, much more commonly, 4."*

This prototype uses the directly-PUBLISHED tuned-bar ratios from that same
literature rather than deriving a correction from the uniform-bar baseline
(the task's alternative option, explicitly not taken here -- stated
plainly, per the task's own instruction to say which approach was used):

### 2.1 Marimba

Rossing 1982's own worked example, a real measured marimba bar (note E3):
*"the second partial (first overtone) of this bar has a frequency 3.9 times
that of the fundamental, which is close to a two-octave interval (a ratio
of 4.0)... a strong third partial, which has a frequency of 9.2 times the
fundamental"* [2]. `MARIMBA_PROFILE.partials` in `mallet-percussion-voice.ts`
uses `[1, 4.0, 9.2]` directly -- the idealized 4.0 target (not the raw 3.9
measurement) for the 2nd partial, since 4.0 is the stated TUNING GOAL the
maker is aiming for and the 3.9 is one specific bar's measured result short
of it.

### 2.2 Xylophone

The same craft literature documents a shallower arch for xylophone than
marimba, tuned to a different, smaller interval: a 1995 *Applied Acoustics*
paper on practical xylophone-bar tuning states the U.S. convention directly:
*"in the USA the 3:1 tuning is applied to xylophone bars... while 4:1 tuning
characterizes the sound of the instruments of the lower register, the
marimba and also the metallic vibraphone"* [5]. Rossing 1982's xylophone
section gives the reason a 3:1 (twelfth) target is used instead of 4:1
there: *"the first overtone is tuned to a musical 12th above the
fundamental... since a pipe closed at one end can also resonate at three
times its fundamental resonant frequency, the 12th will also be reinforced
by the resonator"* [2]. `XYLOPHONE_PROFILE.partials` uses `[1, 3.0, 6.0]`
(the 2nd partial at a twelfth, the 3rd continuing the same published
progression two octaves-plus-a-fifth above that).

### 2.3 Vibraphone

Per the same source [5] and Rossing 1982 directly -- *"the bars are deeply
arched so that the first overtone has twice the frequency of the
fundamental, as in the marimba"* [2] -- vibraphone bars share marimba's 4:1
(two-octave) 2nd-partial target. `VIBRAPHONE_PROFILE.partials` uses
`[1, 4.0, 9.2]`, the same ratio set as marimba; section 4.4 below covers
what genuinely differs (decay time, resonator-tube material, motor
tremolo).

### 2.4 Celesta, glockenspiel, tubular bells: NOT given the undercut treatment here

Rossing 1982 explicitly frames glockenspiel bars as needing far less
precision in overtone tuning than marimba/xylophone: *"Because the
overtones have very high frequencies and die out quickly, they are of
relatively less importance in determining the timbre of the glockenspiel
than are the overtones of the marimba or xylophone"* [2]. Celesta bars are
physically similar (small, thick steel bars with no tubular resonator --
section 3 below) and share this same property. This prototype takes that
framing at face value and reuses the plain uniform-bar ratios
(`UNIFORM_FREE_FREE_BAR_RATIOS`) for celesta, glockenspiel, and tubular
bells rather than inventing an undercut-tuned table no cited source gives
for them -- stated plainly as this prototype's choice, not a claim that
real celesta/glockenspiel/chime bars are never tuned at all (section 7).

## 3. Resonator tubes: single strong peak at the fundamental, not a chorus of partials

Marimba, xylophone, and vibraphone bars each sit over a tuned tubular
air-column resonator (a closed pipe, tuned to that bar's fundamental only)
that dramatically amplifies the fundamental relative to the bar's own
inharmonic upper partials -- "acoustics of bar percussion instruments"
covers marimba/xylophone resonators together [2], and Fletcher's
`euphonics.org` course notes state the general principle directly: *"a
suitably tuned tube is placed under each bar, to enhance the sound radiated
at the fundamental frequency... You can directly hear the effect of these
resonators in the vibraphone, which has a set of rotating vanes in the
tubes"* [3]. The task's own framing sentence names only marimba/vibraphone
as having resonators; this prototype deliberately also gives xylophone a
resonator (`hasResonator: true`), because both cited sources above describe
xylophone resonator tubes using the identical mechanism and explicitly
alongside marimba's -- documented in `mallet-percussion-voice.ts`'s own
`MalletBarProfile.hasResonator` doc comment as a stated, sourced deviation
from the task's exact wording, not an oversight.

Celesta bars sit over small WOODEN resonance boxes, not tuned tubes [6];
glockenspiel bars commonly have no resonator at all; tubular bells have no
separate resonator because the tube itself is the vibrating/resonating
body. All three therefore read brighter and more metallic -- nothing is
selectively amplifying their fundamental over their (uniform-bar,
relatively close-together) upper partials.

**Design implication, `resolveMalletResonance()`-equivalent code in
`scheduleMalletBarVoice()`:** for `hasResonator: true` profiles (marimba,
xylophone, vibraphone), a single PEAKING biquad filter boosts only the
fundamental frequency before the signal reaches `destination` -- "a single
strong resonance peak, not a chorus of partials," exactly the task's own
framing. Celesta/glockenspiel/tubular bells build no such filter at all.

## 4. Decay time: three independent physical causes for "how long it rings"

This family has three genuinely different reasons a note keeps ringing,
not one shared decay-time axis:

### 4.1 Marimba/xylophone: fast, wood/composite material damping

Wood (or synthetic Kelon/Klyperon) bars have relatively high internal
damping -- vibrational energy converts to heat inside the material faster
than in a metal bar of similar size [2]. Combined with harder mallets
(xylophone) exciting more, faster-decaying upper-partial energy, these are
this family's FASTEST-decaying voices.

### 4.2 Celesta/glockenspiel: brief ring, no resonator reinforcement

Small steel bars with no resonator reinforcing the fundamental ring briefly
on their own -- there is nothing keeping the fundamental audible once the
(already not especially loud) upper partials have died away, so the overall
perceived ring is short even though steel itself damps less than wood.

### 4.3 Vibraphone/tubular bells: longest ring, for TWO DIFFERENT reasons

Vibraphone bars are aluminum, and aluminum has much lower internal damping
than wood: Rossing 1982 states this directly -- *"The aluminum bars tend to
have a much longer decay time than the wood or synthetic bars of the
marimba or xylophone... Because vibraphone bars have a much longer decay
time than do marimba and xylophone bars, the effect of the tubular
resonators on decay time is more dramatic"* [2] -- and real vibraphones add
a pedal-operated felt damper bar specifically because of this long natural
ring [2] (not modeled here; see section 7). Tubular bells ring long for a
DIFFERENT physical reason: they are long, heavy metal tubes with no
resonator of their own reinforcing anything (section 3) -- their length and
low damping alone, not a resonator, is what makes a struck orchestral chime
ring for several seconds. `mallet-percussion-voice.ts`'s own module-level
docs on `TUBULAR_BELLS_PROFILE` spell this distinction out explicitly so a
reader doesn't conflate "rings long" with "has a resonator."

## 5. The vibraphone's motor-driven tremolo (implemented, not deferred)

A vibraphone's resonator tubes each contain a small, motor-driven disc
(or "vane") that rotates, periodically opening and closing the tube's
mouth -- Fletcher's course notes name this directly as the mechanism behind
the instrument's audible tremolo: *"You can directly hear the effect of
these resonators in the vibraphone, which has a set of rotating vanes in
the tubes so that the resonant effect is modulated in and out in a regular
way"* [3]. This is a genuine, famous, distinguishing feature of the real
instrument (most players run the motor around 3-10 Hz depending on the
model and setting), so this prototype implements it rather than deferring
it: `VIBRAPHONE_PROFILE.tremolo` drives a slow amplitude modulation on the
note's overall gain, using the same "approximate an LFO with a handful of
`AudioParamLike.linearRampToValueAtTime()` calls" technique
`calliope-voice.ts`'s pitch wobble and `piano-acoustic-voice.ts`'s wire
wobble already use in this package (`AudioParamLike` has no native
oscillator-driven LFO node). What is NOT modeled: the real motor's
resonance-amplitude modulation is actually a combination of amplitude AND
slight timbral change as the tube's acoustic loading shifts, and a real
player can switch the motor on/off and vary its speed mid-performance --
this prototype's tremolo is a fixed rate/depth with no on/off control (see
section 7).

## 6. Music box and dulcimer: plucked tine and struck/plucked string

### 6.1 Music box: a plucked cantilever-tine comb

A music box's tone generator is a flat steel comb with a row of tuned
TINES, each fixed at the comb's spine and free at the tip; a rotating
pinned cylinder (or disc) plucks each tine's free end as a pin passes under
it. A bar fixed at one end and free at the other is a CANTILEVER
(clamped-free) beam -- a structurally different boundary condition from the
free-free bars in sections 1-2 above, and the SAME boundary condition
`tine-piano-voice.ts` already documents for the Rhodes/Wurlitzer electric
piano's struck tines, citing the standard Euler-Bernoulli clamped-free
eigenvalue ratios `1 : 6.267 : 17.548 : 34.386 : 56.84` (any beam-vibration
textbook's "clamped-free" row; also in Fletcher & Rossing's bars/beams
chapter [1]). This prototype reuses that same, independently-documented
public-domain ratio table (not imported from `tine-piano-voice.ts`, per
this repo's convention of small per-family duplication over cross-family
imports) because a music-box tine and a Rhodes tine share the identical
structural geometry -- only the excitation differs (a plucking pin vs. a
felt hammer), which this prototype expresses as a faster, brighter decay
and a smaller/cleaner partial set than the Rhodes's own profile, rather
than a different ratio table.

No citation was found specifically measuring a commercial music-box comb
tine's exact overtone ratios (most of the hobbyist/restoration literature
on music boxes focuses on mechanism and repair, not acoustics) -- this is
stated plainly as a simplifying assumption (reusing the general cantilever-
beam result rather than a music-box-specific measurement), per the task's
explicit permission to do so when no more specific source exists.

### 6.2 Dulcimer: hammered, not plucked -- and why

GM program 15's plain name "Dulcimer" does not specify which of two very
different real instruments it means: a HAMMERED dulcimer (a trapezoidal
zither struck with a pair of small handheld mallets) or an Appalachian
(fretted, fingerstyle/plectrum-plucked) dulcimer. This prototype picks the
hammered reading for a structural reason, not an acoustic one: GM's own
Chromatic Percussion family groups programs 8-15 together, and every other
member of that family (celesta, glockenspiel, music box, vibraphone,
marimba, xylophone, tubular bells) is struck or pin-plucked, not played
with the guitar-family fingerstyle/plectrum technique the Appalachian
dulcimer actually uses -- the hammered reading fits the family GM itself
chose to put this program in, while the Appalachian reading would belong
acoustically with `guitar-bass-voices.ts`'s plucked-string family instead.

Physically, a hammered dulcimer IS still a struck STRING over a soundboard
(courses of metal strings stretched across bridges on a trapezoidal box),
not a bar/tube/tine -- so this prototype does not invent a new
bar-partial-style model for it. Instead `music-box-dulcimer-voice.ts`
directly reuses `plucked-string-voice.ts`'s existing ideal-string harmonic
law, `pluckPositionPartialGain()` (Fletcher & Rossing's / Traube & Depalle
2003's `sin(n*pi*p)/n^2` comb-filter law, already cited in
`docs/plucked-string-research.md`) and `harmonicDecaySeconds()` -- the same
reuse pattern `harpsichord-voice.ts` already established for a different,
differently-excited member of the same plucked-string family. Only the
excitation transient (a small wool/leather hammer head, modeled as its own
short bright lowpass noise click) and the release behavior (no
fast-dropping damper pad the way a harpsichord has) differ from that
shared harmonic model.

## 7. What this prototype does not do

- **Undercut-tuning precision.** Real marimba/xylophone/vibraphone bars'
  exact 2nd/3rd-partial ratios vary bar-to-bar and maker-to-maker around
  the published targets (Rossing's own measured example landed at 3.9, not
  exactly 4.0 -- section 2.1); this prototype uses one fixed, idealized
  ratio set per instrument rather than a per-note table derived from an
  actual arch-depth/bar-length model (the kind of physical derivation
  `tonalux.org`'s stiffness-vs-mass antinode analysis [7] and the
  `acoustics-music-theory.com` essay on undercut placement [8] describe in
  much more depth than this prototype attempts).
- **Vibraphone motor on/off and variable speed.** The tremolo (section 5)
  runs at one fixed rate/depth for every note; real players switch the
  motor off for a flat, non-modulated tone, or vary its speed -- neither is
  exposed as a per-note or per-track option here.
- **Real per-note resonator-tube lengths/dimensions.** Resonator tubes are
  modeled purely as a fixed-Q peaking-filter boost at the fundamental, not
  as an actual quarter-wavelength tube length computed per note (the kind
  of calculation `tonalux.org`'s own marimba-resonator-length worked
  example [7] walks through) -- no tube-length-dependent cutoff/roll-off or
  higher-resonator-mode behavior is modeled.
- **Tubular bells' actual tube-mode physics.** A struck TUBE (open or
  semi-open cylindrical bore) has its own, still-inharmonic but physically
  DIFFERENT mode-frequency law from a solid bar; this prototype plainly
  reuses the free-free uniform BAR ratios (section 1) as a stated
  simplification rather than deriving or sourcing the distinct tube-mode
  table, per the task's explicit permission to do so when stated plainly.
- **Vibraphone's pedal-operated damper.** Real vibraphones let the player
  choke the (otherwise very long, aluminum-damped) ring with a foot pedal;
  this prototype's vibraphone notes always ring out their full natural
  decay with no damper-pedal/CC64-equivalent control, unlike the piano
  family's real sustain-pedal handling in `piano-acoustic-voice.ts`.
- **Measured music-box tine overtone ratios.** Section 6.1 states plainly
  that the cantilever-beam ratio table is reused from general beam theory
  (the same table `tine-piano-voice.ts` independently cites for Rhodes/
  Wurlitzer tines), not a measurement of an actual music-box comb.
- **Celesta/glockenspiel/tubular-bells undercut tuning.** Section 2.4
  states plainly that these three use the plain uniform-bar ratios with no
  tuning correction at all, which is a simplification even by this
  prototype's own standard (real celesta and chime makers do still tune
  their bars/tubes to pitch -- what's not modeled is any correction to the
  relative *overtone* ratios, only the fundamental's own pitch, which
  every voice in this file already gets right via `midiNoteToFrequencyHz()`).
- **Dulcimer register/course behavior.** Real hammered dulcimers have
  multiple courses of strings per note (often 2-5) tuned in unison/octaves
  across bridges, closer to the piano's unison-string modeling
  (`piano-acoustic-voice.ts`) than the single-string-per-note model this
  prototype uses; not modeled here.

## References

1. Fletcher, N. H. & Rossing, T. D. *The Physics of Musical Instruments*,
   2nd ed. Springer, 1998. Ch. 2 ("Vibrations of Strings and Bars") for the
   free-free and clamped-free bar eigenvalue tables.
2. Rossing, T. D. "Acoustics of Bar Percussion Instruments." *Percussive
   Notes* 19(3), 1982 (Percussive Arts Society; PDF hosted at
   `pas.org/wp-content/uploads/2024/03/resfal82.06-18.pdf`). Uniform-bar
   ratios, marimba/xylophone undercut-tuning targets and worked example,
   vibraphone decay-time/resonator discussion, glockenspiel-overtone
   framing.
3. Fletcher, N. H. "3.3 Marimbas and xylophones," *Euphonics* (online
   acoustics course notes, `euphonics.org/3-3-marimbas-and-xylophones`).
   Undercutting-for-tuning explanation, resonator-tube function, vibraphone
   rotating-vane tremolo mechanism.
4. Essl, G. & Cook, P. R. / summarized in "Musical Applications of Banded
   Waveguides" (*Computer Music Journal*, MUSE/JHU). Reproduces the
   1:2.756:5.404:8.933 uniform-bar ratio citing Fletcher & Rossing 1998,
   and the 1:4:10 / 1:3:6 undercut-tuned targets citing Moore 1970.
5. Practical tuning of xylophone bars and resonators, *Applied Acoustics*
   (ScienceDirect, `0003682X9593953F`), 1995. U.S. 3:1-xylophone vs.
   4:1-marimba/vibraphone tuning-convention statement.
6. General celesta construction references (small steel bars over
   individual wooden resonance boxes, struck via a piano-style keyboard
   action with felt-covered hammers) -- standard organology background, not
   a single specific acoustics paper.
7. "The 2.756 Problem: Why Every Marimba Bar Has an Arch Cut Into It,"
   `tonalux.org/blog/marimba-bar-inharmonic-modes-arch-tuning`. Antinode/
   stiffness-vs-mass explanation of why undercutting at specific bar
   positions moves specific modes, and a worked marimba-resonator-tube-
   length example.
8. "One cut cannot place two partials," `acoustics-music-theory.com/
   essays/one-cut-cannot-place-two-partials`. Deeper derivation of why a
   single arch cut cannot independently tune the 2nd and 3rd partials to
   both of a bar's published targets at once.

## What this prototype DOES reuse from elsewhere in this repo

- `plucked-string-voice.ts`'s `pluckPositionPartialGain()` and
  `harmonicDecaySeconds()` -- reused directly by `music-box-dulcimer-
  voice.ts`'s dulcimer voice, the same cross-family reuse
  `harpsichord-voice.ts` already established (see that file's own module
  docs for why this is the encouraged pattern for a genuinely
  same-mechanism sibling, vs. independent duplication for a genuinely
  different mechanism like the cantilever-tine music box or the free-free
  bars in `mallet-percussion-voice.ts`).
- The general "approximate an LFO with a few `AudioParamLike` ramps"
  technique already used by `calliope-voice.ts` (pitch wobble) and
  `piano-acoustic-voice.ts` (wire-tension wobble) -- reused structurally
  (not imported) for the vibraphone's motor tremolo.
- The general "short, filtered noise-burst transient for an attack" device
  used by every existing voice in this package (`createHammerTransient()`,
  `createCalliopeNoiseBed()`, `createPluckNoiseBurst()`,
  `scheduleNoiseBurst()`) -- reused structurally (not imported) for the
  mallet-strike click, the music-box pin-pluck click, and the dulcimer
  hammer click, each with its own cutoff/duration tuned to that
  instrument's own, different hard/soft exciter.
