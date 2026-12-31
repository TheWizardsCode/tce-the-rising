/**
 * Shared bounded spawn for the CLI-spawning specs
 * (RISE-0MY3YV32Q003FFE9, parent RISE-0MY3W6C0B00759L2).
 *
 * The unit project's `testTimeout` is 2,400,000 ms (`vite.config.ts`). A CLI
 * spec that spawns a transpiling child (`tsx`) through a bare `spawnSync`
 * passes it **no timeout at all**: a starved or wedged child silently burns
 * the whole 40-minute ceiling and fails the spec with the unattributable
 * `Error: Test timed out in 2400000ms` instead of a diagnosable message
 * (measured on a host at load average ~25: one balance CLI invocation took
 * 2.6 s against a 0.86 s nominal — RISE-0MY3YUWFF003YPYZ). Every CLI spec
 * that spawns a transpiling child routes its invocations through
 * {@link spawnCli} instead; the rule and its measurement rationale are
 * documented in `docs/dev/unit-test-timings.md`, and the contract is pinned
 * by `tests/the-rising/cli-spawn-budget.test.ts`.
 *
 * @module tests/the-rising/cliSpawn
 */
import { spawnSync } from 'node:child_process';

/**
 * Per-invocation subprocess budget (ms).
 *
 * Chosen with headroom over the worst measured contention figure — one CLI
 * invocation took 2.6 s on a host at load average ~25 (a ~46x margin here) —
 * and low enough that even a spec whose every invocation hits the budget
 * fails well inside the unit project's 2,400,000 ms `testTimeout` ceiling:
 * ten timed-out invocations cost 1,200,000 ms, half the ceiling, with the
 * first diagnosable failure instead of the vitest kill.
 */
export const CLI_SPAWN_TIMEOUT_MS = 120_000;

/** The outcome of a completed bounded spawn. */
export interface SpawnCliResult {
  /** The child's exit status (`-1` when it was killed by a signal). */
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface SpawnCliOptions {
  /**
   * Per-invocation budget in ms; defaults to {@link CLI_SPAWN_TIMEOUT_MS}.
   * Specs that need a tighter bound (the behavioural pin in
   * `cli-spawn-budget.test.ts` spawns a deliberately hung child with 1 s)
   * pass it explicitly.
   */
  readonly timeoutMs?: number;
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly input?: string;
}

/**
 * Spawn `command` with `args` under an explicit subprocess budget.
 *
 * On timeout the child is killed and an error is thrown naming the command,
 * its arguments, the budget in ms and any captured stderr — a diagnosable
 * failure instead of the vitest ceiling kill. Other spawn errors propagate
 * unchanged.
 */
export function spawnCli(
  command: string,
  args: readonly string[],
  options: SpawnCliOptions = {},
): SpawnCliResult {
  const timeoutMs = options.timeoutMs ?? CLI_SPAWN_TIMEOUT_MS;
  const result = spawnSync(command, [...args], {
    cwd: options.cwd,
    env: options.env,
    input: options.input,
    encoding: 'utf8',
    timeout: timeoutMs,
  });
  if (result.error) {
    if ((result.error as NodeJS.ErrnoException).code === 'ETIMEDOUT') {
      const stderr = (result.stderr ?? '').trim();
      throw new Error(
        `spawnCli timed out after ${timeoutMs}ms: ` +
          `command=${command} args=${JSON.stringify([...args])}` +
          ` (budget ${timeoutMs}ms; captured stderr: ${stderr.length > 0 ? stderr : '<none>'})`,
      );
    }
    throw result.error;
  }
  return {
    status: result.status ?? -1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}
