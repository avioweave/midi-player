/**
 * Piano-family interactive demo wiring (GM programs 0-7).
 *
 * This is the first of what's intended to eventually be one "family"
 * module per GM instrument family (Piano today; Organ/Strings/Brass/etc.
 * later, once those get their own synthesis models) -- see
 * `src/instrument-family-voices.ts` for the matching registry on the
 * engine side. Everything below calls the real public API
 * (`scheduleSong()`, `parseMidiFile()`) against a real `AudioContext`;
 * there is no mock here, unlike the test suite.
 */
import {
  parseMidiFile,
  scheduleSong,
  getPianoRegisterProfile,
  type NoteEvent,
  type ParsedSong,
  type ScheduledVoice,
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

/** Every voice the LAST `playSong()` call scheduled, so the next call can
 * stop them first (see `stopActiveDemoVoices()` below). Root cause of the
 * reported "sustain pedal keeps layering" bug: each isolated-effect button
 * (pedal up/down, velocity, register, ...) called `scheduleSong()` again
 * on the SAME shared `AudioContext` with no idea any previous demo note
 * was still ringing -- clicking one of these buttons repeatedly (the
 * pedal-down button most audibly, since its note can hang for up to
 * `MAX_PEDAL_HANG_SECONDS`) stacked a brand new, independently-sustaining
 * voice on top of every still-playing one from earlier clicks instead of
 * replacing it, so the effect appeared to "layer"/extend indefinitely. */
let activeDemoVoices: ScheduledVoice[] = [];

/** Immediately silences every voice the last `playSong()` call scheduled
 * -- oscillators for the flat-oscillator fallback, and every partial
 * oscillator plus the hammer-transient noise source for a piano-family
 * voice -- before the next one is scheduled, so replaying an effect (or
 * clicking a different one) always starts from a clean, silent state
 * instead of stacking onto whatever was already ringing. */
function stopActiveDemoVoices(ctx: AudioContext): void {
  const now = ctx.currentTime;
  const FADE_SECONDS = 0.015; // short click-free fade instead of an abrupt cut
  for (const voice of activeDemoVoices) {
    try {
      voice.source?.stop(now);
    } catch {
      // Already stopped/ended naturally -- nothing left to silence.
    }
    if (voice.pianoVoice) {
      try {
        // Ramp the note's own gain down first so cutting it off early
        // doesn't produce an audible click -- `cancelScheduledValues` clears
        // whatever release/decay curve was already scheduled so this fade
        // is the one that actually wins.
        const gainParam = voice.pianoVoice.noteGain.gain as unknown as {
          cancelScheduledValues?(time: number): unknown;
          setValueAtTime(value: number, time: number): unknown;
          linearRampToValueAtTime(value: number, time: number): unknown;
        };
        gainParam.cancelScheduledValues?.(now);
        gainParam.setValueAtTime(gainParam.value as unknown as number, now);
        gainParam.linearRampToValueAtTime(0.0001, now + FADE_SECONDS);
      } catch {
        // Mock/test contexts may not implement cancelScheduledValues --
        // the stop() calls below still silence the note either way.
      }
      for (const partial of voice.pianoVoice.oscillators) {
        try {
          partial.oscillator.stop(now + FADE_SECONDS);
        } catch {
          // Already stopped/ended naturally.
        }
      }
      try {
        voice.pianoVoice.hammerTransient?.noiseSource.stop(now);
      } catch {
        // Already stopped/ended naturally (the hammer click is short-lived
        // and very likely already finished on its own by the time a new
        // effect gets triggered).
      }
    }
  }
  activeDemoVoices = [];
}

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
  // Silence whatever the previous isolated-effect click scheduled before
  // scheduling this one -- otherwise repeated clicks (the sustain-pedal
  // buttons most audibly, since a held-pedal note can ring for up to
  // `MAX_PEDAL_HANG_SECONDS`) stack a fresh voice on top of every
  // still-ringing one instead of replacing it. See `activeDemoVoices`'s
  // own doc comment for the full root-cause explanation.
  stopActiveDemoVoices(ctx);
  log(`--- Playing: ${label} ---`);
  const voices = scheduleSong(ctx as any, song, { profile: 'gm', trackSoundMap });
  activeDemoVoices = voices;
  const pianoVoiceCount = voices.filter((v) => v.pianoVoice).length;
  log(`  scheduled ${voices.length} voice(s), ${pianoVoiceCount} through the additive piano-timbre voice.`);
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

  wireButton('btn-piano-song-old', () =>
    playRealSong('./assets/evening-star-march.mid', 'Evening Star March (full piece)', true)
  );
  wireButton('btn-piano-song-new', () =>
    playRealSong('./assets/evening-star-march.mid', 'Evening Star March (full piece)', false)
  );
  wireButton('btn-polka-song-old', () =>
    playRealSong('./assets/el-dorado-polka.mid', 'El Dorado Polka (full piece)', true)
  );
  wireButton('btn-polka-song-new', () =>
    playRealSong('./assets/el-dorado-polka.mid', 'El Dorado Polka (full piece)', false)
  );
}
