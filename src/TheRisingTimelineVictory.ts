/**
 * 1916: The Rising — build-time **timeline-victory** flag resolver (AC1).
 *
 * The timeline-victory ruleset adds a second way to win: a side that holds at
 * least one of its **own** characters in every slot of the timeline wins the
 * match regardless of the victory-point (VP) balance. It is decided at the
 * match's end triggers — the wall itself is one (Q2=A, RISE-0MW7V58ZP0058NMI:
 * completing a single-side wall ends the match immediately) and the immobility
 * end is the other; control is also read at the immobility trigger. The
 * producer chooses whether a build plays that ruleset **at build
 * time only**: there is no Settings entry, no runtime toggle and no persisted
 * preference, so two players of the same build always play the same ruleset.
 *
 * ## Where the value comes from
 *
 * The value is read **once** from the Vite build configuration:
 *
 * ```bash
 * VITE_RISING_TIMELINE_VICTORY=false npm run build
 * ```
 *
 * It is a `VITE_`-prefixed variable (see `env.d.ts` for the type) so Vite bakes
 * it into the bundle; setting it in a `.env`/`.env.local` file or in the shell
 * before `npm run dev` / `npm run build` has the same effect. Omitting the
 * variable plays the new ruleset: the flag is **on by default**.
 *
 * Unlike {@link module:TheRisingAttrition | VITE_RISING_FACE_OFF_ATTRITION},
 * whose unset default is off, this flag's unset default is on — an unset build
 * still reports one diagnostic explaining the default. Only this module
 * interprets the variable; every runtime decision reads it through
 * {@link getTimelineVictory}.
 *
 * ## Contract
 *
 * - {@link parseTimelineVictory} is pure and **never throws**: `'true'` /
 *   `'false'` (trimmed, case-insensitive) are accepted, and unset, blank and
 *   unaccepted input resolve to {@link DEFAULT_TIMELINE_VICTORY} carrying a
 *   human-readable diagnostic instead.
 * - {@link getTimelineVictory} is the single read point every runtime decision
 *   uses; it reads the build config once and reports a diagnostic at most once
 *   (via `console.warn`). No other module parses the raw value.
 * - {@link setTimelineVictoryOverride} /
 *   {@link resetTimelineVictoryOverride} let tests and tools inject a value
 *   without touching `import.meta.env`.
 *
 * @module TheRisingTimelineVictory
 */

/**
 * The Vite environment variable holding the build-time timeline-victory flag.
 *
 * It is `VITE_`-prefixed so Vite substitutes it at build time (see
 * `env.d.ts`); a plain `RISING_*` variable would not reach the bundle.
 */
export const TIMELINE_VICTORY_ENV_VAR = 'VITE_RISING_TIMELINE_VICTORY';

/**
 * The value a build plays when the variable is unset, blank or unaccepted.
 *
 * On is the shipped default: the alternative win condition is part of the
 * ruleset a build plays unless the producer explicitly opts out, so a build
 * that says nothing gains the second way to win.
 */
export const DEFAULT_TIMELINE_VICTORY = true;

/**
 * Why a resolution settled on the value it reports.
 *
 * - `configured` — the raw value was an accepted `'true'`/`'false'`.
 * - `unset` — no value was supplied at all (the normal default path).
 * - `empty` — a value was supplied but only whitespace.
 * - `invalid` — a non-blank value was neither `'true'` nor `'false'`.
 */
export type TimelineVictorySource =
  | 'configured'
  | 'unset'
  | 'empty'
  | 'invalid';

/** The outcome of parsing a raw build-configuration value. */
export interface TimelineVictoryResolution {
  /** Whether the timeline-victory ruleset is enabled for this build. */
  readonly enabled: boolean;
  /** Why {@link enabled} was chosen. */
  readonly source: TimelineVictorySource;
  /** The raw input, verbatim (never normalised away). */
  readonly raw: unknown;
  /**
   * A human-readable explanation of a fallback, or `null` for an accepted
   * value.
   *
   * The message carries the offending value and nothing else sensitive, so it
   * is safe to log; it is reported at most once by
   * {@link getTimelineVictory}.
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
 * Parse a raw build-configuration value into the timeline-victory flag.
 *
 * Pure and total: every input — `undefined`, blank, an unknown string, or a
 * non-string from a hand-edited config — yields a resolution. Accepted values
 * are `'true'` and `'false'` after trimming surrounding whitespace and
 * ignoring case; an accepted value is never a fallback and therefore carries
 * no diagnostic. Everything else resolves to
 * {@link DEFAULT_TIMELINE_VICTORY} and carries a diagnostic naming the
 * offending value.
 *
 * @param raw The raw value to parse (typically the Vite env variable).
 * @returns The resolved flag plus why it was chosen.
 */
export function parseTimelineVictory(
  raw: unknown,
): TimelineVictoryResolution {
  if (raw === undefined || raw === null) {
    return {
      enabled: DEFAULT_TIMELINE_VICTORY,
      source: 'unset',
      raw,
      diagnostic:
        `${TIMELINE_VICTORY_ENV_VAR} is not set; ` +
        `defaulting to on (timeline victory enabled).`,
    };
  }

  if (typeof raw !== 'string') {
    return {
      enabled: DEFAULT_TIMELINE_VICTORY,
      source: 'invalid',
      raw,
      diagnostic:
        `${TIMELINE_VICTORY_ENV_VAR} must be "true" or "false" but was ` +
        `${describeRaw(raw)}; defaulting to on (timeline victory enabled).`,
    };
  }

  const value = raw.trim().toLowerCase();

  if (value === '') {
    return {
      enabled: DEFAULT_TIMELINE_VICTORY,
      source: 'empty',
      raw,
      diagnostic:
        `${TIMELINE_VICTORY_ENV_VAR} is blank; ` +
        `defaulting to on (timeline victory enabled).`,
    };
  }

  if (value === 'true') {
    return { enabled: true, source: 'configured', raw, diagnostic: null };
  }

  if (value === 'false') {
    return { enabled: false, source: 'configured', raw, diagnostic: null };
  }

  return {
    enabled: DEFAULT_TIMELINE_VICTORY,
    source: 'invalid',
    raw,
    diagnostic:
      `${TIMELINE_VICTORY_ENV_VAR} has an unaccepted flag value ` +
      `${describeRaw(value)}; defaulting to on (timeline victory enabled). ` +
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
    return import.meta.env.VITE_RISING_TIMELINE_VICTORY;
  } catch {
    return undefined;
  }
}

/** The memoised build-config resolution (`null` until first read). */
let cachedResolution: TimelineVictoryResolution | null = null;

/** Injected test/tool override; `null` means "use the build configuration". */
let override: boolean | null = null;

/**
 * The build-configuration resolution, read once per module instance.
 *
 * The build value cannot change while the bundle runs, so the read is
 * memoised: the env var is consulted exactly once and any fallback diagnostic
 * is reported exactly once, however many callers ask.
 */
export function getTimelineVictoryResolution(): TimelineVictoryResolution {
  if (cachedResolution === null) {
    const resolution = parseTimelineVictory(readConfiguredValue());
    if (resolution.diagnostic !== null) {
      console.warn(`[TheRisingTimelineVictory] ${resolution.diagnostic}`);
    }
    cachedResolution = resolution;
  }
  return cachedResolution;
}

/**
 * Whether this build plays the timeline-victory ruleset.
 *
 * This is the **only** place the raw build value is interpreted: every runtime
 * decision (rules, adversary, presentation) reads the flag from here, so the
 * build-time switch has a single source of truth.
 *
 * @returns The injected override when set, otherwise the build-configured
 *   flag (defaulting to {@link DEFAULT_TIMELINE_VICTORY}).
 */
export function getTimelineVictory(): boolean {
  return override ?? getTimelineVictoryResolution().enabled;
}

/**
 * Inject a flag value for tests and tools, without touching `import.meta.env`.
 *
 * Passing `null` (or a non-boolean value from an untyped caller) clears the
 * override rather than corrupting the resolver.
 */
export function setTimelineVictoryOverride(value: boolean | null): void {
  override = value === true || value === false ? value : null;
}

/** Drop any injected override and return to the build-configured flag. */
export function resetTimelineVictoryOverride(): void {
  override = null;
}
