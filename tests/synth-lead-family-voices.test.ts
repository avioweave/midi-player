import { describe, expect, it } from 'vitest';
import {
  SYNTH_LEAD_FAMILY_VOICES,
  LEAD_2_SAWTOOTH_PROFILE,
  LEAD_3_CALLIOPE_PROFILE,
  LEAD_4_CHIFF_PROFILE,
  LEAD_5_CHARANG_PROFILE,
  LEAD_6_VOICE_PROFILE,
  LEAD_7_FIFTHS_PROFILE,
  LEAD_8_BASS_LEAD_PROFILE,
  lead2SawtoothVoice,
  lead3CalliopeSynthVoice,
  lead4ChiffVoice,
  lead5CharangVoice,
  lead6VoiceVoice,
  lead7FifthsVoice,
  lead8BassLeadVoice,
} from '../src/synth-lead-family-voices.ts';

describe('GM program range coverage (Synth Lead family, 81-87)', () => {
  it('covers exactly one handler per program 81-87, none overlapping, none touching 80', () => {
    const handlers = [
      lead2SawtoothVoice,
      lead3CalliopeSynthVoice,
      lead4ChiffVoice,
      lead5CharangVoice,
      lead6VoiceVoice,
      lead7FifthsVoice,
      lead8BassLeadVoice,
    ];
    const programs = handlers.map((h) => h.programRange[0]);
    expect(programs).toEqual([81, 82, 83, 84, 85, 86, 87]);
    for (const h of handlers) expect(h.programRange[0]).toBe(h.programRange[1]);
  });

  it('SYNTH_LEAD_FAMILY_VOICES exposes all seven handlers', () => {
    expect(SYNTH_LEAD_FAMILY_VOICES).toHaveLength(7);
  });

  it('does NOT define a handler for program 80 (Lead 1, square) -- already claimed elsewhere', () => {
    expect(SYNTH_LEAD_FAMILY_VOICES.some((h) => h.programRange[0] <= 80 && h.programRange[1] >= 80)).toBe(false);
  });
});

describe('per-program synthesis-technique profile checks', () => {
  it('Lead 2 (sawtooth) is a plain sawtooth with a punchy, fast-attack/fast-release ADSR', () => {
    expect(LEAD_2_SAWTOOTH_PROFILE.waveform).toBe('sawtooth');
    expect(LEAD_2_SAWTOOTH_PROFILE.attackSeconds).toBeLessThan(0.02);
    expect(LEAD_2_SAWTOOTH_PROFILE.releaseSeconds).toBeLessThan(0.2);
    // light unison/supersaw-style detune for thickness, not a huge stack
    expect(LEAD_2_SAWTOOTH_PROFILE.unisonDetuneCents.length).toBeGreaterThan(1);
    expect(LEAD_2_SAWTOOTH_PROFILE.unisonDetuneCents.length).toBeLessThanOrEqual(3);
  });

  it('Lead 3 (calliope) is a bright, narrow-bandpass-filtered tone', () => {
    expect(LEAD_3_CALLIOPE_PROFILE.filter?.type).toBe('bandpass');
    expect(LEAD_3_CALLIOPE_PROFILE.filter!.q).toBeGreaterThan(1);
  });

  it('Lead 4 (chiff) layers a noise-burst attack transient on a sine/triangle core', () => {
    expect(['sine', 'triangle']).toContain(LEAD_4_CHIFF_PROFILE.waveform);
    expect(LEAD_4_CHIFF_PROFILE.noiseBurstAttack).toBeDefined();
    expect(LEAD_4_CHIFF_PROFILE.noiseBurstAttack!.cutoffHz).toBeGreaterThan(2000); // airy/breathy, not dark
  });

  it('Lead 5 (charang) adds extra odd harmonics (soft-clip-distortion stand-in)', () => {
    expect(LEAD_5_CHARANG_PROFILE.extraOddHarmonics).toBeDefined();
    expect(LEAD_5_CHARANG_PROFILE.extraOddHarmonics!.count).toBeGreaterThan(0);
  });

  it('Lead 6 (voice) has two vocal-formant bands', () => {
    expect(LEAD_6_VOICE_PROFILE.formants).toHaveLength(2);
  });

  it('Lead 7 (fifths) stacks a fifth above the fundamental, nothing else extra', () => {
    expect(LEAD_7_FIFTHS_PROFILE.fifthAboveGainFraction).toBeGreaterThan(0);
    expect(LEAD_7_FIFTHS_PROFILE.subOctaveGainFraction).toBeUndefined();
  });

  it('Lead 8 (bass + lead) layers a sub-octave oscillator, nothing else extra', () => {
    expect(LEAD_8_BASS_LEAD_PROFILE.subOctaveGainFraction).toBeGreaterThan(0);
    expect(LEAD_8_BASS_LEAD_PROFILE.fifthAboveGainFraction).toBeUndefined();
  });

  it('every lead profile has a short, punchy release (<=0.2s) -- leads do not sustain like pads', () => {
    for (const profile of [
      LEAD_2_SAWTOOTH_PROFILE,
      LEAD_3_CALLIOPE_PROFILE,
      LEAD_4_CHIFF_PROFILE,
      LEAD_5_CHARANG_PROFILE,
      LEAD_6_VOICE_PROFILE,
      LEAD_7_FIFTHS_PROFILE,
      LEAD_8_BASS_LEAD_PROFILE,
    ]) {
      expect(profile.releaseSeconds).toBeLessThanOrEqual(0.2);
    }
  });
});
