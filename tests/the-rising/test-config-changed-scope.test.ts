/**
 * Changed-scope selection for `tests/the-rising` (RISE-0MX1XYXC800802I5).
 *
 * `implement.py finish`'s changed-scope selection comes from the installed
 * test skill (`run_tests.py`), which consults the `groups` declared in
 * `.pi/test-config.json` before the convention mapping. The `browser` group
 * was added first (RISE-0MVZINRVC002TSWW) so a changed browser test selects
 * `--project browser`; the `unit` group that mirrored it is now **dropped**
 * because group `commands` are static strings — a changed unit test file can
 * only select *itself* (`node_modules/.bin/vitest run <file>`) through the
 * runner's convention mapping, never through a static whole-suite command
 * (`npm --silent test`, which re-ran the full 250-seed unit suite on a
 * single test edit — the degenerate behaviour this spec pins away).
 *
 * This spec pins the de-degenerated contract two ways:
 *
 * 1. **Config shape** (pure TypeScript, always runs) — the `browser` group's
 *    `paths` cover the browser tests and its `commands` carry `--project
 *    browser` (through the core retry runner, RISE-0MX4QPZJN0053X0S), and both
 *    that command and the full-suite browser stage pass
 *    `--expect-project-coverage` so a hang's `[hang-locator]` block can name
 *    the never-reported specs (RISE-0MXM672SW004AN17); the
 *    `unit` group is absent so a changed unit test file falls
 *    through to the convention mapping instead of the static whole-suite
 *    command; `suiteCommands` keeps the same two stages so the dev-push
 *    full-suite gate is unchanged in shape, and its browser stage runs the
 *    **whole** browser project so a newly added browser spec cannot be
 *    silently ungated (RISE-0MXHG3T32005V1FY).
 * 2. **Behavioural proof** (runs the real selector over synthetic changed
 *    sets) — the selector itself, never a re-implementation of its matching,
 *    decides the command. The runner is resolved exactly as the pre-push hook
 *    resolves it (`<repo>/skill/test/scripts/run_tests.py`, else
 *    `$HOME/.pi/agent/skills/test/scripts/run_tests.py`); when neither exists
 *    (no framework install), the behavioural tests skip — the config-shape
 *    assertions above still run everywhere.
 *
 * Mixed changes now **union** rather than swallow: the browser group's static
 * command covers a changed browser test and the changed unit test file is
 * additionally selected by convention mapping, so the changed scope is the
 * browser project command plus the per-file unit command (parent risk R2).
 * A changed browser test plus a non-test source keeps the browser group, with
 * the changed source's direct importers additionally selected by the runner's
 * AST import-graph expansion (C2) — unchanged from before.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '../..');

/**
 * The browser stage command the `browser` group must carry: the whole
 * `--project browser` suite, executed through the core retry runner
 * (RISE-0MX4QPZJN0053X0S). A bare `npx vitest run --project browser` skips the
 * retry-once recovery that makes a dropped browser socket survivable.
 *
 * **Bound sizing (RISE-0MX0HVOMS0079JFA).** The browser project measures ~1,650 s
 * of test time on this host when it has the machine to itself (the recorded
 * green full run: 3 files, 279 tests, 1,645.84 s), so the previous 2,400 s bound
 * left only ~1.5× headroom: on a shared host (load 14–35 on 16 cores, the
 * contended regime the retry runner documents) the stage needs more than 2,400 s
 * of wall clock while still making progress, and the bound aborted it as a
 * "hang" (`exit 124`, `[hang-timeout] browser did not complete within 2400s`) —
 * a false negative that made the dev-push gate unreachable. 4,800 s (80 min) is
 * ~2.9× the measured green runtime, which absorbs the contended case while still
 * bounding a **true** stall to a diagnosable failure.
 */
const BROWSER_GROUP_COMMAND =
  'npx tsx core/scripts/vitest-run-with-retry.ts --expect-project-coverage --project browser --timeout-ms 4800000';

/** The full-suite command list the dev-push gate executes verbatim. */
const FULL_SUITE_COMMANDS = [
  'npm --silent test',
  // The whole browser project, not a hand-picked file list: a new browser
  // spec must be gated by the dev-push suite automatically (RISE-0MXHG3T32005V1FY).
  'npx tsx core/scripts/vitest-run-with-retry.ts --expect-project-coverage --project browser --timeout-ms 4800000',
];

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

/** Real unit-test file driving the per-file and union proofs. */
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
 *
 * The selector is **union-aware** (framework SA-0MWGB41O9003B3ZH): `group` is a
 * `frozenset` of every group covering the changed set, not a single name. The
 * probe serialises it as a **sorted list** (or null) so the union survives the
 * JSON boundary and `frozenset` never reaches the encoder.
 */
function selectorFor(changedFiles: string[]): {
  commands: string[] | null;
  group: string[] | null;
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
    'group = sorted(sel.group) if sel.group else None',
    'print(json.dumps({"commands": sel.commands, "group": group, "reason": sel.reason}))',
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
  it('pins the full suite so the dev-push gate is unchanged (A5)', () => {
    expect(CONFIG.timeoutPerCommand).toBeGreaterThanOrEqual(1800);
    expect(CONFIG.suiteCommands).toEqual(FULL_SUITE_COMMANDS);
  });

  it('declares a browser group that covers the browser tests with --project browser (C3)', () => {
    const browser = CONFIG.groups?.browser;
    expect(browser).toBeDefined();
    expect(browser!.paths).toContain('tests/the-rising/*.browser.test.ts');
    expect(browser!.commands).toHaveLength(1);
    expect(browser!.commands[0]).toBe(BROWSER_GROUP_COMMAND);
  });

  it('drops the unit group so a changed unit test is convention-mapped, not whole-suite (C1)', () => {
    // Group commands are static strings, so a `unit` group could only ever
    // resolve a changed unit-test file to the whole-suite `npm --silent
    // test`. The de-degenerated contract selects the changed file itself via
    // the convention mapping, which requires the group to be gone.
    expect(CONFIG.groups?.unit).toBeUndefined();
    // Pin the whole configured set, not just the `unit` name: a group under
    // any other name that matched `tests/the-rising/*.test.ts` would
    // re-degenerate the selection all the same. `browser` is the only group
    // the changed-scope selector may consult here.
    expect(Object.keys(CONFIG.groups ?? {})).toEqual(['browser']);
  });
});

describe.skipIf(runnerMissing)(
  'behavioural proof against the real changed-scope selector',
  () => {
    it('selects the browser project command for a changed browser test (C3)', () => {
      const files = browserTestFiles();
      expect(files.length).toBeGreaterThan(0);

      for (const file of files) {
        const selection = selectorFor([file]);
        expect(selection, `selection for ${file}`).not.toBeNull();
        // The changed-scope command must run under the browser project, or
        // selection must fall back to the full pinned suite (commands null).
        if (selection!.commands !== null) {
          expect(selection!.commands, `commands for ${file}`).toEqual([
            BROWSER_GROUP_COMMAND,
          ]);
        } else {
          expect(selection!.reason).not.toBe('');
        }
      }
    });

    it('selects only the changed unit test file, not the whole unit suite (C1)', () => {
      const file = unitTestFile();
      expect(file).not.toBeNull();

      const selection = selectorFor([file!]);
      expect(selection).not.toBeNull();
      if (selection!.commands !== null) {
        // The convention mapping emits a per-file vitest command — never the
        // static `npm --silent test` whole-suite command, and never the
        // browser project.
        expect(selection!.commands).toEqual([
          `node_modules/.bin/vitest run ${file}`,
        ]);
        expect(selection!.group).toBeNull();
      } else {
        expect(selection!.reason).not.toBe('');
      }
    });

    it('unions the browser project command with the per-file unit command for a mixed change (R2)', () => {
      const browserFile = browserTestFiles()[0];
      const unit = unitTestFile();
      expect(browserFile).toBeDefined();
      expect(unit).not.toBeNull();

      const selection = selectorFor([browserFile!, unit!]);
      expect(selection).not.toBeNull();
      if (selection!.commands !== null) {
        // Neither changed file may be swallowed: the browser group covers the
        // browser test and the unit test file is selected by convention, so
        // the changed scope is the union of both commands (R2). The selector is
        // union-aware, so `group` is the sorted **set** of matching groups.
        expect(selection!.group).toEqual(['browser']);
        expect(selection!.commands).toEqual([
          BROWSER_GROUP_COMMAND,
          `node_modules/.bin/vitest run ${unit}`,
        ]);
      } else {
        expect(selection!.reason).not.toBe('');
      }
    });

    it('keeps the source-import-graph expansion for a changed source (C2, no regression)', () => {
      const files = browserTestFiles();
      expect(files.length).toBeGreaterThan(0);
      const source = 'src/TheRisingRules.ts';
      const selection = selectorFor([files[0]!, source]);
      expect(selection).not.toBeNull();
      if (selection!.commands !== null) {
        expect(selection!.group).toEqual(['browser']);
        // The browser group stays; the changed source's direct unit-test
        // importer (`TheRisingRules.test.ts`) is additionally selected by the
        // AST import-graph expansion — the unchanged C2 residual.
        expect(selection!.commands).toContain(BROWSER_GROUP_COMMAND);
        // The expansion emits every unit test that imports the changed source
        // as one command. Pin the importer's presence rather than a solo-file
        // form: the importer set grew past one file (RISE-0MWWLQ1X1007LB1Y).
        const expanded = selection!.commands.join(' ');
        expect(expanded).toContain('node_modules/.bin/vitest run');
        expect(expanded).toContain('tests/the-rising/TheRisingRules.test.ts');
      }
    });
  },
);
