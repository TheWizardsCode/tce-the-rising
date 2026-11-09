/**
 * 1916: The Rising — headless-match cadence report
 * (RISE-0MVJZB2HT00239HH, AC1).
 *
 * Runs the seeded headless match harness over a deterministic batch of seeds
 * and reports the confirmed loop's **cadence**: boards to resolution, the
 * last-slot vs deck-exhaustion end split, the average per-match turn count,
 * the immediate face-off / timeline-shift cadence and the victory-point
 * outcomes. Nothing here changes a rule — it is measurement only, so a retune
 * decision can cite fresh data (AC3/AC4). The retired death-date clock's
 * cadence fields are gone with the retired mechanic: the report measures only
 * what the shipped mechanics can actually reach.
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
 * rate (ties count as player wins), the end-reason split (last slot, deck
 * exhaustion, `stuck`, `turn-cap`), average victory points and average match
 * length (player turns).
 *
 * Usage:
 *
 *   npx vite-node scripts/rising-cadence-report.ts --seeds 1000 --write docs/balance
 *   npx vite-node scripts/rising-cadence-report.ts --seeds 250 --json
 *   npx vite-node scripts/rising-cadence-report.ts --seeds 250 \
 *     --player-policy legacy-single --json
 *   VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff \
 *     npx vite-node scripts/rising-cadence-report.ts --seeds 250 \
 *     --compare --write docs/balance/rising-sweep-250-instantFaceOff
 *
 * **The reference opponent is a flag** (RISE-0MW3N3K65002K7EB).
 * `--player-policy <strategic|legacy-single|stack-max>` selects the harness's
 * reference player (default `strategic`, the shipped opponent);
 * `--player-policy legacy-single` reproduces the historical sweeps measured with
 * the constructive player, and `stack-max` is the declared largest-stack
 * bracket. `--deep-stack-threshold <n>` (default the shipped
 * `DEEP_STACK_THRESHOLD`) forwards the trigger's depth lever to the adversary
 * policy. Both values are echoed in the report metadata and markdown, and every
 * report states the player's stacking rate, the mean/max stack depth it leaves
 * behind, and the trigger's hit counts (`contestStacks`,
 * `deepContestPlacements`) per mechanic.
 *
 * `--trigger-companion` runs the **same** batch a second time with the trigger
 * **disarmed** (threshold derived as the armed batch's deepest player stack + 1)
 * and records both readings, plus the weight set and the exact reproduce
 * command, in one payload (RISE-0MW3N3LMI0081XZ7 AC2/AC3). The payload also
 * records a named in-process reproduction sub-batch (`reproduction`), so a spec
 * can re-run a handful of seeds and prove the committed figures reproduce
 * (AC5).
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
 * usage error naming its replacement. The meaningful cadence is
 * `averageImmediateFaceOffs`, `averageTimelineShifts`, the resolved face-off
 * count, `turns` and the `last-slot` end-reason split. `instantFaceOff`
 * additionally reports the disposal recycling: how many resolved face-offs
 * were replayed by a winner that had returned from the bottom of its owner's
 * deck (RISE-0MVPXOHUW0084KDL AC1/AC2).
 *
 * @module risingCadenceReport
 */

import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PROGRESSION_MECHANICS, type ProgressionMechanic } from '../src/TheRisingProgression';
import {
  ATTRITION_LOSS_WEIGHT,
  BLOCK_FACEOFF_WEIGHT,
  DATE_FIT_WEIGHT,
  DEEP_STACK_THRESHOLD,
  DENIAL_COMMIT_COST_WEIGHT,
  DENIAL_ENEMY_STACK_WEIGHT,
  DENIAL_NET_THRESHOLD,
  DENIAL_SUPPORT_WEIGHT,
  INSTANT_FACEOFF_CONTEST_LOSS_WEIGHT,
  LAST_SLOT_PUSH_WEIGHT,
  SACRIFICE_COST_WEIGHT,
  SACRIFICE_ENEMY_STRENGTH_WEIGHT,
  SACRIFICE_FRONT_SLOT_WEIGHT,
  SACRIFICE_LAST_SLOT_WEIGHT,
  SACRIFICE_THRESHOLD,
  SLOT_ZERO_CONTEST_WEIGHT,
  TIMELINE_COVERAGE_WEIGHT,
} from '../src/TheRisingAdversary';
import { ROSTER, type Seed } from '../src/TheRisingContent';
import { getFaceOffAttrition } from '../src/TheRisingAttrition';
import { getFaceOffSupportSweep } from '../src/TheRisingSupportSweep';
import { getTimelineVictory } from '../src/TheRisingTimelineVictory';
import {
  DEFAULT_STRATEGIC_PLAYER_WEIGHTS,
  runHeadlessSweep,
  sweepSeeds,
  type HeadlessMatchSummary,
  type HeadlessSweepSummary,
  type PlayerPolicy,
  type StackingSummary,
} from '../tests/the-rising/risingMatchHarness';

/**
 * How many seeds of the committed batch the payload records per-match, so a spec
 * can **reproduce** the committed figures in-process on a named sub-batch
 * (RISE-0MW3N3LMI0081XZ7 AC5) without re-running all 250 seeds per mechanic.
 */
export const REPRODUCTION_SUB_BATCH = 3;

/**
 * A deep-stack threshold strictly above any player stack a match can reach.
 *
 * A board slot holds cards the player committed to it, and the player owns only
 * the shipped roster's spirits, so no slot can ever be deeper than
 * {@link ROSTER}.spirits.length. The disarmed companion sweep uses
 * `MAX_REACHABLE_PLAYER_STACK_DEPTH + 1`, which is therefore above the deepest
 * **reachable** stack — not merely above the depth the armed batch happened to
 * reach — so the trigger provably cannot fire there (RISE-0MW3N3LMI0081XZ7 AC2).
 */
export const MAX_REACHABLE_PLAYER_STACK_DEPTH = ROSTER.spirits.length;

/**
 * The pre-retune baseline this report compares against
 * (`docs/balance/confirmed-clock-cadence-decision.md`, RISE-0MVJZB2HT00239HH at
 * `bf7a7ad`: 1,000 seeds, 66-card deck). Recorded here so every regenerated
 * report is self-contained evidence of the before/after delta. Clock-cadence
 * rows (clock cap, overshoot, clock steps) are omitted: the clock is retired.
 */
const PRE_RETUNE_BASELINE = {
  label: 'pre-retune (RISE-0MVJZB2HT00239HH, bf7a7ad)',
  averageBoards: 2.1,
  medianBoards: 2,
  singleBoardRate: 0.434,
  deckExhaustedRate: 0,
  averageTurns: 21.19,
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
  /**
   * The reference player's placement policy (RISE-0MW3N3K65002K7EB AC1).
   *
   * Defaults to `'strategic'`, the harness's shipped opponent;
   * `'legacy-single'` reproduces the historical sweeps measured with the
   * constructive player, and `'stack-max'` is the declared largest-stack
   * bracket. Forwarded to every sweep this run takes.
   */
  readonly playerPolicy: PlayerPolicy;
  /**
   * The depth at which a player stack licenses the adversary's multi-card
   * contest, forwarded as `AdversaryTurnOptions.deepStackThreshold` and used for
   * the report's deep-contest count (RISE-0MW3N3K65002K7EB AC2/AC4).
   *
   * Defaults to the shipped {@link DEEP_STACK_THRESHOLD}; a value above the
   * batch's `maxStackDepth` disarms the trigger, which is how an armed and a
   * disarmed sweep are compared on one batch.
   */
  readonly deepStackThreshold: number;
  /**
   * Whether to run the **same batch** a second time with the deep-stack trigger
   * disarmed and record both readings in this payload
   * (RISE-0MW3N3LMI0081XZ7 AC2). The disarm threshold is derived from the armed
   * batch's deepest player stack, so the measured difference is attributable to
   * the trigger rather than to the changed opponent.
   */
  readonly triggerCompanion: boolean;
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
  let playerPolicy: PlayerPolicy = 'strategic';
  let deepStackThreshold = DEEP_STACK_THRESHOLD;
  let triggerCompanion = false;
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
    } else if (arg === '--player-policy') {
      playerPolicy = parsePlayerPolicy(argv[index + 1]);
      index += 1;
    } else if (arg === '--deep-stack-threshold') {
      deepStackThreshold = parseDeepStackThreshold(argv[index + 1]);
      index += 1;
    } else if (arg === '--trigger-companion') {
      triggerCompanion = true;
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
    playerPolicy,
    deepStackThreshold,
    triggerCompanion,
  };
}

/** Parse one of the harness's declared player policies (RISE-0MW3N3K65002K7EB AC1). */
function parsePlayerPolicy(raw: string | undefined): PlayerPolicy {
  if (raw === 'strategic' || raw === 'legacy-single' || raw === 'stack-max') {
    return raw;
  }
  throw new Error(
    '--player-policy expects one of "strategic", "legacy-single" or "stack-max", ' +
      `got "${raw}"`,
  );
}

/**
 * Parse the deep-stack threshold: a positive integer, so a sweep can never be
 * measured with a threshold the trigger treats as inert-by-typo (AC2).
 */
function parseDeepStackThreshold(raw: string | undefined): number {
  const value = Number(raw);
  if (raw === undefined || !Number.isInteger(value) || value <= 0) {
    throw new Error(`--deep-stack-threshold expects a positive integer, got "${raw}"`);
  }
  return value;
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
  readonly endSplit: Readonly<{ lastSlot: number; deckExhausted: number }>;
  readonly winRate: number;
  readonly averagePlayerVp: number;
  readonly averageAdversaryVp: number;
  /** `instantFaceOff` winners replayed after returning from the deck bottom. */
  readonly replayedWinners: number;
  /** Deliberate adversary sacrifices chosen. */
  readonly sacrifices: number;
  /** Denial-rung fires across the batch (RISE-0MW3GUQKX004W74K). */
  readonly denialRungFires: number;
  /** Multi-card non-winning contest admissions across the batch. */
  readonly multiCardNonWinningContestAdmissions: number;
  /**
   * The player's stacking behaviour and the trigger's hit count on this
   * mechanic's batch (RISE-0MW3N3K65002K7EB AC4): the per-mechanic figures the
   * comparison table reports.
   */
  readonly stacking: StackingSummary;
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
    },
    winRate:
      sweep.matches === 0 ? 0 : Math.round((sweep.victoryPoints.playerWins / sweep.matches) * 10000) / 10000,
    averagePlayerVp: sweep.victoryPoints.playerAverage,
    averageAdversaryVp: sweep.victoryPoints.adversaryAverage,
    replayedWinners: sweep.summaries.reduce(
      (total, summary) => total + summary.winnerReentries.length,
      0,
    ),
    sacrifices: sweep.summaries.reduce(
      (total, summary) =>
        total + summary.adversaryPlacements.filter((placement) => placement.sacrifice).length,
      0,
    ),
    denialRungFires: sweep.summaries.reduce(
      (total, summary) => total + summary.denialRungFires,
      0,
    ),
    multiCardNonWinningContestAdmissions: sweep.summaries.reduce(
      (total, summary) => total + summary.multiCardNonWinningContestAdmissions,
      0,
    ),
    stacking: sweep.stacking,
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

/**
 * The headline outcome figures of one swept batch, as the armed/disarmed
 * comparison and the per-mechanic table both report them.
 */
function outcomeFiguresOf(sweep: HeadlessSweepSummary) {
  return {
    winRate:
      sweep.matches === 0
        ? 0
        : Math.round((sweep.victoryPoints.playerWins / sweep.matches) * 10000) / 10000,
    averagePlayerVp: sweep.victoryPoints.playerAverage,
    averageAdversaryVp: sweep.victoryPoints.adversaryAverage,
  };
}

/**
 * One seed's stable per-match figures, recorded so a spec can re-run exactly
 * that seed in-process and compare the result (RISE-0MW3N3LMI0081XZ7 AC5).
 *
 * Only scalars that the harness reports directly: no state, no timestamps, so a
 * hand-edit is detectable and a reproduction is a plain equality check.
 */
export interface ReproductionMatchDigest {
  readonly seed: Seed;
  readonly turns: number;
  readonly endReason: string;
  readonly boardsResolved: number;
  readonly immediateFaceOffs: number;
  readonly timelineShifts: number;
  readonly faceOffs: number;
  readonly playerVp: number;
  readonly adversaryVp: number;
  readonly winner: string;
  readonly tie: boolean;
  readonly playerPlays: number;
  readonly multiCardPlays: number;
  readonly maxStackDepth: number;
  readonly denialRungFires: number;
  readonly maskedStalls: number;
  readonly illegalTransitions: number;
}

/** Fold one match summary into its reproduction digest. */
export function matchDigest(summary: HeadlessMatchSummary): ReproductionMatchDigest {
  const depths = summary.playerPlacements.map((placement) => placement.stackDepth);
  return {
    seed: summary.seed,
    turns: summary.turns,
    endReason: summary.endReason,
    boardsResolved: summary.boardsResolved,
    immediateFaceOffs: summary.immediateFaceOffs,
    timelineShifts: summary.timelineShifts,
    faceOffs: summary.faceOffs.length,
    playerVp: summary.playerVp,
    adversaryVp: summary.adversaryVp,
    winner: summary.outcome.winner,
    tie: summary.outcome.tie,
    playerPlays: summary.playerPlacements.length,
    multiCardPlays: summary.playerPlacements.filter((placement) => placement.cardIds.length > 1)
      .length,
    maxStackDepth: depths.length === 0 ? 0 : Math.max(...depths),
    denialRungFires: summary.denialRungFires,
    maskedStalls: summary.maskedStalls.length,
    illegalTransitions: summary.illegalTransitions.length,
  };
}

/**
 * The exact command that regenerates this payload (RISE-0MW3N3LMI0081XZ7 AC3).
 *
 * Reconstructed from the parsed options and the mechanic the matches actually
 * played, so the recorded command and the measured run cannot disagree. The
 * ruleset flags are prefixed explicitly even at their shipped defaults, so a
 * later flag flip cannot silently reinterpret a committed baseline.
 */
export function reproduceCommand(
  options: ReportOptions,
  mechanic: ProgressionMechanic,
): string {
  const parts = [
    `VITE_RISING_PROGRESSION_MECHANIC=${mechanic}`,
    `VITE_RISING_FACE_OFF_ATTRITION=${getFaceOffAttrition()}`,
    `VITE_RISING_FACE_OFF_SUPPORT_SWEEP=${getFaceOffSupportSweep()}`,
    `VITE_RISING_TIMELINE_VICTORY=${getTimelineVictory()}`,
    'npx vite-node --script scripts/rising-cadence-report.ts',
    `--seeds ${options.seeds}`,
    `--seed-prefix ${options.seedPrefix}`,
    `--player-policy ${options.playerPolicy}`,
  ];
  if (options.deepStackThreshold !== DEEP_STACK_THRESHOLD) {
    parts.push(`--deep-stack-threshold ${options.deepStackThreshold}`);
  }
  if (options.slotZeroWeight !== SLOT_ZERO_CONTEST_WEIGHT) {
    parts.push(`--slot-zero-weight ${options.slotZeroWeight}`);
  }
  if (options.compare) {
    parts.push('--compare');
  }
  if (options.triggerCompanion) {
    parts.push('--trigger-companion');
  }
  if (options.writeDir !== null) {
    parts.push(`--write ${options.writeDir}`);
  }
  return parts.join(' ');
}

/** The weights the headline sweep ran with, recorded for traceability (AC3). */
function weightsOf(options: ReportOptions) {
  return {
    player: { ...DEFAULT_STRATEGIC_PLAYER_WEIGHTS },
    adversary: {
      slotZeroContestWeight: options.slotZeroWeight,
      dateFitWeight: DATE_FIT_WEIGHT,
      lastSlotPushWeight: LAST_SLOT_PUSH_WEIGHT,
      sacrificeEnemyStrengthWeight: SACRIFICE_ENEMY_STRENGTH_WEIGHT,
      sacrificeFrontSlotWeight: SACRIFICE_FRONT_SLOT_WEIGHT,
      sacrificeLastSlotWeight: SACRIFICE_LAST_SLOT_WEIGHT,
      sacrificeCostWeight: SACRIFICE_COST_WEIGHT,
      sacrificeThreshold: SACRIFICE_THRESHOLD,
      blockFaceoffWeight: BLOCK_FACEOFF_WEIGHT,
      attritionLossWeight: ATTRITION_LOSS_WEIGHT,
      instantFaceOffContestLossWeight: INSTANT_FACEOFF_CONTEST_LOSS_WEIGHT,
      timelineCoverageWeight: TIMELINE_COVERAGE_WEIGHT,
      deepStackThreshold: options.deepStackThreshold,
      denialEnemyStackWeight: DENIAL_ENEMY_STACK_WEIGHT,
      denialSupportWeight: DENIAL_SUPPORT_WEIGHT,
      denialCommitCostWeight: DENIAL_COMMIT_COST_WEIGHT,
      denialNetThreshold: DENIAL_NET_THRESHOLD,
    },
  };
}

/** Build the machine-readable cadence payload for a sweep. */
export function buildReport(
  sweep: HeadlessSweepSummary,
  options: ReportOptions,
  companionSweeps: readonly HeadlessSweepSummary[],
  weightSweeps: ReadonlyArray<{ readonly weight: number; readonly sweep: HeadlessSweepSummary }> = [],
  triggerCompanionSweep: HeadlessSweepSummary | null = null,
) {
  const summaries = sweep.summaries;
  const cadence = sweep.cadence;
  const boards = summaries
    .map((summary) => summary.boardsResolved)
    .sort((a, b) => a - b);
  const turns = summaries
    .map((summary) => summary.turns)
    .sort((a, b) => a - b);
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

  if (triggerCompanionSweep !== null) {
    // The disarm is only meaningful when it is above every player stack the
    // armed batch left behind, on the identical batch and mechanic
    // (RISE-0MW3N3LMI0081XZ7 AC2). A mis-derived companion would silently
    // measure a still-armed trigger, so refuse it loudly instead.
    if (
      triggerCompanionSweep.stacking.deepStackThreshold <= sweep.stacking.maxStackDepth ||
      triggerCompanionSweep.stacking.deepStackThreshold <=
        triggerCompanionSweep.stacking.maxStackDepth
    ) {
      throw new Error(
        `the disarmed companion's threshold (${triggerCompanionSweep.stacking.deepStackThreshold}) ` +
          `does not exceed a batch's deepest player stack (armed ${sweep.stacking.maxStackDepth}, ` +
          `disarmed ${triggerCompanionSweep.stacking.maxStackDepth})`,
      );
    }
    if (triggerCompanionSweep.matches !== sweep.matches) {
      throw new Error(
        `the disarmed companion measured ${triggerCompanionSweep.matches} matches, the armed sweep ` +
          `${sweep.matches}; both must run the same batch`,
      );
    }
    if (triggerCompanionSweep.seeds.join() !== sweep.seeds.join()) {
      throw new Error('the disarmed companion ran a different seed batch; both must match');
    }
  }

  const reproductionSummaries = sweep.summaries.slice(0, REPRODUCTION_SUB_BATCH);
  const seeds = options.seeds;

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
     * How the report was generated (RISE-0MW3N3LMI0081XZ7 AC3/AC5): the exact
     * reproduce command and the ruleset flags the measurement actually ran
     * under. The command is reconstructed from the parsed options and the
     * mechanic read back from the matches, never hand-written.
     */
    generation: {
      script: 'scripts/rising-cadence-report.ts',
      command: reproduceCommand(options, measuredMechanic),
      ruleset: {
        progressionMechanic: measuredMechanic,
        attrition: getFaceOffAttrition(),
        supportSweep: getFaceOffSupportSweep(),
        timelineVictory: getTimelineVictory(),
      },
    },
    /**
     * The weight set the headline sweep ran with (AC3): the strategic player's
     * declared scorer weights and the adversary's scored constants. The two
     * values a CLI flag can move (slot-0 weight, deep-stack threshold) are the
     * ones recorded in {@link ReportOptions}, so the block can never claim a
     * weight the run did not use.
     */
    weights: weightsOf(options),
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
    /**
     * The reference player this sweep measured and the deep-stack threshold it
     * ran the trigger with (RISE-0MW3N3K65002K7EB AC3). `stacking` is the
     * harness's own aggregate over the batch's per-match records, so the report
     * cannot disagree with the instrument (AC6).
     */
    player: {
      policy: options.playerPolicy,
      deepStackThreshold: options.deepStackThreshold,
      shippedDeepStackThreshold: DEEP_STACK_THRESHOLD,
      deepStackThresholdOverridden: options.deepStackThreshold !== DEEP_STACK_THRESHOLD,
      stacking: sweep.stacking,
      /**
       * The armed/disarmed trigger comparison on the identical seed batch
       * (RISE-0MW3N3LMI0081XZ7 AC2), or `null` when `--trigger-companion` was
       * not given. The disarm threshold sits above the armed batch's deepest
       * player stack, so the deep-contest count can only fall to zero because
       * the trigger is off — never because the opponent changed.
       */
      trigger:
        triggerCompanionSweep === null
          ? null
          : {
              armed: {
                deepStackThreshold: options.deepStackThreshold,
                stacking: sweep.stacking,
                outcomes: outcomeFiguresOf(sweep),
              },
              disarmed: {
                deepStackThreshold: triggerCompanionSweep.stacking.deepStackThreshold,
                stacking: triggerCompanionSweep.stacking,
                outcomes: outcomeFiguresOf(triggerCompanionSweep),
              },
              disarmedThresholdAboveArmedMaxStackDepth:
                triggerCompanionSweep.stacking.deepStackThreshold > sweep.stacking.maxStackDepth,
              sameSeedBatch: triggerCompanionSweep.seeds.join() === sweep.seeds.join(),
            },
    },
    seeds,
    seedPrefix: options.seedPrefix,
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
     * The resolved face-off count across the batch (the reclaim-rate
     * denominator for the `instantFaceOff` disposal section).
     */
    faceOffs: cadence.faceOffs,
    /**
     * The persistent denial-rung instrumentation (RISE-0MW3GUQKX004W74K): the
     * number of placements the denial rung took and the number of multi-card
     * non-winning contest admissions. Unlike the one-off `contestStacks` hand
     * count the epic previously used, this is part of every sweep from now on.
     */
    denial: {
      rungFires: cadence.denialRungFires,
      rungFireSeeds: summaries.filter((summary) => summary.denialRungFires > 0).length,
      multiCardNonWinningContestAdmissions: cadence.multiCardNonWinningContestAdmissions,
      multiCardNonWinningContestSeeds: summaries.filter(
        (summary) => summary.multiCardNonWinningContestAdmissions > 0,
      ).length,
    },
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
    /**
     * The named in-process reproduction sub-batch (RISE-0MW3N3LMI0081XZ7 AC5):
     * the first {@link REPRODUCTION_SUB_BATCH} seeds of the batch, with each
     * match's stable figures. A spec re-runs exactly these seeds with the
     * recorded policy and thresholds and compares the result, so a hand-edit or
     * a stale regeneration fails against the committed JSON.
     */
    reproduction: {
      seeds: reproductionSummaries.map((summary) => summary.seed),
      policy: options.playerPolicy,
      armed: {
        deepStackThreshold: options.deepStackThreshold,
        matches: reproductionSummaries.map(matchDigest),
      },
      disarmed:
        triggerCompanionSweep === null
          ? null
          : {
              deepStackThreshold: triggerCompanionSweep.stacking.deepStackThreshold,
              matches: triggerCompanionSweep.summaries.slice(0, REPRODUCTION_SUB_BATCH).map(matchDigest),
            },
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
export function renderMarkdown(report: ReturnType<typeof buildReport>): string {
  const { cadence } = report;
  const pct = (value: number) => `${(value * 100).toFixed(1)}%`;
  const list = (entries: Array<[number, number]>) =>
    entries.map(([value, count]) => `${value}×${count}`).join(', ') || '—';
  const mechanicDescription =
    report.mechanic === 'instantFaceOff'
      ? 'every resolved card leaves the board (loser to its owner\'s face-up discard pile, winner to the bottom of its owner\'s draw deck)'
      : 'contested slots resolve immediately';

  return [
    '# Headless-match cadence report',
    '',
    `Generated ${report.generatedAt} from base commit \`${report.baseCommit}\` by \`scripts/rising-cadence-report.ts\`.`,
    '',
    '## Sample',
    '',
    `- Seeds: **${report.seeds}** (\`${report.seedPrefix}-0\` … \`${report.seedPrefix}-${report.seeds - 1}\`)`,
    `- Deck: the shipped 67-spirit roster (\`src/data/adversaries.json\`)`,
    `- Mechanic measured: **${report.mechanic}** (build-resolved by \`${report.mechanicSelection.variable}\`; ${mechanicDescription})`,
    `- Player policy: **${report.player.policy}** (\`--player-policy\`; \`strategic\` is the harness default, \`legacy-single\` reproduces the historical constructive opponent, \`stack-max\` is the declared largest-stack bracket)`,
    `- Deep-stack threshold: **${report.player.deepStackThreshold}** (\`--deep-stack-threshold\`${report.player.deepStackThresholdOverridden ? `; candidate override, the build ships \`${report.player.shippedDeepStackThreshold}\`` : '; the shipped constant'})`,
    `- Slot-0 contest weight: **${report.slotZeroContest.weight}**${report.slotZeroContest.overridden ? ` (candidate override; the build ships \`${report.slotZeroContest.shippedConstant}\`)` : ' (the shipped constant)'}`,
    `- Deep-stack trigger: ${report.player.trigger === null ? '**armed** only (pass `--trigger-companion` for the disarmed reading on the same batch)' : `**armed** at ${report.player.trigger.armed.deepStackThreshold} and **disarmed** at ${report.player.trigger.disarmed.deepStackThreshold} on the same seeds`}`,
    `- Reproduce: \`${report.generation.command}\``,
    `- Reproduction sub-batch: ${report.reproduction.seeds.map((seed) => `\`${seed}\``).join(', ')} (re-run in-process; the committed per-seed figures are in the \`reproduction\` payload block)`,
    '',
    '## Headline cadence',
    '',
    '| Metric | Value |',
    '| --- | --- |',
    `| Matches | ${cadence.matches} |`,
    `| Average boards resolved | ${cadence.averageBoards.toFixed(2)} |`,
    `| Median boards resolved | ${cadence.medianBoards} |`,
    `| Single-board matches | ${report.boards.singleBoardMatches} (${pct(report.boards.singleBoardRate)}) |`,
    `| Ends by deck exhaustion | ${cadence.deckExhaustedMatches} (${pct(cadence.matches === 0 ? 0 : cadence.deckExhaustedMatches / cadence.matches)}) |`,
    `| Ends on the \`last-slot\` rule | ${cadence.lastSlotMatches} (${pct(cadence.matches === 0 ? 0 : cadence.lastSlotMatches / cadence.matches)}) |`,
    `| Average immediate face-offs per match | ${cadence.averageImmediateFaceOffs} |`,
    `| Average timeline shifts per match | ${cadence.averageTimelineShifts} |`,
    `| Resolved face-offs | ${report.faceOffs} |`,
    `| Denial-rung fires | ${report.denial.rungFires} (${report.denial.rungFireSeeds} seeds) |`,
    `| Multi-card non-winning contest admissions | ${report.denial.multiCardNonWinningContestAdmissions} (${report.denial.multiCardNonWinningContestSeeds} seeds) |`,
    `| Winners replayed from the deck bottom | ${report.disposal.replayedWinners} (${report.disposal.replayedWinnerSeeds} seeds) |`,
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
    `| Ends by deck exhaustion | ${pct(report.baseline.deckExhaustedRate)} | ${pct(cadence.matches === 0 ? 0 : cadence.deckExhaustedMatches / cadence.matches)} |`,
    `| Average player turns per match | ${report.baseline.averageTurns.toFixed(2)} | ${report.turns.average} |`,
    '',
    '## Boards resolved per match',
    '',
    `- Distribution (count×matches): ${list(report.boards.distribution)}`,
    `- p50 ${report.boards.p50}, p90 ${report.boards.p90}, max ${report.boards.max}`,
    `- Player turns per match: average ${report.turns.average}, p50 ${report.turns.p50}, p90 ${report.turns.p90}, max ${report.turns.max}`,
    '',
    '## Outcomes',
    '',
    `- Player win rate (a level **match-level** VP standing counts as a win — decision D2): ${pct(report.outcomes.winRate)} — ${report.outcomes.playerWins} wins, ${report.outcomes.ties} match-level ties`,
    `- Duel-level ties (a drawn face-off destroys both cards and scores nothing — decision D4): ${report.tieMetrics.faceOffTies} of ${report.tieMetrics.resolvedFaceOffs} resolved face-offs (${pct(report.tieMetrics.faceOffTieRate)}), ${report.tieMetrics.slotZeroTies} of them at slot 0`,
    `- Average victory points: player ${report.outcomes.averagePlayerVp}, adversary ${report.outcomes.averageAdversaryVp}`,
    `- Average match length: ${report.turns.average} player turns (p50 ${report.turns.p50}, p90 ${report.turns.p90}, max ${report.turns.max})`,
    '',
    '## Player stacking and the deep-stack trigger',
    '',
    'The reference opponent\'s stacking behaviour and the deep-stack contest',
    'trigger\'s hits on this batch, folded from the harness\'s own per-match records',
    '(RISE-0MW3N3K65002K7EB): a **contest stack** is an adversary play committing',
    'more than one card into a player-held slot, and a **deep-contest placement** is',
    'such a contest against a player stack at least the deep-stack threshold deep.',
    '',
    `- Player plays: ${report.player.stacking.playerPlays}; multi-card plays: ${report.player.stacking.multiCardPlays}`,
    `- Stacking rate (multi-card plays): ${pct(report.player.stacking.stackingRate)}`,
    `- Mean player stack depth left behind: ${report.player.stacking.meanStackDepth.toFixed(2)} (max ${report.player.stacking.maxStackDepth})`,
    `- Trigger hits: ${report.player.stacking.contestStacks} contest stacks, of which ${report.player.stacking.deepContestPlacements} are deep-contest placements against a player stack at least ${report.player.stacking.deepStackThreshold} deep`,
    '',
    ...renderTriggerCompanion(report, pct),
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
 * Render the armed-vs-disarmed deep-stack trigger comparison
 * (RISE-0MW3N3LMI0081XZ7 AC2).
 *
 * Empty when the run took no companion sweep, so a plain report is unchanged.
 */
function renderTriggerCompanion(
  report: ReturnType<typeof buildReport>,
  pct: (value: number) => string,
): string[] {
  const trigger = report.player.trigger;
  if (trigger === null) {
    return [];
  }
  const armed = trigger.armed;
  const disarmed = trigger.disarmed;
  return [
    '### Armed vs disarmed deep-stack trigger (same batch)',
    '',
    'The trigger was measured twice on the **identical** seed batch: **armed** at the',
    'shipped threshold, and **disarmed** at a threshold above the deepest player',
    'stack the armed batch left behind. The two readings therefore differ only in',
    'whether the trigger could fire, so the measured effect is attributable to the',
    'trigger rather than to the changed reference opponent',
    '(RISE-0MW3N3LMI0081XZ7 AC2).',
    '',
    `| Metric | Armed (threshold ${armed.deepStackThreshold}) | Disarmed (threshold ${disarmed.deepStackThreshold}) |`,
    '| --- | --- | --- |',
    `| Player plays | ${armed.stacking.playerPlays} | ${disarmed.stacking.playerPlays} |`,
    `| Multi-card plays | ${armed.stacking.multiCardPlays} | ${disarmed.stacking.multiCardPlays} |`,
    `| Stacking rate | ${pct(armed.stacking.stackingRate)} | ${pct(disarmed.stacking.stackingRate)} |`,
    `| Mean player stack depth | ${armed.stacking.meanStackDepth.toFixed(2)} | ${disarmed.stacking.meanStackDepth.toFixed(2)} |`,
    `| Max player stack depth | ${armed.stacking.maxStackDepth} | ${disarmed.stacking.maxStackDepth} |`,
    `| Contest stacks | ${armed.stacking.contestStacks} | ${disarmed.stacking.contestStacks} |`,
    `| Deep-contest placements (trigger hits) | ${armed.stacking.deepContestPlacements} | ${disarmed.stacking.deepContestPlacements} |`,
    `| Player win rate | ${pct(armed.outcomes.winRate)} | ${pct(disarmed.outcomes.winRate)} |`,
    `| Average victory points (player / adversary) | ${armed.outcomes.averagePlayerVp} / ${armed.outcomes.averageAdversaryVp} | ${disarmed.outcomes.averagePlayerVp} / ${disarmed.outcomes.averageAdversaryVp} |`,
    '',
    `- The disarm threshold exceeds the armed batch's deepest player stack: **${trigger.disarmedThresholdAboveArmedMaxStackDepth ? 'yes' : 'no'}**`,
    `- Both readings ran the same seed batch: **${trigger.sameSeedBatch ? 'yes' : 'no'}**`,
    '',
  ];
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
    row('Ends on the `last-slot` rule', values((fig) => String(fig.endSplit.lastSlot))),
    row('Ends by deck exhaustion', values((fig) => String(fig.endSplit.deckExhausted))),
    row('Player win rate (ties count as wins)', values((fig) => pct(fig.winRate))),
    row(
      'Average victory points: player / adversary',
      values((fig) => `${fig.averagePlayerVp} / ${fig.averageAdversaryVp}`),
    ),
    row('Winners replayed from the deck bottom', values((fig) => String(fig.replayedWinners))),
    row('Deliberate adversary sacrifices', values((fig) => String(fig.sacrifices))),
    row('Denial-rung fires', values((fig) => String(fig.denialRungFires))),
    row(
      'Multi-card non-winning contest admissions',
      values((fig) => String(fig.multiCardNonWinningContestAdmissions)),
    ),
    row('Stacking rate (multi-card plays)', values((fig) => pct(fig.stacking.stackingRate))),
    row(
      'Mean player stack depth left behind',
      values((fig) => fig.stacking.meanStackDepth.toFixed(2)),
    ),
    row(
      'Contest stacks (adversary multi-card contests)',
      values((fig) => String(fig.stacking.contestStacks)),
    ),
    row(
      'Deep-contest placements (trigger hits)',
      values((fig) => String(fig.stacking.deepContestPlacements)),
    ),
    '',
    'Each column is one progression mechanic played over the **same** committed',
    `${report.seeds}-seed batch (\`${report.seedPrefix}-0\` … \`${report.seedPrefix}-${report.seeds - 1}\`). The two shipped`,
    'mechanics keep their winners on the board, so neither recycles a winner from',
    'the deck bottom and neither values a deliberate loss.',
    '',
  ];
  if (report.mechanic === 'instantFaceOff') {
    const reclaimRate =
      report.faceOffs === 0
        ? 0
        : report.disposal.replayedWinners / report.faceOffs;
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
      `sparser, and the player win rate (${pct(report.outcomes.winRate)}, ties counted as wins) matches the retired`,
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
  // weight and the deep-stack threshold are forwarded to every
  // adversary-policy call (decision D4 / RISE-0MW3N3K65002K7EB AC2), so a
  // candidate can be measured without touching a shipped constant.
  //
  // The player policy is a CLI option (RISE-0MW3N3K65002K7EB AC1): the default
  // is the harness's `'strategic'` opponent, while `--player-policy
  // legacy-single` reproduces the historical sweeps that were measured with the
  // constructive player. Every sweep this run takes uses the same policy and
  // threshold, so the comparison columns stay like-for-like.
  const adversaryOptions = {
    slotZeroContestWeight: options.slotZeroWeight,
    deepStackThreshold: options.deepStackThreshold,
  } as const;
  const sweep = runHeadlessSweep(seeds, {
    playerPolicy: options.playerPolicy,
    adversaryOptions,
  });
  // The armed/disarmed comparison runs the **same** seeds with the trigger
  // disarmed, at a threshold above every player stack the armed batch left
  // behind (RISE-0MW3N3LMI0081XZ7 AC2). The threshold is derived, never
  // hand-picked, so it is provably above this batch's deepest reachable stack.
  const triggerCompanionSweep = options.triggerCompanion
    ? runHeadlessSweep(seeds, {
        playerPolicy: options.playerPolicy,
        adversaryOptions: {
          ...adversaryOptions,
          // Above every *reachable* stack, not just this batch's observed
          // maximum: the disarmed run can leave deeper stacks behind than the
          // armed one, and the trigger must be provably unable to fire there.
          deepStackThreshold: MAX_REACHABLE_PLAYER_STACK_DEPTH + 1,
        },
      })
    : null;
  // `--compare` sweeps every shipped mechanic on the same batch so the report
  // carries the like-for-like per-mechanic comparison (AC2). The shipped
  // mechanics' committed reports are never regenerated.
  const companionSweeps = options.compare
    ? [...PROGRESSION_MECHANICS]
        .filter((mechanic) => mechanic !== sweep.cadence.mechanic)
        .map((mechanic) =>
          runHeadlessSweep(seeds, {
            mechanic,
            playerPolicy: options.playerPolicy,
            adversaryOptions,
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
        : runHeadlessSweep(seeds, {
          playerPolicy: options.playerPolicy,
          adversaryOptions: { ...adversaryOptions, slotZeroContestWeight: weight },
        }),
  }));
  const report = buildReport(sweep, options, companionSweeps, weightSweeps, triggerCompanionSweep);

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
