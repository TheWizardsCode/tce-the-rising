/**
 * 1916: The Rising — resolution-path parity and the sweep-composition matrix
 * (RISE-0MWKP0NNW002A0J1, parent RISE-0MWJO7YPR008DITC).
 *
 * The symmetric damage exchange retired the attrition and loser-attenuation
 * rulesets and left **two** resolution paths: the end-of-board resolver
 * ({@link resolveBoardFaceOffs}) and the immediate per-placement path
 * ({@link resolveImmediateFaceOffs}, which reuses the former for its
 * arithmetic). The presentation mechanically differs between
 * `progressiveFaceOff` and `instantFaceOff` — the latter additionally disposes
 * of the winning contested stack — but the **rules** may never drift.
 *
 * This suite is the deliberate parity harness the parent epic asks for:
 *
 * - **AC1 — Parity harness.** A fixture-driven matrix resolves the same board
 *   through both paths under **both** mechanics and asserts identical totals,
 *   dealt damage, absorptions, damage removals, victory points and surviving
 *   members at their reduced strengths. The mechanic-specific disposal policy
 *   is asserted **on top of** that parity, never instead of it.
 * - **AC2 — Sweep composition matrix.** Damage removal and the support sweep
 *   are exercised together: a supporter named by both is removed exactly once,
 *   the sweep-off build removes the same losing supporter by damage alone, the
 *   winner's supporters are never swept, and a tie — which exchanges no damage
 *   — removes both sides' supporters only when the sweep is on.
 *
 * Boards are built through the shared {@link buildAttritionBoard} fixture, so
 * every strength and adult window in the matrix is declared here rather than
 * read from roster data.
 *
 * @module tests/the-rising/TheRisingResolutionParity.test
 */

import { afterEach, describe, expect, it } from 'vitest';
import {
  resolveBoardFaceOffs,
  resolveImmediateFaceOffs,
  type BoardCard,
  type BoardSide,
  type DamageAbsorption,
  type SlotDamageExchange,
} from '../../src/TheRisingRules';
import { resetSlot0ShiftOverride } from '../../src/TheRisingSlot0Shift';
import {
  resetFaceOffSupportSweepOverride,
  setFaceOffSupportSweepOverride,
} from '../../src/TheRisingSupportSweep';
import {
  buildAttritionBoard,
  type AttritionMember,
  type AttritionStack,
} from './attritionFixtures';

/** The progression mechanics the shipped build selects between. */
type Mechanic = 'progressiveFaceOff' | 'instantFaceOff';

/** Both mechanics, so every parity fixture is checked under each. */
const MECHANICS: readonly Mechanic[] = ['progressiveFaceOff', 'instantFaceOff'];

/** The contested slot of every fixture (non-zero: the slot-0 shift stays out). */
const CONTESTED_SLOT = 1;

/** One adult window shared by every fixture card, so every neighbour is eligible. */
const ADULT_YEARS = { birthYear: 1100, deathYear: 1200 } as const;

function member(cardId: string, strength: number): AttritionMember {
  return { cardId, strength, ...ADULT_YEARS };
}

function stack(
  side: BoardSide,
  slotIndex: number,
  members: readonly AttritionMember[],
): AttritionStack {
  return { side, slotIndex, members };
}

/**
 * Clear the two build-time overrides that could make a fixture resolve under a
 * ruleset other than the one it names.
 *
 * The slot-0 shift is irrelevant for these non-zero fixtures but is cleared so
 * a leaked override elsewhere can never change what a parity fixture means;
 * the support sweep is set per case in the composition matrix.
 */
afterEach(() => {
  resetSlot0ShiftOverride();
  resetFaceOffSupportSweepOverride();
});

/**
 * One fixture's resolution through both paths at one mechanic.
 *
 * The contested slot's shared record and immediate step are returned beside
 * the whole resolutions, so an assertion can compare the slot arithmetic and
 * the final boards in one place.
 */
function resolveBoth(
  stacks: readonly AttritionStack[],
  mechanic: Mechanic,
  slotIndex = CONTESTED_SLOT,
) {
  const board = buildAttritionBoard(stacks);
  const shared = resolveBoardFaceOffs(board);
  const faceOff = shared.faceOffs.find((entry) => entry.slotIndex === slotIndex);
  if (!faceOff) {
    throw new Error(`fixture must contest slot ${slotIndex}`);
  }
  const immediate = resolveImmediateFaceOffs(
    board,
    { side: 'player', slotIndex },
    { mechanic },
  );
  const step = immediate.steps.find((entry) => entry.slotIndex === slotIndex);
  if (!step) {
    throw new Error(`fixture must produce an immediate step for slot ${slotIndex}`);
  }
  return { board, shared, faceOff, immediate, step };
}

/** `side:slot:cardId:stackIndex` — the identity of one board member. */
function keyOf(entry: {
  readonly side: BoardSide;
  readonly slotIndex: number;
  readonly cardId: string;
  readonly stackIndex: number;
}): string {
  return `${entry.side}:${entry.slotIndex}:${entry.cardId}:${entry.stackIndex}`;
}

/** Both halves of an exchange, in absorption order. */
function exchangeEntries(exchange: SlotDamageExchange): readonly DamageAbsorption[] {
  return [...exchange.player.absorbed, ...exchange.adversary.absorbed];
}

/** The cards the exchange itself removed, as sortable identities. */
function exchangeRemovedKeys(exchange: SlotDamageExchange): string[] {
  return exchangeEntries(exchange)
    .filter((entry) => entry.removed)
    .map(keyOf)
    .sort();
}

/** Every survivor of the exchange at the strength the damage left it with. */
function exchangeSurvivorShape(exchange: SlotDamageExchange): string[] {
  return exchangeEntries(exchange)
    .filter((entry) => !entry.removed)
    .map((entry) => `${keyOf(entry)}:${entry.strengthAfter}`)
    .sort();
}

/** A board read-out that ignores card order: `side:slot:id:stack:strength`. */
function boardShape(cards: readonly BoardCard[]): string[] {
  return cards
    .map((card) => `${keyOf(card)}:${card.strength}`)
    .sort();
}

/** A lighter read-out for the composition matrix: `id:strength`. */
function survivorShape(cards: readonly BoardCard[]): string[] {
  return cards.map((card) => `${card.cardId}:${card.strength}`).sort();
}

/** How many times a card id appears in a removal record. */
function countOf(ids: readonly string[], cardId: string): number {
  return ids.filter((id) => id === cardId).length;
}

// ── AC1: the parity harness ───────────────────────────────────────────────

interface ParityFixture {
  readonly name: string;
  /** The outcome the fixture is designed to exercise. */
  readonly outcome: 'player' | 'adversary' | 'tie';
  readonly stacks: () => readonly AttritionStack[];
}

/**
 * Fixtures chosen to exercise every branch of the exchange arithmetic:
 *
 * 1. a win where both sides deal and take damage (champion and supporter loss);
 * 2. its adversary-win mirror, so nothing is unconsciously player-biased;
 * 3. an exact tie — a mutual destruction with no exchange at all;
 * 4. a mutual wipe where the exchange destroys the winning stack too (0 VP);
 * 5. a stacked champion that absorbs weakest-first.
 */
const PARITY_FIXTURES: readonly ParityFixture[] = [
  {
    name: 'a player win where both sides deal and take damage',
    outcome: 'player',
    stacks: () => [
      stack('player', 0, [member('p-sup', 1)]),
      stack('player', CONTESTED_SLOT, [
        member('p-champ-strong', 4),
        member('p-champ-weak', 1),
      ]),
      stack('adversary', CONTESTED_SLOT, [member('a-champ', 3)]),
      stack('adversary', CONTESTED_SLOT + 1, [member('a-sup', 1)]),
    ],
  },
  {
    name: 'an adversary win mirrors the exchange',
    outcome: 'adversary',
    stacks: () => [
      stack('adversary', 0, [member('a-sup', 1)]),
      stack('adversary', CONTESTED_SLOT, [
        member('a-champ-strong', 4),
        member('a-champ-weak', 1),
      ]),
      stack('player', CONTESTED_SLOT, [member('p-champ', 3)]),
      stack('player', CONTESTED_SLOT + 1, [member('p-sup', 1)]),
    ],
  },
  {
    name: 'an exact tie removes both stacks and scores nothing',
    outcome: 'tie',
    stacks: () => [
      stack('player', 0, [member('p-sup', 1)]),
      stack('player', CONTESTED_SLOT, [member('p-champ', 2)]),
      stack('adversary', CONTESTED_SLOT, [member('a-champ', 2)]),
      stack('adversary', CONTESTED_SLOT + 1, [member('a-sup', 1)]),
    ],
  },
  {
    name: 'a mutual wipe empties the winner too and scores nothing',
    outcome: 'player',
    stacks: () => [
      stack('player', 0, [member('p-sup', 1)]),
      stack('player', CONTESTED_SLOT, [member('p-weak', 1)]),
      stack('adversary', CONTESTED_SLOT, [member('a-champ', 1)]),
    ],
  },
  {
    name: 'a stacked champion absorbs weakest-first',
    outcome: 'player',
    stacks: () => [
      stack('player', CONTESTED_SLOT, [member('p-strong', 4), member('p-weak', 1)]),
      stack('adversary', CONTESTED_SLOT, [member('a-champ', 3)]),
    ],
  },
];

/** Every fixture under both mechanics — the parity matrix. */
const PARITY_CASES = PARITY_FIXTURES.flatMap((fixture) =>
  MECHANICS.map((mechanic) => ({ name: fixture.name, fixture, mechanic })),
);

describe('resolution-path parity — totals, damage and victory points (AC1)', () => {
  it.each(PARITY_CASES)(
    '$name ($mechanic)',
    ({ fixture, mechanic }) => {
      const { faceOff, step, immediate } = resolveBoth(fixture.stacks(), mechanic);

      // The fixture really exercises the branch it names.
      expect(faceOff.outcome).toBe(fixture.outcome);
      expect(step.outcome).toBe(faceOff.outcome);
      expect(step.tie).toBe(faceOff.tie);

      // Totals, base strengths and support are the same on both paths.
      expect(step.playerBaseStrength).toBe(faceOff.playerBaseStrength);
      expect(step.adversaryBaseStrength).toBe(faceOff.adversaryBaseStrength);
      expect(step.playerSupport).toEqual(faceOff.playerSupport);
      expect(step.adversarySupport).toEqual(faceOff.adversarySupport);
      expect(step.playerTotal).toBe(faceOff.playerTotal);
      expect(step.adversaryTotal).toBe(faceOff.adversaryTotal);

      // The exchange (dealt damage and every absorption) is copied verbatim.
      expect(step.exchange).toEqual(faceOff.exchange);

      // Each side deals exactly its participating strength, on a win or a loss.
      if (faceOff.outcome === 'tie') {
        expect(faceOff.exchange.player.dealt).toBe(0);
        expect(faceOff.exchange.adversary.dealt).toBe(0);
      } else {
        expect(faceOff.exchange.player.dealt).toBe(faceOff.playerTotal);
        expect(faceOff.exchange.adversary.dealt).toBe(faceOff.adversaryTotal);
      }

      // Victory points are the same award on both paths, and a single
      // contested non-zero slot is the whole resolution.
      expect(step.playerVp).toBe(faceOff.playerVp);
      expect(step.adversaryVp).toBe(faceOff.adversaryVp);
      expect(immediate.playerVpGained).toBe(faceOff.playerVp);
      expect(immediate.adversaryVpGained).toBe(faceOff.adversaryVp);
    },
  );
});

describe('resolution-path parity — removals and survivors (AC1)', () => {
  it.each(PARITY_CASES)(
    '$name ($mechanic) keeps the exchange removals and reduced survivors in step',
    ({ fixture, mechanic }) => {
      const { shared, faceOff, step } = resolveBoth(fixture.stacks(), mechanic);

      // The cards the damage took to zero are the same on both paths.
      expect(exchangeRemovedKeys(step.exchange)).toEqual(
        exchangeRemovedKeys(faceOff.exchange),
      );

      // The survivors of the exchange keep the same reduced strength.
      expect(exchangeSurvivorShape(step.exchange)).toEqual(
        exchangeSurvivorShape(faceOff.exchange),
      );

      // The board resolver's swept board carries exactly those reduced
      // strengths for every survivor it still holds.
      const sweptStrength = new Map(
        shared.swept.cards.map((card) => [keyOf(card), card.strength]),
      );
      for (const survivor of exchangeEntries(faceOff.exchange).filter(
        (entry) => !entry.removed,
      )) {
        const strength = sweptStrength.get(keyOf(survivor));
        if (strength !== undefined) {
          expect(strength).toBe(survivor.strengthAfter);
        }
      }

      // Every removal the board path records names a card the immediate step
      // also removes (the immediate path may additionally dispose the winning
      // contested stack, but it never *forgets* an exchange removal).
      const stepRemovals = new Set(step.removedCardIds);
      for (const cardId of faceOff.removedCardIds) {
        expect(stepRemovals.has(cardId)).toBe(true);
      }
    },
  );

  it.each(PARITY_FIXTURES)(
    '$name: progressiveFaceOff ends on the board resolver’s swept board',
    (fixture) => {
      const { shared, immediate } = resolveBoth(fixture.stacks(), 'progressiveFaceOff');

      // Under the progressive mechanic the immediate board and the shared
      // resolver's swept board are the same board — the strongest parity claim.
      expect(boardShape(immediate.board.cards)).toEqual(boardShape(shared.swept.cards));
      expect(immediate.playerVpGained).toBe(shared.playerVpGained);
      expect(immediate.adversaryVpGained).toBe(shared.adversaryVpGained);
    },
  );

  it.each(PARITY_FIXTURES)(
    '$name: instantFaceOff adds only disposal, never a different exchange',
    (fixture) => {
      const { shared, faceOff, step, immediate } = resolveBoth(
        fixture.stacks(),
        'instantFaceOff',
      );

      // The disposing mechanic empties the contested slot: every member carries
      // a destination (winner → deck, loser/tie → discard).
      expect(
        immediate.board.cards.filter((card) => card.slotIndex === CONTESTED_SLOT),
      ).toEqual([]);
      const disposedIds = new Set(step.disposals.map((disposal) => disposal.cardId));
      const contestedMembers = [
        ...faceOff.playerMembers.map((entry) => ({ entry, side: 'player' as BoardSide })),
        ...faceOff.adversaryMembers.map((entry) => ({
          entry,
          side: 'adversary' as BoardSide,
        })),
      ];
      for (const { entry, side } of contestedMembers) {
        expect(disposedIds.has(entry.cardId), `${entry.cardId} is disposed`).toBe(true);
        const disposal = step.disposals.find((candidate) => candidate.cardId === entry.cardId);
        const expectedDestination =
          faceOff.outcome === 'tie'
            ? 'discard'
            : side === faceOff.winner
              ? 'deck'
              : 'discard';
        expect(disposal?.destination).toBe(expectedDestination);
      }

      // Outside the disposed contested slot the paths agree, so the disposal is
      // the **only** difference between instantFaceOff and the board resolver.
      const outside = (cards: readonly BoardCard[]) =>
        boardShape(cards.filter((card) => card.slotIndex !== CONTESTED_SLOT));
      expect(outside(immediate.board.cards)).toEqual(outside(shared.swept.cards));

      // The exchange, its removals and the VP remain the same arithmetic.
      expect(step.exchange).toEqual(faceOff.exchange);
      expect(exchangeRemovedKeys(step.exchange)).toEqual(
        exchangeRemovedKeys(faceOff.exchange),
      );
      expect(step.playerVp).toBe(faceOff.playerVp);
      expect(step.adversaryVp).toBe(faceOff.adversaryVp);
    },
  );
});

// ── AC2: the sweep-composition matrix ─────────────────────────────────────

interface SweepCase {
  readonly name: string;
  /** Whether the support-sweep ruleset is on for this row. */
  readonly sweep: boolean;
  readonly stacks: () => readonly AttritionStack[];
  /** Card ids the row removes, each exactly once across every removal surface. */
  readonly removedOnce: readonly string[];
  /** The surviving board as `id:strength`, for the board path. */
  readonly survivors: readonly string[];
}

/**
 * The composition matrix: the two removal sources — the damage exchange and
 * the support sweep — crossing the three outcomes that matter.
 *
 * A losing side's supporters are reached by the winner's damage whenever the
 * winner takes the total (the winner's participating strength exceeds the
 * loser's whole involvement), so with the sweep **on** the helper is named by
 * both sources and must still leave exactly once. The sweep-off rows prove the
 * composition is not a dependency: damage alone removes the same helper. A
 * **tie** exchanges no damage, so the sweep is the only source that can remove
 * a tieing side's supporters — and with it off they stay. The winner's
 * supporters are never swept, only damaged.
 */
const SWEEP_CASES: readonly SweepCase[] = [
  {
    name: 'win, sweep on: damage and sweep both name the losing supporter',
    sweep: true,
    stacks: () => [
      stack('player', CONTESTED_SLOT, [member('p-champ', 6)]),
      stack('adversary', CONTESTED_SLOT, [member('a-champ', 1)]),
      stack('adversary', CONTESTED_SLOT + 1, [member('a-sup', 1)]),
    ],
    removedOnce: ['a-champ', 'a-sup'],
    survivors: ['p-champ:4'],
  },
  {
    name: 'win, sweep off: damage alone still removes the losing supporter',
    sweep: false,
    stacks: () => [
      stack('player', CONTESTED_SLOT, [member('p-champ', 6)]),
      stack('adversary', CONTESTED_SLOT, [member('a-champ', 1)]),
      stack('adversary', CONTESTED_SLOT + 1, [member('a-sup', 1)]),
    ],
    removedOnce: ['a-champ', 'a-sup'],
    survivors: ['p-champ:4'],
  },
  {
    name: 'win, sweep on: the winner’s supporter is never swept',
    sweep: true,
    stacks: () => [
      stack('player', 0, [member('p-sup', 1)]),
      stack('player', CONTESTED_SLOT, [member('p-champ', 6)]),
      stack('adversary', CONTESTED_SLOT, [member('a-champ', 1)]),
      stack('adversary', CONTESTED_SLOT + 1, [member('a-sup', 1)]),
    ],
    removedOnce: ['a-champ', 'a-sup'],
    survivors: ['p-champ:4', 'p-sup:1'],
  },
  {
    name: 'tie, sweep on: both sides’ supporters leave exactly once',
    sweep: true,
    stacks: () => [
      stack('player', 0, [member('p-sup', 1)]),
      stack('player', CONTESTED_SLOT, [member('p-champ', 2)]),
      stack('adversary', CONTESTED_SLOT, [member('a-champ', 2)]),
      stack('adversary', CONTESTED_SLOT + 1, [member('a-sup', 1)]),
    ],
    removedOnce: ['p-champ', 'p-sup', 'a-champ', 'a-sup'],
    survivors: [],
  },
  {
    name: 'tie, sweep off: no damage reaches the supporters, so they stay',
    sweep: false,
    stacks: () => [
      stack('player', 0, [member('p-sup', 1)]),
      stack('player', CONTESTED_SLOT, [member('p-champ', 2)]),
      stack('adversary', CONTESTED_SLOT, [member('a-champ', 2)]),
      stack('adversary', CONTESTED_SLOT + 1, [member('a-sup', 1)]),
    ],
    removedOnce: ['p-champ', 'a-champ'],
    survivors: ['p-sup:1', 'a-sup:1'],
  },
];

describe('sweep composition matrix — damage removal × support sweep (AC2)', () => {
  it.each(SWEEP_CASES)('$name — board path', (sweepCase) => {
    setFaceOffSupportSweepOverride(sweepCase.sweep);
    const board = buildAttritionBoard(sweepCase.stacks());
    const shared = resolveBoardFaceOffs(board);

    // Every named card leaves exactly once, on the slot record and the whole
    // resolution alike: the two removal sources never double-count.
    for (const cardId of sweepCase.removedOnce) {
      expect(countOf(shared.removedCardIds, cardId), `${cardId} once`).toBe(1);
      const faceOff = shared.faceOffs[0]!;
      expect(countOf(faceOff.removedCardIds, cardId), `${cardId} once in slot`).toBe(1);
    }
    // Nothing is removed that the row does not name.
    expect([...shared.removedCardIds].sort()).toEqual([...sweepCase.removedOnce].sort());
    // The surviving board is the row's declared survivors.
    expect(survivorShape(shared.swept.cards)).toEqual([...sweepCase.survivors].sort());
  });

  it.each(SWEEP_CASES)('$name — immediate path agrees with the board path', (sweepCase) => {
    setFaceOffSupportSweepOverride(sweepCase.sweep);
    const board = buildAttritionBoard(sweepCase.stacks());
    const shared = resolveBoardFaceOffs(board);
    const immediate = resolveImmediateFaceOffs(
      board,
      { side: 'player', slotIndex: CONTESTED_SLOT },
      { mechanic: 'progressiveFaceOff' },
    );
    const step = immediate.steps[0]!;

    // The immediate step reports the same removal multiplicity and the same
    // final board as the board resolver, so the sweep composition cannot drift
    // between the paths.
    for (const cardId of sweepCase.removedOnce) {
      expect(countOf(step.removedCardIds, cardId), `${cardId} once`).toBe(1);
    }
    expect([...step.removedCardIds].sort()).toEqual([...sweepCase.removedOnce].sort());
    expect(survivorShape(immediate.board.cards)).toEqual(
      survivorShape(shared.swept.cards),
    );
    expect(survivorShape(immediate.board.cards)).toEqual([...sweepCase.survivors].sort());
  });
});
