# General MIDI 128-instrument index — design note

**Design principle (register-dependent character):** the Piano family's
real voice model varies its timbral/harmonic character by register — the
stiff-string inharmonicity coefficient `B` runs from about `0.00015` in
the bass up to `0.0022` in the treble (`getPianoRegisterProfile()` in
`src/piano-acoustic-voice.ts`), because a real piano's physically
shorter, stiffer high strings really do behave differently from its
long, loose bass strings. This isn't a piano-specific quirk: strings,
winds, and most other acoustic families have genuinely
**register-dependent physics** (a violin's G string and E string don't
just differ in pitch; a flute's low and high registers have different
breath/embouchure demands and different relative harmonic strength,
etc. — see the per-family notes below for what's actually documented per
family). As other families eventually get their own dedicated voice
models beyond the oscillator fallback, they should vary timbral/harmonic
character by register the same way, where the physical literature
supports it, rather than applying one fixed timbre scaled only by pitch.
This page states the principle; it does not implement it for any family
besides Piano in this pass.

One concrete, informal data point for the principle above: the project
owner's own Roland FP-30X digital piano audibly changes character going
up the keyboard, which he attributes to the same register-dependent
string physics this repo's Piano voice already models — see
`families/piano.md`'s "Real-world confirmation" section for the full
framing (kept explicitly separate from the academic citations there).

This catalog enumerates all 128 General MIDI programs (0-127), grouped
into the 16 standard GM families of 8 programs each. The grouping and
names are the fixed GM 1 spec
(MIDI Association, "General MIDI 1 Sound Set", https://midi.org/general-midi);
this package's own copy of the name table lives in
`src/program-profiles.ts`'s `GENERAL_MIDI_PROGRAM_NAMES`, and the
family/voice-model-status grouping is computed mechanically (not
hand-maintained) by `src/gm-instrument-catalog.ts`, so it can never
silently drift from `src/instrument-family-voices.ts`'s real registry.

## The 16 families

| # | Family | Programs | Research page | Voice model |
|---|---|---|---|---|
| 1 | Piano | 0-7 | [families/piano.md](families/piano.md) | **Real model** (additive, inharmonic, pedal-aware) |
| 2 | Chromatic Percussion | 8-15 | [families/chromatic-percussion.md](families/chromatic-percussion.md) | Flat oscillator fallback |
| 3 | Organ | 16-23 | [families/organ.md](families/organ.md) | Flat oscillator fallback |
| 4 | Guitar | 24-31 | [families/guitar.md](families/guitar.md) | Flat oscillator fallback |
| 5 | Bass | 32-39 | [families/bass.md](families/bass.md) | Flat oscillator fallback |
| 6 | Strings | 40-47 | [families/strings.md](families/strings.md) | Flat oscillator fallback |
| 7 | Ensemble | 48-55 | [families/ensemble.md](families/ensemble.md) | Flat oscillator fallback |
| 8 | Brass | 56-63 | [families/brass.md](families/brass.md) | Flat oscillator fallback |
| 9 | Reed | 64-71 | [families/reed.md](families/reed.md) | Flat oscillator fallback |
| 10 | Pipe | 72-79 | [families/pipe.md](families/pipe.md) | Flat oscillator fallback |
| 11 | Synth Lead | 80-87 | [families/synth-lead.md](families/synth-lead.md) | Flat oscillator fallback (arguably correct by definition for 80-81) |
| 12 | Synth Pad | 88-95 | [families/synth-pad.md](families/synth-pad.md) | Flat oscillator fallback |
| 13 | Synth Effects | 96-103 | [families/synth-effects.md](families/synth-effects.md) | Flat oscillator fallback (no real acoustic target exists) |
| 14 | Ethnic | 104-111 | [families/ethnic.md](families/ethnic.md) | Flat oscillator fallback |
| 15 | Percussive | 112-119 | [families/percussive.md](families/percussive.md) | Flat oscillator fallback |
| 16 | Sound Effects | 120-127 | [families/sound-effects.md](families/sound-effects.md) | Flat oscillator fallback (poor fit for nearly all 8) |

Only **Piano (programs 0-7)** has a real, researched synthesis model
today. Every other family's page above honestly states "no dedicated
voice model yet — falls back to a flat oscillator" rather than inventing
acoustic detail that hasn't actually been researched; several pages (11,
13, 16) also note explicitly where a flat-oscillator fallback either is
a reasonable default (raw synth waveforms) or is a poor fit that a future
model would need to address with noise/sample playback rather than a
pitched voice.

The full 128-row program-by-program table (name, family, program number,
real live voice-model status straight from `buildGmInstrumentCatalog()`)
renders interactively on the main demo page
(`docs/index.html`, "GM instrument index" section) — not duplicated here
as static text, so it can never drift from the real registry the way a
hand-copied table could.
