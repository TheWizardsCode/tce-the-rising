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
 * **Re-pointed to the strategic baseline (RISE-0MW3N3LMI0081XZ7 AC4).** The
 * sweeps now play the shipped **strategic** reference opponent — the constructive
 * player never stacked, so a figure measured with it said nothing about the
 * deep-stack trigger — and every figure-pinning assertion reads the committed
 * `docs/balance/rising-sweep-250-strategic-player{,-instantFaceOff}/` payload it
 * must reproduce. The historical constructive-opponent sweeps stay frozen as
 * history (`docs/balance/rising-sweep-250-*-final-tree/`) and are not re-measured
 * here.
 *
 * The suite comments record the measured figures (deterministic for the
 * committed seeds); the generated reports land in `docs/balance/`.
 *
 * **Re-pointed again to the retire-parity re-baseline (RISE-0MWKLL5IN007W3M1).**
 * The harness now models the retire action for both sides, so the pre-retire
 * `rising-sweep-250-strategic-player{,-instantFaceOff}` payloads stay frozen as
 * history and these figures are re-pointed to the fresh
 * `rising-sweep-250-retire-parity{,-instantFaceOff}` sweeps. Re-pinning rather
 * than rewriting the old payloads is the corpus convention: history is
 * annotated, never rewritten.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import type { ProgressionMechanic } from '../../src/TheRisingProgression';
import {
  runHeadlessMatch,
  runHeadlessSweep,
  sweepSeeds,
  type HeadlessSweepSummary,
} from './risingMatchHarness';
import { pinLegacySlotZeroShift } from './slot0ShiftConditioning';

// This suite measures the **shipped** ruleset: support-sweep, attrition,
// timeline-victory and loser attenuation all default on. The strategic-opponent
// baselines were re-pointed to that ruleset in a clean-commit regeneration
// (RISE-0MWA79PZU0021TG0), re-measured again under the immobility end
// (RISE-0MW7V58ZP0058NMI), and re-recorded once more when the loser-attenuation
// ruleset became the shipped default (RISE-0MW9NLYJV00113AC); the legacy-ruleset
// pin is gone, so the sweep below and the committed payload describe the same
// game. The committed payloads predate the slot-0 shift flag and encode the
// legacy both-card/shift removal, so the slot-0 shift flag is pinned **on**
// here (RISE-0MWJ8K6TZ006UY94 AC3): the flag-off default is covered by the
// rules-layer AC1 specs and a future re-baselined regeneration.
pinLegacySlotZeroShift();


/** The committed 250-seed batch — the same batch the legacy sweep tests use. */
const SWEEP_SEEDS = sweepSeeds(250);

/** The committed strategic-opponent baseline directory per mechanic. */
const STRATEGIC_BASELINE_DIRS: Readonly<Record<ProgressionMechanic, string>> = {
  // Re-pointed to the **retire-parity** re-baseline
  // (RISE-0MWKLL5IN007W3M1): the harness now models the retire action for both
  // sides, so the pre-retire payloads above stayed byte-identical history while
  // this suite, which re-drives the batch and compares the cadence aggregates,
  // follows the fresh committed sweep. `docs/balance/retire-cadence-decision.md`
  // records the before/after figures and the accepted re-baseline.
  progressiveFaceOff: 'rising-sweep-250-retire-parity',
  instantFaceOff: 'rising-sweep-250-retire-parity-instantFaceOff',
};

/** The committed figures this suite's sweeps are re-pointed to (AC4). */
interface CommittedStrategicBaseline {
  readonly mechanic: ProgressionMechanic;
  readonly seeds: number;
  readonly seedPrefix: string;
  /** The ruleset flags the payload records it was measured under. */
  readonly generation: {
    readonly ruleset: {
      readonly progressionMechanic: ProgressionMechanic;
      readonly loserAttenuation: boolean;
    };
  };
  readonly player: {
    readonly policy: string;
    readonly trigger: {
      readonly armed: {
        readonly stacking: { readonly deepContestPlacements: number; readonly stackingRate: number };
      };
    };
  };
  readonly cadence: {
    readonly matches: number;
    readonly averageImmediateFaceOffs: number;
    readonly averageTimelineShifts: number;
    readonly deckExhaustedMatches: number;
    readonly faceOffs: number;
  };
}

/**
 * Read the committed strategic baseline for a mechanic.
 *
 * The figure assertions below are **re-pointed** to this payload rather than to
 * the retired constructive-opponent sweeps: the committed baseline is the
 * evidence, and a sweep that stops reproducing it means the baseline must be
 * regenerated alongside the change (RISE-0MW3N3LMI0081XZ7 AC4).
 */
function committedStrategicBaseline(mechanic: ProgressionMechanic): CommittedStrategicBaseline {
  const dir = STRATEGIC_BASELINE_DIRS[mechanic];
  return JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL(`../../docs/balance/${dir}/confirmed-clock-cadence.json`, import.meta.url),
      ),
      'utf8',
    ),
  ) as CommittedStrategicBaseline;
}

/**
 * Assert the in-process sweep still measures the committed strategic figures.
 *
 * This is the AC4 re-point: the batch, the opponent and the headline cadence
 * figures the committed JSON records must be the ones this suite measures. It
 * deliberately compares the cadence aggregates (the report's pinned figures),
 * not the whole payload — a seeded payload only reproduces field for field
 * while the adversary is frozen (RISE-0MW4XICXH006AEVS), so the bounded
 * per-seed reproduction lives in `rising-cadence-evidence.test.ts`.
 */
function expectMatchesCommittedBaseline(
  mechanic: ProgressionMechanic,
  sweep: HeadlessSweepSummary,
): void {
  const committed = committedStrategicBaseline(mechanic);
  expect(committed.mechanic).toBe(sweep.cadence.mechanic);
  expect(committed.seeds).toBe(SWEEP_SEEDS.length);
  expect(committed.seedPrefix).toBe('rising-sweep');
  // The payload names the ruleset it was measured under, and this suite
  // measures the **shipped** default (RISE-0MW9NLYJV00113AC): loser
  // attenuation on, with no legacy pin in this file to reinterpret it.
  expect(committed.generation.ruleset.loserAttenuation).toBe(true);
  expect(committed.generation.ruleset.progressionMechanic).toBe(mechanic);
  // The reference opponent really is the strategic one (AC1/AC4).
  expect(committed.player.policy).toBe('strategic');
  expect(committed.cadence.matches).toBe(sweep.matches);
  // The re-pointed figures, each traceable to the committed JSON.
  expect(committed.cadence.averageImmediateFaceOffs).toBe(sweep.cadence.averageImmediateFaceOffs);
  expect(committed.cadence.averageTimelineShifts).toBe(sweep.cadence.averageTimelineShifts);
  expect(committed.cadence.deckExhaustedMatches).toBe(sweep.cadence.deckExhaustedMatches);
  expect(committed.cadence.faceOffs).toBe(sweep.cadence.faceOffs);
  // The trigger is measurable at all only because the strategic player stacks.
  expect(committed.player.trigger.armed.stacking.stackingRate).toBeGreaterThan(0);
  expect(committed.player.trigger.armed.stacking.deepContestPlacements).toBeGreaterThan(0);
}

/** The only legitimate terminal end reasons per mechanic (AC1). */
const TERMINAL_END_REASONS = {
  // The rule-driven ends are immobility (`deck-exhausted`, an empty hand and
  // deck) and the completed whole-timeline wall (`timeline-control`, Q2=A —
  // RISE-0MW7V58ZP0058NMI retired the last-slot trigger and made the wall an
  // end trigger on 2026-11-12).
  progressiveFaceOff: ['deck-exhausted', 'timeline-control'],
  instantFaceOff: ['deck-exhausted', 'timeline-control'],
} as const;

// Measured sweep cost is ~0.4–0.5 s/seed on the shared host (250 seeds ≈
// 100–135 s; the progressive conveyor mechanic is the more expensive of the
// two), so the per-test budget is set well above it. The timeout still guards
// the CI host without masking a deadlock: deadlocks are bounded by the
// harness's own turn cap, not by this value. Raised to match the project
// ceiling (RISE-0MW6MIT3K006ODLN) so a host running several agent sessions'
// suites cannot fail this green batch on a timeout artifact.
const SWEEP_TIMEOUT = 1_200_000;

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
    // Measured against the **strategic** reference opponent — the shipped one —
    // so this suite and the committed baseline describe the same game
    // (RISE-0MW3N3LMI0081XZ7 AC4).
    const sweep = runHeadlessSweep(SWEEP_SEEDS, {
      mechanic: 'progressiveFaceOff',
      playerPolicy: 'strategic',
    });
    assertCleanSweep(sweep);
    expectMatchesCommittedBaseline('progressiveFaceOff', sweep);
    expect(sweep.cadence.mechanic).toBe('progressiveFaceOff');
    // Every end is one of the two rule-driven ends.
    for (const summary of sweep.summaries) {
      expect(
        TERMINAL_END_REASONS.progressiveFaceOff,
        `seed ${summary.seed} ended as "${summary.endReason}"`,
      ).toContain(summary.endReason);
    }
    // The rule-driven ends genuinely drive matches — the sweep is not passing
    // because the batch never reaches them (both the immobility end and the
    // completed-wall end are exercised).
    expect(sweep.cadence.deckExhaustedMatches, 'immobility ends').toBeGreaterThan(0);
    expect(
      sweep.cadence.endReasons['timeline-control'],
      'completed-wall ends',
    ).toBeGreaterThan(0);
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
    const sweep = runHeadlessSweep(SWEEP_SEEDS, { mechanic: 'instantFaceOff', playerPolicy: 'strategic' });
    assertCleanSweep(sweep);
    expectMatchesCommittedBaseline('instantFaceOff', sweep);
    expect(sweep.cadence.mechanic).toBe('instantFaceOff');
    // Every end is one of the two rule-driven ends. The disposal recycles
    // winners back into their deck, so a deck can recycle rather than empty; a
    // match that exhausts both a hand and a deck still ends on immobility, and
    // a match that completes the whole-timeline wall ends on it (Q2=A).
    for (const summary of sweep.summaries) {
      expect(
        TERMINAL_END_REASONS.instantFaceOff,
        `seed ${summary.seed} ended as "${summary.endReason}"`,
      ).toContain(summary.endReason);
    }
    // The disposal does not stall the match: every resolved slot empties, yet
    // the batch still reaches the immobility end.
    expect(sweep.cadence.deckExhaustedMatches, 'immobility ends').toBeGreaterThan(0);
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
      expect(runHeadlessMatch(seed, { mechanic: 'instantFaceOff', playerPolicy: 'strategic' })).toEqual(
        runHeadlessMatch(seed, { mechanic: 'instantFaceOff', playerPolicy: 'strategic' }),
      );
    }
  });
});
