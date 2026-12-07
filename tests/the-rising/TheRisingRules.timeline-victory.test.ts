/**
 * 1916: The Rising — the timeline-control predicate and the composed match
 * outcome (RISE-0MW2AYVZJ0065D2U; parent RISE-0MW12YSRB007979Y AC2–AC3).
 *
 * The timeline-victory ruleset adds a second way to win: a side that holds **at
 * least one of its own characters in each of the five slots** controls the
 * whole timeline. The rules layer answers two questions, both pure and
 * renderer-free:
 *
 * - {@link evaluateTimelineControl} — who, if anyone, controls the entire
 *   timeline, plus each side's coverage; and
 * - {@link evaluateMatchOutcome} — the settled match outcome, which routes
 *   through the build-time flag and the unchanged victory-point rule
 *   ({@link evaluateConfirmedMatchOutcome}).
 *
 * The producer's decisions are pinned here: **Q1=A** own occupancy (an
 * opposing character may share a slot), **Q2=A** (reversed on 2026-11-12 — the
 * wall now ENDS the match when completed; the earlier Q2=B "never ends early"
 * answer was superseded) and **Q3=A** simultaneous control falls back to the
 * victory-point totals.
 *
 * @module tests/the-rising/TheRisingRules.timeline-victory.test
 */

import { afterEach, describe, expect, it } from 'vitest';
import {
  evaluateConfirmedMatchOutcome,
  evaluateMatchOutcome,
  evaluateProgressiveEndCondition,
  evaluateTimelineControl,
} from '../../src/TheRisingRules';
import {
  BOARD_SLOT_COUNT,
  createInitialState,
  type AdversaryPlacement,
  type BoardSlot,
  type RisingState,
  type SpiritPlacement,
} from '../../src/TheRisingState';
import { resetTimelineVictoryOverride, setTimelineVictoryOverride } from '../../src/TheRisingTimelineVictory';

afterEach(() => {
  resetTimelineVictoryOverride();
});

/** Every board slot index, in timeline order. */
const ALL_SLOTS: readonly number[] = Array.from(
  { length: BOARD_SLOT_COUNT },
  (_unused, slot) => slot,
);

/** One player placement for a synthetic card id. */
function spiritPlacement(spiritId: string): SpiritPlacement {
  return { spiritId, eraId: 'fixture-era', year: 1400 };
}

/** One adversary placement for a synthetic card id. */
function adversaryPlacement(adversaryId: string): AdversaryPlacement {
  return { adversaryId, eraId: 'fixture-era' };
}

/** The cards a state's board holds, keyed by side and slot. */
interface BoardFill {
  /** Player cards, per slot (the entry's length is the stack depth). */
  readonly player?: Readonly<Record<number, readonly string[]>>;
  /** Adversary cards, per slot (the entry's length is the stack depth). */
  readonly adversary?: Readonly<Record<number, readonly string[]>>;
}

/**
 * A state carrying exactly the given board, with no hands or decks.
 *
 * The predicate is deliberately **roster-free**: it counts a side's own
 * occupancy of each slot, so a synthetic placement expresses the geometry
 * without restating shipped card data.
 */
function stateWith(
  fill: BoardFill,
  options: { readonly playerVp?: number; readonly adversaryVp?: number } = {},
): RisingState {
  const board: BoardSlot[] = Array.from({ length: BOARD_SLOT_COUNT }, () => ({
    player: [],
    adversary: [],
  }));
  const cards = (ids: readonly string[]): SpiritPlacement[] =>
    ids.map((id) => spiritPlacement(id));
  for (const [slot, ids] of Object.entries(fill.player ?? {})) {
    board[Number(slot)] = { ...board[Number(slot)]!, player: cards(ids) };
  }
  for (const [slot, ids] of Object.entries(fill.adversary ?? {})) {
    const index = Number(slot);
    board[index] = {
      ...board[index]!,
      adversary: ids.map((id) => adversaryPlacement(id)),
    };
  }
  return {
    ...createInitialState({
      startingHand: [],
      adversaryHand: [],
      drawDeck: [],
      adversaryDeck: [],
    }),
    board,
    playerVp: options.playerVp ?? 0,
    adversaryVp: options.adversaryVp ?? 0,
  };
}

/** A board-fill record holding one player card in each of `slots`. */
function playerOwns(slots: readonly number[]): BoardFill {
  const player: Record<number, readonly string[]> = {};
  for (const slot of slots) {
    player[slot] = [`player-${slot}`];
  }
  return { player };
}

/** A board-fill record holding one adversary card in each of `slots`. */
function adversaryOwns(slots: readonly number[]): BoardFill {
  const adversary: Record<number, readonly string[]> = {};
  for (const slot of slots) {
    adversary[slot] = [`adversary-${slot}`];
  }
  return { adversary };
}

/** Merge two board fills, keeping both sides' cards. */
function mergeFills(left: BoardFill, right: BoardFill): BoardFill {
  return {
    player: { ...left.player, ...right.player },
    adversary: { ...left.adversary, ...right.adversary },
  };
}

// ── The timeline-control predicate (AC1, Q1=A) ──────────────

describe('evaluateTimelineControl', () => {
  it('reports the player as controlling the whole timeline when every slot holds a player card', () => {
    const evaluation = evaluateTimelineControl(stateWith(playerOwns(ALL_SLOTS)));

    expect(evaluation.controllingSide).toBe('player');
    expect(evaluation.playerCoverage).toBe(BOARD_SLOT_COUNT);
    expect(evaluation.adversaryCoverage).toBe(0);
  });

  it('reports the adversary as controlling the whole timeline when every slot holds an adversary card', () => {
    const evaluation = evaluateTimelineControl(stateWith(adversaryOwns(ALL_SLOTS)));

    expect(evaluation.controllingSide).toBe('adversary');
    expect(evaluation.playerCoverage).toBe(0);
    expect(evaluation.adversaryCoverage).toBe(BOARD_SLOT_COUNT);
  });

  it('reports no controlling side on an empty board', () => {
    const evaluation = evaluateTimelineControl(stateWith({}));

    expect(evaluation.controllingSide).toBeNull();
    expect(evaluation.playerCoverage).toBe(0);
    expect(evaluation.adversaryCoverage).toBe(0);
  });

  it('counts one slot towards coverage whichever slot a lone card occupies', () => {
    for (const slot of ALL_SLOTS) {
      const evaluation = evaluateTimelineControl(stateWith(playerOwns([slot])));

      expect(evaluation.playerCoverage).toBe(1);
      expect(evaluation.controllingSide).toBeNull();
    }
  });

  it('reports no controlling side when any single slot is missing a card', () => {
    for (const missing of ALL_SLOTS) {
      const evaluation = evaluateTimelineControl(
        stateWith(playerOwns(ALL_SLOTS.filter((slot) => slot !== missing))),
      );

      expect(evaluation.playerCoverage).toBe(BOARD_SLOT_COUNT - 1);
      expect(evaluation.controllingSide).toBeNull();
    }
  });

  it('keeps control when an opposing character shares a controlled slot (Q1=A)', () => {
    const evaluation = evaluateTimelineControl(
      stateWith(mergeFills(playerOwns(ALL_SLOTS), adversaryOwns([2]))),
    );

    expect(evaluation.controllingSide).toBe('player');
    expect(evaluation.playerCoverage).toBe(BOARD_SLOT_COUNT);
    expect(evaluation.adversaryCoverage).toBe(1);
  });

  it('counts a slot once however deep the side stacks it', () => {
    const deepest = stateWith({
      player: {
        0: ['player-a'],
        1: ['player-b'],
        2: ['player-c', 'player-d', 'player-e'],
        3: ['player-f'],
        4: ['player-g', 'player-h'],
      },
    });

    const evaluation = evaluateTimelineControl(deepest);

    expect(evaluation.controllingSide).toBe('player');
    expect(evaluation.playerCoverage).toBe(BOARD_SLOT_COUNT);
  });

  it('reports no controlling side when both sides hold every slot (Q3=A fallback)', () => {
    const evaluation = evaluateTimelineControl(
      stateWith(mergeFills(playerOwns(ALL_SLOTS), adversaryOwns(ALL_SLOTS))),
    );

    expect(evaluation.controllingSide).toBeNull();
    expect(evaluation.playerCoverage).toBe(BOARD_SLOT_COUNT);
    expect(evaluation.adversaryCoverage).toBe(BOARD_SLOT_COUNT);
  });

  it('is total and deterministic: an unknown card still counts as its side’s occupancy', () => {
    const state = stateWith(playerOwns(ALL_SLOTS));

    const first = evaluateTimelineControl(state);
    const second = evaluateTimelineControl(state);

    expect(first).toEqual(second);
    expect(first.controllingSide).toBe('player');
  });

  it('accepts a board override so a caller can evaluate a prospective board', () => {
    const state = stateWith(playerOwns([0, 1]));
    const board = stateWith(playerOwns(ALL_SLOTS)).board;

    expect(evaluateTimelineControl(state).controllingSide).toBeNull();
    expect(evaluateTimelineControl(state, { board }).controllingSide).toBe('player');
  });
});

// ── The composed match outcome (AC2, Q2=B, Q3=A) ────────────

describe('evaluateMatchOutcome', () => {
  it('awards the match to the controlling side even with fewer victory points', () => {
    const state = stateWith(playerOwns(ALL_SLOTS), { playerVp: 1, adversaryVp: 9 });

    const outcome = evaluateMatchOutcome(state, { timelineVictory: true });

    expect(outcome.winner).toBe('player');
    expect(outcome.decidedBy).toBe('timeline-control');
    expect(outcome.controllingSide).toBe('player');
    expect(outcome.tie).toBe(false);
    expect(outcome.playerVp).toBe(1);
    expect(outcome.adversaryVp).toBe(9);
  });

  it('awards the match to a controlling adversary even with fewer victory points', () => {
    const state = stateWith(adversaryOwns(ALL_SLOTS), { playerVp: 8, adversaryVp: 2 });

    const outcome = evaluateMatchOutcome(state, { timelineVictory: true });

    expect(outcome.winner).toBe('adversary');
    expect(outcome.decidedBy).toBe('timeline-control');
    expect(outcome.controllingSide).toBe('adversary');
    expect(outcome.tie).toBe(false);
  });

  it('reports a timeline-control win as decisive even when the victory points are level', () => {
    const state = stateWith(playerOwns(ALL_SLOTS), { playerVp: 4, adversaryVp: 4 });

    const outcome = evaluateMatchOutcome(state, { timelineVictory: true });

    expect(outcome.winner).toBe('player');
    expect(outcome.decidedBy).toBe('timeline-control');
    // `tie` stays factual — the VP totals really are equal.
    expect(outcome.tie).toBe(true);
  });

  it('falls back to the victory-point rule when both sides control the timeline', () => {
    const state = stateWith(mergeFills(playerOwns(ALL_SLOTS), adversaryOwns(ALL_SLOTS)), {
      playerVp: 2,
      adversaryVp: 7,
    });

    const outcome = evaluateMatchOutcome(state, { timelineVictory: true });

    expect(outcome.decidedBy).toBe('victory-points');
    expect(outcome.controllingSide).toBeNull();
    expect(outcome.winner).toBe('adversary');
  });

  it('falls back to the victory-point rule when neither side controls the timeline', () => {
    const state = stateWith(playerOwns([0, 1, 2, 3]), { playerVp: 5, adversaryVp: 3 });

    const outcome = evaluateMatchOutcome(state, { timelineVictory: true });

    expect(outcome.decidedBy).toBe('victory-points');
    expect(outcome.controllingSide).toBeNull();
    expect(outcome.winner).toBe('player');
  });

  it('keeps the level-standing player win when nobody controls and the VP are level (D2)', () => {
    const state = stateWith(playerOwns([0]), { playerVp: 4, adversaryVp: 4 });

    const outcome = evaluateMatchOutcome(state, { timelineVictory: true });

    expect(outcome.decidedBy).toBe('victory-points');
    expect(outcome.tie).toBe(true);
    expect(outcome.winner).toBe('player');
  });

  it('ignores timeline control when the flag is off, while still reporting the coverage', () => {
    const state = stateWith(playerOwns(ALL_SLOTS), { playerVp: 1, adversaryVp: 9 });

    const outcome = evaluateMatchOutcome(state, { timelineVictory: false });

    expect(outcome.decidedBy).toBe('victory-points');
    expect(outcome.winner).toBe('adversary');
    expect(outcome.controllingSide).toBe('player');
  });

  it('reads the build-time flag through the resolver by default', () => {
    const state = stateWith(playerOwns(ALL_SLOTS), { playerVp: 1, adversaryVp: 9 });

    setTimelineVictoryOverride(false);
    expect(evaluateMatchOutcome(state).decidedBy).toBe('victory-points');

    setTimelineVictoryOverride(true);
    expect(evaluateMatchOutcome(state).decidedBy).toBe('timeline-control');
  });

  it('agrees with the unchanged VP rule whenever the VP totals decide', () => {
    for (const [playerVp, adversaryVp] of [
      [3, 1],
      [1, 3],
      [2, 2],
    ] as const) {
      const state = stateWith({}, { playerVp, adversaryVp });

      const outcome = evaluateMatchOutcome(state, { timelineVictory: true });

      expect(outcome).toMatchObject(
        evaluateConfirmedMatchOutcome(playerVp, adversaryVp),
      );
      expect(outcome.decidedBy).toBe('victory-points');
    }
  });

  it('grants the opponent a final chance when a side completes the wall (Q1=A)', () => {
    const base = stateWith(playerOwns(ALL_SLOTS), { playerVp: 0, adversaryVp: 0 });
    // Give both sides a card so neither is immobile: the completed wall grants
    // the opponent its single final turn instead of ending the match
    // (RISE-0MX1TBYQ4005NWI3 — supersedes the immediate-wall decision Q2=A of
    // RISE-0MW7V58ZP0058NMI).
    const state: RisingState = {
      ...base,
      hand: ['player-card'],
      drawDeck: ['player-deck'],
      adversaryHand: ['adversary-card'],
      adversaryDeck: ['adversary-deck'],
    };

    const end = evaluateProgressiveEndCondition(state);

    // The player has a character in every slot, so the wall is complete, but
    // the match is NOT over: the adversary is owed one final turn.
    expect(end.immobileSides).toEqual([]);
    expect(end.controllingSide).toBe('player');
    expect(end.wallEnded).toBe(false);
    expect(end.finalChanceDue).toBe(true);
    expect(end.over).toBe(false);
  });

  it('grants the player a final chance when the adversary completes the wall', () => {
    const base = stateWith(adversaryOwns(ALL_SLOTS), { playerVp: 0, adversaryVp: 0 });
    const state: RisingState = {
      ...base,
      hand: ['player-card'],
      drawDeck: ['player-deck'],
      adversaryHand: ['adversary-card'],
      adversaryDeck: ['adversary-deck'],
    };

    const end = evaluateProgressiveEndCondition(state);

    expect(end.immobileSides).toEqual([]);
    expect(end.controllingSide).toBe('adversary');
    expect(end.wallEnded).toBe(false);
    expect(end.finalChanceDue).toBe(true);
    expect(end.over).toBe(false);
  });

  it('does not end on the wall when both sides hold every slot (Q3=A VP fallback)', () => {
    const base = stateWith(mergeFills(playerOwns(ALL_SLOTS), adversaryOwns(ALL_SLOTS)), {
      playerVp: 0,
      adversaryVp: 0,
    });
    const state: RisingState = {
      ...base,
      hand: ['player-card'],
      drawDeck: ['player-deck'],
      adversaryHand: ['adversary-card'],
      adversaryDeck: ['adversary-deck'],
    };

    const end = evaluateProgressiveEndCondition(state);

    // Simultaneous double control: no single side owns the timeline, so the
    // wall does not end the match — the unchanged VP rule decides at the
    // immobility trigger (AC4 / Q3=A).
    expect(end.controllingSide).toBeNull();
    expect(end.wallEnded).toBe(false);
    expect(end.over).toBe(false);
  });

  it('never ends on the wall when the flag is off (Q3=A)', () => {
    const base = stateWith(playerOwns(ALL_SLOTS), { playerVp: 0, adversaryVp: 0 });
    const state: RisingState = {
      ...base,
      hand: ['player-card'],
      drawDeck: ['player-deck'],
      adversaryHand: ['adversary-card'],
      adversaryDeck: ['adversary-deck'],
    };

    setTimelineVictoryOverride(false);
    const end = evaluateProgressiveEndCondition(state);

    // With the timeline-victory ruleset disabled only the immobility end
    // applies; a completed wall is a board fact but never an end trigger.
    expect(end.controllingSide).toBe('player');
    expect(end.wallEnded).toBe(false);
    expect(end.over).toBe(false);
  });
});
