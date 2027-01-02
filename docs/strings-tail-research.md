# Strings-family tail research: GM 44, 46-47

**Status:** research + a small opt-in prototype (`src/strings-tail-voices.ts`).
Companion to `docs/bowed-string-research.md`, which explicitly scoped these
three programs out (see its top-of-file docs in `bowed-string-family-voices.ts`).

## 1. Tremolo Strings, GM 44: a bowing technique, not a new excitation

Tremolo bowing rapidly alternates up-bow and down-bow strokes on a held
note. Unlike a single sustained bow stroke (`bowed-string-voice.ts`'s
default flat-sustain, self-sustaining-oscillator envelope), tremolo
produces a characteristic fast amplitude "shiver" -- typical orchestral
tremolo stroke rates are commonly described in the roughly 8-14 strokes-
per-second range [1][2]. `scheduleTremoloStringsVoice()` encodes this by
wrapping the COMPLETELY UNCHANGED `scheduleBowedStringVoice()` through its
own gain node, and scheduling a train of linear ramps at `tremoloRateHz`
across the note's sustain, each dipping to a shallow (not zero) minimum --
real tremolo bowing keeps the string continuously excited; it's a
rate/pressure variation on the SAME self-sustaining bowed-string physics,
not a series of fully separate re-attacks.

## 2. Orchestral Harp, GM 46: plucked string with harp-specific parameters

The same plucked-string physics as the guitar/bass family, with parameters
a harp's construction and technique call for [3]:

- **Exceptionally long natural decay.** A harp string has very little
  damping once plucked: no frets, no fingers resting back on the string,
  and (per Fletcher & Rossing's dedicated harp chapter) a resonant
  soundbox built to sustain rather than immediately drain energy [3].
  `ORCHESTRAL_HARP_PROFILE.fundamentalDecaySeconds` (5.5s) is the longest
  decay of any plucked-string profile in this package.
- **Mid-string pluck position.** Harpists normally pluck with the fleshy
  finger pad roughly a third of the way along an open string, rather than
  a guitarist's near-bridge plectrum position -- giving the harp's
  characteristically warm, harmonically FULL tone (the task's "glissando-
  friendly even-harmonic spectrum" framing: a pluck position that doesn't
  null out low-order even harmonics the way a near-1/2 pluck would).
  `pluckPositionFraction: 0.34` sits noticeably further from the bridge
  than any guitar/bass profile in `guitar-bass-voices.ts`.
- **A gentler body resonance.** The harp's large, comparatively lightly-
  built soundbox is modeled with a lower-Q, lower-gain peaking filter than
  a guitar's more sharply-coupled soundboard resonance.

## 3. Timpani, GM 47: a struck membrane, NOT a string

This is the genuinely different physical system the task calls for. A
timpani's skin is a two-dimensional circular MEMBRANE, not a
one-dimensional string, and the kettle shell beneath it acoustically
air-loads the membrane's vibration. The combination produces a set of
vibrational modes that are famously close to, but explicitly NOT, a
harmonic series [4][5] -- unlike every string-based voice in this package
(guitar, bass, harp, violin family), whose partials are modeled as exact
(plucked) or near-exact (bowed) integer multiples of a fundamental.

`TIMPANI_MODE_RATIOS = [1, 1.5, 1.72, 2, 2.4, 2.6]` is the specific,
well-documented near-harmonic-but-inharmonic mode family for an air-loaded
kettledrum membrane [4][5] -- the task's own specification, grounded in the
classic timpani-membrane-mode literature. This is exactly why a real
timpani's pitch perception is subtle: the ear locks onto the SPACING
pattern of these modes (most prominently the "1.5" mode, often the loudest
non-fundamental component), not a single clean fundamental partial the way
a plucked/bowed string produces.

`scheduleTimpaniVoice()` synthesizes one oscillator per mode ratio
(`timpaniModeGain()`/`timpaniModeDecaySeconds()` give each mode its own
relative amplitude and decay -- lower-order modes ring longer and louder,
matching the general higher-modes-damp-faster direction every voice in this
package encodes, here applied to membrane modes instead of string
harmonics), plus a mallet-strike broadband noise transient whose cutoff
(900Hz) sits much lower than `plucked-string-voice.ts`'s pick-noise burst
or `piano-acoustic-voice.ts`'s hammer transient -- a felt mallet striking a
large membrane is a bigger, softer contact moving far more mass than a
guitar pick or piano hammer. Because a struck membrane is a DECAYING system
(no self-sustaining excitation the way a bow or lip-reed is), the envelope
uses a fast attack into an exponential per-mode decay, the same structural
shape the plucked-string model uses, not the bowed/brass models' flat
sustain.

## 4. What this prototype does not do

- **No measured per-mode decay-constant table** for timpani -- `timpaniModeDecaySeconds()`
  is a simple power-law stand-in (same spirit as `plucked-string-voice.ts`'s
  `harmonicDecaySeconds()`), not Christian et al.'s actual measured per-mode
  damping data for a specific real kettledrum.
- **No head-tension/pedal-pitch-bend model** -- a real timpani's pitch is
  adjustable mid-note via a pedal; this prototype treats pitch as fixed per
  note, same as every other pitched percussion voice in this package.
- **No measured harp body-resonance data** -- `ORCHESTRAL_HARP_PROFILE.bodyResonance`
  is a representative approximation, not a measured harp-soundbox transfer
  function.
- **No rendered-song-measured output levels**, same caveat every prototype
  voice level in this package carries.

## References

[1] Adler, S., *The Study of Orchestration*, standard orchestration
    textbook -- tremolo-bowing technique and typical stroke-rate discussion.

[2] Campbell, M. & Greated, C., *The Musician's Guide to Acoustics*, Oxford
    University Press -- general bowed-string technique/acoustics
    background consistent with [1].

[3] Fletcher, N. H. & Rossing, T. D., *The Physics of Musical Instruments*,
    2nd ed., Springer-Verlag, 1998 -- dedicated harp chapter (long decay,
    minimal damping, soundbox construction) and general plucked-string
    pluck-position harmonic-content background (shared with
    `plucked-string-research.md`).

[4] Christian, R. S., Davis, R. E., Tubis, A., Anderson, C. A., Mills, R. I.,
    & Rossing, T. D., "Effects of Air Loading on Timpani Membrane
    Vibrations," *Journal of the Acoustical Society of America*, 76(5),
    1336-1345, 1984 -- the classic measured air-loaded kettledrum membrane
    mode-frequency study.

[5] Fletcher, N. H. & Rossing, T. D., *The Physics of Musical Instruments*,
    2nd ed., Springer-Verlag, 1998 -- percussion/timpani chapter, discussing
    the air-loaded membrane's near-harmonic-but-inharmonic mode family.
