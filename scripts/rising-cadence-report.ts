/**
 * 1916: The Rising — confirmed-clock cadence report
 * (RISE-0MVJZB2HT00239HH, AC1).
 *
 * Runs the seeded headless match harness over a deterministic batch of seeds
 * and reports the confirmed loop's **cadence**: boards to resolution, the
 * clock-cap vs deck-exhaustion end split, the share of matches whose **stored
 * clock** overshoots the 1916 timeline (the balance target, AC3), the raw
 * latest-winning-death-year input it is derived from, and the per-board
 * clock-step distribution. Nothing here changes a rule — it is measurement
 * only, so a retune decision can cite fresh data (AC3/AC4).
 *
 * It also reports the **dead-ends** the harness's old `pass` fudge masked
 * (RISE-0MVLJDRFV009EQO7) and the **discard** actions that now replace them
 * (RISE-0MVLJDZ3H008G5VY): the seeds on which a side had no legal action, the
 * count and the seed names, and the number of discards each side took, so the
 * dead-end-elimination slice can prove the escapes removed the stalls rather
 * than hid them. The end-reason split and cadence figures are reported on both
 * sides of the change, so the pre-change baseline and the post-change sweep are
 * directly comparable (AC4/AC5).
 *
 * The report records the **balance metrics** the dead-end elimination slice
 * compares against its pre-change baseline (RISE-0MVLJDZ3H008G5VY AC4): win
 * rate (ties count as player wins), the end-reason split (clock 1916, deck
 * exhaustion, `stuck`, `turn-cap`), average end clock, average victory points
 * and average match length (player turns).
 *
 * Every generated report also states the retune rule it measured — the
 * {@link CONFIRMED_CLOCK_MAX_STEP_YEARS} per-board step cap and the
 * {@link RISING_FINAL_YEAR} clamp — and compares the result against the
 * pre-retune baseline recorded in `docs/balance/confirmed-clock-cadence-decision.md`
 * (RISE-0MVJZB2HT00239HH, committed at `bf7a7ad`).
 *
 * Usage:
 *
 *   npx vite-node scripts/rising-cadence-report.ts --seeds 1000 --write docs/balance
 *   npx vite-node scripts/rising-cadence-report.ts --seeds 250 --json
 *   npx vite-node scripts/rising-cadence-report.ts --seeds 250 --mechanic latestDeath --json
 *   npx vite-node scripts/rising-cadence-report.ts --seeds 250 --mechanic progressiveFaceOff --json
 *
 * The default seed prefix and count match the committed sweep test
 * (`tests/the-rising/the-rising-match.test.ts` uses 250 seeds; the F12
 * discovery sweep, RISE-0MV9MDU8N006HC93, measured 1,000). A 1,000-seed run is
 * the reproducible dead-end baseline required by RISE-0MVLJDRFV009EQO7 (AC3).
 *
 * **Mechanic selection (RISE-0MVM8CV06006B3AW).** Without `--mechanic` the
 * sweep measures the build-resolved mechanic ({@link getProgressionMechanic}).
 * Pass `--mechanic latestDeath|progressiveFaceOff` to pin the other one, so
 * the per-mechanic cadence comparison (end-to-end verification sweep, parent
 * epic AC8) is a like-for-like measurement of one mechanic. Under
 * `progressiveFaceOff` the clock-driven fields are inert by design (the death
 * clock is bypassed), so the report's clock-cadence sections read as zero or
 * empty and the meaningful cadence is `averageImmediateFaceOffs`,
 * `averageTimelineShifts`, `turns` and the `last-slot` end-reason split.
 *
 * @module risingCadenceReport
 */

import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RISING_FINAL_YEAR, RISING_START_YEAR } from '../src/TheRisingState';
import { CONFIRMED_CLOCK_MAX_STEP_YEARS } from '../src/TheRisingClock';
import type { ProgressionMechanic } from '../src/TheRisingProgression';
import {
  runHeadlessSweep,
  sweepSeeds,
  type HeadlessSweepSummary,
} from '../tests/the-rising/risingMatchHarness';

/**
 * The pre-retune baseline this report compares against
 * (`docs/balance/confirmed-clock-cadence-decision.md`, RISE-0MVJZB2HT00239HH at
 * `bf7a7ad`: 1,000 seeds, 66-card deck). Recorded here so every regenerated
 * report is self-contained evidence of the before/after delta.
 */
const PRE_RETUNE_BASELINE = {
  label: 'pre-retune (RISE-0MVJZB2HT00239HH, bf7a7ad)',
  averageBoards: 2.1,
  medianBoards: 2,
  singleBoardRate: 0.434,
  clockCapRate: 1,
  deckExhaustedRate: 0,
  overshootRate: 0.303,
  averageTurns: 21.19,
  clockStepP50: 139,
  clockStepP95: 757,
  maxClockStep: 784,
} as const;

/**
 * The work items the regenerated report traces back to (parent AC7): the
 * accepted decision, the original cadence flag, the stale baseline, the
 * grace-turn rule, the deck growth, the core-loop epic and the retune pair
 * that implemented and measured it.
 */
const TRACEABILITY = [
  ['RISE-0MVJZB2HT00239HH', 'Re-evaluate confirmed-clock cadence — decision and pre-retune baseline'],
  ['RISE-0MVB9KHH5008WFVX', 'Original deferred cadence flag'],
  ['RISE-0MV9MDU8N006HC93', 'F12 end-to-end sweep (stale 22-card baseline)'],
  ['RISE-0MVCG55LR0095AJJ', 'Grace turn / side-full end-of-round trigger'],
  ['RISE-0MVEX1Y9I0008QSK', 'Deck growth 22 → 66 spirits'],
  ['RISE-0MV75X0CS0059QL1', 'Core-loop epic (confirmed-loop rules)'],
  ['RISE-0MVK049JA002FAIX', 'Retune parent: cap the per-board advance and clamp the clock'],
  ['RISE-0MVKU0ULC004MH6X', 'Implementation: 300-year step cap + 1916 clamp'],
  ['RISE-0MVKU0XAY0082QO6', 'Re-measure cadence, retune sweep thresholds, publish this report'],
  ['RISE-0MVLFNI8I004PK1B', 'Parent: enforce chronological placement + add discard (dead-end elimination)'],
  ['RISE-0MVLJDRFV009EQO7', 'Dead-end sweep instrumentation and pre-change baseline (masked stalls)'],
  ['RISE-0MVLJDVY600636W9', 'Ordered placement for the adversary (state and AI slice)'],
  ['RISE-0MVLJDY46000S9I7', 'Discard interaction, layout and AI discard policy (UI slice)'],
  ['RISE-0MVLJDZ3H008G5VY', 'Dead-end elimination sweep and balance (this report: pass replaced by discard, zero masked stalls)'],
] as const;

interface ReportOptions {
  readonly seeds: number;
  readonly seedPrefix: string;
  readonly writeDir: string | null;
  readonly json: boolean;
  /** The mechanic to sweep, or `null` to measure the build-resolved one. */
  readonly mechanic: ProgressionMechanic | null;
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
  let mechanic: ProgressionMechanic | null = null;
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
    } else if (arg === '--mechanic') {
      const value = argv[index + 1] ?? '';
      if (value !== 'latestDeath' && value !== 'progressiveFaceOff') {
        throw new Error(
          `--mechanic expects latestDeath | progressiveFaceOff, got "${value}"`,
        );
      }
      mechanic = value;
      index += 1;
    }
  }
  return { seeds, seedPrefix, writeDir, json, mechanic };
}

/** The base commit the measurement ran against (best effort, `-dirty` when the tree is dirty). */
function baseCommit(): string {
  try {
    const head = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
    const dirty = execSync('git status --porcelain', { encoding: 'utf8' }).trim().length > 0;
    return dirty ? `${head}-dirty` : head;
  } catch {
    return 'unknown';
  }
}

/** Build the machine-readable cadence payload for a sweep. */
function buildReport(sweep: HeadlessSweepSummary, options: ReportOptions) {
  const summaries = sweep.summaries;
  const cadence = sweep.cadence;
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
      .filter((summary) => summary.clock > RISING_FINAL_YEAR)
      .map((summary) => summary.clock),
  );
  const overrunMatches = summaries.filter(
    (summary) => summary.clock > RISING_FINAL_YEAR,
  );
  const rawOvershootYears = tally(
    summaries
      .filter((summary) => summary.latestWinningDeathYear > RISING_FINAL_YEAR)
      .map((summary) => summary.latestWinningDeathYear),
  );
  const rawOverrunMatches = summaries.filter(
    (summary) => summary.latestWinningDeathYear > RISING_FINAL_YEAR,
  );
  const singleBoardMatches = boards.filter((count) => count === 1).length;

  return {
    generatedAt: new Date().toISOString(),
    baseCommit: baseCommit(),
    mechanic: cadence.mechanic,
    seeds: options.seeds,
    seedPrefix: options.seedPrefix,
    clockStart: RISING_START_YEAR,
    clockFinal: RISING_FINAL_YEAR,
    clockStepCap: CONFIRMED_CLOCK_MAX_STEP_YEARS,
    baseline: PRE_RETUNE_BASELINE,
    traceability: TRACEABILITY.map(([id, description]) => ({ id, description })),
    cadence,
    boards: {
      distribution: tally(boards),
      singleBoardMatches,
      singleBoardRate: boards.length === 0 ? 0 : singleBoardMatches / boards.length,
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
      average: sweep.endClock.average,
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
    rawOvershoot: {
      matches: rawOverrunMatches.length,
      rate: cadence.rawOvershootRate,
      years: rawOvershootYears.slice(0, 15),
      clockCapAndOvershoot: rawOverrunMatches.filter(
        (summary) => summary.endReason === 'clock-1916',
      ).length,
    },
    outcomes: {
      playerWins: summaries.filter((summary) => summary.outcome.winner === 'player').length,
      ties: summaries.filter((summary) => summary.outcome.tie).length,
      // Ties count as player wins (`evaluateConfirmedMatchOutcome`), so the win
      // rate is the share of matches the player did not lose.
      winRate:
        summaries.length === 0
          ? 0
          : Math.round(
              (summaries.filter((summary) => summary.outcome.winner === 'player').length /
                summaries.length) *
                10000,
            ) / 10000,
      averagePlayerVp: sweep.victoryPoints.playerAverage,
      averageAdversaryVp: sweep.victoryPoints.adversaryAverage,
    },
    deadEnds: {
      maskedStallMatches: sweep.maskedStallSeeds.length,
      maskedStallSeeds: sweep.maskedStallSeeds,
      maskedStallTurns: sweep.maskedStallTurns,
      maskedStallBySide: sweep.maskedStallBySide,
      illegalTransitionSeeds: sweep.illegalTransitionSeeds,
      discardSeeds: sweep.discardSeeds,
      discards: sweep.discards,
      endReasons: cadence.endReasons,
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
    '## Retune rule measured',
    '',
    `- Per-board clock step cap: **${report.clockStepCap} years** (\`CONFIRMED_CLOCK_MAX_STEP_YEARS\`, \`src/TheRisingClock.ts\`)`,
    `- Stored clock clamp: **${report.clockFinal}** (\`RISING_FINAL_YEAR\`) — the clock is never recorded after 1916`,
    `- Rule: \`clock = min(min(max(clock, latest winning death year), clock + ${report.clockStepCap}), ${report.clockFinal})\``,
    '',
    '**Overshoot** below is measured on the **stored end clock** after the clamp (the accepted',
    "decision's definition, and the retune target). The **raw** latest winning death year is",
    'reported separately as the cadence *input*: it is not clamped by the rule.',
    '',
    '## Sample',
    '',
    `- Seeds: **${report.seeds}** (\`${report.seedPrefix}-0\` … \`${report.seedPrefix}-${report.seeds - 1}\`)`,
    `- Deck: the shipped 66-spirit roster (\`src/data/adversaries.json\`)`,
    `- Mechanic: **${report.mechanic}** (${report.mechanic === 'progressiveFaceOff' ? 'the death-date clock is bypassed, so the clock cadence fields below read zero/empty by design' : 'the confirmed death-date clock loops the board cadence'})`,
    '',
    '## Headline cadence',
    '',
    '| Metric | Value |',
    '| --- | --- |',
    `| Matches | ${cadence.matches} |`,
    `| Average boards resolved | ${cadence.averageBoards.toFixed(2)} |`,
    `| Median boards resolved | ${cadence.medianBoards} |`,
    `| Single-board matches | ${report.boards.singleBoardMatches} (${pct(report.boards.singleBoardRate)}) |`,
    `| Ends at 1916 clock cap | ${cadence.clockCapMatches} (${pct(cadence.matches === 0 ? 0 : cadence.clockCapMatches / cadence.matches)}) |`,
    `| Ends by deck exhaustion | ${cadence.deckExhaustedMatches} (${pct(cadence.matches === 0 ? 0 : cadence.deckExhaustedMatches / cadence.matches)}) |`,
    `| Matches overshooting 1916 (stored clock) | ${cadence.overshootMatches} (${pct(cadence.overshootRate)}) |`,
    `| Matches overshooting 1916 (raw winning year) | ${cadence.rawOvershootMatches} (${pct(cadence.rawOvershootRate)}) |`,
    `| Average per-board clock step | ${cadence.averageClockStep} years |`,
    `| Max per-board clock step | ${cadence.maxClockStep} years |`,
    '',
    '## Before / after the retune',
    '',
    `Baseline: **${report.baseline.label}** (1,000 seeds, 66-card deck).`,
    '',
    '| Metric | Before | After (this sweep) |',
    '| --- | --- | --- |',
    `| Average boards resolved | ${report.baseline.averageBoards.toFixed(2)} | ${cadence.averageBoards.toFixed(2)} |`,
    `| Median boards resolved | ${report.baseline.medianBoards} | ${cadence.medianBoards} |`,
    `| Single-board matches | ${pct(report.baseline.singleBoardRate)} | ${pct(report.boards.singleBoardRate)} |`,
    `| Ends at 1916 clock cap | ${pct(report.baseline.clockCapRate)} | ${pct(cadence.matches === 0 ? 0 : cadence.clockCapMatches / cadence.matches)} |`,
    `| Ends by deck exhaustion | ${pct(report.baseline.deckExhaustedRate)} | ${pct(cadence.matches === 0 ? 0 : cadence.deckExhaustedMatches / cadence.matches)} |`,
    `| Matches overshooting 1916 (stored clock) | ${pct(report.baseline.overshootRate)} | ${pct(cadence.overshootRate)} |`,
    `| Average player turns per match | ${report.baseline.averageTurns.toFixed(2)} | ${report.turns.average} |`,
    `| Per-board clock step p50 / p95 / max | ${report.baseline.clockStepP50} / ${report.baseline.clockStepP95} / ${report.baseline.maxClockStep} | ${report.clockSteps.p50} / ${report.clockSteps.p95} / ${report.clockSteps.max} |`,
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
    `- No step may exceed the ${report.clockStepCap}-year cap.`,
    '',
    '## Overshoot (stored end clock > 1916)',
    '',
    `- Overshooting matches: ${report.overshoot.matches} (${pct(report.overshoot.rate)}), of which ${report.overshoot.clockCapAndOvershoot} ended at the clock cap`,
    `- Stored end clocks after 1916 (year×matches): ${list(report.overshoot.years)}`,
    '',
    '### Raw input (latest winning death year > 1916)',
    '',
    `- Matches whose winners date past 1916: ${report.rawOvershoot.matches} (${pct(report.rawOvershoot.rate)}), of which ${report.rawOvershoot.clockCapAndOvershoot} ended at the clock cap`,
    `- Raw latest winning death years (year×matches): ${list(report.rawOvershoot.years)}`,
    '',
    '## End clock',
    '',
    `- min ${report.endClocks.min}, p50 ${report.endClocks.p50}, max ${report.endClocks.max}, average ${report.endClocks.average}`,
    `- Most common end clocks (year×matches): ${list(report.endClocks.distribution)}`,
    '',
    '## Outcomes',
    '',
    `- Player win rate (ties count as player wins): ${pct(report.outcomes.winRate)} — ${report.outcomes.playerWins} wins, ${report.outcomes.ties} ties`,
    `- Average victory points: player ${report.outcomes.averagePlayerVp}, adversary ${report.outcomes.averageAdversaryVp}`,
    `- Average match length: ${report.turns.average} player turns (p50 ${report.turns.p50}, p90 ${report.turns.p90}, max ${report.turns.max})`,
    '',
    '## Dead-ends masked by the old `pass` path',
    '',
    'A **masked stall** was a turn on which a side had **no legal action** — no legal',
    'placement, no legal draw and no legal discard — so the harness\'s bare `pass` was',
    'the only progress available. The discard action replaced that pass',
    '(RISE-0MVLJDZ3H008G5VY AC1): a full side at the hand cap discards, a full side',
    'with a legal draw draws, and the sweep must therefore record **zero** masked',
    'stalls and zero `stuck` outcomes (RISE-0MVLJDRFV009EQO7 was the measurement that',
    'proved the pre-change dead-ends; this sweep proves their removal).',
    '',
    `- Matches with at least one masked stall: ${report.deadEnds.maskedStallMatches} (${pct(report.seeds === 0 ? 0 : report.deadEnds.maskedStallMatches / report.seeds)})`,
    `- Masked-stall turns (all sides): ${report.deadEnds.maskedStallTurns}`,
    `- By side: player ${report.deadEnds.maskedStallBySide.player}, adversary ${report.deadEnds.maskedStallBySide.adversary}`,
    `- End-reason split: ${Object.entries(report.deadEnds.endReasons)
      .map(([reason, count]) => `${reason} ${count}`)
      .join(', ')}`,
    `- Masked-stall seeds: ${report.deadEnds.maskedStallSeeds.length === 0 ? '— (none)' : report.deadEnds.maskedStallSeeds.join(', ')}`,
    `- Discard escapes taken: player ${report.deadEnds.discards.player}, adversary ${report.deadEnds.discards.adversary} (${report.deadEnds.discardSeeds.length} of ${report.seeds} seeds)`,
    `- Seeds with illegal transitions: ${report.deadEnds.illegalTransitionSeeds.length === 0 ? '—' : report.deadEnds.illegalTransitionSeeds.join(', ')}`,
    '',
    '> A sweep that records **0** masked stalls, **0** `stuck` and **0** `turn-cap`',
    '> outcomes while leaving the cadence targets unchanged is the ordered-placement/',
    '> discard dead-end-elimination proof (RISE-0MVLJDZ3H008G5VY AC1/AC7).',
    '',
    '## Traceability',
    '',
    ...report.traceability.map((item) => `- **${item.id}** — ${item.description}`),
    '',
    'MEASUREMENT-ONLY: this report changes no rule; a balance retune is a separate work item.',
    '',
  ].join('\n');
}

function main(): void {
  const options = parseArgs(process.argv.slice(2));
  const sweep = runHeadlessSweep(
    sweepSeeds(options.seeds, options.seedPrefix),
    options.mechanic === null ? {} : { mechanic: options.mechanic },
  );
  const report = buildReport(sweep, options);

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
