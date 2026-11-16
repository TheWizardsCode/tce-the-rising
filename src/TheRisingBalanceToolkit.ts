/**
 * 1916: The Rising — the strength-balance tool's pure core
 * (RISE-0MVPZ32R1001LWWX).
 *
 * `scripts/rising-strength-balance.ts` is a thin shell: it parses flags, reads
 * and writes files and maps a result to an exit code. Everything that can be
 * reasoned about without a process lives here, so the solver
 * ({@link module:TheRisingBalance}) and its designer-facing tooling are
 * unit-testable without spawning a process:
 *
 * - {@link buildBalanceInput} assembles the solver input from the flat card
 *   list (era membership, both decks' strengths and the gender table).
 * - {@link buildBalanceView} runs the solver and reshapes its result into the
 *   report the CLI renders: the per-card before/after diff, the per-era
 *   summary (including each era's Spirit-vs-Adversary point delta), deck
 *   totals and the gender tilt, before and after.
 * - {@link renderBalanceReport} renders that view as the human-readable report.
 * - {@link rewriteSpiritStrengths} and {@link rewriteAdversaryStrengths}
 *   rewrite the authored data files **in place**: only the strength numbers
 *   change, so every other key, key order and formatting choice survives
 *   byte-for-byte (a minimal textual diff).
 *
 * ## Why the rewriting is a span edit, not a re-serialise
 *
 * The two data files are authored data, not generated output: their key order,
 * indentation and the surrounding prose fields are part of the reviewed
 * source. Parsing and re-serialising would reflow all of it, so the rewriters
 * scan the JSON structurally (a small strict reader that records each value's
 * byte span) and splice in only the new numbers. A file whose value already
 * matches is left completely untouched, which is what makes a second
 * `--write` run a no-op with stable content and mtime.
 *
 * ## Card ids key the solver input
 *
 * Every figure id identifies exactly one figure across both decks —
 * `validateAdversaries` rejects a spirit/adversary collision as
 * `id-collides-with-spirit` (RISE-0MVMX6BP8003JFMG) — but the solver and the
 * authored strength files still key strengths by card id alone. The two Ormond
 * figures illustrate why that matters: the 3rd Earl spirit is
 * `james-butler-ormond` and the 1st Duke adversary is
 * `james-butler-1st-duke-ormond`, so each carries its own value.
 * {@link buildBalanceInput} therefore keeps a defensive guard: a card list in
 * which one id occurs twice with disagreeing strengths is refused rather than
 * silently letting the later occurrence win. Shipped content cannot trigger it;
 * the guard protects non-shipped or hand-built decks from a silent overwrite.
 *
 * @module TheRisingBalanceToolkit
 */

import {
  DEFAULT_TARGET_TOTAL,
  ERA_PARITY_THRESHOLD,
  checkBalance,
  isBellCurve,
  solveBalance,
  type BalanceChangeSummary,
  type BalanceEra,
  type BalanceGender,
  type BalanceInput,
  type BalanceInvariantId,
  type BalanceInvariantResult,
  type BalanceSide,
  type BalanceStrength,
} from './TheRisingBalance';

/**
 * The CLI's documented exit codes.
 *
 * `0` also covers a successful `--write` (and a `--write` that found nothing to
 * do); `1` is the CI-usable dry-run gate; `2` is a distinct infeasible-target
 * result; `3` is a usage or input error. `README.md` documents the same table.
 */
export const BALANCE_EXIT_CODES = {
  balanced: 0,
  outOfBalance: 1,
  infeasible: 2,
  usage: 3,
} as const;

/** Counts of strength-1, strength-2 and strength-3 cards, in that order. */
export type StrengthCounts = readonly [count1: number, count2: number, count3: number];

/** One card as the balance tooling sees it (authored data plus display names). */
export interface BalanceDeckCard {
  /** Stable card id (shared by every card that id names). */
  readonly id: string;
  /** Display name for the per-card diff. */
  readonly name: string;
  /** Which deck the card belongs to. */
  readonly side: BalanceSide;
  /** The era chapter the card belongs to. */
  readonly eraId: string;
  /** The era chapter's display title. */
  readonly eraTitle: string;
  /** The authored gender used by the tilt rule. */
  readonly gender: BalanceGender;
  /** The authored (baseline) strength. */
  readonly strength: BalanceStrength;
}

/** One changed card in the per-card diff. */
export interface BalanceCardDiff {
  readonly id: string;
  readonly name: string;
  readonly side: BalanceSide;
  readonly eraId: string;
  readonly eraTitle: string;
  /** The authored strength. */
  readonly before: BalanceStrength;
  /** The solved strength. */
  readonly after: BalanceStrength;
  /** `after - before` (signed). */
  readonly delta: number;
}

/** The solved state of one era chapter on one side. */
export interface BalanceEraAfter {
  readonly counts: StrengthCounts;
  readonly points: number;
  readonly bell: boolean;
  /** `points - pointsBefore` (signed). */
  readonly delta: number;
}

/** One era chapter's per-side state: authored, plus solved when feasible. */
export interface BalanceEraSummary {
  readonly eraId: string;
  readonly eraTitle: string;
  readonly side: BalanceSide;
  readonly countsBefore: StrengthCounts;
  readonly pointsBefore: number;
  readonly bellBefore: boolean;
  /** `null` when the solver reported infeasibility (there is no solved state). */
  readonly after: BalanceEraAfter | null;
}

/**
 * One era chapter's Spirit-vs-Adversary point parity, authored and (when
 * feasible) solved. `delta` is `spiritPoints - adversaryPoints`; the checker's
 * `era-parity` invariant keeps it within {@link ERA_PARITY_THRESHOLD}.
 */
export interface BalanceEraParity {
  readonly eraId: string;
  readonly eraTitle: string;
  readonly spiritPointsBefore: number;
  readonly adversaryPointsBefore: number;
  /** `spiritPointsBefore - adversaryPointsBefore` (signed). */
  readonly deltaBefore: number;
  /** Whether the authored `|deltaBefore|` is within the parity threshold. */
  readonly okBefore: boolean;
  /** `null` when the solver reported infeasibility (there is no solved state). */
  readonly spiritPointsAfter: number | null;
  readonly adversaryPointsAfter: number | null;
  /** `spiritPointsAfter - adversaryPointsAfter` (signed), or `null`. */
  readonly deltaAfter: number | null;
  /** Whether `|deltaAfter|` is within the threshold, or `null`. */
  readonly okAfter: boolean | null;
}

/** Women's mean, men's mean and their difference for one assignment. */
export interface BalanceTiltSummary {
  readonly femaleMean: number;
  readonly maleMean: number;
  readonly delta: number;
}

/**
 * The complete report data: what the CLI prints (as text or JSON) and what a
 * test can assert against without parsing prose.
 */
export interface BalanceView {
  readonly feasible: boolean;
  /** The first unsatisfiable priority rank, or `null` when feasible. */
  readonly rank: BalanceInvariantId | null;
  /** Human-readable infeasibility reason, or `null` when feasible. */
  readonly reason: string | null;
  readonly targetTotal: number;
  /** The ranked invariants as the authored data stands (the checks always run). */
  readonly checks: readonly BalanceInvariantResult[];
  /** Changed cards only, in authored card order. */
  readonly diffs: readonly BalanceCardDiff[];
  /** Every era chapter on both sides, authored and solved. */
  readonly eras: readonly BalanceEraSummary[];
  /** Each era chapter's Spirit-vs-Adversary point parity, authored and solved. */
  readonly eraParity: readonly BalanceEraParity[];
  readonly totalsBefore: Readonly<Record<BalanceSide, number>>;
  readonly totalsAfter: Readonly<Record<BalanceSide, number>> | null;
  readonly tiltBefore: BalanceTiltSummary;
  readonly tiltAfter: BalanceTiltSummary | null;
  readonly changes: BalanceChangeSummary | null;
  /** The solved assignment keyed by card id, or `null` when infeasible. */
  readonly strengthsAfter: Readonly<Record<string, BalanceStrength>> | null;
}

/** The options {@link renderBalanceReport} accepts. */
export interface BalanceRenderOptions {
  /** `dry-run` (default) never claims a write; `write` reports the persisted files. */
  readonly mode?: 'dry-run' | 'write';
  /** The data files actually rewritten, for the `write` footer. */
  readonly written?: readonly string[];
}

/** The two authored data files, as raw text (the rewriters never re-serialise). */
export interface BalanceDataFiles {
  readonly spiritStrengths: string;
  readonly adversaries: string;
}

/** The outcome of rewriting both authored data files. */
export interface BalanceDataRewrite {
  readonly spiritStrengths: string;
  readonly adversaries: string;
  /** Whether the spirit-strength table actually changed. */
  readonly spiritStrengthsChanged: boolean;
  /** Whether the adversary deck actually changed. */
  readonly adversariesChanged: boolean;
}

const STRENGTHS: readonly BalanceStrength[] = [1, 2, 3];

/** An era chapter while it is being assembled (arrays are mutated in place). */
interface MutableEra {
  readonly id: string;
  readonly spiritIds: string[];
  readonly adversaryIds: string[];
}

/**
 * Assemble the solver input from the card list.
 *
 * Era chapters keep the order in which they first appear; within a chapter a
 * side keeps the card order supplied. Ids are unique across the two decks in
 * shipped content, so every card normally contributes its own strength and
 * gender. A non-shipped card list may still repeat an id; repeats must carry
 * the same strength and gender on both occurrences (see the module comment),
 * otherwise this throws because the data cannot be rewritten consistently.
 *
 * @param cards The authored cards of both decks, grouped by era by the caller.
 * @param options Optional target total (defaults to
 *   {@link DEFAULT_TARGET_TOTAL}).
 * @returns The {@link BalanceInput} the solver consumes.
 */
export function buildBalanceInput(
  cards: readonly BalanceDeckCard[],
  options: { readonly targetTotal?: number } = {},
): BalanceInput {
  if (cards.length === 0) {
    throw new Error('The balance input needs at least one card.');
  }

  const strengths: Record<string, BalanceStrength> = {};
  const genders: Record<string, BalanceGender> = {};
  const eras: MutableEra[] = [];
  const eraIndex = new Map<string, number>();

  for (const card of cards) {
    if (!STRENGTHS.includes(card.strength)) {
      throw new Error(
        `Card "${card.id}" has strength ${String(card.strength)}; strengths must be 1, 2 or 3.`,
      );
    }
    if (card.gender !== 'female' && card.gender !== 'male') {
      throw new Error(
        `Card "${card.id}" has gender ${String(card.gender)}; genders must be "female" or "male".`,
      );
    }

    const previousStrength = strengths[card.id];
    if (previousStrength !== undefined && previousStrength !== card.strength) {
      throw new Error(
        `Card id "${card.id}" names two cards with different strengths ` +
          `(${previousStrength} and ${card.strength}); the solver and the ` +
          'strength files key them by one id and need one value.',
      );
    }
    const previousGender = genders[card.id];
    if (previousGender !== undefined && previousGender !== card.gender) {
      throw new Error(
        `Card id "${card.id}" names two cards with different genders ` +
          `("${previousGender}" and "${card.gender}").`,
      );
    }
    strengths[card.id] = card.strength;
    genders[card.id] = card.gender;

    let index = eraIndex.get(card.eraId);
    if (index === undefined) {
      index = eras.length;
      eraIndex.set(card.eraId, index);
      eras.push({ id: card.eraId, spiritIds: [], adversaryIds: [] });
    }
    const era = eras[index]!;
    if (card.side === 'spirit') {
      era.spiritIds.push(card.id);
    } else {
      era.adversaryIds.push(card.id);
    }
  }

  const input: {
    strengths: Record<string, BalanceStrength>;
    genders: Record<string, BalanceGender>;
    eras: readonly BalanceEra[];
    targetTotal: number;
  } = {
    strengths,
    genders,
    eras,
    // Resolve the default here so every consumer of the assembled input sees
    // the target the tool is actually working to.
    targetTotal: options.targetTotal ?? DEFAULT_TARGET_TOTAL,
  };
  return input;
}

/**
 * Solve the card list and build the designer-facing report.
 *
 * Deterministic: the same card list and target always yield the same view. An
 * infeasible target yields `feasible: false`, the first unsatisfiable rank and
 * no assignment — never a partially filled diff.
 *
 * @param cards The authored cards of both decks.
 * @param options Optional target total.
 * @returns The {@link BalanceView}.
 */
export function buildBalanceView(
  cards: readonly BalanceDeckCard[],
  options: { readonly targetTotal?: number } = {},
): BalanceView {
  const input = buildBalanceInput(cards, options);
  const targetTotal = input.targetTotal ?? DEFAULT_TARGET_TOTAL;
  const before = checkBalance(input);
  const beforeSummaries = summariseEras(cards, (card) => card.strength);
  const solved = solveBalance(input);

  if (!solved.feasible) {
    return {
      feasible: false,
      rank: solved.rank,
      reason: solved.reason,
      targetTotal,
      checks: before.checks,
      diffs: [],
      eras: beforeSummaries.map((summary) => ({ ...summary, after: null })),
      eraParity: eraParityOf(beforeSummaries, null),
      totalsBefore: before.totals,
      totalsAfter: null,
      tiltBefore: tiltOf(before.checks),
      tiltAfter: null,
      changes: null,
      strengthsAfter: null,
    };
  }

  const diffs: BalanceCardDiff[] = [];
  for (const card of cards) {
    const after = solved.strengths[card.id];
    if (after === card.strength) {
      continue;
    }
    diffs.push({
      id: card.id,
      name: card.name,
      side: card.side,
      eraId: card.eraId,
      eraTitle: card.eraTitle,
      before: card.strength,
      after,
      delta: after - card.strength,
    });
  }

  const afterStrengths = (card: BalanceDeckCard): BalanceStrength =>
    solved.strengths[card.id] ?? card.strength;
  const afterSummaries = summariseEras(cards, afterStrengths);

  return {
    feasible: true,
    rank: null,
    reason: null,
    targetTotal,
    checks: before.checks,
    diffs,
    eras: beforeSummaries.map((summary, index) => ({
      ...summary,
      after: afterSummaries[index]!.after,
    })),
    eraParity: eraParityOf(beforeSummaries, afterSummaries),
    totalsBefore: before.totals,
    totalsAfter: solved.report.totals,
    tiltBefore: tiltOf(before.checks),
    tiltAfter: tiltOf(solved.report.checks),
    changes: solved.changes,
    strengthsAfter: solved.strengths,
  };
}

/**
 * Render the human-readable balance report.
 *
 * The report always names the ranked invariants, the per-era state (including
 * each era's Spirit-vs-Adversary point delta), the deck totals and the gender
 * tilt. It renders the per-card diff when a change is
 * needed, the infeasible block (with the first unsatisfiable rank) when the
 * target cannot be met, and a footer that says either "no changes needed" or
 * what a `--write` run persisted.
 *
 * @param view The report data.
 * @param options Render options (mode and the files written).
 * @returns The report text, newline-terminated.
 */
export function renderBalanceReport(
  view: BalanceView,
  options: BalanceRenderOptions = {},
): string {
  const lines: string[] = [
    '1916: The Rising — strength balance report',
    `Target: ${view.targetTotal} point(s) per deck`,
    '',
    'Authored data — ranked invariants',
  ];

  view.checks.forEach((check, index) => {
    lines.push(
      `  [${check.passed ? 'PASS' : 'FAIL'}] ${index + 1} ${check.id} — ${check.reason}`,
    );
  });

  if (!view.feasible) {
    const rank = view.rank === null ? 'unknown' : view.rank;
    const rankNumber = view.checks.findIndex((check) => check.id === rank) + 1;
    lines.push(
      '',
      'Infeasible — the target cannot be satisfied by any assignment.',
      `  First unsatisfiable priority rank: ${rankNumber || '?'} (${rank})`,
      `  Reason: ${view.reason ?? 'unknown'}`,
    );
  }

  if (view.feasible) {
    lines.push('', 'Per-card diff');
    if (view.diffs.length === 0) {
      lines.push('  none — every card already matches the solved assignment.');
    } else {
      lines.push(
        ...renderTable(
          ['side', 'era', 'id', 'name', 'before -> after', 'delta'],
          view.diffs.map((diff) => [
            diff.side,
            diff.eraId,
            diff.id,
            diff.name,
            `${diff.before} -> ${diff.after}`,
            formatSigned(diff.delta),
          ]),
        ),
      );
    }
  }

  const parityByEra = new Map(view.eraParity.map((entry) => [entry.eraId, entry]));
  lines.push(
    '',
    'Per-era summary (points per side; delta = after - before)',
    ...renderTable(
      [
        'era',
        'side',
        '1/2/3 before',
        '1/2/3 after',
        'points',
        'delta',
        'bell',
        'spirit-adversary',
      ],
      view.eras.map((era) => [
        era.eraTitle,
        era.side,
        formatCounts(era.countsBefore),
        era.after === null ? '—' : formatCounts(era.after.counts),
        era.after === null
          ? `${era.pointsBefore}`
          : `${era.pointsBefore} -> ${era.after.points}`,
        era.after === null ? '—' : formatSigned(era.after.delta),
        era.after === null
          ? `${era.bellBefore ? 'pass' : 'fail'} -> —`
          : `${era.bellBefore ? 'pass' : 'fail'} -> ${era.after.bell ? 'pass' : 'fail'}`,
        formatEraParity(parityByEra.get(era.eraId)),
      ]),
    ),
    '',
    `Per-era Spirit-vs-Adversary parity (|spirit - adversary| <= ${ERA_PARITY_THRESHOLD})`,
    ...renderTable(
      ['era', 'spirit', 'adversary', 'delta', 'after', 'status'],
      view.eraParity.map((parity) => [
        parity.eraTitle,
        String(parity.spiritPointsBefore),
        String(parity.adversaryPointsBefore),
        formatSigned(parity.deltaBefore),
        parity.deltaAfter === null ? '—' : formatSigned(parity.deltaAfter),
        parity.okAfter === null
          ? `${parity.okBefore ? 'pass' : 'fail'} -> —`
          : `${parity.okBefore ? 'pass' : 'fail'} -> ${parity.okAfter ? 'pass' : 'fail'}`,
      ]),
    ),
    '',
    'Deck totals',
    ...renderTable(
      ['side', 'before', 'after'],
      (['spirit', 'adversary'] as const).map((side) => [
        side,
        String(view.totalsBefore[side]),
        view.totalsAfter === null ? '—' : String(view.totalsAfter[side]),
      ]),
    ),
    '',
    "Gender tilt (women's mean - men's mean; must be > 0 and <= 0.5)",
    `  before: ${formatTilt(view.tiltBefore)}`,
    `  after:  ${view.tiltAfter === null ? '—' : formatTilt(view.tiltAfter)}`,
    '',
  );

  if (view.diffs.length === 0) {
    lines.push('No changes needed: both decks already satisfy every ranked invariant.');
  } else if (options.mode === 'write') {
    const files = options.written ?? [];
    lines.push(
      `${view.diffs.length} card(s) changed and persisted to ` +
        `${files.length === 0 ? 'no file (unexpected)' : files.join(' and ')}.`,
    );
  } else {
    lines.push(
      `${view.diffs.length} card(s) change; dry run, nothing written. ` +
        'Pass --write to persist the re-assignment.',
    );
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Rewrite the spirit-strength table in place, changing only the values.
 *
 * Every id present in the table must have a solved strength (a missing one
 * would leave a card unbalanced), and every solved value must be 1, 2 or 3.
 * Ids in `strengths` that the table does not hold (adversaries) are ignored.
 *
 * @param text The authored `src/data/spirit-strengths.json` text.
 * @param strengths The solved strengths keyed by card id.
 * @returns The rewritten text (byte-identical when nothing changes).
 */
export function rewriteSpiritStrengths(
  text: string,
  strengths: Readonly<Record<string, BalanceStrength>>,
): string {
  const root = parseJsonDocument(text);
  if (root.kind !== 'object') {
    throw new Error('spirit-strengths.json must be a JSON object keyed by card id.');
  }

  const edits: ValueEdit[] = [];
  for (const member of root.members) {
    const next = strengths[member.key];
    if (next === undefined) {
      throw new Error(`The spirit-strength table has no solved strength for "${member.key}".`);
    }
    assertStrength(next, member.key);
    if (member.value.kind !== 'number') {
      throw new Error(
        `Spirit "${member.key}" must hold a number strength, not a ${member.value.kind} value.`,
      );
    }
    const current = Number(text.slice(member.value.start, member.value.end));
    if (current !== next) {
      edits.push({ start: member.value.start, end: member.value.end, value: String(next) });
    }
  }
  return applyValueEdits(text, edits);
}

/**
 * Rewrite the adversary deck in place, changing only the `strength` values.
 *
 * Each entry must carry a string `id` and a numeric `strength`; every entry's
 * id must have a solved strength. A string elsewhere in an entry that happens
 * to contain `"strength": 3` is prose and is never touched, because the
 * rewrite is a span edit over the parsed structure rather than a text match.
 *
 * @param text The authored `src/data/adversaries.json` text.
 * @param strengths The solved strengths keyed by card id.
 * @returns The rewritten text (byte-identical when nothing changes).
 */
export function rewriteAdversaryStrengths(
  text: string,
  strengths: Readonly<Record<string, BalanceStrength>>,
): string {
  const root = parseJsonDocument(text);
  if (root.kind !== 'array') {
    throw new Error('adversaries.json must be a JSON array of adversary records.');
  }

  const edits: ValueEdit[] = [];
  for (const item of root.items) {
    if (item.kind !== 'object') {
      throw new Error('Every adversary record must be a JSON object.');
    }
    const idMember = item.members.find((member) => member.key === 'id');
    if (idMember === undefined || idMember.value.kind !== 'string') {
      throw new Error('An adversary record is missing a string "id".');
    }
    const id = JSON.parse(text.slice(idMember.value.start, idMember.value.end)) as string;
    const strengthMember = item.members.find((member) => member.key === 'strength');
    if (strengthMember === undefined || strengthMember.value.kind !== 'number') {
      throw new Error(`Adversary "${id}" must have a number "strength" value.`);
    }
    const next = strengths[id];
    if (next === undefined) {
      throw new Error(`The adversary deck has no solved strength for "${id}".`);
    }
    assertStrength(next, id);
    const current = Number(text.slice(strengthMember.value.start, strengthMember.value.end));
    if (current !== next) {
      edits.push({
        start: strengthMember.value.start,
        end: strengthMember.value.end,
        value: String(next),
      });
    }
  }
  return applyValueEdits(text, edits);
}

/**
 * Rewrite both authored data files in one step.
 *
 * Both texts are computed before either is returned, so a validation error
 * never leaves a caller with one half of a consistent pair.
 *
 * @param files The authored texts.
 * @param strengths The solved strengths keyed by card id.
 * @returns The rewritten texts and whether each file changed.
 */
export function rewriteBalanceData(
  files: BalanceDataFiles,
  strengths: Readonly<Record<string, BalanceStrength>>,
): BalanceDataRewrite {
  const spiritStrengths = rewriteSpiritStrengths(files.spiritStrengths, strengths);
  const adversaries = rewriteAdversaryStrengths(files.adversaries, strengths);
  return {
    spiritStrengths,
    adversaries,
    spiritStrengthsChanged: spiritStrengths !== files.spiritStrengths,
    adversariesChanged: adversaries !== files.adversaries,
  };
}

/** A card group while the era/side summaries are being assembled. */
interface EraGroup {
  readonly eraId: string;
  readonly eraTitle: string;
  readonly side: BalanceSide;
  readonly cards: BalanceDeckCard[];
}

/** The per-era, per-side authored state, plus the solved state when supplied. */
function summariseEras(
  cards: readonly BalanceDeckCard[],
  strengthOf: (card: BalanceDeckCard) => BalanceStrength,
): BalanceEraSummary[] {
  const groups: EraGroup[] = [];
  const indexByKey = new Map<string, number>();

  for (const card of cards) {
    const key = `${card.eraId}|${card.side}`;
    let index = indexByKey.get(key);
    if (index === undefined) {
      index = groups.length;
      indexByKey.set(key, index);
      groups.push({
        eraId: card.eraId,
        eraTitle: card.eraTitle,
        side: card.side,
        cards: [],
      });
    }
    groups[index]!.cards.push(card);
  }

  return groups.map((group) => {
    const countsBefore: [number, number, number] = [0, 0, 0];
    const countsAfter: [number, number, number] = [0, 0, 0];
    let pointsBefore = 0;
    let pointsAfter = 0;
    for (const card of group.cards) {
      countsBefore[card.strength - 1] += 1;
      pointsBefore += card.strength;
      const strength = strengthOf(card);
      countsAfter[strength - 1] += 1;
      pointsAfter += strength;
    }
    const after: BalanceEraAfter = {
      counts: countsAfter,
      points: pointsAfter,
      bell: isBellCurve(countsAfter),
      delta: pointsAfter - pointsBefore,
    };
    return {
      eraId: group.eraId,
      eraTitle: group.eraTitle,
      side: group.side,
      countsBefore,
      pointsBefore,
      bellBefore: isBellCurve(countsBefore),
      after,
    };
  });
}

/** One era chapter's point totals, folded from its per-side summaries. */
interface EraPoints {
  readonly eraId: string;
  readonly eraTitle: string;
  readonly spirit: number;
  readonly adversary: number;
}

/** Fold per-side era summaries into one point pair per era, in first-seen order. */
function eraPointsByEra(summaries: readonly BalanceEraSummary[]): EraPoints[] {
  const order: string[] = [];
  const accumulators = new Map<string, { eraTitle: string; spirit: number; adversary: number }>();

  for (const summary of summaries) {
    let accumulator = accumulators.get(summary.eraId);
    if (accumulator === undefined) {
      accumulator = { eraTitle: summary.eraTitle, spirit: 0, adversary: 0 };
      accumulators.set(summary.eraId, accumulator);
      order.push(summary.eraId);
    }
    // Each summary carries the state it was built for in `after.points`:
    // `summariseEras` folds the selector's strengths there, so the same helper
    // serves both the authored and the solved summary sets.
    accumulator[summary.side] = summary.after?.points ?? summary.pointsBefore;
  }

  return order.map((eraId) => {
    const accumulator = accumulators.get(eraId)!;
    return {
      eraId,
      eraTitle: accumulator.eraTitle,
      spirit: accumulator.spirit,
      adversary: accumulator.adversary,
    };
  });
}

/** Build the per-era Spirit-vs-Adversary parity rows (after is `null` when infeasible). */
function eraParityOf(
  before: readonly BalanceEraSummary[],
  after: readonly BalanceEraSummary[] | null,
): BalanceEraParity[] {
  const afterByEra =
    after === null
      ? null
      : new Map(eraPointsByEra(after).map((entry) => [entry.eraId, entry]));

  return eraPointsByEra(before).map((era) => {
    const solved = afterByEra?.get(era.eraId) ?? null;
    const deltaBefore = era.spirit - era.adversary;
    const deltaAfter = solved === null ? null : solved.spirit - solved.adversary;
    return {
      eraId: era.eraId,
      eraTitle: era.eraTitle,
      spiritPointsBefore: era.spirit,
      adversaryPointsBefore: era.adversary,
      deltaBefore,
      okBefore: Math.abs(deltaBefore) <= ERA_PARITY_THRESHOLD,
      spiritPointsAfter: solved === null ? null : solved.spirit,
      adversaryPointsAfter: solved === null ? null : solved.adversary,
      deltaAfter,
      okAfter: deltaAfter === null ? null : Math.abs(deltaAfter) <= ERA_PARITY_THRESHOLD,
    };
  });
}

/** Extract the gender-tilt figures from a report's checks. */
function tiltOf(checks: readonly BalanceInvariantResult[]): BalanceTiltSummary {
  const check = checks.find((entry) => entry.id === 'gender-tilt');
  const detail = check?.detail ?? {};
  return {
    femaleMean: Number(detail.femaleMean ?? 0),
    maleMean: Number(detail.maleMean ?? 0),
    delta: Number(detail.delta ?? 0),
  };
}

/** Format a counts triple as `1/2/3`. */
function formatCounts(counts: StrengthCounts): string {
  return counts.join('/');
}

/** Format a signed integer with an explicit `+` for increases. */
function formatSigned(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

/** Format one era's Spirit-vs-Adversary delta before (and after, when solved). */
function formatEraParity(parity: BalanceEraParity | undefined): string {
  if (parity === undefined) {
    return '—';
  }
  const before = formatSigned(parity.deltaBefore);
  return parity.deltaAfter === null ? before : `${before} -> ${formatSigned(parity.deltaAfter)}`;
}

/** Format a tilt summary with three decimal places. */
function formatTilt(tilt: BalanceTiltSummary): string {
  return (
    `female ${tilt.femaleMean.toFixed(3)}, male ${tilt.maleMean.toFixed(3)}, ` +
    `delta ${formatSignedDecimal(tilt.delta)}`
  );
}

/** Format a signed decimal to three places (`+0.333`, `-0.746`). */
function formatSignedDecimal(value: number): string {
  const text = value.toFixed(3);
  return value > 0 ? `+${text}` : text;
}

/** Render an aligned fixed-width table, indented by two spaces. */
function renderTable(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
): string[] {
  const widths = headers.map((header, column) =>
    Math.max(header.length, ...rows.map((row) => (row[column] ?? '').length)),
  );
  const renderRow = (cells: readonly string[]): string =>
    `  ${cells.map((cell, column) => cell.padEnd(widths[column]!)).join('  ').trimEnd()}`;
  return [renderRow(headers), ...rows.map(renderRow)];
}

/** Throw unless the value is a valid 1–3 strength. */
function assertStrength(value: unknown, id: string): asserts value is BalanceStrength {
  if (value !== 1 && value !== 2 && value !== 3) {
    throw new Error(
      `The solved strength for "${id}" is ${String(value)}; strengths must be 1, 2 or 3.`,
    );
  }
}

/** One replacement of a JSON value's byte span. */
interface ValueEdit {
  readonly start: number;
  readonly end: number;
  readonly value: string;
}

/** Apply span replacements back-to-front so earlier offsets stay valid. */
function applyValueEdits(text: string, edits: readonly ValueEdit[]): string {
  const ordered = [...edits].sort((left, right) => right.start - left.start);
  let result = text;
  for (const edit of ordered) {
    result = result.slice(0, edit.start) + edit.value + result.slice(edit.end);
  }
  return result;
}

/** A JSON value's byte span (plus members/items for the structural walk). */
type JsonNode = JsonPrimitive | JsonArrayNode | JsonObjectNode;

interface JsonPrimitive {
  readonly kind: 'string' | 'number' | 'boolean' | 'null';
  readonly start: number;
  readonly end: number;
}

interface JsonArrayNode {
  readonly kind: 'array';
  readonly start: number;
  readonly end: number;
  readonly items: readonly JsonNode[];
}

interface JsonObjectNode {
  readonly kind: 'object';
  readonly start: number;
  readonly end: number;
  readonly members: readonly JsonMember[];
}

interface JsonMember {
  readonly key: string;
  readonly value: JsonNode;
}

/**
 * Parse JSON while recording each value's byte span.
 *
 * The reader is deliberately strict (it rejects trailing content and malformed
 * tokens) so a file the tool cannot safely edit fails loudly here rather than
 * being rewritten from a half-understood structure. It never serialises: the
 * caller splices replacements into the original text.
 */
function parseJsonDocument(text: string): JsonNode {
  let index = 0;

  const fail = (message: string): never => {
    throw new Error(`Cannot parse the data file as JSON (offset ${index}): ${message}.`);
  };

  const skipWhitespace = (): void => {
    while (index < text.length) {
      const character = text[index]!;
      if (character !== ' ' && character !== '\t' && character !== '\n' && character !== '\r') {
        return;
      }
      index += 1;
    }
  };

  /** Find the end of a string literal, then decode it with the real parser. */
  const scanString = (): { start: number; end: number } => {
    const start = index;
    if (text[index] !== '"') {
      return fail('expected a string');
    }
    index += 1;
    while (index < text.length) {
      const character = text[index]!;
      if (character === '\\') {
        index += 2;
        continue;
      }
      if (character === '"') {
        index += 1;
        return { start, end: index };
      }
      index += 1;
    }
    return fail('unterminated string');
  };

  const parseValue = (): JsonNode => {
    skipWhitespace();
    const character = text[index];
    if (character === '{') {
      return parseObject();
    }
    if (character === '[') {
      return parseArray();
    }
    if (character === '"') {
      return { kind: 'string', ...scanString() };
    }
    if (character === 't' && text.startsWith('true', index)) {
      const start = index;
      index += 4;
      return { kind: 'boolean', start, end: index };
    }
    if (character === 'f' && text.startsWith('false', index)) {
      const start = index;
      index += 5;
      return { kind: 'boolean', start, end: index };
    }
    if (character === 'n' && text.startsWith('null', index)) {
      const start = index;
      index += 4;
      return { kind: 'null', start, end: index };
    }
    const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(index));
    if (match !== null) {
      const start = index;
      index += match[0].length;
      return { kind: 'number', start, end: index };
    }
    return fail('unexpected token');
  };

  const parseObject = (): JsonObjectNode => {
    const start = index;
    index += 1;
    const members: JsonMember[] = [];
    skipWhitespace();
    if (text[index] === '}') {
      index += 1;
      return { kind: 'object', start, end: index, members };
    }
    while (true) {
      skipWhitespace();
      const keySpan = scanString();
      const key = JSON.parse(text.slice(keySpan.start, keySpan.end)) as string;
      skipWhitespace();
      if (text[index] !== ':') {
        return fail('expected ":" after an object key');
      }
      index += 1;
      const value = parseValue();
      members.push({ key, value });
      skipWhitespace();
      if (text[index] === ',') {
        index += 1;
        continue;
      }
      if (text[index] === '}') {
        index += 1;
        return { kind: 'object', start, end: index, members };
      }
      return fail('expected "," or "}" in an object');
    }
  };

  const parseArray = (): JsonArrayNode => {
    const start = index;
    index += 1;
    const items: JsonNode[] = [];
    skipWhitespace();
    if (text[index] === ']') {
      index += 1;
      return { kind: 'array', start, end: index, items };
    }
    while (true) {
      items.push(parseValue());
      skipWhitespace();
      if (text[index] === ',') {
        index += 1;
        continue;
      }
      if (text[index] === ']') {
        index += 1;
        return { kind: 'array', start, end: index, items };
      }
      return fail('expected "," or "]" in an array');
    }
  };

  const root = parseValue();
  skipWhitespace();
  if (index !== text.length) {
    return fail('unexpected content after the JSON document');
  }
  return root;
}
