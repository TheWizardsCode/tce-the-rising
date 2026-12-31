/**
 * 1916: The Rising — shipped-data balance guard (RISE-0MVPZ33MJ002CRJC).
 *
 * The balance pass only holds if it survives future roster and strength edits.
 * Every other balance test works on synthetic fixtures; this one asserts the
 * **committed** data — `src/data/spirit-strengths.json` and
 * `src/data/adversaries.json`, read from disk rather than through the typed
 * import, with the authored `src/data/genders.json` — against the ranked
 * invariants, so an edit that breaks balance fails CI instead of shipping.
 *
 * The data is laid out for the checker through the same production helpers the
 * CLI uses (`buildBalanceInput`), so the guard cannot drift from the tool: if
 * `npm run balance:strength` says the decks are balanced, this guard passes,
 * and vice versa.
 *
 * The second group is the guard's teeth: each case perturbs a copy of the
 * committed strengths in one specific way and asserts the checker rejects it
 * for that specific invariant. Without these, a guard that accidentally passed
 * everything would look identical to one that works.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ERA_PARITY_THRESHOLD,
  checkBalance,
  solveBalance,
  targetTotalForDeckSize,
  type BalanceInput,
  type BalanceInvariantId,
  type BalanceReport,
  type BalanceSide,
  type BalanceStrength,
} from '../../src/TheRisingBalance';
import {
  buildBalanceInput,
  type BalanceDeckCard,
} from '../../src/TheRisingBalanceToolkit';
import { ADVERSARIES, ERAS, SPIRITS } from '../../src/TheRisingContent';
import { GENDERS } from '../../src/TheRisingGenders';

/**
 * The shipped deck size per side (spirits and adversaries pair 1:1, so the
 * spirit deck's size is the deck size) and the strength target derived from it
 * via the shipped 136 / 66 ratio — never a literal count, so a roster that
 * grows keeps this guard green.
 */
const DECK_SIZE = SPIRITS.length;
const TARGET_TOTAL = targetTotalForDeckSize(DECK_SIZE);

/** Read and parse one committed `src/data/` file. */
function readCommittedJson<T>(fileName: string): T {
  const path = fileURLToPath(new URL(`../../src/data/${fileName}`, import.meta.url));
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

/** The committed spirit-strength table, keyed by spirit id. */
const COMMITTED_SPIRIT_STRENGTHS = readCommittedJson<Record<string, number>>(
  'spirit-strengths.json',
);

/** One committed adversary record, reduced to the balance-relevant fields. */
interface CommittedAdversary {
  readonly id: string;
  readonly name: string;
  readonly eraId: string;
  readonly strength: number;
}

/** The committed adversary deck, in authored order. */
const COMMITTED_ADVERSARIES = readCommittedJson<CommittedAdversary[]>('adversaries.json');

/**
 * The shipped cards in era order — each chapter's spirits in roster order, then
 * that chapter's adversaries in deck order — carrying the **committed**
 * strengths and the authored genders.
 *
 * A spirit or adversary the committed files do not cover fails loudly with its
 * id rather than quietly dropping out of the balance, because a card missing
 * from the guard is a card that can break balance unnoticed.
 */
function committedCards(): BalanceDeckCard[] {
  const spiritById = new Map(SPIRITS.map((spirit) => [spirit.id, spirit]));
  const adversaryById = new Map(
    COMMITTED_ADVERSARIES.map((adversary) => [adversary.id, adversary]),
  );
  const cards: BalanceDeckCard[] = [];

  for (const era of ERAS) {
    for (const spiritId of era.spiritIds) {
      const spirit = spiritById.get(spiritId);
      if (spirit === undefined) {
        throw new Error(`Era "${era.id}" names unknown spirit "${spiritId}".`);
      }
      const strength = COMMITTED_SPIRIT_STRENGTHS[spiritId];
      if (strength === undefined) {
        throw new Error(`No committed strength for spirit "${spiritId}".`);
      }
      cards.push({
        id: spiritId,
        name: spirit.name,
        side: 'spirit',
        eraId: era.id,
        eraTitle: era.title,
        gender: genderOf(spiritId),
        strength: strength as BalanceStrength,
      });
    }

    for (const adversary of COMMITTED_ADVERSARIES) {
      if (adversary.eraId !== era.id) {
        continue;
      }
      if (!adversaryById.has(adversary.id)) {
        throw new Error(`No committed adversary record for "${adversary.id}".`);
      }
      cards.push({
        id: adversary.id,
        name: adversary.name,
        side: 'adversary',
        eraId: era.id,
        eraTitle: era.title,
        gender: genderOf(adversary.id),
        strength: adversary.strength as BalanceStrength,
      });
    }
  }

  return cards;
}

/** The authored gender for a card, failing loudly when it is missing. */
function genderOf(cardId: string): 'female' | 'male' {
  const gender = GENDERS[cardId];
  if (gender !== 'female' && gender !== 'male') {
    throw new Error(`No committed gender for card "${cardId}".`);
  }
  return gender;
}

/** The committed data as the solver and checker see it. */
function committedInput(): BalanceInput {
  return buildBalanceInput(committedCards(), { targetTotal: TARGET_TOTAL });
}

/** One named check from a report, failing loudly when it is absent. */
function checkById(report: BalanceReport, id: BalanceInvariantId) {
  const check = report.checks.find((entry) => entry.id === id);
  if (check === undefined) {
    throw new Error(`The balance report has no "${id}" check.`);
  }
  return check;
}

/** The committed deck totals, counted per side over every card. */
function committedTotals(): Record<BalanceSide, number> {
  const totals: Record<BalanceSide, number> = { spirit: 0, adversary: 0 };
  for (const card of committedCards()) {
    totals[card.side] += card.strength;
  }
  return totals;
}

/** A copy of the committed input with the given strengths overridden. */
function perturbed(overrides: Readonly<Record<string, BalanceStrength>>): BalanceInput {
  const input = committedInput();
  return { ...input, strengths: { ...input.strengths, ...overrides } };
}

/**
 * Find a single committed spirit whose strength can be raised so that exactly
 * one era chapter's Spirit-vs-Adversary delta becomes 2 — the smallest edit
 * that leaves the parity band. Derived from the committed data rather than a
 * hard-coded card, so a future rebalance keeps the teeth case meaningful.
 */
function raisingToDeltaOfTwo(): { id: string; next: BalanceStrength; eraId: string } {
  const input = committedInput();
  const parity = checkById(checkBalance(input), 'era-parity');
  const deltas = new Map<string, number>(
    String(parity.detail.deltas)
      .split(',')
      .map((entry) => {
        const index = entry.lastIndexOf(':');
        return [entry.slice(0, index), Number(entry.slice(index + 1))];
      }),
  );

  for (const era of input.eras) {
    const eraDelta = deltas.get(era.id) ?? 0;
    for (const id of era.spiritIds) {
      const current = input.strengths[id];
      for (const next of [current + 1, 3] as BalanceStrength[]) {
        if (next <= current || next > 3) {
          continue;
        }
        if (Math.abs(eraDelta + (next - current)) === 2) {
          return { id, next, eraId: era.id };
        }
      }
    }
  }

  throw new Error(
    'The committed data has no spirit edit that shifts one era to |delta| = 2.',
  );
}

describe('TheRisingBalanceGuard — the committed decks satisfy every invariant', () => {
  it('ships both decks at the deck-size-derived target', () => {
    expect(committedTotals()).toEqual({
      spirit: TARGET_TOTAL,
      adversary: TARGET_TOTAL,
    });
    const check = checkById(checkBalance(committedInput()), 'deck-totals');
    expect(check.passed, check.reason).toBe(true);
  });

  it("pins Lady Augusta Gregory's authored strength at 3", () => {
    // RISE-0MX4ITRMY009I1GH raised Gregory from 1 to 3; the authored data file
    // and the shipped SPIRITS export must agree, so a later data edit cannot
    // silently revert the change.
    expect(COMMITTED_SPIRIT_STRENGTHS['lady-augusta-gregory']).toBe(3);
    const gregory = SPIRITS.find((spirit) => spirit.id === 'lady-augusta-gregory');
    expect(gregory, 'Lady Augusta Gregory is on the shipped roster').toBeDefined();
    expect(gregory?.strength).toBe(3);
  });

  it('makes every era chapter bell-shaped on both sides', () => {
    const input = committedInput();
    // 7 chapters x 2 sides: the guard must be judging the whole shipped deck,
    // not a subset that happens to pass.
    expect(input.eras).toHaveLength(7);
    for (const era of input.eras) {
      expect(era.spiritIds.length, `spirits in era "${era.id}"`).toBeGreaterThan(0);
      expect(era.adversaryIds.length, `adversaries in era "${era.id}"`).toBeGreaterThan(0);
    }
    const check = checkById(checkBalance(input), 'bell-curve');
    expect(check.passed, check.reason).toBe(true);
    expect(check.detail.eras, 'era sides reported as bell-curve offenders').toBe('');
  });

  it("keeps the women's mean above the men's by more than 0 and at most 0.5", () => {
    const check = checkById(checkBalance(committedInput()), 'gender-tilt');
    expect(check.passed, check.reason).toBe(true);
    const delta = Number(check.detail.delta);
    expect(delta, 'women must average strictly above men').toBeGreaterThan(0);
    expect(delta, 'women must average at most 0.5 above men').toBeLessThanOrEqual(0.5);
  });

  it('keeps every era chapter within one Spirit-vs-Adversary point', () => {
    const input = committedInput();
    const check = checkById(checkBalance(input), 'era-parity');
    expect(check.passed, check.reason).toBe(true);
    expect(check.detail.threshold).toBe(ERA_PARITY_THRESHOLD);
    expect(check.detail.eras, 'era chapters outside the parity band').toBe('');

    // One delta per authored era chapter, each inside the hard band.
    const deltas = String(check.detail.deltas).split(',');
    expect(deltas).toHaveLength(input.eras.length);
    for (const entry of deltas) {
      const delta = Number(entry.slice(entry.lastIndexOf(':') + 1));
      expect(Math.abs(delta), `delta for ${entry}`).toBeLessThanOrEqual(
        ERA_PARITY_THRESHOLD,
      );
    }
  });

  it('holds only integer strengths in the 1..3 range for every shipped card', () => {
    const cards = committedCards();
    expect(cards).toHaveLength(SPIRITS.length + ADVERSARIES.length);
    const spiritCards = cards.filter((card) => card.side === 'spirit');
    const adversaryCards = cards.filter((card) => card.side === 'adversary');
    expect(spiritCards).toHaveLength(SPIRITS.length);
    expect(adversaryCards).toHaveLength(ADVERSARIES.length);
    for (const card of cards) {
      expect(Number.isInteger(card.strength), `strength for "${card.id}"`).toBe(true);
      expect([1, 2, 3], `strength for "${card.id}"`).toContain(card.strength);
    }
  });

  it('covers exactly the shipped roster in both committed files', () => {
    expect(Object.keys(COMMITTED_SPIRIT_STRENGTHS).sort()).toEqual(
      SPIRITS.map((spirit) => spirit.id).sort(),
    );
    expect(COMMITTED_ADVERSARIES.map((adversary) => adversary.id).sort()).toEqual(
      ADVERSARIES.map((adversary) => adversary.id).sort(),
    );
    // Every committed adversary belongs to an authored era chapter.
    const eraIds = new Set(ERAS.map((era) => era.id));
    for (const adversary of COMMITTED_ADVERSARIES) {
      expect(eraIds.has(adversary.eraId), `era of "${adversary.id}"`).toBe(true);
    }
  });

  it("is the solver's own fixed point, so a --write run changes nothing", () => {
    const result = solveBalance(committedInput());
    if (!result.feasible) {
      throw new Error(
        `The committed data must stay solvable, got rank "${result.rank}": ${result.reason}`,
      );
    }
    expect(result.changes).toEqual({ changedCards: 0, totalDeviation: 0 });
  });

  it('scales the deck-totals target with deck size, so a strength-2 pair stays green', () => {
    // One strength-2 pair (a spirit and its adversary) on both sides raises
    // each deck by two points; the shipped 136 / 66 ratio targets a 67-card
    // deck at TARGET_TOTAL + 2, so the enlarged decks still total the target.
    const grownTarget = targetTotalForDeckSize(DECK_SIZE + 1);
    expect(grownTarget).toBe(TARGET_TOTAL + 2);

    const era = ERAS[0]!;
    const probeSpirit: BalanceDeckCard = {
      id: 'probe-strength-2-spirit',
      name: 'Probe Spirit',
      side: 'spirit',
      eraId: era.id,
      eraTitle: era.title,
      gender: 'female',
      strength: 2,
    };
    const probeAdversary: BalanceDeckCard = {
      ...probeSpirit,
      id: 'probe-strength-2-adversary',
      name: 'Probe Adversary',
      side: 'adversary',
      gender: 'male',
    };
    const grown = buildBalanceInput([...committedCards(), probeSpirit, probeAdversary], {
      targetTotal: grownTarget,
    });

    const check = checkById(checkBalance(grown), 'deck-totals');
    expect(check.passed, check.reason).toBe(true);
    expect(check.detail.spirit).toBe(grownTarget);
    expect(check.detail.adversary).toBe(grownTarget);
  });
});

describe('TheRisingBalanceGuard — a balance-breaking edit is rejected (the guard has teeth)', () => {
  it('rejects an edit that breaks a deck total', () => {
    // A spirit card below the maximum, so raising it always lifts the spirit
    // deck above the target.
    const victim = SPIRITS.find((spirit) => spirit.strength < 3);
    if (victim === undefined) {
      throw new Error('The committed spirit deck has no card below strength 3 to perturb.');
    }

    const report = checkBalance(
      perturbed({ [victim.id]: (victim.strength + 1) as BalanceStrength }),
    );

    expect(report.ok).toBe(false);
    expect(checkById(report, 'deck-totals').passed).toBe(false);
    expect(report.totals.spirit).toBeGreaterThan(TARGET_TOTAL);
  });

  it('rejects an edit that flattens an era chapter out of its bell shape', () => {
    const spiritEra = ERAS.find((era) => era.spiritIds.length > 0);
    if (spiritEra === undefined) {
      throw new Error('The committed data has no non-empty spirit era chapter to perturb.');
    }
    // Flatten the pack to all strength 1 so the mid strength stops being the mode.
    const flattened: Record<string, BalanceStrength> = {};
    for (const spiritId of spiritEra.spiritIds) {
      flattened[spiritId] = 1;
    }

    const report = checkBalance(perturbed(flattened));

    expect(report.ok).toBe(false);
    const check = checkById(report, 'bell-curve');
    expect(check.passed).toBe(false);
    expect(check.reason).toContain(`${spiritEra.id}:spirit`);
  });

  it('rejects an edit that erases the gender tilt', () => {
    const femaleIds = [...new Set(committedCards().map((card) => card.id))].filter(
      (id) => genderOf(id) === 'female',
    );
    expect(femaleIds.length).toBeGreaterThan(0);
    // Dropping every woman to strength 1 puts the women's mean below the men's.
    const flattened: Record<string, BalanceStrength> = {};
    for (const id of femaleIds) {
      flattened[id] = 1;
    }

    const report = checkBalance(perturbed(flattened));

    expect(report.ok).toBe(false);
    const check = checkById(report, 'gender-tilt');
    expect(check.passed).toBe(false);
    expect(Number(check.detail.delta)).toBeLessThanOrEqual(0);
  });

  it('rejects an edit that pushes one era to a Spirit-vs-Adversary delta of 2', () => {
    const { id, next, eraId } = raisingToDeltaOfTwo();

    const report = checkBalance(perturbed({ [id]: next }));

    expect(report.ok).toBe(false);
    const check = checkById(report, 'era-parity');
    expect(check.passed).toBe(false);
    expect(String(check.detail.eras)).toContain(`${eraId}:2`);
    expect(check.detail.maxAbsDelta).toBe(2);
  });
});
