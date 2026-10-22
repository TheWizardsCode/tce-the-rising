/**
 * 1916: The Rising — confirmed-clock cadence report
 * (RISE-0MVJZB2HT00239HH, AC1).
 *
 * Runs the seeded headless match harness over a deterministic batch of seeds
 * and reports the confirmed loop's **cadence**: boards to resolution, the
 * clock-cap vs deck-exhaustion end split, the share of matches whose winning
 * cards overshoot the 1916 timeline, and the per-board clock-step
 * distribution. Nothing here changes a rule — it is measurement only, so a
 * retune decision can cite fresh data (AC3/AC4).
 *
 * Usage:
 *
 *   npx vite-node scripts/rising-cadence-report.ts --seeds 1000 --write docs/balance
 *   npx vite-node scripts/rising-cadence-report.ts --seeds 250 --json
 *
 * The default seed prefix and count match the committed sweep test
 * (`tests/the-rising/the-rising-match.test.ts` uses 250 seeds; the F12
 * discovery sweep, RISE-0MV9MDU8N006HC93, measured 1,000).
 *
 * @module risingCadenceReport
 */

import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RISING_FINAL_YEAR, RISING_START_YEAR } from '../src/TheRisingState';
import {
  runHeadlessMatch,
  summariseCadence,
  type HeadlessMatchSummary,
} from '../tests/the-rising/risingMatchHarness';

interface ReportOptions {
  readonly seeds: number;
  readonly seedPrefix: string;
  readonly writeDir: string | null;
  readonly json: boolean;
}

/** Percentile (`p` in `[0, 1]`) of an ascending-sorted sample. */
function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) {
    return 0;
  }
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index] ?? 0;
}

/** Count occurrences of each value, descending by count then ascending by value. */
function tally(values: readonly number[]): Array<[number, number]> {
  const counts = new Map<number, number>();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
}

/** Total occurrences in a sample that are strictly greater than `threshold`. */
function countAbove(sorted: readonly number[], threshold: number): number {
  return sorted.filter((value) => value > threshold).length;
}

function parseArgs(argv: readonly string[]): ReportOptions {
  let seeds = 1000;
  let seedPrefix = 'rising-sweep';
  let writeDir: string | null = null;
  let json = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--seeds') {
      const next = Number(argv[index + 1]);
      if (!Number.isInteger(next) || next <= 0) {
        throw new Error(`--seeds expects a positive integer, got "${argv[index + 1]}"`);
      }
      seeds = next;
      index += 1;
    } else if (arg === '--seed-prefix') {
      seedPrefix = argv[index + 1] ?? seedPrefix;
      index += 1;
    } else if (arg === '--write') {
      writeDir = argv[index + 1] ?? null;
      index += 1;
    } else if (arg === '--json') {
      json = true;
    }
  }
  return { seeds, seedPrefix, writeDir, json };
}

/** The base commit the measurement ran against (best effort). */
function baseCommit(): string {
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

/** Build the machine-readable cadence payload for a sweep. */
function buildReport(summaries: readonly HeadlessMatchSummary[], options: ReportOptions) {
  const cadence = summariseCadence(summaries);
  const steps = summaries
    .flatMap((summary) => [...summary.clockSteps])
    .sort((a, b) => a - b);
  const boards = summaries
    .map((summary) => summary.boardsResolved)
    .sort((a, b) => a - b);
  const endClocks = summaries
    .map((summary) => summary.clock)
    .sort((a, b) => a - b);
  const turns = summaries
    .map((summary) => summary.turns)
    .sort((a, b) => a - b);
  const overshootYears = tally(
    summaries
      .filter((summary) => summary.latestWinningDeathYear > RISING_FINAL_YEAR)
      .map((summary) => summary.latestWinningDeathYear),
  );
  const overrunMatches = summaries.filter(
    (summary) => summary.latestWinningDeathYear > RISING_FINAL_YEAR,
  );

  return {
    generatedAt: new Date().toISOString(),
    baseCommit: baseCommit(),
    seeds: options.seeds,
    seedPrefix: options.seedPrefix,
    clockStart: RISING_START_YEAR,
    clockFinal: RISING_FINAL_YEAR,
    cadence,
    boards: {
      distribution: tally(boards),
      p50: percentile(boards, 0.5),
      p90: percentile(boards, 0.9),
      max: boards[boards.length - 1] ?? 0,
    },
    turns: {
      average:
        turns.length === 0
          ? 0
          : Math.round((turns.reduce((total, count) => total + count, 0) / turns.length) * 100) /
            100,
      p50: percentile(turns, 0.5),
      p90: percentile(turns, 0.9),
      max: turns[turns.length - 1] ?? 0,
    },
    endClocks: {
      distribution: tally(endClocks).slice(0, 10),
      min: endClocks[0] ?? 0,
      p50: percentile(endClocks, 0.5),
      max: endClocks[endClocks.length - 1] ?? 0,
    },
    clockSteps: {
      boardsMeasured: steps.length,
      p50: percentile(steps, 0.5),
      p75: percentile(steps, 0.75),
      p90: percentile(steps, 0.9),
      p95: percentile(steps, 0.95),
      p99: percentile(steps, 0.99),
      max: steps[steps.length - 1] ?? 0,
      above100: countAbove(steps, 100),
      above300: countAbove(steps, 300),
      above600: countAbove(steps, 600),
    },
    overshoot: {
      matches: overrunMatches.length,
      rate: cadence.overshootRate,
      years: overshootYears.slice(0, 15),
      clockCapAndOvershoot: overrunMatches.filter((summary) => summary.endReason === 'clock-1916')
        .length,
    },
    outcomes: {
      playerWins: summaries.filter((summary) => summary.outcome.winner === 'player').length,
      ties: summaries.filter((summary) => summary.outcome.tie).length,
    },
  };
}

/** Render the report payload as Markdown. */
function renderMarkdown(report: ReturnType<typeof buildReport>): string {
  const { cadence } = report;
  const pct = (value: number) => `${(value * 100).toFixed(1)}%`;
  const list = (entries: Array<[number, number]>) =>
    entries.map(([value, count]) => `${value}×${count}`).join(', ') || '—';

  return [
    '# Confirmed-clock cadence report',
    '',
    `Generated ${report.generatedAt} from base commit \`${report.baseCommit}\` by \`scripts/rising-cadence-report.ts\`.`,
    '',
    '## Sample',
    '',
    `- Seeds: **${report.seeds}** (\`${report.seedPrefix}-0\` … \`${report.seedPrefix}-${report.seeds - 1}\`)`,
    `- Deck: the shipped 66-spirit roster (\`src/data/adversaries.json\`)`,
    '',
    '## Headline cadence',
    '',
    '| Metric | Value |',
    '| --- | --- |',
    `| Matches | ${cadence.matches} |`,
    `| Average boards resolved | ${cadence.averageBoards.toFixed(2)} |`,
    `| Median boards resolved | ${cadence.medianBoards} |`,
    `| Ends at 1916 clock cap | ${cadence.clockCapMatches} (${pct(cadence.matches === 0 ? 0 : cadence.clockCapMatches / cadence.matches)}) |`,
    `| Ends by deck exhaustion | ${cadence.deckExhaustedMatches} (${pct(cadence.matches === 0 ? 0 : cadence.deckExhaustedMatches / cadence.matches)}) |`,
    `| Matches overshooting 1916 | ${cadence.overshootMatches} (${pct(cadence.overshootRate)}) |`,
    `| Average per-board clock step | ${cadence.averageClockStep} years |`,
    `| Max per-board clock step | ${cadence.maxClockStep} years |`,
    '',
    '## Boards resolved per match',
    '',
    `- Distribution (count×matches): ${list(report.boards.distribution)}`,
    `- p50 ${report.boards.p50}, p90 ${report.boards.p90}, max ${report.boards.max}`,
    `- Player turns per match: average ${report.turns.average}, p50 ${report.turns.p50}, p90 ${report.turns.p90}, max ${report.turns.max}`,
    '',
    '## Per-board clock step',
    '',
    `- Boards measured: ${report.clockSteps.boardsMeasured}`,
    `- p50 ${report.clockSteps.p50}, p75 ${report.clockSteps.p75}, p90 ${report.clockSteps.p90}, p95 ${report.clockSteps.p95}, p99 ${report.clockSteps.p99}, max ${report.clockSteps.max}`,
    `- Steps above 100 years: ${report.clockSteps.above100}; above 300: ${report.clockSteps.above300}; above 600: ${report.clockSteps.above600}`,
    '',
    '## Overshoot (raw latest winning death year > 1916)',
    '',
    `- Overshooting matches: ${report.overshoot.matches} (${pct(report.overshoot.rate)}), of which ${report.overshoot.clockCapAndOvershoot} ended at the clock cap`,
    `- Raw latest winning death years (year×matches): ${list(report.overshoot.years)}`,
    '',
    '## End clock',
    '',
    `- min ${report.endClocks.min}, p50 ${report.endClocks.p50}, max ${report.endClocks.max}`,
    `- Most common end clocks (year×matches): ${list(report.endClocks.distribution)}`,
    '',
    '## Outcomes',
    '',
    `- Player wins (ties count as player wins): ${report.outcomes.playerWins}; ties: ${report.outcomes.ties}`,
    '',
  ].join('\n');
}

function main(): void {
  const options = parseArgs(process.argv.slice(2));
  const summaries = Array.from({ length: options.seeds }, (_, index) =>
    runHeadlessMatch(`${options.seedPrefix}-${index}`),
  );
  const report = buildReport(summaries, options);

  if (options.writeDir !== null) {
    mkdirSync(options.writeDir, { recursive: true });
    writeFileSync(
      join(options.writeDir, 'confirmed-clock-cadence.json'),
      `${JSON.stringify(report, null, 2)}\n`,
      'utf8',
    );
    writeFileSync(
      join(options.writeDir, 'confirmed-clock-cadence.md'),
      renderMarkdown(report),
      'utf8',
    );
  }

  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  console.log(renderMarkdown(report));
}

main();
