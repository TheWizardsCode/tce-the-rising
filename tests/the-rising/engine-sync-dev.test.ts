/**
 * Dev-time engine sync wiring (RISE-0MW19AROF0035FRH).
 *
 * `npm run dev` must compose the **latest engine `dev` tip** instead of
 * whatever `./core` happens to be on disk. The policy itself is engine-owned
 * (`core/scripts/engine-sync.mjs` — invoked as `npm run engine:sync`); this
 * game repo only wires it into the dev entry point, so the contract asserted
 * here is the *wiring*: the `package.json` scripts and the `.gitmodules`
 * tracked branch that make `git submodule update --remote` resolve `dev`
 * explicitly rather than relying on the remote's default `HEAD`.
 *
 * The behaviour of the sync command itself is covered by the
 * throwaway-repository suite at the bottom of this file: each test builds a
 * real game repository whose `core` submodule tracks a local "engine remote",
 * then executes the *packaged* `engine:sync` command parsed out of
 * `package.json`. That covers the three behaviours the dev entry point depends
 * on (advance, dirty refusal, offline fallback) without launching Vite and
 * without touching this repository's own `core` checkout — the engine's full
 * matrix stays in `core/tests/scripts/engine-sync.test.ts`.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '../..');
const PACKAGE_JSON_PATH = path.join(REPO_ROOT, 'package.json');
const GITMODULES_PATH = path.join(REPO_ROOT, '.gitmodules');

/** The `scripts` block of this repository's `package.json`. */
function readScripts(): Record<string, string> {
  const pkg = JSON.parse(fs.readFileSync(PACKAGE_JSON_PATH, 'utf-8')) as {
    scripts?: Record<string, string>;
  };
  return pkg.scripts ?? {};
}

/**
 * Read a `[submodule "<name>"]` key straight out of `.gitmodules` with git
 * itself, so the assertion is about git's own interpretation of the file
 * rather than about its formatting.
 */
function readSubmoduleConfig(name: string, key: string): string | null {
  const result = spawnSync(
    'git',
    ['config', '-f', GITMODULES_PATH, '--get', `submodule.${name}.${key}`],
    { encoding: 'utf-8' },
  );
  if (result.status !== 0) return null;
  return result.stdout.trim();
}

describe('npm run dev composes the latest engine dev tip', () => {
  it('syncs the engine before starting Vite', () => {
    // `&&` (not `;`) so a refused sync stops the dev server from starting.
    expect(readScripts().dev).toBe('npm run engine:sync && vite --host');
  });

  it('runs the engine-owned sync script rather than a game-repo copy', () => {
    expect(readScripts()['engine:sync']).toBe(
      'node ./core/scripts/engine-sync.mjs sync',
    );
  });

  it('points the sync script at a script that exists, through the ./core submodule', () => {
    // The script travels with the engine checkout; a game repo that copied it
    // (or an uninitialised submodule) breaks `npm run dev`.
    const scriptPath = path.join(REPO_ROOT, 'core', 'scripts', 'engine-sync.mjs');
    expect(fs.existsSync(scriptPath)).toBe(true);
  });

  it('tracks the engine dev branch explicitly, so --remote resolves it', () => {
    expect(readSubmoduleConfig('core', 'path')).toBe('core');
    expect(readSubmoduleConfig('core', 'branch')).toBe('dev');
  });
});

/**
 * `node ./core/scripts/engine-sync.mjs sync` parsed into `[script, ...args]`.
 * The dev entry point runs exactly this command, so the behaviour tests run it
 * too — a script that `npm run dev` cannot execute is a dev-loop failure.
 */
function engineSyncCommand(): { script: string; args: string[] } {
  const command = readScripts()['engine:sync'];
  const parts = command.split(/\s+/);
  expect(parts[0]).toBe('node');
  return { script: parts[1], args: parts.slice(2) };
}

/**
 * Environment for the throwaway repositories: isolated git config (no
 * developer `core.hooksPath`/identity), no credential prompt, and
 * `protocol.file.allow=always` so the local "engine remote" can be cloned as a
 * submodule (git ≥ 2.38 blocks the file transport for submodules by default).
 */
function gitEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: process.env.HOME ?? os.tmpdir(),
    TMPDIR: process.env.TMPDIR ?? os.tmpdir(),
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_SYSTEM: '/dev/null',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'protocol.file.allow',
    GIT_CONFIG_VALUE_0: 'always',
    GIT_TERMINAL_PROMPT: '0',
    GIT_AUTHOR_NAME: 'Engine Sync Test',
    GIT_AUTHOR_EMAIL: 'engine-sync@example.invalid',
    GIT_COMMITTER_NAME: 'Engine Sync Test',
    GIT_COMMITTER_EMAIL: 'engine-sync@example.invalid',
    // A developer proxy would mask the offline case (127.0.0.1:1).
    ...overrides,
  };
  for (const key of ['http_proxy', 'https_proxy', 'all_proxy', 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY']) {
    delete env[key];
  }
  return env;
}

function git(cwd: string, args: string[]) {
  return spawnSync('git', args, {
    cwd,
    encoding: 'utf-8',
    env: gitEnv(),
  });
}

/** Run a git command that must succeed; returns trimmed stdout. */
function gitOk(cwd: string, args: string[]): string {
  const result = git(cwd, args);
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr || result.stdout}`);
  }
  return (result.stdout ?? '').trim();
}

function commitAll(repo: string, message: string): void {
  gitOk(repo, ['add', '--all']);
  gitOk(repo, ['commit', '--message', message]);
}

interface SyncRepo {
  /** Temp root holding the "engine remote" and the throwaway game repo. */
  root: string;
  /** The throwaway game repository (the superproject). */
  game: string;
  /** The locally hosted "engine remote" repository (its `dev` branch). */
  engine: string;
}

const tempRoots: string[] = [];

afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

/**
 * Build a game repository whose `core` submodule tracks a local engine remote's
 * `dev` branch — the same shape `npm run dev` meets in this repository.
 *
 * `pinned` adds the `configs/engine-pin.json` file the release process writes;
 * without it the repo is unpinned, which is this repository's current shape
 * (the item explicitly creates no pin). The engine stages the gitlink in both
 * shapes — an unpinned repo just has no pin file to stage alongside it — so
 * both shapes are exercised.
 */
function makeGameRepo({ pinned }: { pinned: boolean } = { pinned: false }): SyncRepo {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rise-engine-sync-'));
  tempRoots.push(root);
  const engine = path.join(root, 'engine');
  const game = path.join(root, 'game');

  fs.mkdirSync(engine, { recursive: true });
  gitOk(engine, ['init', '--initial-branch=dev']);
  fs.writeFileSync(path.join(engine, 'ENGINE.md'), 'engine v1\n');
  // The packaged command (`node ./core/scripts/engine-sync.mjs sync`) executes
  // the script from the *submodule checkout*, so the fake engine remote must
  // ship it: copy the real engine-owned script in (never a game-repo copy —
  // the test consumes this repository's `./core` read-only).
  fs.mkdirSync(path.join(engine, 'scripts'), { recursive: true });
  fs.copyFileSync(
    path.join(REPO_ROOT, 'core', 'scripts', 'engine-sync.mjs'),
    path.join(engine, 'scripts', 'engine-sync.mjs'),
  );
  commitAll(engine, 'engine v1');
  const engineV1 = gitOk(engine, ['rev-parse', 'HEAD']);

  fs.mkdirSync(game, { recursive: true });
  gitOk(game, ['init', '--initial-branch=main']);
  fs.writeFileSync(path.join(game, 'README.md'), 'game\n');
  commitAll(game, 'game initial');
  gitOk(game, ['submodule', 'add', '--branch', 'dev', `file://${engine}`, 'core']);
  if (pinned) {
    fs.mkdirSync(path.join(game, 'configs'), { recursive: true });
    fs.writeFileSync(
      path.join(game, 'configs', 'engine-pin.json'),
      `${JSON.stringify({ sha: engineV1 }, null, 2)}\n`,
    );
  }
  commitAll(game, 'pin engine v1');

  return { root, game, engine };
}

/** Advance the local engine remote's `dev` branch; returns the new tip SHA. */
function advanceEngine(engine: string): string {
  fs.writeFileSync(path.join(engine, 'ENGINE.md'), 'engine v2\n');
  commitAll(engine, 'engine v2');
  return gitOk(engine, ['rev-parse', 'HEAD']);
}

/** Run the packaged `engine:sync` command inside a throwaway game repo. */
function runPackagedSync(game: string) {
  const { script, args } = engineSyncCommand();
  return spawnSync(process.execPath, [script, ...args], {
    cwd: game,
    encoding: 'utf-8',
    env: gitEnv(),
  });
}

/** The trailing JSON report line the sync script writes to stdout. */
function syncReport(stdout: string): Record<string, unknown> {
  return JSON.parse(stdout.trim().split('\n').pop() as string) as Record<string, unknown>;
}

describe('the packaged engine:sync command as npm run dev runs it', () => {
  it('advances ./core to the engine dev tip', () => {
    const { game, engine } = makeGameRepo();
    const before = gitOk(path.join(game, 'core'), ['rev-parse', 'HEAD']);
    const tip = advanceEngine(engine);
    expect(tip).not.toBe(before);

    const result = runPackagedSync(game);

    expect(result.status).toBe(0);
    expect(gitOk(path.join(game, 'core'), ['rev-parse', 'HEAD'])).toBe(tip);
    expect(syncReport(result.stdout)).toMatchObject({ ok: true, updated: true });
  });

  it('leaves the updated gitlink staged for a deliberate engine bump', () => {
    // A pinned repo is the shape the engine stages: one commit records the pin
    // and the gitlink together. It is staged, never committed, so
    // `git checkout -- core` still restores the previous engine.
    const { game, engine } = makeGameRepo({ pinned: true });
    const tip = advanceEngine(engine);

    const result = runPackagedSync(game);

    expect(result.status).toBe(0);
    expect(JSON.parse(fs.readFileSync(path.join(game, 'configs', 'engine-pin.json'), 'utf-8'))).toMatchObject({
      sha: tip,
    });
    const staged = gitOk(game, ['diff', '--cached', '--name-only']).split('\n').sort();
    expect(staged).toEqual(['configs/engine-pin.json', 'core']);
    expect(gitOk(game, ['ls-files', '--stage', 'core'])).toContain(tip);
    // Staged, not committed: HEAD still records the previous engine.
    expect(gitOk(game, ['rev-parse', 'HEAD:core'])).not.toBe(tip);
  });

  it('stages the advanced gitlink but never invents a pin in an unpinned repo', () => {
    // This repository's own shape: no `configs/engine-pin.json`. The engine
    // never invents one, so no pin is staged — but the advanced gitlink **is**
    // staged, so the deliberate engine bump is one ready-to-commit change
    // (RISE-0MW2JZTTS009FFCT).
    const { game, engine } = makeGameRepo();
    const tip = advanceEngine(engine);

    const result = runPackagedSync(game);

    expect(result.status).toBe(0);
    expect(gitOk(path.join(game, 'core'), ['rev-parse', 'HEAD'])).toBe(tip);
    expect(fs.existsSync(path.join(game, 'configs', 'engine-pin.json'))).toBe(false);
    // The gitlink is the only staged path: nothing unstaged is left behind.
    expect(gitOk(game, ['diff', '--cached', '--name-only']).split('\n').sort()).toEqual(['core']);
    expect(gitOk(game, ['diff', '--name-only'])).toBe('');
    // Staged, not committed: HEAD still records the previous engine.
    expect(gitOk(game, ['rev-parse', 'HEAD:core'])).not.toBe(tip);
    expect(syncReport(result.stdout)).toMatchObject({ ok: true, updated: true, pinWritten: false });
  });

  it('refuses to clobber a dirty ./core and exits non-zero', () => {
    const { game, engine } = makeGameRepo();
    const before = gitOk(path.join(game, 'core'), ['rev-parse', 'HEAD']);
    advanceEngine(engine);

    // Local engine work the developer has not committed yet.
    fs.writeFileSync(path.join(game, 'core', 'WIP.md'), 'uncommitted engine edit\n');

    const result = runPackagedSync(game);

    // `npm run dev` is `npm run engine:sync && vite --host`, so this non-zero
    // exit is what stops the dev server starting against a half-synced engine.
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('refusing to sync (never clobber)');
    // Nothing moved and nothing was staged.
    expect(gitOk(path.join(game, 'core'), ['rev-parse', 'HEAD'])).toBe(before);
    expect(fs.readFileSync(path.join(game, 'core', 'WIP.md'), 'utf-8')).toContain(
      'uncommitted engine edit',
    );
    expect(gitOk(game, ['diff', '--cached', '--name-only'])).toBe('');
  });

  it('warns and keeps the current checkout when the engine remote is unreachable', () => {
    const { game, engine } = makeGameRepo();
    const before = gitOk(path.join(game, 'core'), ['rev-parse', 'HEAD']);
    advanceEngine(engine);
    // Point the submodule's own remote at a closed local port: the fetch fails
    // immediately with git's "unable to access" error rather than hanging on a
    // real network, and no DNS or proxy is involved.
    gitOk(path.join(game, 'core'), [
      'remote',
      'set-url',
      'origin',
      'https://127.0.0.1:1/engine.git',
    ]);

    const result = runPackagedSync(game);

    // The dev server must still start offline: a warning, not a failure.
    expect(result.status).toBe(0);
    expect(`${result.stdout}${result.stderr}`).toContain('remote unreachable');
    expect(gitOk(path.join(game, 'core'), ['rev-parse', 'HEAD'])).toBe(before);
    expect(gitOk(game, ['status', '--porcelain'])).toBe('');
    expect(syncReport(result.stdout)).toMatchObject({ ok: true, updated: false });
  });
});
