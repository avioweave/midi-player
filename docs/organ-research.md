# Organ family acoustics research: two different mechanisms, not one model

**Status:** research + a small additive prototype (`src/organ-voice.ts`), parallel to
`src/piano-acoustic-voice.ts` and `src/calliope-voice.ts`. GM programs 16-19 (0-indexed) --
Drawbar Organ, Percussive Organ, Rock Organ, Church Organ -- are currently played by the flat
single-oscillator fallback in `engine.ts`, like every other un-modeled program. This document
is the acoustic grounding for `organ-voice.ts`'s two, genuinely different, families covered
within the four GM programs; every numeric constant below is a simplified, representative
approximation of the cited sources, not a measurement of one specific instrument -- see "What
this prototype does not do."

## Why "Organ" is not one mechanism

GM groups programs 16-23 as "Organ," but the first two (Drawbar, Percussive) and the next two
(Rock, Church) are acoustically unrelated instruments that merely share a keyboard and a
sustained-tone playing style:

- **GM 16-17 (Drawbar / Percussive Organ): an electromechanical tonewheel organ** (the Hammond
  organ and its clones). There is no wind, no pipe, and no reed anywhere in the signal path --
  it is a polyphonic **additive synthesizer** built from spinning toothed metal wheels and
  magnetic pickups, decades before electronic synthesizers existed [1][2][3].
- **GM 18-19 (Rock / Church Organ): a real wind-driven flue/reed pipe organ.** Air from a
  bellows or electric blower is forced through a wind chest into a pipe, exciting it by the
  same jet-drive/edge-tone mechanism this package's calliope voice already models at far lower
  pressure (`docs/calliope-acoustics-research.md` sections 1/3/4, itself citing Fletcher &
  Rossing's organ-pipe chapters) [4][5][6][7].

`organ-voice.ts` therefore implements two distinct synthesis paths (`scheduleDrawbarOrganVoice`
and `scheduleWindOrganVoice`), not one model with different settings.

## 1. Drawbar / Percussive Organ (GM 16-17): electromechanical tonewheel

### 1.1 Additive synthesis from near-pure sine tonewheel partials

A Hammond-style organ has a bank of rotating toothed steel tonewheels (91 in the classic
console design), each spinning past an electromagnetic pickup; the pickup's induced signal is
close to a sine wave by design, so the instrument is -- in the words of the AES/JASA paper on
its keyboard action -- "a polyphonic additive synthesizer, whose oscillator bank consists of
... quasi-sinusoidal signals" [1]. Sound On Sound's two technical articles on tonewheel-organ
synthesis independently corroborate the same description: Laurens Hammond deliberately shaped
each tonewheel to generate as close to a sine wave as the mechanism allowed, specifically so
players could build composite timbres by mixing harmonically related sine partials with
drawbars [2][3]. The classic 9-drawbar set spans the sub-octave (16'), a fifth (5 1/3'), the
"fundamental"/unison (8'), and harmonics up to the 8th (1') [2][3] -- the exact ratio set
`DRAWBAR_ORGAN_PARTIALS` encodes (0.5, 1, 1.5, 2, 3, 4, 5, 6, 8).

**Design implication:** model the tone as a bank of genuinely sine-wave oscillators (not
sawtooth/square, unlike every pressure-driven voice in this package), one per drawbar harmonic
ratio, at the classic 9-drawbar ratios.

### 1.2 Instant-on/instant-off envelope: no wind, so no wind-pressure buildup or decay

Because a tonewheel spins continuously and a key merely connects its already-running output to
the output bus through a contact, the instrument has essentially no attack/decay/sustain/
release shaping of its own the way a wind or struck instrument does. The `mathstruct.org`
technical write-up states this plainly: *"The Hammond has no envelope: a key connects running
wheels, and that is the attack"* [9]. The DAFx digital-modeling paper on Hammond synthesis
likewise characterizes the real instrument's envelope as "a typical fast attack and decay" in
contrast to acoustic organ pipes [3 in that paper's own numbering; see reference 8 below].

**Design implication:** `DRAWBAR_ATTACK_SECONDS` (4ms) and `DRAWBAR_RELEASE_SECONDS` (20ms) are
both far faster than the wind organ's own chiff-based attack (section 2.2 below) and drastically
faster than the calliope's 45-95ms pressure-build attack -- modeling literally no wind buildup,
because there is none.

### 1.3 Key click: a documented contact-switching transient, not an acoustic artifact

Despite having "no envelope," real tonewheel organs do have a well-known, heavily documented
attack transient: **key click**, a short broadband click caused by the mechanical keying
contacts switching the running tonewheel signal onto the busbar, not by anything acoustic. The
HammondWiki-sourced summary on The Organ Forum states it directly: *"The sound produced by
early Hammond Organs differed from pipe organs in one characteristic way. There was an attack
transient..."* and notes Hammond "tried to suppress the key click sound right from the start in
1935 until the end of Hammond tonewheel production in 1975" -- yet many players deliberately
restore/increase it for jazz and blues playing [10]. The independent `mathstruct.org` technical
model describes the same mechanism in circuit terms: *"a short, bright transient that the
designers considered a defect and players came to [embrace]"*, driven by nine springy contacts
closing onto busbars with contact bounce and a resistive wipe, and notes the click depends on
which drawbars are pulled (more/higher drawbars → more click, "the 1′ is notorious") [9]. The
DAFx computational Hammond-synthesis paper implements key click explicitly as *"adding the
sixth harmonic modulated by an additional envelope to the original organ tone"* [8] --
independent corroboration that a real digital Hammond model treats key click as its own short
transient layered on the additive tone, exactly the architecture `createTonewheelClick()` uses
here (a brief highpass-filtered noise burst, separate from the sustained partial bank).

**Design implication:** `createTonewheelClick()` schedules a short (6ms), highpass-filtered
noise burst at note-on, independent of the sustained drawbar partials -- broadband and brief,
matching the contact-switching-artifact description rather than any resonant/pitched model.

### 1.4 Percussive Organ (GM 17): a drawbar organ with a decaying harmonic "percussion" voice

Hammond's "Harmonic Percussion" is a real, named registration feature introduced on the B-3/
C-3 (mid-1950s), not a separate instrument: multiple primary sources describe it identically.
The Hammond Organ Co.'s own current documentation: *"THIRD HARMONIC: This harmonic tone is the
same one produced by the 2 2/3' Drawbar ... FAST DECAY: ... the Percussion effect will decay
rapidly like a xylophone or glockenspiel"* [11][12]. A vintage-equipment history page
summarizes the musical effect directly: *"Harmonic percussion ... added a decaying tone to the
beginning of a note. The second-harmonic setting placed that tone one octave above the note
being played. The third harmonic placed it an octave and a fifth above"* and notes the real
circuit's single-trigger behavior (percussion does not re-trigger on a new note while another
upper-manual key is still held) [13]. The `mathstruct.org` technical model gives concrete decay
time constants for the real circuit: *"Decay times quoted for the real circuit are of the order
of 0.2-0.3s (fast) and 1s (slow) to near silence"* [14]. The original A-100 service manual
confirms the mechanism precisely: percussion tones are "produced by borrowing the second or
third harmonic signal from the corresponding manual drawbar ... conducting the balance of the
signal through push-pull control tubes ... which cause the signal to fade away at a
pre-determined rate" [15] -- i.e. literally an extra harmonic layered on top of the sustained
drawbar tone with its own independent decay envelope, exactly the architecture modeled here.

**Design implication:** `scheduleDrawbarOrganVoice(..., percussive=true)` adds one extra
oscillator at the 3rd-harmonic ratio (`PERCUSSION_HARMONIC_RATIO = 3`, the "third harmonic"
setting per the cited documentation) with its own fast exponential decay
(`PERCUSSION_DECAY_SECONDS = 0.18`, within the documented ~0.2-0.3s "fast decay" range [11][14]),
mixed into the same note bus as -- but independently of -- the sustained drawbar partials.

## 2. Rock / Church Organ (GM 18-19): wind-driven flue/reed pipe organ

### 2.1 Same excitation family as the calliope, at ordinary wind pressure

Rock Organ and Church Organ are real pipe organs: wind from a bellows or electric blower is
admitted through a wind chest into a flue pipe, where a jet of air emerging from the pipe's
flue slit impinges on an edge (the languid/lip), driving the pipe's resonant modes -- the same
jet-drive/edge-tone mechanism Fletcher's papers describe for organ flue pipes generally, already
cited at length in `docs/calliope-acoustics-research.md` (references [1][2][9][10][12][13] in
that document, restated in Fletcher & Rossing's *The Physics of Musical Instruments* organ-pipe
chapters) [4][5][6][7]. The calliope is that same family at a far more extreme (steam) pressure;
a normally-voiced Rock/Church organ pipe sits at the ordinary, gentle end of the same design
space.

**Design implication:** reuse the calliope's jet-drive design vocabulary (detuned-unison
sawtooth carriers per partial, a bandpass-filtered noise transient at the attack) but at
magnitudes appropriate to ordinary wind pressure, not steam -- far shorter/gentler attack, no
continuous noise bed.

### 2.2 A gentler, faster version of the calliope's own documented chiff

`docs/calliope-acoustics-research.md` section 3.1 already establishes, from Fletcher's
theoretical transient papers and Castellengo's time-frequency analysis, that even a normally-
voiced organ pipe has a real, well-studied non-instantaneous attack ("chiff") as foot pressure
rises and upper partials develop disproportionately before the fundamental locks in [4][5]. The
calliope's attack is the *same* phenomenon made slower and noisier by a steam valve/boiler
feed; an ordinary Rock/Church organ's wind supply (already-pressurized wind chest, not a valve
into a boiler line) produces the same class of transient but over single-digit milliseconds,
not tens of milliseconds.

**Design implication:** `WIND_ORGAN_ATTACK_SECONDS` (12ms) is roughly 4-8x faster than the
calliope's 45-95ms attack, and the attack-transient noise burst (`createWindOrganChiff()`) is
brief (20ms) and NOT continuous through the note's duration -- unlike the calliope's
continuously turbulent steam jet (`docs/calliope-acoustics-research.md` section 4.2), ordinary
organ wind is a far less turbulent excitation once the pipe's steady state is reached [6][7].

### 2.3 Steady-state tone once wind reaches the pipe: no per-note decay while held

A sounding organ pipe does not decay or evolve in level while a key is held -- wind pressure
stays essentially constant for the note's whole duration, unlike a struck string (piano) or
plucked string (guitar/harpsichord), both of which decay continuously once excited. This is the
standard, textbook organ-pipe behavior underlying Fletcher & Rossing's whole chapter treatment
of flue pipes as steady-state oscillators once past the attack transient [4][5][6].

**Design implication:** `scheduleWindOrganVoice()`'s gain envelope ramps up through the (brief)
attack and then holds perfectly flat via `setValueAtTime` at the sustained peak until the
release ramp at note-off -- no exponential decay curve at any point while the note is held,
in deliberate contrast to the piano and plucked-string voices.

### 2.4 Rock Organ vs. Church Organ: registration size/brightness, not a different mechanism

A small combo/rock organ registration typically uses fewer drawbars/stops, biased toward
brighter upper partials for a cutting, percussive-sounding registration; a full church/
cathedral instrument registers many simultaneous ranks and mixture stops (upper-octave-doubling
stops that add partials at 2x/4x/8x the fundamental specifically to brighten and thicken the
ensemble), per the standard organ-registration literature this package's partial-bank approach
already follows for the calliope (`docs/calliope-acoustics-research.md` section 4.1, itself
citing Fletcher & Rossing's harmonic-series treatment of open vs. closed pipes) [4][5].

**Design implication:** `ROCK_ORGAN_PARTIALS` (4 partials: 1, 2, 3, 4) models a smaller, brighter
registration; `CHURCH_ORGAN_PARTIALS` (7 partials, including an explicit 8th-harmonic "mixture
stop" entry) models a richer multi-rank registration -- a difference in partial count/weighting,
not a different excitation mechanism; both use the same `scheduleWindOrganVoice()` code path.

## 3. Velocity: a moderate, not wide or narrow, band for both mechanisms

Neither organ mechanism responds to strike force the way a piano's hammer does (no "soft" or
"hard" tonewheel click, no "soft" or "hard" pipe wind once the valve/key is open) -- organists
primarily shape loudness via stop/drawbar registration choices, not per-note touch. But both
mechanisms do have some velocity-sensitive switching behavior (electromechanical keying
contacts on a Hammond; player-controlled note duration/attack articulation on a pipe organ's
tracker or electro-pneumatic action), so `velocityToOrganGain()` uses a moderate band -- wider
than the calliope's near-flat valve behavior (`docs/calliope-acoustics-research.md` section 2)
but narrower than the piano's >12x range (`docs/piano-acoustics-research.md` section 3).

## 4. What this prototype does *not* do (explicitly scoped out)

- No Leslie-speaker rotary-modulation model for the Drawbar/Percussive Organ voices, even
  though it is arguably the single most recognizable Hammond-organ production technique. Noted
  explicitly as future work per the task's own scope, not implemented here: a faithful model
  needs simultaneous amplitude AND frequency (Doppler) modulation from two independently-
  spinning horn/drum rotors plus a crossover filter, a genuinely separate synthesis stage from
  the tonewheel generator itself.
- No per-pipe physical simulation of an actual resonant bore/rank for Rock/Church Organ (no
  waveguide/physical model) -- same additive-oscillator-plus-transient approximation level the
  calliope and piano voices already use.
- No simulation of individual drawbar-slider positions/registration presets -- each GM program
  uses one fixed, representative registration rather than exposing the real instrument's full
  continuously-adjustable drawbar/stop interface.
- No wind-chest/blower pressure-sag simulation across many simultaneous pipes (a real Church
  Organ's many-rank, many-note chords do interact acoustically and pneumatically) -- each note
  is synthesized independently, same scope boundary the calliope voice draws.
- Percussion's real single-trigger-per-manual behavior (it does not re-trigger while any other
  upper-manual key is already held) is not modeled -- every Percussive Organ note gets its own
  independent percussion decay here, a simplification noted directly in section 1.4.

## References

1. Bank, B. & Zólyomi, A. (and coauthors), "Dynamic temporal behaviour of the keyboard action
   on the Hammond organ and its perceptual significance," *J. Acoust. Soc. Am.* 142(5), 2808
   (2017) -- describes the Hammond as "a polyphonic additive synthesizer, whose oscillator bank
   consists of ... quasi-sinusoidal signals," and the key-contact/busbar mixing mechanism.
   https://pubs.aip.org/asa/jasa/article/142/5/2808/685076/
2. Reid, G., "An Introduction To Additive Synthesis," *Sound On Sound* -- describes tonewheel
   generation of near-sine partials and drawbar-based harmonic mixing.
   https://www.soundonsound.com/techniques/introduction-additive-synthesis
3. Reid, G., "Synthesizing Tonewheel Organs: Part 1," *Sound On Sound*, Nov 2003 -- tonewheel
   mechanism, the classic 9-drawbar harmonic ratio set (16', 5 1/3', 8', 4', 2 2/3', 2', 1 3/5',
   1 1/3', 1').
   https://www.soundonsound.com/techniques/synthesizing-tonewheel-organs-part-1
4. Fletcher, N.H. & Rossing, T.D., *The Physics of Musical Instruments*, 2nd ed., Springer,
   1998 -- standard organ-pipe/flue-pipe jet-drive chapters, already the primary textbook
   reference cited throughout `docs/calliope-acoustics-research.md` and
   `docs/piano-acoustics-research.md`.
   https://link.springer.com/book/10.1007/978-0-387-21603-4
5. Fletcher, N.H., "Transients in the Speech of Organ Flue Pipes -- A Theoretical Study" (1976c)
   -- the organ-pipe attack-transient/"chiff" model already cited in
   `docs/calliope-acoustics-research.md` reference [9]; reused here for the gentler/faster
   wind-organ chiff.
   https://newt.phys.unsw.edu.au/music/people/publications/Fletcher1976c.pdf
6. Castellengo, M., "Acoustical Analysis of Initial Transients in Flute Like Instruments" --
   already cited in `docs/calliope-acoustics-research.md` reference [3]; the chiff/burst/ping
   terminology for organ-pipe onset transients.
   http://www.lam.jussieu.fr/Membres/Castellengo/publications/1999a1-Flute%20transients%20Analysis.pdf
7. Weisenberger, R.J., "Flue Pipe Acoustics (The Physics behind the Sound of Flutes, Organ
   Pipes and Whistles)," COAA technical archive -- already cited in `docs/calliope-acoustics-
   research.md` reference [2]; cutup/pressure/acoustic-output relationships for normally-voiced
   organ pipes, contrasted there with the calliope's extreme operating point.
   https://coaa.us/index_archive/Issues_1_to_10/Flue%20Pipe%20Acoustics_Richard%20J%20Weisenberger_%20_7%20cutup%20pressure%20output%20very%20loud%20steam%20whistle%20Toroidal%20calliope%20.pdf
8. Pekonen, J., Pihlajamäki, T. & Välimäki, V., "Computationally Efficient Hammond Organ
   Synthesis," *Proc. DAFx-11* -- digital Hammond model using additive synthesis with a fast
   attack/decay envelope and key click modeled as an added, separately enveloped 6th-harmonic
   transient.
   https://www.dafx.de/paper-archive/2011/Papers/49_e.pdf
9. "Hammond organ 05 -- Key contacts and key click: switching a running sine, nine times, a
   little apart," mathstruct.org -- circuit-level technical model of key click as a contact-
   switching artifact, explicitly stating "The Hammond has no envelope: a key connects running
   wheels, and that is the attack."
   https://mathstruct.org/Instruments/hammond-organ/hammond-organ-05-key-contacts-and-key-click
10. "key click," The Organ Forum (quoting HammondWiki) -- key click described as an attack
    transient Hammond tried to suppress from 1935-1975, which many players now deliberately
    restore.
    https://organforum.com/forums/forum/electronic-organs-midi/hammond-organs/44967-key-click
11. Hammond Organ Co., "Drawbars & Percussion" owner's documentation PDF -- THIRD HARMONIC /
    FAST DECAY percussion feature description ("the Percussion effect will decay rapidly like a
    xylophone or glockenspiel").
    https://hammondorganco.com/wp-content/uploads/2015/06/03-DRAWBARS-PERCUSSION-corrected.pdf
12. Hammond Organ Co., "SK Pro Upper Percussion" owner's documentation PDF -- same FAST/THIRD
    percussion controls on a current-production instrument, corroborating [11].
    https://hammondorganco.com/wp-content/uploads/2022/09/SK-PRO-06-UPPER-PERCUSSION.pdf
13. "Hammond B-3 Organ," vintagedigital.com.au -- plain-language history/description of
    Harmonic Percussion (second/third harmonic placement, single-trigger-per-manual behavior).
    https://vintagedigital.com.au/hammond-b-3-organ
14. "Hammond organ 06 -- Percussion: a single-triggered, decaying harmonic on the upper
    manual," mathstruct.org -- circuit-level percussion model with measured real-circuit decay
    time constants (~0.2-0.3s fast, ~1s slow).
    https://mathstruct.org/Instruments/hammond-organ/hammond-organ-06-percussion
15. Hammond Organ Co., A-100 Series Service Manual, "Touch-Response Percussion" section --
    original factory description of percussion tones borrowing the 2nd/3rd harmonic signal
    from the drawbar circuit and fading it via push-pull control tubes.
    http://theatreorgans.com/hammond/faq/a-100/a-100.html
