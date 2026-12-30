import { describe, expect, it } from 'vitest';
import { suggestSoundChoice, getSoundChoiceRole, saveTrackSoundMapper, loadTrackSoundMapper } from '../src/track-mapper.ts';
import { normalizeTrackSoundChoice, resolvePlaybackAssignment } from '../src/sample-bank.ts';
import type { NoteEvent, TrackSoundMap } from '../src/types.ts';

function makeEvent(overrides: Partial<NoteEvent> = {}): NoteEvent {
  return {
    trackIndex: 0,
    channel: 0,
    note: 60,
    velocity: 100,
    program: 35,
    bankMsb: 0,
    bankLsb: 0,
    dataEntryMsb: 0,
    channelVolume: 100,
    expression: 127,
    pan: 64,
    sostenuto: 0,
    softPedal: 0,
    resonance: 64,
    releaseTime: 64,
    attackTime: 64,
    brightness: 64,
    reverbSend: 0,
    tremoloDepth: 0,
    chorusSend: 0,
    celesteDepth: 0,
    modulation: 0,
    nrpnLsb: 0,
    nrpnMsb: 0,
    rpnLsb: 127,
    rpnMsb: 127,
    pitchBendSensitivity: 2,
    pitchBendValue: 8192,
    fineTuneSemitones: 0,
    coarseTuneSemitones: 0,
    start: 0,
    duration: 0.5,
    ...overrides,
  };
}

describe('Track Sound Mapper suggestions', () => {
  it('suggests the bass sample for GM bass programs', () => {
    expect(suggestSoundChoice(undefined, { program: 35, channel: 0 })).toBe('program:35');
    expect(suggestSoundChoice(undefined, { program: 33, channel: 0 })).toBe('program:35');
  });

  it('suggests drums for channel 10 or a drum-bank-selected event', () => {
    expect(suggestSoundChoice(undefined, { program: 0, channel: 9 })).toBe('drumkit');
    expect(suggestSoundChoice(undefined, { program: 0, channel: 2, bankMsb: 120, bankLsb: 0 })).toBe('drumkit');
  });

  it('falls back to a name-based suggestion when the program number is unhelpful', () => {
    expect(suggestSoundChoice({ name: 'Epic Bass Line' }, { program: 12, channel: 0 })).toBe('program:35');
    expect(suggestSoundChoice({ name: 'Drum Loop' }, { program: 1, channel: 0 })).toBe('drumkit');
  });

  it('derives a human role label from a normalized choice', () => {
    expect(getSoundChoiceRole('program:35')).toBe('Bass');
    expect(getSoundChoiceRole('program:50')).toBe('Strings');
    expect(getSoundChoiceRole('program:99')).toBe('Atmosphere');
    expect(getSoundChoiceRole('drumkit')).toBe('Drums');
    expect(getSoundChoiceRole('wave:square')).toBe('Lead');
  });
});

describe('Track Sound Mapper save/load', () => {
  it('round-trips a simple per-track override map through save then load', () => {
    const trackSoundMap: TrackSoundMap = {
      0: 'program:35',
      1: 'wave:square',
      2: 'drumkit',
    };

    const serialized = saveTrackSoundMapper(trackSoundMap, 'gm');
    const loaded = loadTrackSoundMapper(serialized);

    expect(loaded.formatVersion).toBe(1);
    expect(loaded.profile).toBe('gm');
    expect(loaded.trackSoundMap).toEqual(trackSoundMap);
  });

  it('round-trips a custom drum-kit mapping object (per-source-note drum overrides)', () => {
    const trackSoundMap: TrackSoundMap = {
      3: { mode: 'drumkit', drumNote: null, drumMap: { 38: 54, 36: 49 } },
    };

    const loaded = loadTrackSoundMapper(saveTrackSoundMapper(trackSoundMap, 'xg'));
    expect(loaded.trackSoundMap[3]).toEqual({ mode: 'drumkit', drumNote: null, drumMap: { 38: 54, 36: 49 } });
    expect(loaded.profile).toBe('xg');

    const normalized = normalizeTrackSoundChoice(loaded.trackSoundMap[3]);
    expect(normalized.drumMap[38]).toBe(54);
  });

  it('rejects a save file with the wrong format version or missing fields', () => {
    expect(() => loadTrackSoundMapper(JSON.stringify({ formatVersion: 2, trackSoundMap: {} }))).toThrow();
    expect(() => loadTrackSoundMapper(JSON.stringify({ formatVersion: 1 }))).toThrow();
    expect(() => loadTrackSoundMapper('not json')).toThrow();
  });

  it('a loaded override actually changes playback resolution for its track', () => {
    const event = makeEvent({ trackIndex: 5, program: 99, note: 60 });
    const beforeOverride = resolvePlaybackAssignment(event, {});
    expect(beforeOverride.mode).toBe('sample');

    const loaded = loadTrackSoundMapper(saveTrackSoundMapper({ 5: 'wave:sawtooth' }, 'gm'));
    const afterOverride = resolvePlaybackAssignment(event, loaded.trackSoundMap);
    expect(afterOverride).toMatchObject({ mode: 'wave', waveform: 'sawtooth' });
  });
});
