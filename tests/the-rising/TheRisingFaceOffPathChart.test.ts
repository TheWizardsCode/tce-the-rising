/**
 * 1916: The Rising — face-off path chart (RISE-0MWMPAW9P002DGZF, parent AC2/AC4).
 *
 * The producer rejected the parent with: *"There are still some face-offs which
 * appear to take a different path. Chart the path for all face-offs (single
 * slot, with attacker support, with defender support, with both attacker and
 * defender support, with adversary win, spirit win and with draw. Look for paths
 * that are different to the others."*
 *
 * This suite **is** that chart. It drives the real controller over the declared
 * fixture roster — one row per face-off archetype — and records the ordered
 * presentation beats each stand-off actually plays. The assertions then read the
 * chart:
 *
 * - **One path for every stand-off.** Every full-motion immediate face-off —
 *   won, lost, drawn, and every support roster — presents through the arena
 *   (`stageReveal → duelPairs → stageClear`) and never through a retired
 *   in-place duel beat (`duelExchange` outside the arena's own `duelPairs`).
 *   Before this item a **draw** was the odd row: it took the in-place
 *   mutual-destruction beat while every decided step took the arena, and even
 *   after the routing it was still the one row with **no** attack exchange — the
 *   producer's 2026-12-01 rejection, now pinned by the tie-sequence spec below
 *   (`RISE-0MX4UV16W0088AC6`).
 * - **Both initiators are the same row.** The player and the adversary drive the
 *   identical beat path for the same archetype; the only difference is the
 *   per-side placement motion, which sits **outside** the declared window (the
 *   player's contested flight is RISE-0MWMCVM1E005MS54) and the hold that waits
 *   for it.
 * - **A removed card always leaves.** Under the all-participant rows
 *   (RISE-0MXUB0ULW007RC7A) every participant — a swept supporter included — is
 *   staged, so a removed card is presented by the arena's own duel/straggler or
 *   removal exit beat — never by blinking away with the settled repaint.
 * - **A renderer that cannot stage the arena settles statically.** With no arena
 *   bands and no backdrop hook the step paints nothing more than the resolved
 *   board (RISE-0MWR0QDFW002I4LZ): no in-place beat, every discard pile it held
 *   released, and the gate released on the derived offset.
 *
 * The chart is content-aware only where the content legitimately differs: a step
 * that removes an un-staged card plays one extra `crumbleCards` beat, and a step
 * that awards the retired both-card bonus (none today) would pop VP. Those
 * content beats are separated from the **structural** path so a genuine path
 * divergence can never hide behind them.
 *
 * @module tests/the-rising/TheRisingFaceOffPathChart.test
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';
import {
  THE_RISING_LAYOUT,
  THE_RISING_VIEWPORT,
  createTheRisingLayout,
} from '../../src/scenes/TheRisingLayoutAdapter';
import { TheRisingTurnController } from '../../src/scenes/TheRisingTurnController';
import {
  ARENA_FIXTURE_SLOT,
  arenaAttackerSupportState,
  arenaAttackerSupportSweptState,
  arenaDecidedWithSupportState,
  arenaDefenderSupportState,
  arenaLostState,
  arenaRoleTieSlotZeroState,
  arenaTieState,
  arenaTieWithSupportState,
  arenaWonState,
} from './arenaStandOffFixtures';
import type { ArenaDuelPairsOptions } from '../../src/scenes/TheRisingAnimator';
import {
  captureFaceOffPresentation,
  faceOffMarkerDepths,
} from './faceOffPresentationCapture';
import type { ImmediateFaceOffStep } from '../../src/TheRisingRules';

// ── The harness ────────────────────────────────────────────

interface FakeBeat {
  readonly offset: number;
  readonly fn: () => void;
}

/**
 * A controller harness whose renderer paints the **real** arena bands (from the
 * shipped layout document) so the arena is a reachable path, whose animator
 * settles every beat synchronously, and whose scene clock captures every
 * scheduled beat so a spec can fire them in order.
 *
 * `arena: false` builds the **non-arena** fixture (RISE-0MWR0QDFW002I4LZ): no
 * `layout.arena` bands and no backdrop hook, so `presentArenaStep` declines and
 * the step must settle statically. `resolveWinnerSprite: true` resolves the
 * winner's live board sprite so the reduced-motion audio beats have a card to
 * address.
 */
function makeChartHarness(
  initial: RisingState,
  reducedMotion = false,
  options: { readonly arena?: boolean; readonly resolveWinnerSprite?: boolean } = {},
) {
  const arena = options.arena ?? true;
  let current = initial;
  const beats: FakeBeat[] = [];
  const layout = createTheRisingLayout(THE_RISING_LAYOUT, THE_RISING_VIEWPORT);
  const arenaBands = {
    adversaryRow: layout.arena.adversaryRow,
    playerRow: layout.arena.playerRow,
  };
  /** Sprites the controller may resolve by card id (`<side>:<cardId>`). */
  const cardSprites = new Map<string, { x: number; y: number }>();
  const ghost = { x: 0, y: 0, alpha: 1, scaleX: 1, destroy: vi.fn(), setPosition: vi.fn() };
  // Kept apart from the renderer record because `driveCell` wraps each renderer
  // method to log it, and a wrapped method no longer exposes `.mock`.
  const discardHolds = vi.fn();
  const discardReleases = vi.fn();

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
      getBasePosition: () => ({ x: 0, y: 0 }),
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
    findSpiritSprite: () => undefined,
    findAdversarySprite: () => ({ x: 512, y: 134 }),
    findBoardCard: options.resolveWinnerSprite ? () => ({ x: 220, y: 300 }) : () => undefined,
    // Every card resolves to a stable live sprite, so the arena can stage the
    // rows and the in-place beats can find their combatants. A real renderer
    // paints these; the chart only needs the presentation to run.
    findBoardCardAtSlot: (side: 'player' | 'adversary', cardId: string) => {
      const key = `${side}:${cardId}`;
      let sprite = cardSprites.get(key);
      if (!sprite) {
        sprite = { x: 220, y: 300 };
        cardSprites.set(key, sprite);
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
    holdDiscardPile: discardHolds,
    releaseDiscardPile: discardReleases,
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
    stageReveal: vi.fn((options: {
      revealBackdrop?: (settled: () => void) => void;
      onComplete?: () => void;
    }) => {
      options.revealBackdrop?.(() => undefined);
      options.onComplete?.();
    }),
    duelPairs: vi.fn((options: { onComplete?: () => void }) => {
      options.onComplete?.();
    }),
    stageClear: vi.fn((options: {
      hideBackdrop?: (settled: () => void) => void;
      onComplete?: () => void;
    }) => {
      options.hideBackdrop?.(() => undefined);
      options.onComplete?.();
    }),
    dealFromMarket: vi.fn(),
    dealAdversaryCard: vi.fn(),
    placeOnBoard: vi.fn(),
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
    duelExchange: vi.fn((options: { onComplete?: () => void }) => {
      options.onComplete?.();
    }),
    discardToPile: vi.fn(() => ({ tween: { stop: vi.fn() }, landing: undefined })),
    beginDragFan: vi.fn(),
    endDragFan: vi.fn(),
    moveDragFan: vi.fn(),
    slideStackMove: vi.fn(),
  };

  const scene = {
    time: {
      delayedCall: vi.fn((offset: number, fn: () => void) => {
        beats.push({ offset, fn });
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

  const onSpiritTurnSettled = vi.fn();
  const onRoundCompleted = vi.fn();
  const onGameEnd = vi.fn();
  const onResolutionSequenceReleased = vi.fn();
  const controller = new TheRisingTurnController({
    scene,
    renderer: renderer as never,
    animator: animator as never,
    getState: () => current,
    setState: (next) => {
      current = next;
    },
    onSpiritTurnSettled,
    onRoundCompleted,
    onGameEnd,
    onResolutionSequenceReleased,
  });

  return {
    controller,
    renderer,
    animator,
    beats,
    cardSprites,
    discardHolds,
    discardReleases,
    onSpiritTurnSettled,
    onRoundCompleted,
    onResolutionSequenceReleased,
    get current(): RisingState {
      return current;
    },
    fireBeats: (): void => {
      for (const beat of beats.splice(0)) beat.fn();
    },
  };
}

type ChartHarness = ReturnType<typeof makeChartHarness>;

// ── Beat recording ─────────────────────────────────────────

/**
 * The **structural** beats of a full-motion stand-off: the beats that define the
 * presentation path a face-off takes (each occurs exactly once per step).
 *
 * Repaints are excluded (a settled turn repaints more than once by design),
 * content beats (`crumbleCards`, `popVp`, `discardToPile`, `shiftTimelineCards`)
 * are excluded because they are driven by the step record rather than the path,
 * and the scene-clock timers are excluded because they depend on the
 * per-initiator placement motion.
 */
const STRUCTURAL_BEATS = [
  'presentProgressiveCascade',
  'showFaceOffIndication',
  'revealFaceOffIndication',
  'stageReveal',
  'duelPairs',
  'stageClear',
  'clearFaceOffIndications',
  'hand-off',
  'gate-release',
] as const;

/** Content beats whose presence is a property of the step, not the path. */
const CONTENT_BEATS = [
  'crumbleCards',
  'popVp',
  'discardToPile',
  'shiftTimelineCards',
] as const;

/** The retired in-place choreography a stand-off must never reach. */
const IN_PLACE_BEATS = [
  'duelExchange',
] as const;

/**
 * The structural beats of a **static settlement** (RISE-0MWR0QDFW002I4LZ): the
 * shared cascade entry, the face-off indication and the release beat. A renderer
 * that cannot stage the arena paints nothing else — no reveal, no duels, no
 * clear, and no in-place stand-in.
 */
const STATIC_SETTLEMENT_BEATS = STRUCTURAL_BEATS.filter(
  (beat) => !['stageReveal', 'duelPairs', 'stageClear'].includes(beat),
);

interface ChartRow {
  readonly archetype: string;
  readonly initiator: 'player' | 'adversary';
  readonly outcome: string;
  /** Every logged beat, in order, with timers separated out. */
  readonly log: readonly string[];
  /** The ordered structural path (content beats and timers removed). */
  readonly path: readonly string[];
  /** The content beats the step played. */
  readonly content: readonly string[];
  /** The timers the presentation scheduled on the scene clock. */
  readonly timers: readonly number[];
  /** The resolved step outcomes the cascade presented. */
  readonly outcomes: readonly string[];
  /** The cards the step removed that the arena did not stage. */
  readonly unStagedRemovals: readonly string[];
  /** Every `duelPairs` options payload the controller handed the arena. */
  readonly duelPairOptions: readonly ArenaDuelPairsOptions[];
  /** The arena presentation facts the draw rows are charted on. */
  readonly arenaFacts: ArenaPresentationFacts;
  readonly harness: ChartHarness;
}

/**
 * The arena presentation facts one chart cell records
 * (RISE-0MX0HVOMS0079JFA, children RISE-0MX0ONWEH002F399 / RISE-0MX0OO6XC007JZ9K).
 *
 * These are observed from the step's own record and the shared depth constants,
 * never inferred: `tieBeatInvoked` is the animator's mutual-clash branch being
 * armed (`sequence.tie` **with** pairs), `strikeCount` is the stroke per tied
 * card pair (each tied card strikes and counters, so two strokes per pair),
 * `removedCardCount` is the cards the step's record removed, and
 * `markerDepths` are the result-marker depths read from the shared constants.
 *
 * The chart harness stubs the animator, so no display object is staged inside the
 * chart and the capture helper reports no painted depths here; the helper's
 * `faceOffMarkerDepths` supplies the depths the chart records (the documented
 * per-layer fallback of the helper, not a new source of truth).
 */
interface ArenaPresentationFacts {
  /** Whether the step armed the animator's mutual-clash (tie) branch. */
  readonly tieBeatInvoked: boolean;
  /** Strokes the tie's mutual clash paints — one blow and one counter per pair. */
  readonly strikeCount: number;
  /** Cards the step's record removed. */
  readonly removedCardCount: number;
  /** The ids of the cards the step's record removed (both tied cards on a draw). */
  readonly removedCardIds: readonly string[];
  /** The tied pairs the mutual clash played (`attacker`/`defender` card ids). */
  readonly tiedPairs: readonly { readonly attacker: string; readonly defender: string }[];
  /** The result-marker depths, read from the shared constants. */
  readonly markerDepths: ReturnType<typeof faceOffMarkerDepths>;
  /** Display depths the chart's capture observed (none: the animator is a double). */
  readonly capturedDepths: readonly number[];
}

/**
 * Drive one chart cell and record its presentation beats.
 *
 * Beats are recorded by wrapping the real renderer/animator/controller methods —
 * the same spies the surrounding suites use — and the timers come from the
 * harness's deterministic clock. Nothing is inferred from the state.
 */
function driveCell(options: {
  readonly archetype: string;
  readonly initiator: 'player' | 'adversary';
  readonly fixture: () => RisingState;
  readonly slotIndex?: number;
  readonly playedCardId?: string;
  readonly reducedMotion?: boolean;
  /** Harness shape: the non-arena fixture and/or a resolvable winner sprite. */
  readonly harness?: { readonly arena?: boolean; readonly resolveWinnerSprite?: boolean };
}): ChartRow {
  const { archetype, initiator, fixture, slotIndex = ARENA_FIXTURE_SLOT } = options;
  const harness = makeChartHarness(
    fixture(),
    options.reducedMotion ?? false,
    options.harness ?? {},
  );

  const log: string[] = [];
  const duelPairOptions: ArenaDuelPairsOptions[] = [];
  const presentation = captureFaceOffPresentation(
    (harness.controller as unknown as { scene: Parameters<typeof captureFaceOffPresentation>[0] }).scene,
  );
  const wrap = (target: object, method: string, label = method): void => {
    const record = target as Record<string, (...args: unknown[]) => unknown>;
    const original = record[method];
    if (typeof original !== 'function') return;
    record[method] = (...args: unknown[]) => {
      log.push(label);
      return original.apply(record, args);
    };
  };
  // `duelPairs` is wrapped by hand: its **options** are what the draw specs
  // read, and the generic wrap replaces the `vi.fn` (and its `.mock`) with a
  // plain function.
  const animatorRecord = harness.animator as unknown as Record<
    string,
    (...args: unknown[]) => unknown
  >;
  const realDuelPairs = animatorRecord['duelPairs']!;
  animatorRecord['duelPairs'] = (...args: unknown[]) => {
    log.push('duelPairs');
    duelPairOptions.push(args[0] as ArenaDuelPairsOptions);
    return realDuelPairs.apply(animatorRecord, args);
  };
  for (const method of [
    'showFaceOffIndication',
    'showBothCardVpIndication',
    'showTimelineShiftIndication',
    'clearFaceOffIndications',
    'holdDiscardPile',
    'releaseDiscardPile',
  ]) wrap(harness.renderer as unknown as object, method);
  for (const method of [
    'revealFaceOffIndication',
    'shiftTimelineCards',
    'popVp',
    'attackCard',
    'duelExchange',
    'discardToPile',
    'crumbleCards',
    'stageReveal',
    'stageClear',
    'playGameResult',
  ]) wrap(harness.animator as unknown as object, method);
  const controllerLabels: Record<string, string> = {
    refresh: 'repaint',
    emitRoundBoundary: 'round-boundary',
    presentProgressiveCascade: 'presentProgressiveCascade',
  };
  for (const method of Object.keys(controllerLabels)) {
    wrap(harness.controller as unknown as object, method, controllerLabels[method]!);
  }
  // The controller captured its callbacks at construction, so wrap its own
  // fields (the harness vi.fns still record every call for its own specs).
  const controllerFields = harness.controller as unknown as Record<string, unknown>;
  const wrapCallback = (name: string, label: string): void => {
    const original = controllerFields[name];
    if (typeof original !== 'function') return;
    controllerFields[name] = (...args: unknown[]) => {
      log.push(label);
      (original as (...inner: unknown[]) => unknown).apply(undefined, args);
    };
  };
  wrapCallback('onRoundCompleted', 'hand-off');
  wrapCallback('onSpiritTurnSettled', 'hand-off');
  wrapCallback('onResolutionSequenceReleased', 'gate-release');
  wrapCallback('onGameEnd', 'game-end');
  // The real scheduling surface: what the controller actually puts on the
  // scene clock (in reduced motion it deliberately puts nothing there).
  const scene = (harness.controller as unknown as {
    scene: { time: { delayedCall: (offset: number, fn: () => void) => void } };
  }).scene;
  const delayedCall = scene.time.delayedCall;
  scene.time.delayedCall = (offset: number, fn: () => void) => {
    log.push(`timer:${offset}`);
    delayedCall(offset, fn);
  };

  if (initiator === 'player') {
    expect(harness.controller.handleHandCardClick(0).legal, archetype).toBe(true);
    expect(harness.controller.handleBoardSlotClick(slotIndex).legal, archetype).toBe(true);
  } else {
    const result = harness.controller.startAdversaryTurn();
    expect(result.decision, archetype).toBe('place');
    expect(result.play.slotIndex, archetype).toBe(slotIndex);
    // The landing hook opens the hold; it is the pre-window prelude.
    harness.animator.placeAdversaryOnBoard.mock.calls[0]?.[0]?.onComplete?.();
  }  // Run every beat the presentation scheduled (full motion) until the cadence
  // settles; under reduced motion nothing is scheduled.
  for (let guard = 0; guard < 20 && harness.beats.length > 0; guard += 1) {
    harness.fireBeats();
  }

  const steps: readonly ImmediateFaceOffStep[] =
    harness.controller.lastImmediateResolution?.steps ?? [];
  // A removed card is "un-staged" when neither of the arena rows holds it.
  // Under the full-participant rows (RISE-0MXUB0ULW007RC7A) every member of
  // both contested stacks and every member of each contributing support stack
  // is staged — a swept supporter included (its removal is still visible) —
  // so an un-staged removal is the exception, never a swept supporter's only
  // exit. The set is derived from the same rules record the rows compose from:
  // contested members, every helper, and the support members the exchange
  // names.
  const removed = new Set(steps.flatMap((step) => step.removedCardIds));
  const staged = new Set<string>();
  for (const step of steps) {
    for (const cardId of [
      ...step.playerMembers.map((member) => member.cardId),
      ...step.adversaryMembers.map((member) => member.cardId),
    ]) {
      staged.add(cardId);
    }
    for (const side of ['player', 'adversary'] as const) {
      const support = side === 'player' ? step.playerSupport : step.adversarySupport;
      for (const helper of support.helpers) {
        staged.add(helper.cardId);
        for (const entry of step.exchange[side].absorbed) {
          if (entry.slotIndex === helper.slotIndex) staged.add(entry.cardId);
        }
      }
    }
  }
  const unStagedRemovals = [...removed].filter((cardId) => !staged.has(cardId));

  presentation.restore();
  const tiePayload = duelPairOptions.find((options) => options.sequence.tie === true);
  const arenaFacts: ArenaPresentationFacts = {
    tieBeatInvoked: Boolean(tiePayload && tiePayload.sequence.pairs.length > 0),
    // A tie's clash is one mutual exchange per tied pair: the attacker's blow
    // and the defender's counter both paint a stroke.
    strikeCount: tiePayload ? tiePayload.sequence.pairs.length * 2 : 0,
    removedCardCount: removed.size,
    removedCardIds: [...removed],
    tiedPairs: (tiePayload?.sequence.pairs ?? []).map((pair) => ({
      attacker: pair.attackerCardId,
      defender: pair.defenderCardId,
    })),
    markerDepths: faceOffMarkerDepths(),
    capturedDepths: presentation.depths.map((fact) => fact.depth),
  };

  return {
    arenaFacts,
    archetype,
    initiator,
    outcome: steps.map((step) => step.outcome).join('|'),
    log,
    path: log.filter((entry) => (STRUCTURAL_BEATS as readonly string[]).includes(entry)),
    content: log.filter((entry) => (CONTENT_BEATS as readonly string[]).includes(entry)),
    timers: log
      .filter((entry) => entry.startsWith('timer:'))
      .map((entry) => Number(entry.slice('timer:'.length))),
    outcomes: steps.map((step) => step.outcome),
    unStagedRemovals,
    duelPairOptions,
    harness,
  };
}

// ── Adversary-initiated fixtures ───────────────────────────
//
// The player-initiated roster lives in `arenaStandOffFixtures` (one fixture per
// production archetype). The adversary-initiated cells use the same archetypes
// with the roles swapped and the adversary's own roster ids, chosen so the
// deterministic policy's winning rung lands on the contest (a winning placement
// is always preferred, so the cell is reachable without a hand-picked slot).

/** An empty board with only the named slots occupied and the given hands. */
function adversaryState(options: {
  readonly seed: string;
  readonly adversaryHand: readonly string[];
  readonly playerSlot?: readonly { spiritId: string; year: number }[];
  readonly playerSupport?: readonly { spiritId: string; year: number }[];
  readonly adversarySupport?: readonly string[];
}): RisingState {
  const base = createInitialState({
    seed: options.seed,
    drawDeck: ['hugh-de-lacy'],
    startingHand: [],
    // Two spares so the adversary is never immobile after its placement (the
    // end condition would otherwise end the match mid-presentation).
    adversaryDeck: ['thomas-de-clare', 'john-fitzgerald-desmond'],
    adversaryHand: [...options.adversaryHand],
  });
  const playerCards = (cards: readonly { spiritId: string; year: number }[]) =>
    cards.map((card) => ({ ...card, eraId: 'norman-lordship' }));
  const adversaryCards = (cards: readonly string[]) =>
    cards.map((adversaryId) => ({ adversaryId, eraId: 'norman-lordship' }));
  return {
    ...base,
    board: base.board.map((_slot, index) => ({
      player: index === ARENA_FIXTURE_SLOT
        ? playerCards(options.playerSlot ?? [])
        : index === 1
          ? playerCards(options.playerSupport ?? [])
          : [],
      adversary: index === ARENA_FIXTURE_SLOT
        ? adversaryCards([])
        : index === 3
          ? adversaryCards(options.adversarySupport ?? [])
          : [],
    })),
    playerVp: 0,
    adversaryVp: 0,
  };
}

/** Adversary win, no support: king-john (3) beats aoife-mac-murrough (1). */
function adversaryWonState(): RisingState {
  return adversaryState({
    seed: 'chart-adversary-won',
    adversaryHand: ['king-john'],
    playerSlot: [{ spiritId: 'aoife-mac-murrough', year: 1145 }],
  });
}

/** Adversary **attacker** support, decided: king-john (3) + henry-ii (1). */
function adversaryAttackerSupportState(): RisingState {
  return adversaryState({
    seed: 'chart-adversary-attacker-support',
    adversaryHand: ['king-john'],
    adversarySupport: ['henry-ii'],
    playerSlot: [{ spiritId: 'aoife-mac-murrough', year: 1145 }],
  });
}

// ── The chart ──────────────────────────────────────────────

describe('face-off path chart (RISE-0MWMPAW9P002DGZF, parent AC2/AC4)', () => {
  beforeEach(() => {
    setProgressionMechanicOverride('progressiveFaceOff');
  });
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  /** The producer's archetype roster, one row per face-off class. */
  const PLAYER_CHART = [
    { archetype: 'single slot / spirit win', fixture: arenaWonState, playedCardId: 'john-de-courcy', outcome: 'player' },
    { archetype: 'single slot / adversary win', fixture: arenaLostState, playedCardId: 'aoife-mac-murrough', outcome: 'adversary' },
    { archetype: 'single slot / draw', fixture: arenaTieState, playedCardId: 'john-de-courcy', outcome: 'tie' },
    { archetype: 'attacker support / spirit win', fixture: arenaAttackerSupportState, playedCardId: 'john-de-courcy', outcome: 'player' },
    { archetype: 'defender support / adversary win', fixture: arenaDefenderSupportState, playedCardId: 'john-de-courcy', outcome: 'adversary' },
    { archetype: 'attacker support / adversary win (swept)', fixture: arenaAttackerSupportSweptState, playedCardId: 'aoife-mac-murrough', outcome: 'adversary' },
    { archetype: 'both supports / spirit win', fixture: arenaDecidedWithSupportState, playedCardId: 'john-de-courcy', outcome: 'player' },
    { archetype: 'both supports / draw', fixture: arenaTieWithSupportState, playedCardId: 'john-de-courcy', outcome: 'tie' },
    { archetype: 'role tie / slot 0 / shifting draw', fixture: arenaRoleTieSlotZeroState, slotIndex: 0, playedCardId: 'john-de-courcy', outcome: 'tie' },
  ] as const;

  const ADVERSARY_CHART = [
    { archetype: 'single slot / adversary win', fixture: adversaryWonState, outcome: 'adversary' },
    { archetype: 'attacker support / adversary win', fixture: adversaryAttackerSupportState, outcome: 'adversary' },
  ] as const;

  it('charts every face-off archetype onto one structural path', () => {
    const rows = PLAYER_CHART.map((cell) =>
      driveCell({ ...cell, initiator: 'player' }));

    // Every cell really resolved its declared outcome class — a quiet discard
    // can never masquerade as a charted stand-off.
    for (const [index, row] of rows.entries()) {
      expect(row.outcomes, row.archetype).toEqual([PLAYER_CHART[index]!.outcome]);
    }

    // **The chart**: every archetype — draw included — plays the one arena
    // path, in this order.
    const expectedPath = [...STRUCTURAL_BEATS];
    for (const row of rows) {
      for (const beat of ['stageReveal', 'duelPairs', 'stageClear']) {
        expect(row.log.filter((entry) => entry === beat).length,
          `${row.archetype} — one ${beat} beat`).toBe(1);
      }
      expect(row.log, `${row.archetype} — the stand-off never ends the match`)
        .not.toContain('game-end');
      expect(row.path, `${row.archetype} — structural path`).toEqual(expectedPath);
      expect(row.log.filter((entry) => (IN_PLACE_BEATS as readonly string[]).includes(entry)),
        `${row.archetype} — no in-place beat`).toEqual([]);
    }

    // A draw is no longer the odd row out: the tie and the decided cells share
    // the identical beat order (only the content beats differ).
    const tieRows = rows.filter((row) => row.outcomes[0] === 'tie');
    const decidedRows = rows.filter((row) => row.outcomes[0] !== 'tie');
    expect(tieRows.length, 'the chart charts draws').toBe(3);
    for (const row of [...tieRows, ...decidedRows]) {
      expect(row.path, `${row.archetype} — one path for all`).toEqual(rows[0]!.path);
    }
  });

  it('records every cell\'s arena presentation facts beside its route', () => {
    // RISE-0MX0HVOMS0079JFA (child RISE-0MX0ONWEH002F399): the chart records the
    // facts a **visible** draw is judged on, for every cell, so a later change
    // cannot make a drawn beat invisible or too short without failing here. The
    // facts are observed from the step's record and the shared depth constants.
    const rows = PLAYER_CHART.map((cell) => driveCell({ ...cell, initiator: 'player' }));
    const markerDepths = faceOffMarkerDepths();

    for (const row of rows) {
      const facts = row.arenaFacts;
      expect(facts, row.archetype).toBeTruthy();
      // The result markers always sit above the opaque stage and the row cards.
      expect(facts.markerDepths.slash, `${row.archetype} — slash above the backdrop`)
        .toBeGreaterThan(facts.markerDepths.backdrop);
      expect(facts.markerDepths.slash, `${row.archetype} — slash above the rows`)
        .toBeGreaterThan(facts.markerDepths.row);
      expect(facts.markerDepths.indication, `${row.archetype} — panel above the rows`)
        .toBeGreaterThan(facts.markerDepths.row);
      // The chart records the shared constants, not a private copy.
      expect(facts.markerDepths).toEqual(markerDepths);
      // The arena stages every cell, so the chart records no display depth of its
      // own (the animator is a double here) — the facts stay honest either way.
      expect(Array.isArray(facts.capturedDepths), row.archetype).toBe(true);

      if (row.outcomes[0] === 'tie') {
        // A draw invokes the mutual-clash branch with both tied stacks paired,
        // and its clash paints a stroke per tied card (a blow and a counter).
        expect(facts.tieBeatInvoked, `${row.archetype} — tie beat invoked`).toBe(true);
        expect(facts.strikeCount, `${row.archetype} — a stroke per tied card`)
          .toBeGreaterThanOrEqual(2);
        // Both tied cards leave: the removed set holds every tied pair's cards
        // (a support roster may add the swept supporters to it as well).
        expect(facts.tiedPairs.length, `${row.archetype} — one tied pair`).toBeGreaterThanOrEqual(1);
        for (const pair of facts.tiedPairs) {
          expect(facts.removedCardIds, `${row.archetype} — the tied player card left`)
            .toContain(pair.attacker);
          expect(facts.removedCardIds, `${row.archetype} — the tied adversary card left`)
            .toContain(pair.defender);
        }
        expect(facts.removedCardCount, `${row.archetype} — at least both tied cards`)
          .toBeGreaterThanOrEqual(2);
      } else {
        // A decided cell carries no tie payload, so it can never be presented as
        // a draw.
        expect(facts.tieBeatInvoked, `${row.archetype} — no tie beat`).toBe(false);
        expect(facts.strikeCount, `${row.archetype} — no tie strikes`).toBe(0);
      }
    }
  });

  it('deepens the three draw rows with the visible-beat facts, without weakening a decided row', () => {
    // RISE-0MX0HVOMS0079JFA (child RISE-0MX0OO6XC007JZ9K AC5/AC8): the chart is
    // **deepened**, not weakened — the three draw rows assert the visible-beat
    // facts beside the routing column, and every decided row still passes.
    const rows = PLAYER_CHART.map((cell) => driveCell({ ...cell, initiator: 'player' }));
    const drawRows = rows.filter((row) => row.outcomes[0] === 'tie');
    expect(drawRows.length, 'the chart charts all three draws').toBe(3);

    for (const row of drawRows) {
      // One mutual exchange per tied pair: two strokes each (a blow and a
      // counter). The all-participant rows (RISE-0MXUB0ULW007RC7A) pair every
      // staged card of the draw — a swept supporter included — so a supported
      // draw has one pair per seated participant.
      expect(row.arenaFacts.tieBeatInvoked, `${row.archetype} — visible tie clash`).toBe(true);
      expect(row.arenaFacts.tiedPairs.length, `${row.archetype} — at least one pair`)
        .toBeGreaterThanOrEqual(1);
      expect(row.arenaFacts.strikeCount, `${row.archetype} — two strokes per tied pair`)
        .toBe(row.arenaFacts.tiedPairs.length * 2);
      // Both tied cards leave (a support roster may add its swept supporters).
      for (const pair of row.arenaFacts.tiedPairs) {
        expect(row.arenaFacts.removedCardIds, `${row.archetype} — tied player card left`)
          .toContain(pair.attacker);
        expect(row.arenaFacts.removedCardIds, `${row.archetype} — tied adversary card left`)
          .toContain(pair.defender);
      }
      expect(row.arenaFacts.removedCardCount, `${row.archetype} — both tied cards leave`)
        .toBeGreaterThanOrEqual(2);
      // The result markers read on the staged arena.
      expect(row.arenaFacts.markerDepths.slash).toBeGreaterThan(row.arenaFacts.markerDepths.row);
      expect(row.arenaFacts.markerDepths.indication)
        .toBeGreaterThan(row.arenaFacts.markerDepths.backdrop);
      // No winner flourish: a draw never pops VP, never shows the both-card
      // award and never paints a winner's indication.
      expect(row.content, `${row.archetype} — no VP pop`).not.toContain('popVp');
      expect(row.log, `${row.archetype} — no both-card award`)
        .not.toContain('showBothCardVpIndication');
      expect(row.log.filter((entry) => entry === 'showFaceOffIndication').length,
        `${row.archetype} — one DRAWN panel`).toBe(1);
    }

    // The decided rows still pass, and still take the arena path: deepening the
    // draw rows does not touch them.
    const decidedRows = rows.filter((row) => row.outcomes[0] !== 'tie');
    expect(decidedRows.length).toBeGreaterThan(0);
    for (const row of decidedRows) {
      expect(row.path, `${row.archetype} — decided path unchanged`)
        .toEqual([...STRUCTURAL_BEATS]);
      expect(row.arenaFacts.tieBeatInvoked, `${row.archetype} — not a draw`).toBe(false);
    }
  });

  it('charts the adversary-initiated face-offs onto the same path as the player', () => {
    const playerRows = PLAYER_CHART.map((cell) =>
      driveCell({ ...cell, initiator: 'player' }));
    const adversaryRows = ADVERSARY_CHART.map((cell) =>
      driveCell({ ...cell, initiator: 'adversary' }));

    // Both initiators reach the same declared outcome class.
    for (const [index, row] of adversaryRows.entries()) {
      expect(row.outcomes, `adversary — ${row.archetype}`)
        .toEqual([ADVERSARY_CHART[index]!.outcome]);
    }

    // And drive the **same** structural path — the per-side placement motion
    // (the adversary's flight and the hold that waits for it) sits outside the
    // declared window and never adds a beat to it.
    for (const row of adversaryRows) {
      for (const beat of ['stageReveal', 'duelPairs', 'stageClear']) {
        expect(row.log.filter((entry) => entry === beat).length,
          `adversary — ${row.archetype} — one ${beat} beat`).toBe(1);
      }
      expect(row.log, `adversary — ${row.archetype} — the stand-off never ends the match`)
        .not.toContain('game-end');
      expect(row.path, `adversary — ${row.archetype}`).toEqual([...STRUCTURAL_BEATS]);
      expect(row.log.filter((entry) => (IN_PLACE_BEATS as readonly string[]).includes(entry)),
        `adversary — ${row.archetype}`).toEqual([]);
    }

    // The player's own rows prove the same path from the other initiator; the
    // two charts therefore agree beat for beat (their content beats differ by
    // outcome, so the structural path is the comparison).
    expect(adversaryRows[0]!.path).toEqual(playerRows[0]!.path);
  });

  it.fails('stages every swept supporter in the arena rows and runs its attack beat (RISE-0MXUB0ULW007RC7A AC4/AC5)', () => {
    // Under the full-participant rows every member of each contributing support
    // stack is staged — including a supporter the defeat sweeps — so the swept
    // supporter is no longer left to the arena tail's un-staged crumble: it is
    // seated in the rows and attacks through the arena duel sequence.
    const rows = PLAYER_CHART.map((cell) =>
      driveCell({ ...cell, initiator: 'player' }));

    // Every removal is seated in the rows: nothing is left un-staged.
    for (const row of rows) {
      expect(row.unStagedRemovals, `${row.archetype} — every removal staged`).toEqual([]);
    }

    // The swept-supporter cell seats `ruaidri-ua-conchobair` and gives it an
    // attacker beat in the arena's duel sequence.
    const swept = rows.find((row) => row.archetype === 'attacker support / adversary win (swept)')!;
    expect(swept.arenaFacts.removedCardIds, 'the supporter really was swept')
      .toContain('ruaidri-ua-conchobair');
    const sweptAttackers = swept.duelPairOptions.flatMap((options) =>
      options.sequence.pairs.map((pair) => pair.attackerCardId));
    expect(sweptAttackers, 'the swept supporter attacks in the arena')
      .toContain('ruaidri-ua-conchobair');

    // The tie-with-support cell sweeps both sides' helpers; both are staged and
    // both attack, rather than relying on the tail exit beat.
    const tieWithSupport = rows.find((row) => row.archetype === 'both supports / draw')!;
    const tieAttackers = tieWithSupport.duelPairOptions.flatMap((options) =>
      options.sequence.pairs.map((pair) => pair.attackerCardId));
    for (const sweptId of ['henry-ii', 'ruaidri-ua-conchobair']) {
      expect(tieWithSupport.arenaFacts.removedCardIds, `${sweptId} was swept`).toContain(sweptId);
      expect(tieAttackers, `${sweptId} attacks in the tie sequence`).toContain(sweptId);
    }
  });

  it('keeps the same path under reduced motion for either initiator', () => {
    // Both initiators' rows are charted under reduced motion (parent AC5): the
    // snap is a property of the shared sequencer, not of who struck first, so
    // the adversary's rows must play the identical static path.
    const reducedCells = [
      ...PLAYER_CHART.map((cell) => ({ cell, initiator: 'player' as const })),
      ...ADVERSARY_CHART.map((cell) => ({ cell, initiator: 'adversary' as const })),
    ];
    const paths: string[][] = [];
    for (const { cell, initiator } of reducedCells) {
      const row = driveCell({ ...cell, initiator, reducedMotion: true });
      // Reduced motion still routes every class through the static arena: the
      // same reveal → duels → clear sequence, painted on the commit tick.
      for (const beat of ['stageReveal', 'duelPairs', 'stageClear']) {
        expect(row.log, `reduced — ${initiator} — ${row.archetype} (${beat})`).toContain(beat);
      }
      expect(row.log, `reduced — ${initiator} — ${row.archetype}`).not.toContain('duelExchange');
      // Nothing is scheduled and no travel runs.
      expect(row.timers, `reduced — ${initiator} — ${row.archetype}`).toEqual([]);
      paths.push([...row.path]);
    }

    // Every cell — player- or adversary-initiated — snaps down the same path.
    for (const path of paths) {
      expect(path, 'reduced motion — one static path for both initiators')
        .toEqual(paths[0]!);
    }
    // The roster really covered both initiators, so the check is not vacuous.
    expect(
      reducedCells.filter(({ initiator }) => initiator === 'adversary').length,
      'the adversary rows are charted under reduced motion',
    ).toBe(ADVERSARY_CHART.length);
  });

  it.fails('gives every participating card its attacker beat under reduced motion for either initiator (parent AC6)', () => {
    // Reduced motion preserves the same information as full motion: every
    // participating card still takes an attacker beat in the arena sequence
    // (never dropped because it is a supporter or absorbed no damage), for
    // both initiators.
    const cells = [
      ...PLAYER_CHART.map((cell) => ({ cell, initiator: 'player' as const })),
      ...ADVERSARY_CHART.map((cell) => ({ cell, initiator: 'adversary' as const })),
    ];
    for (const { cell, initiator } of cells) {
      const row = driveCell({ ...cell, initiator, reducedMotion: true });
      const attackers = row.duelPairOptions.flatMap((options) =>
        options.sequence.pairs.map((pair) => pair.attackerCardId));
      // Every removed participant attacks at least once, statically.
      for (const removedId of row.arenaFacts.removedCardIds) {
        expect(attackers, `reduced ${initiator} — ${row.archetype} — ${removedId} attacks`)
          .toContain(removedId);
      }
    }

    // The surviving zero-damage supporter of the attacker-support win attacks
    // too (it absorbs nothing, so only the all-participant rule can stage it).
    const supportWin = driveCell({
      ...PLAYER_CHART.find((cell) => cell.archetype === 'attacker support / spirit win')!,
      initiator: 'player',
      reducedMotion: true,
    });
    const supportAttackers = supportWin.duelPairOptions.flatMap((options) =>
      options.sequence.pairs.map((pair) => pair.attackerCardId));
    expect(supportAttackers, 'the zero-damage supporter attacks statically')
      .toContain('aoife-mac-murrough');
  });

  it('settles every step statically when the renderer cannot stage the arena', () => {
    // The non-arena fixture (RISE-0MWR0QDFW002I4LZ AC3): no `layout.arena`
    // bands and no backdrop hook, so `presentArenaStep` declines and the step
    // must settle on the resolved board the settled repaint already painted —
    // never through the retired in-place beat. Driven under both immediate
    // mechanics: `instantFaceOff` is the one that holds a discard pile for its
    // disposal flights, so the pile-release assertion is not vacuous.
    let heldPiles = 0;
    for (const mechanic of ['progressiveFaceOff', 'instantFaceOff'] as const) {
      setProgressionMechanicOverride(mechanic);
      for (const cell of PLAYER_CHART) {
        const row = driveCell({
          ...cell,
          initiator: 'player',
          harness: { arena: false },
        });
        const label = `${mechanic} — ${row.archetype}`;

        // Static settlement: no stage beat and no in-place stand-in.
        expect(
          row.log.filter((entry) => ['stageReveal', 'duelPairs', 'stageClear'].includes(entry)),
          `${label} — no arena beat`,
        ).toEqual([]);
        expect(row.path, `${label} — static settlement`).toEqual([...STATIC_SETTLEMENT_BEATS]);
        expect(
          row.log.filter((entry) => (IN_PLACE_BEATS as readonly string[]).includes(entry)),
          `${label} — no in-place beat`,
        ).toEqual([]);

        // The resolution gate still releases on the derived offset, so the
        // turn cannot stall on a renderer with no stage.
        expect(row.log.filter((entry) => entry === 'gate-release'), `${label} — gate`)
          .toHaveLength(1);

        // Every discard pile the capture held is released by the gate-release
        // safety net — never left showing a stale top card.
        const held = row.harness.discardHolds.mock.calls.map((call) => call[0] as string);
        const released = row.harness.discardReleases.mock.calls.map(
          (call) => call[0] as string,
        );
        heldPiles += held.length;
        for (const side of held) {
          expect(released, `${label} — pile ${side} released`).toContain(side);
        }
      }
    }
    // The disposal mechanic really did hold a pile, so the check above guards
    // something real.
    expect(heldPiles, 'a disposal step held a discard pile').toBeGreaterThan(0);
  });

  it('re-hosts the decided step audio on retained beats under reduced motion', () => {
    // The retired in-place beat used to carry the decided step's slash SFX, so
    // the reduced-motion branch now delivers it through `attackCard`'s
    // no-travel mode (RISE-0MWR0QDFW002I4LZ AC5). The winner's `+N VP` pop is
    // re-hosted on `popVp`, guarded by `ownStrengthVp > 0`; the both-card rule
    // that could award it is retired (Q9/AC4), so no fixture records one.
    const won = driveCell({
      archetype: 'reduced audio — single slot / spirit win',
      initiator: 'player',
      fixture: arenaWonState,
      playedCardId: 'john-de-courcy',
      reducedMotion: true,
      harness: { resolveWinnerSprite: true },
    });
    expect(won.log.filter((entry) => entry === 'attackCard'), 'the slash SFX plays')
      .toHaveLength(1);
    // The arena is still shown, statically.
    for (const beat of ['stageReveal', 'duelPairs', 'stageClear']) {
      expect(won.log, `reduced audio — ${beat}`).toContain(beat);
    }

    const tie = driveCell({
      archetype: 'reduced audio — single slot / draw',
      initiator: 'player',
      fixture: arenaTieState,
      playedCardId: 'john-de-courcy',
      reducedMotion: true,
      harness: { resolveWinnerSprite: true },
    });
    // A draw has no winner to slash and no award to pop, and it is presented
    // statically on the arena like every other class.
    expect(tie.log).not.toContain('attackCard');
    expect(tie.log).not.toContain('popVp');
    expect(tie.log, 'reduced audio — draw still reaches the arena').toContain('duelPairs');
  });

  it('hands a drawn step a tie duel sequence with attack pairs, not a fade beat', () => {
    // The producer's 2026-12-01 rejection (RISE-0MX4UV16W0088AC6): on a tie the
    // attack animations did not play. The controller must therefore offer the
    // arena a real fight — a tie sequence whose pairs both land on zero — and no
    // separate removal payload the animator could reduce to a fade.
    const draws = [
      { archetype: 'draw', fixture: arenaTieState, slotIndex: ARENA_FIXTURE_SLOT },
      {
        archetype: 'draw with support',
        fixture: arenaTieWithSupportState,
        slotIndex: ARENA_FIXTURE_SLOT,
      },
      { archetype: 'role-tie slot 0', fixture: arenaRoleTieSlotZeroState, slotIndex: 0 },
    ] as const;
    for (const cell of draws) {
      const row = driveCell({
        archetype: cell.archetype,
        initiator: 'player',
        fixture: cell.fixture,
        slotIndex: cell.slotIndex,
        playedCardId: 'john-de-courcy',
      });
      const options = row.duelPairOptions[0];
      expect(options, `${cell.archetype} — the arena duels`).toBeTruthy();
      expect(options!.sequence.tie, cell.archetype).toBe(true);
      expect(
        options!.sequence.pairs.length,
        `${cell.archetype} — a draw carries attack pairs`,
      ).toBeGreaterThan(0);
      for (const pair of options!.sequence.pairs) {
        // Both sides of a draw leave the board, so both land on zero.
        expect(pair.attackerFinalStrength, `${cell.archetype} — attacker ends at zero`).toBe(0);
        expect(pair.defenderFinalStrength, `${cell.archetype} — defender ends at zero`).toBe(0);
      }
      // No separate tie-removal payload remains on the options.
      expect('tieRemoval' in options!, `${cell.archetype} — no fade payload`).toBe(false);
    }
  });

  it('drives every contested placement through the one shared sequencer', () => {
    // The structural guarantee behind the chart: whichever initiator strikes,
    // the pre-window wiring and the cascade both run through
    // `presentContestedPlacement` (RISE-0MWMRBSHP003UMNO), so the path is a
    // property of the step record, never of the initiator.
    for (const initiator of ['player', 'adversary'] as const) {
      const row = driveCell({
        archetype: `sequencer — ${initiator}`,
        initiator,
        fixture: initiator === 'player' ? arenaWonState : adversaryWonState,
        playedCardId: 'john-de-courcy',
      });
      const controller = row.harness.controller as unknown as Record<string, unknown>;
      expect(typeof controller['presentContestedPlacement'], initiator).toBe('function');
      expect(row.log, initiator).toContain('presentProgressiveCascade');
    }
  });
});
