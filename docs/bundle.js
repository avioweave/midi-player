"use strict";
(() => {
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
    var _a, _b, _c, _d;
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
        (programTimeline[_a = event.channel] ?? (programTimeline[_a] = [])).push({ tick: event.tick, program: event.program });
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

  // src/player.ts
  var MIN_ATTACK_SECONDS = 5e-3;
  var MIN_RELEASE_SECONDS = 0.03;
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
    function clampMs(ms) {
      return Math.min(durationMs, Math.max(0, ms));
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
        const attack = MIN_ATTACK_SECONDS;
        const release = MIN_RELEASE_SECONDS;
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
    function emitTimeUpdate(ms) {
      for (const cb of timeUpdateCallbacks) cb(ms);
    }
    function startTimeUpdateLoop() {
      if (timeUpdateTimer !== null) return;
      timeUpdateTimer = setInterval(() => {
        if (state !== "playing") return;
        const ms = computeCurrentTimeMs();
        emitTimeUpdate(ms);
        if (ms >= durationMs) stop();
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
      const ms = computeCurrentTimeMs();
      stopActiveVoices();
      baseOffsetMs = ms;
      state = "paused";
      emitTimeUpdate(ms);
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
    function seek(ms) {
      const clamped = clampMs(ms);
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

  // node_modules/.pnpm/@avioweave+midi-forge@https+++codeload.github.com+avioweave+midi-forge+tar.gz+14b0bc389c565ab80e6a1e11a982bb595ceac282/node_modules/@avioweave/midi-forge/src/hash/seed.ts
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
  function hash2DWithSeed(seedHash, x, y) {
    let hash = appendHashSeedNumber(seedHash, x);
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

  // node_modules/.pnpm/@avioweave+midi-forge@https+++codeload.github.com+avioweave+midi-forge+tar.gz+14b0bc389c565ab80e6a1e11a982bb595ceac282/node_modules/@avioweave/midi-forge/src/music/scale.ts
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

  // node_modules/.pnpm/@avioweave+midi-forge@https+++codeload.github.com+avioweave+midi-forge+tar.gz+14b0bc389c565ab80e6a1e11a982bb595ceac282/node_modules/@avioweave/midi-forge/src/music/phrase-structure.ts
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

  // node_modules/.pnpm/@avioweave+midi-forge@https+++codeload.github.com+avioweave+midi-forge+tar.gz+14b0bc389c565ab80e6a1e11a982bb595ceac282/node_modules/@avioweave/midi-forge/src/music/rhythm-grid.ts
  function resolveRhythmicGridStep(options) {
    const stepDurationMultiplier = options.theme.rhythmPattern[options.stepIndex % options.theme.rhythmPattern.length] ?? 1;
    return {
      stepDurationMultiplier,
      stepDurationMs: options.theme.noteDurationMs * stepDurationMultiplier / Math.max(0.01, options.tempoMultiplier)
    };
  }

  // node_modules/.pnpm/@avioweave+midi-forge@https+++codeload.github.com+avioweave+midi-forge+tar.gz+14b0bc389c565ab80e6a1e11a982bb595ceac282/node_modules/@avioweave/midi-forge/src/music/chord-progression.ts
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

  // node_modules/.pnpm/@avioweave+midi-forge@https+++codeload.github.com+avioweave+midi-forge+tar.gz+14b0bc389c565ab80e6a1e11a982bb595ceac282/node_modules/@avioweave/midi-forge/src/music/chord-timeline.ts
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

  // node_modules/.pnpm/@avioweave+midi-forge@https+++codeload.github.com+avioweave+midi-forge+tar.gz+14b0bc389c565ab80e6a1e11a982bb595ceac282/node_modules/@avioweave/midi-forge/src/music/harmonic-plan.ts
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

  // node_modules/.pnpm/@avioweave+midi-forge@https+++codeload.github.com+avioweave+midi-forge+tar.gz+14b0bc389c565ab80e6a1e11a982bb595ceac282/node_modules/@avioweave/midi-forge/src/music/percussion-voices.ts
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

  // node_modules/.pnpm/@avioweave+midi-forge@https+++codeload.github.com+avioweave+midi-forge+tar.gz+14b0bc389c565ab80e6a1e11a982bb595ceac282/node_modules/@avioweave/midi-forge/src/music/percussion.ts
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

  // node_modules/.pnpm/@avioweave+midi-forge@https+++codeload.github.com+avioweave+midi-forge+tar.gz+14b0bc389c565ab80e6a1e11a982bb595ceac282/node_modules/@avioweave/midi-forge/src/music/general-midi.ts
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

  // node_modules/.pnpm/@avioweave+midi-forge@https+++codeload.github.com+avioweave+midi-forge+tar.gz+14b0bc389c565ab80e6a1e11a982bb595ceac282/node_modules/@avioweave/midi-forge/src/music/modes.ts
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

  // node_modules/.pnpm/@avioweave+midi-forge@https+++codeload.github.com+avioweave+midi-forge+tar.gz+14b0bc389c565ab80e6a1e11a982bb595ceac282/node_modules/@avioweave/midi-forge/src/genres.ts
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

  // node_modules/.pnpm/@avioweave+midi-forge@https+++codeload.github.com+avioweave+midi-forge+tar.gz+14b0bc389c565ab80e6a1e11a982bb595ceac282/node_modules/@avioweave/midi-forge/src/generator.ts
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
    const outroMs = Math.round(durationMs * 0.08);
    const bodyMs = durationMs - introMs - outroMs;
    const aMs = Math.round(bodyMs * 0.5);
    const bMs = bodyMs - aMs;
    let cursor = 0;
    const sections = [];
    const push = (id, label, length) => {
      sections.push({ id, label, startMs: cursor, durationMs: length });
      cursor += length;
    };
    push("intro", "Intro", introMs);
    push("a", "A", aMs);
    push("b", "B", bMs);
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
    const notes = [];
    let elapsedMs = 0;
    let stepIndex = 0;
    let phraseCount = 0;
    let lastPhraseStep = -1;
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
      }
      lastPhraseStep = phraseStep;
      const cadence = resolvePhraseCadence({
        themeStepCount: preset.stepPattern.length,
        stepIndex
      });
      const harmonicEntry = resolveHarmonicPlanEntryAtStep(harmonicTheme, stepIndex, seed);
      const role = selectInstrumentRole(stepIndex);
      const startMs = Math.round(elapsedMs);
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
        const degreeOffset = resolveMelodyDegreeOffset({
          preset,
          role,
          stepIndex,
          harmonicDegreeIndex: harmonicEntry.degreeIndex,
          seed
        });
        const midiNote = clampMidiNote(
          resolveScaleDegreeMidiNote({ scaleMap, degreeIndex: degreeOffset }) + roleOctaveShift(role) + resolveOctaveBoost({ role, cadence, seed, stepIndex })
        );
        const velocity = resolveVelocity({ role, cadence, volumeMultiplier });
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
      sections: buildSections(durationMs),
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
    const embellishSignal = hash2DWithSeed(
      EMBELLISH_SEED,
      options.seed.a + options.stepIndex * 11,
      options.seed.b - options.stepIndex * 7
    );
    const embellishment = embellishSignal > 0.82 ? 1 : embellishSignal < 0.12 ? -1 : 0;
    return contourDegree + options.harmonicDegreeIndex + embellishment;
  }
  function resolveOctaveBoost(options) {
    if (options.role !== "lead" || options.cadence !== "question") {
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
    return Math.max(1, Math.min(127, Math.round(base * cadenceBoost * options.volumeMultiplier)));
  }
  function resolveProgramNumber(preset, role) {
    const override = preset.programOverrides[role];
    if (override !== void 0) return override;
    return resolveGeneralMidiMetadataForRole(role).programNumber;
  }
  function clampMidiNote(midiNote) {
    return Math.max(0, Math.min(127, Math.round(midiNote)));
  }

  // node_modules/.pnpm/@avioweave+midi-forge@https+++codeload.github.com+avioweave+midi-forge+tar.gz+14b0bc389c565ab80e6a1e11a982bb595ceac282/node_modules/@avioweave/midi-forge/src/midi-export.ts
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
  function msToTicks(ms, tempoBpm) {
    const quarterNoteMs = 6e4 / tempoBpm;
    return Math.round(ms / quarterNoteMs * TICKS_PER_QUARTER_NOTE);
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

  // docs-src/main.ts
  var audioContext = null;
  var player = null;
  var currentSong = null;
  var currentSongLabel = "No song loaded";
  var scrubberDragging = false;
  var animationFrameHandle = null;
  function log(message) {
    const pane = document.getElementById("log");
    pane.textContent += message + "\n";
    pane.scrollTop = pane.scrollHeight;
    console.log("[midi-player demo]", message);
  }
  function getAudioContext() {
    if (!audioContext) {
      audioContext = new AudioContext();
    }
    return audioContext;
  }
  function formatMs(ms) {
    const totalSeconds = Math.max(0, Math.round(ms / 1e3));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${seconds.toString().padStart(2, "0")}`;
  }
  function els() {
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
    const { trackList } = els();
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
    const { playPause } = els();
    if (!player) {
      playPause.textContent = "\u25B6 Play";
      playPause.disabled = true;
      return;
    }
    playPause.disabled = false;
    playPause.textContent = player.getState() === "playing" ? "\u23F8 Pause" : "\u25B6 Play";
  }
  function updateScrubberAndClock() {
    const { scrubber, currentTime, totalTime } = els();
    if (!player) return;
    const ms = player.getCurrentTimeMs();
    if (!scrubberDragging) {
      scrubber.value = String(Math.round(ms));
    }
    currentTime.textContent = formatMs(ms);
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
    const ctx = getAudioContext();
    player = createPlayer(ctx, song);
    player.onTimeUpdate(() => updateScrubberAndClock());
    const { scrubber, nowPlayingTitle } = els();
    scrubber.min = "0";
    scrubber.max = String(Math.max(1, Math.round(song.duration * 1e3)));
    scrubber.value = "0";
    nowPlayingTitle.textContent = label;
    renderTrackList(song);
    updatePlayPauseLabel();
    updateScrubberAndClock();
    log(`Loaded "${label}": ${song.trackSummaries.length} track(s), ${song.events.length} note(s), ${song.duration.toFixed(1)}s.`);
  }
  function ejectSong() {
    if (player) {
      player.stop();
      player.dispose();
      player = null;
    }
    currentSong = null;
    currentSongLabel = "No song loaded";
    const { scrubber, nowPlayingTitle, trackList, currentTime, totalTime } = els();
    scrubber.value = "0";
    scrubber.max = "1";
    nowPlayingTitle.textContent = currentSongLabel;
    trackList.innerHTML = '<p class="legend">Open a MIDI file or generate a test song to see its tracks here.</p>';
    currentTime.textContent = "0:00";
    totalTime.textContent = "0:00";
    updatePlayPauseLabel();
    log("Ejected. No song loaded.");
  }
  async function togglePlayPause() {
    if (!player) return;
    const ctx = getAudioContext();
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
    const e = els();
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
        log(`ERROR loading "${file.name}": ${error.message}`);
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
      duration: 0.6,
      ...overrides
    };
  }
  function buildTestPhraseEvents(program, baseNote) {
    const intervals = [0, 4, 7, 12];
    return intervals.map(
      (interval, index) => makeNoteEvent({ program, note: baseNote + interval, start: index * 0.45, duration: 0.4 })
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
      log(`--- Audition: ${label} (program ${program}) \u2014 low/mid/high test phrase ---`);
      for (const event of events) {
        const assignment = resolvePlaybackAssignment(event, {}, "gm");
        if (assignment.mode === "wave") {
          log(`  note ${event.note} -> OSCILLATOR waveform=${assignment.waveform}, freq=${assignment.frequencyHz.toFixed(1)}Hz`);
        }
      }
      loadSong(song, `[dev tool] ${label}`);
      const ctx = getAudioContext();
      await ctx.resume();
      player.play();
      startAnimationLoop();
    } catch (error) {
      log(`ERROR playing ${label}: ${error.message}`);
    }
  }
  async function playForgeSong(seed, genre) {
    try {
      log(`Generating midi-forge song: seed="${seed}" genre="${genre}" ...`);
      const forgeSong = generateSong({ seed, genre });
      const midiBytes = songToMidiBytes(forgeSong);
      const parsed = parseMidiFile(midiBytes);
      log(`  midi-forge produced ${forgeSong.notes.length} notes; parsed back ${parsed.events.length} events.`);
      loadSong(parsed, `midi-forge: ${genre} (seed "${seed}")`);
      const ctx = getAudioContext();
      await ctx.resume();
      player.play();
      startAnimationLoop();
      log(`  now playing via the real player transport (play/pause/seek/scrubber all active).`);
    } catch (error) {
      log(`ERROR playing forge song: ${error.message}`);
    }
  }
  function programName(program) {
    return GENERAL_MIDI_PROGRAM_NAMES[program] ?? `program ${program}`;
  }
  function wireButton(id, handler) {
    const button = document.getElementById(id);
    button.addEventListener("click", () => void handler());
  }
  function wireDevTools() {
    wireButton("btn-wave-0", () => playTestPhrase(0, `OSCILLATOR: ${programName(0)}`));
    wireButton("btn-wave-35", () => playTestPhrase(35, `OSCILLATOR: ${programName(35)}`));
    wireButton("btn-wave-50", () => playTestPhrase(50, `OSCILLATOR: ${programName(50)}`));
    wireButton("btn-wave-73", () => playTestPhrase(73, `OSCILLATOR: ${programName(73)}`));
    wireButton("btn-wave-81", () => playTestPhrase(81, `OSCILLATOR: ${programName(81)}`));
    wireButton("btn-wave-99", () => playTestPhrase(99, `OSCILLATOR: ${programName(99)}`));
    wireButton("btn-forge-80s", () => playForgeSong("midi-player-demo-80s", "80s"));
    wireButton("btn-forge-lounge", () => playForgeSong("midi-player-demo-lounge", "lounge-jazz"));
    wireButton("btn-forge-aerobics", () => playForgeSong("midi-player-demo-aerobics", "aerobics"));
  }
  function init() {
    log("Demo page loaded. Open a MIDI file, or use a developer test tool below to load a song, then use the transport controls.");
    ejectSong();
    wireTransport();
    wireDevTools();
    window.__midiPlayerDemoReady = true;
    log("All controls wired.");
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
//# sourceMappingURL=bundle.js.map
