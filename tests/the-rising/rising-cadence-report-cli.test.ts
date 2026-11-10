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
 *
 * The reference-opponent contract (RISE-0MW3N3K65002K7EB) is pinned here too:
 * `--player-policy` defaults to the harness's `'strategic'` opponent and
 * `--deep-stack-threshold` to the shipped `DEEP_STACK_THRESHOLD`, both are
 * validated and echoed in the metadata and markdown, and the stacking metrics
 * are the harness's own aggregate over per-match records — pinned against a
 * hand-built stacked fixture match so a report can never re-derive them.
 */
import { describe, expect, it } from 'vitest';

import {
  buildReport,
  matchDigest,
  MAX_REACHABLE_PLAYER_STACK_DEPTH,
  parseArgs,
  renderMarkdown,
  REPRODUCTION_SUB_BATCH,
} from '../../scripts/rising-cadence-report';
import {
  DEEP_STACK_THRESHOLD,
  SLOT_ZERO_CONTEST_WEIGHT,
} from '../../src/TheRisingAdversary';
import {
  DEFAULT_STRATEGIC_PLAYER_WEIGHTS,
  runHeadlessMatch,
  runHeadlessSweep,
  summariseStacking,
  sweepSeeds,
} from './risingMatchHarness';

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
      playerPolicy: 'strategic',
      deepStackThreshold: DEEP_STACK_THRESHOLD,
      triggerCompanion: false,
      weightSensitivity: false,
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

  it('defaults to the strategic player and the shipped deep-stack threshold', () => {
    const options = parseArgs([]);
    expect(options.playerPolicy).toBe('strategic');
    expect(options.deepStackThreshold).toBe(DEEP_STACK_THRESHOLD);
  });

  it('parses every declared player policy and a positive integer threshold', () => {
    for (const policy of ['strategic', 'legacy-single', 'stack-max'] as const) {
      expect(parseArgs(['--player-policy', policy]).playerPolicy, policy).toBe(policy);
    }
    expect(parseArgs(['--deep-stack-threshold', '3']).deepStackThreshold).toBe(3);
    // A one-seed forward run keeps the whole sweep cheap in this contract test.
    const forwarded = parseArgs([
      '--seeds',
      '1',
      '--player-policy',
      'legacy-single',
      '--deep-stack-threshold',
      '5',
    ]);
    const sweep = runHeadlessSweep(sweepSeeds(forwarded.seeds, forwarded.seedPrefix), {
      playerPolicy: forwarded.playerPolicy,
      adversaryOptions: { deepStackThreshold: forwarded.deepStackThreshold },
    });
    const report = buildReport(sweep, forwarded, []);

    // Both values are echoed in the metadata next to the measured mechanic.
    expect(report.mechanic).toBe(sweep.cadence.mechanic);
    expect(report.player).toEqual({
      policy: 'legacy-single',
      deepStackThreshold: 5,
      shippedDeepStackThreshold: DEEP_STACK_THRESHOLD,
      deepStackThresholdOverridden: true,
      stacking: sweep.stacking,
      // No `--trigger-companion` was asked for, so the armed/disarmed block is
      // absent rather than fabricated.
      trigger: null,
    });
    // The per-mechanic comparison rows carry the harness's own aggregate too.
    expect(report.comparison[0]?.stacking).toEqual(sweep.stacking);

    const markdown = renderMarkdown(report);
    expect(markdown).toContain('Player policy: **legacy-single**');
    expect(markdown).toContain('Deep-stack threshold: **5**');
    expect(markdown).toContain('`--deep-stack-threshold`');
    expect(markdown).toContain('Stacking rate (multi-card plays)');
    expect(markdown).toContain('Mean player stack depth left behind');
    expect(markdown).toContain('contest stacks');
    expect(markdown).toContain('deep-contest placements');
  });

  it('rejects an unknown player policy instead of silently measuring another opponent', () => {
    expect(() => parseArgs(['--player-policy', 'aggressive'])).toThrow(
      /--player-policy expects one of "strategic", "legacy-single" or "stack-max"/,
    );
    expect(() => parseArgs(['--player-policy'])).toThrow(/--player-policy expects/);
  });

  it('rejects a non-positive or non-integer deep-stack threshold', () => {
    for (const raw of ['0', '-1', '1.5', 'nope', '']) {
      expect(() => parseArgs(['--deep-stack-threshold', raw]), raw).toThrow(
        /--deep-stack-threshold expects a positive integer/,
      );
    }
    expect(() => parseArgs(['--deep-stack-threshold'])).toThrow(
      /--deep-stack-threshold expects a positive integer/,
    );
  });

  it('pins the stacking metrics against a hand-built stacked fixture match (AC4/AC6)', () => {
    // The hand the strategic-player spec already proves holds a multi-card legal
    // play; the empty decks keep the match deterministic and short.
    const FIXTURE_HAND = [
      'richard-de-burgh',
      'rory-odonnell',
      'charles-stewart-parnell',
      'anna-parnell',
      'thomas-davis',
    ] as const;
    const summary = runHeadlessMatch('stack-fixture', {
      playerPolicy: 'stack-max',
      startingHand: FIXTURE_HAND,
      drawDeck: [],
      adversaryHand: [],
      adversaryDeck: [],
    });

    expect(summary.playerPlacements).toHaveLength(1);
    const placement = summary.playerPlacements[0]!;
    expect(placement.cardIds.length).toBeGreaterThan(1);
    // No adversary in the slot: the play's own cards are the stack left behind.
    expect(placement.stackDepth).toBe(placement.cardIds.length);

    const stacking = summariseStacking([summary]);
    expect(stacking).toEqual({
      playerPlays: 1,
      multiCardPlays: 1,
      stackingRate: 1,
      meanStackDepth: placement.stackDepth,
      maxStackDepth: placement.stackDepth,
      contestStacks: 0,
      deepContestPlacements: 0,
      deepStackThreshold: DEEP_STACK_THRESHOLD,
    });
  });

  it('counts the trigger hits from the recorded adversary placements at the configured threshold', () => {
    const summary = runHeadlessMatch('rising-sweep-0', { mechanic: 'progressiveFaceOff' });
    // The independent count over the harness records the report aggregates.
    const naive = (threshold: number) => {
      let contestStacks = 0;
      let deepContestPlacements = 0;
      for (const placement of summary.adversaryPlacements) {
        if (placement.adversaryIds.length > 1 && placement.contested) {
          contestStacks += 1;
          if (placement.playerStackDepth >= threshold) {
            deepContestPlacements += 1;
          }
        }
      }
      return { contestStacks, deepContestPlacements };
    };

    const { contestStacks } = naive(2);
    for (const threshold of [1, 2, DEEP_STACK_THRESHOLD, 99]) {
      const stacking = summariseStacking([summary], threshold);
      expect(stacking.deepStackThreshold, String(threshold)).toBe(threshold);
      expect(stacking.contestStacks, String(threshold)).toBe(contestStacks);
      expect(stacking.deepContestPlacements, String(threshold)).toBe(
        naive(threshold).deepContestPlacements,
      );
    }
    // The threshold is live: a threshold no reachable stack meets disarms the count.
    expect(summariseStacking([summary], 99).deepContestPlacements).toBe(0);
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

  it('parses --trigger-companion and keeps it off by default', () => {
    expect(parseArgs([]).triggerCompanion).toBe(false);
    expect(parseArgs(['--trigger-companion']).triggerCompanion).toBe(true);
  });

  it('parses --weight-sensitivity and keeps it off by default', () => {
    // The sensitivity mode is its own report mode (RISE-0MW3N3N95008SJ0O): a
    // plain cadence run must never switch into it implicitly.
    expect(parseArgs([]).weightSensitivity).toBe(false);
    expect(parseArgs(['--weight-sensitivity']).weightSensitivity).toBe(true);
    expect(
      parseArgs(['--weight-sensitivity', '--seeds', '250']).weightSensitivity,
    ).toBe(true);
  });

  it('records the armed and disarmed trigger, the weight set, the reproduce command and the reproduction sub-batch in one payload (AC2/AC3/AC5)', () => {
    const options = parseArgs([
      '--seeds',
      '3',
      '--player-policy',
      'strategic',
      '--trigger-companion',
    ]);
    const seeds = sweepSeeds(options.seeds, options.seedPrefix);
    const sweep = runHeadlessSweep(seeds, { playerPolicy: options.playerPolicy });
    const disarmed = runHeadlessSweep(seeds, {
      playerPolicy: options.playerPolicy,
      adversaryOptions: { deepStackThreshold: MAX_REACHABLE_PLAYER_STACK_DEPTH + 1 },
    });
    const report = buildReport(sweep, options, [], [], disarmed);

    // AC2 — both thresholds, on the identical batch, in one payload.
    const trigger = report.player.trigger;
    expect(trigger).not.toBeNull();
    expect(trigger?.armed.deepStackThreshold).toBe(DEEP_STACK_THRESHOLD);
    expect(trigger?.disarmed.deepStackThreshold).toBe(
      MAX_REACHABLE_PLAYER_STACK_DEPTH + 1,
    );
    expect(trigger?.disarmedThresholdAboveArmedMaxStackDepth).toBe(true);
    expect(trigger?.sameSeedBatch).toBe(true);
    expect(trigger?.armed.stacking).toEqual(sweep.stacking);
    // A threshold above every reachable stack cannot fire the trigger.
    expect(trigger?.disarmed.stacking.deepContestPlacements).toBe(0);

    // AC3 — player policy, both thresholds, the weight set and the command.
    expect(report.generation.command).toContain(
      'VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff',
    );
    expect(report.generation.command).toContain('--player-policy strategic');
    expect(report.generation.command).toContain('--trigger-companion');
    expect(report.weights.player).toEqual(DEFAULT_STRATEGIC_PLAYER_WEIGHTS);
    expect(report.weights.adversary.slotZeroContestWeight).toBe(SLOT_ZERO_CONTEST_WEIGHT);
    expect(report.weights.adversary.deepStackThreshold).toBe(DEEP_STACK_THRESHOLD);

    // AC5 — the named sub-batch carries the harness's own per-match figures.
    expect(report.reproduction.seeds).toEqual(seeds.slice(0, REPRODUCTION_SUB_BATCH));
    expect(report.reproduction.armed.matches).toEqual(
      sweep.summaries.slice(0, REPRODUCTION_SUB_BATCH).map(matchDigest),
    );
    expect(report.reproduction.disarmed?.matches).toEqual(
      disarmed.summaries.slice(0, REPRODUCTION_SUB_BATCH).map(matchDigest),
    );

    const markdown = renderMarkdown(report);
    expect(markdown).toContain('Armed vs disarmed deep-stack trigger');
    expect(markdown).toContain('- Reproduce: `');
    expect(markdown).toContain('Reproduction sub-batch');
  });

  it('refuses a companion whose threshold is not above the armed batch’s deepest stack', () => {
    const options = parseArgs(['--seeds', '3', '--trigger-companion']);
    const seeds = sweepSeeds(options.seeds, options.seedPrefix);
    const sweep = runHeadlessSweep(seeds, {});
    // A stack deeper than the candidate threshold is what a disarm must clear.
    expect(sweep.stacking.maxStackDepth).toBeGreaterThan(0);
    // A companion measured below the observed depth measured a still-armed trigger.
    const stillArmed = runHeadlessSweep(seeds, {
      adversaryOptions: { deepStackThreshold: 1 },
    });
    expect(() => buildReport(sweep, options, [], [], stillArmed)).toThrow(/does not exceed/);
  });
});
