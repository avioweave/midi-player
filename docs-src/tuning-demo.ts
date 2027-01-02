/**
 * Interactive tuning-fault demo dialog (player-level piano mistuning, not
 * baked into any MIDI file -- see `src/tuning-profile.ts` and
 * `docs/tuning-fault-research.md`).
 *
 * Lets a user: pick a track (either from whatever song is currently
 * loaded in the main player, or a built-in demo phrase if nothing's
 * loaded), choose a named fault preset or hand-tune individual sliders,
 * and A/B it against the pristine (A440, no faults) rendering of the
 * exact same notes -- both played through the real `scheduleSong()` /
 * `schedulePianoVoice()` path against a real `AudioContext`, not a
 * pre-rendered audio file.
 */
import {
  scheduleSong,
  type NoteEvent,
  type ParsedSong,
  type ScheduledVoice,
  type TuningProfile,
  type RegisterDriftPoint,
  type ReferencePitchPresetName,
  PRISTINE_TUNING_PROFILE,
  HONKY_TONK_TUNING_PROFILE,
  BADLY_OUT_OF_TUNE_SALOON_PROFILE,
  MOSTLY_FINE_ONE_WEAK_STRING_PROFILE,
  SLIGHTLY_FLAT_BASS_CURVE,
  SLIGHTLY_SHARP_TREBLE_CURVE,
  UNEVEN_REGISTER_DRIFT_CURVE,
  REFERENCE_PITCH_PRESETS,
} from '../src/index.ts';

function log(message: string): void {
  const pane = document.getElementById('log') as HTMLPreElement | null;
  if (pane) {
    pane.textContent += message + '\n';
    pane.scrollTop = pane.scrollHeight;
  }
  console.log('[tuning demo]', message);
}

let sharedAudioContext: AudioContext | null = null;
function getAudioContext(): AudioContext {
  if (!sharedAudioContext) sharedAudioContext = new AudioContext();
  return sharedAudioContext;
}

let activeVoices: ScheduledVoice[] = [];
function stopActiveVoices(ctx: AudioContext): void {
  const now = ctx.currentTime;
  for (const voice of activeVoices) {
    try {
      voice.source?.stop(now);
    } catch {
      /* already stopped */
    }
    if (voice.pianoVoice) {
      for (const partial of voice.pianoVoice.oscillators) {
        try {
          partial.oscillator.stop(now + 0.02);
        } catch {
          /* already stopped */
        }
      }
      try {
        voice.pianoVoice.hammerTransient?.noiseSource.stop(now);
      } catch {
        /* already stopped */
      }
    }
  }
  activeVoices = [];
}

function makeNoteEvent(overrides: Partial<NoteEvent>): NoteEvent {
  return {
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 0,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 0.55,
    ...overrides,
  };
}

/** A short, recognizable phrase (arpeggio across bass/mid/treble) so a
 * fault's register-dependent behavior (drift curves, stretch) is audible
 * across the whole keyboard, not just one note. */
function buildDemoPhrase(trackIndex: number): NoteEvent[] {
  const notes = [36, 43, 48, 52, 55, 60, 64, 67, 72, 76, 79, 84, 91, 96];
  return notes.map((note, index) => makeNoteEvent({ trackIndex, note, start: index * 0.35, duration: 0.5 }));
}

function makeDemoSong(trackIndex: number): ParsedSong {
  const events = buildDemoPhrase(trackIndex);
  const duration = events.reduce((m, e) => Math.max(m, e.start + e.duration), 0) + 1.5;
  return {
    format: 1,
    trackCount: 1,
    division: 480,
    duration,
    events,
    infoEvents: [],
    trackSummaries: [
      {
        index: trackIndex, name: 'Tuning demo phrase', hasPlayableNotes: true, noteCount: events.length,
        lyricCount: 0, programCount: 1, controlChangeCount: 0, tempoCount: 0, sysexCount: 0, metaCount: 0,
        programValues: [0], controlNumbers: [], descriptions: [],
      },
    ],
    textMetadata: { copyright: [], text: [], instrument: [] },
    tempoMap: [],
  };
}

const NAMED_PRESETS: Record<string, TuningProfile> = {
  pristine: PRISTINE_TUNING_PROFILE,
  honkyTonk: HONKY_TONK_TUNING_PROFILE,
  badlyOutOfTuneSaloon: BADLY_OUT_OF_TUNE_SALOON_PROFILE,
  mostlyFineOneWeakString: MOSTLY_FINE_ONE_WEAK_STRING_PROFILE,
};

const DRIFT_CURVES: Record<string, RegisterDriftPoint[] | undefined> = {
  none: undefined,
  flatBass: SLIGHTLY_FLAT_BASS_CURVE,
  sharpTreble: SLIGHTLY_SHARP_TREBLE_CURVE,
  uneven: UNEVEN_REGISTER_DRIFT_CURVE,
};

function els() {
  return {
    trackSelect: document.getElementById('tuning-track-select') as HTMLSelectElement,
    presetSelect: document.getElementById('tuning-preset-select') as HTMLSelectElement,
    referenceSelect: document.getElementById('tuning-reference-select') as HTMLSelectElement,
    driftSelect: document.getElementById('tuning-drift-select') as HTMLSelectElement,
    wireBias: document.getElementById('tuning-wire-bias') as HTMLInputElement,
    wireBiasVal: document.getElementById('tuning-wire-bias-val') as HTMLElement,
    wobbleDepth: document.getElementById('tuning-wobble-depth') as HTMLInputElement,
    wobbleDepthVal: document.getElementById('tuning-wobble-depth-val') as HTMLElement,
    stretch: document.getElementById('tuning-stretch') as HTMLInputElement,
    stretchVal: document.getElementById('tuning-stretch-val') as HTMLElement,
    missingString: document.getElementById('tuning-missing-string') as HTMLInputElement,
    lostGrip: document.getElementById('tuning-lost-grip') as HTMLInputElement,
    lostGripVal: document.getElementById('tuning-lost-grip-val') as HTMLElement,
    hammerFelt: document.getElementById('tuning-hammer-felt') as HTMLInputElement,
    playPristine: document.getElementById('btn-tuning-play-pristine') as HTMLButtonElement,
    playFault: document.getElementById('btn-tuning-play-fault') as HTMLButtonElement,
    summary: document.getElementById('tuning-profile-summary') as HTMLElement,
  };
}

function currentTrackIndex(loadedSong: ParsedSong | null): number {
  const e = els();
  if (!loadedSong || e.trackSelect.value === 'demo-phrase') return 0;
  return Number(e.trackSelect.value);
}

/** Builds the `TuningProfile` the sliders/selects currently describe. A
 * non-"custom" preset selection wins outright (matching
 * `tuning-profile.ts`'s named presets exactly, for an honest A/B against
 * the documented preset); "custom" builds from the individual controls. */
function buildProfileFromControls(): TuningProfile {
  const e = els();
  if (e.presetSelect.value !== 'custom') {
    return NAMED_PRESETS[e.presetSelect.value] ?? PRISTINE_TUNING_PROFILE;
  }

  const referenceValue = e.referenceSelect.value;
  const referencePitch = referenceValue === 'a440' ? undefined : (referenceValue as ReferencePitchPresetName);

  const biasCents = Number(e.wireBias.value);
  const wobbleDepthCents = Number(e.wobbleDepth.value);
  const stretchMultiplier = Number(e.stretch.value);
  const missingStringCount = e.missingString.checked ? 1 : 0;
  const lostGripExtraCents = Number(e.lostGrip.value);
  const missingFelt = e.hammerFelt.checked;

  const profile: TuningProfile = {
    label: 'Custom',
    referencePitch,
    registerDriftCurve: DRIFT_CURVES[e.driftSelect.value],
    wireTension: biasCents !== 0 || wobbleDepthCents > 0 ? { biasCents, wobbleDepthCents, wobbleRateHz: 4.5 } : undefined,
    stretchMultiplier: stretchMultiplier !== 1 ? stretchMultiplier : undefined,
    unisonFault:
      missingStringCount > 0 || lostGripExtraCents > 0 ? { missingStringCount, lostGripExtraCents } : undefined,
    hammerFelt: missingFelt ? { missingFelt: true } : undefined,
  };
  return profile;
}

function describeProfile(profile: TuningProfile): string {
  if (profile === PRISTINE_TUNING_PROFILE || (!profile.referencePitch && !profile.registerDriftCurve && !profile.wireTension && !profile.stretchMultiplier && !profile.unisonFault && !profile.hammerFelt)) {
    return 'Pristine: A440, no faults.';
  }
  const parts: string[] = [];
  if (profile.referencePitch) {
    const label = typeof profile.referencePitch === 'object' ? `${profile.referencePitch.hz} Hz (custom)` : REFERENCE_PITCH_PRESETS[profile.referencePitch].label;
    parts.push(`reference pitch: ${label}`);
  }
  if (profile.registerDriftCurve) parts.push(`register drift curve (${profile.registerDriftCurve.length} breakpoints)`);
  if (profile.wireTension) {
    parts.push(`wire bias ${profile.wireTension.biasCents > 0 ? '+' : ''}${profile.wireTension.biasCents}¢${profile.wireTension.wobbleDepthCents ? `, wobble ±${profile.wireTension.wobbleDepthCents}¢` : ''}`);
  }
  if (profile.stretchMultiplier !== undefined) parts.push(`stretch x${profile.stretchMultiplier}`);
  if (profile.unisonFault?.missingStringCount) parts.push(`${profile.unisonFault.missingStringCount} missing string(s)`);
  if (profile.unisonFault?.lostGripExtraCents) parts.push(`lost-grip string +${profile.unisonFault.lostGripExtraCents}¢`);
  if (profile.hammerFelt?.missingFelt) parts.push('hammer felt missing');
  return parts.length > 0 ? parts.join('; ') : 'Pristine: A440, no faults.';
}

async function playWithProfile(profile: TuningProfile | undefined, loadedSongGetter: () => ParsedSong | null, label: string): Promise<void> {
  try {
    const ctx = getAudioContext();
    await ctx.resume();
    stopActiveVoices(ctx);

    const loadedSong = loadedSongGetter();
    const trackIndex = currentTrackIndex(loadedSong);
    const song = loadedSong && els().trackSelect.value !== 'demo-phrase' ? loadedSong : makeDemoSong(trackIndex);

    log(`--- ${label}: ${profile ? describeProfile(profile) : 'Pristine: A440, no faults.'} ---`);
    const voices = scheduleSong(ctx as any, song, {
      profile: 'gm',
      tuningProfileByTrack: profile ? { [trackIndex]: profile } : undefined,
    });
    activeVoices = voices;
    log(`  scheduled ${voices.length} voice(s) on track ${trackIndex}.`);
  } catch (error) {
    log(`ERROR: ${(error as Error).message}`);
    console.error(error);
  }
}

function updateLiveLabels(): void {
  const e = els();
  e.wireBiasVal.textContent = `${Number(e.wireBias.value) > 0 ? '+' : ''}${e.wireBias.value}¢`;
  e.wobbleDepthVal.textContent = `±${e.wobbleDepth.value}¢`;
  e.stretchVal.textContent = `x${Number(e.stretch.value).toFixed(2)}`;
  e.lostGripVal.textContent = `+${e.lostGrip.value}¢`;
  e.summary.textContent = describeProfile(buildProfileFromControls());
}

/** Populates the track dropdown from whatever song is currently loaded in
 * the main player (if any), falling back to the built-in demo phrase. */
export function refreshTuningDemoTrackList(loadedSong: ParsedSong | null): void {
  const { trackSelect } = els();
  trackSelect.innerHTML = '';
  const demoOption = document.createElement('option');
  demoOption.value = 'demo-phrase';
  demoOption.textContent = 'Built-in demo phrase (no song loaded, or pick this to ignore the loaded one)';
  trackSelect.appendChild(demoOption);

  if (loadedSong) {
    for (const summary of loadedSong.trackSummaries) {
      if (!summary.hasPlayableNotes) continue;
      const option = document.createElement('option');
      option.value = String(summary.index);
      option.textContent = `Track ${summary.index + 1}: ${summary.name || '(unnamed)'} (${summary.noteCount} notes)`;
      trackSelect.appendChild(option);
    }
  }
}

export function initTuningDemo(getLoadedSong: () => ParsedSong | null): void {
  const e = els();
  refreshTuningDemoTrackList(getLoadedSong());

  e.presetSelect.addEventListener('change', () => {
    const isCustom = e.presetSelect.value === 'custom';
    for (const control of [e.referenceSelect, e.driftSelect, e.wireBias, e.wobbleDepth, e.stretch, e.missingString, e.lostGrip, e.hammerFelt]) {
      control.disabled = !isCustom;
    }
    updateLiveLabels();
  });

  for (const control of [e.wireBias, e.wobbleDepth, e.stretch, e.lostGrip, e.missingString, e.hammerFelt, e.driftSelect, e.referenceSelect]) {
    control.addEventListener('input', updateLiveLabels);
  }

  e.playPristine.addEventListener('click', () => void playWithProfile(PRISTINE_TUNING_PROFILE, getLoadedSong, 'A: Pristine'));
  e.playFault.addEventListener('click', () => void playWithProfile(buildProfileFromControls(), getLoadedSong, 'B: With fault profile'));

  updateLiveLabels();
  log('Tuning-fault demo ready: pick a track/preset/sliders, then A/B with the two buttons.');
}
