/**
 * 1916: The Rising — the resolution gate release is driven by the arena tail
 * (RISE-0MXAV59A5008X14P, parent RISE-0MXAQY9PE0073DDA AC1/AC2/AC4/AC5).
 *
 * The gate used to open on a fixed {@link cascadeReleaseOffset}, so a long duel
 * exit plus the stage clear could still be playing when the adversary round
 * began. This suite pins the new hook: the **last** cascade step's arena stage
 * clear owns the release, while a renderer that cannot stage the arena keeps the
 * derived offset and reduced motion releases on the same tick.
 *
 * The harness drives the **real** rules, state, cascade and command history; only
 * the renderer/animator display primitives are inert doubles. `stageReveal` and
 * `duelPairs` settle synchronously, and `stageClear` hands its completion hook
 * back to the spec so the release can be observed mid-tail — exactly the window
 * the bug lived in.
 *
 * @module tests/the-rising/TheRisingGateRelease.test
 */
import { describe, expect, it, vi } from 'vitest';

// The controller/renderer/animator modules import Phaser and the shared `@ui`
// primitives, which cannot load in the Node unit project. Mock them exactly as
// the other controller suites do: the pure rules stay real and only inert
// display primitives are stubbed.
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
  type RisingState,
} from '../../src/TheRisingState';
import {
  RISING_CASCADE_HOLD,
  cascadeReleaseOffset,
} from '../../src/scenes/TheRisingAnimator';
import {
  THE_RISING_LAYOUT,
  THE_RISING_VIEWPORT,
  createTheRisingLayout,
} from '../../src/scenes/TheRisingLayoutAdapter';
import { TheRisingTurnController } from '../../src/scenes/TheRisingTurnController';
import {
  resetSlot0ShiftOverride,
  setSlot0ShiftOverride,
} from '../../src/TheRisingSlot0Shift';
import {
  ARENA_FIXTURE_SLOT,
  arenaTieState,
  arenaWonState,
} from './arenaStandOffFixtures';

const EMPTY_SLOT = { player: [], adversary: [] } as const;

/**
 * A two-step cascade. Slot 0 is a 3:3 tie (john-de-courcy vs king-john), so
 * both slot-0 stacks leave and the slot-2 pair (hugh-de-lacy vs
 * william-de-burgh) compacts into slot 0 and re-contests. Slot 1 stays empty so
 * no adjacent supporter changes either contest.
 */
function cascadeState(): RisingState {
  const base = createInitialState({
    seed: 'gate-release-cascade',
    drawDeck: ['art-macmurrough-kavanagh'],
    startingHand: [],
    adversaryDeck: ['robert-fitzstephen'],
    adversaryHand: [],
  });
  return {
    ...base,
    board: [
      { player: [], adversary: [{ adversaryId: 'king-john', eraId: 'norman-lordship' }] },
      { ...EMPTY_SLOT },
      {
        player: [{ spiritId: 'hugh-de-lacy', eraId: 'norman-lordship', year: 1176 }],
        adversary: [{ adversaryId: 'william-de-burgh', eraId: 'norman-lordship' }],
      },
      { ...EMPTY_SLOT },
      { ...EMPTY_SLOT },
    ],
    hand: ['john-de-courcy'],
    playerVp: 0,
    adversaryVp: 0,
  };
}

interface Timer {
  readonly offset: number;
  readonly fn: () => void;
  fired: boolean;
}

interface Flight {
  readonly onComplete?: () => void;
}

interface HarnessOptions {
  readonly reducedMotion?: boolean;
  /** `false` models a headless/replay renderer with no arena to paint. */
  readonly arena?: boolean;
  /**
   * Confirmation hook installed on the controller. Omitted leaves the
   * controller hookless, so contested plays commit directly.
   */
  readonly onFaceOffConfirmation?: (request: unknown) => Promise<boolean> | boolean;
}

/**
 * A voided slot: a player and adversary stack that cannot coexist, so the
 * resolver returns zero steps. Hugh O'Neill coexists with the adversary, so the
 * provisional play is legal and opens the confirmation gate.
 */
function voidedSlotState(): RisingState {
  const base = createInitialState({
    seed: 'gate-release-voided',
    drawDeck: ['cathal-crobhdearg'],
    startingHand: [],
    adversaryDeck: ['maurice-fitzgerald-offaly'],
    adversaryHand: [],
  });
  return {
    ...base,
    board: [
      { player: [], adversary: [] },
      { player: [], adversary: [] },
      {
        player: [
          { spiritId: 'sorley-boy-macdonnell', eraId: 'gaelic-resurgence', year: 1505 },
        ],
        adversary: [{ adversaryId: 'james-ussher', eraId: 'plantation-cromwell' }],
      },
      { player: [], adversary: [] },
      { player: [], adversary: [] },
    ],
    hand: ['hugh-oneill', 'grace-omalley'],
    playerVp: 0,
    adversaryVp: 0,
  };
}

/**
 * A controller harness whose arena beats are spec-controllable.
 *
 * `stageReveal` and `duelPairs` settle immediately (the reveal and the duel are
 * not the release hook). `stageClear` records its completion hook so a spec can
 * hold the tail open, exactly as a full-motion tween would. A non-arena renderer
 * omits the bands/backdrop hooks, forcing the static settlement path.
 */
function makeHarness(initial: RisingState, options: HarnessOptions = {}) {
  const reducedMotion = options.reducedMotion ?? false;
  const arena = options.arena ?? true;
  const onFaceOffConfirmation = options.onFaceOffConfirmation;
  let current = initial;

  const timers: Timer[] = [];
  const flights: Flight[] = [];
  const pendingStageClears: Array<(() => void) | undefined> = [];
  const gateReleases: number[] = [];

  const layout = createTheRisingLayout(THE_RISING_LAYOUT, THE_RISING_VIEWPORT);
  const arenaBands = {
    adversaryRow: layout.arena.adversaryRow,
    playerRow: layout.arena.playerRow,
  };
  const sprites = new Map<string, { x: number; y: number }>();
  const ghost = { x: 0, y: 0, alpha: 1, scaleX: 1, destroy: vi.fn(), setPosition: vi.fn() };

  const renderer = {
    setState: vi.fn(),
    refreshAll: vi.fn(),
    applyHandDepths: vi.fn(),
    clearCardRaise: vi.fn(),
    boardCardSlotIndex: vi.fn(() => 0),
    boardRow: vi.fn(() => []),
    getLayout: () => ({
      drawDeck: { center: { x: 0, y: 0 } },
      discard: { center: { x: 0, y: 0 } },
      adversaryDeck: { center: { x: 0, y: 0 } },
      adversaryDiscard: { center: { x: 0, y: 0 } },
      hand: { center: { x: 0, y: 0 } },
      adversaryHand: { center: { x: 0, y: 0 } },
      ...(arena
        ? {
            arena: {
              backdrop: {
                center: { x: 640, y: 360 },
                bounds: { x: 0, y: 0, width: 1280, height: 720 },
              },
              adversaryRow: arenaBands.adversaryRow,
              playerRow: arenaBands.playerRow,
            },
          }
        : {}),
    }),
    ...(arena
      ? {
          revealArenaBackdrop: vi.fn((settled?: () => void) => settled?.()),
          hideArenaBackdrop: vi.fn((settled?: () => void) => settled?.()),
        }
      : {}),
    boardSlots: () =>
      Array.from({ length: BOARD_SLOT_COUNT }, (_slot, index) => ({ x: index * 100, y: 300 })),
    handView: {
      getBasePosition: (index: number) => ({ x: 120 + index * 140, y: 620 }),
      getSprites: () => [],
      getSpriteFor: () => undefined,
    },
    adversaryHandView: {
      getBasePosition: (index: number) => ({ x: 40 + index * 10, y: 120 }),
      getSprites: () => [],
    },
    get adversaryFacesHidden(): boolean {
      return true;
    },
    findSpiritSprite: (zone: 'hand' | 'board', cardId: string) => {
      if (zone !== 'board') return undefined;
      const key = `player:${cardId}`;
      let sprite = sprites.get(key);
      if (!sprite) {
        sprite = { x: 220, y: 300 };
        sprites.set(key, sprite);
      }
      return sprite;
    },
    findAdversarySprite: () => ({ x: 512, y: 134 }),
    findBoardCard: () => undefined,
    findBoardCardAtSlot: (side: 'player' | 'adversary', cardId: string) => {
      const key = `${side}:${cardId}`;
      let sprite = sprites.get(key);
      if (!sprite) {
        sprite = { x: 220, y: 300 };
        sprites.set(key, sprite);
      }
      return { slotIndex: 0, sprite };
    },
    createDisposalFlightGhost: (
      _side: 'player' | 'adversary',
      _cardId: string,
      source: { x: number; y: number },
    ) => ({ x: source.x, y: source.y, alpha: 1, scaleX: 1, destroy: vi.fn() }),
    createDiscardFlightGhost: vi.fn(() => ghost),
    createAdversaryDiscardFlightGhost: vi.fn(() => ghost),
    createMomentDiscardFlightGhost: vi.fn(() => ghost),
    detachBoardCard: () => undefined,
    detachBoardCardById: () => undefined,
    repaintCardStrength: vi.fn(),
    getDuelCardStrength: vi.fn(() => undefined),
    setBoardFaceOffMarker: vi.fn(),
    showSpiritCardBack: vi.fn(),
    showAdversaryCardBack: vi.fn(),
    showSpiritFace: vi.fn(),
    showFaceOffIndication: vi.fn(() => ({ container: {} })),
    showBothCardVpIndication: vi.fn(() => ({ container: {} })),
    showTimelineShiftIndication: vi.fn(() => ({ container: {}, label: {} })),
    clearFaceOffIndications: vi.fn(),
    holdDiscardPile: vi.fn(),
    releaseDiscardPile: vi.fn(),
    setBoardSlotHighlights: vi.fn(),
    clearBoardSlotHighlights: vi.fn(),
    setBoardStackSelection: vi.fn(),
    clearBoardStackSelection: vi.fn(),
    getBoardStackSelection: vi.fn(() => null),
    setHandSelection: vi.fn(),
    clearHandSelection: vi.fn(),
    setCompatibleHandHighlight: vi.fn(),
    clearCompatibleHandHighlight: vi.fn(),
    playerVpText: { x: 0, y: 0, text: '' },
    adversaryVpText: { x: 0, y: 0, text: '' },
  };

  const animator = {
    reducedMotion,
    stageReveal: vi.fn((beat: {
      revealBackdrop?: (settled: () => void) => void;
      onComplete?: () => void;
    }) => {
      beat.revealBackdrop?.(() => undefined);
      beat.onComplete?.();
    }),
    duelPairs: vi.fn((beat: { onComplete?: () => void }) => {
      beat.onComplete?.();
    }),
    stageClear: vi.fn((beat: {
      hideBackdrop?: (settled: () => void) => void;
      onComplete?: () => void;
    }) => {
      beat.hideBackdrop?.(() => undefined);
      if (reducedMotion) {
        beat.onComplete?.();
        return;
      }
      // Hold the tail open so the spec owns the release window.
      pendingStageClears.push(beat.onComplete);
    }),
    dealFromMarket: vi.fn(),
    dealAdversaryCard: vi.fn(),
    placeOnBoard: vi.fn((flight: { onComplete?: () => void }) => {
      flights.push({ onComplete: flight.onComplete });
      return {};
    }),
    placeAdversaryOnBoard: vi.fn(),
    rejectPlacement: vi.fn(),
    revealFaceOffIndication: vi.fn(),
    popVp: vi.fn(),
    attackCard: vi.fn((beat: { onComplete?: () => void }) => {
      beat.onComplete?.();
    }),
    playGameResult: vi.fn(),
    shiftTimelineCards: vi.fn(),
    crumbleCards: vi.fn((_cards: readonly unknown[], onComplete?: () => void) => {
      onComplete?.();
    }),
    duelExchange: vi.fn((beat: { onComplete?: () => void }) => {
      beat.onComplete?.();
    }),
    discardToPile: vi.fn(() => ({ tween: { stop: vi.fn() }, landing: undefined })),
    beginDragFan: vi.fn(),
    endDragFan: vi.fn(),
    moveDragFan: vi.fn(),
    slideStackMove: vi.fn(),
    stageSupportPreview: vi.fn(
      (_moves: readonly unknown[], onComplete?: () => void) => {
        onComplete?.();
      },
    ),
    cancelSupportPreview: vi.fn(),
    returnSupportPreview: vi.fn(
      (_moves: readonly unknown[], onComplete?: () => void) => {
        onComplete?.();
      },
    ),
  };

  const scene = {
    time: {
      delayedCall: vi.fn((offset: number, fn: () => void) => {
        timers.push({ offset, fn, fired: false });
      }),
    },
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

  const controller = new TheRisingTurnController({
    scene,
    renderer: renderer as never,
    animator: animator as never,
    getState: () => current,
    setState: (next) => {
      current = next;
    },
    onStateSettled: vi.fn(),
    onResolutionSequenceReleased: vi.fn(() => {
      gateReleases.push(timers.length);
    }),
    ...(onFaceOffConfirmation ? { onFaceOffConfirmation } : {}),
  });

  const fireOffset = (offset: number): boolean => {
    const timer = timers.find((candidate) => candidate.offset === offset && !candidate.fired);
    if (!timer) return false;
    timer.fired = true;
    timer.fn();
    return true;
  };

  return {
    controller,
    animator,
    renderer,
    flights,
    timers,
    get current(): RisingState {
      return current;
    },
    gateReleaseCount: (): number => gateReleases.length,
    pendingTimers: (): number[] => timers.filter((timer) => !timer.fired).map((t) => t.offset),
    fireOffset,
    fireAllTimers: (): void => {
      for (let guard = 0; guard < 32; guard += 1) {
        const timer = timers.find((candidate) => !candidate.fired);
        if (!timer) return;
        timer.fired = true;
        timer.fn();
      }
    },
    /** Complete the oldest stage clear the spec has not yet fired. */
    completeStageClear: (): boolean => {
      const index = pendingStageClears.findIndex((entry) => typeof entry === 'function');
      if (index === -1) return false;
      const onComplete = pendingStageClears[index]!;
      pendingStageClears[index] = undefined;
      onComplete();
      return true;
    },
    /** Complete the oldest stage clear, firing its hook twice (duplicate). */
    completeStageClearTwice: (): boolean => {
      const index = pendingStageClears.findIndex((entry) => typeof entry === 'function');
      if (index === -1) return false;
      const onComplete = pendingStageClears[index]!;
      pendingStageClears[index] = undefined;
      onComplete();
      onComplete();
      return true;
    },
    pendingStageClearCount: (): number =>
      pendingStageClears.filter((entry) => typeof entry === 'function').length,
  };
}

type Harness = ReturnType<typeof makeHarness>;

/** Land the contested placement flight and open the cascade's hold beat. */
function landContestedPlay(harness: Harness): void {
  expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
  expect(harness.controller.handleBoardSlotClick(ARENA_FIXTURE_SLOT).legal).toBe(true);
  const flight = harness.flights[0];
  expect(flight, 'the contested placement flies').toBeDefined();
  flight!.onComplete?.();
  expect(harness.fireOffset(RISING_CASCADE_HOLD), 'the hold opens the cascade').toBe(true);
}

/** Land a slot-0 contested play that resolves a two-step cascade. */
function landCascadePlay(harness: Harness): void {
  expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
  expect(harness.controller.handleBoardSlotClick(0).legal).toBe(true);
  const flight = harness.flights[0];
  expect(flight, 'the contested placement flies').toBeDefined();
  flight!.onComplete?.();
  expect(harness.fireOffset(RISING_CASCADE_HOLD), 'the hold opens the cascade').toBe(true);
}

describe('resolution gate release follows the arena tail (RISE-0MXAV59A5008X14P)', () => {
  it('holds the gate past the fixed cascade offset and releases on the last stage clear (AC1)', () => {
    const harness = makeHarness(arenaWonState());
    landContestedPlay(harness);

    // The cascade scheduled its step beat and the static fallback. The step has
    // not painted yet, so the gate is held from the commit.
    expect(harness.controller.isResolutionSequencePlaying).toBe(true);
    expect(harness.pendingStageClearCount()).toBe(0);

    // Paint the step: its arena reveal, duels and stage clear all run, but the
    // stage clear's completion hook is held open.
    expect(harness.fireOffset(0), 'the first step beat starts the arena').toBe(true);
    expect(harness.pendingStageClearCount()).toBe(1);
    expect(harness.controller.isResolutionSequencePlaying).toBe(true);
    expect(harness.gateReleaseCount()).toBe(0);

    // The old fixed offset must not release: the arena tail owns the gate.
    expect(cascadeReleaseOffset(1), 'the fixed offset is below the arena tail')
      .toBeGreaterThan(0);
    expect(harness.fireOffset(cascadeReleaseOffset(1)), 'the fallback fires').toBe(true);
    expect(harness.controller.isResolutionSequencePlaying).toBe(true);
    expect(harness.gateReleaseCount()).toBe(0);

    // The last stage clear settles: the release now runs, exactly once.
    expect(harness.completeStageClear(), 'the stage clear completes').toBe(true);
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
    expect(harness.gateReleaseCount()).toBe(1);

    // A duplicate completion cannot release again.
    expect(harness.completeStageClear()).toBe(false);
    expect(harness.gateReleaseCount()).toBe(1);
  });

  it('releases at cascadeReleaseOffset when the renderer cannot stage the arena (AC2)', () => {
    const harness = makeHarness(arenaWonState(), { arena: false });
    landContestedPlay(harness);

    // The step paints statically: no arena beat runs, and the gate stays held
    // until the derived offset.
    expect(harness.fireOffset(0), 'the first step beat paints the settled board').toBe(true);
    expect(harness.animator.stageReveal).not.toHaveBeenCalled();
    expect(harness.animator.stageClear).not.toHaveBeenCalled();
    expect(harness.pendingStageClearCount()).toBe(0);
    expect(harness.controller.isResolutionSequencePlaying).toBe(true);

    // The derived offset releases the gate on the static path.
    expect(harness.fireOffset(cascadeReleaseOffset(1)), 'the static release fires').toBe(true);
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
    expect(harness.gateReleaseCount()).toBe(1);
  });

  it('settles a drawn step statically and releases the gate when there is no arena (draw AC)', () => {
    // RISE-0MX0HVOMS0079JFA (child RISE-0MX0ONWEH002F399): a **draw** must keep
    // the headless/replay settlement — no arena beat, no new travel — and still
    // release the resolution gate on the derived offset. The decided fixture
    // covers the shape; this pins the tie's own record.
    const harness = makeHarness(arenaTieState(), { arena: false });
    landContestedPlay(harness);

    // The drawn step paints the settled board and stages nothing: no reveal, no
    // duel, no clear — so the gate stays held until the derived offset.
    expect(harness.fireOffset(0), 'the drawn step paints the settled board').toBe(true);
    expect(harness.animator.stageReveal).not.toHaveBeenCalled();
    expect(harness.animator.duelPairs).not.toHaveBeenCalled();
    expect(harness.animator.stageClear).not.toHaveBeenCalled();
    expect(harness.pendingStageClearCount()).toBe(0);
    expect(harness.controller.isResolutionSequencePlaying).toBe(true);

    // The draw settles both tied stacks and awards no VP…
    expect(harness.current.board[ARENA_FIXTURE_SLOT]?.player ?? []).toEqual([]);
    expect(harness.current.board[ARENA_FIXTURE_SLOT]?.adversary ?? []).toEqual([]);
    expect(harness.current.playerVp).toBe(0);
    expect(harness.current.adversaryVp).toBe(0);

    // …and the derived offset releases the gate exactly once.
    expect(harness.fireOffset(cascadeReleaseOffset(1)), 'the static release fires').toBe(true);
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
    expect(harness.gateReleaseCount()).toBe(1);
  });

  it('releases on the same tick under reduced motion (AC3)', () => {
    const harness = makeHarness(arenaWonState(), { reducedMotion: true });

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(ARENA_FIXTURE_SLOT).legal).toBe(true);

    // The reduced-motion arena still stages statically, and its synchronous
    // stage clear releases the gate before the commit returns.
    expect(harness.animator.stageReveal).toHaveBeenCalled();
    expect(harness.animator.stageClear).toHaveBeenCalled();
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
    expect(harness.gateReleaseCount()).toBe(1);
    expect(harness.pendingTimers()).toEqual([]);
  });

  it('holds the gate until the final step of a multi-step cascade settles (AC4)', () => {
    // A slot-0 shift is the only cascade trigger, and it ships behind the
    // build-time flag; enable it for this one cascade.
    setSlot0ShiftOverride(true);
    try {
      const harness = makeHarness(cascadeState());
      landCascadePlay(harness);

      expect(harness.controller.lastImmediateResolution?.steps).toHaveLength(2);
      expect(harness.controller.isResolutionSequencePlaying).toBe(true);

      // Step 0 settles its own arena tail, but it is not the last step: the
      // gate stays held.
      expect(harness.fireOffset(0), 'step 0 starts').toBe(true);
      expect(harness.pendingStageClearCount(), 'step 0 waits on its stage clear').toBe(1);
      expect(harness.completeStageClear(), 'step 0 stage clear completes').toBe(true);
      expect(harness.controller.isResolutionSequencePlaying).toBe(true);
      expect(harness.gateReleaseCount()).toBe(0);

      // Step 1 starts and its stage clear is what releases the gate.
      expect(harness.fireOffset(1800), 'step 1 starts').toBe(true);
      expect(harness.pendingStageClearCount(), 'step 1 waits on its stage clear').toBe(1);
      expect(harness.controller.isResolutionSequencePlaying).toBe(true);
      expect(harness.completeStageClear(), 'step 1 stage clear completes').toBe(true);
      expect(harness.controller.isResolutionSequencePlaying).toBe(false);
      expect(harness.gateReleaseCount()).toBe(1);
    } finally {
      resetSlot0ShiftOverride();
    }
  });
});

/** Let an already-resolved confirmation promise drain its continuation. */
async function drainConfirmation(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('resolution gate release on every confirmed contest (RISE-0MY6734P7003EDQV)', () => {
  it('releases the gate once on a confirmed zero-step cascade and accepts the next action', async () => {
    const onFaceOffConfirmation = vi.fn(() => Promise.resolve(true));
    const harness = makeHarness(voidedSlotState(), { onFaceOffConfirmation });

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(
      harness.controller.handleBoardSlotClick(2).legal,
      'the provisional play opens the confirmation gate',
    ).toBe(true);
    expect(onFaceOffConfirmation).toHaveBeenCalledTimes(1);
    expect(harness.controller.isResolutionSequencePlaying, 'the gate is held pending the choice')
      .toBe(true);

    await drainConfirmation();

    expect(harness.controller.lastImmediateResolution?.steps, 'the slot voids to zero steps')
      .toHaveLength(0);
    expect(harness.controller.isResolutionSequencePlaying, 'the zero-step cascade releases the gate')
      .toBe(false);
    expect(harness.gateReleaseCount(), 'the release hook fires exactly once').toBe(1);
    expect(harness.pendingTimers(), 'no beat timers are left pending').toEqual([]);

    const followUp = harness.controller.handleHandCardClick(0);
    expect(followUp.legal, followUp.legal ? '' : followUp.reason).toBe(true);
  });

  it('releases the same zero-step path without an onFaceOffConfirmation hook', () => {
    const harness = makeHarness(voidedSlotState());

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);
    expect(harness.controller.lastImmediateResolution?.steps).toHaveLength(0);
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
    // The gate was never held, so no release notification is claimed.
    expect(harness.gateReleaseCount()).toBe(0);

    const followUp = harness.controller.handleHandCardClick(0);
    expect(followUp.legal, followUp.legal ? '' : followUp.reason).toBe(true);
  });

  it('releases the gate once when the player chooses No', async () => {
    const harness = makeHarness(voidedSlotState(), {
      onFaceOffConfirmation: () => false,
    });
    const before = harness.current;

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);
    expect(harness.controller.isResolutionSequencePlaying).toBe(true);

    await drainConfirmation();

    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
    expect(harness.gateReleaseCount()).toBe(1);
    expect(harness.current, 'a rejected choice leaves the rules state untouched').toBe(before);
    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
  });

  it('releases the gate once when the confirmation promise rejects', async () => {
    const harness = makeHarness(voidedSlotState(), {
      onFaceOffConfirmation: () => Promise.reject(new Error('dialog closed')),
    });

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);
    expect(harness.controller.isResolutionSequencePlaying).toBe(true);

    await drainConfirmation();

    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
    expect(harness.gateReleaseCount()).toBe(1);
    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
  });

  it('releases the gate once when the confirmation hook throws synchronously', () => {
    const harness = makeHarness(voidedSlotState(), {
      onFaceOffConfirmation: () => {
        throw new Error('dialog unavailable');
      },
    });

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);

    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
    expect(harness.gateReleaseCount()).toBe(1);
    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
  });

  it('holds the gate through a confirmed stepped cascade and releases once on the last tail', async () => {
    setSlot0ShiftOverride(true);
    try {
      const harness = makeHarness(cascadeState(), {
        onFaceOffConfirmation: () => true,
      });

      expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
      expect(harness.controller.handleBoardSlotClick(0).legal).toBe(true);
      expect(harness.controller.isResolutionSequencePlaying).toBe(true);
      await drainConfirmation();
      expect(harness.controller.lastImmediateResolution?.steps).toHaveLength(2);

      // The accepted play hands the gate to the stepped cascade: it stays held
      // until the final step's arena tail settles, never released early.
      expect(harness.controller.isResolutionSequencePlaying).toBe(true);
      expect(harness.gateReleaseCount()).toBe(0);
      const flight = harness.flights[0];
      expect(flight, 'the contested placement flies').toBeDefined();
      flight!.onComplete?.();
      expect(harness.fireOffset(RISING_CASCADE_HOLD), 'the hold opens the cascade').toBe(true);

      expect(harness.fireOffset(0), 'step 0 starts').toBe(true);
      expect(harness.pendingStageClearCount()).toBe(1);
      expect(harness.completeStageClear(), 'step 0 stage clear completes').toBe(true);
      expect(harness.controller.isResolutionSequencePlaying, 'step 1 is still pending').toBe(true);
      expect(harness.gateReleaseCount()).toBe(0);

      expect(harness.fireOffset(1800), 'step 1 starts').toBe(true);
      expect(harness.pendingStageClearCount(), 'the last step waits on its stage clear').toBe(1);
      expect(harness.controller.isResolutionSequencePlaying).toBe(true);
      expect(harness.gateReleaseCount()).toBe(0);

      // A duplicate completion of the final tail cannot release twice.
      expect(harness.completeStageClearTwice()).toBe(true);
      expect(harness.controller.isResolutionSequencePlaying).toBe(false);
      expect(harness.gateReleaseCount()).toBe(1);
    } finally {
      resetSlot0ShiftOverride();
    }
  });
});

/**
 * The reported board of RISE-0MYAKPLLV00642HQ over shipped figures: the
 * player's strength-2 Cathal Crobhdearg contests the adversary's strength-2
 * William Marshal at slot 1, with Henry II (strength 1) standing beside it at
 * slot 2 as an eligible supporter.
 */
function reportedSupportState(): RisingState {
  const base = createInitialState({
    seed: 'reported-face-off-support',
    drawDeck: [],
    startingHand: ['cathal-crobhdearg'],
    adversaryDeck: [],
    adversaryHand: [],
  });
  return {
    ...base,
    board: [
      { player: [], adversary: [] },
      {
        player: [],
        adversary: [{ adversaryId: 'william-marshal', eraId: 'norman-lordship' }],
      },
      {
        player: [],
        adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }],
      },
      { player: [], adversary: [] },
      { player: [], adversary: [] },
    ],
    hand: ['cathal-crobhdearg'],
    playerVp: 0,
    adversaryVp: 0,
  };
}

describe('confirmed player face-off with support (RISE-0MYAKPLLV00642HQ)', () => {
  it('settles the defended slot empty, keeps the supporter, and scores nothing', async () => {
    const harness = makeHarness(reportedSupportState(), {
      onFaceOffConfirmation: () => true,
    });

    // The confirmed player-play path: click the hand card, then the defended
    // slot; the dialog asks, the player accepts, the placement flies and lands.
    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(1).legal).toBe(true);
    await drainConfirmation();

    const flight = harness.flights[0];
    expect(flight, 'the contested placement flies').toBeDefined();
    flight!.onComplete?.();
    expect(harness.fireOffset(RISING_CASCADE_HOLD), 'the hold opens the cascade').toBe(true);
    harness.fireAllTimers();

    const step = harness.controller.lastImmediateResolution?.steps[0];
    expect(step, 'the defended slot resolved one step').toBeDefined();
    // The record states the documented arithmetic: the defender totals 3 with
    // its supporter and the attacker deals exactly the defender's 2.
    expect(step!.playerTotal).toBe(2);
    expect(step!.adversaryTotal).toBe(3);
    expect(step!.outcome).toBe('adversary');
    expect([...step!.removedCardIds].sort()).toEqual([
      'cathal-crobhdearg',
      'william-marshal',
    ]);
    // The player's 2 absorbed the defender's 3 (1 discarded); the defender's 2
    // absorbed the attacker's 2 exactly (nothing discarded, no spill to the
    // supporter).
    expect(step!.exchange.player.discarded).toBe(1);
    expect(step!.exchange.adversary.discarded).toBe(0);

    // The persisted state the player acts on next turn: the contested cell is
    // empty, the supporter stays in its own adjacent slot, nobody scored.
    expect(harness.current.board[1]).toEqual({ player: [], adversary: [] });
    expect(harness.current.board[2]!.adversary).toHaveLength(1);
    expect(
      (harness.current.board[2]!.adversary[0] as { adversaryId?: string }).adversaryId,
    ).toBe('henry-ii');
    expect(harness.current.playerVp).toBe(0);
    expect(harness.current.adversaryVp).toBe(0);
  });
});
