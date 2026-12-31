/**
 * 1916: The Rising — face-off arithmetic: full-strength support, the symmetric
 * damage exchange and the damage-based victory points
 * (RISE-0MWKP0N3Z008KVN9 + RISE-0MWKP0U1U008KN6T, parent
 * RISE-0MWJO7YPR008DITC).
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
 *   An exact tie scores nothing, the losing side always scores nothing, and a
 *   **mutual wipe** — the exchange destroyed the winning side's own contested
 *   stack too — scores nothing (Q8). Slot 0 scores identically: the legacy
 *   own-stack both-card award is retired (Q9).
 * - **AC6 — both paths.** Every figure is asserted through
 *   {@link resolveBoardFaceOffs} *and* the immediate path
 *   ({@link resolveImmediateFaceOffs}), and the two records must agree.
 *
 * ## Red contract (AC7)
 *
 * Child 1 authored each new-contract spec **red** with Vitest's `it.fails` —
 * the repo's test-first convention (RISE-0MV5QQZDD00112QN). Every pin was a
 * number assertion, so the red state was an assertion failure **naming the
 * pinned figure**, never an import or type error: the boards are real, the
 * functions exist, and the green `fixtures` block below proves each board
 * resolves exactly as the pins assume. This child (RISE-0MWKP0U1U008KN6T) flipped
 * the VP pins to plain `it` specs once the damage-based award and the Q8 mutual
 * wipe landed, adjusting the `7` fixture to a winner whose own stack survives.
 *
 * Boards come from the shared {@link buildAttritionBoard} fixture builder, so a
 * card's strength, years and stack position are stated here rather than read
 * from roster data.
 *
 * @module tests/the-rising/TheRisingRules.face-off-support.test
 */

import { afterEach, describe, expect, it } from 'vitest';
import {
  resolveBoardFaceOffs,
  resolveImmediateFaceOffs,
} from '../../src/TheRisingRules';
import {
  resetSlot0ShiftOverride,
  setSlot0ShiftOverride,
} from '../../src/TheRisingSlot0Shift';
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
 * Player: champion 9 + supporter 1 = 10. Adversary: champion 4 + supporter
 * 3 = 7. The player wins and removes the adversary's 4 + 3, so the damage-based
 * VP is **7** — not the champion-only base of 4 the retired rule scored. The
 * player champion (9) absorbs the adversary's 7 damage and survives at 2, so
 * this is **not** a mutual wipe (Q8): the winner's own contested stack is still
 * standing when the VP is awarded.
 */
function vpBasisBoard(): AttritionStack[] {
  return [
    stack('player', 0, [member('p-sup', 1)]),
    stack('player', CONTESTED_SLOT, [member('p-champ', 9)]),
    stack('adversary', CONTESTED_SLOT, [member('a-champ', 4)]),
    stack('adversary', CONTESTED_SLOT + 1, [member('a-sup', 3)]),
  ];
}

/**
 * AC2/Q8 — a win the exchange turns into a **mutual wipe**.
 *
 * Player: champion stack `1 + 1` plus supporter 1 = 3. Adversary: champion
 * 2. The player wins the total (3 > 2) and removes the adversary champion, but
 * the adversary's 2 damage destroys **both** player champion members — the
 * winning stack is wiped in its own win, so the damage-based award is `0`
 * (only the player supporter, untouched by damage, survives).
 */
function mutualWipeBoard(): AttritionStack[] {
  return [
    stack('player', 0, [member('p-sup', 1)]),
    stack('player', CONTESTED_SLOT, [member('p-champ-a', 1), member('p-champ-b', 1)]),
    stack('adversary', CONTESTED_SLOT, [member('a-champ', 2)]),
  ];
}

/** AC5 — an exact tie: equal totals, mutual destruction, no VP either way. */
function exactTieBoard(): AttritionStack[] {
  return [
    stack('player', CONTESTED_SLOT, [member('p-champ', 3)]),
    stack('adversary', CONTESTED_SLOT, [member('a-champ', 3)]),
  ];
}

/**
 * RISE-0MYAKPLLV00642HQ — the reported board: attacker 2 vs champion 2 + supporter 1.
 *
 * The player contests with a lone strength-2 champion; the defender's champion
 * is strength 2 with a strength-1 adjacent supporter, so the defender wins the
 * total 3 > 2 while its champion's effective strength is exactly the attacker's
 * 2 dealt damage — the documented exchange removes **both** champions and
 * leaves the untouched supporter standing in its own adjacent slot.
 */
function reportedSupportBoard(): AttritionStack[] {
  return [
    stack('player', CONTESTED_SLOT, [member('p-champ', 2)]),
    stack('adversary', CONTESTED_SLOT, [member('a-champ', 2)]),
    stack('adversary', CONTESTED_SLOT + 1, [member('a-sup', 1)]),
  ];
}

// ── Green fixtures: the red pins can only fail on an assertion ──

describe('face-off arithmetic — fixture sanity (green)', () => {
  const fixtures: ReadonlyArray<[string, () => AttritionStack[]]> = [
    ['full-strength totals', fullStrengthBoard],
    ['symmetric damage', symmetricDamageBoard],
    ['VP basis', vpBasisBoard],
    ['mutual wipe', mutualWipeBoard],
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
  it('totals the 3 + 1 + 1 side as 5 on the shared path, not the retired 4', () => {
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

  it('totals the same 5 on the immediate path, so the paths cannot drift (AC1, AC6)', () => {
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
  it('removes the winning champion too: the loser deals its participating strength', () => {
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

  it('applies the same symmetric exchange on the immediate path (AC2, AC6)', () => {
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

/**
 * The pins below were authored **red** by child 1
 * (RISE-0MWKP0N3Z008KVN9) with Vitest's `it.fails`; this child flipped them to
 * real assertions. The VP basis and the mutual-wipe rule (Q8) land together, so
 * the fixture that carries the `7` award was adjusted to a winner whose own
 * contested stack survives — the same board, with a stronger champion.
 */
describe('face-off arithmetic — damage-based victory points (AC5)', () => {
  it('scores the summed base strength of every opposing card actually removed (7)', () => {
    const { faceOff } = resolveBoth(vpBasisBoard());

    // The adversary loses its champion (4) and its supporter (3): the winner
    // scores the force it actually removed, 7 — not the champion-only 4.
    expect(faceOff.removedCardIds).toContain('a-champ');
    expect(faceOff.removedCardIds).toContain('a-sup');
    expect(faceOff.playerVp).toBe(7);
    expect(faceOff.adversaryVp).toBe(0);
    // The per-side removed-strength read-out the adversary policy prices its
    // own loss and denial value from (RISE-0MWKP0VFI00569W9 AC3): the player
    // removes nothing here, the adversary loses its 4 + 3.
    expect(faceOff.playerRemovedStrength).toBe(0);
    expect(faceOff.adversaryRemovedStrength).toBe(7);
    // The award's basis names exactly the removed opposing cards (AC5).
    expect([...faceOff.vpBasisCardIds!].sort()).toEqual(['a-champ', 'a-sup']);
    // The winner still pays the loser's participating strength (the loser's
    // full 7 leaves the player champion of 9 standing at 2).
    expect(faceOff.adversaryTotal).toBe(7);
  });

  it('scores the same 7 on the immediate path (AC5, AC6)', () => {
    const { step, immediate } = resolveBoth(vpBasisBoard());

    expect(step.playerVp).toBe(7);
    expect(step.adversaryVp).toBe(0);
    expect([...step.vpBasisCardIds!].sort()).toEqual(['a-champ', 'a-sup']);
    expect(step.removedCardIds).toContain('a-champ');
    expect(step.removedCardIds).toContain('a-sup');
    expect(boardShape(immediate.board.cards)).toEqual(['p-champ:2', 'p-sup:1']);
  });

  it('scores nothing on an exact tie (AC5) — preserved, not red', () => {
    // This invariant survives the damage-based VP change: a level contest is a
    // mutual destruction and neither side scores anything.
    const { faceOff, step } = resolveBoth(exactTieBoard());

    expect(faceOff.outcome).toBe('tie');
    expect(faceOff.playerVp).toBe(0);
    expect(faceOff.adversaryVp).toBe(0);
    expect(faceOff.vpBasisCardIds).toEqual([]);
    expect(step.outcome).toBe('tie');
    expect(step.playerVp).toBe(0);
    expect(step.adversaryVp).toBe(0);
    expect(step.vpBasisCardIds).toEqual([]);
  });
});

// ── AC2/Q8: a mutual wipe scores nothing ────────────────────

describe('face-off arithmetic — mutual wipe scores nothing (AC2, Q8)', () => {
  it('awards no VP when the exchange destroys the winning stack too (shared path)', () => {
    const { faceOff } = resolveBoth(mutualWipeBoard());

    // The player wins the total 3 > 2, so only the player could score — but the
    // adversary's 2 damage destroyed both members of the winning champion
    // stack, so the win is a mutual wipe and scores nothing (Q8).
    expect(faceOff.outcome).toBe('player');
    expect(faceOff.playerVp).toBe(0);
    expect(faceOff.adversaryVp).toBe(0);
    expect(faceOff.vpBasisCardIds).toEqual([]);
    // The removed opposing card is still recorded — the award is what vanishes.
    expect(faceOff.removedCardIds).toContain('a-champ');
    expect(faceOff.removedCardIds).toContain('p-champ-a');
    expect(faceOff.removedCardIds).toContain('p-champ-b');
  });

  it('awards no VP on the immediate path either (AC2, AC6)', () => {
    const { step, immediate } = resolveBoth(mutualWipeBoard());

    expect(step.outcome).toBe('player');
    expect(step.playerVp).toBe(0);
    expect(step.adversaryVp).toBe(0);
    expect(step.vpBasisCardIds).toEqual([]);
    expect(immediate.playerVpGained).toBe(0);
    expect(immediate.adversaryVpGained).toBe(0);
    // Only the winning side's untouched supporter is left on the board.
    expect(boardShape(immediate.board.cards)).toEqual(['p-sup:1']);
  });

  it('awards the loser nothing even when it destroyed the winning champion (AC2)', () => {
    // Player loses 5 < 6: it removes the adversary champion (5), but the losing
    // side never scores — only the total-comparison winner has a VP award.
    const { faceOff } = resolveBoth(symmetricDamageBoard());

    expect(faceOff.outcome).toBe('adversary');
    expect(faceOff.playerVp).toBe(0);
    // The adversary also lost its own champion to the losing side's damage, so
    // its win is a mutual wipe and it scores nothing either (Q8).
    expect(faceOff.adversaryVp).toBe(0);
  });
});

// ── RISE-0MYAKPLLV00642HQ: attack 2 vs champion 2 + supporter 1 ──

describe('face-off arithmetic — attack 2 vs champion 2 + supporter 1 (RISE-0MYAKPLLV00642HQ)', () => {
  it('removes both contested champions and leaves the supporter standing, on both paths', () => {
    const { faceOff, step, immediate } = resolveBoth(reportedSupportBoard());

    // The defender wins the total 3 > 2, but the attacker's 2 damage exactly
    // removes the defending champion, so the win is a mutual wipe.
    expect(faceOff.playerTotal).toBe(2);
    expect(faceOff.adversaryTotal).toBe(3);
    expect(faceOff.outcome).toBe('adversary');
    expect(faceOff.exchange.player.dealt).toBe(2);
    expect(faceOff.exchange.adversary.dealt).toBe(3);

    // The exchange's own removals: the defending champion absorbs 2 and leaves,
    // the attacker's stack leaves whole with 1 discarded; the supporter takes
    // no damage and is not swept (only the losing side is swept).
    expect(faceOff.exchange.player.discarded).toBe(1);
    expect(faceOff.exchange.adversary.discarded).toBe(0);
    expect(
      faceOff.exchange.adversary.absorbed.map((entry) =>
        `${entry.cardId}:${entry.strengthBefore}->${entry.strengthAfter}`),
    ).toEqual(['a-champ:2->0']);

    // Both champions leave, the supporter stays in its own adjacent slot.
    expect([...faceOff.removedCardIds].sort()).toEqual(['a-champ', 'p-champ']);
    expect([...step.removedCardIds].sort()).toEqual(['a-champ', 'p-champ']);
    expect(boardShape(immediate.board.cards)).toEqual(['a-sup:1']);

    // A mutual wipe awards nothing to either side.
    expect(faceOff.playerVp).toBe(0);
    expect(faceOff.adversaryVp).toBe(0);
    expect(step.playerVp).toBe(0);
    expect(step.adversaryVp).toBe(0);
  });
});

// ── AC4/Q9: slot 0 scores exactly like every other slot ─────

describe('face-off arithmetic — slot 0 has no own-stack award (AC4, Q9)', () => {
  afterEach(() => {
    resetSlot0ShiftOverride();
  });

  it('scores the ordinary damage-based award at slot 0, never the winner\'s own stack', () => {
    // Flag off (the shipped default): slot 0 is an ordinary slot. Player 3
    // removes the adversary champion (1) and keeps its own stack, so the award
    // is the removed opposing base strength — 1 — with no own-stack addition.
    const board = buildAttritionBoard([
      stack('player', 0, [member('p-champ', 3)]),
      stack('adversary', 0, [member('a-champ', 1)]),
    ]);
    const step = resolveImmediateFaceOffs(board, { side: 'player', slotIndex: 0 }).steps[0]!;

    expect(step.winner).toBe('player');
    expect(step.playerVp).toBe(1);
    expect(step.ownStrengthVp).toBe(0);
    expect(step.bothCardVp).toBe(false);
    expect(step.vpBasisCardIds).toEqual(['a-champ']);
  });

  it('awards no own-stack VP even when the slot-0 shift clears both stacks', () => {
    // Flag on: a slot-0 shift clears both contested stacks. The winning player
    // stack is destroyed by the exchange (a mutual wipe, Q8), so the step scores
    // nothing — and never the retired own-stack both-card award.
    setSlot0ShiftOverride(true);
    const board = buildAttritionBoard([
      stack('player', 0, [member('p-champ-a', 1), member('p-champ-b', 1)]),
      stack('player', 1, [member('p-sup', 2)]),
      stack('adversary', 0, [member('a-champ', 3)]),
    ]);
    const step = resolveImmediateFaceOffs(board, { side: 'player', slotIndex: 0 }).steps[0]!;

    expect(step.winner).toBe('player');
    expect(step.shifted).toBe(true);
    expect(step.playerVp).toBe(0);
    expect(step.ownStrengthVp).toBe(0);
    expect(step.bothCardVp).toBe(false);
    expect(step.vpBasisCardIds).toEqual([]);
  });
});
