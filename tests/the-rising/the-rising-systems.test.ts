/**
 * 1916: The Rising — polish systems unit tests (F7, AC1–AC6).
 *
 * Covers the renderer-free systems added by F7:
 *   - transcript recording + auto-save (AC2);
 *   - versioned save/load + checkpoint autosave (AC3);
 *   - the compound placement/clock undo command (AC4);
 *   - the difficulty presets and their effect on initial state / clock (AC5);
 *   - the JSON help content and its interpolation (AC6).
 *
 * Audio wiring (AC1) is covered by `TheRisingAnimator.test.ts`; the controller's
 * end-to-end undo/redo is covered by the interaction browser suite.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CompoundCommand, UndoRedoManager } from '@core-engine/UndoRedoManager';
import { SaveLoadStore } from '@core-engine/SaveLoad';
import type { TranscriptStore } from '@core-engine/transcript';

import {
  DIFFICULTY_SETTINGS,
  RISING_FINAL_YEAR,
  RISING_START_YEAR,
  THERISING_DEFAULT_DIFFICULTY,
  THERISING_DIFFICULTIES,
  createInitialState,
  resolveDifficulty,
  transition,
  type RisingState,
} from '../../src/TheRisingState';
import { ROSTER, ADVERSARIES } from '../../src/TheRisingContent';
import { chooseTestimony, meetSpirit } from '../../src/TheRisingEconomy';
import {
  ADVERSARY_VP_PER_STRENGTH,
  PAIR_COUNTER_BONUS,
  applyPlacement,
  dateRangesOverlap,
  evaluateVpOutcome,
} from '../../src/TheRisingRules';
import { advanceClock, clockBandYearsForDifficulty, completeTurn } from '../../src/TheRisingClock';
import {
  ADVERSARY_TURN_VP_PER_STRENGTH,
  beginAdversaryTurn,
  playAdversaryRound,
  respondToAdversary,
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
      memory: 5,
      insightTarget: 5,
      rowSpiritIds: [...TARGETS],
      targetSpiritIds: [...TARGETS],
    }),
    ...overrides,
  };
}

/** Advance a session through one full turn and return the intermediate states. */
function playTurn(state: RisingState, spiritId: string): {
  before: RisingState;
  placed: RisingState;
  after: RisingState;
  turn: number;
} {
  const met = meetSpirit(state, spiritId);
  const talking = transition(met.state, { type: 'begin-conversation' });
  const choice = chooseTestimony(talking.state, 0);
  const placed = applyPlacement(choice.state, spiritById(spiritId));
  const completed = completeTurn(placed.state);
  return {
    before: choice.state,
    placed: placed.state,
    after: completed.state,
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
    expect(transcript.initialState.targetSpiritIds).toEqual([...TARGETS]);

    const turn = playTurn(sessionState(), EARLIEST);
    recorder.recordSpiritMet(turn.turn, EARLIEST, 'Diarmait Mac Murchada', 1, 4);
    recorder.recordQuestionChosen(turn.turn, EARLIEST, 0, 1, 'Why did you sail?', 1);
    recorder.recordPlacementAttempted(turn.turn, EARLIEST, 0, true);
    recorder.recordInsightAwarded(turn.turn, EARLIEST, 2, 0, 2, 3, null);
    recorder.recordClockAdvanced(turn.turn, RISING_START_YEAR, turn.after.clock, 63);

    expect(transcript.events.map((event) => event.type)).toEqual([
      'spirit-met',
      'question-chosen',
      'placement-attempted',
      'insight-awarded',
      'clock-advanced',
    ]);
    expect(transcript.events[0]).toMatchObject({ spiritId: EARLIEST, memoryRemaining: 4 });
    expect(transcript.events[2]).toMatchObject({ legal: true });
  });

  it('records an illegal placement with its rejection reason', () => {
    const recorder = new TheRisingTranscriptRecorder(sessionState());
    recorder.recordPlacementAttempted(0, EARLIEST, 1, false, 'breaks chronological order');
    expect(recorder.getTranscript().events[0]).toMatchObject({
      type: 'placement-attempted',
      legal: false,
      reason: 'breaks chronological order',
    });
  });

  it('finalizes with an end timestamp and result record on a race win', () => {
    const recorder = new TheRisingTranscriptRecorder(sessionState());
    let state = sessionState();
    state = playTurn(state, EARLIEST).after;
    state = playTurn(state, MIDDLE).after;
    state = playTurn(state, LATEST).after;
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
      spiritsPlaced: 3,
      spiritsTargeted: 3,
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
    recorder.recordSpiritMet(0, EARLIEST, 'Diarmuid', 1, 4);
    recorder.recordQuestionChosen(0, EARLIEST, 0, 1, 'Why?', 1);
    recorder.recordPlacementAttempted(0, EARLIEST, 0, true);
    recorder.recordInsightAwarded(0, EARLIEST, 2, 0, 2, 3, null);
    expect(save).not.toHaveBeenCalled();

    // The completed-turn clock advance is a key milestone.
    recorder.recordClockAdvanced(0, RISING_START_YEAR, RISING_START_YEAR + 63, 63);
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
    expect(() => recorder.recordSpiritMet(0, EARLIEST, 'Diarmuid', 1, 4)).not.toThrow();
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
      insight: 9,
      clock: 1300,
      phase: 'adversary-turn',
      adversaryDeck: ['strongbow'],
      adversaryRow: ['henry-ii'],
      adversaryTimeline: ['henry-ii'],
      activeAdversaryId: 'henry-ii',
      playerVp: 5,
      adversaryVp: 3,
    });
    const payload = serializeRisingStateVersioned(state);
    expect(payload.schemaVersion).toBe(THERISING_SAVE_SCHEMA_VERSION);

    const restored = deserializeRisingStateVersioned(payload);
    expect(restored).toEqual(state);
    // The adversary schema (deck, row, timeline, active id, both VP totals and
    // the phase) survives the round-trip explicitly (AC1).
    expect(restored.adversaryDeck).toEqual(['strongbow']);
    expect(restored.adversaryRow).toEqual(['henry-ii']);
    expect(restored.adversaryTimeline).toEqual(['henry-ii']);
    expect(restored.activeAdversaryId).toBe('henry-ii');
    expect(restored.playerVp).toBe(5);
    expect(restored.adversaryVp).toBe(3);
    expect(restored.phase).toBe('adversary-turn');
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

  it('persists and restores an end-of-turn checkpoint through the store', async () => {
    const store = new SaveLoadStore({ localStoragePrefix: 'the-rising-test' });
    const state = sessionState({ turn: 3, insight: 12, clock: 1400 });

    await saveTurnCheckpoint(store, state);
    const restored = await loadTurnCheckpoint(store);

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
    const placed = sessionState({ insight: 3 });
    const after = sessionState({ turn: 1, clock: 1300 });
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
    expect(DIFFICULTY_SETTINGS.easy.maxMemory).toBeGreaterThan(DIFFICULTY_SETTINGS.normal.maxMemory);
    expect(DIFFICULTY_SETTINGS.normal.maxMemory).toBeGreaterThan(DIFFICULTY_SETTINGS.hard.maxMemory);
    expect(DIFFICULTY_SETTINGS.easy.insightTarget).toBeLessThan(DIFFICULTY_SETTINGS.normal.insightTarget);
    expect(DIFFICULTY_SETTINGS.normal.insightTarget).toBeLessThan(DIFFICULTY_SETTINGS.hard.insightTarget);
  });

  it('applies the preset to the initial state values', () => {
    const easy = createInitialState({ difficulty: 'easy' });
    const normal = createInitialState({ difficulty: 'normal' });
    const hard = createInitialState({ difficulty: 'hard' });

    expect(easy.memory).toBe(DIFFICULTY_SETTINGS.easy.maxMemory);
    expect(easy.insightTarget).toBe(DIFFICULTY_SETTINGS.easy.insightTarget);
    expect(hard.memory).toBe(DIFFICULTY_SETTINGS.hard.maxMemory);
    expect(hard.insightTarget).toBe(DIFFICULTY_SETTINGS.hard.insightTarget);
    expect(easy.difficulty).toBe('easy');
    expect(hard.difficulty).toBe('hard');
    expect(normal.difficulty).toBe('normal');
  });

  it('gives Hard a faster clock than Easy', () => {
    const easyBand = clockBandYearsForDifficulty('easy');
    const normalBand = clockBandYearsForDifficulty('normal');
    const hardBand = clockBandYearsForDifficulty('hard');
    expect(hardBand).toBeGreaterThan(normalBand);
    expect(normalBand).toBeGreaterThan(easyBand);

    // The clock advances by the difficulty band each turn.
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
    expect(values.insightTarget).toBe(DIFFICULTY_SETTINGS.hard.insightTarget);
    expect(allText).toContain(String(RISING_FINAL_YEAR));
    expect(allText).toContain(String(RISING_START_YEAR));
    expect(allText).toContain(String(values.playerVpPerStrength));
    expect(allText).toContain(String(values.pairBonus));
  });

  it('documents the adversary race (countering, victory points, decline)', () => {
    const text = buildRisingHelpSections()
      .map((section) => section.body ?? '')
      .join('\n')
      .toLowerCase();
    expect(text).toContain('correct counter');
    expect(text).toContain('victory points');
    expect(text).toContain('adversary');
    expect(text).toContain('decline');
    expect(text).toContain('tie is a player win');
  });

  it('documents the per-card counter (drag) and decline (click) affordances', () => {
    const controls = buildRisingHelpSections().find(
      (section) => section.heading === 'Controls',
    )?.body ?? '';
    expect(controls).toMatch(/drag a hand spirit onto the active adversary card/i);
    expect(controls).toMatch(/click the active adversary card to skip the response/i);
  });

  it('documents holding a spirit as the way to reach the counter (hand economy)', () => {
    const sections = buildRisingHelpSections();
    const controls = sections.find((section) => section.heading === 'Controls')?.body ?? '';
    const howToPlay = sections.find((section) => section.heading === 'How to Play')?.body ?? '';
    const testPlan = sections.find((section) => section.heading === 'Test Plan')?.body ?? '';

    // A visible Hold control is documented alongside Place/Continue.
    expect(controls).toMatch(/\[ Hold \]/);
    expect(controls).toMatch(/keep the met spirit in your hand/i);
    // The core loop explains that holding is how you answer the adversary.
    expect(howToPlay).toMatch(/hold(ing)? it in your hand/i);
    // The test plan covers the hold outcome.
    expect(testPlan).toMatch(/hold a met spirit/i);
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
    // ...and that finished games are cleared so only unfinished ones remain.
    expect(saving).toMatch(/cleared when a session ends/i);
    expect(saving).toMatch(String(RISING_FINAL_YEAR));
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

// ── F3: Adversary state and active adversary turn ───────────

describe('The Rising — active adversary turn (F3 AC2/AC3/AC4/AC5)', () => {
  const ADVERSARY = ADVERSARIES.find((card) => card.id === 'henry-ii')!;
  const COUNTER_SPIRIT = ROSTER.spirits.find((spirit) => spirit.id === ADVERSARY.counterSpiritId)!;
  const WRONG_SPIRIT = ROSTER.spirits.find(
    (spirit) =>
      spirit.id !== ADVERSARY.counterSpiritId &&
      !dateRangesOverlap(spirit.dateRange, ADVERSARY.dateRange),
  )!;

  /** A normal-difficulty session with a prepared hand and a one-card adversary deck. */
  function adversarySession(hand: readonly string[], adversaryId = ADVERSARY.id): RisingState {
    return {
      ...createInitialState({
        seed: 'f3-adversary',
        difficulty: 'normal',
        adversaryDeck: [adversaryId],
      }),
      hand: [...hand],
    };
  }

  it('drives a full round: adversary timeline grows, both VP totals move and the clock advances', () => {
    const begin = beginAdversaryTurn(adversarySession([COUNTER_SPIRIT.id]));

    expect(begin.result.legal).toBe(true);
    expect(begin.adversaryId).toBe(ADVERSARY.id);
    expect(begin.adversaryVpGained).toBe(ADVERSARY.strength * ADVERSARY_TURN_VP_PER_STRENGTH);
    expect(begin.state.phase).toBe('adversary-turn');
    expect(begin.state.adversaryTimeline).toEqual([ADVERSARY.id]);
    expect(begin.state.adversaryRow).toEqual([ADVERSARY.id]);
    // The adversary's own play already moves its VP total.
    expect(begin.state.adversaryVp).toBe(ADVERSARY.strength * ADVERSARY_TURN_VP_PER_STRENGTH);

    const response = respondToAdversary(begin.state, COUNTER_SPIRIT.id);

    expect(response.result.legal).toBe(true);
    expect(response.resolution?.kind).toBe('exact-pair');
    expect(response.playerVpAwarded).toBe(ADVERSARY.strength + PAIR_COUNTER_BONUS);
    expect(response.state.playerVp).toBe(ADVERSARY.strength + PAIR_COUNTER_BONUS);
    expect(response.state.adversaryVp).toBe(ADVERSARY.strength * ADVERSARY_TURN_VP_PER_STRENGTH);
    expect(response.state.adversaryTimeline).toEqual([ADVERSARY.id]);
    expect(response.state.hand).not.toContain(COUNTER_SPIRIT.id);
    expect(response.state.phase).toBe('idle');
    expect(response.clock?.step).toBe(clockBandYearsForDifficulty('normal'));
    expect(response.state.clock).toBe(RISING_START_YEAR + clockBandYearsForDifficulty('normal'));
  });

  it('discards a wrong play, awards the adversary VP and leaves the spirit unplayable', () => {
    const begin = beginAdversaryTurn(adversarySession([WRONG_SPIRIT.id]));
    const response = respondToAdversary(begin.state, WRONG_SPIRIT.id);

    expect(response.result.legal).toBe(true);
    expect(response.resolution?.kind).toBe('no-match');
    expect(response.playerVpAwarded).toBe(0);
    expect(response.adversaryVpAwarded).toBe(ADVERSARY.strength * ADVERSARY_VP_PER_STRENGTH);
    expect(response.state.playerVp).toBe(0);
    expect(response.state.adversaryVp).toBe(
      ADVERSARY.strength * ADVERSARY_TURN_VP_PER_STRENGTH +
        ADVERSARY.strength * ADVERSARY_VP_PER_STRENGTH,
    );
    expect(response.state.hand).not.toContain(WRONG_SPIRIT.id);
    expect(response.state.cloudedSpiritIds).toContain(WRONG_SPIRIT.id);

    // The discarded spirit cannot counter in a later round either.
    const nextRound = { ...response.state, adversaryDeck: ['strongbow'] };
    const replay = respondToAdversary(beginAdversaryTurn(nextRound).state, WRONG_SPIRIT.id);
    expect(replay.result.legal).toBe(false);
  });

  it('lets the player decline: no counter VP, the timeline still grows and the clock advances', () => {
    const round = playAdversaryRound(adversarySession([COUNTER_SPIRIT.id]), null);

    expect(round.result.legal).toBe(true);
    expect(round.response?.declined).toBe(true);
    expect(round.state.playerVp).toBe(0);
    expect(round.state.adversaryVp).toBe(ADVERSARY.strength * ADVERSARY_TURN_VP_PER_STRENGTH);
    expect(round.state.adversaryTimeline).toEqual([ADVERSARY.id]);
    expect(round.state.hand).toContain(COUNTER_SPIRIT.id);
    expect(round.state.clock).toBe(RISING_START_YEAR + clockBandYearsForDifficulty('normal'));
  });

  it('rejects a counter the player does not hold without mutating the round', () => {
    const begin = beginAdversaryTurn(adversarySession([]));
    const response = respondToAdversary(begin.state, COUNTER_SPIRIT.id);

    expect(response.result.legal).toBe(false);
    expect(response.state).toBe(begin.state);
    // The adversary play still stands; only the response was rejected.
    expect(begin.state.adversaryTimeline).toEqual([ADVERSARY.id]);
    expect(begin.state.phase).toBe('adversary-turn');
  });

  it('produces the same round sequence for the same seed (AC3)', () => {
    const runSequence = (seed: string) => {
      let state = createInitialState({ seed, difficulty: 'normal' });
      const sequence: string[] = [];
      const totals: Array<[number, number]> = [];
      while (state.adversaryDeck.length > 0 && state.clock < RISING_FINAL_YEAR) {
        const begin = beginAdversaryTurn(state);
        if (!begin.result.legal) break;
        sequence.push(begin.adversaryId ?? '');
        state = respondToAdversary(begin.state, null).state;
        totals.push([state.playerVp, state.adversaryVp]);
      }
      return { sequence, totals, state };
    };

    const first = runSequence('deterministic-seed');
    const second = runSequence('deterministic-seed');

    expect(first.sequence.length).toBeGreaterThan(0);
    expect(first.sequence.length).toBeLessThanOrEqual(ADVERSARIES.length);
    expect(first.sequence).toEqual(second.sequence);
    expect(first.totals).toEqual(second.totals);
    expect(first.state).toEqual(second.state);
    // A different seed shuffles a different adversary order.
    expect(runSequence('a-different-seed').sequence).not.toEqual(first.sequence);
  });
});

// ── F5: Adversary transcript events ─────────────────────────

describe('The Rising — adversary transcript events (F5 AC3)', () => {
  const ADVERSARY = ADVERSARIES.find((card) => card.id === 'henry-ii')!;
  const COUNTER_SPIRIT = ROSTER.spirits.find((spirit) => spirit.id === ADVERSARY.counterSpiritId)!;
  const WRONG_SPIRIT = ROSTER.spirits.find(
    (spirit) =>
      spirit.id !== ADVERSARY.counterSpiritId &&
      !dateRangesOverlap(spirit.dateRange, ADVERSARY.dateRange),
  )!;

  /** A normal-difficulty session with a prepared hand and a one-card adversary deck. */
  function adversarySession(hand: readonly string[]): RisingState {
    return {
      ...createInitialState({
        seed: 'f5-transcript',
        difficulty: 'normal',
        adversaryDeck: [ADVERSARY.id],
      }),
      hand: [...hand],
    };
  }

  it('bumps the transcript version and captures the adversary snapshot', () => {
    const state = createInitialState({ seed: 'f5-snapshot', adversaryDeck: ['henry-ii'] });
    const recorder = new TheRisingTranscriptRecorder(state);

    expect(THERISING_TRANSCRIPT_VERSION).toBe(3);
    expect(recorder.getTranscript().version).toBe(3);
    expect(recorder.getTranscript().initialState).toMatchObject({
      adversaryDeck: ['henry-ii'],
      adversaryRow: [],
      adversaryTimeline: [],
      activeAdversaryId: null,
      playerVp: 0,
      adversaryVp: 0,
    });
  });

  it('records the adversary play, the counter and both VP awards', () => {
    const state = adversarySession([COUNTER_SPIRIT.id]);
    const recorder = new TheRisingTranscriptRecorder(state);

    const begin = beginAdversaryTurn(state);
    recorder.recordAdversaryPlayed(
      state.turn,
      ADVERSARY.id,
      ADVERSARY.name,
      ADVERSARY.strength,
      begin.adversaryVpGained,
      begin.state.adversaryVp,
      begin.state.adversaryTimeline.length,
      begin.state.clock,
    );
    recorder.recordVpAwarded(
      state.turn,
      'adversary',
      begin.adversaryVpGained,
      begin.state.playerVp,
      begin.state.adversaryVp,
      'adversary-play',
      begin.state.clock,
    );

    const response = respondToAdversary(begin.state, COUNTER_SPIRIT.id);
    recorder.recordCounter(
      state.turn,
      COUNTER_SPIRIT.id,
      COUNTER_SPIRIT.name,
      ADVERSARY.id,
      response.resolution!.kind as 'exact-pair' | 'overlap',
      ADVERSARY.strength,
      response.resolution!.pairBonus,
      response.playerVpAwarded,
      response.state.playerVp,
      response.state.clock,
    );
    recorder.recordVpAwarded(
      state.turn,
      'player',
      response.playerVpAwarded,
      response.state.playerVp,
      response.state.adversaryVp,
      'counter',
      response.state.clock,
    );

    const events = recorder.getTranscript().events;
    expect(events.map((event) => event.type)).toEqual([
      'adversary-played',
      'vp-awarded',
      'counter',
      'vp-awarded',
    ]);
    expect(events[0]).toMatchObject({
      type: 'adversary-played',
      adversaryId: ADVERSARY.id,
      adversaryName: ADVERSARY.name,
      strength: ADVERSARY.strength,
      adversaryVpGained: ADVERSARY.strength * ADVERSARY_TURN_VP_PER_STRENGTH,
      adversaryVpTotal: ADVERSARY.strength * ADVERSARY_TURN_VP_PER_STRENGTH,
      adversaryTimelineSize: 1,
    });
    expect(events[1]).toMatchObject({
      type: 'vp-awarded',
      side: 'adversary',
      source: 'adversary-play',
      amount: ADVERSARY.strength * ADVERSARY_TURN_VP_PER_STRENGTH,
    });
    expect(events[2]).toMatchObject({
      type: 'counter',
      spiritId: COUNTER_SPIRIT.id,
      matchKind: 'exact-pair',
      playerVpAwarded: ADVERSARY.strength + PAIR_COUNTER_BONUS,
    });
    expect(events[3]).toMatchObject({
      type: 'vp-awarded',
      side: 'player',
      source: 'counter',
      amount: ADVERSARY.strength + PAIR_COUNTER_BONUS,
    });
  });

  it('records a wrong play, the discard and the adversary VP award', () => {
    const state = adversarySession([WRONG_SPIRIT.id]);
    const recorder = new TheRisingTranscriptRecorder(state);
    const begin = beginAdversaryTurn(state);
    const response = respondToAdversary(begin.state, WRONG_SPIRIT.id);
    expect(response.resolution?.kind).toBe('no-match');

    recorder.recordWrongPlay(
      state.turn,
      WRONG_SPIRIT.id,
      WRONG_SPIRIT.name,
      ADVERSARY.id,
      ADVERSARY.strength,
      response.adversaryVpAwarded,
      response.state.adversaryVp,
      response.state.clock,
    );
    recorder.recordVpAwarded(
      state.turn,
      'adversary',
      response.adversaryVpAwarded,
      response.state.playerVp,
      response.state.adversaryVp,
      'wrong-play',
      response.state.clock,
    );

    const events = recorder.getTranscript().events;
    expect(events[0]).toMatchObject({
      type: 'wrong-play',
      spiritId: WRONG_SPIRIT.id,
      adversaryId: ADVERSARY.id,
      discardedToClouded: true,
      adversaryVpAwarded: ADVERSARY.strength * ADVERSARY_VP_PER_STRENGTH,
    });
    expect(events[1]).toMatchObject({
      type: 'vp-awarded',
      side: 'adversary',
      source: 'wrong-play',
      amount: ADVERSARY.strength * ADVERSARY_VP_PER_STRENGTH,
    });
  });

  it('records the victory-point race result when finalizing', () => {
    const state: RisingState = {
      ...createInitialState({ seed: 'f5-result' }),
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

// ── F1: Autosave and resume acceptance specs (RISE-0MV5QQZDD00112QN) ─────────
//
// The autosave specs pinned by F2 (RISE-0MV5QR3B8000GCLT), the resume specs
// pinned by F3 (RISE-0MV5QR3G4001C4D3) and the clear spec pinned by F4
// (RISE-0MV5QR3RS003NDE1) now assert shipped behaviour and are plain `it`.
//
// The specs assert observable behaviour only: what lands on the single
// `THERISING_RUN_SLOT` (`turn-start`) slot, which overlay the resume decision
// offers, and whether a rejected save propagates. They are the executable
// definition of done for the scene-wiring specs in the interaction browser
// suite.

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
   * AC3 — a unit helper that injects a controllable save/load/clear spy.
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
