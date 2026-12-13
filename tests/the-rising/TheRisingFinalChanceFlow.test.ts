/**
 * 1916: The Rising — the final chance **flow** suite
 * (parent RISE-0MX1TBYQ4005NWI3, child RISE-0MXM2152N007MH0G).
 *
 * The parent audit found the final-chance *decisions* well covered and the
 * final-chance *flow* not covered at all: nothing drove a real turn through the
 * end-of-turn settle after a non-slot-taking action, and nothing asserted the
 * no-ghost-turn wall end (`wallEnded === true`) at all. These specs close that
 * gap:
 *
 * 1. **A draw forfeits the final turn** — the real controller, driven through
 *    `handleDrawCard` with the draw-and-play ruleset off, ends the match on the
 *    existing composed outcome when the wall still stands.
 * 2. **A discard forfeits the final turn** — the same settle through
 *    `handleDiscardDrop`.
 * 3. **The harness end-of-turn step settles or continues** —
 *    `checkProgressiveEnd` (the exact decision every headless match takes)
 *    reports `survived` + `timeline-control` on a standing wall and `broken`
 *    with the grant cleared when the wall no longer stands.
 * 4. **No ghost turn** — a completed wall whose opponent can make no legal
 *    action ends immediately: `wallEnded` is true and no chance is due.
 *
 * No production behaviour is changed here: the rules, the controller and the
 * harness already implement the rule; these specs measure it.
 *
 * @module tests/the-rising/TheRisingFinalChanceFlow.test
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The controller/renderer/animator modules import Phaser and the shared `@ui`
// primitives, which cannot load in the Node unit project. Mock them exactly as
// the other controller suites do: the rules, state and command history stay
// real, and only inert display primitives are stubbed.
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
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import {
  evaluateMatchOutcome,
  evaluateProgressiveEndCondition,
} from '../../src/TheRisingRules';
import {
  TheRisingTurnController,
  type RisingTurnControllerOptions,
} from '../../src/scenes/TheRisingTurnController';
import {
  resetDrawAndPlayOverride,
  setDrawAndPlayOverride,
} from '../../src/TheRisingDrawAndPlay';
import {
  resetTimelineVictoryOverride,
  setTimelineVictoryOverride,
} from '../../src/TheRisingTimelineVictory';
import { checkProgressiveEnd } from './risingMatchHarness';

/** A shipped player figure, playable and discardable by id. */
const PLAYER_CARD = 'diarmait-mac-murchada';
/** A second shipped player figure, used as the draw-deck top. */
const PLAYER_DECK_TOP = 'ruaidri-ua-conchobair';
/** One further deck card, so an explicit starting hand never starves the deck. */
const SECOND_DECK_CARD = 'aoife-mac-murrough';
/** The adversary card that completes the wall in slot 0. */
const WALL_ADVERSARY = 'strongbow';

/** One empty shared-board slot. */
const EMPTY_SLOT: BoardSlot = { player: [], adversary: [] };

/**
 * An adversary **whole-timeline wall**: one adversary card in every slot, with
 * the player owed the single final turn (the persisted grant).
 *
 * The player is behind on victory points and well ahead on them in the two
 * forfeit specs, so the settle can only be timeline control.
 */
function adversaryWallState(options: { readonly playerVp?: number } = {}): RisingState {
  const board: BoardSlot[] = Array.from({ length: BOARD_SLOT_COUNT }, (_unused, slot) => ({
    player: [],
    adversary: [{ adversaryId: slot === 0 ? WALL_ADVERSARY : `wall-${slot}`, eraId: 'norman-lordship' }],
  }));
  return {
    ...createInitialState({
      seed: 'final-chance-flow',
      startingHand: [PLAYER_CARD],
      // The state builder slices the deck by the starting-hand size, so the deck
      // carries one card beyond the hand for the draw spec to actually draw.
      drawDeck: [PLAYER_DECK_TOP, SECOND_DECK_CARD],
      adversaryHand: [],
      adversaryDeck: ['robert-fitzstephen'],
    }),
    board,
    playerVp: options.playerVp ?? 9,
    adversaryVp: 0,
    finalChance: { wallSide: 'adversary', side: 'player', turn: 0 },
  };
}

/** A player **whole-timeline wall** with the adversary owed the final turn. */
function playerWallState(
  options: { readonly brokenSlot?: number } = {},
): RisingState {
  const board: BoardSlot[] = Array.from({ length: BOARD_SLOT_COUNT }, (_unused, slot) => {
    if (slot === options.brokenSlot) return EMPTY_SLOT;
    return {
      player: [{ spiritId: `player-${slot}`, eraId: 'norman-lordship', year: 1200 }],
      adversary: [],
    };
  });
  return {
    ...createInitialState({
      seed: 'final-chance-harness',
      startingHand: [],
      drawDeck: [PLAYER_DECK_TOP],
      adversaryHand: ['robert-fitzstephen'],
      adversaryDeck: ['king-john'],
    }),
    board,
    finalChance: { wallSide: 'player', side: 'adversary', turn: 0 },
  };
}

/** A controller over a fixed state, with inert display primitives only. */
function makeController(initial: RisingState): {
  readonly controller: TheRisingTurnController;
  readonly state: RisingState;
  readonly onGameEnd: ReturnType<typeof vi.fn>;
} {
  let current = initial;
  const onGameEnd = vi.fn();
  const renderer = {
    setState: vi.fn(),
    refreshAll: vi.fn(),
    applyHandDepths: vi.fn(),
    clearCardRaise: vi.fn(),
    boardCardSlotIndex: vi.fn(() => undefined),
    boardRow: vi.fn(() => []),
    getLayout: () => ({
      drawDeck: { center: { x: 0, y: 0 } },
      discard: { center: { x: 100, y: 100 } },
      adversaryDeck: { center: { x: 200, y: 0 } },
      adversaryDiscard: { center: { x: 300, y: 100 } },
      hand: { center: { x: 0, y: 400 } },
      adversaryHand: { center: { x: 0, y: 40 } },
      arena: {
        backdrop: { center: { x: 640, y: 360 }, bounds: { x: 0, y: 0, width: 1280, height: 720 } },
        adversaryRow: { center: { x: 640, y: 120 } },
        playerRow: { center: { x: 640, y: 500 } },
      },
    }),
    boardSlots: () =>
      Array.from({ length: BOARD_SLOT_COUNT }, (_unused, index) => ({
        x: index * 100,
        y: 300,
      })),
    handView: {
      getBasePosition: (index: number) => ({ x: index * 60, y: 400 }),
      getSprites: () => [],
      getSpriteFor: () => undefined,
      on: vi.fn(),
      off: vi.fn(),
    },
    adversaryHandView: {
      getBasePosition: () => undefined,
      getSprites: () => [],
      on: vi.fn(),
      off: vi.fn(),
    },
    // A headless renderer: every card flight settles on the commit tick, so the
    // end-of-turn check runs synchronously inside the action.
    findSpiritSprite: () => undefined,
    findAdversarySprite: () => undefined,
    findBoardCard: () => undefined,
    findBoardCardAtSlot: () => undefined,
    createDiscardFlightGhost: () => undefined,
    createMomentDiscardFlightGhost: () => undefined,
    createDisposalFlightGhost: () => undefined,
    createAdversaryDiscardFlightGhost: () => undefined,
    holdDiscardPile: vi.fn(),
    releaseDiscardPile: vi.fn(),
    setHandSelection: vi.fn(),
    clearHandSelection: vi.fn(),
    setCompatibleHandHighlight: vi.fn(),
    clearCompatibleHandHighlight: vi.fn(),
    highlightDropSlotsForSelection: vi.fn(),
    clearBoardSlotHighlights: vi.fn(),
    setBoardSlotHighlights: vi.fn(),
    setTimelineSelection: vi.fn(),
    setBoardFaceOffMarker: vi.fn(),
    clearFaceOffIndications: vi.fn(),
    showFaceOffIndication: vi.fn(() => ({ container: {} })),
    showBothCardVpIndication: vi.fn(() => ({ container: {} })),
    showTimelineShiftIndication: vi.fn(() => ({ container: {}, label: {} })),
    repaintCardStrength: vi.fn(),
    detachBoardCardById: vi.fn(),
    setBoardStackSelection: vi.fn(),
    revealArenaBackdrop: vi.fn((settled?: () => void) => settled?.()),
    hideArenaBackdrop: vi.fn((settled?: () => void) => settled?.()),
    showAdversaryCardBack: vi.fn(),
    contextMenuForBoardCard: vi.fn(),
    contextMenuForHand: vi.fn(),
    get adversaryFacesHidden(): boolean {
      return true;
    },
    showFinalChanceIndication: vi.fn(),
    clearFinalChanceIndication: vi.fn(),
    showSpiritCardBack: vi.fn(),
    showSpiritFace: vi.fn(),
    showTypewriterMessage: vi.fn(),
  };
  const animator = {
    reducedMotion: false,
    rejectPlacement: vi.fn(),
    playGameResult: vi.fn(),
    dealFromMarket: vi.fn((beat: { onReveal?: () => void; onComplete?: () => void }) => {
      beat.onReveal?.();
      beat.onComplete?.();
    }),
    discardToPile: vi.fn(),
    placeOnBoard: vi.fn(),
  };
  const scene = {
    time: { delayedCall: vi.fn((_offset: number, fn: () => void) => fn()) },
    tweens: { add: vi.fn() },
    add: {
      zone: () => ({
        setInteractive: vi.fn().mockReturnThis(),
        setRectangleDropZone: vi.fn().mockReturnThis(),
        setName: vi.fn().mockReturnThis(),
        on: vi.fn().mockReturnThis(),
        off: vi.fn().mockReturnThis(),
        destroy: vi.fn(),
      }),
    },
  } as never;
  const options: RisingTurnControllerOptions = {
    scene,
    renderer: renderer as never,
    animator: animator as never,
    getState: () => current,
    setState: (next: RisingState) => {
      current = next;
    },
    onGameEnd,
  };
  const controller = new TheRisingTurnController(options);
  return {
    controller,
    get state(): RisingState {
      return current;
    },
    onGameEnd,
  };
}

/** The composed outcome the settled match must report. */
function settledOutcome(state: RisingState): ReturnType<typeof evaluateMatchOutcome> {
  return evaluateMatchOutcome(state, { timelineVictory: true });
}

beforeEach(() => {
  setTimelineVictoryOverride(true);
});

afterEach(() => {
  resetTimelineVictoryOverride();
  resetDrawAndPlayOverride();
});

describe('a non-slot-taking final turn forfeits at the end of that turn', () => {
  it('AC1 — drawing forfeits: the wall stands and the wall-builder wins on timeline control', () => {
    // The legacy draw settles the turn on the draw itself (draw-and-play off), so
    // the forfeit is observed without a follow-up action.
    setDrawAndPlayOverride(false);
    const harness = makeController(adversaryWallState({ playerVp: 9 }));

    expect(harness.controller.handleDrawCard().legal).toBe(true);

    // The final turn took no slot, so the adversary's wall still stands and the
    // match settles through the existing composed outcome — despite the player's
    // large victory-point lead.
    expect(harness.state.gameOver).toBe(true);
    expect(harness.state.phase).toBe('game-over');
    // The draw was the whole action: the deck's front card changed hands and
    // took no slot (the state builder slices the deck by the starting-hand size,
    // so the effective front is the second card listed).
    expect(harness.state.hand).toEqual([PLAYER_CARD, SECOND_DECK_CARD]);
    expect(harness.state.board.every((slot) => slot.player.length === 0)).toBe(true);
    const outcome = settledOutcome(harness.state);
    expect(outcome.winner).toBe('adversary');
    expect(outcome.decidedBy).toBe('timeline-control');
    expect(harness.onGameEnd).toHaveBeenCalledTimes(1);
  });

  it('AC2 — discarding forfeits: the wall stands and the wall-builder wins on timeline control', () => {
    const harness = makeController(adversaryWallState({ playerVp: 9 }));

    expect(harness.controller.handleDiscardDrop(0).legal).toBe(true);

    expect(harness.state.gameOver).toBe(true);
    expect(harness.state.phase).toBe('game-over');
    // The card left the hand as the turn's single action and took no slot.
    expect(harness.state.hand).toEqual([]);
    expect(harness.state.board.every((slot) => slot.player.length === 0)).toBe(true);
    const outcome = settledOutcome(harness.state);
    expect(outcome.winner).toBe('adversary');
    expect(outcome.decidedBy).toBe('timeline-control');
    expect(harness.onGameEnd).toHaveBeenCalledTimes(1);
  });
});

describe('the harness end-of-turn step', () => {
  it('AC3 — a standing wall survives the final turn and settles on timeline control', () => {
    const step = checkProgressiveEnd(playerWallState());

    expect(step.over).toBe(true);
    expect(step.endReason).toBe('timeline-control');
    expect(step.finalChanceEvent).toBe('survived');
    expect(step.state.gameOver).toBe(true);
    expect(step.state.phase).toBe('game-over');
    // The surviving wall decides the match on timeline control, never on VP.
    expect(evaluateMatchOutcome(step.state, { timelineVictory: true }).decidedBy).toBe(
      'timeline-control',
    );
  });

  it('AC3 — a broken wall clears the grant and play continues', () => {
    const step = checkProgressiveEnd(playerWallState({ brokenSlot: 2 }));

    expect(step.over).toBe(false);
    expect(step.endReason).toBeNull();
    expect(step.finalChanceEvent).toBe('broken');
    expect(step.state.finalChance).toBeNull();
    expect(step.state.gameOver).toBe(false);
  });
});

describe('no ghost turn', () => {
  it('AC4 — a completed wall whose opponent cannot act ends immediately', () => {
    // The wall-builder still holds a card, so it is the **opponent** that is
    // immobile: no empty final turn is granted.
    const wall = playerWallState();
    const state: RisingState = {
      ...wall,
      finalChance: null,
      hand: [PLAYER_CARD],
      adversaryHand: [],
      adversaryDeck: [],
    };

    const end = evaluateProgressiveEndCondition(state);

    expect(end.adversaryImmobile).toBe(true);
    expect(end.controllingSide).toBe('player');
    expect(end.wallEnded).toBe(true);
    expect(end.finalChanceDue).toBe(false);
    expect(end.over).toBe(true);

    // The harness step agrees: the match ends on timeline control with no grant
    // and no final-chance event.
    const step = checkProgressiveEnd(state);
    expect(step.over).toBe(true);
    expect(step.endReason).toBe('timeline-control');
    expect(step.finalChanceEvent).toBeNull();
    expect(step.state.finalChance).toBeNull();
  });
});
