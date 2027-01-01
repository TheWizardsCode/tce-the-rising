/**
 * 1916: The Rising — slot-bound moment aura contract
 * (RISE-0MX0J5QPK006FPCE, parent RISE-0MX0HMVWT002YPMC).
 *
 * Pins the strength arithmetic of a slot-bound moment **before** the
 * implementation slices land — every spec is red-pinned with `it.fails` per the
 * repo's test-first convention (RISE-0MV5QQZDD00112QN).
 *
 * The contract pinned here (producer decisions Q1 = allied aura + named-enemy
 * debuff, Q3 = doubled printed strength for the key figure):
 *
 * - every allied character on the moment's slot gains the authored `value`;
 * - the key figure's own printed strength is **doubled** in place of the
 *   `+value` bonus (a 2-strength key figure reads 4, never 3);
 * - the named enemy on the slot's opposing side loses the authored `value`;
 * - the ordering is `max(0, authored + momentAdjustment − reduction)`, so the
 *   moment adjustment is applied **before** the persisted reduction;
 * - a moment is excluded from the support bonus (a moment-carrying helper
 *   lends only its authored effective strength) and from the whole-timeline
 *   wall victory (a slot holding only a moment is not a character slot).
 *
 * Boards are built through the headless match harness (`playHandCards`) rather
 * than hand-assembled `BoardSlot` arrays.
 *
 * @module tests/the-rising/TheRisingMomentSlotAura.test
 */

import { describe, expect, it } from 'vitest';

import { ADVERSARIES, ROSTER, type MomentCard } from '../../src/TheRisingContent';
import {
  createInitialState,
  transition,
  type RisingEvent,
  type RisingState,
} from '../../src/TheRisingState';
import {
  evaluateSupportBonus,
  evaluateTimelineControl,
  slotMomentContributionForFigure,
  stateBoardToLoopBoard,
  type BoardCard,
} from '../../src/TheRisingRules';
import { playHandCards } from './risingMatchHarness';
import {
  ADVERSARY_CHAMPION_ID,
  ADVERSARY_REDUCE_MOMENT,
  BOOST_MOMENT,
  CHAMPION_ID,
  HELPER_BOOST_MOMENT,
  HELPER_ID,
  REDUCE_MOMENT,
  REDUCED_ADVERSARY_ID,
  SECOND_ALLY_ID,
  SECOND_BOOST_MOMENT,
  EARLY_MOMENT,
  LATE_MOMENT,
  ADVERSARY_BOOST_MOMENT,
  ADVERSARY_HELPER_ID,
  CONCESSION_MOMENT,
  CONCESSION_ACTOR_ID,
} from './momentFixtures';

/** The fixture moment deck every rules read resolves ids against. */
const MOMENT_DECK: readonly MomentCard[] = [
  BOOST_MOMENT,
  SECOND_BOOST_MOMENT,
  REDUCE_MOMENT,
  HELPER_BOOST_MOMENT,
  EARLY_MOMENT,
  LATE_MOMENT,
  ADVERSARY_BOOST_MOMENT,
  ADVERSARY_REDUCE_MOMENT,
  CONCESSION_MOMENT,
];

/** A state whose hands are exactly the supplied cards and whose decks are empty. */
function handState(hand: readonly string[], adversaryHand: readonly string[] = []): RisingState {
  return createInitialState({
    seed: 'moment-slot-aura',
    startingHand: [...hand],
    drawDeck: [],
    adversaryDeck: [],
    adversaryHand: [...adversaryHand],
    spiritMoments: [],
    adversaryMoments: [],
  });
}

/** Place spirits through the headless match harness (never a hand-built board). */
function placeSpirits(state: RisingState, slotIndex: number, spiritIds: readonly string[]): RisingState {
  const result = playHandCards(state, slotIndex, spiritIds);
  expect(result.result.legal).toBe(true);
  return result.state;
}

/** Place adversary cards into one slot through the public transition. */
function placeAdversaries(
  state: RisingState,
  slotIndex: number,
  adversaryIds: readonly string[],
): RisingState {
  const placements = adversaryIds.map((adversaryId) => {
    const figure = ADVERSARIES.find((candidate) => candidate.id === adversaryId);
    if (!figure) throw new Error(`Unknown adversary: ${adversaryId}`);
    return {
      slotIndex,
      placement: { adversaryId: figure.id, eraId: figure.eraId },
    };
  });
  const result = transition(
    state,
    { type: 'adversary-play', placements } as unknown as RisingEvent,
    MOMENT_DECK,
  );
  expect(result.result.legal).toBe(true);
  return result.state;
}

/** Play a moment from the appropriate hand onto a slot. */
function playMoment(
  state: RisingState,
  side: 'player' | 'adversary',
  momentId: string,
  slotIndex: number,
): RisingState {
  const event = {
    type: side === 'player' ? 'play-moment' : 'adversary-play-moment',
    momentId,
    slotIndex,
  } as unknown as RisingEvent;
  const result = transition(state, event, MOMENT_DECK);
  expect(result.result.legal).toBe(true);
  return result.state;
}

/** The rules-layer card read for a figure on the board. */
function foldedCard(state: RisingState, cardId: string): BoardCard | undefined {
  return stateBoardToLoopBoard(state, undefined, undefined, MOMENT_DECK).cards.find(
    (card) => card.cardId === cardId,
  );
}

describe('moment slot aura — allied characters gain the authored value (AC3)', () => {
  it('lifts every allied character on the slot when the key figure is absent', () => {
    const base = handState([HELPER_ID, SECOND_ALLY_ID, BOOST_MOMENT.id]);
    const placed = placeSpirits(base, 2, [HELPER_ID, SECOND_ALLY_ID]);
    const played = playMoment(placed, 'player', BOOST_MOMENT.id, 2);

    // BOOST_MOMENT's key figure (cathal-crobhdearg) is not on the slot, so both
    // allies take the plain +1 aura.
    expect(foldedCard(played, HELPER_ID)?.strength).toBe(4);
    expect(foldedCard(played, HELPER_ID)?.momentStrength).toBe(1);
    expect(foldedCard(played, SECOND_ALLY_ID)?.strength).toBe(3);
    expect(foldedCard(played, SECOND_ALLY_ID)?.momentStrength).toBe(1);
  });
});

describe('moment slot aura — the key figure doubles its printed strength (AC3)', () => {
  it('reads 2 × authored for the key figure in place of the +value bonus', () => {
    const base = handState([CHAMPION_ID, HELPER_ID, BOOST_MOMENT.id]);
    const placed = placeSpirits(base, 2, [CHAMPION_ID, HELPER_ID]);
    const played = playMoment(placed, 'player', BOOST_MOMENT.id, 2);

    // The champion (authored 2) doubles to 4 — never 2 + 1 = 3; the helper
    // still takes the plain +1 aura (3 → 4).
    expect(foldedCard(played, CHAMPION_ID)?.strength).toBe(4);
    expect(foldedCard(played, CHAMPION_ID)?.momentStrength).toBe(2);
    expect(foldedCard(played, HELPER_ID)?.strength).toBe(4);
    expect(foldedCard(played, HELPER_ID)?.momentStrength).toBe(1);
  });
});

describe('moment slot aura — the named enemy loses the authored value (AC3)', () => {
  it('debuffs the spirit-side moment’s named enemy when it contests the slot', () => {
    const base = handState([CHAMPION_ID, REDUCE_MOMENT.id], [REDUCED_ADVERSARY_ID]);
    const placed = placeSpirits(base, 2, [CHAMPION_ID]);
    const momentPlayed = playMoment(placed, 'player', REDUCE_MOMENT.id, 2);
    const contested = placeAdversaries(momentPlayed, 2, [REDUCED_ADVERSARY_ID]);

    // The key figure (champion) doubles to 4; the named enemy (William Marshal,
    // authored 2) loses 1 to read 1.
    expect(foldedCard(contested, CHAMPION_ID)?.strength).toBe(4);
    expect(foldedCard(contested, REDUCED_ADVERSARY_ID)?.strength).toBe(1);
    expect(foldedCard(contested, REDUCED_ADVERSARY_ID)?.momentStrength).toBe(-1);
  });

  it('mirrors the rule for the adversary’s own moment', () => {
    const base = handState([CHAMPION_ID], [ADVERSARY_CHAMPION_ID, ADVERSARY_REDUCE_MOMENT.id]);
    const adversaryPlaced = placeAdversaries(base, 2, [ADVERSARY_CHAMPION_ID]);
    const momentPlayed = playMoment(
      adversaryPlaced,
      'adversary',
      ADVERSARY_REDUCE_MOMENT.id,
      2,
    );
    const contested = placeSpirits(momentPlayed, 2, [CHAMPION_ID]);

    // King John (authored 3) is the adversary moment's key figure → 6; the
    // spirit champion is its named enemy → 2 − 1 = 1.
    expect(foldedCard(contested, ADVERSARY_CHAMPION_ID)?.strength).toBe(6);
    expect(foldedCard(contested, ADVERSARY_CHAMPION_ID)?.momentStrength).toBe(3);
    expect(foldedCard(contested, CHAMPION_ID)?.strength).toBe(1);
    expect(foldedCard(contested, CHAMPION_ID)?.momentStrength).toBe(-1);
  });
});

describe('moment slot aura — max(0, authored + momentAdjustment − reduction) (AC3)', () => {
  it('applies the moment adjustment before the persisted reduction', () => {
    const base = handState([CHAMPION_ID, BOOST_MOMENT.id]);
    const placed = placeSpirits(base, 2, [CHAMPION_ID]);
    // Give the champion a persisted reduction of 3: the champion doubles to 4
    // and the reduction then leaves 1. The retired order would leave 2.
    const damaged: RisingState = {
      ...placed,
      board: placed.board.map((slot, index) =>
        index === 2
          ? {
              ...slot,
              player: slot.player.map((member) =>
                member.spiritId === CHAMPION_ID ? { ...member, strengthReduction: 3 } : member,
              ),
            }
          : slot,
      ),
    };
    const played = playMoment(damaged, 'player', BOOST_MOMENT.id, 2);

    expect(foldedCard(played, CHAMPION_ID)?.strength).toBe(1);
    expect(foldedCard(played, CHAMPION_ID)?.momentStrength).toBe(2);
  });
});

describe('moment slot aura — excluded from the support bonus and the wall (AC3)', () => {
  it('never enters the support bonus even when the helper is the key figure', () => {
    const base = handState([HELPER_ID, CHAMPION_ID, HELPER_BOOST_MOMENT.id]);
    const placed = placeSpirits(base, 1, [HELPER_ID]);
    const withChampion = placeSpirits(placed, 2, [CHAMPION_ID]);
    const played = playMoment(withChampion, 'player', HELPER_BOOST_MOMENT.id, 1);

    // The helper's moment-inclusive strength doubles 3 → 6 …
    expect(foldedCard(played, HELPER_ID)?.strength).toBe(6);
    expect(foldedCard(played, HELPER_ID)?.momentStrength).toBe(3);
    // … but the support it lends the neighbouring champion is the authored 3.
    const board = stateBoardToLoopBoard(played, undefined, undefined, MOMENT_DECK);
    expect(evaluateSupportBonus(board, 'player', 2).bonus).toBe(3);
  });

  it('does not count a moment-only slot towards the whole-timeline wall', () => {
    const chain = [
      'diarmait-mac-murchada',
      'richard-de-clare-strongbow',
      'aoife-mac-murrough',
      'ruaidri-ua-conchobair',
    ];
    expect(chain.every((id) => ROSTER.spirits.some((spirit) => spirit.id === id))).toBe(true);
    const base = handState([...chain, BOOST_MOMENT.id]);
    let state = base;
    chain.forEach((spiritId, slotIndex) => {
      state = placeSpirits(state, slotIndex, [spiritId]);
    });
    const played = playMoment(state, 'player', BOOST_MOMENT.id, 4);

    const control = evaluateTimelineControl(played);
    expect(control.playerCoverage).toBe(4);
    expect(control.controllingSide).toBeNull();
  });
});


describe('moment slot aura — concession moment (RISE-0MY9CVSG3001I9Y5 AC3)', () => {
  it('lifts every allied spirit on the slot by +value with no key-figure doubling', () => {
    const base = handState([CHAMPION_ID, HELPER_ID, CONCESSION_MOMENT.id]);
    const placed = placeSpirits(base, 2, [CHAMPION_ID, HELPER_ID]);
    const played = playMoment(placed, 'player', CONCESSION_MOMENT.id, 2);

    // Champion (authored 2) reads 2 + 1 = 3, never doubled to 4; the helper
    // (authored 3) reads 4.
    expect(foldedCard(played, CHAMPION_ID)?.strength).toBe(3);
    expect(foldedCard(played, CHAMPION_ID)?.momentStrength).toBe(1);
    expect(foldedCard(played, HELPER_ID)?.strength).toBe(4);
    expect(foldedCard(played, HELPER_ID)?.momentStrength).toBe(1);
  });

  it('shaves value from the named actor and every other adversary on the slot', () => {
    const base = handState(
      [CHAMPION_ID, CONCESSION_MOMENT.id],
      [CONCESSION_ACTOR_ID, ADVERSARY_HELPER_ID],
    );
    const placed = placeSpirits(base, 2, [CHAMPION_ID]);
    const momentPlayed = playMoment(placed, 'player', CONCESSION_MOMENT.id, 2);
    const contested = placeAdversaries(momentPlayed, 2, [
      CONCESSION_ACTOR_ID,
      ADVERSARY_HELPER_ID,
    ]);

    // The named actor (William Marshal, strength 2) reads 1; the other
    // adversary on the slot (William de Burgh, strength 3) reads 2.
    expect(foldedCard(contested, CONCESSION_ACTOR_ID)?.strength).toBe(1);
    expect(foldedCard(contested, CONCESSION_ACTOR_ID)?.momentStrength).toBe(-1);
    expect(foldedCard(contested, ADVERSARY_HELPER_ID)?.strength).toBe(2);
    expect(foldedCard(contested, ADVERSARY_HELPER_ID)?.momentStrength).toBe(-1);
    // The allied spirit keeps its +1 aura.
    expect(foldedCard(contested, CHAMPION_ID)?.strength).toBe(3);
  });

  it('applies the debuff before any persisted reduction, flooring at zero', () => {
    const base = handState([CHAMPION_ID, CONCESSION_MOMENT.id], [CONCESSION_ACTOR_ID]);
    const placed = placeSpirits(base, 2, [CHAMPION_ID]);
    const momentPlayed = playMoment(placed, 'player', CONCESSION_MOMENT.id, 2);
    const contested = placeAdversaries(momentPlayed, 2, [CONCESSION_ACTOR_ID]);
    // Give the adversary actor a persisted reduction of 2: max(0, 2 − 1 − 2) = 0.
    const damaged: RisingState = {
      ...contested,
      board: contested.board.map((slot, index) =>
        index === 2
          ? {
              ...slot,
              adversary: slot.adversary.map((member) =>
                member.adversaryId === CONCESSION_ACTOR_ID
                  ? { ...member, strengthReduction: 2 }
                  : member,
              ),
            }
          : slot,
      ),
    };
    expect(foldedCard(damaged, CONCESSION_ACTOR_ID)?.strength).toBe(0);
    expect(foldedCard(damaged, CONCESSION_ACTOR_ID)?.momentStrength).toBe(-1);
  });

  it('reports the concession contribution to every figure on the slot through the shared aura read', () => {
    const base = handState(
      [CHAMPION_ID, CONCESSION_MOMENT.id],
      [CONCESSION_ACTOR_ID, ADVERSARY_HELPER_ID],
    );
    const placed = placeSpirits(base, 2, [CHAMPION_ID]);
    const momentPlayed = playMoment(placed, 'player', CONCESSION_MOMENT.id, 2);
    const contested = placeAdversaries(momentPlayed, 2, [
      CONCESSION_ACTOR_ID,
      ADVERSARY_HELPER_ID,
    ]);

    expect(
      slotMomentContributionForFigure(
        contested,
        2,
        'player',
        CHAMPION_ID,
        ROSTER,
        ADVERSARIES,
        MOMENT_DECK,
      ),
    ).toEqual({ momentId: CONCESSION_MOMENT.id, value: 1 });
    for (const adversaryId of [CONCESSION_ACTOR_ID, ADVERSARY_HELPER_ID]) {
      expect(
        slotMomentContributionForFigure(
          contested,
          2,
          'adversary',
          adversaryId,
          ROSTER,
          ADVERSARIES,
          MOMENT_DECK,
        ),
        adversaryId,
      ).toEqual({ momentId: CONCESSION_MOMENT.id, value: -1 });
    }
  });
});

describe('slot-moment aura read consumed by the renderer (RISE-0MX2DW63R0026YEP AC1/AC2)', () => {
  it('reports the plain +value for every allied character when the key figure is absent', () => {
    const base = handState([HELPER_ID, SECOND_ALLY_ID, BOOST_MOMENT.id]);
    const placed = placeSpirits(base, 2, [HELPER_ID, SECOND_ALLY_ID]);
    const played = playMoment(placed, 'player', BOOST_MOMENT.id, 2);

    for (const figureId of [HELPER_ID, SECOND_ALLY_ID]) {
      const contribution = slotMomentContributionForFigure(
        played,
        2,
        'player',
        figureId,
        ROSTER,
        ADVERSARIES,
        MOMENT_DECK,
      );
      expect(contribution, figureId).toEqual({ momentId: BOOST_MOMENT.id, value: 1 });
      // The read agrees with the resolved base-strength fold — one arithmetic.
      expect(contribution?.value, figureId).toBe(foldedCard(played, figureId)?.momentStrength);
    }
  });

  it('reports the key figure’s doubled printed strength as its contribution', () => {
    const base = handState([CHAMPION_ID, HELPER_ID, BOOST_MOMENT.id]);
    const placed = placeSpirits(base, 2, [CHAMPION_ID, HELPER_ID]);
    const played = playMoment(placed, 'player', BOOST_MOMENT.id, 2);

    const champion = slotMomentContributionForFigure(
      played,
      2,
      'player',
      CHAMPION_ID,
      ROSTER,
      ADVERSARIES,
      MOMENT_DECK,
    );
    // Champion authored 2 → doubled contribution +2 (in place of the +1 aura).
    expect(champion).toEqual({ momentId: BOOST_MOMENT.id, value: 2 });
    expect(champion?.value).toBe(foldedCard(played, CHAMPION_ID)?.momentStrength);
    expect(
      slotMomentContributionForFigure(
        played,
        2,
        'player',
        HELPER_ID,
        ROSTER,
        ADVERSARIES,
        MOMENT_DECK,
      )?.value,
    ).toBe(1);
  });

  it('reports the named-enemy debuff to the opposing character and null to an unaffected one', () => {
    const base = handState([CHAMPION_ID, REDUCE_MOMENT.id], [REDUCED_ADVERSARY_ID]);
    const placed = placeSpirits(base, 2, [CHAMPION_ID]);
    const momentPlayed = playMoment(placed, 'player', REDUCE_MOMENT.id, 2);
    const contested = placeAdversaries(momentPlayed, 2, [REDUCED_ADVERSARY_ID]);

    expect(
      slotMomentContributionForFigure(
        contested,
        2,
        'adversary',
        REDUCED_ADVERSARY_ID,
        ROSTER,
        ADVERSARIES,
        MOMENT_DECK,
      ),
    ).toEqual({ momentId: REDUCE_MOMENT.id, value: -1 });
    expect(
      slotMomentContributionForFigure(
        contested,
        2,
        'adversary',
        REDUCED_ADVERSARY_ID,
        ROSTER,
        ADVERSARIES,
        MOMENT_DECK,
      )?.value,
    ).toBe(foldedCard(contested, REDUCED_ADVERSARY_ID)?.momentStrength);
  });

  it('mirrors the read for the adversary’s own moment and its named enemy', () => {
    const base = handState([CHAMPION_ID], [ADVERSARY_CHAMPION_ID, ADVERSARY_REDUCE_MOMENT.id]);
    const adversaryPlaced = placeAdversaries(base, 2, [ADVERSARY_CHAMPION_ID]);
    const momentPlayed = playMoment(
      adversaryPlaced,
      'adversary',
      ADVERSARY_REDUCE_MOMENT.id,
      2,
    );
    const contested = placeSpirits(momentPlayed, 2, [CHAMPION_ID]);

    // King John (authored 3) is the adversary moment's key figure → +3.
    expect(
      slotMomentContributionForFigure(
        contested,
        2,
        'adversary',
        ADVERSARY_CHAMPION_ID,
        ROSTER,
        ADVERSARIES,
        MOMENT_DECK,
      ),
    ).toEqual({ momentId: ADVERSARY_REDUCE_MOMENT.id, value: 3 });
    // The spirit champion is its named enemy → −1.
    expect(
      slotMomentContributionForFigure(
        contested,
        2,
        'player',
        CHAMPION_ID,
        ROSTER,
        ADVERSARIES,
        MOMENT_DECK,
      ),
    ).toEqual({ momentId: ADVERSARY_REDUCE_MOMENT.id, value: -1 });
  });

  it('returns null when no moment affects the figure or the slot/figure is unknown', () => {
    const base = handState([CHAMPION_ID]);
    const placed = placeSpirits(base, 2, [CHAMPION_ID]);
    expect(
      slotMomentContributionForFigure(placed, 2, 'player', CHAMPION_ID, ROSTER, ADVERSARIES, MOMENT_DECK),
    ).toBeNull();
    expect(
      slotMomentContributionForFigure(placed, 2, 'player', 'no-such-figure', ROSTER, ADVERSARIES, MOMENT_DECK),
    ).toBeNull();
    expect(
      slotMomentContributionForFigure(placed, 99, 'player', CHAMPION_ID, ROSTER, ADVERSARIES, MOMENT_DECK),
    ).toBeNull();
  });
});
