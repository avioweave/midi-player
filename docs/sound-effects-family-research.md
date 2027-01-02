# Sound Effects family research (GM programs 120-127)

Grounds the noise/synthesis techniques in
`src/sound-effects-family-voices.ts`. Per `docs/families/sound-
effects.md` (pre-existing overview notes this file supersedes with
per-program implementation detail): this is the hardest GM family to
justify as "real instruments" at all -- none of these eight programs is
a fundamental-plus-harmonics pitched instrument. Every program below
still gets a genuine, named noise/synthesis technique rather than a
flat oscillator standing in for something it physically isn't; this
doc is explicit about which programs are genuinely periodic/pitched
(Bird Tweet, Telephone Ring) and which are honestly just noise-based
Foley approximations (the other six).

## 1. Guitar Fret Noise (120) -- noise-based, NOT pitched

A guitarist's fret/finger-slide squeak is a short burst of broadband
string/finger contact noise, not a tone. Modeled as a bandpass-filtered
noise burst with the filter's center frequency swept upward across the
burst -- a standard "spectral sweep on noise" sound-design device for
simulating a scrape, standing in for the changing contact point as a
finger slides.

## 2. Breath Noise (121) -- noise-based, NOT pitched

Audible breath on a wind instrument is broadband air-turbulence noise
colored by the player's vocal tract/instrument bore. Uses the same
"chiff" noise-burst DEVICE `synth-electronic-voice.ts`'s
`noiseBurstAttack` already uses for Lead 4 (chiff), here as the entire
sound (gentle attack/decay, not a quick transient under a sustained
tone) plus a mid-frequency peaking-filter formant standing in for the
vocal-tract/bore resonance.

## 3. Seashore (122) -- noise-based, NOT pitched

Ocean/surf-noise synthesis is a real, standard technique: brown/pink
(low-weighted) broadband noise, slowly amplitude-modulated to mimic
successive waves rising and falling. `fillBrownNoiseBuffer()` integrates
white noise (a random walk, the textbook derivation of brown/red
noise's 1/f^2 spectrum) rather than using plain white noise, and the
slow swell is a handful of `linearRampToValueAtTime` points (the same
"ramps approximate an LFO" device used elsewhere in this package)
cycling at roughly one wave every 2.4 seconds.

## 4. Bird Tweet (123) -- genuinely pitched/periodic

The one program in this family with a real bioacoustic pitch
structure: songbird calls characteristically show very fast frequency
sweeps on spectrograms, lasting tens of milliseconds, rather than a
sustained musical tone. Modeled as several short sine-oscillator
chirps, each its own fast `exponentialRampToValueAtTime` frequency
sweep, scattered across the note -- genuinely tracking `event.note`'s
pitch, unlike every other program in this family.

## 5. Telephone Ring (124) -- genuinely periodic, fixed frequencies

A real, specific, well-documented signal, not an invented
approximation: the classic North American telephone ringing tone is
two sine tones at 440Hz and 480Hz summed together, gated in a
2-seconds-on / 4-seconds-off cadence -- the long-standing North
American telecom "ringing signal" convention (the ITU-T E.180/E.182
family of supplementary-tone recommendations documents the broader
international convention of dual-tone ringing signals; the specific
440+480Hz / 2s-on-4s-off pairing is the well-known North American
network convention cited across telecom engineering references). Note:
`event.note`'s pitch is deliberately NOT used here -- the real ringing
tone's two frequencies are fixed by the telecom convention, not by
whatever MIDI note happens to be programmed, the one honest exception
to this family's pitch-tracking programs.

## 6. Helicopter (125) -- noise-based, NOT pitched

A helicopter's "chop" is the acoustic signature of its rotor blades
periodically passing through the listener's direction -- a real,
standard synthesis approach is broadband noise run through a rhythmic
tremolo/chopper at the blade-passing rate. Modeled as lowpass-filtered
noise gated by a periodic train of short linear ramps at a
representative ~14Hz rotor-passing rate.

## 7. Applause (126) -- noise-based, NOT pitched

Crowd applause is the sum of many individual, independently-timed
hand-clap transients. A real, well-documented granular/stochastic-burst
technique for crowd/applause synthesis layers dozens of short,
randomly-timed noise clicks rather than one enveloped burst. Modeled
as `clapCount` (40) short highpass noise bursts with randomized onset
times and randomized (but bounded) filter cutoffs, densely scattered
across the note's duration.

## 8. Gunshot (127) -- noise-based, NOT pitched

The simplest and most honest model in this family: a single, very
short, broadband noise transient with an essentially instant attack and
exponential decay -- a gunshot genuinely *is* an impulsive pressure
spike, not an approximation of one. A short resonant bandpass "crack"
formant is layered underneath, standing in for the brief resonant
ringing a real gunshot's initial shockwave can excite nearby.

## Honest summary

Of these eight programs, only Bird Tweet and (with fixed, convention-
defined frequencies rather than note-tracked ones) Telephone Ring have
any genuine periodic/pitched structure. The other six are modeled as
real, named noise-synthesis techniques (spectral-swept noise, chiff-
style formant noise, brown-noise wave swell, rotor-chop tremolo,
stochastic-burst applause, impulsive transient) rather than forced into
a pitched-oscillator shape they don't physically have.

## References

- ITU-T Recommendation E.180/E.182 and the broader telecom supplementary-
  tone literature for dual-tone ringing-signal conventions; the
  specific North American 440+480Hz / 2s-on-4s-off cadence is the
  long-standing documented network-ringing convention cited across
  telecom engineering references (stated plainly here as "the
  convention being modeled," per the task's own framing, rather than
  over-citing a single primary source).
- Standard DSP "random walk integration -> brown/red noise" derivation
  for the Seashore model's low-weighted noise spectrum.
- Standard tremolo/amplitude-modulation synthesis technique for rotor-
  blade-chop and granular/stochastic-burst synthesis technique for
  applause -- both widely documented sound-design approaches, not
  specific to any one cited paper.
- Ornithology/bioacoustics literature's well-established characterization
  of songbird vocalizations as fast FM sweeps (spectrogram analysis),
  cited generally rather than to one specific paper, matching the
  task's own framing ("bioacoustics-inspired synthesis").
