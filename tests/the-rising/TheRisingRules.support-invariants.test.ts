/**
 * Regression safety net for the face-off invariants the **supporting actors**
 * bonus (RISE-0MVLHZW7B003XEHV) must never alter.
 *
 * Test-first slice (RISE-0MVPWOWQ6002ZTPW): these specs pass on the pre-support
 * tree and pin the behaviour slices 3–5 must preserve — a support bonus may
 * change the *totals* but never the tie rule, the victory-point basis, the
 * removal rule, determinism, the void slot or the unopposed auto-win.
 *
 * Every assertion goes through a real resolver entry point
 * ({@link resolveBoardFaceOffs},
 * {@link resolveImmediateFaceOffs}); no face-off arithmetic is re-implemented
 * here. Fixtures are hand-built so they stay valid once the support bonus
 * starts reading adjacency: the same-side "helpers" in these boards are exactly
 * the neighbours a support bonus will later inspect.
 *
 * The whole suite pins the **legacy** ruleset and says so explicitly
 * (RISE-0MW3FPKKY004YDPM): the support-sweep flag is off for every spec, so a
 * face-off still removes only the contested slot's cards and a supporting
 * neighbour is **never** removed. Without that pin the sweep defaulting on
 * would silently rewrite what these specs check.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BOARD_SLOT_COUNT,
  createInitialState,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import {
  FACE_OFF_VP_PER_STRENGTH,
  canPlaceFromHand,
  evaluateSupportBonus,
  foldImmediateResolution,
  resolveBoardFaceOffs,
  resolveImmediateFaceOffs,
  stateBoardToLoopBoard,
  type BoardCard,
  type BoardSide,
  type LoopBoard,
} from '../../src/TheRisingRules';
import {
  getFaceOffSupportSweep,
  resetFaceOffSupportSweepOverride,
  setFaceOffSupportSweepOverride,
} from '../../src/TheRisingSupportSweep';
import {
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';
import { buildAttritionState } from './attritionFixtures';
import { buildStackedBoard } from './risingMatchHarness';
import { TWO_CARD_STACK } from './stackFixtures';
import { pinLegacyAttrition } from './attritionConditioning';
import { pinLegacySupportSweep } from './supportSweepConditioning';
import { pinLegacyLoserAttenuation } from './loserAttenuationConditioning';
import { pinLegacySlotZeroShift } from './slot0ShiftConditioning';

// The legacy ruleset is installed explicitly rather than assumed: see the
// module doc-block above and `pinLegacySupportSweep`.
pinLegacySupportSweep();
pinLegacyAttrition();
pinLegacyLoserAttenuation();
// The suite predates the slot-0 shift flag and pins the legacy shift-left
// removal/compaction, so it runs behind the flag override
// (RISE-0MWJ8K6TZ006UY94 AC3).
pinLegacySlotZeroShift();

// ── Fixtures ────────────────────────────────────────────────

/**
 * A board card. `birthYear` is omitted unless a case needs the coexistence
 * (void) guard: a card without one is treated as contestable, matching the
 * legacy-board behaviour.
 */
function card(
  cardId: string,
  side: BoardSide,
  slotIndex: number,
  strength: number,
  deathYear: number,
  birthYear?: number,
  stackIndex = 0,
): BoardCard {
  return {
    cardId,
    side,
    slotIndex,
    stackIndex,
    strength,
    deathYear,
    ...(birthYear === undefined ? {} : { birthYear }),
  };
}

function board(cards: BoardCard[]): LoopBoard {
  return { cards };
}

/**
 * A contested slot 1 whose player champion sits between two same-side
 * neighbours (the support helpers), so it earns the support bonus.
 */
function championWithNeighbourBoard(): LoopBoard {
  return board([
    card('p-helper-left', 'player', 0, 1, 1100),
    card('p-champion', 'player', 1, 3, 1200),
    card('p-helper-right', 'player', 2, 1, 1300),
    card('a-champion', 'adversary', 1, 2, 1250),
  ]);
}

/**
 * A contested slot 2 whose **adversary** champion carries two same-side
 * neighbours (support +1) and still loses to a stronger, bonusless player
 * champion — support must never change the VP basis (parent AC4).
 */
function losingChampionWithBonusBoard(): LoopBoard {
  return board([
    card('a-helper-left', 'adversary', 1, 1, 1100),
    card('a-champion', 'adversary', 2, 1, 1200),
    card('a-helper-right', 'adversary', 3, 1, 1300),
    card('p-champion', 'player', 2, 4, 1250),
  ]);
}

// ── Parent AC4: symmetry and outcome invariants ─────────────

describe('TheRisingRules — face-off safety net: outcome invariants (parent AC4)', () => {
  it('scores the loser’s base strength, not its bonus-inflated total (parent AC4)', () => {
    // The adversary champion's total is 1 (base) + 1 (support from its two
    // strength-1 neighbours) = 2, yet the player must score VP from the
    // **base** strength alone. A support bonus that leaked into the VP basis
    // would inflate this award.
    const resolution = resolveBoardFaceOffs(losingChampionWithBonusBoard());
    const faceOff = resolution.faceOffs[0];
    expect(faceOff.adversaryStrength).toBe(1);
    expect(faceOff.adversarySupport.bonus).toBe(1); // ceil((1+1)/2) from the two neighbours
    expect(faceOff.adversaryTotal).toBe(2);
    expect(faceOff.winner).toBe('player');
    expect(faceOff.playerVp).toBe(faceOff.adversaryStrength * FACE_OFF_VP_PER_STRENGTH);
    // Explicitly not derived from the modified total.
    expect(faceOff.playerVp).not.toBe(faceOff.adversaryTotal * FACE_OFF_VP_PER_STRENGTH);
    expect(faceOff.adversaryVp).toBe(0);
    expect(resolution.playerVpGained).toBe(1 * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.adversaryVpGained).toBe(0);
  });

  it('treats a tie after the support bonus as a mutual destruction with no VP (parent AC4)', () => {
    // Player champion 3 + support +1 (two strength-1 neighbours) = 4 ties the
    // bonusless adversary champion 4 with no neighbours: both champions leave
    // and neither side scores — a tie must never start scoring once modifiers
    // (support) move the totals.
    const resolution = resolveBoardFaceOffs(board([
      card('p-helper-left', 'player', 1, 1, 1100),
      card('p-champion', 'player', 2, 3, 1200),
      card('p-helper-right', 'player', 3, 1, 1300),
      card('a-champion', 'adversary', 2, 4, 1250),
    ]));
    const faceOff = resolution.faceOffs[0];
    expect(faceOff.tie).toBe(true);
    expect(faceOff.outcome).toBe('tie');
    expect(faceOff.playerTotal).toBe(faceOff.adversaryTotal);
    expect(faceOff.playerTotal).toBe(4);
    expect(faceOff.winner).toBeNull();
    expect(faceOff.loser).toBeNull();
    expect(faceOff.loserCardId).toBeNull();
    expect(faceOff.playerVp).toBe(0);
    expect(faceOff.adversaryVp).toBe(0);
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.adversaryVpGained).toBe(0);
    // Both tied champions leave; the tie removes no neighbouring card.
    expect(faceOff.removedCardIds).toEqual(['p-champion', 'a-champion']);
    expect(resolution.removedCardIds).toEqual(['p-champion', 'a-champion']);
    expect(resolution.tiedSlots).toEqual([2]);
  });

  it('removes only the losing champion, never a neighbouring card (parent AC4)', () => {
    const fixture = championWithNeighbourBoard();
    const resolution = resolveBoardFaceOffs(fixture);
    expect(resolution.faceOffs).toHaveLength(1);
    expect(resolution.faceOffs[0]).toMatchObject({
      slotIndex: 1,
      winner: 'player',
      loser: 'adversary',
      loserCardId: 'a-champion',
    });
    // Only the losing champion is swept...
    expect(resolution.removedCardIds).toEqual(['a-champion']);
    // ...and both same-side neighbours stay in their own slots.
    const survivors = resolution.swept.cards;
    expect(survivors.find((survivor) => survivor.cardId === 'p-helper-left')?.slotIndex).toBe(0);
    expect(survivors.find((survivor) => survivor.cardId === 'p-helper-right')?.slotIndex).toBe(2);
    expect(survivors.find((survivor) => survivor.cardId === 'p-champion')?.slotIndex).toBe(1);
    expect(survivors.some((survivor) => survivor.cardId === 'a-champion')).toBe(false);
  });

  it('applies the same arithmetic to the adversary side (symmetry, parent AC4)', () => {
    // Mirror of the removal case: the adversary champion carries the support
    // bonus and wins, so the **player** card is the one removed and the
    // adversary scores the player's base strength.
    const mirror = board([
      card('a-helper-left', 'adversary', 1, 1, 1100),
      card('a-champion', 'adversary', 2, 2, 1200),
      card('a-helper-right', 'adversary', 3, 1, 1300),
      card('p-champion', 'player', 2, 1, 1250),
    ]);
    const resolution = resolveBoardFaceOffs(mirror);
    const faceOff = resolution.faceOffs[0];
    expect(faceOff.winner).toBe('adversary');
    expect(faceOff.playerVp).toBe(0);
    expect(faceOff.adversaryVp).toBe(faceOff.playerStrength * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.adversaryVpGained).toBe(1 * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.removedCardIds).toEqual(['p-champion']);
    // The adversary helpers are untouched, exactly as the player's are.
    expect(resolution.swept.cards.map((survivor) => survivor.cardId)).toEqual(
      expect.arrayContaining(['a-helper-left', 'a-champion', 'a-helper-right']),
    );
  });

  it('removes only the losing champion on the immediate path, leaving neighbours in place (parent AC4)', () => {
    // A non-zero immediate contest resolves in place: no shift, so every
    // neighbouring card stays in its slot and only the loser leaves.
    const resolution = resolveImmediateFaceOffs(
      championWithNeighbourBoard(),
      { side: 'player', slotIndex: 1 },
    );
    expect(resolution.steps).toHaveLength(1);
    const step = resolution.steps[0];
    expect(step).toMatchObject({
      slotIndex: 1,
      winner: 'player',
      loser: 'adversary',
      loserCardId: 'a-champion',
      shifted: false,
    });
    expect(step.removedCardIds).toEqual(['a-champion']);
    expect(step.playerVp).toBe(step.adversaryStrength * FACE_OFF_VP_PER_STRENGTH);
    const remaining = resolution.board.cards;
    expect(remaining.find((survivor) => survivor.cardId === 'p-helper-left')?.slotIndex).toBe(0);
    expect(remaining.find((survivor) => survivor.cardId === 'p-helper-right')?.slotIndex).toBe(2);
    expect(remaining.some((survivor) => survivor.cardId === 'a-champion')).toBe(false);
  });

  it('resolves the same board identically on repeated runs through every entry point (parent AC4)', () => {
    const boardFixture = losingChampionWithBonusBoard();
    const boardBefore = structuredClone(boardFixture);
    expect(resolveBoardFaceOffs(boardFixture)).toEqual(resolveBoardFaceOffs(boardFixture));
    expect(boardFixture).toEqual(boardBefore);

    const immediateFixture = championWithNeighbourBoard();
    const immediateBefore = structuredClone(immediateFixture);
    const placement = { side: 'player', slotIndex: 1 } as const;
    expect(resolveImmediateFaceOffs(immediateFixture, placement)).toEqual(
      resolveImmediateFaceOffs(immediateFixture, placement),
    );
    expect(immediateFixture).toEqual(immediateBefore);
  });
});

// ── Parent AC5/AC6: the flag-off removal pins, on both paths ─

/**
 * A contested slot 2 that ties **through mirrored support**: both champions are
 * strength 3 and each carries one strength-2 neighbour, so the two bonuses are
 * identical whatever the support magnitude — the tie can never depend on the
 * bonus constant. The sweep ruleset would remove both supporters with their
 * champions; the legacy ruleset removes only the two champions.
 */
function tiedChampionsWithSupportersBoard(): LoopBoard {
  return board([
    card('p-support', 'player', 1, 2, 1100),
    card('p-champion', 'player', 2, 3, 1200),
    card('a-champion', 'adversary', 2, 3, 1250),
    card('a-support', 'adversary', 3, 2, 1300),
  ]);
}

describe('TheRisingRules — flag-off removal pins on both resolution paths (parent AC5/AC6)', () => {
  it('runs with the support-sweep flag off, so these pins cannot drift on the ambient default', () => {
    expect(getFaceOffSupportSweep()).toBe(false);
  });

  it('a win removes only the losing stack on both paths, leaving the loser’s supporters in place (parent AC5/AC6)', () => {
    // The existing losing-champion fixture already gives the **losing** side
    // two supporting neighbours (slots 1 and 3), which the sweep ruleset will
    // remove and the legacy ruleset must not. `removedCardIds` is the record
    // the sweep widens, so pin it first on both paths.
    const fixture = losingChampionWithBonusBoard();

    const endOfBoard = resolveBoardFaceOffs(fixture);
    expect(endOfBoard.faceOffs[0]?.winner).toBe('player');
    expect(endOfBoard.faceOffs[0]?.removedCardIds).toEqual(['a-champion']);
    expect(endOfBoard.removedCardIds).toEqual(['a-champion']);
    const boardSurvivors = endOfBoard.swept.cards.map((survivor) => survivor.cardId);
    expect(boardSurvivors).toEqual(
      expect.arrayContaining(['a-helper-left', 'a-helper-right', 'p-champion']),
    );

    const immediate = resolveImmediateFaceOffs(fixture, {
      side: 'player',
      slotIndex: 2,
    });
    expect(immediate.steps[0]?.winner).toBe('player');
    expect(immediate.steps[0]?.removedCardIds).toEqual(['a-champion']);
    const immediateSurvivors = immediate.board.cards.map((survivor) => survivor.cardId);
    expect(immediateSurvivors).toEqual(
      expect.arrayContaining(['a-helper-left', 'a-helper-right', 'p-champion']),
    );
  });

  it('a tie removes only the two champions on both paths, leaving both sides’ supporters in place (parent AC5/AC6)', () => {
    const fixture = tiedChampionsWithSupportersBoard();

    const endOfBoard = resolveBoardFaceOffs(fixture);
    expect(endOfBoard.faceOffs[0]?.tie).toBe(true);
    expect(endOfBoard.faceOffs[0]?.removedCardIds).toEqual(['p-champion', 'a-champion']);
    expect(endOfBoard.removedCardIds).toEqual(['p-champion', 'a-champion']);
    const boardSurvivors = endOfBoard.swept.cards.map((survivor) => survivor.cardId);
    expect(boardSurvivors).toEqual(['p-support', 'a-support']);

    const immediate = resolveImmediateFaceOffs(fixture, {
      side: 'player',
      slotIndex: 2,
    });
    expect(immediate.steps[0]?.tie).toBe(true);
    expect(immediate.steps[0]?.removedCardIds).toEqual(['p-champion', 'a-champion']);
    expect(immediate.board.cards.map((survivor) => survivor.cardId)).toEqual([
      'p-support',
      'a-support',
    ]);
  });
});

// ── Parent AC7: void and auto-win safety ───────────────────

/** Birth/death years that put the two slot-1 champions' adult windows worlds apart. */
const LATE_BIRTH = 1792;
const LATE_DEATH = 1855;
const EARLY_BIRTH = 1133;
const EARLY_DEATH = 1189;

// ── Support sweep: flag-on removal on the end-of-board path ──
//
// RISE-0MW3FPLAN003MJ3P. With the support-sweep ruleset on, a defeat costs the
// side its whole involvement: the champions leave **and** the adjacent-slot
// supporters that contributed the support bonus. The whole block runs with the
// build-time flag pinned **on**, so every spec exercises the default read point
// (`getFaceOffSupportSweep`) rather than an ambient build value; the explicit
// `supportSweep` option is covered separately.

describe('TheRisingRules — support sweep removes the defeated involvement (RISE-0MW3FPLAN003MJ3P)', () => {
  beforeEach(() => {
    setFaceOffSupportSweepOverride(true);
  });
  afterEach(() => {
    resetFaceOffSupportSweepOverride();
  });

  it('runs with the support-sweep flag on, so these specs cannot drift on the ambient default', () => {
    expect(getFaceOffSupportSweep()).toBe(true);
  });

  it('sweeps the losing side’s contributing supporters with its champion (AC1)', () => {
    // The losing adversary champion carries one supporter in each adjacent
    // slot; both contributed to its support bonus, so both leave with it. The
    // loser's own stack is recorded first, then its helpers left → right.
    const resolution = resolveBoardFaceOffs(losingChampionWithBonusBoard());
    const faceOff = resolution.faceOffs[0];
    expect(faceOff.winner).toBe('player');
    expect(faceOff.removedCardIds).toEqual([
      'a-champion',
      'a-helper-left',
      'a-helper-right',
    ]);
    expect(resolution.removedCardIds).toEqual([
      'a-champion',
      'a-helper-left',
      'a-helper-right',
    ]);
    expect(resolution.swept.cards.map((survivor) => survivor.cardId)).toEqual([
      'p-champion',
    ]);
  });

  it('never sweeps the winning side’s supporters (AC3)', () => {
    // The player champion wins with a supporter in each adjacent slot: only the
    // losing adversary champion leaves, and the winner's helpers stay put.
    const resolution = resolveBoardFaceOffs(championWithNeighbourBoard());
    const faceOff = resolution.faceOffs[0];
    expect(faceOff.winner).toBe('player');
    expect(faceOff.removedCardIds).toEqual(['a-champion']);
    expect(resolution.removedCardIds).toEqual(['a-champion']);
    expect(resolution.swept.cards.map((survivor) => survivor.cardId)).toEqual([
      'p-helper-left',
      'p-champion',
      'p-helper-right',
    ]);
  });

  it('sweeps both sides’ champions and supporters on a tie (AC2)', () => {
    const resolution = resolveBoardFaceOffs(tiedChampionsWithSupportersBoard());
    const faceOff = resolution.faceOffs[0];
    expect(faceOff.tie).toBe(true);
    // Both stacks' members first (player, then adversary), then each side's
    // contributing supporters (player, then adversary).
    expect(faceOff.removedCardIds).toEqual([
      'p-champion',
      'a-champion',
      'p-support',
      'a-support',
    ]);
    expect(resolution.removedCardIds).toEqual([
      'p-champion',
      'a-champion',
      'p-support',
      'a-support',
    ]);
    expect(resolution.tiedSlots).toEqual([2]);
    expect(resolution.swept.cards).toEqual([]);
  });

  it('sweeps both sides’ supporters when attrition wipes the winner (AC4)', () => {
    // The player wins on support alone (base 1 + capped bonus 2 = 3 against 2),
    // so the loser's base strength (2) is at least the winner's whole stack (1):
    // the victor is wiped out and the slot is tie-equivalent, so **both**
    // sides' supporters leave.
    const wipeBoard = board([
      card('p-helper-left', 'player', 1, 3, 1100),
      card('p-champion', 'player', 2, 1, 1200),
      card('p-helper-right', 'player', 3, 3, 1300),
      card('a-champion', 'adversary', 2, 2, 1250),
    ]);
    const resolution = resolveBoardFaceOffs(wipeBoard, { attrition: true });
    // A wiped slot is tie-equivalent: the record has no winner, but the
    // attrition aftermath names the side that could not survive its own win.
    expect(resolution.faceOffs[0].tie).toBe(true);
    expect(resolution.faceOffs[0].attrition).toMatchObject({
      winner: 'player',
      wiped: true,
    });
    expect(resolution.wipedSlots).toEqual([2]);
    expect(resolution.removedCardIds).toEqual([
      'p-champion',
      'a-champion',
      'p-helper-left',
      'p-helper-right',
    ]);
    expect(resolution.swept.cards).toEqual([]);
  });

  it('leaves the winning side’s supporters in place when attrition only damages a member (AC4)', () => {
    // The player wins 4 (base 3 + support 1) to 2 and pays 2 damage: the weakest
    // member (strength 1) is absorbed to zero and leaves, the strength-2 member
    // survives at 1, and the player's supporter is untouched.
    const damagedBoard = board([
      card('p-helper', 'player', 1, 1, 1100),
      card('p-champ-weak', 'player', 2, 1, 1200, undefined, 0),
      card('p-champ-strong', 'player', 2, 2, 1300, undefined, 1),
      card('a-champion', 'adversary', 2, 2, 1250),
    ]);
    const resolution = resolveBoardFaceOffs(damagedBoard, { attrition: true });
    expect(resolution.wipedSlots).toEqual([]);
    expect(resolution.faceOffs[0].removedCardIds).toEqual([
      'a-champion',
      'p-champ-weak',
    ]);
    expect(resolution.swept.cards.map((survivor) => survivor.cardId)).toEqual([
      'p-helper',
      'p-champ-strong',
    ]);
    expect(
      resolution.swept.cards.find((survivor) => survivor.cardId === 'p-champ-strong')
        ?.strength,
    ).toBe(1);
  });

  it('sweeps a helper stack whole, every member exactly once (AC6)', () => {
    // The losing adversary champion's only supporter is a two-member stack; the
    // support read-out sums the stack, so the whole stack leaves with it.
    const stackedHelperBoard = board([
      card('a-champion', 'adversary', 2, 1, 1200),
      card('a-helper-a', 'adversary', 3, 1, 1100, undefined, 0),
      card('a-helper-b', 'adversary', 3, 1, 1100, undefined, 1),
      card('p-champion', 'player', 2, 5, 1250),
    ]);
    const resolution = resolveBoardFaceOffs(stackedHelperBoard);
    expect(resolution.faceOffs[0].adversarySupport.helpers[0]?.strength).toBe(2);
    expect(resolution.faceOffs[0].adversarySupport.helpers[0]?.memberStrengths).toEqual([1, 1]);
    expect(resolution.removedCardIds).toEqual([
      'a-champion',
      'a-helper-a',
      'a-helper-b',
    ]);
    expect(resolution.faceOffs[0].removedCardIds).toEqual([
      'a-champion',
      'a-helper-a',
      'a-helper-b',
    ]);
    expect(resolution.swept.cards.map((survivor) => survivor.cardId)).toEqual([
      'p-champion',
    ]);
  });

  it('never sweeps a same-side neighbour that contributed no support (ineligible window)', () => {
    // The losing adversary champion's left neighbour is a same-side card whose
    // adult window cannot overlap the champion's, so it is not a helper and
    // must survive the sweep.
    const ineligibleBoard = board([
      card('a-neighbour', 'adversary', 1, 3, LATE_DEATH, LATE_BIRTH),
      card('a-champion', 'adversary', 2, 1, EARLY_DEATH, EARLY_BIRTH),
      card('p-champion', 'player', 2, 3, 1250),
    ]);
    const resolution = resolveBoardFaceOffs(ineligibleBoard);
    expect(resolution.faceOffs[0].adversarySupport.helpers).toEqual([]);
    expect(resolution.removedCardIds).toEqual(['a-champion']);
    expect(resolution.swept.cards.map((survivor) => survivor.cardId)).toEqual([
      'a-neighbour',
      'p-champion',
    ]);
  });

  it('never sweeps an opponent-side neighbour (it never contributes support)', () => {
    // The losing adversary champion's left neighbour is a player card: it is
    // invisible to the adversary's support read-out and stays on the board.
    const opponentNeighbourBoard = board([
      card('p-left', 'player', 1, 3, 1100),
      card('a-champion', 'adversary', 2, 1, 1200),
      card('p-champion', 'player', 2, 5, 1250),
    ]);
    const resolution = resolveBoardFaceOffs(opponentNeighbourBoard);
    expect(resolution.faceOffs[0].adversarySupport.helpers).toEqual([]);
    expect(resolution.removedCardIds).toEqual(['a-champion']);
    expect(resolution.swept.cards.map((survivor) => survivor.cardId)).toEqual([
      'p-left',
      'p-champion',
    ]);
  });

  it('records a helper stack that is also a resolved losing stack exactly once (AC6)', () => {
    // Slot 2 resolves first: the adversary wins and the player's slot-3 helper
    // leaves as a supporter. Slot 3 then resolves and would remove the same
    // stack again as its losing stack — the de-duplication rule (slots are
    // visited left → right, so the earlier slot owns the entry) keeps the id in
    // the record exactly once and out of the later slot's own record.
    const overlapBoard = board([
      card('p-champion', 'player', 2, 1, 1200),
      card('a-champion', 'adversary', 2, 5, 1250),
      card('p-helper', 'player', 3, 1, 1300),
      card('a-champ3', 'adversary', 3, 1, 1300),
    ]);
    const resolution = resolveBoardFaceOffs(overlapBoard);
    const slot2 = resolution.faceOffs.find((faceOff) => faceOff.slotIndex === 2);
    const slot3 = resolution.faceOffs.find((faceOff) => faceOff.slotIndex === 3);
    expect(slot2?.removedCardIds).toEqual(['p-champion', 'p-helper']);
    expect(slot3?.removedCardIds).toEqual([]);
    expect(resolution.removedCardIds).toEqual(['p-champion', 'p-helper']);
    expect(new Set(resolution.removedCardIds).size).toBe(
      resolution.removedCardIds.length,
    );
    expect(resolution.swept.cards.map((survivor) => survivor.cardId)).toEqual([
      'a-champion',
      'a-champ3',
    ]);
  });

  it('honours an explicit supportSweep: false even when the build flag is on', () => {
    // The explicit option is the test/tool override the flag-off pins use; it
    // must win over the build-configured flag and restore the legacy record.
    const resolution = resolveBoardFaceOffs(losingChampionWithBonusBoard(), {
      supportSweep: false,
    });
    expect(resolution.removedCardIds).toEqual(['a-champion']);
    expect(resolution.swept.cards.map((survivor) => survivor.cardId)).toEqual(
      expect.arrayContaining(['a-helper-left', 'a-helper-right', 'p-champion']),
    );
  });
});

/**
 * A board whose contested slot 1 holds a provably non-coexisting pair (the
 * champions' adult windows never overlap), flanked by same-side neighbours.
 */
function voidSlotBoard(): LoopBoard {
  return board([
    card('p-neighbour-left', 'player', 0, 1, 1300, 1250),
    card('p-champion', 'player', 1, 2, LATE_DEATH, LATE_BIRTH),
    card('p-neighbour-right', 'player', 2, 1, 1300, 1250),
    card('a-champion', 'adversary', 1, 3, EARLY_DEATH, EARLY_BIRTH),
  ]);
}

describe('TheRisingRules — face-off safety net: void-slot safety (parent AC7)', () => {
  it('voids a non-coexisting slot with no VP and no removal on the end-of-board path (parent AC7)', () => {
    const resolution = resolveBoardFaceOffs(voidSlotBoard());
    expect(resolution.faceOffs).toHaveLength(0);
    expect(resolution.voidedSlots).toEqual([1]);
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.adversaryVpGained).toBe(0);
    expect(resolution.removedCardIds).toEqual([]);
    // Neither champion is removed, and the flanking neighbours survive too.
    const survivors = resolution.swept.cards.map((survivor) => survivor.cardId);
    expect(survivors).toEqual([
      'p-neighbour-left',
      'p-champion',
      'p-neighbour-right',
      'a-champion',
    ]);
    // The void slot never feeds the death-date clock.
    expect(resolution.winningDeathYears).toEqual([]);
  });
});

// ── Retune safety net (RISE-0MVRN66VU006519X) ───────────────
//
// The supporting-actors magnitude is about to be retuned (parent
// RISE-0MVR5OPTK006V05H). Everything in this block holds on the **pre-tune**
// tree and must keep holding afterwards: the retune may move totals, never the
// helper eligibility rule, the VP basis, the tie rule, the removal rule,
// determinism or the placement gate. Where a spec touches the bonus magnitude
// itself it asserts a range that every documented variant satisfies
// (`ceil(sum / 2)` today; `min(2, ceil(sum / 2))` or `min(2, floor(sum / 2))`
// after the tune), so no assertion has to be rewritten when the constant moves.

/** The champion's and every eligible helper's shared adult window: [1118, 1170]. */
const SHARED_BIRTH = 1100;
const SHARED_DEATH = 1200;
/** An adult window that never overlaps {@link SHARED_BIRTH}/{@link SHARED_DEATH}. */
const DISJOINT_BIRTH = 1792;
const DISJOINT_DEATH = 1855;
/** The contested (and supported) slot every helper-matrix fixture resolves. */
const CHAMPION_SLOT = 2;

// ── Parent AC1: helper matrix ──────────────────────────────

type HelperStrength = 1 | 2 | 3;

/** What sits in one immediate neighbour slot of the champion. */
type NeighbourSpec =
  | { readonly kind: 'empty' }
  | { readonly kind: 'eligible'; readonly strength: HelperStrength }
  | { readonly kind: 'opponent'; readonly strength: HelperStrength }
  | { readonly kind: 'disjoint'; readonly strength: HelperStrength };

const EMPTY_NEIGHBOUR: NeighbourSpec = { kind: 'empty' };
const eligible = (strength: HelperStrength): NeighbourSpec => ({
  kind: 'eligible',
  strength,
});
const opponentSide = (strength: HelperStrength): NeighbourSpec => ({
  kind: 'opponent',
  strength,
});
const disjointWindow = (strength: HelperStrength): NeighbourSpec => ({
  kind: 'disjoint',
  strength,
});

/** The slot an immediate neighbour occupies: left = 1, right = 3. */
function neighbourSlot(side: 'left' | 'right'): number {
  return side === 'left' ? CHAMPION_SLOT - 1 : CHAMPION_SLOT + 1;
}

/** The card a neighbour spec places, or `null` for an empty neighbour. */
function neighbourCard(spec: NeighbourSpec, side: 'left' | 'right'): BoardCard | null {
  const slotIndex = neighbourSlot(side);
  const cardId = `${side}-neighbour`;
  switch (spec.kind) {
    case 'empty':
      return null;
    case 'eligible':
      return card(cardId, 'player', slotIndex, spec.strength, SHARED_DEATH, SHARED_BIRTH);
    case 'opponent':
      // A neighbour on the opponent's side is never a helper.
      return card(cardId, 'adversary', slotIndex, spec.strength, SHARED_DEATH, SHARED_BIRTH);
    case 'disjoint':
      // Same side, but the adult windows never overlap: ineligible.
      return card(cardId, 'player', slotIndex, spec.strength, DISJOINT_DEATH, DISJOINT_BIRTH);
  }
}

/** The helper record `evaluateSupportBonus` must report for one neighbour spec. */
function expectedHelper(
  spec: NeighbourSpec,
  side: 'left' | 'right',
): {
  cardId: string;
  slotIndex: number;
  strength: number;
  memberStrengths: readonly number[];
} | null {
  if (spec.kind !== 'eligible') {
    return null;
  }
  return {
    cardId: `${side}-neighbour`,
    slotIndex: neighbourSlot(side),
    strength: spec.strength,
    // A one-member neighbour reports the same strength member by member
    // (RISE-0MWJPCUQY001WV1G).
    memberStrengths: [spec.strength],
  };
}

function helperMatrixBoard(left: NeighbourSpec, right: NeighbourSpec): LoopBoard {
  const cards: BoardCard[] = [
    card('champion', 'player', CHAMPION_SLOT, 2, SHARED_DEATH, SHARED_BIRTH),
  ];
  const leftCard = neighbourCard(left, 'left');
  const rightCard = neighbourCard(right, 'right');
  if (leftCard) cards.push(leftCard);
  if (rightCard) cards.push(rightCard);
  return board(cards);
}

/** Every helper combination: 0, 1 or 2 helpers at strengths 1–3, plus the traps. */
const HELPER_MATRIX: ReadonlyArray<readonly [string, NeighbourSpec, NeighbourSpec]> = [
  ['no neighbours', EMPTY_NEIGHBOUR, EMPTY_NEIGHBOUR],
  ['left helper strength 1', eligible(1), EMPTY_NEIGHBOUR],
  ['left helper strength 2', eligible(2), EMPTY_NEIGHBOUR],
  ['left helper strength 3', eligible(3), EMPTY_NEIGHBOUR],
  ['right helper strength 1', EMPTY_NEIGHBOUR, eligible(1)],
  ['right helper strength 2', EMPTY_NEIGHBOUR, eligible(2)],
  ['right helper strength 3', EMPTY_NEIGHBOUR, eligible(3)],
  ['both helpers 1 + 1', eligible(1), eligible(1)],
  ['both helpers 1 + 2', eligible(1), eligible(2)],
  ['both helpers 1 + 3', eligible(1), eligible(3)],
  ['both helpers 2 + 1', eligible(2), eligible(1)],
  ['both helpers 2 + 2', eligible(2), eligible(2)],
  ['both helpers 2 + 3', eligible(2), eligible(3)],
  ['both helpers 3 + 1', eligible(3), eligible(1)],
  ['both helpers 3 + 2', eligible(3), eligible(2)],
  ['both helpers 3 + 3', eligible(3), eligible(3)],
  ['opponent-side neighbours', opponentSide(3), opponentSide(3)],
  ['disjoint-window neighbours', disjointWindow(3), disjointWindow(3)],
  ['disjoint left, eligible right', disjointWindow(3), eligible(2)],
  ['eligible left, disjoint right', eligible(2), disjointWindow(3)],
  ['opponent left, eligible right', opponentSide(3), eligible(3)],
];

describe('TheRisingRules — support helper matrix (parent AC1)', () => {
  for (const [name, left, right] of HELPER_MATRIX) {
    it(`reports exactly the eligible immediate neighbours: ${name}`, () => {
      const fixture = helperMatrixBoard(left, right);
      const support = evaluateSupportBonus(fixture, 'player', CHAMPION_SLOT);
      const expected = [expectedHelper(left, 'left'), expectedHelper(right, 'right')].filter(
        (helper): helper is NonNullable<ReturnType<typeof expectedHelper>> => helper !== null,
      );
      const expectedStrength = expected.reduce((sum, helper) => sum + helper.strength, 0);

      // Only immediately adjacent (|slot − champion| === 1), same-side,
      // window-overlapping cards are helpers — in left → right slot order.
      expect(support.helpers).toEqual(expected);
      expect(support.helperIds).toEqual(expected.map((helper) => helper.cardId));
      expect(support.helpers.every((helper) => Math.abs(helper.slotIndex - CHAMPION_SLOT) === 1)).toBe(
        true,
      );
      // The total is the helpers' **base** strengths, never the champion's own.
      expect(support.totalStrength).toBe(expectedStrength);
      // The bonus is a non-negative integer and, at totals the magnitude
      // retune leaves alone (≤ 4), exactly `ceil(sum / 2)` — pre-tune and
      // under the cap +2 primary variant.
      expect(Number.isInteger(support.bonus)).toBe(true);
      expect(support.bonus).toBeGreaterThanOrEqual(0);
      if (expectedStrength <= 4) {
        expect(support.bonus).toBe(Math.ceil(expectedStrength / 2));
      } else {
        // Totals 5–6 sit on the pre-tune `+3` ceiling: the retune may move the
        // magnitude to `+2`, but a large helper pair must still be rewarded.
        expect(support.bonus).toBeGreaterThanOrEqual(2);
        expect(support.bonus).toBeLessThanOrEqual(3);
      }
    });
  }

  it('ignores a same-side card that is not immediately adjacent', () => {
    const fixture = board([
      card('champion', 'player', CHAMPION_SLOT, 2, SHARED_DEATH, SHARED_BIRTH),
      card('far-neighbour', 'player', 0, 3, SHARED_DEATH, SHARED_BIRTH),
    ]);
    const support = evaluateSupportBonus(fixture, 'player', CHAMPION_SLOT);
    expect(support).toEqual({ helpers: [], helperIds: [], totalStrength: 0, bonus: 0 });
  });
});

// ── Parent AC2: invariants the retune may not touch ─────────

/**
 * A card placed **on top of** an existing same-side stack (the stack variants
 * of the fixtures below need distinct `stackIndex` values).
 */
function stackedCard(
  cardId: string,
  side: BoardSide,
  slotIndex: number,
  stackIndex: number,
  strength: number,
  deathYear: number,
  birthYear: number,
): BoardCard {
  return { ...card(cardId, side, slotIndex, strength, deathYear, birthYear), stackIndex };
}

/**
 * The capped-support **winner** fixture: the player champion at slot 2 carries
 * the maximum helper pair (strength 3 + 3, summed strength 6 — pre-tune `+3`,
 * `+2` after the retune), the adversary champion is alone in the same slot, so
 * slot 2 is the board's only contest. The player wins whatever the magnitude.
 */
function supportedPlayerBoard(adversaryStrength: number): LoopBoard {
  return board([
    card('p-helper-left', 'player', 1, 3, SHARED_DEATH, SHARED_BIRTH),
    card('p-champion', 'player', 2, 3, SHARED_DEATH, SHARED_BIRTH),
    card('p-helper-right', 'player', 3, 3, SHARED_DEATH, SHARED_BIRTH),
    card('a-champion', 'adversary', 2, adversaryStrength, SHARED_DEATH, SHARED_BIRTH),
  ]);
}

/**
 * The capped-support **loser** fixture: the adversary champion at slot 2
 * carries the maximum helper pair (summed strength 6) and faces a player
 * champion stack whose base strength (3 + 3) still wins. With
 * `adversaryHelpers = false` the same board carries no helpers, so the VP
 * award can be compared directly.
 */
function supportedLoserBoard(adversaryHelpers: boolean): LoopBoard {
  const cards: BoardCard[] = [
    stackedCard('p-champion-bottom', 'player', 2, 0, 3, SHARED_DEATH, SHARED_BIRTH),
    stackedCard('p-champion-top', 'player', 2, 1, 3, SHARED_DEATH, SHARED_BIRTH),
    card('a-champion', 'adversary', 2, 1, SHARED_DEATH, SHARED_BIRTH),
  ];
  if (adversaryHelpers) {
    cards.push(
      card('a-helper-left', 'adversary', 1, 3, SHARED_DEATH, SHARED_BIRTH),
      card('a-helper-right', 'adversary', 3, 3, SHARED_DEATH, SHARED_BIRTH),
    );
  }
  return board(cards);
}

describe('TheRisingRules — support invariants the retune may not touch (parent AC2)', () => {
  it('scores VP from the loser’s base strength, never its bonus-inflated total (parent AC2a)', () => {
    const withHelpers = resolveBoardFaceOffs(supportedLoserBoard(true)).faceOffs[0];
    // The same board with the losing champion's helpers removed: the support
    // bonus disappears, but the VP award must not move.
    const withoutHelpers = resolveBoardFaceOffs(supportedLoserBoard(false)).faceOffs[0];

    expect(withHelpers.winner).toBe('player');
    expect(withHelpers.adversarySupport.totalStrength).toBe(6);
    expect(withHelpers.adversarySupport.bonus).toBeGreaterThan(0);
    expect(withHelpers.playerVp).toBe(
      withHelpers.adversaryBaseStrength * FACE_OFF_VP_PER_STRENGTH,
    );
    expect(withHelpers.playerVp).not.toBe(
      withHelpers.adversaryTotal * FACE_OFF_VP_PER_STRENGTH,
    );
    expect(withHelpers.adversaryVp).toBe(0);
    // Support never moves the VP award: same loser base, same VP.
    expect(withHelpers.playerVp).toBe(withoutHelpers.playerVp);
    expect(withHelpers.adversaryVp).toBe(withoutHelpers.adversaryVp);
  });

  it('keeps a tie after every bonus neutral with zero VP (parent AC2b)', () => {
    // Mirrored helper pairs on both sides give identical support and identical
    // chronology whatever the magnitude, so the slot-2 tie survives the
    // retune. (The flanks are contested too, but they only add ties.)
    const mirroredSupport = board([
      card('p-helper-left', 'player', 1, 2, SHARED_DEATH, SHARED_BIRTH),
      card('p-champion', 'player', 2, 2, SHARED_DEATH, SHARED_BIRTH),
      card('p-helper-right', 'player', 3, 2, SHARED_DEATH, SHARED_BIRTH),
      card('a-helper-left', 'adversary', 1, 2, SHARED_DEATH, SHARED_BIRTH),
      card('a-champion', 'adversary', 2, 2, SHARED_DEATH, SHARED_BIRTH),
      card('a-helper-right', 'adversary', 3, 2, SHARED_DEATH, SHARED_BIRTH),
    ]);
    const resolution = resolveBoardFaceOffs(mirroredSupport);
    const faceOff = resolution.faceOffs.find(
      (candidate) => candidate.slotIndex === CHAMPION_SLOT,
    );
    expect(faceOff).toBeDefined();
    expect(faceOff!.playerSupport.bonus).toBe(faceOff!.adversarySupport.bonus);
    expect(faceOff!.tie).toBe(true);
    expect(faceOff!.outcome).toBe('tie');
    expect(faceOff!.playerTotal).toBe(faceOff!.adversaryTotal);
    expect(faceOff!.winner).toBeNull();
    expect(faceOff!.loserCardId).toBeNull();
    expect(faceOff!.removedCardIds).toEqual(['p-champion', 'a-champion']);
    expect(faceOff!.playerVp).toBe(0);
    expect(faceOff!.adversaryVp).toBe(0);
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.adversaryVpGained).toBe(0);
    // Every slot of the fixture tied, so nobody is left on the board.
    expect(resolution.tiedSlots).toEqual([1, 2, 3]);
    expect(resolution.swept.cards).toEqual([]);
  });

  it('removes only the losing champion on both paths, never a helper (parent AC2c)', () => {
    const fixture = supportedPlayerBoard(2);
    const endOfBoard = resolveBoardFaceOffs(fixture);
    expect(endOfBoard.faceOffs[0].winner).toBe('player');
    expect(endOfBoard.removedCardIds).toEqual(['a-champion']);
    expect(endOfBoard.swept.cards.map((survivor) => survivor.cardId)).toEqual(
      expect.arrayContaining(['p-helper-left', 'p-champion', 'p-helper-right']),
    );

    const immediate = resolveImmediateFaceOffs(fixture, {
      side: 'player',
      slotIndex: CHAMPION_SLOT,
    });
    expect(immediate.steps[0].winner).toBe('player');
    expect(immediate.steps[0].removedCardIds).toEqual(['a-champion']);
    expect(immediate.board.cards.map((survivor) => survivor.cardId)).toEqual(
      expect.arrayContaining(['p-helper-left', 'p-champion', 'p-helper-right']),
    );
  });

  it('never lets support gate a placement (parent AC2d)', () => {
    const legalSpirit = 'aoife-mac-murrough';
    const illegalSpirit = 'asenath-nicholson'; // 1792–1855: never meets Henry II.

    /** A slot-2 face-off for `spiritId`, flanked by eligible player helpers or not. */
    function placementFixture(helpers: boolean, spiritId: string): RisingState {
      const state = createInitialState({
        drawDeck: [],
        startingHand: [spiritId],
        adversaryDeck: [],
        adversaryHand: [],
      });
      const cards: Readonly<Record<number, { player?: string; adversary?: string }>> = helpers
        ? {
            1: { player: 'diarmait-mac-murchada' },
            2: { adversary: 'henry-ii' },
            3: { player: 'ruaidri-ua-conchobair' },
          }
        : { 2: { adversary: 'henry-ii' } };
      const boardSlots: BoardSlot[] = Array.from(
        { length: BOARD_SLOT_COUNT },
        (_unused, index) => {
          const spec = cards[index] ?? {};
          return {
            player: spec.player
              ? [{ spiritId: spec.player, eraId: 'test-era', year: 0 }]
              : [],
            adversary: spec.adversary
              ? [{ adversaryId: spec.adversary, eraId: 'test-era' }]
              : [],
          };
        },
      );
      return { ...state, board: boardSlots };
    }

    const withHelpers = placementFixture(true, legalSpirit);
    const withoutHelpers = placementFixture(false, legalSpirit);

    // The flanking cards really are eligible helpers once the spirit lands.
    const placed: RisingState = {
      ...withHelpers,
      board: withHelpers.board.map((slot, index) =>
        index === CHAMPION_SLOT
          ? { ...slot, player: [{ spiritId: legalSpirit, eraId: 'test-era', year: 0 }] }
          : slot,
      ),
    };
    expect(
      evaluateSupportBonus(stateBoardToLoopBoard(placed), 'player', CHAMPION_SLOT).bonus,
    ).toBeGreaterThan(0);

    // Same placement, same verdict: support is not part of the gate.
    expect(canPlaceFromHand(withHelpers, legalSpirit, CHAMPION_SLOT)).toEqual(
      canPlaceFromHand(withoutHelpers, legalSpirit, CHAMPION_SLOT),
    );
    expect(canPlaceFromHand(withHelpers, legalSpirit, CHAMPION_SLOT).legal).toBe(true);

    // Same for an illegal placement: helpers cannot make a non-contemporary
    // contest legal either.
    expect(
      canPlaceFromHand(placementFixture(true, illegalSpirit), illegalSpirit, CHAMPION_SLOT),
    ).toEqual(canPlaceFromHand(placementFixture(false, illegalSpirit), illegalSpirit, CHAMPION_SLOT));
    expect(
      canPlaceFromHand(placementFixture(true, illegalSpirit), illegalSpirit, CHAMPION_SLOT).legal,
    ).toBe(false);
  });

  it('resolves deterministically through every public entry point (parent AC2e)', () => {
    const fixture = supportedLoserBoard(true);
    const before = structuredClone(fixture);

    const support = evaluateSupportBonus(fixture, 'adversary', CHAMPION_SLOT);
    expect(evaluateSupportBonus(fixture, 'adversary', CHAMPION_SLOT)).toEqual(support);

    const endOfBoard = resolveBoardFaceOffs(fixture);
    expect(resolveBoardFaceOffs(fixture)).toEqual(endOfBoard);
    expect(endOfBoard.faceOffs[0].adversarySupport).toEqual(support);

    const placement = { side: 'player', slotIndex: CHAMPION_SLOT } as const;
    const immediate = resolveImmediateFaceOffs(fixture, placement);
    expect(resolveImmediateFaceOffs(fixture, placement)).toEqual(immediate);
    expect(immediate.steps[0].adversarySupport).toEqual(support);

    // Pure: the input board is never mutated by any of the entry points.
    expect(fixture).toEqual(before);
  });

  it('resolves both sides with identical arithmetic (parent AC2f)', () => {
    const playerSide = resolveBoardFaceOffs(supportedPlayerBoard(2)).faceOffs[0];
    // The mirror: the adversary now carries the capped helper pair and the
    // player the lone strength-2 champion.
    const adversarySide = resolveBoardFaceOffs(board([
      card('a-helper-left', 'adversary', 1, 3, SHARED_DEATH, SHARED_BIRTH),
      card('a-champion', 'adversary', 2, 3, SHARED_DEATH, SHARED_BIRTH),
      card('a-helper-right', 'adversary', 3, 3, SHARED_DEATH, SHARED_BIRTH),
      card('p-champion', 'player', 2, 2, SHARED_DEATH, SHARED_BIRTH),
    ])).faceOffs[0];

    expect(playerSide.winner).toBe('player');
    expect(adversarySide.winner).toBe('adversary');
    // The support arithmetic is the same for both sides …
    expect(adversarySide.adversarySupport.totalStrength).toBe(
      playerSide.playerSupport.totalStrength,
    );
    expect(adversarySide.adversarySupport.bonus).toBe(playerSide.playerSupport.bonus);
    expect(adversarySide.adversarySupport.helpers.map((helper) => helper.strength)).toEqual(
      playerSide.playerSupport.helpers.map((helper) => helper.strength),
    );
    expect(adversarySide.adversaryTotal).toBe(playerSide.playerTotal);
    // … and so is the VP basis: the winner scores the loser's base strength.
    expect(adversarySide.adversaryVp).toBe(playerSide.playerVp);
    expect(adversarySide.adversaryVp).toBe(2 * FACE_OFF_VP_PER_STRENGTH);
  });
});

// ── Support sweep: both-paths parity (parent AC5) ───────────
//
// RISE-0MW3FPM1C000N7T6. The immediate path applies the **same** sweep rule as
// the end-of-board resolver (both call `sweptSupporterStacks`), so for the same
// board the two paths must select the same cards. The whole block runs with the
// flag pinned **on**; the flag-off pins live in the suite above.

describe('TheRisingRules — the support sweep agrees across both resolution paths (parent AC5)', () => {
  beforeEach(() => {
    setFaceOffSupportSweepOverride(true);
  });
  afterEach(() => {
    resetFaceOffSupportSweepOverride();
  });

  /** The cards each path leaves on the board, as a comparable id set. */
  function survivorIds(cards: readonly BoardCard[]): string[] {
    return cards.map((card) => card.cardId).sort();
  }

  it('runs with the support-sweep flag on, so these specs cannot drift on the ambient default', () => {
    expect(getFaceOffSupportSweep()).toBe(true);
  });

  it('sweeps the same cards on a win through both paths', () => {
    const fixture = losingChampionWithBonusBoard();
    const endOfBoard = resolveBoardFaceOffs(fixture);
    const immediate = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 2 });

    expect(endOfBoard.faceOffs[0]?.winner).toBe('player');
    expect(immediate.steps[0]?.outcome).toBe('player');
    expect(immediate.steps[0]?.removedCardIds).toEqual(
      endOfBoard.faceOffs[0]?.removedCardIds,
    );
    expect(survivorIds(immediate.board.cards)).toEqual(
      survivorIds(endOfBoard.swept.cards),
    );
  });

  it('sweeps the same cards on a tie through both paths', () => {
    const fixture = tiedChampionsWithSupportersBoard();
    const endOfBoard = resolveBoardFaceOffs(fixture);
    const immediate = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 2 });

    expect(endOfBoard.faceOffs[0]?.tie).toBe(true);
    expect(immediate.steps[0]?.outcome).toBe('tie');
    expect(immediate.steps[0]?.removedCardIds).toEqual(
      endOfBoard.faceOffs[0]?.removedCardIds,
    );
    expect(immediate.steps[0]?.removedCardIds).toEqual([
      'p-champion',
      'a-champion',
      'p-support',
      'a-support',
    ]);
    expect(immediate.board.cards).toEqual([]);
    expect(endOfBoard.swept.cards).toEqual([]);
  });

  it('sweeps the same cards when attrition wipes the winner through both paths', () => {
    // The player wins on support alone and pays more damage than its whole
    // stack: the slot is tie-equivalent, so both sides' supporters leave.
    const wipeBoard = board([
      card('p-helper-left', 'player', 1, 3, 1100),
      card('p-champion', 'player', 2, 1, 1200),
      card('p-helper-right', 'player', 3, 3, 1300),
      card('a-champion', 'adversary', 2, 2, 1250),
    ]);
    const endOfBoard = resolveBoardFaceOffs(wipeBoard, { attrition: true });
    const immediate = resolveImmediateFaceOffs(
      wipeBoard,
      { side: 'player', slotIndex: 2 },
      { attrition: true },
    );

    expect(endOfBoard.wipedSlots).toEqual([2]);
    expect(immediate.steps[0]?.attrition).toMatchObject({ winner: 'player', wiped: true });
    expect(immediate.steps[0]?.removedCardIds).toEqual(
      endOfBoard.faceOffs[0]?.removedCardIds,
    );
    expect(immediate.steps[0]?.removedCardIds).toEqual([
      'p-champion',
      'a-champion',
      'p-helper-left',
      'p-helper-right',
    ]);
    expect(immediate.board.cards).toEqual([]);
    expect(endOfBoard.swept.cards).toEqual([]);
  });

  it('sweeps nothing on either path when the flag is off (legacy parity)', () => {
    const fixture = losingChampionWithBonusBoard();
    const options = { supportSweep: false } as const;
    const endOfBoard = resolveBoardFaceOffs(fixture, options);
    const immediate = resolveImmediateFaceOffs(
      fixture,
      { side: 'player', slotIndex: 2 },
      options,
    );

    expect(endOfBoard.faceOffs[0]?.removedCardIds).toEqual(['a-champion']);
    expect(immediate.steps[0]?.removedCardIds).toEqual(['a-champion']);
    expect(survivorIds(immediate.board.cards)).toEqual(
      survivorIds(endOfBoard.swept.cards),
    );
  });
});

// ── The invariants the supporter sweep must preserve ────────
//
// RISE-0MW3FPJ68005IIUG — slice 1 of “Defeat both face-off target and their
// supporters” (RISE-0MW0VQ6NL0017E5T). The sweep widens **which cards leave**
// a face-off; it must never move the arithmetic, the tie/wipe rule, the void
// rule, the slot-0 shift or the `instantFaceOff` disposal zones.
//
// Every spec below runs with the build-time flag pinned **on** — the ruleset
// that owns the widened removal — and reads only the resolver's own records
// (`SlotFaceOff`, `ImmediateFaceOffStep`, `removedCardIds`, `swept`), so a
// sweep that perturbs one of these invariants fails here loudly instead of
// shifting it silently. The legacy-ruleset pins for the same rules live in the
// suites above; these are their post-sweep counterparts.

/** The wipe board: the player wins on support alone and cannot survive its own win. */
function attritionWipeBoard(): LoopBoard {
  return board([
    card('p-helper-left', 'player', 1, 3, 1100),
    card('p-champion', 'player', 2, 1, 1200),
    card('p-helper-right', 'player', 3, 3, 1300),
    card('a-champion', 'adversary', 2, 2, 1250),
  ]);
}

describe('TheRisingRules — invariants the supporter sweep must preserve (RISE-0MW3FPJ68005IIUG)', () => {
  beforeEach(() => {
    setFaceOffSupportSweepOverride(true);
  });
  afterEach(() => {
    resetFaceOffSupportSweepOverride();
  });

  it('runs with the support-sweep flag on, so these pins defend the sweep-on ruleset', () => {
    expect(getFaceOffSupportSweep()).toBe(true);
  });

  it('scores a win from the loser’s base strength, never its support bonus (sweep parent AC1)', () => {
    const resolution = resolveBoardFaceOffs(losingChampionWithBonusBoard());
    const faceOff = resolution.faceOffs[0];
    // The losing champion really does carry support: the sweep removes those
    // helpers, but the bonus must never reach the VP basis on the way out.
    expect(faceOff.adversarySupport.bonus).toBeGreaterThan(0);
    expect(faceOff.adversaryTotal).toBeGreaterThan(faceOff.adversaryBaseStrength);
    expect(faceOff.winner).toBe('player');
    expect(faceOff.playerVp).toBe(faceOff.adversaryBaseStrength * FACE_OFF_VP_PER_STRENGTH);
    expect(faceOff.playerVp).not.toBe(faceOff.adversaryTotal * FACE_OFF_VP_PER_STRENGTH);
    expect(faceOff.adversaryVp).toBe(0);
    expect(resolution.playerVpGained).toBe(faceOff.playerVp);
    expect(resolution.adversaryVpGained).toBe(0);
  });

  it('keeps an exact tie a mutual destruction with no VP (sweep parent AC2)', () => {
    const resolution = resolveBoardFaceOffs(tiedChampionsWithSupportersBoard());
    const faceOff = resolution.faceOffs[0];
    expect(faceOff.tie).toBe(true);
    expect(faceOff.outcome).toBe('tie');
    expect(faceOff.winner).toBeNull();
    expect(faceOff.loser).toBeNull();
    expect(faceOff.loserCardId).toBeNull();
    expect(faceOff.playerVp).toBe(0);
    expect(faceOff.adversaryVp).toBe(0);
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.adversaryVpGained).toBe(0);
    expect(resolution.tiedSlots).toEqual([2]);
    // Both champions leave: the sweep widens the removal, never the result.
    expect(faceOff.removedCardIds).toEqual(
      expect.arrayContaining(['p-champion', 'a-champion']),
    );
  });

  it('keeps an attrition wipe tie-equivalent with no VP (sweep parent AC4)', () => {
    const resolution = resolveBoardFaceOffs(attritionWipeBoard(), { attrition: true });
    const faceOff = resolution.faceOffs[0];
    expect(faceOff.attrition).toMatchObject({ winner: 'player', wiped: true });
    expect(faceOff.tie).toBe(true);
    expect(faceOff.outcome).toBe('tie');
    expect(faceOff.winner).toBeNull();
    expect(faceOff.playerVp).toBe(0);
    expect(faceOff.adversaryVp).toBe(0);
    expect(resolution.wipedSlots).toEqual([2]);
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.adversaryVpGained).toBe(0);
    // A wipe destroys both champions; it is never scored as a win.
    expect(faceOff.removedCardIds).toEqual(
      expect.arrayContaining(['p-champion', 'a-champion']),
    );
  });

  it('leaves a voided slot awarding nothing and removing nothing (sweep parent AC1/AC2)', () => {
    const resolution = resolveBoardFaceOffs(voidSlotBoard());
    expect(resolution.voidedSlots).toEqual([1]);
    expect(resolution.faceOffs).toEqual([]);
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.adversaryVpGained).toBe(0);
    expect(resolution.removedCardIds).toEqual([]);
    // Every card — both champions and both flanking neighbours — stays in play.
    expect(resolution.swept.cards.map((survivor) => survivor.cardId)).toEqual([
      'p-neighbour-left',
      'p-champion',
      'p-neighbour-right',
      'a-champion',
    ]);
  });

  it('leaves an unopposed slot whole and awards nothing (no auto-win path survives)', () => {
    // The fill-triggered **auto-win** this case was originally framed around was
    // retired with the death-date clock (RISE-0MVRZKAKN002SFWM), so the
    // surviving invariant is the stronger “nothing happens”: an unopposed stack
    // is not a face-off, scores no VP and loses no member — the sweep must
    // never reintroduce a score or a removal here. Reuses the shared
    // `[2, 2]` stack builder (RISE-0MVSRU8FA008O1W4).
    const resolution = resolveBoardFaceOffs(buildStackedBoard([TWO_CARD_STACK]));
    expect(resolution.faceOffs).toEqual([]);
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.adversaryVpGained).toBe(0);
    expect(resolution.removedCardIds).toEqual([]);
    expect(resolution.swept.cards.map((survivor) => survivor.cardId)).toEqual([
      'fixture-two-2a',
      'fixture-two-2b',
    ]);
  });

  it('compacts a winning slot-0 resolution to the first occupied slot through the fold (sweep parent AC5)', () => {
    // No adjacent supporters in this fixture, so the sweep-on removal is exactly
    // the two slot-0 stacks and the fold can apply it: the spec isolates the
    // **shift** rule the sweep must not alter. Strongbow (spirit, strength 3)
    // beats Strongbow (adversary, strength 2) at slot 0; Aoife waits at slot 2.
    const before = buildAttritionState([
      {
        side: 'player',
        slotIndex: 0,
        members: [
          { cardId: 'richard-de-clare-strongbow', strength: 3, birthYear: 1130, deathYear: 1176 },
        ],
      },
      {
        side: 'adversary',
        slotIndex: 0,
        members: [{ cardId: 'strongbow', strength: 2, birthYear: 1130, deathYear: 1176 }],
      },
      {
        side: 'player',
        slotIndex: 2,
        members: [
          { cardId: 'aoife-mac-murrough', strength: 1, birthYear: 1145, deathYear: 1188 },
        ],
      },
    ]);

    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(before),
      { side: 'adversary', slotIndex: 0 },
      { mechanic: 'progressiveFaceOff' },
    );
    // The per-step record says the timeline moved — never inferred from VP.
    expect(resolution.steps).toHaveLength(1);
    expect(resolution.steps[0].slotIndex).toBe(0);
    expect(resolution.steps[0].shifted).toBe(true);

    const folded = foldImmediateResolution(before, resolution, 'adversary-play');
    expect(folded.rejected).toBeNull();
    // Both slot-0 stacks left; the survivor compacted to the first occupied
    // slot (slot 2 → slot 0) and the last slot stayed empty.
    expect(folded.state.board[0].player.map((member) => member.spiritId)).toEqual([
      'aoife-mac-murrough',
    ]);
    expect(folded.state.board[1]).toEqual({ player: [], adversary: [] });
    expect(folded.state.board[BOARD_SLOT_COUNT - 1]).toEqual({ player: [], adversary: [] });
  });

  describe('instantFaceOff disposal is unchanged by the sweep', () => {
    beforeEach(() => {
      setProgressionMechanicOverride('instantFaceOff');
    });
    afterEach(() => {
      resetProgressionMechanicOverride();
    });

    it('sends the loser to its owner’s discard and the winner to its deck bottom, keeping the winner’s supporter (sweep parent AC3/AC6)', () => {
      // Slot 2: Aoife (strength 1) loses to the adversary Strongbow (strength 2),
      // who is supported by Henry II in slot 3. The fixture is deliberately
      // **non-zero**, so the record carries no shift, and the winner's supporter
      // is swept by nobody.
      const before = buildAttritionState([
        {
          side: 'player',
          slotIndex: 2,
          members: [
            { cardId: 'aoife-mac-murrough', strength: 1, birthYear: 1145, deathYear: 1188 },
          ],
        },
        {
          side: 'adversary',
          slotIndex: 2,
          members: [{ cardId: 'strongbow', strength: 2, birthYear: 1130, deathYear: 1176 }],
        },
        {
          side: 'adversary',
          slotIndex: 3,
          members: [{ cardId: 'henry-ii', strength: 1, birthYear: 1133, deathYear: 1189 }],
        },
      ]);

      const resolution = resolveImmediateFaceOffs(stateBoardToLoopBoard(before), {
        side: 'player',
        slotIndex: 2,
      });
      const step = resolution.steps[0];
      expect(step.winner).toBe('adversary');
      expect(step.loserCardId).toBe('aoife-mac-murrough');
      // Only a slot-0 resolution shifts the timeline.
      expect(step.shifted).toBe(false);
      // The winner's supporter is a helper, not a resolved card: it stays.
      expect(step.adversarySupport.helperIds).toEqual(['henry-ii']);
      expect(step.removedCardIds).toEqual(['aoife-mac-murrough', 'strongbow']);
      // The zone record: loser → discard, winner → deck bottom, nothing else.
      // (The record's order is not an invariant, so the destinations are read
      // per card.)
      expect(step.disposals).toHaveLength(2);
      expect(step.disposals).toEqual(
        expect.arrayContaining([
          { cardId: 'aoife-mac-murrough', side: 'player', destination: 'discard' },
          { cardId: 'strongbow', side: 'adversary', destination: 'deck' },
        ]),
      );

      const folded = foldImmediateResolution(before, resolution, 'player-play');
      expect(folded.rejected).toBeNull();
      expect(folded.state.playerDiscard).toContain('aoife-mac-murrough');
      expect(folded.state.adversaryDiscard).toEqual([]);
      expect(folded.state.adversaryDeck).toEqual(['strongbow']);
      // The resolved slot is empty and the winner's supporter never left.
      expect(folded.state.board[2]).toEqual({ player: [], adversary: [] });
      expect(folded.state.board[3].adversary.map((member) => member.adversaryId)).toEqual([
        'henry-ii',
      ]);
    });
  });

  it('resolves the same board and seed identically on repeated runs through every entry point (sweep parent: deterministic and seed-stable)', () => {
    const tieBoard = tiedChampionsWithSupportersBoard();
    const tieSnapshot = structuredClone(tieBoard);
    expect(resolveBoardFaceOffs(tieBoard)).toEqual(resolveBoardFaceOffs(tieBoard));
    // Pure: no board state is consumed or mutated by a resolution.
    expect(tieBoard).toEqual(tieSnapshot);

    const wipeBoard = attritionWipeBoard();
    const wipeSnapshot = structuredClone(wipeBoard);
    const placement = { side: 'player', slotIndex: 2 } as const;
    const options = { attrition: true, seed: 20261105 } as const;
    const first = resolveImmediateFaceOffs(wipeBoard, placement, options);
    const second = resolveImmediateFaceOffs(wipeBoard, placement, options);
    // No time or ambient random input leaks in: the seeded cascade replays.
    expect(second).toEqual(first);
    expect(wipeBoard).toEqual(wipeSnapshot);
  });
});
