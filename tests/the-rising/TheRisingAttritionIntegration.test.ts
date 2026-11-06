/**
 * 1916: The Rising — attrition end-to-end integration and baseline parity
 * (RISE-0MVXY8MJB002LFJ8; parent RISE-0MVWWBT8Y009FMZ6 AC10 plus the flag-off
 * baseline / sweep-parity risk mitigation).
 *
 * The attrition epic changes the **aftermath** of a won face-off behind a
 * build-time flag (`getFaceOffAttrition()`): the victor absorbs the losing
 * stack's summed base strength, weakest member first, and the reduced strength
 * persists on the board. Every arithmetic rule is pinned by its own suite
 * (`TheRisingRules.attrition.test.ts`, `TheRisingAttritionBaseline.test.ts`,
 * `TheRisingImmediateResolution.test.ts`, …); what those unit suites cannot
 * show is that the whole **game** still works when the ruleset is on. This
 * suite is that evidence, and it is the flag's balance-parity gate:
 *
 * 1. **Flag-on headless match** — a batch of committed seeds is played to a
 *    rule-driven end with attrition on. The match is round-tripped through the
 *    production **save/load seam** the first time its board carries attrition
 *    damage (the checkpoint the harness hands the settled state to), and a card
 *    that fought damaged must fight **again** later at its reduced strength —
 *    the "damaged stack is reused" behaviour the epic's ACs describe.
 * 2. **Flag-off baseline parity** — the same committed 250-seed batch the
 *    balance documents record, re-measured with the flag off, must reproduce
 *    the committed report **exactly** (generation metadata aside). That is the
 *    "the flag is off — nothing changed" guarantee stated as a measurement, not
 *    as an opinion.
 * 3. **Flag-on report comparability** — the same batch with the flag on must
 *    still finish every match on a rule-driven end with no masked stall and no
 *    illegal transition, and must produce a report whose headline figures are
 *    directly comparable with the flag-off baseline (and materially different,
 *    so the ruleset is genuinely the one being measured).
 *
 * The parity target is the **current-tree** flag-off baseline,
 * `docs/balance/rising-sweep-250-progressiveFaceOff-first-occupied-shift/`
 * (the first-occupied-slot re-baseline, RISE-0MW0VSK2Z0082YMF: the conveyor
 * now compacts the surviving row to the first occupied slot, which shifts the
 * cadence), not the older `rising-sweep-250-progressiveFaceOff-unplayable-discard/`
 * re-baseline or the 1,000-seed
 * `rising-sweep-1000-progressiveFaceOff-tie-neutral` twin: those predate this
 * baseline and the report schema's clock-field removal, so they are history
 * rather than a description of what today's flag-off build plays.
 *
 * @module tests/the-rising/TheRisingAttritionIntegration.test
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { ADVERSARIES, ROSTER } from '../../src/TheRisingContent';
import type { BoardSide } from '../../src/TheRisingRules';
import {
  effectiveStrength,
  stackMembers,
  type RisingState,
} from '../../src/TheRisingState';
import {
  deserializeRisingStateVersioned,
  serializeRisingStateVersioned,
} from '../../src/TheRisingSaveLoad';
import {
  resetFaceOffAttritionOverride,
  setFaceOffAttritionOverride,
} from '../../src/TheRisingAttrition';
import { resetProgressionMechanicOverride } from '../../src/TheRisingProgression';
import {
  buildReport,
  type ReportOptions,
} from '../../scripts/rising-cadence-report';
import {
  runHeadlessMatch,
  runHeadlessSweep,
  sweepSeeds,
  type HarnessFaceOffRecord,
  type HeadlessMatchSummary,
} from './risingMatchHarness';
import { pinLegacySupportSweep } from './supportSweepConditioning';

// The support-sweep ruleset (RISE-0MW0VQ6NL0017E5T) defaults **on**, but its
// immediate-path fold lands in RISE-0MW3FPMTK004KAT5 (state layer), so this
// suite pins the **legacy** ruleset (RISE-0MW3FPM1C000N7T6): without the pin a
// step record that sweeps a supporter is rejected by the `resolve-slot` fold
// and the cascade is lost, which rewrites the cadence/behaviour this suite
// encodes. Remove the pin once the fold carries swept supporters.
pinLegacySupportSweep();


afterEach(() => {
  resetFaceOffAttritionOverride();
  resetProgressionMechanicOverride();
});

/** The shipped default mechanic, pinned so the suite cannot drift with a build flag. */
const MECHANIC = 'progressiveFaceOff' as const;

/** The seed batch the integration match runs on (the committed sweep's prefix). */
const INTEGRATION_SEEDS = sweepSeeds(25);

/** The committed 250-seed flag-off baseline this suite re-measures. */
const BASELINE_PATH =
  '../../docs/balance/rising-sweep-250-progressiveFaceOff-first-occupied-shift/confirmed-clock-cadence.json';

/** The committed 250-seed flag-on sweep this suite re-measures (its own evidence). */
const FLAG_ON_BASELINE_PATH =
  '../../docs/balance/rising-sweep-250-attrition-first-occupied-shift/confirmed-clock-cadence.json';

/** The report options that reproduce the committed baseline's headline sweep. */
function baselineReportOptions(seeds: number, slotZeroWeight: number): ReportOptions {
  return {
    seeds,
    seedPrefix: 'rising-sweep',
    writeDir: null,
    json: false,
    compare: false,
    slotZeroWeight,
    slotZeroWeightCandidates: [],
  };
}

/** Read a committed sweep report as a plain record. */
function readCommittedReport(path: string): Record<string, unknown> {
  return JSON.parse(
    readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf-8'),
  ) as Record<string, unknown>;
}

/** Read the committed flag-off baseline report. */
function readBaseline(): Record<string, unknown> & {
  readonly seeds: number;
  readonly seedPrefix: string;
  readonly mechanic: string;
  readonly slotZeroContest: { readonly weight: number };
  readonly tieMetrics: { readonly faceOffTieRate: number };
  readonly outcomes: { readonly averagePlayerVp: number };
} {
  return readCommittedReport(BASELINE_PATH) as ReturnType<typeof readBaseline>;
}

/**
 * A report payload with the two fields that are *about the run* removed.
 *
 * `generatedAt` and `baseCommit` name when and where a report was produced, not
 * what it measured, so they are the only fields a parity comparison may ignore.
 */
function measuredPayload(report: Record<string, unknown>): Record<string, unknown> {
  const { generatedAt: _generatedAt, baseCommit: _baseCommit, ...measured } = report;
  return measured;
}

/** The shipped authored strength of a card, or `undefined` when it is not a figure. */
function authoredStrength(side: BoardSide, cardId: string): number | undefined {
  return side === 'player'
    ? ROSTER.spirits.find((spirit) => spirit.id === cardId)?.strength
    : ADVERSARIES.find((adversary) => adversary.id === cardId)?.strength;
}

/** One board placement carrying attrition damage. */
interface DamagedPlacement {
  readonly side: BoardSide;
  readonly cardId: string;
  readonly reduction: number;
  readonly strength: number;
}

/** Every board placement that carries a persisted attrition reduction. */
function damagedPlacements(state: RisingState): DamagedPlacement[] {
  const damaged: DamagedPlacement[] = [];
  for (let slotIndex = 0; slotIndex < state.board.length; slotIndex += 1) {
    for (const side of ['player', 'adversary'] as const) {
      for (const member of stackMembers(state.board, slotIndex, side)) {
        const reduction = member.strengthReduction ?? 0;
        if (reduction <= 0) continue;
        const cardId = 'spiritId' in member ? member.spiritId : member.adversaryId;
        damaged.push({
          side,
          cardId,
          reduction,
          strength: effectiveStrength(authoredStrength(side, cardId), reduction),
        });
      }
    }
  }
  return damaged;
}

/** A card that fought at one strength and later fought again at a lower one. */
interface ReusedDamagedCard {
  readonly side: BoardSide;
  readonly cardId: string;
  readonly earlierStrength: number;
  readonly laterStrength: number;
}

/**
 * The cards a match fought **twice**, the second time at a lower strength.
 *
 * A face-off record carries each stack's members at the strength the contest
 * read, so a card whose later appearance is weaker than its earlier one has
 * been damaged in between (only attrition writes a persisted reduction, and
 * only a won contest writes it). This is the observable form of "a damaged
 * stack is reused in a later face-off".
 */
function reusedDamagedCards(summary: HeadlessMatchSummary): ReusedDamagedCard[] {
  const earliest = new Map<string, number>();
  const reused: ReusedDamagedCard[] = [];
  const visit = (record: HarnessFaceOffRecord, side: BoardSide) => {
    const members = side === 'player' ? record.playerMembers : record.adversaryMembers;
    for (const member of members) {
      const key = `${side}:${member.cardId}`;
      const earlier = earliest.get(key);
      if (earlier === undefined) {
        earliest.set(key, member.strength);
        continue;
      }
      if (member.strength < earlier) {
        reused.push({
          side,
          cardId: member.cardId,
          earlierStrength: earlier,
          laterStrength: member.strength,
        });
      }
    }
  };
  for (const record of summary.faceOffs) {
    visit(record, 'player');
    visit(record, 'adversary');
  }
  return reused;
}

/** One mid-match save/load round-trip a match performed. */
interface RoundTripRecord {
  readonly seed: string;
  readonly turn: number;
  readonly damaged: readonly DamagedPlacement[];
}

// ── 1. Flag-on match: completion, damaged reuse, mid-match save/load ──

describe('attrition flag on — a headless match survives save/load and reuses damaged stacks', () => {
  it('plays every committed seed to a rule-driven end, round-tripping the damaged board mid-match', () => {
    setFaceOffAttritionOverride(true);

    const roundTrips: RoundTripRecord[] = [];
    const summaries = INTEGRATION_SEEDS.map((seed) => {
      let roundTripped = false;
      return runHeadlessMatch(seed, {
        mechanic: MECHANIC,
        // The harness hands over the settled state at the start of every turn;
        // the first turn whose board carries attrition damage is round-tripped
        // through the production versioned save/load seam (the same serializer
        // the checkpoint manager uses), then play continues from the restored
        // state.
        checkpoint: (state) => {
          const damaged = damagedPlacements(state);
          if (roundTripped || damaged.length === 0) {
            return state;
          }
          const restored = deserializeRisingStateVersioned(
            serializeRisingStateVersioned(state),
          );
          // A damaged board is new persisted information: the round-trip must
          // return exactly the state it was given, damage included.
          expect(restored).toEqual(state);
          roundTripped = true;
          roundTrips.push({ seed: String(seed), turn: state.turn, damaged });
          return restored;
        },
      });
    });

    // Every match is a real, complete, clean match under the attrition ruleset.
    for (const summary of summaries) {
      expect(summary.illegalTransitions, String(summary.seed)).toEqual([]);
      expect(summary.maskedStalls, String(summary.seed)).toEqual([]);
      expect(summary.gameOver, String(summary.seed)).toBe(true);
      expect(['last-slot', 'deck-exhausted'], String(summary.seed)).toContain(summary.endReason);
      // Attrition actually fired: at least one contest damaged a surviving stack.
      expect(summary.faceOffs.length, String(summary.seed)).toBeGreaterThan(0);
    }

    // At least one match carried damage into a mid-match save/load…
    expect(roundTrips.length).toBeGreaterThan(0);
    for (const record of roundTrips) {
      expect(record.damaged.length, record.seed).toBeGreaterThan(0);
      expect(record.turn, record.seed).toBeGreaterThan(0);
      // The damage the save carried is a real reduction of an authored strength.
      for (const placement of record.damaged) {
        const authored = authoredStrength(placement.side, placement.cardId);
        expect(authored, `${placement.side}:${placement.cardId}`).toBeDefined();
        expect(placement.strength).toBe(authored! - placement.reduction);
        expect(placement.strength).toBeLessThan(authored!);
      }
    }

    // …and at least one match both round-tripped a damaged board and then
    // fought one of those damaged cards again at its reduced strength.
    const reused = summaries.flatMap((summary) =>
      reusedDamagedCards(summary).map((card) => ({ seed: String(summary.seed), ...card })),
    );
    expect(reused.length).toBeGreaterThan(0);
    for (const card of reused) {
      const authored = authoredStrength(card.side, card.cardId);
      expect(authored, `${card.side}:${card.cardId}`).toBeDefined();
      expect(card.laterStrength).toBeLessThan(card.earlierStrength);
      expect(card.laterStrength).toBeLessThan(authored!);
    }
    const roundTrippedSeeds = new Set(roundTrips.map((record) => record.seed));
    const roundTrippedAndReused = reused.filter((card) => roundTrippedSeeds.has(card.seed));
    expect(roundTrippedAndReused.length).toBeGreaterThan(0);
  });

  it('leaves every board undamaged with the flag off (the match-level regression pin)', () => {
    setFaceOffAttritionOverride(false);

    const summaries = INTEGRATION_SEEDS.slice(0, 5).map((seed) =>
      runHeadlessMatch(seed, { mechanic: MECHANIC }),
    );

    for (const summary of summaries) {
      // No placement carries a reduction, and no face-off ever fights a card
      // below its authored strength: the shipped aftermath is untouched.
      expect(damagedPlacements(summary.finalState), String(summary.seed)).toEqual([]);
      for (const record of summary.faceOffs) {
        for (const side of ['player', 'adversary'] as const) {
          const members = side === 'player' ? record.playerMembers : record.adversaryMembers;
          for (const member of members) {
            expect(member.strength, `${summary.seed} ${side}:${member.cardId}`).toBe(
              authoredStrength(side, member.cardId),
            );
          }
        }
      }
      expect(reusedDamagedCards(summary), String(summary.seed)).toEqual([]);
    }
  });
});

// ── 2. Flag-off baseline parity ─────────────────────────────

describe('attrition flag off — the cadence report reproduces the committed baseline', () => {
  it('re-measures the committed 250-seed flag-off sweep and matches it field for field', () => {
    setFaceOffAttritionOverride(false);
    const baseline = readBaseline();
    const options = baselineReportOptions(baseline.seeds, baseline.slotZeroContest.weight);

    const sweep = runHeadlessSweep(sweepSeeds(options.seeds, options.seedPrefix), {
      mechanic: MECHANIC,
      adversaryOptions: { slotZeroContestWeight: options.slotZeroWeight },
    });
    const report = buildReport(sweep, options, []) as unknown as Record<string, unknown>;

    // The whole measured payload — cadence, outcomes, tie metrics, dead ends,
    // disposal, traceability — is the committed baseline, unchanged. Only the
    // two run-identification fields (`generatedAt`, `baseCommit`) may differ.
    expect(measuredPayload(report)).toEqual(measuredPayload(baseline));
  });
});

// ── 3. Flag-on report comparability ─────────────────────────

describe('attrition flag on — the same batch reproduces the committed flag-on report', () => {
  it('re-measures the committed flag-on sweep exactly, cleanly, and materially apart from the flag-off baseline', () => {
    setFaceOffAttritionOverride(true);
    const baseline = readBaseline();
    const options = baselineReportOptions(baseline.seeds, baseline.slotZeroContest.weight);

    const sweep = runHeadlessSweep(sweepSeeds(options.seeds, options.seedPrefix), {
      mechanic: MECHANIC,
      adversaryOptions: { slotZeroContestWeight: options.slotZeroWeight },
    });
    const report = buildReport(sweep, options, []);

    // The committed flag-on sweep (`docs/balance/rising-sweep-250-attrition-first-occupied-shift`) is
    // the reproducible evidence of what the attrition ruleset plays: the fresh
    // run must match its whole measured payload, generation metadata aside.
    const committed = readCommittedReport(FLAG_ON_BASELINE_PATH);
    expect(measuredPayload(report as unknown as Record<string, unknown>)).toEqual(
      measuredPayload(committed),
    );

    // Comparable with the flag-off baseline: same batch, same mechanic label,
    // every match a rule-driven end, nothing masked or illegal.
    expect(report.seeds).toBe(baseline.seeds);
    expect(report.mechanic).toBe(baseline.mechanic);
    expect(
      report.cadence.lastSlotMatches + report.cadence.deckExhaustedMatches,
    ).toBe(baseline.seeds);
    expect(report.deadEnds.maskedStallMatches).toBe(0);
    expect(report.deadEnds.illegalTransitionSeeds).toEqual([]);
    expect(report.deadEnds.endReasons.stuck).toBe(0);
    expect(report.deadEnds.endReasons['turn-cap']).toBe(0);
    expect(report.tieMetrics.resolvedFaceOffs).toBeGreaterThan(0);

    // And the ruleset is genuinely the one measured: a won face-off now damages
    // the victor, so duels end level far more often (the loser's strength is
    // absorbed, not ignored — the measured flag-on rate is 0.484 against the
    // baseline's 0.272 on the same seeds) and the player's average VP falls
    // well below the flag-off baseline.
    expect(report.tieMetrics.faceOffTieRate).toBeGreaterThan(
      baseline.tieMetrics.faceOffTieRate * 1.5,
    );
    expect(report.outcomes.averagePlayerVp).toBeLessThan(
      baseline.outcomes.averagePlayerVp,
    );
  });
});
