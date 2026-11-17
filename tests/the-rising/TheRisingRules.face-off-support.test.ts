/**
 * Regression safety net for the reported **face-off support-bonus** bug
 * (RISE-0MWJNF5L10009M29, child RISE-0MWJP368S000IRVT).
 *
 * ## The report
 *
 * In the immediate face-off path a player spirit (base strength 2) contested an
 * adversary champion (strength 3) with a same-era, same-side neighbour stack
 * totalling strength **7** in the adjacent slot. The events log recorded the
 * support read-out (`totalStrength` 7), yet the visible end state looked like a
 * bare `3 > 2`: the spirit was destroyed and the adversary left at strength 1.
 *
 * ## What these specs pin
 *
 * The arithmetic was believed correct on inspection; this suite **proves** it
 * on the pure rules layer, so the conclusion cannot be re-litigated by a later
 * refactor:
 *
 * - AC1 — the immediate path totals the player side as
 *   `2 + min(SUPPORT_BONUS_PER_SLOT_CAP, ceil(7 / 2))` = **4** against the
 *   adversary's **3**, so a supported champion **wins** the contest.
 * - AC2 — the end-of-board path (`resolveBoardFaceOffs`) totals the **same**
 *   board identically, so the two resolution paths cannot drift
 *   (RISE-0MVPWOZV9002B0OX).
 * - AC3 (parent AC2) — under the **shipped** default ruleset (attrition, loser
 *   attenuation and support sweep all on) the totals still include the bonus;
 *   the reported end state is a **correctly applied** 4 > 3 win that the
 *   default attrition **wipe** then erases (the strength-2 victor cannot absorb
 *   the strength-3 loser) with the loser then attenuated to 1. The spec records
 *   that the observed state is a by-design wipe, not a dropped bonus.
 *
 * The fixtures are hand-built `LoopBoard` cards (the same convention as
 * `TheRisingRules.support-invariants.test.ts`) so the strengths, eras and stack
 * membership are readable here and both resolution paths can be driven directly.
 *
 * @module tests/the-rising/TheRisingRules.face-off-support.test
 */

import { describe, expect, it } from 'vitest';
import {
  SUPPORT_BONUS_PER_SLOT_CAP,
  evaluateSupportBonus,
  resolveBoardFaceOffs,
  resolveImmediateFaceOffs,
  type BoardCard,
  type BoardSide,
  type LoopBoard,
} from '../../src/TheRisingRules';

// ── Fixtures ────────────────────────────────────────────────

/** The contested slot of the repro board (a non-zero slot: no slot-0 shift). */
const CONTESTED_SLOT = 1;

/** A board card; the birth/death years are the adult-window bounds. */
function card(
  cardId: string,
  side: BoardSide,
  slotIndex: number,
  strength: number,
  birthYear: number,
  deathYear: number,
  stackIndex = 0,
): BoardCard {
  return { cardId, side, slotIndex, stackIndex, strength, deathYear, birthYear };
}

/**
 * The reporter's repro board, expressed on the pure layer.
 *
 * Slot 1 is contested by a strength-2 player spirit and a strength-3 adversary
 * champion. Slot 0 holds the player's **three-member neighbour stack** whose
 * base strengths sum to `3 + 3 + 1 = 7` and whose adult windows all overlap the
 * champion's `[1120, 1200]`, so the whole stack is one eligible helper. The
 * neighbour's representative (latest-dying) member is `support-b` (dies 1190).
 */
function reproBoard(): LoopBoard {
  return {
    cards: [
      // Adjacent support stack in slot 0 — same era, same side, sum 7.
      card('support-a', 'player', 0, 3, 1110, 1180, 0),
      card('support-b', 'player', 0, 3, 1120, 1190, 1),
      card('support-c', 'player', 0, 1, 1080, 1150, 2),
      // The contested slot: base-2 player spirit vs strength-3 adversary.
      card('player-spirit', 'player', CONTESTED_SLOT, 2, 1100, 1200, 0),
      card('adversary-champion', 'adversary', CONTESTED_SLOT, 3, 1110, 1190, 0),
    ],
  };
}

/**
 * The ruleset with the aftermath rules switched **off**, so the specs observe
 * the raw support-inclusive arithmetic (a clean win) rather than the wipe the
 * shipped defaults lay over it. The mechanic is pinned to the non-disposing
 * cadence so an ambient override can never change the outcome.
 */
const CLEAN_RULESET = {
  attrition: false,
  loserAttenuation: false,
  supportSweep: false,
  mechanic: 'progressiveFaceOff' as const,
};

/** The placement that forms the repro contest at the contested slot. */
const REPRO_PLACEMENT = { side: 'player' as const, slotIndex: CONTESTED_SLOT };

// ── AC1 + AC2: support-inclusive arithmetic on both paths ───

describe('face-off support bonus — arithmetic on both resolution paths (AC1, AC2)', () => {
  it('totals the supported champion as 2 + min(cap, ceil(7/2)) = 4 on the immediate path (AC1)', () => {
    const resolution = resolveImmediateFaceOffs(reproBoard(), REPRO_PLACEMENT, CLEAN_RULESET);
    expect(resolution.steps).toHaveLength(1);
    const step = resolution.steps[0];

    // The support read-out the events log recorded: the whole adjacent stack.
    expect(step.playerSupport.totalStrength).toBe(7);
    expect(step.playerSupport.helperIds).toContain('support-b');
    expect(step.playerSupport.bonus).toBe(
      Math.min(SUPPORT_BONUS_PER_SLOT_CAP, Math.ceil(7 / 2)),
    );
    expect(step.playerSupport.bonus).toBe(2);

    // The player's base strength is 2; the total must include the bonus.
    expect(step.playerBaseStrength).toBe(2);
    expect(step.adversaryBaseStrength).toBe(3);
    expect(step.adversarySupport.bonus).toBe(0);
    expect(step.playerTotal).toBe(4);
    expect(step.adversaryTotal).toBe(3);

    // A supported 4 beats an unsupported 3 — the champion wins the contest.
    expect(step.outcome).toBe('player');
    expect(step.winner).toBe('player');
    expect(step.loser).toBe('adversary');
    // The losing adversary leaves; the supported champion stays.
    expect(step.removedCardIds).toContain('adversary-champion');
    expect(step.removedCardIds).not.toContain('player-spirit');
    expect(resolution.board.cards.some((entry) => entry.cardId === 'player-spirit')).toBe(true);
    expect(resolution.board.cards.some((entry) => entry.cardId === 'adversary-champion')).toBe(false);
    // Victory points come from the loser's **base** strength (support never scores).
    expect(step.playerVp).toBe(3);
    expect(step.adversaryVp).toBe(0);
  });

  it('resolves the same board identically on the end-of-board path (AC2)', () => {
    const immediate = resolveImmediateFaceOffs(reproBoard(), REPRO_PLACEMENT, CLEAN_RULESET);
    const step = immediate.steps[0];

    const boardResolution = resolveBoardFaceOffs(reproBoard(), CLEAN_RULESET);
    const faceOff = boardResolution.faceOffs.find((entry) => entry.slotIndex === CONTESTED_SLOT);
    expect(faceOff).toBeDefined();

    // The two paths must report the same support-inclusive totals, support
    // record, verdict and VP basis (RISE-0MVPWOZV9002B0OX: paths never drift).
    expect(faceOff!.playerTotal).toBe(step.playerTotal);
    expect(faceOff!.adversaryTotal).toBe(step.adversaryTotal);
    expect(faceOff!.playerTotal).toBe(4);
    expect(faceOff!.adversaryTotal).toBe(3);
    expect(faceOff!.playerSupport).toEqual(step.playerSupport);
    expect(faceOff!.adversarySupport).toEqual(step.adversarySupport);
    expect(faceOff!.outcome).toBe(step.outcome);
    expect(faceOff!.winner).toBe(step.winner);
    expect(faceOff!.playerVp).toBe(step.playerVp);
    expect(boardResolution.removedCardIds).toEqual(step.removedCardIds);
  });

  it('reads the support bonus directly from evaluateSupportBonus for the repro board (AC1)', () => {
    // The authoritative read-out the resolver, policy and renderer share.
    const support = evaluateSupportBonus(reproBoard(), 'player', CONTESTED_SLOT);
    expect(support.totalStrength).toBe(7);
    expect(support.helperIds).toEqual(['support-b']);
    expect(support.helpers[0]?.strength).toBe(7);
    expect(support.helpers[0]?.slotIndex).toBe(0);
    expect(support.bonus).toBe(2);
  });
});

// ── AC3 (parent AC2): the observed end state is a by-design wipe ───

describe('face-off support bonus — shipped-defaults aftermath explains the report (AC3)', () => {
  it('keeps the support-inclusive totals but erases the win as an attrition wipe', () => {
    // The shipped default ruleset: attrition, loser attenuation and support
    // sweep all on. The strength-2 victor must absorb the strength-3 loser's
    // base strength, which is at least its own strength, so it is wiped out;
    // the losing adversary is then attenuated by the winner's base strength
    // (2) and survives at 1. That is exactly the reported end state — resolved
    // from a supported 4 > 3 win, not a dropped bonus.
    const resolution = resolveImmediateFaceOffs(reproBoard(), REPRO_PLACEMENT, {
      attrition: true,
      loserAttenuation: true,
      supportSweep: true,
      mechanic: 'progressiveFaceOff',
    });
    const step = resolution.steps[0];

    // The support was counted: the totals are still 4 vs 3.
    expect(step.playerSupport.bonus).toBe(2);
    expect(step.playerTotal).toBe(4);
    expect(step.adversaryTotal).toBe(3);

    // The win is erased by the default attrition wipe (tie-equivalent record).
    expect(step.attrition?.wiped).toBe(true);
    expect(step.attrition?.damage).toBe(3);
    expect(step.tie).toBe(true);
    expect(step.outcome).toBe('tie');
    expect(step.winner).toBeNull();
    expect(step.playerVp).toBe(0);
    expect(step.adversaryVp).toBe(0);

    // The wiped strength-2 champion leaves play...
    expect(resolution.board.cards.some((entry) => entry.cardId === 'player-spirit')).toBe(false);
    // ...and the losing strength-3 adversary is attenuated by the winner's base
    // strength 2, surviving at 1 — the "reduced to 1" the reporter observed.
    const adversaryAfter = resolution.board.cards.find(
      (entry) => entry.cardId === 'adversary-champion',
    );
    expect(adversaryAfter?.strength).toBe(1);
  });
});

// ── Supporting constraint: eligibility still gates the bonus ───

describe('face-off support bonus — eligibility guard (constraint)', () => {
  it('contributes nothing from an adjacent stack out of the champion’s era', () => {
    // A neighbour whose adult window never meets the champion's must not
    // support it: the total stays the bare base-2 strength, so the adversary's
    // 3 wins — the eligibility rule, not the bug, is what suppresses the bonus
    // here.
    const board: LoopBoard = {
      cards: [
        // Ancient neighbour: window [1020, 1060], disjoint from the champion.
        card('ancient-helper', 'player', 0, 3, 1000, 1060, 0),
        card('player-spirit', 'player', CONTESTED_SLOT, 2, 1100, 1200, 0),
        card('adversary-champion', 'adversary', CONTESTED_SLOT, 3, 1110, 1190, 0),
      ],
    };
    const support = evaluateSupportBonus(board, 'player', CONTESTED_SLOT);
    expect(support.helpers).toEqual([]);
    expect(support.totalStrength).toBe(0);
    expect(support.bonus).toBe(0);

    const resolution = resolveImmediateFaceOffs(board, REPRO_PLACEMENT, CLEAN_RULESET);
    const step = resolution.steps[0];
    expect(step.playerTotal).toBe(2);
    expect(step.adversaryTotal).toBe(3);
    expect(step.winner).toBe('adversary');
  });
});
