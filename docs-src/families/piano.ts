/**
 * Piano-family interactive demo wiring (GM programs 0-7).
 *
 * This is the first of what's intended to eventually be one "family"
 * module per GM instrument family (Piano today; Organ/Strings/Brass/etc.
 * later, once those get their own synthesis models) -- see
 * `src/instrument-family-voices.ts` for the matching registry on the
 * engine side. Everything below calls the real public API
 * (`startSongScheduler()`, `parseMidiFile()`) against a real `AudioContext`;
 * there is no mock here, unlike the test suite.
 */
import {
  parseMidiFile,
  startSongScheduler,
  getPianoRegisterProfile,
  type NoteEvent,
  type ParsedSong,
  type SongScheduler,
  type TrackSoundMap,
} from '../../src/index.ts';

function log(message: string): void {
  const pane = document.getElementById('log') as HTMLPreElement;
  pane.textContent += message + '\n';
  pane.scrollTop = pane.scrollHeight;
  console.log('[piano family demo]', message);
}

let sharedAudioContext: AudioContext | null = null;

/** DIAGNOSTIC: the reported symptom (a short blip then hard silence, even
 * after the autoplay-gesture-ordering fix) cannot be reproduced in headless/
 * automated testing -- Chrome's autoplay enforcement differs there. This
 * watchdog makes the AudioContext's real state visible ON THE PAGE ITSELF
 * (no DevTools needed) so a real failed attempt can be read directly off
 * screen: every `state` transition (e.g. an unexpected running->suspended
 * flip partway through playback, which would exactly explain "plays briefly
 * then goes silent" without ever throwing a JS error) is timestamped and
 * logged, and a live readout shows current state/time continuously. */
function watchContext(ctx: AudioContext): void {
  const pane = document.getElementById('piano-diagnostics') as HTMLPreElement | null;
  if (!pane || pane.dataset.watching) return;
  pane.dataset.watching = '1';
  const t0 = performance.now();
  const note = (msg: string) => {
    const line = `[diag +${((performance.now() - t0) / 1000).toFixed(2)}s] ${msg}`;
    console.log(line);
    pane.textContent += line + '\n';
    pane.scrollTop = pane.scrollHeight;
  };
  note(`AudioContext created, initial state=${ctx.state}, sampleRate=${ctx.sampleRate}`);
  ctx.addEventListener('statechange', () => note(`AudioContext state changed -> ${ctx.state} (ctx.currentTime=${ctx.currentTime.toFixed(3)})`));
  let lastState = ctx.state;
  setInterval(() => {
    if (ctx.state !== lastState) {
      note(`(poll) state drifted ${lastState} -> ${ctx.state} without a statechange event firing`);
      lastState = ctx.state;
    }
    const live = document.getElementById('piano-diagnostics-live');
    if (live) live.textContent = `AudioContext: state=${ctx.state}  currentTime=${ctx.currentTime.toFixed(2)}s  wallClock=+${((performance.now() - t0) / 1000).toFixed(1)}s`;
  }, 200);
}

function getAudioContext(): AudioContext {
  if (!sharedAudioContext) {
    sharedAudioContext = new AudioContext();
    watchContext(sharedAudioContext);
  }
  return sharedAudioContext;
}

/** The scheduler driving whatever the LAST `playSong()` call started, so
 * the next call can stop it first. Without this, each button click stacked
 * a new, independently-sustaining set of voices on top of the ones still
 * ringing from earlier clicks (most audibly the pedal-down button, whose
 * note can hang for up to `MAX_PEDAL_HANG_SECONDS`). `stop()` fades out
 * everything still sounding and schedules nothing further. */
let activeScheduler: SongScheduler | null = null;

function makeNoteEvent(overrides: Partial<NoteEvent>): NoteEvent {
  return {
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 0,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 0.8,
    ...overrides,
  };
}

function makeSong(events: NoteEvent[], infoEvents: ParsedSong['infoEvents'] = [], duration = 8): ParsedSong {
  return {
    format: 1, trackCount: 1, division: 480, duration,
    trackSummaries: [], textMetadata: { copyright: [], text: [], instrument: [] }, tempoMap: [],
    events,
    infoEvents,
  };
}

/** DIAGNOSTIC evidence (real, reproduced repeatedly): after the autoplay-
 * gesture-ordering fix, `ctx.resume()`'s own returned PROMISE can still
 * hang indefinitely -- never resolving, never rejecting -- even though the
 * page is not frozen and `ctx.state` itself is already (or becomes)
 * `'running'`. `await ctx.resume()` blocking on that promise is exactly
 * what produced "plays a short blip [whatever had already been scheduled
 * before this point] then permanent silence until reload": every line of
 * code after the await (stopping old voices, logging, and -- critically --
 * the entire `scheduleSong()` call that creates every oscillator) never
 * ran at all. This never throws, so the existing try/catch around
 * `playRealSong()` couldn't have caught it either. Root cause of the
 * `resume()` promise itself hanging is outside this code's control (a
 * browser-level AudioContext implementation quirk); the fix here is to
 * never let scheduling block on it: call `resume()` for its side effect
 * (unlocking the context) but proceed once `ctx.state === 'running'`,
 * whichever comes first -- racing the promise against a short poll/timeout
 * rather than awaiting it unconditionally. */
function resumeWithTimeout(ctx: AudioContext, timeoutMs = 400): Promise<void> {
  if (ctx.state === 'running') return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    ctx.resume().then(done, done);
    const start = performance.now();
    const poll = () => {
      if (settled) return;
      if (ctx.state === 'running' || performance.now() - start > timeoutMs) {
        done();
        return;
      }
      setTimeout(poll, 25);
    };
    poll();
  });
}

async function playSong(song: ParsedSong, label: string, trackSoundMap: TrackSoundMap = {}): Promise<void> {
  const ctx = getAudioContext();
  await resumeWithTimeout(ctx);
  // Silence whatever the previous click started before starting this one.
  activeScheduler?.stop();
  log(`--- Playing: ${label} ---`);
  // NOT `scheduleSong()`: that builds every note of the song up front, and
  // a real-time AudioContext pays for every connected node on every render
  // quantum whether it has started or not. For Evening Star March that was
  // about 33,000 nodes and the audio thread ran at under a tenth of real
  // time -- the "blip, then silence" bug (`currentTime` crawling while
  // `state` stayed 'running'). The scheduler creates each note only a few
  // seconds before it's due and releases it when it has finished.
  const scheduler = startSongScheduler(ctx as any, song, {
    profile: 'gm',
    trackSoundMap,
    onEnded: () => log(`  finished: ${label}`),
  });
  activeScheduler = scheduler;
  const pianoVoiceCount = scheduler.getActiveVoices().filter((v) => v.pianoVoice).length;
  log(
    `  scheduling ${scheduler.totalNoteCount} voice(s) just-in-time: ${scheduler.getScheduledNoteCount()} queued for the first few seconds ` +
      `(${pianoVoiceCount} through the additive piano-timbre voice), the rest as playback reaches them.`
  );
}

/** Effect 1: the same note held, with and without the sustain pedal down
 * at note-off -- audibly proves the CC64 release-timing fix actually runs
 * through `scheduleSong()` now. */
async function playPedalComparison(pedalDown: boolean): Promise<void> {
  try {
    const event = makeNoteEvent({ program: 0, note: 48, velocity: 100, start: 0, duration: 0.5 }); // short key-hold
    const infoEvents: ParsedSong['infoEvents'] = pedalDown
      ? [{ type: 'controlChange', trackIndex: 0, start: 0, channel: 0, controller: 64, value: 127 }]
      : [];
    const song = makeSong([event], infoEvents, 9);
    await playSong(song, pedalDown ? 'Sustain pedal DOWN (note rings past note-off)' : 'Sustain pedal UP (note damps at note-off)');
  } catch (error) {
    log(`ERROR: ${(error as Error).message}`);
  }
}

/** Effect 2: the same note at low vs. high velocity -- proves brightness
 * (harmonic rolloff), not just loudness, changes with hammer velocity. */
async function playVelocityComparison(hard: boolean): Promise<void> {
  try {
    const event = makeNoteEvent({ program: 0, note: 60, velocity: hard ? 125 : 25, start: 0, duration: 1.2 });
    const song = makeSong([event], [], 4);
    await playSong(song, hard ? 'Hard strike (velocity 125) — brighter, more upper-partial energy' : 'Soft strike (velocity 25) — duller');
  } catch (error) {
    log(`ERROR: ${(error as Error).message}`);
  }
}

/** Effect 3: a bass register note vs. a treble register note at the same
 * velocity -- proves register-dependent inharmonicity/decay, not a
 * uniform pitch-shifted copy of one oscillator. */
async function playRegisterComparison(register: 'bass' | 'treble'): Promise<void> {
  try {
    const note = register === 'bass' ? 33 : 96;
    const event = makeNoteEvent({ program: 0, note, velocity: 100, start: 0, duration: 1 });
    const song = makeSong([event], [], 9);
    const profile = getPianoRegisterProfile(note);
    await playSong(
      song,
      `${register === 'bass' ? 'Bass' : 'Treble'} register (note ${note}) — B=${profile.inharmonicityCoefficient}, decay=${profile.naturalDecaySeconds}s`
    );
  } catch (error) {
    log(`ERROR: ${(error as Error).message}`);
  }
}

/** Effect 4: a full real Forgotten Staves piece, old flat-oscillator
 * sound vs. the new additive piano timbre -- the actual point of this
 * whole change. `oscillatorOnly` forces every track to the flat
 * sine-wave fallback via an explicit TrackSoundMap override (the exact
 * mechanism that makes `scheduleSong()` skip the piano-family route),
 * reproducing the *old* behavior on the *same* real MIDI file, not a
 * synthetic comparison tone. */
async function playRealSong(path: string, label: string, oscillatorOnly: boolean): Promise<void> {
  // AUTOPLAY-POLICY FIX: Chrome's autoplay policy unlocks an AudioContext
  // based on transient user-activation that expires in real time and does
  // NOT survive an `await` on network I/O -- it is not simply "call
  // resume() somewhere in the click handler's call stack", it must be
  // called SYNCHRONOUSLY, before the first `await`, while the click's
  // activation is still live. The old code awaited `fetch()` (and
  // `response.arrayBuffer()`) BEFORE ever touching the AudioContext, so by
  // the time `playSong()`'s `ctx.resume()` finally ran, the gesture window
  // had often already expired -- especially with a cold cache (slower
  // fetch), which is exactly what real users hit and what a headless/
  // automated browser's relaxed autoplay enforcement hides. Fix: grab the
  // (possibly already-created) AudioContext and START the resume() call
  // HERE, synchronously, as the very first thing this click handler does,
  // before any `await`. We don't block on it yet (the promise is awaited
  // below, after the async fetch/parse, right before scheduling notes) --
  // what matters for Chrome's policy is that the *call* itself happens
  // inside the still-live gesture, not that we've already awaited it.
  const ctx = getAudioContext();
  const resumePromise = ctx.resume();
  try {
    log(`Fetching ${path} ...`);
    const response = await fetch(path);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const song = parseMidiFile(bytes);
    log(`  parsed ${song.events.length} notes, duration ${song.duration.toFixed(1)}s.`);

    const trackSoundMap: TrackSoundMap = {};
    if (oscillatorOnly) {
      for (const track of song.trackSummaries) trackSoundMap[track.index] = 'wave:sine';
    }

    // NOTE: we deliberately do NOT `await resumePromise` here -- that
    // promise can hang indefinitely (see `resumeWithTimeout()`'s doc
    // comment above), which silently blocked the rest of this function
    // forever with no error ever surfacing. `resume()` was already
    // called synchronously above for its side effect; `playSong()` below
    // uses `resumeWithTimeout()` to proceed safely regardless of whether
    // this promise ever actually settles. Still attach a no-op catch so
    // an eventual rejection doesn't surface as an unhandled rejection.
    resumePromise.catch(() => {});
    await playSong(song, `${label}${oscillatorOnly ? ' [OLD: flat oscillator, forced]' : ' [NEW: additive piano timbre]'}`, trackSoundMap);
  } catch (error) {
    log(`ERROR loading/playing ${path}: ${(error as Error).message}`);
    console.error(error);
  }
}

function wireButton(id: string, handler: () => void | Promise<void>): void {
  const button = document.getElementById(id);
  if (!button) return;
  button.addEventListener('click', () => void handler());
}

export function initPianoFamilyDemo(): void {
  wireButton('btn-piano-pedal-down', () => playPedalComparison(true));
  wireButton('btn-piano-pedal-up', () => playPedalComparison(false));
  wireButton('btn-piano-velocity-soft', () => playVelocityComparison(false));
  wireButton('btn-piano-velocity-hard', () => playVelocityComparison(true));
  wireButton('btn-piano-register-bass', () => playRegisterComparison('bass'));
  wireButton('btn-piano-register-treble', () => playRegisterComparison('treble'));

  // NOTE: these paths are relative to docs/families/piano.html (this
  // module's only caller now that the piano demo lives on its own family
  // page, not docs/index.html), hence '../assets/...' rather than
  // './assets/...'.
  wireButton('btn-piano-song-old', () =>
    playRealSong('../assets/evening-star-march.mid', 'Evening Star March (full piece)', true)
  );
  wireButton('btn-piano-song-new', () =>
    playRealSong('../assets/evening-star-march.mid', 'Evening Star March (full piece)', false)
  );
  wireButton('btn-polka-song-old', () =>
    playRealSong('../assets/el-dorado-polka.mid', 'El Dorado Polka (full piece)', true)
  );
  wireButton('btn-polka-song-new', () =>
    playRealSong('../assets/el-dorado-polka.mid', 'El Dorado Polka (full piece)', false)
  );
}
