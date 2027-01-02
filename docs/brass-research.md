# Brass acoustics research: trumpet/trombone/tuba/horn voice synthesis

**Status:** research + a small opt-in prototype (`src/brass-voice.ts`,
`src/brass-family-voices.ts`). Companion to
`docs/bowed-string-research.md` for the GM Brass family's acoustic
instruments (56-61) -- a genuinely different self-sustaining excitation
from the bowed strings' bow-driven Helmholtz motion: a player's LIPS acting
as a pressure-controlled valve. Every physical claim below is sourced; see
the reference list at the end.

## Why a separate model from bowed strings (both self-sustaining, but different)

Like a bowed string, a blown brass note is self-sustaining -- the player
keeps feeding energy in for as long as they blow/buzz, so this model shares
the SAME wind-instrument-like envelope shape as `bowed-string-voice.ts`
(flat sustain, fast release). What's genuinely brass-specific:

1. **The lip-reed valve is a different physical mechanism from a bow.** A
   brass player's lips are a pressure-controlled valve whose own vibration
   frequency is predominantly LOCKED to and set by the instrument's bore
   resonances, not an independently-driven mechanical resonator the way a
   bow drives a string [1]. This is also structurally different from a
   woodwind's fixed cane reed or a flute's edge tone -- three genuinely
   different excitation mechanisms across the families this package now
   models.
2. **Spectral brightness increases SHARPLY, nonlinearly, with dynamic
   level** -- brass's single most famous and most thoroughly measured
   acoustic behavior, and a MUCH larger effect than the modest velocity-
   brightness relationship `bowed-string-voice.ts` models for strings (see
   `docs/bowed-string-research.md` section 5's explicit comparison). This
   doc's section 2 is the core physical grounding for that difference.
3. **Real, well-documented per-instrument bore geometry differences** (bore
   length, cylindrical vs. conical proportion) directly determine BOTH the
   baseline timbre (brighter/darker) and HOW FAST an instrument brightens
   under increasing dynamic level -- section 3 covers each instrument.

## 1. The lip-reed valve

Fletcher & Rossing's brass-instrument chapter (and the broader brass-
acoustics literature it summarizes) describes brass tone production as a
**lip-reed**: the player's lips are driven into oscillation by a
Bernoulli-pressure-difference mechanism across the narrow lip aperture,
analogous in SOME respects to a woodwind reed but with a defining
difference -- a brass player's lip-reed couples extremely strongly to the
bore's own acoustic resonances, to the point that the sounding pitch and
the character of the oscillation are very largely determined by which bore
resonance the lips lock onto, not by the lips' own independent mechanical
stiffness/mass the way a clarinet reed's own resonance matters more
independently of the bore [1]. This is why brass players can "lip" a note
sharp/flat or jump between the bore's own harmonic resonances (the overtone/
bugle-call series) by embouchure and air-pressure changes alone, without
changing any valve/slide position.

This prototype does not simulate the bore's standing-wave physics directly
(consistent with every other voice in this package staying in an explicit
additive-oscillator style rather than a waveguide/physical model) -- it
encodes the lip-reed's own characteristic OUTPUT behavior instead: a short,
semi-noisy "buzz-locking" attack transient as the lips settle onto the
bore's resonance (`createLipBuzzTransient()`), structurally parallel to
`bowed-string-voice.ts`'s bow-scrape settling transient, but representing a
different physical noise source (breath/lip buzz turbulence, not bow-hair
friction).

## 2. Brightness increases sharply with dynamic level: nonlinear bore propagation

This is the task's explicit, central physical claim for brass, and it is
unusually well measured in the acoustics literature. At quiet dynamics, a
brass note's spectral energy concentrates in the first few harmonics; as
the player blows harder, upper harmonics grow MUCH faster than the
fundamental, producing the signature "brassy"/**cuivré** timbre [2][3][4].
The dominant physical cause at moderate-to-high dynamic levels is NOT
primarily the (also genuinely nonlinear) lip-valve airflow itself, but
**nonlinear propagation of the internal sound wave along the bore**: inside
a loudly-played brass instrument, sound pressure levels can reach
deafening internal SPLs (one source cites up to ~150dB above the threshold
of hearing inside a fortissimo trombone), high enough that the normal
linear small-signal approximation for sound propagation breaks down, and
the wave front progressively steepens as it propagates toward the bell --
converting energy from the fundamental into a rich cascade of upper
harmonics (the "harmonic cascade phenomenon") [3][4]. One measured example:
a loudness-vs-spectrum study found a trumpet note's fundamental rising only
~8dB from soft to loud playing while its 9th harmonic rose over 45dB --
the higher harmonics growing enormously faster than the fundamental as the
note gets louder [5].

**Bore geometry controls HOW FAST this happens**, via a quantity the
literature calls the **"brassiness potential" parameter B**: a dimensionless
measure of how much nonlinear spectral enrichment a given instrument's bore
shape produces for a given internal pressure amplitude. B is HIGHER for
narrower, more CYLINDRICAL-bore instruments (trumpet, trombone) and LOWER
for wider, more CONICAL/expanding-bore instruments (flugelhorn, euphonium,
and -- the literature's own explicit example -- the tuba, whose "enrichment
of the spectrum during a crescendo is slower... and the brassy timbre may
not develop even at the fortissimo level") [3][4]. This is the direct
physical grounding for this prototype's `dynamicBrightnessGrowth` field
(`brass-voice.ts`): trumpet/trombone get a LARGE value (steep brightening),
tuba/French horn get a much SMALLER one (gentle brightening) --
`brass-family-voices.ts` sets these per instrument citing this exact
mechanism.

`brassEffectiveRolloffExponent()` implements this as a per-instrument-
tunable fraction of the baseline harmonic-rolloff exponent shaved off as
velocity rises -- the SAME structural device
`bowed-string-voice.ts`'s `bowedEffectiveRolloffExponent()` uses for
strings' own (much smaller) velocity-brightness effect, deliberately
reused so the two families read as the same kind of law at different
magnitudes, not two unrelated mechanisms.

## 3. Per-instrument bore length, register, and baseline timbre

Approximate, representative bore-length/character notes (not measured
values for any specific instrument model) [1][3]:

- **Trumpet (GM 56):** roughly 1.4-1.5m of tubing, predominantly
  CYLINDRICAL bore before the bell flare -- the shortest, narrowest, and
  (per section 2) highest-brassiness-potential instrument in this family.
  Brightest baseline AND the steepest velocity-driven brightening
  (`TRUMPET_PROFILE`: `harmonicRolloffExponent: 1.3`,
  `dynamicBrightnessGrowth: 0.75`).
- **Trombone (GM 57):** also predominantly cylindrical, similar high
  brassiness-potential behavior to the trumpet, but a longer tube (roughly
  2.7m unextended) and a lower register -- slightly darker baseline and a
  slightly longer lip-buzz settling time (`TROMBONE_PROFILE`).
- **Tuba (GM 58):** the longest (roughly 5.5m+) and most predominantly
  CONICAL (expanding) bore in the family -- per section 2's cited
  literature, this is the EXPLICIT low-brassiness-potential example: darkest
  baseline rolloff and by far the smallest `dynamicBrightnessGrowth`
  (`TUBA_PROFILE`: `harmonicRolloffExponent: 2.0`,
  `dynamicBrightnessGrowth: 0.3`) -- a loud tuba note stays comparatively
  mellow where a loud trumpet note turns blazing.
- **Muted Trumpet (GM 59):** the SAME trumpet bore/lip physics, with a
  harmonic-mute comb filter layered on top (section 4).
- **French Horn (GM 60):** a very long (roughly 3.6-5.5m depending on how
  it's measured) predominantly CONICAL bore, PLUS the long-standing hand-
  stopping-in-the-bell playing tradition -- together the well-documented
  source of the horn's distinctively mellow/"veiled" timbre. Darkest
  baseline of the whole family after the tuba, and (like the tuba) a
  comparatively gentle velocity-driven brightening (`FRENCH_HORN_PROFILE`:
  `harmonicRolloffExponent: 2.2`, `dynamicBrightnessGrowth: 0.4`).
- **Brass Section (GM 61):** an ENSEMBLE of several players, not one
  instrument -- modeled as a trumpet/trombone-blended baseline with a
  2-voice unison detune for section-of-players thickness
  (`BRASS_SECTION_PROFILE.unisonDetuneRatios`), the same device
  `calliope-voice.ts`'s `UNISON_DETUNE_RATIOS` uses for one pipe reading as
  a real instrument rather than a clean synth tone, reused here for
  multiple, never-perfectly-synchronized players.

## 4. Muted trumpet: harmonic-mute comb filtering

A straight or harmon-style mute works by introducing a small, mostly-
enclosed air cavity (with a narrow opening, or in the harmon mute's case a
stem) in the path of the sound leaving the bell. That cavity has its own
resonant modes, which reflect sound back into the instrument at specific
frequencies related to the cavity's own short air-column length, carving
several comb-like notches and peaks into the radiated spectrum rather than
a single smooth lowpass roll-off -- this is qualitatively why a muted
trumpet's timbre is described as "nasal"/"buzzy" rather than simply
"quieter" or "darker." This prototype models that as a SERIES CHAIN of
peaking/notch biquad filters (`MuteCombNotch[]`,
`MUTED_TRUMPET_PROFILE.muteComb` in `brass-family-voices.ts`) applied after
the note's own gain stage, rather than one filter -- a real mute's comb has
several notches, not one. The specific notch frequencies (900Hz, 1800Hz,
2700Hz, 4200Hz) are a representative, illustrative comb, NOT a measured
frequency-response curve for any specific commercial mute model -- stated
plainly per this prototype's own honesty convention, the same as every
other approximated filter in this package (e.g.
`docs/plucked-string-research.md` section 5's equivalent disclaimer for its
own body-resonance filter).

## 5. What this prototype does not do

- **No bore standing-wave / input-impedance simulation.** The lip-reed's
  defining physical behavior -- locking onto a specific bore resonance --
  is not modeled directly; this prototype stays in the additive-oscillator
  style every other voice in this package uses, encoding only the lip-
  reed's characteristic attack-transient OUTPUT, not the underlying
  waveguide physics.
- **No literal nonlinear wave-propagation simulation.** Section 2's
  "harmonic cascade"/wavefront-steepening mechanism is the cited PHYSICAL
  CAUSE of brass's dynamic-level brightening, but this prototype doesn't
  simulate nonlinear acoustic propagation itself -- it reproduces the
  RESULT (upper harmonics growing disproportionately with velocity) via the
  simpler `brassEffectiveRolloffExponent()` power-law device, the same
  simplification-for-the-same-audible-result choice this package's other
  voices already make (e.g. the plucked-string model's power-law per-
  harmonic decay standing in for Fleischer's actual measured per-harmonic
  time constants).
- **No valve/slide-position or overtone-series-jump modeling.** Real brass
  pitch is produced by a combination of valve/slide position and which
  bore-resonance overtone the lips lock onto; this prototype just
  synthesizes the resolved MIDI pitch directly, with no model of alternate
  fingerings/partials.
- **No measured per-instrument brassiness-potential (B) values.** Section
  2's cited literature defines B as a measurable, instrument-specific
  number; this prototype's `dynamicBrightnessGrowth` constants per
  instrument follow the cited QUALITATIVE ranking (cylindrical > conical)
  but are this prototype's own reasonable inference from that direction,
  not the literature's actual measured B values for specific instrument
  models.
- **No measured mute frequency-response curve** (section 4's explicit
  honesty statement).
- **No Synth Brass 1/2 model** (GM 62-63): explicitly synthetic/non-
  acoustic GM patches, not a lip-reed/bore instrument at all -- out of
  scope for a physically-modeled brass voice (see
  `brass-family-voices.ts`'s top-of-file docs). These two programs are left
  entirely unrouted; notes on them keep falling back to the flat single-
  oscillator voice in `engine.ts`.
- **No rendered-song measurement behind `BRASS_VOICE_LEVEL`** -- same
  caveat as `bowed-string-voice.ts`'s `BOWED_STRING_VOICE_LEVEL` and
  `plucked-string-voice.ts`'s `PLUCKED_STRING_VOICE_LEVEL`.

## References

[1] Fletcher, N. H. & Rossing, T. D., *The Physics of Musical Instruments*,
    2nd ed., Springer-Verlag, 1998 -- brass-instrument chapter: the lip-
    reed mechanism, its strong coupling to bore resonances, and general
    brass bore-geometry/timbre background.

[2] Pyle, R. W. (measurements summarized in / directly underlying)
    "Blowing pressure, power, and spectrum in trumpet playing," *J. Acoust.
    Soc. Am.*, 1999 (PMID 9972572) -- measured trumpet spectral-envelope
    change with blowing pressure/dynamic level, including the documented
    slope changes above/below the bell's radiation cutoff as intensity
    increases.

[3] Myers, A., Gilbert, J., Pyle, R. W., Campbell, D. M., Chick, J. P. &
    Logie, S., "Brassiness and the Understanding of Brass Instruments" /
    related "brassiness potential" work (hal-03234054, ISMA/Acoustics
    proceedings) -- defines the dimensionless brassiness-potential
    parameter B, the harmonic-cascade phenomenon, and the explicit
    cylindrical-vs-conical-bore (trumpet/trombone vs. tuba/flugelhorn/
    euphonium) brightening-rate comparison cited directly in section 2-3.

[4] Myers, A., Pyle, R. W., Gilbert, J., Campbell, D. M., Chick, J. P. &
    Logie, S., "Defining the Brassiness Potential of Historical Brass
    Instruments," *Historic Brass Society Journal*, 2014 -- internal SPL
    magnitude inside a loudly-played trombone, the bore-size-vs-brightness
    relationship, and measured spectral-centroid-vs-dynamic-level curves
    across sackbuts/trombones/euphoniums/ophicleides.

[5] Joe Wolfe, "Loudness and Spectra" / "Brass Acoustics,"
    phys.unsw.edu.au/jw -- the measured trumpet example (fundamental +8dB,
    9th harmonic +45dB+ from soft to loud) cited directly in section 2.
