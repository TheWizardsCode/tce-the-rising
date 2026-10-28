/**
 * 1916: The Rising — balance invariants and the strength solver contract.
 *
 * Pure, renderer-free and side-effect-free: no filesystem, no dates, no
 * randomness and no global state. The API pinned here is the contract that
 * `tests/the-rising/TheRisingBalance.test.ts` (RISE-0MVPZ2Z3N009BUPZ) encodes;
 * the ranked-priority solver itself lands in the solver slice
 * (RISE-0MVPZ31UJ000BC33). Until then every entry point throws
 * {@link BalanceNotImplementedError}, so the contract tests fail for the
 * documented "not implemented" reason rather than accidentally passing.
 *
 * ## Ranked balance priorities (highest first)
 *
 * 1. `deck-totals` — the spirit deck and the adversary deck total exactly
 *    `targetTotal` points each ({@link DEFAULT_TARGET_TOTAL}, Q4 option b).
 * 2. `bell-curve` — per era chapter **and per side** the strength counts are
 *    bell-shaped: the mid strength is the unique mode and the extremes are
 *    within one card of each other (see {@link isBellCurve}).
 * 3. `gender-tilt` — women's mean strength minus men's mean strength lies in
 *    `(0, 0.5]` across all cards of both decks (Q5 option a).
 * 4. `change-direction` — every increase lands on a female card and every
 *    decrease lands on a male card, relative to the baseline strengths.
 * 5. `minimal-change` — fewest cards changed, then the smallest total
 *    absolute deviation; a fully balanced input is returned unchanged.
 *
 * ## Invariant detail keys
 *
 * {@link BalanceInvariantResult.detail} carries the numbers a UI or CLI needs:
 *
 * - `deck-totals`: `spirit`, `adversary`, `target` (strength points).
 * - `bell-curve`: `eras` — a comma-separated list of offending
 *   `eraId:side` entries (empty when the invariant passes).
 * - `gender-tilt`: `femaleMean`, `maleMean`, `delta` (`femaleMean - maleMean`).
 * - `change-direction`: `violations` (count of mis-directed changes).
 * - `minimal-change`: `changedCards`, `totalDeviation`.
 *
 * ## Bell-curve consequence
 *
 * A pack of `n` cards that satisfies the predicate has points
 * `count1 + 2 * count2 + 3 * count3 = 2n + (count3 - count1)`, i.e. `2n + d`
 * with `d` in `-1..+1`. A side of 66 cards therefore totals `132 + sum(d)`,
 * so the 136-point target needs `sum(d) = 4`: the search space is the
 * per-pack `(count1, count2, count3)` choice plus the within-pack
 * card-to-value assignment.
 *
 * @module TheRisingBalance
 */

/** Target strength total for each deck (Q4 option b: 136 spirits / 136 adversaries). */
export const DEFAULT_TARGET_TOTAL = 136;

/** A balance strength: the integer face-off value shared by both decks (1–3). */
export type BalanceStrength = 1 | 2 | 3;

/** Which deck a card belongs to. */
export type BalanceSide = 'spirit' | 'adversary';

/** The authored gender classification used by the tilt rule. */
export type BalanceGender = 'female' | 'male';

/**
 * One era chapter of the balance problem: the era id plus the card ids on each
 * side. Membership (not a per-card field) determines a card's side.
 */
export interface BalanceEra {
  /** Stable era id (matches `Era.id` in `TheRisingContent`). */
  readonly id: string;
  /** The spirit card ids in this era chapter. */
  readonly spiritIds: readonly string[];
  /** The adversary card ids in this era chapter. */
  readonly adversaryIds: readonly string[];
}

/** The complete input shared by {@link checkBalance} and {@link solveBalance}. */
export interface BalanceInput {
  /** Assigned strength for every card of both decks, keyed by card id. */
  readonly strengths: Readonly<Record<string, BalanceStrength>>;
  /** Authored gender for every card of both decks, keyed by card id. */
  readonly genders: Readonly<Record<string, BalanceGender>>;
  /** The era chapters, oldest first, with their per-side card ids. */
  readonly eras: readonly BalanceEra[];
  /**
   * Target strength total for each deck. Optional; omitted means
   * {@link DEFAULT_TARGET_TOTAL} (136), so a silent change to the default is a
   * contract break.
   */
  readonly targetTotal?: number;
  /**
   * Baseline strengths the change-direction and minimal-change invariants are
   * measured against. Optional; omitted means `strengths` itself, i.e. no
   * change.
   */
  readonly baselineStrengths?: Readonly<Record<string, BalanceStrength>>;
}

/** The rank of a balance invariant, highest priority first. */
export type BalanceInvariantId =
  | 'deck-totals'
  | 'bell-curve'
  | 'gender-tilt'
  | 'change-direction'
  | 'minimal-change';

/** Free-form numeric or textual supporting detail for one invariant check. */
export type BalanceInvariantDetail = Readonly<Record<string, number | string>>;

/** The pass/fail result of a single ranked invariant. */
export interface BalanceInvariantResult {
  /** The invariant's priority rank. */
  readonly id: BalanceInvariantId;
  /** Whether the invariant holds for this input. */
  readonly passed: boolean;
  /** Human-readable explanation; always populated when `passed` is false. */
  readonly reason: string;
  /** Supporting numbers/text (totals, means, offending era ids, …). */
  readonly detail: BalanceInvariantDetail;
}

/** How far an assignment moved from its baseline. */
export interface BalanceChangeSummary {
  /** Number of cards whose strength differs from the baseline. */
  readonly changedCards: number;
  /** Sum of `|assigned - baseline|` across every card. */
  readonly totalDeviation: number;
}

/** The full invariant report for one assignment. */
export interface BalanceReport {
  /** `true` only when every ranked invariant passes. */
  readonly ok: boolean;
  /** One entry per ranked invariant, in priority order. */
  readonly checks: readonly BalanceInvariantResult[];
  /** Strength total per deck. */
  readonly totals: Readonly<Record<BalanceSide, number>>;
  /** Change metrics relative to the baseline. */
  readonly changes: BalanceChangeSummary;
}

/** A complete, invariant-satisfying assignment. */
export interface BalanceSolved {
  readonly feasible: true;
  /** The solved strength for every card of both decks. */
  readonly strengths: Readonly<Record<string, BalanceStrength>>;
  /** Change metrics relative to the input strengths. */
  readonly changes: BalanceChangeSummary;
  /** {@link checkBalance} over the solved assignment (all invariants pass). */
  readonly report: BalanceReport;
}

/** A structured infeasibility report naming the first unsatisfiable rank. */
export interface BalanceInfeasible {
  readonly feasible: false;
  /** The highest-priority invariant the input cannot satisfy. */
  readonly rank: BalanceInvariantId;
  /** Human-readable explanation of why that rank is unsatisfiable. */
  readonly reason: string;
}

/** The solver result: an assignment or a structured infeasibility report. */
export type BalanceSolveResult = BalanceSolved | BalanceInfeasible;

/** Thrown by the contract stub until the solver slice lands. */
export class BalanceNotImplementedError extends Error {
  constructor(fn: string) {
    super(
      `${fn} is not implemented yet: the contract is pinned by ` +
        'tests/the-rising/TheRisingBalance.test.ts and lands in RISE-0MVPZ31UJ000BC33',
    );
    this.name = 'BalanceNotImplementedError';
  }
}

/**
 * Whether three strength counts form a bell curve.
 *
 * The predicate is deliberately strict about the peak: the mid strength must
 * be the *unique* mode, so a flat `(3, 3, 3)` is rejected rather than being
 * mistaken for a bell (the contract test requires it to fail). The extremes
 * must be within one card of each other, so the distribution stays
 * symmetric-ish instead of piling one tail.
 *
 * @param counts `[count1, count2, count3]` — how many cards carry each strength.
 * @returns `true` when the counts are bell-shaped.
 */
export function isBellCurve(
  _counts: readonly [count1: number, count2: number, count3: number],
): boolean {
  throw new BalanceNotImplementedError('isBellCurve');
}

/**
 * Check every ranked balance invariant for an assignment.
 *
 * @param _input The assignment (plus genders, era membership and optional
 *   target/baseline) to check.
 * @returns The per-invariant report, in priority order.
 */
export function checkBalance(_input: BalanceInput): BalanceReport {
  throw new BalanceNotImplementedError('checkBalance');
}

/**
 * Compute a strength assignment satisfying the ranked invariants, or report
 * the first unsatisfiable rank.
 *
 * Deterministic: identical input always yields an identical result.
 *
 * @param _input The authored strengths, genders, era membership and optional
 *   target/baseline.
 * @returns A complete assignment, or `{ feasible: false, rank, reason }`.
 */
export function solveBalance(_input: BalanceInput): BalanceSolveResult {
  throw new BalanceNotImplementedError('solveBalance');
}
