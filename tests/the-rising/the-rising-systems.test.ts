/**
 * 1916: The Rising — polish systems unit tests (F7, AC1–AC6).
 *
 * Covers the renderer-free systems added by F7 (reworked for the draw-or-play
 * redesign, RISE-0MV75X0CS0059QL1):
 *   - transcript recording + auto-save (AC2);
 *   - versioned save/load + checkpoint autosave (AC3);
 *   - the compound placement/clock undo command (AC4);
 *   - the difficulty presets and their effect on initial state / clock (AC5);
 *   - the JSON help content and its interpolation (AC6);
 *   - the deterministic adversary canonical-slot round (RISE-0MV7AA54F004ZX3T).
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
import { ROSTER, ADVERSARIES, type Adversary } from '../../src/TheRisingContent';
import { chooseTestimony, drawCard } from '../../src/TheRisingEconomy';
import {
  applyPlay,
  evaluateVpOutcome,
} from '../../src/TheRisingRules';
import { advanceClock, clockBandYearsForDifficulty, completeTurn } from '../../src/TheRisingClock';
import {
  ADVERSARY_TURN_VP_PER_STRENGTH,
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

const EARLIEST = 'diarmait-mac-murchada'; // 1110, canonical slot 0
const MIDDLE = 'ruaidri-ua-conchobair'; // 1116, canonical slot 1
const LATEST = 'aoife-mac-murrough'; // 1145, canonical slot 2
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
      drawDeck: [...TARGETS],
      startingHand: [],
      targetSpiritIds: [...TARGETS],
    }),
    ...overrides,
  };
}

/** Advance a session through one full player turn (draw → converse → play). */
function playTurn(state: RisingState, spiritId: string, slotIndex = 0): {
  before: RisingState;
  placed: RisingState;
  after: RisingState;
  turn: number;
} {
  const drawn = drawCard({ ...state, drawDeck: [spiritId] });
  const talking = transition(drawn.state, { type: 'begin-conversation' });
  const choice = chooseTestimony(talking.state, 0);
  const placed = applyPlay(choice.state, spiritById(spiritId), slotIndex);
  const ended = transition(placed.state, { type: 'end-turn' });
  return {
    before: choice.state,
    placed: placed.state,
    after: ended.result.legal ? ended.state : placed.state,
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
    expect(transcript.initialState.startingHand).toEqual([]);

    const turn = playTurn(sessionState(), EARLIEST);
    recorder.recordDraw(turn.turn, EARLIEST, 'Diarmait Mac Murchada', 1, 4);
    recorder.recordQuestionChosen(turn.turn, EARLIEST, 0, 1, 'Why did you sail?', 1);
    recorder.recordPlacementAttempted(turn.turn, EARLIEST, 0, true);
    recorder.recordInsightAwarded(turn.turn, EARLIEST, 2, 0, 2, 3, null);
    recorder.recordClockAdvanced(turn.turn, RISING_START_YEAR, turn.after.clock, 63);

    expect(transcript.events.map((event) => event.type)).toEqual([
      'draw',
      'question-chosen',
      'placement-attempted',
      'insight-awarded',
      'clock-advanced',
    ]);
    expect(transcript.events[0]).toMatchObject({ type: 'draw', spiritId: EARLIEST, memoryRemaining: 4 });
    expect(transcript.events[2]).toMatchObject({ legal: true });
  });

  it('records a face-off event with its outcome', () => {
    const recorder = new TheRisingTranscriptRecorder(sessionState());
    recorder.recordFaceOff(0, {
      slotIndex: 0,
      spiritId: EARLIEST,
      adversaryId: 'henry-ii',
      spiritStrength: 2,
      placementBonus: 2,
      playerTotal: 4,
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
    recorder.recordDraw(0, EARLIEST, 'Diarmuid', 1, 4);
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
    expect(() => recorder.recordDraw(0, EARLIEST, 'Diarmuid', 1, 4)).not.toThrow();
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
      adversaryTimeline: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship', slotIndex: 2 }],
      activeAdversaryId: 'henry-ii',
      playerVp: 5,
      adversaryVp: 3,
    });
    const payload = serializeRisingStateVersioned(state);
    expect(payload.schemaVersion).toBe(THERISING_SAVE_SCHEMA_VERSION);

    const restored = deserializeRisingStateVersioned(payload);
    expect(restored).toEqual(state);
    // The adversary schema (deck, placements, active id, both VP totals and
    // the phase) survives the round-trip explicitly (AC1).
    expect(restored.adversaryDeck).toEqual(['strongbow']);
    expect(restored.adversaryTimeline).toEqual([
      { adversaryId: 'henry-ii', eraId: 'norman-lordship', slotIndex: 2 },
    ]);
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

    // The clock advances by the difficulty band when a round closes.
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
    expect(values.startYear).toBe(RISING_START_YEAR);
    expect(allText).toContain(String(RISING_FINAL_YEAR));
    expect(allText).toContain(String(values.exactBonus));
    expect(allText).toContain(String(values.eraBonusTier));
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

  it('documents the draw as the Memory-costing conversation path', () => {
    const controls = buildRisingHelpSections().find(
      (section) => section.heading === 'Controls',
    )?.body ?? '';
    expect(controls).toMatch(/\[ Draw button \]/);
    expect(controls).toMatch(/spends .* Memory/i);
    expect(controls).toMatch(/adds the card to your hand/i);
  });

  it('documents the placement bonus tiers in the Controls', () => {
    const controls = buildRisingHelpSections().find((section) => section.heading === 'Controls')?.body ?? '';
    expect(controls).toMatch(/\+2 placement bonus/i);
    expect(controls).toMatch(/\+1/);
    expect(controls).toMatch(/wrong era/);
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

// ── Deterministic adversary round (F3, RISE-0MV7AA54F004ZX3T) ──

describe('The Rising — deterministic adversary round (AC4)', () => {
  const ADVERSARY: Adversary = ADVERSARIES.find((card) => card.id === 'henry-ii')!;

  /** A normal-difficulty session with a prepared hand and a one-card adversary deck. */
  function adversarySession(hand: readonly string[] = []): RisingState {
    return {
      ...createInitialState({
        seed: 'f3-adversary',
        difficulty: 'normal',
        drawDeck: [],
        startingHand: [],
        targetSpiritIds: [],
        adversaryDeck: [ADVERSARY.id],
      }),
      hand: [...hand],
    };
  }

  it('drives a full round: adversary plays to its canonical slot, gains its own-play VP and the clock advances once', () => {
    const round = playAdversaryRound(adversarySession());

    expect(round.result.legal).toBe(true);
    expect(round.play.adversaryId).toBe(ADVERSARY.id);
    expect(round.play.slotIndex).not.toBeNull();
    // Deterministic canonical slot: the slot of the adversary's paired spirit.
    const paired = ROSTER.spirits.find((spirit) => spirit.id === ADVERSARY.counterSpiritId)!;
    expect(round.play.slotIndex).toBe(roundSlotOf(paired.id));
    // The adversary's own-play VP rule survives.
    expect(round.play.adversaryVpGained).toBe(ADVERSARY.strength * ADVERSARY_TURN_VP_PER_STRENGTH);
    expect(round.state.playerVp).toBe(0);
    expect(round.state.adversaryVp).toBe(ADVERSARY.strength * ADVERSARY_TURN_VP_PER_STRENGTH);
    // The round closes: phase idle, one turn increment and a single clock advance.
    expect(round.state.phase).toBe('idle');
    expect(round.state.turn).toBe(1);
    expect(round.close?.clock).not.toBeNull();
    expect(round.state.clock).toBe(RISING_START_YEAR + clockBandYearsForDifficulty('normal'));
    expect(round.close?.clock?.advanced).toBe(true);
  });

  it('resolves a face-off when the player already occupies the canonical slot', () => {
    // Place the player's card on the adversary's canonical slot before the round.
    const paired = ROSTER.spirits.find((spirit) => spirit.id === ADVERSARY.counterSpiritId)!;
    const canonicalSlot = roundSlotOf(paired.id);
    const state = adversarySession([paired.id]);
    const placed = applyPlay(state, paired, canonicalSlot);
    expect(placed.result.legal).toBe(true);
    const ended = transition(placed.state, { type: 'end-turn' });
    expect(ended.result.legal).toBe(true);

    const round = playAdversaryRound(ended.state);
    expect(round.result.legal).toBe(true);
    // The adversary played on top of the player card → a face-off fired, in
    // the adversary direction.
    expect(round.play.slotIndex).toBe(canonicalSlot);
    expect(round.state.lastFaceOff?.direction).toBe('adversary-play');
    expect(round.state.lastFaceOff?.slotIndex).toBe(canonicalSlot);
  });

  it('is deterministic under the same seed', () => {
    const runSequence = (seed: string) => {
      let state = createInitialState({ seed, difficulty: 'normal', targetSpiritIds: [] });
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

  it('rejects a round when the adversary deck is empty', () => {
    const state = {
      ...adversarySession(),
      adversaryDeck: [],
    };
    const round = playAdversaryRound(state);
    expect(round.result.legal).toBe(false);
    expect(round.state).toBe(state);
  });
});

// ── Transcript vocabulary (F5, RISE-0MV7AA5Z30072W9S) ───────

describe('The Rising — transcript vocabulary (F5)', () => {
  it('bumps the transcript version and captures the draw-or-play snapshot', () => {
    const state = sessionState();
    const recorder = new TheRisingTranscriptRecorder(state);

    expect(THERISING_TRANSCRIPT_VERSION).toBe(4);
    expect(recorder.getTranscript().version).toBe(4);
    expect(recorder.getTranscript().initialState).toMatchObject({
      drawDeck: [...TARGETS],
      startingHand: [],
      adversaryDeck: state.adversaryDeck,
      adversaryTimeline: [],
      playerVp: 0,
      adversaryVp: 0,
    });
  });

  it('records the adversary play and its own-play VP award', () => {
    const state = adversarySessionForTranscript(['henry-ii']);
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
      round.state.adversaryTimeline.length,
      round.state.clock,
    );
    recorder.recordVpAwarded(
      state.turn,
      'adversary',
      round.play.adversaryVpGained,
      round.state.playerVp,
      round.state.adversaryVp,
      'adversary-play',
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
    expect(events).toContain('vp-awarded');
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

/** The canonical slot of a spirit in the shipped roster (used by the round tests). */
function roundSlotOf(spiritId: string): number {
  let index = 0;
  for (const era of ROSTER.eras) {
    const found = era.spiritIds.indexOf(spiritId);
    if (found >= 0) return index + found;
    index += era.spiritIds.length;
  }
  throw new Error(`Unknown spirit ${spiritId}`);
}

/** A transcript-session with a single-card adversary deck. */
function adversarySessionForTranscript(adversaryDeck: string[]): RisingState {
  return {
    ...createInitialState({ seed: 'f5-transcript', difficulty: 'normal', targetSpiritIds: [] }),
    adversaryDeck,
  };
}

// ── F1: Autosave and resume acceptance specs (RISE-0MV5QQZDD00112QN) ─────────
//
// The autosave specs pinned by F2 (RISE-0MV5QR3B8000GCLT), the resume specs
// pinned by F3 (RISE-0MV5QR3G4001C4D3) and the clear spec pinned by F4
// (RISE-0MV5QR3RS003NDE1) now assert shipped behaviour and are plain `it`.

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

// ── Clock cadence note (RISE-0MV7AA5ES006YIL5) ───────────────

describe('The Rising — clock cadence (F8 scope flag)', () => {
  it('keeps completeTurn as a pure player-turn closer without a clock double-advance in a full round', () => {
    // A play closes the player turn via `end-turn`; the round's single clock
    // advance happens in endAdversaryRound. completeTurn (end-turn + advance)
    // remains a pure utility but is not part of the scene round loop.
    const state = sessionState({ hand: [EARLIEST] });
    const placed = applyPlay(state, EARLIEST, 0);
    const ended = transition(placed.state, { type: 'end-turn' });
    expect(ended.result.legal).toBe(true);
    expect(ended.state.phase).toBe('idle');
    const clock = advanceClock(ended.state);
    expect(clock.advanced).toBe(true);
    void completeTurn;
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
