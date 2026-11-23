/**
 * 1916: The Rising — the damage-exchange aftermath: absorption order, support
 * removal and the disposal destination
 * (RISE-0MWKP0N3Z008KVN9, parent RISE-0MWJO7YPR008DITC).
 *
 * ## Reshaped, not deleted
 *
 * This file used to pin the retired **attrition flag** module
 * (`VITE_RISING_FACE_OFF_ATTRITION`, winner absorbs loser, weakest-first). The
 * parent epic retires that ruleset outright and replaces it with a **symmetric
 * damage exchange**: both sides deal their participating strength and both
 * absorb the opposing side's, on a win or a loss. Rather than delete the file's
 * coverage, it now pins the replacement aftermath contract:
 *
 * - **AC3 — absorption order.** Incoming damage consumes the opposing
 *   **contested champion stack first**, weakest member first; only once the
 *   champion stack is reduced to zero and removed does any remainder spill to
 *   the opposing **contributing supporters**, weakest-first.
 * - **AC4 — support removal mirrors the champion.** A supporter reduced to zero
 *   leaves play **individually** — not as a whole stack — and under the
 *   disposing mechanic it carries the destination the champion would have had
 *   (the disposed winner's cards go to its deck, the loser's to its discard).
 * - **AC6 — both paths.** Every figure is asserted through
 *   {@link resolveBoardFaceOffs} *and* the immediate path
 *   ({@link resolveImmediateFaceOffs}); the two records must agree.
 *
 * ## Green contract
 *
 * The implementation landed in RISE-0MWKP0SOS003607R, so the pins are now plain
 * `it` specs: the symmetric damage exchange absorbs champion-first, spills to
 * the supporters and removes a zero-reduced supporter individually with the
 * destination its champion would have had.
 *
 * Boards come from the shared {@link buildAttritionBoard} fixture builder.
 *
 * @module tests/the-rising/TheRisingAttrition.test
 */

import { afterEach, describe, expect, it } from 'vitest';
import {
  resolveBoardFaceOffs,
  resolveImmediateFaceOffs,
} from '../../src/TheRisingRules';
import { createFaceOffRng } from '../../src/TheRisingFaceOffRng';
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
 * Resolve one fixture through **both** resolution paths under the shipped
 * defaults, so the aftermath under test is exactly the shipping ruleset.
 *
 * The shared path resolves the contested slot once (the other slots are
 * uncontested support rows); the immediate path resolves the same slot through
 * the placement that contested it.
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
 * AC3 — the champion stack absorbs first, weakest-first, and nothing spills
 * while it stands.
 *
 * Player (winner): champion stack `[strong 4, weak 1]` (base 5) + a strength-1
 * supporter = 6. Adversary (loser): champion 3 + supporter 1 = 4.
 *
 * The loser deals its 4: the champion stack absorbs it weakest-first — the
 * strength-1 member leaves and the strength-4 member is left at **1** — so no
 * damage reaches the supporter. The retired attrition arithmetic instead paid
 * the loser's **base** (3), leaving the strong member at 2.
 */
function championWeakestFirstBoard(): AttritionStack[] {
  return [
    stack('player', 0, [member('p-sup', 1)]),
    stack('player', CONTESTED_SLOT, [member('p-champ-strong', 4), member('p-champ-weak', 1)]),
    stack('adversary', CONTESTED_SLOT, [member('a-champ', 3)]),
    stack('adversary', CONTESTED_SLOT + 1, [member('a-sup', 1)]),
  ];
}

/**
 * AC3/AC4 — once the champion stack is gone, the remainder spills to the
 * supporters weakest-first and removes a supporter **individually**.
 *
 * Player (winner): champion stack `[strong 3, weak 1]` (base 4) + supporter
 * stack `[weak 1, strong 3]` (support 4) = 8. Adversary (loser): champion 6.
 *
 * The loser deals its 6: the champion stack takes 4 (weak first, then strong)
 * and the remaining 2 spills to the supporters weakest-first — the strength-1
 * supporter is removed while the strength-3 supporter survives at **2**. The
 * retired model resolved this board as an attrition wipe that swept the whole
 * stack.
 */
function spillToSupportersBoard(): AttritionStack[] {
  return [
    stack('player', 0, [member('p-sup-weak', 1), member('p-sup-strong', 3)]),
    stack('player', CONTESTED_SLOT, [member('p-champ-strong', 3), member('p-champ-weak', 1)]),
    stack('adversary', CONTESTED_SLOT, [member('a-champ', 6)]),
  ];
}

/**
 * AC3 — the **losing** side's supporter is removed by the damage spill.
 *
 * Player (winner): champion 6. Adversary (loser): champion 1 + supporter 1.
 * The player deals its 6: the adversary champion absorbs 1 (removing it) and
 * the remaining 5 spills to the supporter, removing it too. The losing side's
 * removed supporter must carry the destination its champion would get — the
 * discard pile — rather than the winner's deck.
 */
function losingSupporterBoard(): AttritionStack[] {
  return [
    stack('player', CONTESTED_SLOT, [member('p-champ', 6)]),
    stack('adversary', CONTESTED_SLOT, [member('a-champ', 1)]),
    stack('adversary', CONTESTED_SLOT + 1, [member('a-sup', 1)]),
  ];
}

/**
 * AC6 — a champion stack of two equal strength-1 members takes one point of
 * damage, so only the seeded tie-break decides **which** member leaves.
 *
 * Player: champion stack `[tie-a 1, tie-b 1]` (base 2). Adversary: champion 1.
 * The player wins 2 > 1 and deals nothing that matters; the adversary deals its
 * 1, which removes exactly one of the two equal-weakest members.
 */
function equalStrengthTieBoard(): AttritionStack[] {
  return [
    stack('player', CONTESTED_SLOT, [member('p-tie-a', 1), member('p-tie-b', 1)]),
    stack('adversary', CONTESTED_SLOT, [member('a-champ', 1)]),
  ];
}

/** How many times `cardId` appears in `ids` — the "removed exactly once" check. */
function countOf(ids: readonly string[], cardId: string): number {
  return ids.filter((id) => id === cardId).length;
}

// ── Green fixtures: the red pins can only fail on an assertion ──

describe('damage-exchange aftermath — fixture sanity (green)', () => {
  const fixtures: ReadonlyArray<[string, () => AttritionStack[]]> = [
    ['champion weakest-first', championWeakestFirstBoard],
    ['spill to supporters', spillToSupportersBoard],
  ];

  it.each(fixtures)('resolves %s through both paths without a void or a drift', (_name, build) => {
    const { shared, faceOff, step } = resolveBoth(build());
    expect(shared.faceOffs).toHaveLength(1);
    expect(shared.faceOffs[0].slotIndex).toBe(CONTESTED_SLOT);
    expect(shared.voidedSlots).toEqual([]);
    // Both paths share the resolver, so this agreement must hold before and
    // after the new model lands — it is never a red pin.
    expect(step.playerTotal).toBe(faceOff.playerTotal);
    expect(step.adversaryTotal).toBe(faceOff.adversaryTotal);
    expect([...step.removedCardIds].sort()).toEqual([...faceOff.removedCardIds].sort());
    // The supporter stack really is a contributing helper of the contested slot.
    expect(faceOff.playerSupport.totalStrength).toBeGreaterThan(0);
    expect(faceOff.playerSupport.helpers[0]?.slotIndex).toBe(0);
  });
});

// ── AC3: absorption order (champion first, then supporters) ──

describe('damage-exchange aftermath — absorption order (AC3)', () => {
  it('consumes the champion stack weakest-first and spills nothing while it stands', () => {
    const { faceOff, shared } = resolveBoth(championWeakestFirstBoard());

    // Weakest-first inside the champion stack: the strength-1 member is gone and
    // the strength-4 member is left at 1 (strongest-first would leave the weak
    // member and remove the strong one).
    expect(faceOff.removedCardIds).toContain('p-champ-weak');
    const strongAfter = shared.swept.cards.find((entry) => entry.cardId === 'p-champ-strong');
    expect(strongAfter?.strength).toBe(1);
    // No spill: the untouched supporter stays at its full strength.
    expect(shared.swept.cards.find((entry) => entry.cardId === 'p-sup')?.strength).toBe(1);
    expect(faceOff.removedCardIds).not.toContain('p-sup');
  });

  it('spills to the supporters weakest-first only after the champion stack is removed', () => {
    const { faceOff, shared } = resolveBoth(spillToSupportersBoard());

    // The champion stack takes the first four points (weak then strong), so both
    // champion members leave; the remaining two spill to the support stack.
    expect(faceOff.removedCardIds).toContain('p-champ-weak');
    expect(faceOff.removedCardIds).toContain('p-champ-strong');
    // Weakest-first among the supporters: the strength-1 helper is removed and
    // the strength-3 helper survives at 2 (strongest-first would leave it at 1).
    expect(faceOff.removedCardIds).toContain('p-sup-weak');
    expect(faceOff.removedCardIds).not.toContain('p-sup-strong');
    expect(boardShape(shared.swept.cards)).toEqual(['p-sup-strong:2']);
  });

  it('applies the same champion-first spill on the immediate path (AC3, AC6)', () => {
    const { immediate } = resolveBoth(spillToSupportersBoard());

    expect(boardShape(immediate.board.cards)).toEqual(['p-sup-strong:2']);
  });
});

// ── AC4: a supporter is removed individually, with the champion's destination ──

describe('damage-exchange aftermath — support removal mirrors the champion (AC4)', () => {
  it('removes a zero-reduced supporter individually, leaving the rest of the stack', () => {
    const { faceOff, shared } = resolveBoth(spillToSupportersBoard());

    // The support **stack** is not swept whole: only the supporter the damage
    // actually took to zero leaves; its stack-mate survives at reduced strength.
    expect(faceOff.removedCardIds).toContain('p-sup-weak');
    expect(faceOff.removedCardIds).not.toContain('p-sup-strong');
    expect(shared.swept.cards.find((entry) => entry.cardId === 'p-sup-strong')?.strength).toBe(2);
  });

  it('sends a removed winning supporter to the deck, as a champion would be (AC4)', () => {
    // Under `instantFaceOff` the disposed winner's cards leave to its draw deck.
    // A winning supporter the damage removed must follow the champion's
    // destination rather than being swept to the loser's discard pile.
    const { step } = resolveBoth(spillToSupportersBoard(), 'instantFaceOff');

    expect(step.removedCardIds).toContain('p-sup-weak');
    expect(step.disposals).toContainEqual({
      cardId: 'p-sup-weak',
      side: 'player',
      destination: 'deck',
    });
  });

  it('carries the supporter removal onto the immediate board (AC4, AC6)', () => {
    const { step, immediate } = resolveBoth(spillToSupportersBoard());

    expect(step.removedCardIds).toContain('p-sup-weak');
    expect(boardShape(immediate.board.cards)).toEqual(['p-sup-strong:2']);
  });

  it('reports a damaged supporter at its own slot with its reduced strength (AC2)', () => {
    const { step } = resolveBoth(spillToSupportersBoard());

    // The surviving supporter keeps the strength the spill left it with, and
    // the record names its **own** adjacent slot so the fold persists the
    // reduction where the card actually stands.
    expect(step.strengthReductions).toContainEqual({
      cardId: 'p-sup-strong',
      side: 'player',
      slotIndex: 0,
      stackIndex: 1,
      strengthBefore: 3,
      strengthAfter: 2,
    });
  });
});

// ── AC3: disposal destinations for a removed supporter ──────

describe('damage-exchange aftermath — disposal destinations (AC3)', () => {
  it('sends a removed losing supporter to the discard pile, as its champion would', () => {
    const { step } = resolveBoth(losingSupporterBoard(), 'instantFaceOff');

    // The losing champion and its supporter both leave to the loser's discard
    // pile; the removed supporter is recorded once and follows its champion.
    expect(step.removedCardIds).toContain('a-sup');
    expect(step.disposals).toContainEqual({
      cardId: 'a-sup',
      side: 'adversary',
      destination: 'discard',
    });
    expect(step.disposals).toContainEqual({
      cardId: 'a-champ',
      side: 'adversary',
      destination: 'discard',
    });
  });

  it('records the losing supporter exactly once, even when damage and sweep both target it', () => {
    const { faceOff, shared, step } = resolveBoth(losingSupporterBoard());

    // The supporter is removed by the damage spill AND named by the losing
    // side's support sweep; the removal set must still hold it once.
    expect(countOf(faceOff.removedCardIds, 'a-sup')).toBe(1);
    expect(countOf(shared.removedCardIds, 'a-sup')).toBe(1);
    expect(countOf(step.removedCardIds, 'a-sup')).toBe(1);
  });
});

// ── AC5: the slot-0 shift decision reads whichever stack survives ──

describe('damage-exchange aftermath — slot-0 survival decisions (AC5)', () => {
  afterEach(() => {
    resetSlot0ShiftOverride();
  });

  it('holds slot 0 (no shift) when the winning stack survives the exchange', () => {
    setSlot0ShiftOverride(true);
    const board = buildAttritionBoard([
      stack('player', 0, [member('p-champ', 2)]),
      stack('adversary', 0, [member('a-champ', 1)]),
    ]);

    const immediate = resolveImmediateFaceOffs(board, { side: 'player', slotIndex: 0 });
    const step = immediate.steps[0]!;

    expect(step.outcome).toBe('player');
    // The winner survives at reduced strength and keeps slot 0: no both-card VP,
    // no shift, and no cascade re-resolves the same contest.
    expect(step.shifted).toBe(false);
    expect(step.bothCardVp).toBe(false);
    expect(step.ownStrengthVp).toBe(0);
    expect(boardShape(immediate.board.cards)).toEqual(['p-champ:1']);
  });

  it('shifts when the winning stack the damage left would not hold slot 0', () => {
    setSlot0ShiftOverride(true);
    const board = buildAttritionBoard([
      stack('player', 0, [member('p-a', 1), member('p-b', 1), member('p-c', 1)]),
      stack('player', 1, [member('p-sup', 2)]),
      stack('adversary', 0, [member('a-champ', 3)]),
    ]);

    const shared = resolveBoardFaceOffs(board).faceOffs[0]!;
    const immediate = resolveImmediateFaceOffs(board, { side: 'player', slotIndex: 0 });
    const step = immediate.steps[0]!;

    // Player 3 + support 2 = 5 beats the adversary's 3, but the adversary's 3
    // damage removes the whole winning champion stack: neither contested side
    // survives, so the slot-0 rule clears both stacks and shifts.
    expect(step.outcome).toBe('player');
    expect(step.shifted).toBe(true);
    // The own-stack (both-card) award is retired (Q9/AC4): a shifting win scores
    // the ordinary damage-based award, which here is a **mutual wipe**'s 0 — the
    // winning champion stack was destroyed by the exchange (Q8).
    expect(step.bothCardVp).toBe(false);
    expect(step.ownStrengthVp).toBe(0);
    expect(step.playerVp).toBe(0);
    expect(step.vpBasisCardIds).toEqual([]);
    // The uncontested supporter slides into the slot the cleared contest left.
    expect(boardShape(immediate.board.cards)).toEqual(['p-sup:2']);
    // The immediate path copies the shared exchange verbatim — it never
    // re-derives absorption (AC5).
    expect(step.exchange).toEqual(shared.exchange);
  });
});

// ── AC6: seeded equal-strength tie-breaks ───────────────────

describe('damage-exchange aftermath — seeded equal-strength tie-breaks (AC6)', () => {
  it('chooses the same equal-strength member for the same seed on both paths', () => {
    const board = buildAttritionBoard(equalStrengthTieBoard());

    const shared = resolveBoardFaceOffs(board, {
      rng: createFaceOffRng(0, CONTESTED_SLOT),
    }).faceOffs[0]!;
    const step = resolveImmediateFaceOffs(
      board,
      { side: 'player', slotIndex: CONTESTED_SLOT },
      { seed: 0 },
    ).steps[0]!;

    const sharedChoice = shared.removedCardIds.filter((id) => id.startsWith('p-tie-'));
    const stepChoice = step.removedCardIds.filter((id) => id.startsWith('p-tie-'));
    expect(sharedChoice).toHaveLength(1);
    expect(stepChoice).toEqual(sharedChoice);
  });

  it('replays the same removal for a repeated seed and lets the seed select either member', () => {
    const board = buildAttritionBoard(equalStrengthTieBoard());
    const chosen = new Set<string>();

    for (let seed = 0; seed < 8; seed += 1) {
      const resolve = () =>
        resolveBoardFaceOffs(board, { rng: createFaceOffRng(seed, CONTESTED_SLOT) })
          .faceOffs[0]!.removedCardIds.filter((id) => id.startsWith('p-tie-'));

      const first = resolve();
      expect(first).toHaveLength(1);
      // Deterministic: the same board and seed replay the same tie-break.
      expect(resolve()).toEqual(first);
      chosen.add(first[0]!);
    }

    // The seed really is consulted: across seeds both equal members can be the
    // one the exchange removes (neither is hard-coded as the favourite).
    expect([...chosen].sort()).toEqual(['p-tie-a', 'p-tie-b']);
  });
});
