# Percussive family research (GM programs 112-119)

Grounds the physical models in `src/percussive-family-voices.ts`. Unlike
channel-10 percussion (`docs/drum-kit-research.md`), every program here
is played at a specific MIDI note pitch, so every voice derives its
fundamental from the note itself rather than a fixed drum-map frequency.
See `docs/families/percussive.md` for the pre-existing overview-level
notes this file supersedes with per-program implementation detail.

## 1. Tinkle Bell (112)

A small struck free-free metal bar/bell -- physically the same family
as the celesta/glockenspiel bell-like resonator in
`mallet-percussion-voice.ts` (free-free uniform-bar bending-mode ratios
`1 : 2.756 : 5.404 : 8.933`, Fletcher & Rossing, *The Physics of Musical
Instruments*, 2nd ed., ch. 2), but much smaller and far less damped by
a resonator than celesta/glockenspiel, giving the brighter (louder
upper partials relative to the fundamental) and much shorter decay a
"tinkle" implies. Modeled as the same ratio table at a shorter
(`~0.5s`) decay and a brighter (`7000Hz`) strike-click cutoff than
either chromatic-percussion bell voice.

## 2. Agogo (113)

A pair of differently-pitched metal bells/cones struck with a stick --
Afro-Brazilian/Latin percussion. Real agogo bells are hand-forged
cones, not precision-machined bar stock, so their partials are far less
cleanly related to the fundamental than an orchestral bell's --
"clangy" rather than "pure." Modeled with `drum-kit-voice.ts`'s own
`METAL_CLUSTER_RATIOS` (the classic analog-drum-machine six-
inharmonic-oscillator cymbal/hi-hat technique) rather than the tidy
free-free-bar table used for Tinkle Bell, reflecting the less-resonant,
denser-partial-spacing character real agogo bells have.

## 3. Steel Drums / Steelpan (114)

Real steelpan acoustics are a well-documented, unusual special case: a
single sheet-metal pan is hammered ("sunk and tuned") into multiple
separate note areas, each independently tuned so its 2nd and 3rd
partials land *close to but not exactly* harmonic multiples (roughly an
octave and an octave-plus-a-fifth) of the fundamental -- a deliberate
hand-tuning achievement that makes steelpan acoustically distinct from
every other struck-metal instrument in this catalog, which are all
modeled as genuinely inharmonic clusters [1][2]. `STEEL_PAN_PARTIAL_RATIOS`
(`1, 2.01, 2.99, 4.05, 5.97`) encode exactly this "close to but not
exactly harmonic" structure -- small deliberate offsets from integer
ratios, not a clean harmonic series and not an arbitrary inharmonic
cluster either.

## 4. Woodblock (115)

A solid wood block struck with a mallet has no membrane and no
significant inharmonic partial cluster -- `drum-kit-voice.ts`'s own wood
model (section 5.3 of `docs/drum-kit-research.md`) already captures
this as a single sharply-damped high-register resonance plus a brief
filtered-noise "click" for the mallet contact. This voice reuses that
same physical picture, with the one resonance now tracking `event.note`
(since this family plays at specific pitches) instead of
`drum-kit-voice.ts`'s fixed per-drum-note Hz value.

## 5. Taiko Drum (116)

A large Japanese membranophone played with substantial force: a deep,
low-pitched, high-energy strike with a long low-frequency decay tail.
Shares the same circular-membrane Bessel-mode partial family
(`MEMBRANE_MODE_RATIOS`/`MEMBRANE_MODE_GAINS`, `drum-kit-voice.ts`
section 2.1, citing Fletcher & Rossing ch. 3 and D. Russell's Penn
State membrane-mode animations) every kit kick/snare/tom in this
package already uses, reparameterized with a much longer decay and a
bigger, lower-cutoff strike transient reflecting taiko's far larger
membrane mass and harder beater than a standard kit tom.

## 6. Melodic Tom (117)

GM's name for a pitched tom-tom run chromatically/melodically rather
than as a fixed drum-kit accompaniment part -- acoustically an ordinary
membranophone, the same physics as Taiko Drum at a smaller size and
lighter tension, explicitly pitch-tracking `event.note` (unlike the kit
toms in `drum-kit-voice.ts`, which sit at fixed GM drum-map note
numbers).

## 7. Synth Drum (118)

This is a genuinely *electronic* drum-module patch, not an acoustic
instrument -- the classic analog-drum-machine ("808/909"-style) synth
tom/kick technique is a single sine oscillator whose pitch sweeps
rapidly downward right at the start of the hit (the oscillator's own
pitch envelope, not a membrane's physical tension release) into a fast
amplitude decay [3]. Modeled as exactly that: one pitch-swept sine
oscillator plus a short click transient, with NO membrane-mode partial
bank at all -- a real single-oscillator electronic patch is the honest
model here, not an approximation standing in for something physical.
`event.note` sets the resting (post-sweep) pitch.

## 8. Reverse Cymbal (119)

A real, specific, well-known studio-production technique: record a
normal cymbal hit and play it backwards, turning its natural sharp-
attack/slow-decay shape into a slow swell that peaks right at the
(former) strike instant. "Reverse cymbal" is the genuine name for this
effect as used in music production (e.g. as a transition swell into a
downbeat) -- not an invented approximation. Modeled as the same
inharmonic metal-oscillator cluster `drum-kit-voice.ts` uses for
cymbals (`METAL_CLUSTER_RATIOS` through a highpass filter) plus a
highpass noise bed, both given a RISING amplitude envelope instead of
every other voice's decaying one.

## What this prototype does not do

- Steelpan note areas in a real instrument vary their exact partial
  ratios somewhat by register (bass pans vs. tenor pans); one fixed
  ratio table is used across the whole playable range here.
- Taiko and Melodic Tom reuse the SAME membrane-mode ratio table at
  different decay/strike parameters rather than deriving a
  taiko-specific membrane-mode set from its markedly different skin
  tension/size; the task's own framing explicitly permits this
  ("possibly share code with the timpani model").

## References

1. Rossing, T.D., "The Acoustics of the Steel Drum," *Physics Today* 49,
   44 (1996).
2. Rossing, T.D., Hansen, U.J. & Hampton, D.S., "Music from oil drums:
   The physics of the steel pan," Acoustics Today / Acoustical Society
   of America.
3. Standard analog-drum-machine (Roland TR-808/TR-909-era) synthesis
   design literature on the VCO-pitch-envelope-into-VCA technique for
   synthesized toms/kicks -- the same real technique already cited for
   hi-hat/cymbal synthesis in `docs/drum-kit-research.md` section 4.1,
   applied here to its tom/kick pitch-envelope counterpart.
4. Fletcher, N.H. & Rossing, T.D., *The Physics of Musical Instruments*,
   2nd ed., Springer (1998), ch. 2 (bars) and ch. 3 (membranes) -- same
   sources `mallet-percussion-research.md` and `drum-kit-research.md`
   already cite, reused directly here rather than re-derived.
