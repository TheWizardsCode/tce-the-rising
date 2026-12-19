/**
 * 1916: The Rising — the HUD **End turn** button
 * (RISE-0MXN5P81T0097O33, parent RISE-0MXN027SG002QVJ9 AC4/AC5/A6).
 *
 * The turn-draw flag exposes the visible half of the pass affordance: a HUD
 * button named `rising-end-turn-button`, created with the shared
 * `createActionButton` helper, positioned from `layout.turnBar.center`, parented
 * to the scene's HUD container, and absent entirely when the flag is off. A
 * press dispatches through the scene's controller wiring — exactly once — and a
 * disabled button is dimmed and non-interactive so a press changes nothing.
 *
 * The gate itself is pinned as a pure predicate over the state phase, UI phase,
 * game-over flag and the three presentation flags plus the resolution sequence,
 * so every refusal dimension is covered without constructing a live Phaser
 * scene. The renderer is constructed against a lightweight fake scene whose
 * Phaser-free (`@ui`) primitives are inert doubles; the button helper is a spy
 * that records its call and returns a stand-in container, letting the test
 * observe the helper contract and the renderer's enabled/disabled treatment.
 *
 * @module tests/the-rising/TheRisingTurnDrawButton.test
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ── Hoisted test doubles (available to the vi.mock factories below) ─────────

const mocks = vi.hoisted(() => {
  /** A chainable stand-in for a Phaser display object. */
  function fakeObject(kind: string) {
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    const object: Record<string, unknown> = {
      kind,
      name: '',
      x: 0,
      y: 0,
      alpha: 1,
      depth: 0,
      text: '',
      width: 0,
      height: 0,
      list: [] as unknown[],
      active: true,
      visible: true,
      input: { enabled: true },
      node: { setAttribute: vi.fn() },
      setDepth(value: number) {
        this.depth = value;
        return this;
      },
      setName(value: string) {
        this.name = value;
        return this;
      },
      setOrigin() {
        return this;
      },
      setText(value: string) {
        this.text = value;
        return this;
      },
      setStrokeStyle() {
        return this;
      },
      setDisplaySize() {
        return this;
      },
      setVisible(value: boolean) {
        this.visible = value;
        return this;
      },
      setAlpha(value: number) {
        this.alpha = value;
        return this;
      },
      setPosition(x: number, y: number) {
        this.x = x;
        this.y = y;
        return this;
      },
      setRotation() {
        return this;
      },
      setScale() {
        return this;
      },
      setInteractive() {
        (this.input as { enabled: boolean }).enabled = true;
        return this;
      },
      disableInteractive() {
        (this.input as { enabled: boolean }).enabled = false;
        return this;
      },
      on(event: string, handler: (...args: unknown[]) => unknown) {
        handlers.set(event, handler);
        return this;
      },
      once() {
        return this;
      },
      off() {
        return this;
      },
      emit(event: string, ...args: unknown[]) {
        return handlers.get(event)?.(...args);
      },
      setData() {
        return this;
      },
      getByName(name: string) {
        return (this.list as Array<{ name?: string }>).find((child) => child.name === name) ?? null;
      },
      add(child: unknown) {
        (this.list as unknown[]).push(child);
        return this;
      },
      remove() {
        return this;
      },
      destroy: vi.fn(),
      getWorldTransformMatrix: vi.fn(),
    };
    return object;
  }

  const createActionButton = vi.fn();
  const attachHudTooltipZone = vi.fn();

  return { fakeObject, createActionButton, attachHudTooltipZone };
});

vi.mock('phaser', () => {
  class TransformMatrix {}
  class Vector2 {
    x = 0;
    y = 0;
    set(x = 0, y = 0) {
      this.x = x;
      this.y = y;
      return this;
    }
  }
  function Rectangle(
    this: { x: number; y: number; width: number; height: number },
    x = 0,
    y = 0,
    width = 0,
    height = 0,
  ) {
    this.x = x;
    this.y = y;
    this.width = width;
    this.height = height;
  }
  (Rectangle as unknown as { Contains: () => boolean }).Contains = () => false;
  return {
    default: {
      Geom: { Rectangle },
      GameObjects: { Components: { TransformMatrix } },
      Math: { Vector2 },
    },
  };
});

vi.mock('@ui', () => {
  class HandView {
    setCards() {}
    getSprites() {
      return [];
    }
    on() {
      return this;
    }
    off() {
      return this;
    }
    destroy() {}
  }
  class PileView {
    private readonly sprite = {
      setDisplaySize: vi.fn().mockReturnThis(),
      setTexture: vi.fn().mockReturnThis(),
      setAlpha: vi.fn().mockReturnThis(),
    };
    private readonly countText = { setText: vi.fn().mockReturnThis() };
    setPile() {}
    update() {}
    getSprite() {
      return this.sprite;
    }
    getCountText() {
      return this.countText;
    }
    destroy() {}
  }
  return {
    FONT_FAMILY: 'mock-font',
    HandView,
    PileView,
    createDragDropManager: vi.fn(() => ({
      registerDraggable: vi.fn(),
      registerDropZone: vi.fn(),
      unregisterDraggable: vi.fn(),
      unregisterDropZone: vi.fn(),
      destroy: vi.fn(),
    })),
    createActionButton: (...args: unknown[]) => mocks.createActionButton(...args),
    attachHudTooltipZone: (...args: unknown[]) => mocks.attachHudTooltipZone(...args),
  };
});

import { createInitialState } from '../../src/TheRisingState';
import {
  THE_RISING_LAYOUT,
  THE_RISING_VIEWPORT,
  createTheRisingLayout,
} from '../../src/scenes/TheRisingLayoutAdapter';
import {
  RISING_END_TURN_BUTTON_NAME,
  TheRisingRenderer,
} from '../../src/scenes/TheRisingRenderer';
import {
  createEndTurnPressHandler,
  isEndTurnGateOpen,
  type EndTurnGateInput,
} from '../../src/scenes/TheRisingTurnController';
import {
  resetTurnDrawOverride,
  setTurnDrawOverride,
} from '../../src/TheRisingTurnDraw';

const VIEWPORT = THE_RISING_VIEWPORT;

interface FakeSceneOptions {
  readonly hudContainer?: Record<string, unknown>;
}

/** Build a fake Phaser scene with a HUD container and display-object factory. */
function makeScene(options: FakeSceneOptions = {}) {
  const hudContainer = (options.hudContainer ?? mocks.fakeObject('container')) as Record<
    string,
    unknown
  > & { list: unknown[] };
  const scene = {
    textures: { exists: vi.fn(() => true) },
    hudContainer,
    add: {
      container: vi.fn(() => mocks.fakeObject('container')),
      rectangle: vi.fn(() => mocks.fakeObject('rectangle')),
      text: vi.fn((_x: number, _y: number, text: string) => {
        const object = mocks.fakeObject('text');
        object.text = text;
        return object;
      }),
      image: vi.fn(() => mocks.fakeObject('image')),
      graphics: vi.fn(() => mocks.fakeObject('graphics')),
      existing: vi.fn(),
      zone: vi.fn(() => mocks.fakeObject('zone')),
    },
    tweens: { add: vi.fn() },
    input: {
      on: vi.fn(),
      off: vi.fn(),
      keyboard: { on: vi.fn(), off: vi.fn() },
    },
    events: { on: vi.fn(), off: vi.fn(), once: vi.fn() },
  };
  return { scene, hudContainer };
}

/** Construct the real renderer against the fake scene with an empty board. */
function makeRenderer() {
  const { scene, hudContainer } = makeScene();
  const layout = createTheRisingLayout(THE_RISING_LAYOUT, VIEWPORT);
  const state = createInitialState({
    seed: 'end-turn-button',
    drawDeck: [],
    startingHand: [],
    adversaryDeck: [],
    adversaryHand: [],
  });
  const renderer = new TheRisingRenderer(
    scene as never,
    state,
    layout,
    null,
  );
  return { scene, hudContainer, layout, renderer };
}

beforeEach(() => {
  setTurnDrawOverride(true);
  mocks.createActionButton.mockReset();
  mocks.attachHudTooltipZone.mockReset();
  mocks.createActionButton.mockImplementation(
    (
      _scene: unknown,
      x: number,
      y: number,
      width: number,
      text: string,
      callback: () => void,
      options: { height?: number } = {},
    ) => {
      const height = options.height ?? 32;
      const bg = mocks.fakeObject('rectangle') as Record<string, unknown> & {
        on: (event: string, handler: () => void) => void;
      };
      const label = mocks.fakeObject('text');
      label.text = text;
      const container = mocks.fakeObject('container');
      container.x = x + width / 2;
      container.y = y + height / 2;
      container.list = [bg, label];
      bg.on('pointerdown', callback);
      return container;
    },
  );
});

afterEach(() => {
  resetTurnDrawOverride();
  vi.clearAllMocks();
});

describe('The Rising — End turn button creation (AC1/AC2/AC4)', () => {
  it('creates the button between the timeline and the hand at layout.turnBar.center with the shared helper when the flag is on', () => {
    const { renderer, hudContainer, layout, scene } = makeRenderer();

    const button = renderer.getEndTurnButton() as Record<string, unknown> | null;
    expect(button).toBeTruthy();
    expect(button!.name).toBe(RISING_END_TURN_BUTTON_NAME);

    // Parented to the scene's HUD container and centred on the layout anchor.
    expect(hudContainer.list).toContain(button);
    const anchor = layout.turnBar.center;
    expect(button!.x).toBeCloseTo(anchor.x, 5);
    expect(button!.y).toBeCloseTo(anchor.y, 5);

    // Built through the shared createActionButton helper, not a private copy.
    expect(mocks.createActionButton).toHaveBeenCalledTimes(1);
    const [, left, top, width, label, , options] = mocks.createActionButton.mock.calls[0] as [
      unknown,
      number,
      number,
      number,
      string,
      () => void,
      { height?: number },
    ];
    expect(label).toBe('End turn');
    expect(left + width / 2).toBeCloseTo(anchor.x, 5);
    expect(top + (options?.height ?? 32) / 2).toBeCloseTo(anchor.y, 5);

    // Accessible name + tooltip are attached to the button background.
    expect(mocks.attachHudTooltipZone).toHaveBeenCalledWith(
      scene,
      expect.anything(),
      'End turn',
      expect.any(Function),
      expect.objectContaining({ tapToggle: false, alreadyInteractive: true }),
    );
    const tooltip = (
      mocks.attachHudTooltipZone.mock.calls[0] as unknown[]
    )[3] as () => string;
    expect(tooltip()).toMatch(/end the current turn/i);
  });

  it('creates no button at all with the flag off (asserted by absence by name)', () => {
    setTurnDrawOverride(false);
    const { renderer, hudContainer } = makeRenderer();

    expect(renderer.getEndTurnButton()).toBeNull();
    expect(mocks.createActionButton).not.toHaveBeenCalled();
    expect(
      hudContainer.list.some(
        (child) => (child as { name?: string }).name === RISING_END_TURN_BUTTON_NAME,
      ),
    ).toBe(false);
  });
});

describe('The Rising — End turn button enabled state (AC3)', () => {
  it('starts disabled and dims / enables interactivity as the gate opens and closes', () => {
    const { renderer } = makeRenderer();
    const button = renderer.getEndTurnButton() as unknown as Record<string, unknown> & {
      list: Array<Record<string, unknown>>;
    };
    const background = button.list[0] as Record<string, unknown> & {
      input: { enabled: boolean };
    };

    // A fresh session is not yet settled, so the button is dimmed and inert.
    expect(button.alpha).toBe(0.5);
    expect(background.input.enabled).toBe(false);

    renderer.setEndTurnEnabled(true);
    expect(button.alpha).toBe(1);
    expect(background.input.enabled).toBe(true);

    renderer.setEndTurnEnabled(false);
    expect(button.alpha).toBe(0.5);
    expect(background.input.enabled).toBe(false);
  });

  const BASE_GATE: EndTurnGateInput = {
    phase: 'idle',
    gameOver: false,
    uiPhase: 'idle',
    resolutionSequenceActive: false,
    drawPresentationActive: false,
    discardPresentationActive: false,
    retirePresentationActive: false,
  };

  it('enables only in the player phases idle and draw', () => {
    expect(isEndTurnGateOpen(BASE_GATE)).toBe(true);
    expect(isEndTurnGateOpen({ ...BASE_GATE, phase: 'draw' })).toBe(true);
    for (const phase of ['place', 'discard', 'game-over'] as const) {
      expect(isEndTurnGateOpen({ ...BASE_GATE, phase })).toBe(false);
    }
  });

  it('disables on game over, a non-idle UI phase and every presentation or resolution gate', () => {
    expect(isEndTurnGateOpen({ ...BASE_GATE, gameOver: true })).toBe(false);
    expect(isEndTurnGateOpen({ ...BASE_GATE, uiPhase: 'placing' })).toBe(false);
    expect(isEndTurnGateOpen({ ...BASE_GATE, resolutionSequenceActive: true })).toBe(false);
    expect(isEndTurnGateOpen({ ...BASE_GATE, drawPresentationActive: true })).toBe(false);
    expect(isEndTurnGateOpen({ ...BASE_GATE, discardPresentationActive: true })).toBe(false);
    expect(isEndTurnGateOpen({ ...BASE_GATE, retirePresentationActive: true })).toBe(false);
  });
});

describe('The Rising — End turn press dispatch (AC5)', () => {
  it('invokes the controller handleEndTurn exactly once per enabled press and refreshes', () => {
    const { renderer } = makeRenderer();
    const button = renderer.getEndTurnButton() as unknown as Record<string, unknown> & {
      list: Array<Record<string, unknown>>;
    };
    const background = button.list[0] as Record<string, unknown> & {
      emit: (event: string, ...args: unknown[]) => unknown;
    };
    const controller = { handleEndTurn: vi.fn() };
    const refresh = vi.fn();

    renderer.setEndTurnPressHandler(
      createEndTurnPressHandler(controller, refresh),
    );
    renderer.setEndTurnEnabled(true);

    background.emit('pointerdown');
    expect(controller.handleEndTurn).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);

    // A press while disabled is a no-op: nothing dispatches or refreshes.
    controller.handleEndTurn.mockClear();
    refresh.mockClear();
    renderer.setEndTurnEnabled(false);
    background.emit('pointerdown');
    expect(controller.handleEndTurn).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });
});
