/**
 * 1916: The Rising — discarding multiple moment cards
 * (RISE-0MY63YK7H0082GWW).
 *
 * A moment joins the pending hand selection like any other card, so a player
 * holding several unusable moments (or a mixed clog of moments and spirits)
 * can select the group and throw the whole selection away in **one** discard
 * action — while a moment itself is still played alone, never as part of a
 * multi-card play.
 *
 * The contract pinned here (the item's acceptance criteria):
 *
 * - **AC1 — moments join the selection.** A moment **toggles** into the
 *   selection (two moments, or a moment plus spirits, in hand order), a second
 *   click removes it again, and emptying the selection returns `uiPhase` to
 *   `idle`.
 * - **AC2 — group discard.** A selection of one or more moments (alone or
 *   mixed with spirits) discards the **whole** selection as one atomic
 *   `discard-spirit` action: one undo step, one settle, every card appended to
 *   the face-up pile in hand order, each moment painted by its own ghost. A
 *   batch with an un-discardable card is refused wholly (hand, pile and
 *   selection untouched) through the rejection choke point.
 * - **AC3 — a moment is still played alone.** A play gesture over a selection
 *   that contains a moment and anything else is refused atomically with one
 *   player-facing reason through `rejectPlacement`; the single-moment play is
 *   untouched.
 * - **AC4 — presentation stays coherent.** Selected moments are lifted and
 *   outlined as one group, the selection count reads correctly, the
 *   "no legal slot" explanation never fires for a selection containing a
 *   moment, and the compatible-hand highlight is unchanged by a moment in the
 *   selection.
 *
 * The renderer/animator are inert doubles (presentation is pinned by the
 * browser interaction suite); the rules and state machine stay real.
 *
 * @module tests/the-rising/TheRisingMomentBatchDiscard.test
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({ default: {} }));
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
  resetDrawAndPlayOverride,
  setDrawAndPlayOverride,
} from '../../src/TheRisingDrawAndPlay';
import {
  BOARD_SLOT_COUNT,
  createInitialState,
  type RisingState,
} from '../../src/TheRisingState';
import {
  HAND_SELECTION_LIFT,
  TheRisingTurnController,
} from '../../src/scenes/TheRisingTurnController';

// The legacy one-action turn keeps the discard settle shape (phase `idle` on
// the commit tick in the headless harness) independent of the build default.
beforeAll(() => setDrawAndPlayOverride(false));
afterAll(() => resetDrawAndPlayOverride());

// Real shipped cards: the controller resolves against the shipped content.
/** A spirit-side moment whose year (1171) joins `ruaidri-ua-conchobair`. */
const MOMENT_A = 'moment-ruaidri-submission';
/** A second spirit-side moment (1170). */
const MOMENT_B = 'moment-strongbow-waterford';
/** A spirit the two moments can stack beside on the timeline. */
const SPIRIT_A = 'ruaidri-ua-conchobair';
/** A second spirit for a mixed hand. */
const SPIRIT_B = 'richard-de-clare-strongbow';
/** A moment whose year (1916) cannot join a 1170 slot. */
const MOMENT_LATE = 'moment-pearse-proclamation';

/** A state with the given hand and mobile decks so the match never ends early. */
function gameState(hand: readonly string[], overrides: Partial<RisingState> = {}): RisingState {
  const base = createInitialState({
    startingHand: [],
    drawDeck: ['john-de-courcy', 'diarmait-mac-murchada'],
    adversaryHand: [],
    adversaryDeck: ['william-de-burgh', 'robert-devereux-essex'],
  });
  return { ...base, hand: [...hand], ...overrides };
}

/** A controller harness with inert renderer/animator doubles (move test pattern). */
function makeHarness(initial: RisingState) {
  let current = initial;
  const renderer = {
    setState: vi.fn(),
    refreshAll: vi.fn(),
    getLayout: () => ({
      drawDeck: { center: { x: 0, y: 0 } },
      discard: { center: { x: 700, y: 620 } },
      hand: { center: { x: 400, y: 620 } },
      adversaryHand: { center: { x: 400, y: 140 } },
    }),
    boardSlots: () =>
      Array.from({ length: BOARD_SLOT_COUNT }, (_c, index) => ({ x: index * 100, y: 300 })),
    handView: {
      getSprites: () => [],
      getBasePosition: (index: number) => ({ x: 120 + index * 140, y: 620 }),
    },
    adversaryHandView: { getSprites: () => [], getBasePosition: () => undefined },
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
    // Headless flights: no display object means the flight settles on the
    // commit tick, so a batch discard completes inside the call.
    createDiscardFlightGhost: vi.fn(() => undefined),
    createMomentDiscardFlightGhost: vi.fn(() => undefined),
    findSpiritSprite: vi.fn(() => undefined),
    findBoardCard: vi.fn(() => undefined),
    findBoardCardAtSlot: vi.fn(() => undefined),
    findAdversarySprite: vi.fn(() => undefined),
  };
  const animator = {
    reducedMotion: false,
    rejectPlacement: vi.fn(),
    placeMomentOnBoard: vi.fn(() => ({ stop: vi.fn() })),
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
  const controller = new TheRisingTurnController({
    scene,
    renderer: renderer as never,
    animator: animator as never,
    getState: () => current,
    setState: (next) => {
      current = next;
    },
    onSpiritTurnSettled,
  });
  return {
    controller,
    renderer,
    animator,
    onSpiritTurnSettled,
    state: (): RisingState => current,
    /** The reason recorded by the latest rejection choke-point call. */
    lastRejectReason: (): string | undefined => {
      const calls = animator.rejectPlacement.mock.calls;
      return calls[calls.length - 1]?.[1] as string | undefined;
    },
  };
}

type Harness = ReturnType<typeof makeHarness>;

/** Select each index in turn (each click must be a legal no-op over the rules). */
function select(harness: Harness, ...indexes: number[]): void {
  for (const index of indexes) {
    expect(harness.controller.handleHandCardClick(index).legal).toBe(true);
  }
}

describe('AC1 — moments join the pending hand selection', () => {
  it('toggles two or more moments into the selection in hand order', () => {
    const harness = makeHarness(gameState([MOMENT_A, MOMENT_B]));

    select(harness, 1);
    expect(harness.controller.selectedHandIndexes).toEqual([1]);

    // The second moment **joins** the selection instead of replacing it.
    select(harness, 0);
    expect(harness.controller.selectedHandIndexes).toEqual([0, 1]);
    expect(harness.controller.selectionCount).toBe(2);

    // Clicking an already-selected moment removes it again.
    select(harness, 1);
    expect(harness.controller.selectedHandIndexes).toEqual([0]);

    // Emptying the selection returns the controller to the idle state.
    select(harness, 0);
    expect(harness.controller.selectedHandIndexes).toEqual([]);
    expect(harness.controller.uiPhase).toBe('idle');
  });

  it('lets a moment join a spirit selection and keeps hand order', () => {
    const harness = makeHarness(gameState([MOMENT_A, SPIRIT_A, MOMENT_B, SPIRIT_B]));

    select(harness, 3, 2, 0, 1);
    expect(harness.controller.selectedHandIndexes).toEqual([0, 1, 2, 3]);
    expect(harness.controller.selectionCount).toBe(4);
    expect(harness.controller.uiPhase).toBe('placing');

    select(harness, 2);
    expect(harness.controller.selectedHandIndexes).toEqual([0, 1, 3]);
  });
});

describe('AC2 — the whole selection discards as one atomic action', () => {
  it('discards two selected moments with one click, one undo step and one settle', () => {
    const harness = makeHarness(gameState([MOMENT_B, SPIRIT_B, MOMENT_A]));
    // Select the second moment and the first — hand order is the pile order.
    select(harness, 2, 0);
    expect(harness.controller.selectedHandIndexes).toEqual([0, 2]);

    const result = harness.controller.handleDiscardZoneClick();

    expect(result.legal).toBe(true);
    const state = harness.state();
    expect(state.hand).toEqual([SPIRIT_B]);
    expect(state.playerDiscard).toEqual([MOMENT_B, MOMENT_A]);
    // One settle at the commit tick (headless flights).
    expect(harness.onSpiritTurnSettled).toHaveBeenCalledTimes(1);
    // Each moment face is painted by its own ghost, never a figure ghost.
    expect(harness.renderer.createMomentDiscardFlightGhost).toHaveBeenCalledTimes(2);
    expect(harness.renderer.createDiscardFlightGhost).not.toHaveBeenCalled();

    // One undo step restores the whole batch.
    expect(harness.controller.undo()).toBe(true);
    const undone = harness.state();
    expect(undone.hand).toEqual([MOMENT_B, SPIRIT_B, MOMENT_A]);
    expect(undone.playerDiscard).toEqual([]);
    expect(harness.controller.selectedHandIndexes).toEqual([]);
  });

  it('discards a mixed moment + spirit selection in hand order', () => {
    const harness = makeHarness(gameState([MOMENT_A, SPIRIT_A, MOMENT_B, SPIRIT_B]));
    select(harness, 3, 1, 2, 0);

    const result = harness.controller.handleDiscardZoneClick();

    expect(result.legal).toBe(true);
    const state = harness.state();
    expect(state.hand).toEqual([]);
    expect(state.playerDiscard).toEqual([MOMENT_A, SPIRIT_A, MOMENT_B, SPIRIT_B]);
    expect(harness.onSpiritTurnSettled).toHaveBeenCalledTimes(1);
    // Two figures and two moments: two ghosts of each kind.
    expect(harness.renderer.createDiscardFlightGhost).toHaveBeenCalledTimes(2);
    expect(harness.renderer.createMomentDiscardFlightGhost).toHaveBeenCalledTimes(2);
    expect(harness.renderer.holdDiscardPile).toHaveBeenCalledTimes(1);
    expect(harness.renderer.releaseDiscardPile).toHaveBeenCalledTimes(1);
  });

  it('carries the whole mixed selection on a drop onto the discard pile', () => {
    const harness = makeHarness(gameState([SPIRIT_A, MOMENT_A]));
    select(harness, 1, 0);

    // Dragging any selected card onto the discard zone carries the selection.
    const result = harness.controller.handleDiscardDrop(0);

    expect(result.legal).toBe(true);
    expect(harness.state().hand).toEqual([]);
    expect(harness.state().playerDiscard).toEqual([SPIRIT_A, MOMENT_A]);
  });

  it('refuses a batch with an un-discardable card wholly, through the choke point', () => {
    // The same moment twice: the transition refuses the duplicate, so the
    // whole batch — and the hand, pile and selection — stay untouched.
    const harness = makeHarness(gameState([MOMENT_A, MOMENT_A]));
    select(harness, 0, 1);
    expect(harness.controller.selectedHandIndexes).toEqual([0, 1]);

    const result = harness.controller.handleDiscardZoneClick();

    expect(result.legal).toBe(false);
    if (result.legal) throw new Error('expected a rejection');
    expect(result.reason).toMatch(/appears more than once/);
    expect(harness.lastRejectReason()).toMatch(/appears more than once/);
    const state = harness.state();
    expect(state.hand).toEqual([MOMENT_A, MOMENT_A]);
    expect(state.playerDiscard).toEqual([]);
    expect(harness.controller.selectedHandIndexes).toEqual([0, 1]);
    expect(harness.onSpiritTurnSettled).not.toHaveBeenCalled();
  });

  it('refuses a stale moment selection without discarding the rest', () => {
    const harness = makeHarness(gameState([MOMENT_A, MOMENT_B]));
    select(harness, 0, 1);
    // Force the stale selection the discard path must defend against (an
    // index that resolves to no card in the hand).
    (harness.controller as unknown as { selection: number[] }).selection = [0, 1, 2];

    const result = harness.controller.handleDiscardZoneClick();

    expect(result.legal).toBe(false);
    if (result.legal) throw new Error('expected a rejection');
    expect(result.reason).toMatch(/no longer available/);
    const state = harness.state();
    expect(state.hand).toEqual([MOMENT_A, MOMENT_B]);
    expect(state.playerDiscard).toEqual([]);
    expect(harness.onSpiritTurnSettled).not.toHaveBeenCalled();
  });
});

describe('AC3 — a moment is still played alone', () => {
  it('refuses a slot-click play over a moment + spirit selection atomically', () => {
    const harness = makeHarness(gameState([MOMENT_A, SPIRIT_A]));
    select(harness, 0, 1);
    const before = harness.state();

    const result = harness.controller.handleBoardSlotClick(0);

    expect(result.legal).toBe(false);
    if (result.legal) throw new Error('expected a rejection');
    expect(result.reason).toMatch(/moment/i);
    expect(harness.lastRejectReason()).toBe(result.reason);
    // The hand, the board and the selection are unchanged — never narrowed.
    expect(harness.state()).toEqual(before);
    expect(harness.controller.selectedHandIndexes).toEqual([0, 1]);
    expect(harness.onSpiritTurnSettled).not.toHaveBeenCalled();
  });

  it('refuses a slot-click play over two selected moments atomically', () => {
    const harness = makeHarness(gameState([MOMENT_A, MOMENT_B]));
    select(harness, 0, 1);
    const before = harness.state();

    const result = harness.controller.handleBoardSlotClick(0);

    expect(result.legal).toBe(false);
    if (result.legal) throw new Error('expected a rejection');
    expect(harness.lastRejectReason()).toBe(result.reason);
    expect(harness.state()).toEqual(before);
    expect(harness.controller.selectedHandIndexes).toEqual([0, 1]);
  });

  it('refuses a drag play of a mixed selection atomically (spirit pressed)', () => {
    const harness = makeHarness(gameState([MOMENT_A, SPIRIT_A]));
    select(harness, 0, 1);
    const before = harness.state();

    const result = harness.controller.handleHandDrop(1, 0);

    expect(result.legal).toBe(false);
    if (result.legal) throw new Error('expected a rejection');
    expect(harness.lastRejectReason()).toBe(result.reason);
    expect(harness.state()).toEqual(before);
    expect(harness.controller.selectedHandIndexes).toEqual([0, 1]);
  });

  it('refuses a drag play of a moment selected beside another card without narrowing', () => {
    const harness = makeHarness(gameState([MOMENT_A, SPIRIT_A]));
    select(harness, 0, 1);
    const before = harness.state();

    const result = harness.controller.handleHandDrop(0, 0);

    expect(result.legal).toBe(false);
    if (result.legal) throw new Error('expected a rejection');
    expect(harness.lastRejectReason()).toBe(result.reason);
    expect(harness.state()).toEqual(before);
    expect(harness.controller.selectedHandIndexes).toEqual([0, 1]);
  });

  it('plays a single selected moment as before', () => {
    const harness = makeHarness(gameState([MOMENT_A]));
    select(harness, 0);
    expect(harness.controller.selectedHandIndexes).toEqual([0]);

    const result = harness.controller.handleBoardSlotClick(0);

    expect(result.legal).toBe(true);
    const state = harness.state();
    expect(state.hand).not.toContain(MOMENT_A);
    expect(state.board[0]?.playerMomentId).toBe(MOMENT_A);
  });

  it('still refuses a single moment click into an enemy-held slot with the rules reason', () => {
    const base = gameState([MOMENT_A]);
    const enemyHeld: RisingState = {
      ...base,
      board: base.board.map((slot, index) =>
        index === 1
          ? { ...slot, adversary: [{ adversaryId: 'henry-ii', eraId: 'gaelic' }] }
          : slot,
      ),
    };
    const harness = makeHarness(enemyHeld);
    select(harness, 0);

    const result = harness.controller.handleBoardSlotClick(1);

    expect(result.legal).toBe(false);
    expect(harness.state().hand).toContain(MOMENT_A);
    expect(harness.state().board[1]?.playerMomentId).toBeUndefined();
  });
});

describe('AC4 — presentation stays coherent', () => {
  it('lifts and outlines selected moments as one group with the right count', () => {
    const harness = makeHarness(gameState([MOMENT_A, SPIRIT_A, MOMENT_B]));
    select(harness, 2, 0, 1);

    expect(harness.renderer.setHandSelection).toHaveBeenLastCalledWith(
      [0, 1, 2],
      HAND_SELECTION_LIFT,
    );
    expect(harness.controller.selectionCount).toBe(3);
  });

  it('never fires the no-legal-slot explanation for a selection containing a moment', () => {
    // Slot 0 holds a 1170 figure; a 1916 moment can join no slot, and the
    // spirit beside it cannot be played either — yet the moment guard keeps
    // the generic "no legal slot for this selection" toast silent.
    const base = gameState([MOMENT_LATE, SPIRIT_B]);
    const blocked: RisingState = {
      ...base,
      board: base.board.map((slot, index) =>
        index === 0
          ? { ...slot, player: [{ spiritId: SPIRIT_B, eraId: 'gaelic', year: 1170 }] }
          : slot,
      ),
    };
    const harness = makeHarness(blocked);
    select(harness, 0);
    select(harness, 1);

    expect(harness.animator.rejectPlacement).not.toHaveBeenCalled();
  });

  it('keeps the compatible-hand highlight unchanged by a moment in the selection', () => {
    const harness = makeHarness(gameState([MOMENT_A, SPIRIT_A, SPIRIT_B]));
    select(harness, 0);
    expect(harness.renderer.setCompatibleHandHighlight).toHaveBeenLastCalledWith([]);

    select(harness, 1);
    expect(harness.renderer.setCompatibleHandHighlight).toHaveBeenLastCalledWith([]);
  });

  it('clears the drop-slot highlights for a mixed selection a play rejects', () => {
    const harness = makeHarness(gameState([MOMENT_A, SPIRIT_A]));
    select(harness, 0);
    select(harness, 1);

    expect(harness.renderer.clearBoardSlotHighlights).toHaveBeenCalled();
  });
});
