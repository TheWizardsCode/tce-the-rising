/**
 * Committed weight sensitivity evidence
 * (RISE-0MW3N3N95008SJ0O; parent RISE-0MW3GUJUA000XKGB AC2/AC4).
 *
 * The parent ships the strategic player's scorer weights as **declared, not
 * tuned to produce hits**, and requires them to be sensitivity-swept. The
 * committed tables are the pair of generated reports under
 * `docs/balance/rising-sweep-250-strategic-player-sensitivity{,-instantFaceOff}/`.
 * This file pins the properties the item's ACs require of that evidence, so a
 * hand-edit or a stale regeneration fails here rather than in a decision record:
 *
 * - both `.md` and `.json` twins are committed for each in-scope mechanic;
 * - each report names a **clean** base commit (no `-dirty`) and the exact command
 *   that regenerated it (AC2);
 * - the report measured the mechanic its directory names, on the committed
 *   `rising-sweep-0` … `rising-sweep-249` batch, against the strategic player at
 *   the shipped deep-stack threshold (AC1);
 * - the declared default vector is identified in the payload and is the
 *   harness's shipped `DEFAULT_STRATEGIC_PLAYER_WEIGHTS` (AC2);
 * - the grid is the full declared one-at-a-time grid: every weight at every
 *   declared factor plus the default cell, each varying exactly one weight (AC1);
 * - every cell reports the harness's own stacking rate, mean stack depth and
 *   `contestStacks` / `deepContestPlacements`, and the payload's verdict is
 *   consistent with those cells (AC1/AC3);
 * - **no cell is selected**: the payload carries no "best"/"chosen" selector, the
 *   default cell is marked only as default, and the default weights are
 *   unchanged (AC4);
 * - a **named sub-batch** of seeds reproduces every cell's committed per-match
 *   figures in-process (AC2) — bounded rather than a full-grid parity check,
 *   because a seeded sweep's payload only reproduces while the adversary policy
 *   is frozen (RISE-0MW4XICXH006AEVS).
 *
 * The reports are generated artefacts — never edited by hand — so these
 * assertions read the committed JSON, the machine-readable source of truth. The
 * `.md` twin is checked for the same clean base commit, the same reproduce
 * command and the presence of every cell, because it is rendered from the same
 * payload.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  matchDigest,
  STRATEGIC_WEIGHT_NAMES,
  STRATEGIC_WEIGHT_SENSITIVITY_FACTORS,
  WEIGHT_SENSITIVITY_PARITY_FACTOR,
  weightSensitivityCells,
  type WeightSensitivityReport,
} from '../../scripts/rising-cadence-report';
import { DEEP_STACK_THRESHOLD } from '../../src/TheRisingAdversary';
import type { ProgressionMechanic } from '../../src/TheRisingProgression';
import {
  DEFAULT_STRATEGIC_PLAYER_WEIGHTS,
  runHeadlessMatch,
  type StrategicPlayerWeights,
} from './risingMatchHarness';
import { pinLegacySlotZeroShift } from './slot0ShiftConditioning';

// The committed payloads were measured under the legacy slot-0 shift (the flag
// did not exist when they were regenerated), so the in-process reproductions
// run behind the flag override (RISE-0MWJ8K6TZ006UY94 AC3).
pinLegacySlotZeroShift();

interface EvidenceCase {
  readonly mechanic: ProgressionMechanic;
  readonly dir: string;
  /** The committed cadence baseline measured on the same batch and policy. */
  readonly baselineDir: string;
}

const EVIDENCE: readonly EvidenceCase[] = [
  {
    mechanic: 'progressiveFaceOff',
    dir: 'rising-sweep-250-strategic-player-sensitivity',
    baselineDir: 'rising-sweep-250-strategic-player',
  },
  {
    mechanic: 'instantFaceOff',
    dir: 'rising-sweep-250-strategic-player-sensitivity-instantFaceOff',
    baselineDir: 'rising-sweep-250-strategic-player-instantFaceOff',
  },
];

const BALANCE_DIR = fileURLToPath(new URL('../../docs/balance/', import.meta.url));

function readEvidence(relative: string): string {
  return readFileSync(`${BALANCE_DIR}${relative}`, 'utf8');
}

function readReport(dir: string): WeightSensitivityReport {
  return JSON.parse(readEvidence(`${dir}/weight-sensitivity.json`)) as WeightSensitivityReport;
}

describe('committed weight sensitivity evidence (RISE-0MW3N3N95008SJ0O)', () => {
  for (const { mechanic, dir, baselineDir } of EVIDENCE) {
    describe(`${mechanic} (${dir})`, () => {
      it('commits both the .md and .json twins', () => {
        expect(readEvidence(`${dir}/weight-sensitivity.json`).length).toBeGreaterThan(0);
        expect(readEvidence(`${dir}/weight-sensitivity.md`).length).toBeGreaterThan(0);
      });

      it('names a clean base commit and the reproduce command in both twins', () => {
        const report = readReport(dir);
        expect(report.baseCommit).not.toMatch(/-dirty$/);
        expect(report.generation.script).toBe('scripts/rising-cadence-report.ts');
        expect(report.generation.command).toContain('scripts/rising-cadence-report.ts');
        expect(report.generation.command).toContain('--weight-sensitivity');
        expect(report.generation.command).toContain('--player-policy strategic');
        expect(report.generation.command).toContain('--seeds 250');
        expect(report.generation.command).toContain(`--write docs/balance/${dir}`);
        // The rendered Markdown must cite the same clean base commit and command.
        const markdown = readEvidence(`${dir}/weight-sensitivity.md`);
        expect(markdown).toContain(`from base commit \`${report.baseCommit}\``);
        expect(markdown).not.toMatch(/from base commit `[0-9a-f]+-dirty`/);
        expect(markdown).toContain(`\`${report.generation.command}\``);
      });

      it('measured the mechanic the directory names, on the committed batch, against the strategic player', () => {
        const report = readReport(dir);
        expect(report.mode).toBe('weight-sensitivity');
        expect(report.mechanic).toBe(mechanic);
        expect(report.seeds).toBe(250);
        expect(report.seedPrefix).toBe('rising-sweep');
        expect(report.playerPolicy).toBe('strategic');
        expect(report.deepStackThreshold).toBe(DEEP_STACK_THRESHOLD);
        expect(report.generation.ruleset.progressionMechanic).toBe(mechanic);
        expect(report.generation.command).toContain(
          `VITE_RISING_PROGRESSION_MECHANIC=${mechanic}`,
        );
      });

      it('identifies the declared default vector and the full declared grid (AC1/AC2)', () => {
        const report = readReport(dir);
        expect(report.defaults).toEqual(DEFAULT_STRATEGIC_PLAYER_WEIGHTS);
        expect(report.grid.weights).toEqual([...STRATEGIC_WEIGHT_NAMES]);
        expect(report.grid.factors).toEqual([...STRATEGIC_WEIGHT_SENSITIVITY_FACTORS]);
        const declared = weightSensitivityCells();
        expect(report.grid.cells).toBe(declared.length);
        expect(report.rows.map((row) => row.cell)).toEqual(declared.map((cell) => cell.id));
        // Every cell re-runs the same batch, at the shipped threshold.
        for (const row of report.rows) {
          expect(row.seeds, row.cell).toBe(250);
          expect(row.stacking.deepStackThreshold, row.cell).toBe(DEEP_STACK_THRESHOLD);
          expect(row.stacking.stackingRate, row.cell).toBeGreaterThanOrEqual(0);
          expect(row.stacking.meanStackDepth, row.cell).toBeGreaterThanOrEqual(0);
          expect(row.stacking.deepContestPlacements, row.cell).toBeLessThanOrEqual(
            row.stacking.contestStacks,
          );
        }
        // The default cell is the first row, carries the shipped vector, and is
        // the only row marked as the default.
        const defaultRow = report.rows[0]!;
        expect(defaultRow.cell).toBe('default');
        expect(defaultRow.isDefault).toBe(true);
        expect(defaultRow.weights).toEqual(DEFAULT_STRATEGIC_PLAYER_WEIGHTS);
        expect(report.rows.filter((row) => row.isDefault)).toHaveLength(1);
        // Every non-default row varies exactly the one weight it names.
        for (const row of report.rows.slice(1)) {
          expect(row.isDefault, row.cell).toBe(false);
          expect(row.weight, row.cell).not.toBeNull();
          const changed = STRATEGIC_WEIGHT_NAMES.filter(
            (weight) => row.weights[weight] !== DEFAULT_STRATEGIC_PLAYER_WEIGHTS[weight],
          );
          expect(changed, row.cell).toEqual([row.weight]);
        }
      });

      it('states a weight-robustness verdict consistent with every cell (AC3)', () => {
        const report = readReport(dir);
        const verdict = report.verdict;
        const defaultRow = report.rows[0]!;
        expect(verdict.cellsWithoutStacking).toEqual(
          report.rows.filter((row) => row.stacking.stackingRate <= 0).map((row) => row.cell),
        );
        expect(verdict.cellsWithoutTriggerHits).toEqual(
          report.rows
            .filter((row) => row.stacking.deepContestPlacements <= 0)
            .map((row) => row.cell),
        );
        expect(verdict.existenceInEveryCell).toBe(
          verdict.cellsWithoutStacking.length === 0 &&
            verdict.cellsWithoutTriggerHits.length === 0,
        );
        // The parity band is declared and applied to both halves of the finding.
        expect(verdict.parityFactor).toBe(WEIGHT_SENSITIVITY_PARITY_FACTOR);
        const parityRate =
          defaultRow.stacking.stackingRate * WEIGHT_SENSITIVITY_PARITY_FACTOR;
        const parityHits =
          defaultRow.stacking.deepContestPlacements * WEIGHT_SENSITIVITY_PARITY_FACTOR;
        expect(verdict.cellsBelowParity).toEqual(
          report.rows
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
        // The statement names the finding's status and the mechanic it describes.
        expect(verdict.statement).toContain(mechanic);
        expect(verdict.statement).toContain(
          verdict.robust ? 'weight-robust' : 'materially weight-dependent',
        );
        // The default cell's figures are named in the statement, so the reader can
        // see where the shipped vector sits inside the grid.
        expect(verdict.statement).toContain(
          `${((verdict.stackingRate.default * 100)).toFixed(1)}%`,
        );
        // The Markdown twin carries the verdict and the parity band verbatim.
        const markdown = readEvidence(`${dir}/weight-sensitivity.md`);
        expect(markdown).toContain(verdict.statement);
        expect(markdown).toContain('Declared parity band');
        for (const cell of verdict.cellsBelowParity) {
          expect(markdown).toContain(cell);
        }
      });

      it('pins the default cell to the committed cadence baseline (same batch, policy, threshold)', () => {
        // The sensitivity grid's default cell is the same measurement as the
        // committed cadence headline: same 250 seeds, same strategic policy, same
        // shipped deep-stack threshold. Equality here means the sweep's grid
        // cannot drift from the baseline it sweeps around.
        const report = readReport(dir);
        const baseline = JSON.parse(
          readEvidence(`${baselineDir}/confirmed-clock-cadence.json`),
        ) as { readonly player: { readonly stacking: unknown } };
        expect(report.rows[0]!.stacking).toEqual(baseline.player.stacking);
      });

      it('reports the grid whole and selects no cell (AC4)', () => {
        const report = readReport(dir);
        const serialized = JSON.stringify(report);
        // No selector vocabulary anywhere in the payload.
        expect(serialized).not.toMatch(/"chosen"/);
        expect(serialized).not.toMatch(/"best"/);
        expect(serialized).not.toMatch(/"selected"/);
        // The whole declared grid is present, not a subset of the best cells.
        expect(report.rows).toHaveLength(weightSensitivityCells().length);
        // No default weight is changed by the sweep.
        expect(report.defaults).toEqual(DEFAULT_STRATEGIC_PLAYER_WEIGHTS);
        // The Markdown says so explicitly and renders every cell.
        const markdown = readEvidence(`${dir}/weight-sensitivity.md`);
        expect(markdown).toContain('No weight is selected from this table');
        for (const row of report.rows) {
          expect(markdown, row.cell).toContain(`| ${row.cell}`);
        }
      });

      it('reproduces every cell on the named sub-batch (AC2)', () => {
        const report = readReport(dir);
        expect(report.reproduction.seeds.length).toBeGreaterThan(0);
        expect(report.reproduction.cells.map((cell) => cell.cell)).toEqual(
          report.rows.map((row) => row.cell),
        );
        const rowsByCell = new Map(report.rows.map((row) => [row.cell, row]));
        for (const reproduction of report.reproduction.cells) {
          const row = rowsByCell.get(reproduction.cell);
          expect(row, reproduction.cell).toBeDefined();
          for (const committed of reproduction.matches) {
            const summary = runHeadlessMatch(committed.seed, {
              mechanic,
              playerPolicy: 'strategic',
              playerWeights: row?.weights as StrategicPlayerWeights,
              // The committed grid predates retire parity in the harness
              // (RISE-0MWKLL5IN007W3M1): reproduce its historical figures with
              // the rung pinned off, exactly as it was measured.
              retire: false,
              adversaryOptions: {
                deepStackThreshold: report.deepStackThreshold,
                slotZeroContestWeight: report.slotZeroContestWeight,
              },
            });
            expect(
              matchDigest(summary),
              `${mechanic} ${reproduction.cell} seed ${committed.seed}`,
            ).toEqual(committed);
          }
        }
      });
    });
  }

  it('commits a sensitivity table for both shipped mechanics', () => {
    const mechanics = EVIDENCE.map(({ dir }) => readReport(dir).mechanic);
    expect(mechanics.sort()).toEqual(['instantFaceOff', 'progressiveFaceOff']);
  });
});
