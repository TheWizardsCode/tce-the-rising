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
import { afterEach, describe, expect, it } from 'vitest';

import {
  buildReport,
  matchDigest,
  MAX_REACHABLE_PLAYER_STACK_DEPTH,
  parseArgs,
  renderMarkdown,
  REPRODUCTION_SUB_BATCH,
  STRATEGIC_WEIGHT_NAMES,
} from '../../scripts/rising-cadence-report';
import {
  DEEP_STACK_THRESHOLD,
  DENIAL_COMMIT_COST_WEIGHT,
  DENIAL_ENEMY_STACK_WEIGHT,
  DENIAL_NET_THRESHOLD,
  DENIAL_SUPPORT_WEIGHT,
  FOLLOW_UP_HELD_CERTAINTY,
  SLOT_ZERO_CONTEST_WEIGHT,
} from '../../src/TheRisingAdversary';
import {
  DEFAULT_STRATEGIC_PLAYER_WEIGHTS,
  runHeadlessMatch,
  runHeadlessSweep,
  summariseStacking,
  sweepSeeds,
  type HeadlessSweepSummary,
} from './risingMatchHarness';
import {
  FACE_OFF_VP_PER_STRENGTH,
  resolveImmediateFaceOffs,
  type BoardCard,
  type LoopBoard,
} from '../../src/TheRisingRules';
import {
  resetTimelineVictoryOverride,
  setTimelineVictoryOverride,
} from '../../src/TheRisingTimelineVictory';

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
      faceOffVpPerStrength: FACE_OFF_VP_PER_STRENGTH,
      disposalPolicy: null,
      playerPolicy: 'strategic',
      deepStackThreshold: DEEP_STACK_THRESHOLD,
      triggerCompanion: false,
      weightSensitivity: false,
      denialThreshold: DENIAL_NET_THRESHOLD,
      denialEnemyStackWeight: DENIAL_ENEMY_STACK_WEIGHT,
      denialSupportWeight: DENIAL_SUPPORT_WEIGHT,
      denialCommitCostWeight: DENIAL_COMMIT_COST_WEIGHT,
      followUpCertainty: FOLLOW_UP_HELD_CERTAINTY,
      playerWeightOverrides: {},
      onePly: false,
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
    expect(options.onePly).toBe(false);
  });

  it('parses --one-ply as the frozen one-ply before-baseline switch and records it', () => {
    const options = parseArgs(['--seeds', '1', '--one-ply']);
    expect(options.onePly).toBe(true);
    const sweep = runHeadlessSweep(sweepSeeds(options.seeds, options.seedPrefix), {
      playerPolicy: options.playerPolicy,
      adversaryOptions: { searched: false },
    });
    const report = buildReport(sweep, options, []);
    expect(report.generation.command).toContain('--one-ply');
    expect(report.searchCost.configured).toBe(false);
    expect(report.searchCost.decisions).toBe(0);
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

  it('reports the per-side retire counts and their seeds beside the discard figures (RISE-0MWKLL5IN007W3M1)', () => {
    const options = parseArgs(['--seeds', '6']);
    const seeds = sweepSeeds(options.seeds, options.seedPrefix);
    const sweep = runHeadlessSweep(seeds, { playerPolicy: 'strategic' });
    const report = buildReport(sweep, options, []);

    // The payload's dead-end block carries the retire figures beside the discard
    // ones, read off the harness's own per-side counters.
    expect(report.deadEnds.retires).toEqual(sweep.retires);
    expect(report.deadEnds.retireSeeds).toEqual(sweep.retireSeeds);
    expect(report.deadEnds.retires.player + report.deadEnds.retires.adversary).toBeGreaterThan(0);
    expect(report.deadEnds.retireSeeds.length).toBeGreaterThan(0);

    // The rendered twin states both sides and the seed count, so the table cannot
    // drift from the payload it is rendered from.
    const markdown = renderMarkdown(report);
    expect(markdown).toContain(
      `- Retires taken (whole own stack off the timeline): player ${report.deadEnds.retires.player}, adversary ${report.deadEnds.retires.adversary} (${report.deadEnds.retireSeeds.length} of ${report.seeds} seeds)`,
    );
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

  // ── RISE-0MWCQ6JZ60079KN7 — candidate overrides (denial/follow-up appetite and player weights) ──

  it('parses the denial/follow-up appetite overrides and repeatable --player-weight terms (AC1/AC2)', () => {
    const options = parseArgs([
      '--seeds',
      '3',
      '--denial-threshold',
      '6',
      '--denial-enemy-stack-weight',
      '2',
      '--denial-support-weight',
      '1.5',
      '--denial-commit-cost-weight',
      '0.5',
      '--follow-up-certainty',
      '2',
      '--player-weight',
      'denial=0.8',
      '--player-weight',
      'tempo=0.25',
    ]);
    expect(options.denialThreshold).toBe(6);
    expect(options.denialEnemyStackWeight).toBe(2);
    expect(options.denialSupportWeight).toBe(1.5);
    expect(options.denialCommitCostWeight).toBe(0.5);
    expect(options.followUpCertainty).toBe(2);
    expect(options.playerWeightOverrides).toEqual({ denial: 0.8, tempo: 0.25 });

    // Every declared term of the shipped strategic player weights is accepted
    // (AC2), and repeated flags merge into one override vector.
    for (const term of STRATEGIC_WEIGHT_NAMES) {
      expect(parseArgs(['--player-weight', `${term}=1`]).playerWeightOverrides, term).toEqual({
        [term]: 1,
      });
    }

    // A plain run keeps every shipped default and carries no override.
    const plain = parseArgs([]);
    expect(plain.denialThreshold).toBe(DENIAL_NET_THRESHOLD);
    expect(plain.denialEnemyStackWeight).toBe(DENIAL_ENEMY_STACK_WEIGHT);
    expect(plain.denialSupportWeight).toBe(DENIAL_SUPPORT_WEIGHT);
    expect(plain.denialCommitCostWeight).toBe(DENIAL_COMMIT_COST_WEIGHT);
    expect(plain.followUpCertainty).toBe(FOLLOW_UP_HELD_CERTAINTY);
    expect(plain.playerWeightOverrides).toEqual({});
  });

  it('rejects a non-numeric override and an unknown player weight term, naming the offending input (AC1/AC2)', () => {
    for (const [flag, raw] of [
      ['--denial-threshold', 'nope'],
      ['--denial-enemy-stack-weight', 'x'],
      ['--denial-support-weight', '-1'],
      ['--denial-commit-cost-weight', '0.5x'],
      ['--follow-up-certainty', 'nope'],
    ] as const) {
      expect(() => parseArgs([flag, raw]), flag).toThrow(/expects a non-negative number/);
      expect(() => parseArgs([flag, raw]), flag).toThrow(raw);
    }
    // An unknown term names itself; a non-numeric value names flag, term and value.
    expect(() => parseArgs(['--player-weight', 'unknown=1'])).toThrow(
      /--player-weight: unknown player weight term "unknown"/,
    );
    expect(() => parseArgs(['--player-weight', 'denial=abc'])).toThrow(
      /--player-weight expects a non-negative number for "denial", got "abc"/,
    );
    // A flag without its `term=value` shape fails loudly too.
    expect(() => parseArgs(['--player-weight', 'denial'])).toThrow(
      /--player-weight expects <term>=<value>/,
    );
  });

  it('forwards the overrides into the harness sweep and records the candidate vector alongside the weights block (AC3/AC5)', () => {
    const options = parseArgs([
      '--seeds',
      '2',
      '--denial-threshold',
      '6',
      '--denial-enemy-stack-weight',
      '2',
      '--denial-support-weight',
      '1.5',
      '--denial-commit-cost-weight',
      '0.5',
      '--follow-up-certainty',
      '2',
      '--player-weight',
      'denial=0.8',
    ]);
    // Exactly the object main() hands every adversary-policy call, and the
    // player override vector it hands the harness: measured end-to-end on the
    // same committed batch a plain run uses, without touching a shipped constant.
    const seeds = sweepSeeds(options.seeds, options.seedPrefix);
    const sweep = runHeadlessSweep(seeds, {
      playerPolicy: options.playerPolicy,
      playerWeights: options.playerWeightOverrides,
      adversaryOptions: {
        slotZeroContestWeight: options.slotZeroWeight,
        deepStackThreshold: options.deepStackThreshold,
        denialThreshold: options.denialThreshold,
        denialEnemyStackWeight: options.denialEnemyStackWeight,
        denialSupportWeight: options.denialSupportWeight,
        denialCommitCostWeight: options.denialCommitCostWeight,
        followUpHeldCertainty: options.followUpCertainty,
      },
    });
    const report = buildReport(sweep, options, []);

    // The weights block records the appetite the run actually used...
    expect(report.weights.adversary).toMatchObject({
      denialNetThreshold: 6,
      denialEnemyStackWeight: 2,
      denialSupportWeight: 1.5,
      denialCommitCostWeight: 0.5,
      followUpHeldCertainty: 2,
    });
    // ...and the candidate vector names every overridable lever with the value
    // the run used, the shipped value it overrides and the override mark
    // (mirroring `deepStackThresholdOverridden`).
    expect(report.candidateVector.adversary).toEqual([
      { lever: 'denialThreshold', value: 6, shippedValue: DENIAL_NET_THRESHOLD, overridden: true },
      { lever: 'denialEnemyStackWeight', value: 2, shippedValue: DENIAL_ENEMY_STACK_WEIGHT, overridden: true },
      { lever: 'denialSupportWeight', value: 1.5, shippedValue: DENIAL_SUPPORT_WEIGHT, overridden: true },
      { lever: 'denialCommitCostWeight', value: 0.5, shippedValue: DENIAL_COMMIT_COST_WEIGHT, overridden: true },
      { lever: 'followUpHeldCertainty', value: 2, shippedValue: FOLLOW_UP_HELD_CERTAINTY, overridden: true },
    ]);
    expect(report.candidateVector.player).toEqual([
      { term: 'vpSwing', value: 1, shippedValue: 1, overridden: false },
      { term: 'denial', value: 0.8, shippedValue: 0.5, overridden: true },
      { term: 'ownLoss', value: 0.5, shippedValue: 0.5, overridden: false },
      { term: 'claim', value: 1, shippedValue: 1, overridden: false },
      { term: 'hold', value: 0.25, shippedValue: 0.25, overridden: false },
      { term: 'supportDelta', value: 0.5, shippedValue: 0.5, overridden: false },
      { term: 'tempo', value: 0.5, shippedValue: 0.5, overridden: false },
      { term: 'handScarcity', value: 0.25, shippedValue: 0.25, overridden: false },
    ]);
  });

  it('records every override in use in the reproduce command and the markdown header (AC6)', () => {
    const options = parseArgs([
      '--seeds',
      '2',
      '--denial-threshold',
      '6',
      '--player-weight',
      'denial=0.8',
      '--player-weight',
      'tempo=0.25',
    ]);
    const sweep = runHeadlessSweep(sweepSeeds(options.seeds, options.seedPrefix), {
      playerWeights: options.playerWeightOverrides,
      adversaryOptions: { denialThreshold: options.denialThreshold },
    });
    const report = buildReport(sweep, options, []);

    // The payload command and the markdown reproduce line carry every flag a
    // committed candidate row needs to regenerate identically.
    expect(report.generation.command).toContain('--denial-threshold 6');
    expect(report.generation.command).toContain('--player-weight denial=0.8');
    expect(report.generation.command).toContain('--player-weight tempo=0.25');
    const markdown = renderMarkdown(report);
    expect(markdown).toContain('--denial-threshold 6');
    expect(markdown).toContain('--player-weight denial=0.8');
    expect(markdown).toContain('--player-weight tempo=0.25');

    // A plain run's command and markdown mention none of the new flags, so the
    // pre-existing committed rows stay byte-identical (AC7).
    const plain = parseArgs(['--seeds', '2']);
    const plainReport = buildReport(
      runHeadlessSweep(sweepSeeds(plain.seeds, plain.seedPrefix)),
      plain,
      [],
    );
    expect(plainReport.generation.command).not.toContain('--denial-threshold');
    expect(plainReport.generation.command).not.toContain('--follow-up-certainty');
    expect(plainReport.generation.command).not.toContain('--player-weight');
    expect(renderMarkdown(plainReport)).not.toContain('--player-weight');
  });

  it('leaves an unflagged run’s pre-existing payload fields at their shipped values (AC7)', () => {
    const options = parseArgs(['--seeds', '2']);
    const report = buildReport(
      runHeadlessSweep(sweepSeeds(options.seeds, options.seedPrefix)),
      options,
      [],
    );
    // The new levers are recorded at their shipped constants, marked un-overridden...
    expect(report.weights.adversary.denialEnemyStackWeight).toBe(DENIAL_ENEMY_STACK_WEIGHT);
    expect(report.weights.adversary.denialNetThreshold).toBe(DENIAL_NET_THRESHOLD);
    expect(report.candidateVector.adversary.every((entry) => !entry.overridden)).toBe(true);
    expect(report.candidateVector.player.every((entry) => !entry.overridden)).toBe(true);
    // ...and every block that predates this child keeps its exact figures.
    expect(report.weights.player).toEqual(DEFAULT_STRATEGIC_PLAYER_WEIGHTS);
    expect(report.slotZeroContest).toEqual({
      weight: SLOT_ZERO_CONTEST_WEIGHT,
      shippedConstant: SLOT_ZERO_CONTEST_WEIGHT,
      overridden: false,
    });
    expect(report.player.deepStackThresholdOverridden).toBe(false);
  });
});

// ── Mechanic-scoped retune overrides (RISE-0MWXFK94X0035KEA child 2) ──
//
// The retune search needs to probe the authorised mechanic levers — VP rate and
// disposal policy — without editing a shipped constant or shipping a candidate
// rule. These tests pin the CLI contract, that a default run is byte-identical
// to before (no new metadata keys, no new command flags), and that an override
// reaches the rules resolver through the harness rather than stopping at the
// flag parser.

function overrideBoardCard(
  cardId: string,
  side: 'player' | 'adversary',
  slotIndex: number,
  strength: number,
  deathYear: number,
): BoardCard {
  return { cardId, side, slotIndex, stackIndex: 0, strength, deathYear };
}

function overrideBoard(cards: readonly BoardCard[]): LoopBoard {
  return { cards };
}

describe('mechanic-scoped retune overrides (RISE-0MWXFK94X0035KEA child 2)', () => {
  it('defaults to the shipped VP rate and the mechanic default disposal policy', () => {
    const options = parseArgs([]);
    expect(options.faceOffVpPerStrength).toBe(FACE_OFF_VP_PER_STRENGTH);
    expect(options.disposalPolicy).toBeNull();
  });

  it('parses the VP rate and every declared disposal policy', () => {
    expect(parseArgs(['--face-off-vp-per-strength', '2']).faceOffVpPerStrength).toBe(2);
    expect(parseArgs(['--face-off-vp-per-strength', '0']).faceOffVpPerStrength).toBe(0);
    for (const policy of ['winner-deck', 'winner-stays', 'both-discard'] as const) {
      expect(parseArgs(['--disposal-policy', policy]).disposalPolicy, policy).toBe(policy);
    }
  });

  it('rejects an invalid VP rate or disposal policy, naming the flag and the accepted values', () => {
    for (const raw of ['nope', '-1']) {
      expect(() => parseArgs(['--face-off-vp-per-strength', raw]), raw).toThrow(
        /--face-off-vp-per-strength expects a non-negative number/,
      );
    }
    expect(() => parseArgs(['--face-off-vp-per-strength'])).toThrow(
      /--face-off-vp-per-strength expects a non-negative number/,
    );
    expect(() => parseArgs(['--disposal-policy', 'winner-deck-and-more'])).toThrow(
      /--disposal-policy expects one of "winner-deck", "winner-stays" or "both-discard"/,
    );
    expect(() => parseArgs(['--disposal-policy'])).toThrow(
      /--disposal-policy expects one of "winner-deck", "winner-stays" or "both-discard"/,
    );
  });

  it('reaches the rules resolver through the harness: VP rate scales the award', () => {
    const board = overrideBoard([
      overrideBoardCard('p1', 'player', 1, 3, 1100),
      overrideBoardCard('a1', 'adversary', 1, 1, 1200),
    ]);
    const shipped = resolveImmediateFaceOffs(
      board,
      { side: 'player', slotIndex: 1 },
      { mechanic: 'instantFaceOff' },
    ).steps[0]!;
    const doubled = resolveImmediateFaceOffs(
      board,
      { side: 'player', slotIndex: 1 },
      { mechanic: 'instantFaceOff', faceOffVpPerStrength: 2 },
    ).steps[0]!;
    const zeroed = resolveImmediateFaceOffs(
      board,
      { side: 'player', slotIndex: 1 },
      { mechanic: 'instantFaceOff', faceOffVpPerStrength: 0 },
    ).steps[0]!;

    expect(shipped.playerVp).toBeGreaterThan(0);
    expect(doubled.playerVp).toBe(shipped.playerVp * 2);
    expect(zeroed.playerVp).toBe(0);
    // The exchange — and therefore the winner — is unchanged by the VP lever.
    expect(doubled.winner).toBe(shipped.winner);
  });

  it('reaches the rules resolver through the harness: disposal policy selects the destinations', () => {
    const board = overrideBoard([
      overrideBoardCard('p1', 'player', 1, 3, 1100),
      overrideBoardCard('a1', 'adversary', 1, 1, 1200),
    ]);
    const destinations = (policy: 'winner-deck' | 'winner-stays' | 'both-discard') =>
      resolveImmediateFaceOffs(
        board,
        { side: 'player', slotIndex: 1 },
        { mechanic: 'instantFaceOff', disposalPolicy: policy },
      ).steps[0]!.disposals;

    // The resolver records the contested members player-side first, then the
    // adversary's, so the destination order is stable.
    expect(destinations('winner-deck')).toEqual([
      { cardId: 'p1', side: 'player', destination: 'deck' },
      { cardId: 'a1', side: 'adversary', destination: 'discard' },
    ]);
    expect(destinations('both-discard')).toEqual([
      { cardId: 'p1', side: 'player', destination: 'discard' },
      { cardId: 'a1', side: 'adversary', destination: 'discard' },
    ]);
    // The shipped progressive policy disposes nothing.
    expect(destinations('winner-stays')).toEqual([]);
  });

  it('forwards the disposal override into a headless sweep (no winner can return)', () => {
    const seeds = sweepSeeds(3, 'rising-sweep');
    const shipped = runHeadlessSweep(seeds, { mechanic: 'instantFaceOff' });
    const bothDiscard = runHeadlessSweep(seeds, {
      mechanic: 'instantFaceOff',
      disposalPolicy: 'both-discard',
    });

    // The shipped `winner-deck` policy can return a winner from the deck bottom;
    // `both-discard` sends the winner to discard, so re-entry is impossible.
    expect(
      bothDiscard.summaries.every((summary) => summary.winnerReentries.length === 0),
    ).toBe(true);
    // The sweep is still a valid match set (the override changes the rule, not
    // whether the loop runs).
    expect(bothDiscard.summaries).toHaveLength(seeds.length);
    expect(bothDiscard.cadence.matches).toBe(seeds.length);
    expect(shipped.summaries).toHaveLength(seeds.length);
  });

  it('forwards the VP override into a headless sweep (a zero rate awards no face-off VP)', () => {
    const seeds = sweepSeeds(3, 'rising-sweep');
    const zeroed = runHeadlessSweep(seeds, {
      mechanic: 'instantFaceOff',
      faceOffVpPerStrength: 0,
    });
    for (const summary of zeroed.summaries) {
      expect(summary.playerVp).toBe(0);
      expect(summary.adversaryVp).toBe(0);
    }
  });

  it('records an override in the payload ruleset metadata and in the reproduce command', () => {
    const options = parseArgs([
      '--seeds',
      '2',
      '--face-off-vp-per-strength',
      '2',
      '--disposal-policy',
      'winner-stays',
    ]);
    const seeds = sweepSeeds(options.seeds, options.seedPrefix);
    const sweep = runHeadlessSweep(seeds, {
      faceOffVpPerStrength: options.faceOffVpPerStrength,
      disposalPolicy: options.disposalPolicy as 'winner-stays',
    });
    const report = buildReport(sweep, options, []);

    expect(report.generation.ruleset.faceOffVpPerStrength).toBe(2);
    expect(report.generation.ruleset.disposalPolicy).toBe('winner-stays');
    expect(report.generation.command).toContain('--face-off-vp-per-strength 2');
    expect(report.generation.command).toContain('--disposal-policy winner-stays');
    // No envelope constant is carried by this metadata; the retune lever is a
    // measurement input, not a shipped rule.
    expect(report.generation.ruleset.progressionMechanic).toBe(sweep.cadence.mechanic);
  });

  it('leaves a default run byte-identical: no new metadata keys or command flags', () => {
    const options = parseArgs(['--seeds', '2']);
    const sweep = runHeadlessSweep(sweepSeeds(options.seeds, options.seedPrefix));
    const report = buildReport(sweep, options, []);

    expect('faceOffVpPerStrength' in report.generation.ruleset).toBe(false);
    expect('disposalPolicy' in report.generation.ruleset).toBe(false);
    expect(report.generation.command).not.toContain('--face-off-vp-per-strength');
    expect(report.generation.command).not.toContain('--disposal-policy');
  });
});

// ── Final-chance survival/break reporting (RISE-0MXDQLJRM005PFF3) ──
//
// The final-chance rule (RISE-0MX1TBYQ4005NWI3) turns a completed wall into a
// near-win the opponent can answer with one final turn. The harness already
// records the per-match `finalChancesGranted` / `Broken` / `Survived`; these
// tests pin the batch-level fold and the report fields/rates on a small
// in-process sweep, so the committed survival/break figures cannot silently
// disappear from the report.

describe('final-chance survival and break reporting (RISE-0MXDQLJRM005PFF3)', () => {
  afterEach(() => {
    resetTimelineVictoryOverride();
  });

  it('folds the per-match final-chance counters into the sweep summary', () => {
    const options = parseArgs(['--seeds', '6']);
    const sweep = runHeadlessSweep(sweepSeeds(options.seeds, options.seedPrefix), {
      playerPolicy: 'strategic',
    });

    const granted = sweep.summaries.reduce((total, s) => total + s.finalChancesGranted, 0);
    const broken = sweep.summaries.reduce((total, s) => total + s.finalChancesBroken, 0);
    const survived = sweep.summaries.reduce((total, s) => total + s.finalChancesSurvived, 0);

    // The aggregate is the harness's own counters, never re-derived.
    expect(sweep.finalChances.granted).toBe(granted);
    expect(sweep.finalChances.broken).toBe(broken);
    expect(sweep.finalChances.survived).toBe(survived);
    // The armed arm grants chances under the shipped flag.
    expect(sweep.finalChances.granted).toBeGreaterThan(0);
    // Every granted chance is settled: answered (broken) or the wall survives.
    expect(sweep.finalChances.broken + sweep.finalChances.survived).toBe(granted);
    // Rates use broken/granted and survived/granted.
    expect(sweep.finalChances.breakRate).toBeCloseTo(broken / granted, 4);
    expect(sweep.finalChances.survivalRate).toBeCloseTo(survived / granted, 4);
    // The per-match distribution covers the whole batch, and the loop evidence
    // (max and more-than-one-grant matches) is folded from the same records.
    expect(
      sweep.finalChances.distribution.reduce((total, [, count]) => total + count, 0),
    ).toBe(sweep.matches);
    expect(sweep.finalChances.maxPerMatch).toBe(
      Math.max(...sweep.summaries.map((s) => s.finalChancesGranted)),
    );
    const multiGrant = sweep.summaries.filter((s) => s.finalChancesGranted > 1);
    expect(sweep.finalChances.multiGrantMatches).toBe(multiGrant.length);
    expect(sweep.finalChances.multiGrantSeeds).toEqual(multiGrant.map((s) => s.seed));
  });

  it('renders the granted/broken/survived counts, rates and loop evidence into the report and markdown', () => {
    const options = parseArgs(['--seeds', '6']);
    const sweep = runHeadlessSweep(sweepSeeds(options.seeds, options.seedPrefix), {
      playerPolicy: 'strategic',
    });
    const report = buildReport(sweep, options, []);

    // The payload's block is the sweep's own aggregate (rates included).
    expect(report.finalChances.granted).toBe(sweep.finalChances.granted);
    expect(report.finalChances.broken).toBe(sweep.finalChances.broken);
    expect(report.finalChances.survived).toBe(sweep.finalChances.survived);
    expect(report.finalChances.breakRate).toBe(sweep.finalChances.breakRate);
    expect(report.finalChances.survivalRate).toBe(sweep.finalChances.survivalRate);
    expect(report.finalChances.distribution).toEqual(sweep.finalChances.distribution);
    expect(report.finalChances.maxPerMatch).toBe(sweep.finalChances.maxPerMatch);
    expect(report.finalChances.multiGrantMatches).toBe(sweep.finalChances.multiGrantMatches);
    // The surviving-wall end is read from the cadence split, never the counters.
    expect(report.finalChances.survivingWallEnds).toBe(
      sweep.cadence.endReasons['timeline-control'],
    );
    // The armed arm reports the wall as on, and every match is rule-bounded.
    expect(report.finalChances.timelineVictory).toBe(true);
    expect(report.finalChances.ruleBounded).toBe(true);
    expect(report.finalChances.stalledEnds).toEqual({ maskedStall: 0, stuck: 0, turnCap: 0 });

    const markdown = renderMarkdown(report);
    expect(markdown).toContain('## Final chances');
    expect(markdown).toContain(
      `Final chances granted / broken / survived: **${report.finalChances.granted}** / **${report.finalChances.broken}** / **${report.finalChances.survived}**`,
    );
    expect(markdown).toContain(
      `Break rate (broken / granted): ${(report.finalChances.breakRate * 100).toFixed(1)}%`,
    );
    expect(markdown).toContain(
      `survival rate (survived / granted): ${(report.finalChances.survivalRate * 100).toFixed(1)}%`,
    );
    expect(markdown).toContain(
      `Most chances granted in one match: **${report.finalChances.maxPerMatch}**; matches with more than one grant: **${report.finalChances.multiGrantMatches}**`,
    );
    expect(markdown).toContain(
      `Ends on a surviving wall (\`timeline-control\`): **${report.finalChances.survivingWallEnds}**`,
    );
  });

  it('labels the wall-off arm as zero-by-construction instead of a 0% survival rate', () => {
    setTimelineVictoryOverride(false);
    const options = parseArgs(['--seeds', '4']);
    const sweep = runHeadlessSweep(sweepSeeds(options.seeds, options.seedPrefix), {
      playerPolicy: 'strategic',
    });

    // With the wall off there is no wall to complete, so zero grants is
    // structural — not a measured 0% survival rate.
    expect(sweep.finalChances.granted).toBe(0);
    const report = buildReport(sweep, options, []);
    expect(report.finalChances.timelineVictory).toBe(false);
    expect(report.finalChances.granted).toBe(0);
    expect(report.finalChances.survivingWallEnds).toBe(0);

    const markdown = renderMarkdown(report);
    expect(markdown).toContain('## Final chances');
    expect(markdown).toContain('this is the wall-free baseline');
    expect(markdown).toContain('zero final chances were granted by construction');
    expect(markdown).toContain('no break or survival rate exists');
  });
});

// ── Search cost and sweep wall-clock (RISE-0MWO54L3Z008CRAN) ──
//
// The before baseline is measured **before** the reply-aware search lands, so
// the instrument folds the search's cost from the harness's own per-match
// records (never a second timing pass), and stays well-formed — zeros, never
// `NaN`/`undefined` — while the policy still takes no searched decision.

/** Attach the harness's search-cost records to the first N matches of a sweep. */
function withSearchCost(
  sweep: HeadlessSweepSummary,
  records: ReadonlyArray<{
    readonly visitBudget: number;
    readonly decisions: number;
    readonly visits: readonly number[];
  }>,
): HeadlessSweepSummary {
  return {
    ...sweep,
    summaries: sweep.summaries.map((summary, index) => {
      const record = records[index];
      return record === undefined ? summary : { ...summary, searchCost: record };
    }),
  };
}

const TEST_MACHINE = {
  platform: 'linux',
  arch: 'x64',
  cpuModel: 'Test CPU',
  cpuCount: 8,
  nodeVersion: 'v20.0.0',
} as const;

describe('search cost and sweep wall-clock (RISE-0MWO54L3Z008CRAN)', () => {
  it('folds per-decision nodes, the budget cap and a mean/max summary from the harness records (AC1)', () => {
    const options = parseArgs(['--seeds', '2']);
    const sweep = withSearchCost(runHeadlessSweep(sweepSeeds(options.seeds, options.seedPrefix)), [
      { visitBudget: 512, decisions: 3, visits: [512, 10, 20] },
      { visitBudget: 512, decisions: 2, visits: [512, 512] },
    ]);

    const report = buildReport(sweep, options, []);

    expect(report.searchCost.configured).toBe(true);
    expect(report.searchCost.visitBudget).toBe(512);
    expect(report.searchCost.decisions).toBe(5);
    expect(report.searchCost.matchesWithSearch).toBe(2);
    // Three of the five decisions spent the whole cap; the fold is the
    // harness's own per-decision counts, never a re-timed estimate.
    expect(report.searchCost.nodesVisited).toEqual({
      total: 1566,
      mean: 313.2,
      max: 512,
      p50: 512,
      p90: 512,
      atBudget: 3,
    });
  });

  it('records the sweep wall-clock and the machine it ran on, as measured overhead (AC6)', () => {
    const options = parseArgs(['--seeds', '2']);
    const sweep = runHeadlessSweep(sweepSeeds(options.seeds, options.seedPrefix));
    const report = buildReport(sweep, options, [], [], null, {
      sweepMs: 1234.5,
      matches: 2,
      seeds: 2,
      machine: TEST_MACHINE,
    });

    expect(report.searchCost.wallClock.sweepMs).toBe(1234.5);
    expect(report.searchCost.wallClock.msPerMatch).toBe(617.25);
    expect(report.searchCost.wallClock.machine).toEqual(TEST_MACHINE);
    expect(report.searchCost.wallClock.seeds).toBe(2);

    const markdown = renderMarkdown(report);
    expect(markdown).toContain('## Search cost and sweep wall-clock');
    expect(markdown).toContain('1234.5 ms');
    expect(markdown).toContain('Test CPU');
    expect(markdown).toContain('2 seeds');
    expect(markdown).toContain('measured overhead, not a benchmark claim');
  });

  it('renders zeros, never NaN or undefined, while the policy takes no searched decision (AC5)', () => {
    const options = parseArgs(['--seeds', '2']);
    const report = buildReport(
      runHeadlessSweep(sweepSeeds(options.seeds, options.seedPrefix), {
        // The search is wired to record its cost (RISE-0MWO54MO6002FTJP AC4),
        // so pin the one-ply policy to exercise the no-search rendering path.
        adversaryOptions: { searched: false },
      }),
      options,
      [],
    );

    expect(report.searchCost.configured).toBe(false);
    expect(report.searchCost.visitBudget).toBeNull();
    expect(report.searchCost.decisions).toBe(0);
    expect(report.searchCost.matchesWithSearch).toBe(0);
    expect(report.searchCost.nodesVisited).toEqual({
      total: 0,
      mean: 0,
      max: 0,
      p50: 0,
      p90: 0,
      atBudget: 0,
    });
    expect(JSON.stringify(report.searchCost)).not.toMatch(/NaN|undefined/);

    const markdown = renderMarkdown(report);
    const heading = '## Search cost and sweep wall-clock';
    const start = markdown.indexOf(heading);
    expect(start, 'the Markdown twin must render the search-cost block').toBeGreaterThanOrEqual(0);
    const rest = markdown.slice(start + heading.length);
    const next = rest.indexOf('\n## ');
    const section = next === -1 ? rest : rest.slice(0, next);
    expect(section).toContain('Search configured | **no**');
    expect(section).not.toMatch(/NaN|undefined|Infinity/);
  });

  it('refuses a batch whose matches recorded two different per-decision budgets', () => {
    const options = parseArgs(['--seeds', '2']);
    const sweep = withSearchCost(runHeadlessSweep(sweepSeeds(options.seeds, options.seedPrefix)), [
      { visitBudget: 512, decisions: 1, visits: [512] },
      { visitBudget: 64, decisions: 1, visits: [64] },
    ]);

    expect(() => buildReport(sweep, options, [])).toThrow(/visit budget/);
  });
});
