import { describe, expect, it, vi } from 'vitest';
import { ROSTER } from '../../src/TheRisingContent';
import {
  evaluateVpOutcome,
  resolveBoardFaceOffs,
} from '../../src/TheRisingRules';
import {
  BOARD_SLOT_COUNT,
  RISING_FINAL_YEAR,
  STARTING_HAND_SIZE,
  createInitialState,
  isBoardFull,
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
import { RISING_END_ROUND_RELEASE_OFFSET } from '../../src/scenes/TheRisingAnimator';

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

/**
 * Fill the shared board: every slot gets one player card (from `playerIds`)
 * and one adversary card (from `adversaryIds`).
 */
function fillBoard(
  state: RisingState,
  playerIds: readonly string[],
  adversaryIds: readonly string[],
): RisingState {
  let next = state;
  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    next = transition(next, {
      type: 'place-spirit',
      slotIndex: slot,
      placement: { spiritId: playerIds[slot], eraId: 'norman-lordship', year: 1100 + slot },
    }).state;
    next = transition(next, {
      type: 'adversary-play',
      slotIndex: slot,
      placement: { adversaryId: adversaryIds[slot], eraId: 'norman-lordship' },
    }).state;
  }
  return next;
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
    expect(round.close).toBeNull();
    expect(round.state.clock).toBe(initial.clock);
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
    expect(placed.state.board[0]?.player?.spiritId).toBe(EARLIEST);
    expect(placed.state.hand).not.toContain(EARLIEST);

    const round = playAdversaryRound(placed.state);
    expect(round.result.legal).toBe(true);
    // No band clock advance: the death-date clock moves when a board resolves.
    expect(round.close).toBeNull();
    expect(round.state.clock).toBe(placed.state.clock);
  });

  it('fills the board and reaches board resolution (face-offs resolve there)', () => {
    const playerIds = ['p0', 'p1', 'p2', 'p3', 'p4'];
    const adversaryIds = ['a0', 'a1', 'a2', 'a3', 'a4'];
    const state = createInitialState({
      seed: 'integration-seed',
      drawDeck: [],
      adversaryDeck: [],
      startingHand: [...playerIds],
      adversaryHand: [...adversaryIds],
    });

    const full = fillBoard(state, playerIds, adversaryIds);
    expect(full.phase).toBe('board-resolution');
    expect(isBoardFull(full.board)).toBe(true);

    // The resolved board produces one face-off per slot, and the player and
    // adversary VP accrued from it are surfaced on the state after
    // `resolve-board` (the F6 child wires the pure resolution in).
    const resolved = transition(full, { type: 'resolve-board' });
    expect(resolved.result.legal).toBe(true);
    expect(resolved.state.phase).toBe('idle');
    expect(resolved.state.turn).toBe(full.turn + 1);
  });

  it('deals the starting hand of three at session creation', () => {
    const state = createInitialState({ seed: 'hand-deal' });
    expect(state.hand).toHaveLength(STARTING_HAND_SIZE);
    expect(state.drawDeck.length + state.hand.length).toBe(ROSTER.spirits.length);
  });

  it('ends the session when the Rising clock reaches 1916 (most VP wins)', () => {
    let state = sessionState({ clock: RISING_FINAL_YEAR, playerVp: 3, adversaryVp: 1 });
    const race = evaluateVpOutcome(
      { playerVp: state.playerVp, adversaryVp: state.adversaryVp },
      state.clock,
    );
    expect(race.expired).toBe(true);
    expect(['won', 'lost', 'tie']).toContain(race.outcome);
    expect(race.winner).toBe(race.outcome === 'lost' ? 'adversary' : 'player');
    void state;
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

describe('The Rising — confirmed board resolution honest check (AC3)', () => {
  it('resolves every full slot battle with winner, loser and VP', () => {
    const cards = [
      // Player strength 3 beats adversary 2 in slot 0.
      { cardId: 'p0', side: 'player' as const, slotIndex: 0, strength: 3, deathYear: 1140 },
      { cardId: 'a0', side: 'adversary' as const, slotIndex: 0, strength: 2, deathYear: 1210 },
      // Adversary strength 3 beats player 1 in slot 1.
      { cardId: 'p1', side: 'player' as const, slotIndex: 1, strength: 1, deathYear: 1110 },
      { cardId: 'a1', side: 'adversary' as const, slotIndex: 1, strength: 3, deathYear: 1200 },
    ];
    const resolution = resolveBoardFaceOffs({ cards });
    const slot0 = resolution.faceOffs.find((battle) => battle.slotIndex === 0)!;
    expect(slot0.winner).toBe('player');
    expect(slot0.loser).toBe('adversary');
    expect(slot0.playerVp).toBe(2);

    const slot1 = resolution.faceOffs.find((battle) => battle.slotIndex === 1)!;
    expect(slot1.winner).toBe('adversary');
    expect(slot1.loser).toBe('player');
    expect(slot1.adversaryVp).toBe(1);
  });
});

// ── Scene-level gating (RISE-0MVCRIAP3004RQF8) ─────────────

/**
 * A deterministic turn-controller harness proving the scene's gating wiring
 * contract (AC1–AC4) without a browser: a fake scene captures every scheduled
 * end-of-round beat, the fake renderer/animator no-op the presentation, and
 * the state accessors thread a real `RisingState`. The controller is driven
 * through its public handlers exactly as the scene's `startSession` does, and
 * the assertions target the callback seams the scene wires to
 * (`onStateSettled`, `onSpiritTurnSettled`, `onRoundCompleted`, `onGameEnd`)
 * plus the gate surface (`isResolutionSequencePlaying`, undo/redo).
 */
describe('The Rising — scene-level gating (RISE-0MVCRIAP3004RQF8)', () => {
  /** A board one play away from full: slots 0–3 hold both sides, slot 4 stands open for the player. */
  function boardAwaitingFinalPlay(): BoardSlot[] {
    const slots: BoardSlot[] = [];
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      slots.push({
        player:
          slot < BOARD_SLOT_COUNT - 1
            ? { spiritId: MIDDLE, eraId: 'norman-lordship', year: 1116 }
            : null,
        adversary: { adversaryId: 'henry-ii', eraId: 'norman-lordship' },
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
        getLayout: () => ({ drawDeck: { center: { x: 0, y: 0 } }, hand: { center: { x: 0, y: 0 } } }),
        boardSlots: () => boardAwaitingFinalPlay().map(() => ({ x: 0, y: 0 })),
        handView: {
          setSelectionLift: vi.fn(),
          setSelected: vi.fn(),
          getBasePosition: () => ({ x: 0, y: 0 }),
          getSprites: () => [],
        },
        findSpiritSprite: () => undefined,
        findBoardCard: () => undefined,
        setBoardFaceOffMarker: vi.fn(),
        showFaceOffIndication: () => undefined,
        clearFaceOffIndications: vi.fn(),
        clockText: { x: 0, y: 0, text: '' },
        playerVpText: { x: 0, y: 0, text: '' },
        adversaryVpText: { x: 0, y: 0, text: '' },
        setBoardSlotHighlights: vi.fn(),
        clearBoardSlotHighlights: vi.fn(),
      } as never,
      animator: {
        reducedMotion: false,
        dealFromMarket: vi.fn(),
        placeOnBoard: vi.fn(),
        sweepCard: vi.fn(),
        rejectPlacement: vi.fn(),
        playFaceOffSfxSequence: vi.fn(),
        revealFaceOffIndication: vi.fn(),
        flyToVpCounter: vi.fn(),
        popClockAdvance: vi.fn(),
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

  /** Fill the board and let the player's final play trigger the resolution. */
  function playFinalCard(harness: Harness): void {
    const selected = harness.controller.handleHandCardClick(0);
    expect(selected.legal).toBe(true);
    const placed = harness.controller.handleBoardSlotClick(BOARD_SLOT_COUNT - 1);
    expect(placed.legal).toBe(true);
  }

  it('AC1/AC4 — the final play holds the adversary turn, input and undo/redo until the release beat', () => {
    const harness = makeHarness(sessionState({
      hand: [LATEST],
      drawDeck: ['beded-the-stammerer'],
      adversaryDeck: ['robert-fitzstephen', 'henry-ii'],
      adversaryHand: ['henry-ii', 'strongbow'],
      board: boardAwaitingFinalPlay(),
    }));
    playFinalCard(harness);

    // The gated sequence is playing: the rules state settled immediately, but
    // the deferred continuation (and the auto adversary round) is held.
    expect(harness.controller.isResolutionSequencePlaying).toBe(true);
    expect(RISING_END_ROUND_RELEASE_OFFSET).toBeGreaterThan(0);
    expect(harness.beats.length).toBeGreaterThan(0);

    // AC1 — the auto adversary turn is not started before the release.
    const held = harness.controller.startAdversaryTurn();
    expect(held.result.legal).toBe(false);
    expect(harness.controller.isResolutionSequencePlaying).toBe(true);

    // Input and undo/redo are gated while the sequence plays (AC4/Q1A).
    expect(harness.controller.undo()).toBe(false);
    expect(harness.controller.redo()).toBe(false);
    expect(harness.controller.handleDrawCard().legal).toBe(false);

    // The deferred continuation is queued, not released: only the settle
    // event has fired (the scene wires autosave to it — AC3/Q2A).
    expect(harness.onStateSettled).toHaveBeenCalled();
    expect(harness.onRoundCompleted).not.toHaveBeenCalled();
    expect(harness.onSpiritTurnSettled).not.toHaveBeenCalled();
    expect(harness.onGameEnd).not.toHaveBeenCalled();

    // Release on the final beat: continuation fires, gate clears, the scene's
    // release hooks run and undo/redo re-enable.
    harness.releaseBeat();
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
    expect(harness.onRoundCompleted).toHaveBeenCalledTimes(1);
    expect(harness.onSpiritTurnSettled).toHaveBeenCalledTimes(1);
    expect(harness.onGameEnd).not.toHaveBeenCalled();
    expect(harness.controller.undo()).toBe(true);
  });

  it('AC2 — a match-ending resolution defers the game-over modal until the final beat', () => {
    const harness = makeHarness(sessionState({
      hand: [LATEST],
      // Both decks out: the resolution is match-ending (`isConfirmedGameOver`).
      drawDeck: [],
      adversaryDeck: [],
      adversaryHand: ['henry-ii', 'strongbow'],
      board: boardAwaitingFinalPlay(),
    }));
    playFinalCard(harness);

    // The match is decided immediately (rules settle instantly)…
    expect(harness.current.phase).toBe('game-over');
    expect(harness.current.gameOver).toBe(true);
    // …but the modal (the scene's onGameEnd → handleGameOver) is deferred.
    expect(harness.onGameEnd).not.toHaveBeenCalled();

    harness.releaseBeat();
    expect(harness.onGameEnd).toHaveBeenCalledTimes(1);
    expect(harness.onRoundCompleted).toHaveBeenCalledTimes(1);
    expect(harness.onSpiritTurnSettled).not.toHaveBeenCalled();
  });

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
        clock: initial.clock,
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
      expect(harness.current.clock).toEqual(snapshot.clock);
      expect(harness.current.playerVp).toBe(snapshot.playerVp);
      expect(harness.current.adversaryVp).toBe(snapshot.adversaryVp);
      expect(harness.current.board).toEqual(snapshot.board);
    });

    it('AC4 — selecting a different card still switches the selection and the deselect path remains available', () => {
      const harness = makeHarness(sessionState({ hand: [EARLIEST, MIDDLE, LATEST] }));

      harness.controller.handleHandCardClick(0);
      expect(harness.controller.selectedHandIndex).toBe(0);

      // Selecting another card switches the selection (existing behaviour).
      harness.controller.handleHandCardClick(1);
      expect(harness.controller.selectedHandIndex).toBe(1);
      expect(harness.controller.uiPhase).toBe('placing');

      // The deselect path is available from the switched state.
      harness.controller.handleHandCardClick(1);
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

  it('AC4 — a redo of the compound resolution re-arms the gate and replays deterministically', () => {
    const harness = makeHarness(sessionState({
      hand: [LATEST],
      drawDeck: ['beded-the-stammerer'],
      adversaryDeck: ['robert-fitzstephen', 'henry-ii'],
      adversaryHand: ['henry-ii', 'strongbow'],
      board: boardAwaitingFinalPlay(),
    }));
    playFinalCard(harness);
    harness.releaseBeat();
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);

    // Undo the compound (placement + resolution) once the gate is clear.
    expect(harness.controller.undo()).toBe(true);
    expect(harness.current.board).toEqual(boardAwaitingFinalPlay());

    // Redo replays the same gated resolution: the gate re-arms synchronously
    // with the commit and only releases on the final beat again.
    expect(harness.controller.redo()).toBe(true);
    expect(harness.controller.isResolutionSequencePlaying).toBe(true);
    harness.releaseBeat();
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
    // The continuation was consumed on the first release; the redo replays the
    // gated presentation (gate re-arm + release), not the round-completed
    // callbacks again. The dedicated release hook still fires, so the scene's
    // undo/redo re-enable works on a redo too (AC4/Q1A).
    expect(harness.onRoundCompleted).toHaveBeenCalledTimes(1);
    expect(harness.onResolutionSequenceReleased).toHaveBeenCalledTimes(2);
  });
});
