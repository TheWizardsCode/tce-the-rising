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
 * **Placement score at every ply (2026-12-19 audit ruling).** The acting play's
 * own placement score is part of the value at a non-leaf ply as well as at the
 * leaf, weighted by {@link REPLY_PLACEMENT_WEIGHT} so the modelled reply still
 * dominates the static heuristics while they refine otherwise-tied
 * continuations (epoch alignment, stack consolidation, coverage). Without it a
 * root action's date-fit and epoch terms were dropped whenever a reply was
 * modelled, leaving every slot tied and the lowest-slot tie-break free to place
 * a recent card in slot 0. The leaf's standing position also carries a convex
 * force-concentration term ({@link CONCENTRATION_WEIGHT}), rewarding strength
 * built up on a single slot over cards spread thinly across the timeline.
 * `docs/balance/ai-strength-2026-12-19.md` records the producer's rejection,
 * the diagnosis and the measured re-baseline.
 *
 * **Information parity.** The signature key encodes the visible board, the
 * adversary's own hand and the two decks' **sizes** only; it never encodes a
 * hidden **order** (the player's hand or draw-deck order, the adversary's
 * draw-deck order, or the order within either hand). The precise public/private
 * boundary is the reply-model child's parity contract; this module makes the
 * split mechanical so that contract can be tightened without touching the
 * search.
 *
 * **Player reply model** ({@link choosePlayerReply}, {@link enumeratePlayerReplies},
 * {@link REPLY_PLAYER_WEIGHTS}). The policy-local, deterministic opponent model
 * that scores the player's best **single-card** reply from public information
 * only — the visible board, the shared resolver and a declared weight set — and
 * returns the best reply by a total order (score desc, then lowest slot, then
 * card id). It reproduces the harness's `scorePlayerPlay` terms `vpSwing`,
 * `denial`, `ownLoss`, `claim`, `hold` and `supportDelta` verbatim through the
 * shared resolver, and deliberately diverges in four documented, bounded ways:
 * (1) multi-card (stacked) replies are excluded; (2) the candidate pool is the
 * public unseen roster — a superset of the real hand, so the model over-prices
 * the player's options; (3) `tempo` is a constant `0` and the harness's
 * `handScarcity` term is omitted (both constant for a single-card reply, so
 * neither changes the ordering); (4) `claim`'s "row still playable" probe uses
 * the pool rather than the hidden hand; (5) `hold` targets the shipped
 * `progressiveFaceOff` mechanic (winner-stays), so the retired mechanic's
 * winner-disposal gating is not re-derived. See the reply-model section below
 * for the full contract.
 *
 * The module is deliberately pure and renderer-free. It changes **no** decision
 * the shipped game makes yet: it is the first code slice of the planner, and
 * the wiring into {@link ./TheRisingAdversary.adversaryDecision} is a later
 * child's work.
 *
 * @module TheRisingAdversarySearch
 */

import {
  ADVERSARIES,
  MAX_ADVERSARY_STRENGTH,
  ROSTER,
  isMomentId,
  type Adversary,
  type AdversaryDeck,
  type Spirit,
} from './TheRisingContent';
import { enumerateHandPlays } from './TheRisingPlays';
import {
  evaluateAdversaryPlay,
  isAdversaryCardOnBoard,
  isPlayGateLegal,
  orderAdversaryPlay,
  scoreTimelinePlay,
  type AdversaryTurnOptions,
} from './TheRisingAdversary';
import {
  BOARD_SLOT_COUNT,
  stackDepth,
  stackMembers,
  type RisingState,
} from './TheRisingState';
import {
  FACE_OFF_VP_PER_STRENGTH,
  evaluatePlacementGate,
  evaluateSupportBonus,
  evaluateTimelineControl,
  loopBoardToStateBoard,
  resolveImmediateFaceOffs,
  stateBoardToLoopBoard,
  type BoardSide,
  type LoopBoard,
} from './TheRisingRules';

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
  /** The player reply model (defaults to {@link REPLY_MODEL}). */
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
    playerMomentId: slot.playerMomentId ?? '',
    adversaryMomentId: slot.adversaryMomentId ?? '',
    player: slot.player.map((member) => [
      member.spiritId,
      member.strengthReduction ?? 0,
    ]),
    adversary: slot.adversary.map((member) => [
      member.adversaryId,
      member.strengthReduction ?? 0,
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
    // The integration constrains the searched fallback to **single-card** plays
    // (RISE-0MWO54MAC008SIJ7). The reply model prices single-card replies, the
    // short-circuit rungs (win/denial) still admit their multi-card plays, and
    // the measured one-champion-per-duel appetite (RISE-0MVUWCAMF006KGWH) stays
    // in force for the fallback. Extending the search to multi-card root
    // actions is the retune child's re-measurement, never an implicit change.
    if (play.cardIds.length !== 1) {
      continue;
    }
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

// ── Position term (the design record's leaf `POSITION(s)`) ────────────────
//
// The shipped `scoreTimelinePlay` prices the placement in isolation — date fit,
// order, block, slot-0, coverage and attrition — but never the standing position
// the play leaves behind. A greedy winning placement that the player's reply
// reverses is therefore indistinguishable from one that survives, and the
// search cannot punish the play it invites. The position term closes that gap
// from the same public information the search already reads: the two VP totals,
// each side's wall coverage, which side holds more board force per slot (with
// the uncapped support bonus, the resolver's own totals) and the support each
// side lends its neighbours. The weights are the design record's declared
// defaults, exported so the retune child can measure them.

/** Value of one victory-point of standing margin ({@link VP_MARGIN_WEIGHT}). */
export const VP_MARGIN_WEIGHT = 1;
/** Value of one slot of wall-coverage advantage ({@link WALL_WEIGHT}). */
export const WALL_WEIGHT = 2;
/** Value of one board slot of force advantage ({@link SLOT_FORCE_WEIGHT}). */
export const SLOT_FORCE_WEIGHT = 0.5;
/** Value of one point of support lent ({@link SUPPORT_WEIGHT}). */
export const SUPPORT_WEIGHT = 0.25;
/**
 * Value per point of **force-concentration advantage** — the difference between
 * the two sides' summed squared stack strengths (the producer audit ruling of
 * 2026-12-19, `docs/balance/ai-strength-2026-12-19.md`).
 *
 * The producer's feedback: the AI *“seems to prefer to spread their cards thinly
 * across the timeline. They should, instead, lean towards building up strength
 * on single time slots.”* The rest of `positionValue` counts **slots** (won /
 * lost slots, wall coverage) and **lent support**, so two strength-2 cards
 * spread over two slots and the same two cards stacked into one slot score
 * identically on slot count — and the spread earns coverage on top. Summing the
 * **square** of each side's per-slot stack strength is convex: a slot of
 * strength 4 contributes 16, two slots of strength 2 contribute 8, so the term
 * rewards concentrating strength into one stack (the stack is a single
 * face-off body that wins and survives contests) and symmetrically penalises
 * letting the player concentrate.
 */
export const CONCENTRATION_WEIGHT = 0.25;

/** Summed squared base stack strength per side — the force-concentration read. */
function forceConcentration(board: LoopBoard, side: BoardSide): number {
  let total = 0;
  for (let slotIndex = 0; slotIndex < BOARD_SLOT_COUNT; slotIndex += 1) {
    const strength = boardStackStrength(board, side, slotIndex);
    total += strength * strength;
  }
  return total;
}

/**
 * The weight of the acting play's own placement score at a **non-leaf** ply
 * (the root or a deeper ply that is followed by the modelled reply).
 *
 * The leaf value of a simulated position is `PLACEMENT + POSITION` (the design
 * record's `V(s)`), and the acting play's placement score must therefore be
 * summed at every ply — without it a root action's date-fit, epoch, stack-
 * consolidation, block and coverage terms were dropped entirely whenever a
 * reply was modelled (the audited defect of 2026-12-19). Weighting that term
 * at `1` made the static heuristics outbid the reply: on the reply-aware
 * greedy-loses fixture a 2-point block score overrode a 1-VP difference in the
 * position the player's best reply leaves behind, flatly contradicting the
 * AC2 reply-aware contract. The `0.25` refinement weight keeps the **replied
 * continuation** (the modelled opponent answer and the standing position after
 * it) dominant, while the acting play's static placement score still orders
 * otherwise-tied continuations and steers epoch alignment / stack consolidation
 * where the continuation cannot distinguish the choices (for example when the
 * reply removes the played card wherever it lands).
 *
 * Units: dimensionless multiplier on {@link scoreTimelinePlay}'s score.
 */
export const REPLY_PLACEMENT_WEIGHT = 0.25;

/**
 * The adversary's standing value of `state` — the `POSITION(s)` half of the
 * design record's leaf. Pure and deterministic; reads only the visible board,
 * the two VP totals and the shared coverage/support helpers, never a hidden
 * hand or deck order.
 */
export function positionValue(state: RisingState, options: AdversarySearchOptions = {}): number {
  const board = stateBoardToLoopBoard(
    state,
    options.roster ?? ROSTER,
    options.deck ?? ADVERSARIES,
  );
  const vpMargin = state.adversaryVp - state.playerVp;
  const control = evaluateTimelineControl(state);
  const wall = control.adversaryCoverage - control.playerCoverage;
  let wonSlots = 0;
  let lostSlots = 0;
  let ownSupport = 0;
  let playerSupport = 0;
  for (let slotIndex = 0; slotIndex < BOARD_SLOT_COUNT; slotIndex += 1) {
    const adversarySupport = evaluateSupportBonus(board, 'adversary', slotIndex).bonus;
    const playerSupportBonus = evaluateSupportBonus(board, 'player', slotIndex).bonus;
    ownSupport += adversarySupport;
    playerSupport += playerSupportBonus;
    const adversaryTotal = boardStackStrength(board, 'adversary', slotIndex) + adversarySupport;
    const playerTotal = boardStackStrength(board, 'player', slotIndex) + playerSupportBonus;
    if (adversaryTotal > playerTotal) {
      wonSlots += 1;
    } else if (playerTotal > adversaryTotal) {
      lostSlots += 1;
    }
  }
  const slotForce = wonSlots - lostSlots;
  const support = ownSupport - playerSupport;
  const concentration =
    forceConcentration(board, 'adversary') - forceConcentration(board, 'player');
  const concentrationWeight =
    typeof options.concentrationWeight === 'number' &&
    Number.isFinite(options.concentrationWeight)
      ? options.concentrationWeight
      : CONCENTRATION_WEIGHT;
  return (
    VP_MARGIN_WEIGHT * vpMargin
    + WALL_WEIGHT * wall
    + SLOT_FORCE_WEIGHT * slotForce
    + SUPPORT_WEIGHT * support
    + concentrationWeight * concentration
  );
}

/**
 * The state after the adversary's play `action` is projected onto the board:
 * the play's cards appended to the target slot's adversary stack (in stack
 * order) and removed from hand. Pure — the face-off is **not** resolved here;
 * the reply model and the leaf's position term read the half-resolved board,
 * matching the skeleton's parity contract.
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
  if (actions.length === 0) {
    // A terminal position: no legal adversary action. The value is the
    // standing position, never `null` — a reply that empties the adversary's
    // hand must still price the board it leaves behind.
    const terminal = positionValue(state, options);
    cache.set(key, terminal);
    return terminal;
  }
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
 * acting play's own placement score ({@link leafScore} — date fit, the early-
 * slot epoch penalty, stack consolidation, block, coverage, attrition) plus
 * the continuation (the standing position at depth 1, or the recursively
 * evaluated position after the player's reply at depth ≥ 2). At a non-leaf ply
 * the placement score is scaled by {@link REPLY_PLACEMENT_WEIGHT} so the
 * modelled reply dominates the static heuristics while still refining ties.
 * Returns `null` when the action cannot be fully evaluated (an unscorable play,
 * or the budget ran out inside the reply-side expansion) — a `null` action is
 * never chosen.
 *
 * The acting play's placement score must be summed at **every** ply, not only
 * at the depth-1 leaf: the design record's leaf is `V = PLACEMENT + POSITION`,
 * and dropping the root play's placement score made every root action score the
 * same whenever the reply removed the played card, which let the lowest-slot
 * tie-break place a late card in slot 0 regardless of its epoch or the stack it
 * could build. That defect was a root cause of the audit rejection recorded in
 * `docs/balance/ai-strength-2026-12-19.md`.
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
  const placement = leafScore(state, action, options);
  if (placement === null) {
    return null;
  }
  const afterAdversary = applyAdversaryAction(state, action, options);
  if (depth <= 1) {
    return placement + positionValue(afterAdversary, options);
  }
  const afterReply = replyModel.reply(afterAdversary, options);
  if (afterReply === null) {
    // No reply modelled: the position is a leaf (greedy one-ply behaviour).
    return placement + positionValue(afterAdversary, options);
  }
  progress.depthReached = Math.max(progress.depthReached, depth);
  const continuation = evaluatePosition(
    afterReply,
    depth - 1,
    progress,
    options,
    replyModel,
    cache,
  );
  return continuation === null
    ? null
    : REPLY_PLACEMENT_WEIGHT * placement + continuation;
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
  const replyModel = options.replyModel ?? REPLY_MODEL;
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

// ── Deterministic player reply model (RISE-0MWO54LW8001JC53) ──────────────
//
// The search's **candidate generator for the player's response**: a pure,
// deterministic, policy-local scorer that enumerates the player's plausible
// single-card replies from **public information only** and ranks them by a
// declared weight set. It never imports the test harness, and the harness's
// `strategicPlayerChoice` / `scorePlayerPlay` stay read-only test references.

/**
 * The reply model's declared weight set.
 *
 * These mirror the reference player's documented terms, but are **separate**
 * constants from both the harness's `DEFAULT_STRATEGIC_PLAYER_WEIGHTS` and the
 * search's leaf weights: the instrument's calibration is never mistaken for the
 * policy's own (parent AC2/AC3). Defaults reproduce the calibrated `strategic`
 * reference behaviour so the retune child can measure them.
 */
export interface ReplyPlayerWeights {
  /** VP won by the face-off the reply triggers, minus VP conceded if it loses. */
  readonly vpSwing: number;
  /** Enemy stack value removed: base strength plus the support it lends its neighbours. */
  readonly denial: number;
  /** Own cards disposed by a modelled losing/tie resolution, at VP-per-strength. */
  readonly ownLoss: number;
  /** The reply leaves the slot player-held where the player held nothing. */
  readonly claim: number;
  /** Durability of a held slot the opponent cannot beat with a single card. */
  readonly hold: number;
  /** Change in the support the resulting stack lends its own neighbours. */
  readonly supportDelta: number;
  /** Cards placed per action (constant for the single-card model). */
  readonly tempo: number;
}

/**
 * The default reply-model weights, matching the strategic reference player's
 * calibration. See the harness's `DEFAULT_STRATEGIC_PLAYER_WEIGHTS` rationale;
 * the reply model omits the reference's `handScarcity` term (constant for a
 * single-card reply, so it never changes the ordering).
 */
export const REPLY_PLAYER_WEIGHTS: Readonly<ReplyPlayerWeights> = {
  vpSwing: 1,
  denial: 0.5,
  ownLoss: 0.5,
  claim: 1,
  hold: 0.25,
  supportDelta: 0.5,
  tempo: 0.5,
};

/**
 * The support allowance the reply model's durability heuristic grants a
 * hypothetical single opponent card in the `hold` term.
 *
 * A **modelling constant, not a rules value** (the symmetric damage exchange
 * removed the old per-slot support cap, so there is no ruleset figure to read):
 * it mirrors the harness's own `OPPONENT_SUPPORT_ALLOWANCE` so the fidelity
 * test's `hold` read agrees with the reference instrument.
 */
export const REPLY_OPPONENT_SUPPORT_ALLOWANCE = 2;

/**
 * The maximum number of single-card candidate replies one evaluation
 * enumerates: every unseen roster spirit × every board slot. This is the
 * documented per-decision share of the reply model's cost, and it sits below
 * {@link SEARCH_VISIT_BUDGET} (the search's own hard cap).
 */
export const REPLY_CANDIDATE_BOUND = ROSTER.spirits.length * BOARD_SLOT_COUNT;

/** Scores within this distance are treated as tied by the reply tie-break. */
const REPLY_SCORE_TIE_EPSILON = 1e-9;

/** The unweighted term values of one scored reply, for explanation/re-weighting. */
export interface ReplyTermValues {
  /** VP won minus VP conceded (the rules' own step arithmetic). */
  readonly vpSwing: number;
  /** Enemy base strength removed plus the enemy support lost beside the slot. */
  readonly denial: number;
  /** Own base strength disposed by a modelled losing/tie resolution, at VP-per-strength. */
  readonly ownLoss: number;
  /** `1` when the reply leaves the slot player-held where the player held nothing, else `0`. */
  readonly claim: number;
  /** `1` when the surviving stack cannot be beaten by one opponent card, else `0`. */
  readonly hold: number;
  /** Support the resulting stack lends its neighbours, after minus before. */
  readonly supportDelta: number;
  /** Cards committed beyond the first (`0` for the single-card model). */
  readonly tempo: number;
}

/** One scored candidate reply — the chosen single card plus its term read-out. */
export interface ScoredPlayerReply {
  /** The slot the reply lands in. */
  readonly slotIndex: number;
  /** The reply's single spirit id. */
  readonly cardId: string;
  /** The weighted score (higher is a better reply for the player). */
  readonly score: number;
  /** The unweighted term values. */
  readonly terms: ReplyTermValues;
}

/** Options accepted by the reply model's enumeration and chooser. */
export interface ReplyModelOptions {
  /** Per-term weight overrides (defaults to {@link REPLY_PLAYER_WEIGHTS}). */
  readonly weights?: Partial<ReplyPlayerWeights>;
  /** VP-per-strength override for the resolution read (defaults to {@link FACE_OFF_VP_PER_STRENGTH}). */
  readonly faceOffVpPerStrength?: number;
}

/**
 * The public unseen player pool: every roster spirit id minus every player
 * card visible on the board.
 *
 * The pool is deliberately a **superset** of the player's real hand (the hand
 * and the player's deck are hidden, so the adversary assumes the player can
 * play its best unseen card). That pessimism is what makes the model
 * parity-safe: it never reads `state.hand` or either deck order.
 */
function replyPool(state: RisingState): readonly string[] {
  const onBoard = new Set<string>();
  for (const slot of state.board) {
    for (const member of slot.player) {
      onBoard.add(member.spiritId);
    }
  }
  return ROSTER.spirits.map((spirit) => spirit.id).filter((id) => !onBoard.has(id));
}

/**
 * Whether a single-card player placement is accepted by the shared placement
 * gate — the **same** gate every other consumer uses, never a second legality
 * path. The candidate spirit is resolved from the roster; an unknown id is
 * refused (it cannot be gate-checked).
 */
function replyGateLegal(
  state: RisingState,
  board: LoopBoard,
  slotIndex: number,
  cardId: string,
): boolean {
  const spirit = ROSTER.spirits.find((candidate) => candidate.id === cardId);
  if (!spirit) {
    return false;
  }
  const ownMembers = stackMembers(state.board, slotIndex, 'player')
    .map((member) => ROSTER.spirits.find((candidate) => candidate.id === member.spiritId))
    .filter((member): member is Spirit => member !== undefined);
  // Every resolvable member of the opposing (adversary) stack, bottom → top —
  // the reply model must price only contests that could actually resolve
  // (RISE-0MY67343I006PUSX).
  const opposingMembers = stackMembers(state.board, slotIndex, 'adversary')
    .map((member) => ADVERSARIES.find((candidate) => candidate.id === member.adversaryId))
    .filter((member): member is Adversary => member !== undefined);
  return evaluatePlacementGate({
    board,
    slotIndex,
    candidate: spirit,
    contested: stackDepth(state.board, slotIndex, 'adversary') > 0,
    ownOccupied: stackDepth(state.board, slotIndex, 'player') > 0,
    opposingMembers,
    ownMembers,
  }).legal;
}

/** The summed base strength of a side's stack at a slot, read off the rules' board. */
function boardStackStrength(board: LoopBoard, side: BoardSide, slotIndex: number): number {
  return board.cards
    .filter((card) => card.side === side && card.slotIndex === slotIndex)
    .reduce((total, card) => total + card.strength, 0);
}

/** The support the stack at `slotIndex` lends its own neighbours (the rules' own helper). */
function lentSupport(board: LoopBoard, side: BoardSide, slotIndex: number): number {
  let total = 0;
  for (const neighbour of [slotIndex - 1, slotIndex + 1]) {
    if (neighbour < 0 || neighbour >= BOARD_SLOT_COUNT) {
      continue;
    }
    total += evaluateSupportBonus(board, side, neighbour).bonus;
  }
  return total;
}

/** Whether `pool` still holds any single-card play the shared gate accepts on `board`. */
function poolHasLegalPlay(
  state: RisingState,
  board: LoopBoard,
  pool: readonly string[],
): boolean {
  for (let slotIndex = 0; slotIndex < BOARD_SLOT_COUNT; slotIndex += 1) {
    for (const cardId of pool) {
      if (replyGateLegal(state, board, slotIndex, cardId)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Score one gate-legal single-card reply.
 *
 * The arithmetic is the rules' own wherever the rules have an answer: the play
 * is projected onto the board, then wins, losses and removals come from one
 * {@link resolveImmediateFaceOffs} call on the post-play board, and support from
 * {@link evaluateSupportBonus}. The reproduced terms are `vpSwing`, `denial`,
 * `ownLoss`, `claim`, `hold` and `supportDelta`, each mirroring the harness's
 * `scorePlayerPlay` read-out; `tempo` is kept in the weight set but is a
 * constant `0` (a single-card play commits one card).
 *
 * Returns `null` for an unknown card id (never a roster member of the pool).
 */
export function scorePlayerReply(
  state: RisingState,
  slotIndex: number,
  cardId: string,
  options: ReplyModelOptions = {},
): ScoredPlayerReply | null {
  const weights = options.weights === undefined
    ? REPLY_PLAYER_WEIGHTS
    : { ...REPLY_PLAYER_WEIGHTS, ...options.weights };
  const spirit = ROSTER.spirits.find((candidate) => candidate.id === cardId);
  if (!spirit) {
    return null;
  }

  // Project the single-card placement onto the state's board, then read the
  // before/placed loop boards through the shared converter.
  const board = state.board.map((slot, index) =>
    index === slotIndex
      ? {
        ...slot,
        player: [
          ...slot.player,
          { spiritId: cardId, eraId: spirit.eraId, year: spirit.dateRange.from },
        ],
      }
      : slot,
  );
  const placedState: RisingState = { ...state, board };
  const boardBefore = stateBoardToLoopBoard(state);
  const boardPlaced = stateBoardToLoopBoard(placedState);

  // The shipped mechanic (`progressiveFaceOff`, winner-stays) is the model's
  // target: the resolver derives its own disposal policy, so the reply model
  // names no mechanic literal and never re-derives the retired mechanic's
  // disposal rule.
  const resolution = resolveImmediateFaceOffs(
    boardPlaced,
    { side: 'player', slotIndex },
    {
      seed: state.seed,
      ...(options.faceOffVpPerStrength === undefined
        ? {}
        : { faceOffVpPerStrength: options.faceOffVpPerStrength }),
    },
  );
  const boardAfter = resolution.board;

  // VP won minus VP conceded, straight from the resolver's per-step awards.
  const vpSwing = resolution.playerVpGained - resolution.adversaryVpGained;

  let ownLoss = 0;
  let denialStrength = 0;
  for (const step of resolution.steps) {
    const adversaryRemoved = step.adversaryMembers
      .filter((member) => step.removedCardIds.includes(member.cardId))
      .reduce((total, member) => total + member.strength, 0);
    denialStrength += adversaryRemoved;
    if (step.loser === 'player' || step.tie) {
      ownLoss += step.playerMembers
        .filter((member) => step.removedCardIds.includes(member.cardId))
        .reduce((total, member) => total + member.strength, 0);
    }
  }
  ownLoss *= options.faceOffVpPerStrength ?? FACE_OFF_VP_PER_STRENGTH;
  // Enemy stack value = its removed base strength plus the support it no longer
  // lends its neighbours (a marginal read-out, so the cap is honoured).
  const denial =
    (denialStrength
      + (lentSupport(boardBefore, 'adversary', slotIndex)
        - lentSupport(boardAfter, 'adversary', slotIndex)))
    * (options.faceOffVpPerStrength ?? FACE_OFF_VP_PER_STRENGTH);

  const playerHeldBefore = boardStackStrength(boardBefore, 'player', slotIndex) > 0;
  const playerHeldAfter = boardStackStrength(boardAfter, 'player', slotIndex) > 0;
  // Claim = the slot is newly player-held and the row remains playable. The
  // "row playable" probe uses the public pool (a superset of the real hand), a
  // documented, bounded approximation of the harness's real-hand probe.
  const remainingPool = replyPool(placedState);
  const postResolutionState: RisingState = {
    ...placedState,
    board: loopBoardToStateBoard(boardAfter, placedState.board),
  };
  const claim =
    !playerHeldBefore
    && playerHeldAfter
    && (remainingPool.length === 0
      || poolHasLegalPlay(postResolutionState, boardAfter, remainingPool))
    ? 1
    : 0;

  const playerTotalAfter =
    boardStackStrength(boardAfter, 'player', slotIndex)
    + evaluateSupportBonus(boardAfter, 'player', slotIndex).bonus;
  const unbeatableByOneCard =
    playerHeldAfter
    && playerTotalAfter > MAX_ADVERSARY_STRENGTH + REPLY_OPPONENT_SUPPORT_ALLOWANCE;
  // The shipped mechanic keeps the winner's stack on the board, so a held slot
  // is priced when the surviving stack cannot be beaten by one opponent card.
  const hold = unbeatableByOneCard ? 1 : 0;

  const supportDelta =
    lentSupport(boardAfter, 'player', slotIndex) - lentSupport(boardBefore, 'player', slotIndex);

  // Single-card model: exactly one card committed, so `tempo` is a constant 0.
  const tempo = 0;

  const score =
    vpSwing * weights.vpSwing
    + denial * weights.denial
    + claim * weights.claim
    + hold * weights.hold
    + supportDelta * weights.supportDelta
    + tempo * weights.tempo
    - ownLoss * weights.ownLoss;

  return {
    slotIndex,
    cardId,
    score,
    terms: { vpSwing, denial, ownLoss, claim, hold, supportDelta, tempo },
  };
}

/**
 * The documented total order over replies: higher score first, then the lowest
 * slot, then the lowest card id (no hand order — the pool is a set of ids).
 */
function compareReplies(left: ScoredPlayerReply, right: ScoredPlayerReply): number {
  const difference = right.score - left.score;
  if (Math.abs(difference) > REPLY_SCORE_TIE_EPSILON) {
    return difference;
  }
  if (left.slotIndex !== right.slotIndex) {
    return left.slotIndex - right.slotIndex;
  }
  if (left.cardId < right.cardId) {
    return -1;
  }
  if (left.cardId > right.cardId) {
    return 1;
  }
  return 0;
}

/**
 * Every gate-legal, scored single-card reply, ordered by {@link compareReplies}
 * (score desc, then lowest slot, then card id).
 *
 * This is the reply model's candidate set: the integration child beams it
 * (taking the top `SEARCH_REPLY_BEAM` replies) and lets the adversary's own
 * value choose the worst. A single evaluation scores at most
 * {@link REPLY_CANDIDATE_BOUND} candidates — the documented per-decision share
 * of the budget.
 */
export function enumeratePlayerReplies(
  state: RisingState,
  options: ReplyModelOptions = {},
): readonly ScoredPlayerReply[] {
  const pool = replyPool(state);
  const board = stateBoardToLoopBoard(state);
  const replies: ScoredPlayerReply[] = [];
  for (const cardId of pool) {
    // Derive the single-card candidate plays from the shipped enumeration
    // (one card → one play per slot), never a hand-rolled legality path.
    for (const play of enumerateHandPlays([cardId])) {
      if (!replyGateLegal(state, board, play.slotIndex, cardId)) {
        continue;
      }
      const scored = scorePlayerReply(state, play.slotIndex, cardId, options);
      if (scored !== null) {
        replies.push(scored);
      }
    }
  }
  return replies.sort(compareReplies);
}

/**
 * The player's best reply by the declared total order, or `null` when no
 * single-card reply is gate-legal.
 *
 * The best reply is the highest-scoring candidate by {@link compareReplies};
 * the search's minimising node applies its own value over the beam, so this
 * chooser only orders (and breaks ties on) the candidate set.
 */
export function choosePlayerReply(
  state: RisingState,
  options: ReplyModelOptions = {},
): ScoredPlayerReply | null {
  return enumeratePlayerReplies(state, options)[0] ?? null;
}

// ── Reply-model integration (RISE-0MWO54MAC008SIJ7) ────────────────────────
//
// The search's default opponent model is the policy-local reply scorer above,
// not the passive `PASSIVE_REPLY_MODEL` the skeleton shipped. A reply-aware
// search prices the player's best reply before the adversary's play is
// committed, so a greedy winning placement that hands the player a stronger
// answer is ranked below a play that survives it.

/**
 * The state after the player's chosen single-card reply is applied and its
 * face-off resolved, or `null` when the reply has no resolvable card.
 *
 * This is the reply model's projection half: it lays the chosen spirit at the
 * reply's slot (the same projection {@link scorePlayerReply} reads), resolves
 * the resulting immediate face-off through the shared resolver and rebuilds the
 * board with {@link loopBoardToStateBoard}. The adversary's own cards and hand
 * are carried through untouched, so the search's follow-up ply evaluates the
 * position the adversary actually faces. Pure and deterministic.
 */
function applyPlayerReply(
  state: RisingState,
  slotIndex: number,
  cardId: string,
): RisingState | null {
  const spirit = ROSTER.spirits.find((candidate) => candidate.id === cardId);
  if (!spirit) {
    return null;
  }
  const board = state.board.map((slot, index) =>
    index === slotIndex
      ? {
        ...slot,
        player: [
          ...slot.player,
          { spiritId: cardId, eraId: spirit.eraId, year: spirit.dateRange.from },
        ],
      }
      : slot,
  );
  const placedState: RisingState = { ...state, board };
  const boardPlaced = stateBoardToLoopBoard(placedState);
  const resolution = resolveImmediateFaceOffs(
    boardPlaced,
    { side: 'player', slotIndex },
    { seed: state.seed },
  );
  return {
    ...placedState,
    board: loopBoardToStateBoard(resolution.board, placedState.board),
    playerVp: state.playerVp + resolution.playerVpGained,
    adversaryVp: state.adversaryVp + resolution.adversaryVpGained,
  };
}

/**
 * The shipped reply model: the player answers with its single best reply from
 * the public unseen roster, priced and applied exactly as the reply scorer
 * prices it.
 *
 * {@link choosePlayerReply} returns the best reply or `null` when the player
 * has no gate-legal single-card reply; a `null` reply leaves the search's
 * greedy one-ply behaviour (the position is scored as a leaf).
 */
export const REPLY_MODEL: AdversaryReplyModel = {
  reply: (state) => {
    const reply = choosePlayerReply(state);
    if (reply === null) {
      return null;
    }
    return applyPlayerReply(state, reply.slotIndex, reply.cardId);
  },
};
