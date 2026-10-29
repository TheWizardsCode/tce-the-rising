import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROSTER } from '../../src/TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  STARTING_HAND_SIZE,
  createInitialState,
  topOfStack,
  transition,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import { drawCard } from '../../src/TheRisingEconomy';
import { playAdversaryRound } from '../../src/TheRisingAdversary';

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

    // The adversary turn places onto the shared board without a face-off or
    // a clock advance — conflicts and the clock resolve only at board end.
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
    const state = createInitialState({ seed: 'hand-deal' });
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
        createVpFlightGhost: () => undefined,
        // No tracked sprites in this harness: the detach seam reports the
        // loser as already gone, so the pair keeps the panel-only presentation.
        detachBoardCard: () => undefined,
        setBoardFaceOffMarker: vi.fn(),
        showFaceOffIndication: () => undefined,
        clearFaceOffIndications: vi.fn(),
        clockText: { x: 0, y: 0, text: '' },
        playerVpText: { x: 0, y: 0, text: '' },
        adversaryVpText: { x: 0, y: 0, text: '' },
        setBoardSlotHighlights: vi.fn(),
        clearBoardSlotHighlights: vi.fn(),
        setHandSelection: vi.fn(),
        clearHandSelection: vi.fn(),
      } as never,
      animator: {
        reducedMotion: false,
        dealFromMarket: vi.fn(),
        dealAdversaryCard: vi.fn(),
        placeOnBoard: vi.fn(),
        sweepCard: vi.fn(),
        rejectPlacement: vi.fn(),
        playFaceOffSfxSequence: vi.fn(),
        revealFaceOffIndication: vi.fn(),
        flyToVpCounter: vi.fn(),
        popClockAdvance: vi.fn(),
        popVp: vi.fn(),
        playGameResult: vi.fn(),
        splitAndDissolveCard: vi.fn(),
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
      expect(
        harness.current.board[2]?.player.map((member) => member.spiritId),
      ).toEqual([MIDDLE, EARLIEST]);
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

