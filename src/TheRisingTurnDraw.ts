/**
 * 1916: The Rising — build-time **turn-draw** flag resolver.
 *
 * The turn-draw ruleset decides how a turn opens. With the flag **on** (the
 * shipped default) the turn opens with the draw already done and an **End
 * turn** pass is available, so a player is never stuck in a draw phase. With
 * the flag **off** the build plays the established manual-draw ruleset: the
 * player draws by hand and no End turn button exists. The producer chooses the
 * ruleset **at build time only**: there is no Settings entry, no runtime
 * toggle and no persisted preference, so two players of the same build always
 * play the same ruleset.
 *
 * ## Where the value comes from
 *
 * The value is read **once** from the Vite build configuration:
 *
 * ```bash
 * VITE_RISING_TURN_DRAW=false npm run build
 * ```
 *
 * It is a `VITE_`-prefixed variable (see `env.d.ts` for the type) so Vite bakes
 * it into the bundle; setting it in a `.env`/`.env.local` file or in the shell
 * before `npm run dev` / `npm run build` has the same effect. Omitting the
 * variable plays the turn-draw ruleset: the flag is **on by default**.
 *
 * The flag is deliberately **orthogonal** to every existing `VITE_RISING_*`
 * variable (`VITE_RISING_PROGRESSION_MECHANIC`,
 * `VITE_RISING_TIMELINE_VICTORY`,
 * `VITE_RISING_FACE_OFF_SUPPORT_SWEEP`, `VITE_RISING_SLOT0_SHIFT` and
 * `VITE_RISING_DRAW_AND_PLAY`): each value is resolved independently, so
 * turn-draw composes with the progression mechanic, the win condition, the
 * draw-and-play mechanic and every other ruleset. Only one module interprets
 * this variable — the rules, the adversary and the state read it through
 * {@link getTurnDraw}.
 *
 * ## Contract
 *
 * - {@link parseTurnDraw} is pure and **never throws**: `'true'` / `'false'`
 *   (trimmed, case-insensitive) are accepted, and unset, blank and unaccepted
 *   input resolve to {@link DEFAULT_TURN_DRAW} carrying a human-readable
 *   diagnostic instead.
 * - {@link getTurnDraw} is the single read point every runtime decision uses;
 *   it reads the build config once and reports a diagnostic at most once (via
 *   `console.warn`). No other module parses the raw value.
 * - {@link setTurnDrawOverride} / {@link resetTurnDrawOverride} let tests and
 *   tools inject a value without touching `import.meta.env`.
 *
 * @module TheRisingTurnDraw
 */

/**
 * The Vite environment variable holding the build-time turn-draw flag.
 *
 * It is `VITE_`-prefixed so Vite substitutes it at build time (see
 * `env.d.ts`); a plain `RISING_*` variable would not reach the bundle.
 */
export const TURN_DRAW_ENV_VAR = 'VITE_RISING_TURN_DRAW';

/**
 * The value a build plays when the variable is unset, blank or unaccepted.
 *
 * On is the shipped default: the turn-draw ruleset is part of the ruleset a
 * build plays unless the producer explicitly opts out, so a build that says
 * nothing opens each turn with the draw already done and offers an End turn
 * pass.
 */
export const DEFAULT_TURN_DRAW = true;

/**
 * Why a resolution settled on the value it reports.
 *
 * - `configured` — the raw value was an accepted `'true'`/`'false'`.
 * - `unset` — no value was supplied at all (the normal default path).
 * - `empty` — a value was supplied but only whitespace.
 * - `invalid` — a non-blank value was neither `'true'` nor `'false'`.
 */
export type TurnDrawSource = 'configured' | 'unset' | 'empty' | 'invalid';

/** The outcome of parsing a raw build-configuration value. */
export interface TurnDrawResolution {
  /** Whether the turn-draw ruleset is enabled for this build. */
  readonly enabled: boolean;
  /** Why {@link enabled} was chosen. */
  readonly source: TurnDrawSource;
  /** The raw input, verbatim (never normalised away). */
  readonly raw: unknown;
  /**
   * A human-readable explanation of a fallback, or `null` for an accepted
   * value.
   *
   * The message carries the offending value and nothing else sensitive, so it
   * is safe to log; it is reported at most once by
   * {@link getTurnDrawResolution}.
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
 * Parse a raw build-configuration value into the turn-draw flag.
 *
 * Pure and total: every input — `undefined`, blank, an unknown string, or a
 * non-string from a hand-edited config — yields a resolution. Accepted values
 * are `'true'` and `'false'` after trimming surrounding whitespace and
 * ignoring case; an accepted value is never a fallback and therefore carries
 * no diagnostic. Everything else resolves to {@link DEFAULT_TURN_DRAW} and
 * carries a diagnostic naming the offending value.
 *
 * @param raw The raw value to parse (typically the Vite env variable).
 * @returns The resolved flag plus why it was chosen.
 */
export function parseTurnDraw(raw: unknown): TurnDrawResolution {
  if (raw === undefined || raw === null) {
    return {
      enabled: DEFAULT_TURN_DRAW,
      source: 'unset',
      raw,
      diagnostic:
        `${TURN_DRAW_ENV_VAR} is not set; ` +
        `defaulting to on (the turn opens with the draw done and an End turn pass available).`,
    };
  }

  if (typeof raw !== 'string') {
    return {
      enabled: DEFAULT_TURN_DRAW,
      source: 'invalid',
      raw,
      diagnostic:
        `${TURN_DRAW_ENV_VAR} must be "true" or "false" but was ` +
        `${describeRaw(raw)}; defaulting to on (the turn opens with the draw done and an End turn pass available).`,
    };
  }

  const value = raw.trim().toLowerCase();

  if (value === '') {
    return {
      enabled: DEFAULT_TURN_DRAW,
      source: 'empty',
      raw,
      diagnostic:
        `${TURN_DRAW_ENV_VAR} is blank; ` +
        `defaulting to on (the turn opens with the draw done and an End turn pass available).`,
    };
  }

  if (value === 'true') {
    return { enabled: true, source: 'configured', raw, diagnostic: null };
  }

  if (value === 'false') {
    return { enabled: false, source: 'configured', raw, diagnostic: null };
  }

  return {
    enabled: DEFAULT_TURN_DRAW,
    source: 'invalid',
    raw,
    diagnostic:
      `${TURN_DRAW_ENV_VAR} has an unaccepted flag value ` +
      `${describeRaw(value)}; defaulting to on (the turn opens with the draw done and an End turn pass available). ` +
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
    return import.meta.env.VITE_RISING_TURN_DRAW;
  } catch {
    return undefined;
  }
}

/** The memoised build-config resolution (`null` until first read). */
let cachedResolution: TurnDrawResolution | null = null;

/** Injected test/tool override; `null` means "use the build configuration". */
let override: boolean | null = null;

/**
 * The build-configuration resolution, read once per module instance.
 *
 * The build value cannot change while the bundle runs, so the read is
 * memoised: the env var is consulted exactly once and any fallback diagnostic
 * is reported exactly once, however many callers ask.
 */
export function getTurnDrawResolution(): TurnDrawResolution {
  if (cachedResolution === null) {
    const resolution = parseTurnDraw(readConfiguredValue());
    if (resolution.diagnostic !== null) {
      console.warn(`[TheRisingTurnDraw] ${resolution.diagnostic}`);
    }
    cachedResolution = resolution;
  }
  return cachedResolution;
}

/**
 * Whether this build plays the turn-draw ruleset.
 *
 * This is the **only** place the raw build value is interpreted: every runtime
 * decision (rules, adversary, state) reads the flag from here, so the
 * build-time switch has a single source of truth. It is independent of every
 * other `VITE_RISING_*` flag, so it composes with all shipped mechanics and
 * rulesets.
 *
 * @returns The injected override when set, otherwise the build-configured
 *   flag (defaulting to {@link DEFAULT_TURN_DRAW}).
 */
export function getTurnDraw(): boolean {
  return override ?? getTurnDrawResolution().enabled;
}

/**
 * Inject a flag value for tests and tools, without touching `import.meta.env`.
 *
 * Passing `null` (or a non-boolean value from an untyped caller) clears the
 * override rather than corrupting the resolver.
 */
export function setTurnDrawOverride(value: boolean | null): void {
  override = value === true || value === false ? value : null;
}

/** Drop any injected override and return to the build-configured flag. */
export function resetTurnDrawOverride(): void {
  override = null;
}