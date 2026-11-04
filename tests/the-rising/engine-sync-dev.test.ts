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
 * The behaviour of the sync command itself (advance, dirty refusal, offline
 * fallback) is covered by the throwaway-repository tests in this file's
 * companion suite; here we assert only what a package/gitmodules reader sees,
 * which is why these tests touch no working tree and never launch Vite.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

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
