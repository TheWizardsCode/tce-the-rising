/**
 * `npm run test:smoke` wiring (RISE-0MX1XGL5H007UG73).
 *
 * `package.json` has always declared `"test:smoke": "bash
 * scripts/run-smoke-tests.sh"`, but the script itself was never shipped — the
 * entry point died with `No such file or directory` for anyone who ran it.
 * The engine's own `core/scripts/run-smoke-tests.sh` is not a usable source
 * here: it drives `--project smoke` and the repo-local
 * `scripts/check-browser-test-env.ts` / `scripts/vitest-run-with-retry.ts`,
 * none of which this repository has (`vite.config.ts` declares only the
 * `unit`, `browser` and `fast` projects, and both helpers live under
 * `core/scripts/`).
 *
 * This spec pins the wiring end so the entry point cannot rot again:
 *
 * 1. **Shape** — the npm script still names the wrapper, the wrapper exists,
 *    is executable and fails fast (`set -euo pipefail`).
 * 2. **Single source of truth** — the command the wrapper runs is *exactly*
 *    the `smoke` type declared in
 *    `.pi/skills_extensions/test/extension.json`, so `npm run test:smoke` and
 *    `/skill:test --type smoke` cannot drift apart.
 * 3. **No engine copy-paste** — the wrapper never references the engine-only
 *    `--project smoke` project or the repo-root helper paths that made the
 *    copied engine script unrunnable here.
 * 4. **Docs tell the truth** — the README documents the wired entry point
 *    instead of the superseded "not wired in this repository" claim.
 *
 * Pure text/file assertions: no vitest execution, no re-implementation of the
 * smoke command.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '../..');
const WRAPPER_RELATIVE_PATH = 'scripts/run-smoke-tests.sh';
const WRAPPER_PATH = path.join(REPO_ROOT, WRAPPER_RELATIVE_PATH);

function read(relativePath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relativePath), 'utf8');
}

const PACKAGE_JSON = JSON.parse(read('package.json')) as {
  scripts: Record<string, string>;
};

const SMOKE_TYPES = (
  JSON.parse(read('.pi/skills_extensions/test/extension.json')) as {
    types: Record<string, string[]>;
  }
).types.smoke;

const README = read('README.md');
const WRAPPER = fs.readFileSync(WRAPPER_PATH, 'utf8');

/** The executable lines of the wrapper (comments and blanks dropped). */
function wrapperCommandLines(): string[] {
  return WRAPPER.split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
}

describe('package.json points test:smoke at the shipped wrapper', () => {
  it('declares test:smoke as the wrapper invocation', () => {
    expect(PACKAGE_JSON.scripts['test:smoke']).toBe(`bash ${WRAPPER_RELATIVE_PATH}`);
  });

  it('ships the wrapper the npm script names', () => {
    expect(fs.existsSync(WRAPPER_PATH)).toBe(true);
  });

  it('ships the wrapper as executable, so a direct invocation also works', () => {
    const mode = fs.statSync(WRAPPER_PATH).mode;
    expect(mode & 0o111).not.toBe(0);
  });

  it('fails fast with set -euo pipefail', () => {
    expect(WRAPPER).toMatch(/^set -euo pipefail$/m);
  });

  it('starts with a bash shebang', () => {
    expect(WRAPPER.startsWith('#!/usr/bin/env bash')).toBe(true);
  });

  it('resolves the repo root from its own location, not the caller cwd', () => {
    expect(WRAPPER).toMatch(/cd "\$\(dirname "\$0"\)\/\.\."/);
  });
});

describe('the wrapper runs the pinned smoke profile (single source of truth)', () => {
  it('declares exactly one smoke command in the test extension', () => {
    expect(Array.isArray(SMOKE_TYPES)).toBe(true);
    expect(SMOKE_TYPES).toHaveLength(1);
  });

  it('runs that command verbatim — npm run test:smoke == /skill:test --type smoke', () => {
    const command = SMOKE_TYPES[0];
    expect(wrapperCommandLines()).toContain(command);
  });

  it('runs no other test command (no silent extra suite)', () => {
    const commands = wrapperCommandLines().filter((line) =>
      /(vitest|tsx|npm|node|npx)\s/.test(line),
    );
    expect(commands).toEqual([SMOKE_TYPES[0]]);
  });

  it('targets a smoke spec that exists', () => {
    const specMatch = SMOKE_TYPES[0].match(/tests\/\S+\.test\.ts/);
    expect(specMatch).not.toBeNull();
    expect(fs.existsSync(path.join(REPO_ROOT, specMatch![0]))).toBe(true);
  });

  it('goes through the core retry runner, so a dropped browser socket is retried once', () => {
    expect(SMOKE_TYPES[0]).toContain('core/scripts/vitest-run-with-retry.ts');
    expect(SMOKE_TYPES[0]).toContain('--project browser');
  });
});

describe('the wrapper is repo-local, not a copy of the engine script', () => {
  it('does not use the engine-only --project smoke', () => {
    const commands = wrapperCommandLines().filter((line) => /\b(npx|tsx|vitest)\b/.test(line));
    expect(commands.join('\n')).not.toMatch(/--project smoke\b/);
  });

  it('does not reference the engine helper paths this repo does not ship', () => {
    expect(WRAPPER).not.toMatch(/\btsx scripts\/(check-browser-test-env|vitest-run-with-retry)\.ts/);
    expect(WRAPPER).not.toMatch(/\bbash scripts\/check-browser-test-env/);
  });

  it('does not reference the engine game-discovery preset', () => {
    expect(wrapperCommandLines().join('\n')).not.toMatch(/GAMES_CONFIG=full/);
  });
});

describe('README documents the wired entry point (docs cannot drift back)', () => {
  it('no longer claims test:smoke is unwired', () => {
    expect(README).not.toMatch(/`npm run test:smoke` is not wired in this\s+repository/i);
  });

  it('documents npm run test:smoke as the smoke entry point', () => {
    expect(README).toMatch(/npm run test:smoke/);
  });

  it('names the wrapper it runs', () => {
    expect(README).toContain(WRAPPER_RELATIVE_PATH);
  });

  it('keeps the release-evidence rule intact', () => {
    expect(README).toMatch(/only\s+`--scope full --type full`/i);
  });
});
