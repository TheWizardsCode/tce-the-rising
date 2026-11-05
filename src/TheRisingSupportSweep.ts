/**
 * 1916: The Rising — build-time **support-sweep** flag resolver (AC1).
 *
 * The support-sweep ruleset widens a face-off defeat from "only the contested
 * slot leaves" to "every card of the losing (or tieing) side that took part
 * leaves": the champions in the contested slot **and** the adjacent-slot
 * supporting characters that contributed the support bonus. The producer
 * chooses whether a build plays that ruleset **at build time only**: there is
 * no Settings entry, no runtime toggle and no persisted preference, so two
 * players of the same build always play the same ruleset.
 *
 * ## Where the value comes from
 *
 * The value is read **once** from the Vite build configuration:
 *
 * ```bash
 * VITE_RISING_FACE_OFF_SUPPORT_SWEEP=false npm run build
 * ```
 *
 * It is a `VITE_`-prefixed variable (see `env.d.ts` for the type) so Vite bakes
 * it into the bundle; setting it in a `.env`/`.env.local` file or in the shell
 * before `npm run dev` / `npm run build` has the same effect. Omitting the
 * variable plays the new ruleset: the flag is **on by default**.
 *
 * The flag is deliberately **orthogonal** to
 * {@link module:TheRisingProgression | VITE_RISING_PROGRESSION_MECHANIC},
 * {@link module:TheRisingAttrition | VITE_RISING_FACE_OFF_ATTRITION} and
 * {@link module:TheRisingTimelineVictory | VITE_RISING_TIMELINE_VICTORY}: the
 * values are resolved independently, so the sweep composes with both shipped
 * mechanics and with both other rulesets. Only one module interprets this
 * variable — every runtime decision reads it through
 * {@link getFaceOffSupportSweep}.
 *
 * ## Contract
 *
 * - {@link parseFaceOffSupportSweep} is pure and **never throws**: `'true'` /
 *   `'false'` (trimmed, case-insensitive) are accepted, and unset, blank and
 *   unaccepted input resolve to {@link DEFAULT_FACE_OFF_SUPPORT_SWEEP}
 *   carrying a human-readable diagnostic instead.
 * - {@link getFaceOffSupportSweep} is the single read point every runtime
 *   decision uses; it reads the build config once and reports a diagnostic at
 *   most once (via `console.warn`). No other module parses the raw value.
 * - {@link setFaceOffSupportSweepOverride} /
 *   {@link resetFaceOffSupportSweepOverride} let tests and tools inject a value
 *   without touching `import.meta.env`.
 *
 * @module TheRisingSupportSweep
 */

/**
 * The Vite environment variable holding the build-time support-sweep flag.
 *
 * It is `VITE_`-prefixed so Vite substitutes it at build time (see
 * `env.d.ts`); a plain `RISING_*` variable would not reach the bundle.
 */
export const FACE_OFF_SUPPORT_SWEEP_ENV_VAR =
  'VITE_RISING_FACE_OFF_SUPPORT_SWEEP';

/**
 * The value a build plays when the variable is unset, blank or unaccepted.
 *
 * On is the shipped default: sweeping a defeated side's supporters is part of
 * the ruleset a build plays unless the producer explicitly opts out, so a build
 * that says nothing removes the whole losing involvement. Off restores the
 * legacy behaviour, where helper cards are never removed.
 */
export const DEFAULT_FACE_OFF_SUPPORT_SWEEP = true;

/**
 * Why a resolution settled on the value it reports.
 *
 * - `configured` — the raw value was an accepted `'true'`/`'false'`.
 * - `unset` — no value was supplied at all (the normal default path).
 * - `empty` — a value was supplied but only whitespace.
 * - `invalid` — a non-blank value was neither `'true'` nor `'false'`.
 */
export type FaceOffSupportSweepSource =
  | 'configured'
  | 'unset'
  | 'empty'
  | 'invalid';

/** The outcome of parsing a raw build-configuration value. */
export interface FaceOffSupportSweepResolution {
  /** Whether the support-sweep ruleset is enabled for this build. */
  readonly enabled: boolean;
  /** Why {@link enabled} was chosen. */
  readonly source: FaceOffSupportSweepSource;
  /** The raw input, verbatim (never normalised away). */
  readonly raw: unknown;
  /**
   * A human-readable explanation of a fallback, or `null` for an accepted
   * value.
   *
   * The message carries the offending value and nothing else sensitive, so it
   * is safe to log; it is reported at most once by
   * {@link getFaceOffSupportSweep}.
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
 * Parse a raw build-configuration value into the support-sweep flag.
 *
 * Pure and total: every input — `undefined`, blank, an unknown string, or a
 * non-string from a hand-edited config — yields a resolution. Accepted values
 * are `'true'` and `'false'` after trimming surrounding whitespace and ignoring
 * case; an accepted value is never a fallback and therefore carries no
 * diagnostic. Everything else resolves to
 * {@link DEFAULT_FACE_OFF_SUPPORT_SWEEP} and carries a diagnostic naming the
 * offending value.
 *
 * @param raw The raw value to parse (typically the Vite env variable).
 * @returns The resolved flag plus why it was chosen.
 */
export function parseFaceOffSupportSweep(
  raw: unknown,
): FaceOffSupportSweepResolution {
  if (raw === undefined || raw === null) {
    return {
      enabled: DEFAULT_FACE_OFF_SUPPORT_SWEEP,
      source: 'unset',
      raw,
      diagnostic:
        `${FACE_OFF_SUPPORT_SWEEP_ENV_VAR} is not set; ` +
        `defaulting to on (supporters are swept).`,
    };
  }

  if (typeof raw !== 'string') {
    return {
      enabled: DEFAULT_FACE_OFF_SUPPORT_SWEEP,
      source: 'invalid',
      raw,
      diagnostic:
        `${FACE_OFF_SUPPORT_SWEEP_ENV_VAR} must be "true" or "false" but was ` +
        `${describeRaw(raw)}; defaulting to on (supporters are swept).`,
    };
  }

  const value = raw.trim().toLowerCase();

  if (value === '') {
    return {
      enabled: DEFAULT_FACE_OFF_SUPPORT_SWEEP,
      source: 'empty',
      raw,
      diagnostic:
        `${FACE_OFF_SUPPORT_SWEEP_ENV_VAR} is blank; ` +
        `defaulting to on (supporters are swept).`,
    };
  }

  if (value === 'true') {
    return { enabled: true, source: 'configured', raw, diagnostic: null };
  }

  if (value === 'false') {
    return { enabled: false, source: 'configured', raw, diagnostic: null };
  }

  return {
    enabled: DEFAULT_FACE_OFF_SUPPORT_SWEEP,
    source: 'invalid',
    raw,
    diagnostic:
      `${FACE_OFF_SUPPORT_SWEEP_ENV_VAR} has an unaccepted flag value ` +
      `${describeRaw(value)}; defaulting to on (supporters are swept). ` +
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
    return import.meta.env.VITE_RISING_FACE_OFF_SUPPORT_SWEEP;
  } catch {
    return undefined;
  }
}

/** The memoised build-config resolution (`null` until first read). */
let cachedResolution: FaceOffSupportSweepResolution | null = null;

/** Injected test/tool override; `null` means "use the build configuration". */
let override: boolean | null = null;

/**
 * The build-configuration resolution, read once per module instance.
 *
 * The build value cannot change while the bundle runs, so the read is
 * memoised: the env var is consulted exactly once and any fallback diagnostic
 * is reported exactly once, however many callers ask.
 */
export function getFaceOffSupportSweepResolution(): FaceOffSupportSweepResolution {
  if (cachedResolution === null) {
    const resolution = parseFaceOffSupportSweep(readConfiguredValue());
    if (resolution.diagnostic !== null) {
      console.warn(`[TheRisingSupportSweep] ${resolution.diagnostic}`);
    }
    cachedResolution = resolution;
  }
  return cachedResolution;
}

/**
 * Whether this build sweeps a defeated side's supporting characters.
 *
 * This is the **only** place the raw build value is interpreted: every runtime
 * decision (both face-off resolution paths) reads the flag from here, so the
 * build-time switch has a single source of truth. With it off the legacy
 * ruleset applies and helper cards are never removed by a face-off.
 *
 * @returns The injected override when set, otherwise the build-configured
 *   flag (defaulting to {@link DEFAULT_FACE_OFF_SUPPORT_SWEEP}).
 */
export function getFaceOffSupportSweep(): boolean {
  return override ?? getFaceOffSupportSweepResolution().enabled;
}

/**
 * Inject a flag value for tests and tools, without touching `import.meta.env`.
 *
 * Passing `null` (or a non-boolean value from an untyped caller) clears the
 * override rather than corrupting the resolver.
 */
export function setFaceOffSupportSweepOverride(value: boolean | null): void {
  override = value === true || value === false ? value : null;
}

/** Drop any injected override and return to the build-configured flag. */
export function resetFaceOffSupportSweepOverride(): void {
  override = null;
}
