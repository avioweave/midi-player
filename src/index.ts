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
  INSTRUMENT_SAMPLES,
  DRUM_SAMPLES,
  DRUM_FALLBACK_MAP,
  WAVEFORM_DEFS,
  resolveDrumSample,
  resolveZoneForNote,
  normalizeTrackSoundChoice,
  resolvePlaybackAssignment,
} from './sample-bank.ts';
export {
  suggestSoundChoice,
  getSoundChoiceRole,
  saveTrackSoundMapper,
  loadTrackSoundMapper,
} from './track-mapper.ts';
export { scheduleSong } from './engine.ts';
export type {
  AudioContextLike,
  AudioBufferLike,
  AudioNodeLike,
  AudioParamLike,
  BufferSourceNodeLike,
  OscillatorNodeLike,
  GainNodeLike,
  ScheduledVoice,
} from './engine.ts';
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
export type { SampleZone, SampleDefinition, InstrumentSampleBank, DrumSampleDefinition } from './sample-bank.ts';
