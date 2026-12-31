/**
 * 1916: The Rising — era-spread CLI (RISE-0MW2VDO91001IPEW).
 *
 * Designer-facing entry point for the spread pass: it prints how evenly the
 * two figure decks are spread across the era chapters — per-chapter counts,
 * the derived mean (`deck size / chapter count`), the tolerance, each
 * chapter's signed deviation and its pass/fail verdict — and maps the result
 * to a CI-usable exit code.
 *
 * Usage:
 *
 *   npm run balance:spread                 # human-readable report
 *   npm run balance:spread -- --json       # machine-readable report
 *
 * Exit codes (also documented in the README):
 *
 * - `0` — every chapter of every deck is within tolerance of its deck's mean.
 * - `1` — at least one chapter is out of tolerance (a CI-usable gate).
 * - `3` — a usage or input error.
 *
 * All measurement lives in `src/TheRisingEraSpread.ts`; this script only does
 * argument parsing, report rendering and exit-code mapping, so it contains no
 * literal deck size or per-chapter count.
 *
 * @module risingEraSpread
 */

import { pathToFileURL } from 'node:url';
import {
  SPREAD_TOLERANCE,
  computeSpread,
  type SpreadReport,
  type SpreadResult,
} from '../src/TheRisingEraSpread';

/** The CLI's documented exit codes (see the header and the README). */
export const SPREAD_EXIT_CODES = {
  inTolerance: 0,
  outOfTolerance: 1,
  usage: 3,
} as const;

const USAGE = `Usage: npm run balance:spread -- [options]

Reports how evenly the two figure decks are spread across the era chapters:
per-chapter counts for both decks, the derived mean, the tolerance, each
chapter's deviation and its pass/fail verdict.

Options:
  --json      print the report as JSON
  -h, --help  show this help

Exit codes:
  0  every chapter of every deck is within ±${SPREAD_TOLERANCE} of its deck's mean
  1  at least one chapter is out of tolerance (a CI-usable gate)
  3  usage or input error`;

/** A usage or input error, mapped to {@link SPREAD_EXIT_CODES.usage}. */
class SpreadCliError extends Error {}

/** Parsed command-line options. */
export interface CliOptions {
  /** Print the report as JSON instead of text. */
  readonly json: boolean;
}

/**
 * Parse the command-line arguments. Returns `'help'` when `--help`/`-h` was
 * requested, the parsed options otherwise. An unknown flag is a hard error so
 * a mistyped flag fails loudly instead of silently rendering a different
 * report.
 */
export function parseArgs(argv: readonly string[]): CliOptions | 'help' {
  let json = false;
  for (const argument of argv) {
    if (argument === '--json') {
      json = true;
    } else if (argument === '--help' || argument === '-h') {
      return 'help';
    } else {
      throw new SpreadCliError(`Unknown argument "${argument}".`);
    }
  }
  return { json };
}

/** Format the derived mean without trailing insignificant zeros (9.43, 9.5, 9). */
function formatMean(value: number): string {
  return `${Math.round(value * 100) / 100}`;
}

/** Format a signed deviation to two decimals with an explicit sign (`+1.57`, `-0.43`, `0.00`). */
function formatDeviation(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  const sign = rounded > 0 ? '+' : rounded < 0 ? '-' : '';
  return `${sign}${Math.abs(rounded).toFixed(2)}`;
}

/** Render one deck's spread block: header line, one row per chapter, overall verdict. */
function renderDeckBlock(name: string, result: SpreadResult): string {
  const failedChapters = result.chapters.filter((chapter) => !chapter.pass).length;
  const columnWidth = Math.max(...result.chapters.map((chapter) => chapter.eraId.length));
  const rows = result.chapters.map((chapter) => {
    const mark = chapter.pass ? 'PASS' : 'FAIL';
    const allowance = chapter.allowance > 0 ? `  (+${chapter.allowance} allowance)` : '';
    return (
      `  ${chapter.eraId.padEnd(columnWidth)}` +
      `  ${String(chapter.count).padStart(3)}` +
      `  ${formatDeviation(chapter.deviation).padStart(6)}` +
      `  ${mark}` +
      allowance
    );
  });
  const overall =
    failedChapters === 0
      ? 'Overall: PASS'
      : `Overall: FAIL (${failedChapters} of ${result.eraCount} chapters out of tolerance)`;
  return [
    `${name} — ${result.deckSize} cards across ${result.eraCount} chapters, mean ${formatMean(result.mean)}, tolerance ±${result.tolerance}`,
    ...rows,
    overall,
  ].join('\n');
}

/**
 * Render the human-readable spread report: per-chapter counts for both decks,
 * the derived mean, tolerance, deviation and pass/fail, plus the combined
 * verdict.
 */
export function renderSpreadReport(report: SpreadReport): string {
  const combined =
    report.pass
      ? `Combined verdict: PASS — every chapter of every deck is within its tolerance (base ±${SPREAD_TOLERANCE} plus any authored chapter allowance)`
      : 'Combined verdict: FAIL — the spread is out of tolerance';
  return [
    'Era-spread report — 1916: The Rising',
    '',
    renderDeckBlock('Spirit deck', report.spirits),
    '',
    renderDeckBlock('Adversary deck', report.adversaries),
    '',
    combined,
  ].join('\n');
}

/** Map a spread report to the documented exit code: 0 in tolerance, 1 out. */
export function spreadExitCode(report: SpreadReport): number {
  return report.pass ? SPREAD_EXIT_CODES.inTolerance : SPREAD_EXIT_CODES.outOfTolerance;
}

/**
 * Run the CLI.
 *
 * @returns The documented exit code.
 */
function main(): number {
  const options = parseArgs(process.argv.slice(2));
  if (options === 'help') {
    console.log(USAGE);
    return SPREAD_EXIT_CODES.inTolerance;
  }

  const report = computeSpread();
  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(renderSpreadReport(report));
  }
  return spreadExitCode(report);
}

// Run only when executed as a script (`tsx scripts/rising-era-spread.ts`).
// Importing the module from a test must not start a report run.
const invokedDirectly =
  typeof process !== 'undefined' &&
  process.argv[1] !== undefined &&
  pathToFileURL(process.argv[1]).href === import.meta.url;

if (invokedDirectly) {
  try {
    process.exitCode = main();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`balance:spread error: ${message}`);
    if (error instanceof SpreadCliError) {
      console.error('\nRun with --help for the command usage.');
    }
    process.exitCode = SPREAD_EXIT_CODES.usage;
  }
}
