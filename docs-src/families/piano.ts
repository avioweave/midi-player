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
  type TrackSoundMap,
} from '../../src/index.ts';

function log(message: string): void {
  const pane = document.getElementById('log') as HTMLPreElement;
  pane.textContent += message + '\n';
  pane.scrollTop = pane.scrollHeight;
  console.log('[piano family demo]', message);
}

let sharedAudioContext: AudioContext | null = null;
function getAudioContext(): AudioContext {
  if (!sharedAudioContext) sharedAudioContext = new AudioContext();
  return sharedAudioContext;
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

async function playSong(song: ParsedSong, label: string, trackSoundMap: TrackSoundMap = {}): Promise<void> {
  const ctx = getAudioContext();
  await ctx.resume();
  log(`--- Playing: ${label} ---`);
  const voices = scheduleSong(ctx as any, song, { profile: 'gm', trackSoundMap });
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
