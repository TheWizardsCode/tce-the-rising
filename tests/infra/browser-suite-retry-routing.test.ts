/**
 * The browser stage runs through the retry runner, and a pure browser drop is
 * never reported as a test failure (RISE-0MX4QPZJN0053X0S).
 *
 * Two defects are pinned here, because fixing only one of them leaves the gate
 * red for a green tree:
 *
 * 1. **Routing.** `.pi/test-config.json` (`suiteCommands[1]` and
 *    `groups.browser.commands`) and `.pi/skills_extensions/test/extension.json`
 *    (`smoke`) invoked `npx vitest run --project browser …` directly, so the
 *    retry-once policy and its `BROWSER_DROP_SIGNATURE` handling in
 *    `core/scripts/vitest-run-with-retry.ts` were dead code in this repo. They
 *    now route through the runner, mirroring core's `run-ci-tests.sh`.
 * 2. **Classification.** With no retry runner in the pipeline, a dropped
 *    browser socket produced an unhandled-error summary whose only failure
 *    evidence was `❯ <frame>` stack lines, so the suite parser invented
 *    frame-named "failures" and the gate reported `test_failure` for a pure
 *    transport drop. Routed through the runner, the same recorded output is
 *    green after retry and its records land on `discarded_failures` — the
 *    `retry_discarded_failures` notice, never per-test failures.
 *
 * The evidence is the recorded cache entry `3945fcc58062dc3202d9b2b5ec423fc2`
 * (work tree `wl-RISE-0MX4JCQJO0000ZM6-…`, would-be-commit tree
 * `082912b6f9ad59e0bed90f2cbcc810be5f1fd564`), committed verbatim under
 * `tests/infra/fixtures/browser-socket-drop/`. The parser and classifier are
 * the real test-skill ones, imported in a subprocess exactly as the pre-push
 * hook and `implement.py finish` import them (never re-implemented here).
 *
 * Config-shape assertions always run; the behavioural proofs skip when the
 * framework install (and so the test skill) is absent.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const FIXTURE_DIR = path.join(
  REPO_ROOT,
  'tests',
  'infra',
  'fixtures',
  'browser-socket-drop',
);

/** The runner every browser-suite command must execute. */
const RUNNER_INVOCATION = 'core/scripts/vitest-run-with-retry.ts';

/** How the gate reports a retry-recovered stage (stable code). */
const RETRY_DISCARDED_NOTICE = 'retry_discarded_failures';

/** How the gate reports a genuine code failure. */
const TEST_FAILURE_KIND = 'test_failure';

interface TestConfig {
  timeoutPerCommand: number;
  suiteCommands: string[];
  groups?: Record<string, { commands: string[]; paths: string[] }>;
}

interface TestExtension {
  types: Record<string, string[]>;
}

function readTestConfig(): TestConfig {
  return JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, '.pi', 'test-config.json'), 'utf8'),
  ) as TestConfig;
}

function readTestExtension(): TestExtension {
  return JSON.parse(
    fs.readFileSync(
      path.join(REPO_ROOT, '.pi', 'skills_extensions', 'test', 'extension.json'),
      'utf8',
    ),
  ) as TestExtension;
}

/** Every browser stage command this repository declares, with its origin. */
function declaredBrowserCommands(): { origin: string; command: string }[] {
  const config = readTestConfig();
  const extension = readTestExtension();
  return [
    { origin: 'suiteCommands[1]', command: config.suiteCommands[1] ?? '' },
    {
      origin: 'groups.browser.commands[0]',
      command: config.groups?.browser?.commands[0] ?? '',
    },
    { origin: 'extension types.smoke[0]', command: extension.types.smoke?.[0] ?? '' },
  ];
}

/** The recorded stage output as the gate captures it (stdout + stderr). */
function recordedDrop(): string {
  const stdout = fs.readFileSync(path.join(FIXTURE_DIR, 'stdout.txt'), 'utf8');
  const stderr = fs.readFileSync(path.join(FIXTURE_DIR, 'stderr.txt'), 'utf8');
  return `${stdout}\n${stderr}`;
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

const RUNNER = resolveTestRunner(REPO_ROOT);

/** Run a Python snippet against the installed test skill. */
function runPython(snippet: string, argv: string[], stdin = ''): unknown {
  const skillsRoot = path.resolve(path.dirname(RUNNER!), '..', '..');
  const result = spawnSync('python3', ['-c', snippet, skillsRoot, ...argv], {
    encoding: 'utf8',
    input: stdin,
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  });
  if (result.status !== 0) {
    throw new Error(
      `test-skill probe failed (status ${result.status}):\n${result.stderr}`,
    );
  }
  return JSON.parse(result.stdout.trim());
}

/**
 * Ask the real skill how it resolves the repository's commands.
 *
 * `changed_scope_selection` is **union-aware** (framework SA-0MWGB41O9003B3ZH),
 * so `group` is a `frozenset` of matching group names; the probe serialises it
 * as a sorted list (or null) so the union survives the JSON boundary.
 */
const RESOLVE_SNIPPET = [
  'import json, sys',
  'sys.path.insert(0, sys.argv[1])',
  'from test.scripts.run_tests import changed_scope_selection, resolve_type_commands',
  'root = sys.argv[2]',
  'browser_test = sys.argv[3]',
  'selection = changed_scope_selection(root, base_ref="origin/dev", changed_files={browser_test})',
  'print(json.dumps({',
  '  "smoke": resolve_type_commands(root, test_type="smoke"),',
  '  "full": resolve_type_commands(root, test_type="full"),',
  '  "browser_group": {"commands": selection.commands,',
  '                    "group": sorted(selection.group) if selection.group else None,',
  '                    "reason": selection.reason},',
  '}))',
].join('\n');

interface ResolvedCommands {
  smoke: string[];
  full: string[];
  browser_group: {
    commands: string[] | null;
    group: string[] | null;
    reason: string;
  };
}

/** A real browser test file, used to drive the changed-scope selection. */
function aBrowserTestFile(): string {
  const dir = path.join(REPO_ROOT, 'tests', 'the-rising');
  const entry = fs
    .readdirSync(dir, { withFileTypes: true })
    .find((item) => item.isFile() && item.name.endsWith('.browser.test.ts'));
  if (!entry) throw new Error('no *.browser.test.ts file found under tests/the-rising');
  return path.join('tests', 'the-rising', entry.name);
}

/**
 * Drive the recorded output through the real suite parser and gate classifier.
 *
 * The *routed* case appends the retry runner's verdict line for a both-attempts
 * recovery; the *unrouted* case is the same bytes without a verdict, which is
 * what this repository's gate saw before the routing fix.
 */
const CLASSIFY_SNIPPET = [
  'import json, sys',
  'sys.path.insert(0, sys.argv[1])',
  'from test.scripts.run_tests import NOTICE_RETRY_DISCARDED, parse_failures_with_retry_verdict',
  'from test.scripts.gate_reason import classify_gate_result',
  'mode = sys.argv[2]',
  'output = sys.stdin.read()',
  'if mode == "routed":',
  '    output += "\\n[vitest-runner] attempts=2 status=0 outcome=accepted-transient args=\\"--project browser\\"\\n"',
  'failures, discarded = parse_failures_with_retry_verdict(',
  '    "npx tsx core/scripts/vitest-run-with-retry.ts --project browser", output)',
  'result = {',
  '    "failures": failures,',
  '    "returncode": 0 if not failures else 1,',
  '    "exit_code": 0 if not failures else 1,',
  '    "discarded_failures": discarded,',
  '    "notice_code": NOTICE_RETRY_DISCARDED if discarded and not failures else "",',
  '}',
  'print(json.dumps({',
  '    "failure_names": [record["test_name"] for record in failures],',
  '    "discarded_names": [record["test_name"] for record in discarded],',
  '    "notice_code": result["notice_code"],',
  '    "notice_code_constant": NOTICE_RETRY_DISCARDED,',
  '    "gate_kind": classify_gate_result(result),',
  '}))',
].join('\n');

interface Classification {
  failure_names: string[];
  discarded_names: string[];
  notice_code: string;
  notice_code_constant: string;
  gate_kind: string;
}

function classifyRecordedDrop(mode: 'routed' | 'unrouted'): Classification {
  return runPython(CLASSIFY_SNIPPET, [mode], recordedDrop()) as Classification;
}

describe('browser suite commands route through the retry runner (AC1)', () => {
  it('runs every declared browser stage through the core runner', () => {
    for (const { origin, command } of declaredBrowserCommands()) {
      expect(command, `${origin} must be declared`).not.toBe('');
      expect(command, `${origin} must invoke the retry runner`).toContain(
        RUNNER_INVOCATION,
      );
      expect(command, `${origin} must run the browser project`).toContain(
        '--project browser',
      );
      // No stage may reach vitest directly: a bare `vitest run` skips the
      // retry-once policy that makes a dropped socket recoverable.
      expect(command, `${origin} must not run vitest directly`).not.toMatch(
        /\bvitest run\b/,
      );
    }
  });

  it('keeps the unit suite and the unit/fast profiles untouched', () => {
    const config = readTestConfig();
    const extension = readTestExtension();

    expect(config.suiteCommands[0]).toBe('npm --silent test');
    expect(extension.types.unit).toEqual(['npm --silent test']);
    expect(extension.types.fast).toEqual(['npm --silent run test:dev']);
    // Routing must not add a `full` type: a bare invocation and `--type full`
    // keep resolving `.pi/test-config.json` verbatim (the dev-push gate shape).
    expect(extension.types.full).toBeUndefined();
  });

  it('keeps the outer command budget above the summed inner stage bounds', () => {
    const config = readTestConfig();
    // The runner bounds the full browser stage at 2400 s (a measured, contended
    // stage took 774 s and an earlier 1200 s bound aborted a stage that was
    // still working). Both that bound and the whole-unit-suite command must fit
    // inside the gate's per-command budget.
    const browserBounds = declaredBrowserCommands()
      .map(({ command }) => Number(/(?:--timeout-ms|--timeout-ms=)\s*(\d+)/.exec(command)?.[1] ?? '0'))
      .filter((bound) => bound > 0);
    expect(browserBounds.length).toBeGreaterThan(0);
    for (const bound of browserBounds) {
      expect(bound / 1000).toBeLessThan(config.timeoutPerCommand);
    }
  });
});

describe.skipIf(RUNNER === null)(
  'the resolved browser commands carry the runner (AC1, behavioural)',
  () => {
    it('resolves the smoke type and the full suite through the runner', () => {
      const resolved = runPython(RESOLVE_SNIPPET, [
        REPO_ROOT,
        aBrowserTestFile(),
      ]) as ResolvedCommands;

      const browserSmoke = resolved.smoke.filter((command) =>
        command.includes('--project browser'),
      );
      expect(browserSmoke.length).toBeGreaterThan(0);
      for (const command of browserSmoke) {
        expect(command).toContain(RUNNER_INVOCATION);
        expect(command).not.toMatch(/\bvitest run\b/);
      }

      const browserFull = resolved.full.filter((command) =>
        command.includes('--project browser'),
      );
      expect(browserFull.length).toBeGreaterThan(0);
      for (const command of browserFull) {
        expect(command).toContain(RUNNER_INVOCATION);
        expect(command).not.toMatch(/\bvitest run\b/);
      }
    });

    it('resolves a changed browser test to the runner-routed browser group', () => {
      const resolved = runPython(RESOLVE_SNIPPET, [
        REPO_ROOT,
        aBrowserTestFile(),
      ]) as ResolvedCommands;

      const group = resolved.browser_group;
      if (group.commands === null) {
        // No selection: the gate falls back to the full suite, which the test
        // above already pins through the runner.
        expect(group.reason).not.toBe('');
        return;
      }
      expect(group.group).toEqual(['browser']);
      expect(group.commands[0]).toContain(RUNNER_INVOCATION);
      expect(group.commands[0]).toContain('--project browser');
    });
  },
);

describe.skipIf(RUNNER === null)(
  'a pure browser drop is never a test failure (AC4)',
  () => {
    it('classifies the recorded drop as a discarded transient, never a test failure', () => {
      const routed = classifyRecordedDrop('routed');

      // Green after retry: nothing reaches the per-test failure list, so the
      // suite result is green and the gate verdict is green.
      expect(routed.failure_names).toEqual([]);
      // The records are diagnostics on the stable retry-discarded notice.
      expect(routed.discarded_names.length).toBeGreaterThan(0);
      expect(routed.notice_code_constant).toBe(RETRY_DISCARDED_NOTICE);
      expect(routed.notice_code).toBe(RETRY_DISCARDED_NOTICE);
      expect(routed.gate_kind).not.toBe(TEST_FAILURE_KIND);
    });

    it('reproduces the reported defect when the stage is not routed (control)', () => {
      const unrouted = classifyRecordedDrop('unrouted');

      // Without the runner verdict the same bytes are read as frame-only
      // "failures" — the bug: a transport drop recorded as `test_failure`.
      expect(unrouted.failure_names.length).toBeGreaterThan(0);
      expect(unrouted.gate_kind).toBe(TEST_FAILURE_KIND);
    });

    it('reports the discard notice name as the stable machine-readable code', () => {
      expect(classifyRecordedDrop('routed').notice_code_constant).toBe(
        RETRY_DISCARDED_NOTICE,
      );
    });
  },
);
