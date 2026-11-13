/**
 * 1916: The Rising — **loser attenuation** in the shared face-off resolver
 * (RISE-0MW7VGD1X0024R2X; parent AC1–AC4, AC6, AC7).
 *
 * A lost face-off no longer removes every participating card. The losing side
 * absorbs a strength reduction equal to the **winning** side's summed base
 * strength — the mirror of the winner-pays attrition rule — applied to the
 * contested-slot stack first (weakest member first) and then to its contributing
 * supporters in seeded-random order. Only a card reduced to zero leaves play;
 * damage left once every participating card is exhausted is discarded.
 *
 * The arithmetic lives once, in {@link applyLoserAttenuation}, and the
 * end-of-board resolver reaches it through {@link resolveBoardFaceOffs}. The
 * immediate per-slot path shares the same resolver, so the two paths cannot
 * disagree about the numbers.
 *
 * Every board is built from {@link ./attritionFixtures} members with **explicit**
 * strengths and adult windows, so the arithmetic is pinned to worked examples
 * rather than to roster data. Attrition and the support sweep are pinned off in
 * the shared-helper specs so the loser-attenuation aftermath is the only change
 * under test; the flag-off baseline pins the shipped removal.
 *
 * @module tests/the-rising/TheRisingRules.loser-attenuation.test
 */

import { afterEach, describe, expect, it } from 'vitest';
import {
  createAttritionRng,
  resetFaceOffAttritionOverride,
} from '../../src/TheRisingAttrition';
import { resetFaceOffLoserAttenuationOverride } from '../../src/TheRisingLoserAttenuation';
import {
  applyLoserAttenuation,
  resolveBoardFaceOffs,
  type AttritionTargetMember,
  type LoserSupporterStack,
  type LoopBoard,
} from '../../src/TheRisingRules';
import { buildAttritionBoard, type AttritionStack } from './attritionFixtures';

afterEach(() => {
  resetFaceOffAttritionOverride();
  resetFaceOffLoserAttenuationOverride();
});

/** A single-member contested stack, as the helper's target members. */
function champion(
  cardId: string,
  side: 'player' | 'adversary',
  strength: number,
  stackIndex = 0,
): AttritionTargetMember {
  return { cardId, side, strength, stackIndex };
}

/** A supporter stack the loser's spill can reach. */
function supporter(
  side: 'player' | 'adversary',
  slotIndex: number,
  members: ReadonlyArray<{ cardId: string; strength: number }>,
): LoserSupporterStack {
  return {
    side,
    slotIndex,
    members: members.map((member, stackIndex) => ({
      cardId: member.cardId,
      side,
      strength: member.strength,
      stackIndex,
    })),
  };
}

/** The one face-off a single contested slot produces, with residue isolated. */
function onlyFaceOff(
  board: LoopBoard,
  options: { attrition?: boolean; loserAttenuation?: boolean; rng?: () => number } = {},
) {
  const resolution = resolveBoardFaceOffs(board, {
    attrition: options.attrition ?? false,
    loserAttenuation: options.loserAttenuation ?? true,
    ...(options.rng ? { rng: options.rng } : {}),
  });
  return { resolution };
}

/** A card's effective strength on the swept board, or `undefined` when removed. */
function sweptStrength(swept: LoopBoard, side: 'player' | 'adversary', cardId: string) {
  return swept.cards.find((card) => card.side === side && card.cardId === cardId)?.strength;
}

// ── AC2: reduction amount and the lost-side basis ───────────

describe('applyLoserAttenuation — the reduction amount and basis (AC2)', () => {
  it('absorbs the damage it is given and reports nothing for a non-positive amount', () => {
    const members = [champion('loser', 'adversary', 3)];
    expect(applyLoserAttenuation(members, 2, [], 0)).toEqual({ absorbed: [], discarded: 0 });
    expect(applyLoserAttenuation(members, 2, [], Number.NaN)).toEqual({
      absorbed: [],
      discarded: 0,
    });
    expect(applyLoserAttenuation(members, 2, [], Number.POSITIVE_INFINITY)).toEqual({
      absorbed: [],
      discarded: 0,
    });
  });

  it('absorbs weakest-first within the contested stack, removing at zero', () => {
    // contested [3, 2] (stackIndex 0=3, 1=2), damage 3: the strength-2 member
    // is weakest, so it takes 2 (removed) and the strength-3 member takes 1.
    const { absorbed } = applyLoserAttenuation(
      [champion('strong', 'adversary', 3, 0), champion('weak', 'adversary', 2, 1)],
      2,
      [],
      3,
    );

    expect(absorbed).toEqual([
      {
        cardId: 'weak',
        side: 'adversary',
        slotIndex: 2,
        stackIndex: 1,
        strengthBefore: 2,
        strengthAfter: 0,
        removed: true,
      },
      {
        cardId: 'strong',
        side: 'adversary',
        slotIndex: 2,
        stackIndex: 0,
        strengthBefore: 3,
        strengthAfter: 2,
        removed: false,
      },
    ]);
  });

  it('discards damage left after every participating card is exhausted (AC3)', () => {
    const { absorbed, discarded } = applyLoserAttenuation(
      [champion('loser', 'adversary', 1)],
      2,
      [supporter('adversary', 1, [{ cardId: 'helper', strength: 1 }])],
      5,
    );

    // Contested 1 → 0 (removed) and helper 1 → 0 (removed) eat 2 of the 5; the
    // remaining 3 never spills to a non-contributing card.
    expect(absorbed.map((entry) => entry.cardId)).toEqual(['loser', 'helper']);
    expect(absorbed.every((entry) => entry.removed)).toBe(true);
    expect(discarded).toBe(3);
  });
});

// ── AC3: contested-first then supporters in seeded-random order ──

describe('applyLoserAttenuation — absorption order (AC3)', () => {
  it('fully absorbs the contested stack before spilling to supporters', () => {
    const { absorbed } = applyLoserAttenuation(
      [champion('loser', 'adversary', 2)],
      3,
      [supporter('adversary', 2, [{ cardId: 'helper', strength: 3 }])],
      3,
    );

    // The contested stack eats 2 (removed); only then does 1 reach the helper.
    expect(absorbed).toEqual([
      {
        cardId: 'loser',
        side: 'adversary',
        slotIndex: 3,
        stackIndex: 0,
        strengthBefore: 2,
        strengthAfter: 0,
        removed: true,
      },
      expect.objectContaining({
        cardId: 'helper',
        slotIndex: 2,
        strengthBefore: 3,
        strengthAfter: 2,
        removed: false,
      }),
    ]);
  });

  it('is deterministic from the injected seed and varies with it (never Math.random)', () => {
    const run = (seed: number) =>
      applyLoserAttenuation(
        [champion('loser', 'adversary', 1)],
        2,
        [
          supporter('adversary', 1, [{ cardId: 'helper-a', strength: 3 }]),
          supporter('adversary', 3, [{ cardId: 'helper-b', strength: 3 }]),
        ],
        2,
        createAttritionRng(seed, 0, 0),
      );

    // Same seed → identical absorption order and strengths.
    expect(run(11)).toEqual(run(11));

    // Across many seeds the first (partially) absorbed helper is not always the
    // same stack: the supporter order really is drawn from the RNG.
    const firstHelpers = new Set(
      Array.from({ length: 24 }, (_, seed) => run(seed).absorbed[1]!.cardId),
    );
    expect(firstHelpers.size).toBeGreaterThan(1);
  });

  it('removes every participating card when the damage outlasts them all', () => {
    const { absorbed, discarded } = applyLoserAttenuation(
      [champion('loser', 'adversary', 2)],
      2,
      [
        supporter('adversary', 1, [{ cardId: 'helper-a', strength: 2 }]),
        supporter('adversary', 3, [{ cardId: 'helper-b', strength: 2 }]),
      ],
      6,
    );

    expect(absorbed.map((entry) => entry.cardId).sort()).toEqual([
      'helper-a',
      'helper-b',
      'loser',
    ]);
    expect(absorbed.every((entry) => entry.removed)).toBe(true);
    expect(discarded).toBe(0);
  });
});

// ── AC1/AC6/AC7: integration through resolveBoardFaceOffs ───

/**
 * Player base 2 wins **on support** (a strength-3 helper gives +2 → total 4)
 * against an adversary base 3 (total 3). The winner's base (2) is less than the
 * loser's base (3), so the losing champion **survives** at 1 — the case the
 * all-or-nothing removal used to destroy outright.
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

describe('resolveBoardFaceOffs — a lost champion is reduced, not removed (AC1/AC2/AC6)', () => {
  it('reduces the losing champion by the winner’s summed base strength', () => {
    const board = buildAttritionBoard(WINNER_ON_SUPPORT);
    const { resolution } = onlyFaceOff(board);
    const faceOff = resolution.faceOffs[0]!;

    // The winner won with total 4 (2 base + 2 support) but the damage is its
    // **base** strength, 2 — never the support bonus.
    expect(faceOff.loserAttenuation).toBeDefined();
    expect(faceOff.loserAttenuation!.damage).toBe(2);
    expect(faceOff.loserAttenuation!.loser).toBe('adversary');
    expect(faceOff.loserAttenuation!.discarded).toBe(0);

    // The losing champion survives at 3 − 2 = 1 and is NOT removed.
    expect(faceOff.loserAttenuation!.absorbed).toEqual([
      expect.objectContaining({
        cardId: 'adversary-champion',
        slotIndex: 2,
        strengthBefore: 3,
        strengthAfter: 1,
        removed: false,
      }),
    ]);
    expect(resolution.removedCardIds).not.toContain('adversary-champion');
    expect(sweptStrength(resolution.swept, 'adversary', 'adversary-champion')).toBe(1);
  });

  it('removes a losing champion the reduction takes to zero', () => {
    // Player base 3 beats adversary base 2: the damage (3) exceeds the loser's
    // whole strength, so it is reduced to zero and leaves play.
    const board = buildAttritionBoard([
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
    ]);
    const { resolution } = onlyFaceOff(board);
    const faceOff = resolution.faceOffs[0]!;

    expect(faceOff.loserAttenuation!.absorbed).toEqual([
      expect.objectContaining({
        cardId: 'adversary-champion',
        strengthBefore: 2,
        strengthAfter: 0,
        removed: true,
      }),
    ]);
    expect(resolution.removedCardIds).toContain('adversary-champion');
    expect(sweptStrength(resolution.swept, 'adversary', 'adversary-champion')).toBeUndefined();
  });

  it('persists a surviving reduced member’s strength on the swept board', () => {
    const board = buildAttritionBoard(WINNER_ON_SUPPORT);
    const { resolution } = onlyFaceOff(board);

    const survivor = resolution.swept.cards.find(
      (card) => card.side === 'adversary' && card.cardId === 'adversary-champion',
    );
    expect(survivor?.strength).toBe(1);
  });
});

describe('resolveBoardFaceOffs — supporters are reduced, not swept (AC4)', () => {
  it('spills the reduction into a contributing supporter instead of removing it', () => {
    // Player base 3 + strength-3 helper (+2) = 5 beats an adversary base 2 +
    // strength-3 helper (+2) = 4. The winner's base (3) removes the adversary
    // champion (2 → 0) and spills 1 into its supporter (3 → 2, surviving).
    const board = buildAttritionBoard([
      {
        side: 'player',
        slotIndex: 3,
        members: [{ cardId: 'player-champion', strength: 3, birthYear: 1400, deathYear: 1450 }],
      },
      {
        side: 'player',
        slotIndex: 4,
        members: [{ cardId: 'player-helper', strength: 3, birthYear: 1400, deathYear: 1470 }],
      },
      {
        side: 'adversary',
        slotIndex: 3,
        members: [{ cardId: 'adversary-champion', strength: 2, birthYear: 1420, deathYear: 1470 }],
      },
      {
        side: 'adversary',
        slotIndex: 2,
        members: [{ cardId: 'adversary-helper', strength: 3, birthYear: 1420, deathYear: 1475 }],
      },
    ]);
    const { resolution } = onlyFaceOff(board);
    const faceOff = resolution.faceOffs[0]!;

    expect(faceOff.loserAttenuation!.damage).toBe(3);
    expect(faceOff.loserAttenuation!.absorbed).toEqual([
      expect.objectContaining({ cardId: 'adversary-champion', strengthAfter: 0, removed: true }),
      expect.objectContaining({
        cardId: 'adversary-helper',
        slotIndex: 2,
        strengthBefore: 3,
        strengthAfter: 2,
        removed: false,
      }),
    ]);
    // The supporter is reduced, never swept: it is present at 3 on the board
    // before the resolution and survives at 2.
    expect(resolution.removedCardIds).not.toContain('adversary-helper');
    expect(sweptStrength(resolution.swept, 'adversary', 'adversary-helper')).toBe(2);
  });

  it('leaves supporters untouched when the contested stack absorbs the whole reduction', () => {
    // The contested stack (strength 3) absorbs the whole 2, so no damage
    // reaches the helper — proving the contested slot is served first.
    const { absorbed, discarded } = applyLoserAttenuation(
      [champion('loser', 'adversary', 3)],
      2,
      [supporter('adversary', 1, [{ cardId: 'helper', strength: 3 }])],
      2,
    );

    expect(absorbed).toEqual([
      expect.objectContaining({ cardId: 'loser', strengthAfter: 1, removed: false }),
    ]);
    expect(absorbed.map((entry) => entry.cardId)).not.toContain('helper');
    expect(discarded).toBe(0);
  });
});

// ── AC1/AC4: a wipe attenuates the losing side (does not destroy all) ──

describe('resolveBoardFaceOffs — a wiped winner still attenuates the losing side (AC1/AC4)', () => {
  /**
   * A genuine wipe with a strength-retaining helper on the losing side: the
   * player wins by support (base 2 + helper 3 → 4 total) against an adversary
   * champion 2 + a strength-1 helper (+1) = 3. The winner's base (2) is not
   * lower than the loser's base (2), so the winner pays 2 — its whole
   * strength — and is wiped out.
   *
   * The losing (adversary) side therefore keeps its contributing supporter:
   * the attenuation removes the contested champion (2 → 0) and leaves the
   * strength-1 helper untouched instead of sweeping every participating card.
   */
  const WIPE_ADVERSARY_HELPER: readonly AttritionStack[] = [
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
      members: [{ cardId: 'adversary-champion', strength: 2, birthYear: 1420, deathYear: 1470 }],
    },
    {
      side: 'adversary',
      slotIndex: 3,
      members: [{ cardId: 'adversary-helper', strength: 1, birthYear: 1420, deathYear: 1475 }],
    },
  ];

  /** Resolve the wipe shape with the shipped attrition + attenuation flags. */
  function resolveWipe() {
    return resolveBoardFaceOffs(buildAttritionBoard(WIPE_ADVERSARY_HELPER), {
      attrition: true,
      loserAttenuation: true,
    });
  }

  it('records the wipe and attenuates the losing side from the winner’s base strength', () => {
    const resolution = resolveWipe();
    const faceOff = resolution.faceOffs[0]!;

    // The winner could not survive its own win: the slot is a wipe…
    expect(faceOff.attrition).toMatchObject({ winner: 'player', wiped: true, damage: 2 });
    expect(resolution.wipedSlots).toEqual([2]);
    // …nobody scores and no winning death year is fed (the wipe is unchanged).
    expect(faceOff.playerVp).toBe(0);
    expect(faceOff.adversaryVp).toBe(0);
    expect(resolution.winningDeathYears).toEqual([]);
    // …and the losing side IS attenuated: the winner's base strength (2) is the
    // reduction, applied to the adversary's contested champion first.
    expect(faceOff.loserAttenuation).toBeDefined();
    expect(faceOff.loserAttenuation!.loser).toBe('adversary');
    expect(faceOff.loserAttenuation!.damage).toBe(2);
  });

  it('reduces the losing champion and supporter instead of destroying them', () => {
    const resolution = resolveWipe();
    const faceOff = resolution.faceOffs[0]!;

    // The adversary champion (2) absorbs the whole reduction and leaves; the
    // contributing supporter (1) is untouched — it must NOT be swept.
    expect(faceOff.loserAttenuation!.absorbed).toEqual([
      expect.objectContaining({
        cardId: 'adversary-champion',
        slotIndex: 2,
        strengthBefore: 2,
        strengthAfter: 0,
        removed: true,
      }),
    ]);
    expect(resolution.removedCardIds).not.toContain('adversary-helper');
    expect(sweptStrength(resolution.swept, 'adversary', 'adversary-helper')).toBe(1);
    // The player's own supporters were never touched either.
    expect(sweptStrength(resolution.swept, 'player', 'player-helper')).toBe(3);
  });

  it('keeps a strength-retaining losing champion on the board when the reduction cannot take it', () => {
    // The adversary champion (3) is reduced by the winner's base (2) to 1 and
    // keeps its place; it is NOT destroyed. Player 2 + helper 3 (+2) = 4 beats
    // adversary champion 3 = 3, and the winner pays 3 — at least its base 2 —
    // so the winner is wiped.
    const board = buildAttritionBoard([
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
    ]);
    const resolution = resolveBoardFaceOffs(board, { attrition: true, loserAttenuation: true });
    const faceOff = resolution.faceOffs[0]!;

    expect(faceOff.attrition).toMatchObject({ winner: 'player', wiped: true });
    expect(faceOff.loserAttenuation!.absorbed).toEqual([
      expect.objectContaining({
        cardId: 'adversary-champion',
        strengthBefore: 3,
        strengthAfter: 1,
        removed: false,
      }),
    ]);
    expect(resolution.removedCardIds).not.toContain('adversary-champion');
    expect(sweptStrength(resolution.swept, 'adversary', 'adversary-champion')).toBe(1);
  });

  it('keeps the shipped wipe (all participants destroyed) when the flag is off (AC5 pin)', () => {
    const resolution = resolveBoardFaceOffs(buildAttritionBoard(WIPE_ADVERSARY_HELPER), {
      attrition: true,
      loserAttenuation: false,
    });
    const faceOff = resolution.faceOffs[0]!;

    expect(faceOff.attrition).toMatchObject({ winner: 'player', wiped: true });
    expect(faceOff.loserAttenuation).toBeUndefined();
    // Legacy: the whole contested pair leaves and both sides' helpers are swept.
    expect(resolution.removedCardIds).toEqual(
      expect.arrayContaining([
        'player-champion',
        'adversary-champion',
        'player-helper',
        'adversary-helper',
      ]),
    );
    expect(resolution.swept.cards).toEqual([]);
  });
});

// ── AC5: the flag-off baseline (shipped removal + support sweep) ──

describe('resolveBoardFaceOffs — flag off restores the shipped aftermath (AC5)', () => {
  it('removes the whole losing stack and records no loser attenuation when off', () => {
    const board = buildAttritionBoard(WINNER_ON_SUPPORT);
    const { resolution } = onlyFaceOff(board, { loserAttenuation: false });
    const faceOff = resolution.faceOffs[0]!;

    expect(faceOff.loserAttenuation).toBeUndefined();
    // The legacy rule removes the whole losing stack, even though the leading
    // player base could have survived it.
    expect(resolution.removedCardIds).toContain('adversary-champion');
    expect(sweptStrength(resolution.swept, 'adversary', 'adversary-champion')).toBeUndefined();
  });

  it('keeps the winner-pays attrition compose when attenuation is on (AC4)', () => {
    // Player base 3 beats adversary base 2. Winner pays attrition (2), and the
    // loser is attenuated by the winner's base (3) → removed.
    const board = buildAttritionBoard([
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
    ]);
    const resolution = resolveBoardFaceOffs(board, {
      attrition: true,
      loserAttenuation: true,
    });
    const faceOff = resolution.faceOffs[0]!;

    // Winner still pays the loser's summed base strength…
    expect(faceOff.attrition!.damage).toBe(2);
    expect(faceOff.attrition!.absorbed).toEqual([
      expect.objectContaining({ cardId: 'player-champion', strengthAfter: 1, removed: false }),
    ]);
    // …and the loser still absorbs the winner's base strength.
    expect(faceOff.loserAttenuation!.damage).toBe(3);
    expect(faceOff.loserAttenuation!.absorbed).toEqual([
      expect.objectContaining({ cardId: 'adversary-champion', removed: true }),
    ]);
  });
});

// ── AC5/Assumption A5: ties keep the mutual-destruction removal ──

describe('resolveBoardFaceOffs — an exact tie is unchanged (A5)', () => {
  it('records no loser attenuation and removes both stacks on a tie', () => {
    const board = buildAttritionBoard([
      {
        side: 'player',
        slotIndex: 2,
        members: [{ cardId: 'player-tie', strength: 2, birthYear: 1400, deathYear: 1450 }],
      },
      {
        side: 'adversary',
        slotIndex: 2,
        members: [{ cardId: 'adversary-tie', strength: 2, birthYear: 1420, deathYear: 1470 }],
      },
    ]);
    const { resolution } = onlyFaceOff(board);
    const faceOff = resolution.faceOffs[0]!;

    expect(faceOff.tie).toBe(true);
    expect(faceOff.loserAttenuation).toBeUndefined();
    expect(resolution.tiedSlots).toEqual([2]);
    expect(resolution.removedCardIds).toEqual(
      expect.arrayContaining(['player-tie', 'adversary-tie']),
    );
  });
});

// ── AC8: seeded determinism through the resolver ────────────

describe('resolveBoardFaceOffs — seeded determinism (AC6/AC8)', () => {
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

    const resolve = (seed: number) => {
      const { resolution } = onlyFaceOff(board, { rng: createAttritionRng(seed, 2, 0) });
      return resolution.faceOffs[0]!.loserAttenuation!.absorbed.map((entry) => entry.cardId);
    };

    expect(resolve(7)).toEqual(resolve(7));
  });
});
