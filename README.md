# AvioWeave MIDI Player

<img src="icon.svg" width="72" height="72" alt="icon" align="right">

A standalone browser MIDI player for npm. Every General MIDI program resolves to a synthesized
oscillator voice — there's no sample bank, so there's nothing to license.

Part of the [AvioWeave](https://github.com/avioweave) family.

**Live demo:** https://avioweave.github.io/midi-player/

## Install

```bash
npm install @avioweave/midi-player
```

## Usage

```ts
import { parseMidiFile, createPlayer } from '@avioweave/midi-player';

const bytes = await (await fetch('song.mid')).arrayBuffer();
const song = parseMidiFile(bytes);

const player = createPlayer(new AudioContext(), song);
player.play();
player.onTimeUpdate((ms) => console.log(ms));
```

`createPlayer()` returns full transport control: `play()` / `pause()` / `resume()` / `stop()` /
`seek(ms)`, per-track volume (`setTrackVolume(track, level)`), and a 3-band EQ
(`player.eq.low/mid/high.setGainDb(db)`).

For long songs, prefer `startSongScheduler()` over the lower-level `scheduleSong()` — it keeps
only the next few seconds of notes live instead of building the whole song's audio graph up front,
which scales much better for real-time playback of large files.

## Features

- Pure-oscillator synthesis for all 128 General MIDI programs, plus synthesized percussion voices
- Program-meaning profiles for General MIDI, Roland GS, Yamaha XG, and a heuristic mode for game
  MIDI rips whose program numbers don't follow standard GM assignment
- A Track Sound Mapper for per-track/per-drum-note overrides, with JSON save/load
- Plays any MIDI file from a local file, a fetch, or another tool's output — proven against
  [@avioweave/midi-forge](https://github.com/avioweave/midi-forge)'s generator in this package's
  integration tests

## What's in the package

| Module | What it does |
|---|---|
| `src/midi-parser.ts` | Standard MIDI File reader — notes, tempo map, track summaries |
| `src/program-profiles.ts` | GM/GS/XG/game program-meaning profiles, drum-bank detection |
| `src/pitch.ts` | Pitch-shift math (semitones, Hz, pitch-bend) |
| `src/sample-bank.ts` | Resolves each note to a synthesized oscillator voice |
| `src/track-mapper.ts` | Track Sound Mapper suggestions + save/load |
| `src/engine.ts` | Web Audio scheduling for a whole song at once (`scheduleSong`) |
| `src/song-scheduler.ts` | Just-in-time scheduling for real-time playback (`startSongScheduler`) |
| `src/player.ts` | Transport-control player with per-track volume and a 3-band EQ |

## Development

```bash
npm install
npm test        # vitest
npm run typecheck
```

Longer-term sound-design options (sample libraries, MOD playback, OPL2/FM synthesis) are tracked
in [`docs/roadmap.md`](docs/roadmap.md).

## License

MIT
