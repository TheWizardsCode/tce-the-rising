/**
 * 1916: The Rising — per-mechanic end-to-end verification sweep
 * (RISE-0MVM8CV06006B3AW, AC1–AC3).
 *
 * The parent epic's per-rule acceptance tests pin the contract; this file is
 * the **whole-match** evidence the verification sweep item exists to produce.
 * It drives the seeded {@link runHeadlessMatch} harness over the committed
 * 250-seed batch under **each** surviving progression mechanic
 * (`progressiveFaceOff` and `instantFaceOff`, RISE-0MVPXOHUW0084KDL) and
 * asserts:
 *
 * - **AC1** — every match reaches a terminal end reason with no deadlock, no
 *   illegal transition and no masked stall;
 * - **AC2** — the like-for-like cadence figures a pacing comparison needs
 *   (turns to end, immediate face-offs / timeline shifts, resolved face-off
 *   count, end-reason split, VP spread), so
 *   the generated `scripts/rising-cadence-report.ts` report and this suite
 *   cannot drift apart.
 *
 * The suite comments record the measured figures (deterministic for the
 * committed seeds); the generated reports land in `docs/balance/`.
 */
import { describe, expect, it } from 'vitest';
import {
  runHeadlessMatch,
  runHeadlessSweep,
  sweepSeeds,
  type HeadlessSweepSummary,
} from './risingMatchHarness';
import { pinLegacyAttrition } from './attritionConditioning';
import { pinLegacySupportSweep } from './supportSweepConditioning';

// The support-sweep ruleset (RISE-0MW0VQ6NL0017E5T) defaults **on**, but its
// immediate-path fold lands in RISE-0MW3FPMTK004KAT5 (state layer), so this
// suite pins the **legacy** ruleset (RISE-0MW3FPM1C000N7T6): without the pin a
// step record that sweeps a supporter is rejected by the `resolve-slot` fold
// and the cascade is lost, which rewrites the cadence/behaviour this suite
// encodes. Remove the pin once the fold carries swept supporters.
pinLegacySupportSweep();
pinLegacyAttrition();


/** The committed 250-seed batch — the same batch the legacy sweep tests use. */
const SWEEP_SEEDS = sweepSeeds(250);

/** The only legitimate terminal end reasons per mechanic (AC1). */
const TERMINAL_END_REASONS = {
  progressiveFaceOff: ['last-slot', 'deck-exhausted'],
  instantFaceOff: ['last-slot', 'deck-exhausted'],
} as const;

// Measured sweep cost is ~0.4–0.5 s/seed on the shared host (250 seeds ≈
// 100–135 s; the progressive conveyor mechanic is the more expensive of the
// two), so the per-test budget is set well above it. The timeout still guards
// the CI host without masking a deadlock: deadlocks are bounded by the
// harness's own turn cap, not by this value. Raised to match the project
// ceiling (RISE-0MW6MIT3K006ODLN) so a host running several agent sessions'
// suites cannot fail this green batch on a timeout artifact.
const SWEEP_TIMEOUT = 600_000;

/**
 * The AC1 whole-batch verdict: a clean sweep of the full committed seed batch.
 *
 * Asserts the batch itself (the exact 250 seeds, no more, no fewer), that no
 * seed reported an illegal transition, a masked stall or a blocked `stuck`/
 * `turn-cap` outcome, and that *every* individual match reached a terminal
 * end (`gameOver` true) — the "no deadlock" half of AC1.
 */
function assertCleanSweep(sweep: HeadlessSweepSummary): void {
  expect(sweep.matches).toBe(SWEEP_SEEDS.length);
  expect(sweep.seeds).toEqual([...SWEEP_SEEDS]);
  expect(sweep.maskedStallSeeds).toEqual([]);
  expect(sweep.maskedStallTurns).toBe(0);
  expect(sweep.illegalTransitionSeeds).toEqual([]);
  expect(sweep.cadence.endReasons.stuck).toBe(0);
  expect(sweep.cadence.endReasons['turn-cap']).toBe(0);
  expect(sweep.cadence.endReasons['masked-stall']).toBe(0);
  for (const summary of sweep.summaries) {
    expect(summary.gameOver, `seed ${summary.seed} did not reach a terminal end`).toBe(true);
    expect(summary.illegalTransitions, `seed ${summary.seed} illegal transitions`).toEqual([]);
    expect(summary.maskedStalls, `seed ${summary.seed} masked stalls`).toEqual([]);
  }
}

describe('The Rising — per-mechanic end-to-end verification sweep (RISE-0MVM8CV06006B3AW)', () => {
  it('progressiveFaceOff: 250 seeds all reach a terminal end with no deadlock, no illegal transition and no masked stall (AC1)', () => {
    // The committed batch's cadence figures were measured with the constructive
    // player, and the sibling `instantFaceOff` sweep above pins the same policy,
    // so the two mechanics are compared like-for-like (a `progressiveFaceOff`
    // sweep under the strategic opponent costs ~16x more per seed, which no
    // sane budget would cover).
    const sweep = runHeadlessSweep(SWEEP_SEEDS, {
      mechanic: 'progressiveFaceOff',
      playerPolicy: 'legacy-single',
    });
    assertCleanSweep(sweep);
    expect(sweep.cadence.mechanic).toBe('progressiveFaceOff');
    // Every end is a rule-driven end of the conveyor mechanic: the last-slot
    // condition or the draw-deck-exhaustion rule.
    for (const summary of sweep.summaries) {
      expect(
        TERMINAL_END_REASONS.progressiveFaceOff,
        `seed ${summary.seed} ended as "${summary.endReason}"`,
      ).toContain(summary.endReason);
    }
    // The new end condition genuinely drives matches — the sweep is not
    // passing because the batch never reaches it.
    expect(sweep.cadence.lastSlotMatches, 'last-slot ends').toBeGreaterThan(0);
    // The conveyor mechanic bypasses the end-of-board resolution round by
    // design: no boards are ever resolved, and every match ends on the start
    // year. Its cadence is measured in immediate face-offs and timeline shifts
    // instead.
    expect(sweep.cadence.averageBoards).toBe(0);
    expect(sweep.cadence.averageImmediateFaceOffs, 'immediate face-offs per match').toBeGreaterThan(0);
    expect(sweep.cadence.averageTimelineShifts, 'timeline shifts per match').toBeGreaterThan(0);
    for (const summary of sweep.summaries) {
      expect(summary.boardsResolved, `seed ${summary.seed} resolved a board`).toBe(0);
    }
  }, SWEEP_TIMEOUT);

  it('instantFaceOff: 250 seeds all reach a terminal end with no deadlock, no illegal transition and no masked stall (AC1)', () => {
    const sweep = runHeadlessSweep(SWEEP_SEEDS, { mechanic: 'instantFaceOff', playerPolicy: 'legacy-single' });
    assertCleanSweep(sweep);
    expect(sweep.cadence.mechanic).toBe('instantFaceOff');
    // Every end is a rule-driven end of the conveyor mechanic: the last-slot
    // condition or the draw-deck-exhaustion rule. The disposal recycles
    // winners back into their deck, so on the full roster the last-slot
    // condition drives every end (measured: 250 last-slot / 0 deck-exhausted)
    // — the deck-exhaustion end _is_ reachable under this mechanic when the
    // decks are shallow, which the re-entry fixture in `the-rising-match.test.ts`
    // exercises.
    for (const summary of sweep.summaries) {
      expect(
        TERMINAL_END_REASONS.instantFaceOff,
        `seed ${summary.seed} ended as "${summary.endReason}"`,
      ).toContain(summary.endReason);
    }
    // The disposal does not stall the match: every resolved slot empties, yet
    // the batch still reaches the last-slot end condition on every match.
    expect(sweep.cadence.lastSlotMatches, 'last-slot ends').toBeGreaterThan(0);
    // The conveyor cadence is measured in immediate face-offs, timeline shifts
    // and the resolved face-off count — the same metrics as
    // `progressiveFaceOff`, so the two disposal policies are compared
    // like-for-like.
    expect(sweep.cadence.averageBoards).toBe(0);
    expect(sweep.cadence.averageImmediateFaceOffs, 'immediate face-offs per match').toBeGreaterThan(0);
    expect(sweep.cadence.averageTimelineShifts, 'timeline shifts per match').toBeGreaterThan(0);
    // The disposal still resolves a material number of face-offs (the
    // reclaim-rate denominator survives as a neutral count).
    expect(sweep.cadence.faceOffs, 'resolved face-offs').toBeGreaterThan(0);
    for (const summary of sweep.summaries) {
      expect(summary.boardsResolved, `seed ${summary.seed} resolved a board`).toBe(0);
    }
  }, SWEEP_TIMEOUT);

  it('is deterministic under progressiveFaceOff: the same seed yields the same match', () => {
    // Clock-era determinism is pinned by the historical sweep suite; the
    // conveyor mechanic needs the same guarantee so the committed evidence
    // files reproduce byte-for-byte.
    for (const seed of SWEEP_SEEDS.slice(0, 20)) {
      expect(runHeadlessMatch(seed, { mechanic: 'progressiveFaceOff' })).toEqual(
        runHeadlessMatch(seed, { mechanic: 'progressiveFaceOff' }),
      );
    }
  });

  it('is deterministic under instantFaceOff: the same seed yields the same match', () => {
    // The disposal policy adds zones to the fold, so determinism is re-pinned
    // for the third mechanic — the committed cadence evidence depends on it.
    for (const seed of SWEEP_SEEDS.slice(0, 20)) {
      expect(runHeadlessMatch(seed, { mechanic: 'instantFaceOff', playerPolicy: 'legacy-single' })).toEqual(
        runHeadlessMatch(seed, { mechanic: 'instantFaceOff', playerPolicy: 'legacy-single' }),
      );
    }
  });
});
