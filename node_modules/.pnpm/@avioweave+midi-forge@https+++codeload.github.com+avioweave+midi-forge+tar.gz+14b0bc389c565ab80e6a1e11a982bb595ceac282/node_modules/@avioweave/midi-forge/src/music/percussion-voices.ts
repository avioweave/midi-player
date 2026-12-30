/**
 * Percussion voice table (GM drum-note variants per family).
 *
 * Trimmed port of bworlds' `procedural-music-percussion-voices.ts`:
 * kept the MIDI-relevant fields (id, family, midiNote, name,
 * pitchSemitoneOffset) and the velocity/duration shaping multipliers
 * that matter for a MIDI export (attack/release/detune/pulse-rate
 * analogues collapse into velocity + duration scaling since a GM
 * percussion channel has no per-note timbre). Dropped the
 * `ProceduralInstrumentTimbre`/waveform/harmonic-ratio/filter fields —
 * those existed to drive bworlds' custom Web Audio synth voices, which
 * MIDI Forge does not reimplement (see README "left behind").
 */
export type PercussionFamily = 'kick' | 'snare' | 'cymbals' | 'shaker' | 'hand-percussion';

export type PercussionVoiceId =
  | 'kick-36' | 'kick-35' | 'kick-41'
  | 'snare-38' | 'snare-37' | 'snare-40' | 'snare-39'
  | 'cymbals-49' | 'cymbals-51' | 'cymbals-46' | 'cymbals-42'
  | 'shaker-69' | 'shaker-54' | 'shaker-42' | 'shaker-70'
  | 'hand-percussion-60' | 'hand-percussion-61' | 'hand-percussion-54' | 'hand-percussion-69';

export type PercussionVoiceDefinition = Readonly<{
  id: PercussionVoiceId;
  family: PercussionFamily;
  midiNote: number;
  name: string;
  pitchSemitoneOffset: number;
  velocityMultiplier: number;
  durationMultiplier: number;
}>;

const PERCUSSION_VOICE_PATTERNS: Record<PercussionFamily, readonly PercussionVoiceId[]> = {
  kick: ['kick-36', 'kick-35', 'kick-36', 'kick-41'],
  snare: ['snare-38', 'snare-37', 'snare-40', 'snare-39'],
  cymbals: ['cymbals-49', 'cymbals-51', 'cymbals-46', 'cymbals-42'],
  shaker: ['shaker-69', 'shaker-54', 'shaker-42', 'shaker-70'],
  'hand-percussion': ['hand-percussion-60', 'hand-percussion-61', 'hand-percussion-54', 'hand-percussion-69'],
};

const PERCUSSION_VOICES: Record<PercussionVoiceId, PercussionVoiceDefinition> = {
  'kick-36': { id: 'kick-36', family: 'kick', midiNote: 36, name: 'kick-center', pitchSemitoneOffset: 0, velocityMultiplier: 0.96, durationMultiplier: 1.02 },
  'kick-35': { id: 'kick-35', family: 'kick', midiNote: 35, name: 'kick-deep', pitchSemitoneOffset: -3, velocityMultiplier: 0.9, durationMultiplier: 1.16 },
  'kick-41': { id: 'kick-41', family: 'kick', midiNote: 41, name: 'floor-tom', pitchSemitoneOffset: 4, velocityMultiplier: 1.04, durationMultiplier: 0.94 },
  'snare-38': { id: 'snare-38', family: 'snare', midiNote: 38, name: 'snare-main', pitchSemitoneOffset: 0, velocityMultiplier: 1, durationMultiplier: 1 },
  'snare-37': { id: 'snare-37', family: 'snare', midiNote: 37, name: 'snare-rim', pitchSemitoneOffset: 3, velocityMultiplier: 0.92, durationMultiplier: 0.76 },
  'snare-40': { id: 'snare-40', family: 'snare', midiNote: 40, name: 'snare-electric', pitchSemitoneOffset: -2, velocityMultiplier: 1.06, durationMultiplier: 1.24 },
  'snare-39': { id: 'snare-39', family: 'snare', midiNote: 39, name: 'snare-clap', pitchSemitoneOffset: 5, velocityMultiplier: 1.1, durationMultiplier: 0.82 },
  'cymbals-49': { id: 'cymbals-49', family: 'cymbals', midiNote: 49, name: 'crash', pitchSemitoneOffset: 7, velocityMultiplier: 1.08, durationMultiplier: 1.28 },
  'cymbals-51': { id: 'cymbals-51', family: 'cymbals', midiNote: 51, name: 'ride', pitchSemitoneOffset: 9, velocityMultiplier: 1.0, durationMultiplier: 1.42 },
  'cymbals-46': { id: 'cymbals-46', family: 'cymbals', midiNote: 46, name: 'open-hat', pitchSemitoneOffset: 4, velocityMultiplier: 0.96, durationMultiplier: 0.9 },
  'cymbals-42': { id: 'cymbals-42', family: 'cymbals', midiNote: 42, name: 'closed-hat', pitchSemitoneOffset: 2, velocityMultiplier: 0.88, durationMultiplier: 0.64 },
  'shaker-69': { id: 'shaker-69', family: 'shaker', midiNote: 69, name: 'cabasa', pitchSemitoneOffset: 2, velocityMultiplier: 0.9, durationMultiplier: 0.78 },
  'shaker-54': { id: 'shaker-54', family: 'shaker', midiNote: 54, name: 'tambourine-jingle', pitchSemitoneOffset: 1, velocityMultiplier: 0.94, durationMultiplier: 0.92 },
  'shaker-42': { id: 'shaker-42', family: 'shaker', midiNote: 42, name: 'hat-shake', pitchSemitoneOffset: 0, velocityMultiplier: 0.86, durationMultiplier: 0.66 },
  'shaker-70': { id: 'shaker-70', family: 'shaker', midiNote: 70, name: 'maraca', pitchSemitoneOffset: 3, velocityMultiplier: 0.98, durationMultiplier: 0.6 },
  'hand-percussion-60': { id: 'hand-percussion-60', family: 'hand-percussion', midiNote: 60, name: 'high-bongo', pitchSemitoneOffset: 5, velocityMultiplier: 0.96, durationMultiplier: 0.72 },
  'hand-percussion-61': { id: 'hand-percussion-61', family: 'hand-percussion', midiNote: 61, name: 'low-bongo', pitchSemitoneOffset: 1, velocityMultiplier: 1.02, durationMultiplier: 1.24 },
  'hand-percussion-54': { id: 'hand-percussion-54', family: 'hand-percussion', midiNote: 54, name: 'tambourine-hit', pitchSemitoneOffset: 3, velocityMultiplier: 0.9, durationMultiplier: 1.18 },
  'hand-percussion-69': { id: 'hand-percussion-69', family: 'hand-percussion', midiNote: 69, name: 'cabasa-tap', pitchSemitoneOffset: 2, velocityMultiplier: 1.06, durationMultiplier: 0.7 },
};

export function isPercussionFamily(family: string): family is PercussionFamily {
  return (
    family === 'kick' || family === 'snare' || family === 'cymbals' ||
    family === 'shaker' || family === 'hand-percussion'
  );
}

export function resolvePercussionVoice(options: {
  family: PercussionFamily;
  noteIndex: number;
}): PercussionVoiceDefinition {
  const pattern = PERCUSSION_VOICE_PATTERNS[options.family];
  const patternIndex = ((options.noteIndex % pattern.length) + pattern.length) % pattern.length;
  const voiceId = pattern[patternIndex] ?? pattern[0] ?? 'kick-36';
  return PERCUSSION_VOICES[voiceId];
}

export function resolvePercussionVoiceById(id: PercussionVoiceId): PercussionVoiceDefinition {
  return PERCUSSION_VOICES[id];
}

export function listPercussionVoicesForFamily(
  family: PercussionFamily
): readonly PercussionVoiceDefinition[] {
  const seen = new Set<PercussionVoiceId>();
  return PERCUSSION_VOICE_PATTERNS[family]
    .filter((voiceId) => {
      if (seen.has(voiceId)) return false;
      seen.add(voiceId);
      return true;
    })
    .map((voiceId) => resolvePercussionVoiceById(voiceId));
}
