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
    });
    expect('mechanic' in options).toBe(false);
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
