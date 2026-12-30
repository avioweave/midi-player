/**
 * Standard MIDI File (SMF) reader.
 *
 * A TypeScript port of `parseMidiFile()` and its helpers from Lewis's
 * original the original player
 * `soundtrack/soundtrack-webaudio.js` ("Shoomi's Soundtrack"). The parsing
 * algorithm (running-status handling, meta-event decoding, note-on/off
 * pairing, controller/RPN/NRPN/pitch-bend timelines resolved per note-on
 * tick, tempo-map-based tick->seconds conversion) is carried over faithfully;
 * this file just gives it real types and splits it out of the original's
 * monolithic closure so it can be unit tested and reused headlessly (no
 * `window`/`AudioContext` needed to parse a file).
 */
import type {
  InfoEvent,
  MidiEventType,
  NoteEvent,
  ParsedSong,
  TempoMapEntry,
  TextMetadata,
  TrackSummary,
} from './types.ts';

interface RawEvent {
  type: MidiEventType;
  trackIndex: number;
  tick: number;
  channel?: number;
  note?: number;
  velocity?: number;
  program?: number;
  controller?: number;
  value?: number;
  microsecondsPerQuarter?: number;
  text?: string;
  numerator?: number;
  denominator?: number;
  sharpsFlats?: number;
  scale?: number;
  dataHex?: string;
  durationTicks?: number;
}

interface Reader {
  bytes: Uint8Array;
  position: number;
}

function createReader(bytes: Uint8Array): Reader {
  return { bytes, position: 0 };
}

function readAscii(reader: Reader, length: number): string {
  const text = readAsciiFromBytes(reader.bytes, reader.position, length);
  reader.position += length;
  return text;
}

function readAsciiFromBytes(bytes: Uint8Array, start: number, length: number): string {
  let text = '';
  for (let index = 0; index < length; index += 1) {
    text += String.fromCharCode(bytes[start + index] ?? 0);
  }
  return text;
}

function readU32(reader: Reader): number {
  const value =
    (reader.bytes[reader.position]! << 24) |
    (reader.bytes[reader.position + 1]! << 16) |
    (reader.bytes[reader.position + 2]! << 8) |
    reader.bytes[reader.position + 3]!;
  reader.position += 4;
  return value >>> 0;
}

function readU16(reader: Reader): number {
  const value = (reader.bytes[reader.position]! << 8) | reader.bytes[reader.position + 1]!;
  reader.position += 2;
  return value;
}

function readVarLen(reader: Reader): number {
  let value = 0;
  let byte: number;
  do {
    byte = reader.bytes[reader.position]!;
    reader.position += 1;
    value = (value << 7) | (byte & 0x7f);
  } while (byte & 0x80);
  return value;
}

function toSignedByte(value: number): number {
  return value > 127 ? value - 256 : value;
}

function bytesToHex(bytes: Uint8Array, start: number, length: number): string {
  let hex = '';
  for (let index = 0; index < length; index += 1) {
    hex += bytes[start + index]!.toString(16).padStart(2, '0');
  }
  return hex;
}

interface TrackParseResult {
  events: RawEvent[];
  summary: TrackSummary;
}

function parseTrack(reader: Reader, trackIndex: number): TrackParseResult {
  const trackId = readAscii(reader, 4);
  const trackLength = readU32(reader);
  const end = reader.position + trackLength;
  let tick = 0;
  let runningStatus = 0;
  const events: RawEvent[] = [];
  const summary: TrackSummary = {
    index: trackIndex,
    name: '',
    hasPlayableNotes: false,
    noteCount: 0,
    lyricCount: 0,
    programCount: 0,
    controlChangeCount: 0,
    tempoCount: 0,
    sysexCount: 0,
    metaCount: 0,
    programValues: [],
    controlNumbers: [],
    descriptions: [],
  };

  if (trackId !== 'MTrk') {
    throw new Error('unsupported track chunk');
  }

  while (reader.position < end) {
    const delta = readVarLen(reader);
    let status = reader.bytes[reader.position]!;
    tick += delta;

    if (status < 0x80) {
      status = runningStatus;
    } else {
      reader.position += 1;
      runningStatus = status;
    }

    if (status === 0xff) {
      const metaType = reader.bytes[reader.position]!;
      reader.position += 1;
      const metaLength = readVarLen(reader);

      if (metaType === 0x51 && metaLength === 3) {
        events.push({
          type: 'tempo',
          trackIndex,
          tick,
          microsecondsPerQuarter:
            (reader.bytes[reader.position]! << 16) |
            (reader.bytes[reader.position + 1]! << 8) |
            reader.bytes[reader.position + 2]!,
        });
        summary.tempoCount += 1;
      }

      if (metaType === 0x03) {
        const text = readAsciiFromBytes(reader.bytes, reader.position, metaLength);
        events.push({ type: 'trackName', trackIndex, tick, text });
        if (tick === 0) summary.name = text;
      }

      if (metaType === 0x01) {
        const textValue = readAsciiFromBytes(reader.bytes, reader.position, metaLength);
        const lyricDurationMatch = /^LYRICDUR:(\d+)$/i.exec(textValue);
        if (lyricDurationMatch) {
          events.push({
            type: 'lyricDuration',
            trackIndex,
            tick,
            durationTicks: Number(lyricDurationMatch[1]),
          });
        } else {
          events.push({ type: 'text', trackIndex, tick, text: textValue });
        }
      }

      if (metaType === 0x02) {
        events.push({
          type: 'copyright',
          trackIndex,
          tick,
          text: readAsciiFromBytes(reader.bytes, reader.position, metaLength),
        });
      }

      if (metaType === 0x05) {
        events.push({
          type: 'lyric',
          trackIndex,
          tick,
          text: readAsciiFromBytes(reader.bytes, reader.position, metaLength),
        });
        summary.lyricCount += 1;
      }

      if (metaType === 0x04) {
        events.push({
          type: 'instrumentName',
          trackIndex,
          tick,
          text: readAsciiFromBytes(reader.bytes, reader.position, metaLength),
        });
      }

      if (metaType === 0x58 && metaLength >= 4) {
        events.push({
          type: 'timeSignature',
          trackIndex,
          tick,
          numerator: reader.bytes[reader.position],
          denominator: Math.pow(2, reader.bytes[reader.position + 1]!),
        });
      }

      if (metaType === 0x59 && metaLength >= 2) {
        events.push({
          type: 'keySignature',
          trackIndex,
          tick,
          sharpsFlats: toSignedByte(reader.bytes[reader.position]!),
          scale: reader.bytes[reader.position + 1],
        });
      }

      if (metaType === 0x7f) {
        events.push({
          type: 'sequencerSpecific',
          trackIndex,
          tick,
          dataHex: bytesToHex(reader.bytes, reader.position, metaLength),
        });
      }

      summary.metaCount += 1;
      reader.position += metaLength;
      runningStatus = 0;
      continue;
    }

    if (status === 0xf0 || status === 0xf7) {
      reader.position += readVarLen(reader);
      summary.sysexCount += 1;
      runningStatus = 0;
      continue;
    }

    const command = status >> 4;
    const channel = status & 0x0f;

    if (command === 0x8 || command === 0x9) {
      const note = reader.bytes[reader.position]!;
      const velocity = reader.bytes[reader.position + 1]!;
      reader.position += 2;
      const isNoteOn = command === 0x9 && velocity !== 0;
      events.push({ type: isNoteOn ? 'noteOn' : 'noteOff', trackIndex, tick, channel, note, velocity });
      if (isNoteOn) {
        summary.noteCount += 1;
        summary.hasPlayableNotes = true;
      }
      continue;
    }

    if (command === 0xc) {
      const program = reader.bytes[reader.position]!;
      events.push({ type: 'program', trackIndex, tick, channel, program });
      summary.programCount += 1;
      if (!summary.programValues.includes(program)) summary.programValues.push(program);
      reader.position += 1;
      continue;
    }

    if (command === 0xb) {
      const controller = reader.bytes[reader.position]!;
      const value = reader.bytes[reader.position + 1]!;
      events.push({ type: 'controlChange', trackIndex, tick, channel, controller, value });
      summary.controlChangeCount += 1;
      if (!summary.controlNumbers.includes(controller)) summary.controlNumbers.push(controller);
      reader.position += 2;
      continue;
    }

    if (command === 0xe) {
      const value = reader.bytes[reader.position]! | (reader.bytes[reader.position + 1]! << 7);
      events.push({ type: 'pitchBend', trackIndex, tick, channel, value });
      reader.position += 2;
      continue;
    }

    if (command === 0xa) {
      reader.position += 2;
      continue;
    }

    if (command === 0xd) {
      reader.position += 1;
    }
  }

  return { events, summary };
}

interface TimelineEntry {
  tick: number;
  program?: number;
  value?: number;
}

function getProgramAtTick(timeline: TimelineEntry[] | undefined, tick: number): number {
  if (!timeline) return 0;
  let value = 0;
  for (const entry of timeline) {
    if (entry.tick <= tick) value = entry.program ?? 0;
    else break;
  }
  return value;
}

function getControlValueAtTick(
  timeline: TimelineEntry[] | undefined,
  _controller: number,
  tick: number,
  defaultValue: number
): number {
  if (!timeline) return defaultValue;
  let value = defaultValue;
  for (const entry of timeline) {
    if (entry.tick <= tick) value = entry.value ?? defaultValue;
    else break;
  }
  return value;
}

function getPitchBendAtTick(timeline: TimelineEntry[] | undefined, tick: number): number {
  let value = 8192;
  if (!timeline) return value;
  for (const entry of timeline) {
    if (entry.tick <= tick) value = entry.value ?? 8192;
    else break;
  }
  return value;
}

function getRpnWriteValueAtTick(
  channelRpnTimeline: Record<string, TimelineEntry[]> | undefined,
  key: string,
  tick: number,
  defaultValue: number
): number {
  if (!channelRpnTimeline || !channelRpnTimeline[key]) return defaultValue;
  let value = defaultValue;
  for (const entry of channelRpnTimeline[key]) {
    if (entry.tick <= tick) value = entry.value ?? defaultValue;
    else break;
  }
  return value;
}

function getRpnCoarseTuneAtTick(channelRpnTimeline: Record<string, TimelineEntry[]> | undefined, tick: number): number {
  return getRpnWriteValueAtTick(channelRpnTimeline, '0:2', tick, 64) - 64;
}

function getRpnFineTuneAtTick(channelRpnTimeline: Record<string, TimelineEntry[]> | undefined, tick: number): number {
  return (getRpnWriteValueAtTick(channelRpnTimeline, '0:1', tick, 64) - 64) / 64;
}

function buildRpnTimeline(rawEvents: RawEvent[], rpnTimeline: Record<number, Record<string, TimelineEntry[]>>): void {
  const channelState: Record<number, { rpnMsb: number; rpnLsb: number }> = {};

  for (const event of rawEvents) {
    if (event.type !== 'controlChange' || event.channel === undefined) continue;
    if (!channelState[event.channel]) channelState[event.channel] = { rpnMsb: 127, rpnLsb: 127 };
    const state = channelState[event.channel]!;

    if (event.controller === 101) {
      state.rpnMsb = event.value!;
      continue;
    }
    if (event.controller === 100) {
      state.rpnLsb = event.value!;
      continue;
    }
    if (event.controller !== 6) continue;
    if (state.rpnMsb === 127 && state.rpnLsb === 127) continue;

    if (!rpnTimeline[event.channel]) rpnTimeline[event.channel] = {};
    const key = `${state.rpnMsb}:${state.rpnLsb}`;
    if (!rpnTimeline[event.channel]![key]) rpnTimeline[event.channel]![key] = [];
    rpnTimeline[event.channel]![key]!.push({ tick: event.tick, value: event.value });
  }
}

function buildTempoMap(tempoEvents: { tick: number; microsecondsPerQuarter: number }[], division: number): TempoMapEntry[] {
  const sorted = [...tempoEvents].sort((left, right) => left.tick - right.tick);
  const map: TempoMapEntry[] = [];
  let secondsAtTick = 0;
  let previousTick = 0;
  let previousMicrosPerQuarter = 500000;

  for (const entry of sorted) {
    secondsAtTick += ((entry.tick - previousTick) * previousMicrosPerQuarter) / division / 1_000_000;
    map.push({ tick: entry.tick, microsecondsPerQuarter: entry.microsecondsPerQuarter, secondsAtTick });
    previousTick = entry.tick;
    previousMicrosPerQuarter = entry.microsecondsPerQuarter;
  }

  if (!map.length) {
    map.push({ tick: 0, microsecondsPerQuarter: 500000, secondsAtTick: 0 });
  }

  return map;
}

function tickToSeconds(tick: number, tempoMap: TempoMapEntry[], division: number): number {
  let applicable = tempoMap[0]!;
  for (const entry of tempoMap) {
    if (entry.tick <= tick) applicable = entry;
    else break;
  }
  return applicable.secondsAtTick + ((tick - applicable.tick) * applicable.microsecondsPerQuarter) / division / 1_000_000;
}

function pairNoteEvents(
  rawEvents: RawEvent[],
  programTimeline: Record<number, TimelineEntry[]>,
  controllerTimeline: Record<number, Record<number, TimelineEntry[]>>,
  pitchBendTimeline: Record<number, TimelineEntry[]>,
  rpnTimeline: Record<number, Record<string, TimelineEntry[]>>,
  tempoMap: TempoMapEntry[],
  division: number
): NoteEvent[] {
  const activeNotes: Record<string, RawEvent[]> = {};
  const result: NoteEvent[] = [];

  for (const event of rawEvents) {
    if (event.type === 'noteOn') {
      const key = `${event.channel}:${event.note}`;
      (activeNotes[key] ??= []).push(event);
    }

    if (event.type === 'noteOff') {
      const key = `${event.channel}:${event.note}`;
      const queue = activeNotes[key];
      if (!queue || !queue.length) continue;
      const noteOn = queue.shift()!;
      const channel = noteOn.channel!;
      const program = channel === 9 ? 0 : getProgramAtTick(programTimeline[channel], noteOn.tick);
      const channelControllers = controllerTimeline[channel];
      const channelRpn = rpnTimeline[channel];

      result.push({
        trackIndex: noteOn.trackIndex,
        channel,
        note: noteOn.note!,
        velocity: noteOn.velocity!,
        program,
        bankMsb: getControlValueAtTick(channelControllers?.[0], 0, noteOn.tick, 0),
        modulation: getControlValueAtTick(channelControllers?.[1], 1, noteOn.tick, 0),
        bankLsb: getControlValueAtTick(channelControllers?.[32], 32, noteOn.tick, 0),
        dataEntryMsb: getControlValueAtTick(channelControllers?.[6], 6, noteOn.tick, 0),
        channelVolume: getControlValueAtTick(channelControllers?.[7], 7, noteOn.tick, 100),
        expression: getControlValueAtTick(channelControllers?.[11], 11, noteOn.tick, 127),
        pan: getControlValueAtTick(channelControllers?.[10], 10, noteOn.tick, 64),
        sostenuto: getControlValueAtTick(channelControllers?.[66], 66, noteOn.tick, 0),
        softPedal: getControlValueAtTick(channelControllers?.[67], 67, noteOn.tick, 0),
        resonance: getControlValueAtTick(channelControllers?.[71], 71, noteOn.tick, 64),
        releaseTime: getControlValueAtTick(channelControllers?.[72], 72, noteOn.tick, 64),
        attackTime: getControlValueAtTick(channelControllers?.[73], 73, noteOn.tick, 64),
        brightness: getControlValueAtTick(channelControllers?.[74], 74, noteOn.tick, 64),
        reverbSend: getControlValueAtTick(channelControllers?.[91], 91, noteOn.tick, 0),
        tremoloDepth: getControlValueAtTick(channelControllers?.[92], 92, noteOn.tick, 0),
        chorusSend: getControlValueAtTick(channelControllers?.[93], 93, noteOn.tick, 0),
        celesteDepth: getControlValueAtTick(channelControllers?.[94], 94, noteOn.tick, 0),
        nrpnLsb: getControlValueAtTick(channelControllers?.[98], 98, noteOn.tick, 0),
        nrpnMsb: getControlValueAtTick(channelControllers?.[99], 99, noteOn.tick, 0),
        rpnLsb: getControlValueAtTick(channelControllers?.[100], 100, noteOn.tick, 127),
        rpnMsb: getControlValueAtTick(channelControllers?.[101], 101, noteOn.tick, 127),
        pitchBendSensitivity: getRpnWriteValueAtTick(channelRpn, '0:0', noteOn.tick, 2),
        pitchBendValue: getPitchBendAtTick(pitchBendTimeline[channel], noteOn.tick),
        fineTuneSemitones: getRpnFineTuneAtTick(channelRpn, noteOn.tick),
        coarseTuneSemitones: getRpnCoarseTuneAtTick(channelRpn, noteOn.tick),
        start: tickToSeconds(noteOn.tick, tempoMap, division),
        duration: Math.max(0.04, tickToSeconds(event.tick, tempoMap, division) - tickToSeconds(noteOn.tick, tempoMap, division)),
      });
    }
  }

  return result.sort((left, right) => left.start - right.start);
}

function buildInfoEvents(rawEvents: RawEvent[], tempoMap: TempoMapEntry[], division: number): InfoEvent[] {
  const infoEvents: InfoEvent[] = [];

  for (const event of rawEvents) {
    const start = tickToSeconds(event.tick, tempoMap, division);
    if (event.type === 'program') {
      infoEvents.push({ type: 'program', trackIndex: event.trackIndex, start, channel: event.channel, program: event.program });
    } else if (event.type === 'controlChange') {
      infoEvents.push({
        type: 'controlChange',
        trackIndex: event.trackIndex,
        start,
        channel: event.channel,
        controller: event.controller,
        value: event.value,
      });
    } else if (event.type === 'lyric' || event.type === 'text' || event.type === 'copyright' || event.type === 'trackName' || event.type === 'instrumentName') {
      infoEvents.push({ type: event.type, trackIndex: event.trackIndex, start, label: event.text, text: event.text });
    } else if (event.type === 'timeSignature') {
      infoEvents.push({
        type: 'timeSignature',
        trackIndex: event.trackIndex,
        start,
        label: `${event.numerator}/${event.denominator}`,
      });
    } else if (event.type === 'keySignature') {
      infoEvents.push({ type: 'keySignature', trackIndex: event.trackIndex, start, label: `${event.sharpsFlats}/${event.scale}` });
    } else if (event.type === 'sequencerSpecific') {
      infoEvents.push({ type: 'sequencerSpecific', trackIndex: event.trackIndex, start, label: event.dataHex });
    }
  }

  return infoEvents;
}

/** Parses raw Standard MIDI File bytes into a fully resolved `ParsedSong`
 * (paired note events with per-note controller/pitch-bend/tuning state,
 * tempo map, and track summaries). Throws if the header is not `MThd`. */
export function parseMidiFile(input: ArrayBuffer | Uint8Array): ParsedSong {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const reader = createReader(bytes);
  const headerId = readAscii(reader, 4);

  if (headerId !== 'MThd') {
    throw new Error('unsupported midi file');
  }

  const headerLength = readU32(reader);
  const format = readU16(reader);
  const trackCount = readU16(reader);
  const division = readU16(reader);
  if (headerLength > 6) reader.position += headerLength - 6;

  const tracks: TrackParseResult[] = [];
  for (let trackIndex = 0; trackIndex < trackCount; trackIndex += 1) {
    tracks.push(parseTrack(reader, trackIndex));
  }

  let rawEvents: RawEvent[] = [];
  const trackSummaries: TrackSummary[] = [];
  for (const track of tracks) {
    rawEvents = rawEvents.concat(track.events);
    trackSummaries.push(track.summary);
  }

  rawEvents.sort((left, right) => (left.tick !== right.tick ? left.tick - right.tick : 0));

  const tempoEvents: { tick: number; microsecondsPerQuarter: number }[] = [{ tick: 0, microsecondsPerQuarter: 500000 }];
  const programTimeline: Record<number, TimelineEntry[]> = {};
  const controllerTimeline: Record<number, Record<number, TimelineEntry[]>> = {};
  const pitchBendTimeline: Record<number, TimelineEntry[]> = {};
  const textMetadata: TextMetadata = { copyright: [], text: [], instrument: [] };
  const rpnTimeline: Record<number, Record<string, TimelineEntry[]>> = {};

  for (const event of rawEvents) {
    if (event.type === 'tempo') {
      tempoEvents.push({ tick: event.tick, microsecondsPerQuarter: event.microsecondsPerQuarter! });
    }
    if (event.type === 'program') {
      (programTimeline[event.channel!] ??= []).push({ tick: event.tick, program: event.program });
    }
    if (event.type === 'pitchBend') {
      (pitchBendTimeline[event.channel!] ??= []).push({ tick: event.tick, value: event.value });
    }
    if (
      event.type === 'controlChange' &&
      [0, 1, 6, 7, 10, 11, 32, 66, 67, 71, 72, 73, 74, 91, 92, 93, 94, 98, 99, 100, 101, 121].includes(event.controller!)
    ) {
      const channelMap = (controllerTimeline[event.channel!] ??= {});
      (channelMap[event.controller!] ??= []).push({ tick: event.tick, value: event.value });
    }
    if (event.type === 'copyright') textMetadata.copyright.push(event.text!);
    if (event.type === 'text') textMetadata.text.push(event.text!);
    if (event.type === 'instrumentName') textMetadata.instrument.push({ trackIndex: event.trackIndex, text: event.text! });
  }

  buildRpnTimeline(rawEvents, rpnTimeline);
  const tempoMap = buildTempoMap(tempoEvents, division);
  const noteEvents = pairNoteEvents(rawEvents, programTimeline, controllerTimeline, pitchBendTimeline, rpnTimeline, tempoMap, division);
  const infoEvents = buildInfoEvents(rawEvents, tempoMap, division);

  const duration = Math.max(
    0.1,
    Math.max(
      noteEvents.reduce((max, event) => Math.max(max, event.start + event.duration), 0),
      infoEvents.reduce((max, event) => Math.max(max, event.start), 0)
    )
  );

  return {
    format,
    trackCount,
    division,
    duration,
    events: noteEvents,
    infoEvents,
    trackSummaries,
    textMetadata,
    tempoMap,
  };
}
