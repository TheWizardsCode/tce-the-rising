/**
 * 1916: The Rising — build-time **loser-attenuation** flag resolver (AC1).
 *
 * The loser-attenuation ruleset changes a face-off defeat from "the whole losing
 * stack and its supporting characters leave" to "the losing side absorbs a
 * strength reduction equal to the winning side's summed base strength, applied
 * to the contested-slot stack first (weakest-first) and then to contributing
 * supporters in seeded-random order, with only cards reduced to zero leaving
 * play". The producer chooses whether a build plays that ruleset **at build time
 * only** (parent decision): there is no Settings entry, no runtime toggle and no
 * persisted preference, so two players of the same build always play the same
 * ruleset.
 *
 * ## Where the value comes from
 *
 * The value is read **once** from the Vite build configuration:
 *
 * ```bash
 * VITE_RISING_FACE_OFF_LOSER_ATTENUATION=true npm run build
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
 * {@link module:TheRisingSupportSweep | VITE_RISING_FACE_OFF_SUPPORT_SWEEP}:
 * the values are resolved independently, so the attenuation composes with both
 * shipped mechanics and with both other rulesets. Only one module interprets
 * this variable — every runtime decision reads it through
 * {@link getFaceOffLoserAttenuation}.
 *
 * ## Contract
 *
 * - {@link parseFaceOffLoserAttenuation} is pure and **never throws**: `'true'` /
 *   `'false'` (trimmed, case-insensitive) are accepted, and unset, blank and
 *   unaccepted input resolve to {@link DEFAULT_FACE_OFF_LOSER_ATTENUATION}
 *   carrying a human-readable diagnostic instead.
 * - {@link getFaceOffLoserAttenuation} is the single read point every runtime
 *   decision uses; it reads the build config once and reports a diagnostic at
 *   most once (via `console.warn`). No other module parses the raw value.
 * - {@link setFaceOffLoserAttenuationOverride} /
 *   {@link resetFaceOffLoserAttenuationOverride} let tests and tools inject a
 *   value without touching `import.meta.env`.
 *
 * @module TheRisingLoserAttenuation
 */

/**
 * The Vite environment variable holding the build-time loser-attenuation flag.
 *
 * It is `VITE_`-prefixed so Vite substitutes it at build time (see
 * `env.d.ts`); a plain `RISING_*` variable would not reach the bundle.
 */
export const FACE_OFF_LOSER_ATTENUATION_ENV_VAR =
  'VITE_RISING_FACE_OFF_LOSER_ATTENUATION';

/**
 * The value a build plays when the variable is unset, blank or unaccepted.
 *
 * On is the shipped default: attenuating a defeated side's participating cards
 * (reducing their strength instead of removing them) is part of the ruleset a
 * build plays unless the producer explicitly opts out, so a build that says
 * nothing replaces the support-sweep removal with a graduated aftermath. Off
 * restores the legacy behaviour, where the losing champion stack and its
 * contributing supporters are swept from the board.
 */
export const DEFAULT_FACE_OFF_LOSER_ATTENUATION = true;

/**
 * Why a resolution settled on the value it reports.
 *
 * - `configured` — the raw value was an accepted `'true'`/`'false'`.
 * - `unset` — no value was supplied at all (the normal default path).
 * - `empty` — a value was supplied but only whitespace.
 * - `invalid` — a non-blank value was neither `'true'` nor `'false'`.
 */
export type FaceOffLoserAttenuationSource =
  | 'configured'
  | 'unset'
  | 'empty'
  | 'invalid';

/** The outcome of parsing a raw build-configuration value. */
export interface FaceOffLoserAttenuationResolution {
  /** Whether the loser-attenuation ruleset is enabled for this build. */
  readonly enabled: boolean;
  /** Why {@link enabled} was chosen. */
  readonly source: FaceOffLoserAttenuationSource;
  /** The raw input, verbatim (never normalised away). */
  readonly raw: unknown;
  /**
   * A human-readable explanation of a fallback, or `null` for an accepted
   * value.
   *
   * The message carries the offending value and nothing else sensitive, so it
   * is safe to log; it is reported at most once by
   * {@link getFaceOffLoserAttenuation}.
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
 * Parse a raw build-configuration value into the loser-attenuation flag.
 *
 * Pure and total: every input — `undefined`, blank, an unknown string, or a
 * non-string from a hand-edited config — yields a resolution. Accepted values
 * are `'true'` and `'false'` after trimming surrounding whitespace and ignoring
 * case; an accepted value is never a fallback and therefore carries no
 * diagnostic. Everything else resolves to
 * {@link DEFAULT_FACE_OFF_LOSER_ATTENUATION} and carries a diagnostic naming the
 * offending value.
 *
 * @param raw The raw value to parse (typically the Vite env variable).
 * @returns The resolved flag plus why it was chosen.
 */
export function parseFaceOffLoserAttenuation(
  raw: unknown,
): FaceOffLoserAttenuationResolution {
  if (raw === undefined || raw === null) {
    return {
      enabled: DEFAULT_FACE_OFF_LOSER_ATTENUATION,
      source: 'unset',
      raw,
      diagnostic:
        `${FACE_OFF_LOSER_ATTENUATION_ENV_VAR} is not set; ` +
        `defaulting to on (losing cards are attenuated).`,
    };
  }

  if (typeof raw !== 'string') {
    return {
      enabled: DEFAULT_FACE_OFF_LOSER_ATTENUATION,
      source: 'invalid',
      raw,
      diagnostic:
        `${FACE_OFF_LOSER_ATTENUATION_ENV_VAR} must be "true" or "false" but was ` +
        `${describeRaw(raw)}; defaulting to on (losing cards are attenuated).`,
    };
  }

  const value = raw.trim().toLowerCase();

  if (value === '') {
    return {
      enabled: DEFAULT_FACE_OFF_LOSER_ATTENUATION,
      source: 'empty',
      raw,
      diagnostic:
        `${FACE_OFF_LOSER_ATTENUATION_ENV_VAR} is blank; ` +
        `defaulting to on (losing cards are attenuated).`,
    };
  }

  if (value === 'true') {
    return { enabled: true, source: 'configured', raw, diagnostic: null };
  }

  if (value === 'false') {
    return { enabled: false, source: 'configured', raw, diagnostic: null };
  }

  return {
    enabled: DEFAULT_FACE_OFF_LOSER_ATTENUATION,
    source: 'invalid',
    raw,
    diagnostic:
      `${FACE_OFF_LOSER_ATTENUATION_ENV_VAR} has an unaccepted flag value ` +
      `${describeRaw(value)}; defaulting to on (losing cards are attenuated). ` +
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
    return import.meta.env.VITE_RISING_FACE_OFF_LOSER_ATTENUATION;
  } catch {
    return undefined;
  }
}

/** The memoised build-config resolution (`null` until first read). */
let cachedResolution: FaceOffLoserAttenuationResolution | null = null;

/** Injected test/tool override; `null` means "use the build configuration". */
let override: boolean | null = null;

/**
 * The build-configuration resolution, read once per module instance.
 *
 * The build value cannot change while the bundle runs, so the read is
 * memoised: the env var is consulted exactly once and any fallback diagnostic
 * is reported exactly once, however many callers ask.
 */
export function getFaceOffLoserAttenuationResolution(): FaceOffLoserAttenuationResolution {
  if (cachedResolution === null) {
    const resolution = parseFaceOffLoserAttenuation(readConfiguredValue());
    if (resolution.diagnostic !== null) {
      console.warn(`[TheRisingLoserAttenuation] ${resolution.diagnostic}`);
    }
    cachedResolution = resolution;
  }
  return cachedResolution;
}

/**
 * Whether this build attenuates a defeated side's participating cards.
 *
 * This is the **only** place the raw build value is interpreted: every runtime
 * decision (both face-off resolution paths) reads the flag from here, so the
 * build-time switch has a single source of truth. With it off the legacy
 * ruleset applies and the losing champion stack and its contributing supporters
 * are swept from the board.
 *
 * @returns The injected override when set, otherwise the build-configured
 *   flag (defaulting to {@link DEFAULT_FACE_OFF_LOSER_ATTENUATION}).
 */
export function getFaceOffLoserAttenuation(): boolean {
  return override ?? getFaceOffLoserAttenuationResolution().enabled;
}

/**
 * Inject a flag value for tests and tools, without touching `import.meta.env`.
 *
 * Passing `null` (or a non-boolean value from an untyped caller) clears the
 * override rather than corrupting the resolver.
 */
export function setFaceOffLoserAttenuationOverride(value: boolean | null): void {
  override = value === true || value === false ? value : null;
}

/** Drop any injected override and return to the build-configured flag. */
export function resetFaceOffLoserAttenuationOverride(): void {
  override = null;
}
