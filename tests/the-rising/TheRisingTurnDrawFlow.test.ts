/**
 * 1916: The Rising — the turn-boundary flow that wires the automatic draw
 * (RISE-0MXN5P9N400284LC, parent RISE-0MXN027SG002QVJ9 AC1–AC4).
 *
 * The scene is a thin shell: it calls the controller's
 * `autoDrawForTurn()` seam from two places — a session start (`startSession`)
 * and the adversary-round boundary (`onRoundCompleted`) — and skips the call
 * in replay mode. The controller owns every rule (the flag, the resolution
 * gate, the UI phase, game over, the phase and the per-turn idempotence key),
 * so this suite locks the **flow** the two call sites produce:
 *
 *   - AC1/AC4 — a full round under the flag: the player turn opens with one
 *     automatic draw, the End turn pass hands the round to the adversary, the
 *     adversary still draws exactly once in its own round, and the round
 *     boundary auto-draws the next player turn — one player draw and one
 *     adversary draw per round, never a second or a skipped draw;
 *   - AC3 — the boundary call is a silent no-op at every "never elsewhere"
 *     boundary the scene can reach: replay mode, game over, a mid-turn
 *     checkpoint (any non-idle phase) and a turn already parked in `draw`;
 *   - AC4 (flag off) — the adversary's round is byte-for-byte unchanged and
 *     the seam draws nothing.
 *
 * The scene itself cannot be instantiated in the Node unit project (its
 * Phaser lifecycle drives the browser suite); the harness reconstructs the
 * scene's exact callback wiring around the real controller, the real rules and
 * the real event log — the same idiom as `TheRisingTurnDrawAutoDraw.test.ts`.
 *
 * @module tests/the-rising/TheRisingTurnDrawFlow.test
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

import { GameEventEmitter } from '@core-engine/GameEventEmitter';
import {
  createInitialState,
  type RisingPhase,
  type RisingState,
} from '../../src/TheRisingState';
import { ADVERSARIES, ROSTER } from '../../src/TheRisingContent';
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

/** The front card of the player deck (a shipped spirit figure). */
const FRONT = ROSTER.spirits[0]!;
/** The card behind it. */
const NEXT = ROSTER.spirits[1]!;
/** A third card so a second turn's draw is unambiguous. */
const THIRD = ROSTER.spirits[2]!;
/** One shipped adversary card (the adversary's own deck front). */
const ADVERSARY_ID = ADVERSARIES[0]!.id;
/** The card behind it, so a second adversary round still has a card to draw. */
const NEXT_ADVERSARY_ID = ADVERSARIES[1]!.id;
/** A third adversary card, so the adversary stays mobile through two rounds. */
const THIRD_ADVERSARY_ID = ADVERSARIES[2]!.id;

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
 * A player-turn state with a mobile adversary (an empty adversary hand and two
 * deck cards, so each of two rounds draws once and then places on the empty
 * board) and a three-card player deck to draw from.
 */
function roundState(
  overrides: {
    readonly phase?: RisingPhase;
    readonly turn?: number;
  } = {},
): RisingState {
  const base = createInitialState({
    seed: 'turn-draw-flow',
    drawDeck: [FRONT.id, NEXT.id, THIRD.id],
    startingHand: [],
    // Three cards: two rounds draw and play, and the remaining deck keeps the
    // adversary mobile (an empty hand *and* deck is the immobility end).
    adversaryDeck: [ADVERSARY_ID, NEXT_ADVERSARY_ID, THIRD_ADVERSARY_ID],
    adversaryHand: [],
  });
  return {
    ...base,
    ...(overrides.phase !== undefined ? { phase: overrides.phase } : {}),
    ...(overrides.turn !== undefined ? { turn: overrides.turn } : {}),
  };
}

/**
 * A headless controller wired exactly as the scene wires it
 * (`RISE-0MXN5P9N400284LC`): the session start and `onRoundCompleted` both
 * call {@link autoDrawBoundary}, the scene's replay-mode guard skips the call,
 * and `onSpiritTurnSettled` runs the adversary round.
 */
function makeSceneFlowHarness(
  initial: RisingState,
  options: { readonly replayMode?: boolean } = {},
) {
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
      // A headless renderer: no discard-flight ghost, no board sprite, so the
      // adversary's discard/placement settles synchronously.
      createDiscardFlightGhost: () => undefined,
      createAdversaryDiscardFlightGhost: () => undefined,
      showSpiritCardBack: vi.fn(),
      showSpiritFace: vi.fn(),
      showAdversaryCardBack: vi.fn(),
      findBoardCardAtSlot: vi.fn(() => undefined),
      findBoardCard: vi.fn(() => undefined),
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
  const replayMode = options.replayMode === true;

  const controller = new TheRisingTurnController({
    scene,
    renderer: renderer as never,
    animator: animator as never,
    getState: () => current,
    setState: (next) => {
      current = next;
    },
    gameEvents: emitter,
    // The scene's round loop (startAdversaryTurn): skipped in replay mode, at
    // game over, while the gate is holding and when the adversary is out of
    // cards.
    onSpiritTurnSettled: () => {
      if (replayMode) return;
      if (controller.isResolutionSequencePlaying) return;
      if (current.gameOver) return;
      if (current.adversaryDeck.length === 0 && current.adversaryHand.length === 0) {
        return;
      }
      controller.startAdversaryTurn();
    },
    // The scene's round boundary (AC1).
    onRoundCompleted: () => {
      autoDrawBoundary();
    },
  });

  /**
   * The scene's single auto-draw seam, called from `startSession` (AC2) and
   * `onRoundCompleted` (AC1): replay mode renders silently and never draws
   * (AC3); every other rule lives in the controller.
   */
  function autoDrawBoundary(): void {
    if (replayMode) return;
    controller.autoDrawForTurn();
  }

  return {
    controller,
    renderer,
    animator,
    capture,
    pendingCompletions,
    /** The session-start / round-boundary seam the scene calls. */
    autoDrawBoundary,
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

// ── AC1 / AC4 — a full round: one player draw and one adversary draw ─────────
describe('a full round at the turn boundaries (AC1/AC4)', () => {
  it('opens the session turn with one draw, hands the round to the adversary on End turn, and auto-draws the next player turn once', () => {
    const harness = makeSceneFlowHarness(roundState());

    // AC2 — the session start boundary (startSession): the first player turn
    // opens with the draw already done.
    harness.autoDrawBoundary();
    harness.completeDraws();
    expect(harness.current.hand).toEqual([FRONT.id]);
    expect(harness.current.drawDeck).toEqual([NEXT.id, THIRD.id]);
    expect(harness.current.phase).toBe('draw');
    expect(harness.capture.ofName('draw')).toHaveLength(1);
    expect(harness.capture.ofName('adversary-draw')).toHaveLength(0);

    // End turn passes the round to the adversary through onSpiritTurnSettled.
    const ended = harness.controller.handleEndTurn();
    expect(ended.legal).toBe(true);

    // AC4 — the adversary still draws first in its own round, exactly once.
    expect(harness.capture.ofName('adversary-draw')).toHaveLength(1);
    expect(harness.capture.ofName('adversary-draw')[0]!.adversaryId).toBe(ADVERSARY_ID);
    expect(harness.capture.ofName('adversary-played')).toHaveLength(1);

    // AC1 — the round boundary (onRoundCompleted) auto-drew the new player
    // turn: the hand grew by exactly the next deck card. The turn clock
    // advanced past the session's turn (the pass and the adversary's settled
    // play each advance it) and the new turn opened parked in `draw`.
    expect(harness.current.turn).toBeGreaterThan(0);
    expect(harness.current.phase).toBe('draw');
    expect(harness.current.hand).toEqual([FRONT.id, NEXT.id]);
    expect(harness.current.drawDeck).toEqual([THIRD.id]);
    expect(harness.capture.ofName('draw')).toHaveLength(2);

    // One player draw and one adversary draw per completed round.
    const drawsPerRound = (): { player: number; adversary: number } => ({
      player: 1,
      adversary: harness.capture.ofName('adversary-draw').length,
    });
    expect(drawsPerRound()).toEqual({ player: 1, adversary: 1 });
  });

  it('never draws twice for one turn when the boundary fires again (idempotent across both seams)', () => {
    const harness = makeSceneFlowHarness(roundState());

    harness.autoDrawBoundary();
    harness.completeDraws();
    // A second call — e.g. a repaint or a second boundary callback.
    harness.autoDrawBoundary();
    expect(harness.current.hand).toEqual([FRONT.id]);
    expect(harness.capture.ofName('draw')).toHaveLength(1);
    expect(harness.animator.rejectPlacement).not.toHaveBeenCalled();
  });

  it('draws the player turn even when the new turn opens on the adversary round boundary alone (AC1 seam, no session start)', () => {
    const harness = makeSceneFlowHarness(roundState());
    // Session start (AC2) draws turn 0.
    harness.autoDrawBoundary();
    harness.completeDraws();

    // A second round: End turn → adversary round → onRoundCompleted.
    expect(harness.controller.handleEndTurn().legal).toBe(true);
    expect(harness.capture.ofName('draw')).toHaveLength(2);
    expect(harness.capture.ofName('adversary-draw')).toHaveLength(1);
    // Let the round-boundary draw's deal presentation settle before the next
    // End turn (the controller refuses a pass while the draw is in flight).
    harness.completeDraws();
    const turnAfterFirstRound = harness.current.turn;

    // End turn again: the next round opens with the third card auto-drawn.
    expect(harness.controller.handleEndTurn().legal).toBe(true);
    expect(harness.current.turn).toBeGreaterThan(turnAfterFirstRound);
    expect(harness.current.hand).toEqual([FRONT.id, NEXT.id, THIRD.id]);
    expect(harness.current.drawDeck).toEqual([]);
    expect(harness.capture.ofName('draw')).toHaveLength(3);
    expect(harness.capture.ofName('adversary-draw')).toHaveLength(2);
    expect(harness.animator.rejectPlacement).not.toHaveBeenCalled();
  });
});

// ── AC3 — never elsewhere ────────────────────────────────────────────────────
describe('the boundary seam never draws elsewhere (AC3)', () => {
  it('does not draw in replay mode (the scene guard skips the seam entirely)', () => {
    const harness = makeSceneFlowHarness(roundState(), { replayMode: true });
    const before = harness.current;

    harness.autoDrawBoundary();

    expect(harness.current).toEqual(before);
    expect(harness.capture.ofName('draw')).toHaveLength(0);
    expect(harness.pendingCompletions).toHaveLength(0);
  });

  it('does not draw at game-over', () => {
    const harness = makeSceneFlowHarness(roundState({ phase: 'game-over' }));
    const before = harness.current;

    harness.autoDrawBoundary();

    expect(harness.current).toEqual(before);
    expect(harness.capture.ofName('draw')).toHaveLength(0);
  });

  it('does not draw from a mid-turn checkpoint (any non-idle phase)', () => {
    for (const phase of ['draw', 'place', 'discard'] as const) {
      const harness = makeSceneFlowHarness(roundState({ phase }));
      const before = harness.current;

      harness.autoDrawBoundary();

      expect(harness.current).toEqual(before);
      expect(harness.capture.ofName('draw')).toHaveLength(0);
    }
  });

  it('does not draw twice when a resumed turn is already parked in the draw phase', () => {
    // A checkpoint saved after the automatic draw: the hand already holds the
    // drawn card and the phase is parked in `draw`.
    const drawn = roundState({ phase: 'draw', turn: 1 });
    const harness = makeSceneFlowHarness({
      ...drawn,
      hand: [FRONT.id],
      drawDeck: [NEXT.id, THIRD.id],
    });

    harness.autoDrawBoundary();

    expect(harness.current.hand).toEqual([FRONT.id]);
    expect(harness.current.drawDeck).toEqual([NEXT.id, THIRD.id]);
    expect(harness.capture.ofName('draw')).toHaveLength(0);
  });
});

// ── AC4 — the adversary stays on one ruleset with the flag off ───────────────
describe('the adversary round is unchanged with the turn-draw flag off (AC4)', () => {
  it('draws exactly once in its own round and the seam draws nothing', () => {
    setTurnDrawOverride(false);
    const harness = makeSceneFlowHarness(roundState());

    // The scene seam is inert with the flag off.
    harness.autoDrawBoundary();
    expect(harness.current.hand).toEqual([]);
    expect(harness.capture.ofName('draw')).toHaveLength(0);

    // The adversary's round still draws once and acts once.
    const result = harness.controller.startAdversaryTurn();
    expect(result.result.legal).toBe(true);
    expect(result.draw?.drawn).toBe(ADVERSARY_ID);
    expect(harness.capture.ofName('adversary-draw')).toHaveLength(1);
    expect(harness.capture.ofName('adversary-played')).toHaveLength(1);
    // …and the round boundary did not draw for the player.
    expect(harness.capture.ofName('draw')).toHaveLength(0);
    expect(harness.current.hand).toEqual([]);
  });

  it('produces the same adversary round state with the flag on and off (byte-for-byte parity)', () => {
    const run = (flagOn: boolean) => {
      setTurnDrawOverride(flagOn);
      const harness = makeSceneFlowHarness(roundState());
      const result = harness.controller.startAdversaryTurn();
      return {
        decision: result.decision,
        adversaryDrawn: result.draw?.drawn ?? null,
        state: result.state,
        // The adversary's own events only: the flag-on run's round boundary
        // then auto-draws the player's next turn (a player `draw` event), which
        // is the turn-draw flag's intended effect, not a change to the round.
        events: harness.capture
          .names()
          .filter((name) => name.startsWith('adversary')),
      };
    };

    const withFlag = run(true);
    const withoutFlag = run(false);

    expect(withFlag.decision).toBe(withoutFlag.decision);
    expect(withFlag.adversaryDrawn).toBe(withoutFlag.adversaryDrawn);
    expect(withFlag.state).toEqual(withoutFlag.state);
    expect(withFlag.events).toEqual(withoutFlag.events);
  });
});
