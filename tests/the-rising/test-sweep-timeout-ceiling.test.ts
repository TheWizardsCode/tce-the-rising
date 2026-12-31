/**
 * Sweep-test budget rule (RISE-0MXHND0V5004I7CN).
 *
 * A per-test sweep override must never sit **below** the unit project's
 * `testTimeout` (currently 2,400,000 ms in `vite.config.ts`). A lower override
 * silently replaces the ceiling with a smaller budget, so a contended host
 * aborts a green sweep on a timeout artifact — the defect that timed the legacy
 * constructive sweep at 2,214,187 ms against a stale 1,500,000 ms budget.
 *
 * This spec reads the files as text (no vitest execution): it locates the unit
 * project's ceiling in `vite.config.ts` and every per-test timeout passed to
 * `it`/`test` in `tests/the-rising/*.test.ts`, then fails on any undercutting
 * value. Both observed shapes are covered: a numeric literal and a named
 * constant holding a numeric literal in the same file.
 *
 * It additionally pins the committed-batch sweep budget (RISE-0MXIX7D8K002QF65):
 *
 * - the two specs that re-drive the committed 250-seed batch carry an explicit
 *   per-test budget (`SWEEP_BUDGET_MS`) at or above the measured single-batch
 *   cost with headroom, never an implicit inheritance that a bundling mistake
 *   can exhaust;
 * - the legacy spec runs **one** whole-batch test per mechanic. It used to pay
 *   two 250-seed batches inside a single test (measured 1720.8 s against the
 *   2400 s ceiling), so that test bust the ceiling first under host
 *   contention; one batch per test restores the headroom the cadence spec has.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '../..');
const TESTS_DIR = path.join(REPO_ROOT, 'tests', 'the-rising');

type TimeoutOverride = { file: string; line: number; ms: number; how: string };

function read(file: string): string {
  return fs.readFileSync(file, 'utf8');
}

/** Numeric literal text (`1_500_000`) as a number. */
function numeric(text: string): number {
  return Number(text.replace(/_/g, ''));
}

/** The unit project's `testTimeout`, read from the config that enforces it. */
function unitTestTimeout(): number {
  const text = read(path.join(REPO_ROOT, 'vite.config.ts'));
  const marker = "name: 'unit'";
  const idx = text.indexOf(marker);
  if (idx < 0) {
    throw new Error("vite.config.ts must declare a project named 'unit'");
  }
  const match = text.slice(idx).match(/testTimeout:\s*([0-9][0-9_]*)/);
  if (!match) {
    throw new Error("the 'unit' project must set testTimeout");
  }
  return numeric(match[1]);
}

/** Every per-test timeout override declared in one spec file. */
function perTestOverrides(file: string): TimeoutOverride[] {
  const text = read(file);
  const constants = new Map<string, number>();
  for (const m of text.matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*([0-9][0-9_]*)\s*;/g)) {
    constants.set(m[1], numeric(m[2]));
  }
  const overrides: TimeoutOverride[] = [];
  text.split('\n').forEach((line, index) => {
    const literal = line.match(/\}\s*,\s*([0-9][0-9_]*)\s*\)\s*;/);
    if (literal) {
      overrides.push({
        file,
        line: index + 1,
        ms: numeric(literal[1]),
        how: 'numeric literal',
      });
      return;
    }
    const named = line.match(/\}\s*,\s*([A-Za-z_$][\w$]*)\s*\)\s*;/);
    if (named && constants.has(named[1])) {
      overrides.push({
        file,
        line: index + 1,
        ms: constants.get(named[1])!,
        how: named[1],
      });
    }
  });
  return overrides;
}

const SPEC_FILES = fs
  .readdirSync(TESTS_DIR)
  .filter((name) => name.endsWith('.test.ts'))
  .map((name) => path.join(TESTS_DIR, name))
  .sort();

const UNIT_CEILING = unitTestTimeout();

/**
 * The two specs whose committed-batch re-drive is measured as genuinely slow:
 * `TheRisingLegacyPlayer` (two 250-seed batches, one per mechanic) and
 * `TheRisingCadenceBands` (one 250-seed batch). Both carry an explicit budget
 * (RISE-0MXIX7D8K002QF65).
 */
const COMMITTED_BATCH_SPECS = [
  'TheRisingLegacyPlayer.test.ts',
  'TheRisingCadenceBands.test.ts',
];

/**
 * The measured single-batch cost the explicit budget must cover.
 *
 * Isolated measurements through the test skill on a contended host
 * (RISE-0MXIX7D8K002QF65, 2026-12-11): 744.5 s for the cadence batch, ~860 s
 * per legacy batch. The suite command cap is 9000 s
 * (`.pi/test-config.json`, raised from 5400 s by RISE-0MX0HVOMS0079JFA so the
 * browser stage fits on a contended host), so a per-test budget can never
 * usefully exceed that; 3,600,000 ms sits at ~4.2x the measured batch and well
 * inside the command cap.
 */
const SWEEP_BUDGET_FLOOR_MS = 3_600_000;

describe('sweep-test timeout ceiling (RISE-0MXHND0V5004I7CN)', () => {
  it('pins the unit project ceiling the rule is measured against', () => {
    expect(UNIT_CEILING).toBe(2_400_000);
  });

  it('no per-test override under tests/the-rising/ sits below the ceiling', () => {
    const undercutting = SPEC_FILES.flatMap(perTestOverrides).filter(
      (override) => override.ms < UNIT_CEILING,
    );
    expect(
      undercutting.map(
        (override) =>
          `${path.relative(REPO_ROOT, override.file)}:${override.line} ` +
          `(${override.how}: ${override.ms} < ${UNIT_CEILING})`,
      ),
    ).toEqual([]);
  });
});

describe('committed-batch sweep budget (RISE-0MXIX7D8K002QF65)', () => {
  /** Every `SWEEP_BUDGET_MS` per-test override declared in one committed-batch spec. */
  function sweepBudgetOverrides(file: string): TimeoutOverride[] {
    return perTestOverrides(file).filter((override) => override.how === 'SWEEP_BUDGET_MS');
  }

  it('gives both committed-batch specs an explicit per-test budget', () => {
    const missing = COMMITTED_BATCH_SPECS.filter(
      (name) => sweepBudgetOverrides(path.join(TESTS_DIR, name)).length === 0,
    );
    expect(
      missing,
      'a committed-batch sweep test must pass SWEEP_BUDGET_MS rather than inherit the ceiling',
    ).toEqual([]);
  });

  it('keeps the explicit budget at or above the measured batch cost with headroom', () => {
    const underfloor = COMMITTED_BATCH_SPECS.flatMap((name) =>
      sweepBudgetOverrides(path.join(TESTS_DIR, name)).filter(
        (override) => override.ms < SWEEP_BUDGET_FLOOR_MS,
      ),
    );
    expect(
      underfloor.map(
        (override) =>
          `${path.relative(REPO_ROOT, override.file)}:${override.line} ` +
          `(${override.ms} < measured-batch floor ${SWEEP_BUDGET_FLOOR_MS})`,
      ),
    ).toEqual([]);
  });

  it('runs one whole-batch sweep test per mechanic, never a bundled two-mechanic test', () => {
    const legacy = read(path.join(TESTS_DIR, 'TheRisingLegacyPlayer.test.ts'));
    // The bundled shape this rule replaces: one test paying both batches.
    expect(legacy).not.toMatch(/\(both mechanics\)/);
    // The pinned shape: a loop over a two-mechanic array generating one test
    // per batch. The mechanic names are left to the spec: this file must not
    // add a retired-mechanic literal to the repository's retirement inventory.
    expect(legacy).toMatch(
      /for \(const mechanic of \[\s*'[^']+',\s*'[^']+',?\s*\] as const\) \{\s*it\(/,
    );
  });
});
