/**
 * Documentation consistency for typed test profiles and changed scope
 * (RISE-0MX1XZ0Z30067MJF, parent RISE-0MX1X62320018RM8).
 *
 * The typed fast profile (RISE-0MX1XYY7K003S0L0, RISE-0MX1XYZ2W0095J91) and
 * the de-degenerated changed scope (RISE-0MX1XYXC800802I5,
 * RISE-0MX1XYZYP007FYTU) are behaviour changes; this spec pins that the
 * human-facing docs describe what actually ships, so the docs cannot silently
 * drift back to the superseded "a changed unit test runs the whole unit
 * suite" story, and so the fast-profile contract (exclude list home, entry
 * points, release-evidence rule, scaffold drift) stays documented.
 *
 * Pure text assertions — no vitest execution and no selector
 * re-implementation: the doc statements are pinned verbatim-ish against the
 * files agents actually read (README, the pre-push hook doc, the measurement
 * doc).
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '../..');
function read(relativePath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relativePath), 'utf8');
}

const README = read('README.md');
const PRE_PUSH = read('docs/dev/pre-push-hook.md');
const TIMINGS = read('docs/dev/unit-test-timings.md');
const TEST_CONFIG = JSON.parse(read('.pi/test-config.json')) as {
  timeoutPerCommand: number;
};

describe('pre-push-hook.md documents the de-degenerated changed scope (A1)', () => {
  it('drops the "unit group runs the whole unit suite" residual', () => {
    expect(PRE_PUSH).not.toMatch(/unit group runs the whole unit suite/i);
    expect(PRE_PUSH).toMatch(/no `unit` group/i);
  });

  it('states a changed unit test file selects only that file', () => {
    expect(PRE_PUSH).toMatch(/changed unit test file/i);
    expect(PRE_PUSH).toMatch(/vitest run <file>/);
  });

  it('keeps the browser --project routing and the pinned suiteCommands verbatim', () => {
    expect(PRE_PUSH).toMatch(/--project browser/);
    expect(PRE_PUSH).toMatch(/suiteCommands/);
    expect(PRE_PUSH).toMatch(/verbatim/);
  });

  it('quotes the real timeoutPerCommand value, not a stale figure', () => {
    expect(PRE_PUSH).toContain(`${TEST_CONFIG.timeoutPerCommand} s`);
  });
});

describe('unit-test-timings.md records the fast-profile contract (A2, A3, A4)', () => {
  it('names both fast entry points', () => {
    expect(TIMINGS).toMatch(/npm run test:dev/);
    expect(TIMINGS).toMatch(/run_tests\.py --type fast/);
  });

  it('states that only --scope full --type full is release evidence', () => {
    expect(TIMINGS).toMatch(/--scope full --type full/);
    expect(TIMINGS).toMatch(/full-suite cache/i);
    // non-full types never populate the full-suite cache
    expect(TIMINGS).toMatch(/never|only|not/i);
  });

  it('cites the one reviewed place for the fast exclude list (R4)', () => {
    expect(TIMINGS).toMatch(/vite\.config\.ts/);
    expect(TIMINGS).toMatch(/fast/);
    expect(TIMINGS).toMatch(/250-seed/);
  });

  it('documents the vite.config.ts scaffold relationship and skip-local protection (R3)', () => {
    expect(TIMINGS).toMatch(/game-repo-scaffold/);
    expect(TIMINGS).toMatch(/skip-local/);
  });
});

describe('README changed-scope and fast-profile text (A5, D2)', () => {
  it('advertises the fast profile entry point', () => {
    expect(README).toMatch(/npm run test:dev/);
    expect(README).toMatch(/fast/);
  });

  it('describes a changed unit test as selecting only that file', () => {
    expect(README).toMatch(/selects\s+\*{0,2}only that file/i);
    expect(README).toMatch(/vitest run <file>/);
  });

  it('does not repeat the superseded whole-unit-suite selection', () => {
    expect(README).not.toMatch(/changed unit test through `npm --silent test`/);
  });

  it('points at typed runs and the release-evidence rule', () => {
    expect(README).toMatch(/run_tests\.py --type/);
    expect(README).toMatch(/release evidence/i);
  });
});
