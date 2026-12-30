# AvioWeave MIDI Player

<img src="icon.svg" width="72" height="72" alt="icon" align="right">


A standalone, npm-packageable browser MIDI player: plays MIDI by pitch-shifting a small set of synthesized/recorded samples, no third-party soundbank.

Part of the [AvioWeave](https://github.com/avioweave) family.

## Status: real, tested TypeScript package — merged to main

A working npm package extracted from Lewis's original browser MIDI player, with 54 passing
automated tests, including a real integration test against
[avioweave/midi-forge](https://github.com/avioweave/midi-forge)'s actual generator output. See
`avioweave/avioweave#22` for the tracking issue.

## Quick start

```bash
pnpm install
pnpm test        # 54 tests: pitch / zone selection / GM-GS-XG-game profiles / track mapper / parser / midi-forge integration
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
- **No licensed soundbank, now multi-zone**: pitch-shifts a small set of recorded/derived samples
  per instrument program across the needed MIDI note range (program 35 "Fretless Bass", program 50
  "String Ensemble 1", program 99 "FX 6 (goblins)") — the 'alter one sound for all the notes'
  approach Lewis originally described, now evolved per his explicit direction (see "Sound design:
  multi-zone samples" below) into 5 small zone samples per instrument instead of one. The 3
  *original* `.ogg` samples in `assets/samples/` are copied as-is from Lewis's own
  the original player repo (his own recordings/synthesis, same owner — no third-party licensing
  question); the additional zone samples are derived offline from those same 3 originals (see
  below) — still no third-party soundbank.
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

## Sound design: multi-zone samples (Lewis's confirmed direction, 2026-12-30)
The original design pitch-shifted **one** recorded sample per instrument program across its
*entire* needed note range — simple and lightweight, but large pitch-shift ratios (several octaves
in either direction) sound unnatural, especially on sustained tones like the string ensemble.

Lewis's own words on this (paraphrased from the original tracking issue): the single-sample
pitch-shift was a lightweight approach so he didn't have to create many audio files; if the
soundbank can stay lightweight while supporting different shifts, it's fine to expand the sample
library a bit rather than just shifting one pitch across everything. **This is now his confirmed
direction** — multi-zone, still lightweight, explicitly **not** a full chromatic soundbank or
per-note recordings, and **not** a third-party soundbank. This was an open question in earlier
revisions of this README; it isn't anymore.

The first multi-zone pass shipped 3 zones per program, 24 semitones (2 octaves) apart. Lewis was
then asked directly whether he wanted that spacing tighter for a more natural sound, and replied
**"yes, more natural sound please"** — a second, explicit follow-up request (not an open question
this time). This pass tightens the layout to **5 zones per program, 12 semitones (1 octave)
apart**, per that request.

Concretely, each of the 3 covered GM programs now has **5 zones** (the original real recording
plus 4 derived ones) instead of 3, `INSTRUMENT_SAMPLES[program].zones` in `src/sample-bank.ts`,
each zone 12 semitones (1 octave) apart from its neighbour:

| Program | Zone roots (low → high) | Covered range before the live shift exceeds ±half an octave |
|---|---|---|
| 35 "Fretless Bass" | F0 (17) / F1 (29) / **F2 (41, original recording)** / F3 (53) / F4 (65) | notes 11–71 |
| 50 "String Ensemble 1" | G2 (43) / G3 (55) / **G4 (67, original recording)** / G5 (79) / G6 (91) | notes 37–97 |
| 99 "FX 6 (goblins)" | C2 (36) / C3 (48) / **C4 (60, original recording)** / C5 (72) / C6 (84) | notes 30–90 |

`resolveZoneForNote()` (`src/sample-bank.ts`) picks whichever zone's root is nearest the note
actually being played (ties break toward the lower zone), *before* `pitch.ts`'s
`resampleRateForNote()` ever computes a playback rate — so with this 12-semitone spacing, no note
in a program's covered range is ever more than 6 semitones (half an octave) from the sample
actually backing it. That tighter "max ~6 semitones" target (down from ~12 in the previous pass)
is the whole point: it bounds how far any single pitch-shift has to stretch, for a more natural
sound on sustained tones especially.

### How the new zone samples were derived (not a cheap resample, not third-party audio)
The 4 new zone files per instrument (12 total across the 3 programs) were derived **offline**,
from the 3 *original* real recordings already in `assets/samples/` (the same 3 recordings the
earlier 2-octave-spacing pass also derived from — these are not new recordings), using **ffmpeg's
`rubberband` audio filter** — a phase-vocoder-based time/pitch library (the same one behind the
standalone Rubber Band tool/plugins), not ffmpeg's plain `atempo`/resample filters, specifically
because a phase vocoder reconstructs the signal's phase/transients rather than just stretching the
waveform, so the derived samples don't get the "chipmunk"/"demon voice" formant artifacts a naive
resample would produce.

Two of the four new zones per instrument (the ±2-octave extremes) already existed from the
previous pass and are reused unchanged. The two *new* zones per instrument sit at the ±1-octave
midpoints, each derived directly from that instrument's original recording at exactly ±12
semitones (pitch factor 2.0 / 0.5) — same settings, same approach as the original 2-octave pass,
just a smaller shift per file:

```bash
ffmpeg -i program_35_fretless_bass_f2.ogg \
  -af "rubberband=pitch=2.0:formant=preserved:smoothing=on" \
  -c:a libvorbis -q:a 4 program_35_fretless_bass_f3.ogg   # +12 semitones (pitch factor 2^(12/12)=2.0)

ffmpeg -i program_35_fretless_bass_f2.ogg \
  -af "rubberband=pitch=0.5:formant=preserved:smoothing=on" \
  -c:a libvorbis -q:a 4 program_35_fretless_bass_f1.ogg   # -12 semitones (pitch factor 0.5)
```

(same pattern for the string-ensemble and goblins samples, at the same ±12-semitone/±1-octave
offsets from their respective original roots). `formant=preserved` keeps the derived sample's
timbre from sounding unnaturally "shifted" at the formant level; `smoothing=on` helps on the
sustained string/FX tones. Encoded with the same `libvorbis` quality setting (`-q:a 4`) as the
originals and the previous pass's zone files.

While doing this pass, two zone files from the previous pass were also renamed to correct their
octave-number labels (`program_50_string_ensemble_g1.ogg` → `g2`, note 43 is actually G2 not G1
under standard scientific pitch notation; `program_99_goblins_unicorn_c1.ogg` / `c5.ogg` →
`c2` / `c6`, notes 36/84 are C2/C6) — label-only renames, same audio content, no `rootNote` values
changed.

`assets/samples/` grows from ~813 KB to ~1.37 MB total (15 melodic sample files instead of 9; the
6 drum samples are unchanged) — more files than the previous pass, but still DSP-derived from the
same 3 original recordings, still no third-party soundbank, still small enough to ship in the
package.

### Still an open door: real recorded zone samples
These zone samples (old and new) are DSP-derived from the 3 originals, not freshly recorded — a
legitimate and useful quality step up from stretching one sample across many octaves, but not as
good as Lewis recording (or re-synthesizing) real audio at each zone's root note himself. If he
ever wants to record more source audio, swapping any derived zone file for a real recording at the
same `sampleId`/`rootNote` is a drop-in replacement — no code changes needed, since
`resolveZoneForNote()`/`resampleRateForNote()` don't know or care whether a zone's sample was
derived or recorded.

## Other playback approaches considered — NOT what this package currently ships, still Lewis's call
Multi-zone sample pitch-shifting (above) is this package's confirmed, shipped approach. Two other
real, already-proven-out avenues remain on the table as *alternatives to the whole sample-based
approach*, unchanged from the original tracking issue — these aren't being pursued right now, just
kept here so they aren't lost:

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

This package ships the multi-zone sample-pitch-shift approach end-to-end (real tests, real
midi-forge integration) as Lewis's confirmed direction — that doesn't foreclose MOD-embedded or
OPL2/CMF playback as compatibility layers for *other* file formats alongside MIDI; decide those
independently if/when there's a real need for MOD or CMF file support.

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
