import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ADVERSARIES, ROSTER, deathYear } from '../../src/TheRisingContent';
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
  isSideFull,
  isSlotFree,
  isValidSlotIndex,
  playerAtSlot,
  serializeRisingState,
  stackDepth,
  stackMembers,
  stackRepresentativeDeathYear,
  stackStrength,
  topOfStack,
  transition,
  type RisingPhase,
  type RisingState,
  type SlotResolution,
  type SlotPlacement,
  type SpiritPlacement,
  type PerSideSupport,
} from '../../src/TheRisingState';
import {
  canPlaceFromHand,
  foldImmediateResolution,
  resolveImmediateFaceOffs,
  stateBoardToLoopBoard,
} from '../../src/TheRisingRules';
import {
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';

/** An empty per-side support read-out (no eligible helpers). */
const EMPTY_SUPPORT: PerSideSupport = {
  helpers: [],
  helperIds: [],
  totalStrength: 0,
  bonus: 0,
};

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
    index === slotIndex ? { ...slot, player: [placement(spiritId, 1110)] } : slot,
  );
  return { ...state, board };
}

/** A committed adversary-placement record for a hand adversary. */
function adversaryPlacement(adversaryId: string) {
  return { adversaryId, eraId: 'test-era' };
}

/** A state whose board slot already holds the given adversary card. */
function adversaryAt(state: RisingState, adversaryId: string, slotIndex: number): RisingState {
  const board = state.board.map((slot, index) =>
    index === slotIndex ? { ...slot, adversary: [adversaryPlacement(adversaryId)] } : slot,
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
    expect(state.board.every((slot) => slot.player.length === 0 && slot.adversary.length === 0)).toBe(true);
    // The difficulty preset is dropped from state v4 (RISE-0MV9MDUKS005BRMH).
    expect('difficulty' in state).toBe(false);
  });

  it('models the shared 5-slot board with per-side occupancy', () => {
    const state = createInitialState({ seed: 'board-shape' });
    expect(state.board).toHaveLength(BOARD_SLOT_COUNT);
    expect(BOARD_SLOT_COUNT).toBe(5);
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      expect(state.board[slot]).toMatchObject({ player: [], adversary: [] });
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
  it('lists the confirmed phases: idle, draw, place, discard, grace, board-resolution, game-over', () => {
    expect(RISING_PHASES).toEqual([
      'idle',
      'draw',
      'place',
      'discard',
      'grace',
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
    expect(topOfStack(placed.state.board, 0, 'player')?.spiritId).toBe(SPIRIT_ID);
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
    // p4 fills the player's fifth slot while the adversary side is still
    // open: the round enters the placement-only grace phase (side-full
    // end-of-round trigger), not a plain place phase.
    expect(last.phase).toBe('grace');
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

  it('rejects an adversary play out of hand and an adversary slot it cannot join', () => {
    const state = createInitialState({ adversaryHand: [ADVERSARY_ID] });
    const notInHand = transition(state, {
      type: 'adversary-play',
      slotIndex: 0,
      placement: { adversaryId: 'strongbow', eraId: 'era' },
    });
    expect(notInHand.result.legal).toBe(false);
    expect(notInHand.state).toBe(state);

    // Stacking (RISE-0MVSRUDCV0061WH0) makes an own-occupied slot a **legal**
    // target when the cards could have been alive at the same time, so this
    // fixture holds a figure Henry II could never have met: Gerard Lake
    // (d. 1808) against Henry II (adult window 1151–1189). The whole play is
    // refused and the state is untouched.
    const occupied: RisingState = {
      ...state,
      board: state.board.map((slot, index) =>
        index === 0 ? { ...slot, adversary: [{ adversaryId: 'gerard-lake', eraId: 'era' }] } : slot,
      ),
    };
    const clash = transition(occupied, {
      type: 'adversary-play',
      slotIndex: 0,
      placement: { adversaryId: ADVERSARY_ID, eraId: 'norman-lordship' },
    });
    expect(clash.result.legal).toBe(false);
    if (!clash.result.legal) {
      expect(clash.result.reason).toMatch(/alive at the same time/);
    }
    expect(clash.state).toBe(occupied);
  });

describe('TheRisingState — ordered adversary placement (RISE-0MVLJDVY600636W9 AC1)', () => {
  it('rejects a play that would reverse the adversary row, leaving the state untouched', () => {
    // Gerard Lake (d. 1808) sits in slot 0, so Strongbow (d. 1176) in a later
    // slot would make the adversary's own row decrease left → right: illegal,
    // exactly like an occupied slot (a structured rejection, state untouched).
    const placed = adversaryAt(
      createInitialState({ adversaryHand: ['strongbow'] }),
      'gerard-lake',
      0,
    );
    const rejected = transition(placed, {
      type: 'adversary-play',
      slotIndex: 1,
      placement: adversaryPlacement('strongbow'),
    });

    expect(rejected.result.legal).toBe(false);
    expect(rejected.state).toBe(placed);
    const reason = rejected.result.legal ? '' : rejected.result.reason;
    expect(reason).toMatch(/timeline must stay in order/);
    expect(reason).toMatch(/slot 0/);
    // The rejection is not occupancy: slot 1 is free on the adversary side.
    expect(isAdversarySlotFree(placed.board, 1)).toBe(true);
  });

  it('accepts an ordered play across gaps and an equal-death-year neighbour', () => {
    // Strongbow (d. 1176) in slot 0 and Gerard Lake (d. 1808) nowhere: a play
    // into slot 4 leaves gaps and keeps the row non-decreasing.
    const gapped = createInitialState({ adversaryHand: ['gerard-lake'] });
    const acrossGap = transition(adversaryAt(gapped, 'strongbow', 0), {
      type: 'adversary-play',
      slotIndex: 4,
      placement: adversaryPlacement('gerard-lake'),
    });
    expect(acrossGap.result.legal).toBe(true);
    expect(topOfStack(acrossGap.state.board, 4, 'adversary')?.adversaryId).toBe('gerard-lake');

    // John Beresford and Charles Cornwallis both died in 1805: equal death
    // years never break the order (mirroring the +1 bonus's own rule).
    const equalYears = createInitialState({ adversaryHand: ['charles-cornwallis'] });
    const adjacentEqual = transition(adversaryAt(equalYears, 'john-beresford', 1), {
      type: 'adversary-play',
      slotIndex: 2,
      placement: adversaryPlacement('charles-cornwallis'),
    });
    expect(adjacentEqual.result.legal).toBe(true);
    expect(topOfStack(adjacentEqual.state.board, 2, 'adversary')?.adversaryId).toBe(
      'charles-cornwallis',
    );
  });

  it('accepts an ordered play between two placed adversary cards', () => {
    // Strongbow (d. 1176) ≤ Henry II (d. 1189) ≤ Gerard Lake (d. 1808).
    const state = adversaryAt(
      adversaryAt(createInitialState({ adversaryHand: ['henry-ii'] }), 'strongbow', 0),
      'gerard-lake',
      4,
    );
    const played = transition(state, {
      type: 'adversary-play',
      slotIndex: 2,
      placement: adversaryPlacement('henry-ii'),
    });

    expect(played.result.legal).toBe(true);
    expect(topOfStack(played.state.board, 2, 'adversary')?.adversaryId).toBe('henry-ii');
  });

  it('rejects a play left of a player card that died later (shared timeline)', () => {
    // The shared timeline reads left → right across both sides, so Wolfe Tone
    // (d. 1798) in slot 0 and Henry II (d. 1189) in slot 1 would be an
    // anachronism even though the adversary's own row is empty
    // (RISE-0MVNZXRMZ001EZTC).
    const state = playerAt(
      createInitialState({ adversaryHand: ['henry-ii'] }),
      'wolfe-tone',
      0,
    );
    const rejected = transition(state, {
      type: 'adversary-play',
      slotIndex: 1,
      placement: adversaryPlacement('henry-ii'),
    });

    expect(rejected.result.legal).toBe(false);
    expect(rejected.state).toBe(state);
    const reason = rejected.result.legal ? '' : rejected.result.reason;
    expect(reason).toMatch(/timeline must stay in order/);
    expect(reason).toMatch(/slot 0/);
    expect(reason).toMatch(/1798/);
  });

  it('rejects a play right of a player card that died earlier (shared timeline)', () => {
    // Diarmait Mac Murchada (d. 1171) in slot 3; King John (d. 1216) in slot 2
    // would read 1216 → 1171 across the shared timeline.
    const state = playerAt(
      createInitialState({ adversaryHand: ['king-john'] }),
      'diarmait-mac-murchada',
      3,
    );
    const rejected = transition(state, {
      type: 'adversary-play',
      slotIndex: 2,
      placement: adversaryPlacement('king-john'),
    });

    expect(rejected.result.legal).toBe(false);
    expect(rejected.state).toBe(state);
    const reason = rejected.result.legal ? '' : rejected.result.reason;
    expect(reason).toMatch(/timeline must stay in order/);
    expect(reason).toMatch(/slot 3/);
  });

  it('accepts equal death years and gaps across the shared timeline', () => {
    // John de Courcy (d. 1219) and William Marshal (d. 1219) share a death
    // year: equal years never break the order, on one side or across sides.
    const equalYears = playerAt(
      createInitialState({ adversaryHand: ['william-marshal'] }),
      'john-de-courcy',
      1,
    );
    const adjacentEqual = transition(equalYears, {
      type: 'adversary-play',
      slotIndex: 2,
      placement: adversaryPlacement('william-marshal'),
    });
    expect(adjacentEqual.result.legal).toBe(true);
    expect(topOfStack(adjacentEqual.state.board, 2, 'adversary')?.adversaryId).toBe('william-marshal');

    // Diarmait Mac Murchada (d. 1171) in slot 0, Henry II (d. 1189) into slot 2:
    // the empty slot 1 is a legal gap across the shared timeline.
    const gapped = playerAt(
      createInitialState({ adversaryHand: ['henry-ii'] }),
      'diarmait-mac-murchada',
      0,
    );
    const acrossGap = transition(gapped, {
      type: 'adversary-play',
      slotIndex: 2,
      placement: adversaryPlacement('henry-ii'),
    });
    expect(acrossGap.result.legal).toBe(true);
    expect(topOfStack(acrossGap.state.board, 2, 'adversary')?.adversaryId).toBe('henry-ii');
  });

  it('exempts a same-slot player occupant from the shared-timeline order', () => {
    // John de Courcy (d. 1219) occupies slot 2; Henry II (d. 1189) contests it.
    // The own-slot occupant never constrains (a coexistence-gated contest
    // pair) — the two adult windows overlap, so the play is legal.
    const state = playerAt(
      createInitialState({ adversaryHand: ['henry-ii'] }),
      'john-de-courcy',
      2,
    );
    const played = transition(state, {
      type: 'adversary-play',
      slotIndex: 2,
      placement: adversaryPlacement('henry-ii'),
    });

    expect(played.result.legal).toBe(true);
    expect(topOfStack(played.state.board, 2, 'adversary')?.adversaryId).toBe('henry-ii');
  });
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

// ── Stack-aware board shape and save (RISE-0MVSRU8Y3001CZGD) ──
//
// The card-stacking epic (RISE-0MVOHRK1Z008MEN2) makes a slot hold an ordered
// **stack** of same-side placements. This child changes the shape, the
// save/load contract and the occupancy semantics; the eligibility gate, the
// face-off arithmetic and the visuals land in later children, so these tests
// pin only what this item owns.

describe('TheRisingState — stack-aware board slots (RISE-0MVSRU8Y3001CZGD)', () => {
  /** A state with a two-member player stack at slot 0 and a two-member
   * adversary stack at slot 1. */
  function stackedState(): RisingState {
    const state = createInitialState({ drawDeck: [], startingHand: [] });
    const board = state.board.map((slot, index) => {
      if (index === 0) {
        return { ...slot, player: [placement(SPIRIT_ID, 1110), placement(OTHER_SPIRIT_ID, 1130)] };
      }
      if (index === 1) {
        return {
          ...slot,
          adversary: [adversaryPlacement(ADVERSARY_ID), adversaryPlacement('william-marshal')],
        };
      }
      return slot;
    });
    return { ...state, board };
  }

  it('stores an ordered list of placements per side instead of a single placement', () => {
    const state = stackedState();
    expect(
      stackMembers(state.board, 0, 'player').map((member) => member.spiritId),
    ).toEqual([SPIRIT_ID, OTHER_SPIRIT_ID]);
    expect(stackDepth(state.board, 0, 'player')).toBe(2);
    expect(stackMembers(state.board, 0, 'adversary')).toEqual([]);
    expect(stackDepth(state.board, 0, 'adversary')).toBe(0);
    expect(stackDepth(state.board, 1, 'adversary')).toBe(2);
    expect(stackDepth(state.board, 1, 'player')).toBe(0);
  });

  it('exposes the top of a stack as the most recently stacked member', () => {
    const state = stackedState();
    expect(topOfStack(state.board, 0, 'player')?.spiritId).toBe(OTHER_SPIRIT_ID);
    expect(topOfStack(state.board, 0, 'adversary')).toBeNull();
    expect(topOfStack(state.board, 1, 'adversary')?.adversaryId).toBe('william-marshal');
    expect(topOfStack(state.board, 9, 'player')).toBeNull();
  });

  it('reads the stack strength as the sum of the member base strengths', () => {
    const spirit = (id: string) => ROSTER.spirits.find((candidate) => candidate.id === id)!;
    const adversary = (id: string) => ADVERSARIES.find((candidate) => candidate.id === id)!;
    const state = stackedState();
    expect(stackStrength(state.board, 0, 'player')).toBe(
      spirit(SPIRIT_ID).strength + spirit(OTHER_SPIRIT_ID).strength,
    );
    expect(stackStrength(state.board, 1, 'adversary')).toBe(
      adversary(ADVERSARY_ID).strength + adversary('william-marshal').strength,
    );
    expect(stackStrength(state.board, 2, 'player')).toBe(0);
  });

  it('surfaces the representative death year as max(member deathYear) via one accessor', () => {
    const spirit = (id: string) => ROSTER.spirits.find((candidate) => candidate.id === id)!;
    const state = stackedState();
    const expected = Math.max(
      deathYear(spirit(SPIRIT_ID)),
      deathYear(spirit(OTHER_SPIRIT_ID)),
    );
    expect(stackRepresentativeDeathYear(state.board, 0, 'player')).toBe(expected);
    expect(stackRepresentativeDeathYear(state.board, 0, 'adversary')).toBeNull();
  });

  it('counts a stack as one occupant per side — fullness keeps five occupied slots, not five cards', () => {
    // Five occupied player slots, one of them a two-member stack: the side is
    // full (5 occupied slots) even though 6 cards sit on its side.
    const state = createInitialState({ drawDeck: [], startingHand: [] });
    const board = state.board.map((slot, index) =>
      index === 0
        ? { ...slot, player: [placement(SPIRIT_ID, 1110), placement(OTHER_SPIRIT_ID, 1130)] }
        : { ...slot, player: [placement('strongbow', 1100 + index)] },
    );
    const playerFull = { ...state, board };
    expect(isSideFull(playerFull.board, 'player')).toBe(true);
    expect(isBoardFull(playerFull.board)).toBe(false);

    // Five occupied adversary slots with a two-member stack also exist: both
    // sides full stays `isBoardFull` regardless of stack depth.
    const both = {
      ...state,
      board: board.map((slot, index) =>
        index === 1
          ? { ...slot, adversary: [adversaryPlacement(ADVERSARY_ID), adversaryPlacement('clare')] }
          : { ...slot, adversary: [adversaryPlacement('de-lacy')] },
      ),
    };
    expect(isSideFull(both.board, 'adversary')).toBe(true);
    expect(isBoardFull(both.board)).toBe(true);

    // A stack never makes a side with an empty slot full.
    const withEmptySlot = board.map((slot, index) =>
      index === BOARD_SLOT_COUNT - 1 ? { player: [], adversary: [] } : slot,
    );
    expect(isSideFull(withEmptySlot, 'player')).toBe(false);
  });

  it('triggers the grace phase on five occupied slots, not five cards, when a slot is stacked', () => {
    // The player holds four occupied slots — one of them a two-member stack —
    // and the adversary still has a free slot plus a card in hand, so the
    // final placement fills the player side (five slots, six cards) and enters
    // grace exactly as it does without stacking (parent AC4,
    // RISE-0MVSRU8Y3001CZGD).
    const base = createInitialState({
      startingHand: ['p4'],
      adversaryHand: ['a4'],
      drawDeck: [],
      adversaryDeck: [],
    });
    const board = base.board.map((_slot, index) => {
      if (index === 4) {
        // Both sides keep slot 4 free: the player's placement fills its own
        // side while the adversary side still has room for its grace turn.
        return { player: [], adversary: [] };
      }
      if (index === 0) {
        return {
          player: [placement('p0', 1100), placement('p0b', 1150)],
          adversary: [adversaryPlacement(`a${index}`)],
        };
      }
      return {
        player: [placement(`p${index}`, 1100 + index)],
        adversary: [adversaryPlacement(`a${index}`)],
      };
    });
    const state: RisingState = { ...base, board };
    expect(isSideFull(state.board, 'player')).toBe(false);
    expect(isSideFull(state.board, 'adversary')).toBe(false);

    const triggered = transition(state, {
      type: 'place-spirit',
      slotIndex: 4,
      placement: placement('p4', 1300),
    });
    expect(triggered.result.legal).toBe(true);
    expect(triggered.state.phase).toBe('grace');
    expect(stackDepth(triggered.state.board, 4, 'player')).toBe(1);
    expect(stackDepth(triggered.state.board, 0, 'player')).toBe(2);
  });

  it('keeps the per-side placement helpers null on an empty stack and the free slots honest', () => {
    const state = stackedState();
    expect(playerAtSlot(state.board, 0)?.spiritId).toBe(OTHER_SPIRIT_ID);
    expect(isSlotFree(state.board, 0)).toBe(false);
    expect(isSlotFree(state.board, 2)).toBe(true);
    expect(isAdversarySlotFree(state.board, 1)).toBe(false);
    expect(isAdversarySlotFree(state.board, 4)).toBe(true);
  });
});

describe('TheRisingState — stack-aware save/load (dual shape, RISE-0MVSRU8Y3001CZGD)', () => {
  /** A state with a two-member player stack at slot 0 and a two-member
   * adversary stack at slot 1. */
  function stackedState(): RisingState {
    const state = createInitialState({ drawDeck: [], startingHand: [] });
    const board = state.board.map((slot, index) => {
      if (index === 0) {
        return { ...slot, player: [placement(SPIRIT_ID, 1110), placement(OTHER_SPIRIT_ID, 1130)] };
      }
      if (index === 1) {
        return {
          ...slot,
          adversary: [adversaryPlacement(ADVERSARY_ID), adversaryPlacement('william-marshal')],
        };
      }
      return slot;
    });
    return { ...state, board };
  }

  it('writes the array form for every side', () => {
    const state = stackedState();
    const parsed = JSON.parse(serializeRisingState(state)) as { board: unknown[] };
    expect(Array.isArray(parsed.board[0])).toBe(false);
    const slot = parsed.board[0] as Record<string, unknown>;
    expect(Array.isArray(slot.player)).toBe(true);
    expect(Array.isArray(slot.adversary)).toBe(true);
    expect((slot.player as unknown[]).length).toBe(2);
  });

  it('normalises a legacy single-placement payload to one-card stacks', () => {
    const base = createInitialState({ drawDeck: [], startingHand: [] });
    const legacy = {
      ...base,
      board: base.board.map((_slot, index) => ({
        player: index === 0 ? placement(SPIRIT_ID, 1110) : null,
        adversary: index === 1 ? adversaryPlacement(ADVERSARY_ID) : null,
      })),
    };
    expect(isRisingState(legacy)).toBe(true);
    const restored = deserializeRisingState(serializeRisingState(legacy as unknown as RisingState));
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      expect(stackDepth(restored.board, slot, 'player')).toBe(slot === 0 ? 1 : 0);
      expect(stackDepth(restored.board, slot, 'adversary')).toBe(slot === 1 ? 1 : 0);
    }
    expect(topOfStack(restored.board, 0, 'player')?.spiritId).toBe(SPIRIT_ID);
    expect(topOfStack(restored.board, 1, 'adversary')?.adversaryId).toBe(ADVERSARY_ID);
  });

  it('round-trips a multi-member stack through serialize/deserialize preserving order', () => {
    const state = stackedState();
    const restored = deserializeRisingState(serializeRisingState(state));
    expect(restored).toEqual(state);
    expect(
      stackMembers(restored.board, 0, 'player').map((member) => member.spiritId),
    ).toEqual([SPIRIT_ID, OTHER_SPIRIT_ID]);
    expect(
      stackMembers(restored.board, 1, 'adversary').map((member) => member.adversaryId),
    ).toEqual([ADVERSARY_ID, 'william-marshal']);
  });

  it('accepts both slot shapes in isRisingState and rejects malformed ones', () => {
    const base = createInitialState({ drawDeck: [], startingHand: [] });
    expect(isRisingState(stackedState())).toBe(true);

    const objectForm = {
      ...base,
      board: base.board.map((_slot, index) => ({
        player: index === 0 ? placement(SPIRIT_ID, 1110) : null,
        adversary: index === 2 ? adversaryPlacement(ADVERSARY_ID) : null,
      })),
    };
    expect(isRisingState(objectForm)).toBe(true);

    const malformed = {
      ...base,
      board: base.board.map((_slot, index) => ({
        player: index === 0 ? [placement(SPIRIT_ID, 1110), null] : null,
        adversary: [],
      })),
    };
    expect(isRisingState(malformed)).toBe(false);
  });

  it('keeps RISING_STATE_VERSION at 4 (additive extension, no migration hook)', () => {
    expect(RISING_STATE_VERSION).toBe(4);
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

// ── Side-full end-of-round trigger + placement-only grace phase ──
//
// Parent RISE-0MVCG55LR0095AJJ (AC1/AC2): as soon as one side fills all five
// of its own board slots, the opponent takes one final placement-only turn
// (`grace`), then the round resolves; a placement that fills both sides keeps
// the existing end-of-board resolution with no grace; an empty-handed
// opponent resolves immediately with no grace action.

describe('TheRisingState — per-side fullness predicate (AC1)', () => {
  it('is false until one side holds a card in all five slots', () => {
    const empty = createInitialState();
    expect(isSideFull(empty.board, 'player')).toBe(false);
    expect(isSideFull(empty.board, 'adversary')).toBe(false);
  });

  it('reports a side full only when every one of its five slots is occupied', () => {
    let state = createInitialState({
      startingHand: ['p0', 'p1', 'p2', 'p3', 'p4'],
      drawDeck: [],
    });
    for (let slot = 0; slot < BOARD_SLOT_COUNT - 1; slot += 1) {
      state = playerAt(state, `p${slot}`, slot);
    }
    expect(isSideFull(state.board, 'player')).toBe(false);
    const full = playerAt(state, 'p4', BOARD_SLOT_COUNT - 1);
    expect(isSideFull(full.board, 'player')).toBe(true);
    // The other side is untouched: it is not full.
    expect(isSideFull(full.board, 'adversary')).toBe(false);
  });

  it('is symmetric: the adversary side fills independently of the player side', () => {
    const base = createInitialState({ adversaryHand: ['a0', 'a1', 'a2', 'a3', 'a4'] });
    const partial = {
      ...base,
      board: base.board.map((slot, index) =>
        index < BOARD_SLOT_COUNT - 1
          ? { ...slot, adversary: [{ adversaryId: `a${index}`, eraId: 'era' }] }
          : slot,
      ),
    } as RisingState;
    expect(isSideFull(partial.board, 'adversary')).toBe(false);
    const full = {
      ...partial,
      board: partial.board.map((slot, index) =>
        index === BOARD_SLOT_COUNT - 1
          ? { ...slot, adversary: [{ adversaryId: 'a4', eraId: 'era' }] }
          : slot,
      ),
    } as RisingState;
    expect(isSideFull(full.board, 'adversary')).toBe(true);
    expect(isSideFull(full.board, 'player')).toBe(false);
  });
});

/** A state with both sides one slot short of full (player and adversary both hold 4). */
function nearFullBoard(): RisingState {
  let state = createInitialState({
    startingHand: ['p0', 'p1', 'p2', 'p3', 'p4'],
    adversaryHand: ['a0', 'a1', 'a2', 'a3', 'a4'],
    drawDeck: [],
    adversaryDeck: [],
  });
  for (let slot = 0; slot < BOARD_SLOT_COUNT - 1; slot += 1) {
    state = transition(state, {
      type: 'place-spirit',
      slotIndex: slot,
      placement: placement(`p${slot}`, 1100 + slot),
    }).state;
    state = transition(state, {
      type: 'adversary-play',
      slotIndex: slot,
      placement: { adversaryId: `a${slot}`, eraId: 'era' },
    }).state;
  }
  return state;
}

describe('TheRisingState — side-full trigger enters the grace phase (AC1)', () => {
  it('enters grace when the player fills its side while the adversary still has a free slot', () => {
    const near = nearFullBoard();
    expect(isSideFull(near.board, 'player')).toBe(false);
    const triggered = transition(near, {
      type: 'place-spirit',
      slotIndex: BOARD_SLOT_COUNT - 1,
      placement: placement('p4', 1300),
    });
    expect(triggered.result.legal).toBe(true);
    expect(triggered.state.phase).toBe('grace');
    expect(isSideFull(triggered.state.board, 'player')).toBe(true);
    expect(isSideFull(triggered.state.board, 'adversary')).toBe(false);
  });

  it('enters grace symmetrically when the adversary fills its side first', () => {
    const near = nearFullBoard();
    const triggered = transition(near, {
      type: 'adversary-play',
      slotIndex: BOARD_SLOT_COUNT - 1,
      placement: { adversaryId: 'a4', eraId: 'era' },
    });
    expect(triggered.result.legal).toBe(true);
    expect(triggered.state.phase).toBe('grace');
    expect(isSideFull(triggered.state.board, 'adversary')).toBe(true);
    expect(isSideFull(triggered.state.board, 'player')).toBe(false);
  });

  it('runs the existing end-of-board resolution directly when the placement fills both sides (no grace)', () => {
    // Fixture: the adversary side is already full; the player's placement
    // completes the player's fifth slot — both sides full at once.
    const base = createInitialState({ startingHand: ['p4'], drawDeck: [] });
    const state: RisingState = {
      ...base,
      phase: 'place',
      board: base.board.map((_, index) => ({
        player: index === BOARD_SLOT_COUNT - 1 ? [] : [placement(`p${index}`, 1100 + index)],
        adversary: [{ adversaryId: `a${index}`, eraId: 'era' }],
      })),
    };
    const placed = transition(state, {
      type: 'place-spirit',
      slotIndex: BOARD_SLOT_COUNT - 1,
      placement: placement('p4', 1300),
    });
    expect(placed.result.legal).toBe(true);
    expect(placed.state.phase).toBe('board-resolution');
    expect(isBoardFull(placed.state.board)).toBe(true);
  });
});

describe('TheRisingState — grace phase is placement-only (AC2)', () => {
  it('rejects a draw at the rules level during the grace turn', () => {
    const near = nearFullBoard(); // adversary filled its side → player's grace turn
    const grace = transition(near, {
      type: 'adversary-play',
      slotIndex: BOARD_SLOT_COUNT - 1,
      placement: { adversaryId: 'a4', eraId: 'era' },
    }).state;
    expect(grace.phase).toBe('grace');

    const draw = transition(grace, { type: 'draw' });
    expect(draw.result.legal).toBe(false);
    if (!draw.result.legal) {
      expect(draw.result.reason).toMatch(/placement/);
    }
    expect(draw.state).toBe(grace);
  });

  it('rejects ending the turn during grace (only placements are legal)', () => {
    const near = nearFullBoard();
    const grace = transition(near, {
      type: 'adversary-play',
      slotIndex: BOARD_SLOT_COUNT - 1,
      placement: { adversaryId: 'a4', eraId: 'era' },
    }).state;
    const ended = transition(grace, { type: 'end-turn' });
    expect(ended.result.legal).toBe(false);
    expect(ended.state).toBe(grace);
  });

  it('gives the opponent exactly one final placement and then resolves the round', () => {
    // Player filled its side first → the adversary's single final placement.
    const near = nearFullBoard();
    const grace = transition(near, {
      type: 'place-spirit',
      slotIndex: BOARD_SLOT_COUNT - 1,
      placement: placement('p4', 1300),
    }).state;
    expect(grace.phase).toBe('grace');

    const final = transition(grace, {
      type: 'adversary-play',
      slotIndex: BOARD_SLOT_COUNT - 1,
      placement: { adversaryId: 'a4', eraId: 'era' },
    });
    expect(final.result.legal).toBe(true);
    // The round resolves after that one placement.
    expect(final.state.phase).toBe('board-resolution');
    expect(isBoardFull(final.state.board)).toBe(true);

    // Exactly one final placement: no further placement is accepted in grace.
    const again = transition(final.state, { type: 'adversary-play', slotIndex: 0, placement: { adversaryId: 'a0', eraId: 'era' } });
    expect(again.result.legal).toBe(false);
    expect(again.state).toBe(final.state);
  });

  it('accepts the opponent placement when the adversary filled first (player grace turn)', () => {
    const near = nearFullBoard();
    const grace = transition(near, {
      type: 'adversary-play',
      slotIndex: BOARD_SLOT_COUNT - 1,
      placement: { adversaryId: 'a4', eraId: 'era' },
    }).state;
    expect(grace.phase).toBe('grace');

    const final = transition(grace, {
      type: 'place-spirit',
      slotIndex: BOARD_SLOT_COUNT - 1,
      placement: placement('p4', 1300),
    });
    expect(final.result.legal).toBe(true);
    expect(final.state.phase).toBe('board-resolution');
    expect(isBoardFull(final.state.board)).toBe(true);
  });

  it('resolves immediately with no grace action when the opponent has an empty hand', () => {
    // The player fills its side while the adversary has nothing to place.
    let state = createInitialState({
      startingHand: ['p0', 'p1', 'p2', 'p3', 'p4'],
      adversaryHand: [],
      drawDeck: [],
      adversaryDeck: [],
    });
    for (let slot = 0; slot < BOARD_SLOT_COUNT - 1; slot += 1) {
      state = transition(state, {
        type: 'place-spirit',
        slotIndex: slot,
        placement: placement(`p${slot}`, 1100 + slot),
      }).state;
    }
    const triggered = transition(state, {
      type: 'place-spirit',
      slotIndex: BOARD_SLOT_COUNT - 1,
      placement: placement('p4', 1300),
    });
    expect(triggered.result.legal).toBe(true);
    expect(triggered.state.phase).toBe('board-resolution');
    expect(triggered.state.board.every((slot) => slot.player.length > 0)).toBe(true);
    expect(isSideFull(triggered.state.board, 'player')).toBe(true);
    expect(isSideFull(triggered.state.board, 'adversary')).toBe(false);
  });

  it('resolves immediately when the adversary fills its side over an empty player hand', () => {
    let state = createInitialState({
      startingHand: [],
      adversaryHand: ['a0', 'a1', 'a2', 'a3', 'a4'],
      drawDeck: [],
      adversaryDeck: [],
    });
    for (let slot = 0; slot < BOARD_SLOT_COUNT - 1; slot += 1) {
      state = transition(state, {
        type: 'adversary-play',
        slotIndex: slot,
        placement: { adversaryId: `a${slot}`, eraId: 'era' },
      }).state;
    }
    const triggered = transition(state, {
      type: 'adversary-play',
      slotIndex: BOARD_SLOT_COUNT - 1,
      placement: { adversaryId: 'a4', eraId: 'era' },
    });
    expect(triggered.result.legal).toBe(true);
    expect(triggered.state.phase).toBe('board-resolution');
    expect(triggered.state.board.every((slot) => slot.adversary.length > 0)).toBe(true);
    expect(triggered.state.hand).toEqual([]);
  });
});

// ── Grace purity + serialisation (AC5/AC7) ──
//
// Parent RISE-0MVCG55LR0095AJJ: grace transitions are pure and deterministic
// (AC5) and round-trip through `serializeRisingState`/`deserializeRisingState`
// with the structural guard accepting the phase and restoring every field
// exactly (AC7). The phase value is an additive union extension: existing v4
// payloads without `grace` still load unchanged (no version bump).

describe('TheRisingState — grace purity and serialisation (AC5/AC7)', () => {
  it('is pure and deterministic: a grace transition never mutates the input state (AC5)', () => {
    const near = nearFullBoard();
    // Snapshot the input independently of the state object so an in-place
    // board mutation would be caught (reference equality would not).
    const boardSnapshot = JSON.stringify(near.board);
    const handSnapshot = [...near.hand];
    const adversaryHandSnapshot = [...near.adversaryHand];
    const vpSnapshot = { player: near.playerVp, adversary: near.adversaryVp };
    const clockSnapshot = near.clock;

    const event = {
      type: 'place-spirit',
      slotIndex: BOARD_SLOT_COUNT - 1,
      placement: placement('p4', 1300),
    } as const;
    const first = transition(near, event);
    expect(first.result.legal).toBe(true);
    expect(first.state.phase).toBe('grace');

    // Deterministic: the same state and event always produce the same next state.
    const second = transition(near, event);
    expect(second.state).toEqual(first.state);

    // Pure: the input is byte-for-byte unchanged after the grace transition.
    expect(JSON.stringify(near.board)).toBe(boardSnapshot);
    expect(near.hand).toEqual(handSnapshot);
    expect(near.adversaryHand).toEqual(adversaryHandSnapshot);
    expect(near.playerVp).toBe(vpSnapshot.player);
    expect(near.adversaryVp).toBe(vpSnapshot.adversary);
    expect(near.clock).toBe(clockSnapshot);
  });

  it('round-trips a grace-phase state and restores board, hands, decks, VP, clock and phase exactly (AC7)', () => {
    const near = nearFullBoard();
    const grace = transition(near, {
      type: 'place-spirit',
      slotIndex: BOARD_SLOT_COUNT - 1,
      placement: placement('p4', 1300),
    }).state;
    expect(grace.phase).toBe('grace');

    const restored = deserializeRisingState(serializeRisingState(grace));
    expect(isRisingState(restored)).toBe(true);
    expect(restored).toEqual(grace);
    // Field-by-field so a silently dropped field cannot slip past deep equality.
    expect(restored.phase).toBe('grace');
    expect(restored.board).toEqual(grace.board);
    expect(restored.hand).toEqual(grace.hand);
    expect(restored.adversaryHand).toEqual(grace.adversaryHand);
    expect(restored.drawDeck).toEqual(grace.drawDeck);
    expect(restored.adversaryDeck).toEqual(grace.adversaryDeck);
    expect(restored.playerVp).toBe(grace.playerVp);
    expect(restored.adversaryVp).toBe(grace.adversaryVp);
    expect(restored.clock).toBe(grace.clock);
  });

  it('additive extension: existing v4 payloads without grace still load (no version bump)', () => {
    const preGrace: RisingState = {
      ...createInitialState({ seed: 'v4-pre-grace' }),
      phase: 'place',
    };
    expect(isRisingState(preGrace)).toBe(true);
    expect(deserializeRisingState(serializeRisingState(preGrace)).phase).toBe('place');
  });
});

// ── Discard action: state, events and persistence (RISE-0MVLJDX0J0070QXV) ──
//
// The escape hatch for ordered placement: a side may discard one hand card at
// any time (`idle`, `place` and `grace`). Discarding consumes the turn, moves
// the chosen card to that side's face-up discard pile — never reshuffled back
// into the deck, and never counted as deck exhaustion (which reads `drawDeck` /
// `adversaryDeck` only) — and the side draws normally on its next turn.

/** A fresh `idle` state holding exactly `hand`, with an optional draw deck. */
function handState(hand: string[], deck: string[] = []): RisingState {
  // `createInitialState` slices an explicit deck by the starting hand length,
  // so the deck is overridden after construction to keep both exact.
  return {
    ...createInitialState({ startingHand: hand, drawDeck: [] }),
    drawDeck: deck,
  };
}

describe('TheRisingState — discard action (AC1/AC2)', () => {
  it('initialises both face-up discard piles empty and exposes the discard phase (AC1)', () => {
    const state = createInitialState({ seed: 'discard-init' });
    expect(state.playerDiscard).toEqual([]);
    expect(state.adversaryDiscard).toEqual([]);
    expect(RISING_PHASES).toContain('discard');
    expect(isRisingPhase('discard')).toBe(true);
  });

  it('moves a chosen player hand card to the player discard pile and enters the discard phase (AC2)', () => {
    const state = handState(['spirit-a', 'spirit-b'], ['spirit-c']);
    const discarded = transition(state, { type: 'discard-spirit', spiritId: 'spirit-a' });

    expect(discarded.result.legal).toBe(true);
    expect(discarded.state.phase).toBe('discard');
    expect(discarded.state.hand).toEqual(['spirit-b']);
    expect(discarded.state.playerDiscard).toEqual(['spirit-a']);
    expect(discarded.state.adversaryDiscard).toEqual([]);
    // A discard touches neither the board nor the deck, and never reshuffles.
    expect(discarded.state.board).toEqual(state.board);
    expect(discarded.state.drawDeck).toEqual(['spirit-c']);
    expect(discarded.state.clock).toBe(state.clock);
  });

  it('moves a chosen adversary hand card to the adversary discard pile (AC2)', () => {
    const state: RisingState = {
      ...createInitialState({
        adversaryHand: ['adv-a', 'adv-b'],
        adversaryDeck: [],
        drawDeck: [],
      }),
      adversaryDeck: ['adv-c'],
    };
    const discarded = transition(state, { type: 'adversary-discard', adversaryId: 'adv-a' });

    expect(discarded.result.legal).toBe(true);
    expect(discarded.state.phase).toBe('discard');
    expect(discarded.state.adversaryHand).toEqual(['adv-b']);
    expect(discarded.state.adversaryDiscard).toEqual(['adv-a']);
    expect(discarded.state.adversaryDeck).toEqual(['adv-c']);
    expect(discarded.state.playerDiscard).toEqual([]);
    expect(discarded.state.board).toEqual(state.board);
  });

  it('is available in the idle and place phases (AC2)', () => {
    const idle = handState(['one']);
    expect(transition(idle, { type: 'discard-spirit', spiritId: 'one' }).result.legal).toBe(true);

    const place: RisingState = { ...idle, phase: 'place' };
    expect(transition(place, { type: 'discard-spirit', spiritId: 'one' }).result.legal).toBe(true);
    expect(transition(place, { type: 'adversary-discard', adversaryId: 'adv' }).result.legal).toBe(
      false,
    );
    expect(
      transition(
        { ...place, adversaryHand: ['adv'] },
        { type: 'adversary-discard', adversaryId: 'adv' },
      ).result.legal,
    ).toBe(true);
  });

  it('discards during the grace turn and the round then resolves (AC2)', () => {
    // The adversary fills its side first → the player's single grace turn.
    const playerGrace = transition(nearFullBoard(), {
      type: 'adversary-play',
      slotIndex: BOARD_SLOT_COUNT - 1,
      placement: { adversaryId: 'a4', eraId: 'era' },
    }).state;
    expect(playerGrace.phase).toBe('grace');

    const playerDiscard = transition(playerGrace, { type: 'discard-spirit', spiritId: 'p4' });
    expect(playerDiscard.result.legal).toBe(true);
    expect(playerDiscard.state.phase).toBe('board-resolution');
    expect(playerDiscard.state.playerDiscard).toEqual(['p4']);

    // The player fills its side first → the adversary's single grace turn.
    const adversaryGrace = transition(nearFullBoard(), {
      type: 'place-spirit',
      slotIndex: BOARD_SLOT_COUNT - 1,
      placement: placement('p4', 1300),
    }).state;
    expect(adversaryGrace.phase).toBe('grace');

    const adversaryDiscard = transition(adversaryGrace, {
      type: 'adversary-discard',
      adversaryId: 'a4',
    });
    expect(adversaryDiscard.result.legal).toBe(true);
    expect(adversaryDiscard.state.phase).toBe('board-resolution');
    expect(adversaryDiscard.state.adversaryDiscard).toEqual(['a4']);
  });

  it('rejects a discard from draw, board-resolution and game-over with a readable reason (AC2)', () => {
    const base = handState(['card']);
    const rejected: ReadonlyArray<{ phase: RisingPhase; pattern: RegExp }> = [
      { phase: 'draw', pattern: /Cannot discard while in phase "draw"/ },
      { phase: 'board-resolution', pattern: /Cannot discard while in phase "board-resolution"/ },
      { phase: 'game-over', pattern: /game is over/i },
    ];
    const events = [
      { type: 'discard-spirit', spiritId: 'card' },
      { type: 'adversary-discard', adversaryId: 'adv' },
    ] as const;

    for (const { phase, pattern } of rejected) {
      const state: RisingState = { ...base, phase };
      for (const event of events) {
        const rejectedTransition = transition(state, event);
        expect(rejectedTransition.result.legal).toBe(false);
        if (!rejectedTransition.result.legal) {
          expect(rejectedTransition.result.reason).toMatch(pattern);
        }
        expect(rejectedTransition.state).toBe(state);
      }
    }
  });

  it('rejects discarding a card that is not in hand (AC2)', () => {
    const state = createInitialState({ startingHand: ['held'], adversaryHand: ['adv'] });

    const player = transition(state, { type: 'discard-spirit', spiritId: 'missing' });
    expect(player.result.legal).toBe(false);
    if (!player.result.legal) {
      expect(player.result.reason).toMatch(/not in hand/);
    }
    expect(player.state).toBe(state);

    const adversary = transition(state, { type: 'adversary-discard', adversaryId: 'missing' });
    expect(adversary.result.legal).toBe(false);
    if (!adversary.result.legal) {
      expect(adversary.result.reason).toMatch(/not in hand/);
    }
    expect(adversary.state).toBe(state);
  });

  it('consumes the turn: end-turn settles a discard back to idle and advances the turn (AC2)', () => {
    const state = handState(['one'], ['two']);
    const discarded = transition(state, { type: 'discard-spirit', spiritId: 'one' }).state;
    expect(discarded.turn).toBe(state.turn);

    // One action per turn: a discard is not followed by a draw.
    const drawnAfterDiscard = transition(discarded, { type: 'draw' });
    expect(drawnAfterDiscard.result.legal).toBe(false);

    const ended = transition(discarded, { type: 'end-turn' });
    expect(ended.result.legal).toBe(true);
    expect(ended.state.phase).toBe('idle');
    expect(ended.state.turn).toBe(discarded.turn + 1);
  });

  it('is pure: a discard never mutates the input state (AC2)', () => {
    const state = handState(['one', 'two'], ['three']);
    const snapshot = JSON.stringify(state);

    transition(state, { type: 'discard-spirit', spiritId: 'one' });
    transition(state, { type: 'adversary-discard', adversaryId: 'adv' });

    expect(JSON.stringify(state)).toBe(snapshot);
  });
});

describe('TheRisingState — discard hand-cap escape (AC3)', () => {
  it('lets a side at the hand cap draw normally on its next turn after discarding (draw → discard → draw)', () => {
    const atFour = handState(['cap-1', 'cap-2', 'cap-3', 'cap-4'], ['next-a', 'next-b']);

    const drawn = transition(atFour, { type: 'draw' });
    expect(drawn.result.legal).toBe(true);
    expect(drawn.state.hand).toHaveLength(HAND_CAP);
    // The cap is real: at five cards the side cannot draw again…
    const blocked = transition({ ...drawn.state, phase: 'idle' }, { type: 'draw' });
    expect(blocked.result.legal).toBe(false);

    const settled = transition(drawn.state, { type: 'end-turn' }).state;
    const discarded = transition(settled, { type: 'discard-spirit', spiritId: 'cap-1' });
    expect(discarded.result.legal).toBe(true);
    const idle = transition(discarded.state, { type: 'end-turn' }).state;
    expect(idle.hand).toHaveLength(HAND_CAP - 1);

    // …until it discards: the next turn draws normally again.
    const redrawn = transition(idle, { type: 'draw' });
    expect(redrawn.result.legal).toBe(true);
    expect(redrawn.state.hand).toHaveLength(HAND_CAP);
    expect(redrawn.state.hand).toContain('next-a');
    expect(redrawn.state.playerDiscard).toEqual(['cap-1']);
  });

  it('never reshuffles the discard pile into the deck (it is not deck exhaustion) (AC1)', () => {
    const state: RisingState = {
      ...createInitialState({ startingHand: ['only-card'], drawDeck: [], adversaryDeck: [] }),
      drawDeck: ['still-in-deck'],
      adversaryDeck: ['adv-a'],
    };
    const discarded = transition(state, { type: 'discard-spirit', spiritId: 'only-card' }).state;
    expect(discarded.playerDiscard).toEqual(['only-card']);
    expect(discarded.drawDeck).toEqual(['still-in-deck']);
    expect(discarded.gameOver).toBe(false);

    // Drawing reads the draw deck only: the discarded card is never dealt again.
    const idle = transition(discarded, { type: 'end-turn' }).state;
    const redrawn = transition(idle, { type: 'draw' });
    expect(redrawn.result.legal).toBe(true);
    expect(redrawn.state.hand).toEqual(['still-in-deck']);
    expect(redrawn.state.drawDeck).toEqual([]);
    expect(redrawn.state.playerDiscard).toEqual(['only-card']);
  });
});

describe('TheRisingState — discard persistence (AC4)', () => {
  it('round-trips both discard piles and the discard phase', () => {
    const state: RisingState = {
      ...createInitialState({
        startingHand: ['s-b'],
        adversaryHand: ['adv-b'],
        drawDeck: [],
        adversaryDeck: [],
      }),
      phase: 'discard',
      playerDiscard: ['s-a'],
      adversaryDiscard: ['adv-a'],
    };

    expect(isRisingState(state)).toBe(true);
    const restored = deserializeRisingState(serializeRisingState(state));

    expect(restored).toEqual(state);
    expect(restored.phase).toBe('discard');
    expect(restored.playerDiscard).toEqual(['s-a']);
    expect(restored.adversaryDiscard).toEqual(['adv-a']);
    expect(isRisingState(restored)).toBe(true);
  });

  it('defaults a v4 payload written before the discard piles to empty arrays (additive, version stays 4)', () => {
    const current = createInitialState({ seed: 'legacy-discard' });
    const { playerDiscard: _playerDiscard, adversaryDiscard: _adversaryDiscard, ...legacy } = current;

    // The version is unchanged: the fields are additive, not a clean break.
    expect(RISING_STATE_VERSION).toBe(4);
    expect(legacy.version).toBe(4);

    const restored = deserializeRisingState(JSON.stringify(legacy));
    expect(restored.playerDiscard).toEqual([]);
    expect(restored.adversaryDiscard).toEqual([]);
    expect(restored).toEqual(current);
    expect(isRisingState(restored)).toBe(true);
    // …and round-trips unchanged once normalised.
    expect(deserializeRisingState(serializeRisingState(restored))).toEqual(restored);
  });

  it('rejects a payload whose discard pile is not a string array', () => {
    const state = createInitialState();
    expect(isRisingState({ ...state, playerDiscard: 'nope' })).toBe(false);
    expect(isRisingState({ ...state, adversaryDiscard: [42] })).toBe(false);
    expect(() =>
      deserializeRisingState(JSON.stringify({ ...state, playerDiscard: 'nope' })),
    ).toThrow(/structure does not match/);
  });
});

// ── Dead-end elimination (RISE-0MVLJDZ3H008G5VY) ────────────
//
// The ordering rule and the discard action together must leave every
// reachable state with at least one legal action for each side — draw, place
// or discard — and a grace turn that has no ordered-legal placement must
// resolve the round through the discard instead of stalling (AC2/AC3).

/** A committed placement record for a real roster spirit (year is informational). */
function rosterPlacement(spiritId: string): SpiritPlacement {
  const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
  return { spiritId, eraId: spirit?.eraId ?? 'unknown', year: spirit?.dateRange.from ?? 0 };
}

/** A committed record for a shipped adversary card. */
function adversaryRecord(adversaryId: string): { adversaryId: string; eraId: string } {
  const adversary = ADVERSARIES.find((candidate) => candidate.id === adversaryId);
  return { adversaryId, eraId: adversary?.eraId ?? 'unknown' };
}

/** The legal actions a player side has from `state` (rules-level, ordered placement). */
function playerActions(state: RisingState): {
  readonly draw: boolean;
  readonly place: boolean;
  readonly discard: boolean;
} {
  const draw = canDraw(state.hand, state.drawDeck).legal;
  let place = false;
  for (const spiritId of state.hand) {
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      if (canPlaceFromHand(state, spiritId, slot).legal) {
        place = true;
      }
    }
  }
  const discard = state.hand.some(
    (spiritId) => transition(state, { type: 'discard-spirit', spiritId }).result.legal,
  );
  return { draw, place, discard };
}

/** The legal actions an adversary side has from `state` (rules-level, ordered placement). */
function adversaryActions(state: RisingState): {
  readonly draw: boolean;
  readonly play: boolean;
  readonly discard: boolean;
} {
  const draw = canDraw(state.adversaryHand, state.adversaryDeck).legal;
  let play = false;
  for (const adversaryId of state.adversaryHand) {
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      const legal = transition(state, {
        type: 'adversary-play',
        slotIndex: slot,
        placement: adversaryRecord(adversaryId),
      }).result.legal;
      if (legal) {
        play = true;
      }
    }
  }
  const discard = state.adversaryHand.some(
    (adversaryId) => transition(state, { type: 'adversary-discard', adversaryId }).result.legal,
  );
  return { draw, play, discard };
}

describe('TheRisingState — every reachable state has an action (RISE-0MVLJDZ3H008G5VY AC3)', () => {
  // Death years: diarmait-mac-murchada 1171, richard-de-clare-strongbow 1176,
  // aoife-mac-murrough 1188, ruaidri-ua-conchobair 1198,
  // john-de-courcy 1219, cathal-crobhdearg 1224; henry-ii 1189,
  // king-john 1216, thomas-de-clare 1287, william-marshal 1219.
  const PLAYER_BOARD_CARD = 'diarmait-mac-murchada'; // dies 1171
  const PLAYER_HAND_CAP = [
    'richard-de-clare-strongbow', // 1176
    'aoife-mac-murrough', // 1188
    'ruaidri-ua-conchobair', // 1198
    'john-de-courcy', // 1219
    'cathal-crobhdearg', // 1224
  ];
  const ADVERSARY_BOARD_CARD = 'henry-ii'; // dies 1189
  const ADVERSARY_HAND_CAP = [
    'king-john', // 1216
    'thomas-de-clare', // 1287
    'strongbow', // 1176
    'william-marshal', // 1219
    'william-de-burgh', // 1206
  ];
  const PLAYER_DECK_CARD = 'hugh-de-lacy'; // 1243
  const ADVERSARY_DECK_CARD = 'hugh-de-lacy';

  /** Every occupancy shape of one side over the five slots (`0` = empty, `1` = one card). */
  const MASKS = Array.from({ length: 2 ** BOARD_SLOT_COUNT }, (_, mask) => mask);

  /** A state whose board carries the mask's card stamps and whose hands/decks are exact. */
  function shape(
    playerMask: number,
    adversaryMask: number,
    hand: readonly string[],
    drawDeck: readonly string[],
    adversaryHand: readonly string[],
    adversaryDeck: readonly string[],
  ): RisingState {
    const base = createInitialState({
      startingHand: [],
      adversaryHand: [],
      drawDeck: [],
      adversaryDeck: [],
    });
    return {
      ...base,
      board: base.board.map((_slot, index) => ({
        player:
          (playerMask & (1 << index)) !== 0 ? [rosterPlacement(PLAYER_BOARD_CARD)] : [],
        adversary:
          (adversaryMask & (1 << index)) !== 0 ? [adversaryRecord(ADVERSARY_BOARD_CARD)] : [],
      })),
      hand,
      drawDeck,
      adversaryHand,
      adversaryDeck,
    };
  }

  // One card, a full hand at the cap, and both deck states — leaving out the
  // all-empty hand+deck combination, which is the confirmed "draw deck runs
  // out" end (asserted separately below) rather than a state that owes an
  // action.
  const PLAYER_RESOURCES: ReadonlyArray<readonly [readonly string[], readonly string[]]> = [
    [[], [PLAYER_DECK_CARD]],
    [[PLAYER_HAND_CAP[2] ?? ''], []],
    [PLAYER_HAND_CAP, []],
    [PLAYER_HAND_CAP, [PLAYER_DECK_CARD]],
  ];
  const ADVERSARY_RESOURCES: ReadonlyArray<readonly [readonly string[], readonly string[]]> = [
    [[], [ADVERSARY_DECK_CARD]],
    [[ADVERSARY_HAND_CAP[0] ?? ''], []],
    [ADVERSARY_HAND_CAP, []],
    [ADVERSARY_HAND_CAP, [ADVERSARY_DECK_CARD]],
  ];

  it('finds at least one legal action for each side across exhaustive small-board shapes', () => {
    for (const playerMask of MASKS) {
      for (const adversaryMask of MASKS) {
        for (const [hand, drawDeck] of PLAYER_RESOURCES) {
          for (const [adversaryHand, adversaryDeck] of ADVERSARY_RESOURCES) {
            const state = shape(
              playerMask,
              adversaryMask,
              hand,
              drawDeck,
              adversaryHand,
              adversaryDeck,
            );
            const player = playerActions(state);
            expect(
              player.draw || player.place || player.discard,
              `player has an action (player mask ${playerMask}, adversary mask ${adversaryMask}, hand ${hand.length}, deck ${drawDeck.length})`,
            ).toBe(true);
            const adversary = adversaryActions(state);
            expect(
              adversary.draw || adversary.play || adversary.discard,
              `adversary has an action (player mask ${playerMask}, adversary mask ${adversaryMask}, hand ${adversaryHand.length}, deck ${adversaryDeck.length})`,
            ).toBe(true);
          }
        }
      }
    }
  });

  it('keeps a full side at the hand cap playable when the deck is empty (discard, or stacking)', () => {
    // The full-side-at-HAND_CAP/empty-deck corner (RISE-0MVKYHNSM000NHQ9): no
    // deck to draw from, so the side must act on what it holds. Since stacking
    // (RISE-0MVSRU9I8005A4PU) a full side is no longer out of placements either
    // — a hand card contemporary with the card already in one of its stacks may
    // extend that stack — so the discard is the escape hatch rather than the
    // only action. What the corner still guarantees is that the side is never
    // stalled: draw is closed, discard is open.
    const fullPlayer = shape(
      (1 << BOARD_SLOT_COUNT) - 1,
      0,
      PLAYER_HAND_CAP,
      [],
      ADVERSARY_HAND_CAP,
      [ADVERSARY_DECK_CARD],
    );
    expect(playerActions(fullPlayer)).toEqual({ draw: false, place: true, discard: true });

    // The adversary transition still applies single-card placements only, so
    // its stacking parity (and this `play` value) lands with
    // RISE-0MVSRUDCV0061WH0; the stall-freedom assertion is the draw/discard
    // pair, which holds on both sides.
    const fullAdversary = shape(
      0,
      (1 << BOARD_SLOT_COUNT) - 1,
      PLAYER_HAND_CAP,
      [PLAYER_DECK_CARD],
      ADVERSARY_HAND_CAP,
      [],
    );
    const adversary = adversaryActions(fullAdversary);
    expect({ draw: adversary.draw, discard: adversary.discard }).toEqual({
      draw: false,
      discard: true,
    });

    // The only state with no action at all is the confirmed "draw deck runs
    // out" end: a full side with an empty hand and an empty deck.
    const exhausted = shape(
      (1 << BOARD_SLOT_COUNT) - 1,
      0,
      [],
      [],
      [],
      [],
    );
    expect(playerActions(exhausted)).toEqual({ draw: false, place: false, discard: false });
    expect(
      exhausted.board.every((slot) => slot.player.length > 0),
      'the exhausted state is a full side — the confirmed deck-run-out end',
    ).toBe(true);
  });

  it('keeps the empty-handed, full-sided, empty-deck state a rule end, not a stall', () => {
    // A full side with an empty hand and an empty deck has nothing to do by
    // rule: the confirmed loop ends the match when a draw deck runs out
    // (AC5 — never reported for a state that still holds cards). This is the
    // same condition the headless harness ends as `deck-exhausted`.
    const state = shape((1 << BOARD_SLOT_COUNT) - 1, 0, [], [], [], []);
    expect(isSideFull(state.board, 'player')).toBe(true);
    expect(state.hand).toHaveLength(0);
    expect(state.drawDeck).toHaveLength(0);
  });
});

describe('TheRisingState — a blocked grace turn resolves (RISE-0MVLJDZ3H008G5VY AC2)', () => {
  it('resolves the player grace turn through the discard when no placement is legal', () => {
    // Build a reachable state: the player's row is built at slots 1/3/4
    // (1188, 1243, 1326 — non-decreasing on the shared timeline) and the
    // adversary then fills its whole side, which triggers the player's single
    // grace turn. The shared ordering rule (RISE-0MVNZXRMZ001EZTC) means the
    // adversary's slot-by-slot placements must each keep the combined board
    // non-decreasing — the row leaves a widening window so strongbow (1176),
    // henry-ii (1189), william-de-burgh (1206), king-john (1216) and
    // thomas-de-clare (1287) fill left → right in order.
    //
    // The two cards left in hand are **late** figures (Gráinne Ní Mháille
    // d. 1603, Roger Casement d. 1916): the player's only free slots (0 and 2)
    // are both contested, and a contested slot is gated by coexistence alone
    // (RISE-0MVPAAGM3008OJAB) — neither late figure could have met the 12th-,
    // century strongbow (window 1148–1176) nor william-de-burgh (1178–1206),
    // so no placement is legal under either gate. The grace discard is the
    // single final action.
    let state = createInitialState({
      startingHand: ['aoife-mac-murrough', 'hugh-de-lacy', 'richard-de-burgh', 'grace-omalley', 'roger-casement'],
      adversaryHand: ['henry-ii', 'william-de-burgh', 'king-john', 'strongbow', 'thomas-de-clare'],
      drawDeck: [],
      adversaryDeck: [],
    });
    const playerSlots: ReadonlyArray<readonly [number, string]> = [
      [1, 'aoife-mac-murrough'], // 1188
      [3, 'hugh-de-lacy'], // 1243
      [4, 'richard-de-burgh'], // 1326
    ];
    const adversaryPlays: ReadonlyArray<readonly [number, string]> = [
      [0, 'strongbow'], // 1176
      [1, 'henry-ii'], // 1189
      [2, 'william-de-burgh'], // 1206
      [3, 'king-john'], // 1216
      [4, 'thomas-de-clare'], // 1287
    ];
    for (const [slot, spiritId] of playerSlots) {
      state = transition(state, {
        type: 'place-spirit',
        slotIndex: slot,
        placement: rosterPlacement(spiritId),
      }).state;
    }
    for (const [slot, adversaryId] of adversaryPlays) {
      state = transition(state, {
        type: 'adversary-play',
        slotIndex: slot,
        placement: adversaryRecord(adversaryId),
      }).state;
    }
    const grace = state;
    expect(grace.phase).toBe('grace');
    expect(isSideFull(grace.board, 'adversary')).toBe(true);

    // The player's only free slots are 0 and 2, both contested; the late hand
    // cards could never have met either occupant, so no face-off is legal and
    // the empty-slot ordering rule is never consulted.
    expect(grace.hand).toEqual(['grace-omalley', 'roger-casement']);
    for (const spiritId of grace.hand) {
      expect(canPlaceFromHand(grace, spiritId, 0).legal).toBe(false);
      expect(canPlaceFromHand(grace, spiritId, 2).legal).toBe(false);
    }
    // Grace is placement-only: drawing cannot rescue the turn…
    expect(transition(grace, { type: 'draw' }).result.legal).toBe(false);
    // …so the discard is the single final action, and it resolves the round
    // instead of stalling it.
    const discarded = transition(grace, {
      type: 'discard-spirit',
      spiritId: 'grace-omalley',
    });
    expect(discarded.result.legal).toBe(true);
    expect(discarded.state.phase).toBe('board-resolution');
    expect(discarded.state.playerDiscard).toEqual(['grace-omalley']);
  });

  it('resolves the adversary grace turn through the discard when no placement is legal', () => {
    // The player fills all five slots first (1171, 1176, 1188, 1198, 1219 —
    // non-decreasing), so the adversary takes its single grace turn. The
    // adversary row is 1176 / 1216 / 1219 at slots 1/3/4; its two free slots
    // (0 and 2) are both contested, and thomas-de-clare (d. 1287, adult window
    // 1263–1287) could have met neither diarmait (1128–1171) nor aoife
    // (1163–1188) — so no face-off is legal under the coexistence gate, and
    // the empty-slot ordering rule is never consulted (RISE-0MVPAAGM3008OJAB).
    let state = createInitialState({
      startingHand: ['diarmait-mac-murchada', 'richard-de-clare-strongbow', 'aoife-mac-murrough', 'ruaidri-ua-conchobair', 'john-de-courcy'],
      adversaryHand: ['strongbow', 'king-john', 'william-marshal', 'thomas-de-clare'],
      drawDeck: [],
      adversaryDeck: [],
    });
    const adversaryPlays: ReadonlyArray<readonly [number, string]> = [
      [1, 'strongbow'], // 1176
      [3, 'king-john'], // 1216
      [4, 'william-marshal'], // 1219
    ];
    for (const [slot, adversaryId] of adversaryPlays) {
      state = transition(state, {
        type: 'adversary-play',
        slotIndex: slot,
        placement: adversaryRecord(adversaryId),
      }).state;
    }
    const playerPlays: ReadonlyArray<readonly [number, string]> = [
      [0, 'diarmait-mac-murchada'],
      [1, 'richard-de-clare-strongbow'],
      [2, 'aoife-mac-murrough'],
      [3, 'ruaidri-ua-conchobair'],
      [4, 'john-de-courcy'],
    ];
    for (const [slot, spiritId] of playerPlays) {
      state = transition(state, {
        type: 'place-spirit',
        slotIndex: slot,
        placement: rosterPlacement(spiritId),
      }).state;
    }
    const grace = state;
    expect(grace.phase).toBe('grace');
    expect(isSideFull(grace.board, 'player')).toBe(true);

    for (const slot of [0, 2]) {
      expect(
        transition(grace, {
          type: 'adversary-play',
          slotIndex: slot,
          placement: adversaryRecord('thomas-de-clare'),
        }).result.legal,
      ).toBe(false);
    }
    const discarded = transition(grace, {
      type: 'adversary-discard',
      adversaryId: 'thomas-de-clare',
    });
    expect(discarded.result.legal).toBe(true);
    expect(discarded.state.phase).toBe('board-resolution');
    expect(discarded.state.adversaryDiscard).toEqual(['thomas-de-clare']);
  });
});

// ── Immediate resolution events (progressiveFaceOff, RISE-0MVM8CQ6B002KMAZ) ──
//
// Under the `progressiveFaceOff` progression mechanic a contested slot resolves
// the moment both sides occupy it, and a resolved slot 0 clears both cards and
// shifts the whole timeline one slot towards the present (parent
// RISE-0MVLFZZDM006YXPI AC3). The state machine expresses that cadence
// **additively**: `resolve-slot` folds one face-off step (removals + VP +
// `lastFaceOff`) into the state and `shift-timeline` performs the left shift the
// step calls for. A cascade is simply the two events repeated until slot 0 is
// uncontested or empty. No new phase and no `RISING_STATE_VERSION` bump are
// needed — events are not part of the persisted shape.

const PLAYER_CARD = 'ruaidri-ua-conchobair'; // strength 3
const SLOT0_PLAYER_CARD = 'diarmait-mac-murchada'; // strength 2
const ADVERSARY_CARD = 'strongbow'; // strength 2
const SLOT0_ADVERSARY_CARD = 'king-john'; // strength 3

/** A resource-free idle state (empty hands, decks and board). */
function emptyBoardState(overrides: Partial<RisingState> = {}): RisingState {
  return {
    ...createInitialState({
      startingHand: [],
      adversaryHand: [],
      drawDeck: [],
      adversaryDeck: [],
    }),
    ...overrides,
  };
}

/** Commit a set of `[side, slotIndex, cardId]` cards onto a state's board. */
function withCards(
  state: RisingState,
  cards: ReadonlyArray<readonly ['player' | 'adversary', number, string]>,
): RisingState {
  return cards.reduce(
    (acc, [side, slotIndex, cardId]) =>
      side === 'player' ? playerAt(acc, cardId, slotIndex) : adversaryAt(acc, cardId, slotIndex),
    state,
  );
}

/** A resolved non-zero slot-0 battle: the player wins with `strongbow` as the loser. */
function slotResolution(overrides: Partial<SlotResolution> = {}): SlotResolution {
  return {
    slotIndex: 2,
    playerId: PLAYER_CARD,
    adversaryId: ADVERSARY_CARD,
    playerStrength: 3,
    playerBonus: 0,
    playerSupport: EMPTY_SUPPORT,
    adversarySupport: EMPTY_SUPPORT,
    playerTotal: 3,
    adversaryTotal: 2,
    winner: 'player',
    loserCardId: ADVERSARY_CARD,
    playerVp: 2,
    adversaryVp: 0,
    bothCardVp: false,
    removedCardIds: [ADVERSARY_CARD],
    shifted: false,
    ...overrides,
  };
}

/** The slot-0 both-card resolution: both cards leave, the winner scores both. */
function slotZeroResolution(overrides: Partial<SlotResolution> = {}): SlotResolution {
  return slotResolution({
    slotIndex: 0,
    removedCardIds: [PLAYER_CARD, ADVERSARY_CARD],
    playerVp: 5, // loser strength 2 + own strength 3
    bothCardVp: true,
    shifted: true,
    ...overrides,
  });
}

describe('TheRisingState — immediate resolution events (AC3/AC8)', () => {
  it('resolves a contested non-zero slot: loser leaves, winner scores, lastFaceOff recorded, phase unchanged', () => {
    const state = withCards(emptyBoardState({ phase: 'place', playerVp: 1, adversaryVp: 4 }), [
      ['player', 2, PLAYER_CARD],
      ['adversary', 2, ADVERSARY_CARD],
    ]);

    const resolved = transition(state, {
      type: 'resolve-slot',
      direction: 'player-play',
      resolution: slotResolution(),
    });

    expect(resolved.result).toEqual({ legal: true });
    expect(playerAtSlot(resolved.state.board, 2)?.spiritId).toBe(PLAYER_CARD);
    expect(adversaryAtSlot(resolved.state.board, 2)).toBeNull();
    expect(resolved.state.playerVp).toBe(3); // 1 + the loser's strength (2)
    expect(resolved.state.adversaryVp).toBe(4); // untouched
    // The cadence is an event inside an existing phase, not a new phase.
    expect(resolved.state.phase).toBe('place');
    expect(resolved.state.hand).toEqual(state.hand);
    expect(resolved.state.turn).toBe(state.turn);
    expect(resolved.state.lastFaceOff).toEqual({
      slotIndex: 2,
      spiritId: PLAYER_CARD,
      adversaryId: ADVERSARY_CARD,
      spiritStrength: 3,
      placementBonus: 0,
      playerTotal: 3,
      adversaryTotal: 2,
      playerWon: true,
      loserRemoved: 'adversary',
      playerVp: 2,
      adversaryVp: 0,
      direction: 'player-play',
    });
  });

  it('accepts an extended resolution record carrying the per-side support read-out (parent AC5)', () => {
    // The rules' `ImmediateFaceOffStep` now carries `playerSupport` /
    // `adversarySupport`; the state machine's validation must accept the
    // extended record and fold the rest of it verbatim (A3, parent AC5).
    const state = withCards(emptyBoardState({ phase: 'place' }), [
      ['player', 2, PLAYER_CARD],
      ['adversary', 2, ADVERSARY_CARD],
    ]);

    const resolved = transition(state, {
      type: 'resolve-slot',
      direction: 'player-play',
      resolution: slotResolution({
        playerSupport: {
          helpers: [{ cardId: 'helper-left', slotIndex: 1, strength: 2 }],
          helperIds: ['helper-left'],
          totalStrength: 2,
          bonus: 1,
        },
        adversarySupport: {
          helpers: [
            { cardId: 'helper-left', slotIndex: 1, strength: 1 },
            { cardId: 'helper-right', slotIndex: 3, strength: 1 },
          ],
          helperIds: ['helper-left', 'helper-right'],
          totalStrength: 2,
          bonus: 1,
        },
      }),
    });

    expect(resolved.result).toEqual({ legal: true });
    // The fold applied the removal and VP exactly as the plain record would.
    expect(adversaryAtSlot(resolved.state.board, 2)).toBeNull();
    expect(playerAtSlot(resolved.state.board, 2)?.spiritId).toBe(PLAYER_CARD);
    expect(resolved.state.playerVp).toBe(2);
  });

  it('resolves slot 0 for both cards and shift-timeline slides the rest one slot left', () => {
    const state = withCards(emptyBoardState({ phase: 'place' }), [
      ['player', 0, PLAYER_CARD],
      ['adversary', 0, ADVERSARY_CARD],
      ['player', 2, SLOT0_PLAYER_CARD],
      ['adversary', 3, SLOT0_ADVERSARY_CARD],
    ]);

    const resolved = transition(state, {
      type: 'resolve-slot',
      direction: 'player-play',
      resolution: slotZeroResolution(),
    });
    expect(resolved.result.legal).toBe(true);
    // Both slot-0 cards leave the board and the winner scores both.
    expect(playerAtSlot(resolved.state.board, 0)).toBeNull();
    expect(adversaryAtSlot(resolved.state.board, 0)).toBeNull();
    expect(resolved.state.playerVp).toBe(5);
    // The battle loser is what `lastFaceOff` records (the winner's card left
    // because of the conveyor shift, not because it lost).
    expect(resolved.state.lastFaceOff?.loserRemoved).toBe('adversary');

    const shifted = transition(resolved.state, { type: 'shift-timeline' });
    expect(shifted.result).toEqual({ legal: true });
    expect(playerAtSlot(shifted.state.board, 1)?.spiritId).toBe(SLOT0_PLAYER_CARD); // was slot 2
    expect(adversaryAtSlot(shifted.state.board, 2)?.adversaryId).toBe(SLOT0_ADVERSARY_CARD); // was slot 3
    expect(shifted.state.board[3]).toEqual({ player: [], adversary: [] });
    expect(shifted.state.board[4]).toEqual({ player: [], adversary: [] });
    expect(shifted.state.board).toHaveLength(BOARD_SLOT_COUNT);
    expect(shifted.state.phase).toBe(resolved.state.phase);
    expect(shifted.state.playerVp).toBe(5);
    expect(shifted.state.lastFaceOff).toEqual(resolved.state.lastFaceOff);
  });

  it('cascades: a shift that re-contests slot 0 resolves and shifts again until slot 0 is clear', () => {
    const state = withCards(emptyBoardState({ phase: 'place' }), [
      ['player', 0, PLAYER_CARD],
      ['adversary', 0, ADVERSARY_CARD],
      ['player', 1, SLOT0_PLAYER_CARD],
      ['adversary', 1, SLOT0_ADVERSARY_CARD],
    ]);

    const first = transition(state, {
      type: 'resolve-slot',
      direction: 'player-play',
      resolution: slotZeroResolution(),
    });
    const firstShift = transition(first.state, { type: 'shift-timeline' });
    // The shift re-contests slot 0: diarmait (2) vs king-john (3) — the
    // adversary wins the second battle.
    expect(playerAtSlot(firstShift.state.board, 0)?.spiritId).toBe(SLOT0_PLAYER_CARD);
    expect(adversaryAtSlot(firstShift.state.board, 0)?.adversaryId).toBe(SLOT0_ADVERSARY_CARD);

    const second = transition(firstShift.state, {
      type: 'resolve-slot',
      direction: 'player-play',
      resolution: slotZeroResolution({
        playerId: SLOT0_PLAYER_CARD,
        adversaryId: SLOT0_ADVERSARY_CARD,
        playerStrength: 2,
        playerTotal: 2,
        adversaryTotal: 3,
        winner: 'adversary',
        loserCardId: SLOT0_PLAYER_CARD,
        playerVp: 0,
        adversaryVp: 5, // loser strength 2 + own strength 3
        removedCardIds: [SLOT0_PLAYER_CARD, SLOT0_ADVERSARY_CARD],
      }),
    });
    expect(second.result.legal).toBe(true);
    expect(second.state.adversaryVp).toBe(5);

    const secondShift = transition(second.state, { type: 'shift-timeline' });
    expect(secondShift.result.legal).toBe(true);
    expect(
      secondShift.state.board.every((slot) => slot.player.length === 0 && slot.adversary.length === 0),
      'the second shift leaves slot 0 uncontested and the board empty',
    ).toBe(true);
    expect(secondShift.state.playerVp).toBe(5);
    expect(secondShift.state.adversaryVp).toBe(5);
  });

  it('applies in every non-terminal phase and rejects only once the game is over', () => {
    for (const phase of RISING_PHASES) {
      const state = withCards(emptyBoardState({ phase }), [
        ['player', 2, PLAYER_CARD],
        ['adversary', 2, ADVERSARY_CARD],
      ]);
      const resolved = transition(state, {
        type: 'resolve-slot',
        direction: 'adversary-play',
        resolution: slotResolution(),
      });
      const shifted = transition(state, { type: 'shift-timeline' });
      if (phase === 'game-over') {
        expect(resolved.result.legal, `${phase} rejects a resolution`).toBe(false);
        expect(shifted.result.legal, `${phase} rejects a shift`).toBe(false);
        expect(shifted.state).toBe(state);
      } else {
        expect(resolved.result.legal, `${phase} accepts a resolution`).toBe(true);
        // Slot 0 is empty in this shape, so the shift is legal too.
        expect(shifted.result.legal, `${phase} accepts a shift`).toBe(true);
        expect(playerAtSlot(shifted.state.board, 1)?.spiritId).toBe(PLAYER_CARD);
        expect(adversaryAtSlot(shifted.state.board, 1)?.adversaryId).toBe(ADVERSARY_CARD);
      }
    }
  });

  it('rejects invalid resolution payloads with the unchanged LegalityResult shape', () => {
    const state = withCards(emptyBoardState({ phase: 'place' }), [
      ['player', 2, PLAYER_CARD],
      ['adversary', 2, ADVERSARY_CARD],
    ]);
    const cases: ReadonlyArray<readonly [string, Partial<SlotResolution>, RegExp]> = [
      ['invalid slot', { slotIndex: BOARD_SLOT_COUNT }, /not a valid board slot/],
      ['uncontested slot', { slotIndex: 1 }, /not contested/],
      ['wrong player card', { playerId: SLOT0_PLAYER_CARD }, /player card/],
      ['wrong adversary card', { adversaryId: SLOT0_ADVERSARY_CARD }, /adversary card/],
      ['loser not on the losing side', { loserCardId: PLAYER_CARD }, /losing side/],
      ['removed card is not the loser', { removedCardIds: [PLAYER_CARD] }, /exactly the losing card/],
      ['too many removals', { removedCardIds: [ADVERSARY_CARD, PLAYER_CARD] }, /exactly the losing card/],
      ['both-card VP without a shift', { bothCardVp: true }, /Both-card VP/],
      ['shift at a non-zero slot', { shifted: true, bothCardVp: true, removedCardIds: [ADVERSARY_CARD, PLAYER_CARD] }, /slot-0/],
      ['fractional VP', { playerVp: 1.5 }, /non-negative whole number/],
      ['negative VP', { adversaryVp: -1 }, /non-negative whole number/],
    ];
    for (const [label, overrides, reason] of cases) {
      const result = transition(state, {
        type: 'resolve-slot',
        direction: 'player-play',
        resolution: slotResolution(overrides),
      });
      expect(result.result.legal, label).toBe(false);
      if (!result.result.legal) {
        expect(result.result.reason, label).toMatch(reason);
      }
      expect(result.state, label).toBe(state);
    }

    const overInput: RisingState = { ...state, phase: 'game-over' };
    const over = transition(overInput, {
      type: 'resolve-slot',
      direction: 'player-play',
      resolution: slotResolution(),
    });
    expect(over.result).toEqual({ legal: false, reason: 'The game is over.' });
    expect(over.state).toBe(overInput);

    // A slot-0 shift must clear exactly the two cards it resolved.
    const slotZero = withCards(emptyBoardState({ phase: 'place' }), [
      ['player', 0, PLAYER_CARD],
      ['adversary', 0, ADVERSARY_CARD],
    ]);
    const oneCardShift = transition(slotZero, {
      type: 'resolve-slot',
      direction: 'player-play',
      resolution: slotZeroResolution({ removedCardIds: [PLAYER_CARD] }),
    });
    expect(oneCardShift.result.legal).toBe(false);
    if (!oneCardShift.result.legal) {
      expect(oneCardShift.result.reason).toMatch(/both cards in slot 0/);
    }
    expect(oneCardShift.state).toBe(slotZero);
  });

  it('rejects a timeline shift into an occupied slot 0 with the unchanged LegalityResult shape', () => {
    const contested = withCards(emptyBoardState({ phase: 'place' }), [
      ['player', 0, PLAYER_CARD],
      ['adversary', 0, ADVERSARY_CARD],
    ]);
    const rejected = transition(contested, { type: 'shift-timeline' });
    expect(rejected.result.legal).toBe(false);
    if (!rejected.result.legal) {
      expect(rejected.result.reason).toMatch(/empty slot 0/);
    }
    expect(rejected.state).toBe(contested);

    // Only one side occupying slot 0 blocks the shift as well: the shift is
    // the conveyor move into a slot the slot-0 face-off just vacated.
    const halfContested = withCards(emptyBoardState({ phase: 'place' }), [['player', 0, PLAYER_CARD]]);
    expect(transition(halfContested, { type: 'shift-timeline' }).result.legal).toBe(false);
  });

  it('round-trips a shifted timeline through the v4 save shape (additive: version stays 4)', () => {
    const state = withCards(emptyBoardState({ phase: 'place' }), [
      ['player', 0, PLAYER_CARD],
      ['adversary', 0, ADVERSARY_CARD],
      ['player', 2, SLOT0_PLAYER_CARD],
    ]);
    const resolved = transition(state, {
      type: 'resolve-slot',
      direction: 'player-play',
      resolution: slotZeroResolution(),
    }).state;
    const shifted = transition(resolved, { type: 'shift-timeline' }).state;

    expect(RISING_STATE_VERSION).toBe(4);
    expect(shifted.version).toBe(4);
    // The two events add no persisted field: the state shape is exactly the
    // existing v4 shape, so no clean break (and no SaveLoad migration) is due.
    expect(Object.keys(shifted).sort()).toEqual(Object.keys(createInitialState()).sort());
    expect(isRisingState(shifted)).toBe(true);

    const restored = deserializeRisingState(serializeRisingState(shifted));
    expect(restored).toEqual(shifted);
    expect(restored.board).toEqual(shifted.board);
    expect(restored.playerVp).toBe(5);
    expect(restored.lastFaceOff).toEqual(shifted.lastFaceOff);
    expect(isRisingState(restored)).toBe(true);
  });
});

// ── Symmetric coexistence gate on the adversary transition ──
//
// Parent RISE-0MVLFQGU7002K8KY (AC "Placement legality is symmetric"): the
// adversary may not play into a slot held by a player card it could never have
// been alive alongside. The rejection is a structured `LegalityResult` and the
// state is returned untouched.

describe('TheRisingState — adversary coexistence gate (AC2)', () => {
  /** Henry II (b. 1133, d. 1189) against Asenath Nicholson (b. 1792, d. 1855). */
  const NON_CONTEMPORARY_SPIRIT = 'asenath-nicholson';
  /** Ruaidrí Ua Conchobair (b. 1116, d. 1198) overlaps Henry II in 1151–1186. */
  const CONTEMPORARY_SPIRIT = 'ruaidri-ua-conchobair';

  it('rejects a non-coexisting contested slot and leaves the state untouched', () => {
    const base = createInitialState({ adversaryHand: [ADVERSARY_ID] });
    const state = playerAt(base, NON_CONTEMPORARY_SPIRIT, 0);
    const before = structuredClone(state);
    const result = transition(state, {
      type: 'adversary-play',
      slotIndex: 0,
      placement: { adversaryId: ADVERSARY_ID, eraId: 'norman-lordship' },
    });
    expect(result.result.legal).toBe(false);
    expect(result.state).toBe(state);
    if (!result.result.legal) {
      expect(result.result.reason).toContain('Henry II');
      expect(result.result.reason).toContain('alive at the same time');
    }
    expect(state).toEqual(before);
    expect(state.board[0].adversary).toEqual([]);
  });

  it('accepts a coexisting contested slot', () => {
    const base = createInitialState({ adversaryHand: [ADVERSARY_ID] });
    const state = playerAt(base, CONTEMPORARY_SPIRIT, 0);
    const result = transition(state, {
      type: 'adversary-play',
      slotIndex: 0,
      placement: { adversaryId: ADVERSARY_ID, eraId: 'norman-lordship' },
    });
    expect(result.result.legal).toBe(true);
    expect(topOfStack(result.state.board, 0, 'adversary')?.adversaryId).toBe(ADVERSARY_ID);
  });

  it('accepts an uncontested slot on an otherwise occupied board', () => {
    const base = createInitialState({ adversaryHand: [ADVERSARY_ID] });
    // Asenath (d. 1855) sits at slot 2, **right** of the candidate, so Henry II
    // (d. 1189) stays ordered-legal on the shared timeline at slot 1
    // (RISE-0MVNZXRMZ001EZTC); a later-dated card to its left would leave no
    // legal slot at all.
    const state = playerAt(base, NON_CONTEMPORARY_SPIRIT, 2);
    const result = transition(state, {
      type: 'adversary-play',
      slotIndex: 1,
      placement: { adversaryId: ADVERSARY_ID, eraId: 'norman-lordship' },
    });
    expect(result.result.legal).toBe(true);
    expect(topOfStack(result.state.board, 1, 'adversary')?.adversaryId).toBe(ADVERSARY_ID);
  });

  it('never applies the win rule to the adversary gate: a losing contemporary slot is legal', () => {
    // Henry II (strength 3) meets Ruaidrí (strength 3) — a tie, which the
    // player wins at resolution — yet the placement is legal: only
    // coexistence is enforced, not the AI's win rule.
    const base = createInitialState({ adversaryHand: [ADVERSARY_ID] });
    const state = playerAt(base, CONTEMPORARY_SPIRIT, 0);
    const result = transition(state, {
      type: 'adversary-play',
      slotIndex: 0,
      placement: { adversaryId: ADVERSARY_ID, eraId: 'norman-lordship' },
    });
    expect(result.result.legal).toBe(true);
  });
});

// ── Contested-vs-empty gate split on the adversary transition ──
//
// Parent RISE-0MVPAAGM3008OJAB / test slice RISE-0MVPXBZIF0074II1: the
// ordering rule binds only an **empty** slot; a slot held by a player card is a
// face-off gated by coexistence alone (even when the combined timeline is left
// non-monotonic). The contested-legality pin started red (`it.fails`, the
// repo's test-first convention RISE-0MV5QQZDD00112QN) against the
// combined-always rule and is green now that the shared gate
// (RISE-0MVPXC2UM003037J) applies the split to the transition.

describe('TheRisingState — contested-vs-empty adversary placement (RISE-0MVPAAGM3008OJAB)', () => {
  /**
   * The split board with the sides mirrored: Edward Carson (d. 1916) in
   * adversary slot 0, slot 1 empty, Michael Davitt (d. 1906) in player slot 2.
   */
  function mirrorSplitBoard(hand: readonly string[]): RisingState {
    return adversaryAt(
      playerAt(
        createInitialState({ adversaryHand: [...hand], adversaryDeck: [] }),
        'michael-davitt',
        2,
      ),
      'edward-carson',
      0,
    );
  }

  it('accepts a coexisting contest left of a later-dying neighbour (Test AC1 symmetry)', () => {
    // George Wyndham (1863–1913, adult window 1881–1913) may contest Davitt's
    // slot 2 (window 1864–1906): the pair overlaps 1881–1906. Carson (d. 1916)
    // sits left of slot 2, so the combined timeline would read 1916 → 1913 —
    // the accepted non-monotonic contest (parent AC1/AC3).
    const state = mirrorSplitBoard(['george-wyndham']);
    const result = transition(state, {
      type: 'adversary-play',
      slotIndex: 2,
      placement: adversaryPlacement('george-wyndham'),
    });
    expect(result.result.legal).toBe(true);
    expect(topOfStack(result.state.board, 2, 'adversary')?.adversaryId).toBe('george-wyndham');
  });

  it('still rejects the empty slot and names the later-dying neighbour (Test AC2 symmetry)', () => {
    // Slot 1 is empty, so the combined rule still binds: Wyndham (d. 1913) right
    // of Carson (d. 1916) reverses the row, and the copy names the blocker.
    const state = mirrorSplitBoard(['george-wyndham']);
    const rejected = transition(state, {
      type: 'adversary-play',
      slotIndex: 1,
      placement: adversaryPlacement('george-wyndham'),
    });
    expect(rejected.result.legal).toBe(false);
    const reason = rejected.result.legal ? '' : rejected.result.reason;
    expect(reason).toContain('slot 0');
    expect(reason).toContain('died 1916, later than George Wyndham\'s 1913');
    expect(rejected.state).toBe(state);
  });

  it('reports the coexistence rejection before any neighbour date for a disjoint contest (Test AC4 symmetry)', () => {
    // The 3rd Earl of Ormond (spirit, window 1377–1405) against the 1st Duke
    // (adversary, window 1628–1680) could never have met. Carson (d. 1916) sits
    // left of the slot, so the ordering rule would also reject the play — the
    // coexistence copy must be the reported reason (parent AC4).
    const ORMOND_EARL = 'james-butler-ormond';
    const ORMOND_DUKE = 'james-butler-1st-duke-ormond';
    const state = adversaryAt(
      playerAt(
        createInitialState({ adversaryHand: [ORMOND_DUKE], adversaryDeck: [] }),
        ORMOND_EARL,
        2,
      ),
      'edward-carson',
      0,
    );
    const rejected = transition(state, {
      type: 'adversary-play',
      slotIndex: 2,
      placement: adversaryPlacement(ORMOND_DUKE),
    });
    expect(rejected.result.legal).toBe(false);
    const reason = rejected.result.legal ? '' : rejected.result.reason;
    expect(reason).toContain('could not have been alive at the same time');
    expect(reason).not.toContain('timeline must stay in order');
  });
});

// ── Each side reads its own dated figure (RISE-0MVMX6BP8003JFMG) ──

describe('TheRisingState — coexistence reads each figure own dates', () => {
  it('accepts a 17th-century Ormond placement against a 17th-century spirit', () => {
    // The 1st Duke of Ormond (adversary, 1610–1688) and Daibhidh Ó Bruadair
    // (spirit, d. 1698) could have met (adult windows overlap 1643–1680), so
    // the `adversary-play` transition must accept the slot. The spirit that
    // once shared the Duke's plain `james-butler-ormond` slug — the 3rd Earl,
    // d. 1405 — does not overlap Ó Bruadair, so an id-indexed lookup would
    // have wrongly rejected the play before the ids were split.
    const ORMOND_DUKE = 'james-butler-1st-duke-ormond';
    const base = createInitialState({ adversaryHand: [ORMOND_DUKE] });
    const state = playerAt(base, 'daibhidh-o-bruadair', 0);
    const result = transition(state, {
      type: 'adversary-play',
      slotIndex: 0,
      placement: { adversaryId: ORMOND_DUKE, eraId: 'plantation-cromwell' },
    });
    expect(result.result.legal).toBe(true);
    expect(topOfStack(result.state.board, 0, 'adversary')?.adversaryId).toBe(ORMOND_DUKE);
  });
});

// ── instantFaceOff zone bookkeeping (RISE-0MVPXOACP002W94Z, parent AC3/AC4) ──
//
// The state-layer half of the `instantFaceOff` disposal specification: a
// resolved winner must be **last** in its owner's draw deck (drawn next only
// after every card that was already there), a resolved loser must be in its
// owner's face-up discard pile, and a recycled winner must be placeable again
// when it comes back around. RISE-0MVPXOBPI002AS34 lands the disposal, so the
// specs below are plain `it` (the repo's test-first precedent was
// RISE-0MV5QQZDD00112QN / RISE-0MVOIYA7M005Q5VK `it.fails` markers).
//
// The draw "already in hand" guard and the "already on the board" placement
// guard are pinned as plain `it` specs: the recycling rule must leave both
// satisfied (AC4), and they already hold.

/** A card that is already in the player deck, so the winner is appended **below** it. */
const DECK_FILLER_ID = 'aoife-mac-murrough';

describe('TheRisingState — instantFaceOff zone bookkeeping (AC3/AC4)', () => {
  beforeEach(() => {
    setProgressionMechanicOverride('instantFaceOff');
  });
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  /** Fold the immediate resolution a slot-0 placement forms into `state`. */
  function foldSlotZero(board: RisingState) {
    return foldImmediateResolution(
      board,
      resolveImmediateFaceOffs(stateBoardToLoopBoard(board), { side: 'player', slotIndex: 0 }),
      'player-play',
    );
  }

  it('keeps the winner last in its owner’s deck, so a later draw puts it back into play', () => {
    const before = withCards(emptyBoardState({ phase: 'idle', drawDeck: [DECK_FILLER_ID] }), [
      ['player', 0, PLAYER_CARD],
      ['adversary', 0, ADVERSARY_CARD],
    ]);

    const folded = foldSlotZero(before);
    expect(folded.rejected).toBeNull();

    // The loser is in the adversary's discard; the winner sits **below** the
    // card that was already in the deck, so it is drawn last.
    expect(folded.state.adversaryDiscard).toEqual([ADVERSARY_CARD]);
    expect(folded.state.playerDiscard).toEqual([]);
    expect(folded.state.drawDeck).toEqual([DECK_FILLER_ID, PLAYER_CARD]);

    // Draw the deck out: the pre-existing card comes first, the recycled winner
    // last — the observable proof of "bottom of the deck".
    const firstDraw = transition(folded.state, { type: 'draw' });
    expect(firstDraw.result.legal).toBe(true);
    expect(firstDraw.state.hand).toEqual([DECK_FILLER_ID]);
    const secondDraw = transition(
      transition(firstDraw.state, { type: 'end-turn' }).state,
      { type: 'draw' },
    );
    expect(secondDraw.result.legal).toBe(true);
    expect(secondDraw.state.hand).toEqual([DECK_FILLER_ID, PLAYER_CARD]);

    // A later draw of the recycled winner is placeable again.
    const placed = transition(
      transition(secondDraw.state, { type: 'end-turn' }).state,
      {
        type: 'place-spirit',
        slotIndex: 0,
        placement: placement(PLAYER_CARD, 1110),
      },
    );
    expect(placed.result).toEqual({ legal: true });
    expect(playerAtSlot(placed.state.board, 0)?.spiritId).toBe(PLAYER_CARD);
    // The discarded loser never returns.
    expect(placed.state.drawDeck).not.toContain(ADVERSARY_CARD);
    expect(placed.state.hand).not.toContain(ADVERSARY_CARD);
  });

  it('discards only the losing side: the player’s Ormond card on another slot is untouched', () => {
    // The adversary 1st Duke (1610–1688) loses slot 0 and is discarded; the
    // player's 3rd Earl card on slot 3 is no part of that battle and must
    // neither be discarded nor cleared (RISE-0MVNABLJG000FLRQ). The removal is
    // keyed on **side** as well as id, so it targets one card on one side; the
    // player's slot-0 winner must coexist with the adversary copy (a 1116
    // spirit would void the slot).
    const ORMOND_EARL = 'james-butler-ormond';
    const ORMOND_DUKE = 'james-butler-1st-duke-ormond';
    const before = withCards(
      emptyBoardState({ phase: 'idle', drawDeck: [], adversaryDeck: [] }),
      [
        ['player', 0, 'richard-talbot-tyrconnell'],
        ['adversary', 0, ORMOND_DUKE],
        ['player', 3, ORMOND_EARL],
      ],
    );

    const folded = foldSlotZero(before);
    expect(folded.rejected).toBeNull();

    expect(folded.state.adversaryDiscard).toEqual([ORMOND_DUKE]);
    expect(folded.state.playerDiscard).toEqual([]);
    // The player's own Ormond card survives, shifted slot 3 → 2 by the slot-0 rule.
    expect(playerAtSlot(folded.state.board, 2)?.spiritId).toBe(ORMOND_EARL);
    expect(
      folded.state.board.some((_slot, index) =>
        stackMembers(folded.state.board, index, 'adversary').some(
          (member) => member.adversaryId === ORMOND_DUKE,
        ),
      ),
    ).toBe(false);
  });

  it('still rejects a draw of a card the hand already holds', () => {
    // The recycling rule must not weaken the "already in hand" guard.
    const state = emptyBoardState({ phase: 'idle', hand: [DECK_FILLER_ID], drawDeck: [DECK_FILLER_ID] });
    const drawn = transition(state, { type: 'draw' });
    expect(drawn.result.legal).toBe(false);
    expect(drawn.result.legal ? null : drawn.result.reason).toContain('already been drawn');
    expect(drawn.state).toBe(state);
  });

  it('still rejects a placement of a card that is already on the board', () => {
    // …nor the "already on the board" guard.
    const state = withCards(emptyBoardState({ phase: 'idle', hand: [PLAYER_CARD] }), [
      ['player', 2, PLAYER_CARD],
    ]);
    const placed = transition(state, {
      type: 'place-spirit',
      slotIndex: 0,
      placement: placement(PLAYER_CARD, 1110),
    });
    expect(placed.result.legal).toBe(false);
    expect(placed.result.legal ? null : placed.result.reason).toContain('already on the board');
    expect(placed.state).toBe(state);
  });
});

// ── A play is one atomic action into one slot (RISE-0MVSRUDCV0061WH0) ──
//
// The card-stacking epic (RISE-0MVOHRK1Z008MEN2) turns `place-spirit` and
// `adversary-play` into **plays**: one card, or several hand cards laid
// together into the same slot, applied in one transition as the turn's single
// action. Every gate runs once over the play's final stack shape, so a play
// that fails anything places nothing and leaves the hand untouched.

/** Michael Davitt (1846–1906, adult window 1864–1906). */
const DAVITT_CARD = 'michael-davitt';
/** Maud Gonne (1866–1953, adult window 1884–1923). */
const MAUD_CARD = 'maud-gonne';
/** Anna Parnell (1852–1911, adult window 1870–1911). */
const ANNA_CARD = 'anna-parnell';
/** Constance Markievicz (1868–1927, adult window 1886–1927). */
const MARKIEVICZ_CARD = 'constance-markievicz';
/** Thomas Francis Meagher (1823–1867, adult window 1841–1867). */
const MEAGHER_CARD = 'thomas-francis-meagher';

/** A committed placement for a shipped spirit, with its real era and year. */
function shippedCard(spiritId: string): SpiritPlacement {
  const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
  return {
    spiritId,
    eraId: spirit?.eraId ?? 'unknown',
    year: spirit?.dateRange.from ?? 0,
  };
}

/** One placement of a play targeting `slotIndex`. */
function at(slotIndex: number, spiritId: string): SlotPlacement<SpiritPlacement> {
  return { slotIndex, placement: shippedCard(spiritId) };
}

/** A committed adversary placement for a shipped adversary. */
function adversaryCard(adversaryId: string): { adversaryId: string; eraId: string } {
  return { adversaryId, eraId: 'era' };
}

describe('TheRisingState — plays apply atomically in one action (RISE-0MVSRUDCV0061WH0)', () => {
  it('lays several hand cards into one slot in a single transition', () => {
    const state = createInitialState({ startingHand: [DAVITT_CARD, MAUD_CARD], drawDeck: [] });
    const played = transition(state, {
      type: 'place-spirit',
      placements: [at(1, DAVITT_CARD), at(1, MAUD_CARD)],
    });
    expect(played.result.legal).toBe(true);
    expect(
      stackMembers(played.state.board, 1, 'player').map((member) => member.spiritId),
    ).toEqual([DAVITT_CARD, MAUD_CARD]);
    // Every card of the play left the hand in that one transition.
    expect(played.state.hand).toEqual([]);
    // One action: the phase advanced once and the turn never ticked per card.
    expect(played.state.phase).toBe('place');
    expect(played.state.turn).toBe(state.turn);
    expect(played.state.lastPlacedSpiritId).toBe(MAUD_CARD);
  });

  it('extends an existing own stack, with no depth cap', () => {
    const base = createInitialState({
      startingHand: [DAVITT_CARD, MAUD_CARD, MARKIEVICZ_CARD],
      drawDeck: [],
    });
    const board = base.board.map((slot, index) =>
      index === 2 ? { ...slot, player: [shippedCard(ANNA_CARD)] } : slot,
    );
    const state: RisingState = { ...base, board };
    const played = transition(state, {
      type: 'place-spirit',
      placements: [at(2, DAVITT_CARD), at(2, MAUD_CARD), at(2, MARKIEVICZ_CARD)],
    });
    expect(played.result.legal).toBe(true);
    expect(
      stackMembers(played.state.board, 2, 'player').map((member) => member.spiritId),
    ).toEqual([ANNA_CARD, DAVITT_CARD, MAUD_CARD, MARKIEVICZ_CARD]);
    expect(stackDepth(played.state.board, 2, 'player')).toBe(4);
    expect(played.state.hand).toEqual([]);
  });

  it('refuses the whole play when one card cannot join, leaving board and hand untouched', () => {
    // Meagher (window 1841–1867) and Markievicz (window 1886–1927) share no
    // adult year, so they are not one stack. Each alone is a legal opening
    // play, which attributes the refusal to the offending card.
    const state = createInitialState({ startingHand: [MARKIEVICZ_CARD, MEAGHER_CARD] });
    const before = structuredClone(state);
    const rejected = transition(state, {
      type: 'place-spirit',
      placements: [at(0, MARKIEVICZ_CARD), at(0, MEAGHER_CARD)],
    });
    expect(rejected.result.legal).toBe(false);
    if (!rejected.result.legal) {
      expect(rejected.result.reason).toContain('Constance Markievicz');
      expect(rejected.result.reason).toContain('Thomas Francis Meagher');
      expect(rejected.result.reason).toContain('cannot share a stack');
    }
    expect(rejected.state).toBe(state);
    expect(rejected.state).toEqual(before);
    expect(
      transition(state, { type: 'place-spirit', placements: [at(0, MARKIEVICZ_CARD)] }).result
        .legal,
    ).toBe(true);
    expect(
      transition(state, { type: 'place-spirit', placements: [at(0, MEAGHER_CARD)] }).result.legal,
    ).toBe(true);
  });

  it('refuses a play that spans two slots in one event', () => {
    const state = createInitialState({ startingHand: [DAVITT_CARD, MAUD_CARD] });
    const before = structuredClone(state);
    const rejected = transition(state, {
      type: 'place-spirit',
      placements: [at(0, DAVITT_CARD), at(1, MAUD_CARD)],
    });
    expect(rejected.result.legal).toBe(false);
    if (!rejected.result.legal) {
      expect(rejected.result.reason).toMatch(/single board slot/);
    }
    expect(rejected.state).toEqual(before);
    // Two slots stay two actions.
    expect(
      transition(state, { type: 'place-spirit', placements: [at(0, DAVITT_CARD)] }).result.legal,
    ).toBe(true);
  });

  it('refuses a repeated card and a card already stacked on the board', () => {
    const state = createInitialState({ startingHand: [DAVITT_CARD, MAUD_CARD] });
    const repeated = transition(state, {
      type: 'place-spirit',
      placements: [at(0, DAVITT_CARD), at(0, DAVITT_CARD)],
    });
    expect(repeated.result.legal).toBe(false);
    if (!repeated.result.legal) {
      expect(repeated.result.reason).toMatch(/more than once/);
    }
    expect(repeated.state).toBe(state);

    // A card already in any stack cannot be played again, even inside a batch.
    const stacked = withCards(state, [['player', 3, DAVITT_CARD]]);
    const onBoard = transition(stacked, {
      type: 'place-spirit',
      placements: [at(0, MAUD_CARD), at(0, DAVITT_CARD)],
    });
    expect(onBoard.result.legal).toBe(false);
    if (!onBoard.result.legal) {
      expect(onBoard.result.reason).toContain('already on the board');
    }
    expect(onBoard.state).toBe(stacked);
  });

  it('treats a single placement as a one-element play, so existing callers need no branch', () => {
    const state = createInitialState({ startingHand: [DAVITT_CARD, MAUD_CARD] });
    const legacy = transition(state, {
      type: 'place-spirit',
      slotIndex: 1,
      placement: shippedCard(DAVITT_CARD),
    });
    const play = transition(state, {
      type: 'place-spirit',
      placements: [at(1, DAVITT_CARD)],
    });
    expect(legacy.result.legal).toBe(true);
    expect(play).toEqual(legacy);
  });

  it('applies an adversary play in one action and stacks on the adversary side', () => {
    // Strongbow (window 1148–1176), Henry II (1151–1189) and William Marshal
    // (1164–1216) all share an adult year, so the three are one legal stack.
    const state = createInitialState({
      adversaryHand: ['strongbow', 'henry-ii', 'william-marshal'],
      drawDeck: [],
    });
    const played = transition(state, {
      type: 'adversary-play',
      placements: [
        { slotIndex: 2, placement: adversaryCard('strongbow') },
        { slotIndex: 2, placement: adversaryCard('henry-ii') },
        { slotIndex: 2, placement: adversaryCard('william-marshal') },
      ],
    });
    expect(played.result.legal).toBe(true);
    expect(
      stackMembers(played.state.board, 2, 'adversary').map((member) => member.adversaryId),
    ).toEqual(['strongbow', 'henry-ii', 'william-marshal']);
    expect(played.state.adversaryHand).toEqual([]);
    // One action costs one turn, not one per card.
    expect(played.state.turn).toBe(state.turn + 1);
    expect(played.state.activeAdversaryId).toBe('william-marshal');
  });

  it('counts a slot as one occupant however deep the stack is', () => {
    // Four occupied player slots — one of them a two-member stack — and a
    // hand that can extend that stack: stacking changes no fullness, and the
    // fifth occupied **slot** (not the sixth card) fills the side.
    const base = createInitialState({
      startingHand: ['extra-a', 'extra-b', 'filler'],
      adversaryHand: ['a-card'],
      drawDeck: [],
      adversaryDeck: [],
    });
    const board = base.board.map((_slot, index) => {
      if (index === BOARD_SLOT_COUNT - 1) {
        return { player: [], adversary: [] };
      }
      const player =
        index === 0
          ? [placement('p0', 1100), placement('p0b', 1150)]
          : [placement(`p${index}`, 1100 + index)];
      return { player, adversary: [adversaryPlacement(`a${index}`)] };
    });
    const state: RisingState = { ...base, board };
    expect(isSideFull(state.board, 'player')).toBe(false);

    const stacked = transition(state, {
      type: 'place-spirit',
      placements: [at(0, 'extra-a'), at(0, 'extra-b')],
    });
    expect(stacked.result.legal).toBe(true);
    expect(stackDepth(stacked.state.board, 0, 'player')).toBe(4);
    expect(isSideFull(stacked.state.board, 'player')).toBe(false);

    const filled = transition(stacked.state, {
      type: 'place-spirit',
      placements: [at(BOARD_SLOT_COUNT - 1, 'filler')],
    });
    expect(filled.result.legal).toBe(true);
    expect(isSideFull(filled.state.board, 'player')).toBe(true);
    expect(stackDepth(filled.state.board, 0, 'player')).toBe(4);
  });

  it('refuses an adversary play atomically, and a play spanning slots', () => {
    // Strongbow (window 1148–1176) and Gerard Lake (window 1762–1808) can
    // never share an adult year, so the pair is not one stack; each alone is a
    // legal opening play at an empty slot.
    const state = createInitialState({
      adversaryHand: ['strongbow', 'gerard-lake'],
      drawDeck: [],
    });
    const before = structuredClone(state);
    const rejected = transition(state, {
      type: 'adversary-play',
      placements: [
        { slotIndex: 0, placement: adversaryCard('strongbow') },
        { slotIndex: 0, placement: adversaryCard('gerard-lake') },
      ],
    });
    expect(rejected.result.legal).toBe(false);
    expect(rejected.state).toBe(state);
    expect(rejected.state).toEqual(before);

    const spanning = transition(state, {
      type: 'adversary-play',
      placements: [
        { slotIndex: 0, placement: adversaryCard('strongbow') },
        { slotIndex: 1, placement: adversaryCard('gerard-lake') },
      ],
    });
    expect(spanning.result.legal).toBe(false);
    if (!spanning.result.legal) {
      expect(spanning.result.reason).toMatch(/single board slot/);
    }
    expect(spanning.state).toEqual(before);
  });

  it('leaves the draw and hand-cap rules untouched', () => {
    const state = createInitialState({
      drawDeck: [DAVITT_CARD, MAUD_CARD, MARKIEVICZ_CARD],
      startingHand: [DAVITT_CARD, MAUD_CARD],
    });
    const played = transition(state, {
      type: 'place-spirit',
      placements: [at(0, DAVITT_CARD), at(0, MAUD_CARD)],
    });
    // The batch spent the turn's single action and left the hand free to draw.
    expect(played.state.hand).toEqual([]);
    expect(canDraw(played.state.hand, played.state.drawDeck).legal).toBe(true);
    const drawn = transition(played.state, { type: 'draw' });
    expect(drawn.result.legal).toBe(true);
    expect(drawn.state.hand).toEqual([MARKIEVICZ_CARD]);
  });
});
