/**
 * Moment-aware adversary measurement (RISE-0MWJHR520002TK0S, parent
 * RISE-0MWJ74NH1007PB8W).
 *
 * Measures the shipped moment-aware adversary on a committed seed batch, in the
 * repo's established cadence-evidence style: the **win-rate fairness** (adversary
 * vs player win rates and the average VP each side banks) and the **moment-play
 * frequency** (how often the moment rung fires, split by polarity subtype
 * `single` / `two-person`).
 *
 * The adversary's moments deck is the shipped `side: 'adversary'` cards from
 * {@link MOMENT_CARDS}, composed into its draw stream exactly as the deck
 * plumbing contract describes (`composeDrawStream(figureIds, momentIds, seed)`),
 * so the matches the sweep measures are the moment-aware adversary the game
 * ships — never a fixture-only stand-in. The adversary plays a moment through
 * the same `adversaryChooseMoment` rung the policy ships, and the harness
 * applies it via the `adversary-play-moment` transition, so the measured win
 * rates reflect the moment actually changing the board.
 *
 * Usage:
 *   npx vite-node --script scripts/rising-moment-adversary-report.ts --seeds 250 \
 *     --write docs/balance/rising-moment-adversary-250
 *   npx vite-node --script scripts/rising-moment-adversary-report.ts --seeds 250 --json
 *
 * The payload names the reproduce command, the seed prefix/count, the policy
 * settings and a clean base commit, and records a named in-process reproduction
 * sub-batch so a spec can re-run a handful of seeds and prove the committed
 * figures reproduce (a hand-edit or a stale regeneration fails the evidence
 * test rather than a decision record).
 */
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  ADVERSARIES,
  MOMENT_CARDS,
  momentIdsForSide,
  type Seed,
} from '../src/TheRisingContent';
import {
  composeDrawStream,
  createAdversaryDeck,
} from '../src/TheRisingState';
import {
  MOMENT_DENIAL_VALUE_WEIGHT,
  MOMENT_NET_THRESHOLD,
  MOMENT_STRENGTH_DELTA_WEIGHT,
  MOMENT_VERDICT_FLIP_WEIGHT,
} from '../src/TheRisingAdversary';
import {
  getProgressionMechanic,
  type ProgressionMechanic,
} from '../src/TheRisingProgression';
import {
  runHeadlessMatch,
  sweepSeeds,
  type HeadlessMatchSummary,
  type PlayerPolicy,
} from '../tests/the-rising/risingMatchHarness';

/** How many seeds the committed batch holds (the established cadence batch). */
export const DEFAULT_MOMENT_SEEDS = 250;
/** The committed seed prefix (`rising-moment-adversary-0` … `-249`). */
export const DEFAULT_MOMENT_SEED_PREFIX = 'rising-moment-adversary';
/** How many seeds of the committed batch the payload records per-match. */
export const MOMENT_REPRODUCTION_SUB_BATCH = 3;

/** The measured mechanic: always the build-resolved one, like the cadence report. */
const MECHANIC: ProgressionMechanic = getProgressionMechanic();

interface MomentReportOptions {
  readonly seeds: number;
  readonly seedPrefix: string;
  readonly playerPolicy: PlayerPolicy;
  readonly writeDir: string | null;
  readonly json: boolean;
  /**
   * Whether to reproduce the frozen one-ply adversary before-baseline
   * (`AdversaryTurnOptions.searched: false`); see the cadence report's
   * `--one-ply` option.
   */
  readonly onePly: boolean;
}

function parseArgs(argv: readonly string[]): MomentReportOptions {
  let seeds = DEFAULT_MOMENT_SEEDS;
  let seedPrefix = DEFAULT_MOMENT_SEED_PREFIX;
  let playerPolicy: PlayerPolicy = 'strategic';
  let writeDir: string | null = null;
  let json = false;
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
    } else if (arg === '--json') {
      json = true;
    } else if (arg === '--one-ply') {
      onePly = true;
    }
  }
  return { seeds, seedPrefix, playerPolicy, writeDir, json, onePly };
}

/**
 * The adversary's own moments deck: the shipped `side: 'adversary'` cards.
 *
 * Delegates to the one per-side moment-id selection in content
 * (`momentIdsForSide`) so the evidence tooling, the game's deck constructors
 * and the tests share a single definition (RISE-0MWR1A414003RSF3).
 */
export function adversaryMomentIds(): readonly string[] {
  return momentIdsForSide('adversary', MOMENT_CARDS);
}

/**
 * Compose the adversary's seeded draw stream — its figure deck interleaved with
 * its moments deck at deterministic seeded positions — exactly as the deck
 * plumbing contract (`composeDrawStream`) describes.
 */
export function composeAdversaryMomentDeck(seed: Seed): readonly string[] {
  return composeDrawStream(
    createAdversaryDeck(seed, ADVERSARIES),
    adversaryMomentIds(),
    seed,
  );
}

/** A clean short base commit, or `<sha>-dirty` when the tree is not clean. */
function baseCommit(): string {
  const head = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  const dirty = execSync('git status --porcelain', { encoding: 'utf8' }).trim().length > 0;
  return dirty ? `${head}-dirty` : head;
}

/** The exact command that regenerates this payload (reconstructed, never hand-written). */
export function momentReproduceCommand(options: MomentReportOptions): string {
  const parts = [
    `VITE_RISING_PROGRESSION_MECHANIC=${MECHANIC}`,
    'npx vite-node --script scripts/rising-moment-adversary-report.ts',
    `--seeds ${options.seeds}`,
    `--seed-prefix ${options.seedPrefix}`,
    `--player-policy ${options.playerPolicy}`,
  ];
  if (options.onePly) {
    parts.push('--one-ply');
  }
  if (options.writeDir !== null) {
    parts.push(`--write ${options.writeDir}`);
  }
  return parts.join(' ');
}

/**
 * One seed's stable per-match figures, recorded so a spec can re-run exactly
 * that seed in-process and compare the result (RISE-0MWJHR520002TK0S AC3).
 *
 * Only scalars the harness reports directly — no state, no timestamps — so a
 * hand-edit is detectable and a reproduction is a plain equality check.
 */
export interface MomentMatchDigest {
  readonly seed: Seed;
  readonly turns: number;
  readonly endReason: string;
  readonly playerVp: number;
  readonly adversaryVp: number;
  readonly winner: string;
  readonly tie: boolean;
  /** Moment-rung fires across the match (the moment-play frequency count). */
  readonly momentRungFires: number;
  /** Fires of single-person (positive-only) moments. */
  readonly singleFires: number;
  /** Fires of two-person (mirrored-polarity) moments. */
  readonly twoPersonFires: number;
  readonly maskedStalls: number;
  readonly illegalTransitions: number;
}

/** Fold one match summary into its moment reproduction digest. */
export function momentMatchDigest(summary: HeadlessMatchSummary): MomentMatchDigest {
  const plays = summary.momentPlays;
  return {
    seed: summary.seed,
    turns: summary.turns,
    endReason: summary.endReason,
    playerVp: summary.playerVp,
    adversaryVp: summary.adversaryVp,
    winner: summary.outcome.winner,
    tie: summary.outcome.tie,
    momentRungFires: plays.length,
    singleFires: plays.filter((play) => play.polarity === 'single').length,
    twoPersonFires: plays.filter((play) => play.polarity === 'two-person').length,
    maskedStalls: summary.maskedStalls.length,
    illegalTransitions: summary.illegalTransitions.length,
  };
}

/** The aggregated figures the report writes, folded off the per-match summaries. */
interface MomentSweepFigures {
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
  readonly moment: {
    readonly rungFires: number;
    readonly rungFireSeeds: number;
    readonly byPolarity: { readonly single: number; readonly twoPerson: number };
  };
  readonly deadEnds: {
    readonly maskedStallMatches: number;
    readonly stuck: number;
    readonly turnCap: number;
    readonly illegalTransitionSeeds: readonly Seed[];
  };
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/** Fold a list of summaries into the report figures. */
function aggregate(summaries: readonly HeadlessMatchSummary[]): MomentSweepFigures {
  const matches = summaries.length;
  const playerWins = summaries.filter((summary) => summary.outcome.winner === 'player').length;
  const ties = summaries.filter((summary) => summary.outcome.tie).length;
  const adversaryWins = matches - playerWins;
  const meanVp = (side: 'player' | 'adversary'): number =>
    matches === 0
      ? 0
      : round4(
          summaries.reduce((total, summary) => total + summary[side === 'player' ? 'playerVp' : 'adversaryVp'], 0) /
            matches,
        );
  const averagePlayerVp = meanVp('player');
  const averageAdversaryVp = meanVp('adversary');
  const plays = summaries.flatMap((summary) => summary.momentPlays);
  return {
    matches,
    outcomes: {
      playerWins,
      adversaryWins,
      ties,
      playerWinRate: matches === 0 ? 0 : round4(playerWins / matches),
      adversaryWinRate: matches === 0 ? 0 : round4(adversaryWins / matches),
      averagePlayerVp,
      averageAdversaryVp,
      vpSpread: round4(averagePlayerVp - averageAdversaryVp),
    },
    moment: {
      rungFires: plays.length,
      rungFireSeeds: summaries.filter((summary) => summary.momentPlays.length > 0).length,
      byPolarity: {
        single: plays.filter((play) => play.polarity === 'single').length,
        twoPerson: plays.filter((play) => play.polarity === 'two-person').length,
      },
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

/** The machine-readable payload the report writes and the evidence spec reads. */
export function buildMomentReport(
  summaries: readonly HeadlessMatchSummary[],
  options: MomentReportOptions,
) {
  const figures = aggregate(summaries);
  const reproductionSummaries = summaries.slice(0, MOMENT_REPRODUCTION_SUB_BATCH);
  return {
    generatedAt: new Date().toISOString(),
    baseCommit: baseCommit(),
    mechanic: MECHANIC,
    seeds: options.seeds,
    seedPrefix: options.seedPrefix,
    generation: {
      script: 'scripts/rising-moment-adversary-report.ts',
      command: momentReproduceCommand(options),
    },
    player: {
      policy: options.playerPolicy,
    },
    adversary: {
      momentDeckSource: 'MOMENT_CARDS (side: "adversary")',
      momentCards: adversaryMomentIds().length,
      momentWeights: {
        verdictFlip: MOMENT_VERDICT_FLIP_WEIGHT,
        strengthDelta: MOMENT_STRENGTH_DELTA_WEIGHT,
        denialValue: MOMENT_DENIAL_VALUE_WEIGHT,
        threshold: MOMENT_NET_THRESHOLD,
      },
    },
    outcomes: figures.outcomes,
    moment: figures.moment,
    reproduction: {
      seeds: reproductionSummaries.map((summary) => summary.seed),
      policy: options.playerPolicy,
      matches: reproductionSummaries.map(momentMatchDigest),
    },
    deadEnds: figures.deadEnds,
  };
}

/** Render the payload as Markdown. */
export function renderMomentMarkdown(
  report: ReturnType<typeof buildMomentReport>,
): string {
  const pct = (value: number): string => `${(value * 100).toFixed(1)}%`;
  const { outcomes, moment, deadEnds } = report;
  return [
    '# Moment-aware adversary measurement',
    '',
    `Generated ${report.generatedAt} from base commit \`${report.baseCommit}\` by \`${report.generation.script}\`.`,
    '',
    '## Sample',
    '',
    `- Seeds: **${report.seeds}** (\`${report.seedPrefix}-0\` … \`${report.seedPrefix}-${report.seeds - 1}\`)`,
    `- Mechanic measured: **${report.mechanic}** (build-resolved)`,
    `- Player policy: **${report.player.policy}** (the reference opponent)`,
    `- Adversary moments deck: **${report.adversary.momentCards}** shipped \`side: 'adversary'\` cards, composed into the draw stream`,
    `- Moment weight terms: verdict flip ${report.adversary.momentWeights.verdictFlip}, strength delta ${report.adversary.momentWeights.strengthDelta}, denial value ${report.adversary.momentWeights.denialValue}, threshold ${report.adversary.momentWeights.threshold}`,
    `- Reproduce: \`${report.generation.command}\``,
    `- Reproduction sub-batch: ${report.reproduction.seeds.map((seed) => `\`${seed}\``).join(', ')} (re-run in-process; the committed per-seed figures are in the \`reproduction\` payload block)`,
    '',
    '## Win-rate fairness',
    '',
    `- Player win rate (a level **match-level** VP standing counts as a win — decision D2): ${pct(outcomes.playerWinRate)} — ${outcomes.playerWins} wins, ${outcomes.ties} match-level ties`,
    `- Adversary win rate: ${pct(outcomes.adversaryWinRate)} — ${outcomes.adversaryWins} wins`,
    `- Average victory points: player ${outcomes.averagePlayerVp}, adversary ${outcomes.averageAdversaryVp} (spread ${outcomes.vpSpread})`,
    '',
    '## Moment-play frequency',
    '',
    `- Moment-rung fires: **${moment.rungFires}** across ${moment.rungFireSeeds} seeds`,
    `- Single-person (positive-only) fires: ${moment.byPolarity.single}`,
    `- Two-person (mirrored-polarity) fires: ${moment.byPolarity.twoPerson}`,
    '',
    '## Dead-ends and legality',
    '',
    `- Matches with at least one masked stall: ${deadEnds.maskedStallMatches}`,
    `- Stuck outcomes: ${deadEnds.stuck}`,
    `- Turn-cap outcomes: ${deadEnds.turnCap}`,
    `- Seeds with illegal transitions: ${deadEnds.illegalTransitionSeeds.length === 0 ? '—' : deadEnds.illegalTransitionSeeds.join(', ')}`,
    '',
    'MEASUREMENT-ONLY: this report changes no rule; the 1–2 strength-range sweeps are RISE-0MWJ74OJI001RR53.',
    '',
  ].join('\n');
}

export function main(): void {
  const options = parseArgs(process.argv.slice(2));
  const seeds = sweepSeeds(options.seeds, options.seedPrefix);
  const summaries = seeds.map((seed) =>
    runHeadlessMatch(seed, {
      playerPolicy: options.playerPolicy,
      adversaryDeck: composeAdversaryMomentDeck(seed),
      ...(options.onePly ? { adversaryOptions: { searched: false } } : {}),
    }),
  );
  const report = buildMomentReport(summaries, options);

  if (options.writeDir !== null) {
    const json = `${JSON.stringify(report, null, 2)}\n`;
    const markdown = renderMomentMarkdown(report);
    if (options.writeDir.endsWith('.md')) {
      mkdirSync(dirname(options.writeDir), { recursive: true });
      writeFileSync(options.writeDir, markdown, 'utf8');
      writeFileSync(options.writeDir.replace(/\.md$/, '.json'), json, 'utf8');
    } else {
      mkdirSync(options.writeDir, { recursive: true });
      writeFileSync(join(options.writeDir, 'moment-adversary.json'), json, 'utf8');
      writeFileSync(join(options.writeDir, 'moment-adversary.md'), markdown, 'utf8');
    }
  }

  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  console.log(renderMomentMarkdown(report));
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
