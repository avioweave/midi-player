/**
 * Synth Brass 1/2, GM programs 62-63 (0-indexed): the two programs
 * `brass-family-voices.ts` explicitly excludes from its physically-modeled
 * lip-reed brass family (see that file's top-of-file docs, point "62 Synth
 * Brass 1, 63 Synth Brass 2 ... out of scope for a physically-modeled brass
 * voice"). These two GM patches are, BY NAME AND BY DESIGN, an ELECTRONIC
 * subtractive-synth EMULATION of a brass section -- not a lip-reed/bore
 * instrument at all -- so this file reuses the shared classic-analog
 * subtractive-synth engine (`subtractive-synth-voice.ts`, the same
 * VCO -> VCF -> VCA signal path Synth Bass 1/2 and Synth Strings 1/2 use)
 * with a brass-appropriate envelope and oscillator choice, rather than
 * writing a second additive/physical model next to the real one.
 *
 * What makes a "synth brass" patch read as brass-ish rather than generic
 * (classic analog-synth patch-design literature, same citation class as
 * `docs/subtractive-synth-research.md`):
 *
 * - A bright sawtooth (or a detuned pair) through a resonant lowpass whose
 *   cutoff envelope has a MODERATE attack (tens of milliseconds, not the
 *   near-instant pluck/pick attack a synth-bass patch uses) -- emulating a
 *   brass section's own breath-driven swell into a note, not instantly
 *   "on" [1][2].
 * - A SUSTAINED filter/amplitude hold once the attack settles, rather than
 *   the fast pluck-and-decay envelope shape of `SYNTH_BASS_1_PROFILE`/
 *   `SYNTH_BASS_2_PROFILE` -- classic polyphonic synth-brass patches
 *   (Oberheim/Roland/Sequential-style "brass" presets) are played like
 *   sustained chords/stabs, held at a steady level for as long as the key
 *   is down, the electronic analogue of a brass section continuing to blow
 *   [1][2].
 * - A two-oscillator slight detune for ensemble-like thickness/movement,
 *   the same "stacked-oscillator" device `SYNTH_BASS_2_PROFILE` and several
 *   `ensemble-family-voices.ts` pad profiles use, here standing in for a
 *   whole SECTION of synth voices rather than a single instrument (unlike
 *   the real, physically-modeled Brass Section program 61's actual multi-
 *   player unison detune in `brass-family-voices.ts`'s
 *   `BRASS_SECTION_PROFILE`, which detunes real lip-reed oscillators
 *   instead of a synth oscillator pair).
 *
 * See `docs/synth-brass-research.md` for the full citation-backed framing.
 * Deliberately additive and separate from `engine.ts` /
 * `instrument-family-voices.ts` / `subtractive-synth-voice.ts` /
 * `brass-voice.ts` / `brass-family-voices.ts`: this file does not modify
 * any of them.
 */
import type { NoteEvent, PlaybackAssignment } from './types.ts';
import type { AudioContextLike, ScheduledVoice } from './engine.ts';
import type { InstrumentFamilyVoiceContext, InstrumentFamilyVoiceHandler } from './instrument-family-voices.ts';
import { scheduleSubtractiveSynthVoice, type SubtractiveSynthProfile } from './subtractive-synth-voice.ts';

/** GM program numbers (0-indexed) this module dispatches on. */
const SYNTH_BRASS_1_PROGRAM = 62;
const SYNTH_BRASS_2_PROGRAM = 63;

/**
 * Synth Brass 1, GM program 62: a single bright sawtooth through a
 * resonant lowpass with a moderate (brass-swell-like) filter-and-amplitude
 * attack, then a SUSTAINED hold at a high sustain fraction -- the classic
 * held-chord "synth brass stab/pad" patch shape [1][2]. No second
 * oscillator: this is the plainer, more "single analog brass" preset most
 * GM soundbanks give program 62 relative to 63.
 */
export const SYNTH_BRASS_1_PROFILE: SubtractiveSynthProfile = {
  name: 'synth-brass-1',
  waveform: 'sawtooth',
  secondOscillatorDetuneCents: 0,
  filterBaseHz: 500,
  filterEnvAmountHz: 3200,
  filterEnvAttackSeconds: 0.05,
  filterEnvDecaySeconds: 0.12,
  filterSustainFraction: 0.6,
  filterReleaseSeconds: 0.12,
  resonanceQ: 4,
  ampAttackSeconds: 0.04,
  ampDecaySeconds: 0.05,
  ampSustainLevel: 0.92,
  ampReleaseSeconds: 0.12,
  level: 0.19,
};

/**
 * Synth Brass 2, GM program 63: the two-oscillator, slightly-detuned
 * "ensemble" variant most GM soundbanks give program 63 relative to 62 --
 * same moderate-attack/sustained-hold envelope shape, a slightly faster
 * attack and brighter filter sweep (many "synth brass 2" presets read a
 * touch punchier/more present than "1"), and a detuned second oscillator
 * for section-like thickness/beating (module docs point 3).
 */
export const SYNTH_BRASS_2_PROFILE: SubtractiveSynthProfile = {
  name: 'synth-brass-2',
  waveform: 'sawtooth',
  secondOscillatorDetuneCents: 11,
  filterBaseHz: 550,
  filterEnvAmountHz: 3800,
  filterEnvAttackSeconds: 0.035,
  filterEnvDecaySeconds: 0.1,
  filterSustainFraction: 0.68,
  filterReleaseSeconds: 0.1,
  resonanceQ: 5,
  ampAttackSeconds: 0.03,
  ampDecaySeconds: 0.04,
  ampSustainLevel: 0.95,
  ampReleaseSeconds: 0.1,
  level: 0.19,
};

function resolveSynthBrassProfile(program: number): SubtractiveSynthProfile {
  if (program === SYNTH_BRASS_2_PROGRAM) return SYNTH_BRASS_2_PROFILE;
  return SYNTH_BRASS_1_PROFILE;
}

/** Builds the `ScheduledVoice` shape `createSongNoteScheduler()` expects
 * from the subtractive-synth model's own return value -- same adaptation
 * `bass-extended-voices.ts`'s `scheduleSynthBassVoice()` does for Synth
 * Bass 1/2. */
function scheduleSynthBrassAsVoice(
  event: NoteEvent,
  assignment: PlaybackAssignment,
  synthVoice: ReturnType<typeof scheduleSubtractiveSynthVoice>
): ScheduledVoice {
  return {
    event,
    startTime: synthVoice.startTime,
    stopTime: synthVoice.stopTime,
    assignment,
    source: null,
  };
}

/** Synth Brass 1/2, GM programs 62-63: a single registry entry covering
 * exactly the two programs `brassFamilyVoice` (`brass-family-voices.ts`)
 * deliberately leaves out. */
export const synthBrassFamilyVoice: InstrumentFamilyVoiceHandler = {
  name: 'synth-brass',
  programRange: [SYNTH_BRASS_1_PROGRAM, SYNTH_BRASS_2_PROGRAM],
  schedule(audioContext: AudioContextLike, event, shiftedEvent, assignment, context: InstrumentFamilyVoiceContext) {
    const profile = resolveSynthBrassProfile(event.program);
    const synthVoice = scheduleSubtractiveSynthVoice(audioContext, shiftedEvent, profile, { destination: context.destination });
    return scheduleSynthBrassAsVoice(event, assignment, synthVoice);
  },
};

/** Single-entry array, kept for symmetry with `BRASS_FAMILY_VOICES`/
 * `BASS_EXTENDED_VOICES` so a caller can splice every one of this module's
 * handlers into `INSTRUMENT_FAMILY_VOICES` (`instrument-family-voices.ts`)
 * at once -- that file itself is not touched here. */
export const SYNTH_BRASS_VOICES: readonly InstrumentFamilyVoiceHandler[] = [synthBrassFamilyVoice];
