/**
 * 1916: The Rising — build-time **draw-and-play** flag resolver.
 *
 * The draw-and-play mechanic lets a player who draws a card immediately place
 * it or shed a card in the same turn, so a turn spent drawing is still
 * productive instead of inert. The producer chooses whether a build plays that
 * mechanic **at build time only**: there is no Settings entry, no runtime
 * toggle and no persisted preference, so two players of the same build always
 * play the same ruleset.
 *
 * ## Where the value comes from
 *
 * The value is read **once** from the Vite build configuration:
 *
 * ```bash
 * VITE_RISING_DRAW_AND_PLAY=false npm run build
 * ```
 *
 * It is a `VITE_`-prefixed variable (see `env.d.ts` for the type) so Vite bakes
 * it into the bundle; setting it in a `.env`/`.env.local` file or in the shell
 * before `npm run dev` / `npm run build` has the same effect. Omitting the
 * variable plays the new mechanic: the flag is **on by default**.
 *
 * The flag is deliberately **orthogonal** to every existing `VITE_RISING_*`
 * variable (`VITE_RISING_PROGRESSION_MECHANIC`,
 * `VITE_RISING_TIMELINE_VICTORY`,
 * `VITE_RISING_FACE_OFF_SUPPORT_SWEEP` and `VITE_RISING_SLOT0_SHIFT`): each
 * value is resolved independently, so draw-and-play composes with the
 * progression mechanic, the win condition and every other ruleset. Only one
 * module interprets this variable — the rules, the adversary and the state read
 * it through {@link getDrawAndPlay}.
 *
 * ## Contract
 *
 * - {@link parseDrawAndPlay} is pure and **never throws**: `'true'` /
 *   `'false'` (trimmed, case-insensitive) are accepted, and unset, blank and
 *   unaccepted input resolve to {@link DEFAULT_DRAW_AND_PLAY} carrying a
 *   human-readable diagnostic instead.
 * - {@link getDrawAndPlay} is the single read point every runtime decision
 *   uses; it reads the build config once and reports a diagnostic at most once
 *   (via `console.warn`). No other module parses the raw value.
 * - {@link setDrawAndPlayOverride} / {@link resetDrawAndPlayOverride} let tests
 *   and tools inject a value without touching `import.meta.env`.
 *
 * @module TheRisingDrawAndPlay
 */

/**
 * The Vite environment variable holding the build-time draw-and-play flag.
 *
 * It is `VITE_`-prefixed so Vite substitutes it at build time (see
 * `env.d.ts`); a plain `RISING_*` variable would not reach the bundle.
 */
export const DRAW_AND_PLAY_ENV_VAR = 'VITE_RISING_DRAW_AND_PLAY';

/**
 * The value a build plays when the variable is unset, blank or unaccepted.
 *
 * On is the shipped default: draw-and-play is part of the ruleset a build plays
 * unless the producer explicitly opts out, so a build that says nothing lets a
 * player act on a drawn card in the same turn.
 */
export const DEFAULT_DRAW_AND_PLAY = true;

/**
 * Why a resolution settled on the value it reports.
 *
 * - `configured` — the raw value was an accepted `'true'`/`'false'`.
 * - `unset` — no value was supplied at all (the normal default path).
 * - `empty` — a value was supplied but only whitespace.
 * - `invalid` — a non-blank value was neither `'true'` nor `'false'`.
 */
export type DrawAndPlaySource = 'configured' | 'unset' | 'empty' | 'invalid';

/** The outcome of parsing a raw build-configuration value. */
export interface DrawAndPlayResolution {
  /** Whether the draw-and-play mechanic is enabled for this build. */
  readonly enabled: boolean;
  /** Why {@link enabled} was chosen. */
  readonly source: DrawAndPlaySource;
  /** The raw input, verbatim (never normalised away). */
  readonly raw: unknown;
  /**
   * A human-readable explanation of a fallback, or `null` for an accepted
   * value.
   *
   * The message carries the offending value and nothing else sensitive, so it
   * is safe to log; it is reported at most once by {@link getDrawAndPlayResolution}.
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
 * Parse a raw build-configuration value into the draw-and-play flag.
 *
 * Pure and total: every input — `undefined`, blank, an unknown string, or a
 * non-string from a hand-edited config — yields a resolution. Accepted values
 * are `'true'` and `'false'` after trimming surrounding whitespace and
 * ignoring case; an accepted value is never a fallback and therefore carries
 * no diagnostic. Everything else resolves to {@link DEFAULT_DRAW_AND_PLAY} and
 * carries a diagnostic naming the offending value.
 *
 * @param raw The raw value to parse (typically the Vite env variable).
 * @returns The resolved flag plus why it was chosen.
 */
export function parseDrawAndPlay(raw: unknown): DrawAndPlayResolution {
  if (raw === undefined || raw === null) {
    return {
      enabled: DEFAULT_DRAW_AND_PLAY,
      source: 'unset',
      raw,
      diagnostic:
        `${DRAW_AND_PLAY_ENV_VAR} is not set; ` +
        `defaulting to on (a drawn card may be placed or shed in the same turn).`,
    };
  }

  if (typeof raw !== 'string') {
    return {
      enabled: DEFAULT_DRAW_AND_PLAY,
      source: 'invalid',
      raw,
      diagnostic:
        `${DRAW_AND_PLAY_ENV_VAR} must be "true" or "false" but was ` +
        `${describeRaw(raw)}; defaulting to on (a drawn card may be placed or shed in the same turn).`,
    };
  }

  const value = raw.trim().toLowerCase();

  if (value === '') {
    return {
      enabled: DEFAULT_DRAW_AND_PLAY,
      source: 'empty',
      raw,
      diagnostic:
        `${DRAW_AND_PLAY_ENV_VAR} is blank; ` +
        `defaulting to on (a drawn card may be placed or shed in the same turn).`,
    };
  }

  if (value === 'true') {
    return { enabled: true, source: 'configured', raw, diagnostic: null };
  }

  if (value === 'false') {
    return { enabled: false, source: 'configured', raw, diagnostic: null };
  }

  return {
    enabled: DEFAULT_DRAW_AND_PLAY,
    source: 'invalid',
    raw,
    diagnostic:
      `${DRAW_AND_PLAY_ENV_VAR} has an unaccepted flag value ` +
      `${describeRaw(value)}; defaulting to on (a drawn card may be placed or shed in the same turn). ` +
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
    return import.meta.env.VITE_RISING_DRAW_AND_PLAY;
  } catch {
    return undefined;
  }
}

/** The memoised build-config resolution (`null` until first read). */
let cachedResolution: DrawAndPlayResolution | null = null;

/** Injected test/tool override; `null` means "use the build configuration". */
let override: boolean | null = null;

/**
 * The build-configuration resolution, read once per module instance.
 *
 * The build value cannot change while the bundle runs, so the read is
 * memoised: the env var is consulted exactly once and any fallback diagnostic
 * is reported exactly once, however many callers ask.
 */
export function getDrawAndPlayResolution(): DrawAndPlayResolution {
  if (cachedResolution === null) {
    const resolution = parseDrawAndPlay(readConfiguredValue());
    if (resolution.diagnostic !== null) {
      console.warn(`[TheRisingDrawAndPlay] ${resolution.diagnostic}`);
    }
    cachedResolution = resolution;
  }
  return cachedResolution;
}

/**
 * Whether this build plays the draw-and-play mechanic.
 *
 * This is the **only** place the raw build value is interpreted: every runtime
 * decision (rules, adversary, state) reads the flag from here, so the
 * build-time switch has a single source of truth. It is independent of every
 * other `VITE_RISING_*` flag, so it composes with all shipped mechanics and
 * rulesets.
 *
 * @returns The injected override when set, otherwise the build-configured
 *   flag (defaulting to {@link DEFAULT_DRAW_AND_PLAY}).
 */
export function getDrawAndPlay(): boolean {
  return override ?? getDrawAndPlayResolution().enabled;
}

/**
 * Inject a flag value for tests and tools, without touching `import.meta.env`.
 *
 * Passing `null` (or a non-boolean value from an untyped caller) clears the
 * override rather than corrupting the resolver.
 */
export function setDrawAndPlayOverride(value: boolean | null): void {
  override = value === true || value === false ? value : null;
}

/** Drop any injected override and return to the build-configured flag. */
export function resetDrawAndPlayOverride(): void {
  override = null;
}
