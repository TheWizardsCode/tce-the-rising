/**
 * Typed test profiles via the local test extension (RISE-0MX1XYY7K003S0L0).
 *
 * `.pi/skills_extensions/test/extension.json` activates the test skill's
 * typed-run mechanism (`resolve_type_commands`): `--type unit|smoke|fast`
 * resolve to the project's own commands instead of failing with "No commands
 * resolved ...". `full` is deliberately **omitted** so `--type full` (and a
 * bare invocation) keep resolving through the pinned `.pi/test-config.json`
 * `suiteCommands` verbatim — the dev-push gate command list is unchanged.
 *
 * This spec pins the contract two ways:
 *
 * 1. **Config shape** (pure TypeScript, always runs) — the extension file
 *    exists, defines the minimum types `unit` and `smoke` plus the local
 *    `fast` type, and does **not** define `full`; each type maps to its
 *    exact pinned command string.
 * 2. **Behavioural proof** (runs the real resolver over the real extension)
 *    — `resolve_type_commands` itself, never a re-implementation, decides
 *    the commands. The runner is resolved exactly as the pre-push hook
 *    resolves it (`<repo>/skill/test/scripts/run_tests.py`, else
 *    `$HOME/.pi/agent/skills/test/scripts/run_tests.py`); when neither
 *    exists (no framework install), the behavioural tests skip — the
 *    config-shape assertions above still run everywhere.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '../..');
const TEST_CONFIG = JSON.parse(
  fs.readFileSync(path.join(REPO_ROOT, '.pi', 'test-config.json'), 'utf8'),
) as { suiteCommands: string[] };

const EXTENSION_PATH = path.join(
  REPO_ROOT,
  '.pi',
  'skills_extensions',
  'test',
  'extension.json',
);

/** The exact smoke command the extension must carry (pinned form, AC A2).
 * Routed through the core retry runner (RISE-0MX4QPZJN0053X0S) so a dropped
 * browser socket on a loaded host is retried instead of failing the stage. */
const SMOKE_COMMAND =
  'npx tsx core/scripts/vitest-run-with-retry.ts --project browser --timeout-ms 1200000 tests/the-rising/the-rising-smoke.browser.test.ts';
/** The exact fast command the extension must carry (agreed with the fast
 * profile child RISE-0MX1XYZ2W0095J91, AC A3). */
const FAST_COMMAND = 'npm --silent run test:dev';

interface ExtensionFile {
  types: Record<string, string[]>;
}

function readExtension(): ExtensionFile {
  expect(fs.existsSync(EXTENSION_PATH), `${EXTENSION_PATH} must exist`).toBe(true);
  return JSON.parse(
    fs.readFileSync(EXTENSION_PATH, 'utf8'),
  ) as ExtensionFile;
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
 * Ask the real `resolve_type_commands` for a test type's command list (or
 * the bare-invocation default when type is null). Returns null when the
 * runner (or python3) is unavailable.
 */
function commandsForType(type: string | null): string[] | null {
  const runner = resolveTestRunner(REPO_ROOT);
  if (!runner) return null;
  const skillsRoot = path.resolve(path.dirname(runner), '..', '..');
  // Build one line that calls resolve_type_commands either bare (defaults to
  // "full") or with an explicit test_type.
  const call =
    type === null
      ? 'resolve_type_commands(root)'
      : `resolve_type_commands(root, test_type=${JSON.stringify(type)})`;
  const snippet = [
    'import json, sys',
    'sys.path.insert(0, sys.argv[1])',
    'from test.scripts.run_tests import resolve_type_commands',
    'root = sys.argv[2]',
    `commands = ${call}`,
    'print(json.dumps(commands))',
  ].join('\n');

  const result = spawnSync(
    'python3',
    ['-c', snippet, skillsRoot, REPO_ROOT],
    {
      encoding: 'utf8',
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
    },
  );
  if (result.status !== 0) {
    throw new Error(
      `test-skill resolver failed (status ${result.status}):\n${result.stderr}`,
    );
  }
  return JSON.parse(result.stdout.trim()) as string[];
}

const runnerMissing = resolveTestRunner(REPO_ROOT) === null;

describe('typed test profiles extension (RISE-0MX1XYY7K003S0L0)', () => {
  it('defines unit, smoke and fast but not full (A1)', () => {
    const { types } = readExtension();
    expect(Object.keys(types).sort()).toEqual(['fast', 'smoke', 'unit']);
  });

  it('maps unit to the pinned unit command (A2)', () => {
    expect(readExtension().types.unit).toEqual(['npm --silent test']);
  });

  it('maps smoke to the pinned browser smoke command (A2)', () => {
    expect(readExtension().types.smoke).toEqual([SMOKE_COMMAND]);
  });

  it('maps fast to the agreed fast subset command (A3)', () => {
    expect(readExtension().types.fast).toEqual([FAST_COMMAND]);
  });
});

describe.skipIf(runnerMissing)(
  'behavioural proof against the real typed resolver',
  () => {
    it('resolves unit to the pinned unit command, never the convention error (A4)', () => {
      expect(commandsForType('unit')).toEqual(['npm --silent test']);
    });

    it('resolves smoke to the browser smoke command (A5)', () => {
      expect(commandsForType('smoke')).toEqual([SMOKE_COMMAND]);
    });

    it('resolves fast to the agreed fast subset command (A3)', () => {
      expect(commandsForType('fast')).toEqual([FAST_COMMAND]);
    });

    it('resolves full to the pinned suiteCommands verbatim, unchanged gate (A6)', () => {
      expect(commandsForType('full')).toEqual(TEST_CONFIG.suiteCommands);
    });

    it('resolves a bare invocation to the pinned suiteCommands verbatim (A6)', () => {
      expect(commandsForType(null)).toEqual(TEST_CONFIG.suiteCommands);
    });
  },
);
