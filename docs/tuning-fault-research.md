# Tuning-fault research: historical pitch standards and mechanical mistuning

**Status:** research + a player-level, opt-in feature (`src/tuning-profile.ts`,
wired into `src/piano-acoustic-voice.ts`). This is an ADDITIONAL layer on top
of the existing register-dependent Fletcher stiff-string inharmonicity model
(`docs/piano-acoustics-research.md`) -- not a replacement for it, and not
something stored in any `.mid` file. Every claim below is sourced; see the
reference list.

## Why this document exists

The feature request was specific: the player, not the MIDI file, should be
able to say "play this piano slightly out of tune" or "play this piano badly
maintained" -- the same `.mid` file through a pristine grand or a neglected
saloon upright, purely by what `TuningProfile` the caller sets per track
before/while scheduling. That splits into two research questions: (1) what
reference pitches have real pianos historically used, and (2) what do the
specific named mechanical faults (loose wire, missing string, worn hammer
felt, etc.) actually sound like, acoustically, so they can be modeled
honestly rather than invented.

## 1. Historical/geographic reference-pitch standards

Concert pitch (the frequency assigned to A above middle C) has never been a
single universal constant -- it drifted upward across the 18th-19th
centuries, varied by city/hall/instrument-builder, and was only
internationally standardized in the 20th century.

- **Baroque pitch, ~415 Hz.** The mid-17th-century Parisian woodwind pitch
  (*Kammerton*, "chamber pitch") sat about a semitone below A440; it is the
  common default reference for period-instrument Baroque performance today
  [1]. 415 Hz is a round, conventional value (exactly a semitone below 440
  in 12-TET), not a single archaeological measurement -- actual period
  pitches varied by city and decade.
- **Classical-era pitch, ~422-435 Hz (we use ~430 Hz as a representative
  round value).** Around 1800 the most common tuning was about A=422 Hz;
  surviving tuning forks from the Dresden opera house measure A=423.2 Hz
  (1815) and A=435 Hz (1826), documenting the steady upward creep through
  the era commonly associated with Mozart/early Beethoven [2].
- **Diapason normal, 435 Hz (1859, France).** Rising pitch was straining
  singers' voices; French vocalists' protests led the French government to
  pass a law on 16 February 1859 fixing A at 435 Hz -- the first
  nationwide, legally standardized pitch, adopted internationally by
  several countries at the 1885 Vienna conference [2][3][4].
- **Old Philharmonic pitch, ~452 Hz (19th-c. Britain).** British
  orchestral/concert-hall pitch crept sharp through the 19th century,
  reaching roughly A=452 Hz in some London halls -- a markedly sharp
  standard compared to the continental diapason normal -- before being
  replaced in 1896 [3].
- **New Philharmonic pitch, 439 Hz (1896, Britain).** Britain's 1896
  correction, lower than the old Philharmonic pitch, itself superseded by
  A440 in 1939 [3].
- **A440, the modern ISO standard (default in this feature).** Recommended
  at an international conference in London in 1939, adopted as a technical
  standard by ISO in 1955, and reaffirmed as ISO 16 in 1975 -- the standard
  most instruments use today [3][5].

`TuningProfile.referencePitch` exposes all six as named presets
(`ReferencePitchPresetName`) plus a raw `{ hz: number }` override for an
arbitrary tuning-fork measurement or experiment. See `REFERENCE_PITCH_PRESETS`
in `src/tuning-profile.ts`.

## 2. Mechanical fault types: real acoustic signatures

### 2.1 Loose/tight tuning wire (overall bias + creep/wobble)

A tuning pin under less tension than intended (loose) lets the string sag
flat; a pin wound past its intended tension (tight) holds it sharp. These
are both simply a frequency bias relative to the intended pitch -- but a
genuinely *loose* pin does not just sit at a new, stable, flat pitch: it can
continue to slip/creep under the repeated impulse of hammer strikes and the
string's own tension, so the pitch audibly wanders within a sustained note
rather than holding rock-steady. A properly *over-tight* wire has no
equivalent mechanism (it's mechanically stable, just sharp), so this
package's wobble option only applies to flat/loose bias. Modeled as
`LooseTightWireFault { biasCents, wobbleDepthCents?, wobbleRateHz? }`.

### 2.2 Missing string vs. lost-grip unison string -- two different faults

Most piano notes are driven by 2 or 3 strings in unison, not one [6]. The
user explicitly separated two different failure modes here, and the
acoustic literature backs that separation:

- **Missing wire/string**: a string is broken, removed, or deadened
  entirely. The hammer still strikes the remaining string(s); the note
  still sounds at the SAME pitch, but with less total string energy driving
  the bridge -- a genuinely thinner, weaker, quieter tone, not a pitch
  effect. Modeled by simply omitting an oscillator for that string
  (`UnisonStringFault.missingStringCount`).
- **Lost grip on a tuning pin (one string slightly mistuned, still
  present)**: the string still sounds, but at a frequency a few cents away
  from its sibling string(s) in the same unison group. Two (or three)
  very-close-but-not-identical frequencies striking the same bridge produce
  *beating*: a periodic amplitude wobble at the difference frequency between
  the strings, perceived as a slow shimmer/chorus rather than a clean single
  pitch [6][7][8]. This is mechanically and acoustically distinct from
  "missing string" -- it changes pitch-stability/timbre via interference,
  not via removing energy. Modeled by `UnisonStringFault.lostGripExtraCents`,
  applied to exactly one remaining string in the unison group (the one
  furthest from center, pushed further away rather than toward the others,
  so it beats against its siblings instead of the whole unison just
  shifting together).

  Piano-tuner practice corroborates both the mechanism and the
  practical tolerances: an ~8-cent spread across a unison is described as
  an acceptable "bright" sound, up to ~20 cents starts to sound "jangling",
  and a too-close unison can paradoxically sound dead/swallowed because the
  strings transfer energy to the soundboard and decay faster when in close
  agreement [7][8]. A rigorous two-string coupled-oscillator analysis
  confirms the underlying physics: below a small detuning threshold
  (documented there at ~4.5 cents for a pair), the pair's symmetric/
  antisymmetric vibrational modes are still strongly coupled through the
  shared bridge and the long "aftersound" collapses; past that threshold the
  modes decouple and each string effectively beats independently against the
  other [6]. A companion modeling paper on real piano unisons reaches the
  same qualitative conclusion from a different direction: small mistuning
  between unison strings produces a pronounced two-stage ("double") decay,
  and as the mistuning grows the double decay smooths into straightforward
  beating [9].

### 2.3 Hammer missing its felt pad (timbre, not pitch)

A piano hammer's felt is a deliberately compliant cushion; its compliance
and the resulting finite string-contact time determine how much
high-frequency energy the strike excites -- a harder/shorter contact (a
harder hammer, or a harder keystroke) produces a brighter, louder spectrum,
not just a louder one [10] (already cited and used for velocity/brightness
in `docs/piano-acoustics-research.md`). A hammer that has lost its felt
(worn through to bare wood, or so compacted/grooved that it behaves like a
much harder material) pushes this same mechanism to an extreme: a much
shorter, harder contact, producing a harsher/brighter spectral tilt and,
because bare wood striking a taut wire is a much more percussive contact
than felt, an audible knock/clack/thud transient distinct from the normal
felt-covered "chiff". This is explicitly a TIMBRE fault with no pitch
component, and this package models it that way: `HammerFeltFault.missingFelt`
brightens the existing hammer-strike noise transient's highpass cutoff and
gain (same mechanism `scheduleHammerTransient()` already uses for
velocity-driven brightness -- see `piano-acoustic-voice.ts`) and layers in an
additional short lowpass-filtered "thud" burst the normal hammer doesn't
produce, rather than touching any oscillator frequency.

### 2.4 Uneven register drift / flat bass / sharp treble (a curve, not a flat offset)

A poorly maintained piano rarely drifts by the same number of cents
everywhere -- different strings, different tension, different exposure to
humidity/temperature, and different servicing history all mean the drift is
register-dependent. This package models "uneven drift across registers",
"a slightly flat bass specifically", and "a slightly sharp treble
specifically" as the SAME mechanism: a piecewise-linear cents-vs-MIDI-note
curve (`RegisterDriftPoint[]`, evaluated by `evaluateRegisterDriftCents()`).
A flat-bass-only curve and a sharp-treble-only curve are just two different
instances of that one general curve type -- no separate code path needed.

### 2.5 Stretched octaves beyond/short of normal (exaggerating existing inharmonicity)

The existing model already produces the real "stretched octave" /
Railsback-curve effect as a direct, physically-grounded consequence of
Fletcher's stiff-string partial formula
(`f_n = n * f0 * sqrt(1 + B * n^2)`, `docs/piano-acoustics-research.md`
section 4.2): because B > 0, every overtone sits slightly sharp of the
ideal harmonic series, and tuners historically compensate by spreading
octaves (and the register-dependent B the existing model already encodes
roughly tracks how much spread a real piano needs, string-construction by
string-construction). This feature's "exaggerated/inverted stretch" fault is
therefore modeled as a single multiplier (`StretchMultiplier`) on that SAME
`inharmonicityCoefficient` the register profile already supplies, rather
than inventing a second, parallel stretch mechanism: >1 exaggerates the
stretch beyond the physics-only baseline (as some tuners deliberately widen
octaves further than strict physics demands), <1 compresses it, and
negative values invert the sign (partials pulled flat instead of sharp --
not physically realistic for a real string, but a useful "broken" extreme
for the demo/test matrix).

## 3. Honky-tonk piano (GM program 3): the real mechanism

GM program 3, "Honky-tonk Piano", had no dedicated synthesis model before
this feature -- it fell back to the same undifferentiated Piano-family
voice as programs 0, 1, 2, 4-7. The real honky-tonk sound has a specific,
well-documented mechanical origin, not a different oscillator waveform or
filter EQ: deliberately WIDE unison-string detuning.

Saloon/dance-hall pianos in the American South and West were working
instruments, rarely serviced; their unison strings drifted unevenly out of
agreement with neglect, producing an audible beating shimmer rather than a
pure tone. Crucially, that shimmer carried better in a loud, noisy room than
a cleanly-tuned unison would -- the same principle that makes a chorus of
voices sound bigger than a soloist at equal volume. Once the effect was
recognized as desirable, it stopped being accidental: tuners (or whoever was
handy) began deliberately detuning unisons to order, carefully enough to
keep a recognizable pitch center while still producing the characteristic
shimmer [11].

A separate, independent acoustic analysis of shared-bridge coupled strings
reaches the same structural conclusion from physics rather than history: the
honky-tonk piano is explicitly called out as "the only common chorused
instrument built on a shared bridge... made by detuning an ordinary piano's
unisons" -- and, as a direct consequence of that detuning pushing the
coupled strings' normal modes apart, the honky-tonk piano's tone is
characteristically SHORT (it loses the long "aftersound" a clean, closely
tuned unison produces), not differently colored by filtering [6].

Both independent sources converge on the same mechanism: wide unison-string
detuning, nothing else. This package implements GM program 3 exactly that
way -- `HONKY_TONK_TUNING_PROFILE` is purely a `UnisonStringFault` (a wider
lost-grip-style spread than the register profile's own default unison
detuning), with no register-drift curve, no wire-tension bias, and no
hammer-felt change -- and `instrument-family-voices.ts` applies it
automatically to program-3 notes unless a caller's explicit per-track
`TuningProfile` overrides it. It is a preset COMBINATION of the same
primitives every other fault uses, not a separate timbre model, per the
task's explicit requirement.

## 4. What this does not (cleanly) do

- **True continuous pitch creep as an LFO.** `AudioParamLike` in this
  package exposes only `setValueAtTime` / `linearRampToValueAtTime` /
  `exponentialRampToValueAtTime` -- no periodic/LFO primitive (a real
  `AudioContext` would let a second oscillator modulate frequency via
  `ConstantSourceNode`/`AudioParam.connect()`, but that's outside this
  minimal interface, which also has to work against the OfflineAudioContext
  rendering path and the plain-object test mocks). The loose-wire "wobble"
  fault is therefore approximated with a small number (up to 40) of
  alternating linear frequency ramps scheduled across the note's held
  duration -- audible as a real waver, but a stepped approximation of a
  smooth sinusoidal LFO, not a true one. A production upgrade with a real
  `AudioContext` could drive `frequency` with a genuine LFO via
  `AudioParam.setValueCurveAtTime()` or a modulator oscillator for a
  smoother creep.
- **Phase-accurate unison beating.** The beating/chorus character described
  in section 2.2 is real here -- two (or three) independently oscillating
  sine partials at slightly different frequencies genuinely interfere and
  produce amplitude beating when summed, exactly as the cited physics
  predicts. What this package does NOT model is the coupled-string bridge
  dynamics itself (the symmetric/antisymmetric normal-mode split, the
  "aftersound" decay-rate change cited in [6][9]) -- each unison string here
  is an independent additive oscillator with its own gain/decay envelope,
  not a physically coupled two-mass-and-bridge system. The audible beating
  (the shimmer) is real and correctly modeled; the secondary effect on
  *sustain length* that real coupled strings exhibit is not modeled (every
  unison string in this package still decays on the same register-wide
  `naturalDecaySeconds`, regardless of how detuned its siblings are).
- **Per-note/per-string individual maintenance history.** `TuningProfile`
  is set per TRACK, matching the feature request ("one piano track can be
  terribly out of tune while another instrument... plays fine"). It does
  not support a different fault state per individual note/key within the
  same track (e.g. "only the D4 unison has lost a string, everything else
  on this track is fine") -- the register-drift curve lets faults vary
  smoothly by register, but `unisonFault`/`wireTension`/`hammerFelt` apply
  uniformly to every note on the track. A per-note override map would be a
  straightforward additive extension (keyed by MIDI note number) if a
  future caller needs that granularity.

## References

1. Britannica, "Pitch | Definition, Frequency, & Music" (Baroque/Kammerton
   pitch, ~a′=415, a semitone below a′=440).
   https://www.britannica.com/art/pitch-music
2. ISO Focus+, Nov.-Dec. 2012, "Did you know..." (Classical-era ~A=422 Hz;
   Dresden opera tuning forks A=423.2 Hz 1815 / A=435 Hz 1826; the 1859
   French "Diapason Normal" law).
   https://www.iso.org/files/live/sites/isoorg/files/news/magazine/ISO%20Focus%2B%20%282010-2013%29/en/2012/ISO%20Focus%2B%2C%20Nov.-Dec.%202012.pdf
3. Wikipedia, "Concert pitch" (1859 diapason normal 435 Hz; old Philharmonic
   pitch ~452 Hz; new Philharmonic pitch 439 Hz (1896); 1939 London
   conference recommending A440; ISO adoption 1955/1975).
   https://en.wikipedia.org/wiki/Concert_pitch
4. Fourcade, E., "Negotiating the Pitch: For a Diplomatic History of A, at
   the Crossroads of Politics, Music, Science and Industry," in *Detectives
   of Music History*, Springer, 2017 (1859 French law, 1885 Vienna
   international adoption, 1939 London conference).
   https://link.springer.com/chapter/10.1007/978-3-319-63163-9_8
5. Pure.mpg.de (Max Planck open-access repository), "Words and Numbers: The
   Many Languages of Nineteenth-Century Pitch Standardization" (1859 French
   standard as first nationwide reference pitch; Scheibler's 1834 A440
   proposal).
   https://pure.mpg.de/rest/items/item_3136088_9/component/file_3328125/content
6. acoustics-music-theory.com, "The pair tuned apart on purpose" (coupled
   two/three-string unison eigenproblem; shared-bridge symmetric/
   antisymmetric mode split; honky-tonk piano explicitly identified as "the
   only common chorused instrument built on a shared bridge... made by
   detuning an ordinary piano's unisons" and noted as short-sustaining as a
   direct consequence).
   https://acoustics-music-theory.com/essays/the-pair-tuned-apart-on-purpose
7. CCRMA Stanford, SCI220 week 11 course notes (8-cent unison spread
   "acceptable"/bright, up to 20 cents "jangling", near-zero-beat unison
   sounding "dead"; beating produced as unison strings settle out of phase
   during decay).
   https://ccrma.stanford.edu/~adnanm/SCI220/SCI220-week11.pdf
8. PianoWorld forum, "Unison detuning?" (piano-tuner practitioner
   discussion/citation of unison-width and unison-balance tuning practice;
   corroborates that real tuners intentionally introduce small unison
   spreads rather than aiming for dead-on unisons).
   https://forum.pianoworld.com/ubbthreads.php/topics/2329295/re-unison-detuning.html
9. Chaigne, A. et al., "Comparison of the effect of hammer striking
   irregularities and mistuning on the double decay of piano tones" (HAL
   open-access; simulated coupled unison strings; mistuning's effect on the
   double-decay/aftersound ratio, and that sufficiently large mistuning
   smooths the double decay into beats).
   https://hal.science/hal-01105499/document
10. Fletcher, N.H., "The nonlinear physics of musical instruments," *Rep.
    Prog. Phys.* 62 (1999) 723-764, section 11 (hammer-felt compliance and
    contact time determining brightness; already cited in
    `docs/piano-acoustics-research.md`).
    https://newt.phys.unsw.edu.au/music/people/publications/Fletcher1999a.pdf
11. LA Wire, "The Honky-Tonk Piano: A History of Deliberate Imperfection"
    (saloon/dance-hall piano neglect producing uneven unison drift and
    beating; the shift from accidental drift to deliberately requested
    detuning; beating's perceptual brightness/carrying-power in a noisy
    room).
    https://lawire.com/the-honky-tonk-piano-a-history-of-deliberate-imperfection
