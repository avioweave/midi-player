# Organ family research notes (GM programs 16-23)

**Status:** overview-level research only — not a per-instrument deep
dive. No dedicated voice model exists for this family; every note here
falls back to the flat single-oscillator voice in `engine.ts`.

## Instruments in this family

| Program | Name |
|---|---|
| 16 | Drawbar Organ |
| 17 | Percussive Organ |
| 18 | Rock Organ |
| 19 | Church Organ |
| 20 | Reed Organ |
| 21 | Accordion |
| 22 | Harmonica |
| 23 | Tango Accordion |

## What's known about this family's acoustics

This family actually spans **two different sound-production mechanisms**
under one GM category:

- **Drawbar / Percussive / Rock Organ (16-18)** are the GM names for the
  electromechanical Hammond-organ family: a set of rotating tonewheels
  each generating one near-pure sine partial, mixed additively by the
  player's own drawbar settings. This is notable because it is already
  *literally additive synthesis performed by the instrument itself* —
  not an acoustic resonator to be modeled at all, just a sum of sine
  partials at drawbar-controlled relative gains (plus the Leslie rotary
  speaker's own Doppler/amplitude modulation, a separate effect layered
  on top in real recordings) [1].
- **Church Organ (19)** is a genuine acoustic pipe organ: each pipe is a
  fixed-pitch resonant air column (flue or reed pipes) that, once wind
  reaches it, settles to a **steady-state tone with no natural decay**
  while the key is held — the organist's only envelope control is
  attack (the wind-chest transient as the pipe "speaks") and the
  abrupt cutoff at key release, unlike almost every other instrument in
  this catalog, which decays or needs continued energy input to sustain.
  Flue-pipe spectra are comparatively pure (few strong harmonics); reed
  pipes (the "Reed Organ" program's real pipe-organ cousins) are
  harmonically richer, closer to a clarinet/oboe in spectral complexity
  than to a flue pipe [2].
- **Reed Organ, Accordion, Harmonica, Tango Accordion (20-23)** are all
  **free-reed aerophones**: a thin metal reed clamped at one end,
  free to vibrate across a matched slot, driven by steady air pressure
  (bellows for reed organ/accordion, breath for harmonica). Free reeds
  produce a comparatively harmonic-rich, buzzy spectrum (reed organs and
  harmonicas are frequently cited as the archetypal free-reed timbre)
  and, unlike a pipe, the reed's own stiffness sets the pitch — air
  pressure mostly controls loudness/brightness, not pitch, within a
  working range [2][3].

## Voice model status in this codebase

**No dedicated voice model.** All eight programs fall back to the flat
oscillator. Given how different the three sub-mechanisms above are
(additive-tonewheel, no-decay pipe resonance, buzzy free-reed), a real
model for this family would need at least that three-way split rather
than one shared "organ" voice — not yet attempted.

## References

1. "Hammond organ" and "tonewheel", general organology references — the
   additive, drawbar-mixed tonewheel mechanism is the standard,
   well-documented account of how the instrument generates its tone.
2. Fletcher, N.H. & Rossing, T.D., *The Physics of Musical Instruments*,
   2nd ed., Springer, 1998 — Ch. 16 "Organ Pipes: Voicing and Tone
   Quality" and Ch. 17 "Free and Lip-Valve Reed Instruments" (pipe
   steady-state tone, flue vs. reed-pipe spectral contrast, free-reed
   mechanism).
3. MIDI Association, General MIDI 1 Sound Set —
   https://midi.org/general-midi (program 16-23 naming used as the
   canonical reference for which instruments this block covers).
