/**
 * Balance invariants and solver contract (RISE-0MVPZ2Z3N009BUPZ).
 *
 * These tests are the executable contract for the pure balance module
 * `src/TheRisingBalance.ts`. They were written red by the test-first slice
 * (RISE-0MVPZ2Z3N009BUPZ) and are now plain, green assertions: the solver
 * slice (RISE-0MVPZ31UJ000BC33) flipped every `it.fails` marker to `it` when
 * the implementation landed.
 *
 * ## Fixtures, plus one shipped-data feasibility guard
 *
 * Almost every input is synthetic: card ids are built from era/side/index,
 * and the only shipped values imported are the four strength bounds from
 * `TheRisingContent` (never the committed roster or deck strengths). The
 * 66-cards-per-side fixture mirrors the *shape* (era chapter sizes and the odd
 * 271-point combined baseline that Q4 resolves to 272) but not the shipped
 * values, so this file stays valid when the re-assignment slice rewrites the
 * data. The final block adds one shipped-data *feasibility* test (the solver
 * slice's AC): it asserts that the real 132-card deck can be solved at 136 and
 * that the result reports every invariant passing, never the authored values.
 */

import { describe, expect, it } from 'vitest';
import {
  ADVERSARIES,
  ERAS,
  MAX_ADVERSARY_STRENGTH,
  MAX_SPIRIT_STRENGTH,
  MIN_ADVERSARY_STRENGTH,
  MIN_SPIRIT_STRENGTH,
  SPIRIT_STRENGTHS,
  SPIRITS,
} from '../../src/TheRisingContent';
import { GENDERS } from '../../src/TheRisingGenders';
import {
  DEFAULT_TARGET_TOTAL,
  ERA_PARITY_THRESHOLD,
  checkBalance,
  isBellCurve,
  solveBalance,
  targetTotalForDeckSize,
  type BalanceEra,
  type BalanceGender,
  type BalanceInput,
  type BalanceInvariantId,
  type BalanceInvariantResult,
  type BalanceReport,
  type BalanceSide,
  type BalanceStrength,
} from '../../src/TheRisingBalance';

type StrengthCounts = readonly [count1: number, count2: number, count3: number];

/** One era chapter's synthetic card shapes, one count triple per side. */
interface EraShape {
  readonly id: string;
  readonly spirits: StrengthCounts;
  readonly adversaries: StrengthCounts;
}

interface FixtureOptions {
  readonly targetTotal?: number;
  /** How many cards of each strength are female (assigned in stable card order). */
  readonly female?: {
    readonly one?: number;
    readonly two?: number;
    readonly three?: number;
  };
  readonly baselineStrengths?: Readonly<Record<string, BalanceStrength>>;
}

/**
 * Build a synthetic balance input. The builder only constructs input data — it
 * never computes an expected value, so the assertions below still test the
 * production module rather than a re-implementation of it.
 */
function buildInput(shapes: readonly EraShape[], options: FixtureOptions = {}): BalanceInput {
  const strengths: Record<string, BalanceStrength> = {};
  const genders: Record<string, BalanceGender> = {};
  const cards: { id: string; strength: BalanceStrength }[] = [];
  const eras: BalanceEra[] = [];

  for (const shape of shapes) {
    const spiritIds = buildSide(shape.id, 'spirit', shape.spirits, strengths, cards);
    const adversaryIds = buildSide(shape.id, 'adversary', shape.adversaries, strengths, cards);
    eras.push({ id: shape.id, spiritIds, adversaryIds });
  }

  assignGenders(cards, genders, options.female ?? {});

  return {
    strengths,
    genders,
    eras,
    targetTotal: options.targetTotal,
    baselineStrengths: options.baselineStrengths,
  };
}

function buildSide(
  eraId: string,
  side: BalanceSide,
  counts: StrengthCounts,
  strengths: Record<string, BalanceStrength>,
  cards: { id: string; strength: BalanceStrength }[],
): string[] {
  const [ones, twos, threes] = counts;
  const ids: string[] = [];
  for (let index = 0; index < ones + twos + threes; index += 1) {
    const id = `${eraId}/${side}/${index}`;
    const strength: BalanceStrength = index < ones ? 1 : index < ones + twos ? 2 : 3;
    ids.push(id);
    strengths[id] = strength;
    cards.push({ id, strength });
  }
  return ids;
}

function assignGenders(
  cards: readonly { id: string; strength: BalanceStrength }[],
  genders: Record<string, BalanceGender>,
  female: { readonly one?: number; readonly two?: number; readonly three?: number },
): void {
  const remaining: Record<BalanceStrength, number> = {
    1: female.one ?? 0,
    2: female.two ?? 0,
    3: female.three ?? 0,
  };
  for (const card of cards) {
    const isFemale = remaining[card.strength] > 0;
    genders[card.id] = isFemale ? 'female' : 'male';
    if (isFemale) {
      remaining[card.strength] -= 1;
    }
  }
  const leftover = remaining[1] + remaining[2] + remaining[3];
  if (leftover > 0) {
    throw new Error(`fixture error: ${leftover} requested female card(s) are not available`);
  }
}

function withStrength(input: BalanceInput, id: string, strength: BalanceStrength): BalanceInput {
  return { ...input, strengths: { ...input.strengths, [id]: strength } };
}

function withBaseline(
  input: BalanceInput,
  baseline: Readonly<Record<string, BalanceStrength>>,
): BalanceInput {
  return { ...input, baselineStrengths: { ...baseline } };
}

function findCheck(report: BalanceReport, id: BalanceInvariantId): BalanceInvariantResult {
  const found = report.checks.find((entry) => entry.id === id);
  if (!found) {
    throw new Error(`balance report is missing the "${id}" check`);
  }
  return found;
}

function cardsOf(input: BalanceInput): { id: string; side: BalanceSide; eraId: string }[] {
  return input.eras.flatMap((era) => [
    ...era.spiritIds.map((id) => ({ id, side: 'spirit' as const, eraId: era.id })),
    ...era.adversaryIds.map((id) => ({ id, side: 'adversary' as const, eraId: era.id })),
  ]);
}

/**
 * A flat 68-card-per-side deck: every card strength 2, so each side totals 136
 * — both decks already sit on the default target.
 */
const FLAT_TARGET: readonly EraShape[] = [
  { id: 'flat', spirits: [0, 68, 0], adversaries: [0, 68, 0] },
];

/** The same flat deck one point lighter: 135 points per side, totals equal. */
const FLAT_BELOW_TARGET: readonly EraShape[] = [
  { id: 'flat', spirits: [1, 67, 0], adversaries: [1, 67, 0] },
];

/**
 * The shipped deck as a balance input. Strengths are id-keyed by contract and
 * every id names exactly one card (the two Ormond figures carry distinct ids,
 * RISE-0MVMX6BP8003JFMG), so the spirit table plus the adversary deck's own
 * strengths cover both decks with no collapse. The shipped-data test below
 * asserts feasibility and invariants only — never authored values — so it
 * stays valid after the re-assignment slice rewrites the data.
 */
function shippedDeckInput(): BalanceInput {
  const strengths: Record<string, BalanceStrength> = { ...SPIRIT_STRENGTHS };
  for (const adversary of ADVERSARIES) {
    strengths[adversary.id] = adversary.strength;
  }
  const eras: BalanceEra[] = ERAS.map((era) => ({
    id: era.id,
    spiritIds: [...era.spiritIds],
    adversaryIds: ADVERSARIES.filter((adversary) => adversary.eraId === era.id).map(
      (adversary) => adversary.id,
    ),
  }));
  return { strengths, genders: GENDERS, eras };
}

function flatTarget(): BalanceInput {
  return buildInput(FLAT_TARGET, { female: { two: 34 } });
}

function flatBelowTarget(targetTotal?: number): BalanceInput {
  return buildInput(FLAT_BELOW_TARGET, { targetTotal, female: { two: 34 } });
}

/**
 * A single-era deck (n = 9 per side) that satisfies every invariant at the
 * 19-point target: bell-shaped on both sides, and a female tilt of
 * `20/9 - 18/9 = 2/9` (inside `(0, 0.5]`).
 */
const NINE_SHAPES: readonly EraShape[] = [
  { id: 'nine', spirits: [1, 6, 2], adversaries: [2, 4, 3] },
];
const NINE_TARGET = 19;
const NINE_FEMALE = { two: 7, three: 2 } as const;

function balancedNine(): BalanceInput {
  return buildInput(NINE_SHAPES, { targetTotal: NINE_TARGET, female: NINE_FEMALE });
}

/**
 * A two-era deck (n = 6 per era, 12 cards per side) whose female tilt is
 * exactly the inclusive upper bound: `28/12 - 22/12 = 0.5`.
 */
const TWO_ERA_SHAPES: readonly EraShape[] = [
  { id: 'era-a', spirits: [1, 3, 2], adversaries: [1, 3, 2] },
  { id: 'era-b', spirits: [1, 4, 1], adversaries: [1, 4, 1] },
];
const TWO_ERA_TARGET = 25;
const TWO_ERA_FEMALE_AT_BOUND = { one: 2, two: 4, three: 6 } as const;

/**
 * A single-era deck one point short on the adversary side (19 vs 18) at the
 * 19-point target: the solver must add exactly one point to the adversary
 * deck, on a female card, and keep every bell curve valid.
 */
const SINGLE_ERA_UNBALANCED: readonly EraShape[] = [
  { id: 'alone', spirits: [1, 6, 2], adversaries: [2, 5, 2] },
];
const SINGLE_ERA_UNBALANCED_TARGET = 19;

/**
 * A 66-cards-per-side deck mirroring the shipped chapter sizes. The spirit
 * side totals 136 and the adversary side 135, so the combined baseline is the
 * odd 271 that Q4 resolves to 272 (136 per deck). Every era/side is already
 * bell-shaped, so the only work is the single adversary point.
 */
const SHIPPED_SCALE_SHAPES: readonly EraShape[] = [
  { id: 'norman-lordship', spirits: [1, 6, 2], adversaries: [1, 6, 2] },
  { id: 'gaelic-resurgence', spirits: [2, 7, 2], adversaries: [2, 7, 2] },
  { id: 'plantation-cromwell', spirits: [2, 5, 2], adversaries: [2, 5, 2] },
  { id: 'penal-united-irishmen', spirits: [1, 6, 2], adversaries: [1, 6, 2] },
  { id: 'union-emancipation-famine', spirits: [2, 6, 2], adversaries: [2, 6, 2] },
  { id: 'fenians-land-war-home-rule', spirits: [1, 7, 2], adversaries: [1, 7, 2] },
  { id: 'road-to-the-rising', spirits: [1, 5, 2], adversaries: [2, 4, 2] },
];
/** 66 female cards totalling 142 against 66 male cards totalling 129 (Δ ≈ 0.197). */
const SHIPPED_SCALE_FEMALE = { one: 10, two: 36, three: 20 } as const;

function shippedScaleBaseline(): BalanceInput {
  return buildInput(SHIPPED_SCALE_SHAPES, { female: SHIPPED_SCALE_FEMALE });
}

/** One card per side: no assignment can reach a 10-point target per deck. */
const UNREACHABLE_TARGET: readonly EraShape[] = [
  { id: 'tiny', spirits: [1, 0, 0], adversaries: [1, 0, 0] },
];

/** A bell-shaped, equal-total deck with no female cards at all. */
const ALL_MALE: readonly EraShape[] = [
  { id: 'all-male', spirits: [1, 4, 1], adversaries: [1, 4, 1] },
];

describe('TheRisingBalance — bell-curve predicate', () => {
  it('accepts the n = 9 shapes (2, 4, 3) and (1, 6, 2)', () => {
    expect(isBellCurve([2, 4, 3])).toBe(true);
    expect(isBellCurve([1, 6, 2])).toBe(true);
  });

  it('rejects the n = 9 shapes (0, 3, 6) and the flat (3, 3, 3)', () => {
    // (0, 3, 6) fails the "mid strength reaches the top count" clause.
    expect(isBellCurve([0, 3, 6])).toBe(false);
    // (3, 3, 3) satisfies the three numeric clauses but is flat, not a bell:
    // the mid strength must be the unique mode.
    expect(isBellCurve([3, 3, 3])).toBe(false);
  });

  it('rejects a shape that fails the "mid strength reaches the bottom count" clause', () => {
    expect(isBellCurve([4, 3, 2])).toBe(false);
  });

  it('rejects a shape that fails the "extreme counts within one card" clause', () => {
    // The mid strength is the strict mode, but 3 + 0 ones/threes is lopsided.
    expect(isBellCurve([3, 4, 0])).toBe(false);
  });

  it('holds for a small era (n = 3)', () => {
    expect(isBellCurve([0, 2, 1])).toBe(true);
    expect(isBellCurve([1, 2, 0])).toBe(true);
    expect(isBellCurve([1, 1, 1])).toBe(false);
    expect(isBellCurve([3, 0, 0])).toBe(false);
  });

  it('is total for degenerate packs: an empty pack is not a bell', () => {
    expect(isBellCurve([0, 0, 0])).toBe(false);
  });
});

describe('TheRisingBalance — (a) deck totals', () => {
  it('passes when both decks total the 136-point default target', () => {
    const report = checkBalance(flatTarget());
    const check = findCheck(report, 'deck-totals');
    expect(check.passed).toBe(true);
    expect(report.totals.spirit).toBe(136);
    expect(report.totals.adversary).toBe(136);
  });

  it('fails when the two decks differ, naming the totals and the target', () => {
    // Spirit side 136 points, adversary side 135 points.
    const input = buildInput(
      [{ id: 'one-sided', spirits: [0, 68, 0], adversaries: [1, 67, 0] }],
      { female: { two: 34 } },
    );
    const check = findCheck(checkBalance(input), 'deck-totals');
    expect(check.passed).toBe(false);
    expect(check.reason.length).toBeGreaterThan(0);
    expect(check.detail.spirit).toBe(136);
    expect(check.detail.adversary).toBe(135);
    expect(check.detail.target).toBe(DEFAULT_TARGET_TOTAL);
  });

  it('pins the default target at 136 per deck (Q4 option b) rather than equality alone', () => {
    // Equal 135/135 totals must still fail at the default target …
    const atDefault = findCheck(checkBalance(flatBelowTarget()), 'deck-totals');
    expect(atDefault.passed).toBe(false);
    expect(atDefault.detail.target).toBe(136);

    // … and pass only when the target is stated explicitly.
    const explicit = findCheck(checkBalance(flatBelowTarget(135)), 'deck-totals');
    expect(explicit.passed).toBe(true);
  });

  it('reports the six ranked invariants in priority order', () => {
    expect(DEFAULT_TARGET_TOTAL).toBe(136);
    expect(checkBalance(balancedNine()).checks.map((entry) => entry.id)).toEqual([
      'deck-totals',
      'bell-curve',
      'gender-tilt',
      'era-parity',
      'change-direction',
      'minimal-change',
    ]);
  });
});

describe('TheRisingBalance — (b) per-era, per-side bell curve', () => {
  it('passes when every era chapter is bell-shaped on both sides', () => {
    expect(findCheck(checkBalance(balancedNine()), 'bell-curve').passed).toBe(true);

    const twoEra = buildInput(TWO_ERA_SHAPES, {
      targetTotal: TWO_ERA_TARGET,
      female: TWO_ERA_FEMALE_AT_BOUND,
    });
    expect(findCheck(checkBalance(twoEra), 'bell-curve').passed).toBe(true);
  });

  it('fails when one era is not bell-shaped on one side, naming era and side', () => {
    // The spirit side of "nine" becomes (0, 3, 6): the top count towers.
    const input = buildInput(
      [{ id: 'nine', spirits: [0, 3, 6], adversaries: [2, 4, 3] }],
      { female: { two: 6 } },
    );
    const check = findCheck(checkBalance(input), 'bell-curve');
    expect(check.passed).toBe(false);
    expect(check.reason).toContain('nine');
    expect(check.reason).toContain('spirit');
  });

  it('checks each side separately: a valid spirit curve cannot mask a broken adversary curve', () => {
    const input = buildInput(
      [{ id: 'nine', spirits: [1, 6, 2], adversaries: [3, 3, 3] }],
      { female: { two: 6 } },
    );
    const check = findCheck(checkBalance(input), 'bell-curve');
    expect(check.passed).toBe(false);
    expect(check.reason).toContain('nine');
    expect(check.reason).toContain('adversary');
  });
});

describe('TheRisingBalance — (c) gender tilt', () => {
  it('passes when women average between 0 and 0.5 points above men (boundary inclusive)', () => {
    const atBound = buildInput(TWO_ERA_SHAPES, {
      targetTotal: TWO_ERA_TARGET,
      female: TWO_ERA_FEMALE_AT_BOUND,
    });
    const check = findCheck(checkBalance(atBound), 'gender-tilt');
    expect(check.passed).toBe(true);
    expect(check.detail.delta).toBeCloseTo(0.5, 10);
  });

  it('fails when the means are equal', () => {
    const equalMeans = buildInput(TWO_ERA_SHAPES, {
      targetTotal: TWO_ERA_TARGET,
      female: { one: 3, two: 5, three: 4 },
    });
    const check = findCheck(checkBalance(equalMeans), 'gender-tilt');
    expect(check.passed).toBe(false);
    expect(check.detail.delta).toBeCloseTo(0, 10);
  });

  it('fails when women average more than half a point above men', () => {
    const tooTilted = buildInput(TWO_ERA_SHAPES, {
      targetTotal: TWO_ERA_TARGET,
      female: { one: 1, two: 5, three: 6 },
    });
    const check = findCheck(checkBalance(tooTilted), 'gender-tilt');
    expect(check.passed).toBe(false);
    expect(Number(check.detail.delta)).toBeGreaterThan(0.5);
  });

  it('fails when women average below men', () => {
    const reversed = buildInput(TWO_ERA_SHAPES, {
      targetTotal: TWO_ERA_TARGET,
      female: { one: 4, two: 8, three: 0 },
    });
    const check = findCheck(checkBalance(reversed), 'gender-tilt');
    expect(check.passed).toBe(false);
    expect(Number(check.detail.delta)).toBeLessThan(0);
  });
});

describe('TheRisingBalance — (d) per-era Spirit-vs-Adversary parity', () => {
  it('passes when every era keeps the two sides within one point', () => {
    // One bell-shaped era: spirits 6 points ([0, 3, 0]) against adversaries 5
    // ([1, 2, 0]), a delta of exactly the inclusive +1 bound.
    const input = buildInput([{ id: 'par', spirits: [0, 3, 0], adversaries: [1, 2, 0] }]);
    const check = findCheck(checkBalance(input), 'era-parity');
    expect(check.passed, check.reason).toBe(true);
    expect(check.detail.threshold).toBe(ERA_PARITY_THRESHOLD);
    expect(check.detail.deltas).toBe('par:1');
    expect(check.detail.eras).toBe('');
    expect(check.detail.maxAbsDelta).toBe(1);
  });

  it('fails when one era reaches a delta of 2, naming the era and the delta', () => {
    // Spirits 6 points against adversaries 4: a Spirit lead of 2 breaks the
    // hard parity band even though both eras are bell-shaped.
    const input = buildInput([{ id: 'par', spirits: [0, 3, 0], adversaries: [0, 2, 0] }]);
    const report = checkBalance(input);
    const check = findCheck(report, 'era-parity');
    expect(check.passed).toBe(false);
    expect(check.detail.eras).toBe('par:2');
    expect(check.detail.maxAbsDelta).toBe(2);
    expect(check.reason).toContain('par:2');
    expect(report.ok).toBe(false);
  });

  it('checks every era independently, so a balanced era cannot mask a tilted one', () => {
    const input = buildInput([
      { id: 'ok-era', spirits: [0, 3, 0], adversaries: [0, 3, 0] },
      { id: 'bad-era', spirits: [0, 3, 0], adversaries: [0, 2, 0] },
    ]);
    const check = findCheck(checkBalance(input), 'era-parity');
    expect(check.passed).toBe(false);
    expect(check.detail.deltas).toBe('ok-era:0,bad-era:2');
    expect(check.detail.eras).toBe('bad-era:2');
  });

  it('uses the absolute difference, so an Adversary-heavy era fails too', () => {
    const input = buildInput([{ id: 'par', spirits: [0, 2, 0], adversaries: [0, 3, 0] }]);
    const check = findCheck(checkBalance(input), 'era-parity');
    expect(check.passed).toBe(false);
    expect(check.detail.eras).toBe('par:-2');
    expect(check.detail.maxAbsDelta).toBe(2);
  });
});

describe('TheRisingBalance — (e) change direction', () => {
  it('passes when increases land on female cards and decreases on male cards', () => {
    const balanced = balancedNine();
    // A female 2 -> 3 (increase) and a male 3 -> 2 (decrease).
    const input = withBaseline(
      withStrength(withStrength(balanced, 'nine/spirit/1', 3), 'nine/adversary/6', 2),
      balanced.strengths,
    );
    expect(findCheck(checkBalance(input), 'change-direction').passed).toBe(true);
  });

  it('fails when an increase lands on a male card', () => {
    const balanced = balancedNine();
    // "nine/spirit/0" is male at strength 1; raising it to 2 is a male increase.
    const input = withBaseline(withStrength(balanced, 'nine/spirit/0', 2), balanced.strengths);
    const check = findCheck(checkBalance(input), 'change-direction');
    expect(check.passed).toBe(false);
    expect(check.reason.length).toBeGreaterThan(0);
  });

  it('fails when a decrease lands on a female card', () => {
    const balanced = balancedNine();
    // "nine/spirit/1" is female at strength 2; lowering it to 1 is a female decrease.
    const input = withBaseline(withStrength(balanced, 'nine/spirit/1', 1), balanced.strengths);
    const check = findCheck(checkBalance(input), 'change-direction');
    expect(check.passed).toBe(false);
    expect(check.reason.length).toBeGreaterThan(0);
  });

  it('passes vacuously when there is no baseline to move away from', () => {
    expect(findCheck(checkBalance(balancedNine()), 'change-direction').passed).toBe(true);
  });
});

describe('TheRisingBalance — (f) minimal change', () => {
  it('reports zero changes for an already-balanced assignment', () => {
    const report = checkBalance(balancedNine());
    expect(report.changes.changedCards).toBe(0);
    expect(report.changes.totalDeviation).toBe(0);
    expect(report.ok).toBe(true);
  });

  it('fails when a fully balanced assignment was needlessly changed from its baseline', () => {
    const balanced = balancedNine();
    // The assignment satisfies (a)-(d) unchanged, but the baseline differed,
    // so one card was moved without need.
    const input = withBaseline(balanced, {
      ...balanced.strengths,
      'nine/spirit/0': 2,
    });
    const check = findCheck(checkBalance(input), 'minimal-change');
    expect(check.detail.changedCards).toBe(1);
    expect(check.detail.totalDeviation).toBe(1);
    expect(check.passed).toBe(false);
  });
});

describe('TheRisingBalance — solver: determinism, idempotence and bounds', () => {
  it('is deterministic: identical input yields byte-identical output', () => {
    const input = shippedScaleBaseline();
    const first = solveBalance(input);
    const second = solveBalance(shippedScaleBaseline());
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  it('is idempotent: solving an already-balanced deck changes nothing', () => {
    const balanced = balancedNine();
    const result = solveBalance(balanced);
    if (!result.feasible) {
      throw new Error(`expected a feasible solve, got ${result.rank}: ${result.reason}`);
    }
    expect(result.changes.changedCards).toBe(0);
    expect(result.changes.totalDeviation).toBe(0);
    expect(result.strengths).toEqual(balanced.strengths);
    expect(result.report.ok).toBe(true);
  });

  it('never emits a strength outside the content bounds (integers 1-3)', () => {
    const input = shippedScaleBaseline();
    const result = solveBalance(input);
    if (!result.feasible) {
      throw new Error(`expected a feasible solve, got ${result.rank}: ${result.reason}`);
    }
    for (const card of cardsOf(input)) {
      const strength = result.strengths[card.id];
      expect(Number.isInteger(strength), `strength for ${card.id}`).toBe(true);
      if (card.side === 'spirit') {
        expect(strength).toBeGreaterThanOrEqual(MIN_SPIRIT_STRENGTH);
        expect(strength).toBeLessThanOrEqual(MAX_SPIRIT_STRENGTH);
      } else {
        expect(strength).toBeGreaterThanOrEqual(MIN_ADVERSARY_STRENGTH);
        expect(strength).toBeLessThanOrEqual(MAX_ADVERSARY_STRENGTH);
      }
    }
  });

  it('solves the shipped-scale deck in under two seconds', () => {
    const input = shippedScaleBaseline();
    const started = Date.now();
    const result = solveBalance(input);
    expect(result.feasible).toBe(true);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('TheRisingBalance — solver: reachable targets', () => {
  it('uses the 136-point default to lift an odd 271-point combined deck to 272 (136/136)', () => {
    const input = shippedScaleBaseline();
    // Baseline sanity: synthetic deck totals 136 + 135 = 271 (odd), so the
    // target cannot be met without changing the adversary deck.
    const baseline = checkBalance(input);
    expect(baseline.totals).toEqual({ spirit: 136, adversary: 135 });

    const result = solveBalance(input);
    if (!result.feasible) {
      throw new Error(`expected a feasible solve, got ${result.rank}: ${result.reason}`);
    }
    expect(result.report.totals).toEqual({ spirit: 136, adversary: 136 });
    expect(result.report.ok).toBe(true);
    expect(result.changes.changedCards).toBeGreaterThanOrEqual(1);
    expect(result.changes.totalDeviation).toBeGreaterThanOrEqual(1);
  });

  it('solves a single-era deck at the reachable target with the fewest changes', () => {
    const input = buildInput(SINGLE_ERA_UNBALANCED, {
      targetTotal: SINGLE_ERA_UNBALANCED_TARGET,
      female: NINE_FEMALE,
    });
    const result = solveBalance(input);
    if (!result.feasible) {
      throw new Error(`expected a feasible solve, got ${result.rank}: ${result.reason}`);
    }
    expect(result.report.totals).toEqual({
      spirit: SINGLE_ERA_UNBALANCED_TARGET,
      adversary: SINGLE_ERA_UNBALANCED_TARGET,
    });
    expect(result.report.ok).toBe(true);
    // One point short means one single +1 on a female card is the minimum.
    expect(result.changes.changedCards).toBe(1);
    expect(result.changes.totalDeviation).toBe(1);
  });
});

describe('TheRisingBalance — solver: structured infeasibility', () => {
  it('reports an unreachable target at the deck-totals rank, never an assignment', () => {
    const input = buildInput(UNREACHABLE_TARGET, { targetTotal: 10, female: { one: 1 } });
    const result = solveBalance(input);
    expect(result.feasible).toBe(false);
    if (result.feasible) {
      throw new Error('expected an infeasibility report, got an assignment');
    }
    expect(result.rank).toBe('deck-totals');
    expect(result.reason.length).toBeGreaterThan(0);
    // No silently relaxed lower-priority assignment leaks out.
    expect('strengths' in result).toBe(false);
  });

  it('reports the first unsatisfiable rank, not always the top one', () => {
    // Totals and bell curves are satisfiable (12 points per side, (1, 4, 1)),
    // but with no female cards the tilt can never exceed zero.
    const input = buildInput(ALL_MALE, { targetTotal: 12, female: {} });
    const result = solveBalance(input);
    expect(result.feasible).toBe(false);
    if (result.feasible) {
      throw new Error('expected an infeasibility report, got an assignment');
    }
    expect(result.rank).toBe('gender-tilt');
    expect(result.reason.length).toBeGreaterThan(0);
    expect('strengths' in result).toBe(false);
  });
});

describe('TheRisingBalance — shipped deck', () => {
  it('solves the shipped data at the deck-size-derived target with every invariant passing', () => {
    const input = shippedDeckInput();
    const cardIds = input.eras.flatMap((era) => [
      ...era.spiritIds,
      ...era.adversaryIds,
    ]);
    // One spirit + one adversary per figure, each under its own id (the Ormond
    // pair is `james-butler-ormond` / `james-butler-1st-duke-ormond`), so the
    // solver sees as many distinct card ids as the two live decks hold.
    expect(cardIds).toHaveLength(SPIRITS.length + ADVERSARIES.length);
    expect(new Set(cardIds).size).toBe(SPIRITS.length + ADVERSARIES.length);

    const target = targetTotalForDeckSize(SPIRITS.length);
    const started = Date.now();
    const result = solveBalance({ ...input, targetTotal: target });
    if (!result.feasible) {
      throw new Error(`expected a feasible solve, got ${result.rank}: ${result.reason}`);
    }

    expect(result.report.totals).toEqual({ spirit: target, adversary: target });
    expect(result.report.ok).toBe(true);
    expect(Date.now() - started).toBeLessThan(2000);

    for (const id of new Set(cardIds)) {
      const strength = result.strengths[id];
      expect(Number.isInteger(strength), `strength for ${id}`).toBe(true);
      expect(strength).toBeGreaterThanOrEqual(MIN_SPIRIT_STRENGTH);
      expect(strength).toBeLessThanOrEqual(MAX_SPIRIT_STRENGTH);
      expect(strength).toBeGreaterThanOrEqual(MIN_ADVERSARY_STRENGTH);
      expect(strength).toBeLessThanOrEqual(MAX_ADVERSARY_STRENGTH);
    }
  });
});
