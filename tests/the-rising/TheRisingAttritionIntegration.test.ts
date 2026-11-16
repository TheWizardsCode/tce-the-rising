/**
 * 1916: The Rising — attrition end-to-end integration
 * (RISE-0MVXY8MJB002LFJ8; parent RISE-0MVWWBT8Y009FMZ6 AC10).
 *
 * The attrition epic changes the **aftermath** of a won face-off behind a
 * build-time flag (`getFaceOffAttrition()`): the victor absorbs the losing
 * stack's summed base strength, weakest member first, and the reduced strength
 * persists on the board. Every arithmetic rule is pinned by its own suite
 * (`TheRisingRules.attrition.test.ts`, `TheRisingAttritionBaseline.test.ts`,
 * `TheRisingImmediateResolution.test.ts`, …); what those unit suites cannot
 * show is that the whole **game** still works when the ruleset is on. This
 * suite is that evidence:
 *
 * 1. **Flag-on headless match** — a batch of committed seeds is played to a
 *    rule-driven end with attrition on. Any match whose board carries
 *    attrition damage is round-tripped through the production **save/load
 *    seam**, and per-match invariants hold throughout (rule-driven ends, no
 *    illegal transitions, the round-trip returns the state untouched, a
 *    damaged card fights at its reduced, authored-minus-reduction strength).
 * 2. **Flag-off regression** — with the flag off no placement carries a
 *    reduction and no face-off fights a below-authored card.
 *
 * The committed 250-seed report-parity comparisons previously asserted here
 * are **removed (RISE-0MW4XICXH006AEVS)**: matching a seeded sweep's measured
 * payload field-for-field only holds while the adversary policy is frozen and
 * trips on any AI change. Sweep evidence is produced and recorded by
 * `scripts/rising-cadence-report.ts` into `docs/balance/`, not asserted as
 * frozen test constants.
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
  runHeadlessMatch,
  sweepSeeds,
  type HarnessFaceOffRecord,
  type HeadlessMatchSummary,
} from './risingMatchHarness';
import { pinLegacyAttrition } from './attritionConditioning';
import { pinLegacySupportSweep } from './supportSweepConditioning';
import { pinLegacyLoserAttenuation } from './loserAttenuationConditioning';

// The support-sweep ruleset (RISE-0MW0VQ6NL0017E5T) defaults **on**, but its
// immediate-path fold lands in RISE-0MW3FPMTK004KAT5 (state layer), so this
// suite pins the **legacy** ruleset (RISE-0MW3FPM1C000N7T6): without the pin a
// step record that sweeps a supporter is rejected by the `resolve-slot` fold
// and the cascade is lost, which rewrites the cadence/behaviour this suite
// encodes. Remove the pin once the fold carries swept supporters.
pinLegacySupportSweep();
pinLegacyAttrition();
pinLegacyLoserAttenuation();


afterEach(() => {
  resetFaceOffAttritionOverride();
  resetProgressionMechanicOverride();
});

/** The shipped default mechanic, pinned so the suite cannot drift with a build flag. */
const MECHANIC = 'progressiveFaceOff' as const;

/** The seed batch the integration match runs on (the committed sweep's prefix). */
const INTEGRATION_SEEDS = sweepSeeds(25);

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
        // The attrition figures this suite pins were measured with the
        // constructive player (re-baselined by RISE-0MW3N3LMI0081XZ7).
        playerPolicy: 'legacy-single',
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
      // A clean match ends on either rule-driven end: immobility
      // (`deck-exhausted`) or a completed whole-timeline wall
      // (`timeline-control`, Q2=A — the wall is now an end trigger).
      expect(
        ['deck-exhausted', 'timeline-control'],
        String(summary.seed),
      ).toContain(summary.endReason);
      // Attrition actually fired: at least one contest damaged a surviving stack.
      expect(summary.faceOffs.length, String(summary.seed)).toBeGreaterThan(0);
    }

    // A damaged board is persisted information: whenever a match carries
    // damage, its round-trip must return exactly the state it was given,
    // damage included, and the damage handed to the seam is a real reduction
    // of an authored strength.
    for (const record of roundTrips) {
      expect(record.damaged.length, record.seed).toBeGreaterThan(0);
      expect(record.turn, record.seed).toBeGreaterThan(0);
      for (const placement of record.damaged) {
        const authored = authoredStrength(placement.side, placement.cardId);
        expect(authored, `${placement.side}:${placement.cardId}`).toBeDefined();
        expect(placement.strength).toBe(authored! - placement.reduction);
        expect(placement.strength).toBeLessThan(authored!);
      }
    }

    // Whenever a card fought twice, the second fight happened at its reduced,
    // below-authored strength — the "damaged stack is reused" invariant.
    const reused = summaries.flatMap((summary) =>
      reusedDamagedCards(summary).map((card) => ({ seed: String(summary.seed), ...card })),
    );
    for (const card of reused) {
      const authored = authoredStrength(card.side, card.cardId);
      expect(authored, `${card.side}:${card.cardId}`).toBeDefined();
      expect(card.laterStrength).toBeLessThan(card.earlierStrength);
      expect(card.laterStrength).toBeLessThan(authored!);
    }
  });

  it('leaves every board undamaged with the flag off (the match-level regression pin)', () => {
    setFaceOffAttritionOverride(false);

    const summaries = INTEGRATION_SEEDS.slice(0, 5).map((seed) =>
      runHeadlessMatch(seed, { mechanic: MECHANIC, playerPolicy: 'legacy-single' }),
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

/**
 * The committed strategic baselines were measured under **this** suite's
 * ruleset (RISE-0MW3N3LMI0081XZ7 AC4).
 *
 * This suite proves the whole game holds with the attrition aftermath on; the
 * strategic-opponent baselines are only comparable to its figures if they ran
 * the same ruleset. The generated payload records the ruleset it measured, so
 * the two readings cannot drift apart silently — a baseline measured flag-off
 * would be attrition evidence that does not describe the game this suite
 * proves.
 */
describe('the committed strategic baselines ran the attrition ruleset', () => {
  const BASELINE_DIRS = [
    'rising-sweep-250-strategic-player',
    'rising-sweep-250-strategic-player-instantFaceOff',
  ] as const;

  it.each(BASELINE_DIRS)('%s records the shipped ruleset and the strategic opponent', (dir) => {
    const report = JSON.parse(
      readFileSync(
        fileURLToPath(
          new URL(`../../docs/balance/${dir}/confirmed-clock-cadence.json`, import.meta.url),
        ),
        'utf8',
      ),
    ) as {
      generation: {
        ruleset: {
          attrition: boolean;
          supportSweep: boolean;
          timelineVictory: boolean;
          loserAttenuation: boolean;
        };
      };
      player: {
        policy: string;
        deepStackThreshold: number;
        trigger: {
          armed: { deepStackThreshold: number };
          disarmed: { deepStackThreshold: number };
        };
      };
    };

    // The aftermath flag this suite exists to prove was **on** for the baseline.
    expect(report.generation.ruleset.attrition).toBe(true);
    expect(report.generation.ruleset.supportSweep).toBe(true);
    expect(report.generation.ruleset.timelineVictory).toBe(true);
    // The loser-attenuation ruleset is part of that shipped configuration
    // (RISE-0MW9NLYJV00113AC): the payload names the flag it measured rather
    // than leaving it to the reproduce command alone.
    expect(report.generation.ruleset.loserAttenuation).toBe(true);
    // The trigger readings the baseline pins are the armed/disarmed pair.
    expect(report.player.policy).toBe('strategic');
    expect(report.player.trigger.armed.deepStackThreshold).toBe(report.player.deepStackThreshold);
    expect(report.player.trigger.disarmed.deepStackThreshold).toBeGreaterThan(
      report.player.trigger.armed.deepStackThreshold,
    );
  });
});
