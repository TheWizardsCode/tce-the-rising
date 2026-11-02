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
  type RisingState,
} from '../../src/TheRisingState';
import {
  foldImmediateResolution,
  resolveImmediateFaceOffs,
  stateBoardToLoopBoard,
  type ImmediatePlacement,
  type LoopBoard,
} from '../../src/TheRisingRules';
import {
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';
import { zoneCensus, zoneViolations } from './risingMatchHarness';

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
  it('folds a slot-0 both-card resolution: both cards leave, survivors shift left, VP accrues', () => {
    const before = contestedSlotZeroState();
    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(before),
      SLOT_ZERO_PLACEMENT,
    );

    const folded = foldImmediateResolution(before, resolution, 'player-play');

    // Both slot-0 cards are gone for good.
    expect(slotOf(folded.state, STRONG_SPIRIT)).toBe(-1);
    expect(slotOf(folded.state, STRONG_ADVERSARY)).toBe(-1);
    // The survivors moved one slot towards the present (slot 4 stays empty).
    expect(slotOf(folded.state, WEAK_SPIRIT)).toBe(1);
    expect(slotOf(folded.state, OTHER_ADVERSARY)).toBe(2);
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
    // Both tied cards are gone; the survivors shifted one slot towards the present.
    expect(slotOf(folded.state, TIE_SPIRIT)).toBe(-1);
    expect(slotOf(folded.state, OTHER_ADVERSARY)).toBe(-1);
    expect(slotOf(folded.state, WEAK_SPIRIT)).toBe(1);
    expect(slotOf(folded.state, STRONG_ADVERSARY)).toBe(2);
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

    // The player's Ormond card survives (slot 0 resolved with a shift, so it
    // slides slot 3 → 2); the adversary's Ormond card is gone.
    expect(
      topOfStack(folded.state.board, 2, 'player')?.spiritId,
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
    // survives (shifted to slot 2 by the slot-0 shift).
    const survivors = resolution.board.cards;
    expect(survivors).toHaveLength(1);
    expect(survivors[0]).toMatchObject({ side: 'player', slotIndex: 2, cardId: COLLIDING });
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

    // An extra shift is legal (slot 0 is empty): every other card slides left
    // again, but the removed card stays gone.
    const shifted = transition(folded.state, { type: 'shift-timeline' }).state;
    expect(slotOf(shifted, WEAK_SPIRIT)).toBe(0);
    expect(boardCardIds(shifted)).not.toContain(STRONG_SPIRIT);
    expect(boardCardIds(shifted)).not.toContain(STRONG_ADVERSARY);

    // A repaint rebuilds the board from the settled state (exactly what the
    // renderer does via `stateBoardToLoopBoard`): a stale copy of the removed
    // card must not repopulate the slots.
    const repainted = stateBoardToLoopBoard(shifted);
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
      // needed no bump of its own (the version is 6 for the retired +1
      // chronological bonus, RISE-0MVTU0HG7002DZWM).
      expect(restored.drawDeck).toEqual(folded.state.drawDeck);
      expect(restored.adversaryDiscard).toEqual(folded.state.adversaryDiscard);
      expect(restored.drawDeck[restored.drawDeck.length - 1]).toBe(STRONG_SPIRIT);
      expect(restored.adversaryDiscard).toContain(STRONG_ADVERSARY);
      expect(RISING_STATE_VERSION, 'the disposal must not bump the state version').toBe(6);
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
