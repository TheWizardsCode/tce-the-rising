/**
 * 1916: The Rising — the pinned 250-seed cadence bands
 * (RISE-0MWX1XQJH001NUUY).
 *
 * The RISE-0MWKP0SOS003607R test purge removed the two suites that re-drove the
 * committed 250-seed batch to assert the accepted cadence, so the envelope the
 * balance decision records describe as "pinned by the suite" stopped being
 * enforced: a regression in the end-reason mix, the discard volume, the match
 * length or the win rate was visible only in a fresh manual sweep. This file
 * restores that guard.
 *
 * It re-drives `rising-sweep-0` … `rising-sweep-249` **once per file** on the
 * recorded provenance — the shipped `progressiveFaceOff` mechanic with the
 * `legacy-single` reference player, the configuration every committed cadence
 * figure in `docs/balance/` was measured with — and asserts:
 *
 * - every match ends on a rule-driven end (`deck-exhausted` immobility or
 *   `timeline-control` completed wall) with zero `masked-stall`, `stuck` and
 *   `turn-cap` ends and zero illegal transitions (AC1);
 * - the deck-exhaustion share, and therefore the completed-wall remainder, sits
 *   inside its pinned band (AC1);
 * - the retired `last-slot` reason is **structurally absent** from the
 *   end-reason census: it is not a `HeadlessEndReason`, not a key of
 *   `endReasons`, and not a clean end (AC1);
 * - discards per side per match and the average player turns per match stay
 *   inside their pinned ceilings (AC1);
 * - the win rate (ties count as wins) and the average VP spread stay inside
 *   their pinned bands (AC3);
 * - the bands are **non-vacuous**: the batch is non-empty, both rule-driven
 *   ends occur, and both sides discard (AC1);
 * - the pinned figures trace back to the committed evidence sweep
 *   (`docs/balance/rising-sweep-250-progressiveFaceOff-cadence-pin/`) and the
 *   committed measurement sits inside every band, so the bands and the recorded
 *   measurement cannot drift apart (AC2).
 *
 * The bands are regression guards with headroom, not balance positions: the
 * accepted envelope stays the producer's (`docs/balance/unplayable-discard-cadence-decision.md`,
 * ruling A of RISE-0MVZEOVQG0075XSU). A measurement outside the envelope is a
 * new balance item and a producer decision, never a band widened here.
 *
 * Runtime: one 250-seed batch under the immobility end measures ~164 average
 * player turns per match. Isolated through the test skill on a contended host
 * the whole file measured 744.5 s (RISE-0MXIX7D8K002QF65), so the batch is
 * **memoised once** and shared by every spec in this file, and the re-drive
 * carries an explicit `SWEEP_BUDGET_MS` (3 600 000 ms, 4.2x the measured batch)
 * rather than inheriting the unit ceiling that a heavily contended run can
 * exhaust. No second batch is run.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  runHeadlessSweep,
  sweepSeeds,
  type HeadlessSweepSummary,
} from './risingMatchHarness';

/**
 * The committed 250-seed batch the balance evidence is measured on
 * (`rising-sweep-0` … `rising-sweep-249`) — the same batch every sweep under
 * `docs/balance/` uses (`sweepSeeds` owns the naming, so the spec cannot drift
 * from the driver).
 */
const SWEEP_SEED_COUNT = 250;
const SWEEP_SEEDS = sweepSeeds(SWEEP_SEED_COUNT);

/**
 * The **recorded provenance** of every committed cadence figure
 * (RISE-0MVWIE76A007SC4K, `docs/balance/unplayable-discard-cadence-decision.md`):
 * the shipped default `progressiveFaceOff` mechanic measured with the
 * `legacy-single` constructive reference player.
 *
 * Both values are pinned explicitly rather than left to the build or the
 * harness default, so the pinned figures stay comparable to the decision
 * records. The shipped `strategic` player is a *second* configuration and is
 * deliberately out of scope (recorded as a coverage gap on the work item): its
 * 250-seed batch would be a second ~7-minute run.
 */
const SWEEP_OPTIONS = {
  mechanic: 'progressiveFaceOff',
  playerPolicy: 'legacy-single',
  // Frozen before-baseline reproduction (RISE-0MWO54MAC008SIJ7): the committed
  // cadence bands were measured with the one-ply fallback, before the
  // reply-aware search landed.
  adversaryOptions: { searched: false, drawWhileLegal: true },
} as const;

/**
 * Every end reason a clean match may report (AC1).
 *
 * The retired `last-slot` reason is absent by construction — it is not a
 * `HeadlessEndReason` at all — and this list is the readable half of that
 * guarantee: a sweep may only end on a rule-driven end.
 */
const CLEAN_END_REASONS = ['deck-exhausted', 'timeline-control'] as const;

/**
 * The **accepted cadence bands** for the committed 250-seed batch
 * (RISE-0MWX1XQJH001NUUY, AC1–AC3).
 *
 * Provenance: the fresh sweep recorded in
 * `docs/balance/rising-sweep-250-progressiveFaceOff-cadence-pin/confirmed-clock-cadence.json`
 * (base commit `2e0bb1e4`, `--seeds 250 --player-policy legacy-single --one-ply`;
 * re-measured after the Pat Nally / W. E. Forster pair and its retune,
 * RISE-0MXVURZJ8006UWA7, and again after the moment mechanic,
 * RISE-0MX0J5XKM009W3CA — the post-moment re-measurement found every figure
 * byte-identical because the batch is figure-only, see
 * `docs/balance/moment-cadence-rebaseline-observation.md` — and again for the
 * widened contested gate, RISE-0MY7JYPLR007U5Y6), which
 * supersedes the pre-purge figures twice over — the immobility/wall end
 * (RISE-0MW7V58ZP0058NMI) and the symmetric face-off damage exchange
 * (RISE-0MWKP0SOS003607R) both landed after them. **Nothing here is
 * transcribed**: every band is derived from that recorded measurement with
 * headroom, by the convention the earlier `ACCEPTED_CADENCE_TARGETS` blocks
 * used (a deliberately looser bound than the measurement, so ordinary
 * content/strength drift does not churn the suite).
 */
const ACCEPTED_CADENCE_TARGETS = {
  /**
   * Deck-exhaustion share floor: measured **0.568** (142 / 250 matches end by
   * immobility under the final-chance rule, RISE-0MX1TBYQ4005NWI3; it was 0.608
   * before the 68-card roster). The floor sits ~0.12 below the measurement —
   * the headroom convention — so an end-mix regression that hands the completed
   * wall most of the batch fails the suite.
   */
  minDeckExhaustedShare: 0.45,
  /**
   * Deck-exhaustion share ceiling: measured **0.568**, ceiling 0.70 (~0.13 of
   * headroom). The two rule-driven ends sum to the whole batch, so this ceiling
   * pins the completed-wall (`timeline-control`) remainder at the same time: a
   * match that ends on neither, or a swing to a near-total immobility mix, fails
   * here rather than silently re-defining "accepted". The ceiling was
   * re-baselined from 0.60 when the final chance moved the mix.
   */
  maxDeckExhaustedShare: 0.7,
  /**
   * Discard ceiling per side per match: measured **24.19 player / 26.28
   * adversary** (6047 / 6569 discards over 250 matches under the final-chance
   * rule). The ceiling is ~1.3× the measured maximum, so a return to a
   * discard-through grind fails while routine drift passes.
   */
  maxDiscardsPerSidePerMatch: 35,
  /**
   * Pacing ceiling in average player turns per match: measured **183.42**
   * (p50 222, p90 235, max 248 under the final-chance rule). The immobility end
   * runs far longer than the retired last-slot cadence, so the ceiling is ~1.2×
   * the measured average (230) and still loose enough that a content change
   * moving a handful of turns does not churn the suite.
   */
  maxAverageTurns: 230,
  /**
   * Player win-rate floor (ties count as wins, decision D2): measured **0.472**
   * (118 / 250, of which 34 are level match-level standings). The floor sits
   * ~0.03 below the measurement — the headroom convention of the band the
   * decision record proposed (`0.30` for a measured 0.380).
   */
  minWinRate: 0.44,
  /**
   * Player win-rate ceiling: measured **0.472**, ceiling 0.64 (~0.17 of
   * headroom, the same convention). Both bounds are **regression guards**: the
   * balance position is the producer's accepted envelope — a win-rate floor of
   * **0.38** by ruling A (RISE-0MVZEOVQG0075XSU) — which the measurement
   * satisfies; this band is deliberately wider so it does not restate a producer
   * decision as a test constant.
   */
  maxWinRate: 0.64,
  /**
   * Absolute average VP-spread ceiling (player average − adversary average):
   * measured **−1.25** (12.10 player / 13.35 adversary), i.e. a 1.25 gap with
   * the player behind. The ceiling is **1.25 + ~0.55 of headroom** (1.8): a
   * return to the pre-change 0.54 spread passes comfortably while a wider drift
   * fails, and it stays inside the producer's accepted envelope ceiling of
   * **1.9** rather than restating it. It bounds the **absolute** gap, because
   * the envelope is a ceiling: on a measurement where the player is behind, a
   * signed one-sided ceiling would not catch a drift the other way.
   */
  maxAverageVpSpread: 1.8,
} as const;

/**
 * The committed evidence the bands trace to (AC2) — generated by
 * `scripts/rising-cadence-report.ts`, never hand-edited.
 */
const EVIDENCE_DIRECTORY = 'docs/balance/rising-sweep-250-progressiveFaceOff-cadence-pin';
const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** The headline figures of the committed evidence sweep (the subset the bands use). */
interface RecordedCadenceEvidence {
  readonly mechanic: string;
  readonly seedPrefix: string;
  readonly seeds: number;
  readonly player: { readonly policy: string };
  readonly generation: { readonly command: string };
  readonly cadence: {
    readonly matches: number;
    readonly deckExhaustedMatches: number;
    readonly endReasons: Readonly<Record<string, number>>;
  };
  readonly deadEnds: { readonly discards: { readonly player: number; readonly adversary: number } };
  readonly turns: { readonly average: number };
  readonly outcomes: {
    readonly winRate: number;
    readonly averagePlayerVp: number;
    readonly averageAdversaryVp: number;
  };
}

/**
 * The committed 250-seed batch, measured **once** per file.
 *
 * One batch under the immobility end costs minutes, so every spec in this file
 * reads the same deterministic sweep: memoising it keeps the suite inside its
 * gate budget without weakening a single assertion.
 */
let committedSweepCache: HeadlessSweepSummary | null = null;

function committedSweep(): HeadlessSweepSummary {
  committedSweepCache ??= runHeadlessSweep(SWEEP_SEEDS, SWEEP_OPTIONS);
  return committedSweepCache;
}

/** The committed evidence payload, read once per file. */
let recordedEvidenceCache: RecordedCadenceEvidence | null = null;

function recordedEvidence(): RecordedCadenceEvidence {
  recordedEvidenceCache ??= JSON.parse(
    readFileSync(
      join(REPO_ROOT, EVIDENCE_DIRECTORY, 'confirmed-clock-cadence.json'),
      'utf8',
    ),
  ) as RecordedCadenceEvidence;
  return recordedEvidenceCache;
}

/** Round to `places` decimals, so a 2-dp committed figure compares equal. */
function round(value: number, places = 2): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

/** Share of the batch that ended by immobility (the deck-exhaustion end). */
function deckExhaustedShare(sweep: HeadlessSweepSummary): number {
  return sweep.matches === 0 ? 0 : sweep.cadence.deckExhaustedMatches / sweep.matches;
}

/** Discards per side per match, in the `player` / `adversary` shape the bands bound. */
function discardsPerMatch(
  sweep: HeadlessSweepSummary,
): Readonly<{ player: number; adversary: number }> {
  const matches = sweep.matches === 0 ? 1 : sweep.matches;
  return {
    player: sweep.discards.player / matches,
    adversary: sweep.discards.adversary / matches,
  };
}

/** Average player turns per match (the pacing figure). */
function averageTurns(sweep: HeadlessSweepSummary): number {
  const matches = sweep.matches === 0 ? 1 : sweep.matches;
  return sweep.summaries.reduce((total, summary) => total + summary.turns, 0) / matches;
}

/** Player win rate with a level match-level standing counted as a win (decision D2). */
function winRate(sweep: HeadlessSweepSummary): number {
  return sweep.matches === 0 ? 0 : sweep.victoryPoints.playerWins / sweep.matches;
}

/** Average VP spread: player average minus adversary average. */
function averageVpSpread(sweep: HeadlessSweepSummary): number {
  return sweep.victoryPoints.playerAverage - sweep.victoryPoints.adversaryAverage;
}

describe('The Rising — the pinned 250-seed cadence bands (RISE-0MWX1XQJH001NUUY)', () => {
  // The only test that pays for the committed batch (RISE-0MXIX7D8K002QF65).
  // The explicit budget sits above the unit project's `testTimeout` ceiling
  // (2_400_000 ms, never an undercutting override — RISE-0MXHND0V5004I7CN) and
  // at 4.2x the measured 744.5 s single-batch cost. Two thirds of the suite's
  // 5 400 s command cap, which is the real backstop at extreme contention.
  const SWEEP_BUDGET_MS = 3_600_000;
  it('re-drives the committed batch on the recorded provenance (AC1/AC2)', () => {
    const sweep = committedSweep();

    expect(sweep.matches).toBe(SWEEP_SEED_COUNT);
    expect(sweep.seeds).toEqual([...SWEEP_SEEDS]);
    expect(sweep.seeds[0]).toBe('rising-sweep-0');
    expect(sweep.seeds[SWEEP_SEED_COUNT - 1]).toBe(`rising-sweep-${SWEEP_SEED_COUNT - 1}`);

    // The figures below only mean anything in the configuration they were
    // measured in, so the provenance is asserted, not assumed.
    expect(SWEEP_OPTIONS).toEqual({
      mechanic: 'progressiveFaceOff',
      playerPolicy: 'legacy-single',
      adversaryOptions: { searched: false, drawWhileLegal: true },
    });
    expect(sweep.cadence.mechanic).toBe('progressiveFaceOff');
    for (const summary of sweep.summaries) {
      expect(summary.mechanic, `seed ${summary.seed} played another mechanic`).toBe(
        'progressiveFaceOff',
      );
    }
  }, SWEEP_BUDGET_MS);

  it('ends every match on a rule-driven end with no dead end and no illegal transition (AC1)', () => {
    const sweep = committedSweep();

    for (const summary of sweep.summaries) {
      expect(
        CLEAN_END_REASONS,
        `seed ${summary.seed} ended as "${summary.endReason}"`,
      ).toContain(summary.endReason);
      expect(
        summary.illegalTransitions,
        `seed ${summary.seed} reported illegal transitions`,
      ).toEqual([]);
      expect(summary.maskedStalls, `seed ${summary.seed} hit a masked stall`).toEqual([]);
    }

    // …and the batch aggregate agrees: no stall, no rejected transition and no
    // safety-cap end anywhere in the sweep.
    expect(sweep.maskedStallSeeds).toEqual([]);
    expect(sweep.maskedStallTurns).toBe(0);
    expect(sweep.maskedStallBySide).toEqual({ player: 0, adversary: 0 });
    expect(sweep.illegalTransitionSeeds).toEqual([]);
    expect(sweep.cadence.endReasons['masked-stall']).toBe(0);
    expect(sweep.cadence.endReasons.stuck).toBe(0);
    expect(sweep.cadence.endReasons['turn-cap']).toBe(0);
    // The two rule-driven ends account for the whole batch (AC1's "every match").
    expect(
      sweep.cadence.deckExhaustedMatches + sweep.cadence.endReasons['timeline-control'],
      'rule-driven ends',
    ).toBe(sweep.matches);
  });

  it('reports zero `last-slot` ends — the retired reason stays structurally absent (AC1)', () => {
    const sweep = committedSweep();
    const { endReasons } = sweep.cadence;

    // The census carries exactly the five shipped reasons; the retired one is
    // not a key, so it cannot be reported at all.
    expect(Object.keys(endReasons).sort()).toEqual([
      'deck-exhausted',
      'masked-stall',
      'stuck',
      'timeline-control',
      'turn-cap',
    ]);
    expect('last-slot' in endReasons).toBe(false);
    // The clean-end taxonomy the suite asserts against excludes it too — the
    // reason is retired, not merely zero.
    expect(CLEAN_END_REASONS as readonly string[]).not.toContain('last-slot');
    expect(CLEAN_END_REASONS as readonly string[]).toHaveLength(2);
  });

  it('keeps the deck-exhaustion share inside its pinned band (AC1)', () => {
    const sweep = committedSweep();
    const share = deckExhaustedShare(sweep);

    expect(
      share,
      `deck-exhaustion share (${sweep.cadence.deckExhaustedMatches}/${sweep.matches}) below the pinned floor`,
    ).toBeGreaterThanOrEqual(ACCEPTED_CADENCE_TARGETS.minDeckExhaustedShare);
    expect(
      share,
      `deck-exhaustion share (${sweep.cadence.deckExhaustedMatches}/${sweep.matches}) above the pinned ceiling — the completed-wall remainder moved`,
    ).toBeLessThanOrEqual(ACCEPTED_CADENCE_TARGETS.maxDeckExhaustedShare);
  });

  it('keeps both sides inside the pinned discard ceiling (AC1)', () => {
    const sweep = committedSweep();
    const discards = discardsPerMatch(sweep);
    const ceiling = ACCEPTED_CADENCE_TARGETS.maxDiscardsPerSidePerMatch;

    expect(discards.player, 'player discards per match').toBeLessThanOrEqual(ceiling);
    expect(discards.adversary, 'adversary discards per match').toBeLessThanOrEqual(ceiling);
  });

  it('keeps the average match length inside the pinned pacing ceiling (AC1)', () => {
    const sweep = committedSweep();

    expect(
      averageTurns(sweep),
      'average player turns per match',
    ).toBeLessThanOrEqual(ACCEPTED_CADENCE_TARGETS.maxAverageTurns);
  });

  it('keeps the win rate and the VP spread inside their pinned bands (AC3)', () => {
    const sweep = committedSweep();
    const rate = winRate(sweep);
    const spread = averageVpSpread(sweep);

    // The win-rate convention is part of the pin: a level match-level standing
    // counts as a player win (decision D2), so the rate can never be below the
    // share of level standings.
    expect(sweep.victoryPoints.ties, 'match-level ties are counted as wins').toBeGreaterThan(0);
    expect(rate).toBeGreaterThanOrEqual(sweep.victoryPoints.ties / sweep.matches);

    expect(
      rate,
      `player win rate below the pinned floor (${sweep.victoryPoints.playerWins}/${sweep.matches})`,
    ).toBeGreaterThanOrEqual(ACCEPTED_CADENCE_TARGETS.minWinRate);
    expect(
      rate,
      `player win rate above the pinned ceiling (${sweep.victoryPoints.playerWins}/${sweep.matches})`,
    ).toBeLessThanOrEqual(ACCEPTED_CADENCE_TARGETS.maxWinRate);

    expect(
      Math.abs(spread),
      `average VP spread (${sweep.victoryPoints.playerAverage} vs ${sweep.victoryPoints.adversaryAverage})`,
    ).toBeLessThanOrEqual(ACCEPTED_CADENCE_TARGETS.maxAverageVpSpread);
  });

  it('pins non-vacuous bands: the batch is real and both sides discard (AC1)', () => {
    const sweep = committedSweep();

    expect(sweep.matches).toBe(SWEEP_SEED_COUNT);
    expect(sweep.matches).toBeGreaterThan(0);
    // Both rule-driven ends are exercised, so neither half of the end band is
    // satisfied by an empty category.
    expect(sweep.cadence.deckExhaustedMatches).toBeGreaterThan(0);
    expect(sweep.cadence.endReasons['timeline-control']).toBeGreaterThan(0);
    // The discard is taken on both sides, so the per-side ceilings bound a
    // figure that exists rather than a zero.
    expect(sweep.discardSeeds.length).toBeGreaterThan(0);
    expect(sweep.discards.player).toBeGreaterThan(0);
    expect(sweep.discards.adversary).toBeGreaterThan(0);
  });

  it('traces every band to the committed evidence measurement (AC2)', () => {
    const sweep = committedSweep();
    const evidence = recordedEvidence();

    // The committed payload is the same batch on the same provenance —
    // circumstances that are part of the pin, not incidental.
    expect(evidence.mechanic).toBe(SWEEP_OPTIONS.mechanic);
    expect(evidence.seedPrefix).toBe('rising-sweep');
    expect(evidence.seeds).toBe(SWEEP_SEED_COUNT);
    expect(evidence.player.policy).toBe(SWEEP_OPTIONS.playerPolicy);
    expect(evidence.generation.command).toContain('--seeds 250');
    expect(evidence.generation.command).toContain('--player-policy legacy-single');

    // …and the live sweep still reproduces it. A hand-edited payload, or a
    // regeneration that moved the cadence without moving the bands, fails here.
    expect(evidence.cadence.matches).toBe(sweep.matches);
    expect(evidence.cadence.deckExhaustedMatches).toBe(sweep.cadence.deckExhaustedMatches);
    expect(evidence.cadence.endReasons).toEqual(sweep.cadence.endReasons);
    expect(evidence.deadEnds.discards).toEqual(sweep.discards);
    expect(evidence.turns.average).toBe(round(averageTurns(sweep)));
    expect(evidence.outcomes.winRate).toBe(round(winRate(sweep), 4));
    expect(evidence.outcomes.averagePlayerVp).toBe(round(sweep.victoryPoints.playerAverage));
    expect(evidence.outcomes.averageAdversaryVp).toBe(round(sweep.victoryPoints.adversaryAverage));

    // The bands are derived *from* that measurement: each pinned bound is at
    // least as loose as the recorded figure it guards.
    const recordedShare = evidence.cadence.deckExhaustedMatches / evidence.cadence.matches;
    expect(recordedShare).toBeGreaterThanOrEqual(ACCEPTED_CADENCE_TARGETS.minDeckExhaustedShare);
    expect(recordedShare).toBeLessThanOrEqual(ACCEPTED_CADENCE_TARGETS.maxDeckExhaustedShare);
    for (const side of ['player', 'adversary'] as const) {
      expect(
        evidence.deadEnds.discards[side] / evidence.cadence.matches,
      ).toBeLessThanOrEqual(ACCEPTED_CADENCE_TARGETS.maxDiscardsPerSidePerMatch);
    }
    expect(evidence.turns.average).toBeLessThanOrEqual(
      ACCEPTED_CADENCE_TARGETS.maxAverageTurns,
    );
    expect(evidence.outcomes.winRate).toBeGreaterThanOrEqual(
      ACCEPTED_CADENCE_TARGETS.minWinRate,
    );
    expect(evidence.outcomes.winRate).toBeLessThanOrEqual(
      ACCEPTED_CADENCE_TARGETS.maxWinRate,
    );
    expect(
      Math.abs(evidence.outcomes.averagePlayerVp - evidence.outcomes.averageAdversaryVp),
    ).toBeLessThanOrEqual(ACCEPTED_CADENCE_TARGETS.maxAverageVpSpread);
  });
});
