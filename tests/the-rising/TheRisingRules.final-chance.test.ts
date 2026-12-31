/**
 * 1916: The Rising — the **final chance** test spine
 * (parent RISE-0MX1TBYQ4005NWI3, child RISE-0MX1X0T1L001E4W2).
 *
 * The final-chance rule delays the whole-timeline wall end by one turn: when a
 * side completes its wall the opponent gets exactly one turn to break it, and a
 * face-off **win or exact tie** keeps the match alive (Q2=B) while a loss (or
 * any non-slot-taking action) forfeits (Q3=B).
 *
 * This module is the **green-by-construction regression spine**: it pins the
 * **unchanged facts** the rule builds on so the later children can change the
 * end-of-match behaviour without silently breaking any of them. Every case here
 * is expected to pass against the *pre-change* rules layer; the final-chance
 * cases themselves live in the later children (state, rules, adversary,
 * controller, harness, presentation, docs).
 *
 * The facts pinned are:
 *
 * 1. **Timeline control** — own occupancy of every slot ({@link
 *    evaluateTimelineControl}, Q1=A), shared slots count for both sides and
 *    double control is `null`.
 * 2. **Composed match outcome** — the wall wins on timeline control, otherwise
 *    the unchanged victory-point rule decides ({@link evaluateMatchOutcome}).
 * 3. **Face-off resolution** — a contested slot resolves to a win, a loss or an
 *    **exact tie** (mutual destruction empties the slot), the three states the
 *    final chance grades a placement by ({@link resolveImmediateFaceOffs}).
 * 4. **Immobility** — a side with no legal action (empty hand and empty deck)
 *    ends the match even with no wall ({@link
 *    evaluateProgressiveEndCondition}).
 * 5. **Save schema round-trip** — a state serialises and deserialises
 *    structurally identically ({@link RISING_STATE_VERSION}).
 * 6. **Adversary determinism** — the same state always yields the same decision
 *    ({@link adversaryDecision}).
 *
 * **Recorded baseline (2026-11-29, pre-final-chance).**
 * - `RISING_STATE_VERSION` is `7` (the final-chance grant bumps it to `8`).
 * - The adversary decision ladder is, in descending priority: winning place →
 *   moment → denial place → sacrifice place → draw → retire → discard/least-bad
 *   place. The final chance adds a wall-breaking preference **above** the draw
 *   and discard rungs without reordering the rest.
 *
 * @module tests/the-rising/TheRisingRules.final-chance.test
 */

import { afterEach, describe, expect, it } from 'vitest';
import {
  evaluateFinalChance,
  evaluateFinalChanceSettlement,
  evaluateMatchOutcome,
  evaluateProgressiveEndCondition,
  evaluateTimelineControl,
  resolveImmediateFaceOffs,
  type BoardCard,
  type LoopBoard,
} from '../../src/TheRisingRules';
import {
  BOARD_SLOT_COUNT,
  RISING_STATE_VERSION,
  createInitialState,
  deserializeRisingState,
  serializeRisingState,
  type BoardSlot,
  type RisingState,
  type SpiritPlacement,
} from '../../src/TheRisingState';
import { resetTimelineVictoryOverride } from '../../src/TheRisingTimelineVictory';
import { adversaryDecision } from '../../src/TheRisingAdversary';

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

/** The cards a state's board holds, keyed by side and slot. */
interface BoardFill {
  readonly player?: Readonly<Record<number, readonly string[]>>;
  readonly adversary?: Readonly<Record<number, readonly string[]>>;
}

/**
 * A state carrying exactly the given board, with no hands or decks.
 *
 * Mirrors the timeline-victory test's fixture: the timeline predicate is
 * roster-free, so a synthetic placement expresses the geometry without
 * restating shipped card data.
 */
function stateWith(
  fill: BoardFill,
  options: { readonly playerVp?: number; readonly adversaryVp?: number } = {},
): RisingState {
  const board: BoardSlot[] = Array.from({ length: BOARD_SLOT_COUNT }, () => ({
    player: [],
    adversary: [],
  }));
  for (const [slot, ids] of Object.entries(fill.player ?? {})) {
    board[Number(slot)] = {
      ...board[Number(slot)]!,
      player: ids.map((id) => spiritPlacement(id)),
    };
  }
  for (const [slot, ids] of Object.entries(fill.adversary ?? {})) {
    const index = Number(slot);
    board[index] = {
      ...board[index]!,
      adversary: ids.map((id) => ({ adversaryId: id, eraId: 'fixture-era' })),
    };
  }
  return {
    ...createInitialState({ startingHand: [], adversaryHand: [], drawDeck: [], adversaryDeck: [] }),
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

/** One synthetic board card for a resolution fixture. */
function boardCard(
  cardId: string,
  side: 'player' | 'adversary',
  slotIndex: number,
  strength: number,
  deathYear: number,
): BoardCard {
  return { cardId, side, slotIndex, stackIndex: 0, strength, deathYear };
}

/**
 * A minimal board whose **only** occupied slot is `slotIndex`, carrying one
 * card per side — so the face-off totals are exactly the two base strengths
 * (no neighbours, no support, no chronological terms).
 */
function loneContest(
  slotIndex: number,
  playerStrength: number,
  adversaryStrength: number,
): LoopBoard {
  return {
    cards: [
      boardCard('p1', 'player', slotIndex, playerStrength, 1400),
      boardCard('a1', 'adversary', slotIndex, adversaryStrength, 1400),
    ],
  };
}

// ── 1. Timeline control (Q1=A) ──────────────────────────────

describe('spine: the whole-timeline wall is pure board control', () => {
  it('reports the wall-builder as controlling every slot', () => {
    expect(evaluateTimelineControl(stateWith(playerOwns(ALL_SLOTS))).controllingSide).toBe('player');
    expect(evaluateTimelineControl(stateWith(adversaryOwns(ALL_SLOTS))).controllingSide).toBe('adversary');
  });

  it('reports no control when any single slot is missing the side’s own card', () => {
    for (const missing of ALL_SLOTS) {
      const evaluation = evaluateTimelineControl(
        stateWith(playerOwns(ALL_SLOTS.filter((slot) => slot !== missing))),
      );
      expect(evaluation.playerCoverage).toBe(BOARD_SLOT_COUNT - 1);
      expect(evaluation.controllingSide).toBeNull();
    }
  });

  it('counts a shared slot towards both sides (Q1=A)', () => {
    const evaluation = evaluateTimelineControl(
      stateWith(mergeFills(playerOwns(ALL_SLOTS), adversaryOwns([2]))),
    );
    expect(evaluation.controllingSide).toBe('player');
    expect(evaluation.adversaryCoverage).toBe(1);
  });

  it('reports no controlling side when both sides hold every slot (Q3=A)', () => {
    const evaluation = evaluateTimelineControl(
      stateWith(mergeFills(playerOwns(ALL_SLOTS), adversaryOwns(ALL_SLOTS))),
    );
    expect(evaluation.controllingSide).toBeNull();
  });
});

// ── 2. Composed match outcome ───────────────────────────────

describe('spine: the wall decides on timeline control, else victory points', () => {
  it('awards a completed wall the match on timeline control even at a VP deficit', () => {
    const outcome = evaluateMatchOutcome(
      stateWith(playerOwns(ALL_SLOTS), { playerVp: 1, adversaryVp: 9 }),
      { timelineVictory: true },
    );
    expect(outcome.winner).toBe('player');
    expect(outcome.decidedBy).toBe('timeline-control');
  });

  it('falls back to the unchanged victory-point rule when no side controls the wall', () => {
    const outcome = evaluateMatchOutcome(
      stateWith(playerOwns([0, 1]), { playerVp: 2, adversaryVp: 5 }),
      { timelineVictory: true },
    );
    expect(outcome.decidedBy).toBe('victory-points');
    expect(outcome.winner).toBe('adversary');
  });

  it('keeps a level VP standing a player win when no wall decides (D2)', () => {
    const outcome = evaluateMatchOutcome(stateWith(playerOwns([0]), { playerVp: 4, adversaryVp: 4 }), {
      timelineVictory: true,
    });
    expect(outcome.decidedBy).toBe('victory-points');
    expect(outcome.tie).toBe(true);
    expect(outcome.winner).toBe('player');
  });

  it('ignores the wall for the decision when the build flag is off', () => {
    const outcome = evaluateMatchOutcome(
      stateWith(playerOwns(ALL_SLOTS), { playerVp: 1, adversaryVp: 9 }),
      { timelineVictory: false },
    );
    expect(outcome.decidedBy).toBe('victory-points');
    expect(outcome.winner).toBe('adversary');
  });
});

// ── 3. Face-off resolution: win / loss / exact tie (Q2=B) ────

describe('spine: a contested slot resolves to a win, a loss or a mutual-destruction tie', () => {
  it('a stronger player card wins the slot and the loser is removed', () => {
    const resolution = resolveImmediateFaceOffs(
      loneContest(1, 6, 2),
      { side: 'player', slotIndex: 1 },
      { mechanic: 'progressiveFaceOff' },
    );
    const step = resolution.steps[0]!;
    expect(step.outcome).toBe('player');
    expect(step.winner).toBe('player');
    expect(step.tie).toBe(false);
    expect(step.removedCardIds).toContain('a1');
    expect(step.removedCardIds).not.toContain('p1');
  });

  it('a stronger adversary card wins the slot and the player card is removed', () => {
    const resolution = resolveImmediateFaceOffs(
      loneContest(1, 2, 6),
      { side: 'adversary', slotIndex: 1 },
      { mechanic: 'progressiveFaceOff' },
    );
    const step = resolution.steps[0]!;
    expect(step.outcome).toBe('adversary');
    expect(step.winner).toBe('adversary');
    expect(step.removedCardIds).toContain('p1');
    expect(step.removedCardIds).not.toContain('a1');
  });

  it('an exact tie is a mutual destruction that removes both cards and scores nothing', () => {
    const resolution = resolveImmediateFaceOffs(
      loneContest(1, 4, 4),
      { side: 'adversary', slotIndex: 1 },
      { mechanic: 'progressiveFaceOff' },
    );
    const step = resolution.steps[0]!;
    expect(step.outcome).toBe('tie');
    expect(step.winner).toBeNull();
    expect(step.loser).toBeNull();
    // Both cards leave, so a tie into a wall slot removes the wall-builder’s
    // card and breaks the wall (the AC2 premise).
    expect(step.removedCardIds).toEqual(expect.arrayContaining(['p1', 'a1']));
    expect(step.playerVp).toBe(0);
    expect(step.adversaryVp).toBe(0);
  });
});

// ── 4. Immobility end (independent of the wall) ─────────────

describe('spine: immobility is a separate end trigger', () => {
  it('a side with an empty hand and empty deck ends the match', () => {
    const state = stateWith(playerOwns([0]), { playerVp: 1, adversaryVp: 0 });
    // The stateWith fixture leaves both sides empty (no hand/deck), so this is
    // the immobility end, not a wall end.
    const end = evaluateProgressiveEndCondition(state);
    expect(end.playerImmobile).toBe(true);
    expect(end.adversaryImmobile).toBe(true);
    expect(end.immobileSides).toEqual(['player', 'adversary']);
    expect(end.wallEnded).toBe(false);
    expect(end.over).toBe(true);
  });

  it('does not report immobility while a side still holds a legal action', () => {
    const base = stateWith(playerOwns([0]));
    const state: RisingState = {
      ...base,
      hand: ['player-card'],
      drawDeck: ['player-deck'],
      adversaryHand: ['adversary-card'],
      adversaryDeck: ['adversary-deck'],
    };
    const end = evaluateProgressiveEndCondition(state);
    expect(end.immobileSides).toEqual([]);
    expect(end.over).toBe(false);
  });
});

// ── 5. Save schema round-trip ───────────────────────────────

describe('spine: the save schema round-trips and carries the current version', () => {
  it('serialises then deserialises structurally identically', () => {
    const state = createInitialState({ seed: 7 });
    const restored = deserializeRisingState(serializeRisingState(state));
    expect(restored).toEqual(state);
  });

  it('stamps the state with the exported schema version', () => {
    const state = createInitialState({ seed: 7 });
    expect(state.version).toBe(RISING_STATE_VERSION);
    expect(deserializeRisingState(serializeRisingState(state)).version).toBe(
      RISING_STATE_VERSION,
    );
  });
});

// ── 6. Adversary determinism ────────────────────────────────

describe('spine: the adversary policy is pure and deterministic', () => {
  it('makes the same decision twice for the same state', () => {
    const state = createInitialState({ seed: 42 });
    expect(adversaryDecision(state)).toBe(adversaryDecision(state));
  });

  it('makes the same decision for two structurally identical states', () => {
    const first = createInitialState({ seed: 42 });
    const second = deserializeRisingState(serializeRisingState(first));
    expect(adversaryDecision(first)).toBe(adversaryDecision(second));
  });
});

// ── The pure final-chance predicate and settlement (child 003) ─────────
//
// The wall no longer ends the match on the action that completes it: the
// opponent is granted exactly one final turn, and the match settles through the
// existing composed outcome only if the wall still stands after it. These cases
// pin the pure predicate ({@link evaluateFinalChance}) and the end-of-turn
// settle decision ({@link evaluateFinalChanceSettlement}).

/** A state with the given board fill and a pending final-chance grant. */
function granted(
  fill: BoardFill,
  wallSide: 'player' | 'adversary',
  options: { readonly playerVp?: number; readonly adversaryVp?: number; readonly turn?: number } = {},
): RisingState {
  const state = stateWith(fill, options);
  const opponent = wallSide === 'player' ? 'adversary' : 'player';
  return {
    ...state,
    finalChance: { wallSide, side: opponent, turn: options.turn ?? state.turn },
  };
}

describe('evaluateFinalChance', () => {
  it('reports no pending chance and the standing wall when no grant exists', () => {
    const evaluation = evaluateFinalChance(stateWith(playerOwns(ALL_SLOTS)));

    expect(evaluation.pending).toBe(false);
    expect(evaluation.side).toBeNull();
    expect(evaluation.wallStands).toBe(true);
    expect(evaluation.broken).toBe(false);
    expect(evaluation.controllingSide).toBe('player');
  });

  it('reports the opponent owed the turn while the wall still stands', () => {
    const evaluation = evaluateFinalChance(granted(playerOwns(ALL_SLOTS), 'player'));

    expect(evaluation.pending).toBe(true);
    expect(evaluation.side).toBe('adversary');
    expect(evaluation.wallSide).toBe('player');
    expect(evaluation.wallStands).toBe(true);
    expect(evaluation.broken).toBe(false);
  });

  it('reports the wall broken when the opponent wins a wall slot', () => {
    // The adversary now holds slot 2 and the player no longer holds it, so the
    // player covers only four slots.
    const evaluation = evaluateFinalChance(
      granted(mergeFills(playerOwns([0, 1, 3, 4]), adversaryOwns([2])), 'player'),
    );

    expect(evaluation.pending).toBe(true);
    expect(evaluation.wallStands).toBe(false);
    expect(evaluation.broken).toBe(true);
    expect(evaluation.controllingSide).toBeNull();
  });

  it('reports the wall broken when an exact tie empties a wall slot', () => {
    // A tie's mutual destruction leaves slot 3 empty.
    const fill = playerOwns(ALL_SLOTS.filter((slot) => slot !== 3));
    const evaluation = evaluateFinalChance(granted(fill, 'player'));

    expect(evaluation.wallStands).toBe(false);
    expect(evaluation.broken).toBe(true);
  });

  it('is symmetric: an adversary wall owes the player the turn', () => {
    const evaluation = evaluateFinalChance(granted(adversaryOwns(ALL_SLOTS), 'adversary'));

    expect(evaluation.side).toBe('player');
    expect(evaluation.wallSide).toBe('adversary');
    expect(evaluation.wallStands).toBe(true);
  });

  it('grants no chance when the timeline-victory flag is off', () => {
    const evaluation = evaluateFinalChance(granted(playerOwns(ALL_SLOTS), 'player'), {
      timelineVictory: false,
    });

    // With the flag off there is no wall end, so a completed wall is not a
    // standing wall and the grant can never be honoured.
    expect(evaluation.wallStands).toBe(false);
    expect(evaluation.broken).toBe(true);
    expect(evaluation.controllingSide).toBeNull();
  });

  it('is total and deterministic', () => {
    const state = granted(playerOwns(ALL_SLOTS), 'player');
    expect(evaluateFinalChance(state)).toEqual(evaluateFinalChance(state));
  });
});

describe('evaluateFinalChanceSettlement', () => {
  it('settles on the composed outcome when the wall survives the final turn', () => {
    const state = granted(playerOwns(ALL_SLOTS), 'player', { playerVp: 1, adversaryVp: 9 });
    const settlement = evaluateFinalChanceSettlement(state);

    expect(settlement.settle).toBe(true);
    expect(settlement.broken).toBe(false);
    expect(settlement.wallStands).toBe(true);
    expect(settlement.outcome.winner).toBe('player');
    expect(settlement.outcome.decidedBy).toBe('timeline-control');
  });

  it('continues (no settle) when a win or a tie broke the wall', () => {
    const broken = granted(mergeFills(playerOwns([0, 1, 3, 4]), adversaryOwns([2])), 'player');
    const settlement = evaluateFinalChanceSettlement(broken);

    expect(settlement.settle).toBe(false);
    expect(settlement.broken).toBe(true);
    expect(settlement.wallStands).toBe(false);
  });

  it('never settles when no final chance is pending', () => {
    const settlement = evaluateFinalChanceSettlement(stateWith(playerOwns(ALL_SLOTS)));

    expect(settlement.settle).toBe(false);
    expect(settlement.broken).toBe(false);
  });
});
