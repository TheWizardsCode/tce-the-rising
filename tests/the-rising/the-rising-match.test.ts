/**
 * 1916: The Rising — end-to-end match verification sweep
 * (F12, RISE-0MV9MDU8N006HC93).
 *
 * Drives the {@link runHeadlessMatch} harness across a batch of seeded matches
 * and asserts the confirmed loop reaches a terminal state with no deadlock and
 * no illegal transition (AC2), that victory points accumulate across face-offs
 * and the death sweep (AC2), and that the two end conditions — the clock
 * reaching 1916 and a draw deck running out — are both reachable (AC2/AC3).
 *
 * The harness contains no rules of its own: it sequences the same public
 * primitives the interactive turn controller uses, so a green sweep is real
 * end-to-end evidence for the confirmed loop.
 */
import { describe, expect, it } from 'vitest';
import { RISING_FINAL_YEAR, RISING_START_YEAR } from '../../src/TheRisingState';
import {
  runHeadlessMatch,
  summariseCadence,
  type HeadlessMatchSummary,
} from './risingMatchHarness';

/** A deterministic batch of seeds for the sweep. */
const SWEEP_SEEDS = Array.from({ length: 250 }, (_, index) => `rising-sweep-${index}`);

/** Every end reason a clean match may report. */
const CLEAN_END_REASONS = ['clock-1916', 'deck-exhausted'] as const;

function runSweep(): HeadlessMatchSummary[] {
  return SWEEP_SEEDS.map((seed) => runHeadlessMatch(seed));
}

describe('The Rising — end-to-end match sweep (F12, AC2)', () => {
  it('every seeded match reaches a terminal end with no deadlock and no illegal transition', () => {
    for (const summary of runSweep()) {
      // A rejected transition ("stuck") or the safety turn cap is never a clean
      // end — both would fail the no-deadlock requirement.
      expect(summary.illegalTransitions, `seed ${summary.seed} reported illegal transitions`).toEqual([]);
      expect(CLEAN_END_REASONS, `seed ${summary.seed} ended as "${summary.endReason}"`).toContain(summary.endReason);
      expect(summary.gameOver, `seed ${summary.seed} did not reach a terminal end`).toBe(true);
      expect(summary.endReason).not.toBe('stuck');
      expect(summary.endReason).not.toBe('turn-cap');
    }
  });

  it('accumulates victory points and removes cards through face-offs and the death sweep', () => {
    const summaries = runSweep();
    // The sweep must actually exercise multi-board matches, not a single bounce:
    // every resolution accrues at least one board and removes at least one card.
    const multiBoard = summaries.filter((summary) => summary.boardsResolved >= 2);
    expect(multiBoard.length).toBeGreaterThan(0);
    for (const summary of multiBoard) {
      expect(summary.cardsRemoved, `seed ${summary.seed} removed no cards`).toBeGreaterThan(0);
      // VP comes only from resolved boards, so a resolved board leaves a total.
      const totalVp = summary.playerVp + summary.adversaryVp;
      expect(totalVp, `seed ${summary.seed} scored no victory points`).toBeGreaterThan(0);
      expect(summary.playerVp).toBeGreaterThanOrEqual(0);
      expect(summary.adversaryVp).toBeGreaterThanOrEqual(0);
    }
  });

  it('is fully deterministic: the same seed yields the same match', () => {
    for (const seed of SWEEP_SEEDS.slice(0, 40)) {
      expect(runHeadlessMatch(seed)).toEqual(runHeadlessMatch(seed));
    }
  });

  it('reaches the 1916 clock end within a broad sweep', () => {
    const summaries = runSweep();
    const clockEnds = summaries.filter((summary) => summary.endReason === 'clock-1916');
    expect(clockEnds.length, 'no match reached the 1916 clock end').toBeGreaterThan(0);
    for (const summary of clockEnds) {
      expect(summary.clock).toBeGreaterThanOrEqual(RISING_FINAL_YEAR);
    }
  });

  it('ends by deck exhaustion when a draw deck runs out before 1916', () => {
    // The shipped roster has grown from 22 to 66 spirits (epic
    // RISE-0MVEX1Y9I0008QSK), so a full-roster draw deck no longer runs out
    // before the clock reaches 1916 — deck exhaustion became a balance
    // question (RISE-0MVB9KHH5008WFVX), not a sweep-reachable path. Prove the
    // rule stays enforced with an explicit short deck: the match must end by
    // deck exhaustion, before the clock can reach 1916, without deadlocking.
    const shortDeck = ['diarmait-mac-murchada', 'ruaidri-ua-conchobair', 'aoife-mac-murrough', 'art-macmurrough-kavanagh'];
    const summary = runHeadlessMatch('short-deck', {
      drawDeck: shortDeck,
      startingHand: shortDeck.slice(0, 2),
    });
    expect(summary.illegalTransitions).toEqual([]);
    expect(summary.endReason).toBe('deck-exhausted');
    expect(summary.gameOver).toBe(true);
    expect(summary.clock).toBeLessThan(RISING_FINAL_YEAR);
  });
});

describe('The Rising — confirmed-clock cadence measurement (RISE-0MVJZB2HT00239HH)', () => {
  it('records the raw cadence inputs behind every resolved board', () => {
    for (const summary of runSweep()) {
      // One step per resolved board, never a backwards move, and the steps
      // account for the whole clock span: this is the evidence base a retune
      // decision is allowed to cite (AC1/AC4).
      expect(summary.clockSteps, `seed ${summary.seed} step count`).toHaveLength(
        summary.boardsResolved,
      );
      const totalAdvance = summary.clockSteps.reduce((total, step) => total + step, 0);
      expect(totalAdvance, `seed ${summary.seed} clock arithmetic`).toBe(
        summary.clock - RISING_START_YEAR,
      );
      for (const step of summary.clockSteps) {
        expect(step, `seed ${summary.seed} negative clock step`).toBeGreaterThanOrEqual(0);
      }
      // The unclamped latest winning death year is the raw input; a match that
      // ended at the 1916 cap must have had a winner at or beyond 1916.
      expect(summary.latestWinningDeathYear).toBeGreaterThanOrEqual(RISING_START_YEAR);
      if (summary.clock >= RISING_FINAL_YEAR) {
        expect(
          summary.latestWinningDeathYear,
          `seed ${summary.seed} reached the cap without a timeline-overshooting winner`,
        ).toBeGreaterThanOrEqual(RISING_FINAL_YEAR);
      }
    }
  });

  it('aggregates boards, end-reason split, overshoot share and clock steps', () => {
    const fixture = (
      overrides: Partial<HeadlessMatchSummary> & Pick<HeadlessMatchSummary, 'seed'>,
    ): HeadlessMatchSummary => ({
      gameOver: true,
      endReason: 'clock-1916',
      boardsResolved: 1,
      turns: 10,
      clock: RISING_FINAL_YEAR,
      playerVp: 5,
      adversaryVp: 3,
      cardsRemoved: 6,
      outcome: { winner: 'player', tie: false, playerVp: 5, adversaryVp: 3 },
      illegalTransitions: [],
      latestWinningDeathYear: RISING_FINAL_YEAR,
      clockSteps: [RISING_FINAL_YEAR - RISING_START_YEAR],
      ...overrides,
    });

    const cadence = summariseCadence([
      fixture({ seed: 'a' }),
      fixture({
        seed: 'b',
        endReason: 'deck-exhausted',
        clock: 1669,
        latestWinningDeathYear: 1669,
        clockSteps: [500],
      }),
      fixture({ seed: 'c', boardsResolved: 2, clockSteps: [600, 147] }),
      fixture({
        seed: 'd',
        boardsResolved: 3,
        latestWinningDeathYear: 1953,
        clockSteps: [200, 447, 100],
      }),
      fixture({
        seed: 'e',
        boardsResolved: 3,
        endReason: 'deck-exhausted',
        clock: 1516,
        latestWinningDeathYear: 1927,
        clockSteps: [100, 100, 147],
      }),
    ]);

    expect(cadence.matches).toBe(5);
    expect(cadence.averageBoards).toBe(2);
    expect(cadence.medianBoards).toBe(2);
    expect(cadence.endReasons['clock-1916']).toBe(3);
    expect(cadence.endReasons['deck-exhausted']).toBe(2);
    expect(cadence.deckExhaustedMatches).toBe(2);
    // Only matches whose raw latest winning death year is beyond 1916 overshoot.
    expect(cadence.overshootMatches).toBe(2);
    expect(cadence.overshootRate).toBe(0.4);
    expect(cadence.averageClockStep).toBe(308.8);
    expect(cadence.maxClockStep).toBe(747);
    expect(cadence.p95ClockStep).toBe(747);
  });

  it('reports zeros for an empty batch instead of NaN', () => {
    expect(summariseCadence([])).toEqual({
      matches: 0,
      averageBoards: 0,
      medianBoards: 0,
      endReasons: { 'clock-1916': 0, 'deck-exhausted': 0, stuck: 0, 'turn-cap': 0 },
      clockCapMatches: 0,
      deckExhaustedMatches: 0,
      overshootMatches: 0,
      overshootRate: 0,
      averageClockStep: 0,
      maxClockStep: 0,
      p95ClockStep: 0,
    });
  });
});
