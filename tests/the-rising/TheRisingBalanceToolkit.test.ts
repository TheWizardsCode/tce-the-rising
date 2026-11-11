/**
 * The balance tool's pure core (RISE-0MVPZ32R1001LWWX).
 *
 * `scripts/rising-strength-balance.ts` is a thin shell: it parses flags, reads
 * and writes files and maps a result to an exit code. Everything a unit test
 * can reason about without a process lives in `src/TheRisingBalanceToolkit.ts`
 * — assembling the solver input from the card list, turning a solve into the
 * designer-facing report (per-card diff, per-era summary, totals and tilt) and
 * rewriting the authored data files **in place**, changing only the strength
 * numbers so key order and formatting survive byte-for-byte.
 *
 * The fixtures are synthetic (small, hand-checkable decks), so the assertions
 * stay valid whichever values the shipped data carries.
 */

import { describe, expect, it } from 'vitest';
import {
  BALANCE_EXIT_CODES,
  buildBalanceInput,
  buildBalanceView,
  renderBalanceReport,
  rewriteAdversaryStrengths,
  rewriteSpiritStrengths,
  type BalanceDeckCard,
} from '../../src/TheRisingBalanceToolkit';
import {
  checkBalance,
  type BalanceGender,
  type BalanceStrength,
} from '../../src/TheRisingBalance';

const ERA_ID = 'era-one';
const ERA_TITLE = 'Era One';
const TARGET = 12;

interface CardSpec {
  readonly id: string;
  readonly side: 'spirit' | 'adversary';
  readonly strength: BalanceStrength;
  readonly gender: BalanceGender;
}

function card(spec: CardSpec): BalanceDeckCard {
  return {
    id: spec.id,
    name: `Card ${spec.id}`,
    side: spec.side,
    eraId: ERA_ID,
    eraTitle: ERA_TITLE,
    gender: spec.gender,
    strength: spec.strength,
  };
}

/**
 * A balanced 12-card deck at the 12-point target.
 *
 * Each side is 6 cards in the bell-shaped `1/4/1` distribution (points
 * `1 + 8 + 3 = 12`). The six female cards total 13 and the six male cards 11,
 * so the women's mean minus the men's mean is `13/6 - 11/6 = 1/3`, inside the
 * required `(0, 0.5]`.
 */
function balancedDeck(): BalanceDeckCard[] {
  return [
    card({ id: 'a1', side: 'spirit', strength: 3, gender: 'female' }),
    card({ id: 'a2', side: 'spirit', strength: 2, gender: 'female' }),
    card({ id: 'a3', side: 'spirit', strength: 2, gender: 'female' }),
    card({ id: 'a4', side: 'spirit', strength: 1, gender: 'male' }),
    card({ id: 'a5', side: 'spirit', strength: 2, gender: 'male' }),
    card({ id: 'a6', side: 'spirit', strength: 2, gender: 'male' }),
    card({ id: 'b1', side: 'adversary', strength: 2, gender: 'female' }),
    card({ id: 'b2', side: 'adversary', strength: 2, gender: 'female' }),
    card({ id: 'b3', side: 'adversary', strength: 2, gender: 'female' }),
    card({ id: 'b4', side: 'adversary', strength: 3, gender: 'male' }),
    card({ id: 'b5', side: 'adversary', strength: 2, gender: 'male' }),
    card({ id: 'b6', side: 'adversary', strength: 1, gender: 'male' }),
  ];
}

/**
 * The balanced deck with one female spirit knocked from 3 to 2: the spirit
 * deck drops to 11 points and its `1/4/1` curve becomes `1/5/0`. The only
 * one-card fix is to put a female spirit back up to 3, so the expected diff is
 * exactly one spirit card moving `2 -> 3`.
 */
function unbalancedDeck(): BalanceDeckCard[] {
  return balancedDeck().map((entry) =>
    entry.id === 'a1' ? { ...entry, strength: 2 } : entry,
  );
}

function strengthsOf(cards: readonly BalanceDeckCard[]): Record<string, BalanceStrength> {
  const strengths: Record<string, BalanceStrength> = {};
  for (const entry of cards) {
    strengths[entry.id] = entry.strength;
  }
  return strengths;
}

describe('TheRisingBalanceToolkit — building the solver input', () => {
  it('groups the cards into an era chapter per side and merges the strengths', () => {
    const input = buildBalanceInput(balancedDeck(), { targetTotal: TARGET });

    expect(input.eras).toHaveLength(1);
    expect(input.eras[0]).toEqual({
      id: ERA_ID,
      spiritIds: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'],
      adversaryIds: ['b1', 'b2', 'b3', 'b4', 'b5', 'b6'],
    });
    expect(input.strengths).toEqual(strengthsOf(balancedDeck()));
    expect(input.genders.a1).toBe('female');
    expect(input.genders.a4).toBe('male');
    expect(input.targetTotal).toBe(TARGET);
  });

  it('keeps the era chapters in first-seen order and defaults the target to 136', () => {
    const cards: BalanceDeckCard[] = [
      { ...card({ id: 'x', side: 'spirit', strength: 1, gender: 'female' }), eraId: 'second', eraTitle: 'Second' },
      { ...card({ id: 'y', side: 'spirit', strength: 1, gender: 'male' }), eraId: 'first', eraTitle: 'First' },
      { ...card({ id: 'z', side: 'adversary', strength: 1, gender: 'male' }), eraId: 'second', eraTitle: 'Second' },
    ];

    const input = buildBalanceInput(cards);

    expect(input.eras.map((era) => era.id)).toEqual(['second', 'first']);
    expect(input.eras[0]).toEqual({ id: 'second', spiritIds: ['x'], adversaryIds: ['z'] });
    expect(input.eras[1]).toEqual({ id: 'first', spiritIds: ['y'], adversaryIds: [] });
    expect(input.targetTotal).toBe(136);
  });

  it('rejects two cards that share an id but disagree on its strength', () => {
    const cards = [
      card({ id: 'shared', side: 'spirit', strength: 2, gender: 'male' }),
      card({ id: 'shared', side: 'adversary', strength: 3, gender: 'male' }),
    ];

    expect(() => buildBalanceInput(cards, { targetTotal: TARGET })).toThrow(/"shared"/);
  });
});

describe('TheRisingBalanceToolkit — the report view', () => {
  it('reports no changes for a deck that already satisfies every invariant', () => {
    const view = buildBalanceView(balancedDeck(), { targetTotal: TARGET });

    // The fixture really is balanced: this uses the production checker, so a
    // broken fixture fails here rather than silently passing the assertions.
    expect(checkBalance(buildBalanceInput(balancedDeck(), { targetTotal: TARGET })).ok).toBe(true);
    expect(view.feasible).toBe(true);
    expect(view.diffs).toEqual([]);
    expect(view.changes).toEqual({ changedCards: 0, totalDeviation: 0 });
    expect(view.totalsBefore).toEqual({ spirit: 12, adversary: 12 });
    expect(view.totalsAfter).toEqual({ spirit: 12, adversary: 12 });
    expect(view.checks.every((check) => check.passed)).toBe(true);
  });

  it('reports the one-card fix for an out-of-balance deck', () => {
    const view = buildBalanceView(unbalancedDeck(), { targetTotal: TARGET });

    expect(view.feasible).toBe(true);
    expect(view.diffs).toHaveLength(1);
    const diff = view.diffs[0]!;
    expect(diff.side).toBe('spirit');
    expect(diff.before).toBe(2);
    expect(diff.after).toBe(3);
    expect(diff.delta).toBe(1);
    expect(diff.eraId).toBe(ERA_ID);
    expect(diff.eraTitle).toBe(ERA_TITLE);
    expect(diff.name).toBe(`Card ${diff.id}`);
    // The direction rule sends the increase to a female card.
    expect(unbalancedDeck().find((entry) => entry.id === diff.id)?.gender).toBe('female');

    expect(view.changes).toEqual({ changedCards: 1, totalDeviation: 1 });
    expect(view.totalsBefore).toEqual({ spirit: 11, adversary: 12 });
    expect(view.totalsAfter).toEqual({ spirit: 12, adversary: 12 });

    // The failed invariants are named, and the solved state passes them all.
    expect(view.checks.filter((check) => !check.passed).map((check) => check.id)).toEqual([
      'deck-totals',
    ]);
    expect(view.strengthsAfter?.[diff.id]).toBe(3);
  });

  it('summarises each era chapter per side, before and after', () => {
    const view = buildBalanceView(unbalancedDeck(), { targetTotal: TARGET });

    const spirit = view.eras.find((era) => era.side === 'spirit');
    const adversary = view.eras.find((era) => era.side === 'adversary');
    expect(spirit).toMatchObject({
      eraId: ERA_ID,
      eraTitle: ERA_TITLE,
      side: 'spirit',
      countsBefore: [1, 5, 0],
      pointsBefore: 11,
      // `1/5/0` is still bell-shaped (the mid strength is the unique mode and
      // the extremes are one card apart); only the deck total fails here.
      bellBefore: true,
      after: { counts: [1, 4, 1], points: 12, bell: true, delta: 1 },
    });
    expect(adversary).toMatchObject({
      side: 'adversary',
      countsBefore: [1, 4, 1],
      pointsBefore: 12,
      bellBefore: true,
      after: { counts: [1, 4, 1], points: 12, bell: true, delta: 0 },
    });

    // The tilt report is the checker's detail, before and after.
    expect(view.tiltBefore.delta).toBeCloseTo(12 / 6 - 11 / 6, 10);
    expect(view.tiltAfter?.delta).toBeCloseTo(13 / 6 - 11 / 6, 10);
  });

  it("reports each era's Spirit-vs-Adversary point parity, before and after", () => {
    const view = buildBalanceView(unbalancedDeck(), { targetTotal: TARGET });

    expect(view.eraParity).toHaveLength(1);
    expect(view.eraParity[0]).toMatchObject({
      eraId: ERA_ID,
      eraTitle: ERA_TITLE,
      spiritPointsBefore: 11,
      adversaryPointsBefore: 12,
      deltaBefore: -1,
      okBefore: true,
      spiritPointsAfter: 12,
      adversaryPointsAfter: 12,
      deltaAfter: 0,
      okAfter: true,
    });
  });

  it('reports a structured infeasibility without inventing an assignment', () => {
    const view = buildBalanceView(balancedDeck(), { targetTotal: 99 });

    expect(view.feasible).toBe(false);
    expect(view.rank).toBe('deck-totals');
    expect(view.reason).toContain('99');
    expect(view.diffs).toEqual([]);
    expect(view.changes).toBeNull();
    expect(view.strengthsAfter).toBeNull();
    expect(view.totalsAfter).toBeNull();
    expect(view.tiltAfter).toBeNull();
    expect(view.eras.every((era) => era.after === null)).toBe(true);
  });
});

describe('TheRisingBalanceToolkit — rendering', () => {
  it('says no changes are needed for a balanced deck', () => {
    const output = renderBalanceReport(buildBalanceView(balancedDeck(), { targetTotal: TARGET }));

    expect(output).toContain('No changes needed');
    expect(output).toContain(`${TARGET} point(s) per deck`);
  });

  it('renders the ranked invariants, the per-card diff and the per-era summary', () => {
    const view = buildBalanceView(unbalancedDeck(), { targetTotal: TARGET });
    const output = renderBalanceReport(view);

    expect(output).toContain('[FAIL] 1 deck-totals');
    expect(output).toContain('[PASS] 2 bell-curve');
    expect(output).toContain('[PASS] 4 era-parity');
    expect(output).toContain('Per-card diff');
    expect(output).toContain('Per-era summary');
    expect(output).toContain('Per-era Spirit-vs-Adversary parity');
    expect(output).toContain(view.diffs[0]!.name);
    expect(output).toContain('2 -> 3');
    expect(output).toContain('Deck totals');
    expect(output).toContain('Gender tilt');
    expect(output).toMatch(/1 card\(s\) change; dry run, nothing written/);
  });

  it('names the first unsatisfiable priority rank when the target is infeasible', () => {
    const output = renderBalanceReport(buildBalanceView(balancedDeck(), { targetTotal: 99 }));

    expect(output).toContain('Infeasible');
    expect(output).toContain('First unsatisfiable priority rank: 1 (deck-totals)');
    expect(output).not.toContain('Per-card diff');
  });

  it('reports the persisted files after a write', () => {
    const view = buildBalanceView(unbalancedDeck(), { targetTotal: TARGET });
    const output = renderBalanceReport(view, {
      mode: 'write',
      written: ['src/data/spirit-strengths.json'],
    });

    expect(output).toContain('1 card(s) changed and persisted to src/data/spirit-strengths.json');
  });
});

describe('TheRisingBalanceToolkit — in-place strength rewriting', () => {
  const SPIRIT_TEXT = '{\n  "alpha": 2,\n  "beta": 3,\n  "gamma": 1\n}\n';

  it('leaves a spirit table untouched when no value changes', () => {
    expect(rewriteSpiritStrengths(SPIRIT_TEXT, { alpha: 2, beta: 3, gamma: 1 })).toBe(SPIRIT_TEXT);
  });

  it('rewrites only the spirit values, preserving key order and formatting', () => {
    const rewritten = rewriteSpiritStrengths(SPIRIT_TEXT, { alpha: 3, beta: 3, gamma: 2 });

    expect(rewritten).toBe('{\n  "alpha": 3,\n  "beta": 3,\n  "gamma": 2\n}\n');
  });

  it('rejects a spirit table that has no solved strength, a non-number value or a bad value', () => {
    expect(() => rewriteSpiritStrengths(SPIRIT_TEXT, { alpha: 3, beta: 3 })).toThrow(/"gamma"/);
    expect(() => rewriteSpiritStrengths('{\n  "alpha": "2"\n}\n', { alpha: 2 })).toThrow(
      /"alpha".*number/,
    );
    expect(() =>
      rewriteSpiritStrengths(SPIRIT_TEXT, {
        alpha: 4 as BalanceStrength,
        beta: 3,
        gamma: 1,
      }),
    ).toThrow(/1, 2 or 3/);
    expect(() => rewriteSpiritStrengths('[]', {})).toThrow(/JSON object/);
  });

  const ADVERSARY_TEXT = `[
  {
    "id": "alpha",
    "name": "Card alpha",
    "strength": 2,
    "summary": "A note that mentions \\"strength\\": 3 in prose."
  },
  {
    "id": "beta",
    "name": "Card beta",
    "strength": 3
  }
]
`;

  it('leaves an adversary deck untouched when no value changes', () => {
    expect(rewriteAdversaryStrengths(ADVERSARY_TEXT, { alpha: 2, beta: 3 })).toBe(
      ADVERSARY_TEXT,
    );
  });

  it('rewrites only the strength numbers, never a matching string in another field', () => {
    const rewritten = rewriteAdversaryStrengths(ADVERSARY_TEXT, { alpha: 3, beta: 1 });

    expect(rewritten).toBe(
      `[
  {
    "id": "alpha",
    "name": "Card alpha",
    "strength": 3,
    "summary": "A note that mentions \\"strength\\": 3 in prose."
  },
  {
    "id": "beta",
    "name": "Card beta",
    "strength": 1
  }
]
`,
    );
  });

  it('rejects malformed adversary entries and a missing solved strength', () => {
    expect(() => rewriteAdversaryStrengths('{}', {})).toThrow(/JSON array/);
    expect(() =>
      rewriteAdversaryStrengths('[{"name": "No id", "strength": 2}]', {}),
    ).toThrow(/missing a string "id"/);
    expect(() =>
      rewriteAdversaryStrengths('[{"id": "alpha", "name": "A"}]', { alpha: 2 }),
    ).toThrow(/"alpha".*number "strength"/);
    expect(() => rewriteAdversaryStrengths(ADVERSARY_TEXT, { alpha: 3 })).toThrow(/"beta"/);
  });
});

describe('TheRisingBalanceToolkit — exit-code contract', () => {
  it('pins the documented exit codes', () => {
    expect(BALANCE_EXIT_CODES).toEqual({
      balanced: 0,
      outOfBalance: 1,
      infeasible: 2,
      usage: 3,
    });
  });
});
