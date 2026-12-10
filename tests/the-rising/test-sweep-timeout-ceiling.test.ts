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
