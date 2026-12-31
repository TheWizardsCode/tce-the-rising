/**
 * 1916: The Rising — headless-match cadence report
 * (RISE-0MVJZB2HT00239HH, AC1).
 *
 * Runs the seeded headless match harness over a deterministic batch of seeds
 * and reports the confirmed loop's **cadence**: boards to resolution, the
 * immobility vs completed-wall end split, the average per-match turn count,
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
 * rate (ties count as player wins), the end-reason split (immobility
 * `deck-exhausted`, the completed-wall `timeline-control` end, `stuck`,
 * `turn-cap`), average victory points and average match length (player turns).
 *
 * The **Final chances** section (RISE-0MXDQLJRM005PFF3) reports the
 * final-chance rule (RISE-0MX1TBYQ4005NWI3) as measured: how many completed
 * whole-timeline walls were **answered** (`broken`), how many **survived**, the
 * break/survival rates (`broken/granted`, `survived/granted`), the per-match
 * grant distribution and the wall/break/rebuild loop evidence (maximum grants
 * per match and matches with more than one grant), beside the surviving-wall
 * end count and the zero-by-construction note for the wall-off arm. The figures
 * are the harness's folded per-match counters, never a re-derivation from the
 * end-reason split, and no rule, VP value or wall value is retuned here.
 *
 * Usage:
 *
 *   npx vite-node scripts/rising-cadence-report.ts --seeds 1000 --write docs/balance
 *   npx vite-node scripts/rising-cadence-report.ts --seeds 250 --json
 *   npx vite-node scripts/rising-cadence-report.ts --seeds 250 \
 *     --player-policy legacy-single --json
 *   npx vite-node scripts/rising-cadence-report.ts --seeds 250 \
 *     --compare --write docs/balance/rising-sweep-250
 *
 * The retired `instantFaceOff` is not selectable and is never swept: its
 * committed payloads are history.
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
 * **Weight sensitivity mode (RISE-0MW3N3N95008SJ0O).** `--weight-sensitivity`
 * runs the strategic player's **declared weight sensitivity grid** instead of the
 * cadence report: the same committed seed batch is measured once at the declared
 * default vector and then once per declared factor on each weight, varying one
 * weight at a time (the grid is declared here, in {@link
 * STRATEGIC_WEIGHT_SENSITIVITY_FACTORS} and {@link STRATEGIC_WEIGHT_NAMES} —
 * never in `src/`). Each cell reports the player's stacking rate, mean/max stack
 * depth and the trigger's `contestStacks` / `deepContestPlacements`, and the
 * payload carries a computed weight-robustness verdict. The mode always plays
 * the build-resolved mechanic, exactly like the cadence report, so the two
 * committed twins under `docs/balance/rising-sweep-250-strategic-player-sensitivity{,-instantFaceOff}/`
 * are produced by the same commands with and without
 * `VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff`. No weight is selected from
 * the grid and no default changes.
 *
 * Usage:
 *
 *   npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
 *     --player-policy strategic --weight-sensitivity \
 *     --write docs/balance/rising-sweep-250-strategic-player-sensitivity
 *
 * **Search cost (RISE-0MWO54L3Z008CRAN).** Every payload carries a `searchCost`
 * block: nodes visited per searched decision (mean/p50/p90/max and how many
 * decisions spent the whole cap), the per-decision cap itself, and the sweep's
 * wall-clock with the machine and seed count it was taken on. The block is folded
 * from the harness's per-match `searchCost` records, never timed a second time,
 * and records zeros while the policy takes no searched decision — so the same
 * instrument measures the strength claim and its overhead.
 *
 * The default seed prefix and count match the committed sweep batch (250
 * seeds; the F12
 * discovery sweep, RISE-0MV9MDU8N006HC93, measured 1,000). A 1,000-seed run is
 * the reproducible dead-end baseline required by RISE-0MVLJDRFV009EQO7 (AC3).
 * The 250-seed batch is also the one the unit suite re-drives to pin the
 * accepted cadence bands (`tests/the-rising/TheRisingCadenceBands.test.ts`,
 * RISE-0MWX1XQJH001NUUY), so a change to the default batch moves a test, not
 * just a report.
 *
 * **Mechanic selection (RISE-0MVRZKK34008WTXJ).** The sweep measures the
 * **build-resolved** mechanic ({@link getProgressionMechanic}), selected with
 * `VITE_RISING_PROGRESSION_MECHANIC`; the generated report names that measured
 * mechanic in its metadata. There is deliberately no per-run `--mechanic`
 * flag: it was removed with the retired clock mechanic, and passing it is a
 * usage error naming its replacement. The meaningful cadence is
 * `averageImmediateFaceOffs`, `averageTimelineShifts`, the resolved face-off
 * count, `turns` and the end-reason split (the retired `last-slot` field is
 * kept at `0` so committed JSON stays readable, RISE-0MW7V58ZP0058NMI). `instantFaceOff`
 * additionally reports the disposal recycling: how many resolved face-offs
 * were replayed by a winner that had returned from the bottom of its owner's
 * deck (RISE-0MVPXOHUW0084KDL AC1/AC2).
 *
 * @module risingCadenceReport
 */

import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { arch, cpus, platform } from 'node:os';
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
  EARLY_DATE_FIT_PENALTY,
  FOLLOW_UP_HELD_CERTAINTY,
  INSTANT_FACEOFF_CONTEST_LOSS_WEIGHT,
  SACRIFICE_COST_WEIGHT,
  SACRIFICE_ENEMY_STRENGTH_WEIGHT,
  SACRIFICE_FRONT_SLOT_WEIGHT,
  SACRIFICE_THRESHOLD,
  SLOT_ZERO_CONTEST_WEIGHT,
  TIMELINE_COVERAGE_WEIGHT,
  timelineBandIndex,
} from '../src/TheRisingAdversary';
import {
  CONCENTRATION_WEIGHT,
  REPLY_PLACEMENT_WEIGHT,
} from '../src/TheRisingAdversarySearch';
import { ADVERSARIES, ROSTER, type Seed } from '../src/TheRisingContent';
import { RISING_START_YEAR } from '../src/TheRisingState';
import { FACE_OFF_VP_PER_STRENGTH } from '../src/TheRisingRules';
import type { FaceOffDisposalPolicy } from '../src/TheRisingRules';
import { getFaceOffSupportSweep } from '../src/TheRisingSupportSweep';
import { getTimelineVictory } from '../src/TheRisingTimelineVictory';
import {
  DEFAULT_STRATEGIC_PLAYER_WEIGHTS,
  sweepSeeds,
  type HeadlessMatchSummary,
  type HeadlessSweepSummary,
  type MatchSearchCostRecord,
  type PlayerPolicy,
  type StackingSummary,
  type StrategicPlayerWeights,
} from '../tests/the-rising/risingMatchHarness';
import { runHeadlessSweepParallel } from './rising-sweep-parallel';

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
 * The strategic scorer's weight names, in the order the sensitivity grid walks
 * them (RISE-0MW3N3N95008SJ0O AC1). Declared here, beside the grid factors, so
 * the sweep is reproducible from the script rather than implied by the shape of
 * {@link DEFAULT_STRATEGIC_PLAYER_WEIGHTS}.
 */
export const STRATEGIC_WEIGHT_NAMES = [
  'vpSwing',
  'denial',
  'ownLoss',
  'claim',
  'hold',
  'supportDelta',
  'tempo',
  'handScarcity',
] as const satisfies readonly (keyof StrategicPlayerWeights)[];

/** One weight name of the strategic scorer (a key of {@link StrategicPlayerWeights}). */
export type StrategicWeightName = (typeof STRATEGIC_WEIGHT_NAMES)[number];

/**
 * The declared multiplicative factors the sensitivity sweep holds each weight
 * at, one weight at a time around its default (RISE-0MW3N3N95008SJ0O AC1).
 *
 * Two factors bracket each default by half and double — a four-fold range per
 * weight — which keeps the committed batch affordable (the grid is 1 default +
 * 8 weights x 2 factors = 17 cells per mechanic, each a full 250-seed sweep)
 * while being wide enough that a finding which survives it is not an artefact
 * of one hand-picked vector.
 */
export const STRATEGIC_WEIGHT_SENSITIVITY_FACTORS = [0.5, 2] as const;

/** One cell of the declared sensitivity grid: a full weight vector to measure. */
export interface WeightSensitivityCell {
  /** Stable cell id: `default` or `<weight>x<factor>`. */
  readonly id: string;
  /** The weight this cell varies, or `null` for the declared default vector. */
  readonly weight: StrategicWeightName | null;
  /** The multiplicative factor applied to {@link weight} (`1` for the default). */
  readonly factor: number;
  /** The full weight vector the cell runs with. */
  readonly weights: Readonly<StrategicPlayerWeights>;
  /** Whether this cell is the declared default vector (all weights as shipped). */
  readonly isDefault: boolean;
}

/** Round a scaled weight to four decimals so float noise never reaches the grid. */
function roundWeight(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/**
 * The full declared sensitivity grid (RISE-0MW3N3N95008SJ0O AC1).
 *
 * The **default vector is the first cell** and every other cell varies exactly
 * one weight by one declared factor; the rest of the vector is the default. The
 * grid is a declaration, not a selection: nothing here ranks or chooses a cell.
 *
 * @returns The default cell followed by one cell per weight x factor, in
 *   {@link STRATEGIC_WEIGHT_NAMES} then {@link STRATEGIC_WEIGHT_SENSITIVITY_FACTORS}
 *   order.
 */
export function weightSensitivityCells(): readonly WeightSensitivityCell[] {
  const cells: WeightSensitivityCell[] = [
    {
      id: 'default',
      weight: null,
      factor: 1,
      weights: { ...DEFAULT_STRATEGIC_PLAYER_WEIGHTS },
      isDefault: true,
    },
  ];
  for (const weight of STRATEGIC_WEIGHT_NAMES) {
    for (const factor of STRATEGIC_WEIGHT_SENSITIVITY_FACTORS) {
      cells.push({
        id: `${weight}x${factor}`,
        weight,
        factor,
        weights: {
          ...DEFAULT_STRATEGIC_PLAYER_WEIGHTS,
          [weight]: roundWeight(DEFAULT_STRATEGIC_PLAYER_WEIGHTS[weight] * factor),
        },
        isDefault: false,
      });
    }
  }
  return cells;
}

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
  ['RISE-0MX1TBYQ4005NWI3', 'A final chance — the whole-timeline wall now grants the opponent one final turn'],
  ['RISE-0MXDQLJRM005PFF3', 'Balance: wall survival/break measurement and the committed final-chance sweeps (this report)'],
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
   * A measurement-only override for the VP the winner scores per point of
   * opposing base strength (RISE-0MWXFK94X0035KEA child 2). Defaults to the
   * shipped {@link FACE_OFF_VP_PER_STRENGTH}, so a plain run measures exactly
   * what the build plays.
   */
  readonly faceOffVpPerStrength?: number;
  /**
   * A measurement-only override for the mechanic's disposal policy
   * (RISE-0MWXFK94X0035KEA child 2). `null`/omitted means the mechanic's
   * shipped policy is used; a value probes a candidate rule.
   */
  readonly disposalPolicy?: FaceOffDisposalPolicy | null;
  /**
   * Whether to reproduce the frozen **one-ply** adversary before-baseline
   * (`AdversaryTurnOptions.searched: false`). The committed before-baseline
   * payloads were measured with the one-ply fallback, before the reply-aware
   * search landed (RISE-0MWO54MAC008SIJ7); their reproduction tests pass
   * `searched: false` to replay those figures, so regenerating one of those
   * payloads after a content change needs this flag to keep measuring the
   * same policy. Defaults to `false` — the shipped reply-aware search.
   */
  readonly onePly?: boolean;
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
  /**
   * The net a denial attack must exceed before it is admissible, forwarded as
   * `AdversaryTurnOptions.denialThreshold` (RISE-0MWCQ6JZ60079KN7 AC1/AC3).
   * Defaults to the shipped {@link DENIAL_NET_THRESHOLD}, so a plain run
   * measures exactly what the build plays.
   */
  readonly denialThreshold: number;
  /**
   * Value per point of enemy stack strength a denial removes, forwarded as
   * `AdversaryTurnOptions.denialEnemyStackWeight` (RISE-0MWCQ6JZ60079KN7
   * AC1/AC3). Defaults to the shipped {@link DENIAL_ENEMY_STACK_WEIGHT}.
   */
  readonly denialEnemyStackWeight: number;
  /**
   * Value per point of support bonus the removed enemy stack was lending,
   * forwarded as `AdversaryTurnOptions.denialSupportWeight`
   * (RISE-0MWCQ6JZ60079KN7 AC1/AC3). Defaults to the shipped
   * {@link DENIAL_SUPPORT_WEIGHT}.
   */
  readonly denialSupportWeight: number;
  /**
   * Cost of one own card the denial play commits, forwarded as
   * `AdversaryTurnOptions.denialCommitCostWeight` (RISE-0MWCQ6JZ60079KN7
   * AC1/AC3). Defaults to the shipped {@link DENIAL_COMMIT_COST_WEIGHT}.
   */
  readonly denialCommitCostWeight: number;
  /**
   * The price a held-card follow-up plan is worth, forwarded as
   * `AdversaryTurnOptions.followUpHeldCertainty` (RISE-0MWCQ6JZ60079KN7
   * AC1/AC3/AC4). Defaults to the shipped {@link FOLLOW_UP_HELD_CERTAINTY}.
   */
  readonly followUpCertainty: number;
  /**
   * Per-term strategic player weight overrides, forwarded to the harness as
   * `playerWeights` (RISE-0MWCQ6JZ60079KN7 AC1/AC3). Empty by default: a
   * plain run plays the declared {@link DEFAULT_STRATEGIC_PLAYER_WEIGHTS}.
   */
  readonly playerWeightOverrides: Readonly<Partial<StrategicPlayerWeights>>;
  /**
   * Whether to run the strategic player's **declared weight sensitivity grid**
   * instead of the cadence report (RISE-0MW3N3N95008SJ0O AC1).
   *
   * The mode measures the build-resolved mechanic once per grid cell — the
   * default vector plus every declared factor on every weight, one weight at a
   * time — and writes the sensitivity table. It is exclusive with `--compare`,
   * `--trigger-companion` and `--slot-zero-weights`, whose readings would not
   * apply to the grid, and it requires the `strategic` policy, the only player
   * the weights are declared for.
   */
  readonly weightSensitivity: boolean;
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
  let faceOffVpPerStrength = FACE_OFF_VP_PER_STRENGTH;
  let disposalPolicy: FaceOffDisposalPolicy | null = null;
  let playerPolicy: PlayerPolicy = 'strategic';
  let deepStackThreshold = DEEP_STACK_THRESHOLD;
  let denialThreshold = DENIAL_NET_THRESHOLD;
  let denialEnemyStackWeight = DENIAL_ENEMY_STACK_WEIGHT;
  let denialSupportWeight = DENIAL_SUPPORT_WEIGHT;
  let denialCommitCostWeight = DENIAL_COMMIT_COST_WEIGHT;
  let followUpCertainty = FOLLOW_UP_HELD_CERTAINTY;
  const playerWeightOverrides: Partial<Record<StrategicWeightName, number>> = {};
  let triggerCompanion = false;
  let weightSensitivity = false;
  let onePly = false;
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
    } else if (arg === '--one-ply') {
      onePly = true;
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
    } else if (arg === '--face-off-vp-per-strength') {
      faceOffVpPerStrength = parseFaceOffVpPerStrength(argv[index + 1]);
      index += 1;
    } else if (arg === '--disposal-policy') {
      disposalPolicy = parseDisposalPolicy(argv[index + 1]);
      index += 1;
    } else if (arg === '--player-policy') {
      playerPolicy = parsePlayerPolicy(argv[index + 1]);
      index += 1;
    } else if (arg === '--deep-stack-threshold') {
      deepStackThreshold = parseDeepStackThreshold(argv[index + 1]);
      index += 1;
    } else if (arg === '--denial-threshold') {
      denialThreshold = parseWeight(argv[index + 1], '--denial-threshold');
      index += 1;
    } else if (arg === '--denial-enemy-stack-weight') {
      denialEnemyStackWeight = parseWeight(argv[index + 1], '--denial-enemy-stack-weight');
      index += 1;
    } else if (arg === '--denial-support-weight') {
      denialSupportWeight = parseWeight(argv[index + 1], '--denial-support-weight');
      index += 1;
    } else if (arg === '--denial-commit-cost-weight') {
      denialCommitCostWeight = parseWeight(argv[index + 1], '--denial-commit-cost-weight');
      index += 1;
    } else if (arg === '--follow-up-certainty') {
      followUpCertainty = parseWeight(argv[index + 1], '--follow-up-certainty');
      index += 1;
    } else if (arg === '--player-weight') {
      // Repeatable per-term strategic player weight override
      // `<term>=<value>` (RISE-0MWCQ6JZ60079KN7 AC1/AC2): terms are the
      // declared scorer names and values are finite non-negative numbers, so
      // an unknown term or a mistyped value fails loudly naming the input.
      const assignment = argv[index + 1];
      if (assignment === undefined || !assignment.includes('=')) {
        throw new Error(
          `--player-weight expects <term>=<value>, got "${assignment ?? ''}"`,
        );
      }
      const [term, raw] = assignment.split('=') as [string, string];
      if (!(STRATEGIC_WEIGHT_NAMES as readonly string[]).includes(term)) {
        throw new Error(`--player-weight: unknown player weight term "${term}"`);
      }
      const value = Number(raw);
      if (!Number.isFinite(value) || value < 0) {
        throw new Error(
          `--player-weight expects a non-negative number for "${term}", got "${raw}"`,
        );
      }
      playerWeightOverrides[term as StrategicWeightName] = value;
      index += 1;
    } else if (arg === '--trigger-companion') {
      triggerCompanion = true;
    } else if (arg === '--weight-sensitivity') {
      weightSensitivity = true;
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
    faceOffVpPerStrength,
    disposalPolicy,
    playerPolicy,
    deepStackThreshold,
    denialThreshold,
    denialEnemyStackWeight,
    denialSupportWeight,
    denialCommitCostWeight,
    followUpCertainty,
    playerWeightOverrides,
    triggerCompanion,
    weightSensitivity,
    onePly,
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

/**
 * Parse the `--face-off-vp-per-strength` override: a finite, non-negative
 * number, so a sweep can never be measured with a negative VP rate
 * (RISE-0MWXFK94X0035KEA child 2).
 */
function parseFaceOffVpPerStrength(raw: string | undefined): number {
  return parseWeight(raw, '--face-off-vp-per-strength');
}

/**
 * Parse the `--disposal-policy` override: one of the three declared policies,
 * so a typo fails loudly naming the flag and the accepted values
 * (RISE-0MWXFK94X0035KEA child 2).
 */
function parseDisposalPolicy(raw: string | undefined): FaceOffDisposalPolicy {
  if (raw === 'winner-deck' || raw === 'winner-stays' || raw === 'both-discard') {
    return raw;
  }
  throw new Error(
    '--disposal-policy expects one of "winner-deck", "winner-stays" or "both-discard", ' +
      `got "${raw}"`,
  );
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
      // The last-slot end is retired (RISE-0MW7V58ZP0058NMI): the field is kept
      // at `0` so the committed JSON schema stays readable by older tooling.
      lastSlot: 0,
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

/** The ruleset flags every recorded command pins explicitly, at their shipped defaults too. */
function rulesetCommandPrefix(mechanic: ProgressionMechanic): string[] {
  return [
    `VITE_RISING_PROGRESSION_MECHANIC=${mechanic}`,
    `VITE_RISING_FACE_OFF_SUPPORT_SWEEP=${getFaceOffSupportSweep()}`,
    `VITE_RISING_TIMELINE_VICTORY=${getTimelineVictory()}`,
    'npx vite-node --script scripts/rising-cadence-report.ts',
  ];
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
    ...rulesetCommandPrefix(mechanic),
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
  if (
    options.faceOffVpPerStrength !== undefined
    && options.faceOffVpPerStrength !== FACE_OFF_VP_PER_STRENGTH
  ) {
    parts.push(`--face-off-vp-per-strength ${options.faceOffVpPerStrength}`);
  }
  if (options.disposalPolicy != null) {
    parts.push(`--disposal-policy ${options.disposalPolicy}`);
  }
  if (options.denialThreshold !== DENIAL_NET_THRESHOLD) {
    parts.push(`--denial-threshold ${options.denialThreshold}`);
  }
  if (options.denialEnemyStackWeight !== DENIAL_ENEMY_STACK_WEIGHT) {
    parts.push(`--denial-enemy-stack-weight ${options.denialEnemyStackWeight}`);
  }
  if (options.denialSupportWeight !== DENIAL_SUPPORT_WEIGHT) {
    parts.push(`--denial-support-weight ${options.denialSupportWeight}`);
  }
  if (options.denialCommitCostWeight !== DENIAL_COMMIT_COST_WEIGHT) {
    parts.push(`--denial-commit-cost-weight ${options.denialCommitCostWeight}`);
  }
  if (options.followUpCertainty !== FOLLOW_UP_HELD_CERTAINTY) {
    parts.push(`--follow-up-certainty ${options.followUpCertainty}`);
  }
  for (const term of STRATEGIC_WEIGHT_NAMES) {
    const value = options.playerWeightOverrides[term];
    if (value !== undefined) {
      parts.push(`--player-weight ${term}=${value}`);
    }
  }
  if (options.compare) {
    parts.push('--compare');
  }
  if (options.triggerCompanion) {
    parts.push('--trigger-companion');
  }
  if (options.onePly) {
    parts.push('--one-ply');
  }
  if (options.writeDir !== null) {
    parts.push(`--write ${options.writeDir}`);
  }
  return parts.join(' ');
}

/** The weights the headline sweep ran with, recorded for traceability (AC3). */
function weightsOf(options: ReportOptions) {
  return {
    player: {
      ...DEFAULT_STRATEGIC_PLAYER_WEIGHTS,
      ...options.playerWeightOverrides,
    },
    adversary: {
      slotZeroContestWeight: options.slotZeroWeight,
      dateFitWeight: DATE_FIT_WEIGHT,
      earlyDateFitPenalty: EARLY_DATE_FIT_PENALTY,
      sacrificeEnemyStrengthWeight: SACRIFICE_ENEMY_STRENGTH_WEIGHT,
      sacrificeFrontSlotWeight: SACRIFICE_FRONT_SLOT_WEIGHT,
      sacrificeCostWeight: SACRIFICE_COST_WEIGHT,
      sacrificeThreshold: SACRIFICE_THRESHOLD,
      blockFaceoffWeight: BLOCK_FACEOFF_WEIGHT,
      attritionLossWeight: ATTRITION_LOSS_WEIGHT,
      instantFaceOffContestLossWeight: INSTANT_FACEOFF_CONTEST_LOSS_WEIGHT,
      timelineCoverageWeight: TIMELINE_COVERAGE_WEIGHT,
      concentrationWeight: CONCENTRATION_WEIGHT,
      replyPlacementWeight: REPLY_PLACEMENT_WEIGHT,
      deepStackThreshold: options.deepStackThreshold,
      denialEnemyStackWeight: options.denialEnemyStackWeight,
      denialSupportWeight: options.denialSupportWeight,
      denialCommitCostWeight: options.denialCommitCostWeight,
      denialNetThreshold: options.denialThreshold,
      followUpHeldCertainty: options.followUpCertainty,
    },
  };
}

/**
 * Measurement-only retune overrides forwarded to every harness match
 * (RISE-0MWXFK94X0035KEA child 2).
 *
 * Only fields that differ from the shipped behaviour are included, so a plain
 * run's payload and match behaviour are byte-identical to before. The overrides
 * reach the resolver through the harness; the shipped constants never move.
 */
function retuneHarnessOptions(options: ReportOptions): {
  readonly faceOffVpPerStrength?: number;
  readonly disposalPolicy?: FaceOffDisposalPolicy;
} {
  return {
    ...(options.faceOffVpPerStrength !== undefined
      && options.faceOffVpPerStrength !== FACE_OFF_VP_PER_STRENGTH
      ? { faceOffVpPerStrength: options.faceOffVpPerStrength }
      : {}),
    ...(options.disposalPolicy != null ? { disposalPolicy: options.disposalPolicy } : {}),
  };
}

/** The machine a sweep was measured on (RISE-0MWO54L3Z008CRAN AC6). */
export interface SweepMachine {
  readonly platform: string;
  readonly arch: string;
  readonly cpuModel: string;
  readonly cpuCount: number;
  readonly nodeVersion: string;
}

/**
 * The wall-clock one sweep took, recorded beside the search cost
 * (RISE-0MWO54L3Z008CRAN AC1/AC6).
 *
 * Measured **overhead**, not a benchmark: the run states the machine and the seed
 * count it was taken on, so a later run can be compared only like-for-like.
 */
export interface SweepTiming {
  /** Elapsed milliseconds of the headline sweep (an in-process measurement). */
  readonly sweepMs: number;
  /** How many matches that sweep ran. */
  readonly matches: number;
  /** How many seeds the batch named. */
  readonly seeds: number;
  readonly machine: SweepMachine;
}

/** The machine this process is running on, recorded with the wall-clock. */
export function currentMachine(): SweepMachine {
  const cpuList = cpus();
  return {
    platform: platform(),
    arch: arch(),
    cpuModel: cpuList[0]?.model.trim() || 'unknown',
    cpuCount: cpuList.length,
    nodeVersion: process.version,
  };
}

/**
 * The search cost of one swept batch, folded from the harness's per-match
 * records (RISE-0MWO54L3Z008CRAN AC1).
 *
 * One **node** is one fully scored candidate action at any ply — the unit the
 * design record's `SEARCH_VISIT_BUDGET` caps — so the search's cost is measured
 * on the same instrument, and in the same run, as its strength. A batch in which
 * the policy took no searched decision (today's one-ply ladder) records zeros
 * and `configured: false`, never a missing or non-finite figure, so a before
 * payload and an after payload stay directly comparable.
 */
export interface SearchCostFigure {
  /** Whether any match on the batch ran a searched decision. */
  readonly configured: boolean;
  /** The hard per-decision node cap, or `null` when no search ran. */
  readonly visitBudget: number | null;
  /** How many decisions ran the search across the batch. */
  readonly decisions: number;
  /** How many matches took at least one searched decision. */
  readonly matchesWithSearch: number;
  /** The per-decision node distribution across the batch. */
  readonly nodesVisited: Readonly<{
    readonly total: number;
    readonly mean: number;
    readonly max: number;
    readonly p50: number;
    readonly p90: number;
    /** Decisions that spent the whole cap (the budget binding, not merely set). */
    readonly atBudget: number;
  }>;
}

/**
 * Fold the harness's per-match search-cost records into the batch figure.
 *
 * Throws instead of guessing when the batch records more than one budget or a
 * decision count that disagrees with its visit list: either means the sweep
 * measured two different policies, and a cost figure across them is meaningless.
 */
export function searchCostOf(sweep: HeadlessSweepSummary): SearchCostFigure {
  const records = sweep.summaries
    .map((summary) => summary.searchCost)
    .filter((record): record is MatchSearchCostRecord => record !== undefined);
  const budgets = new Set(records.map((record) => record.visitBudget));
  if (budgets.size > 1) {
    throw new Error(
      `the sweep recorded ${budgets.size} different per-decision visit budgets ` +
        `(${[...budgets].join(', ')}); a batch must measure one policy`,
    );
  }
  for (const record of records) {
    if (record.decisions !== record.visits.length) {
      throw new Error(
        `a match reports ${record.decisions} searched decisions but ${record.visits.length} ` +
          'node counts; the harness record is inconsistent',
      );
    }
  }
  const visitBudget = budgets.size === 1 ? [...budgets][0] ?? null : null;
  const nodes = records.flatMap((record) => record.visits);
  const sorted = [...nodes].sort((a, b) => a - b);
  const total = nodes.reduce((sum, count) => sum + count, 0);
  return {
    configured: records.length > 0,
    visitBudget,
    decisions: records.reduce((sum, record) => sum + record.decisions, 0),
    matchesWithSearch: records.length,
    nodesVisited: {
      total,
      mean: nodes.length === 0 ? 0 : Math.round((total / nodes.length) * 100) / 100,
      max: sorted[sorted.length - 1] ?? 0,
      p50: percentile(sorted, 0.5),
      p90: percentile(sorted, 0.9),
      atBudget: visitBudget === null ? 0 : nodes.filter((count) => count >= visitBudget).length,
    },
  };
}

/** Build the machine-readable cadence payload for a sweep. */

/**
 * The **adversary's placement quality** on this batch, folded from the
 * harness's per-placement records (the producer audit ruling of 2026-12-19,
 * `docs/balance/ai-strength-2026-12-19.md`): how often its plays land in the
 * card's own epoch band, how far off-epoch they are, and how often it extends
 * an own stack (building strength on one time slot) instead of spreading a
 * fresh card into an empty one. Recorded so a decision note can quote the
 * behaviour change from the payload rather than asserting it in prose.
 */
export interface AdversaryPlacementQualityFigure {
  /** Total adversary placements on the batch. */
  readonly placements: number;
  /** Placements in the card's own epoch band (`slotIndex - cardBand === 0`). */
  readonly epochExact: number;
  /** Placements **earlier** than the card's epoch band (`dateFit < 0`). */
  readonly epochEarly: number;
  /** Placements **later** than the card's epoch band (`dateFit > 0`). */
  readonly epochLate: number;
  readonly epochExactRate: number;
  readonly epochEarlyRate: number;
  readonly epochLateRate: number;
  /** Mean `|slotIndex - cardBand|` across every placement. */
  readonly meanAbsDateFit: number;
  /** Placements into a slot the adversary already held (own-stack extensions). */
  readonly ownStackExtensions: number;
  readonly ownStackExtensionRate: number;
  /** Own cards left on the board at the end of the batch, summed over matches. */
  readonly finalStackCards: number;
  /** Deepest own stack seen on any final board. */
  readonly finalStackDepthMax: number;
  /** Own stack-depth histogram over every final-board slot (count × slots). */
  readonly finalStackDepthHistogram: ReadonlyArray<readonly [number, number]>;
}

/** Fold the harness's per-placement records into the batch quality figure. */
export function adversaryPlacementQualityOf(
  sweep: HeadlessSweepSummary,
): AdversaryPlacementQualityFigure {
  let placements = 0;
  let epochExact = 0;
  let epochEarly = 0;
  let epochLate = 0;
  let absFitSum = 0;
  let ownStackExtensions = 0;
  let finalStackCards = 0;
  let finalStackDepthMax = 0;
  const depths: number[] = [];
  for (const summary of sweep.summaries) {
    for (const placement of summary.adversaryPlacements) {
      placements += 1;
      if (placement.ownStackDepth > 0) {
        ownStackExtensions += 1;
      }
      const card = ADVERSARIES.find((candidate) => candidate.id === placement.adversaryId);
      if (!card) {
        continue;
      }
      const cardBand = timelineBandIndex(RISING_START_YEAR, card.dateRange.to);
      const dateFit = placement.slotIndex - cardBand;
      absFitSum += Math.abs(dateFit);
      if (dateFit === 0) {
        epochExact += 1;
      } else if (dateFit < 0) {
        epochEarly += 1;
      } else {
        epochLate += 1;
      }
    }
    for (const slot of summary.finalState.board) {
      const depth = slot.adversary.length;
      depths.push(depth);
      finalStackCards += depth;
      finalStackDepthMax = Math.max(finalStackDepthMax, depth);
    }
  }
  const rate = (count: number) =>
    placements === 0 ? 0 : Math.round((count / placements) * 10000) / 10000;
  return {
    placements,
    epochExact,
    epochEarly,
    epochLate,
    epochExactRate: rate(epochExact),
    epochEarlyRate: rate(epochEarly),
    epochLateRate: rate(epochLate),
    meanAbsDateFit: placements === 0 ? 0 : Math.round((absFitSum / placements) * 100) / 100,
    ownStackExtensions,
    ownStackExtensionRate: rate(ownStackExtensions),
    finalStackCards,
    finalStackDepthMax,
    finalStackDepthHistogram: tally(depths),
  };
}

export function buildReport(
  sweep: HeadlessSweepSummary,
  options: ReportOptions,
  companionSweeps: readonly HeadlessSweepSummary[],
  weightSweeps: ReadonlyArray<{ readonly weight: number; readonly sweep: HeadlessSweepSummary }> = [],
  triggerCompanionSweep: HeadlessSweepSummary | null = null,
  timing: SweepTiming | null = null,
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
     *
     * Every flag in the command is mirrored here, so the payload names the
     * ruleset it measured instead of leaving a synonym behind in a string a
     * later flag flip cannot reinterpret (RISE-0MW9NLYJV00113AC).
     */
    generation: {
      script: 'scripts/rising-cadence-report.ts',
      command: reproduceCommand(options, measuredMechanic),
      ruleset: {
        progressionMechanic: measuredMechanic,
        supportSweep: getFaceOffSupportSweep(),
        timelineVictory: getTimelineVictory(),
        ...(options.faceOffVpPerStrength !== undefined
          && options.faceOffVpPerStrength !== FACE_OFF_VP_PER_STRENGTH
          ? { faceOffVpPerStrength: options.faceOffVpPerStrength }
          : {}),
        ...(options.disposalPolicy != null
          ? { disposalPolicy: options.disposalPolicy }
          : {}),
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
     * The candidate vector (RISE-0MWCQ6JZ60079KN7 AC5): every overridable
     * lever with the value this run used and the shipped value it overrides,
     * marked the same way `deepStackThresholdOverridden` marks a candidate
     * deep-stack threshold. A committed candidate row therefore names its
     * levers without guessing from the reproduce command alone.
     */
    candidateVector: {
      adversary: [
        {
          lever: 'denialThreshold',
          value: options.denialThreshold,
          shippedValue: DENIAL_NET_THRESHOLD,
          overridden: options.denialThreshold !== DENIAL_NET_THRESHOLD,
        },
        {
          lever: 'denialEnemyStackWeight',
          value: options.denialEnemyStackWeight,
          shippedValue: DENIAL_ENEMY_STACK_WEIGHT,
          overridden: options.denialEnemyStackWeight !== DENIAL_ENEMY_STACK_WEIGHT,
        },
        {
          lever: 'denialSupportWeight',
          value: options.denialSupportWeight,
          shippedValue: DENIAL_SUPPORT_WEIGHT,
          overridden: options.denialSupportWeight !== DENIAL_SUPPORT_WEIGHT,
        },
        {
          lever: 'denialCommitCostWeight',
          value: options.denialCommitCostWeight,
          shippedValue: DENIAL_COMMIT_COST_WEIGHT,
          overridden: options.denialCommitCostWeight !== DENIAL_COMMIT_COST_WEIGHT,
        },
        {
          lever: 'followUpHeldCertainty',
          value: options.followUpCertainty,
          shippedValue: FOLLOW_UP_HELD_CERTAINTY,
          overridden: options.followUpCertainty !== FOLLOW_UP_HELD_CERTAINTY,
        },
      ],
      player: STRATEGIC_WEIGHT_NAMES.map((term) => ({
        term,
        value: options.playerWeightOverrides[term] ?? DEFAULT_STRATEGIC_PLAYER_WEIGHTS[term],
        shippedValue: DEFAULT_STRATEGIC_PLAYER_WEIGHTS[term],
        overridden: options.playerWeightOverrides[term] !== undefined,
      })),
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
    /**
     * The adversary's placement quality — epoch alignment and own-stack
     * extensions — folded from the harness's per-placement records.
     */
    adversaryPlacement: adversaryPlacementQualityOf(sweep),
    /**
     * The search's cost on this batch and the sweep's wall-clock
     * (RISE-0MWO54L3Z008CRAN AC1/AC6): nodes per decision folded from the
     * harness's per-match records, the per-decision cap, and the elapsed time of
     * this run on the machine named beside it. A policy that takes no searched
     * decision (today's one-ply ladder) records zeros here, never
     * `NaN`/`undefined`, so the field is safe before the search lands.
     */
    searchCost: {
      ...searchCostOf(sweep),
      wallClock: {
        sweepMs: timing?.sweepMs ?? 0,
        matches: timing?.matches ?? sweep.matches,
        seeds: timing?.seeds ?? seeds,
        msPerMatch:
          timing === null || timing.matches === 0
            ? 0
            : Math.round((timing.sweepMs / timing.matches) * 100) / 100,
        machine: timing?.machine ?? currentMachine(),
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
        lastSlotEnds: 0,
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
     * The `instantFaceOff` disposal records (zero for the shipped mechanic):
     * how many face-off winners were returned to the bottom of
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
      retireSeeds: sweep.retireSeeds,
      retires: sweep.retires,
      endReasons: cadence.endReasons,
    },
    /**
     * The final-chance outcome record (RISE-0MXDQLJRM005PFF3): how often a
     * completed whole-timeline wall is **answered** versus **survived** under
     * the final-chance rule (RISE-0MX1TBYQ4005NWI3).
     *
     * The counts and rates are the harness's own per-match `finalChancesGranted`
     * / `Broken` / `Survived` fold (its `finalChances` summary), never re-derived
     * from the end-reason split: a surviving `timeline-control` end need not be a
     * survived final chance (an immobile opponent also ends there), so the two
     * readings are reported side by side. `timelineVictory: false` is the
     * wall-off arm, where the zero grant count is **structural** and no rate
     * exists.
     */
    finalChances: {
      granted: sweep.finalChances.granted,
      broken: sweep.finalChances.broken,
      survived: sweep.finalChances.survived,
      breakRate: sweep.finalChances.breakRate,
      survivalRate: sweep.finalChances.survivalRate,
      distribution: sweep.finalChances.distribution,
      maxPerMatch: sweep.finalChances.maxPerMatch,
      multiGrantMatches: sweep.finalChances.multiGrantMatches,
      multiGrantSeeds: sweep.finalChances.multiGrantSeeds,
      /** The surviving-wall ends, read from the cadence split. */
      survivingWallEnds: cadence.endReasons['timeline-control'],
      /** The immobility ends (an empty hand and an empty deck). */
      deckExhaustedEnds: cadence.endReasons['deck-exhausted'],
      /** The stalled/capped ends a clean sweep must never record. */
      stalledEnds: {
        maskedStall: cadence.endReasons['masked-stall'],
        stuck: cadence.endReasons.stuck,
        turnCap: cadence.endReasons['turn-cap'],
      },
      /**
       * Every match is bounded by a rule-driven end — deck exhaustion
       * (immobility) or a surviving wall — with zero masked stalls, `stuck` or
       * `turn-cap` outcomes.
       */
      ruleBounded:
        cadence.matches ===
          cadence.endReasons['deck-exhausted'] + cadence.endReasons['timeline-control'] &&
        cadence.endReasons['masked-stall'] === 0 &&
        cadence.endReasons.stuck === 0 &&
        cadence.endReasons['turn-cap'] === 0,
      /**
       * The build-resolved timeline-victory flag. `false` is the wall-off arm,
       * where a zero grant count is structural rather than a measured rate.
       */
      timelineVictory: getTimelineVictory(),
      /**
       * The named reproduction sub-batch's final-chance counters, so the
       * committed survival/break figures reproduce in-process on the same seeds
       * the rest of the payload records.
       */
      reproduction: {
        seeds: reproductionSummaries.map((summary) => summary.seed),
        granted: reproductionSummaries.reduce(
          (total, summary) => total + summary.finalChancesGranted,
          0,
        ),
        broken: reproductionSummaries.reduce(
          (total, summary) => total + summary.finalChancesBroken,
          0,
        ),
        survived: reproductionSummaries.reduce(
          (total, summary) => total + summary.finalChancesSurvived,
          0,
        ),
      },
    },
  };
}

/**
 * The live re-entry proof the disposal section cites: the shallow-deck seeded
 * fixture restored with RISE-0MWXFYXX90099RYM (the spec the RISE-0MWKP0SOS003607R
 * purge deleted is gone and must never be named again).
 */
const REENTRY_PROOF_SPEC = 'tests/the-rising/TheRisingInstantFaceOffReentry.test.ts';
const REENTRY_PROOF_ITEM = 'RISE-0MWXFYXX90099RYM';

/**
 * The re-entry finding of the `instantFaceOff` disposal section.
 *
 * The narrative is **derived from the measured `disposal.replayedWinners`**
 * (RISE-0MWXH4Q4E007L59K): a batch that reclaims winners can never be reported
 * as one that does not, and a batch that reclaims none says so. Both readings
 * name the live proof (`tests/the-rising/TheRisingInstantFaceOffReentry.test.ts`,
 * RISE-0MWXFYXX90099RYM) rather than the spec the RISE-0MWKP0SOS003607R test
 * purge deleted, so the section's evidence reference tracks the item that
 * actually restores it.
 */
function renderReentryFinding(report: ReturnType<typeof buildReport>): readonly string[] {
  const reclaimed = report.disposal.replayedWinners;
  const reclaimedSeeds = report.disposal.replayedWinnerSeeds;
  const reclaimRate = report.faceOffs === 0 ? 0 : reclaimed / report.faceOffs;
  const finding =
    reclaimed === 0
      ? [
          '**Finding — this batch replays no returned winner.**',
          'A winner appended to the **bottom** of a deck sits under every un-drawn card,',
          'and a full-roster match usually ends on a completed whole-timeline wall before',
          'the deck is exhausted, so **none** of the',
          `${report.seeds} committed seeds replays a`,
          'winner that returned to the deck bottom.',
        ]
      : [
          '**Finding — this batch does replay returned winners.**',
          `**${reclaimed}** face-off winners were returned to the bottom of their owner's`,
          `deck and drawn again (${(reclaimRate * 100).toFixed(1)}% of resolved face-offs, across`,
          `**${reclaimedSeeds} of ${report.seeds} seeds**), so the re-entry is **observable**`,
          '— not invisible — wherever a seed draws deep enough to reach the appended',
          'winner.',
        ];
  const producerQuestion =
    reclaimed === 0
      ? 'the current draw-last position makes it unobservable on this batch'
      : 'its current draw-last position keeps it rare';
  return [
    ...finding,
    'This is not a stall or a dead-end (every match terminates on a completed',
    'whole-timeline wall or on deck exhaustion — full immobility, RISE-0MW7V58ZP0058NMI),',
    'and the mechanism is recorded end to end where a re-entry happens:',
    '`HeadlessMatchSummary.winnerReentries` captures the replay, and the',
    '**shallow-deck seeded fixture** proves it deterministically',
    `(\`${REENTRY_PROOF_SPEC}\`, ${REENTRY_PROOF_ITEM}).`,
    '**Producer question:** if the deck-bottom recycling is meant to be a *felt*',
    `mechanic, ${producerQuestion}; no rule was tuned here.`,
    '',
  ];
}

/** Render the report payload as Markdown. */
export function renderMarkdown(report: ReturnType<typeof buildReport>): string {
  const { cadence } = report;
  const pct = (value: number) => `${(value * 100).toFixed(1)}%`;
  const list = (entries: ReadonlyArray<readonly [number, number]>) =>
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
    `- Deck: the shipped ${ROSTER.spirits.length}-spirit roster (\`src/data/adversaries.json\`)`,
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
    `| Ends by completed wall | ${cadence.endReasons['timeline-control']} (${pct(cadence.matches === 0 ? 0 : (cadence.endReasons['timeline-control'] ?? 0) / cadence.matches)}) |`,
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
    '## Final chances',
    '',
    'A completed whole-timeline wall is no longer an instant match end',
    '(RISE-0MX1TBYQ4005NWI3): the opponent gets one final turn, which either',
    '**breaks** the wall (a win or a tie) or leaves it **survived**. The counters',
    'below are the harness\'s own per-match records, folded — never re-derived from',
    'the end-reason split.',
    '',
    ...(report.finalChances.timelineVictory
      ? [
          `- Final chances granted / broken / survived: **${report.finalChances.granted}** / **${report.finalChances.broken}** / **${report.finalChances.survived}**`,
          `- Break rate (broken / granted): ${pct(report.finalChances.breakRate)}; survival rate (survived / granted): ${pct(report.finalChances.survivalRate)}`,
          `- Chances granted per match (count×matches): ${list(report.finalChances.distribution)}`,
          `- Most chances granted in one match: **${report.finalChances.maxPerMatch}**; matches with more than one grant: **${report.finalChances.multiGrantMatches}** (${report.finalChances.multiGrantSeeds.length === 0 ? '— (none)' : report.finalChances.multiGrantSeeds.join(', ')})`,
        ]
      : [
          'The wall is **off** in this build (`VITE_RISING_TIMELINE_VICTORY=false`), so zero final chances were granted by construction — this is the wall-free baseline and no break or survival rate exists.',
          '',
          `- Final chances granted / broken / survived: ${report.finalChances.granted} / ${report.finalChances.broken} / ${report.finalChances.survived}`,
          `- Chances granted per match (count×matches): ${list(report.finalChances.distribution)}`,
        ]),
    `- Ends on a surviving wall (\`timeline-control\`): **${report.finalChances.survivingWallEnds}** (${pct(report.finalChances.survivingWallEnds / Math.max(1, report.seeds))}) — reported separately from the counters, because a \`timeline-control\` end need not be a survived final chance (an immobile opponent also ends there)`,
    `- Rule-driven ends: deck exhaustion **${report.finalChances.deckExhaustedEnds}**, surviving wall **${report.finalChances.survivingWallEnds}**; masked stalls **${report.finalChances.stalledEnds.maskedStall}**, \`stuck\` **${report.finalChances.stalledEnds.stuck}**, \`turn-cap\` **${report.finalChances.stalledEnds.turnCap}** — ${report.finalChances.ruleBounded ? 'every match is bounded by a rule-driven end' : 'a match escaped the rule-driven ends'}`,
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
    ...renderAdversaryPlacement(report, pct),
    ...renderSearchCost(report),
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
    'The **retire** is reported beside them (RISE-0MWKLL5IN007W3M1): the whole own',
    'stack off the timeline to that side\'s discard pile, taken only where no legal',
    'ordered placement and no legal draw remain and the retirement unblocks a hand',
    'card. It is counted per side from the harness\'s own records, so the figure is',
    'the action count — never a discard pile that also holds discards and face-off',
    'losers.',
    '',
    `- Matches with at least one masked stall: ${report.deadEnds.maskedStallMatches} (${pct(report.seeds === 0 ? 0 : report.deadEnds.maskedStallMatches / report.seeds)})`,
    `- Masked-stall turns (all sides): ${report.deadEnds.maskedStallTurns}`,
    `- By side: player ${report.deadEnds.maskedStallBySide.player}, adversary ${report.deadEnds.maskedStallBySide.adversary}`,
    `- End-reason split: ${Object.entries(report.deadEnds.endReasons)
      .map(([reason, count]) => `${reason} ${count}`)
      .join(', ')}`,
    `- Masked-stall seeds: ${report.deadEnds.maskedStallSeeds.length === 0 ? '— (none)' : report.deadEnds.maskedStallSeeds.join(', ')}`,
    `- Discard escapes taken: player ${report.deadEnds.discards.player}, adversary ${report.deadEnds.discards.adversary} (${report.deadEnds.discardSeeds.length} of ${report.seeds} seeds)`,
    `- Retires taken (whole own stack off the timeline): player ${report.deadEnds.retires.player}, adversary ${report.deadEnds.retires.adversary} (${report.deadEnds.retireSeeds.length} of ${report.seeds} seeds)`,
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
 * Render the search-cost and sweep wall-clock block (RISE-0MWO54L3Z008CRAN).
 *
 * Always present, including on a policy that takes no searched decision: the
 * block then states `no` and zeros, so a before payload and an after payload
 * share one shape and a missing figure can never be read as a cheap one.
 */
function renderAdversaryPlacement(
  report: ReturnType<typeof buildReport>,
  fmt: (value: number) => string,
): string[] {
  const quality = report.adversaryPlacement;
  const list = (entries: ReadonlyArray<readonly [number, number]>) =>
    entries.map(([value, count]) => `${value}×${count}`).join(', ') || '—';
  return [
    '## Adversary placement quality',
    '',
    'Folded from the harness\'s per-placement records: how often each adversary',
    'play lands in the card\'s own epoch band, how far off-epoch it is, and how',
    'often the play extends an own stack instead of opening a fresh slot.',
    '',
    `- Placements: **${quality.placements}**`,
    `- In the card\'s epoch band: **${quality.epochExact}** (${fmt(quality.epochExactRate)}); earlier than it: **${quality.epochEarly}** (${fmt(quality.epochEarlyRate)}); later than it: **${quality.epochLate}** (${fmt(quality.epochLateRate)})`,
    `- Mean absolute date-fit distance (bands): **${quality.meanAbsDateFit}**`,
    `- Own-stack extensions: **${quality.ownStackExtensions}** (${fmt(quality.ownStackExtensionRate)})`,
    `- Own cards left on final boards: ${quality.finalStackCards}; deepest own stack: **${quality.finalStackDepthMax}**; stack-depth histogram (depth×slots): ${list(quality.finalStackDepthHistogram)}`,
    '',
  ];
}

function renderSearchCost(report: ReturnType<typeof buildReport>): string[] {
  const { searchCost } = report;
  const visits = searchCost.nodesVisited;
  const { wallClock } = searchCost;
  const { machine } = wallClock;
  return [
    '## Search cost and sweep wall-clock',
    '',
    'The search cost is folded from the harness\'s own per-match records',
    '(RISE-0MWO54L3Z008CRAN): one **node** is one fully scored candidate action at',
    'any ply — the unit the design record\'s `SEARCH_VISIT_BUDGET` caps — so a sweep',
    'measures the search\'s strength and its cost on one instrument. A policy that',
    'takes no searched decision records zeros here rather than a missing figure, so a',
    'before payload and an after payload stay directly comparable.',
    '',
    '| Metric | Value |',
    '| --- | --- |',
    `| Search configured | ${searchCost.configured ? '**yes**' : '**no** — the one-ply ladder takes no searched decision'} |`,
    `| Visit budget per decision | ${searchCost.visitBudget === null ? '—' : searchCost.visitBudget} |`,
    `| Searched decisions | ${searchCost.decisions} (${searchCost.matchesWithSearch} of ${wallClock.matches} matches) |`,
    `| Nodes visited per decision (mean / p50 / p90 / max) | ${visits.mean} / ${visits.p50} / ${visits.p90} / ${visits.max} |`,
    `| Decisions that spent the whole cap | ${visits.atBudget} |`,
    `| Sweep wall-clock | ${wallClock.sweepMs.toFixed(1)} ms (${wallClock.msPerMatch.toFixed(1)} ms/match over ${wallClock.seeds} seeds) |`,
    `| Measured on | ${machine.platform}/${machine.arch}, ${machine.cpuModel}, ${machine.cpuCount} CPUs, node ${machine.nodeVersion} |`,
    '',
    '> The wall-clock is **measured overhead, not a benchmark claim**: it is the',
    '> elapsed time of this sweep on the machine above, over the seed count named.',
    '',
  ];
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
    '| W | Player win rate | Player / adversary VP | VP spread | Face-off ties | Slot-0 ties | Avg player turns | Deck-exhausted ends |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...report.weightSweep.map(
      (row) =>
        `| ${row.weight}${row.chosen ? ' (**chosen**)' : ''} | ${pct(row.winRate)} (${row.playerWins}/${row.seeds}) | ${row.averagePlayerVp} / ${row.averageAdversaryVp} | ${row.vpSpread} | ${row.faceOffTies} | ${row.slotZeroTies} | ${row.averagePlayerTurns} | ${row.deckExhaustedEnds} |`,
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
 * batch: the report's own mechanic plus, when `--compare` was given, every
 * other mechanic the selector lists. The selectable list holds one value after
 * the `instantFaceOff` retirement, so a `--compare` run reports a single
 * mechanic; the shipped mechanics' committed reports are never regenerated — the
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
      ...renderReentryFinding(report),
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

// ── Weight sensitivity sweep (RISE-0MW3N3N95008SJ0O) ─────────────────────────

/** One measured cell of the declared weight sensitivity grid. */
export interface WeightSensitivityRow {
  /** The cell id (`default` or `<weight>x<factor>`). */
  readonly cell: string;
  /** The varied weight, or `null` for the declared default vector. */
  readonly weight: StrategicWeightName | null;
  /** The factor applied to {@link weight} (`1` for the default). */
  readonly factor: number;
  /** The full weight vector this cell ran with. */
  readonly weights: StrategicPlayerWeights;
  /** Whether this cell is the declared default vector. */
  readonly isDefault: boolean;
  /** The batch size the cell measured. */
  readonly seeds: number;
  /** The harness's own stacking/trigger aggregate for the cell's batch. */
  readonly stacking: StackingSummary;
  /** The cell's outcome figures, recorded beside the stacking read-out. */
  readonly outcomes: {
    readonly winRate: number;
    readonly averagePlayerVp: number;
    readonly averageAdversaryVp: number;
  };
}

/** One metric's spread across the whole grid, with the default cell's reading. */
export interface GridRange {
  readonly min: number;
  readonly max: number;
  readonly default: number;
}

/**
 * The declared parity band the weight-robustness verdict compares each cell
 * against (RISE-0MW3N3N95008SJ0O AC3).
 *
 * A cell is at parity with the declared default vector when **both** its stacking
 * rate and its deep-contest placement count are at least this share of the
 * default cell's. The band separates the two questions the sweep must answer:
 * does the finding **exist** in every cell (every cell stacks and fires), and is
 * its **magnitude** a property of the game rather than of one vector (every cell
 * stays within the band)? A finding that exists everywhere but collapses to a
 * fraction of the default in some cells is reported as materially
 * weight-dependent, because its measured exposure is not.
 */
export const WEIGHT_SENSITIVITY_PARITY_FACTOR = 0.5;

/**
 * The computed weight-robustness verdict (RISE-0MW3N3N95008SJ0O AC3).
 *
 * The finding under test is the parent item's: **the strategic player stacks
 * and the deep-stack trigger fires**. The verdict is a plain predicate over the
 * whole grid, never a selection from it:
 *
 * - {@link existenceInEveryCell} — every cell forms a player stack
 *   (`stackingRate > 0`) **and** produces at least one deep-contest placement;
 * - {@link cellsBelowParity} — cells whose stacking rate or trigger-hit count
 *   falls below {@link WEIGHT_SENSITIVITY_PARITY_FACTOR} of the default cell's;
 * - {@link robust} — both of the above are clean, i.e. the finding exists in
 *   every cell **and** its magnitude is within the declared band everywhere.
 *
 * Anything else is *materially weight-dependent*, and the cells that break the
 * finding (or its magnitude) are named.
 */
export interface WeightSensitivityVerdict {
  readonly robust: boolean;
  /** Whether every cell forms a player stack and produces a trigger hit. */
  readonly existenceInEveryCell: boolean;
  /** The declared share of the default's figures a cell must reach for parity. */
  readonly parityFactor: number;
  /** Cells whose batch recorded no multi-card player play. */
  readonly cellsWithoutStacking: readonly string[];
  /** Cells whose batch recorded no deep-contest placement. */
  readonly cellsWithoutTriggerHits: readonly string[];
  /** Holding cells whose stacking rate or hit count is below the parity band. */
  readonly cellsBelowParity: readonly string[];
  readonly stackingRate: GridRange;
  readonly meanStackDepth: GridRange;
  readonly contestStacks: GridRange;
  readonly deepContestPlacements: GridRange;
  /** A prose statement of the verdict, quoting the ranges the table reports. */
  readonly statement: string;
}

/** One cell's per-match digests on the named reproduction sub-batch. */
export interface WeightSensitivityReproduction {
  readonly cell: string;
  readonly matches: readonly ReproductionMatchDigest[];
}

/** The generated weight sensitivity payload (RISE-0MW3N3N95008SJ0O). */
export interface WeightSensitivityReport {
  readonly generatedAt: string;
  readonly baseCommit: string;
  readonly mode: 'weight-sensitivity';
  /** The build-resolved mechanic the grid measured. */
  readonly mechanic: ProgressionMechanic;
  readonly mechanicSelection: { readonly source: 'build-resolved'; readonly variable: string };
  readonly generation: {
    readonly script: string;
    readonly command: string;
    readonly ruleset: {
      readonly progressionMechanic: ProgressionMechanic;
      readonly supportSweep: boolean;
      readonly timelineVictory: boolean;
      /** Present only when a measurement-only retune override ran. */
      readonly faceOffVpPerStrength?: number;
      /** Present only when a measurement-only disposal override ran. */
      readonly disposalPolicy?: FaceOffDisposalPolicy;
    };
  };
  readonly seeds: number;
  readonly seedPrefix: string;
  readonly playerPolicy: 'strategic';
  readonly deepStackThreshold: number;
  readonly slotZeroContestWeight: number;
  /** The declared default vector the grid is swept around (identified, never changed). */
  readonly defaults: StrategicPlayerWeights;
  /** The declared grid: the weight order, the factors and where they are declared. */
  readonly grid: {
    readonly declaredIn: string;
    readonly weights: readonly StrategicWeightName[];
    readonly factors: readonly number[];
    readonly cells: number;
  };
  /** Every cell's measured figures, in declared grid order. */
  readonly rows: readonly WeightSensitivityRow[];
  readonly verdict: WeightSensitivityVerdict;
  /** The named in-process reproduction sub-batch, per cell. */
  readonly reproduction: {
    readonly seeds: readonly Seed[];
    readonly cells: readonly WeightSensitivityReproduction[];
  };
}

/** A minimal/max/default range over the grid, rounded for the payload. */
function gridRange(values: readonly number[], defaultValue: number): GridRange {
  return {
    min: values.length === 0 ? 0 : Math.min(...values),
    max: values.length === 0 ? 0 : Math.max(...values),
    default: defaultValue,
  };
}

/** Format a rate as a percentage for the verdict prose (matching the markdown). */
function verdictPct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

/**
 * The single-weight override a cell applies to the declared defaults.
 *
 * The default cell applies no override; every other cell names exactly one
 * weight, which is the whole point of the one-at-a-time grid. The assertion
 * narrows the computed key to the declared key union (an object literal cannot
 * otherwise be proven to carry exactly one known key).
 */
function cellWeightOverride(
  cell: WeightSensitivityCell,
): Partial<StrategicPlayerWeights> {
  if (cell.weight === null) {
    return {};
  }
  return { [cell.weight]: cell.weights[cell.weight] } as Partial<StrategicPlayerWeights>;
}

/**
 * Build the weight sensitivity payload from the measured grid.
 *
 * Pure assembly: every figure is read from the cell's {@link HeadlessSweepSummary}
 * (the harness's own stacking aggregate), so the report cannot disagree with the
 * instrument. The verdict is computed over **all** cells — no cell is ranked,
 * chosen or highlighted as best.
 *
 * @param mechanic The build-resolved mechanic every cell measured.
 * @param results  The measured cells, in {@link weightSensitivityCells} order.
 * @param options  The parsed CLI options (write command, thresholds, batch).
 * @returns The generated sensitivity payload.
 */
export function buildWeightSensitivityReport(
  mechanic: ProgressionMechanic,
  results: ReadonlyArray<{
    readonly cell: WeightSensitivityCell;
    readonly sweep: HeadlessSweepSummary;
  }>,
  options: ReportOptions,
): WeightSensitivityReport {
  if (results.length === 0) {
    throw new Error('the weight sensitivity grid measured no cells');
  }
  const rows: WeightSensitivityRow[] = results.map(({ cell, sweep }) => {
    const figures = figuresOf(sweep);
    return {
      cell: cell.id,
      weight: cell.weight,
      factor: cell.factor,
      weights: { ...cell.weights },
      isDefault: cell.isDefault,
      seeds: sweep.matches,
      stacking: sweep.stacking,
      outcomes: {
        winRate: figures.winRate,
        averagePlayerVp: figures.averagePlayerVp,
        averageAdversaryVp: figures.averageAdversaryVp,
      },
    };
  });
  const defaultRow = rows.find((row) => row.isDefault);
  if (defaultRow === undefined) {
    throw new Error('the weight sensitivity grid has no default cell to identify');
  }

  const cellsWithoutStacking = rows
    .filter((row) => row.stacking.stackingRate <= 0)
    .map((row) => row.cell);
  const cellsWithoutTriggerHits = rows
    .filter((row) => row.stacking.deepContestPlacements <= 0)
    .map((row) => row.cell);
  const existenceInEveryCell =
    cellsWithoutStacking.length === 0 && cellsWithoutTriggerHits.length === 0;
  // A cell is at parity only if it keeps both halves of the finding's magnitude
  // (the declared share of the default's stacking rate and hit count). A cell
  // that does not exist at all is already named above, never also here.
  const parityStackingRate = defaultRow.stacking.stackingRate * WEIGHT_SENSITIVITY_PARITY_FACTOR;
  const parityDeepContestPlacements =
    defaultRow.stacking.deepContestPlacements * WEIGHT_SENSITIVITY_PARITY_FACTOR;
  const cellsBelowParity = rows
    .filter(
      (row) =>
        row.stacking.stackingRate < parityStackingRate ||
        row.stacking.deepContestPlacements < parityDeepContestPlacements,
    )
    .map((row) => row.cell);
  const robust = existenceInEveryCell && cellsBelowParity.length === 0;

  const stackingRate = gridRange(
    rows.map((row) => row.stacking.stackingRate),
    defaultRow.stacking.stackingRate,
  );
  const meanStackDepth = gridRange(
    rows.map((row) => row.stacking.meanStackDepth),
    defaultRow.stacking.meanStackDepth,
  );
  const contestStacks = gridRange(
    rows.map((row) => row.stacking.contestStacks),
    defaultRow.stacking.contestStacks,
  );
  const deepContestPlacements = gridRange(
    rows.map((row) => row.stacking.deepContestPlacements),
    defaultRow.stacking.deepContestPlacements,
  );

  const cellCount = rows.length;
  const defaultReading =
    `stacking rate ${verdictPct(defaultRow.stacking.stackingRate)}, ` +
    `${defaultRow.stacking.deepContestPlacements} deep-contest placements`;
  const statement = robust
    ? `The stacking/trigger finding is weight-robust under ${mechanic}: all ${cellCount} declared ` +
      `grid cells form player stacks (stacking rate ${verdictPct(stackingRate.min)}-${verdictPct(stackingRate.max)}, ` +
      `mean stack depth ${meanStackDepth.min.toFixed(2)}-${meanStackDepth.max.toFixed(2)}) and produce ` +
      `deep-contest hits (${deepContestPlacements.min}-${deepContestPlacements.max}), and every cell stays ` +
      `within the declared parity band of ${verdictPct(WEIGHT_SENSITIVITY_PARITY_FACTOR)} of the default's ` +
      `figures. The declared default vector sits inside that range (${defaultReading}).`
    : existenceInEveryCell
      ? `The stacking/trigger finding exists in every one of the ${cellCount} declared grid cells under ` +
        `${mechanic} (every cell forms player stacks and produces deep-contest hits), but its magnitude is ` +
        `materially weight-dependent: stacking rate spans ${verdictPct(stackingRate.min)}-${verdictPct(stackingRate.max)} ` +
        `and deep-contest placements span ${deepContestPlacements.min}-${deepContestPlacements.max}, and ` +
        `${cellsBelowParity.length} cell(s) (${cellsBelowParity.join(', ')}) fall below the declared parity band of ` +
        `${verdictPct(WEIGHT_SENSITIVITY_PARITY_FACTOR)} of the default cell (${defaultReading}). No cell is ` +
        'preferred; the default is one cell among the grid.'
      : `The stacking/trigger finding is materially weight-dependent under ${mechanic}: stacking rate spans ` +
        `${verdictPct(stackingRate.min)}-${verdictPct(stackingRate.max)} and deep-contest placements span ` +
        `${deepContestPlacements.min}-${deepContestPlacements.max} across the ${cellCount} declared cells; ` +
        (cellsWithoutStacking.length === 0
          ? 'every cell forms a player stack, but '
          : `${cellsWithoutStacking.length} cell(s) form no player stack (${cellsWithoutStacking.join(', ')}) and `) +
        (cellsWithoutTriggerHits.length === 0
          ? 'every cell produces a deep-contest hit.'
          : `${cellsWithoutTriggerHits.length} cell(s) produce no deep-contest hit (${cellsWithoutTriggerHits.join(', ')}).`) +
        ` The declared default cell (${defaultReading}) is one cell among the ${cellCount}, not a chosen one.`;

  const reproductionSeeds = results[0]?.sweep.seeds.slice(0, REPRODUCTION_SUB_BATCH) ?? [];
  const reproductionCells: WeightSensitivityReproduction[] = results.map(({ cell, sweep }) => ({
    cell: cell.id,
    matches: sweep.summaries.slice(0, REPRODUCTION_SUB_BATCH).map(matchDigest),
  }));

  return {
    generatedAt: new Date().toISOString(),
    baseCommit: baseCommit(),
    mode: 'weight-sensitivity',
    mechanic,
    mechanicSelection: {
      source: 'build-resolved',
      variable: 'VITE_RISING_PROGRESSION_MECHANIC',
    },
    generation: {
      script: 'scripts/rising-cadence-report.ts',
      command: weightSensitivityReproduceCommand(options, mechanic),
      ruleset: {
        progressionMechanic: mechanic,
        supportSweep: getFaceOffSupportSweep(),
        timelineVictory: getTimelineVictory(),
        ...(options.faceOffVpPerStrength !== undefined
          && options.faceOffVpPerStrength !== FACE_OFF_VP_PER_STRENGTH
          ? { faceOffVpPerStrength: options.faceOffVpPerStrength }
          : {}),
        ...(options.disposalPolicy != null
          ? { disposalPolicy: options.disposalPolicy }
          : {}),
      },
    },
    seeds: options.seeds,
    seedPrefix: options.seedPrefix,
    playerPolicy: 'strategic',
    deepStackThreshold: options.deepStackThreshold,
    slotZeroContestWeight: options.slotZeroWeight,
    defaults: { ...DEFAULT_STRATEGIC_PLAYER_WEIGHTS },
    grid: {
      declaredIn: 'scripts/rising-cadence-report.ts',
      weights: [...STRATEGIC_WEIGHT_NAMES],
      factors: [...STRATEGIC_WEIGHT_SENSITIVITY_FACTORS],
      cells: cellCount,
    },
    rows,
    verdict: {
      robust,
      existenceInEveryCell,
      parityFactor: WEIGHT_SENSITIVITY_PARITY_FACTOR,
      cellsWithoutStacking,
      cellsWithoutTriggerHits,
      cellsBelowParity,
      stackingRate,
      meanStackDepth,
      contestStacks,
      deepContestPlacements,
      statement,
    },
    reproduction: { seeds: reproductionSeeds, cells: reproductionCells },
  };
}

/**
 * The exact command that regenerates a weight sensitivity payload
 * (RISE-0MW3N3N95008SJ0O AC2).
 *
 * Reconstructed from the parsed options and the mechanic read back from the
 * matches, exactly as {@link reproduceCommand} is, so the committed table names
 * the command that produced it.
 */
export function weightSensitivityReproduceCommand(
  options: ReportOptions,
  mechanic: ProgressionMechanic,
): string {
  const parts = [
    ...rulesetCommandPrefix(mechanic),
    `--seeds ${options.seeds}`,
    `--seed-prefix ${options.seedPrefix}`,
    '--player-policy strategic',
    '--weight-sensitivity',
  ];
  if (options.deepStackThreshold !== DEEP_STACK_THRESHOLD) {
    parts.push(`--deep-stack-threshold ${options.deepStackThreshold}`);
  }
  if (options.slotZeroWeight !== SLOT_ZERO_CONTEST_WEIGHT) {
    parts.push(`--slot-zero-weight ${options.slotZeroWeight}`);
  }
  if (
    options.faceOffVpPerStrength !== undefined
    && options.faceOffVpPerStrength !== FACE_OFF_VP_PER_STRENGTH
  ) {
    parts.push(`--face-off-vp-per-strength ${options.faceOffVpPerStrength}`);
  }
  if (options.disposalPolicy != null) {
    parts.push(`--disposal-policy ${options.disposalPolicy}`);
  }
  if (options.onePly) {
    parts.push('--one-ply');
  }
  if (options.writeDir !== null) {
    parts.push(`--write ${options.writeDir}`);
  }
  return parts.join(' ');
}

/**
 * Run the declared weight sensitivity grid on the committed seed batch.
 *
 * One sweep per cell, all on the same seeds, the same reference player and the
 * same ruleset, so the only thing that differs between cells is the one weight
 * the cell varies. The mechanic is the build-resolved one, exactly as the
 * cadence report measures it.
 *
 * @param options The parsed CLI options.
 * @returns The generated sensitivity payload.
 */
export function runWeightSensitivity(options: ReportOptions): WeightSensitivityReport {
  if (options.playerPolicy !== 'strategic') {
    throw new Error(
      '--weight-sensitivity measures the strategic player\'s declared weights; ' +
        `it cannot run with --player-policy ${options.playerPolicy}`,
    );
  }
  if (options.compare || options.triggerCompanion) {
    throw new Error(
      '--weight-sensitivity is exclusive with --compare and --trigger-companion: ' +
        'those readings do not apply to the weight grid',
    );
  }
  if (options.slotZeroWeightCandidates.length > 0) {
    throw new Error(
      '--weight-sensitivity is exclusive with --slot-zero-weights: the grid varies ' +
        'the player\'s weights, one at a time',
    );
  }
  const seeds = sweepSeeds(options.seeds, options.seedPrefix);
  const adversaryOptions = {
    slotZeroContestWeight: options.slotZeroWeight,
    deepStackThreshold: options.deepStackThreshold,
    ...(options.onePly ? { searched: false } : {}),
  } as const;
  const results = weightSensitivityCells().map((cell) => ({
    cell,
    sweep: runHeadlessSweepParallel(seeds, {
      playerPolicy: 'strategic',
      playerWeights: cellWeightOverride(cell),
      adversaryOptions,
      ...retuneHarnessOptions(options),
    }),
  }));
  const mechanics = new Set(results.map((result) => result.sweep.cadence.mechanic));
  const mechanic = results[0]?.sweep.cadence.mechanic;
  if (
    mechanics.size !== 1 ||
    mechanic === undefined ||
    mechanic === 'mixed' ||
    mechanic === 'none'
  ) {
    throw new Error(
      `the weight sensitivity grid played no single mechanic (saw ${[...mechanics].join(', ')}); ` +
        'refusing to write a table that cannot name what it measured',
    );
  }
  return buildWeightSensitivityReport(mechanic, results, options);
}

/** Render the weight sensitivity payload as Markdown (RISE-0MW3N3N95008SJ0O). */
export function renderWeightSensitivityMarkdown(
  report: WeightSensitivityReport,
): string {
  const pct = (value: number) => verdictPct(value);
  const factorLabel = (factor: number) => `x${factor}`;
  const verdictLabel = report.verdict.robust
    ? '**weight-robust**'
    : '**materially weight-dependent**';
  // Per-weight table: the default value and the value each declared factor yields.
  const weightRows = report.grid.weights.map((weight) => {
    const values = report.grid.factors.map((factor) => {
      const cellId = `${weight}x${factor}`;
      const row = report.rows.find((candidate) => candidate.cell === cellId);
      return row === undefined ? '-' : String(row.weights[weight]);
    });
    return `| \`${weight}\` | ${report.defaults[weight]} | ${values.join(' | ')} |`;
  });
  const rowLines = report.rows.map((row) => {
    const changed = row.weight === null ? 'default vector' : `\`${row.weight}\``;
    const value = row.weight === null ? '-' : String(row.weights[row.weight]);
    return (
      `| ${row.cell}${row.isDefault ? ' (**default**)' : ''} | ${changed} | ${factorLabel(row.factor)} | ${value} | ` +
      `${pct(row.stacking.stackingRate)} | ${row.stacking.meanStackDepth.toFixed(2)} | ${row.stacking.maxStackDepth} | ` +
      `${row.stacking.contestStacks} | ${row.stacking.deepContestPlacements} | ${pct(row.outcomes.winRate)} |`
    );
  });

  return [
    '# Strategic-player weight sensitivity sweep',
    '',
    `Generated ${report.generatedAt} from base commit \`${report.baseCommit}\` by \`scripts/rising-cadence-report.ts\`.`,
    '',
    '## Sample',
    '',
    `- Seeds: **${report.seeds}** (\`${report.seedPrefix}-0\` … \`${report.seedPrefix}-${report.seeds - 1}\`)`,
    `- Mechanic measured: **${report.mechanic}** (build-resolved by \`${report.mechanicSelection.variable}\`)`,
    `- Player policy: **${report.playerPolicy}** (the only policy the declared weights belong to)`,
    `- Deep-stack threshold: **${report.deepStackThreshold}**`,
    `- Slot-0 contest weight: **${report.slotZeroContestWeight}**`,
    `- Grid: **${report.grid.cells} cells** — the declared default vector plus each of the ${report.grid.weights.length} weights at ${report.grid.factors.map(factorLabel).join(' and ')} of its default, one weight at a time (declared in \`${report.grid.declaredIn}\`)`,
    `- Reproduce: \`${report.generation.command}\``,
    `- Reproduction sub-batch: ${report.reproduction.seeds.map((seed) => `\`${seed}\``).join(', ')} (the committed per-cell, per-seed figures are in the \`reproduction\` payload block)`,
    '',
    '## Declared default weight vector',
    '',
    'The grid is swept around the vector the harness ships. It is identified here so',
    'the table can be read against the weights the headline batch used; **no weight is',
    'changed by this sweep**.',
    '',
    `| Weight | Default | ${report.grid.factors.map(factorLabel).join(' | ')} |`,
    `| --- | --- | ${report.grid.factors.map(() => '---').join(' | ')} |`,
    ...weightRows,
    '',
    '## Method',
    '',
    'Every cell re-runs the **same** committed seed batch, with the same reference',
    'player and ruleset, and differs from the default only in the one weight the cell',
    'names: the other weights stay at their declared defaults. The grid is declared',
    'in the measure script (never in `src/`), and it is reported **whole** — no cell is',
    'selected, ranked or preferred because it produces more trigger hits.',
    '',
    `## Sensitivity grid (${report.mechanic}, ${report.seeds} seeds)`,
    '',
    '| Cell | Changed weight | Factor | Value | Stacking rate | Mean stack depth | Max stack depth | Contest stacks | Deep-contest placements | Player win rate |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rowLines,
    '',
    '## Weight robustness of the stacking/trigger finding',
    '',
    `- Verdict: ${verdictLabel}`,
    `- Stacking rate across the grid: ${pct(report.verdict.stackingRate.min)}–${pct(report.verdict.stackingRate.max)} (declared default ${pct(report.verdict.stackingRate.default)})`,
    `- Mean player stack depth across the grid: ${report.verdict.meanStackDepth.min.toFixed(2)}–${report.verdict.meanStackDepth.max.toFixed(2)} (declared default ${report.verdict.meanStackDepth.default.toFixed(2)})`,
    `- Contest stacks across the grid: ${report.verdict.contestStacks.min}–${report.verdict.contestStacks.max} (declared default ${report.verdict.contestStacks.default})`,
    `- Deep-contest placements across the grid: ${report.verdict.deepContestPlacements.min}–${report.verdict.deepContestPlacements.max} (declared default ${report.verdict.deepContestPlacements.default})`,
    `- Existence in every cell (every cell stacks and fires): ${report.verdict.existenceInEveryCell ? 'yes' : 'no'}`,
    `- Declared parity band: a cell is at parity when its stacking rate and trigger-hit count are each at least ${pct(report.verdict.parityFactor)} of the default cell's`,
    `- Cells below the parity band: ${report.verdict.cellsBelowParity.length === 0 ? '— (none)' : report.verdict.cellsBelowParity.join(', ')}`,
    `- Cells with no player stacking: ${report.verdict.cellsWithoutStacking.length === 0 ? '— (none)' : report.verdict.cellsWithoutStacking.join(', ')}`,
    `- Cells with no deep-contest placement: ${report.verdict.cellsWithoutTriggerHits.length === 0 ? '— (none)' : report.verdict.cellsWithoutTriggerHits.join(', ')}`,
    '',
    report.verdict.statement,
    '',
    '> **No weight is selected from this table.** Each term is varied one at a time',
    '> around its declared default precisely so the finding can be attributed to the',
    '> game\'s arithmetic rather than to a hand-picked vector; the cell with the most',
    '> hits is not preferred, and no default weight, rule or threshold changes here',
    '> (RISE-0MW3N3N95008SJ0O AC4).',
    '',
    '## Traceability',
    '',
    '- **RISE-0MW3N3N95008SJ0O** — weight sensitivity sweep of the strategic scorer (this table).',
    '- **RISE-0MW3GUJUA000XKGB** — parent: the strategic reference player; the weights are declared, not tuned to produce hits, and are sensitivity-swept.',
    '',
    'MEASUREMENT-ONLY: this sweep changes no rule and no weight; a retune is a separate work item.',
    '',
  ].join('\n');
}

export function main(): void {
  const options = parseArgs(process.argv.slice(2));
  // `--weight-sensitivity` is its own report mode (RISE-0MW3N3N95008SJ0O): the
  // same committed batch measured once per declared grid cell instead of a
  // cadence report. It is dispatched before any cadence sweep runs.
  if (options.weightSensitivity) {
    const report = runWeightSensitivity(options);
    writeWeightSensitivityReport(report, options);
    if (options.json) {
      console.log(JSON.stringify(report, null, 2));
      return;
    }
    console.log(renderWeightSensitivityMarkdown(report));
    return;
  }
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
    denialThreshold: options.denialThreshold,
    denialEnemyStackWeight: options.denialEnemyStackWeight,
    denialSupportWeight: options.denialSupportWeight,
    denialCommitCostWeight: options.denialCommitCostWeight,
    followUpHeldCertainty: options.followUpCertainty,
    ...(options.onePly ? { searched: false } : {}),
  } as const;
  const sweepStartedAt = performance.now();
  const sweep = runHeadlessSweepParallel(seeds, {
    playerPolicy: options.playerPolicy,
    playerWeights: options.playerWeightOverrides,
    adversaryOptions,
    ...retuneHarnessOptions(options),
  });
  const sweepMs = Math.round((performance.now() - sweepStartedAt) * 100) / 100;
  // The armed/disarmed comparison runs the **same** seeds with the trigger
  // disarmed, at a threshold above every player stack the armed batch left
  // behind (RISE-0MW3N3LMI0081XZ7 AC2). The threshold is derived, never
  // hand-picked, so it is provably above this batch's deepest reachable stack.
  const triggerCompanionSweep = options.triggerCompanion
    ? runHeadlessSweepParallel(seeds, {
        playerPolicy: options.playerPolicy,
        playerWeights: options.playerWeightOverrides,
        adversaryOptions: {
          ...adversaryOptions,
          // Above every *reachable* stack, not just this batch's observed
          // maximum: the disarmed run can leave deeper stacks behind than the
          // armed one, and the trigger must be provably unable to fire there.
          deepStackThreshold: MAX_REACHABLE_PLAYER_STACK_DEPTH + 1,
        },
        ...retuneHarnessOptions(options),
      })
    : null;
  // `--compare` sweeps every selectable mechanic on the same batch so the report
  // carries the like-for-like per-mechanic comparison (AC2). The selectable list
  // holds one value after the `instantFaceOff` retirement, and the retired
  // mechanic's committed reports are never regenerated.
  const companionSweeps = options.compare
    ? [...PROGRESSION_MECHANICS]
        .filter((mechanic) => mechanic !== sweep.cadence.mechanic)
        .map((mechanic) =>
          runHeadlessSweepParallel(seeds, {
            mechanic,
            playerPolicy: options.playerPolicy,
            playerWeights: options.playerWeightOverrides,
            adversaryOptions,
            ...retuneHarnessOptions(options),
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
        : runHeadlessSweepParallel(seeds, {
          playerPolicy: options.playerPolicy,
          playerWeights: options.playerWeightOverrides,
          adversaryOptions: { ...adversaryOptions, slotZeroContestWeight: weight },
          ...retuneHarnessOptions(options),
        }),
  }));
  const report = buildReport(sweep, options, companionSweeps, weightSweeps, triggerCompanionSweep, {
    sweepMs,
    matches: sweep.matches,
    seeds: options.seeds,
    machine: currentMachine(),
  });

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

/**
 * Write the weight sensitivity payload and its Markdown twin beside it.
 *
 * A directory `--write` target receives `weight-sensitivity.{json,md}`; a target
 * ending in `.md` is the markdown file itself, with its machine-readable twin
 * beside it — the same convention the cadence report uses for a single-file
 * sweep, under its own file name so a cadence report can never be overwritten.
 */
function writeWeightSensitivityReport(
  report: WeightSensitivityReport,
  options: ReportOptions,
): void {
  if (options.writeDir === null) {
    return;
  }
  const json = `${JSON.stringify(report, null, 2)}\n`;
  const markdown = renderWeightSensitivityMarkdown(report);
  if (options.writeDir.endsWith('.md')) {
    mkdirSync(dirname(options.writeDir), { recursive: true });
    writeFileSync(options.writeDir, markdown, 'utf8');
    writeFileSync(options.writeDir.replace(/\.md$/, '.json'), json, 'utf8');
    return;
  }
  mkdirSync(options.writeDir, { recursive: true });
  writeFileSync(join(options.writeDir, 'weight-sensitivity.json'), json, 'utf8');
  writeFileSync(join(options.writeDir, 'weight-sensitivity.md'), markdown, 'utf8');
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
