# Roadmap: sound design options

This package currently plays every General MIDI program through pure oscillator synthesis (sine/
triangle/square/sawtooth), with a small set of synthesized drum-kit voices for percussion. That's
the shipped baseline. Other avenues for richer sound, kept here rather than in the README:

## A. A properly licensed sample library, or original recordings
The long-term goal for richer sound: either originally recorded/synthesized audio, or an open
sample library with a license that's clearly compatible with redistribution — verified, not
assumed.

## B. MOD-family playback (self-contained samples)
Tracker formats (MOD/XM/S3M/IT) embed their own samples in the file, so there's no soundbank to
license. Worth a compatibility layer alongside MIDI.

## C. OPL2 FM-chip emulation + CMF
A real, working, self-authored OPL2 (YM3812) FM-synthesis emulator already exists in the
GameMaker: Sandbox Edition project (`~/dev/GameMaker-patchwork/web/src/audio/opl.ts`), a
clean-room implementation with no third-party code adapted. It plays `.CMF` files (DOS Sound
Blaster FM format) with per-instrument FM patches. Since FM patches are parameter sets, not
recordings, there's no soundbank-licensing exposure. Porting this emulator (or its instrument-patch
approach) into this package is a de-risked option — though the FM instrument set is limited
compared to a real sampled soundbank, and the stock patches carry a distinct 90s-DOS-game
character that may or may not fit this project's aesthetic.

None of these foreclose the others — a properly licensed sample library, MOD-embedded playback,
and OPL2/CMF can all coexist as alternatives for different file formats or quality tiers.
