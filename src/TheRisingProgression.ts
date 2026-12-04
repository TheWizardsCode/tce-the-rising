/**
 * 1916: The Rising — build-time progression-mechanic resolver (AC1).
 *
 * The game supports a single shipped progression mechanic. The producer chooses
 * it **at build time only** (intake Q3/Q4): there is no Settings entry, no
 * runtime toggle and no persisted user preference, so two players of the same
 * build always play the same mechanic.
 *
 * | Mechanic             | Summary                                                     |
 * | -------------------- | ----------------------------------------------------------- |
 * | `progressiveFaceOff` | The default: contested slots resolve immediately. Slot 0 plays as an ordinary slot unless the build-time slot-0 shift flag (`src/TheRisingSlot0Shift.ts`, off by default) is on, in which case it scores both cards and shifts the timeline left. |
 *
 * ## Retired mechanics
 *
 * `instantFaceOff` was retired (RISE-0MWZC2BGA003NWKR). A build that sets
 * `VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff` resolves to
 * `progressiveFaceOff` with a diagnostic naming the retirement.
 *
 * ## Where the value comes from
 *
 * The value is read **once** from the Vite build configuration:
 *
 * ```bash
 * VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff npm run build
 * ```
 *
 * It is a `VITE_`-prefixed variable (see `env.d.ts` for the type) so Vite bakes
 * it into the bundle; setting it in a `.env`/`.env.local` file or in the shell
 * before `npm run dev` / `npm run build` has the same effect. The variable is
 * documented alongside the `configs/game.json` preset in the README
 * ("Build-time gameplay configuration"), because the preset selects *which*
 * games a build composes while this variable selects *how* the Rising plays.
 *
 * ## Contract
 *
 * - {@link parseProgressionMechanic} is pure and **never throws**: unset, blank,
 *   retired or unparseable input resolves to {@link DEFAULT_PROGRESSION_MECHANIC}
 *   and carries a human-readable diagnostic instead.
 * - {@link getProgressionMechanic} is the single read point every runtime
 *   decision uses; it reads the build config once and reports a diagnostic at
 *   most once (via `console.warn`). No other module parses the raw value.
 * - {@link setProgressionMechanicOverride} / {@link resetProgressionMechanicOverride}
 *   let tests and tools inject a mechanic without touching `import.meta.env`.
 *   The override still accepts retired members of the union for measurement-only
 *   use (see the union member documentation).
 *
 * @module TheRisingProgression
 */

/**
 * The progression mechanic the game plays.
 *
 * - `progressiveFaceOff` — the conveyor cadence: immediate per-slot resolution;
 *   the slot-0 both-card VP with a left shift plays only when the build-time
 *   slot-0 shift flag ({@link getSlot0Shift}, `src/TheRisingSlot0Shift.ts`) is
 *   on (off by default — slot 0 then resolves like any other slot).
 * - `instantFaceOff` — **retired** (RISE-0MWZC2BGA003NWKR). This union member
 *   is retained for internal disposal and measurement code only; it is no
 *   longer selectable from a shipped build. A **build configuration** that sets
 *   this value resolves to `progressiveFaceOff` with a retirement diagnostic
 *   (the selector gate rejects it), while the **override hook** still injects it
 *   directly for measurement-only use. The union keeps the member so the type
 *   guard and override hooks stay type-safe.
 *
 * The retired legacy loop (side-fill trigger, grace turn, end-of-board
 * resolution, death-date clock) is gone (RISE-0MVRZKAKN002SFWM): a build that
 * still configures its old value falls back to the default with an `invalid`
 * diagnostic.
 */
export type ProgressionMechanic =
  | 'progressiveFaceOff'
  | 'instantFaceOff';

/**
 * The mechanics as a value list (documentation, tests and CLI tools).
 *
 * Only shipped-selectable mechanics appear here; retired values are excluded
 * from the list so that the selector gate rejects them (see
 * RISE-0MWZC2BGA003NWKR). The union type retains the retired member for
 * internal measurement/disposal code.
 */
export const PROGRESSION_MECHANICS: readonly ProgressionMechanic[] = [
  'progressiveFaceOff',
];

/** The mechanic a build plays when the value is unset, blank or unparseable. */
export const DEFAULT_PROGRESSION_MECHANIC: ProgressionMechanic =
  'progressiveFaceOff';

/**
 * The Vite environment variable holding the build-time mechanic.
 *
 * It is `VITE_`-prefixed so Vite substitutes it at build time (see
 * `env.d.ts`); a plain `RISING_*` variable would not reach the bundle.
 */
export const PROGRESSION_MECHANIC_ENV_VAR = 'VITE_RISING_PROGRESSION_MECHANIC';

/**
 * Why a resolution settled on the mechanic it reports.
 *
 * - `configured` — the raw value named a valid mechanic.
 * - `unset` — no value was supplied at all (the normal default path).
 * - `empty` — a value was supplied but only whitespace.
 * - `invalid` — a non-blank value named no known mechanic.
 */
export type ProgressionMechanicSource = 'configured' | 'unset' | 'empty' | 'invalid';

/** The outcome of parsing a raw build-configuration value. */
export interface ProgressionMechanicResolution {
  /** The mechanic the game must play. */
  readonly mechanic: ProgressionMechanic;
  /** Why {@link mechanic} was chosen. */
  readonly source: ProgressionMechanicSource;
  /** The raw input, verbatim (never normalised away). */
  readonly raw: unknown;
  /**
   * A human-readable explanation of a fallback, or `null` for a valid value.
   *
   * The message never contains more than the offending value, so it is safe to
   * log; it is reported at most once by {@link getProgressionMechanic}.
   */
  readonly diagnostic: string | null;
}

/**
 * Whether a value is a known progression mechanic (union member).
 *
 * This type guard covers **all** members of the union, including retired
 * values, so that override hooks and internal tooling stay type-safe. The
 * selector gate (value list membership + parser branch) is what rejects
 * retired mechanics from a shipped build; the guard itself does not drive
 * that gate.
 */
export function isProgressionMechanic(
  value: unknown,
): value is ProgressionMechanic {
  return value === 'progressiveFaceOff' || value === 'instantFaceOff';
}

/**
 * Whether a value is an **immediate** face-off mechanic
 * (RISE-0MVS96P6U005WXSM AC1).
 *
 * `progressiveFaceOff` resolves every contested slot the moment it forms and
 * presents their beats through the same cascade, so every presentational gate
 * that asks "does this mechanic play the cascade?" reads this single predicate
 * instead of a bare `'progressiveFaceOff'` comparison. `instantFaceOff` is a
 * union member but retired; this predicate returns `true` for it so internal
 * measurement code stays type-safe even though the selector gate rejects it.
 * A future mechanic that does **not** resolve immediately returns `false` here
 * and the animator's gate falls back to its no-op path (completion callbacks
 * still fire), so a fourth mechanic can never silently skip the cascade again.
 *
 * @param value The mechanic (or any raw value, mirroring
 *   {@link isProgressionMechanic}).
 * @returns `true` for `progressiveFaceOff` and the retired
 *   `instantFaceOff` (for internal measurement use); `false` for everything
 *   else (including any retired clock-based mechanic).
 */
export function isImmediateFaceOffMechanic(value: unknown): boolean {
  return value === 'progressiveFaceOff' || value === 'instantFaceOff';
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
 * Parse a raw build-configuration value into a mechanic.
 *
 * Pure and total: every input — `undefined`, blank, an unknown string, or a
 * non-string from a hand-edited config — yields a resolution. Valid values are
 * matched after trimming surrounding whitespace; everything else falls back to
 * {@link DEFAULT_PROGRESSION_MECHANIC} and carries a diagnostic.
 *
 * @param raw The raw value to parse (typically the Vite env variable).
 * @returns The resolved mechanic plus why it was chosen.
 */
export function parseProgressionMechanic(
  raw: unknown,
): ProgressionMechanicResolution {
  if (raw === undefined || raw === null) {
    return {
      mechanic: DEFAULT_PROGRESSION_MECHANIC,
      source: 'unset',
      raw,
      diagnostic:
        `${PROGRESSION_MECHANIC_ENV_VAR} is not set; ` +
        `defaulting to "${DEFAULT_PROGRESSION_MECHANIC}".`,
    };
  }

  if (typeof raw !== 'string') {
    return {
      mechanic: DEFAULT_PROGRESSION_MECHANIC,
      source: 'invalid',
      raw,
      diagnostic:
        `${PROGRESSION_MECHANIC_ENV_VAR} must be a string but was ` +
        `${describeRaw(raw)}; defaulting to "${DEFAULT_PROGRESSION_MECHANIC}". ` +
        `Expected one of: ${PROGRESSION_MECHANICS.join(', ')}.`,
    };
  }

  const value = raw.trim();

  if (value === '') {
    return {
      mechanic: DEFAULT_PROGRESSION_MECHANIC,
      source: 'empty',
      raw,
      diagnostic:
        `${PROGRESSION_MECHANIC_ENV_VAR} is blank; ` +
        `defaulting to "${DEFAULT_PROGRESSION_MECHANIC}".`,
    };
  }

  // Retired but still a union member — reject via the selector gate with a
  // retirement-specific diagnostic (names the retirement, not "unknown").
  if (value === 'instantFaceOff') {
    return {
      mechanic: DEFAULT_PROGRESSION_MECHANIC,
      source: 'invalid',
      raw,
      diagnostic:
        `${PROGRESSION_MECHANIC_ENV_VAR} names "instantFaceOff", which is ` +
        `retired; defaulting to "${DEFAULT_PROGRESSION_MECHANIC}". ` +
        `The only selectable mechanic is ${PROGRESSION_MECHANICS.join(', ')}.`,
    };
  }

  if (isProgressionMechanic(value)) {
    return { mechanic: value, source: 'configured', raw, diagnostic: null };
  }

  return {
    mechanic: DEFAULT_PROGRESSION_MECHANIC,
    source: 'invalid',
    raw,
    diagnostic:
      `${PROGRESSION_MECHANIC_ENV_VAR} has an unknown progression mechanic ` +
      `${describeRaw(value)}; defaulting to "${DEFAULT_PROGRESSION_MECHANIC}". ` +
      `Expected one of: ${PROGRESSION_MECHANICS.join(', ')}.`,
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
    return import.meta.env.VITE_RISING_PROGRESSION_MECHANIC;
  } catch {
    return undefined;
  }
}

/** The memoised build-config resolution (`null` until first read). */
let cachedResolution: ProgressionMechanicResolution | null = null;

/** Injected test/tool override; `null` means "use the build configuration". */
let override: ProgressionMechanic | null = null;

/**
 * The build-configuration resolution, read once per module instance.
 *
 * The build value cannot change while the bundle runs, so the read is
 * memoised: the env var is consulted exactly once and any fallback diagnostic
 * is reported exactly once, however many callers ask.
 */
export function getProgressionMechanicResolution(): ProgressionMechanicResolution {
  if (cachedResolution === null) {
    const resolution = parseProgressionMechanic(readConfiguredValue());
    if (resolution.diagnostic !== null) {
      console.warn(`[TheRisingProgression] ${resolution.diagnostic}`);
    }
    cachedResolution = resolution;
  }
  return cachedResolution;
}

/**
 * The progression mechanic this build plays.
 *
 * This is the **only** place the raw build value is interpreted: every runtime
 * decision (rules, state, turn controller, adversary, presentation) reads the
 * mechanic from here, so the build-time switch has a single source of truth.
 *
 * @returns The injected override when set, otherwise the build-configured
 *   mechanic (defaulting to {@link DEFAULT_PROGRESSION_MECHANIC}).
 */
export function getProgressionMechanic(): ProgressionMechanic {
  return override ?? getProgressionMechanicResolution().mechanic;
}

/**
 * Inject a mechanic for tests and tools, without touching `import.meta.env`.
 *
 * Passing `null` (or an unrecognised value from an untyped caller) clears the
 * override rather than corrupting the resolver.
 */
export function setProgressionMechanicOverride(
  mechanic: ProgressionMechanic | null,
): void {
  override = isProgressionMechanic(mechanic) ? mechanic : null;
}

/** Drop any injected override and return to the build-configured mechanic. */
export function resetProgressionMechanicOverride(): void {
  override = null;
}
