import { afterEach, describe, expect, it } from 'vitest';
import type { LegalityResult } from '@rule-engine';
import type {
  Adversary,
  AdversaryDeck,
  AdversaryStrength,
  Era,
  Roster,
  Spirit,
} from '../../src/TheRisingContent';
import { ADVERSARIES as SHIPPED_ADVERSARIES, ROSTER as SHIPPED_ROSTER, adultWindow } from '../../src/TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  HAND_CAP,
  RISING_FINAL_YEAR,
  RISING_STATE_VERSION,
  createInitialState,
  deserializeRisingState,
  isRisingState,
  serializeRisingState,
  stackMembers,
  topOfStack,
  type RisingState,
  type SpiritPlacement,
} from '../../src/TheRisingState';
import {
  CHRONOLOGICAL_BONUS,
  FACE_OFF_VP_PER_STRENGTH,
  MAX_PLAY_CANDIDATES,
  MAX_PLAYS_PER_SLOT,
  applyPlay,
  boardCardAt,
  boardFillStatus,
  boardSideAt,
  canPlaceFromHand,
  canPlaceInOrder,
  enumerateHandPlays,
  evaluateChronologicalBonus,
  evaluateProgressiveEndCondition,
  evaluateSupportBonus,
  findOrderingViolations,
  evaluateVpOutcome,
  figureToBoardCard,
  isBoardFull,
  mayContestFigures,
  isTimelineComplete,
  loopBoardToStateBoard,
  resolveBoardFaceOffs,
  resolveFaceOff,
  resolveFillTriggeredBoard,
  resolveImmediateFaceOffs,
  stateBoardToLoopBoard,
  type BoardCard,
  type BoardSide,
  type HandPlay,
  type ImmediateFaceOffResolution,
  type ImmediateFaceOffStep,
  type LoopBoard,
} from '../../src/TheRisingRules';
import {
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';
import { buildStackedBoard } from './risingMatchHarness';
import {
  DEEP_STACK,
  ONE_CARD_STACK,
  TWO_CARD_STACK,
} from './stackFixtures';
import {
  CONFIRMED_CLOCK_MAX_STEP_YEARS,
  advanceClockToLatestWinning,
  sweepBoardByClock,
} from '../../src/TheRisingClock';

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
// J shares A's death year (dateRange.to = 1140) so the equal-years path can
// be exercised through canPlaceFromHand without the duplicate-card rejection.
const J = spirit('j', 'era-1', 1100, 1);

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

const ROSTER: Roster = { eras: [ERA_1, ERA_2], spirits: [A, B, C, D, E, J] };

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

function entry(candidate: Spirit): SpiritPlacement {
  return {
    spiritId: candidate.id,
    eraId: candidate.eraId,
    year: candidate.dateRange.from,
  };
}

/** A state with a controlled hand, ready for `applyPlay`. */
function playState(hand: string[], overrides: Partial<RisingState> = {}): RisingState {
  return {
    ...createInitialState({ roster: ROSTER, drawDeck: [], startingHand: hand }),
    ...overrides,
  };
}

/** A state with the player's card placed at a board slot. */
function stateWithPlayerAt(slotIndex: number, overrides: Partial<RisingState> = {}): RisingState {
  const base = createInitialState({ roster: ROSTER, drawDeck: [], startingHand: [] });
  const board = base.board.map((slot, index) =>
    index === slotIndex ? { ...slot, player: [entry(index === 0 ? A : B)] } : slot,
  );
  return {
    ...base,
    board,
    ...overrides,
  };
}

/** Set (or overwrite) the adversary's card at a slot of an existing state. */
function withAdversaryAt(
  state: RisingState,
  slotIndex: number,
  adversaryId: string,
): RisingState {
  const board = state.board.map((slot, index) =>
    index === slotIndex
      ? { ...slot, adversary: [{ adversaryId, eraId: 'era-1' }] }
      : slot,
  );
  return { ...state, board };
}

/** A state with the adversary's card placed at a board slot. */
function stateWithAdversaryAt(slotIndex: number, adversaryId: string, overrides: Partial<RisingState> = {}): RisingState {
  const base = createInitialState({ roster: ROSTER, drawDeck: [], startingHand: [] });
  const board = base.board.map((slot, index) =>
    index === slotIndex
      ? { ...slot, adversary: [{ adversaryId, eraId: 'era-1' }] }
      : slot,
  );
  return {
    ...base,
    board,
    ...overrides,
  };
}

// ── AC2: death-year board cards (canonical layout retired) ──

describe('TheRisingRules — death-year board cards (AC2)', () => {
  it('builds a board card from a spirit with its strength, death year and birth year', () => {
    expect(figureToBoardCard(A, 'player', 0)).toEqual({
      cardId: 'a',
      side: 'player',
      slotIndex: 0,
      stackIndex: 0,
      strength: A.strength,
      deathYear: A.dateRange.to,
      birthYear: A.dateRange.from,
    });
  });

  it('builds a board card from an adversary with its strength, death year and birth year', () => {
    expect(figureToBoardCard(ADV_A, 'adversary', 3)).toEqual({
      cardId: 'adv-a',
      side: 'adversary',
      slotIndex: 3,
      stackIndex: 0,
      strength: ADV_A.strength,
      deathYear: ADV_A.dateRange.to,
      birthYear: ADV_A.dateRange.from,
    });
  });

  it('feeds the chronological +1 bonus from the content death years', () => {
    // A.to = 1140, B.to = 1240: non-decreasing left → right, so the end slot
    // earns the +1 bonus. The bonus is derived from the board card deathYear,
    // which the helper reads from `dateRange.to`.
    const state: LoopBoard = {
      cards: [figureToBoardCard(A, 'player', 0), figureToBoardCard(B, 'player', 1)],
    };
    expect(evaluateChronologicalBonus(state, 'player', 0)).toBe(CHRONOLOGICAL_BONUS);
    expect(boardCardAt(state, 'player', 0)?.deathYear).toBe(A.dateRange.to);
  });
});

// ── Ordered-placement predicate (RISE-0MVLJDUTM006NQIL, AC1/AC3) ──

/** Build a state from explicit same-side player placements (in slot order). */
function placedState(
  placements: ReadonlyArray<{ slot: number; spirit: Spirit }>,
  hand: string[],
): RisingState {
  const base = createInitialState({ roster: ROSTER, drawDeck: [], startingHand: hand });
  const board = base.board.map((slot, index) => {
    const placed = placements.find((candidate) => candidate.slot === index);
    return placed
      ? {
          ...slot,
          player: [{ spiritId: placed.spirit.id, eraId: placed.spirit.eraId, year: placed.spirit.dateRange.from }],
        }
      : slot;
  });
  return { ...base, board };
}

/** Narrow a rejected {@link LegalityResult} to its reason (tests assert `!legal` first). */
function rejectionReason(result: LegalityResult): string {
  if (result.legal) {
    throw new Error('expected an illegal LegalityResult');
  }
  return result.reason;
}

describe('TheRisingRules — ordered-placement predicate (AC1/AC3)', () => {
  // Death years: A.to = 1140, B.to = 1240, C.to = 1340, D.to = 1440, E.to = 1540.
  it.each([
    // [scenario, existing player cards, candidate slot, candidate death year, legal]
    ['left neighbour year greater than candidate', [figureToBoardCard(D, 'player', 0)], 1, A.dateRange.to, false],
    ['right neighbour year less than candidate', [figureToBoardCard(A, 'player', 2)], 1, B.dateRange.to, false],
    ['both neighbours constrain', [figureToBoardCard(D, 'player', 0), figureToBoardCard(A, 'player', 2)], 1, B.dateRange.to, false],
    ['a gap between occupied slots is legal when order holds', [figureToBoardCard(A, 'player', 0), figureToBoardCard(C, 'player', 3)], 2, B.dateRange.to, true],
    ['equal death years are legal', [figureToBoardCard(A, 'player', 0), figureToBoardCard(A, 'player', 1)], 2, A.dateRange.to, true],
    ['an empty side is legal', [], 2, B.dateRange.to, true],
    ['a single placed card leaves a later candidate legal', [figureToBoardCard(B, 'player', 1)], 2, C.dateRange.to, true],
    ['the first (leftmost) slot is legal when order holds', [figureToBoardCard(B, 'player', 1), figureToBoardCard(C, 'player', 3)], 0, A.dateRange.to, true],
    ['the last (rightmost) slot is legal when order holds', [figureToBoardCard(B, 'player', 1)], 4, C.dateRange.to, true],
    ['an invalid slot index is illegal', [figureToBoardCard(A, 'player', 0)], -1, B.dateRange.to, false],
    ['a slot index beyond the board is illegal', [figureToBoardCard(A, 'player', 0)], 5, B.dateRange.to, false],
  ] as const)('returns %s → %s (table, AC3)', (_scenario, cards, slotIndex, candidateYear, legal) => {
    const board: LoopBoard = { cards: [...cards] };
    expect(canPlaceInOrder(board, slotIndex, candidateYear)).toBe(legal);
  });

  it('counts the other side’s cards too (shared-timeline constraint)', () => {
    // The adversary row is older than the candidate and sits to its right:
    // under the shared-timeline rule that is a violation (the player-side
    // cards alone would leave the slot legal).
    const board: LoopBoard = {
      cards: [
        figureToBoardCard(ADV_A, 'adversary', 0), // dies 1210
        figureToBoardCard(ADV_B, 'adversary', 1), // dies 1250
      ],
    };
    expect(canPlaceInOrder(board, 2, A.dateRange.to)).toBe(false);
    expect(findOrderingViolations(board, 2, A.dateRange.to)).toEqual([
      { slotIndex: 0, deathYear: ADV_A.dateRange.to, side: 'left' },
      { slotIndex: 1, deathYear: ADV_B.dateRange.to, side: 'left' },
    ]);
  });

  it('reports the constraining neighbour slot, year and direction', () => {
    const board: LoopBoard = { cards: [figureToBoardCard(D, 'player', 0)] };
    const violations = findOrderingViolations(board, 1, A.dateRange.to);
    expect(violations).toEqual([{ slotIndex: 0, deathYear: D.dateRange.to, side: 'left' }]);
    expect(canPlaceInOrder(board, 1, A.dateRange.to)).toBe(false);
  });

  it('rejects a candidate whose right-hand neighbour is an earlier-dated adversary card', () => {
    const board: LoopBoard = {
      cards: [figureToBoardCard(ADV_A, 'adversary', 3)], // dies 1210
    };
    expect(findOrderingViolations(board, 2, C.dateRange.to)).toEqual([
      { slotIndex: 3, deathYear: ADV_A.dateRange.to, side: 'right' },
    ]);
    expect(canPlaceInOrder(board, 2, C.dateRange.to)).toBe(false);
  });
});

// ── Ordering invariants the shared rule must keep (RISE-0MVO0U5IY006RX0F) ──
//
// Every case here is legal under the current per-side rule AND under the
// combined five-slot timeline the shared rule introduces (parent
// RISE-0MVNZXRMZ001EZTC), so it lands green today and then guards the
// widening. Fixtures therefore keep the combined board (player + adversary
// cards) in non-decreasing death-year order left → right; the only illegal
// cases are invalid slot indices, which both rules reject.
//
// Death years: A/J=1140, B=1240, C=1340, D=1440, E=1540, ADV_A=1210,
// ADV_B=1250.

describe('TheRisingRules — ordering invariants the shared rule must keep', () => {
  it.each([
    // [scenario, board, slot, candidate year, legal]
    ['equal death years stay legal with the other side present',
      [figureToBoardCard(A, 'player', 0), figureToBoardCard(ADV_A, 'adversary', 2)],
      1, A.dateRange.to, true],
    ['a later candidate between two sides stays legal',
      [figureToBoardCard(A, 'player', 0), figureToBoardCard(ADV_B, 'adversary', 3)],
      1, 1210, true],
    ['a gap stays legal with the other side present',
      [figureToBoardCard(A, 'player', 0), figureToBoardCard(ADV_B, 'adversary', 2), figureToBoardCard(C, 'player', 3)],
      1, B.dateRange.to, true],
    ['the slot-0 edge stays legal with the other side present',
      [figureToBoardCard(ADV_A, 'adversary', 1), figureToBoardCard(B, 'player', 2)],
      0, A.dateRange.to, true],
    ['the slot-4 edge stays legal with the other side present',
      [figureToBoardCard(A, 'player', 0), figureToBoardCard(ADV_A, 'adversary', 2)],
      4, C.dateRange.to, true],
    ['an empty board accepts any slot', [], 2, B.dateRange.to, true],
    ['a single placed card accepts an earlier candidate',
      [figureToBoardCard(ADV_B, 'adversary', 3)],
      0, A.dateRange.to, true],
    ['a single placed card accepts a later candidate',
      [figureToBoardCard(A, 'player', 0)],
      2, B.dateRange.to, true],
    ['a negative slot stays illegal', [], -1, B.dateRange.to, false],
    ['a slot past the board edge stays illegal', [], BOARD_SLOT_COUNT, B.dateRange.to, false],
    ['a non-integer slot stays illegal', [], 1.5, B.dateRange.to, false],
  ] as const)('keeps %s → legal = %s', (_scenario, cards, slotIndex, candidateYear, legal) => {
    const board: LoopBoard = { cards: [...cards] };
    expect(canPlaceInOrder(board, slotIndex, candidateYear)).toBe(legal);
  });

  it('reports no ordering violation for the candidate’s own slot on the player side', () => {
    // The adversary already occupies the candidate slot (dies 1210). The
    // dead-1240 player candidate would sit out of order on a pure combined
    // read, but the own-slot occupant is exempt: the contest pair is gated by
    // the coexistence rule (mayContestFigures), never the ordering predicate.
    const board: LoopBoard = {
      cards: [
        figureToBoardCard(A, 'player', 0),
        figureToBoardCard(ADV_A, 'adversary', 2),
        figureToBoardCard(E, 'player', 4),
      ],
    };
    expect(findOrderingViolations(board, 2, B.dateRange.to)).toEqual([]);
    expect(canPlaceInOrder(board, 2, B.dateRange.to)).toBe(true);
  });

  it('reports no ordering violation for the candidate’s own slot on the adversary side', () => {
    // The player already occupies the candidate slot (dies 1240, LATER than
    // the dead-1210 adversary candidate). Other-slot cards keep the combined
    // board consistent, and the own-slot occupant is exempt on this side too.
    const board: LoopBoard = {
      cards: [
        figureToBoardCard(A, 'player', 0),
        figureToBoardCard(B, 'player', 2),
        figureToBoardCard(E, 'player', 4),
      ],
    };
    expect(findOrderingViolations(board, 2, 1210)).toEqual([]);
    expect(canPlaceInOrder(board, 2, 1210)).toBe(true);
  });
});

// ── Ordered placement legality (confirmed core loop, AC1/AC2) ────


describe('TheRisingRules — ordered placement in canPlaceFromHand (AC1/AC2)', () => {
  it('permits an in-order play at any free board slot', () => {
    const state = playState(['a']);
    expect(canPlaceFromHand(state, A, 0, ROSTER).legal).toBe(true);
    expect(canPlaceFromHand(state, A, 4, ROSTER).legal).toBe(true);
  });

  it('lets a card join an existing own stack when the adult windows overlap (stacking)', () => {
    // Stacking (RISE-0MVSRU9I8005A4PU) turns an own-occupied slot into a legal
    // target: slot 0 already holds A (adult window 1118–1140) and J is the same
    // contemporary figure (1118–1140), so the play extends the stack.
    const state = stateWithPlayerAt(0, { hand: ['j'] });
    expect(canPlaceFromHand(state, J, 0, ROSTER).legal).toBe(true);
  });

  it('rejects a card that could not share an existing own stack, naming both cards', () => {
    const state = stateWithPlayerAt(0, { hand: ['b'] });
    const result = canPlaceFromHand(state, B, 0, ROSTER);
    expect(result.legal).toBe(false);
    const reason = rejectionReason(result);
    expect(reason).toContain(A.name);
    expect(reason).toContain(B.name);
    expect(reason).toContain('cannot share a stack');
  });

  it('adversary-occupied slots are legal targets (face-off positions)', () => {
    const state = stateWithAdversaryAt(0, 'adv-a', { hand: ['b'] });
    expect(canPlaceFromHand(state, B, 0, ROSTER).legal).toBe(true);
  });

  it('rejects a hand card, unknown spirit, out-of-range slots and duplicates', () => {
    const state = playState(['a']);
    expect(canPlaceFromHand(state, B, 0, ROSTER).legal).toBe(false);
    expect(canPlaceFromHand(state, 'unknown', 0, ROSTER).legal).toBe(false);
    expect(canPlaceFromHand(state, A, -1, ROSTER).legal).toBe(false);
    expect(canPlaceFromHand(state, A, 5, ROSTER).legal).toBe(false); // beyond the five-slot board

    const alreadyPlaced = stateWithPlayerAt(0, { hand: ['a'] });
    expect(canPlaceFromHand(alreadyPlaced, A, 2, ROSTER).legal).toBe(false);
  });

  it('rejects placement in a non-place phase (draw / board-resolution / game-over)', () => {
    const idle = playState(['a']);
    expect(canPlaceFromHand(idle, A, 0, ROSTER).legal).toBe(true); // idle is place-legal
    const placePhase: RisingState = { ...idle, phase: 'place' };
    expect(canPlaceFromHand(placePhase, A, 1, ROSTER).legal).toBe(true); // ongoing play is place-legal
    for (const phase of ['draw', 'board-resolution', 'game-over'] as const) {
      const blocked: RisingState = { ...idle, phase };
      const result = canPlaceFromHand(blocked, A, 2, ROSTER);
      expect(result.legal).toBe(false);
      if (!result.legal) {
        expect(result.reason).toMatch(/phase/);
      }
    }
  });

  it('rejects a play that would put a card right of a later-dying neighbour, naming the neighbour slot and year', () => {
    const state = placedState([{ slot: 0, spirit: D }], [A.id]); // D dies 1440; A dies 1140
    const result = canPlaceFromHand(state, A, 1, ROSTER);
    expect(result.legal).toBe(false);
    const reason = rejectionReason(result);
    expect(reason).toContain('slot 0');
    expect(reason).toContain(String(D.dateRange.to));
    expect(reason).toContain('later than');
  });

  it('rejects a play that would put a card left of an earlier-dying neighbour, naming the neighbour slot and year', () => {
    const state = placedState([{ slot: 3, spirit: A }], [B.id]); // A dies 1140; B dies 1240
    const result = canPlaceFromHand(state, B, 1, ROSTER);
    expect(result.legal).toBe(false);
    const reason = rejectionReason(result);
    expect(reason).toContain('slot 3');
    expect(reason).toContain(String(A.dateRange.to));
    expect(reason).toContain('earlier than');
  });

  it('names both constraining neighbours and their years when both sides violate', () => {
    const state = placedState([{ slot: 0, spirit: D }, { slot: 4, spirit: A }], [B.id]);
    const result = canPlaceFromHand(state, B, 2, ROSTER); // resulting row [1440, 1240, 1140]
    expect(result.legal).toBe(false);
    const reason = rejectionReason(result);
    expect(reason).toContain('slot 0');
    expect(reason).toContain(String(D.dateRange.to));
    expect(reason).toContain('slot 4');
    expect(reason).toContain(String(A.dateRange.to));
  });

  it('allows a gap between occupied slots and equal death years', () => {
    const gap = placedState([{ slot: 0, spirit: A }, { slot: 3, spirit: C }], [B.id]);
    expect(canPlaceFromHand(gap, B, 2, ROSTER).legal).toBe(true);
    // J dies in 1140, equal to slot 0's A (1140): equal death years are legal.
    const equal = placedState([{ slot: 0, spirit: A }], [J.id]);
    expect(canPlaceFromHand(equal, J, 1, ROSTER).legal).toBe(true);
  });

  it('allows the first and last slots when the resulting row stays in order', () => {
    const first = placedState([{ slot: 1, spirit: B }, { slot: 3, spirit: C }], [A.id]);
    expect(canPlaceFromHand(first, A, 0, ROSTER).legal).toBe(true);
    const last = placedState([{ slot: 1, spirit: A }], [C.id]);
    expect(canPlaceFromHand(last, C, 4, ROSTER).legal).toBe(true);
  });

  it('never lets the adversary row constrain a player placement', () => {
    const base = createInitialState({ roster: ROSTER, drawDeck: [], startingHand: [A.id] });
    const board = base.board.map((slot, index) =>
      index === 2
        ? slot
        : { ...slot, adversary: [{ adversaryId: index === 1 ? 'adv-b' : 'adv-a', eraId: 'era-1' }] },
    );
    const state: RisingState = { ...base, board };
    // The adversary side is everywhere and much later than the candidate;
    // the player side is empty apart from the candidate, so the play is legal.
    expect(canPlaceFromHand(state, A, 2, ROSTER).legal).toBe(true);
  });

  it('never re-sorts existing cards on a rejected play', () => {
    const state = placedState([{ slot: 0, spirit: D }, { slot: 2, spirit: E }], [A.id]);
    const before = structuredClone(state.board);
    const result = canPlaceFromHand(state, A, 3, ROSTER);
    expect(result.legal).toBe(false);
    expect(state.board).toEqual(before);
  });

  it('applyPlay rejects an out-of-order play and leaves the state untouched', () => {
    const state = placedState([{ slot: 0, spirit: D }], [A.id]);
    const result = applyPlay(state, A, 1, ROSTER);
    expect(result.result.legal).toBe(false);
    expect(result.state).toBe(state);
    expect(topOfStack(state.board, 0, 'player')?.spiritId).toBe('d');
  });

  it('applyPlay still commits an in-order play onto the shared board', () => {
    const state = placedState([{ slot: 1, spirit: B }], [C.id]);
    const { state: next, result } = applyPlay(state, C, 2, ROSTER);
    expect(result.legal).toBe(true);
    expect(topOfStack(next.board, 2, 'player')?.spiritId).toBe('c');
  });
});

// ── Player-gate invariants the shared rule must keep (RISE-0MVO0U5IY006RX0F) ──
//
// The same invariants at the `canPlaceFromHand` player gate. Every legal case
// keeps the combined board (player + adversary cards) in non-decreasing order
// left → right, so it passes today and must keep passing when the gate feeds
// the predicate the combined board. Cross-side fixtures use shipped adversary
// ids so the combined projection resolves their death years.

describe('TheRisingRules — canPlaceFromHand keeps the shared-timeline invariants', () => {
  it('keeps equal death years legal across sides', () => {
    // A and J both die 1140; the adversary's Strongbow (d. 1176) holds slot 2.
    const state = withAdversaryAt(placedState([{ slot: 0, spirit: A }], ['j']), 2, 'strongbow');
    expect(canPlaceFromHand(state, J, 1, ROSTER).legal).toBe(true);
  });

  it('keeps a gap legal with the other side present', () => {
    // A (1140) in slot 0, Strongbow (1176) in slot 1, C (1340) in slot 3: the
    // empty slot 2 is a legal gap for B (1240) — 1140→1176→1240→1340.
    const state = withAdversaryAt(placedState([{ slot: 0, spirit: A }, { slot: 3, spirit: C }], ['b']), 1, 'strongbow');
    expect(canPlaceFromHand(state, B, 2, ROSTER).legal).toBe(true);
  });

  it('keeps the slot-0 edge legal with the other side present', () => {
    // Candidate A (1140) into slot 0 with Strongbow (1176) and B (1240) right.
    const state = withAdversaryAt(placedState([{ slot: 2, spirit: B }], ['a']), 1, 'strongbow');
    expect(canPlaceFromHand(state, A, 0, ROSTER).legal).toBe(true);
  });

  it('keeps the slot-4 edge legal with the other side present', () => {
    // Candidate E (1540) into slot 4 right of A (1140) and Strongbow (1176).
    const state = withAdversaryAt(
      placedState([{ slot: 0, spirit: A }], ['e']),
      1,
      'strongbow',
    );
    expect(canPlaceFromHand(state, E, 4, ROSTER).legal).toBe(true);
  });

  it('accepts a placement on an empty board and beyond a single placed card', () => {
    // Empty board: every slot is legal.
    const empty = playState(['a']);
    expect(canPlaceFromHand(empty, A, 0, ROSTER).legal).toBe(true);
    expect(canPlaceFromHand(empty, A, 2, ROSTER).legal).toBe(true);
    expect(canPlaceFromHand(empty, A, 4, ROSTER).legal).toBe(true);

    // A single placed card (Strongbow, 1176) leaves both edges legal.
    const single = withAdversaryAt(playState(['a', 'e']), 2, 'strongbow');
    expect(canPlaceFromHand(single, A, 0, ROSTER).legal).toBe(true);
    expect(canPlaceFromHand(single, E, 4, ROSTER).legal).toBe(true);
  });

  it('keeps invalid slot indices illegal at the player gate', () => {
    const state = playState(['a']);
    for (const slotIndex of [-1, BOARD_SLOT_COUNT, 1.5] as const) {
      const result = canPlaceFromHand(state, A, slotIndex, ROSTER);
      expect(result.legal, `slot ${slotIndex}`).toBe(false);
      expect(rejectionReason(result), `slot ${slotIndex}`).toMatch(/not a valid board slot/);
    }
  });

  it('keeps a same-slot contest pair legal at the player gate (own-slot exemption)', () => {
    // Strongbow already occupies slot 2 (d. 1176); Aoife (d. 1188) is played
    // into the same slot — the contest pair is gated by coexistence (the two
    // adult windows overlap), and the ordering predicate never sees it.
    const state = withAdversaryAt(
      createInitialState({ roster: SHIPPED_ROSTER, drawDeck: [], startingHand: ['aoife-mac-murrough'] }),
      2,
      'strongbow',
    );
    expect(canPlaceFromHand(state, 'aoife-mac-murrough', 2, SHIPPED_ROSTER).legal).toBe(true);
  });
});

// ── Cross-side ordering rejections at the player gate (AC1) ──
//
// The shared rule makes the adversary's cards constrain the player's placement
// too: the candidate must be ≥ every card to its left and ≤ every card to its
// right across **both** sides (parent RISE-0MVNZXRMZ001EZTC). Death years:
// A=1140, B=1240, C=1340, D=1440, E=1540; strongbow 1176, thomas-de-clare
// 1287, gerard-lake 1808.

/** The death year of a shipped adversary (cross-side fixtures use shipped ids). */
function shippedAdversaryDeathYear(adversaryId: string): number {
  const found = SHIPPED_ADVERSARIES.find((candidate) => candidate.id === adversaryId);
  if (!found) {
    throw new Error(`unknown shipped adversary "${adversaryId}"`);
  }
  return found.dateRange.to;
}

describe('TheRisingRules — canPlaceFromHand rejects cross-side anachronisms', () => {
  it('rejects a candidate left of an adversary card that died later', () => {
    // Thomas de Clare (d. 1287) in slot 0; the dead-1140 candidate A in slot 1
    // would read 1287 → 1140 across the shared timeline.
    const state = withAdversaryAt(playState(['a']), 0, 'thomas-de-clare');
    const result = canPlaceFromHand(state, A, 1, ROSTER);

    expect(result.legal).toBe(false);
    expect(rejectionReason(result)).toMatch(/timeline must stay in order/);
    expect(rejectionReason(result)).toMatch(/slot 0/);
    expect(rejectionReason(result)).toMatch(String(shippedAdversaryDeathYear('thomas-de-clare')));
  });

  it('rejects a candidate right of an adversary card that died earlier', () => {
    // Strongbow (d. 1176) in slot 4; the dead-1440 candidate D in slot 3 would
    // read 1440 → 1176 across the shared timeline.
    const state = withAdversaryAt(playState(['d']), 4, 'strongbow');
    const result = canPlaceFromHand(state, D, 3, ROSTER);

    expect(result.legal).toBe(false);
    expect(rejectionReason(result)).toMatch(/timeline must stay in order/);
    expect(rejectionReason(result)).toMatch(/slot 4/);
  });

  it('rejects a candidate squeezed between player and adversary cards', () => {
    // Adversary Gerard Lake (d. 1808) left in slot 0 and player A (d. 1140)
    // right in slot 3: no death year satisfies both sides.
    const state = withAdversaryAt(placedState([{ slot: 3, spirit: A }], ['b']), 0, 'gerard-lake');
    for (const slotIndex of [1, 2] as const) {
      const result = canPlaceFromHand(state, B, slotIndex, ROSTER);
      expect(result.legal, `slot ${slotIndex}`).toBe(false);
    }
  });

  it('leaves applyPlay unchanged when the placement is cross-side out of order', () => {
    const state = withAdversaryAt(playState(['a']), 0, 'thomas-de-clare');
    const played = applyPlay(state, A, 1, ROSTER);

    expect(played.result.legal).toBe(false);
    expect(played.state).toBe(state);
    expect(played.placement).toBeNull();
  });
});

// ── AC3: face-offs ──────────────────────────────────────────


describe('TheRisingRules — face-off resolution (AC3)', () => {
  it('the higher strength wins; the winner scores the loser strength in VP', () => {
    // C (strength 3) faces ADV_B (2): 3 > 2, no canonical placement bonus.
    const resolution = resolveFaceOff(C, ADV_B, 1, FACE_OFF_OPTIONS);
    expect(resolution.playerTotal).toBe(3);
    expect(resolution.adversaryTotal).toBe(2);
    expect(resolution.placementBonus).toBe(0);
    expect(resolution.playerWon).toBe(true);
    expect(resolution.loserRemoved).toBe('adversary');
    expect(resolution.playerVp).toBe(2 * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.adversaryVp).toBe(0);
  });

  it('a weaker total loses the face-off and the own strength is scored', () => {
    // A (strength 1) faces ADV_A (3): 1 < 3.
    const resolution = resolveFaceOff(A, ADV_A, 3, FACE_OFF_OPTIONS);
    expect(resolution.playerTotal).toBe(1);
    expect(resolution.playerWon).toBe(false);
    expect(resolution.loserRemoved).toBe('player');
    expect(resolution.playerVp).toBe(0);
    expect(resolution.adversaryVp).toBe(1 * FACE_OFF_VP_PER_STRENGTH);
  });

  it('a tie is a player win', () => {
    // E (strength 2) faces ADV_B (2): 2 = 2.
    const resolution = resolveFaceOff(E, ADV_B, 0, FACE_OFF_OPTIONS);
    expect(resolution.playerTotal).toBe(2);
    expect(resolution.adversaryTotal).toBe(2);
    expect(resolution.playerWon).toBe(true);
    expect(resolution.loserRemoved).toBe('adversary');
    expect(resolution.playerVp).toBe(2 * FACE_OFF_VP_PER_STRENGTH);
  });

  it('uses raw strength: the canonical placement bonus is retired', () => {
    // C (3) vs ADV_A (3) is a tie (player win) at every slot; no +2/+1 tier is
    // applied — the placement bonus is always zero under the shared board.
    expect(resolveFaceOff(C, ADV_A, 2, FACE_OFF_OPTIONS).playerTotal).toBe(3);
    expect(resolveFaceOff(C, ADV_A, 3, FACE_OFF_OPTIONS).placementBonus).toBe(0);
    expect(resolveFaceOff(C, ADV_A, 3, FACE_OFF_OPTIONS).playerWon).toBe(true);
  });

  it('is deterministic', () => {
    const first = resolveFaceOff(B, ADV_A, 1, FACE_OFF_OPTIONS);
    const second = resolveFaceOff(B, ADV_A, 1, FACE_OFF_OPTIONS);
    expect(second).toEqual(first);
  });
});

// ── AC3: applying a play onto the shared board ─────────────

describe('TheRisingRules — applyPlay', () => {
  it('commits a free placement onto the shared board', () => {
    const state = playState(['a']);
    const { state: next, result, placement, faceOff, score } = applyPlay(state, A, 0, ROSTER);
    expect(result.legal).toBe(true);
    expect(placement?.spiritId).toBe('a');
    expect(faceOff).toBeNull();
    // Insight is retired by the confirmed loop (AC2): the old placement score
    // is a zero-value shim.
    expect(score?.total).toBe(0);
    expect(topOfStack(next.board, 0, 'player')?.spiritId).toBe('a');
    expect(next.hand).toEqual([]);
    expect(next.lastFaceOff).toBeNull();
  });

  it('resolves a face-off via a won battle and removes the loser card from the board', () => {
    const state = stateWithAdversaryAt(1, 'adv-a', { hand: ['c'] });
    const { state: next, result, faceOff } = applyPlay(state, C, 1, ROSTER, DECK);
    expect(result.legal).toBe(true);
    // Under the confirmed loop the player's placement on top of an adversary
    // card is legal; the per-slot battle is resolved via the pure resolver.
    expect(faceOff).toBeNull();
    const resolved = resolveFaceOff(C, ADV_A, 1, FACE_OFF_OPTIONS);
    expect(resolved.playerWon).toBe(true);
    expect(topOfStack(next.board, 1, 'player')?.spiritId).toBe('c');
  });

  it('leaves the state untouched on an illegal play', () => {
    const state = playState(['a']);
    const placed = applyPlay(state, A, 0, ROSTER);
    expect(placed.result.legal).toBe(true);
    const replay = applyPlay(placed.state, A, 1, ROSTER); // A is no longer in hand
    expect(replay.result.legal).toBe(false);
    expect(replay.state).toBe(placed.state);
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

// ── Board completion predicate (the confirmed loop's win clock) ──

describe('TheRisingRules — board completion (retained)', () => {
  it('is complete only when every slot holds both sides', () => {
    const full = createInitialState({
      roster: ROSTER,
      startingHand: ['a', 'b', 'c', 'd', 'e'],
      adversaryHand: ['x1', 'x2', 'x3', 'x4', 'x5'],
      drawDeck: [],
      adversaryDeck: [],
    });
    let state = full;
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      state = {
        ...state,
        board: state.board.map((s, index) =>
          index === slot
            ? { ...s, player: [entry(full.hand[slot] === 'a' ? A : B)], adversary: [{ adversaryId: `x${slot + 1}`, eraId: 'era-1' }] }
            : s,
        ),
      };
    }
    expect(state.board.every((slot) => slot.player.length > 0 && slot.adversary.length > 0)).toBe(true);
  });
});

// ── RISE-0MV7AA4U3003FNBV: face-off directions (retained via the pure resolver) ──

describe('TheRisingRules — face-off directions (F6 AC3)', () => {
  it('resolves an adversary-facing battle identically via the pure API (tie = player win)', () => {
    // An adversary (3) striking a player card (3) at the same slot: 3 = 3, and
    // a tie is a player win (the canonical +2 bonus is retired).
    const resolution = resolveFaceOff(C, ADV_A, 1, FACE_OFF_OPTIONS);
    expect(resolution.playerWon).toBe(true);
    expect(resolution.loserRemoved).toBe('adversary');
    expect(resolution.playerVp).toBe(ADV_A.strength * FACE_OFF_VP_PER_STRENGTH);
  });

  it('records the winner and loser for a player win', () => {
    const state = stateWithAdversaryAt(1, 'adv-a', { hand: ['c'] });
    const placed = applyPlay(state, C, 1, ROSTER, DECK);
    expect(placed.result.legal).toBe(true);
    const resolution = resolveFaceOff(C, ADV_A, 1, FACE_OFF_OPTIONS);
    expect(resolution.playerWon).toBe(true);
    expect(resolution.loserRemoved).toBe('adversary');
    expect(topOfStack(placed.state.board, 1, 'player')?.spiritId).toBe('c');
  });
});

// ── Confirmed core loop: chronological +1 bonus and end-of-board face-offs ──
//
// Producer-confirmed redesign (RISE-0MV75X0CS0059QL1, 2026-10-15): shared
// 5-slot board; +1 chronological bonus (end slot: single neighbour; middle:
// both neighbours; death dates non-decreasing); end-of-board face-offs (higher
// total strength wins, tie = player win, VP = loser's strength, loser removed).
// The confirmed clock/sweep/game-end/match API moved to
// {@link TheRisingClock.test} with RISE-0MV9MDSIY005AE92.

function boardCard(
  cardId: string,
  side: BoardSide,
  slotIndex: number,
  strength: number,
  deathYear: number,
  birthYear?: number,
): BoardCard {
  return { cardId, side, slotIndex, stackIndex: 0, strength, deathYear, birthYear };
}

function board(cards: BoardCard[]): LoopBoard {
  return { cards };
}

/**
 * A full, resolved board with **no** chronological bonus on either side (death
 * years strictly decrease left → right). Face-off totals are therefore base
 * strength + the supporting-actors bonus only — every card has a same-side
 * neighbour, so support is nonzero in the middle slots.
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

// ── AC1/AC2: support bonus arithmetic and eligibility ──────
//
// `evaluateSupportBonus` is the single pure source of the supporting-actors
// arithmetic: immediate same-side neighbours whose 18–70 adult window overlaps
// their own champion's window contribute `ceil(sum of their base strengths / 2)`
// (parent AC1/AC2, RISE-0MVPWOYCN002TC0M).

describe('TheRisingRules — support bonus arithmetic (AC1)', () => {
  it('returns no helpers and no bonus when the champion slot is empty', () => {
    // Both neighbours are occupied on the player side, but there is no
    // champion to support.
    const state = board([
      boardCard('p0', 'player', 0, 3, 1100),
      boardCard('p2', 'player', 2, 3, 1300),
    ]);
    expect(evaluateSupportBonus(state, 'player', 1)).toEqual({
      helpers: [],
      helperIds: [],
      totalStrength: 0,
      bonus: 0,
    });
  });

  it('gives +2 for a single strength-3 helper (parent worked example)', () => {
    const state = board([
      boardCard('p1', 'player', 1, 2, 1200),
      boardCard('p2', 'player', 2, 3, 1300),
    ]);
    const support = evaluateSupportBonus(state, 'player', 1);
    expect(support.helperIds).toEqual(['p2']);
    expect(support.helpers).toEqual([{ cardId: 'p2', slotIndex: 2, strength: 3 }]);
    expect(support.totalStrength).toBe(3);
    expect(support.bonus).toBe(2); // ceil(3 / 2)
  });

  it('rounds the sum up, not each helper: two strength-1 helpers give +1, not +2', () => {
    const state = board([
      boardCard('p1', 'player', 1, 1, 1200),
      boardCard('p2', 'player', 2, 2, 1300),
      boardCard('p3', 'player', 3, 1, 1400),
    ]);
    const support = evaluateSupportBonus(state, 'player', 2);
    expect(support.helpers).toEqual([
      { cardId: 'p1', slotIndex: 1, strength: 1 },
      { cardId: 'p3', slotIndex: 3, strength: 1 },
    ]);
    expect(support.totalStrength).toBe(2);
    expect(support.bonus).toBe(1); // ceil((1 + 1) / 2) = 1; per-helper ceil would be 2
  });

  it('keeps ceiling rounding for a heavy pair: 3 + 3 gives +3, not +4', () => {
    const state = board([
      boardCard('p1', 'player', 1, 3, 1200),
      boardCard('p2', 'player', 2, 2, 1300),
      boardCard('p3', 'player', 3, 3, 1400),
    ]);
    const support = evaluateSupportBonus(state, 'player', 2);
    expect(support.totalStrength).toBe(6);
    expect(support.bonus).toBe(3); // ceil(6 / 2) = 3; per-helper ceil would be 4
  });

  it('rounds a mixed pair of 1 + 2 up to +2', () => {
    const state = board([
      boardCard('p1', 'player', 1, 1, 1200),
      boardCard('p2', 'player', 2, 2, 1300),
      boardCard('p3', 'player', 3, 2, 1400),
    ]);
    expect(evaluateSupportBonus(state, 'player', 2).bonus).toBe(2); // ceil(3 / 2)
  });

  it('never replaces the +1 chronological bonus — support is additive', () => {
    // Slot 2 has both bonuses: the death years run 1100 → 1200 → 1300 (a
    // chronological +1) while the neighbours also supply support.
    const state = board([
      boardCard('p1', 'player', 1, 1, 1100),
      boardCard('p2', 'player', 2, 2, 1200),
      boardCard('p3', 'player', 3, 1, 1300),
    ]);
    expect(evaluateChronologicalBonus(state, 'player', 2)).toBe(CHRONOLOGICAL_BONUS);
    // The support value is reported on its own and is not reduced by, or merged
    // with, the chronological bonus.
    expect(evaluateSupportBonus(state, 'player', 2).bonus).toBe(1);
  });
});

describe('TheRisingRules — support eligibility (AC2)', () => {
  it('counts the right-hand neighbour at the left end slot', () => {
    const state = board([
      boardCard('p0', 'player', 0, 2, 1100),
      boardCard('p1', 'player', 1, 3, 1200),
    ]);
    expect(evaluateSupportBonus(state, 'player', 0).helperIds).toEqual(['p1']);
    expect(evaluateSupportBonus(state, 'player', 0).bonus).toBe(2);
  });

  it('counts the left-hand neighbour at the right end slot', () => {
    const state = board([
      boardCard('p3', 'player', 3, 3, 1400),
      boardCard('p4', 'player', 4, 2, 1500),
    ]);
    expect(evaluateSupportBonus(state, 'player', 4).helperIds).toEqual(['p3']);
    expect(evaluateSupportBonus(state, 'player', 4).bonus).toBe(2);
  });

  it('counts both neighbours of a middle slot, in left → right order', () => {
    const state = board([
      boardCard('p1', 'player', 1, 2, 1200),
      boardCard('p2', 'player', 2, 2, 1300),
      boardCard('p3', 'player', 3, 2, 1400),
    ]);
    const support = evaluateSupportBonus(state, 'player', 2);
    expect(support.helperIds).toEqual(['p1', 'p3']);
    expect(support.totalStrength).toBe(4);
    expect(support.bonus).toBe(2);
  });

  it('ignores an empty neighbour', () => {
    const state = board([
      boardCard('p1', 'player', 1, 3, 1200),
      boardCard('p2', 'player', 2, 2, 1300),
    ]);
    expect(evaluateSupportBonus(state, 'player', 2).helperIds).toEqual(['p1']);
    expect(evaluateSupportBonus(state, 'player', 2).bonus).toBe(2);
  });

  it('never counts an opponent-side neighbour', () => {
    const state = board([
      boardCard('a1', 'adversary', 1, 3, 1200),
      boardCard('p2', 'player', 2, 2, 1300),
      boardCard('a3', 'adversary', 3, 3, 1400),
    ]);
    expect(evaluateSupportBonus(state, 'player', 2)).toEqual({
      helpers: [],
      helperIds: [],
      totalStrength: 0,
      bonus: 0,
    });

    // A contested neighbour slot holds both sides; only the same-side card helps.
    const contested = board([
      boardCard('p1', 'player', 1, 1, 1200),
      boardCard('a1', 'adversary', 1, 3, 1200),
      boardCard('p2', 'player', 2, 2, 1300),
    ]);
    expect(evaluateSupportBonus(contested, 'player', 2).helperIds).toEqual(['p1']);
    expect(evaluateSupportBonus(contested, 'player', 2).bonus).toBe(1);
  });

  it('treats a legacy card without a birth year as eligible (cannot be proven impossible)', () => {
    // Mirrors the coexistence predicate's defensive default: a hand-built card
    // that predates birth-year semantics must not silently lose its support.
    const state = board([
      boardCard('p1', 'player', 1, 3, 1200),
      boardCard('p2', 'player', 2, 2, 1300, 1300),
    ]);
    expect(evaluateSupportBonus(state, 'player', 2).helperIds).toEqual(['p1']);
  });

  it('ignores a same-side card that is not immediately adjacent', () => {
    const state = board([
      boardCard('p0', 'player', 0, 2, 1100),
      boardCard('p2', 'player', 2, 3, 1300),
    ]);
    expect(evaluateSupportBonus(state, 'player', 0).helperIds).toEqual([]);
  });

  it('rejects a neighbour whose adult window is disjoint from its champion', () => {
    // Champion's adult window is 1318–1340; the neighbour's is 1118–1140.
    const state = board([
      boardCard('p1', 'player', 1, 3, 1140, 1100),
      boardCard('p2', 'player', 2, 2, 1340, 1300),
      boardCard('p3', 'player', 3, 1, 1340, 1310),
    ]);
    const support = evaluateSupportBonus(state, 'player', 2);
    expect(support.helperIds).toEqual(['p3']); // the temporally plausible one only
    expect(support.totalStrength).toBe(1);
    expect(support.bonus).toBe(1);
  });

  it('counts a neighbour whose window overlaps only on a shared boundary year', () => {
    // Neighbour window 1266–1318 (birth 1248, death 1318); champion window
    // 1318–1340 (birth 1300, death 1340): 1318 is the shared boundary.
    const state = board([
      boardCard('p3', 'player', 3, 2, 1318, 1248),
      boardCard('p4', 'player', 4, 2, 1340, 1300),
    ]);
    expect(evaluateSupportBonus(state, 'player', 4).helperIds).toEqual(['p3']);
  });

  it('is symmetric: the adversary earns support from its own neighbours only', () => {
    const own = board([
      boardCard('a1', 'adversary', 1, 1, 1200),
      boardCard('a2', 'adversary', 2, 2, 1300),
      boardCard('a3', 'adversary', 3, 1, 1400),
    ]);
    const support = evaluateSupportBonus(own, 'adversary', 2);
    expect(support.helperIds).toEqual(['a1', 'a3']);
    expect(support.bonus).toBe(1);

    // Player cards flanking the adversary champion do not support it.
    const mixed = board([
      boardCard('p1', 'player', 1, 3, 1200),
      boardCard('a2', 'adversary', 2, 2, 1300),
      boardCard('p3', 'player', 3, 3, 1400),
    ]);
    expect(evaluateSupportBonus(mixed, 'adversary', 2).helperIds).toEqual([]);
  });
});

// ── Folded support in both resolution paths (RISE-0MVPWOZV9002B0OX) ──
//
// Slice 3 of the supporting-actors epic: `evaluateSupportBonus` is folded into
// the end-of-board pipeline (`resolveBoardFaceOffs`, and therefore
// `resolveFillTriggeredBoard` by composition) and into the immediate path
// (`resolveImmediateFaceOffs` → `resolveImmediateSlot`, which reuses
// `resolveBoardFaceOffs` for the arithmetic), so both resolution paths apply
// the same support totals (parent A3). The `SlotFaceOff` and
// `ImmediateFaceOffStep` records carry the per-side support read-out (parent
// AC5), keeping renderer, transcript and tests on one authoritative source.

describe('TheRisingRules — support folded into both resolution paths (AC1/AC5/AC9)', () => {
  /** The parent AC1 worked example: a contested slot 2 whose champion pair
   * ties once the support bonuses are added (no chronological bonus on either
   * side). */
  const workedExampleBoard = (): LoopBoard => board([
    boardCard('p1', 'player', 1, 3, 1200),
    boardCard('p2', 'player', 2, 2, 1300),
    boardCard('a1', 'adversary', 1, 1, 1300),
    boardCard('a2', 'adversary', 2, 3, 1250),
    boardCard('a3', 'adversary', 3, 1, 1200),
  ]);

  it('adds ceil(sum/2) support to both sides’ totals on the end-of-board path (AC1)', () => {
    // Adversary champion 3 with helpers 1 + 1 → 3 + ceil(2/2) = 4; player
    // champion 2 with one helper 3 → 2 + ceil(3/2) = 4 — the parent's worked
    // example, a tie that is still a player win.
    const resolution = resolveBoardFaceOffs(workedExampleBoard());
    const faceOff = resolution.faceOffs.find((candidate) => candidate.slotIndex === 2)!;
    expect(faceOff.slotIndex).toBe(2);
    expect(faceOff.playerTotal).toBe(4);
    expect(faceOff.adversaryTotal).toBe(4);
    expect(faceOff.tie).toBe(true);
    expect(faceOff.winner).toBe('player');
    expect(faceOff.loser).toBe('adversary');
    expect(faceOff.playerVp).toBe(0);
    // The record exposes every helper's id, slot and base strength (AC5).
    expect(faceOff.playerSupport).toEqual({
      helpers: [{ cardId: 'p1', slotIndex: 1, strength: 3 }],
      helperIds: ['p1'],
      totalStrength: 3,
      bonus: 2, // ceil(3/2)
    });
    expect(faceOff.adversarySupport).toEqual({
      helpers: [
        { cardId: 'a1', slotIndex: 1, strength: 1 },
        { cardId: 'a3', slotIndex: 3, strength: 1 },
      ],
      helperIds: ['a1', 'a3'],
      totalStrength: 2,
      bonus: 1, // ceil(2/2), not per-helper
    });
  });

  it('rounds the sum up once, never per helper (A4/AC9)', () => {
    // Two strength-1 helpers sum to 2 → +1 (per-helper ceil would give +2).
    // Deaths decrease across the player side so the +1 chronological bonus
    // does not stack in.
    const resolution = resolveBoardFaceOffs(board([
      boardCard('p1', 'player', 1, 1, 1300),
      boardCard('p2', 'player', 2, 3, 1250),
      boardCard('p3', 'player', 3, 1, 1200),
      boardCard('a2', 'adversary', 2, 2, 1250),
    ]));
    const faceOff = resolution.faceOffs.find((candidate) => candidate.slotIndex === 2)!;
    expect(faceOff.playerSupport.totalStrength).toBe(2);
    expect(faceOff.playerSupport.bonus).toBe(1);
    expect(faceOff.playerBonus).toBe(0);
    expect(faceOff.playerTotal).toBe(3 + 1);
    expect(faceOff.winner).toBe('player');
  });

  it('stacks with the +1 chronological bonus — support is additive (A2/AC9)', () => {
    const resolution = resolveBoardFaceOffs(board([
      boardCard('p0', 'player', 0, 2, 1100),
      boardCard('p1', 'player', 1, 3, 1200),
      boardCard('p2', 'player', 2, 2, 1300),
      boardCard('a1', 'adversary', 1, 2, 1500),
    ]));
    const faceOff = resolution.faceOffs[0];
    expect(faceOff.slotIndex).toBe(1);
    // 3 (base) + 1 (chronological) + ceil((2+2)/2) (support) = 6.
    expect(faceOff.playerBonus).toBe(1);
    expect(faceOff.playerSupport.bonus).toBe(2);
    expect(faceOff.playerTotal).toBe(6);
    // The adversary has no neighbours: no support, no bonus.
    expect(faceOff.adversaryBonus).toBe(0);
    expect(faceOff.adversarySupport.bonus).toBe(0);
    expect(faceOff.adversaryTotal).toBe(2);
    expect(faceOff.winner).toBe('player');
  });

  it('applies the same arithmetic symmetrically to the adversary (AC9)', () => {
    // Mirror of the stacking case: the adversary champion carries the bonuses
    // and wins, scoring the player's base strength.
    const resolution = resolveBoardFaceOffs(board([
      boardCard('a0', 'adversary', 0, 2, 1100),
      boardCard('a1', 'adversary', 1, 3, 1200),
      boardCard('a2', 'adversary', 2, 2, 1300),
      boardCard('p1', 'player', 1, 2, 1500),
    ]));
    const faceOff = resolution.faceOffs[0];
    expect(faceOff.winner).toBe('adversary');
    expect(faceOff.adversaryTotal).toBe(6);
    expect(faceOff.playerTotal).toBe(2);
    expect(faceOff.playerVp).toBe(0);
    expect(faceOff.adversaryVp).toBe(2 * FACE_OFF_VP_PER_STRENGTH);
    expect(faceOff.adversarySupport.helperIds).toEqual(['a0', 'a2']);
  });

  it('immediate path composes the same arithmetic and records the support (A3/AC5)', () => {
    const resolution = resolveImmediateFaceOffs(workedExampleBoard(), {
      side: 'player',
      slotIndex: 2,
    });
    expect(resolution.steps).toHaveLength(1);
    const step = resolution.steps[0];
    expect(step.playerTotal).toBe(4);
    expect(step.adversaryTotal).toBe(4);
    expect(step.tie).toBe(true);
    expect(step.winner).toBe('player');
    expect(step.playerVp).toBe(0); // a tie off slot 0 scores no loser-strength VP
    // The step carries the same per-side support read-out as the end-of-board
    // pipeline (A3, AC5).
    expect(step.playerSupport).toEqual({
      helpers: [{ cardId: 'p1', slotIndex: 1, strength: 3 }],
      helperIds: ['p1'],
      totalStrength: 3,
      bonus: 2,
    });
    expect(step.adversarySupport).toEqual({
      helpers: [
        { cardId: 'a1', slotIndex: 1, strength: 1 },
        { cardId: 'a3', slotIndex: 3, strength: 1 },
      ],
      helperIds: ['a1', 'a3'],
      totalStrength: 2,
      bonus: 1,
    });
  });

  it('fill-triggered path inherits the support via composition (A3)', () => {
    const fill = resolveFillTriggeredBoard(workedExampleBoard());
    const slot2 = fill.slots[2];
    expect(slot2.contested).toBe(true);
    expect(slot2.playerTotal).toBe(4);
    expect(slot2.adversaryTotal).toBe(4);
    expect(slot2.tie).toBe(true);
    expect(slot2.playerVp).toBe(0);
    // The composed contested resolution carries the same support data.
    const direct = resolveBoardFaceOffs(workedExampleBoard());
    const directSlot2 = direct.faceOffs.find((candidate) => candidate.slotIndex === 2)!;
    expect(slot2.playerTotal).toBe(directSlot2.playerTotal);
    expect(slot2.adversaryTotal).toBe(directSlot2.adversaryTotal);
    expect(slot2.playerTotal).toBe(4);
    expect(slot2.adversaryTotal).toBe(4);
  });

  it('is deterministic through both paths (AC9)', () => {
    const fixture = workedExampleBoard();
    expect(resolveBoardFaceOffs(fixture)).toEqual(resolveBoardFaceOffs(fixture));
    const placement = { side: 'player', slotIndex: 2 } as const;
    expect(resolveImmediateFaceOffs(fixture, placement)).toEqual(
      resolveImmediateFaceOffs(fixture, placement),
    );
    expect(resolveFillTriggeredBoard(fixture)).toEqual(resolveFillTriggeredBoard(fixture));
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
  it('resolves win/loss per slot by total strength (support-inclusive fixture)', () => {
    const full = bonuslessFullBoard();
    const resolution = resolveBoardFaceOffs(full);
    expect(resolution.faceOffs).toHaveLength(BOARD_SLOT_COUNT);
    for (const faceOff of resolution.faceOffs) {
      // Player 2 vs adversary 3 everywhere → adversary wins every slot. The
      // totals carry the support bonus (ceil of the adjacent same-side
      // strengths / 2): ends +1, middles +2 for the player; ends +2, middles
      // +3 for the adversary.
      expect(faceOff.playerSupport.bonus).toBe(
        faceOff.slotIndex === 0 || faceOff.slotIndex === BOARD_SLOT_COUNT - 1 ? 1 : 2,
      );
      expect(faceOff.adversarySupport.bonus).toBe(
        faceOff.slotIndex === 0 || faceOff.slotIndex === BOARD_SLOT_COUNT - 1 ? 2 : 3,
      );
      expect(faceOff.playerTotal).toBe(2 + faceOff.playerSupport.bonus);
      expect(faceOff.adversaryTotal).toBe(3 + faceOff.adversarySupport.bonus);
      expect(faceOff.winner).toBe('adversary');
      expect(faceOff.loser).toBe('player');
      expect(faceOff.playerVp).toBe(0);
      // Winner (adversary) scores the loser's base strength: 2.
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
    // non-chronologically gets no bonus. Both sides' middle champions also
    // draw support from those two neighbours: player ceil((5+1)/2) = 3,
    // adversary ceil((5+1)/2) = 3. Slot 1: player 3+1+3=7 vs adversary 6.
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
    expect(middle?.playerTotal).toBe(7); // 3 + 1 (chronological) + 3 (support)
    expect(middle?.adversaryTotal).toBe(6); // 3 + 0 + 3 (support)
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

// ── Side-full end-of-round trigger + fill-triggered resolution ──
//
// Parent RISE-0MVCG55LR0095AJJ (AC1/AC3/AC4): when one side fills all five
// slots the round resolves with unopposed slots auto-winning. The pure rules
// layer exposes the per-side fill status ({@link boardFillStatus}) and the
// fill-triggered resolution ({@link resolveFillTriggeredBoard}) in which
// unopposed slots score the winning card's own strength in VP and count as
// winning cards for the death-date clock, while contested slots reuse the
// existing end-of-board face-off pipeline unchanged.

// ── AC1: per-side fill status (which end-of-round path applies) ──

describe('TheRisingRules — board fill status (side-full trigger, AC1)', () => {
  it('is open while neither side fills all five slots', () => {
    const partial = board([
      boardCard('p0', 'player', 0, 2, 1100),
      boardCard('a0', 'adversary', 0, 3, 1200),
      boardCard('p1', 'player', 1, 2, 1300),
    ]);
    expect(boardFillStatus(partial)).toBe('open');
  });

  it('is side-full when exactly one side fills all five slots (both directions)', () => {
    const playerFull = board([
      boardCard('p0', 'player', 0, 2, 1100),
      boardCard('p1', 'player', 1, 2, 1200),
      boardCard('p2', 'player', 2, 2, 1300),
      boardCard('p3', 'player', 3, 2, 1400),
      boardCard('p4', 'player', 4, 2, 1500),
      boardCard('a0', 'adversary', 0, 3, 1200), // adversary side still partial
    ]);
    expect(boardFillStatus(playerFull)).toBe('side-full');

    const adversaryFull = board([
      boardCard('a0', 'adversary', 0, 3, 1200),
      boardCard('a1', 'adversary', 1, 3, 1300),
      boardCard('a2', 'adversary', 2, 3, 1400),
      boardCard('a3', 'adversary', 3, 3, 1500),
      boardCard('a4', 'adversary', 4, 3, 1600),
      boardCard('p0', 'player', 0, 2, 1100), // player side still partial
    ]);
    expect(boardFillStatus(adversaryFull)).toBe('side-full');
  });

  it('is full only when both sides fill all five slots', () => {
    expect(boardFillStatus(bonuslessFullBoard())).toBe('full');
  });
});

// ── AC3: unopposed-slot auto-win ───────────────────────────

/** The player side fills all five slots; the adversary holds no cards. */
function playerSideFullBoard(): LoopBoard {
  return board([
    boardCard('p0', 'player', 0, 1, 1100),
    boardCard('p1', 'player', 1, 2, 1200),
    boardCard('p2', 'player', 2, 3, 1300),
    boardCard('p3', 'player', 3, 2, 1400),
    boardCard('p4', 'player', 4, 1, 1500),
  ]);
}

/** The adversary side fills all five slots; the player holds no cards. */
function adversarySideFullBoard(): LoopBoard {
  return board([
    boardCard('a0', 'adversary', 0, 3, 1300),
    boardCard('a1', 'adversary', 1, 2, 1400),
    boardCard('a2', 'adversary', 2, 3, 1500),
    boardCard('a3', 'adversary', 3, 3, 1600),
    boardCard('a4', 'adversary', 4, 3, 1700),
  ]);
}

/**
 * A side-full board mixing contested, player-unopposed and empty slots:
 * player fills all five slots; adversary cards sit at 1 and 3 (contested).
 */
function mixedSideFullBoard(): LoopBoard {
  return board([
    boardCard('p0', 'player', 0, 2, 1100),
    boardCard('p1', 'player', 1, 3, 1300),
    boardCard('p2', 'player', 2, 2, 1400),
    boardCard('p3', 'player', 3, 3, 1500),
    boardCard('p4', 'player', 4, 1, 1200),
    boardCard('a1', 'adversary', 1, 2, 1600),
    boardCard('a3', 'adversary', 3, 3, 1700),
  ]);
}

describe('TheRisingRules — fill-triggered resolution: unopposed auto-win (AC3)', () => {
  it('auto-wins each unopposed player slot and scores the card own strength', () => {
    const resolution = resolveFillTriggeredBoard(playerSideFullBoard());
    expect(resolution.slots).toHaveLength(BOARD_SLOT_COUNT);
    // Every player slot is an unopposed automatic win for the player.
    expect(resolution.slots.every((outcome) => !outcome.contested && outcome.winner === 'player')).toBe(true);
    expect(resolution.slots.map((outcome) => outcome.playerVp)).toEqual([1, 2, 3, 2, 1]);
    // The auto-win scores the winning card's own strength at
    // FACE_OFF_VP_PER_STRENGTH (strength × 1).
    expect(resolution.slots[2].playerVp).toBe(3 * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.slots[0].playerVp).toBe(1 * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.slots.map((outcome) => outcome.winningDeathYear)).toEqual([1100, 1200, 1300, 1400, 1500]);
    expect(resolution.playerVpGained).toBe(9);
    expect(resolution.adversaryVpGained).toBe(0);
    // Removing contested losers removes nothing here; unopposed winners stay.
    expect(resolution.removedCardIds).toEqual([]);
    expect(resolution.swept.cards).toHaveLength(BOARD_SLOT_COUNT);
    // The unopposed cards count as winning cards: the death-date clock
    // advances towards their latest (monotonic) death year, capped at one
    // CONFIRMED_CLOCK_MAX_STEP_YEARS step (300y) per board — 1169 + 300 = 1469.
    expect(advanceClockToLatestWinning(1169, resolution.winningDeathYears)).toBe(
      1169 + CONFIRMED_CLOCK_MAX_STEP_YEARS,
    );
    // …never backwards from an older clock (monotonic, no step at all).
    expect(advanceClockToLatestWinning(1600, resolution.winningDeathYears)).toBe(1600);
  });

  it('auto-wins each unopposed adversary slot symmetrically', () => {
    const resolution = resolveFillTriggeredBoard(adversarySideFullBoard());
    expect(resolution.slots.every((outcome) => !outcome.contested && outcome.winner === 'adversary')).toBe(true);
    expect(resolution.slots.map((outcome) => outcome.adversaryVp)).toEqual([3, 2, 3, 3, 3]);
    expect(resolution.slots[0].adversaryVp).toBe(3 * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.adversaryVpGained).toBe(14);
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.winningDeathYears).toEqual([1300, 1400, 1500, 1600, 1700]);
    // The 531-year leap to 1700 binds on the 300-year step cap: 1169 + 300.
    expect(advanceClockToLatestWinning(1169, resolution.winningDeathYears)).toBe(
      1169 + CONFIRMED_CLOCK_MAX_STEP_YEARS,
    );
  });

  it('composes contested wins with unopposed auto-wins on a mixed board', () => {
    const resolution = resolveFillTriggeredBoard(mixedSideFullBoard());
    // Contested slot 1: p1 (3, +1 chronological bonus and +2 support from its
    // two neighbours = 6) beats a1 (2) → the player scores the loser's
    // strength (2). Contested slot 3: p3 (3, +2 support = 5) beats a3 (3).
    const outcome = resolution.slots;
    expect(outcome[1]).toMatchObject({
      contested: true, winner: 'player', loser: 'adversary', playerVp: 2,
    });
    expect(outcome[3]).toMatchObject({ contested: true, winner: 'player', tie: false, playerVp: 3 });
    // Unopposed player slots auto-win for their own strength.
    expect(outcome[0].playerVp).toBe(2);
    expect(outcome[2].playerVp).toBe(2);
    expect(outcome[4].playerVp).toBe(1);
    expect(resolution.playerVpGained).toBe(2 + 2 + 2 + 3 + 1);
    expect(resolution.adversaryVpGained).toBe(0);
    expect(resolution.removedCardIds).toEqual(['a1', 'a3']);
  });
});

// ── AC4: contested slots are unchanged ─────────────────────

describe('TheRisingRules — fill-triggered resolution: contested slots unchanged (AC4)', () => {
  it('resolves every contested slot exactly like the end-of-board pipeline', () => {
    const fixture = mixedSideFullBoard();
    const resolution = resolveFillTriggeredBoard(fixture);
    const endOfBoard = resolveBoardFaceOffs(fixture);
    for (const faceOff of endOfBoard.faceOffs) {
      const outcome = resolution.slots[faceOff.slotIndex]!;
      const winningCard =
        faceOff.winner === 'player'
          ? boardCardAt(fixture, 'player', faceOff.slotIndex)
          : boardCardAt(fixture, 'adversary', faceOff.slotIndex);
      expect(outcome.contested).toBe(true);
      expect(outcome.playerTotal).toBe(faceOff.playerTotal);
      expect(outcome.adversaryTotal).toBe(faceOff.adversaryTotal);
      expect(outcome.winner).toBe(faceOff.winner);
      expect(outcome.loser).toBe(faceOff.loser);
      expect(outcome.tie).toBe(faceOff.tie);
      expect(outcome.loserCardId).toBe(faceOff.loserCardId);
      expect(outcome.playerVp).toBe(faceOff.playerVp);
      expect(outcome.adversaryVp).toBe(faceOff.adversaryVp);
      expect(outcome.winningDeathYear).toBe(winningCard?.deathYear ?? null);
    }
    // Removal and the swept board are those of the pipeline too.
    expect(resolution.removedCardIds).toEqual(endOfBoard.removedCardIds);
    expect(resolution.swept).toEqual(endOfBoard.swept);
  });

  it('applies the +1 chronological bonus and the support bonus to contested totals (base + bonuses)', () => {
    const fixture = board([
      boardCard('p0', 'player', 0, 2, 1100),
      boardCard('p1', 'player', 1, 3, 1200),
      boardCard('p2', 'player', 2, 2, 1300),
      boardCard('p3', 'player', 3, 2, 1400),
      boardCard('p4', 'player', 4, 2, 1500),
      boardCard('a1', 'adversary', 1, 3, 1400),
    ]);
    const slot1 = resolveFillTriggeredBoard(fixture).slots[1]!;
    expect(slot1.contested).toBe(true);
    expect(slot1.playerTotal).toBe(3 + 1 + 2); // base + chronological +1 + support ceil((2+2)/2)
    expect(slot1.adversaryTotal).toBe(3);
    expect(slot1.winner).toBe('player'); // 6 > 3
    expect(slot1.loser).toBe('adversary');
    expect(slot1.playerVp).toBe(3); // the loser's strength
    expect(slot1.loserCardId).toBe('a1');
    expect(slot1.winningDeathYear).toBe(1200);
  });

  it('counts a contested tie as a player win with no VP (both totals tied after support)', () => {
    // Each champion has exactly one same-side neighbour giving support +1 and
    // no chronological bonus (deaths decrease): 2 + 1 = 3 v 3 — a tie.
    const fixture = board([
      boardCard('p0', 'player', 0, 2, 1300),
      boardCard('p1', 'player', 1, 2, 1200),
      boardCard('a0', 'adversary', 0, 2, 1400),
      boardCard('a1', 'adversary', 1, 2, 1300),
    ]);
    const slot0 = resolveFillTriggeredBoard(fixture).slots[0]!;
    expect(slot0.tie).toBe(true);
    expect(slot0.winner).toBe('player');
    expect(slot0.loser).toBe('adversary');
    expect(slot0.playerVp).toBe(0);
    expect(slot0.adversaryVp).toBe(0);
    expect(slot0.loserCardId).toBe('a0');
    expect(slot0.winningDeathYear).toBe(1300);
  });

  it('gives the contested slot to the higher adversary total and auto-wins the rest', () => {
    const fixture = board([
      boardCard('p0', 'player', 0, 1, 1300),
      boardCard('a0', 'adversary', 0, 3, 1800),
      boardCard('a1', 'adversary', 1, 2, 1500),
      boardCard('a2', 'adversary', 2, 2, 1600),
      boardCard('a3', 'adversary', 3, 2, 1700),
      boardCard('a4', 'adversary', 4, 2, 1900),
    ]);
    const resolution = resolveFillTriggeredBoard(fixture);
    const slot0 = resolution.slots[0]!;
    // p0 (1) vs a0 (3): the adversary wins. Deaths 1800 → 1500 decrease so no
    // +1 chronological bonus inflates either side's total; a0 still gains
    // support +1 from its same-side neighbour a1 (ceil(2/2)).
    expect(slot0.contested).toBe(true);
    expect(slot0.playerTotal).toBe(1);
    expect(slot0.adversaryTotal).toBe(4);
    expect(slot0.winner).toBe('adversary');
    expect(slot0.loser).toBe('player');
    expect(slot0.adversaryVp).toBe(1); // the loser's base strength
    expect(slot0.loserCardId).toBe('p0');
    expect(resolution.removedCardIds).toEqual(['p0']);
    // Unopposed adversary slots 1–4 auto-win for their own strength.
    expect(resolution.slots.slice(1).map((outcome) => outcome.adversaryVp)).toEqual([2, 2, 2, 2]);
    expect(resolution.adversaryVpGained).toBe(1 + 8);
  });
});

// ── AC5: determinism ───────────────────────────────────────

describe('TheRisingRules — fill-triggered resolution: deterministic (AC5)', () => {
  it('produces the identical resolution for a given board', () => {
    const fixture = mixedSideFullBoard();
    expect(resolveFillTriggeredBoard(fixture)).toEqual(resolveFillTriggeredBoard(fixture));
    // The fixture itself is side-full: the player side complete, the
    // adversary side partial.
    expect(boardFillStatus(fixture)).toBe('side-full');
    expect(boardFillStatus(bonuslessFullBoard())).toBe('full');
  });
});

// ── AC5: isTimelineComplete as the per-side fill predicate ──
//
// The confirmed-loop completion predicate is re-expanded to the per-side fill
// concept (RISE-0MVCG55LR0095AJJ, AC5): the timeline is complete as soon as
// **one** side fills all five of its own slots — the moment the round leaves
// normal play. A fully full board (both sides) is still complete.

describe('TheRisingRules — isTimelineComplete as the per-side fill predicate (AC5)', () => {
  it('is false while neither side fills all five slots', () => {
    const base = createInitialState({ roster: ROSTER, drawDeck: [] });
    expect(isTimelineComplete(base)).toBe(false);

    // A single placement on each side is not enough to complete the timeline.
    const partial = {
      ...base,
      board: [
        { player: [entry(A)], adversary: [{ adversaryId: 'adv-a', eraId: 'era-1' }] },
        ...base.board.slice(1),
      ],
    };
    expect(isTimelineComplete(partial)).toBe(false);
  });

  it('is true as soon as the player side fills all five slots', () => {
    const spirits = [A, B, C, D, E];
    const base = createInitialState({ roster: ROSTER, drawDeck: [] });
    const board = base.board.map((slot, index) => ({
      ...slot,
      player: [entry(spirits[index] ?? A)],
    }));
    expect(isTimelineComplete({ ...base, board })).toBe(true);
  });

  it('is true as soon as the adversary side fills all five slots (symmetric)', () => {
    const base = createInitialState({ roster: ROSTER, drawDeck: [] });
    const board = base.board.map((slot) => ({
      ...slot,
      adversary: [{ adversaryId: 'adv-a', eraId: 'era-1' }],
    }));
    expect(isTimelineComplete({ ...base, board })).toBe(true);
  });

  it('is true when both sides have filled (a fully full board)', () => {
    const spirits = [A, B, C, D, E];
    const base = createInitialState({ roster: ROSTER, drawDeck: [] });
    const board = base.board.map((slot, index) => ({
      ...slot,
      player: [entry(spirits[index] ?? A)],
      adversary: [{ adversaryId: 'adv-a', eraId: 'era-1' }],
    }));
    expect(isTimelineComplete({ ...base, board })).toBe(true);
  });

  it('is deterministic: the same board always yields the same verdict', () => {
    const spirits = [A, B, C, D, E];
    const base = createInitialState({ roster: ROSTER, drawDeck: [] });
    const board = base.board.map((slot, index) => ({
      ...slot,
      player: [entry(spirits[index] ?? A)],
    }));
    const state = { ...base, board };
    expect(isTimelineComplete(state)).toBe(isTimelineComplete(state));
  });
});

// ── Immediate face-off + slot-0 both-card VP (progressiveFaceOff, AC2/AC3) ──
//
// Parent RISE-0MVLFZZDM006YXPI AC2/AC3 (this item RISE-0MVM8COXM005KSX4): under
// the `progressiveFaceOff` progression mechanic a contested slot resolves the
// **moment** both sides occupy it. `resolveImmediateFaceOffs` takes a board
// plus a just-completed placement, resolves the contest the placement formed,
// scores slot 0 with the both-card rule (winner additionally scores its own
// strength, both slot-0 cards leave, the timeline shifts n -> n-1 and slot 4
// empties) and cascades until slot 0 is uncontested or empty. The existing
// `latestDeath` helpers are untouched — their suites below are the regression
// gate.

describe('TheRisingRules — immediate contested placement (AC2)', () => {
  it('resolves a contested slot the moment both sides occupy it', () => {
    // Player places at slot 0 onto an adversary card: the winner clears the
    // slot, scoring the loser strength (and its own at slot 0).
    const fixture = board([
      boardCard('p0', 'player', 0, 3, 1100),
      boardCard('a0', 'adversary', 0, 1, 1200),
    ]);
    const resolution = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 0 });

    expect(resolution.playerVpGained).toBe((1 + 3) * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.adversaryVpGained).toBe(0);
    expect(resolution.steps).toHaveLength(1);
    const step = resolution.steps[0]!;
    expect(step.slotIndex).toBe(0);
    expect(step.winner).toBe('player');
    expect(step.loser).toBe('adversary');
    expect(step.loserCardId).toBe('a0');
    expect(step.bothCardVp).toBe(true);
    expect(resolution.board.cards.map((card) => card.cardId)).toEqual([]);
  });

  it('applies the +1 chronological bonus and the support bonus to the slot totals', () => {
    // Player at slot 0 has an in-order player neighbour at slot 1, so the
    // +1 chronological bonus applies; the same neighbour is also an eligible
    // supporter (+1 support). The adversary has no neighbour and no bonus.
    // The bonuses turn the raw 2-vs-2 into a decisive 4-vs-2 player win.
    const fixture = board([
      boardCard('p0', 'player', 0, 2, 1100),
      boardCard('p1', 'player', 1, 2, 1200),
      boardCard('a0', 'adversary', 0, 2, 1300),
    ]);
    const resolution = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 0 });
    const step = resolution.steps[0]!;
    expect(step.playerTotal).toBe(4); // 2 + 1 (chronological) + 1 (support)
    expect(step.adversaryTotal).toBe(2);
    expect(step.tie).toBe(false);
    expect(step.winner).toBe('player');
    expect(step.loser).toBe('adversary');
  });

  it('treats a tie as a player win, removing the adversary card', () => {
    const fixture = board([
      boardCard('p0', 'player', 0, 2, 1100),
      boardCard('a0', 'adversary', 0, 2, 1300),
    ]);
    const resolution = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 0 });
    const step = resolution.steps[0]!;
    expect(step.tie).toBe(true);
    expect(step.winner).toBe('player');
    expect(step.loser).toBe('adversary');
    expect(resolution.board.cards).toEqual([]);
  });

  it('a non-zero tie is a player win with no loser-strength VP (existing tie rule)', () => {
    // Slots 1 and 3 are empty, so neither side earns the +1 chronological
    // bonus: 3 vs 3 is a genuine tie. The existing end-of-board arithmetic
    // (F6 AC2) scores no loser-strength VP on a tie, but the loser's card
    // still leaves and the winner's card stays.
    const fixture = board([
      boardCard('p2', 'player', 2, 3, 1100),
      boardCard('a2', 'adversary', 2, 3, 1300),
    ]);
    const resolution = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 2 });
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.adversaryVpGained).toBe(0);
    const step = resolution.steps[0]!;
    expect(step.tie).toBe(true);
    expect(step.winner).toBe('player');
    expect(step.loser).toBe('adversary');
    expect(step.playerVp).toBe(0);
    expect(step.adversaryVp).toBe(0);
    expect(step.bothCardVp).toBe(false);
    expect(resolution.board.cards.map((card) => card.cardId)).toEqual(['p2']);
  });

  it('resolves a contested non-zero slot without shifting or own-strength scoring', () => {
    const fixture = board([
      boardCard('p2', 'player', 2, 3, 1100),
      boardCard('a2', 'adversary', 2, 1, 1200),
    ]);
    const resolution = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 2 });
    const step = resolution.steps[0]!;
    expect(step.slotIndex).toBe(2);
    expect(step.winner).toBe('player');
    expect(step.loser).toBe('adversary');
    expect(step.bothCardVp).toBe(false);
    expect(step.shifted).toBe(false);
    expect(step.playerVp).toBe(1 * FACE_OFF_VP_PER_STRENGTH); // loser strength only
    // The winner card remains at slot 2; the loser card is removed.
    expect(resolution.board.cards.map((card) => card.cardId)).toEqual(['p2']);
  });

  it('scores the adversary when it wins, by loser strength', () => {
    const fixture = board([
      boardCard('p2', 'player', 2, 1, 1100),
      boardCard('a2', 'adversary', 2, 3, 1200),
    ]);
    const resolution = resolveImmediateFaceOffs(fixture, { side: 'adversary', slotIndex: 2 });
    expect(resolution.adversaryVpGained).toBe(1 * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.board.cards.map((card) => card.cardId)).toEqual(['a2']);
  });

  it('returns no steps when the placement forms no contest', () => {
    const fixture = board([
      boardCard('p0', 'player', 0, 3, 1100),
    ]);
    const resolution = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 0 });
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.steps).toEqual([]);
    expect(resolution.board).toBe(fixture);
  });

  it('is deterministic: the same board and placement give an identical result', () => {
    const fixture = board([
      boardCard('p0', 'player', 0, 3, 1100),
      boardCard('a0', 'adversary', 0, 1, 1200),
    ]);
    const first = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 0 });
    const second = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 0 });
    expect(second).toEqual(first);
  });

  it('never mutates its input board', () => {
    const fixture = board([
      boardCard('p0', 'player', 0, 3, 1100),
      boardCard('a0', 'adversary', 0, 1, 1200),
      boardCard('p1', 'player', 1, 2, 1000),
    ]);
    const before = JSON.parse(JSON.stringify(fixture));
    resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 0 });
    expect(JSON.parse(JSON.stringify(fixture))).toEqual(before);
  });
});

describe('TheRisingRules — slot-0 both-card VP and shift (AC3)', () => {
  it('scores the winner its own strength as well, and both slot-0 cards leave', () => {
    const fixture = board([
      boardCard('p0', 'player', 0, 3, 1100),
      boardCard('a0', 'adversary', 0, 1, 1200),
      boardCard('p1', 'player', 1, 2, 1000), // no player bonus for slot 0 (1000 < 1100)
      boardCard('a2', 'adversary', 2, 2, 1400),
      boardCard('p3', 'player', 3, 2, 1000),
    ]);
    const resolution = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 0 });
    const step = resolution.steps[0]!;
    expect(step.slotIndex).toBe(0);
    expect(step.bothCardVp).toBe(true);
    // Winner (player) scores the loser strength (1) plus its own strength (3).
    expect(step.playerVp).toBe((1 + 3) * FACE_OFF_VP_PER_STRENGTH);
    expect([...step.removedCardIds].sort()).toEqual(['a0', 'p0']);
    expect(resolution.playerVpGained).toBe(4 * FACE_OFF_VP_PER_STRENGTH);

    // Both slot-0 cards leave; remaining cards shift n -> n-1; slot 4 empties.
    const byCardId = new Map(resolution.board.cards.map((card) => [card.cardId, card]));
    expect(byCardId.get('p1')?.slotIndex).toBe(0);
    expect(byCardId.get('a2')?.slotIndex).toBe(1);
    expect(byCardId.get('p3')?.slotIndex).toBe(2);
    expect(resolution.board.cards.some((card) => card.slotIndex === 4)).toBe(false);
  });

  it('scores the adversary both cards when it wins slot 0', () => {
    const fixture = board([
      boardCard('a0', 'adversary', 0, 3, 1200),
      boardCard('p0', 'player', 0, 1, 1100),
    ]);
    const resolution = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 0 });
    expect(resolution.adversaryVpGained).toBe((1 + 3) * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.board.cards).toEqual([]);
  });

  it('a slot-0 tie wins the player its own strength (loser strength is zero on a tie)', () => {
    // Both champions are 3 at slot 0 with a strength-3 same-side neighbour
    // supplying support +2 each (no chronological bonus — each neighbour dies
    // earlier): 3 + 2 = 5 v 5, a genuine tie and a player win.
    const fixture = board([
      boardCard('p0', 'player', 0, 3, 1100),
      boardCard('a0', 'adversary', 0, 3, 1300),
      boardCard('p1', 'player', 1, 3, 1000), // earlier death: no player bonus
      boardCard('a1', 'adversary', 1, 3, 1200), // earlier death: no adversary bonus
    ]);
    const resolution = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 0 });
    const step = resolution.steps[0]!;
    expect(step.tie).toBe(true);
    expect(step.winner).toBe('player');
    // Both-card VP: own strength 3; the loser's strength scores 0 on a tie.
    expect(step.playerVp).toBe(3 * FACE_OFF_VP_PER_STRENGTH);
  });
});

describe('TheRisingRules — slot-0 cascade (AC4)', () => {
  it('resolves a newly contested slot 0 formed by the shift within the same call', () => {
    // Slot 0 resolves (player wins 3 v 1, both leave); the shift brings the
    // slot-1 pair onto slot 0, which is contested again and resolves in the
    // same call (second step). The cascade then leaves slot 0 empty.
    const fixture = board([
      boardCard('p0', 'player', 0, 3, 1100),
      boardCard('a0', 'adversary', 0, 1, 1200),
      boardCard('p1', 'player', 1, 2, 1000),
      boardCard('a1', 'adversary', 1, 1, 1300),
    ]);
    const resolution = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 0 });

    expect(resolution.steps).toHaveLength(2);
    expect(resolution.steps.map((step) => step.slotIndex)).toEqual([0, 0]);
    // Step 1: p0 (3) beats a0 (1) with both-card VP (1 + 3).
    expect(resolution.steps[0]?.playerVp).toBe(4 * FACE_OFF_VP_PER_STRENGTH);
    // Step 2: p1 (2) beats a1 (1) with both-card VP (1 + 2).
    expect(resolution.steps[1]?.playerVp).toBe(3 * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.playerVpGained).toBe(7 * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.board.cards).toEqual([]);
  });

  it('stops as soon as slot 0 is uncontested or empty', () => {
    // Slot 0 resolves; the shift brings only a single player card onto slot 0
    // (no adversary card), so the cascade stops after one step.
    const fixture = board([
      boardCard('p0', 'player', 0, 3, 1100),
      boardCard('a0', 'adversary', 0, 1, 1200),
      boardCard('p1', 'player', 1, 2, 1000),
    ]);
    const resolution = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 0 });
    expect(resolution.steps).toHaveLength(1);
    expect(resolution.board.cards.map((card) => card.cardId)).toEqual(['p1']);
  });

  it('is bounded by BOARD_SLOT_COUNT cascade steps and asserts termination', () => {
    // A stacked board where every slot is contested: each step removes two
    // slot-0 cards and shifts, which re-contests slot 0 each time. With five
    // pairs the cascade runs exactly BOARD_SLOT_COUNT steps and empties the
    // board — the termination guard is asserted and the bound is respected.
    const cards: BoardCard[] = [];
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      cards.push(boardCard(`p${slot}`, 'player', slot, 3, 1500 - slot * 100));
      cards.push(boardCard(`a${slot}`, 'adversary', slot, 1, 1400 - slot * 100));
    }
    const resolution = resolveImmediateFaceOffs(board(cards), { side: 'player', slotIndex: 0 });
    expect(resolution.cascadeSteps).toBeLessThanOrEqual(BOARD_SLOT_COUNT);
    expect(resolution.steps).toHaveLength(BOARD_SLOT_COUNT);
    expect(resolution.cascadeTerminated).toBe(true);
    expect(resolution.board.cards).toEqual([]);
    // Five slot-0 both-card wins: player scores 1 + 3 = 4 each time.
    expect(resolution.playerVpGained).toBe(BOARD_SLOT_COUNT * 4 * FACE_OFF_VP_PER_STRENGTH);
  });
});

// ── Symmetric coexistence legality and void resolution ──────
//
// Parent RISE-0MVLFQGU7002K8KY (AC "Placement legality is symmetric" and
// "Non-coexisting face-offs can never score"): a slot may only be contested by
// two figures who could have been alive at the same time, and a legacy board
// holding an impossible pair resolves that slot as **void**. These specs are
// built from shipped figures — the actual birth/death years the rule reads.

/** A shipped spirit by id (the coexistence rule reads its real date range). */
function shippedSpirit(id: string): Spirit {
  const found = SHIPPED_ROSTER.spirits.find((candidate) => candidate.id === id);
  if (!found) {
    throw new Error(`unknown shipped spirit "${id}"`);
  }
  return found;
}

/** A shipped adversary by id (the coexistence rule reads its real date range). */
function shippedAdversary(id: string): Adversary {
  const found = SHIPPED_ADVERSARIES.find((candidate) => candidate.id === id);
  if (!found) {
    throw new Error(`unknown shipped adversary "${id}"`);
  }
  return found;
}

/**
 * Asenath Nicholson (b. 1792, d. 1855) and Henry II (b. 1133, d. 1189) could
 * never have been alive at the same time.
 */
const ASENATH = 'asenath-nicholson';
const HENRY_II = 'henry-ii';
/** Ruaidrí Ua Conchobair (b. 1116, d. 1198) and Henry II overlap 1151–1186. */
const RUAIDRI = 'ruaidri-ua-conchobair';
/** Cathal Crobhdearg (b. 1153, d. 1224) and Henry II overlap 1171–1189. */
const CATHAL = 'cathal-crobhdearg';

/** A state with a controlled hand and a shipped adversary card at a slot. */
function stateWithShippedAdversaryAt(
  slotIndex: number,
  adversaryId: string,
  hand: string[],
): RisingState {
  const base = createInitialState({ drawDeck: [], startingHand: hand });
  const adversary = shippedAdversary(adversaryId);
  const board = base.board.map((slot, index) =>
    index === slotIndex
      ? { ...slot, adversary: [{ adversaryId: adversary.id, eraId: adversary.eraId }] }
      : slot,
  );
  return { ...base, board };
}

describe('TheRisingRules — symmetric coexistence legality (AC1)', () => {
  it('rejects a player play into a slot held by a non-contemporary adversary', () => {
    // Asenath Nicholson (1792–1855) may not contest Henry II's (1133–1189) slot.
    const state = stateWithShippedAdversaryAt(1, HENRY_II, [ASENATH]);
    const result = canPlaceFromHand(state, ASENATH, 1);
    expect(result.legal).toBe(false);
    const reason = rejectionReason(result);
    expect(reason).toContain('Henry II');
    expect(reason).toContain('alive at the same time');
  });

  it('allows a player play into a slot held by a contemporary adversary', () => {
    // Ruaidrí (1116–1198) and Henry II (1133–1189) share 1151–1186.
    const state = stateWithShippedAdversaryAt(1, HENRY_II, [RUAIDRI]);
    expect(canPlaceFromHand(state, RUAIDRI, 1).legal).toBe(true);
  });

  it('allows a player play into a contemporary slot the face-off would lose', () => {
    // Cathal Crobhdearg (strength 2, 1153–1224) could have met Henry II
    // (strength 3, 1133–1189) — their adult windows overlap 1171–1189 — so the
    // slot is contestable. The player's resolved total (2, no chronological
    // bonus) is the weaker one, and the play is still legal: win-first is an
    // **adversary AI** policy (RISE-0MVLKAMKJ0014Y8R AC5), never a player rule.
    const state = stateWithShippedAdversaryAt(1, HENRY_II, [CATHAL]);
    const henry = shippedAdversary(HENRY_II);
    const cathal = shippedSpirit(CATHAL);
    expect(cathal.strength).toBeLessThan(henry.strength);
    expect(canPlaceFromHand(state, CATHAL, 1).legal).toBe(true);
  });

  it('allows a player play into an uncontested slot', () => {
    const state = createInitialState({ drawDeck: [], startingHand: [ASENATH] });
    expect(canPlaceFromHand(state, ASENATH, 2).legal).toBe(true);
  });

  it('accepts the contemporary contest despite the out-of-order neighbour (Test AC8b)', () => {
    // Rewritten from 'leaves the slot-level ordering checks untouched on a
    // contemporary slot' (Test AC8b / parent AC8): the split scopes the
    // ordering rule to **empty** slots, so this contested slot is gated by
    // coexistence alone. Grace O'Malley (d. 1603) sits left of slot 1, so
    // Ruaidrí (d. 1198) there would reverse the combined row; Henry II at slot
    // 1 is contemporary with Ruaidrí (adult windows overlap 1151–1186), so the
    // face-off is legal. Red against the combined-always rule; the shared gate
    // (RISE-0MVPXC2UM003037J) flips it to a plain `it`.
    const base = createInitialState({ drawDeck: [], startingHand: [RUAIDRI] });
    const grace = shippedSpirit('grace-omalley');
    const henry = shippedAdversary(HENRY_II);
    const board = base.board.map((slot, index) => {
      if (index === 0) {
        return {
          ...slot,
          player: [{ spiritId: grace.id, eraId: grace.eraId, year: grace.dateRange.from }],
        };
      }
      if (index === 1) {
        return { ...slot, adversary: [{ adversaryId: henry.id, eraId: henry.eraId }] };
      }
      return slot;
    });
    const state = { ...base, board };
    expect(mayContestFigures(shippedSpirit(RUAIDRI), henry)).toBe(true);
    const result = canPlaceFromHand(state, RUAIDRI, 1);
    expect(result.legal).toBe(true);
  });

  it('still binds the next **empty** slot, naming the later-dying neighbour (empty-slot ordering, Test AC8b)', () => {
    // The same board, one slot over: slot 2 is empty, so the combined
    // timeline rule still applies — Ruaidrí (d. 1198) right of Grace
    // (d. 1603) reverses the row and the copy names the blocker in slot 0.
    // Green today and after the split (parent AC2).
    const base = createInitialState({ drawDeck: [], startingHand: [RUAIDRI] });
    const grace = shippedSpirit('grace-omalley');
    const henry = shippedAdversary(HENRY_II);
    const board = base.board.map((slot, index) => {
      if (index === 0) {
        return {
          ...slot,
          player: [{ spiritId: grace.id, eraId: grace.eraId, year: grace.dateRange.from }],
        };
      }
      if (index === 1) {
        return { ...slot, adversary: [{ adversaryId: henry.id, eraId: henry.eraId }] };
      }
      return slot;
    });
    const result = canPlaceFromHand({ ...base, board }, RUAIDRI, 2);
    expect(result.legal).toBe(false);
    const reason = rejectionReason(result);
    expect(reason).toContain('slot 0');
    expect(reason).toContain('later than');
  });

  it('leaves the state untouched when the coexistence gate rejects', () => {
    const state = stateWithShippedAdversaryAt(1, HENRY_II, [ASENATH]);
    const before = structuredClone(state);
    canPlaceFromHand(state, ASENATH, 1);
    expect(state).toEqual(before);
  });

  it('reads each figure\'s own dates for the Ormond adversary, not its spirit namesake', () => {
    // The 1st Duke of Ormond (adversary, 1610–1688) and Daibhidh Ó Bruadair
    // (b. 1625, d. 1698) could have met (adult windows overlap 1643–1680), so
    // the slot is legal. The figure is resolved from the **adversary** deck:
    // the 3rd Earl spirit that once shared the plain `james-butler-ormond`
    // slug died in 1405 and does not overlap Ó Bruadair at all, so an
    // id-indexed lookup that read the spirit first would wrongly reject the
    // play (RISE-0MVMX6BP8003JFMG).
    const ORMOND_DUKE = 'james-butler-1st-duke-ormond';
    const OBRIADAIR = 'daibhidh-o-bruadair';
    const state = stateWithShippedAdversaryAt(1, ORMOND_DUKE, [OBRIADAIR]);
    expect(canPlaceFromHand(state, OBRIADAIR, 1).legal).toBe(true);
  });

  it('still reads figures rather than ids when a spirit and an adversary collide', () => {
    // The duplicate id the shipped data no longer carries is the failure mode
    // this pin guards: a synthetic deck that re-uses the spirit's id for the
    // Duke's card (its real dates, 1610–1688). An **id** lookup resolves the
    // spirit's disjoint window, while the figure-based rule sees the Duke's
    // 1643–1680 window overlapping Ó Bruadair (b. 1625) — which is exactly why
    // the gates resolve figures and why the collision is now rejected as
    // content (RISE-0MVMX6BP8003JFMG).
    const collidingDeck = SHIPPED_ADVERSARIES.map((adversary) =>
      adversary.id === 'james-butler-1st-duke-ormond'
        ? { ...adversary, id: 'james-butler-ormond' }
        : adversary,
    );
    const obruadair = shippedSpirit('daibhidh-o-bruadair');
    const collidingDuke = collidingDeck.find(
      (adversary) => adversary.id === 'james-butler-ormond',
    );
    expect(collidingDuke, 'the synthetic colliding adversary must exist').toBeDefined();

    // The id alone is ambiguous: the spirit wins the search.
    expect(adultWindow('james-butler-ormond', SHIPPED_ROSTER, collidingDeck)).toEqual({
      from: 1377,
      to: 1405,
    });
    // The figures are not: the Duke's dates overlap Ó Bruadair, the Earl's do not.
    expect(mayContestFigures(obruadair, collidingDuke)).toBe(true);
    expect(mayContestFigures(obruadair, shippedSpirit('james-butler-ormond'))).toBe(false);
  });
});

// ── Contested-vs-empty placement gate split (RISE-0MVPAAGM3008OJAB) ──
//
// The death-year ordering rule binds only when the candidate opens an **empty**
// slot; a slot already held by the other side is a **face-off**, gated by the
// coexistence rule alone — even when the combined timeline is left
// non-monotonic (the accepted trade-off recorded in TheRisingOrdering.ts).
//
// These pins are the contract the shared gate (RISE-0MVPXC2UM003037J) satisfies:
// the contested-legality pins were introduced red (`it.fails`) against the
// combined-always rule and are green now that `evaluatePlacementGate` applies
// the split. The empty-slot and coexistence-precedence pins were green before
// and after — they keep the unchanged half honest.

/** Anna Parnell (1852–1911, adult window 1870–1911). */
const ANNA = 'anna-parnell';
/** Edward Carson (1854–1916, adult window 1872–1916), adversary. */
const CARSON = 'edward-carson';
/** Michael Davitt (1846–1906, adult window 1864–1906). */
const DAVITT = 'michael-davitt';

/**
 * The parent item's pinned board: Anna (player) in slot 0, slot 1 empty,
 * Edward Carson (adversary) in slot 2 — Davitt (d. 1906) is in hand.
 */
function pinnedSplitBoard(hand: readonly string[]): RisingState {
  const base = createInitialState({ drawDeck: [], startingHand: [...hand] });
  const anna = shippedSpirit(ANNA);
  const carson = shippedAdversary(CARSON);
  const board = base.board.map((slot, index) => {
    if (index === 0) {
      return {
        ...slot,
        player: [{ spiritId: anna.id, eraId: anna.eraId, year: anna.dateRange.from }],
      };
    }
    if (index === 2) {
      return { ...slot, adversary: [{ adversaryId: carson.id, eraId: carson.eraId }] };
    }
    return slot;
  });
  return { ...base, board };
}

describe('TheRisingRules — contested-vs-empty gate split (RISE-0MVPAAGM3008OJAB)', () => {
  it('accepts the contested placement even though a left neighbour died later (Test AC1)', () => {
    // Davitt (d. 1906) into Carson's slot 2: the pair's adult windows overlap
    // 1872–1906, so the face-off is legal on the coexistence rule alone — even
    // though Anna (d. 1911) sits left of slot 2 and would leave the combined
    // timeline reading 1911 → 1906 → 1916 (the accepted non-monotonic contest).
    const state = pinnedSplitBoard([DAVITT]);
    const anna = shippedSpirit(ANNA);
    const davitt = shippedSpirit(DAVITT);
    expect(mayContestFigures(davitt, shippedAdversary(CARSON))).toBe(true);
    expect(anna.dateRange.to).toBeGreaterThan(davitt.dateRange.to);
    expect(canPlaceFromHand(state, DAVITT, 2).legal).toBe(true);
  });

  it('still rejects the empty slot and names Anna in slot 0 as the blocker (Test AC2)', () => {
    // Slot 1 is empty: the combined non-decreasing death-year rule still
    // binds. Anna (1911) sits left of slot 1 and dies after Davitt (1906), so
    // the copy names the constraining neighbour and year (parent AC2).
    const state = pinnedSplitBoard([DAVITT]);
    const result = canPlaceFromHand(state, DAVITT, 1);
    expect(result.legal).toBe(false);
    const reason = rejectionReason(result);
    expect(reason).toContain('slot 0');
    expect(reason).toContain('died 1911, later than Michael Davitt\'s 1906');
  });

  it('reports the coexistence rejection before any neighbour date for a disjoint contested pair (Test AC4)', () => {
    // The 3rd Earl of Ormond (spirit, window 1377–1405) against the 1st Duke
    // (adversary, window 1628–1680) could never have met: the contested slot
    // is rejected with the coexistence copy. Edward Carson (d. 1916) sits left
    // of the slot, so the ordering rule would reject the play too — the
    // coexistence message must win (parent AC4).
    const ORMOND_EARL = 'james-butler-ormond';
    const ORMOND_DUKE = 'james-butler-1st-duke-ormond';
    const base = createInitialState({ drawDeck: [], startingHand: [ORMOND_EARL] });
    const board = base.board.map((slot, index) => {
      if (index === 0) {
        return { ...slot, adversary: [{ adversaryId: CARSON, eraId: 'road-to-the-rising' }] };
      }
      if (index === 2) {
        return {
          ...slot,
          adversary: [{ adversaryId: ORMOND_DUKE, eraId: 'plantation-cromwell' }],
        };
      }
      return slot;
    });
    // The candidate would indeed violate the ordering rule (a later-dying left
    // neighbour) — only the coexistence gate can be the reported reason.
    expect(
      canPlaceInOrder(stateBoardToLoopBoard({ ...base, board }), 2, shippedSpirit(ORMOND_EARL).dateRange.to),
    ).toBe(false);

    const result = canPlaceFromHand({ ...base, board }, ORMOND_EARL, 2);
    expect(result.legal).toBe(false);
    const reason = rejectionReason(result);
    expect(reason).toContain('could not have been alive at the same time');
    expect(reason).not.toContain('timeline must stay in order');
    expect(reason).not.toContain('died 1916');
  });
});

describe('TheRisingRules — BoardCard birth year (AC3)', () => {
  it('carries the figure birth year from the shipped date range', () => {
    const ruaidri = shippedSpirit(RUAIDRI);
    const henry = shippedAdversary(HENRY_II);
    expect(figureToBoardCard(ruaidri, 'player', 0)).toMatchObject({
      cardId: RUAIDRI,
      birthYear: ruaidri.dateRange.from,
      deathYear: ruaidri.dateRange.to,
      strength: ruaidri.strength,
    });
    expect(figureToBoardCard(henry, 'adversary', 0)).toMatchObject({
      cardId: HENRY_II,
      birthYear: henry.dateRange.from,
      deathYear: henry.dateRange.to,
      strength: henry.strength,
    });
  });

  it('keeps the birth year strictly before the death year for every shipped figure', () => {
    for (const figure of [...SHIPPED_ROSTER.spirits, ...SHIPPED_ADVERSARIES]) {
      const card = figureToBoardCard(figure, 'player', 0);
      expect(card.birthYear).toBe(figure.dateRange.from);
      expect(card.birthYear).toBeLessThan(card.deathYear);
    }
  });
});

/**
 * A full board's per-slot (spirit, adversary) pairs: slot 0 is the void pair
 * (Asenath Nicholson, 1792–1855, against Henry II, 1133–1189) and the rest are
 * contemporary.
 */
const VOID_BOARD_PAIRS: ReadonlyArray<readonly [string, string]> = [
  [ASENATH, HENRY_II],                     // void: 1792–1855 vs 1133–1189
  [RUAIDRI, 'strongbow'],                  // 1134–1186 vs 1148–1176
  ['diarmait-mac-murchada', 'raymond-fitzgerald'], // 1128–1171 vs 1158–1185
  ['cathal-crobhdearg', 'king-john'],      // 1171–1223 vs 1184–1216
  ['john-de-courcy', 'william-de-burgh'],  // 1168–1219 vs 1178–1206
];

/**
 * A full board (both sides in every slot) whose slot 0 holds a provably
 * non-coexisting pair and whose remaining slots hold contemporary pairs.
 */
function voidBoard(): LoopBoard {
  const cards: BoardCard[] = [];
  VOID_BOARD_PAIRS.forEach(([spiritId, adversaryId], slotIndex) => {
    cards.push(figureToBoardCard(shippedSpirit(spiritId), 'player', slotIndex));
    cards.push(figureToBoardCard(shippedAdversary(adversaryId), 'adversary', slotIndex));
  });
  return { cards };
}

/**
 * A legacy {@link RisingState} whose full board mirrors {@link voidBoard} —
 * slot 0 holds the impossible pair a pre-coexistence checkpoint could contain.
 */
function legacyCheckpointState(): RisingState {
  const base = createInitialState({ drawDeck: [], startingHand: [] });
  const board = base.board.map((_slot, slotIndex) => {
    const [spiritId, adversaryId] = VOID_BOARD_PAIRS[slotIndex];
    const spirit = shippedSpirit(spiritId);
    const adversary = shippedAdversary(adversaryId);
    return {
      player: [{ spiritId: spirit.id, eraId: spirit.eraId, year: spirit.dateRange.from }],
      adversary: [{ adversaryId: adversary.id, eraId: adversary.eraId }],
    };
  });
  return { ...base, board };
}

describe('TheRisingRules — void resolution of non-coexisting pairs (AC4)', () => {
  it('resolves the impossible slot as void: no battle, no VP, no removal', () => {
    const resolution = resolveBoardFaceOffs(voidBoard());
    // Slot 0 holds both cards but is never fought.
    expect(resolution.faceOffs.map((faceOff) => faceOff.slotIndex)).toEqual([1, 2, 3, 4]);
    expect(resolution.faceOffs.some((faceOff) => faceOff.playerId === ASENATH)).toBe(false);
    expect(resolution.faceOffs.some((faceOff) => faceOff.adversaryId === HENRY_II)).toBe(false);
    // Neither side scores the void slot...
    expect(resolution.playerVpGained).toBe(
      resolution.faceOffs.reduce((sum, faceOff) => sum + faceOff.playerVp, 0),
    );
    expect(resolution.adversaryVpGained).toBe(
      resolution.faceOffs.reduce((sum, faceOff) => sum + faceOff.adversaryVp, 0),
    );
    // ...and neither card is removed from the board.
    expect(resolution.removedCardIds).not.toContain(ASENATH);
    expect(resolution.removedCardIds).not.toContain(HENRY_II);
    expect(resolution.swept.cards.map((card) => card.cardId)).toEqual(
      expect.arrayContaining([ASENATH, HENRY_II]),
    );
    // The void slot never feeds the death-date clock's winning death years.
    expect(resolution.winningDeathYears).not.toContain(1855);
    expect(resolution.winningDeathYears).not.toContain(1189);
    expect(resolution.voidedSlots).toEqual([0]);
  });

  it('still resolves a contemporary slot on the same board normally', () => {
    const resolution = resolveBoardFaceOffs(voidBoard());
    const contemporary = resolution.faceOffs.find((faceOff) => faceOff.slotIndex === 1);
    expect(contemporary).toBeDefined();
    expect(contemporary?.playerId).toBe(RUAIDRI);
    expect(contemporary?.adversaryId).toBe('strongbow');
    // No chronological bonus on either side, but the support bonus decides:
    // Ruaidrí (3) is backed by Diarmait (+1 = 4) while Strongbow (2) is backed
    // by Henry II and Raymond Fitzgerald (support ceil(6/2) = 3 → 5), so the
    // adversary takes the slot and scores Ruaidrí's base strength.
    expect(contemporary?.playerSupport.helperIds).toEqual(['diarmait-mac-murchada']);
    expect(contemporary?.adversarySupport.helperIds).toEqual(['henry-ii', 'raymond-fitzgerald']);
    expect(contemporary?.playerTotal).toBe(4);
    expect(contemporary?.adversaryTotal).toBe(5);
    expect(contemporary?.winner).toBe('adversary');
    expect(contemporary?.playerVp).toBe(0);
    expect(contemporary?.adversaryVp).toBe(shippedSpirit(RUAIDRI).strength);
  });

  it('is deterministic and does not mutate the board', () => {
    const fixture = voidBoard();
    const before = structuredClone(fixture);
    expect(resolveBoardFaceOffs(fixture)).toEqual(resolveBoardFaceOffs(fixture));
    expect(fixture).toEqual(before);
  });

  it('treats a pair whose lifespan cannot be proven impossible as contestable', () => {
    // Hand-built fixture cards carry no birth year, so the void guard cannot
    // prove impossibility: the legacy board resolves exactly as before.
    const resolution = resolveBoardFaceOffs(board([
      boardCard('p0', 'player', 0, 3, 1140),
      boardCard('a0', 'adversary', 0, 2, 1210),
    ]));
    expect(resolution.faceOffs).toHaveLength(1);
    expect(resolution.voidedSlots).toEqual([]);
    expect(resolution.removedCardIds).toEqual(['a0']);
  });
});

/** A player-side-full board (all five slots) with only two adversary cards. */
function voidSideFullBoard(): LoopBoard {
  const full = voidBoard();
  return {
    cards: full.cards.filter(
      (card) => card.side === 'player' || card.slotIndex <= 1,
    ),
  };
}

describe('TheRisingRules — fill-triggered void resolution (AC4)', () => {
  it('voids an impossible contested slot instead of auto-winning it', () => {
    const resolution = resolveFillTriggeredBoard(voidSideFullBoard());
    const voidSlot = resolution.slots[0];
    expect(voidSlot).toMatchObject({
      slotIndex: 0,
      contested: true,
      void: true,
      winner: null,
      loser: null,
      loserCardId: null,
      playerVp: 0,
      adversaryVp: 0,
      winningDeathYear: null,
    });
    expect(resolution.voidedSlots).toEqual([0]);
    // No VP and no removal for the impossible pair...
    expect(resolution.removedCardIds).not.toContain(ASENATH);
    expect(resolution.removedCardIds).not.toContain(HENRY_II);
    expect(resolution.swept.cards.map((card) => card.cardId)).toEqual(
      expect.arrayContaining([ASENATH, HENRY_II]),
    );
    expect(resolution.winningDeathYears).not.toContain(1855);
  });

  it('resolves the contemporary contested slot and the unopposed slots normally', () => {
    const resolution = resolveFillTriggeredBoard(voidSideFullBoard());
    const contemporary = resolution.slots[1];
    expect(contemporary).toMatchObject({ slotIndex: 1, contested: true, void: false });
    expect(contemporary?.winner).toBe('player');
    // Slots 2–4 hold a player card only: they auto-win for the player.
    for (const slotIndex of [2, 3, 4]) {
      expect(resolution.slots[slotIndex]).toMatchObject({
        contested: false,
        void: false,
        winner: 'player',
      });
    }
    expect(resolution.playerVpGained).toBe(
      resolution.slots.reduce((sum, slot) => sum + slot.playerVp, 0),
    );
    expect(resolution.adversaryVpGained).toBe(
      resolution.slots.reduce((sum, slot) => sum + slot.adversaryVp, 0),
    );
  });
});

// ── Progressive-face-off end condition (progressiveFaceOff, AC5) ──────────
//
// Parent RISE-0MVLFZZDM006YXPI AC5 (this item RISE-0MVM8CLK000259CH). Under
// `progressiveFaceOff` there is no death-date clock and no end-of-board
// resolution, so the match ends on a different trigger: one side **occupies the
// last (rightmost) slot** and the opposing side **cannot draw or play** — its
// hand is at `HAND_CAP` (so it cannot draw) and it has no legal placement. The
// draw deck need not be empty, and the unchanged outcome rule applies: most VP
// wins, a tie is a player win.
//
// `evaluateProgressiveEndCondition` is the pure, renderer-free predicate the
// `progressiveFaceOff` turn controller evaluates after each action. These tests
// pin each clause (last-slot occupancy, hand cap, legal placement, deck
// independence, outcome) and the "not over" counterparts.

/** Roster with high-death board spirits and low-death hand spirits. */
const END_ROSTER: Roster = {
  eras: [ERA_1, ERA_2],
  spirits: [
    spirit('hi-0', 'era-2', 1500, 1), // death 1540
    spirit('hi-1', 'era-2', 1560, 1), // death 1600
    spirit('hi-2', 'era-2', 1620, 1), // death 1660
    spirit('hi-3', 'era-2', 1680, 1), // death 1720
    spirit('lo-0', 'era-1', 1100, 2), // death 1140
    spirit('lo-1', 'era-1', 1120, 2), // death 1160
    spirit('lo-2', 'era-1', 1140, 2), // death 1180
    spirit('lo-3', 'era-1', 1160, 2), // death 1200
    spirit('lo-4', 'era-1', 1180, 2), // death 1220
  ],
};

const endAdversary = (
  id: string,
  from: number,
  to: number,
  strength: AdversaryStrength = 2,
): Adversary => adversary(id, 'era-1', from, to, strength, 'lo-0');

const END_LATE = [
  endAdversary('end-late-0', 1500, 1560),
  endAdversary('end-late-1', 1560, 1620),
  endAdversary('end-late-2', 1620, 1680),
  endAdversary('end-late-3', 1680, 1740),
];
const END_EARLY = [
  endAdversary('end-early-0', 1100, 1140),
  endAdversary('end-early-1', 1120, 1160),
  endAdversary('end-early-2', 1140, 1180),
  endAdversary('end-early-3', 1160, 1200),
  endAdversary('end-early-4', 1180, 1220),
];
const END_FILL = [
  endAdversary('end-fill-0', 860, 900),
  endAdversary('end-fill-1', 880, 920),
  endAdversary('end-fill-2', 900, 940),
  endAdversary('end-fill-3', 920, 960),
];
const END_EXTRA = endAdversary('end-extra', 1000, 1040);
const END_DECK: AdversaryDeck = [...END_LATE, ...END_EARLY, ...END_FILL, END_EXTRA];
const END_OPTIONS = { roster: END_ROSTER, adversaryDeck: END_DECK } as const;

type EndBoardEntry = readonly ['player' | 'adversary', number, string];

/** A state with an explicit board/hand/deck, resolved through the END fixtures. */
function endState(config: {
  board?: readonly EndBoardEntry[];
  hand?: readonly string[];
  adversaryHand?: readonly string[];
  drawDeck?: readonly string[];
  adversaryDeck?: readonly string[];
  playerVp?: number;
  adversaryVp?: number;
}): RisingState {
  const base = createInitialState({
    roster: END_ROSTER,
    startingHand: [],
    drawDeck: [],
    adversaryDeck: [],
    adversaryHand: [],
  });
  const board = base.board.map((slot, index) => {
    const placed = (config.board ?? []).filter(([, slotIndex]) => slotIndex === index);
    if (placed.length === 0) {
      return slot;
    }
    let next = { ...slot };
    for (const [side, , id] of placed) {
      if (side === 'player') {
        const candidate = END_ROSTER.spirits.find((entrySpirit) => entrySpirit.id === id);
        if (!candidate) throw new Error(`Unknown end-fixture spirit ${id}`);
        next = {
          ...next,
          player: [{ spiritId: id, eraId: candidate.eraId, year: candidate.dateRange.from }],
        };
      } else {
        next = { ...next, adversary: [{ adversaryId: id, eraId: 'era-1' }] };
      }
    }
    return next;
  });
  return {
    ...base,
    board,
    hand: [...(config.hand ?? [])],
    adversaryHand: [...(config.adversaryHand ?? [])],
    drawDeck: [...(config.drawDeck ?? [])],
    adversaryDeck: [...(config.adversaryDeck ?? [])],
    playerVp: config.playerVp ?? 0,
    adversaryVp: config.adversaryVp ?? 0,
  };
}

/**
 * The player occupies slot 4; the full adversary hand has no legal placement.
 *
 * Slot 4 is the only free adversary slot, and the player's card there is a
 * **face-off**: since the contested-vs-empty split (RISE-0MVPAAGM3008OJAB) an
 * opening-placement argument cannot block it, so the fixture blocks it with the
 * contemporary rule — `hi-3` (adult window 1698–1720) could never have met any
 * of the early hand cards (windows 1118–1220).
 */
function playerOccupiesLastSlot(): RisingState {
  return endState({
    board: [
      ['player', 4, 'hi-3'],
      ['adversary', 0, 'end-late-0'],
      ['adversary', 1, 'end-late-1'],
      ['adversary', 2, 'end-late-2'],
      ['adversary', 3, 'end-late-3'],
    ],
    adversaryHand: END_EARLY.map((card) => card.id),
    // The draw deck is deliberately non-empty: a progressive match can end
    // with cards still in the deck.
    adversaryDeck: [END_EXTRA.id],
    playerVp: 5,
    adversaryVp: 3,
  });
}

describe('TheRisingRules — progressive end condition (AC5)', () => {
  it('ends the match when a side occupies the last slot and the opponent is at the hand cap with no legal placement', () => {
    const state = playerOccupiesLastSlot();
    expect(state.adversaryHand).toHaveLength(HAND_CAP);

    const evaluation = evaluateProgressiveEndCondition(state, END_OPTIONS);

    expect(evaluation.occupyingSide).toBe('player');
    expect(evaluation.unableSide).toBe('adversary');
    expect(evaluation.handAtCap).toBe(true);
    expect(evaluation.hasLegalPlacement).toBe(false);
    expect(evaluation.over).toBe(true);
  });

  it('ends the match even when the deck is not empty (deck exhaustion is not the trigger)', () => {
    const state = playerOccupiesLastSlot();
    expect(state.adversaryDeck.length).toBeGreaterThan(0);

    expect(evaluateProgressiveEndCondition(state, END_OPTIONS).over).toBe(true);
  });

  it('ends the match when the adversary occupies the last slot and the player is at the hand cap with no legal placement', () => {
    const state = endState({
      board: [
        ['adversary', 4, 'end-late-0'],
        ['player', 0, 'hi-0'],
        ['player', 1, 'hi-1'],
        ['player', 2, 'hi-2'],
        ['player', 3, 'hi-3'],
      ],
      hand: ['lo-0', 'lo-1', 'lo-2', 'lo-3', 'lo-4'],
      drawDeck: [END_EXTRA.id],
      playerVp: 2,
      adversaryVp: 6,
    });

    const evaluation = evaluateProgressiveEndCondition(state, END_OPTIONS);

    expect(evaluation.occupyingSide).toBe('adversary');
    expect(evaluation.unableSide).toBe('player');
    expect(evaluation.handAtCap).toBe(true);
    expect(evaluation.hasLegalPlacement).toBe(false);
    expect(evaluation.over).toBe(true);
  });

  it('does not end the match when the opposing hand is below the cap', () => {
    const state = playerOccupiesLastSlot();
    const belowCap: RisingState = { ...state, adversaryHand: state.adversaryHand.slice(0, HAND_CAP - 1) };

    const evaluation = evaluateProgressiveEndCondition(belowCap, END_OPTIONS);
    expect(evaluation.occupyingSide).toBe('player');
    expect(evaluation.handAtCap).toBe(false);
    expect(evaluation.over).toBe(false);
  });

  it('does not end the match when the opposing side still has a legal placement', () => {
    // Adversary row 0..3 dies early, so the in-order, coexisting hand card
    // `end-early-4` (death 1220) can still be placed in the last free slot 4.
    const state = endState({
      board: [
        ['player', 4, 'lo-4'],
        ['adversary', 0, 'end-early-0'],
        ['adversary', 1, 'end-early-1'],
        ['adversary', 2, 'end-early-2'],
        ['adversary', 3, 'end-early-3'],
      ],
      adversaryHand: ['end-early-4', ...END_FILL.map((card) => card.id)],
      adversaryDeck: [END_EXTRA.id],
    });
    expect(state.adversaryHand).toHaveLength(HAND_CAP);

    const evaluation = evaluateProgressiveEndCondition(state, END_OPTIONS);
    expect(evaluation.handAtCap).toBe(true);
    expect(evaluation.hasLegalPlacement).toBe(true);
    expect(evaluation.over).toBe(false);
  });

  it('does not end the match when neither side occupies the last slot', () => {
    const state = endState({
      board: [['player', 3, 'lo-4']],
      adversaryHand: END_EARLY.map((card) => card.id),
      adversaryDeck: [END_EXTRA.id],
    });

    const evaluation = evaluateProgressiveEndCondition(state, END_OPTIONS);
    expect(evaluation.occupyingSide).toBeNull();
    expect(evaluation.unableSide).toBeNull();
    expect(evaluation.over).toBe(false);
  });

  it('applies the unchanged outcome rule: most VP wins, a tie is a player win', () => {
    const base = playerOccupiesLastSlot();

    const playerAhead = evaluateProgressiveEndCondition(
      { ...base, playerVp: 7, adversaryVp: 2 },
      END_OPTIONS,
    );
    expect(playerAhead.outcome).toEqual({ winner: 'player', tie: false, playerVp: 7, adversaryVp: 2 });

    const adversaryAhead = evaluateProgressiveEndCondition(
      { ...base, playerVp: 2, adversaryVp: 7 },
      END_OPTIONS,
    );
    expect(adversaryAhead.outcome).toEqual({ winner: 'adversary', tie: false, playerVp: 2, adversaryVp: 7 });

    const tied = evaluateProgressiveEndCondition(
      { ...base, playerVp: 4, adversaryVp: 4 },
      END_OPTIONS,
    );
    expect(tied.outcome).toEqual({ winner: 'player', tie: true, playerVp: 4, adversaryVp: 4 });
  });

  it('is deterministic: the same state and roster give an identical evaluation', () => {
    const state = playerOccupiesLastSlot();
    expect(evaluateProgressiveEndCondition(state, END_OPTIONS)).toEqual(
      evaluateProgressiveEndCondition(state, END_OPTIONS),
    );
  });
});

// ── Legacy checkpoint with a non-coexisting pair (AC5) ──────
//
// Parent RISE-0MVLFQGU7002K8KY (AC "No RISING_STATE_VERSION bump"): the rule
// reads its birth/death dates from the existing `BoardSlot` placements, so the
// board shape is unchanged and a v4 checkpoint written before the rule existed
// still loads — the void guard then protects the impossible pair at resolution.

describe('TheRisingRules — legacy checkpoint with a non-coexisting pair (AC5)', () => {
  it('round-trips a v4 checkpoint holding a non-coexisting pair (no version bump)', () => {
    const state = legacyCheckpointState();
    const serialised = serializeRisingState(state);
    // No schema break: the payload still carries the v4 version and the slot
    // shape is still exactly `{ player, adversary }` (BoardSlot unchanged).
    expect(RISING_STATE_VERSION).toBe(4);
    expect(JSON.parse(serialised).version).toBe(4);
    for (const slot of state.board) {
      expect(Object.keys(slot).sort()).toEqual(['adversary', 'player']);
    }

    const restored = deserializeRisingState(serialised);
    expect(isRisingState(restored)).toBe(true);
    expect(restored).toEqual(state);
    expect(topOfStack(restored.board, 0, 'player')?.spiritId).toBe(ASENATH);
    expect(topOfStack(restored.board, 0, 'adversary')?.adversaryId).toBe(HENRY_II);
  });

  it('voids the restored legacy pair at resolution', () => {
    // The checkpoint holds the impossible pair; the defensive void guard is
    // what stops the slot scoring, because the placement gates never ran on it.
    const restored = deserializeRisingState(serializeRisingState(legacyCheckpointState()));
    const resolution = resolveBoardFaceOffs(stateBoardToLoopBoard(restored));

    expect(resolution.voidedSlots).toEqual([0]);
    expect(resolution.faceOffs.map((faceOff) => faceOff.slotIndex)).toEqual([1, 2, 3, 4]);
    expect(resolution.removedCardIds).not.toContain(ASENATH);
    expect(resolution.removedCardIds).not.toContain(HENRY_II);
    expect(resolution.winningDeathYears).not.toContain(1855);
    expect(resolution.winningDeathYears).not.toContain(1189);
  });
});

// ── instantFaceOff reuses the immediate rules and the end condition ──────────
//
// Parent RISE-0MVN2V6YO002AHL4 AC2 and AC6, specified ahead of the disposal
// implementation (RISE-0MVPXOACP002W94Z). The third mechanic must not fork the
// arithmetic: it resolves a contested slot with **exactly** the
// `progressiveFaceOff` maths (base strength + chronological and support
// bonuses, higher total wins, a tie is a player win, loser-strength VP, slot-0
// own-strength VP with a left shift, and a bounded cascade), and it reuses
// `evaluateProgressiveEndCondition` unchanged — the deck need not be empty.
//
// Only the *disposal* differs between the two, so these specs compare the
// arithmetic of the two resolutions field by field (never the whole step, which
// gains the per-card destinations in the implementation slice) and assert the
// end-condition evaluation is identical under both mechanics. They are green
// before and after the disposal lands: they are the "cannot drift" gate.

describe('TheRisingRules — instantFaceOff reuses the immediate rules (AC2/AC6)', () => {
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  /** The face-off arithmetic of a step, without the disposal bookkeeping. */
  function arithmetic(counted: ImmediateFaceOffStep) {
    return {
      slotIndex: counted.slotIndex,
      playerId: counted.playerId,
      adversaryId: counted.adversaryId,
      playerStrength: counted.playerStrength,
      adversaryStrength: counted.adversaryStrength,
      playerBonus: counted.playerBonus,
      adversaryBonus: counted.adversaryBonus,
      playerSupport: counted.playerSupport,
      adversarySupport: counted.adversarySupport,
      playerTotal: counted.playerTotal,
      adversaryTotal: counted.adversaryTotal,
      tie: counted.tie,
      winner: counted.winner,
      loser: counted.loser,
      loserCardId: counted.loserCardId,
      playerVp: counted.playerVp,
      adversaryVp: counted.adversaryVp,
      bothCardVp: counted.bothCardVp,
      ownStrengthVp: counted.ownStrengthVp,
      shifted: counted.shifted,
    };
  }

  /** Resolve `fixture` under `mechanic`. */
  function resolveUnder(
    mechanic: 'progressiveFaceOff' | 'instantFaceOff',
    fixture: LoopBoard,
    slotIndex: number,
  ): ImmediateFaceOffResolution {
    setProgressionMechanicOverride(mechanic);
    return resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex });
  }

  it('scores and cascades a contested slot 0 exactly as progressiveFaceOff does', () => {
    // Two contested slots: the slot-0 battle resolves, the shift re-contests
    // slot 0, and the second battle resolves in the same call.
    const fixture = board([
      boardCard('p0', 'player', 0, 3, 1100),
      boardCard('a0', 'adversary', 0, 1, 1200),
      boardCard('p1', 'player', 1, 2, 1000),
      boardCard('a1', 'adversary', 1, 1, 1300),
    ]);

    const progressive = resolveUnder('progressiveFaceOff', fixture, 0);
    const instant = resolveUnder('instantFaceOff', fixture, 0);

    expect(progressive.steps).toHaveLength(2);
    expect(instant.steps.map(arithmetic)).toEqual(progressive.steps.map(arithmetic));
    expect(instant.playerVpGained).toBe(progressive.playerVpGained);
    expect(instant.adversaryVpGained).toBe(progressive.adversaryVpGained);
    expect(instant.cascadeSteps).toBe(progressive.cascadeSteps);
    expect(instant.cascadeTerminated).toBe(true);
    expect(instant.cascadeTerminated).toBe(progressive.cascadeTerminated);
    // The same cards leave the board under both mechanics — only their
    // destination differs (AC3, specified in TheRisingImmediateResolution).
    expect(instant.board.cards).toEqual(progressive.board.cards);
  });

  it('resolves a contested non-zero slot exactly as progressiveFaceOff does (no shift, loser-strength VP)', () => {
    const fixture = board([
      boardCard('p2', 'player', 2, 3, 1100),
      boardCard('a2', 'adversary', 2, 2, 1200),
    ]);

    const progressive = resolveUnder('progressiveFaceOff', fixture, 2);
    const instant = resolveUnder('instantFaceOff', fixture, 2);

    expect(instant.steps).toHaveLength(1);
    expect(instant.steps.map(arithmetic)).toEqual(progressive.steps.map(arithmetic));
    const step = instant.steps[0]!;
    expect(step.winner).toBe('player');
    expect(step.playerVp).toBe(2 * FACE_OFF_VP_PER_STRENGTH);
    expect(step.shifted).toBe(false);
    expect(instant.cascadeSteps).toBe(0);
  });

  it('reuses evaluateProgressiveEndCondition unchanged: last slot + capped, blocked opponent, deck not empty', () => {
    const state = playerOccupiesLastSlot();
    // The end condition never requires an empty deck.
    expect(state.adversaryDeck.length).toBeGreaterThan(0);

    setProgressionMechanicOverride('progressiveFaceOff');
    const progressive = evaluateProgressiveEndCondition(state, END_OPTIONS);
    setProgressionMechanicOverride('instantFaceOff');
    const instant = evaluateProgressiveEndCondition(state, END_OPTIONS);

    // Identical evaluation under both immediate mechanics.
    expect(instant).toEqual(progressive);
    expect(instant.over).toBe(true);
    expect(instant.occupyingSide).toBe('player');
    expect(instant.unableSide).toBe('adversary');
    expect(instant.handAtCap).toBe(true);
    expect(instant.hasLegalPlacement).toBe(false);
    // A tie is still a player win under the unchanged outcome rule (the
    // predicate carries no outcome logic of its own).
    const tied: RisingState = { ...state, playerVp: 4, adversaryVp: 4 };
    const tiedOutcome = evaluateProgressiveEndCondition(tied, END_OPTIONS).outcome;
    expect(tiedOutcome.winner).toBe('player');
    expect(tiedOutcome.tie).toBe(true);
  });
});

// ── Play enumeration (RISE-0MVSRU8FA008O1W4) ─────────────────
//
// A **play** is a non-empty subset of the hand whose cards all land in **one**
// slot (RISE-0MVOHRK1Z008MEN2, card stacking). `enumerateHandPlays` is the
// single source of truth for that space: the placement gate, the adversary
// policy and the multi-card selection UI must all read it rather than
// re-deriving subsets. The hand cap is 5, so the space is bounded at
// `2 ** HAND_CAP - 1` plays per slot and that times `BOARD_SLOT_COUNT` per
// action — the tests pin both to the cap constants so a future cap change
// fails loudly instead of silently exploding the adversary's search.

describe('TheRisingRules — play enumeration (RISE-0MVSRU8FA008O1W4)', () => {
  /** A hand at the confirmed cap — the largest legal candidate space. */
  const fullHand = ['a', 'b', 'c', 'd', 'e'];

  it('enumerates no play for an empty hand', () => {
    expect(enumerateHandPlays([])).toEqual([]);
  });

  it('turns a single-card hand into one one-card play per board slot, in slot order', () => {
    const plays = enumerateHandPlays(['only']);

    expect(plays).toHaveLength(BOARD_SLOT_COUNT);
    expect(plays.map((play) => play.slotIndex)).toEqual(
      Array.from({ length: BOARD_SLOT_COUNT }, (_, slotIndex) => slotIndex),
    );
    for (const play of plays) {
      expect(play.handIndexes).toEqual([0]);
      expect(play.cardIds).toEqual(['only']);
    }
  });

  it('pins the candidate bound against HAND_CAP and BOARD_SLOT_COUNT', () => {
    expect(MAX_PLAYS_PER_SLOT).toBe(2 ** HAND_CAP - 1);
    expect(MAX_PLAY_CANDIDATES).toBe(MAX_PLAYS_PER_SLOT * BOARD_SLOT_COUNT);

    const oneSlot: readonly HandPlay[] = enumerateHandPlays(fullHand, [0]);
    expect(oneSlot).toHaveLength(2 ** HAND_CAP - 1);
    expect(oneSlot.length).toBeLessThanOrEqual(MAX_PLAYS_PER_SLOT);

    const everySlot: readonly HandPlay[] = enumerateHandPlays(fullHand);
    expect(everySlot).toHaveLength((2 ** HAND_CAP - 1) * BOARD_SLOT_COUNT);
    expect(everySlot.length).toBeLessThanOrEqual(MAX_PLAY_CANDIDATES);
  });

  it('orders a slot\'s plays by increasing size, then hand order', () => {
    const plays = enumerateHandPlays(['a', 'b', 'c'], [0]);

    expect(plays.map((play) => play.handIndexes)).toEqual([
      [0],
      [1],
      [2],
      [0, 1],
      [0, 2],
      [1, 2],
      [0, 1, 2],
    ]);
    expect(plays.map((play) => play.cardIds)).toEqual([
      ['a'],
      ['b'],
      ['c'],
      ['a', 'b'],
      ['a', 'c'],
      ['b', 'c'],
      ['a', 'b', 'c'],
    ]);
  });

  it('is deterministic: two enumerations of the same hand are identical', () => {
    expect(enumerateHandPlays(fullHand)).toEqual(enumerateHandPlays(fullHand));
  });

  it('never yields an empty or cross-slot play and keeps each play in hand order', () => {
    const hand = ['a', 'b'];
    const plays = enumerateHandPlays(hand, [1, 3]);

    expect(plays).toHaveLength(2 * (2 ** hand.length - 1));
    expect(plays.map((play) => play.slotIndex)).toEqual([1, 1, 1, 3, 3, 3]);
    for (const play of plays) {
      expect(play.cardIds.length).toBeGreaterThan(0);
      expect(play.handIndexes).toHaveLength(play.cardIds.length);
      // Hand order: positions ascend and the ids follow those positions.
      expect(play.handIndexes).toEqual([...play.handIndexes].sort((left, right) => left - right));
      expect(play.cardIds).toEqual(play.handIndexes.map((position) => hand[position]));
    }
  });

  it('ignores duplicate and out-of-range slot indexes', () => {
    const plays = enumerateHandPlays(['a'], [-1, 0, BOARD_SLOT_COUNT, 0]);

    expect(plays).toEqual([{ slotIndex: 0, handIndexes: [0], cardIds: ['a'] }]);
  });

  it('refuses a hand beyond the hand cap instead of growing the search exponentially', () => {
    const oversized = Array.from({ length: HAND_CAP + 1 }, (_, index) => `card-${index}`);

    expect(() => enumerateHandPlays(oversized)).toThrow(RangeError);
  });
});

// ── Stack-aware board conversion, ordering, bonus and sweep ──
//
// The stack-aware board shape and save (RISE-0MVSRU8Y3001CZGD) converts a
// state board to the flat loop board **per member** (one BoardCard per stack
// member, carrying its stackIndex) and back, and makes the ordering rule, the
// chronological bonus, the clock and the sweep read a stack's **representative**
// death year (max member death year) rather than an arbitrary member's.

describe('TheRisingRules — stack-aware board conversion (RISE-0MVSRU8Y3001CZGD)', () => {
  /** A state whose slot 0 holds a two-member player stack of shipped spirits. */
  function stackedState(): RisingState {
    const base = createInitialState({ drawDeck: [], startingHand: [] });
    return {
      ...base,
      board: base.board.map((slot, index) =>
        index === 0
          ? {
              ...slot,
              player: [
                { spiritId: 'diarmait-mac-murchada', eraId: 'norman-lordship', year: 1110 },
                { spiritId: 'ruaidri-ua-conchobair', eraId: 'norman-lordship', year: 1116 },
              ],
            }
          : slot,
      ),
    };
  }

  it('emits one BoardCard per stack member with its stackIndex, bottom to top', () => {
    const loop = stateBoardToLoopBoard(stackedState());
    const playerCards = loop.cards.filter((card) => card.side === 'player');
    expect(playerCards).toHaveLength(2);
    expect(playerCards.map((card) => card.slotIndex)).toEqual([0, 0]);
    expect(playerCards.map((card) => card.stackIndex)).toEqual([0, 1]);
    expect(playerCards.map((card) => card.cardId)).toEqual([
      'diarmait-mac-murchada',
      'ruaidri-ua-conchobair',
    ]);
  });

  it('round-trips a multi-member stack through loopBoardToStateBoard without losing order', () => {
    const state = stackedState();
    const loop = stateBoardToLoopBoard(state);
    const rebuilt = loopBoardToStateBoard(loop, state.board);
    expect(
      stackMembers(rebuilt, 0, 'player').map((member) =>
        'spiritId' in member ? member.spiritId : '',
      ),
    ).toEqual(['diarmait-mac-murchada', 'ruaidri-ua-conchobair']);
    expect(stackMembers(rebuilt, 1, 'player')).toEqual([]);
  });

  it('skips unknown ids in stateBoardToLoopBoard exactly as today', () => {
    const base = createInitialState({ drawDeck: [], startingHand: [] });
    const unknown = {
      ...base,
      board: base.board.map((slot, index) =>
        index === 0
          ? {
              ...slot,
              player: [
                { spiritId: 'diarmait-mac-murchada', eraId: 'norman-lordship', year: 1110 },
                { spiritId: 'not-a-shipped-spirit', eraId: 'nowhere', year: 900 },
              ],
            }
          : slot,
      ),
    };
    const loop = stateBoardToLoopBoard(unknown);
    expect(loop.cards.filter((card) => card.side === 'player').map((card) => card.cardId)).toEqual([
      'diarmait-mac-murchada',
    ]);
  });
});

describe('TheRisingRules — a stack is one occupant of the fill status (RISE-0MVSRU8Y3001CZGD)', () => {
  it('counts a stack as one occupied slot in boardFillStatus, never as N cards', () => {
    // A single two-member player stack: one occupied slot, so the board stays
    // open — four more slots would still be needed to fill the player side.
    const sparse: LoopBoard = {
      cards: [
        { cardId: 'p0a', side: 'player', slotIndex: 0, stackIndex: 0, strength: 1, deathYear: 1400 },
        { cardId: 'p0b', side: 'player', slotIndex: 0, stackIndex: 1, strength: 1, deathYear: 1450 },
      ],
    };
    expect(boardSideAt(sparse, 'player', 0)).toBe(true);
    expect(boardFillStatus(sparse)).toBe('open');

    // Five occupied player slots, one of them a two-member stack: the side is
    // full with six cards, because fullness is five **slots**.
    const playerFull: LoopBoard = {
      cards: [
        { cardId: 'p0a', side: 'player', slotIndex: 0, stackIndex: 0, strength: 1, deathYear: 1400 },
        { cardId: 'p0b', side: 'player', slotIndex: 0, stackIndex: 1, strength: 1, deathYear: 1450 },
        { cardId: 'p1', side: 'player', slotIndex: 1, stackIndex: 0, strength: 1, deathYear: 1460 },
        { cardId: 'p2', side: 'player', slotIndex: 2, stackIndex: 0, strength: 1, deathYear: 1470 },
        { cardId: 'p3', side: 'player', slotIndex: 3, stackIndex: 0, strength: 1, deathYear: 1480 },
        { cardId: 'p4', side: 'player', slotIndex: 4, stackIndex: 0, strength: 1, deathYear: 1490 },
      ],
    };
    expect(boardFillStatus(playerFull)).toBe('side-full');
  });
});

describe('TheRisingRules — stacks read the representative death year (RISE-0MVSRU8Y3001CZGD)', () => {
  it('findOrderingViolations compares a stack by its latest member death year', () => {
    // TWO_CARD_STACK (members 1452/1470, rep 1470) at slot 1; a candidate at
    // slot 2 dying 1460 is out of order — the representative 1470 binds, not
    // the earlier-dying 1452 member (which alone would admit the card).
    const board = buildStackedBoard([TWO_CARD_STACK]);
    expect(findOrderingViolations(board, 2, 1460)).toEqual([
      { slotIndex: 1, deathYear: 1470, side: 'left' },
    ]);
    // An equal-year candidate is still legal (equal deaths are fine).
    expect(findOrderingViolations(board, 2, 1470)).toEqual([]);
  });

  it('evaluateChronologicalBonus reads the representative year of the centre stack', () => {
    // Centre stack members [1400, 1500] (rep 1500) at slot 1; left 1300, right
    // 1470. The rep sequence 1300 → 1500 → 1470 is not non-decreasing, so no
    // bonus — reading the arbitrary member 1400 would have granted +1.
    const board: LoopBoard = {
      cards: [
        { cardId: 'left', side: 'player', slotIndex: 0, strength: 1, deathYear: 1300, stackIndex: 0 },
        { cardId: 'centre-a', side: 'player', slotIndex: 1, strength: 1, deathYear: 1400, stackIndex: 0 },
        { cardId: 'centre-b', side: 'player', slotIndex: 1, strength: 1, deathYear: 1500, stackIndex: 1 },
        { cardId: 'right', side: 'player', slotIndex: 2, strength: 1, deathYear: 1470, stackIndex: 0 },
      ],
    };
    expect(evaluateChronologicalBonus(board, 'player', 1)).toBe(0);

    // Without the later-dying member the sequence is non-decreasing → +1.
    const single: LoopBoard = {
      cards: [
        { cardId: 'left', side: 'player', slotIndex: 0, strength: 1, deathYear: 1300, stackIndex: 0 },
        { cardId: 'centre', side: 'player', slotIndex: 1, strength: 1, deathYear: 1400, stackIndex: 0 },
        { cardId: 'right', side: 'player', slotIndex: 2, strength: 1, deathYear: 1470, stackIndex: 0 },
      ],
    };
    expect(evaluateChronologicalBonus(single, 'player', 1)).toBe(CHRONOLOGICAL_BONUS);
  });

  it('sweepBoardByClock removes a whole stack when its representative year precedes the clock', () => {
    const board = buildStackedBoard([ONE_CARD_STACK, TWO_CARD_STACK, DEEP_STACK]);
    // RECORD the fixture members so a sweep can be asserted by id.
    const ids = (cards: readonly BoardCard[]): readonly string[] => cards.map((card) => card.cardId);

    // Clock 1460: ONE_CARD (rep 1452) leaves while TWO (rep 1470) and DEEP
    // (rep 1480) stay **whole** — TWO's early-dying 1452 member rides its
    // later stack-mate (a stack is never left half-swept).
    expect(ids(sweepBoardByClock(board, 1460).cards)).toEqual([
      'fixture-two-2a',
      'fixture-two-2b',
      'fixture-deep-1a',
      'fixture-deep-1b',
      'fixture-deep-1c',
    ]);
    // A clock equal to the representative keeps the stack (the card at the
    // clock year stays).
    expect(ids(sweepBoardByClock(board, 1470).cards)).toEqual([
      'fixture-two-2a',
      'fixture-two-2b',
      'fixture-deep-1a',
      'fixture-deep-1b',
      'fixture-deep-1c',
    ]);
    // Past every representative: everything leaves.
    expect(sweepBoardByClock(board, 1481).cards).toEqual([]);
  });
});

// ── Summed stack arithmetic (RISE-0MVSRUDWZ001OST1) ─────────────────────────
//
// A slot holds a **stack** per side. Every resolution path sums the members'
// base strengths, adds **one** chronological `+1` per stack, scores the losing
// stack's summed base strength and removes the losing stack **whole**. The
// worked examples below are the parent epic's fixtures
// (RISE-0MVOHRK1Z008MEN2, AC3); the neighbours that grant a `+1` are synthetic
// cards whose adult windows deliberately do not overlap the champion's, so the
// support bonus is 0 and the example totals are exactly the base sum plus the
// chronological bonus.

/** One synthetic board card at an explicit stack position (`stackIndex`). */
function stackMemberCard(
  cardId: string,
  side: BoardSide,
  slotIndex: number,
  stackIndex: number,
  strength: number,
  deathYear: number,
  birthYear?: number,
): BoardCard {
  return { cardId, side, slotIndex, stackIndex, strength, deathYear, birthYear };
}

describe('TheRisingRules — summed stack resolution (RISE-0MVSRUDWZ001OST1)', () => {
  it('[2,3] vs 3: the stack fights as 5, wins 3 VP and removes the whole losing stack', () => {
    // Both sides occupy the end slot 4, so neither has an adjacent same-side
    // stack: no chronological bonus and no support.
    const resolution = resolveBoardFaceOffs(board([
      stackMemberCard('p-two', 'player', 4, 0, 2, 1450, 1400),
      stackMemberCard('p-three', 'player', 4, 1, 3, 1470, 1420),
      stackMemberCard('a-three', 'adversary', 4, 0, 3, 1460, 1410),
    ]));

    expect(resolution.voidedSlots).toEqual([]);
    const battle = resolution.faceOffs[0];
    expect(battle).toMatchObject({
      slotIndex: 4,
      playerBaseStrength: 5,
      playerStrength: 5,
      adversaryBaseStrength: 3,
      playerBonus: 0,
      adversaryBonus: 0,
      playerTotal: 5,
      adversaryTotal: 3,
      winner: 'player',
      playerVp: 3,
      adversaryVp: 0,
    });
    // Per-side stack membership is on the record, bottom to top.
    expect(battle.playerMembers).toEqual([
      { cardId: 'p-two', strength: 2, deathYear: 1450, stackIndex: 0 },
      { cardId: 'p-three', strength: 3, deathYear: 1470, stackIndex: 1 },
    ]);
    expect(battle.adversaryMembers).toEqual([
      { cardId: 'a-three', strength: 3, deathYear: 1460, stackIndex: 0 },
    ]);
    // The whole losing stack (one card here) leaves; the winner's stack stays.
    expect(resolution.removedCardIds).toEqual(['a-three']);
    expect(resolution.swept.cards.map((card) => card.cardId)).toEqual(['p-two', 'p-three']);
    expect(resolution.playerVpGained).toBe(3);
    expect(resolution.adversaryVpGained).toBe(0);
    // The winning **stack's representative** year feeds the death-date clock.
    expect(resolution.winningDeathYears).toEqual([1470]);
  });

  it('[2,2] + bonus vs [3] + bonus: one +1 per stack, summed loser strength scores 3 VP', () => {
    // Slot 1 holds the two-member player stack (TWO_CARD_STACK: 2 + 2, rep
    // 1470) against a strength-3 adversary. The neighbours on slots 0 and 2 are
    // in death-date order (so each side earns its single +1) but their adult
    // windows do not overlap the champion's, so support stays 0 and the example
    // totals are exactly `sum + 1` on both sides. Slots 0 and 2 tie, so the
    // whole resolution scores the example's 3 VP.
    const playerStack = TWO_CARD_STACK.members.map((member, stackIndex) =>
      stackMemberCard(
        member.cardId, 'player', TWO_CARD_STACK.slotIndex, stackIndex,
        member.strength, member.deathYear, member.birthYear,
      ),
    );
    const resolution = resolveBoardFaceOffs(board([
      // Player: left dies earlier, right dies later — non-decreasing order.
      stackMemberCard('p-left', 'player', 0, 0, 1, 1433, 1380),
      ...playerStack,
      stackMemberCard('p-right', 'player', 2, 0, 1, 1500, 1460),
      // Adversary: the same shape on its own side, so it earns +1 too.
      stackMemberCard('a-left', 'adversary', 0, 0, 1, 1430, 1380),
      stackMemberCard('a-centre', 'adversary', 1, 0, 3, 1450, 1420),
      stackMemberCard('a-right', 'adversary', 2, 0, 1, 1480, 1440),
    ]));

    const battle = resolution.faceOffs.find((candidate) => candidate.slotIndex === 1)!;
    expect(battle.playerBaseStrength).toBe(4);
    expect(battle.adversaryBaseStrength).toBe(3);
    expect(battle.playerBonus).toBe(1); // one +1 for the whole stack
    expect(battle.adversaryBonus).toBe(1);
    expect(battle.playerSupport.bonus).toBe(0);
    expect(battle.adversarySupport.bonus).toBe(0);
    expect(battle.playerTotal).toBe(5);
    expect(battle.adversaryTotal).toBe(4);
    expect(battle.winner).toBe('player');
    // The winner scores the **losing stack's summed base strength**.
    expect(battle.playerVp).toBe(3);
    // The neighbouring slots tie on the same shape, and a tie is a player win
    // that scores nothing — so the example's 3 VP is the whole award.
    for (const slotIndex of [0, 2]) {
      const tied = resolution.faceOffs.find((candidate) => candidate.slotIndex === slotIndex)!;
      expect(tied.tie).toBe(true);
      expect(tied.winner).toBe('player');
      expect(tied.playerVp).toBe(0);
      expect(tied.adversaryVp).toBe(0);
    }
    expect(resolution.playerVpGained).toBe(3);
    expect(resolution.adversaryVpGained).toBe(0);
    // The winning stack contributes its **representative** year — 1470, the
    // latest member death year of the 1452/1470 pair — to the death-date clock.
    expect(resolution.winningDeathYears).toEqual([1433, 1470, 1500]);
  });

  it('the losing stack leaves whole — every member card, and nothing else', () => {
    // A deep player stack (1 + 1 + 1) loses to a strength-3 adversary: all
    // three player cards leave together.
    const resolution = resolveBoardFaceOffs(board([
      stackMemberCard('deep-a', 'player', 2, 0, 1, 1452, 1400),
      stackMemberCard('deep-b', 'player', 2, 1, 1, 1470, 1410),
      stackMemberCard('deep-c', 'player', 2, 2, 1, 1480, 1420),
      stackMemberCard('a-strong', 'adversary', 2, 0, 5, 1460, 1410),
    ]));

    const battle = resolution.faceOffs[0];
    expect(battle.playerTotal).toBe(3);
    expect(battle.adversaryTotal).toBe(5);
    expect(battle.winner).toBe('adversary');
    expect(resolution.removedCardIds).toEqual(['deep-a', 'deep-b', 'deep-c']);
    expect(resolution.swept.cards.map((card) => card.cardId)).toEqual(['a-strong']);
    expect(resolution.adversaryVpGained).toBe(3);
  });

  it('voids a slot when any cross-stack member pair could not coexist', () => {
    // The adversary's second member (born 1600) could never have met the
    // player's stack, so the widened guard voids the slot although the first
    // adversary member coexists.
    const resolution = resolveBoardFaceOffs(board([
      stackMemberCard('p-a', 'player', 1, 0, 2, 1452, 1400),
      stackMemberCard('p-b', 'player', 1, 1, 2, 1470, 1416),
      stackMemberCard('a-near', 'adversary', 1, 0, 1, 1455, 1420),
      stackMemberCard('a-far', 'adversary', 1, 1, 3, 1650, 1600),
    ]));

    expect(resolution.voidedSlots).toEqual([1]);
    expect(resolution.faceOffs).toEqual([]);
    expect(resolution.removedCardIds).toEqual([]);
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.adversaryVpGained).toBe(0);
    expect(resolution.winningDeathYears).toEqual([]);
    expect(resolution.swept.cards).toHaveLength(4);
  });

  it('keeps legacy cards without a birth year contestable across stacks', () => {
    const resolution = resolveBoardFaceOffs(board([
      stackMemberCard('p-a', 'player', 1, 0, 2, 1452),
      stackMemberCard('p-b', 'player', 1, 1, 1, 1470),
      stackMemberCard('a-a', 'adversary', 1, 0, 2, 1455),
    ]));

    expect(resolution.voidedSlots).toEqual([]);
    expect(resolution.faceOffs).toHaveLength(1);
    expect(resolution.faceOffs[0]).toMatchObject({
      playerBaseStrength: 3,
      adversaryBaseStrength: 2,
      winner: 'player',
      playerVp: 2,
    });
  });

  it('reads a single-card stack exactly as before stacking existed', () => {
    // Regression pin: for one-member stacks the summed arithmetic equals the
    // historical per-card arithmetic (base + one bonus, loser's base in VP).
    const resolution = resolveBoardFaceOffs(bonuslessFullBoard());
    for (const battle of resolution.faceOffs) {
      expect(battle.playerMembers).toHaveLength(1);
      expect(battle.adversaryMembers).toHaveLength(1);
      expect(battle.playerBaseStrength).toBe(2);
      expect(battle.adversaryBaseStrength).toBe(3);
      expect(battle.playerStrength).toBe(2);
      expect(battle.adversaryStrength).toBe(3);
      expect(battle.playerVp).toBe(0);
      expect(battle.adversaryVp).toBe(2);
    }
  });
});

describe('TheRisingRules — fill-triggered summed stack arithmetic (RISE-0MVSRUDWZ001OST1)', () => {
  it('[2,2] unopposed: auto-wins its summed base strength (4 VP) and the stack stays in play', () => {
    const resolution = resolveFillTriggeredBoard(buildStackedBoard([TWO_CARD_STACK]));

    const outcome = resolution.slots.find((slot) => slot.slotIndex === TWO_CARD_STACK.slotIndex)!;
    expect(outcome.contested).toBe(false);
    expect(outcome.winner).toBe('player');
    expect(outcome.playerBaseStrength).toBe(4);
    expect(outcome.playerMembers.map((member) => member.cardId)).toEqual([
      'fixture-two-2a',
      'fixture-two-2b',
    ]);
    expect(outcome.adversaryMembers).toEqual([]);
    expect(outcome.adversaryBaseStrength).toBe(0);
    expect(outcome.playerVp).toBe(4);
    expect(outcome.winningDeathYear).toBe(TWO_CARD_STACK.expectedRepresentativeDeathYear);
    expect(resolution.playerVpGained).toBe(4);
    expect(resolution.removedCardIds).toEqual([]);
    // The auto-winning stack stays in play, whole.
    expect(resolution.swept.cards.map((card) => card.cardId)).toEqual([
      'fixture-two-2a',
      'fixture-two-2b',
    ]);
  });

  it('[1,1,1] vs [3] + bonus: 3 vs 4, the adversary scores the summed 3 VP and all three player cards leave', () => {
    const resolution = resolveFillTriggeredBoard(board([
      ...DEEP_STACK.members.map((member, stackIndex) =>
        stackMemberCard(
          member.cardId, 'player', DEEP_STACK.slotIndex, stackIndex,
          member.strength, member.deathYear, member.birthYear,
        ),
      ),
      stackMemberCard('a-centre', 'adversary', 2, 0, 3, 1470, 1420),
      // The adversary's in-order but non-overlapping neighbours grant its +1.
      stackMemberCard('a-left', 'adversary', 1, 0, 1, 1430, 1380),
      stackMemberCard('a-right', 'adversary', 3, 0, 1, 1500, 1460),
    ]));

    const battle = resolution.slots.find((slot) => slot.slotIndex === 2)!;
    expect(battle.contested).toBe(true);
    expect(battle.playerBaseStrength).toBe(3);
    expect(battle.playerTotal).toBe(3);
    expect(battle.adversaryTotal).toBe(4);
    expect(battle.winner).toBe('adversary');
    expect(battle.adversaryVp).toBe(3);
    expect(battle.playerVp).toBe(0);
    // The losing stack's representative (latest death year) names the loser.
    expect(battle.loserCardId).toBe('fixture-deep-1c');
    expect(resolution.removedCardIds).toEqual([
      'fixture-deep-1a',
      'fixture-deep-1b',
      'fixture-deep-1c',
    ]);
    // The two unopposed adversary neighbours also auto-win 1 VP each, so the
    // board total is 3 (the battle) + 1 + 1.
    expect(resolution.adversaryVpGained).toBe(5);
  });
});

describe('TheRisingRules — immediate resolution of stacked slots (RISE-0MVSRUDWZ001OST1)', () => {
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  /** A slot-2 contest the player wins 5 vs 3, with no neighbours (no bonus or support). */
  function stackedImmediateBoard(): LoopBoard {
    return board([
      stackMemberCard('p-two', 'player', 2, 0, 2, 1450, 1400),
      stackMemberCard('p-three', 'player', 2, 1, 3, 1470, 1420),
      stackMemberCard('a-three', 'adversary', 2, 0, 3, 1460, 1410),
    ]);
  }

  it('records the summed totals and membership, and removes the whole losing stack', () => {
    const resolution = resolveImmediateFaceOffs(stackedImmediateBoard(), {
      side: 'player',
      slotIndex: 2,
    });

    expect(resolution.steps).toHaveLength(1);
    expect(resolution.steps[0]).toMatchObject({
      slotIndex: 2,
      playerStrength: 5,
      adversaryStrength: 3,
      playerBaseStrength: 5,
      adversaryBaseStrength: 3,
      playerTotal: 5,
      adversaryTotal: 3,
      winner: 'player',
      playerVp: 3,
      bothCardVp: false,
      shifted: false,
    });
    expect(resolution.steps[0].playerMembers.map((member) => member.cardId)).toEqual([
      'p-two',
      'p-three',
    ]);
    expect(resolution.steps[0].removedCardIds).toEqual(['a-three']);
    expect(resolution.board.cards.map((card) => card.cardId)).toEqual(['p-two', 'p-three']);
    expect(resolution.playerVpGained).toBe(3);
  });

  it('under instantFaceOff disposes of every member of both stacks, per card', () => {
    setProgressionMechanicOverride('instantFaceOff');
    const resolution = resolveImmediateFaceOffs(stackedImmediateBoard(), {
      side: 'player',
      slotIndex: 2,
    });

    const step = resolution.steps[0];
    expect(step.disposals).toEqual([
      { cardId: 'p-two', side: 'player', destination: 'deck' },
      { cardId: 'p-three', side: 'player', destination: 'deck' },
      { cardId: 'a-three', side: 'adversary', destination: 'discard' },
    ]);
    expect(step.removedCardIds).toEqual(['p-two', 'p-three', 'a-three']);
    expect(resolution.board.cards).toEqual([]);
  });

  it('a slot-0 stacked resolution scores both summed base strengths and removes both stacks whole', () => {
    const resolution = resolveImmediateFaceOffs(board([
      stackMemberCard('p-a', 'player', 0, 0, 2, 1450, 1400),
      stackMemberCard('p-b', 'player', 0, 1, 2, 1470, 1416),
      stackMemberCard('a-a', 'adversary', 0, 0, 3, 1460, 1410),
      // A survivor on a later slot, to pin the conveyor shift.
      stackMemberCard('survivor', 'player', 3, 0, 1, 1600, 1560),
    ]), { side: 'player', slotIndex: 0 });

    const step = resolution.steps[0];
    expect(step).toMatchObject({
      slotIndex: 0,
      playerTotal: 4,
      adversaryTotal: 3,
      winner: 'player',
      bothCardVp: true,
      ownStrengthVp: 4, // the winner's summed base strength
      playerVp: 7, // the losing stack's 3 + its own 4
      shifted: true,
    });
    expect(step.removedCardIds).toEqual(['p-a', 'p-b', 'a-a']);
    expect(resolution.board.cards).toEqual([
      { cardId: 'survivor', side: 'player', slotIndex: 2, stackIndex: 0, strength: 1, deathYear: 1600, birthYear: 1560 },
    ]);
  });
});

// ── A play is one atomic action into one slot (RISE-0MVSRU9I8005A4PU) ────────
//
// A **play** is a one-card placement or a set of hand cards laid **together
// into the same slot**. The gate validates the play as a whole — every card in
// hand, none already on the board, every card coexisting with every existing
// stack member, every other card of the play and the opposing card, and the
// resulting stack's representative year keeping the timeline in order — so a
// failure places nothing. Rejections name the offending card.

/** A synthetic spirit with exact birth/death years (adult windows differ). */
function playFigure(id: string, birth: number, death: number): Spirit {
  return {
    ...spirit(id, 'era-1', birth),
    dateRange: { from: birth, to: death, label: `${birth}–${death}` },
  };
}

// Adult windows are `[birth + 18, min(birth + 70, death)]`.
const S1 = playFigure('s1', 1400, 1440); // window 1418–1440, death 1440
const S2 = playFigure('s2', 1410, 1470); // window 1428–1470, death 1470
const S3 = playFigure('s3', 1420, 1500); // window 1438–1490, death 1500
const S4 = playFigure('s4', 1415, 1480); // window 1433–1480, death 1480
const EDGE = playFigure('edge', 1390, 1430); // window 1408–1430 — overlaps S1 only
const BOUNDARY = playFigure('boundary', 1422, 1462); // window 1440–1462 — touches S1 at 1440
const PAST_BOUNDARY = playFigure('past-boundary', 1423, 1463); // window 1441–1463 — one year too late
const FAR = playFigure('far', 1600, 1640); // window 1618–1640 — overlaps none
const LATE_NEIGHBOUR = playFigure('late-neighbour', 1450, 1490); // window 1468–1490, death 1490
const STACK_BREAKER = playFigure('stack-breaker', 1420, 1550); // window 1438–1490, death 1550
const EARLIER = playFigure('earlier', 1400, 1435); // window 1418–1435, death 1435
const FURTHER = playFigure('further', 1425, 1520); // window 1443–1495, death 1520
const MID = playFigure('mid', 1440, 1510); // window 1458–1510, death 1510

const PLAY_ROSTER: Roster = {
  eras: [ERA_1],
  spirits: [
    S1,
    S2,
    S3,
    S4,
    EDGE,
    BOUNDARY,
    PAST_BOUNDARY,
    FAR,
    LATE_NEIGHBOUR,
    STACK_BREAKER,
    EARLIER,
    FURTHER,
    MID,
  ],
};

/** A state with the player's own stacks placed at named slots. */
function stackedPlayState(
  stacks: Readonly<Record<number, readonly Spirit[]>>,
  hand: readonly string[],
): RisingState {
  const base = createInitialState({
    roster: PLAY_ROSTER,
    drawDeck: [],
    startingHand: [...hand],
  });
  const board = base.board.map((slot, index) => {
    const cards = stacks[index];
    return cards
      ? {
          ...slot,
          player: cards.map((card) => ({
            spiritId: card.id,
            eraId: card.eraId,
            year: card.dateRange.from,
          })),
        }
      : slot;
  });
  return { ...base, board, phase: 'place' };
}

/** A state on the shipped roster with named player/adversary cards per slot. */
function shippedPlayState(
  hand: readonly string[],
  slots: Readonly<Record<number, { player?: string; adversary?: string }>>,
): RisingState {
  const base = createInitialState({ drawDeck: [], startingHand: [...hand] });
  const board = base.board.map((slot, index) => {
    const spec = slots[index];
    if (!spec) {
      return slot;
    }
    const player = spec.player
      ? (() => {
          const figure = shippedSpirit(spec.player);
          return [{ spiritId: figure.id, eraId: figure.eraId, year: figure.dateRange.from }];
        })()
      : slot.player;
    const adversary = spec.adversary
      ? (() => {
          const figure = shippedAdversary(spec.adversary);
          return [{ adversaryId: figure.id, eraId: figure.eraId }];
        })()
      : slot.adversary;
    return { ...slot, player, adversary };
  });
  return { ...base, board, phase: 'place' };
}

describe('TheRisingRules — one play, one slot, one atomic action (RISE-0MVSRU9I8005A4PU)', () => {
  it('treats a single card as a one-element play, so callers need not branch', () => {
    const scenarios: ReadonlyArray<{
      readonly name: string;
      readonly state: RisingState;
      readonly card: Spirit | string;
      readonly slotIndex: number;
      readonly roster: Roster;
    }> = [
      {
        name: 'a legal opening placement',
        state: playState(['a']),
        card: A,
        slotIndex: 0,
        roster: ROSTER,
      },
      {
        name: 'an out-of-order opening placement',
        state: placedState([{ slot: 0, spirit: D }], [A.id]),
        card: A,
        slotIndex: 1,
        roster: ROSTER,
      },
      {
        name: 'a non-coexisting contest',
        state: stateWithAdversaryAt(0, 'adv-a', { hand: [B.id] }),
        card: B,
        slotIndex: 0,
        roster: ROSTER,
      },
      {
        name: 'a card not in hand',
        state: playState(['a']),
        card: B,
        slotIndex: 0,
        roster: ROSTER,
      },
      {
        name: 'an unknown spirit id',
        state: playState(['a']),
        card: 'unknown',
        slotIndex: 0,
        roster: ROSTER,
      },
      {
        name: 'an off-board slot',
        state: playState(['a']),
        card: A,
        slotIndex: -1,
        roster: ROSTER,
      },
      {
        name: 'a card already on the board',
        state: stateWithPlayerAt(0, { hand: ['a'] }),
        card: A,
        slotIndex: 2,
        roster: ROSTER,
      },
    ];
    for (const scenario of scenarios) {
      expect(
        canPlaceFromHand(scenario.state, scenario.card, scenario.slotIndex, scenario.roster),
        scenario.name,
      ).toEqual(
        canPlaceFromHand(
          scenario.state,
          [scenario.card],
          scenario.slotIndex,
          scenario.roster,
        ),
      );
    }
  });

  it('lays several contemporary hand cards into one empty slot as one legal play', () => {
    const state = stackedPlayState({}, [S2.id, S4.id]);
    expect(canPlaceFromHand(state, [S2, S4], 0, PLAY_ROSTER).legal).toBe(true);
    // Each card is legal on its own too, so the batch is not smuggling a
    // second action in: the gate is not stricter for a play than for a card.
    expect(canPlaceFromHand(state, [S2], 0, PLAY_ROSTER).legal).toBe(true);
    expect(canPlaceFromHand(state, [S4], 0, PLAY_ROSTER).legal).toBe(true);
  });

  it('requires every card of a play to coexist with every other card of the play', () => {
    const state = stackedPlayState({}, [S1.id, FAR.id]);
    const result = canPlaceFromHand(state, [S1, FAR], 0, PLAY_ROSTER);
    expect(result.legal).toBe(false);
    const reason = rejectionReason(result);
    expect(reason).toContain(S1.name);
    expect(reason).toContain(FAR.name);
    expect(reason).toContain('cannot share a stack');
    // The first card alone would have been legal: the whole play is refused
    // because of the card that cannot join, which the copy names.
    expect(canPlaceFromHand(state, [S1], 0, PLAY_ROSTER).legal).toBe(true);
  });

  it('requires every card of a play to coexist with every member of an existing own stack', () => {
    const state = stackedPlayState({ 2: [S1, S3] }, [S2.id, EDGE.id]);
    // S2 overlaps both members, EDGE overlaps S1 (1418–1430) but not S3
    // (1438–1490), so the whole play is refused and the copy names EDGE.
    const result = canPlaceFromHand(state, [S2, EDGE], 2, PLAY_ROSTER);
    expect(result.legal).toBe(false);
    const reason = rejectionReason(result);
    expect(reason).toContain(EDGE.name);
    expect(reason).toContain(S3.name);
    expect(reason).toContain('cannot share a stack');
    // Dropping EDGE makes the same play legal, so the rejection is attributable
    // to the offending card rather than to the stack or the slot.
    expect(canPlaceFromHand(state, [S2], 2, PLAY_ROSTER).legal).toBe(true);
  });

  it('counts a shared adult-window boundary year as an overlap, and one year later as none', () => {
    const state = stackedPlayState({ 0: [S1] }, [BOUNDARY.id, PAST_BOUNDARY.id]);
    // BOUNDARY's window (1440–1462) starts on S1's last adult year (1440).
    expect(canPlaceFromHand(state, [BOUNDARY], 0, PLAY_ROSTER).legal).toBe(true);
    const result = canPlaceFromHand(state, [PAST_BOUNDARY], 0, PLAY_ROSTER);
    expect(result.legal).toBe(false);
    const reason = rejectionReason(result);
    expect(reason).toContain(PAST_BOUNDARY.name);
    expect(reason).toContain(S1.name);
  });

  it('checks the order once on the final stack, so a batch cannot sneak a card past the rule', () => {
    // S1 (rep 1440) sits in slot 1; LATE_NEIGHBOUR (d. 1490) in slot 2.
    const state = stackedPlayState({ 1: [S1], 2: [LATE_NEIGHBOUR] }, [
      S2.id,
      S4.id,
      STACK_BREAKER.id,
    ]);
    // S2 (d. 1470) and S4 (d. 1480) stay at or below the right neighbour.
    expect(canPlaceFromHand(state, [S2], 1, PLAY_ROSTER).legal).toBe(true);
    expect(canPlaceFromHand(state, [S2, S4], 1, PLAY_ROSTER).legal).toBe(true);
    // STACK_BREAKER dies 1550, so the batch's representative year (1550) would
    // pass the right-hand neighbour; the copy names it and the neighbour.
    const batch = canPlaceFromHand(state, [S2, STACK_BREAKER], 1, PLAY_ROSTER);
    expect(batch.legal).toBe(false);
    const reason = rejectionReason(batch);
    expect(reason).toContain(STACK_BREAKER.name);
    expect(reason).toContain('slot 2');
    expect(reason).toContain('1490');
    // The same card alone is refused for the same reason: a batch cannot buy
    // an out-of-order card a place it could not take on its own.
    expect(canPlaceFromHand(state, [STACK_BREAKER], 1, PLAY_ROSTER)).toEqual(batch);
  });

  it('accepts an earlier-dying card added to a stack, leaving the occupants in place', () => {
    const state = stackedPlayState({ 1: [S1], 2: [LATE_NEIGHBOUR] }, [EARLIER.id]);
    const before = structuredClone(state);
    expect(canPlaceFromHand(state, [EARLIER], 1, PLAY_ROSTER).legal).toBe(true);
    // The gate is a predicate: it never mutates or re-sorts the board.
    expect(state).toEqual(before);
  });

  it('does not attribute an existing stack\'s own ordering violations to the play', () => {
    // A legal contest may leave the row non-monotonic: S3 (d. 1500) in slot 1
    // already passes LATE_NEIGHBOUR (d. 1490) in slot 2.
    const state = stackedPlayState({ 1: [S3], 2: [LATE_NEIGHBOUR] }, [FURTHER.id, MID.id]);
    // FURTHER (d. 1520) overlaps S3 and keeps the *same* violation, so it is
    // not blamed for an order the stack already had.
    expect(canPlaceFromHand(state, [FURTHER], 1, PLAY_ROSTER).legal).toBe(true);
    // Give the play a **new** right-hand neighbour it would pass (MID, d. 1510)
    // and the same card is refused, naming that neighbour.
    const withMid = stackedPlayState(
      { 1: [S3], 2: [LATE_NEIGHBOUR], 3: [MID] },
      [FURTHER.id],
    );
    const result = canPlaceFromHand(withMid, [FURTHER], 1, PLAY_ROSTER);
    expect(result.legal).toBe(false);
    const reason = rejectionReason(result);
    expect(reason).toContain(FURTHER.name);
    expect(reason).toContain('slot 3');
    expect(reason).toContain('1510');
  });

  it('gates a contested slot by coexistence alone, and the whole play must satisfy the contest', () => {
    // Anna Parnell (d. 1911) sits left of Carson's slot 1, so a play there
    // leaves the combined row non-monotonic — legal, because a contest is
    // gated by coexistence only.
    const state = shippedPlayState([DAVITT, 'maud-gonne'], {
      0: { player: ANNA },
      1: { adversary: CARSON },
    });
    expect(canPlaceFromHand(state, [DAVITT, 'maud-gonne'], 1).legal).toBe(true);
    expect(canPlaceFromHand(state, [DAVITT], 1).legal).toBe(true);

    // Davitt (1864–1906) and Meagher (1841–1867) overlap each other, but
    // Meagher died before Carson (1872–1916) was an adult, so the play cannot
    // contest the slot — the shipped contest copy names the offending card.
    const disjoint = shippedPlayState([DAVITT, 'thomas-francis-meagher'], {
      0: { player: ANNA },
      1: { adversary: CARSON },
    });
    const result = canPlaceFromHand(disjoint, [DAVITT, 'thomas-francis-meagher'], 1);
    expect(result.legal).toBe(false);
    const reason = rejectionReason(result);
    expect(reason).toContain('Thomas Francis Meagher');
    expect(reason).toContain('Edward Carson, Baron Carson');
    expect(reason).toContain('could not have been alive at the same time');
    expect(reason).toContain('cannot be contested');
    // The other card alone is legal, so the refusal belongs to Meagher.
    expect(canPlaceFromHand(disjoint, [DAVITT], 1).legal).toBe(true);
  });

  it('requires a play into a contested own stack to coexist with the members and the opponent', () => {
    // Both sides hold slot 1: Anna (window 1870–1911) and Carson (1872–1916).
    const state = shippedPlayState([DAVITT, 'james-butler-ormond'], {
      1: { player: ANNA, adversary: CARSON },
    });
    // Davitt (1864–1906) coexists with both, so extending the stack is legal.
    expect(canPlaceFromHand(state, [DAVITT], 1).legal).toBe(true);
    // The 3rd Earl of Ormond (1377–1405) fails against the own member first.
    const result = canPlaceFromHand(state, ['james-butler-ormond'], 1);
    expect(result.legal).toBe(false);
    const reason = rejectionReason(result);
    expect(reason).toContain('James Butler, 3rd Earl of Ormond');
    expect(reason).toContain('Anna Parnell');
    expect(reason).toContain('cannot share a stack');
  });

  it('rejects an empty play, a repeated card, a card not in hand and a card already placed', () => {
    // The already-placed card is also in hand here, so the play reaches the
    // board check instead of stopping at the hand check (the same shape the
    // single-card "already on the board" pin uses).
    const state = stackedPlayState({ 4: [S1] }, [S2.id, S3.id, S1.id]);
    expect(rejectionReason(canPlaceFromHand(state, [], 0, PLAY_ROSTER))).toMatch(
      /at least one card/,
    );
    expect(rejectionReason(canPlaceFromHand(state, [S2, S2], 0, PLAY_ROSTER))).toMatch(
      /more than once/,
    );
    expect(rejectionReason(canPlaceFromHand(state, [S2, S4], 0, PLAY_ROSTER))).toMatch(
      /not in hand/,
    );
    expect(rejectionReason(canPlaceFromHand(state, [S2, S1], 0, PLAY_ROSTER))).toMatch(
      /already on the board/,
    );
  });

  it('leaves the board and hand untouched when a play is refused', () => {
    const state = stackedPlayState({ 2: [S1, S3] }, [S2.id, EDGE.id]);
    const before = structuredClone(state);
    const result = canPlaceFromHand(state, [S2, EDGE], 2, PLAY_ROSTER);
    expect(result.legal).toBe(false);
    expect(state).toEqual(before);
  });
});
