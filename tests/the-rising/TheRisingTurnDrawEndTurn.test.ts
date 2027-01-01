/**
 * 1916: The Rising — the controller's **End turn** action
 * (RISE-0MXN5P6F0006N1CQ, parent RISE-0MXN027SG002QVJ9 AC4/AC5/A6).
 *
 * Under `VITE_RISING_TURN_DRAW` the shipped ruleset opens a player turn with
 * the draw already done and offers an **End turn** pass. The controller's
 * {@link TheRisingTurnController.handleEndTurn} commits that pass through the
 * existing pure `end-turn` transition, re-evaluates the end condition through
 * the shared progressive end check, hands the round to the adversary once (or
 * finalises a settled match), and is a **single** undo step
 * ({@link EndTurnCommand}) — it never draws and never mutates a hand, deck,
 * pile or board position.
 *
 * The file locks:
 *   - AC1 — the public action settles each live phase, notifies
 *     `onSpiritTurnSettled` exactly once and finalises a settled game through
 *     the shared end path (never a silent stall);
 *   - AC2 — the gate matrix: resolution, each presentation, non-idle UI,
 *     game over, a pure-transition refusal and the flag-off no-op, each
 *     refusing through the toast choke point without mutating state;
 *   - AC3 — one undo step: one undo restores the previous turn, phase and
 *     every card position, one redo re-applies the settled state;
 *   - AC4/AC6 — a press never moves a card: hand, draw deck, both discard
 *     piles and the board are deep-equal across the press, and a spy on the
 *     pure `transition` observes exactly one `end-turn` call.
 *
 * The harness is the headless controller idiom of the sibling
 * `TheRisingTurnDrawAutoDraw` suite: a `Proxy` renderer/animator with the
 * surfaces the settle path touches declared explicitly, real rules and undo
 * history, and the pure `transition` partially mocked so a spec can count the
 * rule transitions one press drives.
 *
 * @module tests/the-rising/TheRisingTurnDrawEndTurn.test
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The controller imports Phaser and the shared `@ui` primitives, which cannot
// load in the Node unit project. Mock them exactly as the other controller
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

// Spy on the pure `transition` while keeping every other state export real:
// the controller imports `transition` from this same module, so the partial
// mock observes each rule transition a press drives (AC4 — exactly one
// `end-turn`).
vi.mock('../../src/TheRisingState', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/TheRisingState')>();
  return { ...actual, transition: vi.fn(actual.transition) };
});

import { GameEventEmitter } from '@core-engine/GameEventEmitter';
import {
  BOARD_SLOT_COUNT,
  createInitialState,
  transition,
  type BoardSlot,
  type RisingPhase,
  type RisingState,
} from '../../src/TheRisingState';
import { ADVERSARIES, ROSTER } from '../../src/TheRisingContent';
import { EndTurnCommand } from '../../src/scenes/TheRisingCommands';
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
/** Shipped adversary ids, for a mobile opponent and a contested board slot. */
const ADVERSARY_A = ADVERSARIES[0]!;
const ADVERSARY_B = ADVERSARIES[1]!;
const ADVERSARY_C = ADVERSARIES[2]!;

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
 * A player-turn state with a hand, a draw deck and a mobile adversary (a
 * non-empty adversary deck keeps the end condition from firing on a bare
 * fixture). Defaults to the shipped `draw` phase a just-drawn turn sits in.
 */
function playerTurnState(
  overrides: {
    readonly phase?: RisingPhase;
    readonly hand?: readonly string[];
    readonly drawDeck?: readonly string[];
    readonly playerDiscard?: readonly string[];
    readonly turn?: number;
    readonly adversaryHand?: readonly string[];
    readonly adversaryDeck?: readonly string[];
    readonly adversaryDiscard?: readonly string[];
    readonly board?: readonly BoardSlot[];
    readonly gameOver?: boolean;
  } = {},
): RisingState {
  const base = createInitialState({
    seed: 'turn-draw-end-turn',
    startingHand: [...(overrides.hand ?? [FRONT.id])],
    drawDeck: [...(overrides.drawDeck ?? [NEXT.id, FRONT.id])],
  });
  return {
    ...base,
    phase: overrides.phase ?? 'draw',
    // The adversary stays mobile unless a spec overrides it: an empty hand and
    // deck is the immobility end condition.
    adversaryHand: [...(overrides.adversaryHand ?? [ADVERSARY_A.id])],
    adversaryDeck: [...(overrides.adversaryDeck ?? [ADVERSARY_B.id])],
    ...(overrides.playerDiscard !== undefined
      ? { playerDiscard: [...overrides.playerDiscard] }
      : {}),
    ...(overrides.adversaryDiscard !== undefined
      ? { adversaryDiscard: [...overrides.adversaryDiscard] }
      : {}),
    ...(overrides.board !== undefined ? { board: overrides.board } : {}),
    ...(overrides.turn !== undefined ? { turn: overrides.turn } : {}),
    ...(overrides.gameOver !== undefined ? { gameOver: overrides.gameOver } : {}),
  };
}

/**
 * A state whose opponent cannot act (empty hand and empty deck), so the shared
 * progressive end check concludes the match the moment the turn settles.
 */
function settledMatchState(): RisingState {
  return {
    ...playerTurnState({ phase: 'draw', hand: [FRONT.id], drawDeck: [NEXT.id] }),
    adversaryHand: [],
    adversaryDeck: [],
  };
}

/** A board with a contested slot, so "every card position" is non-trivial. */
function contestedBoard(): BoardSlot[] {
  return Array.from({ length: BOARD_SLOT_COUNT }, (_unused, slot) => {
    if (slot === 1) {
      return {
        player: [{ spiritId: FRONT.id, eraId: 'gaelic', year: 1170 }],
        adversary: [{ adversaryId: ADVERSARY_A.id, eraId: ADVERSARY_A.eraId, year: 1171 }],
      };
    }
    return { player: [], adversary: [] };
  });
}

/** A headless turn controller whose `transition` spy and callbacks are exposed. */
function makeEndTurnHarness(initial: RisingState) {
  let current = initial;
  const onSpiritTurnSettled = vi.fn();
  const onGameEnd = vi.fn();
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
      playGameResult: vi.fn(),
      dealFromMarket: (args: { onComplete?: () => void; onReveal?: () => void }) => {
        if (args.onReveal) args.onReveal();
        if (args.onComplete) pendingCompletions.push(args.onComplete);
      },
      discardToPile: vi.fn(),
      placeOnBoard: vi.fn(),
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
    onSpiritTurnSettled,
    onGameEnd,
  });

  return {
    controller,
    renderer,
    animator,
    capture,
    handSprite,
    onSpiritTurnSettled,
    onGameEnd,
    pendingCompletions,
    /** Replace the state the controller reads, without a repaint. */
    setCurrent: (next: RisingState): void => {
      current = next;
    },
    get current(): RisingState {
      return current;
    },
  };
}

/** Count the `end-turn` events the pure transition spy has observed. */
function endTurnTransitionCalls(): number {
  return vi.mocked(transition).mock.calls.filter(([, event]) => event.type === 'end-turn')
    .length;
}

/** A deep snapshot of the card positions a pass must never disturb (AC4). */
function cardPositions(state: RisingState) {
  return structuredClone({
    hand: state.hand,
    drawDeck: state.drawDeck,
    playerDiscard: state.playerDiscard,
    adversaryDiscard: state.adversaryDiscard,
    board: state.board,
  });
}

beforeEach(() => {
  setTurnDrawOverride(true);
  setDrawAndPlayOverride(true);
  vi.mocked(transition).mockClear();
});

afterEach(() => {
  resetTurnDrawOverride();
  resetDrawAndPlayOverride();
});

// ── AC1 — the public action ────────────────────────────────────────────────
describe('the public End turn action (AC1)', () => {
  it('settles a drawn turn through end-turn and hands the round over once', () => {
    const harness = makeEndTurnHarness(playerTurnState({ phase: 'draw' }));
    const before = harness.current;

    const result = harness.controller.handleEndTurn();

    expect(result.legal).toBe(true);
    expect(harness.current.phase).toBe('idle');
    expect(harness.current.turn).toBe(before.turn + 1);
    // The hand-off fires exactly once, carrying the settled state.
    expect(harness.onSpiritTurnSettled).toHaveBeenCalledTimes(1);
    expect(harness.onSpiritTurnSettled.mock.calls[0]![0]).toEqual(harness.current);
    expect(harness.onGameEnd).not.toHaveBeenCalled();
    expect(harness.animator.rejectPlacement).not.toHaveBeenCalled();
  });

  it('settles from every live phase (idle, draw, place, discard)', () => {
    for (const phase of ['idle', 'draw', 'place', 'discard'] as const) {
      vi.mocked(transition).mockClear();
      const harness = makeEndTurnHarness(playerTurnState({ phase }));
      const before = harness.current;

      expect(harness.controller.handleEndTurn().legal).toBe(true);
      expect(harness.current.phase).toBe('idle');
      expect(harness.current.turn).toBe(before.turn + 1);
      expect(harness.onSpiritTurnSettled).toHaveBeenCalledTimes(1);
      expect(endTurnTransitionCalls()).toBe(1);
    }
  });

  it('finalises a settled match through the shared end path instead of stalling', () => {
    const harness = makeEndTurnHarness(settledMatchState());

    const result = harness.controller.handleEndTurn();

    expect(result.legal).toBe(true);
    expect(harness.current.phase).toBe('game-over');
    expect(harness.current.gameOver).toBe(true);
    // The match settles through `finishProgressiveGame`, never a silent stall:
    // the game-end callback fires and the round is never handed to a ghost turn.
    expect(harness.onGameEnd).toHaveBeenCalledTimes(1);
    expect(harness.onGameEnd.mock.calls[0]![0]).toEqual(harness.current);
    expect(harness.onSpiritTurnSettled).not.toHaveBeenCalled();
    expect(harness.animator.playGameResult).toHaveBeenCalledTimes(1);
    expect(harness.capture.ofName('game-end')).toHaveLength(1);
    expect(endTurnTransitionCalls()).toBe(1);
  });
});

// ── AC2 — the gate matrix ──────────────────────────────────────────────────
describe('the End turn gate matrix (AC2)', () => {
  /** Assert a refusal toast, no state change, no transition and no hand-off. */
  function expectRefused(
    harness: ReturnType<typeof makeEndTurnHarness>,
    before: RisingState,
  ): void {
    const result = harness.controller.handleEndTurn();
    expect(result.legal).toBe(false);
    if (!result.legal) {
      expect(result.reason.length).toBeGreaterThan(0);
    }
    expect(harness.animator.rejectPlacement).toHaveBeenCalledTimes(1);
    expect(harness.animator.rejectPlacement.mock.calls[0]![0]).toBeNull();
    expect(harness.animator.rejectPlacement.mock.calls[0]![1]).toEqual(expect.any(String));
    expect(harness.current).toEqual(before);
    expect(endTurnTransitionCalls()).toBe(0);
    expect(harness.controller.undoRedo.canUndo()).toBe(false);
    expect(harness.onSpiritTurnSettled).not.toHaveBeenCalled();
    expect(harness.onGameEnd).not.toHaveBeenCalled();
  }

  it('refuses while an end-of-round resolution sequence is playing', () => {
    const harness = makeEndTurnHarness(playerTurnState({ phase: 'draw' }));
    (harness.controller as unknown as { resolutionSequenceActive: boolean })
      .resolutionSequenceActive = true;
    expectRefused(harness, harness.current);
  });

  it('refuses while a draw presentation is active (a real in-flight draw)', () => {
    const harness = makeEndTurnHarness(playerTurnState({ phase: 'idle' }));
    // A manual draw leaves the deal presentation in flight (the harness holds
    // the completion rather than settling it).
    expect(harness.controller.handleDrawCard().legal).toBe(true);
    expect(harness.pendingCompletions).toHaveLength(1);
    expectRefused(harness, harness.current);
  });

  it('refuses while a draw presentation is active (the flag itself)', () => {
    const harness = makeEndTurnHarness(playerTurnState());
    (harness.controller as unknown as { drawPresentationActive: boolean })
      .drawPresentationActive = true;
    expectRefused(harness, harness.current);
  });

  it('refuses while a discard presentation is active', () => {
    const harness = makeEndTurnHarness(playerTurnState());
    (harness.controller as unknown as { discardPresentationActive: boolean })
      .discardPresentationActive = true;
    expectRefused(harness, harness.current);
  });

  it('refuses while a retire presentation is active', () => {
    const harness = makeEndTurnHarness(playerTurnState());
    (harness.controller as unknown as { retirePresentationActive: boolean })
      .retirePresentationActive = true;
    expectRefused(harness, harness.current);
  });

  it('refuses unless the UI phase is idle', () => {
    const harness = makeEndTurnHarness(playerTurnState());
    harness.controller.uiPhase = 'placing';
    expectRefused(harness, harness.current);
  });

  it('refuses at game over', () => {
    const harness = makeEndTurnHarness(
      playerTurnState({ phase: 'game-over', gameOver: true }),
    );
    expectRefused(harness, harness.current);
  });

  it('refuses with the rules reason when the pure transition rejects', () => {
    const harness = makeEndTurnHarness(playerTurnState({ phase: 'draw' }));
    const before = harness.current;
    const reason = 'The pass is refused by the rules.';
    vi.mocked(transition).mockImplementationOnce(() => ({
      state: before,
      result: { legal: false, reason },
    }));

    const result = harness.controller.handleEndTurn();

    expect(result).toEqual({ legal: false, reason });
    expect(harness.animator.rejectPlacement).toHaveBeenCalledTimes(1);
    expect(harness.animator.rejectPlacement.mock.calls[0]).toEqual([null, reason]);
    expect(harness.current).toEqual(before);
    expect(harness.controller.undoRedo.canUndo()).toBe(false);
    expect(harness.onSpiritTurnSettled).not.toHaveBeenCalled();
    expect(harness.onGameEnd).not.toHaveBeenCalled();
  });

  it('flag off: never applies the transition and leaves the state untouched', () => {
    setTurnDrawOverride(false);
    const harness = makeEndTurnHarness(playerTurnState({ phase: 'draw' }));
    const before = harness.current;

    const result = harness.controller.handleEndTurn();

    expect(result.legal).toBe(false);
    // No button exists with the flag off, so a direct call is a silent no-op:
    // no transition attempted, no toast, no state change, no history step.
    expect(endTurnTransitionCalls()).toBe(0);
    expect(harness.animator.rejectPlacement).not.toHaveBeenCalled();
    expect(harness.current).toEqual(before);
    expect(harness.controller.undoRedo.canUndo()).toBe(false);
    expect(harness.onSpiritTurnSettled).not.toHaveBeenCalled();
    expect(harness.onGameEnd).not.toHaveBeenCalled();
  });
});

// ── AC3 — one undo step ────────────────────────────────────────────────────
describe('one undo step (AC3)', () => {
  it('one undo restores the previous turn, phase and every card position', () => {
    const board = contestedBoard();
    const initial = playerTurnState({
      phase: 'draw',
      hand: [FRONT.id],
      drawDeck: [NEXT.id],
      playerDiscard: [ROSTER.spirits[2]!.id],
      adversaryDiscard: [ADVERSARY_C.id],
      board,
    });
    const harness = makeEndTurnHarness(initial);
    const before = structuredClone(harness.current);

    expect(harness.controller.handleEndTurn().legal).toBe(true);
    const settled = structuredClone(harness.current);
    expect(settled.turn).toBe(before.turn + 1);
    expect(settled.phase).toBe('idle');
    expect(harness.controller.undoRedo.canUndo()).toBe(true);

    // One undo restores the whole pre-press state: turn, phase and every card.
    expect(harness.controller.undo()).toBe(true);
    expect(harness.current).toEqual(before);
    expect(harness.current.turn).toBe(before.turn);
    expect(harness.current.phase).toBe('draw');

    // One redo re-applies the settled state (the round stays settled).
    expect(harness.controller.redo()).toBe(true);
    expect(harness.current).toEqual(settled);
  });

  it('the End turn command carries foldSettle so redo replays the settled state', () => {
    const host = {
      applyState: vi.fn(),
      animatePlacement: vi.fn(() => false),
      animateMomentPlacement: vi.fn(() => false),
    };
    const before = playerTurnState({ phase: 'draw' });
    const after: RisingState = { ...before, phase: 'idle', turn: before.turn + 1 };
    const settled: RisingState = { ...after, turn: after.turn + 1 };

    const command = new EndTurnCommand(host, before, after);
    expect(command.description).toMatch(/end turn/i);

    command.execute();
    expect(host.applyState).toHaveBeenLastCalledWith(after);

    command.foldSettle(settled);
    command.execute();
    expect(host.applyState).toHaveBeenLastCalledWith(settled);

    command.undo();
    expect(host.applyState).toHaveBeenLastCalledWith(before);
  });
});

// ── AC4/AC6 — a press never draws ──────────────────────────────────────────
describe('pressing End turn never draws or moves a card (AC4/AC6)', () => {
  it('leaves hand, draw deck, both discard piles and the board deep-equal', () => {
    const initial = playerTurnState({
      phase: 'draw',
      hand: [FRONT.id, NEXT.id],
      drawDeck: [ROSTER.spirits[2]!.id, ROSTER.spirits[3]!.id],
      playerDiscard: [ROSTER.spirits[4]!.id],
      adversaryDiscard: [ADVERSARY_C.id],
      board: contestedBoard(),
    });
    const harness = makeEndTurnHarness(initial);
    const positions = cardPositions(harness.current);

    expect(harness.controller.handleEndTurn().legal).toBe(true);
    const positionsAfter = cardPositions(harness.current);

    expect(positionsAfter).toEqual(positions);
    expect(positionsAfter.hand).toEqual(positions.hand);
    expect(positionsAfter.drawDeck).toEqual(positions.drawDeck);
    expect(positionsAfter.playerDiscard).toEqual(positions.playerDiscard);
    expect(positionsAfter.adversaryDiscard).toEqual(positions.adversaryDiscard);
    expect(positionsAfter.board).toEqual(positions.board);
    // No draw was recorded: the pass only settles the round.
    expect(harness.capture.ofName('draw')).toHaveLength(0);
  });

  it('traces exactly one end-turn transition for one press', () => {
    const harness = makeEndTurnHarness(
      playerTurnState({ phase: 'draw', hand: [FRONT.id], drawDeck: [NEXT.id] }),
    );

    expect(harness.controller.handleEndTurn().legal).toBe(true);

    expect(endTurnTransitionCalls()).toBe(1);
    expect(vi.mocked(transition).mock.calls.filter(([, event]) => event.type === 'draw'))
      .toHaveLength(0);
  });
});
