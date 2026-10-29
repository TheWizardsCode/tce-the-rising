/**
 * 1916: The Rising — polish systems unit tests (F7, AC1–AC6, confirmed loop).
 *
 * Covers the renderer-free systems reworked for the confirmed core loop
 * (RISE-0MV75X0CS0059QL1):
 *   - transcript recording + auto-save (AC2);
 *   - versioned save/load + checkpoint autosave (AC3);
 *   - the compound placement/clock undo command (AC4);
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
  BOARD_SLOT_COUNT,
  createInitialState,
  isRisingState,
  stackDepth,
  stackMembers,
  topOfStack,
  transition,
  type RisingState,
} from '../../src/TheRisingState';
import { ROSTER, ADVERSARIES, ADULT_AGE_MIN, ADULT_AGE_MAX, type Adversary } from '../../src/TheRisingContent';
import { drawCard } from '../../src/TheRisingEconomy';
import {
  DEFAULT_CLOCK_BAND_YEARS,
  advanceClock,
  advanceClockToLatestWinning,
  completeTurn,
  isConfirmedGameOver,
  sweepBoardByClock,
} from '../../src/TheRisingClock';
import {
  FACE_OFF_VP_PER_STRENGTH,
  applyPlay,
  evaluateVpOutcome,
  loopBoardToStateBoard,
  resolveBoardFaceOffs,
  stateBoardToLoopBoard,
  type BoardFaceOffResolution,
} from '../../src/TheRisingRules';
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
  DiscardSpiritCommand,
  PlaceSpiritCommand,
  ResolveBoardCommand,
} from '../../src/scenes/TheRisingCommands';
import { THERISING_SFX_KEYS } from '../../src/scenes/TheRisingConstants';
import {
  THERISING_HELP_HEADINGS,
  buildRisingHelpSections,
  defaultRisingHelpValues,
  interpolateHelpText,
} from '../../src/TheRisingHelpContent';
import {
  runHeadlessMatch,
  sweepSeeds,
} from './risingMatchHarness';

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
    expect(transcript.initialState.playerHand).toEqual([]);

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
    // Chronological row (AC6/RISE-0MVLJDUTM006NQIL): EARLIEST (d. 1171),
    // LATEST (d. 1188), MIDDLE (d. 1198) left → right.
    state = playTurn(state, EARLIEST, 0).after;
    state = playTurn(state, LATEST, 1).after;
    state = playTurn(state, MIDDLE, 2).after;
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

  it('normalises a legacy single-placement save to one-card stacks (stacking epic, RISE-0MVSRU8Y3001CZGD)', () => {
    // A v4 payload written before stacking carries the object form per side;
    // the loader accepts it and normalises each placement into a one-card
    // stack, so a resumed run behaves exactly like one that never stacked.
    const base = sessionState();
    const legacyWire = JSON.stringify({
      ...base,
      board: base.board.map((_slot, index) => ({
        // The **legacy** object form (a single placement per side, or `null`) —
        // the shape a v4 save written before stacking carries on the wire.
        player:
          index === 0
            ? { spiritId: EARLIEST, eraId: 'norman-lordship', year: 1110 }
            : null,
        adversary:
          index === 2
            ? { adversaryId: 'henry-ii', eraId: 'norman-lordship' }
            : null,
      })),
    });
    const restored = deserializeRisingStateVersioned({
      schemaVersion: THERISING_SAVE_SCHEMA_VERSION,
      data: legacyWire,
    });
    expect(stackDepth(restored.board, 0, 'player')).toBe(1);
    expect(stackDepth(restored.board, 0, 'adversary')).toBe(0);
    expect(stackDepth(restored.board, 2, 'adversary')).toBe(1);
    expect(stackMembers(restored.board, 0, 'player')[0]).toEqual({
      spiritId: EARLIEST,
      eraId: 'norman-lordship',
      year: 1110,
    });

    // The normalised state re-serialises in the new array form and round-trips.
    const resaved = serializeRisingStateVersioned(restored);
    expect(deserializeRisingStateVersioned(resaved)).toEqual(restored);
  });

  it('round-trips a multi-member stack through the versioned save in order (stacking epic, RISE-0MVSRU8Y3001CZGD)', () => {
    const base = sessionState();
    const stacked: RisingState = {
      ...base,
      board: base.board.map((slot, index) =>
        index === 0
          ? {
              ...slot,
              player: [
                { spiritId: EARLIEST, eraId: 'norman-lordship', year: 1110 },
                { spiritId: LATEST, eraId: 'norman-lordship', year: 1145 },
              ],
            }
          : slot,
      ),
    };
    const payload = serializeRisingStateVersioned(stacked);
    // New saves write the array form.
    const parsed = JSON.parse(payload.data) as { board: Array<{ player: unknown }> };
    expect(Array.isArray(parsed.board[0].player)).toBe(true);
    const restored = deserializeRisingStateVersioned(payload);
    expect(restored).toEqual(stacked);
    expect(
      stackMembers(restored.board, 0, 'player').map((member) =>
        'spiritId' in member ? member.spiritId : '',
      ),
    ).toEqual([EARLIEST, LATEST]);
  });

  it('rejects a malformed mixed-shape stack entry instead of loading it', () => {
    const base = sessionState();
    const malformedWire = JSON.stringify({
      ...base,
      board: base.board.map((slot, index) => ({
        ...slot,
        player: index === 0 ? [
          { spiritId: EARLIEST, eraId: 'norman-lordship', year: 1110 },
          null,
        ] : [],
        adversary: [],
      })),
    });
    expect(() =>
      deserializeRisingStateVersioned({
        schemaVersion: THERISING_SAVE_SCHEMA_VERSION,
        data: malformedWire,
      }),
    ).toThrow(/Invalid Rising state/);
  });

  it('persists a progressiveFaceOff resolution and timeline shift with no schema change', () => {
    // The immediate-resolution events (`resolve-slot` / `shift-timeline`, see
    // RISE-0MVM8CQ6B002KMAZ) add no persisted field — their state shape is the
    // existing v4 shape — so the schema version stays 4 and a clean break is
    // NOT due (the item records that decision with its reasoning).
    expect(THERISING_SAVE_SCHEMA_VERSION).toBe(4);
    const contested: RisingState = {
      ...sessionState({ phase: 'place' }),
      board: sessionState().board.map((slot, index) =>
        index === 0
          ? {
              player: [{ spiritId: EARLIEST, eraId: 'norman-lordship', year: 1110 }],
              adversary: [{ adversaryId: 'strongbow', eraId: 'norman-lordship' }],
            }
          : slot,
      ),
    };
    const resolved = transition(contested, {
      type: 'resolve-slot',
      direction: 'player-play',
      resolution: {
        slotIndex: 0,
        playerId: EARLIEST,
        adversaryId: 'strongbow',
        playerStrength: 2,
        playerBonus: 0,
        playerSupport: { helpers: [], helperIds: [], totalStrength: 0, bonus: 0 },
        adversarySupport: { helpers: [], helperIds: [], totalStrength: 0, bonus: 0 },
        playerTotal: 2,
        adversaryTotal: 2,
        winner: 'player',
        loserCardId: 'strongbow',
        playerVp: 2,
        adversaryVp: 0,
        bothCardVp: true,
        removedCardIds: [EARLIEST, 'strongbow'],
        shifted: true,
      },
    });
    expect(resolved.result.legal).toBe(true);
    const shifted = transition(resolved.state, { type: 'shift-timeline' });
    expect(shifted.result.legal).toBe(true);
    expect(shifted.state.playerVp).toBe(2);

    const payload = serializeRisingStateVersioned(shifted.state);
    expect(payload.schemaVersion).toBe(THERISING_SAVE_SCHEMA_VERSION);
    const restored = deserializeRisingStateVersioned(payload);
    expect(restored).toEqual(shifted.state);
    expect(restored.board[0]).toEqual({ player: [], adversary: [] });
    expect(restored.lastFaceOff).toEqual(shifted.state.lastFaceOff);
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

// ── AC5: Difficulty presets (removed) ────────────────────────

describe('The Rising — difficulty presets removed (AC5)', () => {
  it('drops the difficulty field from the initial state', () => {
    const state = createInitialState();
    expect('difficulty' in state).toBe(false);
  });

  it('rejects a payload still carrying the dropped difficulty field', () => {
    const withDifficulty = { ...createInitialState(), difficulty: 'normal' } as unknown;
    expect(isRisingState(withDifficulty)).toBe(false);
  });

  it('uses the single fixed clock band for every session', () => {
    // Every session shares the fixed band: clocks advance identically for all
    // players (the difficulty-derived band is removed).
    const state = createInitialState();
    const advanced = advanceClock(state);
    expect(advanced.step).toBe(DEFAULT_CLOCK_BAND_YEARS);
    expect(advanced.newYear).toBe(RISING_START_YEAR + DEFAULT_CLOCK_BAND_YEARS);
    // The clock clamps at the final year.
    const nearEnd = createInitialState({ clock: RISING_FINAL_YEAR - 1 });
    expect(advanceClock(nearEnd).newYear).toBe(RISING_FINAL_YEAR);
  });
});

// ── AC6: Help content ───────────────────────────────────────

describe('The Rising — help content (AC6)', () => {
  it('exposes the Gym-pattern sections plus the game-specific rules', () => {
    expect(THERISING_HELP_HEADINGS).toEqual([
      'How to Play',
      'Supporting Actors',
      'Progression Mechanics',
      'Saving and Resuming',
      'Features',
      'Controls',
      'Win / Loss Conditions',
      'Usage Example',
      'Test Plan',
    ]);
  });

  it('interpolates the live values with no placeholders left', () => {
    const values = defaultRisingHelpValues();
    const sections = buildRisingHelpSections(values);
    const allText = sections.map((section) => section.body ?? '').join('\n');

    expect(allText).not.toMatch(/\{\{\w+\}\}/);
    expect(values.startYear).toBe(RISING_START_YEAR);
    expect(values.finalYear).toBe(RISING_FINAL_YEAR);
    expect(allText).toContain(String(RISING_FINAL_YEAR));
    expect(allText.toLowerCase()).toContain('free'); // the free-draw copy
    expect(values.faceOffVpPerStrength).toBe(FACE_OFF_VP_PER_STRENGTH);
  });

  it('documents the side-full end-of-round rule, the placement-only grace turn and the unopposed auto-win (RISE-0MVCG55LR0095AJJ, AC9)', () => {
    const text = buildRisingHelpSections()
      .map((section) => section.body ?? '')
      .join('\n')
      .toLowerCase();
    // The side-full trigger: one side filling all five slots ends the round.
    expect(text).toMatch(/fills? all five|all five of its (board )?slots/);
    // The placement-only grace turn: the opponent's final placement, drawing rejected.
    expect(text).toMatch(/grace turn|placement-only/);
    expect(text).toMatch(/drawing is not allowed|draw.*rejected/);
    // The unopposed auto-win: the winning card scores its own strength in VP.
    expect(text).toMatch(/auto.?win|unopposed/);
    expect(text).toMatch(/own strength/);
  });

  it('documents the +1 chronological bonus and the death-date clock', () => {
    const text = buildRisingHelpSections()
      .map((section) => section.body ?? '')
      .join('\n');
    expect(text).toMatch(/\+1 chronological bonus/i);
    expect(text).toMatch(/death date/i);
    expect(text).toMatch(/most victory points/i);
    expect(text).toMatch(/shared board|five board slots|five-slot board/i);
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
    expect(controls).toMatch(/shared board|board slot/i);
  });

  it('documents ordered placement, the discard escape and the grace-turn discard (RISE-0MVLJE04R001BR4G)', () => {
    const text = buildRisingHelpSections()
      .map((section) => section.body ?? '')
      .join('\n');
    const lower = text.toLowerCase();

    // Placement follows the contested-vs-empty split
    // (RISE-0MVPAAGM3008OJAB): an **empty** slot is opened on the shared
    // timeline (non-decreasing, either side's cards constraining it, gaps and
    // equal years legal), while a slot the other side already holds is a
    // **face-off** gated by the contemporary rule alone.
    expect(lower).toMatch(/non-decreasing order left to right/);
    expect(lower).toMatch(/shared timeline/);
    expect(lower).not.toMatch(/adversary's row never constrains/);
    expect(lower).toMatch(/empty slot/);
    expect(lower).toMatch(/equal death years/);
    expect(lower).toMatch(/face-off/);
    expect(lower).toMatch(/contemporary rule alone/);
    // The highlight behaviour: an illegal slot is not offered and is rejected.
    expect(lower).toMatch(/not highlighted/);
    expect(lower).toMatch(/rejected with the reason/);
    // No stale free-placement claim anywhere in the copy.
    expect(lower).not.toMatch(/placement is free/);
    expect(lower).not.toMatch(/free placement/);

    // Discard: consumes the turn, face-up pile, never reshuffled, draw next turn.
    expect(lower).toMatch(/discard pile/);
    expect(lower).toMatch(/consumes your turn/);
    expect(lower).toMatch(/face-up/);
    expect(lower).toMatch(/never reshuffled/);
    expect(lower).toMatch(/next turn can draw/);

    // Grace turn: drawing rejected, action is a placement or a discard, and a
    // grace discard ends the round.
    expect(lower).toMatch(/grace turn/);
    expect(lower).toMatch(/drawing is not allowed/);
    expect(lower).toMatch(/grace discard ends the round/);
  });

  it('documents the contemporary-only contest rule in every rules section (RISE-0MVLKANYR001KJF8 AC2)', () => {
    const sections = buildRisingHelpSections();
    const bodies = new Map(sections.map((section) => [section.heading, section.body ?? '']));

    const rulesSections = [
      'How to Play',
      'Features',
      'Controls',
      'Win / Loss Conditions',
      'Usage Example',
      'Test Plan',
    ];

    for (const heading of rulesSections) {
      const body = bodies.get(heading);
      expect(body, `${heading} must exist`).toBeDefined();
      const lower = body!.toLowerCase();
      // Every rules section states the contemporary-only rule...
      expect(lower, `${heading} must state contemporaries`).toMatch(/contemporar/);
      // ...with the live adult-window bounds (interpolated, never hard-coded)...
      expect(lower, `${heading} adult-window lower bound`).toMatch(/birth \+ 18/);
      expect(lower, `${heading} adult-window upper bound`).toMatch(
        /min\(birth \+ 70, death\)|birth year plus 70/,
      );
      // ...and that a shared boundary year counts as an overlap.
      expect(lower, `${heading} boundary years`).toMatch(/boundary year/);
      // ...and that the adversary only contests a winnable contemporary slot.
      expect(lower, `${heading} adversary never met`).toMatch(
        /could never have met|only contests a slot it can win/,
      );
    }
  });

  it('interpolates the adult-age bounds from the live content constants', () => {
    const values = defaultRisingHelpValues();
    expect(values.adultAgeMin).toBe(ADULT_AGE_MIN);
    expect(values.adultAgeMax).toBe(ADULT_AGE_MAX);
    expect({ min: ADULT_AGE_MIN, max: ADULT_AGE_MAX }).toEqual({ min: 18, max: 70 });

    const allText = buildRisingHelpSections()
      .map((section) => section.body ?? '')
      .join('\n');
    expect(allText).toContain('birth + 18');
    expect(allText).toContain('min(birth + 70, death)');
    expect(allText).not.toMatch(/\{\{adultAge\w+\}\}/);
  });

  it('documents the adversary contest ladder and the player freedom', () => {
    const text = buildRisingHelpSections()
      .map((section) => section.body ?? '')
      .join('\n')
      .toLowerCase();

    // A winnable contemporary slot outranks an empty slot, which outranks a
    // losing contemporary slot (RISE-0MVLKAMKJ0014Y8R).
    expect(text).toMatch(/would win against a contemporary/);
    expect(text).toMatch(/empty \(uncontested\) slot/);
    expect(text).toMatch(/would lose against a contemporary/);
    // The player is not bound by the win-first rule, only by coexistence.
    expect(text).toMatch(/yours to contest, whether you would win it or lose it/);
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
    expect(interpolateHelpText('Value {{finalYear}} and {{unknown}}', { finalYear: 7 })).toBe(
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
        drawDeck: [],
        startingHand: [],
        adversaryDeck: [ADVERSARY.id],
      }),
      hand: [...hand],
    };
  }

  it('drives a full turn: adversary places from hand; face-offs and the clock stay at board resolution', () => {
    const round = playAdversaryRound(adversarySession());

    expect(round.result.legal).toBe(true);
    expect(round.play.adversaryId).toBe(ADVERSARY.id);
    expect(round.play.slotIndex).toBe(0);
    // The own-play VP rule is retired; adversary VP comes only from won slots.
    expect(round.play.adversaryVpGained).toBe(0);
    expect(round.state.adversaryVp).toBe(0);
    // The adversary card sits on the shared board.
    expect(topOfStack(round.state.board, 0, 'adversary')?.adversaryId).toBe(ADVERSARY.id);
    // The turn opened once, but no face-off fired and the clock never moves
    // here — both belong to the end-of-board resolution (confirmed loop).
    expect(round.state.turn).toBe(1);
    expect(round.play.faceOff).toBeNull();
    expect(round.close).toBeNull();
    expect(round.state.clock).toBe(RISING_START_YEAR);
  });

  it('plays to the next free slot when the lowest is occupied', () => {
    const occupied: RisingState = {
      ...adversarySession(),
      board: adversarySession().board.map((slot, index) =>
        index === 0 ? { ...slot, adversary: [{ adversaryId: 'strongbow', eraId: 'era' }] } : slot,
      ),
    };
    const round = playAdversaryRound(occupied);
    expect(round.result.legal).toBe(true);
    expect(round.play.slotIndex).toBe(1);
  });

  it('is deterministic under the same seed', () => {
    const runSequence = (seed: string) => {
      let state = createInitialState({ seed });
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
      playerHand: [],
      adversaryDeck: state.adversaryDeck,
      playerVp: 0,
      adversaryVp: 0,
    });
  });

  it('records the adversary play and the clock advance', () => {
    const state = createInitialState({
      seed: 'f5-transcript',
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
      round.state.board.filter((slot) => slot.adversary.length > 0).length,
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
    // The clock advances only when a board resolves — never on an adversary
    // placement (confirmed death-date clock; F9 scene wires the resolution).
    expect(events).not.toContain('clock-advanced');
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

// ── Discard transcript event (RISE-0MVLJDX0J0070QXV) ────────
//
// The discard action is recorded in the same event union as the rest of the
// turn vocabulary, keeps the side/card/turn (AC5) and is autosaved with the
// transcript. The discard pile is a separate, face-up pile: it is never
// reshuffled into the deck and never counts as deck exhaustion.

describe('The Rising — discard transcript event (RISE-0MVLJDX0J0070QXV)', () => {
  it('records the side, card id and turn of a discard in the event union (AC5)', () => {
    const recorder = new TheRisingTranscriptRecorder(sessionState());
    recorder.recordDiscard(2, 'player', EARLIEST);
    recorder.recordDiscard(3, 'adversary', 'henry-ii');

    const events = recorder.getTranscript().events;
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ type: 'discard', turn: 2, side: 'player', cardId: EARLIEST });
    expect(events[1]).toMatchObject({
      type: 'discard',
      turn: 3,
      side: 'adversary',
      cardId: 'henry-ii',
    });
  });

  it('auto-saves a discard with the transcript (AC5)', () => {
    const save = vi.fn((_gameType: string, _transcript: unknown) => Promise.resolve(null));
    const store = { save } as unknown as TranscriptStore;
    const recorder = new TheRisingTranscriptRecorder(sessionState());
    recorder.attachAutoSave(store);

    recorder.recordDiscard(1, 'player', EARLIEST);

    expect(save).toHaveBeenCalledTimes(1);
    const transcript = save.mock.calls[0][1] as {
      events: ReadonlyArray<{ type: string; cardId?: string }>;
    };
    expect(transcript.events).toContainEqual(
      expect.objectContaining({ type: 'discard', cardId: EARLIEST }),
    );
  });

  it('AC1 — a discard pile is never reshuffled and is not counted as deck exhaustion', () => {
    const state = sessionState({
      hand: [EARLIEST],
      drawDeck: [MIDDLE, LATEST],
      adversaryDeck: ['henry-ii', 'strongbow'],
    });
    const discarded = transition(state, { type: 'discard-spirit', spiritId: EARLIEST }).state;

    expect(discarded.playerDiscard).toEqual([EARLIEST]);
    expect(discarded.drawDeck).toEqual(state.drawDeck);
    expect(discarded.gameOver).toBe(false);
    // Deck exhaustion reads the draw decks only — the discard pile never counts.
    expect(
      isConfirmedGameOver(
        discarded.clock,
        discarded.drawDeck.length,
        discarded.adversaryDeck.length,
      ),
    ).toBe(false);
  });
});

// ── AC4: DiscardSpiritCommand undo/redo (RISE-0MVLJDY46000S9I7) ──
//
// A discard is one reversible undo step: `undo()` restores the hand, the
// discard pile and the phase exactly, and `redo()` reapplies the discard.

describe('The Rising — DiscardSpiritCommand undo/redo (AC4)', () => {
  function discardFarmer() {
    const before = sessionState({ hand: [EARLIEST, MIDDLE], drawDeck: [LATEST] });
    // The settled discard state (the controller commits the discard and its
    // `end-turn` settle as one step) — see TheRisingTurnController.commitDiscard.
    const discarded = transition(before, { type: 'discard-spirit', spiritId: EARLIEST }).state;
    const after = transition(discarded, { type: 'end-turn' }).state;
    return { before, after };
  }

  it('restores hand, pile and phase on undo and reapplies on redo', () => {
    const { before, after } = discardFarmer();
    expect(after.playerDiscard).toEqual([EARLIEST]);
    expect(after.hand).toEqual([MIDDLE]);

    const applied: RisingState[] = [];
    const host = {
      applyState: (state: RisingState) => applied.push(state),
      applyStateHudOnly: (state: RisingState) => applied.push(state),
      animatePlacement: vi.fn(),
    } as unknown as ConstructorParameters<typeof DiscardSpiritCommand>[0];

    const manager = new UndoRedoManager();
    manager.execute(new DiscardSpiritCommand(host, before, after, EARLIEST));
    expect(applied[applied.length - 1]).toEqual(after);

    manager.undo();
    const undone = applied[applied.length - 1];
    expect(undone).toEqual(before);
    expect(undone.hand).toEqual([EARLIEST, MIDDLE]);
    expect(undone.playerDiscard).toEqual([]);
    expect(undone.phase).toBe(before.phase);

    manager.redo();
    const redone = applied[applied.length - 1];
    expect(redone).toEqual(after);
    expect(redone.hand).toEqual([MIDDLE]);
    expect(redone.playerDiscard).toEqual([EARLIEST]);
  });

  it('records the discard state transitions without touching the draw deck or board', () => {
    const { before, after } = discardFarmer();
    expect(after.drawDeck).toEqual(before.drawDeck);
    expect(after.board).toEqual(before.board);
    expect(after.clock).toBe(before.clock);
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

// ── Persistence, transcript and undo/redo v4 (RISE-0MV9MDTK5004M0RK) ──

describe('The Rising — persistence, transcript and undo/redo v4 (RISE-0MV9MDTK5004M0RK)', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', undefined);
    vi.stubGlobal('localStorage', createLocalStorageMock());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** A spirit placement for a board-slot fixture. */
  function spirit(id: string): { spiritId: string; eraId: string; year: number } {
    return { spiritId: id, eraId: 'era', year: 0 };
  }

  /** An adversary placement for a board-slot fixture. */
  function adversary(id: string): { adversaryId: string; eraId: string } {
    return { adversaryId: id, eraId: 'era' };
  }

  /**
   * A board one player play away from full (slots 0–3 hold both sides, slot 4
   * holds only the adversary), with the final spirit in hand. The last play
   * fills the board and triggers the compound resolution.
   *
   * Chronological player row (RISE-0MVLJDUTM006NQIL, AC6): wolfe-tone (d.
   * 1798) ≤ daniel-oconnell (d. 1847) ≤ william-smith-obrien (d. 1864) ≤
   * charles-stewart-parnell (d. 1891) ≤ james-connolly (d. 1916). Slot 1 stays
   * a strength tie (daniel-oconnell 2 + the +1 bonus = the Duke of Wellington
   * 2 + the +1 bonus) so the transcript's tie-slot assertions are unchanged: a
   * player win with no VP.
   *
   * Every contested pair is **contemporaneous** (RISE-0MVLFQGU7002K8KY): the
   * adversary row mirrors the player's century (Gerard Lake d. 1808, the Duke
   * of Wellington d. 1852, Clarendon d. 1870, Timothy Healy d. 1916, William
   * Martin Murphy d. 1916), so each slot is contestable and resolves normally
   * rather than being voided.
   */
  function boardAwaitingFinalPlay(): RisingState {
    return {
      ...createInitialState({
        seed: 'v4-persistence',
        drawDeck: [],
        adversaryDeck: [],
        startingHand: [],
        adversaryHand: [],
      }),
      phase: 'idle',
      turn: 3,
      hand: ['james-connolly'],
      drawDeck: ['hugh-oneill'],
      adversaryDeck: ['richard-ii'],
      playerVp: 2,
      adversaryVp: 1,
      board: [
        { player: [spirit('wolfe-tone')], adversary: [adversary('gerard-lake')] },
        { player: [spirit('daniel-oconnell')], adversary: [adversary('duke-of-wellington')] },
        { player: [spirit('william-smith-obrien')], adversary: [adversary('earl-clarendon-4th')] },
        { player: [spirit('charles-stewart-parnell')], adversary: [adversary('timothy-healy')] },
        { player: [], adversary: [adversary('william-martin-murphy')] },
      ],
    };
  }

  /**
   * Resolve a full-board state through the public confirmed-loop primitives
   * (the same composition the controller/undo commands use) and return the
   * resolved state, the per-slot resolution and the death-swept ids.
   */
  function resolveFullBoard(state: RisingState): {
    readonly after: RisingState;
    readonly resolution: BoardFaceOffResolution;
    readonly sweptCardIds: string[];
  } {
    const board = stateBoardToLoopBoard(state);
    const resolution = resolveBoardFaceOffs(board);
    const clock = advanceClockToLatestWinning(state.clock, resolution.winningDeathYears);
    const swept = sweepBoardByClock(resolution.swept, clock);
    const gameOver = isConfirmedGameOver(clock, state.drawDeck.length, state.adversaryDeck.length);
    const survivingIds = new Set(swept.cards.map((card) => card.cardId));
    const sweptCardIds = resolution.swept.cards
      .filter((card) => !survivingIds.has(card.cardId))
      .map((card) => card.cardId);
    return {
      after: {
        ...state,
        phase: gameOver ? 'game-over' : 'idle',
        board: loopBoardToStateBoard(swept, state.board),
        playerVp: state.playerVp + resolution.playerVpGained,
        adversaryVp: state.adversaryVp + resolution.adversaryVpGained,
        clock,
        gameOver,
      },
      resolution,
      sweptCardIds,
    };
  }

  it('AC1 — a finished (game-over) state with a populated board round-trips exactly', async () => {
    const store = new SaveLoadStore({ localStoragePrefix: 'v4-save-game-over' });
    const state: RisingState = {
      ...boardAwaitingFinalPlay(),
      phase: 'game-over',
      gameOver: true,
      clock: RISING_FINAL_YEAR,
      playerVp: 9,
      adversaryVp: 3,
    };

    await saveTurnCheckpoint(store, state);
    const restored = await loadTurnCheckpoint(store);

    expect(restored).toEqual(state);
    expect(restored?.gameOver).toBe(true);
    expect(restored?.board).toEqual(state.board);
    expect(restored?.hand).toEqual(state.hand);
    expect(restored?.adversaryHand).toEqual(state.adversaryHand);
    expect(restored?.drawDeck).toEqual(state.drawDeck);
    expect(restored?.adversaryDeck).toEqual(state.adversaryDeck);
    expect(restored?.clock).toBe(RISING_FINAL_YEAR);
  });

  it('AC2 — the versioned seam rejects a legacy retired-shape payload', () => {
    const legacyState = {
      ...createInitialState({ seed: 'legacy-seam', drawDeck: [] }),
      timeline: [],
      memory: 10,
      insightTarget: 45,
      difficulty: 'normal',
    } as unknown;
    expect(() =>
      deserializeRisingStateVersioned({
        schemaVersion: THERISING_SAVE_SCHEMA_VERSION,
        data: JSON.stringify(legacyState),
      }),
    ).toThrow(/Invalid Rising state/);
  });

  it('AC5 — a board saved before the ordered-placement rule (out of order) round-trips unchanged', async () => {
    const store = new SaveLoadStore({ localStoragePrefix: 'v4-save-pre-rule-board' });
    // A save written before RISE-0MVLJDUTM006NQIL: the player's cards are
    // deliberately NOT in non-decreasing left → right order (MIDDLE d. 1198
    // sits left of EARLIEST d. 1171). The rule must not re-sort, migrate or
    // reject it on load — it gates new placements only.
    const state = sessionState({
      hand: [LATEST],
      drawDeck: ['art-macmurrough-kavanagh'],
      board: [
        { player: [spirit(MIDDLE)], adversary: [adversary('henry-ii')] },
        { player: [spirit(EARLIEST)], adversary: [adversary('strongbow')] },
        { player: [spirit('thomas-davis')], adversary: [adversary('robert-walpole')] },
        { player: [spirit('lord-edward-fitzgerald')], adversary: [] },
        { player: [], adversary: [] },
      ],
    });

    await saveTurnCheckpoint(store, state);
    const restored = await loadTurnCheckpoint(store);

    expect(restored).toEqual(state);
    // The pre-rule placements are untouched: no chronological re-sort and no
    // migration happened on load.
    expect(restored?.board).toEqual(state.board);
    expect(restored?.hand).toEqual(state.hand);
  });

  it('AC3 — records one face-off per slot and the board-swept death sweep for a resolution', () => {
    const recorder = new TheRisingTranscriptRecorder(sessionState());
    const prePlay = boardAwaitingFinalPlay();
    const played = applyPlay(prePlay, 'james-connolly', BOARD_SLOT_COUNT - 1);
    expect(played.result.legal).toBe(true);
    expect(played.state.phase).toBe('board-resolution');

    const { after, resolution, sweptCardIds } = resolveFullBoard(played.state);
    recorder.recordBoardResolution(played.state.turn, resolution, after.clock, sweptCardIds, 'player-play');
    recorder.recordClockAdvanced(
      played.state.turn,
      played.state.clock,
      after.clock,
      after.clock - played.state.clock,
    );

    const events = recorder.getTranscript().events;
    expect(events.filter((event) => event.type === 'face-off')).toHaveLength(BOARD_SLOT_COUNT);
    expect(events.map((event) => event.type)).toContain('board-swept');

    // The contested slot 1 records the support-inflated battle: daniel
    // (2 + chronological 1 + support 3 = 6) beats the duke (2 + chronological
    // 1 + support 2 = 5), scoring the loser's base strength.
    const slot1 = events.find(
      (event) => event.type === 'face-off' && event.slotIndex === 1,
    );
    expect(slot1).toMatchObject({
      type: 'face-off',
      spiritId: 'daniel-oconnell',
      adversaryId: 'duke-of-wellington',
      playerWon: true,
      loserRemoved: 'adversary',
      playerVp: 2,
    });

    // The swept cards are exactly those dead before the clock (a non-empty
    // death sweep on both sides).
    const sweptEvent = events.find((event) => event.type === 'board-swept');
    expect(sweptEvent).toMatchObject({ type: 'board-swept', clock: after.clock });
    // The swept cards are exactly those dead before the clock: under the
    // step-capped rule the clock stops at 1469 (1169 + 300), so every winner
    // (all dated ≥ 1798) survives — the death sweep is a no-op for this board,
    // and the event still records the new clock.
    expect(sweptEvent?.sweptCardIds).toEqual(sweptCardIds);
    expect(sweptEvent?.sweptCardIds.length).toBe(0);
    expect(events.find((event) => event.type === 'clock-advanced')).toMatchObject({
      type: 'clock-advanced',
      newYear: after.clock,
    });
  });

  it('AC3 — records a decisive game-end when a draw deck runs out before 1916', () => {
    const recorder = new TheRisingTranscriptRecorder(sessionState());
    const state: RisingState = {
      ...sessionState(),
      phase: 'game-over',
      gameOver: true,
      clock: 1300,
      playerVp: 7,
      adversaryVp: 5,
    };

    recorder.recordGameEnd(state);
    const transcript = recorder.finalize(recorder.buildResult(state));

    expect(transcript.events[transcript.events.length - 1]).toMatchObject({
      type: 'game-end',
      outcome: 'won',
      clock: 1300,
      playerVp: 7,
      adversaryVp: 5,
    });
    expect(transcript.results).toMatchObject({
      outcome: 'won',
      playerVp: 7,
      adversaryVp: 5,
      clock: 1300,
    });
  });

  it('AC3 — a running match (no game-over) still reports in-progress', () => {
    const recorder = new TheRisingTranscriptRecorder(sessionState());
    const state: RisingState = { ...sessionState(), gameOver: false, clock: 1300, playerVp: 7, adversaryVp: 5 };
    const transcript = recorder.finalize(recorder.buildResult(state));
    expect(transcript.results?.outcome).toBe('in-progress');
  });

  it('AC4 — one undo restores the board, VP and clock exactly across a compound board resolution', () => {
    const prePlay = boardAwaitingFinalPlay();
    const played = applyPlay(prePlay, 'james-connolly', BOARD_SLOT_COUNT - 1);
    expect(played.result.legal).toBe(true);
    expect(played.state.phase).toBe('board-resolution');
    const { after, resolution } = resolveFullBoard(played.state);

    const applied: RisingState[] = [];
    const host = {
      applyState: (s: RisingState) => applied.push(s),
      applyStateHudOnly: (s: RisingState) => applied.push(s),
      animatePlacement: vi.fn(),
      applyBoardResolution: (_before: RisingState, a: RisingState, _r: BoardFaceOffResolution) =>
        applied.push(a),
    } as unknown as ConstructorParameters<typeof ResolveBoardCommand>[0];

    const command = new CompoundCommand([
      new PlaceSpiritCommand(host, prePlay, played.state, 'james-connolly', undefined),
      new ResolveBoardCommand(host, played.state, after, resolution),
    ]);

    command.execute();
    expect(applied[applied.length - 1]).toEqual(after);

    command.undo();
    const undone = applied[applied.length - 1];
    expect(undone).toEqual(prePlay);
    expect(undone.board).toEqual(prePlay.board);
    expect(undone.playerVp).toBe(prePlay.playerVp);
    expect(undone.adversaryVp).toBe(prePlay.adversaryVp);
    expect(undone.clock).toBe(prePlay.clock);
  });
});

// ── 1916 reachability and soft-lock note ─────────────────────

/**
 * Systems-level confirmation that the coexisting-only contest gate left the
 * confirmed core loop finishable (RISE-0MVLKAP9O002SLNV, AC3): with contested
 * slots rarer the match might grind (no legal placement anywhere → a masked
 * stall, the soft-lock the producer deferred to RISE-0MVLFNI8I004PK1B), so
 * this suite pins a seeded batch end-to-end through {@link runHeadlessMatch}.
 * It deliberately asserts only the reachability/soft-lock property — the
 * cadence numbers, VP totals and end-reason split are the seeded baseline
 * pinned by the match sweep and the drift is recorded as a linked follow-up
 * (RISE-0MVMX5GFK000AFFQ), never tuned here.
 */
describe('The Rising — the match still reaches 1916 with no observed soft-lock (RISE-0MVLKAP9O002SLNV, AC3)', () => {
  it('reaches the 1916 clock end in the committed seed batch', () => {
    const seeds = sweepSeeds(10);
    // The 1916 clock cap is a `latestDeath` property: the harness now defaults
    // to the build-resolved mechanic (`progressiveFaceOff`), so this latestDeath
    // reachability check pins the legacy mechanic explicitly.
    const summaries = seeds.map((seed) =>
      runHeadlessMatch(seed, { mechanic: 'latestDeath' }),
    );
    // Every seed ends on a rule-driven end: no masked stall (a side with no
    // legal action at all), no rejected transition, no turn-cap — i.e. no
    // observed soft-lock anywhere in the batch.
    for (const summary of summaries) {
      expect(summary.illegalTransitions, `seed ${summary.seed}`).toEqual([]);
      expect(summary.maskedStalls, `seed ${summary.seed}`).toEqual([]);
      expect(['clock-1916', 'deck-exhausted'], `seed ${summary.seed}`).toContain(
        summary.endReason,
      );
    }
    // Contested-slot rarity must not have priced the 1916 end out of reach:
    // the committed 10-seed batch still resolves boards late enough to cap at
    // the Rising clock (the match sweep pins two of these ten seeds on the
    // clock cap; this only asserts the end stays reachable).
    expect(
      summaries.filter((summary) => summary.endReason === 'clock-1916').length,
      'no seed reached 1916',
    ).toBeGreaterThan(0);
    // Soft-locks are the direct danger of the rarer-contest world: assert the
    // batch also plays through the maxTurns window without a masked stall, so
    // the no-soft-lock claim holds mid-match, not just at the end.
    for (const seed of seeds) {
      const capped = runHeadlessMatch(seed, {
        mechanic: 'latestDeath',
        maxTurns: 5,
      });
      expect(capped.maskedStalls, `seed ${seed} (5-turn prefix)`).toEqual([]);
    }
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
