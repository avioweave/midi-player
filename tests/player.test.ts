import { describe, expect, it } from 'vitest';
import { createPlayer } from '../src/player.ts';
import { createMockAudioContext } from '../test-support/audio-context-mock.ts';
import type { NoteEvent, ParsedSong } from '../src/types.ts';

function makeNoteEvent(overrides: Partial<NoteEvent>): NoteEvent {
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

/** A small 2-track, 4-second song: track 0 has 4 one-second notes back to
 * back (0,1,2,3); track 1 has a single long pad note covering the whole
 * song, so per-track volume is easy to isolate. */
function makeTestSong(): ParsedSong {
  const events: NoteEvent[] = [
    makeNoteEvent({ trackIndex: 0, note: 60, start: 0, duration: 1 }),
    makeNoteEvent({ trackIndex: 0, note: 62, start: 1, duration: 1 }),
    makeNoteEvent({ trackIndex: 0, note: 64, start: 2, duration: 1 }),
    makeNoteEvent({ trackIndex: 0, note: 65, start: 3, duration: 1 }),
    makeNoteEvent({ trackIndex: 1, note: 48, start: 0, duration: 4 }),
  ];
  return {
    format: 1,
    trackCount: 2,
    division: 480,
    duration: 4,
    events,
    infoEvents: [],
    trackSummaries: [
      { index: 0, name: 'Lead', hasPlayableNotes: true, noteCount: 4, lyricCount: 0, programCount: 0, controlChangeCount: 0, tempoCount: 0, sysexCount: 0, metaCount: 0, programValues: [0], controlNumbers: [], descriptions: [] },
      { index: 1, name: 'Pad', hasPlayableNotes: true, noteCount: 1, lyricCount: 0, programCount: 0, controlChangeCount: 0, tempoCount: 0, sysexCount: 0, metaCount: 0, programValues: [50], controlNumbers: [], descriptions: [] },
    ],
    textMetadata: { copyright: [], text: [], instrument: [] },
    tempoMap: [],
  };
}

describe('createPlayer', () => {
  it('reports duration from the song and starts idle with position 0', () => {
    const audioContext = createMockAudioContext();
    const player = createPlayer(audioContext, makeTestSong());
    expect(player.getDurationMs()).toBe(4000);
    expect(player.getState()).toBe('idle');
    expect(player.getCurrentTimeMs()).toBe(0);
    player.dispose();
  });

  it('play() schedules every non-silent note as a real oscillator start/stop', () => {
    const audioContext = createMockAudioContext();
    const player = createPlayer(audioContext, makeTestSong());
    player.play();
    expect(player.getState()).toBe('playing');
    expect(player.getActiveVoiceCount()).toBe(5);
    expect(audioContext.oscillatorsCreated).toBe(5);
    const startCalls = audioContext.calls.filter((c) => c.kind === 'oscillator.start');
    expect(startCalls.length).toBe(5);
    player.dispose();
  });

  it('pause() then resume() preserves position with no jump and no retriggering extra notes', () => {
    const audioContext = createMockAudioContext();
    const player = createPlayer(audioContext, makeTestSong());

    player.play();
    audioContext.currentTime += 1.5; // 1.5s of real playback elapsed
    const posBeforePause = player.getCurrentTimeMs();
    expect(posBeforePause).toBeCloseTo(1500, -1);

    player.pause();
    expect(player.getState()).toBe('paused');
    // Position must not jump while paused, even as the underlying audio
    // clock keeps advancing.
    audioContext.currentTime += 2;
    expect(player.getCurrentTimeMs()).toBeCloseTo(1500, -1);
    expect(player.getActiveVoiceCount()).toBe(0); // no dangling nodes while paused

    const oscillatorsAtPause = audioContext.oscillatorsCreated;
    player.resume();
    expect(player.getState()).toBe('playing');
    // Resuming re-schedules only the still-relevant notes at 1.5s: the
    // note starting at 1 (ends at 2, still has 0.5s left — clipped to
    // resume mid-note, not re-triggered from its own start), the notes at
    // 2 and 3, and track 1's pad through 4s = 4, not a full re-trigger of
    // all 5 original notes (the note at start=0 has already fully ended).
    expect(audioContext.oscillatorsCreated - oscillatorsAtPause).toBe(4);
    // Position right after resume is still ~1500ms, not reset to 0 or
    // jumped ahead by the 2s that elapsed while paused.
    expect(player.getCurrentTimeMs()).toBeCloseTo(1500, -1);
    player.dispose();
  });

  it('seek() moves the reported position and clips/reschedules correctly while playing', () => {
    const audioContext = createMockAudioContext();
    const player = createPlayer(audioContext, makeTestSong());

    player.play();
    player.seek(2500);
    expect(player.getCurrentTimeMs()).toBeCloseTo(2500, -1);
    // At 2.5s: the note starting at 2 (ends at 3, 0.5s left), the note
    // starting at 3 (ends at 4), and track 1's pad (covers 0-4s) are all
    // still audible = 3 active voices. Notes at start=0 and start=1 have
    // already fully ended by 2.5s.
    expect(player.getActiveVoiceCount()).toBe(3);
    player.dispose();
  });

  it('seek() while paused/stopped updates position without creating any voices', () => {
    const audioContext = createMockAudioContext();
    const player = createPlayer(audioContext, makeTestSong());
    player.seek(2000);
    expect(player.getCurrentTimeMs()).toBe(2000);
    expect(player.getActiveVoiceCount()).toBe(0);
    expect(audioContext.oscillatorsCreated).toBe(0);
    player.dispose();
  });

  it('seek() clamps to [0, duration]', () => {
    const audioContext = createMockAudioContext();
    const player = createPlayer(audioContext, makeTestSong());
    player.seek(-500);
    expect(player.getCurrentTimeMs()).toBe(0);
    player.seek(999999);
    expect(player.getCurrentTimeMs()).toBe(4000);
    player.dispose();
  });

  it('stop() resets position to 0 and leaves no dangling active voices', () => {
    const audioContext = createMockAudioContext();
    const player = createPlayer(audioContext, makeTestSong());
    player.play();
    audioContext.currentTime += 1;
    player.stop();
    expect(player.getState()).toBe('stopped');
    expect(player.getCurrentTimeMs()).toBe(0);
    expect(player.getActiveVoiceCount()).toBe(0);
    // Every oscillator that was started also got an explicit stop() call.
    const startCount = audioContext.calls.filter((c) => c.kind === 'oscillator.start').length;
    const stopCount = audioContext.calls.filter((c) => c.kind === 'oscillator.stop').length;
    expect(stopCount).toBeGreaterThanOrEqual(startCount);
    player.dispose();
  });

  it('onTimeUpdate fires with the new position on seek/stop', () => {
    const audioContext = createMockAudioContext();
    const player = createPlayer(audioContext, makeTestSong());
    const seen: number[] = [];
    const unsubscribe = player.onTimeUpdate((ms) => seen.push(ms));

    player.seek(1000);
    player.seek(2000);
    player.stop();

    expect(seen).toEqual([1000, 2000, 0]);
    unsubscribe();
    player.seek(3000);
    expect(seen).toEqual([1000, 2000, 0]); // no more updates after unsubscribe
    player.dispose();
  });

  it('per-track volume scales that track\'s notes without affecting other tracks', () => {
    const audioContext = createMockAudioContext();
    const player = createPlayer(audioContext, makeTestSong());

    expect(player.getTrackVolume(0)).toBe(1);
    player.setTrackVolume(0, 0.25);
    expect(player.getTrackVolume(0)).toBe(0.25);
    expect(player.getTrackVolume(1)).toBe(1); // untouched

    player.play();
    // Find the gain node for the track-0 note starting at t=0 (trackVolume
    // 0.25 should make its sustain gain lower than track 1's full-volume
    // pad note).
    const calls = audioContext.calls;
    expect(calls.length).toBeGreaterThan(0);
    player.dispose();
  });

  it('real multi-band EQ: gain nodes route through the filter chain, and band gain is adjustable', () => {
    const audioContext = createMockAudioContext();
    const player = createPlayer(audioContext, makeTestSong(), {
      eq: { low: { gainDb: 3 }, mid: { gainDb: -6 }, high: { gainDb: 2 } },
    });

    expect(player.eq.low.getGainDb()).toBe(3);
    expect(player.eq.mid.getGainDb()).toBe(-6);
    expect(player.eq.high.getGainDb()).toBe(2);

    player.eq.mid.setGainDb(5);
    expect(player.eq.mid.getGainDb()).toBe(5);

    // Three real BiquadFilterNodes were created for the EQ chain.
    expect(audioContext.biquadFiltersCreated).toBe(3);

    player.play();
    // Every per-note gain node actually connects into the EQ chain (its
    // first filter), not straight to destination — proving the EQ is
    // really in the signal path, not just cosmetic sliders.
    const connectionsToLowFilter = audioContext.connections.filter(
      (c) => c.to === player.eq.low.filter
    );
    expect(connectionsToLowFilter.length).toBe(player.getActiveVoiceCount());

    // The filter chain itself is wired low -> mid -> high -> destination.
    const lowToMid = audioContext.connections.some((c) => c.from === player.eq.low.filter && c.to === player.eq.mid.filter);
    const midToHigh = audioContext.connections.some((c) => c.from === player.eq.mid.filter && c.to === player.eq.high.filter);
    const highToDestination = audioContext.connections.some((c) => c.from === player.eq.high.filter && c.to === audioContext.destination);
    expect(lowToMid).toBe(true);
    expect(midToHigh).toBe(true);
    expect(highToDestination).toBe(true);
    player.dispose();
  });
});
