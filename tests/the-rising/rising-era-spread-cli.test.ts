/**
 * `npm run balance:spread` CLI contract (RISE-0MW2VDO91001IPEW).
 *
 * The pure measurement lives in `src/TheRisingEraSpread.ts` and is covered by
 * `TheRisingEraSpread.test.ts`. This file proves the process contract — the
 * human report, the `--json` payload, the exit-code mapping, the npm wiring
 * and the README documentation — by spawning the real script.
 *
 * Every live-data expectation is **derived** from `computeSpread()`,
 * `ERAS` or `SPREAD_TOLERANCE` — never a literal deck size or per-chapter
 * count — so the assertions stay valid whichever values the shipped data
 * carries. The in-process tests exercise the exported helpers
 * (`parseArgs`, `renderSpreadReport`, `spreadExitCode`) directly on small
 * hand-checkable fixtures to prove both exit-code branches deterministically.
 */

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ERAS } from '../../src/TheRisingContent';
import {
  SPREAD_TOLERANCE,
  computeSpread,
  type SpreadReport,
} from '../../src/TheRisingEraSpread';
import {
  SPREAD_EXIT_CODES,
  parseArgs,
  renderSpreadReport,
  spreadExitCode,
} from '../../scripts/rising-era-spread';

const REPOSITORY_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SCRIPT = join(REPOSITORY_ROOT, 'scripts/rising-era-spread.ts');
const TSX = join(REPOSITORY_ROOT, 'node_modules/.bin/tsx');

interface CliRun {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

function runCli(args: readonly string[]): CliRun {
  const result = spawnSync(TSX, [SCRIPT, ...args], {
    cwd: REPOSITORY_ROOT,
    encoding: 'utf8',
    env: { ...process.env, GAMES_CONFIG: 'game' },
  });
  if (result.error) {
    throw result.error;
  }
  return {
    status: result.status ?? -1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

/** A synthetic in-tolerance report: 8 cards over 2 eras, mean 4, deviations ±1. */
function inToleranceReport(): SpreadReport {
  const deck = {
    deckSize: 8,
    eraCount: 2,
    mean: 4,
    tolerance: SPREAD_TOLERANCE,
    chapters: [
      { eraId: 'a', count: 5, deviation: 1, allowance: 0, pass: true },
      { eraId: 'b', count: 3, deviation: -1, allowance: 0, pass: true },
    ],
    pass: true,
  };
  return { spirits: deck, adversaries: deck, pass: true };
}

/** A synthetic out-of-tolerance report: the adversary deck deviates ±2. */
function outOfToleranceReport(): SpreadReport {
  const balanced = {
    deckSize: 8,
    eraCount: 2,
    mean: 4,
    tolerance: SPREAD_TOLERANCE,
    chapters: [
      { eraId: 'a', count: 5, deviation: 1, allowance: 0, pass: true },
      { eraId: 'b', count: 3, deviation: -1, allowance: 0, pass: true },
    ],
    pass: true,
  };
  return {
    spirits: balanced,
    adversaries: {
      ...balanced,
      chapters: [
        { eraId: 'a', count: 6, deviation: 2, allowance: 0, pass: false },
        { eraId: 'b', count: 2, deviation: -2, allowance: 0, pass: false },
      ],
      pass: false,
    },
    pass: false,
  };
}

describe('rising-era-spread CLI — reports and exit codes', () => {
  it('prints the human-readable report for both decks and maps the verdict to the exit code', () => {
    const run = runCli([]);
    const report = computeSpread();

    // The exit code always agrees with the model's derived verdict.
    expect(run.status).toBe(report.pass ? 0 : 1);

    expect(run.stdout).toContain('Era-spread report — 1916: The Rising');
    expect(run.stdout).toContain('Spirit deck');
    expect(run.stdout).toContain('Adversary deck');
    expect(run.stdout).toContain('cards across');
    expect(run.stdout).toContain('mean ');
    expect(run.stdout).toContain(`tolerance ±${SPREAD_TOLERANCE}`);
    expect(run.stdout).toContain('Overall: ');
    expect(run.stdout).toContain('Combined verdict: ');
    expect(run.stdout).toContain('PASS');
    // Every era chapter and every derived per-chapter count is reported.
    for (const era of ERAS) {
      expect(run.stdout).toContain(era.id);
    }
    for (const chapter of report.spirits.chapters) {
      expect(run.stdout).toContain(String(chapter.count));
    }
  });

  it('prints the exact model report as JSON with --json', () => {
    const run = runCli(['--json']);
    const expected = computeSpread();

    expect(run.status).toBe(expected.pass ? 0 : 1);
    expect(JSON.parse(run.stdout) as SpreadReport).toEqual(expected);
  });
});

describe('rising-era-spread CLI — usage contract', () => {
  it('prints the usage and exits 0 with --help', () => {
    const run = runCli(['--help']);

    expect(run.status).toBe(SPREAD_EXIT_CODES.inTolerance);
    expect(run.stdout).toContain('Usage: npm run balance:spread -- [options]');
    expect(run.stdout).toContain('--json');
    expect(run.stdout).toContain('Exit codes:');
    expect(run.stdout).toContain('usage or input error');
  });

  it('rejects an unknown flag with the usage exit code and names the flag', () => {
    const run = runCli(['--bogus']);

    expect(run.status).toBe(SPREAD_EXIT_CODES.usage);
    expect(run.stderr).toContain('Unknown argument "--bogus".');
    expect(run.stderr).toContain('Run with --help for the command usage.');
  });
});

describe('rising-era-spread CLI — exported helpers (in-process)', () => {
  it('parses --json and -h/--help and rejects unknown flags', () => {
    expect(parseArgs([])).toEqual({ json: false });
    expect(parseArgs(['--json'])).toEqual({ json: true });
    expect(parseArgs(['--help'])).toBe('help');
    expect(parseArgs(['-h'])).toBe('help');
    expect(() => parseArgs(['--nope'])).toThrow(/Unknown argument "--nope"/);
  });

  it('maps an in-tolerance report to exit 0 and an out-of-tolerance one to exit 1', () => {
    expect(spreadExitCode(inToleranceReport())).toBe(SPREAD_EXIT_CODES.inTolerance);
    expect(spreadExitCode(outOfToleranceReport())).toBe(SPREAD_EXIT_CODES.outOfTolerance);
  });

  it('renders per-deck headers, chapter rows, overall and combined verdicts', () => {
    const text = renderSpreadReport(outOfToleranceReport());

    expect(text).toContain('Era-spread report — 1916: The Rising');
    expect(text).toContain('Spirit deck — 8 cards across 2 chapters, mean 4, tolerance ±1');
    expect(text).toContain('Adversary deck — 8 cards across 2 chapters, mean 4, tolerance ±1');
    expect(text).toContain('Overall: PASS');
    expect(text).toContain('Overall: FAIL (2 of 2 chapters out of tolerance)');
    expect(text).toContain('Combined verdict: FAIL — the spread is out of tolerance');
    expect(renderSpreadReport(inToleranceReport())).toContain(
      `Combined verdict: PASS — every chapter of every deck is within its tolerance (base ±${SPREAD_TOLERANCE} plus any authored chapter allowance)`,
    );
  });

  it('marks a chapter that uses an authored allowance in the rendered rows', () => {
    const report = inToleranceReport();
    const withAllowance: SpreadReport = {
      ...report,
      spirits: {
        ...report.spirits,
        chapters: [
          { eraId: 'a', count: 5, deviation: 1, allowance: 1, pass: true },
          { eraId: 'b', count: 3, deviation: -1, allowance: 0, pass: true },
        ],
      },
    };
    const text = renderSpreadReport(withAllowance);
    expect(text).toContain('(+1 allowance)');
    expect(text).not.toContain('(+0 allowance)');
  });
});

describe('rising-era-spread CLI — wiring and documentation', () => {
  it('is bound to the balance:spread npm script', () => {
    const pkg = JSON.parse(readFileSync(join(REPOSITORY_ROOT, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };

    expect(pkg.scripts['balance:spread']).toBe('tsx scripts/rising-era-spread.ts');
  });

  it('documents the command, its flags and the exit-code contract in the README', () => {
    const readme = readFileSync(join(REPOSITORY_ROOT, 'README.md'), 'utf8');

    expect(readme).toContain('### Spread tooling');
    expect(readme).toContain('npm run balance:spread');
    expect(readme).toContain('--json');
    for (const code of Object.values(SPREAD_EXIT_CODES)) {
      expect(readme).toContain(`| \`${code}\` |`);
    }
  });
});
