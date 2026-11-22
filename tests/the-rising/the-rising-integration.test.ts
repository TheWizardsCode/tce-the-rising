import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROSTER, isMomentId } from '../../src/TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  RISING_STATE_VERSION,
  STARTING_HAND_SIZE,
  createAdversaryDeck,
  createDecorrelatedAdversaryDeck,
  createFreshSessionState,
  createInitialState,
  deserializeRisingState,
  serializeRisingState,
  topOfStack,
  transition,
  type BoardSlot,
  type RisingState,
  type SpiritPlacement,
} from '../../src/TheRisingState';
import { deserializeRisingStateVersioned } from '../../src/TheRisingSaveLoad';
import { drawCard } from '../../src/TheRisingEconomy';
import { playAdversaryRound } from '../../src/TheRisingAdversary';
import {
  figureToBoardCard,
  foldImmediateResolution,
  loopBoardToStateBoard,
  resolveBoardFaceOffs,
  resolveImmediateFaceOffs,
  type LoopBoard,
} from '../../src/TheRisingRules';
import { ADVERSARIES } from '../../src/TheRisingContent';
import { readTieSlotRecord, tiedSlotBoard } from './risingMatchHarness';
import { pinLegacyAttrition } from './attritionConditioning';
import { pinLegacySupportSweep } from './supportSweepConditioning';
import { pinLegacyLoserAttenuation } from './loserAttenuationConditioning';
import { pinLegacySlotZeroShift } from './slot0ShiftConditioning';

// The legacy (pre-attrition-default) ruleset is pinned per spec; see
// `attritionConditioning`.
pinLegacyAttrition();
pinLegacyLoserAttenuation();
// The slot-0 tie/shift pins in this file run behind the slot-0 shift flag
// override (RISE-0MWJ8K6TZ006UY94 AC3).
pinLegacySlotZeroShift();

// The scene-side gating contract (RISE-0MVCRIAP3004RQF8) is asserted at the
// turn-controller seam in Node: Phaser and the @ui drag-drop factory are
// mocked so the controller (and the renderer/animator modules it imports as
// values) load without a browser, while the pure rules stay real.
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

import { TheRisingTurnController } from '../../src/scenes/TheRisingTurnController';


import {
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';

// Pin the shipped default mechanic for the controller-driven tests so the
// suite cannot drift when a build overrides the flag.
beforeEach(() => {
  setProgressionMechanicOverride('progressiveFaceOff');
});
afterEach(() => {
  resetProgressionMechanicOverride();
});

// Three real spirits, all in the Norman-Lordship chapter, in canonical deck
// order so draws are deterministic.
const EARLIEST = 'diarmait-mac-murchada';
const MIDDLE = 'ruaidri-ua-conchobair';
const LATEST = 'aoife-mac-murrough';
const TARGETS = [EARLIEST, MIDDLE, LATEST] as const;

/**
 * A small, controllable session: the three targets as the draw deck order, a
 * fixed adversary deck, and empty hands so draws are controlable.
 */
function sessionState(overrides: Partial<RisingState> = {}): RisingState {
  return {
    ...createInitialState({
      seed: 'integration-seed',
      drawDeck: [...TARGETS, 'beded-the-stammerer'],
      startingHand: [],
      adversaryDeck: ['henry-ii', 'strongbow'],
    }),
    ...overrides,
  };
}

/** Draw the front card: the card lands in hand for free (AC2). */
function drawIntoHand(state: RisingState): { state: RisingState; drawn: string } {
  const drawn = drawCard(state);
  expect(drawn.result.legal).toBe(true);
  expect(drawn.spirit).not.toBeNull();
  const spiritId = drawn.spirit!.id;
  expect(drawn.state.hand).toContain(spiritId);
  return { state: drawn.state, drawn: spiritId };
}

describe('The Rising — confirmed full-board integration (AC1/AC4)', () => {
  it('runs a free-draw round: card to hand, adversary plays to the shared board', () => {
    const initial = sessionState({ adversaryHand: ['henry-ii'] });
    const drawn = drawIntoHand(initial);

    // Free draw: no Memory cost, the card is in hand immediately.
    expect(drawn.drawn).toBe(EARLIEST);
    expect(drawn.state.hand).toContain(EARLIEST);

    // The adversary turn places onto the shared board with no face-off: a
    // placement only contests a slot the other side already holds.
    const round = playAdversaryRound(drawn.state);
    expect(round.result.legal).toBe(true);
    expect(round.play.adversaryId).toBe('henry-ii');
    expect(round.play.slotIndex).not.toBeNull();
    expect(round.play.faceOff).toBeNull();
  });

  it('plays a hand card onto a free board slot, then the round closes', () => {
    let state = sessionState();
    state = drawIntoHand(state).state;
    state = drawIntoHand(state).state;
    expect(state.hand).toHaveLength(2);

    const placed = transition(state, {
      type: 'place-spirit',
      slotIndex: 0,
      placement: { spiritId: EARLIEST, eraId: 'norman-lordship', year: 1110 },
    });
    expect(placed.result.legal).toBe(true);
    expect(topOfStack(placed.state.board, 0, 'player')?.spiritId).toBe(EARLIEST);
    expect(placed.state.hand).not.toContain(EARLIEST);

    const round = playAdversaryRound(placed.state);
    expect(round.result.legal).toBe(true);
    // A placement never scores on its own: resolution happens on a contest.
    expect(round.play.faceOff).toBeNull();
  });

  it('deals the starting hand of three at session creation', () => {
    // Figure-only deck size pin (composition is covered by
    // TheRisingMomentDeckWiring, RISE-0MWR1A414003RSF3).
    const state = createInitialState({ seed: 'hand-deal', spiritMoments: [] });
    expect(state.hand).toHaveLength(STARTING_HAND_SIZE);
    expect(state.drawDeck.length + state.hand.length).toBe(ROSTER.spirits.length);
  });

  it('deals an adversary hand of three under the confirmed cap', () => {
    const state = createInitialState({ seed: 'adversary-hand' });
    expect(state.adversaryHand).toHaveLength(STARTING_HAND_SIZE);
    expect(state.adversaryHand.length).toBeLessThanOrEqual(5);
  });

  it('tracks a deterministic adversary deck permutation', () => {
    const first = createInitialState({ seed: 'adv-deck' });
    const second = createInitialState({ seed: 'adv-deck' });
    const other = createInitialState({ seed: 'other-deck' });
    expect(first.adversaryDeck).toEqual(second.adversaryDeck);
    expect(first.adversaryDeck).not.toEqual(other.adversaryDeck);
  });

  it('a fresh session decorrelates the two decks while explicit seeds stay deterministic', () => {
    // Fixed fresh-session seed (the old constant `0`): no authored spirit /
    // canonical-counter pair shares a deck position (RISE-0MWJNYT28006UZFK AC2).
    const session = createFreshSessionState(() => 0);
    const adversaryOrder = [...session.adversaryHand, ...session.adversaryDeck];
    const spiritOrder = [...session.hand, ...session.drawDeck];
    const collisions = ADVERSARIES.flatMap((adversary, index) => {
      const spiritId = ROSTER.spirits[index]?.id;
      if (spiritId === undefined || adversary.counterSpiritId !== spiritId) {
        return [];
      }
      return spiritOrder.indexOf(spiritId) === adversaryOrder.indexOf(adversary.id)
        ? [{ index, spiritId, adversaryId: adversary.id }]
        : [];
    });
    expect(collisions).toEqual([]);
    // Filtering the composed moments out of the fresh session restores the
    // decorrelated figure order (RISE-0MWR1A414003RSF3 AC1).
    expect(adversaryOrder.filter((id) => !isMomentId(id))).toEqual(
      createDecorrelatedAdversaryDeck(session.seed),
    );

    // Explicit-seed callers keep the historical deterministic figure mapping (AC3).
    expect(createInitialState({ seed: 'adv-deck', adversaryMoments: [] }).adversaryDeck).toEqual(
      createAdversaryDeck('adv-deck').slice(STARTING_HAND_SIZE),
    );
  });
});

describe('The Rising — scene-level gating (RISE-0MVCRIAP3004RQF8)', () => {
  /**
   * A board one play away from full: slots 0–3 hold both sides, slot 4 stands
   * open for the player. The final hand card is `cathal-crobhdearg`
   * (d. 1224), which is ordered-legal to the right of the Ruaidrí row and
   * **contemporaneous** with Henry II — their adult windows overlap
   * 1171–1189 — so the final play may contest the slot under the coexistence
   * rule (RISE-0MVLFQGU7002K8KY).
   */
  function boardAwaitingFinalPlay(): BoardSlot[] {
    const slots: BoardSlot[] = [];
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      slots.push({
        player:
          slot < BOARD_SLOT_COUNT - 1
            ? [{ spiritId: MIDDLE, eraId: 'norman-lordship', year: 1116 }]
            : [],
        adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }],
      });
    }
    return slots;
  }

  interface Harness {
    controller: TheRisingTurnController;
    /** The scene-readable current state (what `setState` writes). */
    current: RisingState;
    /** The captured gated beats, in registration order. */
    beats: Array<() => void>;
    releaseBeat: () => void;
    onStateSettled: ReturnType<typeof vi.fn>;
    onSpiritTurnSettled: ReturnType<typeof vi.fn>;
    onRoundCompleted: ReturnType<typeof vi.fn>;
    onGameEnd: ReturnType<typeof vi.fn>;
    onResolutionSequenceReleased: ReturnType<typeof vi.fn>;
  }

  function makeHarness(state: RisingState): Harness {
    const beats: Array<() => void> = [];
    const callbacks = {
      onStateSettled: vi.fn(),
      onSpiritTurnSettled: vi.fn(),
      onRoundCompleted: vi.fn(),
      onGameEnd: vi.fn(),
      onResolutionSequenceReleased: vi.fn(),
    };
    let current = state;

    // The scene shell's interactive surface (see TheRisingScene.startSession).
    const controller = new TheRisingTurnController({
      scene: {
        time: {
          delayedCall: (_offset: number, fn: () => void) => {
            beats.push(fn);
            return { remove: vi.fn() };
          },
        },
        add: {
          zone: () => ({
            setInteractive: vi.fn().mockReturnThis(),
            setRectangleDropZone: vi.fn().mockReturnThis(),
            setName: vi.fn().mockReturnThis(),
            on: vi.fn().mockReturnThis(),
            destroy: vi.fn(),
          }),
        },
      } as never,
      renderer: {
        setState: vi.fn(),
        refreshAll: vi.fn(),
        refreshHud: vi.fn(),
        getLayout: () => ({
          drawDeck: { center: { x: 0, y: 0 } },
          discard: { center: { x: 0, y: 0 } },
          adversaryDeck: { center: { x: 0, y: 0 } },
          adversaryDiscard: { center: { x: 0, y: 0 } },
          hand: { center: { x: 0, y: 0 } },
          adversaryHand: { center: { x: 0, y: 0 } },
        }),
        boardSlots: () => boardAwaitingFinalPlay().map(() => ({ x: 0, y: 0 })),
        handView: {
          setSelectionLift: vi.fn(),
          setSelected: vi.fn(),
          getBasePosition: () => ({ x: 0, y: 0 }),
          getSprites: () => [],
        },
        findSpiritSprite: () => undefined,
        findAdversarySprite: () => undefined,
        showSpiritCardBack: vi.fn(),
        showSpiritFace: vi.fn(),
        findBoardCard: () => undefined,
        findBoardCardAtSlot: () => undefined,
        // No tracked sprites in this harness: the detach seam reports the
        // loser as already gone, so the pair keeps the panel-only presentation.
        detachBoardCard: () => undefined,
        detachBoardCardById: () => undefined,
        createDisposalFlightGhost: () => undefined,
        setBoardFaceOffMarker: vi.fn(),
        showFaceOffIndication: () => undefined,
        clearFaceOffIndications: vi.fn(),
        playerVpText: { x: 0, y: 0, text: '' },
        adversaryVpText: { x: 0, y: 0, text: '' },
        setBoardSlotHighlights: vi.fn(),
        clearBoardSlotHighlights: vi.fn(),
        setHandSelection: vi.fn(),
        clearHandSelection: vi.fn(),
        setCompatibleHandHighlight: vi.fn(),
        clearCompatibleHandHighlight: vi.fn(),
      } as never,
      animator: {
        reducedMotion: false,
        dealFromMarket: vi.fn(),
        dealAdversaryCard: vi.fn(),
        placeOnBoard: vi.fn(),
        rejectPlacement: vi.fn(),
        revealFaceOffIndication: vi.fn(),
        popVp: vi.fn(),
        playGameResult: vi.fn(),
      } as never,
      getState: () => current,
      setState: (next) => { current = next; },
      onStateSettled: callbacks.onStateSettled,
      onSpiritTurnSettled: callbacks.onSpiritTurnSettled,
      onRoundCompleted: callbacks.onRoundCompleted,
      onGameEnd: callbacks.onGameEnd,
      onResolutionSequenceReleased: callbacks.onResolutionSequenceReleased,
    });

    return {
      controller,
      get current(): RisingState { return current; },
      beats,
      releaseBeat: () => {
        // Fire every captured beat in registration order (reveal → fly-in →
        // release); the release beat is the last one scheduled.
        for (const beat of beats.splice(0)) beat();
      },
      ...callbacks,
    };
  }

  // ── Deselect gesture (RISE-0MVE8EHGP008T1YS) ─────────────

  describe('The Rising — deselect gesture (RISE-0MVE8EHGP008T1YS)', () => {
    it('AC1/AC2 — clicking the already-selected card again deselects it and frees the draw action', () => {
      const harness = makeHarness(sessionState({ hand: [EARLIEST, MIDDLE], drawDeck: [LATEST] }));

      const selected = harness.controller.handleHandCardClick(0);
      expect(selected.legal).toBe(true);
      expect(harness.controller.selectedHandIndex).toBe(0);
      expect(harness.controller.uiPhase).toBe('placing');

      // The same-card click is a legal no-op: it clears the selection and
      // returns to the idle draw-or-play state.
      const deselected = harness.controller.handleHandCardClick(0);
      expect(deselected.legal).toBe(true);
      expect(harness.controller.selectedHandIndex).toBeNull();
      expect(harness.controller.uiPhase).toBe('idle');

      // The draw action is accepted again (no "A turn is already in progress.").
      const drawn = harness.controller.handleDrawCard();
      expect(drawn.legal).toBe(true);
      expect(harness.current.hand).toContain(LATEST);
    });

    it('AC3 — select/deselect toggling is idempotent and non-destructive', () => {
      const initial = sessionState({ hand: [EARLIEST, MIDDLE], drawDeck: [LATEST] });
      const harness = makeHarness(initial);
      const snapshot = {
        hand: [...initial.hand],
        playerVp: initial.playerVp,
        adversaryVp: initial.adversaryVp,
        board: initial.board,
      };

      // select → deselect → select → deselect: the rules state never changes,
      // because selection is a UI/intent layer over the pure rules state.
      harness.controller.handleHandCardClick(0);
      harness.controller.handleHandCardClick(0);
      harness.controller.handleHandCardClick(1);
      harness.controller.handleHandCardClick(1);

      expect(harness.controller.selectedHandIndex).toBeNull();
      expect(harness.controller.uiPhase).toBe('idle');
      expect(harness.current.hand).toEqual(snapshot.hand);
      expect(harness.current.playerVp).toBe(snapshot.playerVp);
      expect(harness.current.adversaryVp).toBe(snapshot.adversaryVp);
      expect(harness.current.board).toEqual(snapshot.board);
    });

    it('AC4 — clicking another card adds it to the selection, and the deselect path stays available', () => {
      const harness = makeHarness(sessionState({ hand: [EARLIEST, MIDDLE, LATEST] }));

      harness.controller.handleHandCardClick(0);
      expect(harness.controller.selectedHandIndex).toBe(0);
      expect(harness.controller.selectionCount).toBe(1);

      // Selecting another card adds it to the pending play (parent AC5).
      harness.controller.handleHandCardClick(1);
      expect(harness.controller.selectedHandIndexes).toEqual([0, 1]);
      expect(harness.controller.selectedHandIndex).toBe(1);
      expect(harness.controller.uiPhase).toBe('placing');

      // Deselecting the pressed card leaves the first card selected, and
      // deselecting it too returns to the idle state.
      harness.controller.handleHandCardClick(1);
      expect(harness.controller.selectedHandIndexes).toEqual([0]);
      harness.controller.handleHandCardClick(0);
      expect(harness.controller.selectedHandIndex).toBeNull();
      expect(harness.controller.uiPhase).toBe('idle');
    });

    it('AC1/rebuild — a renderer rebuild does not resurrect a deselected card (reapplySelection)', () => {
      const harness = makeHarness(sessionState({ hand: [EARLIEST, MIDDLE] }));

      harness.controller.handleHandCardClick(0);
      harness.controller.handleHandCardClick(0);
      expect(harness.controller.selectedHandIndex).toBeNull();

      // refresh() rebuilds the sprites and re-runs reapplySelection: the
      // selection must stay cleared — a rebuild must not resurrect it.
      harness.controller.refresh();
      expect(harness.controller.selectedHandIndex).toBeNull();
      expect(harness.controller.uiPhase).toBe('idle');
    });
  });

  // ── Multi-card selection, one-action landing and one-step undo
  // (RISE-0MVSRUFHX004YPO6) ──────────────────────────────────

  describe('The Rising — multi-card play (RISE-0MVSRUFHX004YPO6)', () => {
    const DISJOINT = 'art-macmurrough-kavanagh';

    it('lays the whole selection into one slot as one action, undone in one step', () => {
      const initial = sessionState({ hand: [EARLIEST, MIDDLE] });
      const harness = makeHarness(initial);

      harness.controller.handleHandCardClick(0);
      harness.controller.handleHandCardClick(1);
      expect(harness.controller.selectedHandIndexes).toEqual([0, 1]);

      const played = harness.controller.handleBoardSlotClick(2);
      expect(played.legal).toBe(true);
      // Both cards landed in the same slot and both left the hand — one
      // action, not one per card.
      // Strength descending: Diarmait (2) above Ruaidrí (1 since the balance
      // pass, RISE-0MVPZ33MJ002CRJC).
      expect(
        harness.current.board[2]?.player.map((member) => member.spiritId),
      ).toEqual([EARLIEST, MIDDLE]);
      expect(harness.current.hand).toEqual([]);
      // A successful play clears the selection.
      expect(harness.controller.selectedHandIndex).toBeNull();

      // One undo restores the previous stack and the whole hand.
      expect(harness.controller.undo()).toBe(true);
      expect(harness.current.hand).toEqual([EARLIEST, MIDDLE]);
      expect(harness.current.board[2]?.player).toEqual([]);
    });

    it('refuses a non-contemporary batch atomically, naming the offending card', () => {
      const initial = sessionState({ hand: [EARLIEST, DISJOINT] });
      const harness = makeHarness(initial);

      harness.controller.handleHandCardClick(0);
      harness.controller.handleHandCardClick(1);

      const refused = harness.controller.handleBoardSlotClick(2);
      expect(refused.legal).toBe(false);
      // The reason names a card of the refused play, verbatim from the rules
      // gate (the atomic batch rejection).
      if (refused.legal) throw new Error('expected the batch play to be refused');
      expect(refused.reason).toMatch(/Art Mac Murrough Kavanagh|Diarmait Mac Murchada/);
      expect(refused.reason).toMatch(/could not have been alive at the same time/);

      // Nothing was placed and the hand is untouched…
      expect(harness.current.board[2]?.player).toEqual([]);
      expect(harness.current.hand).toEqual([EARLIEST, DISJOINT]);
      // …and the selection survives so the player can adjust the play.
      expect(harness.controller.selectedHandIndexes).toEqual([0, 1]);
    });
  });

});

// ── Attack beats (RISE-0MVFSARH7009U5P9, AC1/AC2/AC9/AC11) ─

// ── Drawn-duel tie rule end-to-end (RISE-0MVRMIISC009TXYX AC3) ──
//
// The close-out evidence for the tie rule: a real seeded match whose contested
// slot ends level must lose **both** cards, move no victory points, feed no
// winning death year (D1 — the clock input skips that slot) and stay playable.
// The arithmetic read here is the same public surface the turn controller uses,
// so this is the whole-loop assertion rather than a rules-unit restatement.

describe('The Rising — drawn-duel tie end-to-end (RISE-0MVRMIISC009TXYX AC3)', () => {
  // The legacy ruleset: a tie removes exactly the two champions. The five-slot
  // fixture draws its slot-0 tie **through support** (a supporting neighbour on
  // each side), so with the support-sweep flag on those neighbours would leave
  // with the champions (RISE-0MW3FPKKY004YDPM).
  pinLegacySupportSweep();

  /** Resolve a shipped spirit for the tie fixtures, failing loudly. */
  function shippedSpirit(spiritId: string) {
    const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
    if (!spirit) {
      throw new Error(`Tie fixture names an unknown shipped spirit: "${spiritId}".`);
    }
    return spirit;
  }

  /** Resolve a shipped adversary for the tie fixtures, failing loudly. */
  function shippedAdversary(adversaryId: string) {
    const adversary = ADVERSARIES.find((candidate) => candidate.id === adversaryId);
    if (!adversary) {
      throw new Error(`Tie fixture names an unknown shipped adversary: "${adversaryId}".`);
    }
    return adversary;
  }

  it('folds a tied contested slot in a seeded match: both cards leave, no VP, no winning death year, the match continues', () => {
    // Ruaidrí Ua Conchobair (shipped 3, d. 1198) against Henry II (shipped 3,
    // d. 1189): a contemporary pair, so the slot is a genuine tie with no
    // bonus to separate the sides. The board holds nothing else, so the tie is
    // the whole resolution and no other slot can mask its VP or death year.
    const tieBoard: LoopBoard = {
      cards: [
        figureToBoardCard(shippedSpirit(MIDDLE), 'player', 0),
        figureToBoardCard(shippedAdversary('henry-ii'), 'adversary', 0),
      ],
    };
    // A real seeded match (seeded decks and hands) carrying non-zero VP, so
    // "the tie moved no VP" is observable rather than a comparison of zeros.
    const seeded = sessionState({ playerVp: 7, adversaryVp: 5 });
    const state: RisingState = {
      ...seeded,
      board: loopBoardToStateBoard(tieBoard, seeded.board),
    };

    const resolution = resolveImmediateFaceOffs(tieBoard, { side: 'player', slotIndex: 0 });
    expect(resolution.steps, 'one tied step, no cascade').toHaveLength(1);
    const step = resolution.steps[0]!;
    expect(step.tie).toBe(true);
    expect(step.outcome).toBe('tie');
    expect(step.winner).toBeNull();
    expect(step.loser).toBeNull();
    expect(step.playerVp).toBe(0);
    expect(step.adversaryVp).toBe(0);
    expect(step.shifted).toBe(true);
    expect([...step.removedCardIds].sort()).toEqual(['henry-ii', MIDDLE].sort());
    // D1: a tie has no winning card, so the slot contributes no death year to
    // the clock input — the tie skips both tied cards' death years entirely.
    expect(resolveBoardFaceOffs(tieBoard).winningDeathYears).toEqual([]);

    const folded = foldImmediateResolution(state, resolution, 'player-play');
    expect(folded.rejected).toBeNull();
    const onBoard = folded.state.board.flatMap((slot) => [
      ...slot.player.map((member) => member.spiritId),
      ...slot.adversary.map((member) => member.adversaryId),
    ]);
    expect(onBoard).not.toContain(MIDDLE);
    expect(onBoard).not.toContain('henry-ii');
    expect(folded.state.playerVp).toBe(7);
    expect(folded.state.adversaryVp).toBe(5);
    // The match continues legally: the free draw after the resolution is legal
    // (the timeline shift left the board in a playable state).
    const drawn = drawCard(folded.state);
    expect(drawn.result.legal).toBe(true);
    expect(drawn.spirit).not.toBeNull();
  });

  it('skips the tied slot’s death years on the shipped five-slot tie fixture (D1)', () => {
    // The shared full-board fixture (`tiedSlotBoard`) is the same board every
    // later slice's assertions were written against: shipped cards, slot 0 tied
    // and no other tie, so one tie's effect on removals, VP and the clock input
    // is attributable.
    const board = tiedSlotBoard('stronger-adversary');
    const resolution = resolveBoardFaceOffs(board);
    const view = readTieSlotRecord(resolution, 0);

    expect(view.tie).toBe(true);
    expect(view.outcome).toBe('tie');
    expect(view.winner).toBeNull();
    expect(view.loser).toBeNull();
    // Both tied cards leave the board and neither survives into `swept`; the
    // supporting neighbour that drew the slot level (Strongbow at slot 1) stays,
    // which is the legacy rule the sweep flag overrides.
    expect([...view.removedCardIds].sort()).toEqual([view.playerId, view.adversaryId].sort());
    expect(view.sweptCardIds).not.toContain(view.playerId);
    expect(view.sweptCardIds).not.toContain(view.adversaryId);
    expect(view.sweptCardIds).toContain('richard-de-clare-strongbow');
    // Nobody scores the tied slot.
    expect(view.playerVp).toBe(0);
    expect(view.adversaryVp).toBe(0);
    // The clock input skips the tie while the other four resolved slots still
    // feed it: exactly one death year per non-tied slot, none of them the tied
    // pair's.
    const tiedDeathYears = board.cards
      .filter((card) => card.slotIndex === 0)
      .map((card) => card.deathYear);
    expect(tiedDeathYears).toHaveLength(2);
    expect(view.winningDeathYears).toHaveLength(BOARD_SLOT_COUNT - 1);
    for (const year of tiedDeathYears) {
      expect(view.winningDeathYears).not.toContain(year);
    }
  });
});

// ── Retire end-to-end verification (RISE-0MWKLL7J30008KO6) ──────────
//
// Parent RISE-0MWJNKOGN006RSS0, the final gate. These specs prove the two
// end-to-end claims the earlier slices cannot prove in isolation: a save
// written **before** the retire feature loads and plays a retire, and each
// side's retire costs exactly one turn. The seeded both-sides match proof lives
// in `the-rising-match.test.ts` ('retire parity in the headless harness'), so
// this file pairs the persistence claim with the turn-cost claim on the same
// state the match settles.
describe('The Rising — retire end-to-end verification (RISE-0MWKLL7J30008KO6)', () => {
  /**
   * A pre-feature v6 save: the state shape the retire feature inherited.
   *
   * The retire adds **no** persisted field and no schema bump (parent AC5), so
   * a v6 payload is structurally the current shape re-stamped; the save layer's
   * total `migrate` hook re-stamps it as v7 without a data transform.
   */
  function prefeatureV6Save(state: RisingState): string {
    return JSON.stringify({ ...state, version: 6 });
  }

  it('loads a pre-feature v6 save and plays a retire on it (AC3)', () => {
    // A v6 save carrying a two-card own stack in slot 2 and a prior discard.
    const stack: SpiritPlacement[] = [
      { spiritId: EARLIEST, eraId: 'norman-lordship', year: 1110 },
      { spiritId: MIDDLE, eraId: 'norman-lordship', year: 1110 },
    ];
    const base = sessionState({ playerDiscard: ['aoife-mac-murrough'] });
    const saved: RisingState = {
      ...base,
      board: base.board.map((slot, index) =>
        index === 2 ? { player: stack, adversary: [] } : slot,
      ),
    };

    // Load through the versioned seam exactly as the save layer does: the v6
    // payload is migrated to the shipped schema with no data loss.
    const loaded = deserializeRisingStateVersioned({
      schemaVersion: 6,
      data: prefeatureV6Save(saved),
    });
    expect(loaded.version).toBe(RISING_STATE_VERSION);
    expect(loaded.board[2]?.player.map((member) => member.spiritId)).toEqual([
      EARLIEST,
      MIDDLE,
    ]);

    // The loaded save **plays**: retire the whole uncontested stack.
    const retired = transition(loaded, { type: 'retire-spirit', slotIndex: 2 });
    expect(retired.result.legal).toBe(true);
    expect(retired.state.phase).toBe('discard');
    expect(retired.state.board[2]?.player).toEqual([]);
    expect(retired.state.playerDiscard).toEqual([
      'aoife-mac-murrough',
      EARLIEST,
      MIDDLE,
    ]);

    // …and the post-retire state round-trips byte-identically through the save
    // helpers, so a save written after a retire reloads to the same state.
    const serialised = serializeRisingState(retired.state);
    expect(deserializeRisingState(serialised)).toEqual(retired.state);
    expect(serializeRisingState(deserializeRisingState(serialised))).toBe(serialised);
  });

  it('charges each side exactly one turn for a retire (AC4)', () => {
    // Both sides own an uncontested stack; neither is contested, so each is a
    // legal retire target for its owner.
    const base = sessionState();
    const withStacks: RisingState = {
      ...base,
      board: base.board.map((slot, index) => {
        if (index === 1) {
          return {
            player: [
              { spiritId: EARLIEST, eraId: 'norman-lordship', year: 1110 },
              { spiritId: MIDDLE, eraId: 'norman-lordship', year: 1110 },
            ],
            adversary: [],
          };
        }
        if (index === 3) {
          return {
            player: [],
            adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }],
          };
        }
        return slot;
      }),
    };

    // A retire is **one action**: it lands in `discard`, and exactly one
    // `end-turn` settles the round and advances the turn by one. Anything that
    // needed a second settle, or skipped the phase, would break this.
    const playerRetire = transition(withStacks, { type: 'retire-spirit', slotIndex: 1 });
    expect(playerRetire.result.legal).toBe(true);
    expect(playerRetire.state.phase).toBe('discard');
    const playerSettled = transition(playerRetire.state, { type: 'end-turn' });
    expect(playerSettled.result.legal).toBe(true);
    expect(playerSettled.state.phase).toBe('idle');
    expect(playerSettled.state.turn).toBe(withStacks.turn + 1);

    const adversaryRetire = transition(withStacks, {
      type: 'adversary-retire',
      slotIndex: 3,
    });
    expect(adversaryRetire.result.legal).toBe(true);
    expect(adversaryRetire.state.phase).toBe('discard');
    const adversarySettled = transition(adversaryRetire.state, { type: 'end-turn' });
    expect(adversarySettled.result.legal).toBe(true);
    expect(adversarySettled.state.phase).toBe('idle');
    expect(adversarySettled.state.turn).toBe(withStacks.turn + 1);
  });
});

