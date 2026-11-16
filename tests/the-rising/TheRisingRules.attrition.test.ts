/**
 * 1916: The Rising — face-off **attrition** arithmetic in the shared resolver
 * (RISE-0MVXY8HA1006M5P8; parent RISE-0MVWWBT8Y009FMZ6 AC2–AC6).
 *
 * The attrition ruleset changes only the **aftermath** of a won contest: under
 * the build-time flag (`getFaceOffAttrition()`, overridable through
 * `options.attrition`) the winning stack absorbs damage equal to the losing
 * stack's **summed base strength**, weakest member first, a member reduced to
 * zero leaving play, and a winner whose whole strength is absorbed wiped out in
 * a mutual destruction. The arithmetic lives **once**, in
 * `resolveBoardFaceOffs` + `applyAttritionDamage`, so the immediate per-slot
 * path, the slot-0 both-card/shift cascade and any legacy full-board caller
 * inherit the same numbers (AC6) — the parity suite asserts that on the board
 * the immediate path returns, not just on the record.
 *
 * Every board here is built from {@link ./attritionFixtures} members with
 * **explicit** strengths and adult windows, so the arithmetic is pinned to the
 * item's own worked examples rather than to roster data.
 *
 * @module tests/the-rising/TheRisingRules.attrition.test
 */

import { afterEach, describe, expect, it } from 'vitest';
import {
  createAttritionRng,
  deriveAttritionSeed,
  resetFaceOffAttritionOverride,
  setFaceOffAttritionOverride,
} from '../../src/TheRisingAttrition';
import {
  FACE_OFF_VP_PER_STRENGTH,
  applyAttritionDamage,
  resolveBoardFaceOffs,
  resolveImmediateFaceOffs,
  type AttritionAbsorption,
  type LoopBoard,
} from '../../src/TheRisingRules';
import { buildAttritionBoard, type AttritionStack } from './attritionFixtures';
import { pinLegacyAttrition } from './attritionConditioning';
import { pinLegacySupportSweep } from './supportSweepConditioning';
import { pinLegacyLoserAttenuation } from './loserAttenuationConditioning';
import { pinLegacySlotZeroShift } from './slot0ShiftConditioning';

// The support-sweep flag is pinned **off** for the whole file: these specs
// pin the shipped attrition arithmetic, including the supported wipe whose
// flanking helpers must survive (a sweep-ruleset removal would otherwise
// change the survivor sets they assert) — RISE-0MW3FPKKY004YDPM.
pinLegacySupportSweep();
pinLegacyAttrition();
pinLegacyLoserAttenuation();
pinLegacySlotZeroShift();

afterEach(() => {
  resetFaceOffAttritionOverride();
});

// ── Fixture boards ──────────────────────────────────────────

/** A one-member player stack and a one-member adversary stack in slot 2. */
function duel(
  playerStrength: number,
  adversaryStrength: number,
  slotIndex = 2,
): LoopBoard {
  return buildAttritionBoard([
    {
      side: 'player',
      slotIndex,
      members: [
        { cardId: 'player-champion', strength: playerStrength, birthYear: 1400, deathYear: 1450 },
      ],
    },
    {
      side: 'adversary',
      slotIndex,
      members: [
        { cardId: 'adversary-champion', strength: adversaryStrength, birthYear: 1420, deathYear: 1470 },
      ],
    },
  ]);
}

/** Item worked example 1: a strength-3 spirit meets a strength-2 adversary. */
const WORKED_EXAMPLE_ONE: readonly AttritionStack[] = [
  {
    side: 'player',
    slotIndex: 2,
    members: [{ cardId: 'strength-3-spirit', strength: 3, birthYear: 1400, deathYear: 1450 }],
  },
  {
    side: 'adversary',
    slotIndex: 2,
    members: [{ cardId: 'strength-2-adversary', strength: 2, birthYear: 1420, deathYear: 1470 }],
  },
];

/** Item worked example 2: an adversary stack of 3 + 2 beats a spirit of 3. */
const WORKED_EXAMPLE_TWO: readonly AttritionStack[] = [
  {
    side: 'player',
    slotIndex: 2,
    members: [{ cardId: 'strength-3-spirit', strength: 3, birthYear: 1400, deathYear: 1450 }],
  },
  {
    side: 'adversary',
    slotIndex: 2,
    members: [
      { cardId: 'adversary-three', strength: 3, birthYear: 1400, deathYear: 1450 },
      { cardId: 'adversary-two', strength: 2, birthYear: 1420, deathYear: 1470 },
    ],
  },
];

/**
 * The support case: the **loser** is supported (its total is 2, its base 1), so
 * the winner's damage must be 1 — the bonus never adds to the damage.
 */
const LOSER_SUPPORTED: readonly AttritionStack[] = [
  {
    side: 'player',
    slotIndex: 3,
    members: [{ cardId: 'player-three', strength: 3, birthYear: 1400, deathYear: 1450 }],
  },
  {
    side: 'adversary',
    slotIndex: 3,
    members: [{ cardId: 'adversary-one', strength: 1, birthYear: 1420, deathYear: 1470 }],
  },
  {
    side: 'adversary',
    slotIndex: 4,
    members: [{ cardId: 'adversary-helper', strength: 2, birthYear: 1420, deathYear: 1475 }],
  },
];

/**
 * The mirrored case: the **winner** is supported, so its own bonus lifts its
 * total — but the damage it pays is still the loser's summed base strength.
 */
const WINNER_SUPPORTED: readonly AttritionStack[] = [
  {
    side: 'player',
    slotIndex: 3,
    members: [{ cardId: 'player-two', strength: 2, birthYear: 1400, deathYear: 1450 }],
  },
  {
    side: 'player',
    slotIndex: 4,
    members: [{ cardId: 'player-helper', strength: 2, birthYear: 1400, deathYear: 1470 }],
  },
  {
    side: 'adversary',
    slotIndex: 3,
    members: [{ cardId: 'adversary-two', strength: 2, birthYear: 1420, deathYear: 1470 }],
  },
];

/** Weakest-first with a remainder: the winner absorbs 4 across a 3 + 2 stack. */
const WEAKEST_FIRST: readonly AttritionStack[] = [
  {
    side: 'player',
    slotIndex: 2,
    members: [
      { cardId: 'player-three', strength: 3, birthYear: 1400, deathYear: 1450 },
      { cardId: 'player-two', strength: 2, birthYear: 1420, deathYear: 1475 },
    ],
  },
  {
    side: 'adversary',
    slotIndex: 2,
    members: [
      { cardId: 'adversary-two-a', strength: 2, birthYear: 1420, deathYear: 1470 },
      { cardId: 'adversary-two-b', strength: 2, birthYear: 1420, deathYear: 1471 },
    ],
  },
];

/** Equal-strength members: damage 2 must choose one of two strength-2 members. */
const EQUAL_STRENGTH: readonly AttritionStack[] = [
  {
    side: 'player',
    slotIndex: 2,
    members: [
      { cardId: 'player-twin-a', strength: 2, birthYear: 1400, deathYear: 1450 },
      { cardId: 'player-twin-b', strength: 2, birthYear: 1420, deathYear: 1475 },
    ],
  },
  {
    side: 'adversary',
    slotIndex: 2,
    members: [
      { cardId: 'adversary-two', strength: 2, birthYear: 1420, deathYear: 1470 },
    ],
  },
];

/**
 * The wipe: a supported strength-1 champion (total 3) beats a strength-2 rival,
 * so the damage (2) is at least its whole strength (1) — mutual destruction,
 * even though a support bonus "helped" it win.
 */
const WIPE: readonly AttritionStack[] = [
  {
    side: 'player',
    slotIndex: 2,
    members: [{ cardId: 'wipe-champion', strength: 1, birthYear: 1400, deathYear: 1450 }],
  },
  {
    side: 'player',
    slotIndex: 1,
    members: [{ cardId: 'wipe-helper-left', strength: 3, birthYear: 1400, deathYear: 1470 }],
  },
  {
    side: 'player',
    slotIndex: 3,
    members: [{ cardId: 'wipe-helper-right', strength: 3, birthYear: 1400, deathYear: 1470 }],
  },
  {
    side: 'adversary',
    slotIndex: 2,
    members: [{ cardId: 'wipe-rival', strength: 2, birthYear: 1420, deathYear: 1470 }],
  },
];

/** The exact-strength tie the wipe must remain distinguishable from. */
const EXACT_TIE: readonly AttritionStack[] = [
  {
    side: 'player',
    slotIndex: 2,
    members: [{ cardId: 'tie-player', strength: 2, birthYear: 1400, deathYear: 1450 }],
  },
  {
    side: 'adversary',
    slotIndex: 2,
    members: [{ cardId: 'tie-adversary', strength: 2, birthYear: 1420, deathYear: 1470 }],
  },
];

/** The single slot battle of a one-slot board. */
function onlyFaceOff(board: LoopBoard, attrition: boolean) {
  const resolution = resolveBoardFaceOffs(board, { attrition });
  expect(resolution.faceOffs).toHaveLength(1);
  return { resolution, faceOff: resolution.faceOffs[0]! };
}

/** The surviving cards of one slot and side, with their (possibly reduced) strength. */
function survivors(
  board: LoopBoard,
  side: 'player' | 'adversary',
  slotIndex: number,
): string[] {
  return board.cards
    .filter((card) => card.side === side && card.slotIndex === slotIndex)
    .map((card) => `${card.cardId}:${card.strength}`);
}

// ── AC2: the winner pays the loser's summed base strength ───

describe('resolveBoardFaceOffs — attrition damage (AC2)', () => {
  it('reproduces worked example 1: strength 3 beats strength 2 and becomes 1', () => {
    const { resolution, faceOff } = onlyFaceOff(buildAttritionBoard(WORKED_EXAMPLE_ONE), true);

    expect(faceOff.outcome).toBe('player');
    expect(faceOff.attrition).toEqual({
      damage: 2,
      winner: 'player',
      wiped: false,
      absorbed: [
        {
          cardId: 'strength-3-spirit',
          side: 'player',
          stackIndex: 0,
          strengthBefore: 3,
          strengthAfter: 1,
          removed: false,
        },
      ],
    });
    // The board that leaves the resolver carries the reduced strength (AC3).
    expect(survivors(resolution.swept, 'player', 2)).toEqual(['strength-3-spirit:1']);
    expect(survivors(resolution.swept, 'adversary', 2)).toEqual([]);
    // VP is unchanged by attrition: the losing stack's summed base strength.
    expect(faceOff.playerVp).toBe(2 * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.playerVpGained).toBe(2 * FACE_OFF_VP_PER_STRENGTH);
  });

  it('reproduces worked example 2: 3 + 2 beats 3, the 2 is removed and the 3 becomes 2', () => {
    const { resolution, faceOff } = onlyFaceOff(buildAttritionBoard(WORKED_EXAMPLE_TWO), true);

    expect(faceOff.outcome).toBe('adversary');
    expect(faceOff.attrition?.damage).toBe(3);
    expect(faceOff.attrition?.winner).toBe('adversary');
    expect(faceOff.attrition?.wiped).toBe(false);
    // Weakest first: the strength-2 member absorbs its whole strength and is
    // removed; the strength-3 member then absorbs the remaining 1.
    expect(faceOff.attrition?.absorbed).toEqual([
      {
        cardId: 'adversary-two',
        side: 'adversary',
        stackIndex: 1,
        strengthBefore: 2,
        strengthAfter: 0,
        removed: true,
      },
      {
        cardId: 'adversary-three',
        side: 'adversary',
        stackIndex: 0,
        strengthBefore: 3,
        strengthAfter: 2,
        removed: false,
      },
    ]);
    expect(survivors(resolution.swept, 'adversary', 2)).toEqual(['adversary-three:2']);
    expect(survivors(resolution.swept, 'player', 2)).toEqual([]);
    expect(faceOff.adversaryVp).toBe(3 * FACE_OFF_VP_PER_STRENGTH);
  });

  it('never adds the loser’s support bonus to the damage', () => {
    const { faceOff } = onlyFaceOff(buildAttritionBoard(LOSER_SUPPORTED), true);

    // The loser's total is base 1 + support 1 = 2, but the damage is its base 1.
    expect(faceOff.adversaryBaseStrength).toBe(1);
    expect(faceOff.adversarySupport.bonus).toBe(1);
    expect(faceOff.adversaryTotal).toBe(2);
    expect(faceOff.attrition?.damage).toBe(1);
    expect(faceOff.attrition?.absorbed).toEqual([
      {
        cardId: 'player-three',
        side: 'player',
        stackIndex: 0,
        strengthBefore: 3,
        strengthAfter: 2,
        removed: false,
      },
    ]);
  });

  it('pays the same damage when the winner itself is supported', () => {
    const { faceOff } = onlyFaceOff(buildAttritionBoard(WINNER_SUPPORTED), true);

    // The winner's bonus lifted its total to 3, but the loser's summed base
    // strength (2) is still the damage.
    expect(faceOff.playerSupport.bonus).toBe(1);
    expect(faceOff.playerTotal).toBe(3);
    expect(faceOff.attrition?.damage).toBe(2);
    expect(faceOff.attrition?.absorbed.map((entry) => [entry.cardId, entry.strengthAfter])).toEqual([
      ['player-two', 0],
    ]);
  });
});

// ── AC3: weakest first, removal at zero ─────────────────────

describe('resolveBoardFaceOffs — weakest-first absorption and removal at zero (AC3)', () => {
  it('absorbs from the weakest member upward and removes a member reduced to zero', () => {
    const { resolution, faceOff } = onlyFaceOff(buildAttritionBoard(WEAKEST_FIRST), true);

    // Damage 4 across a 3 + 2 stack: the 2 absorbs 2 and leaves, the 3 absorbs
    // the remaining 2 and survives at 1.
    expect(faceOff.attrition?.damage).toBe(4);
    expect(faceOff.attrition?.absorbed.map((entry) => entry.cardId)).toEqual([
      'player-two',
      'player-three',
    ]);
    expect(
      faceOff.attrition?.absorbed.map((entry) => [
        entry.strengthBefore,
        entry.strengthAfter,
        entry.removed,
      ]),
    ).toEqual([
      [2, 0, true],
      [3, 1, false],
    ]);
    // Only the surviving member is left on the board, at its reduced strength.
    expect(survivors(resolution.swept, 'player', 2)).toEqual(['player-three:1']);
  });

  it('keeps the remainder of the damage on the next-weakest member', () => {
    const { faceOff } = onlyFaceOff(duel(3, 1), true);

    expect(faceOff.attrition?.absorbed).toEqual([
      {
        cardId: 'player-champion',
        side: 'player',
        stackIndex: 0,
        strengthBefore: 3,
        strengthAfter: 2,
        removed: false,
      },
    ]);
  });

  it('does not absorb more than the winner’s whole stack (a wipe records every member at zero)', () => {
    const { faceOff } = onlyFaceOff(buildAttritionBoard(WIPE), true);

    expect(faceOff.attrition?.absorbed).toEqual([
      {
        cardId: 'wipe-champion',
        side: 'player',
        stackIndex: 0,
        strengthBefore: 1,
        strengthAfter: 0,
        removed: true,
      },
    ]);
  });
});

// ── AC4: the equal-strength tie-break is seeded ─────────────

describe('resolveBoardFaceOffs — seeded equal-strength tie-break (AC4)', () => {
  it('chooses the same equal-strength absorber twice for the same seed', () => {
    const board = buildAttritionBoard(EQUAL_STRENGTH);
    const run = () =>
      resolveBoardFaceOffs(board, {
        attrition: true,
        rng: createAttritionRng(11, 2),
      }).faceOffs[0]!.attrition!.absorbed;

    const first = run();
    expect(run()).toEqual(first);
    expect(first).toHaveLength(1);
  });

  it('draws different equal-strength absorbers for different seeds', () => {
    const board = buildAttritionBoard(EQUAL_STRENGTH);
    const chosen = new Set<string>();
    for (let seed = 0; seed < 24; seed += 1) {
      const faceOff = resolveBoardFaceOffs(board, {
        attrition: true,
        rng: createAttritionRng(seed, 2),
      }).faceOffs[0]!;
      expect(faceOff.attrition?.absorbed).toHaveLength(1);
      chosen.add(faceOff.attrition!.absorbed[0]!.cardId);
    }
    // Both twins are reachable: the tie-break is genuinely a choice, not a
    // silent "first member wins" rule.
    expect([...chosen].sort()).toEqual(['player-twin-a', 'player-twin-b']);
  });

  it('derives a reproducible RNG from the session seed, slot and step', () => {
    expect(deriveAttritionSeed(7, 2, 0)).toBe(deriveAttritionSeed(7, 2, 0));
    expect(deriveAttritionSeed(7, 2, 0)).not.toBe(deriveAttritionSeed(8, 2, 0));
    expect(deriveAttritionSeed(7, 2, 0)).not.toBe(deriveAttritionSeed(7, 3, 0));
    expect(deriveAttritionSeed(7, 2, 0)).not.toBe(deriveAttritionSeed(7, 2, 1));

    const first = createAttritionRng(7, 2, 0);
    const second = createAttritionRng(7, 2, 0);
    const sequence = [first(), first(), first()];
    expect([second(), second(), second()]).toEqual(sequence);
    // A value in the documented `[0, 1)` range, never `Math.random()`.
    for (const value of sequence) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('is total: no damage, or no members, absorbs nothing', () => {
    const members = [
      { cardId: 'a', side: 'player' as const, strength: 2, stackIndex: 0 },
      { cardId: 'b', side: 'player' as const, strength: 2, stackIndex: 1 },
    ];
    expect(applyAttritionDamage(members, 0, () => 0)).toEqual([]);
    expect(applyAttritionDamage(members, -3, () => 0)).toEqual([]);
    expect(applyAttritionDamage([], 4, () => 0)).toEqual([]);
    expect(applyAttritionDamage(members, Number.NaN, () => 0)).toEqual([]);
  });

  it('is pure: it never mutates the members it reads', () => {
    const members = [
      { cardId: 'a', side: 'player' as const, strength: 3, stackIndex: 0 },
      { cardId: 'b', side: 'player' as const, strength: 2, stackIndex: 1 },
    ];
    const snapshot = members.map((member) => ({ ...member }));

    applyAttritionDamage(members, 4, createAttritionRng(1, 0));

    expect(members).toEqual(snapshot);
  });
});

// ── AC5 (arithmetic half): a wiped winner is a mutual destruction ──

describe('resolveBoardFaceOffs — a wiped winner is a mutual destruction (AC5)', () => {
  it('removes both stacks, scores nobody and reports no winning death year', () => {
    const { resolution, faceOff } = onlyFaceOff(buildAttritionBoard(WIPE), true);

    // The player won the totals (1 + 2 support = 3 vs 2) but could not absorb
    // the damage (2) with a one-strength stack.
    expect(faceOff.outcome).toBe('tie');
    expect(faceOff.tie).toBe(true);
    expect(faceOff.winner).toBeNull();
    expect(faceOff.loser).toBeNull();
    expect(faceOff.loserCardId).toBeNull();
    expect(faceOff.playerVp).toBe(0);
    expect(faceOff.adversaryVp).toBe(0);
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.adversaryVpGained).toBe(0);
    expect(resolution.winners).toEqual([null]);
    expect(resolution.winningDeathYears).toEqual([]);
    // Both stacks leave; the supporting helpers are untouched (they never
    // fight in this slot).
    expect(survivors(resolution.swept, 'player', 2)).toEqual([]);
    expect(survivors(resolution.swept, 'adversary', 2)).toEqual([]);
    expect(survivors(resolution.swept, 'player', 1)).toEqual(['wipe-helper-left:3']);
    expect(survivors(resolution.swept, 'player', 3)).toEqual(['wipe-helper-right:3']);
  });

  it('lists the slot as an attrition wipe, separately from an exact tie', () => {
    const wipe = onlyFaceOff(buildAttritionBoard(WIPE), true).resolution;
    expect(wipe.wipedSlots).toEqual([2]);
    expect(wipe.tiedSlots).toEqual([]);

    const exactTie = onlyFaceOff(buildAttritionBoard(EXACT_TIE), true).resolution;
    expect(exactTie.wipedSlots).toEqual([]);
    expect(exactTie.tiedSlots).toEqual([2]);
    expect(exactTie.faceOffs[0]?.attrition).toBeUndefined();
  });

  it('records which side was wiped and the damage it could not absorb', () => {
    const { faceOff } = onlyFaceOff(buildAttritionBoard(WIPE), true);

    expect(faceOff.attrition).toEqual({
      damage: 2,
      winner: 'player',
      wiped: true,
      absorbed: [
        {
          cardId: 'wipe-champion',
          side: 'player',
          stackIndex: 0,
          strengthBefore: 1,
          strengthAfter: 0,
          removed: true,
        },
      ],
    });
  });
});

// ── Flag off: the shipped resolution is unchanged ──────────

describe('resolveBoardFaceOffs — the attrition flag (regression pin)', () => {
  it('leaves the winning stack untouched when the flag is off', () => {
    setFaceOffAttritionOverride(false);
    const { resolution, faceOff } = onlyFaceOff(buildAttritionBoard(WORKED_EXAMPLE_ONE), false);

    expect('attrition' in faceOff).toBe(false);
    expect(faceOff.playerStrength).toBe(3);
    expect(survivors(resolution.swept, 'player', 2)).toEqual(['strength-3-spirit:3']);
    expect(resolution.wipedSlots).toEqual([]);
    expect(resolution.tiedSlots).toEqual([]);
  });

  it('defaults to the build-time flag: the override decides when no option is passed', () => {
    const board = buildAttritionBoard(WORKED_EXAMPLE_ONE);

    setFaceOffAttritionOverride(true);
    expect(resolveBoardFaceOffs(board).faceOffs[0]?.attrition?.damage).toBe(2);

    setFaceOffAttritionOverride(false);
    expect(resolveBoardFaceOffs(board).faceOffs[0]?.attrition).toBeUndefined();
  });

  it('honours an explicit options.attrition either way', () => {
    const board = buildAttritionBoard(WORKED_EXAMPLE_ONE);

    setFaceOffAttritionOverride(false);
    expect(resolveBoardFaceOffs(board, { attrition: true }).faceOffs[0]?.attrition?.damage).toBe(2);

    setFaceOffAttritionOverride(true);
    expect(resolveBoardFaceOffs(board, { attrition: false }).faceOffs[0]?.attrition).toBeUndefined();
  });

  it('resolves identically with the flag off and with an explicit off override', () => {
    setFaceOffAttritionOverride(false);
    const board = buildAttritionBoard(WORKED_EXAMPLE_TWO);

    expect(resolveBoardFaceOffs(board, { attrition: false })).toEqual(resolveBoardFaceOffs(board));
  });

  it('keeps the winner on the board when the flag is off, even on a wipe-shaped board', () => {
    const { resolution } = onlyFaceOff(buildAttritionBoard(WIPE), false);

    expect(survivors(resolution.swept, 'player', 2)).toEqual(['wipe-champion:1']);
    expect(survivors(resolution.swept, 'adversary', 2)).toEqual([]);
  });
});

// ── AC6: the arithmetic is shared with the immediate path ──

describe('resolveImmediateFaceOffs — the immediate path inherits the shared arithmetic (AC6)', () => {
  it('damages the winning stack and leaves it on the board with the reduced strength', () => {
    const board = buildAttritionBoard(WORKED_EXAMPLE_ONE);
    const shared = resolveBoardFaceOffs(board, { attrition: true }).faceOffs[0]!;

    const immediate = resolveImmediateFaceOffs(
      board,
      { side: 'player', slotIndex: 2 },
      { attrition: true, mechanic: 'progressiveFaceOff' },
    );

    expect(immediate.steps).toHaveLength(1);
    const step = immediate.steps[0]!;
    // The step reports the same contest the shared resolver decided.
    expect(step.playerBaseStrength).toBe(shared.playerBaseStrength);
    expect(step.adversaryBaseStrength).toBe(shared.adversaryBaseStrength);
    expect(step.outcome).toBe(shared.outcome);
    expect(step.playerVp).toBe(shared.playerVp);
    // The board the immediate path returns carries the damage.
    expect(survivors(immediate.board, 'player', 2)).toEqual(['strength-3-spirit:1']);
    expect(survivors(immediate.board, 'adversary', 2)).toEqual([]);
  });

  it('removes a winning member the damage took to zero from the immediate board', () => {
    const board = buildAttritionBoard(WEAKEST_FIRST);
    const immediate = resolveImmediateFaceOffs(
      board,
      { side: 'player', slotIndex: 2 },
      { attrition: true, mechanic: 'progressiveFaceOff' },
    );

    // The strength-2 member absorbed its whole strength and leaves; the
    // strength-3 member survives at 1.
    expect(immediate.steps[0]?.removedCardIds).toEqual([
      'adversary-two-a',
      'adversary-two-b',
      'player-two',
    ]);
    expect(survivors(immediate.board, 'player', 2)).toEqual(['player-three:1']);
  });

  it('treats a wiped slot-0 win as a tie-equivalent: no VP, both stacks gone, still shifts', () => {
    // Slot 0 is the wipe slot; slot 1 holds an unrelated card so the shift is
    // observable (slot 1 → slot 0).
    const wipeStacks: readonly AttritionStack[] = WIPE.map((stack) =>
      stack.slotIndex === 2 ? { ...stack, slotIndex: 0 } : stack,
    );
    const board = buildAttritionBoard([
      ...wipeStacks,
      {
        side: 'player',
        slotIndex: 4,
        members: [{ cardId: 'unrelated', strength: 1, birthYear: 1400, deathYear: 1450 }],
      },
    ]);

    const immediate = resolveImmediateFaceOffs(
      board,
      { side: 'player', slotIndex: 0 },
      { attrition: true, mechanic: 'progressiveFaceOff' },
    );

    const step = immediate.steps[0]!;
    expect(step.outcome).toBe('tie');
    expect(step.playerVp).toBe(0);
    expect(step.adversaryVp).toBe(0);
    expect(step.bothCardVp).toBe(false);
    expect(step.ownStrengthVp).toBe(0);
    expect(step.shifted).toBe(true);
    // The wipes at slot 0 leave it empty; the surviving neighbour shifts in.
    expect(survivors(immediate.board, 'player', 0)).toEqual(['wipe-helper-left:3']);
    expect(survivors(immediate.board, 'adversary', 0)).toEqual([]);
    // The unrelated slot-4 card shifted one slot towards the present.
    expect(survivors(immediate.board, 'player', 3)).toEqual(['unrelated:1']);
  });

  it('reads a shifted stack’s already-reduced strength in a cascade step', () => {
    // Slot 0 resolves and shifts; the stack that lands in slot 0 declares a
    // member at the reduced strength an earlier attrition step would have left
    // (a 3 reduced to 1). The cascade must read the board, not re-derive it.
    const board = buildAttritionBoard([
      {
        side: 'player',
        slotIndex: 0,
        members: [{ cardId: 'slot0-player', strength: 2, birthYear: 1400, deathYear: 1450 }],
      },
      {
        side: 'adversary',
        slotIndex: 0,
        members: [{ cardId: 'slot0-adversary', strength: 2, birthYear: 1420, deathYear: 1470 }],
      },
      {
        side: 'player',
        slotIndex: 1,
        members: [
          { cardId: 'damaged-member', strength: 1, birthYear: 1480, deathYear: 1530 },
          { cardId: 'healthy-member', strength: 2, birthYear: 1480, deathYear: 1530 },
        ],
      },
      {
        side: 'adversary',
        slotIndex: 1,
        members: [{ cardId: 'cascade-rival', strength: 2, birthYear: 1480, deathYear: 1520 }],
      },
    ]);

    const rng = createAttritionRng(3, 0);
    const immediate = resolveImmediateFaceOffs(
      board,
      { side: 'player', slotIndex: 0 },
      { attrition: true, mechanic: 'progressiveFaceOff', rng },
    );

    expect(immediate.steps).toHaveLength(2);
    // Slot 0 was an exact tie, so both stacks left and the row shifted.
    expect(immediate.steps[0]!.outcome).toBe('tie');
    const cascade = immediate.steps[1]!;
    // The shifted stack fought at 1 + 2 = 3, not at an invented 3 + 2 = 5.
    expect(cascade.slotIndex).toBe(0);
    expect(cascade.playerBaseStrength).toBe(3);
    expect(cascade.adversaryBaseStrength).toBe(2);
    expect(cascade.outcome).toBe('player');
    // Damage 2 absorbs the (already reduced) strength-1 member first.
    const shiftedFaceOff = resolveBoardFaceOffs(
      {
        cards: [
          {
            cardId: 'damaged-member',
            side: 'player',
            slotIndex: 0,
            stackIndex: 0,
            strength: 1,
            birthYear: 1480,
            deathYear: 1530,
          },
          {
            cardId: 'healthy-member',
            side: 'player',
            slotIndex: 0,
            stackIndex: 1,
            strength: 2,
            birthYear: 1480,
            deathYear: 1530,
          },
          {
            cardId: 'cascade-rival',
            side: 'adversary',
            slotIndex: 0,
            stackIndex: 0,
            strength: 2,
            birthYear: 1480,
            deathYear: 1520,
          },
        ],
      },
      { attrition: true },
    ).faceOffs[0]!;
    expect(shiftedFaceOff.attrition?.damage).toBe(2);
    // The cascade's winner survives attrition, so it holds slot 0 and takes no
    // both-card award: its VP is exactly the shared resolver's losing-stack VP.
    expect(cascade.playerVp).toBe(shiftedFaceOff.playerVp);
  });

  it('resolves the same immediate sequence identically twice for the same seed', () => {
    const board = buildAttritionBoard(EQUAL_STRENGTH);
    const run = (): unknown =>
      resolveImmediateFaceOffs(
        board,
        { side: 'player', slotIndex: 2 },
        { attrition: true, mechanic: 'instantFaceOff', rng: createAttritionRng(5, 2) },
      );

    expect(run()).toEqual(run());
  });

  it('leaves the immediate board untouched when the flag is off', () => {
    const board = buildAttritionBoard(WORKED_EXAMPLE_ONE);
    const immediate = resolveImmediateFaceOffs(
      board,
      { side: 'player', slotIndex: 2 },
      { attrition: false, mechanic: 'progressiveFaceOff' },
    );

    expect(survivors(immediate.board, 'player', 2)).toEqual(['strength-3-spirit:3']);
    expect(survivors(immediate.board, 'adversary', 2)).toEqual([]);
  });
});

// ── Slot-0 survivor parity (RISE-0MW6MIT3K006ODLN) ───────────
//
// The shared resolver already decides a slot-0 contest correctly (winner 3
// absorbs 1 and stays at 2); the immediate path used to discard that and clear
// both stacks because a slot-0 resolution always shifted. These specs pin that
// the immediate path now reuses the shared aftermath and removes only the
// losing stack when the winner survives.

describe('resolveImmediateFaceOffs — a slot-0 survivor reuses the shared aftermath (RISE-0MW6MIT3K006ODLN)', () => {
  /** The producer's worked example at slot 0: strength 1 loses to strength 3. */
  const SLOT_ZERO_EXAMPLE: readonly AttritionStack[] = [
    {
      side: 'player',
      slotIndex: 0,
      members: [
        { cardId: 'strength-1-spirit', strength: 1, birthYear: 1400, deathYear: 1450 },
      ],
    },
    {
      side: 'adversary',
      slotIndex: 0,
      members: [
        { cardId: 'strength-3-adversary', strength: 3, birthYear: 1420, deathYear: 1470 },
      ],
    },
  ];

  it('reports the shared aftermath and removes only the losing stack', () => {
    const board = buildAttritionBoard(SLOT_ZERO_EXAMPLE);
    const sharedResolution = resolveBoardFaceOffs(board, { attrition: true });
    const shared = sharedResolution.faceOffs[0]!;

    const immediate = resolveImmediateFaceOffs(
      board,
      { side: 'player', slotIndex: 0 },
      { attrition: true, mechanic: 'progressiveFaceOff' },
    );
    const step = immediate.steps[0]!;

    // The same damage, winner and absorption order the shared resolver decided.
    expect(step.attrition).toEqual(shared.attrition);
    expect(step.attrition).toMatchObject({ damage: 1, winner: 'adversary', wiped: false });
    // Only the losing stack leaves on both paths.
    expect(step.removedCardIds).toEqual([...shared.removedCardIds]);
    expect(step.removedCardIds).toEqual(['strength-1-spirit']);
    // The slot-0 post-processing is the only difference: no shift, no
    // both-card award, winner scores the losing stack's base strength.
    expect(step.shifted).toBe(false);
    expect(step.bothCardVp).toBe(false);
    expect(step.ownStrengthVp).toBe(0);
    expect(step.adversaryVp).toBe(shared.adversaryVp);

    // Both paths leave the winner at slot 0 at its reduced strength.
    expect(survivors(sharedResolution.swept, 'adversary', 0)).toEqual(['strength-3-adversary:2']);
    expect(survivors(immediate.board, 'adversary', 0)).toEqual(['strength-3-adversary:2']);
    expect(survivors(immediate.board, 'player', 0)).toEqual([]);
  });
});

// ── The helper's own contract ───────────────────────────────

describe('applyAttritionDamage — the single absorption loop', () => {
  it('returns the absorbed members in absorption order, with before/after strengths', () => {
    const members = [
      { cardId: 'strong', side: 'adversary' as const, strength: 3, stackIndex: 0 },
      { cardId: 'weak', side: 'adversary' as const, strength: 1, stackIndex: 1 },
      { cardId: 'middle', side: 'adversary' as const, strength: 2, stackIndex: 2 },
    ];

    const absorbed: readonly AttritionAbsorption[] = applyAttritionDamage(
      members,
      5,
      createAttritionRng(1, 0),
    );

    expect(absorbed).toEqual([
      { cardId: 'weak', side: 'adversary', stackIndex: 1, strengthBefore: 1, strengthAfter: 0, removed: true },
      { cardId: 'middle', side: 'adversary', stackIndex: 2, strengthBefore: 2, strengthAfter: 0, removed: true },
      { cardId: 'strong', side: 'adversary', stackIndex: 0, strengthBefore: 3, strengthAfter: 1, removed: false },
    ]);
  });
});
