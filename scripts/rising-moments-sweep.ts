/**
 * Key-moments 1–2 strength-range balance sweep (RISE-0MWJ74OJI001RR53).
 *
 * Measures the five balance considerations `docs/key-moments-design.md` names
 * for the shipped key-moments mechanic, on one committed seed batch, by running
 * **two arms over identical seeds**:
 *
 * - **baseline arm** — figure-only decks, the historical reference player
 *   (no moments anywhere), which is the committed `rising-sweep` baseline;
 * - **moments arm** — both sides' composed draw streams include their moments
 *   decks, the shipped moment-aware adversary plays its moments, and the
 *   reference player plays its own moments through the gated `playerMoments`
 *   harness seam.
 *
 * The report compares the arms before/after for:
 *
 * 1. **Tie / mutual-destruction** — face-off tie rate, the totals distribution
 *    and the margin histogram (so a `+N` clustering totals on equal values is
 *    visible as a fatter zero bucket).
 * 2. **Attrition and attenuation** — mean attrition damage (the losing stack's
 *    summed base strength a win pays), mean loser-attenuation budget (the
 *    winning stack's summed base strength a loss absorbs) and the removal rate.
 * 3. **VP inflation and removal** — the average VP conceded by reduced adversary
 *    figures vs unreduced ones, and the removal rate of `−N` reductions.
 * 4. **Adversary fairness** — the adversary's own moment-play counts and the
 *    targets it chose (by side **and** by target figure), the reference
 *    player's counterpart figures, both sides' win rates and the outcome mix
 *    vs the baseline arm.
 *
 * Reproduce:
 *
 * ```bash
 * VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff \
 *   npx vite-node --script scripts/rising-moments-sweep.ts --seeds 250 \
 *   --write docs/balance/rising-sweep-250-key-moments
 * ```
 *
 * The committed payload was measured before the retire **advantage gate**
 * (RISE-0MX0IGODG009WP74) shipped, so its documented command adds
 * `--retire-advantage-threshold 0` to reproduce those figures. Omit the flag to
 * measure the shipped gate.
 *
 * Measurement only — this script changes no rule.
 */
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { ADVERSARIES, MOMENT_CARDS, type Seed } from '../src/TheRisingContent';
import {
  composeDrawStream,
  createAdversaryDeck,
  createSpiritDrawDeck,
} from '../src/TheRisingState';
import {
  getProgressionMechanic,
  type ProgressionMechanic,
} from '../src/TheRisingProgression';
import {
  runHeadlessMatch,
  sweepSeeds,
  type HeadlessMatchSummary,
  type MomentPlayRecord,
  type PlayerPolicy,
} from '../tests/the-rising/risingMatchHarness';
import { runSeedChunksParallel } from './rising-sweep-parallel';

/** How many seeds the committed batch holds (the established sweep batch). */
export const DEFAULT_SWEEP_SEEDS = 250;
/** The committed seed prefix — the same `rising-sweep` batch as the baseline. */
export const DEFAULT_SWEEP_SEED_PREFIX = 'rising-sweep';
/** How many seeds the payload records per-match for in-process reproduction. */
export const SWEEP_REPRODUCTION_SUB_BATCH = 3;

/** The measured mechanic: always the build-resolved one, like the cadence report. */
const MECHANIC: ProgressionMechanic = getProgressionMechanic();

/** The player's own moments deck: the shipped `side: 'spirit'` cards. */
export function playerMomentIds(): readonly string[] {
  return MOMENT_CARDS.filter((moment) => moment.side === 'spirit').map(
    (moment) => moment.id,
  );
}

/** The adversary's own moments deck: the shipped `side: 'adversary'` cards. */
export function adversaryMomentIds(): readonly string[] {
  return MOMENT_CARDS.filter((moment) => moment.side === 'adversary').map(
    (moment) => moment.id,
  );
}

/** The composed player draw stream for one seed (figures + the player's moments). */
export function composePlayerMomentDeck(seed: Seed): readonly string[] {
  return composeDrawStream(createSpiritDrawDeck(seed), playerMomentIds(), seed);
}

/** The composed adversary draw stream for one seed (figures + the adversary's moments). */
export function composeAdversaryMomentDeck(seed: Seed): readonly string[] {
  return composeDrawStream(
    createAdversaryDeck(seed, ADVERSARIES),
    adversaryMomentIds(),
    seed,
  );
}

interface SweepOptions {
  readonly seeds: number;
  readonly seedPrefix: string;
  readonly playerPolicy: PlayerPolicy;
  readonly writeDir: string | null;
  readonly json: boolean;
  readonly decision: string | null;
  /**
   * The harness retire-advantage gate pin, or `null` for the shipped default.
   *
   * `0` pins the gate off — the documented reproduction pin for the committed
   * historical payload, measured before RISE-0MX0IGODG009WP74 shipped the gate.
   */
  readonly retireAdvantageThreshold: number | null;
  /**
   * Whether to reproduce the frozen one-ply adversary before-baseline
   * (`AdversaryTurnOptions.searched: false`); see the cadence report's
   * `--one-ply` option.
   */
  readonly onePly: boolean;
}

function parseArgs(argv: readonly string[]): SweepOptions {
  let seeds = DEFAULT_SWEEP_SEEDS;
  let seedPrefix = DEFAULT_SWEEP_SEED_PREFIX;
  let playerPolicy: PlayerPolicy = 'strategic';
  let writeDir: string | null = null;
  let json = false;
  let decision: string | null = null;
  let retireAdvantageThreshold: number | null = null;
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
    } else if (arg === '--player-policy') {
      const next = argv[index + 1];
      if (next !== 'strategic' && next !== 'legacy-single' && next !== 'stack-max') {
        throw new Error(
          `--player-policy expects one of "strategic", "legacy-single" or "stack-max", got "${next ?? ''}"`,
        );
      }
      playerPolicy = next;
      index += 1;
    } else if (arg === '--write') {
      writeDir = argv[index + 1] ?? null;
      index += 1;
    } else if (arg === '--decision') {
      decision = argv[index + 1] ?? null;
      index += 1;
    } else if (arg === '--retire-advantage-threshold') {
      const next = Number(argv[index + 1]);
      if (!Number.isFinite(next) || next < 0) {
        throw new Error(
          `--retire-advantage-threshold expects a non-negative number, got "${argv[index + 1]}"`,
        );
      }
      retireAdvantageThreshold = next;
      index += 1;
    } else if (arg === '--json') {
      json = true;
    } else if (arg === '--one-ply') {
      onePly = true;
    }
  }
  return {
    seeds,
    seedPrefix,
    playerPolicy,
    writeDir,
    json,
    decision,
    retireAdvantageThreshold,
    onePly,
  };
}

/** The adversary-policy override that pins the retire-advantage gate, if any. */
function adversaryGateOption(
  options: SweepOptions,
): { retireAdvantageThreshold?: number; searched?: false } {
  return {
    ...(options.retireAdvantageThreshold === null
      ? {}
      : { retireAdvantageThreshold: options.retireAdvantageThreshold }),
    ...(options.onePly ? { searched: false as const } : {}),
  };
}

/** Run the figure-only baseline arm for one seed. */
export function runBaselineArm(seed: Seed, options: SweepOptions): HeadlessMatchSummary {
  return runHeadlessMatch(seed, {
    playerPolicy: options.playerPolicy,
    adversaryOptions: adversaryGateOption(options),
  });
}

/** Run the moments arm for one seed: composed decks, both sides play moments. */
export function runMomentsArm(seed: Seed, options: SweepOptions): HeadlessMatchSummary {
  return runHeadlessMatch(seed, {
    playerPolicy: options.playerPolicy,
    playerMoments: true,
    drawDeck: composePlayerMomentDeck(seed),
    adversaryDeck: composeAdversaryMomentDeck(seed),
    adversaryOptions: adversaryGateOption(options),
  });
}

/** Round to four decimals for a stable committed payload. */
function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function mean(total: number, count: number): number {
  return count === 0 ? 0 : round4(total / count);
}

/** One arm's folded figures. */
/** One target figure the side's moments landed on, with the play count. */
export interface TargetFigureCount {
  readonly figureId: string;
  readonly count: number;
}

/** One moment card the side played, with the play count. */
export interface PlayedMomentCount {
  readonly momentId: string;
  readonly count: number;
}

/**
 * One side's moment use: how often it played, the side each play landed on, the
 * polarity mix and the exact targets/cards it chose (RISE-0MWJ74OJI001RR53).
 *
 * Recorded per side so the **adversary's own** moment targets are measurable,
 * not just a both-sides aggregate that hides which policy chose what.
 */
export interface MomentSideBreakdown {
  readonly plays: number;
  readonly targets: { readonly spiritSide: number; readonly adversarySide: number };
  readonly byPolarity: { readonly single: number; readonly twoPerson: number };
  readonly targetFigures: readonly TargetFigureCount[];
  readonly momentCards: readonly PlayedMomentCount[];
}

interface ArmFigures {
  readonly matches: number;
  readonly outcomes: {
    readonly playerWins: number;
    readonly adversaryWins: number;
    readonly ties: number;
    readonly playerWinRate: number;
    readonly adversaryWinRate: number;
    readonly averagePlayerVp: number;
    readonly averageAdversaryVp: number;
    readonly vpSpread: number;
  };
  readonly faceOffs: {
    readonly total: number;
    readonly ties: number;
    readonly tieRate: number;
    readonly meanPlayerTotal: number;
    readonly meanAdversaryTotal: number;
    readonly meanWinningMargin: number;
    /** Face-offs bucketed by |playerTotal − adversaryTotal|: 0, 1, 2, 3+. */
    readonly marginHistogram: {
      readonly exactTie: number;
      readonly one: number;
      readonly two: number;
      readonly threeOrMore: number;
    };
    readonly wins: number;
    readonly meanAttritionDamage: number;
    readonly meanAttenuationBudget: number;
    readonly totalRemoved: number;
    readonly meanRemovedPerFaceOff: number;
    readonly removalsBySide: { readonly player: number; readonly adversary: number };
  };
  readonly moments: {
    readonly playerFires: number;
    readonly adversaryFires: number;
    readonly byPolarity: { readonly single: number; readonly twoPerson: number };
    readonly negativeReductions: number;
    readonly negativeRemovals: number;
    readonly negativeRemovalRate: number;
    readonly targets: { readonly spiritSide: number; readonly adversarySide: number };
    /** The reference player's own moment use and chosen targets. */
    readonly player: MomentSideBreakdown;
    /** The adversary's own moment use and chosen targets. */
    readonly adversary: MomentSideBreakdown;
  };
  readonly reducedLossVp: {
    readonly reducedAdversaryLosses: number;
    readonly averageVpConcededByReducedAdversary: number;
    readonly unreducedAdversaryLosses: number;
    readonly averageVpConcededByUnreducedAdversary: number;
  };
  readonly deadEnds: {
    readonly maskedStallMatches: number;
    readonly stuck: number;
    readonly turnCap: number;
    readonly illegalTransitionSeeds: readonly Seed[];
  };
}

/** Rank a count map by descending count, then key, for a stable payload. */
function rankCounts(map: Map<string, number>): readonly (readonly [string, number])[] {
  return [...map.entries()].sort(
    (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0),
  );
}

/** Fold one side's moment plays into its own breakdown. */
function momentSideBreakdown(
  plays: readonly MomentPlayRecord[],
): MomentSideBreakdown {
  const targetFigures = new Map<string, number>();
  const momentCards = new Map<string, number>();
  for (const play of plays) {
    targetFigures.set(play.targetFigureId, (targetFigures.get(play.targetFigureId) ?? 0) + 1);
    momentCards.set(play.momentId, (momentCards.get(play.momentId) ?? 0) + 1);
  }
  return {
    plays: plays.length,
    targets: {
      spiritSide: plays.filter((play) => play.targetSide === 'spirit').length,
      adversarySide: plays.filter((play) => play.targetSide === 'adversary').length,
    },
    byPolarity: {
      single: plays.filter((play) => play.polarity === 'single').length,
      twoPerson: plays.filter((play) => play.polarity === 'two-person').length,
    },
    targetFigures: rankCounts(targetFigures).map(([figureId, count]) => ({ figureId, count })),
    momentCards: rankCounts(momentCards).map(([momentId, count]) => ({ momentId, count })),
  };
}

/** Fold one arm's summaries into its figures. */
function aggregateArm(summaries: readonly HeadlessMatchSummary[]): ArmFigures {
  const matches = summaries.length;
  const playerWins = summaries.filter((summary) => summary.outcome.winner === 'player').length;
  const ties = summaries.filter((summary) => summary.outcome.tie).length;
  const adversaryWins = matches - playerWins;
  const sumVp = (side: 'player' | 'adversary'): number =>
    summaries.reduce((total, summary) => total + summary[side === 'player' ? 'playerVp' : 'adversaryVp'], 0);
  const averagePlayerVp = mean(sumVp('player'), matches);
  const averageAdversaryVp = mean(sumVp('adversary'), matches);

  let faceOffs = 0;
  let faceOffTies = 0;
  let playerTotalSum = 0;
  let adversaryTotalSum = 0;
  let marginSum = 0;
  let wins = 0;
  let attritionDamageSum = 0;
  let attenuationBudgetSum = 0;
  let totalRemoved = 0;
  let removedPlayer = 0;
  let removedAdversary = 0;
  const marginHistogram = { exactTie: 0, one: 0, two: 0, threeOrMore: 0 };

  for (const summary of summaries) {
    for (const record of summary.faceOffs) {
      faceOffs += 1;
      playerTotalSum += record.playerTotal;
      adversaryTotalSum += record.adversaryTotal;
      const margin = Math.abs(record.playerTotal - record.adversaryTotal);
      marginSum += margin;
      if (margin === 0) marginHistogram.exactTie += 1;
      else if (margin === 1) marginHistogram.one += 1;
      else if (margin === 2) marginHistogram.two += 1;
      else marginHistogram.threeOrMore += 1;
      if (record.outcome === 'tie') {
        faceOffTies += 1;
      } else if (record.winner !== null) {
        // A genuine win: the winner pays attrition (the loser's summed base
        // strength) and the loser absorbs loser attenuation (the winner's
        // summed base strength). Read the members the resolver recorded.
        wins += 1;
        const loserMembers =
          record.loser === 'player' ? record.playerMembers : record.adversaryMembers;
        const winnerMembers =
          record.winner === 'player' ? record.playerMembers : record.adversaryMembers;
        attritionDamageSum += loserMembers.reduce((total, member) => total + member.strength, 0);
        attenuationBudgetSum += winnerMembers.reduce((total, member) => total + member.strength, 0);
      }
      totalRemoved += record.removedCardIds.length;
      removedPlayer += record.playerMembers.filter((member) =>
        record.removedCardIds.includes(member.cardId),
      ).length;
      removedAdversary += record.adversaryMembers.filter((member) =>
        record.removedCardIds.includes(member.cardId),
      ).length;
    }
  }

  const playerPlays = summaries.flatMap((summary) => summary.playerMomentPlays);
  const adversaryPlays = summaries.flatMap((summary) => summary.momentPlays);
  const playerFires = playerPlays.length;
  const adversaryFires = adversaryPlays.length;
  const allPlays = [...playerPlays, ...adversaryPlays];
  const negativePlays = allPlays.filter((play) => play.signedValue < 0);
  const negativeRemovals = negativePlays.filter((play) => play.removedFigure).length;

  // VP conceded by **reduced adversary** figures vs unreduced ones. A figure is
  // "reduced" when the player played a `-N` moment on it earlier in the match
  // (the moment records name the target); the VP it concedes is the player VP a
  // face-off awards when the adversary's `loserCardId` is that figure.
  let reducedAdversaryLosses = 0;
  let reducedAdversaryVp = 0;
  let unreducedAdversaryLosses = 0;
  let unreducedAdversaryVp = 0;
  for (const summary of summaries) {
    const reducedAdversaryIds = new Set(
      summary.playerMomentPlays
        .filter((play) => play.targetSide === 'adversary' && play.signedValue < 0)
        .map((play) => play.targetFigureId),
    );
    for (const record of summary.faceOffs) {
      if (record.loser !== 'adversary' || record.loserCardId === null) {
        continue;
      }
      if (reducedAdversaryIds.has(record.loserCardId)) {
        reducedAdversaryLosses += 1;
        reducedAdversaryVp += record.playerVp;
      } else {
        unreducedAdversaryLosses += 1;
        unreducedAdversaryVp += record.playerVp;
      }
    }
  }

  return {
    matches,
    outcomes: {
      playerWins,
      adversaryWins,
      ties,
      playerWinRate: round4(matches === 0 ? 0 : playerWins / matches),
      adversaryWinRate: round4(matches === 0 ? 0 : adversaryWins / matches),
      averagePlayerVp,
      averageAdversaryVp,
      vpSpread: round4(averagePlayerVp - averageAdversaryVp),
    },
    faceOffs: {
      total: faceOffs,
      ties: faceOffTies,
      tieRate: round4(faceOffs === 0 ? 0 : faceOffTies / faceOffs),
      meanPlayerTotal: mean(playerTotalSum, faceOffs),
      meanAdversaryTotal: mean(adversaryTotalSum, faceOffs),
      meanWinningMargin: mean(marginSum, faceOffs),
      marginHistogram,
      wins,
      meanAttritionDamage: mean(attritionDamageSum, wins),
      meanAttenuationBudget: mean(attenuationBudgetSum, wins),
      totalRemoved,
      meanRemovedPerFaceOff: mean(totalRemoved, faceOffs),
      removalsBySide: { player: removedPlayer, adversary: removedAdversary },
    },
    moments: {
      playerFires,
      adversaryFires,
      byPolarity: {
        single: allPlays.filter((play) => play.polarity === 'single').length,
        twoPerson: allPlays.filter((play) => play.polarity === 'two-person').length,
      },
      negativeReductions: negativePlays.length,
      negativeRemovals,
      negativeRemovalRate: round4(negativePlays.length === 0 ? 0 : negativeRemovals / negativePlays.length),
      targets: {
        spiritSide: allPlays.filter((play) => play.targetSide === 'spirit').length,
        adversarySide: allPlays.filter((play) => play.targetSide === 'adversary').length,
      },
      player: momentSideBreakdown(playerPlays),
      adversary: momentSideBreakdown(adversaryPlays),
    },
    reducedLossVp: {
      reducedAdversaryLosses,
      averageVpConcededByReducedAdversary: mean(reducedAdversaryVp, reducedAdversaryLosses),
      unreducedAdversaryLosses,
      averageVpConcededByUnreducedAdversary: mean(unreducedAdversaryVp, unreducedAdversaryLosses),
    },
    deadEnds: {
      maskedStallMatches: summaries.filter((summary) => summary.maskedStalls.length > 0).length,
      stuck: summaries.filter((summary) => summary.endReason === 'stuck').length,
      turnCap: summaries.filter((summary) => summary.endReason === 'turn-cap').length,
      illegalTransitionSeeds: summaries
        .filter((summary) => summary.illegalTransitions.length > 0)
        .map((summary) => summary.seed),
    },
  };
}

/** A clean short base commit, or `<sha>-dirty` when the tree is not clean. */
function baseCommit(): string {
  const head = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  const dirty = execSync('git status --porcelain', { encoding: 'utf8' }).trim().length > 0;
  return dirty ? `${head}-dirty` : head;
}

/** The exact command that regenerates this payload. */
export function sweepReproduceCommand(options: SweepOptions): string {
  const parts = [
    `VITE_RISING_PROGRESSION_MECHANIC=${MECHANIC}`,
    'npx vite-node --script scripts/rising-moments-sweep.ts',
    `--seeds ${options.seeds}`,
    `--seed-prefix ${options.seedPrefix}`,
    `--player-policy ${options.playerPolicy}`,
  ];
  if (options.retireAdvantageThreshold !== null) {
    parts.push(`--retire-advantage-threshold ${options.retireAdvantageThreshold}`);
  }
  if (options.onePly) {
    parts.push('--one-ply');
  }
  if (options.writeDir !== null) {
    parts.push(`--write ${options.writeDir}`);
  }
  return parts.join(' ');
}

/** One seed's stable per-match figures for in-process reproduction. */
export interface SweepMatchDigest {
  readonly arm: 'baseline' | 'moments';
  readonly seed: Seed;
  readonly turns: number;
  readonly endReason: string;
  readonly playerVp: number;
  readonly adversaryVp: number;
  readonly winner: string;
  readonly tie: boolean;
  readonly faceOffs: number;
  readonly faceOffTies: number;
  readonly playerMomentFires: number;
  readonly adversaryMomentFires: number;
  readonly cardsRemoved: number;
}

/** Fold one match summary into its reproduction digest for an arm. */
export function sweepMatchDigest(
  arm: 'baseline' | 'moments',
  summary: HeadlessMatchSummary,
): SweepMatchDigest {
  return {
    arm,
    seed: summary.seed,
    turns: summary.turns,
    endReason: summary.endReason,
    playerVp: summary.playerVp,
    adversaryVp: summary.adversaryVp,
    winner: summary.outcome.winner,
    tie: summary.outcome.tie,
    faceOffs: summary.faceOffs.length,
    faceOffTies: summary.faceOffs.filter((record) => record.outcome === 'tie').length,
    playerMomentFires: summary.playerMomentPlays.length,
    adversaryMomentFires: summary.momentPlays.length,
    cardsRemoved: summary.cardsRemoved,
  };
}

/** The machine-readable payload the report writes and the evidence spec reads. */
export function buildSweepReport(
  baselineSummaries: readonly HeadlessMatchSummary[],
  momentsSummaries: readonly HeadlessMatchSummary[],
  options: SweepOptions,
) {
  const baseline = aggregateArm(baselineSummaries);
  const moments = aggregateArm(momentsSummaries);
  const reproduction = {
    seeds: baselineSummaries.slice(0, SWEEP_REPRODUCTION_SUB_BATCH).map((summary) => summary.seed),
    policy: options.playerPolicy,
    matches: [
      ...baselineSummaries
        .slice(0, SWEEP_REPRODUCTION_SUB_BATCH)
        .map((summary) => sweepMatchDigest('baseline', summary)),
      ...momentsSummaries
        .slice(0, SWEEP_REPRODUCTION_SUB_BATCH)
        .map((summary) => sweepMatchDigest('moments', summary)),
    ],
  };
  return {
    generatedAt: new Date().toISOString(),
    baseCommit: baseCommit(),
    mechanic: MECHANIC,
    seeds: options.seeds,
    seedPrefix: options.seedPrefix,
    generation: {
      script: 'scripts/rising-moments-sweep.ts',
      command: sweepReproduceCommand(options),
    },
    // The cadence-corpus convention: a top-level `player.policy` block names
    // the reference player that measured the figures, so the committed
    // `opponent.json` label can be derived from the payload rather than asserted
    // (RISE-0MW3N3KUR003RUD6 corpus label test).
    player: { policy: options.playerPolicy },
    configuration: {
      playerPolicy: options.playerPolicy,
      baselineArm: 'figure-only decks; reference player without moments (re-run on the same seeds and tree as the baseline-drift mitigation)',
      momentsArm: 'composed figure+moment decks both sides; shipped adversary moment rung + gated reference player moment rung (win-first)',
      strengthRange: '1-2',
      perFigureCap: 1,
      playerMomentCards: playerMomentIds().length,
      adversaryMomentCards: adversaryMomentIds().length,
      // `null` means the shipped retire-advantage gate; `0` is the documented
      // reproduction pin for the pre-gate historical payload
      // (RISE-0MX0IGODG009WP74).
      retireAdvantageThreshold: options.retireAdvantageThreshold,
    },
    arms: { baseline, moments },
    comparison: {
      tieRateDelta: round4(moments.faceOffs.tieRate - baseline.faceOffs.tieRate),
      meanWinningMarginDelta: round4(
        moments.faceOffs.meanWinningMargin - baseline.faceOffs.meanWinningMargin,
      ),
      meanAttritionDamageDelta: round4(
        moments.faceOffs.meanAttritionDamage - baseline.faceOffs.meanAttritionDamage,
      ),
      meanAttenuationBudgetDelta: round4(
        moments.faceOffs.meanAttenuationBudget - baseline.faceOffs.meanAttenuationBudget,
      ),
      playerWinRateDelta: round4(moments.outcomes.playerWinRate - baseline.outcomes.playerWinRate),
      adversaryWinRateDelta: round4(
        moments.outcomes.adversaryWinRate - baseline.outcomes.adversaryWinRate,
      ),
      totalRemovedDelta: moments.faceOffs.totalRemoved - baseline.faceOffs.totalRemoved,
    },
    decision: options.decision,
    reproduction,
  };
}

type SweepReport = ReturnType<typeof buildSweepReport>;

/** Render a before/after row. */
function row(label: string, before: number | string, after: number | string): string {
  return `| ${label} | ${before} | ${after} |`;
}

/** Render a ranked count list (most-frequent first) for a Markdown bullet. */
function rankedList<T>(
  items: readonly T[],
  label: (item: T) => string,
  limit = 12,
): string {
  if (items.length === 0) {
    return '_none_';
  }
  const shown = items
    .slice(0, limit)
    .map((item) => label(item))
    .join(', ');
  return items.length > limit ? `${shown}, … and ${items.length - limit} more` : shown;
}

/** Render the payload as Markdown. */
export function renderSweepMarkdown(report: SweepReport): string {
  const pct = (value: number): string => `${(value * 100).toFixed(1)}%`;
  const b = report.arms.baseline;
  const m = report.arms.moments;
  const c = report.comparison;
  const lines: string[] = [
    '# Key-moments 1–2 strength-range balance sweep',
    '',
    `Generated ${report.generatedAt} from base commit \`${report.baseCommit}\` by \`${report.generation.script}\`.`,
    '',
    '## Sample',
    '',
    `- Seeds: **${report.seeds}** (\`${report.seedPrefix}-0\` … \`${report.seedPrefix}-${report.seeds - 1}\`)`,
    `- Mechanic measured: **${report.mechanic}** (build-resolved)`,
    `- Player policy: **${report.configuration.playerPolicy}** (the reference opponent)`,
    `- Baseline arm: ${report.configuration.baselineArm}`,
    `- Moments arm: ${report.configuration.momentsArm}`,
    `- Strength range: **${report.configuration.strengthRange}**; per-figure cap: **${report.configuration.perFigureCap}**`,
    `- Moments decks: **${report.configuration.playerMomentCards}** player cards + **${report.configuration.adversaryMomentCards}** adversary cards`,
    `- Reproduce: \`${report.generation.command}\``,
    ...(report.configuration.retireAdvantageThreshold === null
      ? [`- Retire-advantage gate: **shipped default**`]
      : [
          `- Retire-advantage gate: **pinned** (\`retireAdvantageThreshold: ${report.configuration.retireAdvantageThreshold}\`) — the reproduction pin for the committed pre-gate payload`,
        ]),
    '',
    'The baseline arm is re-run on the same seeds and tree as the moments arm, so the before/after comparison is like-for-like on this tree (the item\'s baseline-drift mitigation); it is not the historical committed clock-era baseline, whose mechanic has since changed.',
    '',
    '## 1. Tie / mutual-destruction interaction',
    '',
    '| Measure | Baseline | Moments |',
    '|---|---|---|',
    row('Face-offs resolved', b.faceOffs.total, m.faceOffs.total),
    row('Tie (mutual destruction) face-offs', b.faceOffs.ties, m.faceOffs.ties),
    row('Tie rate', pct(b.faceOffs.tieRate), pct(m.faceOffs.tieRate)),
    row('Mean player total', b.faceOffs.meanPlayerTotal, m.faceOffs.meanPlayerTotal),
    row('Mean adversary total', b.faceOffs.meanAdversaryTotal, m.faceOffs.meanAdversaryTotal),
    row('Mean |total margin|', b.faceOffs.meanWinningMargin, m.faceOffs.meanWinningMargin),
    row('Tie-rate delta', '—', `${c.tieRateDelta >= 0 ? '+' : ''}${(c.tieRateDelta * 100).toFixed(2)} pp`),
    '',
    'Margin histogram — how often a face-off lands on an exact tie (bucket 0) or one / two / three-plus points apart. A `+N` cluster on equal values shows up as a fatter zero bucket in the moments arm.',
    '',
    '| |margin| bucket | Baseline | Moments |',
    '|---|---|---|',
    row('0 (exact tie)', b.faceOffs.marginHistogram.exactTie, m.faceOffs.marginHistogram.exactTie),
    row('1', b.faceOffs.marginHistogram.one, m.faceOffs.marginHistogram.one),
    row('2', b.faceOffs.marginHistogram.two, m.faceOffs.marginHistogram.two),
    row('3+', b.faceOffs.marginHistogram.threeOrMore, m.faceOffs.marginHistogram.threeOrMore),
    '',
    '## 2. Attrition and attenuation interaction',
    '',
    'A won face-off pays attrition damage equal to the losing stack\'s summed base strength, and the loser absorbs loser attenuation up to the winning stack\'s summed base strength — both read the moment-inclusive base strength.',
    '',
    '| Measure | Baseline | Moments |',
    '|---|---|---|',
    row('Genuine wins', b.faceOffs.wins, m.faceOffs.wins),
    row('Mean attrition damage (losing base strength)', b.faceOffs.meanAttritionDamage, m.faceOffs.meanAttritionDamage),
    row('Mean attenuation budget (winning base strength)', b.faceOffs.meanAttenuationBudget, m.faceOffs.meanAttenuationBudget),
    row('Cards removed (face-off aftermath)', b.faceOffs.totalRemoved, m.faceOffs.totalRemoved),
    row('Mean removals per face-off', b.faceOffs.meanRemovedPerFaceOff, m.faceOffs.meanRemovedPerFaceOff),
    row('Removals — player figures', b.faceOffs.removalsBySide.player, m.faceOffs.removalsBySide.player),
    row('Removals — adversary figures', b.faceOffs.removalsBySide.adversary, m.faceOffs.removalsBySide.adversary),
    row('Mean attrition-damage delta', '—', `${c.meanAttritionDamageDelta >= 0 ? '+' : ''}${c.meanAttritionDamageDelta}`),
    row('Mean attenuation-budget delta', '—', `${c.meanAttenuationBudgetDelta >= 0 ? '+' : ''}${c.meanAttenuationBudgetDelta}`),
    '',
    '## 3. VP inflation and removal rate for `−N` reductions',
    '',
    '| Measure | Baseline | Moments |',
    '|---|---|---|',
    row('`−N` reduction plays (both sides)', b.moments.negativeReductions, m.moments.negativeReductions),
    row('`−N` reductions that removed a figure', b.moments.negativeRemovals, m.moments.negativeRemovals),
    row('`−N` removal rate', pct(b.moments.negativeRemovalRate), pct(m.moments.negativeRemovalRate)),
    row('Adversary figures reduced by a player `−N` and later lost', b.reducedLossVp.reducedAdversaryLosses, m.reducedLossVp.reducedAdversaryLosses),
    row('Avg VP conceded — reduced adversary figure', b.reducedLossVp.averageVpConcededByReducedAdversary, m.reducedLossVp.averageVpConcededByReducedAdversary),
    row('Avg VP conceded — unreduced adversary figure', b.reducedLossVp.averageVpConcededByUnreducedAdversary, m.reducedLossVp.averageVpConcededByUnreducedAdversary),
    '',
    'A `−N` reduction lowers the VP an adversary figure concedes when it later loses (it fights, and scores its loss, at the reduced base strength), and a reduction that reaches zero removes the figure from the board without a face-off.',
    '',
    '## 4. Adversary fairness under the moment-aware judgement',
    '',
    '| Measure | Baseline | Moments |',
    '|---|---|---|',
    row('Player win rate', pct(b.outcomes.playerWinRate), pct(m.outcomes.playerWinRate)),
    row('Adversary win rate', pct(b.outcomes.adversaryWinRate), pct(m.outcomes.adversaryWinRate)),
    row('Match-level ties', b.outcomes.ties, m.outcomes.ties),
    row('Average player VP', b.outcomes.averagePlayerVp, m.outcomes.averagePlayerVp),
    row('Average adversary VP', b.outcomes.averageAdversaryVp, m.outcomes.averageAdversaryVp),
    row('VP spread (player − adversary)', b.outcomes.vpSpread, m.outcomes.vpSpread),
    row('Player win-rate delta', '—', `${c.playerWinRateDelta >= 0 ? '+' : ''}${(c.playerWinRateDelta * 100).toFixed(2)} pp`),
    row('Adversary win-rate delta', '—', `${c.adversaryWinRateDelta >= 0 ? '+' : ''}${(c.adversaryWinRateDelta * 100).toFixed(2)} pp`),
    '',
    `- Adversary moment plays: **${m.moments.adversaryFires}** across the batch`,
    `- Player moment plays: **${m.moments.playerFires}** across the batch`,
    `- Moments of each polarity: single-person ${m.moments.byPolarity.single}, two-person ${m.moments.byPolarity.twoPerson}`,
    `- Moment targets (both sides): spirit-side figures ${m.moments.targets.spiritSide}, adversary-side figures ${m.moments.targets.adversarySide}`,
    '',
    '### Adversary moment use — the policy\'s own play counts and targets',
    '',
    'Each side\'s moments are recorded separately, so the counts below are what the **adversary\'s** own policy chose — not a both-sides aggregate.',
    '',
    '| Measure | Adversary | Reference player |',
    '|---|---|---|',
    row('Moment plays', m.moments.adversary.plays, m.moments.player.plays),
    row('— targeting spirit-side figures', m.moments.adversary.targets.spiritSide, m.moments.player.targets.spiritSide),
    row('— targeting adversary-side figures', m.moments.adversary.targets.adversarySide, m.moments.player.targets.adversarySide),
    row('Single-person plays', m.moments.adversary.byPolarity.single, m.moments.player.byPolarity.single),
    row('Two-person plays', m.moments.adversary.byPolarity.twoPerson, m.moments.player.byPolarity.twoPerson),
    row('Distinct target figures', m.moments.adversary.targetFigures.length, m.moments.player.targetFigures.length),
    row('Distinct moment cards played', m.moments.adversary.momentCards.length, m.moments.player.momentCards.length),
    '',
    `- Adversary target figures (most-played first): ${rankedList(m.moments.adversary.targetFigures, (target) => `\`${target.figureId}\` ×${target.count}`)}`,
    `- Adversary moment cards played: ${rankedList(m.moments.adversary.momentCards, (moment) => `\`${moment.momentId}\` ×${moment.count}`)}`,
    `- Reference-player target figures (most-played first): ${rankedList(m.moments.player.targetFigures, (target) => `\`${target.figureId}\` ×${target.count}`)}`,
    `- Reference-player moment cards played: ${rankedList(m.moments.player.momentCards, (moment) => `\`${moment.momentId}\` ×${moment.count}`)}`,
    '',
    'The target split shows **where** each side spent its moments: a single-person card buffs the player\'s own side, while a two-person card played on the opponent\'s figure carries the `−N` reduction (the adversary\'s mirrored polarity works the same way in reverse). A win-rate shift that comes with this moment play is the policy distortion the design warns about.',
    '',
    '## Dead-ends and legality',
    '',
    '| Measure | Baseline | Moments |',
    '|---|---|---|',
    row('Stuck outcomes', b.deadEnds.stuck, m.deadEnds.stuck),
    row('Turn-cap outcomes', b.deadEnds.turnCap, m.deadEnds.turnCap),
    row('Matches with a masked stall', b.deadEnds.maskedStallMatches, m.deadEnds.maskedStallMatches),
    row('Seeds with illegal transitions', b.deadEnds.illegalTransitionSeeds.length, m.deadEnds.illegalTransitionSeeds.length),
    '',
    '## Decision',
    '',
    report.decision ?? '_To be recorded on the work item._',
    '',
    'MEASUREMENT-ONLY: this report changes no rule. Any recommended follow-up (tie mitigation, value tweak, cap enforcement) is a separate work item.',
    '',
  ];
  return lines.join('\n');
}

export function main(): void {
  const options = parseArgs(process.argv.slice(2));
  const seeds = sweepSeeds(options.seeds, options.seedPrefix);
  const baselineSummaries = runSeedChunksParallel<HeadlessMatchSummary>(
    seeds,
    { kind: 'moments', arm: 'baseline', options },
    (chunkSeeds) => chunkSeeds.map((seed) => runBaselineArm(seed, options)),
  );
  const momentsSummaries = runSeedChunksParallel<HeadlessMatchSummary>(
    seeds,
    { kind: 'moments', arm: 'moments', options },
    (chunkSeeds) => chunkSeeds.map((seed) => runMomentsArm(seed, options)),
  );
  const report = buildSweepReport(baselineSummaries, momentsSummaries, options);

  if (options.writeDir !== null) {
    const json = `${JSON.stringify(report, null, 2)}\n`;
    const markdown = renderSweepMarkdown(report);
    if (options.writeDir.endsWith('.md')) {
      mkdirSync(dirname(options.writeDir), { recursive: true });
      writeFileSync(options.writeDir, markdown, 'utf8');
      writeFileSync(options.writeDir.replace(/\.md$/, '.json'), json, 'utf8');
    } else {
      mkdirSync(options.writeDir, { recursive: true });
      writeFileSync(join(options.writeDir, 'key-moments.json'), json, 'utf8');
      writeFileSync(join(options.writeDir, 'key-moments.md'), markdown, 'utf8');
    }
  }

  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  console.log(renderSweepMarkdown(report));
}

// Run only when executed as a script. Importing the module from a test must not
// start a sweep.
const invokedDirectly =
  typeof process !== 'undefined' &&
  process.argv[1] !== undefined &&
  pathToFileURL(process.argv[1]).href === import.meta.url;

if (invokedDirectly) {
  main();
}
