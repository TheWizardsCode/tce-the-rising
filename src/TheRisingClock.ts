/**
 * 1916: The Rising — the Rising clock.
 *
 * The clock is a pure, renderer-free year counter. It starts at
 * {@link RISING_START_YEAR} (1169) and is clamped at
 * {@link RISING_FINAL_YEAR} (1916). After each completed **round** (the
 * player's draw-or-play turn followed by the adversary's canonical-slot play)
 * it advances one **decade-band** — a fixed number of years — so the player is
 * always racing the clock while they reconstruct the timeline. When the clock
 * reaches 1916 the session's winner is decided by the victory-point race
 * (evaluated by {@link ./TheRisingRules}).
 *
 * The difficulty presets are removed (RISE-0MV9MDUKS005BRMH): every session
 * uses the same fixed {@link DEFAULT_CLOCK_BAND_YEARS} band. Callers may
 * override the band explicitly for tuning and tests.
 *
 * @module TheRisingClock
 */

import { illegalAction, legalAction, type LegalityResult } from '@rule-engine';
import {
  RISING_FINAL_YEAR,
  RISING_START_YEAR,
  transition,
  type RisingState,
} from './TheRisingState';

/** The full span of the Rising clock, in years. */
export const RISING_CLOCK_SPAN_YEARS = RISING_FINAL_YEAR - RISING_START_YEAR;

/**
 * The default number of years one decade-band advances the clock.
 *
 * The old difficulty-derived band (63/75/94 from the Memory economy) is
 * retired with the Insight economy; the confirmed loop uses the
 * death-date clock. A single fixed band keeps the cadence deterministic for
 * the turn controller until the death-date wiring lands in a later child.
 */
export const DEFAULT_CLOCK_BAND_YEARS = 75;

/** Options accepted by the clock helpers. */
export interface ClockOptions {
  /** Explicit band width in years, overriding the default band. */
  readonly step?: number;
}

/** The band width (in years), uniform across all sessions. */
export function clockBandYears(options: ClockOptions = {}): number {
  return options.step ?? DEFAULT_CLOCK_BAND_YEARS;
}

/** The outcome of advancing the clock. */
export interface ClockAdvanceResult {
  /** The next state (with the advanced clock). */
  readonly state: RisingState;
  /** The clock before the advance. */
  readonly previousYear: number;
  /** The clock after the advance (clamped at {@link RISING_FINAL_YEAR}). */
  readonly newYear: number;
  /** The band width applied, in years. */
  readonly step: number;
  /** Whether the clock moved. */
  readonly advanced: boolean;
  /** Whether the clock has reached {@link RISING_FINAL_YEAR}. */
  readonly expired: boolean;
}

/**
 * Advance the clock one decade-band.
 *
 * Pure: returns a new state and never mutates the supplied one. The clock is
 * clamped at {@link RISING_FINAL_YEAR}, so advancing from the final year is a
 * no-op.
 */
export function advanceClock(state: RisingState, options: ClockOptions = {}): ClockAdvanceResult {
  const step = Math.max(1, Math.trunc(clockBandYears(options)));
  const previousYear = state.clock;
  const newYear = Math.min(previousYear + step, RISING_FINAL_YEAR);
  const advanced = newYear !== previousYear;
  const next = advanced ? { ...state, clock: newYear } : state;
  return {
    state: next,
    previousYear,
    newYear,
    step,
    advanced,
    expired: newYear >= RISING_FINAL_YEAR,
  };
}

/** The outcome of completing a turn. */
export interface TurnCompletion {
  /** The next state (unchanged when the turn could not be completed). */
  readonly state: RisingState;
  /** Whether the turn was completed. */
  readonly result: LegalityResult;
  /** The clock advance, or `null` when the turn was rejected. */
  readonly clock: ClockAdvanceResult | null;
}

/**
 * Complete the current turn and advance the clock.
 *
 * Under the confirmed loop the clock advances when a board resolves; the
 * state machine has no `end-turn` event (AC3). This helper settles a
 * `board-resolution` phase via `resolve-board` and then advances the clock;
 * callers outside board resolution are returned untouched.
 */
export function completeTurn(state: RisingState, options: ClockOptions = {}): TurnCompletion {
  const resolved = state.phase === 'board-resolution' ? transition(state, { type: 'resolve-board' }) : { state, result: illegalAction('A turn can only be completed when the board resolves.') as LegalityResult };
  if (!resolved.result.legal) {
    return { state, result: resolved.result, clock: null };
  }
  const clock = advanceClock(resolved.state, options);
  return { state: clock.state, result: legalAction(), clock };
}

/** Whether the clock has reached {@link RISING_FINAL_YEAR}. */
export function isClockExpired(state: RisingState): boolean {
  return state.clock >= RISING_FINAL_YEAR;
}

/** The clock's progress through its span, as a fraction in `[0, 1]`. */
export function clockProgress(state: RisingState): number {
  if (RISING_CLOCK_SPAN_YEARS <= 0) {
    return 1;
  }
  const fraction = (state.clock - RISING_START_YEAR) / RISING_CLOCK_SPAN_YEARS;
  return Math.max(0, Math.min(1, fraction));
}

/** The number of completed decade-bands (the clock's current band index). */
export function clockBandIndex(state: RisingState, options: ClockOptions = {}): number {
  const step = Math.max(1, Math.trunc(clockBandYears(options)));
  return Math.floor((state.clock - RISING_START_YEAR) / step);
}

/** The total number of decade-bands the clock spans. */
export function clockBandsTotal(options: ClockOptions = {}): number {
  const step = Math.max(1, Math.trunc(clockBandYears(options)));
  return Math.ceil(RISING_CLOCK_SPAN_YEARS / step);
}

/** The number of further complete turns before the clock expires (`0` once expired). */
export function turnsUntilClockExpiry(state: RisingState, options: ClockOptions = {}): number {
  if (isClockExpired(state)) {
    return 0;
  }
  const step = Math.max(1, Math.trunc(clockBandYears(options)));
  return Math.ceil((RISING_FINAL_YEAR - state.clock) / step);
}
