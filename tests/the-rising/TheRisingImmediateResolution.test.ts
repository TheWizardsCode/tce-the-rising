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

import { describe, expect, it } from 'vitest';
import {
  BOARD_SLOT_COUNT,
  createInitialState,
  deserializeRisingState,
  serializeRisingState,
  transition,
  type RisingState,
} from '../../src/TheRisingState';
import {
  foldImmediateResolution,
  resolveImmediateFaceOffs,
  stateBoardToLoopBoard,
  type ImmediatePlacement,
} from '../../src/TheRisingRules';

// ── Fixtures ────────────────────────────────────────────────

/** Ruaidrí Ua Conchobair — strength 3, dies 1198. */
const STRONG_SPIRIT = 'ruaidri-ua-conchobair';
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
      ? { ...slot, player: { spiritId, eraId: PLAYER_ERA, year } }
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
      ? { ...slot, adversary: { adversaryId, eraId: PLAYER_ERA } }
      : slot,
  );
  return { ...state, board };
}

/** Every card id (either side) currently on a state's board. */
function boardCardIds(state: RisingState): string[] {
  return state.board.flatMap((slot) => [
    ...(slot.player ? [slot.player.spiritId] : []),
    ...(slot.adversary ? [slot.adversary.adversaryId] : []),
  ]);
}

/** The slot a card occupies on a state's board, or `-1`. */
function slotOf(state: RisingState, cardId: string): number {
  return state.board.findIndex(
    (slot) => slot.player?.spiritId === cardId || slot.adversary?.adversaryId === cardId,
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
    expect(folded.state.board[BOARD_SLOT_COUNT - 1]).toEqual({ player: null, adversary: null });
    // The winner scored both cards: the loser's strength (2) + its own (3).
    expect(folded.state.playerVp).toBe(5);
    expect(folded.state.adversaryVp).toBe(0);
    expect(folded.applied).toBe(resolution.steps.length);
    expect(folded.rejected).toBeNull();
  });

  it('scopes removals to the resolving side (a shared id on the other side survives)', () => {
    // `james-butler-ormond` is both a spirit and an adversary card id, so a
    // removal keyed on the raw id would also wipe the **other side's** card of
    // the same name on an unrelated slot (RISE-0MVNABLJG000FLRQ).
    let state = stateWith({ phase: 'idle' });
    // Slot 0: a coexisting pair (1630–1691 vs 1610–1688) the player wins, so
    // the adversary `james-butler-ormond` is the removed loser.
    state = withPlayer(state, 0, 'richard-talbot-tyrconnell', 1630);
    state = withAdversary(state, 0, 'james-butler-ormond');
    // The player's own `james-butler-ormond` (1359–1405) sits elsewhere and is
    // no part of this battle: it must survive the removal.
    state = withPlayer(state, 3, 'james-butler-ormond', 1359);

    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(state),
      { side: 'player', slotIndex: 0 },
    );
    expect(resolution.steps).toHaveLength(1);
    const folded = foldImmediateResolution(state, resolution, 'player-play');
    expect(folded.rejected).toBeNull();

    // The player's same-named card survives (slot 0 resolved with a shift, so
    // it slides slot 3 → 2); the adversary's same-named card is gone.
    expect(
      folded.state.board[2]?.player?.spiritId,
      'the player card sharing the removed adversary id survives the shift',
    ).toBe('james-butler-ormond');
    expect(
      folded.state.board.some((slot) => slot.adversary?.adversaryId === 'james-butler-ormond'),
    ).toBe(false);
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
    state = withAdversary(state, 1, OTHER_ADVERSARY);

    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(state),
      SLOT_ZERO_PLACEMENT,
    );
    const folded = foldImmediateResolution(state, resolution, 'player-play');
    expect(folded.rejected).toBeNull();
    // The reported shape: both slot-0 cards removed.
    expect(boardCardIds(folded.state)).not.toContain(STRONG_SPIRIT);
    expect(boardCardIds(folded.state)).not.toContain(STRONG_ADVERSARY);

    // Now the "first card placed afterwards": the removed cards must stay gone.
    const placed = transition(folded.state, {
      type: 'place-spirit',
      slotIndex: 3,
      placement: { spiritId: WEAK_SPIRIT, eraId: PLAYER_ERA, year: 1135 },
    }).state;

    expect(placed.board.some((slot) => slot.player?.spiritId === WEAK_SPIRIT)).toBe(true);
    expect(boardCardIds(placed)).not.toContain(STRONG_SPIRIT);
    expect(boardCardIds(placed)).not.toContain(STRONG_ADVERSARY);
  });

  it('a removed card never comes back across a chain of later placements', () => {
    // The bug's reported shape, over a whole sequence: every card a resolution
    // removed must stay off the board no matter what is placed afterwards.
    let state = stateWith({ phase: 'idle', hand: [WEAK_SPIRIT, LATE_SPIRIT] });
    state = withPlayer(state, 0, STRONG_SPIRIT, 1116);
    state = withAdversary(state, 0, STRONG_ADVERSARY);
    state = withAdversary(state, 1, OTHER_ADVERSARY);

    const removedIds = new Set<string>();

    // Turn 1: the slot-0 battle resolves and both cards leave forever.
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
