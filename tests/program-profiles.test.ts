import { describe, expect, it } from 'vitest';
import {
  getProgramMeaning,
  isDrumBankSelected,
  isPercussionEvent,
  resolveEffectiveProgram,
} from '../src/program-profiles.ts';

describe('GM/GS/XG/game program profiles', () => {
  it('resolves a known GM program name under the gm profile with no annotation', () => {
    expect(getProgramMeaning(35)).toBe('(Fretless Bass)');
    expect(getProgramMeaning(0, 'gm')).toBe('(Acoustic Grand Piano)');
  });

  it('annotates the same GM table differently per profile', () => {
    expect(getProgramMeaning(35, 'gs')).toBe('(Fretless Bass, GS base)');
    expect(getProgramMeaning(35, 'xg')).toBe('(Fretless Bass, XG base)');
    expect(getProgramMeaning(35, 'game')).toBe('(Fretless Bass, game hint)');
  });

  it('returns "(unknown)" for an out-of-range program number under any profile', () => {
    expect(getProgramMeaning(200, 'gm')).toBe('(unknown)');
    expect(getProgramMeaning(-1, 'xg')).toBe('(unknown)');
  });

  it('flags bank MSB/LSB 120/126/127 as drum-kit banks (GS/XG convention)', () => {
    expect(isDrumBankSelected(120, 0)).toBe(true);
    expect(isDrumBankSelected(0, 126)).toBe(true);
    expect(isDrumBankSelected(0, 0)).toBe(false);
    expect(isDrumBankSelected(1, 2)).toBe(false);
  });

  it('treats channel 10 (index 9) as percussion under every profile', () => {
    for (const profile of ['gm', 'gs', 'xg', 'game'] as const) {
      expect(isPercussionEvent({ channel: 9, bankMsb: 0, bankLsb: 0 }, profile)).toBe(true);
    }
  });

  it('only GS/XG/game honor bank-select drum kits on a non-10 channel; plain GM does not', () => {
    const event = { channel: 2, bankMsb: 120, bankLsb: 0 };
    expect(isPercussionEvent(event, 'gm')).toBe(false);
    expect(isPercussionEvent(event, 'gs')).toBe(true);
    expect(isPercussionEvent(event, 'xg')).toBe(true);
    expect(isPercussionEvent(event, 'game')).toBe(true);
  });

  it('under gm/gs/xg, the effective program is always the raw program number', () => {
    for (const profile of ['gm', 'gs', 'xg'] as const) {
      expect(resolveEffectiveProgram({ program: 12 }, profile, 'Totally Misleading Name Bass')).toBe(12);
    }
  });

  it('under the game heuristic profile, a descriptive track name overrides a wrong/unhelpful program', () => {
    // Program 12 is "Vibraphone" in GM, but the track is clearly named as a bass part.
    expect(resolveEffectiveProgram({ program: 12 }, 'game', 'Bass Guitar (Lead)')).toBe(35);
    expect(resolveEffectiveProgram({ program: 12 }, 'game', 'Pad Atmosphere FX')).toBe(99);
    expect(resolveEffectiveProgram({ program: 12 }, 'game', 'String Section')).toBe(50);
  });

  it('under the game heuristic profile, falls back to the raw program number when no name hint matches', () => {
    expect(resolveEffectiveProgram({ program: 12 }, 'game', 'Track 3')).toBe(12);
    expect(resolveEffectiveProgram({ program: 12 }, 'game', undefined)).toBe(12);
  });
});
