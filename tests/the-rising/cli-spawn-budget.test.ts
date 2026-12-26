/**
 * Subprocess spawn budget contract for the CLI-spawning balance specs
 * (RISE-0MY3YV1HT002103U, parent RISE-0MY3W6C0B00759L2).
 *
 * The unit project's `testTimeout` is 2,400,000 ms (`vite.config.ts`). The
 * balance CLI spec spawns `tsx` children through `runCli`, which today passes
 * `spawnSync` no `timeout` at all: a starved or wedged child silently
 * consumes the whole 40-minute ceiling and fails the spec with the
 * unattributable `Error: Test timed out in 2400000ms` instead of a
 * diagnosable message. This spec pins the fix's contract, test-first:
 *
 * - the CLI spawn helper used by the balance CLI spec declares an explicit
 *   subprocess budget, strictly below the unit project's `testTimeout`
 *   (parsed from `./vite.config.ts`, pattern: `drag-gestures-budget.test.ts`);
 * - `runCli` in `tests/the-rising/rising-strength-balance-cli.test.ts` routes
 *   through that helper;
 * - a deliberately non-terminating child spawned through the helper with a
 *   short budget fails fast, with an error naming the budget.
 *
 * The bounded helper itself lands with F3 (RISE-0MY3YV32Q003FFE9), which
 * decides the budget value; this spec pins the invariant (an explicit bound,
 * below the unit ceiling), never an exact number. Until F3 lands, the
 * contract is unmet on today's tree — no bound and no helper exist.
 *
 * **Red-pinned with `it.fails`** per the repo's test-first convention
 * (RISE-0MV5QQZDD00112QN, as in `TheRisingPlayMoment.test.ts`): each pin
 * asserts the contract is currently unmet, keeping the suite green between
 * F2 and F3 (the red run is recorded on the work item). When F3 lands the
 * bounded helper, **flip these `it.fails` to `it`** — the flip obligation is
 * recorded on F3 — and every case then passes against the helper.
 *
 * @module tests/the-rising/cli-spawn-budget.test
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const CONFIG = path.join(__dirname, '../../vite.config.ts');
const HELPER = path.join(__dirname, './cliSpawn.ts');
const BALANCE_CLI_SPEC = path.join(__dirname, './rising-strength-balance-cli.test.ts');

/** The unit project's `testTimeout` (ms), parsed from the vite config. */
function unitProjectTestTimeoutMs(config: string): number {
  const project = config.slice(config.indexOf("name: 'unit'"));
  const match = /testTimeout:\s*([\d_]+)/.exec(project);
  expect(match, "the unit project's testTimeout must be readable").toBeTruthy();
  return Number(match![1]!.replace(/_/g, ''));
}

describe('balance CLI subprocess spawn budget', () => {
  it.fails('the bounded spawn helper declares a budget below the unit project ceiling', () => {
    expect(
      existsSync(HELPER),
      'the CLI specs need a shared bounded spawn helper (tests/the-rising/cliSpawn.ts, F3 RISE-0MY3YV32Q003FFE9): ' +
        'runCli must hand spawnSync an explicit timeout so a starved tsx child fails fast instead of burning the ' +
        'unit project 2,400,000 ms ceiling',
    ).toBe(true);

    const source = readFileSync(HELPER, 'utf8');
    const budget = /CLI_SPAWN_TIMEOUT_MS\s*=\s*([\d_]+)/.exec(source);
    expect(
      budget,
      'the bounded spawn helper must declare an explicit CLI_SPAWN_TIMEOUT_MS budget constant',
    ).toBeTruthy();
    expect(
      source,
      'the bounded spawn helper must hand spawnSync an explicit timeout option',
    ).toContain('timeout');

    const limit = unitProjectTestTimeoutMs(readFileSync(CONFIG, 'utf8'));
    expect(
      Number(budget![1]!.replace(/_/g, '')),
      'a wedged child must fail the spec before vitest kills the test',
    ).toBeLessThan(limit);
  });

  it.fails('runCli in the balance CLI spec routes through the bounded helper', () => {
    const source = readFileSync(BALANCE_CLI_SPEC, 'utf8');
    expect(
      source,
      'the balance CLI spec must import its spawn helper from ./cliSpawn (F3 RISE-0MY3YV32Q003FFE9)',
    ).toContain("from './cliSpawn'");

    const start = source.indexOf('function runCli(');
    expect(start, 'runCli must still exist in the balance CLI spec').toBeGreaterThan(-1);
    const body = source.slice(start, source.indexOf('\n}', start));
    expect(
      body,
      'runCli must spawn through the bounded helper so every CLI invocation carries the budget',
    ).toContain('spawnCli(');
  });

  it.fails('a deliberately hung child is bounded with a message naming the budget', async () => {
    // The behavioural proof: a non-terminating child through the bounded
    // helper must throw inside ~2x its budget, never at the vitest ceiling.
    const BUDGET_MS = 1_000;
    const helperPath = path.join(__dirname, 'cliSpawn.ts');
    const helper = (await import(/* @vite-ignore */ helperPath)) as {
      spawnCli?: (
        command: string,
        args: readonly string[],
        options?: { timeoutMs?: number },
      ) => unknown;
    };
    expect(
      typeof helper.spawnCli,
      'the bounded spawn helper must export spawnCli(command, args, { timeoutMs })',
    ).toBe('function');

    const started = Date.now();
    // The child script keeps the process alive forever; `1e3` (not `1000`)
    // so the `setInterval` text cannot be misread as a per-test timeout
    // override by the sweep-ceiling guard (RISE-0MXHND0V5004I7CN).
    expect(() =>
      helper.spawnCli!(process.execPath, ['-e', 'setInterval(() => {}, 1e3);'], {
        timeoutMs: BUDGET_MS,
      }),
    ).toThrow(new RegExp(`${BUDGET_MS}`));
    // ~2x the budget plus a contention grace margin — still orders of
    // magnitude below the 2,400,000 ms unit ceiling.
    expect(Date.now() - started).toBeLessThan(BUDGET_MS * 2 + 2_000);
  });
});