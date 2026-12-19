/**
 * Timeline stack move interaction (RISE-0MWKKHOJD006J5JW).
 *
 * Covers the turn controller's share of the move mechanic:
 *
 *   - selecting a player stack and highlighting its adjacent, completely-empty
 *     targets;
 *   - completing the move by tapping a highlighted target **or** dropping the
 *     stack on it (both route through the same `move-timeline-card` seam);
 *   - rejecting a non-adjacent / occupied / adversary-held target with a
 *     reason;
 *   - mutual exclusivity with the hand-card selection;
 *   - one undo step and the slide animation settling the turn action.
 *
 * The renderer/animator are inert doubles (the presentation itself is pinned
 * by the browser interaction suite and the animator unit suite); the rules and
 * state machine stay real.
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
  serializeRisingState,
  stackDepth,
  transition,
  type BoardSlot,
  type RisingState,
  type SpiritPlacement,
} from '../../src/TheRisingState';
import type { SupportBonus } from '../../src/TheRisingRules';
import { TheRisingTurnController } from '../../src/scenes/TheRisingTurnController';
import type { TimelineShiftCardMove } from '../../src/scenes/TheRisingAnimator';

const STACK = ['diarmait-mac-murchada', 'ruaidri-ua-conchobair'] as const;

function placement(spiritId: string, year: number): SpiritPlacement {
  return { spiritId, eraId: 'gaelic', year };
}

/** A state whose slot `2` holds a two-card player stack, everything else empty. */
function stackedState(): RisingState {
  const base = createInitialState({
    startingHand: [],
    drawDeck: [],
    adversaryHand: [],
    adversaryDeck: [],
  });
  const board: BoardSlot[] = base.board.map((_slot, index) =>
    index === 2
      ? { player: [placement(STACK[0], 1110), placement(STACK[1], 1130)], adversary: [] }
      : { player: [], adversary: [] },
  );
  return { ...base, board };
}

/**
 * A controller harness with inert renderer/animator doubles.
 *
 * `findBoardCardAtSlot` resolves a card's **live** slot from the current
 * state, so after the settled repaint it reports the target slot — exactly what
 * the slide collector expects.
 */
function makeHarness(initial: RisingState) {
  let current = initial;
  const moves: TimelineShiftCardMove[][] = [];
  const renderer = {
    setState: vi.fn(),
    refreshAll: vi.fn(),
    getLayout: () => ({
      drawDeck: { center: { x: 0, y: 0 } },
      discard: { center: { x: 0, y: 0 } },
      hand: { center: { x: 0, y: 0 } },
      adversaryHand: { center: { x: 0, y: 0 } },
    }),
    boardSlots: () =>
      Array.from({ length: BOARD_SLOT_COUNT }, (_c, index) => ({ x: index * 100, y: 300 })),
    handView: {
      getSprites: () => [],
      getBasePosition: () => ({ x: 0, y: 0 }),
    },
    setBoardStackSelection: vi.fn(),
    clearBoardStackSelection: vi.fn(),
    getBoardStackSelection: vi.fn(() => null),
    setBoardSlotHighlights: vi.fn(),
    clearBoardSlotHighlights: vi.fn(),
    setHandSelection: vi.fn(),
    clearHandSelection: vi.fn(),
    setCompatibleHandHighlight: vi.fn(),
    clearCompatibleHandHighlight: vi.fn(),
    findBoardCardAtSlot: (side: 'player' | 'adversary', cardId: string) => {
      for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
        const members = side === 'player' ? current.board[slot].player : current.board[slot].adversary;
        const found = members.some((member) =>
          'spiritId' in member ? member.spiritId === cardId : member.adversaryId === cardId,
        );
        if (found) {
          return { slotIndex: slot, sprite: { x: slot * 100, y: 300 } };
        }
      }
      return undefined;
    },
  };
  const animator = {
    reducedMotion: false,
    rejectPlacement: vi.fn(),
    slideStackMove: vi.fn((slideMoves: TimelineShiftCardMove[], onComplete?: () => void) => {
      moves.push([...slideMoves]);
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
    moves,
    state: () => current,
  };
}

describe('TheRisingTurnController — timeline stack move (RISE-0MWKKHOJD006J5JW)', () => {
  it('selects a player stack by tapping it and highlights adjacent empty targets', () => {
    const harness = makeHarness(stackedState());
    const result = harness.controller.handleBoardStackClick(2);
    expect(result.legal).toBe(true);
    expect(harness.controller.getSelectedBoardStackSlot()).toBe(2);
    expect(harness.controller.getBoardStackMoveTargets(2)).toEqual([1, 3]);
    expect(harness.renderer.setBoardStackSelection).toHaveBeenCalledWith(2);
    expect(harness.renderer.setBoardSlotHighlights).toHaveBeenLastCalledWith([1, 3]);
  });

  it('completes the move by tapping a highlighted target slot', () => {
    const harness = makeHarness(stackedState());
    harness.controller.handleBoardStackClick(2);
    const result = harness.controller.handleBoardStackClick(3);
    expect(result.legal).toBe(true);
    const state = harness.state();
    expect(stackDepth(state.board, 2, 'player')).toBe(0);
    expect(stackDepth(state.board, 3, 'player')).toBe(2);
    expect(state.phase).toBe('place');
    expect(harness.controller.getSelectedBoardStackSlot()).toBeNull();
    expect(harness.onSpiritTurnSettled).toHaveBeenCalledTimes(1);
  });

  it('completes the same move by dropping the stack on the target (drag path)', () => {
    const harness = makeHarness(stackedState());
    const result = harness.controller.handleBoardStackDrop(2, 1);
    expect(result.legal).toBe(true);
    const state = harness.state();
    expect(stackDepth(state.board, 2, 'player')).toBe(0);
    expect(stackDepth(state.board, 1, 'player')).toBe(2);
    expect(state.phase).toBe('place');
  });

  it('slides every stack member as one unit and settles once the slide lands', () => {
    const harness = makeHarness(stackedState());
    harness.controller.handleBoardStackDrop(2, 3);
    expect(harness.moves).toHaveLength(1);
    expect(harness.moves[0]).toHaveLength(2);
    // Source slot centre x=200, target x=300: each member slides the delta.
    for (const move of harness.moves[0]) {
      expect(move.from.y).toBe(300);
      expect(move.to.x - move.from.x).toBe(100);
    }
    expect(harness.onSpiritTurnSettled).toHaveBeenCalledTimes(1);
  });

  it('records one undo step and restores the whole stack on undo', () => {
    const harness = makeHarness(stackedState());
    harness.controller.handleBoardStackDrop(2, 1);
    expect(stackDepth(harness.state().board, 1, 'player')).toBe(2);
    expect(harness.controller.undo()).toBe(true);
    expect(stackDepth(harness.state().board, 2, 'player')).toBe(2);
    expect(stackDepth(harness.state().board, 1, 'player')).toBe(0);
  });

  it('cancels the selection when the selected stack is tapped again', () => {
    const harness = makeHarness(stackedState());
    harness.controller.handleBoardStackClick(2);
    const result = harness.controller.handleBoardStackClick(2);
    expect(result.legal).toBe(true);
    expect(harness.controller.getSelectedBoardStackSlot()).toBeNull();
    expect(harness.renderer.setBoardStackSelection).toHaveBeenLastCalledWith(null);
  });

  it('rejects a non-adjacent target with the rules reason and mutates nothing', () => {
    const harness = makeHarness(stackedState());
    const before = harness.state();
    harness.controller.handleBoardStackClick(2);
    const result = harness.controller.handleBoardStackClick(4);
    expect(result.legal).toBe(false);
    if (!result.legal) expect(result.reason).toMatch(/adjacent/i);
    expect(harness.state()).toBe(before);
  });

  it('rejects an occupied target slot with the rules reason', () => {
    const base = stackedState();
    const board = base.board.map((slot, index) =>
      index === 3 ? { ...slot, player: [placement('john-de-courcy', 1116)] } : slot,
    );
    const harness = makeHarness({ ...base, board });
    harness.controller.handleBoardStackClick(2);
    const result = harness.controller.handleBoardStackClick(3);
    expect(result.legal).toBe(false);
    if (!result.legal) expect(result.reason).toMatch(/not empty/i);
  });

  it('never selects an adversary stack', () => {
    const base = stackedState();
    const board = base.board.map((slot, index) =>
      index === 2
        ? { player: [], adversary: [{ adversaryId: 'henry-ii', eraId: 'norman' }] }
        : slot,
    );
    const harness = makeHarness({ ...base, board });
    const result = harness.controller.handleBoardStackClick(2);
    expect(result.legal).toBe(false);
    expect(harness.controller.getSelectedBoardStackSlot()).toBeNull();
  });

  it('does not hijack a pending hand-card selection', () => {
    const base = stackedState();
    const harness = makeHarness({ ...base, hand: [STACK[0]] });
    harness.controller.handleHandCardClick(0);
    const result = harness.controller.handleBoardStackClick(2);
    expect(result.legal).toBe(false);
    expect(harness.controller.getSelectedBoardStackSlot()).toBeNull();
  });

  it('has no move targets when both neighbours are occupied', () => {
    const base = stackedState();
    const board = base.board.map((slot, index) =>
      index === 1 || index === 3
        ? { ...slot, adversary: [{ adversaryId: 'henry-ii', eraId: 'norman' }] }
        : slot,
    );
    const harness = makeHarness({ ...base, board });
    expect(harness.controller.getBoardStackMoveTargets(2)).toEqual([]);
  });

  it('rejects a move attempted while the transition itself refuses the phase', () => {
    const base = stackedState();
    // A draw/discard turn has already spent the action.
    const harness = makeHarness({ ...base, phase: 'discard' });
    const result = harness.controller.handleBoardStackDrop(2, 3);
    expect(result.legal).toBe(false);
    expect(harness.state().phase).toBe('discard');
  });

  it('agrees with the state transition for every source/target pair', () => {
    const base = stackedState();
    const harness = makeHarness(base);
    for (let source = 0; source < BOARD_SLOT_COUNT; source += 1) {
      for (let target = 0; target < BOARD_SLOT_COUNT; target += 1) {
        const expected = transition(base, {
          type: 'move-timeline-card',
          sourceSlot: source,
          targetSlot: target,
        }).result.legal;
        expect(harness.controller.getBoardStackMoveTargets(source).includes(target)).toBe(
          expected,
        );
      }
    }
  });
});

// ── Face-off confirmation gate input guard (RISE-0MXUB0SS6005SGQY) ──
//
// Test-first slice authored **before** the gate lands (RISE-0MXUB0TD90093OOV).
// Every spec below is red-marked `it.fails` — the repo's test-first convention
// (RISE-0MV5QQZDD00112QN) — and flips to `it` when the gate ships.
//
// The gate seam pinned here:
//
// - `RisingTurnControllerOptions.onFaceOffConfirmation(request)` is called by a
//   player-initiated contested placement before any state, transcript, undo or
//   presentation work; it resolves `true` for `Yes` and `false` for `No`.
//   Without the hook the play proceeds directly (headless harnesses keep the
//   existing direct sequence).
// - `request` carries the contested slot, the played card ids and both sides'
//   rules-layer `SupportBonus` read-outs (`evaluateSupportBonus`) — sourced,
//   never re-derived.
// - While the promise is pending, board, hand and drag input is refused.
// - After `No` the gate releases and input is accepted again; after `Yes` the
//   existing resolution sequence owns the gate until it releases, then input is
//   accepted again.
//
// Until the gate ships, the option and request types are reached through this
// local type shim (the repo's test-first pattern).

interface FaceOffConfirmationRequestShim {
  readonly slotIndex: number;
  readonly playedCardIds: readonly string[];
  readonly playerSupport: SupportBonus;
  readonly adversarySupport: SupportBonus;
}

type GateControllerOptions = ConstructorParameters<typeof TheRisingTurnController>[0] & {
  readonly onFaceOffConfirmation?: (
    request: FaceOffConfirmationRequestShim,
  ) => Promise<boolean> | boolean;
};

/** A contested placement with contributing support stacks on both sides. */
function gateContestState(): RisingState {
  const base = createInitialState({
    seed: 'face-off-confirmation-gate-unit',
    startingHand: [],
    drawDeck: ['cathal-crobhdearg'],
    adversaryHand: [],
    adversaryDeck: ['maurice-fitzgerald-offaly'],
  });
  const board: BoardSlot[] = base.board.map((_empty, index) => {
    if (index === 1) {
      return {
        player: [placement('diarmait-mac-murchada', 1110)],
        adversary: [{ adversaryId: 'henry-ii', eraId: 'norman' }],
      };
    }
    if (index === 2) {
      return { player: [], adversary: [{ adversaryId: 'king-john', eraId: 'norman' }] };
    }
    if (index === 3) {
      return {
        player: [placement('richard-de-clare-strongbow', 1130)],
        adversary: [{ adversaryId: 'william-de-burgh', eraId: 'norman' }],
      };
    }
    return { player: [], adversary: [] };
  });
  return { ...base, board, hand: ['john-de-courcy', 'hugh-de-lacy'] };
}

/**
 * A controller harness whose confirmation hook stays pending until the spec
 * chooses: the gate is open while the promise is unresolved and releases on
 * `resolve(true)` (Yes) or `resolve(false)` (No).
 *
 * Reduced motion is on and the renderer double has no arena bands, so the
 * `Yes` path settles through the static settlement with no timers or tweens —
 * the same direct-settle seam the scene's reduced-motion path uses. Unknown
 * animator presentation beats are inert doubles that complete synchronously
 * through their options/trailing callback so a gated preview never hangs.
 */
function makeGateHarness(initial: RisingState) {
  let current = initial;
  const requests: FaceOffConfirmationRequestShim[] = [];
  const choices: Array<(accept: boolean) => void> = [];

  const renderer = {
    setState: vi.fn(),
    refreshAll: vi.fn(),
    getLayout: () => ({
      drawDeck: { center: { x: 0, y: 0 } },
      discard: { center: { x: 0, y: 0 } },
      hand: { center: { x: 0, y: 0 } },
      adversaryHand: { center: { x: 0, y: 0 } },
    }),
    boardSlots: () =>
      Array.from({ length: BOARD_SLOT_COUNT }, (_c, index) => ({ x: index * 100, y: 300 })),
    handView: {
      getSprites: () => [],
      getBasePosition: () => ({ x: 0, y: 0 }),
    },
    findSpiritSprite: vi.fn(() => undefined),
    findBoardCard: vi.fn(() => undefined),
    showFaceOffIndication: vi.fn(() => undefined),
    releaseDiscardPile: vi.fn(),
    setBoardStackSelection: vi.fn(),
    clearBoardStackSelection: vi.fn(),
    getBoardStackSelection: vi.fn(() => null),
    setBoardSlotHighlights: vi.fn(),
    clearBoardSlotHighlights: vi.fn(),
    setHandSelection: vi.fn(),
    clearHandSelection: vi.fn(),
    setCompatibleHandHighlight: vi.fn(),
    clearCompatibleHandHighlight: vi.fn(),
    findBoardCardAtSlot: (side: 'player' | 'adversary', cardId: string) => {
      for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
        const members = side === 'player' ? current.board[slot].player : current.board[slot].adversary;
        const found = members.some((member) =>
          'spiritId' in member ? member.spiritId === cardId : member.adversaryId === cardId,
        );
        if (found) {
          return {
            slotIndex: slot,
            sprite: {
              x: slot * 100,
              y: 300,
              depth: 0,
              name: cardId,
              active: true,
              visible: true,
            },
          };
        }
      }
      return undefined;
    },
  };

  const animatorBase: Record<string, unknown> = {
    reducedMotion: true,
    rejectPlacement: vi.fn(),
    slideStackMove: vi.fn(),
    placeOnBoard: vi.fn((options?: { onComplete?: () => void }) => {
      options?.onComplete?.();
      return undefined;
    }),
  };
  const animator = new Proxy(animatorBase, {
    get(target, property, receiver) {
      if (property in target) return Reflect.get(target, property, receiver);
      if (typeof property !== 'string') return undefined;
      const beat = vi.fn((...args: unknown[]) => {
        const options = args[0];
        const onComplete =
          options && typeof options === 'object'
            ? (options as { onComplete?: unknown }).onComplete
            : undefined;
        if (typeof onComplete === 'function') (onComplete as () => void)();
        const last = args[args.length - 1];
        if (typeof last === 'function' && last !== onComplete) (last as () => void)();
        return undefined;
      });
      (target as Record<string, unknown>)[property] = beat;
      return beat;
    },
  });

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
  const options: GateControllerOptions = {
    scene,
    renderer: renderer as never,
    animator: animator as never,
    getState: () => current,
    setState: (next: RisingState) => {
      current = next;
    },
    onSpiritTurnSettled,
    onFaceOffConfirmation: (request: FaceOffConfirmationRequestShim) =>
      new Promise<boolean>((resolve) => {
        requests.push(request);
        choices.push(resolve);
      }),
  };
  const controller = new TheRisingTurnController(options);
  return {
    controller,
    requests,
    onSpiritTurnSettled,
    state: () => current,
    resolve: (accept: boolean): void => {
      const choice = choices.shift();
      if (!choice) throw new Error('the face-off confirmation gate is not awaiting a choice');
      choice(accept);
    },
  };
}

describe('TheRisingTurnController — face-off confirmation gate input guard (RISE-0MXUB0SS6005SGQY)', () => {
  async function flushAsync(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  it.fails(
    'AC5 — board, hand and drag input is refused while the dialog is open and accepted again after No',
    async () => {
      const harness = makeGateHarness(gateContestState());
      const before = serializeRisingState(harness.state());

      expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
      expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);

      // The gate awaits the dialog's choice with the rules-sourced request; no
      // state, undo step or presentation has been committed yet.
      expect(harness.requests).toHaveLength(1);
      const request = harness.requests[0]!;
      expect(request.slotIndex).toBe(2);
      expect(request.playedCardIds).toEqual(['john-de-courcy']);
      expect(request.playerSupport.helpers.map((helper) => helper.slotIndex)).toEqual([1, 3]);
      expect(request.playerSupport.helpers.map((helper) => helper.memberStrengths)).toEqual([
        [2],
        [3],
      ]);
      expect(request.playerSupport.totalStrength).toBe(5);
      expect(request.adversarySupport.helpers.map((helper) => helper.slotIndex)).toEqual([1, 3]);
      expect(request.adversarySupport.helpers.map((helper) => helper.memberStrengths)).toEqual([
        [1],
        [3],
      ]);
      expect(request.adversarySupport.totalStrength).toBe(4);

      // Board, hand and drag inputs refuse while the dialog is open.
      expect(harness.controller.handleHandCardClick(1).legal).toBe(false);
      expect(harness.controller.handleBoardSlotClick(0).legal).toBe(false);
      expect(harness.controller.handleHandDrop(1, 0).legal).toBe(false);
      expect(harness.controller.handleBoardStackClick(1).legal).toBe(false);
      expect(harness.controller.handleBoardStackDrop(1, 0).legal).toBe(false);
      expect(harness.controller.handleDrawCard().legal).toBe(false);
      expect(harness.controller.handleDiscardZoneClick().legal).toBe(false);
      expect(harness.controller.handleDiscardDrop(1).legal).toBe(false);
      expect(harness.controller.handleRetireDrop(1).legal).toBe(false);
      expect(harness.controller.dispatchHandPlay(1, 0).legal).toBe(false);
      expect(harness.controller.dispatchHandDiscard(1).legal).toBe(false);
      expect(harness.controller.undo()).toBe(false);
      expect(harness.controller.redo()).toBe(false);

      // Nothing changed while the dialog awaited the choice.
      expect(serializeRisingState(harness.state())).toBe(before);
      expect(harness.controller.undoRedo.canUndo()).toBe(false);
      expect(harness.onSpiritTurnSettled).not.toHaveBeenCalled();

      // No releases the gate: input is accepted again and the state is untouched.
      harness.resolve(false);
      await flushAsync();
      expect(harness.controller.isResolutionSequencePlaying).toBe(false);
      expect(harness.controller.handleHandCardClick(1).legal).toBe(true);
      expect(serializeRisingState(harness.state())).toBe(before);
      expect(harness.controller.undoRedo.canUndo()).toBe(false);
      expect(harness.onSpiritTurnSettled).not.toHaveBeenCalled();
    },
  );

  it.fails(
    'AC5 — after Yes the existing resolution owns the gate until it releases, then input is accepted again',
    async () => {
      const harness = makeGateHarness(gateContestState());
      expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
      expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);
      expect(harness.requests).toHaveLength(1);
      expect(harness.controller.handleHandCardClick(1).legal).toBe(false);

      harness.resolve(true);
      await flushAsync();

      // The existing resolution ran and released (the harness reduced-motion
      // path settles synchronously), and input is accepted again.
      expect(harness.controller.lastImmediateResolution).not.toBeNull();
      expect(harness.controller.isResolutionSequencePlaying).toBe(false);
      expect(harness.controller.undoRedo.canUndo()).toBe(true);
      expect(harness.onSpiritTurnSettled).toHaveBeenCalledTimes(1);
      expect(harness.state().hand).toEqual(['hugh-de-lacy']);
      expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    },
  );
});
