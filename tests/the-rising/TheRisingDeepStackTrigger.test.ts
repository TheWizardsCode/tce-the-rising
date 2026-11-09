/**
 * 1916: The Rising — the **whole-match deep-stack trigger** fires on the
 * committed strategic batch (RISE-0MW3N3MFV005PUSH; parent
 * RISE-0MW3GUJUA000XKGB AC7).
 *
 * The deep-stack contest trigger licenses an adversary multi-card play into a
 * player-held slot only when that player stack is at least
 * {@link DEEP_STACK_THRESHOLD} deep (`mayPlayBatchInto` in
 * `src/TheRisingAdversary.ts`). For the trigger to be *measurable* the reference
 * opponent must actually build such a stack. The constructive player never did,
 * which is why the first committed batch recorded `contestStacks = 0` /
 * `deepContestPlacements = 0` under both mechanics — a structural zero, not a
 * balance green (RISE-0MW3N3ITE0074B1R).
 *
 * The strategic reference player (RISE-0MW3N3JJL007L46P) *does* stack, and its
 * baseline is committed as generated evidence under
 * `docs/balance/rising-sweep-250-strategic-player{,-instantFaceOff}/`
 * (RISE-0MW3N3LMI0081XZ7). This file makes **"the trigger never fires"** fail a
 * spec instead of silently producing a false green:
 *
 * 1. **The committed headline is positive (AC1/AC5).** The committed payloads
 *    name the strategic profile, the armed shipped threshold and the committed
 *    seed prefix/count, and their headline trigger counters are non-zero. That
 *    is what makes the evidence a measurement of a firing trigger rather than a
 *    zero by construction.
 * 2. **The trigger fires on the committed batch under both mechanics
 *    (AC1/AC2).** The committed batch is re-driven in-process with the
 *    strategic profile, and the trigger's hit counters are asserted against the
 *    *committed* seed prefix/count — never an ad-hoc seed list. The firing seeds
 *    are named, and a zero fails with the mechanic, the seeds and the measured
 *    zeros in the message (AC4).
 * 3. **The bracket is used only where the strategic profile cannot reach a
 *    depth-2 stack (AC1/AC2/AC3).** Where the strategic run fires, the finding
 *    for that mechanic is recorded here and no bracket is needed. Where it
 *    legitimately produces no depth-2 stack, the effect is bracketed with the
 *    declared `'stack-max'` profile on the **same** seeds and the trigger is
 *    asserted to fire there — while the committed headline figures stay the
 *    strategic profile's, never the bracket's.
 *
 * The seed batch and every provenance field are read from the committed JSON;
 * no seed is hard-coded, so a stale or hand-edited baseline fails here rather
 * than in a decision record.
 *
 * @module TheRisingDeepStackTrigger
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { DEEP_STACK_THRESHOLD } from '../../src/TheRisingAdversary';
import type { Seed } from '../../src/TheRisingContent';
import type { ProgressionMechanic } from '../../src/TheRisingProgression';
import {
  runHeadlessSweep,
  sweepSeeds,
  type HeadlessSweepSummary,
  type PlayerPolicy,
} from './risingMatchHarness';

/**
 * One committed strategic-opponent batch and the directory its generated
 * evidence lives in. The directory is the only hand-written fact here: the
 * mechanic, the policy, the threshold and the seed batch are all read back from
 * the payload it names.
 */
interface CommittedStrategicBatch {
  readonly mechanic: ProgressionMechanic;
  readonly dir: string;
}

/**
 * The two in-scope committed batches (F5, RISE-0MW3N3LMI0081XZ7), one per
 * shipped mechanic. The directory names are the evidence, not a seed list.
 */
const COMMITTED_STRATEGIC_BATCHES: readonly CommittedStrategicBatch[] = [
  {
    mechanic: 'progressiveFaceOff',
    dir: 'rising-sweep-250-strategic-player',
  },
  {
    mechanic: 'instantFaceOff',
    dir: 'rising-sweep-250-strategic-player-instantFaceOff',
  },
];

/**
 * The subset of a committed cadence payload this spec reads.
 *
 * Deliberately narrow: the spec consumes the **provenance** (policy, threshold,
 * seed batch, ruleset) and the committed headline trigger counters. It does not
 * re-state the whole report shape, which `rising-cadence-evidence.test.ts`
 * already owns.
 */
interface CommittedTriggerProvenance {
  readonly mechanic: ProgressionMechanic;
  readonly seeds: number;
  readonly seedPrefix: string;
  readonly player: {
    readonly policy: PlayerPolicy;
    readonly deepStackThreshold: number;
    readonly stacking: {
      readonly contestStacks: number;
      readonly deepContestPlacements: number;
      readonly deepStackThreshold: number;
    };
  };
  readonly generation: {
    readonly script: string;
    readonly command: string;
    readonly ruleset: { readonly progressionMechanic: ProgressionMechanic };
  };
}

const BALANCE_DIR = fileURLToPath(new URL('../../docs/balance/', import.meta.url));

/** Read a committed cadence payload (generated evidence, never hand-edited). */
function readProvenance(dir: string): CommittedTriggerProvenance {
  return JSON.parse(
    readFileSync(`${BALANCE_DIR}${dir}/confirmed-clock-cadence.json`, 'utf8'),
  ) as CommittedTriggerProvenance;
}

/** The trigger's measured hit counts over a sweep's own per-match records. */
interface TriggerHits {
  /** Adversary multi-card plays into a player-held slot (the trigger's shape). */
  readonly contestStacks: number;
  /** Those same contests against a player stack at least the threshold deep. */
  readonly deepContestPlacements: number;
  /** The named seeds where at least one deep contest fired. */
  readonly firingSeeds: readonly Seed[];
}

/**
 * Measure the trigger from the harness's own records.
 *
 * The definition is the one the committed report and the legacy measured-zero
 * spec use (`rising-cadence-evidence.test.ts`,
 * `TheRisingLegacyPlayer.test.ts`): a contest stack is an adversary play of more
 * than one card into a player-held slot, and a deep-contest placement is such a
 * play against a player stack at least `threshold` deep. Read from
 * `adversaryPlacements`, never re-derived from board state.
 */
function measureTriggerHits(
  sweep: HeadlessSweepSummary,
  threshold: number,
): TriggerHits {
  const firingSeeds: Seed[] = [];
  let contestStacks = 0;
  let deepContestPlacements = 0;
  for (const summary of sweep.summaries) {
    let fired = false;
    for (const placement of summary.adversaryPlacements) {
      if (placement.adversaryIds.length > 1 && placement.contested) {
        contestStacks += 1;
        if (placement.playerStackDepth >= threshold) {
          deepContestPlacements += 1;
          fired = true;
        }
      }
    }
    if (fired) {
      firingSeeds.push(summary.seed);
    }
  }
  return { contestStacks, deepContestPlacements, firingSeeds };
}

/**
 * A diagnostic naming the mechanic, the seed range and the measured zeros, so an
 * inert trigger is immediately diagnosable from a failure message (AC4).
 */
function triggerDiagnostic(
  mechanic: ProgressionMechanic,
  policy: PlayerPolicy,
  sweep: HeadlessSweepSummary,
  hits: TriggerHits,
): string {
  const seeds = sweep.seeds;
  const seedRange =
    seeds.length === 0
      ? '(no seeds)'
      : `${seeds[0]} … ${seeds[seeds.length - 1]} (${seeds.length} seeds)`;
  const firing = hits.firingSeeds.length === 0 ? '(none)' : hits.firingSeeds.join(', ');
  return [
    `mechanic=${mechanic}`,
    `policy=${policy}`,
    `seeds=${seedRange}`,
    `contestStacks=${hits.contestStacks}`,
    `deepContestPlacements=${hits.deepContestPlacements}`,
    `firingSeeds=${firing}`,
  ].join('; ');
}

/** The committed seed batch, read from the payload rather than hard-coded. */
function committedSeeds(provenance: CommittedTriggerProvenance): Seed[] {
  return sweepSeeds(provenance.seeds, provenance.seedPrefix);
}

/** Lazily-cached strategic sweeps — one per mechanic, shared by the specs. */
const strategicSweeps = new Map<ProgressionMechanic, HeadlessSweepSummary>();
/** Lazily-cached `'stack-max'` bracket sweeps — only measured where needed. */
const bracketSweeps = new Map<ProgressionMechanic, HeadlessSweepSummary>();

/**
 * Re-drive the committed batch under the committed strategic profile.
 *
 * The adversary options mirror the committed report's generation path
 * (`scripts/rising-cadence-report.ts`): the committed threshold forwarded to
 * the policy, at the shipped slot-0 contest weight. Nothing here is tuned.
 */
function strategicSweep(
  provenance: CommittedTriggerProvenance,
): HeadlessSweepSummary {
  const cached = strategicSweeps.get(provenance.mechanic);
  if (cached !== undefined) {
    return cached;
  }
  const sweep = runHeadlessSweep(committedSeeds(provenance), {
    mechanic: provenance.mechanic,
    playerPolicy: provenance.player.policy,
    adversaryOptions: {
      deepStackThreshold: provenance.player.deepStackThreshold,
    },
  });
  strategicSweeps.set(provenance.mechanic, sweep);
  return sweep;
}

/**
 * Re-drive the **same** committed batch under the declared `'stack-max'` bracket.
 *
 * Only called where the strategic profile produced no depth-2 stack, so the
 * bracket can never become a headline figure: the committed payload stays the
 * strategic profile's (asserted separately).
 */
function bracketSweep(
  provenance: CommittedTriggerProvenance,
): HeadlessSweepSummary {
  const cached = bracketSweeps.get(provenance.mechanic);
  if (cached !== undefined) {
    return cached;
  }
  const sweep = runHeadlessSweep(committedSeeds(provenance), {
    mechanic: provenance.mechanic,
    playerPolicy: 'stack-max',
    adversaryOptions: {
      deepStackThreshold: provenance.player.deepStackThreshold,
    },
  });
  bracketSweeps.set(provenance.mechanic, sweep);
  return sweep;
}

// ── 1. The committed headline is a measured firing trigger ──

describe('the committed strategic baseline records a positive trigger headline (AC1/AC5)', () => {
  for (const batch of COMMITTED_STRATEGIC_BATCHES) {
    it(`names the strategic profile, the armed threshold and the committed batch for ${batch.mechanic}`, () => {
      const provenance = readProvenance(batch.dir);

      // AC5 — the seed batch comes from the committed JSON, never an ad-hoc list.
      expect(provenance.mechanic).toBe(batch.mechanic);
      expect(provenance.generation.ruleset.progressionMechanic).toBe(batch.mechanic);
      expect(provenance.seedPrefix).toBe('rising-sweep');
      expect(provenance.seeds).toBe(250);
      expect(committedSeeds(provenance)).toEqual(
        Array.from({ length: provenance.seeds }, (_, index) => `rising-sweep-${index}`),
      );

      // AC1/AC3 — the committed headline belongs to the strategic profile, armed
      // at the shipped threshold. A `'stack-max'` headline would be a bracket,
      // never a baselined figure.
      expect(provenance.player.policy).toBe('strategic');
      expect(provenance.player.deepStackThreshold).toBe(DEEP_STACK_THRESHOLD);
      expect(provenance.player.stacking.deepStackThreshold).toBe(DEEP_STACK_THRESHOLD);

      // AC1 — the committed figures are measured zeros *or* a firing trigger;
      // here they must be the latter, and every deep contest is a contest stack.
      expect(
        provenance.player.stacking.contestStacks,
        `${batch.mechanic} committed contestStacks`,
      ).toBeGreaterThanOrEqual(1);
      expect(
        provenance.player.stacking.deepContestPlacements,
        `${batch.mechanic} committed deepContestPlacements`,
      ).toBeGreaterThanOrEqual(1);
      // A deep contest is a subset of every contest (a one-card contest is not
      // deep), so the trigger hit count can never exceed the contest count.
      // Under the longer immobility matches the progressive batch now contains
      // a shallow contest, so equality is no longer the invariant.
      expect(provenance.player.stacking.deepContestPlacements).toBeLessThanOrEqual(
        provenance.player.stacking.contestStacks,
      );

      // AC5 — the payload names the command and ruleset that produced it.
      expect(provenance.generation.script).toBe('scripts/rising-cadence-report.ts');
      expect(provenance.generation.command).toContain('--player-policy strategic');
      expect(provenance.generation.command).toContain(`--seeds ${provenance.seeds}`);
    });
  }
});

// ── 2. The trigger fires on the committed batch ─────────────

describe('the deep-stack trigger fires on the committed strategic batch (AC1/AC2/AC4)', () => {
  for (const batch of COMMITTED_STRATEGIC_BATCHES) {
    it(`fires at least once under ${batch.mechanic} on named seeds`, () => {
      const provenance = readProvenance(batch.dir);
      const sweep = strategicSweep(provenance);
      const hits = measureTriggerHits(sweep, provenance.player.deepStackThreshold);
      const diagnostic = triggerDiagnostic(
        batch.mechanic,
        provenance.player.policy,
        sweep,
        hits,
      );

      // The sweep really re-drove the committed batch, not a shrunken one.
      expect(sweep.matches, diagnostic).toBe(provenance.seeds);
      expect(sweep.seeds, diagnostic).toEqual(committedSeeds(provenance));

      // AC1 — the trigger's own play shape exists on the batch.
      expect(hits.contestStacks, `contest stacks: ${diagnostic}`).toBeGreaterThanOrEqual(1);
      // AC1/AC2 — and it reaches the depth the trigger licenses a play against.
      // A zero here is the false green this spec exists to prevent, so the
      // message carries the mechanic, the seeds and both measured zeros (AC4).
      expect(
        hits.deepContestPlacements,
        `deep contest placements: ${diagnostic}`,
      ).toBeGreaterThanOrEqual(1);

      // AC1 — the firing seeds are named, not just an aggregate.
      expect(hits.firingSeeds.length, `firing seeds: ${diagnostic}`).toBeGreaterThanOrEqual(1);
      for (const seed of hits.firingSeeds) {
        expect(sweep.seeds, diagnostic).toContain(seed);
      }
    });
  }
});

// ── 3. The bracket, only where the strategic profile cannot reach depth-2 ──

describe("the 'stack-max' bracket is used only where the strategic run cannot reach depth-2 (AC1/AC2/AC3)", () => {
  for (const batch of COMMITTED_STRATEGIC_BATCHES) {
    it(`records the ${batch.mechanic} finding and brackets the effect only if needed`, () => {
      const provenance = readProvenance(batch.dir);
      const strategic = strategicSweep(provenance);
      const strategicHits = measureTriggerHits(
        strategic,
        provenance.player.deepStackThreshold,
      );

      // AC3 — the committed headline figures remain the strategic profile's,
      // whatever this spec measures with the bracket.
      expect(provenance.player.policy).toBe('strategic');

      if (strategicHits.deepContestPlacements > 0) {
        // The strategic opponent itself reaches a depth-2 stack under this
        // mechanic: the finding is recorded and no bracket is needed. A future
        // regression that flips this reaches the bracket branch below and must
        // still prove the trigger can fire there, or fail with the diagnostic.
        expect(
          strategicHits.deepContestPlacements,
          `strategic finding for ${batch.mechanic}: ${triggerDiagnostic(
            batch.mechanic,
            provenance.player.policy,
            strategic,
            strategicHits,
          )}`,
        ).toBeGreaterThanOrEqual(1);
        return;
      }

      // The strategic profile legitimately produces no depth-2 stack here, so
      // bound the effect with the declared largest-legal-stack bracket on the
      // same seeds and assert the trigger fires against it.
      const bracket = bracketSweep(provenance);
      const bracketHits = measureTriggerHits(
        bracket,
        provenance.player.deepStackThreshold,
      );
      const diagnostic = triggerDiagnostic(
        batch.mechanic,
        'stack-max',
        bracket,
        bracketHits,
      );

      expect(bracket.matches, diagnostic).toBe(provenance.seeds);
      expect(bracket.seeds, diagnostic).toEqual(committedSeeds(provenance));
      expect(bracketHits.contestStacks, `contest stacks: ${diagnostic}`).toBeGreaterThanOrEqual(1);
      expect(
        bracketHits.deepContestPlacements,
        `deep contest placements: ${diagnostic}`,
      ).toBeGreaterThanOrEqual(1);
    });
  }
});
