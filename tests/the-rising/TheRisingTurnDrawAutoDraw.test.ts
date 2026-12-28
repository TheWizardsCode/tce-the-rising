/**
 * 1916: The Rising — the controller's automatic turn-start draw
 * (RISE-0MXN5P4SS004IK3H, parent RISE-0MXN027SG002QVJ9 AC2/AC3/A3/A4).
 *
 * Under `VITE_RISING_TURN_DRAW` a player's turn opens already holding the new
 * card: the public {@link TheRisingTurnController.autoDrawForTurn} entry point
 * draws the front deck card through the **existing** draw rules and deal
 * presentation, exactly once per turn, and is a silent no-op at every guard
 * boundary (flag off, mid-presentation, mid-resolution, non-idle UI, game over,
 * a turn already in progress, the hand cap, an empty deck).
 *
 * The file locks:
 *   - AC1 — the public entry point reuses `canDraw`/`drawCard` and the deal
 *     presentation (`animateDeal` + the recorded/emitted `draw` event);
 *   - AC2 — the guard matrix: every boundary is a silent legal no-op with no
 *     toast and no state change;
 *   - AC3 — exactly once per turn (turn-keyed idempotence);
 *   - AC4 — the same draw and presentation as a manual draw, parked in the
 *     `draw` phase under the turn-draw flag (rules slice AC5);
 *   - AC5/AC6 — the four-way `TURN_DRAW` x `DRAW_AND_PLAY` flag matrix;
 *   - AC7 — the manual deck click is superseded once the turn has drawn.
 *
 * The harness is the headless controller idiom of the other controller suites:
 * a `Proxy` renderer/animator with the surfaces the draw path touches declared
 * explicitly, and the draw presentation captured (not completed) so a spec can
 * fire the settle itself.
 *
 * @module tests/the-rising/TheRisingTurnDrawAutoDraw.test
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The controller imports Phaser and the shared `@ui` primitives, which cannot
// load in the Node unit project. Mock them exactly as the existing controller
// suites do: the rules, the emitter and the event log stay real.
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

import { GameEventEmitter } from '@core-engine/GameEventEmitter';
import {
  HAND_CAP,
  createInitialState,
  transition,
  type RisingPhase,
  type RisingState,
} from '../../src/TheRisingState';
import { MOMENT_CARDS, ROSTER } from '../../src/TheRisingContent';
import { TheRisingTurnController } from '../../src/scenes/TheRisingTurnController';
import {
  resetDrawAndPlayOverride,
  setDrawAndPlayOverride,
} from '../../src/TheRisingDrawAndPlay';
import {
  resetTurnDrawOverride,
  setTurnDrawOverride,
} from '../../src/TheRisingTurnDraw';
import { captureEvents } from './risingEventsHarness';

/** The front card of the deck (a shipped spirit figure). */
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
    readonly turn?: number;
  } = {},
): RisingState {
  const base = createInitialState({
    seed: 'turn-draw-auto',
    drawDeck: overrides.drawDeck ?? [FRONT.id, NEXT.id],
    startingHand: overrides.startingHand ?? [],
    adversaryDeck: ['blackshade'],
    adversaryHand: [],
  });
  return {
    ...base,
    ...(overrides.phase !== undefined ? { phase: overrides.phase } : {}),
    ...(overrides.turn !== undefined ? { turn: overrides.turn } : {}),
  };
}

/** A state whose hand is already at the `HAND_CAP`-card cap. */
function atCapState(): RisingState {
  const capHand = ROSTER.spirits.slice(0, HAND_CAP).map((spirit) => spirit.id);
  return playerTurnState({
    // An explicit starting hand is consumed from the deck front, so the
    // remaining deck opens with FRONT.
    drawDeck: [...capHand, FRONT.id, NEXT.id],
    startingHand: capHand,
  });
}

/** A headless turn controller whose draw presentation is captured, not completed. */
function makeAutoDrawHarness(initial: RisingState) {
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
    renderer,
    animator,
    capture,
    handSprite,
    pendingCompletions,
    /** Fire every captured deal completion (the presentation's settle). */
    completeDraws: (): void => {
      for (const completion of pendingCompletions.splice(0)) completion();
    },
    /** Replace the state the controller reads, without a repaint. */
    setCurrent: (next: RisingState): void => {
      current = next;
    },
    get current(): RisingState {
      return current;
    },
  };
}

beforeEach(() => {
  setTurnDrawOverride(true);
  setDrawAndPlayOverride(true);
});

afterEach(() => {
  resetTurnDrawOverride();
  resetDrawAndPlayOverride();
});

// ── AC1 / AC4 / AC8 — the automatic draw and its presentation ───────────────
describe('the turn-start automatic draw (AC1/AC4/AC8)', () => {
  it('moves the front deck card into the hand through the draw presentation', () => {
    const harness = makeAutoDrawHarness(playerTurnState());

    const result = harness.controller.autoDrawForTurn();

    expect(result.legal).toBe(true);
    // The hand grew by exactly the front card and the deck shrank by one.
    expect(harness.current.hand).toEqual([FRONT.id]);
    expect(harness.current.drawDeck).toEqual([NEXT.id]);
    // It reuses the existing deal presentation.
    expect(harness.pendingCompletions).toHaveLength(1);
    expect(harness.renderer.showSpiritFace).toHaveBeenCalledWith(
      harness.handSprite,
      FRONT.id,
    );
    // One `draw` event through the record-and-emit path.
    expect(harness.capture.ofName('draw')).toHaveLength(1);
    // No rejection toast at a legal automatic draw.
    expect(harness.animator.rejectPlacement).not.toHaveBeenCalled();
  });

  it('records the same `draw` event fields as a manual draw', () => {
    const autoHarness = makeAutoDrawHarness(playerTurnState());
    autoHarness.controller.autoDrawForTurn();

    const manualHarness = makeAutoDrawHarness(playerTurnState());
    expect(manualHarness.controller.handleDrawCard().legal).toBe(true);

    expect(autoHarness.capture.ofName('draw')).toEqual(
      manualHarness.capture.ofName('draw'),
    );
    expect(autoHarness.capture.ofName('draw')).toEqual([
      {
        turn: 0,
        side: 'player',
        spiritId: FRONT.id,
        spiritName: FRONT.name,
        memoryCost: 0,
        handSize: 1,
        deckIndex: 0,
      },
    ]);
    expect(autoHarness.current.hand).toEqual(manualHarness.current.hand);
    expect(autoHarness.current.drawDeck).toEqual(manualHarness.current.drawDeck);
  });

  it('parks the drawn turn in the `draw` phase and leaves the round for the player to act or pass', () => {
    const harness = makeAutoDrawHarness(playerTurnState());

    expect(harness.controller.autoDrawForTurn().legal).toBe(true);
    expect(harness.current.phase).toBe('draw');

    harness.completeDraws();
    // The presentation settled but the turn is still open for a play or pass.
    expect(harness.current.phase).toBe('draw');
    expect(harness.current.turn).toBe(0);
    expect(harness.current.hand).toEqual([FRONT.id]);
    expect(harness.capture.ofName('draw')).toHaveLength(1);
  });

  it('draws a moment at the deck front the same way (the deck holds both kinds)', () => {
    const moment = MOMENT_CARDS.find((card) => card.side === 'spirit')!;
    const harness = makeAutoDrawHarness(
      playerTurnState({ drawDeck: [moment.id, FRONT.id] }),
    );

    expect(harness.controller.autoDrawForTurn().legal).toBe(true);
    expect(harness.current.hand).toEqual([moment.id]);
    expect(harness.current.drawDeck).toEqual([FRONT.id]);
    expect(harness.capture.ofName('draw')).toEqual([
      {
        turn: 0,
        side: 'player',
        spiritId: moment.id,
        spiritName: moment.title,
        memoryCost: 0,
        handSize: 1,
        deckIndex: 0,
      },
    ]);
  });
});

// ── AC3 — exactly once per turn ─────────────────────────────────────────────
describe('exactly once per turn (AC3)', () => {
  it('draws nothing on a repeated call, even after the presentation settles', () => {
    const harness = makeAutoDrawHarness(playerTurnState());

    expect(harness.controller.autoDrawForTurn().legal).toBe(true);
    harness.completeDraws();

    const second = harness.controller.autoDrawForTurn();
    const third = harness.controller.autoDrawForTurn();

    expect(second.legal).toBe(true);
    expect(third.legal).toBe(true);
    expect(harness.current.hand).toEqual([FRONT.id]);
    expect(harness.current.drawDeck).toEqual([NEXT.id]);
    expect(harness.capture.ofName('draw')).toHaveLength(1);
    expect(harness.animator.rejectPlacement).not.toHaveBeenCalled();
  });

  it('ignores two turn-boundary callbacks in the same frame while the presentation is in flight', () => {
    const harness = makeAutoDrawHarness(playerTurnState());

    expect(harness.controller.autoDrawForTurn().legal).toBe(true);
    // A second boundary callback in the same frame, before the deal lands.
    expect(harness.controller.autoDrawForTurn().legal).toBe(true);

    expect(harness.pendingCompletions).toHaveLength(1);
    expect(harness.current.hand).toEqual([FRONT.id]);
    expect(harness.capture.ofName('draw')).toHaveLength(1);
  });

  it('draws again for the next player turn after an adversary round, never during it', () => {
    const harness = makeAutoDrawHarness(playerTurnState());
    expect(harness.controller.autoDrawForTurn().legal).toBe(true);
    harness.completeDraws();
    expect(harness.capture.ofName('draw')).toHaveLength(1);

    // The player's turn settles and the adversary round plays: whatever phase
    // the adversary leaves (`place` here), a boundary callback draws nothing.
    const afterPlayerSettle = transition(harness.current, { type: 'end-turn' }).state;
    harness.setCurrent({ ...afterPlayerSettle, phase: 'place' });
    expect(harness.controller.autoDrawForTurn().legal).toBe(true);
    expect(harness.current.hand).toEqual([FRONT.id]);
    expect(harness.capture.ofName('draw')).toHaveLength(1);

    // The adversary round settles and the next player turn opens: one draw.
    harness.setCurrent({
      ...afterPlayerSettle,
      turn: afterPlayerSettle.turn + 1,
      phase: 'idle',
    });
    expect(harness.controller.autoDrawForTurn().legal).toBe(true);
    expect(harness.current.hand).toEqual([FRONT.id, NEXT.id]);
    expect(harness.current.drawDeck).toEqual([]);
    expect(harness.capture.ofName('draw')).toHaveLength(2);

    // …and a repeat call in that second turn still draws nothing.
    harness.completeDraws();
    expect(harness.controller.autoDrawForTurn().legal).toBe(true);
    expect(harness.current.hand).toEqual([FRONT.id, NEXT.id]);
    expect(harness.capture.ofName('draw')).toHaveLength(2);
  });
});

// ── AC2 — the guard matrix (silent no-ops) ──────────────────────────────────
describe('the guard matrix is a silent legal no-op (AC2)', () => {
  /** Assert the entry point was a silent legal no-op leaving the state untouched. */
  function expectSilentNoOp(
    harness: ReturnType<typeof makeAutoDrawHarness>,
    before: RisingState,
  ): void {
    const result = harness.controller.autoDrawForTurn();
    expect(result.legal).toBe(true);
    expect(harness.animator.rejectPlacement).not.toHaveBeenCalled();
    expect(harness.capture.ofName('draw')).toHaveLength(0);
    expect(harness.pendingCompletions).toHaveLength(0);
    expect(harness.current).toEqual(before);
  }

  it('does nothing with the flag off', () => {
    setTurnDrawOverride(false);
    const harness = makeAutoDrawHarness(playerTurnState());
    const before = harness.current;
    expectSilentNoOp(harness, before);
    expect(harness.controller.autoDrawForTurn().legal).toBe(true);
  });

  it('does nothing while an end-of-round resolution sequence is playing', () => {
    const harness = makeAutoDrawHarness(playerTurnState());
    (harness.controller as unknown as { resolutionSequenceActive: boolean })
      .resolutionSequenceActive = true;
    const before = harness.current;
    expectSilentNoOp(harness, before);
  });

  it('does nothing while a draw presentation is active', () => {
    const harness = makeAutoDrawHarness(playerTurnState());
    // A manual draw leaves a presentation in flight without touching the turn.
    expect(harness.controller.handleDrawCard().legal).toBe(true);
    const before = harness.current;
    const result = harness.controller.autoDrawForTurn();
    expect(result.legal).toBe(true);
    expect(harness.animator.rejectPlacement).not.toHaveBeenCalled();
    expect(harness.capture.ofName('draw')).toHaveLength(1);
    expect(harness.current).toEqual(before);
  });

  it('does nothing unless the UI is idle', () => {
    const harness = makeAutoDrawHarness(playerTurnState());
    harness.controller.uiPhase = 'placing';
    const before = harness.current;
    expectSilentNoOp(harness, before);
  });

  it('does nothing when the game is over', () => {
    const harness = makeAutoDrawHarness(
      playerTurnState({ phase: 'game-over' }),
    );
    const before = harness.current;
    expectSilentNoOp(harness, before);
  });

  it('does nothing when a turn is already in progress (any non-idle phase)', () => {
    for (const phase of ['draw', 'place', 'discard'] as const) {
      const harness = makeAutoDrawHarness(playerTurnState({ phase }));
      const before = harness.current;
      expectSilentNoOp(harness, before);
    }
  });

  it('does nothing silently at the hand cap', () => {
    const harness = makeAutoDrawHarness(atCapState());
    expect(harness.current.hand).toHaveLength(HAND_CAP);
    const before = harness.current;
    expectSilentNoOp(harness, before);
    // The deck is untouched: the turn simply opens without a draw.
    expect(harness.current.drawDeck).toEqual([FRONT.id, NEXT.id]);
  });

  it('does nothing silently with an empty deck', () => {
    const harness = makeAutoDrawHarness(playerTurnState({ drawDeck: [] }));
    const before = harness.current;
    expectSilentNoOp(harness, before);
  });
});

// ── AC5/AC6 — the four-way flag matrix ──────────────────────────────────────
describe('the four-way TURN_DRAW x DRAW_AND_PLAY matrix (AC5/AC6)', () => {
  it('turn-draw off + draw-and-play on: the entry point is inert, the manual click still draws', () => {
    setTurnDrawOverride(false);
    setDrawAndPlayOverride(true);
    const harness = makeAutoDrawHarness(playerTurnState());
    const before = harness.current;

    expect(harness.controller.autoDrawForTurn().legal).toBe(true);
    expect(harness.current).toEqual(before);
    expect(harness.capture.ofName('draw')).toHaveLength(0);

    // Manual click remains the player draw path.
    expect(harness.controller.handleDrawCard().legal).toBe(true);
    expect(harness.current.hand).toEqual([FRONT.id]);
    expect(harness.capture.ofName('draw')).toHaveLength(1);
  });

  it('turn-draw off + draw-and-play off: the entry point is inert, the manual click still draws', () => {
    setTurnDrawOverride(false);
    setDrawAndPlayOverride(false);
    const harness = makeAutoDrawHarness(playerTurnState());
    const before = harness.current;

    expect(harness.controller.autoDrawForTurn().legal).toBe(true);
    expect(harness.current).toEqual(before);
    expect(harness.capture.ofName('draw')).toHaveLength(0);

    expect(harness.controller.handleDrawCard().legal).toBe(true);
    harness.completeDraws();
    expect(harness.current.hand).toEqual([FRONT.id]);
    expect(harness.capture.ofName('draw')).toHaveLength(1);
  });

  it('turn-draw on + draw-and-play on: the entry point draws once and parks the turn', () => {
    setTurnDrawOverride(true);
    setDrawAndPlayOverride(true);
    const harness = makeAutoDrawHarness(playerTurnState());

    expect(harness.controller.autoDrawForTurn().legal).toBe(true);
    harness.completeDraws();
    expect(harness.current.hand).toEqual([FRONT.id]);
    expect(harness.current.phase).toBe('draw');
    expect(harness.capture.ofName('draw')).toHaveLength(1);
  });

  it('turn-draw on + draw-and-play off: the entry point still draws and parks the turn (act-or-pass)', () => {
    setTurnDrawOverride(true);
    setDrawAndPlayOverride(false);
    const harness = makeAutoDrawHarness(playerTurnState());

    expect(harness.controller.autoDrawForTurn().legal).toBe(true);
    harness.completeDraws();
    expect(harness.current.hand).toEqual([FRONT.id]);
    expect(harness.current.drawDeck).toEqual([NEXT.id]);
    // Rules slice AC5: turn-draw on parks a drawn turn in `draw` even when
    // draw-and-play is off, so the player acts or passes.
    expect(harness.current.phase).toBe('draw');
    expect(harness.current.turn).toBe(0);
    expect(harness.capture.ofName('draw')).toHaveLength(1);
    expect(harness.animator.rejectPlacement).not.toHaveBeenCalled();
  });
});

// ── AC7 — the manual click is superseded ────────────────────────────────────
describe('the manual deck click is superseded with the flag on (AC7)', () => {
  it('refuses a deck click after the auto-draw with the existing draw-phase reason', () => {
    setTurnDrawOverride(true);
    setDrawAndPlayOverride(true);
    const harness = makeAutoDrawHarness(playerTurnState());
    expect(harness.controller.autoDrawForTurn().legal).toBe(true);
    harness.completeDraws();

    const click = harness.controller.handleDrawCard();
    expect(click.legal).toBe(false);
    if (!click.legal) {
      expect(click.reason).toMatch(/already drawn/i);
    }
    expect(harness.animator.rejectPlacement).toHaveBeenCalledTimes(1);
    expect(harness.animator.rejectPlacement.mock.calls[0]![0]).toBeNull();
    expect(harness.animator.rejectPlacement.mock.calls[0]![1]).toMatch(/already drawn/i);
    expect(harness.current.hand).toEqual([FRONT.id]);
    expect(harness.capture.ofName('draw')).toHaveLength(1);
  });

  it('refuses a deck click after the auto-draw even with draw-and-play off', () => {
    setTurnDrawOverride(true);
    setDrawAndPlayOverride(false);
    const harness = makeAutoDrawHarness(playerTurnState());
    expect(harness.controller.autoDrawForTurn().legal).toBe(true);
    harness.completeDraws();

    const click = harness.controller.handleDrawCard();
    expect(click.legal).toBe(false);
    if (!click.legal) {
      expect(click.reason).toMatch(/already drawn/i);
    }
    expect(harness.current.hand).toEqual([FRONT.id]);
    expect(harness.capture.ofName('draw')).toHaveLength(1);
  });

  it('keeps the existing canDraw refusals for a manual click at the cap and with an empty deck', () => {
    const atCap = makeAutoDrawHarness(atCapState());
    expect(atCap.controller.autoDrawForTurn().legal).toBe(true);
    const capClick = atCap.controller.handleDrawCard();
    expect(capClick.legal).toBe(false);
    if (!capClick.legal) {
      expect(capClick.reason).toMatch(new RegExp(`cap of ${HAND_CAP}`));
    }
    expect(atCap.animator.rejectPlacement).toHaveBeenCalledTimes(1);

    const empty = makeAutoDrawHarness(playerTurnState({ drawDeck: [] }));
    expect(empty.controller.autoDrawForTurn().legal).toBe(true);
    const emptyClick = empty.controller.handleDrawCard();
    expect(emptyClick.legal).toBe(false);
    if (!emptyClick.legal) {
      expect(emptyClick.reason).toBe('The draw deck is empty.');
    }
    expect(empty.animator.rejectPlacement).toHaveBeenCalledTimes(1);
  });
});

// ── The parked action window after the automatic draw (rejected-audit fix) ──
// RISE-0MXN027SG002QVJ9: the automatic draw parks the turn in `draw`, which
// must behave like the `idle` action window it replaced — a stack move is
// legal there, not refused with "Cannot move a timeline stack while in phase
// draw".
describe('the parked turn-draw phase is a full action window (audit-rejection fix)', () => {
  const STACK_SPIRIT = ROSTER.spirits[2]!;

  /** An idle player turn whose slot 2 holds a one-card player stack. */
  function parkedMoveState(): RisingState {
    const base = playerTurnState();
    const board = base.board.map((slot, index) =>
      index === 2
        ? {
            ...slot,
            player: [{ spiritId: STACK_SPIRIT.id, eraId: STACK_SPIRIT.eraId, year: 1110 }],
          }
        : slot,
    );
    return { ...base, board };
  }

  it('moves a timeline stack from the parked turn instead of refusing the phase', () => {
    const harness = makeAutoDrawHarness(parkedMoveState());
    expect(harness.controller.autoDrawForTurn().legal).toBe(true);
    harness.completeDraws();
    expect(harness.current.phase).toBe('draw');
    expect(harness.current.hand).toEqual([FRONT.id]);

    const moved = harness.controller.handleBoardStackDrop(2, 3);

    expect(moved.legal).toBe(true);
    expect(harness.animator.rejectPlacement).not.toHaveBeenCalled();
    expect(harness.current.board[2].player).toEqual([]);
    expect(harness.current.board[3].player.map((member) => member.spiritId)).toEqual([
      STACK_SPIRIT.id,
    ]);
    // The move consumed the turn's action; the drawn card stays in hand.
    expect(harness.current.phase).toBe('place');
    expect(harness.current.hand).toEqual([FRONT.id]);
    expect(harness.current.drawDeck).toEqual([NEXT.id]);
  });
});
