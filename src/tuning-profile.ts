/**
 * Player-level piano mistuning model: reference-pitch standards and named
 * mechanical "tuning fault" types, applied ON TOP OF the existing
 * register-dependent Fletcher stiff-string inharmonicity model in
 * `piano-acoustic-voice.ts` -- NOT a replacement for it, and NOT baked into
 * any MIDI file. A `.mid` file has no opinion on tuning; the same file can
 * be played "pristine" or "badly out of tune" purely by what `TuningProfile`
 * the *player* is configured with per track, at scheduling time.
 *
 * See `docs/tuning-fault-research.md` for the cited acoustic/historical
 * research this file encodes, and that doc's "What this does not do"
 * section for fault types that don't cleanly fit the additive-synthesis
 * architecture used here.
 *
 * Grounding in one sentence per concept (full citations in the research
 * doc): inharmonicity (Fletcher's stiff-string model, already in
 * `piano-acoustic-voice.ts`) is a PHYSICAL property of every real string,
 * present even on a perfectly-maintained piano; mistuning (this file) is a
 * MAINTENANCE/drift property -- how far the tuner's (or neglect's) actual
 * pitch has wandered from the intended one -- and the two compose: a
 * detuned string is still a stiff string.
 */
import type { PianoRegisterProfile } from './piano-acoustic-voice.ts';

// ---------------------------------------------------------------------
// 1. Reference pitch: historical/geographic concert-pitch standards.
// ---------------------------------------------------------------------

/**
 * Named historical/geographic concert-pitch standards (the frequency, in
 * Hz, assigned to the A above middle C -- MIDI note 69). See
 * `docs/tuning-fault-research.md` section 1 for sources; in short:
 * - `baroque415`: ~415 Hz, the "French pitch"/Kammerton used for Baroque
 *   woodwinds and still the default for period-instrument Baroque
 *   performance today -- roughly a semitone below A440 (Britannica,
 *   "Pitch"; the relationship is conventional/approximate, not a single
 *   historical measurement, since pitch varied by city and era).
 * - `classicalEra430`: ~430 Hz ("Classical pitch"), representative of the
 *   pitch environment around 1800 associated with Mozart-era instruments
 *   (ISO Focus+ 2012, "Did you know..."; that source gives 422 Hz for the
 *   most common "Classical Pitch" of the era and notes period tuning forks
 *   at 423.2 Hz (1815) and 435 Hz (1826) -- we use 430 Hz as a round
 *   representative midpoint of that documented range, not a single cited
 *   measurement).
 * - `oldPhilharmonic452`: ~452 Hz, the sharp "old Philharmonic pitch"
 *   19th-century British orchestral/concert-hall standard, replaced in
 *   1896 by the lower "new Philharmonic pitch" (~439 Hz) (Wikipedia,
 *   "Concert pitch").
 * - `diapasonNormal435`: 435 Hz, the French government's 1859 legal
 *   standard ("diapason normal"), the first nationwide/international
 *   pitch standardization effort, adopted by several European countries
 *   at the 1885 Vienna conference (Britannica; Wikipedia "Concert pitch";
 *   Fourcade, "Negotiating the Pitch", Springer 2017).
 * - `newPhilharmonic439`: 439 Hz, Britain's 1896 replacement for the old
 *   Philharmonic pitch (Wikipedia, "Concert pitch").
 * - `a440` (default): 440 Hz, recommended at the 1939 London international
 *   conference, adopted as ISO technical standard in 1955 and reaffirmed
 *   as ISO 16 in 1975 -- the modern standard most instruments use today
 *   (Wikipedia, "Concert pitch"; Fourcade 2017).
 */
export type ReferencePitchPresetName =
  | 'baroque415'
  | 'classicalEra430'
  | 'diapasonNormal435'
  | 'oldPhilharmonic452'
  | 'newPhilharmonic439'
  | 'a440';

export const REFERENCE_PITCH_PRESETS: Record<ReferencePitchPresetName, { label: string; hz: number; note: string }> = {
  baroque415: {
    label: 'Baroque pitch (~415 Hz)',
    hz: 415,
    note: 'French Baroque "Kammerton", ~a semitone below A440; the common default for period-instrument Baroque performance today.',
  },
  classicalEra430: {
    label: 'Classical-era pitch (~430 Hz)',
    hz: 430,
    note: 'Representative of documented Classical-era tuning forks (422-435 Hz, ISO Focus+ 2012); 430 Hz is a round midpoint, not one measurement.',
  },
  diapasonNormal435: {
    label: 'Diapason normal, 1859 French standard (435 Hz)',
    hz: 435,
    note: 'France\'s 1859 legal pitch standard, the first nationwide pitch standardization, later adopted internationally at Vienna 1885.',
  },
  oldPhilharmonic452: {
    label: 'Old Philharmonic pitch (~452 Hz)',
    hz: 452,
    note: '19th-century sharp British orchestral/concert-hall standard, used in some London halls until replaced in 1896.',
  },
  newPhilharmonic439: {
    label: 'New Philharmonic pitch (439 Hz)',
    hz: 439,
    note: 'Britain\'s 1896 replacement for the old Philharmonic pitch, itself replaced by A440 in 1939.',
  },
  a440: {
    label: 'A440 (modern standard, default)',
    hz: 440,
    note: '1939 London conference recommendation; ISO standard since 1955, reaffirmed as ISO 16 in 1975.',
  },
};

const MODERN_A4_HZ = 440;

/** A reference pitch is either a named historical/geographic preset, or a
 * raw Hz override (for a specific tuning fork measurement, an arbitrary
 * experiment, etc.) -- "a440" (the modern default) if omitted entirely. */
export type ReferencePitch = ReferencePitchPresetName | { hz: number };

export function resolveReferencePitchHz(reference: ReferencePitch | undefined): number {
  if (reference === undefined) return MODERN_A4_HZ;
  if (typeof reference === 'object') return reference.hz;
  return REFERENCE_PITCH_PRESETS[reference].hz;
}

/** The linear frequency multiplier a non-A440 reference pitch applies to
 * every note (e.g. 415/440 for Baroque pitch). Multiplying, not adding
 * semitones, is correct here because every note shifts by the same ratio
 * -- real historical pitch standards moved the whole instrument's tuning,
 * not one note. */
export function referencePitchRatio(reference: ReferencePitch | undefined): number {
  return resolveReferencePitchHz(reference) / MODERN_A4_HZ;
}

// ---------------------------------------------------------------------
// 2. Register-dependent detune curve ("uneven drift across registers").
// ---------------------------------------------------------------------

/** A breakpoint in a register-detune curve: at and below this MIDI note,
 * apply this many cents of offset (linearly interpolated between sorted
 * breakpoints; clamped outside the given range). Positive = sharp,
 * negative = flat. */
export interface RegisterDriftPoint {
  note: number;
  cents: number;
}

/** Evaluates a piecewise-linear register-drift curve at a MIDI note
 * number. An empty curve means "no drift" (0 cents everywhere). This is
 * deliberately a curve, not a flat offset -- "uneven drift across
 * registers" (e.g. flat bass, sharp treble) needs different cents at
 * different notes, and a real out-of-tune piano's drift is rarely a
 * single step function either, so linear interpolation between a handful
 * of breakpoints is both simple and expressive enough to describe
 * "gradually worse toward one end", "sags in the middle", etc. */
export function evaluateRegisterDriftCents(curve: RegisterDriftPoint[] | undefined, note: number): number {
  if (!curve || curve.length === 0) return 0;
  const sorted = [...curve].sort((a, b) => a.note - b.note);
  if (note <= sorted[0]!.note) return sorted[0]!.cents;
  if (note >= sorted[sorted.length - 1]!.note) return sorted[sorted.length - 1]!.cents;
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const left = sorted[i]!;
    const right = sorted[i + 1]!;
    if (note >= left.note && note <= right.note) {
      const span = right.note - left.note;
      const t = span === 0 ? 0 : (note - left.note) / span;
      return left.cents + t * (right.cents - left.cents);
    }
  }
  return 0;
}

/** Convenience curves for the two fault types the user named explicitly
 * ("a slightly flat bass specifically" / "a slightly sharp treble
 * specifically"), plus a combined "uneven drift" example curve (bass
 * flat, treble sharp) -- these are representative starting points a
 * caller can use as-is or override with their own `RegisterDriftPoint[]`. */
export const SLIGHTLY_FLAT_BASS_CURVE: RegisterDriftPoint[] = [
  { note: 21, cents: -12 },
  { note: 47, cents: -4 },
  { note: 48, cents: 0 },
  { note: 108, cents: 0 },
];

export const SLIGHTLY_SHARP_TREBLE_CURVE: RegisterDriftPoint[] = [
  { note: 21, cents: 0 },
  { note: 71, cents: 0 },
  { note: 72, cents: 4 },
  { note: 108, cents: 10 },
];

export const UNEVEN_REGISTER_DRIFT_CURVE: RegisterDriftPoint[] = [
  { note: 21, cents: -15 },
  { note: 47, cents: -5 },
  { note: 60, cents: 0 },
  { note: 72, cents: 6 },
  { note: 108, cents: 16 },
];

// ---------------------------------------------------------------------
// 3. Named mechanical fault types.
// ---------------------------------------------------------------------

/**
 * Loose/tight tuning-wire bias: an overall sharp (`biasCents` > 0, tight
 * wire holding more tension than intended) or flat (`biasCents` < 0, loose
 * wire under less tension) pitch offset applied to the whole note, on top
 * of any register-drift curve. `wobble` models the further real effect
 * that a *very* loose wire doesn't just sit flat -- a pin that has truly
 * lost its grip keeps creeping/slipping under the string's own tension and
 * the hammer-strike impulse, so the pitch audibly wanders within the note
 * rather than holding still (see research doc section 3.1). Tight wire
 * (overwound past design tension) does not exhibit this creep -- it is
 * mechanically stable, just sharp -- so `wobble` only makes sense paired
 * with a flat/negative bias and is ignored (treated as 0) for biasCents >= 0.
 */
export interface LooseTightWireFault {
  biasCents: number;
  /** 0 = rock steady, higher = more audible pitch creep/wobble over the
   * note's duration (only applies when biasCents < 0, i.e. loose wire). */
  wobbleDepthCents?: number;
  /** Wobble cycle rate in Hz; ignored if wobbleDepthCents is 0/omitted. */
  wobbleRateHz?: number;
}

/**
 * "Uneven drift across registers" and the specific flat-bass/sharp-treble
 * cases are modeled as a `RegisterDriftPoint[]` curve (section 2 above),
 * attached directly on `TuningProfile.registerDriftCurve` rather than as
 * its own fault-type field, since a curve already generalizes a flat
 * offset (a single-breakpoint curve IS a flat offset).
 */

/** Stretched-octave exaggeration: multiplies the existing Fletcher
 * stiff-string `inharmonicityCoefficient` the register profile already
 * supplies (see `piano-acoustic-voice.ts`'s `PianoRegisterProfile`) rather
 * than inventing a second, parallel stretch mechanism. 1 = unchanged
 * (normal Railsback-curve stretch as the existing model already produces);
 * >1 = exaggerated/over-stretched octaves; <1 (including negative, which
 * flips the sign) = compressed or inverted stretch. This is deliberately
 * implemented as a multiplier on the SAME physical quantity the
 * inharmonicity model already uses, because "how far this piano's octaves
 * are stretched beyond/short of normal" is a real piano-tuner concept
 * (tuners intentionally widen the inharmonicity-driven stretch further
 * than the physics alone would produce, or a badly-serviced piano can have
 * it under- or irregularly-applied) -- see research doc section 3.2.
 */
export type StretchMultiplier = number;

/**
 * One unison string's mistuning state, for notes with multiple strings
 * per key (see `PianoRegisterProfile.unisonStrings`). Distinguishes the
 * two mechanically different unison faults the user explicitly separated:
 * - "missing wire/string": the string is physically gone/deadened, so it
 *   contributes NO sound at all -- a timbre/volume change, not a pitch
 *   effect (thinner, weaker tone because fewer strings are exciting the
 *   bridge).
 * - "lost grip on its tuning pin": the string is still present and still
 *   sounds, but has drifted in pitch relative to its unison siblings by a
 *   few cents -- this produces a beating/chorus-like slow wobble
 *   characteristic of near-unison frequency differences (see research doc
 *   section 3.3), which is acoustically distinct from simply removing a
 *   string.
 */
export interface UnisonStringFault {
  /** Missing wire/string: 0..(unisonStrings-1) strings dropped entirely
   * (silently omitted from synthesis -- no oscillator built for them).
   * Must leave at least one string sounding. */
  missingStringCount?: number;
  /** Lost-grip unison: one string detuned from its siblings by this many
   * EXTRA cents (added on top of the normal register-profile unison
   * spread), producing audible beating against the other string(s) in the
   * same unison group. 0 = no extra drift (normal/pristine unison). */
  lostGripExtraCents?: number;
}

/** Hammer missing its felt pad: a pitch-INDEPENDENT timbre fault -- a bare
 * or badly worn hammer (no felt, or felt compacted/grooved hard) strikes
 * the string more like a mallet on a drumhead than a padded hammer,
 * producing a brighter/harsher spectrum and a more pronounced percussive
 * clack/thud transient at the attack (Fletcher 1999 on hammer-felt
 * compliance and contact time; see research doc section 3.4). Modeled as
 * a flag because the existing architecture already has a dedicated
 * hammer-strike noise transient (`scheduleHammerTransient()` in
 * `piano-acoustic-voice.ts`) to modify, rather than needing a new pitch
 * mechanism. */
export interface HammerFeltFault {
  /** true = felt missing/worn through: brighter transient (higher highpass
   * cutoff, more gain) plus an added low-frequency "clack/thud" wood-on-
   * string component the normal felt-covered hammer doesn't produce. */
  missingFelt: boolean;
}

// ---------------------------------------------------------------------
// 4. TuningProfile: the per-track configuration surface.
// ---------------------------------------------------------------------

/**
 * Everything the player needs to render one track's piano notes with a
 * particular tuning/maintenance state. Set per track (see
 * `SchedulePianoSongOptions.tuningProfileByTrack` /
 * `scheduleSong()`'s `tuningProfiles` option) so one track in a song can
 * be a pristine A440 grand while another track plays through a badly
 * out-of-tune saloon upright -- same `.mid` file, different player
 * configuration. Every field is optional; an empty `{}` (or `PRISTINE`
 * below) reduces to exactly today's behavior (A440, no faults), so this
 * is purely additive.
 */
export interface TuningProfile {
  /** A440 if omitted. */
  referencePitch?: ReferencePitch;
  /** Register-dependent detune curve ("uneven drift", "flat bass",
   * "sharp treble" are all just different curves -- see section 2). */
  registerDriftCurve?: RegisterDriftPoint[];
  /** Overall sharp/flat bias (+ optional creep/wobble for very loose
   * wire), on top of the register-drift curve. */
  wireTension?: LooseTightWireFault;
  /** Multiplies the existing Fletcher inharmonicity coefficient -- how far
   * octaves are stretched beyond/short of the physics-only baseline. */
  stretchMultiplier?: StretchMultiplier;
  /** Per-unison-group fault: missing string(s) and/or one string that has
   * lost grip on its tuning pin. */
  unisonFault?: UnisonStringFault;
  /** Hammer felt condition. */
  hammerFelt?: HammerFeltFault;
  /** Human-readable name, purely informational (shown in the demo UI /
   * logs); not consulted by any synthesis code. */
  label?: string;
}

/** The explicit no-op profile: A440, no faults -- identical sound to
 * calling `schedulePianoVoice()` with no tuning profile at all. Exported
 * mainly so demo/test code can name "pristine" explicitly instead of
 * passing `undefined` and relying on that meaning the same thing. */
export const PRISTINE_TUNING_PROFILE: TuningProfile = { label: 'Pristine (A440, no faults)' };

/**
 * Honky-tonk preset (GM program 3, "Honky-tonk Piano"): the real mechanism
 * documented for the honky-tonk sound is wide unison-string detuning (each
 * key's 2-3 strings deliberately spread several cents apart rather than
 * tuned close to unison), which produces a fast, bright beating/chorus
 * shimmer and a shorter, less sustained tone -- not a different oscillator
 * waveform or filter timbre (see research doc section 4: LA Wire's
 * "Honky-Tonk Piano: A History of Deliberate Imperfection", and the
 * acoustics-music-theory.com shared-bridge/unison-coupling analysis, both
 * independently describe the wide-unison-detuning mechanism and the
 * resulting reduced sustain). This preset is deliberately built ONLY from
 * the primitives above (a wider lost-grip-style unison spread, applied
 * uniformly rather than as a single rogue string) -- it is not a separate
 * timbre model.
 */
export const HONKY_TONK_TUNING_PROFILE: TuningProfile = {
  label: 'Honky-tonk (wide unison detuning)',
  unisonFault: { lostGripExtraCents: 9 },
};

/** "Badly out of tune saloon piano": a deliberately rough preset combining
 * several faults the user listed, for the A/B demo and WAV rendering --
 * loose wire with audible wobble, flat bass / sharp treble register
 * drift, a missing string in multi-string registers, and a worn/missing
 * hammer felt. */
export const BADLY_OUT_OF_TUNE_SALOON_PROFILE: TuningProfile = {
  label: 'Badly out-of-tune saloon piano',
  registerDriftCurve: UNEVEN_REGISTER_DRIFT_CURVE,
  wireTension: { biasCents: -8, wobbleDepthCents: 6, wobbleRateHz: 4.5 },
  stretchMultiplier: 1.8,
  unisonFault: { missingStringCount: 1, lostGripExtraCents: 14 },
  hammerFelt: { missingFelt: true },
};

/** "Mostly fine, with one weak string": a light, realistic preset -- a
 * single unison string that has slipped slightly, everything else
 * untouched. */
export const MOSTLY_FINE_ONE_WEAK_STRING_PROFILE: TuningProfile = {
  label: 'Mostly fine, one weak string',
  unisonFault: { lostGripExtraCents: 6 },
};

export const NAMED_TUNING_PRESETS: Record<string, TuningProfile> = {
  pristine: PRISTINE_TUNING_PROFILE,
  honkyTonk: HONKY_TONK_TUNING_PROFILE,
  badlyOutOfTuneSaloon: BADLY_OUT_OF_TUNE_SALOON_PROFILE,
  mostlyFineOneWeakString: MOSTLY_FINE_ONE_WEAK_STRING_PROFILE,
};

// ---------------------------------------------------------------------
// 5. Pure helper math shared by piano-acoustic-voice.ts.
// ---------------------------------------------------------------------

/** Converts a cents offset to a linear frequency multiplier. */
export function centsToRatio(cents: number): number {
  return Math.pow(2, cents / 1200);
}

/** The total, combined pitch bias (in cents) a `TuningProfile` applies to
 * a given note, BEFORE per-unison-string spread: register-drift curve +
 * overall wire-tension bias. Reference pitch is handled separately as a
 * frequency ratio (it's a global Hz shift, not a cents-at-a-note curve). */
export function totalBiasCentsForNote(profile: TuningProfile | undefined, note: number): number {
  if (!profile) return 0;
  const driftCents = evaluateRegisterDriftCents(profile.registerDriftCurve, note);
  const wireBias = profile.wireTension?.biasCents ?? 0;
  return driftCents + wireBias;
}

/** Whether `wireTension.wobbleDepthCents` should actually apply (only
 * meaningful for loose/flat wire -- see `LooseTightWireFault` docs). */
export function wobbleAppliesFor(fault: LooseTightWireFault | undefined): boolean {
  return !!fault && fault.biasCents < 0 && (fault.wobbleDepthCents ?? 0) > 0;
}

/**
 * Resolves, for one register profile and one `TuningProfile`, the final
 * per-unison-string plan: how many strings actually sound (pristine
 * `unisonStrings` minus any `missingStringCount`, floored at 1) and each
 * sounding string's detune-from-center in cents, folding together (a) the
 * existing register-profile unison spread (physical stringing, unchanged)
 * and (b) the `lostGripExtraCents` fault applied to exactly one of the
 * strings (the one whose own register-profile detune is already furthest
 * from 0, i.e. the "outermost" string -- an arbitrary but stable and
 * audible choice) so it beats against its siblings instead of all strings
 * moving together.
 */
export interface UnisonStringPlan {
  /** Index among the ORIGINAL (pre-fault) string count, so callers can
   * still reason about "string 0 of 3" etc. */
  originalIndex: number;
  detuneCents: number;
}

export function resolveUnisonStringPlan(
  registerProfile: PianoRegisterProfile,
  unisonCount: number,
  fault: UnisonStringFault | undefined
): UnisonStringPlan[] {
  const baseDetunes: number[] = Array.from({ length: unisonCount }, (_, string) =>
    unisonCount > 1 ? (string - (unisonCount - 1) / 2) * registerProfile.unisonDetuneCents : 0
  );

  const missing = Math.max(0, Math.min(unisonCount - 1, fault?.missingStringCount ?? 0));
  const lostGripExtraCents = fault?.lostGripExtraCents ?? 0;

  // Drop the `missing` strings furthest from center first (the outer
  // strings are the ones most plausibly "lost" -- an arbitrary but stable
  // choice; it also guarantees the fundamental/center string, which
  // carries the most energy, is never the one silently dropped).
  const order = baseDetunes
    .map((detune, originalIndex) => ({ originalIndex, detune }))
    .sort((a, b) => Math.abs(b.detune) - Math.abs(a.detune));

  const droppedIndices = new Set(order.slice(0, missing).map((entry) => entry.originalIndex));
  const remaining = order.filter((entry) => !droppedIndices.has(entry.originalIndex));

  if (lostGripExtraCents !== 0 && remaining.length > 0) {
    // Apply the lost-grip drift to whichever remaining string is furthest
    // from center (same "outermost string" rationale as above), so it
    // detunes away from its sibling(s) rather than all strings shifting
    // together (which would just be another flat/sharp bias, not a
    // beating unison).
    const target = remaining.reduce((furthest, entry) => (Math.abs(entry.detune) > Math.abs(furthest.detune) ? entry : furthest));
    // Push the chosen string FURTHER from center (increase its magnitude,
    // preserving sign) rather than naively adding the fault's cents -- a
    // plain `+=` can move a negative detune toward/through zero and
    // actually shrink the unison's spread, which is the opposite of what
    // "lost grip" should do. A string already sitting exactly at 0 (e.g.
    // the center string of an odd-count unison) has no sign to preserve,
    // so it drifts sharp by convention.
    const sign = target.detune === 0 ? 1 : Math.sign(target.detune);
    target.detune += sign * lostGripExtraCents;
  }

  return remaining
    .sort((a, b) => a.originalIndex - b.originalIndex)
    .map((entry) => ({ originalIndex: entry.originalIndex, detuneCents: entry.detune }));
}
