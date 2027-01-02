import { describe, expect, it } from 'vitest';
import {
  SYNTH_EFFECTS_FAMILY_VOICES,
  FX_1_RAIN_PROFILE,
  FX_2_SOUNDTRACK_PROFILE,
  FX_3_CRYSTAL_PROFILE,
  FX_4_ATMOSPHERE_PROFILE,
  FX_5_BRIGHTNESS_PROFILE,
  FX_6_GOBLINS_PROFILE,
  FX_7_ECHOES_PROFILE,
  FX_8_SCI_FI_PROFILE,
} from '../src/synth-effects-family-voices.ts';
import { PAD_7_HALO_PROFILE } from '../src/synth-pad-family-voices.ts';

describe('GM program range coverage (Synth Effects family, 96-103)', () => {
  it('covers exactly one handler per program 96-103', () => {
    const programs = SYNTH_EFFECTS_FAMILY_VOICES.map((h) => h.programRange[0]);
    expect(programs).toEqual([96, 97, 98, 99, 100, 101, 102, 103]);
    for (const h of SYNTH_EFFECTS_FAMILY_VOICES) expect(h.programRange[0]).toBe(h.programRange[1]);
  });
});

describe('per-program synthesis-technique profile checks', () => {
  it('FX 1 (rain) has a filtered noise bed plus pitched droplet blips', () => {
    expect(FX_1_RAIN_PROFILE.noiseBurstAttack).toBeDefined();
    expect(FX_1_RAIN_PROFILE.droplets).toBeDefined();
    expect(FX_1_RAIN_PROFILE.droplets!.count).toBeGreaterThan(0);
  });

  it('FX 2 (soundtrack) is a sustained, detuned-unison drone built on the pad-style slow-attack engine', () => {
    expect(FX_2_SOUNDTRACK_PROFILE.attackSeconds).toBeGreaterThan(0.3);
    expect(FX_2_SOUNDTRACK_PROFILE.unisonDetuneCents.length).toBeGreaterThan(1);
  });

  it('FX 3 (crystal) uses the FM-sideband spectrum with a short, fast-decay pluck envelope', () => {
    expect(FX_3_CRYSTAL_PROFILE.fmSidebands).toBeDefined();
    expect(FX_3_CRYSTAL_PROFILE.attackSeconds).toBeLessThan(0.02);
    expect(FX_3_CRYSTAL_PROFILE.sustainLevel).toBeLessThan(0.3); // decays away, doesn't sustain like a pad
  });

  it('FX 4 (atmosphere) is darker (lower filter cutoff) and slower (longer attack) than Pad 7 halo', () => {
    expect(FX_4_ATMOSPHERE_PROFILE.filter?.startHz).toBeLessThan(400);
    expect(FX_4_ATMOSPHERE_PROFILE.attackSeconds).toBeGreaterThan(PAD_7_HALO_PROFILE.attackSeconds);
  });

  it('FX 5 (brightness) has a rising filter sweep', () => {
    expect(FX_5_BRIGHTNESS_PROFILE.filter?.endHz).toBeGreaterThan(FX_5_BRIGHTNESS_PROFILE.filter!.startHz);
  });

  it('FX 6 (goblins) uses exact sine ring modulation plus vocal formants for a voice-like-but-weird character', () => {
    expect(FX_6_GOBLINS_PROFILE.ringModulatorHz).toBeGreaterThan(0);
    expect(FX_6_GOBLINS_PROFILE.formants).toHaveLength(2);
  });

  it('FX 7 (echoes) is a short tone through real discrete echo taps', () => {
    expect(FX_7_ECHOES_PROFILE.echo).toBeDefined();
    expect(FX_7_ECHOES_PROFILE.echo!.tapCount).toBeGreaterThanOrEqual(3);
    expect(FX_7_ECHOES_PROFILE.sustainLevel).toBeLessThan(0.3); // the base tone itself doesn't sustain
  });

  it('FX 8 (sci-fi) has a rising-then-falling pitch sweep', () => {
    expect(FX_8_SCI_FI_PROFILE.pitchSweep).toBeDefined();
    expect(FX_8_SCI_FI_PROFILE.pitchSweep!.thenBackDown).toBe(true);
    expect(FX_8_SCI_FI_PROFILE.pitchSweep!.endRatio).toBeGreaterThan(FX_8_SCI_FI_PROFILE.pitchSweep!.startRatio);
  });
});
