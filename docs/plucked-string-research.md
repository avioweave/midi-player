# Plucked-string acoustics research: guitar and bass voice synthesis

**Status:** research + a small opt-in prototype (`src/plucked-string-voice.ts`,
`src/guitar-bass-voices.ts`). Companion to `docs/piano-acoustics-research.md`
for the GM Guitar (24-31) and Bass (32-39) families -- a genuinely different
excitation from the piano's felt-hammer strike. Every physical claim below is
sourced; see the reference list at the end.

## Why a separate model from the piano

`piano-acoustic-voice.ts` models a HAMMER STRIKING a string: a short,
band-limited noise transient kicks off an already-stretched (measurably
inharmonic) partial series that decays at a rate set by REGISTER (bass/mid/
treble), all partials sharing roughly the same release shape. A plucked
string is a different physical event end to end:

1. The excitation is a **pluck**, not a strike: the string is displaced to
   one side and released, not hit with a moving mass. This produces a
   near-harmonic (not measurably stretched/inharmonic) partial series, but
   **where along the string it's plucked** determines which harmonics come
   out strong, weak, or missing entirely -- a comb-filter-like spectral
   effect the hammer-strike model has no equivalent of.
2. Guitars/basses don't have the piano's three structurally different
   registers (different string counts, different hammer sizes); instead the
   interesting acoustic variation is **per-harmonic decay** (higher
   harmonics die faster than the fundamental, on every note) and **per-
   instrument body coupling** (acoustic body resonance vs. none at all for
   a solid-body electric).
3. **How** the string is excited -- plectrum vs. fingertip, hard pick vs.
   soft -- changes the brightness and speed of the attack in a well-
   documented, citable way, distinct from the piano's velocity-only
   brightness axis.

## 1. The ideal plucked string: near-harmonic, not stretched

An ideal, lossless string plucked anywhere along its length vibrates at
exact integer multiples of its fundamental -- no stiffness-driven stretching
like the piano's `f_n = n*f0*sqrt(1+B*n^2)` [1][5]. Real guitar/bass strings
do have a small measurable inharmonicity from their own finite stiffness
(same physics as the piano's, just much smaller for thin, flexible strings
under high tension) [6], but this prototype treats guitar/bass partials as
exactly harmonic (`partialRatio * fundamentalHz`, no inharmonicity
coefficient in `PluckedStringProfile` at all) -- a deliberate simplification
stated plainly, not a claim that real guitar strings are perfectly harmonic.

## 2. Pluck position: comb-filter spectral notches

The defining plucked-string result this prototype encodes: for an ideal
string of length `L` plucked at a distance `p*L` from one end (the bridge,
by this prototype's convention) and released from rest, the resulting
motion is a sum of the string's normal modes whose Fourier coefficients are

```
C_n(h, p) = (2h / (n^2 * pi^2 * p * (1-p))) * sin(n*pi*p)
```

— i.e. the nth harmonic's relative amplitude is proportional to
`sin(n*pi*p) / n^2` [1][2]. Two consequences this prototype's
`pluckPositionPartialGain()` implements directly:

- **Missing harmonics:** any harmonic with a node exactly at the pluck
  point (`n*p` an integer) is not excited at all -- plucking at `p = 1/5`
  silences the 5th, 10th, 15th, ... harmonics. `tests/plucked-string-voice.
  test.ts` asserts this directly (`pluckPositionPartialGain(5, 0.2) ≈ 0`).
- **Bright-near-bridge, mellow-near-middle:** plucking close to the bridge
  (small `p`) keeps relatively more upper-harmonic energy (the `1/n^2`
  falloff is partly cancelled by `sin(n*pi*p)` growing with `n` for small
  `p`); plucking near the middle concentrates energy in the low harmonics
  [2][3]. This is the physical basis for the real guitar techniques *sul
  ponticello* (near the bridge, bright/sharp) and *sul tasto* (near/over
  the fingerboard, mellow/rounded) [2].

Traube & Depalle's 2003 DAFx paper restates the identical formula
(`Ĉ_n(h,R) = 2h/(n²π²R(1-R)) · sin(nπR)`) specifically for estimating a
guitar's plucking point from a recorded tone, and independently confirms the
qualitative sul-ponticello/sul-tasto description [2] -- it's the same
Fletcher & Rossing result, just restated for a guitar-specific application,
which is why this doc cites both.

**Per-instrument pluck-position choice** (`pluckPositionFraction` in each
profile in `guitar-bass-voices.ts`): there is no single "correct" plucking
position -- it's a player/technique choice in reality. This prototype picks
one representative value per instrument/technique as a reasonable default
(documented inline at each profile): closer to the bridge (smaller `p`,
brighter) for pick/plectrum techniques and steel strings, closer to the
middle (larger `p`, mellower) for fingerstyle and nylon strings, following
the qualitative direction [2][3] establishes, not a measured value for any
specific real instrument.

## 3. Body resonance and per-harmonic decay

### 3.1 Soundboard resonance (acoustic) vs. none (solid-body electric)

An acoustic guitar's top/soundboard has its own resonant modes (most
prominently a Helmholtz-like "main air" resonance and a lowest top-plate
mode, commonly discussed together as the instrument's main low-frequency
resonance peak, typically in roughly the 80-120Hz range for a standard-size
steel-string or classical guitar body, though this varies by specific
instrument/body size/bracing) [1][4]. This prototype models that as ONE
peaking-filter boost (`BodyResonanceProfile`) rather than the full coupled
multi-mode body transfer function a real instrument has -- explicitly a
simplification, same spirit as the piano model's 3-bucket register split
standing in for a full per-key table.

A solid-body electric guitar/bass has **no such soundboard**: the body is a
solid slab that doesn't flex and radiate sound the way a hollow acoustic
top does [1]. `ELECTRIC_GUITAR_CLEAN_PROFILE`, `ELECTRIC_GUITAR_MUTED_
PROFILE`, and all three electric-bass profiles set `bodyResonance: null`
for exactly this reason.

### 3.2 Why a solid-body electric can sustain LONGER than an acoustic

This is the task's explicit physical claim, and it follows directly from
3.1: an acoustic instrument's soundboard is *the mechanism* that couples
the string's vibrational energy into audible sound -- which means it's also
draining that energy out of the string faster than a solid body (with no
efficient acoustic-radiation path) does [1]. A solid-body electric's decay
is governed almost entirely by the string's own internal damping and the
bridge/nut's mechanical losses, not by radiating into the air, so (all else
equal) it rings longer. `ELECTRIC_GUITAR_CLEAN_PROFILE.fundamentalDecaySeconds`
(4.2s) is set longer than `ACOUSTIC_GUITAR_STEEL_PROFILE.fundamentalDecaySeconds`
(3.0s) to encode exactly this, and `tests/guitar-bass-voices.test.ts` asserts
the ordering directly rather than just asserting each number in isolation.

### 3.3 Per-harmonic decay (higher harmonics die faster)

Unlike the piano model (one decay time per REGISTER, shared by every
partial in that register), a real plucked string loses its higher
harmonics faster than its fundamental -- string damping (internal friction,
air drag, and energy loss at the termination) increases with frequency, so
higher partials decay on a shorter time constant [1][3]. Fleischer's
measurement-based description (summarized in Fastl & Völk's electric-guitar
inharmonicity study) models each harmonic's decay with **its own**
exponential time constant, dependent on the harmonic's order and the
specific string/instrument [3] -- the structural justification for this
prototype's `harmonicDecaySeconds(n, fundamentalDecaySeconds,
decayHarmonicExponent) = fundamentalDecaySeconds / n^decayHarmonicExponent`,
a simple power-law stand-in for that per-harmonic time-constant family
rather than a measured per-harmonic table for any specific instrument.

A structurally equivalent result falls out of Karplus-Strong digital
plucked-string synthesis [5]: its core mechanism is a delay line (sets
pitch) with a LOWPASS filter inside the feedback loop, so each pass around
the loop attenuates high frequencies more than low ones -- higher harmonics
necessarily decay faster than the fundamental as a direct structural
consequence, not a separately-tuned parameter. This prototype doesn't
implement a delay-line/waveguide model (it stays with discrete oscillator
partials, matching this package's existing additive-synthesis style in
`piano-acoustic-voice.ts`), but cites Karplus & Strong because the
per-harmonic-decays-faster behavior it's reproducing is the same physical
behavior their lowpass-in-the-loop model produces mechanistically.

## 4. Pluck/pick hardness and brightness

Harder, sharper, smaller-contact-area exciters (a stiff plectrum, a
fingernail) couple more energy into upper harmonics and produce a faster
attack than softer, larger-contact-area exciters (the fleshy pad of a
finger) -- the plucked-string analogue of the piano's velocity-driven
hammer-contact-time/brightness relationship, but driven by TECHNIQUE here
rather than by note-to-note velocity. Two places this prototype applies it:

- **Acoustic guitar nylon vs. steel:** nylon strings are normally played
  with a softer fingertip/fingernail attack; steel strings are commonly
  played with a harder plectrum or a firmer fingernail attack. `ACOUSTIC_
  GUITAR_NYLON_PROFILE.brightnessMultiplier` (0.75) is set lower than
  `ACOUSTIC_GUITAR_STEEL_PROFILE.brightnessMultiplier` (1.1).
- **Electric bass pick vs. finger (GM 34 vs. 33):** this is the task's
  explicitly called-out case. Industry player-facing technique sources
  consistently and independently describe the same qualitative difference:
  Yamaha's own guitar/bass technique guide states that picking "delivers
  better articulation (more treble harmonic content)" while fingerstyle
  "loses some of that sizzle and snappiness" [7]; Guitar World's pick-vs-
  fingers guide states a pick gives "a brighter tone, faster and snappier
  attack," while fingers give "a warmer, softer, mellower... sound, with
  less of a pronounced attack" [8]. `ELECTRIC_BASS_PICK_PROFILE.
  brightnessMultiplier` (1.15) and `.attackSeconds` (0.003s) vs. `ELECTRIC_
  BASS_FINGER_PROFILE.brightnessMultiplier` (0.7) and `.attackSeconds`
  (0.007s) encode exactly this direction.

**Honesty about rigor here:** [7][8] are reputable music-industry
publications/manufacturer technique guides describing a widely-reported,
consistently-replicated qualitative effect, not peer-reviewed acoustics
papers with a measured spectral-centroid number attached. This prototype's
SPECIFIC numeric magnitudes (1.15 vs. 0.7, 3ms vs. 7ms) are this author's
own reasonable inference from that qualitative, well-documented direction
-- stated plainly, per the task's own instruction to say so rather than
dress up an invented number as a citation it doesn't have.

## 5. What this prototype does not do

Explicitly scoped out, same spirit as the piano doc's equivalent section:

- **No measured per-instrument body-resonance data.** Each acoustic
  profile's single `BodyResonanceProfile` peak is a representative
  approximation, not a measured frequency/Q/gain for any specific guitar
  model.
- **No real string-to-string/sympathetic-vibration coupling** (the piano
  model's sustain-pedal-released-dampers story has no direct equivalent
  implemented here for an unfretted open string ringing against others).
- **No measured per-harmonic decay-constant table.** `decayHarmonicExponent`
  is a single number per profile, not Fleischer's actual per-harmonic
  measured time constants for a specific real string/instrument.
- **No distortion/overdrive model** (GM 29-30): real distortion is
  nonlinear waveshaping (asymmetric clipping reshapes the harmonic series
  itself and produces intermodulation products a linear pluck-and-decay
  model structurally cannot produce) -- a different synthesis technique
  entirely, left for a future pass (see `guitar-bass-voices.ts`'s top-of-
  file docs for the full list of deliberately-excluded GM programs and why).
- **No artificial/pinch-harmonics model** (GM 31): works by damping a node
  point after the pluck, a distinct technique from changing the pluck
  position alone.
- **No slap-bass percussive-technique model** (GM 36-37): slap/pop strikes
  or yanks the string against the fretboard, a different excitation
  altogether from a pluck.
- **No rendered-song measurement behind `PLUCKED_STRING_VOICE_LEVEL`**
  (unlike the piano's `PIANO_VOICE_LEVEL`, which was tuned against actual
  rendered-peak measurements of two real demo songs): there is no existing
  guitar/bass demo piece to render and measure clipping against yet, so
  0.18 is chosen to sit near the piano's 0.16 and the flat-oscillator
  voices' 0.15-0.24 range, not independently measured.
- **No fretless-specific pitch-glide or "mwah" tonal model** (GM 35): the
  fretless profile only differs from finger bass by timbre parameters
  (darker, slightly longer sustain); the continuous-pitch/smooth-glide
  behavior fretless playing is known for isn't modeled.

## References

[1] Fletcher, N. H. & Rossing, T. D., *The Physics of Musical Instruments*,
    2nd ed., Springer-Verlag, 1998 -- guitar chapter (body resonance,
    string damping) and the general plucked-string/ideal-string chapters
    (pluck-point harmonic-amplitude derivation).

[2] Traube, C. & Depalle, P., "Extraction of the Excitation Point Location
    on a String Using Weighted Least-Square Estimation of a Comb Filter
    Delay," *Proc. DAFx-03* (6th Int. Conference on Digital Audio Effects),
    2003 -- restates the pluck-position harmonic-amplitude formula
    `Ĉ_n(h,R) = 2h/(n²π²R(1-R))·sin(nπR)` for guitar pluck-point
    estimation, and describes the sul-ponticello (bright, near bridge)
    vs. sul-tasto (mellow, near fingerboard) qualitative effect directly.

[3] Fastl, H. & Völk, F., "Inharmonicity of Sounds from Electric Guitars:
    Physical Flaw or Musical Asset?," *Proc. Acoustics'08*, 2008 -- cites
    Fletcher & Rossing's pluck-position amplitude law and Fleischer's
    (2002) per-harmonic exponential-decay-constant synthesis model.

[4] French, R. M., *Engineering the Guitar: Theory and Practice*, Springer,
    2009 -- acoustic-guitar top/body resonance behavior (general
    background for the body-resonance peaking-filter approximation).

[5] Karplus, K. & Strong, A., "Digital Synthesis of Plucked-String and Drum
    Timbres," *Computer Music Journal*, 7(2), 43-55, 1983 -- the classic
    digital plucked-string synthesis algorithm; cited here for its
    lowpass-in-the-feedback-loop structure, which produces the same
    higher-harmonics-decay-faster behavior this prototype's
    `harmonicDecaySeconds()` encodes by a different (additive, not
    waveguide) mechanism.

[6] Järveläinen, H. & Karjalainen, M., "Perceptibility of Inharmonicity in
    the Acoustic Guitar," *Acta Acustica united with Acustica*, 92(5),
    842-847, 2006 -- measured guitar-string inharmonicity is real but
    small; background for why this prototype omits an inharmonicity term
    (unlike the piano model) rather than claiming guitar strings are
    perfectly ideal.

[7] "Picking vs. Fingerstyle," *Yamaha Music Blog* (hub.yamaha.com),
    accessed 2027 -- manufacturer player-facing technique guide describing
    the pick-vs-fingerstyle articulation/brightness difference for bass.

[8] "Should you play guitar with a pick or fingers?," *Guitar World*
    (guitarworld.com/features/pick-vs-fingers), accessed 2027 -- music-
    industry publication describing the same pick-vs-fingers brightness/
    attack difference for guitar and bass.
