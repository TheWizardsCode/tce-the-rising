/**
 * 1916: The Rising — shipped `progressiveFaceOff` invariance pin
 * (RISE-0MWZC2AEN008QBTY, test-first slice of the `instantFaceOff` retirement
 * RISE-0MWZ7P7WC006JTFE, parent AC2).
 *
 * The retirement that follows this slice removes a **selectable value** and the
 * retune band that guarded it. It must not disturb the mechanic that keeps
 * shipping. This file is the lock: it pins the shipped mechanic's committed
 * evidence and its accepted-envelope reading, the 250-seed cadence band that
 * evidence derives from, and the four shared rule semantics a retirement edit
 * could reach indirectly — shared removal, the exact tie, the slot-0 shift and
 * the support sweep. A later retirement edit that moves any of them fails here
 * instead of silently altering the default build.
 *
 * ## Why this file reads evidence rather than re-driving the batch
 *
 * `TheRisingCadenceBands.test.ts` already re-drives `rising-sweep-0` …
 * `rising-sweep-249` on the recorded `legacy-single` provenance and asserts the
 * live sweep still reproduces the committed payload. Re-driving a second
 * 250-seed batch here would cost minutes and duplicate that guard, so this file
 * pins the committed payloads (the figures a retirement must leave byte-for-
 * byte) and the *live* rule semantics through the resolver. Together the two
 * files cover both halves: the recorded reading cannot drift, and the rules
 * that produced it cannot change underneath it.
 *
 * ## Scope
 *
 * Test-only: no production module is edited and every pin passes on the tree
 * the retirement starts from. No test is skipped or disabled.
 *
 * @module tests/the-rising/rising-progressive-face-off-invariance
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import {
  ACCEPTED_ENVELOPE,
  ACCEPTED_VP_SPREAD_CEILING,
  ACCEPTED_WIN_RATE_FLOOR,
  describeEnvelopeVerdict,
  evaluateEnvelope,
  type CadenceOutcomeFigures,
} from '../../src/TheRisingBalanceEnvelope';
import {
  DEFAULT_PROGRESSION_MECHANIC,
  PROGRESSION_MECHANICS,
  parseProgressionMechanic,
} from '../../src/TheRisingProgression';
import {
  resolveBoardFaceOffs,
  resolveImmediateFaceOffs,
  type SlotFaceOff,
} from '../../src/TheRisingRules';
import {
  DEFAULT_SLOT0_SHIFT,
  resetSlot0ShiftOverride,
  setSlot0ShiftOverride,
} from '../../src/TheRisingSlot0Shift';
import {
  DEFAULT_FACE_OFF_SUPPORT_SWEEP,
  FACE_OFF_SUPPORT_SWEEP_ENV_VAR,
  resetFaceOffSupportSweepOverride,
  setFaceOffSupportSweepOverride,
} from '../../src/TheRisingSupportSweep';
import {
  buildAttritionBoard,
  type AttritionMember,
  type AttritionStack,
} from './attritionFixtures';

// ── Committed evidence ───────────────────────────────────────

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const BALANCE_DIR = join(REPO_ROOT, 'docs', 'balance');

/** The committed strategic reading of the shipped mechanic (0.528 / 0.88). */
const STRATEGIC_PIN_DIR = 'rising-sweep-250-strategic-player';

/** The committed 250-seed batch the pinned cadence band derives from. */
const CADENCE_PIN_DIR = 'rising-sweep-250-progressiveFaceOff-cadence-pin';

interface CommittedOutcomes {
  readonly playerWins: number;
  readonly ties: number;
  readonly winRate: number;
  readonly averagePlayerVp: number;
  readonly averageAdversaryVp: number;
}

/** The subset of a committed cadence payload this pin reads. */
interface CommittedCadencePayload {
  readonly baseCommit: string;
  readonly mechanic: string;
  readonly seeds: number;
  readonly seedPrefix: string;
  readonly player: { readonly policy: string };
  readonly generation: {
    readonly command: string;
    readonly ruleset: {
      readonly progressionMechanic: string;
      readonly supportSweep: boolean;
      readonly timelineVictory: boolean;
    };
  };
  readonly cadence: {
    readonly matches: number;
    readonly mechanic: string;
    readonly deckExhaustedMatches: number;
    readonly endReasons: Readonly<Record<string, number>>;
  };
  readonly turns: { readonly average: number };
  readonly deadEnds: {
    readonly discards: { readonly player: number; readonly adversary: number };
    readonly illegalTransitionSeeds: readonly string[];
  };
  readonly outcomes: CommittedOutcomes;
}

function readPayload(directory: string): CommittedCadencePayload {
  return JSON.parse(
    readFileSync(join(BALANCE_DIR, directory, 'confirmed-clock-cadence.json'), 'utf8'),
  ) as CommittedCadencePayload;
}

/** The evaluator's input, read from a committed payload rather than restated. */
function outcomesOf(payload: CommittedCadencePayload): CadenceOutcomeFigures {
  return {
    winRate: payload.outcomes.winRate,
    averagePlayerVp: payload.outcomes.averagePlayerVp,
    averageAdversaryVp: payload.outcomes.averageAdversaryVp,
  };
}

// ── Selector pin ─────────────────────────────────────────────

describe('the shipped mechanic stays selectable and default (retirement isolation)', () => {
  it('keeps progressiveFaceOff in the selectable list and as the fallback default', () => {
    // The retirement removes a *different* value from the list. Whatever it
    // does, `progressiveFaceOff` must remain selectable and must remain the
    // value an unset or unparseable build configuration resolves to.
    expect(PROGRESSION_MECHANICS).toContain('progressiveFaceOff');
    expect(DEFAULT_PROGRESSION_MECHANIC).toBe('progressiveFaceOff');

    const configured = parseProgressionMechanic('progressiveFaceOff');
    expect(configured.mechanic).toBe('progressiveFaceOff');
    expect(configured.source).toBe('configured');
    expect(configured.diagnostic).toBeNull();
  });
});

// ── Envelope pin ─────────────────────────────────────────────

describe('the committed progressiveFaceOff reading stays inside the accepted envelope', () => {
  it('pins the accepted floor and VP-spread ceiling as fixed numbers', () => {
    // Producer ruling A: widening a constant here would be a re-baseline, not a
    // balance change. The retirement must not touch either figure.
    expect(ACCEPTED_WIN_RATE_FLOOR).toBe(0.38);
    expect(ACCEPTED_VP_SPREAD_CEILING).toBe(2.0);
    expect(ACCEPTED_ENVELOPE).toEqual({
      minWinRate: 0.38,
      maxWinRate: null,
      vpSpreadCeiling: 2.0,
    });
  });

  it('records the committed 250-seed reading of 0.528 win rate / 0.88 VP spread', () => {
    const payload = readPayload(STRATEGIC_PIN_DIR);
    expect(payload.mechanic).toBe('progressiveFaceOff');
    expect(payload.seeds).toBe(250);
    expect(payload.seedPrefix).toBe('rising-sweep');
    expect(payload.cadence.matches).toBe(250);
    expect(payload.cadence.mechanic).toBe('progressiveFaceOff');
    // The two figures every retirement slice must leave untouched. They track
    // the committed payload after the widened contested-gate re-measurement
    // (RISE-0MY7JYPLR007U5Y6; before the gate the reading was 0.564 / 1.37).
    expect(payload.outcomes.winRate).toBe(0.528);
    expect(payload.outcomes.averagePlayerVp).toBe(17.7);
    expect(payload.outcomes.averageAdversaryVp).toBe(16.82);

    const verdict = evaluateEnvelope(outcomesOf(payload), ACCEPTED_ENVELOPE);
    expect(verdict.vpSpread).toBeCloseTo(0.88, 10);
    expect(verdict.inEnvelope).toBe(true);
    expect(verdict.failures).toEqual([]);
    // The stable, quotable line a decision record or report may carry.
    expect(describeEnvelopeVerdict(verdict)).toBe(
      'in envelope (win rate 0.528; VP spread 0.88; win rate ≥ 0.38, spread ceiling 2)',
    );
  });

  it('keeps the guard teeth on the accepted envelope: one perturbed figure flips the verdict', () => {
    const committed = outcomesOf(readPayload(STRATEGIC_PIN_DIR));
    expect(evaluateEnvelope(committed, ACCEPTED_ENVELOPE).inEnvelope).toBe(true);

    const perturbations: ReadonlyArray<{
      readonly name: string;
      readonly change: Partial<CadenceOutcomeFigures>;
      readonly failure: string;
    }> = [
      {
        name: 'win rate below the floor',
        change: { winRate: 0.37 },
        failure: 'win-rate-below-floor',
      },
      {
        name: 'player VP raised past the spread ceiling',
        change: { averagePlayerVp: 18.9 },
        failure: 'vp-spread-above-ceiling',
      },
      {
        name: 'adversary VP lowered past the spread ceiling',
        change: { averageAdversaryVp: 15.65 },
        failure: 'vp-spread-above-ceiling',
      },
    ];

    for (const { name, change, failure } of perturbations) {
      const verdict = evaluateEnvelope({ ...committed, ...change }, ACCEPTED_ENVELOPE);
      expect(verdict.inEnvelope, name).toBe(false);
      expect(verdict.failures, name).toEqual([failure]);
    }
  });

  it('reads both accepted bounds as inclusive, so a boundary reading is not a breach', () => {
    // The floor is ≥ 0.38 and the ceiling is ≤ 2.0. A retirement edit that
    // turned either into a strict bound would move the shipped reading out.
    const atFloor = evaluateEnvelope(
      { winRate: 0.38, averagePlayerVp: 14.52, averageAdversaryVp: 14.52 },
      ACCEPTED_ENVELOPE,
    );
    expect(atFloor.inEnvelope).toBe(true);
    expect(atFloor.failures).toEqual([]);

    // A reading exactly on the 2.0 spread ceiling is inside the inclusive band.
    const atCeiling = evaluateEnvelope(
      { winRate: 0.524, averagePlayerVp: 18.48, averageAdversaryVp: 16.48 },
      ACCEPTED_ENVELOPE,
    );
    expect(atCeiling.vpSpread).toBeCloseTo(2.0, 10);
    expect(atCeiling.inEnvelope).toBe(true);
  });
});

// ── Cadence band pin ─────────────────────────────────────────

/**
 * The accepted 250-seed cadence band the committed evidence derives from.
 *
 * Mirrors the bounds in `TheRisingCadenceBands.test.ts` deliberately: the band
 * is part of the shipped mechanic's accepted state, so the retirement must
 * leave it in place. Keeping a second copy means a later edit that loosens the
 * band in one place — the documented failure mode of a regression guard —
 * cannot pass silently, and the committed measurement below has to satisfy
 * both copies.
 */
const ACCEPTED_CADENCE_BANDS = {
  minDeckExhaustedShare: 0.45,
  maxDeckExhaustedShare: 0.7,
  maxDiscardsPerSidePerMatch: 35,
  maxAverageTurns: 230,
  minWinRate: 0.44,
  maxWinRate: 0.64,
  maxAverageVpSpread: 1.8,
} as const;

describe('the committed 250-seed cadence reading and its pinned band are unchanged', () => {
  it('records the committed measurement on the recorded provenance', () => {
    const payload = readPayload(CADENCE_PIN_DIR);
    expect(payload.mechanic).toBe('progressiveFaceOff');
    expect(payload.seeds).toBe(250);
    expect(payload.seedPrefix).toBe('rising-sweep');
    expect(payload.player.policy).toBe('legacy-single');
    expect(payload.cadence.matches).toBe(250);
    expect(payload.cadence.mechanic).toBe('progressiveFaceOff');

    // The shipped ruleset the payload was measured under: support sweep and
    // timeline victory on, slot-0 shift off (the shipped default).
    expect(payload.generation.ruleset).toEqual({
      progressionMechanic: 'progressiveFaceOff',
      supportSweep: true,
      timelineVictory: true,
    });
    expect(payload.generation.command).toContain('--seeds 250');
    expect(payload.generation.command).toContain('--player-policy legacy-single');

    // The exact committed figures the band was derived from. The final-chance
    // re-measurement (RISE-0MX1TBYQ4005NWI3) regenerated this payload on a clean
    // base, and the post-moment re-measurement (RISE-0MX0J5XKM009W3CA) confirmed
    // every figure unchanged (the batch is figure-only); these pins track that
    // deliberate re-baseline.
    expect(payload.cadence.deckExhaustedMatches).toBe(142);
    expect(payload.cadence.endReasons).toEqual({
      'deck-exhausted': 142,
      'timeline-control': 108,
      'masked-stall': 0,
      stuck: 0,
      'turn-cap': 0,
    });
    expect(payload.turns.average).toBe(183.42);
    expect(payload.outcomes.winRate).toBe(0.472);
    expect(payload.outcomes.averagePlayerVp).toBe(12.1);
    expect(payload.outcomes.averageAdversaryVp).toBe(13.35);
    expect(payload.deadEnds.discards).toEqual({ player: 6047, adversary: 6569 });
    expect(payload.deadEnds.illegalTransitionSeeds).toEqual([]);
  });

  it('keeps the committed measurement inside every pinned band', () => {
    const payload = readPayload(CADENCE_PIN_DIR);
    const matches = payload.cadence.matches;

    const deckExhaustedShare = payload.cadence.deckExhaustedMatches / matches;
    expect(deckExhaustedShare).toBeGreaterThanOrEqual(
      ACCEPTED_CADENCE_BANDS.minDeckExhaustedShare,
    );
    expect(deckExhaustedShare).toBeLessThanOrEqual(
      ACCEPTED_CADENCE_BANDS.maxDeckExhaustedShare,
    );

    // The two rule-driven ends account for the whole batch, so the completed
    // wall remains the exact complement of the immobility end.
    expect(
      payload.cadence.deckExhaustedMatches + payload.cadence.endReasons['timeline-control'],
    ).toBe(matches);

    for (const side of ['player', 'adversary'] as const) {
      expect(payload.deadEnds.discards[side] / matches).toBeLessThanOrEqual(
        ACCEPTED_CADENCE_BANDS.maxDiscardsPerSidePerMatch,
      );
    }

    expect(payload.turns.average).toBeLessThanOrEqual(
      ACCEPTED_CADENCE_BANDS.maxAverageTurns,
    );

    expect(payload.outcomes.winRate).toBeGreaterThanOrEqual(
      ACCEPTED_CADENCE_BANDS.minWinRate,
    );
    expect(payload.outcomes.winRate).toBeLessThanOrEqual(
      ACCEPTED_CADENCE_BANDS.maxWinRate,
    );

    expect(
      Math.abs(payload.outcomes.averagePlayerVp - payload.outcomes.averageAdversaryVp),
    ).toBeLessThanOrEqual(ACCEPTED_CADENCE_BANDS.maxAverageVpSpread);
  });
});

// ── Shared rule semantics (live) ─────────────────────────────

/** The contested slot of every fixture below (a non-zero slot: no slot-0 shift). */
const CONTESTED_SLOT = 1;

/** One adult window shared by every fixture card, so every neighbour is eligible. */
const ADULT_YEARS = { birthYear: 1100, deathYear: 1200 } as const;

function member(cardId: string, strength: number): AttritionMember {
  return { cardId, strength, ...ADULT_YEARS };
}

function stack(
  side: AttritionStack['side'],
  slotIndex: number,
  members: readonly AttritionMember[],
): AttritionStack {
  return { side, slotIndex, members };
}

/** The shared resolver's record for one contested slot. */
function sharedFaceOff(
  stacks: readonly AttritionStack[],
  slotIndex = CONTESTED_SLOT,
): SlotFaceOff {
  const resolution = resolveBoardFaceOffs(buildAttritionBoard(stacks));
  const faceOff = resolution.faceOffs.find((entry) => entry.slotIndex === slotIndex);
  if (!faceOff) {
    throw new Error(`fixture must contest slot ${slotIndex} so the shared path resolves it`);
  }
  return faceOff;
}

/** The immediate path's per-slot step for the same contest. */
function immediateStep(stacks: readonly AttritionStack[], slotIndex = CONTESTED_SLOT) {
  const resolution = resolveImmediateFaceOffs(buildAttritionBoard(stacks), {
    side: 'player',
    slotIndex,
  });
  const step = resolution.steps.find((entry) => entry.slotIndex === slotIndex);
  if (!step) {
    throw new Error(`fixture must produce an immediate step for slot ${slotIndex}`);
  }
  return { step, resolution };
}

afterEach(() => {
  // Never leak a ruleset override into another suite.
  resetSlot0ShiftOverride();
  resetFaceOffSupportSweepOverride();
});

describe('shared support arithmetic stays full-strength (no shared removal change)', () => {
  it('totals a 3 + 1 + 1 side at 5, not the retired capped 4', () => {
    const faceOff = sharedFaceOff([
      stack('player', 0, [member('p-sup-a', 1)]),
      stack('player', CONTESTED_SLOT, [member('p-champ', 3)]),
      stack('player', CONTESTED_SLOT + 1, [member('p-sup-b', 1)]),
      stack('adversary', CONTESTED_SLOT, [member('a-champ', 2)]),
    ]);

    expect(faceOff.playerBaseStrength).toBe(3);
    expect(faceOff.playerSupport.helperIds).toEqual(['p-sup-a', 'p-sup-b']);
    expect(faceOff.playerSupport.totalStrength).toBe(2);
    expect(faceOff.playerSupport.bonus).toBe(2);
    expect(faceOff.playerTotal).toBe(5);
    expect(faceOff.adversaryTotal).toBe(2);
    expect(faceOff.outcome).toBe('player');
  });
});

describe('shared removal stays a symmetric damage exchange (no shared-removal change)', () => {
  it('removes both sides\u2019 participating cards whether they win or lose', () => {
    // Player: champion 3 + supporter 2 = 5. Adversary: champion 5 + supporter 1
    // = 6. The adversary wins the total yet its champion is removed by the
    // player's 5 damage, and the player's whole force leaves too — the retired
    // model kept the winning champion standing and paid only the loser.
    setFaceOffSupportSweepOverride(true);
    const stacks = [
      stack('player', 0, [member('p-sup', 2)]),
      stack('player', CONTESTED_SLOT, [member('p-champ', 3)]),
      stack('adversary', CONTESTED_SLOT, [member('a-champ', 5)]),
      stack('adversary', CONTESTED_SLOT + 1, [member('a-sup', 1)]),
    ];
    const faceOff = sharedFaceOff(stacks);
    const { step } = immediateStep(stacks);

    // Each side deals its own participating strength and absorbs the other's.
    expect(faceOff.exchange.player.dealt).toBe(5);
    expect(faceOff.exchange.adversary.dealt).toBe(6);

    expect(faceOff.outcome).toBe('adversary');
    // The winner's own champion is a mutual wipe (Q8), so neither side scores.
    expect(faceOff.playerVp).toBe(0);
    expect(faceOff.adversaryVp).toBe(0);

    // The shared resolver and the immediate path name the same removals.
    expect([...faceOff.removedCardIds].sort()).toEqual([...step.removedCardIds].sort());
    for (const removed of ['p-champ', 'p-sup', 'a-champ']) {
      expect(faceOff.removedCardIds, `${removed} removed once`).toContain(removed);
    }
  });
});

describe('an exact tie stays a mutual destruction (no tie-semantics change)', () => {
  it('removes both contested stacks and scores nothing on either path', () => {
    const stacks = [
      stack('player', CONTESTED_SLOT, [member('p-champ', 3)]),
      stack('adversary', CONTESTED_SLOT, [member('a-champ', 3)]),
    ];
    const faceOff = sharedFaceOff(stacks);
    const { step } = immediateStep(stacks);

    for (const record of [faceOff, step]) {
      expect(record.tie).toBe(true);
      expect(record.outcome).toBe('tie');
      expect(record.winner).toBeNull();
      expect(record.playerVp).toBe(0);
      expect(record.adversaryVp).toBe(0);
      expect([...record.removedCardIds].sort()).toEqual(['a-champ', 'p-champ']);
    }
    // No damage is dealt on a tie, so the supporters cannot have left via it.
    expect(faceOff.exchange.player.dealt).toBe(0);
    expect(faceOff.exchange.adversary.dealt).toBe(0);
  });
});

describe('slot 0 keeps its flag-gated shift (no slot-0-shift change)', () => {
  it('ships the shift flag off, so slot 0 resolves like any other slot', () => {
    expect(DEFAULT_SLOT0_SHIFT).toBe(false);

    const board = buildAttritionBoard([
      stack('player', 0, [member('p0', 3)]),
      stack('player', 1, [member('p1', 2)]),
      stack('adversary', 0, [member('a0', 1)]),
      stack('adversary', 2, [member('a2', 2)]),
    ]);
    const resolution = resolveImmediateFaceOffs(board, { side: 'player', slotIndex: 0 });
    const step = resolution.steps[0]!;

    expect(step.winner).toBe('player');
    expect(step.shifted).toBe(false);
    expect(step.bothCardVp).toBe(false);
    expect(step.ownStrengthVp).toBe(0);
    // The award is the removed opposing strength; the winner keeps slot 0.
    expect(step.playerVp).toBe(1);
    expect([...step.removedCardIds].sort()).toEqual(['a0']);
    expect(resolution.cascadeSteps).toBe(1);
    expect(
      resolution.board.cards.map((card) => `${card.cardId}@${card.slotIndex}`).sort(),
    ).toEqual(['a2@2', 'p0@0', 'p1@1']);
  });

  it('still clears both slot-0 stacks and compacts the row when the flag is on', () => {
    // Player: champion stack 1 + 1 plus supporter 2 = 4. Adversary: champion 3.
    // The player wins on total, but the adversary's 3 damage destroys both
    // player champion members, so the exchange is a mutual wipe: both stacks
    // leave, nothing is awarded, and the surviving supporter compacts to slot 0.
    setSlot0ShiftOverride(true);
    const board = buildAttritionBoard([
      stack('player', 0, [member('p-champ-a', 1), member('p-champ-b', 1)]),
      stack('player', 1, [member('p-sup', 2)]),
      stack('adversary', 0, [member('a-champ', 3)]),
    ]);
    const resolution = resolveImmediateFaceOffs(board, { side: 'player', slotIndex: 0 });
    const step = resolution.steps[0]!;

    expect(step.winner).toBe('player');
    expect(step.shifted).toBe(true);
    // The retired own-stack both-card award never returns with the flag.
    expect(step.bothCardVp).toBe(false);
    expect(step.ownStrengthVp).toBe(0);
    expect(step.playerVp).toBe(0);
    expect([...step.removedCardIds].sort()).toEqual([
      'a-champ',
      'p-champ-a',
      'p-champ-b',
    ]);
    expect(
      resolution.board.cards.map((card) => `${card.cardId}@${card.slotIndex}`),
    ).toEqual(['p-sup@0']);
  });
});

describe('the support sweep stays the shipped default scope (no support-sweep change)', () => {
  it('ships the sweep on under its documented build variable', () => {
    expect(FACE_OFF_SUPPORT_SWEEP_ENV_VAR).toBe('VITE_RISING_FACE_OFF_SUPPORT_SWEEP');
    expect(DEFAULT_FACE_OFF_SUPPORT_SWEEP).toBe(true);
  });

  it('sweeps both sides\u2019 contributing supporters on a tie when it is on', () => {
    setFaceOffSupportSweepOverride(true);
    const stacks = [
      stack('player', 0, [member('p-sup', 1)]),
      stack('player', CONTESTED_SLOT, [member('p-champ', 2)]),
      stack('adversary', CONTESTED_SLOT, [member('a-champ', 2)]),
      stack('adversary', CONTESTED_SLOT + 1, [member('a-sup', 1)]),
    ];
    const faceOff = sharedFaceOff(stacks);
    const { step } = immediateStep(stacks);

    // A tie deals no damage, so the sweep is the only thing that can remove
    // the supporters — each exactly once on both paths.
    expect(faceOff.exchange.player.dealt).toBe(0);
    expect(faceOff.exchange.adversary.dealt).toBe(0);
    for (const record of [faceOff, step]) {
      expect(record.outcome).toBe('tie');
      expect(record.removedCardIds.filter((id) => id === 'p-sup')).toHaveLength(1);
      expect(record.removedCardIds.filter((id) => id === 'a-sup')).toHaveLength(1);
    }
  });

  it('leaves the supporters standing on a tie when the sweep is off', () => {
    setFaceOffSupportSweepOverride(false);
    const stacks = [
      stack('player', 0, [member('p-sup', 1)]),
      stack('player', CONTESTED_SLOT, [member('p-champ', 2)]),
      stack('adversary', CONTESTED_SLOT, [member('a-champ', 2)]),
      stack('adversary', CONTESTED_SLOT + 1, [member('a-sup', 1)]),
    ];
    const faceOff = sharedFaceOff(stacks);

    // The legacy removal scope: a tie removes only the contested stacks.
    expect(faceOff.outcome).toBe('tie');
    expect(faceOff.removedCardIds).not.toContain('p-sup');
    expect(faceOff.removedCardIds).not.toContain('a-sup');
  });
});
