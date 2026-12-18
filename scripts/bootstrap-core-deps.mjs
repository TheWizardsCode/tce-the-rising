#!/usr/bin/env node
/**
 * Repair (or verify) the `core` submodule's `node_modules` in the game repo's
 * main checkout (RISE-0MXHFB4M2003POUI).
 *
 * The corruption this repairs: an `npm install` executed inside a *worktree's*
 * `core` directory replaces the framework-materialised `core/node_modules`
 * link with a self-referential `core/node_modules/node_modules` link and
 * leaves the rest of the tree empty. The worktree bootstrap then inherits that
 * broken tree, so `cwd=core` cannot resolve core's own dependencies.
 *
 * The repair builds a per-entry link farm inside `<repo>/core/node_modules`
 * from an existing engine checkout's install:
 *
 *   - each dependency entry is symlinked individually (`.bin` as a whole
 *     directory; `@scope` directories are real dirs holding per-package
 *     symlinks), so local cache directories (`.vite`, `.vite-temp`) stay
 *     local to this checkout and concurrent worktree runs never share a cache;
 *   - it is idempotent: a healthy tree is a no-op (exit 0, nothing touched);
 *   - it refuses to build inside a linked worktree (the corruption mode);
 *   - it verifies every declared dependency afterwards and fails closed.
 *
 * Discovery order for the engine install:
 *   1. `CORE_DEPS_SOURCE` environment variable (authoritative: an incomplete
 *      explicit source fails closed instead of silently borrowing another);
 *   2. `core`'s `origin` remote when it is a `file://` URL;
 *   3. sibling checkout `<repo>/../Tableau-Card-Engine`.
 *
 * When no usable engine install is discoverable it never runs an install
 * itself: it exits non-zero with an actionable message naming the manual
 * fallback (`npm ci` inside the main checkout's `core`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT_NAME = 'bootstrap-core-deps';
const SIBLING_ENGINE_DIR = 'Tableau-Card-Engine';
const CACHE_PREFIX = '.vite';
const ENV_SOURCE = 'CORE_DEPS_SOURCE';

function parseArgs(argv) {
  const args = { repoRoot: process.cwd(), json: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') {
      args.json = true;
    } else if (arg === '--help' || arg === '-h') {
      args.help = true;
    } else if (arg === '--repo-root') {
      const value = argv[i + 1];
      if (!value) throw new Error('--repo-root requires a directory path');
      args.repoRoot = path.resolve(value);
      i += 1;
    } else if (arg.startsWith('--repo-root=')) {
      args.repoRoot = path.resolve(arg.slice('--repo-root='.length));
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return args;
}

export function declaredDependencies(pkg) {
  const names = new Set();
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies']) {
    const block = pkg && pkg[field];
    if (block && typeof block === 'object') {
      for (const name of Object.keys(block)) names.add(name);
    }
  }
  return [...names].sort();
}

function lstatOrNull(p) {
  try {
    return fs.lstatSync(p);
  } catch {
    return null;
  }
}

function isDirectory(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function dependencyPath(nodeModulesDir, dep) {
  return path.join(nodeModulesDir, ...dep.split('/'));
}

/** Return the declared dependencies whose package metadata does not resolve. */
export function missingDependencies(nodeModulesDir, deps) {
  const missing = [];
  for (const dep of deps) {
    const pkgJson = path.join(dependencyPath(nodeModulesDir, dep), 'package.json');
    try {
      if (!fs.statSync(pkgJson).isFile()) missing.push(dep);
    } catch {
      missing.push(dep);
    }
  }
  return missing;
}

/** Classify `<coreDir>/node_modules` as healthy or one of the broken shapes. */
export function inspectCoreDeps(coreDir, deps) {
  const nm = path.join(coreDir, 'node_modules');
  const st = lstatOrNull(nm);
  if (!st) return { state: 'absent', nodeModules: nm };

  if (st.isSymbolicLink()) {
    const target = fs.readlinkSync(nm);
    const resolved = path.resolve(path.dirname(nm), target);
    return {
      state: 'broken-symlink',
      nodeModules: nm,
      detail: `node_modules is a symlink -> ${target}${resolved === nm ? ' (self-referential)' : ''}`,
    };
  }
  if (!st.isDirectory()) {
    return {
      state: 'broken-shape',
      nodeModules: nm,
      detail: 'node_modules exists but is not a directory',
    };
  }

  const inner = path.join(nm, 'node_modules');
  const innerSt = lstatOrNull(inner);
  if (innerSt) {
    const detail = innerSt.isSymbolicLink()
      ? `node_modules/node_modules -> ${fs.readlinkSync(inner)}`
      : 'node_modules/node_modules exists';
    return { state: 'broken-self-link', nodeModules: nm, detail };
  }

  const missing = missingDependencies(nm, deps);
  if (missing.length > 0) {
    return { state: 'incomplete', nodeModules: nm, missing };
  }
  return { state: 'healthy', nodeModules: nm };
}

/** Scrub inherited repository-override variables so git inspects *cwd*, not a gate's index. */
function gitEnv() {
  const env = { ...process.env };
  for (const key of [
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_INDEX_FILE',
    'GIT_COMMON_DIR',
    'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  ]) {
    delete env[key];
  }
  return env;
}

function gitOutput(cwd, args) {
  try {
    return execFileSync('git', ['-C', cwd, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      env: gitEnv(),
    }).trim();
  } catch {
    return null;
  }
}

/** Detect whether `root` is a linked git worktree and resolve the main checkout. */
export function worktreeInfo(root) {
  const gitDir = gitOutput(root, ['rev-parse', '--git-dir']);
  const commonDir = gitOutput(root, ['rev-parse', '--git-common-dir']);
  if (!gitDir || !commonDir) return { isWorktree: false, mainRoot: root };
  const absGitDir = path.resolve(root, gitDir);
  const absCommonDir = path.resolve(root, commonDir);
  if (absGitDir === absCommonDir) return { isWorktree: false, mainRoot: root };
  return { isWorktree: true, mainRoot: path.dirname(absCommonDir) };
}

function resolveNodeModulesDir(sourceDir) {
  const resolved = path.resolve(sourceDir);
  if (path.basename(resolved) === 'node_modules' && isDirectory(resolved)) {
    return resolved;
  }
  const nested = path.join(resolved, 'node_modules');
  if (isDirectory(nested)) return nested;
  return null;
}

function readCoreOrigin(coreDir) {
  const explicit = gitOutput(coreDir, ['config', '--get', 'remote.origin.url']);
  return explicit || null;
}

function originToPath(origin) {
  if (!origin || !origin.startsWith('file://')) return null;
  try {
    return fileURLToPath(origin);
  } catch {
    return null;
  }
}

/**
 * Discover an engine install that satisfies every declared dependency.
 * Returns `{ nodeModulesDir, source }` or `{ error, attempts }`.
 */
export function discoverEngineInstall(repoRoot, coreDir, deps, env = process.env) {
  const attempts = [];
  const check = (source, dir) => {
    const nm = resolveNodeModulesDir(dir);
    if (!nm) {
      attempts.push({ source, dir, reason: 'no node_modules directory found' });
      return null;
    }
    const missing = missingDependencies(nm, deps);
    if (missing.length > 0) {
      attempts.push({
        source,
        dir: nm,
        reason: `missing declared dependencies: ${missing.join(', ')}`,
      });
      return null;
    }
    return { nodeModulesDir: nm, source };
  };

  const envSource = env[ENV_SOURCE];
  if (envSource) {
    const found = check(`${ENV_SOURCE} (${envSource})`, envSource);
    if (found) return { ...found, attempts };
    return {
      error: `${ENV_SOURCE} is set to "${envSource}" but it is not a usable engine install: ${attempts[0].reason}`,
      attempts,
    };
  }

  const origin = readCoreOrigin(coreDir);
  const originPath = originToPath(origin);
  if (originPath) {
    const found = check(`core origin (${origin})`, originPath);
    if (found) return { ...found, attempts };
  }

  const sibling = path.resolve(repoRoot, '..', SIBLING_ENGINE_DIR);
  const foundSibling = check(`sibling checkout (${sibling})`, sibling);
  if (foundSibling) return { ...foundSibling, attempts };

  return {
    error:
      `no usable engine install discovered (tried ${ENV_SOURCE}, core origin file:// path, ` +
      `and sibling ${sibling}). Set ${ENV_SOURCE}=<engine-checkout> or install core's ` +
      `dependencies manually in the main checkout: cd "${coreDir}" && npm ci`,
    attempts,
  };
}

function removeEntry(p) {
  const st = lstatOrNull(p);
  if (!st) return;
  if (st.isSymbolicLink() || !st.isDirectory()) {
    fs.unlinkSync(p);
  } else {
    fs.rmSync(p, { recursive: true, force: true });
  }
}

function ensureSymlink(target, linkPath) {
  const existing = lstatOrNull(linkPath);
  if (existing) {
    if (existing.isSymbolicLink()) {
      const current = fs.readlinkSync(linkPath);
      if (path.resolve(path.dirname(linkPath), current) === path.resolve(target)) {
        return false;
      }
      fs.unlinkSync(linkPath);
    } else {
      removeEntry(linkPath);
    }
  }
  fs.symlinkSync(path.resolve(target), linkPath);
  return true;
}

/**
 * Build (or refresh) the per-entry link farm at `<coreDir>/node_modules`.
 * Local cache directories (`.vite*`) are never touched or linked.
 */
export function buildLinkFarm(coreDir, engineNodeModules) {
  const nm = path.join(coreDir, 'node_modules');
  const rootSt = lstatOrNull(nm);
  if (rootSt && rootSt.isSymbolicLink()) {
    fs.unlinkSync(nm);
  } else if (rootSt && !rootSt.isDirectory()) {
    removeEntry(nm);
  }
  fs.mkdirSync(nm, { recursive: true });

  // Drop the broken self-link / stray `node_modules` entry.
  removeEntry(path.join(nm, 'node_modules'));

  const engineEntries = fs
    .readdirSync(engineNodeModules)
    .filter((name) => name !== 'node_modules' && !name.startsWith(CACHE_PREFIX))
    .sort();

  const desiredTop = new Set();
  let changed = 0;

  for (const name of engineEntries) {
    const source = path.join(engineNodeModules, name);
    const dest = path.join(nm, name);
    desiredTop.add(name);

    if (name.startsWith('@') && isDirectory(source)) {
      const destSt = lstatOrNull(dest);
      if (destSt && destSt.isSymbolicLink()) {
        fs.unlinkSync(dest);
        fs.mkdirSync(dest);
        changed += 1;
      } else if (!destSt) {
        fs.mkdirSync(dest);
        changed += 1;
      } else if (!destSt.isDirectory()) {
        removeEntry(dest);
        fs.mkdirSync(dest);
        changed += 1;
      }
      const scoped = fs.readdirSync(source).sort();
      for (const pkg of scoped) {
        if (ensureSymlink(path.join(source, pkg), path.join(dest, pkg))) changed += 1;
      }
      // Remove stale per-package symlinks no longer in the engine scope.
      for (const pkg of fs.readdirSync(dest)) {
        if (scoped.includes(pkg)) continue;
        const p = path.join(dest, pkg);
        const st = lstatOrNull(p);
        if (st && st.isSymbolicLink()) {
          fs.unlinkSync(p);
          changed += 1;
        }
      }
      continue;
    }

    if (ensureSymlink(source, dest)) changed += 1;
  }

  // Remove stale top-level symlinks (previous engine version), keeping caches
  // and real directories (local state) untouched.
  for (const name of fs.readdirSync(nm)) {
    if (desiredTop.has(name) || name.startsWith(CACHE_PREFIX)) continue;
    const p = path.join(nm, name);
    const st = lstatOrNull(p);
    if (st && st.isSymbolicLink()) {
      fs.unlinkSync(p);
      changed += 1;
    }
  }

  return { nodeModules: nm, changed };
}

function main(argv) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (err) {
    console.error(`${SCRIPT_NAME}: ${err.message}`);
    return 2;
  }
  if (args.help) {
    console.log(
      [
        `Usage: node scripts/bootstrap-core-deps.mjs [--repo-root <dir>] [--json]`,
        '',
        'Repairs the main checkout\'s core/node_modules link farm (idempotent) and',
        'verifies every dependency declared by core/package.json.',
        '',
        `Engine discovery order: ${ENV_SOURCE} -> core origin file:// -> ../${SIBLING_ENGINE_DIR}.`,
      ].join('\n'),
    );
    return 0;
  }

  const repoRoot = args.repoRoot;
  const coreDir = path.join(repoRoot, 'core');
  const report = (payload) => {
    if (args.json) {
      console.log(JSON.stringify(payload, null, 2));
    } else if (payload.status !== 'error' && payload.status !== 'refused-worktree') {
      for (const line of payload.messages ?? []) console.log(`${SCRIPT_NAME}: ${line}`);
    }
  };

  const corePkgPath = path.join(coreDir, 'package.json');
  if (!fs.existsSync(corePkgPath)) {
    report({ status: 'error', error: `core/package.json not found under ${repoRoot}`, messages: [] });
    console.error(`${SCRIPT_NAME}: core/package.json not found under ${repoRoot}`);
    return 1;
  }

  const { isWorktree, mainRoot } = worktreeInfo(repoRoot);
  if (isWorktree) {
    const command = `cd "${mainRoot}" && npm run core:deps`;
    const error =
      `refusing to build core/node_modules inside a linked worktree (${repoRoot}). ` +
      `Never run an install in a worktree's core directory — it corrupts the main ` +
      `checkout's core/node_modules for every worktree. Repair the main checkout instead: ${command}`;
    report({ status: 'refused-worktree', repoRoot, mainRoot, command, error, messages: [error] });
    console.error(`${SCRIPT_NAME}: ${error}`);
    return 1;
  }

  const pkg = JSON.parse(fs.readFileSync(corePkgPath, 'utf8'));
  const deps = declaredDependencies(pkg);
  const inspected = inspectCoreDeps(coreDir, deps);

  if (inspected.state === 'healthy') {
    const message = `core/node_modules is already healthy (${deps.length} declared dependencies resolve); nothing to do`;
    report({
      status: 'healthy',
      repoRoot,
      coreDir,
      nodeModules: inspected.nodeModules,
      dependencies: deps.length,
      changed: 0,
      messages: [message],
    });
    return 0;
  }

  const detection =
    inspected.state === 'broken-self-link'
      ? `broken self-link detected: ${inspected.detail}`
      : inspected.state === 'incomplete'
        ? `incomplete tree: missing ${inspected.missing.join(', ')}`
        : inspected.state === 'absent'
          ? 'core/node_modules is absent'
          : `broken tree: ${inspected.detail}`;

  const discovery = discoverEngineInstall(repoRoot, coreDir, deps, process.env);
  if (discovery.error) {
    const messages = [detection, discovery.error];
    report({
      status: 'error',
      repoRoot,
      coreDir,
      state: inspected.state,
      attempts: discovery.attempts,
      error: discovery.error,
      messages,
    });
    for (const line of messages) console.error(`${SCRIPT_NAME}: ${line}`);
    return 1;
  }

  const { nodeModules: nm, changed } = buildLinkFarm(coreDir, discovery.nodeModulesDir);

  const missing = missingDependencies(nm, deps);
  if (missing.length > 0) {
    const error = `verification failed after repair — missing declared dependencies: ${missing.join(', ')}`;
    report({
      status: 'error',
      repoRoot,
      coreDir,
      nodeModules: nm,
      missing,
      error,
      messages: [detection, error],
    });
    console.error(`${SCRIPT_NAME}: ${error}`);
    return 1;
  }

  const messages = [
    detection,
    `engine install from ${discovery.source}: ${discovery.nodeModulesDir}`,
    `repaired ${nm} (${changed} link entries updated); verified ${deps.length} declared dependencies`,
  ];
  report({
    status: 'repaired',
    repoRoot,
    coreDir,
    nodeModules: nm,
    source: discovery.source,
    engineNodeModules: discovery.nodeModulesDir,
    dependencies: deps.length,
    changed,
    messages,
  });
  return 0;
}

const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  process.exitCode = main(process.argv.slice(2));
}
