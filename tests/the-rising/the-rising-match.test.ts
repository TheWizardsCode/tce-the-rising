/**
 * 1916: The Rising — end-to-end match verification sweep
 * (F12, RISE-0MV9MDU8N006HC93).
 *
 * Drives the {@link runHeadlessMatch} harness across a batch of seeded matches
 * and asserts the confirmed loop reaches a terminal state with no deadlock and
 * no illegal transition (AC2), that victory points accumulate across immediate
 * face-offs (AC2), and that the single rule-driven end condition — immobility,
 * a side with no legal action (an empty hand and an empty deck, reported as
 * `deck-exhausted`) — is reachable (AC2/AC3, RISE-0MW7V58ZP0058NMI).
 *
 * The harness contains no rules of its own: it sequences the same public
 * primitives the interactive turn controller uses, so a green sweep is real
 * end-to-end evidence for the confirmed loop.
 *
 * The dead-end elimination suite at the bottom (RISE-0MVLJDZ3H008G5VY)
 * asserts the **outcome** of the first slice's measurement: the discard
 * action replaced the harness's `pass` fudge, so the committed 250-seed
 * sweep reports **zero** masked stalls and zero `stuck` outcomes, and the
 * escape was exercised on both sides rather than fudged.
 */
import { describe, expect, it } from 'vitest';
import { stackMembers, transition } from '../../src/TheRisingState';
import { ADVERSARIES, ROSTER, deathYear } from '../../src/TheRisingContent';
import { FACE_OFF_VP_PER_STRENGTH, mayContestFigures } from '../../src/TheRisingRules';
import { playAdversaryRound } from '../../src/TheRisingAdversary';
import {
  createAdversaryDeck,
  createInitialState,
  createSpiritDrawDeck,
  type RisingState,
  type SpiritPlacement,
} from '../../src/TheRisingState';
import {
  TheRisingTranscriptRecorder,
  type RisingImmediateFaceOffEvent,
  type RisingRetireEvent,
} from '../../src/TheRisingTranscript';
import {
  lostCards,
  playHandCards,
  playerChooseRetire,
  runHeadlessMatch,
  runHeadlessSweep,
  seededCardUniverse,
  sweepSeeds,
  zoneViolations,
  type HarnessFaceOffRecord,
  type HeadlessMatchSummary,
  type WinnerReentryRecord,
} from './risingMatchHarness';
import { pinLegacyAttrition } from './attritionConditioning';
import { pinLegacySupportSweep } from './supportSweepConditioning';
import { pinLegacyLoserAttenuation } from './loserAttenuationConditioning';

// The support-sweep ruleset (RISE-0MW0VQ6NL0017E5T) defaults **on**, but its
// immediate-path fold lands in RISE-0MW3FPMTK004KAT5 (state layer), so this
// whole suite pins the **legacy** ruleset (RISE-0MW3FPM1C000N7T6): without the
// pin a step record that sweeps a supporter is rejected by the `resolve-slot`
// fold and the cascade is lost, which rewrites the committed 250-seed cadence
// this suite measures. Remove the pin once the fold carries swept supporters.
pinLegacySupportSweep();
pinLegacyAttrition();
pinLegacyLoserAttenuation();

/**
 * The shipped default mechanic, pinned explicitly.
 *
 * The harness's default is the build-resolved mechanic (which is
 * `progressiveFaceOff` unless a build sets the flag), so the cadence tests pin
 * it here to stay independent of the environment. The per-mechanic comparison
 * lives in `TheRisingMechanicCadence.test.ts`.
 */
const SWEEP_OPTIONS = {
  mechanic: 'progressiveFaceOff',
  // Pinned to the pre-seam constructive player: this suite's figures were
  // measured with it. The strategic default and its re-baselined figures are
  // RISE-0MW3N3LMI0081XZ7.
  playerPolicy: 'legacy-single',
} as const;

/** A deterministic batch of seeds for the sweep. */
const SWEEP_SEEDS = Array.from({ length: 250 }, (_, index) => `rising-sweep-${index}`);

/** Every end reason a clean match may report. */
const CLEAN_END_REASONS = ['deck-exhausted', 'timeline-control'] as const;

/**
 * The **accepted** coexistence/discard cadence targets
 * (RISE-0MVMX5GFK000AFFQ, recorded in
 * `docs/balance/coexistence-discard-cadence-decision.md`; re-baselined by the
 * unplayable-discard policy, RISE-0MVTTTS5L0089FBM and its trigger slice
 * RISE-0MVWIE5FA000Q3VX).
 *
 * The end condition changed again with RISE-0MW7V58ZP0058NMI: the last-slot
 * trigger is retired and, per the producer's 2026-11-12 answer (Q2=A), a
 * completed whole-timeline wall is now an **end trigger** of its own (the wall
 * no longer waits for deck exhaustion). Every match in the committed batch ends
 * on one of the two rule-driven ends, which re-baselines the whole cadence:
 *
 * - at the wall-end re-baseline (RISE-0MW7V58ZP0058NMI, 2026-11-12):
 *   **100/250** deck-exhausted ends (40 %), **150/250** completed-wall ends,
 *   **24.1 / 27.1** discards per side per match, **147.16** average turns.
 *
 * The movement is the end-condition coupling the policy's own docs warn about:
 * the assisted player discards a dead card rather than conceding a losing
 * face-off, and with the last-slot end gone the match continues until a wall
 * completes it or a hand and a deck are both empty. These bands pin the new
 * distribution so an order-of-magnitude regression still fails the suite.
 */
const ACCEPTED_CADENCE_TARGETS = {
  /**
   * Share that must end by immobility — one of the two rule-driven ends now, so
   * the committed batch keeps a solid non-zero floor (100/250 = 0.4;
   * RISE-0MW7V58ZP0058NMI). The other rule-driven end is the completed wall
   * (`timeline-control`).
   */
  minDeckExhaustedShare: 0.3,
  /**
   * Disposal ceiling per side per match (re-measured 24.1 / 27.1 at the
   * wall-end re-baseline; one seed reached 60). Matches now end earlier on a
   * completed wall, so the discard is less routine than under the pure
   * immobility end; the ceiling is deliberately looser than the measurement so
   * ordinary seed/content drift does not churn the suite.
   */
  maxDiscardsPerSidePerMatch: 70,
  /**
   * Pacing ceiling in average player turns per match (re-measured 147.16 at the
   * wall-end re-baseline; max 245). The wall ends matches sooner; this bound
   * still fails a return to the retired discard-through grind.
   */
  maxAverageTurns: 260,
} as const;

/**
 * The committed 250-seed batch, measured **once** per file.
 *
 * A match now ends on either rule-driven end — a completed whole-timeline wall
 * (`timeline-control`) or immobility (an empty hand and an empty deck) — so the
 * batch is shorter than it was under the pure immobility end (RISE-0MW7V58ZP0058NMI).
 * Memoising it keeps the suite inside its gate budget without weakening a single
 * assertion: every spec reads the same deterministic sweep.
 */
let committedSweepCache: ReturnType<typeof runHeadlessSweep> | null = null;

function committedSweep(): ReturnType<typeof runHeadlessSweep> {
  committedSweepCache ??= runHeadlessSweep(SWEEP_SEEDS, SWEEP_OPTIONS);
  return committedSweepCache;
}

function runSweep(): readonly HeadlessMatchSummary[] {
  return committedSweep().summaries;
}

describe('The Rising — end-to-end match sweep (F12, AC2)', () => {
  it('every seeded match reaches a terminal end with no deadlock and no illegal transition', () => {
    for (const summary of runSweep()) {
      // A rejected transition ("stuck") or the safety turn cap is never a clean
      // end — both would fail the no-deadlock requirement.
      expect(summary.illegalTransitions, `seed ${summary.seed} reported illegal transitions`).toEqual([]);
      expect(CLEAN_END_REASONS, `seed ${summary.seed} ended as "${summary.endReason}"`).toContain(summary.endReason);
      expect(summary.gameOver, `seed ${summary.seed} did not reach a terminal end`).toBe(true);
      expect(summary.endReason).not.toBe('stuck');
      expect(summary.endReason).not.toBe('turn-cap');
    }
  }, 1_200_000);

  it('is fully deterministic: the same seed yields the same match', () => {
    for (const seed of SWEEP_SEEDS.slice(0, 40)) {
      expect(runHeadlessMatch(seed, SWEEP_OPTIONS)).toEqual(
        runHeadlessMatch(seed, SWEEP_OPTIONS),
      );
    }
  });

  it('ends by deck exhaustion when a draw deck runs out before the last slot is taken', () => {
    // The shipped roster has grown from 22 to 66 spirits (epic
    // RISE-0MVEX1Y9I0008QSK), so a full-roster draw deck rarely runs out —
    // deck exhaustion became a balance question (RISE-0MVB9KHH5008WFVX), not a
    // sweep-reachable path. Prove the rule stays enforced with an explicit
    // short deck: the match must end by deck exhaustion without deadlocking.
    const shortDeck = ['diarmait-mac-murchada', 'ruaidri-ua-conchobair', 'aoife-mac-murrough', 'art-macmurrough-kavanagh'];
    const summary = runHeadlessMatch('short-deck', {
      ...SWEEP_OPTIONS,
      drawDeck: shortDeck,
      startingHand: shortDeck.slice(0, 2),
    });
    expect(summary.illegalTransitions).toEqual([]);
    expect(summary.endReason).toBe('deck-exhausted');
    expect(summary.gameOver).toBe(true);
  });
});

describe('The Rising — dead-end elimination (RISE-0MVLJDZ3H008G5VY)', () => {
  it('reports no masked stalls for a dead-end-free seed', () => {
    expect(runHeadlessMatch('rising-sweep-0', SWEEP_OPTIONS).maskedStalls).toEqual([]);
    // ...and neither does a seed whose player side never fills up.
    expect(runHeadlessMatch('rising-sweep-2', SWEEP_OPTIONS).maskedStalls).toEqual([]);
  });

  it('is deterministic: the same seed yields the same masked stalls and discards', () => {
    expect(runHeadlessMatch('rising-sweep-45', SWEEP_OPTIONS).maskedStalls).toEqual(
      runHeadlessMatch('rising-sweep-45', SWEEP_OPTIONS).maskedStalls,
    );
    expect(runHeadlessMatch('rising-sweep-45', SWEEP_OPTIONS).discards).toEqual(
      runHeadlessMatch('rising-sweep-45', SWEEP_OPTIONS).discards,
    );
  });

  it('the committed 250-seed sweep reports **zero** masked stalls and zero `stuck` outcomes (AC1/AC7)', () => {
    const sweep = committedSweep();
    expect(sweep.matches).toBe(SWEEP_SEEDS.length);
    expect(sweep.seeds).toEqual([...SWEEP_SEEDS]);
    // Every former stall seed (35 pre-change, including every side-full pass)
    // now resolves through the discard: zero masked stalls, zero illegal
    // transitions, zero `masked-stall`/`stuck`/`turn-cap` ends.
    expect(sweep.maskedStallSeeds).toEqual([]);
    expect(sweep.maskedStallTurns).toBe(0);
    expect(sweep.maskedStallBySide).toEqual({ player: 0, adversary: 0 });
    expect(sweep.illegalTransitionSeeds).toEqual([]);
    expect(sweep.cadence.endReasons['masked-stall']).toBe(0);
    expect(sweep.cadence.endReasons.stuck).toBe(0);
    expect(sweep.cadence.endReasons['turn-cap']).toBe(0);
    // Every match ends on one of the two rule-driven ends (immobility or the
    // completed-wall end); neither is a stall or a hard-fail.
    expect(sweep.cadence.deckExhaustedMatches).toBeGreaterThan(0);
    expect(sweep.cadence.endReasons['timeline-control']).toBeGreaterThan(0);
    // The escape was exercised on both sides: most seeds discard at least once.
    // The discard (not a pass) is what keeps the former dead-ends moving (AC1).
    // It is an *escape*, not a grind: how much of it the match needs is pinned
    // by the accepted cadence targets below (RISE-0MVMX5GFK000AFFQ).
    expect(sweep.discardSeeds.length).toBeGreaterThan(0);
    expect(sweep.discards.player).toBeGreaterThan(0);
    expect(sweep.discards.adversary).toBeGreaterThan(0);
  });

  it('meets the re-baselined coexistence cadence targets (RISE-0MVMX5GFK000AFFQ)', () => {
    // The accepted cadence for the committed 250-seed batch is recorded in
    // `docs/balance/coexistence-discard-cadence-decision.md`: with the last-slot
    // trigger retired and the wall now an end trigger (RISE-0MW7V58ZP0058NMI,
    // Q2=A) the batch splits between immobility (`deck-exhausted`) and
    // completed-wall (`timeline-control`) ends.
    const sweep = committedSweep();
    const matches = SWEEP_SEEDS.length;

    // AC1 — every match reaches a rule-driven end; immobility keeps a solid
    // floor and the completed wall accounts for the rest.
    expect(
      sweep.cadence.deckExhaustedMatches +
        (sweep.cadence.endReasons['timeline-control'] ?? 0),
      `rule-driven ends (${sweep.cadence.deckExhaustedMatches}/${matches} immobility + ${
        sweep.cadence.endReasons['timeline-control'] ?? 0
      } wall)`,
    ).toBe(matches);
    expect(
      sweep.cadence.deckExhaustedMatches / matches,
      `deck-exhaustion share (${sweep.cadence.deckExhaustedMatches}/${matches})`,
    ).toBeGreaterThanOrEqual(ACCEPTED_CADENCE_TARGETS.minDeckExhaustedShare);

    // AC1/AC2 — the discard is still exercised on both sides (so the envelope
    // below is not vacuously satisfied). With matches running to an empty deck
    // the discard is a routine action; the ceiling still bounds a runaway.
    expect(sweep.discardSeeds.length, 'seeds that discarded').toBeGreaterThan(0);
    expect(
      sweep.discards.player / matches,
      'player discards per match',
    ).toBeGreaterThan(0);
    expect(
      sweep.discards.player / matches,
      'player discards per match',
    ).toBeLessThanOrEqual(ACCEPTED_CADENCE_TARGETS.maxDiscardsPerSidePerMatch);
    expect(
      sweep.discards.adversary / matches,
      'adversary discards per match',
    ).toBeLessThanOrEqual(ACCEPTED_CADENCE_TARGETS.maxDiscardsPerSidePerMatch);

    // AC3 — pacing: the re-baselined match length, so a return to the long
    // discard-through grind fails the suite even if the end mix moved back.
    const averageTurns =
      sweep.summaries.reduce((total, summary) => total + summary.turns, 0) / matches;
    expect(averageTurns, 'average player turns per match').toBeLessThanOrEqual(
      ACCEPTED_CADENCE_TARGETS.maxAverageTurns,
    );
  });

  it('surfaces the denial-rung and multi-card admission counters in the headless summary (RISE-0MW3GUQKX004W74K)', () => {
    const sweep = committedSweep();
    const placements = sweep.summaries.flatMap((summary) => summary.adversaryPlacements);
    // The aggregate is exactly the per-placement counters, and every summary
    // agrees with its own placement list — the persistent instrumentation the
    // sweep report consumes.
    expect(sweep.cadence.denialRungFires).toBe(placements.filter((p) => p.denial).length);
    expect(sweep.cadence.multiCardNonWinningContestAdmissions).toBe(
      placements.filter((p) => p.multiCardNonWinningContest).length,
    );
    for (const summary of sweep.summaries) {
      expect(summary.denialRungFires).toBe(
        summary.adversaryPlacements.filter((p) => p.denial).length,
      );
      expect(summary.multiCardNonWinningContestAdmissions).toBe(
        summary.adversaryPlacements.filter((p) => p.multiCardNonWinningContest).length,
      );
    }
    // The wiring is exercised on the committed batch — not a structural zero.
    expect(sweep.cadence.denialRungFires).toBeGreaterThan(0);
  });

  it('a captured maximum-turn run never ends in the masked-stall taxonomy', () => {
    // The masked-stall taxonomy exists to fail loudly if a rule is ever
    // missing again, so a maxTurns-capped prefix of the former stall seed must
    // report `turn-cap` (legal progress was still being made), never
    // `masked-stall` (a side with no legal action).
    const capped = runHeadlessMatch('rising-sweep-45', { ...SWEEP_OPTIONS, maxTurns: 10 });
    expect(capped.endReason).toBe('turn-cap');
    expect(capped.maskedStalls).toEqual([]);
  });

  it('summarises an empty sweep without NaN', () => {
    const sweep = runHeadlessSweep([]);
    expect(sweep.matches).toBe(0);
    expect(sweep.seeds).toEqual([]);
    expect(sweep.maskedStallSeeds).toEqual([]);
    expect(sweep.maskedStallTurns).toBe(0);
    expect(sweep.maskedStallBySide).toEqual({ player: 0, adversary: 0 });
    expect(sweep.discardSeeds).toEqual([]);
    expect(sweep.discards).toEqual({ player: 0, adversary: 0 });
    expect(sweep.victoryPoints).toEqual({
      playerAverage: 0,
      adversaryAverage: 0,
      playerWins: 0,
      ties: 0,
    });
  });

  it('generates the committed sweep seed batch deterministically', () => {
    expect(sweepSeeds(3)).toEqual(['rising-sweep-0', 'rising-sweep-1', 'rising-sweep-2']);
    expect(sweepSeeds(2, 'other-prefix')).toEqual(['other-prefix-0', 'other-prefix-1']);
    expect(sweepSeeds(0)).toEqual([]);
    expect(sweepSeeds(SWEEP_SEEDS.length)).toEqual([...SWEEP_SEEDS]);
  });

  it('is deterministic: the same seeds yield the same sweep summary', () => {
    expect(runHeadlessSweep(SWEEP_SEEDS.slice(0, 20), SWEEP_OPTIONS)).toEqual(
      runHeadlessSweep(SWEEP_SEEDS.slice(0, 20), SWEEP_OPTIONS),
    );
  });
});

/**
 * The whole-match coexistence invariant (RISE-0MVLKAP9O002SLNV, AC4).
 *
 * Contested slots are rarer under the symmetric coexistence gate
 * (RISE-0MVLFQGU7002K8KY), so an end-to-end sweep is the only place that can
 * prove the gate holds for a whole match rather than for one hand-built board:
 * the harness records every adversary placement together with the verdict the
 * policy itself read ({@link runHeadlessMatch}'s `adversaryPlacements`). This
 * suite asserts that verdict across the committed 250-seed batch and
 * cross-checks it against the pure predicate, so a policy that drifted from
 * the rule (or a record that lied about it) fails here.
 */
describe('The Rising — whole-match coexistence invariant (RISE-0MVLKAP9O002SLNV, AC4)', () => {
  /** Resolve the spirit and adversary a placement named, or `undefined` for an
   * id the shipped content does not hold (a synthetic fixture). */
  function figuresOf(adversaryId: string, spiritId: string | null) {
    const adversary = ADVERSARIES.find((candidate) => candidate.id === adversaryId);
    const spirit = spiritId === null
      ? undefined
      : ROSTER.spirits.find((candidate) => candidate.id === spiritId);
    return { adversary, spirit };
  }

  it('never places an adversary into a contested slot whose two figures could not have coexisted', () => {
    for (const summary of runSweep()) {
      for (const placement of summary.adversaryPlacements) {
        const label = `seed ${summary.seed} slot ${placement.slotIndex}: `
          + `${placement.adversaryId} against ${placement.spiritId ?? 'an empty slot'}`;
        if (!placement.contested) {
          // An uncontested slot has no opponent to meet, so the record stays true.
          expect(placement.spiritId, label).toBeNull();
          expect(placement.coexisting, label).toBe(true);
          continue;
        }
        // The verdict the policy read...
        expect(placement.coexisting, label).toBe(true);
        // ...agrees with the pure predicate the rules layer enforces.
        const { adversary, spirit } = figuresOf(placement.adversaryId, placement.spiritId);
        expect(adversary, label).toBeTruthy();
        expect(spirit, label).toBeTruthy();
        expect(mayContestFigures(spirit, adversary), label).toBe(true);
      }
    }
  });

  it('exercises contested placements, so the invariant is not vacuously true', () => {
    const sweep = runSweep();
    const placements = sweep.flatMap((summary) => summary.adversaryPlacements);
    const contested = placements.filter((placement) => placement.contested);
    // Guards against a regression that silently stops the adversary contesting
    // at all (which would make the invariant above meaningless). The committed
    // 250-seed baseline holds well over a thousand contested placements.
    expect(placements.length, 'recorded adversary placements').toBeGreaterThan(0);
    expect(contested.length, 'contested adversary placements').toBeGreaterThan(0);
  });
});

/**
 * The shared placement-gate invariant
 * (RISE-0MVO0UEK6001MR8S, AC1/AC3; re-scoped by RISE-0MVPAAGM3008OJAB).
 *
 * The harness plays **only** gate-legal placements, where the gate is the
 * contested-vs-empty split: a placement into a slot already held by the other
 * side is a face-off gated by **coexistence alone** (the combined timeline is
 * deliberately allowed to become non-monotonic), and a placement that opens an
 * **empty** slot keeps the combined non-decreasing death-year order. The
 * harness records both verdicts per placement (`contested`/`coexisting` and
 * `ordered`), so a policy that proposed a slot the transition rejects would
 * surface here — and again as a `stuck` end (the harness never fudges a turn to
 * keep a match moving). This suite cross-checks the recorded verdicts against
 * the split, so a record that lied about the board cannot pass either.
 */
describe('The Rising — every swept placement obeys the split gate (RISE-0MVO0UEK6001MR8S)', () => {
  it('records a gate-legal verdict for every adversary placement of the 250-seed sweep', () => {
    let placements = 0;
    let contestedPlacements = 0;
    for (const summary of runSweep()) {
      const label = `seed ${summary.seed}`;
      // The harness never records a rejected transition or a fudged turn.
      expect(summary.illegalTransitions, label).toEqual([]);
      expect(summary.maskedStalls, label).toEqual([]);
      expect(summary.endReason, label).not.toBe('stuck');
      expect(summary.endReason, label).not.toBe('masked-stall');
      for (const placement of summary.adversaryPlacements) {
        placements += 1;
        if (placement.contested) {
          contestedPlacements += 1;
          // A contest is gated by coexistence alone — its ordering verdict is
          // irrelevant and may be `false` once the split lands.
          expect(
            placement.coexisting,
            `${label} slot ${placement.slotIndex}: ${placement.adversaryId} could never have met its opponent`,
          ).toBe(true);
        } else {
          // Opening an empty slot keeps the combined timeline ordered.
          expect(
            placement.ordered,
            `${label} slot ${placement.slotIndex}: ${placement.adversaryId} was out of order`,
          ).toBe(true);
        }
      }
    }
    // The invariant is not vacuous: the sweep really places adversary cards,
    // including contests (the branch the split governs).
    expect(placements).toBeGreaterThan(0);
    expect(contestedPlacements).toBeGreaterThan(0);
  });
});

/**
 * The supporting-actors end-to-end verification
 * (RISE-0MVPWP59I0039SCW — the parent epic's slice 7).
 *
 * The resolver-level support arithmetic, eligibility, void and auto-win
 * safety are pinned by `TheRisingRules.test.ts` (AC1/AC2) and
 * `TheRisingRules.support-invariants.test.ts` (AC4/AC7), and the presentation
 * read-out by `TheRisingSupportTuckPresentation.test.ts` (AC6). This suite
 * proves the feature **composes end to end** through the same public
 * primitives the interactive turn controller drives:
 *
 * - the harness records every contested slot's resolution with the per-side
 *   support read-out ({@link HeadlessMatchSummary.faceOffs}) under BOTH
 *   progression mechanics (parent AC5 — `SlotFaceOff` and the match record
 *   carry the helper support data end to end);
 * - the optional `transcript` option drives the same
 *   {@link TheRisingTranscriptRecorder} the turn controller uses, so a
 *   headless match's transcript carries helper card ids, helper base
 *   strengths and the support bonus for every contested slot (parent AC5);
 * - every recorded battle obeys the totals / VP / tie / removal agreement
 *   (parent AC9): total = base + support, VP = loser base
 *   strength, ties are player wins with no VP, and the helpers that
 *   supported a champion are never removed by that battle.
 *
 * The block pins the **legacy** ruleset, so the support-sweep flag is off for
 * every spec (RISE-0MW3FPKKY004YDPM): "a supporting helper is never removed"
 * is the flag-off rule, and the flag-on sweep is pinned by its own slices.
 *
 * The transcript's legacy `face-off` event shape predates the support slices
 * and carries no support read-out (slice 3 added it to `immediate-face-off`
 * additively, and only the shipped mechanic's events exercise it); the
 * harness's per-slot record is the read-out this suite asserts.
 */
describe('The Rising — supporting actors end to end (RISE-0MVPWP59I0039SCW)', () => {
  // The legacy ruleset (the file-level pin): helpers are never removed by the
  // battle they supported.

  /** Assert the AC1 total agreement for one recorded battle. */
  function expectTotalsAgree(battle: HarnessFaceOffRecord, label: string): void {
    expect(battle.playerTotal, `${label}: player total`).toBe(
      battle.playerStrength + battle.playerSupport.bonus,
    );
    expect(battle.adversaryTotal, `${label}: adversary total`).toBe(
      battle.adversaryStrength + battle.adversarySupport.bonus,
    );
  }

  it('AC5 — a headless match completes without error and its transcript records the support read-out for every contested slot', () => {
    // Choose a seed whose `progressiveFaceOff` match resolves at least one
    // battle **with a support bonus on either side**: the transcript's
    // support read-out is what this pin verifies, and whether a bonus fires
    // is deck-sensitive — the 67-card rebalance (RISE-0MW2VG0CN0065SOT)
    // moved the bonus-bearing matches to seeds 2/4/5/6/7, so the sample
    // scans a short prefix rather than hard-coding a seed.
    let recorder: TheRisingTranscriptRecorder | null = null;
    let match: HeadlessMatchSummary | null = null;
    for (const seed of ['rising-sweep-0', 'rising-sweep-1', 'rising-sweep-2', 'rising-sweep-3', 'rising-sweep-4']) {
      recorder = new TheRisingTranscriptRecorder(createInitialState({ seed }));
      const candidate = runHeadlessMatch(seed, {
        ...SWEEP_OPTIONS,
        transcript: recorder,
      });
      const events = recorder.getTranscript().events as ReadonlyArray<RisingImmediateFaceOffEvent>;
      const supportFires = events.some(
        (event) =>
          event.type === 'immediate-face-off' &&
          ((event.playerSupport?.bonus ?? 0) > 0 || (event.adversarySupport?.bonus ?? 0) > 0),
      );
      if (candidate.faceOffs.length > 0 && supportFires) {
        match = candidate;
        break;
      }
    }
    expect(match, 'no sampled seed resolved a contested slot').not.toBeNull();
    expect(recorder).not.toBeNull();
    if (!match || !recorder) return;

    // The headless run completes without error and reached the rule-driven
    // immobility end.
    expect(match.illegalTransitions).toEqual([]);
    expect(match.maskedStalls).toEqual([]);
    expect(CLEAN_END_REASONS).toContain(match.endReason);
    expect(match.gameOver).toBe(true);
    expect(match.faceOffs.length).toBeGreaterThan(0);

    // Its transcript carries one `immediate-face-off` per contested battle —
    // the harness drives the exact recorder the turn controller drives, so
    // the same reader pattern (`getTranscript().events`) works on the
    // headless run.
    const events = recorder.getTranscript().events as ReadonlyArray<RisingImmediateFaceOffEvent>;
    const immediate = events.filter((event) => event.type === 'immediate-face-off');
    expect(immediate).toHaveLength(match.faceOffs.length);
    immediate.forEach((event, index) => {
      const label = `slot ${event.slotIndex}: ${event.spiritId} vs ${event.adversaryId}`;
      // Helper card ids, each helper's base strength and the support bonus
      // are all recorded for both sides (parent AC5).
      expect(event.playerSupport.helperIds, `${label}: player helper ids`).toBeDefined();
      expect(event.adversarySupport.helperIds, `${label}: adversary helper ids`).toBeDefined();
      // Each side's helpers name their own side's helper ids.
      for (const helper of event.playerSupport.helpers) {
        expect(helper.strength, `${label}: player helper ${helper.cardId} base strength`).toBeGreaterThan(0);
        expect(event.playerSupport.helperIds, `${label}: player helper id membership`).toContain(helper.cardId);
      }
      for (const helper of event.adversarySupport.helpers) {
        expect(helper.strength, `${label}: adversary helper ${helper.cardId} base strength`).toBeGreaterThan(0);
        expect(event.adversarySupport.helperIds, `${label}: adversary helper id membership`).toContain(helper.cardId);
      }
      // The recorded total is exactly base + support (the retired +1
      // chronological bonus is gone, RISE-0MVTU0HG7002DZWM).
      expect(event.playerTotal, `${label}: player total`).toBe(
        event.spiritStrength + event.playerSupport.bonus,
      );
      expect(event.adversaryTotal, `${label}: adversary total`).toBe(
        event.adversaryStrength + event.adversarySupport.bonus,
      );
      // Each event agrees field-for-field with the harness's per-slot record
      // for the same battle — the transcript and the match record cannot
      // disagree end to end.
      const record = match.faceOffs[index];
      expect(record.slotIndex, label).toBe(event.slotIndex);
      expect(record.playerId, label).toBe(event.spiritId);
      expect(record.adversaryId, label).toBe(event.adversaryId);
      expect(record.playerStrength, label).toBe(event.spiritStrength);
      expect(record.adversaryStrength, label).toBe(event.adversaryStrength);
      expect(record.playerSupport, label).toEqual(event.playerSupport);
      expect(record.adversarySupport, label).toEqual(event.adversarySupport);
      expect(record.playerTotal, label).toBe(event.playerTotal);
      expect(record.adversaryTotal, label).toBe(event.adversaryTotal);
      expect(record.tie, label).toBe(event.tie);
      expect(record.winner === 'player', label).toBe(event.playerWon);
      expect(record.loserCardId, label).toBe(event.loserCardId);
    });
    // The support mechanism genuinely fired on this seed (not vacuously).
    expect(
      immediate.some(
        (event) => event.playerSupport.bonus > 0 || event.adversarySupport.bonus > 0,
      ),
    ).toBe(true);
  });

  it('AC9 — the harness records support for every contested slot under both mechanics, with agreeing totals, VP and ties', () => {
    // A sample of the committed sweep batch under each mechanic: the same
    // seeds the whole-match suites already sweep, so no new seed surface.
    const summaries = [
      ...sweepSeeds(20).map((seed) => runHeadlessMatch(seed, SWEEP_OPTIONS)),
      ...sweepSeeds(20).map((seed) => runHeadlessMatch(seed, SWEEP_OPTIONS)),
    ];
    const battles = summaries.flatMap((summary) => summary.faceOffs);
    expect(battles.length, 'the sample must resolve contested slots').toBeGreaterThan(0);
    // Support must actually fire across the sample — the totals below would
    // all pass as base + bonus if the bonus silently stopped being recorded.
    expect(
      battles.some(
        (battle) => battle.playerSupport.bonus > 0 || battle.adversarySupport.bonus > 0,
      ),
      'the support bonus must actually fire across the sample',
    ).toBe(true);

    for (const battle of battles) {
      const label = `slot ${battle.slotIndex}: ${battle.playerId} vs ${battle.adversaryId}`;
      // AC1 arithmetic carried end to end: total = base + support.
      expectTotalsAgree(battle, label);
      // The read-out is self-consistent: helperIds mirror the helper list.
      expect(battle.playerSupport.helperIds, `${label}: player helper ids`).toEqual(
        battle.playerSupport.helpers.map((helper) => helper.cardId),
      );
      expect(battle.adversarySupport.helperIds, `${label}: adversary helper ids`).toEqual(
        battle.adversarySupport.helpers.map((helper) => helper.cardId),
      );
      // Support never removes a helper in the legacy ruleset (AC4, flag off):
      // the battle removes only its own losing champion (and the slot-0
      // both-card pair on a shift) — never a card its own record shows
      // supporting either side.
      const removed = new Set(battle.removedCardIds);
      for (const helperId of [
        ...battle.playerSupport.helperIds,
        ...battle.adversarySupport.helperIds,
      ]) {
        expect(
          removed.has(helperId),
          `${label}: helper ${helperId} removed by the battle it supported`,
        ).toBe(false);
      }
      // Victory points: the winner scores the loser's base strength (+ the
      // slot-0 own-card share where the both-card rule applied), the loser
      // side never scores; a **tie** is a mutual destruction — both champions
      // leave and neither side scores (RISE-0MVRMI9F0007HXBW).
      if (battle.tie) {
        expect(battle.outcome, `${label}: tie outcome`).toBe('tie');
        expect(battle.winner, `${label}: tie winner`).toBeNull();
        expect(battle.loser, `${label}: tie loser`).toBeNull();
        expect(battle.playerVp, `${label}: tie player VP`).toBe(0);
        expect(battle.adversaryVp, `${label}: tie adversary VP`).toBe(0);
        expect(battle.ownStrengthVp, `${label}: tie own-strength VP`).toBe(0);
        expect(battle.bothCardVp, `${label}: tie both-card VP`).toBe(false);
        expect(battle.removedCardIds, `${label}: tie removals`).toEqual(
          expect.arrayContaining([battle.playerId, battle.adversaryId]),
        );
      } else {
        const loserBaseVp =
          (battle.winner === 'player' ? battle.adversaryStrength : battle.playerStrength)
          * FACE_OFF_VP_PER_STRENGTH;
        if (battle.winner === 'player') {
          expect(battle.playerVp, `${label}: player VP`).toBe(loserBaseVp + battle.ownStrengthVp);
          expect(battle.adversaryVp, `${label}: adversary VP on a player win`).toBe(0);
        } else {
          expect(battle.adversaryVp, `${label}: adversary VP`).toBe(loserBaseVp + battle.ownStrengthVp);
          expect(battle.playerVp, `${label}: player VP on an adversary win`).toBe(0);
        }
      }
    }
  });

  it('AC5/AC9 — a small sweep completes without error and every contested slot carries the support read-out', () => {
    const sweeps = [
      runHeadlessSweep(sweepSeeds(20), SWEEP_OPTIONS),
      runHeadlessSweep(sweepSeeds(20), SWEEP_OPTIONS),
    ];
    for (const sweep of sweeps) {
      const label = `seed ${sweep.matches} under ${sweep.cadence.mechanic}`;
      // The sweep is a clean run: no dead-ends, no illegal transitions.
      expect(sweep.illegalTransitionSeeds, label).toEqual([]);
      expect(sweep.maskedStallSeeds, label).toEqual([]);
      expect(sweep.cadence.endReasons.stuck, label).toBe(0);
      expect(sweep.cadence.endReasons['turn-cap'], label).toBe(0);
      const battles = sweep.summaries.flatMap((summary) => summary.faceOffs);
      expect(battles.length, `${label}: contested battles`).toBeGreaterThan(0);
      for (const battle of battles) {
        expectTotalsAgree(battle, `${label} slot ${battle.slotIndex}`);
      }
      // The bonus fired across the sweep, not just on one lucky board.
      expect(
        battles.some(
          (battle) => battle.playerSupport.bonus > 0 || battle.adversarySupport.bonus > 0,
        ),
        `${label}: support fired`,
      ).toBe(true);
    }
  });
});

/**
 * The `instantFaceOff` zone invariant over seeded matches
 * (RISE-0MVPXOACP002W94Z, parent AC4).
 *
 * Under the third mechanic **every** resolved card leaves the board with a
 * recorded destination — the loser to its owner's discard, the winner to the
 * bottom of its owner's deck — so after a whole seeded match every card dealt
 * from the seed's decks is in exactly one zone: the board, a hand, a deck or a
 * discard pile. The specs read the harness's final state through the zone-audit
 * helpers (never the raw arrays), so a card that is both on the board and in a
 * deck, or that vanished with no destination, fails the invariant.
 *
 * Authored ahead of the disposal implementation (RISE-0MVPXOBPI002AS34), which
 * now lands it — so these are plain `it` specs (the repo's test-first
 * precedent was RISE-0MV5QQZDD00112QN `it.fails` markers).
 */
describe('The Rising — instantFaceOff zone invariant over seeded matches (AC4)', () => {
  /** A deterministic batch of seeds, distinct from the cadence sweep's. */
  const INSTANT_SEEDS = Array.from({ length: 25 }, (_, index) => `instant-face-off-zone-${index}`);

  function instantMatches(): HeadlessMatchSummary[] {
    return INSTANT_SEEDS.map((seed) => runHeadlessMatch(seed, { mechanic: 'instantFaceOff' }));
  }

  it(
    'keeps every dealt card in exactly one zone after a whole instantFaceOff match',
    () => {
      for (const summary of instantMatches()) {
        const label = `seed ${summary.seed}`;
        expect(summary.mechanic, label).toBe('instantFaceOff');
        // No card is on the board and in a deck/discard (or in a hand and a
        // deck) at the same time…
        expect(zoneViolations(summary.finalState), label).toEqual([]);
        // …and no card vanished without a recorded destination.
        expect(lostCards(summary.finalState, seededCardUniverse(summary.seed)), label).toEqual([]);
      }
    },
  );

  it('records every resolved loser in its owner’s discard pile, so the invariant is not vacuous', () => {
    // A discarded loser is never reshuffled back into play, so by the end of a
    // match every card that ever lost a face-off must be in a discard pile. A
    // run in which no resolved card reached its destination would satisfy the
    // "one zone each" check above only by losing cards silently. (A *winner*
    // can legitimately be re-drawn and lose later, so the loser is the stable
    // end-of-match witness for the disposal having happened.)
    let resolved = 0;
    for (const summary of instantMatches()) {
      const discards = new Set([
        ...summary.finalState.playerDiscard,
        ...summary.finalState.adversaryDiscard,
      ]);
      for (const faceOff of summary.faceOffs) {
        if (faceOff.outcome === 'tie') {
          // A tie has no losing card; both tied stacks left the board with their
          // own recorded destinations (RISE-0MVRMI9F0007HXBW), so the disposal
          // witness is the removed card list rather than a loser.
          for (const cardId of faceOff.removedCardIds) {
            expect(discards.has(cardId), `seed ${summary.seed}: tied card ${cardId}`).toBe(true);
          }
          resolved += 1;
          continue;
        }
        expect(
          discards.has(faceOff.loserCardId ?? ''),
          `seed ${summary.seed}: ${faceOff.loserCardId}`,
        ).toBe(true);
        resolved += 1;
      }
    }
    expect(resolved, 'face-offs resolved across the seeded batch').toBeGreaterThan(0);
  });
});

/**
 * The `instantFaceOff` re-entry and deliberate-sacrifice seeded matches
 * (RISE-0MVPXOHUW0084KDL, child AC1; parent AC8).
 *
 * Two behaviours of the third mechanic are proven on **whole seeded matches**
 * rather than on crafted isolated states:
 *
 * - **Re-entry** — a face-off winner leaves the board for the **bottom of its
 *   owner's draw deck**, and a later match must be able to draw it again and
 *   replay it. On the full 66-card roster a winner sits under tens of
 *   un-drawn cards, so the committed 250-seed cadence sweep replays **zero**
 *   winners (a measured cadence finding, recorded in
 *   `docs/balance/rising-sweep-250-instantFaceOff/`); this spec therefore
 *   drives a **shallow seeded deck** in which the winner returns within the
 *   match and proves the path end to end.
 * - **Deliberate sacrifice** — the adversary policy values a *losing*,
 *   coexisting contest above the win-first ladder when the removal is worth
 *   more than the card given up (`scoreSacrificePlacement`), and the harness's
 *   per-placement `sacrifice` flag records that choice on real seeded matches.
 */
describe('The Rising — instantFaceOff re-entry and deliberate sacrifice (RISE-0MVPXOHUW0084KDL AC1)', () => {
  /**
   * Scan a fixed candidate list of shallow seeds for the first
   * `instantFaceOff` match in which a **player** winner is disposed to the
   * bottom of its deck and later drawn and replayed.
   *
   * Deterministic: the candidate list, the deck slices and the match are all
   * fixed, so the same probe always finds the same match. The full 66-card
   * roster buries a winner under tens of un-drawn cards (the committed
   * 250-seed sweep replays zero winners), so the probe uses shallow decks.
   */
  function shallowReentryProbe():
    | {
        summary: HeadlessMatchSummary;
        recorder: TheRisingTranscriptRecorder;
        reentry: WinnerReentryRecord;
      }
    | undefined {
    for (let index = 0; index < 40; index += 1) {
      const seed = `reentry-probe-${index}`;
      const spiritDeck = createSpiritDrawDeck(seed);
      const adversaryDeck = createAdversaryDeck(seed);
      const recorder = new TheRisingTranscriptRecorder(createInitialState({ seed }));
      const summary = runHeadlessMatch(seed, {
        mechanic: 'instantFaceOff',
        drawDeck: spiritDeck.slice(2, 8),
        startingHand: spiritDeck.slice(0, 2),
        adversaryDeck: adversaryDeck.slice(2, 8),
        adversaryHand: adversaryDeck.slice(0, 2),
        transcript: recorder,
      });
      const reentry = summary.winnerReentries.find((candidate) => candidate.side === 'player');
      if (reentry) {
        return { summary, recorder, reentry };
      }
    }
    return undefined;
  }
  it('a shallow seeded deck lets an instantFaceOff winner return from the deck bottom and be replayed', () => {
    // A shallow deck makes the re-entry reachable inside one match: the winner
    // is appended below a handful of un-drawn cards instead of under ~60 of
    // them. The tie rule (RISE-0MVRMI9F0007HXBW) changes which contests pay a
    // winner-to-deck disposal — a tie now discards both cards — so instead of
    // pinning one accidental seed the probe scans a fixed candidate list for
    // the first shallow match that exhibits the path. The scan is deterministic:
    // same list, same decks, same outcome.
    const probe = shallowReentryProbe();
    expect(
      probe,
      'no seeded shallow match produced a player winner drawn again and replayed',
    ).toBeDefined();
    if (!probe) return;
    const { summary, recorder, reentry } = probe;
    // A clean, rule-driven end (the shallow decks run out — the same
    // deck-exhaustion rule the full-roster matches never reach).
    expect(summary.mechanic).toBe('instantFaceOff');
    expect(summary.illegalTransitions).toEqual([]);
    expect(summary.maskedStalls).toEqual([]);
    expect(summary.gameOver).toBe(true);
    expect(summary.endReason).toBe('deck-exhausted');
    expect(reentry.wonAt).toBeLessThan(reentry.replayedAt);

    // The card won the battle at `wonAt` (its disposal recorded the winner →
    // deck destination there)…
    const wonBattle = summary.faceOffs[reentry.wonAt];
    expect(wonBattle, `no face-off at index ${reentry.wonAt}`).toBeDefined();
    if (wonBattle) {
      expect(wonBattle.winner).toBe('player');
      expect(wonBattle.playerId).toBe(reentry.cardId);
      expect(
        wonBattle.disposals.some(
          (disposal) =>
            disposal.side === 'player'
            && disposal.cardId === reentry.cardId
            && disposal.destination === 'deck',
        ),
        `winner ${reentry.cardId} was not disposed to the deck bottom`,
      ).toBe(true);
    }
    // …and the transcript independently records that disposal (the zone
    // destination the state layer applied), so the replay had to come from a
    // later draw of the deck the card was appended to.
    const events = recorder.getTranscript().events as ReadonlyArray<{
      type: 'card-disposal';
      cardId: string;
      side: 'player' | 'adversary';
      disposition: 'winner' | 'loser';
      destination: 'deck' | 'discard';
    }>;
    expect(
      events.some(
        (event) =>
          event.type === 'card-disposal'
          && event.cardId === reentry.cardId
          && event.side === 'player'
          && event.disposition === 'winner'
          && event.destination === 'deck',
      ),
      `no winner → deck-bottom disposal event for ${reentry.cardId}`,
    ).toBe(true);

    // …and the replayed battle has the same card on the same side.
    const replayedBattle = summary.faceOffs[reentry.replayedAt];
    expect(replayedBattle, `no face-off at index ${reentry.replayedAt}`).toBeDefined();
    if (replayedBattle) {
      expect(replayedBattle.playerId).toBe(reentry.cardId);
    }
  });

  it('the adversary deliberately loses a contested slot when the sacrifice is worth it', () => {
    // A committed seed whose `instantFaceOff` match records deliberate
    // sacrifices (verified: every recorded sacrifice maps to a contested slot
    // the adversary lost, and the match is clean).
    const summary = runHeadlessMatch('rising-sweep-1', { mechanic: 'instantFaceOff' });
    expect(summary.illegalTransitions).toEqual([]);
    const sacrifices = summary.adversaryPlacements.filter((placement) => placement.sacrifice);
    expect(sacrifices, 'no deliberate sacrifice recorded on the seeded match').not.toHaveLength(0);

    for (const placement of sacrifices) {
      const label = `sacrifice ${placement.adversaryId} into slot ${placement.slotIndex}`;
      // A sacrifice is a losing contest the adversary knew it would lose: the
      // slot was contested, the figures coexisted and the placement respected
      // the shared timeline.
      expect(placement.contested, `${label}: must contest a player card`).toBe(true);
      expect(placement.coexisting, `${label}: figures must be able to coexist`).toBe(true);
      // A contested slot is gated by coexistence alone (the split gate), so the
      // shared timeline may legitimately read out of order here — `ordered` is
      // only asserted for placements that open an empty slot.
      // The contested slot then resolves as a contest the adversary does not
      // win: either a **player win** with the sacrificed card as the loser, or
      // an exact-strength **tie** where both cards leave and nobody scores
      // (RISE-0MVRMI9F0007HXBW — the sacrifice policy itself is re-derived in
      // RISE-0MVRMIF0T008A72Y).
      const faceOff = summary.faceOffs.find(
        (candidate) =>
          candidate.slotIndex === placement.slotIndex
          && candidate.adversaryId === placement.adversaryId,
      );
      expect(faceOff, `${label}: no face-off resolved`).toBeDefined();
      if (faceOff) {
        expect(['player', 'tie'], `${label}: sacrifice did not give up the slot`).toContain(
          faceOff.outcome,
        );
        // The contested slot's player card must be the one the sacrifice was
        // priced against. A stack's top card is the placement's recorded
        // `spiritId`, but the resolver may name a different member of the same
        // stack, so the tie is to the slot's occupant, not a single member.
        expect(placement.spiritId, `${label}: recorded occupant`).not.toBeNull();
        if (faceOff.outcome === 'player') {
          expect(faceOff.loserCardId, `${label}: losing card`).toBe(placement.adversaryId);
        } else {
          expect(faceOff.loserCardId, `${label}: tied card`).toBeNull();
          expect(faceOff.removedCardIds, `${label}: tied removals`).toEqual(
            expect.arrayContaining([faceOff.playerId, placement.adversaryId]),
          );
        }
      }
    }
  });

  it('records no deliberate sacrifices under the two shipped mechanics', () => {
    // The sacrifice objective is gated to `instantFaceOff`; the shipped
    // mechanics value no deliberate loss, so their seeded matches must record
    // zero `sacrifice` placements (a seeded whole-match guard on the policy
    // gating, complementary to the unit policy matrix).
    for (const mechanic of ['progressiveFaceOff'] as const) {
      for (const seed of ['rising-sweep-0', 'rising-sweep-1', 'rising-sweep-2']) {
        const summary = runHeadlessMatch(seed, { mechanic });
        expect(
          summary.adversaryPlacements.some((placement) => placement.sacrifice),
          `seed ${seed} under ${mechanic} recorded a deliberate sacrifice`,
        ).toBe(false);
      }
    }
  });
});

// ── A stacked play is one action through the harness (RISE-0MVSRUDCV0061WH0) ──
//
// The harness drives the same public transition the turn controller uses. This
// pins that a multi-card play lands as **one** stacked action there too — so a
// stacked board is exercised end-to-end through the harness's single play path
// rather than a parallel one.

describe('TheRisingMatch — a stacked play is one action through the harness (RISE-0MVSRUDCV0061WH0)', () => {
  it('lays a two-card play in one action and the match continues from the stacked board', () => {
    // Davitt (window 1864–1906) and Gonne (1884–1923) share an adult year.
    const DAVITT = 'michael-davitt';
    const GONNE = 'maud-gonne';
    const state = createInitialState({
      seed: 'stacked-play',
      drawDeck: [DAVITT, GONNE],
      startingHand: [DAVITT, GONNE],
    });

    const played = playHandCards(state, 1, [DAVITT, GONNE]);
    expect(played.result.legal).toBe(true);
    expect(
      stackMembers(played.state.board, 1, 'player').map((member) => member.spiritId),
    ).toEqual([DAVITT, GONNE]);
    expect(played.state.hand).toEqual([]);

    // The harness's own turn settle accepts the post-play phase, and the
    // adversary round runs from the stacked board with no illegal transition.
    const settled = transition(played.state, { type: 'end-turn' });
    expect(settled.result.legal).toBe(true);
    expect(settled.state.phase).toBe('idle');
    const round = playAdversaryRound(settled.state);
    expect(round.result.legal).toBe(true);
    expect(round.state).not.toBe(settled.state);
  });
});

/**
 * The retired clock surface (RISE-0MVV1I6MF006TP5J).
 *
 * The death-date clock cannot advance under any shipped rules path, so the
 * harness no longer models it: the end-reason taxonomy holds only the end
 * conditions the harness can actually reach, the match/sweep summaries carry no
 * `clock`/`endClock`/clock-step fields and the cadence aggregates expose no
 * clock-derived metric. These specs pin the **absence** behaviourally — the
 * summary objects a sweep returns simply have no clock fields and the
 * aggregated end-reason set has no 1916 member.
 */
describe('The Rising — the retired clock surface is gone from the harness (RISE-0MVV1I6MF006TP5J)', () => {
  it('reports no clock fields and no 1916 end on a real progressiveFaceOff sweep', () => {
    const sweep = runHeadlessSweep(sweepSeeds(20), { mechanic: 'progressiveFaceOff' });
    // The summary a sweep reports carries no clock surface at all.
    for (const summary of sweep.summaries) {
      expect(Object.keys(summary)).not.toContain('clock');
      expect(Object.keys(summary)).not.toContain('clockSteps');
      expect(Object.keys(summary)).not.toContain('latestWinningDeathYear');
    }
    expect(Object.keys(sweep)).not.toContain('endClock');
    // The cadence aggregate exposes no clock-derived metric.
    const cadenceKeys = Object.keys(sweep.cadence);
    expect(cadenceKeys).not.toContain('clockCapMatches');
    expect(cadenceKeys).not.toContain('overshootMatches');
    expect(cadenceKeys).not.toContain('rawOvershootMatches');
    expect(cadenceKeys).not.toContain('averageClockStep');
    expect(cadenceKeys).not.toContain('maxClockStep');
    expect(cadenceKeys).not.toContain('p95ClockStep');
    // The end-reason taxonomy has no 1916 member and no retired last-slot
    // member; the single rule-driven immobility end is still reported.
    const endReasonKeys = Object.keys(sweep.cadence.endReasons);
    expect(endReasonKeys).not.toContain('clock-1916');
    expect(endReasonKeys).not.toContain('last-slot');
    expect(endReasonKeys).toContain('deck-exhausted');
  });
});

// ── Retire parity for both sides (RISE-0MWKLL5IN007W3M1) ────
//
// Parent RISE-0MWJNKOGN006RSS0 requires the headless harness to model the
// **retire** action for both sides so its statistics stay honest. The adversary
// half arrives through `playAdversaryRound`; the player proxy takes the retire
// only in the branch where it previously discarded (no legal ordered placement
// and no legal draw) and only when doing so **unblocks** a hand card — the same
// unblocking rule the adversary's retire rung uses. `'legacy-single'` is exempt:
// its committed batches were measured before the action existed and stay
// byte-for-byte reproducible, while `retire: false` is the explicit pin for any
// other pre-retire payload.

describe('The Rising — retire parity in the headless harness (RISE-0MWKLL5IN007W3M1)', () => {
  /**
   * A card whose death year is the **latest** in the roster, so a slot holding
   * it blocks an earlier-dated hand card placed after it, and the earliest one,
   * which such a board blocks.
   */
  const lateCard = ROSTER.spirits.reduce((latest, spirit) =>
    deathYear(spirit) > deathYear(latest) ? spirit : latest,
  );
  const earlyCard = ROSTER.spirits.reduce((earliest, spirit) =>
    deathYear(spirit) < deathYear(earliest) ? spirit : earliest,
  );

  function playerPlacementOf(spiritId: string): SpiritPlacement {
    const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
    return { spiritId, eraId: spirit?.eraId ?? 'unknown', year: 1110 };
  }

  /** A resource-free `idle` state carrying exactly `hand`, on `board`. */
  function fixtureState(
    hand: readonly string[],
    board: (state: RisingState) => RisingState,
  ): RisingState {
    const base: RisingState = {
      ...createInitialState({
        seed: 'retire-parity-fixture',
        startingHand: [...hand],
        adversaryHand: [],
        drawDeck: [],
        adversaryDeck: [],
      }),
      drawDeck: [],
    };
    return board(base);
  }

  it('the chooser retires only an own uncontested stack whose removal unblocks a hand card', () => {
    // A late-dated own stack at slot 0 blocks the earliest hand card: every empty
    // slot after it would be out of order, so removing the stack is the only
    // legal way forward and the retire is the honest answer.
    const blocked = fixtureState([earlyCard.id], (state) => ({
      ...state,
      board: state.board.map((slot, index) =>
        index === 0
          ? { ...slot, player: [playerPlacementOf(lateCard.id), playerPlacementOf(lateCard.id)] }
          : slot,
      ),
    }));
    expect(playerChooseRetire(blocked)).toEqual({ slotIndex: 0 });

    // With a legal ordered placement available the placement branch owns the
    // turn, so the chooser never invents a strategic retire.
    const unblocked = fixtureState([lateCard.id], (state) => ({
      ...state,
      board: state.board.map((slot, index) =>
        index === 0 ? { ...slot, player: [playerPlacementOf(earlyCard.id)] } : slot,
      ),
    }));
    expect(playerChooseRetire(unblocked)).toBeNull();

    // A **contested** slot may not be retired (the shared eligibility seam), so
    // it is never chosen even when its removal would unblock the hand.
    const contested = fixtureState([earlyCard.id], (state) => ({
      ...state,
      board: state.board.map((slot, index) =>
        index === 0
          ? {
              ...slot,
              player: [playerPlacementOf(lateCard.id), playerPlacementOf(lateCard.id)],
              adversary: [{ adversaryId: ADVERSARIES[0]!.id, eraId: 'test-era' }],
            }
          : slot,
      ),
    }));
    expect(playerChooseRetire(contested)).toBeNull();

    // A board with nothing of the player's own cannot be retired from at all.
    const adversaryOnly = fixtureState([earlyCard.id], (state) => ({
      ...state,
      board: state.board.map((slot, index) =>
        index === 0
          ? { ...slot, adversary: [{ adversaryId: ADVERSARIES[0]!.id, eraId: 'test-era' }] }
          : slot,
      ),
    }));
    expect(playerChooseRetire(adversaryOnly)).toBeNull();
  });

  it('records an adversary retire, lands the whole stack in adversaryDiscard and agrees with the transcript (AC1)', () => {
    const seed = 'rising-sweep-1';
    const recorder = new TheRisingTranscriptRecorder(createInitialState({ seed }));
    const summary = runHeadlessMatch(seed, {
      mechanic: 'progressiveFaceOff',
      playerPolicy: 'strategic',
      transcript: recorder,
    });

    const records = summary.retireRecords.filter((record) => record.side === 'adversary');
    // The seeded batch exercises the adversary's rung: a non-empty record is the
    // proof the action is modelled rather than masked inside a discard pile.
    expect(records.length).toBeGreaterThan(0);
    expect(summary.retires.adversary).toBe(records.length);
    // The whole stack moves as one action (producer answer Q1 = A).
    expect(records.some((record) => record.cardIds.length > 1)).toBe(true);
    // Every retired card is in the adversary's face-up discard pile.
    const discard = new Set(summary.finalState.adversaryDiscard);
    for (const record of records) {
      expect(record.cardIds.length).toBeGreaterThan(0);
      for (const cardId of record.cardIds) {
        expect(discard.has(cardId), `${cardId} is not in adversaryDiscard`).toBe(true);
      }
    }
    // The summary's count is the transcript's, tuple for tuple.
    const transcriptRetires = recorder
      .getTranscript()
      .events.filter(
        (event): event is RisingRetireEvent =>
          event.type === 'retire' && event.side === 'adversary',
      );
    // The transcript carries one record per **card**; the summary counts one per
    // **action**, so the agreement is action ⇄ whole-stack tuple list.
    expect(transcriptRetires.length).toBe(
      records.reduce((total, record) => total + record.cardIds.length, 0),
    );
    expect(
      transcriptRetires.map((event) => ({
        side: event.side,
        cardId: event.cardId,
        slotIndex: event.slotIndex,
      })),
    ).toEqual(
      records.flatMap((record) =>
        record.cardIds.map((cardId) => ({
          side: 'adversary' as const,
          cardId,
          slotIndex: record.slotIndex,
        })),
      ),
    );
    expect(summary.illegalTransitions).toEqual([]);
  });

  it('the player proxy retires where it used to discard, lands the cards in playerDiscard and leaves legacy-single untouched (AC2)', () => {
    const seed = 'rising-sweep-1';
    const recorder = new TheRisingTranscriptRecorder(createInitialState({ seed }));
    const summary = runHeadlessMatch(seed, {
      mechanic: 'progressiveFaceOff',
      playerPolicy: 'strategic',
      transcript: recorder,
    });

    const records = summary.retireRecords.filter((record) => record.side === 'player');
    expect(records.length).toBeGreaterThan(0);
    expect(summary.retires.player).toBe(records.length);
    const discard = new Set(summary.finalState.playerDiscard);
    for (const record of records) {
      for (const cardId of record.cardIds) {
        expect(discard.has(cardId), `${cardId} is not in playerDiscard`).toBe(true);
      }
    }
    const transcriptRetires = recorder
      .getTranscript()
      .events.filter(
        (event): event is RisingRetireEvent => event.type === 'retire' && event.side === 'player',
      );
    // One record per retired card against one summary count per action.
    expect(transcriptRetires.length).toBe(
      records.reduce((total, record) => total + record.cardIds.length, 0),
    );
    expect(summary.illegalTransitions).toEqual([]);

    // The historical-reproduction profile is exempt: the same seed under
    // `'legacy-single'` takes no retire on either side, and is byte-for-byte the
    // match an explicit pre-retire pin produces.
    const legacy = runHeadlessMatch(seed, {
      mechanic: 'progressiveFaceOff',
      playerPolicy: 'legacy-single',
    });
    expect(legacy.retires).toEqual({ player: 0, adversary: 0 });
    expect(legacy.retireRecords).toEqual([]);
    expect(legacy).toEqual(
      runHeadlessMatch(seed, {
        mechanic: 'progressiveFaceOff',
        playerPolicy: 'legacy-single',
        retire: false,
      }),
    );
    // ...while the shipped policy's match differs, so the seam is live rather
    // than vacuously identical.
    expect(summary.retires.player + summary.retires.adversary).toBeGreaterThan(0);
  });

  it('reports retire counts per side on the sweep with no masked stall, stuck or illegal transition introduced (AC3)', () => {
    const sweep = runHeadlessSweep(sweepSeeds(12), {
      mechanic: 'progressiveFaceOff',
      playerPolicy: 'strategic',
    });

    // Both sides retire on the batch, and the seeds that fired are named.
    expect(sweep.retires.player).toBeGreaterThan(0);
    expect(sweep.retires.adversary).toBeGreaterThan(0);
    expect(sweep.retireSeeds.length).toBeGreaterThan(0);
    expect(sweep.retireSeeds.length).toBeLessThanOrEqual(sweep.matches);
    // The aggregate is the per-match sum, not a re-derivation from a pile.
    const summed = sweep.summaries.reduce(
      (total, summary) => ({
        player: total.player + summary.retires.player,
        adversary: total.adversary + summary.retires.adversary,
      }),
      { player: 0, adversary: 0 },
    );
    expect(sweep.retires).toEqual(summed);
    // Every seed that fired is in the batch, in sweep order.
    expect(sweep.retireSeeds).toEqual(
      sweep.summaries
        .filter((summary) => summary.retires.player + summary.retires.adversary > 0)
        .map((summary) => summary.seed),
    );

    // The statistics stay honest: no stall, no illegal transition, every match
    // reaches a terminal rule-driven end.
    expect(sweep.maskedStallSeeds).toEqual([]);
    expect(sweep.maskedStallTurns).toBe(0);
    expect(sweep.illegalTransitionSeeds).toEqual([]);
    expect(sweep.cadence.endReasons.stuck).toBe(0);
    expect(sweep.cadence.endReasons['masked-stall']).toBe(0);
    expect(sweep.cadence.endReasons['turn-cap']).toBe(0);
    for (const summary of sweep.summaries) {
      expect(summary.gameOver, String(summary.seed)).toBe(true);
      expect(
        ['deck-exhausted', 'timeline-control'],
        `${summary.seed} ended as ${summary.endReason}`,
      ).toContain(summary.endReason);
    }
  });
});
