/**
 * 1916: The Rising — the transcript records one play, and face-offs carry the
 * stacks (RISE-0MVSRUG2000570ON, parent AC4).
 *
 * The card-stacking epic makes a **play** a set of same-slot cards and gives a
 * face-off each side's **stack**. These tests pin the transcript half of that
 * contract:
 *
 *   - a placement is **one** event per play, never one per card, carrying
 *     every member, the slot, the resulting stack depth and the stack's summed
 *     base strength (AC1/AC3);
 *   - a single-card play has the **same event shape** as a multi-card play (a
 *     one-member list), so downstream analysis needs one schema (AC3);
 *   - a rejected attempt names the attempted play but records no resulting
 *     depth or total, because no stack was formed;
 *   - a `face-off` and an `immediate-face-off` entry expose each side's stack
 *     membership and summed base strength **read from the resolution record**,
 *     never re-derived from the board (AC2);
 *   - a transcript written before stacking still reads unchanged: the new
 *     fields are optional and simply absent.
 *
 * @module tests/the-rising/TheRisingTranscript.test
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TranscriptStore } from '@core-engine/transcript';
import {
  createInitialState,
  type RisingState,
} from '../../src/TheRisingState';
import {
  resetTimelineVictoryOverride,
  setTimelineVictoryOverride,
} from '../../src/TheRisingTimelineVictory';
import { ADVERSARIES, ROSTER } from '../../src/TheRisingContent';
import {
  foldImmediateResolution,
  resolveImmediateFaceOffs,
  stateBoardToLoopBoard,
} from '../../src/TheRisingRules';
import {
  TheRisingTranscriptRecorder,
  type RisingAttritionEvent,
  type RisingAttritionWipeEvent,
  type RisingFaceOffEvent,
  type RisingImmediateFaceOffEvent,
  type RisingPlacementAttemptedEvent,
} from '../../src/TheRisingTranscript';
import { pinLegacyAttrition } from './attritionConditioning';
import { pinLegacyLoserAttenuation } from './loserAttenuationConditioning';

// The legacy (pre-attrition-default) ruleset is pinned per spec; the explicit
// attrition transcript specs pass `attrition: true`, which wins over this
// default.
pinLegacyAttrition();
pinLegacyLoserAttenuation();

/** Ruaidrí Ua Conchobair — strength 3, dies 1198. */
const STRONG_SPIRIT = 'ruaidri-ua-conchobair';
/** Diarmait Mac Murchada — strength 2, dies 1171. */
const WEAK_SPIRIT = 'diarmait-mac-murchada';
/** Aoife Mac Murrough — strength 1, dies 1188 (contemporary with Diarmait). */
const LATE_SPIRIT = 'aoife-mac-murrough';
/** A strong adversary that coexists with Diarmait and Aoife. */
const COEXISTING_ADVERSARY = 'henry-ii';
const PLAYER_ERA = 'norman-lordship';

/** An idle state whose board carries one stacked, contested slot. */
function contestedState(
  playerIds: readonly string[],
  adversaryIds: readonly string[],
  slotIndex = 0,
): RisingState {
  const base = createInitialState({
    seed: 'transcript-one-play',
    drawDeck: [],
    startingHand: [],
    adversaryDeck: [],
    adversaryHand: [],
  });
  return {
    ...base,
    phase: 'idle',
    board: base.board.map((slot, index) =>
      index === slotIndex
        ? {
            player: playerIds.map((spiritId) => ({
              spiritId,
              eraId: PLAYER_ERA,
              year: 1110,
            })),
            adversary: adversaryIds.map((adversaryId) => ({
              adversaryId,
              eraId: PLAYER_ERA,
            })),
          }
        : slot,
    ),
  };
}

/** The placement events a recorder holds, in order. */
function placements(recorder: TheRisingTranscriptRecorder): RisingPlacementAttemptedEvent[] {
  return recorder
    .getTranscript()
    .events.filter(
      (event): event is RisingPlacementAttemptedEvent => event.type === 'placement-attempted',
    );
}

describe('transcript records one play (AC1/AC3)', () => {
  it('records a multi-card play as one placement event listing every card, the slot, depth and total', () => {
    const recorder = new TheRisingTranscriptRecorder(contestedState([], []));

    recorder.recordPlacementAttempted(2, STRONG_SPIRIT, 1, true, undefined, {
      side: 'player',
      cards: [STRONG_SPIRIT, WEAK_SPIRIT],
      stackDepth: 2,
      stackTotal: 5,
    });

    const events = placements(recorder);
    // One event for the whole play — never one per card.
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({
      type: 'placement-attempted',
      turn: 2,
      spiritId: STRONG_SPIRIT,
      slotIndex: 1,
      legal: true,
      side: 'player',
      cards: [STRONG_SPIRIT, WEAK_SPIRIT],
      stackDepth: 2,
      stackTotal: 5,
    });
  });

  it('gives a single-card play the same event shape as a multi-card play (a one-member list)', () => {
    const recorder = new TheRisingTranscriptRecorder(contestedState([], []));

    recorder.recordPlacementAttempted(0, WEAK_SPIRIT, 3, true, undefined, {
      side: 'player',
      cards: [WEAK_SPIRIT],
      stackDepth: 1,
      stackTotal: 2,
    });
    recorder.recordPlacementAttempted(1, STRONG_SPIRIT, 3, true, undefined, {
      side: 'player',
      cards: [STRONG_SPIRIT, WEAK_SPIRIT],
      stackDepth: 2,
      stackTotal: 5,
    });

    const [single, multi] = placements(recorder);
    expect(single.cards).toEqual([WEAK_SPIRIT]);
    expect(single.stackDepth).toBe(1);
    expect(single.stackTotal).toBe(2);
    // Same schema: the only difference is the member-list length and the
    // resulting depth/total, so one downstream reader handles both.
    expect(Object.keys(single).sort()).toEqual(Object.keys(multi!).sort());
    expect(multi!.cards).toEqual([STRONG_SPIRIT, WEAK_SPIRIT]);
    expect(multi!.stackDepth).toBe(2);
    expect(multi!.stackTotal).toBe(5);
  });

  it('records a rejected attempt (the attempted cards) without a resulting depth or total', () => {
    const recorder = new TheRisingTranscriptRecorder(contestedState([], []));

    recorder.recordPlacementAttempted(0, WEAK_SPIRIT, 0, false, 'slot is already occupied', {
      side: 'player',
      cards: [WEAK_SPIRIT, LATE_SPIRIT],
    });

    const [attempt] = placements(recorder);
    expect(attempt).toMatchObject({
      legal: false,
      reason: 'slot is already occupied',
      cards: [WEAK_SPIRIT, LATE_SPIRIT],
    });
    // No stack resulted, so the resulting-stack fields are absent.
    expect(attempt).not.toHaveProperty('stackDepth');
    expect(attempt).not.toHaveProperty('stackTotal');
  });
});

describe('face-off entries expose the stacks (AC2)', () => {
  it('copies the per-side membership and summed base strength from the resolution record', () => {
    const before = contestedState([WEAK_SPIRIT, LATE_SPIRIT], [COEXISTING_ADVERSARY]);
    const resolution = resolveImmediateFaceOffs(stateBoardToLoopBoard(before), {
      side: 'player',
      slotIndex: 0,
    });
    const folded = foldImmediateResolution(before, resolution, 'player-play');
    expect(folded.rejected).toBeNull();
    const record = folded.state.lastFaceOff;
    // The record exists and carries the stacks; the transcript must mirror it.
    expect(record?.spiritMembers?.map((member) => member.cardId)).toEqual([
      WEAK_SPIRIT,
      LATE_SPIRIT,
    ]);

    const recorder = new TheRisingTranscriptRecorder(before);
    recorder.recordFaceOff(folded.state.turn, record!);

    const [event] = recorder
      .getTranscript()
      .events.filter((entry): entry is RisingFaceOffEvent => entry.type === 'face-off');
    expect(event.spiritMembers).toEqual(record!.spiritMembers);
    expect(event.adversaryMembers).toEqual(record!.adversaryMembers);
    expect(event.spiritBaseStrength).toBe(record!.spiritBaseStrength);
    expect(event.adversaryBaseStrength).toBe(record!.adversaryBaseStrength);
    // The summed base strengths are the stacks', not a single card's.
    expect(event.spiritBaseStrength).toBe(3);
    expect(event.spiritMembers).toHaveLength(2);
  });

  it('copies the stacks onto an immediate-face-off cascade entry from the resolution step', () => {
    const before = contestedState([WEAK_SPIRIT, LATE_SPIRIT], [COEXISTING_ADVERSARY]);
    const resolution = resolveImmediateFaceOffs(stateBoardToLoopBoard(before), {
      side: 'player',
      slotIndex: 0,
    });
    const step = resolution.steps[0]!;

    const recorder = new TheRisingTranscriptRecorder(before);
    recorder.recordImmediateResolution(before.turn, resolution, {
      direction: 'player-play',
      startingPlayerVp: 0,
      startingAdversaryVp: 0,
    });

    const [event] = recorder
      .getTranscript()
      .events.filter(
        (entry): entry is RisingImmediateFaceOffEvent => entry.type === 'immediate-face-off',
      );
    expect(event.spiritMembers).toEqual(step.playerMembers);
    expect(event.adversaryMembers).toEqual(step.adversaryMembers);
    expect(event.spiritBaseStrength).toBe(step.playerBaseStrength);
    expect(event.adversaryBaseStrength).toBe(step.adversaryBaseStrength);
    expect(event.spiritBaseStrength).toBe(3);
  });

  it('keeps a pre-stacking face-off entry readable: the stack fields are simply absent', () => {
    const recorder = new TheRisingTranscriptRecorder(contestedState([], []));
    recorder.recordFaceOff(0, {
      slotIndex: 0,
      spiritId: WEAK_SPIRIT,
      adversaryId: COEXISTING_ADVERSARY,
      spiritStrength: 2,
      playerTotal: 2,
      adversaryTotal: 3,
      playerWon: false,
      loserRemoved: 'player',
      playerVp: 0,
      adversaryVp: 2,
      direction: 'player-play',
    });

    const [event] = recorder
      .getTranscript()
      .events.filter((entry): entry is RisingFaceOffEvent => entry.type === 'face-off');
    expect(event).toMatchObject({ type: 'face-off', spiritStrength: 2, playerTotal: 2 });
    expect(event).not.toHaveProperty('spiritMembers');
    expect(event).not.toHaveProperty('spiritBaseStrength');
  });
});

// ── A drawn duel names no winner (RISE-0MVRMID1B0098HAY) ─────

describe('face-off entries express a drawn duel (RISE-0MVRMID1B0098HAY)', () => {
  it('records a tie with no winner or loser and both VP figures at zero', () => {
    // Henry II (3) against Ruaidrí (3): an exact-strength tie, resolved by the
    // real rules path so the record's outcome is the rules layer's own.
    const before = contestedState([STRONG_SPIRIT], [COEXISTING_ADVERSARY]);
    const resolution = resolveImmediateFaceOffs(stateBoardToLoopBoard(before), {
      side: 'player',
      slotIndex: 0,
    });
    expect(resolution.steps[0]?.outcome).toBe('tie');
    const folded = foldImmediateResolution(before, resolution, 'player-play');
    expect(folded.rejected).toBeNull();

    const recorder = new TheRisingTranscriptRecorder(before);
    recorder.recordFaceOff(folded.state.turn, folded.state.lastFaceOff!);

    const [event] = recorder
      .getTranscript()
      .events.filter((entry): entry is RisingFaceOffEvent => entry.type === 'face-off');
    expect(event).toMatchObject({
      type: 'face-off',
      outcome: 'tie',
      winner: null,
      loser: null,
      loserRemoved: null,
      playerWon: false,
      playerVp: 0,
      adversaryVp: 0,
    });
  });

  it('re-derives the outcome from the legacy two-state fields (a null loser means a tie)', () => {
    const recorder = new TheRisingTranscriptRecorder(contestedState([], []));
    recorder.recordFaceOff(0, {
      slotIndex: 0,
      spiritId: STRONG_SPIRIT,
      adversaryId: COEXISTING_ADVERSARY,
      spiritStrength: 3,
      playerTotal: 3,
      adversaryTotal: 3,
      playerWon: false,
      loserRemoved: null,
      playerVp: 0,
      adversaryVp: 0,
      direction: 'player-play',
    });

    const [event] = recorder
      .getTranscript()
      .events.filter((entry): entry is RisingFaceOffEvent => entry.type === 'face-off');
    expect(event).toMatchObject({
      outcome: 'tie',
      winner: null,
      loser: null,
      playerWon: false,
      loserRemoved: null,
    });
  });
});

// ── Attrition aftermath (RISE-0MVXY8JUX004RBAK) ─────────────
//
// Parent RISE-0MVWWBT8Y009FMZ6's attrition ruleset costs a won face-off: the
// victor's stack absorbs the losing stack's summed base strength, weakest member
// first, and a member reduced to zero leaves play. The transcript must be able
// to say who paid, how much, and which members absorbed or left — and must
// distinguish an attrition **wipe** (the victor destroyed too) from an ordinary
// damaged win, because the slot itself reads exactly like an exact-strength tie.

describe('transcript records the attrition aftermath (RISE-0MVXY8JUX004RBAK)', () => {
  /** Strongbow — spirit, strength 3, dies 1176 (contemporary with `strongbow`). */
  const DAMAGED_SPIRIT = 'richard-de-clare-strongbow';
  /** Hugh de Lacy — spirit, strength 2, dies 1194 (the wipe's champion). */
  const WIPE_SPIRIT = 'hugh-de-lacy';
  /** John de Courcy — spirit, strength 3, dies 1219 (the wipe's support helper). */
  const HELPER_SPIRIT = 'john-de-courcy';
  /** Strongbow — adversary, strength 2, dies 1176. */
  const DAMAGE_ADVERSARY = 'strongbow';
  /** King John — adversary, strength 3, dies 1216. */
  const WIPE_ADVERSARY = 'king-john';
  const ERA = 'norman-lordship';

  /** An idle state with empty piles, so the board is exactly the fixture. */
  function idleState(): RisingState {
    return {
      ...createInitialState({
        startingHand: [],
        adversaryHand: [],
        drawDeck: [],
        adversaryDeck: [],
      }),
      phase: 'idle',
    };
  }

  /** Place a player card on the board (test fixture only). */
  function withPlayer(state: RisingState, slot: number, spiritId: string, year: number): RisingState {
    return {
      ...state,
      board: state.board.map((entry, index) =>
        index === slot ? { ...entry, player: [{ spiritId, eraId: ERA, year }] } : entry,
      ),
    };
  }

  /** Place an adversary card on the board (test fixture only). */
  function withAdversary(state: RisingState, slot: number, adversaryId: string): RisingState {
    return {
      ...state,
      board: state.board.map((entry, index) =>
        index === slot ? { ...entry, adversary: [{ adversaryId, eraId: ERA }] } : entry,
      ),
    };
  }

  /**
   * A contested slot 2 the player wins 3–2, so the victor pays 2 and survives at
   * 1 — the ordinary "damaged win" shape.
   */
  function damagedWinState(): RisingState {
    const state = withPlayer(idleState(), 2, DAMAGED_SPIRIT, 1116);
    return withAdversary(state, 2, DAMAGE_ADVERSARY);
  }

  /**
   * A slot-0 contest the player wins only through support: Hugh de Lacy (2) +2
   * from John de Courcy next door beats King John (3), and the damage of 3 is at
   * least the winner's whole strength, so the victor is wiped out.
   */
  function wipeState(): RisingState {
    let state = idleState();
    state = withPlayer(state, 1, HELPER_SPIRIT, 1168);
    state = withAdversary(state, 0, WIPE_ADVERSARY);
    return withPlayer(state, 0, WIPE_SPIRIT, 1194);
  }

  /** Resolve a slot's contest under the attrition ruleset (optionally seeded). */
  function resolveWithAttrition(
    state: RisingState,
    placement: { readonly side: 'player' | 'adversary'; readonly slotIndex: number },
    options: { readonly attrition?: boolean; readonly seed?: number } = {},
  ) {
    return resolveImmediateFaceOffs(stateBoardToLoopBoard(state), placement, {
      mechanic: 'progressiveFaceOff',
      attrition: options.attrition ?? true,
      ...(options.seed === undefined ? {} : { seed: options.seed }),
    });
  }

  /** Record a resolution's cascade and return the transcript's events. */
  function recordCascade(state: RisingState, resolution: ReturnType<typeof resolveWithAttrition>) {
    const recorder = new TheRisingTranscriptRecorder(state);
    recorder.recordImmediateResolution(state.turn, resolution, {
      direction: 'player-play',
      startingPlayerVp: 0,
      startingAdversaryVp: 0,
    });
    return recorder.getTranscript().events;
  }

  it('records a won contest’s damage: who paid, how much and which member absorbed it', () => {
    const state = damagedWinState();
    const resolution = resolveWithAttrition(state, { side: 'player', slotIndex: 2 });
    expect(resolution.steps).toHaveLength(1);

    const events = recordCascade(state, resolution);
    const [attrition] = events.filter(
      (event): event is RisingAttritionEvent => event.type === 'attrition',
    );

    expect(attrition).toEqual({
      type: 'attrition',
      turn: state.turn,
      slotIndex: 2,
      cascadeStep: 0,
      side: 'player',
      damage: 2,
      absorbed: [
        {
          cardId: DAMAGED_SPIRIT,
          side: 'player',
          stackIndex: 0,
          strengthBefore: 3,
          strengthAfter: 1,
          removed: false,
        },
      ],
      // No member left play: the victor survived at a reduced strength.
      removedCardIds: [],
    });
    // A surviving damage report is never a wipe.
    expect(events.some((event) => event.type === 'attrition-wipe')).toBe(false);
  });

  it('records an attrition wipe as its own distinguishable entry', () => {
    const state = wipeState();
    const resolution = resolveWithAttrition(state, { side: 'adversary', slotIndex: 0 });
    expect(resolution.steps[0]?.attrition?.wiped).toBe(true);

    const events = recordCascade(state, resolution);
    const [wipe] = events.filter(
      (event): event is RisingAttritionWipeEvent => event.type === 'attrition-wipe',
    );

    expect(wipe).toEqual({
      type: 'attrition-wipe',
      turn: state.turn,
      slotIndex: 0,
      cascadeStep: 0,
      side: 'player',
      damage: 3,
      absorbed: [
        {
          cardId: WIPE_SPIRIT,
          side: 'player',
          stackIndex: 0,
          strengthBefore: 2,
          strengthAfter: 0,
          removed: true,
        },
      ],
      removedCardIds: [WIPE_SPIRIT],
      wiped: true,
    });
    // The wipe is recorded instead of — never as well as — an ordinary report,
    // so the two entries can never be confused.
    expect(events.some((event) => event.type === 'attrition')).toBe(false);
  });

  it('records the same absorption sequence for the same seed', () => {
    // An equal-strength winning stack makes the absorption order the seeded
    // tie-break's decision, so determinism is a real property here.
    let state = idleState();
    state = withPlayer(state, 2, DAMAGED_SPIRIT, 1116);
    state = {
      ...state,
      board: state.board.map((slot, index) =>
        index === 2
          ? {
              ...slot,
              player: [
                ...slot.player,
                { spiritId: 'aoife-mac-murrough', eraId: ERA, year: 1188 },
              ],
            }
          : slot,
      ),
    };
    state = withAdversary(state, 2, DAMAGE_ADVERSARY);

    const first = recordCascade(
      state,
      resolveWithAttrition(state, { side: 'player', slotIndex: 2 }, { seed: 7 }),
    ).filter((event) => event.type === 'attrition' || event.type === 'attrition-wipe');
    const replay = recordCascade(
      state,
      resolveWithAttrition(state, { side: 'player', slotIndex: 2 }, { seed: 7 }),
    ).filter((event) => event.type === 'attrition' || event.type === 'attrition-wipe');

    expect(first).toHaveLength(1);
    expect(replay).toEqual(first);
    // The entry is a real damage report, not an empty placeholder.
    const [entry] = first as (RisingAttritionEvent | RisingAttritionWipeEvent)[];
    expect(entry!.damage).toBeGreaterThan(0);
    expect(entry!.absorbed.length).toBeGreaterThan(0);
  });

  it('records nothing when the attrition ruleset is off (flag-off regression)', () => {
    const state = damagedWinState();
    const resolution = resolveWithAttrition(
      state,
      { side: 'player', slotIndex: 2 },
      { attrition: false },
    );

    const events = recordCascade(state, resolution);
    expect(events.some((event) => event.type === 'attrition')).toBe(false);
    expect(events.some((event) => event.type === 'attrition-wipe')).toBe(false);
    // The flag-off cascade still records its battle and its VP award, exactly
    // as before.
    expect(events.map((event) => event.type)).toEqual(['immediate-face-off', 'vp-awarded']);
  });
});

// ── Composed match outcome in the game-end record (RISE-0MW2AYWD3002KEV6) ──
//
// The transcript is one of the four consumer surfaces that must agree on the
// winner and the decision reason. `recordGameEnd` and `buildResult` read the
// composed outcome, so a timeline-control win is graded decisively even when
// the VP totals are level, and the record names the rule that decided it. The
// `decidedBy` field is optional and only written for a timeline-control
// decision, so a flag-off transcript keeps the pre-feature shape.

describe('game-end decision reason (RISE-0MW2AYWD3002KEV6)', () => {
  afterEach(() => {
    resetTimelineVictoryOverride();
  });

  /** A settled state whose board is fully controlled by `side`. */
  function controlledTimelineState(
    side: 'player' | 'adversary',
    playerVp: number,
    adversaryVp: number,
  ): RisingState {
    const base = createInitialState({
      seed: `transcript-timeline-${side}`,
      startingHand: [],
      drawDeck: [],
      adversaryHand: [],
      adversaryDeck: [],
    });
    return {
      ...base,
      board: base.board.map((_slot, index) => ({
        player:
          side === 'player'
            ? [{ spiritId: ROSTER.spirits[index]?.id ?? 'player-card', eraId: 'era', year: 1100 }]
            : [],
        adversary:
          side === 'adversary'
            ? [{ adversaryId: ADVERSARIES[index]?.id ?? 'adversary-card', eraId: 'era' }]
            : [],
      })),
      playerVp,
      adversaryVp,
      gameOver: true,
      phase: 'game-over',
    };
  }

  it('records a decisive win and the decision reason for a timeline-control win with level VP', () => {
    const state = controlledTimelineState('player', 4, 4);
    const recorder = new TheRisingTranscriptRecorder(state);

    const event = recorder.recordGameEnd(state);

    expect(event).toMatchObject({
      type: 'game-end',
      outcome: 'won',
      playerVp: 4,
      adversaryVp: 4,
      decidedBy: 'timeline-control',
    });
    expect(event.outcome).not.toBe('tie');
  });

  it('builds a result naming the timeline-control reason for an adversary win', () => {
    const state = controlledTimelineState('adversary', 6, 1);
    const recorder = new TheRisingTranscriptRecorder(state);

    const transcript = recorder.finalize(recorder.buildResult(state));

    expect(transcript.results).toMatchObject({
      outcome: 'lost',
      decidedBy: 'timeline-control',
      playerVp: 6,
      adversaryVp: 1,
    });
  });

  it('keeps the victory-point grade and the pre-feature shape when neither side controls the timeline', () => {
    const base = createInitialState({
      seed: 'transcript-vp-decision',
      startingHand: [],
      drawDeck: [],
      adversaryHand: [],
      adversaryDeck: [],
    });
    const state: RisingState = {
      ...base,
      playerVp: 3,
      adversaryVp: 3,
      gameOver: true,
      phase: 'game-over',
    };
    const recorder = new TheRisingTranscriptRecorder(state);

    const event = recorder.recordGameEnd(state);
    const transcript = recorder.finalize(recorder.buildResult(state));

    // A level VP standing decided by the VP rule is a player win — reported as
    // a tie — and no decision-reason field is added.
    expect(event).toMatchObject({ outcome: 'tie' });
    expect(event).not.toHaveProperty('decidedBy');
    expect(transcript.results).toMatchObject({ outcome: 'tie' });
    expect(transcript.results).not.toHaveProperty('decidedBy');
  });

  it('ignores timeline control when the build-time flag is off (flag-off regression)', () => {
    setTimelineVictoryOverride(false);
    const state = controlledTimelineState('player', 1, 5);
    const recorder = new TheRisingTranscriptRecorder(state);

    const event = recorder.recordGameEnd(state);
    const transcript = recorder.finalize(recorder.buildResult(state));

    // The board is ignored: the unchanged VP rule decides and the record keeps
    // the pre-feature shape, so a flag-off transcript is unchanged.
    expect(event).toMatchObject({ outcome: 'lost', playerVp: 1, adversaryVp: 5 });
    expect(event).not.toHaveProperty('decidedBy');
    expect(transcript.results).toMatchObject({ outcome: 'lost' });
    expect(transcript.results).not.toHaveProperty('decidedBy');
  });

  it('records no decision reason while the match is still in progress', () => {
    const state = controlledTimelineState('player', 2, 1);
    const recorder = new TheRisingTranscriptRecorder({ ...state, gameOver: false });

    const event = recorder.recordGameEnd({ ...state, gameOver: false });

    expect(event).toMatchObject({ outcome: 'in-progress' });
    expect(event).not.toHaveProperty('decidedBy');
  });
});

// ── Retire transcript record (RISE-0MWKLL0HS006M2HL) ──────
//
// Parent RISE-0MWJNKOGN006RSS0 (AC5; plan decision PD1). Retiring reuses the
// `discard` phase, the settle path and the auto-save machinery, but records a
// **distinct** `retire` event: a retired card came off the timeline, not out
// of the hand, and the record names the slot so the transcript stays honest.
// One record per retired card, carrying the turn, the side, the card id and
// the slot index.
//
// **Red-pinned (test-first, precedent RISE-0MVKU0RPE0072VAT).** The `retire`
// record and the `recordRetire` helper land in the next child
// (RISE-0MWKLL1DN003563D). Both specs are `it.fails` so the shared branch stays
// green, and each flips to a real pass exactly when the helper exists **and**
// `retire` joins the recorder's auto-save event set — the same two facts the
// existing `discard` record tests pin. `recordRetire` is reached through a
// typed lookup shim, so `tsc --noEmit` stays green until the export exists.

interface RetireRecord {
  readonly type: 'retire';
  readonly turn: number;
  readonly side: 'player' | 'adversary';
  readonly cardId: string;
  readonly slotIndex: number;
}

/** Call the not-yet-implemented `recordRetire(turn, side, cardId, slotIndex)` helper. */
function recordRetire(
  recorder: TheRisingTranscriptRecorder,
  turn: number,
  side: 'player' | 'adversary',
  cardId: string,
  slotIndex: number,
): RetireRecord {
  const helper = (
    recorder as unknown as {
      recordRetire(
        turn: number,
        side: 'player' | 'adversary',
        cardId: string,
        slotIndex: number,
      ): RetireRecord;
    }
  ).recordRetire;
  return helper.call(recorder, turn, side, cardId, slotIndex);
}

describe('retire transcript record (RISE-0MWKLL0HS006M2HL)', () => {
  it.fails('records one retire event per retired card with the turn, side, card id and slot index (AC4)', () => {
    const recorder = new TheRisingTranscriptRecorder(
      createInitialState({ seed: 'retire-record' }),
    );

    recordRetire(recorder, 2, 'player', WEAK_SPIRIT, 0);
    recordRetire(recorder, 4, 'adversary', COEXISTING_ADVERSARY, 3);

    const events = recorder.getTranscript().events as unknown as RetireRecord[];
    expect(events).toHaveLength(2);
    expect(events[0]).toEqual({
      type: 'retire',
      turn: 2,
      side: 'player',
      cardId: WEAK_SPIRIT,
      slotIndex: 0,
    });
    expect(events[1]).toEqual({
      type: 'retire',
      turn: 4,
      side: 'adversary',
      cardId: COEXISTING_ADVERSARY,
      slotIndex: 3,
    });
  });

  it.fails('auto-saves a retire, mirroring the discard record (AC4)', () => {
    const save = vi.fn((_gameType: string, _transcript: unknown) => Promise.resolve(null));
    const store = { save } as unknown as TranscriptStore;
    const recorder = new TheRisingTranscriptRecorder(
      createInitialState({ seed: 'retire-autosave' }),
    );
    recorder.attachAutoSave(store);

    recordRetire(recorder, 1, 'player', WEAK_SPIRIT, 0);

    expect(save).toHaveBeenCalledTimes(1);
    const transcript = save.mock.calls[0][1] as {
      events: ReadonlyArray<{ type: string; cardId?: string }>;
    };
    expect(transcript.events).toContainEqual(
      expect.objectContaining({ type: 'retire', cardId: WEAK_SPIRIT }),
    );
  });
});
