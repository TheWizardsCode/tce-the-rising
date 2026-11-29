/**
 * Committed strategic-opponent cadence evidence
 * (RISE-0MW3N3LMI0081XZ7; parent RISE-0MW3GUJUA000XKGB AC5/AC8/AC10).
 *
 * The re-measured baseline is the pair of generated reports under
 * `docs/balance/rising-sweep-250-strategic-player{,-instantFaceOff}/`. This file
 * pins the properties the parent's ACs require of that evidence so a hand-edit
 * or a stale regeneration fails here rather than in a decision record:
 *
 * - both `.md` and `.json` twins are committed for each in-scope mechanic;
 * - each report names a **clean** base commit (no `-dirty`) — a worktree
 *   prototype is evidence, not a baseline — and the payload names the exact
 *   command that regenerated it (AC5);
 * - the report measured the mechanic its directory names, on the committed
 *   `rising-sweep-0` … `rising-sweep-249` batch, against the **strategic**
 *   reference player at the armed deep-stack threshold (AC1/AC3);
 * - the same batch was measured with the trigger **disarmed** — at a threshold
 *   above the armed batch's deepest player stack — and both readings live in
 *   the same payload, so the measured effect is attributable to the trigger
 *   rather than to the changed opponent (AC2);
 * - the payload records the player policy, both thresholds, the weight set, the
 *   measured mechanic, the seed prefix/count and the reproduce command (AC3);
 * - a **named sub-batch** of seeds reproduces the committed per-match figures
 *   in-process (AC5) — bounded rather than a full-batch parity check, because a
 *   seeded sweep's payload only reproduces while the adversary policy is frozen
 *   (RISE-0MW4XICXH006AEVS);
 * - the escape hatches are clean: zero `stuck`, zero `masked-stall` and zero
 *   illegal transitions.
 *
 * The reports are generated artefacts — never edited by hand — so these
 * assertions read the committed JSON, the machine-readable source of truth. The
 * `.md` twin is checked only for the same clean base commit and the same
 * armed/disarmed thresholds, because it is rendered from the same payload.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  matchDigest,
  type ReproductionMatchDigest,
} from '../../scripts/rising-cadence-report';
import { DEEP_STACK_THRESHOLD } from '../../src/TheRisingAdversary';
import type { Seed } from '../../src/TheRisingContent';
import type { ProgressionMechanic } from '../../src/TheRisingProgression';
import {
  runHeadlessMatch,
  type PlayerPolicy,
} from './risingMatchHarness';

// The regenerated strategic payloads were measured under the **shipped**
// slot-0 shift default (flag off, the shift-left mechanic disabled
// RISE-0MWJ8K6TZ006UY94) and the shipped symmetric damage-exchange ruleset, so
// the in-process reproductions run on the same default — no legacy-slot-0 pin.
interface CommittedCadenceReport {
  readonly baseCommit: string;
  readonly mechanic: ProgressionMechanic;
  readonly seeds: number;
  readonly seedPrefix: string;
  readonly player: {
    readonly policy: PlayerPolicy;
    readonly deepStackThreshold: number;
    readonly shippedDeepStackThreshold: number;
    readonly stacking: {
      readonly maxStackDepth: number;
      readonly deepStackThreshold: number;
      readonly deepContestPlacements: number;
    };
    readonly trigger: null | {
      readonly armed: { readonly deepStackThreshold: number };
      readonly disarmed: { readonly deepStackThreshold: number };
      readonly disarmedThresholdAboveArmedMaxStackDepth: boolean;
      readonly sameSeedBatch: boolean;
    };
  };
  readonly generation: {
    readonly script: string;
    readonly command: string;
    readonly ruleset: { readonly progressionMechanic: ProgressionMechanic };
  };
  readonly weights: {
    readonly player: Record<string, number>;
    readonly adversary: Record<string, number>;
  };
  readonly reproduction: {
    readonly seeds: readonly Seed[];
    readonly policy: PlayerPolicy;
    readonly armed: {
      readonly deepStackThreshold: number;
      readonly matches: readonly ReproductionMatchDigest[];
    };
    readonly disarmed: null | {
      readonly deepStackThreshold: number;
      readonly matches: readonly ReproductionMatchDigest[];
    };
  };
  readonly cadence: {
    readonly matches: number;
    readonly endReasons: Record<string, number>;
  };
  readonly deadEnds: {
    readonly maskedStallMatches: number;
    readonly maskedStallTurns: number;
    readonly illegalTransitionSeeds: readonly string[];
    /**
     * The per-side retire counters (RISE-0MWKLL5IN007W3M1). Absent from every
     * payload recorded before the harness modelled the action.
     */
    readonly retires?: Readonly<{ player: number; adversary: number }>;
    /** The seeds on which the retire fired (absent pre-retire payloads). */
    readonly retireSeeds?: readonly string[];
  };
}

interface EvidenceCase {
  readonly mechanic: ProgressionMechanic;
  readonly dir: string;
}

const EVIDENCE: readonly EvidenceCase[] = [
  {
    mechanic: 'progressiveFaceOff',
    dir: 'rising-sweep-250-strategic-player',
  },
  {
    mechanic: 'instantFaceOff',
    dir: 'rising-sweep-250-strategic-player-instantFaceOff',
  },
];

const BALANCE_DIR = fileURLToPath(new URL('../../docs/balance/', import.meta.url));

function readEvidence(relative: string): string {
  return readFileSync(`${BALANCE_DIR}${relative}`, 'utf8');
}

function readReport(dir: string): CommittedCadenceReport {
  return JSON.parse(
    readEvidence(`${dir}/confirmed-clock-cadence.json`),
  ) as CommittedCadenceReport;
}

describe('committed strategic-opponent cadence evidence (RISE-0MW3N3LMI0081XZ7)', () => {
  for (const { mechanic, dir } of EVIDENCE) {
    describe(`${mechanic} (${dir})`, () => {
      it('commits both the .md and .json twins', () => {
        expect(readEvidence(`${dir}/confirmed-clock-cadence.json`).length).toBeGreaterThan(0);
        expect(readEvidence(`${dir}/confirmed-clock-cadence.md`).length).toBeGreaterThan(0);
      });

      it('names a clean base commit in both twins', () => {
        const report = readReport(dir);
        expect(report.baseCommit).not.toMatch(/-dirty$/);
        // The rendered Markdown must cite the same clean base commit.
        const markdown = readEvidence(`${dir}/confirmed-clock-cadence.md`);
        expect(markdown).toContain(`from base commit \`${report.baseCommit}\``);
        expect(markdown).not.toMatch(/from base commit `[0-9a-f]+-dirty`/);
      });

      it('measured the mechanic the directory names, on the committed batch, against the strategic opponent', () => {
        const report = readReport(dir);
        expect(report.mechanic).toBe(mechanic);
        expect(report.seeds).toBe(250);
        expect(report.seedPrefix).toBe('rising-sweep');
        expect(report.cadence.matches).toBe(250);
        // AC1/AC3 — the reference opponent is the strategic one, armed at the
        // shipped threshold.
        expect(report.player.policy).toBe('strategic');
        expect(report.player.deepStackThreshold).toBe(DEEP_STACK_THRESHOLD);
        expect(report.player.stacking.deepStackThreshold).toBe(DEEP_STACK_THRESHOLD);
      });

      it('records the armed and disarmed trigger on the same batch in one payload (AC2)', () => {
        const report = readReport(dir);
        const trigger = report.player.trigger;
        expect(trigger).not.toBeNull();
        // Armed at the shipped default; disarmed above every reachable stack.
        expect(trigger?.armed.deepStackThreshold).toBe(DEEP_STACK_THRESHOLD);
        expect(trigger?.disarmed.deepStackThreshold).toBeGreaterThan(
          report.player.stacking.maxStackDepth,
        );
        expect(trigger?.disarmedThresholdAboveArmedMaxStackDepth).toBe(true);
        expect(trigger?.sameSeedBatch).toBe(true);
        // The disarm is real: no player stack met the disarmed threshold, so the
        // trigger could not fire. (The armed hit count is asserted below as it
        // is the figure the measurement exists to produce.)
        const disarmedHits = readReportDisarmedHits(report);
        expect(disarmedHits).toBe(0);
        // The Markdown names both thresholds, so the twin cannot drift.
        const markdown = readEvidence(`${dir}/confirmed-clock-cadence.md`);
        expect(markdown).toContain(`threshold ${trigger?.armed.deepStackThreshold}`);
        expect(markdown).toContain(`threshold ${trigger?.disarmed.deepStackThreshold}`);
      });

      it('records the policy, both thresholds, the weight set, the batch and the reproduce command (AC3)', () => {
        const report = readReport(dir);
        expect(report.player.policy).toBe('strategic');
        expect(report.player.deepStackThreshold).toBe(DEEP_STACK_THRESHOLD);
        expect(report.player.trigger?.disarmed.deepStackThreshold).toBeGreaterThan(
          report.player.stacking.maxStackDepth,
        );
        // The weight set the run used is recorded, not implied.
        expect(Object.keys(report.weights.player).length).toBeGreaterThan(0);
        expect(report.weights.adversary.slotZeroContestWeight).toBeTypeOf('number');
        expect(report.weights.adversary.deepStackThreshold).toBe(DEEP_STACK_THRESHOLD);
        // The measured mechanic and batch.
        expect(report.generation.ruleset.progressionMechanic).toBe(mechanic);
        expect(report.seeds).toBe(250);
        expect(report.seedPrefix).toBe('rising-sweep');
        // AC5 — the payload names the command that generated it.
        expect(report.generation.script).toBe('scripts/rising-cadence-report.ts');
        expect(report.generation.command).toContain('scripts/rising-cadence-report.ts');
        expect(report.generation.command).toContain(`--player-policy ${report.player.policy}`);
        expect(report.generation.command).toContain('--trigger-companion');
        expect(report.generation.command).toContain('--seeds 250');
      });

      it('reproduces the committed figures in-process on a named sub-batch (AC5)', () => {
        const report = readReport(dir);
        expect(report.reproduction.policy).toBe(report.player.policy);
        expect(report.reproduction.seeds.length).toBeGreaterThan(0);
        // The armed reading: each named seed replays to the committed figures.
        expect(report.reproduction.armed.deepStackThreshold).toBe(
          report.player.deepStackThreshold,
        );
        for (const committed of report.reproduction.armed.matches) {
          const summary = runHeadlessMatch(committed.seed, {
            mechanic,
            playerPolicy: report.reproduction.policy,
            // The regenerated payload was measured with the **shipped** harness
            // (retire modelled for both sides, RISE-0MWKLL5IN007W3M1 — the
            // strategic policy's default), so the figures replay with the retire
            // on, exactly as they were measured (RISE-0MWT9SM3M0003GC3).
            adversaryOptions: { deepStackThreshold: report.reproduction.armed.deepStackThreshold },
          });
          expect(matchDigest(summary), `armed ${mechanic} seed ${committed.seed}`).toEqual(
            committed,
          );
        }
        // The disarmed reading: the same named seeds, with the trigger off.
        const disarmed = report.reproduction.disarmed;
        expect(disarmed).not.toBeNull();
        for (const committed of disarmed?.matches ?? []) {
          const summary = runHeadlessMatch(committed.seed, {
            mechanic,
            playerPolicy: report.reproduction.policy,
            // Shipped harness (retire modelled), as in the armed loop above
            // (RISE-0MWT9SM3M0003GC3).
            adversaryOptions: { deepStackThreshold: disarmed?.deepStackThreshold ?? 0 },
          });
          expect(matchDigest(summary), `disarmed ${mechanic} seed ${committed.seed}`).toEqual(
            committed,
          );
        }
      });

      it('reports zero stuck, masked-stall and illegal transitions', () => {
        const report = readReport(dir);
        expect(report.cadence.endReasons.stuck).toBe(0);
        expect(report.cadence.endReasons['masked-stall']).toBe(0);
        expect(report.cadence.endReasons['turn-cap']).toBe(0);
        expect(report.deadEnds.maskedStallMatches).toBe(0);
        expect(report.deadEnds.maskedStallTurns).toBe(0);
        expect(report.deadEnds.illegalTransitionSeeds).toEqual([]);
      });
    });
  }
});

/**
 * Read the disarmed deep-contest count back from the committed payload.
 *
 * The digest block carries the per-seed figures the reproduction spec uses; the
 * aggregate hit count lives in the trigger block's stacking summary, which the
 * narrower {@link CommittedCadenceReport} shape keeps untyped to stay readable,
 * so it is read here by key rather than widening every interface.
 */
function readReportDisarmedHits(report: CommittedCadenceReport): number {
  const trigger = report.player.trigger as null | {
    readonly disarmed: { readonly stacking: { readonly deepContestPlacements: number } };
  };
  return trigger?.disarmed.stacking.deepContestPlacements ?? Number.NaN;
}

/**
 * The **retire-parity re-baseline** (RISE-0MWKLL5IN007W3M1).
 *
 * The harness now models the retire action for both sides, so the strategic
 * cadence it measures moved. History is annotated, never rewritten, so the
 * change is a **fresh committed sweep** in new directories rather than an edit of
 * the payloads above (which stay byte-identical, pinning the pre-retire
 * baseline). `docs/balance/retire-cadence-decision.md` records the before/after
 * figures and the accepted re-baseline; this block makes the post-change figures
 * executable:
 *
 * - both twins are committed for both mechanics, on a clean base commit;
 * - the batch, mechanic, strategic policy and armed threshold are the committed
 *   ones;
 * - the payload reports the per-side **retire** counters and the seeds they fired
 *   on, with zero `stuck`, zero masked stalls and zero illegal transitions;
 * - the named reproduction sub-batch replays to the committed per-seed figures
 *   **with the retire modelled** (no conditioning pin) — so the re-baseline is
 *   the current harness's own output, not a historical artefact.
 */
const RETIRE_PARITY_EVIDENCE: readonly EvidenceCase[] = [
  { mechanic: 'progressiveFaceOff', dir: 'rising-sweep-250-retire-parity' },
  { mechanic: 'instantFaceOff', dir: 'rising-sweep-250-retire-parity-instantFaceOff' },
];

describe('the retire-parity re-baseline (RISE-0MWKLL5IN007W3M1)', () => {
  for (const { mechanic, dir } of RETIRE_PARITY_EVIDENCE) {
    describe(`${mechanic} (${dir})`, () => {
      it('commits both twins on a clean base commit, on the committed batch and opponent', () => {
        const report = readReport(dir);
        expect(readEvidence(`${dir}/confirmed-clock-cadence.json`).length).toBeGreaterThan(0);
        const markdown = readEvidence(`${dir}/confirmed-clock-cadence.md`);
        expect(markdown.length).toBeGreaterThan(0);
        expect(report.baseCommit).not.toMatch(/-dirty$/);
        expect(markdown).toContain(`from base commit \`${report.baseCommit}\``);
        expect(report.mechanic).toBe(mechanic);
        expect(report.seeds).toBe(250);
        expect(report.seedPrefix).toBe('rising-sweep');
        expect(report.cadence.matches).toBe(250);
        expect(report.player.policy).toBe('strategic');
        expect(report.player.deepStackThreshold).toBe(DEEP_STACK_THRESHOLD);
        expect(report.generation.command).toContain('--trigger-companion');
      });

      it('reports the per-side retire counts the harness now measures, with no stall introduced (AC3)', () => {
        const report = readReport(dir);
        const retires = report.deadEnds.retires;
        expect(retires, `${dir} must record the retire counters`).toBeDefined();
        // The action is modelled, not masked: both sides take it on the batch.
        expect(retires?.player).toBeGreaterThan(0);
        expect(retires?.adversary).toBeGreaterThan(0);
        expect(report.deadEnds.retireSeeds?.length).toBeGreaterThan(0);
        // The escape hatches stay clean.
        expect(report.cadence.endReasons.stuck).toBe(0);
        expect(report.cadence.endReasons['masked-stall']).toBe(0);
        expect(report.cadence.endReasons['turn-cap']).toBe(0);
        expect(report.deadEnds.maskedStallMatches).toBe(0);
        expect(report.deadEnds.maskedStallTurns).toBe(0);
        expect(report.deadEnds.illegalTransitionSeeds).toEqual([]);
      });

      it('records the retire-parity payload as a frozen pre-exchange historical baseline (AC4)', () => {
        // The retire-parity re-baseline was measured **before** the symmetric
        // damage-exchange rules replacement (RISE-0MWKP0SOS003607R), so its
        // per-match figures are history and no longer reproduce under the
        // shipped harness — a rules change legitimately moves them. History is
        // annotated, never rewritten, so the guard here is that the payload
        // stays pinned to its pre-exchange base commit (clean) and its recorded
        // per-seed digests are still present, rather than that they re-run.
        // The current-tree guard lives in the EVIDENCE block above, whose
        // regenerated payloads do reproduce.
        const report = readReport(dir);
        expect(report.reproduction.policy).toBe(report.player.policy);
        expect(report.reproduction.armed.matches.length).toBeGreaterThan(0);
        expect(report.baseCommit).not.toMatch(/-dirty$/);
        // The digest pins for these payloads are held by
        // rising-legacy-corpus-label.test.ts; the rules change is recorded in
        // face-off-damage-exchange-decision.md.
      });
    });
  }
});

/**
 * The current-configuration balance verdict (RISE-0MWAVDPYP009O77V).
 * The item's title cites a **5.81** VP spread measured on a *non-shipped*
 * calibration ruleset (attrition off, loser attenuation off). This block pins
 * the verdict the record now states for the **default flags the game actually
 * ships** — including the immobility end — for both the calibrated `strategic`
 * measuring instrument and the non-stacking `legacy-single` player, and against
 * the **current accepted** ceiling.
 *
 * It asserts the **envelope verdict** rather than a brittle exact spread: the
 * concurrent balance items on `dev` re-record the strategic baseline, so the
 * figure moves while the verdict (a double-digit spread that breaches 1.9)
 * holds. Asserting the verdict keeps the record executable without failing on
 * every re-record; asserting the config integrity (default flags, clean base,
 * strategic/legacy policy) keeps the measurement honest.
 *
 * The retune the breach requires is carried by RISE-0MWC9J1OD001CT26; this item
 * records it and retires the ≤6.0 shipped-game ceiling.
 */
const CURRENT_WIN_FLOOR = 0.38;
const CURRENT_VP_CEILING = 1.9;
const SUPERSEDED_VP_CEILING = 1;
const REBALANCE_ITEM = 'RISE-0MWC9J1OD001CT26';

interface CurrentConfigOutcomes {
  readonly winRate: number;
  readonly averagePlayerVp: number;
  readonly averageAdversaryVp: number;
}

/**
 * One overridable lever in a payload's candidate vector: the value the run used
 * and the shipped value it overrides (RISE-0MWCQ6JZ60079KN7 AC5). Adversary
 * appetite levers are named by `lever`, reference-player weights by `term`.
 */
interface CandidateLever {
  readonly lever?: string;
  readonly term?: string;
  readonly value: number;
  readonly shippedValue: number;
  readonly overridden: boolean;
}

interface CurrentConfigReport {
  readonly baseCommit: string;
  readonly mechanic: ProgressionMechanic;
  readonly seeds: number;
  readonly seedPrefix: string;
  readonly player: { readonly policy: string };
  readonly generation: {
    readonly command: string;
    readonly ruleset: {
      readonly progressionMechanic: ProgressionMechanic;
      // Optional: the symmetric damage-exchange ruleset
      // (RISE-0MWKP0SOS003607R) retired winner-pays attrition, so payloads
      // measured after it no longer record the `attrition` flag; historical
      // payloads still do.
      readonly attrition?: boolean;
      readonly supportSweep: boolean;
      readonly timelineVictory: boolean;
      // Optional: payloads recorded before RISE-0MW9NLYJV00113AC added the
      // field carry the flag in the command only.
      readonly loserAttenuation?: boolean;
    };
  };
  /** The weight set the headline sweep ran with, recorded rather than implied. */
  readonly weights: {
    readonly player: Record<string, number>;
    readonly adversary: Record<string, number>;
  };
  /**
   * Optional: the payloads recorded before RISE-0MWCQ6JZ60079KN7 do not carry
   * the candidate vector. Every payload generated after it does, so a
   * candidate row can name the levers it moved.
   */
  readonly candidateVector?: {
    readonly adversary: readonly CandidateLever[];
    readonly player: readonly CandidateLever[];
  };
  readonly outcomes: CurrentConfigOutcomes;
}

/**
 * The retune's own "before" reading (RISE-0MWCQ6KJ7006S5Y1): the shipped
 * configuration re-measured on the retune's implementation base, so the retune
 * is judged against a fresh clean same-base figure rather than a payload
 * recorded on an earlier tree.
 */
const RETUNE_BEFORE_STRATEGIC = 'rising-sweep-250-retune-before';
const RETUNE_BEFORE_LEGACY_SINGLE = 'rising-sweep-250-retune-before-legacy-single';

const CURRENT_CONFIG_EVIDENCE: readonly { readonly dir: string; readonly policy: string }[] = [
  { dir: 'rising-sweep-250-strategic-player', policy: 'strategic' },
  { dir: 'rising-sweep-250-legacy-single', policy: 'legacy-single' },
  { dir: RETUNE_BEFORE_STRATEGIC, policy: 'strategic' },
  { dir: RETUNE_BEFORE_LEGACY_SINGLE, policy: 'legacy-single' },
];

function readCurrentConfig(dir: string): CurrentConfigReport {
  return JSON.parse(
    readEvidence(`${dir}/confirmed-clock-cadence.json`),
  ) as CurrentConfigReport;
}

function vpSpread(outcomes: CurrentConfigOutcomes): number {
  return Math.abs(outcomes.averagePlayerVp - outcomes.averageAdversaryVp);
}

/**
 * The minimum an envelope assertion needs: the committed outcome block.
 *
 * Kept structural rather than tied to {@link CurrentConfigReport} so a fixture
 * can be constructed in memory without fabricating a whole payload.
 */
interface EnvelopeReport {
  readonly outcomes: CurrentConfigOutcomes;
}

/**
 * Assert **both** dimensions of the accepted balance envelope on a committed
 * payload: the win rate stays at or above the floor and the VP spread stays at
 * or below the ceiling.
 *
 * One helper so a re-pointed payload (the retuned strategic sweep that
 * `rising-sweep-250-strategic-player-retuned` will carry, RISE-0MWC9J1OD001CT26
 * F8) swaps the evidence without rewriting the assertions, and so neither bound
 * can be dropped by accident — the two negative fixtures below prove each one
 * bites independently.
 */
function expectWithinEnvelope(report: EnvelopeReport): void {
  expect(
    report.outcomes.winRate,
    'win rate must stay at or above the accepted envelope floor',
  ).toBeGreaterThanOrEqual(CURRENT_WIN_FLOOR);
  expect(
    vpSpread(report.outcomes),
    'VP spread must stay at or below the accepted envelope ceiling',
  ).toBeLessThanOrEqual(CURRENT_VP_CEILING);
}

describe('current-configuration balance verdict (RISE-0MWAVDPYP009O77V)', () => {
  for (const { dir, policy } of CURRENT_CONFIG_EVIDENCE) {
    it(`${dir}: default flags, a clean base and the committed batch`, () => {
      const report = readCurrentConfig(dir);
      expect(report.mechanic).toBe('progressiveFaceOff');
      expect(report.seeds).toBe(250);
      expect(report.seedPrefix).toBe('rising-sweep');
      expect(report.player.policy).toBe(policy);
      // The strategic baseline is a dev-recorded clean payload. The
      // legacy-single baseline is generated on this item's branch (its base
      // carries the item's own doc edits), which the corpus-label convention
      // already exempts for legacy payloads — so only the strategic one must be
      // provably clean.
      if (policy === 'strategic') {
        expect(report.baseCommit).not.toMatch(/-dirty$/);
      } else {
        expect(report.baseCommit).toMatch(/^[0-9a-f]{7}(-dirty)?$/);
      }
      // The current configuration is the shipped symmetric damage-exchange
      // ruleset: full-strength support and timeline victory on. The
      // winner-pays attrition flag was retired with that change
      // (RISE-0MWKP0SOS003607R), so a regenerated payload no longer records it
      // (historical payloads still do).
      expect(report.generation.ruleset.supportSweep).toBe(true);
      expect(report.generation.ruleset.timelineVictory).toBe(true);
      if (report.generation.ruleset.attrition !== undefined) {
        expect(report.generation.ruleset.attrition).toBe(true);
      }
      // The face-off loser ruleset is part of the configuration a historical
      // baseline measures (RISE-0MW9NLYJV00113AC); the regenerated
      // symmetric-damage-exchange payload no longer carries it. Where it is
      // recorded, it must be on.
      if (report.generation.ruleset.loserAttenuation !== undefined) {
        expect(report.generation.ruleset.loserAttenuation).toBe(true);
      }
    });
  }

  describe('the retune "before" reading on the implementation base (RISE-0MWCQ6KJ7006S5Y1)', () => {
    it('commits both twins and cites the payload base commit in each', () => {
      for (const dir of [RETUNE_BEFORE_STRATEGIC, RETUNE_BEFORE_LEGACY_SINGLE]) {
        const report = readCurrentConfig(dir);
        expect(readEvidence(`${dir}/confirmed-clock-cadence.json`).length).toBeGreaterThan(0);
        // The rendered twin must not drift from the machine-readable payload.
        expect(readEvidence(`${dir}/confirmed-clock-cadence.md`)).toContain(
          `from base commit \`${report.baseCommit}\``,
        );
      }
    });

    it('measures the shipped configuration: no candidate lever is overridden', () => {
      for (const dir of [RETUNE_BEFORE_STRATEGIC, RETUNE_BEFORE_LEGACY_SINGLE]) {
        const report = readCurrentConfig(dir);
        // Every default feature flag is ON and named in the structured block —
        // including the face-off loser ruleset, which the legacy-single sweep
        // now records too. This reading is the configuration the game ships.
        expect(report.generation.ruleset.loserAttenuation).toBe(true);
        // The candidate-vector block the candidate rows are compared against
        // (the reason this child depends on RISE-0MWCQ6JZ60079KN7): present,
        // and every lever at its shipped value because nothing was applied.
        expect(report.candidateVector, `${dir} must record the candidate vector`).toBeDefined();
        const levers = [
          ...(report.candidateVector?.adversary ?? []),
          ...(report.candidateVector?.player ?? []),
        ];
        expect(levers.length).toBeGreaterThan(0);
        for (const lever of levers) {
          const name = lever.lever ?? lever.term;
          expect(lever.overridden, `${dir}: ${name} must not be overridden`).toBe(false);
          expect(lever.value, `${dir}: ${name} must be the shipped value`).toBe(
            lever.shippedValue,
          );
        }
        // The declared weight set is recorded, not implied.
        expect(Object.keys(report.weights.player).length).toBeGreaterThan(0);
        expect(Object.keys(report.weights.adversary).length).toBeGreaterThan(0);
      }
    });

    it('measures both policies on the same, clean implementation base', () => {
      const strategic = readCurrentConfig(RETUNE_BEFORE_STRATEGIC);
      const legacy = readCurrentConfig(RETUNE_BEFORE_LEGACY_SINGLE);
      // A like-for-like reading: both payloads name the one base commit, and it
      // is clean, so neither figure came from a worktree prototype.
      expect(strategic.baseCommit).toBe(legacy.baseCommit);
      expect(strategic.baseCommit).not.toMatch(/-dirty$/);
      expect(legacy.baseCommit).not.toMatch(/-dirty$/);
    });

    it('reproduces the strategic breach and the non-stacking floor on that base', () => {
      const strategic = readCurrentConfig(RETUNE_BEFORE_STRATEGIC);
      expect(vpSpread(strategic.outcomes)).toBeGreaterThan(CURRENT_VP_CEILING);
      const legacy = readCurrentConfig(RETUNE_BEFORE_LEGACY_SINGLE);
      expect(legacy.outcomes.winRate).toBeGreaterThanOrEqual(CURRENT_WIN_FLOOR);
      expectWithinEnvelope(legacy);
    });
  });

  it('the strategic progressiveFaceOff configuration now sits inside the envelope', () => {
    // The symmetric damage-exchange ruleset moved progressiveFaceOff from the
    // old 0.744 win rate / 7.12 spread to 0.524 / 1.40 — inside both accepted
    // bounds (RISE-0MWT9SM3M0003GC3, AC7).
    const report = readCurrentConfig('rising-sweep-250-strategic-player');
    expect(report.outcomes.winRate).toBeGreaterThanOrEqual(CURRENT_WIN_FLOOR);
    expect(vpSpread(report.outcomes)).toBeLessThanOrEqual(CURRENT_VP_CEILING);
    expectWithinEnvelope(report);
  });

  it('keeps the retired instantFaceOff campaign payload as history, resolved by retirement (AC4/AC6)', () => {
    // The committed strategic instantFaceOff payload is that mechanic's era
    // history: a one-sided 0.908 win rate and a 13.44 VP spread, measured at
    // its own base 9bda8dba. The mechanic was retired, not retuned
    // (RISE-0MWZC2BGA003NWKR), so the breach those figures record is **no
    // longer a live finding**: it is resolved by retirement, and no follow-up
    // carries it. The historical-payload check is kept (history is annotated,
    // never rewritten), but the payload is never presented as a shipped
    // baseline.
    const report = readCurrentConfig('rising-sweep-250-strategic-player-instantFaceOff');

    // Historical figures stay attributable: the committed payload still records
    // the breach it was measured with.
    expect(report.outcomes.winRate).toBeCloseTo(0.908, 3);
    expect(vpSpread(report.outcomes)).toBeCloseTo(13.44, 2);
    expect(vpSpread(report.outcomes)).toBeGreaterThan(CURRENT_VP_CEILING);

    // Resolved by retirement, not re-baselined: the decision record keeps the
    // same figures and states the ruling.
    const record = readEvidence('instantFaceOff-retirement-decision.md');
    expect(record).toContain('0.908');
    expect(record).toContain('13.44');
    expect(record).toMatch(/retired, not retuned/i);

    // Today's only selectable mechanic is inside the accepted envelope, so the
    // retired breach is history rather than a live finding.
    const shipped = readCurrentConfig('rising-sweep-250-strategic-player');
    expect(shipped.outcomes.winRate).toBeGreaterThanOrEqual(CURRENT_WIN_FLOOR);
    expect(vpSpread(shipped.outcomes)).toBeLessThanOrEqual(CURRENT_VP_CEILING);
    expectWithinEnvelope(shipped);
  });

  it('the non-stacking current configuration is inside the envelope', () => {
    const report = readCurrentConfig('rising-sweep-250-legacy-single');
    expect(vpSpread(report.outcomes)).toBeLessThanOrEqual(CURRENT_VP_CEILING);
    expect(vpSpread(report.outcomes)).toBeLessThanOrEqual(SUPERSEDED_VP_CEILING);
    expect(report.outcomes.winRate).toBeGreaterThanOrEqual(CURRENT_WIN_FLOOR);
    // The shared both-bounds verdict helper is applied to a committed payload
    // that is already inside the envelope, so the helper itself is proven to
    // pass on real evidence rather than only on fixtures.
    expectWithinEnvelope(report);
  });

  it('the envelope helper rejects a payload that breaches only the win-rate floor (AC3)', () => {
    // Inside the spread ceiling (1.0 <= 1.9), below the 0.38 win-rate floor.
    const floorBreach: EnvelopeReport = {
      outcomes: { winRate: 0.3, averagePlayerVp: 20, averageAdversaryVp: 19 },
    };
    expect(vpSpread(floorBreach.outcomes)).toBeLessThanOrEqual(CURRENT_VP_CEILING);
    expect(floorBreach.outcomes.winRate).toBeLessThan(CURRENT_WIN_FLOOR);
    expect(() => expectWithinEnvelope(floorBreach)).toThrow(/win rate/i);
  });

  it('the envelope helper rejects a payload that breaches only the spread ceiling (AC4)', () => {
    // Comfortably above the win-rate floor, but a 5.0 spread breaches 1.9.
    const ceilingBreach: EnvelopeReport = {
      outcomes: { winRate: 0.84, averagePlayerVp: 25, averageAdversaryVp: 20 },
    };
    expect(ceilingBreach.outcomes.winRate).toBeGreaterThanOrEqual(CURRENT_WIN_FLOOR);
    expect(vpSpread(ceilingBreach.outcomes)).toBeGreaterThan(CURRENT_VP_CEILING);
    expect(() => expectWithinEnvelope(ceilingBreach)).toThrow(/VP spread/i);
  });

  it('records the breach, the retired ≤6.0 ceiling and the new rebalance item', () => {
    // The record correction must name the delegation and scope the ≤6.0 bar to
    // the calibration ruleset — not present it as a shipped-game ceiling.
    const readme = readEvidence('README.md');
    const decision = readEvidence('rising-sweep-250-label-decision.md');
    for (const doc of [readme, decision]) {
      expect(doc).toContain(REBALANCE_ITEM);
      expect(doc).toMatch(/1\.9/);
      expect(doc).toMatch(/breach|BREACH/);
      expect(doc).toMatch(/retired|scoped/i);
    }
  });
});

describe('the decision record quotes the committed strategic payloads (RISE-0MW3N3NX4003B5TM)', () => {
  /**
   * The audit re-pointed the record's strategic-batch figures to the committed
   * payloads (RISE-0MW3GUJUA000XKGB gap-closing): later re-recordings (loser
   * attenuation, wall-end) had silently moved the payloads while the record
   * kept quoting the superseded 124/139-hit, 0.556/0.808-win figures. This
   * spec pins the record's armed/deep-contest figures and the armed-versus-
   * disarmed win-rate effect to the committed JSON so a future regeneration
   * that forgets the record fails here instead of drifting again.
   */
  const record = readEvidence('ai-contest-stacking-decision.md');
  const pct = (rate: number) => `${(rate * 100).toFixed(1)}%`;

  /** The armed/disarmed readings the record quotes. */
  interface QuotedTriggerReadings {
    readonly player: {
      readonly trigger: {
        readonly armed: {
          readonly stacking: { readonly stackingRate: number; readonly meanStackDepth: number; readonly deepContestPlacements: number };
          readonly outcomes: { readonly winRate: number; readonly averagePlayerVp: number; readonly averageAdversaryVp: number };
        };
        readonly disarmed: { readonly outcomes: { readonly winRate: number } };
      };
    };
  }
  const readings = (dir: string): QuotedTriggerReadings =>
    JSON.parse(readEvidence(`${dir}/confirmed-clock-cadence.json`)) as QuotedTriggerReadings;

  it.each(EVIDENCE)('states the armed stacking rate, hits and mean depth of $dir', ({ dir, mechanic }) => {
    const r = readings(dir);
    const armed = r.player.trigger.armed;
    // The record's "stacking at X% … produces N deep contest placements" limit.
    expect(record, `${mechanic} stacking rate`).toContain(pct(armed.stacking.stackingRate));
    expect(record, `${mechanic} deep-contest placements`).toContain(
      `**${armed.stacking.deepContestPlacements}**`,
    );
    // The armed hits and the stacking-rate table row.
    expect(record, `${mechanic} mean stack depth`).toContain(
      String(armed.stacking.meanStackDepth),
    );
  });

  it('states the armed-versus-disarmed win-rate effect from the same payloads', () => {
    for (const { dir, mechanic } of EVIDENCE) {
      const r = readings(dir);
      const { armed, disarmed } = r.player.trigger;
      const penalty = disarmed.outcomes.winRate - armed.outcomes.winRate;
      // The record writes the penalty as a signed rate delta of the armed → disarmed pair.
      const signed = penalty >= 0 ? '−' : '+';
      expect(record, mechanic).toContain(`**${signed}${Math.abs(penalty).toFixed(3)}**`);
      expect(record, `${mechanic} armed win rate`).toContain(String(armed.outcomes.winRate));
      expect(record, `${mechanic} disarmed win rate`).toContain(
        String(disarmed.outcomes.winRate),
      );
    }
  });

  it('quotes the envelope-verdict win rates and spreads the payload records', () => {
    for (const { dir, mechanic } of EVIDENCE) {
      const r = readings(dir);
      const { armed } = r.player.trigger;
      const spread = vpSpread(armed.outcomes);
      expect(record, `${mechanic} envelope win rate`).toContain(String(armed.outcomes.winRate));
      expect(record, `${mechanic} envelope spread`).toContain(spread.toFixed(2));
    }
  });
});
