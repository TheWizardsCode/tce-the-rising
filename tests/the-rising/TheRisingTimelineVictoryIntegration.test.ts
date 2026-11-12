/**
 * 1916: The Rising — the timeline-victory decision rule, tested on synthetic
 * boards (RISE-0MW2AYX5Y001IZMX; parent RISE-0MW12YSRB007979Y AC1–AC2).
 *
 * The end-to-end rule {@link evaluateMatchOutcome} composes the timeline
 * control of the **final board** with the victory-point rule:
 *
 * - with `VITE_RISING_TIMELINE_VICTORY=true` (the shipped build), a side that
 *   controls the whole timeline **is the winner** — `decidedBy:
 *   'timeline-control'` — regardless of the VP balance;
 * - with the flag off, the unchanged victory-point rule decides
 *   (`decidedBy: 'victory-points'`), while the control **fact** (a board
 *   observation, never a decision) is still reported under both settings.
 *
 * The rule is graded at the match's end triggers — the immobility end and the
 * completed whole-timeline wall (the wall is now an end trigger of its own,
 * Q2=A, RISE-0MW7V58ZP0058NMI) — which the rule's own unit suite pins; this
 * file asserts the composed grade.
 *
 * **No seeded AI matches are replayed here (RISE-0MW4XICXH006AEVS).** The
 * previous version pinned two seeded whole matches (`rising-sweep-207` /
 * `rising-sweep-218`) — exact turns, victory points, every adversary placement
 * with the policy's own score, and the full transcript event sequence — and
 * used those matches to *demonstrate* full timeline control. Those pins only
 * hold while the adversary policy is frozen: any AI change moves every pinned
 * value and, worse, changes the demonstration boards themselves. Per the
 * producer directive, the rule is now asserted on **synthetic board
 * constructions** that no AI can change: coverage is a board observation, and
 * the graded outcome depends only on the rule and the flag.
 *
 * @module tests/the-rising/TheRisingTimelineVictoryIntegration.test
 */

import { afterEach, describe, expect, it } from 'vitest';
import {
  BOARD_SLOT_COUNT,
  createInitialState,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import {
  evaluateConfirmedMatchOutcome,
  evaluateMatchOutcome,
  evaluateTimelineControl,
} from '../../src/TheRisingRules';
import {
  resetTimelineVictoryOverride,
  setTimelineVictoryOverride,
} from '../../src/TheRisingTimelineVictory';

afterEach(() => {
  resetTimelineVictoryOverride();
});

/**
 * A synthetic final-board state in which `ids` cover every slot on the chosen
 * side (one member per slot).
 *
 * Coverage is {@link evaluateTimelineControl}'s board observation: a slot
 * counts when the side holds at least one member there, so this board
 * exercises the rule without replaying a seeded match. The ids are real roster
 * cards (identity is irrelevant to coverage; they are not resolved here).
 */
function fullCoverageState(
  side: 'player' | 'adversary',
  ids: readonly string[],
): RisingState {
  const base = createInitialState({ seed: 'timeline-victory-synthetic' });
  const slots: BoardSlot[] = Array.from({ length: BOARD_SLOT_COUNT }, () => ({
    player: [],
    adversary: [],
  }));
  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    const id = ids[slot] ?? 'henry-ii';
    slots[slot] =
      side === 'adversary'
        ? { player: [], adversary: [{ adversaryId: id, eraId: 'test-era' }] }
        : { player: [{ spiritId: id, eraId: 'test-era', year: 0 }], adversary: [] };
  }
  return { ...base, board: slots };
}

/** A synthetic board with `coverage` slots held by `side` and the rest empty. */
function partialCoverageState(
  side: 'player' | 'adversary',
  coverage: number,
  ids: readonly string[],
): RisingState {
  const base = createInitialState({ seed: 'timeline-victory-synthetic' });
  const slots: BoardSlot[] = Array.from({ length: BOARD_SLOT_COUNT }, () => ({
    player: [],
    adversary: [],
  }));
  for (let slot = 0; slot < coverage; slot += 1) {
    const id = ids[slot] ?? 'henry-ii';
    slots[slot] =
      side === 'adversary'
        ? { player: [], adversary: [{ adversaryId: id, eraId: 'test-era' }] }
        : { player: [{ spiritId: id, eraId: 'test-era', year: 0 }], adversary: [] };
  }
  return { ...base, board: slots };
}

/** Five real cards used to cover the five slots on either side. */
const FIVE_CARDS: readonly string[] = [
  'henry-ii',
  'strongbow',
  'william-marshal',
  'robert-devereux-essex',
  'arthur-chichester',
];

// ── AC1: the flag-off grade ─────────────────────────────────

describe('flag off — the victory-point rule decides; the control fact is still reported (RISE-0MW2AYX5Y001IZMX AC1)', () => {
  it('grades a board the player controls by victory-points, control fact reported', () => {
    const state = fullCoverageState('player', FIVE_CARDS);
    setTimelineVictoryOverride(false);

    const control = evaluateTimelineControl(state);
    expect(control.controllingSide).toBe('player');
    expect(control.playerCoverage).toBe(BOARD_SLOT_COUNT);

    const outcome = evaluateMatchOutcome(state);
    // The board fact is reported… but the decision is the victory-point rule.
    expect(outcome.controllingSide).toBe('player');
    expect(outcome.decidedBy).toBe('victory-points');
    expect(outcome.winner).toBe(
      evaluateConfirmedMatchOutcome(state.playerVp, state.adversaryVp).winner,
    );
  });

  it('grades a board the adversary controls by victory-points, control fact reported', () => {
    const state = fullCoverageState('adversary', FIVE_CARDS);
    setTimelineVictoryOverride(false);

    expect(evaluateTimelineControl(state).controllingSide).toBe('adversary');
    const outcome = evaluateMatchOutcome(state);
    expect(outcome.controllingSide).toBe('adversary');
    expect(outcome.decidedBy).toBe('victory-points');
  });

  it('reports no control fact on an empty board, still victory-points', () => {
    const state = partialCoverageState('adversary', 0, FIVE_CARDS);
    setTimelineVictoryOverride(false);

    expect(evaluateTimelineControl(state).controllingSide).toBeNull();
    expect(evaluateMatchOutcome(state).decidedBy).toBe('victory-points');
    expect(evaluateMatchOutcome(state).controllingSide).toBeNull();
  });
});

// ── AC2: the composed match-outcome rule ────────────────────

describe('the timeline-control rule decides a covered board when the flag is on (RISE-0MW2AYX5Y001IZMX AC2)', () => {
  it('adversary whole-timeline control is the winner under the flag', () => {
    const state = fullCoverageState('adversary', FIVE_CARDS);
    setTimelineVictoryOverride(true);

    const control = evaluateTimelineControl(state);
    expect(control.adversaryCoverage).toBe(BOARD_SLOT_COUNT);
    expect(control.controllingSide).toBe('adversary');

    const outcome = evaluateMatchOutcome(state);
    expect(outcome.decidedBy).toBe('timeline-control');
    expect(outcome.winner).toBe('adversary');
    expect(outcome.controllingSide).toBe('adversary');
  });

  it('player whole-timeline control is the winner under the flag', () => {
    const state = fullCoverageState('player', FIVE_CARDS);
    setTimelineVictoryOverride(true);

    const control = evaluateTimelineControl(state);
    expect(control.playerCoverage).toBe(BOARD_SLOT_COUNT);
    expect(control.controllingSide).toBe('player');

    const outcome = evaluateMatchOutcome(state);
    expect(outcome.decidedBy).toBe('timeline-control');
    expect(outcome.winner).toBe('player');
    expect(outcome.controllingSide).toBe('player');
  });

  it('the very same boards grade by victory-points when the flag is off — only the decision moves', () => {
    for (const side of ['player', 'adversary'] as const) {
      const withFlag = (flag: boolean) => {
        setTimelineVictoryOverride(flag);
        return evaluateMatchOutcome(fullCoverageState(side, FIVE_CARDS));
      };
      const on = withFlag(true);
      const off = withFlag(false);

      expect(on.decidedBy).toBe('timeline-control');
      expect(off.decidedBy).toBe('victory-points');
      // The board fact is reported under both settings; only the decision moves.
      expect(off.controllingSide).toBe(on.controllingSide);
      expect(off.controllingSide).toBe(side);
    }
    resetTimelineVictoryOverride();
  });

  it('a partially covered board is not timeline control under either flag', () => {
    setTimelineVictoryOverride(true);
    const state = partialCoverageState('adversary', 3, FIVE_CARDS);

    const control = evaluateTimelineControl(state);
    expect(control.controllingSide).toBeNull();
    expect(control.adversaryCoverage).toBe(3);

    const outcome = evaluateMatchOutcome(state);
    expect(outcome.decidedBy).toBe('victory-points');
    expect(outcome.controllingSide).toBeNull();
  });
});
