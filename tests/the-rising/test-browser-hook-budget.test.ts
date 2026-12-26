/**
 * Hook-budget contract for the browser vitest project (RISE-0MY3O0YKN001XO1Y,
 * parent RISE-0MY3LB4K9005BH84).
 *
 * The `browser` project sets `testTimeout: 60_000` but declares no
 * `hookTimeout`, so its teardown hooks (`afterEach` → `destroyPhaserGame` +
 * `await clearTurnCheckpoint`) inherit Vitest's browser-mode default of
 * 30 000 ms — half the budget of the tests they clean up after. Under
 * contention that produced `Error: Hook timed out in 30000ms at afterEach` in
 * the pre-push full suite.
 *
 * This pins the config shape, mirroring `drag-gestures-budget.test.ts`: the
 * `browser` project must declare an explicit `hookTimeout` at or above its own
 * `testTimeout`, so a future `testTimeout` raise can never leave the hooks on
 * Vitest's 30 s browser default.
 *
 * RED-PINNED: the `browser` project declares no `hookTimeout` today, so the
 * assertion below is expected to fail. It is marked `it.fails` (the repo's
 * test-first convention, RISE-0MV5QQZDD00112QN) so `dev` stays green while the
 * gap is pinned; RISE-0MY3O155B0092G6O adds `hookTimeout` and flips `it.fails`
 * to `it`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const CONFIG = path.join(__dirname, '../../vite.config.ts');

/** The `browser` project's declaration block, sliced from its `name` to the project's closing brace. */
function browserProjectRegion(config: string): string {
  const start = config.indexOf("name: 'browser'");
  expect(start, "vite.config.ts must declare a project named 'browser'").toBeGreaterThanOrEqual(0);
  const end = config.indexOf('\n      },', start);
  expect(
    end,
    'the browser project block must close with a brace at project indentation',
  ).toBeGreaterThan(start);
  return config.slice(start, end);
}

/** Parse a millisecond key (e.g. `testTimeout: 60_000`) from the region text. */
function readMs(region: string, key: 'testTimeout' | 'hookTimeout'): number | null {
  const match = new RegExp(`${key}:\\s*([\\d_]+)`).exec(region);
  return match ? Number(match[1]!.replace(/_/g, '')) : null;
}

describe('browser project — hook budget (RISE-0MY3O0YKN001XO1Y)', () => {
  const config = fs.readFileSync(CONFIG, 'utf8');
  const region = browserProjectRegion(config);
  const testTimeout = readMs(region, 'testTimeout');
  const hookTimeout = readMs(region, 'hookTimeout');

  it('reads an explicit testTimeout from the browser project', () => {
    expect(testTimeout, "the browser project's testTimeout must be readable").not.toBeNull();
    expect(testTimeout!, 'the browser project testTimeout must be positive').toBeGreaterThan(0);
  });

  it.fails('declares an explicit hookTimeout at or above its testTimeout', () => {
    expect(
      hookTimeout,
      'the browser project must declare an explicit hookTimeout (missing today: hooks fall back to Vitest’s 30 s browser-mode default)',
    ).not.toBeNull();
    expect(
      hookTimeout!,
      `the browser project hookTimeout (${hookTimeout} ms) must be at least its testTimeout (${testTimeout} ms)`,
    ).toBeGreaterThanOrEqual(testTimeout!);
  });
});
