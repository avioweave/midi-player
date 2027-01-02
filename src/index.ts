export { parseMidiFile } from './midi-parser.ts';
export {
  GENERAL_MIDI_PROGRAM_NAMES,
  DRUM_NAMES,
  getDrumName,
  getProgramMeaning,
  isDrumBankSelected,
  isPercussionEvent,
  resolveEffectiveProgram,
} from './program-profiles.ts';
export {
  semitonesToPlaybackRate,
  resampleRateForNote,
  midiNoteToFrequencyHz,
  pitchBendValueToSemitones,
} from './pitch.ts';
export {
  WAVEFORM_DEFS,
  DRUM_WAVEFORM_DEFS,
  DRUM_FALLBACK_MAP,
  resolveDrumWaveform,
  normalizeTrackSoundChoice,
  resolvePlaybackAssignment,
} from './sample-bank.ts';
export {
  suggestSoundChoice,
  getSoundChoiceRole,
  saveTrackSoundMapper,
  loadTrackSoundMapper,
} from './track-mapper.ts';
export { scheduleSong, createSongNoteScheduler } from './engine.ts';
export type { ScheduleSongOptions } from './engine.ts';
export { startSongScheduler, DEFAULT_LOOKAHEAD_SECONDS, DEFAULT_TICK_INTERVAL_MS } from './song-scheduler.ts';
export type { SongScheduler, SongSchedulerOptions } from './song-scheduler.ts';
export {
  pianoFamilyVoice,
  INSTRUMENT_FAMILY_VOICES,
  resolveInstrumentFamilyVoice,
} from './instrument-family-voices.ts';
export type {
  InstrumentFamilyVoiceContext,
  InstrumentFamilyVoiceHandler,
} from './instrument-family-voices.ts';
export {
  schedulePianoSong,
  schedulePianoVoice,
  extractSustainPedalEvents,
  resolveSustainReleaseTime,
  getPianoRegisterProfile,
  velocityToBrightness,
  stretchedPartialFrequencyHz,
  HAMMER_CUTOFF_MIN_HZ,
  HAMMER_CUTOFF_MAX_HZ,
} from './piano-acoustic-voice.ts';
export type {
  PedalEvent,
  PianoRegisterProfile,
  PianoVoiceOscillator,
  ScheduledPianoVoice,
  SchedulePianoVoiceOptions,
  SchedulePianoSongOptions,
  HammerTransient,
} from './piano-acoustic-voice.ts';
export {
  REFERENCE_PITCH_PRESETS,
  resolveReferencePitchHz,
  referencePitchRatio,
  evaluateRegisterDriftCents,
  SLIGHTLY_FLAT_BASS_CURVE,
  SLIGHTLY_SHARP_TREBLE_CURVE,
  UNEVEN_REGISTER_DRIFT_CURVE,
  PRISTINE_TUNING_PROFILE,
  HONKY_TONK_TUNING_PROFILE,
  BADLY_OUT_OF_TUNE_SALOON_PROFILE,
  MOSTLY_FINE_ONE_WEAK_STRING_PROFILE,
  NAMED_TUNING_PRESETS,
  centsToRatio,
  totalBiasCentsForNote,
  wobbleAppliesFor,
  resolveUnisonStringPlan,
} from './tuning-profile.ts';
export type {
  ReferencePitchPresetName,
  ReferencePitch,
  RegisterDriftPoint,
  LooseTightWireFault,
  StretchMultiplier,
  UnisonStringFault,
  HammerFeltFault,
  TuningProfile,
  UnisonStringPlan,
} from './tuning-profile.ts';
export type {
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  OscillatorNodeLike,
  GainNodeLike,
  AudioBufferLike,
  AudioBufferSourceNodeLike,
  BiquadFilterNodeLike,
  ScheduledVoice,
} from './engine.ts';
export {
  GM_FAMILIES,
  buildGmInstrumentCatalog,
  catalogEntriesForFamily,
  gmFamilyBySlug,
} from './gm-instrument-catalog.ts';
export type { GmFamily, GmInstrumentCatalogEntry } from './gm-instrument-catalog.ts';
export { createPlayer } from './player.ts';
export type {
  PlayerState,
  PlayerOptions,
  PlayerController,
  EqBandControl,
  EqBandOptions,
  EqOptions,
} from './player.ts';
export type {
  MidiEventType,
  NoteEvent,
  InfoEvent,
  TrackSummary,
  TempoMapEntry,
  TextMetadata,
  ParsedSong,
  ProgramProfile,
  WaveformName,
  TrackSoundChoice,
  TrackSoundMap,
  NormalizedSoundChoice,
  PlaybackAssignment,
} from './types.ts';
export type { TrackSoundMapperSaveFile } from './track-mapper.ts';
export type { DrumWaveformDefinition } from './sample-bank.ts';
