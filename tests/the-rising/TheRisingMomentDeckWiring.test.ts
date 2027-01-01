/**
 * 1916: The Rising — key moments reach the playable decks, hands and play
 * (RISE-0MWR1A414003RSF3).
 *
 * This suite pins the wiring the "Wire key moment cards into the playable
 * decks" slice delivers:
 *
 *   - **AC1** — a fresh session composes each side's moments into its seeded
 *     figure stream through `composeDrawStream`; the same seed reproduces the
 *     same order, filtering moments restores the figure order, and explicit
 *     deck overrides stay authoritative.
 *   - **AC2** — a player draw and an adversary draw each pop a moment into the
 *     owning hand under `HAND_CAP`, and the economy reports `kind: 'moment'`.
 *   - **AC4** — the player plays a moment onto a board figure on either side as
 *     the turn's single action, as one undoable step, with the rules-layer
 *     rejection paths.
 *   - **AC5** — the adversary's `decision: 'moment'` round applies the
 *     `adversary-play-moment` transition instead of dropping the decision.
 *   - **AC6** — a moment-bearing state round-trips through save/load.
 *
 * The renderer/animator are inert doubles (presentation is pinned by the
 * renderer unit suite and the browser interaction suite); the rules and state
 * machine stay real.
 *
 * @module tests/the-rising/TheRisingMomentDeckWiring.test
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({ default: {} }));
import {
  resetDrawAndPlayOverride,
  setDrawAndPlayOverride,
} from '../../src/TheRisingDrawAndPlay';
vi.mock('@ui', () => ({
  createDragDropManager: vi.fn(() => ({
    registerDraggable: vi.fn(),
    registerDropZone: vi.fn(),
    unregisterDraggable: vi.fn(),
    unregisterDropZone: vi.fn(),
    destroy: vi.fn(),
  })),
}));

import {
  BOARD_SLOT_COUNT,
  HAND_CAP,
  createDecorrelatedAdversaryDeck,
  createFreshSessionState,
  createInitialState,
  createSpiritDrawDeck,
  createAdversaryDeck,
  transition,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import { drawCard as economyDrawCard } from '../../src/TheRisingEconomy';
import { adversaryDraw } from '../../src/TheRisingAdversary';
import {
  deserializeRisingStateVersioned,
  serializeRisingStateVersioned,
} from '../../src/TheRisingSaveLoad';
import {
  MOMENT_CARDS,
  isMomentId,
  momentIdsForSide,
} from '../../src/TheRisingContent';
import { TheRisingTurnController } from '../../src/scenes/TheRisingTurnController';
import type { TimelineShiftCardMove } from '../../src/scenes/TheRisingAnimator';
import { BOOST_MOMENT, CHAMPION_ID } from './momentFixtures';

const SPIRIT_MOMENT_IDS = momentIdsForSide('spirit');
const ADVERSARY_MOMENT_IDS = momentIdsForSide('adversary');

// The adversary moment-wiring specs assert the legacy one-action decision (a
// moment fires on the draw turn). Pin the legacy turn so they keep testing the
// wiring rather than the two-step turn shape (RISE-0MX1TETZA009I0AG).
beforeAll(() => setDrawAndPlayOverride(false));
afterAll(() => resetDrawAndPlayOverride());

// Real shipped cards, so the turn controller (which resolves through the
// shipped MOMENT_CARDS/ROSTER) plays them end to end.
const SPIRIT_SINGLE_MOMENT = 'moment-strongbow-waterford';
const SPIRIT_SINGLE_FIGURE = 'richard-de-clare-strongbow';
const SPIRIT_TWO_MOMENT = 'moment-ruaidri-submission';
const SPIRIT_TWO_SPIRIT = 'ruaidri-ua-conchobair';
const SPIRIT_TWO_ADVERSARY = 'henry-ii';
const ADVERSARY_BOOST_MOMENT_ID = 'moment-king-john-1210';

/** The card ids a hand+deck pair holds, in deal order. */
function pile(hand: readonly string[], deck: readonly string[]): string[] {
  return [...hand, ...deck];
}

/** A state with the given board slots populated, everything else empty. */
function boardState(
  entries: readonly { slot: number; side: 'player' | 'adversary'; cardId: string }[],
  overrides: Partial<RisingState> = {},
): RisingState {
  // Filler decks keep both sides mobile, so the end check never ends the match
  // mid-test (a side with no cards at all is "immobile").
  const base = createInitialState({
    startingHand: [],
    drawDeck: ['john-de-courcy', 'diarmait-mac-murchada'],
    adversaryHand: [],
    adversaryDeck: ['william-de-burgh', 'robert-devereux-essex'],
  });
  const board: BoardSlot[] = base.board.map((_slot, index) => {
    const at = entries.filter((entry) => entry.slot === index);
    const player = at
      .filter((entry) => entry.side === 'player')
      .map((entry) => ({ spiritId: entry.cardId, eraId: 'gaelic', year: 1180 }));
    const adversary = at
      .filter((entry) => entry.side === 'adversary')
      .map((entry) => ({ adversaryId: entry.cardId, eraId: 'gaelic' }));
    return { player, adversary };
  });
  return { ...base, board, ...overrides };
}

describe('key moments — deck composition (AC1)', () => {
  it('composes every spirit moment into the player deck under the session seed', () => {
    const state = createInitialState({ seed: 4242 });
    const composed = pile(state.hand, state.drawDeck);

    // Every spirit-side moment id appears exactly once in hand+deck.
    expect(new Set(composed).size).toBe(composed.length);
    for (const id of SPIRIT_MOMENT_IDS) {
      expect(composed).toContain(id);
    }
    // …and no adversary-side moment leaks into the player deck.
    for (const id of ADVERSARY_MOMENT_IDS) {
      expect(composed).not.toContain(id);
    }
  });

  it('composes every adversary moment into the adversary deck under the session seed', () => {
    const state = createInitialState({ seed: 4242 });
    const composed = pile(state.adversaryHand, state.adversaryDeck);

    expect(new Set(composed).size).toBe(composed.length);
    for (const id of ADVERSARY_MOMENT_IDS) {
      expect(composed).toContain(id);
    }
    for (const id of SPIRIT_MOMENT_IDS) {
      expect(composed).not.toContain(id);
    }
  });

  it('reproduces the same composed order for the same seed', () => {
    const a = createInitialState({ seed: 7 });
    const b = createInitialState({ seed: 7 });
    expect(pile(a.hand, a.drawDeck)).toEqual(pile(b.hand, b.drawDeck));
    expect(pile(a.adversaryHand, a.adversaryDeck)).toEqual(
      pile(b.adversaryHand, b.adversaryDeck),
    );
  });

  it('restores the figure order when every moment is filtered out', () => {
    const seed = 4242;
    const state = createInitialState({ seed });
    const figures = pile(state.hand, state.drawDeck).filter((id) => !isMomentId(id));
    expect(figures).toEqual(createSpiritDrawDeck(seed));

    const adversaryFigures = pile(state.adversaryHand, state.adversaryDeck).filter(
      (id) => !isMomentId(id),
    );
    expect(adversaryFigures).toEqual(createAdversaryDeck(seed));
  });

  it('composes a fresh session’s decorrelated adversary deck with its moments', () => {
    const stub = () => 0.5;
    const fresh = createFreshSessionState(stub);
    const adversaryFigures = pile(fresh.adversaryHand, fresh.adversaryDeck).filter(
      (id) => !isMomentId(id),
    );
    expect(adversaryFigures).toEqual(createDecorrelatedAdversaryDeck(fresh.seed));
    for (const id of ADVERSARY_MOMENT_IDS) {
      expect(pile(fresh.adversaryHand, fresh.adversaryDeck)).toContain(id);
    }
  });

  it('opens with a figures-only hand so the first turn is always playable', () => {
    const state = createInitialState({ seed: 4242 });
    expect(state.hand).toHaveLength(3);
    expect(state.hand.every((id) => !isMomentId(id))).toBe(true);
    // [Play Again]/[New Game] go through the fresh-session path; it too opens
    // figures-only while its deck carries the side's moments.
    const fresh = createFreshSessionState(() => 0.5);
    expect(fresh.hand.every((id) => !isMomentId(id))).toBe(true);
    expect(fresh.drawDeck.some(isMomentId)).toBe(true);
    // The moments skipped by the opening hand stay in the deck (never dropped).
    expect([...state.drawDeck].some(isMomentId)).toBe(true);
  });

  it('keeps explicit deck overrides authoritative (no composition)', () => {
    const state = createInitialState({
      drawDeck: ['fig-only-a', 'fig-only-b'],
      startingHand: [],
      adversaryDeck: ['foe-only'],
      adversaryHand: [],
    });
    expect(state.drawDeck).toEqual(['fig-only-a', 'fig-only-b']);
    expect(state.adversaryDeck).toEqual(['foe-only']);
    expect([...state.hand, ...state.drawDeck].some((id) => isMomentId(id))).toBe(false);
    expect([...state.adversaryHand, ...state.adversaryDeck].some((id) => isMomentId(id))).toBe(
      false,
    );
  });

  it('lets a figures-only caller opt out of composition explicitly', () => {
    const state = createInitialState({ seed: 99, spiritMoments: [], adversaryMoments: [] });
    expect([...state.hand, ...state.drawDeck].some((id) => isMomentId(id))).toBe(false);
    expect([...state.adversaryHand, ...state.adversaryDeck].some((id) => isMomentId(id))).toBe(
      false,
    );
  });
});

describe('key moments — draws (AC2)', () => {
  it('draws a moment into the player hand and the economy reports kind "moment"', () => {
    const state = createInitialState({
      drawDeck: [BOOST_MOMENT.id],
      startingHand: [],
    });
    const drawn = transition(state, { type: 'draw' });
    expect(drawn.result.legal).toBe(true);
    expect(drawn.state.hand).toContain(BOOST_MOMENT.id);

    const economy = economyDrawCard(state);
    expect(economy.kind).toBe('moment');
    expect(economy.state.hand).toContain(BOOST_MOMENT.id);
  });

  it('reports kind "figure" for a figure draw', () => {
    const economy = economyDrawCard(
      createInitialState({ drawDeck: ['diarmait-mac-murchada'], startingHand: [] }),
    );
    expect(economy.kind).toBe('figure');
  });

  it('draws a moment into the adversary hand', () => {
    const state = createInitialState({
      adversaryDeck: [ADVERSARY_BOOST_MOMENT_ID],
      adversaryHand: [],
    });
    const drawn = adversaryDraw(state);
    expect(drawn.result.legal).toBe(true);
    expect(drawn.state.adversaryHand).toContain(ADVERSARY_BOOST_MOMENT_ID);
  });

  it('counts a moment in hand toward the hand cap like any other card', () => {
    // Four figures in hand plus a moment on the deck front fills the hand to
    // the cap of five, including the moment.
    const fourFigures = ['diarmait-mac-murchada', 'ruaidri-ua-conchobair', 'john-de-courcy', 'king-john'];
    const base = createInitialState({ startingHand: [], drawDeck: [] });
    const state: RisingState = {
      ...base,
      hand: [BOOST_MOMENT.id, ...fourFigures],
      drawDeck: [],
    };
    // The hand is now at the cap, so a draw is refused — whether the front card
    // is a moment or a figure.
    const atCapMoment = { ...state, drawDeck: [ADVERSARY_BOOST_MOMENT_ID] };
    expect(transition(atCapMoment, { type: 'draw' }).result.legal).toBe(false);

    // With one slot free, a moment fills it and the hand reaches the cap.
    const withRoom: RisingState = {
      ...base,
      hand: [...fourFigures],
      drawDeck: [ADVERSARY_BOOST_MOMENT_ID],
    };
    const drawn = transition(withRoom, { type: 'draw' });
    expect(drawn.result.legal).toBe(true);
    expect(drawn.state.hand).toHaveLength(HAND_CAP);
    expect(drawn.state.hand).toContain(ADVERSARY_BOOST_MOMENT_ID);
  });
});

/** A controller harness with inert renderer/animator doubles (move test pattern). */
function makeHarness(initial: RisingState) {
  let current = initial;
  /** The player hand row's resting card centres. */
  const handBase = (index: number) => ({ x: 120 + index * 140, y: 620 });
  /** The adversary hand row's resting card centres. */
  const adversaryHandBase = (index: number) => ({ x: 60 + index * 140, y: 120 });
  /** The board slot centres the harness paints cards on. */
  const boardSlotCentre = (slot: number) => ({ x: slot * 100, y: 300 });
  /** The resting place a slot-bound moment card is painted at on its side. */
  const momentBoardPosition = (side: 'player' | 'adversary', slot: number) => {
    const centre = boardSlotCentre(slot);
    return { x: centre.x, y: centre.y + (side === 'player' ? 20 : -20) };
  };
  const slotMomentId = (
    state: RisingState,
    side: 'player' | 'adversary',
    slot: number,
  ): string | undefined =>
    side === 'player'
      ? state.board[slot]?.playerMomentId
      : state.board[slot]?.adversaryMomentId;
  const locateMoment = (
    side: 'player' | 'adversary',
    momentId: string,
  ): number | undefined => {
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      if (slotMomentId(current, side, slot) === momentId) return slot;
    }
    return undefined;
  };
  const momentFlights: Array<{
    readonly targetStart: { x: number; y: number };
    readonly destination: { x: number; y: number };
  }> = [];
  const renderer = {
    setState: vi.fn(),
    refreshAll: vi.fn(),
    getLayout: () => ({
      drawDeck: { center: { x: 0, y: 0 } },
      discard: { center: { x: 0, y: 0 } },
      hand: { center: { x: 0, y: 0 } },
      adversaryHand: { center: { x: 0, y: 0 } },
    }),
    boardSlots: () =>
      Array.from({ length: BOARD_SLOT_COUNT }, (_c, index) => boardSlotCentre(index)),
    handView: { getSprites: () => [], getBasePosition: (index: number) => handBase(index) },
    adversaryHandView: {
      getSprites: () => [],
      getBasePosition: (index: number) => adversaryHandBase(index),
    },
    setBoardStackSelection: vi.fn(),
    clearBoardStackSelection: vi.fn(),
    getBoardStackSelection: vi.fn(() => null),
    setBoardSlotHighlights: vi.fn(),
    clearBoardSlotHighlights: vi.fn(),
    setHandSelection: vi.fn(),
    clearHandSelection: vi.fn(),
    setCompatibleHandHighlight: vi.fn(),
    clearCompatibleHandHighlight: vi.fn(),
    holdDiscardPile: vi.fn(),
    releaseDiscardPile: vi.fn(),
    // Discard flights: the settled path returns no display object, which the
    // controller treats as a headless render — the flight settles on the commit
    // tick, so the discard batch completes inside the call.
    createDiscardFlightGhost: vi.fn(() => undefined),
    createMomentDiscardFlightGhost: vi.fn(() => undefined),
    findSpiritSprite: vi.fn((zone: 'hand' | 'board', cardId: string) => {
      if (zone === 'hand') {
        const index = current.hand.indexOf(cardId);
        return index >= 0 ? { ...handBase(index) } : undefined;
      }
      const slot = locateMoment('player', cardId);
      return slot === undefined ? undefined : { ...momentBoardPosition('player', slot) };
    }),
    findBoardCardAtSlot: vi.fn((side: 'player' | 'adversary', cardId: string) => {
      const slot = locateMoment(side, cardId);
      return slot === undefined
        ? undefined
        : { slotIndex: slot, sprite: { ...momentBoardPosition(side, slot) } };
    }),
    findBoardCard: vi.fn((side: 'player' | 'adversary', slot: number) => {
      const momentId = slotMomentId(current, side, slot);
      return momentId === undefined ? undefined : { ...momentBoardPosition(side, slot) };
    }),
    findAdversarySprite: vi.fn((adversaryId: string) => {
      const index = current.adversaryHand.indexOf(adversaryId);
      return index >= 0 ? { ...adversaryHandBase(index) } : undefined;
    }),
  };
  const animator = {
    reducedMotion: false,
    rejectPlacement: vi.fn(),
    placeMomentOnBoard: vi.fn((options: {
      target: { x: number; y: number; setPosition?: (x: number, y: number) => void };
      destination: { x: number; y: number };
    }) => {
      momentFlights.push({
        targetStart: { x: options.target.x, y: options.target.y },
        destination: { x: options.destination.x, y: options.destination.y },
      });
      return { stop: vi.fn() };
    }),
    slideStackMove: vi.fn((_moves: TimelineShiftCardMove[], onComplete?: () => void) => {
      onComplete?.();
    }),
  };
  const scene = {
    time: { delayedCall: vi.fn() },
    tweens: { add: vi.fn() },
    add: {
      zone: () => ({
        setInteractive: vi.fn().mockReturnThis(),
        setRectangleDropZone: vi.fn().mockReturnThis(),
        setName: vi.fn().mockReturnThis(),
        on: vi.fn().mockReturnThis(),
        destroy: vi.fn(),
      }),
    },
  } as never;
  const onSpiritTurnSettled = vi.fn();
  const onRoundCompleted = vi.fn();
  const controller = new TheRisingTurnController({
    scene,
    renderer: renderer as never,
    animator: animator as never,
    getState: () => current,
    setState: (next) => {
      current = next;
    },
    onSpiritTurnSettled,
    onRoundCompleted,
  });
  return {
    controller,
    renderer,
    animator,
    momentFlights,
    handBase,
    adversaryHandBase,
    boardSlotCentre,
    momentBoardPosition,
    onSpiritTurnSettled,
    onRoundCompleted,
    state: () => current,
  };
}

describe('key moments — the player plays a moment (AC4)', () => {
  it('selects a moment, targets a board slot and plays it as one step', () => {
    const harness = makeHarness(
      boardState([{ slot: 0, side: 'player', cardId: SPIRIT_SINGLE_FIGURE }], {
        hand: [SPIRIT_SINGLE_MOMENT],
      }),
    );
    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    // The moment's gate-legal slots highlight, so the player sees the targets.
    expect(harness.renderer.setBoardSlotHighlights).toHaveBeenLastCalledWith([0]);

    const result = harness.controller.handleBoardSlotClick(0);
    expect(result.legal).toBe(true);
    const state = harness.state();
    expect(state.board[0]?.playerMomentId).toBe(SPIRIT_SINGLE_MOMENT);
    expect(state.hand).not.toContain(SPIRIT_SINGLE_MOMENT);
    expect(harness.onSpiritTurnSettled).toHaveBeenCalledTimes(1);
  });

  it('plays a two-person moment into the allied slot', () => {
    const harness = makeHarness(
      boardState([{ slot: 0, side: 'player', cardId: SPIRIT_TWO_SPIRIT }], {
        hand: [SPIRIT_TWO_MOMENT],
      }),
    );
    harness.controller.handleHandCardClick(0);
    const result = harness.controller.handleBoardSlotClick(0);
    expect(result.legal).toBe(true);
    expect(harness.state().board[0]?.playerMomentId).toBe(SPIRIT_TWO_MOMENT);
  });

  it('refuses an enemy-held slot (a moment cannot contest)', () => {
    const harness = makeHarness(
      boardState(
        [
          { slot: 1, side: 'adversary', cardId: SPIRIT_TWO_ADVERSARY },
        ],
        { hand: [SPIRIT_TWO_MOMENT] },
      ),
    );
    harness.controller.handleHandCardClick(0);
    const result = harness.controller.handleBoardSlotClick(1);
    expect(result.legal).toBe(false);
    expect(harness.state().hand).toContain(SPIRIT_TWO_MOMENT);
    expect(harness.state().board[1]?.playerMomentId).toBeUndefined();
  });

  it('is one undoable step', () => {
    const harness = makeHarness(
      boardState([{ slot: 0, side: 'player', cardId: SPIRIT_SINGLE_FIGURE }], {
        hand: [SPIRIT_SINGLE_MOMENT],
      }),
    );
    harness.controller.handleHandCardClick(0);
    harness.controller.handleBoardSlotClick(0);
    expect(harness.controller.undo()).toBe(true);
    const state = harness.state();
    expect(state.board[0]?.playerMomentId).toBeUndefined();
    expect(state.hand).toContain(SPIRIT_SINGLE_MOMENT);
  });

  it('rejects a second moment on the same slot with the rules reason', () => {
    const base = boardState([{ slot: 0, side: 'player', cardId: SPIRIT_SINGLE_FIGURE }], {
      hand: [SPIRIT_SINGLE_MOMENT],
    });
    // The slot already holds a moment (the one-moment-per-slot cap across both sides).
    const withMoment: RisingState = {
      ...base,
      board: base.board.map((slot, index) =>
        index === 0 ? { ...slot, playerMomentId: BOOST_MOMENT.id } : slot,
      ),
    };
    const harness = makeHarness(withMoment);
    harness.controller.handleHandCardClick(0);
    const result = harness.controller.handleBoardSlotClick(0);
    expect(result.legal).toBe(false);
    if (result.legal) throw new Error('expected a rejection');
    expect(result.reason).toMatch(/already holds a moment/);
  });

  it('refuses a moment that is not in hand', () => {
    const harness = makeHarness(
      boardState([{ slot: 0, side: 'player', cardId: SPIRIT_SINGLE_FIGURE }]),
    );
    const result = harness.controller.commitMomentPlay(SPIRIT_SINGLE_MOMENT, 0);
    expect(result.legal).toBe(false);
    if (result.legal) throw new Error('expected a rejection');
    expect(result.reason).toMatch(/not in hand/);
  });

  it('accepts an empty slot as a moment target', () => {
    const harness = makeHarness(boardState([], { hand: [SPIRIT_SINGLE_MOMENT] }));
    harness.controller.handleHandCardClick(0);
    const result = harness.controller.handleBoardSlotClick(2);
    expect(result.legal).toBe(true);
    expect(harness.state().board[2]?.playerMomentId).toBe(SPIRIT_SINGLE_MOMENT);
  });

  // RISE-0MY6NI5Z90071I7H — test-first slice of RISE-0MY63RZUR003PFM1. The
  // contract was red-pinned with `it.fails` per the repo's test-first
  // convention (RISE-0MV5QQZDD00112QN); it is flipped to `it` because
  // RISE-0MY6NIPGX0072ZSP landed the named moment-flight entry point
  // (`placeMomentOnBoard`) and wired `commitMomentPlay` into it.
  it(
    'RISE-0MY6NI5Z90071I7H AC3 — commitMomentPlay flies the moment from its captured hand source to the target slot',
    () => {
      const harness = makeHarness(
        boardState([{ slot: 0, side: 'player', cardId: SPIRIT_SINGLE_FIGURE }], {
          hand: [SPIRIT_SINGLE_MOMENT],
        }),
      );

      const result = harness.controller.commitMomentPlay(SPIRIT_SINGLE_MOMENT, 0);
      expect(result.legal).toBe(true);

      expect(harness.momentFlights).toHaveLength(1);
      const flight = harness.momentFlights[0]!;
      const source = harness.handBase(0);
      const destination = harness.momentBoardPosition('player', 0);
      expect(flight.targetStart.x).toBeCloseTo(source.x, 5);
      expect(flight.targetStart.y).toBeCloseTo(source.y, 5);
      expect(flight.destination.x).toBeCloseTo(destination.x, 5);
      expect(flight.destination.y).toBeCloseTo(destination.y, 5);
      // The rules state settles independently of the fire-and-forget tween.
      expect(harness.state().board[0]?.playerMomentId).toBe(SPIRIT_SINGLE_MOMENT);
      expect(harness.state().hand).not.toContain(SPIRIT_SINGLE_MOMENT);
    },
  );

  it('refuses a moment whose year cannot join the owner’s stack', () => {
    const harness = makeHarness(
      boardState([{ slot: 0, side: 'player', cardId: SPIRIT_SINGLE_FIGURE }], {
        hand: ['moment-pearse-proclamation'],
      }),
    );
    harness.controller.handleHandCardClick(0);
    const result = harness.controller.handleBoardSlotClick(0);
    expect(result.legal).toBe(false);
  });
});

describe('key moments — the adversary plays a moment (AC5)', () => {
  it('applies adversary-play-moment when the round decision is a moment', () => {
    // Slot 2 is a tie (spirit strength 3 vs king-john strength 3); the
    // adversary's +1 single-person moment flips it to an adversary win, so the
    // moment rung fires. The adversary holds only that moment and no figures.
    const harness = makeHarness(
      boardState(
        [
          { slot: 2, side: 'player', cardId: 'john-de-courcy' },
          { slot: 2, side: 'adversary', cardId: 'king-john' },
        ],
        { adversaryHand: [ADVERSARY_BOOST_MOMENT_ID], adversaryDeck: ['william-de-burgh'] },
      ),
    );
    const result = harness.controller.startAdversaryTurn();
    expect(result.decision).toBe('moment');
    const state = harness.state();
    expect(state.board[2]?.adversaryMomentId).toBe(ADVERSARY_BOOST_MOMENT_ID);
    expect(state.adversaryHand).not.toContain(ADVERSARY_BOOST_MOMENT_ID);
    // The round settles through the shared hand-off, never dropping the play.
    expect(state.phase).not.toBe('game-over');
    expect(harness.onRoundCompleted).toHaveBeenCalled();
  });

  // RISE-0MY6NI5Z90071I7H AC3 — the adversary's moment round hands the same
  // named moment-flight entry point its captured hand source and target slot.
  // Flipped from `it.fails` by RISE-0MY6NIPGX0072ZSP.
  it(
    'RISE-0MY6NI5Z90071I7H AC3 — the adversary moment round flies the moment from its hand source to the target slot',
    () => {
      const harness = makeHarness(
        boardState(
          [
            { slot: 2, side: 'player', cardId: 'john-de-courcy' },
            { slot: 2, side: 'adversary', cardId: 'king-john' },
          ],
          { adversaryHand: [ADVERSARY_BOOST_MOMENT_ID], adversaryDeck: ['william-de-burgh'] },
        ),
      );

      const result = harness.controller.startAdversaryTurn();
      expect(result.decision).toBe('moment');

      expect(harness.momentFlights).toHaveLength(1);
      const flight = harness.momentFlights[0]!;
      const source = harness.adversaryHandBase(0);
      const destination = harness.momentBoardPosition('adversary', 2);
      expect(flight.targetStart.x).toBeCloseTo(source.x, 5);
      expect(flight.targetStart.y).toBeCloseTo(source.y, 5);
      expect(flight.destination.x).toBeCloseTo(destination.x, 5);
      expect(flight.destination.y).toBeCloseTo(destination.y, 5);
      // The rules state settles independently of the fire-and-forget tween.
      expect(harness.state().board[2]?.adversaryMomentId).toBe(ADVERSARY_BOOST_MOMENT_ID);
      expect(harness.state().adversaryHand).not.toContain(ADVERSARY_BOOST_MOMENT_ID);
    },
  );
});

describe('key moments — persistence round-trips (AC6)', () => {
  it('round-trips moments in deck, hand, discard and attached to a figure', () => {
    const base = createInitialState({ seed: 'moment-round-trip' });
    const state: RisingState = {
      ...base,
      hand: [SPIRIT_MOMENT_IDS[0]!, 'diarmait-mac-murchada'],
      drawDeck: [SPIRIT_MOMENT_IDS[1]!, 'ruaidri-ua-conchobair'],
      playerDiscard: [SPIRIT_MOMENT_IDS[2]!],
      adversaryHand: [ADVERSARY_MOMENT_IDS[0]!],
      adversaryDeck: [ADVERSARY_MOMENT_IDS[1]!],
      board: base.board.map((slot, index) =>
        index === 0
          ? {
              player: [{ spiritId: CHAMPION_ID, eraId: 'gaelic', year: 1180 }],
              adversary: [],
              playerMomentId: BOOST_MOMENT.id,
            }
          : slot,
      ),
    };
    const restored = deserializeRisingStateVersioned(serializeRisingStateVersioned(state));
    expect(restored).toEqual(state);
    expect(restored.board[0]?.playerMomentId).toBe(BOOST_MOMENT.id);
  });

  it('needs no new migration — the shipped version still loads a moment state', () => {
    const state = createInitialState({ seed: 4242 });
    const restored = deserializeRisingStateVersioned(serializeRisingStateVersioned(state));
    expect(restored.version).toBe(state.version);
    expect(restored).toEqual(state);
  });
});

describe('moment content — one per-side selection definition', () => {
  it('splits MOMENT_CARDS cleanly across the two sides', () => {
    const total = SPIRIT_MOMENT_IDS.length + ADVERSARY_MOMENT_IDS.length;
    expect(total).toBe(MOMENT_CARDS.length);
    expect(
      MOMENT_CARDS.filter((moment) => moment.side === 'spirit').map((moment) => moment.id),
    ).toEqual(SPIRIT_MOMENT_IDS);
  });
});

describe('key moments — a moment can be discarded (RISE-0MWSJOXOJ004S00L)', () => {
  it('discards a selected moment from hand into the player pile', () => {
    const harness = makeHarness(boardState([], { hand: [SPIRIT_SINGLE_MOMENT] }));
    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);

    const result = harness.controller.handleDiscardZoneClick();

    expect(result.legal).toBe(true);
    const state = harness.state();
    expect(state.hand).not.toContain(SPIRIT_SINGLE_MOMENT);
    expect(state.playerDiscard).toContain(SPIRIT_SINGLE_MOMENT);
    // The stub renderer returns no flight ghost, so the landing settles on the
    // commit tick (the headless path): the discard has already settled back to
    // `idle`, exactly as a figure discard does in the same harness.
    expect(state.phase).toBe('idle');
    // The pile's pre-discard top is held until the flight lands, exactly as for
    // a figure, and the flight paints the **moment** face.
    expect(harness.renderer.holdDiscardPile).toHaveBeenCalledWith('player');
    expect(harness.renderer.createMomentDiscardFlightGhost).toHaveBeenCalledTimes(1);
    expect(harness.renderer.createDiscardFlightGhost).not.toHaveBeenCalled();
    expect(harness.renderer.releaseDiscardPile).toHaveBeenCalledWith('player');
    // The escape hatch settles like any other action.
    expect(harness.onSpiritTurnSettled).toHaveBeenCalledTimes(1);
  });

  it('discards a moment together with the spirit it is selected with (one batch)', () => {
    // A moment joins the pending selection like any card
    // (RISE-0MY63YK7H0082GWW AC1), so clicking both selects both in hand order
    // and the discard commits the whole batch.
    const harness = makeHarness(
      boardState([], { hand: [SPIRIT_SINGLE_FIGURE, SPIRIT_SINGLE_MOMENT] }),
    );
    harness.controller.handleHandCardClick(0);
    harness.controller.handleHandCardClick(1);
    expect(harness.controller.selectedHandIndexes).toEqual([0, 1]);

    expect(harness.controller.handleDiscardZoneClick().legal).toBe(true);
    const state = harness.state();
    expect(state.playerDiscard).toEqual([SPIRIT_SINGLE_FIGURE, SPIRIT_SINGLE_MOMENT]);
    expect(state.hand).toEqual([]);
  });

  it('discards a moment by the drag path too', () => {
    const harness = makeHarness(boardState([], { hand: [SPIRIT_SINGLE_FIGURE, SPIRIT_SINGLE_MOMENT] }));
    const result = harness.controller.handleDiscardDrop(1);

    expect(result.legal).toBe(true);
    const state = harness.state();
    expect(state.hand).not.toContain(SPIRIT_SINGLE_MOMENT);
    expect(state.playerDiscard).toContain(SPIRIT_SINGLE_MOMENT);
  });

  it('is one undo step: the moment returns to the hand and leaves the pile', () => {
    const harness = makeHarness(boardState([], { hand: [SPIRIT_SINGLE_MOMENT] }));
    harness.controller.handleHandCardClick(0);
    expect(harness.controller.handleDiscardZoneClick().legal).toBe(true);
    expect(harness.state().playerDiscard).toContain(SPIRIT_SINGLE_MOMENT);

    expect(harness.controller.undo()).toBe(true);
    const state = harness.state();
    expect(state.hand).toContain(SPIRIT_SINGLE_MOMENT);
    expect(state.playerDiscard).not.toContain(SPIRIT_SINGLE_MOMENT);
  });

  it('refuses a moment discard while the previous discard is still settling', () => {
    const harness = makeHarness(boardState([], { hand: [SPIRIT_SINGLE_MOMENT] }));
    // A flight in the air: the presentation guard refuses a second committed
    // discard, and the rules reason names the real cause (never "no longer
    // available" for a card that is in the hand).
    (harness.controller as unknown as { discardPresentationActive: boolean }).discardPresentationActive = true;
    harness.controller.handleHandCardClick(0);
    const result = harness.controller.handleDiscardZoneClick();

    expect(result.legal).toBe(false);
    if (result.legal) throw new Error('expected a rejection');
    expect(result.reason).toMatch(/still settling/);
    expect(harness.state().hand).toContain(SPIRIT_SINGLE_MOMENT);
  });

  it('leaves a figure discard unchanged', () => {
    const harness = makeHarness(boardState([], { hand: [SPIRIT_SINGLE_FIGURE] }));
    harness.controller.handleHandCardClick(0);
    expect(harness.controller.handleDiscardZoneClick().legal).toBe(true);

    expect(harness.state().playerDiscard).toContain(SPIRIT_SINGLE_FIGURE);
    expect(harness.renderer.createDiscardFlightGhost).toHaveBeenCalledTimes(1);
    expect(harness.renderer.createMomentDiscardFlightGhost).not.toHaveBeenCalled();
  });
});
