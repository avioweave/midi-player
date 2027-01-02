/**
 * Demo page logic for `docs/index.html`, bundled by esbuild into
 * `docs/bundle.js` (see `package.json`'s `build:demo` script — this is the
 * real public API, not a dev-only shortcut: everything imported here comes
 * straight from `../src/index.ts`, the same entry point
 * `@avioweave/midi-player` consumers import).
 *
 * This is a player-first demo: transport controls (play/pause, stop,
 * rewind/fast-forward, open/eject), a draggable progress scrubber, a live
 * 3-band equalizer, and a "now playing" track list built from the loaded
 * song's real `ParsedSong.trackSummaries` — all driven by `createPlayer()`
 * in `../src/player.ts`. The old GM-program-audition and
 * midi-forge-test-song buttons from the previous version of this page
 * still work, but live in a collapsed "developer test tools" section below
 * the player, not as the page's main content.
 */
import {
  parseMidiFile,
  createPlayer,
  resolvePlaybackAssignment,
  GENERAL_MIDI_PROGRAM_NAMES,
  getDrumName,
  type NoteEvent,
  type ParsedSong,
  type PlayerController,
} from '../src/index.ts';
import { generateSong } from '@avioweave/midi-forge/src/generator.ts';
import { songToMidiBytes } from '@avioweave/midi-forge/src/midi-export.ts';
import { initPianoFamilyDemo } from './families/piano.ts';
import { initPianoFamilyCharts } from './families/piano-charts.ts';
import { initResearchPanel } from './research-panel.ts';
import { initTuningDemo, refreshTuningDemoTrackList } from './tuning-demo.ts';

let audioContext: AudioContext | null = null;
let player: PlayerController | null = null;
let currentSong: ParsedSong | null = null;
let currentSongLabel = 'No song loaded';
let scrubberDragging = false;
let animationFrameHandle: number | null = null;

function log(message: string): void {
  const pane = document.getElementById('log') as HTMLPreElement;
  pane.textContent += message + '\n';
  pane.scrollTop = pane.scrollHeight;
  console.log('[midi-player demo]', message);
}

function getAudioContext(): AudioContext {
  if (!audioContext) {
    audioContext = new AudioContext();
  }
  return audioContext;
}

function formatMs(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

// ---------------------------------------------------------------------
// Transport UI wiring
// ---------------------------------------------------------------------

function els() {
  return {
    playPause: document.getElementById('btn-play-pause') as HTMLButtonElement,
    stop: document.getElementById('btn-transport-stop') as HTMLButtonElement,
    rewind: document.getElementById('btn-rewind') as HTMLButtonElement,
    forward: document.getElementById('btn-forward') as HTMLButtonElement,
    open: document.getElementById('btn-open') as HTMLButtonElement,
    eject: document.getElementById('btn-eject') as HTMLButtonElement,
    fileInput: document.getElementById('file-open') as HTMLInputElement,
    scrubber: document.getElementById('scrubber') as HTMLInputElement,
    currentTime: document.getElementById('current-time') as HTMLSpanElement,
    totalTime: document.getElementById('total-time') as HTMLSpanElement,
    nowPlayingTitle: document.getElementById('now-playing-title') as HTMLElement,
    trackList: document.getElementById('track-list') as HTMLElement,
    eqLow: document.getElementById('eq-low') as HTMLInputElement,
    eqMid: document.getElementById('eq-mid') as HTMLInputElement,
    eqHigh: document.getElementById('eq-high') as HTMLInputElement,
    eqLowVal: document.getElementById('eq-low-val') as HTMLElement,
    eqMidVal: document.getElementById('eq-mid-val') as HTMLElement,
    eqHighVal: document.getElementById('eq-high-val') as HTMLElement,
  };
}

function renderTrackList(song: ParsedSong): void {
  const { trackList } = els();
  trackList.innerHTML = '';

  if (song.trackSummaries.length === 0) {
    trackList.innerHTML = '<p class="legend">No tracks in this song.</p>';
    return;
  }

  for (const summary of song.trackSummaries) {
    const row = document.createElement('div');
    row.className = 'track-row';

    const isDrumTrack = song.events.some((e) => e.trackIndex === summary.index && e.channel === 9);

    let instrumentLabel: string;
    if (isDrumTrack) {
      const drumNotes = Array.from(
        new Set(song.events.filter((e) => e.trackIndex === summary.index).map((e) => e.note))
      );
      instrumentLabel = drumNotes.length > 0
        ? `Percussion (${drumNotes.slice(0, 3).map(getDrumName).join(', ')}${drumNotes.length > 3 ? ', …' : ''})`
        : 'Percussion';
    } else if (summary.programValues.length > 0) {
      const names = Array.from(new Set(summary.programValues)).map(
        (p) => GENERAL_MIDI_PROGRAM_NAMES[p] ?? `Program ${p}`
      );
      instrumentLabel = names.join(', ');
    } else {
      instrumentLabel = summary.hasPlayableNotes ? 'Unknown instrument' : '(no notes)';
    }

    const volumeSliderId = `track-volume-${summary.index}`;
    // Safe: summary.name/instrumentLabel come from MIDI text metadata and
    // are escaped via escapeHtml() above before interpolation here; the
    // only other interpolated values are numbers we generated ourselves.
    row.innerHTML = `
      <div class="track-row-main">
        <span class="track-name">${summary.index + 1}. ${escapeHtml(summary.name || `Track ${summary.index + 1}`)}</span>
        <span class="track-instrument">${escapeHtml(instrumentLabel)}</span>
        <span class="track-meta">${summary.noteCount} note(s)</span>
      </div>
      <div class="track-row-volume">
        <label for="${volumeSliderId}">Vol</label>
        <input type="range" id="${volumeSliderId}" min="0" max="150" value="100" />
      </div>
    `;
    trackList.appendChild(row);

    const slider = row.querySelector(`#${volumeSliderId}`) as HTMLInputElement;
    slider.addEventListener('input', () => {
      if (!player) return;
      player.setTrackVolume(summary.index, Number(slider.value) / 100);
    });
  }
}

function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function updatePlayPauseLabel(): void {
  const { playPause } = els();
  if (!player) {
    playPause.textContent = '▶ Play';
    playPause.disabled = true;
    return;
  }
  playPause.disabled = false;
  playPause.textContent = player.getState() === 'playing' ? '⏸ Pause' : '▶ Play';
}

function updateScrubberAndClock(): void {
  const { scrubber, currentTime, totalTime } = els();
  if (!player) return;
  const ms = player.getCurrentTimeMs();
  if (!scrubberDragging) {
    scrubber.value = String(Math.round(ms));
  }
  currentTime.textContent = formatMs(ms);
  totalTime.textContent = formatMs(player.getDurationMs());
}

function startAnimationLoop(): void {
  if (animationFrameHandle !== null) return;
  const tick = () => {
    updateScrubberAndClock();
    updatePlayPauseLabel();
    animationFrameHandle = requestAnimationFrame(tick);
  };
  animationFrameHandle = requestAnimationFrame(tick);
}

function stopAnimationLoop(): void {
  if (animationFrameHandle !== null) {
    cancelAnimationFrame(animationFrameHandle);
    animationFrameHandle = null;
  }
}

function loadSong(song: ParsedSong, label: string): void {
  if (player) {
    player.stop();
    player.dispose();
    player = null;
  }
  currentSong = song;
  currentSongLabel = label;

  const ctx = getAudioContext();
  // AudioContext's native createOscillator().onended has a DOM Event
  // signature our AudioContextLike doesn't need; same cast the previous
  // version of this page used for scheduleSong().
  player = createPlayer(ctx as any, song);
  player.onTimeUpdate(() => updateScrubberAndClock());

  const { scrubber, nowPlayingTitle } = els();
  scrubber.min = '0';
  scrubber.max = String(Math.max(1, Math.round(song.duration * 1000)));
  scrubber.value = '0';
  nowPlayingTitle.textContent = label;
  renderTrackList(song);
  updatePlayPauseLabel();
  updateScrubberAndClock();
  refreshTuningDemoTrackList(song);
  log(`Loaded "${label}": ${song.trackSummaries.length} track(s), ${song.events.length} note(s), ${song.duration.toFixed(1)}s.`);
}

function ejectSong(): void {
  if (player) {
    player.stop();
    player.dispose();
    player = null;
  }
  currentSong = null;
  currentSongLabel = 'No song loaded';
  const { scrubber, nowPlayingTitle, trackList, currentTime, totalTime } = els();
  scrubber.value = '0';
  scrubber.max = '1';
  nowPlayingTitle.textContent = currentSongLabel;
  trackList.innerHTML = '<p class="legend">Open a MIDI file or generate a test song to see its tracks here.</p>';
  currentTime.textContent = '0:00';
  totalTime.textContent = '0:00';
  updatePlayPauseLabel();
  log('Ejected. No song loaded.');
}

async function togglePlayPause(): Promise<void> {
  if (!player) return;
  const ctx = getAudioContext();
  await ctx.resume();
  if (player.getState() === 'playing') {
    player.pause();
  } else if (player.getState() === 'paused') {
    player.resume();
  } else {
    player.play();
    startAnimationLoop();
  }
  updatePlayPauseLabel();
}

function handleStop(): void {
  if (!player) return;
  player.stop();
  updatePlayPauseLabel();
  updateScrubberAndClock();
}

function handleSeekBy(deltaMs: number): void {
  if (!player) return;
  player.seek(player.getCurrentTimeMs() + deltaMs);
  updateScrubberAndClock();
}

function wireTransport(): void {
  const e = els();

  e.playPause.addEventListener('click', () => void togglePlayPause());
  e.stop.addEventListener('click', handleStop);
  e.rewind.addEventListener('click', () => handleSeekBy(-10_000));
  e.forward.addEventListener('click', () => handleSeekBy(10_000));
  e.eject.addEventListener('click', ejectSong);

  e.open.addEventListener('click', () => e.fileInput.click());
  e.fileInput.addEventListener('change', async () => {
    const file = e.fileInput.files?.[0];
    if (!file) return;
    try {
      const bytes = await file.arrayBuffer();
      const song = parseMidiFile(bytes);
      loadSong(song, file.name);
      startAnimationLoop();
    } catch (error) {
      log(`ERROR loading "${file.name}": ${(error as Error).message}`);
    } finally {
      e.fileInput.value = '';
    }
  });

  e.scrubber.addEventListener('pointerdown', () => { scrubberDragging = true; });
  e.scrubber.addEventListener('input', () => {
    e.currentTime.textContent = formatMs(Number(e.scrubber.value));
  });
  const commitScrub = () => {
    if (!player) return;
    player.seek(Number(e.scrubber.value));
    scrubberDragging = false;
    updateScrubberAndClock();
  };
  e.scrubber.addEventListener('change', commitScrub);
  e.scrubber.addEventListener('pointerup', commitScrub);

  const wireEq = (
    slider: HTMLInputElement,
    valueLabel: HTMLElement,
    getBand: () => { setGainDb(db: number): void } | null
  ) => {
    slider.addEventListener('input', () => {
      const db = Number(slider.value);
      valueLabel.textContent = `${db > 0 ? '+' : ''}${db} dB`;
      getBand()?.setGainDb(db);
    });
  };
  wireEq(e.eqLow, e.eqLowVal, () => player?.eq.low ?? null);
  wireEq(e.eqMid, e.eqMidVal, () => player?.eq.mid ?? null);
  wireEq(e.eqHigh, e.eqHighVal, () => player?.eq.high ?? null);
}

// ---------------------------------------------------------------------
// Developer test tools (collapsed section): GM program audition + full
// midi-forge test songs. Functionally unchanged from the previous
// version of this page, just demoted out of the main view.
// ---------------------------------------------------------------------

function makeNoteEvent(overrides: Partial<NoteEvent>): NoteEvent {
  return {
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 0,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 0.6,
    ...overrides,
  };
}

function buildTestPhraseEvents(program: number, baseNote: number): NoteEvent[] {
  const intervals = [0, 4, 7, 12];
  return intervals.map((interval, index) =>
    makeNoteEvent({ program, note: baseNote + interval, start: index * 0.45, duration: 0.4 })
  );
}

async function playTestPhrase(program: number, label: string): Promise<void> {
  try {
    const events = [
      ...buildTestPhraseEvents(program, 48),
      ...buildTestPhraseEvents(program, 60).map((ev) => ({ ...ev, start: ev.start + 2.2 })),
      ...buildTestPhraseEvents(program, 72).map((ev) => ({ ...ev, start: ev.start + 4.4 })),
    ];
    const song: ParsedSong = {
      format: 0, trackCount: 1, division: 480,
      duration: events.reduce((m, ev) => Math.max(m, ev.start + ev.duration), 0),
      events, infoEvents: [],
      trackSummaries: [{ index: 0, name: label, hasPlayableNotes: true, noteCount: events.length, lyricCount: 0, programCount: 1, controlChangeCount: 0, tempoCount: 0, sysexCount: 0, metaCount: 0, programValues: [program], controlNumbers: [], descriptions: [] }],
      textMetadata: { copyright: [], text: [], instrument: [] },
      tempoMap: [],
    };
    log(`--- Audition: ${label} (program ${program}) — low/mid/high test phrase ---`);
    for (const event of events) {
      const assignment = resolvePlaybackAssignment(event, {}, 'gm');
      if (assignment.mode === 'wave') {
        log(`  note ${event.note} -> OSCILLATOR waveform=${assignment.waveform}, freq=${assignment.frequencyHz.toFixed(1)}Hz`);
      }
    }
    loadSong(song, `[dev tool] ${label}`);
    const ctx = getAudioContext();
    await ctx.resume();
    player!.play();
    startAnimationLoop();
  } catch (error) {
    log(`ERROR playing ${label}: ${(error as Error).message}`);
  }
}

async function playForgeSong(seed: string, genre: '80s' | 'lounge-jazz' | 'aerobics'): Promise<void> {
  try {
    log(`Generating midi-forge song: seed="${seed}" genre="${genre}" ...`);
    const forgeSong = generateSong({ seed, genre });
    const midiBytes = songToMidiBytes(forgeSong);
    const parsed = parseMidiFile(midiBytes);
    log(`  midi-forge produced ${forgeSong.notes.length} notes; parsed back ${parsed.events.length} events.`);
    loadSong(parsed, `midi-forge: ${genre} (seed "${seed}")`);
    const ctx = getAudioContext();
    await ctx.resume();
    player!.play();
    startAnimationLoop();
    log(`  now playing via the real player transport (play/pause/seek/scrubber all active).`);
  } catch (error) {
    log(`ERROR playing forge song: ${(error as Error).message}`);
  }
}

function programName(program: number): string {
  return GENERAL_MIDI_PROGRAM_NAMES[program] ?? `program ${program}`;
}

function wireButton(id: string, handler: () => void | Promise<void>): void {
  const button = document.getElementById(id) as HTMLButtonElement;
  button.addEventListener('click', () => void handler());
}

function wireDevTools(): void {
  wireButton('btn-wave-0', () => playTestPhrase(0, `OSCILLATOR: ${programName(0)}`));
  wireButton('btn-wave-35', () => playTestPhrase(35, `OSCILLATOR: ${programName(35)}`));
  wireButton('btn-wave-50', () => playTestPhrase(50, `OSCILLATOR: ${programName(50)}`));
  wireButton('btn-wave-73', () => playTestPhrase(73, `OSCILLATOR: ${programName(73)}`));
  wireButton('btn-wave-81', () => playTestPhrase(81, `OSCILLATOR: ${programName(81)}`));
  wireButton('btn-wave-99', () => playTestPhrase(99, `OSCILLATOR: ${programName(99)}`));

  wireButton('btn-forge-80s', () => playForgeSong('midi-player-demo-80s', '80s'));
  wireButton('btn-forge-lounge', () => playForgeSong('midi-player-demo-lounge', 'lounge-jazz'));
  wireButton('btn-forge-aerobics', () => playForgeSong('midi-player-demo-aerobics', 'aerobics'));
}

function init(): void {
  log('Demo page loaded. Open a MIDI file, or use a developer test tool below to load a song, then use the transport controls.');
  ejectSong();
  wireTransport();
  wireDevTools();

  initPianoFamilyDemo();
  initPianoFamilyCharts();
  initTuningDemo(() => currentSong);
  void initResearchPanel('research-panel', './piano-acoustics-research.md');

  (window as any).__midiPlayerDemoReady = true;
  log('All controls wired.');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
