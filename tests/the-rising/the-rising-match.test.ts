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
 * The dead-end elimination suite at the bottom (RISE-0MVLJDZ3H008G5VY)
 * asserts the **outcome** of the first slice's measurement: the discard
 * action replaced the harness's `pass` fudge, so the committed 250-seed
 * sweep reports **zero** masked stalls and zero `stuck` outcomes, and the
 * escape was exercised on both sides rather than fudged.
 */
import { describe, expect, it } from 'vitest';
import { RISING_FINAL_YEAR, RISING_START_YEAR, stackMembers, transition } from '../../src/TheRisingState';
import { CONFIRMED_CLOCK_MAX_STEP_YEARS } from '../../src/TheRisingClock';
import { ADVERSARIES, ROSTER } from '../../src/TheRisingContent';
import { FACE_OFF_VP_PER_STRENGTH, mayContestFigures } from '../../src/TheRisingRules';
import { playAdversaryRound } from '../../src/TheRisingAdversary';
import {
  createAdversaryDeck,
  createInitialState,
  createSpiritDrawDeck,
} from '../../src/TheRisingState';
import {
  TheRisingTranscriptRecorder,
  type RisingImmediateFaceOffEvent,
} from '../../src/TheRisingTranscript';
import {
  lostCards,
  playHandCards,
  runHeadlessMatch,
  runHeadlessSweep,
  seededCardUniverse,
  summariseCadence,
  sweepSeeds,
  zoneViolations,
  type HarnessFaceOffRecord,
  type HeadlessMatchSummary,
} from './risingMatchHarness';

/**
 * The legacy mechanic, pinned explicitly.
 *
 * The harness's default is the build-resolved mechanic (which is
 * `progressiveFaceOff` unless a build sets the flag), so every cadence test
 * that asserts the clock-driven `latestDeath` figures opts in here. The
 * per-mechanic comparison lives in `TheRisingMechanicCadence.test.ts`.
 */
const LEGACY_LATEST_DEATH = { mechanic: 'latestDeath' } as const;

/** A deterministic batch of seeds for the sweep. */
const SWEEP_SEEDS = Array.from({ length: 250 }, (_, index) => `rising-sweep-${index}`);

/** Every end reason a clean match may report. */
const CLEAN_END_REASONS = ['clock-1916', 'deck-exhausted'] as const;

function runSweep(): HeadlessMatchSummary[] {
  return SWEEP_SEEDS.map((seed) => runHeadlessMatch(seed, LEGACY_LATEST_DEATH));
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
      expect(runHeadlessMatch(seed, LEGACY_LATEST_DEATH)).toEqual(
        runHeadlessMatch(seed, LEGACY_LATEST_DEATH),
      );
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
      ...LEGACY_LATEST_DEATH,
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
      // The summary carries the settled state so a suite can audit its zones
      // (RISE-0MVPXOACP002W94Z); a cadence fixture needs only a legal state.
      finalState: createInitialState({ startingHand: [], adversaryHand: [], drawDeck: [], adversaryDeck: [] }),
      gameOver: true,
      mechanic: 'latestDeath',
      endReason: 'clock-1916',
      boardsResolved: 1,
      turns: 10,
      clock: RISING_FINAL_YEAR,
      playerVp: 5,
      adversaryVp: 3,
      cardsRemoved: 6,
      immediateFaceOffs: 0,
      timelineShifts: 0,
      outcome: { winner: 'player', tie: false, playerVp: 5, adversaryVp: 3 },
      illegalTransitions: [],
      maskedStalls: [],
      adversaryPlacements: [],
      winnerReentries: [],
      faceOffs: [],
      discards: { player: 0, adversary: 0 },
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
    expect(cadence.mechanic).toBe('latestDeath');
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
      mechanic: 'none',
      averageBoards: 0,
      medianBoards: 0,
      endReasons: {
        'clock-1916': 0,
        'last-slot': 0,
        'deck-exhausted': 0,
        'masked-stall': 0,
        stuck: 0,
        'turn-cap': 0,
      },
      clockCapMatches: 0,
      lastSlotMatches: 0,
      deckExhaustedMatches: 0,
      averageImmediateFaceOffs: 0,
      averageTimelineShifts: 0,
      chronologicalBonus: { faceOffs: 0, bonusFaceOffs: 0, bonusRate: 0, averageBonuses: 0 },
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
    const matches = summaries.length;
    const singleBoard = summaries.filter((summary) => summary.boardsResolved === 1).length;
    const playerDiscards = summaries.reduce(
      (total, summary) => total + summary.discards.player,
      0,
    );
    const adversaryDiscards = summaries.reduce(
      (total, summary) => total + summary.discards.adversary,
      0,
    );
    // A tie is recorded as a player win by the harness (`ConfirmedMatchOutcome`),
    // so `playerWins` already includes ties — do not count them twice.
    const playerWins = summaries.filter((summary) => summary.outcome.winner === 'player').length;
    const averageEndClock =
      summaries.reduce((total, summary) => total + summary.clock, 0) / matches;
    const averageTurns =
      summaries.reduce((total, summary) => total + summary.turns, 0) / matches;

    // The committed 250-seed batch is `rising-sweep-0` … `rising-sweep-249`.
    // The producer accepted the post-shared-timeline cadence (RISE-0MVP7W0ZZ000PM3I;
    // decision record `docs/balance/shared-timeline-cadence-decision.md`) and
    // `docs/balance/rising-sweep-250/` holds that accepted baseline. The
    // contested-vs-empty split (RISE-0MVPAAGM3008OJAB) makes legal contemporary
    // face-offs reachable, which moves the cadence; the post-split measurement
    // of this same batch is committed at
    // `docs/balance/rising-sweep-250-contested-slot-gate/` and reviewed in
    // `docs/balance/rising-sweep-1000-contested-slot-gate/cadence-review.md`,
    // so the bands below are anchored to that report, not to the superseded
    // pre-split figures.
    //
    // Post-split 250-seed figures (`latestDeath`): 8 single-board matches
    // (3.2%); median 3 / mean 3.196 boards; 102 clock-cap (40.8%) and 148
    // deck-exhausted (59.2%) ends; 37.85 / 37.79 discards per side per match;
    // 72.0% player win rate (ties already counted as player wins); average end
    // clock 1739.99; average match length 144.18 player turns. The face-off
    // availability trades single-board matches (fewer matches die on their
    // first board) for slightly shorter, more contended matches; the bands are
    // deliberately tight around the measured figures so a real regression — a
    // collapsed clock-cap share or doubled discards per side — fails rather
    // than slipping through a vacuous bound. The residual coexistence grind is
    // tracked in RISE-0MVMX5GFK000AFFQ.
    expect(singleBoard, 'single-board matches').toBeGreaterThanOrEqual(4);
    expect(singleBoard, 'single-board matches').toBeLessThanOrEqual(20);
    expect(cadence.medianBoards, 'median boards').toBeGreaterThanOrEqual(2);
    expect(cadence.medianBoards, 'median boards').toBeLessThanOrEqual(4);
    expect(cadence.averageBoards, 'mean boards (lower bound)').toBeGreaterThanOrEqual(3);
    expect(cadence.averageBoards, 'mean boards (over-correction guard)').toBeLessThanOrEqual(4.3);
    // The clock-cap vs deck-exhaustion split is the head-line pacing target.
    expect(cadence.clockCapMatches, 'clock-cap ends').toBeGreaterThanOrEqual(80);
    expect(cadence.clockCapMatches, 'clock-cap ends').toBeLessThanOrEqual(130);
    expect(cadence.deckExhaustedMatches, 'deck-exhausted ends').toBeGreaterThanOrEqual(120);
    expect(cadence.deckExhaustedMatches, 'deck-exhausted ends').toBeLessThanOrEqual(170);
    // Discards per side per match (the shared-timeline discard-through grind).
    expect(playerDiscards / matches, 'player discards per match').toBeGreaterThanOrEqual(28);
    expect(playerDiscards / matches, 'player discards per match').toBeLessThanOrEqual(50);
    expect(adversaryDiscards / matches, 'adversary discards per match').toBeGreaterThanOrEqual(28);
    expect(adversaryDiscards / matches, 'adversary discards per match').toBeLessThanOrEqual(50);
    expect(playerWins / matches, 'player win rate (ties count as wins)').toBeGreaterThanOrEqual(
      0.6,
    );
    expect(playerWins / matches, 'player win rate (ties count as wins)').toBeLessThanOrEqual(0.78);
    expect(averageEndClock, 'average end clock').toBeGreaterThanOrEqual(1680);
    expect(averageEndClock, 'average end clock').toBeLessThanOrEqual(1880);
    expect(averageTurns, 'average match length (player turns)').toBeGreaterThanOrEqual(120);
    expect(averageTurns, 'average match length (player turns)').toBeLessThanOrEqual(175);
    // The sweep still resolves plenty of multi-board matches, so the cadence
    // guard has not collapsed into a single-board-only suite.
    expect(
      summaries.filter((summary) => summary.boardsResolved >= 2).length,
      'multi-board matches',
    ).toBeGreaterThan(0);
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
    // the multi-board assertion above.
  });
});

describe('The Rising — dead-end elimination (RISE-0MVLJDZ3H008G5VY)', () => {
  it('the discard replaced the pass: the former full-side stall seed resolves through a discard (AC1)', () => {
    // rising-sweep-45 was the recorded full-side-at-hand-cap dead-end
    // (RISE-0MVKYHNSM000NHQ9) that the first slice's `pass` fudge masked. The
    // player's side fills after the first board, so every later player turn is
    // a draw-or-discard cycle — the discard escape (RISE-0MVLJDY46000S9I7)
    // must be what keeps the match moving, so the final discard pile is
    // non-empty and no masked stall is recorded.
    const summary = runHeadlessMatch('rising-sweep-45', LEGACY_LATEST_DEATH);
    expect(summary.maskedStalls).toEqual([]);
    expect(summary.illegalTransitions).toEqual([]);
    expect(summary.discards.player).toBeGreaterThan(0);
    // The escape resolves the round rather than stalling: the match still ends
    // on a rule-driven end with the confirmed-loop clock edge intact.
    expect(['clock-1916', 'deck-exhausted']).toContain(summary.endReason);
    expect(summary.gameOver).toBe(true);
  });

  it('a full adversary side also escapes through a draw-or-discard, not a pass (AC1)', () => {
    // rising-sweep-3's adversary discards 31 times (every time the shared
    // timeline leaves it with no ordered legal slot) while the player keeps
    // playing; the pre-change harness passed for the old stall seeds (7
    // adversarial masked stalls). The adversary's legal action is a draw while
    // one is legal and the discard at the cap — so the sweep reports zero
    // stalls and the adversary discard pile grew. The match ends on the 1916
    // clock cap under the shared-timeline rule (RISE-0MVNZXRMZ001EZTC); either
    // rule-driven end is accepted here.
    const summary = runHeadlessMatch('rising-sweep-3', LEGACY_LATEST_DEATH);
    expect(summary.maskedStalls).toEqual([]);
    expect(summary.illegalTransitions).toEqual([]);
    expect(summary.discards.adversary).toBeGreaterThan(0);
    expect(['clock-1916', 'deck-exhausted']).toContain(summary.endReason);
  });

  it('reports no masked stalls for a dead-end-free seed', () => {
    expect(runHeadlessMatch('rising-sweep-0', LEGACY_LATEST_DEATH).maskedStalls).toEqual([]);
    // ...and neither does a seed whose player side never fills up.
    expect(runHeadlessMatch('rising-sweep-2', LEGACY_LATEST_DEATH).maskedStalls).toEqual([]);
  });

  it('is deterministic: the same seed yields the same masked stalls and discards', () => {
    expect(runHeadlessMatch('rising-sweep-45', LEGACY_LATEST_DEATH).maskedStalls).toEqual(
      runHeadlessMatch('rising-sweep-45', LEGACY_LATEST_DEATH).maskedStalls,
    );
    expect(runHeadlessMatch('rising-sweep-45', LEGACY_LATEST_DEATH).discards).toEqual(
      runHeadlessMatch('rising-sweep-45', LEGACY_LATEST_DEATH).discards,
    );
  });

  it('the committed 250-seed sweep reports **zero** masked stalls and zero `stuck` outcomes (AC1/AC7)', () => {
    const sweep = runHeadlessSweep(SWEEP_SEEDS, LEGACY_LATEST_DEATH);
    expect(sweep.matches).toBe(SWEEP_SEEDS.length);
    expect(sweep.seeds).toEqual([...SWEEP_SEEDS]);
    // Every former stall seed (35 pre-change, including every side-full pass)
    // now resolves through the discard: zero masked stalls, zero illegal
    // transitions, zero `masked-stall`/`stuck`/`turn-cap` ends.
    expect(sweep.maskedStallSeeds).toEqual([]);
    expect(sweep.maskedStallTurns).toBe(0);
    expect(sweep.maskedStallBySide).toEqual({ player: 0, adversary: 0 });
    expect(sweep.illegalTransitionSeeds).toEqual([]);
    expect(sweep.cadence.endReasons['masked-stall']).toBe(0);
    expect(sweep.cadence.endReasons.stuck).toBe(0);
    expect(sweep.cadence.endReasons['turn-cap']).toBe(0);
    // Every match ends on a rule-driven end (the clock cap or deck exhaustion).
    expect(
      sweep.cadence.clockCapMatches + sweep.cadence.deckExhaustedMatches,
    ).toBe(SWEEP_SEEDS.length);
    // The escape was exercised, massively: nearly all seeds discard, both
    // sides. The discard (not a pass) is what keeps the former dead-ends
    // moving (AC1) — with the coexistence gate most matches now grind to deck
    // exhaustion through discards (RISE-0MVMX5GFK000AFFQ).
    expect(sweep.discardSeeds.length).toBeGreaterThan(0);
    expect(sweep.discards.player).toBeGreaterThan(0);
    expect(sweep.discards.adversary).toBeGreaterThan(0);
  });

  it('a captured maximum-turn run never ends in the masked-stall taxonomy', () => {
    // The masked-stall taxonomy exists to fail loudly if a rule is ever
    // missing again, so a maxTurns-capped prefix of the former stall seed must
    // report `turn-cap` (legal progress was still being made), never
    // `masked-stall` (a side with no legal action).
    const capped = runHeadlessMatch('rising-sweep-45', { maxTurns: 10 });
    expect(capped.endReason).toBe('turn-cap');
    expect(capped.maskedStalls).toEqual([]);
  });

  it('aggregates the clock and victory-point cadence in the sweep summary', () => {
    const sweep = runHeadlessSweep(sweepSeeds(10), LEGACY_LATEST_DEATH);
    expect(sweep.matches).toBe(10);
    // Four of these ten seeds end at the 1916 clock cap and six on deck
    // exhaustion at their last resolved board (the lowest is 1169 — a match
    // that never completed a board). The median of 1851.5 is the half-way point
    // between the two middle end clocks, so the median is no longer the cap.
    // Since the contested-vs-empty split (RISE-0MVPAAGM3008OJAB) a legal
    // contemporary face-off is no longer refused because a neighbouring card
    // is out of date order, which lets matches resolve through contests
    // instead of grinding every board to the clock cap; the measured cadence
    // drift is recorded in
    // docs/balance/rising-sweep-1000-contested-slot-gate/cadence-review.md.
    // The figures are the seeded, deterministic baseline for the current rules.
    expect(sweep.endClock).toEqual({
      min: RISING_START_YEAR,
      median: 1851.5,
      max: RISING_FINAL_YEAR,
      average: 1634.3,
    });
    expect(sweep.cadence.endReasons['clock-1916']).toBe(4);
    expect(sweep.cadence.endReasons['deck-exhausted']).toBe(6);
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
    expect(sweep.discardSeeds).toEqual([]);
    expect(sweep.discards).toEqual({ player: 0, adversary: 0 });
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
    expect(runHeadlessSweep(SWEEP_SEEDS.slice(0, 20), LEGACY_LATEST_DEATH)).toEqual(
      runHeadlessSweep(SWEEP_SEEDS.slice(0, 20), LEGACY_LATEST_DEATH),
    );
  });
});

/**
 * The whole-match coexistence invariant (RISE-0MVLKAP9O002SLNV, AC4).
 *
 * Contested slots are rarer under the symmetric coexistence gate
 * (RISE-0MVLFQGU7002K8KY), so an end-to-end sweep is the only place that can
 * prove the gate holds for a whole match rather than for one hand-built board:
 * the harness records every adversary placement together with the verdict the
 * policy itself read ({@link runHeadlessMatch}'s `adversaryPlacements`). This
 * suite asserts that verdict across the committed 250-seed batch and
 * cross-checks it against the pure predicate, so a policy that drifted from
 * the rule (or a record that lied about it) fails here.
 */
describe('The Rising — whole-match coexistence invariant (RISE-0MVLKAP9O002SLNV, AC4)', () => {
  /** Resolve the spirit and adversary a placement named, or `undefined` for an
   * id the shipped content does not hold (a synthetic fixture). */
  function figuresOf(adversaryId: string, spiritId: string | null) {
    const adversary = ADVERSARIES.find((candidate) => candidate.id === adversaryId);
    const spirit = spiritId === null
      ? undefined
      : ROSTER.spirits.find((candidate) => candidate.id === spiritId);
    return { adversary, spirit };
  }

  it('never places an adversary into a contested slot whose two figures could not have coexisted', () => {
    for (const summary of runSweep()) {
      for (const placement of summary.adversaryPlacements) {
        const label = `seed ${summary.seed} slot ${placement.slotIndex}: `
          + `${placement.adversaryId} against ${placement.spiritId ?? 'an empty slot'}`;
        if (!placement.contested) {
          // An uncontested slot has no opponent to meet, so the record stays true.
          expect(placement.spiritId, label).toBeNull();
          expect(placement.coexisting, label).toBe(true);
          continue;
        }
        // The verdict the policy read...
        expect(placement.coexisting, label).toBe(true);
        // ...agrees with the pure predicate the rules layer enforces.
        const { adversary, spirit } = figuresOf(placement.adversaryId, placement.spiritId);
        expect(adversary, label).toBeTruthy();
        expect(spirit, label).toBeTruthy();
        expect(mayContestFigures(spirit, adversary), label).toBe(true);
      }
    }
  });

  it('exercises contested placements, so the invariant is not vacuously true', () => {
    const sweep = runSweep();
    const placements = sweep.flatMap((summary) => summary.adversaryPlacements);
    const contested = placements.filter((placement) => placement.contested);
    // Guards against a regression that silently stops the adversary contesting
    // at all (which would make the invariant above meaningless). The committed
    // 250-seed baseline holds well over a thousand contested placements.
    expect(placements.length, 'recorded adversary placements').toBeGreaterThan(0);
    expect(contested.length, 'contested adversary placements').toBeGreaterThan(0);
  });
});

/**
 * The shared placement-gate invariant
 * (RISE-0MVO0UEK6001MR8S, AC1/AC3; re-scoped by RISE-0MVPAAGM3008OJAB).
 *
 * The harness plays **only** gate-legal placements, where the gate is the
 * contested-vs-empty split: a placement into a slot already held by the other
 * side is a face-off gated by **coexistence alone** (the combined timeline is
 * deliberately allowed to become non-monotonic), and a placement that opens an
 * **empty** slot keeps the combined non-decreasing death-year order. The
 * harness records both verdicts per placement (`contested`/`coexisting` and
 * `ordered`), so a policy that proposed a slot the transition rejects would
 * surface here — and again as a `stuck` end (the harness never fudges a turn to
 * keep a match moving). This suite cross-checks the recorded verdicts against
 * the split, so a record that lied about the board cannot pass either.
 */
describe('The Rising — every swept placement obeys the split gate (RISE-0MVO0UEK6001MR8S)', () => {
  it('records a gate-legal verdict for every adversary placement of the 250-seed sweep', () => {
    let placements = 0;
    let contestedPlacements = 0;
    for (const summary of runSweep()) {
      const label = `seed ${summary.seed}`;
      // The harness never records a rejected transition or a fudged turn.
      expect(summary.illegalTransitions, label).toEqual([]);
      expect(summary.maskedStalls, label).toEqual([]);
      expect(summary.endReason, label).not.toBe('stuck');
      expect(summary.endReason, label).not.toBe('masked-stall');
      for (const placement of summary.adversaryPlacements) {
        placements += 1;
        if (placement.contested) {
          contestedPlacements += 1;
          // A contest is gated by coexistence alone — its ordering verdict is
          // irrelevant and may be `false` once the split lands.
          expect(
            placement.coexisting,
            `${label} slot ${placement.slotIndex}: ${placement.adversaryId} could never have met its opponent`,
          ).toBe(true);
        } else {
          // Opening an empty slot keeps the combined timeline ordered.
          expect(
            placement.ordered,
            `${label} slot ${placement.slotIndex}: ${placement.adversaryId} was out of order`,
          ).toBe(true);
        }
      }
    }
    // The invariant is not vacuous: the sweep really places adversary cards,
    // including contests (the branch the split governs).
    expect(placements).toBeGreaterThan(0);
    expect(contestedPlacements).toBeGreaterThan(0);
  });
});

/**
 * The supporting-actors end-to-end verification
 * (RISE-0MVPWP59I0039SCW — the parent epic's slice 7).
 *
 * The resolver-level support arithmetic, eligibility, void and auto-win
 * safety are pinned by `TheRisingRules.test.ts` (AC1/AC2) and
 * `TheRisingRules.support-invariants.test.ts` (AC4/AC7), and the presentation
 * read-out by `TheRisingSupportTuckPresentation.test.ts` (AC6). This suite
 * proves the feature **composes end to end** through the same public
 * primitives the interactive turn controller drives:
 *
 * - the harness records every contested slot's resolution with the per-side
 *   support read-out ({@link HeadlessMatchSummary.faceOffs}) under BOTH
 *   progression mechanics (parent AC5 — `SlotFaceOff` and the match record
 *   carry the helper support data end to end);
 * - the optional `transcript` option drives the same
 *   {@link TheRisingTranscriptRecorder} the turn controller uses, so a
 *   headless match's transcript carries helper card ids, helper base
 *   strengths and the support bonus for every contested slot (parent AC5);
 * - every recorded battle obeys the totals / VP / tie / removal agreement
 *   (parent AC9): total = base + chronological + support, VP = loser base
 *   strength, ties are player wins with no VP, and the helpers that
 *   supported a champion are never removed by that battle.
 *
 * The transcript's `latestDeath` `face-off` event shape predates the support
 * slices and carries no support read-out (slice 3 added it to
 * `immediate-face-off` additively, and only the shipped mechanic's events
 * exercise it); the harness's per-slot record is the latestDeath read-out
 * this suite asserts.
 */
describe('The Rising — supporting actors end to end (RISE-0MVPWP59I0039SCW)', () => {
  /** Assert the AC1 total agreement for one recorded battle. */
  function expectTotalsAgree(battle: HarnessFaceOffRecord, label: string): void {
    expect(battle.playerTotal, `${label}: player total`).toBe(
      battle.playerStrength + battle.playerBonus + battle.playerSupport.bonus,
    );
    expect(battle.adversaryTotal, `${label}: adversary total`).toBe(
      battle.adversaryStrength + battle.adversaryBonus + battle.adversarySupport.bonus,
    );
  }

  it('AC5 — a headless match completes without error and its transcript records the support read-out for every contested slot', () => {
    // Choose a seed whose `progressiveFaceOff` match resolves at least one
    // battle (the seeded fixture is deterministic; the first sweep seeds all
    // do, but the loop keeps the test robust to seed-order changes).
    let recorder: TheRisingTranscriptRecorder | null = null;
    let match: HeadlessMatchSummary | null = null;
    for (const seed of ['rising-sweep-0', 'rising-sweep-1', 'rising-sweep-2']) {
      recorder = new TheRisingTranscriptRecorder(createInitialState({ seed }));
      const candidate = runHeadlessMatch(seed, {
        mechanic: 'progressiveFaceOff',
        transcript: recorder,
      });
      if (candidate.faceOffs.length > 0) {
        match = candidate;
        break;
      }
    }
    expect(match, 'no sampled seed resolved a contested slot').not.toBeNull();
    expect(recorder).not.toBeNull();
    if (!match || !recorder) return;

    // The headless run completes without error and reached a rule-driven end.
    expect(match.illegalTransitions).toEqual([]);
    expect(match.maskedStalls).toEqual([]);
    expect(['clock-1916', 'deck-exhausted', 'last-slot']).toContain(match.endReason);
    expect(match.gameOver).toBe(true);
    expect(match.faceOffs.length).toBeGreaterThan(0);

    // Its transcript carries one `immediate-face-off` per contested battle —
    // the harness drives the exact recorder the turn controller drives, so
    // the same reader pattern (`getTranscript().events`) works on the
    // headless run.
    const events = recorder.getTranscript().events as ReadonlyArray<RisingImmediateFaceOffEvent>;
    const immediate = events.filter((event) => event.type === 'immediate-face-off');
    expect(immediate).toHaveLength(match.faceOffs.length);
    immediate.forEach((event, index) => {
      const label = `slot ${event.slotIndex}: ${event.spiritId} vs ${event.adversaryId}`;
      // Helper card ids, each helper's base strength and the support bonus
      // are all recorded for both sides (parent AC5).
      expect(event.playerSupport.helperIds, `${label}: player helper ids`).toBeDefined();
      expect(event.adversarySupport.helperIds, `${label}: adversary helper ids`).toBeDefined();
      // Each side's helpers name their own side's helper ids.
      for (const helper of event.playerSupport.helpers) {
        expect(helper.strength, `${label}: player helper ${helper.cardId} base strength`).toBeGreaterThan(0);
        expect(event.playerSupport.helperIds, `${label}: player helper id membership`).toContain(helper.cardId);
      }
      for (const helper of event.adversarySupport.helpers) {
        expect(helper.strength, `${label}: adversary helper ${helper.cardId} base strength`).toBeGreaterThan(0);
        expect(event.adversarySupport.helperIds, `${label}: adversary helper id membership`).toContain(helper.cardId);
      }
      // The recorded total is exactly base + chronological + support. The
      // event records the player's chronological bonus explicitly; the
      // adversary's is the 0/+1 residual (slice 3 kept the event additive and
      // did not add a second bonus field).
      expect(event.playerTotal, `${label}: player total`).toBe(
        event.spiritStrength + event.placementBonus + event.playerSupport.bonus,
      );
      const adversaryResidual =
        event.adversaryTotal - event.adversaryStrength - event.adversarySupport.bonus;
      expect([0, 1], `${label}: adversary chronological residual`).toContain(adversaryResidual);
      // Each event agrees field-for-field with the harness's per-slot record
      // for the same battle — the transcript and the match record cannot
      // disagree end to end.
      const record = match.faceOffs[index];
      expect(record.slotIndex, label).toBe(event.slotIndex);
      expect(record.playerId, label).toBe(event.spiritId);
      expect(record.adversaryId, label).toBe(event.adversaryId);
      expect(record.playerStrength, label).toBe(event.spiritStrength);
      expect(record.adversaryStrength, label).toBe(event.adversaryStrength);
      expect(record.playerBonus, label).toBe(event.placementBonus);
      expect(record.adversaryBonus, label).toBe(adversaryResidual);
      expect(record.playerSupport, label).toEqual(event.playerSupport);
      expect(record.adversarySupport, label).toEqual(event.adversarySupport);
      expect(record.playerTotal, label).toBe(event.playerTotal);
      expect(record.adversaryTotal, label).toBe(event.adversaryTotal);
      expect(record.tie, label).toBe(event.tie);
      expect(record.winner === 'player', label).toBe(event.playerWon);
      expect(record.loserCardId, label).toBe(event.loserCardId);
    });
    // The support mechanism genuinely fired on this seed (not vacuously).
    expect(
      immediate.some(
        (event) => event.playerSupport.bonus > 0 || event.adversarySupport.bonus > 0,
      ),
    ).toBe(true);
  });

  it('AC9 — the harness records support for every contested slot under both mechanics, with agreeing totals, VP and ties', () => {
    // A sample of the committed sweep batch under each mechanic: the same
    // seeds the whole-match suites already sweep, so no new seed surface.
    const summaries = [
      ...sweepSeeds(20).map((seed) => runHeadlessMatch(seed, LEGACY_LATEST_DEATH)),
      ...sweepSeeds(20).map((seed) => runHeadlessMatch(seed, { mechanic: 'progressiveFaceOff' })),
    ];
    const battles = summaries.flatMap((summary) => summary.faceOffs);
    expect(battles.length, 'the sample must resolve contested slots').toBeGreaterThan(0);
    // Support must actually fire across the sample — the totals below would
    // all pass as base + bonus if the bonus silently stopped being recorded.
    expect(
      battles.some(
        (battle) => battle.playerSupport.bonus > 0 || battle.adversarySupport.bonus > 0,
      ),
      'the support bonus must actually fire across the sample',
    ).toBe(true);

    for (const battle of battles) {
      const label = `slot ${battle.slotIndex}: ${battle.playerId} vs ${battle.adversaryId}`;
      // AC1 arithmetic carried end to end: total = base + chronological + support.
      expectTotalsAgree(battle, label);
      // The read-out is self-consistent: helperIds mirror the helper list.
      expect(battle.playerSupport.helperIds, `${label}: player helper ids`).toEqual(
        battle.playerSupport.helpers.map((helper) => helper.cardId),
      );
      expect(battle.adversarySupport.helperIds, `${label}: adversary helper ids`).toEqual(
        battle.adversarySupport.helpers.map((helper) => helper.cardId),
      );
      // Support never removes a helper (AC4): the battle removes only its own
      // losing champion (and the slot-0 both-card pair on a shift) — never a
      // card its own record shows supporting either side.
      const removed = new Set(battle.removedCardIds);
      for (const helperId of [
        ...battle.playerSupport.helperIds,
        ...battle.adversarySupport.helperIds,
      ]) {
        expect(
          removed.has(helperId),
          `${label}: helper ${helperId} removed by the battle it supported`,
        ).toBe(false);
      }
      // Victory points: the winner scores the loser's base strength (+ the
      // slot-0 own-card share where the both-card rule applied), the loser
      // side never scores; a tie is a player win with no loser-strength VP.
      if (battle.tie) {
        expect(battle.winner, `${label}: tie winner`).toBe('player');
        expect(battle.playerVp, `${label}: tie player VP`).toBe(battle.ownStrengthVp);
        expect(battle.adversaryVp, `${label}: tie adversary VP`).toBe(0);
      } else {
        const loserBaseVp =
          (battle.winner === 'player' ? battle.adversaryStrength : battle.playerStrength)
          * FACE_OFF_VP_PER_STRENGTH;
        if (battle.winner === 'player') {
          expect(battle.playerVp, `${label}: player VP`).toBe(loserBaseVp + battle.ownStrengthVp);
          expect(battle.adversaryVp, `${label}: adversary VP on a player win`).toBe(0);
        } else {
          expect(battle.adversaryVp, `${label}: adversary VP`).toBe(loserBaseVp + battle.ownStrengthVp);
          expect(battle.playerVp, `${label}: player VP on an adversary win`).toBe(0);
        }
      }
    }
  });

  it('AC5/AC9 — a small sweep completes without error and every contested slot carries the support read-out', () => {
    const sweeps = [
      runHeadlessSweep(sweepSeeds(20), LEGACY_LATEST_DEATH),
      runHeadlessSweep(sweepSeeds(20), { mechanic: 'progressiveFaceOff' }),
    ];
    for (const sweep of sweeps) {
      const label = `seed ${sweep.matches} under ${sweep.cadence.mechanic}`;
      // The sweep is a clean run: no dead-ends, no illegal transitions.
      expect(sweep.illegalTransitionSeeds, label).toEqual([]);
      expect(sweep.maskedStallSeeds, label).toEqual([]);
      expect(sweep.cadence.endReasons.stuck, label).toBe(0);
      expect(sweep.cadence.endReasons['turn-cap'], label).toBe(0);
      const battles = sweep.summaries.flatMap((summary) => summary.faceOffs);
      expect(battles.length, `${label}: contested battles`).toBeGreaterThan(0);
      for (const battle of battles) {
        expectTotalsAgree(battle, `${label} slot ${battle.slotIndex}`);
      }
      // The bonus fired across the sweep, not just on one lucky board.
      expect(
        battles.some(
          (battle) => battle.playerSupport.bonus > 0 || battle.adversarySupport.bonus > 0,
        ),
        `${label}: support fired`,
      ).toBe(true);
    }
  });
});

/**
 * The `instantFaceOff` zone invariant over seeded matches
 * (RISE-0MVPXOACP002W94Z, parent AC4).
 *
 * Under the third mechanic **every** resolved card leaves the board with a
 * recorded destination — the loser to its owner's discard, the winner to the
 * bottom of its owner's deck — so after a whole seeded match every card dealt
 * from the seed's decks is in exactly one zone: the board, a hand, a deck or a
 * discard pile. The specs read the harness's final state through the zone-audit
 * helpers (never the raw arrays), so a card that is both on the board and in a
 * deck, or that vanished with no destination, fails the invariant.
 *
 * Authored ahead of the disposal implementation (RISE-0MVPXOBPI002AS34), which
 * now lands it — so these are plain `it` specs (the repo's test-first
 * precedent was RISE-0MV5QQZDD00112QN `it.fails` markers).
 */
describe('The Rising — instantFaceOff zone invariant over seeded matches (AC4)', () => {
  /** A deterministic batch of seeds, distinct from the cadence sweep's. */
  const INSTANT_SEEDS = Array.from({ length: 25 }, (_, index) => `instant-face-off-zone-${index}`);

  function instantMatches(): HeadlessMatchSummary[] {
    return INSTANT_SEEDS.map((seed) => runHeadlessMatch(seed, { mechanic: 'instantFaceOff' }));
  }

  it(
    'keeps every dealt card in exactly one zone after a whole instantFaceOff match',
    () => {
      for (const summary of instantMatches()) {
        const label = `seed ${summary.seed}`;
        expect(summary.mechanic, label).toBe('instantFaceOff');
        // No card is on the board and in a deck/discard (or in a hand and a
        // deck) at the same time…
        expect(zoneViolations(summary.finalState), label).toEqual([]);
        // …and no card vanished without a recorded destination.
        expect(lostCards(summary.finalState, seededCardUniverse(summary.seed)), label).toEqual([]);
      }
    },
  );

  it('records every resolved loser in its owner’s discard pile, so the invariant is not vacuous', () => {
    // A discarded loser is never reshuffled back into play, so by the end of a
    // match every card that ever lost a face-off must be in a discard pile. A
    // run in which no resolved card reached its destination would satisfy the
    // "one zone each" check above only by losing cards silently. (A *winner*
    // can legitimately be re-drawn and lose later, so the loser is the stable
    // end-of-match witness for the disposal having happened.)
    let resolved = 0;
    for (const summary of instantMatches()) {
      const discards = new Set([
        ...summary.finalState.playerDiscard,
        ...summary.finalState.adversaryDiscard,
      ]);
      for (const faceOff of summary.faceOffs) {
        expect(discards.has(faceOff.loserCardId), `seed ${summary.seed}: ${faceOff.loserCardId}`).toBe(
          true,
        );
        resolved += 1;
      }
    }
    expect(resolved, 'face-offs resolved across the seeded batch').toBeGreaterThan(0);
  });
});

/**
 * The `instantFaceOff` re-entry and deliberate-sacrifice seeded matches
 * (RISE-0MVPXOHUW0084KDL, child AC1; parent AC8).
 *
 * Two behaviours of the third mechanic are proven on **whole seeded matches**
 * rather than on crafted isolated states:
 *
 * - **Re-entry** — a face-off winner leaves the board for the **bottom of its
 *   owner's draw deck**, and a later match must be able to draw it again and
 *   replay it. On the full 66-card roster a winner sits under tens of
 *   un-drawn cards, so the committed 250-seed cadence sweep replays **zero**
 *   winners (a measured cadence finding, recorded in
 *   `docs/balance/rising-sweep-250-instantFaceOff/`); this spec therefore
 *   drives a **shallow seeded deck** in which the winner returns within the
 *   match and proves the path end to end.
 * - **Deliberate sacrifice** — the adversary policy values a *losing*,
 *   coexisting contest above the win-first ladder when the removal is worth
 *   more than the card given up (`scoreSacrificePlacement`), and the harness's
 *   per-placement `sacrifice` flag records that choice on real seeded matches.
 */
describe('The Rising — instantFaceOff re-entry and deliberate sacrifice (RISE-0MVPXOHUW0084KDL AC1)', () => {
  it('a shallow seeded deck lets an instantFaceOff winner return from the deck bottom and be replayed', () => {
    // A shallow deck makes the re-entry reachable inside one match: the winner
    // is appended below a handful of un-drawn cards instead of under ~60 of
    // them. The seed and slices are deterministic, so this is a committed,
    // reproducible fixture (verified clean: terminates by deck exhaustion).
    const seed = 'reentry-probe-11';
    const spiritDeck = createSpiritDrawDeck(seed);
    const adversaryDeck = createAdversaryDeck(seed);
    const recorder = new TheRisingTranscriptRecorder(createInitialState({ seed }));
    const summary = runHeadlessMatch(seed, {
      mechanic: 'instantFaceOff',
      drawDeck: spiritDeck.slice(2, 8),
      startingHand: spiritDeck.slice(0, 2),
      adversaryDeck: adversaryDeck.slice(2, 8),
      adversaryHand: adversaryDeck.slice(0, 2),
      transcript: recorder,
    });
    // A clean, rule-driven end (the shallow decks run out — the same
    // deck-exhaustion rule the full-roster matches never reach).
    expect(summary.mechanic).toBe('instantFaceOff');
    expect(summary.illegalTransitions).toEqual([]);
    expect(summary.maskedStalls).toEqual([]);
    expect(summary.gameOver).toBe(true);
    expect(['last-slot', 'deck-exhausted']).toContain(summary.endReason);

    // The harness derived a re-entry: a card that won a face-off was disposed
    // to the bottom of its owner's deck and later fought in another face-off.
    const reentry = summary.winnerReentries.find((candidate) => candidate.side === 'player');
    expect(reentry, 'no player winner was drawn again and replayed in the seeded match').toBeDefined();
    if (!reentry) return;
    expect(reentry.wonAt).toBeLessThan(reentry.replayedAt);

    // The card won the battle at `wonAt` (its disposal recorded the winner →
    // deck destination there)…
    const wonBattle = summary.faceOffs[reentry.wonAt];
    expect(wonBattle, `no face-off at index ${reentry.wonAt}`).toBeDefined();
    if (wonBattle) {
      expect(wonBattle.winner).toBe('player');
      expect(wonBattle.playerId).toBe(reentry.cardId);
      expect(
        wonBattle.disposals.some(
          (disposal) =>
            disposal.side === 'player'
            && disposal.cardId === reentry.cardId
            && disposal.destination === 'deck',
        ),
        `winner ${reentry.cardId} was not disposed to the deck bottom`,
      ).toBe(true);
    }
    // …and the transcript independently records that disposal (the zone
    // destination the state layer applied), so the replay had to come from a
    // later draw of the deck the card was appended to.
    const events = recorder.getTranscript().events as ReadonlyArray<{
      type: 'card-disposal';
      cardId: string;
      side: 'player' | 'adversary';
      disposition: 'winner' | 'loser';
      destination: 'deck' | 'discard';
    }>;
    expect(
      events.some(
        (event) =>
          event.type === 'card-disposal'
          && event.cardId === reentry.cardId
          && event.side === 'player'
          && event.disposition === 'winner'
          && event.destination === 'deck',
      ),
      `no winner → deck-bottom disposal event for ${reentry.cardId}`,
    ).toBe(true);

    // …and the replayed battle has the same card on the same side.
    const replayedBattle = summary.faceOffs[reentry.replayedAt];
    expect(replayedBattle, `no face-off at index ${reentry.replayedAt}`).toBeDefined();
    if (replayedBattle) {
      expect(replayedBattle.playerId).toBe(reentry.cardId);
    }
  });

  it('the adversary deliberately loses a contested slot when the sacrifice is worth it', () => {
    // A committed seed whose `instantFaceOff` match records deliberate
    // sacrifices (verified: every recorded sacrifice maps to a contested slot
    // the adversary lost, and the match is clean).
    const summary = runHeadlessMatch('rising-sweep-1', { mechanic: 'instantFaceOff' });
    expect(summary.illegalTransitions).toEqual([]);
    const sacrifices = summary.adversaryPlacements.filter((placement) => placement.sacrifice);
    expect(sacrifices, 'no deliberate sacrifice recorded on the seeded match').not.toHaveLength(0);

    for (const placement of sacrifices) {
      const label = `sacrifice ${placement.adversaryId} into slot ${placement.slotIndex}`;
      // A sacrifice is a losing contest the adversary knew it would lose: the
      // slot was contested, the figures coexisted and the placement respected
      // the shared timeline.
      expect(placement.contested, `${label}: must contest a player card`).toBe(true);
      expect(placement.coexisting, `${label}: figures must be able to coexist`).toBe(true);
      expect(placement.ordered, `${label}: must be order-legal`).toBe(true);
      // The contested slot then resolves as a **player** win with the
      // sacrificed adversary card as the loser — the deliberate loss the
      // sacrifice objective exists to record, not a last-resort fallback that
      // happened to lose.
      const faceOff = summary.faceOffs.find(
        (candidate) =>
          candidate.slotIndex === placement.slotIndex
          && candidate.adversaryId === placement.adversaryId,
      );
      expect(faceOff, `${label}: no face-off resolved`).toBeDefined();
      if (faceOff) {
        expect(faceOff.winner, `${label}: sacrifice did not lose`).toBe('player');
        expect(faceOff.playerId, `${label}: contested player card`).toBe(placement.spiritId);
        expect(faceOff.loserCardId, `${label}: losing card`).toBe(placement.adversaryId);
      }
    }
  });

  it('records no deliberate sacrifices under the two shipped mechanics', () => {
    // The sacrifice objective is gated to `instantFaceOff`; the shipped
    // mechanics value no deliberate loss, so their seeded matches must record
    // zero `sacrifice` placements (a seeded whole-match guard on the policy
    // gating, complementary to the unit policy matrix).
    for (const mechanic of ['latestDeath', 'progressiveFaceOff'] as const) {
      for (const seed of ['rising-sweep-0', 'rising-sweep-1', 'rising-sweep-2']) {
        const summary = runHeadlessMatch(seed, { mechanic });
        expect(
          summary.adversaryPlacements.some((placement) => placement.sacrifice),
          `seed ${seed} under ${mechanic} recorded a deliberate sacrifice`,
        ).toBe(false);
      }
    }
  });
});

// ── A stacked play is one action through the harness (RISE-0MVSRUDCV0061WH0) ──
//
// The harness drives the same public transition the turn controller uses. This
// pins that a multi-card play lands as **one** stacked action there too — so a
// stacked board is exercised end-to-end through the harness's single play path
// rather than a parallel one.

describe('TheRisingMatch — a stacked play is one action through the harness (RISE-0MVSRUDCV0061WH0)', () => {
  it('lays a two-card play in one action and the match continues from the stacked board', () => {
    // Davitt (window 1864–1906) and Gonne (1884–1923) share an adult year.
    const DAVITT = 'michael-davitt';
    const GONNE = 'maud-gonne';
    const state = createInitialState({
      seed: 'stacked-play',
      drawDeck: [DAVITT, GONNE],
      startingHand: [DAVITT, GONNE],
    });

    const played = playHandCards(state, 1, [DAVITT, GONNE]);
    expect(played.result.legal).toBe(true);
    expect(
      stackMembers(played.state.board, 1, 'player').map((member) => member.spiritId),
    ).toEqual([DAVITT, GONNE]);
    expect(played.state.hand).toEqual([]);

    // The harness's own turn settle accepts the post-play phase, and the
    // adversary round runs from the stacked board with no illegal transition.
    const settled = transition(played.state, { type: 'end-turn' });
    expect(settled.result.legal).toBe(true);
    expect(settled.state.phase).toBe('idle');
    const round = playAdversaryRound(settled.state);
    expect(round.result.legal).toBe(true);
    expect(round.state).not.toBe(settled.state);
  });
});
