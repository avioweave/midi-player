/**
 * Per-instrument-family voice model registry.
 *
 * General MIDI groups its 128 programs into 16 families of 8
 * (`program-profiles.ts`'s `GENERAL_MIDI_PROGRAM_NAMES` is the flat
 * 0-127 table; the families are Piano 0-7, Chromatic Percussion 8-15,
 * Organ 16-23, Guitar 24-31, Bass 32-39, Strings 40-47, Ensemble 48-55,
 * Brass 56-63, Reed 64-71, Pipe 72-79, Synth Lead 80-87, Synth Pad 88-95,
 * Synth Effects 96-103, Ethnic 104-111, Percussive 112-119, Sound Effects
 * 120-127). This module is the registry/dispatch point `scheduleSong()`
 * consults to decide whether a note's program has a dedicated, realistic
 * synthesis model instead of the flat single-oscillator fallback in
 * `engine.ts`.
 *
 * Today there is exactly one entry: `pianoFamilyVoice`, covering GM
 * programs 0-7, implemented by the additive/inharmonic/pedal-aware voice
 * in `piano-acoustic-voice.ts` (see `docs/piano-acoustics-research.md`
 * for the acoustic grounding). It is written as a registry entry rather
 * than an `if (program <= 7)` special case inline in `scheduleSong()` so
 * that adding the next family (organ, strings, brass, ...) later means
 * writing a new `InstrumentFamilyVoiceHandler` and pushing it onto
 * `INSTRUMENT_FAMILY_VOICES`, not re-deriving this dispatch logic.
 *
 * A handler only gets to run for a note when (a) nothing in
 * `TrackSoundMap` has explicitly overridden that track's sound (an
 * explicit `program:`/`wave:`/drumkit choice always wins, same as the
 * flat oscillator path always respected), and (b) the note isn't a
 * percussion hit under the active `ProgramProfile` (`isPercussionEvent`)
 * -- channel 10 / bank-selected drum kits always use the existing drum
 * waveform fallback in `sample-bank.ts`, regardless of the raw program
 * number.
 */
import { isPercussionEvent } from './program-profiles.ts';
import { extractSustainPedalEvents, schedulePianoVoice, type PedalEvent } from './piano-acoustic-voice.ts';
import { HONKY_TONK_TUNING_PROFILE, type TuningProfile } from './tuning-profile.ts';
import type { NoteEvent, ParsedSong, PlaybackAssignment, ProgramProfile, TrackSoundMap } from './types.ts';
import type { AudioContextLike, AudioNodeLike, ScheduledVoice } from './engine.ts';
import { brightAcousticPianoVoice, electricGrandPianoVoice } from './struck-string-piano-voice.ts';
import { electricPiano1Voice, electricPiano2Voice } from './tine-piano-voice.ts';
import { harpsichordVoice } from './harpsichord-voice.ts';
import { clavinetVoice } from './plucked-keyboard-voice.ts';
import { calliopeFamilyVoice } from './calliope-voice.ts';
import { GUITAR_BASS_VOICES } from './guitar-bass-voices.ts';
import { ORGAN_VOICES } from './organ-voice.ts';
import { FREE_REED_VOICES } from './free-reed-voice.ts';
import { BOWED_STRING_FAMILY_VOICES } from './bowed-string-family-voices.ts';
import { BRASS_FAMILY_VOICES } from './brass-family-voices.ts';
import { MALLET_PERCUSSION_VOICES } from './mallet-percussion-voice.ts';
import { MUSIC_BOX_DULCIMER_VOICES } from './music-box-dulcimer-voice.ts';
import { REED_WOODWIND_VOICES } from './reed-woodwind-voice.ts';
import { EDGE_TONE_PIPE_VOICES } from './edge-tone-pipe-voice.ts';
// --- BEGIN appended by guitar/bass/strings/ensemble subagent (GM 26,
// 29-32, 36-39, 44, 46-55) -- see each file's own top-of-file docs and
// docs/guitar-distortion-research.md, docs/bass-extended-research.md,
// docs/strings-tail-research.md, docs/ensemble-research.md. ---
import { GUITAR_DISTORTION_VOICES } from './guitar-distortion-voice.ts';
import { BASS_EXTENDED_VOICES } from './bass-extended-voices.ts';
import { STRINGS_TAIL_VOICES } from './strings-tail-voices.ts';
import { ENSEMBLE_FAMILY_VOICES } from './ensemble-family-voices.ts';
// --- END appended by guitar/bass/strings/ensemble subagent ---
import { SYNTH_LEAD_FAMILY_VOICES } from './synth-lead-family-voices.ts';
import { SYNTH_PAD_FAMILY_VOICES } from './synth-pad-family-voices.ts';
import { SYNTH_EFFECTS_FAMILY_VOICES } from './synth-effects-family-voices.ts';
// --- BEGIN appended by percussive/sound-effects subagent (GM 112-127)
// -- see docs/percussive-family-research.md and
// docs/sound-effects-family-research.md. ---
import { PERCUSSIVE_FAMILY_VOICES } from './percussive-family-voices.ts';
import { SOUND_EFFECTS_FAMILY_VOICES } from './sound-effects-family-voices.ts';
// --- END appended by percussive/sound-effects subagent ---
// --- BEGIN appended by synth-brass/ethnic subagent (GM 62-63, 104-111) --
// see each file's own top-of-file docs and docs/synth-brass-research.md,
// docs/ethnic-research.md. ---
import { SYNTH_BRASS_VOICES } from './synth-brass-voices.ts';
import { ETHNIC_FAMILY_VOICES } from './ethnic-family-voices.ts';
// --- END appended by synth-brass/ethnic subagent ---

/** GM program 3, "Honky-tonk Piano" -- see `tuning-profile.ts`'s
 * `HONKY_TONK_TUNING_PROFILE` docs for the research this encodes. Notes on
 * this program get the honky-tonk wide-unison-detuning preset applied
 * automatically, UNLESS the caller explicitly set a `tuningProfile` for
 * this track (an explicit per-track profile always wins over the
 * program-implied default, same precedence `TrackSoundMap` already has
 * over the flat-oscillator fallback). */
const HONKY_TONK_PROGRAM = 3;

/** Per-`scheduleSong()`-call context a handler needs: the whole song (for
 * pulling its own controller data, e.g. CC64 pedal events, out of
 * `infoEvents`), the active track/profile options, and the time offset
 * every note was shifted by. */
export interface InstrumentFamilyVoiceContext {
  song: ParsedSong;
  trackSoundMap: TrackSoundMap;
  profile: ProgramProfile;
  startAt: number;
  /** Per-track player-level mistuning configuration (see
   * `tuning-profile.ts`) -- keyed by `NoteEvent.trackIndex`. */
  tuningProfileByTrack?: Record<number, TuningProfile>;
  /** Where the voice's output goes; `audioContext.destination` when omitted. */
  destination?: AudioNodeLike;
}

/** Resolves the tuning profile a note should actually play with: an
 * explicit per-track profile always wins; otherwise GM program 3
 * ("Honky-tonk Piano") gets the honky-tonk preset automatically (see
 * `HONKY_TONK_TUNING_PROFILE`'s docs for why this is the right default
 * rather than a separate voice); everything else is pristine/undefined. */
function resolveTuningProfileForNote(event: NoteEvent, context: InstrumentFamilyVoiceContext): TuningProfile | undefined {
  const explicit = context.tuningProfileByTrack?.[event.trackIndex];
  if (explicit) return explicit;
  if (event.program === HONKY_TONK_PROGRAM) return HONKY_TONK_TUNING_PROFILE;
  return undefined;
}

/** One instrument family's voice model: an inclusive GM program range
 * plus the function that actually builds/schedules the Web Audio graph
 * for a note in that range. `cache` is a single `Map` created once per
 * `scheduleSong()` call and handed to every handler invocation, so a
 * family can memoize per-channel/per-song state (e.g. the piano family's
 * per-channel sustain-pedal timeline) across notes without recomputing
 * it per note; each family should namespace its own cache keys (the piano
 * handler uses `"piano.<key>"`) since the same map is shared across every
 * registered family. */
export interface InstrumentFamilyVoiceHandler {
  /** Short, stable identifier (used for cache-key namespacing and for
   * tests/debugging) -- not shown to end users. */
  name: string;
  /** Inclusive GM program numbers this handler covers, e.g. `[0, 7]` for
   * the Piano family. */
  programRange: readonly [number, number];
  schedule(
    audioContext: AudioContextLike,
    event: NoteEvent,
    shiftedEvent: NoteEvent,
    assignment: PlaybackAssignment,
    context: InstrumentFamilyVoiceContext,
    cache: Map<string, unknown>
  ): ScheduledVoice;
}

/**
 * The Piano family (GM programs 0-7): routes every note through
 * `schedulePianoVoice()` -- register-dependent inharmonic partials,
 * velocity-driven brightness, the hammer-strike noise transient, and
 * damper/sustain-pedal (CC64)-aware release timing -- instead of the
 * single flat oscillator every other family currently falls back to.
 * Memoizes each MIDI channel's CC64 pedal timeline in `cache` so a song
 * with many piano notes on the same channel only extracts it once.
 */
/** Shared schedule function for both registry entries below (Acoustic
 * Grand, program 0, and Honky-tonk, program 3) -- the exact same
 * schedulePianoVoice()-based logic that has always handled these two
 * programs, UNCHANGED. Split into two single-program
 * `InstrumentFamilyVoiceHandler` entries (rather than kept as one
 * `[0,7]`-range handler) purely so the 6 other, now dedicated, piano-
 * family programs (1, 2, 4, 5, 6, 7) route to their own physically
 * distinct voices below instead of this one claiming the whole range
 * first. */
function schedulePianoFamilyNote(
  audioContext: AudioContextLike,
  event: NoteEvent,
  shiftedEvent: NoteEvent,
  assignment: PlaybackAssignment,
  context: InstrumentFamilyVoiceContext,
  cache: Map<string, unknown>
): ScheduledVoice {
  const cacheKey = 'piano.pedalEventsByChannel';
  let pedalEventsByChannel = cache.get(cacheKey) as Map<number, PedalEvent[]> | undefined;
  if (!pedalEventsByChannel) {
    pedalEventsByChannel = new Map();
    cache.set(cacheKey, pedalEventsByChannel);
  }
  if (!pedalEventsByChannel.has(event.channel)) {
    const shiftedPedalEvents = extractSustainPedalEvents(context.song, event.channel).map((pedal) => ({
      ...pedal,
      start: pedal.start + context.startAt,
    }));
    pedalEventsByChannel.set(event.channel, shiftedPedalEvents);
  }

  const tuningProfile = resolveTuningProfileForNote(event, context);
  const pianoVoice = schedulePianoVoice(audioContext, shiftedEvent, {
    pedalEvents: pedalEventsByChannel.get(event.channel),
    tuningProfile,
    destination: context.destination,
  });

  return {
    event,
    startTime: pianoVoice.startTime,
    stopTime: pianoVoice.stopTime,
    assignment,
    source: null,
    pianoVoice,
  };
}

/** GM program 0 ("Acoustic Grand Piano"): the original, shipped,
 * unmodified piano voice -- see `schedulePianoFamilyNote()` above.
 * Behavior is byte-for-byte what it has always been; only the registry
 * range narrowed from `[0,7]` to `[0,0]`. */
export const pianoFamilyVoice: InstrumentFamilyVoiceHandler = {
  name: 'piano',
  programRange: [0, 0],
  schedule: schedulePianoFamilyNote,
};

/** GM program 3 ("Honky-tonk Piano"): the same acoustic-grand voice
 * (`schedulePianoFamilyNote()`), with `resolveTuningProfileForNote()`
 * applying `HONKY_TONK_TUNING_PROFILE` automatically -- exactly today's
 * shipped behavior, just split into its own registry entry alongside
 * `pianoFamilyVoice` instead of sharing its `[0,7]` range. */
export const honkyTonkPianoFamilyVoice: InstrumentFamilyVoiceHandler = {
  name: 'honky-tonk-piano',
  programRange: [HONKY_TONK_PROGRAM, HONKY_TONK_PROGRAM],
  schedule: schedulePianoFamilyNote,
};

/** The live registry. Order matters only in that the first matching
 * range wins; every range below is a single, non-overlapping GM program
 * or contiguous sub-family, so order doesn't actually matter today, but
 * is still kept grouped by family for readability. Add a new family's
 * handler here (and nowhere else) to extend further. See
 * `docs/piano-acoustics-research.md`, `docs/electric-piano-clavinet-research.md`,
 * `docs/calliope-acoustics-research.md`, and `docs/plucked-string-research.md`
 * for the acoustic grounding behind each entry. */
export const INSTRUMENT_FAMILY_VOICES: readonly InstrumentFamilyVoiceHandler[] = [
  // Piano family (GM 0-7): split across 6 files, one per genuinely
  // different excitation mechanism (struck string, struck tine, plucked
  // string/keyboard).
  pianoFamilyVoice, // 0: Acoustic Grand Piano (unchanged)
  brightAcousticPianoVoice, // 1: Bright Acoustic Piano
  electricGrandPianoVoice, // 2: Electric Grand Piano
  honkyTonkPianoFamilyVoice, // 3: Honky-tonk Piano (unchanged)
  electricPiano1Voice, // 4: Electric Piano 1 (Rhodes-style tine)
  electricPiano2Voice, // 5: Electric Piano 2 (Wurlitzer-style reed)
  harpsichordVoice, // 6: Harpsichord (plucked string, near-uniform dynamics)
  clavinetVoice, // 7: Clavinet (plucked string, mute-bar release)
  // Lead family (GM 80-87): calliope is a pressure-driven whistle pipe,
  // not a synth lead -- see docs/calliope-acoustics-research.md.
  calliopeFamilyVoice, // 80: Lead 3 (calliope)
  // Guitar (GM 24-31, partial) and Bass (GM 32-39, partial) families:
  // shared plucked-string model -- see docs/plucked-string-research.md.
  ...GUITAR_BASS_VOICES,
  // Organ family (GM 16-19): electromechanical tonewheel (drawbar/
  // percussive) vs. wind-driven flue pipe (rock/church) -- see
  // docs/organ-research.md.
  ...ORGAN_VOICES,
  // Free-reed family (GM 20-23): reed organ, accordion, harmonica, tango
  // accordion -- see docs/free-reed-research.md.
  ...FREE_REED_VOICES,
  // Bowed strings (GM 40-45, partial): violin/viola/cello/contrabass
  // (bowed, 40-43) plus pizzicato (45, reuses the plucked-string model);
  // tremolo (44) deferred as a bowing technique -- see
  // docs/bowed-string-research.md.
  ...BOWED_STRING_FAMILY_VOICES,
  // Brass (GM 56-61, partial): trumpet/trombone/tuba/muted trumpet/
  // French horn/brass section -- see docs/brass-research.md.
  ...BRASS_FAMILY_VOICES,
  // Chromatic Percussion (GM 8-15): struck free-free bars/tubes/tines --
  // see docs/mallet-percussion-research.md.
  ...MALLET_PERCUSSION_VOICES,
  ...MUSIC_BOX_DULCIMER_VOICES,
  // Reed family (GM 64-71): single-reed conical (sax), single-reed
  // cylindrical (clarinet, even-harmonic-suppressed), double reed (oboe/
  // english horn/bassoon) -- see docs/reed-woodwind-research.md.
  ...REED_WOODWIND_VOICES,
  // Pipe family (GM 72-79): edge-tone/fipple excitation, same family as
  // the calliope/organ flue pipes at breath pressure -- see
  // docs/edge-tone-pipe-research.md.
  ...EDGE_TONE_PIPE_VOICES,
  // --- BEGIN appended by guitar/bass/strings/ensemble subagent ---
  // Guitar family tail (GM 26, 29-31): jazz electric guitar, overdriven/
  // distortion waveshaping, and artificial/pinch harmonics -- see
  // docs/guitar-distortion-research.md.
  ...GUITAR_DISTORTION_VOICES,
  // Bass family tail (GM 32, 36-39): acoustic/upright bass, slap bass
  // 1/2, and real subtractive-synth bass 1/2 -- see
  // docs/bass-extended-research.md.
  ...BASS_EXTENDED_VOICES,
  // Strings family tail (GM 44, 46-47): tremolo-bowing technique,
  // orchestral harp, and the inharmonic struck-membrane timpani model --
  // see docs/strings-tail-research.md.
  ...STRINGS_TAIL_VOICES,
  // Ensemble family, all of GM 48-55 (previously entirely unmodeled):
  // detuned bowed-string chorus, synth-pad strings, vowel-formant choir,
  // vocoder-flavored synth voice, and a layered orchestra-hit sforzando
  // burst -- see docs/ensemble-research.md.
  ...ENSEMBLE_FAMILY_VOICES,
  // --- END appended by guitar/bass/strings/ensemble subagent ---
  // Synth Lead family (GM 81-87, partial): 80 (Lead 1, square) is
  // already claimed above by `calliopeFamilyVoice` (likely a pre-
  // existing off-by-one mapping bug -- see docs/synth-lead-research.md
  // and synth-lead-family-voices.ts's top-of-file note; out of scope to
  // fix here). Punchy-ADSR subtractive synthesis, noise-burst "chiff",
  // soft-clip-distortion stand-in, vocal-formant filtering, interval-
  // stacking -- see docs/synth-lead-research.md.
  ...SYNTH_LEAD_FAMILY_VOICES,
  // Synth Pad family (GM 88-95): slow-attack/long-release subtractive
  // and FM synthesis -- see docs/synth-pad-research.md.
  ...SYNTH_PAD_FAMILY_VOICES,
  // Synth Effects family (GM 96-103): filtered-noise droplets, FM
  // sidebands, ring modulation, discrete echo taps, pitch sweeps -- see
  // docs/synth-effects-research.md.
  ...SYNTH_EFFECTS_FAMILY_VOICES,
  // --- BEGIN appended by synth-brass/ethnic subagent ---
  // Brass family tail (GM 62-63): real electronic subtractive-synth
  // emulation of a brass section (not the acoustic lip-reed model
  // `brassFamilyVoice` covers) -- see docs/synth-brass-research.md.
  ...SYNTH_BRASS_VOICES,
  // Ethnic family, all of GM 104-111 (previously entirely unmodeled):
  // sitar/banjo/shamisen/koto (plucked-string reuse), kalimba
  // (cantilevered-tine reuse), bag pipe (free-reed-partial reuse, sustained
  // drone envelope), fiddle (direct violin/bowed-string reuse), shanai
  // (double-reed-partial reuse, buzzier/nasal formant) -- see
  // docs/ethnic-research.md.
  ...ETHNIC_FAMILY_VOICES,
  // --- END appended by synth-brass/ethnic subagent ---
  // --- BEGIN appended by percussive/sound-effects subagent ---
  // Percussive family, all of GM 112-119 (previously entirely
  // unmodeled): pitched metal-bell (tinkle bell/agogo), tuned-partial
  // steelpan, wood-strike woodblock, struck-membrane taiko/melodic tom,
  // electronic synth-drum pitch-sweep, and a reversed-envelope metallic
  // swell for reverse cymbal -- every note here tracks its own MIDI
  // pitch, unlike channel-10 drum-kit percussion -- see
  // docs/percussive-family-research.md.
  ...PERCUSSIVE_FAMILY_VOICES,
  // Sound Effects family, all of GM 120-127 (previously entirely
  // unmodeled, and the hardest family to justify as "real instruments"):
  // genuine noise/synthesis techniques per program (spectral-swept
  // scrape noise, formant-shaped breath noise, brown-noise wave swell,
  // FM bird-chirp sweeps, the real two-tone telephone ring convention,
  // rotor-chop noise, dense stochastic applause bursts, and a single
  // impulsive gunshot transient) rather than defaulting every program to
  // a flat oscillator -- see docs/sound-effects-family-research.md.
  ...SOUND_EFFECTS_FAMILY_VOICES,
  // --- END appended by percussive/sound-effects subagent ---
];

/**
 * Resolves which (if any) registered instrument-family handler should
 * play a given note, honoring track-sound-map overrides and percussion
 * the same way the flat oscillator fallback always has. Returns `null`
 * when no family claims the note's program (everything outside Piano
 * today), in which case `scheduleSong()` uses its existing single-
 * oscillator path -- this registry is additive, not a replacement for
 * that fallback.
 */
export function resolveInstrumentFamilyVoice(
  event: NoteEvent,
  trackSoundMap: TrackSoundMap,
  profile: ProgramProfile
): InstrumentFamilyVoiceHandler | null {
  if (trackSoundMap[event.trackIndex] !== undefined) return null;
  if (isPercussionEvent(event, profile)) return null;
  return INSTRUMENT_FAMILY_VOICES.find((handler) => event.program >= handler.programRange[0] && event.program <= handler.programRange[1]) ?? null;
}
