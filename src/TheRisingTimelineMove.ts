/**
 * 1916: The Rising — timeline stack repositioning.
 *
 * A player may reposition the stack they own from its timeline slot to a
 * **directly adjacent, completely empty** slot as their one action for the
 * turn (RISE-0MWJNMYZ4002CK5V). A full stack moves **as a unit** — no
 * partial-stack moves — and a contest the player does not own is never
 * movable by them.
 *
 * This module is the **single legality seam** for the mechanic. The boolean
 * predicate ({@link canMoveStackOnTimeline}), the applied move
 * ({@link moveStackOnTimeline}) and the `move-timeline-card` state transition
 * all route through {@link evaluateMoveStackOnTimeline}, so the verdict and the
 * committed board can never disagree.
 *
 * It lives in its **own** module — mirroring {@link ./TheRisingOrdering} — so
 * the pure state machine can share exactly the same implementation as the rules
 * layer and the renderer without an import cycle: this file imports only
 * **types** from {@link ./TheRisingState}, never a runtime binding.
 *
 * @module TheRisingTimelineMove
 */

import { illegalAction, legalAction, type LegalityResult } from '@rule-engine';
import type { BoardSide } from './TheRisingOrdering';
import type { RisingState } from './TheRisingState';

/**
 * The number of stack members on `side` at a board slot (`0` when the side is
 * empty or the slot is out of range).
 *
 * A local, runtime-free read of the per-side stack length so this module needs
 * no runtime import of the state module (avoiding the import cycle that
 * `TheRisingState` → `TheRisingTimelineMove` would otherwise create). It is
 * deliberately identical to the state's `stackDepth` occupancy rule.
 */
function stackLength(
  state: RisingState,
  slotIndex: number,
  side: BoardSide,
): number {
  const slot = Number.isInteger(slotIndex) ? state.board[slotIndex] : undefined;
  if (!slot) {
    return 0;
  }
  return side === 'player' ? slot.player.length : slot.adversary.length;
}

/** Whether `slotIndex` is a whole-number index into the state's board. */
function isValidSlot(state: RisingState, slotIndex: number): boolean {
  return Number.isInteger(slotIndex) && slotIndex >= 0 && slotIndex < state.board.length;
}

/**
 * Explain whether a side's stack may be repositioned to an adjacent slot.
 *
 * A move is legal only when:
 * - both slots are valid board slots;
 * - the source and target are **directly adjacent** (`|target − source| = 1`);
 * - the source holds at least one card of the moving side's stack;
 * - the target is **completely empty** — no card from either side.
 *
 * The predicate never inspects the hand and never re-orders the board: it is a
 * pure, immutable read of the current slot occupancy. Phase/turn-action gating
 * is the `move-timeline-card` state transition's decision, not this predicate's.
 *
 * @param state        The state the move would be made in.
 * @param sourceSlot   The slot holding the stack that would move.
 * @param targetSlot   The adjacent slot the stack would move into.
 * @param side         The side that owns the moving stack (defaults to `'player'`).
 */
export function evaluateMoveStackOnTimeline(
  state: RisingState,
  sourceSlot: number,
  targetSlot: number,
  side: BoardSide = 'player',
): LegalityResult {
  if (!isValidSlot(state, sourceSlot)) {
    return illegalAction(`Slot ${sourceSlot} is not a valid board slot.`);
  }
  if (!isValidSlot(state, targetSlot)) {
    return illegalAction(`Slot ${targetSlot} is not a valid board slot.`);
  }
  if (sourceSlot === targetSlot) {
    return illegalAction('A stack cannot move to the slot it already occupies.');
  }
  if (Math.abs(targetSlot - sourceSlot) !== 1) {
    return illegalAction(
      `A stack may only move to an adjacent slot; slot ${targetSlot} is not adjacent to slot ${sourceSlot}.`,
    );
  }
  if (stackLength(state, sourceSlot, side) === 0) {
    return illegalAction(`Slot ${sourceSlot} holds no ${side} stack to move.`);
  }
  // Completely empty: neither the mover nor the opponent may hold the target.
  // An adversary stack in the target is therefore never a legal destination.
  if (
    stackLength(state, targetSlot, 'player') > 0 ||
    stackLength(state, targetSlot, 'adversary') > 0
  ) {
    return illegalAction(
      `Slot ${targetSlot} is not empty; a stack may only move into a completely empty slot.`,
    );
  }
  return legalAction();
}

/**
 * Whether a side's stack may be repositioned from `sourceSlot` to
 * `targetSlot`.
 *
 * Boolean form of {@link evaluateMoveStackOnTimeline} for callers that only need
 * the verdict (renderer highlight, drag validation, adapter wiring).
 */
export function canMoveStackOnTimeline(
  state: RisingState,
  sourceSlot: number,
  targetSlot: number,
  side: BoardSide = 'player',
): boolean {
  return evaluateMoveStackOnTimeline(state, sourceSlot, targetSlot, side).legal;
}

/**
 * The outcome of attempting a timeline stack move: the new state (unchanged
 * when the move is illegal) and the legality verdict carrying the reason.
 *
 * Mirrors `PlayResult`/`TransitionResult`: the rules layer never throws, so a
 * caller distinguishes a refused move from an applied one by `result.legal`
 * and reads the next state from `state`.
 */
export interface StackMoveResult {
  /** The state after the move (the input state when the move is illegal). */
  readonly state: RisingState;
  /** The legality verdict — legal when the whole stack moved. */
  readonly result: LegalityResult;
}

/**
 * Atomically reposition a side's stack from one slot to an adjacent, completely
 * empty slot.
 *
 * The entire stack moves **as a unit** (no partial-stack moves): the source
 * slot is emptied and the target receives the same bottom → top member order,
 * so stack depth, order and every persisted member field are preserved. The
 * move is validated through {@link evaluateMoveStackOnTimeline} — the one
 * legality seam — and an illegal request returns the input state **untouched**
 * with the rejection reason, so a failed move can never half-apply.
 *
 * The helper is a pure board rewrite: it does not change the phase, the hand,
 * the draw deck, the score or the turn number. Whether the move is this turn's
 * action (and whether the phase permits it at all) is the `move-timeline-card`
 * state transition's decision; this function performs the atomic repositioning
 * that transition commits.
 *
 * @param state        The state the move would be made in.
 * @param sourceSlot   The slot holding the stack that would move.
 * @param targetSlot   The adjacent slot the stack would move into.
 * @param side         The side that owns the moving stack (defaults to `'player'`).
 */
export function moveStackOnTimeline(
  state: RisingState,
  sourceSlot: number,
  targetSlot: number,
  side: BoardSide = 'player',
): StackMoveResult {
  const legality = evaluateMoveStackOnTimeline(state, sourceSlot, targetSlot, side);
  if (!legality.legal) {
    return { state, result: legality };
  }
  const board = state.board.map((slot, index) => {
    if (index === sourceSlot) {
      return side === 'player'
        ? { ...slot, player: [] }
        : { ...slot, adversary: [] };
    }
    if (index === targetSlot) {
      return side === 'player'
        ? { ...slot, player: slotPlayers(state, sourceSlot) }
        : { ...slot, adversary: slotAdversaries(state, sourceSlot) };
    }
    return slot;
  });
  return { state: { ...state, board }, result: legalAction() };
}

/** The player stack at `slotIndex`, bottom → top (empty when out of range). */
function slotPlayers(
  state: RisingState,
  slotIndex: number,
): RisingState['board'][number]['player'] {
  return state.board[slotIndex]?.player ?? [];
}

/** The adversary stack at `slotIndex`, bottom → top (empty when out of range). */
function slotAdversaries(
  state: RisingState,
  slotIndex: number,
): RisingState['board'][number]['adversary'] {
  return state.board[slotIndex]?.adversary ?? [];
}
