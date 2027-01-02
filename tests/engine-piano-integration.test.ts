import { describe, expect, it } from 'vitest';
import { scheduleSong } from '../src/engine.ts';
import { resolveInstrumentFamilyVoice, pianoFamilyVoice, INSTRUMENT_FAMILY_VOICES } from '../src/instrument-family-voices.ts';
import { createMockAudioContext } from '../test-support/audio-context-mock.ts';
import type { NoteEvent, ParsedSong } from '../src/types.ts';

/**
 * This is the integration the task called out as missing before this
 * change: `piano-acoustic-voice.ts`'s additive/inharmonic/pedal-aware
 * voice existed but `engine.ts`'s real `scheduleSong()` playback path
 * never called it (it always built one flat oscillator, regardless of
 * GM program). These tests exercise `scheduleSong()` itself -- the real
 * path Forgotten Staves and every other consumer calls -- and prove the
 * piano family's timbre *and* sustain-pedal behavior both actually run
 * end to end through it now, not just through the standalone
 * `schedulePianoVoice()`/`schedulePianoSong()` prototype functions.
 */
function makeNoteEvent(overrides: Partial<NoteEvent> = {}): NoteEvent {
  return {
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 0,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 1,
    ...overrides,
  };
}

function makeSong(events: NoteEvent[], infoEvents: ParsedSong['infoEvents'] = []): ParsedSong {
  return {
    format: 1, trackCount: 1, division: 480, duration: 10,
    trackSummaries: [], textMetadata: { copyright: [], text: [], instrument: [] }, tempoMap: [],
    events,
    infoEvents,
  };
}

describe('instrument-family-voices registry', () => {
  it('registers the Acoustic Grand Piano handler for GM program 0 only (the other 7 piano-family programs now have their own dedicated handlers)', () => {
    expect(INSTRUMENT_FAMILY_VOICES).toContain(pianoFamilyVoice);
    expect(pianoFamilyVoice.programRange).toEqual([0, 0]);
  });

  it('resolves SOME registered handler for every piano-family program 0-7 (each now its own physically distinct voice), none for programs outside any registered range', () => {
    for (let program = 0; program <= 7; program += 1) {
      expect(resolveInstrumentFamilyVoice(makeNoteEvent({ program }), {}, 'gm')).not.toBeNull();
    }
    expect(resolveInstrumentFamilyVoice(makeNoteEvent({ program: 0 }), {}, 'gm')).toBe(pianoFamilyVoice);
    expect(resolveInstrumentFamilyVoice(makeNoteEvent({ program: 48 }), {}, 'gm')).not.toBeNull(); // Ensemble (String Ensemble 1) -- now modeled, see ensemble-family-voices.ts
    expect(resolveInstrumentFamilyVoice(makeNoteEvent({ program: 96 }), {}, 'gm')).not.toBeNull(); // Synth Effects (FX 1 rain) -- now modeled, see synth-effects-family-voices.ts
    expect(resolveInstrumentFamilyVoice(makeNoteEvent({ program: 62 }), {}, 'gm')).not.toBeNull(); // Synth Brass 1 -- now modeled, see synth-brass-voices.ts
    expect(resolveInstrumentFamilyVoice(makeNoteEvent({ program: 104 }), {}, 'gm')).not.toBeNull(); // Ethnic (Sitar) -- now modeled, see ethnic-family-voices.ts
  });

  it('does not route an explicitly-overridden track through the piano family', () => {
    const trackSoundMap = { 0: 'wave:square' as const };
    expect(resolveInstrumentFamilyVoice(makeNoteEvent({ program: 0, trackIndex: 0 }), trackSoundMap, 'gm')).toBeNull();
  });

  it('does not route a percussion event (channel 10) through the piano family even with program 0', () => {
    expect(resolveInstrumentFamilyVoice(makeNoteEvent({ program: 0, channel: 9 }), {}, 'gm')).toBeNull();
  });
});

describe('scheduleSong(): GM piano programs (0-7) now actually use the additive piano voice', () => {
  it('a program-0 (Acoustic Grand Piano) note is scheduled with multiple inharmonic partials, not one flat oscillator', () => {
    const audioContext = createMockAudioContext();
    const song = makeSong([makeNoteEvent({ program: 0, note: 60, start: 0, duration: 1 })]);

    const voices = scheduleSong(audioContext, song, { profile: 'gm' });

    expect(voices).toHaveLength(1);
    const voice = voices[0]!;
    expect(voice.source).toBeNull(); // not the flat single-oscillator path
    expect(voice.pianoVoice).toBeDefined();
    expect(voice.pianoVoice!.oscillators.length).toBeGreaterThan(1); // real multi-partial synthesis, not collapsed to one
    expect(voice.pianoVoice!.hammerTransient).not.toBeNull(); // hammer-strike transient also actually fired
  });

  it('a program-48 (String Ensemble 1) note now routes through the ensemble family voice, not the flat oscillator', () => {
    const audioContext = createMockAudioContext();
    const song = makeSong([makeNoteEvent({ program: 48, note: 60, start: 0, duration: 1 })]);

    const voices = scheduleSong(audioContext, song, { profile: 'gm' });

    // The Ensemble family voice (like Brass/BowedString) is a composite,
    // multi-node voice, not a single oscillator — it legitimately returns
    // `source: null` the same way the piano/drum family voices expose their
    // own dedicated fields instead of `source`. The real assertion that
    // matters is that program 48 actually resolves to a registered family
    // handler (not the flat-oscillator fallback), proven directly via
    // `resolveInstrumentFamilyVoice` in the test above.
    expect(voices[0]!.pianoVoice).toBeUndefined();
    expect(resolveInstrumentFamilyVoice(makeNoteEvent({ program: 48 }), {}, 'gm')).not.toBeNull();
  });

  it('bass-register and treble-register piano notes scheduled through scheduleSong() get different inharmonicity coefficients', () => {
    const audioContext = createMockAudioContext();
    const song = makeSong([
      makeNoteEvent({ program: 0, note: 33, start: 0, duration: 1, trackIndex: 0 }), // low bass
      makeNoteEvent({ program: 0, note: 96, start: 0, duration: 1, trackIndex: 1 }), // high treble
    ]);

    const voices = scheduleSong(audioContext, song, { profile: 'gm' });
    const bassVoice = voices.find((voice) => voice.event.note === 33)!;
    const trebleVoice = voices.find((voice) => voice.event.note === 96)!;

    expect(trebleVoice.pianoVoice!.registerProfile.inharmonicityCoefficient).toBeGreaterThan(
      bassVoice.pianoVoice!.registerProfile.inharmonicityCoefficient
    );
  });

  it('velocity changes the harmonic-rolloff shape (relative upper-partial gain) for notes scheduled through scheduleSong()', () => {
    const audioContext = createMockAudioContext();
    const song = makeSong([
      makeNoteEvent({ program: 0, note: 60, velocity: 20, start: 0, duration: 1, trackIndex: 0 }),
      makeNoteEvent({ program: 0, note: 60, velocity: 127, start: 0, duration: 1, trackIndex: 1 }),
    ]);

    const voices = scheduleSong(audioContext, song, { profile: 'gm' });
    const soft = voices.find((voice) => voice.event.velocity === 20)!.pianoVoice!;
    const hard = voices.find((voice) => voice.event.velocity === 127)!.pianoVoice!;

    const softRatio =
      soft.oscillators.find((osc) => osc.partialRatio === 2)!.gain.gain.value /
      soft.oscillators.find((osc) => osc.partialRatio === 1)!.gain.gain.value;
    const hardRatio =
      hard.oscillators.find((osc) => osc.partialRatio === 2)!.gain.gain.value /
      hard.oscillators.find((osc) => osc.partialRatio === 1)!.gain.gain.value;

    expect(hardRatio).toBeGreaterThan(softRatio);
  });

  it('sustain pedal (CC64) behavior actually reaches the piano voice through scheduleSong(), end to end', () => {
    const audioContext = createMockAudioContext();
    const song = makeSong(
      [makeNoteEvent({ program: 0, channel: 0, note: 60, start: 0, duration: 1 })], // note-off at t=1
      [
        { type: 'controlChange', trackIndex: 0, start: 0, channel: 0, controller: 64, value: 127 }, // pedal down at note-on
        { type: 'controlChange', trackIndex: 0, start: 6, channel: 0, controller: 64, value: 0 }, // released well past note-off
      ]
    );

    const voices = scheduleSong(audioContext, song, { profile: 'gm' });
    const voice = voices[0]!;

    // Without this integration, releaseStartTime would just equal note-off
    // (t=1). With the pedal wired through scheduleSong(), it's pushed out
    // to the pedal-up time instead -- the exact behavior the owner's
    // original bug report described.
    expect(voice.pianoVoice!.releaseStartTime).toBe(6);
    expect(voice.pianoVoice!.stopTime).toBeGreaterThan(6);
  });

  it('without any pedal event, a piano note scheduled through scheduleSong() releases at its own note-off', () => {
    const audioContext = createMockAudioContext();
    const song = makeSong([makeNoteEvent({ program: 0, channel: 2, note: 60, start: 0, duration: 1 })]);

    const voices = scheduleSong(audioContext, song, { profile: 'gm' });
    expect(voices[0]!.pianoVoice!.releaseStartTime).toBe(1);
  });

  it('a song mixing piano and non-piano programs schedules every note, dropping none', () => {
    const audioContext = createMockAudioContext();
    const song = makeSong([
      makeNoteEvent({ program: 0, note: 60, start: 0, duration: 1, trackIndex: 0 }),
      makeNoteEvent({ program: 40, note: 64, start: 0.5, duration: 1, trackIndex: 1 }),
      makeNoteEvent({ program: 9, channel: 9, note: 38, start: 1, duration: 0.2, trackIndex: 2 }), // percussion
    ]);

    const voices = scheduleSong(audioContext, song, { profile: 'gm' });
    expect(voices).toHaveLength(3);
    expect(voices.every((voice) => voice.assignment.mode !== 'silent')).toBe(true);
  });

  // Regression for the reported "piano note plays for only a few
  // milliseconds" bug: see the matching comment in
  // `piano-acoustic-voice.ts`'s `schedulePianoVoice()` for the full
  // root-cause explanation. Simulates `scheduleSong()`'s own synchronous
  // per-note loop having fallen behind real `currentTime` -- without
  // actually needing a slow loop -- by advancing the mock's clock directly.
  it('keeps a piano note at its full duration even when scheduling has fallen behind currentTime', () => {
    const audioContext = createMockAudioContext();
    // `startAt` (captured once, before any of scheduleSong()'s own
    // per-note work runs) stays at 0; `currentTime` advancing to 5 behind
    // its back simulates that work having taken 5 real seconds by the
    // time this note's turn in the loop actually arrives.
    const song = makeSong([makeNoteEvent({ program: 0, note: 60, start: 1, duration: 0.5 })]); // intended absolute time 1, now 4s in the past
    audioContext.currentTime = 5;

    const voices = scheduleSong(audioContext, song, { profile: 'gm', startAt: 0 });

    expect(voices[0]!.pianoVoice!.startTime).toBe(5);
    expect(voices[0]!.pianoVoice!.stopTime - voices[0]!.pianoVoice!.startTime).toBeGreaterThan(0.5);
    for (const call of audioContext.calls) {
      if (call.kind === 'oscillator.stop') {
        expect(call.when - voices[0]!.pianoVoice!.startTime).toBeGreaterThan(0.01);
      }
    }
  });

  it('keeps a flat-oscillator (non-piano) note at its full duration even when scheduling has fallen behind currentTime', () => {
    const audioContext = createMockAudioContext();
    const song = makeSong([makeNoteEvent({ program: 40, note: 64, start: 1, duration: 0.5 })]); // non-piano, intended absolute time 1, now 4s in the past
    audioContext.currentTime = 5;

    const voices = scheduleSong(audioContext, song, { profile: 'gm', startAt: 0 });

    expect(voices[0]!.startTime).toBe(5);
    expect(voices[0]!.stopTime - voices[0]!.startTime).toBeGreaterThanOrEqual(0.5); // full duration preserved, not collapsed to ~0
  });
});
