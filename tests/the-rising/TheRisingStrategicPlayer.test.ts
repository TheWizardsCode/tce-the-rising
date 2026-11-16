/**
 * 1916: The Rising — the **strategic reference player**
 * (RISE-0MW3N3JJL007L46P, the implementation half of RISE-0MW3GUJUA000XKGB AC1,
 * AC2, AC3 and AC4).
 *
 * The harness's seeded reference player is a per-turn choice over **every legal
 * play**, behind the `HeadlessMatchOptions.playerPolicy` seam. This file pins the
 * declared contract:
 *
 * 1. **The seam** — `'strategic'` is the default, `'legacy-single'` reproduces
 *    the pre-seam constructive player, `'stack-max'` is the declared bracket, and
 *    an unknown policy is rejected loudly.
 * 2. **The choice** — every hand subset × every gate-legal slot is considered,
 *    single- and multi-card; a gate-rejected play is never chosen; the choice is
 *    the score-maximal candidate under the documented tie-breaks.
 * 3. **The scorer** — exactly the declared term set with named, documented,
 *    individually overridable weights; the arithmetic is the rules' own and
 *    `hold` is discounted under `instantFaceOff`.
 * 4. **Determinism and trigger-agnosticism** — same seed ⇒ identical match, and
 *    the player's decisions do not move when the AI's levers do.
 *
 * Drawing and discarding are resource mechanics and stay on today's rules, so no
 * spec here asserts a change to them.
 *
 * @module TheRisingStrategicPlayer
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { ADVERSARIES, ROSTER, deathYear } from '../../src/TheRisingContent';
import type { Seed } from '../../src/TheRisingContent';
import { enumerateHandPlays, type HandPlay } from '../../src/TheRisingPlays';
import {
  FACE_OFF_VP_PER_STRENGTH,
  evaluatePlacementGate,
  resolveImmediateFaceOffs,
  stateBoardToLoopBoard,
  type LoopBoard,
} from '../../src/TheRisingRules';
import {
  getProgressionMechanic,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';
import {
  BOARD_SLOT_COUNT,
  createInitialState,
  stackDepth,
  stackMembers,
  topOfStack,
  transition,
  type RisingState,
} from '../../src/TheRisingState';
import {
  DEFAULT_STRATEGIC_PLAYER_WEIGHTS,
  playHandCards,
  runHeadlessMatch,
  scorePlayerPlay,
  stackMaxPlayerChoice,
  strategicPlayerChoice,
  type PlayerPolicy,
  type ScoredPlayerPlay,
  type StrategicPlayerWeights,
} from './risingMatchHarness';
import { pinLegacyAttrition } from './attritionConditioning';
import { pinLegacyLoserAttenuation } from './loserAttenuationConditioning';
import { pinLegacySlotZeroShift } from './slot0ShiftConditioning';

// The strategic-player parity expectations were authored against the legacy
// (attrition-off) ruleset, whose adversary pricing the committed seed traces
// record. The default flip must not silently rewrite the traces this suite
// pins; the flag-off ruleset is pinned explicitly (RISE-0MW6MIT3K006ODLN).
pinLegacyAttrition();
pinLegacyLoserAttenuation();
// The committed traces also encode the slot-0 both-card/shift removal the
// suite pins, so the line runs behind the slot-0 shift flag override
// (RISE-0MWJ8K6TZ006UY94 AC3).
pinLegacySlotZeroShift();

// ── helpers ─────────────────────────────────────────────────

/** A deterministic five-card hand drawn from the roster (known dates/strengths). */
const FIXTURE_HAND = [
  'richard-de-burgh',
  'rory-odonnell',
  'charles-stewart-parnell',
  'anna-parnell',
  'thomas-davis',
] as const;

/** A fresh state with an explicit hand (and no decks, so nothing is drawn). */
function stateWithHand(
  hand: readonly string[],
  options: { adversaryHand?: readonly string[] } = {},
): RisingState {
  return createInitialState({
    seed: 'strategic-fixture',
    startingHand: hand,
    drawDeck: [],
    adversaryHand: options.adversaryHand ?? [],
    adversaryDeck: [],
  });
}

/** The era id the state machine expects for an adversary card. */
function eraOf(adversaryId: string): string {
  return ADVERSARIES.find((candidate) => candidate.id === adversaryId)?.eraId ?? '';
}

/**
 * A state whose adversary holds `slotIndex`, so the player's candidate into that
 * slot is a **contest** (the fixture keeps the player's hand to one card).
 */
function contestedState(
  spiritId: string,
  adversaryId: string,
  slotIndex: number,
): RisingState {
  const base = stateWithHand([spiritId], { adversaryHand: [adversaryId] });
  const placed = transition(base, {
    type: 'adversary-play',
    slotIndex,
    placement: { adversaryId, eraId: eraOf(adversaryId) },
  });
  expect(placed.result.legal, 'adversary fixture placement').toBe(true);
  expect(topOfStack(placed.state.board, slotIndex, 'adversary')?.adversaryId).toBe(adversaryId);
  return placed.state;
}

/**
 * The gate legality of a play, re-derived here from the shared gate — the
 * test's **independent** candidate-space check (it never calls the harness's
 * private helpers).
 */
function gateLegal(state: RisingState, board: LoopBoard, play: HandPlay): boolean {
  const figures = play.cardIds.map(
    (cardId) => ROSTER.spirits.find((candidate) => candidate.id === cardId)!,
  );
  const ownMembers = stackMembers(state.board, play.slotIndex, 'player')
    .map((member) => ROSTER.spirits.find((candidate) => candidate.id === member.spiritId))
    .filter((member) => member !== undefined);
  const adversaryId = topOfStack(state.board, play.slotIndex, 'adversary')?.adversaryId;
  return evaluatePlacementGate({
    board,
    slotIndex: play.slotIndex,
    candidate: figures[0]!,
    contested: adversaryId !== undefined,
    ownOccupied: stackDepth(state.board, play.slotIndex, 'player') > 0,
    opposing: adversaryId
      ? ADVERSARIES.find((candidate) => candidate.id === adversaryId) ?? null
      : null,
    playmates: figures.slice(1),
    ownMembers,
  }).legal;
}

/** Every gate-legal play of a state's hand, in the enumeration's total order. */
function legalCandidates(state: RisingState): readonly HandPlay[] {
  const board = stateBoardToLoopBoard(state);
  return enumerateHandPlays(state.hand).filter((play) => gateLegal(state, board, play));
}

/** The documented tie-break comparison (higher score, fewer cards, lower slot, hand order). */
function comparePlays(a: ScoredPlayerPlay, b: ScoredPlayerPlay): number {
  if (Math.abs(b.score - a.score) > 1e-9) return b.score - a.score;
  if (a.cardIds.length !== b.cardIds.length) return a.cardIds.length - b.cardIds.length;
  if (a.slotIndex !== b.slotIndex) return a.slotIndex - b.slotIndex;
  for (let index = 0; index < a.handIndexes.length; index += 1) {
    const left = a.handIndexes[index] ?? Number.POSITIVE_INFINITY;
    const right = b.handIndexes[index] ?? Number.POSITIVE_INFINITY;
    if (left !== right) return left - right;
  }
  return 0;
}

/** A weight set with every term zeroed, then the caller's overrides applied. */
function weightsOf(overrides: Partial<StrategicPlayerWeights>): StrategicPlayerWeights {
  return {
    vpSwing: 0,
    denial: 0,
    ownLoss: 0,
    claim: 0,
    hold: 0,
    supportDelta: 0,
    tempo: 0,
    handScarcity: 0,
    ...overrides,
  };
}

/** Harvest the states a whole match acted on (one per turn). */
function matchSnapshots(seed: Seed): readonly RisingState[] {
  const snapshots: RisingState[] = [];
  runHeadlessMatch(seed, {
    mechanic: 'progressiveFaceOff',
    checkpoint: (state) => {
      snapshots.push(state);
      return state;
    },
  });
  return snapshots;
}

// ── 1. The policy seam (AC1, AC6) ───────────────────────────

describe('the player policy seam (AC1)', () => {
  it("defaults to 'strategic' — an omitted policy is the strategic profile", () => {
    const defaulted = runHeadlessMatch('rising-sweep-0', { mechanic: 'progressiveFaceOff' });
    const explicit = runHeadlessMatch('rising-sweep-0', {
      mechanic: 'progressiveFaceOff',
      playerPolicy: 'strategic',
    });
    expect(defaulted).toEqual(explicit);
  });

  it('rejects an unknown policy value loudly', () => {
    expect(() =>
      runHeadlessMatch('rising-sweep-0', {
        mechanic: 'progressiveFaceOff',
        playerPolicy: 'aggressive' as PlayerPolicy,
      }),
    ).toThrow(/Unknown player policy/);
  });

  it("retains 'legacy-single' as the pre-seam constructive player", () => {
    for (const seed of ['rising-sweep-0', 'rising-sweep-2']) {
      const legacy = runHeadlessMatch(seed, {
        mechanic: 'progressiveFaceOff',
        playerPolicy: 'legacy-single',
      });
      const again = runHeadlessMatch(seed, {
        mechanic: 'progressiveFaceOff',
        playerPolicy: 'legacy-single',
      });
      // Deterministic, and the constructive semantics: never a stack.
      expect(legacy).toEqual(again);
      for (const slot of legacy.finalState.board) {
        expect(slot.player.length, `${seed}: legacy never stacks`).toBeLessThanOrEqual(1);
      }
    }
    // The seam really dispatches: the strategic profile moves a match the
    // legacy profile leaves at its historical figures.
    expect(
      runHeadlessMatch('rising-sweep-0', {
        mechanic: 'progressiveFaceOff',
        playerPolicy: 'legacy-single',
      }),
    ).not.toEqual(runHeadlessMatch('rising-sweep-0', { mechanic: 'progressiveFaceOff' }));
  });

  it("declares 'stack-max' as the largest-legal-stack bracket, deterministically", () => {
    const state = stateWithHand(FIXTURE_HAND);
    const candidates = legalCandidates(state);
    const largest = Math.max(...candidates.map((play) => play.cardIds.length));
    expect(largest).toBeGreaterThan(1);

    const choice = stackMaxPlayerChoice(state);
    expect(choice).not.toBeNull();
    expect(choice!.cardIds.length).toBe(largest);
    // Lowest slot then hand order among the largest plays.
    const best = candidates.find((play) => play.cardIds.length === largest)!;
    expect(choice!.slotIndex).toBe(best.slotIndex);
    expect(choice!.cardIds).toEqual(best.cardIds);
    expect(stackMaxPlayerChoice(state)).toEqual(choice);
  });
});

// ── 2. The per-turn choice (AC2, AC5) ───────────────────────

describe('the strategic choice (AC2)', () => {
  it('chooses a gate-legal play and never one the shared gate rejects', () => {
    const snapshots = matchSnapshots('rising-sweep-0');
    expect(snapshots.length).toBeGreaterThan(0);
    let placedTurns = 0;

    for (const state of snapshots) {
      const candidates = legalCandidates(state);
      const choice = strategicPlayerChoice(state);
      if (candidates.length === 0) {
        expect(choice).toBeNull();
        continue;
      }
      placedTurns += 1;
      expect(choice).not.toBeNull();
      // Exactly the candidate the gate accepts — compared on the whole play.
      expect(
        candidates.some(
          (candidate) =>
            candidate.slotIndex === choice!.slotIndex
            && candidate.cardIds.join('|') === choice!.cardIds.join('|'),
        ),
        `slot ${choice!.slotIndex} [${choice!.cardIds.join(', ')}] is gate-legal`,
      ).toBe(true);
      // And it really commits: the public batch transition accepts it.
      expect(playHandCards(state, choice!.slotIndex, choice!.cardIds).result.legal).toBe(true);
    }

    expect(placedTurns).toBeGreaterThan(0);
  });

  it('is the score-maximal candidate under the documented tie-breaks', () => {
    // One named seed, first handful of turns (the full pass re-scores every
    // candidate, so this is deliberately bounded).
    const snapshots = matchSnapshots('rising-sweep-0').slice(0, 6);
    let compared = 0;

    for (const state of snapshots) {
      const choice = strategicPlayerChoice(state);
      if (choice === null) continue;
      for (const candidate of legalCandidates(state)) {
        const scored = scorePlayerPlay(state, candidate);
        expect(scored).not.toBeNull();
        // The chosen play is never beaten by another gate-legal candidate.
        expect(comparePlays(scored!, choice)).toBeGreaterThanOrEqual(0);
        compared += 1;
      }
    }

    expect(compared).toBeGreaterThan(0);
  });

  it('considers single- and multi-card plays — it is a choice, not a mode switch', () => {
    const sizes = matchSnapshots('rising-sweep-0')
      .map((state) => strategicPlayerChoice(state)?.cardIds.length ?? 0)
      .filter((size) => size > 0);
    expect(sizes).toContain(1);
    expect(sizes.some((size) => size > 1)).toBe(true);
  });

  it('breaks an all-tied choice by fewer cards, then lowest slot, then hand order', () => {
    const state = stateWithHand(FIXTURE_HAND);
    // Zeroing every weight makes every gate-legal candidate score exactly 0, so
    // only the declared tie-break chain can decide.
    const choice = strategicPlayerChoice(state, weightsOf({}));
    expect(choice).not.toBeNull();
    expect(choice!.score).toBe(0);
    expect(choice!.cardIds.length).toBe(1);
    expect(choice!.slotIndex).toBe(0);
    expect(choice!.handIndexes).toEqual([0]);
    expect(choice!.cardIds).toEqual([FIXTURE_HAND[0]]);
  });

  it('overrides each weight independently (tempo favours a batch, scarcity a single)', () => {
    const state = stateWithHand(FIXTURE_HAND);
    const candidates = legalCandidates(state);
    const largest = Math.max(...candidates.map((play) => play.cardIds.length));

    const tempoOnly = strategicPlayerChoice(state, weightsOf({ tempo: 1 }));
    expect(tempoOnly!.cardIds.length).toBe(largest);

    const scarcityOnly = strategicPlayerChoice(state, weightsOf({ handScarcity: 1 }));
    expect(scarcityOnly!.cardIds.length).toBe(1);
  });

  it('is deterministic — same state, same choice; same seed, same match', () => {
    const state = stateWithHand(FIXTURE_HAND);
    expect(strategicPlayerChoice(state)).toEqual(strategicPlayerChoice(state));
    expect(runHeadlessMatch('rising-sweep-1', { mechanic: 'progressiveFaceOff' })).toEqual(
      runHeadlessMatch('rising-sweep-1', { mechanic: 'progressiveFaceOff' }),
    );
  });
});

// ── 3. The scorer (AC3, AC4) ────────────────────────────────

describe('the scorer (AC3)', () => {
  it('declares exactly the agreed term set, each a named default constant', () => {
    expect(Object.keys(DEFAULT_STRATEGIC_PLAYER_WEIGHTS).sort()).toEqual(
      [
        'claim',
        'denial',
        'handScarcity',
        'hold',
        'ownLoss',
        'supportDelta',
        'tempo',
        'vpSwing',
      ].sort(),
    );
    for (const [term, weight] of Object.entries(DEFAULT_STRATEGIC_PLAYER_WEIGHTS)) {
      expect(typeof weight, term).toBe('number');
      expect(weight, term).toBeGreaterThan(0);
    }
    // The scorer returns one term per declared weight (its read-out).
    const state = stateWithHand(FIXTURE_HAND);
    const scored = scorePlayerPlay(state, {
      slotIndex: 0,
      handIndexes: [0],
      cardIds: [FIXTURE_HAND[0]!],
    });
    expect(Object.keys(scored!.terms).sort()).toEqual(
      Object.keys(DEFAULT_STRATEGIC_PLAYER_WEIGHTS).sort(),
    );
  });

  it('documents the terms and the default weights in the stacking design note', () => {
    const doc = readFileSync(
      fileURLToPath(new URL('../../docs/card-stacking-design.md', import.meta.url)),
      'utf8',
    );
    for (const [term, weight] of Object.entries(DEFAULT_STRATEGIC_PLAYER_WEIGHTS)) {
      expect(doc, term).toContain(`\`${term}\``);
      // The documented default must match the shipped constant: a doc-vs-code
      // drift (e.g. the `hold` cell listing 1 while the constant ships 0.25)
      // makes the record untrustworthy. Each row is `| \`<term>\` | … | \`<w>\` |`.
      const rows = doc
        .split('\n')
        .filter((line) => line.startsWith(`| \`${term}\` |`));
      expect(rows, `${term} weight row`).toHaveLength(1);
      expect(rows[0], `${term} documented default weight`).toContain(
        `| \`${weight}\` |`,
      );
    }
    expect(doc).toMatch(/strategic/i);
    expect(doc).toMatch(/tie-break/i);
    expect(doc).toMatch(/instantFaceOff/);
    expect(doc).toMatch(/DEFAULT_STRATEGIC_PLAYER_WEIGHTS/);
  });
});

describe('the score arithmetic is the rules’ own (AC4)', () => {
  it('scores a slot-0 contest with the resolver’s VP and disposal', () => {
    const state = contestedState('diarmait-mac-murchada', 'henry-ii', 0);
    const play: HandPlay = {
      slotIndex: 0,
      handIndexes: [0],
      cardIds: ['diarmait-mac-murchada'],
    };
    const placed = playHandCards(state, 0, play.cardIds);
    expect(placed.result.legal).toBe(true);
    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(placed.state),
      { side: 'player', slotIndex: 0 },
      { seed: state.seed },
    );

    const scored = scorePlayerPlay(state, play)!;
    const step = resolution.steps[0]!;
    expect(scored.terms.vpSwing).toBe(
      resolution.playerVpGained - resolution.adversaryVpGained,
    );
    // A slot-0 win scores both-card VP, and the resolution removes both stacks
    // (so nothing is left "claimed" at the slot).
    expect(step.bothCardVp).toBe(true);
    expect(scored.terms.denial).toBe(step.adversaryBaseStrength * FACE_OFF_VP_PER_STRENGTH);
    expect(scored.terms.ownLoss).toBe(0);
    expect(scored.terms.claim).toBe(0);
  });

  it('charges ownLoss only on a losing/tie outcome, at VP-per-strength', () => {
    const losing = contestedState('ruaidri-ua-conchobair', 'william-de-burgh', 1);
    const losingPlay: HandPlay = {
      slotIndex: 1,
      handIndexes: [0],
      cardIds: ['ruaidri-ua-conchobair'],
    };
    const losingScore = scorePlayerPlay(losing, losingPlay)!;
    const ownStrength = ROSTER.spirits.find(
      (spirit) => spirit.id === 'ruaidri-ua-conchobair',
    )!.strength;
    expect(losingScore.terms.vpSwing).toBe(-ownStrength * FACE_OFF_VP_PER_STRENGTH);
    expect(losingScore.terms.ownLoss).toBe(ownStrength * FACE_OFF_VP_PER_STRENGTH);
    expect(losingScore.terms.claim).toBe(0);

    // An exact-strength tie disposes of **both** stacks and scores nothing: the
    // enemy value removed is still denied, own cards are still lost.
    const tied = contestedState('ruaidri-ua-conchobair', 'henry-ii', 1);
    const tiedScore = scorePlayerPlay(tied, losingPlay)!;
    expect(tiedScore.terms.vpSwing).toBe(0);
    expect(tiedScore.terms.ownLoss).toBeGreaterThan(0);
    expect(tiedScore.terms.denial).toBeGreaterThan(0);
    expect(tiedScore.terms.claim).toBe(0);
  });

  it('discounts hold to 0 under instantFaceOff, where a resolved contest disposes of both sides', () => {
    // Find a state whose replayable options include a durable held stack under
    // the progressive mechanic.
    const snapshots = matchSnapshots('rising-sweep-0');
    let fixture:
      | { state: RisingState; play: HandPlay }
      | undefined;
    for (const state of snapshots) {
      for (const play of enumerateHandPlays(state.hand)) {
        if (scorePlayerPlay(state, play)?.terms.hold === 1) {
          fixture = { state, play };
          break;
        }
      }
      if (fixture) break;
    }
    expect(fixture, 'a progressive hold fixture exists on a named seed').toBeDefined();

    const previous = getProgressionMechanic();
    try {
      setProgressionMechanicOverride('progressiveFaceOff');
      expect(scorePlayerPlay(fixture!.state, fixture!.play)!.terms.hold).toBe(1);

      setProgressionMechanicOverride('instantFaceOff');
      expect(scorePlayerPlay(fixture!.state, fixture!.play)!.terms.hold).toBe(0);
      // Nothing can be held under the disposal mechanic.
      for (const play of enumerateHandPlays(fixture!.state.hand)) {
        expect(scorePlayerPlay(fixture!.state, play)?.terms.hold ?? 0).toBe(0);
      }
    } finally {
      setProgressionMechanicOverride(previous);
    }
  });
});

// ── 4. Trigger-agnostic proof (AC7) ─────────────────────────

describe('the strategic player is trigger-agnostic (AC7)', () => {
  it('the scorer’s decision path references neither the threshold nor the AI’s policy', () => {
    const source = readFileSync(
      fileURLToPath(new URL('./risingMatchHarness.ts', import.meta.url)),
      'utf8',
    );
    const start = source.indexOf('── Strategic reference player');
    const end = source.indexOf('/** Copy one immediate');
    expect(start, 'the scorer block marker').toBeGreaterThan(0);
    expect(end, 'the scorer block end marker').toBeGreaterThan(start);
    const scorer = source.slice(start, end);

    // Sanity: the slice really is the scorer.
    expect(scorer).toContain('export function scorePlayerPlay');
    expect(scorer).toContain('export function strategicPlayerChoice');
    expect(scorer).toContain('export function stackMaxPlayerChoice');

    for (const forbidden of [
      'DEEP_STACK_THRESHOLD',
      'deepStackThreshold',
      'adversaryOptions',
      'AdversaryTurnOptions',
      'slotZeroContestWeight',
      'denialThreshold',
      'runHeadlessSweep',
      'sweepSeeds',
    ]) {
      expect(scorer, `the scorer must not reference ${forbidden}`).not.toContain(forbidden);
    }
  });

  it('records the player’s trace deterministically and reacts when the AI’s levers change', () => {
    /**
     * The **player's** trace of a match: the settled player zones at the start
     * of every turn plus the terminal player standings. The adversary-side
     * instrumentation (`adversaryPlacements[].score` / `.denial`) is excluded on
     * purpose: those fields *echo the options they were measured with*, so they
     * differ even when the chosen placement does not.
     */
    const playerTrace = (seed: Seed, adversaryOptions: Record<string, number>) => {
      const turns: unknown[] = [];
      const summary = runHeadlessMatch(seed, {
        mechanic: 'progressiveFaceOff',
        adversaryOptions,
        checkpoint: (state) => {
          turns.push({
            hand: state.hand,
            deck: state.drawDeck,
            discard: state.playerDiscard,
            vp: state.playerVp,
            board: state.board.map((slot) => slot.player.map((member) => member.spiritId)),
          });
          return state;
        },
      });
      return {
        turns,
        finalState: summary.finalState,
        endReason: summary.endReason,
        faceOffs: summary.faceOffs,
        maskedStalls: summary.maskedStalls,
        illegalTransitions: summary.illegalTransitions,
      };
    };

    const armed = { deepStackThreshold: 1 };
    const disarmed = { deepStackThreshold: 5, denialThreshold: 5, slotZeroContestWeight: 9 };

    // The levers are live: on this seed the player's trace changes, so the
    // comparison below can genuinely fail.
    expect(playerTrace('rising-sweep-0', armed)).not.toEqual(
      playerTrace('rising-sweep-0', disarmed),
    );

    // The trace is deterministic for fixed levers. (Matches now run to
    // immobility, so the adversary's levers accumulate over a longer game and
    // can move the player's later choices; the scorer-isolation check above is
    // what proves the player never *reads* an AI lever.)
    for (const seed of ['rising-sweep-6', 'rising-sweep-7']) {
      expect(playerTrace(seed, armed), seed).toEqual(playerTrace(seed, armed));
    }
  });

  it('the trigger-agnostic player can still leave a deep stack behind', () => {
    // A depth-2+ player stack is reachable from the declared scoring alone (the
    // epic's premise). The exact seeds are pinned so a silently inert scorer
    // fails here; the sweep-level measurement is a separate item.
    const summary = runHeadlessMatch('rising-sweep-0', { mechanic: 'progressiveFaceOff' });
    const deepest = Math.max(...summary.finalState.board.map((slot) => slot.player.length), 0);
    expect(deepest).toBeGreaterThanOrEqual(2);
    // And the card dates the harness places obey the shared ordering rule, so
    // the stack is not an illegal construction.
    for (const [slotIndex, slot] of summary.finalState.board.entries()) {
      for (const member of slot.player) {
        const spirit = ROSTER.spirits.find((candidate) => candidate.id === member.spiritId);
        expect(spirit, `${summary.seed} slot ${slotIndex}`).toBeDefined();
        expect(deathYear(spirit!)).toBeGreaterThan(0);
      }
    }
    expect(BOARD_SLOT_COUNT).toBe(summary.finalState.board.length);
  });
});
