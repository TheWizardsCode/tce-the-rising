/**
 * 1916: The Rising — the Rising clock.
 *
 * The clock is a pure, renderer-free year counter. It starts at
 * {@link RISING_START_YEAR} (1169) and is clamped at
 * {@link RISING_FINAL_YEAR} (1916).
 *
 * **Confirmed death-date clock (RISE-0MV9MDSIY005AE92).** After a board
 * resolves, the clock advances towards the **latest winning-card death date**,
 * never decreasing (monotonic), by **at most
 * {@link CONFIRMED_CLOCK_MAX_STEP_YEARS} years per board** and **clamped at
 * {@link RISING_FINAL_YEAR}** — so the stored clock is never recorded after
 * 1916 ({@link advanceClockToLatestWinning}, retuned by
 * RISE-0MVKU0ULC004MH6X). Every board
 * card whose death date is **strictly earlier** than the clock is swept away
 * (a card at the clock's year stays — {@link sweepBoardByClock}), the match
 * ends once the clock reaches 1916 after a board resolves or a draw deck runs
 * out (no re-shuffle — {@link isConfirmedGameOver}), and the side with the
 * most victory points wins, a tie being a player win
 * ({@link evaluateConfirmedMatchOutcome}). The board-facing helpers it
 * composes live in {@link ./TheRisingRules}.
 *
 * **Round cadence.** {@link advanceClock} and the fixed
 * {@link DEFAULT_CLOCK_BAND_YEARS} band remain as a pure, reusable band
 * cadence (the difficulty presets are removed — RISE-0MV9MDUKS005BRMH, so
 * every session uses the same fixed band; callers may override the band
 * explicitly for tuning and tests). The live interactive loop does **not**
 * use this band: the turn controller advances the confirmed death-date clock
 * ({@link advanceClockToLatestWinning}) when a board resolves, so the band
 * helpers are retained for legacy callers and direct unit tests only.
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
import type { BoardCard, BoardSide, LoopBoard } from './TheRisingRules'; // type-only — erased at runtime (no import cycle)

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

// ── Confirmed death-date clock, sweep, game end and match outcome ──
//
// The canonical home of the confirmed loop's clock and termination logic
// (RISE-0MV9MDSIY005AE92, parent AC4). Adopted from the reference block that
// originally shipped with the rules acceptance tests; the rules module now
// re-exports these so callers resolving the confirmed loop via the rules layer
// keep a stable public surface.

/** The confirmed clock's start year (identical to {@link RISING_START_YEAR}). */
export const CONFIRMED_CLOCK_START_YEAR = RISING_START_YEAR;

/**
 * The maximum number of years the confirmed clock advances per resolved board
 * (RISE-0MVKU0ULC004MH6X, RISE-0MVJZB2HT00239HH lever (a)).
 *
 * **Why 300?** It is ≈40% of the 747-year span ({@link RISING_CLOCK_SPAN_YEARS}),
 * so reaching {@link RISING_FINAL_YEAR} (1916) takes a structural minimum of
 * **three boards** — single-board matches are eliminated by construction rather
 * than by luck. It binds on the 48% of measured board resolutions that advance
 * more than 300 years (1,009/2,103 in the 1,000-seed cadence sweep) while
 * leaving the median advance (139 years) untouched. A larger cap (e.g. 600) was
 * rejected: it would leave two-board matches possible and bind on almost the
 * same number of resolutions without guaranteeing the cadence target.
 *
 * Retuning the cap is a one-constant change; the rule shape is unchanged.
 */
export const CONFIRMED_CLOCK_MAX_STEP_YEARS = 300;

/**
 * Advance the confirmed clock towards the **latest winning-card death date**,
 * monotonically (never decreases), by at most
 * {@link CONFIRMED_CLOCK_MAX_STEP_YEARS} years per call, and **clamped at
 * {@link RISING_FINAL_YEAR}** — AC1.
 *
 * `next = min(max(currentClock, latest of winningDeathYears),
 * currentClock + CONFIRMED_CLOCK_MAX_STEP_YEARS, RISING_FINAL_YEAR)`: losing
 * cards' and older boards' death dates can never move the clock backwards, a
 * large leap is capped at one step, and the stored clock is never recorded
 * after 1916. When nothing was won the clock is unchanged (the cap and clamp
 * never engage).
 */
export function advanceClockToLatestWinning(
  currentClock: number,
  winningDeathYears: readonly number[],
): number {
  if (winningDeathYears.length === 0) {
    return currentClock;
  }
  const latest = Math.max(...winningDeathYears);
  const advanced = Math.max(currentClock, latest);
  const capped = Math.min(advanced, currentClock + CONFIRMED_CLOCK_MAX_STEP_YEARS);
  return Math.min(capped, RISING_FINAL_YEAR);
}

/**
 * The **death sweep** (AC2): remove every board stack whose representative
 * death date — the **latest member death year** — is **strictly earlier than**
 * the clock, on **both sides**; a stack whose representative equals the clock
 * stays.
 *
 * A stack is never left half-swept (parent AC2, RISE-0MVSRU8Y3001CZGD): when
 * a stack's representative year precedes the clock the **whole** stack leaves
 * (an early-dying member riding a later-dying stack-mate survives past its own
 * death year — the documented consequence), and when it meets the clock every
 * member stays.
 */
export function sweepBoardByClock(board: LoopBoard, clock: number): LoopBoard {
  const representativeByStack = new Map<string, number>();
  const stackKey = (card: BoardCard): string => `${card.side}:${card.slotIndex}`;
  for (const card of board.cards) {
    const key = stackKey(card);
    representativeByStack.set(
      key,
      Math.max(representativeByStack.get(key) ?? card.deathYear, card.deathYear),
    );
  }
  return {
    cards: board.cards.filter(
      (card) => (representativeByStack.get(stackKey(card)) ?? card.deathYear) >= clock,
    ),
  };
}

/**
 * Whether the match is **over after a board resolves** (AC3): the clock has
 * reached the final year (1916), or either side's draw deck has run out — an
 * exhausted deck is never re-shuffled.
 */
export function isConfirmedGameOver(
  clock: number,
  playerDeckRemaining: number,
  adversaryDeckRemaining: number,
): boolean {
  return clock >= RISING_FINAL_YEAR || playerDeckRemaining <= 0 || adversaryDeckRemaining <= 0;
}

/** The result of the confirmed match: the side with the most VP wins (AC4). */
export interface ConfirmedMatchOutcome {
  /** The winner (`'player'` on a tie — a tie is a player win). */
  readonly winner: BoardSide;
  /** Whether the VP totals were exactly equal. */
  readonly tie: boolean;
  readonly playerVp: number;
  readonly adversaryVp: number;
}

/**
 * The confirmed **match outcome** (AC4): most VP wins; **a tie is a player
 * win** (mirrors the retired VP-race tie rule).
 */
export function evaluateConfirmedMatchOutcome(
  playerVp: number,
  adversaryVp: number,
): ConfirmedMatchOutcome {
  const tie = playerVp === adversaryVp;
  return {
    winner: tie || playerVp > adversaryVp ? 'player' : 'adversary',
    tie,
    playerVp,
    adversaryVp,
  };
}
