/**
 * Strategic-player weight sensitivity sweep
 * (RISE-0MW3N3N95008SJ0O, parent RISE-0MW3GUJUA000XKGB AC2).
 *
 * The parent item ships the strategic player's scorer weights as **declared, not
 * tuned to produce hits** and requires them to be sensitivity-swept. This spec
 * pins the sweep's contract rather than a particular verdict:
 *
 * - the grid is a **declaration**: the shipped default vector plus each weight at
 *   each declared factor, varied one weight at a time, and the default cell is
 *   identified in the payload (AC2);
 * - every cell reports the harness's own stacking rate, mean stack depth and
 *   `contestStacks` / `deepContestPlacements` per cell (AC1);
 * - the verdict is computed over the **whole** grid — no cell is selected and no
 *   default changes (AC4);
 * - every cell's committed figures reproduce in-process from the named
 *   reproduction sub-batch (AC2).
 *
 * The runs here are deliberately tiny (two seeds): the assertions are about the
 * contract, and the committed 250-seed evidence is checked by
 * `rising-weight-sensitivity-evidence.test.ts`.
 */
import { describe, expect, it } from 'vitest';

import {
  buildWeightSensitivityReport,
  matchDigest,
  parseArgs,
  renderWeightSensitivityMarkdown,
  runWeightSensitivity,
  STRATEGIC_WEIGHT_NAMES,
  STRATEGIC_WEIGHT_SENSITIVITY_FACTORS,
  WEIGHT_SENSITIVITY_PARITY_FACTOR,
  weightSensitivityCells,
  weightSensitivityReproduceCommand,
  type WeightSensitivityReport,
} from '../../scripts/rising-cadence-report';
import { DEEP_STACK_THRESHOLD } from '../../src/TheRisingAdversary';
import {
  DEFAULT_STRATEGIC_PLAYER_WEIGHTS,
  runHeadlessMatch,
  runHeadlessSweep,
  sweepSeeds,
  type HeadlessSweepSummary,
} from './risingMatchHarness';

/** The options a sensitivity run parses from a minimal invocation. */
function sensitivityOptions(seeds = 2) {
  return parseArgs(['--seeds', String(seeds), '--weight-sensitivity']);
}

/** The default cell's variant name, kept in step with the grid declaration. */
const DEFAULT_CELL = 'default';

describe('weight sensitivity grid declaration (RISE-0MW3N3N95008SJ0O AC1/AC2)', () => {
  it('is the shipped default vector plus each weight at each declared factor', () => {
    const cells = weightSensitivityCells();
    expect(STRATEGIC_WEIGHT_NAMES).toHaveLength(8);
    expect(STRATEGIC_WEIGHT_SENSITIVITY_FACTORS).toEqual([0.5, 2]);
    expect(cells).toHaveLength(1 + 8 * STRATEGIC_WEIGHT_SENSITIVITY_FACTORS.length);

    // The first cell is the declared default vector, unmodified.
    const first = cells[0]!;
    expect(first.id).toBe(DEFAULT_CELL);
    expect(first.isDefault).toBe(true);
    expect(first.weight).toBeNull();
    expect(first.factor).toBe(1);
    expect(first.weights).toEqual(DEFAULT_STRATEGIC_PLAYER_WEIGHTS);

    // Every other cell varies exactly one weight by one declared factor.
    for (const cell of cells.slice(1)) {
      expect(cell.isDefault, cell.id).toBe(false);
      expect(cell.weight, cell.id).not.toBeNull();
      expect(STRATEGIC_WEIGHT_SENSITIVITY_FACTORS).toContain(cell.factor);
      const changed = STRATEGIC_WEIGHT_NAMES.filter(
        (weight) => cell.weights[weight] !== DEFAULT_STRATEGIC_PLAYER_WEIGHTS[weight],
      );
      expect(changed, cell.id).toEqual([cell.weight]);
      expect(cell.weights[cell.weight!], cell.id).toBeCloseTo(
        DEFAULT_STRATEGIC_PLAYER_WEIGHTS[cell.weight!] * cell.factor,
        10,
      );
    }
  });

  it('names every cell uniquely, in a stable declared order', () => {
    const cells = weightSensitivityCells();
    expect(new Set(cells.map((cell) => cell.id)).size).toBe(cells.length);
    expect(cells.slice(1).map((cell) => cell.id)).toEqual(
      STRATEGIC_WEIGHT_NAMES.flatMap((weight) =>
        STRATEGIC_WEIGHT_SENSITIVITY_FACTORS.map((factor) => `${weight}x${factor}`),
      ),
    );
  });
});

describe('weight sensitivity payload (RISE-0MW3N3N95008SJ0O AC1/AC2/AC4)', () => {
  const options = sensitivityOptions(2);
  const report: WeightSensitivityReport = runWeightSensitivity(options);

  it('identifies the default vector and the declared grid', () => {
    expect(report.mode).toBe('weight-sensitivity');
    expect(report.mechanic).toBe('progressiveFaceOff');
    expect(report.seeds).toBe(2);
    expect(report.playerPolicy).toBe('strategic');
    expect(report.deepStackThreshold).toBe(DEEP_STACK_THRESHOLD);
    // AC2 — the default vector the headline batch used is identified, and it is
    // the harness's shipped vector, not a copy that could drift.
    expect(report.defaults).toEqual(DEFAULT_STRATEGIC_PLAYER_WEIGHTS);
    expect(report.grid).toEqual({
      declaredIn: 'scripts/rising-cadence-report.ts',
      weights: [...STRATEGIC_WEIGHT_NAMES],
      factors: [...STRATEGIC_WEIGHT_SENSITIVITY_FACTORS],
      cells: 17,
    });
    expect(report.generation.script).toBe('scripts/rising-cadence-report.ts');
    expect(report.generation.ruleset.progressionMechanic).toBe('progressiveFaceOff');
  });

  it('reports the harness stacking aggregate for every cell, per mechanic (AC1)', () => {
    expect(report.rows).toHaveLength(weightSensitivityCells().length);
    expect(report.rows.map((row) => row.cell)).toEqual(
      weightSensitivityCells().map((cell) => cell.id),
    );
    const defaultRow = report.rows[0]!;
    expect(defaultRow.isDefault).toBe(true);
    expect(defaultRow.cell).toBe(DEFAULT_CELL);
    expect(defaultRow.weights).toEqual(DEFAULT_STRATEGIC_PLAYER_WEIGHTS);
    expect(defaultRow.seeds).toBe(2);

    for (const row of report.rows) {
      // Every cell's figures are present and are the harness's own aggregate
      // fields (never a re-derivation).
      expect(row.stacking.deepStackThreshold, row.cell).toBe(DEEP_STACK_THRESHOLD);
      expect(row.stacking.stackingRate, row.cell).toBeGreaterThanOrEqual(0);
      expect(row.stacking.meanStackDepth, row.cell).toBeGreaterThanOrEqual(0);
      expect(row.stacking.contestStacks, row.cell).toBeGreaterThanOrEqual(0);
      expect(row.stacking.deepContestPlacements, row.cell).toBeGreaterThanOrEqual(0);
      expect(row.stacking.deepContestPlacements, row.cell).toBeLessThanOrEqual(
        row.stacking.contestStacks,
      );
      expect(row.outcomes.winRate, row.cell).toBeGreaterThanOrEqual(0);
    }
  });

  it('computes the verdict over the whole grid and selects no cell (AC3/AC4)', () => {
    const verdict = report.verdict;
    const rows = report.rows;
    const defaultRow = rows[0]!;
    expect(verdict.cellsWithoutStacking).toEqual(
      rows.filter((row) => row.stacking.stackingRate <= 0).map((row) => row.cell),
    );
    expect(verdict.cellsWithoutTriggerHits).toEqual(
      rows.filter((row) => row.stacking.deepContestPlacements <= 0).map((row) => row.cell),
    );
    expect(verdict.existenceInEveryCell).toBe(
      verdict.cellsWithoutStacking.length === 0 && verdict.cellsWithoutTriggerHits.length === 0,
    );
    // The parity band is declared and applied to both halves of the finding.
    expect(verdict.parityFactor).toBe(WEIGHT_SENSITIVITY_PARITY_FACTOR);
    const parityRate = defaultRow.stacking.stackingRate * verdict.parityFactor;
    const parityHits =
      defaultRow.stacking.deepContestPlacements * verdict.parityFactor;
    expect(verdict.cellsBelowParity).toEqual(
      rows
        .filter(
          (row) =>
            row.stacking.stackingRate < parityRate ||
            row.stacking.deepContestPlacements < parityHits,
        )
        .map((row) => row.cell),
    );
    expect(verdict.robust).toBe(
      verdict.existenceInEveryCell && verdict.cellsBelowParity.length === 0,
    );
    expect(verdict.statement).toContain(report.mechanic);
    expect(verdict.statement).toContain(
      verdict.robust ? 'weight-robust' : 'materially weight-dependent',
    );

    // AC4 — the payload reports the grid whole: there is no "best"/"chosen"
    // selector anywhere in it, and the default cell is marked only as default.
    const serialized = JSON.stringify(report);
    expect(serialized).not.toMatch(/"chosen"/);
    expect(serialized).not.toMatch(/"best"/);
    expect(report.rows.filter((row) => row.isDefault)).toHaveLength(1);
    expect(report.rows.filter((row) => row.isDefault)[0]!.cell).toBe(DEFAULT_CELL);
    // No default weight changed by the sweep.
    expect(report.defaults).toEqual(DEFAULT_STRATEGIC_PLAYER_WEIGHTS);
  });

  it('records the exact command that regenerates the table (AC2)', () => {
    const command = weightSensitivityReproduceCommand(options, report.mechanic);
    expect(report.generation.command).toBe(command);
    expect(command).toContain('--weight-sensitivity');
    expect(command).toContain('--player-policy strategic');
    expect(command).toContain('--seeds 2');
    expect(command).toContain('VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff');
  });

  it('reproduces every committed cell on the named sub-batch (AC2)', () => {
    const seeds = sweepSeeds(report.seeds, report.seedPrefix);
    expect(report.reproduction.seeds).toEqual(seeds.slice(0, 2));
    expect(report.reproduction.cells.map((cell) => cell.cell)).toEqual(
      report.rows.map((row) => row.cell),
    );
    for (const [index, reproduction] of report.reproduction.cells.entries()) {
      const row = report.rows[index]!;
      expect(reproduction.cell).toBe(row.cell);
      for (const committed of reproduction.matches) {
        const summary = runHeadlessMatch(committed.seed, {
          playerPolicy: 'strategic',
          playerWeights: row.weights,
          adversaryOptions: { deepStackThreshold: report.deepStackThreshold },
        });
        expect(matchDigest(summary), `${row.cell} seed ${committed.seed}`).toEqual(committed);
      }
    }
  });

  it('renders the whole grid, the default vector and the verdict in Markdown', () => {
    const markdown = renderWeightSensitivityMarkdown(report);
    expect(markdown).toContain('# Strategic-player weight sensitivity sweep');
    expect(markdown).toContain(`from base commit \`${report.baseCommit}\``);
    expect(markdown).toContain('Declared default weight vector');
    for (const weight of STRATEGIC_WEIGHT_NAMES) {
      expect(markdown).toContain(`\`${weight}\``);
    }
    // Every cell is rendered, not just the strongest one.
    for (const row of report.rows) {
      expect(markdown).toContain(row.cell);
    }
    expect(markdown).toContain('Weight robustness of the stacking/trigger finding');
    expect(markdown).toContain(report.verdict.statement);
    expect(markdown).toContain('No weight is selected from this table');
    expect(markdown).toContain(`\`${report.generation.command}\``);
    expect(markdown).toContain('Stacking rate');
    expect(markdown).toContain('Deep-contest placements');
  });
});

describe('weight sensitivity mode guards (RISE-0MW3N3N95008SJ0O)', () => {
  it('is off by default and parsed by its own flag', () => {
    expect(parseArgs([]).weightSensitivity).toBe(false);
    expect(parseArgs(['--weight-sensitivity']).weightSensitivity).toBe(true);
  });

  it('refuses a policy the weights do not belong to', () => {
    for (const policy of ['legacy-single', 'stack-max'] as const) {
      expect(() =>
        runWeightSensitivity(parseArgs(['--seeds', '1', '--player-policy', policy, '--weight-sensitivity'])),
      ).toThrow(/cannot run with --player-policy/);
    }
  });

  it('refuses flags whose readings would not apply to the grid', () => {
    expect(() =>
      runWeightSensitivity(parseArgs(['--seeds', '1', '--compare', '--weight-sensitivity'])),
    ).toThrow(/exclusive with --compare/);
    expect(() =>
      runWeightSensitivity(
        parseArgs(['--seeds', '1', '--trigger-companion', '--weight-sensitivity']),
      ),
    ).toThrow(/exclusive with --compare/);
    expect(() =>
      runWeightSensitivity(
        parseArgs(['--seeds', '1', '--slot-zero-weights', '1,2', '--weight-sensitivity']),
      ),
    ).toThrow(/exclusive with --slot-zero-weights/);
  });
});

describe('weight sensitivity verdict mathematics (RISE-0MW3N3N95008SJ0O AC3)', () => {
  // One real one-seed sweep provides a well-formed summary; the synthetic
  // figures replace only the stacking aggregate the verdict reads.
  const baseSweep = runHeadlessSweep(sweepSeeds(1));

  /** A tiny measured grid with caller-chosen stacking/trigger figures. */
  function syntheticReport(
    figures: ReadonlyArray<{ stackingRate: number; deepContestPlacements: number }>,
  ): WeightSensitivityReport {
    const cells = weightSensitivityCells().slice(0, figures.length);
    const options = sensitivityOptions(1);
    const results = cells.map((cell, index) => {
      const rate = figures[index]!.stackingRate;
      const hits = figures[index]!.deepContestPlacements;
      const sweep: HeadlessSweepSummary = {
        ...baseSweep,
        matches: 1,
        stacking: {
          playerPlays: 10,
          multiCardPlays: Math.round(rate * 10),
          stackingRate: rate,
          meanStackDepth: 1,
          maxStackDepth: 2,
          contestStacks: hits,
          deepContestPlacements: hits,
          deepStackThreshold: DEEP_STACK_THRESHOLD,
        },
      };
      return { cell, sweep };
    });
    return buildWeightSensitivityReport('progressiveFaceOff', results, options);
  }

  it('calls the finding weight-robust only when every cell stacks, fires and stays in band', () => {
    const robust = syntheticReport([
      { stackingRate: 0.2, deepContestPlacements: 3 },
      { stackingRate: 0.15, deepContestPlacements: 2 },
    ]);
    expect(robust.verdict.existenceInEveryCell).toBe(true);
    expect(robust.verdict.cellsBelowParity).toEqual([]);
    expect(robust.verdict.robust).toBe(true);
    expect(robust.verdict.statement).toMatch(/weight-robust under progressiveFaceOff/);
  });

  it('reports a finding that exists everywhere but is magnitude-sensitive as weight-dependent', () => {
    const dependent = syntheticReport([
      { stackingRate: 0.2, deepContestPlacements: 100 },
      { stackingRate: 0.05, deepContestPlacements: 10 },
    ]);
    expect(dependent.verdict.existenceInEveryCell).toBe(true);
    expect(dependent.verdict.cellsBelowParity).toEqual(['vpSwingx0.5']);
    expect(dependent.verdict.cellsWithoutStacking).toEqual([]);
    expect(dependent.verdict.cellsWithoutTriggerHits).toEqual([]);
    expect(dependent.verdict.robust).toBe(false);
    const statement = dependent.verdict.statement;
    expect(statement).toMatch(/exists in every/);
    expect(statement).toMatch(/materially weight-dependent/);
    expect(statement).toContain('vpSwingx0.5');
  });

  it('names the cells that break a finding which does not exist everywhere', () => {
    const dependent = syntheticReport([
      { stackingRate: 0.2, deepContestPlacements: 3 },
      { stackingRate: 0, deepContestPlacements: 0 },
    ]);
    expect(dependent.verdict.existenceInEveryCell).toBe(false);
    expect(dependent.verdict.robust).toBe(false);
    expect(dependent.verdict.cellsWithoutStacking).toEqual(['vpSwingx0.5']);
    expect(dependent.verdict.cellsWithoutTriggerHits).toEqual(['vpSwingx0.5']);
    const statement = dependent.verdict.statement;
    expect(statement).toMatch(/materially weight-dependent under progressiveFaceOff/);
    expect(statement).toContain('vpSwingx0.5');
  });

  it('reports each metric as a min/max range with the default cell beside it', () => {
    const report = syntheticReport([
      { stackingRate: 0.2, deepContestPlacements: 3 },
      { stackingRate: 0.4, deepContestPlacements: 7 },
    ]);
    expect(report.verdict.stackingRate).toEqual({ min: 0.2, max: 0.4, default: 0.2 });
    expect(report.verdict.deepContestPlacements).toEqual({ min: 3, max: 7, default: 3 });
  });
});

describe('a real sweep keeps the declared defaults untouched (RISE-0MW3N3N95008SJ0O AC4)', () => {
  it('measures one weight at a time without mutating the declared vector', () => {
    const before = { ...DEFAULT_STRATEGIC_PLAYER_WEIGHTS };
    const seeds = sweepSeeds(1);
    const cell = weightSensitivityCells().find((candidate) => candidate.id === 'tempox2')!;
    const sweep = runHeadlessSweep(seeds, { playerWeights: cell.weights });
    expect(sweep.matches).toBe(1);
    // The declared defaults are read-only and unchanged by a measured cell.
    expect(DEFAULT_STRATEGIC_PLAYER_WEIGHTS).toEqual(before);
    expect(cell.weights.tempo).toBe(DEFAULT_STRATEGIC_PLAYER_WEIGHTS.tempo * 2);
    // The cell's override is the single weight it names.
    expect({ ...cell.weights, tempo: DEFAULT_STRATEGIC_PLAYER_WEIGHTS.tempo }).toEqual(before);
  });
});
