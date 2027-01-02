# Ethnic family synthesis (GM programs 104-111)

**Status:** opt-in prototype (`src/ethnic-family-voices.ts`), reusing four
existing shared engines (`plucked-string-voice.ts`, `tine-piano-
voice.ts`, `free-reed-voice.ts`'s exported partial/gain helpers,
`bowed-string-voice.ts`) plus `reed-woodwind-voice.ts`'s exported
`DOUBLE_REED_PARTIALS` bank, per-instrument. Companion to
`docs/families/ethnic.md`'s pre-existing honest framing: GM's "Ethnic"
label groups eight instruments from unrelated traditions with no shared
acoustic mechanism, so this file (like that page already argues) models
each instrument by its real physical excitation and reuses whichever
existing engine's physics genuinely matches, rather than inventing one
"ethnic" voice.

## 1. Sitar (104): plucked string + jawari bridge buzz

A sitar is a plucked long-necked lute. This prototype reuses
`plucked-string-voice.ts`'s shared model (`SITAR_PROFILE`) with a
near-bridge pluck position (brightness) and, distinctively, a much
SHALLOWER per-harmonic decay exponent (0.75) and longer fundamental decay
(4.5s) than any guitar profile in this package -- modeling the sitar's
large bank of unstruck SYMPATHETIC strings, which keep circulating energy
in the instrument's resonating system long after a single plucked note's
own direct decay would otherwise finish. On top of the shared model, a
continuous bandpass-filtered noise bed (`createSustainedBuzzBed()`,
reimplemented locally in this file rather than imported, per this repo's
per-family-duplication convention -- see e.g. `reed-woodwind-voice.ts`'s
own note on reimplementing rather than importing across families) spans
the whole note: the sitar's curved "jawari" bridge causes the string to
make continuous, controlled contact with the bridge surface, producing a
buzzing timbre that is an INTENTIONAL, celebrated feature of the
instrument's sound, not a defect -- the foundational, frequently-cited
acoustic description of this is C.V. Raman's early studies of Indian
stringed instruments [1], summarized in general organology references on
South Asian instruments [2].

## 2. Banjo (105): plucked string, fast drum-head decay

A banjo is a plucked string instrument whose resonating surface is a
stretched DRUM MEMBRANE (the head), not a solid wooden soundboard. This
prototype's `BANJO_PROFILE` reuses the shared plucked-string model with a
much shorter fundamental decay (0.9s) and a steeper per-harmonic decay
exponent (1.6) than any guitar profile -- the same "body coupling drains
string energy faster" principle `docs/plucked-string-research.md` section
3.2 already establishes for why an acoustic guitar decays faster than a
solid-body electric, applied here in the same direction but more
strongly: a thin membrane couples (and therefore damps) the string's
energy even more efficiently than a guitar's wooden top [2]. No dedicated
membrane-resonance peaking filter is modeled -- the shared model's single
peaking-filter `BodyResonanceProfile` approximates a soundboard's main
air/top resonance, a structurally different (and much simpler) thing than
a stretched membrane's dense, closely-spaced modal behavior, so
`bodyResonance` is left `null` here and stated plainly as a
simplification rather than a measured banjo-head response. The task's own
"if easy, otherwise the core pluck+fast-decay is sufficient" framing for
a fifth-string-drone metallic overtone is taken at its word: that detail
is explicitly NOT modeled, in favor of getting the core pluck+fast-decay
character right.

## 3. Shamisen (106): plucked string + bachi transient + sawari buzz

A shamisen is a three-string plucked lute, traditionally played with a
large plectrum (bachi), with a skin-covered body broadly analogous in
MECHANISM (membrane resonator) to the banjo above, though from an
unrelated tradition [2]. `SHAMISEN_PROFILE` reuses the shared
plucked-string model with the same short, banjo-like decay shape, but
turns OFF the shared model's own pluck-noise burst
(`includePluckNoiseBurst: false`) in favor of two locally-implemented
layers: a short, sharp bandpass noise click at the attack (the bachi
plectrum strike -- the same structural idea the task calls out,
"similar idea to banjo/slap-bass's percussive-attack layering," reusing
this file's own `createFilteredNoiseBurst()` rather than
`bass-extended-voices.ts`'s private slap-transient helper), and a
continuous, quieter bandpass buzz bed (`createSustainedBuzzBed()`, the
same function the sitar profile uses, at a different center frequency and
level) for the "sawari" buzzing structure the shamisen's bridge/nut
produces.

## 4. Koto (107): plucked zither, warmer/rounder than guitar

A koto is a long plucked zither with movable bridges, one per string,
each individually retunable. The task asks for "a warm, rounder harmonic
profile than guitar (lower inharmonicity)." The shared plucked-string
model has **no inharmonicity coefficient for any instrument at all** --
`docs/plucked-string-research.md` section 1 states plainly that every
profile in this package (guitar, bass, sitar, banjo, ...) treats plucked-
string partials as exactly harmonic. There is therefore no literal
"inharmonicity coefficient" parameter to lower for the koto, and this doc
says so rather than inventing one. What `KOTO_PROFILE` actually does,
using the model's real knobs: a larger `pluckPositionFraction` (0.24,
closer to the string's middle than any guitar profile) -- per
`docs/plucked-string-research.md` section 2's *sul tasto* direction,
plucking nearer the middle concentrates energy in the low harmonics and
reads mellower/rounder [2][3] -- combined with a much SHALLOWER
`decayHarmonicExponent` (0.65) than any guitar profile, so upper partials
decay almost as slowly as the fundamental instead of fading faster the
way a guitar's do, plus a long fundamental decay (4.0s) and a lower
`brightnessMultiplier` (0.8). Together these produce the warmer, rounder,
more evenly-sustained AUDIBLE effect the task asks for, through the
model's pluck-position/decay-shape knobs rather than through a parameter
that does not exist in this shared engine.

## 5. Kalimba (108): cantilevered tine, not a plucked string

A kalimba is a lamellophone: thumb-plucked metal TINES of different
lengths anchored over a resonating box, not strings under tension at all.
This is physically the same class of generator as the Rhodes tine /
Wurlitzer reed `tine-piano-voice.ts` already models: a thin cantilevered
metal beam, whose transverse-vibration overtones are NOT integer
multiples of the fundamental but follow the Euler-Bernoulli fixed-free
beam eigenvalue ratios (`CANTILEVER_OVERTONE_RATIOS`, `1 : 6.267 : ...`)
-- a textbook beam-vibration result that holds regardless of HOW the beam
is set into motion (struck by a Rhodes hammer, or plucked by a kalimba
thumb) [4]. `KALIMBA_PROFILE` (a `TineVoiceProfile`, scheduled directly
through `scheduleTineVoice()`) therefore reuses that tine engine rather
than the plucked-STRING model, exactly matching the task's own stated
physical reasoning. The excitation itself is gentler than a piano action
(a bare thumb pluck, not a felt-hammer strike), so the cantilever-mode
"bark" partial is modeled smaller and the fundamental sustains LONGER than
either electric-piano profile: a plucked, undamped metal tine genuinely
rings longer than a hammer-struck one that's also mechanically damped by
the instrument's own action/felt.

## 6. Bag pipe (109): free-reed-partial reuse, constant-level drone

A bagpipe's chanter is a reed-driven aerophone fed by a constant-pressure
air reservoir (the bag), which -- unlike a player's direct breath control
over a woodwind or the bellows control over an accordion -- keeps chanter
reed pressure, and therefore LOUDNESS, nearly constant note to note: a
real, well-documented characteristic ("bagpipes sustain at essentially
one dynamic level") distinguishing it from every other blown/reed
instrument in this package. `scheduleBagpipeVoice()` reuses
`free-reed-voice.ts`'s exported `FREE_REED_PARTIALS` bank (the same
reed-colored near-harmonic partial set every free-reed instrument in this
package shares) and `velocityToFreeReedGain()`'s normalized 0-1 output
shape, but rescales that into a deliberately NARROW band
(`BAGPIPE_GAIN_FLOOR`/`BAGPIPE_GAIN_BONUS`, 0.82-1.0 of the note's peak
level) instead of `free-reed-voice.ts`'s own much wider bellows-driven
band -- and uses a near-flat, essentially non-decaying sustained envelope
(quick rise, flat hold for the whole note, quick release) rather than
`scheduleFreeReedVoice()`'s own envelope shape. This is deliberately NOT
a call to `scheduleFreeReedVoice()` with an invented new `FreeReedKind`:
that function's `kind` union is closed and belongs to `free-reed-
voice.ts`, which this file does not modify, so the bagpipe's own envelope
and drone logic are implemented locally here, reusing only the exported
partial bank and gain-shape helper. A second, simultaneous oscillator
(the DRONE pipe, a fixed ratio -- an octave and a fifth -- below the
chanter's own pitch) sounds for the whole note alongside the chanter
partials: real bagpipes sound one or more drone pipes continuously and
simultaneously with whatever the chanter plays, a texture no other single
instrument in this catalog produces alone [2][5].

## 7. Fiddle (110): direct Violin reuse

"Fiddle" names a folk/traditional playing STYLE and repertoire, not a
physically different instrument from the orchestral Violin (GM 40) --
`docs/families/ethnic.md`'s own pre-existing note on this program already
states this plainly, and the task's framing agrees. `FIDDLE_PROFILE` is
`VIOLIN_PROFILE` (`bowed-string-family-voices.ts`) spread with a
genuinely more aggressive bow-pressure/brightness default
(`velocityBrightnessGrowth` raised from 0.25 to 0.38, `bowNoiseCutoffHz`
raised from 5500Hz to 6500Hz) for an audible -- if deliberately modest --
differentiation reflecting the harder-driven, less legato-bow-controlled
style typical of folk fiddling, while every other physical parameter
(partial count, body resonance, bow-settling time) is left IDENTICAL to
the violin, since it is legitimately the same physical instrument. Scheduled
directly through `scheduleBowedStringVoice()` -- `bowed-string-voice.ts`
-- with no new engine code.

## 8. Shanai (111): double-reed-partial reuse, buzzier/nasal formant

A shanai (shehnai) is a real double-reed, conical-bore aerophone,
mechanically the same family as Oboe/English Horn/Bassoon (`reed-
woodwind-voice.ts`'s `'double-reed'` mechanism, GM 68-70) -- two cane
blades beating against each other, a more complex double-beating waveform
historically documented as more nasal/buzzy and harmonically dense than a
single reed [2][6]. `scheduleShanaiVoice()` reuses `reed-woodwind-
voice.ts`'s exported `DOUBLE_REED_PARTIALS` bank directly (the same
partial set the oboe/English horn/bassoon profiles share), with its own
locally-implemented (not imported, per this repo's per-family-
duplication convention) brief reed-lock-in attack, PLUS an extra
upper-partial weighting (1.2x beyond the shared bank's own gains) and a
peaking "nasal formant" boost (a resonance around 2.6kHz, +7dB,
`SHANAI_NASAL_FORMANT_HZ`/`_GAIN_DB`) layered after the additive partial
bank -- the same structural device `brass-voice.ts`'s harmonic-mute comb
filter uses for its own post-partial-bank spectral shaping, reused here
for a resonance BOOST instead of a mute's notch, to push the shanai's
timbre buzzier/more nasal than a plain oboe profile, matching the
instrument's reputation as a louder, brasher-sounding ceremonial/outdoor
double reed [2][6].

**Honest limitation, stated per the task's own instruction:** continuous
pitch glides between notes (*meend*) are one of the shanai's defining
PERFORMANCE techniques. This is a note-to-note portamento/glide behavior
-- it requires knowing about an adjacent note and smoothly bending pitch
across the gap between them -- which sits entirely outside what a single,
fixed-pitch note's own synthesis function can represent. Every voice in
this package (including this one) synthesizes one discrete note at a
time; `scheduleShanaiVoice()` does not attempt to fake a glide by, say,
sweeping the oscillator's own frequency within one note's duration
(which would not be the same behavior and would misrepresent what a
single call to this function does). This limitation is stated here
plainly rather than modeled at all, per the task's explicit instruction
to document it honestly rather than fake it.

## What this file does not do

- **No measured per-instrument data** for any of the eight programs --
  every profile is this prototype's own reasonable approximation of the
  cited qualitative acoustic direction, not a measured parameter from a
  specific real instrument, same honesty caveat every other research doc
  in this package states for its own family.
- **No sympathetic-string resonance MODEL** for the sitar (only a longer
  decay/buzz bed standing in for its audible EFFECT) -- a real coupled
  sympathetic-string simulation (many additional resonant strings, each
  excited indirectly by the played string) is out of scope here.
- **No pitch-glide/portamento model** for the shanai (section 8) or any
  other instrument in this file -- every voice in this package synthesizes
  one fixed-pitch note at a time.
- **No fifth-string-drone overtone** for the banjo (section 2), per the
  task's own "if easy, otherwise sufficient" framing.

## References

[1] Raman, C.V., "On some Indian stringed instruments," *Proc. Indian
    Assoc. Cultivation Sci.* 7, 29 (1921) -- the foundational, frequently-
    cited source for sitar/tanpura sympathetic-string and bridge-buzz
    ("jawari") acoustics.

[2] Fletcher, N.H. & Rossing, T.D., *The Physics of Musical Instruments*,
    2nd ed., Springer, 1998 -- general chapters on plucked strings
    (pluck-point harmonic law reused by sitar/banjo/shamisen/koto), free
    reeds (reused by the bagpipe chanter), and double reeds (reused by
    the shanai); also general organology background on membrane-
    resonated lutes (banjo/shamisen) and drone aerophones (bagpipe) that
    this book's own regional coverage discusses unevenly but whose cited
    mechanisms apply across traditions.

[3] Traube, C. & Depalle, P., "Extraction of the Excitation Point
    Location on a String Using Weighted Least-Square Estimation of a Comb
    Filter Delay," *Proc. DAFx-03*, 2003 -- the sul-ponticello/sul-tasto
    pluck-position-to-brightness direction this doc's Koto section (4)
    reuses from `docs/plucked-string-research.md` section 2.

[4] Any standard beam-vibration ("clamped-free"/cantilever) eigenvalue
    table, or Fletcher & Rossing [2]'s bars/beams chapter -- the textbook
    Euler-Bernoulli result `tine-piano-voice.ts` implements and this
    file's Kalimba section (5) reuses for the same physical reason (see
    `tine-piano-voice.ts`'s own top-of-file citation list for the fuller
    Rhodes/Wurlitzer-specific literature, which the kalimba's tine-
    vibration-mode physics shares even though its excitation differs).

[5] General organology references on bagpipe construction and playing
    technique (chanter/drone/bag mechanism, constant-pressure reservoir)
    -- summarized alongside the free-reed/single-reed acoustics Fletcher &
    Rossing [2] cover, applied here to the bagpipe's own drone-plus-
    chanter texture.

[6] General organology references on North Indian/South Asian double-reed
    aerophones (shehnai/shanai construction, conical bore, ceremonial
    use) -- the same double-reed mechanism Fletcher & Rossing [2] and
    `docs/reed-woodwind-research.md` describe for oboe/English horn/
    bassoon, applied here to an unrelated instrument-building tradition
    using the identical physical mechanism.
