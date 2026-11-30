/**
 * The implement skill's expected-dirty declaration (RISE-0MWOIAXAG008HMK3).
 *
 * `.pi/skills_extensions/implement/extension.json` (`ignoreDirtyPaths`) tells
 * the placement guard which framework-materialised paths are never a change
 * surface. In this repository the `core` submodule is linked to
 * `core/node_modules` (see `docs/dev/worktree-bootstrap.md`), so without the
 * declaration every worktree reports ` M core` and driving an epic aborts.
 *
 * These checks pin the declaration against rot:
 *   - it parses and is a non-empty list of repository-relative paths;
 *   - every declared path is actually materialised by the worktree bootstrap
 *     (a stale entry fails loudly instead of silently masking nothing).
 *
 * The guard-side parsing lives in the (Python) implement skill; this repository
 * check asserts the committed JSON shape and the materialised-path
 * relationship it depends on.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const DECLARATION = path.join(
  REPO_ROOT,
  '.pi',
  'skills_extensions',
  'implement',
  'extension.json',
);

interface ImplementExtension {
  ignoreDirtyPaths?: unknown;
}

function readDeclaration(): ImplementExtension {
  const raw = fs.readFileSync(DECLARATION, 'utf-8');
  return JSON.parse(raw) as ImplementExtension;
}

describe('implement expected-dirty declaration', () => {
  it('declares a non-empty list of repository-relative path prefixes', () => {
    const parsed = readDeclaration();

    expect(Array.isArray(parsed.ignoreDirtyPaths)).toBe(true);
    const declared = parsed.ignoreDirtyPaths as unknown[];
    expect(declared.length).toBeGreaterThan(0);
    for (const entry of declared) {
      expect(typeof entry).toBe('string');
      const value = entry as string;
      expect(value.length).toBeGreaterThan(0);
      // repository-relative, never absolute (the guard matches git paths)
      expect(path.isAbsolute(value)).toBe(false);
    }
  });

  it('declares the framework-materialised core/node_modules link farm', () => {
    const declared = readDeclaration().ignoreDirtyPaths as string[];

    expect(declared).toContain('core/node_modules');
  });

  it('fails when a declared path is no longer materialised (stale declaration)', () => {
    const declared = readDeclaration().ignoreDirtyPaths as string[];

    const missing = declared.filter(
      (relPath) => !fs.existsSync(path.join(REPO_ROOT, relPath)),
    );

    expect(
      missing,
      `Stale ignoreDirtyPaths entries are not materialised by the worktree ` +
        `bootstrap: ${missing.join(', ')}. Remove them (or fix the bootstrap) ` +
        `so the declaration never silently masks a path that no longer exists.`,
    ).toEqual([]);
  });
});
