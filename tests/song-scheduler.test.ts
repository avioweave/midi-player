import { describe, expect, it, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseMidiFile } from '../src/midi-parser.ts';
import { scheduleSong } from '../src/engine.ts';
import { startSongScheduler, DEFAULT_LOOKAHEAD_SECONDS } from '../src/song-scheduler.ts';
import { PIANO_VOICE_LEVEL } from '../src/piano-acoustic-voice.ts';
import { createMockAudioContext } from '../test-support/audio-context-mock.ts';
import type { ParsedSong } from '../src/types.ts';

/**
 * Regression coverage for the additive-piano "blip, then silence" bug.
 *
 * Root cause (measured in real Chromium, see `src/song-scheduler.ts`):
 * `scheduleSong()` put the whole song's audio graph -- about 33,000 nodes
 * for Evening Star March through the piano voice -- into the real-time
 * context at once, and the audio thread has to visit every connected node
 * on every render quantum. It rendered at under a tenth of real time.
 *
 * What can be pinned down without a browser is the property the fix rests
 * on: the number of audio nodes alive at once must depend on how dense the
 * music is, not on how long the song is. These tests count nodes created
 * and nodes released against the mock context while stepping its clock
 * through each real demo piece.
 */

function loadRealSong(fileName: string): ParsedSong {
  return parseMidiFile(new Uint8Array(readFileSync(new URL(`../docs/assets/${fileName}`, import.meta.url))));
}

/** Mock context whose gain nodes count their own `disconnect()` calls, so
 * a test can tell how many voices the scheduler has taken out of the graph. */
function createCountingContext() {
  const audioContext = createMockAudioContext();
  const counters = { disconnected: 0 };
  const createGain = audioContext.createGain.bind(audioContext);
  audioContext.createGain = () => {
    const node = createGain();
    (node as any).disconnect = () => {
      counters.disconnected += 1;
    };
    return node;
  };
  return { audioContext, counters };
}

function nodesCreated(audioContext: ReturnType<typeof createMockAudioContext>): number {
  return audioContext.oscillatorsCreated + audioContext.gainNodesCreated + audioContext.bufferSourcesCreated + audioContext.biquadFiltersCreated;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('startSongScheduler(): the audio graph stays bounded by density, not song length', () => {
  for (const fileName of ['evening-star-march.mid', 'el-dorado-polka.mid']) {
    it(`${fileName}: only the lookahead window is built up front, and every note is still scheduled exactly once with scheduleSong()'s timing`, () => {
      const song = loadRealSong(fileName);

      const reference = createMockAudioContext();
      const referenceVoices = scheduleSong(reference, song, { profile: 'gm', startAt: 0 });
      const everythingAtOnce = nodesCreated(reference);

      const { audioContext } = createCountingContext();
      const scheduler = startSongScheduler(audioContext, song, { profile: 'gm', startAt: 0, manual: true });

      // Up front: only notes starting inside the lookahead window exist.
      const notesInFirstWindow = song.events.filter((event) => event.start < DEFAULT_LOOKAHEAD_SECONDS).length;
      expect(scheduler.getScheduledNoteCount()).toBe(notesInFirstWindow);
      expect(notesInFirstWindow).toBeLessThan(song.events.length / 10);
      expect(nodesCreated(audioContext)).toBeLessThan(everythingAtOnce / 10);

      // Step the clock through the piece the way the 100 ms timer would.
      const scheduledStarts: number[] = [];
      for (const voice of scheduler.getActiveVoices()) scheduledStarts.push(voice.startTime);
      let known = new Set(scheduler.getActiveVoices());
      for (let now = 0.1; now < song.duration + 40 && !scheduler.isFinished(); now += 0.1) {
        audioContext.currentTime = now;
        scheduler.pump();
        for (const voice of scheduler.getActiveVoices()) {
          if (!known.has(voice)) scheduledStarts.push(voice.startTime);
        }
        known = new Set(scheduler.getActiveVoices());
      }

      expect(scheduler.isFinished()).toBe(true);
      expect(scheduler.getScheduledNoteCount()).toBe(song.events.length);
      // Same total work as scheduleSong() -- nothing dropped, nothing doubled.
      expect(nodesCreated(audioContext)).toBe(everythingAtOnce);
      // Same note start times (no note was late enough to be clamped).
      const expectedStarts = referenceVoices.map((voice) => voice.startTime).sort((a, b) => a - b);
      expect(scheduledStarts.sort((a, b) => a - b)).toEqual(expectedStarts);

      // The bound that matters: at no point were more than a small
      // fraction of the song's voices alive in the graph together.
      expect(scheduler.getPeakActiveVoiceCount()).toBeLessThan(150);
      expect(scheduler.getPeakActiveVoiceCount()).toBeLessThan(song.events.length / 5);
    });
  }

  it('releases finished voices from the graph (disconnects them) as playback moves on', () => {
    const song = loadRealSong('el-dorado-polka.mid');
    const { audioContext, counters } = createCountingContext();
    const scheduler = startSongScheduler(audioContext, song, { profile: 'gm', startAt: 0, manual: true });

    for (let now = 0.1; now < 30; now += 0.1) {
      audioContext.currentTime = now;
      scheduler.pump();
    }
    const scheduledSoFar = scheduler.getScheduledNoteCount();
    const stillActive = scheduler.getActiveVoices().length;
    expect(scheduledSoFar).toBeGreaterThan(stillActive);
    // Each finished piano voice has two gain nodes connected to the
    // destination (the note envelope and the hammer transient).
    expect(counters.disconnected).toBe((scheduledSoFar - stillActive) * 2);
  });

  it('handles events that are not in time order', () => {
    const song = loadRealSong('el-dorado-polka.mid');
    const shuffled: ParsedSong = { ...song, events: [...song.events].reverse() };
    const audioContext = createMockAudioContext();
    const scheduler = startSongScheduler(audioContext, shuffled, { profile: 'gm', startAt: 0, manual: true });
    const firstWindow = song.events.filter((event) => event.start < DEFAULT_LOOKAHEAD_SECONDS).length;
    expect(scheduler.getScheduledNoteCount()).toBe(firstWindow);
    expect(scheduler.getActiveVoices().every((voice) => voice.startTime < DEFAULT_LOOKAHEAD_SECONDS)).toBe(true);
  });

  it('stop() silences what is sounding and schedules nothing further', () => {
    const song = loadRealSong('el-dorado-polka.mid');
    const audioContext = createMockAudioContext();
    const scheduler = startSongScheduler(audioContext, song, { profile: 'gm', startAt: 0, manual: true });
    audioContext.currentTime = 1;
    scheduler.pump();
    const scheduledBeforeStop = scheduler.getScheduledNoteCount();
    const stopsBefore = audioContext.calls.filter((call) => call.kind === 'oscillator.stop').length;
    const oscillatorsAlive = scheduler.getActiveVoices().reduce((sum, voice) => sum + (voice.pianoVoice?.oscillators.length ?? 0), 0);

    scheduler.stop();

    const stopCalls = audioContext.calls.filter((call) => call.kind === 'oscillator.stop').slice(stopsBefore);
    expect(stopCalls.length).toBe(oscillatorsAlive);
    expect(stopCalls.every((call) => call.when <= 1.02)).toBe(true);
    expect(scheduler.isFinished()).toBe(true);
    expect(scheduler.getActiveVoices().length).toBe(0);

    audioContext.currentTime = 30;
    expect(scheduler.pump()).toBe(0);
    expect(scheduler.getScheduledNoteCount()).toBe(scheduledBeforeStop);
  });

  it('drives itself from a timer when not in manual mode, and calls onEnded once everything has finished', () => {
    vi.useFakeTimers();
    const song = loadRealSong('el-dorado-polka.mid');
    const audioContext = createMockAudioContext();
    const onEnded = vi.fn();
    const scheduler = startSongScheduler(audioContext, song, { profile: 'gm', startAt: 0, onEnded });

    for (let step = 0; step < (song.duration + 40) * 10 && !scheduler.isFinished(); step += 1) {
      audioContext.currentTime += 0.1;
      vi.advanceTimersByTime(100);
    }

    expect(scheduler.getScheduledNoteCount()).toBe(song.events.length);
    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0); // the interval cleaned itself up
  });

  it('routes every voice into a caller-supplied destination instead of audioContext.destination', () => {
    const song = loadRealSong('el-dorado-polka.mid');
    const audioContext = createMockAudioContext();
    const master = audioContext.createGain();
    startSongScheduler(audioContext, song, { profile: 'gm', startAt: 0, manual: true, destination: master });
    expect(audioContext.connections.some((connection) => connection.to === master)).toBe(true);
    expect(audioContext.connections.some((connection) => connection.to === audioContext.destination)).toBe(false);
  });
});

describe('piano voice gain staging', () => {
  it('a full-velocity note peaks at PIANO_VOICE_LEVEL, not at full scale', () => {
    // At 1.0 per note the two demo pieces summed to peaks of 5.21 and 4.99
    // in a real render and were hard-clipped; see PIANO_VOICE_LEVEL's docs.
    expect(PIANO_VOICE_LEVEL).toBeLessThanOrEqual(0.2);
    const audioContext = createMockAudioContext();
    const gainValues: number[] = [];
    const createGain = audioContext.createGain.bind(audioContext);
    audioContext.createGain = () => {
      const node = createGain();
      const ramp = node.gain.linearRampToValueAtTime.bind(node.gain);
      node.gain.linearRampToValueAtTime = (value, time) => {
        gainValues.push(value);
        return ramp(value, time);
      };
      return node;
    };
    const song = loadRealSong('el-dorado-polka.mid');
    const loudest = { ...song.events[0]!, velocity: 127, start: 0 };
    scheduleSong(audioContext, { ...song, events: [loudest] }, { profile: 'gm', startAt: 0 });
    expect(Math.max(...gainValues)).toBeCloseTo(PIANO_VOICE_LEVEL, 10);
  });
});
