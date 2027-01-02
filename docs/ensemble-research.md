# Ensemble family research: GM 48-55 (entirely previously unmodeled)

**Status:** research + a small opt-in prototype (`src/ensemble-family-voices.ts`).
Before this change, GM 48-55 had NO dedicated voice model at all -- every
note in this family used the flat single-oscillator fallback. Four
genuinely different synthesis techniques are needed across these eight
programs; each is documented in its own section below.

## 1. String Ensemble 1/2, GM 48-49: detuned-unison chorus

A real string SECTION is many individual players bowing "the same" note,
each with slightly different pitch, timing, and bow-noise detail. The
combined, slightly-detuned, slightly-decorrelated sum is exactly what gives
an ensemble its characteristically lush, chorused quality, distinct from a
single soloist's clean tone [1]. This isn't a speculative claim: it's the
entire premise behind electromechanical "string machine"/"ensemble" effects
units and analog chorus-pedal design, both of which exist specifically to
emulate this acoustic phenomenon by running multiple detuned copies of a
signal [1][2].

`scheduleStringEnsembleVoice()` models this directly and literally: it
calls the UNCHANGED `scheduleBowedStringVoice()` `voiceCount` times (4 by
default), each with a different small per-cents detune
(`detuneCentsPerVoice`, e.g. `[-9, -3, 4, 10]`), summed through a shared
gain node scaled by `1/sqrt(voiceCount)` -- the standard decorrelated-sum
loudness compensation (N incoherent, equal-amplitude sources sum to
`sqrt(N)` times one source's own amplitude, not `N` times, so without this
scaling a 4-voice ensemble would simply be 4x louder rather than 4x
"fuller"). String Ensemble 2 uses a darker (`VIOLA_PROFILE`-based) section
with a slightly wider detune spread, the lower/warmer character most GM
soundbanks give their paired "2" patch.

## 2. Synth Strings 1/2, GM 50-51: electronic analog-synth pad

Unlike String Ensemble (an emulation of an ACOUSTIC section), "Synth
Strings" is itself an electronic instrument patch -- the SAME subtractive
VCO/VCF/VCA architecture `subtractive-synth-voice.ts` implements for the
synth-bass patches in `bass-extended-voices.ts`, just with a slow
attack/release pad envelope and a gentler, lower-resonance, less-swept
filter instead of a plucky bass-transient shape [3][4]. This is what gives
a classic analog string-synth pad its smooth, washy character rather than a
bass patch's percussive pluck -- same oscillator/filter building blocks,
completely different envelope shaping.

## 3. Choir Aahs / Voice Oohs, GM 52-53: vowel-formant synthesis

The SOURCE-FILTER model of human voice production [5]: vocal-fold
vibration produces a buzzy, harmonically-rich glottal pulse train (here
approximated by a sawtooth oscillator, the same already-harmonically-rich
source `subtractive-synth-voice.ts` uses), which the vocal tract then
shapes into resonant peaks called FORMANTS -- specific frequency bands
(F1, F2, F3, ...) that the ear uses to identify which vowel is being sung.
Peterson & Barney's classic 1952 acoustic-phonetics measurements [6] are
the canonical source for real, measured formant frequencies; this
prototype models exactly two of their vowels as three parallel bandpass
filters at F1/F2/F3, fed from the same sawtooth source and summed:

- **Choir Aahs** -- "ah" (/ɑ/, as in "father"): F1 ≈ 730Hz, F2 ≈ 1090Hz,
  F3 ≈ 2440Hz [6] (commonly-republished adult-voice average values, e.g.
  in Ladefoged's phonetics textbooks).
- **Voice Oohs** -- "oo" (/u/, as in "boot"): F1 ≈ 300Hz, F2 ≈ 870Hz,
  F3 ≈ 2240Hz [6] -- a much lower F1/F2 than "ah", the real acoustic
  signature of a close, back, rounded vowel.

A slow attack/release envelope (`scheduleVocalFormantVoice()`'s
`attackSeconds`/`releaseSeconds`) models a choir's characteristic swell,
distinct from any plucked/struck voice's instant attack.

## 4. Synth Voice, GM 54: a deliberately electronic variant

GM's "Synth Voice" is meant to sound deliberately ROBOTIC/electronic -- a
vocoder-through-a-synth aesthetic [7], not a natural sung vowel. This
prototype encodes that distinction by NOT reusing the fixed natural-vowel
formant bands from section 3: a square-wave source (more buzzed, less
"breathy" than the choir's sawtooth) drives a SINGLE resonant bandpass
filter that SWEEPS across a formant-ish frequency range during the note,
loosely suggesting a vocoder analysis band sliding rather than a fixed
natural vowel shape -- intentionally more synthetic and swept than
`choirAahsVoice`/`voiceOohsVoice`. Dudley's 1939 paper is the foundational
reference for the vocoder concept this aesthetic descends from [7]; this
prototype is explicitly a simplified, lo-fi nod to that idea (one swept
resonant filter), not a real channel vocoder/linear-prediction
implementation.

## 5. Orchestra Hit, GM 55: a layered sforzando burst

A real GM "Orchestra Hit" sample is a short, sampled, full-orchestra
sforzando stab -- not a lead/pad sound at all. Rather than invent a new
synthesis model, this models the real MUSICAL EVENT a sforzando hit
actually is: several sections of a real orchestra playing one single, loud,
very short note together [8]. `orchestraHitVoice` composes voices this
package has ALREADY built -- `scheduleBrassVoice()` (the existing brass-
section profile), `scheduleBowedStringVoice()` (violin + cello an octave
apart, for width), and `scheduleTimpaniVoice()` (the percussive low-end
thwack, `strings-tail-voices.ts`) -- each given a deliberately SHORT
(120ms) note duration so their OWN existing note-off-triggered release
envelope produces the hit's fast decay: exactly the same envelope machinery
each model already has for a sustained note, just triggered briefly. This
is a direct, literal reuse of the three other research-grounded models in
this task rather than a separate invented synthesis technique.

## 6. What this prototype does not do

- **No measured ensemble-detuning spread** -- `detuneCentsPerVoice` values
  are a reasonable representative spread (a few cents to ~13 cents), not
  measured from a specific real orchestral section's actual pitch scatter.
- **No coarticulation/dynamic-formant modeling** for the choir voices --
  each patch uses ONE fixed vowel's formants for the whole note; real sung
  vowels (and certainly full words) involve formants that move over time.
- **No real channel-vocoder/LPC implementation** for Synth Voice -- a
  single swept resonant filter is a deliberately simplified stand-in for
  the vocoder aesthetic, not a faithful vocoder reimplementation.
- **No measured Orchestra Hit envelope/level** -- the 120ms hit duration
  and per-section level scaling are this prototype's own reasonable
  choice, not measured against a specific real Orchestra Hit sample.

## References

[1] General "chorus effect" / ensemble-detuning literature: the well-
    documented perceptual result that multiple slightly-detuned,
    decorrelated copies of a tone produce a fuller, "chorused" sound than
    a single tone -- the explicit design premise behind analog chorus
    pedals and electromechanical "string ensemble" keyboard effects units.

[2] Historical "string machine"/"ensemble" synthesizer keyboards (e.g. the
    Solina String Ensemble, ARP Solina) -- commercial instruments built
    specifically to emulate the acoustic string-section chorus effect
    electronically.

[3] Moog, R. A., "Voltage-Controlled Electronic Music Modules," *Journal of
    the Audio Engineering Society*, 13(3), 200-206, 1965 -- the
    foundational VCO/VCF/VCA subtractive-synthesis architecture shared with
    `bass-extended-research.md`.

[4] Vail, M., *The Synthesizer*, 2nd ed., Oxford University Press, 2014 --
    classic analog pad/string-synth patch design conventions (slow
    attack, gentle filter, long release).

[5] Fant, G., *Acoustic Theory of Speech Production*, Mouton, 1960 -- the
    foundational source-filter model of speech/voice production this
    file's vocal-formant synthesis is grounded in.

[6] Peterson, G. E. & Barney, H. L., "Control Methods Used in a Study of
    the Vowels," *Journal of the Acoustical Society of America*, 24(2),
    175-184, 1952 -- the classic measured English-vowel formant-frequency
    study this file's `CHOIR_AAHS_PROFILE`/`VOICE_OOHS_PROFILE` formant
    values are drawn from.

[7] Dudley, H., "Remaking Speech," *Journal of the Acoustical Society of
    America*, 11(2), 169-177, 1939 -- the original vocoder paper; cited
    here for the electronic-voice aesthetic `synthVoiceVoice` is a
    simplified nod to.

[8] General orchestration background on the sforzando "hit" as a real,
    physically-composed musical event (multiple sections playing together,
    loud and short), consistent with standard orchestration texts (e.g.
    Adler, *The Study of Orchestration*, cited in `strings-tail-research.md`).
