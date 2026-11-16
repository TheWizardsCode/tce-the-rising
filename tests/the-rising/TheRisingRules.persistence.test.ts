/**
 * 1916: The Rising — **loser-attenuation persistence**
 * (RISE-0MW9C2Z4D001SDAO; parent AC7).
 *
 * A lost face-off reduces the losing side's participating cards and only removes
 * those taken to zero. A survivor's reduction must not evaporate at the end of
 * the step: it is persisted on the board placement as `strengthReduction`, so
 * later face-offs, the tooltip and a save/load round trip all read the reduced
 * strength (the same `strengthReduction` the winner-pays attrition rule uses).
 *
 * These specs drive the production `resolve-slot` fold with a controlled
 * `SlotResolution` carrying a `loserAttenuation` record, then assert the
 * persisted placement, the effective strength a later contest reads, a
 * save/load round trip, a multi-slot (supporter) survivor and the tooltip's
 * reduced-strength line. Using a controlled resolution keeps the arithmetic in
 * its own suites and pins exactly the persistence seam this item owns.
 *
 * @module tests/the-rising/TheRisingRules.persistence.test
 */

import { describe, expect, it } from 'vitest';

import {
  effectiveStrength,
  stackMembers,
  transition,
  type RisingState,
} from '../../src/TheRisingState';
import { stateBoardToLoopBoard } from '../../src/TheRisingRules';
import {
  deserializeRisingStateVersioned,
  serializeRisingStateVersioned,
} from '../../src/TheRisingSaveLoad';
import type { SlotResolution } from '../../src/TheRisingState';
import {
  describeStrength,
  adversaryTooltipSource,
} from '../../src/TheRisingCardTooltip';
import { ADVERSARIES, ROSTER } from '../../src/TheRisingContent';
import { buildAttritionState } from './attritionFixtures';

// Real roster cards so a serialized placement round-trips through the shipped
// figure data. `buildAttritionState` pins each declared strength to the authored
// value, so the board is a real one.
const PLAYER_CHAMPION = 'diarmait-mac-murchada'; // strength 2
const PLAYER_HELPER = 'richard-de-clare-strongbow'; // strength 3
const ADVERSARY_CHAMPION = 'king-john'; // strength 3
const ADVERSARY_HELPER = 'thomas-de-clare'; // strength 2

/** A player card's shipped strength and date range, as a fixture member. */
function playerMember(cardId: string) {
  const spirit = ROSTER.spirits.find((candidate) => candidate.id === cardId)!;
  return {
    cardId,
    strength: spirit.strength,
    birthYear: spirit.dateRange.from,
    deathYear: spirit.dateRange.to,
  };
}

/** An adversary card's shipped strength and date range, as a fixture member. */
function adversaryMember(cardId: string) {
  const adversary = ADVERSARIES.find((candidate) => candidate.id === cardId)!;
  return {
    cardId,
    strength: adversary.strength,
    birthYear: adversary.dateRange.from,
    deathYear: adversary.dateRange.to,
  };
}

/** An empty support read-out (no helpers contribute in the controlled step). */
const EMPTY_SUPPORT = {
  helpers: [] as const,
  helperIds: [] as const,
  totalStrength: 0,
  bonus: 0,
};

/**
 * The board under test: a player strength-2 champion at slot 2 with a
 * strength-3 helper at slot 1, and a strength-3 adversary champion at slot 2
 * with a strength-2 helper at slot 1.
 */
function losingSideState(): RisingState {
  return buildAttritionState([
    {
      side: 'player',
      slotIndex: 2,
      members: [playerMember(PLAYER_CHAMPION)],
    },
    {
      side: 'player',
      slotIndex: 1,
      members: [playerMember(PLAYER_HELPER)],
    },
    {
      side: 'adversary',
      slotIndex: 2,
      members: [adversaryMember(ADVERSARY_CHAMPION)],
    },
    {
      side: 'adversary',
      slotIndex: 1,
      members: [adversaryMember(ADVERSARY_HELPER)],
    },
  ]);
}

/** A won slot-2 resolution whose losing side is attenuated (no removals). */
function attenuatedResolution(overrides: Partial<SlotResolution> = {}): SlotResolution {
  return {
    slotIndex: 2,
    playerId: PLAYER_CHAMPION,
    adversaryId: ADVERSARY_CHAMPION,
    playerStrength: 2,
    playerSupport: EMPTY_SUPPORT,
    adversarySupport: EMPTY_SUPPORT,
    playerTotal: 4,
    adversaryTotal: 3,
    outcome: 'player',
    winner: 'player',
    loserCardId: ADVERSARY_CHAMPION,
    playerVp: 2,
    adversaryVp: 0,
    bothCardVp: false,
    // The losing champion absorbs 2 and survives at 1; nothing leaves play.
    removedCardIds: [],
    shifted: false,
    strengthReductions: [
      {
        cardId: ADVERSARY_CHAMPION,
        side: 'adversary',
        slotIndex: 2,
        stackIndex: 0,
        strengthBefore: 3,
        strengthAfter: 1,
      },
    ],
    loserAttenuation: {
      damage: 2,
      loser: 'adversary',
      absorbed: [
        {
          cardId: ADVERSARY_CHAMPION,
          side: 'adversary',
          slotIndex: 2,
          stackIndex: 0,
          strengthBefore: 3,
          strengthAfter: 1,
          removed: false,
        },
      ],
      discarded: 0,
    },
    ...overrides,
  };
}

/** The persisted reduction on one placement of a state's board. */
function persistedReduction(
  state: RisingState,
  side: 'player' | 'adversary',
  slotIndex: number,
  cardId: string,
): number | undefined {
  const member = stackMembers(state.board, slotIndex, side).find((candidate) =>
    ('spiritId' in candidate ? candidate.spiritId : candidate.adversaryId) === cardId,
  );
  return member?.strengthReduction;
}

describe('loser-attenuation persistence — the fold stores the reduction (AC1/AC2)', () => {
  it('persists a surviving losing champion’s reduction on its placement', () => {
    const state = losingSideState();
    const folded = transition(state, {
      type: 'resolve-slot',
      direction: 'player-play',
      resolution: attenuatedResolution(),
    });

    expect(folded.result).toEqual({ legal: true });
    // 3 − 2 = 1 survives; the reduction (2) is stored on the placement.
    expect(persistedReduction(folded.state, 'adversary', 2, ADVERSARY_CHAMPION)).toBe(2);
    // Nothing was removed, so the champion is still on the board.
    expect(
      stackMembers(folded.state.board, 2, 'adversary').map((member) =>
        'adversaryId' in member ? member.adversaryId : '',
      ),
    ).toContain(ADVERSARY_CHAMPION);
  });

  it('reads the reduced strength as the effective strength for a later contest (AC3)', () => {
    const state = losingSideState();
    const folded = transition(state, {
      type: 'resolve-slot',
      direction: 'player-play',
      resolution: attenuatedResolution(),
    });
    const board = stateBoardToLoopBoard(folded.state);
    const champion = board.cards.find(
      (card) => card.side === 'adversary' && card.cardId === ADVERSARY_CHAMPION,
    );

    // 3 − 2 = 1: a later face-off reads the reduced value, not the authored 3.
    expect(champion?.strength).toBe(1);
  });

  it('accumulates a second reduction across face-offs (AC3)', () => {
    const state = losingSideState();
    // First loss: the strength-3 champion absorbs 1 and survives at 2.
    const first = transition(state, {
      type: 'resolve-slot',
      direction: 'player-play',
      resolution: attenuatedResolution({
        strengthReductions: [
          {
            cardId: ADVERSARY_CHAMPION,
            side: 'adversary',
            slotIndex: 2,
            stackIndex: 0,
            strengthBefore: 3,
            strengthAfter: 2,
          },
        ],
        loserAttenuation: {
          damage: 1,
          loser: 'adversary',
          absorbed: [
            {
              cardId: ADVERSARY_CHAMPION,
              side: 'adversary',
              slotIndex: 2,
              stackIndex: 0,
              strengthBefore: 3,
              strengthAfter: 2,
              removed: false,
            },
          ],
          discarded: 0,
        },
      }),
    });
    // Second loss: the already-reduced champion fights at 2 and absorbs 1 more.
    const second = transition(first.state, {
      type: 'resolve-slot',
      direction: 'player-play',
      resolution: attenuatedResolution({
        strengthReductions: [
          {
            cardId: ADVERSARY_CHAMPION,
            side: 'adversary',
            slotIndex: 2,
            stackIndex: 0,
            strengthBefore: 2,
            strengthAfter: 1,
          },
        ],
        loserAttenuation: {
          damage: 1,
          loser: 'adversary',
          absorbed: [
            {
              cardId: ADVERSARY_CHAMPION,
              side: 'adversary',
              slotIndex: 2,
              stackIndex: 0,
              strengthBefore: 2,
              strengthAfter: 1,
              removed: false,
            },
          ],
          discarded: 0,
        },
      }),
    });

    expect(first.result).toEqual({ legal: true });
    expect(second.result).toEqual({ legal: true });
    // 3 → 2 → 1: the two single-point reductions accumulate to 2.
    expect(persistedReduction(second.state, 'adversary', 2, ADVERSARY_CHAMPION)).toBe(2);
    expect(
      stateBoardToLoopBoard(second.state).cards.find(
        (card) => card.side === 'adversary' && card.cardId === ADVERSARY_CHAMPION,
      )?.strength,
    ).toBe(1);
  });
});

describe('loser-attenuation persistence — multi-slot survivors (AC2/AC6)', () => {
  it('persists a reduced supporter’s reduction on its own slot', () => {
    const state = losingSideState();
    const folded = transition(state, {
      type: 'resolve-slot',
      direction: 'player-play',
      resolution: attenuatedResolution({
        strengthReductions: [
          {
            cardId: ADVERSARY_CHAMPION,
            side: 'adversary',
            slotIndex: 2,
            stackIndex: 0,
            strengthBefore: 3,
            strengthAfter: 1,
          },
          {
            cardId: ADVERSARY_HELPER,
            side: 'adversary',
            slotIndex: 1,
            stackIndex: 0,
            strengthBefore: 2,
            strengthAfter: 1,
          },
        ],
        loserAttenuation: {
          damage: 3,
          loser: 'adversary',
          absorbed: [
            {
              cardId: ADVERSARY_CHAMPION,
              side: 'adversary',
              slotIndex: 2,
              stackIndex: 0,
              strengthBefore: 3,
              strengthAfter: 1,
              removed: false,
            },
            {
              cardId: ADVERSARY_HELPER,
              side: 'adversary',
              slotIndex: 1,
              stackIndex: 0,
              strengthBefore: 2,
              strengthAfter: 1,
              removed: false,
            },
          ],
          discarded: 0,
        },
      }),
    });

    expect(folded.result).toEqual({ legal: true });
    // Each survivor's reduction lives on its own slot's placement.
    expect(persistedReduction(folded.state, 'adversary', 2, ADVERSARY_CHAMPION)).toBe(2);
    expect(persistedReduction(folded.state, 'adversary', 1, ADVERSARY_HELPER)).toBe(1);
    expect(
      stateBoardToLoopBoard(folded.state).cards.find(
        (card) => card.side === 'adversary' && card.cardId === ADVERSARY_HELPER,
      )?.strength,
    ).toBe(1);
  });
});

describe('loser-attenuation persistence — save/load round trip (AC4)', () => {
  it('round-trips the persisted reduction and the reduced effective strength', () => {
    const state = losingSideState();
    const folded = transition(state, {
      type: 'resolve-slot',
      direction: 'player-play',
      resolution: attenuatedResolution(),
    });

    const restored = deserializeRisingStateVersioned(
      serializeRisingStateVersioned(folded.state),
    );

    expect(persistedReduction(restored, 'adversary', 2, ADVERSARY_CHAMPION)).toBe(2);
    const champion = stateBoardToLoopBoard(restored).cards.find(
      (card) => card.side === 'adversary' && card.cardId === ADVERSARY_CHAMPION,
    );
    expect(champion?.strength).toBe(1);
  });
});

describe('loser-attenuation persistence — the tooltip shows the reduced strength (AC5)', () => {
  it('states the effective strength with the authored value it was reduced from', () => {
    const state = losingSideState();
    const folded = transition(state, {
      type: 'resolve-slot',
      direction: 'player-play',
      resolution: attenuatedResolution(),
    });
    const reduction = persistedReduction(folded.state, 'adversary', 2, ADVERSARY_CHAMPION);
    const authored = ADVERSARIES.find((adversary) => adversary.id === ADVERSARY_CHAMPION)!.strength;
    const effective = effectiveStrength(authored, reduction);

    expect(describeStrength(effective, reduction)).toBe(`${effective} (reduced from ${authored})`);

    const source = adversaryTooltipSource(
      ADVERSARIES.find((adversary) => adversary.id === ADVERSARY_CHAMPION)!,
      'era',
      reduction,
    );
    expect(source.strength).toBe(effective);
    expect(source.strengthReduction).toBe(reduction);
  });
});
