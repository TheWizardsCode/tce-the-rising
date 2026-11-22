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
import { UndoRedoManager } from '@core-engine/UndoRedoManager';
import { SaveLoadStore } from '@core-engine/SaveLoad';
import type { TranscriptStore } from '@core-engine/transcript';

import {
  createInitialState,
  isRisingState,
  reorderHand,
  stackDepth,
  stackMembers,
  stackStrength,
  topOfStack,
  transition,
  type RisingState,
} from '../../src/TheRisingState';
import { ROSTER, ADVERSARIES, ADULT_AGE_MIN, type Adversary } from '../../src/TheRisingContent';
import { drawCard } from '../../src/TheRisingEconomy';
import { FACE_OFF_VP_PER_STRENGTH, applyPlay } from '../../src/TheRisingRules';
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
import { DiscardSpiritCommand, PlaceSpiritCommand, ReorderHandCommand, RetireSpiritCommand } from '../../src/scenes/TheRisingCommands';
import {
  BATCH_DISCARD_SELECTION,
  BATCH_HAND,
  BATCH_SINGLE_CARD_SELECTION,
  buildDiscardBatchState,
} from './discardBatchFixtures';
import { THERISING_SFX_KEYS } from '../../src/scenes/TheRisingConstants';
import {
  THERISING_HELP_HEADINGS,
  buildRisingHelpSections,
  defaultRisingHelpValues,
  interpolateHelpText,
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

    expect(transcript.events.map((event) => event.type)).toEqual([
      'draw',
      'placement-attempted',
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
      playerTotal: 2,
      adversaryTotal: 3,
      outcome: 'player',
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
    state = { ...state, gameOver: true, playerVp: 7, adversaryVp: 4 };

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

    // A discard is a key milestone.
    recorder.recordDiscard(0, 'player', EARLIEST);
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
      phase: 'place',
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
    expect(restored.phase).toBe('place');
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

  it('persists a progressiveFaceOff resolution and timeline shift within the current schema', () => {
    // The immediate-resolution events (`resolve-slot` / `shift-timeline`, see
    // RISE-0MVM8CQ6B002KMAZ) add no persisted field of their own, so they ride
    // on the current schema (v7: the key-moments deck plumbing,
    // RISE-0MWJ74HWP002J54C).
    expect(THERISING_SAVE_SCHEMA_VERSION).toBe(7);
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
        playerSupport: { helpers: [], helperIds: [], totalStrength: 0, bonus: 0 },
        adversarySupport: { helpers: [], helperIds: [], totalStrength: 0, bonus: 0 },
        playerTotal: 2,
        adversaryTotal: 2,
        outcome: 'player',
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
    // An older payload is migrated, never a hard failure; a payload too old to
    // carry the current shape (v3) still fails the structural guard.
    expect(() =>
      deserializeRisingStateVersioned({
        schemaVersion: 3,
        data: JSON.stringify({
          ...JSON.parse(payload.data),
          version: 3,
          difficulty: 'normal',
        }),
      }),
    ).toThrow();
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
    const state = sessionState({ drawDeck: ['x', 'y'], hand: [EARLIEST] });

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

describe('The Rising — difficulty presets removed (AC5)', () => {
  it('drops the difficulty field from the initial state', () => {
    const state = createInitialState();
    expect('difficulty' in state).toBe(false);
  });

  it('rejects a payload still carrying the dropped difficulty field', () => {
    const withDifficulty = { ...createInitialState(), difficulty: 'normal' } as unknown;
    expect(isRisingState(withDifficulty)).toBe(false);
  });

});

// ── AC6: Help content ───────────────────────────────────────

describe('The Rising — help content (AC6)', () => {
  it('exposes the Gym-pattern sections plus the game-specific rules', () => {
    expect(THERISING_HELP_HEADINGS).toEqual([
      'How to Play',
      'Supporting Actors',
      'Stacking',
      'Key Moments',
      'Moving or Retiring a Stack',
      'Progression Mechanics',
      'Face-off Attrition',
      'Face-off Loser Attenuation',
      'Saving and Resuming',
      'Features',
      'Controls',
      'Win / Loss Conditions',
      'Timeline Victory',
      'Usage Example',
      'Test Plan',
    ]);
  });

  it('interpolates the live values with no placeholders left', () => {
    const values = defaultRisingHelpValues();
    const sections = buildRisingHelpSections(values);
    const allText = sections.map((section) => section.body ?? '').join('\n');

    expect(allText).not.toMatch(/\{\{\w+\}\}/);

    expect(allText.toLowerCase()).toContain('free'); // the free-draw copy
    expect(values.faceOffVpPerStrength).toBe(FACE_OFF_VP_PER_STRENGTH);
  });

  it('documents the immediate face-off resolution and the immobility end condition', () => {
    const text = buildRisingHelpSections()
      .map((section) => section.body ?? '')
      .join('\n')
      .toLowerCase();
    // Immediate resolution: the contest resolves the moment it is formed.
    expect(text).toMatch(/resolves the moment it is formed/);
    // The single immobility end (RISE-0MW7V58ZP0058NMI).
    expect(text).toMatch(/make no legal action/);
  });

  it('documents the +1 chronological bonus and the match outcome', () => {
    const text = buildRisingHelpSections()
      .map((section) => section.body ?? '')
      .join('\n');
    expect(text).toMatch(/\+1 chronological bonus/i);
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
    // Re-derived for the drawn-duel rule (RISE-0MVRMIGXS0073HDX): a contested
    // slot that ends level is a mutual destruction, not a player win.
    expect(text).toContain('mutual destruction');
    expect(text).not.toContain('tie is a player win');
  });

  it('documents the free draw and the shared board', () => {
    const controls = buildRisingHelpSections().find(
      (section) => section.heading === 'Controls',
    )?.body ?? '';
    expect(controls).toMatch(/\[ Draw button \]/);
    expect(controls).toMatch(/for free/i);
    expect(controls).toMatch(/shared board|board slot/i);
  });

  it('documents ordered placement and the discard escape (RISE-0MVLJE04R001BR4G)', () => {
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

    // The immediate loop is described: no grace turn and no end-of-board beat.
    expect(lower).toMatch(/no grace turn/);
    expect(lower).toMatch(/resolves the moment it is formed/);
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
      expect(lower, `${heading} adult-window lower bound`).toMatch(/birth \+ 20/);
      expect(lower, `${heading} adult-window upper bound`).toMatch(/to death/);
      expect(lower, `${heading} no upper age cap`).not.toMatch(/seventy|birth year plus 70/);
      // ...and that a shared boundary year counts as an overlap.
      expect(lower, `${heading} boundary years`).toMatch(/boundary year/);
      // ...and that the adversary only contests a winnable contemporary slot.
      expect(lower, `${heading} adversary never met`).toMatch(
        /could never have met|only contests a slot it can win/,
      );
    }
  });

  it('interpolates the adult age from the live content constant and claims no upper cap', () => {
    const values = defaultRisingHelpValues();
    expect(values.adultAgeMin).toBe(ADULT_AGE_MIN);
    expect(ADULT_AGE_MIN).toBe(20);
    // The retired upper bound is gone from the template values entirely
    // (RISE-0MVXW2HRT000GO5E).
    expect(values).not.toHaveProperty('adultAgeMax');

    const allText = buildRisingHelpSections()
      .map((section) => section.body ?? '')
      .join('\n');
    expect(allText).toContain('birth + 20');
    expect(allText).toContain('to death');
    expect(allText).not.toMatch(/min\(birth \+ 70, death\)/);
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
    expect(interpolateHelpText('Value {{handCap}} and {{unknown}}', { handCap: 7 })).toBe(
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

  it('drives a full turn: adversary places from hand; face-offs resolve immediately', () => {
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
      while (state.adversaryDeck.length > 0 && !state.gameOver) {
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
  it('bumps the transcript version and captures the initial snapshot', () => {
    const state = sessionState();
    const recorder = new TheRisingTranscriptRecorder(state);

    // v7 added the `moment-played` event when moments became playable
    // (RISE-0MWR1A414003RSF3).
    expect(THERISING_TRANSCRIPT_VERSION).toBe(7);
    expect(recorder.getTranscript().version).toBe(7);
    expect(recorder.getTranscript().initialState).toMatchObject({
      drawDeck: [...TARGETS],
      playerHand: [],
      adversaryDeck: state.adversaryDeck,
      playerVp: 0,
      adversaryVp: 0,
    });
  });

  it('records one play end-to-end with every member and the resulting stack total (RISE-0MVSRUG2000570ON)', () => {
    // A real multi-card play through the rules, then the placement event the
    // turn controller records at the commit point: one event for the whole
    // play, listing every card plus the resulting depth and summed strength.
    const state = sessionState({
      phase: 'idle',
      hand: [EARLIEST, MIDDLE],
      drawDeck: [],
      adversaryDeck: [],
      adversaryHand: [],
    });
    const recorder = new TheRisingTranscriptRecorder(state);
    const played = applyPlay(state, [EARLIEST, MIDDLE], 2);
    expect(played.result.legal).toBe(true);

    recorder.recordPlacementAttempted(
      state.turn,
      played.placement!.spiritId,
      2,
      true,
      undefined,
      {
        side: 'player',
        cards: stackMembers(played.state.board, 2, 'player').map((member) => member.spiritId),
        stackDepth: stackDepth(played.state.board, 2, 'player'),
        stackTotal: stackStrength(played.state.board, 2, 'player'),
      },
    );

    const placements = recorder
      .getTranscript()
      .events.filter((event) => event.type === 'placement-attempted');
    expect(placements).toHaveLength(1);
    // Diarmait (2) and Ruaidrí (1 — the balance pass cut him from 3) laid
    // together into one slot, strength descending: sum 3.
    expect(placements[0]).toMatchObject({
      slotIndex: 2,
      cards: [EARLIEST, MIDDLE],
      stackDepth: 2,
      stackTotal: 3,
    });
    // Analysis can compute stacking frequency from the transcript alone.
    expect((placements[0] as { stackDepth: number }).stackDepth).toBeGreaterThan(1);
  });

  it('records the adversary play and the immediate face-off resolution', () => {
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
    );
    if (round.state.lastFaceOff) {
      recorder.recordFaceOff(state.turn, round.state.lastFaceOff);
    }
    const events = recorder.getTranscript().events.map((event) => event.type);
    expect(events).toContain('adversary-played');

  });

  it('records the victory-point race result when finalizing', () => {
    const state: RisingState = {
      ...sessionState(),
      gameOver: true,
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
    expect(discarded.drawDeck.length).toBeGreaterThan(0);
    expect(discarded.adversaryDeck.length).toBeGreaterThan(0);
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
    manager.execute(new DiscardSpiritCommand(host, before, after, [EARLIEST]));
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
  });

  it('folds the deferred settle into the same undo step so redo reapplies the settled state', () => {
    // The animated discard applies the discard itself at the commit point (so
    // the card can fly off a hand row that already lost it) and only settles
    // when the flight lands (RISE-0MW3MGTLS004TFFE AC3) — the settle must still
    // end up inside the one undo step, or a redo would strand the game in the
    // transient `discard` phase.
    const before = sessionState({ hand: [EARLIEST, MIDDLE], drawDeck: [LATEST] });
    const discarded = transition(before, { type: 'discard-spirit', spiritId: EARLIEST }).state;
    const settled = transition(discarded, { type: 'end-turn' }).state;

    const applied: RisingState[] = [];
    const host = {
      applyState: (state: RisingState) => applied.push(state),
      animatePlacement: vi.fn(),
    } as unknown as ConstructorParameters<typeof DiscardSpiritCommand>[0];

    const manager = new UndoRedoManager();
    const command = new DiscardSpiritCommand(host, before, discarded, [EARLIEST]);
    manager.execute(command);
    // The commit tick applies the discard only: the hand and pile already move,
    // but the round has not settled yet.
    expect(applied[applied.length - 1]).toEqual(discarded);
    expect(discarded.phase).toBe('discard');
    expect(discarded.turn).toBe(before.turn);

    // The flight lands, the end-check settles the round, and the settle is
    // folded into the same undo step.
    command.foldSettle(settled);
    expect(settled.phase).toBe('idle');
    expect(settled.turn).toBe(before.turn + 1);

    manager.undo();
    expect(applied[applied.length - 1]).toEqual(before);

    manager.redo();
    expect(applied[applied.length - 1]).toEqual(settled);
    expect(applied[applied.length - 1].phase).toBe('idle');
  });
});

// ── AC2–AC5: one command undoes a discard batch (RISE-0MW3UHJTL009YJRU) ──
//
// A discard batch is **one** reversible command: the command carries every
// card id in discard (hand) order and swaps the whole state, so one undo
// restores the whole hand and the pile order exactly and a redo re-applies
// the batch — never one command per card, and never a description that claims
// a multi-card discard was one card.

describe('The Rising — batch DiscardSpiritCommand undo/redo (RISE-0MW3UHJTL009YJRU)', () => {
  // The canonical three-card selection, in hand (discard) order:
  // maud-gonne, james-stephens, tom-clarke.
  const BATCH = BATCH_DISCARD_SELECTION.cardIds;

  function batchDiscardFarmer() {
    const before = buildDiscardBatchState();
    const discarded = transition(before, { type: 'discard-spirit', spiritIds: BATCH }).state;
    const after = transition(discarded, { type: 'end-turn' }).state;
    return { before, discarded, after };
  }

  function appliedHost() {
    const applied: RisingState[] = [];
    const host = {
      applyState: (state: RisingState) => applied.push(state),
      animatePlacement: vi.fn(),
    } as unknown as ConstructorParameters<typeof DiscardSpiritCommand>[0];
    return { host, applied };
  }

  it('AC2 — names every card of a batch in discard order, and one card keeps the single-card wording', () => {
    const { before, discarded } = batchDiscardFarmer();
    const { host } = appliedHost();

    const batch = new DiscardSpiritCommand(host, before, discarded, BATCH);
    expect(batch.description).toBe(
      'Discard maud-gonne + james-stephens + tom-clarke from hand',
    );

    const single = new DiscardSpiritCommand(
      host,
      before,
      discarded,
      BATCH_SINGLE_CARD_SELECTION.cardIds,
    );
    expect(single.description).toBe('Discard anna-parnell from hand');
  });

  it('AC4 — a batch discard pushes exactly one command onto the undo stack, not one per card', () => {
    const { before, after } = batchDiscardFarmer();
    const { host } = appliedHost();

    const manager = new UndoRedoManager();
    manager.execute(new DiscardSpiritCommand(host, before, after, BATCH));
    expect(manager.undoSize).toBe(1);

    // One undo undoes the whole batch: nothing remains to undo.
    manager.undo();
    expect(manager.canUndo()).toBe(false);
  });

  it('AC3/AC5 — one undo restores the whole hand and pile order, one redo re-applies the batch', () => {
    const { before, after } = batchDiscardFarmer();
    expect(after.hand).toEqual(['anna-parnell']);
    expect(after.playerDiscard).toEqual(BATCH);

    const { host, applied } = appliedHost();
    const manager = new UndoRedoManager();
    manager.execute(new DiscardSpiritCommand(host, before, after, BATCH));
    expect(applied[applied.length - 1]).toEqual(after);
    expect(applied[applied.length - 1].phase).toBe('idle');

    manager.undo();
    const undone = applied[applied.length - 1];
    expect(undone).toEqual(before);
    expect(undone.hand).toEqual(BATCH_HAND);
    expect(undone.playerDiscard).toEqual([]);
    expect(undone.phase).toBe(before.phase);

    manager.redo();
    const redone = applied[applied.length - 1];
    expect(redone).toEqual(after);
    expect(redone.hand).toEqual(['anna-parnell']);
    expect(redone.playerDiscard).toEqual(BATCH);
    expect(redone.phase).toBe('idle');
  });
});

// ── AC4: RetireSpiritCommand undo/redo (RISE-0MWKLL1DN003563D) ──
//
// A retire is **one** reversible undo step that mirrors the discard command's
// shape (plan decision PD6): undo restores the board, the whole retired stack
// in the pile and the phase, and the folded settle means a redo reapplies the
// settled state rather than stranding the game in the transient `discard`
// phase.

describe('The Rising — RetireSpiritCommand undo/redo (RISE-0MWKLL1DN003563D AC4)', () => {
  /** A state holding a two-card player stack in slot 1, plus the retire. */
  function retireFarmer() {
    const base = sessionState({ hand: [MIDDLE], drawDeck: [] });
    const board = base.board.map((slot, index) =>
      index === 1
        ? {
            ...slot,
            player: [
              { spiritId: EARLIEST, eraId: 'test-era', year: 1110 },
              { spiritId: LATEST, eraId: 'test-era', year: 1145 },
            ],
          }
        : slot,
    );
    const before: RisingState = { ...base, board };
    const retired = transition(before, { type: 'retire-spirit', slotIndex: 1 });
    expect(retired.result.legal).toBe(true);
    const after = transition(retired.state, { type: 'end-turn' }).state;
    return { before, retired: retired.state, after };
  }

  function appliedHost() {
    const applied: RisingState[] = [];
    const host = {
      applyState: (state: RisingState) => applied.push(state),
      animatePlacement: vi.fn(),
    } as unknown as ConstructorParameters<typeof RetireSpiritCommand>[0];
    return { host, applied };
  }

  it('names the whole retired stack and the slot it left', () => {
    const { before, retired } = retireFarmer();
    const { host } = appliedHost();
    const command = new RetireSpiritCommand(host, before, retired, [EARLIEST, LATEST], 1);
    expect(command.description).toBe(`Retire ${EARLIEST} + ${LATEST} from timeline slot 1`);
  });

  it('is one undo step that restores board, pile and phase, then redoes the retire', () => {
    const { before, after } = retireFarmer();
    expect(after.playerDiscard).toEqual([EARLIEST, LATEST]);
    expect(after.board[1]?.player).toEqual([]);

    const { host, applied } = appliedHost();
    const manager = new UndoRedoManager();
    manager.execute(new RetireSpiritCommand(host, before, after, [EARLIEST, LATEST], 1));
    expect(manager.undoSize).toBe(1);
    expect(applied[applied.length - 1]).toEqual(after);

    manager.undo();
    const undone = applied[applied.length - 1]!;
    expect(undone).toEqual(before);
    expect(undone.board[1]?.player.map((member) => member.spiritId)).toEqual([
      EARLIEST,
      LATEST,
    ]);
    expect(undone.playerDiscard).toEqual([]);
    expect(undone.phase).toBe(before.phase);

    manager.redo();
    const redone = applied[applied.length - 1]!;
    expect(redone).toEqual(after);
    expect(redone.playerDiscard).toEqual([EARLIEST, LATEST]);
    expect(redone.board[1]?.player).toEqual([]);
    expect(redone.phase).toBe('idle');
  });

  it('folds the deferred settle into the same undo step so redo reapplies the settled state', () => {
    const { before, retired, after } = retireFarmer();
    const { host, applied } = appliedHost();

    const manager = new UndoRedoManager();
    const command = new RetireSpiritCommand(host, before, retired, [EARLIEST, LATEST], 1);
    manager.execute(command);
    // The commit tick applies the retire only: the stack has left the board for
    // the pile, but the round has not settled yet.
    expect(applied[applied.length - 1]).toEqual(retired);
    expect(retired.phase).toBe('discard');

    // The presentation lands, the end-check settles the round, and the settle is
    // folded into the same undo step.
    command.foldSettle(after);
    expect(after.phase).toBe('idle');
    expect(after.turn).toBe(before.turn + 1);

    manager.undo();
    expect(applied[applied.length - 1]).toEqual(before);

    manager.redo();
    expect(applied[applied.length - 1]).toEqual(after);
    expect(applied[applied.length - 1].phase).toBe('idle');
  });
});

// ── AC4: one-step undo of a multi-card play (RISE-0MVSRUFHX004YPO6) ──
//
// A play — one card or a whole batch — is one reversible command: undo
// restores the previous stack and the whole hand, and redo replays every card
// of the batch.

describe('The Rising — PlaceSpiritCommand multi-card undo/redo (AC4)', () => {
  function batchPlay() {
    const before = sessionState({ hand: [EARLIEST, MIDDLE] });
    const played = applyPlay(before, [EARLIEST, MIDDLE], 2);
    expect(played.result.legal).toBe(true);
    return { before, after: played.state };
  }

  it('restores the previous stack and the whole hand in one undo, then replays the batch', () => {
    const { before, after } = batchPlay();
    expect(after.hand).toEqual([]);
    // Strength descending: Diarmait (2) above Ruaidrí (1) since the balance
    // pass (RISE-0MVPZ33MJ002CRJC) cut Ruaidrí from 3.
    expect(stackMembers(after.board, 2, 'player').map((member) => member.spiritId)).toEqual([
      EARLIEST,
      MIDDLE,
    ]);

    const applied: RisingState[] = [];
    const animated: string[] = [];
    const host = {
      applyState: (state: RisingState) => applied.push(state),
      animatePlacement: (spiritId: string) => animated.push(spiritId),
    } as unknown as ConstructorParameters<typeof PlaceSpiritCommand>[0];

    const manager = new UndoRedoManager();
    manager.execute(new PlaceSpiritCommand(host, before, after, [
      { spiritId: MIDDLE, source: { x: 100, y: 600 } },
      { spiritId: EARLIEST, source: { x: 240, y: 600 } },
    ]));
    // One command, one state swap, and every card of the batch animated.
    expect(applied[applied.length - 1]).toEqual(after);
    expect(animated).toEqual([MIDDLE, EARLIEST]);

    manager.undo();
    const undone = applied[applied.length - 1]!;
    expect(undone).toEqual(before);
    expect(undone.hand).toEqual([EARLIEST, MIDDLE]);
    expect(stackMembers(undone.board, 2, 'player')).toEqual([]);

    manager.redo();
    const redone = applied[applied.length - 1]!;
    expect(redone.hand).toEqual([]);
    // Strength descending (Diarmait 2 above Ruaidrí 1 since the balance pass).
    expect(stackMembers(redone.board, 2, 'player').map((member) => member.spiritId)).toEqual([
      EARLIEST,
      MIDDLE,
    ]);
  });
});

// ── AC2: one undo step for an inside-hand reorder (RISE-0MWCQ9MFQ00532WH) ──
//
// A reorder is its own `UndoRedoManager` command: one undo restores the
// previous order and one redo reapplies it, with every other field of the state
// untouched. Hand order is not in the transcript/event-log vocabulary, so the
// command emits no transcript event; the order it writes is the model's
// `hand`, which is what the save layer persists.

describe('The Rising — ReorderHandCommand undo/redo (RISE-0MWCQ9MFQ00532WH AC2)', () => {
  function reorderFarmer(from: number, to: number) {
    const before = sessionState({ hand: [EARLIEST, MIDDLE, LATEST] });
    const result = reorderHand(before.hand, from, to);
    const after: RisingState = { ...before, hand: result.hand };
    return { before, after, result };
  }

  function appliedHost() {
    const applied: RisingState[] = [];
    const host = {
      applyState: (state: RisingState) => applied.push(state),
      animatePlacement: vi.fn(),
    } as unknown as ConstructorParameters<typeof ReorderHandCommand>[0];
    return { host, applied };
  }

  it('names the moved card in its description', () => {
    const { before, after, result } = reorderFarmer(0, 2);
    const { host } = appliedHost();
    const command = new ReorderHandCommand(host, before, after, result.movedCardId!);
    expect(command.description).toBe(`Move ${EARLIEST} within hand`);
  });

  it('restores the previous order on undo and reapplies it on redo', () => {
    const { before, after } = reorderFarmer(0, 2);
    expect(after.hand).toEqual([MIDDLE, LATEST, EARLIEST]);

    const { host, applied } = appliedHost();
    const manager = new UndoRedoManager();
    manager.execute(new ReorderHandCommand(host, before, after, EARLIEST));
    expect(applied[applied.length - 1]).toEqual(after);
    expect(applied[applied.length - 1].hand).toEqual([MIDDLE, LATEST, EARLIEST]);

    manager.undo();
    const undone = applied[applied.length - 1];
    expect(undone).toEqual(before);
    expect(undone.hand).toEqual([EARLIEST, MIDDLE, LATEST]);

    manager.redo();
    const redone = applied[applied.length - 1];
    expect(redone).toEqual(after);
    expect(redone.hand).toEqual([MIDDLE, LATEST, EARLIEST]);
  });

  it('pushes exactly one command onto the undo stack', () => {
    const { before, after } = reorderFarmer(1, 0);
    const { host } = appliedHost();

    const manager = new UndoRedoManager();
    manager.execute(new ReorderHandCommand(host, before, after, MIDDLE));
    expect(manager.undoSize).toBe(1);

    manager.undo();
    expect(manager.canUndo()).toBe(false);
  });

  it('leaves every other state field untouched', () => {
    const { before, after } = reorderFarmer(2, 0);
    expect(after).toEqual({ ...before, hand: [LATEST, EARLIEST, MIDDLE] });
  });

  it('records the order through the state the save layer persists', () => {
    const { after } = reorderFarmer(0, 1);
    const roundTripped = deserializeRisingStateVersioned(serializeRisingStateVersioned(after));
    expect(roundTripped.hand).toEqual([MIDDLE, EARLIEST, LATEST]);
  });

  it('reports moved: false for an own-slot release so the caller records no command', () => {
    const before = sessionState({ hand: [EARLIEST, MIDDLE, LATEST] });
    const result = reorderHand(before.hand, 1, 1);
    expect(result.moved).toBe(false);
    expect(result.hand).toEqual(before.hand);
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
    const state = sessionState({ turn: 4, playerVp: 3, adversaryVp: 2 });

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
    const state = sessionState({ turn: 4, playerVp: 3, adversaryVp: 2 });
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
