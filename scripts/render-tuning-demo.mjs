// scripts/render-tuning-demo.ts
import { OfflineAudioContext } from "node-web-audio-api";
import { writeFileSync, mkdirSync } from "node:fs";

// src/pitch.ts
var A4_MIDI_NOTE = 69;
var A4_FREQUENCY_HZ = 440;
function midiNoteToFrequencyHz(note) {
  return A4_FREQUENCY_HZ * Math.pow(2, (note - A4_MIDI_NOTE) / 12);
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
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const left = sorted[i];
    const right = sorted[i + 1];
    if (note >= left.note && note <= right.note) {
      const span = right.note - left.note;
      const t = span === 0 ? 0 : (note - left.note) / span;
      return left.cents + t * (right.cents - left.cents);
    }
  }
  return 0;
}
var UNEVEN_REGISTER_DRIFT_CURVE = [
  { note: 21, cents: -15 },
  { note: 47, cents: -5 },
  { note: 60, cents: 0 },
  { note: 72, cents: 6 },
  { note: 108, cents: 16 }
];
var PRISTINE_TUNING_PROFILE = { label: "Pristine (A440, no faults)" };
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
function scheduleHammerTransient(audioContext, destination, startTime, velocity, brightness, missingFelt = false) {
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
  const cutoffHz = HAMMER_CUTOFF_BASE_HZ + brightness * HAMMER_CUTOFF_VELOCITY_RANGE_HZ + (missingFelt ? MISSING_FELT_CUTOFF_BONUS_HZ : 0);
  filter.frequency.setValueAtTime(cutoffHz, startTime);
  filter.Q.setValueAtTime(0.7, startTime);
  const gain = audioContext.createGain();
  const velocityGain = Math.max(0.08, Math.min(1, velocity / 110));
  const peakGain = (0.06 + 0.16 * velocityGain) * (missingFelt ? MISSING_FELT_GAIN_MULTIPLIER : 1);
  gain.gain.setValueAtTime(1e-4, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + 2e-3);
  gain.gain.exponentialRampToValueAtTime(1e-4, startTime + HAMMER_TRANSIENT_DURATION_SECONDS);
  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  noiseSource.start(startTime);
  noiseSource.stop(startTime + HAMMER_TRANSIENT_DURATION_SECONDS + 0.01);
  if (missingFelt) {
    scheduleHammerThud(audioContext, destination, startTime, velocityGain);
  }
  return { noiseSource, filter, gain, durationSeconds: HAMMER_TRANSIENT_DURATION_SECONDS, cutoffHz };
}
function scheduleHammerThud(audioContext, destination, startTime, velocityGain) {
  const sampleRate = audioContext.sampleRate || 44100;
  const length = Math.max(1, Math.round(THUD_DURATION_SECONDS * sampleRate));
  const buffer = audioContext.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  const noiseSource = audioContext.createBufferSource();
  noiseSource.buffer = buffer;
  const filter = audioContext.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(THUD_CUTOFF_HZ, startTime);
  filter.Q.setValueAtTime(0.9, startTime);
  const gain = audioContext.createGain();
  const peakGain = 0.1 + 0.18 * velocityGain;
  gain.gain.setValueAtTime(1e-4, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + 4e-3);
  gain.gain.exponentialRampToValueAtTime(1e-4, startTime + THUD_DURATION_SECONDS);
  noiseSource.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  noiseSource.start(startTime);
  noiseSource.stop(startTime + THUD_DURATION_SECONDS + 0.01);
}
function schedulePianoVoice(audioContext, event, options = {}) {
  const registerProfile = options.registerProfile ?? getPianoRegisterProfile(event.note);
  const pedalEvents = options.pedalEvents ?? [];
  const startTime = Math.max(event.start, audioContext.currentTime);
  const noteOffTime = startTime + event.duration;
  const releaseStartTime = resolveSustainReleaseTime(pedalEvents, event.channel, noteOffTime);
  const stopTime = releaseStartTime + registerProfile.naturalDecaySeconds;
  const tuningProfile = options.tuningProfile;
  const fundamentalHz = midiNoteToFrequencyHz(event.note) * referencePitchRatio(tuningProfile?.referencePitch);
  const brightness = velocityToBrightness(event.velocity);
  const velocityGain = Math.max(0.08, Math.min(1, event.velocity / 110));
  const effectiveInharmonicityCoefficient = registerProfile.inharmonicityCoefficient * (tuningProfile?.stretchMultiplier ?? 1);
  const biasCents = totalBiasCentsForNote(tuningProfile, event.note);
  const biasRatio = centsToRatio(biasCents);
  const hasWobble = wobbleAppliesFor(tuningProfile?.wireTension);
  const wobbleDepthCents = tuningProfile?.wireTension?.wobbleDepthCents ?? 0;
  const wobbleRateHz = tuningProfile?.wireTension?.wobbleRateHz ?? 4;
  const noteGain = audioContext.createGain();
  noteGain.connect(audioContext.destination);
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
      const oscillator = audioContext.createOscillator();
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
      const partialGainNode = audioContext.createGain();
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
    audioContext,
    audioContext.destination,
    startTime,
    event.velocity,
    brightness,
    tuningProfile?.hammerFelt?.missingFelt ?? false
  );
  return { event, registerProfile, startTime, noteOffTime, releaseStartTime, stopTime, oscillators, noteGain, hammerTransient };
}
function schedulePianoSong(audioContext, song, options = {}) {
  const startAt = options.startAt ?? audioContext.currentTime;
  const pedalEventsByChannel = /* @__PURE__ */ new Map();
  const events = options.channel === void 0 ? song.events : song.events.filter((event) => event.channel === options.channel);
  const voices = [];
  for (const event of events) {
    if (!pedalEventsByChannel.has(event.channel)) {
      const shiftedPedalEvents = extractSustainPedalEvents(song, event.channel).map((pedal) => ({ ...pedal, start: pedal.start + startAt }));
      pedalEventsByChannel.set(event.channel, shiftedPedalEvents);
    }
    const shiftedEvent = { ...event, start: event.start + startAt };
    const tuningProfile = options.tuningProfileByTrack?.[event.trackIndex] ?? options.tuningProfileDefault;
    voices.push(
      schedulePianoVoice(audioContext, shiftedEvent, { pedalEvents: pedalEventsByChannel.get(event.channel), tuningProfile })
    );
  }
  return voices;
}

// scripts/render-tuning-demo.ts
var SAMPLE_RATE = 44100;
var CHANNELS = 2;
function encodeWav(audioBuffer, sampleRate, numberOfChannels) {
  const numFrames = audioBuffer.length;
  const bytesPerSample = 2;
  const blockAlign = numberOfChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const buffer = Buffer.alloc(44 + dataSize);
  let offset = 0;
  buffer.write("RIFF", offset);
  offset += 4;
  buffer.writeUInt32LE(36 + dataSize, offset);
  offset += 4;
  buffer.write("WAVE", offset);
  offset += 4;
  buffer.write("fmt ", offset);
  offset += 4;
  buffer.writeUInt32LE(16, offset);
  offset += 4;
  buffer.writeUInt16LE(1, offset);
  offset += 2;
  buffer.writeUInt16LE(numberOfChannels, offset);
  offset += 2;
  buffer.writeUInt32LE(sampleRate, offset);
  offset += 4;
  buffer.writeUInt32LE(sampleRate * blockAlign, offset);
  offset += 4;
  buffer.writeUInt16LE(blockAlign, offset);
  offset += 2;
  buffer.writeUInt16LE(16, offset);
  offset += 2;
  buffer.write("data", offset);
  offset += 4;
  buffer.writeUInt32LE(dataSize, offset);
  offset += 4;
  const channelData = [];
  for (let channel = 0; channel < numberOfChannels; channel += 1) channelData.push(audioBuffer.getChannelData(channel));
  let peak = 0;
  for (let channel = 0; channel < numberOfChannels; channel += 1) {
    const data = channelData[channel];
    for (let i = 0; i < data.length; i += 1) {
      const abs = Math.abs(data[i]);
      if (abs > peak) peak = abs;
    }
  }
  const targetPeak = 0.891;
  const normalizationScale = peak > targetPeak ? targetPeak / peak : 1;
  if (normalizationScale !== 1) {
    console.log(`  Peak was ${peak.toFixed(3)} (would clip) -- normalizing by x${normalizationScale.toFixed(4)}.`);
  }
  for (let frame = 0; frame < numFrames; frame += 1) {
    for (let channel = 0; channel < numberOfChannels; channel += 1) {
      const sample = Math.max(-1, Math.min(1, channelData[channel][frame] * normalizationScale));
      const intSample = sample < 0 ? sample * 32768 : sample * 32767;
      buffer.writeInt16LE(Math.round(intSample), offset);
      offset += 2;
    }
  }
  return buffer;
}
function buildPhraseEvents() {
  const notes = [36, 43, 48, 52, 55, 60, 64, 67, 72, 76, 79, 84, 91, 96];
  return notes.map((note, index) => ({
    trackIndex: 0,
    channel: 0,
    note,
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
    start: index * 0.4,
    duration: 0.55
  }));
}
function buildPhraseSong() {
  const events = buildPhraseEvents();
  const duration = events.reduce((m, e) => Math.max(m, e.start + e.duration), 0);
  return {
    format: 1,
    trackCount: 1,
    division: 480,
    duration,
    events,
    infoEvents: [],
    trackSummaries: [{
      index: 0,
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
    }],
    textMetadata: { copyright: [], text: [], instrument: [] },
    tempoMap: []
  };
}
async function renderProfile(song, outputPath, tuningProfileByTrack) {
  const extraTailSeconds = 8;
  const totalSeconds = song.duration + extraTailSeconds;
  const totalFrames = Math.ceil(totalSeconds * SAMPLE_RATE);
  const offlineContext = new OfflineAudioContext(CHANNELS, totalFrames, SAMPLE_RATE);
  const voices = schedulePianoSong(offlineContext, song, { tuningProfileByTrack });
  console.log(`  Scheduled ${voices.length} piano voice(s).`);
  const renderedBuffer = await offlineContext.startRendering();
  console.log(`  Rendered ${renderedBuffer.duration.toFixed(2)}s @ ${renderedBuffer.sampleRate}Hz, ${renderedBuffer.numberOfChannels}ch.`);
  const wavBytes = encodeWav(renderedBuffer, renderedBuffer.sampleRate, renderedBuffer.numberOfChannels);
  writeFileSync(outputPath, wavBytes);
  console.log(`  Wrote ${outputPath} (${wavBytes.length} bytes).`);
}
async function main() {
  const [, , outputDirArg] = process.argv;
  const outputDir = outputDirArg || ".";
  mkdirSync(outputDir, { recursive: true });
  const song = buildPhraseSong();
  console.log(`Phrase: ${song.events.length} notes, ${song.duration.toFixed(2)}s.`);
  console.log("\n--- Rendering: pristine (A440, no faults) ---");
  await renderProfile(song, `${outputDir}/tuning-demo-pristine.wav`, { 0: PRISTINE_TUNING_PROFILE });
  console.log("\n--- Rendering: badly out-of-tune saloon piano ---");
  await renderProfile(song, `${outputDir}/tuning-demo-badly-out-of-tune-saloon.wav`, { 0: BADLY_OUT_OF_TUNE_SALOON_PROFILE });
  console.log("\n--- Rendering: mostly fine, one weak string ---");
  await renderProfile(song, `${outputDir}/tuning-demo-mostly-fine-one-weak-string.wav`, { 0: MOSTLY_FINE_ONE_WEAK_STRING_PROFILE });
  console.log("\nDone.");
}
main().catch((error) => {
  console.error(error);
  process.exit(1);
});
