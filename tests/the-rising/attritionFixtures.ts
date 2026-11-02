/**
 * 1916: The Rising — attrition ruleset fixtures (RISE-0MVXY8FJE0098TLZ).
 *
 * The attrition epic (RISE-0MVWWBT8Y009FMZ6) changes only the **aftermath** of
 * a won face-off: under its build-time flag the victor absorbs damage equal to
 * the losing stack's summed base strength, weakest member first. Every child of
 * that epic has to state an **arbitrary** stack — exact per-member strengths,
 * exact death years, a chosen stack order — and then assert what the shared
 * resolver does with it.
 *
 * The shipped roster cannot express that: a card's strength is authored data
 * (`src/data/spirit-strengths.json` merged into {@link ROSTER}), a board slot
 * persists **ids only** (`BoardSlot` holds `player`/`adversary` id arrays) and
 * {@link stateBoardToLoopBoard} re-derives each card's strength from the
 * roster. A test that needs "this strength-2 spirit fights as a strength-3
 * member" — exactly the shape the attrition arithmetic is specified in — has
 * nowhere to say so through roster data.
 *
 * These fixtures close that gap by building the **rules-layer** board directly:
 *
 * - {@link buildAttritionBoard} returns a {@link LoopBoard} whose every card
 *   carries the strength, birth year, death year and stack position the fixture
 *   declares, so an attrition suite reads its numbers from the fixture rather
 *   than from roster edits (the roster is never mutated — a fixture may declare
 *   a strength the shipped card does not have);
 * - {@link buildAttritionState} returns a {@link RisingState} for the
 *   state/save side of the epic. A state slot holds ids only, so this builder
 *   **refuses** a member whose declared numbers disagree with the shipped
 *   figure: an override is a board-only fact, and silently deriving a different
 *   strength would make a state fixture lie about the board it stands for.
 *
 * Both builders validate their input loudly rather than producing a silently
 * wrong board: an off-board slot, an empty stack, a non-positive strength, a
 * death year before the birth year, a card id repeated within one stack and two
 * stacks claiming one `(side, slotIndex)` pair all throw.
 *
 * @module attritionFixtures
 */

import {
  ADVERSARIES,
  ROSTER,
  deathYear,
  type Adversary,
  type Spirit,
} from '../../src/TheRisingContent';
import type { BoardCard, BoardSide, LoopBoard } from '../../src/TheRisingRules';
import {
  BOARD_SLOT_COUNT,
  createInitialState,
  type BoardSlot,
  type RisingPhase,
  type RisingState,
} from '../../src/TheRisingState';

/**
 * One card of a fixture stack: its identity plus the numbers the face-off
 * rules read.
 *
 * `strength` is the member's **base** strength at a face-off, which need not
 * (and for the attrition arithmetic often must not) equal the shipped figure's
 * authored strength. `birthYear` and `deathYear` bound the adult window the
 * coexistence and void guards read (`[birth + 18, min(birth + 70, death)]`).
 */
export interface AttritionMember {
  /** Stable card id (synthetic, or a shipped roster id). */
  readonly cardId: string;
  /** Base strength in a face-off (arbitrary; the fixture's own declaration). */
  readonly strength: number;
  /** Birth year — the lower bound of the adult window (`birth + 18`). */
  readonly birthYear: number;
  /** Death year — the upper bound of the adult window and the stack's timeline year. */
  readonly deathYear: number;
}

/**
 * One side's stack at one board slot.
 *
 * `members` is ordered **bottom to top**: index `0` becomes the stack's
 * `stackIndex: 0`, and the last member is the top of the stack. That order is
 * the one the resolution records report, so a fixture states it explicitly
 * rather than relying on array literals elsewhere.
 */
export interface AttritionStack {
  /** Which side owns the stack. */
  readonly side: BoardSide;
  /** The board slot the stack occupies (`0`…{@link BOARD_SLOT_COUNT}−1). */
  readonly slotIndex: number;
  /** The stack's members, bottom to top (never empty). */
  readonly members: readonly AttritionMember[];
}

/** Options accepted by {@link buildAttritionState}. */
export interface BuildAttritionStateOptions {
  /** The phase the state starts in. Defaults to `'idle'`. */
  readonly phase?: RisingPhase;
}

/** Validate a fixture stack list, throwing a readable error when it cannot stand. */
function validateStacks(stacks: readonly AttritionStack[]): void {
  const occupied = new Set<string>();
  for (const stack of stacks) {
    const label = `${stack.side} side of slot ${stack.slotIndex}`;
    if (!Number.isInteger(stack.slotIndex) || stack.slotIndex < 0 || stack.slotIndex >= BOARD_SLOT_COUNT) {
      throw new RangeError(
        `Cannot build an attrition fixture: the ${label} is outside the ${BOARD_SLOT_COUNT}-slot board.`,
      );
    }
    if (occupied.has(label)) {
      throw new Error(
        `Cannot build an attrition fixture: two stacks share the ${label}.`,
      );
    }
    occupied.add(label);
    if (stack.members.length === 0) {
      throw new Error(
        `Cannot build an attrition fixture: the ${label} has no members; an empty side is simply omitted.`,
      );
    }
    const seen = new Set<string>();
    for (const member of stack.members) {
      if (member.cardId.trim() === '') {
        throw new Error(`Cannot build an attrition fixture: a member of the ${label} has a blank id.`);
      }
      if (seen.has(member.cardId)) {
        throw new Error(
          `Cannot build an attrition fixture: card "${member.cardId}" appears twice in the ${label}; one card occupies one stack position.`,
        );
      }
      seen.add(member.cardId);
      if (!Number.isInteger(member.strength) || member.strength < 1) {
        throw new RangeError(
          `Cannot build an attrition fixture: "${member.cardId}" on the ${label} declares strength ${member.strength}; a face-off strength is a positive whole number.`,
        );
      }
      if (!Number.isInteger(member.birthYear) || !Number.isInteger(member.deathYear)) {
        throw new RangeError(
          `Cannot build an attrition fixture: "${member.cardId}" on the ${label} must declare whole-year birth and death years.`,
        );
      }
      if (member.deathYear <= member.birthYear) {
        throw new RangeError(
          `Cannot build an attrition fixture: "${member.cardId}" on the ${label} dies (${member.deathYear}) on or before its birth (${member.birthYear}), so it has no adult window.`,
        );
      }
    }
  }
}

/**
 * Build a shared board from fixture stacks in one call.
 *
 * Each stack becomes one `(side, slotIndex)` stack: its members are emitted
 * bottom to top as {@link BoardCard}s carrying the fixture's own strength,
 * birth year and death year. The fixture list is read only and the shipped
 * roster is never consulted, so a member may declare a strength its authored
 * card does not have — the case the roster cannot express.
 *
 * @param stacks The fixture stacks to stand up, in board order.
 * @returns A fresh {@link LoopBoard} whose `cards` hold every member.
 * @throws RangeError when a slot is off the board, a strength is not a positive
 *   whole number, a year is not a whole number, or a member dies before it is
 *   born.
 * @throws Error when two stacks share a `(side, slotIndex)` pair, a stack is
 *   empty, or one card id appears twice in one stack.
 */
export function buildAttritionBoard(stacks: readonly AttritionStack[]): LoopBoard {
  validateStacks(stacks);
  const cards: BoardCard[] = [];
  for (const stack of stacks) {
    stack.members.forEach((member, stackIndex) => {
      cards.push({
        cardId: member.cardId,
        side: stack.side,
        slotIndex: stack.slotIndex,
        stackIndex,
        strength: member.strength,
        birthYear: member.birthYear,
        deathYear: member.deathYear,
      });
    });
  }
  return { cards };
}

/** Resolve a fixture member's shipped figure, or `undefined` when the id is not shipped on that side. */
function shippedFigure(member: AttritionMember, side: BoardSide): Spirit | Adversary | undefined {
  return side === 'player'
    ? ROSTER.spirits.find((candidate) => candidate.id === member.cardId)
    : ADVERSARIES.find((candidate) => candidate.id === member.cardId);
}

/**
 * Refuse a fixture member a {@link RisingState} cannot express.
 *
 * A state board slot holds **ids only**, so a state fixture always reads the
 * shipped figure's own strength and dates back out of the roster. A fixture
 * that declares anything else would stand for a board the state does not hold,
 * so it is rejected with the remedy (build a board fixture instead) rather than
 * derived silently.
 */
function assertStateExpressible(stack: AttritionStack, member: AttritionMember): void {
  const figure = shippedFigure(member, stack.side);
  if (figure === undefined) {
    throw new Error(
      `Cannot build an attrition state: "${member.cardId}" is not a shipped ${stack.side} card. A RisingState board holds ids only, so use buildAttritionBoard for synthetic members.`,
    );
  }
  const authored = figure.strength;
  const birthYear = figure.dateRange.from;
  const expires = deathYear(figure);
  if (member.strength !== authored || member.birthYear !== birthYear || member.deathYear !== expires) {
    throw new Error(
      `Cannot build an attrition state: "${member.cardId}" declares strength ${member.strength} / ${member.birthYear}–${member.deathYear}, but the shipped card is strength ${authored} / ${birthYear}–${expires}. A RisingState board holds ids only and cannot express an override; use buildAttritionBoard for that board.`,
    );
  }
}

/**
 * Build a {@link RisingState} from fixture stacks of **shipped** cards.
 *
 * Intended for the state/save side of the attrition epic (the `resolve-slot`
 * fold, checkpoint round-trips): the returned state's board holds the same
 * stacks in the same order, with empty hand and deck piles so a suite's board
 * is exactly the fixture and nothing else.
 *
 * Because a state slot holds ids only, every member must name a shipped figure
 * on its own side **at its authored numbers**; declaring an override throws
 * ({@link buildAttritionBoard} is the builder for that). The resulting state
 * reads back to the same board through `stateBoardToLoopBoard`.
 *
 * @param stacks  The fixture stacks, in board order.
 * @param options The state's starting phase (defaults to `'idle'`).
 * @returns A fresh {@link RisingState} whose board holds every member.
 * @throws RangeError / Error exactly as {@link buildAttritionBoard} does, plus
 *   when a member is not a shipped card on its side or its declared numbers
 *   differ from the shipped figure's.
 */
export function buildAttritionState(
  stacks: readonly AttritionStack[],
  options: BuildAttritionStateOptions = {},
): RisingState {
  validateStacks(stacks);
  const board: BoardSlot[] = Array.from({ length: BOARD_SLOT_COUNT }, () => ({
    player: [],
    adversary: [],
  }));
  for (const stack of stacks) {
    for (const member of stack.members) {
      assertStateExpressible(stack, member);
      const slot = board[stack.slotIndex]!;
      board[stack.slotIndex] =
        stack.side === 'player'
          ? {
              ...slot,
              player: [
                ...slot.player,
                {
                  spiritId: member.cardId,
                  eraId: ROSTER.spirits.find((spirit) => spirit.id === member.cardId)!.eraId,
                  year: member.birthYear,
                },
              ],
            }
          : {
              ...slot,
              adversary: [
                ...slot.adversary,
                {
                  adversaryId: member.cardId,
                  eraId: ADVERSARIES.find((adversary) => adversary.id === member.cardId)!.eraId,
                },
              ],
            };
    }
  }
  return {
    ...createInitialState({
      startingHand: [],
      adversaryHand: [],
      drawDeck: [],
      adversaryDeck: [],
    }),
    phase: options.phase ?? 'idle',
    board,
  };
}
