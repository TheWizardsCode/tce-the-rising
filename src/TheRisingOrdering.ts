/**
 * The Rising — ordered-placement predicate (RISE-0MVLFNI8I004PK1B).
 *
 * The single source of truth for the chronological-placement rule: a card may
 * only be placed where its death year keeps the **same-side** occupied row of
 * the shared five-slot board in **non-decreasing order left → right**. Gaps
 * (empty slots) and equal death years are legal; the other side's cards never
 * constrain a placement; an invalid slot index is illegal.
 *
 * The predicate is pure and renderer-free. The rules layer
 * ({@link ./TheRisingRules}) re-exports everything for its public API; the
 * state machine ({@link ./TheRisingState}) enforces the same rule in the
 * `adversary-play` transition; the adversary policy
 * ({@link ./TheRisingAdversary}) and the headless harness filter candidates
 * with it — so UI highlights, drag-drop validation, the AI and the tests all
 * share exactly one implementation.
 *
 * @module TheRisingOrdering
 */

import {
  BOARD_SLOT_COUNT,
  isValidSlotIndex,
} from './TheRisingState';
import {
  deathYear,
  type Adversary,
  type Spirit,
} from './TheRisingContent';

/** Which side of the shared board a card sits on. */
export type BoardSide = 'player' | 'adversary';

/**
 * A card committed to a slot of the confirmed shared board.
 *
 * `deathYear` is the card's death date (`dateRange.to`), the key the
 * chronological ordering rule, the +1 bonus and the clock operate on.
 */
export interface BoardCard {
  /** The spirit or adversary id. */
  readonly cardId: string;
  /** Which side the card sits on. */
  readonly side: BoardSide;
  /** The board slot the card occupies (`0`…{@link BOARD_SLOT_COUNT}−1). */
  readonly slotIndex: number;
  /** Base strength in a face-off (`1`–`3`). */
  readonly strength: number;
  /** The card's death year. */
  readonly deathYear: number;
}

/**
 * The confirmed shared board: a flat set of {@link BoardCard}s, at most one
 * card per side per slot.
 */
export interface LoopBoard {
  readonly cards: readonly BoardCard[];
}

/**
 * Produce a {@link BoardCard} for a roster figure (spirit or adversary) at a
 * board slot.
 *
 * The card's death year is the figure's `dateRange.to` via
 * {@link deathYear} — the value the chronological ordering rule, the +1 bonus
 * and the death-date clock operate on (RISE-0MV75X0CS0059QL1; F3 AC1).
 *
 * @param figure    The spirit or adversary to commit to the board.
 * @param side      Which side of the board the card sits on.
 * @param slotIndex The board slot the card occupies.
 */
export function figureToBoardCard(
  figure: Spirit | Adversary,
  side: BoardSide,
  slotIndex: number,
): BoardCard {
  return {
    cardId: figure.id,
    side,
    slotIndex,
    strength: figure.strength,
    deathYear: deathYear(figure),
  };
}

/** The card at `(side, slotIndex)`, or `undefined` when the slot is empty on that side. */
export function boardCardAt(
  board: LoopBoard,
  side: BoardSide,
  slotIndex: number,
): BoardCard | undefined {
  return board.cards.find(
    (card) => card.side === side && card.slotIndex === slotIndex,
  );
}

/** Whether a side has placed a card at `slotIndex`. */
export function boardSideAt(
  board: LoopBoard,
  side: BoardSide,
  slotIndex: number,
): boolean {
  return boardCardAt(board, side, slotIndex) !== undefined;
}

/**
 * A same-side card that blocks a candidate placement.
 *
 * `side` tells which side of the candidate slot the constraining card sits
 * on: a **left** card that died **later** than the candidate, or a **right**
 * card that died **earlier** than the candidate, would break the row's
 * non-decreasing left → right order.
 */
export interface OrderingViolation {
  /** The board slot of the constraining card. */
  readonly slotIndex: number;
  /** The constraining card's death year. */
  readonly deathYear: number;
  /** Whether the constraining card sits left or right of the candidate slot. */
  readonly side: 'left' | 'right';
}

/**
 * Every same-side card that the candidate placement would put out of order.
 *
 * The resulting same-side occupied row (existing cards plus the candidate at
 * `slotIndex`) must be **non-decreasing** left → right; gaps and equal death
 * years are legal. Every violating card is reported, in slot order, so the
 * caller can name the constraining neighbour(s) and year(s). An invalid slot
 * index reports no violations ({@link canPlaceInOrder} then rejects it).
 */
export function findOrderingViolations(
  board: LoopBoard,
  side: BoardSide,
  slotIndex: number,
  candidateDeathYear: number,
): readonly OrderingViolation[] {
  if (!isValidSlotIndex(slotIndex)) {
    return [];
  }
  const violations: OrderingViolation[] = [];
  for (const card of board.cards) {
    if (card.side !== side || card.slotIndex === slotIndex) {
      continue;
    }
    if (card.slotIndex < slotIndex && card.deathYear > candidateDeathYear) {
      violations.push({ slotIndex: card.slotIndex, deathYear: card.deathYear, side: 'left' });
    } else if (card.slotIndex > slotIndex && card.deathYear < candidateDeathYear) {
      violations.push({ slotIndex: card.slotIndex, deathYear: card.deathYear, side: 'right' });
    }
  }
  return violations.sort((a, b) => a.slotIndex - b.slotIndex);
}

/**
 * Whether placing a card with `candidateDeathYear` at `slotIndex` keeps the
 * side's occupied row in **non-decreasing** death-year order left → right.
 *
 * Pure, deterministic and renderer-free. Gaps (empty slots), equal death
 * years, an empty side and a single placed card are all legal; an invalid
 * slot index is illegal; the other side's cards never constrain the result.
 *
 * @param board               The flat board to check against.
 * @param side                The side whose row must stay ordered.
 * @param slotIndex           The candidate slot.
 * @param candidateDeathYear  The death year of the candidate card.
 */
export function canPlaceInOrder(
  board: LoopBoard,
  side: BoardSide,
  slotIndex: number,
  candidateDeathYear: number,
): boolean {
  if (!isValidSlotIndex(slotIndex)) {
    return false;
  }
  return findOrderingViolations(board, side, slotIndex, candidateDeathYear).length === 0;
}

/**
 * The reader-facing rejection message for an out-of-order placement.
 *
 * Shared by the rules layer ({@link ./TheRisingRules.canPlaceFromHand}) and
 * the pure state machine's `adversary-play` transition so both sides refuse an
 * out-of-order play with identical, actionable copy that names the
 * constraining neighbour slot(s) and death year(s).
 *
 * @param violations The blocking cards from {@link findOrderingViolations}.
 * @param card       The candidate card's display name.
 * @param deathYear  The candidate card's death year.
 * @param slotIndex  The candidate slot.
 */
export function describeOrderingViolations(
  violations: readonly OrderingViolation[],
  card: string,
  deathYear: number,
  slotIndex: number,
): string {
  const parts = violations.map((violation) =>
    violation.side === 'left'
      ? `the card in slot ${violation.slotIndex} died ${violation.deathYear}, `
        + `later than ${card}'s ${deathYear}`
      : `the card in slot ${violation.slotIndex} died ${violation.deathYear}, `
        + `earlier than ${card}'s ${deathYear}`,
  );
  return (
    `Cannot place ${card} in slot ${slotIndex}: the timeline must stay in `
    + `order left to right — ${parts.join('; ')}.`
  );
}
