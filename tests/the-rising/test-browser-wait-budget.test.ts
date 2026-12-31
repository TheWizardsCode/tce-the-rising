/**
 * Browser wait-budget ordering contract (RISE-0MY3ZVE1Z000YXHU, parent
 * RISE-0MY3Z5C4Y0083GEE).
 *
 * Every bounded scene-boot wait in the browser project races a promise against
 * a wall-clock guard (`tests/helpers/sceneBootGuard.ts`), so the guard must
 * settle **inside** the browser project's `testTimeout` in `vite.config.ts`.
 * With the two inverted — the AC8 disposal-flight spec declares a 90 000 ms
 * boot bound, the guard adds a 5 000 ms margin (95 000 ms) and the browser
 * project's `testTimeout` was 60 000 ms — Vitest kills the test first with an
 * opaque `Error: Test timed out in 60000ms`, defeating the bounded wait's own
 * retryable `did not become active within` diagnostic and the runner's retry.
 *
 * This spec reads the files as text (node `unit` project; no browser, no
 * Phaser import) and pins the ordering:
 *
 *   bound + SCENE_BOOT_GUARD_MARGIN_MS < browser project `testTimeout`
 *
 * for every `waitForSceneBounded(..., <ms>)` call site under
 * `tests/the-rising/*.browser.test.ts`, and `SCENE_WAIT_WALL_LIMIT_MS <
 * testTimeout` for the interaction spec's shared wall limit. It also refuses
 * silent non-coverage: an unparseable config, an unparseable bound or zero
 * discovered bounds all fail.
 *
 * **Red-pinned while the inversion exists.** Today the tree carries the
 * inversion (60 000 ms budget vs a 95 000 ms boot guard), so the ordering pin
 * carries the repo's `it.fails` test-first marker (RISE-0MV5QQZDD00112QN) to
 * keep `dev` green; the red run's message is recorded on the work item. Unlike
 * the usual manual flip, the marker is chosen from the measured config: once
 * F2 (RISE-0MY3ZVNVW0073CWU) raises the browser project budget to 240 000 ms
 * the same test body registers as a live `it` and passes with no edit to this
 * spec.
 *
 * @module tests/the-rising/test-browser-wait-budget.test
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCENE_BOOT_GUARD_MARGIN_MS } from '../helpers/sceneBootGuard';

const REPO_ROOT = path.resolve(__dirname, '../..');
const CONFIG = path.join(REPO_ROOT, 'vite.config.ts');
const TESTS_DIR = path.join(REPO_ROOT, 'tests', 'the-rising');
const INTERACTION_SPEC = path.join(TESTS_DIR, 'the-rising-interaction.browser.test.ts');

/** One discovered scene-boot bound, attributed to its declaration site. */
type BootBound = { file: string; line: number; ms: number };

function read(file: string): string {
  return fs.readFileSync(file, 'utf8');
}

/** Numeric literal text (`95_000`) as a number. */
function numeric(text: string): number {
  return Number(text.replace(/_/g, ''));
}

/** Render a millisecond figure with space thousands separators (`95 000`). */
function formatMs(ms: number): string {
  return String(ms).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/** 1-based line number of a character offset. */
function lineOf(source: string, index: number): number {
  return source.slice(0, index).split('\n').length;
}

/** The `browser` project's declaration block, sliced from `name` to the closing brace. */
function browserProjectRegion(config: string): string {
  const start = config.indexOf("name: 'browser'");
  if (start < 0) {
    throw new Error("vite.config.ts must declare a project named 'browser'");
  }
  const end = config.indexOf('\n      },', start);
  if (end < 0) {
    throw new Error(
      "the 'browser' project block in vite.config.ts must close with a brace at project indentation",
    );
  }
  return config.slice(start, end);
}

/** The browser project's `testTimeout` (ms), parsed from the vite config text. */
function browserProjectTestTimeoutMs(config: string): number {
  const region = browserProjectRegion(config);
  const match = /testTimeout:\s*([\d_]+)/.exec(region);
  if (!match) {
    throw new Error(
      "the 'browser' project in vite.config.ts must declare a numeric testTimeout (ms)",
    );
  }
  const ms = numeric(match[1]!);
  if (!Number.isFinite(ms) || ms <= 0) {
    throw new Error(
      `the 'browser' project testTimeout must be a positive millisecond value (read '${match[1]}')`,
    );
  }
  return ms;
}

/**
 * Every `waitForSceneBounded(..., <ms>)` bound in one browser spec source.
 *
 * A call site whose bound is not a numeric literal throws rather than being
 * skipped: a narrower regex match silently dropping the offending wait is the
 * non-coverage this contract exists to refuse.
 */
function parseBootBounds(source: string, file: string): BootBound[] {
  const callSites = [...source.matchAll(/\bwaitForSceneBounded\(/g)].map((m) => m.index!);
  const declared: { index: number; ms: number }[] = [];
  for (const match of source.matchAll(/waitForSceneBounded\([^)]*?,\s*([\d_]+)\s*\)/g)) {
    declared.push({ index: match.index!, ms: numeric(match[1]!) });
  }
  const parsedIndexes = new Set(declared.map((entry) => entry.index));
  const unparseable = callSites.find((index) => !parsedIndexes.has(index));
  if (unparseable !== undefined) {
    throw new Error(
      `unparseable scene-boot bound: ${path.relative(REPO_ROOT, file)}:${lineOf(source, unparseable)} ` +
        'calls waitForSceneBounded(...) with a bound that is not a numeric millisecond literal ' +
        '(declared shape: waitForSceneBounded(game, key, 90_000))',
    );
  }
  return declared.map((entry) => ({
    file,
    line: lineOf(source, entry.index),
    ms: entry.ms,
  }));
}

/** Every scene-boot bound declared across the browser specs, in file order. */
function discoverBootBounds(): BootBound[] {
  const files = fs
    .readdirSync(TESTS_DIR)
    .filter((name) => name.endsWith('.browser.test.ts'))
    .sort()
    .map((name) => path.join(TESTS_DIR, name));
  return files.flatMap((file) => parseBootBounds(read(file), file));
}

/** The interaction spec's shared scene-wait wall limit (ms). */
function sceneWaitWallLimitMs(source: string): number {
  const match = /const\s+SCENE_WAIT_WALL_LIMIT_MS\s*=\s*([\d_]+)/.exec(source);
  if (!match) {
    throw new Error(
      'tests/the-rising/the-rising-interaction.browser.test.ts must declare a numeric ' +
        'SCENE_WAIT_WALL_LIMIT_MS',
    );
  }
  return numeric(match[1]!);
}

/** The diagnostic for one bound that does not fit inside the project budget. */
function describeViolation(bound: BootBound, marginMs: number, testTimeoutMs: number): string {
  const guardMs = bound.ms + marginMs;
  return (
    `${path.relative(REPO_ROOT, bound.file)}:${bound.line} declares a ${formatMs(bound.ms)} ms scene-boot ` +
    `wait; with the ${formatMs(marginMs)} ms SCENE_BOOT_GUARD_MARGIN_MS it settles at ` +
    `${formatMs(guardMs)} ms, which does not fit inside the browser project's ` +
    `${formatMs(testTimeoutMs)} ms testTimeout`
  );
}

const TEST_TIMEOUT_MS = browserProjectTestTimeoutMs(read(CONFIG));
const BOUNDS = discoverBootBounds();
const VIOLATIONS = BOUNDS.filter(
  (bound) => bound.ms + SCENE_BOOT_GUARD_MARGIN_MS >= TEST_TIMEOUT_MS,
).map((bound) => describeViolation(bound, SCENE_BOOT_GUARD_MARGIN_MS, TEST_TIMEOUT_MS));

/**
 * Red-pin marker: `it.fails` while the config inverts the ordering, a live `it`
 * once the budget exceeds every guarded bound (F2 raises it to 240 000 ms).
 */
const bootBudgetTest = VIOLATIONS.length === 0 ? it : it.fails;

describe('browser wait budget — bounded waits sit inside the project testTimeout', () => {
  it('parses a positive browser project testTimeout from vite.config.ts', () => {
    expect(TEST_TIMEOUT_MS).toBeGreaterThan(0);
  });

  it('refuses a config with no browser project or no browser testTimeout', () => {
    expect(() =>
      browserProjectTestTimeoutMs(
        "export default defineConfig({ test: { projects: [{ test: { name: 'unit', testTimeout: 1_000 } }] } });",
      ),
    ).toThrow(/must declare a project named 'browser'/);
    const browserProjectWithoutTimeout = [
      'export default defineConfig({',
      '  test: {',
      '    projects: [',
      '      {',
      '        test: {',
      "          name: 'browser',",
      '          globals: true,',
      '        },',
      '      },',
      '    ],',
      '  },',
      '});',
    ].join('\n');
    expect(() => browserProjectTestTimeoutMs(browserProjectWithoutTimeout)).toThrow(
      /must declare a numeric testTimeout/,
    );
  });

  it('discovers at least one numeric scene-boot bound across the browser specs', () => {
    expect(
      BOUNDS.length,
      'zero discovered scene-boot bounds would make the ordering contract vacuous — ' +
        'the browser specs must declare waitForSceneBounded(..., <ms>) call sites',
    ).toBeGreaterThan(0);
  });

  it('refuses an unparseable scene-boot bound', () => {
    expect(() =>
      parseBootBounds(
        'await waitForSceneBounded(game, THERISING_SCENE_KEY, sceneBootBudgetMs);',
        path.join(TESTS_DIR, 'synthetic.browser.test.ts'),
      ),
    ).toThrow(/unparseable scene-boot bound/);
  });

  bootBudgetTest(
    'keeps every scene-boot bound plus its guard margin inside the browser project testTimeout',
    () => {
      expect(
        VIOLATIONS,
        VIOLATIONS.join('\n') ||
          `every scene-boot bound + ${formatMs(SCENE_BOOT_GUARD_MARGIN_MS)} ms guard margin must sit ` +
            `inside the browser project's ${formatMs(TEST_TIMEOUT_MS)} ms testTimeout`,
      ).toEqual([]);
    },
  );

  it('keeps SCENE_WAIT_WALL_LIMIT_MS inside the browser project testTimeout', () => {
    const limit = sceneWaitWallLimitMs(read(INTERACTION_SPEC));
    expect(limit).toBeGreaterThan(0);
    expect(
      limit,
      `SCENE_WAIT_WALL_LIMIT_MS (${formatMs(limit)} ms) must sit inside the browser project's ` +
        `${formatMs(TEST_TIMEOUT_MS)} ms testTimeout`,
    ).toBeLessThan(TEST_TIMEOUT_MS);
  });

  it('refuses an unparseable SCENE_WAIT_WALL_LIMIT_MS', () => {
    expect(() => sceneWaitWallLimitMs('const SCENE_WAIT_WALL_LIMIT_MS = sceneWallBudget;')).toThrow(
      /must declare a numeric\s+SCENE_WAIT_WALL_LIMIT_MS/,
    );
  });

  it('names the offending bound, the guard margin and the project test budget in the diagnostic', () => {
    const message = describeViolation(
      { file: path.join(TESTS_DIR, 'the-rising-interaction.browser.test.ts'), line: 724, ms: 90_000 },
      SCENE_BOOT_GUARD_MARGIN_MS,
      60_000,
    );
    expect(message).toContain('90 000 ms scene-boot wait');
    expect(message).toContain('5 000 ms SCENE_BOOT_GUARD_MARGIN_MS');
    expect(message).toContain('95 000 ms');
    expect(message).toContain("60 000 ms testTimeout");
  });
});
