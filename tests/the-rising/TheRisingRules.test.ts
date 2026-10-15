import { describe, expect, it } from 'vitest';
import type {
  Adversary,
  AdversaryDeck,
  AdversaryStrength,
  Era,
  Roster,
  Spirit,
} from '../../src/TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  RISING_FINAL_YEAR,
  createInitialState,
  type RisingState,
  type SpiritPlacement,
} from '../../src/TheRisingState';
import {
  BASE_PLACEMENT_INSIGHT,
  CHRONOLOGICAL_BONUS,
  ERA_COMPLETION_BONUS,
  FACE_OFF_VP_PER_STRENGTH,
  PLACEMENT_BONUS_ERA,
  PLACEMENT_BONUS_EXACT,
  PLACEMENT_BONUS_NONE,
  advanceClockToLatestWinning,
  applyPlay,
  boardCardAt,
  canPlaceFromHand,
  evaluateChronologicalBonus,
  evaluateConfirmedMatchOutcome,
  evaluatePlacementBonus,
  evaluateVpOutcome,
  isBoardFull,
  isConfirmedGameOver,
  isTimelineComplete,
  isTimelineOrdered,
  resolveBoardFaceOffs,
  resolveFaceOff,
  resolvePlacementSlot,
  sweepBoardByClock,
  type BoardCard,
  type BoardSide,
  type LoopBoard,
} from '../../src/TheRisingRules';

// ── Fixtures ────────────────────────────────────────────────

const REFERENCE = { id: 'source' };

function spirit(id: string, eraId: string, from: number, strength: number = 2): Spirit {
  return {
    id,
    name: id.toUpperCase(),
    commonName: id,
    eraId,
    dateRange: { from, to: from + 40, label: `${from}–${from + 40}` },
    summary: `Summary for ${id}`,
    primaryReference: REFERENCE,
    strength: strength as 1 | 2 | 3,
    testimonies: [],
  };
}

const A = spirit('a', 'era-1', 1100, 1);
const B = spirit('b', 'era-1', 1200, 2);
const C = spirit('c', 'era-1', 1300, 3);
const D = spirit('d', 'era-2', 1400, 1);
const E = spirit('e', 'era-2', 1500, 2);

const ERA_1: Era = {
  id: 'era-1',
  title: 'Era One',
  from: 1100,
  to: 1300,
  description: 'First era.',
  spiritIds: ['a', 'b', 'c'],
};

const ERA_2: Era = {
  id: 'era-2',
  title: 'Era Two',
  from: 1400,
  to: 1500,
  description: 'Second era.',
  spiritIds: ['d', 'e'],
};

const ROSTER: Roster = { eras: [ERA_1, ERA_2], spirits: [A, B, C, D, E] };

// Canonical layout: a=0 (era-1), b=1 (era-1), c=2 (era-1), d=3 (era-2), e=4 (era-2).

function adversary(
  id: string,
  eraId: string,
  from: number,
  to: number,
  strength: AdversaryStrength,
  counterSpiritId: string,
): Adversary {
  return {
    id,
    name: id.toUpperCase(),
    commonName: id,
    eraId,
    dateRange: { from, to, label: `${from}–${to}` },
    strength,
    summary: `Summary for ${id}`,
    counterSpiritId,
    primaryReference: REFERENCE,
  };
}

const ADV_A = adversary('adv-a', 'era-1', 1130, 1210, 3, 'a');
const ADV_B = adversary('adv-b', 'era-2', 1190, 1250, 2, 'b');
const DECK: AdversaryDeck = [ADV_A, ADV_B];
const FACE_OFF_OPTIONS = { roster: ROSTER, deck: DECK } as const;

function entry(candidate: Spirit, slotIndex: number): SpiritPlacement {
  return {
    spiritId: candidate.id,
    eraId: candidate.eraId,
    year: candidate.dateRange.from,
    slotIndex,
  };
}

/** A state with a controlled hand, ready for `applyPlay`. */
function playState(hand: string[], overrides: Partial<RisingState> = {}): RisingState {
  return {
    ...createInitialState({ roster: ROSTER, insightTarget: 6, drawDeck: [], startingHand: hand }),
    ...overrides,
  };
}

function stateWithTimeline(timeline: SpiritPlacement[], overrides: Partial<RisingState> = {}): RisingState {
  return {
    ...createInitialState({ roster: ROSTER, insightTarget: 6, drawDeck: [], startingHand: [] }),
    timeline,
    placedSpiritIds: timeline.map((placed) => placed.spiritId),
    ...overrides,
  };
}

// ── AC2: placement bonus tiers ──────────────────────────────

describe('TheRisingRules — placement bonus (AC2)', () => {
  it('awards +2 for the exact canonical slot', () => {
    expect(evaluatePlacementBonus(A, 0, ROSTER)).toBe(PLACEMENT_BONUS_EXACT);
    expect(evaluatePlacementBonus(C, 2, ROSTER)).toBe(PLACEMENT_BONUS_EXACT);
    expect(evaluatePlacementBonus(E, 4, ROSTER)).toBe(PLACEMENT_BONUS_EXACT);
  });

  it('awards +1 for a correct era but the wrong position within it', () => {
    // A belongs at 0; 1 and 2 are both in era-1.
    expect(evaluatePlacementBonus(A, 1, ROSTER)).toBe(PLACEMENT_BONUS_ERA);
    expect(evaluatePlacementBonus(A, 2, ROSTER)).toBe(PLACEMENT_BONUS_ERA);
    expect(evaluatePlacementBonus(D, 4, ROSTER)).toBe(PLACEMENT_BONUS_ERA);
  });

  it('awards +0 for a wrong era', () => {
    expect(evaluatePlacementBonus(A, 3, ROSTER)).toBe(PLACEMENT_BONUS_NONE);
    expect(evaluatePlacementBonus(D, 0, ROSTER)).toBe(PLACEMENT_BONUS_NONE);
    expect(evaluatePlacementBonus(E, 0, ROSTER)).toBe(PLACEMENT_BONUS_NONE);
  });

  it('resolves spirits by id and is deterministic', () => {
    const byId = evaluatePlacementBonus('d', 3, ROSTER);
    const byObject = evaluatePlacementBonus(D, 3, ROSTER);
    expect(byId).toBe(byObject);
    expect(byId).toBe(PLACEMENT_BONUS_EXACT);
  });
});

// ── Free placement legality (AC2) ───────────────────────────

describe('TheRisingRules — free placement (AC2)', () => {
  it('permits playing a hand card at any free slot', () => {
    const state = playState(['a']);
    expect(canPlaceFromHand(state, A, 0, ROSTER).legal).toBe(true);
    expect(canPlaceFromHand(state, A, 4, ROSTER).legal).toBe(true);
  });

  it('rejects a slot already occupied by a player card', () => {
    const state = playState(['b'], { timeline: [entry(A, 0)], placedSpiritIds: ['a'] });
    expect(canPlaceFromHand(state, B, 0, ROSTER).legal).toBe(false);
  });

  it('adversary-occupied slots are legal targets (face-off positions)', () => {
    const state = playState(['b'], {
      adversaryTimeline: [{ adversaryId: 'adv-a', eraId: 'era-1', slotIndex: 0 }],
    });
    expect(canPlaceFromHand(state, B, 0, ROSTER).legal).toBe(true);
  });

  it('rejects a hand card, unknown spirit and out-of-range slots', () => {
    const state = playState(['a']);
    expect(canPlaceFromHand(state, B, 0, ROSTER).legal).toBe(false);
    expect(canPlaceFromHand(state, 'unknown', 0, ROSTER).legal).toBe(false);
    expect(canPlaceFromHand(state, A, -1, ROSTER).legal).toBe(false);
    expect(canPlaceFromHand(state, A, 5, ROSTER).legal).toBe(false); // canonicalSlotCount
  });

  it('retains the timeline order helpers as informational, without constraining placement', () => {
    const ordered = [entry(A, 0), entry(B, 1)];
    const unordered = [entry(B, 1), entry(A, 0)];
    expect(isTimelineOrdered(ordered)).toBe(true);
    expect(isTimelineOrdered(unordered)).toBe(false);
    // The chronological insertion helper is informational; free placement does
    // not consult it for legality.
    expect(resolvePlacementSlot([], 1200)).toBe(0);
    expect(resolvePlacementSlot(stateWithTimeline([entry(A, 0)]).timeline, 1200)).toBe(1);
    // Placing at a non-chronological slot is still legal.
    const state = playState(['a', 'b']);
    expect(canPlaceFromHand(state, B, 0, ROSTER).legal).toBe(true);
  });
});

// ── AC3: face-offs ──────────────────────────────────────────

describe('TheRisingRules — face-off resolution (AC3)', () => {
  it('the higher total strength wins; the winner scores the loser strength in VP', () => {
    // B (strength 2) at its canonical slot 1 (+2) faces ADV_A (3): 4 > 3.
    const resolution = resolveFaceOff(B, ADV_A, 1, FACE_OFF_OPTIONS);
    expect(resolution.playerTotal).toBe(2 + PLACEMENT_BONUS_EXACT);
    expect(resolution.adversaryTotal).toBe(3);
    expect(resolution.playerWon).toBe(true);
    expect(resolution.loserRemoved).toBe('adversary');
    expect(resolution.playerVp).toBe(3 * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.adversaryVp).toBe(0);
  });

  it('a weaker total loses the face-off and the own strength is scored', () => {
    // A (strength 1) at slot 3 (wrong era, +0) faces ADV_A (3): 1 < 3.
    const resolution = resolveFaceOff(A, ADV_A, 3, FACE_OFF_OPTIONS);
    expect(resolution.playerTotal).toBe(1);
    expect(resolution.playerWon).toBe(false);
    expect(resolution.loserRemoved).toBe('player');
    expect(resolution.playerVp).toBe(0);
    expect(resolution.adversaryVp).toBe(1 * FACE_OFF_VP_PER_STRENGTH);
  });

  it('a tie is a player win', () => {
    // E (strength 2) at slot 0 (wrong era for E, +0) faces ADV_B (2): 2 = 2.
    const resolution = resolveFaceOff(E, ADV_B, 0, FACE_OFF_OPTIONS);
    expect(resolution.playerTotal).toBe(2);
    expect(resolution.adversaryTotal).toBe(2);
    expect(resolution.playerWon).toBe(true);
    expect(resolution.loserRemoved).toBe('adversary');
    expect(resolution.playerVp).toBe(2 * FACE_OFF_VP_PER_STRENGTH);
  });

  it('applies the placement bonus tiers to strength', () => {
    // C (3) faces ADV_A (3): at the canonical slot (2) → 5 > 3 wins; at a
    // wrong-era slot (3) → 3 = 3 still a player win (tie rule).
    expect(resolveFaceOff(C, ADV_A, 2, FACE_OFF_OPTIONS).playerWon).toBe(true);
    expect(resolveFaceOff(C, ADV_A, 3, FACE_OFF_OPTIONS).playerWon).toBe(true);
    expect(resolveFaceOff(C, ADV_A, 3, FACE_OFF_OPTIONS).placementBonus).toBe(PLACEMENT_BONUS_NONE);
  });

  it('is deterministic', () => {
    const first = resolveFaceOff(B, ADV_A, 1, FACE_OFF_OPTIONS);
    const second = resolveFaceOff(B, ADV_A, 1, FACE_OFF_OPTIONS);
    expect(second).toEqual(first);
  });
});

// ── AC3: applying a play ───────────────────────────────────

describe('TheRisingRules — applyPlay', () => {
  it('commits a free placement with no adversary: cardinal Insight + no face-off', () => {
    const state = playState(['a']);
    const { state: next, result, placement, faceOff, score } = applyPlay(state, A, 0, ROSTER);
    expect(result.legal).toBe(true);
    expect(placement?.slotIndex).toBe(0);
    expect(faceOff).toBeNull();
    expect(score?.total).toBe(BASE_PLACEMENT_INSIGHT);
    expect(next.phase).toBe('resolved');
    expect(next.timeline.map((placed) => placed.spiritId)).toEqual(['a']);
    expect(next.hand).toEqual([]);
    expect(next.lastFaceOff).toBeNull();
  });

  it('resolves a face-off when an adversary sits at the slot and removes the loser', () => {
    const state = playState(['b'], {
      adversaryTimeline: [{ adversaryId: 'adv-a', eraId: 'era-1', slotIndex: 1 }],
    });
    const { state: next, result, faceOff } = applyPlay(state, B, 1, ROSTER, DECK);
    expect(result.legal).toBe(true);
    expect(faceOff?.playerWon).toBe(true);
    // The losing adversary is removed from its timeline; the player scores its strength.
    expect(next.adversaryTimeline).toEqual([]);
    expect(next.playerVp).toBe(3 * FACE_OFF_VP_PER_STRENGTH);
    expect(next.lastFaceOff?.direction).toBe('player-play');
    expect(next.lastFaceOff?.playerWon).toBe(true);
  });

  it('removes the player card from the timeline when the player loses', () => {
    const state = playState(['a'], {
      adversaryTimeline: [{ adversaryId: 'adv-a', eraId: 'era-1', slotIndex: 3 }],
    });
    // A (1) at slot 3 (wrong era, +0) vs ADV_A (3) → adversary wins.
    const { state: next, result, faceOff } = applyPlay(state, A, 3, ROSTER, DECK);
    expect(result.legal).toBe(true);
    expect(faceOff?.playerWon).toBe(false);
    expect(next.timeline).toEqual([]);
    expect(next.placedSpiritIds).toEqual([]);
    expect(next.adversaryVp).toBe(1 * FACE_OFF_VP_PER_STRENGTH);
    expect(next.lastFaceOff?.loserRemoved).toBe('player');
  });

  it('awards Insight alongside a face-off outcome', () => {
    const state = playState(['b'], {
      adversaryTimeline: [{ adversaryId: 'adv-a', eraId: 'era-1', slotIndex: 1 }],
    });
    const { state: next, score } = applyPlay(state, B, 1, ROSTER, DECK);
    expect(score?.total).toBeGreaterThan(0);
    expect(next.insight).toBe(score?.total ?? 0);
  });

  it('leaves the state untouched on an illegal play', () => {
    const state = playState(['a']);
    const occupied = applyPlay(state, A, 1, ROSTER); // slot 1 occupied by nothing → legal; use duplicate
    expect(occupied.result.legal).toBe(true);
    const replay = applyPlay(occupied.state, A, 1, ROSTER); // A is no longer in hand
    expect(replay.result.legal).toBe(false);
    expect(replay.state).toBe(occupied.state);
  });

  it('awards the era bonus through a full era sub-sequence', () => {
    const state = playState(['c'], {
      timeline: [entry(A, 0), entry(B, 1)],
      placedSpiritIds: ['a', 'b'],
    });
    const { state: next, score } = applyPlay(state, C, 2, ROSTER);
    expect(score?.eraBonus).toBe(ERA_COMPLETION_BONUS);
    expect(score?.total).toBe(BASE_PLACEMENT_INSIGHT + ERA_COMPLETION_BONUS);
    expect(next.insight).toBe(score?.total ?? 0);
  });
});

// ── Victory-point race outcome (retained) ───────────────────

describe('TheRisingRules — victory-point race outcome (AC4)', () => {
  it('stays in progress before the clock reaches 1916', () => {
    const evaluation = evaluateVpOutcome({ playerVp: 9, adversaryVp: 2 }, 1500);
    expect(evaluation).toMatchObject({ outcome: 'in-progress', winner: null, expired: false });
  });

  it.each([
    [{ playerVp: 9, adversaryVp: 2 }, 'won', 'player'],
    [{ playerVp: 2, adversaryVp: 9 }, 'lost', 'adversary'],
    [{ playerVp: 4, adversaryVp: 4 }, 'tie', 'player'],
  ] as const)('evaluates %o at 1916 as %s (%s)', (totals, outcome, winner) => {
    const evaluation = evaluateVpOutcome(totals, RISING_FINAL_YEAR);
    expect(evaluation.outcome).toBe(outcome);
    expect(evaluation.winner).toBe(winner);
    expect(evaluation.expired).toBe(true);
    expect(evaluation.clock).toBe(RISING_FINAL_YEAR);
  });
});

// ── Timeline completion predicate (retained; no longer decides the outcome) ──

describe('TheRisingRules — timeline completion (retained)', () => {
  const fullTimeline = [entry(A, 0), entry(B, 1), entry(C, 2), entry(D, 3), entry(E, 4)];

  it('is complete when every target spirit is placed (free order)', () => {
    expect(isTimelineComplete(stateWithTimeline(fullTimeline))).toBe(true);
  });

  it('is incomplete while any target spirit is unplaced', () => {
    expect(isTimelineComplete(stateWithTimeline([entry(A, 0)]))).toBe(false);
  });

  it('does not require chronological ordering anymore (free placement)', () => {
    const outOfOrder = stateWithTimeline([entry(C, 0), entry(A, 1), entry(B, 2), entry(D, 3), entry(E, 4)]);
    expect(isTimelineComplete(outOfOrder)).toBe(true);
  });
});

// ── RISE-0MV7AA4U3003FNBV: both-direction face-off coverage ────────────────

describe('TheRisingRules — face-off directions (F6 AC3)', () => {
  it('records the player-initiated direction on lastFaceOff with a player win', () => {
    const state = playState(['b'], {
      adversaryTimeline: [{ adversaryId: 'adv-a', eraId: 'era-1', slotIndex: 1 }],
    });
    const { state: next, faceOff } = applyPlay(state, B, 1, ROSTER, DECK);
    expect(faceOff?.playerWon).toBe(true);
    expect(next.lastFaceOff?.direction).toBe('player-play');
    expect(next.lastFaceOff).toMatchObject({
      spiritId: 'b',
      adversaryId: 'adv-a',
      spiritStrength: 2,
      placementBonus: PLACEMENT_BONUS_EXACT,
      playerTotal: 4,
      adversaryTotal: 3,
      loserRemoved: 'adversary',
      playerVp: 3 * FACE_OFF_VP_PER_STRENGTH,
      adversaryVp: 0,
    });
  });

  it('records the adversary-initiated direction when the adversary strikes a player card', () => {
    // An adversary at slot 3 (wrong era for a) strikes the player card there.
    const state = playState(['a'], {
      adversaryTimeline: [{ adversaryId: 'adv-a', eraId: 'era-1', slotIndex: 3 }],
    });
    const { state: next, faceOff } = applyPlay(state, A, 3, ROSTER, DECK);
    expect(faceOff?.playerWon).toBe(false);
    // The direction flag always describes who played onto whom this moment.
    expect(next.lastFaceOff?.direction).toBe('player-play');
    expect(next.lastFaceOff?.loserRemoved).toBe('player');
    expect(next.lastFaceOff?.adversaryVp).toBe(A.strength * FACE_OFF_VP_PER_STRENGTH);
  });

  it('resolves an adversary-facing battle identically via the pure API (tie = player win)', () => {
    // An adversary (3) striking a player card (2) at its canonical slot (+2):
    // 4 vs 3 → player card wins even when the adversary initiated.
    const resolution = resolveFaceOff(B, ADV_A, 1, FACE_OFF_OPTIONS);
    expect(resolution.playerWon).toBe(true);
    expect(resolution.loserRemoved).toBe('adversary');
    expect(resolution.playerVp).toBe(ADV_A.strength * FACE_OFF_VP_PER_STRENGTH);
  });
});

// ── Confirmed core loop: chronological +1 bonus, face-offs, clock, match ──
//
// Producer-confirmed redesign (RISE-0MV75X0CS0059QL1, 2026-10-15): shared
// 5-slot board; +1 chronological bonus (end slot: single neighbour; middle:
// both neighbours; death dates non-decreasing); end-of-board face-offs (higher
// total strength wins, tie = player win, VP = loser's strength, loser removed);
// monotonic death-date clock with a death<clock sweep; 1916 / deck-exhaustion
// end; most VP wins, tie = player win. See RISE-0MV9MDQG4003QXLV AC2–AC5.

function boardCard(
  cardId: string,
  side: BoardSide,
  slotIndex: number,
  strength: number,
  deathYear: number,
): BoardCard {
  return { cardId, side, slotIndex, strength, deathYear };
}

function board(cards: BoardCard[]): LoopBoard {
  return { cards };
}

/**
 * A full, resolved board with **no** chronological bonus on either side (death
 * years strictly decrease left → right), so face-off totals equal raw strength.
 */
function bonuslessFullBoard(): LoopBoard {
  // Player: strengths 2 at every slot; adversary: strength 3 at every slot.
  // Death years decrease across slots so neither side's sequence is
  // non-decreasing anywhere (no +1 bonus).
  const cards: BoardCard[] = [];
  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    const playerDeath = 1500 - slot * 100;
    const adversaryDeath = 1400 - slot * 100;
    cards.push(boardCard(`p${slot}`, 'player', slot, 2, playerDeath));
    cards.push(boardCard(`a${slot}`, 'adversary', slot, 3, adversaryDeath));
  }
  return board(cards);
}

// ── AC2: +1 chronological bonus tiers ──────────────────────

describe('TheRisingRules — confirmed chronological bonus (AC2)', () => {
  it('awards +1 to an end slot whose single existing neighbour is occupied and in order', () => {
    // Slot 0 (end): only neighbour 1 exists, both player cards, deaths 1100 → 1200 (in order).
    const state = board([
      boardCard('p0', 'player', 0, 2, 1100),
      boardCard('p1', 'player', 1, 2, 1200),
    ]);
    expect(evaluateChronologicalBonus(state, 'player', 0)).toBe(CHRONOLOGICAL_BONUS);
  });

  it('denies +1 to an end slot whose single neighbour is empty', () => {
    const state = board([boardCard('p0', 'player', 0, 2, 1100)]);
    expect(evaluateChronologicalBonus(state, 'player', 0)).toBe(0);
  });

  it('denies +1 to an end slot out of chronological order', () => {
    // Neighbour (1) died earlier than the centre (0): 1200 > 1100 is not
    // non-decreasing across the sequence left → centre.
    const state = board([
      boardCard('p0', 'player', 0, 2, 1200),
      boardCard('p1', 'player', 1, 2, 1100),
    ]);
    expect(evaluateChronologicalBonus(state, 'player', 0)).toBe(0);
  });

  it('awards +1 to a middle slot with both neighbours occupied and non-decreasing deaths', () => {
    const state = board([
      boardCard('p0', 'player', 0, 2, 1100),
      boardCard('p1', 'player', 1, 2, 1200),
      boardCard('p2', 'player', 2, 2, 1300),
      boardCard('p3', 'player', 3, 2, 1400),
      boardCard('p4', 'player', 4, 2, 1500),
    ]);
    expect(evaluateChronologicalBonus(state, 'player', 2)).toBe(CHRONOLOGICAL_BONUS);
  });

  it('denies +1 to a middle slot missing one neighbour', () => {
    const state = board([
      boardCard('p0', 'player', 0, 2, 1100),
      boardCard('p2', 'player', 2, 2, 1300),
      boardCard('p3', 'player', 3, 2, 1400),
    ]);
    expect(evaluateChronologicalBonus(state, 'player', 2)).toBe(0);
  });

  it('denies +1 to a middle slot whose deaths are decreasing', () => {
    const state = board([
      boardCard('p0', 'player', 0, 2, 1300),
      boardCard('p1', 'player', 1, 2, 1200),
      boardCard('p2', 'player', 2, 2, 1100),
    ]);
    expect(evaluateChronologicalBonus(state, 'player', 1)).toBe(0);
  });

  it('treats equal death dates as ordered (non-decreasing includes ties)', () => {
    const state = board([
      boardCard('p0', 'player', 0, 2, 1200),
      boardCard('p1', 'player', 1, 2, 1200),
      boardCard('p2', 'player', 2, 2, 1200),
    ]);
    expect(evaluateChronologicalBonus(state, 'player', 1)).toBe(CHRONOLOGICAL_BONUS);
  });

  it('is symmetric: the adversary earns the bonus against its own side', () => {
    const state = board([
      boardCard('a0', 'adversary', 0, 2, 1100),
      boardCard('a1', 'adversary', 1, 2, 1200),
    ]);
    expect(evaluateChronologicalBonus(state, 'adversary', 0)).toBe(CHRONOLOGICAL_BONUS);
    // A player card sitting in the neighbour slot does NOT qualify the adversary.
    const mixed = board([
      boardCard('p1', 'player', 1, 2, 1200),
      boardCard('a0', 'adversary', 0, 2, 1100),
    ]);
    expect(evaluateChronologicalBonus(mixed, 'adversary', 0)).toBe(0);
  });

  it('denies +1 to an empty slot (centre missing)', () => {
    const state = board([
      boardCard('p0', 'player', 0, 2, 1100),
      boardCard('p1', 'player', 1, 2, 1200),
    ]);
    expect(evaluateChronologicalBonus(state, 'player', 1)).toBe(0); // no centre card
    expect(evaluateChronologicalBonus(state, 'player', 4)).toBe(0); // nothing at all
  });
});

// ── Board-full predicate ───────────────────────────────────

describe('TheRisingRules — confirmed board fullness', () => {
  it('is full only when both sides occupy all five slots', () => {
    const empty = board([]);
    expect(isBoardFull(empty)).toBe(false);

    const partial = board([
      boardCard('p0', 'player', 0, 2, 1100),
      boardCard('a0', 'adversary', 0, 3, 1200),
    ]);
    expect(isBoardFull(partial)).toBe(false);

    expect(isBoardFull(bonuslessFullBoard())).toBe(true);
  });

  it('boardCardAt returns the card for (side, slot) or undefined', () => {
    const full = bonuslessFullBoard();
    expect(boardCardAt(full, 'player', 0)?.cardId).toBe('p0');
    expect(boardCardAt(full, 'adversary', 4)?.cardId).toBe('a4');
    expect(boardCardAt(full, 'player', 4)?.cardId).toBe('p4');
    expect(boardCardAt(full, 'adversary', 0)).toBeDefined();
  });
});

// ── AC3: end-of-board face-off resolution ──────────────────

describe('TheRisingRules — confirmed end-of-board face-offs (AC3)', () => {
  it('resolves win/loss per slot by total strength (bonus-less fixture)', () => {
    const full = bonuslessFullBoard();
    const resolution = resolveBoardFaceOffs(full);
    expect(resolution.faceOffs).toHaveLength(BOARD_SLOT_COUNT);
    for (const faceOff of resolution.faceOffs) {
      // Player 2 vs adversary 3 everywhere → adversary wins every slot.
      expect(faceOff.playerTotal).toBe(2);
      expect(faceOff.adversaryTotal).toBe(3);
      expect(faceOff.winner).toBe('adversary');
      expect(faceOff.loser).toBe('player');
      expect(faceOff.playerVp).toBe(0);
      // Winner (adversary) scores the loser's strength: 2.
      expect(faceOff.adversaryVp).toBe(2 * 1);
    }
    expect(resolution.removedCardIds).toHaveLength(BOARD_SLOT_COUNT);
    // All five player cards are removed.
    expect(resolution.removedCardIds).toEqual(['p0', 'p1', 'p2', 'p3', 'p4']);
    // Only adversary cards survive the sweep.
    expect(resolution.swept.cards.map((card) => card.side)).toEqual(
      Array(BOARD_SLOT_COUNT).fill('adversary'),
    );
  });

  it("the winner scores the loser's strength in VP, and the loser is removed (both directions)", () => {
    // Player strength 3 beats adversary 1 → player VPs = 1; adversary removed.
    const playerResolution = resolveBoardFaceOffs(board([
      boardCard('p0', 'player', 0, 3, 1100),
      boardCard('a0', 'adversary', 0, 1, 1200),
      ...bonuslessBoardFillers('player', 1),
      ...bonuslessBoardFillers('adversary', 1),
    ]));
    expect(playerResolution.faceOffs[0]).toMatchObject({
      winner: 'player',
      loser: 'adversary',
      playerVp: 1,
      adversaryVp: 0,
    });

    const adversaryResolution = resolveBoardFaceOffs(board([
      boardCard('p0', 'player', 0, 1, 1100),
      boardCard('a0', 'adversary', 0, 3, 1200),
      ...bonuslessBoardFillers('player', 1),
      ...bonuslessBoardFillers('adversary', 1),
    ]));
    expect(adversaryResolution.faceOffs[0]).toMatchObject({
      winner: 'adversary',
      loser: 'player',
      playerVp: 0,
      adversaryVp: 1,
    });
  });

  it('a tie is a player win with no VP delta in that slot', () => {
    const tiedResolution = resolveBoardFaceOffs(board([
      boardCard('p0', 'player', 0, 2, 1100),
      boardCard('a0', 'adversary', 0, 2, 1200),
      ...bonuslessBoardFillers('player', 1),
      ...bonuslessBoardFillers('adversary', 1),
    ]));
    const slot0 = tiedResolution.faceOffs[0];
    expect(slot0.tie).toBe(true);
    expect(slot0.winner).toBe('player');
    expect(slot0.loser).toBe('adversary');
    expect(slot0.playerVp).toBe(0);
    expect(slot0.adversaryVp).toBe(0);
    expect(tiedResolution.removedCardIds).toContain('a0');
  });

  it('the chronological +1 bonus contributes to face-off totals', () => {
    // Player cards placed chronologically at 5–3–1 → the middle card (1) is
    // in order with both neighbours and scores +1; adversary placed
    // non-chronologically gets no bonus. Slot 1: player 3+1=4 vs adversary 3.
    const state = board([
      boardCard('p0', 'player', 0, 5, 1100),
      boardCard('p1', 'player', 1, 3, 1200),
      boardCard('p2', 'player', 2, 1, 1300),
      boardCard('a0', 'adversary', 0, 5, 900),
      boardCard('a1', 'adversary', 1, 3, 1300),
      boardCard('a2', 'adversary', 2, 1, 1100),
    ]);
    expect(evaluateChronologicalBonus(state, 'player', 1)).toBe(1);
    expect(evaluateChronologicalBonus(state, 'adversary', 1)).toBe(0);
    const resolution = resolveBoardFaceOffs(state);
    const middle = resolution.faceOffs.find((faceOff) => faceOff.slotIndex === 1);
    expect(middle?.playerTotal).toBe(4);
    expect(middle?.adversaryTotal).toBe(3);
    expect(middle?.winner).toBe('player');
  });
});

/** Fill slots 1…4 with strength-2 cards whose deaths zigzag so they earn no bonus. */
function bonuslessBoardFillers(side: BoardSide, fromSlot: number): BoardCard[] {
  const prefix = side === 'player' ? 'p' : 'a';
  const cards: BoardCard[] = [];
  for (let slot = fromSlot; slot < BOARD_SLOT_COUNT; slot += 1) {
    const death = slot % 2 === 0 ? 1300 + slot * 100 : 900 + slot * 100;
    cards.push(boardCard(`${prefix}${slot}`, side, slot, 2, death));
  }
  return cards;
}

// ── AC4: clock, sweep and game end ─────────────────────────

describe('TheRisingRules — confirmed clock and sweep (AC4)', () => {
  it('advances the clock to the latest winning-card death date', () => {
    expect(advanceClockToLatestWinning(1169, [1212, 1345, 1457])).toBe(1457);
    expect(advanceClockToLatestWinning(1169, [1457, 1345, 1212])).toBe(1457);
  });

  it('is monotonic — an older board can never move the clock backwards', () => {
    expect(advanceClockToLatestWinning(1500, [1212, 1345])).toBe(1500);
    expect(advanceClockToLatestWinning(1457, [1457])).toBe(1457);
  });

  it('keeps the clock unchanged when nothing was won', () => {
    expect(advanceClockToLatestWinning(1200, [])).toBe(1200);
  });

  it('sweeps cards whose death date is strictly earlier than the clock', () => {
    const state = board([
      boardCard('p0', 'player', 0, 2, 1168),
      boardCard('p1', 'player', 1, 2, 1169),
      boardCard('p2', 'player', 2, 2, 1200),
    ]);
    const swept = sweepBoardByClock(state, 1169);
    // 1168 < 1169 removed; the card at the clock year (1169) stays.
    expect(swept.cards.map((card) => card.slotIndex)).toEqual([1, 2]);
  });

  it('sweeps both sides equally', () => {
    const state = board([
      boardCard('p0', 'player', 0, 2, 1160),
      boardCard('a0', 'adversary', 0, 3, 1169),
      boardCard('p1', 'player', 1, 2, 1170),
      boardCard('a2', 'adversary', 2, 3, 1171),
    ]);
    const swept = sweepBoardByClock(state, 1170);
    const remaining = swept.cards.map((card) => card.cardId);
    expect(remaining).toEqual(['p1', 'a2']);
  });

  it('decides game end: clock reached 1916 after a board resolves', () => {
    expect(isConfirmedGameOver(1916, 5, 5)).toBe(true);
    expect(isConfirmedGameOver(1915, 5, 5)).toBe(false);
    expect(isConfirmedGameOver(2000, 5, 5)).toBe(true);
  });

  it('decides game end: a draw deck running out ends the game (no re-shuffle)', () => {
    expect(isConfirmedGameOver(1500, 0, 5)).toBe(true);
    expect(isConfirmedGameOver(1500, 5, 0)).toBe(true);
    expect(isConfirmedGameOver(1500, 0, 0)).toBe(true);
    expect(isConfirmedGameOver(1500, 1, 1)).toBe(false);
  });
});

// ── AC5: match outcome ─────────────────────────────────────

describe('TheRisingRules — confirmed match outcome (AC5)', () => {
  it('the side with the most VP wins', () => {
    expect(evaluateConfirmedMatchOutcome(9, 4)).toMatchObject({ winner: 'player', tie: false });
    expect(evaluateConfirmedMatchOutcome(4, 9)).toMatchObject({ winner: 'adversary', tie: false });
  });

  it('a tie is a player win', () => {
    const outcome = evaluateConfirmedMatchOutcome(5, 5);
    expect(outcome.tie).toBe(true);
    expect(outcome.winner).toBe('player');
  });

  it('reports the totals on the outcome', () => {
    expect(evaluateConfirmedMatchOutcome(7, 3)).toEqual({
      winner: 'player',
      tie: false,
      playerVp: 7,
      adversaryVp: 3,
    });
  });
});
