/**
 * 1916: The Rising — the bounded, deterministic adversary search skeleton.
 *
 * **Algorithm.** A bounded, deterministic **negamax/expectimax** search over
 * the existing enumerated action space. The adversary is the maximising player
 * at every adversary ply; the player's reply is the single minimising move
 * supplied by a policy-local reply model (the hook the next child wires — see
 * {@link AdversaryReplyModel}). The search reads:
 *
 * ```
 * adversary (root)  →  player reply  →  adversary (leaf)
 * ```
 *
 * which is {@link ADVERSARY_SEARCH_DEPTH} = **2 adversary plies** (3 plies
 * including the player's reply). The **leaf evaluator** is the shipped
 * {@link ./TheRisingAdversary.scoreTimelinePlay} family (which itself reads
 * {@link ./TheRisingAdversary.evaluateAdversaryPlay} and the shared face-off
 * arithmetic), never a copy of the rules arithmetic, so the search's judgement
 * of a position cannot drift from the resolver's.
 *
 * **Branching factor.** Root and reply-side actions both come from
 * {@link ./TheRisingPlays.enumerateHandPlays} — at the confirmed five-card hand
 * cap that is at most `2 ** HAND_CAP - 1` = 31 plays per slot across
 * `BOARD_SLOT_COUNT` = 5 slots, i.e. ≤ 155 candidates per ply. A naive two-ply
 * walk would multiply into the player's reply space and stall the browser turn
 * loop; the hard budget below keeps a decision interactive.
 *
 * **Budget.** {@link SEARCH_VISIT_BUDGET} is the exported, hard per-decision
 * visit cap: one visit is one adversary action fully evaluated at any ply. When
 * the budget is reached the search stops and returns the best action found so
 * far by the same deterministic order — never a partially evaluated action, and
 * never a choice that depends on any non-deterministic iteration order.
 *
 * **Determinism contract.** The same state always yields the same decision:
 * there is no `Math.random()` anywhere in this module, no dependence on
 * `Map`/`Set` iteration order (the board-signature key sorts before it is
 * built), and every tie is broken by a declared total order — fewer cards,
 * then the lowest slot, then the earliest hand position. Duplicate board
 * positions are deduplicated through a stable board-signature transposition
 * cache ({@link boardSignature}).
 *
 * **Information parity.** The signature key encodes the visible board, the
 * adversary's own hand and the two decks' **sizes** only; it never encodes a
 * hidden **order** (the player's hand or draw-deck order, the adversary's
 * draw-deck order, or the order within either hand). The precise public/private
 * boundary is the reply-model child's parity contract; this module makes the
 * split mechanical so that contract can be tightened without touching the
 * search.
 *
 * The module is deliberately pure and renderer-free. It changes **no** decision
 * the shipped game makes yet: it is the first code slice of the planner, and
 * the wiring into {@link ./TheRisingAdversary.adversaryDecision} is a later
 * child's work.
 *
 * @module TheRisingAdversarySearch
 */

import { ADVERSARIES, isMomentId, type AdversaryDeck } from './TheRisingContent';
import { enumerateHandPlays } from './TheRisingPlays';
import {
  evaluateAdversaryPlay,
  isAdversaryCardOnBoard,
  isPlayGateLegal,
  orderAdversaryPlay,
  scoreTimelinePlay,
  type AdversaryTurnOptions,
} from './TheRisingAdversary';
import type { RisingState } from './TheRisingState';

/**
 * The hard per-decision visit budget. One visit is one adversary action fully
 * evaluated at any ply (root or reply-side). The ceiling of the three beams the
 * design record names (`8 + 8×6 + 8×6×8 = 440`) sits below this, so the default
 * `512` always admits the full bounded walk; a decision that exceeds it is a
 * bug, never a tuning signal. A value of `1` reduces the search to a greedy
 * one-ply pass (the leaf scores the root action directly).
 */
export const SEARCH_VISIT_BUDGET = 512;

/**
 * The number of adversary plies the search walks: the adversary's own play,
 * then the player's reply, then the adversary's follow-up. With the skeleton's
 * passive reply model the reply is `null`, so the walk degenerates to one
 * adversary ply and {@link AdversarySearchResult.depthReached} reports `1`.
 */
export const ADVERSARY_SEARCH_DEPTH = 2;

/** The player's reply model — the minimising half of the negamax search. */
export interface AdversaryReplyModel {
  /**
   * The player's best reply: given the state **after the adversary's play has
   * been projected onto the board** (cards out of hand, laid at the target
   * slot, no face-off resolved yet), return the state after the player's
   * chosen reply resolves, or `null` when the player has no reply to model.
   *
   * A `null` reply stops the recursion and the position is scored as a leaf
   * (the root action's own placement score) — the greedy one-ply behaviour.
   * The next child supplies a real opponent model; the skeleton ships
   * {@link PASSIVE_REPLY_MODEL}, which returns `null`.
   */
  readonly reply: (
    state: RisingState,
    options: AdversarySearchOptions,
  ) => RisingState | null;
}

/**
 * The skeleton's default reply model: the player does **not** reply, so the
 * search degenerates to a greedy one-ply pass (identical to the shipped
 * decision). It exists so the search compiles, runs and is testable before the
 * next child supplies the real opponent model; it is the seam the parity
 * contract is nailed onto.
 */
export const PASSIVE_REPLY_MODEL: AdversaryReplyModel = {
  reply: () => null,
};

/** Options accepted by {@link searchAdversaryAction}. */
export interface AdversarySearchOptions extends AdversaryTurnOptions {
  /** The per-decision visit budget (defaults to {@link SEARCH_VISIT_BUDGET}). */
  readonly nodeBudget?: number;
  /** The player reply model (defaults to {@link PASSIVE_REPLY_MODEL}). */
  readonly replyModel?: AdversaryReplyModel;
}

/** One gate-legal adversary play, in deterministic stack order. */
export interface AdversarySearchAction {
  /** The board slot every card of the play lands in. */
  readonly slotIndex: number;
  /** Every card of the play, in {@link orderAdversaryPlay} stack order. */
  readonly cardIds: readonly string[];
  /** The play's hand positions, ascending (the deterministic tie-break input). */
  readonly handIndexes: readonly number[];
}

/** The result of {@link searchAdversaryAction}. */
export interface AdversarySearchResult {
  /** The chosen play. */
  readonly action: AdversarySearchAction;
  /** The leaf-evaluated minimax value of the chosen play; higher is better. */
  readonly value: number;
  /** How many visits the search consumed before deciding. */
  readonly visitsSpent: number;
  /** The deepest adversary ply actually walked (`1` for the passive reply). */
  readonly depthReached: number;
  /** The root position's {@link boardSignature}. */
  readonly boardSignature: string;
}

/**
 * A stable board-signature key for the transposition cache and the tests.
 *
 * The key encodes the **visible board** — per slot, per side, the ordered stack
 * of card ids together with each member's persisted strength reduction and
 * moment — the adversary's own hand as a sorted set, and the two decks'
 * **sizes**. It deliberately excludes every hidden **order** and hidden
 * **content**: the player's hand, the player's draw-deck order, the adversary's
 * draw-deck order and the order within either hand never enter the key.
 * `Map`/`Set` iteration order never influences it (the hand is copied and
 * sorted before serialisation), so the same position always hashes to the same
 * string and two positions differing only in a hidden order share one key.
 *
 * @param state The state to key (never mutated).
 */
export function boardSignature(state: RisingState): string {
  const board = state.board.map((slot) => ({
    player: slot.player.map((member) => [
      member.spiritId,
      member.strengthReduction ?? 0,
      member.momentId ?? '',
    ]),
    adversary: slot.adversary.map((member) => [
      member.adversaryId,
      member.strengthReduction ?? 0,
      member.momentId ?? '',
    ]),
  }));
  return JSON.stringify({
    board,
    adversaryHand: [...state.adversaryHand].sort(),
    adversaryDeckSize: state.adversaryDeck.length,
    playerDeckSize: state.drawDeck.length,
  });
}

/** The declared total order over candidates: fewer cards, lowest slot, then hand order. */
function compareSearchActions(
  left: AdversarySearchAction,
  right: AdversarySearchAction,
): number {
  if (left.cardIds.length !== right.cardIds.length) {
    return left.cardIds.length - right.cardIds.length;
  }
  if (left.slotIndex !== right.slotIndex) {
    return left.slotIndex - right.slotIndex;
  }
  const count = Math.max(left.handIndexes.length, right.handIndexes.length);
  for (let index = 0; index < count; index += 1) {
    const leftIndex = left.handIndexes[index] ?? -1;
    const rightIndex = right.handIndexes[index] ?? -1;
    if (leftIndex !== rightIndex) {
      return leftIndex - rightIndex;
    }
  }
  return 0;
}

/**
 * Every gate-legal, coexisting adversary play from `state`, ordered by the
 * declared total order ({@link compareSearchActions}: fewer cards, then lowest
 * slot, then hand order).
 *
 * This is the search's single source of actions: the candidate space comes
 * from `enumerateHandPlays`, and legality from the shared placement gate
 * ({@link isPlayGateLegal}) — **no second legality path** — with moment cards,
 * cards already on the board and non-coexisting plays dropped exactly as the
 * shipped candidate ranking drops them. Batch-eligibility (`mayPlayBatchInto`)
 * is deliberately **not** applied here: it is a policy knob, not a legality
 * gate, and the search's own ordering supersedes it.
 */
function enumerateSearchActions(
  state: RisingState,
  options: AdversarySearchOptions,
): AdversarySearchAction[] {
  const deck: AdversaryDeck = options.deck ?? ADVERSARIES;
  const hand = state.adversaryHand.filter((id) => !isMomentId(id));
  const actions: AdversarySearchAction[] = [];
  for (const play of enumerateHandPlays(hand)) {
    const ordered = orderAdversaryPlay(play.cardIds, deck);
    if (ordered.some((id) => isAdversaryCardOnBoard(state, id))) {
      continue;
    }
    if (!isPlayGateLegal(state, play.slotIndex, ordered, options)) {
      continue;
    }
    const evaluation = evaluateAdversaryPlay(state, play.slotIndex, ordered, options);
    if (!evaluation || !evaluation.coexisting) {
      continue;
    }
    actions.push({
      slotIndex: play.slotIndex,
      cardIds: ordered,
      handIndexes: play.handIndexes,
    });
  }
  return actions.sort(compareSearchActions);
}

/** Mutable progress shared across one search: the budget and the depth reached. */
interface SearchProgress {
  readonly limit: number;
  visits: number;
  depthReached: number;
}

/** Consume one visit when the budget still allows it; `false` when exhausted. */
function visit(progress: SearchProgress): boolean {
  if (progress.visits >= progress.limit) {
    return false;
  }
  progress.visits += 1;
  return true;
}

/**
 * The leaf score of `action` from `state`: the shipped
 * {@link scoreTimelinePlay} score, or `null` when the play cannot be scored
 * (a non-coexisting contest — the enumeration already dropped those, so this is
 * a defensive guard, never a second arithmetic path).
 */
function leafScore(
  state: RisingState,
  action: AdversarySearchAction,
  options: AdversarySearchOptions,
): number | null {
  const timeline = scoreTimelinePlay(state, action.slotIndex, action.cardIds, options);
  return timeline === null ? null : timeline.score;
}

/**
 * The state after the adversary's play `action` is projected onto the board:
 * the play's cards appended to the target slot's adversary stack (in stack
 * order) and removed from hand. Pure — the face-off is **not** resolved here;
 * resolution is the reply model's (and the next child's) parity work.
 */
function applyAdversaryAction(
  state: RisingState,
  action: AdversarySearchAction,
  options: AdversarySearchOptions,
): RisingState {
  const deck = options.deck ?? ADVERSARIES;
  const playMembers = action.cardIds.map((id) => ({
    adversaryId: id,
    eraId: deck.find((card) => card.id === id)?.eraId ?? '',
  }));
  const committed = new Set(action.cardIds);
  const board = state.board.map((slot, index) =>
    index === action.slotIndex
      ? { ...slot, adversary: [...slot.adversary, ...playMembers] }
      : slot,
  );
  return {
    ...state,
    board,
    adversaryHand: state.adversaryHand.filter((id) => !committed.has(id)),
  };
}

/**
 * The adversary's best value at `state` with `depth` adversary plies remaining,
 * or `null` when no action was fully evaluated (no legal action, or the budget
 * was exhausted before the first action's expansion). The transposition cache
 * keyed on {@link boardSignature} deduplicates duplicate positions so a
 * repeated board shape is not re-walked.
 */
function evaluatePosition(
  state: RisingState,
  depth: number,
  progress: SearchProgress,
  options: AdversarySearchOptions,
  replyModel: AdversaryReplyModel,
  cache: Map<string, number | null>,
): number | null {
  const key = `${depth}:${boardSignature(state)}`;
  const cached = cache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const actions = enumerateSearchActions(state, options);
  let best: number | null = null;
  for (const action of actions) {
    if (!visit(progress)) {
      break; // budget reached: return the best fully evaluated action so far
    }
    const value = evaluateAction(state, action, depth, progress, options, replyModel, cache);
    if (value !== null && (best === null || value > best)) {
      best = value;
    }
  }
  cache.set(key, best);
  return best;
}

/**
 * The value of taking `action` from `state` at `depth` adversary plies: the
 * leaf score at depth 1, otherwise the action projected, the player's reply
 * consulted and the position recursed at `depth - 1`. Returns `null` when the
 * action cannot be fully evaluated (an unscorable play, or the budget ran out
 * inside the reply-side expansion) — a `null` action is never chosen.
 */
function evaluateAction(
  state: RisingState,
  action: AdversarySearchAction,
  depth: number,
  progress: SearchProgress,
  options: AdversarySearchOptions,
  replyModel: AdversaryReplyModel,
  cache: Map<string, number | null>,
): number | null {
  if (depth <= 1) {
    return leafScore(state, action, options);
  }
  const afterAdversary = applyAdversaryAction(state, action, options);
  const afterReply = replyModel.reply(afterAdversary, options);
  if (afterReply === null) {
    // No reply modelled: the position is a leaf (greedy one-ply behaviour).
    return leafScore(state, action, options);
  }
  progress.depthReached = Math.max(progress.depthReached, depth);
  return evaluatePosition(afterReply, depth - 1, progress, options, replyModel, cache);
}

/**
 * The bounded, deterministic adversary search entry point.
 *
 * Enumerates the root actions from {@link enumerateHandPlays} filtered by the
 * shared placement gate, walks {@link ADVERSARY_SEARCH_DEPTH} adversary plies
 * (adversary → player reply → adversary leaf) with the leaf scored by
 * {@link scoreTimelinePlay}, and returns the highest-scoring action. The visit
 * budget ({@link AdversarySearchOptions.nodeBudget}, default
 * {@link SEARCH_VISIT_BUDGET}) caps the walk; when it is reached the best fully
 * evaluated action so far is returned in the same deterministic order. Ties
 * resolve by the declared total order — fewer cards, then the lowest slot, then
 * the earliest hand position.
 *
 * Pure and deterministic: the same state and options always yield the same
 * {@link AdversarySearchResult}, including the same `visitsSpent`. Returns
 * `null` when no gate-legal, coexisting play exists.
 */
export function searchAdversaryAction(
  state: RisingState,
  options: AdversarySearchOptions = {},
): AdversarySearchResult | null {
  const budget =
    typeof options.nodeBudget === 'number' && Number.isFinite(options.nodeBudget)
      ? options.nodeBudget
      : SEARCH_VISIT_BUDGET;
  const replyModel = options.replyModel ?? PASSIVE_REPLY_MODEL;
  const progress: SearchProgress = { limit: budget, visits: 0, depthReached: 1 };
  const cache = new Map<string, number | null>();
  const rootActions = enumerateSearchActions(state, options);
  let best: { action: AdversarySearchAction; value: number } | null = null;
  for (const action of rootActions) {
    if (!visit(progress)) {
      break;
    }
    const value = evaluateAction(
      state,
      action,
      ADVERSARY_SEARCH_DEPTH,
      progress,
      options,
      replyModel,
      cache,
    );
    if (value !== null && (best === null || value > best.value)) {
      best = { action, value };
    }
  }
  if (best === null) {
    return null;
  }
  return {
    action: best.action,
    value: best.value,
    visitsSpent: progress.visits,
    depthReached: progress.depthReached,
    boardSignature: boardSignature(state),
  };
}
