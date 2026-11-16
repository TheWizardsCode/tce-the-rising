/**
 * 1916: The Rising — build-time slot-0 **shift** flag resolver (AC1).
 *
 * The slot-0 "shift left" mechanic moves the whole timeline left when slot 0
 * resolves, and the producer chooses whether a build plays it **at build time
 * only**: there is no Settings entry, no runtime toggle and no persisted
 * preference, so two players of the same build always play the same mechanic.
 * The default is **off** — a build that says nothing plays slot 0 as an
 * ordinary slot — and `true` restores the established shift.
 *
 * ## Where the value comes from
 *
 * The value is read **once** from the Vite build configuration:
 *
 * ```bash
 * VITE_RISING_SLOT0_SHIFT=true npm run build
 * ```
 *
 * It is a `VITE_`-prefixed variable (see `env.d.ts` for the type) so Vite bakes
 * it into the bundle; setting it in a `.env`/`.env.local` file or in the shell
 * before `npm run dev` / `npm run build` has the same effect. Omitting the
 * variable disables the shift: the flag is **off by default**, so the shipped
 * build plays slot 0 as an ordinary slot with no extra configuration.
 *
 * The flag is deliberately **orthogonal** to every existing `VITE_RISING_*`
 * variable (`VITE_RISING_PROGRESSION_MECHANIC`,
 * `VITE_RISING_FACE_OFF_ATTRITION`, `VITE_RISING_TIMELINE_VICTORY`,
 * `VITE_RISING_FACE_OFF_SUPPORT_SWEEP` and
 * `VITE_RISING_FACE_OFF_LOSER_ATTENUATION`): each value is resolved
 * independently, so the shift composes with both progression mechanics and
 * every other ruleset. Only one module interprets this variable — the rules,
 * the adversary and the state read it through {@link getSlot0Shift}.
 *
 * ## Contract
 *
 * - {@link parseSlot0Shift} is pure and **never throws**: `'true'` /
 *   `'false'` (trimmed, case-insensitive) are accepted, and unset, blank and
 *   unaccepted input resolve to {@link DEFAULT_SLOT0_SHIFT} carrying a
 *   human-readable diagnostic instead.
 * - {@link getSlot0Shift} is the single read point every runtime decision
 *   uses; it reads the build config once and reports a diagnostic at most
 *   once (via `console.warn`). No other module parses the raw value.
 * - {@link setSlot0ShiftOverride} / {@link resetSlot0ShiftOverride} let tests
 *   and tools inject a value without touching `import.meta.env`.
 *
 * @module TheRisingSlot0Shift
 */

/**
 * The Vite environment variable holding the build-time slot-0 shift flag.
 *
 * It is `VITE_`-prefixed so Vite substitutes it at build time (see
 * `env.d.ts`); a plain `RISING_*` variable would not reach the bundle.
 */
export const SLOT0_SHIFT_ENV_VAR = 'VITE_RISING_SLOT0_SHIFT';

/**
 * The value a build plays when the variable is unset, blank or unaccepted.
 *
 * Off is the shipped default: a build that says nothing plays slot 0 as an
 * ordinary slot with no extra configuration, so the "shift left" mechanic is
 * disabled unless the producer explicitly opts in with `true`. On restores
 * the established mechanic, where a resolved slot 0 shifts the timeline left.
 */
export const DEFAULT_SLOT0_SHIFT = false;

/**
 * Why a resolution settled on the value it reports.
 *
 * - `configured` — the raw value was an accepted `'true'`/`'false'`.
 * - `unset` — no value was supplied at all (the normal default path).
 * - `empty` — a value was supplied but only whitespace.
 * - `invalid` — a non-blank value was neither `'true'` nor `'false'`.
 */
export type Slot0ShiftSource = 'configured' | 'unset' | 'empty' | 'invalid';

/** The outcome of parsing a raw build-configuration value. */
export interface Slot0ShiftResolution {
  /** Whether the slot-0 shift-left mechanic is enabled for this build. */
  readonly enabled: boolean;
  /** Why {@link enabled} was chosen. */
  readonly source: Slot0ShiftSource;
  /** The raw input, verbatim (never normalised away). */
  readonly raw: unknown;
  /**
   * A human-readable explanation of a fallback, or `null` for an accepted
   * value.
   *
   * The message carries the offending value and nothing else sensitive, so it
   * is safe to log; it is reported at most once by {@link getSlot0Shift}.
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
 * Parse a raw build-configuration value into the slot-0 shift flag.
 *
 * Pure and total: every input — `undefined`, blank, an unknown string, or a
 * non-string from a hand-edited config — yields a resolution. Accepted values
 * are `'true'` and `'false'` after trimming surrounding whitespace and
 * ignoring case; an accepted value is never a fallback and therefore carries
 * no diagnostic. Everything else resolves to
 * {@link DEFAULT_SLOT0_SHIFT} and carries a diagnostic naming the offending
 * value.
 *
 * @param raw The raw value to parse (typically the Vite env variable).
 * @returns The resolved flag plus why it was chosen.
 */
export function parseSlot0Shift(raw: unknown): Slot0ShiftResolution {
  if (raw === undefined || raw === null) {
    return {
      enabled: DEFAULT_SLOT0_SHIFT,
      source: 'unset',
      raw,
      diagnostic:
        `${SLOT0_SHIFT_ENV_VAR} is not set; ` +
        `defaulting to off (the slot-0 shift-left mechanic is disabled).`,
    };
  }

  if (typeof raw !== 'string') {
    return {
      enabled: DEFAULT_SLOT0_SHIFT,
      source: 'invalid',
      raw,
      diagnostic:
        `${SLOT0_SHIFT_ENV_VAR} must be "true" or "false" but was ` +
        `${describeRaw(raw)}; defaulting to off (the slot-0 shift-left mechanic is disabled).`,
    };
  }

  const value = raw.trim().toLowerCase();

  if (value === '') {
    return {
      enabled: DEFAULT_SLOT0_SHIFT,
      source: 'empty',
      raw,
      diagnostic:
        `${SLOT0_SHIFT_ENV_VAR} is blank; ` +
        `defaulting to off (the slot-0 shift-left mechanic is disabled).`,
    };
  }

  if (value === 'true') {
    return { enabled: true, source: 'configured', raw, diagnostic: null };
  }

  if (value === 'false') {
    return { enabled: false, source: 'configured', raw, diagnostic: null };
  }

  return {
    enabled: DEFAULT_SLOT0_SHIFT,
    source: 'invalid',
    raw,
    diagnostic:
      `${SLOT0_SHIFT_ENV_VAR} has an unaccepted flag value ` +
      `${describeRaw(value)}; defaulting to off (the slot-0 shift-left mechanic is disabled). ` +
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
    return import.meta.env.VITE_RISING_SLOT0_SHIFT;
  } catch {
    return undefined;
  }
}

/** The memoised build-config resolution (`null` until first read). */
let cachedResolution: Slot0ShiftResolution | null = null;

/** Injected test/tool override; `null` means "use the build configuration". */
let override: boolean | null = null;

/**
 * The build-configuration resolution, read once per module instance.
 *
 * The build value cannot change while the bundle runs, so the read is
 * memoised: the env var is consulted exactly once and any fallback diagnostic
 * is reported exactly once, however many callers ask.
 */
export function getSlot0ShiftResolution(): Slot0ShiftResolution {
  if (cachedResolution === null) {
    const resolution = parseSlot0Shift(readConfiguredValue());
    if (resolution.diagnostic !== null) {
      console.warn(`[TheRisingSlot0Shift] ${resolution.diagnostic}`);
    }
    cachedResolution = resolution;
  }
  return cachedResolution;
}

/**
 * Whether this build plays the slot-0 shift-left mechanic.
 *
 * This is the **only** place the raw build value is interpreted: every runtime
 * decision (rules, adversary, state) reads the flag from here, so the
 * build-time switch has a single source of truth. It is independent of every
 * other `VITE_RISING_*` flag, so it composes with all shipped mechanics and
 * rulesets.
 *
 * @returns The injected override when set, otherwise the build-configured
 *   flag (defaulting to {@link DEFAULT_SLOT0_SHIFT}).
 */
export function getSlot0Shift(): boolean {
  return override ?? getSlot0ShiftResolution().enabled;
}

/**
 * Inject a flag value for tests and tools, without touching `import.meta.env`.
 *
 * Passing `null` (or a non-boolean value from an untyped caller) clears the
 * override rather than corrupting the resolver.
 */
export function setSlot0ShiftOverride(value: boolean | null): void {
  override = value === true || value === false ? value : null;
}

/** Drop any injected override and return to the build-configured flag. */
export function resetSlot0ShiftOverride(): void {
  override = null;
}
