/**
 * 1916: The Rising — context-menu **action dispatch**
 * (RISE-0MWO84FJP0019WPR, parent RISE-0MWNEC7QC003KN5W).
 *
 * The menu model decides which actions are offered and the view decides how
 * they are chosen; this spec pins the layer that turns a chosen action into a
 * game action. Each dispatch wrapper is a **thin** call into the seam the
 * equivalent click/drag gesture already commits through, so the menu can never
 * invent a second rule:
 *
 *   - AC1: `dispatchHandPlay` routes through `handleHandDrop`;
 *   - AC2: `dispatchHandDiscard` routes through `handleDiscardDrop`;
 *   - AC3: `dispatchStackMove` resolves the adjacent slot and routes through the
 *     `move-timeline-card` seam (`handleBoardStackDrop`);
 *   - AC4: `dispatchStackRetire` routes through `commitRetire`;
 *   - AC5: an illegal dispatch toasts the rules reason through the shared
 *     rejection seam and leaves state untouched;
 *   - AC6 (parent AC3): the dispatched action is indistinguishable from the
 *     gesture — same state, same one undo step, same transcript entry, same
 *     settle — and the view closes the menu before the callback runs (pinned by
 *     the view's own spec).
 *
 * The renderer/animator are inert doubles in the move-interaction pattern; the
 * rules, state machine, undo stack and transcript are real.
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
  stackDepth,
  type BoardSlot,
  type RisingState,
  type SpiritPlacement,
} from '../../src/TheRisingState';
import {
  MENU_STACK_NOT_PLAYER_REASON,
  TheRisingTurnController,
} from '../../src/scenes/TheRisingTurnController';
import { TheRisingTranscriptRecorder } from '../../src/TheRisingTranscript';

/** A figure played from the hand; its date lets it sit in any empty slot. */
const HAND_CARD = 'diarmait-mac-murchada';
/** Two more figures, for the timeline stack. */
const STACK_BOTTOM = 'edward-carson';
const STACK_TOP = 'john-de-courcy';
/** A hand card that is *not* part of the stack. */
const OTHER_HAND_CARD = 'michael-davitt';

function placement(spiritId: string, year: number): SpiritPlacement {
  return { spiritId, eraId: 'gaelic', year };
}

/**
 * A deterministic state with an empty board and a controlled hand.
 *
 * The filler decks keep both sides mobile, so the progressive end check never
 * ends the match mid-action (a side with no cards at all is "immobile").
 */
function handState(startingHand: readonly string[] = [HAND_CARD]): RisingState {
  return createInitialState({
    seed: 'context-menu-dispatch',
    startingHand: [...startingHand],
    drawDeck: ['anna-parnell', 'cathal-crobhdearg'],
    adversaryHand: ['william-de-burgh'],
    adversaryDeck: ['robert-devereux-essex', 'henry-ii'],
  });
}

/**
 * A state whose `slot` holds a two-card player stack, with every other slot
 * empty (unless `blockSlot` names a slot to occupy), so both adjacent moves
 * are legal.
 */
function stackState(
  options: { hand?: readonly string[]; slot?: number; blockSlot?: number } = {},
): RisingState {
  const base = handState(options.hand ?? []);
  const stackSlot = options.slot ?? 2;
  const board: BoardSlot[] = base.board.map((_slot, index) => {
    if (index === stackSlot) {
      return {
        player: [placement(STACK_BOTTOM, 1911), placement(STACK_TOP, 1913)],
        adversary: [],
      };
    }
    if (index === options.blockSlot) {
      return { player: [placement(OTHER_HAND_CARD, 1900)], adversary: [] };
    }
    return { player: [], adversary: [] };
  });
  return { ...base, board };
}

/**
 * A controller harness with inert renderer/animator doubles (the
 * move-interaction pattern), plus a real transcript recorder so a dispatch can
 * be compared with its gesture event for event.
 */
function makeHarness(initial: RisingState) {
  let current = initial;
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
    handView: { getSprites: () => [], getBasePosition: () => ({ x: 0, y: 0 }) },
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
    // No sprite resolves, so every flight degrades to the headless path and the
    // action settles inside the call (the presentation is pinned elsewhere).
    findSpiritSprite: vi.fn(() => undefined),
    findBoardCardAtSlot: vi.fn(() => undefined),
    findBoardCard: vi.fn(() => undefined),
    createDiscardFlightGhost: vi.fn(() => undefined),
    createMomentDiscardFlightGhost: vi.fn(() => undefined),
    clearResolutionIndications: vi.fn(),
    showTimelineShiftIndication: vi.fn(),
  };
  const animator = {
    reducedMotion: true,
    rejectPlacement: vi.fn(),
    // Presentational only; the fixture keeps both sides mobile so the match
    // never ends here, but a missing beat would be a test-harness bug rather
    // than a rules signal.
    playGameResult: vi.fn(),
    slideStackMove: vi.fn((_moves: unknown[], onComplete?: () => void) => {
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
  const transcript = new TheRisingTranscriptRecorder(initial);
  const controller = new TheRisingTurnController({
    scene,
    renderer: renderer as never,
    animator: animator as never,
    getState: () => current,
    setState: (next) => {
      current = next;
    },
    onSpiritTurnSettled,
    transcript,
  });
  return {
    controller,
    renderer,
    animator,
    onSpiritTurnSettled,
    transcript,
    state: () => current,
    /** The recorded transcript event types, in order. */
    events: (): string[] => transcript.getTranscript().events.map((event) => event.type),
  };
}

type Harness = ReturnType<typeof makeHarness>;

/** The observable outcome of one action, for dispatch-vs-gesture parity. */
interface Outcome {
  readonly state: RisingState;
  readonly settles: number;
  readonly events: string[];
}

function outcome(harness: Harness): Outcome {
  return {
    state: harness.state(),
    settles: harness.onSpiritTurnSettled.mock.calls.length,
    events: harness.events(),
  };
}

/**
 * Compare a dispatched action with the equivalent gesture on a fresh harness.
 *
 * The two runs start from the same state, so "same transition, same undo step,
 * same transcript entry, same settle" is one deep equality plus the same undo
 * restoration (AC6). The presentation itself is inert in this harness, so the
 * flight/slide calls a full-motion run would make are pinned by the browser
 * spec; the controller seam they share is proven by the spies in each AC case.
 */
function expectParity(
  initial: RisingState,
  dispatch: (harness: Harness) => void,
  gesture: (harness: Harness) => void,
): void {
  const dispatched = makeHarness(initial);
  const gestured = makeHarness(initial);

  dispatch(dispatched);
  gesture(gestured);

  expect(outcome(dispatched)).toEqual(outcome(gestured));

  expect(dispatched.controller.undo()).toBe(true);
  expect(gestured.controller.undo()).toBe(true);
  expect(dispatched.state()).toEqual(gestured.state());
  expect(dispatched.state()).toEqual(initial);
}

describe('context-menu dispatch — routes through the gesture seams (AC1–AC4)', () => {
  it('dispatchHandPlay forwards to handleHandDrop and returns its result (AC1)', () => {
    const harness = makeHarness(handState());
    const expected = { legal: false, reason: 'seam result' } as const;
    const seam = vi.spyOn(harness.controller, 'handleHandDrop').mockReturnValue(expected);

    const result = harness.controller.dispatchHandPlay(0, 3);

    expect(seam).toHaveBeenCalledWith(0, 3);
    expect(result).toBe(expected);
  });

  it('dispatchHandDiscard forwards to handleDiscardDrop and returns its result (AC2)', () => {
    const harness = makeHarness(handState());
    const expected = { legal: true } as const;
    const seam = vi.spyOn(harness.controller, 'handleDiscardDrop').mockReturnValue(expected);

    const result = harness.controller.dispatchHandDiscard(0);

    expect(seam).toHaveBeenCalledWith(0);
    expect(result).toBe(expected);
  });

  it('dispatchStackMove resolves the adjacent slot through the move seam (AC3)', () => {
    const harness = makeHarness(stackState());
    const seam = vi
      .spyOn(harness.controller, 'handleBoardStackDrop')
      .mockReturnValue({ legal: true });

    // *Move up* is the next higher-numbered slot (index 2 → 3), drawn to the
    // right / a later time period, and *Move down* the next lower one (index
    // 2 → 1), drawn to the left / an earlier time period, per the producer's
    // correction on RISE-0MWJNMYZ4002CK5V.
    harness.controller.dispatchStackMove('player', 2, 'up');
    harness.controller.dispatchStackMove('player', 2, 'down');

    expect(seam).toHaveBeenNthCalledWith(1, 2, 3);
    expect(seam).toHaveBeenNthCalledWith(2, 2, 1);
  });

  it('dispatchStackRetire forwards the stack slot to the retire seam (AC4)', () => {
    const harness = makeHarness(stackState());

    const result = harness.controller.dispatchStackRetire('player', 2);

    expect(result.legal).toBe(true);
    expect(stackDepth(harness.state().board, 2, 'player')).toBe(0);
  });

  it('applies the same transition, undo step, transcript and settle as the gesture (AC6)', () => {
    expectParity(
      handState(),
      (harness) => expect(harness.controller.dispatchHandPlay(0, 0).legal).toBe(true),
      (harness) => expect(harness.controller.handleHandDrop(0, 0).legal).toBe(true),
    );
    expectParity(
      handState([HAND_CARD]),
      (harness) => expect(harness.controller.dispatchHandDiscard(0).legal).toBe(true),
      (harness) => expect(harness.controller.handleDiscardDrop(0).legal).toBe(true),
    );
    expectParity(
      stackState(),
      (harness) => expect(harness.controller.dispatchStackMove('player', 2, 'up').legal).toBe(true),
      (harness) => expect(harness.controller.handleBoardStackDrop(2, 3).legal).toBe(true),
    );
    expectParity(
      stackState(),
      (harness) => expect(harness.controller.dispatchStackRetire('player', 2).legal).toBe(true),
      (harness) => expect(harness.controller.handleRetireDrop(2).legal).toBe(true),
    );
  });
});

describe('context-menu dispatch — illegal actions toast and mutate nothing (AC5)', () => {
  it('refuses a play during the end-of-round resolution and toasts the reason', () => {
    const harness = makeHarness(handState());
    (harness.controller as unknown as { resolutionSequenceActive: boolean }).resolutionSequenceActive = true;
    const before = harness.state();

    const result = harness.controller.dispatchHandPlay(0, 0);

    expect(result.legal).toBe(false);
    if (result.legal) throw new Error('expected a rejection');
    expect(result.reason).toMatch(/resolution/);
    expect(harness.animator.rejectPlacement).toHaveBeenCalledWith(null, result.reason);
    expect(harness.state()).toBe(before);
  });

  it('refuses a card that has left the hand and toasts instead of acting on a stale menu', () => {
    const harness = makeHarness(handState());
    const before = harness.state();

    const result = harness.controller.dispatchHandPlay(7, 0);

    expect(result.legal).toBe(false);
    if (result.legal) throw new Error('expected a rejection');
    expect(result.reason).toMatch(/No card at hand slot 7/);
    expect(harness.animator.rejectPlacement).toHaveBeenCalledWith(null, result.reason);
    expect(harness.state()).toBe(before);
  });

  it('surfaces the discard seam rules reason while a previous discard is settling', () => {
    const harness = makeHarness(handState([HAND_CARD]));
    (harness.controller as unknown as { discardPresentationActive: boolean }).discardPresentationActive = true;
    const before = harness.state();

    const result = harness.controller.dispatchHandDiscard(0);

    expect(result.legal).toBe(false);
    if (result.legal) throw new Error('expected a rejection');
    expect(result.reason).toMatch(/still settling/);
    // `commitDiscard` toasts the rules reason; no sprite resolves, so the shake
    // target is undefined and the toast text still comes through verbatim.
    const calls = harness.animator.rejectPlacement.mock.calls;
    const toast = calls[calls.length - 1]?.[1];
    expect(toast).toBe(result.reason);
    expect(harness.state()).toBe(before);
  });

  it('rejects a menu move onto an occupied slot with the rules reason', () => {
    const harness = makeHarness(stackState({ blockSlot: 3 }));
    const before = harness.state();

    const result = harness.controller.dispatchStackMove('player', 2, 'up');

    expect(result.legal).toBe(false);
    if (result.legal) throw new Error('expected a rejection');
    expect(result.reason).toBeTruthy();
    expect(harness.animator.rejectPlacement).toHaveBeenCalledWith(null, result.reason);
    expect(harness.state()).toBe(before);
  });

  it('rejects a retire that the rules refuse and leaves the stack in place', () => {
    const base = stackState();
    const contested: RisingState = {
      ...base,
      board: base.board.map((slot, index) =>
        index === 2
          ? {
              player: slot.player,
              adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship', year: 1189 } as never],
            }
          : slot,
      ),
    };
    const harness = makeHarness(contested);
    const before = harness.state();

    const result = harness.controller.dispatchStackRetire('player', 2);

    expect(result.legal).toBe(false);
    if (result.legal) throw new Error('expected a rejection');
    expect(result.reason).toBeTruthy();
    expect(harness.animator.rejectPlacement).toHaveBeenCalled();
    expect(harness.state()).toBe(before);
  });

  it('refuses a move while a pending hand play owns the board gestures', () => {
    const harness = makeHarness(stackState({ hand: [OTHER_HAND_CARD] }));
    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    const before = harness.state();

    const result = harness.controller.dispatchStackMove('player', 2, 'up');

    expect(result.legal).toBe(false);
    if (result.legal) throw new Error('expected a rejection');
    expect(result.reason).toMatch(/hand selection/);
    expect(harness.animator.rejectPlacement).toHaveBeenCalledWith(null, result.reason);
    expect(harness.state()).toBe(before);
  });

  it('refuses a stack action aimed at a side the player cannot control', () => {
    const harness = makeHarness(stackState());
    const before = harness.state();

    const move = harness.controller.dispatchStackMove('adversary', 2, 'up');
    const retire = harness.controller.dispatchStackRetire('adversary', 2);

    for (const result of [move, retire]) {
      expect(result.legal).toBe(false);
      if (result.legal) throw new Error('expected a rejection');
      expect(result.reason).toBe(MENU_STACK_NOT_PLAYER_REASON);
    }
    expect(harness.animator.rejectPlacement).toHaveBeenCalledTimes(2);
    expect(harness.state()).toBe(before);
  });

  it('rejects a direction that would leave the timeline', () => {
    const first = makeHarness(stackState({ slot: 0 }));
    const firstBefore = first.state();

    // Nothing sits below slot 0...
    const belowFirst = first.controller.dispatchStackMove('player', 0, 'down');

    expect(belowFirst.legal).toBe(false);
    if (belowFirst.legal) throw new Error('expected a rejection');
    expect(first.animator.rejectPlacement).toHaveBeenCalledWith(null, belowFirst.reason);
    expect(first.state()).toBe(firstBefore);

    // ...nor above the last slot.
    const lastSlot = BOARD_SLOT_COUNT - 1;
    const last = makeHarness(stackState({ slot: lastSlot }));
    const lastBefore = last.state();

    const aboveLast = last.controller.dispatchStackMove('player', lastSlot, 'up');

    expect(aboveLast.legal).toBe(false);
    if (aboveLast.legal) throw new Error('expected a rejection');
    expect(last.animator.rejectPlacement).toHaveBeenCalledWith(null, aboveLast.reason);
    expect(last.state()).toBe(lastBefore);
  });
});
