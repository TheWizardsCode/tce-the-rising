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
 *   VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff \
 *     npx vite-node scripts/rising-cadence-report.ts --seeds 250 \
 *     --compare --write docs/balance/rising-sweep-250-instantFaceOff
 *
 * The default seed prefix and count match the committed sweep test
 * (`tests/the-rising/the-rising-match.test.ts` uses 250 seeds; the F12
 * discovery sweep, RISE-0MV9MDU8N006HC93, measured 1,000). A 1,000-seed run is
 * the reproducible dead-end baseline required by RISE-0MVLJDRFV009EQO7 (AC3).
 *
 * **Mechanic selection (RISE-0MVRZKK34008WTXJ).** The sweep measures the
 * **build-resolved** mechanic ({@link getProgressionMechanic}), selected with
 * `VITE_RISING_PROGRESSION_MECHANIC`; the generated report names that measured
 * mechanic in its metadata. There is deliberately no per-run `--mechanic`
 * flag: it was removed with the retired clock mechanic, and passing it is a
 * usage error naming its replacement. Under the shipped mechanics
 * (`progressiveFaceOff` / `instantFaceOff`) the clock-driven fields are inert
 * by design, so the report's clock-cadence sections read as zero or empty and
 * the meaningful cadence is `averageImmediateFaceOffs`,
 * `averageTimelineShifts`, the +1 chronological-bonus frequency, `turns` and the
 * `last-slot` end-reason split. `instantFaceOff` additionally reports the
 * disposal recycling: how many resolved face-offs were replayed by a winner
 * that had returned from the bottom of its owner's deck
 * (RISE-0MVPXOHUW0084KDL AC1/AC2).
 *
 * @module risingCadenceReport
 */

import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { RISING_FINAL_YEAR, RISING_START_YEAR } from '../src/TheRisingState';
import { PROGRESSION_MECHANICS, type ProgressionMechanic } from '../src/TheRisingProgression';
import { SLOT_ZERO_CONTEST_WEIGHT } from '../src/TheRisingAdversary';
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
  ['RISE-0MVPXOACP002W94Z', 'Acceptance tests: instant face-off disposal and zones'],
  ['RISE-0MVPXOD4E009V20N', 'Turn-controller wiring for instantFaceOff (disposal presentation)'],
  ['RISE-0MVPXOELJ0039KAL', 'Adversary strategic-sacrifice objective'],
  ['RISE-0MVPXOHUW0084KDL', 'Validation sweep: re-entry, sacrifice and 250-seed instantFaceOff cadence (this report)'],
  ['RISE-0MVRMIF0T008A72W', 'Adversary tilt: neutral tie and the re-derived slot-0 contest weight (this report\'s weight sweep)'],
] as const;

export interface ReportOptions {
  readonly seeds: number;
  readonly seedPrefix: string;
  readonly writeDir: string | null;
  readonly json: boolean;
  /**
   * Whether to sweep every shipped mechanic on the same batch so the report
   * records the like-for-like per-mechanic comparison (RISE-0MVPXOHUW0084KDL
   * AC2). The shipped mechanics' committed reports are never modified; their
   * comparison columns are measured fresh on this run's tree.
   */
  readonly compare: boolean;
  /**
   * The `SLOT_ZERO_CONTEST_WEIGHT` the **headline** sweep runs with
   * (RISE-0MVRMIF0T008A72W, decision D4). Defaults to the shipped constant, so
   * a plain run measures exactly what the build plays.
   */
  readonly slotZeroWeight: number;
  /**
   * Candidate slot-0 contest weights measured **additionally** on the same
   * seeded batch, rendered as the re-derivation table (decision D4). Empty by
   * default: the table only exists when a caller asks for a sweep.
   */
  readonly slotZeroWeightCandidates: readonly number[];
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

/**
 * Parse the CLI arguments.
 *
 * Exported so the argument contract (notably the removed `--mechanic` flag) can
 * be unit-tested without spawning a process or running a sweep.
 */
export function parseArgs(argv: readonly string[]): ReportOptions {
  let seeds = 1000;
  let seedPrefix = 'rising-sweep';
  let writeDir: string | null = null;
  let json = false;
  let compare = false;
  let slotZeroWeight = SLOT_ZERO_CONTEST_WEIGHT;
  let slotZeroWeightCandidates: readonly number[] = [];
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
    } else if (arg === '--compare') {
      compare = true;
    } else if (arg === '--slot-zero-weight') {
      slotZeroWeight = parseWeight(argv[index + 1], '--slot-zero-weight');
      index += 1;
    } else if (arg === '--slot-zero-weights') {
      slotZeroWeightCandidates = parseWeightList(
        argv[index + 1],
        '--slot-zero-weights',
      );
      index += 1;
    } else if (arg === '--mechanic') {
      // Removed with the retired clock mechanic (RISE-0MVRZKK34008WTXJ AC1):
      // the sweep always measures the build-resolved mechanic, so a stale
      // reproduction command must fail loudly instead of pinning one silently.
      throw new Error(
        '--mechanic has been removed: the sweep measures the build-resolved ' +
          'mechanic. Set VITE_RISING_PROGRESSION_MECHANIC before running the ' +
          'script to choose between progressiveFaceOff and instantFaceOff.',
      );
    } else if (arg.startsWith('-')) {
      throw new Error(`unknown option "${arg}"`);
    }
  }
  return {
    seeds,
    seedPrefix,
    writeDir,
    json,
    compare,
    slotZeroWeight,
    slotZeroWeightCandidates,
  };
}

/** Parse one finite, non-negative weight argument (decision D4). */
function parseWeight(raw: string | undefined, flag: string): number {
  const value = Number(raw);
  if (raw === undefined || !Number.isFinite(value) || value < 0) {
    throw new Error(`${flag} expects a non-negative number, got "${raw}"`);
  }
  return value;
}

/** Parse a comma-separated candidate weight list (`1,2,3`). */
function parseWeightList(raw: string | undefined, flag: string): readonly number[] {
  if (raw === undefined || raw.trim().length === 0) {
    throw new Error(`${flag} expects a comma-separated list of weights, got "${raw}"`);
  }
  return raw
    .split(',')
    .map((entry) => parseWeight(entry.trim(), flag));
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

/** The like-for-like cadence figures of one mechanic's swept batch (AC2). */
interface MechanicCadenceFigures {
  readonly mechanic: ProgressionMechanic;
  readonly averagePlayerTurns: number;
  readonly averageImmediateFaceOffs: number;
  readonly averageTimelineShifts: number;
  readonly endSplit: Readonly<{ lastSlot: number; deckExhausted: number; clockCap: number }>;
  readonly winRate: number;
  readonly averagePlayerVp: number;
  readonly averageAdversaryVp: number;
  /** The +1 chronological-bonus face-off share. */
  readonly bonusRate: number;
  /** `instantFaceOff` winners replayed after returning from the deck bottom. */
  readonly replayedWinners: number;
  /** Deliberate adversary sacrifices chosen. */
  readonly sacrifices: number;
}

/** Extract the comparison figures of a swept batch. */
function figuresOf(sweep: HeadlessSweepSummary): MechanicCadenceFigures {
  const turns = sweep.summaries.reduce((total, summary) => total + summary.turns, 0);
  return {
    mechanic: (sweep.cadence.mechanic === 'mixed' || sweep.cadence.mechanic === 'none'
      ? 'progressiveFaceOff'
      : sweep.cadence.mechanic) as ProgressionMechanic,
    averagePlayerTurns:
      sweep.summaries.length === 0 ? 0 : Math.round((turns / sweep.summaries.length) * 100) / 100,
    averageImmediateFaceOffs: sweep.cadence.averageImmediateFaceOffs,
    averageTimelineShifts: sweep.cadence.averageTimelineShifts,
    endSplit: {
      lastSlot: sweep.cadence.lastSlotMatches,
      deckExhausted: sweep.cadence.deckExhaustedMatches,
      clockCap: sweep.cadence.clockCapMatches,
    },
    winRate:
      sweep.matches === 0 ? 0 : Math.round((sweep.victoryPoints.playerWins / sweep.matches) * 10000) / 10000,
    averagePlayerVp: sweep.victoryPoints.playerAverage,
    averageAdversaryVp: sweep.victoryPoints.adversaryAverage,
    bonusRate: sweep.cadence.chronologicalBonus.bonusRate,
    replayedWinners: sweep.summaries.reduce(
      (total, summary) => total + summary.winnerReentries.length,
      0,
    ),
    sacrifices: sweep.summaries.reduce(
      (total, summary) =>
        total + summary.adversaryPlacements.filter((placement) => placement.sacrifice).length,
      0,
    ),
  };
}

/**
 * The duel-level tie read-out of one swept batch (RISE-0MVRMIF0T008A72W).
 *
 * A **face-off** tie is a mutual destruction — both cards leave and nobody
 * scores — and is the input the slot-0 weight sweep exists to price. `matchTies`
 * is the separate match-level VP standing, which stays a player win (decision
 * D2) and is reported only so the two rules cannot be confused.
 */
function tieMetricsOf(sweep: HeadlessSweepSummary) {
  const faceOffs = sweep.summaries.flatMap((summary) => summary.faceOffs);
  const ties = faceOffs.filter((faceOff) => faceOff.tie);
  const slotZeroFaceOffs = faceOffs.filter((faceOff) => faceOff.slotIndex === 0);
  return {
    resolvedFaceOffs: faceOffs.length,
    faceOffTies: ties.length,
    faceOffTieRate: faceOffs.length === 0 ? 0 : Math.round((ties.length / faceOffs.length) * 10000) / 10000,
    slotZeroFaceOffs: slotZeroFaceOffs.length,
    slotZeroTies: slotZeroFaceOffs.filter((faceOff) => faceOff.tie).length,
    matchTies: sweep.victoryPoints.ties,
  };
}

/** The figures of one candidate slot-0 weight (decision D4). */
export interface SlotZeroWeightFigure {
  /** The candidate `SLOT_ZERO_CONTEST_WEIGHT` the batch ran with. */
  readonly weight: number;
  /** Whether this is the weight the shipped build uses. */
  readonly chosen: boolean;
  readonly seeds: number;
  /** Share of matches the player did not lose (a level VP standing is a win, D2). */
  readonly winRate: number;
  readonly playerWins: number;
  readonly averagePlayerVp: number;
  readonly averageAdversaryVp: number;
  /** `player − adversary` average VP (the balance envelope's spread). */
  readonly vpSpread: number;
  readonly averagePlayerTurns: number;
  readonly lastSlotEnds: number;
  readonly deckExhaustedEnds: number;
  /** Face-off ties seen across the batch (duel-level, decision D4). */
  readonly faceOffTies: number;
  /** Duel ties at slot 0 — the contests the weight prices. */
  readonly slotZeroTies: number;
}

/** Build the machine-readable cadence payload for a sweep. */
export function buildReport(
  sweep: HeadlessSweepSummary,
  options: ReportOptions,
  companionSweeps: readonly HeadlessSweepSummary[],
  weightSweeps: ReadonlyArray<{ readonly weight: number; readonly sweep: HeadlessSweepSummary }> = [],
) {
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

  // The report must name the mechanic it measured unambiguously
  // (RISE-0MVRZKK34008WTXJ AC1). A sweep plays exactly one mechanic, so a
  // mixed/empty cadence means the run cannot be labelled and is an error.
  if (cadence.mechanic === 'mixed' || cadence.mechanic === 'none') {
    throw new Error(
      `the sweep played no single mechanic (cadence mechanic: "${cadence.mechanic}"); ` +
        'refusing to write a report that cannot name what it measured',
    );
  }
  const measuredMechanic: ProgressionMechanic = cadence.mechanic;

  return {
    generatedAt: new Date().toISOString(),
    baseCommit: baseCommit(),
    /** The mechanic this sweep actually played, read back from the matches. */
    mechanic: measuredMechanic,
    /**
     * How that mechanic was chosen: always the build configuration, since the
     * per-run `--mechanic` pin was removed with the retired clock mechanic.
     */
    mechanicSelection: {
      source: 'build-resolved',
      variable: 'VITE_RISING_PROGRESSION_MECHANIC',
    },
    /**
     * The slot-0 contest weight the headline sweep ran with (decision D4).
     * `shippedConstant` is the value compiled into the build, so a mismatch
     * means the run measured a candidate the build does not play.
     */
    slotZeroContest: {
      weight: options.slotZeroWeight,
      shippedConstant: SLOT_ZERO_CONTEST_WEIGHT,
      overridden: options.slotZeroWeight !== SLOT_ZERO_CONTEST_WEIGHT,
    },
    seeds: options.seeds,
    seedPrefix: options.seedPrefix,
    clockStart: RISING_START_YEAR,
    clockFinal: RISING_FINAL_YEAR,
    clockStepCap: 300,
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
      // A level **match-level** VP standing counts as a player win
      // (`evaluateConfirmedMatchOutcome`, decision D2), so the win rate is the
      // share of matches the player did not lose.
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
    /**
     * The **slot-0 contest weight** this run's build plays and the duel-level
     * tie arithmetic it prices (RISE-0MVRMIF0T008A72W, decision D4): a tie is
     * neutral (`0`) instead of a denial, so the weight's numeric value is
     * re-derived from {@link weightSweep} rather than inherited.
     */
    slotZeroContestWeight: options.slotZeroWeight,
    tieMetrics: tieMetricsOf(sweep),
    /**
     * The candidate-weight re-derivation table (decision D4): each row is the
     * same seeded batch re-run with a different `SLOT_ZERO_CONTEST_WEIGHT`
     * under the post-change rule. Empty unless `--slot-zero-weights` was given.
     */
    weightSweep: weightSweeps.map(({ weight, sweep: candidate }) => {
      const figures = figuresOf(candidate);
      const playerVp = candidate.victoryPoints.playerAverage;
      const adversaryVp = candidate.victoryPoints.adversaryAverage;
      return {
        weight,
        chosen: weight === options.slotZeroWeight,
        seeds: candidate.matches,
        winRate: figures.winRate,
        playerWins: candidate.victoryPoints.playerWins,
        averagePlayerVp: playerVp,
        averageAdversaryVp: adversaryVp,
        vpSpread: Math.round((playerVp - adversaryVp) * 100) / 100,
        averagePlayerTurns: figures.averagePlayerTurns,
        lastSlotEnds: candidate.cadence.lastSlotMatches,
        deckExhaustedEnds: candidate.cadence.deckExhaustedMatches,
        faceOffTies: tieMetricsOf(candidate).faceOffTies,
        slotZeroTies: tieMetricsOf(candidate).slotZeroTies,
      } satisfies SlotZeroWeightFigure;
    }),
    /**
     * The +1 chronological-bonus frequency across the batch's resolved
     * face-offs (RISE-0MVPXOHUW0084KDL AC2). The parent epic's risk register
     * flagged that the disposal board could starve the bonus, so the report
     * records how often it fires rather than assuming reachability.
     */
    chronologicalBonus: cadence.chronologicalBonus,
    /**
     * The `instantFaceOff` disposal records (zero under the shipped
     * mechanics): how many face-off winners were returned to the bottom of
     * their owner's deck and later drawn again and replayed
     * ({@link HeadlessMatchSummary.winnerReentries}), and how many deliberate
     * adversary sacrifices were chosen (parent AC7/AC8).
     */
    disposal: {
      replayedWinners: summaries.reduce(
        (total, summary) => total + summary.winnerReentries.length,
        0,
      ),
      replayedWinnerSeeds: summaries.filter((summary) => summary.winnerReentries.length > 0)
        .length,
      sacrifices: summaries.reduce(
        (total, summary) =>
          total + summary.adversaryPlacements.filter((placement) => placement.sacrifice).length,
        0,
      ),
      sacrificeSeeds: summaries.filter((summary) =>
        summary.adversaryPlacements.some((placement) => placement.sacrifice),
      ).length,
    },
    /**
     * The like-for-like figures of every shipped mechanic on the same seeded
     * batch (RISE-0MVPXOHUW0084KDL AC2), measured in this run when `--compare`
     * was given. The current sweep's column is first; the shipped mechanics'
     * committed reports are never regenerated by this run.
     */
    comparison: [figuresOf(sweep), ...companionSweeps.map(figuresOf)],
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
  const mechanicDescription =
    report.mechanic === 'instantFaceOff'
      ? 'every resolved card leaves the board (loser to its owner\'s face-up discard pile, winner to the bottom of its owner\'s draw deck); the retired clock cadence fields read zero/empty by design'
      : 'contested slots resolve immediately; the retired clock cadence fields read zero/empty by design';

  return [
    '# Confirmed-clock cadence report',
    '',
    `Generated ${report.generatedAt} from base commit \`${report.baseCommit}\` by \`scripts/rising-cadence-report.ts\`.`,
    '',
    '## Retune rule measured (historical)',
    '',
    'The clock cadence below is reported for continuity with the committed historical',
    'sweeps only: the death-date clock and its retune rule were removed with the',
    'retired mechanic (RISE-0MVRZKAKN002SFWM), so under every shipped mechanic these',
    'fields are **inert** (zero/empty).',
    '',
    `- Per-board clock step cap recorded by the historical rule: **${report.clockStepCap} years**`,
    `- Stored clock clamp recorded by the historical rule: **${report.clockFinal}** (\`RISING_FINAL_YEAR\`)`,
    `- Historical rule: \`clock = min(min(max(clock, latest winning death year), clock + ${report.clockStepCap}), ${report.clockFinal})\``,
    '',
    'When a historical sweep did record a live clock, **overshoot** was measured on the',
    '**stored end clock** after the clamp. The **raw** latest winning death year is',
    'reported separately as the cadence *input*: it was not clamped by the rule.',
    '',
    '## Sample',
    '',
    `- Seeds: **${report.seeds}** (\`${report.seedPrefix}-0\` … \`${report.seedPrefix}-${report.seeds - 1}\`)`,
    `- Deck: the shipped 66-spirit roster (\`src/data/adversaries.json\`)`,
    `- Mechanic measured: **${report.mechanic}** (build-resolved by \`${report.mechanicSelection.variable}\`; ${mechanicDescription})`,
    `- Slot-0 contest weight: **${report.slotZeroContest.weight}**${report.slotZeroContest.overridden ? ` (candidate override; the build ships \`${report.slotZeroContest.shippedConstant}\`)` : ' (the shipped constant)'}`,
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
    `| Ends on the \`last-slot\` rule | ${cadence.lastSlotMatches} (${pct(cadence.matches === 0 ? 0 : cadence.lastSlotMatches / cadence.matches)}) |`,
    `| Average immediate face-offs per match | ${cadence.averageImmediateFaceOffs} |`,
    `| Average timeline shifts per match | ${cadence.averageTimelineShifts} |`,
    `| Face-offs firing the +1 chronological bonus | ${report.chronologicalBonus.bonusFaceOffs} of ${report.chronologicalBonus.faceOffs} (${pct(report.chronologicalBonus.bonusRate)}) |`,
    `| Average chronological bonuses per face-off | ${report.chronologicalBonus.averageBonuses} |`,
    `| Winners replayed from the deck bottom | ${report.disposal.replayedWinners} (${report.disposal.replayedWinnerSeeds} seeds) |`,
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
    `- Player win rate (a level **match-level** VP standing counts as a win — decision D2): ${pct(report.outcomes.winRate)} — ${report.outcomes.playerWins} wins, ${report.outcomes.ties} match-level ties`,
    `- Duel-level ties (a drawn face-off destroys both cards and scores nothing — decision D4): ${report.tieMetrics.faceOffTies} of ${report.tieMetrics.resolvedFaceOffs} resolved face-offs (${pct(report.tieMetrics.faceOffTieRate)}), ${report.tieMetrics.slotZeroTies} of them at slot 0`,
    `- Average victory points: player ${report.outcomes.averagePlayerVp}, adversary ${report.outcomes.averageAdversaryVp}`,
    `- Average match length: ${report.turns.average} player turns (p50 ${report.turns.p50}, p90 ${report.turns.p90}, max ${report.turns.max})`,
    '',
    ...renderWeightSweep(report, pct),
    `## Per-mechanic comparison (same ${report.seeds} seeds)`,
    '',
    ...renderComparisonSections(report, pct),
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

/**
 * Render the slot-0 contest weight re-derivation table (decision D4,
 * RISE-0MVRMIF0T008A72W).
 *
 * Empty when no candidate weights were measured, so a plain run is unchanged.
 */
function renderWeightSweep(
  report: ReturnType<typeof buildReport>,
  pct: (value: number) => string,
): string[] {
  if (report.weightSweep.length === 0) {
    return [];
  }
  const chosen = report.weightSweep.find((row) => row.chosen) ?? null;
  const rates = report.weightSweep.map((row) => row.winRate);
  const bestRate = Math.max(...rates);
  const worstRate = Math.min(...rates);
  const chosenRate = chosen?.winRate ?? 0;
  const standardError =
    chosen === null || chosen.seeds === 0
      ? 0
      : Math.sqrt((chosenRate * (1 - chosenRate)) / chosen.seeds);
  return [
    '## Slot-0 contest weight sweep (decision D4)',
    '',
    'A drawn face-off is a mutual destruction — both cards leave and neither side',
    'scores — so a **tied slot 0 scores `0`**, not the denial cost it carried while',
    'the resolver called a tie a player win. The numeric `SLOT_ZERO_CONTEST_WEIGHT`',
    'is therefore re-derived rather than inherited: every row below is the same',
    'seeded batch re-run with the post-change rule and one candidate weight.',
    '',
    '| W | Player win rate | Player / adversary VP | VP spread | Face-off ties | Slot-0 ties | Avg player turns | Last-slot ends | Deck-exhausted ends |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...report.weightSweep.map(
      (row) =>
        `| ${row.weight}${row.chosen ? ' (**chosen**)' : ''} | ${pct(row.winRate)} (${row.playerWins}/${row.seeds}) | ${row.averagePlayerVp} / ${row.averageAdversaryVp} | ${row.vpSpread} | ${row.faceOffTies} | ${row.slotZeroTies} | ${row.averagePlayerTurns} | ${row.lastSlotEnds} | ${row.deckExhaustedEnds} |`,
    ),
    '',
    chosen === null
      ? 'The shipped weight is **not** in the candidate table: include it in `--slot-zero-weights` to mark the chosen row.'
      : `Chosen: **W = ${chosen.weight}** — ${pct(chosen.winRate)} player win rate, VP spread ${chosen.vpSpread}, ${chosen.faceOffTies} duel ties observed across ${chosen.seeds} seeds.`,
    '',
    `Win-rate standard error on this batch: **±${(standardError * 100).toFixed(1)} points** (p = ${chosenRate.toFixed(3)}, n = ${chosen?.seeds ?? 0}); the candidate range is ${(worstRate * 100).toFixed(1)}–${(bestRate * 100).toFixed(1)} points, so a row inside that band is statistically indistinguishable from the chosen one.`,
    '',
    'A duel tie is priced at `0` under every candidate weight, so the table measures',
    'the weight\'s effect on attack/loss and claim/denial decisions only; the tie',
    'columns are the exposure those decisions act on, not a target of their own.',
    '',
  ];
}

/**
 * Render the per-mechanic comparison section (RISE-0MVPXOHUW0084KDL AC2).
 *
 * The columns are every mechanic swept **in this run** over the same seeded
 * batch: the report's own mechanic plus, when `--compare` was given, the other
 * two. The shipped mechanics' committed reports are never regenerated — the
 * comparison is measured fresh so the figures are like-for-like on one tree.
 */
function renderComparisonSections(
  report: ReturnType<typeof buildReport>,
  pct: (value: number) => string,
): string[] {
  const comparison: readonly MechanicCadenceFigures[] = report.comparison;
  const mechanics = comparison.map((fig) => fig.mechanic as string);
  const row = (label: string, values: readonly string[]) =>
    `| ${label} | ${values.join(' | ')} |`;
  const values = (metric: (fig: MechanicCadenceFigures) => string): string[] =>
    comparison.map(metric);
  const lines = [
    comparison.length > 1
      ? 'Every shipped progression mechanic, swept in this run over the **same** seeded batch.'
      : 'Only the report\'s own mechanic was swept on this run (pass `--compare` to measure all shipped mechanics).',
    '',
    `| Metric | ${mechanics.join(' | ')} |`,
    `| --- | ${mechanics.map(() => '---').join(' | ')} |`,
    row('Average player turns per match', values((fig) => fig.averagePlayerTurns.toFixed(2))),
    row(
      'Average immediate face-offs per match',
      values((fig) => fig.averageImmediateFaceOffs.toFixed(2)),
    ),
    row(
      'Average timeline shifts per match',
      values((fig) => fig.averageTimelineShifts.toFixed(2)),
    ),
    row('Chronological-bonus face-off share', values((fig) => pct(fig.bonusRate))),
    row('Ends on the `last-slot` rule', values((fig) => String(fig.endSplit.lastSlot))),
    row('Ends by deck exhaustion', values((fig) => String(fig.endSplit.deckExhausted))),
    row('Ends at the 1916 clock cap', values((fig) => String(fig.endSplit.clockCap))),
    row('Player win rate (ties count as wins)', values((fig) => pct(fig.winRate))),
    row(
      'Average victory points: player / adversary',
      values((fig) => `${fig.averagePlayerVp} / ${fig.averageAdversaryVp}`),
    ),
    row('Winners replayed from the deck bottom', values((fig) => String(fig.replayedWinners))),
    row('Deliberate adversary sacrifices', values((fig) => String(fig.sacrifices))),
    '',
    'Each column is one progression mechanic played over the **same** committed',
    `${report.seeds}-seed batch (\`${report.seedPrefix}-0\` … \`${report.seedPrefix}-${report.seeds - 1}\`). The two shipped`,
    'mechanics keep their winners on the board, so neither recycles a winner from',
    'the deck bottom and neither values a deliberate loss.',
    '',
  ];
  if (report.mechanic === 'instantFaceOff') {
    const reclaimRate =
      report.cadence.chronologicalBonus.faceOffs === 0
        ? 0
        : report.disposal.replayedWinners / report.cadence.chronologicalBonus.faceOffs;
    lines.push(
      '## Disposal recycling and the deliberate sacrifice',
      '',
      'Under `instantFaceOff` every resolved card leaves the board: the loser to',
      "its owner's face-up discard pile (never reshuffled) and the winner to the",
      "**bottom** of its owner's draw deck (drawn last), so a winner *can* return",
      'and be replayed. The sweep records both sides of that rule:',
      '',
      `- Face-off winners replayed after returning from the deck bottom: **${report.disposal.replayedWinners}** (${pct(reclaimRate)} of resolved face-offs; ${report.disposal.replayedWinnerSeeds} of ${report.seeds} seeds)`,
      `- Deliberate adversary sacrifices chosen (a losing, coexisting contest whose removal is worth more than the card given up): **${report.disposal.sacrifices}** across ${report.disposal.sacrificeSeeds} of ${report.seeds} seeds`,
      '',
      '**Finding — re-entry is effectively invisible on the shipped 66-card roster.**',
      'A winner appended to the **bottom** of a deck sits under every un-drawn card,',
      'and a full-roster match ends before the deck is exhausted, so no committed',
      'seed of the 250-seed batch replays a returned winner. This is not a stall or',
      'a dead-end (every match terminates via the last-slot rule), and the mechanism',
      'itself is proven end to end by the **shallow-deck seeded fixture** in',
      '`tests/the-rising/the-rising-match.test.ts` (the winner returns within the',
      'match and is replayed). **Producer question:** if the deck-bottom recycling is',
      'meant to be a *felt* mechanic, the current draw-last position makes it',
      'near-unobservable on the shipped roster; no rule was tuned here.',
      '',
      '**Finding — the disposal favours the player materially.** The disposal board is',
      `sparser, and the +1 chronological bonus still fires on ${pct(report.chronologicalBonus.bonusRate)} of face-offs (so it is not unreachable),`,
      `but the player win rate (${pct(report.outcomes.winRate)}, ties counted as wins) matches the retired`,
      "clock mechanic's figure and is materially above the shipped winner-stays",
      `\`progressiveFaceOff\` one, while the victory-point totals (player ${report.outcomes.averagePlayerVp} vs`,
      `adversary ${report.outcomes.averageAdversaryVp}) are the widest of the shipped mechanics. **Producer question:** acceptable`,
      'pacing, or a tuning follow-up once the mechanic is a ship candidate? No rule',
      'was tuned here.',
      '',
    );
  }
  return lines;
}

export function main(): void {
  const options = parseArgs(process.argv.slice(2));
  const seeds = sweepSeeds(options.seeds, options.seedPrefix);
  // The sweep always measures the build-resolved mechanic; the generated
  // report names what was measured (RISE-0MVRZKK34008WTXJ AC1). The slot-0
  // weight is forwarded to every adversary-policy call (decision D4), so a
  // candidate can be measured without touching the shipped constant.
  const sweep = runHeadlessSweep(seeds, {
    adversaryOptions: { slotZeroContestWeight: options.slotZeroWeight },
  });
  // `--compare` sweeps every shipped mechanic on the same batch so the report
  // carries the like-for-like per-mechanic comparison (AC2). The shipped
  // mechanics' committed reports are never regenerated.
  const companionSweeps = options.compare
    ? [...PROGRESSION_MECHANICS]
        .filter((mechanic) => mechanic !== sweep.cadence.mechanic)
        .map((mechanic) =>
          runHeadlessSweep(seeds, {
            mechanic,
            adversaryOptions: { slotZeroContestWeight: options.slotZeroWeight },
          }),
        )
    : [];
  // The candidate table re-runs the same batch per weight; the headline weight
  // is reused rather than measured twice (decision D4).
  const weightSweeps = options.slotZeroWeightCandidates.map((weight) => ({
    weight,
    sweep:
      weight === options.slotZeroWeight
        ? sweep
        : runHeadlessSweep(seeds, { adversaryOptions: { slotZeroContestWeight: weight } }),
  }));
  const report = buildReport(sweep, options, companionSweeps, weightSweeps);

  if (options.writeDir !== null) {
    const json = `${JSON.stringify(report, null, 2)}\n`;
    const markdown = renderMarkdown(report);
    if (options.writeDir.endsWith('.md')) {
      // A single-file report (the tie-neutral sweep lives beside the historical
      // sweep directories rather than inside one): the markdown goes to the
      // named file and its machine-readable twin beside it.
      mkdirSync(dirname(options.writeDir), { recursive: true });
      writeFileSync(options.writeDir, markdown, 'utf8');
      writeFileSync(options.writeDir.replace(/\.md$/, '.json'), json, 'utf8');
    } else {
      mkdirSync(options.writeDir, { recursive: true });
      writeFileSync(join(options.writeDir, 'confirmed-clock-cadence.json'), json, 'utf8');
      writeFileSync(
        join(options.writeDir, 'confirmed-clock-cadence.md'),
        markdown,
        'utf8',
      );
    }
  }

  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  console.log(renderMarkdown(report));
}

// Run only when executed as a script (`tsx scripts/...`). Importing the module
// from a test must not start a sweep.
const invokedDirectly =
  typeof process !== 'undefined' &&
  process.argv[1] !== undefined &&
  pathToFileURL(process.argv[1]).href === import.meta.url;

if (invokedDirectly) {
  main();
}
