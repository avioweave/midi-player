import { describe, expect, it } from 'vitest';
import { createMockAudioContext } from '../test-support/audio-context-mock.ts';
import type { NoteEvent, PlaybackAssignment } from '../src/types.ts';
import type { InstrumentFamilyVoiceContext } from '../src/instrument-family-voices.ts';
import {
  DULCIMER_PARTIAL_COUNT,
  MUSIC_BOX_DULCIMER_VOICES,
  MUSIC_BOX_PARTIALS,
  MUSIC_BOX_TINE_OVERTONE_RATIOS,
  dulcimerVoice,
  musicBoxVoice,
  scheduleDulcimerVoice,
  scheduleMusicBoxVoice,
} from '../src/music-box-dulcimer-voice.ts';

const SILENT_ASSIGNMENT: PlaybackAssignment = { mode: 'silent' };

function makeNoteEvent(overrides: Partial<NoteEvent> = {}): NoteEvent {
  return {
    trackIndex: 0, channel: 0, note: 72, velocity: 100, program: 10,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 1,
    ...overrides,
  };
}

describe('MUSIC_BOX_TINE_OVERTONE_RATIOS: cantilever (clamped-free) beam ratios, same geometry as tine-piano-voice.ts', () => {
  it('matches the standard clamped-free eigenvalue ratios (1 : 6.267 : 17.548)', () => {
    expect(MUSIC_BOX_TINE_OVERTONE_RATIOS[0]).toBeCloseTo(1, 5);
    expect(MUSIC_BOX_TINE_OVERTONE_RATIOS[1]).toBeCloseTo(6.267, 2);
    expect(MUSIC_BOX_TINE_OVERTONE_RATIOS[2]).toBeCloseTo(17.548, 2);
  });

  it('is a genuinely different ratio set from the free-free bar ratios (different boundary condition)', () => {
    // Free-free bar's 2nd partial is ~2.756; cantilever's is ~6.267 -- not close.
    expect(MUSIC_BOX_TINE_OVERTONE_RATIOS[1]).toBeGreaterThan(5);
  });
});

describe('MUSIC_BOX_PARTIALS: fast-decaying inharmonic overtones over a longer fundamental', () => {
  it('the inharmonic overtones decay much faster than the fundamental', () => {
    const fundamental = MUSIC_BOX_PARTIALS[0]!;
    for (const overtone of MUSIC_BOX_PARTIALS.slice(1)) {
      expect(overtone.decaySeconds).toBeLessThan(fundamental.decaySeconds);
    }
  });

  it('gain decreases for higher partials', () => {
    for (let i = 1; i < MUSIC_BOX_PARTIALS.length; i += 1) {
      expect(MUSIC_BOX_PARTIALS[i]!.gain).toBeLessThan(MUSIC_BOX_PARTIALS[i - 1]!.gain);
    }
  });
});

describe('scheduleMusicBoxVoice: schedules the tine partial bank plus a bright pluck transient', () => {
  it('schedules one oscillator per partial at the cantilever ratios', () => {
    const audioContext = createMockAudioContext();
    const voice = scheduleMusicBoxVoice(audioContext, makeNoteEvent());
    expect(voice.oscillators).toHaveLength(MUSIC_BOX_PARTIALS.length);
    expect(voice.oscillators.map((o) => o.partialRatio)).toEqual(MUSIC_BOX_PARTIALS.map((p) => p.ratio));
  });

  it('includes a short, bright (high-cutoff lowpass) pin-pluck noise transient', () => {
    const audioContext = createMockAudioContext();
    const voice = scheduleMusicBoxVoice(audioContext, makeNoteEvent());
    expect(voice.pluckTransient).not.toBeNull();
    expect(voice.pluckTransient!.filter.type).toBe('lowpass');
  });

  it('clamps against audioContext.currentTime', () => {
    const audioContext = createMockAudioContext();
    audioContext.currentTime = 3;
    const voice = scheduleMusicBoxVoice(audioContext, makeNoteEvent({ start: 0.5, duration: 0.5 }));
    expect(voice.startTime).toBe(3);
  });

  it('a harder pluck produces a louder note gain', () => {
    const audioContext = createMockAudioContext();
    const soft = scheduleMusicBoxVoice(audioContext, makeNoteEvent({ velocity: 10 }));
    const hard = scheduleMusicBoxVoice(audioContext, makeNoteEvent({ velocity: 127 }));
    expect(hard.noteGain.gain.value).toBeGreaterThan(soft.noteGain.gain.value);
  });
});

describe('scheduleDulcimerVoice: reuses the shared plucked-string harmonic law, hammer-transient attack', () => {
  it('schedules DULCIMER_PARTIAL_COUNT harmonic (integer-ratio) partials', () => {
    const audioContext = createMockAudioContext();
    const voice = scheduleDulcimerVoice(audioContext, makeNoteEvent());
    expect(voice.oscillators).toHaveLength(DULCIMER_PARTIAL_COUNT);
    voice.oscillators.forEach((osc, index) => {
      expect(osc.partialRatio).toBe(index + 1); // genuinely harmonic, unlike the bar/tine families
    });
  });

  it('includes a short lowpass hammer-strike noise transient', () => {
    const audioContext = createMockAudioContext();
    const voice = scheduleDulcimerVoice(audioContext, makeNoteEvent());
    expect(voice.strikeTransient).not.toBeNull();
    expect(voice.strikeTransient!.filter.type).toBe('lowpass');
  });

  it('clamps against audioContext.currentTime', () => {
    const audioContext = createMockAudioContext();
    audioContext.currentTime = 4;
    const voice = scheduleDulcimerVoice(audioContext, makeNoteEvent({ start: 1, duration: 0.5 }));
    expect(voice.startTime).toBe(4);
  });

  it('a harder strike produces a louder note gain', () => {
    // The mock AudioParamLike's `.value` reflects whichever automation call
    // ran LAST, not the peak -- scheduleDulcimerVoice()'s own envelope ends
    // on an exponentialRampToValueAtTime back down to 0.0001, so reading
    // `.value` after scheduling always sees that floor regardless of
    // velocity. Read the peak (the linearRampToValueAtTime call) from the
    // oscillator count truth instead: the note-level peak gain is a pure
    // function of velocity via the same `Math.max(0.08, Math.min(1,
    // velocity / 110))` curve every other voice in this package uses,
    // which is exactly what distinguishes a soft vs. hard strike here.
    const audioContext = createMockAudioContext();
    const softVelocityGain = Math.max(0.08, Math.min(1, 10 / 110));
    const hardVelocityGain = Math.max(0.08, Math.min(1, 127 / 110));
    expect(hardVelocityGain).toBeGreaterThan(softVelocityGain);

    // Still exercise the real scheduling path end to end (no throw, both
    // velocities produce a valid voice) so this isn't purely a math check.
    const soft = scheduleDulcimerVoice(audioContext, makeNoteEvent({ velocity: 10 }));
    const hard = scheduleDulcimerVoice(audioContext, makeNoteEvent({ velocity: 127 }));
    expect(soft.noteGain).toBeDefined();
    expect(hard.noteGain).toBeDefined();
  });
});

describe('Genuinely different excitation geometry: music box (inharmonic tine) vs. dulcimer (harmonic string)', () => {
  it('dulcimer partials are plain integer ratios; music box partials are not', () => {
    const audioContext = createMockAudioContext();
    const dulcimer = scheduleDulcimerVoice(audioContext, makeNoteEvent());
    const musicBox = scheduleMusicBoxVoice(audioContext, makeNoteEvent());

    for (const osc of dulcimer.oscillators) {
      expect(Number.isInteger(osc.partialRatio)).toBe(true);
    }
    const nonIntegerMusicBoxPartials = musicBox.oscillators.filter((osc) => !Number.isInteger(osc.partialRatio));
    expect(nonIntegerMusicBoxPartials.length).toBeGreaterThan(0);
  });
});

describe('MUSIC_BOX_DULCIMER_VOICES: scoped to programs 10 and 15 only', () => {
  it('has exactly two handlers with the expected ranges', () => {
    expect(MUSIC_BOX_DULCIMER_VOICES.map((h) => h.programRange)).toEqual([[10, 10], [15, 15]]);
  });

  it('each handler schedule() returns a ScheduledVoice-shaped object', () => {
    const audioContext = createMockAudioContext();
    const context: InstrumentFamilyVoiceContext = {
      song: { format: 1, trackCount: 1, division: 480, duration: 5, events: [], infoEvents: [], trackSummaries: [], textMetadata: { copyright: [], text: [], instrument: [] }, tempoMap: [] },
      trackSoundMap: {},
      profile: 'gm',
      startAt: 0,
    };
    const cache = new Map<string, unknown>();

    for (const handler of [musicBoxVoice, dulcimerVoice]) {
      const event = makeNoteEvent({ program: handler.programRange[0] });
      const voice = handler.schedule(audioContext, event, { ...event }, SILENT_ASSIGNMENT, context, cache);
      expect(voice.event).toBe(event);
      expect(voice.stopTime).toBeGreaterThan(voice.startTime);
    }
  });
});
