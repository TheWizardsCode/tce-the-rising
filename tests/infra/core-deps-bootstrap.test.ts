/**
 * `scripts/bootstrap-core-deps.mjs` — the core-submodule dependency repair
 * (RISE-0MXHFB4M2003POUI).
 *
 * `core` is a submodule whose `node_modules` lives outside git (ignored by
 * core/.gitignore). An `npm install` run inside a *worktree's* `core`
 * directory corrupts the framework-materialised link into the documented
 * broken shape: a directory holding only `.vite/`, `.vite-temp/` and a
 * self-referential `node_modules -> <core>/node_modules` link. That broken
 * main-checkout tree is then inherited by every worktree (the bootstrap links
 * `<worktree>/core/node_modules` to the main checkout's copy), so `cwd=core`
 * cannot resolve core's own dependencies.
 *
 * These tests pin the repair contract with temp-directory fixtures only (no
 * real engine install, no network):
 *   - the broken self-link is detected and repaired into a per-entry link
 *     farm (local `.vite*` caches stay local; `.bin` and `@scope` entries are
 *     materialised correctly);
 *   - a healthy tree is a no-op (second run changes nothing, exits 0);
 *   - a linked worktree target is refused without creating `core/node_modules`
 *     there, naming the main-checkout command;
 *   - verification fails closed when a declared dependency is missing, and no
 *     discoverable engine install yields an actionable `npm ci` message;
 *   - engine discovery follows the documented order (env -> core origin
 *     `file://` -> sibling `../Tableau-Card-Engine`).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const SCRIPT = path.join(REPO_ROOT, 'scripts', 'bootstrap-core-deps.mjs');

const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rise-core-deps-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function writeJson(filePath: string, value: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

/** Create a fake engine checkout whose node_modules holds from the given package names. */
function makeEngine(containerDir: string, opts: { omit?: string[]; name?: string } = {}): string {
  const engineRoot = path.join(containerDir, opts.name ?? 'Tableau-Card-Engine');
  const nodeModules = path.join(engineRoot, 'node_modules');
  const packages: Record<string, string> = {
    foo: '1.0.0',
    vitest: '1.0.0',
    '@scope/bar': '1.0.0',
  };
  for (const [name, version] of Object.entries(packages)) {
    if (opts.omit?.includes(name)) continue;
    const pkgDir = path.join(nodeModules, ...name.split('/'));
    writeJson(path.join(pkgDir, 'package.json'), { name, version });
    if (name === 'vitest') {
      fs.writeFileSync(path.join(pkgDir, 'vitest.mjs'), '#!/usr/bin/env node\n');
    }
  }
  fs.mkdirSync(path.join(nodeModules, '.bin'), { recursive: true });
  fs.writeFileSync(path.join(nodeModules, '.bin', 'vitest'), '#!/usr/bin/env node\n');
  return engineRoot;
}

/** Create a fake game repo root with core's declared dependencies (22-like mix incl. a scope). */
function makeGameRepo(containerDir: string): string {
  const repoRoot = path.join(containerDir, 'tce-game');
  writeJson(path.join(repoRoot, 'core', 'package.json'), {
    name: 'tce-core',
    version: '0.0.0',
    dependencies: { foo: '1.0.0' },
    devDependencies: { vitest: '1.0.0', '@scope/bar': '1.0.0' },
  });
  return repoRoot;
}

/** Reproduce the documented corruption: local caches plus a self-referential node_modules link. */
function corruptCoreNodeModules(repoRoot: string): string {
  const nodeModules = path.join(repoRoot, 'core', 'node_modules');
  fs.mkdirSync(path.join(nodeModules, '.vite', 'deps'), { recursive: true });
  fs.mkdirSync(path.join(nodeModules, '.vite-temp'), { recursive: true });
  fs.writeFileSync(path.join(nodeModules, '.vite', 'deps', 'cache.bin'), 'local-cache');
  fs.symlinkSync(nodeModules, path.join(nodeModules, 'node_modules'));
  return nodeModules;
}

/**
 * Hermetic environment for fixture git commands and the script under test.
 *
 * The implement finish gate exports `GIT_INDEX_FILE` pointing at its temporary
 * would-be-commit index. A fixture git command that inherits it stages into
 * the gate's index, which invalidates the gate evidence (tree/index mismatch).
 * Scrub every repository-override variable so fixtures operate only on their
 * own temp repositories.
 */
function hermeticEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
  };
  for (const key of [
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_INDEX_FILE',
    'GIT_COMMON_DIR',
    'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES',
    'GIT_CONFIG',
    'GIT_CONFIG_GLOBAL',
    'GIT_CONFIG_SYSTEM',
    'CORE_DEPS_SOURCE',
  ]) {
    delete env[key];
  }
  return env;
}

function runBootstrap(
  repoRoot: string,
  env: Record<string, string | undefined> = {},
  extraArgs: string[] = [],
): { status: number | null; stdout: string; stderr: string; output: string } {
  const childEnv: NodeJS.ProcessEnv = hermeticEnv();
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete childEnv[key];
    else childEnv[key] = value;
  }
  const result = spawnSync(
    process.execPath,
    [SCRIPT, '--repo-root', repoRoot, ...extraArgs],
    { cwd: repoRoot, encoding: 'utf8', env: childEnv },
  );
  const stdout = result.stdout ?? '';
  const stderr = result.stderr ?? '';
  return { status: result.status, stdout, stderr, output: `${stdout}\n${stderr}` };
}

function git(cwd: string, args: string[]): string {
  const res = spawnSync(
    'git',
    ['-C', cwd, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Test', ...args],
    { encoding: 'utf8', env: hermeticEnv() },
  );
  if (res.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${res.stdout}\n${res.stderr}`);
  }
  return res.stdout.trim();
}

function snapshotTree(dir: string): Record<string, string> {
  const snapshot: Record<string, string> = {};
  for (const name of fs.readdirSync(dir).sort()) {
    const entry = path.join(dir, name);
    const st = fs.lstatSync(entry);
    const kind = st.isSymbolicLink()
      ? `symlink:${fs.readlinkSync(entry)}`
      : st.isDirectory()
        ? 'dir'
        : 'file';
    snapshot[name] = `${kind}:${st.mtimeMs}`;
  }
  return snapshot;
}

describe('bootstrap-core-deps: detection and repair', () => {
  it('repairs the broken self-link into a per-entry link farm, preserving local caches', () => {
    const tmp = makeTmpDir();
    const engine = makeEngine(tmp);
    const repo = makeGameRepo(tmp);
    const nodeModules = corruptCoreNodeModules(repo);

    const res = runBootstrap(repo, { CORE_DEPS_SOURCE: engine });

    expect(res.status).toBe(0);
    expect(res.output).toContain('broken self-link detected');
    expect(res.output).toContain('repaired');

    // The directory itself is a real directory (not a whole-tree symlink), and
    // the self-referential inner link is gone.
    const nmStat = fs.lstatSync(nodeModules);
    expect(nmStat.isDirectory()).toBe(true);
    expect(nmStat.isSymbolicLink()).toBe(false);
    expect(fs.existsSync(path.join(nodeModules, 'node_modules'))).toBe(false);

    // Declared dependencies resolve and each entry is a per-entry symlink into
    // the engine install (including scoped packages as real dirs + pkg links).
    expect(fs.existsSync(path.join(nodeModules, 'vitest', 'vitest.mjs'))).toBe(true);
    expect(fs.existsSync(path.join(nodeModules, 'foo', 'package.json'))).toBe(true);
    expect(fs.existsSync(path.join(nodeModules, '@scope', 'bar', 'package.json'))).toBe(true);
    expect(fs.lstatSync(path.join(nodeModules, 'foo')).isSymbolicLink()).toBe(true);
    expect(fs.readlinkSync(path.join(nodeModules, 'foo'))).toBe(
      path.join(engine, 'node_modules', 'foo'),
    );
    expect(fs.lstatSync(path.join(nodeModules, '@scope')).isSymbolicLink()).toBe(false);
    expect(fs.lstatSync(path.join(nodeModules, '@scope', 'bar')).isSymbolicLink()).toBe(true);

    // `.bin` is linked as a whole directory.
    expect(fs.lstatSync(path.join(nodeModules, '.bin')).isSymbolicLink()).toBe(true);
    expect(fs.existsSync(path.join(nodeModules, '.bin', 'vitest'))).toBe(true);

    // Local cache directories stay local and untouched.
    expect(fs.readFileSync(path.join(nodeModules, '.vite', 'deps', 'cache.bin'), 'utf8')).toBe(
      'local-cache',
    );
    expect(fs.lstatSync(path.join(nodeModules, '.vite')).isSymbolicLink()).toBe(false);
    expect(fs.existsSync(path.join(nodeModules, '.vite-temp'))).toBe(true);
  });

  it('treats a healthy tree as a no-op: a second run changes nothing and exits 0', () => {
    const tmp = makeTmpDir();
    const engine = makeEngine(tmp);
    const repo = makeGameRepo(tmp);
    const nodeModules = corruptCoreNodeModules(repo);

    expect(runBootstrap(repo, { CORE_DEPS_SOURCE: engine }).status).toBe(0);
    const before = snapshotTree(nodeModules);
    const dirMtimeBefore = fs.statSync(nodeModules).mtimeMs;

    const second = runBootstrap(repo, { CORE_DEPS_SOURCE: engine });

    expect(second.status).toBe(0);
    expect(second.output).toContain('already healthy');
    expect(snapshotTree(nodeModules)).toEqual(before);
    expect(fs.statSync(nodeModules).mtimeMs).toBe(dirMtimeBefore);
  });

  it('replaces a whole-directory self-link (`core/node_modules -> core/node_modules`)', () => {
    const tmp = makeTmpDir();
    const engine = makeEngine(tmp);
    const repo = makeGameRepo(tmp);
    const coreDir = path.join(repo, 'core');
    const nodeModules = path.join(coreDir, 'node_modules');
    fs.symlinkSync(nodeModules, nodeModules);

    const res = runBootstrap(repo, { CORE_DEPS_SOURCE: engine });

    expect(res.status).toBe(0);
    expect(res.output).toContain('is a symlink');
    expect(res.output).toContain('self-referential');
    expect(fs.lstatSync(nodeModules).isSymbolicLink()).toBe(false);
    expect(fs.existsSync(path.join(nodeModules, 'vitest', 'vitest.mjs'))).toBe(true);
  });
});

describe('bootstrap-core-deps: engine discovery order', () => {
  it('discovers the engine from core origin when it is a file:// URL', () => {
    const tmp = makeTmpDir();
    const engine = makeEngine(tmp);
    const repo = makeGameRepo(tmp);
    const coreDir = path.join(repo, 'core');
    git(coreDir, ['init', '-q']);
    git(coreDir, ['remote', 'add', 'origin', `file://${engine}`]);
    corruptCoreNodeModules(repo);

    const res = runBootstrap(repo);

    expect(res.status).toBe(0);
    expect(res.output).toContain('core origin');
    expect(fs.existsSync(path.join(repo, 'core', 'node_modules', 'vitest', 'vitest.mjs'))).toBe(
      true,
    );
  });

  it('falls back to the sibling ../Tableau-Card-Engine checkout', () => {
    const tmp = makeTmpDir();
    makeEngine(tmp); // creates <tmp>/Tableau-Card-Engine
    const repo = makeGameRepo(tmp);
    corruptCoreNodeModules(repo);

    const res = runBootstrap(repo);

    expect(res.status).toBe(0);
    expect(res.output).toContain('sibling checkout');
    expect(fs.existsSync(path.join(repo, 'core', 'node_modules', 'vitest', 'vitest.mjs'))).toBe(
      true,
    );
  });

  it('treats CORE_DEPS_SOURCE as authoritative (no silent borrow from other sources)', () => {
    const tmp = makeTmpDir();
    makeEngine(tmp); // healthy sibling exists, but explicit source is incomplete
    makeEngine(tmp, { name: 'broken-engine', omit: ['@scope/bar'] });
    const repo = makeGameRepo(tmp);
    corruptCoreNodeModules(repo);

    const res = runBootstrap(repo, { CORE_DEPS_SOURCE: path.join(tmp, 'broken-engine') });

    expect(res.status).not.toBe(0);
    expect(res.output).toContain('@scope/bar');
  });
});

describe('bootstrap-core-deps: worktree refusal', () => {
  it('refuses a linked worktree target, creates no node_modules there, and names the main-checkout command', () => {
    const tmp = makeTmpDir();
    const engine = makeEngine(tmp);
    const repo = makeGameRepo(tmp);
    git(repo, ['init', '-q']);
    git(repo, ['add', '.']);
    git(repo, ['commit', '-q', '-m', 'init']);
    const worktree = path.join(tmp, 'linked-worktree');
    git(repo, ['worktree', 'add', '-q', worktree, '-b', 'feature']);

    const res = runBootstrap(worktree, { CORE_DEPS_SOURCE: engine });

    expect(res.status).not.toBe(0);
    expect(res.output).toContain('linked worktree');
    expect(res.output).toContain('npm run core:deps');
    expect(res.output).toContain(repo);
    expect(fs.existsSync(path.join(worktree, 'core', 'node_modules'))).toBe(false);
    expect(fs.existsSync(path.join(repo, 'core', 'node_modules'))).toBe(false);
  });
});

describe('bootstrap-core-deps: fail-closed verification', () => {
  it('fails closed when a declared dependency is missing from the engine install', () => {
    const tmp = makeTmpDir();
    const engine = makeEngine(tmp, { omit: ['@scope/bar'] });
    const repo = makeGameRepo(tmp);
    const nodeModules = corruptCoreNodeModules(repo);

    const res = runBootstrap(repo, { CORE_DEPS_SOURCE: engine });

    expect(res.status).not.toBe(0);
    expect(res.output).toContain('missing declared dependencies');
    expect(res.output).toContain('@scope/bar');
    // Fail closed before mutation: the broken tree is left as-is rather than
    // half-repaired.
    expect(fs.lstatSync(path.join(nodeModules, 'node_modules')).isSymbolicLink()).toBe(true);
  });

  it('fails closed on an incomplete tree when no engine install is discoverable, naming npm ci', () => {
    const tmp = makeTmpDir();
    const repo = makeGameRepo(tmp);
    const nodeModules = path.join(repo, 'core', 'node_modules');
    writeJson(path.join(nodeModules, 'foo', 'package.json'), { name: 'foo', version: '1.0.0' });

    const res = runBootstrap(repo);

    expect(res.status).not.toBe(0);
    expect(res.output).toContain('incomplete tree');
    expect(res.output).toContain('@scope/bar');
    expect(res.output).toContain('vitest');
    expect(res.output).toContain('npm ci');
    expect(res.output).toContain('CORE_DEPS_SOURCE');
  });
});
