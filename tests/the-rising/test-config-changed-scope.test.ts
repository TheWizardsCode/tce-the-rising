/**
 * Changed-scope validation runs the browser suite under its vitest project
 * (RISE-0MVZINRVC002TSWW).
 *
 * `implement.py finish`'s changed-scope selection comes from the installed
 * test skill (`run_tests.py`), which consults the `groups` declared in
 * `.pi/test-config.json` before the convention mapping. Before this item the
 * config declared no groups, so a changed `tests/the-rising/*.browser.test.ts`
 * was convention-mapped to a bare `node_modules/.bin/vitest run <file>`
 * command — no `--project browser` — which started the wrong project and died
 * with a browser RPC error before any test result, blocking the finish gate
 * with an `unparsed` classification.
 *
 * This spec pins the contract two ways:
 *
 * 1. **Config shape** (pure TypeScript, always runs) — the `browser` group's
 *    `paths` cover the browser tests and its `commands` carry `--project
 *    browser`; the `unit` group resolves unit-test changes to the pinned
 *    `npm --silent test`; `suiteCommands` stays untouched so the dev-push
 *    full-suite gate is unchanged.
 * 2. **Behavioural proof** (runs the real selector over synthetic changed
 *    sets) — the selector itself, never a re-implementation of its matching,
 *    decides the command. The runner is resolved exactly as the pre-push hook
 *    resolves it (`<repo>/skill/test/scripts/run_tests.py`, else
 *    `$HOME/.pi/agent/skills/test/scripts/run_tests.py`); when neither exists
 *    (no framework install), the behavioural tests skip — the config-shape
 *    assertions above still run everywhere.
 *
 * Mixed changes follow the installed skill's current contract: group
 * `commands` are static strings, so a changed browser test plus a changed
 * non-test source selects the `browser` group **and** appends a per-file unit
 * command for the source's mapped unit test file (the changed unit test is no
 * longer skipped at changed scope, RISE-0MWEI7J17000YXRS), while a browser
 * test plus a unit *test* selects the `unit` group (the browser test is
 * skipped). Both residuals are accepted — the dev-push gate still runs the
 * full pinned `suiteCommands` on every push (see docs/dev/pre-push-hook.md).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '../..');
const CONFIG = JSON.parse(
  fs.readFileSync(path.join(REPO_ROOT, '.pi', 'test-config.json'), 'utf8'),
) as {
  timeoutPerCommand: number;
  suiteCommands: string[];
  groups?: Record<string, { commands: string[]; paths: string[] }>;
};

/** Real browser-test files in this repository (drive the synthetic proof). */
function browserTestFiles(): string[] {
  const dir = path.join(REPO_ROOT, 'tests', 'the-rising');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        entry.name.endsWith('.browser.test.ts'),
    )
    .map((entry) => path.join('tests', 'the-rising', entry.name));
}

/** Real unit-test file driving the AC2 proof. */
function unitTestFile(): string | null {
  const dir = path.join(REPO_ROOT, 'tests', 'the-rising');
  if (!fs.existsSync(dir)) return null;
  const candidate = fs
    .readdirSync(dir)
    .find(
      (name) => name.endsWith('.test.ts') && !name.endsWith('.browser.test.ts'),
    );
  return candidate ? path.join('tests', 'the-rising', candidate) : null;
}

/**
 * Resolve the test-skill runner the same way the pre-push hook does:
 * a vendored copy first, then the installed global copy.
 */
function resolveTestRunner(repoRoot: string): string | null {
  const candidates = [
    path.join(repoRoot, 'skill', 'test', 'scripts', 'run_tests.py'),
    path.join(
      os.homedir(),
      '.pi',
      'agent',
      'skills',
      'test',
      'scripts',
      'run_tests.py',
    ),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
}

/**
 * Ask the real `changed_scope_selection` for the changed-scope commands of a
 * synthetic changed-file set. Returns the selection verdict or null when the
 * runner (or python3) is unavailable.
 */
function selectorFor(changedFiles: string[]): {
  commands: string[] | null;
  group: string | null;
  reason: string;
} | null {
  const runner = resolveTestRunner(REPO_ROOT);
  if (!runner) return null;

  const skillsRoot = path.resolve(path.dirname(runner), '..', '..');
  // `run_tests.py` re-adds its own skills root at import time, so inserting
  // it here is belt-and-braces — the insert is what lets `test.scripts.*`
  // resolve for a vendored copy.
  const snippet = [
    'import json, sys',
    'sys.path.insert(0, sys.argv[1])',
    'from test.scripts.run_tests import changed_scope_selection',
    'root = sys.argv[2]',
    'changed = set(json.loads(sys.argv[3]))',
    'sel = changed_scope_selection(root, base_ref="origin/dev", changed_files=changed)',
    'print(json.dumps({"commands": sel.commands, "group": sel.group, "reason": sel.reason}))',
  ].join('\n');

  const result = spawnSync(
    'python3',
    ['-c', snippet, skillsRoot, REPO_ROOT, JSON.stringify(changedFiles)],
    {
      encoding: 'utf8',
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
    },
  );
  if (result.status !== 0) {
    throw new Error(
      `test-skill selector failed (status ${result.status}):\n${result.stderr}`,
    );
  }
  try {
    return JSON.parse(result.stdout.trim());
  } catch {
    throw new Error(`unparsable selector output: ${result.stdout}`);
  }
}

const runnerMissing = resolveTestRunner(REPO_ROOT) === null;

describe('changed-scope test groups (RISE-0MVZINRVC002TSWW)', () => {
  it('pins the full suite so the dev-push gate is unchanged (AC3)', () => {
    expect(CONFIG.timeoutPerCommand).toBeGreaterThanOrEqual(1800);
    expect(CONFIG.suiteCommands).toEqual([
      'npm --silent test',
      'npx vitest run --project browser tests/the-rising/the-rising-interaction.browser.test.ts tests/the-rising/the-rising-smoke.browser.test.ts',
    ]);
  });

  it('declares a browser group that covers the browser tests with --project browser (AC1)', () => {
    const browser = CONFIG.groups?.browser;
    expect(browser).toBeDefined();
    expect(browser!.paths).toContain('tests/the-rising/*.browser.test.ts');
    expect(browser!.commands).toHaveLength(1);
    expect(browser!.commands[0]).toContain('--project browser');
  });

  it('declares a unit group so a changed unit test still runs npm --silent test (AC2)', () => {
    const unit = CONFIG.groups?.unit;
    expect(unit).toBeDefined();
    expect(unit!.commands).toEqual(['npm --silent test']);
    // The unit group must cover the unit-test directory so a changed unit
    // test is group-selected rather than convention-mapped.
    expect(unit!.paths.some((p) => p.includes('tests/the-rising'))).toBe(true);
  });

  it('orders browser before unit so a browser-only change selects the browser group', () => {
    const names = Object.keys(CONFIG.groups ?? {});
    expect(names.indexOf('browser')).toBeGreaterThanOrEqual(0);
    expect(names.indexOf('browser')).toBeLessThan(names.indexOf('unit'));
  });
});

describe.skipIf(runnerMissing)(
  'behavioural proof against the real changed-scope selector',
  () => {
    it('selects the browser project command for a changed browser test (AC1/AC4)', () => {
      const files = browserTestFiles();
      expect(files.length).toBeGreaterThan(0);

      for (const file of files) {
        const selection = selectorFor([file]);
        expect(selection, `selection for ${file}`).not.toBeNull();
        // The changed-scope command must run under the browser project, or
        // selection must fall back to the full pinned suite (commands null).
        if (selection!.commands !== null) {
          expect(selection!.commands, `commands for ${file}`).toEqual([
            'npx vitest run --project browser',
          ]);
        } else {
          expect(selection!.reason).not.toBe('');
        }
      }
    });

    it('still resolves a changed unit test through npm --silent test (AC2)', () => {
      const file = unitTestFile();
      expect(file).not.toBeNull();

      const selection = selectorFor([file!]);
      expect(selection).not.toBeNull();
      if (selection!.commands !== null) {
        expect(selection!.commands).toEqual(['npm --silent test']);
        expect(selection!.group).toBe('unit');
      } else {
        expect(selection!.reason).not.toBe('');
      }
    });

    it('documents the mixed-change residual: browser test + non-test source keeps the browser group and runs the changed unit test', () => {
      const files = browserTestFiles();
      expect(files.length).toBeGreaterThan(0);
      const source = 'src/TheRisingRules.ts';
      const selection = selectorFor([files[0]!, source]);
      expect(selection).not.toBeNull();
      if (selection!.commands !== null) {
        // The browser group keeps the whole browser project; the changed
        // source's mapped unit test file is appended as a per-file command so
        // it is not skipped at changed scope (RISE-0MWEI7J17000YXRS).
        expect(selection!.group).toBe('browser');
        expect(selection!.commands![0]).toEqual('npx vitest run --project browser');
        expect(selection!.commands).toHaveLength(2);
        expect(selection!.commands![1]).toEqual(
          'node_modules/.bin/vitest run tests/the-rising/TheRisingRules.test.ts',
        );
      }
    });
  },
);
