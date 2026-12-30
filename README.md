# AvioWeave MIDI Player

<img src="icon.svg" width="72" height="72" alt="icon" align="right">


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
Lewis isn't sure the single-altered-sample approach is ideal long-term. Two other real, already-
proven-out avenues to evaluate against it before committing:

### Option B: MOD-family playback (self-contained samples)
Old tracker formats (MOD/XM/S3M/IT) embed their own samples directly in the file — there is no
soundbank to license because the "instrument" travels with the song. Worth a compatibility layer
for MOD-family files alongside MIDI, since it sidesteps the licensing question entirely at the
format level rather than needing a clever synthesis trick.

### Option C: OPL2 FM-chip emulation + CMF (proven, zero licensing exposure)
Lewis's GameMaker: Sandbox Edition project already has a **real, working, self-authored OPL2
(YM3812) FM-synthesis emulator** at `~/dev/GameMaker-patchwork/web/src/audio/opl.ts`, explicitly
documented in that project's own third-party credits as "no emulator's code was adapted" — a
clean-room implementation, fully MIT-safe. It plays `.CMF` files (the DOS Sound Blaster FM format)
with per-instrument FM patches (`oplPresets.ts`, `oplDrumPresets.ts`, `oplPatch.ts`). That same
project also has a real browser **music editor** (piano roll, FM instruments per track, loop/snap,
live OPL2 playback, saves real `.CMF`) and a **digital-sound (`.VOC`) editor** (trim/fade/
normalize/reverse/speed/pitch/record), both documented in `docs/editor.md`'s Music and Sound sets
sections. Since FM synthesis patches are just parameter sets (not recordings), there is zero
soundbank-licensing exposure here either, and it's already shipping in a real product, not a
sketch. Porting this emulator (or at least its instrument-patch approach) into this repo, and
potentially pairing a similar piano-roll editor UI, is a strong, de-risked option.

Decide once there's a real comparison point (MIDI pitch-shift vs. MOD-embedded vs. OPL2/CMF) which
approach — or which combination — this repo should actually ship.

### Known Option C limitations (Lewis's own account)
- The OPL2/CMF instrument set is limited compared to a real sampled soundbank — real constraint,
  not a licensing one. It's a usable base to START from, not a finished palette.
- Techniques like chorus are genuinely hard to get right on FM synthesis; expect to spend real
  effort here, not treat it as a quick win.
- The instrument patches, played as-is, sound exactly like GameMaker's own 90s-DOS-game voice —
  which is honest (Lewis made both the synth and the patches himself, no third-party IP involved),
  but whether that's the right AESTHETIC for AvioWeave's sim is still an open call for Lewis, not
  a licensing question to resolve in code.

### Testing methodology (carry this forward, not just the player itself)
Lewis's actual process for the original player: gather a pile of real-world MIDI files — some
large and genuinely complex — and run each one through to find what's missing or broken. That
exhaustive, corpus-driven approach is exactly why Shoomi's player supports more of the format
than most browser MIDI players bother with. The same applies to MOD-family files if Option B is
pursued. Whatever ships here needs a real test-corpus harness (a folder of actual files + a script
that loads each and reports parse/playback failures), not synthetic unit tests alone.

> **Working codename — not yet confirmed by Lewis.**
