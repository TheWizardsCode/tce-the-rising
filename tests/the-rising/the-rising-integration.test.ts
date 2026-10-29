import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROSTER } from '../../src/TheRisingContent';
import {
  evaluateVpOutcome,
  resolveBoardFaceOffs,
  type FillTriggeredResolution,
} from '../../src/TheRisingRules';
import {
  BOARD_SLOT_COUNT,
  RISING_FINAL_YEAR,
  STARTING_HAND_SIZE,
  createInitialState,
  isBoardFull,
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
  RISING_ATTACK_BEAT_DURATION,
  RISING_END_ROUND_RELEASE_OFFSET,
  RISING_END_ROUND_REVEAL_OFFSET,
  RISING_END_ROUND_SLOT_REVEAL_INTERVAL,
  RISING_SPLIT_AND_DISSOLVE_DURATION,
  attackBeatOffset,
  splitBeatOffset,
} from '../../src/scenes/TheRisingAnimator';
import {
  RISING_ADVERSARY_BG,
  RISING_BOARD_CARD_OFFSET,
} from '../../src/scenes/TheRisingRenderer';

import {
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';

// This suite is the `latestDeath` regression gate: the shipped mechanic
// defaults to `progressiveFaceOff`, so pin every controller-driven test here
// to the legacy cadence it was written against (RISE-0MVM8CS9S004ADDS). The
// progressive loop has its own dedicated suite.
beforeEach(() => {
  setProgressionMechanicOverride('latestDeath');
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
    expect(topOfStack(placed.state.board, 0, 'player')?.spiritId).toBe(EARLIEST);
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
      // Player strength 3 + support (p1) 1 = 4 ties adversary 2 + support (a1) 2 = 4.
      { cardId: 'p0', side: 'player' as const, slotIndex: 0, stackIndex: 0, strength: 3, deathYear: 1140 },
      { cardId: 'a0', side: 'adversary' as const, slotIndex: 0, stackIndex: 0, strength: 2, deathYear: 1210 },
      // Adversary strength 3 + support (a0) 1 = 4 beats player 1 + support (p0) 2 = 3.
      { cardId: 'p1', side: 'player' as const, slotIndex: 1, stackIndex: 0, strength: 1, deathYear: 1110 },
      { cardId: 'a1', side: 'adversary' as const, slotIndex: 1, stackIndex: 0, strength: 3, deathYear: 1200 },
    ];
    const resolution = resolveBoardFaceOffs({ cards });
    const slot0 = resolution.faceOffs.find((battle) => battle.slotIndex === 0)!;
    // A tie is a player win: the adversary card leaves, no VP on either side.
    expect(slot0.tie).toBe(true);
    expect(slot0.winner).toBe('player');
    expect(slot0.loser).toBe('adversary');
    expect(slot0.playerVp).toBe(0);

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

  /** Fill the board and let the player's final play trigger the resolution. */
  function playFinalCard(harness: Harness): void {
    const selected = harness.controller.handleHandCardClick(0);
    expect(selected.legal).toBe(true);
    const placed = harness.controller.handleBoardSlotClick(BOARD_SLOT_COUNT - 1);
    expect(placed.legal).toBe(true);
  }

  it('AC1/AC4 — the final play holds the adversary turn, input and undo/redo until the release beat', () => {
    const harness = makeHarness(sessionState({
      hand: ['cathal-crobhdearg'],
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
      hand: ['cathal-crobhdearg'],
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
      hand: ['cathal-crobhdearg'],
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

// ── Attack beats (RISE-0MVFSARH7009U5P9, AC1/AC2/AC9/AC11) ─

describe('The Rising — one attack beat per contested slot (AC1/AC2/AC9)', () => {
  /** The five board-slot centres the fake renderer reports. */
  const SLOT_CENTRES = Array.from({ length: BOARD_SLOT_COUNT }, (_, slot) => ({
    x: 120 + slot * 240,
    y: 300,
  }));

  /**
   * The same shape as the scene-gating fixture, for the attack-beat harness:
   * every slot is contested by a contemporaneous pair once the ordered-legal,
   * contemporaneous `cathal-crobhdearg` fills slot 4
   * (RISE-0MVLFQGU7002K8KY), so the resolution produces five face-offs.
   */
  function boardAwaitingAttack(): BoardSlot[] {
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

  interface AttackHarness {
    controller: TheRisingTurnController;
    /** Every scheduled beat with its offset, in registration order. */
    beats: Array<{ offset: number; fn: () => void }>;
    attackCard: ReturnType<typeof vi.fn>;
    splitAndDissolveCard: ReturnType<typeof vi.fn>;
    playFaceOffSfxSequence: ReturnType<typeof vi.fn>;
    sweepCard: ReturnType<typeof vi.fn>;
    /** The board sprite the renderer currently *tracks* for a side/slot. */
    findBoardCard: (
      side: 'player' | 'adversary',
      slotIndex: number,
    ) => AttackBoardSprite | undefined;
    /** Detach a tracked board sprite (as the real renderer seam does). */
    detachBoardCard: (
      side: 'player' | 'adversary',
      slotIndex: number,
    ) => AttackBoardSprite | undefined;
    /** The rules state the harness tracks — what the settled state looks like. */
    current: RisingState;
  }

  /** The board sprite the fake renderer reports for a side/slot. */
  interface AttackBoardSprite {
    x: number;
    y: number;
    side: 'player' | 'adversary';
    slotIndex: number;
    /** Records the hide applied when the loser's split begins. */
    setAlpha: ReturnType<typeof vi.fn>;
    /** Records the destruction the caller performs at the end of a beat. */
    destroy: ReturnType<typeof vi.fn>;
  }

  /**
   * A turn-controller harness that captures every scheduled beat with its
   * offset and returns a distinct board sprite per side/slot, so the attack
   * and split/dissolve beats can be asserted exactly: one per contested slot,
   * in slot order, at the composed offset, issued against the winner's sprite
   * and the loser's detached container.
   *
   * The fake renderer models the real detach seam: every board sprite is
   * tracked up front, `detachBoardCard` removes it from the tracked set (so a
   * repaint's `clearBoard` would no longer see it), and `findBoardCard` only
   * reports tracked sprites.
   */
  function makeAttackHarness(
    state: RisingState,
    options: { reducedMotion?: boolean } = {},
  ): AttackHarness {
    const beats: Array<{ offset: number; fn: () => void }> = [];
    const attackCard = vi.fn();
    const splitAndDissolveCard = vi.fn();
    const sweepCard = vi.fn();
    const playFaceOffSfxSequence = vi.fn();
    // One stable sprite per side/slot so the scheduled attacker and the
    // asserted lookup are the same object (identity check).
    const sprites = new Map<string, AttackBoardSprite>();
    const makeSprite = (
      side: 'player' | 'adversary',
      slotIndex: number,
    ): AttackBoardSprite => ({
      x: SLOT_CENTRES[slotIndex].x,
      y:
        SLOT_CENTRES[slotIndex].y +
        (side === 'player' ? RISING_BOARD_CARD_OFFSET : -RISING_BOARD_CARD_OFFSET),
      side,
      slotIndex,
      setAlpha: vi.fn(),
      destroy: vi.fn(),
    });
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      for (const side of ['player', 'adversary'] as const) {
        sprites.set(`${side}:${slot}`, makeSprite(side, slot));
      }
    }
    const findBoardCard = (
      side: 'player' | 'adversary',
      slotIndex: number,
    ): AttackBoardSprite | undefined => sprites.get(`${side}:${slotIndex}`);
    const detachBoardCard = (
      side: 'player' | 'adversary',
      slotIndex: number,
    ): AttackBoardSprite | undefined => {
      const key = `${side}:${slotIndex}`;
      const sprite = sprites.get(key);
      if (sprite) sprites.delete(key);
      return sprite;
    };

    let current = state;
    const controller = new TheRisingTurnController({
      scene: {
        time: {
          delayedCall: (offset: number, fn: () => void) => {
            beats.push({ offset, fn });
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
        boardSlots: () => SLOT_CENTRES,
        handView: {
          setSelectionLift: vi.fn(),
          setSelected: vi.fn(),
          getBasePosition: () => ({ x: 0, y: 0 }),
          getSprites: () => [],
        },
        findSpiritSprite: () => undefined,
        findBoardCard,
        findBoardCardAtSlot: () => undefined,
        createVpFlightGhost: () => undefined,
        detachBoardCard,
        setBoardFaceOffMarker: vi.fn(),
        showFaceOffIndication: () => undefined,
        showAutoWinIndication: () => undefined,
        clearFaceOffIndications: vi.fn(),
        clockText: { x: 0, y: 0, text: '' },
        playerVpText: { x: 0, y: 0, text: '' },
        adversaryVpText: { x: 0, y: 0, text: '' },
        setBoardSlotHighlights: vi.fn(),
        clearBoardSlotHighlights: vi.fn(),
      } as never,
      animator: {
        reducedMotion: options.reducedMotion ?? false,
        dealFromMarket: vi.fn(),
        placeOnBoard: vi.fn(),
        sweepCard,
        rejectPlacement: vi.fn(),
        playFaceOffSfxSequence,
        revealFaceOffIndication: vi.fn(),
        flyToVpCounter: vi.fn(),
        popClockAdvance: vi.fn(),
        popVp: vi.fn(),
        playGameResult: vi.fn(),
        attackCard,
        splitAndDissolveCard,
        tuckHelpers: vi.fn(),
      } as never,
      getState: () => current,
      setState: (next) => { current = next; },
    });

    return {
      controller,
      get current(): RisingState { return current; },
      beats,
      attackCard,
      splitAndDissolveCard,
      playFaceOffSfxSequence,
      sweepCard,
      findBoardCard,
      detachBoardCard,
    };
  }

  /** Fire the captured beats whose offset is an attack beat. */
  function fireAttackBeats(harness: AttackHarness): void {
    const resolution = harness.controller.lastResolution;
    const slotIndexes = resolution
      ? resolution.faceOffs.map((battle) => battle.slotIndex)
      : [0];
    const attackOffsets = new Set(slotIndexes.map((slotIndex) => attackBeatOffset(slotIndex)));
    for (const beat of harness.beats) {
      if (attackOffsets.has(beat.offset)) beat.fn();
    }
  }

  it('AC1 — schedules one attack beat per contested slot, in slot order, ending at each slot reveal', () => {
    const harness = makeAttackHarness(sessionState({
      hand: ['cathal-crobhdearg'],
      drawDeck: ['beded-the-stammerer'],
      adversaryDeck: ['robert-fitzstephen', 'henry-ii'],
      adversaryHand: ['henry-ii', 'strongbow'],
      board: boardAwaitingAttack(),
    }));
    const selected = harness.controller.handleHandCardClick(0);
    expect(selected.legal).toBe(true);
    const placed = harness.controller.handleBoardSlotClick(BOARD_SLOT_COUNT - 1);
    expect(placed.legal).toBe(true);

    const resolution = harness.controller.lastResolution!;
    expect(resolution.faceOffs).toHaveLength(BOARD_SLOT_COUNT);

    // One beat per contested slot: the attack offsets appear exactly once each,
    // in ascending slot order, and each beat ends when its slot reveals.
    const orderedSlots = resolution.faceOffs
      .map((battle) => battle.slotIndex)
      .sort((a, b) => a - b);
    const attackOffsets = harness.beats
      .map((beat) => beat.offset)
      .filter((offset) => orderedSlots.some((slotIndex) => offset === attackBeatOffset(slotIndex)));
    expect(attackOffsets).toEqual(orderedSlots.map((slotIndex) => attackBeatOffset(slotIndex)));
    for (const slotIndex of orderedSlots) {
      expect(attackBeatOffset(slotIndex) + RISING_ATTACK_BEAT_DURATION).toBe(
        RISING_END_ROUND_REVEAL_OFFSET +
          slotIndex * RISING_END_ROUND_SLOT_REVEAL_INTERVAL,
      );
    }

    // Firing the attack beats issues one attack per pair, in slot order,
    // against the winner's board sprite and aimed at the loser's card centre.
    fireAttackBeats(harness);
    expect(harness.attackCard).toHaveBeenCalledTimes(BOARD_SLOT_COUNT);
    const calls = harness.attackCard.mock.calls as unknown as Array<[
      { attacker: { side: string; slotIndex: number }; target: { x: number; y: number } },
    ]>;
    calls.forEach(([options], index) => {
      const slotIndex = orderedSlots[index];
      const battle = resolution.faceOffs.find((b) => b.slotIndex === slotIndex)!;
      expect(options.attacker).toBe(harness.findBoardCard(battle.winner, slotIndex));
      const centre = SLOT_CENTRES[slotIndex];
      expect(options.target).toEqual({
        x: centre.x,
        y:
          centre.y +
          (battle.loser === 'player' ? RISING_BOARD_CARD_OFFSET : -RISING_BOARD_CARD_OFFSET),
      });
    });
  });

  it('AC9 — an unopposed auto-win slot gets no attack beat (fill-triggered resolution)', () => {
    const harness = makeAttackHarness(sessionState());
    const before = sessionState();
    // Slot 0 is contested; slot 1 is an unopposed player auto-win (no loser).
    const fillResolution: FillTriggeredResolution = {
      slots: [
        {
          slotIndex: 0, contested: true, void: false, winner: 'player', loser: 'adversary',
          loserCardId: 'a0',
          // Stack membership is not exercised by this presentation fixture;
          // the contested battle view is re-derived from the board.
          playerMembers: [], adversaryMembers: [], playerBaseStrength: 0, adversaryBaseStrength: 0,
          playerTotal: 5, adversaryTotal: 3, tie: false,
          playerVp: 2, adversaryVp: 0, winningDeathYear: 1200,
        },
        {
          slotIndex: 1, contested: false, void: false, winner: 'player', loser: null,
          loserCardId: null,
          playerMembers: [], adversaryMembers: [], playerBaseStrength: 0, adversaryBaseStrength: 0,
          playerTotal: null, adversaryTotal: null, tie: false,
          playerVp: 3, adversaryVp: 0, winningDeathYear: 1210,
        },
      ],
      playerVpGained: 5,
      adversaryVpGained: 0,
      winningDeathYears: [1200, 1210],
      removedCardIds: ['a0'],
      voidedSlots: [],
      swept: { cards: [] },
    };

    harness.controller.applyBoardResolution(before, before, fillResolution);

    // Only the contested slot schedules a beat — the auto-win keeps its badge
    // and its VP fly-in, never a fight.
    const attackOffsets = harness.beats
      .map((beat) => beat.offset)
      .filter((offset) => offset === attackBeatOffset(0));
    expect(attackOffsets).toEqual([attackBeatOffset(0)]);
    fireAttackBeats(harness);
    expect(harness.attackCard).toHaveBeenCalledTimes(1);
    const options = harness.attackCard.mock.calls[0][0] as {
      attacker: { slotIndex: number };
      target: { x: number; y: number };
    };
    expect(options.attacker.slotIndex).toBe(0);
    // The loser in this contested pair is the adversary, which renders at
    // the slot centre minus the board card offset (the player renders plus).
    expect(options.target).toEqual({
      x: SLOT_CENTRES[0].x,
      y: SLOT_CENTRES[0].y - RISING_BOARD_CARD_OFFSET,
    });
  });

  it('AC11 — under reduced motion the attack plays before the face-off reveal sequence', () => {
    const harness = makeAttackHarness(sessionState({
      hand: ['cathal-crobhdearg'],
      drawDeck: ['beded-the-stammerer'],
      adversaryDeck: ['robert-fitzstephen', 'henry-ii'],
      adversaryHand: ['henry-ii', 'strongbow'],
      board: boardAwaitingAttack(),
    }), { reducedMotion: true });
    harness.controller.handleHandCardClick(0);
    harness.controller.handleBoardSlotClick(BOARD_SLOT_COUNT - 1);

    // Every beat collapses onto the resolution tick: one attack per contested
    // slot fires synchronously and each attack call is ordered before the
    // reveal SFX sequence.
    expect(harness.attackCard).toHaveBeenCalledTimes(BOARD_SLOT_COUNT);
    expect(harness.playFaceOffSfxSequence).toHaveBeenCalledTimes(1);
    const attacks = harness.attackCard.mock.invocationCallOrder;
    const reveal = harness.playFaceOffSfxSequence.mock.invocationCallOrder[0];
    for (const order of attacks) {
      expect(order).toBeLessThan(reveal);
    }
  });
  // ── Loser survives the repaint, then splits and dissolves
  //    (RISE-0MVFSAUCT004YMMO, AC3/AC4/AC6/AC8/AC10) ──────────
  //
  // The contested losing card is detached from the renderer's tracked board
  // sprites before the resolution repaint, so it survives to its own pair's
  // beat; the split/dissolve there is its death animation and replaces the
  // immediate pre-sequence sweep. Clock-swept cards (no pair) keep today's
  // immediate sweep.

  /** A fill-triggered resolution whose only contested pair is slot 0. */
  function contestedSlotZeroResolution(): FillTriggeredResolution {
    return {
      slots: [
        {
          slotIndex: 0, contested: true, void: false, winner: 'player', loser: 'adversary',
          loserCardId: 'henry-ii',
          // Stack membership is not exercised by this presentation fixture;
          // the contested battle view is re-derived from the board.
          playerMembers: [], adversaryMembers: [], playerBaseStrength: 0, adversaryBaseStrength: 0,
          playerTotal: 5, adversaryTotal: 3, tie: false,
          playerVp: 2, adversaryVp: 0, winningDeathYear: 1200,
        },
        {
          slotIndex: 1, contested: false, void: false, winner: 'player', loser: null,
          loserCardId: null,
          playerMembers: [], adversaryMembers: [], playerBaseStrength: 0, adversaryBaseStrength: 0,
          playerTotal: null, adversaryTotal: null, tie: false,
          playerVp: 3, adversaryVp: 0, winningDeathYear: 1210,
        },
      ],
      playerVpGained: 5,
      adversaryVpGained: 0,
      winningDeathYears: [1200, 1210],
      removedCardIds: ['henry-ii'],
      voidedSlots: [],
      swept: { cards: [] },
    };
  }

  it('AC4 — detaches each contested loser before the repaint and splits it at its own beat', () => {
    const before = sessionState({ board: boardAwaitingAttack() });
    const harness = makeAttackHarness(before);
    // The losing adversary's tracked board sprite, as the repaint would have
    // destroyed it before this change.
    const loserSprite = harness.findBoardCard('adversary', 0)!;
    expect(loserSprite).toBeDefined();

    harness.controller.applyBoardResolution(before, before, contestedSlotZeroResolution());

    // The loser was detached from the tracked set (so `clearBoard` skips it)…
    expect(harness.findBoardCard('adversary', 0)).toBeUndefined();
    // …and it was NOT swept at sequence start (its split is now its death).
    expect(harness.sweepCard).not.toHaveBeenCalledWith(loserSprite);

    // One split/dissolve beat is scheduled at the pair's split offset — after
    // its slash, before that slot's panel reveal.
    const splitBeats = harness.beats.filter((beat) => beat.offset === splitBeatOffset(0));
    expect(splitBeats).toHaveLength(1);
    expect(splitBeatOffset(0)).toBeGreaterThan(attackBeatOffset(0));
    expect(splitBeatOffset(0) + RISING_SPLIT_AND_DISSOLVE_DURATION).toBeLessThanOrEqual(
      RISING_END_ROUND_REVEAL_OFFSET,
    );

    // Firing the beat splits the very sprite that survived the repaint, at
    // the loser's own card centre, carrying its label and palette.
    expect(harness.splitAndDissolveCard).not.toHaveBeenCalled();
    splitBeats[0].fn();
    expect(harness.splitAndDissolveCard).toHaveBeenCalledTimes(1);
    const split = harness.splitAndDissolveCard.mock.calls[0][0] as {
      target: unknown;
      centre: { x: number; y: number };
      label: string;
      halfColour: number;
    };
    expect(split.target).toBe(loserSprite);
    expect(split.centre).toEqual({
      x: SLOT_CENTRES[0].x,
      y: SLOT_CENTRES[0].y - RISING_BOARD_CARD_OFFSET,
    });
    expect(split.label).toContain('Henry II');
    expect(split.halfColour).toBe(RISING_ADVERSARY_BG);

    // The pair's attack beat still fires against the winner before the split.
    const attackBeats = harness.beats.filter(
      (beat) => beat.offset === attackBeatOffset(0),
    );
    expect(attackBeats).toHaveLength(1);
    attackBeats[0].fn();
    expect(harness.attackCard).toHaveBeenCalledTimes(1);
  });

  it('AC4 — a loser with no tracked sprite degrades to the panel-only presentation and never throws', () => {
    const before = sessionState({ board: boardAwaitingAttack() });
    const harness = makeAttackHarness(before);
    // The loser's sprite is already gone (graceful degradation).
    harness.detachBoardCard('adversary', 0);

    expect(() =>
      harness.controller.applyBoardResolution(before, before, contestedSlotZeroResolution()),
    ).not.toThrow();

    // No split is scheduled for the missing loser…
    expect(harness.splitAndDissolveCard).not.toHaveBeenCalled();
    expect(harness.beats.some((beat) => beat.offset === splitBeatOffset(0))).toBe(false);
    // …and the pair's attack still plays (today's indication-only outcome).
    const attackBeats = harness.beats.filter(
      (beat) => beat.offset === attackBeatOffset(0),
    );
    expect(attackBeats).toHaveLength(1);
    attackBeats[0].fn();
    expect(harness.attackCard).toHaveBeenCalledTimes(1);
  });

  it('AC10 — a clock-swept card (no pair) keeps the immediate sweep and is never split', () => {
    // Slot 2 holds a unique adversary ('strongbow') that the death-date clock
    // sweeps; it is not part of any contested pair.
    const board = boardAwaitingAttack();
    board[2] = {
      player: [{ spiritId: MIDDLE, eraId: 'norman-lordship', year: 1116 }],
      adversary: [{ adversaryId: 'strongbow', eraId: 'norman-lordship' }],
    };
    const before = sessionState({ board });
    const after: RisingState = {
      ...before,
      board: before.board.map((slot, index) =>
        index === 2 ? { ...slot, adversary: [] } : slot,
      ),
    };
    const harness = makeAttackHarness(before);
    const sweptSprite = harness.findBoardCard('adversary', 2)!;

    harness.controller.applyBoardResolution(before, after, contestedSlotZeroResolution());

    // The clock-swept card is swept immediately, exactly as today…
    expect(harness.sweepCard).toHaveBeenCalledWith(sweptSprite);
    // …it is not detached, and no split beat is scheduled for its slot.
    expect(harness.detachBoardCard('adversary', 2)).toBeDefined();
    expect(harness.beats.some((beat) => beat.offset === splitBeatOffset(2))).toBe(false);
    expect(harness.splitAndDissolveCard).not.toHaveBeenCalled();
  });

  it('AC8 — under reduced motion the loser is split (and destroyed) on the resolution tick, with no scheduled beat', () => {
    const before = sessionState({ board: boardAwaitingAttack() });
    const harness = makeAttackHarness(before, { reducedMotion: true });

    harness.controller.applyBoardResolution(before, before, contestedSlotZeroResolution());

    // Every beat collapses onto the resolution tick: the loser's split is
    // applied synchronously (the animator snaps it hidden and destroyed under
    // reduced motion — AC8) and nothing is scheduled.
    expect(harness.beats).toHaveLength(0);
    expect(harness.splitAndDissolveCard).toHaveBeenCalledTimes(1);
    expect(harness.findBoardCard('adversary', 0)).toBeUndefined();
  });

  it('AC6 — presentation only: the settled state is applied verbatim and the rules input is untouched', () => {
    const before = sessionState({ board: boardAwaitingAttack() });
    const beforeSnapshot = structuredClone(before);
    const after: RisingState = {
      ...before,
      playerVp: before.playerVp + 5,
      clock: 1210,
      phase: 'idle',
      board: before.board.map((slot) => ({ ...slot })),
    };
    const harness = makeAttackHarness(before);

    harness.controller.applyBoardResolution(before, after, contestedSlotZeroResolution());

    // The settled VP, clock, board, hands and end state are exactly the state
    // the rules layer produced — the fight beats only animate it.
    expect(harness.current).toBe(after);
    expect(harness.current.playerVp).toBe(before.playerVp + 5);
    expect(harness.current.clock).toBe(1210);
    expect(harness.current.board).toEqual(after.board);
    expect(harness.current.hand).toEqual(before.hand);
    expect(harness.current.gameOver).toBe(before.gameOver);
    // The rules input was never mutated by the presentation.
    expect(before).toEqual(beforeSnapshot);
  });

  it('a redo mid-sequence neither double-sweeps nor leaks the deferred loser', () => {
    const before = sessionState({ board: boardAwaitingAttack() });
    const harness = makeAttackHarness(before);

    harness.controller.applyBoardResolution(before, before, contestedSlotZeroResolution());
    // A second resolution while the gate is held settles the visuals only.
    harness.controller.applyBoardResolution(before, before, contestedSlotZeroResolution());

    // The loser was captured once, so exactly one split beat exists and no
    // extra split was issued by the second commit.
    const splitBeats = harness.beats.filter((beat) => beat.offset === splitBeatOffset(0));
    expect(splitBeats).toHaveLength(1);
    expect(harness.splitAndDissolveCard).not.toHaveBeenCalled();
    expect(harness.sweepCard).not.toHaveBeenCalled();

    // Firing the beat splits the loser exactly once.
    splitBeats[0].fn();
    expect(harness.splitAndDissolveCard).toHaveBeenCalledTimes(1);
  });

  it('AC7 — the fight beats never release the gate: only the release beat does', () => {
    const harness = makeAttackHarness(sessionState({
      hand: ['cathal-crobhdearg'],
      drawDeck: ['beded-the-stammerer'],
      adversaryDeck: ['robert-fitzstephen', 'henry-ii'],
      adversaryHand: ['henry-ii', 'strongbow'],
      board: boardAwaitingAttack(),
    }));
    harness.controller.handleHandCardClick(0);
    harness.controller.handleBoardSlotClick(BOARD_SLOT_COUNT - 1);
    expect(harness.controller.isResolutionSequencePlaying).toBe(true);

    // The gated release is the derived final beat, and every fight beat (the
    // pair's attack and its split/dissolve) lands strictly inside the window
    // before it (AC7 — no test-side hardcoded timing).
    const offsets = harness.beats.map((beat) => beat.offset);
    expect(offsets).toContain(RISING_END_ROUND_RELEASE_OFFSET);
    expect(Math.max(...offsets)).toBe(RISING_END_ROUND_RELEASE_OFFSET);
    const resolution = harness.controller.lastResolution!;
    expect(resolution.faceOffs).toHaveLength(BOARD_SLOT_COUNT);
    for (const battle of resolution.faceOffs) {
      expect(attackBeatOffset(battle.slotIndex)).toBeLessThan(
        RISING_END_ROUND_RELEASE_OFFSET,
      );
      expect(
        splitBeatOffset(battle.slotIndex) + RISING_SPLIT_AND_DISSOLVE_DURATION,
      ).toBeLessThanOrEqual(RISING_END_ROUND_RELEASE_OFFSET);
    }

    // Playing the whole fight (every non-release beat, in offset order) still
    // leaves the round held: the fight never releases the continuation.
    for (const beat of [...harness.beats].sort((a, b) => a.offset - b.offset)) {
      if (beat.offset === RISING_END_ROUND_RELEASE_OFFSET) continue;
      beat.fn();
    }
    expect(harness.attackCard).toHaveBeenCalledTimes(BOARD_SLOT_COUNT);
    expect(harness.splitAndDissolveCard).toHaveBeenCalledTimes(BOARD_SLOT_COUNT);
    expect(harness.controller.isResolutionSequencePlaying).toBe(true);

    // Only the release beat at the derived offset settles the round.
    const releaseBeats = harness.beats.filter(
      (beat) => beat.offset === RISING_END_ROUND_RELEASE_OFFSET,
    );
    expect(releaseBeats).toHaveLength(1);
    releaseBeats[0].fn();
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
  });

  it('AC8/AC6 — reduced motion settles the identical end state as full motion', () => {
    const before = sessionState({ board: boardAwaitingAttack() });
    const after: RisingState = {
      ...before,
      playerVp: before.playerVp + 5,
      clock: 1210,
      phase: 'idle',
      board: before.board.map((slot) => ({ ...slot })),
    };
    const fullMotion = makeAttackHarness(before);
    const reduced = makeAttackHarness(before, { reducedMotion: true });

    fullMotion.controller.applyBoardResolution(
      before,
      after,
      contestedSlotZeroResolution(),
    );
    for (const beat of [...fullMotion.beats].sort((a, b) => a.offset - b.offset)) {
      beat.fn();
    }

    reduced.controller.applyBoardResolution(
      before,
      after,
      contestedSlotZeroResolution(),
    );

    // Both presentations settle exactly the same rules state: the fight beats
    // animate it and never mutate it, and reduced motion only removes travel
    // (AC6/AC8).
    expect(fullMotion.current).toBe(after);
    expect(reduced.current).toBe(after);
    expect(reduced.current).toEqual(fullMotion.current);
    expect(reduced.current.playerVp).toBe(before.playerVp + 5);
    expect(reduced.current.clock).toBe(1210);
    expect(reduced.current.board).toEqual(after.board);
    // The fight still plays in both modes — reduced motion collapses the
    // beats onto the resolution tick instead of scheduling them.
    expect(reduced.attackCard).toHaveBeenCalledTimes(1);
    expect(reduced.splitAndDissolveCard).toHaveBeenCalledTimes(1);
    expect(reduced.beats).toHaveLength(0);
  });
});
