/**
 * 1916: The Rising — build-time face-off **attrition** flag resolver (AC1).
 *
 * The attrition ruleset changes a won face-off from "the whole losing stack
 * leaves" to "the winner absorbs the loser's strength": the winning stack is
 * damaged, weakest member first, and a member reduced to zero is removed. The
 * producer chooses whether a build plays that ruleset **at build time only**
 * (parent decision D3): there is no Settings entry, no runtime toggle and no
 * persisted preference, so two players of the same build always play the same
 * ruleset.
 *
 * ## Where the value comes from
 *
 * The value is read **once** from the Vite build configuration:
 *
 * ```bash
 * VITE_RISING_FACE_OFF_ATTRITION=true npm run build
 * ```
 *
 * It is a `VITE_`-prefixed variable (see `env.d.ts` for the type) so Vite bakes
 * it into the bundle; setting it in a `.env`/`.env.local` file or in the shell
 * before `npm run dev` / `npm run build` has the same effect. Omitting the
 * variable plays the new ruleset: the flag is **on by default**.
 *
 * The flag is deliberately **orthogonal** to
 * {@link module:TheRisingProgression | VITE_RISING_PROGRESSION_MECHANIC}: the
 * two values are resolved independently, so attrition composes with both
 * `progressiveFaceOff` and `instantFaceOff`. Only one module interprets this
 * variable — the rules, the adversary and the state read it through
 * {@link getFaceOffAttrition}.
 *
 * ## Contract
 *
 * - {@link parseFaceOffAttrition} is pure and **never throws**: `'true'` /
 *   `'false'` (trimmed, case-insensitive) are accepted, and unset, blank and
 *   unaccepted input resolve to {@link DEFAULT_FACE_OFF_ATTRITION} carrying a
 *   human-readable diagnostic instead.
 * - {@link getFaceOffAttrition} is the single read point every runtime
 *   decision uses; it reads the build config once and reports a diagnostic at
 *   most once (via `console.warn`). No other module parses the raw value.
 * - {@link setFaceOffAttritionOverride} / {@link resetFaceOffAttritionOverride}
 *   let tests and tools inject a value without touching `import.meta.env`.
 *
 * @module TheRisingAttrition
 */

import { createSeededRng } from '@core-engine/SeededRng';
import type { SlotAttrition } from './TheRisingRules';

/**
 * The Vite environment variable holding the build-time attrition flag.
 *
 * It is `VITE_`-prefixed so Vite substitutes it at build time (see
 * `env.d.ts`); a plain `RISING_*` variable would not reach the bundle.
 */
export const FACE_OFF_ATTRITION_ENV_VAR = 'VITE_RISING_FACE_OFF_ATTRITION';

/**
 * The value a build plays when the variable is unset, blank or unaccepted.
 *
 * On is the shipped default: a build that says nothing plays the attrition
 * ruleset, so a won face-off damages the winning stack unless the producer
 * explicitly opts out. Off restores the legacy aftermath, where the winning
 * stack stays at full strength (the baseline suite pins that "off" changes
 * nothing).
 */
export const DEFAULT_FACE_OFF_ATTRITION = true;

/**
 * Why a resolution settled on the value it reports.
 *
 * - `configured` — the raw value was an accepted `'true'`/`'false'`.
 * - `unset` — no value was supplied at all (the normal default path).
 * - `empty` — a value was supplied but only whitespace.
 * - `invalid` — a non-blank value was neither `'true'` nor `'false'`.
 */
export type FaceOffAttritionSource =
  | 'configured'
  | 'unset'
  | 'empty'
  | 'invalid';

/** The outcome of parsing a raw build-configuration value. */
export interface FaceOffAttritionResolution {
  /** Whether the attrition ruleset is enabled for this build. */
  readonly enabled: boolean;
  /** Why {@link enabled} was chosen. */
  readonly source: FaceOffAttritionSource;
  /** The raw input, verbatim (never normalised away). */
  readonly raw: unknown;
  /**
   * A human-readable explanation of a fallback, or `null` for an accepted
   * value.
   *
   * The message carries the offending value and nothing else sensitive, so it
   * is safe to log; it is reported at most once by
   * {@link getFaceOffAttrition}.
   */
  readonly diagnostic: string | null;
}

/**
 * Render an arbitrary raw value for a diagnostic message without throwing.
 *
 * `String(value)` can throw (e.g. an object with a hostile `toString`), and
 * `JSON.stringify` throws on circular structures and bigints, so both are
 * guarded: a diagnostic must never be the reason parsing fails.
 */
function describeRaw(raw: unknown): string {
  if (typeof raw === 'string') {
    try {
      return JSON.stringify(raw);
    } catch {
      return 'an unprintable value';
    }
  }
  try {
    return String(raw);
  } catch {
    return 'an unprintable value';
  }
}

/**
 * Parse a raw build-configuration value into the attrition flag.
 *
 * Pure and total: every input — `undefined`, blank, an unknown string, or a
 * non-string from a hand-edited config — yields a resolution. Accepted values
 * are `'true'` and `'false'` after trimming surrounding whitespace and
 * ignoring case; an accepted value is never a fallback and therefore carries
 * no diagnostic. Everything else resolves to
 * {@link DEFAULT_FACE_OFF_ATTRITION} and carries a diagnostic naming the
 * offending value.
 *
 * @param raw The raw value to parse (typically the Vite env variable).
 * @returns The resolved flag plus why it was chosen.
 */
export function parseFaceOffAttrition(
  raw: unknown,
): FaceOffAttritionResolution {
  if (raw === undefined || raw === null) {
    return {
      enabled: DEFAULT_FACE_OFF_ATTRITION,
      source: 'unset',
      raw,
      diagnostic:
        `${FACE_OFF_ATTRITION_ENV_VAR} is not set; ` +
        `defaulting to on (attrition enabled).`,
    };
  }

  if (typeof raw !== 'string') {
    return {
      enabled: DEFAULT_FACE_OFF_ATTRITION,
      source: 'invalid',
      raw,
      diagnostic:
        `${FACE_OFF_ATTRITION_ENV_VAR} must be "true" or "false" but was ` +
        `${describeRaw(raw)}; defaulting to on (attrition enabled).`,
    };
  }

  const value = raw.trim().toLowerCase();

  if (value === '') {
    return {
      enabled: DEFAULT_FACE_OFF_ATTRITION,
      source: 'empty',
      raw,
      diagnostic:
        `${FACE_OFF_ATTRITION_ENV_VAR} is blank; ` +
        `defaulting to on (attrition enabled).`,
    };
  }

  if (value === 'true') {
    return { enabled: true, source: 'configured', raw, diagnostic: null };
  }

  if (value === 'false') {
    return { enabled: false, source: 'configured', raw, diagnostic: null };
  }

  return {
    enabled: DEFAULT_FACE_OFF_ATTRITION,
    source: 'invalid',
    raw,
    diagnostic:
      `${FACE_OFF_ATTRITION_ENV_VAR} has an unaccepted flag value ` +
      `${describeRaw(value)}; defaulting to on (attrition enabled). ` +
      `Expected "true" or "false".`,
  };
}

/**
 * Read the raw value out of the Vite build configuration.
 *
 * Vite replaces `import.meta.env` with the baked environment object, so the
 * value is a build-time constant. Outside a Vite build (plain Node, `tsx`
 * scripts) `import.meta.env` may be absent — that is an unset value, not an
 * error.
 */
function readConfiguredValue(): string | undefined {
  try {
    return import.meta.env.VITE_RISING_FACE_OFF_ATTRITION;
  } catch {
    return undefined;
  }
}

/** The memoised build-config resolution (`null` until first read). */
let cachedResolution: FaceOffAttritionResolution | null = null;

/** Injected test/tool override; `null` means "use the build configuration". */
let override: boolean | null = null;

/**
 * The build-configuration resolution, read once per module instance.
 *
 * The build value cannot change while the bundle runs, so the read is
 * memoised: the env var is consulted exactly once and any fallback diagnostic
 * is reported exactly once, however many callers ask.
 */
export function getFaceOffAttritionResolution(): FaceOffAttritionResolution {
  if (cachedResolution === null) {
    const resolution = parseFaceOffAttrition(readConfiguredValue());
    if (resolution.diagnostic !== null) {
      console.warn(`[TheRisingAttrition] ${resolution.diagnostic}`);
    }
    cachedResolution = resolution;
  }
  return cachedResolution;
}

/**
 * Whether this build plays the attrition face-off ruleset.
 *
 * This is the **only** place the raw build value is interpreted: every runtime
 * decision (rules, adversary, state) reads the flag from here, so the
 * build-time switch has a single source of truth. It is independent of the
 * progression mechanic, so it composes with both shipped mechanics.
 *
 * @returns The injected override when set, otherwise the build-configured
 *   flag (defaulting to {@link DEFAULT_FACE_OFF_ATTRITION}).
 */
export function getFaceOffAttrition(): boolean {
  return override ?? getFaceOffAttritionResolution().enabled;
}

/**
 * Inject a flag value for tests and tools, without touching `import.meta.env`.
 *
 * Passing `null` (or a non-boolean value from an untyped caller) clears the
 * override rather than corrupting the resolver.
 */
export function setFaceOffAttritionOverride(value: boolean | null): void {
  override = value === true || value === false ? value : null;
}

/** Drop any injected override and return to the build-configured flag. */
export function resetFaceOffAttritionOverride(): void {
  override = null;
}

// ── Seeded tie-break RNG (parent A4, planning decision D-P2) ────
//
// Attrition's equal-strength tie-break is the only **random** decision in the
// face-off rules, and the codebase cannot afford real randomness: the
// transcript, the checkpoint replay and the browser specs all assume the same
// seed reproduces the same match (constraint: "randomness arrives as an
// injected seeded RNG, never `Math.random()`"). A caller therefore derives a
// reproducible RNG from the three things that identify a single resolution —
// the session seed, the board slot and the resolution step (the cascade index
// or turn count) — and injects it as `options.rng`.

/** Coerce an arbitrary number to a 32-bit safe integer without throwing. */
function toSeedInteger(value: number): number {
  return Number.isFinite(value) ? Math.trunc(value) : 0;
}

/**
 * One 32-bit avalanche mix (the `lowbias32` finaliser).
 *
 * Sequential inputs (seed 1, slot 0; seed 1, slot 1; …) are spread across the
 * whole 32-bit space, so neighbouring contexts do not produce correlated first
 * draws — the reason a plain `seed + slot` is not used.
 */
function mix32(value: number): number {
  let hash = value | 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  hash ^= hash >>> 16;
  return hash | 0;
}

/**
 * Derive the deterministic seed for one resolution's equal-strength tie-break.
 *
 * The mix takes the session seed and folds in the slot and the step, so
 * different contests do not share a draw sequence while any **one** contest
 * stays reproducible: the same `(seed, slotIndex, step)` always yields the same
 * number. Pure, total and free of `Math.random()`: non-finite inputs are
 * treated as `0` rather than throwing, so a hand-built caller can never crash a
 * resolution by passing an odd seed.
 *
 * @param seed      The session seed (or any caller-chosen base seed).
 * @param slotIndex The board slot being resolved.
 * @param step      The resolution step within the session — the cascade index
 *   for an immediate resolution, or a turn counter for a replay.
 * @returns A 32-bit integer seed for {@link createAttritionRng}.
 */
export function deriveAttritionSeed(
  seed: number,
  slotIndex: number,
  step: number,
): number {
  const base = mix32(toSeedInteger(seed));
  const slot = mix32(toSeedInteger(slotIndex) + 0x9e3779b9);
  const stride = mix32(toSeedInteger(step) + 0x85ebca6b);
  return mix32(mix32(base ^ slot) ^ stride);
}

/**
 * The damage a won face-off's panel states for its victor, or `''` when the
 * contest cost the winner nothing.
 *
 * The face-off panel is the **only** surface that can report attrition damage
 * at the moment it happens under both progression mechanics: under
 * `progressiveFaceOff` a surviving victor stays on the board and shows its
 * reduced strength badge, but under `instantFaceOff` every resolved card
 * leaves the board (the victor to the bottom of its deck) before the player can
 * read a badge, so without this read-out the ruleset would silently change the
 * score with nothing on screen to explain it (RISE-0MVWWBT8Y009FMZ6).
 *
 * The value is the record's own `damage` — the losing stack's summed base
 * strength — so the panel re-derives nothing. An absent aftermath, or one that
 * took no points, yields the empty string so a flag-off (or damage-free)
 * panel paints no extra object and stays byte-identical to the shipped one.
 *
 * @param attrition The won contest's attrition aftermath, if it had one.
 * @returns `-N STR` for a damage-taking victor, otherwise `''`.
 */
export function formatAttritionReadout(attrition: SlotAttrition | undefined): string {
  if (!attrition || !Number.isFinite(attrition.damage) || attrition.damage <= 0) {
    return '';
  }
  return `-${Math.trunc(attrition.damage)} STR`;
}

/**
 * The victor's strength on the face-off panel: its **contest total** before the
 * damage, or `"<before> → <after>"` when attrition made it pay.
 *
 * The panel's strength rows are the numbers a player reads at the moment the
 * contest resolves, and they are the **pre-damage** totals that decided it. A
 * survivor that paid damage therefore states both values — `3 → 1` — so the
 * panel can never read as "the victor kept its full strength", which is how a
 * reviewer read the bare `3` and rejected the ruleset as not applied
 * (RISE-0MVWWBT8Y009FMZ6). A surviving victor's `after` is `before − damage`
 * (the damage is the losing stack's base strength, so the support bonus it
 * keeps is already inside `before`); a **wiped** victor is gone, so its row
 * reads `→ 0`.
 *
 * Purely presentational and total: an absent or zero-damage aftermath returns
 * the bare `before` string, so a flag-off (or damage-free) panel is unchanged.
 * Non-finite inputs degrade to `0` rather than printing `NaN`/`Infinity`.
 *
 * @param totalBefore The side's contest total (summed base strength + support).
 * @param attrition   The won contest's attrition aftermath, if it had one.
 * @returns `"N"` when nothing was paid, otherwise `"N → M"`.
 */
export function formatAttritionVictoryStrength(
  totalBefore: number,
  attrition: SlotAttrition | undefined,
): string {
  const before = Number.isFinite(totalBefore) ? Math.trunc(totalBefore) : 0;
  const paid =
    attrition !== undefined
    && Number.isFinite(attrition.damage)
    && attrition.damage > 0;
  if (!paid) {
    return `${before}`;
  }
  const damage = Math.trunc(attrition.damage);
  const after = attrition.wiped ? 0 : Math.max(0, before - damage);
  return `${before} → ${after}`;
}

/**
 * Create the seeded RNG an attrition tie-break draws from.
 *
 * The returned `() => number` is the `options.rng` contract: values in
 * `[0, 1)`, deterministic from `(seed, slotIndex, step)` and reused by the rules
 * layer for every equal-strength choice in that resolution. Passing the same
 * three values twice replays the same tie-break; changing the seed changes it
 * (deterministically) without introducing `Math.random()`.
 *
 * @param seed      The session seed (or any caller-chosen base seed).
 * @param slotIndex The board slot being resolved.
 * @param step      The resolution step within the session (defaults to `0`).
 * @returns A seeded RNG producing values in `[0, 1)`.
 */
export function createAttritionRng(
  seed: number,
  slotIndex: number,
  step = 0,
): () => number {
  return createSeededRng(deriveAttritionSeed(seed, slotIndex, step));
}
