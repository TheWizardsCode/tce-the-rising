/**
 * Retire gesture controller surface — drag-data union and pickup vetoes
 * (RISE-0MWKLL30H008RCHX AC6).
 *
 * The retire gesture lets the player select an uncontested timeline stack and
 * then either click the discard pile or **drag** the selected card onto it.
 * This controller-level unit suite pins the two pieces the drag layer relies on
 * without needing a live Phaser scene:
 *
 *   - the `RisingDragData` **union** (`kind: 'hand'` vs `kind: 'board-stack'`)
 *     and its type guards, so the drag router can never read `handIndex` off a
 *     timeline stack (or `slotIndex` off a hand card). One board payload serves
 *     **both** timeline gestures — the drop zone decides move vs retire — so
 *     there is exactly one narrowing helper and no dead one; and
 *   - both **pickup vetoes** — a hand card that is no longer in the hand, and a
 *     timeline card whose slot is contested or which is no longer on the board
 *     — plus the retire drop's atomic rejection, which shares the same
 *     eligibility seam.
 *
 * The browser suite (`the-rising-interaction.browser.test.ts`) covers the real
 * pointer gesture and its presentation; this suite covers the decisions the
 * gesture is built on.
 */
import { describe, expect, it, vi } from 'vitest';

// The controller renders through Phaser and the shared `@ui` primitives, which
// cannot load in the Node unit project. Mock them exactly as the other
// controller-level unit suites do: the rules, the state and the drag-data
// decisions stay real, and only inert display primitives are stubbed.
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
  BOARD_SLOT_COUNT,
  createInitialState,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import {
  TheRisingTurnController,
  isBoardStackDragData,
  isHandDragData,
  type BoardStackDragData,
  type HandDragData,
  type RisingDragData,
} from '../../src/scenes/TheRisingTurnController';

const EARLIEST = 'diarmait-mac-murchada';
const MIDDLE = 'ruaidri-ua-conchobair';
const LATEST = 'aoife-mac-murrough';

/**
 * A retire-ready board: an uncontested player stack in slot 0, a contested slot
 * 2, and the retireable hand card in the hand.
 */
function retireableState(): RisingState {
  const board: BoardSlot[] = Array.from({ length: BOARD_SLOT_COUNT }, () => ({
    player: [],
    adversary: [],
  }));
  board[0] = {
    player: [
      { spiritId: EARLIEST, eraId: 'norman-lordship', year: 1110 },
      { spiritId: LATEST, eraId: 'norman-lordship', year: 1145 },
    ],
    adversary: [],
  };
  board[2] = {
    player: [{ spiritId: MIDDLE, eraId: 'norman-lordship', year: 1116 }],
    adversary: [{ adversaryId: 'king-john', eraId: 'norman-lordship' }],
  };
  return {
    ...createInitialState({
      seed: 'retire-gesture-unit',
      drawDeck: ['richard-de-clare-strongbow'],
      startingHand: [EARLIEST, MIDDLE],
      adversaryDeck: ['robert-fitzstephen'],
      adversaryHand: [],
    }),
    board,
  };
}

/** A controller over a fixed state, with only the decision surfaces needed. */
function makeController(initial: RisingState): {
  controller: TheRisingTurnController;
  get state(): RisingState;
} {
  let current = initial;
  const renderer = {
    setState: vi.fn(),
    refreshAll: vi.fn(),
    getLayout: () => ({
      hand: { center: { x: 0, y: 0 } },
      discard: { center: { x: 100, y: 100 } },
    }),
    handView: {
      getBasePosition: () => undefined,
      getSprites: () => [],
    },
    adversaryHandView: { getSprites: () => [] },
    boardSlots: () =>
      Array.from({ length: BOARD_SLOT_COUNT }, (_value, index) => ({ x: index * 100, y: 200 })),
    findSpiritSprite: () => undefined,
    findBoardCard: () => undefined,
    findBoardCardAtSlot: () => undefined,
    setHandSelection: vi.fn(),
    clearHandSelection: vi.fn(),
    clearCompatibleHandHighlight: vi.fn(),
    setCompatibleHandHighlight: vi.fn(),
    highlightDropSlotsForSelection: vi.fn(),
    clearBoardSlotHighlights: vi.fn(),
    setBoardSlotHighlights: vi.fn(),
    setTimelineSelection: vi.fn(),
    holdDiscardPile: vi.fn(),
    releaseDiscardPile: vi.fn(),
    createDiscardFlightGhost: () => undefined,
  };
  const animator = {
    rejectPlacement: vi.fn(),
  };
  const controller = new TheRisingTurnController({
    scene: {} as never,
    renderer: renderer as never,
    animator: animator as never,
    getState: () => current,
    setState: (next) => {
      current = next;
    },
  });
  return {
    controller,
    get state(): RisingState {
      return current;
    },
  };
}

describe('RisingDragData — hand/board-stack union', () => {
  it('AC6 — the type guards discriminate the hand and timeline drag data', () => {
    const hand: HandDragData = { kind: 'hand', handIndex: 2, spiritId: EARLIEST };
    const board: BoardStackDragData = { kind: 'board-stack', slotIndex: 0, spiritId: LATEST };

    expect(isHandDragData(hand)).toBe(true);
    expect(isBoardStackDragData(hand)).toBe(false);
    expect(isBoardStackDragData(board)).toBe(true);
    expect(isHandDragData(board)).toBe(false);
    expect(isBoardStackDragData(undefined)).toBe(false);
  });

  it('AC6 — a timeline drag names a slot and a hand drag names a hand position', () => {
    const drags: RisingDragData[] = [
      { kind: 'hand', handIndex: 0, spiritId: EARLIEST },
      { kind: 'board-stack', slotIndex: 3, spiritId: MIDDLE },
    ];
    const slots = drags.filter(isBoardStackDragData).map((drag) => drag.slotIndex);
    const hands = drags.filter(isHandDragData).map((drag) => drag.handIndex);
    expect(slots).toEqual([3]);
    expect(hands).toEqual([0]);
  });

  it('AC4 — one board payload carries both intents, and the drop zone names the action', () => {
    // The same drag retires on the discard pile and moves on an adjacent empty
    // slot: the payload never encodes which — the destination does.
    const state = retireableState();
    const harness = makeController(state);
    const drag: RisingDragData = { kind: 'board-stack', slotIndex: 0, spiritId: LATEST };

    expect(isBoardStackDragData(drag)).toBe(true);
    // The slot destinations are the adjacent empty slots and nothing else.
    if (!isBoardStackDragData(drag)) throw new Error('expected a board-stack drag');
    expect(harness.controller.getValidDropSlots(drag)).toEqual([1]);
    // The same stack is retirable, so the discard pile is the other destination.
    expect(harness.controller.canPickUpBoardStack(drag.slotIndex, drag.spiritId)).toBe(true);
  });
});

describe('Retire pickup vetoes', () => {
  it('AC6 — a hand card is pickupable only while it is still in the hand', () => {
    const harness = makeController(retireableState());
    expect(harness.controller.canPickUpHandCard(EARLIEST)).toBe(true);
    expect(harness.controller.canPickUpHandCard(LATEST)).toBe(false);
  });

  it('AC6 — an uncontested own stack is pickupable', () => {
    const harness = makeController(retireableState());
    expect(harness.controller.canPickUpBoardStack(0, LATEST)).toBe(true);
    expect(harness.controller.boardStackPickupRejection(0, LATEST)).toBeNull();
  });

  it('AC6 — a stack with no destination at all is vetoed with the shared contested reason', () => {
    // Slot 2 is contested and both of its neighbours are occupied, so the move
    // seam and the retire seam both refuse it: this is the only case in which a
    // stack has nowhere to go, and the veto names the rules reason.
    const state = retireableState();
    const stackPlacement = { spiritId: EARLIEST, eraId: 'norman-lordship', year: 1110 };
    const board = state.board.map((slot, index) => {
      if (index === 1 || index === 3) {
        return { player: [stackPlacement], adversary: [] };
      }
      return slot;
    });
    const harness = makeController({ ...state, board });

    const reason = harness.controller.boardStackPickupRejection(2, MIDDLE);
    expect(harness.controller.canPickUpBoardStack(2, MIDDLE)).toBe(false);
    expect(reason).toMatch(/contested/);
    expect(reason).toMatch(/uncontested/);
    // Both destinations are named, so the refusal can never read as a dead end.
    expect(reason).toMatch(/adjacent empty slot/);
    expect(reason).toMatch(/discard pile/);
  });

  it('AC6 — a stack that can still move is pickupable even though it cannot retire', () => {
    // One destination is enough: the retire is refused, the pickup is not.
    const harness = makeController(retireableState());
    expect(harness.controller.boardStackPickupRejection(2, MIDDLE)).toBeNull();
    expect(harness.controller.handleRetireDrop(2).legal).toBe(false);
  });

  it('AC6 — a card no longer on the board vetoes the pickup', () => {
    const harness = makeController(retireableState());
    expect(harness.controller.canPickUpBoardStack(0, MIDDLE)).toBe(false);
    expect(harness.controller.boardStackPickupRejection(0, MIDDLE)).toMatch(/no longer on the timeline/);
  });

  it('AC6 — an empty own slot vetoes the pickup as nothing to retire', () => {
    const harness = makeController(retireableState());
    expect(harness.controller.canPickUpBoardStack(1, EARLIEST)).toBe(false);
  });
});

describe('Retire drop atomic rejection', () => {
  it('AC2/AC6 — a contested slot refuses the retire and changes nothing', () => {
    const harness = makeController(retireableState());
    const before = harness.state;

    const result = harness.controller.handleRetireDrop(2);

    expect(result.legal).toBe(false);
    expect(result.legal ? '' : result.reason).toMatch(/contested/);
    // Atomic: board, both piles and the phase are the fixture's own.
    expect(harness.state.board).toEqual(before.board);
    expect(harness.state.playerDiscard).toEqual(before.playerDiscard);
    expect(harness.state.adversaryDiscard).toEqual(before.adversaryDiscard);
    expect(harness.state.phase).toBe(before.phase);
  });

  it('AC2/AC6 — an empty slot refuses the retire as nothing to retire', () => {
    const harness = makeController(retireableState());
    const before = harness.state;
    const result = harness.controller.handleRetireDrop(1);
    expect(result.legal).toBe(false);
    expect(result.legal ? '' : result.reason).toMatch(/nothing to retire/);
    expect(harness.state.board).toEqual(before.board);
    expect(harness.state.playerDiscard).toEqual([]);
  });
});
