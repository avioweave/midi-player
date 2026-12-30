/**
 * Scale/mode definitions. Ported verbatim from bworlds'
 * `procedural-music-modes.ts` — plain semitone-offset data, no
 * tile/world coupling to remove.
 */
export const MODE_MIXOLYDIAN = [0, 2, 4, 5, 7, 9, 10] as const;
export const MODE_NATURAL_MINOR = [0, 2, 3, 5, 7, 8, 10] as const;
export const MODE_SUSPENDED_PENTATONIC = [0, 2, 5, 7, 9] as const;
export const MODE_MAJOR_PENTATONIC = [0, 2, 4, 7, 9] as const;
export const MODE_JAGGED_MINOR = [0, 2, 3, 6, 7, 8, 10] as const;
export const MODE_HOLLOW_MINOR = [0, 1, 3, 5, 7, 8, 10] as const;
export const MODE_FORMAL_MAJOR = [0, 2, 4, 5, 7, 9, 11] as const;

export const MODES = {
  mixolydian: MODE_MIXOLYDIAN,
  'natural-minor': MODE_NATURAL_MINOR,
  'suspended-pentatonic': MODE_SUSPENDED_PENTATONIC,
  'major-pentatonic': MODE_MAJOR_PENTATONIC,
  'jagged-minor': MODE_JAGGED_MINOR,
  'hollow-minor': MODE_HOLLOW_MINOR,
  'formal-major': MODE_FORMAL_MAJOR,
} as const;

export type ModeId = keyof typeof MODES;
