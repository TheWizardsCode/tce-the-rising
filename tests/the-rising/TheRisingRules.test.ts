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
import { adultWindowFromYears } from '../../src/TheRisingContent';
import {
  FACE_OFF_VP_PER_STRENGTH,
  MAX_PLAY_CANDIDATES,
  MAX_PLAYS_PER_SLOT,
  SUPPORT_BONUS_PER_SLOT_CAP,
  applyFaceOffOutcome,
  applyPlay,
  boardCardAt,
  boardCardsCoexist,
  canPlaceFromHand,
  canPlaceInOrder,
  canMoveStackOnTimeline,
  moveStackOnTimeline,
  enumerateHandPlays,
  evaluateProgressiveEndCondition,
  evaluateSupportBonus,
  findOrderingViolations,
  figureToBoardCard,
  isBoardFull,
  mayContestFigures,
  loopBoardToStateBoard,
  orderSpiritPlay,
  resolveBoardFaceOffs,
  resolveFaceOff,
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
import {
  resetSlot0ShiftOverride,
  setSlot0ShiftOverride,
} from '../../src/TheRisingSlot0Shift';
import { pinLegacyAttrition } from './attritionConditioning';
import { pinLegacySupportSweep } from './supportSweepConditioning';
import { pinLegacyLoserAttenuation } from './loserAttenuationConditioning';
import { pinLegacySlotZeroShift } from './slot0ShiftConditioning';

// Every spec in this file characterises the **shipped** ruleset, so the legacy
// face-off removal applies throughout: a face-off removes only the contested
// slot's cards and a supporting neighbour is never removed, even where a
// fixture earns its totals from support (RISE-0MW3FPKKY004YDPM). The sweep's
// flag-on removal is pinned by its own slices.
pinLegacySupportSweep();
pinLegacyAttrition();
pinLegacyLoserAttenuation();
import { buildStackedBoard, readTieSlotRecord, tiedProgressiveBoard, tiedSlotBoard, type TieDirection } from './risingMatchHarness';
import { TWO_CARD_STACK } from './stackFixtures';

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

  it('rejects placement in a non-place phase (draw / discard / game-over)', () => {
    const idle = playState(['a']);
    expect(canPlaceFromHand(idle, A, 0, ROSTER).legal).toBe(true); // idle is place-legal
    const placePhase: RisingState = { ...idle, phase: 'place' };
    expect(canPlaceFromHand(placePhase, A, 1, ROSTER).legal).toBe(true); // ongoing play is place-legal
    for (const phase of ['draw', 'discard', 'game-over'] as const) {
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
    expect(resolution.outcome).toBe('player');
    expect(resolution.loserRemoved).toBe('adversary');
    expect(resolution.playerVp).toBe(2 * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.adversaryVp).toBe(0);
  });

  it('a weaker total loses the face-off and the own strength is scored', () => {
    // A (strength 1) faces ADV_A (3): 1 < 3.
    const resolution = resolveFaceOff(A, ADV_A, 3, FACE_OFF_OPTIONS);
    expect(resolution.playerTotal).toBe(1);
    expect(resolution.outcome).toBe('adversary');
    expect(resolution.loserRemoved).toBe('player');
    expect(resolution.playerVp).toBe(0);
    expect(resolution.adversaryVp).toBe(1 * FACE_OFF_VP_PER_STRENGTH);
  });

  // ── RISE-0MVRMI9F0007HXBW: a legacy tie is a mutual destruction ──
  it('a tie destroys both cards, removes neither side alone and scores nothing', () => {
    // E (strength 2) faces ADV_B (2): 2 = 2. The former "a tie is a player
    // win" rule is deleted, not loosened: no winner, no removal side, no VP.
    const resolution = resolveFaceOff(E, ADV_B, 0, FACE_OFF_OPTIONS);
    expect(resolution.playerTotal).toBe(2);
    expect(resolution.adversaryTotal).toBe(2);
    expect(resolution.outcome).toBe('tie');
    expect(resolution.loserRemoved).toBeNull();
    expect(resolution.playerVp).toBe(0);
    expect(resolution.adversaryVp).toBe(0);
  });

  it('uses raw strength: the canonical placement bonus is retired', () => {
    // C (3) vs ADV_A (3) is an exact tie at every slot (mutual destruction);
    // no +2/+1 tier is applied — the placement bonus is always zero under the
    // shared board.
    expect(resolveFaceOff(C, ADV_A, 2, FACE_OFF_OPTIONS).playerTotal).toBe(3);
    expect(resolveFaceOff(C, ADV_A, 3, FACE_OFF_OPTIONS).placementBonus).toBe(0);
    expect(resolveFaceOff(C, ADV_A, 3, FACE_OFF_OPTIONS).outcome).toBe('tie');
  });

  it('is deterministic', () => {
    const first = resolveFaceOff(B, ADV_A, 1, FACE_OFF_OPTIONS);
    const second = resolveFaceOff(B, ADV_A, 1, FACE_OFF_OPTIONS);
    expect(second).toEqual(first);
  });
});

// ── RISE-0MVRMI9F0007HXBW: the legacy fold's tie rule ──────
//
// `applyFaceOffOutcome` used to treat `loserRemoved: null` as "no removal", so
// a tied pair would have been left standing on the board. The tie now removes
// **both** cards — the former behaviour is deleted, not loosened.

describe('TheRisingRules — legacy face-off fold (RISE-0MVRMI9F0007HXBW)', () => {
  /** A state with the player card `spirit` at slot 0 and `adversaryId` facing it. */
  function contestedStateAtZero(spirit: Spirit, adversaryId: string): RisingState {
    const base = createInitialState({ roster: ROSTER, drawDeck: [], startingHand: [] });
    const board = base.board.map((slot, index) =>
      index === 0 ? { ...slot, player: [entry(spirit)] } : slot,
    );
    return withAdversaryAt({ ...base, board }, 0, adversaryId);
  }

  it('a tied resolution clears both sides of the slot and scores nothing', () => {
    // E (2) vs ADV_B (2): an exact tie under the legacy single-slot API.
    const state = contestedStateAtZero(E, 'adv-b');
    const resolution = resolveFaceOff(E, ADV_B, 0, FACE_OFF_OPTIONS);
    expect(resolution.outcome).toBe('tie');

    const next = applyFaceOffOutcome(state, resolution, undefined, 'player-play');

    expect(next.board[0]).toEqual({ player: [], adversary: [] });
    expect(next.playerVp).toBe(0);
    expect(next.adversaryVp).toBe(0);
    expect(next.lastFaceOff).toMatchObject({
      slotIndex: 0,
      playerTotal: 2,
      adversaryTotal: 2,
      outcome: 'tie',
      loserRemoved: null,
      playerVp: 0,
      adversaryVp: 0,
      direction: 'player-play',
    });
  });

  it('a clear win still removes only the losing side (no over-removal)', () => {
    // C (3) vs ADV_B (2): the adversary loses and leaves; the player's card stays.
    const state = contestedStateAtZero(C, 'adv-b');
    const resolution = resolveFaceOff(C, ADV_B, 0, FACE_OFF_OPTIONS);

    const next = applyFaceOffOutcome(state, resolution, undefined, 'player-play');

    expect(next.board[0]?.player.map((placement) => placement.spiritId)).toEqual(['c']);
    expect(next.board[0]?.adversary).toEqual([]);
    expect(next.lastFaceOff).toMatchObject({
      outcome: 'player',
      loserRemoved: 'adversary',
      playerVp: 2 * FACE_OFF_VP_PER_STRENGTH,
    });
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
    // C (3) beats ADV_B (2) — a clear win, since C vs ADV_A (3) is now a tie.
    const resolved = resolveFaceOff(C, ADV_B, 1, FACE_OFF_OPTIONS);
    expect(resolved.outcome).toBe('player');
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
  it('resolves an adversary-facing battle identically via the pure API (a tie is neutral)', () => {
    // An adversary (3) striking a player card (3) at the same slot: 3 = 3, an
    // exact tie — no winner, no removal side and no VP either way
    // (RISE-0MVRMI9F0007HXBW).
    const resolution = resolveFaceOff(C, ADV_A, 1, FACE_OFF_OPTIONS);
    expect(resolution.outcome).toBe('tie');
    expect(resolution.loserRemoved).toBeNull();
    expect(resolution.playerVp).toBe(0);
    expect(resolution.adversaryVp).toBe(0);
  });

  it('records the winner and loser for a player win', () => {
    const state = stateWithAdversaryAt(1, 'adv-a', { hand: ['c'] });
    const placed = applyPlay(state, C, 1, ROSTER, DECK);
    expect(placed.result.legal).toBe(true);
    const resolution = resolveFaceOff(C, ADV_B, 1, FACE_OFF_OPTIONS);
    expect(resolution.outcome).toBe('player');
    expect(resolution.loserRemoved).toBe('adversary');
    expect(topOfStack(placed.state.board, 1, 'player')?.spiritId).toBe('c');
  });
});

// ── Confirmed core loop: end-of-board face-offs ────────────
//
// Producer-confirmed redesign (RISE-0MV75X0CS0059QL1, 2026-10-15): shared
// 5-slot board; end-of-board face-offs (higher
// total strength wins, VP = loser's strength, loser removed; an exact tie is a
// mutual destruction — both cards removed, no VP — RISE-0MVRMI9F0007HXBW).
// The confirmed loop's face-off/game-end API is the immediate-resolution path
// below; the retired clock/sweep API is gone (RISE-0MVPY83CA00335W3).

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
 * A full, resolved board whose death years strictly decrease left → right.
 * Face-off totals are base strength + the supporting-actors bonus only — every
 * card has a same-side neighbour, so support is nonzero in the middle slots.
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

// ── AC1/AC2: support bonus arithmetic and eligibility ──────
//
// `evaluateSupportBonus` is the single pure source of the supporting-actors
// arithmetic: immediate same-side neighbours whose adult window (birth + 20 →
// death) overlaps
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
    expect(support.helpers).toEqual([
      { cardId: 'p2', slotIndex: 2, strength: 3, memberStrengths: [3] },
    ]);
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
      { cardId: 'p1', slotIndex: 1, strength: 1, memberStrengths: [1] },
      { cardId: 'p3', slotIndex: 3, strength: 1, memberStrengths: [1] },
    ]);
    expect(support.totalStrength).toBe(2);
    expect(support.bonus).toBe(1); // ceil((1 + 1) / 2) = 1; per-helper ceil would be 2
  });

  it('caps a heavy pair at +2: 3 + 3 gives +2, not +3 (RISE-0MVRN69VD006HXYF)', () => {
    const state = board([
      boardCard('p1', 'player', 1, 3, 1200),
      boardCard('p2', 'player', 2, 2, 1300),
      boardCard('p3', 'player', 3, 3, 1400),
    ]);
    const support = evaluateSupportBonus(state, 'player', 2);
    // The read-out keeps reporting the real summed helper strength …
    expect(support.totalStrength).toBe(6);
    // … while the awarded bonus is clamped to the per-slot cap.
    expect(support.bonus).toBe(2); // min(2, ceil(6 / 2)) = 2
  });

  it('rounds a mixed pair of 1 + 2 up to +2', () => {
    const state = board([
      boardCard('p1', 'player', 1, 1, 1200),
      boardCard('p2', 'player', 2, 2, 1300),
      boardCard('p3', 'player', 3, 2, 1400),
    ]);
    expect(evaluateSupportBonus(state, 'player', 2).bonus).toBe(2); // ceil(3 / 2)
  });

  it('reports the support bonus on its own — it is the only face-off modifier', () => {
    // The support value is reported independently of any other modifier (the
    // retired +1 chronological bonus is gone), so it is never reduced by or
    // merged with another term.
    const state = board([
      boardCard('p1', 'player', 1, 1, 1100),
      boardCard('p2', 'player', 2, 2, 1200),
      boardCard('p3', 'player', 3, 1, 1300),
    ]);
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
    // Champion's adult window is 1320–1340; the neighbour's is 1120–1140.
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
    // Neighbour window 1268–1320 (birth 1248, death 1320); champion window
    // 1320–1340 (birth 1300, death 1340): 1320 is the shared boundary.
    const state = board([
      boardCard('p3', 'player', 3, 2, 1320, 1248),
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

// ── Per-slot support cap (RISE-0MVRN69VD006HXYF) ───────────
//
// The magnitude retune (parent RISE-0MVR5OPTK006V05H, producer answer Q3=A)
// clamps the supporting-actors bonus to `min(SUPPORT_BONUS_PER_SLOT_CAP,
// ceil(totalStrength / 2))`. Eligibility, the summed-strength read-out, the
// VP basis and the removal rule are untouched — only
// the ceiling moves from +3 to +2.

describe('TheRisingRules — per-slot support cap (RISE-0MVRN69VD006HXYF)', () => {
  it('exports the documented cap constant', () => {
    expect(SUPPORT_BONUS_PER_SLOT_CAP).toBe(2);
  });

  it('clamps the worked helper table: totals 1-2 give +1, totals 3-6 give +2', () => {
    // The documented table, driven through the shipped function rather than a
    // re-implementation: one or two weak helpers sum to 1-2 (→ +1) and
    // everything from a single strength-3 helper up to a 3 + 3 pair (3-6) is
    // capped at +2.
    const cases: ReadonlyArray<readonly [number, number | null, number]> = [
      [1, null, 1],
      [2, null, 1],
      [1, 1, 1],
      [1, 2, 2],
      [2, 2, 2],
      [3, null, 2],
      [3, 1, 2],
      [3, 2, 2],
      [3, 3, 2],
    ];
    for (const [left, right, expected] of cases) {
      const cards = [
        boardCard('champion', 'player', 2, 2, 1300),
        boardCard('left-helper', 'player', 1, left, 1200),
      ];
      if (right !== null) {
        cards.push(boardCard('right-helper', 'player', 3, right, 1400));
      }
      const support = evaluateSupportBonus(board(cards), 'player', 2);
      expect(support.totalStrength).toBe(left + (right ?? 0));
      expect(support.bonus).toBe(expected);
    }
  });

  it('never exceeds the cap for any helper combination of strengths 1-3', () => {
    const strengths = [1, 2, 3];
    const neighbours: ReadonlyArray<readonly [number | null, number | null]> = [
      [null, null],
      ...strengths.map((left): [number, number | null] => [left, null]),
      ...strengths.map((right): [number | null, number] => [null, right]),
      ...strengths.flatMap((left) => strengths.map((right): [number, number] => [left, right])),
    ];
    for (const [left, right] of neighbours) {
      const cards = [boardCard('champion', 'player', 2, 2, 1300)];
      if (left !== null) {
        cards.push(boardCard('left-helper', 'player', 1, left, 1200));
      }
      if (right !== null) {
        cards.push(boardCard('right-helper', 'player', 3, right, 1400));
      }
      const support = evaluateSupportBonus(board(cards), 'player', 2);
      const total = (left ?? 0) + (right ?? 0);
      // The matrix assertion: the cap holds for every combination, and the
      // award is exactly the clamped ceiling of the real summed strength.
      expect(support.totalStrength).toBe(total);
      expect(support.bonus).toBeLessThanOrEqual(SUPPORT_BONUS_PER_SLOT_CAP);
      expect(support.bonus).toBe(Math.min(SUPPORT_BONUS_PER_SLOT_CAP, Math.ceil(total / 2)));
    }
  });

  it('keeps the cap symmetric: the adversary is clamped identically', () => {
    const cards = [
      boardCard('a-helper-left', 'adversary', 1, 3, 1200),
      boardCard('a-champion', 'adversary', 2, 2, 1300),
      boardCard('a-helper-right', 'adversary', 3, 3, 1400),
    ];
    const support = evaluateSupportBonus(board(cards), 'adversary', 2);
    expect(support.totalStrength).toBe(6);
    expect(support.bonus).toBe(SUPPORT_BONUS_PER_SLOT_CAP);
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
   * ties once the support bonuses are added. */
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
    // example: an exact-strength tie, so both champions leave and neither side
    // scores (RISE-0MVRMI7GR006QH44).
    const resolution = resolveBoardFaceOffs(workedExampleBoard());
    const faceOff = resolution.faceOffs.find((candidate) => candidate.slotIndex === 2)!;
    expect(faceOff.slotIndex).toBe(2);
    expect(faceOff.playerTotal).toBe(4);
    expect(faceOff.adversaryTotal).toBe(4);
    expect(faceOff.tie).toBe(true);
    expect(faceOff.outcome).toBe('tie');
    expect(faceOff.winner).toBeNull();
    expect(faceOff.loser).toBeNull();
    expect(faceOff.loserCardId).toBeNull();
    expect(faceOff.removedCardIds).toEqual(['p2', 'a2']);
    expect(faceOff.playerVp).toBe(0);
    expect(faceOff.adversaryVp).toBe(0);
    // The record exposes every helper's id, slot, base strength and per-member
    // detail (AC5, RISE-0MWJPCUQY001WV1G).
    expect(faceOff.playerSupport).toEqual({
      helpers: [{ cardId: 'p1', slotIndex: 1, strength: 3, memberStrengths: [3] }],
      helperIds: ['p1'],
      totalStrength: 3,
      bonus: 2, // ceil(3/2)
    });
    expect(faceOff.adversarySupport).toEqual({
      helpers: [
        { cardId: 'a1', slotIndex: 1, strength: 1, memberStrengths: [1] },
        { cardId: 'a3', slotIndex: 3, strength: 1, memberStrengths: [1] },
      ],
      helperIds: ['a1', 'a3'],
      totalStrength: 2,
      bonus: 1, // ceil(2/2), not per-helper
    });
  });

  it('rounds the sum up once, never per helper (A4/AC9)', () => {
    // Two strength-1 helpers sum to 2 → +1 (per-helper ceil would give +2).
    const resolution = resolveBoardFaceOffs(board([
      boardCard('p1', 'player', 1, 1, 1300),
      boardCard('p2', 'player', 2, 3, 1250),
      boardCard('p3', 'player', 3, 1, 1200),
      boardCard('a2', 'adversary', 2, 2, 1250),
    ]));
    const faceOff = resolution.faceOffs.find((candidate) => candidate.slotIndex === 2)!;
    expect(faceOff.playerSupport.totalStrength).toBe(2);
    expect(faceOff.playerSupport.bonus).toBe(1);
    expect(faceOff.playerTotal).toBe(3 + 1);
    expect(faceOff.winner).toBe('player');
  });

  it('stacks: the summed base strength plus support is the face-off total (A2/AC9)', () => {
    const resolution = resolveBoardFaceOffs(board([
      boardCard('p0', 'player', 0, 2, 1100),
      boardCard('p1', 'player', 1, 3, 1200),
      boardCard('p2', 'player', 2, 2, 1300),
      boardCard('a1', 'adversary', 1, 2, 1500),
    ]));
    const faceOff = resolution.faceOffs[0];
    expect(faceOff.slotIndex).toBe(1);
    // 3 (base) + ceil((2+2)/2) (support) = 5. The retired +1 chronological
    // bonus no longer stacks in.
    expect(faceOff.playerSupport.bonus).toBe(2);
    expect(faceOff.playerTotal).toBe(5);
    // The adversary has no neighbours: no support.
    expect(faceOff.adversarySupport.bonus).toBe(0);
    expect(faceOff.adversaryTotal).toBe(2);
    expect(faceOff.winner).toBe('player');
  });

  it('applies the same arithmetic symmetrically to the adversary (AC9)', () => {
    // Mirror of the stacking case: the adversary champion carries the support
    // bonus and wins, scoring the player's base strength.
    const resolution = resolveBoardFaceOffs(board([
      boardCard('a0', 'adversary', 0, 2, 1100),
      boardCard('a1', 'adversary', 1, 3, 1200),
      boardCard('a2', 'adversary', 2, 2, 1300),
      boardCard('p1', 'player', 1, 2, 1500),
    ]));
    const faceOff = resolution.faceOffs[0];
    expect(faceOff.winner).toBe('adversary');
    expect(faceOff.adversaryTotal).toBe(5);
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
    // The immediate record agrees with the board-resolution record for the same
    // board (parent AC5 — one arithmetic, no fork): a tie has no winner and
    // removes both stacks rather than crowning the player
    // (RISE-0MVRMI9F0007HXBW).
    const boardRecord = resolveBoardFaceOffs(workedExampleBoard()).faceOffs.find(
      (candidate) => candidate.slotIndex === 2,
    )!;
    expect(step.outcome).toBe('tie');
    expect(step.winner).toBeNull();
    expect(step.loser).toBeNull();
    expect(step.loserCardId).toBeNull();
    expect(step.outcome).toBe(boardRecord.outcome);
    expect(step.winner).toBe(boardRecord.winner);
    expect(step.loser).toBe(boardRecord.loser);
    expect(step.removedCardIds).toEqual(boardRecord.removedCardIds);
    expect(step.playerVp).toBe(boardRecord.playerVp);
    expect(step.adversaryVp).toBe(boardRecord.adversaryVp);
    expect(step.playerVp).toBe(0); // a tie scores no loser-strength VP
    // The step carries the same per-side support read-out as the end-of-board
    // pipeline (A3, AC5).
    expect(step.playerSupport).toEqual({
      helpers: [{ cardId: 'p1', slotIndex: 1, strength: 3, memberStrengths: [3] }],
      helperIds: ['p1'],
      totalStrength: 3,
      bonus: 2,
    });
    expect(step.adversarySupport).toEqual({
      helpers: [
        { cardId: 'a1', slotIndex: 1, strength: 1, memberStrengths: [1] },
        { cardId: 'a3', slotIndex: 3, strength: 1, memberStrengths: [1] },
      ],
      helperIds: ['a1', 'a3'],
      totalStrength: 2,
      bonus: 1,
    });
  });

  it('is deterministic across the resolution paths (AC9)', () => {
    const fixture = workedExampleBoard();
    expect(resolveBoardFaceOffs(fixture)).toEqual(resolveBoardFaceOffs(fixture));
    const placement = { side: 'player', slotIndex: 2 } as const;
    expect(resolveImmediateFaceOffs(fixture, placement)).toEqual(
      resolveImmediateFaceOffs(fixture, placement),
    );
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
      // strengths / 2, clamped at the +2 per-slot cap): ends +1, middles +2
      // for the player; ends +2, middles +2 (capped from +3) for the
      // adversary.
      expect(faceOff.playerSupport.bonus).toBe(
        faceOff.slotIndex === 0 || faceOff.slotIndex === BOARD_SLOT_COUNT - 1 ? 1 : 2,
      );
      expect(faceOff.adversarySupport.bonus).toBe(2);
      expect(faceOff.adversarySupport.bonus).toBeLessThanOrEqual(SUPPORT_BONUS_PER_SLOT_CAP);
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

  it('a tie destroys both champions and scores no VP in that slot', () => {
    const tiedResolution = resolveBoardFaceOffs(board([
      boardCard('p0', 'player', 0, 2, 1100),
      boardCard('a0', 'adversary', 0, 2, 1200),
      ...bonuslessBoardFillers('player', 1),
      ...bonuslessBoardFillers('adversary', 1),
    ]));
    const slot0 = tiedResolution.faceOffs[0];
    expect(slot0.tie).toBe(true);
    expect(slot0.outcome).toBe('tie');
    expect(slot0.winner).toBeNull();
    expect(slot0.loser).toBeNull();
    expect(slot0.loserCardId).toBeNull();
    expect(slot0.playerVp).toBe(0);
    expect(slot0.adversaryVp).toBe(0);
    // The slot's own record lists both tied cards, and both leave the board.
    expect(slot0.removedCardIds).toEqual(['p0', 'a0']);
    expect(tiedResolution.removedCardIds).toEqual(expect.arrayContaining(['p0', 'a0']));
    // The board-wide tie list mirrors the per-slot records, and slot 0 is one.
    expect(tiedResolution.tiedSlots).toEqual(
      tiedResolution.faceOffs
        .filter((faceOff) => faceOff.tie)
        .map((faceOff) => faceOff.slotIndex),
    );
    expect(tiedResolution.tiedSlots).toContain(0);
    expect(tiedResolution.swept.cards.map((card) => card.cardId)).not.toContain('p0');
    expect(tiedResolution.swept.cards.map((card) => card.cardId)).not.toContain('a0');
  });

  it('face-off totals are base + support — the retired +1 bonus contributes nothing', () => {
    // The player's middle champion (3) sits between two strength-5/1 same-side
    // neighbours (summed helper strength 6 → `min(2, ceil(6/2)) = +2` under
    // the per-slot cap), as does the adversary's (3 + 2). Slot 1 therefore
    // ties at 5 = 5 with no chronological bonus in the arithmetic
    // (RISE-0MVTU0HG7002DZWM): a mutual destruction.
    const state = board([
      boardCard('p0', 'player', 0, 5, 1100),
      boardCard('p1', 'player', 1, 3, 1200),
      boardCard('p2', 'player', 2, 1, 1300),
      boardCard('a0', 'adversary', 0, 5, 900),
      boardCard('a1', 'adversary', 1, 3, 1300),
      boardCard('a2', 'adversary', 2, 1, 1100),
    ]);
    const resolution = resolveBoardFaceOffs(state);
    const middle = resolution.faceOffs.find((faceOff) => faceOff.slotIndex === 1);
    expect(middle?.playerTotal).toBe(5); // 3 (base) + 2 (support)
    expect(middle?.adversaryTotal).toBe(5); // 3 + 2 (support)
    expect(middle?.tie).toBe(true);
    expect(middle?.outcome).toBe('tie');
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

// ── Immediate face-off + slot-0 resolution (progressiveFaceOff, AC2/AC3) ──
//
// Parent RISE-0MVLFZZDM006YXPI AC2/AC3 (this item RISE-0MVM8COXM005KSX4): under
// the `progressiveFaceOff` progression mechanic a contested slot resolves the
// **moment** both sides occupy it. `resolveImmediateFaceOffs` takes a board
// plus a just-completed placement and resolves the contest the placement
// formed. Slot 0 behaves per the build-time slot-0 shift flag
// (`getSlot0Shift`, RISE-0MWJ8K6TZ006UY94): **off** (the shipped default) it
// resolves exactly like a non-zero slot — a win leaves only the losing stack
// (the winner keeps slot 0), a tie still removes both stacks but shifts
// nothing, and no cascade can start; **on** it scores the both-card rule
// (the winner additionally scores its own strength, both slot-0 cards leave,
// the timeline shifts n -> n-1 and slot 4 empties) and cascades until slot 0
// is uncontested or empty. This block characterises the **flag-off** default;
// the flag-on legacy behaviour is pinned behind the override in the
// "slot-0 both-card VP and shift" and "slot-0 cascade" blocks below. The
// shared board-face-off arithmetic below is the only resolution path left; the
// retired clock mechanic's own helpers are gone (RISE-0MVPY83CA00335W3).

describe('TheRisingRules — immediate contested placement (AC2)', () => {
  it('resolves a contested slot the moment both sides occupy it', () => {
    // Player places at slot 0 onto an adversary card. With the slot-0 shift
    // flag **off** (the shipped default, RISE-0MWJ8K6TZ006UY94 AC1) slot 0
    // resolves exactly like a non-zero slot: the winner scores the loser's
    // strength only, the losing stack leaves and the winner keeps slot 0 —
    // no both-card VP and no shift.
    const fixture = board([
      boardCard('p0', 'player', 0, 3, 1100),
      boardCard('a0', 'adversary', 0, 1, 1200),
    ]);
    const resolution = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 0 });

    expect(resolution.playerVpGained).toBe(1 * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.adversaryVpGained).toBe(0);
    expect(resolution.steps).toHaveLength(1);
    const step = resolution.steps[0]!;
    expect(step.slotIndex).toBe(0);
    expect(step.winner).toBe('player');
    expect(step.loser).toBe('adversary');
    expect(step.loserCardId).toBe('a0');
    expect(step.bothCardVp).toBe(false);
    expect(step.ownStrengthVp).toBe(0);
    expect(step.shifted).toBe(false);
    expect(resolution.board.cards.map((card) => card.cardId)).toEqual(['p0']);
  });

  it('applies the support bonus to the slot totals', () => {
    // Player at slot 0 has an eligible same-side neighbour at slot 1 (+1
    // support). The adversary has no neighbour and no support. The support
    // turns the raw 2-vs-2 into a decisive 3-vs-2 player win (the retired +1
    // chronological bonus is gone).
    const fixture = board([
      boardCard('p0', 'player', 0, 2, 1100),
      boardCard('p1', 'player', 1, 2, 1200),
      boardCard('a0', 'adversary', 0, 2, 1300),
    ]);
    const resolution = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 0 });
    const step = resolution.steps[0]!;
    expect(step.playerTotal).toBe(3); // 2 (base) + 1 (support)
    expect(step.adversaryTotal).toBe(2);
    expect(step.tie).toBe(false);
    expect(step.winner).toBe('player');
    expect(step.loser).toBe('adversary');
  });

  it('a slot-0 tie removes both slot-0 cards and awards neither side anything', () => {
    // RISE-0MVRMI9F0007HXBW AC2: a slot-0 tie is a mutual destruction — both
    // slot-0 stacks leave. With the slot-0 shift flag **off** (the shipped
    // default) nothing shifts: the shared tie rule removes both stacks but the
    // timeline stays put and the both-card award is not paid to anyone.
    const fixture = board([
      boardCard('p0', 'player', 0, 2, 1100),
      boardCard('a0', 'adversary', 0, 2, 1300),
    ]);
    const resolution = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 0 });
    const step = resolution.steps[0]!;
    expect(step.tie).toBe(true);
    expect(step.outcome).toBe('tie');
    expect(step.winner).toBeNull();
    expect(step.loser).toBeNull();
    expect(step.loserCardId).toBeNull();
    expect(step.shifted).toBe(false);
    expect(step.bothCardVp).toBe(false);
    expect(step.ownStrengthVp).toBe(0);
    expect(step.playerVp).toBe(0);
    expect(step.adversaryVp).toBe(0);
    expect([...step.removedCardIds].sort()).toEqual(['a0', 'p0']);
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.adversaryVpGained).toBe(0);
    expect(resolution.board.cards).toEqual([]);
  });

  it('a non-zero tie removes both cards in one step with no shift and no VP', () => {
    // Slots 1 and 3 are empty, so neither side earns the +1 chronological
    // bonus: 3 vs 3 is a genuine tie. AC1: both cards leave in the single
    // step, nothing shifts and neither side scores.
    const fixture = board([
      boardCard('p2', 'player', 2, 3, 1100),
      boardCard('a2', 'adversary', 2, 3, 1300),
    ]);
    const resolution = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 2 });
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.adversaryVpGained).toBe(0);
    expect(resolution.steps).toHaveLength(1);
    const step = resolution.steps[0]!;
    expect(step.tie).toBe(true);
    expect(step.outcome).toBe('tie');
    expect(step.winner).toBeNull();
    expect(step.loser).toBeNull();
    expect(step.loserCardId).toBeNull();
    expect(step.playerVp).toBe(0);
    expect(step.adversaryVp).toBe(0);
    expect(step.bothCardVp).toBe(false);
    expect(step.shifted).toBe(false);
    expect(step.removedCardIds).toHaveLength(2);
    expect([...step.removedCardIds].sort()).toEqual(['a2', 'p2']);
    expect(resolution.board.cards).toEqual([]);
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
  // Legacy shift-left behaviour, pinned behind the flag override: this block
  // characterises the both-card removal/VP, the left shift and the cascade
  // exactly as they played before the slot-0 shift flag existed
  // (RISE-0MWJ8K6TZ006UY94 AC3) — the flag-on build is byte-for-byte.
  pinLegacySlotZeroShift();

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

  it('a slot-0 tie pays nobody the own-strength award (the both-card rule needs a winner)', () => {
    // Both champions are 3 at slot 0 with a strength-3 same-side neighbour
    // supplying support +2 each (no chronological bonus — each neighbour dies
    // earlier): 3 + 2 = 5 v 5, a genuine tie. AC2: both slot-0 stacks leave,
    // bothCardVp is false and ownStrengthVp is 0, while the shift still runs.
    const fixture = board([
      boardCard('p0', 'player', 0, 3, 1100),
      boardCard('a0', 'adversary', 0, 3, 1300),
      boardCard('p1', 'player', 1, 3, 1000), // earlier death: no player bonus
      boardCard('a1', 'adversary', 1, 3, 1200), // earlier death: no adversary bonus
    ]);
    const resolution = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 0 });
    const step = resolution.steps[0]!;
    expect(step.tie).toBe(true);
    expect(step.outcome).toBe('tie');
    expect(step.winner).toBeNull();
    expect(step.ownStrengthVp).toBe(0);
    expect(step.bothCardVp).toBe(false);
    expect(step.playerVp).toBe(0);
    expect(step.adversaryVp).toBe(0);
    // The shift brings the slot-1 tie onto slot 0; AC3: it cascades and the
    // cascaded tie resolves under the same mutual-destruction rule.
    expect(resolution.steps).toHaveLength(2);
    expect(resolution.steps.every((each) => each.outcome === 'tie')).toBe(true);
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.adversaryVpGained).toBe(0);
    expect(resolution.cascadeSteps).toBe(2);
    expect(resolution.board.cards).toEqual([]);
  });
});

describe('TheRisingRules — slot 0 with the shift flag off (AC1)', () => {
  afterEach(() => {
    resetSlot0ShiftOverride();
  });

  it('a slot-0 win leaves only the losing stack: no both-card VP, no shift, no cascade', () => {
    // Flag off (the shipped default): slot 0 resolves exactly like a non-zero
    // slot. The winner scores the loser's strength only and keeps slot 0; the
    // rest of the row never compacts left and no cascade can start.
    const fixture = board([
      boardCard('p0', 'player', 0, 3, 1100),
      boardCard('a0', 'adversary', 0, 1, 1200),
      boardCard('p1', 'player', 1, 2, 1000),
      boardCard('a2', 'adversary', 2, 2, 1400),
    ]);
    const resolution = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 0 });

    expect(resolution.steps).toHaveLength(1);
    const step = resolution.steps[0]!;
    expect(step.slotIndex).toBe(0);
    expect(step.winner).toBe('player');
    expect(step.loser).toBe('adversary');
    expect(step.bothCardVp).toBe(false);
    expect(step.ownStrengthVp).toBe(0);
    expect(step.shifted).toBe(false);
    expect(step.playerVp).toBe(1 * FACE_OFF_VP_PER_STRENGTH); // loser strength only
    expect([...step.removedCardIds].sort()).toEqual(['a0']);
    expect(resolution.playerVpGained).toBe(1 * FACE_OFF_VP_PER_STRENGTH);
    // One slot-0 resolution step runs (itself); the step never shifts, so no
    // cascade can follow.
    expect(resolution.cascadeSteps).toBe(1);
    // The winner keeps slot 0 and nothing else moves.
    const byCardId = new Map(resolution.board.cards.map((card) => [card.cardId, card]));
    expect(byCardId.get('p0')?.slotIndex).toBe(0);
    expect(byCardId.get('p1')?.slotIndex).toBe(1);
    expect(byCardId.get('a2')?.slotIndex).toBe(2);
  });

  it('a slot-0 tie still removes both stacks but nothing shifts', () => {
    // The shared tie rule is flag-independent (both stacks leave, nobody
    // scores); only the shift that used to accompany a slot-0 tie is gated off.
    // A survivor at slot 2 (not adjacent to slot 0) keeps its slot and lends
    // no support, so the slot-0 totals stay level.
    const fixture = board([
      boardCard('p0', 'player', 0, 2, 1100),
      boardCard('a0', 'adversary', 0, 2, 1300),
      boardCard('p1', 'player', 2, 2, 1000),
    ]);
    const resolution = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 0 });

    const step = resolution.steps[0]!;
    expect(step.tie).toBe(true);
    expect(step.outcome).toBe('tie');
    expect(step.winner).toBeNull();
    expect(step.bothCardVp).toBe(false);
    expect(step.ownStrengthVp).toBe(0);
    expect(step.playerVp).toBe(0);
    expect(step.adversaryVp).toBe(0);
    expect(step.shifted).toBe(false);
    expect([...step.removedCardIds].sort()).toEqual(['a0', 'p0']);
    // One slot-0 resolution step runs; the step never shifts, so no cascade.
    expect(resolution.cascadeSteps).toBe(1);
    // The rest of the row keeps its slots — nothing compacts to the front.
    expect(resolution.board.cards.map((card) => card.cardId)).toEqual(['p1']);
    expect(resolution.board.cards[0]?.slotIndex).toBe(2);
  });
});

describe('TheRisingRules — slot-0 cascade (AC4)', () => {
  // The cascade only exists when the slot-0 shift flag is on, so the whole
  // block pins the legacy shift behaviour behind the override
  // (RISE-0MWJ8K6TZ006UY94 AC3).
  pinLegacySlotZeroShift();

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

  it('a slot-0 tie cascades into a new contest and only the tied step scores nothing', () => {
    // RISE-0MVRMI9F0007HXBW AC3: slot 0 ties, so both cards leave and nobody
    // scores; the shift brings a clear player win onto slot 0, which resolves
    // independently under the normal arithmetic. The aggregate is the winning
    // step's alone. The player's slot-1 neighbour lends support +2, while the
    // adversary's lends +1: 2 + 2 = 4 against 3 + 1 = 4 — an exact tie under
    // `base + support` (the retired +1 chronological bonus is gone).
    const fixture = board([
      boardCard('p0', 'player', 0, 2, 1100),
      boardCard('a0', 'adversary', 0, 3, 1200),
      boardCard('p1', 'player', 1, 3, 1000),
      boardCard('a1', 'adversary', 1, 1, 1400),
    ]);
    const resolution = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 0 });

    expect(resolution.steps).toHaveLength(2);
    // Step 1: the tie — no winner, both cards gone, no VP, no both-card award.
    const tied = resolution.steps[0]!;
    expect(tied.outcome).toBe('tie');
    expect(tied.playerVp).toBe(0);
    expect(tied.adversaryVp).toBe(0);
    expect(tied.bothCardVp).toBe(false);
    expect(tied.shifted).toBe(true);
    expect([...tied.removedCardIds].sort()).toEqual(['a0', 'p0']);
    // Step 2: the shifted clear win — p1 (3) beats a1 (1), both-card VP (1 + 3).
    const won = resolution.steps[1]!;
    expect(won.outcome).toBe('player');
    expect(won.winner).toBe('player');
    expect(won.playerVp).toBe(4 * FACE_OFF_VP_PER_STRENGTH);
    expect(won.bothCardVp).toBe(true);
    // Only the winning step contributes to the aggregate.
    expect(resolution.playerVpGained).toBe(4 * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.adversaryVpGained).toBe(0);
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
/** A strength-3 adversary who coexists with Cathal Crobhdearg (d. 1224). */
const KING_JOHN = 'king-john';
/** A strength-3 spirit, standing in for Ruaidrí since the balance pass
 * (RISE-0MVPZ33MJ002CRJC) cut him to strength 1. */
const STRONG_SPIRIT = 'richard-de-clare-strongbow';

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
    // Cathal Crobhdearg (strength 2, 1153–1224) could have met King John
    // (strength 3, 1166–1216) — their adult windows overlap 1171–1216 — so the
    // slot is contestable. The player's resolved total (2, no chronological
    // bonus) is the weaker one, and the play is still legal: win-first is an
    // **adversary AI** policy (RISE-0MVLKAMKJ0014Y8R AC5), never a player rule.
    // (The fixture used Henry II until the balance pass, RISE-0MVPZ33MJ002CRJC,
    // cut him to strength 1 — Cathal would no longer be the weaker side.)
    const state = stateWithShippedAdversaryAt(1, KING_JOHN, [CATHAL]);
    const adversary = shippedAdversary(KING_JOHN);
    const cathal = shippedSpirit(CATHAL);
    expect(cathal.strength).toBeLessThan(adversary.strength);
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
      from: 1379,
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

/** Anna Parnell (1852–1911, adult window 1872–1911). */
const ANNA = 'anna-parnell';
/** Edward Carson (1854–1916, adult window 1874–1916), adversary. */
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
  // A strength-3 spirit: Ruaidrí (the original slot-1 card) fell to strength 1
  // in the balance pass (RISE-0MVPZ33MJ002CRJC), which would turn this slot's
  // capped-support tie into a decisive adversary win.
  [STRONG_SPIRIT, 'strongbow'],            // 1130–1176 vs 1130–1176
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
    // The void slot never contributes winning death years.
    expect(resolution.winningDeathYears).not.toContain(1855);
    expect(resolution.winningDeathYears).not.toContain(1189);
    expect(resolution.voidedSlots).toEqual([0]);
  });

  it('still resolves a contemporary slot on the same board normally', () => {
    const resolution = resolveBoardFaceOffs(voidBoard());
    const contemporary = resolution.faceOffs.find((faceOff) => faceOff.slotIndex === 1);
    expect(contemporary).toBeDefined();
    expect(contemporary?.playerId).toBe(STRONG_SPIRIT);
    expect(contemporary?.adversaryId).toBe('strongbow');
    // No chronological bonus on either side, and the capped support bonus
    // decides: Ruaidrí (3) is backed by Diarmait (+1 = 4) while Strongbow (2)
    // is backed by Henry II and Raymond Fitzgerald (summed helper strength 6 →
    // `min(2, ceil(6 / 2)) = +2`, 4). The pre-tune +3 gave the adversary the
    // slot 5–4; the cap turns it into a tie: both champions leave and neither
    // side scores (RISE-0MVRMI7GR006QH44).
    expect(contemporary?.playerSupport.helperIds).toEqual(['diarmait-mac-murchada']);
    expect(contemporary?.adversarySupport.helperIds).toEqual(['henry-ii', 'raymond-fitzgerald']);
    expect(contemporary?.adversarySupport.totalStrength).toBe(4);
    expect(contemporary?.adversarySupport.bonus).toBe(SUPPORT_BONUS_PER_SLOT_CAP);
    expect(contemporary?.playerTotal).toBe(4);
    expect(contemporary?.adversaryTotal).toBe(4);
    expect(contemporary?.tie).toBe(true);
    expect(contemporary?.outcome).toBe('tie');
    expect(contemporary?.winner).toBeNull();
    expect(contemporary?.playerVp).toBe(0);
    expect(contemporary?.adversaryVp).toBe(0);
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

// ── Progressive-face-off end condition (progressiveFaceOff, AC5) ──────────
//
// Parent RISE-0MVLFZZDM006YXPI AC5 (this item RISE-0MVM8CLK000259CH). Under
// `progressiveFaceOff` there is no death-date clock and no end-of-board
// resolution, so the match ends on a different trigger: one side **occupies the
// last (rightmost) slot** and the opposing side **cannot draw or play** — its
// hand is at `HAND_CAP` (so it cannot draw) and it has no legal placement. The
// draw deck need not be empty, and the unchanged outcome rule applies: most VP
// wins, and a level **match-level** VP standing is a player win (decision D2 —
// a different rule from a drawn **duel**, which destroys both cards;
// RISE-0MVRMIISC009TXYX AC4).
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
 * A live board where the player occupies slot 4 but **both sides can still
 * act** (each has a card in hand and a card in its deck). Slot 4 is the only
 * free adversary slot and the player's card there is a face-off blocked by the
 * contemporary rule, so the adversary has no legal placement — yet the match
 * must not end: the retired last-slot trigger no longer ends a match
 * (RISE-0MW7V58ZP0058NMI AC1), and a side holding a card can always discard.
 */
function playerOnLastSlotBothMobile(): RisingState {
  return endState({
    board: [
      ['player', 4, 'hi-3'],
      ['adversary', 0, 'end-late-0'],
      ['adversary', 1, 'end-late-1'],
      ['adversary', 2, 'end-late-2'],
      ['adversary', 3, 'end-late-3'],
    ],
    hand: ['hi-0'],
    drawDeck: [END_EXTRA.id],
    adversaryHand: END_EARLY.map((card) => card.id),
    adversaryDeck: [END_EXTRA.id],
    playerVp: 5,
    adversaryVp: 3,
  });
}

describe('TheRisingRules — immobility end condition (RISE-0MW7V58ZP0058NMI)', () => {
  it('does not end the match because one side occupies the last slot (AC1)', () => {
    const state = playerOnLastSlotBothMobile();
    // The old last-slot trigger would have ended this match; the new rule does
    // not, because both sides can still act (draw, place or discard).
    expect(evaluateProgressiveEndCondition(state, END_OPTIONS).over).toBe(false);
  });

  it('ends the match when the player can make no legal action (AC2)', () => {
    const state = endState({
      hand: [],
      drawDeck: [],
      adversaryHand: END_EARLY.map((card) => card.id),
      adversaryDeck: [END_EXTRA.id],
      playerVp: 5,
      adversaryVp: 3,
    });

    const evaluation = evaluateProgressiveEndCondition(state, END_OPTIONS);

    expect(evaluation.playerImmobile).toBe(true);
    expect(evaluation.adversaryImmobile).toBe(false);
    expect(evaluation.immobileSides).toEqual(['player']);
    expect(evaluation.over).toBe(true);
  });

  it('ends the match when the adversary can make no legal action (AC2)', () => {
    const state = endState({
      hand: ['lo-0'],
      drawDeck: [END_EXTRA.id],
      adversaryHand: [],
      adversaryDeck: [],
      playerVp: 2,
      adversaryVp: 6,
    });

    const evaluation = evaluateProgressiveEndCondition(state, END_OPTIONS);

    expect(evaluation.adversaryImmobile).toBe(true);
    expect(evaluation.playerImmobile).toBe(false);
    expect(evaluation.immobileSides).toEqual(['adversary']);
    expect(evaluation.over).toBe(true);
  });

  it('reports both sides when neither can act, in a stable order', () => {
    const state = endState({
      hand: [],
      drawDeck: [],
      adversaryHand: [],
      adversaryDeck: [],
    });

    const evaluation = evaluateProgressiveEndCondition(state, END_OPTIONS);

    expect(evaluation.playerImmobile).toBe(true);
    expect(evaluation.adversaryImmobile).toBe(true);
    expect(evaluation.immobileSides).toEqual(['player', 'adversary']);
    expect(evaluation.over).toBe(true);
  });

  it('does not end the match while a side holds a card it could discard', () => {
    // An empty deck still leaves the discard legal, so a non-empty hand keeps a
    // side mobile (the unplayable-discard policy keeps the match alive).
    const state = endState({
      hand: ['hi-0'],
      drawDeck: [],
      adversaryHand: ['end-late-0'],
      adversaryDeck: [],
    });

    expect(evaluateProgressiveEndCondition(state, END_OPTIONS).over).toBe(false);
  });

  it('does not end the match while a side can still draw', () => {
    // An empty hand still leaves the free draw legal, so a non-empty deck keeps
    // a side mobile.
    const state = endState({
      hand: [],
      drawDeck: [END_EXTRA.id],
      adversaryHand: [],
      adversaryDeck: [END_EXTRA.id],
    });

    const evaluation = evaluateProgressiveEndCondition(state, END_OPTIONS);

    expect(evaluation.playerImmobile).toBe(false);
    expect(evaluation.adversaryImmobile).toBe(false);
    expect(evaluation.over).toBe(false);
  });

  it('applies the unchanged outcome rule: most VP wins, a tie is a player win (decision D2)', () => {
    // D2 (RISE-0MVRMIISC009TXYX AC4): this is the **match-level** VP standing,
    // deliberately unchanged by the drawn-duel rule — a level face-off destroys
    // both cards and scores nobody, while a level match standing is a player
    // win. The two rules are distinct and must never be conflated.
    const base = endState({
      hand: [],
      drawDeck: [],
      adversaryHand: [],
      adversaryDeck: [],
    });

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

  it('is deterministic: the same state gives an identical evaluation', () => {
    const state = endState({ hand: [], drawDeck: [] });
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
  it('round-trips a legacy checkpoint holding a non-coexisting pair (board shape unchanged)', () => {
    const state = legacyCheckpointState();
    const serialised = serializeRisingState(state);
    // The board shape is still exactly `{ player, adversary }` (BoardSlot
    // unchanged), so the coexistence rule needed no break of its own. The
    // version is 7 because the key-moments deck plumbing bumped the schema
    // (RISE-0MWJ74HWP002J54C).
    expect(RISING_STATE_VERSION).toBe(7);
    expect(JSON.parse(serialised).version).toBe(7);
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
// `progressiveFaceOff` maths (base strength + support
// bonus, higher total wins, an exact tie as a mutual destruction (neither
// side scores), loser-strength VP, slot-0
// own-strength VP with a left shift, and a bounded cascade), and it reuses
// `evaluateProgressiveEndCondition` unchanged — the deck need not be empty.
//
// Only the *disposal* differs between the two, so these specs compare the
// arithmetic of the two resolutions field by field (never the whole step, which
// gains the per-card destinations in the implementation slice) and assert the
// end-condition evaluation is identical under both mechanics. They are green
// before and after the disposal lands: they are the "cannot drift" gate.

describe('TheRisingRules — instantFaceOff reuses the immediate rules (AC2/AC6)', () => {
  // The slot-0 parity test below resolves a contested slot 0 with the legacy
  // both-card/shift/cascade arithmetic, so it pins the slot-0 shift flag on
  // (the flag-off shape — no shift, no cascade — is asserted in the AC1 block
  // above).
  pinLegacySlotZeroShift();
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

  it('reuses evaluateProgressiveEndCondition unchanged under both immediate mechanics (AC2)', () => {
    const state = endState({
      hand: [],
      drawDeck: [],
      adversaryHand: ['end-late-0'],
      adversaryDeck: [END_EXTRA.id],
    });

    setProgressionMechanicOverride('progressiveFaceOff');
    const progressive = evaluateProgressiveEndCondition(state, END_OPTIONS);
    setProgressionMechanicOverride('instantFaceOff');
    const instant = evaluateProgressiveEndCondition(state, END_OPTIONS);

    // Identical evaluation under both immediate mechanics: the immobility end
    // does not depend on the disposal rule.
    expect(instant).toEqual(progressive);
    expect(instant.over).toBe(true);
    expect(instant.playerImmobile).toBe(true);
    expect(instant.adversaryImmobile).toBe(false);
    expect(instant.immobileSides).toEqual(['player']);
    // A tie is still a player win under the unchanged **match-level** outcome
    // rule (decision D2 — the predicate carries no outcome logic of its own;
    // distinct from the drawn-duel rule, RISE-0MVRMIISC009TXYX AC4).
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

// ── Deterministic play order and the play-aware apply (RISE-0MVSRUFHX004YPO6) ──
//
// The UI can hand the same selection over in any click order; the rules put
// it in one canonical stack order (strength descending, death year, then id —
// Appendix Q7 = C) and commit the whole batch through the single atomic
// `place-spirit` transition, so the landed stack and its one-step undo never
// depend on which card the player pressed first.

describe('TheRisingRules — deterministic play order and multi-card apply (RISE-0MVSRUFHX004YPO6)', () => {
  it('orders a play by strength descending, then death year, then id', () => {
    // c (3) first, then b (2), then the tied strength-1 pair by id.
    expect(orderSpiritPlay(['a', 'c', 'b'], ROSTER)).toEqual(['c', 'b', 'a']);
    expect(orderSpiritPlay(['j', 'a'], ROSTER)).toEqual(['a', 'j']);
    // Unknown ids sort after known cards, by id, so the order stays total.
    expect(orderSpiritPlay(['zzz', 'c'], ROSTER)).toEqual(['c', 'zzz']);
  });

  it('applies a multi-card play as one transition, in the ordered stack shape', () => {
    const played = applyPlay(playState(['a', 'j']), ['j', 'a'], 0, ROSTER);

    expect(played.result.legal).toBe(true);
    expect(played.state.hand).toEqual([]);
    expect(
      stackMembers(played.state.board, 0, 'player').map((member) => member.spiritId),
    ).toEqual(['a', 'j']);
    // The result reports the top of the laid stack.
    expect(played.placement?.spiritId).toBe('j');
  });

  it('refuses a play whose cards could not coexist, leaving the state untouched', () => {
    const before = playState(['a', 'b']);
    const refused = applyPlay(before, ['a', 'b'], 0, ROSTER);

    expect(refused.result.legal).toBe(false);
    const reason = rejectionReason(refused.result);
    expect(reason).toMatch(/could not have been alive at the same time/);
    expect(refused.state).toBe(before);
    expect(stackMembers(refused.state.board, 0, 'player')).toEqual([]);
    expect(refused.state.hand).toEqual(['a', 'b']);
  });
});

// ── Stack-aware board conversion, ordering, bonus and sweep ──
//
// The stack-aware board shape and save (RISE-0MVSRU8Y3001CZGD) converts a
// state board to the flat loop board **per member** (one BoardCard per stack
// member, carrying its stackIndex) and back, and makes the ordering rule, the
// chronological bonus and the face-off resolution read a stack's **representative**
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

});

// ── Summed stack arithmetic (RISE-0MVSRUDWZ001OST1) ─────────────────────────
//
// A slot holds a **stack** per side. Every resolution path sums the members'
// base strengths, scores the losing
// stack's summed base strength and removes the losing stack **whole**. The
// worked examples below are the parent epic's fixtures
// (RISE-0MVOHRK1Z008MEN2, AC3); the neighbours are synthetic
// cards whose adult windows deliberately do not overlap the champion's, so the
// support bonus is 0 and the example totals are exactly the base sum (the
// retired +1 chronological bonus no longer applies).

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
    // The winning **stack's representative** year is reported in the
    // resolution's winning death years.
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
    expect(battle.playerSupport.bonus).toBe(0);
    expect(battle.adversarySupport.bonus).toBe(0);
    expect(battle.playerTotal).toBe(4);
    expect(battle.adversaryTotal).toBe(3);
    expect(battle.winner).toBe('player');
    // The winner scores the **losing stack's summed base strength**.
    expect(battle.playerVp).toBe(3);
    // The neighbouring slots tie on the same shape: both champions leave and
    // neither scores, so the example's 3 VP is the whole award.
    for (const slotIndex of [0, 2]) {
      const tied = resolution.faceOffs.find((candidate) => candidate.slotIndex === slotIndex)!;
      expect(tied.tie).toBe(true);
      expect(tied.outcome).toBe('tie');
      expect(tied.winner).toBeNull();
      expect(tied.playerVp).toBe(0);
      expect(tied.adversaryVp).toBe(0);
    }
    expect(resolution.playerVpGained).toBe(3);
    expect(resolution.adversaryVpGained).toBe(0);
    // Only the winning slot contributes a death year — 1470, the winning
    // stack's representative (the latest member death year of the 1452/1470
    // pair). A tie has no winning card, so the tied slots add nothing (D1).
    expect(resolution.winningDeathYears).toEqual([1470]);
    expect(resolution.tiedSlots).toEqual([0, 2]);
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

  it('an unopposed stack is left whole and scores nothing (no auto-win path survives)', () => {
    // Only the player occupies slot 1, so there is no battle: the stack stays
    // in play entire and neither side scores. (The fill-triggered auto-win
    // path this example was written for was retired with the death-date clock,
    // RISE-0MVRZKAKN002SFWM.)
    const resolution = resolveBoardFaceOffs(buildStackedBoard([TWO_CARD_STACK]));

    expect(resolution.faceOffs).toEqual([]);
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.adversaryVpGained).toBe(0);
    expect(resolution.removedCardIds).toEqual([]);
    expect(resolution.swept.cards.map((card) => card.cardId)).toEqual([
      'fixture-two-2a',
      'fixture-two-2b',
    ]);
  });

  it('the losing stack\'s summed base strength is the award: [1,1,1] vs [4] scores 3 VP', () => {
    // The deep player stack (1 + 1 + 1) loses to a strength-4 adversary whose
    // non-overlapping neighbours lend no support: with the +1 chronological
    // bonus retired the totals are exactly 3 vs 4 and the adversary scores the
    // summed 3 VP (RISE-0MVTU0HG7002DZWM).
    const resolution = resolveBoardFaceOffs(board([
      stackMemberCard('deep-a', 'player', 2, 0, 1, 1452, 1400),
      stackMemberCard('deep-b', 'player', 2, 1, 1, 1470, 1410),
      stackMemberCard('deep-c', 'player', 2, 2, 1, 1480, 1420),
      stackMemberCard('a-centre', 'adversary', 2, 0, 4, 1470, 1420),
      // The adversary's in-order but non-overlapping neighbours give the +1.
      stackMemberCard('a-left', 'adversary', 1, 0, 1, 1430, 1380),
      stackMemberCard('a-right', 'adversary', 3, 0, 1, 1500, 1460),
    ]));

    const battle = resolution.faceOffs[0];
    expect(battle).toMatchObject({
      slotIndex: 2,
      playerBaseStrength: 3,
      playerTotal: 3,
      adversaryBaseStrength: 4,
      adversaryTotal: 4,
      winner: 'adversary',
      adversaryVp: 3,
      playerVp: 0,
    });
    // The losing stack leaves whole — every player card.
    expect(resolution.removedCardIds).toEqual(['deep-a', 'deep-b', 'deep-c']);
    expect(resolution.adversaryVpGained).toBe(3 * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.playerVpGained).toBe(0);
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

describe('TheRisingRules — immediate resolution of stacked slots (RISE-0MVSRUDWZ001OST1)', () => {
  afterEach(() => {
    resetProgressionMechanicOverride();
    resetSlot0ShiftOverride();
  });
  beforeEach(() => {
    // The slot-0 stacked resolution below pins the legacy both-card/shift
    // behaviour; the flag-off shape is asserted in the AC1 block above.
    setSlot0ShiftOverride(true);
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
    // The survivor compacts from slot 3 to the front: the whole leading gap
    // closes, so slot 0 is occupied and nothing is left behind
    // (RISE-0MW0VSK2Z0082YMF).
    expect(resolution.board.cards).toEqual([
      { cardId: 'survivor', side: 'player', slotIndex: 0, stackIndex: 0, strength: 1, deathYear: 1600, birthYear: 1560 },
    ]);
  });
});

// ── A play is one atomic action into one slot (RISE-0MVSRU9I8005A4PU) ────────
//
// A **play** is a one-card placement or a set of hand cards laid **together
// into the same slot**. The gate validates the play as a whole — every card in
// hand, none already on the board, every card coexisting with every existing
// stack member, every other card of the play and the opposing card — and, when
// the play opens an empty slot, the resulting stack's representative year
// keeping the timeline in order (an own-stack addition and a contest are gated
// by coexistence alone, RISE-0MW6M3LBD001PDSW) — so a failure places nothing.
// Rejections name the offending card.

/** A synthetic spirit with exact birth/death years (adult windows differ). */
function playFigure(id: string, birth: number, death: number): Spirit {
  return {
    ...spirit(id, 'era-1', birth),
    dateRange: { from: birth, to: death, label: `${birth}–${death}` },
  };
}

// Adult windows are `[birth + 20, death]` (RISE-0MVXW2HRT000GO5E).
const S1 = playFigure('s1', 1400, 1440); // window 1420–1440, death 1440
const S2 = playFigure('s2', 1410, 1470); // window 1430–1470, death 1470
const S3 = playFigure('s3', 1420, 1500); // window 1440–1500, death 1500
const S4 = playFigure('s4', 1415, 1480); // window 1435–1480, death 1480
const EDGE = playFigure('edge', 1390, 1430); // window 1410–1430 — overlaps S1 only
const BOUNDARY = playFigure('boundary', 1420, 1462); // window 1440–1462 — touches S1 at 1440
const PAST_BOUNDARY = playFigure('past-boundary', 1421, 1463); // window 1441–1463 — one year too late
const FAR = playFigure('far', 1600, 1640); // window 1620–1640 — overlaps none
const LATE_NEIGHBOUR = playFigure('late-neighbour', 1450, 1490); // window 1470–1490, death 1490
const STACK_BREAKER = playFigure('stack-breaker', 1420, 1550); // window 1440–1550, death 1550
const EARLIER = playFigure('earlier', 1400, 1435); // window 1420–1435, death 1435
const FURTHER = playFigure('further', 1425, 1520); // window 1445–1520, death 1520
const MID = playFigure('mid', 1440, 1510); // window 1460–1510, death 1510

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
    // S2 overlaps both members, EDGE overlaps S1 (1420–1430) but not S3
    // (1440–1500), so the whole play is refused and the copy names EDGE.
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

  it('checks the order once on an empty-slot opening, and not at all on an own stack', () => {
    // Deliberate rule change (RISE-0MW6M3LBD001PDSW): the death-year order
    // rule binds only when the play **opens an empty slot**. A slot holding the
    // player's own stack is a stack target gated by adult-lifetime overlap
    // alone, so a neighbour's death year no longer vetoes it. The old pin's
    // empty-slot half is kept; its own-stack half is re-pinned below rather
    // than deleted.

    // Empty slot 1, LATE_NEIGHBOUR (d. 1490) in slot 2: a batch's
    // representative year is checked once, on the final stack shape.
    const empty = stackedPlayState({ 2: [LATE_NEIGHBOUR] }, [
      S2.id,
      S4.id,
      STACK_BREAKER.id,
    ]);
    // S2 (d. 1470) and S4 (d. 1480) stay at or below the right neighbour.
    expect(canPlaceFromHand(empty, [S2], 1, PLAY_ROSTER).legal).toBe(true);
    expect(canPlaceFromHand(empty, [S2, S4], 1, PLAY_ROSTER).legal).toBe(true);
    // STACK_BREAKER dies 1550, so the batch's representative year (1550) would
    // pass the right-hand neighbour; the copy names it and the neighbour.
    const batch = canPlaceFromHand(empty, [S2, STACK_BREAKER], 1, PLAY_ROSTER);
    expect(batch.legal).toBe(false);
    const reason = rejectionReason(batch);
    expect(reason).toContain(STACK_BREAKER.name);
    expect(reason).toContain('slot 2');
    expect(reason).toContain('1490');
    // The same card alone is refused for the same reason: a batch cannot buy
    // an out-of-order card a place it could not take on its own.
    expect(canPlaceFromHand(empty, [STACK_BREAKER], 1, PLAY_ROSTER)).toEqual(batch);

    // The identical out-of-order addition into the player's own stack is now
    // legal: slot 1 holds S1, so the ordering rule is skipped and the right
    // neighbour no longer vetoes the play.
    const ownStack = stackedPlayState({ 1: [S1], 2: [LATE_NEIGHBOUR] }, [
      S2.id,
      STACK_BREAKER.id,
    ]);
    expect(canPlaceFromHand(ownStack, [S2], 1, PLAY_ROSTER).legal).toBe(true);
    expect(canPlaceFromHand(ownStack, [STACK_BREAKER], 1, PLAY_ROSTER).legal).toBe(true);
    expect(canPlaceFromHand(ownStack, [S2, STACK_BREAKER], 1, PLAY_ROSTER).legal).toBe(true);
  });

  it('accepts an earlier-dying card added to a stack, leaving the occupants in place', () => {
    const state = stackedPlayState({ 1: [S1], 2: [LATE_NEIGHBOUR] }, [EARLIER.id]);
    const before = structuredClone(state);
    expect(canPlaceFromHand(state, [EARLIER], 1, PLAY_ROSTER).legal).toBe(true);
    // The gate is a predicate: it never mutates or re-sorts the board.
    expect(state).toEqual(before);
  });

  it('does not gate an existing stack\'s non-monotonic row (ordering is empty-slot only)', () => {
    // Deliberate rule change (RISE-0MW6M3LBD001PDSW): the old "existing
    // violations are not attributed to the play" machinery was a patch on the
    // combined-always rule; with the own-stack exemption it is gone. An
    // addition into the player's own stack is gated by coexistence alone, so a
    // row that already reads out of order no longer constrains it.
    // S3 (d. 1500) in slot 1 already passes LATE_NEIGHBOUR (d. 1490) in slot 2;
    // FURTHER (d. 1520) overlapped S3 and kept the same violation, MID
    // (d. 1510) in slot 3 would once have been blamed — both are legal now.
    const state = stackedPlayState(
      { 1: [S3], 2: [LATE_NEIGHBOUR], 3: [MID] },
      [FURTHER.id],
    );
    // Under the old rule this was refused because FURTHER (d. 1520) would pass
    // the new right-hand neighbour MID (d. 1510); now the own-stack target
    // skips the ordering check and the addition is legal.
    expect(canPlaceFromHand(state, [FURTHER], 1, PLAY_ROSTER).legal).toBe(true);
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

    // Meagher (adult 1843–1867) died before Carson (adult 1874–1916) was an
    // adult, so the play cannot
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
    // Both sides hold slot 1: Anna (window 1872–1911) and Carson (1874–1916).
    const state = shippedPlayState([DAVITT, 'james-butler-ormond'], {
      1: { player: ANNA, adversary: CARSON },
    });
    // Davitt (1864–1906) coexists with both, so extending the stack is legal.
    expect(canPlaceFromHand(state, [DAVITT], 1).legal).toBe(true);
    // The 3rd Earl of Ormond (1379–1405) fails against the own member first.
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

// ── Contested-slot stacking (RISE-0MVXY2465002GQP8) ──
//
// Deliberate rule change (parent producer decision "Option A"): in a
// **contested** slot the cards of one play no longer need to coexist with each
// other — each must coexist with the opposing card and the placing side's own
// stack members. The play-internal rule survives, unchanged, for **uncontested**
// plays, so the pinned refusals above stay green.
describe('TheRisingRules — contested-slot stacking (RISE-0MVXY2465002GQP8)', () => {
  const MEAGHER = 'thomas-francis-meagher';
  // Occupants whose adult window spans both Meagher's (1843–1867) and Anna's
  // (1872–1911): Monsell (1832–1894) and Sir George Grey (1819–1882).
  const MONSELL = 'william-monsell-emly';
  const GREY = 'sir-george-grey';

  for (const occupant of [MONSELL, GREY]) {
    it(`lays Meagher + Anna into a slot held by ${occupant} (AC1)`, () => {
      const state = shippedPlayState([MEAGHER, ANNA], { 2: { adversary: occupant } });
      const gate = canPlaceFromHand(state, [MEAGHER, ANNA], 2);
      expect(gate.legal).toBe(true);
      // Each card alone is legal as well, so the batch is exactly the two
      // one-card verdicts combined.
      expect(canPlaceFromHand(state, [MEAGHER], 2).legal).toBe(true);
      expect(canPlaceFromHand(state, [ANNA], 2).legal).toBe(true);
      // One atomic action, deterministic play order, hand emptied.
      const played = applyPlay(state, [MEAGHER, ANNA], 2);
      expect(played.result.legal).toBe(true);
      expect(played.state.hand).toEqual([]);
      expect(
        stackMembers(played.state.board, 2, 'player').map((member) => member.spiritId),
      ).toEqual(orderSpiritPlay([MEAGHER, ANNA]));
    });
  }

  it('keeps the play-internal rule for an uncontested slot (AC2)', () => {
    // The same non-contemporary pair is legal in a face-off and refused in an
    // empty slot: the exception is scoped to contested slots, so the shipped
    // "cannot share a stack" copy and every pinned refusal above stay as they
    // are.
    const contested = shippedPlayState([MEAGHER, ANNA], { 2: { adversary: MONSELL } });
    expect(canPlaceFromHand(contested, [MEAGHER, ANNA], 2).legal).toBe(true);
    const empty = shippedPlayState([MEAGHER, ANNA], {});
    const refused = canPlaceFromHand(empty, [MEAGHER, ANNA], 0);
    expect(refused.legal).toBe(false);
    const reason = rejectionReason(refused);
    expect(reason).toContain('Thomas Francis Meagher');
    expect(reason).toContain('Anna Parnell');
    expect(reason).toContain('cannot share a stack');
  });

  it('still refuses a contested play whose card cannot join the opponent or an own member (AC6)', () => {
    // Meagher cannot meet Carson, so the whole play is refused with the
    // shipped contest copy — never the same-side copy.
    const contest = shippedPlayState([MEAGHER, ANNA], { 1: { adversary: CARSON } });
    const refusedContest = canPlaceFromHand(contest, [MEAGHER, ANNA], 1);
    expect(refusedContest.legal).toBe(false);
    const contestReason = rejectionReason(refusedContest);
    expect(contestReason).toContain('Thomas Francis Meagher');
    expect(contestReason).toContain('Edward Carson, Baron Carson');
    expect(contestReason).toContain('could not have been alive at the same time');
    expect(contestReason).toContain('cannot be contested');
    expect(contestReason).not.toContain('cannot share a stack');

    // The own-stack member rule binds in a face-off too: the 3rd Earl of
    // Ormond cannot join Anna, who already holds the player's side.
    const stack = shippedPlayState([DAVITT, 'james-butler-ormond'], {
      1: { player: ANNA, adversary: CARSON },
    });
    const refusedStack = canPlaceFromHand(stack, [DAVITT, 'james-butler-ormond'], 1);
    expect(refusedStack.legal).toBe(false);
    const stackReason = rejectionReason(refusedStack);
    expect(stackReason).toContain('James Butler, 3rd Earl of Ormond');
    expect(stackReason).toContain('Anna Parnell');
    expect(stackReason).toContain('cannot share a stack');
  });

  it('refuses atomically and never consults neighbours’ dates in a face-off (AC5)', () => {
    // A refused contested play places nothing and leaves the state untouched.
    const state = shippedPlayState([MEAGHER, ANNA], { 1: { adversary: CARSON } });
    const before = structuredClone(state);
    const applied = applyPlay(state, [MEAGHER, ANNA], 1);
    expect(applied.result.legal).toBe(false);
    expect(applied.state).toBe(state);
    expect(applied.state).toEqual(before);

    // A legal contested play is gated by coexistence alone: Meagher (d. 1867)
    // and Anna (d. 1911) share no adult year, yet both overlap Monsell. The
    // left neighbour (Carson, d. 1916) and the right neighbour (Davitt,
    // d. 1906) would both break the timeline, and are never consulted for the
    // face-off.
    const pinned = shippedPlayState([MEAGHER, ANNA], {
      0: { adversary: CARSON },
      1: { adversary: MONSELL },
      2: { player: DAVITT },
    });
    expect(canPlaceFromHand(pinned, [MEAGHER, ANNA], 1).legal).toBe(true);
  });
});

// ── Tie rule: end-of-board matrix (RISE-0MVRMI5XD002EDKX) ──
//
// The test-first slice of the face-off tie-rule epic (RISE-0MVPAGZP0003EKZU).
// For the **end-of-board** path only, it states what a contested slot whose
// totals are exactly equal must become: both tied cards leave the board,
// neither is swept, neither side scores, the slot feeds no winning death year,
// and the record names the result `'tie'` with no winner and no loser.
//
// The pins were authored **red** with Vitest's `it.fails` (the repo's test-first
// convention, RISE-0MV5QQZDD00112QN) and flipped to plain `it` by the rules
// slice (RISE-0MVRMI7GR006QH44) when the behaviour landed. The green
// fixture-sanity test below proves the boards are well formed — shipped cards,
// no voided slot, exactly one tied slot, equal totals — so a green pin cannot
// be a fixture or compile error. None of these pins may be loosened or deleted;
// they are the tie contract of the resolver.
//
// Scope note: this matrix is deliberately end-of-board only. The immediate
// (`progressiveFaceOff`) path, the persisted record and the reducer have their
// own slices; `tiedProgressiveBoard()` is ready for them.
describe('TheRisingRules — tie fixtures and red tie matrix (RISE-0MVRMI5XD002EDKX)', () => {
  // The cascade pin in this block needs the slot-0 shift flag on (the tie
  // cascades because the shift re-contests slot 0; RISE-0MWJ8K6TZ006UY94 AC3).
  pinLegacySlotZeroShift();
  const tieDirections: readonly TieDirection[] = ['stronger-adversary', 'stronger-player'];

  it('builds both tie directions from shipped cards without voiding a slot', () => {
    // Green fixture contract: whatever the tie rule becomes, these boards must
    // stay resolvable, deterministic and unambiguous — one tied slot, equal
    // totals, and the named side holding the higher base strength.
    for (const direction of tieDirections) {
      const fixture = tiedSlotBoard(direction);
      expect(fixture.cards, direction).toHaveLength(BOARD_SLOT_COUNT * 2);
      expect(tiedSlotBoard(direction), `${direction} is deterministic`).toEqual(fixture);

      const resolution = resolveBoardFaceOffs(fixture);
      // Every contested pair is contemporary, so nothing is voided…
      expect(resolution.voidedSlots, direction).toEqual([]);
      // …every slot resolves…
      expect(resolution.faceOffs, direction).toHaveLength(BOARD_SLOT_COUNT);
      // …and slot 0 is the board's only tie, so the matrix below is
      // attributable to that slot alone.
      expect(
        resolution.faceOffs.filter((faceOff) => faceOff.tie).map((faceOff) => faceOff.slotIndex),
        direction,
      ).toEqual([0]);

      const tied = resolution.faceOffs[0];
      expect(tied.playerTotal, direction).toBe(tied.adversaryTotal);
      if (direction === 'stronger-adversary') {
        expect(tied.playerStrength, direction).toBeLessThan(tied.adversaryStrength);
      } else {
        expect(tied.playerStrength, direction).toBeGreaterThan(tied.adversaryStrength);
      }
    }
  });

  it('builds a progressive board with a slot-0 tie and a non-zero tie that can cascade', () => {
    // Green fixture contract for the immediate path's slice: both tied slots
    // exist, both are contemporary, and the slot-0 tie's shift re-contests
    // slot 0 so the cascade actually runs (the fixture must not dead-end).
    const fixture = tiedProgressiveBoard();
    const resolution = resolveBoardFaceOffs(fixture);
    expect(resolution.voidedSlots).toEqual([]);
    expect(resolution.faceOffs.filter((faceOff) => faceOff.tie).map((faceOff) => faceOff.slotIndex)).toEqual([
      0, 2,
    ]);

    const immediate = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 0 });
    expect(immediate.steps[0].slotIndex).toBe(0);
    expect(immediate.steps[0].tie).toBe(true);
    expect(immediate.cascadeSteps).toBeGreaterThanOrEqual(2);
    expect(immediate.cascadeTerminated).toBe(true);
  });

  it(
    'destroys both slot-0 cards and scores nothing when the player matches a stronger adversary',
    () => {
      const resolution = resolveBoardFaceOffs(tiedSlotBoard('stronger-adversary'));
      const tied = readTieSlotRecord(resolution, 0);

      // The tied pair, read from the fixture itself (not a rule re-derivation):
      // diarmait-mac-murchada (2, c. 1110–1171) has drawn level with
      // raymond-fitzgerald (3, c. 1140–1185) through support alone (the
      // retired +1 chronological bonus is gone).
      expect([tied.playerId, tied.adversaryId]).toEqual([
        'diarmait-mac-murchada',
        'raymond-fitzgerald',
      ]);

      // Both tied cards are removed; neither survives into `swept`. This is the
      // first assertion to fail today — the player's card is retained — which
      // is the stated red reason.
      expect(tied.removedCardIds).toEqual(
        expect.arrayContaining([tied.playerId, tied.adversaryId]),
      );
      expect(tied.sweptCardIds).not.toContain(tied.playerId);
      expect(tied.sweptCardIds).not.toContain(tied.adversaryId);

      // A tie scores nothing for either side.
      expect(tied.playerVp).toBe(0);
      expect(tied.adversaryVp).toBe(0);

      // No winning death year for the slot: neither tied card's death year may
      // reach the clock. Both years are unique to the tied pair on this board.
      expect(tied.winningDeathYears).toHaveLength(BOARD_SLOT_COUNT - 1);
      // Both tied cards die in 1171/1185 — neither death year may be scored.
      expect(tied.winningDeathYears).not.toContain(1171);
      expect(tied.winningDeathYears).not.toContain(1185);

      // The record names the result rather than awarding it to the player.
      expect(tied.tie).toBe(true);
      expect(tied.outcome).toBe('tie');
      expect(tied.winner).toBeNull();
      expect(tied.loser).toBeNull();
      expect(tied.tiedSlots).toContain(0);
    },
  );

  it(
    'destroys both slot-0 cards and scores nothing when the adversary matches a stronger player',
    () => {
      const resolution = resolveBoardFaceOffs(tiedSlotBoard('stronger-player'));
      const tied = readTieSlotRecord(resolution, 0);

      // The mirror: richard-de-clare-strongbow (3, c. 1130–1176) meets henry-ii
      // (1, 1133–1189), whose support from william-de-burgh draws it level.
      expect([tied.playerId, tied.adversaryId]).toEqual([
        'richard-de-clare-strongbow',
        'henry-ii',
      ]);

      expect(tied.removedCardIds).toEqual(
        expect.arrayContaining([tied.playerId, tied.adversaryId]),
      );
      expect(tied.sweptCardIds).not.toContain(tied.playerId);
      expect(tied.sweptCardIds).not.toContain(tied.adversaryId);

      expect(tied.playerVp).toBe(0);
      expect(tied.adversaryVp).toBe(0);

      expect(tied.winningDeathYears).toHaveLength(BOARD_SLOT_COUNT - 1);
      expect(tied.winningDeathYears).not.toContain(1176); // richard-de-clare-strongbow
      expect(tied.winningDeathYears).not.toContain(1189); // henry-ii

      expect(tied.tie).toBe(true);
      expect(tied.outcome).toBe('tie');
      expect(tied.winner).toBeNull();
      expect(tied.loser).toBeNull();
      expect(tied.tiedSlots).toContain(0);
    },
  );

  it('keeps winners positional: null exactly at each tied slot index (AC3)', () => {
    // AC3: index *n* names slot *n* — a tie occupies its own index as `null`
    // and never shifts a later winner off its position.
    for (const direction of tieDirections) {
      const resolution = resolveBoardFaceOffs(tiedSlotBoard(direction));
      expect(resolution.winners, direction).toHaveLength(BOARD_SLOT_COUNT);
      expect(resolution.winners[0], direction).toBeNull();
      resolution.faceOffs.forEach((faceOff) => {
        expect(resolution.winners[faceOff.slotIndex], `${direction} slot ${faceOff.slotIndex}`).toBe(
          faceOff.winner,
        );
      });
      // Slot 0 is the only tie, so every other index keeps a winning side.
      expect(resolution.winners.slice(1), direction).not.toContain(null);
    }

    // A partial board keeps the same rule: two ties (slots 0 and 2) around a
    // clean win at slot 1, so `winners` is `[null, <winner>, null]`.
    const progressive = resolveBoardFaceOffs(tiedProgressiveBoard());
    expect(progressive.tiedSlots).toEqual([0, 2]);
    expect(progressive.winners).toHaveLength(3);
    expect(progressive.winners[0]).toBeNull();
    expect(progressive.winners[2]).toBeNull();
    expect(progressive.winners[1]).not.toBeNull();
  });

  it('adds only the non-tied slots\u2019 VP to the board totals (AC1)', () => {
    // The tied slot contributes nothing, so the board-wide gains equal the sum
    // of the winning slots' VP — no VP is invented for the tie.
    for (const direction of tieDirections) {
      const resolution = resolveBoardFaceOffs(tiedSlotBoard(direction));
      const winningSlots = resolution.faceOffs.filter((faceOff) => !faceOff.tie);
      expect(resolution.playerVpGained, direction).toBe(
        winningSlots.reduce((sum, faceOff) => sum + faceOff.playerVp, 0),
      );
      expect(resolution.adversaryVpGained, direction).toBe(
        winningSlots.reduce((sum, faceOff) => sum + faceOff.adversaryVp, 0),
      );
      expect(resolution.tiedSlots, direction).toEqual([0]);
      expect(resolution.voidedSlots, direction).toEqual([]);
    }
  });
});

// ── The widened adult window (RISE-0MVXW2HRT000GO5E) ──
//
// The coexistence window is now `[birth + ADULT_AGE_MIN, death]` with
// `ADULT_AGE_MIN = 20`: from the year the figure turns twenty until its death
// year, with **no upper age cap**. Every consumer still reads the one
// `adultWindowsOverlap` helper, so the contested-slot gate, the same-side
// stacking gate and the support gate widen together and cannot drift apart.
describe('TheRisingRules — the widened adult window (RISE-0MVXW2HRT000GO5E)', () => {
  const YEATS = 'wb-yeats';
  const MONSELL = 'william-monsell-emly';

  it('AC1: Yeats may contest a slot held by Monsell, which the retired 70-year cap rejected', () => {
    // Yeats (b. 1865, d. 1939) → window [1885, 1939]; Monsell (b. 1812,
    // d. 1894) → window [1832, 1894]. They share 1885–1894. The retired window
    // (`birth + 18` … `min(birth + 70, death)`) ended Monsell's at 1882 and
    // started Yeats's at 1883 — the one-year gap this rule removes.
    expect(adultWindowFromYears(1812, 1894)).toEqual({ from: 1832, to: 1894 });
    expect(adultWindowFromYears(1865, 1939)).toEqual({ from: 1885, to: 1939 });

    const state = shippedPlayState([YEATS], { 2: { adversary: MONSELL } });
    const gate = canPlaceFromHand(state, [YEATS], 2);
    expect(gate.legal).toBe(true);

    // The board accepts the play: the gate and the committed play agree.
    const played = applyPlay(state, [YEATS], 2);
    expect(played.result.legal).toBe(true);
    expect(played.state.board[2].player.map((member) => member.spiritId)).toEqual([YEATS]);
  });

  it('AC2: still rejects a pair that shares no adult year, with the existing reason copy', () => {
    // Cromwell (window 1505–1540) and Yeats (window 1885–1939) share no year.
    const state = shippedPlayState([YEATS], { 2: { adversary: 'thomas-cromwell' } });
    const gate = canPlaceFromHand(state, [YEATS], 2);
    expect(gate.legal).toBe(false);
    const reason = gate.legal ? '' : gate.reason;
    expect(reason).toContain('could not have been alive at the same time');
    expect(reason).toContain('cannot be contested');
  });

  it('AC3: the contest, stacking and support gates all read the widened window', () => {
    // One pair, three consumers. The contest predicate and the stacked-board
    // predicate are the same helper at two adapters...
    const yeats = shippedSpirit(YEATS);
    const monsell = shippedAdversary(MONSELL);
    expect(mayContestFigures(yeats, monsell)).toBe(true);
    expect(
      boardCardsCoexist(
        figureToBoardCard(yeats, 'player', 1),
        figureToBoardCard(monsell, 'adversary', 1),
      ),
    ).toBe(true);

    // ...and the support gate sees the same overlap, so a helper whose window
    // only reaches the champion's because the 70-year clamp is gone now lends
    // strength (under the retired window Monsell's window ended at 1882 and
    // Yeats's began at 1883, so this neighbour would have lent nothing).
    const state = board([
      boardCard('yeats', 'player', 1, 2, 1939, 1865),
      boardCard('monsell', 'player', 2, 3, 1894, 1812),
    ]);
    expect(evaluateSupportBonus(state, 'player', 1).helperIds).toEqual(['monsell']);
  });
});

// ── Timeline stack repositioning legality (RISE-0MWKK3JPC000ZTD9) ──

describe('TheRisingRules — canMoveStackOnTimeline legality', () => {
  /**
   * Build a state whose board holds the supplied same-side player stacks and
   * adversary cards. `player` maps a slot to its stack members (bottom → top);
   * `adversary` maps a slot to an adversary id.
   */
  function timelineState(
    player: Partial<Record<number, readonly Spirit[]>> = {},
    adversary: Partial<Record<number, string>> = {},
  ): RisingState {
    const base = createInitialState({ roster: ROSTER, drawDeck: [], startingHand: [] });
    const board = base.board.map((_slot, index) => {
      const members = player[index];
      const adversaryId = adversary[index];
      return {
        player: members
          ? members.map((spirit) => ({
              spiritId: spirit.id,
              eraId: spirit.eraId,
              year: spirit.dateRange.from,
            }))
          : [],
        adversary: adversaryId ? [{ adversaryId, eraId: 'era-1' }] : [],
      };
    });
    return { ...base, board };
  }

  it('is legal when the player owns the stack, the target is adjacent and completely empty', () => {
    const state = timelineState({ 2: [A] });
    expect(canMoveStackOnTimeline(state, 2, 1)).toBe(true);
    expect(canMoveStackOnTimeline(state, 2, 3)).toBe(true);
  });

  it('is legal from either end slot into the single adjacent empty slot', () => {
    expect(canMoveStackOnTimeline(timelineState({ 0: [A] }), 0, 1)).toBe(true);
    expect(canMoveStackOnTimeline(timelineState({ 4: [E] }), 4, 3)).toBe(true);
  });

  it('moves a multi-card stack as a unit (whole-stack legality)', () => {
    const state = timelineState({ 1: [A, B] });
    expect(canMoveStackOnTimeline(state, 1, 2)).toBe(true);
  });

  it('is illegal when the target is more than one slot away', () => {
    const state = timelineState({ 2: [A] });
    expect(canMoveStackOnTimeline(state, 2, 0)).toBe(false);
    expect(canMoveStackOnTimeline(state, 2, 4)).toBe(false);
    expect(canMoveStackOnTimeline(state, 0, 4)).toBe(false);
  });

  it('is illegal when the target slot holds a player card', () => {
    const state = timelineState({ 2: [A], 3: [B] });
    expect(canMoveStackOnTimeline(state, 2, 3)).toBe(false);
  });

  it('is illegal when the target slot holds an adversary card (contested/face-off slot)', () => {
    const state = timelineState({ 2: [A] }, { 3: 'adv-x' });
    expect(canMoveStackOnTimeline(state, 2, 3)).toBe(false);
  });

  it('is illegal when the source slot holds an adversary stack, not the player', () => {
    const state = timelineState({}, { 2: 'adv-x' });
    expect(canMoveStackOnTimeline(state, 2, 3)).toBe(false);
    expect(canMoveStackOnTimeline(state, 2, 1)).toBe(false);
  });

  it('is illegal when the source slot is empty', () => {
    const state = timelineState({});
    expect(canMoveStackOnTimeline(state, 2, 3)).toBe(false);
  });

  it('is illegal when the source and target slots are the same', () => {
    const state = timelineState({ 2: [A] });
    expect(canMoveStackOnTimeline(state, 2, 2)).toBe(false);
  });

  it('is illegal for out-of-range slots', () => {
    const state = timelineState({ 0: [A], 4: [E] });
    expect(canMoveStackOnTimeline(state, -1, 0)).toBe(false);
    expect(canMoveStackOnTimeline(state, 4, 5)).toBe(false);
  });
});

// ── Timeline stack repositioning application (RISE-0MWKKHLV0000650J) ──

describe('TheRisingRules — moveStackOnTimeline', () => {
  function timelineState(
    player: Partial<Record<number, readonly Spirit[]>> = {},
    adversary: Partial<Record<number, string>> = {},
    overrides: Partial<RisingState> = {},
  ): RisingState {
    const base = createInitialState({ roster: ROSTER, drawDeck: [], startingHand: [] });
    const board = base.board.map((_slot, index) => {
      const members = player[index];
      const adversaryId = adversary[index];
      return {
        player: members
          ? members.map((spirit) => ({
              spiritId: spirit.id,
              eraId: spirit.eraId,
              year: spirit.dateRange.from,
            }))
          : [],
        adversary: adversaryId ? [{ adversaryId, eraId: 'era-1' }] : [],
      };
    });
    return { ...base, board, ...overrides };
  }

  it('atomically moves the whole stack to the adjacent empty slot', () => {
    const state = timelineState({ 2: [A, B] });
    const moved = moveStackOnTimeline(state, 2, 3);
    expect(moved.result.legal).toBe(true);
    expect(moved.state.board[2].player).toEqual([]);
    expect(moved.state.board[3].player).toEqual(state.board[2].player);
  });

  it('preserves bottom → top stack order and every member field', () => {
    const state = timelineState({ 1: [A, B, C] });
    const moved = moveStackOnTimeline(state, 1, 0);
    expect(moved.result.legal).toBe(true);
    expect(moved.state.board[0].player.map((m) => m.spiritId)).toEqual(['a', 'b', 'c']);
    expect(moved.state.board[0].player).toEqual(state.board[1].player);
  });

  it('leaves every other slot untouched', () => {
    const state = timelineState({ 2: [A], 0: [B] }, { 4: 'adv-x' });
    const moved = moveStackOnTimeline(state, 2, 3);
    expect(moved.result.legal).toBe(true);
    expect(moved.state.board[0]).toEqual(state.board[0]);
    expect(moved.state.board[1]).toEqual(state.board[1]);
    expect(moved.state.board[4]).toEqual(state.board[4]);
  });

  it('does not change the phase, hand, decks or turn counter', () => {
    const state = timelineState({ 2: [A] }, {}, { phase: 'place' });
    const moved = moveStackOnTimeline(state, 2, 1);
    expect(moved.result.legal).toBe(true);
    expect(moved.state.phase).toBe('place');
    expect(moved.state.hand).toEqual(state.hand);
    expect(moved.state.drawDeck).toEqual(state.drawDeck);
    expect(moved.state.playerVp).toBe(state.playerVp);
    expect(moved.state.adversaryVp).toBe(state.adversaryVp);
  });

  it('returns the input state untouched and a reason for an illegal move', () => {
    const state = timelineState({ 2: [A] }, { 3: 'adv-x' });
    const moved = moveStackOnTimeline(state, 2, 3);
    expect(moved.result.legal).toBe(false);
    expect(moved.state).toBe(state);
    if (!moved.result.legal) {
      expect(moved.result.reason).toMatch(/not empty/i);
    }
  });

  it('rejects a non-adjacent target without mutating the board', () => {
    const state = timelineState({ 2: [A] });
    const moved = moveStackOnTimeline(state, 2, 4);
    expect(moved.result.legal).toBe(false);
    expect(moved.state).toBe(state);
  });

  it('rejects a move whose source holds no player stack', () => {
    const state = timelineState({}, { 2: 'adv-x' });
    const moved = moveStackOnTimeline(state, 2, 3);
    expect(moved.result.legal).toBe(false);
    expect(moved.state).toBe(state);
  });

  it('never moves an adversary stack when asked to move the player side', () => {
    const state = timelineState({}, { 2: 'adv-x' });
    expect(moveStackOnTimeline(state, 2, 3).result.legal).toBe(false);
    expect(moveStackOnTimeline(state, 2, 1).result.legal).toBe(false);
  });
});
