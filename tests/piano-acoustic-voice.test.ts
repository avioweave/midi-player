import { describe, expect, it } from 'vitest';
import type { AudioContextLike, AudioNodeLike, AudioParamLike, GainNodeLike, OscillatorNodeLike } from '../src/engine.ts';
import type { NoteEvent, ParsedSong } from '../src/types.ts';
import {
  extractSustainPedalEvents,
  getPianoRegisterProfile,
  resolveSustainReleaseTime,
  schedulePianoSong,
  schedulePianoVoice,
  stretchedPartialFrequencyHz,
  velocityToBrightness,
  type PedalEvent,
} from '../src/piano-acoustic-voice.ts';

/**
 * Local mock: like test-support/audio-context-mock.ts, but also records the
 * *time* of every gain scheduling call (the shared mock only records start/
 * stop oscillator calls), because this test specifically needs to prove a
 * gain node's scheduled release/stop time moves when a pedal-release event
 * arrives after the note's nominal end -- not just that gain.value changed.
 */
interface RecordedGainCall {
  kind: 'setValueAtTime' | 'linearRampToValueAtTime' | 'exponentialRampToValueAtTime';
  value: number;
  time: number;
}

function createRecordingAudioParam(initial: number, log: RecordedGainCall[]): AudioParamLike & { __log: RecordedGainCall[] } {
  const param: AudioParamLike & { __log: RecordedGainCall[] } = {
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
  const noteGainLogs: RecordedGainCall[][] = [];
  const oscillatorStops: number[] = [];
  const bufferSourcesCreated: { start: number | null; stop: number | null }[] = [];

  const context: AudioContextLike & { noteGainLogs: RecordedGainCall[][]; oscillatorStops: number[]; bufferSourcesCreated: typeof bufferSourcesCreated } = {
    currentTime: 0,
    sampleRate: 44100,
    destination: createNode(),
    noteGainLogs,
    oscillatorStops,
    bufferSourcesCreated,
    createGain(): GainNodeLike {
      const log: RecordedGainCall[] = [];
      noteGainLogs.push(log);
      return { ...createNode(), gain: createRecordingAudioParam(1, log) };
    },
    createOscillator(): OscillatorNodeLike {
      return {
        ...createNode(),
        type: 'sine',
        frequency: createRecordingAudioParam(440, []),
        onended: null,
        start() {},
        stop(when = 0) {
          oscillatorStops.push(when);
        },
      };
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
      return {
        ...createNode(),
        type: 'highpass',
        frequency: createRecordingAudioParam(350, []),
        Q: createRecordingAudioParam(1, []),
        gain: createRecordingAudioParam(0, []),
      };
    },
  };
  return context;
}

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

describe('resolveSustainReleaseTime (pure pedal-timing logic)', () => {
  it('releases at note-off when the pedal was never pressed', () => {
    expect(resolveSustainReleaseTime([], 0, 1.0)).toBe(1.0);
  });

  it('releases at note-off when the pedal is up at note-off, even if it was down earlier', () => {
    const pedalEvents: PedalEvent[] = [
      { channel: 0, start: 0.1, down: true },
      { channel: 0, start: 0.5, down: false }, // released before note-off
    ];
    expect(resolveSustainReleaseTime(pedalEvents, 0, 1.0)).toBe(1.0);
  });

  it('extends the release to the later pedal-up time when the pedal is held past note-off', () => {
    const pedalEvents: PedalEvent[] = [
      { channel: 0, start: 0.1, down: true },
      { channel: 0, start: 3.0, down: false }, // released well after the note's own note-off
    ];
    expect(resolveSustainReleaseTime(pedalEvents, 0, 1.0)).toBe(3.0);
  });

  it('only honors pedal events on the matching MIDI channel', () => {
    const pedalEvents: PedalEvent[] = [
      { channel: 1, start: 0.1, down: true },
      { channel: 1, start: 3.0, down: false },
    ];
    // Channel 0's note is unaffected by channel 1's pedal.
    expect(resolveSustainReleaseTime(pedalEvents, 0, 1.0)).toBe(1.0);
  });

  it('falls back to a capped hang time if the pedal is never released', () => {
    const pedalEvents: PedalEvent[] = [{ channel: 0, start: 0.1, down: true }];
    const resolved = resolveSustainReleaseTime(pedalEvents, 0, 1.0);
    expect(resolved).toBeGreaterThan(1.0);
    expect(resolved).toBeLessThan(30); // capped, not Infinity/unbounded
  });
});

describe('extractSustainPedalEvents', () => {
  it('pulls CC64 transitions out of ParsedSong.infoEvents without needing a parser change', () => {
    const song: ParsedSong = {
      format: 1, trackCount: 1, division: 480, duration: 5,
      events: [], trackSummaries: [], textMetadata: { copyright: [], text: [], instrument: [] }, tempoMap: [],
      infoEvents: [
        { type: 'controlChange', trackIndex: 0, start: 0.2, channel: 0, controller: 64, value: 127 },
        { type: 'controlChange', trackIndex: 0, start: 0.2, channel: 0, controller: 67, value: 127 }, // soft pedal, should be ignored
        { type: 'controlChange', trackIndex: 0, start: 2.0, channel: 0, controller: 64, value: 0 },
        { type: 'controlChange', trackIndex: 0, start: 0.3, channel: 1, controller: 64, value: 127 }, // other channel
      ],
    };

    const events = extractSustainPedalEvents(song, 0);
    expect(events).toEqual([
      { channel: 0, start: 0.2, down: true },
      { channel: 0, start: 2.0, down: false },
    ]);
  });
});

describe('schedulePianoVoice: sustain-pedal behavior actually differs from note-off-ends-the-note', () => {
  it('without the pedal, the note gain starts releasing at its own note-off time', () => {
    const audioContext = createRecordingAudioContext();
    const event = makeNoteEvent({ start: 0, duration: 1 }); // note-off at t=1

    const voice = schedulePianoVoice(audioContext, event, { pedalEvents: [] });

    expect(voice.releaseStartTime).toBe(1);
    expect(voice.stopTime).toBe(1 + voice.registerProfile.naturalDecaySeconds);

    const log = (voice.noteGain.gain as any).__log as RecordedGainCall[];
    const decayCall = log.find((call) => call.kind === 'exponentialRampToValueAtTime')!;
    expect(decayCall.time).toBe(voice.stopTime);
  });

  it('with the pedal held past note-off, the scheduled release/stop time moves later', () => {
    const audioContext = createRecordingAudioContext();
    const event = makeNoteEvent({ start: 0, duration: 1 }); // note-off at t=1
    const pedalEvents: PedalEvent[] = [
      { channel: 0, start: 0, down: true },
      { channel: 0, start: 4.5, down: false }, // pedal released long after note-off
    ];

    const withoutPedal = schedulePianoVoice(audioContext, event, { pedalEvents: [] });
    const withPedal = schedulePianoVoice(audioContext, event, { pedalEvents });

    // The core claim: holding the pedal past note-off moves the resolved
    // release time (and therefore the scheduled stop time) later than the
    // plain note-off case -- the note keeps ringing instead of cutting off.
    expect(withPedal.releaseStartTime).toBe(4.5);
    expect(withPedal.releaseStartTime).toBeGreaterThan(withoutPedal.releaseStartTime);
    expect(withPedal.stopTime).toBeGreaterThan(withoutPedal.stopTime);

    // And it's reflected in the actual scheduled Web Audio gain automation,
    // not just the returned metadata: the exponential-decay ramp for this
    // voice's note gain is scheduled later than the no-pedal voice's.
    const withoutPedalLog = (withoutPedal.noteGain.gain as any).__log as RecordedGainCall[];
    const withPedalLog = (withPedal.noteGain.gain as any).__log as RecordedGainCall[];
    const withoutPedalDecay = withoutPedalLog.find((call) => call.kind === 'exponentialRampToValueAtTime')!;
    const withPedalDecay = withPedalLog.find((call) => call.kind === 'exponentialRampToValueAtTime')!;
    expect(withPedalDecay.time).toBeGreaterThan(withoutPedalDecay.time);
  });

  it('every oscillator is stopped no earlier than the resolved (pedal-aware) release', () => {
    const audioContext = createRecordingAudioContext();
    const event = makeNoteEvent({ start: 0, duration: 1 });
    const pedalEvents: PedalEvent[] = [
      { channel: 0, start: 0, down: true },
      { channel: 0, start: 5, down: false },
    ];

    const voice = schedulePianoVoice(audioContext, event, { pedalEvents });

    expect(voice.oscillators.length).toBeGreaterThan(1); // multiple partials/unison strings, not one oscillator
    for (const stopAt of audioContext.oscillatorStops) {
      expect(stopAt).toBeGreaterThanOrEqual(voice.releaseStartTime);
    }
  });
});

describe('register-dependent synthesis (bass vs. treble)', () => {
  it('bass notes get a much longer natural decay than treble notes', () => {
    const bass = getPianoRegisterProfile(33); // low A1
    const treble = getPianoRegisterProfile(96); // high C7

    expect(bass.naturalDecaySeconds).toBeGreaterThan(treble.naturalDecaySeconds);
  });

  it('treble notes have a larger inharmonicity coefficient than bass notes (shorter, stiffer strings)', () => {
    const bass = getPianoRegisterProfile(33);
    const treble = getPianoRegisterProfile(96);

    expect(treble.inharmonicityCoefficient).toBeGreaterThan(bass.inharmonicityCoefficient);
  });

  it('bass notes are single-strung while mid/treble notes use multiple unison strings', () => {
    expect(getPianoRegisterProfile(33).unisonStrings).toBe(1);
    expect(getPianoRegisterProfile(60).unisonStrings).toBeGreaterThan(1);
    expect(getPianoRegisterProfile(96).unisonStrings).toBeGreaterThan(1);
  });

  it('stretched partials run sharp of integer harmonics, increasingly so for higher partials', () => {
    const fundamentalHz = 440;
    const second = stretchedPartialFrequencyHz(fundamentalHz, 2, 0.001);
    const tenth = stretchedPartialFrequencyHz(fundamentalHz, 10, 0.001);

    expect(second).toBeGreaterThan(fundamentalHz * 2);
    // The higher partial is stretched by a larger relative amount.
    expect((tenth - fundamentalHz * 10) / (fundamentalHz * 10)).toBeGreaterThan((second - fundamentalHz * 2) / (fundamentalHz * 2));
  });
});

describe('velocity-driven brightness (timbre, not just gain)', () => {
  it('higher velocity yields a higher brightness coefficient', () => {
    expect(velocityToBrightness(110)).toBeGreaterThan(velocityToBrightness(40));
  });

  it('a harder-struck note has a louder upper partial relative to its fundamental than a soft one', () => {
    const audioContext = createRecordingAudioContext();
    const soft = schedulePianoVoice(audioContext, makeNoteEvent({ velocity: 25, note: 60 }), { pedalEvents: [] });
    const hard = schedulePianoVoice(audioContext, makeNoteEvent({ velocity: 120, note: 60 }), { pedalEvents: [] });

    const softSecondPartialGain = soft.oscillators.find((osc) => osc.partialRatio === 2)!.gain.gain.value;
    const hardSecondPartialGain = hard.oscillators.find((osc) => osc.partialRatio === 2)!.gain.gain.value;
    const softFundamentalGain = soft.oscillators.find((osc) => osc.partialRatio === 1)!.gain.gain.value;
    const hardFundamentalGain = hard.oscillators.find((osc) => osc.partialRatio === 1)!.gain.gain.value;

    expect(hardSecondPartialGain / hardFundamentalGain).toBeGreaterThan(softSecondPartialGain / softFundamentalGain);
  });
});

describe('schedulePianoSong (opt-in, additive alongside scheduleSong)', () => {
  it('schedules every note and resolves each channel pedal independently', () => {
    const audioContext = createRecordingAudioContext();
    const song: ParsedSong = {
      format: 1, trackCount: 1, division: 480, duration: 5,
      trackSummaries: [], textMetadata: { copyright: [], text: [], instrument: [] }, tempoMap: [],
      events: [
        makeNoteEvent({ channel: 0, note: 60, start: 0, duration: 1 }),
        makeNoteEvent({ channel: 1, note: 72, start: 0, duration: 1 }),
      ],
      infoEvents: [
        { type: 'controlChange', trackIndex: 0, start: 0, channel: 0, controller: 64, value: 127 },
        { type: 'controlChange', trackIndex: 0, start: 4, channel: 0, controller: 64, value: 0 }, // channel 0 pedal held
        // channel 1 gets no CC64 at all -> plain note-off release
      ],
    };

    const voices = schedulePianoSong(audioContext, song);
    expect(voices).toHaveLength(2);

    const channel0Voice = voices.find((voice) => voice.event.channel === 0)!;
    const channel1Voice = voices.find((voice) => voice.event.channel === 1)!;

    expect(channel0Voice.releaseStartTime).toBe(4); // pedal-held channel rings past note-off
    expect(channel1Voice.releaseStartTime).toBe(1); // unpedaled channel releases at note-off
  });
});

describe('hammer-strike transient: a felt-hammer thud blended into the attack, not a separate bright click', () => {
  it('schedules a real noise-buffer source (not just the harmonic oscillators) for every note', () => {
    const audioContext = createRecordingAudioContext();
    const voice = schedulePianoVoice(audioContext, makeNoteEvent({ velocity: 100 }), { pedalEvents: [] });

    expect(voice.hammerTransient).not.toBeNull();
    expect(audioContext.bufferSourcesCreated).toHaveLength(1);
    expect(audioContext.bufferSourcesCreated[0]!.start).toBe(voice.startTime);
  });

  it('the noise buffer actually contains noise (not silence / not a flat DC value)', () => {
    const audioContext = createRecordingAudioContext();
    let capturedBuffer: Float32Array | null = null;
    const originalCreateBuffer = audioContext.createBuffer.bind(audioContext);
    audioContext.createBuffer = (channels, length, sampleRate) => {
      const buffer = originalCreateBuffer(channels, length, sampleRate);
      capturedBuffer = buffer.getChannelData(0);
      return buffer;
    };

    schedulePianoVoice(audioContext, makeNoteEvent(), { pedalEvents: [] });

    expect(capturedBuffer).not.toBeNull();
    const samples = capturedBuffer as unknown as Float32Array;
    expect(samples.length).toBeGreaterThan(0);
    const distinctValues = new Set(Array.from(samples)).size;
    expect(distinctValues).toBeGreaterThan(samples.length / 2); // genuinely random, not a constant
    expect(Math.max(...Array.from(samples))).toBeLessThanOrEqual(1);
    expect(Math.min(...Array.from(samples))).toBeGreaterThanOrEqual(-1);
  });

  it('a harder hammer strike produces a brighter (higher LOWPASS cutoff, shorter contact time) transient than a soft one', () => {
    const audioContext = createRecordingAudioContext();
    const soft = schedulePianoVoice(audioContext, makeNoteEvent({ velocity: 25 }), { pedalEvents: [] });
    const hard = schedulePianoVoice(audioContext, makeNoteEvent({ velocity: 120 }), { pedalEvents: [] });

    expect(hard.hammerTransient!.cutoffHz).toBeGreaterThan(soft.hammerTransient!.cutoffHz);
    // The physical quantity driving that cutoff moves the other way: a
    // harder strike has a SHORTER hammer-string contact time.
    expect(hard.hammerTransient!.contactSecondsUsed).toBeLessThan(soft.hammerTransient!.contactSecondsUsed);
  });

  it('the transient is short (a click), not a sustained hiss', () => {
    const audioContext = createRecordingAudioContext();
    const voice = schedulePianoVoice(audioContext, makeNoteEvent(), { pedalEvents: [] });
    expect(voice.hammerTransient!.durationSeconds).toBeLessThan(0.1);
  });

  it('uses a LOWPASS filter, not the old highpass click, because felt filters OUT high frequencies', () => {
    const audioContext = createRecordingAudioContext();
    const voice = schedulePianoVoice(audioContext, makeNoteEvent(), { pedalEvents: [] });
    expect(voice.hammerTransient!.filter.type).toBe('lowpass');
  });

  it('the cutoff stays in a felt-thud-consistent low/lower-mid band across the full velocity range (well under bright-click territory)', () => {
    const audioContext = createRecordingAudioContext();
    const pp = schedulePianoVoice(audioContext, makeNoteEvent({ velocity: 1 }), { pedalEvents: [] });
    const ff = schedulePianoVoice(audioContext, makeNoteEvent({ velocity: 127 }), { pedalEvents: [] });

    // Real measured piano hammer-string contact times (Askenfelt & Jansson
    // 1993) run from ~0.6ms (hard treble) to ~3.1ms (soft bass); fc~=1/tau
    // over that range puts the physically-grounded cutoff band at roughly
    // 300Hz-1700Hz for this note (C4/mid register) -- nowhere near the
    // previous highpass implementation's 1800-6300Hz "click" range.
    expect(pp.hammerTransient!.cutoffHz).toBeLessThan(1000);
    expect(ff.hammerTransient!.cutoffHz).toBeLessThan(2000);
    expect(ff.hammerTransient!.cutoffHz).toBeGreaterThan(pp.hammerTransient!.cutoffHz);
  });

  it('the transient window sits inside the note\'s own attack ramp, not past it, so it reads as texture within the attack', () => {
    const audioContext = createRecordingAudioContext();
    const voice = schedulePianoVoice(audioContext, makeNoteEvent({ velocity: 100 }), { pedalEvents: [] });
    // MIN_ATTACK_SECONDS (the note's own linear attack ramp) is 0.005s.
    expect(voice.hammerTransient!.durationSeconds).toBeLessThanOrEqual(0.012);
  });
});

describe('schedulePianoVoice() clamps against audioContext.currentTime (regression)', () => {
  // Root cause of the reported "piano note plays for only a few
  // milliseconds" bug: a real song schedules every note's (expensive,
  // multi-oscillator) piano voice synchronously in one JS loop. If that
  // loop's own wall-clock cost ever pushes `audioContext.currentTime`
  // past a note's originally-intended `event.start` before this function
  // gets called for it (simulated here directly, without needing an
  // actually-slow loop), the OLD code derived `stopTime` from the stale
  // `event.start`-based `noteOffTime` -- so `oscillator.start()` got
  // clamped to "now" by the real Web Audio engine, but `oscillator.stop()`
  // stayed pinned to an absolute time *also* already in the past, and the
  // two collapsed onto (almost) the same instant: a near-zero-duration
  // note with no thrown error. The fix clamps `startTime` itself to
  // `currentTime` and derives every downstream time from that clamped
  // value, so the note keeps its full intended duration even though it
  // starts later than originally requested.
  it('keeps the note intact (full duration) when currentTime has already passed event.start', () => {
    const audioContext = createRecordingAudioContext();
    audioContext.currentTime = 5; // simulates scheduling having fallen 5s behind
    const event = makeNoteEvent({ start: 1, duration: 0.5 }); // intended to have started 4s ago

    const voice = schedulePianoVoice(audioContext, event, { pedalEvents: [] });

    // The old code set `startTime = event.start` (1) with `noteOffTime`
    // (1.5) and `stopTime` both already behind `currentTime` (5) -- both
    // the oscillator start AND stop calls would then clamp to ~5,
    // collapsing the note to ~0 duration. The fix must instead clamp the
    // start forward to currentTime and keep the full requested duration.
    expect(voice.startTime).toBe(5);
    expect(voice.noteOffTime).toBe(5.5); // startTime + event.duration, not event.start + event.duration
    expect(voice.stopTime - voice.startTime).toBeGreaterThan(event.duration); // survives past release+decay, not near-zero

    // And every oscillator's actual start/stop gap (what the real Web
    // Audio engine would realize) must equal the note's real duration,
    // not collapse to (near) zero.
    for (const oscillatorWhen of audioContext.oscillatorStops) {
      expect(oscillatorWhen - voice.startTime).toBeGreaterThan(0.01);
    }
  });

  it('schedules normally (no clamping) when currentTime has not caught up to event.start', () => {
    const audioContext = createRecordingAudioContext();
    audioContext.currentTime = 0;
    const event = makeNoteEvent({ start: 2, duration: 0.5 });

    const voice = schedulePianoVoice(audioContext, event, { pedalEvents: [] });

    expect(voice.startTime).toBe(2);
    expect(voice.noteOffTime).toBe(2.5);
  });
});
