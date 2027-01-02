# Piano acoustics research: pedals, hammer velocity, and register

**Status:** research + a small opt-in prototype (`src/piano-acoustic-voice.ts`). This
is background for improving `engine.ts`'s synthesis, not a rewrite of it. Every
physical claim below is sourced; see the reference list at the end.

## Why this document exists

The project owner's complaint about Forgotten Staves' piano-MIDI playback was
specific: *"notes sound like they stop abruptly, but on a real piano the note
still sounds unless you press a foot pedal to stop it, or another foot pedal
can sustain it longer."* `engine.ts` currently gives every note a fixed
`MIN_RELEASE_SECONDS = 0.03` exponential decay starting at the note's own
note-off time, regardless of anything else happening on the channel
(`src/engine.ts:62-111`). That's a MIDI-sequencer behavior, not a piano
behavior: on a real piano, what ends a string's vibration is damping, and
damping is controlled by the key *and* by the sustain pedal — not by a fixed
release envelope tied only to note-off. This doc covers the four things the
task called out — the three pedals, hammer-velocity timbre, and
register-dependent string/hammer behavior — and maps each onto a concrete
Web Audio / MIDI design.

## 1. What `@avioweave/midi-player` already parses

Before assuming nothing existed, the parser was checked directly
(`src/midi-parser.ts`, `src/types.ts`):

- **CC66 (sostenuto) and CC67 (soft pedal) are already parsed**, but only as
  a *static snapshot* of the controller's value at the exact tick of each
  note-on (`midi-parser.ts:474-475`, stored on `NoteEvent.sostenuto` /
  `NoteEvent.softPedal`). **Neither value is read anywhere in `engine.ts`** —
  they're captured but never affect synthesis today.
- **CC64 (sustain/damper) is not parsed into a dedicated field at all.**
  However, `parseMidiFile()` already records *every* control-change event,
  CC64 included, with full timing, in `ParsedSong.infoEvents`
  (`midi-parser.ts:508-516`: `{ type: 'controlChange', channel, controller,
  value, start }` for every CC, in seconds, independent of any note). That
  means the raw data needed to know "is the pedal down right now, and when
  does it come back up" already exists in the public `ParsedSong` shape —
  nothing in the parser needs to change to build pedal-aware playback; the
  gap is entirely in `engine.ts` never consulting it. The prototype in this
  PR uses `ParsedSong.infoEvents` directly instead of touching the parser.

## 2. The three pedals: what each physically does

### 2.1 Damper / sustain pedal (right pedal, MIDI CC64)

Every note on a piano has its own felt damper resting on the string(s) that
normally stops the string the instant the key is released. The right pedal
lifts **all** dampers simultaneously off **all** strings, so every string
that's already vibrating (or set vibrating while the pedal is down) keeps
ringing *regardless of whether its key is still held* — and, because the
strings are now undamped, they also pick up **sympathetic vibration** from
other strings via the shared bridge/soundboard [4][7]. The note only stops
when the pedal itself is released (dampers drop back) or the string's energy
has fully decayed. This is precisely the behavior the owner described, and it
is *not* tied to note-off at all — it's tied to the pedal's own down/up
events.

MIDI models this with **CC64**: values 0–63 = pedal up (dampers normal,
note-off stops the note as usual), 64–127 = pedal down (dampers lifted,
note-off does *not* stop the note) [8][9]. Because the controller is
channel-scoped and time-stamped independently of any note-on/note-off pair,
the correct playback rule is: **a note's effective "engine should start
releasing now" time is `max(noteOffTime, pedalDownAtNoteOff ?
nextPedalUpTimeAfter(noteOffTime) : noteOffTime)`**, not just `noteOffTime`.
This is what `resolveSustainReleaseTime()` in the prototype implements.

### 2.2 Soft pedal / una corda (left pedal, MIDI CC67)

On a grand piano the left pedal does not just turn down the volume — it
physically shifts the entire keyboard/action sideways so each hammer strikes
**fewer of the strings** for notes that are normally double- or
triple-strung (typically 2-of-3 or 1-of-2), rather than striking with less
force [1][2][3]. The un-struck string(s) still resonate sympathetically
through the bridge, which both softens the attack and measurably changes the
*timbre* (duller, with the sustain/beating character altered because the
struck and sympathetic strings settle out of phase) — not a pure gain
reduction [3]. (Upright pianos fake this differently — moving the hammers
closer to the strings to shorten their swing — but the net perceptual effect
reported in the literature is the same: softer *and* duller, not just
quieter [2].)

MIDI maps this to **CC67** (0–63 off / 64–127 on, same switch convention as
CC64) [8][9]. For a synthesis design this means una corda should reduce a
struck note's *high-harmonic content and a loudness trim together*, never
loudness alone — a single linear gain multiplier on soft-pedal is a
mis-model.

### 2.3 Sostenuto pedal (middle pedal on grands, MIDI CC66)

The middle pedal on a true grand-piano action raises the dampers **only for
the notes whose keys are already held down at the moment the pedal is
pressed**; any note played afterward (even while the pedal stays down) damps
normally on its own note-off [2][9]. This is the standard technique for
holding a bass note or chord while playing staccato over it elsewhere on the
keyboard. (Cheaper upright "middle pedals" are commonly just a practice mute
or a bass-only sustain, not true sostenuto, but the MIDI controller models
the grand-piano behavior [9].)

MIDI maps this to **CC66**. Functionally it is the *same* per-note damper
mechanism as CC64, except its "latched" set of affected notes is captured
once at press-time (the notes already down) instead of applying to every
note for as long as it's held. A correct implementation needs a per-note
latch check at the moment CC66 transitions to "on," not a continuously
polled flag.

## 3. Hammer velocity: loudness *and* timbre, not just loudness

It's well established in the piano-acoustics literature that velocity
changes more than amplitude. N. Fletcher (UNSW) summarizes the mechanism
directly: *"the felt in a piano hammer is graded in density within the
hammer, with denser felt in the interior, so that the effective elastic
compliance of the hammer is reduced when the exciting stroke is vigorous.
This, in turn, reduces the length of time the hammer spends in contact with
the string, and so affects the tone, a vigorous keystroke giving a brighter
as well as louder sound"* [5]. Shorter hammer-string contact time excites
more energy at higher partials (a shorter pulse has a broader,
higher-frequency spectrum), which is the acoustic reason louder piano notes
sound *brighter*, not just louder.

This is backed by direct measurement: Askenfelt & Jansson's hammer/string
studies found that *how* a key is struck (legato vs. staccato finger motion
at the *same* hammer velocity) makes only a marginal difference to the
string spectrum, but raising the **dynamic level** (hammer velocity itself)
produces a large, systematic spectral-envelope shift — "5 dB at the lowest
partials, increasing to 12 dB at 5 kHz" between a mezzo-forte and forte
strike of the same note [6]. In other words: velocity is overwhelmingly a
*timbre* control in real piano acoustics, and only secondarily a pure-gain
control — the opposite of `engine.ts`'s current model, where
`velocityScale` only multiplies gain (`engine.ts:102-104`) and the
oscillator's waveform/harmonic content never changes.

**Design implication:** a velocity-aware synth voice should scale the
amplitude of upper harmonics *faster* than the fundamental as velocity rises
(a "brightness" coefficient driven by velocity, not just a gain multiplier).
The prototype's `velocityToBrightness()` does this.

### 3.1 The hammer-strike excitation itself: why it must be LOWPASS, not highpass

The user complaint that triggered this section: *"that hammer sound -
nothing like the real thing."* The original prototype modeled the
hammer-strike transient as a short burst of white noise run through a
**highpass** filter (cutoff 1.8-6.3kHz, rising with velocity) -- audible as
a bright, separate "tick" layered on top of the note, not a felt thud. That
is backwards relative to the acoustics literature, for two separable
reasons:

**(a) Felt is a mechanical lowpass on the excitation, not a highpass.**
Fletcher & Rossing's standard treatment (*The Physics of Musical
Instruments*, 2nd ed., Springer, 1998, the piano chapter) and Fletcher's own
review [5][7] describe the hammer-string interaction as a brief force pulse
whose *duration* (not its high-frequency content) is what the felt controls:
harder felt compression under a vigorous strike shortens contact time, and
contact time sets a spectral cutoff above which partials are barely excited
-- not a cutoff below which they're removed. The felt never adds bright
high-frequency energy to the excitation; at most it changes how much of the
already-limited high end gets through as contact shortens.

**(b) The cutoff this contact time imposes is an order of magnitude lower
than the old implementation's range.** Askenfelt & Jansson's direct
measurement of hammer/string contact ("From touch to string vibrations.
III: String motion and spectra," *J. Acoust. Soc. Am.* 93, 2181-2196 (1993)
[6]) gives both the contact-time *values* and a concrete formula for the
resulting cutoff:

- Contact duration falls from **~3.1ms at C2** to **~0.6ms at C7** at a
  fixed dynamic level (i.e. shorter in the treble even before any velocity
  effect), and falls a further **~28-30%** from a soft to a hard strike of
  the *same* note (their measured middle-register values: ~2.5ms at piano
  down to ~1.8ms at forte).
- "A rough estimate of this cutoff frequency would be `fc ~= 1/tau`,
  irrespective of the actual time history of the interacting force" [6] --
  i.e. the spectral envelope the contact pulse imposes on the excited
  string rolls off above roughly the reciprocal of the contact time, in
  seconds.

Plugging the measured contact-time range into that formula gives a cutoff
band of roughly **150Hz (longest bass contact) to ~2.2kHz (shortest treble
contact)** -- nowhere near the old highpass implementation's 1.8-6.3kHz
"click" range, and on the *opposite* side of the spectrum (a ceiling on
excitable partials, not a floor). This is also the same principle digital
physical-modeling synthesis uses deliberately: Bank & Sujbert's nonlinear
commuted-synthesis piano [DAFX02] and Smith's "Force-Pulse Synthesis" at
CCRMA [14] both derive a short, LOWPASS-shaped force-pulse filter from
hammer velocity/contact time as the excitation driving a waveguide string
model -- never a separately-audible highpassed noise layer.

**What changed in `createHammerTransient()` (`src/piano-acoustic-voice.ts`)
to fix this, concretely:**

| | Old (pre-fix) | New |
|---|---|---|
| Filter type | highpass | **lowpass** |
| Cutoff | `1800 + brightness*4500` Hz (1.8-6.3kHz) | `1/contactSeconds`, clamped 120-4000Hz -- **~150Hz-2.2kHz** across the measured velocity/register range |
| What drives the cutoff | velocity directly | hammer-string **contact time** (seconds), itself driven by velocity and register, per Askenfelt & Jansson's measured C2/C4/C7 values and pp->ff shortening |
| Transient duration | fixed 20ms | `3 x contactSeconds`, clamped 4-12ms -- sized to sit inside, not past, the note's own 5ms attack ramp |
| Relative gain | full `PIANO_VOICE_LEVEL` scale | `x0.55` -- lower, so it reads as texture within the attack rather than a separate percussive layer |
| Velocity-driven brightness | preserved (higher velocity -> higher cutoff) | **preserved**, through the physically-correct mechanism (higher velocity -> shorter contact -> higher `1/contactSeconds`) |

`scripts/verify-hammer-spectrum.ts` renders both versions in isolation
through a real `OfflineAudioContext` (no full song, just the transient
alone) and measures the actual spectral centroid shift -- measured results
(see the script's own output for the authoritative numbers): the spectral
centroid at middle C moves from **~4.5-5.8kHz down to ~0.7-0.9kHz** (soft
and hard strikes respectively), and the fraction of the transient's energy
at or above 2kHz drops from **~94-100% to well under 1%** for bass/mid
notes (the hard treble case legitimately retains more energy above 2kHz
than bass/mid, because treble hammers are physically smaller/harder and so
have a shorter contact time/higher cutoff even under the corrected model --
but still far below the old implementation's ~99.8%).

## 4. Register: why bass, mid and treble notes need different oscillator designs

### 4.1 Stringing and hammer size differ by register

Piano construction is genuinely different across the 88 keys, not a uniform
scale-up [1][2][7]:

- **Bass:** one string per note in the lowest octave, often two in the rest
  of the bass, each a thick copper- or steel-wound string to add mass
  without adding stiffness; felt hammers are large and soft; natural decay
  is long (many seconds).
- **Tenor/mid:** generally three plain steel strings per note ("trichord"),
  medium hammers, medium decay.
- **Treble:** three thinner plain steel strings per note, smaller/harder
  hammers, and a much shorter natural decay because shorter, more tightly
  coupled strings dump their energy into the bridge faster.

The IOP/AIP literature on the una corda and sympathetic-string effects
explicitly discusses this 1/2/3-strings-per-note structure and how it
changes both the soft pedal's effect and general decay/beating behavior
[1][3].

### 4.2 Inharmonicity: real piano strings are not harmonic, and it varies by register

A real (stiff) string's partials are not at exact integer multiples of the
fundamental; they run progressively sharp. The standard model, going back to
Fletcher, Blackham & Stratton (1962) and H. Fletcher's 1964 analysis of
stiff strings, is:

```
f_n = n · f0 · sqrt(1 + B·n²)
```

where `n` is the partial number, `f0` the ideal fundamental, and `B` the
string's *inharmonicity coefficient* [10][11][12]. For a uniform round
string, `B = π³·E·d⁴ / (64·T·L²)` — i.e. `B` grows with the string's
stiffness/diameter and shrinks with the square of its length and with
tension [11]. Concretely: **short, stiff strings (treble) are more
inharmonic than long strings (bass) for a given diameter**, which is why
treble notes get their characteristic slightly "bell-like" shimmer [2][12];
bass strings are wound specifically to add mass/lower stiffness-per-length
and keep their `B` from being even larger than it would be as plain wire
[7][12]. Representative values in the literature run "about 10⁻⁴ in a
grand's tenor, and up to around 10⁻² near the top of the keyboard" [10].

This is also *why piano tuners stretch octaves*: because sharp upper
partials would otherwise beat against the next octave's fundamental, real
pianos are tuned with slightly expanded (stretched) octaves across their
range, an effect documented since Schuck & Young (1943) and explained
acoustically by Fletcher (1964) and later Fletcher & Rossing [7][12][13].

**Design implication:** a register-aware oscillator bank should (a) use
shorter natural-decay times for higher notes, (b) detune a small bank of
harmonic partials per note outward using the same `sqrt(1+B·n²)` formula
with a register-appropriate `B` (small for bass, larger for treble) instead
of perfect integer-multiple harmonics, and (c) model the physical
1/2/3-string count per register as a light unison-detune (a second/third
oscillator a few cents off pitch), which is also what produces the natural
piano "chorus"/beating timbre a single oscillator can't.

### 4.3 Real-world confirmation, informally (not an academic source)

Separately from the literature above, the project owner plays a **Roland
FP-30X** digital piano and has reported that its modeled sound audibly
changes character going up the keyboard — his own account is that this
reflects the real physics Roland's modeling is emulating changing on the
physically shorter, thinner high strings. That is a plain-language
description of exactly the register-dependent inharmonicity this section
covers (`B` rising from bass to treble). It's included here as a useful
independent real-world data point — a shipped consumer instrument's own
physical modeling audibly doing the same register-dependent thing this
doc derives from the academic literature — **not** as a citable acoustic
source in its own right; it doesn't replace or add precision to
[10][11][12] above, it just corroborates that the direction (more
inharmonic, more "shimmer"/bell-like character going up the keyboard) is
real and perceptible, not just a textbook abstraction. `getPianoRegisterProfile()`
in `src/piano-acoustic-voice.ts` implements this directionally, running
`B` from roughly `0.00015` in the bass register up to `0.0022` in the
treble register.

## 5. Mapping onto this package's design

| Real mechanism | MIDI message | Where it should live in this codebase |
|---|---|---|
| Damper/sustain pedal | CC64 | New: read `ParsedSong.infoEvents` for CC64 per channel; a note's actual release start = `max(noteOff, pedal-down-extends-to-next-pedal-up)`, independent of note-off. |
| Soft/una corda pedal | CC67 (already parsed onto `NoteEvent.softPedal`, currently unused in `engine.ts`) | Should scale *both* a gain trim and upper-harmonic gain down together, not gain alone. |
| Sostenuto pedal | CC66 (already parsed onto `NoteEvent.sostenuto`, currently unused in `engine.ts`) | Latch at CC66-on time: only notes already sounding at that instant get the sustain-until-pedal-up treatment; notes played after still damp on their own note-off. |
| Hammer velocity → timbre | note-on velocity | Drive a "brightness" coefficient (upper-partial gain) from velocity, in addition to the existing linear/clamped gain scale. |
| Register-dependent hammer/string | MIDI note number | Drive natural decay time, number of detuned unison oscillators, and per-partial inharmonic detuning from a bass/mid/treble profile keyed off note number. |

The prototype in `src/piano-acoustic-voice.ts` implements the CC64 sustain
path, register-dependent decay/harmonics/inharmonicity, and
velocity-to-brightness — see its own doc comments for specifics. **Sostenuto
(CC66) latch semantics and soft-pedal (CC67) timbral dimming are scoped out
of this prototype** (see "Follow-up work" below); they follow the same
`infoEvents`-driven pattern and are comparatively small additions once the
sustain-pedal plumbing exists.

## 6. What this prototype does *not* do (explicitly scoped out)

This is deliberately a small, additive proof of concept, not a finished
piano model:

- Only CC64 (damper/sustain) is wired into playback timing. CC66
  (sostenuto) and CC67 (soft pedal) are **not yet consulted** by the
  prototype voice, even though the parser already captures both onto every
  `NoteEvent` — that's the next, well-scoped piece of work.
- The register profile is a **3-bucket** (bass/mid/treble) approximation,
  not a per-key table for all 88 notes. A real design would want a lookup
  (or a small number of breakpoints/interpolation) keyed to the actual
  string-count transitions (1→2→3 strings) and hammer-size curve of a
  specific reference piano.
- The inharmonicity coefficients used per register are representative
  orders-of-magnitude from the literature [10], not measured from a real
  instrument; a production version should either measure a reference piano
  or adopt published per-note `B` tables from the inharmonicity-estimation
  literature (e.g. Rigaud/David/Daudet-style analysis, referenced from the
  Wikipedia inharmonicity article [11]).
- No soundboard/duplex-scale resonance modeling, no double-decay
  (two-stage string+soundboard) envelope — Fletcher & Rossing's "nonlinear
  physics" paper describes piano tone as having a genuine two-stage decay
  once multiple strings per note settle out of phase [7][12]; this
  prototype uses a single exponential release per note as a first
  approximation.
- No half-pedaling / continuous CC64 value modeling (0–63 is already
  "up" and 64–127 is already "down" per the MIDI spec switch convention
  used here [8][9]; partial/half-damper physical behavior is a further
  refinement beyond this prototype).

## References

1. Chabassier, J. et al., "Modelling the una-corda effect in pianos,"
   *J. Phys.: Conf. Ser.* 2909 012036, IOPscience.
   https://iopscience.iop.org/article/10.1088/1742-6596/2909/1/012036
2. "How does a piano work?", ABC Classic (explains soft/una corda and
   sostenuto pedal mechanics on grand vs. upright pianos).
   https://www.abc.net.au/listen/classic/read-and-watch/how-music-works/how-does-a-piano-work/11192076
3. "Sympathetic vibration in a piano," Proc. ICA 2019.
   https://pub.dega-akustik.de/ICA2019/data/articles/001474.pdf
4. UBC Phys341 course wiki, "Piano" (dampers, sustain pedal, sympathetic
   resonance via soundboard).
   https://wiki.ubc.ca/Course:Phys341_2020/Piano
5. Fletcher, N.H., "The nonlinear physics of musical instruments,"
   *Rep. Prog. Phys.* 62 (1999) 723–764, §11 "Hammered-string instruments"
   (hammer felt compliance, contact time, brighter-and-louder with velocity).
   https://newt.phys.unsw.edu.au/music/people/publications/Fletcher1999a.pdf
   (the same mechanism is restated concisely in Fletcher's 1992 nonlinear-acoustics
   survey: "a vigorous keystroke giving a brighter as well as louder sound" —
   https://newt.phys.unsw.edu.au/music/people/publications/Fletcher1992a.pdf)
6. Askenfelt, A. & Jansson, E.V., "From touch to string vibrations. III:
   String motion and spectra," *J. Acoust. Soc. Am.* 93, 2181–2196 (1993);
   and the companion STL-QPSR report "Measuring the motion of the piano
   hammer during string contact" (1991), which gives the measured 5–12 dB
   mezzo-forte-to-forte spectral-envelope shift cited above.
   https://pubs.aip.org/asa/jasa/article-abstract/93/4/2181/968459
   https://www.speech.kth.se/qpsr/1991/1991_32_4_019-034.pdf
7. Fletcher, N.H., "The nonlinear physics of musical instruments" (as above),
   on bass/treble construction differences, multiple stringing, and
   two-stage decay.
8. MIDI Association, "MIDI 1.0 Control Change Messages" (CC64 damper/sustain,
   CC65 portamento, CC66 sostenuto, CC67 soft pedal — switch convention
   ≤63 off / ≥64 on). https://midi.org/midi-1-0-control-change-messages
9. Roland XP-50 Control Change Chart (vendor implementation table
   corroborating CC64/66/67 assignments).
   http://cdn.roland.com/assets/media/pdf/Control_Change_Chart.pdf
10. fernhartlabs.com, "How far octaves are stretched" (accessible restatement
    of Fletcher's 1964 stiff-string partial formula and representative `B`
    magnitudes by register). https://fernhartlabs.com/guides/piano-stretch-tuning
11. Wikipedia, "Inharmonicity" (stiff-string partial formula, `B`
    derivation, and pointer to modern per-note inharmonicity-estimation
    methods). https://wikipedia.org/wiki/Inharmonicity
12. Fletcher, H., Blackham, E.D. & Stratton, R., "Quality of Piano Tones,"
    *J. Acoust. Soc. Am.* 34, 749 (1962) — origin of the `f_n = n·f0·sqrt(1+B·n²)`
    stiff-string partial model, as reproduced in Fletcher & Rossing,
    *The Physics of Musical Instruments*, 2nd ed., Springer, 1998 (the
    standard textbook reference for the whole field; cited throughout the
    papers above).
13. Fletcher, N.H., "Normal Vibration Frequencies of a Stiff Piano String,"
    *J. Acoust. Soc. Am.* 36, 203 (1964) (stretched-octave tuning curve
    figure reproduced from this analysis).
    https://newt.phys.unsw.edu.au/music/people/publications/Fletcher1973b.pdf
14. Smith, J.O. III, "Force-Pulse Synthesis," in *Physical Audio Signal
    Processing*, CCRMA, Stanford (online book section deriving a short,
    lowpass-shaped digital filter impulse response from hammer-string
    collision velocity -- the same "short excitation filter sets string
    spectrum" principle section 3.1 above applies to the noise-transient
    redesign, from the commuted-synthesis physical-modeling literature
    rather than an additive/sample approach).
    https://ccrma.stanford.edu/~jos/smithbook/Force_Pulse_Synthesis.html
15. Bank, B. & Sujbert, L., "On the Nonlinear Commuted Synthesis of the
    Piano," *Proc. DAFX-02* (2002) -- nonlinear hammer force-pulse model
    (sharp attack, exponential decay, low-order lowpass filter design from
    the force signal) feeding a digital-waveguide string, corroborating
    that a real hammer excitation is modeled as a band-limited pulse, not
    a separate bright noise burst.
    https://dafx.de/paper-archive/2002/DAFX02_Bank_Sujbert_piano_synthesis.pdf
