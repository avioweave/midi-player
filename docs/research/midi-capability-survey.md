# MIDI capability survey: shoomis-soundtrack + bworlds vs. midi-player

Purpose: centralize prior from-scratch MIDI work under `@avioweave/midi-player`.
This is a **survey + migration plan only** — nothing here has been implemented.
It was produced on an isolated branch (`midi-capability-survey`) via `git worktree`
specifically so it doesn't collide with the two other agents concurrently editing
`midi-player`/`midi-editor`'s working copies. Not merged; for review/prioritization.

Scope note: a sibling task is auditing `midi-player`'s own `engine.ts` against the
full MIDI/GM spec in isolation. This document does not repeat that audit — it only
covers what `~/dev/shoomis-soundtrack` and `~/dev/bworlds` already built, and which
of those capabilities `midi-player` is still missing.

---

## 1. Capability inventory: shoomis-soundtrack

Repo: `~/dev/shoomis-soundtrack/src/player/`. This is a vanilla-JS, in-browser MIDI
player ("Dream Soundtrack") with its own from-scratch `.mid` parser, sample+oscillator
playback engine, and a UI for remapping tracks to sounds. It was explicitly the repo
the user called "setup to handle everything."

| # | Capability | Where |
|---|---|---|
| 1 | Full SMF0/1 byte-level parser: meta events (tempo 0x51, track name 0x03, text 0x01 incl. a custom `LYRICDUR:n` convention, copyright 0x02, lyric 0x05, instrument name 0x04, time sig 0x58, key sig 0x59, sequencer-specific 0x7f), running status, var-len quantities, sysex skip | `midi-engine.js` `parseTrack()`, `parseMidiFile()` |
| 2 | Per-channel controller **timeline** (not just last-value): every CC0/1/6/7/10/11/32/66/67/71/72/73/74/91/92/93/94/98/99/100/101/121 tracked with tick+value, looked up by tick at each note-on (`getControlValueAtTick`) | `midi-engine.js` lines ~1650-1750, `getControlValueAtTick()` |
| 3 | **CC121 (All Controllers Off) reset**: snaps the controller timeline back to GM-spec default values (pan=64, expression=127, pedals=0, brightness=64, etc.) at the reset tick | `applyControllerReset()` |
| 4 | RPN timeline (not just NRPN passthrough): tracks RPN MSB/LSB select (CC101/100) + Data Entry (CC6) writes per channel, keyed by `"msb:lsb"`, used for pitch-bend-sensitivity (RPN 0:0), fine tune (RPN 0:1), coarse tune (RPN 0:2) | `buildRpnTimeline()`, `getRpnWriteValueAtTick()`, `getRpnFineTuneAtTick()`, `getRpnCoarseTuneAtTick()` |
| 5 | Pitch bend timeline (per channel, tick-indexed) converted to semitones via the resolved RPN 0:0 sensitivity | `getPitchBendAtTick()`, used in `scheduleEvent()` |
| 6 | **CC74 (brightness) + CC71 (resonance) drive a real lowpass BiquadFilter** per voice (skipped for channel 9/drums) — not just documented, actually wired: `filterCutoff = 900 + (brightness/127)*7200`, `filterQ = (resonance/127)*16` | `scheduleEvent()` ~line 670-680 |
| 7 | **CC10 (pan) via StereoPannerNode**, with graceful fallback (skip panner) if the browser/context lacks `createStereoPanner` | `scheduleEvent()` ~line 684-738 |
| 8 | **CC66 (sostenuto)** scales gain up slightly (+8% at full) and adds to release tail; **CC67 (soft pedal)** scales gain down (-35% at full) — both folded directly into `dynamicGain`/`release`, not just parsed-and-ignored | `scheduleEvent()` ~line 705-719, 757-766 |
| 9 | **CC73 (attack time) / CC72 (release time)** non-linearly rescale the note's attack/release envelope times (different curve above/below the 64 center for each) | `getAttackScale()`, `getReleaseScale()` |
| 10 | **CC91 (reverb send)** extends note release tail (`extraTail = (reverbSend/127)*0.18`) — a cheap proxy for reverb without an actual convolution bus | `scheduleEvent()` ~line 754-767 |
| 11 | **CC92 (tremolo depth)**: adds an LFO (sine osc -> gain) modulating the note's own gain stage (`tremoloStage.gain`), rate nudged up by CC93 (chorus send) | `scheduleEvent()` ~line 789-799 |
| 12 | **CC1 (modulation) + CC94 (celeste depth)**: adds a second LFO feeding the oscillator's/sample's `detune` AudioParam directly (vibrato-style), rate/depth blended from both CCs; skipped for channel 9 | `scheduleEvent()` ~line 801-819 |
| 13 | **Sample-based instrument playback**: 3 looped `.ogg` sample instruments (bass, strings, "goblins"/atmosphere) with explicit loop-start/loop-end points and per-instrument root note/gain/attack/release, alongside 4 plain-waveform fallback instruments (sine/square/triangle/sawtooth) | `instrumentSamples`, `waveformDefs`, `sampleUrls` |
| 14 | **Drum sample kit with nearest-neighbor fallback**: 6 real drum samples (hihat closed/open, crash, ride, tambourine, cabasa) plus a static `drumFallbackMap` covering GM notes 35-69, and a further nearest-numeric-distance fallback (`resolveDrumLikeSample`) for anything not in the static map | `drumSamples`, `drumFallbackMap`, `resolveDrumLikeSample()` |
| 15 | Deduped/shared sample loading across multiple player instances on a page (`sharedSampleState` module-level ArrayBuffer cache + in-flight promise dedup keyed by sample name) | top of `midi-engine.js`, `ensureSampleLoaded()` |
| 16 | Cross-frame singleton "playback coordinator" — registers every controller instance (even across same-origin iframes via `window.top`) so starting one pauses all others | `getPlaybackCoordinator()`, `coordinatorState.claim()` |
| 17 | Lookahead scheduler (`setInterval` tick + 220ms lookahead window) rather than scheduling the whole song up front — keeps memory bounded for long/looping songs and supports seeking | `scheduleAhead()`, `lookAheadSeconds`, `tickMilliseconds` |
| 18 | Song looping built into the scheduler (`nextLoopIndex`, wraps at `parsedSong.duration`) | `scheduleAhead()`, `startPlayback()` |
| 19 | Seek/pause/resume with accurate position tracking or audio-time-based playback origin | `seek()`, `pause()`, `getPlaybackPosition()` |
| 20 | Per-track and per-drum-note mute, plus a mute-key abstraction (`"track:N"` vs `"drum:note"`) so muting one drum note doesn't mute the whole kit | `setTrackMuted()`, `setMuteKey()`, `getEventMuteKey()` |
| 21 | **Instrument/drum audition ("preview") system**: single-shot preview, held/sustained preview (loops a sample or holds an oscillator), and auto-repeated preview (retriggers every 240ms) depending on instrument type, plus a whole-drum-kit preview sequence | `previewSoundChoice()`, `startHeldPreviewSample()`, `startSustainedPreview()`, `startRepeatedPreview()`, `playDrumKitPreview()` |
| 22 | Track Sound Mapper UI: lets a user override any track's sound (to a sample instrument, a raw waveform, or "generated drum kit"), with per-drum-note remapping when the track is channel 9, and a "global mapping bias" that can force every melodic track to one waveform at once | `sound-mapper.js` |
| 23 | Live "current score state" readout (tempo/time-sig/key-sig at the playhead) and a "register state" table (which NRPN/RPN register is currently selected per channel, and its Data Entry value) | `playback-state.js` `updateCurrentScoreState()`, `buildCurrentRegisterStates()` |
| 24 | GM-aware track labeling heuristics: infers a human label for a track from its declared name vs. its detected program/channel, with a comment-like-track-name filter to avoid showing a copyright string as the track name | `music-theory.js` `isCommentLikeTrackName()`, `getProgramMeaning()` |
| 25 | Self-contained `<select>`-driven standalone player widget (mountable into any page) that wraps the whole engine + a `<audio>` element fallback when Web Audio is unavailable | `standalone-player.js`, `createFallbackController()` |

## 2. Capability inventory: bworlds (music-debug MIDI subsystem)

Repo: `~/dev/bworlds/apps/web/src/music-debug-midi*.ts` (+ `general-midi*.ts`,
`docs/music-debug-midi-audit.md`, `docs/todo/midi-style-playback-and-music-debug-player.md`).
This is **not a player** — it is a procedural-music-to-MIDI-file **exporter** with an
exhaustive **round-trip auditor**, built to prove a generated song's exported `.mid`
bytes actually match what was scheduled in-game. The user's own framing ("exhaustive in
figuring out what can be done with a file format and then proving it works") is accurate:
its value is almost entirely in its *export correctness methodology*, not in playback
synthesis (bworlds has no from-scratch synth voices comparable to shoomis's).

| # | Capability | Where |
|---|---|---|
| 1 | From-scratch SMF1 **writer**: header chunk, multi-track chunk encoding, var-len-quantity delta encoding, explicit conductor track + per-role tracks (bass/harmony/lead/percussion on fixed channels 0/1/2/9) | `music-debug-midi.ts` `createMusicDebugMidiFileUnchecked()`, `encodeTrackEvents()`, `encodeVariableLengthQuantity()` |
| 2 | Rich conductor-track metadata: track name, author/arranger/created-date/website/source/sequencer/comments as separate text meta events, tempo (0x51), time signature (0x58) **with real numerator/denominator-power**, key signature (0x59) **with a full major/minor circle-of-fifths accidental-count lookup table**, per-section rehearsal marks (0x06), per-measure chord-cue marker text (0x07) | `buildConductorTrack()`, `MAJOR_KEY_SIGNATURES`/`MINOR_KEY_SIGNATURES` |
| 3 | Per-role track setup: bank-select MSB+LSB (routing to family-grouped "banks" even though GM itself doesn't define these — an internal convention), channel volume (CC7) derived from the loudest scheduled note per role, channel pan (CC10) derived from a shared `resolveMusicStereoPan()` mix-rule function, program change (skipped for percussion channel) | `buildRoleTracks()`, `resolveBankSelectMsb/Lsb()`, `resolveChannelVolume/Pan()` |
| 4 | **Family-gated automation generation**: CC11 (expression) swell/peak/settle envelopes and CC1 (modulation) swell envelopes are only emitted for instrument families that "make sense" for them (strings/pad/organ/violin/flute/trumpet/vocals for expression; same + synth-lead for modulation), gated further by a minimum note duration per role | `buildTrackExpressionEvents()`, `buildTrackModulationEvents()`, `supportsTrackExpressionAutomation()`, `supportsTrackModulationAutomation()`, `resolveMinimumExpressionDurationMs()` |
| 5 | Percussion-family-to-GM-note resolution decoupled from raw note numbers: a family (kick/snare/cymbals/shaker/hand-percussion) + an optional explicit "voice id" resolves to a specific GM percussion MIDI note, with a melodic-track guard (`isMidiPercussionFamily`) | `music-debug-midi-drums.ts` `resolveMidiPercussionNoteNumber()`, `isMidiPercussionFamily()` |
| 6 | A real, typed, queryable **GM program/family table** (16 families x 8 programs, by name) distinct from a flat array — supports "list programs in this family" and "resolve program number -> name+family" as first-class lookups, plus a role->recommended-GM-program mapping (lead/harmony/bass/percussion defaults) | `general-midi.ts` `listGeneralMidiProgramsByFamily()`, `resolveGeneralMidiProgram()`, `resolveGeneralMidiMetadataForRole()` |
| 7 | **Byte-level round-trip auditor**: re-parses its own just-written MIDI bytes (independent minimal reader, not reusing the writer's internal state) and asserts: BPM, duration, measure count, and per-role note counts/pitch-class histograms all match what was scheduled; flags harmony collapsing to single notes, missing chord stacks, chord/bass-root progression "drift" per section, lead-motif exact/varied match-count parity, missing expression automation on long sustained tracks, and flat/narrow velocity usage | `music-debug-midi-audit.ts` `inspectMusicDebugMidiBytes()`, `createMusicDebugMidiExportAudit()` |
| 8 | **Export-blocking validation gate**: the "real" export entry point refuses to produce a file at all if any of 7 independent upstream validators (MIDI export validation, motif validation, timing, percussion, song-DNA, phrase-intent, harmonic-alignment) report invalid, *and* re-validates after writing via the auditor above before returning bytes | `music-debug-midi-file.ts` `createMusicDebugMidiFile()` |
| 9 | Export **variants** (`melody-only`, `harmony-and-bass`, `full`) that both the writer and the auditor consult to include/exclude whole role-tracks consistently | `music-debug-midi-export-variant.ts` (consumed in `buildRoleTracks()` and `resolveAuditRoles()`) |
| 10 | Section-boundary rehearsal marks placed at the real measure-to-tick position of each song section, with dedup against repeated identical chord-cue labels | `buildChordCueEvents()`, `resolveSongMeasureStartTick()` |
| 11 | A large, explicit **design-intent backlog** (`docs/todo/midi-style-playback-and-music-debug-player.md`) for a *shared* playback+export engine: shared tempo/meter maps driving both live playback and export, velocity response curves, articulation model (legato/staccato/accent/vibrato/tremolo) as a patch-level capability flag, voice stealing policy, per-track reverb send bus, and a playback-vs-MIDI-export parity test suite. None of this is implemented yet in bworlds itself — it's aspirational, but it documents what the user explicitly wants a *unified* engine to eventually support. |

---

## 3. Gaps: what midi-player does not have today

Read: `~/dev/midi-player/src/engine.ts`, `instrument-family-voices.ts`,
`piano-acoustic-voice.ts`, `sample-bank.ts`, `program-profiles.ts`, `midi-parser.ts`, `types.ts`.

Baseline already in midi-player (so NOT gaps): SMF parser with tempo/meta events,
per-channel controller+RPN+pitch-bend timelines (`midi-parser.ts` mirrors shoomis's
timeline design closely, including the CC121 reset-to-defaults list — ports item
#2/#3/#4/#5 above already), GM/GS/XG/game program-profile percussion detection
(`program-profiles.ts`), a 6-voice synthesized drum fallback with nearest-note mapping
(`sample-bank.ts`, mirrors shoomis item #14's *structure* though not its *samples*),
and one dedicated instrument-family voice (piano, with CC64 sustain-pedal awareness).

| Gap | Source | midi-player today | Recommendation |
|---|---|---|---|
| **G1. CC74/CC71 lowpass filter is documented but not wired** — `engine.ts`'s own top-of-file comment claims a "low-pass filter driven by CC74/CC71" port, but `scheduleSong()`'s flat-oscillator path creates no `BiquadFilterNode` at all; brightness/resonance are silently dropped. | shoomis item #6 | Ignored (despite the comment) | Port directly: add a lowpass `BiquadFilterNode` per voice in `scheduleSong()`'s fallback path (shoomis's exact formula: `freq = 900 + (brightness/127)*7200`, `Q = (resonance/127)*16`), skipped for percussion the same way shoomis skips channel 9. Small, mechanical, highest-value gap since the engine already parses `brightness`/`resonance` into `NoteEvent` and just throws them away. |
| **G2. No stereo panning.** CC10 is parsed into `NoteEvent.pan` but never consulted by `engine.ts` or `piano-acoustic-voice.ts`. | shoomis item #7 | Ignored | Port: add `audioContext.createStereoPanner?.()` with the same graceful-fallback pattern shoomis uses (plain connect when the context lacks it — relevant for `OfflineAudioContext` test mocks). Cheap, broadly useful for every family, not piano-specific. |
| **G3. No sostenuto (CC66) / soft pedal (CC67) handling anywhere**, including in the piano voice — `piano-acoustic-voice.ts`'s own doc comment explicitly scopes this out as a known follow-up. | shoomis item #8 | Explicitly deferred | Port the *soft pedal* gain scale-down first (general, simple, applies to any family): `softPedalScale = 1 - (softPedal/127)*0.35`. Sostenuto is trickier — it's "hold only currently-down notes," a half-pedal semantic distinct from sustain — recommend porting shoomis's simplification (a small gain/release boost) only as an interim step, with a note that real sostenuto needs per-note "was this note already sounding when CC66 went down" tracking that neither shoomis nor midi-player currently do correctly. |
| **G4. No CC73 (attack) / CC72 (release) envelope-time scaling.** `NoteEvent` doesn't even carry `attackTime`/`releaseTime` fields (shoomis's equivalent `event.attackTime`/`event.releaseTime`); midi-player's parser doesn't track CC73/72 into the note despite already tracking CC74/71/91/92/93/94 similarly. | shoomis item #9 | Not parsed, not applied | Two-part port: (a) add CC73/72 to `midi-parser.ts`'s tracked-controller list and `NoteEvent` (mechanical, same pattern as the other already-ported CCs), (b) port `getAttackScale()`/`getReleaseScale()`'s exact asymmetric curves into `engine.ts`'s envelope scheduling. |
| **G5. No reverb/send bus at all** — CC91 isn't parsed into `NoteEvent`, and there is no shared reverb `ConvolverNode` or even shoomis's cheap release-tail-extension proxy. | shoomis item #10 | Missing entirely | Recommend the *cheap* proxy first (extend release tail by `reverbSend` as shoomis does) as a zero-new-node stopgap, then track a real shared convolution/reverb bus as a separate, larger follow-up (this is explicitly on bworlds's own aspirational todo list too: "Use one shared room reverb bus for the ensemble"). Don't block the cheap win on building the expensive one. |
| **G6. No tremolo (CC92) or modulation/vibrato (CC1, CC94 celeste)** — `NoteEvent.modulation`/`celesteDepth`/`tremoloDepth`/`chorusSend` are all already parsed into the type, but `engine.ts` never reads them — an LFO-into-gain (tremolo) or LFO-into-detune (vibrato) is never created. | shoomis items #11/#12 | Parsed, unused | Direct port candidate: both are small, self-contained (one extra oscillator+gain per voice, only when the CC value is nonzero so silent songs pay nothing), and the fields already exist on `NoteEvent` — this is the single most "just copy the formula over" gap in the whole survey. |
| **G7. No sample-based instrument playback.** midi-player is 100%-oscillator-synthesis by design (`types.ts`'s own comment: "There is no sample playback path... every voice is a synthesized oscillator") — this is an explicit design choice in `engine.ts`'s file header, not an oversight. | shoomis item #13 | By design, not implemented | **Not a gap to close as-is** — recommend leaving this alone unless the user wants to add an opt-in sample-bank layer (analogous to how `piano-acoustic-voice.ts` is opt-in and additive alongside the oscillator path). If pursued, model it the same way: a new `instrument-family-voices.ts` handler that loads/caches an `AudioBuffer` instead of always synthesizing, gated by explicit opt-in so it never becomes a silent network dependency for existing callers. |
| **G8. Drum *sample* kit does not transfer; the fallback-mapping *pattern* already did.** shoomis's real `.ogg` drum samples are shoomis-specific assets; midi-player already has its own synthesized 6-drum-voice nearest-neighbor fallback (`sample-bank.ts`), independently arrived at with the same shape. | shoomis item #14 | Already has an equivalent (synthesized, not sample-backed) | **Not applicable as a migration** — the pattern is already centralized; porting the actual audio assets would tie a general-purpose library to one project's sound design. No action. |
| **G9. No instrument/drum audition ("preview") API.** midi-player has no "play this one sound in isolation" entry point — only `scheduleSong()`/`schedulePianoSong()` for a full song. bworlds's own todo doc independently calls for the same thing ("Instrument Audition" section: single-note/chord/scale/phrase preview per patch). | shoomis item #21; bworlds todo "Instrument Audition" | Missing | Worth porting as a small new exported function, e.g. `previewAssignment(audioContext, assignment, { heldMs })`, reusing the existing `resolvePlaybackAssignment()`/family-voice resolution so a track-sound-mapper UI (if midi-player ever gets one) doesn't need its own playback path. Two independent prior projects wanting this is a signal it's broadly useful, not project-specific. |
| **G10. No lookahead/rolling scheduler or seek/loop support** — `scheduleSong()` schedules every event up front for one fixed `startAt`; there's no `setInterval`-driven rolling window, no pause/resume-from-position, no loop. | shoomis items #17-#19 | Missing (schedules everything immediately) | This is a real gap for "long or looping song" use cases, but it's also the most architecturally invasive item here — it changes `scheduleSong()` from "fire-and-forget" to "stateful transport." Recommend scoping as its own follow-up design (not a drop-in port): shoomis's `scheduleAhead()`/lookahead pattern is a reasonable reference implementation, but midi-player's test-friendly `AudioContextLike` abstraction and family-voice registry need to be threaded through a transport object, which shoomis's monolithic controller doesn't model cleanly enough to copy wholesale. |
| **G11. No byte-level export/round-trip audit pattern in tests.** midi-player only *parses* existing files; it has no writer, so bworlds's exact `inspectMusicDebugMidiBytes()` doesn't port as a feature. But the *testing methodology* — write bytes, re-parse independently, assert scheduled-vs-parsed invariants match exactly — is a pattern worth adopting for midi-player's own parser tests (parse a hand-built byte buffer, assert the resulting `NoteEvent`/`InfoEvent` fields, rather than only testing against a handful of fixture `.mid` files). | bworlds item #7 | N/A (no writer) | **Not a direct capability port** (midi-player doesn't write MIDI) but recommend adopting the *testing pattern*: add a `test-support` helper that builds a minimal valid SMF byte buffer in-memory (header + one track with known events) and round-trips it through `parseMidiFile()`, asserting exact tick/value fidelity — catches parser regressions the fixture-file tests might not exercise (e.g. running-status edge cases, RPN/NRPN interleaving, CC121 reset timing). |
| **G12. No percussion-family voice model** — channel-10 notes all go through the same flat synthesized-drum-waveform fallback in `sample-bank.ts`; there is no per-drum-voice (kick/snare/hat/cymbal/shaker) envelope/synthesis-recipe distinction the way `piano-acoustic-voice.ts` gives piano its own model. bworlds's percussion-family/voice-id abstraction (item #5) and shoomis's distinct drum-sample definitions (item #14) both independently model percussion as "a kit of distinct voices," not one generic hit. | shoomis #14, bworlds #5; also explicitly called out in bworlds's own todo ("Treat percussion as a drum kit instead of one instrument... Let each drum voice use its own synthesis recipe") | One generic synthesized-waveform fallback for all drum notes | Good candidate for the *next* `instrument-family-voices.ts` entry after piano: a `percussionFamilyVoice` handler with a handful of distinct synthesis recipes (short filtered-noise burst for hats/cymbals, pitched-decay oscillator for kick/toms, noise+tone blend for snare) instead of one 6-entry waveform lookup table. This is new synthesis work (neither source repo has from-scratch drum *synthesis*, only samples/lookups), but the "drums are a family of distinct voices, not one voice" architecture is exactly what both prior repos converged on independently — strong signal to build it, even though there's no existing code to literally port. |
| **G13. No track mute/solo or live "register state"/"score state" readouts** — these are player-page UI features (shoomis items #20, #23), not engine capabilities. | shoomis #20, #23 | N/A | **Not applicable to the library itself** — midi-player is a playback *engine*, not a page; mute/solo and live readouts belong in a consuming UI (already possible today since `TrackSoundMap` + `ParsedSong.infoEvents` expose everything such a UI would need). No engine change recommended. |
| **G14. Cross-instance playback coordinator, standalone widget, canvas timeline, track-sound-mapper HTML UI** — all page/app-level, not engine. | shoomis #16, #22, #25 | N/A | **Not applicable** — these are consumer concerns (an app built on top of `@avioweave/midi-player` would implement this itself, same as any Web Audio library leaves "only one thing plays at once" to its host page). |
| **G15. Bank-select-driven "internal bank" routing and export variants** — bworlds assigns bank MSB/LSB per instrument family as an internal convention for its own exporter/synth pairing, and filters tracks by export variant. | bworlds #3, #9 | N/A | **Not applicable** — midi-player doesn't write MIDI and doesn't need an internal bank-routing convention; it already resolves GM program -> sound via `program-profiles.ts`/`sample-bank.ts` directly. No action. |

---

## 4. Priority read for whoever picks this up

Roughly ordered by (value / implementation cost), for a library whose `NoteEvent`
already parses most of the relevant CCs and only needs `engine.ts` to *use* them:

1. **G6** (tremolo/vibrato) and **G1** (brightness/resonance filter) — fields already
   on `NoteEvent`, formulas already proven in shoomis, zero new parser work.
2. **G2** (pan) — same: field exists, one `StereoPannerNode`, done.
3. **G4** (attack/release CC scaling) — needs two new parser fields first, then the
   same envelope-curve port as G1/G2/G6.
4. **G3** (soft pedal) partial port, **G5** (reverb) cheap-proxy-only — smaller wins,
   explicitly flagged as "port the cheap version, defer the expensive real version."
5. **G12** (percussion family voice) and **G9** (audition API) — genuinely new work,
   no literal code to port, but both independently validated by two prior projects
   converging on the same need.
6. **G10** (rolling/seek/loop scheduler) and **G7** (sample playback) — largest,
   most architecturally invasive; treat as their own design proposals, not this
   survey's job to spec in detail.
