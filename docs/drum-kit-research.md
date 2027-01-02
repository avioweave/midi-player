# GM drum-kit acoustics research: membranes, metal, and percussion toys

**Status:** research + a small opt-in prototype (`src/drum-kit-voice.ts`). This is
background for replacing `sample-bank.ts`'s `DRUM_WAVEFORM_DEFS` single-oscillator
drum fallback, not a rewrite of the engine. Every physical claim below is sourced;
see the reference list at the end.

## Why this document exists

`sample-bank.ts`'s current drum fallback (`DRUM_WAVEFORM_DEFS`) gives every GM
percussion note exactly one oscillator -- a closed hi-hat is a square wave at
820Hz, a crash cymbal is a sawtooth at 420Hz, a kick/snare both fall back to
that same cymbal or to the tambourine entry via `DRUM_FALLBACK_MAP`
(`src/sample-bank.ts:49-68`). That's not what a real drum kit is physically:
drums are membranes, cymbals/hi-hats are thin metal plates, and a single
oscillator -- harmonic by definition -- cannot represent either. This doc
covers the physical acoustics of each GM drum-kit family and maps each onto a
concrete, cheap Web Audio design, implemented prototype-style in
`src/drum-kit-voice.ts`.

## 1. What makes a drum sound different from an oscillator

A vibrating string (what every melodic oscillator approximates) is a
one-dimensional system: its natural modes are at integer multiples of a
fundamental, which is exactly what gives it a clear musical pitch. A struck
membrane (drumhead) is a two-dimensional system clamped around its
circular rim, and its natural modes are governed by the two-dimensional wave
equation in polar coordinates -- solutions are Bessel functions, and the
modes land at the *zeros* of those Bessel functions, which are not evenly
spaced and are not simple-integer ratios of each other [1][2][3]. A thin
cymbal/hi-hat plate is a different two-dimensional system again (a free,
unclamped plate rather than a clamped membrane) with its own dense,
non-integer mode spacing, further complicated by the plate's own
nonlinear/turbulent high-frequency behavior once struck hard [9][10]. Neither
has "a pitch" the way a string does -- this is precisely why real drums
sound percussive/thuddy rather than tonal, and it's the reason a bank of
*inharmonic* partials (not a harmonic series, and not a single oscillator) is
the physically-motivated cheap model for both families.

## 2. Membrane instruments: kick, snare, toms

### 2.1 Circular-membrane mode ratios (the Bessel-zero table)

For an ideal, uniform, clamped-edge circular membrane, mode (d,c) -- d nodal
diameters, c nodal circles including the rim -- has frequency proportional to
the c-th zero of the Bessel function of order d. Normalized to the lowest
mode, (0,1), the first six modes land at:

| Mode (d,c) | Bessel zero | Frequency ratio |
|---|---|---|
| (0,1) | 2.4048 | 1.000 |
| (1,1) | 3.8317 | 1.594 |
| (2,1) | 5.1356 | 2.136 |
| (0,2) | 5.5201 | 2.296 |
| (3,1) | 6.3802 | 2.653 |
| (1,2) | 7.0156 | 2.918 |

This table is the standard result reproduced across the acoustics
literature: Fletcher & Rossing's *The Physics of Musical Instruments* (2nd
ed., Springer, 1998) devotes its "Two-Dimensional Systems: Membranes,
Plates, and Shells" chapter to deriving it [1][2]; Daniel Russell's (Penn
State, Graduate Program in Acoustics) widely-cited "Vibrational Mode Shapes
of a Circular Membrane" page gives the same ratios with animated mode shapes
and explicitly notes each mode's relative radiation efficiency/decay rate
[3]. None of these ratios are integers (except the trivial 1.000 reference
mode itself), which is the acoustic reason a drum has no single pitch the
way a plucked string does.

**Design implication, `MEMBRANE_MODE_RATIOS`/`MEMBRANE_MODE_GAINS` in
`src/drum-kit-voice.ts`:** every membrane voice (kick/snare/tom) is a bank
of 6 sine-wave partials at exactly these ratios against a per-note
fundamental, with decreasing relative gain per mode (representative, not
measured -- modeled after Russell's qualitative note that higher modes
radiate sound more slowly/weakly [3]) rather than a single oscillator or a
harmonic stack.

### 2.2 The kick/bass drum: the pitch-drop

A struck membrane's tension rises sharply at the instant of the strike
(the displaced membrane's surface area increases slightly, and since tension
resists stretching, the effective restoring tension goes up with roughly the
square of the displacement) and relaxes back to its rest tension as the
vibration's amplitude decays. Because every mode's frequency scales with
`sqrt(tension)`, this produces an audible downward pitch sweep immediately
after the strike -- a real, well-documented, non-apocryphal effect, not a
synth-only trick [4]. Gordon Reid's *Sound On Sound* "Synth Secrets:
Synthesizing Drums — The Bass Drum" walks through the mechanism directly:
*"the pitch of every mode will be higher at the start of the sound... and
will drop as the amplitude of the vibration decays... the pitch of a typical
kick drum can shift by a couple of semitones from start to finish"* [4]. The
companion "Practical Bass Drum Synthesis" article confirms this is exactly
how the classic analog drum machines (Roland TR-808/909) synthesize their
kick: a VCO (or, on the 909, a waveshaped sawtooth) swept in pitch by a fast
decay envelope, plus a short noise/click burst for the beater attack
[5][4].

**Design implication, `pitchDropStartMultiplier`/`pitchDropSeconds` on
`MembraneModelDefinition` (notes 35/36):** every partial in the kick's
membrane bank starts at `fundamentalHz * pitchDropStartMultiplier` (sweeping
from roughly double the resting fundamental) and decays exponentially down
to `fundamentalHz` over ~90ms, via `AudioParam.exponentialRampToValueAtTime`
-- the same mechanism real analog kick patches use, applied uniformly across
the whole partial bank so the cluster drops together rather than just the
fundamental. A short lowpass noise burst (the same technique
`piano-acoustic-voice.ts`'s `createHammerTransient()` already uses for its
hammer-strike transient) layers in the beater-attack click.

### 2.3 The snare: membrane tone PLUS snare-wire noise

A military/kit snare drum has two heads; a set of wire or gut snares is
stretched across the lower (snare) head. Fletcher's own summary of the
mechanism: *"For light strokes on the upper head, the snares remain in
contact with the lower head and simply reduce its motion. For heavy blows,
however, the lower head lifts off the snares and then recontacts them once
in each cycle, the impact of the snares on the head generating a wealth of
high-frequency oscillations and a characteristic unpitched buzz or rattle
sound"* [6]. A physics-teaching resource on this exact topic puts the
audible consequence plainly: *"What changes in the sound of the snare drum
when the snares are moved away from the lower membrane? ... The dry,
'metallic' colour disappears: the snares ... add broadband noise rich in
high frequencies"* [7] -- i.e. the broadband noise, not the membrane tone
alone, is what makes a snare sound like a snare rather than a tom.

**Design implication, `snareNoise` on `MembraneModelDefinition` (notes
38/40):** the snare's membrane partial bank (same Bessel-ratio technique as
any other membrane voice) is layered with a short, **highpass**-filtered
noise burst (the snare wires' broadband buzz) whose relative gain is set
*higher* than the strike transient's -- matching the literature's framing of
the noise as the dominant/defining component, not a minor texture (see
`tests/drum-kit-voice.test.ts`'s explicit assertion that
`snareNoise.relativeGain > strikeTransient.relativeGain` for both snare
notes).

### 2.4 Toms: pitched membrane tones, no snare wires, longer ring

Toms are single- or double-headed drums with no snare mechanism, so they
keep the membrane partial bank but drop the snare-wire noise layer entirely;
Fletcher & Rossing's "Tom-Toms" section (ch. 18.11) and general membrane
decay discussion support both points: a tom's sound is essentially a
damped membrane tone, and (absent the snare's extra damping/noise coupling)
it rings measurably longer than a snare of similar size [1][2].

**Design implication:** every tom note in `DRUM_MODEL_DEFS` (41/43/45/47/48/
50) uses the membrane model with no `snareNoise`, a longer `decaySeconds`
than either snare note, and no pitch-drop sweep (toms don't exhibit the
large, loosely-loaded bass-drum-style tension release the same way a kick
does), with `fundamentalHz` rising from the low floor tom up to the high
tom -- verified directly in `tests/drum-kit-voice.test.ts`.

## 3. Hi-hats and cymbals: the classic inharmonic-oscillator-cluster technique

Real cymbals and hi-hats are thin metal plates whose vibrational spectrum is
dense and genuinely inharmonic -- unlike a membrane's Bessel-zero spacing,
there's no single clean closed-form mode table, but the *qualitative*
result (many closely-spaced, non-integer-ratio partials) is the same kind of
physics, and it's exactly the problem early analog drum machines solved with
a well-documented cheap trick rather than true physical modeling.

### 3.1 The six-oscillator technique (TR-808/909-era)

Gordon Reid's *Sound On Sound* "Synth Secrets" series devotes multiple
installments to this, archived at [8]: the Roland TR-808's hi-hat/cymbal
circuit drives six square-wave oscillators tuned to intentionally
non-integer-ratio frequencies, mixes them, and runs the mix through
bandpass/highpass filtering with separate envelopes for the closed hat, open
hat, and cymbal outputs -- *"the initial sound generator comprises six
square-wave oscillators tuned enharmonically"* [8]. The same article notes
Korg's competing approach (modulated square-wave oscillator pairs) as an
alternative way to reach the same "authentic metallic timbre" goal, and
explicitly generalizes the technique beyond the 808 itself: *"therein lies
the secret to affordably synthesizing all manner of metallic percussion...
cymbals, small cymbals, Eastern cymbals, rides, crashes, hi-hats, the finger
cymbals in tambourines"* [8]. A companion deep-dive on the 808 circuit
itself corroborates the oscillator count and approximate (measured, not
idealized) ratios, and confirms the same oscillator bank feeds the closed
hat, open hat, and cymbal outputs, differing only in the envelope/VCA
applied afterward [9].

**Design implication, `METAL_CLUSTER_RATIOS` in `src/drum-kit-voice.ts`:** a
single 6-ratio, non-integer cluster (`[1, 1.342, 1.478, 1.79, 2.024,
2.254]` -- deliberately avoiding any simple integer ratio, representative of
the cited circuits' own measured/approximate ratios, not a literal
reproduction of any one drum machine's exact trimpot values) is shared by
every `MetalModelDefinition` voice (closed/open/pedal hi-hat, every cymbal
note), run through square- or sawtooth-wave oscillators (harmonically rich
sources, so the *cluster's* inharmonic spacing -- not the waveform -- is
what produces the metallic texture) and a shared highpass filter, exactly
the 808/909 circuit topology [8][9].

### 3.2 Closed vs. open hi-hat vs. cymbal: decay time is the main knob

The same Sound On Sound source states this directly for the 808 circuit:
*"The cymbal has an adjustable decay from approximately 350 to 1200
milliseconds... The closed hat has a fixed decay time [much shorter]... The
808's hi-hat and cymbal circuit uses a single [oscillator bank]... After
bandpass filtering, the signal branches into separate envelope generators
and VCAs, one for each [of closed hat/open hat/cymbal]"* [9]. In other
words: the underlying inharmonic spectrum is identical across closed hat,
open hat, and cymbal -- only the amplitude envelope (decay time, mainly)
differs, which is both physically reasonable (damping a cymbal/hi-hat with
the foot or letting it ring doesn't change *which* partials are present,
only how long they last) and cheap to implement.

**Design implication:** `DRUM_MODEL_DEFS`' closed hi-hat (42), open hi-hat
(46), and pedal hi-hat (44) all reuse `METAL_CLUSTER_RATIOS`
(`tests/drum-kit-voice.test.ts` asserts `open.partialRatios ===
closed.partialRatios`) and differ mainly in `decaySeconds` (closed 70ms,
open 850ms, pedal 50ms plus an extra lowpassed "chick" thud the other two
variants don't have -- a foot-closed hi-hat's characteristic extra
low-frequency thump from the pedal mechanism itself, distinct from the metal
cluster). Crash/ride/china/splash cymbals (49/51/52/53/55/57/59) use the
same cluster at a lower `baseHz` with a wider highpass (more of the
spectrum passes, for a denser, more complex sound than a hi-hat) and a much
longer decay (1.2-2.6s), with the ride (51/53/59) explicitly tuned to ring
longer than the crash (49/52/55/57) -- the standard, audibly obvious
crash-vs-ride distinction every real drum kit has.

## 4. Percussion toys: simpler noise-burst/wood-body models (lower priority)

The GM percussion map's remaining "toy" voices (tambourine, cabasa, maracas,
cowbell, agogo, claves, woodblock, guiro, vibraslap, triangle, cuica) are a
much more heterogeneous family acoustically, and per the task's own
prioritization are modeled more simply:

- **Tambourine (54):** a drumhead (occasionally) plus a ring of small metal
  jingles; modeled here as a highpass noise burst (the jingles' broadband
  shimmer) plus a small 2-oscillator metallic cluster (same inharmonic-ratio
  idea as the hi-hat/cymbal cluster, scaled down) for the jingle pitch
  character.
- **Cabasa/maracas (69/70):** bead-against-gourd/shell shaker noise, with no
  tonal component at all -- modeled as a short highpass noise burst only.
- **Cowbell (56) and agogo bells (67/68):** genuinely metallic, bell-like
  idiophones; Sound On Sound's companion "Synthesizing Bells" article notes
  that real bells (and small metal percussion generally) are not harmonic
  oscillators either, and that even a simple 2-oscillator non-integer-ratio
  pair captures much of their character cheaply [11] -- modeled here as a
  small metallic-partial pair (`metallicPartials`) over a short bandpass
  noise-burst body.
- **Claves/woodblock (75/76/77):** a solid wood body has no membrane and
  essentially no significant higher partial cluster -- physically closer to
  a single, very sharply damped resonance than to either the membrane or
  metal families -- modeled as a single short high-register
  sine/triangle burst (`WoodModelDefinition`).
- **Vibraslap (58) and guiro (73/74), cuica (78/79), triangle (80/81):** not
  independently modeled; mapped through `DRUM_KIT_FALLBACK_MAP` to the
  nearest acoustically-similar modeled note (vibraslap -> its own
  rattle-noise entry; guiro -> tambourine-type noise; cuica -> woodblock;
  triangle -> woodblock/metallic), the same nearest-neighbor fallback
  *idea* `sample-bank.ts`'s `resolveDrumWaveform()` already uses for
  unmodeled notes.

## 5. What this prototype does *not* do (explicitly scoped out)

This is deliberately a small, additive proof of concept, not a finished drum
machine:

- **Representative, not measured, numeric constants.** Every fundamental
  frequency, decay time, and relative gain is a reasonable order-of-magnitude
  choice for a "generic" drum kit, not a measurement of any specific real
  instrument or commercial sample library -- same caveat
  `docs/piano-acoustics-research.md` makes for its own register profiles.
- **No true plate/shell modal analysis for cymbals.** Real cymbal/hi-hat
  spectra are denser and more nonlinear (turbulent, amplitude-dependent mode
  coupling at higher strike velocities [10]) than six fixed oscillators can
  capture; this is the same simplification the original analog drum
  machines accepted, not a claim of acoustic equivalence to a measured
  cymbal.
- **No stereo/air-coupling/shell-resonance modeling.** Real kick/snare/tom
  shells, and the coupling between a drum's two heads through the enclosed
  air, measurably shape the sound (Fletcher & Rossing's whole "Drums"
  chapter is largely about exactly this coupling for kettle drums/bass
  drums) [1][2]; this prototype's membrane voices model only the
  (single-head) membrane partials plus a strike transient.
- **No round-robin/velocity-layer sample-style variation.** Every hit of the
  same note with the same velocity currently produces the same relative
  spectral shape (randomized only in the literal noise-burst buffer
  content); real kits (and good sample libraries) vary this hit to hit.
- **Percussion toys are comparatively under-modeled**, as the task itself
  prioritizes: several (vibraslap, guiro, cuica, triangle) have no dedicated
  model and fall back to a nearest-neighbor approximation rather than their
  own physically-specific synthesis.

## References

1. Fletcher, N.H. & Rossing, T.D., *The Physics of Musical Instruments*, 2nd
   ed., Springer, 1998, ch. 3 "Two-Dimensional Systems: Membranes, Plates,
   and Shells" (derivation of the clamped circular-membrane Bessel-mode
   frequency table).
   https://link.springer.com/book/10.1007/978-0-387-21603-4
2. Fletcher, N.H. & Rossing, T.D., *The Physics of Musical Instruments*, 2nd
   ed., Springer, 1998, ch. 18 "Drums" (kettledrums, bass drums, side
   drums/snare action §18.13, tom-toms §18.11, onset/decay of drum sound).
3. Russell, D.A. (Penn State Graduate Program in Acoustics), "Vibrational
   Mode Shapes of a Circular Membrane" (Bessel-zero mode-ratio table with
   animated mode shapes and per-mode radiation-efficiency/decay discussion).
   https://www.acs.psu.edu/drussell/demos/membranecircle/circle.html
   (index: https://www.acs.psu.edu/drussell/demos.html)
4. Reid, G., "Synth Secrets: Synthesizing Drums — The Bass Drum," *Sound On
   Sound*, 2002 (membrane-tension pitch-drop mechanism, frequency-content
   discussion, beater-click modeling).
   https://www.soundonsound.com/techniques/synthesizing-drums-bass-drum
5. Reid, G., "Practical Bass Drum Synthesis," *Sound On Sound*, 2002
   (concrete TR-909/TR-808-style VCO-pitch-envelope + noise-click kick patch
   designs).
   https://www.soundonsound.com/techniques/practical-bass-drum-synthesis
6. Fletcher, N.H., "The nonlinear physics of musical instruments," *Rep.
   Prog. Phys.* 62 (1999) 723-764 (snare-drum snare-wire contact/impact
   mechanism, cited already in docs/piano-acoustics-research.md reference
   [5] for its hammer-felt discussion; this doc cites its separate
   hammered-membrane/snare-drum passage).
   https://newt.phys.unsw.edu.au/music/people/publications/Fletcher1999a.pdf
7. "Rullante" (snare drum), Physics/Waves/Music teaching resource,
   Universita di Modena e Reggio Emilia (fisicaondemusica.unimore.it)
   (plain statement that removing the snares removes the broadband-noise
   "metallic" character, leaving only the membrane tone).
   https://fisicaondemusica.unimore.it/Rullante_en.html
8. Reid, G., "Synthesizing Bells" (includes the TR-808 six-oscillator
   enharmonic cymbal patch diagram and discussion, and the note generalizing
   the technique to "all manner of metallic percussion"), *Sound On Sound*,
   Synth Secrets series.
   https://soundonsound.com/techniques/synthesizing-bells
9. "808 Cymbal & Hi-Hat Synthesis," Baratatronix (practical walkthrough of
   the TR-808/606 six-square-oscillator cymbal/hi-hat circuit, its two
   bandpass filters, and the shared-oscillator-bank/separate-envelope
   architecture for closed hat/open hat/cymbal; cites and links the CCRMA
   physically-informed TR-808-cymbal ICMC paper for the underlying circuit
   analysis).
   https://baratatronix.com/blog/cascadia-808-cymbal-hi-hat-synthesis
10. Fletcher, N.H. & Rossing, T.D., *The Physics of Musical Instruments*,
    2nd ed., Springer, 1998, ch. 19 ("Percussion Instruments" generally) and
    the nonlinear-plate-vibration discussion elsewhere in Fletcher's work
    (amplitude-dependent mode coupling/turbulence in struck thin plates,
    relevant to why a fixed 6-oscillator cymbal model is a simplification,
    not an equivalence).
11. Reid, G., "Synthesizing Bells," *Sound On Sound* (small metallic
    idiophones generally: non-harmonic partial pairs/clusters as a cheap,
    representative model for bell-like percussion such as cowbells/agogo
    bells).
    https://soundonsound.com/techniques/synthesizing-bells
