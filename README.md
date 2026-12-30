# AvioWeave MIDI Player

<img src="icon.svg" width="72" height="72" alt="icon" align="right">


A standalone, npm-packageable browser MIDI player: plays MIDI by pitch-shifting a small set of synthesized/recorded samples, no third-party soundbank.

Part of the [AvioWeave](https://github.com/avioweave) family.

## Status: real, tested TypeScript package — merged to main

A working npm package extracted from Lewis's original browser MIDI player, with 34 passing
automated tests, including a real integration test against
[avioweave/midi-forge](https://github.com/avioweave/midi-forge)'s actual generator output. See
`avioweave/avioweave#22` for the tracking issue. The "Open question" below (single-sample
pitch-shift vs. MOD-embedded vs. OPL2/CMF) is **not resolved by this pass** — it's Lewis's call,
carried forward unchanged from the tracking issue, not silently decided in code.

## Quick start

```bash
pnpm install
pnpm test        # 34 tests: pitch / GM-GS-XG-game profiles / track mapper / parser / midi-forge integration
pnpm typecheck
```

```ts
import { parseMidiFile, scheduleSong } from '@avioweave/midi-player';

const response = await fetch('song.mid');
const song = parseMidiFile(await response.arrayBuffer());

const audioContext = new AudioContext();
const sampleBuffers = await loadYourOwnSampleBank(audioContext); // decode assets/samples/*.ogg,
                                                                   // or see test-support/ for a mock
scheduleSong(audioContext, sampleBuffers, song, { profile: 'gm' });
```

It plays [MIDI Forge](https://github.com/avioweave/midi-forge)'s output directly — midi-forge's
`songToMidiBytes()` feeds straight into this package's `parseMidiFile()` /  `scheduleSong()`, proven
in `tests/midi-forge-integration.test.ts`.

## What's in this package

| Module | What it does | Tests |
|---|---|---|
| `src/midi-parser.ts` | Standard MIDI File reader — ported from the original's `parseMidiFile()`; paired note events with resolved controller/pitch-bend/tuning state, tempo map, track summaries. | `tests/midi-parser.test.ts` |
| `src/program-profiles.ts` | GM/GS/XG/game program-meaning profiles, drum-bank detection, game-heuristic name override. | `tests/program-profiles.test.ts` |
| `src/pitch.ts` | Pure pitch-shift math (semitones -> playback rate, note -> Hz, pitch-bend -> semitones) — the resampling core. | `tests/pitch.test.ts` |
| `src/sample-bank.ts` | Sample/drum/waveform data + `resolvePlaybackAssignment()` (what plays a given note: sample, oscillator, or drum). | `tests/track-mapper.test.ts` + integration test |
| `src/track-mapper.ts` | Track Sound Mapper suggestion heuristics + save/load. | `tests/track-mapper.test.ts` |
| `src/engine.ts` | Thin Web Audio runtime layer (`scheduleSong`) — the only file that touches `AudioContext`. | `tests/midi-forge-integration.test.ts` |

Splitting resolution logic (`sample-bank.ts`, `pitch.ts`, `program-profiles.ts`, `track-mapper.ts`,
`midi-parser.ts`) from the Web Audio runtime (`engine.ts`) means almost everything is unit-testable
in plain Node — no browser, no audio hardware. `test-support/audio-context-mock.ts` is a small,
behaviourally faithful `AudioContext`-shaped mock (real node creation/connection/param calls,
recorded start/stop calls) used to run the *actual* `engine.ts` code against real midi-forge output
in `tests/midi-forge-integration.test.ts` — not a reimplementation of the scheduling logic for test
purposes.

## What "plays back correctly" means in this test suite
There's no audio hardware or codec in the automated test environment, so the integration test
proves: a real midi-forge song (`generateSong` + `songToMidiBytes`, midi-forge's own tested public
API) parses back to the exact same note count, every note resolves to a concrete playback
assignment (pitch-shifted sample or oscillator fallback — never silently dropped), percussion notes
all resolve to the drum-sample path, and the engine actually builds and starts real Web Audio nodes
(recorded start/stop calls, one pair per note, correct timing) for every one of them. It does not
render or listen to actual audio — that still needs a human (or a browser-automation pass) at some
point before shipping to a real demo page.

## Reference: the original player
Lewis built an earlier version of this before bworlds existed, still live at
[the original player's demo page]([removed link])
("Shoomi's Soundtrack" — late-90s MIDI restored with Web Audio). Design carried forward (and now
real, tested code, not just inspection notes):
- **No licensed soundbank**: pitch-shifts ONE recorded/synthesized note per instrument program
  across the needed MIDI note range (program 35 "Fretless Bass" sampled at F2, program 50 "String
  Ensemble 1" at G4, program 99 "FX 6 (goblins)" at C4) — the 'alter one sound for all the notes'
  approach Lewis described. The three `.ogg` samples in `assets/samples/` are copied as-is from
  Lewis's own the original player repo (his own recordings/synthesis, same owner — no third-party
  licensing question).
- **Oscillator fallback**: sine/triangle/square/sawtooth waves as alternate playback options per
  track when no sample fits, plus a dedicated drum kit path (`resolveDrumSample` — drums never get
  pitch-shifted into melodic territory, always a recorded drum hit, nearest-match if the exact note
  wasn't recorded).
- **Program-meaning profiles**: General MIDI, Roland GS, Yamaha XG, and a "game/chip heuristic"
  option (`src/program-profiles.ts`), since different eras/sources assign program numbers
  differently. GS/XG additionally honor bank-select (CC0/CC32 = 120/126/127) drum-kit detection on
  any channel, not just channel 10. `game` adds a real name-based heuristic override
  (`resolveEffectiveProgram`) for MIDI rips whose program numbers don't follow GM assignment at all.
- **Manual Track Sound Mapper**: `suggestSoundChoice`/`getSoundChoiceRole` (auto suggestion) plus
  `saveTrackSoundMapper`/`loadTrackSoundMapper` (JSON save/load of per-track overrides, including
  custom per-drum-note mappings) in `src/track-mapper.ts` — the logic layer a host app's UI wires
  up to a table of track -> source -> playback sound -> preview.
- **Bring-your-own-MIDI**: `parseMidiFile()` takes raw bytes from any source — a local file input,
  a fetch, or (as proven in the integration test) `@avioweave/midi-forge`'s `songToMidiBytes()`.

## Open question — NOT resolved by this pass, still Lewis's call
Lewis isn't sure the single-altered-sample approach (what this package ships, Option A) is ideal
long-term. Two other real, already-proven-out avenues remain to evaluate against it, unchanged from
the tracking issue:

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

This package proves Option A works end-to-end (real tests, real midi-forge integration) — that is
not the same as deciding A beats B or C. Decide once there's a real comparison point (MIDI
pitch-shift vs. MOD-embedded vs. OPL2/CMF) which approach — or which combination — AvioWeave's
radio stations/demos should actually ship.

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
exhaustive, corpus-driven approach is exactly why Shoomi's player supports more of the format than
most browser MIDI players bother with. This pass added a real integration test (midi-forge output)
and unit tests for the pitch/profile/mapper logic, but has **not** run a broad real-world MIDI
corpus (the three sample `.mid` files from the original player plus a wider pile of "real but
messy" files) through the parser/engine — that's the natural next step before calling this
production-ready for arbitrary bring-your-own-MIDI use, same methodology Lewis used originally, not
yet repeated here. The same corpus approach applies to MOD-family files if Option B is pursued.

> **Working codename — not yet confirmed by Lewis.**
