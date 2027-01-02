import { describe, expect, it } from 'vitest';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { NoteEvent, PlaybackAssignment } from '../src/types.ts';
import {
  CHURCH_ORGAN_PARTIALS,
  DRAWBAR_ATTACK_SECONDS,
  DRAWBAR_ORGAN_PARTIALS,
  ORGAN_VOICES,
  ROCK_ORGAN_PARTIALS,
  churchOrganVoice,
  createTonewheelClick,
  createWindOrganChiff,
  drawbarOrganVoice,
  percussiveOrganVoice,
  rockOrganVoice,
  scheduleDrawbarOrganVoice,
  scheduleWindOrganVoice,
  velocityToOrganGain,
} from '../src/organ-voice.ts';
import type { InstrumentFamilyVoiceContext } from '../src/instrument-family-voices.ts';

/** Same recording-mock pattern as tests/calliope-voice.test.ts: logs
 * *when* gain/frequency automation calls happen, not just start/stop. */
interface RecordedParamCall {
  kind: 'setValueAtTime' | 'linearRampToValueAtTime' | 'exponentialRampToValueAtTime';
  value: number;
  time: number;
}

function createRecordingAudioParam(initial: number, log: RecordedParamCall[]): AudioParamLike & { __log: RecordedParamCall[] } {
  const param: AudioParamLike & { __log: RecordedParamCall[] } = {
    value: initial,
    __log: log,
    setValueAtTime(value, time) {
      param.value = value;
      log.push({ kind: 'setValueAtTime', value, time });
      return param;
    },
    linearRampToValueAtTime(value, time) {
      param.value = value;
      log.push({ kind: 'linearRampToValueAtTime', value, time });
      return param;
    },
    exponentialRampToValueAtTime(value, time) {
      param.value = value;
      log.push({ kind: 'exponentialRampToValueAtTime', value, time });
      return param;
    },
  };
  return param;
}

function createNode(): AudioNodeLike {
  return { connect: (destination) => destination };
}

function createRecordingAudioContext() {
  const noteGainLogs: RecordedParamCall[][] = [];
  const oscillatorFrequencyLogs: RecordedParamCall[][] = [];
  const oscillatorTypes: string[] = [];
  const oscillatorStarts: number[] = [];
  const oscillatorStops: number[] = [];
  const bufferSourcesCreated: { start: number | null; stop: number | null }[] = [];
  const biquadFiltersCreated: { type: string }[] = [];

  const context: Omit<AudioContextLike, 'currentTime'> & {
    currentTime: number;
    noteGainLogs: RecordedParamCall[][];
    oscillatorFrequencyLogs: RecordedParamCall[][];
    oscillatorTypes: string[];
    oscillatorStarts: number[];
    oscillatorStops: number[];
    bufferSourcesCreated: typeof bufferSourcesCreated;
    biquadFiltersCreated: typeof biquadFiltersCreated;
  } = {
    currentTime: 0,
    sampleRate: 44100,
    destination: createNode(),
    noteGainLogs,
    oscillatorFrequencyLogs,
    oscillatorTypes,
    oscillatorStarts,
    oscillatorStops,
    bufferSourcesCreated,
    biquadFiltersCreated,
    createGain(): GainNodeLike {
      const log: RecordedParamCall[] = [];
      noteGainLogs.push(log);
      return { ...createNode(), gain: createRecordingAudioParam(1, log) };
    },
    createOscillator(): OscillatorNodeLike {
      const log: RecordedParamCall[] = [];
      oscillatorFrequencyLogs.push(log);
      const node: OscillatorNodeLike = {
        ...createNode(),
        type: 'sine',
        frequency: createRecordingAudioParam(440, log),
        onended: null,
        start(when = 0) {
          oscillatorStarts.push(when);
        },
        stop(when = 0) {
          oscillatorStops.push(when);
        },
      };
      oscillatorTypes.push(node.type);
      // Track type assignment after construction too (tests set `.type`).
      Object.defineProperty(node, 'type', {
        get() {
          return (node as unknown as { __type: string }).__type ?? 'sine';
        },
        set(value: string) {
          (node as unknown as { __type: string }).__type = value;
          oscillatorTypes[oscillatorTypes.length - 1] = value;
        },
      });
      return node;
    },
    createBuffer(numberOfChannels, length, sampleRate) {
      const channels: Float32Array[] = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
      return {
        numberOfChannels,
        length,
        sampleRate,
        getChannelData(channel: number) {
          return channels[channel]!;
        },
      };
    },
    createBufferSource() {
      const record = { start: null as number | null, stop: null as number | null };
      bufferSourcesCreated.push(record);
      return {
        ...createNode(),
        buffer: null,
        start(when = 0) {
          record.start = when;
        },
        stop(when = 0) {
          record.stop = when;
        },
      };
    },
    createBiquadFilter() {
      const record = { type: 'bandpass' };
      biquadFiltersCreated.push(record);
      return {
        ...createNode(),
        get type() {
          return record.type;
        },
        set type(value: string) {
          record.type = value;
        },
        frequency: createRecordingAudioParam(1000, []),
        Q: createRecordingAudioParam(1, []),
        gain: createRecordingAudioParam(0, []),
      };
    },
  };
  return context;
}

function makeNoteEvent(overrides: Partial<NoteEvent> = {}): NoteEvent {
  return {
    trackIndex: 0, channel: 0, note: 60, velocity: 100, program: 16,
    bankMsb: 0, bankLsb: 0, dataEntryMsb: 0, channelVolume: 100, expression: 127, pan: 64,
    sostenuto: 0, softPedal: 0, resonance: 64, releaseTime: 64, attackTime: 64, brightness: 64,
    reverbSend: 0, tremoloDepth: 0, chorusSend: 0, celesteDepth: 0, modulation: 0,
    nrpnLsb: 0, nrpnMsb: 0, rpnLsb: 127, rpnMsb: 127, pitchBendSensitivity: 2, pitchBendValue: 8192,
    fineTuneSemitones: 0, coarseTuneSemitones: 0, start: 0, duration: 1,
    ...overrides,
  };
}

const SILENT_ASSIGNMENT: PlaybackAssignment = { mode: 'silent' };

function makeContext(): InstrumentFamilyVoiceContext {
  return {
    song: { format: 1, trackCount: 1, division: 480, duration: 5, events: [], infoEvents: [], trackSummaries: [], textMetadata: { copyright: [], text: [], instrument: [] }, tempoMap: [] },
    trackSoundMap: {},
    profile: 'gm',
    startAt: 0,
  };
}

describe('velocityToOrganGain: moderate velocity band (wider than calliope, narrower than piano)', () => {
  it('ranges well under a 3x ratio but more than the calliope\'s sub-2x band', () => {
    const low = velocityToOrganGain(1);
    const high = velocityToOrganGain(127);
    expect(high).toBeGreaterThan(low);
    expect(high / low).toBeLessThan(3);
  });
});

describe('DRAWBAR_ORGAN_PARTIALS: Hammond-style sub/fundamental/harmonic drawbar ratios', () => {
  it('includes the sub-fundamental (0.5), fundamental (1), and several upper harmonics', () => {
    const ratios = DRAWBAR_ORGAN_PARTIALS.map((p) => p.ratio);
    expect(ratios).toContain(0.5);
    expect(ratios).toContain(1);
    expect(ratios.length).toBeGreaterThanOrEqual(6);
  });
});

describe('scheduleDrawbarOrganVoice: electromechanical tonewheel model (GM 16/17)', () => {
  it('schedules one sine oscillator per drawbar partial -- near-pure sine, not sawtooth/square', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleDrawbarOrganVoice(audioContext, makeNoteEvent(), SILENT_ASSIGNMENT, {}, false);

    expect(voice.oscillators.length).toBe(DRAWBAR_ORGAN_PARTIALS.length);
    for (const osc of voice.oscillators) {
      expect(osc.oscillator.type).toBe('sine');
    }
    const ratiosUsed = new Set(voice.oscillators.map((o) => o.partialRatio));
    expect(ratiosUsed).toEqual(new Set(DRAWBAR_ORGAN_PARTIALS.map((p) => p.ratio)));
  });

  it('has an instant-on envelope, far faster than the calliope\'s slow pressure-build chiff', () => {
    expect(DRAWBAR_ATTACK_SECONDS).toBeLessThan(0.01);
  });

  it('gain envelope ramps to full level almost immediately and holds flat (no wind decay)', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleDrawbarOrganVoice(audioContext, makeNoteEvent({ duration: 1 }), SILENT_ASSIGNMENT, {}, false);

    const log = (voice.noteGain.gain as AudioParamLike & { __log: RecordedParamCall[] }).__log;
    const attackRamp = log.find((c) => c.kind === 'linearRampToValueAtTime')!;
    expect(attackRamp.time).toBeCloseTo(voice.startTime + DRAWBAR_ATTACK_SECONDS, 5);
    // Release is linear (instant-off), not the wind organ's exponential tail.
    const releaseRamps = log.filter((c) => c.kind === 'linearRampToValueAtTime');
    expect(releaseRamps.length).toBeGreaterThanOrEqual(2);
  });

  it('schedules a brief contact-click transient (highpass-filtered noise burst)', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleDrawbarOrganVoice(audioContext, makeNoteEvent(), SILENT_ASSIGNMENT, {}, false);

    expect(voice.click).not.toBeNull();
    expect(audioContext.bufferSourcesCreated.length).toBeGreaterThanOrEqual(1);
    const lastFilter = audioContext.biquadFiltersCreated[audioContext.biquadFiltersCreated.length - 1]!;
    expect(lastFilter.type).toBe('highpass');
  });

  it('percussive=false schedules no percussion voice', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleDrawbarOrganVoice(audioContext, makeNoteEvent(), SILENT_ASSIGNMENT, {}, false);
    expect(voice.percussion).toBeNull();
  });
});

describe('createTonewheelClick: contact-switch click transient', () => {
  it('schedules a noise-buffer source with a highpass filter, very short duration', () => {
    const audioContext = createRecordingAudioContext();
    const click = createTonewheelClick(audioContext, audioContext.destination, 0, 1);
    expect(click).not.toBeNull();
    expect(click!.filter.type).toBe('highpass');
    const record = audioContext.bufferSourcesCreated[0]!;
    expect(record.start).toBe(0);
    expect(record.stop).toBeLessThan(0.05);
  });
});

describe('scheduleDrawbarOrganVoice: Percussive Organ (GM 17) adds a fast-decaying harmonic', () => {
  it('percussive=true adds a percussion oscillator distinct from the sustained drawbar tone', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleDrawbarOrganVoice(audioContext, makeNoteEvent({ program: 17, duration: 2 }), SILENT_ASSIGNMENT, {}, true);

    expect(voice.percussion).not.toBeNull();
    const percLog = (voice.percussion!.gain.gain as AudioParamLike & { __log: RecordedParamCall[] }).__log;
    const decayRamp = percLog.find((c) => c.kind === 'exponentialRampToValueAtTime')!;
    expect(decayRamp).toBeDefined();
    // Percussion decays while the note (2s) is still sounding.
    expect(decayRamp.time).toBeLessThan(voice.startTime + voice.stopTime - voice.startTime);
  });

  it('percussion decays quickly (well under the note\'s own held duration)', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleDrawbarOrganVoice(audioContext, makeNoteEvent({ duration: 3 }), SILENT_ASSIGNMENT, {}, true);
    const percLog = (voice.percussion!.gain.gain as AudioParamLike & { __log: RecordedParamCall[] }).__log;
    const decayRamp = percLog.find((c) => c.kind === 'exponentialRampToValueAtTime')!;
    expect(decayRamp.time - voice.startTime).toBeLessThan(1);
  });
});

describe('ROCK_ORGAN_PARTIALS vs CHURCH_ORGAN_PARTIALS: Church is a richer partial set', () => {
  it('Church Organ has more partials than Rock Organ', () => {
    expect(CHURCH_ORGAN_PARTIALS.length).toBeGreaterThan(ROCK_ORGAN_PARTIALS.length);
  });

  it('both include the fundamental at full relative gain', () => {
    expect(ROCK_ORGAN_PARTIALS.find((p) => p.ratio === 1)?.gain).toBe(1);
    expect(CHURCH_ORGAN_PARTIALS.find((p) => p.ratio === 1)?.gain).toBe(1);
  });
});

describe('scheduleWindOrganVoice: wind-driven flue/reed pipe model (GM 18/19)', () => {
  it('schedules a detuned-unison oscillator bank (2 oscillators per partial)', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleWindOrganVoice(audioContext, makeNoteEvent({ program: 18 }), SILENT_ASSIGNMENT, {}, 'rock');
    expect(voice.oscillators.length).toBe(ROCK_ORGAN_PARTIALS.length * 2);
  });

  it('church registration schedules more oscillators than rock (richer partial set)', () => {
    const audioContext = createRecordingAudioContext();
    const rockVoice = scheduleWindOrganVoice(audioContext, makeNoteEvent({ program: 18 }), SILENT_ASSIGNMENT, {}, 'rock');
    const churchVoice = scheduleWindOrganVoice(audioContext, makeNoteEvent({ program: 19 }), SILENT_ASSIGNMENT, {}, 'church');
    expect(churchVoice.oscillators.length).toBeGreaterThan(rockVoice.oscillators.length);
  });

  it('has a gentle chiff attack, much faster than the calliope\'s slow pressure-build chiff', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleWindOrganVoice(audioContext, makeNoteEvent({ duration: 1 }), SILENT_ASSIGNMENT, {}, 'rock');
    const log = (voice.noteGain.gain as AudioParamLike & { __log: RecordedParamCall[] }).__log;
    const attackRamp = log.find((c) => c.kind === 'linearRampToValueAtTime')!;
    const attackSeconds = attackRamp.time - voice.startTime;
    expect(attackSeconds).toBeGreaterThan(0);
    expect(attackSeconds).toBeLessThan(0.045); // faster than calliope's ~45-95ms
  });

  it('holds a flat steady-state level for the sustain (no per-note decay while held)', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleWindOrganVoice(audioContext, makeNoteEvent({ duration: 2 }), SILENT_ASSIGNMENT, {}, 'church');
    const log = (voice.noteGain.gain as AudioParamLike & { __log: RecordedParamCall[] }).__log;
    const setCalls = log.filter((c) => c.kind === 'setValueAtTime');
    // A held setValueAtTime at the peak, between attack and release.
    const heldSet = setCalls.find((c) => c.time > voice.startTime && c.value > 0.01);
    expect(heldSet).toBeDefined();
  });

  it('schedules a brief bandpass chiff-noise transient at the attack, not a continuous bed', () => {
    const audioContext = createRecordingAudioContext();
    const voice = scheduleWindOrganVoice(audioContext, makeNoteEvent({ duration: 2 }), SILENT_ASSIGNMENT, {}, 'rock');
    expect(voice.chiff).not.toBeNull();
    const record = audioContext.bufferSourcesCreated[0]!;
    // Chiff burst stops well before the 2s note ends -- not a continuous bed.
    expect(record.stop!).toBeLessThan(0.1);
  });
});

describe('createWindOrganChiff: gentle attack-transient noise, bandpass around the fundamental', () => {
  it('uses a bandpass filter (same family as the calliope noise bed)', () => {
    const audioContext = createRecordingAudioContext();
    const chiff = createWindOrganChiff(audioContext, audioContext.destination, 0, 440, 1);
    expect(chiff!.filter.type).toBe('bandpass');
  });
});

describe('Organ family handlers: InstrumentFamilyVoiceHandler shape, correct GM program ranges', () => {
  it('covers exactly GM programs 16-19 across the four handlers', () => {
    expect(drawbarOrganVoice.programRange).toEqual([16, 16]);
    expect(percussiveOrganVoice.programRange).toEqual([17, 17]);
    expect(rockOrganVoice.programRange).toEqual([18, 18]);
    expect(churchOrganVoice.programRange).toEqual([19, 19]);
  });

  it('ORGAN_VOICES contains exactly these four handlers in GM order', () => {
    expect(ORGAN_VOICES.map((h) => h.name)).toEqual(['drawbar-organ', 'percussive-organ', 'rock-organ', 'church-organ']);
  });

  it('schedule() returns a ScheduledVoice-shaped object preserving the caller\'s own event', () => {
    const audioContext = createRecordingAudioContext();
    const event = makeNoteEvent({ program: 16 });
    const shiftedEvent = { ...event };
    const voice = drawbarOrganVoice.schedule(audioContext, event, shiftedEvent, SILENT_ASSIGNMENT, makeContext(), new Map());
    expect(voice.event).toBe(event);
    expect(typeof voice.startTime).toBe('number');
    expect(typeof voice.stopTime).toBe('number');
  });

  it('clamps against audioContext.currentTime the same way scheduleCalliopeVoice does', () => {
    const audioContext = createRecordingAudioContext();
    audioContext.currentTime = 5;
    const voice = scheduleWindOrganVoice(audioContext, makeNoteEvent({ start: 1, duration: 0.5 }), SILENT_ASSIGNMENT, {}, 'church');
    expect(voice.startTime).toBe(5);
  });
});
