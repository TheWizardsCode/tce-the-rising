import { describe, expect, it } from 'vitest';
import { ADVERSARIES, ROSTER } from '../../src/TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  HAND_CAP,
  RISING_PHASES,
  RISING_START_YEAR,
  RISING_STATE_VERSION,
  STARTING_HAND_SIZE,
  adversaryAtSlot,
  canDraw,
  createAdversaryDeck,
  createInitialState,
  createSpiritDrawDeck,
  deserializeRisingState,
  drawCard,
  isAdversarySlotFree,
  isBoardFull,
  isRisingPhase,
  isRisingState,
  isSlotFree,
  isValidSlotIndex,
  playerAtSlot,
  serializeRisingState,
  transition,
  type RisingState,
  type SpiritPlacement,
} from '../../src/TheRisingState';

const SPIRIT_ID = 'diarmait-mac-murchada';
const OTHER_SPIRIT_ID = 'ruaidri-ua-conchobair';
const ADVERSARY_ID = 'henry-ii';

function placement(spiritId: string, year: number): SpiritPlacement {
  const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
  return { spiritId, eraId: spirit?.eraId ?? 'unknown', year };
}

/** A fresh state with an explicit draw deck `{ front, ...rest }`. */
function drawDeckState(deck: string[]): RisingState {
  return createInitialState({ drawDeck: deck });
}

/** A fresh state whose board slot `0` already holds the given player card. */
function playerAt(state: RisingState, spiritId: string, slotIndex: number): RisingState {
  const board = state.board.map((slot, index) =>
    index === slotIndex ? { ...slot, player: placement(spiritId, 1110) } : slot,
  );
  return { ...state, board };
}

describe('TheRisingState — v4 initial state (AC1)', () => {
  it('creates a serialisable idle state', () => {
    const state = createInitialState();
    expect(state.version).toBe(RISING_STATE_VERSION);
    expect(state.phase).toBe('idle');
    expect(state.clock).toBe(RISING_START_YEAR);
    expect(state.turn).toBe(0);
    expect(state.gameOver).toBe(false);
    expect(state.board).toHaveLength(BOARD_SLOT_COUNT);
    expect(state.board.every((slot) => slot.player === null && slot.adversary === null)).toBe(true);
    // The difficulty preset is dropped from state v4 (RISE-0MV9MDUKS005BRMH).
    expect('difficulty' in state).toBe(false);
  });

  it('models the shared 5-slot board with per-side occupancy', () => {
    const state = createInitialState({ seed: 'board-shape' });
    expect(state.board).toHaveLength(BOARD_SLOT_COUNT);
    expect(BOARD_SLOT_COUNT).toBe(5);
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      expect(state.board[slot]).toMatchObject({ player: null, adversary: null });
    }
  });

  it('deals a starting hand of three from the draw deck and keeps the rest', () => {
    const state = createInitialState({ seed: 'hand-deal' });
    expect(state.hand).toHaveLength(STARTING_HAND_SIZE);
    expect(new Set(state.hand).size).toBe(STARTING_HAND_SIZE);
    expect(state.drawDeck.length + state.hand.length).toBe(ROSTER.spirits.length);
    const all = [...state.drawDeck, ...state.hand];
    expect(new Set(all)).toEqual(new Set(ROSTER.spirits.map((spirit) => spirit.id)));
  });

  it('deals deterministically for the same seed and differently for another', () => {
    const first = createInitialState({ seed: 'same-seed' });
    const second = createInitialState({ seed: 'same-seed' });
    const other = createInitialState({ seed: 'a-different-seed' });
    expect(first.hand).toEqual(second.hand);
    expect(first.drawDeck).toEqual(second.drawDeck);
    expect(first.hand).not.toEqual(other.hand);
  });

  it('honours explicit draw deck and starting hand overrides', () => {
    const state = createInitialState({ drawDeck: ['a', 'b', 'c', 'd'], startingHand: ['a'] });
    expect(state.hand).toEqual(['a']);
    expect(state.drawDeck).toEqual(['b', 'c', 'd']);
  });

  it('initialises the adversary hand and deck under the confirmed cap', () => {
    const state = createInitialState({ seed: 'adversary-schema' });
    expect(state.adversaryDeck).toHaveLength(ADVERSARIES.length - STARTING_HAND_SIZE);
    expect(state.adversaryHand).toHaveLength(STARTING_HAND_SIZE);
    expect(state.activeAdversaryId).toBeNull();
    expect(state.adversaryVp).toBe(0);
    expect(state.playerVp).toBe(0);
    expect(state.adversaryHand.length).toBeLessThanOrEqual(HAND_CAP);
  });

  it('honours explicit adversary deck and hand overrides', () => {
    const state = createInitialState({ adversaryDeck: ['a', 'b', 'c'], adversaryHand: ['a'] });
    expect(state.adversaryHand).toEqual(['a']);
    expect(state.adversaryDeck).toEqual(['b', 'c']);
  });
});

describe('TheRisingState — v4 free draw (AC1/AC2)', () => {
  it('exposes the confirmed board width and hand cap as named constants', () => {
    expect(BOARD_SLOT_COUNT).toBe(5);
    expect(HAND_CAP).toBe(5);
    expect(STARTING_HAND_SIZE).toBe(3);
  });

  it('allows drawing while the deck holds a card and the hand is below the cap', () => {
    expect(canDraw(['a', 'b'], ['c', 'd']).legal).toBe(true);
    expect(canDraw([], ['c', 'd']).legal).toBe(true);
    expect(canDraw(['a', 'b', 'c', 'd'], ['e']).legal).toBe(true);
  });

  it('rejects a draw when the hand is at the cap of 5 (must place first)', () => {
    const atCap = canDraw(['a', 'b', 'c', 'd', 'e'], ['f']);
    expect(atCap.legal).toBe(false);
    if (!atCap.legal) {
      expect(atCap.reason).toContain('cap');
    }
  });

  it('rejects a draw when the deck is empty', () => {
    const empty = canDraw(['a'], []);
    expect(empty.legal).toBe(false);
    if (!empty.legal) {
      expect(empty.reason).toContain('empty');
    }
  });

  it('drawCard moves the front deck card into the hand for free', () => {
    const result = drawCard(['a', 'b'], ['c', 'd', 'e']);
    expect(result.result.legal).toBe(true);
    expect(result.drawn).toBe('c');
    expect(result.hand).toEqual(['a', 'b', 'c']);
    expect(result.deck).toEqual(['d', 'e']);
  });

  it('drawCard is pure: it never mutates the inputs', () => {
    const hand = ['a'];
    const deck = ['b', 'c'];
    const result = drawCard(hand, deck);
    expect(hand).toEqual(['a']);
    expect(deck).toEqual(['b', 'c']);
    expect(result.hand).not.toBe(hand);
    expect(result.deck).not.toBe(deck);
  });

  it('drawCard leaves everything untouched on an illegal draw', () => {
    const atCap = drawCard(['a', 'b', 'c', 'd', 'e'], ['f']);
    expect(atCap.result.legal).toBe(false);
    expect(atCap.drawn).toBeNull();
    expect(atCap.hand).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(atCap.deck).toEqual(['f']);

    const emptyDeck = drawCard(['a'], []);
    expect(emptyDeck.result.legal).toBe(false);
    expect(emptyDeck.drawn).toBeNull();
    expect(emptyDeck.deck).toEqual([]);
  });

  it('free-draw semantics: no resource fields are touched, only the deck and hand', () => {
    const result = drawCard(['a'], ['b']);
    expect(result).toMatchObject({
      hand: ['a', 'b'],
      deck: [],
      drawn: 'b',
    });
    expect(result.result).toEqual({ legal: true });
  });
});

describe('TheRisingState — v4 phase state machine (AC3)', () => {
  it('lists the confirmed phases: idle, draw, place, board-resolution, game-over', () => {
    expect(RISING_PHASES).toEqual([
      'idle',
      'draw',
      'place',
      'board-resolution',
      'game-over',
    ]);
    for (const phase of RISING_PHASES) {
      expect(isRisingPhase(phase)).toBe(true);
    }
    expect(isRisingPhase('teleporting')).toBe(false);
  });

  it('runs the free draw chain idle → draw and moves the card into hand', () => {
    const initial = drawDeckState([SPIRIT_ID]);
    const drawn = transition(initial, { type: 'draw' });
    expect(drawn.result.legal).toBe(true);
    expect(drawn.state.phase).toBe('draw');
    expect(drawn.state.hand).toContain(SPIRIT_ID);
    expect(drawn.state.drawDeck).toEqual([]);
  });

  it('rejects a draw from an empty deck and an out-of-phase draw', () => {
    const empty = drawDeckState([]);
    const emptyDraw = transition(empty, { type: 'draw' });
    expect(emptyDraw.result.legal).toBe(false);
    expect(emptyDraw.state).toBe(empty);

    const drawn = transition(drawDeckState([SPIRIT_ID, OTHER_SPIRIT_ID]), { type: 'draw' });
    const second = transition(drawn.state, { type: 'draw' });
    expect(second.result.legal).toBe(false);
    expect(second.state).toBe(drawn.state);
  });

  it('places a hand card onto the board and moves to the place phase', () => {
    const state = createInitialState({ startingHand: [SPIRIT_ID, OTHER_SPIRIT_ID] });
    const placed = transition(state, {
      type: 'place-spirit',
      slotIndex: 0,
      placement: placement(SPIRIT_ID, 1110),
    });
    expect(placed.result.legal).toBe(true);
    expect(placed.state.phase).toBe('place');
    expect(placed.state.board[0].player?.spiritId).toBe(SPIRIT_ID);
    expect(placed.state.hand).toEqual([OTHER_SPIRIT_ID]);
    expect(placed.state.lastPlacedSpiritId).toBe(SPIRIT_ID);
  });

  it('enters board-resolution when the last slot fills both sides', () => {
    const state = createInitialState({
      startingHand: ['p0', 'p1', 'p2', 'p3', 'p4'],
      adversaryHand: ['a0', 'a1', 'a2', 'a3', 'a4'],
      drawDeck: [],
      adversaryDeck: [],
    });
    let next = state;
    for (let slot = 0; slot < BOARD_SLOT_COUNT - 1; slot += 1) {
      next = transition(next, {
        type: 'place-spirit',
        slotIndex: slot,
        placement: placement(`p${slot}`, 1100 + slot),
      }).state;
      next = transition(next, {
        type: 'adversary-play',
        slotIndex: slot,
        placement: { adversaryId: `a${slot}`, eraId: 'era' },
      }).state;
    }
    const last = transition(next, {
      type: 'place-spirit',
      slotIndex: BOARD_SLOT_COUNT - 1,
      placement: placement('p4', 1300),
    }).state;
    expect(last.phase).toBe('place');
    const full = transition(last, {
      type: 'adversary-play',
      slotIndex: BOARD_SLOT_COUNT - 1,
      placement: { adversaryId: 'a4', eraId: 'era' },
    }).state;
    expect(full.phase).toBe('board-resolution');
    expect(isBoardFull(full.board)).toBe(true);
  });

  it('settles the round back to idle after board resolution', () => {
    const state = createInitialState({
      startingHand: ['p0', 'p1', 'p2', 'p3', 'p4'],
      adversaryHand: ['a0', 'a1', 'a2', 'a3', 'a4'],
      drawDeck: [],
      adversaryDeck: [],
    });
    let next = state;
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      next = transition(next, {
        type: 'place-spirit',
        slotIndex: slot,
        placement: placement(`p${slot}`, 1100 + slot),
      }).state;
      next = transition(next, {
        type: 'adversary-play',
        slotIndex: slot,
        placement: { adversaryId: `a${slot}`, eraId: 'era' },
      }).state;
    }
    expect(next.phase).toBe('board-resolution');
    const resolved = transition(next, { type: 'resolve-board' });
    expect(resolved.result.legal).toBe(true);
    expect(resolved.state.phase).toBe('idle');
    expect(resolved.state.gameOver).toBe(false);
  });

  it('rejects placements of cards not in hand and occupied slots', () => {
    const state = createInitialState({ startingHand: [SPIRIT_ID] });
    const notInHand = transition(state, {
      type: 'place-spirit',
      slotIndex: 0,
      placement: placement(OTHER_SPIRIT_ID, 1116),
    });
    expect(notInHand.result.legal).toBe(false);
    expect(notInHand.state).toBe(state);

    const occupied = playerAt(state, SPIRIT_ID, 0);
    const clash = transition(occupied, {
      type: 'place-spirit',
      slotIndex: 0,
      placement: placement(SPIRIT_ID, 1110),
    });
    expect(clash.result.legal).toBe(false);
    expect(clash.state).toBe(occupied);
  });

  it('rejects an adversary play out of hand and an occupied adversary slot', () => {
    const state = createInitialState({ adversaryHand: [ADVERSARY_ID] });
    const notInHand = transition(state, {
      type: 'adversary-play',
      slotIndex: 0,
      placement: { adversaryId: 'strongbow', eraId: 'era' },
    });
    expect(notInHand.result.legal).toBe(false);
    expect(notInHand.state).toBe(state);

    const occupied: RisingState = {
      ...state,
      board: state.board.map((slot, index) =>
        index === 0 ? { ...slot, adversary: { adversaryId: 'strongbow', eraId: 'era' } } : slot,
      ),
      adversaryHand: state.adversaryHand.filter((id) => id !== 'strongbow'),
    };
    const clash = transition(occupied, {
      type: 'adversary-play',
      slotIndex: 0,
      placement: { adversaryId: ADVERSARY_ID, eraId: 'norman-lordship' },
    });
    expect(clash.result.legal).toBe(false);
    expect(clash.state).toBe(occupied);
  });

  it('rejects out-of-phase events with a structured LegalityResult', () => {
    const idle = createInitialState();
    const badCases: Array<Parameters<typeof transition>[1]> = [
      { type: 'resolve-board' },
      { type: 'end-game' },
    ];
    for (const event of badCases) {
      const result = transition(idle, event);
      expect(result.result.legal, (event as { type: string }).type).toBe(false);
      expect(result.state).toBe(idle);
    }
  });

  it('ends the game only after the board resolves', () => {
    const idle = createInitialState();
    expect(transition(idle, { type: 'end-game' }).result.legal).toBe(false);

    const state = createInitialState({
      startingHand: ['p0', 'p1', 'p2', 'p3', 'p4'],
      adversaryHand: ['a0', 'a1', 'a2', 'a3', 'a4'],
      drawDeck: [],
      adversaryDeck: [],
    });
    let next = state;
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      next = transition(next, {
        type: 'place-spirit',
        slotIndex: slot,
        placement: placement(`p${slot}`, 1100 + slot),
      }).state;
      next = transition(next, {
        type: 'adversary-play',
        slotIndex: slot,
        placement: { adversaryId: `a${slot}`, eraId: 'era' },
      }).state;
    }
    expect(next.phase).toBe('board-resolution');

    const over = transition(next, { type: 'end-game' });
    expect(over.result.legal).toBe(true);
    expect(over.state.phase).toBe('game-over');
    expect(over.state.gameOver).toBe(true);

    const again = transition(over.state, { type: 'end-game' });
    expect(again.result.legal).toBe(false);

    const drawAfter = transition(over.state, { type: 'draw' });
    expect(drawAfter.result.legal).toBe(false);
  });
});

describe('TheRisingState — shared-board helpers (AC1)', () => {
  it('bounds slots to the five-slot board', () => {
    expect(isValidSlotIndex(0)).toBe(true);
    expect(isValidSlotIndex(BOARD_SLOT_COUNT - 1)).toBe(true);
    expect(isValidSlotIndex(BOARD_SLOT_COUNT)).toBe(false);
    expect(isValidSlotIndex(-1)).toBe(false);
    expect(isValidSlotIndex(1.5)).toBe(false);
  });

  it('reports occupancy per side', () => {
    const state = createInitialState();
    expect(isSlotFree(state.board, 2)).toBe(true);
    expect(isAdversarySlotFree(state.board, 2)).toBe(true);
    expect(playerAtSlot(state.board, 2)).toBeNull();
    expect(adversaryAtSlot(state.board, 2)).toBeNull();

    const withPlayer = playerAt(state, SPIRIT_ID, 2);
    expect(isSlotFree(withPlayer.board, 2)).toBe(false);
    expect(isAdversarySlotFree(withPlayer.board, 2)).toBe(true);
    expect(playerAtSlot(withPlayer.board, 2)?.spiritId).toBe(SPIRIT_ID);
    expect(playerAtSlot(withPlayer.board, 9)).toBeNull();
  });

  it('is never full when a side is missing', () => {
    expect(isBoardFull(createInitialState().board)).toBe(false);
  });
});

describe('TheRisingState — v4 serialisation and legacy rejection (AC4)', () => {
  it('bumps the state version to 4', () => {
    expect(RISING_STATE_VERSION).toBe(4);
    const state = createInitialState({ seed: 'v4-schema' });
    expect(state.version).toBe(RISING_STATE_VERSION);
  });

  it('round-trips a mid-turn state', () => {
    const drawn = transition(drawDeckState([SPIRIT_ID]), { type: 'draw' }).state;
    const restored = deserializeRisingState(serializeRisingState(drawn));
    expect(restored).toEqual(drawn);
    expect(isRisingState(restored)).toBe(true);
  });

  it('round-trips a state carrying a placed card and a face-off record', () => {
    const placed = transition(
      createInitialState({ startingHand: [SPIRIT_ID] }),
      { type: 'place-spirit', slotIndex: 4, placement: placement(SPIRIT_ID, 1110) },
    ).state;
    const withFaceOff: RisingState = {
      ...placed,
      lastFaceOff: {
        slotIndex: 4,
        spiritId: 'diarmait-mac-murchada',
        adversaryId: 'henry-ii',
        spiritStrength: 2,
        placementBonus: 1,
        playerTotal: 3,
        adversaryTotal: 3,
        playerWon: true,
        loserRemoved: 'adversary',
        playerVp: 3,
        adversaryVp: 0,
        direction: 'player-play',
      },
    };
    const restored = deserializeRisingState(serializeRisingState(withFaceOff));
    expect(restored).toEqual(withFaceOff);
    expect(isRisingState(restored)).toBe(true);
  });

  it('rejects malformed payloads', () => {
    expect(() => deserializeRisingState('not json')).toThrow(/not valid JSON/);
    expect(() => deserializeRisingState('{"phase":"idle"}')).toThrow(/structure does not match/);
    expect(isRisingState(null)).toBe(false);
    expect(isRisingState({ ...createInitialState(), phase: 'teleporting' })).toBe(false);
    expect(isRisingState({ ...createInitialState(), version: RISING_STATE_VERSION + 1 })).toBe(false);
  });

  it('rejects a legacy v3 payload carrying the retired fields', () => {
    const legacy = {
      ...createInitialState({ seed: 'legacy', drawDeck: [] }),
      // v3 fields: per-side timelines, Memory/Insight economy.
      timeline: [{ spiritId: 'a', eraId: 'era', year: 1100, slotIndex: 0 }],
      placedSpiritIds: ['a'],
      targetSpiritIds: ['a'],
      adversaryTimeline: [{ adversaryId: 'x', eraId: 'era', slotIndex: 0 }],
      memory: 10,
      maxMemory: 10,
      insight: 0,
      insightTarget: 45,
      activeSpiritId: null,
      activeTestimonyIndex: null,
      adversaryDeck: [],
    };
    expect(isRisingState(legacy)).toBe(false);
    expect(() => deserializeRisingState(serializeRisingState(legacy as RisingState))).toThrow(
      /structure does not match/,
    );
  });

  it('rejects a v4 payload still carrying the dropped difficulty field', () => {
    // The difficulty preset is removed from state v4 (RISE-0MV9MDUKS005BRMH):
    // a payload that keeps it must fail the structural guard, not load silently.
    const withDifficulty = {
      ...createInitialState({ seed: 'difficulty' }),
      difficulty: 'easy',
    };
    expect(isRisingState(withDifficulty)).toBe(false);
    expect(() =>
      deserializeRisingState(serializeRisingState(withDifficulty as RisingState)),
    ).toThrow(/structure does not match/);
  });

  it('rejects payloads missing the board, hands or decks', () => {
    const state = createInitialState({ seed: 'guard' });
    const { board: _board, ...noBoard } = state;
    expect(isRisingState(noBoard)).toBe(false);

    const { hand: _hand, ...noHand } = state;
    expect(isRisingState(noHand)).toBe(false);

    const { drawDeck: _drawDeck, ...noDeck } = state;
    expect(isRisingState(noDeck)).toBe(false);
  });

  it('rejects payloads whose board is not exactly five slots', () => {
    const state = createInitialState({ seed: 'short' });
    expect(isRisingState({ ...state, board: state.board.slice(0, 4) })).toBe(false);
  });

  it('builds the decks as permutations without mutating the sources', () => {
    const spiritDeck = createSpiritDrawDeck('permute-me');
    expect(spiritDeck).toHaveLength(ROSTER.spirits.length);
    expect(new Set(spiritDeck)).toEqual(new Set(ROSTER.spirits.map((spirit) => spirit.id)));

    const adversary = ADVERSARIES;
    const before = adversary.map((card) => card.id);
    const adversaryDeck = createAdversaryDeck('permute-me', adversary);
    expect(adversaryDeck).toHaveLength(adversary.length);
    expect(new Set(adversaryDeck)).toEqual(new Set(before));
    expect(adversary.map((card) => card.id)).toEqual(before);
  });
});
