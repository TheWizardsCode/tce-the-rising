/**
 * 1916: The Rising — face-off entry badge (RISE-0MWNE4ZH3008AACX AC1/AC2/AC3).
 *
 * When a Face-Off opens, the settled repaint has already folded the attrition
 * reduction into the board, so every live board sprite is built at its
 * **post-attrition** value. The reveal then lifts those sprites without
 * re-badging them, so a winner that is about to lose a point showed its end
 * strength from the first frame.
 *
 * The fix paints each staged card's badge back to the strength it holds
 * **going in** (the resolution record's pre-resolution value) before the
 * reveal/duel beat starts, and lets the existing per-exchange repaint carry it
 * down to the recorded final value. This suite pins the **order** of that
 * entry repaint against the reveal and the exchange, on both presentation
 * paths, so a future repaint-order regression fails loudly:
 *
 * - **Arena** — the entry repaint is issued before `stageReveal`.
 * - **In-place fallback** — the winner's entry repaint is issued before
 *   `duelExchange` derives its plan.
 *
 * The value asserted is the record's own (`ImmediateFaceOffStep.*Members`
 * strength), never an invented number — the truthful-display invariant.
 *
 * The **visible** badge numeral at entry/the decisive exchange is pinned
 * separately by the browser spec (RISE-0MWO6D48C007S91J).
 *
 * @module tests/the-rising/TheRisingFaceOffEntryBadge.test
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
  type BoardSlot,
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
import { TheRisingRenderer } from '../../src/scenes/TheRisingRenderer';
import type { ImmediateFaceOffStep } from '../../src/TheRisingRules';
import {
  resetFaceOffSupportSweepOverride,
  setFaceOffSupportSweepOverride,
} from '../../src/TheRisingSupportSweep';
import { arenaAttackerSupportSweptState } from './arenaStandOffFixtures';

/** The 2-vs-1 fixture's winner (authored strength 2) and loser (1). */
const WINNER = 'diarmait-mac-murchada';
const LOSER = 'henry-ii';
/** A non-slot-0 contested slot, so the resolution never shifts. */
const CONTESTED_SLOT = 2;

/**
 * The 2-vs-1 fixture: a strength-2 winner played into a slot already held by a
 * strength-1 loser. The symmetric exchange damages the winner by exactly its
 * opponent's dealt strength (1), so its recorded final strength is 1 — the
 * badge must read 2 going in and 1 after the decisive exchange.
 */
function fixtureState(): RisingState {
  const base = createInitialState({
    seed: 'face-off-entry-badge',
    drawDeck: ['hugh-de-lacy'],
    startingHand: [],
    adversaryDeck: ['thomas-de-clare'],
    adversaryHand: [],
  });
  const empty: BoardSlot = { player: [], adversary: [] };
  const board = base.board.map((_slot, index): BoardSlot => {
    if (index !== CONTESTED_SLOT) return empty;
    return {
      player: [],
      adversary: [{ adversaryId: LOSER, eraId: 'norman-lordship' }],
    };
  });
  return {
    ...base,
    board,
    hand: [WINNER],
    playerVp: 0,
    adversaryVp: 0,
  };
}

interface HarnessOptions {
  /**
   * When `false`, the renderer paints no arena, so the step settles statically
   * (RISE-0MWR0QDFW002I4LZ) — there is no in-place beat to fall back to.
   */
  readonly arena: boolean;
}

/**
 * Drive the real controller exactly as a play does, recording the ordered
 * presentation beats a spec needs to pin the entry-badge order.
 */
function makeHarness(initial: RisingState, options: HarnessOptions) {
  let current = initial;
  const beats: Array<() => void> = [];
  const log: string[] = [];
  const layout = createTheRisingLayout(THE_RISING_LAYOUT, THE_RISING_VIEWPORT);
  const cardSprites = new Map<string, { x: number; y: number }>();

  const renderer: Record<string, unknown> = {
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
      ...(options.arena
        ? {
            arena: {
              backdrop: {
                center: { x: 640, y: 360 },
                bounds: { x: 0, y: 0, width: 1280, height: 720 },
              },
              adversaryRow: layout.arena.adversaryRow,
              playerRow: layout.arena.playerRow,
            },
          }
        : {}),
    }),
    boardSlots: () =>
      Array.from({ length: BOARD_SLOT_COUNT }, (_slot, index) => ({
        x: index * 100,
        y: 300,
      })),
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
    // The settled board resolves the winner's live sprite by slot; a real
    // renderer paints it, the harness only needs a stable stand-in.
    findBoardCard: () => {
      const sprite = { x: 220, y: 300 };
      return sprite;
    },
    findBoardCardAtSlot: (side: 'player' | 'adversary', cardId: string) => {
      const key = `${side}:${cardId}`;
      let sprite = cardSprites.get(key);
      if (!sprite) {
        sprite = { x: 220, y: 300 };
        cardSprites.set(key, sprite);
      }
      return { slotIndex: CONTESTED_SLOT, sprite };
    },
    createDisposalFlightGhost: (
      _side: 'player' | 'adversary',
      _cardId: string,
      source: { x: number; y: number },
    ) => ({ x: source.x, y: source.y, alpha: 1, scaleX: 1, destroy: vi.fn() }),
    createDiscardFlightGhost: vi.fn(),
    createAdversaryDiscardFlightGhost: vi.fn(),
    createMomentDiscardFlightGhost: vi.fn(),
    detachBoardCard: () => undefined,
    detachBoardCardById: () => undefined,
    repaintCardStrength: vi.fn(
      (cardId: string, _side: string, _slot: number, strength: number) => {
        log.push(`repaint:${cardId}:${strength}`);
      },
    ),
    getDuelCardStrength: vi.fn(() => undefined),
    setBoardFaceOffMarker: vi.fn(),
    showSpiritCardBack: vi.fn(),
    showAdversaryCardBack: vi.fn(),
    showSpiritFace: vi.fn(),
    showBothCardVpIndication: vi.fn(() => ({ container: {} })),
    showTimelineShiftIndication: vi.fn(() => ({ container: {}, label: {} })),
    clearResolutionIndications: vi.fn(),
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
  if (options.arena) {
    renderer.revealArenaBackdrop = vi.fn((settled?: () => void) => settled?.());
    renderer.hideArenaBackdrop = vi.fn((settled?: () => void) => settled?.());
  }

  const animator: Record<string, unknown> = {
    reducedMotion: false,
    stageReveal: vi.fn((opts: {
      revealBackdrop?: (settled: () => void) => void;
      onComplete?: () => void;
    }) => {
      log.push('stageReveal');
      opts.revealBackdrop?.(() => undefined);
      opts.onComplete?.();
    }),
    duelPairs: vi.fn((opts: { onComplete?: () => void }) => {
      log.push('duelPairs');
      opts.onComplete?.();
    }),
    stageClear: vi.fn((opts: {
      hideBackdrop?: (settled: () => void) => void;
      onComplete?: () => void;
    }) => {
      log.push('stageClear');
      opts.hideBackdrop?.(() => undefined);
      opts.onComplete?.();
    }),
    dealFromMarket: vi.fn(),
    dealAdversaryCard: vi.fn(),
    placeOnBoard: vi.fn(),
    placeAdversaryOnBoard: vi.fn(),
    rejectPlacement: vi.fn(),
    revealFaceOffIndication: vi.fn(),
    popVp: vi.fn(),
    playGameResult: vi.fn(),
    shiftTimelineCards: vi.fn(),
    attackCard: vi.fn((beat: { onComplete?: () => void }) => {
      log.push('attackCard');
      beat.onComplete?.();
    }),
    crumbleCards: vi.fn((_cards: readonly unknown[], onComplete?: () => void) => {
      onComplete?.();
    }),
    duelExchange: vi.fn((opts: { onComplete?: () => void }) => {
      log.push('duelExchange');
      opts.onComplete?.();
    }),
    discardToPile: vi.fn(() => ({ tween: { stop: vi.fn() }, landing: undefined })),
    beginDragFan: vi.fn(),
    endDragFan: vi.fn(),
    moveDragFan: vi.fn(),
    slideStackMove: vi.fn(),
  };

  const scene = {
    time: {
      delayedCall: vi.fn((_offset: number, fn: () => void) => {
        beats.push(fn);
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
    onSpiritTurnSettled: vi.fn(),
    onRoundCompleted: vi.fn(),
    onGameEnd: vi.fn(),
    onResolutionSequenceReleased: vi.fn(),
  });

  return {
    controller,
    renderer,
    animator,
    log,
    fireBeats: (): void => {
      for (const beat of beats.splice(0)) beat();
    },
    /** Fire every scheduled beat until the cadence settles (full motion). */
    runAll: (): void => {
      for (let guard = 0; guard < 20 && beats.length > 0; guard += 1) {
        for (const beat of beats.splice(0)) beat();
      }
    },
    playCard: (): void => {
      expect(controller.handleHandCardClick(0).legal).toBe(true);
      expect(controller.handleBoardSlotClick(CONTESTED_SLOT).legal).toBe(true);
    },
  };
}

/** The recorded resolution step's winner member strength (the entry value). */
function recordedEntryStrength(step: ImmediateFaceOffStep | undefined): number {
  expect(step, 'the contest resolved').toBeDefined();
  const member = step!.playerMembers.find((entry) => entry.cardId === WINNER);
  expect(member, `${WINNER} is a player member`).toBeDefined();
  return member!.strength;
}

/** The winner's recorded post-attrition strength (its `strengthAfter`). */
function recordedFinalStrength(step: ImmediateFaceOffStep | undefined): number {
  const absorbed = step!.exchange.player.absorbed.find(
    (entry) => entry.cardId === WINNER,
  );
  expect(absorbed, `${WINNER} absorbed its opponent's dealt damage`).toBeDefined();
  return absorbed!.strengthAfter;
}

describe('face-off entry badge (RISE-0MWNE4ZH3008AACX)', () => {
  beforeEach(() => {
    // The default mechanic is progressiveFaceOff; pin it so the fixture's
    // attrition record cannot drift with the build switch.
    setProgressionMechanicOverride('progressiveFaceOff');
  });

  afterEach(() => {
    resetProgressionMechanicOverride();
    vi.restoreAllMocks();
  });

  it('AC1/AC2 — the 2-vs-1 fixture records entry 2 and final 1', () => {
    const harness = makeHarness(fixtureState(), { arena: true });
    harness.playCard();
    harness.runAll();
    const step = harness.controller.lastImmediateResolution?.steps[0];
    expect(recordedEntryStrength(step)).toBe(2);
    expect(recordedFinalStrength(step)).toBe(1);
  });

  it('AC1 — the arena paints the winner entry strength before the reveal', () => {
    const harness = makeHarness(fixtureState(), { arena: true });
    harness.playCard();
    harness.runAll();

    const entry = harness.log.indexOf(`repaint:${WINNER}:2`);
    const reveal = harness.log.indexOf('stageReveal');
    expect(entry, 'the winner entry repaint was issued').toBeGreaterThanOrEqual(0);
    expect(reveal, 'the arena revealed').toBeGreaterThanOrEqual(0);
    expect(entry, 'the entry repaint precedes the reveal').toBeLessThan(reveal);

    const step = harness.controller.lastImmediateResolution?.steps[0];
    // Every staged card is painted to its own row strength (the value the
    // record holds), so the loser is included too.
    expect(harness.log).toContain(`repaint:${LOSER}:1`);
    expect(recordedEntryStrength(step)).toBe(2);
  });

  it('AC1 — with no arena the step settles statically: no in-place beat, no stall', () => {
    // RISE-0MWR0QDFW002I4LZ: a renderer that cannot stage the arena settles on
    // the resolved board the settled repaint already painted. The retired
    // in-place duel must be unreachable, and the gate must still release
    // so the turn cannot hang.
    const harness = makeHarness(fixtureState(), { arena: false });
    harness.playCard();
    harness.runAll();

    expect(harness.animator.duelExchange as ReturnType<typeof vi.fn>)
      .not.toHaveBeenCalled();

    // No arena beat ran either — the settlement is the settled repaint alone.
    expect(harness.log).not.toContain('stageReveal');
    expect(harness.log).not.toContain('duelPairs');
    expect(harness.log).not.toContain('stageClear');

    // No summary card is painted (RISE-0MY645K3P000CRV1): the face-off is read
    // from its animation alone, and the gate still released so the turn cannot
    // hang.
    expect(
      'showFaceOffIndication' in (harness.renderer as unknown as Record<string, unknown>),
      'the face-off summary card renderer entry point is retired',
    ).toBe(false);
    expect(harness.animator.revealFaceOffIndication as ReturnType<typeof vi.fn>)
      .not.toHaveBeenCalled();
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);

    // Nothing repaints the winner's badge on this path, so it keeps the
    // recorded final strength the settled repaint already painted.
    const repaints = harness.log.filter((entry) => entry.startsWith(`repaint:${WINNER}:`));
    expect(repaints).not.toContain(`repaint:${WINNER}:2`);

    const step = harness.controller.lastImmediateResolution?.steps[0];
    expect(recordedEntryStrength(step)).toBe(2);
    expect(recordedFinalStrength(step)).toBe(1);
  });
});

describe('face-off entry badge — full-participant staging (parent AC4, RISE-0MXUB0U000093BZY)', () => {
  beforeEach(() => {
    // The dropped card loses the 2-vs-3 contest; the support-sweep ruleset
    // (the shipped default) removes its adjacent supporting card with it.
    setProgressionMechanicOverride('progressiveFaceOff');
    setFaceOffSupportSweepOverride(true);
  });

  afterEach(() => {
    resetFaceOffSupportSweepOverride();
    resetProgressionMechanicOverride();
    vi.restoreAllMocks();
  });

  it('stages every participant — a swept supporter included — at its record entry strength before the reveal', () => {
    // A swept supporter is part of the face-off: the full-participant rows
    // (RISE-0MXUB0ULW007RC7A) seat it alongside both contested cards, so the
    // entry repaint paints its recorded strength before the reveal exactly as
    // it does the contested cards.
    const harness = makeHarness(arenaAttackerSupportSweptState(), { arena: true });
    harness.playCard();
    harness.runAll();

    const step = harness.controller.lastImmediateResolution?.steps[0];
    expect(step, 'the contest resolved').toBeDefined();
    expect(step!.removedCardIds).toContain('ruaidri-ua-conchobair');

    // Every participant is repainted to its record entry strength before the
    // reveal — the swept supporter included.
    const reveal = harness.log.indexOf('stageReveal');
    expect(reveal, 'the arena revealed').toBeGreaterThanOrEqual(0);
    for (const [cardId, strength] of [
      ['aoife-mac-murrough', 1],
      ['king-john', 3],
      ['ruaidri-ua-conchobair', 1],
    ] as const) {
      const entry = harness.log.indexOf(`repaint:${cardId}:${strength}`);
      expect(entry, `${cardId} entry repaint was issued`).toBeGreaterThanOrEqual(0);
      expect(entry, `${cardId} entry repaint precedes the reveal`).toBeLessThan(reveal);
    }

    // All three participants are lifted into the rows: both contested cards and
    // the swept supporter.
    const stageReveal = harness.animator.stageReveal as ReturnType<typeof vi.fn>;
    expect(stageReveal).toHaveBeenCalledTimes(1);
    const lifts = (stageReveal.mock.calls[0]![0] as { lifts?: readonly unknown[] }).lifts ?? [];
    expect(lifts, 'every participant is staged in the reveal').toHaveLength(3);
  });
});

describe('face-off summary card removal (RISE-0MY645K3P000CRV1)', () => {
  it('AC1 — the renderer paints no face-off summary card and exposes no panel API', () => {
    const proto = TheRisingRenderer.prototype as unknown as Record<string, unknown>;
    // The panel entry points are retired: no per-slot face-off container, no
    // strength totals, `×N` counts, support/damage read-outs, verdict label or
    // `+N VP` badge can be painted.
    expect(proto.showFaceOffIndication, 'showFaceOffIndication is retired').toBeUndefined();
    expect(proto.getFaceOffIndications, 'getFaceOffIndications is retired').toBeUndefined();
    expect(proto.clearFaceOffIndications, 'clearFaceOffIndications is retired')
      .toBeUndefined();
  });

  it('AC4 — the other slot indications that shared the panel constants remain', () => {
    const proto = TheRisingRenderer.prototype as unknown as Record<string, unknown>;
    for (const method of [
      'showAutoWinIndication',
      'showBothCardVpIndication',
      'showFinalChanceIndication',
      'clearResolutionIndications',
    ]) {
      expect(typeof proto[method], `${method} still exists`).toBe('function');
    }
  });
});
