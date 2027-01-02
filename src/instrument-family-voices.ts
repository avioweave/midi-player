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
export const pianoFamilyVoice: InstrumentFamilyVoiceHandler = {
  name: 'piano',
  programRange: [0, 7],
  schedule(audioContext, event, shiftedEvent, assignment, context, cache) {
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
  },
};

/** The live registry. Order matters only in that the first matching
 * range wins; today's ranges don't overlap. Add a new family's handler
 * here (and nowhere else) to extend beyond piano. */
export const INSTRUMENT_FAMILY_VOICES: readonly InstrumentFamilyVoiceHandler[] = [pianoFamilyVoice];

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
