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
 *
 * The dead-end instrumentation suite at the bottom (RISE-0MVLJDRFV009EQO7)
 * asserts the **additive** measurement that must exist before the
 * ordered-placement rules land: a side with no legal action is counted and named
 * (a masked stall) instead of being folded into the rule-driven end split, while
 * every sweep assertion above keeps its original strength.
 */
import { describe, expect, it } from 'vitest';
import { RISING_FINAL_YEAR, RISING_START_YEAR } from '../../src/TheRisingState';
import { CONFIRMED_CLOCK_MAX_STEP_YEARS } from '../../src/TheRisingClock';
import {
  runHeadlessMatch,
  runHeadlessSweep,
  summariseCadence,
  sweepSeeds,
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
        // Every step is capped at the retune's 300-year constant
        // (RISE-0MVKU0ULC004MH6X, AC1).
        expect(step, `seed ${summary.seed} uncapped clock step`).toBeLessThanOrEqual(
          CONFIRMED_CLOCK_MAX_STEP_YEARS,
        );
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
      // The stored clock is capped at 1916 (RISE-0MVKU0ULC004MH6X, AC2).
      expect(summary.clock, `seed ${summary.seed} stored clock`).toBeLessThanOrEqual(RISING_FINAL_YEAR);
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
      maskedStalls: [],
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
        clock: 1927,
        latestWinningDeathYear: 1953,
        clockSteps: [200, 447, 111],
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
    // Overshoot is measured on the **stored end clock** (AC3): only the one
    // fixture whose stored clock is after 1916 counts, even though two fixtures
    // carry a raw winning death year past the timeline.
    expect(cadence.overshootMatches).toBe(1);
    expect(cadence.overshootRate).toBe(0.2);
    // The raw latest winning death year remains the documented cadence input.
    expect(cadence.rawOvershootMatches).toBe(2);
    expect(cadence.rawOvershootRate).toBe(0.4);
    expect(cadence.averageClockStep).toBe(309.9);
    expect(cadence.maxClockStep).toBe(747);
    expect(cadence.p95ClockStep).toBe(747);
  });

  it('reports zeros for an empty batch instead of NaN', () => {
    expect(summariseCadence([])).toEqual({
      matches: 0,
      averageBoards: 0,
      medianBoards: 0,
      endReasons: { 'clock-1916': 0, 'deck-exhausted': 0, 'masked-stall': 0, stuck: 0, 'turn-cap': 0 },
      clockCapMatches: 0,
      deckExhaustedMatches: 0,
      overshootMatches: 0,
      overshootRate: 0,
      rawOvershootMatches: 0,
      rawOvershootRate: 0,
      averageClockStep: 0,
      maxClockStep: 0,
      p95ClockStep: 0,
    });
  });
});

describe('The Rising — post-retune cadence targets (RISE-0MVKU0XAY0082QO6, AC2)', () => {
  it('meets the accepted cadence targets on the committed 250-seed sweep', () => {
    const summaries = runSweep();
    const cadence = summariseCadence(summaries);
    const singleBoard = summaries.filter((summary) => summary.boardsResolved === 1).length;

    // The AC4 targets, driven by the batch this suite already runs — no extra
    // sweep (the 1,000-seed figures live in `docs/balance/`).
    // Ordered placement (RISE-0MVLJDVY600636W9 AC4) changes the cadence: the
    // player's row now builds chronologically, so a board can legitimately
    // reach the 1916 cap in a single resolution (a 1916-dated winning card
    // jumps the clock to the cap) and the harness's remaining side-full passes
    // let a couple of matches run to deck exhaustion instead of the clock. The
    // figures are seeded and deterministic; the balance drift they represent is
    // measured and recorded by the dead-end-elimination sweep item
    // (RISE-0MVLJDZ3H008G5VY) rather than tuned here.
    expect(singleBoard, 'single-board matches').toBeLessThanOrEqual(2);
    expect(cadence.medianBoards, 'median boards').toBeGreaterThanOrEqual(3);
    expect(cadence.averageBoards, 'mean boards (lower bound)').toBeGreaterThanOrEqual(3);
    expect(cadence.averageBoards, 'mean boards (over-correction guard)').toBeLessThanOrEqual(8);
    // Every match ends on a rule-driven end (the clock cap or deck exhaustion).
    expect(
      cadence.clockCapMatches + cadence.deckExhaustedMatches,
      'rule-driven ends',
    ).toBe(cadence.matches);
    expect(cadence.endReasons.stuck, 'stuck transitions').toBe(0);
    expect(cadence.endReasons['turn-cap'], 'turn-cap ends').toBe(0);
    // Overshoot is measured on the stored end clock, so the cap plus the 1916
    // clamp drive it to zero even though the raw winning death years still pass
    // the timeline.
    expect(cadence.overshootMatches, 'overshooting matches').toBe(0);
    expect(cadence.overshootRate, 'overshoot rate').toBe(0);
    expect(cadence.maxClockStep, 'largest board step').toBeLessThanOrEqual(
      CONFIRMED_CLOCK_MAX_STEP_YEARS,
    );

    // This batch is also the regression guard for the full-tableau pass: without
    // it three seeds stall after one board (rising-sweep-45/54/284), which breaks
    // the zero-single-board assertion above.
  });
});

describe('The Rising — dead-end instrumentation (RISE-0MVLJDRFV009EQO7)', () => {
  it('reports a masked stall for a seed that reaches a no-legal-action state', () => {
    // rising-sweep-45 is the recorded full-side-at-hand-cap case
    // (RISE-0MVKYHNSM000NHQ9): after the first board resolves the player's five
    // slots are full and the hand is at its cap, so the `pass` fudge is the only
    // progress available. The dead-end must be visible, not swallowed.
    const stalled = runHeadlessMatch('rising-sweep-45');
    expect(stalled.maskedStalls.length).toBeGreaterThan(0);
    expect(stalled.maskedStalls.some((stall) => stall.side === 'player')).toBe(true);
    for (const stall of stalled.maskedStalls) {
      expect(['player', 'adversary']).toContain(stall.side);
      expect(stall.turn).toBeGreaterThan(0);
      expect(stall.clock).toBeLessThanOrEqual(RISING_FINAL_YEAR);
    }
    // Additive instrumentation only (AC5): the match still ends on the clock
    // rule exactly as it did before, so the sweep assertions above keep their
    // strength.
    expect(stalled.endReason).toBe('clock-1916');
    expect(stalled.illegalTransitions).toEqual([]);
  });

  it('counts an adversary dead-end too (a full adversary side has no legal action)', () => {
    // rising-sweep-211 fills the adversary side while the player keeps filling
    // the board: the adversary then has no legal action, which is the same
    // dead-end taxonomy on the other side of the board (AC1). (Under ordered
    // placement the full-side/adversary-pass seeds differ from the pre-rule
    // baseline; the sweep item re-measures them at 1,000 seeds.)
    const stalled = runHeadlessMatch('rising-sweep-211');
    expect(stalled.maskedStalls.some((stall) => stall.side === 'adversary')).toBe(true);
    expect(stalled.endReason).toBe('clock-1916');
  });

  it('reports no masked stalls for a dead-end-free seed', () => {
    expect(runHeadlessMatch('rising-sweep-0').maskedStalls).toEqual([]);
    // ...and neither does a seed whose player side never fills up.
    expect(runHeadlessMatch('rising-sweep-2').maskedStalls).toEqual([]);
  });

  it('is deterministic: the same seed yields the same masked stalls', () => {
    expect(runHeadlessMatch('rising-sweep-45').maskedStalls).toEqual(
      runHeadlessMatch('rising-sweep-45').maskedStalls,
    );
  });

  it('taxonomy: a match that stops in the deadlock reports `masked-stall`, not `turn-cap`', () => {
    // The safety cap is never a legal end. When the loop stops while the player
    // is still stalled the match spun in the dead-end itself (the
    // both-sides-blocked case), so the end reason must name the dead-end rather
    // than blame the iteration budget. The first cap that lands on the pass turn
    // is exactly the iteration that recorded the first masked stall.
    let deadlocked: HeadlessMatchSummary | null = null;
    for (let maxTurns = 1; maxTurns <= 40 && deadlocked === null; maxTurns += 1) {
      const summary = runHeadlessMatch('rising-sweep-45', { maxTurns });
      if (summary.maskedStalls.length > 0) {
        deadlocked = summary;
      }
    }
    expect(deadlocked, 'no iteration cap landed on the masked-stall turn').not.toBeNull();
    expect(deadlocked?.endReason).toBe('masked-stall');
    // A dead-end is not a game over: the match neither won, lost nor ended on a
    // rule — it stalled.
    expect(deadlocked?.gameOver).toBe(false);
  });

  it('names and counts the masked-stall seeds of the committed 250-seed sweep', () => {
    const sweep = runHeadlessSweep(SWEEP_SEEDS);
    expect(sweep.matches).toBe(SWEEP_SEEDS.length);
    expect(sweep.seeds).toEqual([...SWEEP_SEEDS]);
    // The baseline after ordered placement for both sides
    // (RISE-0MVLJDVY600636W9 AC4): 35 seeds take a masked-stall path — 644
    // turns in total (637 on the player side, 7 on the adversary side). The
    // harness now discards whenever it cannot place and cannot draw, so what
    // remains are the **side-full passes** (a full side at the hand cap has no
    // placement and no draw) — exactly the dead-end the dead-end-elimination
    // sweep item (RISE-0MVLJDZ3H008G5VY) removes by replacing the pass with a
    // discard. No out-of-order placement is used as a workaround.
    expect(sweep.maskedStallSeeds).toEqual([
      'rising-sweep-7',
      'rising-sweep-11',
      'rising-sweep-19',
      'rising-sweep-21',
      'rising-sweep-31',
      'rising-sweep-45',
      'rising-sweep-47',
      'rising-sweep-50',
      'rising-sweep-52',
      'rising-sweep-53',
      'rising-sweep-54',
      'rising-sweep-58',
      'rising-sweep-69',
      'rising-sweep-71',
      'rising-sweep-80',
      'rising-sweep-84',
      'rising-sweep-89',
      'rising-sweep-98',
      'rising-sweep-104',
      'rising-sweep-116',
      'rising-sweep-143',
      'rising-sweep-147',
      'rising-sweep-154',
      'rising-sweep-163',
      'rising-sweep-167',
      'rising-sweep-173',
      'rising-sweep-190',
      'rising-sweep-191',
      'rising-sweep-196',
      'rising-sweep-211',
      'rising-sweep-216',
      'rising-sweep-221',
      'rising-sweep-236',
      'rising-sweep-239',
      'rising-sweep-246',
    ]);
    expect(sweep.maskedStallTurns).toBe(644);
    expect(sweep.maskedStallBySide).toEqual({ player: 637, adversary: 7 });
    expect(sweep.illegalTransitionSeeds).toEqual([]);
    // No match *ends* in the dead-end taxonomy: the stalls are absorbed by the
    // harness's own escapes, so every seed still ends on a rule-driven end.
    expect(sweep.cadence.endReasons['masked-stall']).toBe(0);
    expect(
      sweep.cadence.clockCapMatches + sweep.cadence.deckExhaustedMatches,
    ).toBe(SWEEP_SEEDS.length);
    // Every named seed is one the per-match harness reports a stall for.
    for (const seed of sweep.maskedStallSeeds) {
      expect(runHeadlessMatch(seed).maskedStalls.length).toBeGreaterThan(0);
    }
  });

  it('aggregates the clock and victory-point cadence in the sweep summary', () => {
    const sweep = runHeadlessSweep(sweepSeeds(10));
    expect(sweep.matches).toBe(10);
    // Nine of these ten seeds end at the 1916 clock cap; one ends on deck
    // exhaustion with the clock at its last resolved board (1686) — the
    // seeded, deterministic figures after ordered placement for both sides
    // (RISE-0MVLJDVY600636W9 AC4; the sweep item records the balance drift).
    expect(sweep.endClock).toEqual({
      min: 1686,
      median: RISING_FINAL_YEAR,
      max: RISING_FINAL_YEAR,
      average: 1893,
    });
    expect(sweep.cadence.endReasons['clock-1916']).toBe(9);
    expect(sweep.cadence.endReasons['deck-exhausted']).toBe(1);
    const meanVp =
      sweep.summaries.reduce((total, summary) => total + summary.playerVp, 0) / sweep.matches;
    expect(sweep.victoryPoints.playerAverage).toBeCloseTo(meanVp, 2);
    expect(sweep.victoryPoints.playerWins).toBe(
      sweep.summaries.filter((summary) => summary.outcome.winner === 'player').length,
    );
    expect(sweep.victoryPoints.ties).toBe(
      sweep.summaries.filter((summary) => summary.outcome.tie).length,
    );
    expect(sweep.victoryPoints.playerAverage).toBeGreaterThanOrEqual(0);
    expect(sweep.victoryPoints.adversaryAverage).toBeGreaterThanOrEqual(0);
  });

  it('summarises an empty sweep without NaN', () => {
    const sweep = runHeadlessSweep([]);
    expect(sweep.matches).toBe(0);
    expect(sweep.seeds).toEqual([]);
    expect(sweep.maskedStallSeeds).toEqual([]);
    expect(sweep.maskedStallTurns).toBe(0);
    expect(sweep.maskedStallBySide).toEqual({ player: 0, adversary: 0 });
    expect(sweep.endClock).toEqual({ min: 0, median: 0, max: 0, average: 0 });
    expect(sweep.victoryPoints).toEqual({
      playerAverage: 0,
      adversaryAverage: 0,
      playerWins: 0,
      ties: 0,
    });
  });

  it('generates the committed sweep seed batch deterministically', () => {
    expect(sweepSeeds(3)).toEqual(['rising-sweep-0', 'rising-sweep-1', 'rising-sweep-2']);
    expect(sweepSeeds(2, 'other-prefix')).toEqual(['other-prefix-0', 'other-prefix-1']);
    expect(sweepSeeds(0)).toEqual([]);
    expect(sweepSeeds(SWEEP_SEEDS.length)).toEqual([...SWEEP_SEEDS]);
  });

  it('is deterministic: the same seeds yield the same sweep summary', () => {
    expect(runHeadlessSweep(SWEEP_SEEDS.slice(0, 20))).toEqual(
      runHeadlessSweep(SWEEP_SEEDS.slice(0, 20)),
    );
  });
});
