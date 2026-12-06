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
 * ## Premise split — unbootstrapped checkout vs stale declaration
 *
 * `core/node_modules` is not committed: it is a link farm materialised by the
 * implement skill's worktree bootstrap. A checkout that has not run that
 * bootstrap (a fresh `git worktree add`, a clean clone, an audit F3 worktree)
 * therefore has no `core/node_modules`, and asserting its presence there would
 * fail for environmental reasons rather than for declaration rot.
 *
 * To keep the pin meaningful the materialisation check distinguishes two
 * premises, keyed on the documented bootstrap proxy (`core/node_modules`):
 *
 *   - **unbootstrapped checkout** — the proxy is absent. Absence of a
 *     *bootstrap-dependent* declared path is expected and does not fail; the
 *     check says so explicitly. A declared path that is *not* bootstrap-
 *     dependent and is absent is still stale and still fails.
 *   - **stale declaration** — in a bootstrapped checkout every declared path
 *     must be materialised; anything missing fails loudly, naming the premise
 *     and the offending entries.
 *
 * The naive "skip when absent" repair would make the assertion unfalsifiable,
 * so the teeth are additionally pinned by an injection case that adds a
 * temporary non-bootstrap-dependent entry resolving to a non-existent path.
 * That case fails in *every* environment (bootstrapped or not), so the check
 * cannot become vacuous while the unbootstrapped shortcut fires.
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

/**
 * Declared paths that are conditional on the worktree bootstrap having run.
 * These are the only entries whose absence is tolerated in an unbootstrapped
 * checkout. Keep in sync with `docs/dev/worktree-bootstrap.md`.
 */
const BOOTSTRAP_DEPENDENT_PATHS = new Set<string>(['core/node_modules']);

/** The documented bootstrap proxy: its presence means the bootstrap has run. */
const BOOTSTRAP_PROXY = 'core/node_modules';

interface ImplementExtension {
  ignoreDirtyPaths?: unknown;
}

function readDeclaration(): ImplementExtension {
  const raw = fs.readFileSync(DECLARATION, 'utf-8');
  return JSON.parse(raw) as ImplementExtension;
}

function readDeclaredPaths(): string[] {
  return readDeclaration().ignoreDirtyPaths as string[];
}

/** Whether the worktree bootstrap has materialised its paths (proxy check). */
function isBootstrapped(): boolean {
  return fs.existsSync(path.join(REPO_ROOT, BOOTSTRAP_PROXY));
}

type Premise = 'bootstrapped checkout' | 'unbootstrapped checkout';

interface MaterialisationResult {
  premise: Premise;
  /** Declared entries absent at test time (any reason). */
  missing: string[];
  /** Entries that are genuinely stale — absent and not excused by the premise. */
  stale: string[];
}

/**
 * Evaluate a declared-path list against the current filesystem, applying the
 * premise split. In a bootstrapped checkout every absent entry is stale; in an
 * unbootstrapped checkout only absent entries that are *not* bootstrap-
 * dependent are stale.
 *
 * `exists` is injectable so both premises can be unit-tested deterministically
 * regardless of the ambient checkout state.
 */
function evaluateMaterialisation(
  declared: readonly string[],
  bootstrapped: boolean,
  exists: (relPath: string) => boolean = (relPath) =>
    fs.existsSync(path.join(REPO_ROOT, relPath)),
): MaterialisationResult {
  const premise: Premise = bootstrapped
    ? 'bootstrapped checkout'
    : 'unbootstrapped checkout';
  const missing = declared.filter((relPath) => !exists(relPath));
  const stale = bootstrapped
    ? missing
    : missing.filter((relPath) => !BOOTSTRAP_DEPENDENT_PATHS.has(relPath));
  return { premise, missing, stale };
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
    const declared = readDeclaredPaths();

    expect(declared).toContain(BOOTSTRAP_PROXY);
  });

  it('fails only on a stale declaration, excusing bootstrap-dependent paths in an unbootstrapped checkout', () => {
    const declared = readDeclaredPaths();
    const bootstrapped = isBootstrapped();
    const { premise, missing, stale } = evaluateMaterialisation(
      declared,
      bootstrapped,
    );

    // AC1/AC5: the unbootstrapped premise is asserted, not silently skipped.
    // In an unbootstrapped checkout every absent declared entry must be a
    // documented bootstrap-dependent path — that is the documented behaviour.
    if (!bootstrapped) {
      for (const relPath of missing) {
        expect(
          BOOTSTRAP_DEPENDENT_PATHS.has(relPath),
          `Unbootstrapped checkout reports ${relPath} absent, but it is not a ` +
            `documented bootstrap-dependent path. Either the bootstrap changed ` +
            `(update BOOTSTRAP_DEPENDENT_PATHS + docs/dev/worktree-bootstrap.md) ` +
            `or the declaration is stale.`,
        ).toBe(true);
      }
    }

    // AC2/AC4: in either premise only genuinely stale entries fail, and the
    // message names the premise plus the offending entries so a future
    // occurrence is diagnosable from the test log alone.
    expect(
      stale,
      `[${premise}] stale ignoreDirtyPaths entries — declared but not ` +
        `materialised: ${stale.length > 0 ? stale.join(', ') : '(none)'}. ` +
        `Remove them (or fix the bootstrap) so the declaration never silently ` +
        `masks a path that no longer exists.`,
    ).toEqual([]);
  });

  it('injection case fails on a non-bootstrap-dependent path that does not exist, in any environment', () => {
    // AC2: teeth retained. Inject a temporary declaration entry that resolves
    // to a non-existent path and is NOT bootstrap-dependent, so it is stale in
    // both the bootstrapped and unbootstrapped premises. If this ever passes,
    // the unbootstrapped shortcut has made the check vacuous. The entry is
    // injected into the declaration list rather than the on-disk file so the
    // case is deterministic and never mutates committed state.
    const declared = readDeclaredPaths();
    const injected = [...declared, 'does-not-exist-injection-xyz'];
    const bootstrapped = isBootstrapped();

    const { premise, stale } = evaluateMaterialisation(injected, bootstrapped);

    expect(
      stale,
      `[${premise}] injection case must detect the stale entry ` +
        `'does-not-exist-injection-xyz'. If this passes the check is vacuous.`,
    ).toEqual(['does-not-exist-injection-xyz']);
  });

  describe('premise split (deterministic, filesystem-independent)', () => {
    const noneExist = () => false;

    it('bootstrapped checkout: an absent declared path is stale', () => {
      const { premise, stale } = evaluateMaterialisation(
        ['core/node_modules', 'some/other/path'],
        true,
        noneExist,
      );
      expect(premise).toBe('bootstrapped checkout');
      // Every absent entry is stale in a bootstrapped checkout, including the
      // bootstrap-dependent proxy — a bootstrapped tree must materialise it.
      expect(stale).toEqual(['core/node_modules', 'some/other/path']);
    });

    it('unbootstrapped checkout: an absent bootstrap-dependent path is excused, not stale', () => {
      const { premise, missing, stale } = evaluateMaterialisation(
        ['core/node_modules'],
        false,
        noneExist,
      );
      expect(premise).toBe('unbootstrapped checkout');
      expect(missing).toEqual(['core/node_modules']);
      expect(stale).toEqual([]);
    });

    it('unbootstrapped checkout: an absent non-bootstrap-dependent path is still stale', () => {
      const { premise, stale } = evaluateMaterialisation(
        ['core/node_modules', 'some/other/path'],
        false,
        noneExist,
      );
      expect(premise).toBe('unbootstrapped checkout');
      expect(stale).toEqual(['some/other/path']);
    });
  });
});
