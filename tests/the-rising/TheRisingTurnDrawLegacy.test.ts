/**
 * 1916: The Rising — flag-off legacy regression suite
 * (RISE-0MXN5PBCD00464YG, parent RISE-0MXN027SG002QVJ9 AC1/AC7).
 *
 * The turn-draw flag is **on by default**, so the rest of the suite exercises
 * the new ruleset (auto-draw plus End turn button). This file explicitly locks
 * the **flag-off** branch — the pre-change manual-draw, no-button ruleset — so
 * a future change to the default, to the auto-draw trigger or to the button
 * gate cannot silently break it:
 *
 *   - AC1 — the controller's automatic draw entry point draws nothing at a
 *     turn boundary; a manual deck click (`handleDrawCard`) is still the
 *     player's only draw path;
 *   - AC2 — no End turn button is built with the flag off, and a direct
 *     `handleEndTurn()` call neither settles the turn nor mutates state;
 *   - AC3 — the old rules matrix: `end-turn` is refused in the `draw` phase
 *     while draw-and-play is on (with the existing reason), a draw still
 *     settles the turn with draw-and-play off, and `end-turn` is still refused
 *     from `idle`;
 *   - AC4 — the adversary round is unchanged: one action per round, draw-first
 *     under draw-and-play off/on as today.
 *
 * It complements, and does not replace, the flag-on specs in the state,
 * adversary, controller and button suites. The template is
 * `TheRisingDrawAndPlayLegacy.test.ts` (RISE-0MX1ULHRU006VXUJ).
 *
 * @module tests/the-rising/TheRisingTurnDrawLegacy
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

  const createActionButton = vi.fn((..._args: unknown[]) => fakeObject('button'));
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

import { GameEventEmitter } from '@core-engine/GameEventEmitter';
import { ROSTER } from '../../src/TheRisingContent';
import {
  createInitialState,
  transition,
  type RisingPhase,
  type RisingState,
} from '../../src/TheRisingState';
import { playAdversaryRound } from '../../src/TheRisingAdversary';
import { TheRisingTurnController } from '../../src/scenes/TheRisingTurnController';
import {
  RISING_END_TURN_BUTTON_NAME,
  TheRisingRenderer,
} from '../../src/scenes/TheRisingRenderer';
import {
  THE_RISING_LAYOUT,
  THE_RISING_VIEWPORT,
  createTheRisingLayout,
} from '../../src/scenes/TheRisingLayoutAdapter';
import {
  resetDrawAndPlayOverride,
  setDrawAndPlayOverride,
} from '../../src/TheRisingDrawAndPlay';
import {
  getTurnDraw,
  resetTurnDrawOverride,
  setTurnDrawOverride,
} from '../../src/TheRisingTurnDraw';
import { captureEvents } from './risingEventsHarness';

/** The front card of the draw deck (a shipped spirit figure). */
const FRONT = ROSTER.spirits[0]!;
/** The card behind it. */
const NEXT = ROSTER.spirits[1]!;

interface FakeZone {
  setInteractive: () => FakeZone;
  setRectangleDropZone: () => FakeZone;
  setName: () => FakeZone;
  on: () => FakeZone;
  destroy: () => void;
}

function makeZone(): FakeZone {
  const zone: FakeZone = {
    setInteractive: () => zone,
    setRectangleDropZone: () => zone,
    setName: () => zone,
    on: () => zone,
    destroy: () => undefined,
  };
  return zone;
}

/**
 * A player-turn state with `drawDeck` (default `[FRONT, NEXT]`), an empty hand
 * and a mobile adversary (a non-empty adversary deck keeps the end condition
 * from firing on a bare fixture).
 */
function playerTurnState(
  overrides: {
    readonly drawDeck?: readonly string[];
    readonly startingHand?: readonly string[];
    readonly phase?: RisingPhase;
  } = {},
): RisingState {
  const base = createInitialState({
    seed: 'turn-draw-legacy',
    drawDeck: overrides.drawDeck ?? [FRONT.id, NEXT.id],
    startingHand: overrides.startingHand ?? [],
    adversaryDeck: ['blackshade'],
    adversaryHand: [],
  });
  return {
    ...base,
    ...(overrides.phase !== undefined ? { phase: overrides.phase } : {}),
  };
}

/** A headless turn controller whose draw presentation is captured, not completed. */
function makeLegacyControllerHarness(initial: RisingState) {
  let current = initial;
  const pendingCompletions: Array<() => void> = [];
  const handSprite = { name: `hand-spirit-${FRONT.id}`, x: 100, y: 200 };

  const renderer = new Proxy(
    {
      setState: vi.fn(),
      refreshAll: vi.fn(),
      getLayout: () => ({
        drawDeck: { center: { x: 10, y: 20 } },
        discard: { center: { x: 0, y: 0 } },
        adversaryDeck: { center: { x: 0, y: 0 } },
        adversaryDiscard: { center: { x: 0, y: 0 } },
        hand: { center: { x: 0, y: 0 } },
        adversaryHand: { center: { x: 0, y: 0 } },
      }),
      boardSlots: () => [],
      handView: {
        setSelectionLift: vi.fn(),
        setSelected: vi.fn(),
        getBasePosition: () => ({ x: 0, y: 0 }),
        getSprites: () => [],
      },
      adversaryHandView: {
        getBasePosition: () => ({ x: 0, y: 0 }),
        getSprites: () => [],
      },
      adversaryFacesHidden: true,
      findSpiritSprite: vi.fn(() => handSprite),
      createDiscardFlightGhost: () => undefined,
      showSpiritCardBack: vi.fn(),
      showSpiritFace: vi.fn(),
    },
    {
      get(target, prop, receiver) {
        if (prop in target) {
          return Reflect.get(target, prop, receiver);
        }
        return vi.fn();
      },
    },
  );

  const animator = new Proxy(
    {
      reducedMotion: true,
      rejectPlacement: vi.fn(),
      dealFromMarket: (args: { onComplete?: () => void; onReveal?: () => void }) => {
        if (args.onReveal) args.onReveal();
        if (args.onComplete) pendingCompletions.push(args.onComplete);
      },
    },
    {
      get(target, prop, receiver) {
        if (prop in target) {
          return Reflect.get(target, prop, receiver);
        }
        return vi.fn();
      },
    },
  );

  const scene = {
    time: { delayedCall: vi.fn() },
    tweens: { add: vi.fn() },
    add: { zone: () => makeZone() },
  } as never;

  const emitter = new GameEventEmitter();
  const capture = captureEvents(emitter);

  const controller = new TheRisingTurnController({
    scene,
    renderer: renderer as never,
    animator: animator as never,
    getState: () => current,
    setState: (next) => {
      current = next;
    },
    gameEvents: emitter,
  });

  return {
    controller,
    animator,
    capture,
    pendingCompletions,
    /** Fire every captured deal completion (the presentation's settle). */
    completeDraws: (): void => {
      for (const completion of pendingCompletions.splice(0)) completion();
    },
    get current(): RisingState {
      return current;
    },
  };
}

/** Build a fake Phaser scene with a HUD container and display-object factory. */
function makeRendererScene() {
  const hudContainer = mocks.fakeObject('container') as Record<string, unknown> & {
    list: unknown[];
  };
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
function makeLegacyRenderer() {
  const { scene, hudContainer } = makeRendererScene();
  const layout = createTheRisingLayout(THE_RISING_LAYOUT, THE_RISING_VIEWPORT);
  const state = createInitialState({
    seed: 'turn-draw-legacy-renderer',
    drawDeck: [],
    startingHand: [],
    adversaryDeck: [],
    adversaryHand: [],
  });
  const renderer = new TheRisingRenderer(scene as never, state, layout, null);
  return { scene, hudContainer, layout, renderer };
}

/**
 * A controlled adventure-session fixture: a fixed adversary deck order and no
 * player cards, so the adversary policy is the only moving part.
 */
function adversarySession(
  adversaryDeck: readonly string[],
  overrides: Partial<RisingState> & { adversaryHand?: readonly string[] } = {},
): RisingState {
  const { adversaryHand, ...stateOverrides } = overrides;
  return {
    ...createInitialState({
      seed: 'turn-draw-legacy-adversary',
      drawDeck: [],
      startingHand: [],
      adversaryDeck,
      ...(adversaryHand !== undefined ? { adversaryHand } : {}),
    }),
    ...stateOverrides,
  };
}

/** A `draw`-phase state with one spirit in hand. */
function drawPhaseState(): RisingState {
  return {
    ...createInitialState({
      drawDeck: [],
      startingHand: [FRONT.id],
      adversaryDeck: ['blackshade'],
    }),
    phase: 'draw',
  };
}

describe('The Rising — flag-off legacy turn-draw regression (RISE-0MXN5PBCD00464YG)', () => {
  beforeEach(() => {
    // The legacy build: manual draw only, draw-and-play off (the pre-change
    // ruleset this suite protects). Specs that need draw-and-play on re-enable
    // it explicitly.
    setTurnDrawOverride(false);
    setDrawAndPlayOverride(false);
  });

  afterEach(() => {
    resetTurnDrawOverride();
    resetDrawAndPlayOverride();
  });

  it('resolves the turn-draw flag off', () => {
    expect(getTurnDraw()).toBe(false);
  });

  // ── AC1 — manual draw is the only player draw ───────────────────────────

  describe('AC1 — manual draw stays the only player draw', () => {
    it('the automatic draw entry point draws nothing at a turn boundary', () => {
      const harness = makeLegacyControllerHarness(playerTurnState());
      const before = harness.current;

      expect(harness.controller.autoDrawForTurn().legal).toBe(true);
      expect(harness.current).toBe(before);
      expect(harness.capture.ofName('draw')).toHaveLength(0);
      expect(harness.pendingCompletions).toHaveLength(0);
      expect(harness.animator.rejectPlacement).not.toHaveBeenCalled();
    });

    it('the automatic draw entry point is still inert with draw-and-play on', () => {
      setDrawAndPlayOverride(true);
      const harness = makeLegacyControllerHarness(playerTurnState());
      const before = harness.current;

      expect(harness.controller.autoDrawForTurn().legal).toBe(true);
      expect(harness.current).toBe(before);
      expect(harness.capture.ofName('draw')).toHaveLength(0);
    });

    it('a deck click still draws under the flag off', () => {
      const harness = makeLegacyControllerHarness(playerTurnState());

      expect(harness.controller.handleDrawCard().legal).toBe(true);
      harness.completeDraws();
      expect(harness.current.hand).toEqual([FRONT.id]);
      expect(harness.current.drawDeck).toEqual([NEXT.id]);
      expect(harness.capture.ofName('draw')).toHaveLength(1);
    });
  });

  // ── AC2 — no End turn button ────────────────────────────────────────────

  describe('AC2 — no End turn button and no direct pass', () => {
    it('the renderer builds no End turn button with the flag off', () => {
      const { renderer, hudContainer } = makeLegacyRenderer();

      expect(renderer.getEndTurnButton()).toBeNull();
      expect(mocks.createActionButton).not.toHaveBeenCalled();
      expect(
        hudContainer.list.some(
          (child) => (child as { name?: string }).name === RISING_END_TURN_BUTTON_NAME,
        ),
      ).toBe(false);
    });

    it('the button gate stays closed even on an otherwise eligible player turn', () => {
      const harness = makeLegacyControllerHarness(playerTurnState());

      expect(harness.controller.isEndTurnEnabled).toBe(false);
    });

    it('a direct handleEndTurn call is refused and neither settles nor mutates state', () => {
      const harness = makeLegacyControllerHarness(playerTurnState());
      const before = harness.current;

      const result = harness.controller.handleEndTurn();

      expect(result.legal).toBe(false);
      if (!result.legal) {
        expect(result.reason).toMatch(/not available/i);
      }
      expect(harness.current).toBe(before);
      expect(harness.current.turn).toBe(before.turn);
      expect(harness.current.phase).toBe('idle');
      expect(harness.animator.rejectPlacement).not.toHaveBeenCalled();
    });
  });

  // ── AC3 — the old rules matrix ──────────────────────────────────────────

  describe('AC3 — the old rules matrix', () => {
    it('refuses end-turn in the draw phase while draw-and-play is on, with the existing reason', () => {
      setDrawAndPlayOverride(true);
      const state = drawPhaseState();

      const ended = transition(state, { type: 'end-turn' });

      expect(ended.result.legal).toBe(false);
      if (!ended.result.legal) {
        expect(ended.result.reason).toBe(
          'A draw must be followed by a play or a discard while draw-and-play is enabled.',
        );
      }
      expect(ended.state).toBe(state);
    });

    it('a draw still settles the turn when draw-and-play is off', () => {
      const state = playerTurnState();
      const drawn = transition(state, { type: 'draw' });

      expect(drawn.result.legal).toBe(true);
      expect(drawn.state.phase).toBe('draw');

      const ended = transition(drawn.state, { type: 'end-turn' });

      expect(ended.result.legal).toBe(true);
      expect(ended.state.phase).toBe('idle');
      expect(ended.state.turn).toBe(state.turn + 1);
    });

    it('still refuses end-turn from idle', () => {
      const state = playerTurnState();

      const ended = transition(state, { type: 'end-turn' });

      expect(ended.result.legal).toBe(false);
      if (!ended.result.legal) {
        expect(ended.result.reason).toBe('Cannot end a turn while in phase "idle".');
      }
      expect(ended.state).toBe(state);
    });
  });

  // ── AC4 — the adversary round is unchanged ──────────────────────────────

  describe('AC4 — the adversary round is unchanged', () => {
    it('one action per round, draw-first when a draw is legal (draw-and-play off)', () => {
      const state = adversarySession(['a-card', 'c-card', 'd-card'], {
        adversaryHand: ['a-card'],
      });

      const round = playAdversaryRound(state);

      expect(round.result.legal).toBe(true);
      expect(round.decision).toBe('draw');
      expect(round.draw).not.toBeNull();
      expect(round.draw?.drawn).toBe('c-card');
      expect(round.play.adversaryId).toBeNull();
    });

    it('draws first then takes its action in the same turn (draw-and-play on)', () => {
      setDrawAndPlayOverride(true);
      const state = adversarySession(['a-card', 'c-card', 'd-card'], {
        adversaryHand: ['a-card'],
      });

      const round = playAdversaryRound(state);

      expect(round.result.legal).toBe(true);
      expect(round.draw?.drawn).toBe('c-card');
      // A draw is never a standalone turn under draw-and-play.
      expect(round.decision).not.toBe('draw');
      expect(['place', 'moment', 'retire', 'discard']).toContain(round.decision);
      expect(round.state.phase).not.toBe('draw');
      expect(transition(round.state, { type: 'end-turn' }).result.legal).toBe(true);
    });

    it('acts without drawing when the hand is at the cap (draw-and-play on)', () => {
      setDrawAndPlayOverride(true);
      const state = adversarySession(['extra-card'], {
        adversaryHand: ['strongbow', 'henry-ii', 'a2', 'a3', 'a4'],
      });

      const round = playAdversaryRound(state);

      expect(round.result.legal).toBe(true);
      expect(round.draw).toBeNull();
      expect(round.decision).not.toBe('draw');
    });
  });
});
