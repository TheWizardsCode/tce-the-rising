/**
 * Measurement readiness for the post-split cadence review
 * (RISE-0MVS6H1740019XRZ, F1 of RISE-0MVRN4V5H0015D7M).
 *
 * The balance review measures the shipped mechanic on the committed 250-seed
 * batch; the retired `instantFaceOff` is retained only as measurement-only
 * override coverage (RISE-0MWZC2BGA003NWKR). This file pins the *preconditions*
 * of that measurement so a drift fails here before a report is generated and
 * committed:
 *
 * - the in-scope mechanics are exactly the shipped set, with
 *   `progressiveFaceOff` as the default (AC1);
 * - the cadence driver selects its mechanic from the **build variable** only —
 *   the per-run `--mechanic` flag was removed with the retired clock mechanic,
 *   so a stale reproduction command must fail loudly (AC1);
 * - a two-seed smoke sweep produces a report that names the mechanic the build
 *   resolved, for **both** in-scope mechanics (AC1);
 * - the committed comparison batch is exactly `rising-sweep-0` …
 *   `rising-sweep-249` and the deck is the shipped 66-spirit / 66-adversary
 *   roster (AC5).
 *
 * The remaining readiness checks are pinned by existing suites and are not
 * duplicated here: the contested-vs-empty gate pin lives in
 * `TheRisingPlacementGate.test.ts` (AC3/AC6), the **accepted cadence bands and**
 * the zero-`stuck` / zero-`masked-stall` / zero-illegal-transition escape
 * hatches are asserted by `TheRisingCadenceBands.test.ts` (restored by
 * RISE-0MWX1XQJH001NUUY, AC4; the escape hatches are also recorded on the sweep
 * summary — `HeadlessSweepSummary.maskedStallSeeds`, `maskedStallTurns`,
 * `discardSeeds`) and in the committed sweep artefacts. All of them run in the
 * full suite at the dev-push gate.
 *
 * The measured figures are deterministic for the committed seeds, so the smoke
 * assertions are about *shape* (which mechanic, which batch), never about the
 * balance outcome — that is the review's own decision record.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { buildReport, parseArgs } from '../../scripts/rising-cadence-report';
import {
  DEFAULT_PROGRESSION_MECHANIC,
  PROGRESSION_MECHANICS,
  type ProgressionMechanic,
  isProgressionMechanic,
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';
import { ADVERSARIES, ROSTER } from '../../src/TheRisingContent';
import { runHeadlessSweep, sweepSeeds } from './risingMatchHarness';

/** The committed 250-seed batch the review replays. */
const COMMITTED_SEED_COUNT = 250;

afterEach(() => {
  // Never leak an injected mechanic into another suite.
  resetProgressionMechanicOverride();
});

describe('measurement readiness — in-scope mechanics and the per-build selection (F1)', () => {
  it('ships exactly progressiveFaceOff (default); instantFaceOff is retired', () => {
    expect(PROGRESSION_MECHANICS).toEqual(['progressiveFaceOff']);
    expect(DEFAULT_PROGRESSION_MECHANIC).toBe('progressiveFaceOff');
    for (const mechanic of PROGRESSION_MECHANICS) {
      expect(isProgressionMechanic(mechanic)).toBe(true);
    }
    // The retired value is no longer a selectable mechanic, though it remains a
    // union member for measurement-only override use (RISE-0MWZC2BGA003NWKR).
    expect(PROGRESSION_MECHANICS as readonly string[]).not.toContain(
      'instantFaceOff',
    );
    expect(isProgressionMechanic('instantFaceOff')).toBe(true);
    // A mechanic outside the union is not accepted by the resolver.
    expect(isProgressionMechanic('latestDeath')).toBe(false);
  });

  it('accepts the documented per-build command shape and rejects the removed --mechanic flag', () => {
    // The two documented shapes (README): a plain sweep and the `--compare`
    // variant, each with the committed batch and an output directory.
    for (const extra of [[], ['--compare']]) {
      const options = parseArgs([
        '--seeds',
        String(COMMITTED_SEED_COUNT),
        '--seed-prefix',
        'rising-sweep',
        '--write',
        'docs/balance/rising-sweep-250-readiness',
        ...extra,
      ]);
      expect(options.seeds).toBe(COMMITTED_SEED_COUNT);
      expect(options.seedPrefix).toBe('rising-sweep');
      expect(options.writeDir).toBe('docs/balance/rising-sweep-250-readiness');
      // The mechanic is not a CLI option: the build variable decides it.
      expect('mechanic' in options).toBe(false);
    }

    // A stale reproduction command that still pins a mechanic fails loudly and
    // names the build variable that replaced it.
    expect(() =>
      parseArgs(['--seeds', '250', '--mechanic', 'instantFaceOff']),
    ).toThrow(/--mechanic has been removed/);
    expect(() =>
      parseArgs(['--seeds', '250', '--mechanic', 'instantFaceOff']),
    ).toThrow(/VITE_RISING_PROGRESSION_MECHANIC/);
  });

  it('names the build-resolved mechanic in the report for both measured mechanics (override path)', () => {
    // The CLI never passes a mechanic: the harness defaults to
    // `getProgressionMechanic()`. The test seam is the same resolver the build
    // variable feeds, so this exercises the production selection path.
    // `instantFaceOff` is retired from the shipped selector but retained as a
    // union member for measurement-only override use (RISE-0MWZC2BGA003NWKR),
    // so the measurement coverage still exercises both mechanisms.
    const measurementMechanics: ReadonlyArray<ProgressionMechanic> = [
      ...PROGRESSION_MECHANICS,
      'instantFaceOff',
    ];
    for (const mechanic of measurementMechanics) {
      setProgressionMechanicOverride(mechanic);
      const options = parseArgs(['--seeds', '2', '--player-policy', 'legacy-single']);
      const sweep = runHeadlessSweep(sweepSeeds(2, options.seedPrefix), {
        playerPolicy: 'legacy-single',
      });
      const report = buildReport(sweep, options, []);

      expect(report.mechanic).toBe(mechanic);
      expect(report.mechanicSelection).toEqual({
        source: 'build-resolved',
        variable: 'VITE_RISING_PROGRESSION_MECHANIC',
      });
      expect(report.seeds).toBe(2);
      expect(report.seedPrefix).toBe('rising-sweep');
    }
  });
});

describe('measurement readiness — the committed comparison batch and deck (F1)', () => {
  it('replays exactly rising-sweep-0 … rising-sweep-249', () => {
    const seeds = sweepSeeds(COMMITTED_SEED_COUNT);
    expect(seeds).toHaveLength(COMMITTED_SEED_COUNT);
    expect(seeds[0]).toBe('rising-sweep-0');
    expect(seeds[COMMITTED_SEED_COUNT - 1]).toBe(
      `rising-sweep-${COMMITTED_SEED_COUNT - 1}`,
    );
    // The batch is contiguous: a fresh seed range would invalidate the
    // like-for-like comparison against the committed baselines.
    expect(seeds).toEqual(
      Array.from({ length: COMMITTED_SEED_COUNT }, (_, index) => `rising-sweep-${index}`),
    );
  });

  it('measures the shipped 67-spirit and 67-adversary roster', () => {
    expect(ROSTER.spirits).toHaveLength(67);
    expect(ADVERSARIES).toHaveLength(67);
  });
});
