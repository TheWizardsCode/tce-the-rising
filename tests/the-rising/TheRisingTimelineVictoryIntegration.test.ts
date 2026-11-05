/**
 * 1916: The Rising — flag-off baseline pins and the end-to-end timeline-victory
 * match (RISE-0MW2AYX5Y001IZMX; parent RISE-0MW12YSRB007979Y AC1–AC2).
 *
 * Two jobs, both through the shared seeded-match harness
 * ({@link ./risingMatchHarness}), so a full match is played by the same public
 * primitives the interactive loop uses and no rule is re-derived here:
 *
 * 1. **The flag-off baseline pin (AC1).** A build with
 *    `VITE_RISING_TIMELINE_VICTORY=false` must play *today's* match. The
 *    recorded flags-off matches below — end trigger, turn count, victory
 *    points, every adversary placement **with the policy's own score**, and
 *    the whole transcript event sequence — are pinned literals
 *    (`TheRisingAttritionBaseline` is the precedent), so any later change that
 *    makes a flag-off build behave differently fails here. The harness's
 *    composed `matchOutcome` is the only addition: with the flag off it grades
 *    exactly as the victory-point rule always did
 *    (`decidedBy: 'victory-points'`) and the control fact is still reported,
 *    because that is a board observation and never a decision.
 * 2. **The end-to-end timeline-control match (AC2).** The same harness exposes
 *    the **composed** match outcome ({@link evaluateMatchOutcome}) as
 *    `matchOutcome`, so a real seeded match that ends with one side holding a
 *    character in all five slots reports `decidedBy: 'timeline-control'` when
 *    the flag is on and `'victory-points'` when it is off — the rule the game,
 *    the controller, the renderer and the transcript all read. The summary's
 *    `outcome` stays the victory-point standing the committed cadence and
 *    balance reports were measured with.
 *
 * The pinned matches are the seeded fixtures `rising-sweep-207` (the adversary
 * controls the whole timeline) and `rising-sweep-218` (the player does). Both
 * end on the established last-slot trigger, so they also pin decision Q2=B:
 * timeline control is graded at the match end, never as a new end trigger.
 *
 * The control-bearing seeds are deck-sensitive: the 67-card rebalance
 * (RISE-0MW2VG0CN0065SOT) moved them from `rising-sweep-9` / `rising-sweep-75`
 * to `rising-sweep-207` / `rising-sweep-218` (re-measured on the shipped deck
 * by the sweep's own harness).
 *
 * @module tests/the-rising/TheRisingTimelineVictoryIntegration.test
 */

import { afterEach, describe, expect, it } from 'vitest';
import {
  evaluateConfirmedMatchOutcome,
  evaluateTimelineControl,
} from '../../src/TheRisingRules';
import { createInitialState } from '../../src/TheRisingState';
import { TheRisingTranscriptRecorder } from '../../src/TheRisingTranscript';
import type { TheRisingTranscript } from '../../src/TheRisingTranscript';
import {
  resetTimelineVictoryOverride,
  setTimelineVictoryOverride,
} from '../../src/TheRisingTimelineVictory';
import { runHeadlessMatch, type HeadlessMatchSummary } from './risingMatchHarness';

afterEach(() => {
  resetTimelineVictoryOverride();
});

/**
 * The mechanic the pinned matches play, stated explicitly so the baseline
 * cannot move with an ambient `VITE_RISING_PROGRESSION_MECHANIC`.
 */
const PINNED_MECHANIC = 'progressiveFaceOff';

/** One played match plus the transcript the harness drove for it. */
interface PlayedMatch {
  /** The headless match summary the harness reported. */
  readonly summary: HeadlessMatchSummary;
  /** The transcript the harness recorded through the production recorder. */
  readonly transcript: TheRisingTranscript;
}

/**
 * Play one seeded match with the timeline-victory flag pinned.
 *
 * The flag is injected through the resolver's test override
 * ({@link setTimelineVictoryOverride}), exactly as the flag's own unit suite
 * does, so neither the build configuration nor `import.meta.env` is touched and
 * the case is reproducible on any machine.
 */
function playMatch(seed: string, timelineVictory: boolean): PlayedMatch {
  setTimelineVictoryOverride(timelineVictory);
  const transcript = new TheRisingTranscriptRecorder(createInitialState({ seed }));
  const summary = runHeadlessMatch(seed, {
    mechanic: PINNED_MECHANIC,
    transcript,
  });
  return { summary, transcript: transcript.getTranscript() };
}

/** The flag-off baseline of one seeded match — every pinned literal. */
interface FlagOffBaseline {
  /** The seeded fixture the harness plays. */
  readonly seed: string;
  /** The side that controls the whole timeline on the final board, if any. */
  readonly controllingSide: 'player' | 'adversary' | null;
  /** Why the match stopped. */
  readonly endReason: HeadlessMatchSummary['endReason'];
  /** Player turns taken. */
  readonly turns: number;
  /** The player's final victory points. */
  readonly playerVp: number;
  /** The adversary's final victory points. */
  readonly adversaryVp: number;
  /** How many contested slots resolved. */
  readonly faceOffs: number;
  /** How many cards left the board to a face-off. */
  readonly cardsRemoved: number;
  /**
   * Every adversary placement as `<slot>:<cardId>:<policyScore>`, in play
   * order — the placement **and** the score the policy ranked it by, so a
   * drifted coverage term (which must be inert with the flag off) fails here.
   */
  readonly placements: readonly string[];
  /** The transcript's event types, in order (the unchanged game-over surface). */
  readonly events: readonly string[];
  /** The transcript's result record (the pre-feature shape: no decision reason). */
  readonly results: Readonly<Record<string, unknown>>;
}

/**
 * The recorded flags-off matches.
 *
 * `rising-sweep-207`: the adversary covers all five slots and wins on the
 * established last-slot trigger; the victory-point rule gives it the same
 * winner, so only the decision reason distinguishes the two rules.
 *
 * `rising-sweep-218`: the player covers all five slots on the same trigger.
 */
const FLAG_OFF_BASELINE: readonly FlagOffBaseline[] = [
  {
    seed: 'rising-sweep-207',
    controllingSide: 'adversary',
    endReason: 'last-slot',
    turns: 39,
    playerVp: 0,
    adversaryVp: 24,
    faceOffs: 10,
    cardsRemoved: 13,
    placements: [
      '0:william-de-burgh:5',
      '4:john-beresford:3',
      '1:sir-william-petty:-2',
      '3:duke-of-wellington:-1',
      '1:sir-henry-docwra:-4',
      '2:william-king-dublin:-3',
      '0:robert-devereux-essex:1',
      '4:earl-carlisle-7th:1',
    ],
    events: [
      'immediate-face-off',
      'vp-awarded',
      'both-card-vp',
      'timeline-shift',
      'immediate-face-off',
      'immediate-face-off',
      'vp-awarded',
      'immediate-face-off',
      'vp-awarded',
      'immediate-face-off',
      'vp-awarded',
      'immediate-face-off',
      'vp-awarded',
      'immediate-face-off',
      'vp-awarded',
      'immediate-face-off',
      'vp-awarded',
      'both-card-vp',
      'timeline-shift',
      'immediate-face-off',
      'vp-awarded',
      'immediate-face-off',
      'vp-awarded',
      'game-end',
    ],
    results: {
      outcome: 'lost',
      turn: 39,
      spiritsPlaced: 0,
      playerVp: 0,
      adversaryVp: 24,
      adversariesPlayed: 5,
    },
  },
  {
    seed: 'rising-sweep-218',
    controllingSide: 'player',
    endReason: 'last-slot',
    turns: 60,
    playerVp: 11,
    adversaryVp: 10,
    faceOffs: 12,
    cardsRemoved: 17,
    placements: [
      '0:arthur-chichester:2',
      '0:william-iii:2',
      '4:william-wickham:3',
      '3:gerard-lake:-1',
      '0:hugh-boulter:-3',
      '4:earl-carlisle-7th:3',
      '3:charles-cornwallis:-1',
      '4:charles-trevelyan:3',
      '4:duke-of-wellington:3',
      '4:sir-john-moore:3',
      '4:thomas-judkin-fitzgerald:3',
    ],
    events: [
      'immediate-face-off',
      'vp-awarded',
      'both-card-vp',
      'timeline-shift',
      'immediate-face-off',
      'vp-awarded',
      'both-card-vp',
      'timeline-shift',
      'immediate-face-off',
      'vp-awarded',
      'immediate-face-off',
      'timeline-shift',
      'immediate-face-off',
      'vp-awarded',
      'immediate-face-off',
      'vp-awarded',
      'immediate-face-off',
      'vp-awarded',
      'immediate-face-off',
      'vp-awarded',
      'immediate-face-off',
      'vp-awarded',
      'immediate-face-off',
      'immediate-face-off',
      'vp-awarded',
      'immediate-face-off',
      'vp-awarded',
      'game-end',
    ],
    results: {
      outcome: 'won',
      turn: 60,
      spiritsPlaced: 5,
      playerVp: 11,
      adversaryVp: 10,
      adversariesPlayed: 0,
    },
  },
];

/** The `<slot>:<cardId>` of every adversary placement (identity, no scores). */
function placementIdentity(summary: HeadlessMatchSummary): readonly string[] {
  return summary.adversaryPlacements.map(
    (placement) => `${placement.slotIndex}:${placement.adversaryId}`,
  );
}

/** The `<slot>:<cardId>:<score>` of every adversary placement (the AC1 pin). */
function placementScores(summary: HeadlessMatchSummary): readonly string[] {
  return summary.adversaryPlacements.map(
    (placement) => `${placement.slotIndex}:${placement.adversaryId}:${placement.score}`,
  );
}

// ── AC1: the flag-off baseline ──────────────────────────────

describe('flag off: the build plays today’s match (RISE-0MW2AYX5Y001IZMX AC1)', () => {
  for (const baseline of FLAG_OFF_BASELINE) {
    it(`${baseline.seed} reproduces the recorded match — end trigger, turns and victory points`, () => {
      const { summary } = playMatch(baseline.seed, false);

      expect(summary.endReason).toBe(baseline.endReason);
      expect(summary.turns).toBe(baseline.turns);
      expect(summary.playerVp).toBe(baseline.playerVp);
      expect(summary.adversaryVp).toBe(baseline.adversaryVp);
      expect(summary.faceOffs).toHaveLength(baseline.faceOffs);
      expect(summary.cardsRemoved).toBe(baseline.cardsRemoved);
      expect(summary.maskedStalls).toEqual([]);
      expect(summary.illegalTransitions).toEqual([]);
    });

    it(`${baseline.seed} keeps every adversary placement score at its recorded value`, () => {
      const { summary } = playMatch(baseline.seed, false);

      // The score the policy ranked each play by, pinned number for number: the
      // coverage term is inert with the flag off, so this is byte-identical to
      // the pre-feature arithmetic.
      expect(placementScores(summary)).toEqual(baseline.placements);
    });

    it(`${baseline.seed} records the unchanged transcript — same events, no decision reason`, () => {
      const { summary, transcript } = playMatch(baseline.seed, false);

      expect(transcript.events.map((event) => event.type)).toEqual(baseline.events);
      expect(transcript.results).toMatchObject(baseline.results);
      // The pre-feature result shape: a decision reason exists only when the
      // timeline-control rule decided the match, which the flag off forbids.
      expect(transcript.results).not.toHaveProperty('decidedBy');
      expect(summary.matchOutcome.decidedBy).toBe('victory-points');
    });

    it(`${baseline.seed} grades a fully controlled board by the victory-point rule`, () => {
      const { summary } = playMatch(baseline.seed, false);
      const control = evaluateTimelineControl(summary.finalState);

      // The control **fact** is reported (it is a board observation) …
      expect(control.controllingSide).toBe(baseline.controllingSide);
      expect(summary.matchOutcome.controllingSide).toBe(baseline.controllingSide);
      // … but the **decision** is the unchanged victory-point rule (decision
      // D2 included: a level standing is a player win).
      expect(summary.matchOutcome.decidedBy).toBe('victory-points');
      expect(summary.matchOutcome).toMatchObject(
        evaluateConfirmedMatchOutcome(summary.playerVp, summary.adversaryVp),
      );
      // The summary's `outcome` stays the pure victory-point standing the
      // committed cadence and balance reports were measured with: no decision
      // reason, no timeline influence.
      expect(summary.outcome).toEqual(
        evaluateConfirmedMatchOutcome(summary.playerVp, summary.adversaryVp),
      );
    });
  }
});

// ── AC2: the end-to-end timeline-control match ──────────────

describe('a whole match ends on timeline control (RISE-0MW2AYX5Y001IZMX AC2)', () => {
  it('reports the adversary’s whole-timeline control as the deciding rule, flag on', () => {
    const { summary, transcript } = playMatch('rising-sweep-207', true);
    const control = evaluateTimelineControl(summary.finalState);

    // The match ends on the established last-slot trigger (Q2=B) …
    expect(summary.gameOver).toBe(true);
    expect(summary.endReason).toBe('last-slot');
    // … with the adversary holding a character in every slot …
    expect(control.controllingSide).toBe('adversary');
    expect(control.adversaryCoverage).toBe(5);
    // … and the harness reports the composed rule the game plays.
    expect(summary.matchOutcome.decidedBy).toBe('timeline-control');
    expect(summary.matchOutcome.winner).toBe('adversary');
    expect(summary.matchOutcome.controllingSide).toBe('adversary');
    // The transcript's game-end record agrees with the summary.
    expect(transcript.results).toMatchObject({
      outcome: 'lost',
      decidedBy: 'timeline-control',
    });
  });

  it('reports the player’s whole-timeline control as the deciding rule, flag on', () => {
    const { summary, transcript } = playMatch('rising-sweep-218', true);
    const control = evaluateTimelineControl(summary.finalState);

    expect(summary.gameOver).toBe(true);
    expect(summary.endReason).toBe('last-slot');
    expect(control.controllingSide).toBe('player');
    expect(control.playerCoverage).toBe(5);
    expect(summary.matchOutcome.decidedBy).toBe('timeline-control');
    expect(summary.matchOutcome.winner).toBe('player');
    expect(transcript.results).toMatchObject({
      outcome: 'won',
      decidedBy: 'timeline-control',
    });
  });

  it('grades the very same matches by the victory-point rule when the flag is off', () => {
    for (const seed of ['rising-sweep-207', 'rising-sweep-218']) {
      const on = playMatch(seed, true).summary;
      const off = playMatch(seed, false).summary;

      // The flag decides the **grade**, never the match: the same board, the
      // same end trigger, the same turns and the same victory points.
      expect(placementIdentity(off)).toEqual(placementIdentity(on));
      expect(off.endReason).toBe(on.endReason);
      expect(off.turns).toBe(on.turns);
      expect([off.playerVp, off.adversaryVp]).toEqual([on.playerVp, on.adversaryVp]);

      expect(on.matchOutcome.decidedBy).toBe('timeline-control');
      expect(off.matchOutcome.decidedBy).toBe('victory-points');
      // The board fact is reported under both settings; only the decision moves.
      expect(off.matchOutcome.controllingSide).toBe(on.matchOutcome.controllingSide);
      expect(off.matchOutcome.controllingSide).not.toBeNull();
    }
  });
});

