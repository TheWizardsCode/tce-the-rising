/**
 * 1916: The Rising — the "what counts as one play" enumeration.
 *
 * A **play** is a *non-empty* subset of a hand whose cards all land in the
 * **same** board slot (RISE-0MVSRU8FA008O1W4, the enumeration slice of the
 * card-stacking epic RISE-0MVOHRK1Z008MEN2). A one-card play is the ordinary
 * placement; a two-or-more-card play is the multi-card play that costs the
 * turn's single action. Playing into two different slots is never one play —
 * that stays one action per card.
 *
 * {@link enumerateHandPlays} is the **single source of truth** for that set.
 * It is pure, deterministic and renderer-free, so the placement gate, the
 * adversary policy and the multi-card selection UI can all read the same
 * candidate space instead of re-deriving subsets (and drifting from) each
 * other.
 *
 * **Order.** Plays are returned slot by slot (in the order the caller asks for
 * slots, ascending by default), and within a slot by **increasing play size,
 * then hand order** (lexicographic by hand position). The order is total, so
 * the adversary's tie-break and a replayed undo step produce identical
 * results.
 *
 * **Bound.** The confirmed hand cap is {@link HAND_CAP} = 5 cards, so one slot
 * offers at most `2 ** HAND_CAP - 1` = {@link MAX_PLAYS_PER_SLOT} non-empty
 * subsets, and one action against {@link BOARD_SLOT_COUNT} = 5 slots considers
 * at most {@link MAX_PLAY_CANDIDATES} candidates. A hand longer than the cap
 * is a state-invariant violation, so enumeration refuses it loudly rather than
 * letting the search space grow exponentially.
 *
 * **Additive by design.** The enumeration adds a candidate space beside the
 * shipped rules; it changes no existing gate, resolution or test. The shipped
 * contested-vs-empty gate split, void guard, full-strength support, the
 * symmetric damage exchange, the drawn-duel tie rule (both cards removed,
 * nothing scored) and "VP = removed opposing base strength" suites keep
 * passing unchanged — that unchanged suite is the safety net for
 * the later board-shape change. Consumers (the placement gate, the adversary
 * policy, the selection UI) adopt this helper in the stacking children; this
 * module only defines the space.
 *
 * @module TheRisingPlays
 */

import { BOARD_SLOT_COUNT, HAND_CAP, isValidSlotIndex } from './TheRisingState';

/**
 * The most non-empty plays one board slot can offer: `2 ** HAND_CAP - 1`
 * (31 with the confirmed five-card hand cap).
 */
export const MAX_PLAYS_PER_SLOT = 2 ** HAND_CAP - 1;

/**
 * The most candidate plays a single action can consider: one slot's plays for
 * every board slot (`(2 ** HAND_CAP - 1) * BOARD_SLOT_COUNT`, 155 with the
 * confirmed caps).
 */
export const MAX_PLAY_CANDIDATES = MAX_PLAYS_PER_SLOT * BOARD_SLOT_COUNT;

/** Every board slot, ascending — the default slot fan-out. */
const ALL_BOARD_SLOTS: readonly number[] = Array.from(
  { length: BOARD_SLOT_COUNT },
  (_, slotIndex) => slotIndex,
);

/**
 * One play: the cards taken together from a hand and the single slot they
 * land in.
 *
 * `handIndexes` are the play's positions in the hand, ascending, so the play
 * reads in hand order; `cardIds` are the same cards as ids. A play is never
 * empty and never spans slots.
 */
export interface HandPlay {
  /** The board slot every card in the play lands in. */
  readonly slotIndex: number;
  /** The play's hand positions, ascending. */
  readonly handIndexes: readonly number[];
  /** The play's card ids, in hand order. */
  readonly cardIds: readonly string[];
}

/** A subset of a hand, independent of the slot it will land in. */
interface HandSubset {
  readonly handIndexes: readonly number[];
  readonly cardIds: readonly string[];
}

/**
 * Every non-empty subset of `hand`, in increasing size then hand order.
 *
 * Combinations are generated lexicographically by hand position, so size 1
 * yields `[0]`, `[1]`, … and size 2 yields `[0, 1]`, `[0, 2]`, … in hand
 * order. Pure: the hand is only read.
 */
function enumerateHandSubsets(hand: readonly string[]): readonly HandSubset[] {
  const subsets: HandSubset[] = [];
  for (let size = 1; size <= hand.length; size += 1) {
    const positions = Array.from({ length: size }, (_, index) => index);
    for (;;) {
      subsets.push({
        handIndexes: [...positions],
        cardIds: positions.map((position) => hand[position]),
      });
      // Advance to the lexicographically next combination of this size: bump
      // the right-most position that can still move right, then reset every
      // position after it to the tightest run that follows.
      let cursor = size - 1;
      while (cursor >= 0 && positions[cursor] === hand.length - size + cursor) {
        cursor -= 1;
      }
      if (cursor < 0) {
        break;
      }
      positions[cursor] += 1;
      for (let next = cursor + 1; next < size; next += 1) {
        positions[next] = positions[next - 1] + 1;
      }
    }
  }
  return subsets;
}

/**
 * Every legal non-empty play from `hand` into the requested board slots.
 *
 * A play is a non-empty subset of the hand whose cards all land in **one**
 * slot. The result contains only the candidate space — whether a candidate is
 * actually placeable (the eligibility, ordering and occupancy gates) is the
 * placement gate's decision, not this helper's.
 *
 * Deterministic, pure and renderer-free: slots are visited in the caller's
 * order (ascending board order by default, duplicate and out-of-range slot
 * indexes ignored) and each slot's plays are ordered by increasing play size,
 * then hand order. The hand is assumed to hold unique card ids, as the state
 * machine's hand invariant guarantees.
 *
 * @param hand        The cards in hand, in hand order.
 * @param slotIndexes The board slots to enumerate, defaulting to every board
 *                    slot in ascending order.
 * @returns Every non-empty play, each tagged with its single target slot.
 * @throws RangeError when the hand exceeds {@link HAND_CAP} — the confirmed
 *         hand cap, beyond which the enumeration is exponential and the state
 *         is already invalid.
 */
export function enumerateHandPlays(
  hand: readonly string[],
  slotIndexes: readonly number[] = ALL_BOARD_SLOTS,
): readonly HandPlay[] {
  if (hand.length > HAND_CAP) {
    throw new RangeError(
      `Cannot enumerate plays for a ${hand.length}-card hand: the hand cap is ${HAND_CAP}.`,
    );
  }
  const subsets = enumerateHandSubsets(hand);
  const slots = [...new Set(slotIndexes)].filter(isValidSlotIndex);
  const plays: HandPlay[] = [];
  for (const slotIndex of slots) {
    for (const subset of subsets) {
      plays.push({
        slotIndex,
        handIndexes: subset.handIndexes,
        cardIds: subset.cardIds,
      });
    }
  }
  return plays;
}
