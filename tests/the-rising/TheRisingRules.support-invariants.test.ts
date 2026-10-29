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
 * ({@link resolveBoardFaceOffs}, {@link resolveFillTriggeredBoard},
 * {@link resolveImmediateFaceOffs}); no face-off arithmetic is re-implemented
 * here. Fixtures are hand-built so they stay valid once the support bonus
 * starts reading adjacency: the same-side "helpers" in these boards are exactly
 * the neighbours a support bonus will later inspect.
 */

import { describe, expect, it } from 'vitest';
import {
  FACE_OFF_VP_PER_STRENGTH,
  resolveBoardFaceOffs,
  resolveFillTriggeredBoard,
  resolveImmediateFaceOffs,
  type BoardCard,
  type BoardSide,
  type LoopBoard,
} from '../../src/TheRisingRules';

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
): BoardCard {
  return {
    cardId,
    side,
    slotIndex,
    stackIndex: 0,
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
 * neighbours (the future support helpers). Their ordered death years give the
 * champion the existing +1 chronological bonus.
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
 * neighbours (chronological +1 **and** support +1) and still loses to a
 * stronger, bonusless player champion — support must never change the VP
 * basis (parent AC4).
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
    // The adversary champion's total is 1 (base) + 1 (chronological bonus)
    // + 1 (support from its two strength-1 neighbours) = 3, yet the player
    // must score VP from the **base** strength alone. A support bonus that
    // leaked into the VP basis would inflate this award.
    const resolution = resolveBoardFaceOffs(losingChampionWithBonusBoard());
    const faceOff = resolution.faceOffs[0];
    expect(faceOff.adversaryStrength).toBe(1);
    expect(faceOff.adversaryBonus).toBe(1);
    expect(faceOff.adversarySupport.bonus).toBe(1); // ceil((1+1)/2) from the two neighbours
    expect(faceOff.adversaryTotal).toBe(3);
    expect(faceOff.winner).toBe('player');
    expect(faceOff.playerVp).toBe(faceOff.adversaryStrength * FACE_OFF_VP_PER_STRENGTH);
    // Explicitly not derived from the modified total.
    expect(faceOff.playerVp).not.toBe(faceOff.adversaryTotal * FACE_OFF_VP_PER_STRENGTH);
    expect(faceOff.adversaryVp).toBe(0);
    expect(resolution.playerVpGained).toBe(1 * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.adversaryVpGained).toBe(0);
  });

  it('treats a tie after the chronological bonus as a player win with no VP (parent AC4)', () => {
    // Player champion 2 + chronological +1 + support +1 (two strength-1
    // neighbours) = 4 ties the bonusless adversary champion 4 with no
    // neighbours: still a player win, still no VP for either side — a tie
    // must never start scoring once modifiers (support) move the totals.
    const resolution = resolveBoardFaceOffs(board([
      card('p-helper-left', 'player', 1, 1, 1100),
      card('p-champion', 'player', 2, 2, 1200),
      card('p-helper-right', 'player', 3, 1, 1300),
      card('a-champion', 'adversary', 2, 4, 1250),
    ]));
    const faceOff = resolution.faceOffs[0];
    expect(faceOff.tie).toBe(true);
    expect(faceOff.playerTotal).toBe(faceOff.adversaryTotal);
    expect(faceOff.playerTotal).toBe(4);
    expect(faceOff.winner).toBe('player');
    expect(faceOff.loser).toBe('adversary');
    expect(faceOff.playerVp).toBe(0);
    expect(faceOff.adversaryVp).toBe(0);
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.adversaryVpGained).toBe(0);
    // The losing champion leaves; the tie does not remove anyone else.
    expect(resolution.removedCardIds).toEqual(['a-champion']);
  });

  it('removes only the losing champion, never a neighbouring card (parent AC4)', () => {
    const fixture = championWithNeighbourBoard();
    const resolution = resolveBoardFaceOffs(fixture);
    expect(resolution.faceOffs).toHaveLength(1);
    expect(resolution.faceOffs[0]).toMatchObject({
      slotIndex: 1,
      playerBonus: 1,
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
    // Mirror of the removal case: the adversary champion carries the bonus and
    // wins, so the **player** card is the one removed and the adversary scores
    // the player's base strength.
    const mirror = board([
      card('a-helper-left', 'adversary', 1, 1, 1100),
      card('a-champion', 'adversary', 2, 2, 1200),
      card('a-helper-right', 'adversary', 3, 1, 1300),
      card('p-champion', 'player', 2, 1, 1250),
    ]);
    const resolution = resolveBoardFaceOffs(mirror);
    const faceOff = resolution.faceOffs[0];
    expect(faceOff.winner).toBe('adversary');
    expect(faceOff.adversaryBonus).toBe(1);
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

    const fillFixture = board([
      card('p0', 'player', 0, 1, 1100),
      card('p1', 'player', 1, 2, 1200),
      card('p2', 'player', 2, 3, 1300),
      card('p3', 'player', 3, 2, 1400),
      card('p4', 'player', 4, 1, 1500),
      card('a2', 'adversary', 2, 2, 1250),
    ]);
    const fillBefore = structuredClone(fillFixture);
    expect(resolveFillTriggeredBoard(fillFixture)).toEqual(resolveFillTriggeredBoard(fillFixture));
    expect(fillFixture).toEqual(fillBefore);

    const immediateFixture = championWithNeighbourBoard();
    const immediateBefore = structuredClone(immediateFixture);
    const placement = { side: 'player', slotIndex: 1 } as const;
    expect(resolveImmediateFaceOffs(immediateFixture, placement)).toEqual(
      resolveImmediateFaceOffs(immediateFixture, placement),
    );
    expect(immediateFixture).toEqual(immediateBefore);
  });
});

// ── Parent AC7: void and auto-win safety ───────────────────

/** Birth/death years that put the two slot-1 champions' adult windows worlds apart. */
const LATE_BIRTH = 1792;
const LATE_DEATH = 1855;
const EARLY_BIRTH = 1133;
const EARLY_DEATH = 1189;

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

/** A player-side-full board of unopposed cards (no adversary anywhere). */
function unopposedBoard(): LoopBoard {
  return board([
    card('p0', 'player', 0, 1, 1100),
    card('p1', 'player', 1, 2, 1200),
    card('p2', 'player', 2, 1, 1300),
    card('p3', 'player', 3, 2, 1400),
    card('p4', 'player', 4, 1, 1500),
  ]);
}

describe('TheRisingRules — face-off safety net: void and auto-win safety (parent AC7)', () => {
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

  it('voids the slot on the fill-triggered path without disturbing the unopposed slots (parent AC7)', () => {
    const resolution = resolveFillTriggeredBoard(voidSlotBoard());
    expect(resolution.slots[1]).toMatchObject({
      slotIndex: 1,
      contested: true,
      void: true,
      winner: null,
      loser: null,
      loserCardId: null,
      playerTotal: null,
      adversaryTotal: null,
      tie: false,
      playerVp: 0,
      adversaryVp: 0,
    });
    expect(resolution.voidedSlots).toEqual([1]);
    // Neither void champion is removed or scored...
    expect(resolution.removedCardIds).not.toContain('p-champion');
    expect(resolution.removedCardIds).not.toContain('a-champion');
    expect(resolution.swept.cards.map((survivor) => survivor.cardId)).toEqual(
      expect.arrayContaining(['p-champion', 'a-champion']),
    );
    expect(resolution.winningDeathYears).not.toContain(LATE_DEATH);
    expect(resolution.winningDeathYears).not.toContain(EARLY_DEATH);
    // ...while the two unopposed flanks auto-win on their **own** base
    // strength only — neither the void slot nor a neighbouring card inflates
    // the award.
    for (const slotIndex of [0, 2]) {
      expect(resolution.slots[slotIndex]).toMatchObject({
        contested: false,
        void: false,
        winner: 'player',
        playerTotal: null,
        playerVp: 1 * FACE_OFF_VP_PER_STRENGTH,
        adversaryVp: 0,
        winningDeathYear: 1300,
      });
    }
    expect(resolution.playerVpGained).toBe(2 * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.adversaryVpGained).toBe(0);
  });

  it('scores an unopposed auto-win its own base strength, never a bonus (parent AC7)', () => {
    // Slot 2 is bonus-eligible (both same-side neighbours are occupied and
    // ordered), yet an unopposed slot has no battle: no total, no bonus, no
    // removal — just the lone card's own strength in VP.
    const resolution = resolveFillTriggeredBoard(unopposedBoard());
    expect(resolution.slots[2]).toMatchObject({
      contested: false,
      void: false,
      winner: 'player',
      loser: null,
      playerTotal: null,
      adversaryTotal: null,
      playerVp: 1 * FACE_OFF_VP_PER_STRENGTH,
      adversaryVp: 0,
    });
    // No card is removed by an auto-win, and the award is exactly the sum of
    // the lone cards' base strengths (1 + 2 + 1 + 2 + 1).
    expect(resolution.removedCardIds).toEqual([]);
    expect(resolution.swept.cards).toHaveLength(5);
    expect(resolution.playerVpGained).toBe(7 * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.adversaryVpGained).toBe(0);
  });
});
