/**
 * 1916: The Rising — **loser attenuation** through the immediate face-off path
 * (RISE-0MW9C0QTE007WUT8; parent AC6).
 *
 * The immediate cadence ({@link resolveImmediateFaceOffs} /
 * {@link resolveImmediateSlot}) must apply the identical loser-attenuation rule
 * the shared resolver ({@link resolveBoardFaceOffs}) computes: a lost face-off
 * reduces the losing side's participating cards by the winning side's summed
 * base strength (contested stack first, then contributors), removing only cards
 * at zero. A losing stack that survives keeps its contested slot (so the slot-0
 * conveyor does **not** shift), and under `instantFaceOff` disposal the losing
 * members are still drained to their owner's discard pile.
 *
 * Every board is built from {@link ./attritionFixtures} members with explicit
 * strengths and adult windows; attrition is pinned off so the loser-attenuation
 * aftermath is the only change under test.
 *
 * @module tests/the-rising/TheRisingRules.immediate-loser-attenuation.test
 */

import { afterEach, describe, expect, it } from 'vitest';
import { createAttritionRng, resetFaceOffAttritionOverride } from '../../src/TheRisingAttrition';
import { resetFaceOffLoserAttenuationOverride } from '../../src/TheRisingLoserAttenuation';
import {
  resolveBoardFaceOffs,
  resolveImmediateFaceOffs,
  type LoopBoard,
} from '../../src/TheRisingRules';
import { buildAttritionBoard, type AttritionStack } from './attritionFixtures';

afterEach(() => {
  resetFaceOffAttritionOverride();
  resetFaceOffLoserAttenuationOverride();
});

/** The options that isolate loser attenuation from the winner-pays attrition. */
const ATTENUATION_ON = { attrition: false, loserAttenuation: true } as const;
const ATTENUATION_OFF = { attrition: false, loserAttenuation: false } as const;

/**
 * A contested non-zero slot 2: player base 2 + strength-3 helper (+2) = 4 beats
 * adversary base 3. The winner's base (2) is below the loser's (3), so the
 * losing champion survives at 1.
 */
const WINNER_ON_SUPPORT: readonly AttritionStack[] = [
  {
    side: 'player',
    slotIndex: 2,
    members: [{ cardId: 'player-champion', strength: 2, birthYear: 1400, deathYear: 1450 }],
  },
  {
    side: 'player',
    slotIndex: 1,
    members: [{ cardId: 'player-helper', strength: 3, birthYear: 1400, deathYear: 1470 }],
  },
  {
    side: 'adversary',
    slotIndex: 2,
    members: [{ cardId: 'adversary-champion', strength: 3, birthYear: 1420, deathYear: 1470 }],
  },
];

/** The same support-win shape in slot 0 (the conveyor's contested slot). */
const SLOT_ZERO_WINNER_ON_SUPPORT: readonly AttritionStack[] = [
  {
    side: 'player',
    slotIndex: 0,
    members: [{ cardId: 'player-champion', strength: 2, birthYear: 1400, deathYear: 1450 }],
  },
  {
    side: 'player',
    slotIndex: 1,
    members: [{ cardId: 'player-helper', strength: 3, birthYear: 1400, deathYear: 1470 }],
  },
  {
    side: 'adversary',
    slotIndex: 0,
    members: [{ cardId: 'adversary-champion', strength: 3, birthYear: 1420, deathYear: 1470 }],
  },
];

/** A decisive win: player base 3 beats adversary base 2, so the loser is removed. */
const DECISIVE_WIN: readonly AttritionStack[] = [
  {
    side: 'player',
    slotIndex: 2,
    members: [{ cardId: 'player-champion', strength: 3, birthYear: 1400, deathYear: 1450 }],
  },
  {
    side: 'adversary',
    slotIndex: 2,
    members: [{ cardId: 'adversary-champion', strength: 2, birthYear: 1420, deathYear: 1470 }],
  },
];

/** The surviving card of one side, with its (possibly reduced) strength. */
function strengthOf(board: LoopBoard, side: 'player' | 'adversary', cardId: string) {
  return board.cards.find((card) => card.side === side && card.cardId === cardId)?.strength;
}

describe('resolveImmediateFaceOffs — a lost champion is reduced, not removed (AC1–AC3)', () => {
  it('reduces the losing champion by the winner’s summed base strength', () => {
    const board = buildAttritionBoard(WINNER_ON_SUPPORT);
    const resolution = resolveImmediateFaceOffs(
      board,
      { side: 'player', slotIndex: 2 },
      ATTENUATION_ON,
    );

    expect(resolution.steps).toHaveLength(1);
    const step = resolution.steps[0]!;
    expect(step.loserAttenuation).toBeDefined();
    expect(step.loserAttenuation!.damage).toBe(2);
    expect(step.loserAttenuation!.loser).toBe('adversary');
    expect(step.removedCardIds).not.toContain('adversary-champion');
    expect(strengthOf(resolution.board, 'adversary', 'adversary-champion')).toBe(1);
  });

  it('removes the losing champion when the reduction takes it to zero', () => {
    const board = buildAttritionBoard(DECISIVE_WIN);
    const resolution = resolveImmediateFaceOffs(
      board,
      { side: 'player', slotIndex: 2 },
      ATTENUATION_ON,
    );
    const step = resolution.steps[0]!;

    expect(step.loserAttenuation!.absorbed).toEqual([
      expect.objectContaining({
        cardId: 'adversary-champion',
        strengthAfter: 0,
        removed: true,
      }),
    ]);
    expect(step.removedCardIds).toContain('adversary-champion');
    expect(strengthOf(resolution.board, 'adversary', 'adversary-champion')).toBeUndefined();
  });

  it('reports surviving reductions for the state fold to persist (AC7)', () => {
    const board = buildAttritionBoard(WINNER_ON_SUPPORT);
    const resolution = resolveImmediateFaceOffs(
      board,
      { side: 'player', slotIndex: 2 },
      ATTENUATION_ON,
    );
    const step = resolution.steps[0]!;

    expect(step.strengthReductions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          cardId: 'adversary-champion',
          side: 'adversary',
          slotIndex: 2,
          strengthBefore: 3,
          strengthAfter: 1,
        }),
      ]),
    );
  });
});

describe('resolveImmediateFaceOffs — parity with the shared resolver (AC1/AC6)', () => {
  it('produces the same loser-attenuation outcome as resolveBoardFaceOffs', () => {
    const board = buildAttritionBoard(WINNER_ON_SUPPORT);
    const immediate = resolveImmediateFaceOffs(
      board,
      { side: 'player', slotIndex: 2 },
      ATTENUATION_ON,
    ).steps[0]!.loserAttenuation!;
    const shared = resolveBoardFaceOffs(board, ATTENUATION_ON).faceOffs[0]!.loserAttenuation!;

    expect(immediate).toEqual(shared);
  });
});

describe('resolveImmediateFaceOffs — a surviving loser keeps the contest (AC4)', () => {
  it('does not shift slot 0 and keeps both reduced stacks there', () => {
    const board = buildAttritionBoard(SLOT_ZERO_WINNER_ON_SUPPORT);
    const resolution = resolveImmediateFaceOffs(
      board,
      { side: 'player', slotIndex: 0 },
      ATTENUATION_ON,
    );

    // The resolution runs exactly once: a surviving loser must not be re-resolved
    // by the slot-0 cascade.
    expect(resolution.steps).toHaveLength(1);
    const step = resolution.steps[0]!;
    expect(step.shifted).toBe(false);
    expect(step.bothCardVp).toBe(false);

    // Both stacks remain in slot 0: the winner at full strength, the loser at 1.
    expect(strengthOf(resolution.board, 'player', 'player-champion')).toBe(2);
    expect(strengthOf(resolution.board, 'adversary', 'adversary-champion')).toBe(1);
    expect(
      resolution.board.cards.find(
        (card) => card.side === 'adversary' && card.cardId === 'adversary-champion',
      )?.slotIndex,
    ).toBe(0);
  });

  it('drains the losing members to their discard pile under instantFaceOff', () => {
    const board = buildAttritionBoard(SLOT_ZERO_WINNER_ON_SUPPORT);
    const resolution = resolveImmediateFaceOffs(
      board,
      { side: 'player', slotIndex: 0 },
      { ...ATTENUATION_ON, mechanic: 'instantFaceOff' },
    );
    const step = resolution.steps[0]!;

    // Disposal names the loser explicitly, so the losing member still leaves for
    // its owner's discard pile even though attenuation reduced it.
    expect(step.disposals).toEqual(
      expect.arrayContaining([
        { cardId: 'adversary-champion', side: 'adversary', destination: 'discard' },
        { cardId: 'player-champion', side: 'player', destination: 'deck' },
      ]),
    );
    expect(strengthOf(resolution.board, 'adversary', 'adversary-champion')).toBeUndefined();
  });
});

describe('resolveImmediateFaceOffs — flag off restores the shipped aftermath (AC7)', () => {
  it('removes the whole losing stack and records no loser attenuation', () => {
    const board = buildAttritionBoard(WINNER_ON_SUPPORT);
    const resolution = resolveImmediateFaceOffs(
      board,
      { side: 'player', slotIndex: 2 },
      ATTENUATION_OFF,
    );
    const step = resolution.steps[0]!;

    expect(step.loserAttenuation).toBeUndefined();
    expect(step.removedCardIds).toContain('adversary-champion');
    expect(strengthOf(resolution.board, 'adversary', 'adversary-champion')).toBeUndefined();
  });
});

describe('resolveImmediateFaceOffs — seeded determinism (AC5)', () => {
  it('replays the same supporter absorption order for the same seed', () => {
    const board = buildAttritionBoard([
      {
        side: 'player',
        slotIndex: 2,
        members: [{ cardId: 'player-champion', strength: 5, birthYear: 1400, deathYear: 1450 }],
      },
      {
        side: 'adversary',
        slotIndex: 2,
        members: [{ cardId: 'adversary-champion', strength: 2, birthYear: 1420, deathYear: 1470 }],
      },
      {
        side: 'adversary',
        slotIndex: 1,
        members: [{ cardId: 'adversary-helper-left', strength: 3, birthYear: 1420, deathYear: 1475 }],
      },
      {
        side: 'adversary',
        slotIndex: 3,
        members: [{ cardId: 'adversary-helper-right', strength: 3, birthYear: 1420, deathYear: 1476 }],
      },
    ]);

    const resolve = (seed: number) =>
      resolveImmediateFaceOffs(
        board,
        { side: 'player', slotIndex: 2 },
        { ...ATTENUATION_ON, rng: createAttritionRng(seed, 2, 0) },
      ).steps[0]!.loserAttenuation!.absorbed.map((entry) => entry.cardId);

    expect(resolve(9)).toEqual(resolve(9));
  });
});
