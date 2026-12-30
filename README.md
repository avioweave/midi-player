# AvioWeave MIDI Player

A standalone, npm-packageable browser MIDI player: plays MIDI by pitch-shifting a small set of synthesized/recorded samples, no third-party soundbank.

Part of the [AvioWeave](https://github.com/avioweave) family.

## Vision
Distinct from [MIDI Forge](https://github.com/avioweave/midi-forge) (which GENERATES seed-driven
instrumentals) — this is the PLAYBACK side: an actual browser MIDI player usable standalone or
packaged into any AvioWeave demo (radio stations, Ground School, Trace, cockpit UIs).

## Reference: the original player
Lewis built an earlier version of this before bworlds existed, still live at
[the original player's demo page]([removed link])
("Shoomi's Soundtrack" — late-90s MIDI restored with Web Audio). Inspected directly; real design worth
carrying forward:
- **No licensed soundbank**: pitch-shifts ONE recorded/synthesized note per instrument program across
  the needed MIDI note range (e.g. program 35 "Fretless Bass" sampled at F2, program 99 "Goblins
  Unicorn" at C4), rather than loading a full multi-sample instrument library — exactly the
  'alter one sound for all the notes' approach Lewis described, already proven out
- **Oscillator fallback**: sine/triangle/square/sawtooth waves as alternate playback options per
  track when no sample fits, plus a dedicated drum kit path (drums never get pitch-shifted into
  melodic territory)
- **Program-meaning profiles**: General MIDI, Roland GS, Yamaha XG, and a "game/chip heuristic"
  option, since different eras/sources assign program numbers differently
- **Manual Track Sound Mapper**: a real per-track override UI (table of track -> source -> playback
  sound -> waveform preview), not just automatic mapping, so an imported MIDI that doesn't map
  cleanly can be fixed up by a human
- **Bring-your-own-MIDI**: local file loading via a standard file input, works entirely client-side
- Already cleanly modularized (separate webaudio/visualizer/markers/interaction/data/session/
  metadata/state/mapper/entry-point files) — a good shape to extract into an npm package rather
  than a from-scratch rewrite

## Open question
Lewis isn't sure the single-altered-sample approach is ideal long-term — worth evaluating
alternatives (e.g. a small set of procedurally synthesized timbres per GM instrument family via
Web Audio's oscillator/filter graph, avoiding recorded samples entirely) once there's something
to compare it against.

> **Working codename — not yet confirmed by Lewis.**
