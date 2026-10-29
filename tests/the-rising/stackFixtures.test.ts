/**
 * 1916: The Rising — shared stack fixture validation (RISE-0MVSRU8FA008O1W4).
 *
 * The stacking epic (RISE-0MVOHRK1Z008MEN2) makes every later child read
 * stacks from {@link ./stackFixtures} instead of re-declaring figures. That
 * only holds if the fixtures themselves are right: a typo'd birth or death year
 * would quietly weaken a stacking or ordering test instead of failing it, and
 * a mis-stated expected total would teach the later slices the wrong
 * arithmetic. These assertions therefore check the fixtures against the
 * **production** adult-window and coexistence helpers, and check the harness
 * builder's one-call board against the declared stack membership.
 */
import { describe, expect, it } from 'vitest';
import { BOARD_SLOT_COUNT } from '../../src/TheRisingState';
import { adultWindowFromYears } from '../../src/TheRisingContent';
import {
  boardCardsCoexist,
  mayContestFigures,
  type BoardCard,
  type LoopBoard,
} from '../../src/TheRisingRules';
import { buildStackedBoard } from './risingMatchHarness';
import {
  ALL_STACK_FIXTURES,
  BOUNDARY_OVERLAP_STACK,
  DEEP_STACK,
  DISJOINT_PAIR,
  ONE_CARD_STACK,
  TWO_CARD_STACK,
  type StackFixture,
  type StackFixtureMember,
} from './stackFixtures';

/** The adult-window view of a fixture member, as the rules layer reads it. */
function memberWindow(member: StackFixtureMember): { from: number; to: number } {
  return adultWindowFromYears(member.birthYear, member.deathYear);
}

/** The fixture member as the figure-level coexistence rule reads it. */
function memberFigure(member: StackFixtureMember): {
  dateRange: { from: number; to: number; label: string };
} {
  return {
    dateRange: {
      from: member.birthYear,
      to: member.deathYear,
      label: `${member.birthYear}–${member.deathYear}`,
    },
  };
}

/** The fixture's cards as the harness builder emits them. */
function cardsOf(fixture: StackFixture): readonly BoardCard[] {
  return buildStackedBoard([fixture]).cards;
}

describe('stackFixtures — the shared stacked-slot fixtures (RISE-0MVSRU8FA008O1W4)', () => {
  it('declares the one-, two- and deep-stack examples with known sums and representative years', () => {
    expect(ONE_CARD_STACK.members).toHaveLength(1);
    expect(ONE_CARD_STACK.expectedStrength).toBe(2);
    expect(ONE_CARD_STACK.expectedRepresentativeDeathYear).toBe(1452);

    expect(TWO_CARD_STACK.members).toHaveLength(2);
    expect(TWO_CARD_STACK.expectedStrength).toBe(4);
    expect(TWO_CARD_STACK.expectedRepresentativeDeathYear).toBe(1470);

    expect(DEEP_STACK.members).toHaveLength(3);
    expect(DEEP_STACK.expectedStrength).toBe(3);
    expect(DEEP_STACK.expectedRepresentativeDeathYear).toBe(1480);

    // Every fixture names its figures: strengths, birth years and death years
    // are explicit, so a later slice reads the numbers from the fixture.
    for (const fixture of ALL_STACK_FIXTURES) {
      for (const member of fixture.members) {
        expect(member.cardId).not.toBe('');
        expect(Number.isInteger(member.strength)).toBe(true);
        expect(Number.isInteger(member.birthYear)).toBe(true);
        expect(Number.isInteger(member.deathYear)).toBe(true);
      }
    }
  });

  it('uses only stacks that fit the board, with five distinct side/slot pairs', () => {
    const claims = new Set<string>();
    for (const fixture of ALL_STACK_FIXTURES) {
      expect(fixture.slotIndex).toBeGreaterThanOrEqual(0);
      expect(fixture.slotIndex).toBeLessThan(BOARD_SLOT_COUNT);
      const key = `${fixture.side}:${fixture.slotIndex}`;
      expect(claims.has(key)).toBe(false);
      claims.add(key);
    }
  });

  it('marks each fixture eligible exactly when the production coexistence rule accepts its members', () => {
    for (const fixture of ALL_STACK_FIXTURES) {
      const cards = cardsOf(fixture);
      const everyPairCoexists = cards.every((card, index) =>
        cards.slice(index + 1).every((other) => boardCardsCoexist(card, other)),
      );
      expect(everyPairCoexists).toBe(fixture.expectedEligible);
    }
  });

  it('describes the boundary-year pair as overlapping in exactly one shared adult year', () => {
    const [first, second] = BOUNDARY_OVERLAP_STACK.members;
    const firstWindow = memberWindow(first);
    const secondWindow = memberWindow(second);

    // The pair's windows touch: the first member's last adult year is the
    // second member's first — the inclusive boundary of the stacking rule.
    expect(firstWindow.to).toBe(secondWindow.from);
    expect(firstWindow.from).toBeLessThan(firstWindow.to);
    expect(secondWindow.from).toBeLessThan(secondWindow.to);

    // Both production rules — the figure-level and the board-card-level —
    // accept the pair.
    expect(
      mayContestFigures(memberFigure(first), memberFigure(second)),
    ).toBe(true);
    const [firstCard, secondCard] = cardsOf(BOUNDARY_OVERLAP_STACK);
    expect(boardCardsCoexist(firstCard, secondCard)).toBe(true);
    expect(BOUNDARY_OVERLAP_STACK.expectedEligible).toBe(true);
  });

  it('describes the disjoint pair as never overlapping, and the coexistence rule rejects it', () => {
    const [first, second] = DISJOINT_PAIR.members;
    const firstWindow = memberWindow(first);
    const secondWindow = memberWindow(second);

    // The first member is already dead before the second is an adult.
    expect(firstWindow.to).toBeLessThan(secondWindow.from);

    expect(
      mayContestFigures(memberFigure(first), memberFigure(second)),
    ).toBe(false);
    const [firstCard, secondCard] = cardsOf(DISJOINT_PAIR);
    expect(boardCardsCoexist(firstCard, secondCard)).toBe(false);
    expect(DISJOINT_PAIR.expectedEligible).toBe(false);
  });

  it('builds every fixture into one stacked board in a single call, preserving stack membership and order', () => {
    const board: LoopBoard = buildStackedBoard(ALL_STACK_FIXTURES);

    const expectedCards = ALL_STACK_FIXTURES.flatMap((fixture) => fixture.members);
    expect(board.cards).toHaveLength(expectedCards.length);

    for (const fixture of ALL_STACK_FIXTURES) {
      const stackCards = board.cards.filter(
        (card) => card.side === fixture.side && card.slotIndex === fixture.slotIndex,
      );
      // Bottom-to-top member order is preserved, with every member's own data.
      expect(stackCards.map((card) => card.cardId)).toEqual(
        fixture.members.map((member) => member.cardId),
      );
      for (const [index, card] of stackCards.entries()) {
        const member = fixture.members[index];
        expect(card.strength).toBe(member.strength);
        expect(card.birthYear).toBe(member.birthYear);
        expect(card.deathYear).toBe(member.deathYear);
      }
    }
  });

  it('refuses two fixtures that claim the same side of one slot', () => {
    const clash: StackFixture = { ...TWO_CARD_STACK, slotIndex: ONE_CARD_STACK.slotIndex };

    expect(ONE_CARD_STACK.side).toBe(clash.side);
    expect(() => buildStackedBoard([ONE_CARD_STACK, clash])).toThrow(/side of slot/);
  });

  it('refuses a fixture whose slot is off the board', () => {
    const offBoard: StackFixture = { ...TWO_CARD_STACK, slotIndex: BOARD_SLOT_COUNT };

    expect(() => buildStackedBoard([offBoard])).toThrow(RangeError);
  });
});
