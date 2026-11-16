/**
 * 1916: The Rising — shipped face-off baseline (attrition flag OFF).
 *
 * This is the **regression pin** the attrition epic asks for
 * (RISE-0MVWWBT8Y009FMZ6 AC1, delivered by RISE-0MVXY8FJE0098TLZ): the
 * characterisation of **today's** face-off arithmetic, expressed entirely
 * through the public rules API (`resolveBoardFaceOffs`,
 * `resolveImmediateFaceOffs`) over the shared {@link ./attritionFixtures}
 * boards. Every later child of the epic must keep this suite green, so "the
 * build-time flag is off — the default" provably means *nothing changed*: the
 * higher total still wins, the whole losing stack still leaves, the winner's
 * stack still keeps every point of strength, VP is still the loser's summed
 * base strength x `FACE_OFF_VP_PER_STRENGTH`, an exact-strength tie is still a
 * mutual destruction that scores nothing, slot 0 still scores both cards and
 * shifts, `instantFaceOff` disposals still route to the same zones, and a
 * slot whose stacks could never have coexisted is still left void.
 *
 * Each case names the rule it pins, and every board is built from fixture
 * members with **explicit** strengths and death years — never from roster data
 * — so a roster rebalance cannot quietly rewrite what this baseline means.
 *
 * @module tests/the-rising/TheRisingAttritionBaseline.test
 */

import { describe, expect, it } from 'vitest';
import { ADVERSARIES, ROSTER } from '../../src/TheRisingContent';
import {
  FACE_OFF_VP_PER_STRENGTH,
  resolveBoardFaceOffs,
  resolveImmediateFaceOffs,
  stateBoardToLoopBoard,
  type BoardFaceOffResolution,
  type ImmediateFaceOffResolution,
  type LoopBoard,
} from '../../src/TheRisingRules';
import {
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
  type ProgressionMechanic,
} from '../../src/TheRisingProgression';
import {
  getFaceOffSupportSweep,
  resetFaceOffSupportSweepOverride,
  setFaceOffSupportSweepOverride,
} from '../../src/TheRisingSupportSweep';
import {
  buildAttritionBoard,
  buildAttritionState,
  type AttritionMember,
  type AttritionStack,
} from './attritionFixtures';
import { pinLegacyAttrition } from './attritionConditioning';
import { pinLegacySupportSweep } from './supportSweepConditioning';
import { pinLegacyLoserAttenuation } from './loserAttenuationConditioning';
import { pinLegacySlotZeroShift } from './slot0ShiftConditioning';

// The support-sweep flag is pinned **off** for the whole file: this suite is
// the characterisation pin for the shipped arithmetic, whose support case
// deliberately places a helper beside the losing champion — a helper the sweep
// ruleset would remove and the legacy ruleset must leave in place.
pinLegacySupportSweep();
pinLegacyAttrition();
pinLegacyLoserAttenuation();
pinLegacySlotZeroShift();

// ── Fixture boards ──────────────────────────────────────────
//
// Every member states its own strength, birth year and death year. Adult
// windows are `[birth + 20, death]`: the rival stacks of a
// board are declared with **overlapping** windows, so a slot resolves rather
// than voiding, and the two stacks of the void case are declared with windows
// that cannot meet. No two same-side stacks are adjacent unless a case
// deliberately introduces a helper, so a support bonus appears only where a
// case is about support.

/** The winner's stack: strengths 3 and 2 (total 5), died 1450 and 1475. */
const WINNING_STACK: AttritionStack = {
  side: 'player',
  slotIndex: 2,
  members: [
    { cardId: 'attrition-player-3', strength: 3, birthYear: 1400, deathYear: 1450 },
    { cardId: 'attrition-player-2', strength: 2, birthYear: 1420, deathYear: 1475 },
  ],
};

/** The losing stack: three strength-1 members (total 3) — removed whole. */
const LOSING_STACK: AttritionStack = {
  side: 'adversary',
  slotIndex: 2,
  members: [
    { cardId: 'attrition-adversary-1a', strength: 1, birthYear: 1420, deathYear: 1470 },
    { cardId: 'attrition-adversary-1b', strength: 1, birthYear: 1420, deathYear: 1471 },
    { cardId: 'attrition-adversary-1c', strength: 1, birthYear: 1420, deathYear: 1472 },
  ],
};

/**
 * The support case: a strength-3 champion (total 3) against a strength-1
 * champion whose strength-2 ally next door lifts its **total** to 2.
 *
 * The point is the VP basis: the winner scores the loser's summed **base**
 * strength (1), never its support-inflated total (2).
 */
const SUPPORT_CASE_STACKS: readonly AttritionStack[] = [
  {
    side: 'player',
    slotIndex: 3,
    members: [
      { cardId: 'attrition-support-player', strength: 3, birthYear: 1400, deathYear: 1450 },
    ],
  },
  {
    side: 'adversary',
    slotIndex: 3,
    members: [
      { cardId: 'attrition-support-adversary', strength: 1, birthYear: 1420, deathYear: 1470 },
    ],
  },
  {
    side: 'adversary',
    slotIndex: 4,
    members: [
      { cardId: 'attrition-support-helper', strength: 2, birthYear: 1420, deathYear: 1475 },
    ],
  },
];

/** The exact-strength tie: two strength-2 stacks (totals 2 and 2). */
const TIE_STACKS: readonly AttritionStack[] = [
  {
    side: 'player',
    slotIndex: 2,
    members: [{ cardId: 'attrition-tie-player', strength: 2, birthYear: 1400, deathYear: 1450 }],
  },
  {
    side: 'adversary',
    slotIndex: 2,
    members: [
      { cardId: 'attrition-tie-adversary', strength: 2, birthYear: 1420, deathYear: 1470 },
    ],
  },
];

/**
 * The void slot: a 15th-century figure against a 16th-century one, so their
 * adult windows (`[1420, 1450]` and `[1520, 1550]`) never intersect.
 */
const VOID_STACKS: readonly AttritionStack[] = [
  {
    side: 'player',
    slotIndex: 1,
    members: [{ cardId: 'attrition-void-player', strength: 3, birthYear: 1400, deathYear: 1450 }],
  },
  {
    side: 'adversary',
    slotIndex: 1,
    members: [
      { cardId: 'attrition-void-adversary', strength: 1, birthYear: 1500, deathYear: 1550 },
    ],
  },
];

/** A slot-0 contest the player wins (2 against 1) plus a survivor at slot 2. */
const SLOT_ZERO_STACKS: readonly AttritionStack[] = [
  {
    side: 'player',
    slotIndex: 0,
    members: [{ cardId: 'attrition-slot0-player', strength: 2, birthYear: 1400, deathYear: 1450 }],
  },
  {
    side: 'adversary',
    slotIndex: 0,
    members: [
      { cardId: 'attrition-slot0-adversary', strength: 1, birthYear: 1420, deathYear: 1470 },
    ],
  },
  {
    side: 'player',
    slotIndex: 2,
    members: [
      { cardId: 'attrition-slot0-survivor', strength: 1, birthYear: 1420, deathYear: 1480 },
    ],
  },
];

/** A slot-0 contest that ties (2 against 2) plus a survivor at slot 2. */
const SLOT_ZERO_TIE_STACKS: readonly AttritionStack[] = [
  {
    side: 'player',
    slotIndex: 0,
    members: [
      { cardId: 'attrition-slot0-tie-player', strength: 2, birthYear: 1400, deathYear: 1450 },
    ],
  },
  {
    side: 'adversary',
    slotIndex: 0,
    members: [
      { cardId: 'attrition-slot0-tie-adversary', strength: 2, birthYear: 1420, deathYear: 1470 },
    ],
  },
  {
    side: 'player',
    slotIndex: 2,
    members: [
      { cardId: 'attrition-slot0-tie-survivor', strength: 1, birthYear: 1420, deathYear: 1480 },
    ],
  },
];

/** Both progression mechanics the attrition flag must compose with (parent AC1). */
const MECHANICS: readonly ProgressionMechanic[] = ['progressiveFaceOff', 'instantFaceOff'];

/** The board every resolution case in this module reads. */
const MAIN_BOARD: LoopBoard = buildAttritionBoard([WINNING_STACK, LOSING_STACK]);

/** Resolve `slotIndex` immediately on `stacks` under `mechanic`. */
function resolveSlot(
  stacks: readonly AttritionStack[],
  slotIndex: number,
  mechanic: ProgressionMechanic,
): ImmediateFaceOffResolution {
  return resolveImmediateFaceOffs(
    buildAttritionBoard(stacks),
    { side: 'player', slotIndex },
    { mechanic },
  );
}

/** The single contested slot's record from a full-board resolution. */
function boardFaceOff(board: LoopBoard): BoardFaceOffResolution {
  return resolveBoardFaceOffs(board);
}

// ── Fixture helper ──────────────────────────────────────────

describe('attritionFixtures — explicit stacks for the attrition suites (RISE-0MVXY8FJE0098TLZ)', () => {
  it('preserves each member’s declared strength, years and bottom-to-top stack order', () => {
    const board = buildAttritionBoard([LOSING_STACK, WINNING_STACK]);

    const players = board.cards.filter((card) => card.side === 'player' && card.slotIndex === 2);
    expect(players.map((card) => card.cardId)).toEqual(['attrition-player-3', 'attrition-player-2']);
    expect(players.map((card) => card.stackIndex)).toEqual([0, 1]);
    expect(players.map((card) => card.strength)).toEqual([3, 2]);
    expect(players.map((card) => card.deathYear)).toEqual([1450, 1475]);

    const adversaries = board.cards.filter(
      (card) => card.side === 'adversary' && card.slotIndex === 2,
    );
    expect(adversaries.map((card) => card.cardId)).toEqual([
      'attrition-adversary-1a',
      'attrition-adversary-1b',
      'attrition-adversary-1c',
    ]);
    // The shared membership read-out reports the same order the fixture declares.
    const resolution = boardFaceOff(board);
    expect(resolution.faceOffs[0]?.playerMembers.map((member) => member.stackIndex)).toEqual([0, 1]);
    expect(resolution.faceOffs[0]?.adversaryMembers.map((member) => member.stackIndex)).toEqual([
      0, 1, 2,
    ]);
  });

  it('can declare a strength the shipped roster does not have, without mutating roster data', () => {
    // "Henry II of England" is authored at strength 1; the attrition arithmetic
    // needs to say "this card fights as a strength 3", which roster data cannot
    // express — the fixture states it on the board instead.
    const shipped = ADVERSARIES.find((adversary) => adversary.id === 'henry-ii');
    expect(shipped).toBeDefined();
    const rosterBefore = ROSTER.spirits.map((spirit) => `${spirit.id}:${spirit.strength}`);
    const adversariesBefore = ADVERSARIES.map(
      (adversary) => `${adversary.id}:${adversary.strength}:${adversary.dateRange.from}:${adversary.dateRange.to}`,
    );

    const board = buildAttritionBoard([
      {
        side: 'adversary',
        slotIndex: 0,
        members: [
          { cardId: 'henry-ii', strength: 3, birthYear: 1133, deathYear: 1189 },
        ],
      },
    ]);

    // The board carries the override; the shipped rosters are untouched.
    expect(board.cards[0]?.strength).toBe(3);
    expect(shipped?.strength).toBe(1);
    expect(ROSTER.spirits.map((spirit) => `${spirit.id}:${spirit.strength}`)).toEqual(rosterBefore);
    expect(
      ADVERSARIES.map(
        (adversary) => `${adversary.id}:${adversary.strength}:${adversary.dateRange.from}:${adversary.dateRange.to}`,
      ),
    ).toEqual(adversariesBefore);
  });

  it('refuses a board two stacks could share: one side of one slot', () => {
    const clash: AttritionStack = { ...WINNING_STACK, members: [LOSING_STACK.members[0]!] };
    expect(() => buildAttritionBoard([WINNING_STACK, clash])).toThrow(/share the player side of slot 2/);
  });

  it('refuses an off-board slot, an empty stack, a repeated card, a non-positive strength and an impossible lifespan', () => {
    const member: AttritionMember = {
      cardId: 'attrition-check',
      strength: 1,
      birthYear: 1400,
      deathYear: 1450,
    };
    expect(() =>
      buildAttritionBoard([{ side: 'player', slotIndex: 5, members: [member] }]),
    ).toThrow(RangeError);
    expect(() => buildAttritionBoard([{ side: 'player', slotIndex: 0, members: [] }])).toThrow(
      /has no members/,
    );
    expect(() =>
      buildAttritionBoard([{ side: 'player', slotIndex: 0, members: [member, member] }]),
    ).toThrow(/appears twice/);
    expect(() =>
      buildAttritionBoard([
        { side: 'player', slotIndex: 0, members: [{ ...member, strength: 0 }] },
      ]),
    ).toThrow(RangeError);
    expect(() =>
      buildAttritionBoard([
        { side: 'player', slotIndex: 0, members: [{ ...member, deathYear: 1399 }] },
      ]),
    ).toThrow(/on or before its birth/);
  });

  it('builds a state from shipped cards at their authored numbers, reading back to the same board', () => {
    const state = buildAttritionState([
      {
        side: 'player',
        slotIndex: 0,
        members: [
          { cardId: 'richard-de-clare-strongbow', strength: 3, birthYear: 1130, deathYear: 1176 },
        ],
      },
      {
        side: 'adversary',
        slotIndex: 0,
        members: [{ cardId: 'henry-ii', strength: 1, birthYear: 1133, deathYear: 1189 }],
      },
    ]);

    expect(state.phase).toBe('idle');
    expect(state.hand).toEqual([]);
    expect(state.drawDeck).toEqual([]);
    const readBack = stateBoardToLoopBoard(state);
    expect(readBack.cards.map((card) => [card.cardId, card.side, card.slotIndex, card.strength, card.deathYear])).toEqual([
      ['richard-de-clare-strongbow', 'player', 0, 3, 1176],
      ['henry-ii', 'adversary', 0, 1, 1189],
    ]);
  });

  it('refuses a state member whose declared numbers the shipped card cannot express', () => {
    // A state slot holds ids only, so the strength read back out of the roster
    // would silently differ from the fixture's claim. Reject instead of lying.
    expect(() =>
      buildAttritionState([
        {
          side: 'player',
          slotIndex: 0,
          members: [
            { cardId: 'richard-de-clare-strongbow', strength: 1, birthYear: 1130, deathYear: 1176 },
          ],
        },
      ]),
    ).toThrow(/cannot express an override/);

    expect(() =>
      buildAttritionState([
        {
          side: 'player',
          slotIndex: 0,
          members: [{ cardId: 'attrition-not-a-roster-card', strength: 1, birthYear: 1400, deathYear: 1450 }],
        },
      ]),
    ).toThrow(/not a shipped player card/);
  });
});

// ── The shipped full-board arithmetic ───────────────────────

describe('resolveBoardFaceOffs — the shipped arithmetic the attrition flag must not disturb', () => {
  it('awards the slot to the higher total and leaves the winning stack untouched', () => {
    const resolution = boardFaceOff(MAIN_BOARD);
    const faceOff = resolution.faceOffs[0]!;

    // Totals: the summed base strengths (no support is present), higher wins.
    expect(faceOff.playerStrength).toBe(5);
    expect(faceOff.adversaryStrength).toBe(3);
    expect(faceOff.playerTotal).toBe(5);
    expect(faceOff.adversaryTotal).toBe(3);
    expect(faceOff.tie).toBe(false);
    expect(faceOff.outcome).toBe('player');
    expect(faceOff.winner).toBe('player');
    expect(faceOff.loser).toBe('adversary');
    expect(resolution.winners).toEqual(['player']);
    // The winning stack keeps every member at its full strength.
    expect(faceOff.playerMembers).toEqual([
      { cardId: 'attrition-player-3', strength: 3, deathYear: 1450, stackIndex: 0 },
      { cardId: 'attrition-player-2', strength: 2, deathYear: 1475, stackIndex: 1 },
    ]);
    expect(
      resolution.swept.cards
        .filter((card) => card.side === 'player')
        .map((card) => [card.cardId, card.strength]),
    ).toEqual([
      ['attrition-player-3', 3],
      ['attrition-player-2', 2],
    ]);
    // The representative (latest-dying) member names the record and the clock.
    expect(faceOff.playerId).toBe('attrition-player-2');
    expect(resolution.winningDeathYears).toEqual([1475]);
  });

  it('removes the whole losing stack, member by member', () => {
    const resolution = boardFaceOff(MAIN_BOARD);
    const faceOff = resolution.faceOffs[0]!;

    expect(faceOff.adversaryMembers.map((member) => member.cardId)).toEqual([
      'attrition-adversary-1a',
      'attrition-adversary-1b',
      'attrition-adversary-1c',
    ]);
    expect(faceOff.removedCardIds).toEqual([
      'attrition-adversary-1a',
      'attrition-adversary-1b',
      'attrition-adversary-1c',
    ]);
    expect(resolution.removedCardIds).toEqual(faceOff.removedCardIds);
    expect(resolution.swept.cards.filter((card) => card.side === 'adversary')).toEqual([]);
    expect(faceOff.loserCardId).toBe('attrition-adversary-1c');
  });

  it('scores the loser’s summed base strength x FACE_OFF_VP_PER_STRENGTH, never its support-inflated total', () => {
    const resolution = boardFaceOff(MAIN_BOARD);
    const faceOff = resolution.faceOffs[0]!;
    expect(faceOff.playerVp).toBe(3 * FACE_OFF_VP_PER_STRENGTH);
    expect(faceOff.adversaryVp).toBe(0);
    expect(resolution.playerVpGained).toBe(3 * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.adversaryVpGained).toBe(0);

    // The support case: the loser's bonus (+1) lifts its total to 2, but the
    // winner still scores the base strength only.
    const supported = boardFaceOff(buildAttritionBoard(SUPPORT_CASE_STACKS)).faceOffs[0]!;
    expect(supported.adversaryBaseStrength).toBe(1);
    expect(supported.adversarySupport.bonus).toBe(1);
    expect(supported.adversaryTotal).toBe(2);
    expect(supported.playerTotal).toBe(3);
    expect(supported.winner).toBe('player');
    expect(supported.playerVp).toBe(1 * FACE_OFF_VP_PER_STRENGTH);
  });

  it('pins the complete shipped record for a fixture board (the flag-off regression pin)', () => {
    // A characterisation pin of today's arithmetic: a later child that changes
    // any of these values while the attrition flag is off has broken the
    // guarantee that switching the flag on is the only way the rules change.
    const faceOff = boardFaceOff(MAIN_BOARD).faceOffs[0]!;
    expect(faceOff).toEqual({
      slotIndex: 2,
      playerId: 'attrition-player-2',
      adversaryId: 'attrition-adversary-1c',
      playerStrength: 5,
      adversaryStrength: 3,
      playerMembers: [
        { cardId: 'attrition-player-3', strength: 3, deathYear: 1450, stackIndex: 0 },
        { cardId: 'attrition-player-2', strength: 2, deathYear: 1475, stackIndex: 1 },
      ],
      adversaryMembers: [
        { cardId: 'attrition-adversary-1a', strength: 1, deathYear: 1470, stackIndex: 0 },
        { cardId: 'attrition-adversary-1b', strength: 1, deathYear: 1471, stackIndex: 1 },
        { cardId: 'attrition-adversary-1c', strength: 1, deathYear: 1472, stackIndex: 2 },
      ],
      playerBaseStrength: 5,
      adversaryBaseStrength: 3,
      playerSupport: { helpers: [], helperIds: [], totalStrength: 0, bonus: 0 },
      adversarySupport: { helpers: [], helperIds: [], totalStrength: 0, bonus: 0 },
      playerTotal: 5,
      adversaryTotal: 3,
      tie: false,
      outcome: 'player',
      winner: 'player',
      loser: 'adversary',
      loserCardId: 'attrition-adversary-1c',
      removedCardIds: [
        'attrition-adversary-1a',
        'attrition-adversary-1b',
        'attrition-adversary-1c',
      ],
      playerVp: 3,
      adversaryVp: 0,
    });
  });

  it('treats an exact-strength tie as a mutual destruction: both stacks leave, nobody scores', () => {
    const resolution = boardFaceOff(buildAttritionBoard(TIE_STACKS));
    const faceOff = resolution.faceOffs[0]!;

    expect(faceOff.playerTotal).toBe(2);
    expect(faceOff.adversaryTotal).toBe(2);
    expect(faceOff.tie).toBe(true);
    expect(faceOff.outcome).toBe('tie');
    expect(faceOff.winner).toBeNull();
    expect(faceOff.loser).toBeNull();
    expect(faceOff.loserCardId).toBeNull();
    expect(faceOff.removedCardIds).toEqual([
      'attrition-tie-player',
      'attrition-tie-adversary',
    ]);
    expect(faceOff.playerVp).toBe(0);
    expect(faceOff.adversaryVp).toBe(0);
    expect(resolution.tiedSlots).toEqual([2]);
    // A tie has no winner, so it feeds no winning death year and removes both sides.
    expect(resolution.winners).toEqual([null]);
    expect(resolution.winningDeathYears).toEqual([]);
    expect(resolution.swept.cards).toEqual([]);
  });

  it('leaves a slot void when the two stacks could never have coexisted', () => {
    const board = buildAttritionBoard(VOID_STACKS);
    const resolution = boardFaceOff(board);

    expect(resolution.faceOffs).toEqual([]);
    expect(resolution.voidedSlots).toEqual([1]);
    expect(resolution.tiedSlots).toEqual([]);
    expect(resolution.removedCardIds).toEqual([]);
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.adversaryVpGained).toBe(0);
    // Neither stack is touched: an impossible contest is not a battle.
    expect(resolution.swept.cards).toEqual(board.cards);
  });
});

// ── The immediate path under both progression mechanics ─────

for (const mechanic of MECHANICS) {
  describe(`resolveImmediateFaceOffs under ${mechanic} — the arithmetic the flag must not disturb`, () => {
    it('scores the losing stack’s summed base strength and reports the winner’s stack at full strength', () => {
      const resolution = resolveSlot([WINNING_STACK, LOSING_STACK], 2, mechanic);
      expect(resolution.steps).toHaveLength(1);
      const step = resolution.steps[0]!;

      expect(step.outcome).toBe('player');
      expect(step.winner).toBe('player');
      expect(step.loser).toBe('adversary');
      expect(step.playerBaseStrength).toBe(5);
      expect(step.adversaryBaseStrength).toBe(3);
      // The record names the winning stack's members at their full strength
      // under both mechanics — the arithmetic is identical.
      expect(step.playerMembers.map((member) => [member.cardId, member.strength])).toEqual([
        ['attrition-player-3', 3],
        ['attrition-player-2', 2],
      ]);
      expect(step.playerVp).toBe(3 * FACE_OFF_VP_PER_STRENGTH);
      expect(step.adversaryVp).toBe(0);
      expect(resolution.playerVpGained).toBe(3 * FACE_OFF_VP_PER_STRENGTH);
      expect(resolution.adversaryVpGained).toBe(0);
    });

    it('removes the whole losing stack and, without a shift, keeps the winner on the board (progressiveFaceOff) or moves it to its deck bottom (instantFaceOff)', () => {
      const resolution = resolveSlot([WINNING_STACK, LOSING_STACK], 2, mechanic);
      const step = resolution.steps[0]!;

      // Every member of the losing stack leaves, member by member.
      expect(step.removedCardIds).toEqual(
        expect.arrayContaining([
          'attrition-adversary-1a',
          'attrition-adversary-1b',
          'attrition-adversary-1c',
        ]),
      );
      expect(step.shifted).toBe(false);

      const survivors = resolution.board.cards;
      if (mechanic === 'progressiveFaceOff') {
        // The shipped default: only the losing stack leaves, at full strength.
        expect(step.removedCardIds).toEqual([
          'attrition-adversary-1a',
          'attrition-adversary-1b',
          'attrition-adversary-1c',
        ]);
        expect(survivors.map((card) => [card.cardId, card.strength, card.slotIndex])).toEqual([
          ['attrition-player-3', 3, 2],
          ['attrition-player-2', 2, 2],
        ]);
      } else {
        // instantFaceOff disposes of every resolved card, so both stacks leave
        // the slot and it is left empty.
        expect(step.removedCardIds).toEqual([
          'attrition-player-3',
          'attrition-player-2',
          'attrition-adversary-1a',
          'attrition-adversary-1b',
          'attrition-adversary-1c',
        ]);
        expect(survivors).toEqual([]);
      }
    });

    it('reports a non-zero tie as a mutual destruction with no VP and no shift', () => {
      const resolution = resolveSlot(TIE_STACKS, 2, mechanic);
      expect(resolution.steps).toHaveLength(1);
      const step = resolution.steps[0]!;

      expect(step.tie).toBe(true);
      expect(step.outcome).toBe('tie');
      expect(step.winner).toBeNull();
      expect(step.loser).toBeNull();
      expect(step.removedCardIds).toEqual(['attrition-tie-player', 'attrition-tie-adversary']);
      expect(step.playerVp).toBe(0);
      expect(step.adversaryVp).toBe(0);
      expect(step.bothCardVp).toBe(false);
      expect(step.ownStrengthVp).toBe(0);
      expect(step.shifted).toBe(false);
      expect(resolution.board.cards).toEqual([]);
    });

    it('scores the slot-0 winner its own base strength too, removes both stacks and shifts the survivors left', () => {
      const resolution = resolveSlot(SLOT_ZERO_STACKS, 0, mechanic);
      expect(resolution.steps).toHaveLength(1);
      const step = resolution.steps[0]!;

      expect(step.slotIndex).toBe(0);
      expect(step.winner).toBe('player');
      // Loser's base (1) + the winner's own base (2) = 3.
      expect(step.ownStrengthVp).toBe(2 * FACE_OFF_VP_PER_STRENGTH);
      expect(step.bothCardVp).toBe(true);
      expect(step.playerVp).toBe(3 * FACE_OFF_VP_PER_STRENGTH);
      expect(step.adversaryVp).toBe(0);
      expect(step.removedCardIds).toEqual([
        'attrition-slot0-player',
        'attrition-slot0-adversary',
      ]);
      expect(step.shifted).toBe(true);
      expect(resolution.cascadeSteps).toBe(1);
      expect(resolution.cascadeTerminated).toBe(true);
      // The survivor compacts to the first occupied slot (slot 2 -> slot 0).
      expect(resolution.board.cards.map((card) => [card.cardId, card.slotIndex])).toEqual([
        ['attrition-slot0-survivor', 0],
      ]);
    });

    it('shifts on a slot-0 tie but scores neither side', () => {
      const resolution = resolveSlot(SLOT_ZERO_TIE_STACKS, 0, mechanic);
      expect(resolution.steps).toHaveLength(1);
      const step = resolution.steps[0]!;

      expect(step.outcome).toBe('tie');
      expect(step.playerVp).toBe(0);
      expect(step.adversaryVp).toBe(0);
      expect(step.ownStrengthVp).toBe(0);
      expect(step.bothCardVp).toBe(false);
      expect(step.shifted).toBe(true);
      expect(step.removedCardIds).toEqual([
        'attrition-slot0-tie-player',
        'attrition-slot0-tie-adversary',
      ]);
      expect(resolution.board.cards.map((card) => [card.cardId, card.slotIndex])).toEqual([
        ['attrition-slot0-tie-survivor', 0],
      ]);
    });

    it('resolves nothing for a slot whose stacks could never have coexisted', () => {
      const resolution = resolveSlot(VOID_STACKS, 1, mechanic);
      expect(resolution.steps).toEqual([]);
      expect(resolution.playerVpGained).toBe(0);
      expect(resolution.adversaryVpGained).toBe(0);
      expect(resolution.board).toEqual(buildAttritionBoard(VOID_STACKS));
    });
  });
}

// ── instantFaceOff disposal destinations ────────────────────

describe('resolveImmediateFaceOffs — instantFaceOff disposal destinations', () => {
  it('sends the losing stack to its owner’s discard pile and the winning stack to the bottom of its owner’s deck', () => {
    const resolution = resolveSlot([WINNING_STACK, LOSING_STACK], 2, 'instantFaceOff');
    const step = resolution.steps[0]!;

    expect(step.disposals).toEqual([
      { cardId: 'attrition-player-3', side: 'player', destination: 'deck' },
      { cardId: 'attrition-player-2', side: 'player', destination: 'deck' },
      { cardId: 'attrition-adversary-1a', side: 'adversary', destination: 'discard' },
      { cardId: 'attrition-adversary-1b', side: 'adversary', destination: 'discard' },
      { cardId: 'attrition-adversary-1c', side: 'adversary', destination: 'discard' },
    ]);
  });

  it('sends both tied stacks to their owners’ discard piles (a tie has no winner to redeploy)', () => {
    const resolution = resolveSlot(TIE_STACKS, 2, 'instantFaceOff');
    const step = resolution.steps[0]!;

    expect(step.disposals).toEqual([
      { cardId: 'attrition-tie-player', side: 'player', destination: 'discard' },
      { cardId: 'attrition-tie-adversary', side: 'adversary', destination: 'discard' },
    ]);
  });

  it('records no disposals under progressiveFaceOff, which keeps the winner on the board', () => {
    const resolution = resolveSlot([WINNING_STACK, LOSING_STACK], 2, 'progressiveFaceOff');
    expect(resolution.steps[0]?.disposals).toEqual([]);
  });
});

// ── One read point ──────────────────────────────────────────

describe('resolveImmediateFaceOffs — the mechanic comes from the single build-time resolver', () => {
  it('honours the resolver override when no mechanic option is passed', () => {
    setProgressionMechanicOverride('instantFaceOff');
    try {
      const resolution = resolveImmediateFaceOffs(
        buildAttritionBoard([WINNING_STACK, LOSING_STACK]),
        { side: 'player', slotIndex: 2 },
      );
      // The disposal policy (not the arithmetic) is what the mechanic selects.
      expect(resolution.steps[0]?.disposals).toHaveLength(5);
      expect(resolution.steps[0]?.playerVp).toBe(3 * FACE_OFF_VP_PER_STRENGTH);
    } finally {
      resetProgressionMechanicOverride();
    }
  });
});

// ── Support sweep with the flag on: both paths agree ───────
//
// RISE-0MW3FPM1C000N7T6. The file pins the **legacy** ruleset for its shipped
// arithmetic baseline, so this block re-establishes the flag **on** per spec and
// pins the wipe/tie parity the immediate path must keep with the end-of-board
// resolver: both paths sweep the same champions and the same contributing
// supporters, and neither leaves a card on the board.

/**
 * A slot-2 wipe with supporters: the player wins on support alone (base 1 + the
 * capped bonus 2 = 3 against 2) so the loser's base strength (2) is at least the
 * winner's whole stack (1) and the victor is wiped out — tie-equivalent, so
 * **both** sides' supporters leave.
 */
const WIPE_WITH_SUPPORTERS: readonly AttritionStack[] = [
  {
    side: 'player',
    slotIndex: 1,
    members: [{ cardId: 'sweep-wipe-player-helper-left', strength: 3, birthYear: 1400, deathYear: 1470 }],
  },
  {
    side: 'player',
    slotIndex: 2,
    members: [{ cardId: 'sweep-wipe-player-champion', strength: 1, birthYear: 1420, deathYear: 1450 }],
  },
  {
    side: 'player',
    slotIndex: 3,
    members: [{ cardId: 'sweep-wipe-player-helper-right', strength: 3, birthYear: 1400, deathYear: 1470 }],
  },
  {
    side: 'adversary',
    slotIndex: 2,
    members: [{ cardId: 'sweep-wipe-adversary-champion', strength: 2, birthYear: 1410, deathYear: 1470 }],
  },
];

/**
 * A slot-2 tie **through mirrored support**: both champions are strength 3 and
 * each carries one strength-2 supporter, so the bonuses are identical and the
 * tie cannot depend on the support magnitude.
 */
const TIE_WITH_SUPPORTERS: readonly AttritionStack[] = [
  {
    side: 'player',
    slotIndex: 1,
    members: [{ cardId: 'sweep-tie-player-helper', strength: 2, birthYear: 1400, deathYear: 1470 }],
  },
  {
    side: 'player',
    slotIndex: 2,
    members: [{ cardId: 'sweep-tie-player-champion', strength: 3, birthYear: 1400, deathYear: 1470 }],
  },
  {
    side: 'adversary',
    slotIndex: 2,
    members: [{ cardId: 'sweep-tie-adversary-champion', strength: 3, birthYear: 1410, deathYear: 1470 }],
  },
  {
    side: 'adversary',
    slotIndex: 3,
    members: [{ cardId: 'sweep-tie-adversary-helper', strength: 2, birthYear: 1410, deathYear: 1470 }],
  },
];

describe('the support sweep keeps both resolution paths identical (RISE-0MW3FPM1C000N7T6)', () => {
  beforeEach(() => {
    setFaceOffSupportSweepOverride(true);
  });
  afterEach(() => {
    resetFaceOffSupportSweepOverride();
  });

  /** The cards each path leaves on the board, as a comparable id set. */
  function survivorIds(cardIds: readonly { readonly cardId: string }[]): string[] {
    return cardIds.map((card) => card.cardId).sort();
  }

  it('runs with the support-sweep flag on, so these specs cannot drift on the ambient default', () => {
    expect(getFaceOffSupportSweep()).toBe(true);
  });

  it('an attrition wipe sweeps both champions and both supporters on both paths', () => {
    const fixture = buildAttritionBoard(WIPE_WITH_SUPPORTERS);
    const endOfBoard = resolveBoardFaceOffs(fixture, { attrition: true });
    const immediate = resolveImmediateFaceOffs(
      fixture,
      { side: 'player', slotIndex: 2 },
      { attrition: true },
    );

    expect(endOfBoard.wipedSlots).toEqual([2]);
    expect(immediate.steps[0]?.attrition).toMatchObject({ winner: 'player', wiped: true });
    expect(immediate.steps[0]?.removedCardIds).toEqual(
      endOfBoard.faceOffs[0]?.removedCardIds,
    );
    expect(immediate.steps[0]?.removedCardIds).toEqual([
      'sweep-wipe-player-champion',
      'sweep-wipe-adversary-champion',
      'sweep-wipe-player-helper-left',
      'sweep-wipe-player-helper-right',
    ]);
    expect(immediate.board.cards).toEqual([]);
    expect(endOfBoard.swept.cards).toEqual([]);
  });

  it('a tie sweeps both champions and both supporters on both paths', () => {
    const fixture = buildAttritionBoard(TIE_WITH_SUPPORTERS);
    const endOfBoard = resolveBoardFaceOffs(fixture, { attrition: true });
    const immediate = resolveImmediateFaceOffs(
      fixture,
      { side: 'player', slotIndex: 2 },
      { attrition: true },
    );

    expect(endOfBoard.faceOffs[0]?.tie).toBe(true);
    expect(immediate.steps[0]?.outcome).toBe('tie');
    expect(immediate.steps[0]?.removedCardIds).toEqual(
      endOfBoard.faceOffs[0]?.removedCardIds,
    );
    expect(immediate.steps[0]?.removedCardIds).toEqual([
      'sweep-tie-player-champion',
      'sweep-tie-adversary-champion',
      'sweep-tie-player-helper',
      'sweep-tie-adversary-helper',
    ]);
    expect(immediate.board.cards).toEqual([]);
    expect(endOfBoard.swept.cards).toEqual([]);
    expect(survivorIds(immediate.board.cards)).toEqual(survivorIds(endOfBoard.swept.cards));
  });
});
