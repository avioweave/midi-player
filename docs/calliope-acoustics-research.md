# Calliope acoustics research: a steam whistle, not a synth lead

**Status:** research + a small additive prototype (`src/calliope-voice.ts`), parallel to
`src/piano-acoustic-voice.ts`. GM program 80 ("Lead 3 (calliope)", 0-indexed) is currently
played by the flat single-oscillator fallback in `engine.ts`, like every other un-modeled
program. This document is the acoustic grounding for a dedicated voice; every numeric
constant below is a simplified, representative approximation of the cited sources, not a
measurement of a specific real calliope — see "What this prototype does not do."

## Why a calliope needs its own voice at all

GM names program 80 a "synth lead," and the flat-oscillator fallback treats it as exactly
that: one plain waveform, linear gain envelope, no register- or velocity-dependent timbre.
A real steam calliope is not a lead synth or even a normal wind/organ instrument — it is a
**pressure-driven whistle-pipe instrument**: a bank of fixed-pitch whistles, each sounded by
admitting high-pressure steam (or, on later/smaller instruments, compressed air) through a
valve into a flue-type pipe. Four things make it acoustically distinct enough to warrant a
dedicated model instead of the flat fallback:

1. The excitation mechanism is the same physical family as an organ flue pipe or a flute's
   embouchure (an **air-jet/edge-tone oscillator**), not a reed, but driven by violently
   higher pressure than a player's breath or an organ's bellows wind — "the steam whistle or
   calliope pipe" is explicitly named in the organ-acoustics literature as the most extreme
   case of a flue pipe's *wide-lip* family, and wide lips plus high pressure both push a flue
   pipe toward a louder, harsher, noisier tone than a normally-voiced organ pipe [1][2].
2. Calliopes are famously hard to play **dynamically** — steam-whistle historians and
   players describe volume as essentially not controllable by touch, because the valve is
   functionally open or shut; what varies is *which* notes sound, not how loud any one note
   is [4][6]. A synthesis model should therefore treat velocity mostly as a note-selection
   signal, only weakly as a gain/timbre control — the opposite of the piano model in
   `docs/piano-acoustics-research.md` section 3, where velocity is *primarily* a timbre
   control.
3. The attack is a **slow, noisy pressure-build chiff**, slower and noisier than a clean
   organ pipe's already-documented "chiff" transient, because steam pressure has to build in
   the pipe foot and valve before the jet stabilizes enough to drive the resonator — and the
   pitch **wavers** continuously while sounding, from steam-supply pressure and temperature
   fluctuations that have nothing to do with the player's control [2][4][5][6].
4. Harmonically it behaves like an organ flue pipe (an open or — per the steam-whistle
   construction literature — typically a one-end-closed/"stopped" resonant cavity, giving a
   full or an odd-dominant harmonic series respectively) but with substantially more
   broadband turbulent-jet noise mixed continuously into the tone than a well-voiced organ
   pipe, because the driving jet itself is operating at a much higher Reynolds number
   [2][3][7][8].

Each of these is expanded with its source below, followed by the concrete design mapped onto
`src/calliope-voice.ts`.

## 1. Excitation: an edge-tone/air-jet oscillator, not a reed

The standard organ-acoustics treatment (Fletcher & Rossing; Fletcher's own papers) models a
flue pipe's sound source as a planar air jet emerging from a narrow flue slit and impinging on
an edge (the "upper lip"); acoustic flow in the pipe mouth deflects the jet alternately inside
and outside the lip, generating the fluctuating pressure that drives the pipe's resonant modes
— a **jet-drive / edge-tone oscillator**, fundamentally different from a reed (clarinet-style)
or lip-reed generator [1][2][9][10]. This is exactly the mechanism HyperPhysics' "flow-controlled
valve" page describes for flutes and organ pipes, contrasted explicitly with reed instruments'
pressure-controlled valve behavior [11].

A steam whistle/calliope pipe uses the identical geometry — a steam jet through an orifice
(the "languid" gap) impinging on a sharp edge (the "arch") at the top of a resonant bell/bowl
— which is why the organ-literature source quoted in the introduction names the calliope pipe
directly as the extreme-wide-lip case of this same family, not a separate mechanism [1][12].
The only mechanical difference from a voiced organ pipe is what pressurizes the jet: player's
breath or bellows wind for an organ, a boiler's steam (or later, shop air) at far higher gauge
pressure for a calliope [2][4][12][13]. That pressure difference is the direct cause of
everything else in this document — louder, harsher, less controllable, and noisier than an
organ pipe built the "normal" way.

**Design implication:** model the fundamental tone as a band-limited, harmonically-rich
oscillator bank (the jet-drive process excites several pipe partials, not a pure sine), not a
clean single sine or a reed-style fixed-duty-cycle square wave.

## 2. Velocity mostly selects notes, not loudness — model it conservatively

Unlike a piano (hammer velocity is a genuine loudness *and* timbre control, per
`docs/piano-acoustics-research.md` §3) a steam calliope's playing technique gives the
performer almost no touch-sensitive control over an individual note's level. Contemporary
technical and historical accounts are explicit about this:

- A 2019 circus-history piece on the calliope states plainly: *"Historically, volume was not
  controllable as steam or air flow was either open or closed,"* and frames tuning/pitch
  variability — not loudness — as the instrument's defining quirk [4].
- Steam-whistle design literature (Ommundsen, writing for *Steamboating* magazine, reprinted
  by the Mono-tube technical archive) is focused entirely on getting a *given* whistle to
  "fully blow" (reach full, stable acoustic output) at a given pressure and slot width — the
  whole design problem is binary (does it sound at all, and at what pitch), not a continuous
  loudness curve a player can ride [5].
- Weisenberger's flue-pipe-acoustics paper (Citizens' Organ/Carousel Organ Association, COAA)
  derives that a flue pipe's acoustic output scales with roughly the **4th power** of cutup
  (mouth opening) and the square of blowing pressure for a *fixed* pipe [2] — i.e. loudness is
  a property of the pipe's own construction and its (typically fixed, valve-controlled) supply
  pressure, not something a note-by-note MIDI velocity value has a real physical analog for on
  the real instrument.

**Design implication:** a calliope voice should map velocity into a **narrow** gain band
(conservative, most of the range compressed near "full") rather than the wide, nearly-linear
range a plain oscillator or the piano model uses — reflecting that the real instrument's notes
"tend to play at similar loudness once the steam valve opens." `velocityToCalliopeGain()` in
the prototype implements this as a small bonus added to a high floor, not a multiplier spanning
a wide dynamic range.

## 3. Attack: a slow, noisy pressure-build chiff, plus continuous pitch wavering

### 3.1 Organ pipes already have a documented "chiff" — calliopes' is slower and noisier

Even a normally-voiced organ pipe has a well-studied non-instantaneous attack: Fletcher's
theoretical transient papers show the pipe's upper partials (especially the second mode)
frequently develop *faster* than the fundamental during onset, and that a sharply rising
("plosive") foot pressure produces the characteristic percussive "chiff" organists and
acousticians name directly by that word [3][9]. Castellengo's time-frequency analysis of flute
and organ-pipe transients confirms this: the steady-state harmonics are preceded by a brief
burst of noise and inharmonic partials, with terms like "chiff," "burst," "ping," and "spitz"
used in the literature for the same family of onset artifact [3].

A steam calliope's attack is the same underlying phenomenon (a rising foot/jet pressure
exciting upper partials disproportionately before the fundamental locks in) but slower and
markedly noisier, for two compounding reasons directly from the sources above: (a) the driving
pressure is a steam *valve* opening into a boiler-fed line, not a player's nearly-instant
breath or an organ's already-pressurized wind chest, so the foot pressure's own rise time is
longer and rougher; and (b) the jet itself, at calliope operating pressures, is turbulent
enough that its transient is inherently noisy rather than a clean pressure ramp (§4 below).
Fletcher's own transient-scaling paper explicitly notes that pipes of different fundamental
frequency behave differently under the same class of transient via a stated scaling law [9] —
supporting a register-dependent (here, simplified to fundamental-frequency-dependent) attack
duration rather than one fixed value for every pipe.

### 3.2 Pitch wavering is part of the instrument's character, not a defect to suppress

Multiple independent sources agree a calliope's pitch is inherently unstable in ways a
conventionally-voiced, steadily-blown organ pipe is not:

- The circus-history source again, directly: *"Steam heat further exacerbated the preciseness
  of the pitch as rapid temperature changes in the flow would cause slight expansion and
  subsequent contraction of the metals... Considering the impacts of external factors
  including weather, temperature, humidity, wind and location, the variance of pitch is
  considered less a detriment and more a trademark of the instrument"* [4].
- Ommundsen's whistle-design caution piece: *"the speed of sound is temperature-dependent,
  steam varies in dryness, and pitch cannot be guaranteed... the pitch of whistles blown on
  steam cannot be predicted from their pitch on air or vice versa through any simple formula"*
  — and documents measured frequency differences between steam and air blowing of the *same*
  whistle ranging from 5% to over 40% across a 14-whistle survey [5].
- The carousel/pipe-organ flue-acoustics paper separately notes that *operating pressure
  itself* changes a flue pipe's effective acoustic length and therefore its pitch, before any
  temperature effect is even considered [2].

**Design implication:** model both effects directly rather than treating either as an edge
case: (a) the note's attack includes an initial upward pitch *scoop* as pressure builds toward
the pipe's settled operating point (the same "steam scooping up into the pitch" effect the
`county-sim` steamboat calliope prototype already implements informally, see §6), slower and
less clean than an organ pipe's attack; and (b) a small continuous pitch wobble runs for the
whole sounding duration of every note — not an optional player-facing mistuning preset the way
the piano voice's `tuning-profile.ts` wobble is, because steam-pressure/temperature wavering is
an intrinsic, always-on property of this instrument family, not a chosen fault.

## 4. Harmonic content and broadband turbulent noise

### 4.1 Harmonic series: closed-/open-pipe flue-pipe physics

Standard flue-pipe acoustics give two harmonic-series outcomes depending on construction
(Fletcher & Rossing's organ-pipe chapter, restated concisely in the GGLS circus-steam-whistle
technical summary): an **open-ended** pipe (open at both the mouth/languid end and the far
end) speaks the **full harmonic series** (f, 2f, 3f, 4f, ...), while a pipe **closed/stopped**
at the far end and open only at the jet/edge end speaks only the **odd harmonics**
(f, 3f, 5f, 7f, ...) of a quarter-wavelength resonator [7][10]. Real single-note steam-whistle
bells are explicitly the closed-at-the-top, open-at-the-arch construction — the GGLS technical
summary states this directly when deriving whistle length from frequency: *"For the case of a
steam whistle, which is closed at one end (the top) and open at the other (at the arch), only
the odd harmonics will be present"* [7]. The same source notes relative harmonic amplitude is
shaped by how the jet impinges on the arch, and that overblowing a whistle makes the harmonics
predominate until it "screeches" — i.e. harmonic content is pressure-dependent, not fixed.

**Design implication:** model the calliope's partials as an odd-harmonic-dominant series
(1st, 3rd, 5th partials, decreasing gain), matching the documented single-note steam-whistle
construction, rather than the full integer series a generic organ-pipe or synth-lead model
might default to.

### 4.2 More broadband noise than a clean organ pipe, because the jet is more turbulent

Separately from the discrete harmonic tone, a calliope pipe mixes in substantially more
broadband noise than a well-voiced organ pipe at any point in the note (not just the attack).
Two supporting threads:

- Weisenberger's flue-pipe paper, discussing steam calliope and steam-whistle design directly,
  frames calliope/locomotive-whistle acoustic output and pressure requirements as an extreme
  point on the same flue-pipe design curve used for quiet organ voicing — i.e. the *same*
  physics pushed to an operating point (very high pressure, very wide lip/cutup) organ voicers
  deliberately avoid because it produces a harsher, noisier tone, not a cleaner louder one
  [2][12].
- Henrywood & Agarwal's aeroacoustic study of a whistling steam kettle — a different
  instrument, but the same physical regime (a high-pressure steam jet exciting a resonant
  cavity through an orifice) — characterizes the jet-driven "hole tone" mechanism and notes its
  behavior (and the balance between the driven discrete tone and broadband turbulent content)
  shifts with the jet's own flow regime (Reynolds/Strouhal number), not just the resonant
  cavity's geometry [8]. This corroborates, from fluid-dynamics measurement rather than organ
  literature, that a steam jet at calliope-like pressures is a genuinely noisier excitation
  source than the gentle, carefully-voiced air jet of an organ pipe.

**Design implication:** add a continuous (not just attack-transient) band-passed noise bed
under the harmonic tone, at a higher relative level than the piano voice's brief attack-only
hammer transient (`createHammerTransient()` in `piano-acoustic-voice.ts`), because a calliope's
noise is a steady-state feature of the turbulent jet, not a short percussive onset click.

## 5. Velocity → brightness: kept, but weaker than the piano model

The piano voice's `velocityToBrightness()` (stronger strikes excite more upper-partial energy)
has a loose physical analog here — harder-blown/higher-pressure flue pipes do shift more energy
into upper partials before "screeching" on overblow [2][7] — but because MIDI velocity on a
calliope note corresponds much more to "is the valve open" than to a continuously variable
blowing pressure (§2), the prototype ties brightness to velocity only weakly, mostly as a
secondary modifier on the noise-bed level rather than a primary timbre driver the way it is for
piano.

## 6. Prior, separate research already done for this project: the county-sim steamboat calliope

This user has already done real, separate research on a **steamboat calliope's pipe
range/scale** for the unrelated `county-sim` project (`~/dev/county-sim`,
`web/js/boats/calliope-audio.js`, `web/vendor/calliope-boat/tune.js`): a rank of **31 pipes**
on a **transposable diatonic major scale**, spanning roughly 4.4 octaves (`SPAN = HIGHEST_DEGREE
- LOWEST_DEGREE + 1` in `tune.js`, with `LOWEST_DEGREE = -7` and a 10-note-per-octave-plus-7
major-scale layout). That is a **pipe-count/range/scale-layout design decision** for a specific
physical rank of pipes in a different simulation, not an acoustic synthesis model — it says how
many pipes a particular rank has and which scale degrees they cover, not how one pipe's tone is
synthesized. It does not directly inform GM program 80's per-note synthesis here (a MIDI
calliope voice must play all 128 notes a `.mid` file sends it, not a fixed 31-pipe diatonic
rank), but two things from it are worth carrying over as corroboration, not substitution for
the citations above:

- `calliope-audio.js`'s existing synthesis prototype in that codebase independently arrived at
  "two detuned sawtooth oscillators with a pitch that scoops up into each note... and a puff of
  noise as the valve opens" — the same jet-drive-pitch-scoop-plus-noise-burst shape this
  document derives from the organ/whistle acoustics literature, built earlier for a different
  project from informal listening/design reasoning rather than cited sources. It's a useful
  sanity check that the design direction here isn't novel or unusual, but every *numeric*
  constant in `calliope-voice.ts` is independently derived for this package, not copied from
  that file.
- The GGLS source's real-physics odd-harmonic/closed-pipe point (§4.1) means a real steamboat
  calliope's 31-pipe rank, like this package's per-note synthesis, should in principle be
  closed/stopped pipes — consistent, not contradictory, with what's built here.

## 7. What this prototype does *not* do (explicitly scoped out)

- No per-note physical simulation of an actual resonant pipe length/bore (no waveguide/
  physical model) — this is an additive-oscillator-plus-noise approximation of the *spectral
  and envelope* shape the cited literature describes, the same level of fidelity the piano
  voice uses for strings.
- No boiler-pressure/steam-supply simulation shared across notes (e.g. pressure sag under
  many simultaneous pipes, as a real calliope's single boiler would show) — each note is
  synthesized independently, same scope boundary the piano voice draws around per-note
  synthesis vs. whole-instrument state.
- The odd-harmonic/closed-pipe choice (§4.1) is a representative default for "a steam
  whistle," not a measurement of a specific historical calliope; real surviving calliopes
  vary in pipe construction (open vs. stopped, scale, voicing) by maker and era.
- CC64/66/67 pedal-style articulation controls don't apply to this instrument family at all —
  a calliope has no sustain/soft/sostenuto pedal; MIDI note-off simply signals the steam valve
  closing, so (unlike the piano voice) there is no separate pedal-aware release-time model
  here.

## References

1. van Oost, H., "Secrets of the Organ Tone," *Mechanical Music Digest* archives, 1999.02.04.02
   — names the steam whistle/calliope pipe directly as the extreme wide-lip case of a flue
   organ pipe's family, discussing pipe mouth/lip/pressure effects on tone.
   https://mmdigest.com/archives/Digests/199902/1999.02.04.02.html
2. Weisenberger, R.J., "Flue Pipe Acoustics (The Physics behind the Sound of Flutes, Organ
   Pipes and Whistles)," Carousel Organ Association of America (COAA) technical archive —
   cutup/scale/pressure-to-acoustic-output relationships; explicit steam-calliope and
   toroidal-steam-whistle design discussion.
   https://coaa.us/index_archive/Issues_1_to_10/Flue%20Pipe%20Acoustics_Richard%20J%20Weisenberger_%20_7%20cutup%20pressure%20output%20very%20loud%20steam%20whistle%20Toroidal%20calliope%20.pdf
3. Castellengo, M., "Acoustical Analysis of Initial Transients in Flute Like Instruments" —
   time-frequency analysis of organ-pipe/recorder attack transients; the "chiff"/"burst"/
   "ping"/"spitz" terminology and summary of Fletcher's plosive/abrupt/slow transient classes.
   http://www.lam.jussieu.fr/Membres/Castellengo/publications/1999a1-Flute%20transients%20Analysis.pdf
4. "A Little History" (steam calliope history), *WJU Circus Fanfare*, Vol. 49 No. 4, Jul/Aug
   2019 — calliope history (Birkett 1838, Stoddard's 1855 patent), explicit statement that
   volume was not controllable (open/closed steam or air flow only) and that pitch variance
   from temperature/weather is "less a detriment and more a trademark of the instrument."
   https://mywju.org/wp-content/uploads/2020/02/2019-04-WJU-Circus-Fanfare-JUL-AUG.pdf
5. Ommundsen, P., "Steam Whistle Plans and the Internet — a word of warning," reprinted from
   *Steamboating* magazine Vol. 20 No. 2 (Mar/Apr 2016) by Mono-tube.org.uk — documents
   measured steam-vs-air pitch differences (5%-40%+ across a 14-whistle survey) and the
   general unpredictability/fickleness of whistle pitch and full-blow behavior under real
   operating conditions.
   https://mono-tube.org.uk/index.php/technical-issues/ancilliaries/whistles-word-cution
6. Bopp, R., "Whistling By The Numbers - Survey of Calliope Patents," COAA technical archive
   — Stoddard's 1855 "Apparatus for producing music by steam or compressed air" patent and
   early calliope mechanism history (valves per whistle, keyboard/barrel actuation).
   https://coaa.us/index_archive/Issues_11_to_20/Whistling%20By%20The%20Numbers%20-%20Survey%20of%20Calliope%20Patents_%20Ron%20Bopp__19.pdf
7. Rizolli, C. (summarized), "Technical Talk Summary for September 2003: Steam Whistles,"
   Golden Gate Live Steamers (GGLS) — whistle construction (bell/languid/arch), the
   jet-impinging-on-an-edge excitation mechanism in plain mechanical terms, the
   closed-at-the-top/open-at-the-arch resonator giving odd harmonics only, and the
   whistle-length-to-frequency formula.
   http://ggls.org/library/Tech%20articles/Steam%20Whistles%20by%20Chris%20Rizolli.pdf
8. Henrywood, R.H. & Agarwal, A., "The aeroacoustics of a steam kettle," *Physics of Fluids*
   25, 107101 (2013) — jet-driven "hole tone" mechanism in a high-pressure steam-jet/orifice
   system, and how the discrete-tone-vs-broadband-noise balance shifts with the jet's flow
   regime; the closest fluid-dynamics measurement of a steam-jet-driven whistle's acoustics.
   https://doi.org/10.1063/1.4821782 (https://researchgate.net/publication/259333660_The_aeroacoustics_of_a_steam_kettle)
9. Fletcher, N.H., "Transients in the Speech of Organ Flue Pipes — A Theoretical Study,"
   (1976c) — the jet-drive transient model showing upper partials (esp. the second mode)
   developing faster than the fundamental under a sharply-rising ("plosive") foot pressure,
   identified as the likely cause of the organ "chiff," plus the stated pipe-frequency scaling
   law for transient behavior across different fundamental frequencies.
   https://newt.phys.unsw.edu.au/music/people/publications/Fletcher1976c.pdf
10. Fletcher, N.H., "Sound Production by Organ Flue Pipes," *J. Acoust. Soc. Am.* 60, 926-936
    (1976) — the standard quantitative jet-drive/pipe-mode-coupling theory for flue pipes,
    restated in Fletcher & Rossing, *The Physics of Musical Instruments*, 2nd ed., Springer,
    1998 (the standard textbook reference this package's piano doc also cites).
    https://newt.phys.unsw.edu.au/music/people/publications/Fletcher1976.pdf
11. HyperPhysics (R. Nave), "Edge Tones" and "'Flow-controlled Valve' Model for Pipe
    Excitation" — accessible restatement of the jet/edge-tone mechanism for flutes and organ
    flue pipes, contrasted with reed (pressure-controlled valve) instruments.
    http://hyperphysics.phy-astr.gsu.edu/hbase/Music/edge.html
    https://hyperphysics.phy-astr.gsu.edu/hbase/Music/edge3.html
12. Cremer, L. & Ising, H., cited via Fletcher 1976/1979 above, and Coltman, J.W., "Jet drive
    mechanisms in edge tones and organ pipes," *J. Acoust. Soc. Am.* 60, 725 (1976) — jet-edge
    phase-delay model underlying the modern jet-drive theory of flue-pipe/edge-tone
    excitation cited throughout this document via Fletcher's papers.
    https://pubs.aip.org/jasa/article/60/3/725/751944/
13. Fletcher, N.H., "Air Flow and Sound Generation in Musical Wind Instruments," *Annu. Rev.
    Fluid Mech.* 11 (1979) — survey contrasting the air-jet (flute/flue-pipe) excitation
    mechanism with reed and lip-reed mechanisms, and the blowing-pressure/jet-velocity
    relationship for flue pipes.
    https://phys.unsw.edu.au/music/people/publications/Fletcher1979.pdf
