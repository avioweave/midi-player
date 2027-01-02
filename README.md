# AvioWeave MIDI Player

<img src="icon.svg" width="72" height="72" alt="icon" align="right">


A standalone, npm-packageable browser MIDI player. It resolves every General MIDI program to a
synthesized oscillator voice — there is no sample bank.

Part of the [AvioWeave](https://github.com/avioweave) family.

## Status: real, tested TypeScript package — merged to main

A working npm package extracted from Lewis's original browser MIDI player, with a full automated
test suite, including a real integration test against
[avioweave/midi-forge](https://github.com/avioweave/midi-forge)'s actual generator output. See
`avioweave/avioweave#22` for the tracking issue.

## Sound design: pure-oscillator fallback

This package currently uses oscillator-based synthesis for all 128 General MIDI programs. An
earlier revision shipped sample-based audio for 3 instruments; that audio has been fully removed
(including from git history) because its origin could not be confirmed as properly licensed for
redistribution. Real sampled or synthesized audio is a future goal, pending either
originally-recorded audio or a clearly and properly licensed open sample library.

Every note — melodic or percussion — resolves through `resolvePlaybackAssignment()` to a
synthesized oscillator voice (sine/triangle/square/sawtooth), never a file fetch. Percussion notes
get a small, fixed set of synthesized stand-in voices (`DRUM_WAVEFORM_DEFS` in
`src/sample-bank.ts`) so a drum track is still audibly distinct per hit, with a nearest-match
fallback for notes without a dedicated voice.

## Live demo

**https://avioweave.github.io/midi-player/**

A real, player-first demo page — `docs/index.html` + an esbuild bundle of `docs-src/main.ts`, both
built from and consuming this package's real public API (`src/index.ts`'s `parseMidiFile`/
`createPlayer`/`scheduleSong`/`resolvePlaybackAssignment`, not a dev-only shortcut). The page is a
transport-first player, not a test-song showcase:

- Play/Pause toggle, Stop, Rewind (-10s), Fast-forward (+10s), Open (load your own `.mid` file) /
  Eject.
- A draggable progress scrubber — click or drag to seek, updates live during playback.
- A real 3-band equalizer (low-shelf / mid-peaking / high-shelf `BiquadFilterNode`s) wired live into
  the playback signal chain, with per-band gain sliders.
- A "now playing" track list pulled straight from the loaded song's real `ParsedSong.trackSummaries`
  (name, resolved instrument/percussion label, note count), each with its own live volume slider.
- A collapsed "developer test tools" section (GM program audition buttons, full test songs generated
  live by [avioweave/midi-forge](https://github.com/avioweave/midi-forge)'s real `generateSong()` +
  `songToMidiBytes()`) — still fully functional, just demoted out of the main view since the page is
  a player now, not a test harness.

Rebuilding the demo after a source change: `pnpm run build:demo` (re-bundles `docs-src/main.ts`
into `docs/bundle.js` with esbuild) — GitHub Pages is configured to build from `main:/docs`, so
`docs/` is committed output, not generated at deploy time.

## Quick start

```bash
pnpm install
pnpm test        # pitch / program profiles / track mapper / parser / player transport / midi-forge integration
pnpm typecheck
```

```ts
import { parseMidiFile, createPlayer } from '@avioweave/midi-player';

const response = await fetch('song.mid');
const song = parseMidiFile(await response.arrayBuffer());

const audioContext = new AudioContext();
const player = createPlayer(audioContext, song, { profile: 'gm' });

player.onTimeUpdate((ms) => console.log('position', ms));
player.play();        // play()/pause()/resume()/stop()/seek(ms) — real transport control
player.seek(30_000);  // jump to 0:30
player.setTrackVolume(0, 0.5);
player.eq.mid.setGainDb(-6);
```

`scheduleSong(audioContext, song, options)` (fire-and-forget, no transport control) is still
exported for existing callers — `createPlayer()` is additive, not a breaking replacement.

### Playing a whole song in real time: use `startSongScheduler()`

`scheduleSong()` builds the audio graph for every note in the song before the first one sounds. That
is fine for a few notes or for an `OfflineAudioContext` render, but a real-time `AudioContext` visits
every connected node on every render quantum whether it has started or not, so the cost follows the
size of the song rather than what is audible. Evening Star March through the piano voice is about
33,000 nodes; Chromium rendered it at 0.09x real time, which is heard as a blip and then silence
while `audioContext.state` still reads `'running'`.

```ts
import { parseMidiFile, startSongScheduler } from '@avioweave/midi-player';

const scheduler = startSongScheduler(audioContext, song, { profile: 'gm' });
// ...later
scheduler.stop(); // fades out what is sounding; nothing further is scheduled
```

`startSongScheduler()` takes the same options as `scheduleSong()` and produces the same notes with the
same timing, but creates each note only about 3 seconds before it is due (`lookaheadSeconds`) and
disconnects it once it has finished. The same piece then peaks at 89 live voices and renders at about
3.5-4x real time on the same machine. `createPlayer()` still schedules everything up front (with the
much lighter flat-oscillator voice); moving it onto the scheduler is open follow-up work.

`scripts/browser-probes/` holds the two Chromium probes these figures came from (an
`OfflineAudioContext` render, and a real-time run that compares the audio clock with the wall clock).

It plays [MIDI Forge](https://github.com/avioweave/midi-forge)'s output directly — midi-forge's
`songToMidiBytes()` feeds straight into this package's `parseMidiFile()` / `createPlayer()` /
`scheduleSong()`, proven in `tests/midi-forge-integration.test.ts`.

## What's in this package

| Module | What it does | Tests |
|---|---|---|
| `src/midi-parser.ts` | Standard MIDI File reader — ported from the original's `parseMidiFile()`; paired note events with resolved controller/pitch-bend/tuning state, tempo map, track summaries. | `tests/midi-parser.test.ts` |
| `src/program-profiles.ts` | GM/GS/XG/game program-meaning profiles, drum-bank detection, game-heuristic name override. | `tests/program-profiles.test.ts` |
| `src/pitch.ts` | Pure pitch-shift math (semitones -> playback rate, note -> Hz, pitch-bend -> semitones) — general-purpose utility; the engine computes oscillator frequency directly. | `tests/pitch.test.ts` |
| `src/sample-bank.ts` | Oscillator/drum-voice data + `resolvePlaybackAssignment()` (what plays a given note: always a synthesized oscillator voice). | `tests/sample-bank.test.ts` + integration test |
| `src/track-mapper.ts` | Track Sound Mapper suggestion heuristics + save/load. | `tests/track-mapper.test.ts` |
| `src/engine.ts` | Thin Web Audio runtime layer (`scheduleSong`) — the only file that touches `AudioContext`; builds/starts oscillator nodes only. Schedules the whole song at once: for short material and offline rendering. | `tests/midi-forge-integration.test.ts` |
| `src/song-scheduler.ts` | Just-in-time scheduling for real-time playback (`startSongScheduler`): keeps only the next few seconds of notes in the audio graph and releases finished voices, so the graph is bounded by how dense the music is, not how long the song is. | `tests/song-scheduler.test.ts` |
| `src/player.ts` | Transport-control player (`createPlayer`): play/pause/resume/stop/seek, per-track volume, a real 3-band EQ (`BiquadFilterNode` chain) in the signal path. Additive, built on the same note-scheduling model as `engine.ts`. | `tests/player.test.ts` |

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
API) parses back to the exact same note count, every note resolves to a concrete, non-silent
oscillator assignment, and the engine actually builds and starts real Web Audio oscillator nodes
(recorded start/stop calls, one pair per note, correct timing) for every one of them.

## Reference: the original player
Lewis built an earlier version of this before bworlds existed — a late-90s MIDI player restored
with Web Audio. Design carried forward (and now real, tested code, not just inspection notes):
- **Oscillator-only playback**: sine/triangle/square/sawtooth waves for every melodic note, plus a
  small set of synthesized drum-kit voices (`resolveDrumWaveform` — drums never get pitch-shifted
  into melodic territory, nearest-match if no dedicated voice exists for the exact note).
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

## Other playback approaches considered — NOT what this package currently ships, still Lewis's call
The pure-oscillator engine (above) is this package's current, shipped approach. Other real avenues
remain on the table, unchanged from the original tracking issue:

### Option A: a properly, clearly licensed sample library or original recordings
Real sampled or synthesized audio is the long-term goal. The path there is either originally
recorded/synthesized audio, or adopting an open sample library whose license is clearly compatible
with redistribution in this package — not something assumed license-clean without checking.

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

This package ships the pure-oscillator approach end-to-end (real tests, real midi-forge
integration) as the current baseline — that doesn't foreclose MOD-embedded or OPL2/CMF playback as
compatibility layers for *other* file formats alongside MIDI, or a properly licensed sample library
down the line; decide those independently if/when there's a real need.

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
exhaustive, corpus-driven approach is exactly why the original player supports more of the format
than most browser MIDI players bother with. This pass added a real integration test (midi-forge
output) and unit tests for the pitch/profile/mapper logic, but has **not** run a broad real-world
MIDI corpus through the parser/engine — that's the natural next step before calling this
production-ready for arbitrary bring-your-own-MIDI use, same methodology Lewis used originally, not
yet repeated here. The same corpus approach applies to MOD-family files if Option B is pursued.

> **Working codename — not yet confirmed by Lewis.**
