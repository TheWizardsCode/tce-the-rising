/**
 * `scripts/rising-cadence-report.ts` argument and metadata contract
 * (RISE-0MVRZKK34008WTXJ AC1).
 *
 * The report is the committed balance evidence, so its CLI contract is a
 * deliverable: the per-run `--mechanic` pin was removed with the retired clock
 * mechanic (a stale reproduction command must fail loudly rather than silently
 * measure a different mechanic), and the generated metadata must name the
 * mechanic the sweep actually measured plus how it was chosen.
 *
 * The argument parser and the report builder are exercised in-process — a real
 * sweep of a handful of seeds is the same code path the CLI runs — so the
 * assertions cover behaviour, not source text.
 */
import { describe, expect, it } from 'vitest';

import { buildReport, parseArgs } from '../../scripts/rising-cadence-report';
import {
  SLOT_ZERO_CONTEST_WEIGHT,
} from '../../src/TheRisingAdversary';
import { runHeadlessSweep, sweepSeeds } from './risingMatchHarness';

describe('rising-cadence-report CLI contract (RISE-0MVRZKK34008WTXJ)', () => {
  it('rejects the removed --mechanic flag and names the build variable that replaces it', () => {
    expect(() =>
      parseArgs(['--seeds', '2', '--mechanic', 'progressiveFaceOff']),
    ).toThrow(/--mechanic has been removed/);
    expect(() =>
      parseArgs(['--seeds', '2', '--mechanic', 'progressiveFaceOff']),
    ).toThrow(/VITE_RISING_PROGRESSION_MECHANIC/);
  });

  it('rejects an unknown option instead of silently ignoring it', () => {
    expect(() => parseArgs(['--bogus'])).toThrow(/unknown option/);
  });

  it('accepts the surviving options and carries no pinned mechanic', () => {
    const options = parseArgs([
      '--seeds',
      '250',
      '--seed-prefix',
      'rising-sweep',
      '--json',
      '--compare',
    ]);

    expect(options).toEqual({
      seeds: 250,
      seedPrefix: 'rising-sweep',
      writeDir: null,
      json: true,
      compare: true,
      slotZeroWeight: SLOT_ZERO_CONTEST_WEIGHT,
      slotZeroWeightCandidates: [],
    });
    expect('mechanic' in options).toBe(false);
  });

  it('parses the slot-0 weight and its candidate list (decision D4)', () => {
    const options = parseArgs([
      '--seeds',
      '3',
      '--slot-zero-weight',
      '2',
      '--slot-zero-weights',
      '1, 2 ,3',
    ]);
    expect(options.slotZeroWeight).toBe(2);
    expect(options.slotZeroWeightCandidates).toEqual([1, 2, 3]);
    // A plain run keeps measuring the shipped constant.
    expect(parseArgs([]).slotZeroWeight).toBe(SLOT_ZERO_CONTEST_WEIGHT);
  });

  it('rejects a malformed slot-0 weight instead of sweeping with NaN', () => {
    expect(() => parseArgs(['--slot-zero-weight', 'nope'])).toThrow(
      /--slot-zero-weight expects a non-negative number/,
    );
    expect(() => parseArgs(['--slot-zero-weight', '-1'])).toThrow(
      /--slot-zero-weight expects a non-negative number/,
    );
    expect(() => parseArgs(['--slot-zero-weights', ''])).toThrow(
      /--slot-zero-weights expects a comma-separated list/,
    );
    expect(() => parseArgs(['--slot-zero-weights', '1,x'])).toThrow(
      /--slot-zero-weights expects a non-negative number/,
    );
  });

  it('records the measured slot-0 weight and the candidate table in the report payload', () => {
    // Two seeds keep the sweep cheap; the point of the assertion is that the
    // metadata names the weight actually run (D4) and that every candidate row
    // is measured on the same batch with the chosen one marked.
    const options = parseArgs([
      '--seeds',
      '2',
      '--slot-zero-weight',
      '2',
      '--slot-zero-weights',
      '1,2',
    ]);
    const seeds = sweepSeeds(options.seeds, options.seedPrefix);
    const sweep = runHeadlessSweep(seeds, {
      adversaryOptions: { slotZeroContestWeight: options.slotZeroWeight },
    });
    const weightSweeps = options.slotZeroWeightCandidates.map((weight) => ({
      weight,
      sweep:
        weight === options.slotZeroWeight
          ? sweep
          : runHeadlessSweep(seeds, { adversaryOptions: { slotZeroContestWeight: weight } }),
    }));
    const report = buildReport(sweep, options, [], weightSweeps);

    expect(report.slotZeroContest).toEqual({
      weight: 2,
      shippedConstant: SLOT_ZERO_CONTEST_WEIGHT,
      overridden: true,
    });
    expect(report.weightSweep.map((row) => row.weight)).toEqual([1, 2]);
    expect(report.weightSweep.filter((row) => row.chosen).map((row) => row.weight)).toEqual([
      2,
    ]);
    for (const row of report.weightSweep) {
      expect(row.seeds).toBe(2);
      expect(row.faceOffTies).toBeGreaterThanOrEqual(0);
      expect(row.slotZeroTies).toBeLessThanOrEqual(row.faceOffTies);
    }
    // The tie read-out describes the same batch as the headline sweep.
    expect(report.tieMetrics.resolvedFaceOffs).toBe(
      sweep.summaries.reduce((total, summary) => total + summary.faceOffs.length, 0),
    );
  });

  it('names the measured mechanic and how it was selected in the report metadata', () => {
    const options = parseArgs(['--seeds', '1']);
    const sweep = runHeadlessSweep(sweepSeeds(options.seeds, options.seedPrefix));
    const report = buildReport(sweep, options, []);

    // The metadata reports what the matches played, not a requested value.
    expect(report.mechanic).toBe(sweep.cadence.mechanic);
    expect(report.mechanic).toBe('progressiveFaceOff');
    expect(report.mechanicSelection).toEqual({
      source: 'build-resolved',
      variable: 'VITE_RISING_PROGRESSION_MECHANIC',
    });
  });
});
