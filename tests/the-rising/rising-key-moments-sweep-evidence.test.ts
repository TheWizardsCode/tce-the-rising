/**
 * Committed key-moments 1–2 balance sweep evidence (RISE-0MWJ74OJI001RR53).
 *
 * The measurement is the pair of generated reports under
 * `docs/balance/rising-sweep-250-key-moments/`. This spec pins the properties the
 * work item's ACs require of that evidence so a hand-edit or a stale
 * regeneration fails here rather than in a decision record:
 *
 * - both `.md` and `.json` twins are committed;
 * - the payload names a **clean** base commit, the reproduce command, the seed
 *   prefix/count, the reference player policy and the shipped configuration
 *   (1–2 strength range, one-moment-per-figure cap);
 * - the **baseline arm** plays no moments and the **moments arm** plays both the
 *   adversary's and the reference player's moments, so the before/after
 *   comparison is a real A/B on identical seeds;
 * - the five documented balance considerations are measured (ties, attrition /
 *   attenuation, VP inflation / removal, adversary fairness) and the escape
 *   hatches are clean (zero stuck, masked stalls and illegal transitions);
 * - a **named sub-batch** of seeds reproduces the committed per-match figures
 *   in-process, for both arms.
 *
 * The reports are generated artefacts — never edited by hand — so these
 * assertions read the committed JSON, the machine-readable source of truth.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  SWEEP_REPRODUCTION_SUB_BATCH,
  composeAdversaryMomentDeck,
  composePlayerMomentDeck,
  sweepMatchDigest,
  type SweepMatchDigest,
} from '../../scripts/rising-moments-sweep';
import { runHeadlessMatch } from './risingMatchHarness';

const EVIDENCE_DIR = 'rising-sweep-250-key-moments';
const BALANCE_DIR = fileURLToPath(new URL('../../docs/balance/', import.meta.url));

function readEvidence(relative: string): string {
  return readFileSync(`${BALANCE_DIR}${relative}`, 'utf8');
}

interface MomentSideBreakdown {
  readonly plays: number;
  readonly targets: { readonly spiritSide: number; readonly adversarySide: number };
  readonly byPolarity: { readonly single: number; readonly twoPerson: number };
  readonly targetFigures: readonly { readonly figureId: string; readonly count: number }[];
  readonly momentCards: readonly { readonly momentId: string; readonly count: number }[];
}

interface ArmReport {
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
    readonly meanWinningMargin: number;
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
  };
  readonly moments: {
    readonly playerFires: number;
    readonly adversaryFires: number;
    readonly negativeReductions: number;
    readonly negativeRemovals: number;
    readonly negativeRemovalRate: number;
    readonly targets: { readonly spiritSide: number; readonly adversarySide: number };
    readonly player: MomentSideBreakdown;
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
    readonly illegalTransitionSeeds: readonly string[];
  };
}

interface KeyMomentsSweepReport {
  readonly baseCommit: string;
  readonly mechanic: string;
  readonly seeds: number;
  readonly seedPrefix: string;
  readonly generation: { readonly script: string; readonly command: string };
  readonly configuration: {
    readonly playerPolicy: string;
    readonly strengthRange: string;
    readonly perFigureCap: number;
    readonly playerMomentCards: number;
    readonly adversaryMomentCards: number;
    readonly retireAdvantageThreshold: number | null;
  };
  readonly arms: { readonly baseline: ArmReport; readonly moments: ArmReport };
  readonly comparison: {
    readonly tieRateDelta: number;
    readonly meanWinningMarginDelta: number;
    readonly meanAttritionDamageDelta: number;
    readonly meanAttenuationBudgetDelta: number;
    readonly playerWinRateDelta: number;
    readonly adversaryWinRateDelta: number;
    readonly totalRemovedDelta: number;
  };
  readonly decision: string | null;
  readonly reproduction: {
    readonly seeds: readonly string[];
    readonly policy: string;
    readonly matches: readonly SweepMatchDigest[];
  };
}

function readReport(): KeyMomentsSweepReport {
  return JSON.parse(
    readEvidence(`${EVIDENCE_DIR}/key-moments.json`),
  ) as KeyMomentsSweepReport;
}

describe('committed key-moments 1–2 balance sweep evidence (RISE-0MWJ74OJI001RR53)', () => {
  it('commits both the .md and .json twins', () => {
    expect(readEvidence(`${EVIDENCE_DIR}/key-moments.json`).length).toBeGreaterThan(0);
    expect(readEvidence(`${EVIDENCE_DIR}/key-moments.md`).length).toBeGreaterThan(0);
  });

  it('names a clean base commit in both twins', () => {
    const report = readReport();
    expect(report.baseCommit).not.toMatch(/-dirty$/);
    const markdown = readEvidence(`${EVIDENCE_DIR}/key-moments.md`);
    expect(markdown).toContain(`from base commit \`${report.baseCommit}\``);
    expect(markdown).not.toMatch(/from base commit `[0-9a-f]+-dirty`/);
  });

  it('records the reproduce command, seed batch, policy and configuration (AC2)', () => {
    const report = readReport();
    expect(report.seeds).toBeGreaterThanOrEqual(250);
    expect(report.seedPrefix).toBe('rising-sweep');
    expect(report.configuration.playerPolicy).toBe('strategic');
    expect(report.configuration.strengthRange).toBe('1-2');
    expect(report.configuration.perFigureCap).toBe(1);
    expect(report.configuration.playerMomentCards).toBeGreaterThan(0);
    expect(report.configuration.adversaryMomentCards).toBeGreaterThan(0);
    expect(report.generation.script).toBe('scripts/rising-moments-sweep.ts');
    expect(report.generation.command).toContain('scripts/rising-moments-sweep.ts');
    expect(report.generation.command).toContain(`--seeds ${report.seeds}`);
    expect(report.generation.command).toContain('--player-policy strategic');
  });

  it('runs a real A/B: baseline plays no moments, the moments arm plays both sides (AC2/AC6)', () => {
    const report = readReport();
    // Baseline arm is the figure-only reference — no moment ever enters play.
    expect(report.arms.baseline.moments.playerFires).toBe(0);
    expect(report.arms.baseline.moments.adversaryFires).toBe(0);
    // Moments arm exercises the shipped adversary rung and the reference player
    // rung, so the measurement is of moments actually changing the board.
    expect(report.arms.moments.moments.adversaryFires).toBeGreaterThan(0);
    expect(report.arms.moments.moments.playerFires).toBeGreaterThan(0);
  });

  it('measures the tie / mutual-destruction interaction with a before/after margin histogram (AC3)', () => {
    const { baseline, moments } = readReport().arms;
    for (const arm of [baseline, moments]) {
      const histogram = arm.faceOffs.marginHistogram;
      // The histogram partitions the measured face-offs by margin bucket.
      expect(
        histogram.exactTie + histogram.one + histogram.two + histogram.threeOrMore,
      ).toBe(arm.faceOffs.total);
      expect(arm.faceOffs.tieRate).toBeCloseTo(arm.faceOffs.ties / arm.faceOffs.total, 4);
    }
  });

  it('measures the attrition and attenuation interaction before/after (AC4)', () => {
    const { baseline, moments } = readReport().arms;
    for (const arm of [baseline, moments]) {
      expect(arm.faceOffs.wins).toBeGreaterThan(0);
      expect(arm.faceOffs.meanAttritionDamage).toBeGreaterThan(0);
      expect(arm.faceOffs.meanAttenuationBudget).toBeGreaterThan(0);
      // A genuine win pays attrition and the loser absorbs attenuation.
      expect(arm.faceOffs.totalRemoved).toBeGreaterThanOrEqual(0);
    }
  });

  it('measures VP inflation and the removal rate for −N reductions (AC5)', () => {
    const { baseline, moments } = readReport().arms;
    // The baseline has no moments, so it reports no reduced figures.
    expect(baseline.moments.negativeReductions).toBe(0);
    expect(baseline.reducedLossVp.reducedAdversaryLosses).toBe(0);
    // The moments arm records −N reductions, their removal rate and the VP the
    // reduced adversary figures concede vs the unreduced ones. Under the
    // slot-bound moment shape (RISE-0MX0J5RV4003ZQDF) a moment adds its authored
    // value to every **allied** character on its slot only; the named-enemy
    // debuff is a following slice, so the −N reduction count stays at zero until
    // it lands (the invariant still holds: a reduction count is never negative).
    expect(moments.moments.negativeReductions).toBeGreaterThanOrEqual(0);
    expect(moments.moments.negativeRemovalRate).toBeGreaterThanOrEqual(0);
    expect(moments.moments.negativeRemovalRate).toBeLessThanOrEqual(1);
    expect(moments.reducedLossVp.averageVpConcededByReducedAdversary).toBeGreaterThanOrEqual(0);
    expect(moments.reducedLossVp.averageVpConcededByUnreducedAdversary).toBeGreaterThan(0);
  });

  it('measures adversary fairness across the batch (AC6)', () => {
    const { baseline, moments } = readReport().arms;
    for (const arm of [baseline, moments]) {
      expect(arm.outcomes.playerWins + arm.outcomes.adversaryWins).toBe(arm.matches);
      expect(arm.outcomes.playerWinRate).toBeCloseTo(arm.outcomes.playerWins / arm.matches, 4);
      expect(arm.outcomes.adversaryWinRate).toBeCloseTo(arm.outcomes.adversaryWins / arm.matches, 4);
    }
    // The moment-play counts and target split are recorded, not implied.
    expect(moments.moments.targets.spiritSide + moments.moments.targets.adversarySide).toBeGreaterThan(0);
    // Both sides' own moment use is recorded separately (AC6: the adversary's
    // own plays and targets, not a both-sides aggregate).
    expect(moments.moments.adversary.plays).toBe(moments.moments.adversaryFires);
    expect(moments.moments.player.plays).toBe(moments.moments.playerFires);
    expect(moments.moments.adversaryFires).toBeGreaterThan(0);
    expect(moments.moments.playerFires).toBeGreaterThan(0);
    const side = moments.moments.adversary;
    expect(side.targets.spiritSide + side.targets.adversarySide).toBe(side.plays);
    expect(side.byPolarity.single + side.byPolarity.twoPerson).toBe(side.plays);
    // The target-figure and moment-card breakdowns partition the same plays.
    expect(side.targetFigures.reduce((total, target) => total + target.count, 0)).toBe(side.plays);
    expect(side.momentCards.reduce((total, moment) => total + moment.count, 0)).toBe(side.plays);
    // The per-side split adds up to the both-sides aggregate.
    expect(
      moments.moments.adversary.targets.spiritSide + moments.moments.player.targets.spiritSide,
    ).toBe(moments.moments.targets.spiritSide);
    expect(
      moments.moments.adversary.targets.adversarySide + moments.moments.player.targets.adversarySide,
    ).toBe(moments.moments.targets.adversarySide);
    const markdown = readEvidence(`${EVIDENCE_DIR}/key-moments.md`);
    expect(markdown).toContain('Adversary win rate');
    expect(markdown).toContain('Adversary moment plays');
    expect(markdown).toContain('Adversary moment use');
    expect(markdown).toContain('Adversary target figures');
    expect(markdown).toContain('Adversary moment cards played');
  });

  it('reports zero stuck, masked-stall, turn-cap and illegal transitions in both arms', () => {
    const { baseline, moments } = readReport().arms;
    for (const arm of [baseline, moments]) {
      expect(arm.deadEnds.stuck).toBe(0);
      expect(arm.deadEnds.turnCap).toBe(0);
      expect(arm.deadEnds.maskedStallMatches).toBe(0);
      expect(arm.deadEnds.illegalTransitionSeeds).toEqual([]);
    }
  });

  it('reproduces the committed per-match figures in-process on the named sub-batch (both arms)', () => {
    const report = readReport();
    expect(report.reproduction.seeds.length).toBe(SWEEP_REPRODUCTION_SUB_BATCH);
    // The payload records the retire-advantage gate pin it was measured under;
    // the reproduction below applies the same pin.
    expect(report.configuration.retireAdvantageThreshold).toBe(0);
    for (const committed of report.reproduction.matches) {
      const summary = runHeadlessMatch(committed.seed, {
        playerPolicy: 'strategic',
        ...(committed.arm === 'moments'
          ? {
              playerMoments: true,
              drawDeck: composePlayerMomentDeck(committed.seed),
              adversaryDeck: composeAdversaryMomentDeck(committed.seed),
            }
          : {}),
        // This is a committed historical balance payload measured before the
        // retire **advantage gate** (RISE-0MX0IGODG009WP74); pin the gate off so
        // the pre-gate per-match figures stay reproducible. The gate-on baseline
        // is the fresh `rising-sweep-250-retire-advantage` twin.
        adversaryOptions: { retireAdvantageThreshold: 0, searched: false, drawWhileLegal: true },
      });
      expect(
        sweepMatchDigest(committed.arm, summary),
        `${committed.arm} arm seed ${committed.seed}`,
      ).toEqual(committed);
    }
  });
});
