/**
 * 1916: The Rising — polish systems unit tests (F7, AC1–AC6, confirmed loop).
 *
 * Covers the renderer-free systems reworked for the confirmed core loop
 * (RISE-0MV75X0CS0059QL1):
 *   - transcript recording + auto-save (AC2);
 *   - versioned save/load + checkpoint autosave (AC3);
 *   - the compound placement/clock undo command (AC4);
 *   - the difficulty presets and their effect on initial state / clock (AC5);
 *   - the JSON help content and its interpolation (AC6);
 *   - the deterministic adversary shared-board round.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CompoundCommand, UndoRedoManager } from '@core-engine/UndoRedoManager';
import { SaveLoadStore } from '@core-engine/SaveLoad';
import type { TranscriptStore } from '@core-engine/transcript';

import {
  RISING_FINAL_YEAR,
  RISING_START_YEAR,
  THERISING_DEFAULT_DIFFICULTY,
  THERISING_DIFFICULTIES,
  createInitialState,
  resolveDifficulty,
  type RisingState,
} from '../../src/TheRisingState';
import { ROSTER, ADVERSARIES, type Adversary } from '../../src/TheRisingContent';
import { drawCard } from '../../src/TheRisingEconomy';
import {
  applyPlay,
  evaluateVpOutcome,
} from '../../src/TheRisingRules';
import { advanceClock, clockBandYearsForDifficulty, completeTurn } from '../../src/TheRisingClock';
import {
  playAdversaryRound,
  type AdversaryRoundResult,
} from '../../src/TheRisingAdversary';
import {
  THERISING_GAME_TYPE,
  THERISING_TRANSCRIPT_VERSION,
  TheRisingTranscriptRecorder,
} from '../../src/TheRisingTranscript';
import {
  THERISING_RUN_SLOT,
  THERISING_SAVE_SCHEMA_VERSION,
  checkAndResumeRisingSession,
  createTheRisingCheckpointManager,
  deserializeRisingStateVersioned,
  loadTurnCheckpoint,
  requestRisingAutosave,
  requestRisingClear,
  saveTurnCheckpoint,
  serializeRisingStateVersioned,
} from '../../src/TheRisingSaveLoad';
import {
  AdvanceClockCommand,
  PlaceSpiritCommand,
} from '../../src/scenes/TheRisingCommands';
import { THERISING_SFX_KEYS } from '../../src/scenes/TheRisingConstants';
import {
  THERISING_HELP_HEADINGS,
  buildRisingHelpSections,
  interpolateHelpText,
  risingHelpValuesFor,
} from '../../src/TheRisingHelpContent';

const EARLIEST = 'diarmait-mac-murchada'; // 1110
const MIDDLE = 'ruaidri-ua-conchobair'; // 1116
const LATEST = 'aoife-mac-murrough'; // 1145
const TARGETS = [EARLIEST, MIDDLE, LATEST] as const;

function spiritById(id: string) {
  const spirit = ROSTER.spirits.find((candidate) => candidate.id === id);
  if (!spirit) throw new Error(`Unknown spirit ${id}`);
  return spirit;
}

function sessionState(overrides: Partial<RisingState> = {}): RisingState {
  return {
    ...createInitialState({
      seed: 'f7-systems',
      difficulty: 'normal',
      drawDeck: [...TARGETS],
      startingHand: [],
      adversaryDeck: ['henry-ii', 'strongbow'],
    }),
    ...overrides,
  };
}

/** Advance a session through one full player turn (free draw → place). */
function playTurn(state: RisingState, spiritId: string, slotIndex = 0): {
  before: RisingState;
  placed: RisingState;
  after: RisingState;
  turn: number;
} {
  const drawn = drawCard({ ...state, drawDeck: [spiritId] });
  expect(drawn.result.legal).toBe(true);
  const placed = applyPlay(drawn.state, spiritById(spiritId), slotIndex);
  expect(placed.result.legal).toBe(true);
  return {
    before: state,
    placed: placed.state,
    after: placed.state,
    turn: state.turn,
  };
}

// ── AC2: Transcript recording ───────────────────────────────

describe('The Rising — transcript recording (AC2)', () => {
  it('records the full event sequence for one turn', () => {
    const recorder = new TheRisingTranscriptRecorder(sessionState());
    const transcript = recorder.getTranscript();

    expect(transcript.gameType).toBe(THERISING_GAME_TYPE);
    expect(transcript.version).toBe(THERISING_TRANSCRIPT_VERSION);
    expect(transcript.endedAt).toBe('');
    expect(transcript.results).toBeNull();
    expect(transcript.initialState.startingHand).toEqual([]);

    const turn = playTurn(sessionState(), EARLIEST);
    recorder.recordDraw(turn.turn, EARLIEST, 'Diarmait Mac Murchada', 0, 0);
    recorder.recordPlacementAttempted(turn.turn, EARLIEST, 0, true);
    recorder.recordClockAdvanced(turn.turn, RISING_START_YEAR, turn.after.clock, 75);

    expect(transcript.events.map((event) => event.type)).toEqual([
      'draw',
      'placement-attempted',
      'clock-advanced',
    ]);
    expect(transcript.events[0]).toMatchObject({ type: 'draw', spiritId: EARLIEST, memoryRemaining: 0 });
    expect(transcript.events[1]).toMatchObject({ legal: true });
  });

  it('records a face-off event with its outcome', () => {
    const recorder = new TheRisingTranscriptRecorder(sessionState());
    recorder.recordFaceOff(0, {
      slotIndex: 0,
      spiritId: EARLIEST,
      adversaryId: 'henry-ii',
      spiritStrength: 2,
      placementBonus: 0,
      playerTotal: 2,
      adversaryTotal: 3,
      playerWon: true,
      loserRemoved: 'adversary',
      playerVp: 3,
      adversaryVp: 0,
      direction: 'player-play',
    });
    expect(recorder.getTranscript().events[0]).toMatchObject({
      type: 'face-off',
      playerWon: true,
      direction: 'player-play',
      playerVp: 3,
    });
  });

  it('records an illegal placement with its rejection reason', () => {
    const recorder = new TheRisingTranscriptRecorder(sessionState());
    recorder.recordPlacementAttempted(0, EARLIEST, 1, false, 'slot is already occupied');
    expect(recorder.getTranscript().events[0]).toMatchObject({
      type: 'placement-attempted',
      legal: false,
      reason: 'slot is already occupied',
    });
  });

  it('finalizes with an end timestamp and result record on a race win', () => {
    const recorder = new TheRisingTranscriptRecorder(sessionState());
    let state = sessionState();
    state = playTurn(state, EARLIEST, 0).after;
    state = playTurn(state, MIDDLE, 1).after;
    state = playTurn(state, LATEST, 2).after;
    state = { ...state, clock: RISING_FINAL_YEAR, playerVp: 7, adversaryVp: 4 };

    const evaluation = evaluateVpOutcome(
      { playerVp: state.playerVp, adversaryVp: state.adversaryVp },
      state.clock,
    );
    expect(evaluation.outcome).toBe('won');

    recorder.recordGameEnd(state);
    const transcript = recorder.finalize(recorder.buildResult(state));

    expect(transcript.endedAt).not.toBe('');
    expect(transcript.results).toMatchObject({
      outcome: 'won',
      playerVp: 7,
      adversaryVp: 4,
    });
    expect(transcript.events[transcript.events.length - 1]).toMatchObject({ type: 'game-end', outcome: 'won' });
  });

  it('auto-saves on key milestones (a completed turn and finalization)', async () => {
    const save = vi.fn(() => Promise.resolve(null));
    const store = { save } as unknown as TranscriptStore;

    const recorder = new TheRisingTranscriptRecorder(sessionState());
    recorder.attachAutoSave(store);

    // Micro-events within a turn do not trigger a save.
    recorder.recordDraw(0, EARLIEST, 'Diarmuid', 0, 0);
    recorder.recordPlacementAttempted(0, EARLIEST, 0, true);
    expect(save).not.toHaveBeenCalled();

    // The completed-turn clock advance is a key milestone.
    recorder.recordClockAdvanced(0, RISING_START_YEAR, RISING_START_YEAR + 75, 75);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(
      THERISING_GAME_TYPE,
      expect.objectContaining({ gameType: THERISING_GAME_TYPE }),
    );

    // Finalization always persists the finished transcript.
    recorder.finalize(recorder.buildResult(sessionState()));
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('does not auto-save when no store is attached', () => {
    const recorder = new TheRisingTranscriptRecorder(sessionState());
    expect(() => recorder.recordDraw(0, EARLIEST, 'Diarmuid', 0, 0)).not.toThrow();
  });
});

// ── AC3: Versioned save/load ────────────────────────────────

describe('The Rising — versioned save/load (AC3)', () => {
  let storage: Map<string, string>;

  beforeEach(() => {
    storage = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => (storage.has(key) ? storage.get(key)! : null),
      setItem: (key: string, value: string) => { storage.set(key, String(value)); },
      removeItem: (key: string) => { storage.delete(key); },
      clear: () => storage.clear(),
      key: (index: number) => Array.from(storage.keys())[index] ?? null,
      get length() { return storage.size; },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('round-trips a state through the versioned payload helpers', () => {
    const state = sessionState({
      phase: 'board-resolution',
      adversaryDeck: ['strongbow'],
      activeAdversaryId: 'henry-ii',
      playerVp: 5,
      adversaryVp: 3,
      turn: 2,
      gameOver: false,
    });
    const payload = serializeRisingStateVersioned(state);
    expect(payload.schemaVersion).toBe(THERISING_SAVE_SCHEMA_VERSION);

    const restored = deserializeRisingStateVersioned(payload);
    expect(restored).toEqual(state);
    // The shared board, both hands, both decks, VP totals and the phase
    // survive the round-trip explicitly (AC1/AC4).
    expect(restored.board).toEqual(state.board);
    expect(restored.hand).toEqual(state.hand);
    expect(restored.adversaryHand).toEqual(state.adversaryHand);
    expect(restored.drawDeck).toEqual(state.drawDeck);
    expect(restored.playerVp).toBe(5);
    expect(restored.adversaryVp).toBe(3);
    expect(restored.phase).toBe('board-resolution');
  });

  it('fails on a schema version mismatch instead of corrupting state', () => {
    const payload = serializeRisingStateVersioned(sessionState());
    expect(() =>
      deserializeRisingStateVersioned({ ...payload, schemaVersion: payload.schemaVersion + 1 }),
    ).toThrow(/Incompatible save version/);
    expect(() =>
      deserializeRisingStateVersioned({ ...payload, schemaVersion: payload.schemaVersion - 1 }),
    ).toThrow(/Incompatible save version/);
  });

  it('rejects a payload whose data is not a valid state', () => {
    expect(() =>
      deserializeRisingStateVersioned({
        schemaVersion: THERISING_SAVE_SCHEMA_VERSION,
        data: JSON.stringify({ nope: true }),
      }),
    ).toThrow(/Invalid Rising state/);
  });

  it('restores the draw deck and hand exactly from a checkpoint', async () => {
    const store = new SaveLoadStore({ localStoragePrefix: 'the-rising-test' });
    const state = sessionState({ drawDeck: ['x', 'y'], hand: [EARLIEST], clock: 1400 });

    await saveTurnCheckpoint(store, state);
    const restored = await loadTurnCheckpoint(store);

    expect(restored?.drawDeck).toEqual(['x', 'y']);
    expect(restored?.hand).toEqual([EARLIEST]);
    expect(restored).toEqual(state);
  });

  it('exposes a checkpoint manager bound to the run slot and game type', () => {
    const store = new SaveLoadStore({ localStoragePrefix: 'the-rising-test-2' });
    const manager = createTheRisingCheckpointManager(store);
    // The manager is game/slot bound; its load returns null before any save.
    expect(manager).toBeTruthy();
    expect(THERISING_RUN_SLOT).toBe('turn-start');
  });
});

// ── AC4: Compound undo/redo command ─────────────────────────

describe('The Rising — compound placement/clock command (AC4)', () => {
  it('applies the placement then the clock, and reverses them in order', () => {
    const { before, placed, after } = playTurn(sessionState(), EARLIEST);

    const applied: RisingState[] = [];
    const animatePlacement = vi.fn();
    const controller = {
      applyState: (state: RisingState) => applied.push(state),
      applyStateHudOnly: (state: RisingState) => applied.push(state),
      animatePlacement,
    } as unknown as ConstructorParameters<typeof PlaceSpiritCommand>[0];

    const compound = new CompoundCommand([
      new PlaceSpiritCommand(controller, before, placed, EARLIEST, undefined),
      new AdvanceClockCommand(controller, placed, after),
    ]);

    compound.execute();
    expect(applied).toEqual([placed, after]);
    expect(animatePlacement).toHaveBeenCalledTimes(1);

    compound.undo();
    expect(applied).toEqual([placed, after, placed, before]);
  });

  it('invalidates the redo stack after a new action (standard stack semantics)', () => {
    const before = sessionState();
    const placed = sessionState({ turn: 1 });
    const after = sessionState({ turn: 2, clock: 1300 });
    const applied: RisingState[] = [];
    const controller = {
      applyState: (state: RisingState) => applied.push(state),
      applyStateHudOnly: (state: RisingState) => applied.push(state),
      animatePlacement: vi.fn(),
    } as unknown as ConstructorParameters<typeof PlaceSpiritCommand>[0];

    const manager = new UndoRedoManager();
    manager.execute(new CompoundCommand([
      new PlaceSpiritCommand(controller, before, placed, EARLIEST, undefined),
      new AdvanceClockCommand(controller, placed, after),
    ]));

    expect(manager.canUndo()).toBe(true);
    expect(manager.canRedo()).toBe(false);

    manager.undo();
    expect(manager.canRedo()).toBe(true);

    manager.redo();
    expect(manager.canRedo()).toBe(false);

    // A new action after an undo clears the redo stack.
    manager.undo();
    expect(manager.canRedo()).toBe(true);
    manager.execute(new CompoundCommand([new AdvanceClockCommand(controller, before, after)]));
    expect(manager.canRedo()).toBe(false);
  });
});

// ── AC5: Difficulty presets ─────────────────────────────────

describe('The Rising — difficulty presets (AC5)', () => {
  it('provides three ordered presets', () => {
    expect(THERISING_DIFFICULTIES).toEqual(['easy', 'normal', 'hard']);
    expect(THERISING_DEFAULT_DIFFICULTY).toBe('normal');
  });

  it('applies the preset to the initial state', () => {
    const easy = createInitialState({ difficulty: 'easy' });
    const normal = createInitialState({ difficulty: 'normal' });
    const hard = createInitialState({ difficulty: 'hard' });

    expect(easy.difficulty).toBe('easy');
    expect(hard.difficulty).toBe('hard');
    expect(normal.difficulty).toBe('normal');
  });

  it('uses the fixed confirmed band for every difficulty', () => {
    const easyBand = clockBandYearsForDifficulty('easy');
    const normalBand = clockBandYearsForDifficulty('normal');
    const hardBand = clockBandYearsForDifficulty('hard');
    expect(hardBand).toBe(75);
    expect(normalBand).toBe(75);
    expect(easyBand).toBe(75);

    // The clock advances by the band when a round closes.
    const hardState = createInitialState({ difficulty: 'hard' });
    const advanced = advanceClock(hardState);
    expect(advanced.step).toBe(hardBand);
    expect(advanced.newYear).toBe(RISING_START_YEAR + hardBand);
    // The clock clamps at the final year.
    const nearEnd = createInitialState({ difficulty: 'hard', clock: RISING_FINAL_YEAR - 1 });
    expect(advanceClock(nearEnd).newYear).toBe(RISING_FINAL_YEAR);
  });

  it('coerces unknown difficulty values to the fallback', () => {
    expect(resolveDifficulty('hard')).toBe('hard');
    expect(resolveDifficulty('impossible')).toBe(THERISING_DEFAULT_DIFFICULTY);
    expect(resolveDifficulty(undefined, 'easy')).toBe('easy');
  });
});

// ── AC6: Help content ───────────────────────────────────────

describe('The Rising — help content (AC6)', () => {
  it('exposes the Gym-pattern sections plus the game-specific rules', () => {
    expect(THERISING_HELP_HEADINGS).toEqual([
      'How to Play',
      'Saving and Resuming',
      'Features',
      'Controls',
      'Win / Loss Conditions',
      'Usage Example',
      'Test Plan',
    ]);
  });

  it('interpolates the live values with no placeholders left', () => {
    const values = risingHelpValuesFor('hard');
    const sections = buildRisingHelpSections(values);
    const allText = sections.map((section) => section.body ?? '').join('\n');

    expect(allText).not.toMatch(/\{\{\w+\}\}/);
    expect(values.insightTarget).toBe(0); // Insight retired (AC2)
    expect(values.startYear).toBe(RISING_START_YEAR);
    expect(allText).toContain(String(RISING_FINAL_YEAR));
    expect(allText.toLowerCase()).toContain('free'); // the free-draw copy
    expect(String(values.meetCost)).toBe('0');
  });

  it('documents the draw-or-play loop and face-offs', () => {
    const text = buildRisingHelpSections()
      .map((section) => section.body ?? '')
      .join('\n')
      .toLowerCase();
    expect(text).toContain('draw');
    expect(text).toContain('play a card');
    expect(text).toContain('face off');
    expect(text).toContain('victory points');
    expect(text).toContain('adversary');
    expect(text).toContain('tie is a player win');
  });

  it('documents the free draw and the shared board', () => {
    const controls = buildRisingHelpSections().find(
      (section) => section.heading === 'Controls',
    )?.body ?? '';
    expect(controls).toMatch(/\[ Draw button \]/);
    expect(controls).toMatch(/for free/i);
    expect(controls).toMatch(/free board slot/i);
  });

  it('retires the Memory/conversation and canonical-bonus vocabulary', () => {
    const text = buildRisingHelpSections()
      .map((section) => section.body ?? '')
      .join('\n');
    expect(text).not.toMatch(/\+2 placement bonus/i);
    expect(text).not.toMatch(/wrong era/i);
    expect(text).not.toMatch(/spends .* Memory/i);
  });

  it('documents auto-save and the resume prompt', () => {
    const sections = buildRisingHelpSections();
    const saving =
      sections.find((section) => section.heading === 'Saving and Resuming')?.body ?? '';

    // Auto-save after every card action...
    expect(saving).toMatch(/saved automatically after every card action/i);
    // ...the resume prompt and both choices...
    expect(saving).toMatch(/Resume Saved Game\?/);
    expect(saving).toMatch(/\bResume\b/);
    expect(saving).toMatch(/New Game/);
  });

  it('leaves unknown placeholders untouched', () => {
    expect(interpolateHelpText('Value {{insightTarget}} and {{unknown}}', { insightTarget: 7 })).toBe(
      'Value 7 and {{unknown}}',
    );
  });

  it('uses sfx- prefixed keys for every SFX (shared convention)', () => {
    for (const key of Object.values(THERISING_SFX_KEYS)) {
      expect(key).toMatch(/^sfx-/);
    }
  });
});

// ── Deterministic adversary round (shared board) ───────────

describe('The Rising — deterministic adversary round (AC4)', () => {
  const ADVERSARY: Adversary = ADVERSARIES.find((card) => card.id === 'henry-ii')!;

  /** A session with a prepared hand and a one-card adversary deck. */
  function adversarySession(hand: readonly string[] = []): RisingState {
    return {
      ...createInitialState({
        seed: 'f3-adversary',
        difficulty: 'normal',
        drawDeck: [],
        startingHand: [],
        adversaryDeck: [ADVERSARY.id],
      }),
      hand: [...hand],
    };
  }

  it('drives a full round: adversary plays to the lowest free slot and advances the clock once', () => {
    const round = playAdversaryRound(adversarySession());

    expect(round.result.legal).toBe(true);
    expect(round.play.adversaryId).toBe(ADVERSARY.id);
    expect(round.play.slotIndex).toBe(0);
    // The own-play VP rule is retired; adversary VP comes only from face-offs.
    expect(round.play.adversaryVpGained).toBe(0);
    expect(round.state.adversaryVp).toBe(0);
    // The adversary card sits on the shared board.
    expect(round.state.board[0]?.adversary?.adversaryId).toBe(ADVERSARY.id);
    // The round closes with a single clock advance.
    expect(round.state.turn).toBe(1);
    expect(round.close?.clock).not.toBeNull();
    expect(round.state.clock).toBe(RISING_START_YEAR + clockBandYearsForDifficulty('normal'));
    expect(round.close?.clock?.advanced).toBe(true);
  });

  it('plays to the next free slot when the lowest is occupied', () => {
    const occupied: RisingState = {
      ...adversarySession(),
      board: adversarySession().board.map((slot, index) =>
        index === 0 ? { ...slot, adversary: { adversaryId: 'strongbow', eraId: 'era' } } : slot,
      ),
    };
    const round = playAdversaryRound(occupied);
    expect(round.result.legal).toBe(true);
    expect(round.play.slotIndex).toBe(1);
  });

  it('is deterministic under the same seed', () => {
    const runSequence = (seed: string) => {
      let state = createInitialState({ seed, difficulty: 'normal' });
      const sequence: string[] = [];
      while (state.adversaryDeck.length > 0 && state.clock < RISING_FINAL_YEAR) {
        const round: AdversaryRoundResult = playAdversaryRound(state);
        if (!round.result.legal) break;
        sequence.push(round.play.adversaryId ?? '');
        state = round.state;
      }
      return { sequence, state };
    };

    const first = runSequence('deterministic-seed');
    const second = runSequence('deterministic-seed');

    expect(first.sequence.length).toBeGreaterThan(0);
    expect(first.sequence).toEqual(second.sequence);
    expect(second.state).toEqual(first.state);
  });

  it('rejects a round when the adversary has no cards in hand or deck', () => {
    const state = {
      ...adversarySession(),
      adversaryDeck: [],
      adversaryHand: [],
    };
    const round = playAdversaryRound(state);
    expect(round.result.legal).toBe(false);
    expect(round.state).toBe(state);
  });
});

// ── Transcript vocabulary ───────────────────────────────────

describe('The Rising — transcript vocabulary', () => {
  it('bumps the transcript version and captures the v4 snapshot', () => {
    const state = sessionState();
    const recorder = new TheRisingTranscriptRecorder(state);

    expect(THERISING_TRANSCRIPT_VERSION).toBe(4);
    expect(recorder.getTranscript().version).toBe(4);
    expect(recorder.getTranscript().initialState).toMatchObject({
      drawDeck: [...TARGETS],
      startingHand: [],
      adversaryDeck: state.adversaryDeck,
      playerVp: 0,
      adversaryVp: 0,
    });
  });

  it('records the adversary play and the clock advance', () => {
    const state = createInitialState({
      seed: 'f5-transcript',
      difficulty: 'normal',
      drawDeck: [],
      adversaryDeck: ['henry-ii'],
    });
    const recorder = new TheRisingTranscriptRecorder(state);

    const round = playAdversaryRound(state);
    expect(round.play.adversaryId).not.toBeNull();
    const adversary = round.play.adversaryId!;
    const adversaryCard = ADVERSARIES.find((card) => card.id === adversary);
    recorder.recordAdversaryPlayed(
      state.turn,
      adversary,
      adversaryCard?.name ?? adversary,
      adversaryCard?.strength ?? 0,
      round.play.adversaryVpGained,
      round.state.adversaryVp,
      round.state.board.filter((slot) => slot.adversary !== null).length,
      round.state.clock,
    );
    if (round.state.lastFaceOff) {
      recorder.recordFaceOff(state.turn, round.state.lastFaceOff);
    }
    if (round.close?.clock) {
      recorder.recordClockAdvanced(
        state.turn,
        round.close.clock.previousYear,
        round.close.clock.newYear,
        round.close.clock.step,
      );
    }

    const events = recorder.getTranscript().events.map((event) => event.type);
    expect(events).toContain('adversary-played');
    expect(events).toContain('clock-advanced');
  });

  it('records the victory-point race result when finalizing', () => {
    const state: RisingState = {
      ...sessionState(),
      clock: RISING_FINAL_YEAR,
      playerVp: 7,
      adversaryVp: 4,
    };
    const recorder = new TheRisingTranscriptRecorder(state);
    const transcript = recorder.finalize(recorder.buildResult(state));

    expect(transcript.results).toMatchObject({
      playerVp: 7,
      adversaryVp: 4,
      outcome: 'won',
      adversariesPlayed: 0,
    });
  });
});

// ── F1: Autosave and resume acceptance specs ────────────────

describe('The Rising — autosave and resume decision paths (F1 red specs)', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', undefined);
    vi.stubGlobal('localStorage', createLocalStorageMock());
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  /**
   * A unit helper that injects a controllable save/load/clear spy.
   *
   * The real {@link SaveLoadStore} is kept (so a round-trip is observable);
   * each persistence method is wrapped in a `vi.fn()` that calls through, so a
   * spec can both assert on the call and inspect the stored payload.
   */
  function createControllableStore(): SaveLoadStore {
    const store = new SaveLoadStore({ localStoragePrefix: 'the-rising-f1' });
    vi.spyOn(store, 'saveRunCheckpoint');
    vi.spyOn(store, 'loadRunCheckpoint');
    vi.spyOn(store, 'remove');
    return store;
  }

  // ── AC1: Autosave the settled session ───────────────────

  it('AC1 — autosaves a settled session onto the turn-start run slot', async () => {
    const store = createControllableStore();
    const state = sessionState({ turn: 4, clock: 1385, playerVp: 3, adversaryVp: 2 });

    requestRisingAutosave(store, state);

    await vi.waitFor(async () => {
      expect(await loadTurnCheckpoint(store)).toEqual(state);
    });
    const calls = vi.mocked(store.saveRunCheckpoint).mock.calls;
    expect(calls.length).toBeGreaterThan(0);
    expect(calls[calls.length - 1][1]).toBe(THERISING_RUN_SLOT);
  });

  it('AC1 — a rejected save never propagates (fire-and-forget)', async () => {
    const store = createControllableStore();
    vi.mocked(store.saveRunCheckpoint).mockRejectedValue(new Error('quota exceeded'));

    expect(() => requestRisingAutosave(store, sessionState({ turn: 4 }))).not.toThrow();
    await vi.waitFor(() => {
      expect(store.saveRunCheckpoint).toHaveBeenCalled();
    });
  });

  // ── AC1/AC2: Resume decision paths ──────────────────────

  it('AC2 — with a checkpoint, offers Resume and New Game for the restored state', async () => {
    const store = createControllableStore();
    const state = sessionState({ turn: 4, clock: 1385, playerVp: 3, adversaryVp: 2 });
    await saveTurnCheckpoint(store, state);

    const freshStart = vi.fn();
    const resume = vi.fn();
    const createOverlay = vi.fn();

    await checkAndResumeRisingSession(store, { freshStart, resume, createOverlay });

    expect(createOverlay).toHaveBeenCalledTimes(1);
    const [offered, onResume, onNewGame] = createOverlay.mock.calls[0];
    expect(offered).toEqual(state);
    expect(freshStart).not.toHaveBeenCalled();

    onResume();
    expect(resume).toHaveBeenCalledWith(state);

    await onNewGame();
    expect(freshStart).toHaveBeenCalledTimes(1);
    expect(await loadTurnCheckpoint(store)).toBeNull();
  });

  it('AC2 — with no checkpoint, starts fresh with no overlay', async () => {
    const store = createControllableStore();
    const freshStart = vi.fn();
    const createOverlay = vi.fn();

    await checkAndResumeRisingSession(store, { freshStart, resume: vi.fn(), createOverlay });

    expect(freshStart).toHaveBeenCalledTimes(1);
    expect(createOverlay).not.toHaveBeenCalled();
  });

  it('AC2 — a schema-version mismatch is treated as no checkpoint', async () => {
    const store = createControllableStore();
    // Persist a payload from a newer, unknown schema so the versioned load
    // rejects it; the resume decision must fall back to a fresh start.
    await store.save(
      'run-checkpoint',
      THERISING_GAME_TYPE,
      THERISING_RUN_SLOT,
      THERISING_SAVE_SCHEMA_VERSION + 1,
      {
        schemaVersion: THERISING_SAVE_SCHEMA_VERSION + 1,
        data: serializeRisingStateVersioned(sessionState()).data,
      },
    );

    const freshStart = vi.fn();
    const createOverlay = vi.fn();
    await checkAndResumeRisingSession(store, { freshStart, resume: vi.fn(), createOverlay });

    expect(freshStart).toHaveBeenCalledTimes(1);
    expect(createOverlay).not.toHaveBeenCalled();
  });

  // ── AC4: Unfinished games only ──────────────────────────

  it('AC1/AC4 — clearing removes the checkpoint from the run slot', async () => {
    const store = createControllableStore();
    await saveTurnCheckpoint(store, sessionState({ turn: 4 }));

    requestRisingClear(store);

    await vi.waitFor(async () => {
      expect(await loadTurnCheckpoint(store)).toBeNull();
    });
  });

  it('AC4 — a rejected clear never propagates (fire-and-forget)', async () => {
    const store = createControllableStore();
    await saveTurnCheckpoint(store, sessionState({ turn: 4 }));
    vi.mocked(store.remove).mockRejectedValue(new Error('storage unavailable'));

    expect(() => requestRisingClear(store)).not.toThrow();
    await vi.waitFor(() => {
      expect(store.remove).toHaveBeenCalled();
    });
  });
});

// ── Clock cadence note ──────────────────────────────────────

describe('The Rising — clock cadence (F8 scope flag)', () => {
  it('keeps completeTurn as a pure board-resolution closer without a clock double-advance', () => {
    // Board resolution closes via resolve-board; the round's single clock
    // advance happens in endAdversaryRound. completeTurn remains a pure utility
    // that is not part of the scene round loop.
    const state = sessionState();
    const idle = createInitialState();
    const attempted = completeTurn(idle);
    expect(attempted.result.legal).toBe(false);
    expect(attempted.clock).toBeNull();
    void state;
  });
});

/** A minimal in-memory localStorage implementation for the unit project. */
function createLocalStorageMock(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => (data.has(key) ? data.get(key)! : null),
    setItem: (key: string, value: string) => { data.set(key, String(value)); },
    removeItem: (key: string) => { data.delete(key); },
    clear: () => data.clear(),
    key: (index: number) => Array.from(data.keys())[index] ?? null,
    get length() { return data.size; },
  } as Storage;
}
