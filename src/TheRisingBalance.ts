/**
 * 1916: The Rising — balance invariants and the strength solver contract.
 *
 * Pure, renderer-free and side-effect-free: no filesystem, no dates, no
 * randomness and no global state. The API pinned here is the contract that
 * `tests/the-rising/TheRisingBalance.test.ts` (RISE-0MVPZ2Z3N009BUPZ) encodes.
 *
 * ## Ranked balance priorities (highest first)
 *
 * Ranks 1–4 are **hard feasibility gates**; ranks 5–6 are **optimisation
 * objectives** applied lexicographically after them.
 *
 * 1. `deck-totals` — the spirit deck and the adversary deck total exactly
 *    `targetTotal` points each ({@link DEFAULT_TARGET_TOTAL}, Q4 option b).
 * 2. `bell-curve` — per era chapter **and per side** the strength counts are
 *    bell-shaped: the mid strength is the unique mode and the extremes are
 *    within one card of each other (see {@link isBellCurve}).
 * 3. `gender-tilt` — women's mean strength minus men's mean strength lies in
 *    `(0, 0.5]` across all cards of both decks (Q5 option a).
 * 4. `era-parity` — per era chapter the Spirit point total and the Adversary
 *    point total differ by at most {@link ERA_PARITY_THRESHOLD} (1) point, so
 *    no chapter becomes a one-sided fight while the deck totals stay equal.
 *    This is a guard: the committed data already satisfies it.
 * 5. `change-direction` — minimise direction violations: an increase should
 *    land on a female card and a decrease on a male card, relative to the
 *    input strengths. This is a soft objective because the authored decks
 *    contain all-male or all-female chapters that must gain or lose a point
 *    to become bell-shaped; a hard per-card rule would make the shipped data
 *    unsatisfiable.
 * 6. `minimal-change` — fewest cards changed, then the smallest total
 *    absolute deviation; a fully balanced input is returned unchanged.
 *
 * The solver therefore returns the least-violating assignment satisfying
 * ranks 1–3, and only then minimises changes and deviation. `era-parity`
 * (rank 4) is enforced by the checker and by the solver's post-solve
 * validation, but it is deliberately **not** part of the search's cost
 * function yet (checker gate first, solver priority second). An infeasibility
 * result names the first hard rank that cannot be met, and a post-solve
 * `era-parity` failure is surfaced as a producer decision.
 *
 * ## Invariant detail keys
 *
 * {@link BalanceInvariantResult.detail} carries the numbers a UI or CLI needs:
 *
 * - `deck-totals`: `spirit`, `adversary`, `target` (strength points).
 * - `bell-curve`: `eras` — a comma-separated list of offending
 *   `eraId:side` entries (empty when the invariant passes).
 * - `gender-tilt`: `femaleMean`, `maleMean`, `delta` (`femaleMean - maleMean`).
 * - `era-parity`: `threshold`, `deltas` (every `eraId:delta`), `eras` — the
 *   offending `eraId:delta` entries (empty when the invariant passes) — and
 *   `maxAbsDelta`.
 * - `change-direction`: `violations` (count of mis-directed changes).
 * - `minimal-change`: `changedCards`, `totalDeviation`.
 *
 * ## Bell-curve consequence
 *
 * A pack of `n` cards that satisfies the predicate has points
 * `count1 + 2 * count2 + 3 * count3 = 2n + (count3 - count1)`, i.e.
 * `2n + d` with `d` in `-1..+1`. A side of 66 cards therefore totals
 * `132 + sum(d)`, so the 136-point target needs `sum(d) = 4`: the search space
 * is the per-pack `(count1, count2, count3)` choice plus the within-pack
 * card-to-value assignment.
 *
 * The solver searches that space deterministically: per era chapter and side
 * it enumerates every bell-shaped count triple for each achievable female
 * strength sum with minimum (direction violations, changed cards, deviation)
 * cost, then combines the chapters per deck to hit the target total and the
 * gender tilt. A stage-by-stage feasibility probe attributes an infeasibility
 * to the first hard rank that cannot be met.
 *
 * @module TheRisingBalance
 */

/**
 * The shipped deck size the {@link DEFAULT_TARGET_TOTAL} is calibrated for:
 * 66 spirits and 66 adversaries. The 136 / 66 ratio (≈2.06 points per card)
 * is the authored strength density; {@link targetTotalForDeckSize} scales it
 * to a deck of any size, so a 67-card deck targets 138 and adding one
 * strength-2 pair leaves the equal-total invariants green.
 */
export const SHIPPED_DECK_SIZE = 66;

/** Target strength total for each deck (Q4 option b: 136 spirits / 136 adversaries). */
export const DEFAULT_TARGET_TOTAL = 136;

/**
 * The maximum permitted absolute difference between one era chapter's Spirit
 * strength points and its Adversary strength points (`era-parity`, hard).
 *
 * The shipped data sits at `|delta| <= 1` for every chapter, so this is a
 * guard against a future strength edit tilting one chapter while the deck
 * totals stay equal — not a rebalancing target.
 */
export const ERA_PARITY_THRESHOLD = 1;

/**
 * The default strength target for a deck of the given per-side size,
 * preserving the shipped 136-point / 66-card ratio: a 66-card deck targets
 * 136 and a 67-card deck targets `Math.round(67 * 136 / 66) = 138`.
 *
 * @param deckSize Cards per side (spirits on one side, adversaries on the
 *   other; the shipped decks pair 1:1).
 * @returns The deck-totals target for that deck size, rounded to an integer.
 */
export function targetTotalForDeckSize(deckSize: number): number {
  return Math.round((deckSize * DEFAULT_TARGET_TOTAL) / SHIPPED_DECK_SIZE);
}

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
   * {@link DEFAULT_TARGET_TOTAL} (the shipped 66-card target, 136), so a
   * silent change to the default is a contract break.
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
  | 'era-parity'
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
  /**
   * {@link checkBalance} over the solved assignment (all invariants pass).
   * The report's baseline is the solved assignment itself, so the
   * `minimal-change` check records that the solve is stable; the search itself
   * proves the assignment is the least-change one relative to the input.
   */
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

const STRENGTHS: readonly BalanceStrength[] = [1, 2, 3];

/** A card as the balance algorithms see it. */
interface BalanceCard {
  readonly id: string;
  readonly side: BalanceSide;
  readonly eraId: string;
  readonly strength: BalanceStrength;
  readonly gender: BalanceGender;
}

/** One era chapter restricted to a single deck. */
interface EraSide {
  readonly eraId: string;
  readonly side: BalanceSide;
  readonly cards: readonly BalanceCard[];
}

/** The flattened input, validated and grouped for the algorithms. */
interface BalanceLayout {
  readonly cards: readonly BalanceCard[];
  readonly eraSides: readonly EraSide[];
}

/**
 * A lexicographic cost: direction-rule violations first (rank 4), then changed
 * cards and total deviation (rank 5).
 */
interface Cost {
  readonly violations: number;
  readonly changed: number;
  readonly deviation: number;
}

/** One bell-shaped assignment choice for a single era chapter and side. */
interface EraOption extends Cost {
  /** `count3 - count1`, so the chapter contributes `2n + d` points. */
  readonly d: number;
  /** Strength points carried by the female cards of this chapter/side. */
  readonly fs: number;
  /** The bell-shaped `[count1, count2, count3]` this option realises. */
  readonly counts: readonly [number, number, number];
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
  counts: readonly [count1: number, count2: number, count3: number],
): boolean {
  const [count1, count2, count3] = counts;
  if (counts.some((count) => !Number.isInteger(count) || count < 0)) {
    return false;
  }
  return count2 > count1 && count2 > count3 && Math.abs(count1 - count3) <= 1;
}

/**
 * Check every ranked balance invariant for an assignment.
 *
 * @param input The assignment (plus genders, era membership and optional
 *   target/baseline) to check.
 * @returns The per-invariant report, in priority order.
 */
export function checkBalance(input: BalanceInput): BalanceReport {
  const layout = collectLayout(input);
  const target = input.targetTotal ?? DEFAULT_TARGET_TOTAL;
  const baseline = input.baselineStrengths ?? input.strengths;
  const totals = computeTotals(layout, input.strengths);
  const changes = computeChanges(layout, baseline, input.strengths);

  const checks: BalanceInvariantResult[] = [
    checkDeckTotals(totals, target),
    checkBellCurve(layout, input.strengths),
    checkGenderTilt(layout, input.strengths),
    checkEraParity(layout, input.strengths),
    checkChangeDirection(layout, baseline, input.strengths),
    checkMinimalChange(changes),
  ];

  return {
    ok: checks.every((check) => check.passed),
    checks,
    totals,
    changes,
  };
}

/**
 * Compute a strength assignment satisfying the ranked invariants, or report
 * the first unsatisfiable rank.
 *
 * Deterministic: identical input always yields an identical result.
 *
 * @param input The authored strengths, genders, era membership and optional
 *   target/baseline.
 * @returns A complete assignment, or `{ feasible: false, rank, reason }`.
 */
export function solveBalance(input: BalanceInput): BalanceSolveResult {
  const layout = collectLayout(input);
  const target = input.targetTotal ?? DEFAULT_TARGET_TOTAL;
  const spiritEras = layout.eraSides.filter((era) => era.side === 'spirit');
  const adversaryEras = layout.eraSides.filter((era) => era.side === 'adversary');
  const spiritCards = countCards(spiritEras);
  const adversaryCards = countCards(adversaryEras);
  const requiredSpiritD = target - 2 * spiritCards;
  const requiredAdversaryD = target - 2 * adversaryCards;

  // Rank 2 (bell-curve) feasibility is a precondition for the count-space
  // search; every non-empty pack has a bell-shaped triple, so this is a guard
  // rather than an expected outcome.
  for (const eraSide of layout.eraSides) {
    if (eraSide.cards.length > 0 && bellTriples(eraSide.cards.length).length === 0) {
      return infeasible(
        'bell-curve',
        `Era "${eraSide.eraId}" has no bell-shaped ${eraSide.side} distribution.`,
      );
    }
  }

  // Rank 1 (deck totals): can the per-chapter d values sum to the target?
  if (!Number.isInteger(requiredSpiritD) || !Number.isInteger(requiredAdversaryD)) {
    return infeasible(
      'deck-totals',
      `The target of ${target} points per deck is not an integer strength total.`,
    );
  }
  const spiritDSums = reachableD(spiritEras);
  const adversaryDSums = reachableD(adversaryEras);
  if (!spiritDSums.has(requiredSpiritD) || !adversaryDSums.has(requiredAdversaryD)) {
    return infeasible(
      'deck-totals',
      `Cannot reach ${target} points per deck: bell-shaped packs total 2n + d ` +
        `(d in -1..+1), so the spirit side needs sum(d) = ${requiredSpiritD} ` +
        `(reachable: ${formatNumbers(spiritDSums)}) and the adversary side needs ` +
        `sum(d) = ${requiredAdversaryD} (reachable: ${formatNumbers(adversaryDSums)}).`,
    );
  }

  // Rank 3 (gender tilt): is the required female strength sum reachable when
  // only the totals and bell curves are enforced?
  const femaleCount = layout.cards.filter((card) => card.gender === 'female').length;
  const maleCount = layout.cards.length - femaleCount;
  if (femaleCount === 0 || maleCount === 0) {
    return infeasible(
      'gender-tilt',
      femaleCount === 0
        ? 'The gender tilt cannot be positive: no card is classified female.'
        : 'The gender tilt cannot be positive: no card is classified male.',
    );
  }
  const tiltBounds = genderTiltBounds(target, femaleCount, maleCount);
  if (tiltBounds.minSf > tiltBounds.maxSf) {
    return infeasible(
      'gender-tilt',
      `No assignment can put the women's mean within (0, 0.5] of the men's mean ` +
        `for ${femaleCount} female and ${maleCount} male cards at ${target} points per deck.`,
    );
  }
  const spiritFemaleSums = reachableFemaleSums(spiritEras, requiredSpiritD);
  const adversaryFemaleSums = reachableFemaleSums(adversaryEras, requiredAdversaryD);
  if (
    !hasReachableTilt(
      spiritFemaleSums,
      adversaryFemaleSums,
      tiltBounds.minSf,
      tiltBounds.maxSf,
    )
  ) {
    return infeasible(
      'gender-tilt',
      `No assignment of the bell-shaped chapters can place the women's strength ` +
        `total in ${tiltBounds.minSf}..${tiltBounds.maxSf} (0 < women's mean - men's mean <= 0.5).`,
    );
  }

  // Ranks 5–6 (soft objectives): the full search minimises direction
  // violations first, then changed cards and deviation. Violations are
  // unavoidable where an all-male/all-female chapter must move against the
  // direction rule to become bell-shaped.
  const spiritStates = solveSide(spiritEras, requiredSpiritD);
  const adversaryStates = solveSide(adversaryEras, requiredAdversaryD);
  if (spiritStates.size === 0 || adversaryStates.size === 0) {
    return infeasible(
      'change-direction',
      'The mandatory deck-totals, bell-curve and gender-tilt ranks are met, ' +
        'but the internal search found no assignable chapter combination.',
    );
  }

  const chosen = chooseCombined(
    spiritStates,
    adversaryStates,
    tiltBounds.minSf,
    tiltBounds.maxSf,
  );
  if (!chosen) {
    return infeasible(
      'change-direction',
      'The mandatory deck-totals, bell-curve and gender-tilt ranks are met, ' +
        'but the internal search found no assignable chapter combination.',
    );
  }

  // The contract keys strengths by card id and every id names exactly one
  // card (cross-deck collisions are rejected as content), so each deck's card
  // writes its own entry; the report below re-checks the solved record before
  // the solver claims success.
  const solved: Record<string, BalanceStrength> = { ...input.strengths };
  applyPicks(solved, spiritEras, collectPicks(chosen.spirit, spiritEras.length));
  applyPicks(
    solved,
    adversaryEras,
    collectPicks(chosen.adversary, adversaryEras.length),
  );

  const changes = computeChanges(layout, input.strengths, solved);
  const report = checkBalance({
    ...input,
    strengths: solved,
    // The solved assignment is checked against itself as the baseline so the
    // report proves the invariants of the result; the solver search already
    // established that it is the least-violating, least-change assignment.
    baselineStrengths: solved,
  });
  if (!report.ok) {
    const unmet = report.checks.find((check) => !check.passed);
    if (unmet?.id === 'era-parity') {
      return infeasible(
        'era-parity',
        'The solver does not yet include per-era parity in its search, and its ' +
          'least-change assignment leaves an era outside the ' +
          `${ERA_PARITY_THRESHOLD}-point band: ${unmet.reason} ` +
          'A parity-preserving rebalance is a producer decision.',
      );
    }
    return infeasible(
      unmet?.id ?? 'bell-curve',
      'The solved assignment is not valid for the supplied card ids (an id ' +
        'shared by more than one card collapses to one strength): ' +
        (unmet?.reason ?? 'unknown invariant failure'),
    );
  }

  return {
    feasible: true,
    strengths: solved,
    changes,
    report,
  };
}

/** A state while assigning the cards of one era chapter/side. */
interface DirectionState extends Cost {
  readonly u1: number;
  readonly u2: number;
  readonly fs: number;
}

/**
 * Enumerate the minimum-cost bell-shaped option for every `(d, femaleSum)`
 * pair of one era chapter/side.
 *
 * The change-direction rule is a rank-4 objective, not a hard filter: the
 * authored decks contain all-male chapters that must gain a point to become
 * bell-shaped, so a hard per-card rule would make the shipped data
 * unsatisfiable. Violations are therefore counted and minimised first.
 */
function buildOptions(cards: readonly BalanceCard[]): EraOption[] {
  const size = cards.length;
  if (size === 0) {
    return [];
  }

  let layer = new Map<string, DirectionState>();
  layer.set('0|0|0', {
    u1: 0,
    u2: 0,
    fs: 0,
    violations: 0,
    changed: 0,
    deviation: 0,
  });

  cards.forEach((card) => {
    const next = new Map<string, DirectionState>();
    for (const state of layer.values()) {
      for (const value of STRENGTHS) {
        const u1 = state.u1 + (value === 1 ? 1 : 0);
        const u2 = state.u2 + (value === 2 ? 1 : 0);
        const fs = state.fs + (card.gender === 'female' ? value : 0);
        const candidate: DirectionState = {
          u1,
          u2,
          fs,
          violations:
            state.violations + (isDirectionAllowed(card, value) ? 0 : 1),
          changed: state.changed + (value === card.strength ? 0 : 1),
          deviation: state.deviation + Math.abs(value - card.strength),
        };
        const key = `${u1}|${u2}|${fs}`;
        if (!isBetter(candidate, next.get(key))) {
          continue;
        }
        next.set(key, candidate);
      }
    }
    layer = next;
  });

  const options = new Map<string, EraOption>();
  for (const state of layer.values()) {
    const u3 = size - state.u1 - state.u2;
    if (u3 < 0) {
      continue;
    }
    const counts: readonly [number, number, number] = [state.u1, state.u2, u3];
    if (!isBellCurve(counts)) {
      continue;
    }
    const d = u3 - state.u1;
    const key = `${d}|${state.fs}`;
    const candidate: EraOption = {
      d,
      fs: state.fs,
      counts,
      violations: state.violations,
      changed: state.changed,
      deviation: state.deviation,
    };
    if (!isBetter(candidate, options.get(key))) {
      continue;
    }
    options.set(key, candidate);
  }

  return [...options.values()].sort((left, right) => left.d - right.d || left.fs - right.fs);
}

/** A chosen path through the per-chapter options of one deck. */
interface SideState extends Cost {
  readonly d: number;
  readonly fs: number;
  readonly option: EraOption | null;
  readonly prev: SideState | null;
}

/**
 * Combine the per-chapter options of one deck into a map from female strength
 * sum to the cheapest assignment that hits both `requiredD` and that sum.
 */
function solveSide(
  eras: readonly EraSide[],
  requiredD: number,
): Map<number, SideState> {
  let states = new Map<string, SideState>();
  states.set('0|0', {
    d: 0,
    fs: 0,
    violations: 0,
    changed: 0,
    deviation: 0,
    option: null,
    prev: null,
  });

  for (const era of eras) {
    const options = buildOptions(era.cards);
    if (options.length === 0) {
      return new Map();
    }
    const next = new Map<string, SideState>();
    for (const state of states.values()) {
      for (const option of options) {
        const candidate: SideState = {
          d: state.d + option.d,
          fs: state.fs + option.fs,
          violations: state.violations + option.violations,
          changed: state.changed + option.changed,
          deviation: state.deviation + option.deviation,
          option,
          prev: state,
        };
        const key = `${candidate.d}|${candidate.fs}`;
        if (!isBetter(candidate, next.get(key))) {
          continue;
        }
        next.set(key, candidate);
      }
    }
    states = next;
  }

  const best = new Map<number, SideState>();
  for (const state of states.values()) {
    if (state.d !== requiredD) {
      continue;
    }
    if (!isBetter(state, best.get(state.fs))) {
      continue;
    }
    best.set(state.fs, state);
  }
  return best;
}

/** Walk a `SideState` chain back to the per-chapter options. */
function collectPicks(state: SideState, length: number): EraOption[] {
  const picks: EraOption[] = [];
  let current: SideState | null = state;
  while (current?.option) {
    picks.push(current.option);
    current = current.prev;
  }
  picks.reverse();
  if (picks.length !== length) {
    throw new Error(
      `internal balance error: expected ${length} era option(s), got ${picks.length}`,
    );
  }
  return picks;
}

/** Write each era's chosen assignment into the result record. */
function applyPicks(
  strengths: Record<string, BalanceStrength>,
  eras: readonly EraSide[],
  picks: readonly EraOption[],
): void {
  eras.forEach((era, index) => {
    const option = picks[index];
    const values = assignEraSide(
      era.cards,
      option.counts,
      option.fs,
      option.violations,
    );
    era.cards.forEach((card, cardIndex) => {
      strengths[card.id] = values[cardIndex];
    });
  });
}

/** A state while reconstructing the exact assignment of one era chapter/side. */
interface AssignState extends Cost {
  readonly u1: number;
  readonly u2: number;
  readonly fs: number;
  readonly prev: AssignState | null;
  readonly value: BalanceStrength;
}

/**
 * Reconstruct the minimum-cost assignment of one era chapter/side for an exact
 * bell-shaped count triple, female strength sum and direction-violation count.
 */
function assignEraSide(
  cards: readonly BalanceCard[],
  counts: readonly [number, number, number],
  targetFs: number,
  targetViolations: number,
): BalanceStrength[] {
  const [count1, count2, count3] = counts;
  let layer = new Map<string, AssignState>();
  layer.set('0|0|0|0', {
    u1: 0,
    u2: 0,
    fs: 0,
    violations: 0,
    changed: 0,
    deviation: 0,
    prev: null,
    value: 1,
  });

  cards.forEach((card, index) => {
    const next = new Map<string, AssignState>();
    for (const state of layer.values()) {
      for (const value of STRENGTHS) {
        const u1 = state.u1 + (value === 1 ? 1 : 0);
        const u2 = state.u2 + (value === 2 ? 1 : 0);
        const u3 = index + 1 - u1 - u2;
        if (u1 > count1 || u2 > count2 || u3 > count3 || u3 < 0) {
          continue;
        }
        const fs = state.fs + (card.gender === 'female' ? value : 0);
        if (fs > targetFs) {
          continue;
        }
        const violations =
          state.violations + (isDirectionAllowed(card, value) ? 0 : 1);
        if (violations > targetViolations) {
          continue;
        }
        const candidate: AssignState = {
          u1,
          u2,
          fs,
          violations,
          changed: state.changed + (value === card.strength ? 0 : 1),
          deviation: state.deviation + Math.abs(value - card.strength),
          prev: state,
          value,
        };
        const nextKey = `${u1}|${u2}|${fs}|${violations}`;
        if (!isBetter(candidate, next.get(nextKey))) {
          continue;
        }
        next.set(nextKey, candidate);
      }
    }
    layer = next;
  });

  const finalState = layer.get(
    `${count1}|${count2}|${targetFs}|${targetViolations}`,
  );
  if (!finalState) {
    throw new Error(
      'internal balance error: the chosen era option has no reconstructable assignment',
    );
  }

  const values = new Array<BalanceStrength>(cards.length);
  let current: AssignState | null = finalState;
  for (let index = cards.length - 1; index >= 0; index -= 1) {
    if (!current) {
      throw new Error('internal balance error: incomplete assignment reconstruction');
    }
    values[index] = current.value;
    current = current.prev;
  }
  return values;
}

/**
 * Can this card move from its baseline strength to `value` under the
 * change-direction rule? Increases must land on female cards, decreases on
 * male cards.
 */
function isDirectionAllowed(card: BalanceCard, value: BalanceStrength): boolean {
  if (value > card.strength) {
    return card.gender === 'female';
  }
  if (value < card.strength) {
    return card.gender === 'male';
  }
  return true;
}

/** The set of sums `sum(d)` reachable from bell-shaped packs of these sizes. */
function reachableD(eras: readonly EraSide[]): Set<number> {
  let sums = new Set<number>([0]);
  for (const era of eras) {
    const allowed =
      era.cards.length === 0
        ? [0]
        : [...new Set(bellTriples(era.cards.length).map(([c1, , c3]) => c3 - c1))];
    const next = new Set<number>();
    for (const sum of sums) {
      for (const d of allowed) {
        next.add(sum + d);
      }
    }
    sums = next;
  }
  return sums;
}

/** The set of female strength sums reachable with `requiredD` and no direction rule. */
function reachableFemaleSums(
  eras: readonly EraSide[],
  requiredD: number,
): Set<number> {
  let states = new Map<number, Set<number>>();
  states.set(0, new Set<number>([0]));

  for (const era of eras) {
    const options = eraFemaleSumOptions(era);
    if (options.length === 0) {
      return new Set();
    }
    const next = new Map<number, Set<number>>();
    for (const [dSum, fsSet] of states) {
      for (const option of options) {
        const nextD = dSum + option.d;
        let target = next.get(nextD);
        if (!target) {
          target = new Set<number>();
          next.set(nextD, target);
        }
        for (const fs of fsSet) {
          for (const add of option.values) {
            target.add(fs + add);
          }
        }
      }
    }
    states = next;
  }

  return states.get(requiredD) ?? new Set();
}

/** Every female strength sum a bell-shaped pack can carry, per `d` value. */
function eraFemaleSumOptions(era: EraSide): { d: number; values: Set<number> }[] {
  const size = era.cards.length;
  if (size === 0) {
    return [{ d: 0, values: new Set([0]) }];
  }
  const femaleCards = era.cards.filter((card) => card.gender === 'female').length;
  const byD = new Map<number, Set<number>>();

  for (const [count1, count2, count3] of bellTriples(size)) {
    const d = count3 - count1;
    const maximum = femaleSumExtreme(femaleCards, count1, count2, count3, 'max');
    const minimum = femaleSumExtreme(femaleCards, count1, count2, count3, 'min');
    let values = byD.get(d);
    if (!values) {
      values = new Set<number>();
      byD.set(d, values);
    }
    for (let fs = minimum; fs <= maximum; fs += 1) {
      values.add(fs);
    }
  }

  return [...byD.entries()].map(([d, values]) => ({ d, values }));
}

/**
 * The smallest/largest strength total `femaleCards` female cards can carry
 * when the pack must use `count1`/`count2`/`count3` cards at each strength.
 */
function femaleSumExtreme(
  femaleCards: number,
  count1: number,
  count2: number,
  count3: number,
  extreme: 'min' | 'max',
): number {
  if (extreme === 'max') {
    const threes = Math.min(femaleCards, count3);
    const twos = Math.min(femaleCards - threes, count2);
    const ones = femaleCards - threes - twos;
    return 3 * threes + 2 * twos + ones;
  }
  const ones = Math.min(femaleCards, count1);
  const twos = Math.min(femaleCards - ones, count2);
  const threes = femaleCards - ones - twos;
  return ones + 2 * twos + 3 * threes;
}

/** Is some pair of per-deck female sums inside the inclusive tilt bounds? */
function hasReachableTilt(
  spiritSums: ReadonlySet<number>,
  adversarySums: ReadonlySet<number>,
  minSf: number,
  maxSf: number,
): boolean {
  for (const spirit of spiritSums) {
    for (const adversary of adversarySums) {
      const total = spirit + adversary;
      if (total >= minSf && total <= maxSf) {
        return true;
      }
    }
  }
  return false;
}

/** The inclusive female strength-sum bounds implied by `0 < delta <= 0.5`. */
function genderTiltBounds(
  target: number,
  femaleCount: number,
  maleCount: number,
): { minSf: number; maxSf: number } {
  const totalCards = femaleCount + maleCount;
  // delta > 0  <=>  sf * totalCards > 2 * target * femaleCount
  const minSf = Math.floor((2 * target * femaleCount) / totalCards) + 1;
  // delta <= 0.5  <=>  sf * totalCards <= 2 * target * femaleCount + (femaleCount * maleCount) / 2
  const maxSf = Math.floor(
    (4 * target * femaleCount + femaleCount * maleCount) / (2 * totalCards),
  );
  return { minSf, maxSf };
}

/** Pick the cheapest combination of the two decks whose tilt lands in bounds. */
function chooseCombined(
  spiritStates: ReadonlyMap<number, SideState>,
  adversaryStates: ReadonlyMap<number, SideState>,
  minSf: number,
  maxSf: number,
): { spirit: SideState; adversary: SideState } | null {
  const spiritEntries = [...spiritStates.entries()].sort(([a], [b]) => a - b);
  const adversaryEntries = [...adversaryStates.entries()].sort(([a], [b]) => a - b);

  let best: { spirit: SideState; adversary: SideState } | null = null;
  let bestCost: Cost | null = null;

  for (const [spiritFs, spirit] of spiritEntries) {
    for (const [adversaryFs, adversary] of adversaryEntries) {
      const total = spiritFs + adversaryFs;
      if (total < minSf || total > maxSf) {
        continue;
      }
      const candidate: Cost = {
        violations: spirit.violations + adversary.violations,
        changed: spirit.changed + adversary.changed,
        deviation: spirit.deviation + adversary.deviation,
      };
      if (!isBetter(candidate, bestCost)) {
        continue;
      }
      best = { spirit, adversary };
      bestCost = candidate;
    }
  }

  return best;
}

/** All bell-shaped `[count1, count2, count3]` triples of a pack of `size` cards. */
function bellTriples(size: number): [number, number, number][] {
  const triples: [number, number, number][] = [];
  for (let count1 = 0; count1 <= size; count1 += 1) {
    for (let count2 = 0; count1 + count2 <= size; count2 += 1) {
      const count3 = size - count1 - count2;
      const counts: [number, number, number] = [count1, count2, count3];
      if (isBellCurve(counts)) {
        triples.push(counts);
      }
    }
  }
  return triples;
}

/** Validate and flatten the input into cards grouped by era chapter and side. */
function collectLayout(input: BalanceInput): BalanceLayout {
  const cards: BalanceCard[] = [];
  const eraSides: EraSide[] = [];

  const addSide = (eraId: string, side: BalanceSide, ids: readonly string[]): void => {
    const sideCards = ids.map((id) => {
      const strength = input.strengths[id];
      if (strength === undefined) {
        throw new Error(`Balance input is missing a strength for card "${id}".`);
      }
      if (strength !== 1 && strength !== 2 && strength !== 3) {
        throw new Error(`Balance input has an invalid strength for card "${id}".`);
      }
      const gender = input.genders[id];
      if (gender !== 'female' && gender !== 'male') {
        throw new Error(`Balance input is missing a gender for card "${id}".`);
      }
      return { id, side, eraId, strength, gender };
    });
    eraSides.push({ eraId, side, cards: sideCards });
    cards.push(...sideCards);
  };

  for (const era of input.eras) {
    addSide(era.id, 'spirit', era.spiritIds);
    addSide(era.id, 'adversary', era.adversaryIds);
  }

  return { cards, eraSides };
}

/** The total strength points of each deck in an assignment. */
function computeTotals(
  layout: BalanceLayout,
  strengths: Readonly<Record<string, BalanceStrength>>,
): Record<BalanceSide, number> {
  const totals: Record<BalanceSide, number> = { spirit: 0, adversary: 0 };
  for (const card of layout.cards) {
    totals[card.side] += strengths[card.id];
  }
  return totals;
}

/** Changed-card count and total absolute deviation from a baseline. */
function computeChanges(
  layout: BalanceLayout,
  baseline: Readonly<Record<string, BalanceStrength>>,
  assigned: Readonly<Record<string, BalanceStrength>>,
): BalanceChangeSummary {
  let changedCards = 0;
  let totalDeviation = 0;
  for (const card of layout.cards) {
    const before = baseline[card.id] ?? assigned[card.id];
    const after = assigned[card.id];
    if (after !== before) {
      changedCards += 1;
      totalDeviation += Math.abs(after - before);
    }
  }
  return { changedCards, totalDeviation };
}

/** Rank 1: both decks must total the target. */
function checkDeckTotals(
  totals: Readonly<Record<BalanceSide, number>>,
  target: number,
): BalanceInvariantResult {
  const passed = totals.spirit === target && totals.adversary === target;
  return {
    id: 'deck-totals',
    passed,
    reason: passed
      ? `Both decks total the ${target}-point target.`
      : `Spirit deck totals ${totals.spirit} and adversary deck ${totals.adversary}; ` +
        `both must equal the target of ${target}.`,
    detail: { spirit: totals.spirit, adversary: totals.adversary, target },
  };
}

/** Rank 2: every era chapter, on each side, must be bell-shaped. */
function checkBellCurve(
  layout: BalanceLayout,
  strengths: Readonly<Record<string, BalanceStrength>>,
): BalanceInvariantResult {
  const offenders: string[] = [];
  for (const era of layout.eraSides) {
    if (era.cards.length === 0) {
      continue;
    }
    const counts: [number, number, number] = [0, 0, 0];
    for (const card of era.cards) {
      counts[strengths[card.id] - 1] += 1;
    }
    if (!isBellCurve(counts)) {
      offenders.push(`${era.eraId}:${era.side}`);
    }
  }
  const passed = offenders.length === 0;
  return {
    id: 'bell-curve',
    passed,
    reason: passed
      ? 'Every era chapter is bell-shaped on both sides.'
      : `Era chapter(s) not bell-shaped on the named side: ${offenders.join(', ')}.`,
    detail: { eras: offenders.join(',') },
  };
}

/** Rank 3: women's mean minus men's mean must lie in `(0, 0.5]`. */
function checkGenderTilt(
  layout: BalanceLayout,
  strengths: Readonly<Record<string, BalanceStrength>>,
): BalanceInvariantResult {
  let femaleSum = 0;
  let femaleCount = 0;
  let maleSum = 0;
  let maleCount = 0;
  for (const card of layout.cards) {
    const strength = strengths[card.id];
    if (card.gender === 'female') {
      femaleSum += strength;
      femaleCount += 1;
    } else {
      maleSum += strength;
      maleCount += 1;
    }
  }

  const femaleMean = femaleCount === 0 ? 0 : femaleSum / femaleCount;
  const maleMean = maleCount === 0 ? 0 : maleSum / maleCount;
  const delta = femaleMean - maleMean;
  // Exact integer comparisons: a floating mean difference of exactly 0.5 may
  // render as 0.5000000000000002 and would otherwise flake the inclusive
  // upper bound. delta > 0  <=>  sf*M > sm*F;  delta <= 0.5  <=>
  // 2*sf*M - 2*sm*F <= F*M.
  const positive =
    femaleCount > 0 && maleCount > 0 && femaleSum * maleCount > maleSum * femaleCount;
  const atMostHalf =
    femaleCount > 0 &&
    maleCount > 0 &&
    2 * femaleSum * maleCount - 2 * maleSum * femaleCount <= femaleCount * maleCount;
  const passed = positive && atMostHalf;

  let reason: string;
  if (femaleCount === 0 || maleCount === 0) {
    reason = 'The gender tilt needs both female and male cards.';
  } else if (passed) {
    reason = `Women average ${femaleMean.toFixed(3)} and men ${maleMean.toFixed(3)} (delta ${delta.toFixed(3)}).`;
  } else {
    reason =
      `Women average ${femaleMean.toFixed(3)} and men ${maleMean.toFixed(3)}; ` +
      `the difference must be greater than 0 and at most 0.5 (got ${delta.toFixed(3)}).`;
  }

  return {
    id: 'gender-tilt',
    passed,
    reason,
    detail: { femaleMean, maleMean, delta },
  };
}

/** Rank 4: every era chapter's Spirit and Adversary point totals stay within one point. */
function checkEraParity(
  layout: BalanceLayout,
  strengths: Readonly<Record<string, BalanceStrength>>,
): BalanceInvariantResult {
  const order: string[] = [];
  const points = new Map<string, { spirit: number; adversary: number }>();

  for (const era of layout.eraSides) {
    let entry = points.get(era.eraId);
    if (entry === undefined) {
      entry = { spirit: 0, adversary: 0 };
      points.set(era.eraId, entry);
      order.push(era.eraId);
    }
    for (const card of era.cards) {
      entry[era.side] += strengths[card.id];
    }
  }

  const deltas: string[] = [];
  const offenders: string[] = [];
  let maxAbsDelta = 0;
  for (const eraId of order) {
    const entry = points.get(eraId)!;
    const delta = entry.spirit - entry.adversary;
    deltas.push(`${eraId}:${delta}`);
    maxAbsDelta = Math.max(maxAbsDelta, Math.abs(delta));
    if (Math.abs(delta) > ERA_PARITY_THRESHOLD) {
      offenders.push(`${eraId}:${delta}`);
    }
  }

  const passed = offenders.length === 0;
  return {
    id: 'era-parity',
    passed,
    reason: passed
      ? `Every era chapter keeps its Spirit and Adversary point totals within ` +
        `${ERA_PARITY_THRESHOLD} point of each other.`
      : `Era chapter(s) whose Spirit-vs-Adversary point difference exceeds ` +
        `${ERA_PARITY_THRESHOLD}: ${offenders.join(', ')}.`,
    detail: {
      threshold: ERA_PARITY_THRESHOLD,
      deltas: deltas.join(','),
      eras: offenders.join(','),
      maxAbsDelta,
    },
  };
}

/** Rank 5: increases must land on female cards, decreases on male cards. */
function checkChangeDirection(
  layout: BalanceLayout,
  baseline: Readonly<Record<string, BalanceStrength>>,
  strengths: Readonly<Record<string, BalanceStrength>>,
): BalanceInvariantResult {
  let violations = 0;
  for (const card of layout.cards) {
    const before = baseline[card.id] ?? strengths[card.id];
    const after = strengths[card.id];
    if (after > before && card.gender !== 'female') {
      violations += 1;
    } else if (after < before && card.gender !== 'male') {
      violations += 1;
    }
  }
  const passed = violations === 0;
  return {
    id: 'change-direction',
    passed,
    reason: passed
      ? 'Every increase lands on a female card and every decrease on a male card.'
      : `${violations} change(s) break the direction rule: increases must land on ` +
        'female cards and decreases on male cards.',
    detail: { violations },
  };
}

/** Rank 6: the assignment must not differ from its baseline. */
function checkMinimalChange(changes: BalanceChangeSummary): BalanceInvariantResult {
  const passed = changes.changedCards === 0 && changes.totalDeviation === 0;
  return {
    id: 'minimal-change',
    passed,
    reason: passed
      ? 'The assignment leaves every card at its baseline strength.'
      : `The assignment changes ${changes.changedCards} card(s) with a total ` +
        `deviation of ${changes.totalDeviation} from the baseline; a balanced ` +
        'assignment must not be needlessly changed.',
    detail: {
      changedCards: changes.changedCards,
      totalDeviation: changes.totalDeviation,
    },
  };
}

/** Build a structured infeasibility result. */
function infeasible(rank: BalanceInvariantId, reason: string): BalanceInfeasible {
  return { feasible: false, rank, reason };
}

/** Number of cards across a set of era chapters of one deck. */
function countCards(eras: readonly EraSide[]): number {
  return eras.reduce((total, era) => total + era.cards.length, 0);
}

/** Format a set of numbers deterministically for a human-readable reason. */
function formatNumbers(values: ReadonlySet<number>): string {
  return [...values].sort((a, b) => a - b).join(',');
}

/**
 * Lexicographic cost comparison: direction violations first (rank 4), then
 * fewer changed cards, then less total deviation (rank 5).
 */
function isBetter(candidate: Cost, existing: Cost | undefined | null): boolean {
  if (!existing) {
    return true;
  }
  if (candidate.violations !== existing.violations) {
    return candidate.violations < existing.violations;
  }
  if (candidate.changed !== existing.changed) {
    return candidate.changed < existing.changed;
  }
  return candidate.deviation < existing.deviation;
}
