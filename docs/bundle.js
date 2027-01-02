"use strict";
(() => {
  var __defProp = Object.defineProperty;
  var __typeError = (msg) => {
    throw TypeError(msg);
  };
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);
  var __accessCheck = (obj, member, msg) => member.has(obj) || __typeError("Cannot " + msg);
  var __privateGet = (obj, member, getter) => (__accessCheck(obj, member, "read from private field"), getter ? getter.call(obj) : member.get(obj));
  var __privateAdd = (obj, member, value) => member.has(obj) ? __typeError("Cannot add the same private member more than once") : member instanceof WeakSet ? member.add(obj) : member.set(obj, value);
  var __privateSet = (obj, member, value, setter) => (__accessCheck(obj, member, "write to private field"), setter ? setter.call(obj, value) : member.set(obj, value), value);
  var __privateMethod = (obj, member, method) => (__accessCheck(obj, member, "access private method"), method);
  var __privateWrapper = (obj, member, setter, getter) => ({
    set _(value) {
      __privateSet(obj, member, value, setter);
    },
    get _() {
      return __privateGet(obj, member, getter);
    }
  });

  // src/midi-parser.ts
  function createReader(bytes) {
    return { bytes, position: 0 };
  }
  function readAscii(reader, length) {
    const text = readAsciiFromBytes(reader.bytes, reader.position, length);
    reader.position += length;
    return text;
  }
  function readAsciiFromBytes(bytes, start, length) {
    let text = "";
    for (let index = 0; index < length; index += 1) {
      text += String.fromCharCode(bytes[start + index] ?? 0);
    }
    return text;
  }
  function readU32(reader) {
    const value = reader.bytes[reader.position] << 24 | reader.bytes[reader.position + 1] << 16 | reader.bytes[reader.position + 2] << 8 | reader.bytes[reader.position + 3];
    reader.position += 4;
    return value >>> 0;
  }
  function readU16(reader) {
    const value = reader.bytes[reader.position] << 8 | reader.bytes[reader.position + 1];
    reader.position += 2;
    return value;
  }
  function readVarLen(reader) {
    let value = 0;
    let byte;
    do {
      byte = reader.bytes[reader.position];
      reader.position += 1;
      value = value << 7 | byte & 127;
    } while (byte & 128);
    return value;
  }
  function toSignedByte(value) {
    return value > 127 ? value - 256 : value;
  }
  function bytesToHex(bytes, start, length) {
    let hex = "";
    for (let index = 0; index < length; index += 1) {
      hex += bytes[start + index].toString(16).padStart(2, "0");
    }
    return hex;
  }
  function parseTrack(reader, trackIndex) {
    const trackId = readAscii(reader, 4);
    const trackLength = readU32(reader);
    const end = reader.position + trackLength;
    let tick = 0;
    let runningStatus = 0;
    const events = [];
    const summary = {
      index: trackIndex,
      name: "",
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
      descriptions: []
    };
    if (trackId !== "MTrk") {
      throw new Error("unsupported track chunk");
    }
    while (reader.position < end) {
      const delta = readVarLen(reader);
      let status = reader.bytes[reader.position];
      tick += delta;
      if (status < 128) {
        status = runningStatus;
      } else {
        reader.position += 1;
        runningStatus = status;
      }
      if (status === 255) {
        const metaType = reader.bytes[reader.position];
        reader.position += 1;
        const metaLength = readVarLen(reader);
        if (metaType === 81 && metaLength === 3) {
          events.push({
            type: "tempo",
            trackIndex,
            tick,
            microsecondsPerQuarter: reader.bytes[reader.position] << 16 | reader.bytes[reader.position + 1] << 8 | reader.bytes[reader.position + 2]
          });
          summary.tempoCount += 1;
        }
        if (metaType === 3) {
          const text = readAsciiFromBytes(reader.bytes, reader.position, metaLength);
          events.push({ type: "trackName", trackIndex, tick, text });
          if (tick === 0) summary.name = text;
        }
        if (metaType === 1) {
          const textValue = readAsciiFromBytes(reader.bytes, reader.position, metaLength);
          const lyricDurationMatch = /^LYRICDUR:(\d+)$/i.exec(textValue);
          if (lyricDurationMatch) {
            events.push({
              type: "lyricDuration",
              trackIndex,
              tick,
              durationTicks: Number(lyricDurationMatch[1])
            });
          } else {
            events.push({ type: "text", trackIndex, tick, text: textValue });
          }
        }
        if (metaType === 2) {
          events.push({
            type: "copyright",
            trackIndex,
            tick,
            text: readAsciiFromBytes(reader.bytes, reader.position, metaLength)
          });
        }
        if (metaType === 5) {
          events.push({
            type: "lyric",
            trackIndex,
            tick,
            text: readAsciiFromBytes(reader.bytes, reader.position, metaLength)
          });
          summary.lyricCount += 1;
        }
        if (metaType === 4) {
          events.push({
            type: "instrumentName",
            trackIndex,
            tick,
            text: readAsciiFromBytes(reader.bytes, reader.position, metaLength)
          });
        }
        if (metaType === 88 && metaLength >= 4) {
          events.push({
            type: "timeSignature",
            trackIndex,
            tick,
            numerator: reader.bytes[reader.position],
            denominator: Math.pow(2, reader.bytes[reader.position + 1])
          });
        }
        if (metaType === 89 && metaLength >= 2) {
          events.push({
            type: "keySignature",
            trackIndex,
            tick,
            sharpsFlats: toSignedByte(reader.bytes[reader.position]),
            scale: reader.bytes[reader.position + 1]
          });
        }
        if (metaType === 127) {
          events.push({
            type: "sequencerSpecific",
            trackIndex,
            tick,
            dataHex: bytesToHex(reader.bytes, reader.position, metaLength)
          });
        }
        summary.metaCount += 1;
        reader.position += metaLength;
        runningStatus = 0;
        continue;
      }
      if (status === 240 || status === 247) {
        reader.position += readVarLen(reader);
        summary.sysexCount += 1;
        runningStatus = 0;
        continue;
      }
      const command = status >> 4;
      const channel = status & 15;
      if (command === 8 || command === 9) {
        const note = reader.bytes[reader.position];
        const velocity = reader.bytes[reader.position + 1];
        reader.position += 2;
        const isNoteOn = command === 9 && velocity !== 0;
        events.push({ type: isNoteOn ? "noteOn" : "noteOff", trackIndex, tick, channel, note, velocity });
        if (isNoteOn) {
          summary.noteCount += 1;
          summary.hasPlayableNotes = true;
        }
        continue;
      }
      if (command === 12) {
        const program = reader.bytes[reader.position];
        events.push({ type: "program", trackIndex, tick, channel, program });
        summary.programCount += 1;
        if (!summary.programValues.includes(program)) summary.programValues.push(program);
        reader.position += 1;
        continue;
      }
      if (command === 11) {
        const controller = reader.bytes[reader.position];
        const value = reader.bytes[reader.position + 1];
        events.push({ type: "controlChange", trackIndex, tick, channel, controller, value });
        summary.controlChangeCount += 1;
        if (!summary.controlNumbers.includes(controller)) summary.controlNumbers.push(controller);
        reader.position += 2;
        continue;
      }
      if (command === 14) {
        const value = reader.bytes[reader.position] | reader.bytes[reader.position + 1] << 7;
        events.push({ type: "pitchBend", trackIndex, tick, channel, value });
        reader.position += 2;
        continue;
      }
      if (command === 10) {
        reader.position += 2;
        continue;
      }
      if (command === 13) {
        reader.position += 1;
      }
    }
    return { events, summary };
  }
  function getProgramAtTick(timeline, tick) {
    if (!timeline) return 0;
    let value = 0;
    for (const entry of timeline) {
      if (entry.tick <= tick) value = entry.program ?? 0;
      else break;
    }
    return value;
  }
  function getControlValueAtTick(timeline, _controller, tick, defaultValue) {
    if (!timeline) return defaultValue;
    let value = defaultValue;
    for (const entry of timeline) {
      if (entry.tick <= tick) value = entry.value ?? defaultValue;
      else break;
    }
    return value;
  }
  function getPitchBendAtTick(timeline, tick) {
    let value = 8192;
    if (!timeline) return value;
    for (const entry of timeline) {
      if (entry.tick <= tick) value = entry.value ?? 8192;
      else break;
    }
    return value;
  }
  function getRpnWriteValueAtTick(channelRpnTimeline, key, tick, defaultValue) {
    if (!channelRpnTimeline || !channelRpnTimeline[key]) return defaultValue;
    let value = defaultValue;
    for (const entry of channelRpnTimeline[key]) {
      if (entry.tick <= tick) value = entry.value ?? defaultValue;
      else break;
    }
    return value;
  }
  function getRpnCoarseTuneAtTick(channelRpnTimeline, tick) {
    return getRpnWriteValueAtTick(channelRpnTimeline, "0:2", tick, 64) - 64;
  }
  function getRpnFineTuneAtTick(channelRpnTimeline, tick) {
    return (getRpnWriteValueAtTick(channelRpnTimeline, "0:1", tick, 64) - 64) / 64;
  }
  function buildRpnTimeline(rawEvents, rpnTimeline) {
    const channelState = {};
    for (const event of rawEvents) {
      if (event.type !== "controlChange" || event.channel === void 0) continue;
      if (!channelState[event.channel]) channelState[event.channel] = { rpnMsb: 127, rpnLsb: 127 };
      const state = channelState[event.channel];
      if (event.controller === 101) {
        state.rpnMsb = event.value;
        continue;
      }
      if (event.controller === 100) {
        state.rpnLsb = event.value;
        continue;
      }
      if (event.controller !== 6) continue;
      if (state.rpnMsb === 127 && state.rpnLsb === 127) continue;
      if (!rpnTimeline[event.channel]) rpnTimeline[event.channel] = {};
      const key = `${state.rpnMsb}:${state.rpnLsb}`;
      if (!rpnTimeline[event.channel][key]) rpnTimeline[event.channel][key] = [];
      rpnTimeline[event.channel][key].push({ tick: event.tick, value: event.value });
    }
  }
  function buildTempoMap(tempoEvents, division) {
    const sorted = [...tempoEvents].sort((left, right) => left.tick - right.tick);
    const map = [];
    let secondsAtTick = 0;
    let previousTick = 0;
    let previousMicrosPerQuarter = 5e5;
    for (const entry of sorted) {
      secondsAtTick += (entry.tick - previousTick) * previousMicrosPerQuarter / division / 1e6;
      map.push({ tick: entry.tick, microsecondsPerQuarter: entry.microsecondsPerQuarter, secondsAtTick });
      previousTick = entry.tick;
      previousMicrosPerQuarter = entry.microsecondsPerQuarter;
    }
    if (!map.length) {
      map.push({ tick: 0, microsecondsPerQuarter: 5e5, secondsAtTick: 0 });
    }
    return map;
  }
  function tickToSeconds(tick, tempoMap, division) {
    let applicable = tempoMap[0];
    for (const entry of tempoMap) {
      if (entry.tick <= tick) applicable = entry;
      else break;
    }
    return applicable.secondsAtTick + (tick - applicable.tick) * applicable.microsecondsPerQuarter / division / 1e6;
  }
  function pairNoteEvents(rawEvents, programTimeline, controllerTimeline, pitchBendTimeline, rpnTimeline, tempoMap, division) {
    const activeNotes = {};
    const result = [];
    for (const event of rawEvents) {
      if (event.type === "noteOn") {
        const key = `${event.channel}:${event.note}`;
        (activeNotes[key] ?? (activeNotes[key] = [])).push(event);
      }
      if (event.type === "noteOff") {
        const key = `${event.channel}:${event.note}`;
        const queue = activeNotes[key];
        if (!queue || !queue.length) continue;
        const noteOn = queue.shift();
        const channel = noteOn.channel;
        const program = channel === 9 ? 0 : getProgramAtTick(programTimeline[channel], noteOn.tick);
        const channelControllers = controllerTimeline[channel];
        const channelRpn = rpnTimeline[channel];
        result.push({
          trackIndex: noteOn.trackIndex,
          channel,
          note: noteOn.note,
          velocity: noteOn.velocity,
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
          pitchBendSensitivity: getRpnWriteValueAtTick(channelRpn, "0:0", noteOn.tick, 2),
          pitchBendValue: getPitchBendAtTick(pitchBendTimeline[channel], noteOn.tick),
          fineTuneSemitones: getRpnFineTuneAtTick(channelRpn, noteOn.tick),
          coarseTuneSemitones: getRpnCoarseTuneAtTick(channelRpn, noteOn.tick),
          start: tickToSeconds(noteOn.tick, tempoMap, division),
          duration: Math.max(0.04, tickToSeconds(event.tick, tempoMap, division) - tickToSeconds(noteOn.tick, tempoMap, division))
        });
      }
    }
    return result.sort((left, right) => left.start - right.start);
  }
  function buildInfoEvents(rawEvents, tempoMap, division) {
    const infoEvents = [];
    for (const event of rawEvents) {
      const start = tickToSeconds(event.tick, tempoMap, division);
      if (event.type === "program") {
        infoEvents.push({ type: "program", trackIndex: event.trackIndex, start, channel: event.channel, program: event.program });
      } else if (event.type === "controlChange") {
        infoEvents.push({
          type: "controlChange",
          trackIndex: event.trackIndex,
          start,
          channel: event.channel,
          controller: event.controller,
          value: event.value
        });
      } else if (event.type === "lyric" || event.type === "text" || event.type === "copyright" || event.type === "trackName" || event.type === "instrumentName") {
        infoEvents.push({ type: event.type, trackIndex: event.trackIndex, start, label: event.text, text: event.text });
      } else if (event.type === "timeSignature") {
        infoEvents.push({
          type: "timeSignature",
          trackIndex: event.trackIndex,
          start,
          label: `${event.numerator}/${event.denominator}`
        });
      } else if (event.type === "keySignature") {
        infoEvents.push({ type: "keySignature", trackIndex: event.trackIndex, start, label: `${event.sharpsFlats}/${event.scale}` });
      } else if (event.type === "sequencerSpecific") {
        infoEvents.push({ type: "sequencerSpecific", trackIndex: event.trackIndex, start, label: event.dataHex });
      }
    }
    return infoEvents;
  }
  function parseMidiFile(input) {
    var _a4, _b, _c, _d;
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    const reader = createReader(bytes);
    const headerId = readAscii(reader, 4);
    if (headerId !== "MThd") {
      throw new Error("unsupported midi file");
    }
    const headerLength = readU32(reader);
    const format = readU16(reader);
    const trackCount = readU16(reader);
    const division = readU16(reader);
    if (headerLength > 6) reader.position += headerLength - 6;
    const tracks = [];
    for (let trackIndex = 0; trackIndex < trackCount; trackIndex += 1) {
      tracks.push(parseTrack(reader, trackIndex));
    }
    let rawEvents = [];
    const trackSummaries = [];
    for (const track of tracks) {
      rawEvents = rawEvents.concat(track.events);
      trackSummaries.push(track.summary);
    }
    rawEvents.sort((left, right) => left.tick !== right.tick ? left.tick - right.tick : 0);
    const tempoEvents = [{ tick: 0, microsecondsPerQuarter: 5e5 }];
    const programTimeline = {};
    const controllerTimeline = {};
    const pitchBendTimeline = {};
    const textMetadata = { copyright: [], text: [], instrument: [] };
    const rpnTimeline = {};
    for (const event of rawEvents) {
      if (event.type === "tempo") {
        tempoEvents.push({ tick: event.tick, microsecondsPerQuarter: event.microsecondsPerQuarter });
      }
      if (event.type === "program") {
        (programTimeline[_a4 = event.channel] ?? (programTimeline[_a4] = [])).push({ tick: event.tick, program: event.program });
      }
      if (event.type === "pitchBend") {
        (pitchBendTimeline[_b = event.channel] ?? (pitchBendTimeline[_b] = [])).push({ tick: event.tick, value: event.value });
      }
      if (event.type === "controlChange" && [0, 1, 6, 7, 10, 11, 32, 66, 67, 71, 72, 73, 74, 91, 92, 93, 94, 98, 99, 100, 101, 121].includes(event.controller)) {
        const channelMap = controllerTimeline[_c = event.channel] ?? (controllerTimeline[_c] = {});
        (channelMap[_d = event.controller] ?? (channelMap[_d] = [])).push({ tick: event.tick, value: event.value });
      }
      if (event.type === "copyright") textMetadata.copyright.push(event.text);
      if (event.type === "text") textMetadata.text.push(event.text);
      if (event.type === "instrumentName") textMetadata.instrument.push({ trackIndex: event.trackIndex, text: event.text });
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
      tempoMap
    };
  }

  // src/program-profiles.ts
  var GENERAL_MIDI_PROGRAM_NAMES = [
    "Acoustic Grand Piano",
    "Bright Acoustic Piano",
    "Electric Grand Piano",
    "Honky-tonk Piano",
    "Electric Piano 1",
    "Electric Piano 2",
    "Harpsichord",
    "Clavi",
    "Celesta",
    "Glockenspiel",
    "Music Box",
    "Vibraphone",
    "Marimba",
    "Xylophone",
    "Tubular Bells",
    "Dulcimer",
    "Drawbar Organ",
    "Percussive Organ",
    "Rock Organ",
    "Church Organ",
    "Reed Organ",
    "Accordion",
    "Harmonica",
    "Tango Accordion",
    "Acoustic Guitar (nylon)",
    "Acoustic Guitar (steel)",
    "Electric Guitar (jazz)",
    "Electric Guitar (clean)",
    "Electric Guitar (muted)",
    "Overdriven Guitar",
    "Distortion Guitar",
    "Guitar Harmonics",
    "Acoustic Bass",
    "Electric Bass (finger)",
    "Electric Bass (pick)",
    "Fretless Bass",
    "Slap Bass 1",
    "Slap Bass 2",
    "Synth Bass 1",
    "Synth Bass 2",
    "Violin",
    "Viola",
    "Cello",
    "Contrabass",
    "Tremolo Strings",
    "Pizzicato Strings",
    "Orchestral Harp",
    "Timpani",
    "String Ensemble 1",
    "String Ensemble 2",
    "Synth Strings 1",
    "Synth Strings 2",
    "Choir Aahs",
    "Voice Oohs",
    "Synth Voice",
    "Orchestra Hit",
    "Trumpet",
    "Trombone",
    "Tuba",
    "Muted Trumpet",
    "French Horn",
    "Brass Section",
    "Synth Brass 1",
    "Synth Brass 2",
    "Soprano Sax",
    "Alto Sax",
    "Tenor Sax",
    "Baritone Sax",
    "Oboe",
    "English Horn",
    "Bassoon",
    "Clarinet",
    "Piccolo",
    "Flute",
    "Recorder",
    "Pan Flute",
    "Blown Bottle",
    "Shakuhachi",
    "Whistle",
    "Ocarina",
    "Lead 1 (square)",
    "Lead 2 (sawtooth)",
    "Lead 3 (calliope)",
    "Lead 4 (chiff)",
    "Lead 5 (charang)",
    "Lead 6 (voice)",
    "Lead 7 (fifths)",
    "Lead 8 (bass + lead)",
    "Pad 1 (new age)",
    "Pad 2 (warm)",
    "Pad 3 (polysynth)",
    "Pad 4 (choir)",
    "Pad 5 (bowed)",
    "Pad 6 (metallic)",
    "Pad 7 (halo)",
    "Pad 8 (sweep)",
    "FX 1 (rain)",
    "FX 2 (soundtrack)",
    "FX 3 (crystal)",
    "FX 4 (atmosphere)",
    "FX 5 (brightness)",
    "FX 6 (goblins)",
    "FX 7 (echoes)",
    "FX 8 (sci-fi)",
    "Sitar",
    "Banjo",
    "Shamisen",
    "Koto",
    "Kalimba",
    "Bag pipe",
    "Fiddle",
    "Shanai",
    "Tinkle Bell",
    "Agogo",
    "Steel Drums",
    "Woodblock",
    "Taiko Drum",
    "Melodic Tom",
    "Synth Drum",
    "Reverse Cymbal",
    "Guitar Fret Noise",
    "Breath Noise",
    "Seashore",
    "Bird Tweet",
    "Telephone Ring",
    "Helicopter",
    "Applause",
    "Gunshot"
  ];
  var DRUM_NAMES = {
    35: "Acoustic BD",
    36: "Bass Drum 1",
    38: "Acoustic Snare",
    40: "Electric Snare",
    41: "Low Floor Tom",
    42: "Closed HH",
    43: "High Floor Tom",
    44: "Pedal HH",
    45: "Low Tom",
    46: "Open HH",
    47: "Low-Mid Tom",
    48: "Hi-Mid Tom",
    49: "Crash",
    50: "High Tom",
    51: "Ride",
    52: "Chinese Cym",
    53: "Ride Bell",
    54: "Tambourine",
    55: "Splash Cym",
    56: "Cowbell",
    57: "Crash 2",
    58: "Vibraslap",
    59: "Ride 2",
    60: "Hi Bongo",
    61: "Low Bongo",
    62: "Mute Hi Conga",
    63: "Open Hi Conga",
    64: "Low Conga",
    65: "High Timbale",
    66: "Low Timbale",
    67: "High Agogo",
    68: "Low Agogo",
    69: "Cabasa"
  };
  function getDrumName(note) {
    return DRUM_NAMES[note] ?? "Percussion";
  }
  function isDrumBankSelected(bankMsb, bankLsb) {
    return [120, 126, 127].includes(bankMsb) || [120, 126, 127].includes(bankLsb);
  }
  function isPercussionEvent(event, profile) {
    if (event.channel === 9) return true;
    if (profile === "gs" || profile === "xg" || profile === "game") {
      return isDrumBankSelected(event.bankMsb, event.bankLsb);
    }
    return false;
  }

  // src/pitch.ts
  var A4_MIDI_NOTE = 69;
  var A4_FREQUENCY_HZ = 440;
  function midiNoteToFrequencyHz(note) {
    return A4_FREQUENCY_HZ * Math.pow(2, (note - A4_MIDI_NOTE) / 12);
  }
  function pitchBendValueToSemitones(pitchBendValue, pitchBendSensitivitySemitones) {
    return (pitchBendValue - 8192) / 8192 * pitchBendSensitivitySemitones;
  }

  // src/sample-bank.ts
  var WAVEFORM_DEFS = {
    sine: { baseGain: 0.24 },
    square: { baseGain: 0.18 },
    triangle: { baseGain: 0.22 },
    sawtooth: { baseGain: 0.15 }
  };
  var DRUM_WAVEFORM_DEFS = {
    42: { waveform: "square", frequencyHz: 820, baseGain: 0.2 },
    // closed hi-hat
    46: { waveform: "sawtooth", frequencyHz: 640, baseGain: 0.22 },
    // open hi-hat
    49: { waveform: "sawtooth", frequencyHz: 420, baseGain: 0.3 },
    // crash cymbal
    51: { waveform: "sawtooth", frequencyHz: 500, baseGain: 0.26 },
    // ride cymbal
    54: { waveform: "triangle", frequencyHz: 900, baseGain: 0.2 },
    // tambourine
    69: { waveform: "triangle", frequencyHz: 700, baseGain: 0.24 }
    // cabasa
  };
  var DRUM_FALLBACK_MAP = {
    35: 49,
    36: 49,
    38: 54,
    40: 54,
    41: 51,
    42: 42,
    43: 51,
    44: 42,
    45: 51,
    46: 46,
    47: 51,
    48: 51,
    49: 49,
    50: 51,
    51: 51,
    52: 49,
    53: 51,
    54: 54,
    55: 49,
    56: 54,
    57: 49,
    58: 69,
    59: 51,
    60: 69,
    61: 69,
    62: 69,
    63: 69,
    64: 69,
    65: 54,
    66: 54,
    67: 54,
    68: 54,
    69: 69
  };
  function resolveDrumWaveform(note) {
    const direct = DRUM_WAVEFORM_DEFS[note];
    if (direct) return direct;
    const mapped = DRUM_FALLBACK_MAP[note];
    if (mapped !== void 0 && DRUM_WAVEFORM_DEFS[mapped]) return DRUM_WAVEFORM_DEFS[mapped];
    const available = Object.keys(DRUM_WAVEFORM_DEFS).map(Number).sort((left, right) => Math.abs(left - note) - Math.abs(right - note));
    return DRUM_WAVEFORM_DEFS[available[0]];
  }
  function normalizeTrackSoundChoice(choice) {
    if (choice && typeof choice === "object") {
      return {
        mode: "drumkit",
        program: 0,
        waveform: "sine",
        drumNote: choice.drumNote,
        drumMap: { ...choice.drumMap }
      };
    }
    if (choice === "drumkit") {
      return { mode: "drumkit", program: 0, waveform: "sine", drumNote: null, drumMap: {} };
    }
    if (typeof choice === "string" && choice.startsWith("program:")) {
      return { mode: "program", program: Number(choice.split(":")[1]) || 50, waveform: "sine", drumNote: null, drumMap: {} };
    }
    if (typeof choice === "string" && choice.startsWith("wave:")) {
      const waveform = choice.split(":")[1] || "sine";
      return { mode: "wave", program: 50, waveform, drumNote: null, drumMap: {} };
    }
    return { mode: "program", program: 50, waveform: "sine", drumNote: null, drumMap: {} };
  }
  function resolvePlaybackAssignment(event, trackSoundMap, profile = "gm") {
    const override = trackSoundMap[event.trackIndex];
    const isPercussion = isPercussionEvent(event, profile);
    const pitchBendSemitones = pitchBendValueToSemitones(event.pitchBendValue, event.pitchBendSensitivity);
    const tuning = { coarseTuneSemitones: event.coarseTuneSemitones, fineTuneSemitones: event.fineTuneSemitones, pitchBendSemitones };
    if (override !== void 0) {
      const normalized = normalizeTrackSoundChoice(override);
      if (normalized.mode === "drumkit") {
        const sourceNote = event.note;
        const mappedNote = normalized.drumMap[sourceNote] ?? normalized.drumNote ?? sourceNote;
        const drum = resolveDrumWaveform(mappedNote);
        return { mode: "wave", waveform: drum.waveform, frequencyHz: drum.frequencyHz, baseGain: drum.baseGain };
      }
      const waveform = normalized.mode === "wave" ? normalized.waveform : "sine";
      return {
        mode: "wave",
        waveform,
        frequencyHz: midiNoteToFrequencyHz(event.note) * semitoneAdjustmentMultiplier(tuning),
        baseGain: WAVEFORM_DEFS[waveform].baseGain
      };
    }
    if (isPercussion) {
      const drum = resolveDrumWaveform(event.note);
      return { mode: "wave", waveform: drum.waveform, frequencyHz: drum.frequencyHz, baseGain: drum.baseGain };
    }
    return {
      mode: "wave",
      waveform: "sine",
      frequencyHz: midiNoteToFrequencyHz(event.note) * semitoneAdjustmentMultiplier(tuning),
      baseGain: WAVEFORM_DEFS.sine.baseGain
    };
  }
  function semitoneAdjustmentMultiplier(tuning) {
    const total = (tuning.coarseTuneSemitones ?? 0) + (tuning.fineTuneSemitones ?? 0) + (tuning.pitchBendSemitones ?? 0);
    return Math.pow(2, total / 12);
  }

  // src/tuning-profile.ts
  var REFERENCE_PITCH_PRESETS = {
    baroque415: {
      label: "Baroque pitch (~415 Hz)",
      hz: 415,
      note: 'French Baroque "Kammerton", ~a semitone below A440; the common default for period-instrument Baroque performance today.'
    },
    classicalEra430: {
      label: "Classical-era pitch (~430 Hz)",
      hz: 430,
      note: "Representative of documented Classical-era tuning forks (422-435 Hz, ISO Focus+ 2012); 430 Hz is a round midpoint, not one measurement."
    },
    diapasonNormal435: {
      label: "Diapason normal, 1859 French standard (435 Hz)",
      hz: 435,
      note: "France's 1859 legal pitch standard, the first nationwide pitch standardization, later adopted internationally at Vienna 1885."
    },
    oldPhilharmonic452: {
      label: "Old Philharmonic pitch (~452 Hz)",
      hz: 452,
      note: "19th-century sharp British orchestral/concert-hall standard, used in some London halls until replaced in 1896."
    },
    newPhilharmonic439: {
      label: "New Philharmonic pitch (439 Hz)",
      hz: 439,
      note: "Britain's 1896 replacement for the old Philharmonic pitch, itself replaced by A440 in 1939."
    },
    a440: {
      label: "A440 (modern standard, default)",
      hz: 440,
      note: "1939 London conference recommendation; ISO standard since 1955, reaffirmed as ISO 16 in 1975."
    }
  };
  var MODERN_A4_HZ = 440;
  function resolveReferencePitchHz(reference) {
    if (reference === void 0) return MODERN_A4_HZ;
    if (typeof reference === "object") return reference.hz;
    return REFERENCE_PITCH_PRESETS[reference].hz;
  }
  function referencePitchRatio(reference) {
    return resolveReferencePitchHz(reference) / MODERN_A4_HZ;
  }
  function evaluateRegisterDriftCents(curve, note) {
    if (!curve || curve.length === 0) return 0;
    const sorted = [...curve].sort((a, b) => a.note - b.note);
    if (note <= sorted[0].note) return sorted[0].cents;
    if (note >= sorted[sorted.length - 1].note) return sorted[sorted.length - 1].cents;
    for (let i2 = 0; i2 < sorted.length - 1; i2 += 1) {
      const left = sorted[i2];
      const right = sorted[i2 + 1];
      if (note >= left.note && note <= right.note) {
        const span = right.note - left.note;
        const t = span === 0 ? 0 : (note - left.note) / span;
        return left.cents + t * (right.cents - left.cents);
      }
    }
    return 0;
  }
  var SLIGHTLY_FLAT_BASS_CURVE = [
    { note: 21, cents: -12 },
    { note: 47, cents: -4 },
    { note: 48, cents: 0 },
    { note: 108, cents: 0 }
  ];
  var SLIGHTLY_SHARP_TREBLE_CURVE = [
    { note: 21, cents: 0 },
    { note: 71, cents: 0 },
    { note: 72, cents: 4 },
    { note: 108, cents: 10 }
  ];
  var UNEVEN_REGISTER_DRIFT_CURVE = [
    { note: 21, cents: -15 },
    { note: 47, cents: -5 },
    { note: 60, cents: 0 },
    { note: 72, cents: 6 },
    { note: 108, cents: 16 }
  ];
  var PRISTINE_TUNING_PROFILE = { label: "Pristine (A440, no faults)" };
  var HONKY_TONK_TUNING_PROFILE = {
    label: "Honky-tonk (wide unison detuning)",
    unisonFault: { lostGripExtraCents: 9 }
  };
  var BADLY_OUT_OF_TUNE_SALOON_PROFILE = {
    label: "Badly out-of-tune saloon piano",
    registerDriftCurve: UNEVEN_REGISTER_DRIFT_CURVE,
    wireTension: { biasCents: -8, wobbleDepthCents: 6, wobbleRateHz: 4.5 },
    stretchMultiplier: 1.8,
    unisonFault: { missingStringCount: 1, lostGripExtraCents: 14 },
    hammerFelt: { missingFelt: true }
  };
  var MOSTLY_FINE_ONE_WEAK_STRING_PROFILE = {
    label: "Mostly fine, one weak string",
    unisonFault: { lostGripExtraCents: 6 }
  };
  function centsToRatio(cents) {
    return Math.pow(2, cents / 1200);
  }
  function totalBiasCentsForNote(profile, note) {
    if (!profile) return 0;
    const driftCents = evaluateRegisterDriftCents(profile.registerDriftCurve, note);
    const wireBias = profile.wireTension?.biasCents ?? 0;
    return driftCents + wireBias;
  }
  function wobbleAppliesFor(fault) {
    return !!fault && fault.biasCents < 0 && (fault.wobbleDepthCents ?? 0) > 0;
  }
  function resolveUnisonStringPlan(registerProfile, unisonCount, fault) {
    const baseDetunes = Array.from(
      { length: unisonCount },
      (_, string) => unisonCount > 1 ? (string - (unisonCount - 1) / 2) * registerProfile.unisonDetuneCents : 0
    );
    const missing = Math.max(0, Math.min(unisonCount - 1, fault?.missingStringCount ?? 0));
    const lostGripExtraCents = fault?.lostGripExtraCents ?? 0;
    const order = baseDetunes.map((detune, originalIndex) => ({ originalIndex, detune })).sort((a, b) => Math.abs(b.detune) - Math.abs(a.detune));
    const droppedIndices = new Set(order.slice(0, missing).map((entry) => entry.originalIndex));
    const remaining = order.filter((entry) => !droppedIndices.has(entry.originalIndex));
    if (lostGripExtraCents !== 0 && remaining.length > 0) {
      const target = remaining.reduce((furthest, entry) => Math.abs(entry.detune) > Math.abs(furthest.detune) ? entry : furthest);
      const sign = target.detune === 0 ? 1 : Math.sign(target.detune);
      target.detune += sign * lostGripExtraCents;
    }
    return remaining.sort((a, b) => a.originalIndex - b.originalIndex).map((entry) => ({ originalIndex: entry.originalIndex, detuneCents: entry.detune }));
  }

  // src/piano-acoustic-voice.ts
  var SUSTAIN_PEDAL_CONTROLLER = 64;
  var PEDAL_DOWN_THRESHOLD = 64;
  var MIN_ATTACK_SECONDS = 5e-3;
  var PIANO_VOICE_LEVEL = 0.16;
  var MAX_PEDAL_HANG_SECONDS = 20;
  function extractSustainPedalEvents(song, channel) {
    return song.infoEvents.filter(
      (event) => event.type === "controlChange" && event.controller === SUSTAIN_PEDAL_CONTROLLER && event.channel !== void 0 && event.value !== void 0 && (channel === void 0 || event.channel === channel)
    ).map((event) => ({ channel: event.channel, start: event.start, down: event.value >= PEDAL_DOWN_THRESHOLD })).sort((left, right) => left.start - right.start);
  }
  function resolveSustainReleaseTime(pedalEvents, channel, noteOffTime) {
    const channelEvents = pedalEvents.filter((event) => event.channel === channel);
    let pedalDownAtNoteOff = false;
    for (const event of channelEvents) {
      if (event.start <= noteOffTime) pedalDownAtNoteOff = event.down;
      else break;
    }
    if (!pedalDownAtNoteOff) return noteOffTime;
    const nextRelease = channelEvents.find((event) => event.start > noteOffTime && !event.down);
    return nextRelease ? nextRelease.start : noteOffTime + MAX_PEDAL_HANG_SECONDS;
  }
  var BASS_PROFILE = {
    naturalDecaySeconds: 6.5,
    unisonStrings: 1,
    unisonDetuneCents: 1.5,
    inharmonicityCoefficient: 15e-5,
    partials: [
      { ratio: 1, gain: 1 },
      { ratio: 2, gain: 0.85 },
      { ratio: 3, gain: 0.55 },
      { ratio: 4, gain: 0.3 }
    ]
  };
  var MID_PROFILE = {
    naturalDecaySeconds: 3.2,
    unisonStrings: 3,
    unisonDetuneCents: 3,
    inharmonicityCoefficient: 6e-4,
    partials: [
      { ratio: 1, gain: 1 },
      { ratio: 2, gain: 0.6 },
      { ratio: 3, gain: 0.3 }
    ]
  };
  var TREBLE_PROFILE = {
    naturalDecaySeconds: 1.1,
    unisonStrings: 3,
    unisonDetuneCents: 5,
    inharmonicityCoefficient: 22e-4,
    partials: [
      { ratio: 1, gain: 1 },
      { ratio: 2, gain: 0.35 }
    ]
  };
  var BASS_TOP_NOTE = 47;
  var MID_TOP_NOTE = 71;
  function getPianoRegisterProfile(note) {
    if (note <= BASS_TOP_NOTE) return BASS_PROFILE;
    if (note <= MID_TOP_NOTE) return MID_PROFILE;
    return TREBLE_PROFILE;
  }
  function velocityToBrightness(velocity) {
    return Math.max(0, Math.min(1, (velocity - 20) / 100));
  }
  function stretchedPartialFrequencyHz(fundamentalHz, partialRatio, inharmonicityCoefficient) {
    return partialRatio * fundamentalHz * Math.sqrt(1 + inharmonicityCoefficient * partialRatio * partialRatio);
  }
  var HAMMER_TRANSIENT_DURATION_SECONDS = 0.02;
  var HAMMER_CUTOFF_BASE_HZ = 1800;
  var HAMMER_CUTOFF_VELOCITY_RANGE_HZ = 4500;
  var MISSING_FELT_CUTOFF_BONUS_HZ = 2200;
  var MISSING_FELT_GAIN_MULTIPLIER = 1.6;
  var THUD_DURATION_SECONDS = 0.035;
  var THUD_CUTOFF_HZ = 220;
  function scheduleHammerTransient(audioContext2, destination, startTime, velocity, brightness, missingFelt = false) {
    if (typeof audioContext2.createBufferSource !== "function" || typeof audioContext2.createBuffer !== "function") {
      return null;
    }
    const sampleRate = audioContext2.sampleRate || 44100;
    const length = Math.max(1, Math.round(HAMMER_TRANSIENT_DURATION_SECONDS * sampleRate));
    const buffer = audioContext2.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i2 = 0; i2 < data.length; i2 += 1) {
      data[i2] = Math.random() * 2 - 1;
    }
    const noiseSource = audioContext2.createBufferSource();
    noiseSource.buffer = buffer;
    const filter = audioContext2.createBiquadFilter();
    filter.type = "highpass";
    const cutoffHz = HAMMER_CUTOFF_BASE_HZ + brightness * HAMMER_CUTOFF_VELOCITY_RANGE_HZ + (missingFelt ? MISSING_FELT_CUTOFF_BONUS_HZ : 0);
    filter.frequency.setValueAtTime(cutoffHz, startTime);
    filter.Q.setValueAtTime(0.7, startTime);
    const gain = audioContext2.createGain();
    const velocityGain = Math.max(0.08, Math.min(1, velocity / 110));
    const peakGain = PIANO_VOICE_LEVEL * (0.06 + 0.16 * velocityGain) * (missingFelt ? MISSING_FELT_GAIN_MULTIPLIER : 1);
    gain.gain.setValueAtTime(1e-4, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 2e-3);
    gain.gain.exponentialRampToValueAtTime(1e-4, startTime + HAMMER_TRANSIENT_DURATION_SECONDS);
    noiseSource.connect(filter);
    filter.connect(gain);
    gain.connect(destination);
    noiseSource.start(startTime);
    noiseSource.stop(startTime + HAMMER_TRANSIENT_DURATION_SECONDS + 0.01);
    if (missingFelt) {
      scheduleHammerThud(audioContext2, destination, startTime, velocityGain);
    }
    return { noiseSource, filter, gain, durationSeconds: HAMMER_TRANSIENT_DURATION_SECONDS, cutoffHz };
  }
  function scheduleHammerThud(audioContext2, destination, startTime, velocityGain) {
    const sampleRate = audioContext2.sampleRate || 44100;
    const length = Math.max(1, Math.round(THUD_DURATION_SECONDS * sampleRate));
    const buffer = audioContext2.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i2 = 0; i2 < data.length; i2 += 1) {
      data[i2] = Math.random() * 2 - 1;
    }
    const noiseSource = audioContext2.createBufferSource();
    noiseSource.buffer = buffer;
    const filter = audioContext2.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(THUD_CUTOFF_HZ, startTime);
    filter.Q.setValueAtTime(0.9, startTime);
    const gain = audioContext2.createGain();
    const peakGain = PIANO_VOICE_LEVEL * (0.1 + 0.18 * velocityGain);
    gain.gain.setValueAtTime(1e-4, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 4e-3);
    gain.gain.exponentialRampToValueAtTime(1e-4, startTime + THUD_DURATION_SECONDS);
    noiseSource.connect(filter);
    filter.connect(gain);
    gain.connect(destination);
    noiseSource.start(startTime);
    noiseSource.stop(startTime + THUD_DURATION_SECONDS + 0.01);
  }
  function schedulePianoVoice(audioContext2, event, options = {}) {
    const registerProfile = options.registerProfile ?? getPianoRegisterProfile(event.note);
    const pedalEvents = options.pedalEvents ?? [];
    const startTime = Math.max(event.start, audioContext2.currentTime);
    const noteOffTime = startTime + event.duration;
    const releaseStartTime = resolveSustainReleaseTime(pedalEvents, event.channel, noteOffTime);
    const stopTime = releaseStartTime + registerProfile.naturalDecaySeconds;
    const tuningProfile = options.tuningProfile;
    const fundamentalHz = midiNoteToFrequencyHz(event.note) * referencePitchRatio(tuningProfile?.referencePitch);
    const brightness = velocityToBrightness(event.velocity);
    const velocityGain = PIANO_VOICE_LEVEL * Math.max(0.08, Math.min(1, event.velocity / 110));
    const effectiveInharmonicityCoefficient = registerProfile.inharmonicityCoefficient * (tuningProfile?.stretchMultiplier ?? 1);
    const biasCents = totalBiasCentsForNote(tuningProfile, event.note);
    const biasRatio = centsToRatio(biasCents);
    const hasWobble = wobbleAppliesFor(tuningProfile?.wireTension);
    const wobbleDepthCents = tuningProfile?.wireTension?.wobbleDepthCents ?? 0;
    const wobbleRateHz = tuningProfile?.wireTension?.wobbleRateHz ?? 4;
    const destination = options.destination ?? audioContext2.destination;
    const noteGain = audioContext2.createGain();
    noteGain.connect(destination);
    const oscillators = [];
    const partialGainSum = registerProfile.partials.reduce((sum, partial) => sum + partial.gain, 0);
    for (const partial of registerProfile.partials) {
      const isFundamental = partial.ratio === 1;
      const brightnessWeight = isFundamental ? 1 : 0.4 + 0.6 * brightness;
      const partialGain = partial.gain * brightnessWeight / partialGainSum;
      const partialFrequencyHz = stretchedPartialFrequencyHz(fundamentalHz, partial.ratio, effectiveInharmonicityCoefficient) * biasRatio;
      const unisonCount = isFundamental ? registerProfile.unisonStrings : 1;
      const unisonPlan = isFundamental ? resolveUnisonStringPlan(registerProfile, unisonCount, tuningProfile?.unisonFault) : [{ originalIndex: 0, detuneCents: 0 }];
      const soundingStringCount = unisonPlan.length;
      for (const { detuneCents } of unisonPlan) {
        const detunedFrequencyHz = partialFrequencyHz * Math.pow(2, detuneCents / 1200);
        const oscillator = audioContext2.createOscillator();
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(detunedFrequencyHz, startTime);
        if (isFundamental && hasWobble) {
          const wobbleRatioUp = Math.pow(2, wobbleDepthCents / 1200);
          const wobbleRatioDown = Math.pow(2, -wobbleDepthCents / 1200);
          const cycleSeconds = 1 / Math.max(0.5, wobbleRateHz);
          const heldSeconds = Math.max(0, releaseStartTime - startTime);
          const steps = Math.max(1, Math.min(40, Math.floor(heldSeconds / (cycleSeconds / 2))));
          for (let step = 1; step <= steps; step += 1) {
            const t = startTime + step * (cycleSeconds / 2);
            if (t >= stopTime) break;
            const ratio = step % 2 === 1 ? wobbleRatioUp : wobbleRatioDown;
            oscillator.frequency.linearRampToValueAtTime(detunedFrequencyHz * ratio, t);
          }
        }
        const partialGainNode = audioContext2.createGain();
        partialGainNode.gain.setValueAtTime(partialGain / soundingStringCount, startTime);
        oscillator.connect(partialGainNode);
        partialGainNode.connect(noteGain);
        oscillator.start(startTime);
        oscillator.stop(stopTime + 0.02);
        oscillators.push({ oscillator, gain: partialGainNode, partialRatio: partial.ratio, detuneCents });
      }
    }
    noteGain.gain.setValueAtTime(1e-4, startTime);
    noteGain.gain.linearRampToValueAtTime(velocityGain, startTime + MIN_ATTACK_SECONDS);
    noteGain.gain.setValueAtTime(velocityGain, Math.max(startTime + MIN_ATTACK_SECONDS, releaseStartTime));
    noteGain.gain.exponentialRampToValueAtTime(1e-4, stopTime);
    const hammerTransient = scheduleHammerTransient(
      audioContext2,
      destination,
      startTime,
      event.velocity,
      brightness,
      tuningProfile?.hammerFelt?.missingFelt ?? false
    );
    return { event, registerProfile, startTime, noteOffTime, releaseStartTime, stopTime, oscillators, noteGain, hammerTransient };
  }

  // src/instrument-family-voices.ts
  var HONKY_TONK_PROGRAM = 3;
  function resolveTuningProfileForNote(event, context) {
    const explicit = context.tuningProfileByTrack?.[event.trackIndex];
    if (explicit) return explicit;
    if (event.program === HONKY_TONK_PROGRAM) return HONKY_TONK_TUNING_PROFILE;
    return void 0;
  }
  var pianoFamilyVoice = {
    name: "piano",
    programRange: [0, 7],
    schedule(audioContext2, event, shiftedEvent, assignment, context, cache) {
      const cacheKey = "piano.pedalEventsByChannel";
      let pedalEventsByChannel = cache.get(cacheKey);
      if (!pedalEventsByChannel) {
        pedalEventsByChannel = /* @__PURE__ */ new Map();
        cache.set(cacheKey, pedalEventsByChannel);
      }
      if (!pedalEventsByChannel.has(event.channel)) {
        const shiftedPedalEvents = extractSustainPedalEvents(context.song, event.channel).map((pedal) => ({
          ...pedal,
          start: pedal.start + context.startAt
        }));
        pedalEventsByChannel.set(event.channel, shiftedPedalEvents);
      }
      const tuningProfile = resolveTuningProfileForNote(event, context);
      const pianoVoice = schedulePianoVoice(audioContext2, shiftedEvent, {
        pedalEvents: pedalEventsByChannel.get(event.channel),
        tuningProfile,
        destination: context.destination
      });
      return {
        event,
        startTime: pianoVoice.startTime,
        stopTime: pianoVoice.stopTime,
        assignment,
        source: null,
        pianoVoice
      };
    }
  };
  var INSTRUMENT_FAMILY_VOICES = [pianoFamilyVoice];
  function resolveInstrumentFamilyVoice(event, trackSoundMap, profile) {
    if (trackSoundMap[event.trackIndex] !== void 0) return null;
    if (isPercussionEvent(event, profile)) return null;
    return INSTRUMENT_FAMILY_VOICES.find((handler) => event.program >= handler.programRange[0] && event.program <= handler.programRange[1]) ?? null;
  }

  // src/engine.ts
  var MIN_ATTACK_SECONDS2 = 5e-3;
  var MIN_RELEASE_SECONDS = 0.03;
  function createSongNoteScheduler(audioContext2, song, options = {}) {
    const trackSoundMap = options.trackSoundMap ?? {};
    const profile = options.profile ?? "gm";
    const startAt = options.startAt ?? audioContext2.currentTime;
    const destination = options.destination ?? audioContext2.destination;
    const familyContext = {
      song,
      trackSoundMap,
      profile,
      startAt,
      tuningProfileByTrack: options.tuningProfileByTrack,
      destination
    };
    const familyCache = /* @__PURE__ */ new Map();
    function scheduleNote(event) {
      const assignment = resolvePlaybackAssignment(event, trackSoundMap, profile);
      const when = Math.max(startAt + event.start, audioContext2.currentTime);
      const stopAt = when + Math.max(0.04, event.duration);
      if (assignment.mode === "silent") {
        return { event, startTime: when, stopTime: stopAt, assignment, source: null };
      }
      const familyVoice = resolveInstrumentFamilyVoice(event, trackSoundMap, profile);
      if (familyVoice) {
        const shiftedEvent = { ...event, start: event.start + startAt };
        return familyVoice.schedule(audioContext2, event, shiftedEvent, assignment, familyContext, familyCache);
      }
      const gainNode = audioContext2.createGain();
      gainNode.connect(destination);
      const oscillator = audioContext2.createOscillator();
      oscillator.type = assignment.waveform;
      oscillator.frequency.setValueAtTime(assignment.frequencyHz, when);
      oscillator.connect(gainNode);
      const baseGain = assignment.baseGain;
      const velocityScale = Math.max(0.08, Math.min(1, event.velocity / 110));
      const volumeScale = Math.max(0, Math.min(1, event.channelVolume / 127));
      const dynamicGain = baseGain * velocityScale * volumeScale;
      const attack = MIN_ATTACK_SECONDS2;
      const release = MIN_RELEASE_SECONDS;
      gainNode.gain.setValueAtTime(1e-4, when);
      gainNode.gain.linearRampToValueAtTime(dynamicGain, when + attack);
      gainNode.gain.setValueAtTime(dynamicGain, Math.max(when + attack, stopAt - release));
      gainNode.gain.exponentialRampToValueAtTime(1e-4, stopAt);
      oscillator.start(when);
      oscillator.stop(stopAt + 0.02);
      return { event, startTime: when, stopTime: stopAt, assignment, source: oscillator, gainNode };
    }
    return { startAt, scheduleNote };
  }

  // src/song-scheduler.ts
  var DEFAULT_LOOKAHEAD_SECONDS = 3;
  var DEFAULT_TICK_INTERVAL_MS = 100;
  var RELEASE_MARGIN_SECONDS = 0.1;
  var STOP_FADE_SECONDS = 0.015;
  function disconnect(node) {
    try {
      node?.disconnect?.();
    } catch {
    }
  }
  function voiceEndTime(voice) {
    return voice.stopTime + RELEASE_MARGIN_SECONDS;
  }
  function releaseVoice(voice) {
    disconnect(voice.gainNode);
    if (voice.pianoVoice) {
      disconnect(voice.pianoVoice.noteGain);
      disconnect(voice.pianoVoice.hammerTransient?.gain);
    }
  }
  function fadeOut(param, now, alreadySounding) {
    try {
      param.cancelScheduledValues?.(now);
      if (alreadySounding) {
        param.setValueAtTime(param.value, now);
        param.linearRampToValueAtTime(1e-4, now + STOP_FADE_SECONDS);
      } else {
        param.setValueAtTime(0, now);
      }
    } catch {
    }
  }
  function silenceVoice(voice, now) {
    const alreadySounding = voice.startTime <= now;
    const stopAt = now + STOP_FADE_SECONDS;
    if (voice.gainNode) fadeOut(voice.gainNode.gain, now, alreadySounding);
    try {
      voice.source?.stop(stopAt);
    } catch {
    }
    if (voice.pianoVoice) {
      fadeOut(voice.pianoVoice.noteGain.gain, now, alreadySounding);
      for (const partial of voice.pianoVoice.oscillators) {
        try {
          partial.oscillator.stop(stopAt);
        } catch {
        }
      }
      try {
        voice.pianoVoice.hammerTransient?.noiseSource.stop(now);
      } catch {
      }
    }
  }
  function startSongScheduler(audioContext2, song, options = {}) {
    const lookaheadSeconds = Math.max(0.05, options.lookaheadSeconds ?? DEFAULT_LOOKAHEAD_SECONDS);
    const tickIntervalMs = Math.max(1, options.tickIntervalMs ?? DEFAULT_TICK_INTERVAL_MS);
    const { startAt, scheduleNote } = createSongNoteScheduler(audioContext2, song, options);
    const pending = [...song.events].sort((left, right) => left.start - right.start);
    let nextIndex = 0;
    let activeVoices = [];
    let peakActiveVoiceCount = 0;
    let stopped = false;
    let ended = false;
    let timer = null;
    function clearTimer() {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    }
    function pump() {
      if (stopped || ended) return 0;
      const now = audioContext2.currentTime;
      if (activeVoices.length > 0) {
        const stillActive = [];
        for (const voice of activeVoices) {
          if (voiceEndTime(voice) < now) releaseVoice(voice);
          else stillActive.push(voice);
        }
        activeVoices = stillActive;
      }
      const horizon = now + lookaheadSeconds;
      let scheduledNow = 0;
      while (nextIndex < pending.length && startAt + pending[nextIndex].start < horizon) {
        const voice = scheduleNote(pending[nextIndex]);
        nextIndex += 1;
        scheduledNow += 1;
        if (voice.assignment.mode !== "silent") activeVoices.push(voice);
      }
      if (activeVoices.length > peakActiveVoiceCount) peakActiveVoiceCount = activeVoices.length;
      if (nextIndex >= pending.length && activeVoices.length === 0) {
        ended = true;
        clearTimer();
        options.onEnded?.();
      }
      return scheduledNow;
    }
    function stop() {
      if (stopped) return;
      stopped = true;
      clearTimer();
      const now = audioContext2.currentTime;
      const silenced = activeVoices;
      activeVoices = [];
      for (const voice of silenced) silenceVoice(voice, now);
      if (silenced.length === 0) return;
      if (options.manual || typeof setTimeout !== "function") {
        return;
      }
      setTimeout(() => {
        for (const voice of silenced) releaseVoice(voice);
      }, (STOP_FADE_SECONDS + RELEASE_MARGIN_SECONDS) * 1e3);
    }
    pump();
    if (!options.manual && !ended) {
      timer = setInterval(pump, tickIntervalMs);
    }
    return {
      startAt,
      totalNoteCount: pending.length,
      getScheduledNoteCount: () => nextIndex,
      getActiveVoices: () => activeVoices,
      getPeakActiveVoiceCount: () => peakActiveVoiceCount,
      pump,
      stop,
      isFinished: () => stopped || ended
    };
  }

  // src/player.ts
  var MIN_ATTACK_SECONDS3 = 5e-3;
  var MIN_RELEASE_SECONDS2 = 0.03;
  var LOW_SHELF_FREQUENCY_HZ = 320;
  var MID_PEAK_FREQUENCY_HZ = 1e3;
  var MID_PEAK_Q = 0.9;
  var HIGH_SHELF_FREQUENCY_HZ = 3200;
  function createPlayer(audioContext2, song, options = {}) {
    const trackSoundMap = options.trackSoundMap ?? {};
    const profile = options.profile ?? "gm";
    const durationMs = Math.max(0, song.duration * 1e3);
    const lowFilter = audioContext2.createBiquadFilter();
    lowFilter.type = "lowshelf";
    lowFilter.frequency.setValueAtTime(LOW_SHELF_FREQUENCY_HZ, audioContext2.currentTime);
    lowFilter.gain.setValueAtTime(options.eq?.low?.gainDb ?? 0, audioContext2.currentTime);
    const midFilter = audioContext2.createBiquadFilter();
    midFilter.type = "peaking";
    midFilter.frequency.setValueAtTime(MID_PEAK_FREQUENCY_HZ, audioContext2.currentTime);
    midFilter.Q.setValueAtTime(MID_PEAK_Q, audioContext2.currentTime);
    midFilter.gain.setValueAtTime(options.eq?.mid?.gainDb ?? 0, audioContext2.currentTime);
    const highFilter = audioContext2.createBiquadFilter();
    highFilter.type = "highshelf";
    highFilter.frequency.setValueAtTime(HIGH_SHELF_FREQUENCY_HZ, audioContext2.currentTime);
    highFilter.gain.setValueAtTime(options.eq?.high?.gainDb ?? 0, audioContext2.currentTime);
    lowFilter.connect(midFilter);
    midFilter.connect(highFilter);
    highFilter.connect(audioContext2.destination);
    function makeEqBandControl(filter) {
      return {
        filter,
        getGainDb() {
          return filter.gain.value;
        },
        setGainDb(db) {
          filter.gain.setValueAtTime(db, audioContext2.currentTime);
        }
      };
    }
    const eq = {
      low: makeEqBandControl(lowFilter),
      mid: makeEqBandControl(midFilter),
      high: makeEqBandControl(highFilter)
    };
    const trackVolumes = /* @__PURE__ */ new Map();
    for (const summary of song.trackSummaries) {
      trackVolumes.set(summary.index, options.trackVolumes?.[summary.index] ?? 1);
    }
    let state = "idle";
    let baseOffsetMs = 0;
    let startedAtAudioTime = 0;
    let activeVoices = [];
    const timeUpdateCallbacks = /* @__PURE__ */ new Set();
    let timeUpdateTimer = null;
    function clampMs(ms2) {
      return Math.min(durationMs, Math.max(0, ms2));
    }
    function computeCurrentTimeMs() {
      if (state !== "playing") {
        return clampMs(baseOffsetMs);
      }
      const elapsedMs = Math.max(0, (audioContext2.currentTime - startedAtAudioTime) * 1e3);
      return clampMs(baseOffsetMs + elapsedMs);
    }
    function stopActiveVoices() {
      for (const voice of activeVoices) {
        try {
          voice.oscillator.stop(audioContext2.currentTime);
        } catch {
        }
        voice.oscillator.onended = null;
      }
      activeVoices = [];
    }
    function noteIsAudible(event, offsetSeconds) {
      return event.start + event.duration > offsetSeconds;
    }
    function scheduleFrom(offsetMs) {
      stopActiveVoices();
      const offsetSeconds = offsetMs / 1e3;
      const startAt = audioContext2.currentTime;
      for (const event of song.events) {
        if (!noteIsAudible(event, offsetSeconds)) continue;
        const assignment = resolvePlaybackAssignment(event, trackSoundMap, profile);
        if (assignment.mode === "silent") continue;
        const eventStartOffsetSeconds = Math.max(0, event.start - offsetSeconds);
        const when = Math.max(startAt + eventStartOffsetSeconds, audioContext2.currentTime);
        const remainingDurationSeconds = event.start + event.duration - Math.max(event.start, offsetSeconds);
        const stopAt = when + Math.max(0.04, remainingDurationSeconds);
        const gainNode = audioContext2.createGain();
        gainNode.connect(lowFilter);
        const oscillator = audioContext2.createOscillator();
        oscillator.type = assignment.waveform;
        oscillator.frequency.setValueAtTime(assignment.frequencyHz, when);
        oscillator.connect(gainNode);
        const baseGain = assignment.baseGain;
        const velocityScale = Math.max(0.08, Math.min(1, event.velocity / 110));
        const volumeScale = Math.max(0, Math.min(1, event.channelVolume / 127));
        const trackVolume = trackVolumes.get(event.trackIndex) ?? 1;
        const dynamicGain = baseGain * velocityScale * volumeScale * trackVolume;
        const attack = MIN_ATTACK_SECONDS3;
        const release = MIN_RELEASE_SECONDS2;
        gainNode.gain.setValueAtTime(1e-4, when);
        gainNode.gain.linearRampToValueAtTime(dynamicGain, when + attack);
        gainNode.gain.setValueAtTime(dynamicGain, Math.max(when + attack, stopAt - release));
        gainNode.gain.exponentialRampToValueAtTime(1e-4, stopAt);
        oscillator.start(when);
        oscillator.stop(stopAt + 0.02);
        activeVoices.push({ trackIndex: event.trackIndex, oscillator, gainNode });
      }
      baseOffsetMs = offsetMs;
      startedAtAudioTime = startAt;
    }
    function emitTimeUpdate(ms2) {
      for (const cb of timeUpdateCallbacks) cb(ms2);
    }
    function startTimeUpdateLoop() {
      if (timeUpdateTimer !== null) return;
      timeUpdateTimer = setInterval(() => {
        if (state !== "playing") return;
        const ms2 = computeCurrentTimeMs();
        emitTimeUpdate(ms2);
        if (ms2 >= durationMs) stop();
      }, 100);
    }
    function stopTimeUpdateLoop() {
      if (timeUpdateTimer !== null) {
        clearInterval(timeUpdateTimer);
        timeUpdateTimer = null;
      }
    }
    function play() {
      scheduleFrom(0);
      state = "playing";
      startTimeUpdateLoop();
      emitTimeUpdate(0);
    }
    function pause() {
      if (state !== "playing") return;
      const ms2 = computeCurrentTimeMs();
      stopActiveVoices();
      baseOffsetMs = ms2;
      state = "paused";
      emitTimeUpdate(ms2);
    }
    function resume() {
      if (state !== "paused") return;
      scheduleFrom(baseOffsetMs);
      state = "playing";
      startTimeUpdateLoop();
    }
    function stop() {
      stopActiveVoices();
      baseOffsetMs = 0;
      state = "stopped";
      stopTimeUpdateLoop();
      emitTimeUpdate(0);
    }
    function seek(ms2) {
      const clamped = clampMs(ms2);
      if (state === "playing") {
        scheduleFrom(clamped);
      } else {
        baseOffsetMs = clamped;
      }
      emitTimeUpdate(clamped);
    }
    return {
      play,
      pause,
      resume,
      stop,
      seek,
      getCurrentTimeMs: computeCurrentTimeMs,
      getDurationMs: () => durationMs,
      getState: () => state,
      onTimeUpdate(callback) {
        timeUpdateCallbacks.add(callback);
        return () => timeUpdateCallbacks.delete(callback);
      },
      setTrackVolume(trackIndex, volume) {
        trackVolumes.set(trackIndex, volume);
      },
      getTrackVolume(trackIndex) {
        return trackVolumes.get(trackIndex) ?? 1;
      },
      eq,
      getActiveVoiceCount: () => activeVoices.length,
      dispose: stopTimeUpdateLoop
    };
  }

  // node_modules/@avioweave/midi-forge/src/hash/seed.ts
  var FNV_OFFSET_BASIS = 2166136261;
  var FNV_PRIME = 16777619;
  var UINT32_RANGE = 4294967296;
  var HASH_PART_SEPARATOR = 58;
  var HASH_LABEL_CACHE_LIMIT = 4096;
  function mixHashCharacter(hash, charCode) {
    hash ^= charCode;
    return Math.imul(hash, FNV_PRIME);
  }
  function mixHashNumber(hash, value) {
    let normalized = Number.isFinite(value) ? Math.trunc(value) : 0;
    hash = mixHashCharacter(hash, normalized & 255);
    normalized >>= 8;
    hash = mixHashCharacter(hash, normalized & 255);
    normalized >>= 8;
    hash = mixHashCharacter(hash, normalized & 255);
    normalized >>= 8;
    return mixHashCharacter(hash, normalized & 255);
  }
  function normalizeHash(hash) {
    return (hash >>> 0) / UINT32_RANGE;
  }
  var registeredHashLabels = /* @__PURE__ */ new Map();
  function registerHashLabel(label) {
    const cached = registeredHashLabels.get(label);
    if (cached !== void 0) {
      return cached;
    }
    let hash = FNV_OFFSET_BASIS;
    for (let index = 0; index < label.length; index += 1) {
      hash = mixHashCharacter(hash, label.charCodeAt(index));
    }
    const normalizedHash = hash >>> 0;
    registeredHashLabels.set(label, normalizedHash);
    if (registeredHashLabels.size > HASH_LABEL_CACHE_LIMIT) {
      const oldest = registeredHashLabels.keys().next().value;
      if (oldest !== void 0) {
        registeredHashLabels.delete(oldest);
      }
    }
    return normalizedHash;
  }
  function appendHashSeedPart(seedHash, value) {
    return appendHashSeedNumber(seedHash, value);
  }
  function appendHashSeedNumber(seedHash, value) {
    return mixHashNumber(mixHashCharacter(seedHash >>> 0, HASH_PART_SEPARATOR), value);
  }
  function hash2DWithSeed(seedHash, x2, y) {
    let hash = appendHashSeedNumber(seedHash, x2);
    hash = appendHashSeedNumber(hash, y);
    return normalizeHash(hash);
  }
  var SEED_SPLIT_LABEL = registerHashLabel("midi-forge-seed-split");
  function deriveSeed(seed) {
    if (typeof seed === "string") {
      const label = registerHashLabel(seed);
      return {
        a: label | 0,
        b: appendHashSeedPart(SEED_SPLIT_LABEL, label) | 0
      };
    }
    const intSeed = Math.trunc(seed) | 0;
    return {
      a: intSeed,
      b: appendHashSeedPart(SEED_SPLIT_LABEL, intSeed) | 0
    };
  }

  // node_modules/@avioweave/midi-forge/src/music/scale.ts
  function resolveRootMidiNote(rootHz) {
    return Math.round(69 + 12 * Math.log2(Math.max(rootHz, 1) / 440));
  }
  function createScaleMap(options) {
    const rootMidiNote = options.rootMidiNote ?? resolveRootMidiNote(options.rootHz ?? 0);
    return {
      rootMidiNote,
      modePitchOffsets: validateModePitchOffsets(options.scale)
    };
  }
  function validateModePitchOffsets(scale) {
    const normalized = scale.map(
      (scaleSemitone) => normalizePitchClass(scaleSemitone)
    );
    const unique = new Set(normalized);
    if (normalized.length === 7 && unique.size < 7) {
      throw new Error(
        `Seven-note modes must provide seven unique offsets: ${normalized.join(", ")}`
      );
    }
    if (unique.size !== normalized.length) {
      throw new Error(
        `Duplicate scale degrees are not allowed: ${normalized.join(", ")}`
      );
    }
    return normalized;
  }
  function getScaleDegreeSemitones(scale, degreeIndex) {
    if (scale.length === 0) {
      return 0;
    }
    const octave = Math.floor(degreeIndex / scale.length);
    const normalizedDegreeIndex = (degreeIndex % scale.length + scale.length) % scale.length;
    return (scale[normalizedDegreeIndex] ?? 0) + octave * 12;
  }
  function resolveScaleDegreeMidiNote(options) {
    return options.scaleMap.rootMidiNote + getScaleDegreeSemitones(options.scaleMap.modePitchOffsets, options.degreeIndex);
  }
  function normalizePitchClass(semitone) {
    return (Math.round(semitone) % 12 + 12) % 12;
  }

  // node_modules/@avioweave/midi-forge/src/music/phrase-structure.ts
  var PHRASE_MEASURE_COUNT = 8;
  var CADENCE_WINDOW_STEPS = 4;
  function resolvePhraseCadence(options) {
    const phraseStepCount = resolvePhraseStepCount(options.themeStepCount);
    const phraseStep = resolvePhraseStep(options);
    const questionEndStep = Math.max(0, Math.floor(phraseStepCount / 2) - 1);
    const questionStartStep = Math.max(
      0,
      questionEndStep - (CADENCE_WINDOW_STEPS - 1)
    );
    const answerEndStep = phraseStepCount - 1;
    const answerStartStep = Math.max(
      questionEndStep + 1,
      answerEndStep - (CADENCE_WINDOW_STEPS - 1)
    );
    if (phraseStep >= questionStartStep && phraseStep <= questionEndStep) {
      return "question";
    }
    if (phraseStep >= answerStartStep && phraseStep <= answerEndStep) {
      return "answer";
    }
    return "neutral";
  }
  function resolvePhraseStepCount(themeStepCount) {
    return Math.max(1, themeStepCount) * PHRASE_MEASURE_COUNT;
  }
  function resolvePhraseStep(options) {
    const phraseStepCount = resolvePhraseStepCount(options.themeStepCount);
    return (options.stepIndex % phraseStepCount + phraseStepCount) % phraseStepCount;
  }

  // node_modules/@avioweave/midi-forge/src/music/rhythm-grid.ts
  function resolveRhythmicGridStep(options) {
    const stepDurationMultiplier = options.theme.rhythmPattern[options.stepIndex % options.theme.rhythmPattern.length] ?? 1;
    return {
      stepDurationMultiplier,
      stepDurationMs: options.theme.noteDurationMs * stepDurationMultiplier / Math.max(0.01, options.tempoMultiplier)
    };
  }

  // node_modules/@avioweave/midi-forge/src/music/chord-progression.ts
  var PROGRESSION_SEED = registerHashLabel("midi-forge-progression");
  var CHORD_PROGRESSION_PROFILES = [
    { id: "tonic-dominant-submediant-tonic", label: "1-5-6-1", degrees: [0, 4, 5, 0] },
    { id: "tonic-subdominant-dominant-tonic", label: "1-4-5-1", degrees: [0, 3, 4, 0] },
    { id: "tonic-submediant-dominant-tonic", label: "1-6-5-1", degrees: [0, 5, 4, 0] },
    { id: "tonic-dominant-subdominant-tonic", label: "1-5-4-1", degrees: [0, 4, 3, 0] }
  ];
  function resolveChordProgressionProfile(options) {
    const profileIds = options.preferredProfileIds ?? CHORD_PROGRESSION_PROFILES.map((profile) => profile.id);
    const profileIndex = Math.floor(
      hash2DWithSeed(
        PROGRESSION_SEED,
        options.seed.a + options.genreId.length * 17,
        options.seed.b - options.genreId.length * 13
      ) * profileIds.length
    );
    const selectedProfileId = profileIds[profileIndex] ?? profileIds[0];
    return CHORD_PROGRESSION_PROFILES.find((profile) => profile.id === selectedProfileId) ?? CHORD_PROGRESSION_PROFILES[0];
  }
  function resolveChordProgression(options) {
    return resolveChordProgressionProfile(options).degrees;
  }

  // node_modules/@avioweave/midi-forge/src/music/chord-timeline.ts
  var CHORD_TIMELINE_SPAN_STEPS = 4;
  var STEPS_PER_MEASURE = CHORD_TIMELINE_SPAN_STEPS;
  var chordTimelineCache = /* @__PURE__ */ new Map();
  function resolveChordTimeline(options) {
    const normalizedThemeStepCount = Math.max(1, options.themeStepCount);
    const phraseStepCount = normalizedThemeStepCount * PHRASE_MEASURE_COUNT;
    const cacheKey = [
      options.genreId,
      normalizedThemeStepCount,
      options.seed.a,
      options.seed.b
    ].join(":");
    const cached = chordTimelineCache.get(cacheKey);
    if (cached) {
      return cached;
    }
    const progression = resolveChordProgression({
      genreId: options.genreId,
      seed: options.seed,
      preferredProfileIds: options.preferredProfileIds
    });
    const timeline = [];
    for (let startStepIndex = 0; startStepIndex < phraseStepCount; startStepIndex += CHORD_TIMELINE_SPAN_STEPS) {
      const progressionIndex = Math.floor(startStepIndex / CHORD_TIMELINE_SPAN_STEPS) % progression.length;
      const endStepIndex = Math.min(
        phraseStepCount,
        startStepIndex + CHORD_TIMELINE_SPAN_STEPS
      );
      const degreeIndex = progression[progressionIndex] ?? progression[0] ?? 0;
      timeline.push({
        progressionIndex,
        degreeIndex: isDominantLikeAnswerSetupEntry({
          themeStepCount: normalizedThemeStepCount,
          startStepIndex,
          endStepIndex
        }) ? 4 : degreeIndex,
        startStepIndex,
        endStepIndex,
        startMeasure: Math.floor(startStepIndex / STEPS_PER_MEASURE) + 1,
        endMeasure: Math.ceil(endStepIndex / STEPS_PER_MEASURE) || 1
      });
    }
    chordTimelineCache.set(cacheKey, timeline);
    return timeline;
  }
  function isDominantLikeAnswerSetupEntry(options) {
    return resolvePhraseCadence({
      themeStepCount: options.themeStepCount,
      stepIndex: options.endStepIndex
    }) === "answer" && resolvePhraseCadence({
      themeStepCount: options.themeStepCount,
      stepIndex: options.startStepIndex
    }) !== "answer";
  }

  // node_modules/@avioweave/midi-forge/src/music/harmonic-plan.ts
  var harmonicPlanCache = /* @__PURE__ */ new Map();
  function resolveHarmonicPlan(theme, seed) {
    const cacheKey = [
      theme.id,
      theme.stepPattern.length,
      seed.a,
      seed.b,
      theme.scale.join(",")
    ].join(":");
    const cached = harmonicPlanCache.get(cacheKey);
    if (cached) {
      return cached;
    }
    const timeline = resolveChordTimeline({
      genreId: theme.id,
      themeStepCount: theme.stepPattern.length,
      seed
    });
    const plan = timeline.map((entry) => createHarmonicPlanEntry(theme, entry));
    harmonicPlanCache.set(cacheKey, plan);
    return plan;
  }
  function resolveHarmonicPlanEntryAtStep(theme, stepIndex, seed) {
    const plan = resolveHarmonicPlan(theme, seed);
    const phraseStepCount = Math.max(1, theme.stepPattern.length) * PHRASE_MEASURE_COUNT;
    const normalizedStepIndex = (stepIndex % phraseStepCount + phraseStepCount) % phraseStepCount;
    return plan.find(
      (entry) => normalizedStepIndex >= entry.startStepIndex && normalizedStepIndex < entry.endStepIndex
    ) ?? plan[0] ?? {
      progressionIndex: 0,
      degreeIndex: 0,
      startStepIndex: 0,
      endStepIndex: 4,
      startMeasure: 1,
      endMeasure: 1,
      rootSemitones: 0,
      thirdSemitones: 4,
      fifthSemitones: 7,
      passingSemitones: 2
    };
  }
  function createHarmonicPlanEntry(theme, timelineEntry) {
    const degreeIndex = timelineEntry.degreeIndex;
    return {
      ...timelineEntry,
      rootSemitones: getScaleDegreeSemitones(theme.scale, degreeIndex),
      thirdSemitones: getScaleDegreeSemitones(theme.scale, degreeIndex + 2),
      fifthSemitones: getScaleDegreeSemitones(theme.scale, degreeIndex + 4),
      passingSemitones: getScaleDegreeSemitones(theme.scale, degreeIndex + 1)
    };
  }

  // node_modules/@avioweave/midi-forge/src/music/percussion-voices.ts
  var PERCUSSION_VOICE_PATTERNS = {
    kick: ["kick-36", "kick-35", "kick-36", "kick-41"],
    snare: ["snare-38", "snare-37", "snare-40", "snare-39"],
    cymbals: ["cymbals-49", "cymbals-51", "cymbals-46", "cymbals-42"],
    shaker: ["shaker-69", "shaker-54", "shaker-42", "shaker-70"],
    "hand-percussion": ["hand-percussion-60", "hand-percussion-61", "hand-percussion-54", "hand-percussion-69"]
  };
  var PERCUSSION_VOICES = {
    "kick-36": { id: "kick-36", family: "kick", midiNote: 36, name: "kick-center", pitchSemitoneOffset: 0, velocityMultiplier: 0.96, durationMultiplier: 1.02 },
    "kick-35": { id: "kick-35", family: "kick", midiNote: 35, name: "kick-deep", pitchSemitoneOffset: -3, velocityMultiplier: 0.9, durationMultiplier: 1.16 },
    "kick-41": { id: "kick-41", family: "kick", midiNote: 41, name: "floor-tom", pitchSemitoneOffset: 4, velocityMultiplier: 1.04, durationMultiplier: 0.94 },
    "snare-38": { id: "snare-38", family: "snare", midiNote: 38, name: "snare-main", pitchSemitoneOffset: 0, velocityMultiplier: 1, durationMultiplier: 1 },
    "snare-37": { id: "snare-37", family: "snare", midiNote: 37, name: "snare-rim", pitchSemitoneOffset: 3, velocityMultiplier: 0.92, durationMultiplier: 0.76 },
    "snare-40": { id: "snare-40", family: "snare", midiNote: 40, name: "snare-electric", pitchSemitoneOffset: -2, velocityMultiplier: 1.06, durationMultiplier: 1.24 },
    "snare-39": { id: "snare-39", family: "snare", midiNote: 39, name: "snare-clap", pitchSemitoneOffset: 5, velocityMultiplier: 1.1, durationMultiplier: 0.82 },
    "cymbals-49": { id: "cymbals-49", family: "cymbals", midiNote: 49, name: "crash", pitchSemitoneOffset: 7, velocityMultiplier: 1.08, durationMultiplier: 1.28 },
    "cymbals-51": { id: "cymbals-51", family: "cymbals", midiNote: 51, name: "ride", pitchSemitoneOffset: 9, velocityMultiplier: 1, durationMultiplier: 1.42 },
    "cymbals-46": { id: "cymbals-46", family: "cymbals", midiNote: 46, name: "open-hat", pitchSemitoneOffset: 4, velocityMultiplier: 0.96, durationMultiplier: 0.9 },
    "cymbals-42": { id: "cymbals-42", family: "cymbals", midiNote: 42, name: "closed-hat", pitchSemitoneOffset: 2, velocityMultiplier: 0.88, durationMultiplier: 0.64 },
    "shaker-69": { id: "shaker-69", family: "shaker", midiNote: 69, name: "cabasa", pitchSemitoneOffset: 2, velocityMultiplier: 0.9, durationMultiplier: 0.78 },
    "shaker-54": { id: "shaker-54", family: "shaker", midiNote: 54, name: "tambourine-jingle", pitchSemitoneOffset: 1, velocityMultiplier: 0.94, durationMultiplier: 0.92 },
    "shaker-42": { id: "shaker-42", family: "shaker", midiNote: 42, name: "hat-shake", pitchSemitoneOffset: 0, velocityMultiplier: 0.86, durationMultiplier: 0.66 },
    "shaker-70": { id: "shaker-70", family: "shaker", midiNote: 70, name: "maraca", pitchSemitoneOffset: 3, velocityMultiplier: 0.98, durationMultiplier: 0.6 },
    "hand-percussion-60": { id: "hand-percussion-60", family: "hand-percussion", midiNote: 60, name: "high-bongo", pitchSemitoneOffset: 5, velocityMultiplier: 0.96, durationMultiplier: 0.72 },
    "hand-percussion-61": { id: "hand-percussion-61", family: "hand-percussion", midiNote: 61, name: "low-bongo", pitchSemitoneOffset: 1, velocityMultiplier: 1.02, durationMultiplier: 1.24 },
    "hand-percussion-54": { id: "hand-percussion-54", family: "hand-percussion", midiNote: 54, name: "tambourine-hit", pitchSemitoneOffset: 3, velocityMultiplier: 0.9, durationMultiplier: 1.18 },
    "hand-percussion-69": { id: "hand-percussion-69", family: "hand-percussion", midiNote: 69, name: "cabasa-tap", pitchSemitoneOffset: 2, velocityMultiplier: 1.06, durationMultiplier: 0.7 }
  };
  function resolvePercussionVoice(options) {
    const pattern = PERCUSSION_VOICE_PATTERNS[options.family];
    const patternIndex = (options.noteIndex % pattern.length + pattern.length) % pattern.length;
    const voiceId = pattern[patternIndex] ?? pattern[0] ?? "kick-36";
    return PERCUSSION_VOICES[voiceId];
  }

  // node_modules/@avioweave/midi-forge/src/music/percussion.ts
  var PATTERN_SEED = registerHashLabel("midi-forge-percussion-pattern");
  var GHOST_NOTE_SEED = registerHashLabel("midi-forge-percussion-ghost");
  var VELOCITY_SEED = registerHashLabel("midi-forge-percussion-velocity");
  var VOICE_VARIATION_SEED = registerHashLabel("midi-forge-percussion-voice-variation");
  var MEASURE_CYCLE_LENGTH = 2;
  function hit(grooveRole, semitones, offsetRatio, durationRatio, volumeMultiplier, overrides = {}) {
    return {
      grooveRole,
      semitones,
      offsetRatio,
      durationRatio,
      volumeMultiplier,
      ghost: overrides.ghost ?? false,
      cymbalSwell: overrides.cymbalSwell ?? false
    };
  }
  var SPARSE_PULSE_PATTERNS = [
    [hit("kick", -12, 0, 0.18, 0.84), hit("pulse", 0, 0.5, 0.14, 1)],
    [hit("kick", -12, 0, 0.16, 0.82), hit("texture", -3, 0.74, 0.16, 0.9)]
  ];
  var MEDIUM_PULSE_PATTERNS = [
    [hit("kick", -12, 0, 0.2, 0.86), hit("texture", -2, 0.34, 0.16, 1), hit("pulse", 0, 0.68, 0.12, 1.1)],
    [hit("texture", -3, 0.22, 0.18, 0.92), hit("pulse", 0, 0.3, 0.12, 1.1), hit("accent", -1, 0.62, 0.16, 1)]
  ];
  var BUSY_PULSE_PATTERNS = [
    [hit("kick", -12, 0, 0.16, 0.84), hit("pulse", 0, 0.18, 0.12, 1.1), hit("texture", -3, 0.42, 0.16, 0.9), hit("pulse", 0, 0.7, 0.12, 1.14)],
    [hit("kick", -12, 0, 0.18, 0.84), hit("accent", -1, 0.26, 0.14, 1), hit("pulse", 0, 0.5, 0.12, 1.12), hit("texture", -3, 0.74, 0.14, 0.9)]
  ];
  var PULSE_PATTERNS_BY_DENSITY = {
    sparse: SPARSE_PULSE_PATTERNS,
    medium: MEDIUM_PULSE_PATTERNS,
    busy: BUSY_PULSE_PATTERNS
  };
  function fillPatternFor(density) {
    switch (density) {
      case "sparse":
        return [
          hit("kick", -12, 0, 0.2, 0.86),
          hit("pulse", 0, 0.5, 0.14, 1),
          hit("accent", 7, 0.84, 0.18, 1.04, {})
        ];
      case "busy":
        return [
          hit("kick", -12, 0, 0.24, 0.9),
          hit("texture", -3, 0.3, 0.16, 1.02),
          hit("accent", -1, 0.56, 0.16, 1.06),
          hit("pulse", 0, 0.76, 0.12, 1.16),
          hit("accent", 7, 0.88, 0.14, 1.08, {})
        ];
      case "medium":
      default:
        return [
          hit("kick", -12, 0, 0.22, 0.88),
          hit("pulse", 0, 0.22, 0.12, 1.14),
          hit("accent", -1, 0.5, 0.18, 1.08),
          hit("texture", -3, 0.76, 0.14, 1.02)
        ];
    }
  }
  function createPercussionNotes(options) {
    const basePattern = resolvePercussionPattern(options);
    const withGhost = addGhostHit(basePattern, options);
    const withSwell = addCymbalSwell(withGhost, options);
    const pattern = alignToChordChange(withSwell, options.chordChange === true);
    const notes = [];
    for (let index = 0; index < pattern.length; index += 1) {
      const hitEntry = pattern[index];
      const family = familyForGrooveRole(hitEntry);
      const voiceCycleOffset = resolveVoiceCycleOffset({
        family,
        grooveRole: hitEntry.grooveRole,
        stepIndex: options.stepIndex,
        phraseStep: options.phraseStep,
        seed: options.seed
      });
      const voice = resolvePercussionVoice({ family, noteIndex: index + voiceCycleOffset });
      const velocitySignal = hash2DWithSeed(
        VELOCITY_SEED,
        options.seed.a + options.stepIndex * 17 + index * 31,
        options.seed.b + options.phraseStep * 23
      );
      const [velocityMin, velocityMax] = velocityRangeForRole(hitEntry.grooveRole);
      const velocityJitter = velocityMin + (velocityMax - velocityMin) * velocitySignal;
      const fillBoost = options.cadence === "answer" ? fillBoostForRole(hitEntry.grooveRole) : 1;
      const rawVelocity = options.baseVolume * hitEntry.volumeMultiplier * voice.velocityMultiplier * velocityJitter * fillBoost;
      const velocity = Math.max(1, Math.min(127, Math.round(rawVelocity * 127)));
      notes.push({
        role: "percussion",
        instrumentId: `${options.baseInstrumentId}:perc-${voice.id}:${index}:groove-${hitEntry.grooveRole}${hitEntry.ghost ? ":ghost" : ""}${hitEntry.cymbalSwell ? ":swell" : ""}`,
        startMs: Math.round(options.startMs + options.stepDurationMs * hitEntry.offsetRatio),
        durationMs: Math.max(
          24,
          Math.round(options.stepDurationMs * hitEntry.durationRatio * voice.durationMultiplier)
        ),
        midiNote: voice.midiNote,
        velocity,
        grooveRole: hitEntry.grooveRole
      });
    }
    return notes;
  }
  function resolvePercussionPattern(options) {
    if (options.cadence === "answer") {
      return fillPatternFor(options.grooveDensity);
    }
    const pool = PULSE_PATTERNS_BY_DENSITY[options.grooveDensity];
    const measureIndex = Math.floor(options.stepIndex / 4) % MEASURE_CYCLE_LENGTH;
    const phraseVariation = Math.floor(Math.floor(options.phraseStep / 4) / 4) % 2;
    const baseIndex = Math.floor(
      hash2DWithSeed(PATTERN_SEED, options.seed.a + measureIndex * 13, options.seed.b - measureIndex * 5) * pool.length
    );
    return pool[(baseIndex + phraseVariation) % pool.length] ?? pool[0];
  }
  function addGhostHit(pattern, options) {
    if (options.cadence !== "neutral") return pattern;
    if (options.stepIndex % 4 !== 3 || options.phraseStep % 8 !== 5) return pattern;
    const signal = hash2DWithSeed(
      GHOST_NOTE_SEED,
      options.seed.a + options.stepIndex * 19,
      options.seed.b + options.phraseStep * 29
    );
    return [...pattern, hit("texture", -7, signal > 0.74 ? 0.88 : 0.12, 0.08, 1.2, { ghost: true })].sort(
      (left, right) => left.offsetRatio - right.offsetRatio
    );
  }
  function addCymbalSwell(pattern, options) {
    if (options.cadence !== "question" || options.phraseStep % 8 !== 7) return pattern;
    return [...pattern, hit("accent", 5, 0.88, 0.28, 0.92, { cymbalSwell: true })].sort(
      (left, right) => left.offsetRatio - right.offsetRatio
    );
  }
  function alignToChordChange(pattern, chordChange) {
    if (!chordChange) return pattern;
    const aligned = pattern.map((entry) => ({ ...entry }));
    const downbeatKickIndex = aligned.findIndex(
      (entry) => entry.grooveRole === "kick" && entry.offsetRatio <= 0.08
    );
    if (downbeatKickIndex >= 0) {
      aligned[downbeatKickIndex] = {
        ...aligned[downbeatKickIndex],
        volumeMultiplier: aligned[downbeatKickIndex].volumeMultiplier * 1.18
      };
      return aligned;
    }
    return [hit("kick", -12, 0, 0.18, 0.92), ...aligned];
  }
  function familyForGrooveRole(entry) {
    switch (entry.grooveRole) {
      case "kick":
        return "kick";
      case "pulse":
        return "shaker";
      case "texture":
        return "hand-percussion";
      case "accent":
        return entry.cymbalSwell || entry.offsetRatio >= 0.74 ? "cymbals" : "snare";
    }
  }
  function velocityRangeForRole(role) {
    switch (role) {
      case "kick":
        return [0.92, 1.1];
      case "accent":
        return [0.98, 1.16];
      case "pulse":
        return [0.72, 1.14];
      case "texture":
        return [0.64, 1.08];
    }
  }
  function fillBoostForRole(role) {
    switch (role) {
      case "kick":
        return 1.08;
      case "accent":
        return 1.2;
      case "pulse":
        return 1.14;
      case "texture":
        return 1.1;
    }
  }
  function resolveVoiceCycleOffset(options) {
    const cycleIndex = Math.floor(options.stepIndex / MEASURE_CYCLE_LENGTH);
    const signal = hash2DWithSeed(
      VOICE_VARIATION_SEED,
      options.seed.a + cycleIndex * 17 + options.family.length * 29 + options.grooveRole.length * 37,
      options.seed.b + options.phraseStep * 13
    );
    return cycleIndex + Math.floor(signal * 3);
  }

  // node_modules/@avioweave/midi-forge/src/music/general-midi.ts
  var GENERAL_MIDI_FAMILIES = [
    {
      familyName: "Piano",
      instrumentNames: [
        "Acoustic Grand Piano",
        "Bright Acoustic Piano",
        "Electric Grand Piano",
        "Honky-tonk Piano",
        "Electric Piano 1",
        "Electric Piano 2",
        "Harpsichord",
        "Clavinet"
      ],
      patchFamilies: ["piano", "piano", "piano", "piano", "piano", "piano", "organ", "piano"]
    },
    {
      familyName: "Chromatic Percussion",
      instrumentNames: [
        "Celesta",
        "Glockenspiel",
        "Music Box",
        "Vibraphone",
        "Marimba",
        "Xylophone",
        "Tubular Bells",
        "Dulcimer"
      ],
      patchFamilies: ["piano", "piano", "synth-pad", "piano", "piano", "piano", "synth-pad", "guitar"]
    },
    {
      familyName: "Organ",
      instrumentNames: [
        "Drawbar Organ",
        "Percussive Organ",
        "Rock Organ",
        "Church Organ",
        "Reed Organ",
        "Accordion",
        "Harmonica",
        "Tango Accordion"
      ],
      patchFamilies: ["organ", "organ", "organ", "organ", "organ", "organ", "flute", "organ"]
    },
    {
      familyName: "Guitar",
      instrumentNames: [
        "Acoustic Guitar (nylon)",
        "Acoustic Guitar (steel)",
        "Electric Guitar (jazz)",
        "Electric Guitar (clean)",
        "Electric Guitar (muted)",
        "Overdriven Guitar",
        "Distortion Guitar",
        "Guitar Harmonics"
      ],
      patchFamilies: ["guitar", "guitar", "lead-guitar", "lead-guitar", "lead-guitar", "lead-guitar", "lead-guitar", "lead-guitar"]
    },
    {
      familyName: "Bass",
      instrumentNames: [
        "Acoustic Bass",
        "Electric Bass (finger)",
        "Electric Bass (pick)",
        "Fretless Bass",
        "Slap Bass 1",
        "Slap Bass 2",
        "Synth Bass 1",
        "Synth Bass 2"
      ],
      patchFamilies: ["upright-bass", "bass-guitar", "bass-guitar", "upright-bass", "bass-guitar", "bass-guitar", "bass-synth", "bass-synth"]
    },
    {
      familyName: "Strings",
      instrumentNames: [
        "Violin",
        "Viola",
        "Cello",
        "Contrabass",
        "Tremolo Strings",
        "Pizzicato Strings",
        "Orchestral Harp",
        "Timpani"
      ],
      patchFamilies: ["violin", "violin", "strings", "upright-bass", "strings", "strings", "piano", "kick"]
    },
    {
      familyName: "Ensemble",
      instrumentNames: [
        "String Ensemble 1",
        "String Ensemble 2",
        "SynthStrings 1",
        "SynthStrings 2",
        "Choir Aahs",
        "Voice Oohs",
        "Synth Voice",
        "Orchestra Hit"
      ],
      patchFamilies: ["strings", "strings", "synth-pad", "synth-pad", "vocals", "vocals", "vocals", "trumpet"]
    },
    {
      familyName: "Brass",
      instrumentNames: [
        "Trumpet",
        "Trombone",
        "Tuba",
        "Muted Trumpet",
        "French Horn",
        "Brass Section",
        "SynthBrass 1",
        "SynthBrass 2"
      ],
      patchFamilies: ["trumpet", "trumpet", "tuba", "trumpet", "trumpet", "trumpet", "synth-lead", "synth-lead"]
    },
    {
      familyName: "Reed",
      instrumentNames: [
        "Soprano Sax",
        "Alto Sax",
        "Tenor Sax",
        "Baritone Sax",
        "Oboe",
        "English Horn",
        "Bassoon",
        "Clarinet"
      ],
      patchFamilies: ["trumpet", "trumpet", "trumpet", "tuba", "flute", "flute", "tuba", "flute"]
    },
    {
      familyName: "Pipe",
      instrumentNames: [
        "Piccolo",
        "Flute",
        "Recorder",
        "Pan Flute",
        "Blown Bottle",
        "Shakuhachi",
        "Whistle",
        "Ocarina"
      ],
      patchFamilies: ["flute", "flute", "flute", "flute", "flute", "flute", "flute", "flute"]
    },
    {
      familyName: "Synth Lead",
      instrumentNames: [
        "Lead 1 (square)",
        "Lead 2 (sawtooth)",
        "Lead 3 (calliope)",
        "Lead 4 (chiff)",
        "Lead 5 (charang)",
        "Lead 6 (voice)",
        "Lead 7 (fifths)",
        "Lead 8 (bass + lead)"
      ],
      patchFamilies: ["synth-lead", "synth-lead", "synth-lead", "synth-lead", "lead-guitar", "vocals", "synth-lead", "bass-synth"]
    },
    {
      familyName: "Synth Pad",
      instrumentNames: [
        "Pad 1 (new age)",
        "Pad 2 (warm)",
        "Pad 3 (polysynth)",
        "Pad 4 (choir)",
        "Pad 5 (bowed)",
        "Pad 6 (metallic)",
        "Pad 7 (halo)",
        "Pad 8 (sweep)"
      ],
      patchFamilies: ["synth-pad", "synth-pad", "synth-pad", "vocals", "strings", "synth-pad", "synth-pad", "synth-pad"]
    },
    {
      familyName: "Synth Effects",
      instrumentNames: [
        "FX 1 (rain)",
        "FX 2 (soundtrack)",
        "FX 3 (crystal)",
        "FX 4 (atmosphere)",
        "FX 5 (brightness)",
        "FX 6 (goblins)",
        "FX 7 (echoes)",
        "FX 8 (sci-fi)"
      ],
      patchFamilies: ["synth-pad", "synth-pad", "synth-lead", "synth-pad", "synth-lead", "synth-lead", "synth-pad", "synth-lead"]
    },
    {
      familyName: "Ethnic",
      instrumentNames: ["Sitar", "Banjo", "Shamisen", "Koto", "Kalimba", "Bag pipe", "Fiddle", "Shanai"],
      patchFamilies: ["lead-guitar", "guitar", "guitar", "guitar", "piano", "flute", "violin", "trumpet"]
    },
    {
      familyName: "Percussive",
      instrumentNames: [
        "Tinkle Bell",
        "Agogo",
        "Steel Drums",
        "Woodblock",
        "Taiko Drum",
        "Melodic Tom",
        "Synth Drum",
        "Reverse Cymbal"
      ],
      patchFamilies: ["cymbals", "hand-percussion", "hand-percussion", "hand-percussion", "kick", "snare", "kick", "cymbals"]
    },
    {
      familyName: "Sound Effects",
      instrumentNames: [
        "Guitar Fret Noise",
        "Breath Noise",
        "Seashore",
        "Bird Tweet",
        "Telephone Ring",
        "Helicopter",
        "Applause",
        "Gunshot"
      ],
      patchFamilies: ["guitar", "flute", "synth-pad", "flute", "synth-lead", "synth-lead", "cymbals", "kick"]
    }
  ];
  var GENERAL_MIDI_PROGRAMS = GENERAL_MIDI_FAMILIES.flatMap(
    (family, familyIndex) => family.instrumentNames.map((instrumentName, instrumentIndex) => ({
      programNumber: familyIndex * 8 + instrumentIndex,
      instrumentName,
      familyName: family.familyName,
      patchFamily: family.patchFamilies[instrumentIndex] ?? "piano"
    }))
  );
  var GENERAL_MIDI_PROGRAMS_BY_NUMBER = new Map(
    GENERAL_MIDI_PROGRAMS.map((program) => [program.programNumber, program])
  );
  var GENERAL_MIDI_ROLE_METADATA = {
    lead: { programNumber: 80, instrumentName: "Lead 1 (square)", familyName: "Synth Lead", patchFamily: "synth-lead" },
    harmony: { programNumber: 48, instrumentName: "String Ensemble 1", familyName: "Ensemble", patchFamily: "strings" },
    bass: { programNumber: 33, instrumentName: "Electric Bass (finger)", familyName: "Bass", patchFamily: "bass-guitar" },
    percussion: { programNumber: null, instrumentName: "Standard Drum Kit", familyName: "Percussion Kit", patchFamily: null }
  };
  function resolveGeneralMidiMetadataForRole(role) {
    return GENERAL_MIDI_ROLE_METADATA[role];
  }

  // node_modules/@avioweave/midi-forge/src/music/modes.ts
  var MODE_MIXOLYDIAN = [0, 2, 4, 5, 7, 9, 10];
  var MODE_NATURAL_MINOR = [0, 2, 3, 5, 7, 8, 10];
  var MODE_SUSPENDED_PENTATONIC = [0, 2, 5, 7, 9];
  var MODE_MAJOR_PENTATONIC = [0, 2, 4, 7, 9];
  var MODE_JAGGED_MINOR = [0, 2, 3, 6, 7, 8, 10];
  var MODE_HOLLOW_MINOR = [0, 1, 3, 5, 7, 8, 10];
  var MODE_FORMAL_MAJOR = [0, 2, 4, 5, 7, 9, 11];
  var MODES = {
    mixolydian: MODE_MIXOLYDIAN,
    "natural-minor": MODE_NATURAL_MINOR,
    "suspended-pentatonic": MODE_SUSPENDED_PENTATONIC,
    "major-pentatonic": MODE_MAJOR_PENTATONIC,
    "jagged-minor": MODE_JAGGED_MINOR,
    "hollow-minor": MODE_HOLLOW_MINOR,
    "formal-major": MODE_FORMAL_MAJOR
  };

  // node_modules/@avioweave/midi-forge/src/genres.ts
  var GENRE_PRESETS = {
    "80s": {
      id: "80s",
      label: "80s",
      stationFit: 'Airwaves "80s hits" station',
      modeId: "mixolydian",
      rootHz: 220,
      // A3
      tempoBpm: 126,
      stepPattern: [0, 2, 4, 2, 5, 4, 2, 0],
      rhythmPattern: [1, 1, 0.75, 1.25, 1, 0.75, 1, 1],
      grooveDensity: "busy",
      minDurationMs: 15e4,
      maxDurationMs: 21e4,
      programOverrides: { lead: 81, harmony: 50, bass: 38 }
      // synth lead 2, synth strings 2, synth bass 1
    },
    "lounge-jazz": {
      id: "lounge-jazz",
      label: "Lounge Jazz",
      stationFit: 'Airwaves "hold / lounge jazz" station',
      modeId: "formal-major",
      rootHz: 207.65,
      // G#3
      tempoBpm: 92,
      stepPattern: [0, 4, 2, 5, 4, 2, 1, 0],
      rhythmPattern: [1.25, 0.75, 1, 1.5, 0.75, 1, 1.25, 0.75],
      grooveDensity: "sparse",
      minDurationMs: 15e4,
      maxDurationMs: 24e4,
      programOverrides: { lead: 66, harmony: 0, bass: 32 }
      // tenor sax, acoustic grand, acoustic bass
    },
    aerobics: {
      id: "aerobics",
      label: "Aerobics",
      stationFit: 'Airwaves "aerobics / workout" station',
      modeId: "major-pentatonic",
      rootHz: 261.63,
      // C4
      tempoBpm: 138,
      stepPattern: [0, 2, 4, 5, 4, 2, 4, 5],
      rhythmPattern: [1, 0.5, 1, 0.5, 1, 0.5, 1, 0.5],
      grooveDensity: "busy",
      minDurationMs: 12e4,
      maxDurationMs: 18e4,
      programOverrides: { lead: 80, harmony: 50, bass: 38 }
      // synth lead 1, synth strings 2, synth bass 1
    }
  };
  function resolveGenrePreset(genre) {
    const preset = GENRE_PRESETS[genre];
    if (!preset) {
      throw new Error(
        `Unknown genre "${genre}". Known genres: ${Object.keys(GENRE_PRESETS).join(", ")}`
      );
    }
    return preset;
  }
  function modeScaleFor(genre) {
    return MODES[genre.modeId];
  }

  // node_modules/@avioweave/midi-forge/src/music/motif.ts
  var LEAD_MOTIF_SEED = registerHashLabel("midi-forge-lead-motif");
  var LEAD_MOTIF_PATTERNS = [
    [0, 2, 1, 3],
    [0, 1, 3, 2],
    [0, 2, 4, 2],
    [0, 1, 2, 0],
    [0, 3, 2, 1]
  ];
  function resolveLeadMotif(options) {
    const genreOffset = options.genreId.length * 29;
    const patternIndex = Math.floor(
      hash2DWithSeed(LEAD_MOTIF_SEED, options.seed.a + genreOffset, options.seed.b - genreOffset) * LEAD_MOTIF_PATTERNS.length
    );
    return LEAD_MOTIF_PATTERNS[patternIndex] ?? LEAD_MOTIF_PATTERNS[0];
  }

  // node_modules/@avioweave/midi-forge/src/music/motif-application.ts
  function resolveMotifRoleForSection(sectionId) {
    switch (sectionId) {
      case "a":
        return "full";
      case "a-prime":
        return "variation";
      case "b":
        return "fragment-early";
      case "variation":
        return "fragment-late";
      case "return":
      case "outro":
        return "full";
      default:
        return "none";
    }
  }
  function resolveMotifDegreesForSection(options) {
    if (options.leadMotif.length === 0) {
      return [];
    }
    const role = resolveMotifRoleForSection(options.sectionId);
    switch (role) {
      case "full":
        return options.leadMotif;
      case "variation":
        return options.leadMotif.map(
          (degree) => mod(degree + options.variationTranspositionDegree, options.scaleLength)
        );
      case "fragment-early":
        return options.leadMotif.slice(0, Math.min(3, options.leadMotif.length));
      case "fragment-late":
        return options.leadMotif.slice(Math.max(0, options.leadMotif.length - 3)).map((degree) => mod(degree + options.variationTranspositionDegree, options.scaleLength));
      default:
        return [];
    }
  }
  function resolveMotifTranspositionDegree(harmonicPlan, scaleLength) {
    if (harmonicPlan.length === 0 || scaleLength <= 1) {
      return 1;
    }
    const counts = /* @__PURE__ */ new Map();
    for (const entry of harmonicPlan) {
      const degree = mod(entry.degreeIndex, scaleLength);
      if (degree === 0) continue;
      counts.set(degree, (counts.get(degree) ?? 0) + 1);
    }
    if (counts.size === 0) {
      return 1;
    }
    let bestDegree = 1;
    let bestCount = -1;
    for (const [degree, count] of counts) {
      if (count > bestCount || count === bestCount && degree < bestDegree) {
        bestDegree = degree;
        bestCount = count;
      }
    }
    return bestDegree;
  }
  function resolveSectionIdAtMs(sections, ms2) {
    for (const section of sections) {
      if (ms2 >= section.startMs && ms2 < section.startMs + section.durationMs) {
        return section.id;
      }
    }
    return sections[sections.length - 1]?.id ?? "outro";
  }
  function mod(value, divisor) {
    if (divisor <= 0) {
      return value;
    }
    return (value % divisor + divisor) % divisor;
  }

  // node_modules/@avioweave/midi-forge/src/generator.ts
  var MOOD_SEED = registerHashLabel("midi-forge-mood-tempo");
  var EMBELLISH_SEED = registerHashLabel("midi-forge-melody-embellish");
  var OCTAVE_BOOST_SEED = registerHashLabel("midi-forge-octave-boost");
  var DURATION_SEED = registerHashLabel("midi-forge-song-duration");
  var MOOD_TEMPO_MULTIPLIER = {
    bright: 1.04,
    mellow: 0.88,
    tense: 1.12
  };
  var MOOD_VOLUME_MULTIPLIER = {
    bright: 1,
    mellow: 0.82,
    tense: 1.06
  };
  function roundToNearestThousand(value) {
    return Math.max(1e3, Math.round(value / 1e3) * 1e3);
  }
  function selectInstrumentRole(stepIndex) {
    const phase = (stepIndex % 8 + 8) % 8;
    if (phase === 0 || phase === 4) return "bass";
    if (phase === 1 || phase === 5) return "harmony";
    if (phase === 2 || phase === 6) return "lead";
    return "percussion";
  }
  function resolveSongDurationMs(preset, seed, override) {
    if (override !== void 0) {
      return roundToNearestThousand(override);
    }
    const signal = hash2DWithSeed(
      DURATION_SEED,
      seed.a + preset.id.length * 17,
      seed.b - preset.id.length * 13
    );
    const value = preset.minDurationMs + (preset.maxDurationMs - preset.minDurationMs) * signal;
    return roundToNearestThousand(value);
  }
  function buildSections(durationMs) {
    const introMs = Math.round(durationMs * 0.08);
    const outroMs = Math.round(durationMs * 0.07);
    const returnMs = Math.round(durationMs * 0.07);
    const bodyMs = durationMs - introMs - outroMs - returnMs;
    const aMs = Math.round(bodyMs * 0.25);
    const aPrimeMs = Math.round(bodyMs * 0.25);
    const bMs = Math.round(bodyMs * 0.25);
    const variationMs = bodyMs - aMs - aPrimeMs - bMs;
    let cursor = 0;
    const sections = [];
    const push = (id, label, length) => {
      sections.push({ id, label, startMs: cursor, durationMs: length });
      cursor += length;
    };
    push("intro", "Intro", introMs);
    push("a", "A", aMs);
    push("a-prime", "A'", aPrimeMs);
    push("b", "B", bMs);
    push("variation", "Variation", variationMs);
    push("return", "Return", returnMs);
    push("outro", "Outro", outroMs);
    return sections;
  }
  function generateSong(options) {
    const seed = deriveSeed(options.seed);
    const preset = resolveGenrePreset(options.genre);
    const mood = options.mood ?? "bright";
    const scale = modeScaleFor(preset);
    const rootMidiNote = resolveRootMidiNote(preset.rootHz);
    const scaleMap = createScaleMap({ rootMidiNote, scale });
    const durationMs = resolveSongDurationMs(preset, seed, options.lengthMs);
    const tempoMultiplier = MOOD_TEMPO_MULTIPLIER[mood];
    const volumeMultiplier = MOOD_VOLUME_MULTIPLIER[mood];
    const tempoBpm = Math.round(preset.tempoBpm * tempoMultiplier);
    const harmonicTheme = {
      id: preset.id,
      scale,
      stepPattern: preset.stepPattern
    };
    const rhythmTheme = { noteDurationMs: 6e4 / preset.tempoBpm, rhythmPattern: preset.rhythmPattern };
    const sections = buildSections(durationMs);
    const leadMotif = resolveLeadMotif({ genreId: preset.id, seed });
    const harmonicPlan = resolveHarmonicPlan(harmonicTheme, seed);
    const variationTranspositionDegree = resolveMotifTranspositionDegree(harmonicPlan, scale.length);
    const notes = [];
    let elapsedMs = 0;
    let stepIndex = 0;
    let phraseCount = 0;
    let lastPhraseStep = -1;
    let leadMotifIndexInPhrase = 0;
    let lastSectionId = null;
    while (elapsedMs < durationMs) {
      const rhythmStep = resolveRhythmicGridStep({
        theme: rhythmTheme,
        stepIndex,
        tempoMultiplier
      });
      const phraseStep = resolvePhraseStep({
        themeStepCount: preset.stepPattern.length,
        stepIndex
      });
      if (phraseStep < lastPhraseStep) {
        phraseCount += 1;
        leadMotifIndexInPhrase = 0;
      }
      lastPhraseStep = phraseStep;
      const cadence = resolvePhraseCadence({
        themeStepCount: preset.stepPattern.length,
        stepIndex
      });
      const harmonicEntry = resolveHarmonicPlanEntryAtStep(harmonicTheme, stepIndex, seed);
      const role = selectInstrumentRole(stepIndex);
      const startMs = Math.round(elapsedMs);
      const sectionId = resolveSectionIdAtMs(sections, startMs);
      if (sectionId !== lastSectionId) {
        leadMotifIndexInPhrase = 0;
        lastSectionId = sectionId;
      }
      if (role === "percussion") {
        const hitCount = createPercussionNotes({
          grooveDensity: preset.grooveDensity,
          stepIndex,
          phraseStep,
          cadence,
          chordChange: harmonicEntry.startStepIndex === stepIndex,
          startMs,
          stepDurationMs: rhythmStep.stepDurationMs,
          rootMidiNote,
          baseInstrumentId: `${preset.id}:percussion`,
          baseVolume: 0.55 * volumeMultiplier,
          seed
        });
        for (const hitNote of hitCount) {
          notes.push(toGeneratedNote(hitNote));
        }
      } else {
        let isMotifNote = false;
        let isMotifSectionFiller = false;
        let motifDegrees = [];
        if (role === "lead") {
          motifDegrees = resolveMotifDegreesForSection({
            sectionId,
            leadMotif,
            variationTranspositionDegree,
            scaleLength: scale.length
          });
          if (leadMotifIndexInPhrase < motifDegrees.length) {
            isMotifNote = true;
          } else if (motifDegrees.length > 0) {
            isMotifSectionFiller = true;
          }
        }
        const degreeOffset = resolveMelodyDegreeOffset({
          preset,
          role,
          stepIndex,
          harmonicDegreeIndex: harmonicEntry.degreeIndex,
          seed,
          scaleLength: scale.length,
          motifDegrees,
          leadMotifIndexInPhrase
        });
        if (role === "lead" && isMotifNote) {
          leadMotifIndexInPhrase += 1;
        }
        const midiNote = clampMidiNote(
          resolveScaleDegreeMidiNote({ scaleMap, degreeIndex: degreeOffset }) + roleOctaveShift(role) + resolveOctaveBoost({ role, cadence, seed, stepIndex, isMotifNote })
        );
        const velocity = resolveVelocity({
          role,
          cadence,
          volumeMultiplier,
          isMotifNote,
          isMotifSectionFiller
        });
        const durationMs2 = Math.round(
          rhythmStep.stepDurationMs * roleDurationRatio(role)
        );
        notes.push({
          role,
          midiNote,
          velocity,
          startMs,
          durationMs: Math.max(60, durationMs2),
          programNumber: resolveProgramNumber(preset, role)
        });
      }
      elapsedMs += rhythmStep.stepDurationMs;
      stepIndex += 1;
    }
    return {
      seed,
      seedInput: options.seed,
      genre: options.genre,
      mood,
      tempoBpm,
      durationMs,
      rootMidiNote,
      phraseCount: Math.max(1, phraseCount),
      sections,
      notes
    };
  }
  function toGeneratedNote(perc) {
    return {
      role: "percussion",
      midiNote: perc.midiNote,
      velocity: perc.velocity,
      startMs: perc.startMs,
      durationMs: perc.durationMs,
      programNumber: null
    };
  }
  function resolveMelodyDegreeOffset(options) {
    const patternIndex = (options.stepIndex % options.preset.stepPattern.length + options.preset.stepPattern.length) % options.preset.stepPattern.length;
    const contourDegree = options.preset.stepPattern[patternIndex] ?? 0;
    if (options.role === "bass") {
      return options.harmonicDegreeIndex - 7;
    }
    if (options.role === "harmony") {
      return options.harmonicDegreeIndex + 2;
    }
    const motifDegree = options.motifDegrees[options.leadMotifIndexInPhrase];
    if (motifDegree !== void 0) {
      return motifDegree + options.scaleLength;
    }
    const embellishSignal = hash2DWithSeed(
      EMBELLISH_SEED,
      options.seed.a + options.stepIndex * 11,
      options.seed.b - options.stepIndex * 7
    );
    const embellishment = embellishSignal > 0.82 ? 1 : embellishSignal < 0.12 ? -1 : 0;
    return contourDegree + options.harmonicDegreeIndex + embellishment;
  }
  function resolveOctaveBoost(options) {
    if (options.role !== "lead" || options.cadence !== "question" || options.isMotifNote) {
      return 0;
    }
    const signal = hash2DWithSeed(
      OCTAVE_BOOST_SEED,
      options.seed.a + options.stepIndex,
      options.seed.b
    );
    return signal > 0.92 ? 12 : 0;
  }
  function roleOctaveShift(role) {
    switch (role) {
      case "bass":
        return -12;
      case "harmony":
        return -12;
      default:
        return 0;
    }
  }
  function roleDurationRatio(role) {
    switch (role) {
      case "bass":
        return 1.08;
      case "harmony":
        return 1.18;
      default:
        return 0.92;
    }
  }
  function resolveVelocity(options) {
    const base = options.role === "lead" ? 100 : options.role === "bass" ? 92 : 78;
    const cadenceBoost = options.cadence === "answer" ? 1.08 : options.cadence === "question" ? 1.02 : 1;
    const motifBonus = options.isMotifNote ? 8 : options.isMotifSectionFiller ? -4 : 0;
    return Math.max(
      1,
      Math.min(127, Math.round(base * cadenceBoost * options.volumeMultiplier) + motifBonus)
    );
  }
  function resolveProgramNumber(preset, role) {
    const override = preset.programOverrides[role];
    if (override !== void 0) return override;
    return resolveGeneralMidiMetadataForRole(role).programNumber;
  }
  function clampMidiNote(midiNote) {
    return Math.max(0, Math.min(127, Math.round(midiNote)));
  }

  // node_modules/@avioweave/midi-forge/src/midi-export.ts
  var TICKS_PER_QUARTER_NOTE = 480;
  var PERCUSSION_CHANNEL = 9;
  function writeVariableLengthQuantity(value) {
    let buffer = value & 127;
    const bytes = [];
    let remaining = value >> 7;
    while (remaining > 0) {
      buffer <<= 8;
      buffer |= remaining & 127 | 128;
      remaining >>= 7;
    }
    while (true) {
      bytes.push(buffer & 255);
      if (buffer & 128) {
        buffer >>= 8;
      } else {
        break;
      }
    }
    return bytes;
  }
  function uint32Bytes(value) {
    return [value >>> 24 & 255, value >>> 16 & 255, value >>> 8 & 255, value & 255];
  }
  function uint16Bytes(value) {
    return [value >>> 8 & 255, value & 255];
  }
  function msToTicks(ms2, tempoBpm) {
    const quarterNoteMs = 6e4 / tempoBpm;
    return Math.round(ms2 / quarterNoteMs * TICKS_PER_QUARTER_NOTE);
  }
  function buildTrackChunk(events, trackName) {
    const sorted = [...events].sort(
      (left, right) => left.tick !== right.tick ? left.tick - right.tick : left.order - right.order
    );
    const body = [];
    const nameBytes = Array.from(trackName).map((char) => char.charCodeAt(0));
    body.push(...writeVariableLengthQuantity(0), 255, 3, ...writeVariableLengthQuantity(nameBytes.length), ...nameBytes);
    let previousTick = 0;
    for (const event of sorted) {
      const delta = Math.max(0, event.tick - previousTick);
      body.push(...writeVariableLengthQuantity(delta), ...event.bytes);
      previousTick = event.tick;
    }
    body.push(0, 255, 47, 0);
    return [
      77,
      84,
      114,
      107,
      // "MTrk"
      ...uint32Bytes(body.length),
      ...body
    ];
  }
  var ROLE_CHANNEL = {
    lead: 0,
    harmony: 1,
    bass: 2,
    percussion: PERCUSSION_CHANNEL
  };
  function songToMidiBytes(song) {
    const roles = ["lead", "harmony", "bass", "percussion"];
    const tracksByRole = new Map(
      roles.map((role) => [role, []])
    );
    const programsSetByRole = /* @__PURE__ */ new Set();
    for (const note of song.notes) {
      const events = tracksByRole.get(note.role);
      const channel = ROLE_CHANNEL[note.role];
      const startTick = msToTicks(note.startMs, song.tempoBpm);
      const endTick = msToTicks(note.startMs + note.durationMs, song.tempoBpm);
      if (note.programNumber !== null && !programsSetByRole.has(note.role)) {
        events.push({ tick: 0, order: -1, bytes: [192 | channel, note.programNumber] });
        programsSetByRole.add(note.role);
      }
      events.push({ tick: startTick, order: 0, bytes: [144 | channel, note.midiNote, note.velocity] });
      events.push({ tick: Math.max(startTick + 1, endTick), order: 1, bytes: [128 | channel, note.midiNote, 0] });
    }
    const tempoMicrosPerQuarter = Math.round(6e7 / song.tempoBpm);
    const tempoTrack = buildTrackChunk(
      [
        {
          tick: 0,
          order: -2,
          bytes: [
            255,
            81,
            3,
            tempoMicrosPerQuarter >>> 16 & 255,
            tempoMicrosPerQuarter >>> 8 & 255,
            tempoMicrosPerQuarter & 255
          ]
        }
      ],
      `${song.genre} (${song.mood}) - tempo`
    );
    const roleTracks = roles.map(
      (role) => buildTrackChunk(tracksByRole.get(role) ?? [], `${song.genre}:${role}`)
    );
    const headerChunk = [
      77,
      84,
      104,
      100,
      // "MThd"
      ...uint32Bytes(6),
      ...uint16Bytes(1),
      // format 1
      ...uint16Bytes(1 + roleTracks.length),
      ...uint16Bytes(TICKS_PER_QUARTER_NOTE)
    ];
    return new Uint8Array([...headerChunk, ...tempoTrack, ...roleTracks.flat()]);
  }

  // docs-src/families/piano.ts
  function log(message) {
    const pane = document.getElementById("log");
    pane.textContent += message + "\n";
    pane.scrollTop = pane.scrollHeight;
    console.log("[piano family demo]", message);
  }
  var sharedAudioContext = null;
  function watchContext(ctx) {
    const pane = document.getElementById("piano-diagnostics");
    if (!pane || pane.dataset.watching) return;
    pane.dataset.watching = "1";
    const t0 = performance.now();
    const note = (msg) => {
      const line = `[diag +${((performance.now() - t0) / 1e3).toFixed(2)}s] ${msg}`;
      console.log(line);
      pane.textContent += line + "\n";
      pane.scrollTop = pane.scrollHeight;
    };
    note(`AudioContext created, initial state=${ctx.state}, sampleRate=${ctx.sampleRate}`);
    ctx.addEventListener("statechange", () => note(`AudioContext state changed -> ${ctx.state} (ctx.currentTime=${ctx.currentTime.toFixed(3)})`));
    let lastState = ctx.state;
    setInterval(() => {
      if (ctx.state !== lastState) {
        note(`(poll) state drifted ${lastState} -> ${ctx.state} without a statechange event firing`);
        lastState = ctx.state;
      }
      const live = document.getElementById("piano-diagnostics-live");
      if (live) live.textContent = `AudioContext: state=${ctx.state}  currentTime=${ctx.currentTime.toFixed(2)}s  wallClock=+${((performance.now() - t0) / 1e3).toFixed(1)}s`;
    }, 200);
  }
  function getAudioContext() {
    if (!sharedAudioContext) {
      sharedAudioContext = new AudioContext();
      watchContext(sharedAudioContext);
    }
    return sharedAudioContext;
  }
  var activeScheduler = null;
  function makeNoteEvent(overrides) {
    return {
      trackIndex: 0,
      channel: 0,
      note: 60,
      velocity: 100,
      program: 0,
      bankMsb: 0,
      bankLsb: 0,
      dataEntryMsb: 0,
      channelVolume: 100,
      expression: 127,
      pan: 64,
      sostenuto: 0,
      softPedal: 0,
      resonance: 64,
      releaseTime: 64,
      attackTime: 64,
      brightness: 64,
      reverbSend: 0,
      tremoloDepth: 0,
      chorusSend: 0,
      celesteDepth: 0,
      modulation: 0,
      nrpnLsb: 0,
      nrpnMsb: 0,
      rpnLsb: 127,
      rpnMsb: 127,
      pitchBendSensitivity: 2,
      pitchBendValue: 8192,
      fineTuneSemitones: 0,
      coarseTuneSemitones: 0,
      start: 0,
      duration: 0.8,
      ...overrides
    };
  }
  function makeSong(events, infoEvents = [], duration = 8) {
    return {
      format: 1,
      trackCount: 1,
      division: 480,
      duration,
      trackSummaries: [],
      textMetadata: { copyright: [], text: [], instrument: [] },
      tempoMap: [],
      events,
      infoEvents
    };
  }
  function resumeWithTimeout(ctx, timeoutMs = 400) {
    if (ctx.state === "running") return Promise.resolve();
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
        if (ctx.state === "running" || performance.now() - start > timeoutMs) {
          done();
          return;
        }
        setTimeout(poll, 25);
      };
      poll();
    });
  }
  async function playSong(song, label, trackSoundMap = {}) {
    const ctx = getAudioContext();
    await resumeWithTimeout(ctx);
    activeScheduler?.stop();
    log(`--- Playing: ${label} ---`);
    const scheduler = startSongScheduler(ctx, song, {
      profile: "gm",
      trackSoundMap,
      onEnded: () => log(`  finished: ${label}`)
    });
    activeScheduler = scheduler;
    const pianoVoiceCount = scheduler.getActiveVoices().filter((v) => v.pianoVoice).length;
    log(
      `  scheduling ${scheduler.totalNoteCount} voice(s) just-in-time: ${scheduler.getScheduledNoteCount()} queued for the first few seconds (${pianoVoiceCount} through the additive piano-timbre voice), the rest as playback reaches them.`
    );
  }
  async function playPedalComparison(pedalDown) {
    try {
      const event = makeNoteEvent({ program: 0, note: 48, velocity: 100, start: 0, duration: 0.5 });
      const infoEvents = pedalDown ? [{ type: "controlChange", trackIndex: 0, start: 0, channel: 0, controller: 64, value: 127 }] : [];
      const song = makeSong([event], infoEvents, 9);
      await playSong(song, pedalDown ? "Sustain pedal DOWN (note rings past note-off)" : "Sustain pedal UP (note damps at note-off)");
    } catch (error) {
      log(`ERROR: ${error.message}`);
    }
  }
  async function playVelocityComparison(hard) {
    try {
      const event = makeNoteEvent({ program: 0, note: 60, velocity: hard ? 125 : 25, start: 0, duration: 1.2 });
      const song = makeSong([event], [], 4);
      await playSong(song, hard ? "Hard strike (velocity 125) \u2014 brighter, more upper-partial energy" : "Soft strike (velocity 25) \u2014 duller");
    } catch (error) {
      log(`ERROR: ${error.message}`);
    }
  }
  async function playRegisterComparison(register) {
    try {
      const note = register === "bass" ? 33 : 96;
      const event = makeNoteEvent({ program: 0, note, velocity: 100, start: 0, duration: 1 });
      const song = makeSong([event], [], 9);
      const profile = getPianoRegisterProfile(note);
      await playSong(
        song,
        `${register === "bass" ? "Bass" : "Treble"} register (note ${note}) \u2014 B=${profile.inharmonicityCoefficient}, decay=${profile.naturalDecaySeconds}s`
      );
    } catch (error) {
      log(`ERROR: ${error.message}`);
    }
  }
  async function playRealSong(path, label, oscillatorOnly) {
    const ctx = getAudioContext();
    const resumePromise = ctx.resume();
    try {
      log(`Fetching ${path} ...`);
      const response = await fetch(path);
      const bytes = new Uint8Array(await response.arrayBuffer());
      const song = parseMidiFile(bytes);
      log(`  parsed ${song.events.length} notes, duration ${song.duration.toFixed(1)}s.`);
      const trackSoundMap = {};
      if (oscillatorOnly) {
        for (const track of song.trackSummaries) trackSoundMap[track.index] = "wave:sine";
      }
      resumePromise.catch(() => {
      });
      await playSong(song, `${label}${oscillatorOnly ? " [OLD: flat oscillator, forced]" : " [NEW: additive piano timbre]"}`, trackSoundMap);
    } catch (error) {
      log(`ERROR loading/playing ${path}: ${error.message}`);
      console.error(error);
    }
  }
  function wireButton(id, handler) {
    const button = document.getElementById(id);
    if (!button) return;
    button.addEventListener("click", () => void handler());
  }
  function initPianoFamilyDemo() {
    wireButton("btn-piano-pedal-down", () => playPedalComparison(true));
    wireButton("btn-piano-pedal-up", () => playPedalComparison(false));
    wireButton("btn-piano-velocity-soft", () => playVelocityComparison(false));
    wireButton("btn-piano-velocity-hard", () => playVelocityComparison(true));
    wireButton("btn-piano-register-bass", () => playRegisterComparison("bass"));
    wireButton("btn-piano-register-treble", () => playRegisterComparison("treble"));
    wireButton(
      "btn-piano-song-old",
      () => playRealSong("./assets/evening-star-march.mid", "Evening Star March (full piece)", true)
    );
    wireButton(
      "btn-piano-song-new",
      () => playRealSong("./assets/evening-star-march.mid", "Evening Star March (full piece)", false)
    );
    wireButton(
      "btn-polka-song-old",
      () => playRealSong("./assets/el-dorado-polka.mid", "El Dorado Polka (full piece)", true)
    );
    wireButton(
      "btn-polka-song-new",
      () => playRealSong("./assets/el-dorado-polka.mid", "El Dorado Polka (full piece)", false)
    );
  }

  // docs-src/families/piano-charts.ts
  var SVG_NS = "http://www.w3.org/2000/svg";
  function svgEl(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
    return el;
  }
  function renderInharmonicityChart(container) {
    const width = 640;
    const height = 280;
    const margin = { top: 20, right: 200, bottom: 36, left: 56 };
    const plotW = width - margin.left - margin.right;
    const plotH = height - margin.top - margin.bottom;
    const fundamentalHz = 110;
    const maxPartial = 12;
    const registers = [
      { label: "Bass (note 33)", note: 33, color: "#ff6b6b" },
      { label: "Mid (note 60)", note: 60, color: "#ffd93d" },
      { label: "Treble (note 96)", note: 96, color: "#6bcBef" }
    ];
    let maxDeviationPercent = 0;
    const series = registers.map((register) => {
      const profile = getPianoRegisterProfile(register.note);
      const points = [];
      for (let n = 1; n <= maxPartial; n += 1) {
        const idealHz = n * fundamentalHz;
        const stretchedHz = stretchedPartialFrequencyHz(fundamentalHz, n, profile.inharmonicityCoefficient);
        const deviationPercent = (stretchedHz - idealHz) / idealHz * 100;
        points.push({ n, deviationPercent });
        maxDeviationPercent = Math.max(maxDeviationPercent, deviationPercent);
      }
      return { ...register, profile, points };
    });
    const svg = svgEl("svg", { width, height, viewBox: `0 0 ${width} ${height}`, role: "img" });
    svg.setAttribute("aria-label", "Stretched piano partials vs. ideal harmonic series, by register");
    const x2 = (n) => margin.left + (n - 1) / (maxPartial - 1) * plotW;
    const y = (deviationPercent) => margin.top + plotH - deviationPercent / (maxDeviationPercent * 1.1) * plotH;
    svg.appendChild(svgEl("line", { x1: margin.left, y1: margin.top, x2: margin.left, y2: margin.top + plotH, stroke: "#555" }));
    svg.appendChild(svgEl("line", { x1: margin.left, y1: margin.top + plotH, x2: margin.left + plotW, y2: margin.top + plotH, stroke: "#555" }));
    svg.appendChild(
      svgEl("line", { x1: margin.left, y1: y(0), x2: margin.left + plotW, y2: y(0), stroke: "#888", "stroke-dasharray": "4,3" })
    );
    const zeroLabel = svgEl("text", { x: margin.left + plotW + 6, y: y(0) + 4, fill: "#888", "font-size": 11 });
    zeroLabel.textContent = "ideal (0%)";
    svg.appendChild(zeroLabel);
    for (const { label, points, color } of series) {
      const path = points.map((p, i2) => `${i2 === 0 ? "M" : "L"} ${x2(p.n).toFixed(1)} ${y(p.deviationPercent).toFixed(1)}`).join(" ");
      svg.appendChild(svgEl("path", { d: path, fill: "none", stroke: color, "stroke-width": 2 }));
      for (const p of points) {
        svg.appendChild(svgEl("circle", { cx: x2(p.n), cy: y(p.deviationPercent), r: 2.5, fill: color }));
      }
    }
    series.forEach(({ label, color, profile }, i2) => {
      const ly = margin.top + i2 * 20;
      svg.appendChild(svgEl("rect", { x: margin.left + plotW + 10, y: ly - 9, width: 10, height: 10, fill: color }));
      const text = svgEl("text", { x: margin.left + plotW + 24, y: ly, fill: "#ccc", "font-size": 11 });
      text.textContent = `${label} (B=${profile.inharmonicityCoefficient})`;
      svg.appendChild(text);
    });
    const xLabel = svgEl("text", { x: margin.left + plotW / 2, y: height - 6, fill: "#aaa", "font-size": 12, "text-anchor": "middle" });
    xLabel.textContent = "Partial number (n)";
    svg.appendChild(xLabel);
    const yLabel = svgEl("text", {
      x: 14,
      y: margin.top + plotH / 2,
      fill: "#aaa",
      "font-size": 12,
      "text-anchor": "middle",
      transform: `rotate(-90 14 ${margin.top + plotH / 2})`
    });
    yLabel.textContent = "% sharp of ideal n*f0";
    svg.appendChild(yLabel);
    container.replaceChildren(svg);
  }
  function renderVelocityRolloffChart(container) {
    const width = 640;
    const height = 260;
    const margin = { top: 20, right: 170, bottom: 36, left: 56 };
    const plotW = width - margin.left - margin.right;
    const plotH = height - margin.top - margin.bottom;
    const velocities = Array.from({ length: 128 }, (_, v) => v);
    const brightness = velocities.map((v) => velocityToBrightness(v));
    const upperPartialWeight = brightness.map((b) => 0.4 + 0.6 * b);
    const svg = svgEl("svg", { width, height, viewBox: `0 0 ${width} ${height}`, role: "img" });
    svg.setAttribute("aria-label", "Velocity-driven brightness and upper-partial gain weighting");
    const x2 = (v) => margin.left + v / 127 * plotW;
    const y = (value) => margin.top + plotH - value * plotH;
    svg.appendChild(svgEl("line", { x1: margin.left, y1: margin.top, x2: margin.left, y2: margin.top + plotH, stroke: "#555" }));
    svg.appendChild(svgEl("line", { x1: margin.left, y1: margin.top + plotH, x2: margin.left + plotW, y2: margin.top + plotH, stroke: "#555" }));
    const brightnessPath = velocities.map((v, i2) => `${i2 === 0 ? "M" : "L"} ${x2(v).toFixed(1)} ${y(brightness[i2]).toFixed(1)}`).join(" ");
    svg.appendChild(svgEl("path", { d: brightnessPath, fill: "none", stroke: "#6bcbef", "stroke-width": 2 }));
    const weightPath = velocities.map((v, i2) => `${i2 === 0 ? "M" : "L"} ${x2(v).toFixed(1)} ${y(upperPartialWeight[i2]).toFixed(1)}`).join(" ");
    svg.appendChild(svgEl("path", { d: weightPath, fill: "none", stroke: "#ffd93d", "stroke-width": 2 }));
    const legendEntries = [
      { label: "brightness(velocity)", color: "#6bcbef" },
      { label: "upper-partial gain weight", color: "#ffd93d" }
    ];
    legendEntries.forEach(({ label, color }, i2) => {
      const ly = margin.top + i2 * 20;
      svg.appendChild(svgEl("rect", { x: margin.left + plotW + 10, y: ly - 9, width: 10, height: 10, fill: color }));
      const text = svgEl("text", { x: margin.left + plotW + 24, y: ly, fill: "#ccc", "font-size": 11 });
      text.textContent = label;
      svg.appendChild(text);
    });
    const xLabel = svgEl("text", { x: margin.left + plotW / 2, y: height - 6, fill: "#aaa", "font-size": 12, "text-anchor": "middle" });
    xLabel.textContent = "MIDI velocity (0-127)";
    svg.appendChild(xLabel);
    container.replaceChildren(svg);
  }
  function initPianoFamilyCharts() {
    const inharmonicityContainer = document.getElementById("chart-inharmonicity");
    const velocityContainer = document.getElementById("chart-velocity");
    if (inharmonicityContainer) renderInharmonicityChart(inharmonicityContainer);
    if (velocityContainer) renderVelocityRolloffChart(velocityContainer);
  }

  // node_modules/marked/lib/marked.esm.js
  function we() {
    return { async: false, breaks: false, extensions: null, gfm: true, hooks: null, pedantic: false, renderer: null, silent: false, tokenizer: null, walkTokens: null };
  }
  var W = we();
  function ht(i2) {
    W = i2;
  }
  var Pe = { exec: () => null };
  function me(i2) {
    let e = [];
    return (n) => {
      let t = Math.max(0, Math.min(3, n - 1)), r = e[t];
      return r || (r = i2(t), e[t] = r), r;
    };
  }
  var Kt = /(^|[^\[])\^/g;
  function x(i2, e = "") {
    let n = typeof i2 == "string" ? i2 : i2.source, t = { replace: (r, s) => {
      let o = typeof s == "string" ? s : s.source;
      return o = o.replace(Kt, "$1"), n = n.replace(r, o), t;
    }, getRegex: () => new RegExp(n, e) };
    return t;
  }
  var gt = ((i2 = "") => {
    try {
      return !!new RegExp("(?<=1)(?<!1)" + i2);
    } catch {
      return false;
    }
  })();
  var Xt = /(?!-[ \t])(?:\|[ \t]*)?:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*(?:\|[ \t]*)?/;
  var Vt = x(/^ *([^\n ][^\n]*)\n {0,3}(delimiter)/).replace("delimiter", Xt).getRegex();
  var ft = /\[[\t\fxX\p{Z}]\]/u;
  var Yt = { codeRemoveIndent: /^(?: {0,3}\t| {1,4})/gm, codeTrailingBlankLine: /\n[ \t]+$/, listInterruptsParagraph: /^ {0,3}(?:[*+-]|0{0,8}1[.)])[ \t]+[^ \t\n]/, indentCodeCompensation: /^( {1,3})(?:`{3}|~{3})/, beginningSpace: /^[ \t]{1,3}/, endingHash: /#$/, startingSpaceChar: /^ /, endingSpaceChar: / $/, endingSpaceTabChar: /[ \t]$/, nonSpaceChar: /[^ ]/, newLineCharGlobal: /\n/g, tabCharGlobal: /\t/g, leadingSpaceTab: /^[ \t]+/, leadingSpaceTabGlobal: /^[ \t]+/gm, multipleSpaceGlobal: /\s+/g, multipleSpaceTabGlobal: /[ \t\r\n]+/g, blankLine: /^[ \t]*$/, doubleBlankLine: /\n[ \t]*\n[ \t]*$/, textIndentedContinuation: /^(?:\n(?: {4}| {0,3}\t)[ \t]*[^ \t\n][^\n]*)+/, blockquoteStart: /^ {0,3}>/, blockquoteSetextReplace: /\n {0,3}((?:=+|-+)[ \t]*)(?=\n|$)/g, blockquoteSetextReplace2: /^ {0,3}>[ \t]?/gm, blockquoteMarkerWhitespace: /^( {0,3}>)(\t[ \t]*)/gm, blockquoteFenceOpen: /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/, blockquoteFenceClose: /^ {0,3}(`{3,}|~{3,})[ \t]*$/, blockquoteListItemStart: /^ {0,3}(?:[*+-]|\d{1,9}[.)])(?:[ \t]|$)/, nestedBlockMarker: /^ {0,3}(?:(?:[*+-]|\d{1,9}[.)])(?: |$)|> ?)/, onlyMarkers: /^[-*+>\d.) \t]*[-*+>.)][ \t]*$/, listSetextUnderline: /^ {0,3}(?:=+|-+)[ \t]*$/, setextContinuationIndent: /\n[ \t]+/g, listReplaceNesting: /^ {1,4}(?=( {4})*[^ ])/g, listIsTask: x(/^marker[ \t]+\S/, "u").replace("marker", ft).getRegex(), listReplaceTask: x(/^marker[ \t]+/, "u").replace("marker", ft).getRegex(), listTaskCheckbox: ft, anyLine: /\n.*\n/, hrefBrackets: /^<([^\n]*)>$/, tableHeader: x(/^header(?:\n|$)/).replace("header", Vt).getRegex(), tableDelimiter: /[:|]/, tableDelimiterRow: x(/^(?=[- \t]*[:|])[ \t]*delimiter$/).replace("delimiter", Xt).getRegex(), tableContent: /[^ \t\r\n]/, tableRowBlankLine: /\n[ \t]*$/, tableAlignChars: /^\||\|[ \t]*$/g, tableAlignRight: /^[ \t]*-+:[ \t]*$/, tableAlignCenter: /^[ \t]*:-+:[ \t]*$/, tableAlignLeft: /^[ \t]*:-+[ \t]*$/, startATag: /^<a /i, endATag: /^<\/a>/i, startPreScriptTag: /^<(pre|code|kbd|script)(\s|>)/i, endPreScriptTag: /^<\/(pre|code|kbd|script)(\s|>)/i, startAngleBracket: /^</, endAngleBracket: />$/, pedanticHrefTitle: /^([^'"]*[^\s])\s+(['"])(.*)\2/, unicodeAlphaNumeric: /[\p{L}\p{N}\p{M}\p{Cf}]/u, backtickRunOrEscape: /`+|\\([\p{P}\p{S}])/gu, numericCharacterReference: /&#(?:(\d{1,7})|[Xx]([A-Fa-f0-9]{1,6}));/, numericCharacterReferenceOrAmpersand: /&#(?:(\d{1,7})|[Xx]([A-Fa-f0-9]{1,6}));|&(?!(#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/g, escapeTest: /[&<>"']/, escapeReplace: /[&<>"']/g, escapeTestNoEncode: /[<>"']|&(?!(#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/, escapeReplaceNoEncode: /[<>"']|&(?!(#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/g, caret: Kt, percentDecode: /%25/g, unchangedUrl: /^[\w\-.!~*'();/?:@&=+$,#%]*$/, findPipe: /\|/g, splitPipe: / \|/, slashPipe: /\\\|/g, carriageReturn: /\r\n|\r/g, spaceLine: /^ +$/gm, notSpaceStart: /^\S*/, endingNewline: /\n$/, listItemRegex: (i2) => new RegExp(`^( {0,3}${i2})((?:[	 ][^\\n]*)?(?:\\n|$))`), nextBulletRegex: me((i2) => new RegExp(`^ {0,${i2}}(?:[*+-]|\\d{1,9}[.)])((?:[ 	][^\\n]*)?(?:\\n|$))`)), hrRegex: me((i2) => new RegExp(`^ {0,${i2}}((?:-[ 	]*){3,}|(?:_[ 	]*){3,}|(?:\\*[ 	]*){3,})(?:\\n+|$)`)), fencesBeginRegex: me((i2) => new RegExp(`^ {0,${i2}}(?:\`{3,}(?=[^\`\\n]*(?:\\n|$))|~~~)`)), headingBeginRegex: me((i2) => new RegExp(`^ {0,${i2}}#{1,6}(?:[ \\t\\n]|$)`)), pedanticHeadingBeginRegex: me((i2) => new RegExp(`^ {0,${i2}}#`)), htmlBeginRegex: me((i2) => new RegExp(`^ {0,${i2}}(?:</?(?:${mt})(?:[ \\t]+|\\n|$|/?>)|<(?:(?:script|pre|style|textarea)(?:[\\s>]|$)|!--)|<\\?|<![A-Za-z]|<!\\[CDATA\\[)`, "i")), blockquoteBeginRegex: me((i2) => new RegExp(`^ {0,${i2}}>`)), nestedContainerMarkers: /^(?: {0,3}(?:(?:[*+-]|\d{1,9}[.)])[ \t]+|>[ \t]?))+/, nestedListMarkerSpace: /^([*+-]|\d{1,9}[.)])[ \t]+/, listTextInterrupt: /^(?:[><]|#{1,6}(?:[ \t]|$)|```|~~~|(?:[*+-]|\d{1,9}[.)])(?:[ \t]|$)|(?:=+|-+)[ \t]*$|(?:[-*_][ \t]*){3,}$)|\|/, orderedListText: /^ {0,3}\d{1,9}[.)][ \t]+[^ \t\n]/ };
  var Kn = /^(?:[ \t]*(?:\n|$))+/;
  var Xn = /^((?: {4}| {0,3}\t)[^\n]+(?:\n(?:[ \t]*(?:\n|$))*)?)+/;
  var Vn = /^ {0,3}(`{3,}(?=[^`\n]*(?:\n|$))|~{3,})([^\n]*)(?:\n|$)(?:|([\s\S]*?)(?:\n|$))(?: {0,3}(?:(?=`)\1`*|(?=~)\1~*)[ \t]*(?=\n|$)|$)/;
  var Ze = /^ {0,3}((?:-[\t ]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})(?:\n+|$)/;
  var Yn = /^ {0,3}(#{1,6})(?=[ \t\n]|$)([^\n]*)(?:\n+|$)/;
  var pe = / {0,3}#{1,6}(?:[ \t\n]|$)/;
  var Jt = / {0,3}(?:[*+-]|\d{1,9}[.)])/;
  var mt = "address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|meta|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul";
  var xt = x(" {0,3}(?:</?(?:tag)(?:[ \\t]+|\\n|/?>)|<(?:(?:script|pre|style|textarea)(?:[\\s>]|$)|!--)|<\\?|<![A-Za-z]|<!\\[CDATA\\[)").replace("tag", mt).getRegex();
  var en = /^(?!bull |blockCode|fences|blockquote|heading|html)((?:lineChar|\n(?![ \t]*\n|listInterrupt|fences|blockquote|heading|hr|html))+?)\n {0,3}(=+|-+)[ \t]*(?:\n+|$)/;
  var Se = (i2, e, n = Yt.listInterruptsParagraph) => x(i2).replace(/listInterrupt/g, n).replace(/bull/g, Jt).replace(/blockCode/g, /(?: {4}| {0,3}\t)/).replace(/fences/g, / {0,3}(?:`{3,}(?=[^`\n]*(?:\n|$))|~{3,})/).replace(/blockquote/g, / {0,3}>/).replace(/heading/g, e).replace(/hr/g, / {0,3}(?:(?:-[\t ]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})(?:\n+|$)/).replace(/html/g, xt).getRegex();
  var Jn = Se(x(en).replace("lineChar", /[^\n]/).getRegex(), pe);
  var er = /^(?!listInterrupt|fences|blockquote|heading|html)((?:[^\n]|\n(?![ \t]*\n|listInterrupt|fences|blockquote|heading|hr|html))+?)\n {0,3}(=+|-+)[ \t]*(?:\n+|$)/;
  var tr = /^(?:bull |blockCode)/;
  var nr = /^(?:[ \t]*(?:\n|$)|listInterrupt|fences|blockquote|heading|hr|html)/;
  var rr = /\n(?:[ \t]*\n|listInterrupt|fences|blockquote|heading|hr|html)/;
  var w = { ...Yt, lheadingStartBlocker: Se(tr, pe), lheadingLineInterrupt: Se(nr, pe), lheadingContInterrupt: Se(rr, pe) };
  var tn = /^([^\n]+(?:\n(?!hr|heading|lheading|blockquote|fences|list|html|table|[ \t]+\n)[^\n]+)*)/;
  var sr = /^[^\n]+/;
  var bt = /(?!\s*\])(?:\\[\s\S]|[^\[\]\\\n]|\n(?![ \t]*\n))+/;
  var ir = x(/^ {0,3}\[(label)\]:[ \t]*(?:\n[ \t]*)?([^<\x00-\x20\x7f][^\x00-\x20\x7f]*|<(?:\\.|[^\n<>\\])*>)(?:(?:[ \t]+(?:\n[ \t]*)?|[ \t]*\n[ \t]*)(title))?[ \t]*(?:\n+|$)/).replace("label", bt).replace("title", /(?:"(?:\\[^\n]|\\(?=\n)|[^"\\\n]|\n(?![ \t]*\n))*"|'(?:\\[^\n]|\\(?=\n)|[^'\\\n]|\n(?![ \t]*\n))*'|\((?:\\[^\n]|\\(?=\n)|[^()\\\n]|\n(?![ \t]*\n))*\))/).getRegex();
  var or = x(/^(bull)([ \t][^\n]*?)?(?:\n|$)/).replace(/bull/g, Jt).getRegex();
  var Rt = /<!--(?:-?>|[\s\S]*?(?:-->|$))/;
  var nn = /[ \t]+[a-zA-Z:_][\w.:-]*(?:[ \t]*=[ \t]*"[^"\n]*"|[ \t]*=[ \t]*'[^'\n]*'|[ \t]*=[ \t]*[^\s"'=<>`]+)?/;
  var ar = x("^ {0,3}(?:<(script|pre|style|textarea)(?:[\\s>]|$)[\\s\\S]*?(?:</(?:script|pre|style|textarea)>[^\\n]*\\n*|$)|comment[^\\n]*(\\n+|$)|<(?=\\?)[\\s\\S]*?(?:\\?>[^\\n]*\\n*|$)|<![A-Z][\\s\\S]*?(?:>[^\\n]*\\n*|$)|<!\\[CDATA\\[[\\s\\S]*?(?:\\]\\]>[^\\n]*\\n*|$)|</?(tag)(?:[ \\t]+|\\n|/?>|$)[\\s\\S]*?(?:(?:\\n[ 	]*)+\\n|$)|<(?!(?:script|pre|style|textarea)(?![a-z0-9-]))([a-z][a-z0-9-]*)(?:attribute)*?[ \\t]*/?>(?=[ \\t]*(?:\\n|$))[\\s\\S]*?(?:(?:\\n[ 	]*)+\\n|$)|</[a-z][a-z0-9-]*[ \\t]*>(?=[ \\t]*(?:\\n|$))[\\s\\S]*?(?:(?:\\n[ 	]*)+\\n|$))", "i").replace("comment", Rt).replace("tag", mt).replace("attribute", nn).getRegex();
  var Ue = (i2, e = pe, n = false) => x(tn).replace("hr", Ze).replace("heading", e).replace("|lheading", "").replace(n ? "table" : "|table", n ? w.tableHeader : "").replace("blockquote", " {0,3}>").replace("fences", " {0,3}(?:`{3,}(?=[^`\\n]*(?:\\n|$))|~~~)[^\\n]*(?:\\n|$)").replace("list", i2).replace("html", xt).getRegex();
  var rn = Ue(w.listInterruptsParagraph);
  var sn = Ue(w.listInterruptsParagraph, pe, true);
  function on(i2) {
    return i2 === sn ? rn : i2;
  }
  var Ot = / {0,3}(?:[*+-]|\d{1,9}[.)])(?:[ \t]|\n|$)/;
  var lr = Ue(Ot);
  var Ut = / {0,3}> ?(?:(?!blank)(paragraph)|[^\n]*)(?:\n|$)/;
  var an = (i2) => x(/^(first)(?:next)*/).replace("first", x(Ut).replace("blank", /[ \t]*(?:\n|$)| {4}/).getRegex()).replace("next", x(Ut).replace("blank", /[ \t]*(?:\n|$)/).getRegex()).replace(/paragraph/g, i2).getRegex();
  var ur = an(lr);
  var Tt = { blockquote: ur, code: Xn, def: ir, fences: Vn, heading: Yn, hr: Ze, html: ar, lheading: Jn, lheadingAfterDef: Se(er, pe), list: or, newline: Kn, paragraph: rn, table: Pe, text: sr };
  var cr = x(/ {0,3}<(?:(?!(?:script|pre|style|textarea)(?![a-z0-9-]))[a-z][a-z0-9-]*(?:attribute)*?[ \t]*\/?|\/[a-z][a-z0-9-]*[ \t]*)>[ \t]*(?:\n|$)/, "i").replace("attribute", nn).getRegex();
  var pr = x(/^header(?:\n((?:(?![ \t]*\n|hr|heading|blockquote|code|fences|list|html|tagLine)[^\n]*(?:\n|$))*)\n*|$)/, "i").replace("header", Vt).replace("hr", Ze).replace("heading", pe).replace("blockquote", " {0,3}>").replace("code", "(?: {4}| {0,3}	)[^\\n]").replace("fences", " {0,3}(?:`{3,}(?=[^`\\n]*(?:\\n|$))|~~~)[^\\n]*(?:\\n|$)").replace("list", Ot).replace("html", xt).replace("tagLine", cr).getRegex();
  var dr = { ...Tt, table: pr, paragraph: sn };
  var ln = / {0,3}#{1,6}(?:\s|$)/;
  var hr = Se(x(en).replace("lineChar", /./).getRegex(), ln, /bull /);
  var fr = { ...Tt, blockquote: an(Ue(Ot, ln)), html: x(`^ *(?:comment(?: *\\n|\\s*$)|<(tag)[\\s\\S]+?</\\1>(?: *\\n{2,}|\\s*$)|<tag(?:"[^"]*"|'[^']*'|\\s[^'"/>\\s]*)*?/?>(?: *\\n{2,}|\\s*$))`).replace("comment", Rt).replace(/tag/g, "(?!(?:a|em|strong|small|s|cite|q|dfn|abbr|data|time|code|var|samp|kbd|sub|sup|i|b|u|mark|ruby|rt|rp|bdi|bdo|span|br|wbr|ins|del|img)\\b)\\w+(?!:|[^\\w\\s@]*@)\\b").getRegex(), def: /^ *\[([^\]]+)\]: *<?([^\s>]+)>?(?: +(["(][^\n]+[")]))? *(?:\n+|$)/, heading: /^(#{1,6})(.*)(?:\n+|$)/, fences: Pe, lheading: /^(.+?)\n {0,3}(=+|-+) *(?:\n+|$)/, paragraph: x(tn).replace("hr", Ze).replace("heading", ` *#{1,6} *[^
]`).replace("|table", "").replace("blockquote", " {0,3}>").replace("|fences", "").replace("|list", "").replace("|html", "").replace("lheading", hr).getRegex() };
  var gr = /^\\([!"#$%&'()*+,\-./:;<=>?@\[\]\\^_`{|}~])/;
  var kr = /^(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/;
  var un = /^( {2,}|\\)\n(?![ \t\n]*$)[ \t]*/;
  var mr = /^(`+|[^`])(?:(?= {2,}\n)|[\s\S]*?(?:(?=[\\<!\[`*_]|\b_|$)|[^ ](?= {2,}\n)))/;
  var le = /[\p{P}\p{S}]/u;
  var ye = /[\s\p{P}\p{S}]/u;
  var Ce = /[^\s\p{P}\p{S}]/u;
  var xr = x(/^((?![*_])punctSpace)/, "u").replace(/punctSpace/g, ye).getRegex();
  var br = /[\p{Pi}\p{Ps}"']/u;
  var cn = /(?!~)[\p{P}\p{S}]/u;
  var Rr = /(?!~)[\s\p{P}\p{S}]/u;
  var Or = /(?:[^\s\p{P}\p{S}]|~)/u;
  var Tr = x(/link|precode-code|html/, "g").replace("link", /\[(?:[^\[\]`]|(?<a>`+)[^`]+\k<a>(?!`))*?\]\((?:\\[\s\S]|[^\\\(\)]|\((?:\\[\s\S]|[^\\\(\)])*\))*\)/).replace("precode-", gt ? "(?<!`)()" : "(^^|[^`])").replace("code", /(?<b>`+)[^`]+\k<b>(?!`)/).replace("html", /<(?! )(?:[^<>]*?>|(?=[^<>]*<))/).getRegex();
  var pn = /^(?:\*+(?:((?!\*)punct)|([^\s*]))?)|^_+(?:((?!_)punct)|([^\s_]))?/;
  var wr = x(pn, "u").replace(/punct/g, le).getRegex();
  var Pr = x(pn, "u").replace(/punct/g, cn).getRegex();
  var Sr = /^(?:\*+(?:((?!\*)(?!openQuote)punct)|([^\s*]))?)|^_+(?:((?!_)(?!openQuote)punct)|([^\s_]))?/;
  var yr = x(Sr, "u").replace(/openQuote/g, br).replace(/punct/g, le).getRegex();
  var dn = "^[^_*]*?__[^_*]*?\\*[^_*]*?(?=__)|[^*]+(?=[^*])|(?!\\*)punct(\\*+)(?=[\\s]|$)|notPunctSpace(\\*+)(?!\\*)(?=punctSpace|$)|(?!\\*)punctSpace(\\*+)(?=notPunctSpace)|[\\s](\\*+)(?!\\*)(?=punct)|(?!\\*)punct(\\*+)(?!\\*)(?=punct)|notPunctSpace(\\*+)(?=notPunctSpace)";
  var Cr = x(dn, "gu").replace(/notPunctSpace/g, Ce).replace(/punctSpace/g, ye).replace(/punct/g, le).getRegex();
  var Ir = x(dn, "gu").replace(/\(\?=\[\\s\]\|\$\)/g, "(?=~*(?:[\\s]|$))").replace(/\(\?=punctSpace\|\$\)/g, "(?=~*(?:punctSpace|$))").replace(/\(\?=notPunctSpace\)/g, `(?=~*${Ce.source})`).replace(/\(\?=punct\)/g, "(?=~*punct)").replace(/notPunctSpace/g, Or).replace(/punctSpace/g, Rr).replace(/punct/g, cn).getRegex();
  var Lr = "^[^_*]*?__[^_*]*?\\*[^_*]*?(?=__)|[^*]+(?=[^*])|(?!\\*)punct(\\*+)(?=[\\s]|$)|notPunctSpace(\\*+)(?!\\*)(?=punctSpace|$)|(?!\\*)[\\s](\\*+)(?=notPunctSpace)|[\\s](\\*+)(?!\\*)(?=punct)|(?!\\*)punct(\\*+)(?!\\*)(?=punct)|(?:(?!\\*)punct|notPunctSpace)(\\*+)(?!\\*)(?=notPunctSpace)";
  var _r = x(Lr, "gu").replace(/notPunctSpace/g, Ce).replace(/punctSpace/g, ye).replace(/punct/g, le).getRegex();
  var Ar = x("^[^_*]*?\\*\\*[^_*]*?_[^_*]*?(?=\\*\\*)|[^_]+(?=[^_])|(?!_)punct(_+)(?=[\\s]|$)|notPunctSpace(_+)(?!_)(?=punctSpace|$)|(?!_)punctSpace(_+)(?=notPunctSpace)|[\\s](_+)(?!_)(?=punct)|(?!_)punct(_+)(?!_)(?=punct)", "gu").replace(/notPunctSpace/g, Ce).replace(/punctSpace/g, ye).replace(/punct/g, le).getRegex();
  var Er = "^[^_*]*?\\*\\*[^_*]*?_[^_*]*?(?=\\*\\*)|[^_]+(?=[^_])|(?!_)punct(_+)(?=[\\s]|$)|notPunctSpace(_+)(?!_)(?=punctSpace|$)|(?!_)[\\s](_+)(?=notPunctSpace)|[\\s](_+)(?!_)(?=punct)|(?!_)punct(_+)(?!_)(?=punct)|(?:(?!_)punct|notPunctSpace)(_+)(?!_)(?=notPunctSpace)";
  var $r = x(Er, "gu").replace(/notPunctSpace/g, Ce).replace(/punctSpace/g, ye).replace(/punct/g, le).getRegex();
  var Mr = x(/^~~?(?:((?!~)punct)|[^\s~])/, "u").replace(/punct/g, le).getRegex();
  var Br = "^[^~]+(?=[^~])|(?!~)punct(~~?)(?=[\\s]|$)|notPunctSpace(~~?)(?!~)(?=punctSpace|$)|(?!~)punctSpace(~~?)(?=notPunctSpace)|[\\s](~~?)(?!~)(?=punct)|(?!~)punct(~~?)(?!~)(?=punct)|notPunctSpace(~~?)(?=notPunctSpace)";
  var Hr = x(Br, "gu").replace(/notPunctSpace/g, Ce).replace(/punctSpace/g, ye).replace(/punct/g, le).getRegex();
  var Dr = /\\([!"#$%&'()*+,\-./:;<=>?@\[\]\\^_`{|}~])/g;
  var zr = x(/(`+)(?:[^`]|[^`][\s\S]*?[^`])\1(?!`)|`+|\\(punct)/, "gu").replace(/punct/g, le).getRegex();
  var qr = x(/^<(scheme:[^ \x00-\x1f<>]*|email)>/).replace("scheme", /[a-zA-Z][a-zA-Z0-9+.-]{1,31}/).replace("email", /[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+(@)[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+(?![-_])/).getRegex();
  var Fr = x(Rt).replace("(?:-->|$)", "-->").getRegex();
  var jr = x("^comment|^</[a-zA-Z][a-zA-Z0-9-]*\\s*>|^<[a-zA-Z][a-zA-Z0-9-]*(?:attribute)*?\\s*/?>|^<\\?[\\s\\S]*?\\?>|^<![a-zA-Z][\\s\\S]*?>|^<!\\[CDATA\\[[\\s\\S]*?\\]\\]>").replace("comment", Fr).replace("attribute", /\s+[a-zA-Z:_][\w.:-]*(?:\s*=\s*"[^"]*"|\s*=\s*'[^']*'|\s*=\s*[^\s"'=<>`]+)?/).getRegex();
  var hn = /\[(?:\\[\s\S]|[^\[\]\\])*\]/;
  var Ge = x(/(?:\[(?:brackets|\\[\s\S]|[^\[\]\\])*\]|\\[\s\S]|`+(?!`)[^`]*?`+(?!`)|``+(?=\])|[^\[\]\\`])*?/).replace("brackets", hn).getRegex();
  var Qe = /\\[^ \t\n\x00-\x1f]|\\(?=[ \t\n])|[^ \t\n\x00-\x1f\\()]/;
  var Nr = x(/\((?:char)*\)/).replace("char", Qe).getRegex();
  var vr = x(/\((?:char|p1)*\)/).replace("char", Qe).replace("p1", Nr).getRegex();
  var Wr = x(/\((?:char|p2)*\)/).replace("char", Qe).replace("p2", vr).getRegex();
  var Gr = x(/(?!<)(?:char|p3)+/).replace("char", Qe).replace("p3", Wr).getRegex();
  var Zr = x(/^!?\[(label)\]\([ \t\n]*(href)(?:(?:[ \t]+(?:\n[ \t]*)?|\n[ \t]*)(title))?[ \t\n]*\)/).replace("label", Ge).replace("href", x(/<(?:\\.|[^\n<>\\])*>|bareHref|(?=\))/).replace("bareHref", Gr).getRegex()).replace("title", /"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\((?:\\[\s\S]|[^()\\])*\)/).getRegex();
  var Ur = x(/^!?\[(label)\]\[(ref)\]/).replace("label", Ge).replace("ref", bt).getRegex();
  var Qr = x(/^!?\[(ref)\](?:\[\])?/).replace("ref", bt).getRegex();
  var Qt = /(?!\s*\])(?:\\[\s\S]|[^\[\]\\]){1,999}/;
  var Kr = x(/(?:[^\[\]\\`]*(?:\[(?:brackets|\\[\s\S]|[^\[\]\\])*\]|\\[\s\S]|`+(?!`)[^`]*?`+(?!`)|``+(?=\]))){0,999}?[^\[\]\\`]*?/).replace("brackets", hn).getRegex();
  var Xr = x("reflink|nolink(?!\\()", "g").replace("reflink", x(/^!?\[(label)\]\[(ref)\]/).replace("label", Kr).replace("ref", Qt).getRegex()).replace("nolink", x(/^!?\[(ref)\](?:\[\])?/).replace("ref", Qt).getRegex()).getRegex();
  var wt = /[hH][tT][tT][pP][sS]?|[fF][tT][pP]/;
  var Vr = /(?:[\w-]|\\[-_])/;
  var Yr = /\\?\.(?=[a-zA-Z0-9])/;
  var Pt = x(/(?:char+dot)+char*[a-zA-Z0-9](?!char|dot)/).replace(/char/g, Vr).replace(/dot/g, Yr).getRegex();
  var Jr = x(/(?:[A-Za-z0-9._+-]|\\[._+-])+(@)domain/).replace("domain", Pt).getRegex();
  var es = x(/(?:mailto:email|xmpp:email(?:\/[A-Za-z0-9@.]+)?)/).replace(/email/g, /(?:[A-Za-z0-9._+-]|\\[._+-])+@domain/).replace(/domain/g, Pt).getRegex();
  var St = { anyPunctuation: Dr, anyPunctuationOutsideCode: zr, autolink: qr, blockSkip: Tr, br: un, code: kr, del: Pe, delLDelim: Pe, delRDelim: Pe, emStrongLDelim: wr, emStrongRDelimAst: Cr, emStrongRDelimUnd: Ar, escape: gr, link: Zr, nolink: Qr, punctuation: xr, reflink: Ur, reflinkSearch: Xr, tag: jr, text: mr, url: Pe };
  var ts = { ...St, emStrongLDelim: yr, emStrongRDelimAst: _r, emStrongRDelimUnd: $r, link: x(/^!?\[(label)\]\((.*?)\)/).replace("label", Ge).getRegex(), reflink: x(/^!?\[(label)\]\s*\[([^\]]*)\]/).replace("label", Ge).getRegex() };
  var ns = /(?:[\w-]+\.){0,10}?[a-zA-Z0-9-]*_(?:[\w-]*\.[\w-]+|[\w-]+|(?=[^\s<]))(?!\.?[\w-])/;
  function fn(i2) {
    return x(/^(?:emailHead[^a-zA-Z0-9](?=emailProtocol)|(`+|~+|[^`~])(?:(?=[`~])|(?= {2,}\n)|emailAhead[\s\S]*?(?:(?=[\\<!\[`*~_]|\b_|protocolStart(?:protocol):\/\/|wwwStart|$)|[^ ](?= {2,}\n)|[^a-zA-Z0-9](?=emailProtocol)emailTail)))/).replace("emailHead", i2 ? /[A-Za-z0-9.+-]+(?=@)|/ : "").replace("emailAhead", i2 ? /(?=[a-zA-Z0-9.!#$%&'*+\/=?_`{\|}~-]+@)|/ : "").replace("emailTail", i2 ? /|[^a-zA-Z0-9.!#$%&'*+\/=?_`{\|}~-](?=[a-zA-Z0-9.!#$%&'*+\/=?_`{\|}~-]+@)/ : "").replace("protocolStart", gt ? "(?<![a-zA-Z])" : "").replace("protocol", wt).replace(/emailProtocol/g, /(?:mailto|xmpp):/).replace("wwwStart", gt ? "(?<![^\\s*_~(])www\\." : "www\\.").getRegex();
  }
  function gn(i2) {
    return x(i2).replace(/\{2,\}/g, "*").getRegex();
  }
  var Ae = { ...St, emStrongRDelimAst: Ir, emStrongLDelim: Pr, delLDelim: Mr, delRDelim: Hr, url: x(/^emailProtocol|^((?:protocol):\/\/|www\.)(?!invalidDomain)(?:[a-zA-Z0-9\-]+\.?)+[^\s<]*|^email/).replace("invalidDomain", ns).replace("emailProtocol", es).replace("protocol", wt).replace("email", Jr).getRegex(), del: /^(~~?)(?=[^\s~])((?:\\[\s\S]|[^\\])*?(?:\\[\s\S]|[^\s~\\]))\1(?=[^~]|$)/, text: fn(true) };
  var kn = { ...Ae, br: x(un).replace("{2,}", "*").getRegex(), text: gn(Ae.text) };
  var kt = { bare: x(/(^|[^A-Za-z0-9._+\\-]|\\(?![._+-]))(?:[A-Za-z0-9._+-]|\\[._+-])+(?=@domain)/, "g").replace("domain", Pt).getRegex(), urlStart: x(/^(?:(?:protocol):\/\/|www\.[a-zA-Z0-9-]|(?:mailto|xmpp):)/).replace("protocol", wt).getRegex(), text: fn(false) };
  var rs = { ...kt, text: gn(kt.text) };
  function mn(i2) {
    if (i2.url === Ae.url) {
      if (i2.text === Ae.text) return kt;
      if (i2.text === kn.text) return rs;
    }
  }
  var de = { normal: Tt, gfm: dr, pedantic: fr };
  var G = { normal: St, gfm: Ae, breaks: kn, pedantic: ts };
  var ss = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  var xn = (i2) => ss[i2];
  function N(i2, e) {
    if (e) {
      if (w.escapeTest.test(i2)) return i2.replace(w.escapeReplace, xn);
    } else if (w.escapeTestNoEncode.test(i2)) return i2.replace(w.escapeReplaceNoEncode, xn);
    return i2;
  }
  function On(i2) {
    return w.numericCharacterReference.test(i2) ? i2.replace(w.numericCharacterReferenceOrAmpersand, (e, n, t) => {
      if (n === void 0 && t === void 0) return "&amp;";
      let r = n === void 0 ? Number.parseInt(t, 16) : Number.parseInt(n, 10);
      return r === 0 || r > 1114111 || r >= 55296 && r <= 57343 ? "\uFFFD" : r === 38 ? "&amp;" : String.fromCodePoint(r);
    }) : i2;
  }
  function yt(i2) {
    if (w.unchangedUrl.test(i2)) return i2;
    try {
      i2 = encodeURI(i2).replace(w.percentDecode, "%");
    } catch {
      return null;
    }
    return i2;
  }
  function is(i2) {
    let e = [], n = 0;
    for (let t = i2.indexOf("|"); t !== -1; t = i2.indexOf("|", t + 1)) {
      let r = t;
      for (; r > n && i2[r - 1] === "\\"; ) r--;
      (t - r) % 2 || (e.push(i2.slice(n, t)), n = t + 1);
    }
    return e.push(i2.slice(n)), e;
  }
  function Ke(i2, e) {
    let n = i2.includes("\\|"), t = n ? is(i2) : i2.split("|");
    if (w.tableContent.test(t[0]) || t.shift(), t.length > 0 && !w.tableContent.test(t[t.length - 1]) && t.pop(), e) for (t.length > e && (t.length = e); t.length < e; ) t.push("");
    for (let r = 0; r < t.length; r++) {
      let s = t[r], o = s.search(w.tableContent);
      if (o === -1) {
        t[r] = "";
        continue;
      }
      let a = s.length;
      for (; !w.tableContent.test(s[a - 1]); ) a--;
      let l = s.slice(o, a);
      t[r] = n ? l.replace(w.slashPipe, "|") : l;
    }
    return t;
  }
  function Y(i2, e) {
    let n = i2.length;
    for (; n > 0 && i2[n - 1] === e; ) n--;
    return i2.slice(0, n);
  }
  function xe(i2) {
    let e = i2.length;
    for (; e > 0; ) {
      let n = i2.charCodeAt(e - 1);
      if (n !== 32 && n !== 9 && n !== 10) break;
      e--;
    }
    return i2.slice(0, e);
  }
  function Ct(i2) {
    let e = i2.length;
    for (; e > 0; ) {
      let t = i2.charCodeAt(e - 1);
      if (t !== 32 && t !== 9 && t !== 10) break;
      e--;
    }
    let n = i2.indexOf(`
`, e);
    return n === -1 ? i2 : e === 0 ? "" : i2.indexOf(`
`, n + 1) === -1 ? i2 : i2.slice(0, n);
  }
  function Ie(i2, e = false) {
    let n = e ? w.multipleSpaceGlobal : w.multipleSpaceTabGlobal, t = i2.trim().replace(n, " ").toLowerCase();
    return t.includes("\u0131") ? t.split("\u0131").map((r) => r.toUpperCase().toLowerCase()).join("\u0131") : t.toUpperCase().toLowerCase();
  }
  function It(i2, e) {
    if (i2.indexOf(e[0]) === -1 && i2.indexOf(e[1]) === -1) return -1;
    let n = 0;
    for (let t = 0; t < i2.length; t++) if (i2[t] === "\\") t++;
    else if (i2[t] === e[0]) n++;
    else if (i2[t] === e[1] && (n--, n < 0)) return t;
    return n > 0 ? -2 : -1;
  }
  var os = `?!.,:*_'"~`;
  function as(i2) {
    return i2 >= 48 && i2 <= 57 || i2 >= 65 && i2 <= 90 || i2 >= 97 && i2 <= 122;
  }
  function bn(i2, e, n, t) {
    let r = 0;
    for (let s = 0; s < e; s++) i2[s] === n ? r-- : i2[s] === t && r++;
    return r;
  }
  function Tn(i2) {
    let e = i2.length, n, t;
    for (; e > 0; ) {
      let r = i2[e - 1];
      if (r === ")") {
        if (n ?? (n = bn(i2, e, "(", ")")), n <= 0) break;
        n--, e--;
      } else if (r === "]") {
        if (t ?? (t = bn(i2, e, "[", "]")), t <= 0) break;
        t--, e--;
      } else if (r === ";") {
        let s = e - 2;
        for (; s >= 0 && as(i2.charCodeAt(s)); ) s--;
        e = s >= 0 && s < e - 2 && i2[s] === "&" ? s : e - 1;
      } else if (os.includes(r)) e--;
      else break;
    }
    return e;
  }
  var ue = /* @__PURE__ */ new WeakMap();
  var Lt = 0;
  function _t(i2) {
    let e = { "*": -1, _: -1 }, n = -1, t = i2.length;
    for (let r = 0; r < t; r++) {
      let s = i2[r];
      if (s !== "*" && s !== "_" && s !== "~") continue;
      let o = r === 0 ? `
` : i2[r - 1], a = r + 1;
      for (; a < t && i2[a] === s; ) a++;
      o !== " " && o !== "	" && o !== `
` && o !== "\r" && o !== "\f" && (s === "~" ? n = r : e[s] = r), r = a - 1;
    }
    return { maskedSrc: i2, lastPossibleEmStrongCloserIndex: e, lastPossibleDelCloserIndex: n };
  }
  function Rn(i2) {
    let e = { "*": [], _: [] }, n = { "*": [], _: [] }, t = i2.length;
    for (let s = 0; s < t; s++) {
      let o = i2[s];
      if (o !== "*" && o !== "_") continue;
      let a = s === 0 ? `
` : i2[s - 1], l = s + 1;
      for (; l < t && i2[l] === o; ) l++;
      a !== " " && a !== "	" && a !== `
` && a !== "\r" && a !== "\f" && (e[o].push(s), n[o].push(l - s)), s = l - 1;
    }
    let r = { "*": [], _: [] };
    for (let s of ["*", "_"]) {
      let o = n[s], a = new Array(o.length), l = 0;
      for (let c = o.length - 1; c >= 0; c--) l += o[c], a[c] = l;
      r[s] = a;
    }
    return { closerRunStarts: e, closerCharSuffix: r };
  }
  function wn(i2, e, n, t) {
    let r = e === void 0 ? {} : _t(e);
    n && (r.tag = n), t && (r.code = t, Lt++);
    let s = ue.get(i2);
    s ? s.push(r) : ue.set(i2, [r]);
  }
  function Pn(i2) {
    let e = ue.get(i2);
    e && (e.pop()?.code && Lt--, e.length === 0 && ue.delete(i2));
  }
  function Xe(i2, e, n) {
    let t = ue.get(i2)?.at(-1);
    return t?.maskedSrc === e ? t.lastPossibleEmStrongCloserIndex[n] : _t(e).lastPossibleEmStrongCloserIndex[n];
  }
  function Sn(i2, e, n, t) {
    let r = ue.get(i2)?.at(-1), s;
    r && r.maskedSrc === e ? (r.closerRunIndex || (r.closerRunIndex = Rn(e)), s = r.closerRunIndex) : s = Rn(e);
    let o = s.closerRunStarts[n], a = 0, l = o.length;
    for (; a < l; ) {
      let c = a + l >>> 1;
      o[c] < t ? a = c + 1 : l = c;
    }
    return a < o.length ? s.closerCharSuffix[n][a] : 0;
  }
  function Ve(i2, e) {
    let n = ue.get(i2)?.at(-1);
    return n?.maskedSrc === e ? n.lastPossibleDelCloserIndex : _t(e).lastPossibleDelCloserIndex;
  }
  function At(i2, e) {
    let n = ue.get(i2)?.at(-1)?.tag;
    return n && n.currentSrc === e ? n : void 0;
  }
  function Ee(i2, e) {
    let n = i2.lastGt ?? (i2.lastGt = i2.src.lastIndexOf(">"));
    if (n <= e) return false;
    let t = i2.src, r = t.charCodeAt(e + 1);
    return r === 63 ? (i2.lastPiEnd ?? (i2.lastPiEnd = t.lastIndexOf("?>"))) >= e + 2 : r === 33 ? t.charCodeAt(e + 2) === 45 && t.charCodeAt(e + 3) === 45 ? (i2.lastCommentEnd ?? (i2.lastCommentEnd = t.lastIndexOf("-->"))) >= e + 2 : t.startsWith("<![CDATA[", e) ? (i2.lastCdataEnd ?? (i2.lastCdataEnd = t.lastIndexOf("]]>"))) >= e + 9 : n >= e + 3 : true;
  }
  function yn(i2, e) {
    if (Lt === 0) return;
    let n = ue.get(i2)?.at(-1)?.code;
    return n && n.currentSrc === e ? n : void 0;
  }
  function Ye(i2, e) {
    let n = e;
    for (; i2.charCodeAt(n) === 96; ) n++;
    return n - e;
  }
  function Je(i2, e, n) {
    for (; (e = i2.indexOf("`", e)) !== -1; ) {
      let t = Ye(i2, e);
      if (t === n) return e;
      e += t;
    }
    return -1;
  }
  function $e(i2, e = 0) {
    let n = e, t = "";
    for (let r of i2) if (r === "	") {
      let s = 4 - n % 4;
      t += " ".repeat(s), n += s;
    } else t += r, n++;
    return t;
  }
  function Et(i2, e, n) {
    let t = n.blockquoteFenceClose.exec(i2)?.[1];
    return t && t[0] === e[0] && t.length >= e.length;
  }
  function Cn(i2, e) {
    let n = 0, t = 0;
    for (; i2[t] === " " || i2[t] === "	"; ) {
      let r = i2[t] === "	" ? 4 - n % 4 : 1;
      if (n + r > e) return n < e ? " ".repeat(n + r - e) + i2.slice(t + 1) : i2.slice(t);
      n += r, t++;
    }
    return i2.slice(t);
  }
  function In(i2) {
    let e = "", n = 0;
    for (let t = 0; t < i2.length; t++) {
      let r = i2[t], s = "", o = 0, a = 0, l = 0, c = 0, d = 0;
      for (; d < r.length && l < c + 4; d++) if (r[d] === " " || r[d] === "	") l += r[d] === " " ? 1 : 4 - l % 4;
      else if (r[d] === ">" && (!e || o < n)) s += " ".repeat(l - s.length) + ">", l++, o++, a = d + 1, c = l + +(r[a] === " " || r[a] === "	");
      else break;
      o !== n && (e = "");
      let p = o ? s + " ".repeat(l - s.length) + r.slice(d) : r, f = p.slice(c);
      if (e) {
        if (!Et(f, e, w)) {
          r[a] === "	" && s.length % 4 !== 3 && (s += " ".repeat(4 - s.length % 4), a++), i2[t] = s + r.slice(a);
          continue;
        }
        e = "";
      } else {
        if (w.blockquoteListItemStart.test(f)) break;
        e = w.blockquoteFenceOpen.exec(f)?.[1] ?? "", n = o;
      }
      i2[t] = p;
    }
  }
  var at = G.normal.tag;
  var $t = G.normal.autolink;
  var Dn = G.normal.code;
  var Mt = G.normal.anyPunctuationOutsideCode;
  function zn(i2, e, n, t) {
    if (n === Dn) {
      let s = Ye(i2, e);
      if (!t.has(s)) {
        let o = Je(i2, e + s, s);
        if (o !== -1) return o + s - 1;
        t.add(s);
      }
      return e + s - 1;
    }
    let r = n.exec(i2.slice(e));
    return r ? e + r[0].length - 1 : e;
  }
  function ls(i2, e) {
    if (!i2.includes("\\") || !i2.includes("\\[") && !i2.includes("\\]")) return i2;
    let n = "", t = 0, r;
    for (let s = 0; s < i2.length; s++) {
      if (i2[s] === "\\" && i2[s + 1] !== void 0) {
        (i2[s + 1] === "[" || i2[s + 1] === "]") && (n += i2.slice(t, s) + i2[s + 1], t = s + 2), s++;
        continue;
      }
      i2[s] === "`" && (s = zn(i2, s, e.inline.code, r ?? (r = /* @__PURE__ */ new Set())));
    }
    return t === 0 ? i2 : n + i2.slice(t);
  }
  function Ln(i2, e, n, t, r) {
    let s = e.href, o = e.title || null, a = ls(i2[1], r), l = i2[0].charAt(0) === "!", c = t.state.inLink, d = t.state.linkEmitted, p = t.state.inRawBlock;
    t.state.inLink = true, t.state.linkEmitted = false;
    let f, b = false, h = false;
    try {
      f = t.inlineTokens(i2[1]), b = t.state.linkEmitted, h = true;
    } finally {
      t.state.linkEmitted = d, t.state.inLink = c, (l || !h) && (t.state.inRawBlock = p);
    }
    if (!l) {
      if (b) {
        t.state.inRawBlock = p;
        return;
      }
      t.state.linkEmitted = true;
    }
    return { type: l ? "image" : "link", raw: n, href: s, title: o, text: a, tokens: f };
  }
  function us(i2, e, n, t) {
    let r = n.other.indentCodeCompensation.exec(i2);
    if (r === null) return e;
    let s = r[1].length;
    return e.split(`
`).map((o) => {
      let a = n.other.beginningSpace.exec(o);
      if (a === null) return o;
      let [l] = a, c = l.indexOf("	");
      if (c !== -1 && c < s) {
        if (t) return " ".repeat(4 - s) + o.slice(c + 1);
        if (i2[s] === "~") return o;
      }
      return o.slice(Math.min(l.length, s));
    }).join(`
`);
  }
  function et(i2, e, n) {
    return i2.includes("	") ? i2.replace(n.leadingSpaceTab, (t) => $e(t, e)) : i2;
  }
  function tt(i2) {
    let e = i2.indexOf(`
`);
    return e < 0 ? i2 : i2.slice(0, e);
  }
  function nt(i2, e, n) {
    let t = e.listTextInterrupt.exec(i2);
    return !t || n && t[0] === "|";
  }
  function _n(i2, e, { other: n }) {
    if (i2 === "?") return i2;
    if (i2) return Et(e, i2, n) ? "" : i2;
    let t = 0;
    for (; t < 3 && e[t] === " "; ) t++;
    return e[t] === "<" || e[t] === ">" || n.blockquoteListItemStart.test(e) ? "?" : e[t] !== "`" && e[t] !== "~" ? "" : n.blockquoteFenceOpen.exec(e)?.[1] ?? "";
  }
  function cs(i2, e, n, t, r) {
    let s = n.split(`
`), o = 0, a = 0;
    for (let l of i2) {
      if (!e.startsWith(l.raw, o)) return;
      let c = a, d = l.raw.split(`
`);
      if (o += l.raw.length, a += d.length - 1, l.type !== "code" || l.codeBlockStyle === "indented") continue;
      let p = d.at(-1) ? d : d.slice(0, -1), f = r.blockquoteFenceOpen.exec(p[0])?.[1], b = r.blockquoteFenceClose.exec(p.at(-1))?.[1];
      if (!f) continue;
      let h = r.indentCodeCompensation.exec(l.raw)?.[1].length ?? 0, P = s.slice(c + 1, c + p.length - (b?.[0] === f[0] && b.length >= f.length ? 1 : 0));
      if (!P.some((u) => u.includes("	"))) continue;
      let m = P.map((u) => Cn(u, t + h)).join(`
`);
      l.text = !m || m.endsWith(`
`) ? m + `
` : m;
    }
  }
  function An(i2, e, n) {
    let t = i2, r = 0, s = i2.startsWith(" >") ? 1 : 0, o = true, a;
    for (; !e.test(t) && (a = n.other.nestedBlockMarker.exec(t)); ) {
      let c = i2.length - t.length + a[0].search(n.other.nonSpaceChar);
      o && (r += c - s, s = c), o = i2[c] !== ">", t = t.slice(a[0].length), o || (s = i2.length - t.length);
    }
    let l = i2.search(n.other.nonSpaceChar);
    return l > 1 && i2[l] === ">" ? [t, -1] : [t, o ? r + i2.length - t.length + t.search(n.other.nonSpaceChar) - s : r];
  }
  function En(i2, e) {
    return e.orderedListText.test(i2) && !e.listInterruptsParagraph.test(i2);
  }
  function ps(i2, e, n) {
    let t = "", r;
    for (; r = n.other.nestedListMarkerSpace.exec(i2); ) {
      let s = $e(r[0], e);
      if (t += s, e += s.length, i2 = i2.slice(r[0].length), s.length - r[1].length > 4) break;
    }
    return t + i2;
  }
  function $n(i2, e, n, t, r) {
    if (!e.includes("<")) return false;
    let s = t.inline.tag === at, o = t.inline.autolink === $t, a = s || o ? At(r, i2) ?? { src: i2, currentSrc: i2 } : void 0, l = a ? a.src.length - i2.length : 0, c = a ? a.lastGt ?? (a.lastGt = a.src.lastIndexOf(">")) : 0;
    if (s && o && c <= l + n) return false;
    let d;
    for (let p = 0; p < e.length; p++) {
      if (e[p] === "\\") {
        p++;
        continue;
      }
      if (e[p] === "`") {
        p = zn(e, p, t.inline.code, d ?? (d = /* @__PURE__ */ new Set()));
        continue;
      }
      if (e[p] !== "<") continue;
      let f = l + n + p;
      if (s && o && c <= f) return false;
      let b = i2.slice(n + p), h = (!s || Ee(a, f) ? t.inline.tag.exec(b) : null) || (!o || c > f ? t.inline.autolink.exec(b) : null);
      if (h) {
        if (h[0].length > e.length - p) return true;
        p += h[0].length - 1;
      }
    }
    return false;
  }
  function it(i2) {
    if (!i2) return false;
    let e = i2.length - 1;
    for (; e >= 0 && i2[e].type === "space"; ) {
      if (i2[e].raw.includes(`
`)) return false;
      e--;
    }
    let n = i2[e];
    return !n || n.raw.endsWith(`
`) ? false : n.type === "paragraph" || n.type === "text" || n.type === "def" ? true : n.type === "list" ? it(n.items.at(-1)?.tokens) : n.type === "blockquote" ? it(n.tokens) : false;
  }
  var Mn = /* @__PURE__ */ new WeakMap();
  function Bn(i2, e) {
    if (i2.ahead && (i2.ahead.left -= e) < 0) throw new Error();
  }
  function ds(i2, e, n, t) {
    let { state: r, inlineQueue: s, tokens: o } = i2, { links: a } = o;
    n.left -= e.length, n.depth++, i2.state = { ...r, top: false, lineColumn: t, ahead: n }, i2.inlineQueue = [], o.links = /* @__PURE__ */ Object.create(null);
    try {
      return it(i2.blockTokens(e, []));
    } catch {
      return true;
    } finally {
      i2.state = r, i2.inlineQueue = s, o.links = a, n.depth--;
    }
  }
  function Hn(i2, e) {
    return i2.includes("	") && i2.split(`
`).some((n) => e.tableDelimiterRow.test(n.trimStart().replace(e.nestedContainerMarkers, "")));
  }
  function rt(i2, e) {
    return e?.lineColumn?.(i2.length - i2.indexOf(`
`) - 1) === -1;
  }
  function st(i2, e) {
    if (!i2 || !e.other.tableDelimiter.test(i2[2])) return;
    let n = Ke(i2[1]), t = Ke(i2[2]);
    if (n.length === t.length) return [n, t];
  }
  var hs = /* @__PURE__ */ new Set(["code", "heading", "hr", "html", "table"]);
  var z = class i {
    constructor(e) {
      __publicField(this, "options");
      __publicField(this, "rules");
      __publicField(this, "lexer");
      this.options = e || W;
    }
    space(e) {
      let n = this.rules.block.newline.exec(e);
      if (n && n[0].length > 0) return { type: "space", raw: n[0] };
    }
    code(e) {
      let n = this.lexer?.state.lastToken?.type;
      if (!this.options.pedantic && (n === "def" || this.options.gfm && (n === "paragraph" || n === "text"))) return;
      let t = this.rules.block.code.exec(e);
      if (t) {
        let r = this.options.pedantic ? t[0] : Ct(t[0]).replace(this.rules.other.codeTrailingBlankLine, ""), s = r.replace(this.rules.other.codeRemoveIndent, "");
        return { type: "code", raw: r, codeBlockStyle: "indented", text: s };
      }
    }
    fences(e) {
      let n = this.rules.block.fences.exec(e);
      if (n) {
        let t = n[0], r = us(t, n[3] || "", this.rules, this.lexer.state.top && !this.lexer.state.inBlockquote);
        n[3] !== void 0 && (r === "" || r.endsWith(`
`)) && (r += `
`);
        let s = n[2];
        if (s) {
          let o = 0, a = s.length;
          for (; o < a && (s[o] === " " || s[o] === "	"); ) o++;
          for (; a > o && (s[a - 1] === " " || s[a - 1] === "	"); ) a--;
          s = s.slice(o, a).replace(this.rules.inline.anyPunctuation, "$1");
        }
        return { type: "code", raw: t, lang: s, text: r };
      }
    }
    heading(e) {
      let n = this.rules.block.heading.exec(e);
      if (n) {
        let t;
        if (this.options.pedantic) t = n[2].trim(), this.rules.other.endingHash.test(t) && (t = Y(t, "#").trim());
        else {
          if (t = xe(n[2]), this.rules.other.endingHash.test(t)) {
            let r = Y(t, "#");
            (!r || this.rules.other.endingSpaceTabChar.test(r)) && (t = xe(r));
          }
          t = t.replace(this.rules.other.leadingSpaceTab, "");
        }
        return { type: "heading", raw: Y(n[0], `
`), depth: n[1].length, text: t, tokens: this.lexer.inline(t) };
      }
    }
    hr(e) {
      let n = this.rules.block.hr.exec(e);
      if (n) return { type: "hr", raw: Y(n[0], `
`) };
    }
    blockquote(e) {
      let n = this.rules.block.blockquote.exec(e);
      if (n) {
        let t = Y(n[0], `
`).split(`
`), r = t.length, s = [], o = [], { pedantic: a, gfm: l } = this.options, c = l && !a, { state: d } = this.lexer, { other: p } = this.rules, { top: f, lineColumn: b, inBlockquote: h, lastToken: P } = d, m = n[0].includes("	"), u = b && m ? /* @__PURE__ */ new Map() : void 0, k = 0, S = 0, y = 0, L, O = "";
        Bn(d, n[0].length), d.inBlockquote = true, d.lineColumn = u && ((g) => u.get(k - 1 - g) ?? 0);
        try {
          for (; S < r; ) {
            let g = L ? r : S;
            for (; g < r && !p.blockquoteStart.test(t[g]) && !(g > S && c && p.tableDelimiterRow.test(t[g])); ) g++;
            for (; g < r && p.blockquoteStart.test(t[g]); ) g++;
            let _ = t.slice(S, g);
            m && !L && f && !h && In(_);
            let T = y;
            for (let I = 0; I < _.length; I++) {
              let E = _[I];
              if (E[0] === ">" || p.blockquoteStart.test(E)) {
                let Z = E.indexOf(">") + 1;
                E = E.slice(Z);
                let ee = E[0] === " " || E[0] === "	";
                if (m) {
                  let A = (b?.(e.length - T) ?? 0) + Z;
                  E[0] === "	" && L?.type !== "blockquote" && (E = et(E, A, p)), u?.set(k, A + Number(ee));
                }
                ee && (E = E.slice(1));
              } else !L && I && p.listSetextUnderline.test(E) ? E = "    " + E.trimStart() : L?.type === "list" && c && p.tableDelimiterRow.test(E) && (E = E.trimStart());
              T += t[S + I].length + 1, k += E.length + 1, _[I] = E;
            }
            let R = _.join(`
`);
            if (L) {
              let I = L.raw + O, E = I + `
` + R;
              d.lastToken = o.at(-1), d.top = f;
              let Z = this[L.type](E);
              o.push(Z);
              let ee = Z.raw.slice(I.length).split(`
`).length - 1;
              if (L.type === "blockquote") {
                E.slice(Z.raw.length) === `
` && (ee = _.length);
                let A = s.pop();
                s.push(A.slice(0, Math.max(0, A.length - O.length - L.text.length)) + Z.text);
              }
              for (let A = 0; A < ee; A++) {
                let ie = t[S++];
                y += ie.length + 1, L.type === "list" && s.push(p.blockquoteStart.test(ie) ? _[A] : ie);
              }
              if (L = void 0, S === r || !p.blockquoteStart.test(t[S])) break;
              continue;
            }
            if (S = g, y = T, s.push(R), d.top = true, d.lastToken = P, this.lexer.blockTokens(R, o, true), g === r) break;
            let C = o.length - 1;
            if (O = "", !a) for (; o[C]?.type === "space"; ) O = o[C--].raw + O;
            let H = o[C]?.type;
            if (hs.has(H) || H === "list" && !a && !it(o[C].items.at(-1)?.tokens)) break;
            (H === "blockquote" || H === "list") && (L = o[C], o.length = C);
          }
        } finally {
          d.lineColumn = b, d.top = f, d.inBlockquote = h, d.lastToken = P;
        }
        return { type: "blockquote", raw: e.slice(0, y - 1), tokens: o, text: s.join(`
`) };
      }
    }
    list(e) {
      let { block: n, other: t } = this.rules, r = n.list.exec(e);
      if (r) {
        let { state: s, inlineQueue: o } = this.lexer, { pedantic: a, gfm: l } = this.options, c = l && !a, d = s.lastToken?.type;
        if (!a && (d === "text" || d === "def") && !t.listInterruptsParagraph.test(e)) return;
        let p = e, f = r[1].trim(), b = f.length > 1, h = { type: "list", raw: "", ordered: b, start: b ? +f.slice(0, -1) : "", loose: false, items: [] }, P = t.listItemRegex(b ? "\\d{1,9}\\" + f.slice(-1) : a ? "[*+-]" : "\\" + f), { lineColumn: m, top: u, ahead: k } = s, S = [], y = false, L = !this.options.pedantic && this.fences === i.prototype.fences && !this.options.extensions?.block?.length, O = [];
        for (; e && (r = P.exec(e)) && !n.hr.test(e); ) {
          let T = "", R, C = 0, H = false, I = m?.(e.length) ?? 0, E = e;
          e = e.slice(r[0].length);
          let Z = tt(r[2]), ee = r[1].length, A = a ? $e(Z, ee) : et(Z, I + ee, t), ie = t.blankLine.test(A), D = ie ? tt(e) : "", ze = ie ? 1 : A.search(t.nonSpaceChar);
          ze > 4 && (ze = 1);
          let U = a ? 2 : ee + ze;
          if (a ? T = A.replace(t.leadingSpaceTab, "") : ie || (A = A.slice(ze), s.top && !s.inBlockquote && A.includes("	") && (A = ps(A, U, this.rules)), T = A), ie && t.blankLine.test(D)) do
            e = e.slice(D.length + 1), D = tt(e);
          while (e && t.blankLine.test(D));
          else if (e) {
            let qe = t.nextBulletRegex(U), Re = t.hrRegex(U), jt = t.fencesBeginRegex(U), Nt = (a ? t.pedanticHeadingBeginRegex : t.headingBeginRegex)(U), vt = t.htmlBeginRegex(U), Un = t.blockquoteBeginRegex(U), fe = false, B = a ? -2 : -1, Oe = 0, X = 0, Wt = false, Gt = true, Fe = 0, je = "";
            for (; e; ) {
              let pt = tt(e);
              if (D = a ? pt.replace(t.listReplaceNesting, "  ") : pt, qe.test(D) || Un.test(D) || jt.test(D) || Nt.test(D) || vt.test(D) || Re.test(D)) break;
              let ge = a ? D : et(D, 0, t), Te = ge.search(t.nonSpaceChar);
              if (Te >= U || t.blankLine.test(D)) T += `
` + ge.slice(U), fe = false;
              else {
                if (ie) break;
                let te = c && t.tableDelimiterRow.test(D);
                if (!a && !fe) {
                  let V = false, re = "";
                  for (let v of T.slice(Fe).split(`
`)) {
                    if (je = _n(je, v, this.rules), B === -2) continue;
                    let F = v.search(t.nonSpaceChar), Le = (B === -1 || X < 0) && !Gt;
                    if (Gt = F < 0, Fe += v.length + 1, re && (F < 0 || F >= B)) {
                      re = _n(re, v.slice(B), this.rules);
                      continue;
                    }
                    if (re = "", te && F < 0 && B > 0 && !Oe) {
                      V = true;
                      continue;
                    }
                    if (V && F >= B + 4) continue;
                    if (V = false, F < 0) {
                      B = -1;
                      continue;
                    }
                    let Q = v.slice(F);
                    if (te && (X = -1), B >= 0) {
                      let se = X >= 0 ? X : B;
                      if (F >= se + 4 || nt(Q, t, te) || te && t.blockquoteListItemStart.test(Q) && !t.listInterruptsParagraph.test(Q) || F >= B && X === B && En(Q, t) || Wt && F >= se && Q[0] === ">" && En(Q.replace(t.blockquoteSetextReplace2, ""), t)) continue;
                    }
                    B = -1;
                    let K = te ? $e(v, I + U) : v, [ae, Zt] = K.includes("	") ? [K, F] : An(K, Re, this.rules), We = ae.search(t.nonSpaceChar);
                    if (We < 0) continue;
                    let _e3 = ae.slice(We);
                    if (We < 4 && nt(_e3, t, te)) {
                      B = K.length - _e3.length;
                      let se = K.indexOf(">");
                      te && se >= 0 && se < B && (B = se), Oe = ae === K ? B + 4 : 0, X = Zt, Wt = se === Zt && K.lastIndexOf(">", B) === se, (Le && Q[0] !== ">" && !t.listInterruptsParagraph.test(Q) || n.def.test(_e3) || te && (K.includes("|") || K.includes(">"))) && (X = -1);
                    } else if (te && ae !== K && !t.blockquoteStart.test(K)) {
                      if (_e3[0] === "<") {
                        let se = ae + T.slice(Fe - 1);
                        n.html.exec(se)?.[0] === se && (re = "?");
                      } else re = t.blockquoteFenceOpen.exec(ae)?.[1] ?? "";
                      B = K.length - ae.length, Oe = 0, V = true;
                    } else We < 4 && "`~<".includes(_e3[0]) && (B = -2);
                  }
                  if (re || je && je !== "?") break;
                  if (t.onlyMarkers.test(A) && (k ? k.depth < 2 : fs(this))) {
                    let v = xe(T), F = 2 * T.length + 100, Le = k ? 0 : Mn.get(o) ?? 2e4, Q = k ?? { left: F + Le - C, depth: 0 };
                    if (v.length <= Q.left) {
                      let K = ds(this.lexer, v, Q, R || te || c && Hn(v, t) ? (ae) => R?.has(v.length - ae) ? -1 : I + U : void 0);
                      if (k || (C = F - Math.max(Q.left - Le, 0), Q.left < Le && Mn.set(o, Math.max(Q.left, 0))), !K) {
                        H = !!te && v.includes("	");
                        break;
                      }
                    }
                  }
                  V && (B = -1);
                }
                let ke = A;
                if (!a && !T.includes(`
`) && !A.includes("	") && ([ke] = An(A, Re, this.rules), t.blankLine.test(ke))) break;
                let dt = !fe && ke.replace(t.tabCharGlobal, "    ").search(t.nonSpaceChar) >= 4;
                if (!fe) {
                  if (dt && B < 0 || jt.test(ke) || Nt.test(ke) || vt.test(ke) || Re.test(ke)) break;
                  if (!a) {
                    let V = A.replace(t.nestedContainerMarkers, "");
                    if (n.fences.test(V) || n.heading.test(V) || n.hr.test(V)) break;
                  }
                }
                let Qn = !a && t.listSetextUnderline.test(D) && (dt || fe || !D.includes("	") && n.lheading.test(`${A}
${D}`)), Ne = ge.slice(Te), ve = Qn ? " ".repeat(dt ? Oe : B >= 0 && !Oe ? 0 : 4) + D.trimStart() : D;
                if (te) (R ?? (R = /* @__PURE__ */ new Set())).add(T.length + 1), ve = D.trimStart();
                else if (B >= 0 && !Oe && X >= 0 && Te >= 4 && X + 4 <= Te + U) ve = !l && B > X && nt(Ne, t) ? Ne : " ".repeat(Math.max(X + 4, B > X ? Te : 0)) + Ne;
                else {
                  let V = !a && !fe && ge.startsWith("    ") ? n.list.exec(A) : null;
                  if (V?.[2]) {
                    let re = V[1].length, v = et(V[2], re, t), F = v.search(t.nonSpaceChar);
                    F > 0 && F <= 4 && !t.nestedBlockMarker.test(v.slice(F)) && Te >= re + F && t.listInterruptsParagraph.test(ge.slice(re + F)) && (ve = `    ${ge}`);
                  }
                  nt(Ne, t) || (X = -1);
                }
                T += `
` + ve, Fe = T.length + 1, fe = true;
              }
              ie = t.blankLine.test(D), e = e.slice(pt.length + 1), A = ge.slice(U);
            }
          }
          let Ft = E.slice(0, E.length - e.length);
          if (h.loose || (h.loose = y, y = t.doubleBlankLine.test(Ft)), R || H || c && Hn(T, t)) {
            let qe = h.items.length;
            S[qe] = (Re) => R?.has(h.items[qe].text.length - Re) ? -1 : I + U;
          }
          h.items.push({ type: "list_item", raw: Ft, task: !!l && t.listIsTask.test(T), loose: false, text: T, tokens: [] }), L && O.push(U);
        }
        let g = h.items.at(-1);
        if (g) g.raw = xe(g.raw), g.text = xe(g.text);
        else return;
        if (h.raw = xe(p.slice(0, p.length - e.length)), k && e) return h;
        let _ = [];
        for (let T = k ? h.items.length - 1 : 0; T < h.items.length; T++) {
          let R = h.items[T];
          s.top = false, _.push(o.length), s.lineColumn = S[T];
          try {
            Bn(s, R.text.length), R.tokens = this.lexer.blockTokens(R.text, []);
          } finally {
            s.lineColumn = m, s.top = u;
          }
          if (k) return h;
          if (L && R.raw.includes("	") && R.tokens.some((C) => C.type === "code") && cs(R.tokens, R.text, R.raw, O[T], t), !h.loose) {
            for (let C of R.tokens) if (C.type === "space" && t.anyLine.test(C.raw)) {
              h.loose = true;
              break;
            }
          }
        }
        for (let T = 0; T < h.items.length; T++) {
          let R = h.items[T], C = R.tokens[0];
          if (R.task && (C?.type === "text" || C?.type === "paragraph")) {
            R.text = R.text.replace(t.listReplaceTask, ""), C.raw = C.raw.replace(t.listReplaceTask, ""), C.text = C.text.replace(t.listReplaceTask, "");
            for (let I = _[T]; I < o.length; I++) if (o[I].tokens === C.tokens) {
              o[I].src = o[I].src.replace(t.listReplaceTask, "");
              break;
            }
            let H = t.listTaskCheckbox.exec(R.raw);
            if (H) {
              let I = { type: "checkbox", raw: H[0] + " ", checked: H[0][1] === "x" || H[0][1] === "X" };
              R.checked = I.checked, h.loose ? C.tokens ? (C.raw = I.raw + C.raw, C.text = I.raw + C.text, C.tokens.unshift(I)) : R.tokens.unshift({ type: "paragraph", raw: I.raw, text: I.raw, tokens: [I] }) : R.tokens.unshift(I);
            }
          } else R.task && (R.task = false);
          if (h.loose) {
            R.loose = true;
            for (let H of R.tokens) H.type === "text" && (H.type = "paragraph");
          }
        }
        return h;
      }
    }
    html(e) {
      let n = this.rules.block.html.exec(e);
      if (n) {
        let t = this.lexer.state.lastToken?.type;
        if (!this.options.pedantic && (t === "paragraph" || t === "text" || t === "def") && !this.rules.other.htmlBeginRegex(4).test(e)) return;
        let r = Ct(n[0]), s = r === n[0] ? r : r + `
`;
        return { type: "html", block: true, raw: r, pre: n[1] === "pre" || n[1] === "script" || n[1] === "style", text: s };
      }
    }
    def(e) {
      let n = this.rules.block.def.exec(e);
      if (n) {
        if (!this.rules.other.startAngleBracket.test(n[2]) && It(n[2], "()") !== -1) return;
        let t = Ie(n[1], this.options.pedantic), r = n[2] ? n[2].replace(this.rules.other.hrefBrackets, "$1").replace(this.rules.inline.anyPunctuation, "$1") : "", s = n[3] ? n[3].substring(1, n[3].length - 1).replace(this.rules.inline.anyPunctuation, "$1") : n[3];
        return { type: "def", tag: t, raw: Y(n[0], `
`), href: r, title: s };
      }
    }
    table(e) {
      let { block: n, other: t } = this.rules, r;
      if (this.options.gfm && !this.options.pedantic) {
        let p = e.includes(`
`) && t.tableHeader.exec(e);
        if (!p) return;
        if (r = st(p, this.rules), !r || rt(e, this.lexer?.state)) {
          this.lexer && (this.lexer.state.rejectedTable = p[0]);
          return;
        }
      }
      let s = n.table.exec(e);
      if (!s || (r ?? (r = st(s, this.rules)), !r)) return;
      let [o, a] = r, l = s[3] && t.tableContent.test(s[3]) ? s[3].replace(t.tableRowBlankLine, "").split(`
`) : [], c = a.map((p) => t.tableAlignRight.test(p) ? "right" : t.tableAlignCenter.test(p) ? "center" : t.tableAlignLeft.test(p) ? "left" : null), d = (p, f) => p.map((b, h) => ({ text: b, tokens: this.lexer.inline(b), header: f, align: c[h] }));
      return { type: "table", raw: Y(s[0], `
`), header: d(o, true), align: c, rows: l.map((p) => d(Ke(p, o.length), false)) };
    }
    lheading(e) {
      let { block: n, other: t } = this.rules, s = (!this.options.pedantic && this.lexer?.state.lastToken?.type === "def" ? n.lheadingAfterDef : n.lheading).exec(e);
      if (s) {
        if (this.options.gfm && !this.options.pedantic && t.tableDelimiter.test(s[1])) for (let a = 0, l; (l = s[1].indexOf(`
`, a)) >= 0; a = l + 1) {
          let c = t.tableHeader.exec(s[1].slice(a));
          if (c && !rt(e.slice(a), this.lexer?.state)) {
            if (st(c, this.rules)) {
              this.lexer && (this.lexer.state.lheadingTableStop = e.length - a);
              return;
            }
            break;
          }
        }
        let o = s[1].trim();
        return !this.options.pedantic && o.includes(`
`) && (o = o.replace(t.setextContinuationIndent, `
`)), { type: "heading", raw: Y(s[0], `
`), depth: s[2].charAt(0) === "=" ? 1 : 2, text: o, tokens: this.lexer.inline(o) };
      }
    }
    paragraph(e) {
      let { block: n, other: t } = this.rules, r = this.lexer.state.rejectedTable, o = (r && e.startsWith(r) ? on(n.paragraph) : n.paragraph).exec(e);
      if (o) {
        let a = o[1].endsWith(`
`) ? o[1].slice(0, -1) : o[1], l = a.indexOf(`
`) === -1 && a.charCodeAt(0) > 32 ? a : a.replace(t.leadingSpaceTabGlobal, "");
        return { type: "paragraph", raw: o[0], text: l, tokens: this.lexer.inline(l) };
      }
    }
    text(e) {
      let { block: n, other: t } = this.rules, r = n.text.exec(e);
      if (r) {
        let s = this.lexer?.state, o = this.options.gfm && !this.options.pedantic, a = t.textIndentedContinuation.exec(e.slice(r[0].length))?.[0] ?? "", l = r[0] + a;
        if (a && o) {
          let d = l.lastIndexOf(`
`), p = e.slice(d + 1);
          st(t.tableHeader.exec(p), this.rules) && !rt(p, s) && (l = l.slice(0, d));
        }
        let c = l;
        return o && (a || rt(e, s) || s?.lastToken?.type === "text" && (s.inBlockquote || n.code.test(l))) ? c = l.replace(t.leadingSpaceTabGlobal, "") : a && (c = r[0] + a.replace(t.codeRemoveIndent, "")), { type: "text", raw: l, text: c, tokens: this.lexer.inline(c) };
      }
    }
    escape(e) {
      if (e.charCodeAt(0) !== 92) return;
      let n = this.rules.inline.escape.exec(e);
      if (n) return { type: "escape", raw: n[0], text: n[1] };
    }
    tag(e) {
      if (e.charCodeAt(0) !== 60) return;
      if (this.rules.inline.tag === at) {
        let t = At(this, e);
        if (t && !Ee(t, t.src.length - e.length)) return;
      }
      let n = this.rules.inline.tag.exec(e);
      if (n) return !this.lexer.state.inLink && this.rules.other.startATag.test(n[0]) ? this.lexer.state.inLink = true : this.lexer.state.inLink && this.rules.other.endATag.test(n[0]) && (this.lexer.state.inLink = false), !this.lexer.state.inRawBlock && this.rules.other.startPreScriptTag.test(n[0]) ? this.lexer.state.inRawBlock = true : this.lexer.state.inRawBlock && this.rules.other.endPreScriptTag.test(n[0]) && (this.lexer.state.inRawBlock = false), { type: "html", raw: n[0], inLink: this.lexer.state.inLink, inRawBlock: this.lexer.state.inRawBlock, block: false, text: n[0] };
    }
    link(e) {
      if (this.lexer.state.linkParenPossible === false) return;
      let n = e.charCodeAt(0);
      if (n !== 91 && n !== 33) return;
      let t = this.rules.inline.link.exec(e);
      if (t) {
        let r = t[0].charAt(0) === "!" ? 2 : 1;
        if (!this.options.pedantic && $n(e, t[1], r, this.rules, this)) return;
        let s = t[2];
        if (!this.options.pedantic && this.rules.other.startAngleBracket.test(s)) {
          if (!this.rules.other.endAngleBracket.test(s)) return;
          let c = Y(s.slice(0, -1), "\\");
          if ((s.length - c.length) % 2 === 0) return;
        } else {
          let c = It(t[2], "()");
          if (c === -2) return;
          if (c > -1) {
            let p = (t[0].charAt(0) === "!" ? 5 : 4) + t[1].length + c;
            t[2] = t[2].substring(0, c), t[0] = t[0].substring(0, p).trim(), t[3] = "";
          }
        }
        let o = Y(t[0].slice(0, -1), "\\");
        if ((t[0].length - o.length) % 2 === 0) return;
        let a = t[2], l = "";
        if (this.options.pedantic) {
          let c = this.rules.other.pedanticHrefTitle.exec(a);
          c && (a = c[1], l = c[3]);
        } else l = t[3] ? t[3].slice(1, -1) : "";
        return this.options.pedantic && (a = a.trim()), this.rules.other.startAngleBracket.test(a) && (this.options.pedantic && !this.rules.other.endAngleBracket.test(s.trim()) ? a = a.slice(1) : a = a.slice(1, -1)), Ln(t, { href: a && a.replace(this.rules.inline.anyPunctuation, "$1"), title: l && l.replace(this.rules.inline.anyPunctuation, "$1") }, t[0], this.lexer, this.rules);
      }
    }
    reflink(e, n) {
      let t = e.charCodeAt(0);
      if (t !== 91 && t !== 33) return;
      let r;
      if ((r = this.rules.inline.reflink.exec(e)) || (r = this.rules.inline.nolink.exec(e))) {
        let s = r[0].charAt(0) === "!" ? 2 : 1;
        if (!this.options.pedantic && $n(e, r[1], s, this.rules, this)) return;
        let o = n[Ie(r[2] || r[1], this.options.pedantic)];
        if (!o) {
          let a = r[0].charAt(0);
          return this.lexer.state.inRawBlock ? { type: "text", raw: a, text: a, escaped: true } : { type: "text", raw: a, text: a };
        }
        return Ln(r, o, r[0], this.lexer, this.rules);
      }
    }
    emStrong(e, n, t = "") {
      let r = e[0];
      if (r !== "*" && r !== "_") return;
      let s = n.length - e.length, o = Xe(this, n, r);
      if (o <= s) return;
      let a = this.rules.inline.emStrongLDelim.exec(e);
      if (!a || !a[1] && !a[2] && !a[3] && !a[4]) return;
      let l = t === r, c = s;
      for (; !this.options.pedantic && c > 0 && n[c - 1] === r; ) c--;
      let d = [...n.slice(Math.max(0, c - 2), c)].at(-1) ?? "", p = d === "*" || d === "_" || this.rules.inline.punctuation.test(d);
      c < s && (t = d);
      let f = c < s ? p : t === "*" || t === "_" || this.rules.inline.punctuation.test(t);
      if (a[4] && this.rules.other.unicodeAlphaNumeric.test(t)) return;
      let b = a[1] || a[3] || "";
      if (!b || !t || f) {
        let h = [...a[0]].length - 1, P, m, u = h, k = 0, S = 0, y = 0, L = 0, O = r === "*" ? "_" : "*", g = s - c + h, _ = !this.options.pedantic && !!d.trim() && (!!b || r === "*" && !p), T = r === "*" ? this.rules.inline.emStrongRDelimAst : this.rules.inline.emStrongRDelimUnd, R = s + h;
        if (o < R) return;
        n = n.slice(-1 * e.length + h);
        let C = o - R;
        for (T.lastIndex = 0; (a = T.exec(n)) !== null && !(a.index > C); ) {
          if (P = a[1] || a[2] || a[3] || a[4] || a[5] || a[6], !P) continue;
          m = [...P].length;
          let H = m > u - h, I = m <= S && !!((y + m) % 3 || !(y % 3 || m % 3));
          if (I) {
            for (; L < a.index && n[L] !== O; ) L++;
            I = L >= a.index;
          }
          if (a[3] || a[4]) {
            u += m;
            continue;
          } else if ((a[5] || a[6] || _ && H) && g % 3 && !((g + m) % 3)) {
            if (l && (a[5] || a[6])) break;
            I ? (k -= m, S -= m) : (k += m, !this.options.pedantic && (a[5] || a[6]) && (S += m, y = m));
            continue;
          }
          if (I && u <= m) {
            if (m !== S || T.lastIndex > C) break;
            S = 0, k -= m, C = n.indexOf(r, T.lastIndex);
            continue;
          }
          if (u -= m, H && (S = 0), u > 0) continue;
          m = Math.min(m, m + u + k);
          let E = [...a[0]][0].length, Z = e.slice(0, h + a.index + E + m);
          if (Math.min(h, m) % 2) {
            let A = Z.slice(1, -1);
            return { type: "em", raw: Z, text: A, tokens: this.lexer.inlineTokens(A) };
          }
          let ee = Z.slice(2, -2);
          return { type: "strong", raw: Z, text: ee, tokens: this.lexer.inlineTokens(ee) };
        }
      }
    }
    codespan(e) {
      if (e.charCodeAt(0) !== 96) return;
      let n = this.rules.inline.code === Dn ? yn(this, e) : void 0, t = n ? Ye(e, 0) : 0;
      if (n?.unclosed?.has(t)) return;
      let r = this.rules.inline.code.exec(e);
      if (!r) {
        n && (n.unclosed ?? (n.unclosed = /* @__PURE__ */ new Set())).add(t);
        return;
      }
      let s = r[2].replace(this.rules.other.newLineCharGlobal, " "), o = this.rules.other.nonSpaceChar.test(s), a = this.rules.other.startingSpaceChar.test(s) && this.rules.other.endingSpaceChar.test(s);
      return o && a && (s = s.substring(1, s.length - 1)), { type: "codespan", raw: r[0], text: s };
    }
    br(e) {
      let n = e.charCodeAt(0);
      if (n !== 32 && n !== 92 && n !== 10) return;
      let t = this.rules.inline.br.exec(e);
      if (t) return { type: "br", raw: t[0] };
    }
    del(e, n, t = "") {
      if (e.charCodeAt(0) !== 126) return;
      let r = n.length - e.length, s = Ve(this, n);
      if (s <= r) return;
      let o = this.rules.inline.delLDelim.exec(e);
      if (!o) return;
      if (!(o[1] || "") || !t || t === "*" || t === "_" || r > 0 && n[r - 1] === "_" || this.rules.inline.punctuation.test(t)) {
        let l = [...o[0]].length - 1, c, d, p = l, f = this.rules.inline.delRDelim, b = r + l;
        if (s < b) return;
        n = n.slice(-1 * e.length + l);
        let h = s - b;
        for (f.lastIndex = 0; (o = f.exec(n)) !== null && !(o.index > h); ) {
          if (c = o[1] || o[2] || o[3] || o[4] || o[5] || o[6], !c || (d = [...c].length, d !== l)) continue;
          if (o[3] || o[4]) {
            p += d;
            continue;
          }
          if (p -= d, p > 0) continue;
          d = Math.min(d, d + p);
          let P = [...o[0]][0].length, m = e.slice(0, l + o.index + P + d), u = m.slice(l, -l);
          return { type: "del", raw: m, text: u, tokens: this.lexer.inlineTokens(u) };
        }
      }
    }
    autolink(e) {
      if (e.charCodeAt(0) !== 60) return;
      let n = this.rules.inline.autolink.exec(e);
      if (n) {
        let t, r;
        return n[2] === "@" ? (t = n[1], r = "mailto:" + t) : (t = n[1], r = t), { type: "link", raw: n[0], text: t, href: r, autolink: true, tokens: [{ type: "text", raw: t, text: t }] };
      }
    }
    url(e) {
      let n;
      if (n = this.rules.inline.url.exec(e)) {
        let t = n[2] === "@", r = t ? n[0] : n[0].slice(0, Tn(n[0])), s = !n[1] && r.includes("\\") ? r.replace(this.rules.inline.anyPunctuation, "$1") : r, o = s;
        return t ? o = "mailto:" + s : n[1] === "www." && (o = "http://" + s), { type: "link", raw: r, text: s, href: o, autolink: true, tokens: [{ type: "text", raw: s, text: s }] };
      }
    }
    inlineText(e) {
      return Bt(e, this.rules.inline.text, this.lexer.state.inRawBlock);
    }
  };
  var { prototype: J } = z;
  var ot = { space: J.space, code: J.code, fences: J.fences, heading: J.heading, hr: J.hr, blockquote: J.blockquote, list: J.list, html: J.html, def: J.def, table: J.table, lheading: J.lheading, paragraph: J.paragraph, text: J.text };
  var Me = {};
  function fs(i2) {
    let { lexer: e } = i2, n = e.options?.extensions;
    if (e.tokenizer !== i2 || n?.block?.length || n?.startBlock?.length || e.blockTokens !== Me.blockTokens || e.inline !== Me.inline) return false;
    for (let t in ot) {
      let r = t;
      if (i2[r] !== ot[r]) return false;
    }
    return true;
  }
  function Bt(i2, e, n) {
    let t = e.exec(i2);
    if (t) return { type: "text", raw: t[0], text: n ? t[0] : On(t[0]), escaped: n };
  }
  var qn = 9;
  var Fn = 10;
  var Be = 32;
  var jn = 33;
  var gs = 35;
  var He = 42;
  var ks = 43;
  var Nn = 45;
  var ms = 48;
  var xs = 57;
  var lt = 60;
  var bs = 62;
  var Rs = 70;
  var Os = 72;
  var ut = 91;
  var vn = 92;
  var Ht = 95;
  var Wn = 96;
  var Ts = 102;
  var ws = 104;
  var Ps = 109;
  var Ss = 119;
  var ys = 120;
  var ct = 126;
  var Cs = { ...de.normal };
  var Is = { ...de.gfm };
  var Ls = { ...de.pedantic };
  var _s = { ...G.normal };
  var As = { ...G.gfm };
  var Es = { ...G.breaks };
  var $s = { ...G.pedantic };
  var Ms = G.normal.blockSkip;
  var M = { ...ot, emStrong: z.prototype.emStrong, del: z.prototype.del, escape: z.prototype.escape, tag: z.prototype.tag, link: z.prototype.link, reflink: z.prototype.reflink, codespan: z.prototype.codespan, br: z.prototype.br, autolink: z.prototype.autolink, url: z.prototype.url, inlineText: z.prototype.inlineText };
  function Bs(i2) {
    if (!i2) return false;
    for (let e in i2) if (Object.hasOwn(i2, e)) return true;
    return false;
  }
  function Hs(i2) {
    let { backtickRunOrEscape: e } = w, n = /* @__PURE__ */ new Set(), t = "", r = 0, s;
    for (e.lastIndex = 0; s = e.exec(i2); ) {
      let o = s.index, a = s[0].length;
      if (s[1]) t += i2.slice(r, o) + "+".repeat(a), r = o + a;
      else if (!n.has(a)) {
        let l = Je(i2, o + a, a);
        l === -1 ? n.add(a) : (t += i2.slice(r, o + a) + i2.slice(o + a, l).replaceAll("`", "+"), r = l, e.lastIndex = l + a);
      }
    }
    return t + i2.slice(r);
  }
  var Dt = /* @__PURE__ */ new WeakSet();
  function Gn(i2, e, n) {
    let t = n || W, r = t.tokenizer;
    if (e && i2.includes("\r") && (i2 = i2.replace(w.carriageReturn, `
`)), !r && !t.extensions && !t.hooks?.emStrongMask) {
      let c = new q(n);
      return e ? c.inlineTokens(i2) : c.lex(i2);
    }
    let s = r?.lexer, o = r?.options, a = r?.rules, l = new q(n);
    Dt.add(l);
    try {
      return e ? l.inlineTokens(i2) : l.lex(i2);
    } finally {
      Dt.delete(l), r && s && o && a && Dt.has(s) && (r.lexer = s, r.options = o, r.rules = a);
    }
  }
  var _e, _t2, _q_instances, n_fn, i_fn, a_fn, s_fn, o_fn, l_fn, u_fn, r_fn, _a;
  var q = (_a = class {
    constructor(e) {
      __privateAdd(this, _q_instances);
      __publicField(this, "tokens");
      __publicField(this, "options");
      __publicField(this, "state");
      __publicField(this, "inlineQueue");
      __publicField(this, "tokenizer");
      __privateAdd(this, _e);
      __privateAdd(this, _t2, false);
      this.tokens = [], this.tokens.links = /* @__PURE__ */ Object.create(null), this.options = e || W, this.options.tokenizer = this.options.tokenizer || new z(), this.tokenizer = this.options.tokenizer, this.tokenizer.options = this.options, this.tokenizer.lexer = this, this.inlineQueue = [], this.state = { inLink: false, inRawBlock: false, linkEmitted: false, linkParenPossible: true, top: true, inBlockquote: false };
      let n = { other: w, block: de.normal, inline: G.normal };
      this.options.pedantic ? (n.block = de.pedantic, n.inline = G.pedantic) : this.options.gfm && (n.block = de.gfm, this.options.breaks ? n.inline = G.breaks : n.inline = G.gfm), this.tokenizer.rules = n;
    }
    static get rules() {
      return { block: de, inline: G };
    }
    static lex(e, n) {
      return Gn(e, false, n);
    }
    static lexInline(e, n) {
      return Gn(e, true, n);
    }
    lex(e) {
      e.includes("\r") && (e = e.replace(w.carriageReturn, `
`)), this.blockTokens(e, this.tokens);
      for (let n = 0; n < this.inlineQueue.length; n++) {
        let t = this.inlineQueue[n];
        this.state.inRawBlock = false, this.state.inLink = false, this.inlineTokens(t.src, t.tokens);
      }
      return this.inlineQueue = [], this.tokens;
    }
    blockTokens(e, n = [], t = false) {
      let r = this.tokenizer;
      r.lexer = this;
      let s = this.state.lastToken, o = this.state.top, a = this.options.pedantic;
      a && (e = e.replace(w.tabCharGlobal, "    ").replace(w.spaceLine, ""));
      let l = false, c = 0, d = 1 / 0, p, f = this.options.gfm && !a, b = f && r.paragraph === M.paragraph, h = r.rules.block, P = a ? Ls : this.options.gfm ? Is : Cs, m = h.newline === P.newline && h.code === P.code && h.fences === P.fences && h.heading === P.heading && h.hr === P.hr && h.blockquote === P.blockquote && h.list === P.list && h.html === P.html && h.def === P.def && h.table === P.table && h.lheading === P.lheading && h.lheadingAfterDef === P.lheadingAfterDef && h.text === P.text && r.space === M.space && r.code === M.code && r.fences === M.fences && r.heading === M.heading && r.hr === M.hr && r.blockquote === M.blockquote && r.list === M.list && r.html === M.html && r.def === M.def && r.table === M.table && r.lheading === M.lheading;
      for (; e; ) {
        if (e.length < d) d = e.length;
        else {
          __privateMethod(this, _q_instances, r_fn).call(this, e.charCodeAt(0));
          break;
        }
        this.state.lastToken = n.at(-1);
        let u;
        if (this.options.extensions?.block?.some((g) => (u = g.call({ lexer: this }, e, n)) ? (e = e.substring(u.raw.length), n.push(u), l = false, true) : false)) continue;
        let k = 0, S = 0, y = 0;
        if (m) if (S = e.charCodeAt(0), S === Be) {
          for (k = 1; k < 4 && e.charCodeAt(k) === Be; ) k++;
          y = k < 4 ? e.charCodeAt(k) : Be;
        } else y = S;
        if ((!m || S === Fn || S === Be || S === qn) && (u = r.space(e))) {
          e = e.substring(u.raw.length);
          let g = n.at(-1);
          u.raw.length === 1 && g !== void 0 ? (g.raw += u.raw, g === __privateGet(this, _e) && __privateSet(this, _t2, u.raw === `
`)) : (n.push(u), l = false);
          continue;
        }
        if ((!m || k === 4 || y === qn) && (u = r.code(e))) {
          e = e.substring(u.raw.length);
          let g = n.at(-1);
          g?.type === "paragraph" || g?.type === "text" ? (__privateMethod(this, _q_instances, n_fn).call(this, g, u.raw), g.text += `
` + Y(u.text, `
`).replace(w.leadingSpaceTabGlobal, ""), this.inlineQueue.at(-1).src = g.text, l && u.raw.includes(`
`) && w.lheadingContInterrupt.test(u.raw) && (l = false)) : (n.push(u), l = false);
          continue;
        }
        if ((!m || !a && k < 4 && (y === Wn || y === ct)) && (u = r.fences(e))) {
          e = e.substring(u.raw.length), n.push(u), l = false;
          continue;
        }
        if ((!m || k < 4 && y === gs) && (u = r.heading(e))) {
          e = e.substring(u.raw.length), n.push(u), l = false;
          continue;
        }
        if ((!m || k < 4 && (y === Nn || y === Ht || y === He)) && (u = r.hr(e))) {
          e = e.substring(u.raw.length), n.push(u), l = false;
          continue;
        }
        if ((!m || k < 4 && y === bs) && (u = r.blockquote(e))) {
          e = e.substring(u.raw.length), n.push(u), l = false;
          continue;
        }
        if ((!m || k < 4 && (y === He || y === ks || y === Nn || y >= ms && y <= xs)) && (u = r.list(e))) {
          e = e.substring(u.raw.length), n.push(u), l = false;
          continue;
        }
        if ((!m || (a ? k === 4 || y === lt : k < 4 && y === lt)) && (u = r.html(e))) {
          e = e.substring(u.raw.length), n.push(u), l = false;
          continue;
        }
        if ((!m || (a ? k === 4 || y === ut : k < 4 && y === ut)) && (u = r.def(e))) {
          e = e.substring(u.raw.length);
          let g = n.at(-1);
          g?.type === "paragraph" || g?.type === "text" ? (__privateMethod(this, _q_instances, n_fn).call(this, g, u.raw), g.text += `
` + u.raw.replace(w.leadingSpaceTabGlobal, ""), this.inlineQueue.at(-1).src = g.text, l && u.raw.includes(`
`) && w.lheadingContInterrupt.test(u.raw) && (l = false)) : (this.tokens.links[u.tag] || (this.tokens.links[u.tag] = { href: u.href, title: u.title }), n.push(u), l = false);
          continue;
        }
        let L;
        if ((!m || f && (L = e.indexOf(`
`) !== -1)) && (u = r.table(e))) {
          e = e.substring(u.raw.length), n.push(u), l = false;
          continue;
        }
        if (l && e.length < c && (l = false, c = 0), !l && (!m || (L ?? e.indexOf(`
`) !== -1))) {
          if (u = r.lheading(e)) {
            e = e.substring(u.raw.length), n.push(u), c = 0;
            continue;
          }
          this.state.lheadingTableStop ? (c = this.state.lheadingTableStop, this.state.lheadingTableStop = void 0) : c = 0;
        }
        let O = e;
        if (this.options.extensions?.startBlock) {
          let g = 1 / 0, _ = e.slice(1), T;
          this.options.extensions.startBlock.forEach((R) => {
            T = R.call({ lexer: this }, _), typeof T == "number" && T >= 0 && (g = Math.min(g, T));
          }), g < 1 / 0 && g >= 0 && (O = e.substring(0, g + 1));
        }
        if (this.state.top && (u = r.paragraph(O))) {
          let g = n.at(-1);
          (t || g === p && b) && g?.type === "paragraph" ? (__privateMethod(this, _q_instances, n_fn).call(this, g, u.raw), g.text += `
` + u.text, this.inlineQueue.pop(), this.inlineQueue.at(-1).src = g.text, p = g) : (n.push(u), p = u), t = O.length !== e.length, e = e.substring(u.raw.length), l = false;
          continue;
        }
        if (u = r.text(e)) {
          e = e.substring(u.raw.length), e.indexOf(`
`, 1) !== -1 && !a && m && r.text === M.text && (l ? w.lheadingLineInterrupt.test(u.raw) && (l = false) : !w.lheadingStartBlocker.test(u.raw) && !w.lheadingLineInterrupt.test(u.raw) && (l = true));
          let g = n.at(-1);
          g?.type === "text" ? (__privateMethod(this, _q_instances, n_fn).call(this, g, u.raw), g.text += `
` + u.text, this.inlineQueue.pop(), this.inlineQueue.at(-1).src = g.text) : n.push(u);
          continue;
        }
        if (e) {
          __privateMethod(this, _q_instances, r_fn).call(this, e.charCodeAt(0));
          break;
        }
      }
      return this.state.top = o, this.state.rejectedTable = void 0, this.state.lastToken = s, n;
    }
    inline(e, n = []) {
      return this.inlineQueue.push({ src: e, tokens: n }), n;
    }
    inlineTokens(e, n = []) {
      this.tokenizer.lexer = this;
      let t = this.state.linkParenPossible;
      this.state.linkParenPossible = e.includes(")");
      try {
        return __privateMethod(this, _q_instances, a_fn).call(this, e, n);
      } finally {
        this.state.linkParenPossible = t;
      }
    }
  }, _e = new WeakMap(), _t2 = new WeakMap(), _q_instances = new WeakSet(), n_fn = function(e, n) {
    let t = e === __privateGet(this, _e) ? __privateGet(this, _t2) : e.raw.endsWith(`
`);
    e.raw += (t ? "" : `
`) + n, __privateSet(this, _e, e), __privateSet(this, _t2, n.length > 0 ? n.endsWith(`
`) : true);
  }, i_fn = function(e) {
    if (!e.includes("[")) return false;
    let n = this.tokenizer.rules.inline.link;
    for (let t of e.matchAll(this.tokenizer.rules.inline.blockSkip)) if (n.test(t[0]) && e.charAt(t.index - 1) !== "!") return true;
    for (let t of e.matchAll(this.tokenizer.rules.inline.reflinkSearch)) {
      let r = t[0], s = r.lastIndexOf("[");
      if (!(r.charAt(0) === "!" || !Object.hasOwn(this.tokens.links, Ie(r.slice(s + 1, -1), this.options.pedantic))) && !(s > 1 && __privateMethod(this, _q_instances, i_fn).call(this, r.slice(1, s - 1)))) return true;
    }
    return false;
  }, a_fn = function(e, n) {
    let t = e.includes("*") || e.includes("_") || e.includes("~"), r = e.indexOf("<"), s = r !== -1 && e.indexOf("<", r + 1) !== -1 ? { src: e, currentSrc: e } : void 0, o = e.includes("\\`") ? { currentSrc: e } : void 0, a = this.tokenizer, l = a.emStrong === M.emStrong && a.del === M.del, c = l && a.escape === M.escape && a.tag === M.tag && a.link === M.link && a.reflink === M.reflink && a.codespan === M.codespan && a.br === M.br && a.autolink === M.autolink, d = a.rules.inline, p = this.options.pedantic ? $s : this.options.gfm ? this.options.breaks ? Es : As : _s, f = c && d.escape === p.escape && d.tag === p.tag && d.link === p.link && d.reflink === p.reflink && d.nolink === p.nolink && d.emStrongLDelim === p.emStrongLDelim && d.code === p.code && d.br === p.br && d.delLDelim === p.delLDelim && d.autolink === p.autolink, b = t || this.options.hooks?.emStrongMask || !l || d.emStrongLDelim !== p.emStrongLDelim || d.delLDelim !== p.delLDelim ? __privateMethod(this, _q_instances, u_fn).call(this, e, o !== void 0, s) : e;
    if (!t && !s && !o) return __privateMethod(this, _q_instances, o_fn).call(this, e, b, n, false, f);
    let h = t && f && !this.options.extensions?.inline?.length && a.url === M.url && a.inlineText === M.inlineText;
    wn(a, t ? b : void 0, s, o);
    try {
      return __privateMethod(this, _q_instances, o_fn).call(this, e, b, n, h, f, s, o);
    } finally {
      Pn(a);
    }
  }, s_fn = function(e, n) {
    let t = e.at(-1);
    t?.type === "text" && !!t.escaped === this.state.inRawBlock ? (t.raw += n, t.text += n) : e.push({ type: "text", raw: n, text: n, escaped: this.state.inRawBlock });
  }, o_fn = function(e, n, t, r, s, o, a) {
    let l = this.tokenizer, c = l.url === M.url && l.inlineText === M.inlineText && mn(l.rules.inline), d = e.length, p = c && e.includes("@") ? e.matchAll(c.bare) : void 0, f = p?.next().value, b = false, h = "", P = 1 / 0, m = -1;
    for (; e; ) {
      if (o && (o.currentSrc = e), a && (a.currentSrc = e), e.length < P) P = e.length;
      else {
        __privateMethod(this, _q_instances, r_fn).call(this, e.charCodeAt(0));
        break;
      }
      b || (h = ""), b = false;
      let u;
      if (this.options.extensions?.inline?.some((O) => (u = O.call({ lexer: this }, e, t)) ? (e = e.substring(u.raw.length), t.push(u), true) : false)) continue;
      let k = e.charCodeAt(0);
      if ((!s || k === vn) && (u = l.escape(e))) {
        e = e.substring(u.raw.length), t.push(u);
        continue;
      }
      if ((!s || k === lt) && (u = l.tag(e))) {
        e = e.substring(u.raw.length), t.push(u);
        continue;
      }
      if ((!s || k === ut || k === jn) && (u = l.link(e))) {
        e = e.substring(u.raw.length), t.push(u);
        continue;
      }
      if ((!s || k === ut || k === jn) && (u = l.reflink(e, this.tokens.links))) {
        e = e.substring(u.raw.length);
        let O = t.at(-1);
        u.type === "text" && O?.type === "text" && !!O.escaped == !!u.escaped ? (O.raw += u.raw, O.text += u.text) : t.push(u);
        continue;
      }
      if (r && (k === He || k === Ht)) {
        let O = k === He ? "*" : "_", g = n.length - e.length, _ = Xe(l, n, O);
        if (_ <= g || g >= m) {
          let T = false;
          if (O === "_" && p && !this.state.inLink) {
            for (; f && f.index + f[0].length <= g; ) f = p.next().value;
            T = !!f && f.index + f[1].length <= g;
          }
          if (!T) {
            let R = 1;
            for (; R < e.length && e.charCodeAt(R) === k; ) R++;
            if (_ <= g) {
              __privateMethod(this, _q_instances, s_fn).call(this, t, e.substring(0, R)), e = e.substring(R), h = O, b = true;
              continue;
            }
            if (m = g + R, R > 2) {
              let C = Sn(l, n, O, g + R), H = R - C;
              if (H > 0) {
                __privateMethod(this, _q_instances, s_fn).call(this, t, e.slice(0, H)), e = e.slice(H), O !== "_" && (h = O), b = true;
                continue;
              }
            }
          }
        }
      } else if (r && k === ct) {
        let O = n.length - e.length;
        if (Ve(l, n) <= O) {
          let _ = 1;
          for (; _ < e.length && e.charCodeAt(_) === ct; ) _++;
          __privateMethod(this, _q_instances, s_fn).call(this, t, e.substring(0, _)), e = e.substring(_), h = "~", b = true;
          continue;
        }
      }
      if ((!s || k === He || k === Ht) && (u = l.emStrong(e, n, h))) {
        e = e.substring(u.raw.length), t.push(u);
        continue;
      }
      if ((!s || k === Wn) && (u = l.codespan(e))) {
        e = e.substring(u.raw.length), t.push(u);
        continue;
      }
      if ((!s || k === Be || k === vn || k === Fn) && (u = l.br(e))) {
        e = e.substring(u.raw.length), t.push(u);
        continue;
      }
      if ((!s || k === ct) && (u = l.del(e, n, h))) {
        e = e.substring(u.raw.length), t.push(u);
        continue;
      }
      if ((!s || k === lt) && (u = l.autolink(e))) {
        e = e.substring(u.raw.length), t.push(u);
        continue;
      }
      let S = 1 / 0, y = 1 / 0;
      if (p && !this.state.inLink) {
        let O = d - e.length;
        for (; f && f.index + f[0].length <= O; ) f = p.next().value;
        f && (S = f.index + f[1].length - O, y = f.index + f[0].length - O);
      }
      if (!this.state.inLink && (!c || S <= 0 || (k === ws || k === Os || k === Ts || k === Rs || k === Ss || k === Ps || k === ys) && c.urlStart.test(e)) && (u = l.url(e))) {
        e = e.substring(u.raw.length), t.push(u);
        continue;
      }
      let L = e;
      if (this.options.extensions?.startInline) {
        let O = 1 / 0, g = e.slice(1), _;
        this.options.extensions.startInline.forEach((T) => {
          _ = T.call({ lexer: this }, g), typeof _ == "number" && _ >= 0 && (O = Math.min(O, _));
        }), O < 1 / 0 && O >= 0 && (L = e.substring(0, O + 1));
      }
      if (S > 0 && y < L.length && (L = L.slice(0, S)), u = c ? Bt(L, c.text, this.state.inRawBlock) : l.inlineText(L), u) {
        if (e = e.substring(u.raw.length), u.raw.slice(-1) !== "_") {
          let g = u.raw, _ = g.charCodeAt(g.length - 1);
          h = _ >= 56320 && _ <= 57343 && g.length >= 2 && g.charCodeAt(g.length - 2) >= 55296 && g.charCodeAt(g.length - 2) <= 56319 ? g.slice(-2) : g.slice(-1);
        }
        b = true;
        let O = t.at(-1);
        O?.type === "text" && !!O.escaped == !!u.escaped ? (O.raw += u.raw, O.text += u.text) : t.push(u);
        continue;
      }
      if (e) {
        __privateMethod(this, _q_instances, r_fn).call(this, e.charCodeAt(0));
        break;
      }
    }
    return t;
  }, l_fn = function(e, n, t) {
    let { blockSkip: r, tag: s, autolink: o } = this.tokenizer.rules.inline, a = s === at, l = o === $t, c = t && e !== n, d = "", p = 0, f;
    for (r.lastIndex = 0; f = r.exec(e); ) {
      let b = f.index + (f[2] ? f[2].length : 0), h = f.index + f[0].length, P = f.groups?.b;
      if (P && n[h - P.length - 1] === "`") {
        r.lastIndex = b + P.length;
        continue;
      }
      if (e.charAt(b) === "<") {
        let m = !a || !t || Ee(t, b), u = !l || !t || f[0] !== "<" || c && (t.lastGt ?? (t.lastGt = n.lastIndexOf(">"))) > b;
        if (!m && !u) {
          r.lastIndex = b + 1;
          continue;
        }
        let k = n.slice(b), S = m && s.exec(k) || u && o.exec(k);
        if (!S) {
          r.lastIndex = b + 1;
          continue;
        }
        h = b + S[0].length, r.lastIndex = h;
      }
      d += e.slice(p, b) + "[" + "a".repeat(h - b - 2) + "]", p = h;
    }
    return d + e.slice(p);
  }, u_fn = function(e, n, t) {
    let r = e;
    if (Bs(this.tokens.links) && e.includes("[")) {
      let a = this.tokenizer.rules.inline.reflinkSearch, l = (c) => {
        let d = "", p = 0, f, b = a.lastIndex;
        for (a.lastIndex = 0; f = a.exec(c); ) {
          let h = f[0], P = f.index + (h.charAt(0) === "!" ? 1 : 0), m = 0;
          for (; c[P - m - 1] === "\\"; ) m++;
          if (m % 2 === 1) {
            a.lastIndex = P + 1;
            continue;
          }
          let u = h.lastIndexOf("[");
          if (!Object.hasOwn(this.tokens.links, Ie(h.slice(u + 1, -1), this.options.pedantic))) continue;
          let k = "[" + "a".repeat(h.length - 2) + "]";
          if (u > 1 && h.charAt(0) !== "!") {
            let S = h.slice(1, u - 1), y = a.lastIndex;
            a.lastIndex = 0;
            let L = __privateMethod(this, _q_instances, i_fn).call(this, S);
            a.lastIndex = y, L && (k = "[" + l(S) + "][" + "a".repeat(h.length - u - 2) + "]", a.lastIndex = y);
          }
          d += c.slice(p, f.index) + k, p = f.index + h.length;
        }
        return a.lastIndex = b, d + c.slice(p);
      };
      r = l(r);
    }
    let s = this.tokenizer.rules.inline, { anyPunctuationOutsideCode: o } = s;
    return n && o === Mt ? r = Hs(r) : (o !== Mt || r.includes("\\") || r.includes("`")) && (r = r.replace(o, (a, l, c) => c ? "+".repeat(a.length) : l ? l + a.slice(l.length, -l.length).replaceAll("`", "+") + l : a)), (s.blockSkip !== Ms || r.includes("[") || r.includes("`") || r.includes("<")) && (r = __privateMethod(this, _q_instances, l_fn).call(this, r, e, t)), r = this.options.hooks?.emStrongMask?.call({ lexer: this }, r) ?? r, r;
  }, r_fn = function(e) {
    let n = "Infinite loop on byte: " + e;
    if (this.options.silent) console.error(n);
    else throw new Error(n);
  }, _a);
  Me.blockTokens = q.prototype.blockTokens;
  Me.inline = q.prototype.inline;
  function zt(i2, e = false) {
    let n;
    for (let t = 0; t < i2.length; t++) {
      let r = i2[t], s = r;
      if (r.type === "codespan" || r.type === "escape" || e && r.type === "text") {
        let o = N(r.text, true);
        o !== r.text && (s = { ...r, text: o });
      } else if (r.type === "link" && r.autolink) {
        let o = N(r.text, true), a = r.tokens, l = a && (a.length === 1 && a[0].type === "text" && a[0].text === r.text ? o !== r.text ? [{ ...a[0], text: o }] : a : zt(a, true));
        (o !== r.text || l !== a) && (s = l !== a ? { ...r, text: o, tokens: l } : { ...r, text: o });
      } else if ("tokens" in r && r.tokens) {
        let o = zt(r.tokens, e);
        o !== r.tokens && (s = { ...r, tokens: o });
      }
      s !== r ? (n || (n = i2.slice(0, t)), n.push(s)) : n && n.push(r);
    }
    return n || i2;
  }
  var oe = class {
    constructor(e) {
      __publicField(this, "options");
      __publicField(this, "parser");
      this.options = e || W;
    }
    space(e) {
      return "";
    }
    code({ text: e, lang: n, escaped: t }) {
      let r = (n || "").trim().match(w.notSpaceStart)?.[0], s = e ? e.replace(w.endingNewline, "") + `
` : "";
      return r ? '<pre><code class="language-' + N(r) + '">' + (t ? s : N(s, true)) + `</code></pre>
` : "<pre><code>" + (t ? s : N(s, true)) + `</code></pre>
`;
    }
    blockquote({ tokens: e }) {
      return `<blockquote>
${this.parser.parse(e)}</blockquote>
`;
    }
    html({ text: e }) {
      return e;
    }
    def(e) {
      return "";
    }
    heading({ tokens: e, depth: n }) {
      return `<h${n}>${this.parser.parseInline(e)}</h${n}>
`;
    }
    hr(e) {
      return `<hr>
`;
    }
    list(e) {
      let n = e.ordered, t = e.start, r = "";
      for (let a = 0; a < e.items.length; a++) {
        let l = e.items[a];
        r += this.listitem(l);
      }
      let s = n ? "ol" : "ul", o = n && t !== 1 ? ' start="' + t + '"' : "";
      return "<" + s + o + `>
` + r + "</" + s + `>
`;
    }
    listitem(e) {
      return `<li>${this.parser.parse(e.tokens)}</li>
`;
    }
    checkbox({ checked: e }) {
      return "<input " + (e ? 'checked="" ' : "") + 'disabled="" type="checkbox"> ';
    }
    paragraph({ tokens: e }) {
      return `<p>${this.parser.parseInline(e)}</p>
`;
    }
    table(e) {
      let n = "", t = "";
      for (let s = 0; s < e.header.length; s++) t += this.tablecell(e.header[s]);
      n += this.tablerow({ text: t });
      let r = "";
      for (let s = 0; s < e.rows.length; s++) {
        let o = e.rows[s];
        t = "";
        for (let a = 0; a < o.length; a++) t += this.tablecell(o[a]);
        r += this.tablerow({ text: t });
      }
      return r && (r = `<tbody>${r}</tbody>`), `<table>
<thead>
` + n + `</thead>
` + r + `</table>
`;
    }
    tablerow({ text: e }) {
      return `<tr>
${e}</tr>
`;
    }
    tablecell(e) {
      let n = this.parser.parseInline(e.tokens), t = e.header ? "th" : "td";
      return (e.align ? `<${t} align="${e.align}">` : `<${t}>`) + n + `</${t}>
`;
    }
    strong({ tokens: e }) {
      return `<strong>${this.parser.parseInline(e)}</strong>`;
    }
    em({ tokens: e }) {
      return `<em>${this.parser.parseInline(e)}</em>`;
    }
    codespan({ text: e }) {
      return `<code>${N(e, true)}</code>`;
    }
    br(e) {
      return "<br>";
    }
    del({ tokens: e }) {
      return `<del>${this.parser.parseInline(e)}</del>`;
    }
    link({ href: e, title: n, text: t, tokens: r, autolink: s }) {
      let o = s ? N(t, true) : this.parser.parseInline(r), a = yt(e);
      if (a === null) return o;
      e = N(a, s);
      let l = '<a href="' + e + '"';
      return n && (l += ' title="' + N(n) + '"'), l += ">" + o + "</a>", l;
    }
    image({ href: e, title: n, text: t, tokens: r }) {
      r && (t = this.parser.parseInline(zt(r), this.parser.textRenderer));
      let s = yt(e);
      if (s === null) return N(t);
      e = s;
      let o = `<img src="${N(e)}" alt="${N(t)}"`;
      return n && (o += ` title="${N(n)}"`), o += ">", o;
    }
    text(e) {
      return "tokens" in e && e.tokens ? this.parser.parseInline(e.tokens) : "escaped" in e && e.escaped ? e.text : N(e.text);
    }
  };
  var ce = class {
    constructor() {
      __publicField(this, "parser");
    }
    strong({ text: e, tokens: n }) {
      return n ? this.parser.parseInline(n, this) : e;
    }
    em({ text: e, tokens: n }) {
      return n ? this.parser.parseInline(n, this) : e;
    }
    codespan({ text: e }) {
      return e;
    }
    del({ text: e, tokens: n }) {
      return n ? this.parser.parseInline(n, this) : e;
    }
    html({ text: e }) {
      return e;
    }
    text({ text: e }) {
      return e;
    }
    link({ text: e, tokens: n }) {
      return n ? this.parser.parseInline(n, this) : e;
    }
    image({ text: e, tokens: n }) {
      return n ? this.parser.parseInline(n, this) : e;
    }
    br() {
      return `
`;
    }
    checkbox({ raw: e }) {
      return e;
    }
  };
  var qt = /* @__PURE__ */ new WeakSet();
  function Zn(i2, e, n) {
    let t = (n || W).renderer, r = t?.parser, s = t?.options, o = new j(n);
    if (!t) return e ? o.parseInline(i2) : o.parse(i2);
    qt.add(o);
    try {
      return e ? o.parseInline(i2) : o.parse(i2);
    } finally {
      qt.delete(o), r && s && qt.has(r) && (t.parser = r, t.options = s);
    }
  }
  var j = class {
    constructor(e) {
      __publicField(this, "options");
      __publicField(this, "renderer");
      __publicField(this, "textRenderer");
      this.options = e || W, this.options.renderer = this.options.renderer || new oe(), this.renderer = this.options.renderer, this.renderer.options = this.options, this.renderer.parser = this, this.textRenderer = new ce(), this.textRenderer.parser = this;
    }
    static parse(e, n) {
      return Zn(e, false, n);
    }
    static parseInline(e, n) {
      return Zn(e, true, n);
    }
    parse(e) {
      this.renderer.parser = this;
      let n = this.options.extensions?.renderers, t = "";
      for (let r = 0; r < e.length; r++) {
        let s = e[r];
        if (n && Object.hasOwn(n, s.type) && n[s.type]) {
          let a = s, l = n[a.type].call({ parser: this }, a);
          if (l !== false || !["space", "hr", "heading", "code", "table", "blockquote", "list", "checkbox", "html", "def", "paragraph", "text"].includes(a.type)) {
            t += l === false ? "" : l ?? "";
            continue;
          }
        }
        let o = s;
        switch (o.type) {
          case "space": {
            t += this.renderer.space(o);
            break;
          }
          case "hr": {
            t += this.renderer.hr(o);
            break;
          }
          case "heading": {
            t += this.renderer.heading(o);
            break;
          }
          case "code": {
            t += this.renderer.code(o);
            break;
          }
          case "table": {
            t += this.renderer.table(o);
            break;
          }
          case "blockquote": {
            t += this.renderer.blockquote(o);
            break;
          }
          case "list": {
            t += this.renderer.list(o);
            break;
          }
          case "checkbox": {
            t += this.renderer.checkbox(o);
            break;
          }
          case "html": {
            t += this.renderer.html(o);
            break;
          }
          case "def": {
            t += this.renderer.def(o);
            break;
          }
          case "paragraph": {
            t += this.renderer.paragraph(o);
            break;
          }
          case "text": {
            t += this.renderer.text(o);
            break;
          }
          default: {
            let a = 'Token with "' + o.type + '" type was not found.';
            if (this.options.silent) return console.error(a), "";
            throw new Error(a);
          }
        }
      }
      return t;
    }
    parseInline(e, n = this.renderer) {
      n.parser = this;
      let t = this.options.extensions?.renderers, r = "";
      for (let s = 0; s < e.length; s++) {
        let o = e[s];
        if (t && Object.hasOwn(t, o.type) && t[o.type]) {
          let l = t[o.type].call({ parser: this }, o);
          if (l !== false || !["escape", "html", "link", "image", "checkbox", "strong", "em", "codespan", "br", "del", "text"].includes(o.type)) {
            r += l === false ? "" : l ?? "";
            continue;
          }
        }
        let a = o;
        switch (a.type) {
          case "escape": {
            r += n.text(a);
            break;
          }
          case "html": {
            r += n.html(a);
            break;
          }
          case "link": {
            r += n.link(a);
            break;
          }
          case "image": {
            r += n.image(a);
            break;
          }
          case "checkbox": {
            r += n.checkbox(a);
            break;
          }
          case "strong": {
            r += n.strong(a);
            break;
          }
          case "em": {
            r += n.em(a);
            break;
          }
          case "codespan": {
            r += n.codespan(a);
            break;
          }
          case "br": {
            r += n.br(a);
            break;
          }
          case "del": {
            r += n.del(a);
            break;
          }
          case "text": {
            r += n.text(a);
            break;
          }
          default: {
            let l = 'Token with "' + a.type + '" type was not found.';
            if (this.options.silent) return console.error(l), "";
            throw new Error(l);
          }
        }
      }
      return r;
    }
  };
  var _a2;
  var ne = (_a2 = class {
    constructor(e) {
      __publicField(this, "options");
      __publicField(this, "block");
      this.options = e || W;
    }
    preprocess(e) {
      return e;
    }
    postprocess(e) {
      return e;
    }
    processAllTokens(e) {
      return e;
    }
    emStrongMask(e) {
      return e;
    }
    provideLexer(e = this.block) {
      return e ? q.lex : q.lexInline;
    }
    provideParser(e = this.block) {
      return e ? j.parse : j.parseInline;
    }
  }, __publicField(_a2, "passThroughHooks", /* @__PURE__ */ new Set(["preprocess", "postprocess", "processAllTokens", "emStrongMask"])), __publicField(_a2, "passThroughHooksRespectAsync", /* @__PURE__ */ new Set(["preprocess", "postprocess", "processAllTokens"])), _a2);
  var Ds = /* @__PURE__ */ new Set(["options", "parser"]);
  var zs = /* @__PURE__ */ new Set(["options", "rules", "lexer"]);
  var qs = /* @__PURE__ */ new Set(["options", "block"]);
  function he(i2, e) {
    if (Array.isArray(e)) for (let n = 0; n < e.length; n++) i2.push(e[n]);
    else i2.push(e);
  }
  var _e2, _De_instances, t_fn, n_fn2, _a3;
  var De = (_a3 = class {
    constructor(...e) {
      __privateAdd(this, _De_instances);
      __privateAdd(this, _e2, 0);
      __publicField(this, "defaults", we());
      __publicField(this, "options", this.setOptions);
      __publicField(this, "parse", __privateMethod(this, _De_instances, t_fn).call(this, true));
      __publicField(this, "parseInline", __privateMethod(this, _De_instances, t_fn).call(this, false));
      __publicField(this, "Parser", j);
      __publicField(this, "Renderer", oe);
      __publicField(this, "TextRenderer", ce);
      __publicField(this, "Lexer", q);
      __publicField(this, "Tokenizer", z);
      __publicField(this, "Hooks", ne);
      this.use(...e);
    }
    walkTokens(e, n) {
      return this.walkTokensWithExtensions(e, n, this.defaults.extensions);
    }
    walkTokensWithExtensions(e, n, t) {
      let r = [];
      for (let s of e) switch (he(r, n.call(this, s)), s.type) {
        case "table": {
          let o = s;
          for (let a of o.header) he(r, this.walkTokensWithExtensions(a.tokens, n, t));
          for (let a of o.rows) for (let l of a) he(r, this.walkTokensWithExtensions(l.tokens, n, t));
          break;
        }
        case "list": {
          let o = s;
          he(r, this.walkTokensWithExtensions(o.items, n, t));
          break;
        }
        default: {
          let o = s, a = t?.childTokens && Object.hasOwn(t.childTokens, o.type) ? t.childTokens[o.type] : void 0;
          a ? a.forEach((l) => {
            if (o[l]) {
              let c = o[l].flat(1 / 0);
              he(r, this.walkTokensWithExtensions(c, n, t));
            }
          }) : o.tokens && he(r, this.walkTokensWithExtensions(o.tokens, n, t));
        }
      }
      return r;
    }
    use(...e) {
      return e.forEach((n) => {
        let t = { ...n };
        if (t.async = this.defaults.async || t.async || false, n.extensions) {
          let r = this.defaults.extensions || { renderers: /* @__PURE__ */ Object.create(null), childTokens: /* @__PURE__ */ Object.create(null) };
          n.extensions.forEach((s) => {
            if (!s.name) throw new Error("extension name required");
            if ("renderer" in s && s.renderer) {
              let o = s.renderer, a = r.renderers[s.name];
              a ? r.renderers[s.name] = function(...l) {
                let c = o.apply(this, l);
                return c === false && (c = a.apply(this, l)), c;
              } : r.renderers[s.name] = o;
            }
            if ("tokenizer" in s && s.tokenizer) {
              if (!s.level || s.level !== "block" && s.level !== "inline") throw new Error("extension level must be 'block' or 'inline'");
              let o = r[s.level];
              o ? o.unshift(s.tokenizer) : r[s.level] = [s.tokenizer], s.start && (s.level === "block" ? r.startBlock ? r.startBlock.push(s.start) : r.startBlock = [s.start] : s.level === "inline" && (r.startInline ? r.startInline.push(s.start) : r.startInline = [s.start]));
            }
            "childTokens" in s && s.childTokens && (r.childTokens[s.name] = s.childTokens);
          }), t.extensions = r;
        } else "extensions" in t && delete t.extensions;
        if (n.renderer) {
          let r = this.defaults.renderer || new oe(this.defaults);
          for (let s in n.renderer) {
            if (!(s in r) || s in Object.prototype) throw new Error(`renderer '${s}' does not exist`);
            if (Ds.has(s)) continue;
            let o = s, a = n.renderer[o];
            if (a === void 0) continue;
            let l = r[o];
            r[o] = (...c) => {
              let d = a.apply(r, c);
              return d === false && (d = l.apply(r, c)), d === false ? "" : d ?? "";
            };
          }
          t.renderer = r;
        } else "renderer" in t && delete t.renderer;
        if (n.tokenizer) {
          let r = this.defaults.tokenizer || new z(this.defaults);
          for (let s in n.tokenizer) {
            if (!(s in r) || s in Object.prototype) throw new Error(`tokenizer '${s}' does not exist`);
            if (zs.has(s)) continue;
            let o = s, a = n.tokenizer[o];
            if (a === void 0) continue;
            let l = r[o];
            r[o] = (...c) => {
              let d = a.apply(r, c);
              return d === false && (d = l.apply(r, c)), d;
            };
          }
          t.tokenizer = r;
        } else "tokenizer" in t && delete t.tokenizer;
        if (n.hooks) {
          let r = this.defaults.hooks || new ne();
          for (let s in n.hooks) {
            if (!(s in r) || s in Object.prototype) throw new Error(`hook '${s}' does not exist`);
            if (qs.has(s)) continue;
            let o = s, a = n.hooks[o];
            if (a === void 0) continue;
            let l = r[o];
            if (ne.passThroughHooks.has(s)) {
              let c = ne.passThroughHooksRespectAsync.has(s);
              r[o] = function(d) {
                let p = (this && typeof this == "object" ? "options" in this && this.options ? this : "lexer" in this ? this.lexer?.options?.hooks : void 0 : void 0) ?? r;
                if (c && p.options.async) return (async () => {
                  let b = await a.call(p, d);
                  return l.call(p, b);
                })();
                let f = a.call(p, d);
                return l.call(p, f);
              };
            } else r[o] = function(...c) {
              let d = this && typeof this == "object" && this.options ? this : r;
              if (d.options.async) return (async () => {
                let f = await a.apply(d, c);
                return f === false && (f = await l.apply(d, c)), f;
              })();
              let p = a.apply(d, c);
              return p === false && (p = l.apply(d, c)), p;
            };
          }
          t.hooks = r;
        } else "hooks" in t && delete t.hooks;
        if (n.walkTokens) {
          let r = this.defaults.walkTokens, s = n.walkTokens;
          t.walkTokens = function(o) {
            let a = [];
            return he(a, s.call(this, o)), r && he(a, r.call(this, o)), a;
          };
        } else "walkTokens" in t && delete t.walkTokens;
        this.defaults = { ...this.defaults, ...t };
      }), this;
    }
    setOptions(e) {
      return this.defaults = { ...this.defaults, ...e }, this;
    }
    lexer(e, n) {
      return q.lex(e, n ?? this.defaults);
    }
    parser(e, n) {
      return j.parse(e, n ?? this.defaults);
    }
  }, _e2 = new WeakMap(), _De_instances = new WeakSet(), t_fn = function(e) {
    return (t, r) => {
      let s = { ...r }, o = { ...this.defaults, ...s }, a = __privateMethod(this, _De_instances, n_fn2).call(this, !!o.silent, !!o.async);
      if (this.defaults.async === true && s.async === false) return a(new Error("marked(): The async option was set to true by an extension. Remove async: false from the parse options object to return a Promise."));
      if (typeof t > "u" || t === null) return a(new Error("marked(): input parameter is undefined or null"));
      if (typeof t != "string") return a(new Error("marked(): input parameter is of type " + Object.prototype.toString.call(t) + ", string expected"));
      if (o.hooks && ((o.async || __privateGet(this, _e2) || o.hooks !== this.defaults.hooks) && Object.getPrototypeOf(o.hooks) === ne.prototype && (o.hooks = Object.assign(Object.create(ne.prototype), o.hooks)), o.hooks.options = o, o.hooks.block = e), o.async) return (async () => {
        let c = o.hooks ? await o.hooks.preprocess(t) : t, p = await (o.hooks ? await o.hooks.provideLexer(e) : e ? q.lex : q.lexInline)(c, o), f = o.hooks ? await o.hooks.processAllTokens(p) : p;
        o.walkTokens && await Promise.all(this.walkTokensWithExtensions(f, o.walkTokens, o.extensions));
        let h = await (o.hooks ? await o.hooks.provideParser(e) : e ? j.parse : j.parseInline)(f, o);
        return o.hooks ? await o.hooks.postprocess(h) : h;
      })().catch(a);
      let l = o.hooks;
      try {
        l && (__privateWrapper(this, _e2)._++, t = l.preprocess(t));
        let d = (o.hooks ? o.hooks.provideLexer(e) : e ? q.lex : q.lexInline)(t, o);
        o.hooks && (d = o.hooks.processAllTokens(d)), o.walkTokens && this.walkTokensWithExtensions(d, o.walkTokens, o.extensions);
        let f = (o.hooks ? o.hooks.provideParser(e) : e ? j.parse : j.parseInline)(d, o);
        return o.hooks && (f = o.hooks.postprocess(f)), f;
      } catch (c) {
        return a(c);
      } finally {
        l && __privateWrapper(this, _e2)._--;
      }
    };
  }, n_fn2 = function(e, n) {
    return (t) => {
      let r = t instanceof Error ? t : new Error(String(t)), s = r.message + `
Please report this to https://github.com/markedjs/marked.`;
      if (e) {
        let o = "<p>An error occurred:</p><pre>" + N(s, true) + "</pre>";
        return n ? Promise.resolve(o) : o;
      }
      try {
        r.message = s;
      } catch {
      }
      if (n) return Promise.reject(r);
      throw r;
    };
  }, _a3);
  var be = new De();
  function $(i2, e) {
    return be.parse(i2, e);
  }
  function Fs(i2, e) {
    return be.parseInline(i2, e);
  }
  $.options = $.setOptions = function(i2) {
    return be.setOptions(i2), $.defaults = be.defaults, ht($.defaults), $;
  };
  $.getDefaults = we;
  $.defaults = W;
  function js(...i2) {
    return be.use(...i2), $.defaults = be.defaults, ht($.defaults), $;
  }
  $.use = js;
  $.walkTokens = function(i2, e) {
    return be.walkTokens(i2, e);
  };
  $.parseInline = Fs;
  $.Parser = j;
  $.parser = j.parse;
  $.Renderer = oe;
  $.TextRenderer = ce;
  $.Lexer = q;
  $.lexer = q.lex;
  $.Tokenizer = z;
  $.Hooks = ne;
  $.parse = $;
  var Ai = $.options;
  var Ei = $.setOptions;
  var $i = $.walkTokens;
  var Mi = $.parseInline;
  var Hi = j.parse;
  var Di = q.lex;

  // docs-src/research-panel.ts
  async function initResearchPanel(containerId, mdPath) {
    const container = document.getElementById(containerId);
    if (!container) return;
    try {
      const response = await fetch(mdPath);
      if (!response.ok) throw new Error(`fetch ${mdPath} failed: ${response.status}`);
      const markdown = await response.text();
      const html = await $.parse(markdown);
      container.innerHTML = html;
    } catch (error) {
      const fallback = document.createElement("p");
      fallback.textContent = `Could not load ${mdPath}: ${error.message}`;
      container.replaceChildren(fallback);
    }
  }

  // docs-src/tuning-demo.ts
  function log2(message) {
    const pane = document.getElementById("log");
    if (pane) {
      pane.textContent += message + "\n";
      pane.scrollTop = pane.scrollHeight;
    }
    console.log("[tuning demo]", message);
  }
  var sharedAudioContext2 = null;
  function getAudioContext2() {
    if (!sharedAudioContext2) sharedAudioContext2 = new AudioContext();
    return sharedAudioContext2;
  }
  var activeScheduler2 = null;
  function makeNoteEvent2(overrides) {
    return {
      trackIndex: 0,
      channel: 0,
      note: 60,
      velocity: 100,
      program: 0,
      bankMsb: 0,
      bankLsb: 0,
      dataEntryMsb: 0,
      channelVolume: 100,
      expression: 127,
      pan: 64,
      sostenuto: 0,
      softPedal: 0,
      resonance: 64,
      releaseTime: 64,
      attackTime: 64,
      brightness: 64,
      reverbSend: 0,
      tremoloDepth: 0,
      chorusSend: 0,
      celesteDepth: 0,
      modulation: 0,
      nrpnLsb: 0,
      nrpnMsb: 0,
      rpnLsb: 127,
      rpnMsb: 127,
      pitchBendSensitivity: 2,
      pitchBendValue: 8192,
      fineTuneSemitones: 0,
      coarseTuneSemitones: 0,
      start: 0,
      duration: 0.55,
      ...overrides
    };
  }
  function buildDemoPhrase(trackIndex) {
    const notes = [36, 43, 48, 52, 55, 60, 64, 67, 72, 76, 79, 84, 91, 96];
    return notes.map((note, index) => makeNoteEvent2({ trackIndex, note, start: index * 0.35, duration: 0.5 }));
  }
  function makeDemoSong(trackIndex) {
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
          index: trackIndex,
          name: "Tuning demo phrase",
          hasPlayableNotes: true,
          noteCount: events.length,
          lyricCount: 0,
          programCount: 1,
          controlChangeCount: 0,
          tempoCount: 0,
          sysexCount: 0,
          metaCount: 0,
          programValues: [0],
          controlNumbers: [],
          descriptions: []
        }
      ],
      textMetadata: { copyright: [], text: [], instrument: [] },
      tempoMap: []
    };
  }
  var NAMED_PRESETS = {
    pristine: PRISTINE_TUNING_PROFILE,
    honkyTonk: HONKY_TONK_TUNING_PROFILE,
    badlyOutOfTuneSaloon: BADLY_OUT_OF_TUNE_SALOON_PROFILE,
    mostlyFineOneWeakString: MOSTLY_FINE_ONE_WEAK_STRING_PROFILE
  };
  var DRIFT_CURVES = {
    none: void 0,
    flatBass: SLIGHTLY_FLAT_BASS_CURVE,
    sharpTreble: SLIGHTLY_SHARP_TREBLE_CURVE,
    uneven: UNEVEN_REGISTER_DRIFT_CURVE
  };
  function els() {
    return {
      trackSelect: document.getElementById("tuning-track-select"),
      presetSelect: document.getElementById("tuning-preset-select"),
      referenceSelect: document.getElementById("tuning-reference-select"),
      driftSelect: document.getElementById("tuning-drift-select"),
      wireBias: document.getElementById("tuning-wire-bias"),
      wireBiasVal: document.getElementById("tuning-wire-bias-val"),
      wobbleDepth: document.getElementById("tuning-wobble-depth"),
      wobbleDepthVal: document.getElementById("tuning-wobble-depth-val"),
      stretch: document.getElementById("tuning-stretch"),
      stretchVal: document.getElementById("tuning-stretch-val"),
      missingString: document.getElementById("tuning-missing-string"),
      lostGrip: document.getElementById("tuning-lost-grip"),
      lostGripVal: document.getElementById("tuning-lost-grip-val"),
      hammerFelt: document.getElementById("tuning-hammer-felt"),
      playPristine: document.getElementById("btn-tuning-play-pristine"),
      playFault: document.getElementById("btn-tuning-play-fault"),
      summary: document.getElementById("tuning-profile-summary")
    };
  }
  function currentTrackIndex(loadedSong) {
    const e = els();
    if (!loadedSong || e.trackSelect.value === "demo-phrase") return 0;
    return Number(e.trackSelect.value);
  }
  function buildProfileFromControls() {
    const e = els();
    if (e.presetSelect.value !== "custom") {
      return NAMED_PRESETS[e.presetSelect.value] ?? PRISTINE_TUNING_PROFILE;
    }
    const referenceValue = e.referenceSelect.value;
    const referencePitch = referenceValue === "a440" ? void 0 : referenceValue;
    const biasCents = Number(e.wireBias.value);
    const wobbleDepthCents = Number(e.wobbleDepth.value);
    const stretchMultiplier = Number(e.stretch.value);
    const missingStringCount = e.missingString.checked ? 1 : 0;
    const lostGripExtraCents = Number(e.lostGrip.value);
    const missingFelt = e.hammerFelt.checked;
    const profile = {
      label: "Custom",
      referencePitch,
      registerDriftCurve: DRIFT_CURVES[e.driftSelect.value],
      wireTension: biasCents !== 0 || wobbleDepthCents > 0 ? { biasCents, wobbleDepthCents, wobbleRateHz: 4.5 } : void 0,
      stretchMultiplier: stretchMultiplier !== 1 ? stretchMultiplier : void 0,
      unisonFault: missingStringCount > 0 || lostGripExtraCents > 0 ? { missingStringCount, lostGripExtraCents } : void 0,
      hammerFelt: missingFelt ? { missingFelt: true } : void 0
    };
    return profile;
  }
  function describeProfile(profile) {
    if (profile === PRISTINE_TUNING_PROFILE || !profile.referencePitch && !profile.registerDriftCurve && !profile.wireTension && !profile.stretchMultiplier && !profile.unisonFault && !profile.hammerFelt) {
      return "Pristine: A440, no faults.";
    }
    const parts = [];
    if (profile.referencePitch) {
      const label = typeof profile.referencePitch === "object" ? `${profile.referencePitch.hz} Hz (custom)` : REFERENCE_PITCH_PRESETS[profile.referencePitch].label;
      parts.push(`reference pitch: ${label}`);
    }
    if (profile.registerDriftCurve) parts.push(`register drift curve (${profile.registerDriftCurve.length} breakpoints)`);
    if (profile.wireTension) {
      parts.push(`wire bias ${profile.wireTension.biasCents > 0 ? "+" : ""}${profile.wireTension.biasCents}\xA2${profile.wireTension.wobbleDepthCents ? `, wobble \xB1${profile.wireTension.wobbleDepthCents}\xA2` : ""}`);
    }
    if (profile.stretchMultiplier !== void 0) parts.push(`stretch x${profile.stretchMultiplier}`);
    if (profile.unisonFault?.missingStringCount) parts.push(`${profile.unisonFault.missingStringCount} missing string(s)`);
    if (profile.unisonFault?.lostGripExtraCents) parts.push(`lost-grip string +${profile.unisonFault.lostGripExtraCents}\xA2`);
    if (profile.hammerFelt?.missingFelt) parts.push("hammer felt missing");
    return parts.length > 0 ? parts.join("; ") : "Pristine: A440, no faults.";
  }
  async function playWithProfile(profile, loadedSongGetter, label) {
    try {
      const ctx = getAudioContext2();
      await ctx.resume();
      activeScheduler2?.stop();
      const loadedSong = loadedSongGetter();
      const trackIndex = currentTrackIndex(loadedSong);
      const song = loadedSong && els().trackSelect.value !== "demo-phrase" ? loadedSong : makeDemoSong(trackIndex);
      log2(`--- ${label}: ${profile ? describeProfile(profile) : "Pristine: A440, no faults."} ---`);
      activeScheduler2 = startSongScheduler(ctx, song, {
        profile: "gm",
        tuningProfileByTrack: profile ? { [trackIndex]: profile } : void 0
      });
      log2(`  scheduling ${activeScheduler2.totalNoteCount} voice(s) on track ${trackIndex}.`);
    } catch (error) {
      log2(`ERROR: ${error.message}`);
      console.error(error);
    }
  }
  function updateLiveLabels() {
    const e = els();
    e.wireBiasVal.textContent = `${Number(e.wireBias.value) > 0 ? "+" : ""}${e.wireBias.value}\xA2`;
    e.wobbleDepthVal.textContent = `\xB1${e.wobbleDepth.value}\xA2`;
    e.stretchVal.textContent = `x${Number(e.stretch.value).toFixed(2)}`;
    e.lostGripVal.textContent = `+${e.lostGrip.value}\xA2`;
    e.summary.textContent = describeProfile(buildProfileFromControls());
  }
  function refreshTuningDemoTrackList(loadedSong) {
    const { trackSelect } = els();
    trackSelect.innerHTML = "";
    const demoOption = document.createElement("option");
    demoOption.value = "demo-phrase";
    demoOption.textContent = "Built-in demo phrase (no song loaded, or pick this to ignore the loaded one)";
    trackSelect.appendChild(demoOption);
    if (loadedSong) {
      for (const summary of loadedSong.trackSummaries) {
        if (!summary.hasPlayableNotes) continue;
        const option = document.createElement("option");
        option.value = String(summary.index);
        option.textContent = `Track ${summary.index + 1}: ${summary.name || "(unnamed)"} (${summary.noteCount} notes)`;
        trackSelect.appendChild(option);
      }
    }
  }
  function initTuningDemo(getLoadedSong) {
    const e = els();
    refreshTuningDemoTrackList(getLoadedSong());
    e.presetSelect.addEventListener("change", () => {
      const isCustom = e.presetSelect.value === "custom";
      for (const control of [e.referenceSelect, e.driftSelect, e.wireBias, e.wobbleDepth, e.stretch, e.missingString, e.lostGrip, e.hammerFelt]) {
        control.disabled = !isCustom;
      }
      updateLiveLabels();
    });
    for (const control of [e.wireBias, e.wobbleDepth, e.stretch, e.lostGrip, e.missingString, e.hammerFelt, e.driftSelect, e.referenceSelect]) {
      control.addEventListener("input", updateLiveLabels);
    }
    e.playPristine.addEventListener("click", () => void playWithProfile(PRISTINE_TUNING_PROFILE, getLoadedSong, "A: Pristine"));
    e.playFault.addEventListener("click", () => void playWithProfile(buildProfileFromControls(), getLoadedSong, "B: With fault profile"));
    updateLiveLabels();
    log2("Tuning-fault demo ready: pick a track/preset/sliders, then A/B with the two buttons.");
  }

  // docs-src/main.ts
  var audioContext = null;
  var player = null;
  var currentSong = null;
  var currentSongLabel = "No song loaded";
  var scrubberDragging = false;
  var animationFrameHandle = null;
  function log3(message) {
    const pane = document.getElementById("log");
    pane.textContent += message + "\n";
    pane.scrollTop = pane.scrollHeight;
    console.log("[midi-player demo]", message);
  }
  function getAudioContext3() {
    if (!audioContext) {
      audioContext = new AudioContext();
    }
    return audioContext;
  }
  function formatMs(ms2) {
    const totalSeconds = Math.max(0, Math.round(ms2 / 1e3));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${seconds.toString().padStart(2, "0")}`;
  }
  function els2() {
    return {
      playPause: document.getElementById("btn-play-pause"),
      stop: document.getElementById("btn-transport-stop"),
      rewind: document.getElementById("btn-rewind"),
      forward: document.getElementById("btn-forward"),
      open: document.getElementById("btn-open"),
      eject: document.getElementById("btn-eject"),
      fileInput: document.getElementById("file-open"),
      scrubber: document.getElementById("scrubber"),
      currentTime: document.getElementById("current-time"),
      totalTime: document.getElementById("total-time"),
      nowPlayingTitle: document.getElementById("now-playing-title"),
      trackList: document.getElementById("track-list"),
      eqLow: document.getElementById("eq-low"),
      eqMid: document.getElementById("eq-mid"),
      eqHigh: document.getElementById("eq-high"),
      eqLowVal: document.getElementById("eq-low-val"),
      eqMidVal: document.getElementById("eq-mid-val"),
      eqHighVal: document.getElementById("eq-high-val")
    };
  }
  function renderTrackList(song) {
    const { trackList } = els2();
    trackList.innerHTML = "";
    if (song.trackSummaries.length === 0) {
      trackList.innerHTML = '<p class="legend">No tracks in this song.</p>';
      return;
    }
    for (const summary of song.trackSummaries) {
      const row = document.createElement("div");
      row.className = "track-row";
      const isDrumTrack = song.events.some((e) => e.trackIndex === summary.index && e.channel === 9);
      let instrumentLabel;
      if (isDrumTrack) {
        const drumNotes = Array.from(
          new Set(song.events.filter((e) => e.trackIndex === summary.index).map((e) => e.note))
        );
        instrumentLabel = drumNotes.length > 0 ? `Percussion (${drumNotes.slice(0, 3).map(getDrumName).join(", ")}${drumNotes.length > 3 ? ", \u2026" : ""})` : "Percussion";
      } else if (summary.programValues.length > 0) {
        const names = Array.from(new Set(summary.programValues)).map(
          (p) => GENERAL_MIDI_PROGRAM_NAMES[p] ?? `Program ${p}`
        );
        instrumentLabel = names.join(", ");
      } else {
        instrumentLabel = summary.hasPlayableNotes ? "Unknown instrument" : "(no notes)";
      }
      const volumeSliderId = `track-volume-${summary.index}`;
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
      const slider = row.querySelector(`#${volumeSliderId}`);
      slider.addEventListener("input", () => {
        if (!player) return;
        player.setTrackVolume(summary.index, Number(slider.value) / 100);
      });
    }
  }
  function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
  }
  function updatePlayPauseLabel() {
    const { playPause } = els2();
    if (!player) {
      playPause.textContent = "\u25B6 Play";
      playPause.disabled = true;
      return;
    }
    playPause.disabled = false;
    playPause.textContent = player.getState() === "playing" ? "\u23F8 Pause" : "\u25B6 Play";
  }
  function updateScrubberAndClock() {
    const { scrubber, currentTime, totalTime } = els2();
    if (!player) return;
    const ms2 = player.getCurrentTimeMs();
    if (!scrubberDragging) {
      scrubber.value = String(Math.round(ms2));
    }
    currentTime.textContent = formatMs(ms2);
    totalTime.textContent = formatMs(player.getDurationMs());
  }
  function startAnimationLoop() {
    if (animationFrameHandle !== null) return;
    const tick = () => {
      updateScrubberAndClock();
      updatePlayPauseLabel();
      animationFrameHandle = requestAnimationFrame(tick);
    };
    animationFrameHandle = requestAnimationFrame(tick);
  }
  function loadSong(song, label) {
    if (player) {
      player.stop();
      player.dispose();
      player = null;
    }
    currentSong = song;
    currentSongLabel = label;
    const ctx = getAudioContext3();
    player = createPlayer(ctx, song);
    player.onTimeUpdate(() => updateScrubberAndClock());
    const { scrubber, nowPlayingTitle } = els2();
    scrubber.min = "0";
    scrubber.max = String(Math.max(1, Math.round(song.duration * 1e3)));
    scrubber.value = "0";
    nowPlayingTitle.textContent = label;
    renderTrackList(song);
    updatePlayPauseLabel();
    updateScrubberAndClock();
    refreshTuningDemoTrackList(song);
    log3(`Loaded "${label}": ${song.trackSummaries.length} track(s), ${song.events.length} note(s), ${song.duration.toFixed(1)}s.`);
  }
  function ejectSong() {
    if (player) {
      player.stop();
      player.dispose();
      player = null;
    }
    currentSong = null;
    currentSongLabel = "No song loaded";
    const { scrubber, nowPlayingTitle, trackList, currentTime, totalTime } = els2();
    scrubber.value = "0";
    scrubber.max = "1";
    nowPlayingTitle.textContent = currentSongLabel;
    trackList.innerHTML = '<p class="legend">Open a MIDI file or generate a test song to see its tracks here.</p>';
    currentTime.textContent = "0:00";
    totalTime.textContent = "0:00";
    updatePlayPauseLabel();
    log3("Ejected. No song loaded.");
  }
  async function togglePlayPause() {
    if (!player) return;
    const ctx = getAudioContext3();
    await ctx.resume();
    if (player.getState() === "playing") {
      player.pause();
    } else if (player.getState() === "paused") {
      player.resume();
    } else {
      player.play();
      startAnimationLoop();
    }
    updatePlayPauseLabel();
  }
  function handleStop() {
    if (!player) return;
    player.stop();
    updatePlayPauseLabel();
    updateScrubberAndClock();
  }
  function handleSeekBy(deltaMs) {
    if (!player) return;
    player.seek(player.getCurrentTimeMs() + deltaMs);
    updateScrubberAndClock();
  }
  function wireTransport() {
    const e = els2();
    e.playPause.addEventListener("click", () => void togglePlayPause());
    e.stop.addEventListener("click", handleStop);
    e.rewind.addEventListener("click", () => handleSeekBy(-1e4));
    e.forward.addEventListener("click", () => handleSeekBy(1e4));
    e.eject.addEventListener("click", ejectSong);
    e.open.addEventListener("click", () => e.fileInput.click());
    e.fileInput.addEventListener("change", async () => {
      const file = e.fileInput.files?.[0];
      if (!file) return;
      try {
        const bytes = await file.arrayBuffer();
        const song = parseMidiFile(bytes);
        loadSong(song, file.name);
        startAnimationLoop();
      } catch (error) {
        log3(`ERROR loading "${file.name}": ${error.message}`);
      } finally {
        e.fileInput.value = "";
      }
    });
    e.scrubber.addEventListener("pointerdown", () => {
      scrubberDragging = true;
    });
    e.scrubber.addEventListener("input", () => {
      e.currentTime.textContent = formatMs(Number(e.scrubber.value));
    });
    const commitScrub = () => {
      if (!player) return;
      player.seek(Number(e.scrubber.value));
      scrubberDragging = false;
      updateScrubberAndClock();
    };
    e.scrubber.addEventListener("change", commitScrub);
    e.scrubber.addEventListener("pointerup", commitScrub);
    const wireEq = (slider, valueLabel, getBand) => {
      slider.addEventListener("input", () => {
        const db = Number(slider.value);
        valueLabel.textContent = `${db > 0 ? "+" : ""}${db} dB`;
        getBand()?.setGainDb(db);
      });
    };
    wireEq(e.eqLow, e.eqLowVal, () => player?.eq.low ?? null);
    wireEq(e.eqMid, e.eqMidVal, () => player?.eq.mid ?? null);
    wireEq(e.eqHigh, e.eqHighVal, () => player?.eq.high ?? null);
  }
  function makeNoteEvent3(overrides) {
    return {
      trackIndex: 0,
      channel: 0,
      note: 60,
      velocity: 100,
      program: 0,
      bankMsb: 0,
      bankLsb: 0,
      dataEntryMsb: 0,
      channelVolume: 100,
      expression: 127,
      pan: 64,
      sostenuto: 0,
      softPedal: 0,
      resonance: 64,
      releaseTime: 64,
      attackTime: 64,
      brightness: 64,
      reverbSend: 0,
      tremoloDepth: 0,
      chorusSend: 0,
      celesteDepth: 0,
      modulation: 0,
      nrpnLsb: 0,
      nrpnMsb: 0,
      rpnLsb: 127,
      rpnMsb: 127,
      pitchBendSensitivity: 2,
      pitchBendValue: 8192,
      fineTuneSemitones: 0,
      coarseTuneSemitones: 0,
      start: 0,
      duration: 0.6,
      ...overrides
    };
  }
  function buildTestPhraseEvents(program, baseNote) {
    const intervals = [0, 4, 7, 12];
    return intervals.map(
      (interval, index) => makeNoteEvent3({ program, note: baseNote + interval, start: index * 0.45, duration: 0.4 })
    );
  }
  async function playTestPhrase(program, label) {
    try {
      const events = [
        ...buildTestPhraseEvents(program, 48),
        ...buildTestPhraseEvents(program, 60).map((ev) => ({ ...ev, start: ev.start + 2.2 })),
        ...buildTestPhraseEvents(program, 72).map((ev) => ({ ...ev, start: ev.start + 4.4 }))
      ];
      const song = {
        format: 0,
        trackCount: 1,
        division: 480,
        duration: events.reduce((m, ev) => Math.max(m, ev.start + ev.duration), 0),
        events,
        infoEvents: [],
        trackSummaries: [{ index: 0, name: label, hasPlayableNotes: true, noteCount: events.length, lyricCount: 0, programCount: 1, controlChangeCount: 0, tempoCount: 0, sysexCount: 0, metaCount: 0, programValues: [program], controlNumbers: [], descriptions: [] }],
        textMetadata: { copyright: [], text: [], instrument: [] },
        tempoMap: []
      };
      log3(`--- Audition: ${label} (program ${program}) \u2014 low/mid/high test phrase ---`);
      for (const event of events) {
        const assignment = resolvePlaybackAssignment(event, {}, "gm");
        if (assignment.mode === "wave") {
          log3(`  note ${event.note} -> OSCILLATOR waveform=${assignment.waveform}, freq=${assignment.frequencyHz.toFixed(1)}Hz`);
        }
      }
      loadSong(song, `[dev tool] ${label}`);
      const ctx = getAudioContext3();
      await ctx.resume();
      player.play();
      startAnimationLoop();
    } catch (error) {
      log3(`ERROR playing ${label}: ${error.message}`);
    }
  }
  async function playForgeSong(seed, genre) {
    try {
      log3(`Generating midi-forge song: seed="${seed}" genre="${genre}" ...`);
      const forgeSong = generateSong({ seed, genre });
      const midiBytes = songToMidiBytes(forgeSong);
      const parsed = parseMidiFile(midiBytes);
      log3(`  midi-forge produced ${forgeSong.notes.length} notes; parsed back ${parsed.events.length} events.`);
      loadSong(parsed, `midi-forge: ${genre} (seed "${seed}")`);
      const ctx = getAudioContext3();
      await ctx.resume();
      player.play();
      startAnimationLoop();
      log3(`  now playing via the real player transport (play/pause/seek/scrubber all active).`);
    } catch (error) {
      log3(`ERROR playing forge song: ${error.message}`);
    }
  }
  function programName(program) {
    return GENERAL_MIDI_PROGRAM_NAMES[program] ?? `program ${program}`;
  }
  function wireButton2(id, handler) {
    const button = document.getElementById(id);
    button.addEventListener("click", () => void handler());
  }
  function wireDevTools() {
    wireButton2("btn-wave-0", () => playTestPhrase(0, `OSCILLATOR: ${programName(0)}`));
    wireButton2("btn-wave-35", () => playTestPhrase(35, `OSCILLATOR: ${programName(35)}`));
    wireButton2("btn-wave-50", () => playTestPhrase(50, `OSCILLATOR: ${programName(50)}`));
    wireButton2("btn-wave-73", () => playTestPhrase(73, `OSCILLATOR: ${programName(73)}`));
    wireButton2("btn-wave-81", () => playTestPhrase(81, `OSCILLATOR: ${programName(81)}`));
    wireButton2("btn-wave-99", () => playTestPhrase(99, `OSCILLATOR: ${programName(99)}`));
    wireButton2("btn-forge-80s", () => playForgeSong("midi-player-demo-80s", "80s"));
    wireButton2("btn-forge-lounge", () => playForgeSong("midi-player-demo-lounge", "lounge-jazz"));
    wireButton2("btn-forge-aerobics", () => playForgeSong("midi-player-demo-aerobics", "aerobics"));
  }
  function init() {
    log3("Demo page loaded. Open a MIDI file, or use a developer test tool below to load a song, then use the transport controls.");
    ejectSong();
    wireTransport();
    wireDevTools();
    initPianoFamilyDemo();
    initPianoFamilyCharts();
    initTuningDemo(() => currentSong);
    void initResearchPanel("research-panel", "./piano-acoustics-research.md");
    window.__midiPlayerDemoReady = true;
    log3("All controls wired.");
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
//# sourceMappingURL=bundle.js.map
