/**
 * 1916: The Rising — the player's hand → timeline placement presentation
 * (parent RISE-0MWMCVM1E005MS54, test-first child RISE-0MWMGCJ1U007CHZQ).
 *
 * The player's contested placement now mirrors the adversary's: it paints the
 * pre-resolution pairing, flies its attacker from the hand, and defers the
 * settled outcome to the flight's landing plus `RISING_CASCADE_HOLD`
 * (RISE-0MWMGCNPA0009ZTW). This suite pins that ordering entirely at the
 * controller layer — the real rules, state machine, cascade and command history
 * stay in play; only the renderer/animator display primitives are inert doubles.
 *
 * The safe-floor fallbacks for the same paths are pinned here too
 * (RISE-0MWMGCOF000049CF): reduced motion snaps both player placements on the
 * commit tick, a missing sprite degrades to the settled repaint, and a repaint
 * mid-flight can never strand the resolution gate.
 *
 * @module tests/the-rising/TheRisingProgressivePresentation.test
 */
import { describe, expect, it, vi } from 'vitest';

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
  type RisingState,
} from '../../src/TheRisingState';
import { RISING_CASCADE_HOLD } from '../../src/scenes/TheRisingAnimator';
import {
  THE_RISING_LAYOUT,
  THE_RISING_VIEWPORT,
  boardSlotFanBudget,
  createTheRisingLayout,
  stackFanSpreads,
} from '../../src/scenes/TheRisingLayoutAdapter';
import { TheRisingTurnController } from '../../src/scenes/TheRisingTurnController';
import {
  ARENA_FIXTURE_SLOT,
  arenaLostState,
  arenaStackedWonState,
  arenaWonState,
} from './arenaStandOffFixtures';

/** The card the uncontested specs play from hand index 0. */
const EARLIEST = 'diarmait-mac-murchada';
/** The card the uncontested multi-card spec plays from hand index 1. */
const MIDDLE = 'ruaidri-ua-conchobair';

/**
 * A deterministic empty board with a controlled hand.
 *
 * `startingHand` is the hand the player sees; the decks hold spares so neither
 * side is immobile (the end condition never fires mid-presentation).
 */
function freshState(startingHand: readonly string[]): RisingState {
  return createInitialState({
    seed: 'player-placement-flight-unit',
    drawDeck: ['art-macmurrough-kavanagh'],
    startingHand: [...startingHand],
    adversaryHand: [],
    adversaryDeck: ['robert-fitzstephen'],
  });
}

/** The captured hand position of a hand index in the harness. */
function handBase(index: number): { x: number; y: number } {
  return { x: 120 + index * 140, y: 620 };
}

/** The slot cell centre the harness paints a board card on. */
function slotCentre(slot: number): { x: number; y: number } {
  return { x: slot * 100, y: 300 };
}

/** One `placeOnBoard` call, snapshotted at the moment the flight starts. */
interface RecordedFlight {
  /** The sprite's position when the flight started (the captured source). */
  readonly targetStart: { x: number; y: number };
  /** The resting slot position the flight is heading to. */
  readonly destination: { x: number; y: number };
  /** The landing hook threaded through `placeOnBoard`'s `onComplete`. */
  readonly onComplete?: () => void;
}

/** One ordered presentation event, for the ordering assertions. */
type PresentationEvent =
  | { readonly kind: 'paint'; readonly state: RisingState }
  | { readonly kind: 'flight' }
  | { readonly kind: 'repaint' }
  | { readonly kind: 'boundary' }
  | { readonly kind: 'settle' }
  | { readonly kind: 'cascade' }
  | { readonly kind: 'gate-release' };

/** One survivor return recorded from a `stageClear` beat. */
interface RecordedReturnMove {
  readonly target: unknown;
  readonly from: { x: number; y: number };
  readonly to: { x: number; y: number };
  readonly depth: number;
}

/** One `stageClear` beat, with the returns the controller supplied. */
interface RecordedStageClear {
  readonly returns: readonly RecordedReturnMove[];
}

interface HarnessOptions {
  readonly reducedMotion?: boolean;
  /** Board card ids whose live board sprite cannot be resolved (degradation). */
  readonly missingBoardSprites?: ReadonlySet<string>;
  /**
   * Model the renderer's fan offsets on the painted board rest position
   * (RISE-0MXC9YP6L0019ZAL): multi-member stacks repaint fanned, so the
   * pre-lift resting position of each member is off the slot centre. Defaults
   * off, keeping the older simplified slot-centre rest for the placement specs.
   */
  readonly fanStackLayout?: boolean;
}

/**
 * A controller harness that records the presentation's **observable order**:
 * every state paint, flight start, round boundary, settle, cascade entry and
 * gate release, plus every timer the controller schedules on the scene clock.
 *
 * The renderer is an inert double that nevertheless models the two facts the
 * flight ordering depends on: a repaint rebuilds board sprites at their slot
 * positions, and a card resolves to one stable live sprite by id. The animator
 * records `placeOnBoard` and does **not** complete the flight by itself, so a
 * spec drives the landing hook explicitly — exactly as a full-motion tween
 * would after `RISING_ANIM_DURATION`.
 */
function makeHarness(initial: RisingState, options: HarnessOptions = {}) {
  const reducedMotion = options.reducedMotion ?? false;
  const missing = options.missingBoardSprites ?? new Set<string>();
  const fanStackLayout = options.fanStackLayout ?? false;
  let current = initial;

  const events: PresentationEvent[] = [];
  const flights: RecordedFlight[] = [];
  const stageClears: RecordedStageClear[] = [];
  const timers: { offset: number; fn: () => void; fired: boolean }[] = [];
  const boardSprites = new Map<string, { x: number; y: number }>();
  // The real arena bands, so the arena path is reachable with the shipped
  // geometry rather than a fixture-only shape.
  const layout = createTheRisingLayout(THE_RISING_LAYOUT, THE_RISING_VIEWPORT);
  const fanBudget = boardSlotFanBudget(layout.board, BOARD_SLOT_COUNT);
  const arenaBands = {
    adversaryRow: layout.arena.adversaryRow,
    playerRow: layout.arena.playerRow,
  };
  const ghost = { x: 0, y: 0, alpha: 1, scaleX: 1, destroy: vi.fn(), setPosition: vi.fn() };

  const locate = (side: 'player' | 'adversary', cardId: string): number | undefined => {
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      const members = side === 'player'
        ? current.board[slot]!.player
        : current.board[slot]!.adversary;
      const found = members.some((member) =>
        'spiritId' in member ? member.spiritId === cardId : member.adversaryId === cardId,
      );
      if (found) return slot;
    }
    return undefined;
  };

  const spriteFor = (side: 'player' | 'adversary', cardId: string): { x: number; y: number } => {
    const key = `${side}:${cardId}`;
    let sprite = boardSprites.get(key);
    if (!sprite) {
      const slot = locate(side, cardId) ?? 0;
      const centre = slotCentre(slot);
      sprite = { x: centre.x, y: centre.y };
      boardSprites.set(key, sprite);
    }
    return sprite;
  };

  /**
   * Simulate a repaint: every board sprite returns to its slot cell, with each
   * stack member at the fan offset the renderer paints (a single-member stack's
   * offset is 0, the slot centre).
   */
  const resetBoardSprites = (state: RisingState): void => {
    for (const slot of Array.from({ length: BOARD_SLOT_COUNT }, (_value, index) => index)) {
      const centre = slotCentre(slot);
      const player = state.board[slot]!.player;
      const playerSpreads = fanStackLayout
        ? stackFanSpreads(player.length, { budget: fanBudget })
        : [];
      player.forEach((member, index) => {
        const sprite = spriteFor('player', (member as { spiritId: string }).spiritId);
        sprite.x = centre.x + (playerSpreads[index]?.offset ?? 0);
        sprite.y = centre.y;
      });
      const adversary = state.board[slot]!.adversary;
      const adversarySpreads = fanStackLayout
        ? stackFanSpreads(adversary.length, { budget: fanBudget })
        : [];
      adversary.forEach((member, index) => {
        const sprite = spriteFor('adversary', (member as { adversaryId: string }).adversaryId);
        sprite.x = centre.x + (adversarySpreads[index]?.offset ?? 0);
        sprite.y = centre.y;
      });
    }
  };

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
      arena: {
        backdrop: {
          center: { x: 640, y: 360 },
          bounds: { x: 0, y: 0, width: 1280, height: 720 },
        },
        adversaryRow: arenaBands.adversaryRow,
        playerRow: arenaBands.playerRow,
      },
    }),
    revealArenaBackdrop: vi.fn((settled?: () => void) => settled?.()),
    hideArenaBackdrop: vi.fn((settled?: () => void) => settled?.()),
    boardSlots: () =>
      Array.from({ length: BOARD_SLOT_COUNT }, (_slot, index) => slotCentre(index)),
    handView: {
      getBasePosition: (index: number) => handBase(index),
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
      if (missing.has(cardId)) return undefined;
      if (locate('player', cardId) !== undefined) {
        return spriteFor('player', cardId);
      }
      if (locate('adversary', cardId) !== undefined) {
        return spriteFor('adversary', cardId);
      }
      return undefined;
    },
    findAdversarySprite: () => ({ x: 512, y: 134 }),
    findBoardCard: () => undefined,
    findBoardCardAtSlot: (side: 'player' | 'adversary', cardId: string) => {
      const slot = locate(side, cardId);
      if (slot === undefined) return undefined;
      return { slotIndex: slot, sprite: spriteFor(side, cardId) };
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
      returns?: readonly RecordedReturnMove[];
      onComplete?: () => void;
    }) => {
      stageClears.push({ returns: beat.returns ?? [] });
      beat.hideBackdrop?.(() => undefined);
      beat.onComplete?.();
    }),
    dealFromMarket: vi.fn(),
    dealAdversaryCard: vi.fn(),
    // The shared placement entry point. The flight is **not** completed here:
    // the spec drives the landing hook, exactly as a full-motion tween would.
    placeOnBoard: vi.fn((flight: {
      target: { x: number; y: number };
      destination: { x: number; y: number };
      onComplete?: () => void;
    }) => {
      flights.push({
        targetStart: { x: flight.target.x, y: flight.target.y },
        destination: { x: flight.destination.x, y: flight.destination.y },
        onComplete: flight.onComplete,
      });
      events.push({ kind: 'flight' });
      return {};
    }),
    placeAdversaryOnBoard: vi.fn(),
    rejectPlacement: vi.fn(),
    revealFaceOffIndication: vi.fn(),
    popVp: vi.fn(),
    playGameResult: vi.fn(),
    shiftTimelineCards: vi.fn(),
    crumbleCards: vi.fn((_cards: readonly unknown[], onComplete?: () => void) => {
      onComplete?.();
    }),
    duelExchange: vi.fn((beat: { onComplete?: () => void }) => {
      beat.onComplete?.();
    }),
    // The resolved duel attacker is now found by card id (a moment may be the
    // fan's top face), so a decided step reaches this reduced-motion audio beat.
    attackCard: vi.fn(),
    discardToPile: vi.fn(() => ({ tween: { stop: vi.fn() }, landing: undefined })),
    beginDragFan: vi.fn(),
    endDragFan: vi.fn(),
    moveDragFan: vi.fn(),
    slideStackMove: vi.fn(),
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

  const onStateSettled = vi.fn(() => {
    events.push({ kind: 'settle' });
  });
  const onResolutionSequenceReleased = vi.fn(() => {
    events.push({ kind: 'gate-release' });
  });

  const controller = new TheRisingTurnController({
    scene,
    renderer: renderer as never,
    animator: animator as never,
    getState: () => current,
    setState: (next) => {
      current = next;
      events.push({ kind: 'paint', state: next });
      // A real repaint rebuilds the board sprites at their slots; model it so a
      // subsequent flight's destination is the slot, never the previous
      // flight's source.
      resetBoardSprites(next);
    },
    onStateSettled,
    onResolutionSequenceReleased,
  });

  // Wrap the controller's own presentation seams so the ordering assertions see
  // one timeline. These are private methods; the chart suite wraps them the
  // same way (RISE-0MWMPAW9P002DGZF).
  const internals = controller as unknown as Record<string, (...args: unknown[]) => unknown>;
  const wrap = (name: string, event: PresentationEvent): void => {
    const original = internals[name];
    if (typeof original !== 'function') return;
    internals[name] = (...args: unknown[]) => {
      events.push(event);
      return original.apply(controller, args);
    };
  };
  wrap('refresh', { kind: 'repaint' });
  wrap('emitRoundBoundary', { kind: 'boundary' });
  wrap('presentProgressiveCascade', { kind: 'cascade' });

  const count = (kind: PresentationEvent['kind']): number =>
    events.filter((event) => event.kind === kind).length;

  return {
    controller,
    renderer,
    animator,
    flights,
    stageClears,
    fanBudget,
    events,
    get current(): RisingState {
      return current;
    },
    boundaries: (): number => count('boundary'),
    settles: (): number => count('settle'),
    cascades: (): number => count('cascade'),
    paintsBeforeFirstFlight: (): RisingState[] => {
      const out: RisingState[] = [];
      for (const event of events) {
        if (event.kind === 'flight') break;
        if (event.kind === 'paint') out.push(event.state);
      }
      return out;
    },
    firstFlightIndex: (): number => events.findIndex((event) => event.kind === 'flight'),
    boundaryIndex: (): number => events.findIndex((event) => event.kind === 'boundary'),
    settleIndex: (): number => events.findIndex((event) => event.kind === 'settle'),
    hasTimer: (offset: number): boolean =>
      timers.some((timer) => timer.offset === offset && !timer.fired),
    /** Every timer still pending, in scheduling order (0 = nothing is waiting). */
    pendingTimers: (): number[] =>
      timers.filter((timer) => !timer.fired).map((timer) => timer.offset),
    /** Fire the first unfired timer scheduled at `offset`. */
    fireOffset: (offset: number): void => {
      const timer = timers.find((candidate) => candidate.offset === offset && !candidate.fired);
      if (!timer) return;
      timer.fired = true;
      timer.fn();
    },
    /** Fire every remaining timer in scheduling order. */
    fireAll: (): void => {
      for (let guard = 0; guard < 64; guard += 1) {
        const timer = timers.find((candidate) => !candidate.fired);
        if (!timer) return;
        timer.fired = true;
        timer.fn();
      }
    },
    resetEvents: (): void => {
      events.length = 0;
      flights.length = 0;
    },
  };
}

type Harness = ReturnType<typeof makeHarness>;

/** The defender still on the contested slot (the pre-resolution pairing). */
function defenderPresent(harness: Harness, slot: number): boolean {
  return harness.current.board[slot]!.adversary.length > 0;
}

/**
 * Drive a contested player play to the moment the flight is in the air.
 *
 * Returns the recorded flight so a spec can land it explicitly. The play uses
 * the shared `arenaWonState` fixture: john-de-courcy (3) contests strongbow (2)
 * at slot 2 and wins it.
 */
function startContestedPlay(harness: Harness): RecordedFlight {
  expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
  expect(harness.controller.handleBoardSlotClick(ARENA_FIXTURE_SLOT).legal).toBe(true);
  const flight = harness.flights[0];
  expect(flight).toBeDefined();
  return flight!;
}

/** Land a contested flight, run the hold, then every remaining cascade beat. */
function settleContestedPlay(harness: Harness, flight: RecordedFlight): void {
  flight.onComplete?.();
  harness.fireOffset(RISING_CASCADE_HOLD);
  harness.fireAll();
}
describe('Player uncontested placement flight (AC1)', () => {
  it('flies a single played card from its captured hand position through placeOnBoard', () => {
    const harness = makeHarness(freshState([EARLIEST]));
    const source = handBase(0);

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(0).legal).toBe(true);

    expect(harness.flights).toHaveLength(1);
    const flight = harness.flights[0]!;
    // The shared entry point starts where the player saw the card, not on the
    // destination slot (AC1/AC3).
    expect(flight.targetStart.x).toBeCloseTo(source.x, 5);
    expect(flight.targetStart.y).toBeCloseTo(source.y, 5);
    expect(flight.destination.x).toBeCloseTo(slotCentre(0).x, 5);
    expect(flight.destination.y).toBeCloseTo(slotCentre(0).y, 5);
  });

  it('flies every card of a multi-card play from its own hand position (AC3)', () => {
    const harness = makeHarness(freshState([EARLIEST, MIDDLE]));

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleHandCardClick(1).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);

    expect(harness.flights).toHaveLength(2);
    for (const [index, flight] of harness.flights.entries()) {
      const source = handBase(index);
      expect(flight.targetStart.x).toBeCloseTo(source.x, 5);
      expect(flight.targetStart.y).toBeCloseTo(source.y, 5);
      expect(flight.destination.x).toBeCloseTo(slotCentre(2).x, 5);
      expect(flight.destination.y).toBeCloseTo(slotCentre(2).y, 5);
    }
  });
});

describe('Player contested placement flies before the face-off (AC2)', () => {
  it(
    'AC2 — paints the pairing first, flies the attacker, and defers the settled state to the landing plus RISING_CASCADE_HOLD',
    () => {
      const harness = makeHarness(arenaWonState());
      const flight = startContestedPlay(harness);

      // The pre-resolution pairing is the only state painted before the flight:
      // the attacker beside its defender, never the settled outcome.
      const paints = harness.paintsBeforeFirstFlight();
      expect(paints).toHaveLength(1);
      expect(paints[0]!.board[ARENA_FIXTURE_SLOT]!.adversary).toHaveLength(1);
      expect(defenderPresent(harness, ARENA_FIXTURE_SLOT)).toBe(true);
      // Nothing has settled yet: the round boundary and the settle notification
      // belong to the landing, not the commit.
      expect(harness.boundaries()).toBe(0);
      expect(harness.settles()).toBe(0);

      // The flight carries the captured hand source and the landing hook. The
      // hand row sits below the timeline, so the source is further down than
      // the contested slot.
      expect(flight.targetStart.y).toBeGreaterThan(slotCentre(ARENA_FIXTURE_SLOT).y);
      expect(typeof flight.onComplete).toBe('function');

      // The gate is closed from the commit, before the flight.
      expect(harness.controller.isResolutionSequencePlaying).toBe(true);

      // Landing opens the hold; the settled state still has not painted.
      flight.onComplete!();
      expect(harness.hasTimer(RISING_CASCADE_HOLD)).toBe(true);
      expect(defenderPresent(harness, ARENA_FIXTURE_SLOT)).toBe(true);
      expect(harness.boundaries()).toBe(0);
      expect(harness.settles()).toBe(0);
      expect(harness.controller.isResolutionSequencePlaying).toBe(true);

      // The hold beat lands the settled state exactly once, then presents the
      // cascade from that landing.
      harness.fireOffset(RISING_CASCADE_HOLD);
      expect(defenderPresent(harness, ARENA_FIXTURE_SLOT)).toBe(false);
      expect(harness.boundaries()).toBe(1);
      expect(harness.settles()).toBe(1);
      expect(harness.cascades()).toBe(1);
      // The boundary and settle follow the flight, never precede it.
      expect(harness.firstFlightIndex()).toBeLessThan(harness.boundaryIndex());
      expect(harness.boundaryIndex()).toBeLessThan(harness.settleIndex());
      // The gate stays closed through the cascade beats and opens only at the
      // release beat.
      expect(harness.controller.isResolutionSequencePlaying).toBe(true);
      harness.fireAll();
      expect(harness.controller.isResolutionSequencePlaying).toBe(false);
    },
  );

  it(
    'AC2 — emitRoundBoundary and the settle notification fire exactly once, at the landing',
    () => {
      const harness = makeHarness(arenaWonState());
      const flight = startContestedPlay(harness);

      // Nothing has settled at the commit: the round boundary and the settle
      // notification belong to the landing, never the placement's first paint.
      expect(harness.boundaries()).toBe(0);
      expect(harness.settles()).toBe(0);

      // The landing opens the hold; the state still has not settled.
      flight.onComplete?.();
      expect(harness.boundaries()).toBe(0);
      expect(harness.settles()).toBe(0);

      // Exactly one boundary and one settle, after the flight and in order.
      harness.fireOffset(RISING_CASCADE_HOLD);
      expect(harness.boundaries()).toBe(1);
      expect(harness.settles()).toBe(1);
      expect(harness.firstFlightIndex()).toBeGreaterThan(-1);
      expect(harness.firstFlightIndex()).toBeLessThan(harness.boundaryIndex());
      expect(harness.firstFlightIndex()).toBeLessThan(harness.settleIndex());
      expect(harness.boundaryIndex()).toBeLessThan(harness.settleIndex());
      // Two paints total — the pairing and the settled state, never a third
      // pass that would double the autosave/round boundary.
      expect(harness.events.filter((event) => event.kind === 'paint')).toHaveLength(2);
      harness.fireAll();
    },
  );
});

describe('No hand → timeline teleport on a contested play (AC3)', () => {
  it(
    'AC3 — the destination is not painted in the frame the card leaves the hand',
    () => {
      const harness = makeHarness(arenaWonState());
      const flight = startContestedPlay(harness);

      // The played card's live board sprite is still in the hand row, not at
      // the contested slot cell: the pairing paint placed it, the flight moved
      // it back to its captured source, and nothing has repainted it yet.
      const sprite = harness.renderer.findSpiritSprite('board', 'john-de-courcy') as
        | { x: number; y: number }
        | undefined;
      expect(sprite).toBeDefined();
      expect(sprite!.y).toBeCloseTo(flight.targetStart.y, 5);
      expect(sprite!.y).toBeGreaterThan(slotCentre(ARENA_FIXTURE_SLOT).y);
      // The destination is the contested slot, and it is not painted to yet.
      expect(flight.destination.x).toBeCloseTo(slotCentre(ARENA_FIXTURE_SLOT).x, 5);
      expect(flight.destination.y).toBeCloseTo(slotCentre(ARENA_FIXTURE_SLOT).y, 5);
    },
  );
});

describe('Reduced motion settles contested placements instantly (AC5)', () => {
  it(
    'AC5 — a lost contested placement snaps on the commit tick while the placement beat still plays',
    () => {
      // arenaLostState: aoife-mac-murrough (1) loses to king-john (3) at slot 2,
      // so the settled repaint removes the attacker. The placement beat must
      // still be presented (placeOnBoard) before that repaint.
      const harness = makeHarness(arenaLostState(), { reducedMotion: true });

      expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
      expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);

      // The shared placement entry point still runs (the animator plays
      // SPIRIT_PLACE in its reduced-motion branch), exactly once.
      expect(harness.flights).toHaveLength(1);
      // The settled state lands on the commit tick: no flight, no hold delay.
      // The player attacker (aoife) is the loser, so the settled repaint empties
      // the player side of the contested slot; king-john stays.
      expect(harness.current.board[2]!.player).toHaveLength(0);
      expect(harness.current.hand).not.toContain('aoife-mac-murrough');
      // No timer is scheduled for a flight that cannot happen.
      expect(harness.hasTimer(RISING_CASCADE_HOLD)).toBe(false);
      // The round still settles exactly once and every cascade beat is present
      // (reduced motion collapses them onto the same tick).
      expect(harness.boundaries()).toBe(1);
      expect(harness.settles()).toBe(1);
      expect(harness.controller.isResolutionSequencePlaying).toBe(false);
      expect(harness.cascades()).toBe(1);
    },
  );
});

describe('Missing sprites and undo/redo degrade safely (AC6)', () => {
  it('a missing attacker sprite falls back to the settled repaint with no hold', () => {
    const harness = makeHarness(arenaWonState(), {
      missingBoardSprites: new Set(['john-de-courcy']),
    });
    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(ARENA_FIXTURE_SLOT).legal).toBe(true);

    // No flight can start; the settled repaint lands immediately with no hold
    // beat and no hung gate.
    expect(harness.flights).toHaveLength(0);
    expect(harness.hasTimer(RISING_CASCADE_HOLD)).toBe(false);
    expect(defenderPresent(harness, ARENA_FIXTURE_SLOT)).toBe(false);
    expect(harness.boundaries()).toBe(1);
    expect(harness.settles()).toBe(1);
    harness.fireAll();
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
  });

  it(
    'AC6 — undo/redo keeps the play as one step and a redo replays the flight from the hand',
    () => {
      const harness = makeHarness(arenaWonState());
      const flight = startContestedPlay(harness);
      settleContestedPlay(harness, flight);
      expect(harness.controller.isResolutionSequencePlaying).toBe(false);

      // One undo restores the pre-play board and hand; no flight is replayed.
      harness.resetEvents();
      expect(harness.controller.undo()).toBe(true);
      expect(defenderPresent(harness, ARENA_FIXTURE_SLOT)).toBe(true);
      expect(harness.current.hand).toContain('john-de-courcy');
      expect(harness.flights).toHaveLength(0);

      // Redo re-applies the settled state **and** replays the flight from the
      // captured hand position — the same one step, not a teleport.
      expect(harness.controller.redo()).toBe(true);
      expect(harness.flights).toHaveLength(1);
      const replayed = harness.flights[0]!;
      expect(replayed.targetStart.x).toBeCloseTo(handBase(0).x, 5);
      expect(replayed.targetStart.y).toBeCloseTo(handBase(0).y, 5);
      expect(replayed.destination.y).toBeCloseTo(slotCentre(ARENA_FIXTURE_SLOT).y, 5);
      // Still one step: the settled outcome is what the redo leaves behind.
      expect(defenderPresent(harness, ARENA_FIXTURE_SLOT)).toBe(false);
    },
  );

  it('a redo after a lost attacker degrades to the settled repaint with no crash and no orphan', () => {
    // arenaLostState: aoife-mac-murrough (1) loses to king-john (3) at slot 2,
    // so the settled repaint removes the attacker from the board. A redo cannot
    // fly a card that no longer exists: it must land the settled state and
    // start no flight, never crash or strand a ghost flight.
    const harness = makeHarness(arenaLostState());
    const flight = startContestedPlay(harness);
    settleContestedPlay(harness, flight);
    expect(harness.current.board[ARENA_FIXTURE_SLOT]!.player).toHaveLength(0);

    expect(harness.controller.undo()).toBe(true);
    harness.resetEvents();
    expect(harness.controller.redo()).toBe(true);

    // No live sprite means no flight; the redo still leaves the settled board.
    expect(harness.flights).toHaveLength(0);
    expect(harness.pendingTimers()).toHaveLength(0);
    expect(harness.current.board[ARENA_FIXTURE_SLOT]!.player).toHaveLength(0);
    expect(defenderPresent(harness, ARENA_FIXTURE_SLOT)).toBe(true);
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
  });

  it('AC6 — a repaint during the flight still lands the settled board and releases the gate once', () => {
    const harness = makeHarness(arenaWonState());
    const flight = startContestedPlay(harness);

    // A repaint mid-flight (a Debug Tools reveal or a layout rebuild) rebuilds
    // the board from the interim pairing. It must not strand the gate: the hold
    // and the settled repaint still follow the flight's landing.
    harness.controller.refresh();
    expect(defenderPresent(harness, ARENA_FIXTURE_SLOT)).toBe(true);
    expect(harness.controller.isResolutionSequencePlaying).toBe(true);

    settleContestedPlay(harness, flight);

    // The settled outcome replaces the pairing exactly once and the gate is
    // released exactly once — no duplicated boundary, settle or release.
    expect(defenderPresent(harness, ARENA_FIXTURE_SLOT)).toBe(false);
    expect(harness.boundaries()).toBe(1);
    expect(harness.settles()).toBe(1);
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
  });

  it('an uncontested play with a missing board sprite still settles with no flight and no gate', () => {
    // The uncontested path is fire-and-forget, so a missing sprite is an even
    // quieter degradation: no flight, no hold, and the round still settles.
    const harness = makeHarness(freshState([EARLIEST]), {
      missingBoardSprites: new Set([EARLIEST]),
    });
    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(0).legal).toBe(true);

    expect(harness.flights).toHaveLength(0);
    expect(harness.pendingTimers()).toHaveLength(0);
    expect(harness.current.hand).not.toContain(EARLIEST);
    expect(harness.boundaries()).toBe(1);
    expect(harness.settles()).toBe(1);
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
  });
});

describe('Reduced motion settles uncontested placements instantly (AC5)', () => {
  it('snaps an uncontested placement on the commit tick with no travel and no hold', () => {
    const harness = makeHarness(freshState([EARLIEST]), { reducedMotion: true });

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(0).legal).toBe(true);

    // The shared placement entry point still runs (the animator plays
    // SPIRIT_PLACE in its reduced-motion branch) and heads for the slot — the
    // snap has no travel and never starts at the destination, so a real
    // `placeCard` reduced-motion branch lands it on the same tick.
    expect(harness.flights).toHaveLength(1);
    const flight = harness.flights[0]!;
    expect(flight.targetStart.x).toBeCloseTo(handBase(0).x, 5);
    expect(flight.targetStart.y).toBeCloseTo(handBase(0).y, 5);
    expect(flight.destination.x).toBeCloseTo(slotCentre(0).x, 5);
    expect(flight.destination.y).toBeCloseTo(slotCentre(0).y, 5);
    // No hold and nothing scheduled: the settled state and every beat land on
    // the commit tick, and the gate is already released.
    expect(harness.hasTimer(RISING_CASCADE_HOLD)).toBe(false);
    expect(harness.pendingTimers()).toHaveLength(0);
    expect(harness.current.hand).not.toContain(EARLIEST);
    expect(harness.current.board[0]!.player).toHaveLength(1);
    expect(harness.boundaries()).toBe(1);
    expect(harness.settles()).toBe(1);
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
  });
});

describe('Survivors return to their fanned resting position (RISE-0MXC9YP6L0019ZAL)', () => {
  /** The stacked-won fixture's two survivor returns from the settled clear beat. */
  function stackedReturns(harness: Harness): readonly RecordedReturnMove[] {
    expect(harness.stageClears).toHaveLength(1);
    return harness.stageClears[0]!.returns;
  }

  it('AC1 — each survivor of a stacked face-off returns to its own fan offset, not the slot centre', () => {
    const harness = makeHarness(arenaStackedWonState(), { fanStackLayout: true });
    const flight = startContestedPlay(harness);
    settleContestedPlay(harness, flight);

    const centre = slotCentre(ARENA_FIXTURE_SLOT);
    const spreads = stackFanSpreads(2, { budget: harness.fanBudget });
    // The fixture really is fanned: both members sit off the slot centre.
    expect(spreads).toHaveLength(2);
    expect(Math.abs(spreads[0]!.offset)).toBeGreaterThan(0);
    expect(spreads[1]!.offset).toBeCloseTo(-spreads[0]!.offset, 5);

    const returns = stackedReturns(harness);
    // The losing adversary never returns; both player stack members do, in the
    // arena row's weakest-first order (richard 3, then john 3 — the collected
    // stack order breaks the tie).
    expect(returns).toHaveLength(2);
    expect(returns[0]!.to.x).toBeCloseTo(centre.x + spreads[0]!.offset, 5);
    expect(returns[1]!.to.x).toBeCloseTo(centre.x + spreads[1]!.offset, 5);
    // Neither survivor lands on the slot centre any more: the pile does not
    // briefly overlap until the next repaint.
    expect(returns[0]!.to.x).not.toBeCloseTo(centre.x, 1);
    expect(returns[1]!.to.x).not.toBeCloseTo(centre.x, 1);
    expect(returns[0]!.to.x).not.toBeCloseTo(returns[1]!.to.x, 1);
    // The captured resting position (the sprite's pre-lift pose) is what the
    // return targets; the flight still starts at the arena row seat.
    const bottom = harness.renderer.findBoardCardAtSlot(
      'player',
      'richard-de-clare-strongbow',
    );
    expect(bottom?.sprite.x).toBeCloseTo(returns[0]!.to.x, 5);
    expect(returns[0]!.from.y).not.toBeCloseTo(centre.y, 1);
  });

  it('AC2 — under reduced motion the snap returns each survivor to its own fan offset', () => {
    const harness = makeHarness(arenaStackedWonState(), {
      reducedMotion: true,
      fanStackLayout: true,
    });

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(ARENA_FIXTURE_SLOT).legal).toBe(true);

    const centre = slotCentre(ARENA_FIXTURE_SLOT);
    const spreads = stackFanSpreads(2, { budget: harness.fanBudget });
    const returns = stackedReturns(harness);
    expect(returns).toHaveLength(2);
    expect(returns[0]!.to.x).toBeCloseTo(centre.x + spreads[0]!.offset, 5);
    expect(returns[1]!.to.x).toBeCloseTo(centre.x + spreads[1]!.offset, 5);
    expect(returns[0]!.to.x).not.toBeCloseTo(centre.x, 1);
  });

  it('AC3 — a single-member stack still returns to the slot centre', () => {
    const harness = makeHarness(arenaWonState());
    const flight = startContestedPlay(harness);
    settleContestedPlay(harness, flight);

    const centre = slotCentre(ARENA_FIXTURE_SLOT);
    const returns = stackedReturns(harness);
    expect(returns).toHaveLength(1);
    expect(returns[0]!.to.x).toBeCloseTo(centre.x, 5);
    expect(returns[0]!.to.y).toBeCloseTo(centre.y, 5);
  });
});

