/**
 * Drag-drop placement flight origin (RISE-0MY6442S0002MTIK).
 *
 * A drag release carries the pointer's drop position on the payload
 * (`DragDropPayload.pointer`). That position is the origin of the accepted
 * placement's landing flight — the card must fly from where the player let go,
 * never leap back to its pre-drag resting seat (the hand row or the source
 * slot) before sliding.
 *
 * This suite pins the controller seam without any frame timing:
 *
 *   - `pointerDropPoint` reads the pointer's world position (falling back to
 *     its game-space `x`/`y`) and tolerates a payload with no pointer;
 *   - a hand → timeline-slot drop flies from the drop point, and a multi-card
 *     fan flies each card from its own drop-time fan position (fan-offset from
 *     the pressed card under the pointer);
 *   - a hand → discard drop flies from the drop point (and the fan geometry for
 *     a discarded batch);
 *   - a timeline stack drop moves (and retires) the held member from the drop
 *     point while a fanned sibling keeps its source-slot origin;
 *   - a click/menu path with no pointer keeps the captured resting origin, and
 *     the conveyor timeline shift keeps its slot-derived origins.
 *
 * The real pointer → payload → controller plumbing is pinned end-to-end by the
 * browser spec in `the-rising-interaction.browser.test.ts`.
 *
 * @module tests/the-rising/TheRisingDropFlightOrigin.test
 */
import { describe, expect, it, vi } from 'vitest';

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
  stackMembers,
  type BoardSlot,
  type RisingState,
  type SpiritPlacement,
} from '../../src/TheRisingState';
import {
  TheRisingTurnController,
  pointerDropPoint,
} from '../../src/scenes/TheRisingTurnController';
import {
  RISING_DRAG_FAN_GAP,
  type TimelineShiftCardMove,
} from '../../src/scenes/TheRisingAnimator';

const EARLIEST = 'diarmait-mac-murchada';
const MIDDLE = 'ruaidri-ua-conchobair';
const STACK_BOTTOM = 'diarmait-mac-murchada';
const STACK_TOP = 'john-de-courcy';

/** The fan spread between two members of a dragged selection. */
const FAN_GAP = RISING_DRAG_FAN_GAP;

function placement(spiritId: string, year: number): SpiritPlacement {
  return { spiritId, eraId: 'gaelic', year };
}

/** A deterministic empty board with a two-card hand. */
function handState(hand: readonly string[] = [EARLIEST, MIDDLE]): RisingState {
  return createInitialState({
    seed: 'drop-flight-origin',
    startingHand: [...hand],
    drawDeck: ['aoife-mac-murrough', 'art-macmurrough-kavanagh'],
    adversaryHand: ['william-de-burgh'],
    adversaryDeck: ['robert-devereux-essex', 'henry-ii'],
  });
}

/** A state whose slot 2 holds a two-card player stack, every other slot empty. */
function stackState(): RisingState {
  const base = handState([]);
  const board: BoardSlot[] = base.board.map((_slot, index) =>
    index === 2
      ? {
          player: [
            placement(STACK_BOTTOM, 1110),
            { ...placement(STACK_TOP, 1150), eraId: 'norman-lordship' },
          ],
          adversary: [],
        }
      : { player: [], adversary: [] },
  );
  return { ...base, board };
}

/** The resting centre of a hand slot in the harness. */
const handBase = (index: number): { x: number; y: number } => ({ x: 260 + index * 140, y: 620 });
/** The board slot centre in the harness. */
const slotCentre = (slot: number): { x: number; y: number } => ({ x: slot * 140, y: 320 });

/**
 * A controller harness with display doubles that capture every flight origin.
 *
 * The board sprites rest at their post-repaint slot positions, and a stack fan
 * spreads its members around the slot centre so a slot-derived origin is
 * distinguishable from a drop position.
 */
function makeHarness(initial: RisingState) {
  let current = initial;
  const boardFlights: Array<{ x: number; y: number; destination: { x: number; y: number } }> = [];
  const momentFlights: Array<{ x: number; y: number }> = [];
  const discardFlights: Array<{ source: { x: number; y: number } }> = [];
  const slideMoves: TimelineShiftCardMove[][] = [];

  /** The resting position of a stack member in `slot` (fan spread around it). */
  const boardMemberPosition = (
    side: 'player' | 'adversary',
    cardId: string,
  ): { slot: number; x: number; y: number } | undefined => {
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      const members = stackMembers(current.board, slot, side);
      const index = members.findIndex((member) =>
        'spiritId' in member ? member.spiritId === cardId : member.adversaryId === cardId,
      );
      if (index < 0) continue;
      const centre = slotCentre(slot);
      const spread = members.length > 1 ? (index - (members.length - 1) / 2) * 10 : 0;
      return { slot, x: centre.x + spread, y: centre.y };
    }
    return undefined;
  };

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
      Array.from({ length: BOARD_SLOT_COUNT }, (_c, index) => slotCentre(index)),
    boardRow: () => ({ pitch: 140 }),
    handView: { getSprites: () => [], getBasePosition: (index: number) => handBase(index) },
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
    createDiscardFlightGhost: vi.fn(() => ({ ghost: true })),
    createMomentDiscardFlightGhost: vi.fn(() => ({ ghost: true })),
    clearResolutionIndications: vi.fn(),
    showTimelineShiftIndication: vi.fn(),
    findSpiritSprite: (zone: 'hand' | 'board', cardId: string) => {
      if (zone !== 'board') return undefined;
      const located = boardMemberPosition('player', cardId)
        ?? boardMemberPosition('adversary', cardId);
      if (located) return { x: located.x, y: located.y };
      for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
        const entry = current.board[slot];
        if (entry?.playerMomentId === cardId || entry?.adversaryMomentId === cardId) {
          return { ...slotCentre(slot) };
        }
      }
      return undefined;
    },
    findBoardCardAtSlot: (side: 'player' | 'adversary', cardId: string) => {
      for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
        const entry = current.board[slot];
        const momentId = side === 'player' ? entry?.playerMomentId : entry?.adversaryMomentId;
        if (momentId === cardId) {
          return { slotIndex: slot, sprite: { ...slotCentre(slot) } };
        }
      }
      const located = boardMemberPosition(side, cardId);
      return located
        ? { slotIndex: located.slot, sprite: { x: located.x, y: located.y } }
        : undefined;
    },
    findBoardCard: vi.fn(() => undefined),
  };

  const animator = {
    reducedMotion: false,
    rejectPlacement: vi.fn(),
    playGameResult: vi.fn(),
    beginDragFan: vi.fn(),
    endDragFan: vi.fn(),
    moveDragFan: vi.fn(),
    placeOnBoard: vi.fn((options: {
      target: { x: number; y: number };
      destination: { x: number; y: number };
    }) => {
      boardFlights.push({
        x: options.target.x,
        y: options.target.y,
        destination: { x: options.destination.x, y: options.destination.y },
      });
      return { stop: vi.fn() };
    }),
    placeMomentOnBoard: vi.fn((options: {
      target: { x: number; y: number };
      destination: { x: number; y: number };
    }) => {
      momentFlights.push({ x: options.target.x, y: options.target.y });
      return { stop: vi.fn() };
    }),
    discardToPile: vi.fn((options: { source: { x: number; y: number } }) => {
      discardFlights.push({ source: { x: options.source.x, y: options.source.y } });
      return undefined;
    }),
    slideStackMove: vi.fn((moves: TimelineShiftCardMove[], onComplete?: () => void) => {
      slideMoves.push([...moves]);
      onComplete?.();
    }),
    shiftTimelineCards: vi.fn((moves: TimelineShiftCardMove[], onComplete?: () => void) => {
      slideMoves.push([...moves]);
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

  const controller = new TheRisingTurnController({
    scene,
    renderer: renderer as never,
    animator: animator as never,
    getState: () => current,
    setState: (next) => {
      current = next;
    },
    onSpiritTurnSettled: vi.fn(),
  });

  return {
    controller,
    animator,
    renderer,
    slideMoves,
    boardFlights,
    momentFlights,
    discardFlights,
    state: (): RisingState => current,
  };
}

type Harness = ReturnType<typeof makeHarness>;

/** Select every hand card, in hand order. */
function selectHand(harness: Harness): void {
  for (let index = 0; index < harness.state().hand.length; index += 1) {
    expect(harness.controller.handleHandCardClick(index).legal).toBe(true);
  }
}

describe('pointerDropPoint — the payload pointer becomes a scene-space drop point', () => {
  it('prefers the pointer world position and falls back to its game-space x/y', () => {
    expect(pointerDropPoint({ worldX: 420, worldY: 180, x: 1, y: 2 }))
      .toEqual({ x: 420, y: 180 });
    expect(pointerDropPoint({ x: 420, y: 180 })).toEqual({ x: 420, y: 180 });
  });

  it('returns undefined for a missing or unusable pointer', () => {
    expect(pointerDropPoint(undefined)).toBeUndefined();
    expect(pointerDropPoint(null)).toBeUndefined();
    expect(pointerDropPoint({ x: 420 })).toBeUndefined();
    expect(pointerDropPoint({ x: Number.NaN, y: 180 })).toBeUndefined();
  });
});

describe('hand → timeline slot flight origin (RISE-0MY6442S0002MTIK AC1/AC5)', () => {
  it('starts the place flight at the drop position, not the hand rest seat', () => {
    const harness = makeHarness(handState([EARLIEST]));
    const drop = { x: 512, y: 244 };

    expect(harness.controller.handleHandDrop(0, 2, drop).legal).toBe(true);

    expect(harness.boardFlights).toHaveLength(1);
    const flight = harness.boardFlights[0]!;
    expect(flight.x).toBeCloseTo(drop.x, 5);
    expect(flight.y).toBeCloseTo(drop.y, 5);
    // Not the pre-drag hand resting seat, and not the destination either.
    const rest = handBase(0);
    expect(flight.x).not.toBeCloseTo(rest.x, 5);
    expect(flight.y).not.toBeCloseTo(rest.y, 5);
    expect(flight.destination).toEqual(slotCentre(2));
  });

  it('keeps the captured hand rest origin when no drop point is given (click/menu path)', () => {
    const harness = makeHarness(handState([EARLIEST]));

    expect(harness.controller.handleHandDrop(0, 2).legal).toBe(true);

    const flight = harness.boardFlights[0]!;
    expect(flight.x).toBeCloseTo(handBase(0).x, 5);
    expect(flight.y).toBeCloseTo(handBase(0).y, 5);
  });

  it('starts each card of a multi-card fan at its own drop-time fan position (AC2)', () => {
    const harness = makeHarness(handState([EARLIEST, MIDDLE]));
    selectHand(harness);
    const drop = { x: 420, y: 250 };

    // The pressed card is the first selection member: its followers sit to its
    // right in the drop-time fan.
    expect(harness.controller.handleHandDrop(0, 2, drop).legal).toBe(true);

    expect(harness.boardFlights).toHaveLength(2);
    const origins = harness.boardFlights.map((flight) => ({ x: flight.x, y: flight.y }));
    expect(origins).toEqual(
      expect.arrayContaining([
        { x: drop.x, y: drop.y },
        { x: drop.x + FAN_GAP, y: drop.y },
      ]),
    );
    // Every origin is the drop-time fan position, never a hand resting seat.
    for (const origin of origins) {
      expect(origin.y).toBeCloseTo(drop.y, 5);
      expect(origin.y).not.toBeCloseTo(handBase(0).y, 5);
    }
  });

  it('offsets the fan around the pressed member whichever card is pressed (AC2)', () => {
    const harness = makeHarness(handState([EARLIEST, MIDDLE]));
    selectHand(harness);
    const drop = { x: 420, y: 250 };

    // Pressed card is the second selection member: the first sits to its left.
    expect(harness.controller.handleHandDrop(1, 2, drop).legal).toBe(true);

    const origins = harness.boardFlights.map((flight) => ({ x: flight.x, y: flight.y }));
    expect(origins).toEqual(
      expect.arrayContaining([
        { x: drop.x, y: drop.y },
        { x: drop.x - FAN_GAP, y: drop.y },
      ]),
    );
  });
});

describe('hand → discard pile flight origin (RISE-0MY6442S0002MTIK AC1/AC2)', () => {
  it('starts the discard flight at the drop position, not the hand rest seat', () => {
    const harness = makeHarness(handState([EARLIEST]));
    const drop = { x: 700, y: 600 };

    expect(harness.controller.handleDiscardDrop(0, drop).legal).toBe(true);

    expect(harness.discardFlights).toHaveLength(1);
    expect(harness.discardFlights[0]!.source.x).toBeCloseTo(drop.x, 5);
    expect(harness.discardFlights[0]!.source.y).toBeCloseTo(drop.y, 5);
    expect(harness.discardFlights[0]!.source.x).not.toBeCloseTo(handBase(0).x, 5);
  });

  it('starts each card of a discarded fan at its own drop-time fan position', () => {
    const harness = makeHarness(handState([EARLIEST, MIDDLE]));
    selectHand(harness);
    const drop = { x: 690, y: 590 };

    expect(harness.controller.handleDiscardDrop(0, drop).legal).toBe(true);

    expect(harness.discardFlights).toHaveLength(2);
    const origins = harness.discardFlights.map((flight) => ({
      x: flight.source.x,
      y: flight.source.y,
    }));
    expect(origins).toEqual(
      expect.arrayContaining([
        { x: drop.x, y: drop.y },
        { x: drop.x + FAN_GAP, y: drop.y },
      ]),
    );
  });

  it('keeps the captured hand rest origin when no drop point is given (menu/click path)', () => {
    const harness = makeHarness(handState([EARLIEST]));

    expect(harness.controller.handleDiscardDrop(0).legal).toBe(true);

    expect(harness.discardFlights[0]!.source.x).toBeCloseTo(handBase(0).x, 5);
    expect(harness.discardFlights[0]!.source.y).toBeCloseTo(handBase(0).y, 5);
  });
});

describe('timeline stack flight origin (RISE-0MY6442S0002MTIK AC1)', () => {
  it('starts the held member of a stack move at the drop position, siblings keep the slot origin', () => {
    const harness = makeHarness(stackState());
    const drop = { x: 372, y: 208 };

    const result = harness.controller.handleBoardStackDrop(2, 1, {
      point: drop,
      cardId: STACK_TOP,
    });
    expect(result.legal).toBe(true);

    expect(harness.slideMoves).toHaveLength(1);
    const moves = harness.slideMoves[0]!;
    expect(moves).toHaveLength(2);
    const topMember = boardSpriteFor(moves, harness, STACK_TOP);
    const bottomMember = boardSpriteFor(moves, harness, STACK_BOTTOM);

    // The held (top) member flew from where the player dropped it.
    expect(topMember.from.x).toBeCloseTo(drop.x, 5);
    expect(topMember.from.y).toBeCloseTo(drop.y, 5);
    // The sibling was never dragged, so its origin stays its source-slot seat.
    expect(bottomMember.from.x).toBeCloseTo(slotCentre(2).x - 5, 5);
    expect(bottomMember.from.y).toBeCloseTo(slotCentre(2).y, 5);
  });

  it('keeps the slot-derived origins for a tap/menu move with no drop origin', () => {
    const harness = makeHarness(stackState());

    expect(harness.controller.handleBoardStackDrop(2, 1).legal).toBe(true);

    const moves = harness.slideMoves[0]!;
    const topMember = boardSpriteFor(moves, harness, STACK_TOP);
    const bottomMember = boardSpriteFor(moves, harness, STACK_BOTTOM);
    expect(topMember.from.x).toBeCloseTo(slotCentre(2).x + 5, 5);
    expect(bottomMember.from.x).toBeCloseTo(slotCentre(2).x - 5, 5);
  });

  it('starts the held member of a retire drop at the drop position', () => {
    const harness = makeHarness(stackState());
    const drop = { x: 704, y: 604 };

    const result = harness.controller.handleRetireDrop(2, { point: drop, cardId: STACK_TOP });
    expect(result.legal).toBe(true);

    expect(harness.discardFlights).toHaveLength(2);
    const origins = harness.discardFlights.map((flight) => ({
      x: flight.source.x,
      y: flight.source.y,
    }));
    expect(origins).toEqual(
      expect.arrayContaining([
        { x: drop.x, y: drop.y },
        { x: slotCentre(2).x - 5, y: slotCentre(2).y },
      ]),
    );
  });
});

describe('mouse-dragged moment flight origin (RISE-0MY6442S0002MTIK AC1)', () => {
  it('starts a dragged moment flight at the drop position', () => {
    const base = createInitialState({
      seed: 'drop-flight-origin-moment',
      startingHand: ['moment-strongbow-waterford'],
      drawDeck: ['aoife-mac-murrough', 'art-macmurrough-kavanagh'],
      adversaryHand: ['william-de-burgh'],
      adversaryDeck: ['robert-devereux-essex', 'henry-ii'],
    });
    // The moment joins a player figure already holding the slot.
    const state: RisingState = {
      ...base,
      board: base.board.map((slot, index) =>
        index === 0
          ? { ...slot, player: [placement('richard-de-clare-strongbow', 1180)] }
          : slot,
      ),
    };
    const harness = makeHarness(state);
    const drop = { x: 610, y: 190 };

    const result = harness.controller.handleHandDrop(0, 0, drop);
    expect(result.legal).toBe(true);

    expect(harness.momentFlights).toHaveLength(1);
    expect(harness.momentFlights[0]!.x).toBeCloseTo(drop.x, 5);
    expect(harness.momentFlights[0]!.y).toBeCloseTo(drop.y, 5);
    expect(harness.momentFlights[0]!.y).not.toBeCloseTo(handBase(0).y, 5);
  });
});

/**
 * The slide move whose destination sprite is the named card in `harness`.
 *
 * After the settled repaint every moved member's `to` is its post-move slot
 * fan position, so the target slot plus the card's fan spread identifies it.
 */
function boardSpriteFor(
  moves: readonly TimelineShiftCardMove[],
  harness: Harness,
  cardId: string,
): TimelineShiftCardMove {
  const slot = 1;
  const centre = slotCentre(slot);
  const members = stackMembers(harness.state().board, slot, 'player');
  const index = members.findIndex((member) => 'spiritId' in member && member.spiritId === cardId);
  expect(index).toBeGreaterThanOrEqual(0);
  const spread = members.length > 1 ? (index - (members.length - 1) / 2) * 10 : 0;
  const expectedToX = centre.x + spread;
  const match = moves.find((move) => Math.abs(move.to.x - expectedToX) < 0.001
    && Math.abs(move.to.y - centre.y) < 0.001);
  if (!match) throw new Error(`no slide move for ${cardId} at x=${expectedToX}`);
  return match;
}
