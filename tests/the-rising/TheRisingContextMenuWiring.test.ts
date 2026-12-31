/**
 * 1916: The Rising — the right-click **wiring**
 * (RISE-0MWO84ESU0088F0P, parent RISE-0MWNEC7QC003KN5W).
 *
 * The menu model (`TheRisingContextMenu`) has its own spec, the scene seam
 * (model → engine content, chosen id → dispatch command) a second, and the
 * engine's shared overlay/controller (`ui/ContextMenu`) its own in `core/`.
 * This one pins the layer in between — the card pointer wiring and the
 * renderer's event-time target resolution:
 *
 *   - AC1: a right-click on a hand face asks for a menu built from the **live**
 *     hand index (never a captured paint-time index);
 *   - AC2/AC3: a right-click on a player board card asks for its whole-stack
 *     menu, while an adversary card, an empty slot, either deck, the discard
 *     pile and the HUD are inert;
 *   - AC4: a secondary press never starts a drag, toggles the hand selection,
 *     arms a stack or draws/discards, and the existing primary handlers still
 *     work;
 *   - AC5: a right-click on another card asks again for the newly pressed card,
 *     so the engine controller's `show` repaints for the new target (the
 *     dismissal half is pinned by the engine's own `Core → ContextMenu` spec
 *     and by the browser spec).
 *
 * The controller is driven through the same fake sprites and scene a unit
 * environment can provide; the real Phaser input layer and the rendered
 * overlay are exercised by the browser spec (sibling feature
 * RISE-0MWO84HVY0073X0D).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const dragRegistry = vi.hoisted(() => ({
  draggables: [] as Array<{ data?: unknown; canPickUp?: (payload: unknown) => boolean }>,
  zones: [] as unknown[],
}));

vi.mock('phaser', () => ({ default: {} }));
vi.mock('@ui', () => ({
  createDragDropManager: vi.fn(() => ({
    registerDraggable: vi.fn((config: { data?: unknown }) => {
      dragRegistry.draggables.push(config);
    }),
    registerDropZone: vi.fn((config: unknown) => {
      dragRegistry.zones.push(config);
    }),
    unregisterDraggable: vi.fn(),
    unregisterDropZone: vi.fn(),
    destroy: vi.fn(),
  })),
}));

import {
  isPrimaryPointerEvent,
  isSecondaryPointerEvent,
  pointerScreenPosition,
  wireCardPointerHandlers,
  TheRisingTurnController,
} from '../../src/scenes/TheRisingTurnController';
import type { ContextMenuRequest } from '../../src/TheRisingContextMenu';
import {
  BOARD_SLOT_COUNT,
  createInitialState,
  type BoardSlot,
  type RisingState,
  type SpiritPlacement,
} from '../../src/TheRisingState';

/** Michael Davitt — a figure the menu can describe. */
const DAVITT = 'michael-davitt';
/** Anna Parnell — a second figure, for the "another card" path. */
const ANNA = 'anna-parnell';
/** Edward Carson — the player timeline stack's member. */
const CARSON = 'edward-carson';
/** Henry II — an adversary card the player cannot control. */
const HENRY = 'henry-ii';

type Listener = (...args: unknown[]) => void;

/** A card face with just enough of Phaser's emitter surface for the wiring. */
class FakeSprite {
  private readonly listeners = new Map<string, Listener[]>();
  private readonly data = new Map<string, unknown>();

  on(event: string, listener: Listener): this {
    const list = this.listeners.get(event) ?? [];
    list.push(listener);
    this.listeners.set(event, list);
    return this;
  }

  off(event: string, listener: Listener): this {
    const list = this.listeners.get(event);
    if (list) this.listeners.set(event, list.filter((entry) => entry !== listener));
    return this;
  }

  emit(event: string, ...args: unknown[]): void {
    for (const listener of this.listeners.get(event) ?? []) listener(...args);
  }

  getData(key: string): unknown {
    return this.data.get(key);
  }

  setData(key: string, value: unknown): this {
    this.data.set(key, value);
    return this;
  }
}

interface FakeZone {
  name: string;
  handlers: Map<string, Listener>;
  setName(name: string): FakeZone;
  setInteractive(): FakeZone;
  setRectangleDropZone(): FakeZone;
  destroy(): void;
  on(event: string, listener: Listener): FakeZone;
  emit(event: string, ...args: unknown[]): void;
}

/** A scene zone whose `pointerdown`/`pointerup` handler can be fired directly. */
function makeZone(zones: FakeZone[]): FakeZone {
  const handlers = new Map<string, Listener>();
  const zone: FakeZone = {
    name: '',
    handlers,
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
    destroy() {
      // No display object in the unit harness.
    },
    on(event: string, listener: Listener) {
      handlers.set(event, listener);
      return zone;
    },
    emit(event: string, ...args: unknown[]) {
      handlers.get(event)?.(...args);
    },
  };
  zones.push(zone);
  return zone;
}

function placement(spiritId: string, year: number): SpiritPlacement {
  return { spiritId, eraId: 'gaelic', year };
}

/**
 * A live state with two hand figures, a player stack in slot 2 and an adversary
 * card in slot 3.
 */
function menuState(): RisingState {
  const base = createInitialState({
    startingHand: [DAVITT, ANNA],
    drawDeck: [],
    adversaryHand: [],
    adversaryDeck: [],
  });
  const board: BoardSlot[] = base.board.map((_slot, index) => {
    if (index === 2) return { player: [placement(CARSON, 1911)], adversary: [] };
    if (index === 3) {
      return {
        player: [],
        adversary: [{ adversaryId: HENRY, eraId: 'norman-lordship', year: 1189 } as never],
      };
    }
    return { player: [], adversary: [] };
  });
  return { ...base, board };
}

interface Harness {
  controller: TheRisingTurnController;
  requests: ContextMenuRequest[];
  handSprites: FakeSprite[];
  boardSprites: Map<string, FakeSprite>;
  zones: FakeZone[];
  scene: unknown;
  renderer: Record<string, unknown>;
  animator: { rejectPlacement: ReturnType<typeof vi.fn> };
}

/** Build a controller wired against fake sprites, zones and a renderer double. */
function makeHarness(initial: RisingState = menuState()): Harness {
  let current = initial;
  const handSprites = [new FakeSprite(), new FakeSprite()];
  const boardSprites = new Map<string, FakeSprite>();
  boardSprites.set('player:2', new FakeSprite());
  boardSprites.set('adversary:3', new FakeSprite());
  const zones: FakeZone[] = [];
  const requests: ContextMenuRequest[] = [];

  const renderer: Record<string, unknown> = {
    setState: vi.fn(),
    refreshAll: vi.fn(),
    getLayout: () => ({
      drawDeck: { center: { x: 0, y: 0 } },
      discard: { center: { x: 0, y: 0 } },
      hand: { center: { x: 0, y: 500 } },
    }),
    boardSlots: () =>
      Array.from({ length: BOARD_SLOT_COUNT }, (_value, index) => ({ x: index * 100, y: 300 })),
    handView: {
      getSprites: () => handSprites,
      getBasePosition: (index: number) => ({ x: index * 120, y: 500 }),
      on: vi.fn(),
      off: vi.fn(),
    },
    setBoardStackSelection: vi.fn(),
    clearBoardStackSelection: vi.fn(),
    setHandSelection: vi.fn(),
    clearHandSelection: vi.fn(),
    setCompatibleHandHighlight: vi.fn(),
    clearCompatibleHandHighlight: vi.fn(),
    setBoardSlotHighlights: vi.fn(),
    clearBoardSlotHighlights: vi.fn(),
    findBoardStack: (side: string, slot: number) => {
      if (side === 'player' && slot === 2) return [boardSprites.get('player:2')];
      if (side === 'adversary' && slot === 3) return [boardSprites.get('adversary:3')];
      return [];
    },
    boardCardSlotIndex: (container: unknown) => {
      if (container === boardSprites.get('player:2')) return 2;
      if (container === boardSprites.get('adversary:3')) return 3;
      return undefined;
    },
    findBoardCardAtSlot: (side: string, cardId: string) => {
      if (side === 'player' && cardId === CARSON) {
        return { slotIndex: 2, sprite: boardSprites.get('player:2') };
      }
      return undefined;
    },
    // The renderer double resolves the hand index from the **live row** on
    // every request, exactly as `TheRisingRenderer.contextMenuForHand` does.
    contextMenuForHand: vi.fn(
      (gameObject: unknown, selected: readonly number[], position: { screenX: number; screenY: number }) => {
        const handIndex = handSprites.indexOf(gameObject as FakeSprite);
        if (handIndex < 0) return null;
        return {
          model: {
            target: { kind: 'hand-card', handIndex, cardId: current.hand[handIndex] },
            detailLines: [],
            detailContent: '',
            handIndexes: [...selected],
            actions: [],
          },
          screenX: position.screenX,
          screenY: position.screenY,
        };
      },
    ),
    contextMenuForBoardCard: vi.fn(
      (card: unknown, position: { screenX: number; screenY: number }) => {
        if (card !== boardSprites.get('player:2')) return null;
        return {
          model: {
            target: { kind: 'board-stack', side: 'player', slotIndex: 2, cardIds: [CARSON] },
            detailLines: [],
            detailContent: '',
            actions: [],
          },
          screenX: position.screenX,
          screenY: position.screenY,
        };
      },
    ),
  };

  const animator = { rejectPlacement: vi.fn() };
  const scene = {
    input: { on: vi.fn(), off: vi.fn(), keyboard: { on: vi.fn(), off: vi.fn() } },
    add: { zone: vi.fn(() => makeZone(zones)) },
  };

  const controller = new TheRisingTurnController({
    scene: scene as never,
    renderer: renderer as never,
    animator: animator as never,
    getState: () => current,
    setState: (next) => {
      current = next;
    },
    onContextMenu: (request) => requests.push(request),
  });
  controller.attach();

  return {
    controller,
    requests,
    handSprites,
    boardSprites,
    zones,
    scene,
    renderer,
    animator,
  };
}

/** A Phaser-like pointer for the wiring: native client coords + button. */
function pointer(button: number, clientX = 30, clientY = 40): unknown {
  return { button, wasTouch: false, event: { clientX, clientY } };
}

/** The shared drag registration for one sprite's payload kind. */
function dragConfig(_h: Harness, kind: 'hand' | 'board-stack') {
  return dragRegistry.draggables.find(
    (config) => (config.data as { kind?: string } | undefined)?.kind === kind,
  );
}

beforeEach(() => {
  dragRegistry.draggables.length = 0;
  dragRegistry.zones.length = 0;
});

describe('RisingContextMenu — button gating (AC4)', () => {
  it('reads a right-button press as secondary and never as primary', () => {
    expect(isSecondaryPointerEvent(pointer(2))).toBe(true);
    expect(isPrimaryPointerEvent(pointer(2))).toBe(false);

    expect(isSecondaryPointerEvent(pointer(0))).toBe(false);
    expect(isPrimaryPointerEvent(pointer(0))).toBe(true);

    // A touch is always primary — right-click is a mouse/pen gesture.
    const touch = { button: 0, wasTouch: true };
    expect(isPrimaryPointerEvent(touch)).toBe(true);
    expect(isSecondaryPointerEvent(touch)).toBe(false);

    // The middle button is neither.
    expect(isPrimaryPointerEvent(pointer(1))).toBe(false);
    expect(isSecondaryPointerEvent(pointer(1))).toBe(false);
  });

  it('treats a macOS control-click as secondary (primary bit but secondary buttons)', () => {
    const controlClick = {
      button: 0,
      primaryDown: false,
      rightButtonDown: () => true,
    };
    expect(isSecondaryPointerEvent(controlClick)).toBe(true);
    expect(isPrimaryPointerEvent(controlClick)).toBe(false);
  });

  it('forwards only the primary press/release to the primary handlers', () => {
    const sprite = new FakeSprite();
    const primaryDown = vi.fn();
    const primaryUp = vi.fn();
    const secondaryDown = vi.fn();
    wireCardPointerHandlers(sprite as never, {
      onPrimaryDown: primaryDown,
      onPrimaryUp: primaryUp,
      onSecondaryDown: secondaryDown,
    });

    sprite.emit('pointerdown', pointer(2));
    sprite.emit('pointerup', pointer(2));
    expect(secondaryDown).toHaveBeenCalledTimes(1);
    expect(secondaryDown).toHaveBeenCalledWith(pointer(2));
    expect(primaryDown).not.toHaveBeenCalled();
    expect(primaryUp).not.toHaveBeenCalled();

    sprite.emit('pointerdown', pointer(0));
    sprite.emit('pointerup', pointer(0));
    expect(primaryDown).toHaveBeenCalledTimes(1);
    expect(primaryUp).toHaveBeenCalledTimes(1);
  });

  it('swallows the release that closes a secondary press, even if reported as primary', () => {
    const sprite = new FakeSprite();
    const primaryUp = vi.fn();
    wireCardPointerHandlers(sprite as never, {
      onPrimaryUp: primaryUp,
      onSecondaryDown: vi.fn(),
    });

    sprite.emit('pointerdown', pointer(2));
    // A macOS control-click release can arrive with the primary button code.
    sprite.emit('pointerup', pointer(0));
    expect(primaryUp).not.toHaveBeenCalled();

    // The next genuine primary release is honoured.
    sprite.emit('pointerdown', pointer(0));
    sprite.emit('pointerup', pointer(0));
    expect(primaryUp).toHaveBeenCalledTimes(1);
  });

  it('positions the menu with the native client coordinates, falling back to game space', () => {
    expect(pointerScreenPosition(pointer(2, 31, 47))).toEqual({ screenX: 31, screenY: 47 });
    expect(pointerScreenPosition({ x: 12, y: 34 })).toEqual({ screenX: 12, screenY: 34 });
    expect(pointerScreenPosition({})).toBeNull();
  });
});

describe('RisingContextMenu — hand wiring (AC1/AC5)', () => {
  it('requests the menu for the live hand index and the pointer position', () => {
    const harness = makeHarness();

    harness.handSprites[1].emit('pointerdown', pointer(2, 64, 128));

    expect(harness.requests).toHaveLength(1);
    const request = harness.requests[0]!;
    expect(request.screenX).toBe(64);
    expect(request.screenY).toBe(128);
    expect(request.model.target).toMatchObject({ kind: 'hand-card', handIndex: 1 });
  });

  it('resolves the index at event time — a reorder never leaves a captured index', () => {
    const harness = makeHarness();
    const pressed = harness.handSprites[0]!;

    pressed.emit('pointerdown', pointer(2));
    expect(harness.requests[harness.requests.length - 1]?.model.target).toMatchObject({ handIndex: 0 });

    // An animated reorder moves the same sprite to the end of the row without a
    // repaint; the menu must target the card that is there **now**.
    harness.handSprites.reverse();
    pressed.emit('pointerdown', pointer(2));
    expect(harness.requests[harness.requests.length - 1]?.model.target).toMatchObject({ handIndex: 1 });
  });

  it('asks again for the newly pressed card, so the view repaints for it (AC5)', () => {
    const harness = makeHarness();

    harness.handSprites[0]!.emit('pointerdown', pointer(2, 10, 10));
    harness.handSprites[1]!.emit('pointerdown', pointer(2, 20, 20));

    expect(harness.requests.map((request) => request.model.target)).toEqual([
      expect.objectContaining({ handIndex: 0 }),
      expect.objectContaining({ handIndex: 1 }),
    ]);
    // Distinct requests, each carrying its own pointer position: the view's
    // `show` repaints the open overlay (its dismissal/re-open spec pins the
    // close half).
    expect(harness.requests[1]!.screenX).toBe(20);
  });

  it('never toggles the hand selection on a right-click', () => {
    const harness = makeHarness();
    const click = vi.spyOn(harness.controller, 'handleHandCardClick');

    harness.handSprites[0]!.emit('pointerdown', pointer(2));
    harness.handSprites[0]!.emit('pointerup', pointer(2));

    expect(click).not.toHaveBeenCalled();
  });

  it('keeps the primary click-to-select gesture working', () => {
    const harness = makeHarness();
    const click = vi
      .spyOn(harness.controller, 'handleHandCardClick')
      .mockReturnValue({ legal: true } as never);

    harness.handSprites[1]!.emit('pointerdown', pointer(0));
    harness.handSprites[1]!.emit('pointerup', pointer(0));

    expect(click).toHaveBeenCalledWith(1);
  });
});

describe('RisingContextMenu — board wiring (AC2/AC3)', () => {
  it('requests the whole-stack menu for a right-clicked player board card', () => {
    const harness = makeHarness();

    harness.boardSprites.get('player:2')!.emit('pointerdown', pointer(2, 200, 300));

    expect(harness.requests).toHaveLength(1);
    expect(harness.requests[0]).toMatchObject({
      screenX: 200,
      screenY: 300,
      model: { target: { kind: 'board-stack', side: 'player', slotIndex: 2 } },
    });
  });

  it('opens no menu for an adversary board card', () => {
    const harness = makeHarness();

    harness.boardSprites.get('adversary:3')!.emit('pointerdown', pointer(2));

    expect(harness.requests).toHaveLength(0);
    expect(harness.renderer.contextMenuForBoardCard).not.toHaveBeenCalled();
  });

  it('does not run the slot click for a right-click on an empty slot', () => {
    const harness = makeHarness();
    const surface = vi
      .spyOn(
        harness.controller as unknown as { surfaceBoardSlotClick: (slot: number) => void },
        'surfaceBoardSlotClick',
      )
      .mockImplementation(() => undefined);
    const zone = harness.zones.find((candidate) => candidate.name === 'board-slot-0');
    expect(zone).toBeDefined();

    zone!.emit('pointerdown', pointer(2));
    expect(surface).not.toHaveBeenCalled();

    // The primary click still reaches the same handler.
    zone!.emit('pointerdown', pointer(0));
    expect(surface).toHaveBeenCalledWith(0);
  });

  it('never draws on a right-click of the deck', () => {
    const harness = makeHarness();
    const draw = vi
      .spyOn(harness.controller, 'handleDrawCard')
      .mockReturnValue({ legal: true } as never);
    const zone = harness.zones.find((candidate) => candidate.name === 'draw-deck-zone');

    zone!.emit('pointerup', pointer(2));
    expect(draw).not.toHaveBeenCalled();

    zone!.emit('pointerup', pointer(0));
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it('never discards on a right-click of the discard pile', () => {
    const harness = makeHarness();
    const discard = vi
      .spyOn(harness.controller, 'handleDiscardZoneClick')
      .mockReturnValue({ legal: true } as never);
    const zone = harness.zones.find((candidate) => candidate.name === 'discard-zone');

    zone!.emit('pointerdown', pointer(2));
    expect(discard).not.toHaveBeenCalled();

    zone!.emit('pointerdown', pointer(0));
    expect(discard).toHaveBeenCalledTimes(1);
  });
});

describe('RisingContextMenu — drag start is primary-only (AC4)', () => {
  it('vetoes a hand-card pickup from a secondary press', () => {
    const harness = makeHarness();
    const config = dragConfig(harness, 'hand');
    expect(config?.canPickUp).toBeTypeOf('function');

    expect(config!.canPickUp!({ pointer: pointer(2), data: config!.data })).toBe(false);
    expect(config!.canPickUp!({ pointer: pointer(0), data: config!.data })).toBe(true);
  });

  it('vetoes a timeline-stack pickup from a secondary press', () => {
    const harness = makeHarness();
    const config = dragConfig(harness, 'board-stack');
    expect(config?.canPickUp).toBeTypeOf('function');

    expect(config!.canPickUp!({ pointer: pointer(2), data: config!.data })).toBe(false);
    expect(config!.canPickUp!({ pointer: pointer(0), data: config!.data })).toBe(true);
  });
});
