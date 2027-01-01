import { afterEach, describe, expect, it } from 'vitest';
import { ADVERSARIES, ROSTER, deathYear, seedToNumber } from '../../src/TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  HAND_CAP,
  RISING_PHASES,
  RISING_STATE_VERSION,
  STARTING_HAND_SIZE,
  MAX_SESSION_SEED,
  adversaryAtSlot,
  canDraw,
  createAdversaryDeck,
  createDecorrelatedAdversaryDeck,
  createFreshSessionState,
  createInitialState,
  createSpiritDrawDeck,
  deriveAdversaryDeckSeed,
  newSessionSeed,
  deserializeRisingState,
  drawCard,
  isAdversarySlotFree,
  isBoardFull,
  isFaceOffRecord,
  isRisingPhase,
  isRisingState,
  isSlotFree,
  isValidSlotIndex,
  playerAtSlot,
  reorderHand,
  retireRejection,
  serializeRisingState,
  stackDepth,
  stackMembers,
  stackRepresentativeDeathYear,
  stackStrength,
  topOfStack,
  transition,
  type FaceOffRecord,
  type RisingPhase,
  type RisingState,
  type SlotPlacement,
  type SpiritPlacement,
  type TransitionResult,
} from '../../src/TheRisingState';
import {
  canPlaceFromHand,
  evaluatePlacementGate,
  stateBoardToLoopBoard,
} from '../../src/TheRisingRules';
import {
  BATCH_DISCARD_SELECTION,
  BATCH_DRAW_DECK,
  BATCH_SINGLE_CARD_SELECTION,
  buildDiscardBatchState,
  expectedBatchDiscardOutcome,
  expectedDiscardOutcome,
} from './discardBatchFixtures';
import {
  resetDrawAndPlayOverride,
  setDrawAndPlayOverride,
} from '../../src/TheRisingDrawAndPlay';
import {
  resetTurnDrawOverride,
  setTurnDrawOverride,
} from '../../src/TheRisingTurnDraw';
import {
  THERISING_SAVE_SCHEMA_VERSION,
  deserializeRisingStateVersioned,
  migrateRisingSerializedState,
  risingStateSerializer,
  serializeRisingStateVersioned,
} from '../../src/TheRisingSaveLoad';
import { PlaceSpiritCommand } from '../../src/scenes/TheRisingCommands';

/** An empty per-side support read-out (no eligible helpers). */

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


/** A fresh `idle` state holding exactly `hand`, with an optional draw deck. */
function handState(hand: string[], deck: string[] = []): RisingState {
  // `createInitialState` slices an explicit deck by the starting hand length,
  // so the deck is overridden after construction to keep both exact.
  return {
    ...createInitialState({ startingHand: hand, drawDeck: [] }),
    drawDeck: deck,
  };
}


// uncontested or empty. No new phase and no `RISING_STATE_VERSION` bump are
// needed — events are not part of the persisted shape.

const PLAYER_CARD = 'ruaidri-ua-conchobair'; // strength 1 since the balance pass
/** A strength-3 spirit: the balance pass (RISE-0MVPZ33MJ002CRJC) cut the
 * previously strength-3 fixtures, so specs that need a decisive player win name
 * one explicitly. */
const WINNING_PLAYER_CARD = 'richard-de-clare-strongbow'; // strength 3
const SLOT0_PLAYER_CARD = 'diarmait-mac-murchada'; // strength 2
const ADVERSARY_CARD = 'strongbow'; // strength 2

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

/** The slot-0 both-card resolution: both cards leave, the winner scores both. */

/** A tied resolution: no winner, no losing card, both stacks removed, no VP. */

/** A persisted **tie** face-off record: both stacks left, nobody scored. */
function tieFaceOffRecord(overrides: Partial<FaceOffRecord> = {}): FaceOffRecord {
  return {
    slotIndex: 2,
    spiritId: PLAYER_CARD,
    adversaryId: ADVERSARY_CARD,
    spiritStrength: 3,
    playerTotal: 3,
    adversaryTotal: 3,
    outcome: 'tie',
    loserRemoved: null,
    playerVp: 0,
    adversaryVp: 0,
    direction: 'player-play',
    ...overrides,
  };
}

/**
 * A face-off record in the **pre-tie** persisted shape: the retired
 * `playerWon` boolean instead of an `outcome`.
 */
function legacyFaceOffRecord(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const { outcome, ...rest } = tieFaceOffRecord() as unknown as Record<string, unknown>;
  void outcome;
  return { ...rest, playerWon: true, ...overrides };
}


// Every spec runs under the shipped build-time flag defaults; the draw-and-play
// specs that need the legacy or the enabled ruleset set the override locally and
// this hook clears it again.
afterEach(() => {
  resetDrawAndPlayOverride();
  resetTurnDrawOverride();
});

describe('TheRisingState — v5 initial state (AC1)', () => {
  it('creates a serialisable idle state', () => {
    const state = createInitialState();
    expect(state.version).toBe(RISING_STATE_VERSION);
    expect(state.phase).toBe('idle');
    // The death-date clock left the state with the v5 schema (RISE-0MVRZKAKN002SFWM).
    expect('clock' in state).toBe(false);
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
    // Figure-only pin: the composed moment deck is covered by
    // TheRisingMomentDeckWiring, so this historical invariant stays figures-only
    // (RISE-0MWR1A414003RSF3).
    const state = createInitialState({ seed: 'hand-deal', spiritMoments: [] });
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
    const state = createInitialState({ seed: 'adversary-schema', adversaryMoments: [] });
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

describe('TheRisingState — fresh session seeds and decorrelated decks (RISE-0MWJNYT28006UZFK)', () => {
  it('AC1 — newSessionSeed draws a non-negative 32-bit integer from an injected source', () => {
    expect(newSessionSeed(() => 0)).toBe(0);
    expect(newSessionSeed(() => 0.25)).toBe(536870912);
    expect(newSessionSeed(() => 0.5)).toBe(1073741824);
    for (const value of [0, 0.25, 0.5, 0.75, 0.999999999]) {
      const seed = newSessionSeed(() => value);
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThanOrEqual(0);
      expect(seed).toBeLessThanOrEqual(MAX_SESSION_SEED);
    }
  });

  it('AC1 — newSessionSeed is injectable and clamps a misbehaving source', () => {
    // The same stub always yields the same seed (the seam is deterministic).
    expect(newSessionSeed(() => 0.5)).toBe(newSessionSeed(() => 0.5));
    // Out-of-range and non-finite values clamp rather than leaking into the
    // seed domain (an injected stub, or a replaced `Math.random`).
    expect(newSessionSeed(() => -1)).toBe(0);
    expect(newSessionSeed(() => 2)).toBe(MAX_SESSION_SEED);
    expect(newSessionSeed(() => Number.NaN)).toBe(0);
    expect(newSessionSeed(() => Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('AC1 — a stubbed source value appears verbatim in state.seed and the dealt orders', () => {
    const stub = () => 0.5;
    const expectedSeed = newSessionSeed(stub);
    const state = createFreshSessionState(stub);

    expect(state.seed).toBe(expectedSeed);
    expect(expectedSeed).not.toBe(0);
    expect(state.hand).toEqual(
      createSpiritDrawDeck(expectedSeed).slice(0, STARTING_HAND_SIZE),
    );
    expect(state.adversaryHand).toEqual(
      createDecorrelatedAdversaryDeck(expectedSeed).slice(0, STARTING_HAND_SIZE),
    );
  });

  it('AC1 — two successive fresh sessions do not reuse one seed', () => {
    // A two-value stub models two independent draws without rolling real
    // randomness; a distinct pair proves the path reseeds every session.
    let calls = 0;
    const random = () => {
      calls += 1;
      return calls === 1 ? 0.25 : 0.75;
    };
    const first = createFreshSessionState(random);
    const second = createFreshSessionState(random);

    expect(first.seed).not.toBe(second.seed);
    expect(first.seed).toBe(newSessionSeed(() => 0.25));
    expect(second.seed).toBe(newSessionSeed(() => 0.75));
  });

  it('AC2 — a fresh session never reuses one shuffle stream for both decks', () => {
    // A fresh session seeded at 0 (the old constant) is the exact case the bug
    // report names: eight authored indices pair an adversary with the spirit
    // at the same index, and the shared stream put every pair at the same
    // position (`daniel-oconnell` / `duke-of-wellington` at slot 2). The
    // decorrelated adversary deck removes that systematic collision — at most
    // an occasional chance coincidence (one in ~60) remains once the composed
    // moment decks shift positions.
    const session = createFreshSessionState(() => 0);
    expect(session.seed).toBe(0);
    const spiritDeck = createSpiritDrawDeck(session.seed);

    const authoredCounterPairs = ADVERSARIES.flatMap((adversary, index) => {
      const spiritId = ROSTER.spirits[index]?.id;
      return spiritId !== undefined && adversary.counterSpiritId === spiritId
        ? [{ index, spiritId, adversaryId: adversary.id }]
        : [];
    });
    expect(authoredCounterPairs).toHaveLength(8);

    const coincidences = authoredCounterPairs.flatMap((pair) => {
      const spiritPosition = spiritDeck.indexOf(pair.spiritId);
      const adversaryPosition = session.adversaryHand.indexOf(pair.adversaryId) >= 0
        ? session.adversaryHand.indexOf(pair.adversaryId)
        : session.adversaryDeck.indexOf(pair.adversaryId) + STARTING_HAND_SIZE;
      return spiritPosition === adversaryPosition ? [pair] : [];
    });

    // Never the systematic all-pairs collision the shared stream produced.
    expect(coincidences.length).toBeLessThan(authoredCounterPairs.length);
    expect(coincidences.length).toBeLessThanOrEqual(1);
  });

  it('AC2 — the decorrelated adversary deck is a seeded permutation distinct from the shared one', () => {
    for (const seed of [0, 1, 'adv-deck', 'other-seed'] as const) {
      const shared = createAdversaryDeck(seed);
      const decorrelated = createDecorrelatedAdversaryDeck(seed);
      expect(decorrelated).toHaveLength(ADVERSARIES.length);
      expect(new Set(decorrelated)).toEqual(new Set(ADVERSARIES.map((card) => card.id)));
      expect(decorrelated).not.toEqual(shared);
      // Deterministic: the same session seed always reproduces the same order.
      expect(decorrelated).toEqual(createDecorrelatedAdversaryDeck(seed));
    }
  });

  it('AC2 — deriveAdversaryDeckSeed gives an interactive session its own stream', () => {
    for (const seed of [0, 1, 'adv-deck', 'other-seed', 1234567] as const) {
      expect(deriveAdversaryDeckSeed(seed)).not.toBe(seedToNumber(seed));
    }
    expect(deriveAdversaryDeckSeed(0)).toBe((0 ^ 0x9e3779b9) >>> 0);
    // Pure and deterministic: one session seed always reproduces one sub-seed.
    expect(deriveAdversaryDeckSeed('adv-deck')).toBe(deriveAdversaryDeckSeed('adv-deck'));
  });

  it('AC3 — explicit-seed callers keep the historical shared mapping', () => {
    // The deterministic factory is unchanged, so the headless harness, the
    // seed sweeps and the replay tooling reproduce their committed figures.
    // Figures-only pin: the historical adversary mapping is the figure shuffle
    // (composition is the interactive-session feature, RISE-0MWR1A414003RSF3).
    expect(createInitialState({ seed: 0, adversaryMoments: [] }).adversaryDeck).toEqual(
      createAdversaryDeck(0).slice(STARTING_HAND_SIZE),
    );
    expect(
      createInitialState({ seed: 'adv-deck', adversaryMoments: [] }).adversaryDeck,
    ).toEqual(createAdversaryDeck('adv-deck').slice(STARTING_HAND_SIZE));
  });

  it('AC3 — a save round-trip keeps the saved seed and both deck orders', () => {
    // Resume rebuilds from the checkpoint's stored arrays (`startSession`); it
    // must never re-roll the seed or reshuffle the decks.
    const state = createFreshSessionState(() => 0.5);
    const restored = deserializeRisingStateVersioned(serializeRisingStateVersioned(state));

    expect(restored.seed).toBe(state.seed);
    expect(restored.drawDeck).toEqual(state.drawDeck);
    expect(restored.hand).toEqual(state.hand);
    expect(restored.adversaryDeck).toEqual(state.adversaryDeck);
    expect(restored.adversaryHand).toEqual(state.adversaryHand);
    expect(restored).toEqual(state);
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
  it('lists the confirmed phases: idle, draw, place, discard, game-over', () => {
    expect(RISING_PHASES).toEqual([
      'idle',
      'draw',
      'place',
      'discard',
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

  it('stays in the place phase when the last slot fills both sides', () => {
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
    // The round no longer resolves through a board phase: play simply
    // continues, so the last placement leaves the state in `place`.
    expect(next.phase).toBe('place');
    expect(isBoardFull(next.board)).toBe(true);
  });

  it('settles a play back to idle with end-turn', () => {
    const state = createInitialState({ startingHand: [SPIRIT_ID] });
    const placed = transition(state, {
      type: 'place-spirit',
      slotIndex: 0,
      placement: placement(SPIRIT_ID, 1110),
    }).state;
    expect(placed.phase).toBe('place');
    const settled = transition(placed, { type: 'end-turn' });
    expect(settled.result.legal).toBe(true);
    expect(settled.state.phase).toBe('idle');
    expect(settled.state.gameOver).toBe(false);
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
    // Pin the turn-draw pass OFF: this spec locks the pre-pass phase matrix,
    // where `end-turn` from `idle` is refused. With the pass on
    // (RISE-0MXN5P2Q100756OO) a pass from every live phase is legal.
    setTurnDrawOverride(false);
    const idle = createInitialState();
    const badCases: Array<Parameters<typeof transition>[1]> = [
      { type: 'end-turn' },
    ];
    for (const event of badCases) {
      const result = transition(idle, event);
      expect(result.result.legal, (event as { type: string }).type).toBe(false);
      expect(result.state).toBe(idle);
    }
  });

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

  it('keeps the stack shape additive, with the version at its current value', () => {
    // The stack shape itself added no persisted field beyond the normalised
    // array form, so it needed no bump of its own. The version is now 7 for the
    // key-moments deck plumbing (RISE-0MWJ74HWP002J54C) — so this pins the
    // current version rather than the value the extension landed under.
    expect(RISING_STATE_VERSION).toBe(9);
  });
});

describe('TheRisingState — v5 serialisation and legacy rejection (AC4)', () => {
  it('bumps the state version to 5', () => {
    expect(RISING_STATE_VERSION).toBe(9);
    const state = createInitialState({ seed: 'v5-schema' });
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
        playerTotal: 3,
        adversaryTotal: 3,
        // Diarmait (2 base + 1 support) meets Henry II (3): a tie, so both
        // left and neither side scored (RISE-0MVRMIB7Z008P1HB).
        outcome: 'tie',
        loserRemoved: null,
        playerVp: 0,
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

  it('a discard settles the round without resolving it (AC2)', () => {
    const state = createInitialState({ startingHand: ['p0'], adversaryHand: ['a0'] });
    const discarded = transition(state, { type: 'discard-spirit', spiritId: 'p0' });
    expect(discarded.result.legal).toBe(true);
    expect(discarded.state.phase).toBe('discard');
    expect(discarded.state.playerDiscard).toEqual(['p0']);

    const settled = transition(discarded.state, { type: 'end-turn' });
    expect(settled.result.legal).toBe(true);
    expect(settled.state.phase).toBe('idle');
  });

  it('rejects a discard from draw and game-over with a readable reason (AC2)', () => {
    // This is the legacy one-action turn: with draw-and-play and turn-draw off a
    // draw ends the turn, so both discard events refuse the `draw` phase.
    // (With turn-draw on the parked `draw` phase is the full action window,
    // covered by TheRisingTurnDrawPhaseWindow.)
    setDrawAndPlayOverride(false);
    setTurnDrawOverride(false);
    try {
      const base = handState(['card']);
      const rejected: ReadonlyArray<{ phase: RisingPhase; pattern: RegExp }> = [
        { phase: 'draw', pattern: /Cannot discard while in phase "draw"/ },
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
    } finally {
      resetDrawAndPlayOverride();
      resetTurnDrawOverride();
    }
  });

  it('accepts a second discard-spirit in discard phase (AC1, AC6)', () => {
    // First discard: idle → discard phase
    const state = handState(['a', 'b', 'c']);
    const first = transition(state, { type: 'discard-spirit', spiritId: 'a' });
    expect(first.result.legal).toBe(true);
    expect(first.state.phase).toBe('discard');
    expect(first.state.playerDiscard).toEqual(['a']);
    expect(first.state.hand).toEqual(['b', 'c']);

    // Second discard: discard → discard phase (phase unchanged)
    const second = transition(first.state, {
      type: 'discard-spirit',
      spiritId: 'b',
    });
    expect(second.result.legal).toBe(true);
    expect(second.state.phase).toBe('discard'); // still discard
    expect(second.state.playerDiscard).toEqual(['a', 'b']);
    expect(second.state.hand).toEqual(['c']);

    // end-turn finally closes the discard phase
    const ended = transition(second.state, { type: 'end-turn' });
    expect(ended.result.legal).toBe(true);
    expect(ended.state.phase).toBe('idle');
  });

  it('accepts a second adversary-discard in discard phase (AC2, AC6)', () => {
    const state = createInitialState({
      startingHand: [],
      adversaryHand: ['x', 'y'],
    });
    const first = transition(state, {
      type: 'adversary-discard',
      adversaryId: 'x',
    });
    expect(first.result.legal).toBe(true);
    expect(first.state.adversaryDiscard).toEqual(['x']);
    expect(first.state.phase).toBe('discard');

    const second = transition(first.state, {
      type: 'adversary-discard',
      adversaryId: 'y',
    });
    expect(second.result.legal).toBe(true);
    expect(second.state.phase).toBe('discard');
    expect(second.state.adversaryDiscard).toEqual(['x', 'y']);
  });

  it('rejects non-discard transitions in discard phase (AC5)', () => {
    const state = handState(['card']);
    const discarded = transition(state, { type: 'discard-spirit', spiritId: 'card' });
    expect(discarded.result.legal).toBe(true);
    expect(discarded.state.phase).toBe('discard');

    const place = transition(discarded.state, {
      type: 'place-spirit',
      slotIndex: 0,
      placement: placement('card', 1110),
    });
    expect(place.result.legal).toBe(false);

    const draw = transition(discarded.state, { type: 'draw' });
    expect(draw.result.legal).toBe(false);

    const retire = transition(discarded.state, {
      type: 'retire-spirit',
      slotIndex: 0,
    });
    expect(retire.result.legal).toBe(false);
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

    // Under draw-and-play the draw is not a standalone turn: it must be
    // followed by a play or a discard, so the side discards directly from the
    // `draw` phase (RISE-0MX1UKVAG0091C9L). Pin the turn-draw pass OFF: with
    // the pass on (RISE-0MXN5P2Q100756OO) the drawn turn settles instead.
    setTurnDrawOverride(false);
    const prematureEnd = transition(drawn.state, { type: 'end-turn' });
    expect(prematureEnd.result.legal).toBe(false);
    resetTurnDrawOverride();
    const discarded = transition(drawn.state, { type: 'discard-spirit', spiritId: 'cap-1' });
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

  it('defaults a payload written before the discard piles to empty arrays (additive, no bump of its own)', () => {
    const current = createInitialState({ seed: 'legacy-discard' });
    const { playerDiscard: _playerDiscard, adversaryDiscard: _adversaryDiscard, ...legacy } = current;

    // The fields are additive, not a clean break, so they needed no bump of
    // their own; the version is 7 because the key-moments deck plumbing bumped
    // the schema (RISE-0MWJ74HWP002J54C).
    expect(RISING_STATE_VERSION).toBe(9);
    expect(legacy.version).toBe(9);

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

// ── Retiring a timeline stack (RISE-0MWKLL0HS006M2HL) ──────
//
// Parent RISE-0MWJNKOGN006RSS0 (AC1–AC5; producer answers Q1 = A, Q3 = B;
// plan decisions PD2/PD3). A card may be retired only from an **uncontested**
// slot — no opposing stack — and selecting the slot selects the **whole**
// stack, which leaves the board for that side's face-up discard pile in stack
// order. The phase becomes `discard`, so the ordinary `end-turn` settle picks
// it up; no new phase, no persisted field and no `RISING_STATE_VERSION` bump
// are needed because the board and both discard piles already exist in v7.
//
// These specs were red-pinned in RISE-0MWKLL0HS006M2HL (test-first, precedent
// RISE-0MVKU0RPE0072VAT); the `retire-spirit` / `adversary-retire` events and
// their transition landed in RISE-0MWKLL1DN003563D, which flipped every pin to
// a real pass. The event shape is PD2 — a slot index, never card ids — and the
// reasons the transition refuses with are part of the contract:
//
//   - contested slot      → a reason matching /contested/i
//   - wrong phase         → /Cannot retire while in phase "<phase>"/
//                           (game-over: /game is over/i)
//   - invalid slot index  → /not a valid board slot/
//   - empty own stack     → a reason matching /nothing to retire/i

/** A retire event, either side (PD2 — the whole stack is derived from the slot). */
type RetireEvent =
  | { readonly type: 'retire-spirit'; readonly slotIndex: number }
  | { readonly type: 'adversary-retire'; readonly slotIndex: number };

/** Apply a retire event through the transition. */
function applyRetire(state: RisingState, event: RetireEvent): TransitionResult {
  return transition(state, event);
}

/** A state whose board carries the given whole stacks (bottom → top). */
function boardWithStacks(
  state: RisingState,
  stacks: ReadonlyArray<{
    readonly side: 'player' | 'adversary';
    readonly slotIndex: number;
    readonly cardIds: readonly string[];
  }>,
): RisingState {
  const board = state.board.map((slot, slotIndex) => {
    const next = { player: [...slot.player], adversary: [...slot.adversary] };
    for (const stack of stacks.filter((entry) => entry.slotIndex === slotIndex)) {
      if (stack.side === 'player') {
        next.player = stack.cardIds.map((spiritId) => placement(spiritId, 1110));
      } else {
        next.adversary = stack.cardIds.map((adversaryId) => adversaryPlacement(adversaryId));
      }
    }
    return next;
  });
  return { ...state, board };
}

/**
 * Assert a rejected retire changed **nothing** (parent AC4, atomic rejection):
 * the input state object comes back untouched and every field AC2 names — the
 * board, both discard piles, both hands, both decks and the phase — is
 * unchanged.
 */
function expectAtomicRejection(
  rejected: TransitionResult,
  state: RisingState,
  pattern: RegExp,
): void {
  expect(rejected.result.legal).toBe(false);
  if (!rejected.result.legal) {
    expect(rejected.result.reason).toMatch(pattern);
  }
  expect(rejected.state).toBe(state);
  expect(rejected.state.board).toEqual(state.board);
  expect(rejected.state.playerDiscard).toEqual(state.playerDiscard);
  expect(rejected.state.adversaryDiscard).toEqual(state.adversaryDiscard);
  expect(rejected.state.hand).toEqual(state.hand);
  expect(rejected.state.adversaryHand).toEqual(state.adversaryHand);
  expect(rejected.state.drawDeck).toEqual(state.drawDeck);
  expect(rejected.state.adversaryDeck).toEqual(state.adversaryDeck);
  expect(rejected.state.phase).toBe(state.phase);
}

describe('TheRisingState — retire a timeline stack (RISE-0MWKLL0HS006M2HL)', () => {
  it('retires the whole uncontested player stack to the pile in stack order (AC1)', () => {
    const base = emptyBoardState({ playerDiscard: ['earlier-card'] });
    const state = boardWithStacks(base, [
      { side: 'player', slotIndex: 2, cardIds: [SPIRIT_ID, OTHER_SPIRIT_ID] },
    ]);

    const retired = applyRetire(state, { type: 'retire-spirit', slotIndex: 2 });

    expect(retired.result.legal).toBe(true);
    expect(retired.state.phase).toBe('discard');
    // The **whole** stack leaves, bottom to top, appended to the face-up pile.
    expect(retired.state.playerDiscard).toEqual([
      'earlier-card',
      SPIRIT_ID,
      OTHER_SPIRIT_ID,
    ]);
    expect(retired.state.board[2]?.player).toEqual([]);
    // The slot's opposing side and every other slot are untouched.
    expect(retired.state.board[2]?.adversary).toEqual([]);
    expect(retired.state.board.filter((_slot, index) => index !== 2)).toEqual(
      state.board.filter((_slot, index) => index !== 2),
    );
    // A board card leaves; no hand and no deck changes.
    expect(retired.state.hand).toEqual(state.hand);
    expect(retired.state.adversaryHand).toEqual(state.adversaryHand);
    expect(retired.state.drawDeck).toEqual(state.drawDeck);
    expect(retired.state.adversaryDeck).toEqual(state.adversaryDeck);
  });

  it('retires the whole uncontested adversary stack to the adversary pile in stack order (AC1)', () => {
    const base = emptyBoardState({ adversaryDiscard: ['earlier-adv'] });
    const state = boardWithStacks(base, [
      { side: 'adversary', slotIndex: 4, cardIds: ['henry-ii', 'strongbow'] },
    ]);

    const retired = applyRetire(state, { type: 'adversary-retire', slotIndex: 4 });

    expect(retired.result.legal).toBe(true);
    expect(retired.state.phase).toBe('discard');
    expect(retired.state.adversaryDiscard).toEqual(['earlier-adv', 'henry-ii', 'strongbow']);
    expect(retired.state.board[4]?.adversary).toEqual([]);
    expect(retired.state.board[4]?.player).toEqual([]);
    expect(retired.state.playerDiscard).toEqual(state.playerDiscard);
    expect(retired.state.board.filter((_slot, index) => index !== 4)).toEqual(
      state.board.filter((_slot, index) => index !== 4),
    );
    expect(retired.state.adversaryHand).toEqual(state.adversaryHand);
  });

  it('rejects a contested slot with a readable reason and no state change (AC2)', () => {
    const state = boardWithStacks(emptyBoardState(), [
      { side: 'player', slotIndex: 1, cardIds: [SPIRIT_ID, OTHER_SPIRIT_ID] },
      { side: 'adversary', slotIndex: 1, cardIds: ['henry-ii'] },
    ]);

    // Neither side may retire out of a contested slot.
    expectAtomicRejection(
      applyRetire(state, { type: 'retire-spirit', slotIndex: 1 }),
      state,
      /contested/i,
    );
    expectAtomicRejection(
      applyRetire(state, { type: 'adversary-retire', slotIndex: 1 }),
      state,
      /contested/i,
    );
  });

  it('rejects a retire from draw, discard and game-over with a readable reason (AC2)', () => {
    // The `draw` refusal is the pre-turn-draw ruleset: with turn-draw on the
    // parked `draw` phase admits every action that was legal from `idle`
    // (TheRisingTurnDrawPhaseWindow).
    setTurnDrawOverride(false);
    try {
      const base = boardWithStacks(
        { ...emptyBoardState(), hand: ['hand-card'], adversaryHand: ['strongbow'] },
        [
          { side: 'player', slotIndex: 0, cardIds: [SPIRIT_ID] },
          { side: 'adversary', slotIndex: 3, cardIds: ['henry-ii'] },
        ],
      );
      const rejectedPhases: ReadonlyArray<{ phase: RisingPhase; pattern: RegExp }> = [
        { phase: 'draw', pattern: /Cannot retire while in phase "draw"/ },
        { phase: 'discard', pattern: /Cannot retire while in phase "discard"/ },
        { phase: 'game-over', pattern: /game is over/i },
      ];

      for (const { phase, pattern } of rejectedPhases) {
        const state: RisingState = { ...base, phase };
        expectAtomicRejection(
          applyRetire(state, { type: 'retire-spirit', slotIndex: 0 }),
          state,
          pattern,
        );
        expectAtomicRejection(
          applyRetire(state, { type: 'adversary-retire', slotIndex: 3 }),
          state,
          pattern,
        );
      }
    } finally {
      resetTurnDrawOverride();
    }
  });

  it('rejects an invalid slot index with a readable reason and no state change (AC2)', () => {
    const state = boardWithStacks(emptyBoardState(), [
      { side: 'player', slotIndex: 0, cardIds: [SPIRIT_ID] },
      { side: 'adversary', slotIndex: 0, cardIds: ['henry-ii'] },
    ]);

    for (const slotIndex of [-1, BOARD_SLOT_COUNT, 1.5]) {
      expectAtomicRejection(
        applyRetire(state, { type: 'retire-spirit', slotIndex }),
        state,
        /not a valid board slot/,
      );
      expectAtomicRejection(
        applyRetire(state, { type: 'adversary-retire', slotIndex }),
        state,
        /not a valid board slot/,
      );
    }
  });

  it('rejects retiring a slot whose own stack is empty (AC2)', () => {
    // Slot 0 is uncontested but holds only the **opposing** side; slot 1 holds
    // only the player; slot 2 is empty on both sides.
    const state = boardWithStacks(emptyBoardState(), [
      { side: 'adversary', slotIndex: 0, cardIds: ['henry-ii'] },
      { side: 'player', slotIndex: 1, cardIds: [SPIRIT_ID] },
    ]);

    expectAtomicRejection(
      applyRetire(state, { type: 'retire-spirit', slotIndex: 0 }),
      state,
      /nothing to retire/i,
    );
    expectAtomicRejection(
      applyRetire(state, { type: 'adversary-retire', slotIndex: 1 }),
      state,
      /nothing to retire/i,
    );
    expectAtomicRejection(
      applyRetire(state, { type: 'retire-spirit', slotIndex: 2 }),
      state,
      /nothing to retire/i,
    );
  });

  it('keeps RISING_STATE_VERSION at 7 — retiring adds no persisted field (AC3)', () => {
    // The board and both discard piles already exist, so the action is
    // additive and old saves keep loading. This is a plain `it`: it holds
    // today and must keep holding once the transition lands.
    expect(RISING_STATE_VERSION).toBe(9);
  });

  it('exposes the single eligibility seam the interaction layer consumes (AC1)', () => {
    // `retireRejection` is exported so the drop highlight, the drop acceptance
    // and the click rejection can never disagree with the transition.
    const state = boardWithStacks(emptyBoardState(), [
      { side: 'player', slotIndex: 0, cardIds: [SPIRIT_ID] },
      { side: 'player', slotIndex: 1, cardIds: [SPIRIT_ID] },
      { side: 'adversary', slotIndex: 1, cardIds: ['henry-ii'] },
      { side: 'adversary', slotIndex: 3, cardIds: ['strongbow'] },
    ]);

    // An uncontested own stack is retirable by its owner, and by neither side
    // otherwise.
    expect(retireRejection(state.board, 0, 'player')).toBeNull();
    expect(retireRejection(state.board, 0, 'adversary')).toMatch(/nothing to retire/i);
    expect(retireRejection(state.board, 3, 'adversary')).toBeNull();
    // A contested slot is refused for both sides.
    expect(retireRejection(state.board, 1, 'player')).toMatch(/contested/i);
    expect(retireRejection(state.board, 1, 'adversary')).toMatch(/contested/i);
    // An empty slot and an out-of-range index are refused too.
    expect(retireRejection(state.board, 2, 'player')).toMatch(/nothing to retire/i);
    expect(retireRejection(state.board, BOARD_SLOT_COUNT, 'player')).toMatch(
      /not a valid board slot/,
    );
  });

  it('settles a retired state with one end-turn and round-trips it byte-identically (AC3)', () => {
    const state = boardWithStacks(emptyBoardState(), [
      { side: 'player', slotIndex: 1, cardIds: [SPIRIT_ID, OTHER_SPIRIT_ID] },
    ]);
    const retired = applyRetire(state, { type: 'retire-spirit', slotIndex: 1 });
    expect(retired.result.legal).toBe(true);
    expect(retired.state.phase).toBe('discard');

    // The retired state is a legal settle target: exactly one end-turn settles
    // the round and advances the turn.
    const settled = transition(retired.state, { type: 'end-turn' });
    expect(settled.result.legal).toBe(true);
    expect(settled.state.phase).toBe('idle');
    expect(settled.state.turn).toBe(retired.state.turn + 1);

    // No new persisted field: the retired state has exactly the state's shape.
    expect(Object.keys(retired.state).sort()).toEqual(Object.keys(state).sort());

    // …and it round-trips through the save/load helpers byte-identically.
    expect(isRisingState(retired.state)).toBe(true);
    const serialised = serializeRisingState(retired.state);
    expect(serializeRisingState(deserializeRisingState(serialised))).toBe(serialised);
    expect(deserializeRisingState(serialised)).toEqual(retired.state);
  });
});

// ── Batch discard (RISE-0MW3UHJLT002YGCX) ──────────────────
//
// Parent RISE-0MW0VJGYW006N3LQ: the discard action takes an **ordered set** of
// hand cards and applies it all-or-nothing, appending the whole set to the
// face-up pile in the supplied (hand) order. The precedent is `place-spirit`'s
// `placements[]`: one transition per turn, never N single-card transitions. The
// slices read the hand, the carried set and the expected post-discard state
// from `discardBatchFixtures`, so pile order cannot drift between them.

describe('TheRisingState — batch discard (RISE-0MW3UHJLT002YGCX)', () => {
  it('appends a three-card selection to the pile in supplied hand order (AC1/AC3)', () => {
    const state = buildDiscardBatchState();
    const expected = expectedBatchDiscardOutcome();

    const discarded = transition(state, {
      type: 'discard-spirit',
      spiritIds: BATCH_DISCARD_SELECTION.cardIds,
    });

    expect(discarded.result.legal).toBe(true);
    expect(discarded.state.phase).toBe(expected.phase);
    expect(discarded.state.hand).toEqual(expected.hand);
    expect(discarded.state.playerDiscard).toEqual(expected.playerDiscard);
    expect(discarded.state.playerDiscard).toEqual(BATCH_DISCARD_SELECTION.cardIds);
    // No card returns to the deck, nothing is reshuffled, the board is untouched.
    expect(discarded.state.drawDeck).toEqual(BATCH_DRAW_DECK);
    expect(discarded.state.board).toEqual(state.board);
    expect(discarded.state.adversaryDiscard).toEqual([]);
  });

  it('appends in the supplied order, never by hand position or another sort (AC3)', () => {
    const state = buildDiscardBatchState();
    // Two hand cards supplied in reverse hand order: the pile follows the set.
    const supplied = ['tom-clarke', 'maud-gonne'];

    const discarded = transition(state, { type: 'discard-spirit', spiritIds: supplied });

    expect(discarded.result.legal).toBe(true);
    expect(discarded.state.playerDiscard).toEqual(supplied);
    expect(discarded.state.playerDiscard).not.toEqual([...supplied].reverse());
    expect(discarded.state.hand).toEqual(['anna-parnell', 'james-stephens']);
  });

  it('treats a one-element set exactly like the single-card discard (AC1)', () => {
    const state = buildDiscardBatchState();
    const cardIds = BATCH_SINGLE_CARD_SELECTION.cardIds;

    const legacy = transition(state, { type: 'discard-spirit', spiritId: cardIds[0]! });
    const batch = transition(state, { type: 'discard-spirit', spiritIds: cardIds });

    expect(batch.result).toEqual(legacy.result);
    expect(batch.state).toEqual(legacy.state);
    expect(batch.state).toEqual({
      ...state,
      phase: 'discard',
      hand: ['maud-gonne', 'james-stephens', 'tom-clarke'],
      playerDiscard: cardIds,
    });
    // …and the shared fixture agrees with the single-card outcome.
    expect(batch.state).toEqual({ ...state, ...expectedDiscardOutcome(state, cardIds) });
  });

  it('rejects a set naming a card that is not in hand, leaving the state untouched (AC2)', () => {
    const state = buildDiscardBatchState();
    const snapshot = JSON.stringify(state);
    // `fanny-parnell` is in the draw deck, not the hand.
    const set = [BATCH_DISCARD_SELECTION.cardIds[0]!, 'fanny-parnell'];

    const rejected = transition(state, { type: 'discard-spirit', spiritIds: set });

    expect(rejected.result.legal).toBe(false);
    if (!rejected.result.legal) {
      expect(rejected.result.reason).toMatch(/"fanny-parnell" is not in hand/);
    }
    expect(rejected.state).toBe(state);
    expect(JSON.stringify(state)).toBe(snapshot);
  });

  it('rejects a repeated card in the set, leaving the state untouched (AC2)', () => {
    const state = buildDiscardBatchState();
    const [first] = BATCH_DISCARD_SELECTION.cardIds;

    const rejected = transition(state, { type: 'discard-spirit', spiritIds: [first!, first!] });

    expect(rejected.result.legal).toBe(false);
    if (!rejected.result.legal) {
      expect(rejected.result.reason).toMatch(new RegExp(`"${first}" appears more than once`));
    }
    expect(rejected.state).toBe(state);
    expect(rejected.state.playerDiscard).toEqual([]);
  });

  it('rejects a batch in a phase that forbids a discard, leaving the state untouched (AC2)', () => {
    // The legacy one-action turn: with draw-and-play and turn-draw off, `draw`
    // forbids a discard. `game-over` forbids it either way.
    setDrawAndPlayOverride(false);
    setTurnDrawOverride(false);
    try {
      const base = buildDiscardBatchState();
      const phases: readonly RisingPhase[] = ['draw', 'game-over'];

      for (const phase of phases) {
        const state: RisingState = { ...base, phase };
        const rejected = transition(state, {
          type: 'discard-spirit',
          spiritIds: BATCH_DISCARD_SELECTION.cardIds,
        });

        expect(rejected.result.legal, phase).toBe(false);
        if (!rejected.result.legal) {
          expect(rejected.result.reason).toMatch(/Cannot discard while in phase|game is over/i);
        }
        expect(rejected.state, phase).toBe(state);
      }
    } finally {
      resetDrawAndPlayOverride();
      resetTurnDrawOverride();
    }
  });

  it('rejects an empty set, leaving the state untouched (AC2)', () => {
    const state = buildDiscardBatchState();

    const rejected = transition(state, { type: 'discard-spirit', spiritIds: [] });

    expect(rejected.result.legal).toBe(false);
    if (!rejected.result.legal) {
      expect(rejected.result.reason).toMatch(/at least one card/);
    }
    expect(rejected.state).toBe(state);
    expect(rejected.state.playerDiscard).toEqual([]);
  });

  it('sets the discard phase once and settles from the single post-batch state (AC4)', () => {
    const state = buildDiscardBatchState();
    const snapshot = JSON.stringify(state);

    const discarded = transition(state, {
      type: 'discard-spirit',
      spiritIds: BATCH_DISCARD_SELECTION.cardIds,
    });

    // One transition already holds the whole batch: no per-card intermediate
    // phase was written into the input state.
    expect(discarded.state.phase).toBe('discard');
    expect(JSON.stringify(state)).toBe(snapshot);

    const settled = transition(discarded.state, { type: 'end-turn' });
    expect(settled.result.legal).toBe(true);
    expect(settled.state.phase).toBe('idle');
    expect(settled.state.turn).toBe(discarded.state.turn + 1);
    // Every card of the batch stays on the pile, in order, across the settle.
    expect(settled.state.playerDiscard).toEqual(BATCH_DISCARD_SELECTION.cardIds);
  });

  it('keeps RISING_STATE_VERSION at 7 and the pile a plain id list (AC6)', () => {
    const state = buildDiscardBatchState();
    const discarded = transition(state, {
      type: 'discard-spirit',
      spiritIds: BATCH_DISCARD_SELECTION.cardIds,
    }).state;

    // The batch is an event, not a persisted shape: events are never in the
    // wire format, so the state version does not move.
    expect(RISING_STATE_VERSION).toBe(9);
    expect(discarded.version).toBe(RISING_STATE_VERSION);
    expect(discarded.playerDiscard.every((cardId) => typeof cardId === 'string')).toBe(true);

    const restored = deserializeRisingState(serializeRisingState(discarded));
    expect(restored.playerDiscard).toEqual(BATCH_DISCARD_SELECTION.cardIds);
    expect(restored.version).toBe(RISING_STATE_VERSION);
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
    expect(state.board.every((slot) => slot.player.length > 0), 'the exhausted state is a full side').toBe(true);
    expect(state.hand).toHaveLength(0);
    expect(state.drawDeck).toHaveLength(0);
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
    // Henry II (strength 3) meets Ruaidrí (strength 3) — a tied contest, which
    // resolution answers with a mutual destruction (both cards leave, nobody
    // scores) rather than the retired "player wins" mapping — yet the
    // placement is legal: only coexistence is enforced, not the AI's win rule.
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
    // George Wyndham (1863–1913, adult window 1883–1913) may contest Davitt's
    // slot 2 (window 1866–1906): the pair overlaps 1883–1906. Carson (d. 1916)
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


// ── v5 save schema: `clock` leaves the state behind a v4→v5 migration ──────
//
// The death-date clock dies with the retired clock mechanic
// (RISE-0MVRZKAKN002SFWM, parent RISE-0MVPY83CA00335W3): `clock` leaves
// {@link RisingState}, the wire format and the structural guard, and
// `RISING_STATE_VERSION` moves 4 → 5 behind a `migrate` hook so an existing v4
// save still loads. These assertions were written **before** the schema change
// and are unchanged by it.

/**
 * A v4 wire payload: the current state shape plus the retired `clock` field.
 *
 * A real v4 save carries `clock` (the death-date year) and `version: 4`; both
 * are what the migration has to deal with.
 */
function v4WirePayload(overrides: Partial<RisingState> = {}): string {
  return JSON.stringify({
    ...createInitialState({ seed: 'v4-fixture' }),
    version: 4,
    clock: 1400,
    ...overrides,
  });
}

describe('TheRisingState — v5 schema: clock removed, v4 payloads migrated', () => {
  it('bumps the state version to 5', () => {
    expect(RISING_STATE_VERSION).toBe(9);
    expect(createInitialState().version).toBe(RISING_STATE_VERSION);
    expect(THERISING_SAVE_SCHEMA_VERSION).toBe(RISING_STATE_VERSION);
    expect(risingStateSerializer.schemaVersion).toBe(RISING_STATE_VERSION);
  });

  it('holds no clock on the state and writes none into the serialised payload', () => {
    const state = createInitialState();
    expect(Object.keys(state)).not.toContain('clock');
    expect('clock' in state).toBe(false);

    const wire = JSON.parse(serializeRisingState(state)) as Record<string, unknown>;
    expect(Object.keys(wire)).not.toContain('clock');
    expect('clock' in wire).toBe(false);
  });

  it('rejects a current-schema payload that still carries clock', () => {
    // `clock` is a retired field, rejected like the v3 leftovers — a save that
    // claims v5 but still carries it must not load silently.
    const state = createInitialState();
    expect(isRisingState({ ...state, clock: 1169 })).toBe(false);
    expect(() => deserializeRisingState(JSON.stringify({ ...state, clock: 1169 }))).toThrow(
      /structure does not match/,
    );
  });

  it('loads a v4 payload carrying clock, yielding a state with no clock property', () => {
    const state = createInitialState({ seed: 'v4-fixture' });
    const restored = deserializeRisingStateVersioned({
      schemaVersion: 4,
      data: v4WirePayload(),
    });

    expect('clock' in restored).toBe(false);
    expect(restored).toEqual(state);
    expect(isRisingState(restored)).toBe(true);
  });

  it('preserves the rest of a v4 payload across the migration', () => {
    // A mid-match v4 save: the clock is the only thing the migration drops.
    const restored = deserializeRisingStateVersioned({
      schemaVersion: 4,
      data: v4WirePayload({
        phase: 'place',
        turn: 4,
        playerVp: 7,
        adversaryVp: 3,
        gameOver: false,
      }),
    });

    expect('clock' in restored).toBe(false);
    expect(restored.phase).toBe('place');
    expect(restored.turn).toBe(4);
    expect(restored.playerVp).toBe(7);
    expect(restored.adversaryVp).toBe(3);
    expect(restored.version).toBe(RISING_STATE_VERSION);
  });

  it('round-trips a v5 payload unchanged', () => {
    const state = createInitialState({ seed: 'v5-round-trip', drawDeck: [SPIRIT_ID] });
    const payload = serializeRisingStateVersioned(state);

    expect(payload.schemaVersion).toBe(RISING_STATE_VERSION);
    expect(JSON.parse(payload.data)).toEqual(JSON.parse(serializeRisingState(state)));
    expect(deserializeRisingStateVersioned(payload)).toEqual(state);

    // …and a re-save is byte-identical to the first save.
    expect(serializeRisingStateVersioned(deserializeRisingStateVersioned(payload))).toEqual(payload);
  });

  it('still rejects a payload from a newer schema', () => {
    // Forward-migrate-only is unchanged: a v7 save is never guessed at.
    const payload = serializeRisingStateVersioned(createInitialState());
    expect(() =>
      deserializeRisingStateVersioned({ ...payload, schemaVersion: RISING_STATE_VERSION + 1 }),
    ).toThrow(/Incompatible save version/);
    expect(() =>
      deserializeRisingStateVersioned({ ...payload, schemaVersion: RISING_STATE_VERSION + 2 }),
    ).toThrow(/Incompatible save version/);
  });

  it('is total: a v4 payload that already lacks clock migrates without throwing', () => {
    const state = createInitialState({ seed: 'v4-no-clock' });
    const withoutClock = JSON.stringify({ ...state, version: 4 });

    expect(() =>
      deserializeRisingStateVersioned({ schemaVersion: 4, data: withoutClock }),
    ).not.toThrow();
    const restored = deserializeRisingStateVersioned({ schemaVersion: 4, data: withoutClock });
    expect('clock' in restored).toBe(false);
    expect(restored).toEqual(state);
  });

  it('reports a malformed v4 payload with the canonical loader error, not a migration crash', () => {
    // The hook is total: it passes anything it cannot migrate straight through
    // so the structural parser owns the diagnosis.
    expect(() =>
      deserializeRisingStateVersioned({ schemaVersion: 4, data: 'not json' }),
    ).toThrow(/not valid JSON/);
    expect(() =>
      deserializeRisingStateVersioned({ schemaVersion: 4, data: 'null' }),
    ).toThrow(/structure does not match/);
  });

  it('migrates as a pure function of the payload', () => {
    const migrate = risingStateSerializer.migrate;
    expect(typeof migrate).toBe('function');

    const v4 = v4WirePayload();
    const first = migrate!(v4, 4);
    const second = migrate!(v4, 4);

    // Deterministic: same input, same output — no clock, no randomness.
    expect(first).toBe(second);
    // The migrated data is current-schema shaped: no clock, version bumped.
    const migrated = JSON.parse(first) as Record<string, unknown>;
    expect('clock' in migrated).toBe(false);
    expect(migrated.version).toBe(RISING_STATE_VERSION);
    // Pure: the input payload is not mutated.
    expect(v4).toContain('"clock"');
    expect((JSON.parse(v4) as Record<string, unknown>).version).toBe(4);
  });
});

// ── v6 save schema: the retired +1 chronological bonus leaves the record ────
//
// `lastFaceOff.placementBonus` (RISE-0MVTU0HG7002DZWM) was folded from the
// chronological bonus; with the bonus retired the field leaves the record, the
// structural guard and the wire format, and `RISING_STATE_VERSION` moves 5 → 6
// behind the same `migrate` hook so a v5 save still loads.

/**
 * A v5 wire payload: the current state shape plus `lastFaceOff.placementBonus`.
 */
function v5WirePayload(): string {
  const state = createInitialState({ seed: 'v5-fixture' });
  return JSON.stringify({
    ...state,
    version: 5,
    lastFaceOff: {
      slotIndex: 2,
      spiritId: PLAYER_CARD,
      adversaryId: ADVERSARY_CARD,
      spiritStrength: 3,
      placementBonus: 1,
      playerTotal: 4,
      adversaryTotal: 3,
      outcome: 'player',
      loserRemoved: 'adversary',
      playerVp: 3,
      adversaryVp: 0,
      direction: 'player-play',
    },
  });
}

describe('TheRisingState — v6 schema: placementBonus dropped, v5 payloads migrated', () => {
  it('loads a v5 payload carrying the retired placement bonus, dropping the field', () => {
    const restored = deserializeRisingStateVersioned({
      schemaVersion: 5,
      data: v5WirePayload(),
    });

    expect(restored.version).toBe(RISING_STATE_VERSION);
    expect(restored.lastFaceOff).not.toHaveProperty('placementBonus');
    // The rest of the record survives: only the retired field is dropped.
    expect(restored.lastFaceOff).toMatchObject({
      slotIndex: 2,
      spiritId: PLAYER_CARD,
      adversaryId: ADVERSARY_CARD,
      spiritStrength: 3,
      playerTotal: 4,
      adversaryTotal: 3,
      outcome: 'player',
      loserRemoved: 'adversary',
      playerVp: 3,
      adversaryVp: 0,
      direction: 'player-play',
    });
    expect(isRisingState(restored)).toBe(true);
  });

  it('is total: a v5 payload that already lacks placementBonus migrates without throwing', () => {
    const migrated = migrateRisingSerializedState(
      JSON.stringify({ ...createInitialState({ seed: 'v5-no-bonus' }), version: 5 }),
      5,
    );
    const restored = deserializeRisingState(migrated);
    expect(restored.version).toBe(RISING_STATE_VERSION);
    expect(isRisingState(restored)).toBe(true);
  });

  it('leaves an absent lastFaceOff untouched across the migration', () => {
    const withoutRecord = JSON.stringify({ ...createInitialState({ seed: 'v5-null-record' }), version: 5, lastFaceOff: null });
    expect(() => deserializeRisingStateVersioned({ schemaVersion: 5, data: withoutRecord })).not.toThrow();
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
/** Anna Parnell (1852–1911, adult window 1872–1911). */
const ANNA_CARD = 'anna-parnell';
/** Constance Markievicz (1868–1927, adult window 1886–1927). */
const MARKIEVICZ_CARD = 'constance-markievicz';
/** Thomas Francis Meagher (1823–1867, adult window 1843–1867). */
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

// ── Tie face-off records, reducer validation and additive save load ──────
// RISE-0MVRMIB7Z008P1HB: the persisted record and the `resolve-slot` reducer
// accept the tie outcome — two removals, no winner, no both-card VP — while
// still rejecting any removal count the rules could not have produced, and a
// pre-change checkpoint loads without a schema bump.

describe('TheRisingState — tie face-off records (RISE-0MVRMIB7Z008P1HB AC1)', () => {
  it('round-trips a persisted tie record: outcome tie, no loser removed', () => {
    const state: RisingState = {
      ...emptyBoardState({ phase: 'place', turn: 7 }),
      lastFaceOff: tieFaceOffRecord(),
    };

    // The record survives a full JSON round trip (the checkpoint wire form).
    const wire = JSON.parse(serializeRisingState(state)) as Record<string, unknown>;
    const restored = deserializeRisingState(JSON.stringify(wire));

    expect(restored.lastFaceOff).toEqual(tieFaceOffRecord());
    expect(restored.lastFaceOff?.outcome).toBe('tie');
    expect(restored.lastFaceOff?.loserRemoved).toBeNull();
    expect(restored.lastFaceOff).not.toHaveProperty('playerWon');
    expect(isFaceOffRecord(restored.lastFaceOff)).toBe(true);
    expect(isRisingState(restored)).toBe(true);
    expect(restored).toEqual(state);
  });

  it('rejects a record that contradicts its own outcome', () => {
    // The three pairings the rules can produce…
    expect(isFaceOffRecord(tieFaceOffRecord())).toBe(true);
    expect(
      isFaceOffRecord(tieFaceOffRecord({ outcome: 'player', loserRemoved: 'adversary' })),
    ).toBe(true);
    expect(
      isFaceOffRecord(tieFaceOffRecord({ outcome: 'adversary', loserRemoved: 'player' })),
    ).toBe(true);

    // …and every contradiction, rejected by name.
    const contradictions: ReadonlyArray<readonly [string, Partial<FaceOffRecord>]> = [
      ['a tie naming a removed loser', { loserRemoved: 'adversary' }],
      ['a tie naming the player as the removed loser', { loserRemoved: 'player' }],
      ['a player win with no loser removed', { outcome: 'player', loserRemoved: null }],
      ['an adversary win removing the adversary', { outcome: 'adversary', loserRemoved: 'adversary' }],
    ];
    for (const [label, overrides] of contradictions) {
      expect(isFaceOffRecord(tieFaceOffRecord(overrides)), label).toBe(false);

      const corrupted = { ...emptyBoardState(), lastFaceOff: tieFaceOffRecord(overrides) };
      expect(isRisingState(corrupted), label).toBe(false);
      expect(() => deserializeRisingState(JSON.stringify(corrupted)), label).toThrow(
        /structure does not match/,
      );
    }
  });
});

describe('TheRisingState — pre-tie checkpoints load (RISE-0MVRMIB7Z008P1HB AC2)', () => {
  it('derives the outcome from the stored totals and drops the retired playerWon flag', () => {
    const cases: ReadonlyArray<
      readonly [string, Record<string, unknown>, FaceOffRecord['outcome'], 'player' | 'adversary' | null]
    > = [
      [
        'a player win',
        { playerWon: true, loserRemoved: 'adversary', playerTotal: 3, adversaryTotal: 2 },
        'player',
        'adversary',
      ],
      [
        'an adversary win',
        { playerWon: false, loserRemoved: 'player', playerTotal: 2, adversaryTotal: 3 },
        'adversary',
        'player',
      ],
      // A draw used to be persisted as a player win; it now loads as the tie it
      // is under the current rule (both stacks leave, nobody scores).
      [
        'an equal-total draw',
        { playerWon: true, loserRemoved: 'adversary', playerTotal: 3, adversaryTotal: 3 },
        'tie',
        null,
      ],
    ];

    for (const [label, legacy, outcome, loserRemoved] of cases) {
      const state = {
        ...emptyBoardState({ phase: 'place', turn: 9 }),
        lastFaceOff: legacyFaceOffRecord(legacy),
      };
      // The checkpoint seam: no schema bump, so the payload stays at the
      // current version and needs no migration to load.
      const restored = deserializeRisingStateVersioned({
        schemaVersion: RISING_STATE_VERSION,
        data: JSON.stringify(state),
      });

      expect(restored.lastFaceOff, label).toMatchObject({ outcome, loserRemoved });
      expect(restored.lastFaceOff, label).not.toHaveProperty('playerWon');
      // The rest of the record loads unchanged: only the outcome is re-derived.
      expect(restored.lastFaceOff?.playerTotal, label).toBe(legacy.playerTotal);
      expect(restored.lastFaceOff?.adversaryTotal, label).toBe(legacy.adversaryTotal);
      expect(restored.lastFaceOff?.playerVp, label).toBe(0);
      expect(isFaceOffRecord(restored.lastFaceOff), label).toBe(true);
      // Additive: the version is untouched, and a reload is idempotent.
      expect(restored.version, label).toBe(RISING_STATE_VERSION);
      expect(RISING_STATE_VERSION, label).toBe(9);
      expect(
        deserializeRisingState(serializeRisingState(restored)).lastFaceOff,
        label,
      ).toEqual(restored.lastFaceOff);
    }
  });

  it('passes a current-shape record through the load path unchanged', () => {
    // The outcome is not re-derived when the record already carries one: an
    // explicit adversary win survives even though its stored totals are equal
    // (the loader trusts the current shape and only normalises the legacy one).
    const record = tieFaceOffRecord({ outcome: 'adversary', loserRemoved: 'player' });
    const state = { ...emptyBoardState(), lastFaceOff: record };

    const restored = deserializeRisingStateVersioned({
      schemaVersion: RISING_STATE_VERSION,
      data: JSON.stringify(state),
    });

    expect(restored.lastFaceOff).toEqual(record);
    expect(restored.version).toBe(RISING_STATE_VERSION);
  });
});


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
    // Meagher (window 1843–1867) and Markievicz (window 1888–1927) share no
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

  it('lays non-contemporary play-mates together into a contested slot (RISE-0MVXY2465002GQP8)', () => {
    // Deliberate rule change (RISE-0MVXY2465002GQP8; parent producer decision
    // "Option A"): in a contested slot the play's cards need only coexist with
    // the opposing figure and the player's own stack members. Meagher
    // (window 1843–1867) and Anna (window 1872–1911) share no adult year, yet
    // both overlap Monsell (window 1832–1894), so the two are one decisive
    // action.
    const base = createInitialState({
      startingHand: [MEAGHER_CARD, ANNA_CARD],
      drawDeck: [],
    });
    const state = adversaryAt(base, 'william-monsell-emly', 2);
    const played = transition(state, {
      type: 'place-spirit',
      placements: [at(2, MEAGHER_CARD), at(2, ANNA_CARD)],
    });
    expect(played.result.legal).toBe(true);
    expect(
      stackMembers(played.state.board, 2, 'player').map((member) => member.spiritId),
    ).toEqual([MEAGHER_CARD, ANNA_CARD]);
    expect(played.state.hand).toEqual([]);
    // One action, not one per card: the single-card turn cadence is kept.
    expect(played.state.turn).toBe(state.turn);
    expect(played.state.lastPlacedSpiritId).toBe(ANNA_CARD);
  });

  it('mirrors the contested-stack exception on the adversary side (RISE-0MVXY2465002GQP8)', () => {
    // Clarendon (window 1820–1870) and Wyndham (window 1901–1913) share no
    // adult year, but both overlap Davitt (window 1866–1906), so the same
    // face-off rule lets the adversary lay both into the player-held slot as
    // one action.
    const base = createInitialState({
      adversaryHand: ['earl-clarendon-4th', 'george-wyndham'],
      drawDeck: [],
    });
    const state = playerAt(base, DAVITT_CARD, 1);
    const played = transition(state, {
      type: 'adversary-play',
      placements: [
        { slotIndex: 1, placement: adversaryCard('earl-clarendon-4th') },
        { slotIndex: 1, placement: adversaryCard('george-wyndham') },
      ],
    });
    expect(played.result.legal).toBe(true);
    expect(
      stackMembers(played.state.board, 1, 'adversary').map((member) => member.adversaryId),
    ).toEqual(['earl-clarendon-4th', 'george-wyndham']);
    expect(played.state.adversaryHand).toEqual([]);
  });

  it('scopes the contested-stack exception to contested slots (RISE-0MVXY24AU000C2IT)', () => {
    // Parent AC4 (RISE-0MVWXDQ16003427T): the relaxed rule is symmetric and
    // **scoped** to a face-off. Clarendon (window 1820–1870) and Wyndham
    // (window 1901–1913) share no adult year, so they are one play only when
    // they face a player-held card (the leg asserted by the mirrored test
    // above). Into an empty slot, or a slot holding only the adversary's own
    // stack, the unchanged play-internal rule still parts them.
    const pair = ['earl-clarendon-4th', 'george-wyndham'] as const;
    const play = pair.map((adversaryId) => ({
      slotIndex: 3,
      placement: adversaryCard(adversaryId),
    }));

    // 1. Player-held slot: the contested exception makes the pair one action.
    const contested = playerAt(
      createInitialState({ adversaryHand: [...pair], drawDeck: [] }),
      DAVITT_CARD,
      3,
    );
    const contestedPlay = transition(contested, {
      type: 'adversary-play',
      placements: play,
    });
    expect(contestedPlay.result.legal).toBe(true);
    expect(
      stackMembers(contestedPlay.state.board, 3, 'adversary').map((member) => member.adversaryId),
    ).toEqual([...pair]);

    // 2. Empty slot: no exception applies, so the non-contemporary pair is
    //    still refused — and the board and hand are untouched.
    const empty = createInitialState({ adversaryHand: [...pair], drawDeck: [] });
    const emptyPlay = transition(empty, { type: 'adversary-play', placements: play });
    expect(emptyPlay.result.legal).toBe(false);
    if (!emptyPlay.result.legal) {
      expect(emptyPlay.result.reason).toContain('George Wyndham');
      expect(emptyPlay.result.reason).toContain('George Villiers, 4th Earl of Clarendon');
      expect(emptyPlay.result.reason).toContain('cannot share a stack');
    }
    expect(emptyPlay.state).toBe(empty);

    // 3. Only the adversary's own stack: still uncontested for the rule's
    //    purposes. Salisbury (window 1850–1903) coexists with each card alone,
    //    so the refusal can only come from the play-internal pair rule.
    const ownStack = adversaryAt(
      createInitialState({ adversaryHand: [...pair], drawDeck: [] }),
      'lord-salisbury',
      3,
    );
    const ownStackPlay = transition(ownStack, { type: 'adversary-play', placements: play });
    expect(ownStackPlay.result.legal).toBe(false);
    if (!ownStackPlay.result.legal) {
      expect(ownStackPlay.result.reason).toContain('cannot share a stack');
    }
    expect(ownStackPlay.state).toBe(ownStack);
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
    expect(state.board.filter((slot) => slot.player.length > 0)).toHaveLength(BOARD_SLOT_COUNT - 1);

    const stacked = transition(state, {
      type: 'place-spirit',
      placements: [at(0, 'extra-a'), at(0, 'extra-b')],
    });
    expect(stacked.result.legal).toBe(true);
    expect(stackDepth(stacked.state.board, 0, 'player')).toBe(4);
    expect(stacked.state.board.filter((slot) => slot.player.length > 0)).toHaveLength(BOARD_SLOT_COUNT - 1);

    const filled = transition(stacked.state, {
      type: 'place-spirit',
      placements: [at(BOARD_SLOT_COUNT - 1, 'filler')],
    });
    expect(filled.result.legal).toBe(true);
    expect(filled.state.board.filter((slot) => slot.player.length > 0)).toHaveLength(BOARD_SLOT_COUNT);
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

// ── Gate parity: the adversary uses the player's gate (RISE-0MVXY24AU000C2IT) ──
//
// Parent RISE-0MVWXDQ16003427T, AC3 (single shared gate, adversary half) and
// AC4 (symmetric for the adversary). `playerPlayRejection` and
// `adversaryPlayRejection` both decide through `evaluatePlacementGate`, so the
// player gate and the `adversary-play` transition must return the same verdict
// **and the same copy** for mirrored figures and dates. The mirrors below swap
// which side occupies the slot; the figures carry identical date ranges, so a
// divergence in either consumer would change both the verdict and the wording.

describe('TheRisingState — the adversary shares the player’s placement gate (RISE-0MVXY24AU000C2IT)', () => {
  /** A shipped spirit figure by id. */
  function spiritFigure(spiritId: string) {
    const found = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
    if (!found) throw new Error(`Unknown spirit: ${spiritId}`);
    return found;
  }

  /** A shipped adversary figure by id. */
  function adversaryFigure(adversaryId: string) {
    const found = ADVERSARIES.find((candidate) => candidate.id === adversaryId);
    if (!found) throw new Error(`Unknown adversary: ${adversaryId}`);
    return found;
  }

  /** A refused gate verdict's copy, failing loudly when the gate accepted. */
  function refusalReason(
    verdict: { readonly legal: true } | { readonly legal: false; readonly reason: string },
  ): string {
    if (verdict.legal) throw new Error('expected the shared gate to refuse the play');
    return verdict.reason;
  }

  /** Replace every supplied figure name with one token, so the copy templates compare. */
  function canonical(reason: string, names: readonly string[]): string {
    return names.reduce((text, name) => text.split(name).join('<figure>'), reason);
  }

  it('agrees on a non-coexisting face-off in both directions', () => {
    // Wyndham (adult 1883–1913) and Asenath Nicholson (adult 1812–1855) could
    // never have been alive together. The pair is the same in both shapes; only
    // the side holding the slot changes.
    const playerState = adversaryAt(
      createInitialState({ startingHand: ['asenath-nicholson'], drawDeck: [] }),
      'george-wyndham',
      2,
    );
    const adversaryState = playerAt(
      createInitialState({ adversaryHand: ['george-wyndham'], drawDeck: [] }),
      'asenath-nicholson',
      2,
    );

    const playerVerdict = canPlaceFromHand(playerState, 'asenath-nicholson', 2);
    const adversaryVerdict = transition(adversaryState, {
      type: 'adversary-play',
      placements: [{ slotIndex: 2, placement: adversaryCard('george-wyndham') }],
    }).result;

    // Same verdict: both refuse the face-off.
    expect(playerVerdict.legal).toBe(false);
    expect(adversaryVerdict.legal).toBe(false);
    if (playerVerdict.legal) {
      throw new Error('the player gate must refuse the mirrored play');
    }
    if (adversaryVerdict.legal) {
      throw new Error('the adversary gate must refuse the mirrored play');
    }

    // Both are the shared gate's copy verbatim — no consumer re-words it.
    expect(playerVerdict.reason).toBe(
      refusalReason(
        evaluatePlacementGate({
          board: stateBoardToLoopBoard(playerState),
          slotIndex: 2,
          candidate: spiritFigure('asenath-nicholson'),
          contested: true,
          ownOccupied: false,
          opposingMembers: [adversaryFigure('george-wyndham')],
        }),
      ),
    );
    expect(adversaryVerdict.reason).toBe(
      refusalReason(
        evaluatePlacementGate({
          board: stateBoardToLoopBoard(adversaryState),
          slotIndex: 2,
          candidate: adversaryFigure('george-wyndham'),
          contested: true,
          ownOccupied: false,
          opposingMembers: [spiritFigure('asenath-nicholson')],
        }),
      ),
    );

    // And the same copy: only the figure names (the mirror) differ.
    expect(canonical(adversaryVerdict.reason, ['George Wyndham', 'Asenath Nicholson'])).toBe(
      canonical(playerVerdict.reason, ['Asenath Nicholson', 'George Wyndham']),
    );
  });

  it('agrees on an ordering violation in an empty slot in both directions', () => {
    // The empty-slot half of the gate. The candidate dies in 1219 and the right
    // neighbour in 1176 on both sides — Courcy / Marshal (1219) beside
    // Strongbow / Richard de Clare, Strongbow (1176) — so the timeline reads
    // out of order left to right whichever side plays.
    const playerState = adversaryAt(
      createInitialState({ startingHand: ['john-de-courcy'], drawDeck: [] }),
      'strongbow',
      2,
    );
    const adversaryState = playerAt(
      createInitialState({ adversaryHand: ['william-marshal'], drawDeck: [] }),
      'richard-de-clare-strongbow',
      2,
    );

    const playerVerdict = canPlaceFromHand(playerState, 'john-de-courcy', 1);
    const adversaryVerdict = transition(adversaryState, {
      type: 'adversary-play',
      placements: [{ slotIndex: 1, placement: adversaryCard('william-marshal') }],
    }).result;

    expect(playerVerdict.legal).toBe(false);
    expect(adversaryVerdict.legal).toBe(false);
    if (playerVerdict.legal) {
      throw new Error('the player gate must refuse the mirrored play');
    }
    if (adversaryVerdict.legal) {
      throw new Error('the adversary gate must refuse the mirrored play');
    }

    expect(playerVerdict.reason).toBe(
      refusalReason(
        evaluatePlacementGate({
          board: stateBoardToLoopBoard(playerState),
          slotIndex: 1,
          candidate: spiritFigure('john-de-courcy'),
          contested: false,
          ownOccupied: false,
          opposingMembers: [],
        }),
      ),
    );
    expect(adversaryVerdict.reason).toBe(
      refusalReason(
        evaluatePlacementGate({
          board: stateBoardToLoopBoard(adversaryState),
          slotIndex: 1,
          candidate: adversaryFigure('william-marshal'),
          contested: false,
          ownOccupied: false,
          opposingMembers: [],
        }),
      ),
    );
    expect(canonical(adversaryVerdict.reason, [
      'William Marshal, 1st Earl of Pembroke',
      'Richard de Clare, Strongbow',
    ])).toBe(
      canonical(playerVerdict.reason, [
        'John de Courcy',
        'Richard de Clare, 2nd Earl of Pembroke',
      ]),
    );
  });
});

// ── Persisted attrition reductions on the board (RISE-0MVXY8I670004VOV) ────
//
// The attrition aftermath (RISE-0MVXY8HA1006M5P8) computes the damage; this
// child keeps it. A reduction is stored **on the board placement**
// (`strengthReduction`) and never on roster data, the rules layer's
// `stateBoardToLoopBoard` applies it (`authored − reduction`, floored at 0) so
// every later face-off resolves against the effective strength,
// `loopBoardToStateBoard` carries it back, and it survives save/load —
// additively, with no `RISING_STATE_VERSION` bump.

/** A committed player placement built from the shipped figure — the shape
 * `loopBoardToStateBoard` rebuilds (real era id and `dateRange.from`). */
function shippedPlacement(spiritId: string): SpiritPlacement {
  const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId)!;
  return { spiritId, eraId: spirit.eraId, year: spirit.dateRange.from };
}

/** A committed adversary placement built from the shipped figure. */
function shippedAdversaryPlacement(adversaryId: string) {
  const adversary = ADVERSARIES.find((candidate) => candidate.id === adversaryId)!;
  return { adversaryId, eraId: adversary.eraId };
}

/**
 * A damaged board in the shape `loopBoardToStateBoard` rebuilds: a player
 * strength-3 champion reduced from 3 to 1 in slot 2 and a strength-2 adversary
 * reduced from 2 to 1 in slot 3, with an undamaged player card beside them.
 */
function damagedBoardState(): RisingState {
  const state = emptyBoardState({ phase: 'place' });
  const board = state.board.map((slot, index) => {
    if (index === 2) {
      return { ...slot, player: [{ ...shippedPlacement(WINNING_PLAYER_CARD), strengthReduction: 2 }] };
    }
    if (index === 3) {
      return {
        ...slot,
        player: [shippedPlacement(SLOT0_PLAYER_CARD)],
        adversary: [{ ...shippedAdversaryPlacement(ADVERSARY_CARD), strengthReduction: 1 }],
      };
    }
    return slot;
  });
  return { ...state, board };
}





describe('TheRisingState — damaged board save/load (RISE-0MVXY8I670004VOV)', () => {
  it('round-trips a damaged board byte-identically through the versioned serializer', () => {
    const state = damagedBoardState();
    const payload = serializeRisingStateVersioned(state);
    const restored = deserializeRisingStateVersioned(payload);
    expect(restored).toEqual(state);
    expect(serializeRisingStateVersioned(restored)).toEqual(payload);
    expect(isRisingState(restored)).toBe(true);
    // The restored board is still read at its reduced strength.
    expect(stackStrength(restored.board, 2, 'player')).toBe(1);
    expect(stackStrength(restored.board, 3, 'adversary')).toBe(1);
  });

  it('loads a v5 payload without the field as a reduction-free board', () => {
    const restored = deserializeRisingStateVersioned({
      schemaVersion: 5,
      data: JSON.stringify({ ...createInitialState({ seed: 'v5-no-reductions' }), version: 5 }),
    });
    expect(restored.version).toBe(RISING_STATE_VERSION);
    const placements = restored.board.flatMap((slot) => [...slot.player, ...slot.adversary]);
    expect(placements.every((member) => !('strengthReduction' in member))).toBe(true);
    expect(isRisingState(restored)).toBe(true);
  });

  it('drops a malformed reduction instead of failing the load, keeping a well-formed one', () => {
    const state = damagedBoardState();
    const payload = serializeRisingStateVersioned(state);
    const parsed = JSON.parse(payload.data) as {
      board: Array<{ player: Array<Record<string, unknown>>; adversary: Array<Record<string, unknown>> }>;
    };
    // A zero and a negative are both "no reduction"; a string is not a number.
    parsed.board[2]!.player[0]!.strengthReduction = 0;
    parsed.board[3]!.adversary[0]!.strengthReduction = -1;
    const restored = deserializeRisingStateVersioned({
      schemaVersion: payload.schemaVersion,
      data: JSON.stringify(parsed),
    });
    expect(restored.board[2]!.player[0]).not.toHaveProperty('strengthReduction');
    expect(restored.board[3]!.adversary[0]).not.toHaveProperty('strengthReduction');
    expect(isRisingState(restored)).toBe(true);

    // A well-formed reduction still loads (and keeps working).
    const withValid = JSON.parse(payload.data) as {
      board: Array<{ player: Array<Record<string, unknown>>; adversary: Array<Record<string, unknown>> }>;
    };
    withValid.board[2]!.player[0]!.strengthReduction = 2;
    const preserved = deserializeRisingStateVersioned({
      schemaVersion: payload.schemaVersion,
      data: JSON.stringify(withValid),
    });
    expect(preserved.board[2]!.player[0]!.strengthReduction).toBe(2);
    expect(stackStrength(preserved.board, 2, 'player')).toBe(1);
  });
});

// ── The widened adult window on both sides of the transition ──
//
// The coexistence window is `[birth + 20, death]` (RISE-0MVXW2HRT000GO5E), so a
// figure stays contestable until it dies. The player gate and the adversary
// `adversary-play` transition share the one gate, so the mirror-image play must
// be accepted on both sides.
describe('TheRisingState — the widened adult window (RISE-0MVXW2HRT000GO5E)', () => {
  const YEATS = 'wb-yeats';
  const MONSELL = 'william-monsell-emly';

  it('AC1: accepts Yeats onto a Monsell-held slot and the adversary mirror onto a Yeats-held slot', () => {
    // Player → adversary slot: Yeats (window 1885–1939) meets Monsell
    // (window 1832–1894) in 1885–1894.
    const playerPlay = transition(
      adversaryAt(createInitialState({ startingHand: [YEATS], drawDeck: [] }), MONSELL, 2),
      { type: 'place-spirit', placements: [at(2, YEATS)] },
    );
    expect(playerPlay.result.legal).toBe(true);
    expect(
      stackMembers(playerPlay.state.board, 2, 'player').map((member) => member.spiritId),
    ).toEqual([YEATS]);

    // The mirror image: Monsell into a slot the player's Yeats holds. The
    // transition accepts it even though Monsell would lose the face-off — the
    // gate decides coexistence only, and the AI's win-first rule is a policy
    // concern, not a legality one.
    const adversaryPlay = transition(
      playerAt(createInitialState({ adversaryHand: [MONSELL], drawDeck: [] }), YEATS, 1),
      {
        type: 'adversary-play',
        placements: [{ slotIndex: 1, placement: adversaryCard(MONSELL) }],
      },
    );
    expect(adversaryPlay.result.legal).toBe(true);
  });

  it('still refuses a non-contemporary contest on both sides', () => {
    // Cromwell (window 1505–1540) never met Yeats (window 1885–1939).
    const playerPlay = transition(
      adversaryAt(createInitialState({ startingHand: [YEATS], drawDeck: [] }), 'thomas-cromwell', 2),
      { type: 'place-spirit', placements: [at(2, YEATS)] },
    );
    expect(playerPlay.result.legal).toBe(false);

    const adversaryPlay = transition(
      playerAt(createInitialState({ adversaryHand: ['thomas-cromwell'], drawDeck: [] }), YEATS, 1),
      {
        type: 'adversary-play',
        placements: [{ slotIndex: 1, placement: adversaryCard('thomas-cromwell') }],
      },
    );
    expect(adversaryPlay.result.legal).toBe(false);
  });
});

// ── Support sweep fold (RISE-0MW3FPMTK004KAT5) ─────────────
//
// The rules layer records a defeat's swept supporters in the step's
// `removedCardIds` (RISE-0MW3FPM1C000N7T6). This suite pins the **state fold**
// side: the `resolve-slot` transition accepts exactly the accounted removals,
// applies each from **its own** slot, records the zones and keeps the record
// save/load-stable. Every fixture names real shipped cards whose adult windows
// overlap, so the support read-out the fold reads is the one the shipped rules
// produce rather than a hand-declared shape.

// ── AC1: the inside-hand reorder transition (RISE-0MWCQ9MFQ00532WH) ──
//
// Hand order is presentation only — legality never comes from a card's
// position — but the order the player arranges must be the order the model
// holds, so the move is a pure hand-array transition here and an undoable
// command in `src/scenes/TheRisingCommands`. The transition returns a fresh
// array (the input is never mutated), clamps out-of-range indices, is a no-op
// for `from === to`, and reports the moved card id.

describe('TheRisingState — inside-hand reorder (RISE-0MWCQ9MFQ00532WH AC1)', () => {
  const HAND = ['front', 'middle', 'last'];

  it('moves the front card to the middle and to the end', () => {
    const toMiddle = reorderHand(HAND, 0, 1);
    expect(toMiddle.hand).toEqual(['middle', 'front', 'last']);
    expect(toMiddle.moved).toBe(true);
    expect(toMiddle.movedCardId).toBe('front');

    const toEnd = reorderHand(HAND, 0, 2);
    expect(toEnd.hand).toEqual(['middle', 'last', 'front']);
    expect(toEnd.moved).toBe(true);
    expect(toEnd.movedCardId).toBe('front');
  });

  it('moves a card between positions in either direction', () => {
    expect(reorderHand(HAND, 1, 0).hand).toEqual(['middle', 'front', 'last']);
    expect(reorderHand(HAND, 1, 2).hand).toEqual(['front', 'last', 'middle']);
    expect(reorderHand(HAND, 2, 0).hand).toEqual(['last', 'front', 'middle']);
  });

  it('appends a card to the end and moves a card to the front', () => {
    const appended = reorderHand(HAND, 1, HAND.length - 1);
    expect(appended.hand).toEqual(['front', 'last', 'middle']);
    expect(appended.movedCardId).toBe('middle');

    const fronted = reorderHand(HAND, HAND.length - 1, 0);
    expect(fronted.hand).toEqual(['last', 'front', 'middle']);
    expect(fronted.movedCardId).toBe('last');
  });

  it('is a no-op when from === to, reporting no moved card', () => {
    const result = reorderHand(HAND, 1, 1);
    expect(result.hand).toEqual(HAND);
    expect(result.moved).toBe(false);
    expect(result.movedCardId).toBeNull();
  });

  it('clamps out-of-range indices onto the hand bounds', () => {
    // `from` past the end clamps to the last card; `to` before the start
    // clamps to the front.
    const highFrom = reorderHand(HAND, 99, -5);
    expect(highFrom.hand).toEqual(['last', 'front', 'middle']);
    expect(highFrom.moved).toBe(true);
    expect(highFrom.movedCardId).toBe('last');

    const highTo = reorderHand(HAND, -1, 99);
    expect(highTo.hand).toEqual(['middle', 'last', 'front']);
    expect(highTo.movedCardId).toBe('front');

    // Non-finite indices clamp to the corresponding bound, never escape it.
    expect(reorderHand(HAND, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY).hand).toEqual([
      'middle',
      'last',
      'front',
    ]);
    expect(reorderHand(HAND, Number.NaN, 2).hand).toEqual(['middle', 'last', 'front']);
  });

  it('is a no-op when out-of-range indices clamp to the same position', () => {
    const result = reorderHand(HAND, 99, 99);
    expect(result.hand).toEqual(HAND);
    expect(result.moved).toBe(false);
    expect(result.movedCardId).toBeNull();
  });

  it('is a no-op for an empty hand', () => {
    const result = reorderHand([], 0, 1);
    expect(result.hand).toEqual([]);
    expect(result.moved).toBe(false);
    expect(result.movedCardId).toBeNull();
  });

  it('never mutates the input array and returns a fresh array', () => {
    const input = [...HAND];
    const snapshot = JSON.stringify(input);
    const result = reorderHand(input, 0, 2);

    expect(JSON.stringify(input)).toBe(snapshot);
    expect(result.hand).not.toBe(input);

    // A no-op still returns a hand array the caller can hand to the model
    // without sharing the caller's array.
    const noop = reorderHand(input, 1, 1);
    expect(noop.hand).not.toBe(input);
  });

  it('produces the hand array the model reads, so the order survives a save/load', () => {
    const state = handState(HAND);
    const result = reorderHand(state.hand, 0, 2);
    expect(result.moved).toBe(true);

    // The reorder is applied by replacing `RisingState.hand` — the array the
    // renderer's `resolveSpirits` and the save layer both read.
    const reordered: RisingState = { ...state, hand: result.hand };
    expect(reordered.hand).toEqual(['middle', 'last', 'front']);

    const reloaded = deserializeRisingState(serializeRisingState(reordered));
    expect(reloaded.hand).toEqual(['middle', 'last', 'front']);
  });
});

// ── Timeline stack repositioning transition (RISE-0MWKKHMQU005J62S) ──

describe('TheRisingState — move-timeline-card transition', () => {
  /** An idle state whose slot `2` holds a two-card player stack. */
  function stackedIdle(): RisingState {
    return boardWithStacks(emptyBoardState(), [
      { side: 'player', slotIndex: 2, cardIds: [SPIRIT_ID, OTHER_SPIRIT_ID] },
    ]);
  }

  it('accepts a valid source/target payload and moves the whole stack', () => {
    const state = stackedIdle();
    const before = state.board[2].player;
    const result = transition(state, { type: 'move-timeline-card', sourceSlot: 2, targetSlot: 3 });
    expect(result.result.legal).toBe(true);
    expect(result.state.board[2].player).toEqual([]);
    expect(result.state.board[3].player).toEqual(before);
    expect(result.state.board[3].player.map((member) => member.spiritId)).toEqual([
      SPIRIT_ID,
      OTHER_SPIRIT_ID,
    ]);
  });

  it('consumes the turn action by settling the phase to place', () => {
    const state = { ...stackedIdle(), phase: 'idle' as const };
    const result = transition(state, { type: 'move-timeline-card', sourceSlot: 2, targetSlot: 1 });
    expect(result.result.legal).toBe(true);
    expect(result.state.phase).toBe('place');
  });

  it('does not trigger a cascade or resolution — lastFaceOff and scores are untouched', () => {
    const state = boardWithStacks(
      { ...emptyBoardState(), playerVp: 3, adversaryVp: 2 },
      [{ side: 'player', slotIndex: 2, cardIds: [SPIRIT_ID] }],
    );
    const result = transition(state, { type: 'move-timeline-card', sourceSlot: 2, targetSlot: 3 });
    expect(result.result.legal).toBe(true);
    expect(result.state.lastFaceOff).toBe(state.lastFaceOff);
    expect(result.state.playerVp).toBe(3);
    expect(result.state.adversaryVp).toBe(2);
  });

  it.each(['discard', 'game-over'] as const)(
    'rejects the move in a non-action phase (%s) without mutating state',
    (phase) => {
      const state = { ...stackedIdle(), phase };
      const result = transition(state, { type: 'move-timeline-card', sourceSlot: 2, targetSlot: 3 });
      expect(result.result.legal).toBe(false);
      expect(result.state).toBe(state);
      if (!result.result.legal) {
        // `game-over` is refused by the terminal guard, the other by the
        // action-phase guard.
        expect(result.result.reason).toMatch(phase === 'game-over' ? /game is over/i : /phase/i);
      }
    },
  );

  it('rejects the move in the draw phase under the legacy ruleset (turn-draw off)', () => {
    // With turn-draw on the parked `draw` phase is the action window
    // (TheRisingTurnDrawPhaseWindow); the refusal is the pre-turn-draw ruleset.
    setTurnDrawOverride(false);
    try {
      const state = { ...stackedIdle(), phase: 'draw' as const };
      const result = transition(state, {
        type: 'move-timeline-card',
        sourceSlot: 2,
        targetSlot: 3,
      });
      expect(result.result.legal).toBe(false);
      expect(result.state).toBe(state);
      if (!result.result.legal) {
        expect(result.result.reason).toMatch(/Cannot move a timeline stack while in phase "draw"/);
      }
    } finally {
      resetTurnDrawOverride();
    }
  });

  it('rejects a non-adjacent target without mutating the board', () => {
    const state = stackedIdle();
    const result = transition(state, { type: 'move-timeline-card', sourceSlot: 2, targetSlot: 4 });
    expect(result.result.legal).toBe(false);
    expect(result.state).toBe(state);
    if (!result.result.legal) {
      expect(result.result.reason).toMatch(/adjacent/i);
    }
  });

  it('rejects an empty source slot without mutating the board', () => {
    const state = emptyBoardState();
    const result = transition(state, { type: 'move-timeline-card', sourceSlot: 2, targetSlot: 3 });
    expect(result.result.legal).toBe(false);
    expect(result.state).toBe(state);
  });

  it('rejects an occupied target slot without mutating the board', () => {
    const state = boardWithStacks(emptyBoardState(), [
      { side: 'player', slotIndex: 2, cardIds: [SPIRIT_ID] },
      { side: 'player', slotIndex: 3, cardIds: [OTHER_SPIRIT_ID] },
    ]);
    const result = transition(state, { type: 'move-timeline-card', sourceSlot: 2, targetSlot: 3 });
    expect(result.result.legal).toBe(false);
    expect(result.state).toBe(state);
    if (!result.result.legal) {
      expect(result.result.reason).toMatch(/not empty/i);
    }
  });

  it('rejects an adversary-held target slot (contested slot) without mutating state', () => {
    const state = boardWithStacks(emptyBoardState(), [
      { side: 'player', slotIndex: 2, cardIds: [SPIRIT_ID] },
      { side: 'adversary', slotIndex: 3, cardIds: [ADVERSARY_ID] },
    ]);
    const result = transition(state, { type: 'move-timeline-card', sourceSlot: 2, targetSlot: 3 });
    expect(result.result.legal).toBe(false);
    expect(result.state).toBe(state);
  });

  it('never moves an adversary stack through the player transition', () => {
    const state = boardWithStacks(emptyBoardState(), [
      { side: 'adversary', slotIndex: 2, cardIds: [ADVERSARY_ID] },
    ]);
    const result = transition(state, { type: 'move-timeline-card', sourceSlot: 2, targetSlot: 3 });
    expect(result.result.legal).toBe(false);
    expect(result.state).toBe(state);
  });

  it('rejects out-of-range slots without mutating state', () => {
    const state = stackedIdle();
    expect(
      transition(state, { type: 'move-timeline-card', sourceSlot: -1, targetSlot: 0 }).result.legal,
    ).toBe(false);
    expect(
      transition(state, { type: 'move-timeline-card', sourceSlot: 2, targetSlot: BOARD_SLOT_COUNT })
        .result.legal,
    ).toBe(false);
  });
});

// ── move-timeline-card state-machine contract (RISE-0MWKKHNQY0061G2A) ──

describe('TheRisingState — move-timeline-card state-machine contract', () => {
  function stateWithPlayerStack(): RisingState {
    return boardWithStacks(emptyBoardState(), [
      { side: 'player', slotIndex: 2, cardIds: [SPIRIT_ID, OTHER_SPIRIT_ID] },
    ]);
  }

  it('recognises move-timeline-card as a valid, distinct transition', () => {
    const state = stateWithPlayerStack();
    const move = transition(state, { type: 'move-timeline-card', sourceSlot: 2, targetSlot: 3 });
    expect(move.result.legal).toBe(true);
    // A genuinely unknown event still hits the reducer's default rejection.
    const unknown = transition(state, { type: 'not-a-real-event' } as never);
    expect(unknown.result.legal).toBe(false);
    expect(unknown.state).toBe(state);
  });

  it('fails fast without mutating any field when the move is illegal', () => {
    const state = stateWithPlayerStack();
    const rejected = transition(state, {
      type: 'move-timeline-card',
      sourceSlot: 2,
      targetSlot: 4,
    });
    expect(rejected.result.legal).toBe(false);
    // The whole input state object is returned: atomic, no partial mutation.
    expect(rejected.state).toBe(state);
    expect(rejected.state.board).toBe(state.board);
    expect(rejected.state.phase).toBe(state.phase);
  });

  it('does not resolve or cascade a competing contested slot elsewhere', () => {
    const contested = boardWithStacks(emptyBoardState(), [
      { side: 'player', slotIndex: 2, cardIds: [SPIRIT_ID] },
      { side: 'player', slotIndex: 0, cardIds: [OTHER_SPIRIT_ID] },
      { side: 'adversary', slotIndex: 0, cardIds: [ADVERSARY_ID] },
    ]);
    const before = contested.board[0];
    const result = transition(contested, { type: 'move-timeline-card', sourceSlot: 2, targetSlot: 3 });
    expect(result.result.legal).toBe(true);
    // The untouched contested slot keeps both sides — a reposition triggers no
    // resolution.
    expect(result.state.board[0]).toEqual(before);
    expect(result.state.lastFaceOff).toBe(contested.lastFaceOff);
  });

  it('persists the moved board through a serialize/deserialize round-trip', () => {
    const state = stateWithPlayerStack();
    const moved = transition(state, { type: 'move-timeline-card', sourceSlot: 2, targetSlot: 3 });
    const reloaded = deserializeRisingState(serializeRisingState(moved.state));
    expect(reloaded.board[2].player).toEqual([]);
    expect(reloaded.board[3].player).toEqual(moved.state.board[3].player);
    expect(reloaded.phase).toBe('place');
  });

  it('never lets the player move an adversary stack through the event', () => {
    const state = boardWithStacks(emptyBoardState(), [
      { side: 'adversary', slotIndex: 2, cardIds: [ADVERSARY_ID] },
    ]);
    const result = transition(state, { type: 'move-timeline-card', sourceSlot: 2, targetSlot: 3 });
    expect(result.result.legal).toBe(false);
    expect(result.state).toBe(state);
  });
});

// ── Draw-then-act: the two-step turn under the draw-and-play flag ───────────
//
// Parent RISE-0MX1TETZA009I0AG. The flag defaults **on**; the pure state
// machine is the rules layer that decides whether a play/discard may follow a
// draw and whether a draw may settle the turn. Both flag states are covered so
// the legacy one-action turn stays buildable and correct
// (RISE-0MX1UKVAG0091C9L AC1/AC2/AC3/AC4/AC5/AC6).
describe('TheRisingState — draw-then-act under the draw-and-play flag (RISE-0MX1UKVAG0091C9L)', () => {
  /** A player state whose only action so far this turn is a draw. */
  function afterDraw(): RisingState {
    const drawn = transition(drawDeckState([SPIRIT_ID]), { type: 'draw' });
    expect(drawn.result.legal).toBe(true);
    expect(drawn.state.phase).toBe('draw');
    expect(drawn.state.hand).toEqual([SPIRIT_ID]);
    return drawn.state;
  }

  describe('flag on (the shipped default)', () => {
    it('keeps the draw phase as the "drew, awaiting follow-up" marker (AC5)', () => {
      setDrawAndPlayOverride(true);
      expect(RISING_PHASES).toContain('draw');
      expect(afterDraw().phase).toBe('draw');
    });

    it('refuses end-turn straight after a draw (AC1)', () => {
      // Pin the turn-draw pass OFF: this spec locks draw-and-play's own
      // refusal. With the pass on (RISE-0MXN5P2Q100756OO) `end-turn` is the
      // deliberate general pass from the drawn turn's `draw` phase.
      setTurnDrawOverride(false);
      setDrawAndPlayOverride(true);
      const state = afterDraw();

      const rejected = transition(state, { type: 'end-turn' });

      expect(rejected.result.legal).toBe(false);
      if (!rejected.result.legal) {
        expect(rejected.result.reason).toMatch(/followed by a play or a discard/);
      }
      // Pure refusal: the turn is untouched and still awaiting the follow-up.
      expect(rejected.state).toBe(state);
    });

    it('accepts place-spirit as the follow-up to a draw (AC2)', () => {
      setDrawAndPlayOverride(true);
      const state = afterDraw();

      const placed = transition(state, {
        type: 'place-spirit',
        slotIndex: 0,
        placement: placement(SPIRIT_ID, 1110),
      });

      expect(placed.result.legal).toBe(true);
      expect(placed.state.phase).toBe('place');
      expect(placed.state.hand).toEqual([]);
      expect(topOfStack(placed.state.board, 0, 'player')?.spiritId).toBe(SPIRIT_ID);
      // The follow-up play settles the two-step turn.
      expect(transition(placed.state, { type: 'end-turn' }).result.legal).toBe(true);
    });

    it('accepts discard-spirit as the follow-up to a draw (AC2)', () => {
      setDrawAndPlayOverride(true);
      const state = afterDraw();

      const discarded = transition(state, { type: 'discard-spirit', spiritId: SPIRIT_ID });

      expect(discarded.result.legal).toBe(true);
      expect(discarded.state.phase).toBe('discard');
      expect(discarded.state.playerDiscard).toEqual([SPIRIT_ID]);
      // The follow-up discard settles the two-step turn.
      const settled = transition(discarded.state, { type: 'end-turn' });
      expect(settled.result.legal).toBe(true);
      expect(settled.state.phase).toBe('idle');
    });

    it('still lets a side act without drawing, then settle (draw is optional)', () => {
      setDrawAndPlayOverride(true);
      const state = handState([SPIRIT_ID], ['front']);

      const placed = transition(state, {
        type: 'place-spirit',
        slotIndex: 0,
        placement: placement(SPIRIT_ID, 1110),
      });

      expect(placed.result.legal).toBe(true);
      expect(placed.state.phase).toBe('place');
      expect(transition(placed.state, { type: 'end-turn' }).result.legal).toBe(true);
    });

    it('keeps draw legality unchanged at the hand cap; the turn is play or discard only (AC3/AC4)', () => {
      setDrawAndPlayOverride(true);
      const atCap = handState([SPIRIT_ID, 'c2', 'c3', 'c4', 'c5'], ['front']);

      // The draw gate is untouched: at five cards a draw is illegal.
      const rejected = transition(atCap, { type: 'draw' });
      expect(rejected.result.legal).toBe(false);
      expect(rejected.state).toBe(atCap);

      // …so the turn is a play or a discard, with no soft-lock or dead end.
      const placed = transition(atCap, {
        type: 'place-spirit',
        slotIndex: 0,
        placement: placement(SPIRIT_ID, 1110),
      });
      expect(placed.result.legal).toBe(true);
      const discarded = transition(atCap, { type: 'discard-spirit', spiritId: 'c2' });
      expect(discarded.result.legal).toBe(true);
    });

    it('keeps draw legality unchanged on an empty deck (AC3)', () => {
      setDrawAndPlayOverride(true);
      const empty = handState([SPIRIT_ID], []);

      const rejected = transition(empty, { type: 'draw' });

      expect(rejected.result.legal).toBe(false);
      expect(rejected.state).toBe(empty);
    });
  });

  describe('flag off (legacy one-action turn)', () => {
    it('rejects place-spirit and discard-spirit straight after a draw (AC2)', () => {
      // Both flags off: turn-draw on parks the whole action window in `draw`
      // (TheRisingTurnDrawPhaseWindow).
      setDrawAndPlayOverride(false);
      setTurnDrawOverride(false);
      try {
        const state = afterDraw();

        const placed = transition(state, {
          type: 'place-spirit',
          slotIndex: 0,
          placement: placement(SPIRIT_ID, 1110),
        });
        expect(placed.result.legal).toBe(false);
        expect(placed.state).toBe(state);

        const discarded = transition(state, { type: 'discard-spirit', spiritId: SPIRIT_ID });
        expect(discarded.result.legal).toBe(false);
        expect(discarded.state).toBe(state);
      } finally {
        resetDrawAndPlayOverride();
        resetTurnDrawOverride();
      }
    });

    it('allows end-turn straight after a draw (the draw is the whole turn) (AC1)', () => {
      setDrawAndPlayOverride(false);
      const state = afterDraw();

      const settled = transition(state, { type: 'end-turn' });

      expect(settled.result.legal).toBe(true);
      expect(settled.state.phase).toBe('idle');
      expect(settled.state.turn).toBe(state.turn + 1);
    });

    it('keeps draw legality unchanged at the hand cap and on an empty deck (AC3/AC4)', () => {
      setDrawAndPlayOverride(false);
      const atCap = handState([SPIRIT_ID, 'c2', 'c3', 'c4', 'c5'], ['front']);
      const emptyDeck = handState([SPIRIT_ID], []);

      expect(transition(atCap, { type: 'draw' }).result.legal).toBe(false);
      expect(transition(emptyDeck, { type: 'draw' }).result.legal).toBe(false);
    });
  });
});

// ── The final-chance grant (RISE-0MX1TBYQ4005NWI3, schema v8) ─────────
//
// A completed whole-timeline wall grants the opponent exactly one final turn to
// break it. The grant is a real, persisted, undoable part of the rules state —
// not a presentation pause — so it lives on `RisingState`, marshals through the
// save schema (v7 → v8 adds `finalChance: null`) and is carried by the
// whole-state undo/redo commands.
describe('TheRisingState — final-chance grant (schema v8)', () => {
  /** A fresh idle state with a pending final-chance grant for `wallSide`. */
  function grantedState(wallSide: 'player' | 'adversary'): RisingState {
    const state = createInitialState({ seed: 'final-chance' });
    const granted = transition(state, { type: 'grant-final-chance', wallSide });
    expect(granted.result.legal).toBe(true);
    return granted.state;
  }

  it('starts with no pending final chance', () => {
    expect(createInitialState().finalChance).toBeNull();
  });

  it('grants the opponent exactly one final turn, stamped with the current turn', () => {
    const state = createInitialState({ seed: 'final-chance' });
    const granted = transition(state, { type: 'grant-final-chance', wallSide: 'player' }).state;

    expect(granted.finalChance).toEqual({
      wallSide: 'player',
      side: 'adversary',
      turn: state.turn,
    });
  });

  it('is symmetric: an adversary wall grants the player the final turn', () => {
    const granted = grantedState('adversary');
    expect(granted.finalChance).toEqual({
      wallSide: 'adversary',
      side: 'player',
      turn: granted.turn,
    });
  });

  it('refuses a second grant while one is pending', () => {
    const granted = grantedState('player');
    const again = transition(granted, { type: 'grant-final-chance', wallSide: 'adversary' });
    expect(again.result.legal).toBe(false);
    expect(again.state).toEqual(granted);
  });

  it('refuses to grant or clear once the match is over', () => {
    const over = { ...createInitialState(), phase: 'game-over' as const, gameOver: true };
    expect(transition(over, { type: 'grant-final-chance', wallSide: 'player' }).result.legal).toBe(false);
    expect(transition(over, { type: 'clear-final-chance' }).result.legal).toBe(false);
  });

  it('clears the grant when the wall is broken', () => {
    const granted = grantedState('player');
    const cleared = transition(granted, { type: 'clear-final-chance' });
    expect(cleared.result.legal).toBe(true);
    expect(cleared.state.finalChance).toBeNull();
  });

  it('rejects clearing when no grant is pending', () => {
    const state = createInitialState();
    expect(transition(state, { type: 'clear-final-chance' }).result.legal).toBe(false);
  });

  it('round-trips a pending grant byte-identically', () => {
    const granted = grantedState('adversary');
    const restored = deserializeRisingState(serializeRisingState(granted));
    expect(restored).toEqual(granted);
    expect(restored.finalChance).toEqual(granted.finalChance);
    expect(serializeRisingState(restored)).toBe(serializeRisingState(granted));
  });

  it('accepts a well-formed grant through the structural guard', () => {
    expect(isRisingState(grantedState('player'))).toBe(true);
  });

  it('rejects a malformed grant rather than loading a chance-less match', () => {
    const valid = createInitialState();
    const malformed = [
      { wallSide: 'nobody', side: 'player', turn: 0 },
      { wallSide: 'player', side: 'adversary', turn: -1 },
      { wallSide: 'player', side: 'adversary', turn: 1.5 },
      { wallSide: 'player', side: 'adversary' }, // turn missing
      'not-a-grant',
    ];
    for (const badGrant of malformed) {
      expect(
        isRisingState({ ...valid, finalChance: badGrant }),
        JSON.stringify(badGrant),
      ).toBe(false);
    }
  });

  it('migrates a v7 save (no grant) to v8 with an explicit null grant', () => {
    const v7 = { ...createInitialState({ seed: 'v7-migrate' }), version: 7 } as Record<string, unknown>;
    delete v7.finalChance;

    const migrated = JSON.parse(migrateRisingSerializedState(JSON.stringify(v7), 7)) as Record<string, unknown>;
    expect(migrated.version).toBe(RISING_STATE_VERSION);
    expect(migrated.finalChance).toBeNull();

    const restored = deserializeRisingStateVersioned({
      schemaVersion: 7,
      data: JSON.stringify(v7),
    });
    expect(restored.version).toBe(RISING_STATE_VERSION);
    expect(restored.finalChance).toBeNull();
    expect(isRisingState(restored)).toBe(true);
  });

  it('preserves a pending grant through a v8 save/resume', () => {
    const granted = grantedState('player');
    const payload = serializeRisingStateVersioned(granted);
    const restored = deserializeRisingStateVersioned(payload);
    expect(restored).toEqual(granted);
    expect(restored.finalChance).toEqual(granted.finalChance);
  });

  it('restores a pending grant exactly through an undo/redo whole-state swap', () => {
    // The undo/redo commands swap the whole `RisingState`, so the grant rides
    // along with the rest of the state. Pin that with a real PlaceSpiritCommand.
    const before = grantedState('adversary');
    const after: RisingState = {
      ...before,
      turn: before.turn + 1,
      phase: 'place',
      finalChance: null,
    };
    const applied: RisingState[] = [];
    const host = {
      applyState(state: RisingState) {
        applied.push(state);
      },
      animatePlacement() {
        return false;
      },
      animateMomentPlacement() {
        return false;
      },
    };
    const command = new PlaceSpiritCommand(host, before, after, [{ spiritId: 'p1' }]);

    command.execute();
    command.undo();

    expect(applied).toHaveLength(2);
    expect(applied[0]).toEqual(after);
    expect(applied[0]!.finalChance).toBeNull(); // the post-break state in this fixture
    expect(applied[1]).toEqual(before);
    expect(applied[1]!.finalChance).toEqual(before.finalChance);
  });
});

// ── The contest gate reads the whole opposing stack (RISE-0MY67343I006PUSX) ──
//
// Both state-machine rejection helpers (`playerPlayRejection` /
// `adversaryPlayRejection`) decide through the shared placement gate, so the
// widened opposing-stack rule holds for either side playing: a play that meets
// the opposing top card but not a buried member is refused with the buried
// figure named (parent RISE-0MY64VLOY006PHWN AC1/AC4).

describe('TheRisingState — the contest gate reads the whole opposing stack (RISE-0MY67343I006PUSX)', () => {
  it('refuses a player play when a buried adversary member blocks it', () => {
    // Henry II (adult 1153–1189) buried under King John (adult 1186–1216);
    // Hugh de Lacy (adult 1196–1243) meets only the top card.
    const base = createInitialState({ startingHand: ['hugh-de-lacy'], drawDeck: [] });
    const board = base.board.map((slot, index) =>
      index === 2
        ? { ...slot, adversary: [adversaryCard('henry-ii'), adversaryCard('king-john')] }
        : slot,
    );
    const state: RisingState = { ...base, board, phase: 'place' };
    const outcome = transition(state, {
      type: 'place-spirit',
      slotIndex: 2,
      placement: placement('hugh-de-lacy', 1176),
    });
    expect(outcome.result.legal).toBe(false);
    if (outcome.result.legal) throw new Error('expected the buried member to refuse the play');
    expect(outcome.result.reason).toContain('Henry II');
    expect(outcome.state).toBe(state);
  });

  it('refuses an adversary play when a buried player member blocks it', () => {
    // Diarmait Mac Murchada (adult 1130–1171) buried under Ruaidrí Ua
    // Conchobair (adult 1136–1198); William de Burgh (adult 1180–1206) meets
    // only the top card.
    const base = createInitialState({
      adversaryHand: ['william-de-burgh'],
      adversaryDeck: [],
      drawDeck: [],
    });
    const board = base.board.map((slot, index) =>
      index === 2
        ? {
            ...slot,
            player: [
              placement('diarmait-mac-murchada', 1110),
              placement('ruaidri-ua-conchobair', 1116),
            ],
          }
        : slot,
    );
    const state: RisingState = { ...base, board, phase: 'place' };
    const outcome = transition(state, {
      type: 'adversary-play',
      placements: [{ slotIndex: 2, placement: adversaryCard('william-de-burgh') }],
    });
    expect(outcome.result.legal).toBe(false);
    if (outcome.result.legal) throw new Error('expected the buried member to refuse the play');
    expect(outcome.result.reason).toContain('Diarmait Mac Murchada');
    expect(outcome.state).toBe(state);
  });
});
