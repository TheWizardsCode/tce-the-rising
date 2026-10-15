import { describe, expect, it } from 'vitest';
import { ADVERSARIES, ROSTER } from '../../src/TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  DIFFICULTY_SETTINGS,
  HAND_CAP,
  RISING_FINAL_YEAR,
  RISING_START_YEAR,
  RISING_STATE_VERSION,
  STARTING_HAND_SIZE,
  canDraw,
  createAdversaryDeck,
  createInitialState,
  createSpiritDrawDeck,
  deserializeRisingState,
  drawCard,
  isRisingState,
  isValidSlotIndex,
  serializeRisingState,
  transition,
  type RisingState,
  type SpiritPlacement,
} from '../../src/TheRisingState';

const SPIRIT_ID = 'diarmait-mac-murchada';
const OTHER_SPIRIT_ID = 'ruaidri-ua-conchobair';

function placement(spiritId: string, year: number, slotIndex: number): SpiritPlacement {
  const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
  return { spiritId, eraId: spirit?.eraId ?? 'unknown', year, slotIndex };
}

/** Drive a fresh state to the `conversing` phase by drawing the front card. */
function conversingState(spiritId = SPIRIT_ID): RisingState {
  const drawn = transition(createInitialState({ drawDeck: [spiritId] }), { type: 'draw' });
  expect(drawn.result.legal).toBe(true);
  const talking = transition(drawn.state, { type: 'begin-conversation' });
  expect(talking.result.legal).toBe(true);
  return talking.state;
}

/** A fresh state with an explicit draw deck `{ front, ...rest }`. */
function drawDeckState(deck: string[]): RisingState {
  return createInitialState({ drawDeck: deck });
}

describe('TheRisingState — initial state (AC1)', () => {
  it('creates a serialisable idle state for the normal preset', () => {
    const state = createInitialState();
    expect(state.version).toBe(RISING_STATE_VERSION);
    expect(state.phase).toBe('idle');
    expect(state.difficulty).toBe('normal');
    expect(state.memory).toBe(DIFFICULTY_SETTINGS.normal.maxMemory);
    expect(state.maxMemory).toBe(DIFFICULTY_SETTINGS.normal.maxMemory);
    expect(state.insight).toBe(0);
    expect(state.insightTarget).toBe(DIFFICULTY_SETTINGS.normal.insightTarget);
    expect(state.clock).toBe(RISING_START_YEAR);
    expect(state.turn).toBe(0);
    expect(state.timeline).toEqual([]);
  });

  it('deals a starting hand of three from the draw deck and keeps the rest', () => {
    const state = createInitialState({ seed: 'hand-deal' });
    expect(state.hand).toHaveLength(STARTING_HAND_SIZE);
    expect(new Set(state.hand).size).toBe(STARTING_HAND_SIZE);
    expect(state.drawDeck.length + state.hand.length).toBe(ROSTER.spirits.length);
    // The hand is dealt off the front of the deck: deck + hand = full roster.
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

  it('honours difficulty overrides and explicit values', () => {
    const easy = createInitialState({ difficulty: 'easy', seed: 'alpha' });
    expect(easy.maxMemory).toBe(DIFFICULTY_SETTINGS.easy.maxMemory);
    expect(easy.insightTarget).toBe(DIFFICULTY_SETTINGS.easy.insightTarget);
    expect(easy.seed).toBe(createInitialState({ seed: 'alpha' }).seed);

    const custom = createInitialState({ memory: 0, insightTarget: 3, clock: RISING_FINAL_YEAR });
    expect(custom.memory).toBe(0);
    expect(custom.insightTarget).toBe(3);
    expect(custom.clock).toBe(RISING_FINAL_YEAR);
  });
});

describe('TheRisingState — phase state machine (AC1)', () => {
  it('runs the draw chain idle → meeting → conversing → idle with the card in hand', () => {
    const initial = drawDeckState([SPIRIT_ID]);

    const drawn = transition(initial, { type: 'draw' });
    expect(drawn.result.legal).toBe(true);
    expect(drawn.state.phase).toBe('meeting');
    expect(drawn.state.activeSpiritId).toBe(SPIRIT_ID);
    // The front card leaves the deck; it is not in hand until the testimony.
    expect(drawn.state.drawDeck).toEqual([]);
    expect(drawn.state.hand).not.toContain(SPIRIT_ID);

    const talking = transition(drawn.state, { type: 'begin-conversation' });
    expect(talking.result.legal).toBe(true);
    expect(talking.state.phase).toBe('conversing');

    const chosen = transition(talking.state, { type: 'choose-testimony', testimonyIndex: 1 });
    expect(chosen.result.legal).toBe(true);
    // The draw completes: the card enters the hand and the turn settles.
    expect(chosen.state.phase).toBe('idle');
    expect(chosen.state.hand).toContain(SPIRIT_ID);
    expect(chosen.state.activeSpiritId).toBeNull();
    expect(chosen.state.turn).toBe(1);
  });

  it('runs a play idle → resolved → idle without the meet chain', () => {
    const state = createInitialState({ startingHand: [SPIRIT_ID, OTHER_SPIRIT_ID] });
    const played = transition(state, {
      type: 'place-spirit',
      placement: placement(SPIRIT_ID, 1110, 0),
    });
    expect(played.result.legal).toBe(true);
    expect(played.state.phase).toBe('resolved');
    expect(played.state.timeline).toHaveLength(1);
    expect(played.state.placedSpiritIds).toEqual([SPIRIT_ID]);
    expect(played.state.hand).toEqual([OTHER_SPIRIT_ID]);
    expect(played.state.lastPlacedSpiritId).toBe(SPIRIT_ID);

    const ended = transition(played.state, { type: 'end-turn' });
    expect(ended.result.legal).toBe(true);
    expect(ended.state.phase).toBe('idle');
    expect(ended.state.turn).toBe(1);
    expect(ended.state.lastPlacedSpiritId).toBeNull();
  });

  it('rejects a play from a card not in hand and an occupied slot', () => {
    const state = createInitialState({ startingHand: [SPIRIT_ID] });
    const notInHand = transition(state, {
      type: 'place-spirit',
      placement: placement(OTHER_SPIRIT_ID, 1116, 0),
    });
    expect(notInHand.result.legal).toBe(false);
    expect(notInHand.state).toBe(state);

    const occupied: RisingState = {
      ...state,
      timeline: [placement(OTHER_SPIRIT_ID, 1116, 0)],
      placedSpiritIds: [OTHER_SPIRIT_ID],
    };
    const clash = transition(occupied, {
      type: 'place-spirit',
      placement: placement(SPIRIT_ID, 1110, 0),
    });
    expect(clash.result.legal).toBe(false);
    expect(clash.state).toBe(occupied);
  });

  it('rejects out-of-phase events without mutating the state', () => {
    const idle = createInitialState();
    const badCases: Array<Parameters<typeof transition>[1]> = [
      { type: 'begin-conversation' },
      { type: 'choose-testimony', testimonyIndex: 0 },
      { type: 'end-turn' },
    ];
    for (const event of badCases) {
      const result = transition(idle, event);
      expect(result.result.legal, (event as { type: string }).type).toBe(false);
      expect(result.state).toBe(idle);
    }
  });

  it('rejects drawing an empty deck and a second draw in the same turn', () => {
    const empty = drawDeckState([]);
    const emptyDraw = transition(empty, { type: 'draw' });
    expect(emptyDraw.result.legal).toBe(false);
    expect(emptyDraw.state.phase).toBe('idle');

    const drawn = transition(drawDeckState([SPIRIT_ID, OTHER_SPIRIT_ID]), { type: 'draw' });
    const second = transition(drawn.state, { type: 'draw' });
    expect(second.result.legal).toBe(false);
    expect(second.state).toBe(drawn.state);
  });

  it('rejects an invalid testimony index', () => {
    const result = transition(conversingState(), { type: 'choose-testimony', testimonyIndex: -1 });
    expect(result.result.legal).toBe(false);
    expect(result.state.phase).toBe('conversing');
  });

  it('rejects a duplicate placement of an already placed spirit', () => {
    const base = createInitialState({ startingHand: [SPIRIT_ID] });
    const placed = transition(base, { type: 'place-spirit', placement: placement(SPIRIT_ID, 1110, 0) }).state;
    const duplicateBase: RisingState = {
      ...placed,
      hand: [SPIRIT_ID],
      placedSpiritIds: [SPIRIT_ID],
    };
    const duplicateResult = transition(duplicateBase, {
      type: 'place-spirit',
      placement: placement(SPIRIT_ID, 1110, 1),
    });
    expect(duplicateResult.result.legal).toBe(false);
    expect(duplicateResult.state).toBe(duplicateBase);
  });
});

describe('TheRisingState — serialisation (AC1)', () => {
  it('round-trips a mid-turn state', () => {
    const state = transition(conversingState(), { type: 'choose-testimony', testimonyIndex: 2 }).state;
    const restored = deserializeRisingState(serializeRisingState(state));
    expect(restored).toEqual(state);
    expect(isRisingState(restored)).toBe(true);
  });

  it('rejects malformed payloads', () => {
    expect(() => deserializeRisingState('not json')).toThrow(/not valid JSON/);
    expect(() => deserializeRisingState('{"phase":"idle"}')).toThrow(/structure does not match/);
    expect(isRisingState(null)).toBe(false);
    expect(isRisingState({ ...createInitialState(), phase: 'teleporting' })).toBe(false);
  });

  it('round-trips a state carrying a face-off record', () => {
    const state: RisingState = {
      ...createInitialState({ seed: 'round-trip' }),
      lastFaceOff: {
        slotIndex: 4,
        spiritId: 'diarmait-mac-murchada',
        adversaryId: 'henry-ii',
        spiritStrength: 2,
        placementBonus: 2,
        playerTotal: 4,
        adversaryTotal: 3,
        playerWon: true,
        loserRemoved: 'adversary',
        playerVp: 3,
        adversaryVp: 0,
        direction: 'player-play',
      },
    };
    const restored = deserializeRisingState(serializeRisingState(state));
    expect(restored).toEqual(state);
    expect(isRisingState(restored)).toBe(true);
  });
});

describe('TheRisingState — v3 schema and legacy rejection (AC1)', () => {
  it('bumps the state version to 3 and retires the Spirit Row', () => {
    const state = createInitialState({ seed: 'v3-schema' });
    expect(RISING_STATE_VERSION).toBe(3);
    expect(state.version).toBe(RISING_STATE_VERSION);
    expect('spiritRow' in state).toBe(false);
    expect(state.drawDeck).toBeDefined();
    expect(state.lastFaceOff).toBeNull();
    expect(state.adversaryTimeline).toEqual([]);
    expect(state.playerVp).toBe(0);
    expect(state.adversaryVp).toBe(0);
  });

  it('rejects a legacy v2 payload carrying the retired spiritRow field', () => {
    const legacy = {
      ...createInitialState({ seed: 'legacy', drawDeck: [] }),
      spiritRow: ['some-spirit'],
    };
    expect(isRisingState(legacy)).toBe(false);
  });

  it('rejects payloads missing the draw deck or the starting hand fields', () => {
    const state = createInitialState({ seed: 'guard' });
    const { drawDeck: _drawDeck, ...noDeck } = state;
    expect(isRisingState(noDeck)).toBe(false);
    expect(() => deserializeRisingState(serializeRisingState(noDeck as RisingState))).toThrow(
      /structure does not match/,
    );

    const { hand: _hand, ...noHand } = state;
    expect(isRisingState(noHand)).toBe(false);
  });

  it('builds a spirit draw deck as a permutation without mutating the source', () => {
    const deck = createSpiritDrawDeck('permute-me');
    expect(deck).toHaveLength(ROSTER.spirits.length);
    expect(new Set(deck)).toEqual(new Set(ROSTER.spirits.map((spirit) => spirit.id)));
  });
});

describe('TheRisingState — adversary schema (F3 AC1/AC3)', () => {
  it('initialises the adversary fields', () => {
    const state = createInitialState({ seed: 'adversary-schema' });
    expect(state.adversaryDeck).toHaveLength(ADVERSARIES.length);
    expect(new Set(state.adversaryDeck)).toEqual(new Set(ADVERSARIES.map((card) => card.id)));
    expect(state.adversaryTimeline).toEqual([]);
    expect(state.activeAdversaryId).toBeNull();
    expect(state.playerVp).toBe(0);
    expect(state.adversaryVp).toBe(0);
  });

  it('derives the same adversary order for the same seed (AC3)', () => {
    const first = createInitialState({ seed: 'same-seed' });
    const second = createInitialState({ seed: 'same-seed' });
    const other = createInitialState({ seed: 'a-different-seed' });

    expect(first.adversaryDeck).toEqual(second.adversaryDeck);
    expect(first.adversaryDeck).not.toEqual(other.adversaryDeck);
  });

  it('builds an adversary deck as a permutation without mutating the source', () => {
    const source = ADVERSARIES;
    const before = source.map((card) => card.id);
    const deck = createAdversaryDeck('permute-me', source);

    expect(deck).toHaveLength(source.length);
    expect(new Set(deck)).toEqual(new Set(before));
    expect(source.map((card) => card.id)).toEqual(before);
    expect(createInitialState({ adversaryDeck: ['henry-ii'] }).adversaryDeck).toEqual(['henry-ii']);
  });

  it('drives adversary-play → adversary-turn → idle through the state machine', () => {
    const state = createInitialState({ adversaryDeck: ['henry-ii', 'strongbow'] });
    const played = transition(state, {
      type: 'adversary-play',
      placement: { adversaryId: 'henry-ii', eraId: 'norman-lordship', slotIndex: 2 },
    });
    expect(played.result.legal).toBe(true);
    expect(played.state.phase).toBe('adversary-turn');
    expect(played.state.adversaryDeck).toEqual(['strongbow']);
    expect(played.state.adversaryTimeline).toEqual([
      { adversaryId: 'henry-ii', eraId: 'norman-lordship', slotIndex: 2 },
    ]);
    expect(played.state.activeAdversaryId).toBe('henry-ii');
    expect(played.state.activeSpiritId).toBeNull();

    const ended = transition(played.state, { type: 'end-adversary-turn' });
    expect(ended.result.legal).toBe(true);
    expect(ended.state.phase).toBe('idle');
    expect(ended.state.turn).toBe(1);
    expect(ended.state.activeAdversaryId).toBeNull();
    expect(ended.state.adversaryTimeline).toHaveLength(1);
  });

  it('rejects adversary events out of phase and an empty deck', () => {
    const emptyDeck = createInitialState({ adversaryDeck: [] });
    const noCards = transition(emptyDeck, {
      type: 'adversary-play',
      placement: { adversaryId: 'x', eraId: 'y', slotIndex: 0 },
    });
    expect(noCards.result.legal).toBe(false);
    expect(noCards.state).toBe(emptyDeck);

    const idle = createInitialState();
    const endIdle = transition(idle, { type: 'end-adversary-turn' });
    expect(endIdle.result.legal).toBe(false);
    expect(endIdle.state).toBe(idle);

    const played = transition(idle, {
      type: 'adversary-play',
      placement: { adversaryId: 'henry-ii', eraId: 'norman-lordship', slotIndex: 2 },
    }).state;
    const playAgain = transition(played, {
      type: 'adversary-play',
      placement: { adversaryId: 'strongbow', eraId: 'norman-lordship', slotIndex: 0 },
    });
    expect(playAgain.result.legal).toBe(false);
    expect(playAgain.state).toBe(played);
  });

  it('round-trips a state carrying adversary placements', () => {
    const played = transition(
      createInitialState({ seed: 'round-trip', adversaryDeck: ['henry-ii'] }),
      { type: 'adversary-play', placement: { adversaryId: 'henry-ii', eraId: 'norman-lordship', slotIndex: 2 } },
    ).state;
    const next: RisingState = { ...played, playerVp: 4, adversaryVp: 3 };

    const restored = deserializeRisingState(serializeRisingState(next));
    expect(restored).toEqual(next);
    expect(isRisingState(restored)).toBe(true);
  });

  it('bounds timeline slots by the roster size (canonical slot count retired)', () => {
    expect(isValidSlotIndex(0)).toBe(true);
    expect(isValidSlotIndex(ROSTER.spirits.length - 1)).toBe(true);
    expect(isValidSlotIndex(ROSTER.spirits.length)).toBe(false);
    expect(isValidSlotIndex(-1)).toBe(false);
  });
});

// ── Confirmed core loop: free draw (RISE-0MV9MDQG4003QXLV AC1) ─────────────
//
// The producer confirmed a **free draw** (no Memory, conversation or Insight)
// with a **three-card starting hand** and a **cap of five**: a side at the cap
// must place a card before it may draw again.

describe('TheRisingState — confirmed free draw (AC1)', () => {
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
    // The confirmed loop's draw is a pure hand/deck function — there is no
    // Memory, conversation or Insight involved anywhere in its contract.
    const result = drawCard(['a'], ['b']);
    expect(result).toMatchObject({
      hand: ['a', 'b'],
      deck: [],
      drawn: 'b',
    });
    expect(result.result).toEqual({ legal: true });
  });
});
