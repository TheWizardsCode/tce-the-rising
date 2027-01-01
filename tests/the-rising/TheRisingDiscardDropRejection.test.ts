/**
 * Refused discard **drop** rejection reason — controller contract
 * (RISE-0MXJF8DOJ001ZR84, parent RISE-0MXJERMY9009D2IZ).
 *
 * One deliberate discard gesture can produce **two** explanations:
 *
 *   - the **lift-time** play explanation (`attach()` → `onDragStart` →
 *     `explainNoLegalSlot` → `noLegalSlotReason`: "<names> cannot be played:
 *     Cannot place a spirit while in phase \"draw\"."), which exists to
 *     explain a card that no timeline slot can take
 *     (`RISE-0MVN2GP71001C6M5` AC3); and
 *   - the **drop-time** discard refusal (`rebuildDiscardZone()` →
 *     `illegalReason` → `discardRejectionReason`: "Cannot discard while in
 *     phase \"draw\"."), delivered through `DragDropPayload.reason` →
 *     `onIllegal` → `rejectSpirit`
 *     (`RISE-0MW3UHNTF00958JQ` AC5/AC6).
 *
 * The browser spec samples "the last `rejectPlacement` call" after a live
 * pointer gesture, so a regression that lets the lift-time play explanation be
 * the last reason a refused discard drop produces for the gesture — or that
 * stops delivering the drop refusal at all — passes unnoticed there until the
 * frame timing shifts. This suite pins the contract at the controller seam with
 * no frame timing at all: it takes the drop target `rebuildDiscardZone()`
 * **registers** with the drag manager and drives the manager's own callbacks, so
 * the reason chain is asserted from the resolver to the rejection choke point.
 *
 * The browser suite stays the end-to-end proof of the real pointer gesture
 * (`the-rising-interaction.browser.test.ts`); this suite pins the decisions
 * that gesture rests on and never duplicates its drag simulation.
 *
 * The phase-refusal fixtures pin draw-and-play **off**
 * (`setDrawAndPlayOverride(false)`): the `draw` phase only refuses a discard in
 * that ruleset, and the contract must not depend on a build-time default.
 *
 * @module tests/the-rising/TheRisingDiscardDropRejection.test
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The drag registrations the controller makes, captured from the mocked
 * `createDragDropManager` (the harness pattern of
 * `TheRisingContextMenuWiring.test.ts`).
 */
const dragRegistry = vi.hoisted(() => ({
  managers: [] as ManagerConfig[],
  dropZones: [] as DropZoneConfig[],
  draggables: [] as DragObjectConfig[],
}));

vi.mock('phaser', () => ({ default: {} }));
vi.mock('@ui', () => ({
  createDragDropManager: vi.fn((config: ManagerConfig) => {
    dragRegistry.managers.push(config);
    return {
      registerDraggable: vi.fn((draggable: DragObjectConfig) => {
        dragRegistry.draggables.push(draggable);
      }),
      registerDropZone: vi.fn((dropZone: DropZoneConfig) => {
        dragRegistry.dropZones.push(dropZone);
      }),
      unregisterDraggable: vi.fn(),
      unregisterDropZone: vi.fn(),
      destroy: vi.fn(),
    };
  }),
}));

import {
  resetDrawAndPlayOverride,
  setDrawAndPlayOverride,
} from '../../src/TheRisingDrawAndPlay';
import {
  resetTurnDrawOverride,
  setTurnDrawOverride,
} from '../../src/TheRisingTurnDraw';
import {
  BOARD_SLOT_COUNT,
  createInitialState,
  type RisingState,
} from '../../src/TheRisingState';
import {
  TheRisingTurnController,
  type HandDragData,
} from '../../src/scenes/TheRisingTurnController';

const EARLIEST = 'diarmait-mac-murchada';
const MIDDLE = 'ruaidri-ua-conchobair';
const LATEST = 'aoife-mac-murrough';

/** The drop-time discard refusal the rules layer produces for phase `draw`. */
const DRAW_PHASE_DISCARD_REASON = 'Cannot discard while in phase "draw".';

/** A drag-drop payload, as the shared manager builds it (structural subset). */
interface DragPayload {
  pointer?: unknown;
  gameObject: unknown;
  data?: unknown;
  zone?: unknown;
  zoneData?: unknown;
  reason?: string;
}

/** A drop-zone registration, as the shared manager receives it. */
interface DropZoneConfig {
  zone?: unknown;
  data?: unknown;
  canAccept?: (payload: DragPayload) => boolean;
  illegalReason?: (payload: DragPayload) => string | undefined;
}

/** A draggable registration, as the shared manager receives it. */
interface DragObjectConfig {
  gameObject?: unknown;
  data?: unknown;
  canPickUp?: (payload: DragPayload) => boolean;
  illegalReason?: (payload: DragPayload) => string | undefined;
  onDrop?: (payload: DragPayload) => void;
}

/** The drag manager's lifecycle hooks, as the controller registers them. */
interface ManagerConfig {
  onDragStart?: (payload: DragPayload) => void;
  onDragEnd?: (payload: DragPayload) => void;
  onIllegal?: (payload: DragPayload) => void;
}

/**
 * A hand of three phase-refused cards, in a state whose phase forbids discards.
 *
 * The `draw` phase only refuses a discard in the ruleset **without**
 * draw-and-play (`TheRisingDrawAndPlay`): with the flag on, a draw is a legal
 * follow-up to a discard, which is a different ruleset and a different premise.
 * The suite pins the flag off explicitly (see {@link beforeEach}) so the
 * contract it asserts never depends on a build-time default.
 */
function drawPhaseState(): RisingState {
  const base = createInitialState({
    seed: 'discard-drop-rejection-unit',
    startingHand: [EARLIEST, MIDDLE, LATEST],
    drawDeck: [],
    adversaryHand: [],
    adversaryDeck: [],
  });
  return { ...base, phase: 'draw' };
}

/** A Phaser-like primary-button pointer (the drag gestures are primary only). */
function primaryPointer(): unknown {
  return { button: 0, wasTouch: false, event: { clientX: 120, clientY: 620 } };
}

/** A scene zone whose drop-zone registration can be driven directly. */
interface FakeZone {
  name: string;
  setName(name: string): FakeZone;
  setInteractive(hitArea?: unknown): FakeZone;
  setRectangleDropZone(width?: number, height?: number): FakeZone;
  on(event: string, listener: (...args: unknown[]) => void): FakeZone;
  destroy(): void;
}

function makeZone(): FakeZone {
  const zone: FakeZone = {
    name: '',
    setName(name: string) {
      zone.name = name;
      return zone;
    },
    setInteractive() {
      return zone;
    },
    setRectangleDropZone() {
      return zone;
    },
    on() {
      return zone;
    },
    destroy() {
      // No display object in the Node unit harness.
    },
  };
  return zone;
}

/** A controller wired against inert display doubles, with its drag hooks captured. */
function makeHarness(initial: RisingState) {
  let current = initial;

  const renderer = {
    setState: vi.fn(),
    refreshAll: vi.fn(),
    applyHandDepths: vi.fn(),
    clearCardRaise: vi.fn(),
    getLayout: () => ({
      drawDeck: { center: { x: 0, y: 0 } },
      discard: { center: { x: 700, y: 620 } },
      hand: { center: { x: 400, y: 620 } },
      adversaryHand: { center: { x: 400, y: 140 } },
    }),
    boardSlots: () =>
      Array.from({ length: BOARD_SLOT_COUNT }, (_value, index) => ({ x: index * 140, y: 320 })),
    // No hand sprites: the drag fan and the sprite lookup stay inert, so the
    // reason chain is the only thing under test.
    handView: {
      getBasePosition: (index: number) => ({ x: 260 + index * 140, y: 620 }),
      getSprites: () => [],
      on: vi.fn(),
      off: vi.fn(),
    },
    adversaryHandView: { getSprites: () => [], getBasePosition: () => undefined },
    findSpiritSprite: vi.fn(() => undefined),
    findAdversarySprite: vi.fn(() => undefined),
    findBoardCard: vi.fn(() => undefined),
    findBoardCardAtSlot: vi.fn(() => undefined),
    setBoardStackSelection: vi.fn(),
    clearBoardStackSelection: vi.fn(),
    getBoardStackSelection: vi.fn(() => null),
    setBoardSlotHighlights: vi.fn(),
    clearBoardSlotHighlights: vi.fn(),
    setHandSelection: vi.fn(),
    clearHandSelection: vi.fn(),
    setCompatibleHandHighlight: vi.fn(),
    clearCompatibleHandHighlight: vi.fn(),
    setTimelineSelection: vi.fn(),
    holdDiscardPile: vi.fn(),
    releaseDiscardPile: vi.fn(),
    createDiscardFlightGhost: vi.fn(() => undefined),
    createMomentDiscardFlightGhost: vi.fn(() => undefined),
    showTimelineShiftIndication: vi.fn(),
    clearResolutionIndications: vi.fn(),
  };

  const animator = {
    reducedMotion: true,
    rejectPlacement: vi.fn(),
    beginDragFan: vi.fn(),
    endDragFan: vi.fn(),
    moveDragFan: vi.fn(),
    playGameResult: vi.fn(),
  };

  const scene = {
    input: {
      on: vi.fn(),
      off: vi.fn(),
      keyboard: { on: vi.fn(), off: vi.fn() },
    },
    time: { delayedCall: vi.fn() },
    tweens: { add: vi.fn() },
    add: { zone: vi.fn(() => makeZone()) },
  };

  const controller = new TheRisingTurnController({
    scene: scene as never,
    renderer: renderer as never,
    animator: animator as never,
    getState: () => current,
    setState: (next) => {
      current = next;
    },
  });
  controller.attach();

  /** The reason recorded by the most recent rejection choke-point call. */
  const lastRejectReason = (): string | undefined => {
    const calls = animator.rejectPlacement.mock.calls;
    return calls[calls.length - 1]?.[1] as string | undefined;
  };

  return {
    controller,
    animator,
    manager: (): ManagerConfig => {
      const config = dragRegistry.managers[dragRegistry.managers.length - 1];
      if (!config) throw new Error('no drag manager was created');
      return config;
    },
    /** The drop target the latest repaint registered for the discard pile. */
    discardTarget: (): DropZoneConfig => {
      const target = [...dragRegistry.dropZones]
        .reverse()
        .find((dropZone) => dropZone.data === 'discard');
      if (!target) throw new Error('no discard drop target was registered');
      return target;
    },
    lastRejectReason,
    get state(): RisingState {
      return current;
    },
  };
}

type Harness = ReturnType<typeof makeHarness>;

/** Select every card of the hand (hand order), returning the pressed index. */
function selectHand(harness: Harness): void {
  for (let index = 0; index < harness.state.hand.length; index += 1) {
    expect(harness.controller.handleHandCardClick(index).legal).toBe(true);
  }
}

/** The hand-drag payload the drag manager hands to a drop target. */
function handPayload(spiritId: string, handIndex: number): DragPayload {
  const drag: HandDragData = { kind: 'hand', handIndex, spiritId };
  return { pointer: primaryPointer(), gameObject: {}, data: drag };
}

beforeEach(() => {
  dragRegistry.managers.length = 0;
  dragRegistry.dropZones.length = 0;
  dragRegistry.draggables.length = 0;
  // The phase-draw refusals below are the pre-draw-and-play, pre-turn-draw
  // ruleset (with turn-draw on, the parked `draw` phase is the full action
  // window — TheRisingTurnDrawPhaseWindow). Pin the flags instead of
  // inheriting whatever build configuration the run has.
  setDrawAndPlayOverride(false);
  setTurnDrawOverride(false);
});

afterEach(() => {
  resetDrawAndPlayOverride();
  resetTurnDrawOverride();
});

describe('refused discard drop — the drop target refuses the carried set (AC1)', () => {
  it('AC1 — the discard drop target refuses a phase-draw batch with the discard rules reason', () => {
    const harness = makeHarness(drawPhaseState());
    selectHand(harness);
    const target = harness.discardTarget();

    const payload = handPayload(EARLIEST, 0);
    expect(target.canAccept?.(payload)).toBe(false);
    // The **discard** rules reason, not the lift-time play explanation.
    expect(target.illegalReason?.(payload)).toBe(DRAW_PHASE_DISCARD_REASON);
  });

  it('AC1 — the refusal validates the whole carried set, never just the pressed card', () => {
    // The carried set is the whole pending selection, in hand order. A hand
    // holding the same card twice makes that observable: the set-level rules
    // check refuses the batch ("appears more than once") although a single-card
    // discard of that id is legal — a pressed-card-only resolver cannot produce
    // this reason.
    const duplicateHand: RisingState = {
      ...drawPhaseState(),
      phase: 'discard',
      hand: [EARLIEST, EARLIEST, MIDDLE],
    };
    const harness = makeHarness(duplicateHand);
    // Pressed card is the **second** copy, so `indexOf` alone resolves the set.
    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleHandCardClick(1).legal).toBe(true);
    const target = harness.discardTarget();

    const carriedSet = handPayload(EARLIEST, 1);
    expect(target.canAccept?.(carriedSet)).toBe(false);
    expect(target.illegalReason?.(carriedSet)).toBe(
      `Spirit "${EARLIEST}" appears more than once in the discard.`,
    );

    // The same card on its own is a legal discard: the refusal above is the
    // set's, not the pressed card's.
    const singleCard = handPayload(MIDDLE, 2);
    expect(target.canAccept?.(singleCard)).toBe(true);
    expect(target.illegalReason?.(singleCard)).toBeUndefined();
  });
});

describe('refused discard drop — the delivered reason is the drop-time refusal (AC2)', () => {
  it('AC2 — the drop-time discard reason reaches the choke point last for one refused drop', () => {
    const harness = makeHarness(drawPhaseState());
    selectHand(harness);
    const manager = harness.manager();
    const target = harness.discardTarget();
    const drag = handPayload(EARLIEST, 0);

    // 1. The lift explains why the batch cannot be **played** — the reason the
    //    parent item's evidence shows last. It is legitimately recorded first.
    //    (A fix that suppresses the lift-time explanation for a gesture a drop
    //    zone will refuse may renegotiate *this* assertion; the "drop reason is
    //    delivered last" assertion below is the contract and is not
    //    negotiable.)
    manager.onDragStart?.(drag);
    const liftReason = harness.lastRejectReason();
    expect(liftReason).toMatch(/cannot be played/);
    expect(liftReason).not.toBe(DRAW_PHASE_DISCARD_REASON);

    // 2. The refused drop: the manager asks the drop target to accept the
    //    carried set, resolves the refusal reason from that same target, then
    //    reports the illegal drop (core `dragDrop.ts::handleDrop`/`snapBack`).
    const drop = handPayload(EARLIEST, 0);
    expect(target.canAccept?.(drop)).toBe(false);
    const dropReason = target.illegalReason?.(drop);
    expect(dropReason).toBe(DRAW_PHASE_DISCARD_REASON);
    drop.reason = dropReason;
    drop.zone = target.zone;
    drop.zoneData = target.data;
    manager.onIllegal?.(drop);

    // The refusal delivered for the gesture is the **discard** reason: the
    // drop-time explanation owns the choke point for a refused drop, and the
    // lift-time play explanation is not the last thing the player is told.
    expect(harness.lastRejectReason()).toBe(DRAW_PHASE_DISCARD_REASON);
    expect(harness.lastRejectReason()).not.toBe(liftReason);

    // Nothing changed: the refused drop leaves the hand, the pile and the
    // pending selection exactly as they were.
    expect(harness.state.hand).toEqual([EARLIEST, MIDDLE, LATEST]);
    expect(harness.state.playerDiscard).toEqual([]);
    expect(harness.controller.selectionCount).toBe(3);
    expect(harness.controller.undoRedo.undoSize).toBe(0);
  });

  it('AC2 — a refused drop names its own destination instead of the lift explanation', () => {
    // A second gesture shape: lift the batch, then refuse the drop without any
    // pre-resolved reason (the manager's `illegalReason` resolver path). The
    // controller must still surface the discard refusal, never fall back to the
    // lift-time play explanation for a delivered drop.
    const harness = makeHarness(drawPhaseState());
    selectHand(harness);
    const manager = harness.manager();
    const target = harness.discardTarget();

    manager.onDragStart?.(handPayload(MIDDLE, 1));
    expect(harness.lastRejectReason()).toMatch(/cannot be played/);

    const drop = handPayload(MIDDLE, 1);
    drop.reason = target.illegalReason?.(drop);
    drop.zone = target.zone;
    drop.zoneData = target.data;
    manager.onIllegal?.(drop);

    expect(harness.lastRejectReason()).toBe(DRAW_PHASE_DISCARD_REASON);
    expect(harness.state.playerDiscard).toEqual([]);
  });
});
