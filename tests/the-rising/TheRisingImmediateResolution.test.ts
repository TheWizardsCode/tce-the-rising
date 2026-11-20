/**
 * 1916: The Rising — immediate-resolution fold (progressiveFaceOff).
 *
 * The pure layer of the immediate cadence is split in two:
 *
 *   - {@link resolveImmediateFaceOffs} (TheRisingRules) decides every cascade
 *     step from a {@link LoopBoard};
 *   - the `resolve-slot` / `shift-timeline` events (TheRisingState) fold one
 *     decided step into a {@link RisingState}.
 *
 * `foldImmediateResolution` is the single composition of the two, so a caller
 * (in particular the turn controller) cannot fold the steps by hand and get it
 * subtly wrong. RISE-0MVNABLJG000FLRQ is the regression gate: a card a
 * resolution removed must **never** come back — not on the next placement, not
 * on a repaint, not through a checkpoint round-trip.
 *
 * The suites here assert observable behaviour through the public API only: a
 * board state in, a board state out, plus the legality of a subsequent
 * placement.
 *
 * @module tests/the-rising/TheRisingImmediateResolution.test
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BOARD_SLOT_COUNT,
  RISING_STATE_VERSION,
  createInitialState,
  deserializeRisingState,
  serializeRisingState,
  stackMembers,
  topOfStack,
  transition,
  type FaceOffDirection,
  type RisingState,
} from '../../src/TheRisingState';
import {
  evaluateMatchOutcome,
  evaluateProgressiveEndCondition,
  foldImmediateResolution,
  resolveBoardFaceOffs,
  resolveImmediateFaceOffs,
  stateBoardToLoopBoard,
  type BoardCard,
  type BoardSide,
  type ImmediateFaceOffResolution,
  type ImmediateFaceOffStep,
  type ImmediatePlacement,
  type LoopBoard,
  type MatchOutcome,
  type ProgressiveEndConditionEvaluation,
} from '../../src/TheRisingRules';
import { TheRisingTranscriptRecorder, type TheRisingTranscriptEvent } from '../../src/TheRisingTranscript';
import { createAttritionRng } from '../../src/TheRisingAttrition';
import {
  getFaceOffSupportSweep,
  resetFaceOffSupportSweepOverride,
  setFaceOffSupportSweepOverride,
} from '../../src/TheRisingSupportSweep';
import {
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
  type ProgressionMechanic,
} from '../../src/TheRisingProgression';
import { zoneCensus, zoneViolations } from './risingMatchHarness';
import { buildAttritionBoard } from './attritionFixtures';
import { pinLegacyAttrition } from './attritionConditioning';
import { pinLegacySupportSweep } from './supportSweepConditioning';
import { pinLegacyLoserAttenuation } from './loserAttenuationConditioning';
import { pinLegacySlotZeroShift } from './slot0ShiftConditioning';

// The legacy (pre-attrition-default) ruleset is pinned per spec; each attrition
// spec passes an explicit `attrition: true`, which wins over this default. See
// `attritionConditioning`.
pinLegacyAttrition();
pinLegacyLoserAttenuation();
// The whole file pins the slot-0 shift-left behaviour (both-card removal/VP,
// the left shift and the cascade) behind the flag override — the suite
// predates the slot-0 shift flag (RISE-0MWJ8K6TZ006UY94 AC3).
pinLegacySlotZeroShift();

// ── Fixtures ────────────────────────────────────────────────

/**
 * Richard de Clare, Strongbow — spirit, strength 3, dies 1176.
 *
 * The balance pass (RISE-0MVPZ33MJ002CRJC) cut Ruaidrí Ua Conchobair (the
 * previous strength-3 fixture) to strength 1, and these specs need a decisive
 * player win.
 */
const STRONG_SPIRIT = 'richard-de-clare-strongbow';
/**
 * The spirit the two-step cascade fixture fights with. John de Courcy (strength
 * 3, 1150–1219) survives the pass at strength 3 *and* can trade blows with the
 * strength-3 adversary the fixture pairs it against; Strongbow's own
 * counter-spirit cannot (that pairing voids the slot instead of resolving it).
 */
const CASCADE_SPIRIT = 'john-de-courcy';
/**
 * The spirit the tie specs pit against a strength-3 adversary: John de Courcy
 * (strength 3, d. 1219) both ties King John exactly and coexists with him, so
 * the slot resolves as a mutual destruction. Ruaidrí Ua Conchobair used to hold
 * this role; the balance pass (RISE-0MVPZ33MJ002CRJC) cut him to strength 1.
 */
const TIE_SPIRIT = 'john-de-courcy';
/** Diarmait Mac Murchada — strength 2, dies 1171. */
const WEAK_SPIRIT = 'diarmait-mac-murchada';
/** Strongbow — adversary, strength 2, dies 1176. */
const STRONG_ADVERSARY = 'strongbow';
/** King John — adversary, strength 3, dies 1216. */
const OTHER_ADVERSARY = 'king-john';
/** Aoife Mac Murrough — spirit, dies 1188 (a late-row placement). */
const LATE_SPIRIT = 'aoife-mac-murrough';

const PLAYER_ERA = 'norman-lordship';

/** An idle state with the given hands/board resources and empty decks. */
function stateWith(overrides: Partial<RisingState> = {}): RisingState {
  return {
    ...createInitialState({
      startingHand: [],
      adversaryHand: [],
      drawDeck: [],
      adversaryDeck: [],
    }),
    ...overrides,
  };
}

/** Place a player card directly on the board (test fixture only). */
function withPlayer(
  state: RisingState,
  slotIndex: number,
  spiritId: string,
  year: number,
): RisingState {
  const board = state.board.map((slot, index) =>
    index === slotIndex
      ? { ...slot, player: [{ spiritId, eraId: PLAYER_ERA, year }] }
      : slot,
  );
  return { ...state, board };
}

/** Place an adversary card directly on the board (test fixture only). */
function withAdversary(
  state: RisingState,
  slotIndex: number,
  adversaryId: string,
): RisingState {
  const board = state.board.map((slot, index) =>
    index === slotIndex
      ? { ...slot, adversary: [{ adversaryId, eraId: PLAYER_ERA }] }
      : slot,
  );
  return { ...state, board };
}

/** Every card id (either side) currently on a state's board. */
function boardCardIds(state: RisingState): string[] {
  return state.board.flatMap((_slot, index) => [
    ...stackMembers(state.board, index, 'player').map((member) => member.spiritId),
    ...stackMembers(state.board, index, 'adversary').map((member) => member.adversaryId),
  ]);
}

/** The slot a card occupies on a state's board, or `-1`. */
function slotOf(state: RisingState, cardId: string): number {
  return state.board.findIndex(
    (_slot, index) =>
      stackMembers(state.board, index, 'player').some(
        (member) => member.spiritId === cardId,
      ) ||
      stackMembers(state.board, index, 'adversary').some(
        (member) => member.adversaryId === cardId,
      ),
  );
}

/**
 * A board with a contested slot 0 the player wins, plus cards at slots 1–3
 * that survive (and shift) — the shape the reported defect was seen on.
 */
function contestedSlotZeroState(): RisingState {
  let state = stateWith({ phase: 'idle' });
  state = withPlayer(state, 0, STRONG_SPIRIT, 1116);
  state = withAdversary(state, 0, STRONG_ADVERSARY);
  state = withPlayer(state, 2, WEAK_SPIRIT, 1135);
  state = withAdversary(state, 3, OTHER_ADVERSARY);
  return state;
}

const SLOT_ZERO_PLACEMENT: ImmediatePlacement = { side: 'adversary', slotIndex: 0 };

// ── The fold ────────────────────────────────────────────────

describe('foldImmediateResolution — rules resolution into the state (progressiveFaceOff)', () => {
  // The cascade fixture places a supporting neighbour beside the slot-0
  // champion, so the legacy ruleset is pinned explicitly: a win removes only
  // the losing stack, never the supporter that broke the duel
  // (RISE-0MW3FPKKY004YDPM).
  pinLegacySupportSweep();

  it('folds a slot-0 both-card resolution: both cards leave, survivors compact to the front, VP accrues', () => {
    const before = contestedSlotZeroState();
    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(before),
      SLOT_ZERO_PLACEMENT,
    );

    const folded = foldImmediateResolution(before, resolution, 'player-play');

    // Both slot-0 cards are gone for good.
    expect(slotOf(folded.state, STRONG_SPIRIT)).toBe(-1);
    expect(slotOf(folded.state, STRONG_ADVERSARY)).toBe(-1);
    // The lowest surviving slot was slot 2 (slot 1 was empty), so the whole
    // leading gap closes: slot 2 → 0 and slot 3 → 1, leaving the front occupied.
    expect(slotOf(folded.state, WEAK_SPIRIT)).toBe(0);
    expect(slotOf(folded.state, OTHER_ADVERSARY)).toBe(1);
    expect(folded.state.board[0]).not.toEqual({ player: [], adversary: [] });
    expect(folded.state.board[BOARD_SLOT_COUNT - 1]).toEqual({ player: [], adversary: [] });
    // The winner scored both cards: the loser's strength (2) + its own (3).
    expect(folded.state.playerVp).toBe(5);
    expect(folded.state.adversaryVp).toBe(0);
    expect(folded.applied).toBe(resolution.steps.length);
    expect(folded.rejected).toBeNull();
  });

  it('folds a slot-0 tie: both cards leave, nobody scores, survivors still shift (RISE-0MVRMI9F0007HXBW)', () => {
    // The tie spirit (3) ties King John (3) at slot 0 — a mutual destruction.
    // The reducer accepts the two-card removal **with** the shift (the slot-0
    // tie shape) and the fold records a `null` loser.
    let before = stateWith({ phase: 'idle' });
    before = withPlayer(before, 0, TIE_SPIRIT, 1116);
    before = withAdversary(before, 0, OTHER_ADVERSARY);
    before = withPlayer(before, 2, WEAK_SPIRIT, 1135);
    before = withAdversary(before, 3, STRONG_ADVERSARY);

    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(before),
      SLOT_ZERO_PLACEMENT,
    );
    expect(resolution.steps[0]?.outcome).toBe('tie');

    const folded = foldImmediateResolution(before, resolution, 'player-play');

    expect(folded.rejected).toBeNull();
    expect(folded.applied).toBe(1);
    // Both tied cards are gone; the survivors compact to the front (slot 2 → 0,
    // slot 3 → 1).
    expect(slotOf(folded.state, TIE_SPIRIT)).toBe(-1);
    expect(slotOf(folded.state, OTHER_ADVERSARY)).toBe(-1);
    expect(slotOf(folded.state, WEAK_SPIRIT)).toBe(0);
    expect(slotOf(folded.state, STRONG_ADVERSARY)).toBe(1);
    // Nobody scored, and the record carries no winner and no loser.
    expect(folded.state.playerVp).toBe(0);
    expect(folded.state.adversaryVp).toBe(0);
    expect(folded.state.lastFaceOff).toMatchObject({
      slotIndex: 0,
      outcome: 'tie',
      loserRemoved: null,
      playerVp: 0,
      adversaryVp: 0,
    });
  });

  it('folds a non-zero tie without a shift (two removals, no VP) (RISE-0MVRMI9F0007HXBW)', () => {
    // A tied slot 2: both cards leave in one step, the board does not shift and
    // neither side scores. This is the reducer's non-shifting tie acceptance.
    let before = stateWith({ phase: 'idle' });
    before = withPlayer(before, 2, TIE_SPIRIT, 1116);
    before = withAdversary(before, 2, OTHER_ADVERSARY);

    const resolution = resolveImmediateFaceOffs(stateBoardToLoopBoard(before), {
      side: 'player',
      slotIndex: 2,
    });
    expect(resolution.steps[0]?.outcome).toBe('tie');

    const folded = foldImmediateResolution(before, resolution, 'player-play');

    expect(folded.rejected).toBeNull();
    expect(folded.applied).toBe(1);
    expect(slotOf(folded.state, TIE_SPIRIT)).toBe(-1);
    expect(slotOf(folded.state, OTHER_ADVERSARY)).toBe(-1);
    expect(folded.state.playerVp).toBe(0);
    expect(folded.state.adversaryVp).toBe(0);
    expect(folded.state.lastFaceOff).toMatchObject({
      slotIndex: 2,
      outcome: 'tie',
      loserRemoved: null,
    });
  });

  it('scopes removals to the resolving side (the player’s Ormond card survives)', () => {
    // A removal keyed on the raw id would also wipe the **other side's** card of
    // the same slug on an unrelated slot — the failure mode that made removed
    // cards come back (RISE-0MVNABLJG000FLRQ). The two Ormond figures no longer
    // share an id, so the pin proves the side scoping with the shipped data:
    // the adversary 1st Duke loses slot 0 while the player's 3rd Earl card on
    // slot 3 is untouched.
    const ORMOND_EARL = 'james-butler-ormond';
    const ORMOND_DUKE = 'james-butler-1st-duke-ormond';
    let state = stateWith({ phase: 'idle' });
    // Slot 0: a coexisting pair (1630–1691 vs 1610–1688) the player wins, so
    // the adversary 1st Duke is the removed loser.
    state = withPlayer(state, 0, 'richard-talbot-tyrconnell', 1630);
    state = withAdversary(state, 0, ORMOND_DUKE);
    // The player's own Ormond card (the 3rd Earl, 1359–1405) sits elsewhere and
    // is no part of this battle: it must survive the removal.
    state = withPlayer(state, 3, ORMOND_EARL, 1359);

    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(state),
      { side: 'player', slotIndex: 0 },
    );
    expect(resolution.steps).toHaveLength(1);
    const folded = foldImmediateResolution(state, resolution, 'player-play');
    expect(folded.rejected).toBeNull();

    // The player's Ormond card survives (slot 0 resolved with a shift, so the
    // lone survivor compacts from slot 3 to slot 0); the adversary's Ormond
    // card is gone.
    expect(
      topOfStack(folded.state.board, 0, 'player')?.spiritId,
      'the player card survives the shift',
    ).toBe(ORMOND_EARL);
    expect(
      folded.state.board.some((_slot, index) =>
        stackMembers(folded.state.board, index, 'adversary').some(
          (member) => member.adversaryId === ORMOND_DUKE,
        ),
      ),
    ).toBe(false);
  });

  it('never sweeps the other side when the losing id also names a player card', () => {
    // A shared spirit/adversary id no longer ships (`validateAdversaries`
    // rejects the collision as `id-collides-with-spirit`), but the removal must
    // stay side-scoped for any hypothetical board: a raw-id removal would sweep
    // the player's card of the loser's id along with the losing adversary
    // (RISE-0MVNABLJG000FLRQ).
    const COLLIDING = 'a-figure-on-both-sides';
    const board: LoopBoard = {
      cards: [
        // Slot 0: the player's 3 beats the adversary's 1 (a coexisting pair).
        { cardId: 'richard-talbot-tyrconnell', side: 'player', slotIndex: 0, stackIndex: 0, strength: 3, birthYear: 1630, deathYear: 1691 },
        { cardId: COLLIDING, side: 'adversary', slotIndex: 0, stackIndex: 0, strength: 1, birthYear: 1610, deathYear: 1688 },
        // Slot 3: the player's own card of the loser's id (different dates).
        { cardId: COLLIDING, side: 'player', slotIndex: 3, stackIndex: 0, strength: 2, birthYear: 1359, deathYear: 1405 },
      ],
    };
    const resolution = resolveImmediateFaceOffs(board, { side: 'player', slotIndex: 0 });
    expect(resolution.steps).toHaveLength(1);
    expect(resolution.steps[0].loserCardId).toBe(COLLIDING);
    expect(resolution.steps[0].loser).toBe('adversary');

    // The adversary copy is gone; the player's card of the same id on slot 3
    // survives and compacts to slot 0 (the whole leading gap closes).
    const survivors = resolution.board.cards;
    expect(survivors).toHaveLength(1);
    expect(survivors[0]).toMatchObject({ side: 'player', slotIndex: 0, cardId: COLLIDING });
  });

  it('never mutates the state it folds into', () => {
    const before = contestedSlotZeroState();
    const snapshot = JSON.parse(JSON.stringify(before)) as RisingState;
    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(before),
      SLOT_ZERO_PLACEMENT,
    );

    foldImmediateResolution(before, resolution, 'player-play');

    expect(JSON.parse(JSON.stringify(before))).toEqual(snapshot);
  });

  it('is a no-op that returns the input state when nothing resolved', () => {
    const before = stateWith({ phase: 'idle' });
    const resolution = resolveImmediateFaceOffs(stateBoardToLoopBoard(before), {
      side: 'player',
      slotIndex: 2,
    });

    const folded = foldImmediateResolution(before, resolution, 'player-play');

    expect(folded.applied).toBe(0);
    expect(folded.rejected).toBeNull();
    expect(folded.state).toBe(before);
  });

  it('reports the first rejected step instead of silently folding nothing', () => {
    // A resolution recording a card that is not on the board is rejected by
    // `resolve-slot`; the fold must surface it rather than claim success.
    const before = contestedSlotZeroState();
    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(before),
      SLOT_ZERO_PLACEMENT,
    );
    const tampered = {
      ...resolution,
      steps: resolution.steps.map((step) => ({
        ...step,
        playerId: WEAK_SPIRIT,
      })),
    };

    const folded = foldImmediateResolution(before, tampered, 'player-play');

    expect(folded.applied).toBe(0);
    expect(folded.rejected).not.toBeNull();
    expect(folded.state).toBe(before);
  });
});

// ── Leading-gap compaction (RISE-0MW0VSK2Z0082YMF) ──────────
//
// A slot-0 resolution removes both slot-0 stacks. The surviving row must then
// be compacted to the front by the **whole** leading gap — not a fixed one
// slot — so `board[0]` is occupied whenever any card remains. The rules
// resolution and the `shift-timeline` fold must agree exactly, which is why the
// same `timelineShiftDistance` helper drives both.

describe('timeline shift compacts to the first occupied slot (RISE-0MW0VSK2Z0082YMF)', () => {
  pinLegacySupportSweep();

  /**
   * A board with a won slot-0 contest plus one player survivor at `survivorSlot`
   * (its leading gap), and nothing else.
   */
  function slotZeroWithSurvivorAt(survivorSlot: number): RisingState {
    let state = stateWith({ phase: 'idle' });
    state = withPlayer(state, 0, STRONG_SPIRIT, 1116);
    state = withAdversary(state, 0, STRONG_ADVERSARY);
    if (survivorSlot >= 1) {
      state = withPlayer(state, survivorSlot, WEAK_SPIRIT, 1135);
    }
    return state;
  }

  for (const gap of [1, 2, 3] as const) {
    it(`closes a leading gap of ${gap} slot(s): the survivor lands at slot 0`, () => {
      const before = slotZeroWithSurvivorAt(gap);
      const resolution = resolveImmediateFaceOffs(
        stateBoardToLoopBoard(before),
        SLOT_ZERO_PLACEMENT,
      );

      // The rules resolution compacts the survivor to slot 0 …
      expect(resolution.steps).toHaveLength(1);
      expect(resolution.steps[0]!.shifted).toBe(true);
      expect(resolution.steps[0]!.bothCardVp).toBe(true);
      expect(resolution.board.cards.map((card) => [card.cardId, card.slotIndex])).toEqual([
        [WEAK_SPIRIT, 0],
      ]);

      // … and the fold lands exactly the same board.
      const folded = foldImmediateResolution(before, resolution, 'player-play');
      expect(folded.rejected).toBeNull();
      expect(slotOf(folded.state, WEAK_SPIRIT)).toBe(0);
      expect(folded.state.board[0]).not.toEqual({ player: [], adversary: [] });
      // The top `gap` slots are empty (the row is the same length).
      for (let slot = 1; slot < gap; slot += 1) {
        expect(folded.state.board[slot], `slot ${slot} is empty`).toEqual({
          player: [],
          adversary: [],
        });
      }
      expect(folded.state.board).toHaveLength(BOARD_SLOT_COUNT);
    });
  }

  it('is a no-op on an empty board (nothing to compact, no crash)', () => {
    const before = slotZeroWithSurvivorAt(0);
    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(before),
      SLOT_ZERO_PLACEMENT,
    );

    const step = resolution.steps[0]!;
    expect(step.shifted).toBe(true);
    expect([...step.removedCardIds].sort()).toEqual(
      [STRONG_SPIRIT, STRONG_ADVERSARY].sort(),
    );
    expect(resolution.board.cards).toEqual([]);

    const folded = foldImmediateResolution(before, resolution, 'player-play');
    expect(folded.rejected).toBeNull();
    expect(folded.state.board).toEqual(
      Array.from({ length: BOARD_SLOT_COUNT }, () => ({ player: [], adversary: [] })),
    );
    // One further shift on the empty board changes nothing.
    const again = transition(folded.state, { type: 'shift-timeline' });
    expect(again.result.legal).toBe(true);
    expect(again.state.board).toEqual(folded.state.board);
  });

  it('the no-gap regression still shifts the whole row by exactly one slot', () => {
    // The survivors start at slot 1 (there is no extra leading gap after the
    // vacated slot 0), so every card moves exactly one slot and slot 1 keeps
    // its relative position to slot 2.
    let before = stateWith({ phase: 'idle' });
    before = withPlayer(before, 0, STRONG_SPIRIT, 1116);
    before = withAdversary(before, 0, STRONG_ADVERSARY);
    before = withPlayer(before, 1, WEAK_SPIRIT, 1135);
    before = withAdversary(before, 2, OTHER_ADVERSARY);

    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(before),
      SLOT_ZERO_PLACEMENT,
    );
    const folded = foldImmediateResolution(before, resolution, 'player-play');

    expect(folded.rejected).toBeNull();
    expect(slotOf(folded.state, WEAK_SPIRIT)).toBe(0);
    expect(slotOf(folded.state, OTHER_ADVERSARY)).toBe(1);
    // The rules board agrees with the folded state.
    expect(resolution.board.cards.map((card) => [card.cardId, card.slotIndex])).toEqual([
      [WEAK_SPIRIT, 0],
      [OTHER_ADVERSARY, 1],
    ]);
    // The both-card award and removal policy are unchanged by the compaction.
    expect(folded.state.playerVp).toBe(5);
    expect(slotOf(folded.state, STRONG_SPIRIT)).toBe(-1);
    expect(slotOf(folded.state, STRONG_ADVERSARY)).toBe(-1);
  });
});

// ── The invariant: a removed card never comes back ──────────

describe('removed cards stay removed (RISE-0MVNABLJG000FLRQ)', () => {
  it('a removed card never re-appears when the next card is placed', () => {
    let state = stateWith({
      phase: 'idle',
      hand: [WEAK_SPIRIT],
    });
    state = withPlayer(state, 0, STRONG_SPIRIT, 1116);
    state = withAdversary(state, 0, STRONG_ADVERSARY);

    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(state),
      SLOT_ZERO_PLACEMENT,
    );
    const folded = foldImmediateResolution(state, resolution, 'player-play');
    expect(folded.rejected).toBeNull();
    // The reported shape: both slot-0 cards removed, leaving the board empty.
    expect(boardCardIds(folded.state)).not.toContain(STRONG_SPIRIT);
    expect(boardCardIds(folded.state)).not.toContain(STRONG_ADVERSARY);

    // Now the "first card placed afterwards": the removed cards must stay gone.
    // The resolved board is empty, so the placement is ordering-legal and only
    // the persistence of the removals is under test here.
    const placed = transition(folded.state, {
      type: 'place-spirit',
      slotIndex: 3,
      placement: { spiritId: WEAK_SPIRIT, eraId: PLAYER_ERA, year: 1135 },
    }).state;

    expect(
      placed.board.some((_slot, index) =>
        stackMembers(placed.board, index, 'player').some(
          (member) => member.spiritId === WEAK_SPIRIT,
        ),
      ),
    ).toBe(true);
    expect(boardCardIds(placed)).not.toContain(STRONG_SPIRIT);
    expect(boardCardIds(placed)).not.toContain(STRONG_ADVERSARY);
  });

  it('a removed card never comes back across a chain of later placements', () => {
    // The bug's reported shape, over a whole sequence: every card a resolution
    // removed must stay off the board no matter what is placed afterwards.
    let state = stateWith({ phase: 'idle', hand: [WEAK_SPIRIT, LATE_SPIRIT] });
    state = withPlayer(state, 0, STRONG_SPIRIT, 1116);
    state = withAdversary(state, 0, STRONG_ADVERSARY);

    const removedIds = new Set<string>();

    // Turn 1: the slot-0 battle resolves and both cards leave forever, leaving
    // the board empty (so the later placements are ordering-legal).
    let resolution = resolveImmediateFaceOffs(stateBoardToLoopBoard(state), SLOT_ZERO_PLACEMENT);
    for (const step of resolution.steps) {
      for (const id of step.removedCardIds) removedIds.add(id);
    }
    let folded = foldImmediateResolution(state, resolution, 'player-play');
    expect(folded.rejected).toBeNull();
    state = folded.state;

    // Turn 2: a later placement on the resolved board.
    let placed = transition(state, {
      type: 'place-spirit',
      slotIndex: 3,
      placement: { spiritId: WEAK_SPIRIT, eraId: PLAYER_ERA, year: 1135 },
    }).state;
    for (const id of removedIds) {
      expect(boardCardIds(placed)).not.toContain(id);
    }
    expect(slotOf(placed, WEAK_SPIRIT)).toBe(3);
    state = placed;

    // Turn 3: a second later placement, further right on the same timeline.
    const second = transition(state, {
      type: 'place-spirit',
      slotIndex: 4,
      placement: { spiritId: LATE_SPIRIT, eraId: PLAYER_ERA, year: 1145 },
    });
    expect(second.result.legal).toBe(true);
    placed = second.state;
    for (const id of removedIds) {
      expect(boardCardIds(placed)).not.toContain(id);
    }

    // Turn 4: a repaint rebuilds the board from the settled state — the last
    // resurrection hazard. The removed cards are not in the rebuilt board.
    const repainted = stateBoardToLoopBoard(placed);
    const repaintedIds = repainted.cards.map((card) => card.cardId);
    for (const id of removedIds) {
      expect(repaintedIds).not.toContain(id);
    }
    expect(slotOf(placed, WEAK_SPIRIT)).toBe(3);
    expect(slotOf(placed, LATE_SPIRIT)).toBe(4);
  });

  it('a removed card never returns via a later timeline shift or a board-resolution repaint', () => {
    let state = stateWith({ phase: 'idle' });
    state = withPlayer(state, 0, STRONG_SPIRIT, 1116);
    state = withAdversary(state, 0, STRONG_ADVERSARY);
    state = withPlayer(state, 2, WEAK_SPIRIT, 1135);

    const resolution = resolveImmediateFaceOffs(stateBoardToLoopBoard(state), SLOT_ZERO_PLACEMENT);
    let folded = foldImmediateResolution(state, resolution, 'player-play');
    expect(folded.rejected).toBeNull();
    expect(boardCardIds(folded.state)).not.toContain(STRONG_SPIRIT);

    // The fold already compacted the lone survivor to slot 0, so a further
    // shift is rejected (slot 0 is occupied) and the card stays at the front:
    // the removed card stays gone either way.
    const shifted = transition(folded.state, { type: 'shift-timeline' });
    expect(shifted.result.legal).toBe(false);
    expect(slotOf(shifted.state, WEAK_SPIRIT)).toBe(0);
    expect(boardCardIds(shifted.state)).not.toContain(STRONG_SPIRIT);
    expect(boardCardIds(shifted.state)).not.toContain(STRONG_ADVERSARY);

    // A repaint rebuilds the board from the settled state (exactly what the
    // renderer does via `stateBoardToLoopBoard`): a stale copy of the removed
    // card must not repopulate the slots.
    const repainted = stateBoardToLoopBoard(shifted.state);
    expect(repainted.cards.map((card) => card.cardId)).not.toContain(STRONG_SPIRIT);
    expect(repainted.cards.map((card) => card.cardId)).not.toContain(STRONG_ADVERSARY);
  });

  it('a removed card stays removed across a save/load round-trip and a later placement', () => {
    let state = stateWith({ phase: 'idle', hand: [WEAK_SPIRIT] });
    state = withPlayer(state, 0, STRONG_SPIRIT, 1116);
    state = withAdversary(state, 0, STRONG_ADVERSARY);
    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(state),
      SLOT_ZERO_PLACEMENT,
    );
    const folded = foldImmediateResolution(state, resolution, 'player-play');

    const restored = deserializeRisingState(serializeRisingState(folded.state));
    expect(restored.board).toEqual(folded.state.board);
    expect(boardCardIds(restored)).not.toContain(STRONG_SPIRIT);
    expect(boardCardIds(restored)).not.toContain(STRONG_ADVERSARY);

    const placed = transition(restored, {
      type: 'place-spirit',
      slotIndex: 3,
      placement: { spiritId: WEAK_SPIRIT, eraId: PLAYER_ERA, year: 1135 },
    }).state;
    expect(boardCardIds(placed)).not.toContain(STRONG_SPIRIT);
    expect(boardCardIds(placed)).not.toContain(STRONG_ADVERSARY);
  });
});

// ── instantFaceOff disposal (RISE-0MVPXOACP002W94Z, parent AC3/AC4) ──
//
// These are the **specification** of the third mechanic's disposal rule
// (parent RISE-0MVN2V6YO002AHL4 AC3/AC4), authored ahead of the implementation
// item that makes them green — RISE-0MVPXOBPI002AS34 (the shared disposal
// policy). Under `instantFaceOff` **every** resolved card leaves the board: the
// losing card to its owner's face-up discard pile and the winning card to the
// **bottom** of its owner's draw deck, so the winner can be drawn and replayed
// later. `progressiveFaceOff` keeps today's disposal (resolved cards leave play
// with no zone bookkeeping), which the regression spec at the bottom pins.
//
// The specs were authored as `it.fails` while the disposal was unimplemented
// (Vitest's expected-failure marker, the repo's test-first precedent
// RISE-0MV5QQZDD00112QN, RISE-0MVOIYA7M005Q5VK). RISE-0MVPXOBPI002AS34 lands
// the disposal policy, so they are plain `it` specs now; the shipped-mechanic
// regression spec at the bottom stays green before and after.

describe('instantFaceOff disposal — both resolved cards leave the board (AC3)', () => {
  // The legacy ruleset is pinned: the cascade and slot-0 wipe fixtures below
  // carry supporting neighbours, which a face-off never removed before the
  // support sweep (RISE-0MW3FPKKY004YDPM).
  pinLegacySupportSweep();
  beforeEach(() => {
    setProgressionMechanicOverride('instantFaceOff');
  });
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it(
    'sends a slot-0 loser to its owner’s discard and its winner to the bottom of its owner’s deck',
    () => {
      // Slot 0: ruaidrí (3) beats Strongbow (2) — a slot-0 both-card resolution.
      const before = withPlayer(
        withAdversary(
          stateWith({ phase: 'idle', drawDeck: [LATE_SPIRIT], adversaryDeck: [] }),
          0,
          STRONG_ADVERSARY,
        ),
        0,
        STRONG_SPIRIT,
        1116,
      );

      const folded = foldImmediateResolution(
        before,
        resolveImmediateFaceOffs(stateBoardToLoopBoard(before), SLOT_ZERO_PLACEMENT),
        'player-play',
      );
      expect(folded.rejected).toBeNull();

      // The loser is in its owner's face-up discard pile…
      expect(folded.state.adversaryDiscard).toContain(STRONG_ADVERSARY);
      expect(folded.state.playerDiscard).toEqual([]);
      // …and the winner is appended to the bottom of its owner's deck, leaving
      // the pre-existing deck order untouched (nothing is shuffled).
      expect(folded.state.drawDeck).toEqual([LATE_SPIRIT, STRONG_SPIRIT]);
      expect(folded.state.adversaryDeck).toEqual([]);
      // Neither card is on the board any more.
      expect(boardCardIds(folded.state)).not.toContain(STRONG_SPIRIT);
      expect(boardCardIds(folded.state)).not.toContain(STRONG_ADVERSARY);
    },
  );

  it(
    'on a non-slot-0 slot sends the loser to the discard and the winner to the deck bottom, leaving the slot empty',
    () => {
      // Slot 2: Aoife (1) loses to Strongbow (2), who coexists with her
      // (1145–1188 vs 1130–1176). No shift is involved. Henry II used to lose
      // this contest for the player's side before the balance pass
      // (RISE-0MVPZ33MJ002CRJC) cut him to strength 1.
      const before = withPlayer(
        withAdversary(
          stateWith({ phase: 'idle', drawDeck: [], adversaryDeck: ['maud-gonne'] }),
          2,
          STRONG_ADVERSARY,
        ),
        2,
        LATE_SPIRIT,
        1145,
      );

      const folded = foldImmediateResolution(
        before,
        resolveImmediateFaceOffs(stateBoardToLoopBoard(before), {
          side: 'player',
          slotIndex: 2,
        }),
        'player-play',
      );
      expect(folded.rejected).toBeNull();

      // The player's losing card is discarded; the adversary's winning card goes
      // to the bottom of the adversary deck (the pre-existing order untouched).
      expect(folded.state.playerDiscard).toContain(LATE_SPIRIT);
      expect(folded.state.adversaryDiscard).toEqual([]);
      expect(folded.state.adversaryDeck).toEqual(['maud-gonne', STRONG_ADVERSARY]);
      expect(folded.state.drawDeck).toEqual([]);
      // Both cards left, so the resolved non-zero slot is empty and no shift
      // happened (every other slot keeps its card).
      expect(folded.state.board[2]).toEqual({ player: [], adversary: [] });
      expect(folded.state.board[0]).toEqual(before.board[0]);
      expect(folded.state.board[4]).toEqual(before.board[4]);
    },
  );

  it(
    'records both destinations per cascade step, keeping each resolved card in exactly one zone',
    () => {
      // Slots 0 and 1 are both contested and both pairs coexisted, so step 1
      // resolves slot 0 (base strengths 3–3, but the player's adjacent helper
      // breaks the duel 4–3: the placed card now wins outright instead of the
      // retired "a tie is a player win" mapping — RISE-0MVRMI7GR006QH44), the
      // shift brings the slot-1 pair onto slot 0, and step 2 resolves that pair
      // in the same call.
      let before = stateWith({
        phase: 'idle',
        drawDeck: ['hugh-de-lacy'],
        adversaryDeck: ['henry-ii'],
      });
      before = withPlayer(before, 0, CASCADE_SPIRIT, 1116);
      before = withAdversary(before, 0, OTHER_ADVERSARY);
      before = withPlayer(before, 1, LATE_SPIRIT, 1145);
      before = withAdversary(before, 1, STRONG_ADVERSARY);

      const resolution = resolveImmediateFaceOffs(
        stateBoardToLoopBoard(before),
        SLOT_ZERO_PLACEMENT,
      );
      expect(resolution.steps, 'both contested pairs resolve').toHaveLength(2);

      // Fold the resolution one step at a time (by folding each prefix), so the
      // per-step destination of step 1 is observable before step 2 runs.
      const afterStep = (count: number) =>
        foldImmediateResolution(
          before,
          { ...resolution, steps: resolution.steps.slice(0, count) },
          'player-play',
        );

      // Step 1: the player wins slot 0, so King John is discarded and the
      // player's champion is appended below the card already in the deck.
      const first = afterStep(1);
      expect(first.rejected).toBeNull();
      expect(first.state.adversaryDiscard).toEqual([OTHER_ADVERSARY]);
      expect(first.state.drawDeck).toEqual(['hugh-de-lacy', CASCADE_SPIRIT]);
      expect(boardCardIds(first.state)).not.toContain(CASCADE_SPIRIT);
      expect(boardCardIds(first.state)).not.toContain(OTHER_ADVERSARY);

      // Step 2: the adversary wins the cascaded slot 0, so Aoife is discarded
      // and Strongbow is appended below the card in the adversary deck.
      const second = afterStep(2);
      expect(second.rejected).toBeNull();
      expect(second.state.playerDiscard).toEqual([LATE_SPIRIT]);
      expect(second.state.adversaryDiscard).toEqual([OTHER_ADVERSARY]);
      expect(second.state.adversaryDeck).toEqual(['henry-ii', STRONG_ADVERSARY]);
      expect(second.state.drawDeck).toEqual(['hugh-de-lacy', CASCADE_SPIRIT]);

      // The zone invariant: every resolved card is in exactly one zone — never
      // on the board and in a deck/discard at the same time.
      expect(zoneViolations(second.state)).toEqual([]);
      expect(boardCardIds(second.state)).toEqual([]);
      const census = zoneCensus(second.state);
      expect(census.get(`player:${CASCADE_SPIRIT}`)).toEqual(['deck']);
      expect(census.get(`adversary:${OTHER_ADVERSARY}`)).toEqual(['discard']);
      expect(census.get(`player:${LATE_SPIRIT}`)).toEqual(['discard']);
      expect(census.get(`adversary:${STRONG_ADVERSARY}`)).toEqual(['deck']);
    },
  );

  it(
    'survives a save/load round-trip with the new zone contents and no state-version bump',
    () => {
      const before = withPlayer(
        withAdversary(
          stateWith({ phase: 'idle', drawDeck: [LATE_SPIRIT], adversaryDeck: [] }),
          0,
          STRONG_ADVERSARY,
        ),
        0,
        STRONG_SPIRIT,
        1116,
      );
      const folded = foldImmediateResolution(
        before,
        resolveImmediateFaceOffs(stateBoardToLoopBoard(before), SLOT_ZERO_PLACEMENT),
        'player-play',
      );

      const restored = deserializeRisingState(serializeRisingState(folded.state));

      // The deck-bottom winner and the discarded loser both survive as the
      // existing arrays — so the disposal added no new persisted field and
      // needed no bump of its own (the version is 7 for the key-moments deck
      // plumbing, RISE-0MWJ74HWP002J54C).
      expect(restored.drawDeck).toEqual(folded.state.drawDeck);
      expect(restored.adversaryDiscard).toEqual(folded.state.adversaryDiscard);
      expect(restored.drawDeck[restored.drawDeck.length - 1]).toBe(STRONG_SPIRIT);
      expect(restored.adversaryDiscard).toContain(STRONG_ADVERSARY);
      expect(RISING_STATE_VERSION, 'the disposal must not bump the state version').toBe(7);
      expect(restored.version).toBe(RISING_STATE_VERSION);
    },
  );

  it('leaves the shipped mechanic’s disposal unchanged (resolved cards leave play with no zone record)', () => {
    // Regression gate (parent AC5): RISE-0MVPXOACP002W94Z must not change what
    // `progressiveFaceOff` does with a resolved card. This spec is green before
    // and after the `instantFaceOff` disposal lands — so it re-pins the shipped
    // mechanic for its own run (it lives inside the `instantFaceOff` describe,
    // whose `beforeEach` pins the instant override; the `afterEach` restores it).
    setProgressionMechanicOverride('progressiveFaceOff');
    const before = withPlayer(
      withAdversary(
        stateWith({ phase: 'idle', drawDeck: [LATE_SPIRIT], adversaryDeck: [LATE_SPIRIT] }),
        0,
        STRONG_ADVERSARY,
      ),
      0,
      STRONG_SPIRIT,
      1116,
    );

    const folded = foldImmediateResolution(
      before,
      resolveImmediateFaceOffs(stateBoardToLoopBoard(before), SLOT_ZERO_PLACEMENT),
      'player-play',
    );

    expect(folded.rejected).toBeNull();
    // Both deck orders and both discard piles are untouched.
    expect(folded.state.drawDeck).toEqual([LATE_SPIRIT]);
    expect(folded.state.adversaryDeck).toEqual([LATE_SPIRIT]);
    expect(folded.state.playerDiscard).toEqual([]);
    expect(folded.state.adversaryDiscard).toEqual([]);
    // The cards still left the board — the change is only *where they went*.
    expect(boardCardIds(folded.state)).not.toContain(STRONG_SPIRIT);
    expect(boardCardIds(folded.state)).not.toContain(STRONG_ADVERSARY);
  });
});

// ── Stacked slots fold whole stacks (RISE-0MVSRUDWZ001OST1) ──────────────
//
// The immediate cadence resolves a **stack** per side: the arithmetic sums the
// members' base strengths, the loser scores the losing stack's summed base
// strength, and the losing stack leaves the board **whole**. The fold must
// apply exactly that — no member of a losing stack may survive, and a slot-0
// shift must clear every member of both stacks.

/** Diarmait (strength 2) and Aoife (strength 1): contemporary, sum 3. */
const stackingPlayerMembers = [WEAK_SPIRIT, LATE_SPIRIT];
/** Strongbow and William Marshal: contemporary adversaries, sum 4. */
const stackingAdversaryMembers = [STRONG_ADVERSARY, 'william-marshal'];

/** Place a player **stack** at a slot, bottom to top (test fixture only). */
function withPlayerStack(
  state: RisingState,
  slotIndex: number,
  spiritIds: readonly string[],
): RisingState {
  const board = state.board.map((slot, index) =>
    index === slotIndex
      ? {
          ...slot,
          player: spiritIds.map((spiritId) => ({ spiritId, eraId: PLAYER_ERA, year: 1100 })),
        }
      : slot,
  );
  return { ...state, board };
}

/** Place an adversary **stack** at a slot, bottom to top (test fixture only). */
function withAdversaryStack(
  state: RisingState,
  slotIndex: number,
  adversaryIds: readonly string[],
): RisingState {
  const board = state.board.map((slot, index) =>
    index === slotIndex
      ? {
          ...slot,
          adversary: adversaryIds.map((adversaryId) => ({ adversaryId, eraId: PLAYER_ERA })),
        }
      : slot,
  );
  return { ...state, board };
}

describe('stacked immediate resolution removes the whole losing stack (RISE-0MVSRUDWZ001OST1)', () => {
  it('sums the stacks, scores the losing stack’s summed base strength and clears every losing member', () => {
    // Slot 2: the player's [2,1] (sum 3) loses to the adversary's [2,2] (sum 4).
    const before = withAdversaryStack(
      withPlayerStack(stateWith({ phase: 'idle' }), 2, stackingPlayerMembers),
      2,
      stackingAdversaryMembers,
    );

    const resolution = resolveImmediateFaceOffs(stateBoardToLoopBoard(before), {
      side: 'player',
      slotIndex: 2,
    });
    expect(resolution.steps).toHaveLength(1);
    expect(resolution.steps[0]).toMatchObject({
      playerBaseStrength: 3,
      adversaryBaseStrength: 4,
      playerTotal: 3,
      adversaryTotal: 4,
      winner: 'adversary',
      adversaryVp: 3, // the losing stack's summed base strength
      shifted: false,
    });

    const folded = foldImmediateResolution(before, resolution, 'player-play');
    expect(folded.rejected).toBeNull();
    expect(folded.state.adversaryVp).toBe(3);

    // The losing stack left whole…
    expect(boardCardIds(folded.state)).toEqual([...stackingAdversaryMembers]);
    expect(stackMembers(folded.state.board, 2, 'player')).toEqual([]);
    // …and the winning stack is untouched, order preserved.
    expect(
      stackMembers(folded.state.board, 2, 'adversary').map((member) => member.adversaryId),
    ).toEqual([...stackingAdversaryMembers]);
    // The record carries both sides' membership and summed base strength.
    expect(folded.state.lastFaceOff).toMatchObject({
      spiritStrength: 3,
      spiritBaseStrength: 3,
      adversaryBaseStrength: 4,
      loserRemoved: 'player',
    });
    expect(folded.state.lastFaceOff?.spiritMembers?.map((member) => member.cardId)).toEqual([
      ...stackingPlayerMembers,
    ]);
    expect(folded.state.lastFaceOff?.adversaryMembers?.map((member) => member.cardId)).toEqual([
      ...stackingAdversaryMembers,
    ]);
  });

  it('a slot-0 stacked win clears both stacks whole and scores both summed base strengths', () => {
    // Slot 0: the player's [2,1] (sum 3) beats Strongbow (2), so the shift
    // scores the losing stack's summed base strength (2) plus the winner's own
    // (3). Both slot-0 stacks leave whole.
    const before = withAdversaryStack(
      withPlayerStack(stateWith({ phase: 'idle' }), 0, stackingPlayerMembers),
      0,
      [STRONG_ADVERSARY],
    );

    const folded = foldImmediateResolution(
      before,
      resolveImmediateFaceOffs(stateBoardToLoopBoard(before), SLOT_ZERO_PLACEMENT),
      'player-play',
    );

    expect(folded.rejected).toBeNull();
    expect(folded.state.playerVp).toBe(5);
    expect(folded.state.adversaryVp).toBe(0);
    expect(folded.state.lastFaceOff?.outcome).toBe('player');
    expect(folded.state.lastFaceOff?.spiritBaseStrength).toBe(3);
    // Every member of both slot-0 stacks left, so the shift leaves slot 0 empty.
    expect(boardCardIds(folded.state)).toEqual([]);
    expect(folded.state.board[0]).toEqual({ player: [], adversary: [] });
  });

  it('a slot-0 stacked tie clears both stacks whole and scores nothing (RISE-0MVRMI9F0007HXBW)', () => {
    // Slot 0: the player's [2,1] (sum 3) ties King John (3, contemporary with
    // both members). A tie is a mutual destruction: every member of both
    // slot-0 stacks leaves, the both-card award is not paid, the timeline
    // still shifts and `winner`/`loser` are `null` with an explicit `'tie'`
    // outcome. The state fold accepts a tied step in
    // RISE-0MVRMIB7Z008P1HB (the reducer-validation slice), so this test pins
    // the **rules** record.
    const before = withAdversaryStack(
      withPlayerStack(stateWith({ phase: 'idle' }), 0, ['hugh-de-lacy', LATE_SPIRIT]),
      0,
      [OTHER_ADVERSARY],
    );

    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(before),
      SLOT_ZERO_PLACEMENT,
    );

    expect(resolution.steps).toHaveLength(1);
    const step = resolution.steps[0]!;
    expect(step.outcome).toBe('tie');
    expect(step.winner).toBeNull();
    expect(step.loser).toBeNull();
    expect(step.loserCardId).toBeNull();
    expect(step.ownStrengthVp).toBe(0);
    expect(step.bothCardVp).toBe(false);
    expect(step.shifted).toBe(true);
    expect(step.playerVp).toBe(0);
    expect(step.adversaryVp).toBe(0);
    // The fixture's own stack members and champion: a tie needs equal totals,
    // so it cannot reuse the 2+1 stack that beats the strength-1 Henry II.
    expect([...step.removedCardIds].sort()).toEqual(
      ['hugh-de-lacy', LATE_SPIRIT, OTHER_ADVERSARY].sort(),
    );
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.adversaryVpGained).toBe(0);
    expect(resolution.board.cards).toEqual([]);
  });
});

// ── Attrition parity — immediate, slot-0 and cascade (RISE-0MVXY8J160004XZC) ──
//
// The attrition arithmetic lives **once**, in the shared resolver. These specs
// pin that the immediate per-slot path and the slot-0 both-card/shift cascade
// report exactly that arithmetic — the same damage, the same absorption order
// and, on a wipe, tie-equivalent slot-0 behaviour — so the paths can never
// drift (parent AC6), and that a wipe is a mutual destruction (parent AC5).

/**
 * A contested **slot 2** the player wins with its strength-3 champion against a
 * strength-2 adversary — contemporary figures (both die in 1176), so the slot
 * resolves instead of voiding. The winner pays 2 and survives at 1.
 */
function damageableSlotTwoState(): RisingState {
  return withAdversary(
    withPlayer(stateWith({ phase: 'idle' }), 2, STRONG_SPIRIT, 1116),
    2,
    STRONG_ADVERSARY,
  );
}

/**
 * An equal-strength winning stack (Ruaidrí and Aoife, both strength 1) against a
 * strength-1 adversary: the damage of 1 must be applied to **one** of the two
 * equal members, so which one is the seeded tie-break's decision.
 */
function equalStrengthWinnerState(): RisingState {
  return withAdversary(
    withPlayerStack(stateWith({ phase: 'idle' }), 2, ['ruaidri-ua-conchobair', LATE_SPIRIT]),
    2,
    'henry-ii',
  );
}

/**
 * A slot-0 contest the player wins **only** because of support: Hugh de Lacy
 * (2) +2 from John de Courcy next door (3) beats King John (3). The damage of 3
 * is at least the winner's whole strength of 2, so the victor is wiped out.
 */
function slotZeroWipeState(): RisingState {
  let state = stateWith({ phase: 'idle' });
  // The support helper: a strength-3 spirit next to slot 0 contributes +2.
  state = withPlayer(state, 1, TIE_SPIRIT, 1168);
  state = withAdversary(state, 0, OTHER_ADVERSARY);
  return withPlayer(state, 0, 'hugh-de-lacy', 1194);
}

/** The same wipe shape, but as an exact-strength tie: no support on either side. */
function slotZeroExactTieState(): RisingState {
  return withPlayer(
    withAdversary(stateWith({ phase: 'idle' }), 0, OTHER_ADVERSARY),
    0,
    TIE_SPIRIT,
    1168,
  );
}

/**
 * The slot-0 fields a wipe and an exact tie must agree on. Everything that is a
 * property of the **slot** is here; the wipe marker (`step.attrition.wiped`) and
 * the board-specific strengths are deliberately not.
 */
function slotZeroBehaviour(step: ImmediateFaceOffStep): Record<string, unknown> {
  return {
    outcome: step.outcome,
    tie: step.tie,
    winner: step.winner,
    loser: step.loser,
    loserCardId: step.loserCardId,
    playerVp: step.playerVp,
    adversaryVp: step.adversaryVp,
    bothCardVp: step.bothCardVp,
    ownStrengthVp: step.ownStrengthVp,
    shifted: step.shifted,
    // Every member of both slot-0 stacks leaves, and every one of them is
    // disposed of to its owner's discard pile.
    removedPerSide: [step.playerMembers.length, step.adversaryMembers.length],
    disposalDestinations: [...new Set(step.disposals.map((entry) => entry.destination))],
  };
}

describe('immediate resolution reports the shared attrition aftermath (AC6)', () => {
  // The slot-0 wipe fixture wins **only** through a supporting neighbour, so the
  // legacy removal record is pinned with the support sweep off
  // (RISE-0MW3FPKKY004YDPM).
  pinLegacySupportSweep();

  it('copies the shared resolver’s record - damage, winner, wipe and absorption order', () => {
    const loop = stateBoardToLoopBoard(damageableSlotTwoState());
    const shared = resolveBoardFaceOffs(loop, { attrition: true }).faceOffs.find(
      (candidate) => candidate.slotIndex === 2,
    )!;

    const resolution = resolveImmediateFaceOffs(
      loop,
      { side: 'player', slotIndex: 2 },
      { attrition: true, mechanic: 'progressiveFaceOff' },
    );

    expect(resolution.steps).toHaveLength(1);
    const step = resolution.steps[0]!;
    // The explicit equality the parent AC6 asks for: the immediate step and the
    // legacy full-board caller report the same aftermath for the same stacks.
    expect(step.attrition).toEqual(shared.attrition);
    expect(step.attrition).toEqual({
      damage: 2,
      winner: 'player',
      wiped: false,
      absorbed: [
        {
          cardId: STRONG_SPIRIT,
          side: 'player',
          stackIndex: 0,
          strengthBefore: 3,
          strengthAfter: 1,
          removed: false,
        },
      ],
    });
    // The post-damage member strength, for the fold to persist.
    expect(step.strengthReductions).toEqual([
      {
        cardId: STRONG_SPIRIT,
        side: 'player',
        stackIndex: 0,
        strengthBefore: 3,
        strengthAfter: 1,
      },
    ]);
  });

  it('reports the same damage as a legacy full-board caller for the same stacks (AC6)', () => {
    // A genuine **full** board — every slot contested — so the legacy caller
    // resolves all five battles while the immediate path resolves only the one
    // the placement contested. Every slot holds the same contemporary pair, so
    // both sides read the same support bonus and the slot under test resolves
    // identically either way.
    const pairAt = (slotIndex: number): BoardCard[] => [
      {
        cardId: STRONG_SPIRIT,
        side: 'player',
        slotIndex,
        stackIndex: 0,
        strength: 3,
        birthYear: 1130,
        deathYear: 1176,
      },
      {
        cardId: STRONG_ADVERSARY,
        side: 'adversary',
        slotIndex,
        stackIndex: 0,
        strength: 2,
        birthYear: 1130,
        deathYear: 1176,
      },
    ];
    const fullBoard: LoopBoard = {
      cards: [0, 1, 2, 3, 4].flatMap((slotIndex) => pairAt(slotIndex)),
    };

    const full = resolveBoardFaceOffs(fullBoard, { attrition: true });
    const immediate = resolveImmediateFaceOffs(
      fullBoard,
      { side: 'player', slotIndex: 2 },
      { attrition: true, mechanic: 'progressiveFaceOff' },
    );

    expect(full.faceOffs).toHaveLength(5);
    const shared = full.faceOffs.find((candidate) => candidate.slotIndex === 2)!;
    // The placement's own slot resolves first; the then-contested slot 0 keeps
    // cascading afterwards, which is the shipped slot-0 rule and is not what
    // this spec compares.
    expect(immediate.steps[0]!.slotIndex).toBe(2);
    expect(immediate.steps[0]!.attrition).toEqual(shared.attrition);
    expect(immediate.steps[0]!.attrition).toMatchObject({
      damage: 2,
      winner: 'player',
      wiped: false,
    });
  });

  it('keeps the damaged winner on the board with its reduced strength (non-slot-0 win)', () => {
    const before = damageableSlotTwoState();
    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(before),
      { side: 'player', slotIndex: 2 },
      { attrition: true, mechanic: 'progressiveFaceOff' },
    );

    const folded = foldImmediateResolution(before, resolution, 'player-play');
    expect(folded.rejected).toBeNull();
    // The winner stays, with the damage stored on its placement…
    expect(stackMembers(folded.state.board, 2, 'player')).toMatchObject([
      { spiritId: STRONG_SPIRIT, strengthReduction: 2 },
    ]);
    // …the losing stack is gone whole…
    expect(stackMembers(folded.state.board, 2, 'adversary')).toEqual([]);
    // …and the losing stack's summed base strength still scores.
    expect(folded.state.playerVp).toBe(2);
    // Every later rules read sees the reduced strength.
    expect(
      stateBoardToLoopBoard(folded.state).cards.map((card) => [card.cardId, card.strength]),
    ).toEqual([[STRONG_SPIRIT, 1]]);
  });

  it('keeps a slot-0 winner that survives attrition at slot 0 and only scores the losing stack', () => {
    const before = withAdversary(
      withPlayer(stateWith({ phase: 'idle' }), 0, STRONG_SPIRIT, 1116),
      0,
      STRONG_ADVERSARY,
    );

    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(before),
      SLOT_ZERO_PLACEMENT,
      { attrition: true, mechanic: 'progressiveFaceOff' },
    );

    const step = resolution.steps[0]!;
    // The both-card award does not apply to a surviving winner: only the
    // losing stack's summed base strength scores (2), not the winner's own (3).
    expect(step.outcome).toBe('player');
    expect(step.playerVp).toBe(2);
    expect(step.ownStrengthVp).toBe(0);
    expect(step.bothCardVp).toBe(false);
    // …and the damage is reported on the same step.
    expect(step.attrition).toMatchObject({ damage: 2, winner: 'player', wiped: false });
    // Only the losing stack leaves, the winner holds slot 0 at its reduced
    // strength, and the timeline does not shift (RISE-0MW6MIT3K006ODLN).
    expect(step.removedCardIds).toEqual([STRONG_ADVERSARY]);
    expect(step.shifted).toBe(false);
    expect(step.strengthReductions).toEqual([
      {
        cardId: STRONG_SPIRIT,
        side: 'player',
        stackIndex: 0,
        strengthBefore: 3,
        strengthAfter: 1,
      },
    ]);
    expect(
      resolution.board.cards.map((card) => [card.cardId, card.slotIndex, card.strength]),
    ).toEqual([[STRONG_SPIRIT, 0, 1]]);
  });

  it('treats a slot-0 wipe exactly like an exact-strength tie, except for the wipe marker (AC5)', () => {
    const wipe = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(slotZeroWipeState()),
      SLOT_ZERO_PLACEMENT,
      { attrition: true, mechanic: 'instantFaceOff' },
    );
    const tie = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(slotZeroExactTieState()),
      SLOT_ZERO_PLACEMENT,
      { attrition: true, mechanic: 'instantFaceOff' },
    );

    const wipeStep = wipe.steps[0]!;
    const tieStep = tie.steps[0]!;

    // The wipe really was a won contest whose victor could not survive…
    expect(wipeStep.attrition).toMatchObject({ damage: 3, winner: 'player', wiped: true });
    // …and it behaves like the level contest on every field of the slot.
    expect(slotZeroBehaviour(wipeStep)).toEqual(slotZeroBehaviour(tieStep));

    // No losing-strength VP and no own-strength VP, `bothCardVp: false`.
    expect(wipeStep.playerVp).toBe(0);
    expect(wipeStep.adversaryVp).toBe(0);
    expect(wipeStep.ownStrengthVp).toBe(0);
    expect(wipeStep.bothCardVp).toBe(false);
    expect(wipeStep.winner).toBeNull();
    expect(wipeStep.loser).toBeNull();

    // Both stacks leave, the row shifts and both stacks go to discard under
    // `instantFaceOff` — the same disposal rule the tie gets.
    expect([...wipeStep.removedCardIds].sort()).toEqual(['hugh-de-lacy', OTHER_ADVERSARY].sort());
    expect(wipeStep.shifted).toBe(true);
    expect(wipeStep.disposals.map((entry) => [entry.cardId, entry.destination]).sort()).toEqual(
      [
        ['hugh-de-lacy', 'discard'],
        [OTHER_ADVERSARY, 'discard'],
      ].sort(),
    );

    // The **only** difference between the two records is the wipe marker.
    expect(wipeStep.attrition?.wiped).toBe(true);
    expect(tieStep.attrition).toBeUndefined();
  });

  it('does not wipe the same slot-0 win when the attrition ruleset is off (regression pin)', () => {
    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(slotZeroWipeState()),
      SLOT_ZERO_PLACEMENT,
      { attrition: false, mechanic: 'progressiveFaceOff' },
    );

    const step = resolution.steps[0]!;
    expect(step.outcome).toBe('player');
    expect(step.winner).toBe('player');
    expect(step.playerVp).toBe(5); // losing stack 3 + own stack 2
    expect(step.attrition).toBeUndefined();
  });

  it('leaves every other field of a non-zero win untouched when the flag is off', () => {
    const loop = stateBoardToLoopBoard(damageableSlotTwoState());
    const placement: ImmediatePlacement = { side: 'player', slotIndex: 2 };
    const options = { mechanic: 'progressiveFaceOff' as const };

    const off = resolveImmediateFaceOffs(loop, placement, { ...options, attrition: false });
    const on = resolveImmediateFaceOffs(loop, placement, { ...options, attrition: true });

    const { attrition, strengthReductions, ...onBehaviour } = on.steps[0]!;
    expect(attrition?.damage).toBe(2);
    expect(strengthReductions).toHaveLength(1);
    // Flag off: the record gains no attrition field and nothing else changes.
    expect(off.steps[0]).not.toHaveProperty('attrition');
    expect(off.steps[0]).not.toHaveProperty('strengthReductions');
    expect(onBehaviour).toEqual(off.steps[0]);
    // The winner kept its whole strength on the board.
    expect(
      off.board.cards.map((card) => [card.cardId, card.strength]),
    ).toEqual([[STRONG_SPIRIT, 3]]);
    expect(off.steps[0]!.playerVp).toBe(2);
  });

  it('reads a shifted, already-damaged stack’s reduced strength in a cascade step', () => {
    // Slot 0 resolves to an exact **tie** (both stacks leave and the row
    // shifts), so slot 1 lands in slot 0. The shifted player stack declares a
    // member at the reduced strength an earlier attrition step would have left
    // (a 3 reduced to 1), so the cascade must fight at the board's strength,
    // never re-derived from the roster. The slot-1 stack's adult windows do not
    // overlap the slot-0 stacks, so neither side gains support.
    const before: LoopBoard = buildAttritionBoard([
      {
        side: 'player',
        slotIndex: 0,
        members: [{ cardId: 'slot0-player', strength: 2, birthYear: 1400, deathYear: 1450 }],
      },
      {
        side: 'adversary',
        slotIndex: 0,
        members: [{ cardId: 'slot0-adversary', strength: 2, birthYear: 1420, deathYear: 1470 }],
      },
      {
        side: 'player',
        slotIndex: 1,
        members: [
          { cardId: 'damaged-member', strength: 1, birthYear: 1480, deathYear: 1530 },
          { cardId: 'healthy-member', strength: 2, birthYear: 1480, deathYear: 1530 },
        ],
      },
      {
        side: 'adversary',
        slotIndex: 1,
        members: [{ cardId: 'cascade-rival', strength: 2, birthYear: 1480, deathYear: 1520 }],
      },
    ]);

    const resolution = resolveImmediateFaceOffs(
      before,
      { side: 'player', slotIndex: 0 },
      { attrition: true, mechanic: 'progressiveFaceOff' },
    );

    expect(resolution.steps).toHaveLength(2);
    expect(resolution.steps[0]!.outcome).toBe('tie');

    const cascade = resolution.steps[1]!;
    expect(cascade.slotIndex).toBe(0);
    expect(cascade.playerBaseStrength).toBe(3);
    expect(cascade.adversaryBaseStrength).toBe(2);
    expect(cascade.outcome).toBe('player');
    // The shifted stack fought at 1 + 2 = 3, not at an invented 3 + 2 = 5.
    const shiftedBoard: LoopBoard = buildAttritionBoard([
      {
        side: 'player',
        slotIndex: 0,
        members: [
          { cardId: 'damaged-member', strength: 1, birthYear: 1480, deathYear: 1530 },
          { cardId: 'healthy-member', strength: 2, birthYear: 1480, deathYear: 1530 },
        ],
      },
      {
        side: 'adversary',
        slotIndex: 0,
        members: [{ cardId: 'cascade-rival', strength: 2, birthYear: 1480, deathYear: 1520 }],
      },
    ]);
    const shared = resolveBoardFaceOffs(shiftedBoard, { attrition: true }).faceOffs[0]!;
    expect(cascade.attrition).toEqual(shared.attrition);
    expect(cascade.attrition).toMatchObject({ damage: 2, winner: 'player', wiped: false });
    // The cascade's winner survives attrition, so it holds slot 0 at its
    // reduced strength and reports the reduction for the fold to persist.
    expect(cascade.shifted).toBe(false);
    expect(cascade.strengthReductions).toEqual([
      {
        cardId: 'healthy-member',
        side: 'player',
        stackIndex: 1,
        strengthBefore: 2,
        strengthAfter: 1,
      },
    ]);
    // A surviving slot-0 winner takes no both-card award, so its VP is exactly
    // the losing stack's summed base strength the shared resolver scores.
    expect(cascade.playerVp).toBe(shared.playerVp);
  });

  it('derives a per-step seeded tie-break, so the same seed replays the same cascade', () => {
    const loop = stateBoardToLoopBoard(equalStrengthWinnerState());
    const placement: ImmediatePlacement = { side: 'player', slotIndex: 2 };
    const run = (seed: number) =>
      resolveImmediateFaceOffs(loop, placement, {
        attrition: true,
        mechanic: 'progressiveFaceOff',
        seed,
      });

    // Same seed, same resolution.
    expect(run(7)).toEqual(run(7));

    // The step's stream is the shared resolver's documented
    // `createAttritionRng(seed, slotIndex, stepIndex)` derivation, so the two
    // paths consume the tie-break identically.
    const shared = resolveBoardFaceOffs(loop, {
      attrition: true,
      rng: createAttritionRng(7, 2, 0),
    }).faceOffs.find((candidate) => candidate.slotIndex === 2)!;
    expect(run(7).steps[0]?.attrition).toEqual(shared.attrition);

    // The tie-break is genuinely live: different seeds pick a different one of
    // the two equal-strength members.
    const chosenMembers = new Set(
      [1, 2, 3, 4, 5, 6, 7, 8].map((seed) =>
        (run(seed).steps[0]?.attrition?.absorbed ?? []).map((entry) => entry.cardId).join(','),
      ),
    );
    expect(chosenMembers.size).toBeGreaterThan(1);
  });
});

// ── Slot-0 attrition: the surviving winner holds the slot ──────────────
//
// RISE-0MW6MIT3K006ODLN. A slot-0 face-off used to clear **both** stacks and
// shift the timeline whatever the attrition aftermath, so a winner left alive
// at reduced strength was swept away by the conveyor. The producer's rule is
// that a slot-0 winner that **survives** attrition keeps slot 0 at its reduced
// strength: only the losing stack leaves, neither the both-card VP nor the
// shift applies, and the cascade terminates because slot 0 stays occupied. A
// wipe, an exact tie and `instantFaceOff` (which disposes of the winner) are
// unchanged: both stacks leave and the timeline still shifts.

describe('slot-0 attrition — a surviving winner holds the slot (RISE-0MW6MIT3K006ODLN)', () => {
  // The support-sweep ruleset is pinned off so the fixtures' adjacent cards do
  // not interfere with the slot-0 contest or the removed set.
  pinLegacySupportSweep();
  const ATTRITION = { attrition: true, mechanic: 'progressiveFaceOff' as const };

  it("removes only the losing stack in the producer's worked example (1 vs 3 → adversary at 2)", () => {
    // Aoife (strength 1) loses to King John (strength 3) at slot 0. Instead of
    // both cards leaving, only Aoife leaves and King John stays at slot 0 at
    // strength 2.
    const before = withAdversary(
      withPlayer(stateWith({ phase: 'idle' }), 0, LATE_SPIRIT, 1145),
      0,
      OTHER_ADVERSARY,
    );

    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(before),
      SLOT_ZERO_PLACEMENT,
      ATTRITION,
    );

    expect(resolution.steps).toHaveLength(1);
    const step = resolution.steps[0]!;
    expect(step.outcome).toBe('adversary');
    expect(step.winner).toBe('adversary');
    expect(step.loser).toBe('player');
    expect(step.loserCardId).toBe(LATE_SPIRIT);
    // The both-card award and the shift do not apply to a surviving winner.
    expect(step.shifted).toBe(false);
    expect(step.bothCardVp).toBe(false);
    expect(step.ownStrengthVp).toBe(0);
    expect(step.playerVp).toBe(0);
    // The winner still scores the losing stack's summed base strength.
    expect(step.adversaryVp).toBe(1);
    // Only the losing card leaves.
    expect(step.removedCardIds).toEqual([LATE_SPIRIT]);
    // The surviving winner carries the damage the fold must persist.
    expect(step.strengthReductions).toEqual([
      {
        cardId: OTHER_ADVERSARY,
        side: 'adversary',
        stackIndex: 0,
        strengthBefore: 3,
        strengthAfter: 2,
      },
    ]);

    // The rules board keeps the winner at slot 0 at its reduced strength and
    // removes only the loser; the cascade is over.
    expect(
      resolution.board.cards.map((card) => [card.cardId, card.slotIndex, card.strength]),
    ).toEqual([[OTHER_ADVERSARY, 0, 2]]);
    expect(resolution.cascadeSteps).toBe(1);
    expect(resolution.cascadeTerminated).toBe(true);
  });

  it('keeps a player champion at slot 0 at its reduced strength (symmetric case)', () => {
    // The player's strength-3 champion beats a strength-1 adversary; the damage
    // of 1 lowers it to 2 and it holds slot 0.
    const before = withAdversary(
      withPlayer(stateWith({ phase: 'idle' }), 0, STRONG_SPIRIT, 1116),
      0,
      'henry-ii',
    );

    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(before),
      SLOT_ZERO_PLACEMENT,
      ATTRITION,
    );

    const step = resolution.steps[0]!;
    expect(step.outcome).toBe('player');
    expect(step.shifted).toBe(false);
    expect(step.bothCardVp).toBe(false);
    expect(step.ownStrengthVp).toBe(0);
    expect(step.playerVp).toBe(1);
    expect(step.removedCardIds).toEqual(['henry-ii']);
    expect(step.strengthReductions).toEqual([
      {
        cardId: STRONG_SPIRIT,
        side: 'player',
        stackIndex: 0,
        strengthBefore: 3,
        strengthAfter: 2,
      },
    ]);
    expect(
      resolution.board.cards.map((card) => [card.cardId, card.slotIndex, card.strength]),
    ).toEqual([[STRONG_SPIRIT, 0, 2]]);
  });

  it('a slot-0 wipe is still a mutual destruction: both stacks leave and the timeline shifts', () => {
    const before = slotZeroWipeState();
    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(before),
      SLOT_ZERO_PLACEMENT,
      ATTRITION,
    );

    const step = resolution.steps[0]!;
    expect(step.attrition).toMatchObject({ damage: 3, winner: 'player', wiped: true });
    expect(step.outcome).toBe('tie');
    expect(step.shifted).toBe(true);
    expect(step.bothCardVp).toBe(false);
    expect(step.ownStrengthVp).toBe(0);
    expect([...step.removedCardIds].sort()).toEqual(['hugh-de-lacy', OTHER_ADVERSARY].sort());
    // A wipe is a mutual destruction, so there is no surviving winner to keep.
    expect(step.strengthReductions).toBeUndefined();
    // The wiped slot-0 stacks leave and the row shifts: the fixture's supporter
    // at slot 1 compacts onto slot 0.
    expect(resolution.board.cards.map((card) => [card.cardId, card.slotIndex])).toEqual([
      [TIE_SPIRIT, 0],
    ]);
  });

  it('an exact slot-0 tie still removes both stacks and shifts, scoring nothing', () => {
    const before = slotZeroExactTieState();
    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(before),
      SLOT_ZERO_PLACEMENT,
      ATTRITION,
    );

    const step = resolution.steps[0]!;
    expect(step.outcome).toBe('tie');
    expect(step.attrition).toBeUndefined();
    expect(step.shifted).toBe(true);
    expect(step.bothCardVp).toBe(false);
    expect([...step.removedCardIds].sort()).toEqual([TIE_SPIRIT, OTHER_ADVERSARY].sort());
    expect(resolution.board.cards).toEqual([]);
  });

  it('under instantFaceOff a slot-0 win keeps today’s both-removed/shift/both-card-VP behaviour', () => {
    // `instantFaceOff` disposes of the winner too, so the surviving-winner
    // exemption never applies: the slot-0 rule is unchanged even with attrition
    // on. The winner (base 3) still scores the losing stack (2) plus its own (3).
    const before = withAdversary(
      withPlayer(stateWith({ phase: 'idle' }), 0, STRONG_SPIRIT, 1116),
      0,
      STRONG_ADVERSARY,
    );

    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(before),
      SLOT_ZERO_PLACEMENT,
      { attrition: true, mechanic: 'instantFaceOff' },
    );

    const step = resolution.steps[0]!;
    expect(step.outcome).toBe('player');
    expect(step.shifted).toBe(true);
    expect(step.bothCardVp).toBe(true);
    expect(step.ownStrengthVp).toBe(3);
    expect(step.playerVp).toBe(5);
    expect([...step.removedCardIds].sort()).toEqual([STRONG_SPIRIT, STRONG_ADVERSARY].sort());
    expect(resolution.board.cards).toEqual([]);
  });

  it('folds the survivor’s reduction into the board and emits no shift-timeline event', () => {
    // A card sits higher up the row so a **shift** would be visible: the legacy
    // rule would compact it to slot 0, but the surviving winner keeps slot 0 so
    // the row never moves.
    let before = withAdversary(
      withPlayer(stateWith({ phase: 'idle' }), 0, LATE_SPIRIT, 1145),
      0,
      OTHER_ADVERSARY,
    );
    before = withPlayer(before, 2, WEAK_SPIRIT, 1135);

    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(before),
      SLOT_ZERO_PLACEMENT,
      ATTRITION,
    );
    const folded = foldImmediateResolution(before, resolution, 'player-play');

    expect(folded.rejected).toBeNull();
    expect(folded.applied).toBe(1);
    // The loser left; the winner holds slot 0 at its reduced strength.
    expect(stackMembers(folded.state.board, 0, 'player')).toEqual([]);
    expect(stackMembers(folded.state.board, 0, 'adversary')).toEqual([
      { adversaryId: OTHER_ADVERSARY, eraId: PLAYER_ERA, strengthReduction: 1 },
    ]);
    // No shift: the higher card stays where it was and slot 0 stays occupied.
    expect(slotOf(folded.state, WEAK_SPIRIT)).toBe(2);
    expect(slotOf(folded.state, OTHER_ADVERSARY)).toBe(0);
    expect(folded.state.adversaryVp).toBe(1);

    // A later face-off reads the reduced strength off the board.
    const reread = stateBoardToLoopBoard(folded.state).cards;
    const winner = reread.find((card) => card.cardId === OTHER_ADVERSARY)!;
    expect(winner.strength).toBe(2);

    // The cascade is over because slot 0 is occupied: an explicit shift is
    // rejected, which is why no `shift-timeline` event is emitted.
    expect(transition(folded.state, { type: 'shift-timeline' }).result.legal).toBe(false);
  });

  it('terminates the cascade instead of resolving a contested slot 1', () => {
    let before = withAdversary(
      withPlayer(stateWith({ phase: 'idle' }), 0, LATE_SPIRIT, 1145),
      0,
      OTHER_ADVERSARY,
    );
    // A contested slot 1 that a legacy shift would have brought onto slot 0.
    before = withPlayer(before, 1, WEAK_SPIRIT, 1135);
    before = withAdversary(before, 1, STRONG_ADVERSARY);

    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(before),
      SLOT_ZERO_PLACEMENT,
      ATTRITION,
    );

    expect(resolution.steps).toHaveLength(1);
    expect(resolution.steps[0]!.slotIndex).toBe(0);
    expect(resolution.cascadeSteps).toBe(1);
    expect(resolution.cascadeTerminated).toBe(true);
    // The slot-1 pair was never brought onto slot 0, so it is untouched.
    expect(
      resolution.board.cards.filter((card) => card.slotIndex === 1).map((card) => card.cardId).sort(),
    ).toEqual([WEAK_SPIRIT, STRONG_ADVERSARY].sort());
  });

  it('keeps the legacy both-removed/shift rule when attrition is explicitly off', () => {
    const before = withAdversary(
      withPlayer(stateWith({ phase: 'idle' }), 0, LATE_SPIRIT, 1145),
      0,
      OTHER_ADVERSARY,
    );
    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(before),
      SLOT_ZERO_PLACEMENT,
      { attrition: false, mechanic: 'progressiveFaceOff' },
    );

    const step = resolution.steps[0]!;
    expect(step.shifted).toBe(true);
    expect(step.bothCardVp).toBe(true);
    // The winning adversary's own base strength (3) is the both-card award.
    expect(step.ownStrengthVp).toBe(3);
    expect(step.attrition).toBeUndefined();
    expect([...step.removedCardIds].sort()).toEqual([LATE_SPIRIT, OTHER_ADVERSARY].sort());
    expect(resolution.board.cards).toEqual([]);
  });
});

// ── Attrition removals fold into the board (RISE-0MVWWBT8Y009FMZ6) ──
//
// A won contest can remove a **winning** member: the damage eats the victor's
// weakest member first, and a member reduced to zero leaves play. The reported
// defect was that the `resolve-slot` fold rejected such a step (its removal set
// held a winning member the fold did not expect), so `foldImmediateResolution`
// and the turn controller abandoned the cascade and **nothing** happened on the
// board — the loser stayed, the damage was never applied. These specs pin the
// fold end to end, from the rules resolution to the settled state.

/** A strength-1 + strength-3 player stack in slot 2 against a strength-2 adversary. */
function weakestWinnerState(): RisingState {
  return withAdversary(
    withPlayerStack(stateWith({ phase: 'idle' }), 2, ['ruaidri-ua-conchobair', TIE_SPIRIT]),
    2,
    STRONG_ADVERSARY,
  );
}

/**
 * The reported board shape: a strength-2 spirit meets an adversary stack of two
 * strength-2 members. The damage of 2 takes one equal-strength member whole.
 */
function equalStrengthAdversaryWinnerState(): RisingState {
  return withAdversaryStack(
    withPlayer(stateWith({ phase: 'idle' }), 2, WEAK_SPIRIT, 1135),
    2,
    [STRONG_ADVERSARY, 'william-marshal'],
  );
}

describe('foldImmediateResolution — a winning member removed by attrition (AC3)', () => {
  it('removes the winning member the damage took to zero and reduces the survivor', () => {
    const before = weakestWinnerState();
    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(before),
      { side: 'player', slotIndex: 2 },
      { attrition: true, mechanic: 'progressiveFaceOff' },
    );
    const step = resolution.steps[0]!;

    // The shared arithmetic: damage 2 eats the strength-1 member whole, then
    // takes one point off the strength-3 member.
    expect(step.attrition).toMatchObject({ damage: 2, wiped: false });
    expect(step.removedCardIds).toEqual([STRONG_ADVERSARY, 'ruaidri-ua-conchobair']);
    expect(step.strengthReductions).toEqual([
      {
        cardId: TIE_SPIRIT,
        side: 'player',
        stackIndex: 1,
        strengthBefore: 3,
        strengthAfter: 2,
      },
    ]);

    const folded = foldImmediateResolution(before, resolution, 'player-play');

    // The step folds (the defect: it was rejected, so the whole contest was
    // abandoned) and the losing stack leaves with it.
    expect(folded.rejected).toBeNull();
    expect(folded.applied).toBe(1);
    expect(folded.state.board[2]!.adversary).toEqual([]);
    // The zeroed winning member is off the board; its stack-mate stays at the
    // reduced strength every later face-off reads.
    expect(stackMembers(folded.state.board, 2, 'player')).toEqual([
      { spiritId: TIE_SPIRIT, eraId: PLAYER_ERA, year: 1100, strengthReduction: 1 },
    ]);
    expect(folded.state.playerVp).toBe(before.playerVp + 2);
  });

  it('removes one of two equal-strength winning members and scores the win (the reported defect)', () => {
    const before = equalStrengthAdversaryWinnerState();
    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(before),
      { side: 'player', slotIndex: 2 },
      { attrition: true, mechanic: 'progressiveFaceOff', seed: 4 },
    );
    const step = resolution.steps[0]!;

    expect(step.attrition).toMatchObject({ damage: 2, winner: 'adversary', wiped: false });
    // The player's card and one of the two equal adversary members leave.
    expect(step.removedCardIds).toHaveLength(2);

    const folded = foldImmediateResolution(before, resolution, 'player-play');
    expect(folded.rejected).toBeNull();

    const survivingMembers = stackMembers(folded.state.board, 2, 'adversary');
    expect(survivingMembers).toHaveLength(1);
    // The seed chose exactly the member the record marks removed.
    const removedMember = step.attrition!.absorbed.find((entry) => entry.removed)!;
    expect(survivingMembers[0]!.adversaryId).not.toBe(removedMember.cardId);
    // The survivor paid nothing: the damage took the other member whole.
    expect(survivingMembers[0]).not.toHaveProperty('strengthReduction');
    // The loser left and the adversary scored its win.
    expect(stackMembers(folded.state.board, 2, 'player')).toEqual([]);
    expect(folded.state.adversaryVp).toBe(before.adversaryVp + 2);
  });
});

// ── Support sweep on the immediate path (RISE-0MW3FPM1C000N7T6) ──
//
// The end-of-board supporter sweep (RISE-0MW3FPLAN003MJ3P) carries onto the
// progressive / immediate path: a defeat costs the swept side(s) their
// contributing adjacent-slot supporters as well as the champion's stack, so the
// two resolution paths never disagree (parent AC5). The whole block runs with
// the build-time flag pinned **on**, so every spec exercises the default read
// point rather than an ambient build value; the explicit `supportSweep: false`
// override is covered at the end.

/** A rules-level board card. `birthYear` is omitted, so every pair coexists. */
function sweepCard(
  cardId: string,
  side: 'player' | 'adversary',
  slotIndex: number,
  strength: number,
  deathYear: number,
  stackIndex = 0,
): BoardCard {
  return { cardId, side, slotIndex, stackIndex, strength, deathYear };
}

/**
 * A contested slot 2 the player wins, with the losing adversary champion
 * flanked by two same-side supporters — one in each adjacent slot, so both
 * contribute to its support bonus.
 */
function losingChampionWithSupportersBoard(): LoopBoard {
  return {
    cards: [
      sweepCard('a-support-left', 'adversary', 1, 1, 1100),
      sweepCard('a-champion', 'adversary', 2, 1, 1200),
      sweepCard('a-support-right', 'adversary', 3, 1, 1300),
      sweepCard('p-champion', 'player', 2, 4, 1250),
    ],
  };
}

/**
 * A contested slot 1 the player wins **through support**, with a player
 * supporter in each adjacent slot: the winner's helpers must survive.
 */
function winningChampionWithSupportersBoard(): LoopBoard {
  return {
    cards: [
      sweepCard('p-support-left', 'player', 0, 1, 1100),
      sweepCard('p-champion', 'player', 1, 3, 1200),
      sweepCard('p-support-right', 'player', 2, 1, 1300),
      sweepCard('a-champion', 'adversary', 1, 2, 1250),
    ],
  };
}

/**
 * A contested slot 2 that ties **through mirrored support**: both champions are
 * strength 3 and each carries one strength-2 supporter, so the two bonuses are
 * identical whatever the support magnitude.
 */
function tiedChampionsWithSupportersBoard(): LoopBoard {
  return {
    cards: [
      sweepCard('p-support', 'player', 1, 2, 1100),
      sweepCard('p-champion', 'player', 2, 3, 1200),
      sweepCard('a-champion', 'adversary', 2, 3, 1250),
      sweepCard('a-support', 'adversary', 3, 2, 1300),
    ],
  };
}

describe('immediate resolution — supporter sweep (RISE-0MW3FPM1C000N7T6)', () => {
  beforeEach(() => {
    setFaceOffSupportSweepOverride(true);
  });
  afterEach(() => {
    resetFaceOffSupportSweepOverride();
  });

  it('runs with the support-sweep flag on, so these specs cannot drift on the ambient default', () => {
    expect(getFaceOffSupportSweep()).toBe(true);
  });

  it('a non-zero win removes the losing stack and its contributing supporters (parent AC1)', () => {
    // Both adjacent adversary supporters fed the losing champion's bonus, so
    // both leave with it — the losing stack first, then its helpers left →
    // right, exactly as on the end-of-board path.
    const resolution = resolveImmediateFaceOffs(losingChampionWithSupportersBoard(), {
      side: 'player',
      slotIndex: 2,
    });
    expect(resolution.steps).toHaveLength(1);
    const step = resolution.steps[0]!;
    expect(step).toMatchObject({ slotIndex: 2, outcome: 'player', shifted: false });
    expect(step.removedCardIds).toEqual([
      'a-champion',
      'a-support-left',
      'a-support-right',
    ]);
    expect(resolution.board.cards.map((survivor) => survivor.cardId)).toEqual([
      'p-champion',
    ]);
  });

  it('never sweeps the winning side’s supporters (parent AC3)', () => {
    const resolution = resolveImmediateFaceOffs(winningChampionWithSupportersBoard(), {
      side: 'player',
      slotIndex: 1,
    });
    const step = resolution.steps[0]!;
    expect(step).toMatchObject({ outcome: 'player' });
    expect(step.removedCardIds).toEqual(['a-champion']);
    expect(resolution.board.cards.map((survivor) => survivor.cardId)).toEqual([
      'p-support-left',
      'p-champion',
      'p-support-right',
    ]);
  });

  it('a tie removes both stacks and both sides’ supporters, each card exactly once (parent AC2)', () => {
    const resolution = resolveImmediateFaceOffs(tiedChampionsWithSupportersBoard(), {
      side: 'player',
      slotIndex: 2,
    });
    const step = resolution.steps[0]!;
    expect(step.outcome).toBe('tie');
    // Both stacks (player, then adversary), then each side's supporter.
    expect(step.removedCardIds).toEqual([
      'p-champion',
      'a-champion',
      'p-support',
      'a-support',
    ]);
    expect(new Set(step.removedCardIds).size).toBe(step.removedCardIds.length);
    expect(resolution.board.cards).toEqual([]);
  });

  it('an attrition wipe sweeps both sides’ supporters (parent AC2)', () => {
    // The player wins on support alone (base 1 + capped bonus 2 = 3 against 2),
    // so the loser's base strength (2) is at least the winner's whole stack (1):
    // the victor is wiped out and the slot is tie-equivalent, so **both** sides'
    // supporters leave.
    const wipeBoard: LoopBoard = {
      cards: [
        sweepCard('p-support-left', 'player', 1, 3, 1100),
        sweepCard('p-champion', 'player', 2, 1, 1200),
        sweepCard('p-support-right', 'player', 3, 3, 1300),
        sweepCard('a-champion', 'adversary', 2, 2, 1250),
      ],
    };
    const resolution = resolveImmediateFaceOffs(
      wipeBoard,
      { side: 'player', slotIndex: 2 },
      { attrition: true },
    );
    const step = resolution.steps[0]!;
    expect(step.outcome).toBe('tie');
    expect(step.attrition).toMatchObject({ winner: 'player', wiped: true });
    expect(step.removedCardIds).toEqual([
      'p-champion',
      'a-champion',
      'p-support-left',
      'p-support-right',
    ]);
    expect(resolution.board.cards).toEqual([]);
  });

  it('a slot-0 resolution sweeps the adjacent supporter before the timeline shifts (parent AC1/AC2)', () => {
    // The adversary loser's supporter sits at slot 1 — the slot that would
    // become slot 0 after the shift. It must be gone **before** the shift, so
    // it can never re-contest slot 0 in the same cascade.
    const cascadeBoard: LoopBoard = {
      cards: [
        sweepCard('p-champion', 'player', 0, 5, 1200),
        sweepCard('a-champion', 'adversary', 0, 1, 1250),
        sweepCard('a-support', 'adversary', 1, 1, 1100),
        sweepCard('p-survivor', 'player', 2, 1, 1300),
      ],
    };
    const resolution = resolveImmediateFaceOffs(cascadeBoard, {
      side: 'player',
      slotIndex: 0,
    });
    expect(resolution.steps).toHaveLength(1);
    expect(resolution.cascadeSteps).toBe(1);
    const step = resolution.steps[0]!;
    expect(step).toMatchObject({ slotIndex: 0, outcome: 'player', shifted: true });
    // Both slot-0 stacks, then the swept supporter.
    expect(step.removedCardIds).toEqual(['p-champion', 'a-champion', 'a-support']);
    // The supporter is gone and the lone survivor compacts from slot 2 to slot
    // 0 (the whole leading gap closes); the board is left with no contest, so
    // the cascade terminated after the single step.
    expect(resolution.board.cards.map((survivor) => survivor.cardId)).toEqual([
      'p-survivor',
    ]);
    expect(resolution.board.cards[0]!.slotIndex).toBe(0);
    expect(resolution.cascadeTerminated).toBe(true);
  });

  it('disposes every swept supporter stack to discard under instantFaceOff (parent AC6, D4)', () => {
    // A swept supporter never leaves play without a zone: it follows its side's
    // losing destination (its owner's face-up discard pile), after the stacks'
    // own winner-deck / loser-discard entries.
    const resolution = resolveImmediateFaceOffs(
      losingChampionWithSupportersBoard(),
      { side: 'player', slotIndex: 2 },
      { mechanic: 'instantFaceOff' },
    );
    const step = resolution.steps[0]!;
    expect(step.disposals).toEqual([
      { cardId: 'p-champion', side: 'player', destination: 'deck' },
      { cardId: 'a-champion', side: 'adversary', destination: 'discard' },
      { cardId: 'a-support-left', side: 'adversary', destination: 'discard' },
      { cardId: 'a-support-right', side: 'adversary', destination: 'discard' },
    ]);
    expect(step.removedCardIds).toEqual([
      'p-champion',
      'a-champion',
      'a-support-left',
      'a-support-right',
    ]);
    expect(resolution.board.cards).toEqual([]);
  });

  it('never disposes a winning supporter under instantFaceOff (parent AC3)', () => {
    const resolution = resolveImmediateFaceOffs(
      winningChampionWithSupportersBoard(),
      { side: 'player', slotIndex: 1 },
      { mechanic: 'instantFaceOff' },
    );
    const step = resolution.steps[0]!;
    expect(step.disposals).toEqual([
      { cardId: 'p-champion', side: 'player', destination: 'deck' },
      { cardId: 'a-champion', side: 'adversary', destination: 'discard' },
    ]);
    // The disposed winning **stack** leaves, its supporters stay on the board.
    expect(resolution.board.cards.map((survivor) => survivor.cardId)).toEqual([
      'p-support-left',
      'p-support-right',
    ]);
  });

  it('sweeps a helper stack whole, every member exactly once (parent AC6)', () => {
    // The losing adversary champion's only supporter is a two-member stack; the
    // support read-out sums the stack, so the whole stack leaves with it and no
    // member is recorded twice.
    const stackedHelperBoard: LoopBoard = {
      cards: [
        sweepCard('a-champion', 'adversary', 2, 1, 1200),
        sweepCard('a-support-a', 'adversary', 3, 1, 1100, 0),
        sweepCard('a-support-b', 'adversary', 3, 1, 1100, 1),
        sweepCard('p-champion', 'player', 2, 5, 1250),
      ],
    };
    const resolution = resolveImmediateFaceOffs(stackedHelperBoard, {
      side: 'player',
      slotIndex: 2,
    });
    const step = resolution.steps[0]!;
    expect(step.removedCardIds).toEqual(['a-champion', 'a-support-a', 'a-support-b']);
    expect(new Set(step.removedCardIds).size).toBe(step.removedCardIds.length);
    expect(resolution.board.cards.map((survivor) => survivor.cardId)).toEqual([
      'p-champion',
    ]);
  });

  it('sweeps a same-side neighbour that contributed no support never (ineligible window)', () => {
    // The losing champion's neighbour's adult window cannot overlap its own, so
    // the neighbour is not a helper and must survive the sweep.
    const ineligibleBoard: LoopBoard = {
      cards: [
        sweepCard('a-neighbour', 'adversary', 1, 3, 1300),
        sweepCard('a-champion', 'adversary', 2, 1, 1200),
        sweepCard('p-champion', 'player', 2, 3, 1250),
      ],
    };
    // Give the neighbour a birth year that puts its adult window centuries away.
    const withWindow: LoopBoard = {
      cards: ineligibleBoard.cards.map((entry) =>
        entry.cardId === 'a-neighbour'
          ? { ...entry, birthYear: 1792 }
          : { ...entry, birthYear: 1133 },
      ),
    };
    const resolution = resolveImmediateFaceOffs(withWindow, {
      side: 'player',
      slotIndex: 2,
    });
    const step = resolution.steps[0]!;
    expect(step.adversarySupport.helpers).toEqual([]);
    expect(step.removedCardIds).toEqual(['a-champion']);
    expect(resolution.board.cards.map((survivor) => survivor.cardId)).toEqual([
      'a-neighbour',
      'p-champion',
    ]);
  });

  it('never sweeps an opponent-side neighbour (it never contributes support)', () => {
    const opponentNeighbourBoard: LoopBoard = {
      cards: [
        sweepCard('p-left', 'player', 1, 3, 1100),
        sweepCard('a-champion', 'adversary', 2, 1, 1200),
        sweepCard('p-champion', 'player', 2, 5, 1250),
      ],
    };
    const resolution = resolveImmediateFaceOffs(opponentNeighbourBoard, {
      side: 'player',
      slotIndex: 2,
    });
    const step = resolution.steps[0]!;
    expect(step.adversarySupport.helpers).toEqual([]);
    expect(step.removedCardIds).toEqual(['a-champion']);
    expect(resolution.board.cards.map((survivor) => survivor.cardId)).toEqual([
      'p-left',
      'p-champion',
    ]);
  });

  it('is order-independent and never mutates the board it resolves (determinism)', () => {
    const fixture = losingChampionWithSupportersBoard();
    const snapshot = structuredClone(fixture);
    const first = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 2 });
    const second = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 2 });
    expect(second.steps).toEqual(first.steps);
    expect(second.board).toEqual(first.board);
    expect(fixture).toEqual(snapshot);
  });

  it('honours an explicit supportSweep: false even when the build flag is on', () => {
    // The explicit option is the test/tool override the flag-off pins use; it
    // must win over the build-configured flag and restore the legacy record.
    const resolution = resolveImmediateFaceOffs(
      losingChampionWithSupportersBoard(),
      { side: 'player', slotIndex: 2 },
      { supportSweep: false },
    );
    const step = resolution.steps[0]!;
    expect(step.removedCardIds).toEqual(['a-champion']);
    expect(resolution.board.cards.map((survivor) => survivor.cardId)).toEqual([
      'a-support-left',
      'a-support-right',
      'p-champion',
    ]);
  });
});

// ── Rules parity — player- and adversary-initiated placements ────────────────
//
// RISE-0MWMRBQCM008VZC6 (parent RISE-0MWMPAW9P002DGZF AC1). The producer's
// answer to "is the arithmetic side-agnostic?" was "maybe — verify", so this
// suite is the verification deliverable: one table-driven matrix places the
// **same contested board** and resolves it once as a player play and once as an
// adversary play, then asserts the two runs agree on everything except the
// recorded `direction`. Any inequality the matrix exposed would be recorded on
// the work item and fixed; repo reading says the arithmetic is already
// side-agnostic, so the expected outcome is "verified, no change".

/** The three face-off outcomes the matrix must cover. */
type ParityOutcome = 'win' | 'loss' | 'tie';

/** One row of the initiator parity matrix. */
interface ParityRow {
  /** The outcome the contested slot must resolve to under the fixture. */
  readonly outcome: ParityOutcome;
  /** Slot 0 (both-card/shift/cascade path) and a non-zero slot. */
  readonly slotIndex: number;
  /** The progression mechanic whose disposal policy applies. */
  readonly mechanic: ProgressionMechanic;
  /** The attrition ruleset (does the winner pay the loser's base strength?). */
  readonly attrition: boolean;
  /** The support-sweep ruleset (do the loser's helpers leave with it?). */
  readonly supportSweep: boolean;
  /** The loser-attenuation ruleset (is a loser reduced instead of removed?). */
  readonly loserAttenuation: boolean;
}

/**
 * Ruaidrí Ua Conchobair — spirit, strength 1 after the balance pass, d. 1198.
 * Contemporary with Diarmait (adult windows overlap 1136–1171).
 */
const LIGHT_SPIRIT = 'ruaidri-ua-conchobair';
/** Henry II — adversary, strength 1, 1133–1189. */
const LIGHT_ADVERSARY = 'henry-ii';
/** Raymond FitzGerald — adversary, strength 3, c. 1140–1185. */
const RAYMOND_ADVERSARY = 'raymond-fitzgerald';
/** A hand card held back so neither side is immobile before resolution. */
const HELD_SPIRIT = 'hugh-de-lacy';
/** The adversary hand card held back for the same reason. */
const HELD_ADVERSARY = 'maurice-fitzgerald-offaly';

/**
 * The contested-slot fixture for one outcome.
 *
 * Every row keeps the two champions' **base** strengths symmetric about the
 * intended result and gives each side one adjacent strength-1 supporter, so
 * both support bonuses read exactly `+1` and the totals stay win 4–3, loss 3–4
 * and tie 4–4. Every pairing coexists (adult windows overlap), so no slot is
 * voided and every support helper is eligible.
 */
interface OutcomeFixture {
  readonly playerChampion: { readonly cardId: string; readonly year: number };
  readonly playerSupporter: { readonly cardId: string; readonly year: number };
  readonly adversaryChampion: string;
  readonly adversarySupporter: string;
}

const PARITY_FIXTURES: Readonly<Record<ParityOutcome, OutcomeFixture>> = {
  // Strongbow (3) + Aoife (+1) beats the adversary Strongbow (2) + Henry II (+1).
  win: {
    playerChampion: { cardId: STRONG_SPIRIT, year: 1176 },
    playerSupporter: { cardId: LATE_SPIRIT, year: 1188 },
    adversaryChampion: STRONG_ADVERSARY,
    adversarySupporter: LIGHT_ADVERSARY,
  },
  // Diarmait (2) + Ruaidrí (+1) loses to Raymond FitzGerald (3) + Henry II (+1).
  loss: {
    playerChampion: { cardId: WEAK_SPIRIT, year: 1171 },
    playerSupporter: { cardId: LIGHT_SPIRIT, year: 1198 },
    adversaryChampion: RAYMOND_ADVERSARY,
    adversarySupporter: LIGHT_ADVERSARY,
  },
  // John de Courcy (3) + Aoife (+1) ties King John (3) + Henry II (+1).
  tie: {
    playerChampion: { cardId: TIE_SPIRIT, year: 1219 },
    playerSupporter: { cardId: LATE_SPIRIT, year: 1188 },
    adversaryChampion: OTHER_ADVERSARY,
    adversarySupporter: LIGHT_ADVERSARY,
  },
};

/**
 * The same contested board for either initiator: a champion per side at the
 * resolving slot, one adjacent strength-1 supporter per side, and a held card
 * a side so the end condition is not the constant "both immobile" verdict.
 */
function parityState(outcome: ParityOutcome, slotIndex: number): RisingState {
  const fixture = PARITY_FIXTURES[outcome];
  let state = stateWith({
    phase: 'idle',
    hand: [HELD_SPIRIT],
    adversaryHand: [HELD_ADVERSARY],
  });
  state = withPlayer(state, slotIndex, fixture.playerChampion.cardId, fixture.playerChampion.year);
  state = withAdversary(state, slotIndex, fixture.adversaryChampion);
  state = withPlayer(state, slotIndex + 1, fixture.playerSupporter.cardId, fixture.playerSupporter.year);
  state = withAdversary(state, slotIndex + 1, fixture.adversarySupporter);
  return state;
}

/** The initiator-independent seed every row resolves under. */
const PARITY_SEED = 0x5eed;

/** Everything one initiator's real resolution produced, for comparison. */
interface InitiatorRun {
  readonly direction: FaceOffDirection;
  readonly resolution: ImmediateFaceOffResolution;
  readonly foldedState: RisingState;
  readonly transcript: readonly TheRisingTranscriptEvent[];
  readonly endCondition: ProgressiveEndConditionEvaluation;
  readonly matchOutcome: MatchOutcome;
}

/**
 * Drive the **real** resolver, fold and transcript recorder for one initiator.
 *
 * Nothing is stubbed: `resolveImmediateFaceOffs` decides from the real board,
 * `foldImmediateResolution` folds the real state, and the transcript records
 * through the production `recordImmediateResolution`. The only input that
 * differs between the two initiators is `ImmediatePlacement.side` (and the
 * `direction` the caller records), which is exactly the variable under test.
 */
function runInitiator(row: ParityRow, initiator: BoardSide): InitiatorRun {
  const state = parityState(row.outcome, row.slotIndex);
  const direction: FaceOffDirection =
    initiator === 'player' ? 'player-play' : 'adversary-play';
  const resolution = resolveImmediateFaceOffs(
    stateBoardToLoopBoard(state),
    { side: initiator, slotIndex: row.slotIndex },
    {
      mechanic: row.mechanic,
      attrition: row.attrition,
      supportSweep: row.supportSweep,
      loserAttenuation: row.loserAttenuation,
      seed: PARITY_SEED,
    },
  );
  const folded = foldImmediateResolution(state, resolution, direction);
  if (folded.rejected !== null) {
    throw new Error(
      `parity fixture fold rejected at step ${folded.rejected.index}: ${folded.rejected.reason}`,
    );
  }
  const recorder = new TheRisingTranscriptRecorder(state);
  recorder.recordImmediateResolution(state.turn, resolution, {
    direction,
    startingPlayerVp: state.playerVp,
    startingAdversaryVp: state.adversaryVp,
  });
  return {
    direction,
    resolution,
    foldedState: folded.state,
    transcript: recorder.getTranscript().events,
    endCondition: evaluateProgressiveEndCondition(folded.state),
    matchOutcome: evaluateMatchOutcome(folded.state),
  };
}

/**
 * A deep copy with every `direction` field removed — the one field the two
 * initiators are *allowed* to disagree on. Everything else (outcome, totals,
 * support read-outs, removals, disposals, attrition aftermath, VP deltas,
 * `lastFaceOff`, end-condition evaluation) must survive the round-trip intact.
 */
function withoutDirection(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (key, inner) => (key === 'direction' ? undefined : inner)),
  );
}

const PARITY_OUTCOMES = ['win', 'loss', 'tie'] as const;
const PARITY_SLOTS = [0, 2] as const;
const PARITY_MECHANICS: readonly ProgressionMechanic[] = [
  'progressiveFaceOff',
  'instantFaceOff',
];

/** The full cartesian matrix: outcome × slot × mechanic × three rulesets. */
const PARITY_MATRIX: readonly ParityRow[] = PARITY_OUTCOMES.flatMap((outcome) =>
  PARITY_SLOTS.flatMap((slotIndex) =>
    PARITY_MECHANICS.flatMap((mechanic) =>
      [true, false].flatMap((attrition) =>
        [true, false].flatMap((supportSweep) =>
          [true, false].map((loserAttenuation) => ({
            outcome,
            slotIndex,
            mechanic,
            attrition,
            supportSweep,
            loserAttenuation,
          })),
        ),
      ),
    ),
  ),
);

/** The outcome the fixture's contested slot must resolve to. */
function expectedFirstOutcome(outcome: ParityOutcome): 'player' | 'adversary' | 'tie' {
  return outcome === 'win' ? 'player' : outcome === 'loss' ? 'adversary' : 'tie';
}

describe('rules parity — both face-off initiators (RISE-0MWMRBQCM008VZC6)', () => {
  it('covers every matrix row — all three outcomes, slot 0 and a non-zero slot, both mechanics and each ruleset toggle', () => {
    expect(PARITY_MATRIX).toHaveLength(
      PARITY_OUTCOMES.length
        * PARITY_SLOTS.length
        * PARITY_MECHANICS.length
        * 2 * 2 * 2,
    );
    expect(new Set(PARITY_MATRIX.map((row) => row.outcome))).toEqual(
      new Set(PARITY_OUTCOMES),
    );
    expect(new Set(PARITY_MATRIX.map((row) => row.slotIndex))).toEqual(
      new Set(PARITY_SLOTS),
    );
    expect(new Set(PARITY_MATRIX.map((row) => row.mechanic))).toEqual(
      new Set(PARITY_MECHANICS),
    );
    for (const flag of ['attrition', 'supportSweep', 'loserAttenuation'] as const) {
      expect(new Set(PARITY_MATRIX.map((row) => row[flag]))).toEqual(
        new Set([true, false]),
      );
    }
  });

  it.each([...PARITY_MATRIX])(
    'a $outcome at slot $slotIndex under $mechanic (attrition $attrition, supportSweep $supportSweep, loserAttenuation $loserAttenuation) resolves identically for both initiators',
    (row) => {
      const playerRun = runInitiator(row, 'player');
      const adversaryRun = runInitiator(row, 'adversary');

      // The row is not vacuous: the real resolver resolved the intended
      // contest, from the placement the fixture declares.
      expect(playerRun.resolution.steps.length).toBeGreaterThan(0);
      expect(playerRun.resolution.steps[0]).toMatchObject({
        slotIndex: row.slotIndex,
        outcome: expectedFirstOutcome(row.outcome),
      });

      // The scoring and the totals the matrix is meant to exercise are real.
      if (row.outcome === 'win') {
        expect(playerRun.resolution.playerVpGained).toBeGreaterThan(0);
        expect(playerRun.resolution.adversaryVpGained).toBe(0);
      } else if (row.outcome === 'loss') {
        expect(playerRun.resolution.playerVpGained).toBe(0);
        expect(playerRun.resolution.adversaryVpGained).toBeGreaterThan(0);
      } else {
        expect(playerRun.resolution.playerVpGained).toBe(0);
        expect(playerRun.resolution.adversaryVpGained).toBe(0);
      }

      // Each initiator records its own direction...
      expect(playerRun.direction).toBe('player-play');
      expect(adversaryRun.direction).toBe('adversary-play');
      const recordedDirections = (run: InitiatorRun): readonly string[] =>
        run.transcript.flatMap((event) =>
          event.type === 'immediate-face-off' ? [event.direction] : [],
        );
      expect(recordedDirections(playerRun)).toEqual(
        playerRun.resolution.steps.map(() => 'player-play'),
      );
      expect(recordedDirections(adversaryRun)).toEqual(
        adversaryRun.resolution.steps.map(() => 'adversary-play'),
      );

      // ...and it is the **only** difference: the resolution (outcome, totals,
      // support read-outs, removals, disposals, attrition aftermath, VP deltas),
      // the folded state (board, VP totals, `lastFaceOff`), the recorded
      // transcript, the end condition and the match outcome all agree.
      expect(withoutDirection(adversaryRun)).toEqual(withoutDirection(playerRun));
    },
  );
});
