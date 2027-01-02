"use strict";
(() => {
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

  // src/pitch.ts
  var A4_MIDI_NOTE = 69;
  var A4_FREQUENCY_HZ = 440;
  function midiNoteToFrequencyHz(note) {
    return A4_FREQUENCY_HZ * Math.pow(2, (note - A4_MIDI_NOTE) / 12);
  }

  // src/piano-acoustic-voice.ts
  var SUSTAIN_PEDAL_CONTROLLER = 64;
  var PEDAL_DOWN_THRESHOLD = 64;
  var MIN_ATTACK_SECONDS = 5e-3;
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
  function scheduleHammerTransient(audioContext, destination, startTime, velocity, brightness) {
    if (typeof audioContext.createBufferSource !== "function" || typeof audioContext.createBuffer !== "function") {
      return null;
    }
    const sampleRate = audioContext.sampleRate || 44100;
    const length = Math.max(1, Math.round(HAMMER_TRANSIENT_DURATION_SECONDS * sampleRate));
    const buffer = audioContext.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    const noiseSource = audioContext.createBufferSource();
    noiseSource.buffer = buffer;
    const filter = audioContext.createBiquadFilter();
    filter.type = "highpass";
    const cutoffHz = HAMMER_CUTOFF_BASE_HZ + brightness * HAMMER_CUTOFF_VELOCITY_RANGE_HZ;
    filter.frequency.setValueAtTime(cutoffHz, startTime);
    filter.Q.setValueAtTime(0.7, startTime);
    const gain = audioContext.createGain();
    const velocityGain = Math.max(0.08, Math.min(1, velocity / 110));
    const peakGain = 0.06 + 0.16 * velocityGain;
    gain.gain.setValueAtTime(1e-4, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 2e-3);
    gain.gain.exponentialRampToValueAtTime(1e-4, startTime + HAMMER_TRANSIENT_DURATION_SECONDS);
    noiseSource.connect(filter);
    filter.connect(gain);
    gain.connect(destination);
    noiseSource.start(startTime);
    noiseSource.stop(startTime + HAMMER_TRANSIENT_DURATION_SECONDS + 0.01);
    return { noiseSource, filter, gain, durationSeconds: HAMMER_TRANSIENT_DURATION_SECONDS, cutoffHz };
  }
  function schedulePianoVoice(audioContext, event, options = {}) {
    const registerProfile = options.registerProfile ?? getPianoRegisterProfile(event.note);
    const pedalEvents = options.pedalEvents ?? [];
    const startTime = Math.max(event.start, audioContext.currentTime);
    const noteOffTime = startTime + event.duration;
    const releaseStartTime = resolveSustainReleaseTime(pedalEvents, event.channel, noteOffTime);
    const stopTime = releaseStartTime + registerProfile.naturalDecaySeconds;
    const fundamentalHz = midiNoteToFrequencyHz(event.note);
    const brightness = velocityToBrightness(event.velocity);
    const velocityGain = Math.max(0.08, Math.min(1, event.velocity / 110));
    const noteGain = audioContext.createGain();
    noteGain.connect(audioContext.destination);
    const oscillators = [];
    const partialGainSum = registerProfile.partials.reduce((sum, partial) => sum + partial.gain, 0);
    for (const partial of registerProfile.partials) {
      const isFundamental = partial.ratio === 1;
      const brightnessWeight = isFundamental ? 1 : 0.4 + 0.6 * brightness;
      const partialGain = partial.gain * brightnessWeight / partialGainSum;
      const partialFrequencyHz = stretchedPartialFrequencyHz(fundamentalHz, partial.ratio, registerProfile.inharmonicityCoefficient);
      const unisonCount = isFundamental ? registerProfile.unisonStrings : 1;
      for (let string = 0; string < unisonCount; string += 1) {
        const detuneCents = unisonCount > 1 ? (string - (unisonCount - 1) / 2) * registerProfile.unisonDetuneCents : 0;
        const detunedFrequencyHz = partialFrequencyHz * Math.pow(2, detuneCents / 1200);
        const oscillator = audioContext.createOscillator();
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(detunedFrequencyHz, startTime);
        const partialGainNode = audioContext.createGain();
        partialGainNode.gain.setValueAtTime(partialGain / unisonCount, startTime);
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
    const hammerTransient = scheduleHammerTransient(audioContext, audioContext.destination, startTime, event.velocity, brightness);
    return { event, registerProfile, startTime, noteOffTime, releaseStartTime, stopTime, oscillators, noteGain, hammerTransient };
  }

  // src/instrument-family-voices.ts
  var pianoFamilyVoice = {
    name: "piano",
    programRange: [0, 7],
    schedule(audioContext, event, shiftedEvent, assignment, context, cache) {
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
      const pianoVoice = schedulePianoVoice(audioContext, shiftedEvent, { pedalEvents: pedalEventsByChannel.get(event.channel) });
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

  // src/gm-instrument-catalog.ts
  var GM_FAMILIES = [
    { id: 0, slug: "piano", name: "Piano", programRange: [0, 7] },
    { id: 1, slug: "chromatic-percussion", name: "Chromatic Percussion", programRange: [8, 15] },
    { id: 2, slug: "organ", name: "Organ", programRange: [16, 23] },
    { id: 3, slug: "guitar", name: "Guitar", programRange: [24, 31] },
    { id: 4, slug: "bass", name: "Bass", programRange: [32, 39] },
    { id: 5, slug: "strings", name: "Strings", programRange: [40, 47] },
    { id: 6, slug: "ensemble", name: "Ensemble", programRange: [48, 55] },
    { id: 7, slug: "brass", name: "Brass", programRange: [56, 63] },
    { id: 8, slug: "reed", name: "Reed", programRange: [64, 71] },
    { id: 9, slug: "pipe", name: "Pipe", programRange: [72, 79] },
    { id: 10, slug: "synth-lead", name: "Synth Lead", programRange: [80, 87] },
    { id: 11, slug: "synth-pad", name: "Synth Pad", programRange: [88, 95] },
    { id: 12, slug: "synth-effects", name: "Synth Effects", programRange: [96, 103] },
    { id: 13, slug: "ethnic", name: "Ethnic", programRange: [104, 111] },
    { id: 14, slug: "percussive", name: "Percussive", programRange: [112, 119] },
    { id: 15, slug: "sound-effects", name: "Sound Effects", programRange: [120, 127] }
  ];
  function familyForProgram(program) {
    const family = GM_FAMILIES.find((f) => program >= f.programRange[0] && program <= f.programRange[1]);
    if (!family) throw new Error(`GM program ${program} out of range 0-127`);
    return family;
  }
  function voiceHandlerForProgram(program) {
    return INSTRUMENT_FAMILY_VOICES.find((h) => program >= h.programRange[0] && program <= h.programRange[1]) ?? null;
  }
  function buildGmInstrumentCatalog() {
    const entries = [];
    for (let program = 0; program < 128; program += 1) {
      const handler = voiceHandlerForProgram(program);
      entries.push({
        program,
        name: GENERAL_MIDI_PROGRAM_NAMES[program] ?? `Program ${program}`,
        family: familyForProgram(program),
        hasVoiceModel: handler !== null,
        voiceModelName: handler?.name ?? null
      });
    }
    return entries;
  }

  // docs-src/instruments-page.ts
  function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
  }
  function renderIndexTable() {
    const container = document.getElementById("gm-instrument-table");
    if (!container) return;
    const catalog = buildGmInstrumentCatalog();
    const rowsHtml = GM_FAMILIES.map((family) => {
      const entries = catalog.filter((e) => e.family.id === family.id);
      const familyHeaderRow = `
      <tr class="family-header-row">
        <td colspan="4">
          <strong>${family.id + 1}. ${escapeHtml(family.name)}</strong>
          (programs ${family.programRange[0]}-${family.programRange[1]})
          <span class="family-tag">family ${family.id + 1} of 16</span>
          &mdash; <a href="./families/${family.slug}.html">research page &rarr;</a>
        </td>
      </tr>`;
      const programRows = entries.map(
        (entry) => `
        <tr>
          <td>${entry.program}</td>
          <td>${escapeHtml(entry.name)}</td>
          <td><a href="./families/${family.slug}.html">${escapeHtml(family.name)}</a></td>
          <td>${entry.hasVoiceModel ? "\u2705 Real model" : "\u2014 Flat oscillator fallback"}</td>
        </tr>`
      ).join("");
      return familyHeaderRow + programRows;
    }).join("");
    container.innerHTML = `
    <table>
      <thead><tr><th>Program</th><th>Name</th><th>Family</th><th>Voice model status</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>`;
  }
  function init() {
    renderIndexTable();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
//# sourceMappingURL=instruments-bundle.js.map
