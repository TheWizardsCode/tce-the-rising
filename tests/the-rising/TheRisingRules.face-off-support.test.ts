/**
 * 1916: The Rising — face-off arithmetic: full-strength support, the symmetric
 * damage exchange and the damage-based victory points
 * (RISE-0MWKP0N3Z008KVN9, parent RISE-0MWJO7YPR008DITC).
 *
 * ## What supersedes what
 *
 * The parent epic replaces the passive, capped support model. Under the shipped
 * `evaluateSupportBonus` a supporting stack contributes a **capped** bonus
 * (`min(+2, ceil(sum / 2))`), only the **winner** pays attrition damage, the
 * losing side is attenuated, and VP is the losing stack's **base** strength.
 * The new contract is a symmetric damage exchange:
 *
 * - **AC1 — full-strength totals.** A side's total is its contested champion
 *   stack's summed base strength **plus every contributing supporter's full
 *   base strength** (no `+2` cap). A `3 + 1 + 1` side totals **5**, not 4.
 * - **AC2 — symmetric damage.** Each side deals damage equal to its own
 *   participating strength and absorbs the opposing side's participating
 *   strength, **whether it won or lost** the total comparison.
 * - **AC5 — damage-based VP.** The winning side scores the summed **base**
 *   strength of the opposing cards **actually removed** (champion + support).
 *   An exact tie scores nothing.
 * - **AC6 — both paths.** Every figure is asserted through
 *   {@link resolveBoardFaceOffs} *and* the immediate path
 *   ({@link resolveImmediateFaceOffs}), and the two records must agree.
 *
 * ## Red contract (AC7)
 *
 * Each new-contract spec is authored **red** with Vitest's `it.fails` — the
 * repo's test-first convention (RISE-0MV5QQZDD00112QN) — and flips to a plain
 * `it` when the implementation children land. Every pin is a number assertion,
 * so the red state is an assertion failure **naming the pinned figure**, never
 * an import or type error: the boards are real, the functions exist, and the
 * green `fixtures` block below proves each board resolves exactly as the pins
 * assume. With `it.fails` the suite stays green while the contract is red,
 * which is the only way a red contract may be committed (AC7: "nothing is
 * committed until the suite is green").
 *
 * Boards come from the shared {@link buildAttritionBoard} fixture builder, so a
 * card's strength, years and stack position are stated here rather than read
 * from roster data.
 *
 * @module tests/the-rising/TheRisingRules.face-off-support.test
 */

import { describe, expect, it } from 'vitest';
import {
  resolveBoardFaceOffs,
  resolveImmediateFaceOffs,
} from '../../src/TheRisingRules';
import {
  buildAttritionBoard,
  type AttritionMember,
  type AttritionStack,
} from './attritionFixtures';

/** The contested slot of every fixture (a non-zero slot: no slot-0 shift). */
const CONTESTED_SLOT = 1;

/** One adult window shared by every fixture card, so every neighbour is eligible. */
const ADULT_YEARS = { birthYear: 1100, deathYear: 1200 } as const;

/** A fixture member at the shared adult window. */
function member(cardId: string, strength: number): AttritionMember {
  return { cardId, strength, ...ADULT_YEARS };
}

/** A fixture stack at the shared adult window. */
function stack(
  side: AttritionStack['side'],
  slotIndex: number,
  members: readonly AttritionMember[],
): AttritionStack {
  return { side, slotIndex, members };
}

/** The progression mechanic the immediate path resolves under. */
type Mechanic = 'progressiveFaceOff' | 'instantFaceOff';

/**
 * Resolve one fixture through **both** resolution paths.
 *
 * The shared path resolves the contested slot once (the other slots are
 * uncontested support rows); the immediate path resolves the same slot through
 * the placement that contested it. Both are driven with the shipped defaults so
 * the aftermatch under test is exactly the shipping ruleset.
 */
function resolveBoth(stacks: readonly AttritionStack[], mechanic: Mechanic = 'progressiveFaceOff') {
  const board = buildAttritionBoard(stacks);
  const shared = resolveBoardFaceOffs(board);
  const faceOff = shared.faceOffs.find((entry) => entry.slotIndex === CONTESTED_SLOT);
  if (!faceOff) {
    throw new Error('fixture must contest slot 1 so both paths resolve it');
  }
  const immediate = resolveImmediateFaceOffs(
    board,
    { side: 'player', slotIndex: CONTESTED_SLOT },
    { mechanic },
  );
  const step = immediate.steps.find((entry) => entry.slotIndex === CONTESTED_SLOT);
  if (!step) {
    throw new Error('fixture must produce an immediate step for slot 1');
  }
  return { board, shared, faceOff, immediate, step };
}

/** A board read-out that ignores card order: `id:strength`, sorted. */
function boardShape(cards: readonly { cardId: string; strength: number }[]): string[] {
  return cards.map((entry) => `${entry.cardId}:${entry.strength}`).sort();
}

// ── Fixtures ────────────────────────────────────────────────

/**
 * AC1 — a `3 + 1 + 1` side.
 *
 * The champion stack is base 3; its adjacent stack holds two strength-1
 * supporters, so the supporting strength is 2 — the figure the retired
 * arithmetic halves and caps to `+1`, giving a total of 4 instead of 5.
 */
function fullStrengthBoard(): AttritionStack[] {
  return [
    stack('player', 0, [member('p-sup-a', 1), member('p-sup-b', 1)]),
    stack('player', CONTESTED_SLOT, [member('p-champ', 3)]),
    stack('adversary', CONTESTED_SLOT, [member('a-champ', 2)]),
  ];
}

/**
 * AC2 — a contest the player loses, where the player still damages the winner.
 *
 * Player: champion 3 + supporter 2 = 5. Adversary: champion 5 + supporter 1 = 6.
 * Under the symmetric exchange the adversary **wins** 6 > 5 yet its champion
 * (5) is removed by the player's 5 damage, and the player's whole force
 * (3 + 2) is removed by the adversary's 6 damage (1 discarded). The retired
 * model instead left the adversary champion standing and only paid the loser's
 * base strength.
 */
function symmetricDamageBoard(): AttritionStack[] {
  return [
    stack('player', 0, [member('p-sup', 2)]),
    stack('player', CONTESTED_SLOT, [member('p-champ', 3)]),
    stack('adversary', CONTESTED_SLOT, [member('a-champ', 5)]),
    stack('adversary', CONTESTED_SLOT + 1, [member('a-sup', 1)]),
  ];
}

/**
 * AC5 — a win that removes the opponent's champion **and** supporter.
 *
 * Player: champion 7 + supporter 1 = 8. Adversary: champion 4 + supporter 3 = 7.
 * The player wins and removes the adversary's 4 + 3, so the damage-based VP is
 * **7** — not the champion-only base of 4 the retired rule scored.
 */
function vpBasisBoard(): AttritionStack[] {
  return [
    stack('player', 0, [member('p-sup', 1)]),
    stack('player', CONTESTED_SLOT, [member('p-champ', 7)]),
    stack('adversary', CONTESTED_SLOT, [member('a-champ', 4)]),
    stack('adversary', CONTESTED_SLOT + 1, [member('a-sup', 3)]),
  ];
}

/** AC5 — an exact tie: equal totals, mutual destruction, no VP either way. */
function exactTieBoard(): AttritionStack[] {
  return [
    stack('player', CONTESTED_SLOT, [member('p-champ', 3)]),
    stack('adversary', CONTESTED_SLOT, [member('a-champ', 3)]),
  ];
}

// ── Green fixtures: the red pins can only fail on an assertion ──

describe('face-off arithmetic — fixture sanity (green)', () => {
  const fixtures: ReadonlyArray<[string, () => AttritionStack[]]> = [
    ['full-strength totals', fullStrengthBoard],
    ['symmetric damage', symmetricDamageBoard],
    ['VP basis', vpBasisBoard],
    ['exact tie', exactTieBoard],
  ];

  it.each(fixtures)('resolves %s through both paths without a void or a drift', (_name, build) => {
    const { shared, faceOff, step } = resolveBoth(build());
    // Exactly one contested slot, so the pins are attributable to it alone.
    expect(shared.faceOffs).toHaveLength(1);
    expect(shared.faceOffs[0].slotIndex).toBe(CONTESTED_SLOT);
    expect(shared.voidedSlots).toEqual([]);
    // Both resolution paths must agree on the read-out; a drift is a defect,
    // not a red pin, so this stays green whatever the arithmetic becomes.
    expect(step.playerTotal).toBe(faceOff.playerTotal);
    expect(step.adversaryTotal).toBe(faceOff.adversaryTotal);
    expect(step.playerSupport).toEqual(faceOff.playerSupport);
    expect(step.adversarySupport).toEqual(faceOff.adversarySupport);
    expect([...step.removedCardIds].sort()).toEqual([...faceOff.removedCardIds].sort());
    // The support read-out is well formed: at most two helpers, one per side,
    // each an adjacent stack that actually contributed strength.
    for (const support of [faceOff.playerSupport, faceOff.adversarySupport]) {
      expect(support.helpers.length).toBeLessThanOrEqual(2);
      expect(support.totalStrength).toBe(
        support.helpers.reduce((sum, helper) => sum + helper.strength, 0),
      );
    }
  });

  it('builds the AC1 board as 3 + 1 + 1 = 5 supporting the contested slot', () => {
    // The read-out sums the helper stack (2) — only the retired `bonus` halves
    // and caps it; this sanity pin keeps the fixture's own figures honest.
    const { faceOff } = resolveBoth(fullStrengthBoard());
    expect(faceOff.playerBaseStrength).toBe(3);
    expect(faceOff.playerSupport.totalStrength).toBe(2);
    expect(faceOff.playerSupport.helperIds).toHaveLength(1);
    expect(faceOff.adversarySupport.totalStrength).toBe(0);
  });
});

// ── AC1: full-strength totals (no +2 cap) ───────────────────

describe('face-off arithmetic — full-strength support totals (AC1)', () => {
  it.fails('totals the 3 + 1 + 1 side as 5 on the shared path, not the retired 4', () => {
    const { faceOff } = resolveBoth(fullStrengthBoard());

    // AC1: every contributing supporter adds its full base strength.
    expect(faceOff.playerSupport.bonus).toBe(2);
    expect(faceOff.playerTotal).toBe(5);
    expect(faceOff.playerTotal).toBe(
      faceOff.playerBaseStrength + faceOff.playerSupport.totalStrength,
    );
    // The opposing side is unchanged: a bare champion of 2.
    expect(faceOff.adversaryTotal).toBe(2);
    expect(faceOff.outcome).toBe('player');
  });

  it.fails('totals the same 5 on the immediate path, so the paths cannot drift (AC1, AC6)', () => {
    const { step } = resolveBoth(fullStrengthBoard());

    expect(step.playerSupport.bonus).toBe(2);
    expect(step.playerTotal).toBe(5);
    expect(step.playerTotal).toBe(step.playerBaseStrength + step.playerSupport.totalStrength);
    expect(step.adversaryTotal).toBe(2);
    expect(step.winner).toBe('player');
  });
});

// ── AC2: the symmetric damage exchange ──────────────────────

describe('face-off arithmetic — symmetric damage exchange (AC2)', () => {
  it.fails('removes the winning champion too: the loser deals its participating strength', () => {
    const { faceOff, shared } = resolveBoth(symmetricDamageBoard());

    // The player loses the total (5 < 6) but still deals its 5: the adversary
    // champion (5) is removed by exactly the player's participating strength.
    expect(faceOff.playerTotal).toBe(5);
    expect(faceOff.adversaryTotal).toBe(6);
    expect(faceOff.outcome).toBe('adversary');
    expect(faceOff.removedCardIds).toContain('a-champ');
    // The adversary deals its 6: the player champion (3) and supporter (2)
    // absorb 5 and 1 is discarded, so the whole player force leaves.
    expect(boardShape(shared.swept.cards)).toEqual(['a-sup:1']);
    expect(faceOff.removedCardIds).toContain('p-champ');
    expect(faceOff.removedCardIds).toContain('p-sup');
  });

  it.fails('applies the same symmetric exchange on the immediate path (AC2, AC6)', () => {
    const { step, immediate } = resolveBoth(symmetricDamageBoard());

    expect(step.playerTotal).toBe(5);
    expect(step.adversaryTotal).toBe(6);
    expect(step.outcome).toBe('adversary');
    expect(step.removedCardIds).toContain('a-champ');
    expect(step.removedCardIds).toContain('p-champ');
    expect(step.removedCardIds).toContain('p-sup');
    // The surviving board agrees with the shared resolver's `swept` board.
    expect(boardShape(immediate.board.cards)).toEqual(['a-sup:1']);
  });
});

// ── AC5: damage-based victory points ────────────────────────

describe('face-off arithmetic — damage-based victory points (AC5)', () => {
  it.fails('scores the summed base strength of every opposing card actually removed (7)', () => {
    const { faceOff } = resolveBoth(vpBasisBoard());

    // The adversary loses its champion (4) and its supporter (3): the winner
    // scores the force it actually removed, 7 — not the champion-only 4.
    expect(faceOff.removedCardIds).toContain('a-champ');
    expect(faceOff.removedCardIds).toContain('a-sup');
    expect(faceOff.playerVp).toBe(7);
    expect(faceOff.adversaryVp).toBe(0);
    // The winner still pays the loser's participating strength (the loser's
    // full 7 removes the player champion of 7); the supporter survives at 1.
    expect(faceOff.adversaryTotal).toBe(7);
  });

  it.fails('scores the same 7 on the immediate path (AC5, AC6)', () => {
    const { step, immediate } = resolveBoth(vpBasisBoard());

    expect(step.playerVp).toBe(7);
    expect(step.adversaryVp).toBe(0);
    expect(step.removedCardIds).toContain('a-champ');
    expect(step.removedCardIds).toContain('a-sup');
    expect(boardShape(immediate.board.cards)).toEqual(['p-sup:1']);
  });

  it('scores nothing on an exact tie (AC5) — preserved, not red', () => {
    // This invariant survives the damage-based VP change: a level contest is a
    // mutual destruction and neither side scores anything.
    const { faceOff, step } = resolveBoth(exactTieBoard());

    expect(faceOff.outcome).toBe('tie');
    expect(faceOff.playerVp).toBe(0);
    expect(faceOff.adversaryVp).toBe(0);
    expect(step.outcome).toBe('tie');
    expect(step.playerVp).toBe(0);
    expect(step.adversaryVp).toBe(0);
  });
});
