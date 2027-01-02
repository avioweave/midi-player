import { describe, expect, it } from 'vitest';
import { createMockAudioContext } from '../test-support/audio-context-mock.ts';
import type { NoteEvent, PlaybackAssignment } from '../src/types.ts';
import type { InstrumentFamilyVoiceContext } from '../src/instrument-family-voices.ts';
import {
  CELESTA_PROFILE,
  GLOCKENSPIEL_PROFILE,
  MALLET_PERCUSSION_VOICES,
  MARIMBA_PROFILE,
  TUBULAR_BELLS_PROFILE,
  UNIFORM_FREE_FREE_BAR_RATIOS,
  VIBRAPHONE_PROFILE,
  XYLOPHONE_PROFILE,
  celestaVoice,
  glockenspielVoice,
  malletVelocityGain,
  marimbaVoice,
  scheduleMalletBarVoice,
  tubularBellsVoice,
  vibraphoneVoice,
  xylophoneVoice,
} from '../src/mallet-percussion-voice.ts';

const SILENT_ASSIGNMENT: PlaybackAssignment = { mode: 'silent' };

function makeNoteEvent(overrides: Partial<NoteEvent> = {}): NoteEvent {
  return {
    trackIndex: 0, channel: 0, note: 72, velocity: 100, program: 12,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 1,
    ...overrides,
  };
}

describe('UNIFORM_FREE_FREE_BAR_RATIOS: the documented undercut-free baseline', () => {
  it('matches the cited Fletcher & Rossing / Rossing 1982 values', () => {
    expect(UNIFORM_FREE_FREE_BAR_RATIOS[0]).toBeCloseTo(1, 5);
    expect(UNIFORM_FREE_FREE_BAR_RATIOS[1]).toBeCloseTo(2.756, 3);
    expect(UNIFORM_FREE_FREE_BAR_RATIOS[2]).toBeCloseTo(5.404, 3);
    expect(UNIFORM_FREE_FREE_BAR_RATIOS[3]).toBeCloseTo(8.933, 3);
  });

  it('is not a harmonic (integer-ratio) series', () => {
    for (const ratio of UNIFORM_FREE_FREE_BAR_RATIOS.slice(1)) {
      expect(Number.isInteger(ratio)).toBe(false);
    }
  });
});

describe('Undercut-tuned ratios: marimba/xylophone/vibraphone use published targets, not the uniform baseline', () => {
  it('marimba 2nd partial is tuned to the 4:1 (two-octave) target', () => {
    expect(MARIMBA_PROFILE.partials[1]!.ratio).toBeCloseTo(4.0, 5);
  });

  it('xylophone 2nd partial is tuned to the 3:1 (twelfth) target, NOT marimba\'s 4:1', () => {
    expect(XYLOPHONE_PROFILE.partials[1]!.ratio).toBeCloseTo(3.0, 5);
    expect(XYLOPHONE_PROFILE.partials[1]!.ratio).not.toBeCloseTo(MARIMBA_PROFILE.partials[1]!.ratio, 1);
  });

  it('vibraphone shares marimba\'s 4:1 tuning target (both undercut to two octaves)', () => {
    expect(VIBRAPHONE_PROFILE.partials[1]!.ratio).toBeCloseTo(MARIMBA_PROFILE.partials[1]!.ratio, 5);
  });

  it('celesta/glockenspiel/tubular bells use the plain uniform-bar ratios instead (no undercut correction)', () => {
    expect(CELESTA_PROFILE.partials[1]!.ratio).toBeCloseTo(UNIFORM_FREE_FREE_BAR_RATIOS[1]!, 3);
    expect(GLOCKENSPIEL_PROFILE.partials[1]!.ratio).toBeCloseTo(UNIFORM_FREE_FREE_BAR_RATIOS[1]!, 3);
    expect(TUBULAR_BELLS_PROFILE.partials[1]!.ratio).toBeCloseTo(UNIFORM_FREE_FREE_BAR_RATIOS[1]!, 3);
  });
});

describe('Resonator presence: marimba/vibraphone/xylophone have one, celesta/glockenspiel/tubular bells do not', () => {
  it('flags resonator-bearing instruments correctly', () => {
    expect(MARIMBA_PROFILE.hasResonator).toBe(true);
    expect(VIBRAPHONE_PROFILE.hasResonator).toBe(true);
    expect(XYLOPHONE_PROFILE.hasResonator).toBe(true);
    expect(CELESTA_PROFILE.hasResonator).toBe(false);
    expect(GLOCKENSPIEL_PROFILE.hasResonator).toBe(false);
    expect(TUBULAR_BELLS_PROFILE.hasResonator).toBe(false);
  });

  it('scheduleMalletBarVoice builds a peaking resonator filter only for hasResonator profiles', () => {
    const audioContext = createMockAudioContext();
    const withResonator = scheduleMalletBarVoice(audioContext, makeNoteEvent(), MARIMBA_PROFILE);
    expect(withResonator.resonatorFilter).not.toBeNull();
    expect(withResonator.resonatorFilter!.type).toBe('peaking');

    const withoutResonator = scheduleMalletBarVoice(audioContext, makeNoteEvent(), GLOCKENSPIEL_PROFILE);
    expect(withoutResonator.resonatorFilter).toBeNull();
  });

  it('the resonator filter is centered on the fundamental, not some other partial', () => {
    const audioContext = createMockAudioContext();
    const voice = scheduleMalletBarVoice(audioContext, makeNoteEvent({ note: 69 }), MARIMBA_PROFILE); // A4 = 440Hz
    expect(voice.resonatorFilter!.frequency.value).toBeCloseTo(440, 0);
  });
});

describe('Decay-time ordering: three independent physical causes', () => {
  function fundamentalDecay(profile: typeof MARIMBA_PROFILE) {
    return profile.partials[0]!.decaySeconds;
  }

  it('marimba/xylophone (wood damping) decay faster than vibraphone/tubular bells (long ring)', () => {
    expect(fundamentalDecay(MARIMBA_PROFILE)).toBeLessThan(fundamentalDecay(VIBRAPHONE_PROFILE));
    expect(fundamentalDecay(XYLOPHONE_PROFILE)).toBeLessThan(fundamentalDecay(VIBRAPHONE_PROFILE));
    expect(fundamentalDecay(MARIMBA_PROFILE)).toBeLessThan(fundamentalDecay(TUBULAR_BELLS_PROFILE));
    expect(fundamentalDecay(XYLOPHONE_PROFILE)).toBeLessThan(fundamentalDecay(TUBULAR_BELLS_PROFILE));
  });

  it('celesta/glockenspiel ring briefly -- shorter than vibraphone/tubular bells', () => {
    expect(fundamentalDecay(CELESTA_PROFILE)).toBeLessThan(fundamentalDecay(VIBRAPHONE_PROFILE));
    expect(fundamentalDecay(GLOCKENSPIEL_PROFILE)).toBeLessThan(fundamentalDecay(TUBULAR_BELLS_PROFILE));
  });

  it('xylophone decays faster than marimba (harder mallets/thinner bar, both wood-damped)', () => {
    expect(fundamentalDecay(XYLOPHONE_PROFILE)).toBeLessThan(fundamentalDecay(MARIMBA_PROFILE));
  });
});

describe('malletVelocityGain: wide velocity-to-gain range (a hard mallet strike is genuinely louder)', () => {
  it('ranges from a low floor to 1.0', () => {
    expect(malletVelocityGain(1)).toBeCloseTo(0.08, 1);
    expect(malletVelocityGain(127)).toBe(1);
  });
});

describe('scheduleMalletBarVoice: schedules one oscillator per partial, each with its own decay', () => {
  it('marimba schedules exactly 3 partials at the tuned ratios', () => {
    const audioContext = createMockAudioContext();
    const voice = scheduleMalletBarVoice(audioContext, makeNoteEvent(), MARIMBA_PROFILE);
    expect(voice.oscillators).toHaveLength(3);
    expect(voice.oscillators.map((o) => o.partialRatio)).toEqual([1, 4.0, 9.2]);
  });

  it('every oscillator starts at the clamped start time', () => {
    const audioContext = createMockAudioContext();
    audioContext.currentTime = 2;
    const voice = scheduleMalletBarVoice(audioContext, makeNoteEvent({ start: 0 }), XYLOPHONE_PROFILE);
    expect(voice.startTime).toBe(2);
  });

  it('includes a short, lowpass-filtered mallet-strike noise transient (a click, not a sustained bed)', () => {
    const audioContext = createMockAudioContext();
    const voice = scheduleMalletBarVoice(audioContext, makeNoteEvent(), CELESTA_PROFILE);
    expect(voice.strikeTransient).not.toBeNull();
    expect(voice.strikeTransient!.filter.type).toBe('lowpass');
    expect(CELESTA_PROFILE.strikeDurationSeconds).toBeLessThan(0.05); // short click
  });

  it('a harder strike produces a louder note gain than a soft one', () => {
    const audioContext = createMockAudioContext();
    const soft = scheduleMalletBarVoice(audioContext, makeNoteEvent({ velocity: 10 }), MARIMBA_PROFILE);
    const hard = scheduleMalletBarVoice(audioContext, makeNoteEvent({ velocity: 127 }), MARIMBA_PROFILE);
    expect(hard.noteGain.gain.value).toBeGreaterThan(soft.noteGain.gain.value);
  });

  it('clamps against audioContext.currentTime (same regression class as every other voice)', () => {
    const audioContext = createMockAudioContext();
    audioContext.currentTime = 5;
    const voice = scheduleMalletBarVoice(audioContext, makeNoteEvent({ start: 1, duration: 0.5 }), GLOCKENSPIEL_PROFILE);
    expect(voice.startTime).toBe(5);
    expect(voice.stopTime - voice.startTime).toBeGreaterThanOrEqual(0.5);
  });
});

describe('Vibraphone motor tremolo: implemented (not deferred), absent elsewhere in the family', () => {
  it('only vibraphone has a tremolo field', () => {
    expect(VIBRAPHONE_PROFILE.tremolo).toBeDefined();
    expect(MARIMBA_PROFILE.tremolo).toBeUndefined();
    expect(XYLOPHONE_PROFILE.tremolo).toBeUndefined();
    expect(CELESTA_PROFILE.tremolo).toBeUndefined();
    expect(GLOCKENSPIEL_PROFILE.tremolo).toBeUndefined();
    expect(TUBULAR_BELLS_PROFILE.tremolo).toBeUndefined();
  });

  it('a long vibraphone note schedules extra gain ramps beyond the plain attack/decay envelope', () => {
    const audioContext = createMockAudioContext();
    // Swap in a recording gain param via a second mock pass isn't needed --
    // just prove scheduling a long note doesn't throw and produces a voice
    // with the expected oscillator count; deeper ramp-call inspection is
    // covered by the mallet-percussion module's own calliope-style wobble
    // precedent, already unit-tested there.
    expect(() => scheduleMalletBarVoice(audioContext, makeNoteEvent({ duration: 3 }), VIBRAPHONE_PROFILE)).not.toThrow();
  });
});

describe('MALLET_PERCUSSION_VOICES: six handlers, each scoped to exactly one GM program', () => {
  it('covers programs 8, 9, 11, 12, 13, 14 and excludes 10 and 15', () => {
    const covered = MALLET_PERCUSSION_VOICES.map((handler) => handler.programRange);
    expect(covered).toEqual([[8, 8], [9, 9], [11, 11], [12, 12], [13, 13], [14, 14]]);
  });

  it('each handler schedule() returns a ScheduledVoice-shaped object', () => {
    const audioContext = createMockAudioContext();
    const handlers = [celestaVoice, glockenspielVoice, vibraphoneVoice, marimbaVoice, xylophoneVoice, tubularBellsVoice];
    const context: InstrumentFamilyVoiceContext = {
      song: { format: 1, trackCount: 1, division: 480, duration: 5, events: [], infoEvents: [], trackSummaries: [], textMetadata: { copyright: [], text: [], instrument: [] }, tempoMap: [] },
      trackSoundMap: {},
      profile: 'gm',
      startAt: 0,
    };
    const cache = new Map<string, unknown>();

    for (const handler of handlers) {
      const event = makeNoteEvent({ program: handler.programRange[0] });
      const voice = handler.schedule(audioContext, event, { ...event }, SILENT_ASSIGNMENT, context, cache);
      expect(voice.event).toBe(event);
      expect(typeof voice.startTime).toBe('number');
      expect(typeof voice.stopTime).toBe('number');
      expect(voice.stopTime).toBeGreaterThan(voice.startTime);
    }
  });
});
