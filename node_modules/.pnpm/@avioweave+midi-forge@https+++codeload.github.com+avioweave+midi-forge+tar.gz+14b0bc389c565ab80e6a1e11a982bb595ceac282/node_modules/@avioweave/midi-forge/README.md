# AvioWeave MIDI Forge

Seed-driven, genre-extensible procedural instrumental generator for AvioWeave radio stations —
ported out of [Kognabo](https://radio.kognabo.com)'s `bworlds` project (an older, unrelated-to-
AvioWeave game world simulator), where this logic drove in-world ambient music tied to tile
position. Feeds [Airwaves](https://github.com/avioweave/airwaves)' instrumental beds directly.
Part of the [AvioWeave](https://github.com/avioweave) family.

## Status: ported, tested, genre-extended — merged to main

Contains a real port of bworlds' procedural MIDI generator, an explicit seed+genre API replacing
the old tile-world coupling, three example genre presets, a Standard MIDI File exporter, and 33
passing automated tests. See `avioweave/avioweave#18` for the tracking issue and findings. Three
open design questions (melodic fidelity, genre roster, playback format — see "Open design
questions for Lewis" below) are still unresolved and may drive a follow-up pass.

## Quick start

```bash
pnpm install
pnpm test        # 33 tests across hash/modes/phrase/harmony/percussion/generator/midi-export
pnpm typecheck
```

```ts
import { generateSong } from './src/generator.ts';
import { songToMidiBytes } from './src/midi-export.ts';

const song = generateSong({ seed: 'wjfk-104.3-track-17', genre: '80s' });
const midiBytes = songToMidiBytes(song);
// write midiBytes to a .mid file, or feed it straight into a playback engine
```

## Source and what was ported

Source: `/home/ai/.openclaw/workspace-kaylee-arden/bworlds/apps/web/src/` (read-only reference —
nothing there was modified; everything below was copied out and adapted). That project predates
AvioWeave and was worked on by a different agent framework ("openclaw") under historical worker
identities (`kaylee-arden`, `vera-quill-ashgrove`, `wren-calloway`) — irrelevant to this port, noted
here only so nobody mistakes those names for current ownership.

| Ported from (bworlds) | Ported to (here) | Fidelity |
|---|---|---|
| `packages/foundation/src/hash/*.ts` (FNV-1a hash core) | `src/hash/seed.ts` | **Verbatim.** Same `hash2DWithSeed`/`registerHashLabel`/`appendHashSeedLabel`/`appendHashSeedPart` algorithm, byte-for-byte (confirmed against the real `mixHashNumber`/`mixHashCharacter`/`FNV_PRIME`/`HASH_PART_SEPARATOR` source, not reconstructed from memory). Added `deriveSeed()` to turn a plain seed (number or string) into the two-integer pair the hash function expects — see "Old vs new API" below. |
| `procedural-music-modes.ts` | `src/music/modes.ts` | Verbatim (plain data, no world coupling). |
| `procedural-music-scale.ts` | `src/music/scale.ts` | Verbatim (already generic). |
| `procedural-music-phrase-structure.ts` | `src/music/phrase-structure.ts` | Verbatim (already generic). |
| `procedural-music-rhythm-grid.ts` | `src/music/rhythm-grid.ts` | Verbatim (already generic). |
| `procedural-music-chord-progression.ts` | `src/music/chord-progression.ts` | Algorithm verbatim; `{themeId, clusterX, clusterY}` → `{genreId, seed}`. |
| `procedural-music-chord-timeline.ts` | `src/music/chord-timeline.ts` | Algorithm verbatim; same parameter swap. |
| `procedural-music-harmonic-plan.ts` | `src/music/harmonic-plan.ts` | Algorithm verbatim; same parameter swap. |
| `procedural-music-percussion.ts` (groove mechanics) | `src/music/percussion.ts` | Groove mechanics (hash-driven pattern pick, cadence-aware fills, ghost hit, cymbal swell, chord-change kick reinforcement) kept. Per-*region* pattern sets (forest/town/generic) generalized into per-*groove-density* pattern sets — see "left behind". |
| `procedural-music-percussion-voices.ts` | `src/music/percussion-voices.ts` | MIDI-relevant fields (id, family, GM note, pitch offset, velocity/duration shaping) kept; Web-Audio-only timbre fields dropped (not needed for a GM export). |
| `general-midi.ts` | `src/music/general-midi.ts` | Verbatim (the full GM program table + per-role defaults). |
| `general-midi-percussion.ts` | `src/music/general-midi-percussion.ts` | Verbatim (standard GM percussion key map). |
| `procedural-music-song.ts` (`resolveMusicTheme`'s region branches, `resolveProceduralMusicSongDurationMs`) | `src/legacy/legacy-reference.ts` (test-only) | Verbatim, kept *only* as a reference calculator so tests can compute "what would the old system have produced" without pulling in the whole bworlds app — see "Old vs new API" below. |
| `music-debug-midi*.ts` (export/validation/playback debug tooling) | *(concept only — read, not transplanted)* | Studied for what "correct MIDI export" means there (header/track-chunk structure, note-on/off pairing, tempo meta events, role-separated tracks). `src/midi-export.ts` is a fresh, much smaller SMF writer built to the same correctness bar, verified structurally in `tests/midi-export.test.ts`, rather than a transplant of bworlds' ~24KB debug-coupled byte writer (see "left behind"). |

## What was left behind, and why

- **The melodic contour/motif engine** (`procedural-music-harmony.ts`, ~58KB) — bworlds' "where can
  the lead go next" logic was tightly coupled to **world-position motif memory**
  (`procedural-music-location-memory.ts`: "you've been here before, so the tune half-remembers
  itself") and to **NPC motifs** (`procedural-music-npc-motif.ts`: a nearby named townsperson's
  identity seeds a blended motif). Neither concept has *any* meaning for a radio station — there's
  no "world position" and no "nearby NPC." Porting the file faithfully would have meant porting that
  coupling too, or silently deleting half of what made it interesting. Instead, `src/generator.ts`
  reuses the ported harmony/rhythm/phrase pieces (chord progression → timeline → harmonic plan →
  rhythm grid → cadence, all unchanged algorithms) and layers a much simpler seed-driven melody walk
  on top (genre step-pattern contour + chord-tone anchor + a light seed-driven embellishment). This
  is the single biggest fidelity gap in this port — flagged clearly rather than claimed as a full
  port.
- **`procedural-music-npc-motif.ts`** — depends on `@kognabo/town-support`'s `TownNpc`/`getTownNpcs`,
  i.e. actual simulated townspeople. Left behind entirely; no AvioWeave equivalent exists or should.
- **Web Audio synth timbre** (`music-instrument-timbres.ts`, and the timbre-shaping scattered through
  `procedural-music.ts`/`procedural-music-percussion.ts`) — bworlds generated its own oscillator
  patches (waveform, brightness, harmonic ratio, filter cutoff/Q, attack/release) because it played
  audio directly in a browser tab. MIDI Forge's job is to emit a **General MIDI program number per
  role** and let the playback engine's soundfont/synth decide the actual timbre — that's what a GM
  track is *for*. Kept the percussion voice table's MIDI-relevant fields (GM note, pitch offset,
  velocity/duration shaping); dropped the synth-only fields.
- **The ambient runtime engine** (`procedural-music.ts`'s `createMusicController`/`scheduleProceduralMusicNotes`,
  mood/arrangement-by-time-of-day/weather, POI music blending/ducking, the "keep scheduling forever
  as the player walks around" scheduler) — that's a live-world audio controller, not a music
  generator; a radio station doesn't have "time of day" or "nearby POI" inputs. Not ported.
- **`music-debug-*.ts`'s actual byte-writer and debug UI** — kept the *concept* of what correctness
  checks matter (see table above); rewrote the writer itself fresh since the original was wired into
  a debug-snapshot/validation pipeline this repo doesn't reproduce.
- **Dynamics/loudness normalization** (`procedural-music-dynamics.ts`, `procedural-music-loudness.ts`)
  — post-processing for the Web Audio sink's mix, not meaningful for a MIDI export (a DAW/soundfont
  handles final loudness).

## Old vs new API

**Old (bworlds):** the only real "seed" was a tile-world position. `tileKind`/`contextType` picked
one of seven fixed region themes (each bundling a root pitch + mode + step pattern + rhythm pattern
together), and `clusterX`/`clusterY` fed the hash function directly as 2D coordinates — visiting the
same tile position twice gave the identical song back; a different position gave a different one.
There was no "genre" axis at all; getting a new *flavor* meant adding a new region with its own
from-scratch tuning.

```ts
// bworlds
createProceduralMusicSong({
  nowMs, tileKind: 'town', contextType: 'town', clusterX: 12, clusterY: -4, dayProgress: 0.5,
})
```

**New (MIDI Forge):**

```ts
// MIDI Forge
generateSong({ seed: 'wjfk-104.3-track-17', genre: '80s', mood: 'bright', lengthMs: 180_000 })
```

`seed` is any number or string and is the *only* source of "which song" — no tile/world types
anywhere in the signature or the implementation. `genre` picks a `GenrePreset` (tempo, mode, step/
rhythm pattern, groove density, GM program overrides — see `src/genres.ts`); `mood`/`lengthMs` are
optional overrides. `tileKind`, `contextType`, `clusterX`, `clusterY` do not exist in this codebase.

### Structural equivalence check (not bit-for-bit — see above)

Because the melodic micro-algorithm changed (see "left behind"), old and new outputs are **not**
expected to be byte-identical for a "mapped" input — there's no principled note-for-note mapping
between "tile position" and "seed + genre" anyway, since genre has no old-system equivalent. What
*is* verified (`tests/legacy-comparison.test.ts`, backed by `src/legacy/legacy-reference.ts` — a
verbatim, test-only port of the old region-selection and duration-range math) is that both systems:

- are internally deterministic (same input → same output, every time);
- produce songs in the same duration order of magnitude (minutes, not seconds or hours) for
  equivalent inputs;
- produce a sane, non-degenerate phrase count (≥ 1, scales with duration) and note density
  (0.5–10 notes/sec across all four roles) — neither silent nor a sample-spam.

Run it yourself: `pnpm vitest run tests/legacy-comparison.test.ts`.

## Genre extension point

`src/genres.ts` is the whole surface a new genre needs to touch — one `GenrePreset` object:

```ts
{
  id: 'my-new-genre',
  label: 'My New Genre',
  stationFit: 'which Airwaves station this is for',
  modeId: 'natural-minor',       // from src/music/modes.ts
  rootHz: 196,
  tempoBpm: 100,
  stepPattern: [0, 2, 4, 2, 5, 4, 2, 0],   // lead contour, one degree per step
  rhythmPattern: [1, 0.75, 1.25, 1, 1.5, 0.75, 1, 1.25],
  grooveDensity: 'medium',        // 'sparse' | 'medium' | 'busy'
  minDurationMs: 120_000,
  maxDurationMs: 180_000,
  programOverrides: { lead: 73 }, // General MIDI program numbers, per role
}
```

Three presets ship today as a proof the generic core supports more than one style — matching
Airwaves' own planned station lineup (see that repo's README) so the two projects line up without
extra translation:

- **`80s`** — Airwaves' "80s hits" station: Mixolydian, 126 BPM, busy groove, synth lead/strings/bass.
- **`lounge-jazz`** — Airwaves' "hold / lounge jazz" station: a brighter major mode, 92 BPM, sparse
  groove, tenor sax lead over piano and acoustic bass.
- **`aerobics`** — Airwaves' "aerobics / workout" station: major pentatonic, 138 BPM, busy groove,
  synth lead/strings/bass.

None of these are meant to be the *final word* on what "80s" or "lounge jazz" sound like — they're
simple, clearly-labeled presets proving the extension point works, not a finished genre library.
Adding a fourth genre is adding one object here; nothing else in `src/` needs to change.

## What's genuinely new here (not a port)

- The whole `seed`/`genre`/`mood`/`lengthMs` API surface (`src/generator.ts`, `src/genres.ts`).
- `src/midi-export.ts` — a from-scratch Standard MIDI File (type 1) writer, one track per role.
- `deriveSeed()` in `src/hash/seed.ts` — turns a plain seed into the two-integer pair the ported
  hash function expects.
- All 33 tests in `tests/` (adapted to the new API, not a transplant of bworlds' test files, since
  the API shape itself changed).

## Open design questions for Lewis

1. **Melodic fidelity**: is the simplified seed-driven melody walk (contour + chord-tone anchor +
   light embellishment) an acceptable stand-in for bworlds' full motif/contour engine, or does
   Airwaves need something closer to the original's melodic memory/development — just re-keyed to
   "which station, which track slot" instead of "which tile"? This is the one place a from-scratch
   reimplementation stands in for a real port, and it's the one most likely to need another pass.
2. **Genre roster**: three presets are a proof of concept, not a commitment — confirm the actual
   station list (and any additional genres) against Airwaves before investing further tuning time.
3. **Playback format**: this repo stops at raw MIDI bytes. Whether Airwaves wants MIDI directly, a
   rendered-audio pipeline (a soundfont render step), or something else is unscoped here.

## Issue tracking

Findings are posted to `avioweave/avioweave#18`. Merged to `main` on 2026-12-30; still not tagged
or released as a version — the open design questions above (melodic fidelity, genre roster,
playback format) are worth Lewis's input before a first real release.
