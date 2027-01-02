# Electric piano & Clavinet research: tines, reeds, pickups, and a plucked-string mute

**Status:** four new, additive GM piano-family voices (GM programs 1, 2, 4, 5, 7),
covered by `src/tine-piano-voice.ts` (Electric Piano 1/2), `src/struck-string-piano-voice.ts`
(Bright Acoustic Piano, Electric Grand Piano), and `src/plucked-keyboard-voice.ts`
(Clavinet). Every numeric constant below is a representative, simplified
approximation of the cited literature (same philosophy as
`docs/piano-acoustics-research.md`), not a measurement of a specific real
instrument. GM programs 3 (Honky-tonk) and 6 (Harpsichord) are out of scope
for this doc/these files (covered elsewhere); GM program 0 (Acoustic Grand)
and `src/piano-acoustic-voice.ts` are untouched.

## 1. Electric Piano 1 / 2 (GM 4 / 5): struck TINE or REED, not a string

Both the Rhodes ("Electric Piano 1") and the Wurlitzer ("Electric Piano 2")
generate their tone mechanically with a thin metal **cantilever beam**
struck by a hammer -- a cylindrical steel rod (Rhodes "tine", coupled to a
larger brass "tonebar" resonator) or a flat spring-steel plate (Wurlitzer
"reed") -- sensed by a pickup, with NO soundboard and NO stretched-string
physics in the signal path at all. This is a fundamentally different
excitation type from every piano voice in this package, which is why it
gets its own physical model instead of reusing the acoustic piano's
stiff-string math.

### 1.1 Cantilever-beam overtones are inharmonic, and the ratios are public-domain physics

A beam fixed at one end and free at the other obeys the Euler-Bernoulli
beam equation, whose boundary conditions give the transcendental
characteristic equation `cos(beta*L)*cosh(beta*L) = -1`. The numerically
solved roots are `beta_1*L = 1.8751`, `beta_2*L = 4.6941`, `beta_3*L = 7.8548`,
`beta_4*L = 10.9956`, `beta_5*L = 14.1372`; since frequency scales with
`(beta_n*L)^2`, the overtone ratios relative to the fundamental are

```
1 : 6.267 : 17.548 : 34.386 : 56.84
```

-- nowhere near the near-integer series a stretched string gives. This is
standard vibration-theory content, reproduced identically across multiple
independent sources (e.g. any "clamped-free"/"fixed-free" row of a
beam-natural-frequency table; see references [1]-[3]). `CANTILEVER_OVERTONE_RATIOS`
in `src/tine-piano-voice.ts` encodes this directly.

### 1.2 The Rhodes: tine + tonebar, inductive pickup, even-harmonic "bark"

The Rhodes's tone generator is a genuine asymmetric tuning fork: a thin
tine (the part nearest the pickup) strongly coupled to a much larger brass
tonebar, both tuned to the same fundamental. Direct mechanical/acoustic
measurement shows the tonebar "is responsible for the timbre of the
initial transient. It adds the glockenspiel sound to the transient and
extends the sustain" [4], and that after the attack "the tine settles
into steady state oscillations with predominantly sinusoidal motion" [5]
-- i.e. the inharmonic cantilever overtone is a genuinely short-lived
ATTACK phenomenon, not a sustained color. The electromagnetic pickup's
OWN nonlinearity (the tine sweeping through a spatially nonuniform
magnetic field) then adds harmonic distortion that depends on the tine's
vertical alignment relative to the pickup ("voicing"): "When aligned
perfectly centered, the produced sound behind the pickup is twice the
fundamental of the tine... the more [off-center], the more harmonic
partials" [6]. `RHODES_PROFILE` models this as three partials: the
fundamental, a 2nd-harmonic partial (the centered-voicing pickup
coloration) that sustains nearly as long as the fundamental, and the
cantilever beam's own 2nd mode (ratio 6.267) as a short, velocity-scaled
"bark" that decays in well under 100ms.

### 1.3 The Wurlitzer: reed + capacitive pickup, odd-harmonic "growl"

The Wurlitzer's reed is sensed completely differently: instead of a
magnetic pickup, "a steel plate impacted by a hammer vibrates as an
electrode of a capacitor [leading] to a time-varying change in
capacitance... a high voltage is applied to a fixed plate and the reed
acts as the low potential electrode" [7][8]. The same direct-comparison
study states plainly that, for the Wurlitzer, "higher velocity results in
a richer harmonic sound than playing softly" [7] -- a velocity-to-timbre
claim as explicit as the acoustic piano's own Fletcher/Askenfelt-Jansson
citations in `docs/piano-acoustics-research.md` section 3. Independent
nonlinear-clipping analysis of the electrostatic-comb pickup geometry
shows the resulting distortion is specifically ODD-harmonic-dominant
(`H3 > H2`, `H5 > H4`), in contrast to the Rhodes's even-harmonic-dominant
bark [9]. `WURLITZER_PROFILE` models this with 3rd and 5th partials whose
gain grows disproportionately with velocity (`velocitySensitive: true`),
a shorter overall sustain than the Rhodes (the reed's energy dissipates
faster than the tine+tonebar system), and a smaller, faster-decaying
cantilever-overtone contribution than the Rhodes's dedicated bell partial.

### 1.4 Why this is additive synthesis, not FM, despite FM being the "classic" emulation

Classic digital emulations of both instruments (e.g. the DX7 "E.PIANO1"
patches) use 2-operator FM synthesis, because FM is a cheap way to
generate a fast-decaying cluster of inharmonic sidebands with very little
computation -- not because the real instrument does anything resembling
frequency modulation (Chowning, "The Synthesis of Complex Audio Spectra by
Means of Frequency Modulation," JAES 21(7), 1973 [10], is the origin of
the *technique*, applied decades later as an electric-piano *emulation*
trick). This package's `AudioContextLike`/`OscillatorNodeLike` (see
`engine.ts`) exposes only per-note, fixed-time `AudioParamLike` automation
for an oscillator's frequency -- there is no node that routes one
oscillator's audio-rate output into another oscillator's frequency input,
so true real-time FM isn't expressible against this interface at all.
Rather than work around that with a different trick, `scheduleTineVoice()`
builds the bark/growl directly as additive partials at the real,
measured-ratio cantilever overtone -- arguably closer to the literature's
own description of the mechanism than an FM sideband cluster would be.

## 2. Bright Acoustic Piano (GM 1) and Electric Grand Piano (GM 2): same strings, different operating point

Both are, physically, the same excitation type as `piano-acoustic-voice.ts`'s
acoustic grand: a felt hammer striking a stretched, stiff string. Neither
needed a new excitation model -- `src/struck-string-piano-voice.ts`
reimplements the same Fletcher stiff-string stretched-partial formula
(`f_n = n*f0*sqrt(1+B*n^2)`, Fletcher, Blackham & Stratton, "Quality of
Piano Tones," JASA 34, 749 (1962) [11], the same citation
`docs/piano-acoustics-research.md` section 4.2 uses) and the same
`fc ~= 1/contactSeconds` hammer-transient derivation (Askenfelt & Jansson
1993 [12], also already cited in that doc), just at different numeric
operating points, plus -- for the Electric Grand only -- an output-stage
EQ chain.

### 2.1 Bright Acoustic: harder felt, not a different instrument

"Bright" piano voicing is a real, common technique: a technician hardens
(or the factory ships) the hammer felt stiffer than a standard concert
grand's. Fletcher's own mechanism for velocity-driven brightness --
"denser felt... reduces the length of time the hammer spends in contact
with the string" [13] -- applies identically to felt *hardness* as a
static choice: harder felt means a shorter hammer-string contact time at
every velocity, which (via the same `fc ~= 1/contactSeconds` relationship)
pushes more energy into the upper partials across the board, not just at
high velocity. `BRIGHT_ACOUSTIC_PROFILE` encodes this as shorter baseline
`hammerContactSecondsAtPp`/`hammerContactSecondsAtFf` than the Electric
Grand profile, a higher `brightnessSensitivity` (upper partials gain more
relative loudness per unit of velocity), and a partial table weighted
further toward the 3rd/4th partials than a standard acoustic grand's
mid-register table in `piano-acoustic-voice.ts`.

### 2.2 Electric Grand: a real piano action with no soundboard, read by per-string pickups

The GM "Electric Grand Piano" program's common real-world reference is an
instrument like the Yamaha CP-70/CP-80: "pressing a key set a grand-piano
action in motion. Its hammer... struck the strings. A piezoelectric
pickup system converted their vibration into an electrical signal, with
an independent pickup element for each of the 88 notes" -- and critically,
"the compact scale and reduced body resonance gave notes a shorter decay
than on a conventional acoustic grand. Through the pickups, the attack
remained clear" [14]. The same instrument's factory controls are "Bass,
middle and treble controls [to shape] the pickup signal, [plus] a
separate three-position brilliance switch," and owners commonly report
running it bright: "I always have the treble at 10 and brilliance at max"
[15]. `ELECTRIC_GRAND_PROFILE` models this as (a) a shorter
`naturalDecaySeconds` than a real grand's bass register (no soundboard to
keep the strings ringing), and (b) a fixed `pickupEq` -- a `peaking`
presence boost around 3.2kHz and a `highpass` tightening the low end --
applied on the note's own output bus, after the partial oscillators and
before the destination, modeling the instrument's own onboard EQ/pickup
coloration rather than anything about the string physics itself.

## 3. Clavinet (GM 7): a PLUCKED string with an instant mechanical mute

The Clavinet (the Hohner D6 is the de facto reference instrument for this
GM slot) is the one instrument among these four that genuinely needs a
different *playback-envelope* model, not just a different partial table:
"the relationship between the player's touch and the mechanical action was
central to the musical character... the force with which a key was struck
directly [affected] harmonic content and response to articulation" [16]
for the attack, but on release, "a mechanical mute control... moving the
slider... brought a damping mechanism into contact with the strings,
reducing their sustain" and this mute sits "across all pickup and filter
combinations" [16] -- i.e. unlike a piano's felt damper (which lets a
string ring down over a multi-second exponential decay once it touches
down), the Clavinet's mute is a hard mechanical stop. `scheduleClavinetVoice()`
models this as `CLAVINET_RELEASE_SECONDS` (20ms) -- a short, FIXED release
tied directly to note-off, never extended and never a multi-second tail
-- the one clear acoustic contrast with every piano voice in this package.

### 3.1 Pickup-position comb filtering: a measured effect, approximated here

The Clavinet's spectral character is shaped less by string inharmonicity
(the strings are plain, short-scale steel and read as close to harmonic in
the cited spectral analysis) than by WHERE the pickup sits along the
string: "the pickup position... applies a comb pattern," and a measured D6
spectrum "reveals a comb-like pattern given by the pickup position at
approximately 544 Hz and multiple frequencies" [17] -- the real D6 in fact
has two selectable pickups at different positions, described directly as
"One pickup was located towards the hammer mechanism... the other
positioned closer to the bridge... the pickup closer to the hammer
mechanism provided a fuller sound... [the bridge pickup] produced a
brighter and more sharply defined response" [16].

**This is the one place in these four files that's an explicit
simplifying assumption rather than a direct model of the citation.** A
true comb filter is a delay-line effect (a null at every odd multiple of
`1 / (2 * travelTimeToPickup)`), and this package's `AudioContextLike`
(see `engine.ts`) has no `createDelay()` -- only gain, oscillator, buffer-
source, and biquad-filter nodes. Rather than fabricate a delay node this
package doesn't actually expose to real Web Audio callers, `CLAVINET_PARTIALS`
instead gives each partial a fixed `pickupCombGain` multiplier shaped like
a representative comb pattern (the 4th partial attenuated near an assumed
node, the 2nd and 6th partials reinforced near assumed antinodes), plus
one `peaking` biquad notch (`COMB_NOTCH_HZ`) approximating the first
strong measured null. These numbers are a representative SHAPE, not a
transcription of the actual 544Hz figure from [17] (which is itself
specific to one note/pickup-switch setting, not a fixed constant across
the keyboard).

### 3.2 Rubber hammer: shorter contact than even a bright piano felt

The Clavinet's hammer tip is rubber, smaller and harder than piano felt of
any hardness. `createPluckTransient()` in `src/plucked-keyboard-voice.ts`
reuses the same `fc ~= 1/contactSeconds` excitation-filter derivation as
the piano voices, but with shorter baseline contact times than
`BRIGHT_ACOUSTIC_PROFILE`'s (themselves already shorter than a standard
acoustic grand's) -- producing a sharper, more percussive "pluck" click,
consistent with the instrument's reputation as the funkiest/most
percussive keyboard in this family.

## 4. What these four files simplify (explicitly scoped out)

- **Electric Piano 1/2**: no true audio-rate FM or physical tine/tonebar
  simulation (see section 1.4) -- the inharmonic attack is additive
  partials at the real measured cantilever ratio, not a full coupled
  generator-resonator model (a genuinely novel research area -- see [18]
  for the state of the art in that direction).
- **Electric Grand**: a single generic register profile rather than a full
  88-key table; the real CP-70/80 has a genuinely different (longer)
  string scale than a standard GM program's assumed register, simplified
  here to one profile with a continuous (not 3-bucket) inharmonicity
  interpolation (`inharmonicityAt()`).
- **Bright Acoustic**: no distinct hammer model beyond shorter contact
  times/higher brightness sensitivity on the SAME stiff-string formula --
  a real "bright" piano is still a full 88-key instrument with its own
  bass/mid/treble construction differences (section 4 of
  `docs/piano-acoustics-research.md`), which this single-profile file
  doesn't reproduce.
- **Clavinet**: the comb-filter approximation in section 3.1 is a fixed
  representative shape, not per-note/per-pickup-setting math; there's also
  no modeling of the D6's actual dual-pickup A/B/C/D phase-combination
  switches, only a single fixed comb/notch profile.
- **All four**: no sustain/soft/sostenuto pedal handling. The Electric
  Grand and Bright Acoustic's real reference instruments do have a
  mechanical damper pedal, but wiring CC64 through these files would
  duplicate `piano-acoustic-voice.ts`'s existing pedal logic rather than
  model anything specific to these four programs.

## References

1. DeepConverters, "Cantilever Beam Natural Frequency & Harmonic Modes
   Calculator" (cantilever characteristic equation and eigenvalues).
   https://deepconverters.com/page/cantilever-vibration-natural-frequency-modal-calculator
2. Arncademy, "Vibration Modes of Beams" (fixed-free beam frequency
   equation and eigenvalue table).
   https://arncademy.uk/Lectures/Dynamics/BeamModes/BeamModes.html
3. Spectronics, "Beam Natural Frequencies" (eigenvalue/ratio table,
   clamped-free row).
   https://spectronics.net/beam-modes
4. Stulov et al., "Nonlinearities and self-organization in the sound
   production of the Rhodes piano," J. Acoust. Soc. Am. 136(4) Suppl.,
   2164 (2014).
   https://pubs.aip.org/asa/jasa/article/136/4_Supplement/2164/610237
5. NIME 2012, "Electromagnetically Sustained Rhodes Piano" (tine/tonebar
   mechanism, settling into sinusoidal motion after attack).
   https://nime.org/proceedings/2012/nime2012_284.pdf
6. "Tone production of the Wurlitzer and Rhodes E-Pianos," DAGA 2017 /
   reproduced as a Springer book chapter, 2017 (pickup voicing, centered
   tine giving 2x-fundamental output).
   https://pub.dega-akustik.de/DAGA_2017/data/articles/000210.pdf
   https://link.springer.com/chapter/10.1007/978-3-319-47292-8_3
7. Same DAGA 2017 source as [6] (Wurlitzer capacitive-pickup mechanism;
   "higher velocity results in a richer harmonic sound").
8. DAFX 2017, "Real-time Physical Model of a Wurlitzer and Rhodes
   Electronic Piano" (capacitive pickup circuit detail).
   https://dafx.de/paper-archive/2017/papers/DAFx17_paper_79.pdf
9. `areichow/bark-ep`, `WURLITZER_PHYSICS.md` (odd- vs. even-harmonic
   "bark"/"growl" distinction from electrostatic-comb clipping analysis).
   https://github.com/areichow/bark-ep/blob/main/docs/model/WURLITZER_PHYSICS.md
10. Chowning, J., "The Synthesis of Complex Audio Spectra by Means of
    Frequency Modulation," J. Audio Eng. Soc. 21(7), 1973 (origin of the
    FM-synthesis technique later used, historically, to emulate electric
    pianos -- cited here to explain why this file deliberately does NOT
    use FM, see section 1.4).
11. Fletcher, H., Blackham, E.D. & Stratton, R., "Quality of Piano
    Tones," J. Acoust. Soc. Am. 34, 749 (1962) -- same stiff-string
    formula `docs/piano-acoustics-research.md` section 4.2 cites.
12. Askenfelt, A. & Jansson, E.V., "From touch to string vibrations. III:
    String motion and spectra," J. Acoust. Soc. Am. 93, 2181-2196 (1993)
    -- same hammer-contact-time/cutoff derivation
    `docs/piano-acoustics-research.md` section 3.1 cites.
13. Fletcher, N.H., "The nonlinear physics of musical instruments," Rep.
    Prog. Phys. 62 (1999) 723-764, sec. 11 -- same source
    `docs/piano-acoustics-research.md` reference [5] cites.
14. Vintage Digital Australia, "Yamaha CP-80 Electric Grand Piano."
    https://vintagedigital.com.au/yamaha-cp-80-electric-grand-piano
15. Gearspace forum thread, "Help please any Yamaha CP70/80 owners"
    (owner-reported EQ settings/brightness).
    https://gearspace.com/board/electronic-music-instruments-and-electronic-music-production/1419836-help-please-any-yamaha-cp70-80-owners.html
16. Vintage Digital Australia, "Hohner Clavinet D6 Electromechanical
    Keyboard" (mechanical mute, dual pickup positions).
    https://vintagedigital.com.au/hohner-clavinet-d6
17. Gabrielli et al., "A digital waveguide-based approach for Clavinet
    modeling and synthesis," EURASIP J. Audio Speech Music Process.
    2013:103 (measured comb pattern from pickup position).
    https://link.springer.com/article/10.1186/1687-6180-2013-103
18. The Journal of the Acoustical Society of America 148, 3052-3064
    (2020), "The Rhodes electric piano: Analysis and simulation of the
    inharmonic overtones" (state-of-the-art physical modeling of the
    Rhodes attack transient, beyond the scope of this file's simplified
    additive approximation).
    https://pubs.aip.org/asa/jasa/article-abstract/148/5/3052/631688
