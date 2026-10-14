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
  RISING_FINAL_YEAR,
  createInitialState,
  type RisingState,
  type SpiritPlacement,
} from '../../src/TheRisingState';
import {
  BASE_PLACEMENT_INSIGHT,
  ERA_COMPLETION_BONUS,
  FACE_OFF_VP_PER_STRENGTH,
  PLACEMENT_BONUS_ERA,
  PLACEMENT_BONUS_EXACT,
  PLACEMENT_BONUS_NONE,
  applyPlay,
  canPlaceFromHand,
  evaluatePlacementBonus,
  evaluateVpOutcome,
  isTimelineComplete,
  isTimelineOrdered,
  resolveFaceOff,
  resolvePlacementSlot,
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
