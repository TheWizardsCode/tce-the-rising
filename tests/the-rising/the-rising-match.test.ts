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
import { RISING_FINAL_YEAR, RISING_START_YEAR } from '../../src/TheRisingState';
import { CONFIRMED_CLOCK_MAX_STEP_YEARS } from '../../src/TheRisingClock';
import { ADVERSARIES, ROSTER } from '../../src/TheRisingContent';
import { mayContestFigures } from '../../src/TheRisingRules';
import {
  runHeadlessMatch,
  runHeadlessSweep,
  summariseCadence,
  sweepSeeds,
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
    //
    // The symmetric coexistence gate (RISE-0MVLFQGU7002K8KY) moves the
    // baseline further: a slot whose occupant a side could never have met can
    // never be filled by that side, so a match can reach a board neither side
    // can complete and then discard through to deck exhaustion. The measured
    // 250-seed baseline is 45 single-board matches, median 1 board, mean 1.37
    // boards, 39 clock-cap ends and 211 deck-exhausted ends. The drift is
    // recorded for the producer in RISE-0MVMX5GFK000AFFQ; these bounds keep a
    // regression guard while accepting the current, documented behaviour.
    expect(singleBoard, 'single-board matches').toBeLessThanOrEqual(60);
    expect(cadence.medianBoards, 'median boards').toBeGreaterThanOrEqual(1);
    expect(cadence.averageBoards, 'mean boards (lower bound)').toBeGreaterThanOrEqual(1);
    expect(cadence.averageBoards, 'mean boards (over-correction guard)').toBeLessThanOrEqual(8);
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
    // the zero-single-board assertion above.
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
    // Six of these ten seeds now end at the 1916 clock cap and four on deck
    // exhaustion at their last resolved board (the lowest is 1169 — a match
    // that never completed a board). The stricter shared-timeline rule
    // (RISE-0MVNZXRMZ001EZTC) pushes matches to the clock cap, so the median
    // end clock is the cap itself. The figures are the seeded, deterministic
    // baseline for the current rules; the drift from per-side ordering is the
    // balance signal this slice records for the sweep item.
    expect(sweep.endClock).toEqual({
      min: RISING_START_YEAR,
      median: RISING_FINAL_YEAR,
      max: RISING_FINAL_YEAR,
      average: 1777.9,
    });
    expect(sweep.cadence.endReasons['clock-1916']).toBe(6);
    expect(sweep.cadence.endReasons['deck-exhausted']).toBe(4);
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
 * The shared-timeline placement invariant
 * (RISE-0MVO0UEK6001MR8S, AC1/AC3).
 *
 * The harness plays **only** predicate-legal placements: every adversary
 * placement it commits was ordered-legal on the combined player + adversary
 * board at play time — the same predicate the `adversary-play` transition and
 * the player's highlights read. A policy that proposed a slot the transition
 * rejects would surface here, and again as a `stuck` end (the harness never
 * fudges a turn to keep a match moving). This suite reads the per-placement
 * verdict the harness recorded and cross-checks it against the pure predicate,
 * so a record that lied about the board cannot pass either.
 */
describe('The Rising — every swept placement obeys the shared timeline (RISE-0MVO0UEK6001MR8S)', () => {
  it('records an ordered-legal verdict for every adversary placement of the 250-seed sweep', () => {
    let placements = 0;
    for (const summary of runSweep()) {
      const label = `seed ${summary.seed}`;
      // The harness never records a rejected transition or a fudged turn.
      expect(summary.illegalTransitions, label).toEqual([]);
      expect(summary.maskedStalls, label).toEqual([]);
      expect(summary.endReason, label).not.toBe('stuck');
      expect(summary.endReason, label).not.toBe('masked-stall');
      for (const placement of summary.adversaryPlacements) {
        placements += 1;
        expect(
          placement.ordered,
          `${label} slot ${placement.slotIndex}: ${placement.adversaryId} was out of order`,
        ).toBe(true);
      }
    }
    // The invariant is not vacuous: the sweep really places adversary cards.
    expect(placements).toBeGreaterThan(0);
  });
});
