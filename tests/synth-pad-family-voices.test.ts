import { describe, expect, it } from 'vitest';
import {
  SYNTH_PAD_FAMILY_VOICES,
  PAD_1_NEW_AGE_PROFILE,
  PAD_2_WARM_PROFILE,
  PAD_3_POLYSYNTH_PROFILE,
  PAD_4_CHOIR_PROFILE,
  PAD_5_BOWED_PROFILE,
  PAD_6_METALLIC_PROFILE,
  PAD_7_HALO_PROFILE,
  PAD_8_SWEEP_PROFILE,
} from '../src/synth-pad-family-voices.ts';
import { LEAD_2_SAWTOOTH_PROFILE } from '../src/synth-lead-family-voices.ts';

const ALL_PAD_PROFILES = [
  PAD_1_NEW_AGE_PROFILE,
  PAD_2_WARM_PROFILE,
  PAD_3_POLYSYNTH_PROFILE,
  PAD_4_CHOIR_PROFILE,
  PAD_5_BOWED_PROFILE,
  PAD_6_METALLIC_PROFILE,
  PAD_7_HALO_PROFILE,
  PAD_8_SWEEP_PROFILE,
];

describe('GM program range coverage (Synth Pad family, 88-95)', () => {
  it('covers exactly one handler per program 88-95', () => {
    const programs = SYNTH_PAD_FAMILY_VOICES.map((h) => h.programRange[0]);
    expect(programs).toEqual([88, 89, 90, 91, 92, 93, 94, 95]);
    for (const h of SYNTH_PAD_FAMILY_VOICES) expect(h.programRange[0]).toBe(h.programRange[1]);
  });
});

describe('the defining pad characteristic: slow attack AND long release, on every program', () => {
  it('every pad profile has a measurably slower attack than a lead profile', () => {
    for (const pad of ALL_PAD_PROFILES) {
      expect(pad.attackSeconds).toBeGreaterThan(LEAD_2_SAWTOOTH_PROFILE.attackSeconds * 20);
    }
  });

  it('every pad profile has a measurably longer release than a lead profile', () => {
    for (const pad of ALL_PAD_PROFILES) {
      expect(pad.releaseSeconds).toBeGreaterThan(LEAD_2_SAWTOOTH_PROFILE.releaseSeconds * 5);
    }
  });
});

describe('per-program synthesis-technique profile checks', () => {
  it('Pad 1 (new age) has a slow LFO-style filter wobble', () => {
    expect(PAD_1_NEW_AGE_PROFILE.filter?.wobbleCycles).toBeGreaterThan(0);
  });

  it('Pad 2 (warm) is a lowpass-filtered sawtooth with the cutoff rolled down low', () => {
    expect(PAD_2_WARM_PROFILE.waveform).toBe('sawtooth');
    expect(PAD_2_WARM_PROFILE.filter?.type).toBe('lowpass');
    expect(PAD_2_WARM_PROFILE.filter!.startHz).toBeLessThan(1500);
  });

  it('Pad 3 (polysynth) is a wide detuned-unison sawtooth stack (4+ voices)', () => {
    expect(PAD_3_POLYSYNTH_PROFILE.waveform).toBe('sawtooth');
    expect(PAD_3_POLYSYNTH_PROFILE.unisonDetuneCents.length).toBeGreaterThanOrEqual(4);
  });

  it('Pad 4 (choir) has vocal-formant bands', () => {
    expect(PAD_4_CHOIR_PROFILE.formants).toHaveLength(2);
  });

  it('Pad 5 (bowed) has the slowest attack of the sustained-swell-style pads', () => {
    expect(PAD_5_BOWED_PROFILE.attackSeconds).toBeGreaterThanOrEqual(PAD_2_WARM_PROFILE.attackSeconds);
  });

  it('Pad 6 (metallic) uses the FM-sideband spectrum for inharmonic, bell-like partials', () => {
    expect(PAD_6_METALLIC_PROFILE.fmSidebands).toBeDefined();
    expect(Number.isInteger(PAD_6_METALLIC_PROFILE.fmSidebands!.modulatorRatio)).toBe(false); // non-integer ratio -> inharmonic
  });

  it('Pad 7 (halo) has echo taps for a reverb-like ambient tail and the longest release', () => {
    expect(PAD_7_HALO_PROFILE.echo).toBeDefined();
    expect(PAD_7_HALO_PROFILE.releaseSeconds).toBeGreaterThanOrEqual(
      Math.max(...ALL_PAD_PROFILES.filter((p) => p !== PAD_7_HALO_PROFILE).map((p) => p.releaseSeconds))
    );
  });

  it('Pad 8 (sweep) has a rising filter sweep (endHz above startHz)', () => {
    expect(PAD_8_SWEEP_PROFILE.filter?.endHz).toBeDefined();
    expect(PAD_8_SWEEP_PROFILE.filter!.endHz!).toBeGreaterThan(PAD_8_SWEEP_PROFILE.filter!.startHz);
  });
});
