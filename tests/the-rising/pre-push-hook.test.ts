/**
 * Dev-push pre-push hook contract (RISE-0MVSS1KVV002TJUL).
 *
 * The tracked `.githooks/pre-push` is the repository's only *integration*
 * full-suite checkpoint: `implement.py finish` validates changed scope, and the
 * full suite first runs on a push to `dev`/`main` (SA-0MVECQUGF0064U81).
 * These tests execute the real hook end-to-end inside throwaway git
 * repositories with a fake `skill/test/scripts/run_tests.py` that records how
 * it was invoked and exits with a configurable code, so every assertion is
 * about observable behaviour of the hook (which refs gate, ordering,
 * bypasses, runner resolution, exit codes, cache evidence) rather than about
 * the hook's source text.
 *
 * The canonical framework contract this mirrors lives in SorraAgents
 * (`tests/test_pre_push_test_gate.py`); the cache-evidence bridge (AC4) is the
 * worktree → main-checkout cache mirror that `implement.py finish` relies on
 * (SA-0MVTFMB7K002Y1F3).
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const HOOK_PATH = path.resolve(__dirname, '../../.githooks/pre-push');

/**
 * A fake test runner: records its argv into the file named by `$RUNNER_MARKER`
 * and exits with `$SUITE_EXIT`. When `$CACHE_ENTRY_NAME` is set it also writes
 * a plausible cache entry under `<cwd>/.worklog/cache/<name>` so the hook's
 * main-checkout mirror can be asserted without running the real suite.
 */
const FAKE_RUNNER = `#!/usr/bin/env python3
import os
import sys
from pathlib import Path

marker = os.environ.get("RUNNER_MARKER")
if marker:
    with open(marker, "a", encoding="utf-8") as f:
        f.write(" ".join(sys.argv[1:]) + "\\n")

entry = os.environ.get("CACHE_ENTRY_NAME")
if entry:
    cache = Path(os.environ.get("CACHE_DIR_OVERRIDE") or (Path.cwd() / ".worklog" / "cache"))
    (cache / entry).mkdir(parents=True, exist_ok=True)
    (cache / entry / "metadata.json").write_text('{"version": 1, "exit_code": 0}', encoding="utf-8")

sys.exit(int(os.environ.get("SUITE_EXIT", "0")))
`;

interface Harness {
  /** Root temp dir holding the repo, the fake HOME and the marker file. */
  root: string;
  /** The repository whose hook is executed. */
  repo: string;
  /** The main checkout of the repository (equal to `repo` for a plain repo). */
  main: string;
  /** File the fake runner appends its argv to. */
  marker: string;
  /** A HOME with no framework skills installed. */
  home: string;
}

function run(
  cwd: string,
  bin: string,
  args: string[],
  env: NodeJS.ProcessEnv = {},
): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(bin, args, {
    cwd,
    env: {
      PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
      // Keep git away from the developer's real config so a local
      // `core.hooksPath` or `init.defaultBranch` cannot influence a test.
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null',
      ...env,
    },
    encoding: 'utf8',
    input: '',
  });
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function git(cwd: string, ...args: string[]): string {
  const result = run(cwd, 'git', args);
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed in ${cwd}: ${result.stderr}`);
  }
  return result.stdout;
}

/** Create a plain git repo with one commit and the tracked hook installed. */
function makeRepo(
  options: { withRunner?: boolean; hookCopied?: boolean } = {},
): Harness {
  const { withRunner = true } = options;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rise-pre-push-'));
  const repo = path.join(root, 'repo');
  const home = path.join(root, 'home');
  const marker = path.join(root, 'runner-marker.txt');
  fs.mkdirSync(repo, { recursive: true });
  fs.mkdirSync(home, { recursive: true });

  git(repo, 'init', '-q', '--initial-branch=dev');
  git(repo, 'config', 'user.email', 'test@example.com');
  git(repo, 'config', 'user.name', 'Test');
  fs.writeFileSync(path.join(repo, 'README.md'), '# fixture\n');
  git(repo, 'add', 'README.md');
  git(repo, 'commit', '-q', '-m', 'initial');

  installHook(repo);
  if (withRunner) installFakeRunner(repo);

  return { root, repo, main: repo, marker, home };
}

/**
 * Copy the tracked hook into a checkout's `.git/hooks` — the hook is executed
 * by path, so a linked worktree borrows the main checkout's copy.
 */
function installHook(checkout: string): void {
  const hooksDir = path.join(checkout, '.git', 'hooks');
  fs.mkdirSync(hooksDir, { recursive: true });
  const destination = path.join(hooksDir, 'pre-push');
  fs.copyFileSync(HOOK_PATH, destination);
  fs.chmodSync(destination, 0o755);
}

function installFakeRunner(repo: string): void {
  const runner = path.join(repo, 'skill', 'test', 'scripts', 'run_tests.py');
  fs.mkdirSync(path.dirname(runner), { recursive: true });
  fs.writeFileSync(runner, FAKE_RUNNER);
  fs.chmodSync(runner, 0o755);
}

/**
 * Add a linked worktree to *harness* (as `implement.py start` does) with its
 * own repo-local fake runner, and return its path. Hooks for a linked worktree
 * are executed from the common `.git/hooks`, so the main copy is what runs —
 * which is exactly the layout under test: the worktree only supplies the
 * *checked-out tree* the gate tests.
 */
function addWorktree(harness: Harness, name = 'linked-worktree'): string {
  const worktree = path.join(harness.root, name);
  git(harness.repo, 'worktree', 'add', '-q', '-b', `wl-${name}`, worktree);
  installFakeRunner(worktree);
  return worktree;
}

/**
 * Run the hook in *harness* with `stdinText` exactly as git feeds it:
 * `<local_ref> <local_sha> <remote_ref> <remote_sha>` per pushed ref.
 */
function runHook(
  harness: Harness,
  stdinText: string,
  options: {
    cwd?: string;
    suiteExit?: number;
    env?: NodeJS.ProcessEnv;
    cacheEntryName?: string;
  } = {},
): { status: number | null; stdout: string; stderr: string } {
  const hook = path.join(harness.repo, '.git', 'hooks', 'pre-push');
  const result = spawnSync('sh', [hook], {
    cwd: options.cwd ?? harness.repo,
    input: stdinText,
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
      HOME: harness.home,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null',
      // Neutralise the gates this item does not change.
      BRANCH_POLICY_SKIP: '1',
      CONTEXT_BUDGET_SKIP: '1',
      WORKLOG_SKIP_PRE_PUSH: '1',
      RUNNER_MARKER: harness.marker,
      SUITE_EXIT: String(options.suiteExit ?? 0),
      ...(options.cacheEntryName ? { CACHE_ENTRY_NAME: options.cacheEntryName } : {}),
      ...options.env,
    },
  });
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function runnerInvocations(harness: Harness): string[] {
  if (!fs.existsSync(harness.marker)) return [];
  return fs
    .readFileSync(harness.marker, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '');
}

const DEV_PUSH = 'refs/heads/wl-x 1111111111111111111111111111111111111111 refs/heads/dev 0000000000000000000000000000000000000000\n';
const MAIN_PUSH = 'refs/heads/dev 2222222222222222222222222222222222222222 refs/heads/main 3333333333333333333333333333333333333333\n';
const FEATURE_PUSH = 'refs/heads/wl-x 4444444444444444444444444444444444444444 refs/heads/wl-x 5555555555555555555555555555555555555555\n';
const DELETION = ' (delete) 0000000000000000000000000000000000000000 refs/heads/dev 6666666666666666666666666666666666666666\n';

let harness: Harness;

beforeEach(() => {
  harness = makeRepo();
});

afterEach(() => {
  fs.rmSync(harness.root, { recursive: true, force: true });
});

describe('full-suite gate on dev/main pushes (AC1)', () => {
  it('runs the full scope for a dev push', () => {
    const result = runHook(harness, DEV_PUSH);

    expect(result.status).toBe(0);
    const invocations = runnerInvocations(harness);
    expect(invocations).toHaveLength(1);
    expect(invocations[0]).toContain('--scope full');
    expect(invocations[0]).toContain('--strict-git-env');
  });

  it('runs the full scope for a main push', () => {
    const result = runHook(harness, MAIN_PUSH);

    expect(result.status).toBe(0);
    expect(runnerInvocations(harness)[0]).toContain('--scope full');
  });

  it('runs the gate once for a multi-ref push containing dev', () => {
    const result = runHook(
      harness,
      `${FEATURE_PUSH}refs/heads/wl-y 7777777777777777777777777777777777777777 refs/heads/dev 8888888888888888888888888888888888888888\n`,
    );

    expect(result.status).toBe(0);
    expect(runnerInvocations(harness)).toHaveLength(1);
    expect(runnerInvocations(harness)[0]).toContain('--scope full');
  });

  it('pins the project root to the pushed tree', () => {
    runHook(harness, DEV_PUSH);

    expect(runnerInvocations(harness)[0]).toContain(`--project-root ${harness.repo}`);
  });

  it('passes no separate timeout to the runner (AC5)', () => {
    runHook(harness, DEV_PUSH);

    const invocation = runnerInvocations(harness)[0];
    expect(invocation).not.toContain('--timeout');
  });

  it('blocks the push and surfaces the output when the suite fails', () => {
    const result = runHook(harness, DEV_PUSH, { suiteExit: 1 });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Full test suite failed');
    expect(result.stderr).toContain('TEST_SCOPE_SKIP=1');
  });

  it('blocks the push when the runner itself errors', () => {
    const result = runHook(harness, DEV_PUSH, { suiteExit: 2 });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Full test suite failed');
  });
});

describe('pushes that are not gated (AC2)', () => {
  it('does not run the suite for a feature-branch push', () => {
    const result = runHook(harness, FEATURE_PUSH);

    expect(result.status).toBe(0);
    expect(runnerInvocations(harness)).toEqual([]);
  });

  it('does not run the suite for a refs/worklog/data-only push', () => {
    const result = runHook(
      harness,
      'refs/worklog/data 9999999999999999999999999999999999999999 refs/worklog/data 0000000000000000000000000000000000000000\n',
    );

    expect(result.status).toBe(0);
    expect(runnerInvocations(harness)).toEqual([]);
  });

  it('does not run the suite for a ref deletion', () => {
    const result = runHook(harness, DELETION);

    expect(result.status).toBe(0);
    expect(runnerInvocations(harness)).toEqual([]);
  });

  it('does not run the suite when stdin carries no refs', () => {
    const result = runHook(harness, '');

    expect(result.status).toBe(0);
    expect(runnerInvocations(harness)).toEqual([]);
  });
});

describe('bypasses (AC3)', () => {
  it('TEST_SCOPE_SKIP=1 skips the gate for a dev push', () => {
    const result = runHook(harness, DEV_PUSH, { env: { TEST_SCOPE_SKIP: '1' } });

    expect(result.status).toBe(0);
    expect(runnerInvocations(harness)).toEqual([]);
  });

  it('WORKLOG_SKIP_PRE_PUSH=1 does not skip the gate', () => {
    const result = runHook(harness, DEV_PUSH, {
      env: { WORKLOG_SKIP_PRE_PUSH: '1' },
    });

    expect(result.status).toBe(0);
    expect(runnerInvocations(harness)).toHaveLength(1);
  });
});

describe('runner resolution (AC1, AC3)', () => {
  it('fails closed with a remedy when no runner exists', () => {
    const bare = makeRepo({ withRunner: false });

    try {
      const result = runHook(bare, DEV_PUSH);

      expect(result.status).toBe(1);
      expect(result.stderr).toContain('run_tests.py');
      expect(result.stderr).toContain('TEST_SCOPE_SKIP=1');
    } finally {
      fs.rmSync(bare.root, { recursive: true, force: true });
    }
  });

  it('falls back to the installed global runner when the repo has none', () => {
    const bare = makeRepo({ withRunner: false });
    const globalRunner = path.join(
      bare.home,
      '.pi',
      'agent',
      'skills',
      'test',
      'scripts',
      'run_tests.py',
    );
    fs.mkdirSync(path.dirname(globalRunner), { recursive: true });
    fs.writeFileSync(globalRunner, FAKE_RUNNER);
    fs.chmodSync(globalRunner, 0o755);

    try {
      const result = runHook(bare, DEV_PUSH);

      expect(result.status).toBe(0);
      expect(runnerInvocations(bare)[0]).toContain('--scope full');
    } finally {
      fs.rmSync(bare.root, { recursive: true, force: true });
    }
  });
});

describe('the checked-out tree versus the pushed ref', () => {
  it('warns when the pushed ref is not the checked-out commit', () => {
    const other = 'a'.repeat(40);

    const result = runHook(
      harness,
      `refs/heads/wl-x ${other} refs/heads/dev 0000000000000000000000000000000000000000\n`,
    );

    expect(result.status).toBe(0);
    expect(result.stderr).toContain('is not the ref being pushed to dev/main');
    expect(runnerInvocations(harness)).toHaveLength(1);
  });

  it('does not warn when the pushed ref is the checked-out commit', () => {
    const head = git(harness.repo, 'rev-parse', 'HEAD').trim();

    const result = runHook(
      harness,
      `refs/heads/wl-x ${head} refs/heads/dev 0000000000000000000000000000000000000000\n`,
    );

    expect(result.status).toBe(0);
    expect(result.stderr).not.toContain('is not the ref being pushed');
  });
});

describe('worktree pushes still gate (AC3)', () => {
  it('runs the gate from a linked worktree before the worklog early exit', () => {
    const worktree = addWorktree(harness);

    const result = runHook(harness, DEV_PUSH, {
      cwd: worktree,
      env: { WORKLOG_SKIP_PRE_PUSH: '' },
    });

    expect(result.status).toBe(0);
    expect(runnerInvocations(harness)).toHaveLength(1);
    expect(runnerInvocations(harness)[0]).toContain(`--project-root ${worktree}`);
    // The worklog sync still exits early in a worktree (no local store).
    expect(result.stderr).toContain('linked worktree');
  });
});

describe('cache evidence visible from the main checkout (AC4)', () => {
  it('mirrors the gate run cache entry into the main checkout cache', () => {
    const worktree = addWorktree(harness);
    // Both checkouts resolve their cache beside `.worklog`, as in the real
    // repository; the main checkout's cache is empty beforehand.
    fs.mkdirSync(path.join(harness.repo, '.worklog', 'cache'), { recursive: true });
    fs.mkdirSync(path.join(worktree, '.worklog'), { recursive: true });

    const result = runHook(harness, DEV_PUSH, {
      cwd: worktree,
      env: { WORKLOG_SKIP_PRE_PUSH: '' },
      cacheEntryName: 'deadbeefdeadbeefdeadbeefdeadbeef',
    });

    expect(result.status).toBe(0);
    expect(result.stderr).toContain('mirrored gate cache entry');
    expect(
      fs.existsSync(
        path.join(
          harness.repo,
          '.worklog',
          'cache',
          'deadbeefdeadbeefdeadbeefdeadbeef',
          'metadata.json',
        ),
      ),
    ).toBe(true);
  });

  it('never clobbers an existing main-checkout cache entry', () => {
    const worktree = addWorktree(harness);
    const existing = path.join(
      harness.repo,
      '.worklog',
      'cache',
      'deadbeefdeadbeefdeadbeefdeadbeef',
    );
    fs.mkdirSync(existing, { recursive: true });
    fs.writeFileSync(path.join(existing, 'metadata.json'), '{"version": 1, "kept": true}');
    fs.mkdirSync(path.join(worktree, '.worklog'), { recursive: true });

    runHook(harness, DEV_PUSH, {
      cwd: worktree,
      env: { WORKLOG_SKIP_PRE_PUSH: '' },
      cacheEntryName: 'deadbeefdeadbeefdeadbeefdeadbeef',
    });

    expect(fs.readFileSync(path.join(existing, 'metadata.json'), 'utf8')).toContain(
      '"kept": true',
    );
  });
});

describe('author-identity gate (RISE-0MWP3N5OJ006U660 AC3)', () => {
  it('refuses a dev push when the repo-local user.name starts with "-"', () => {
    // The incident's misconfiguration: a mis-parsed `git config --global ...`
    // left the literal value `--global` as this checkout's user.name.
    git(harness.repo, 'config', 'user.name', '--global');

    const result = runHook(harness, DEV_PUSH);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('user.name');
    expect(result.stderr).toContain('--global');
    expect(result.stderr).toContain('git config --local user.name');
    // The identity gate must fire before the expensive suite run.
    expect(runnerInvocations(harness)).toEqual([]);
  });

  it('refuses a dev push when user.name is empty/unset', () => {
    git(harness.repo, 'config', '--unset', 'user.name');

    const result = runHook(harness, DEV_PUSH);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('user.name');
    expect(result.stderr).toContain('git config --local user.name');
    expect(runnerInvocations(harness)).toEqual([]);
  });

  it('runs the existing gates unchanged for a plausible identity', () => {
    const result = runHook(harness, DEV_PUSH);

    expect(result.status).toBe(0);
    expect(runnerInvocations(harness)).toHaveLength(1);
    expect(runnerInvocations(harness)[0]).toContain('--scope full');
  });

  it('checks identity before the full-suite gate (no wasted suite run)', () => {
    git(harness.repo, 'config', 'user.name', '--global');

    const result = runHook(harness, DEV_PUSH);

    expect(result.status).not.toBe(0);
    expect(runnerInvocations(harness)).toEqual([]);
    expect(result.stderr).toMatch(/identity|user\.name/i);
  });

  it('leaves non-gated refs unaffected by the identity gate', () => {
    git(harness.repo, 'config', 'user.name', '--global');

    const feature = runHook(harness, FEATURE_PUSH);
    expect(feature.status).toBe(0);

    const worklog = runHook(
      harness,
      'refs/worklog/data 9999999999999999999999999999999999999999 refs/worklog/data 0000000000000000000000000000000000000000\n',
    );
    expect(worklog.status).toBe(0);

    expect(runnerInvocations(harness)).toEqual([]);
  });
});
