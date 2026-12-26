/**
 * `npm run balance:strength` end-to-end (RISE-0MVPZ32R1001LWWX).
 *
 * The pure logic (input assembly, report shaping, in-place rewriting) is
 * covered by `TheRisingBalanceToolkit.test.ts`. This file spawns the real
 * script because only a process can prove the process contract:
 *
 * - the dry run prints the per-card diff and the per-era summary, writes
 *   nothing and exits non-zero on out-of-balance data (the CI gate);
 * - `--write` persists exactly the solver's assignment, changing only strength
 *   numbers (no key, key-order or formatting drift);
 * - a second run is a no-op — "No changes needed", exit 0, stable content and
 *   mtime;
 * - an infeasible target exits with the documented distinct code and names the
 *   first unsatisfiable priority rank;
 * - `package.json` and the README document the command, flags and exit codes.
 *
 * Every run works on a temporary copy of the authored data (perturbed so the
 * fixture is out of balance whatever values the shipped files carry), never on
 * the repository's own files.
 */

import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { BALANCE_EXIT_CODES } from '../../src/TheRisingBalanceToolkit';
import { spawnCli } from './cliSpawn';

const REPOSITORY_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SCRIPT = join(REPOSITORY_ROOT, 'scripts/rising-strength-balance.ts');
const TSX = join(REPOSITORY_ROOT, 'node_modules/.bin/tsx');
const SHIPPED_SPIRIT_STRENGTHS = join(REPOSITORY_ROOT, 'src/data/spirit-strengths.json');
const SHIPPED_ADVERSARIES = join(REPOSITORY_ROOT, 'src/data/adversaries.json');

/** A fixed past timestamp, so an untouched file's mtime is unambiguous. */
const PAST = new Date('2020-01-01T00:00:00Z');

interface CliRun {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

interface Fixture {
  readonly dir: string;
  readonly spiritPath: string;
  readonly adversaryPath: string;
  readonly spiritText: string;
  readonly adversaryText: string;
  readonly spiritStrengths: Record<string, number>;
  readonly adversaryRecords: Array<Record<string, unknown>>;
}

const fixtures: string[] = [];

afterEach(() => {
  for (const dir of fixtures.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * Spawn the balance CLI through the shared bounded helper, so a starved or
 * wedged `tsx` child fails in bounded time with a diagnosable message
 * (command, budget, captured stderr) instead of burning the unit project's
 * 2,400,000 ms ceiling (`docs/dev/unit-test-timings.md`,
 * `tests/the-rising/cliSpawn.ts`).
 */
function runCli(args: readonly string[]): CliRun {
  return spawnCli(TSX, [SCRIPT, ...args], {
    cwd: REPOSITORY_ROOT,
    env: { ...process.env, GAMES_CONFIG: 'game' },
  });
}

/**
 * Create an out-of-balance fixture: the shipped data with one spirit's
 * strength lowered to 1, which always under-shoots the 136-point target (the
 * shipped table holds no strength-1 entry that would make lowering a no-op, so
 * the first entry above 1 is chosen).
 */
function makeFixture(): Fixture {
  const dir = mkdtempSync(join(tmpdir(), 'rising-strength-balance-'));
  fixtures.push(dir);
  const spiritPath = join(dir, 'spirit-strengths.json');
  const adversaryPath = join(dir, 'adversaries.json');

  const spiritStrengths = JSON.parse(readFileSync(SHIPPED_SPIRIT_STRENGTHS, 'utf8')) as Record<
    string,
    number
  >;
  const id = Object.keys(spiritStrengths).find((key) => spiritStrengths[key]! > 1);
  if (id === undefined) {
    throw new Error('The shipped spirit-strength table has no entry above 1 to perturb.');
  }
  spiritStrengths[id] = 1;
  writeFileSync(spiritPath, `${JSON.stringify(spiritStrengths, null, 2)}\n`, 'utf8');
  copyFileSync(SHIPPED_ADVERSARIES, adversaryPath);

  return {
    dir,
    spiritPath,
    adversaryPath,
    spiritText: readFileSync(spiritPath, 'utf8'),
    adversaryText: readFileSync(adversaryPath, 'utf8'),
    spiritStrengths,
    adversaryRecords: JSON.parse(readFileSync(adversaryPath, 'utf8')) as Array<
      Record<string, unknown>
    >,
  };
}

/** Pin both data files' mtimes to {@link PAST} so a write is observable. */
function ageFiles(fixture: Fixture): void {
  utimesSync(fixture.spiritPath, PAST, PAST);
  utimesSync(fixture.adversaryPath, PAST, PAST);
}

function mtimesOf(fixture: Fixture): [number, number] {
  return [statSync(fixture.spiritPath).mtimeMs, statSync(fixture.adversaryPath).mtimeMs];
}

function readFixture(fixture: Fixture): { spirit: Record<string, number>; adversaries: Array<Record<string, unknown>> } {
  return {
    spirit: JSON.parse(readFileSync(fixture.spiritPath, 'utf8')) as Record<string, number>,
    adversaries: JSON.parse(readFileSync(fixture.adversaryPath, 'utf8')) as Array<
      Record<string, unknown>
    >,
  };
}

describe('rising-strength-balance CLI — dry run', () => {
  it('prints the per-card diff and per-era summary, writes nothing and exits non-zero', () => {
    const fixture = makeFixture();
    ageFiles(fixture);
    const mtimes = mtimesOf(fixture);

    const run = runCli(['--data-dir', fixture.dir]);

    expect(run.status).toBe(BALANCE_EXIT_CODES.outOfBalance);
    expect(run.stdout).toContain('Per-card diff');
    expect(run.stdout).toContain('Per-era summary');
    expect(run.stdout).toContain('Per-era Spirit-vs-Adversary parity');
    expect(run.stdout).toContain('Deck totals');
    expect(run.stdout).toContain('Gender tilt');
    expect(run.stdout).toContain('[FAIL] 1 deck-totals');
    expect(run.stdout).toContain('[PASS] 4 era-parity');
    expect(run.stdout).toContain('dry run, nothing written');

    expect(readFileSync(fixture.spiritPath, 'utf8')).toBe(fixture.spiritText);
    expect(readFileSync(fixture.adversaryPath, 'utf8')).toBe(fixture.adversaryText);
    expect(mtimesOf(fixture)).toEqual(mtimes);
  });

  it('prints a machine-readable report with --json', () => {
    const fixture = makeFixture();

    const run = runCli(['--data-dir', fixture.dir, '--json']);

    expect(run.status).toBe(BALANCE_EXIT_CODES.outOfBalance);
    const payload = JSON.parse(run.stdout) as {
      feasible: boolean;
      targetTotal: number;
      diffs: Array<{ id: string; before: number; after: number; delta: number }>;
      checks: Array<{ id: string; passed: boolean }>;
      written: string[];
    };
    expect(payload.feasible).toBe(true);
    expect(payload.targetTotal).toBe(136);
    expect(payload.diffs.length).toBeGreaterThan(0);
    expect(payload.diffs.every((diff) => diff.delta === diff.after - diff.before)).toBe(true);
    expect(payload.checks.some((check) => !check.passed)).toBe(true);
    expect(payload.checks.map((check) => check.id)).toContain('era-parity');
    expect(payload.written).toEqual([]);
  });
});

describe('rising-strength-balance CLI — --write', () => {
  it('persists the re-assignment, changing only strength values', () => {
    const fixture = makeFixture();

    const run = runCli(['--data-dir', fixture.dir, '--write']);

    expect(run.status).toBe(BALANCE_EXIT_CODES.balanced);
    expect(run.stdout).toContain('changed and persisted to');
    expect(run.stdout).toContain('spirit-strengths.json');

    const written = readFixture(fixture);

    // Something really was rewritten: the fixture was out of balance.
    expect(written.spirit).not.toEqual(fixture.spiritStrengths);
    expect(
      JSON.stringify(written.adversaries) !== JSON.stringify(fixture.adversaryRecords) ||
        JSON.stringify(written.spirit) !== JSON.stringify(fixture.spiritStrengths),
    ).toBe(true);

    // No structural drift: the same ids in the same order, and for the
    // adversary deck the same key set/order on every card with only the
    // strength value allowed to differ.
    expect(Object.keys(written.spirit)).toEqual(Object.keys(fixture.spiritStrengths));
    expect(written.adversaries).toHaveLength(fixture.adversaryRecords.length);
    fixture.adversaryRecords.forEach((before, index) => {
      const after = written.adversaries[index]!;
      expect(Object.keys(after)).toEqual(Object.keys(before));
      for (const key of Object.keys(before)) {
        if (key === 'strength') {
          continue;
        }
        expect(after[key]).toEqual(before[key]);
      }
    });

    // No formatting drift either: every changed line is a strength value line,
    // and every other line is byte-identical to the authored file.
    const spiritBeforeLines = fixture.spiritText.split('\n');
    const spiritAfterLines = readFileSync(fixture.spiritPath, 'utf8').split('\n');
    expect(spiritAfterLines).toHaveLength(spiritBeforeLines.length);
    spiritAfterLines.forEach((line, index) => {
      if (line !== spiritBeforeLines[index]) {
        expect(line).toMatch(/^ {2}"[^"]+": [123],?$/);
      }
    });
    const adversaryBeforeLines = fixture.adversaryText.split('\n');
    const adversaryAfterLines = readFileSync(fixture.adversaryPath, 'utf8').split('\n');
    expect(adversaryAfterLines).toHaveLength(adversaryBeforeLines.length);
    adversaryAfterLines.forEach((line, index) => {
      if (line !== adversaryBeforeLines[index]) {
        expect(line).toMatch(/^ {4}"strength": [123],?$/);
      }
    });

    // Every strength is still in the validated range.
    for (const strength of [...Object.values(written.spirit), ...written.adversaries.map((entry) => entry.strength)]) {
      expect([1, 2, 3]).toContain(strength);
    }

    // The written data is balanced: a dry run now reports no changes.
    const verify = runCli(['--data-dir', fixture.dir]);
    expect(verify.status).toBe(BALANCE_EXIT_CODES.balanced);
    expect(verify.stdout).toContain('No changes needed');
  });

  it('is idempotent: a second --write touches neither content nor mtime', () => {
    const fixture = makeFixture();
    expect(runCli(['--data-dir', fixture.dir, '--write']).status).toBe(BALANCE_EXIT_CODES.balanced);
    const balancedSpirit = readFileSync(fixture.spiritPath, 'utf8');
    const balancedAdversaries = readFileSync(fixture.adversaryPath, 'utf8');
    ageFiles(fixture);
    const mtimes = mtimesOf(fixture);

    const rerun = runCli(['--data-dir', fixture.dir, '--write']);

    expect(rerun.status).toBe(BALANCE_EXIT_CODES.balanced);
    expect(rerun.stdout).toContain('No changes needed');
    expect(readFileSync(fixture.spiritPath, 'utf8')).toBe(balancedSpirit);
    expect(readFileSync(fixture.adversaryPath, 'utf8')).toBe(balancedAdversaries);
    expect(mtimesOf(fixture)).toEqual(mtimes);
  });
});

describe('rising-strength-balance CLI — infeasible and usage errors', () => {
  it('exits with the distinct infeasible code and names the first failing rank', () => {
    const fixture = makeFixture();
    ageFiles(fixture);
    const mtimes = mtimesOf(fixture);

    const run = runCli(['--data-dir', fixture.dir, '--target-total', '999']);

    expect(run.status).toBe(BALANCE_EXIT_CODES.infeasible);
    expect(run.stdout).toContain('Infeasible');
    expect(run.stdout).toContain('First unsatisfiable priority rank: 1 (deck-totals)');
    expect(readFileSync(fixture.spiritPath, 'utf8')).toBe(fixture.spiritText);
    expect(mtimesOf(fixture)).toEqual(mtimes);
  });

  it('rejects an invalid --target-total with the usage code', () => {
    const fixture = makeFixture();

    const run = runCli(['--data-dir', fixture.dir, '--target-total', 'many']);

    expect(run.status).toBe(BALANCE_EXIT_CODES.usage);
    expect(run.stderr).toContain('--target-total');
    expect(run.stderr).toContain('positive integer');
  });

  it('reports a missing data directory as a usage/input error', () => {
    const run = runCli(['--data-dir', join(tmpdir(), 'rising-strength-balance-does-not-exist')]);

    expect(run.status).toBe(BALANCE_EXIT_CODES.usage);
    expect(run.stderr).toContain('cannot read');
  });
});

describe('rising-strength-balance CLI — wiring and documentation', () => {
  it('is bound to the balance:strength npm script', () => {
    const pkg = JSON.parse(readFileSync(join(REPOSITORY_ROOT, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };

    expect(pkg.scripts['balance:strength']).toBe('tsx scripts/rising-strength-balance.ts');
  });

  it('documents the command, its flags and the exit-code contract in the README', () => {
    const readme = readFileSync(join(REPOSITORY_ROOT, 'README.md'), 'utf8');

    expect(readme).toContain('### Balance tooling');
    expect(readme).toContain('npm run balance:strength');
    for (const flag of ['--write', '--target-total', '--json', '--data-dir']) {
      expect(readme).toContain(flag);
    }
    expect(readme).toContain('spirit-strengths.json');
    expect(readme).toContain('adversaries.json');
    for (const code of Object.values(BALANCE_EXIT_CODES)) {
      expect(readme).toContain(`| \`${code}\` |`);
    }
  });
});
