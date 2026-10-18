/**
 * 1916: The Rising — the active adversary turn.
 *
 * Composes the pure pieces of the adversary loop into one deterministic turn
 * under the confirmed core loop (RISE-0MV75X0CS0059QL1). The adversary holds a
 * hand (start three, cap five), draws for free from its own seeded deck, and
 * each turn takes **one** action chosen by a fully deterministic policy
 * ({@link adversaryDecision}): **place a winning placement immediately when
 * one exists** (its face-off, with the +1 chronological bonus applied on both
 * sides, would be won), otherwise **draw** while a draw is legal, otherwise
 * **place** into the least-bad free slot — a losing slot only when every free
 * slot loses ({@link adversaryChoosePlacement}, RISE-0MVBEJ3S8006YFHK).
 * When the shared board enters the placement-only `grace` phase
 * (RISE-0MVCG55LR0095AJJ), the policy never draws: the single final grace
 * turn is forced to place ({@link adversaryDecision} gates `draw` away) and
 * the round resolves after that placement.
 * The confirmed model has no per-side adversary timeline and no canonical
 * slot.
 *
 * Placement is scored by the **end-of-board** resolution in
 * {@link ./TheRisingRules.resolveBoardFaceOffs}, which resolves every slot for
 * both sides and can award the adversary the match. The adversary never earns
 * own-play VP — the retired `ADVERSARY_TURN_VP_PER_STRENGTH` rule is gone; it
 * scores only via won slots (F8 AC4). **Neither a draw nor a place turn
 * advances the clock**: the confirmed death-date clock moves only when the
 * shared board resolves ({@link ./TheRisingClock.advanceClockToLatestWinning}),
 * and {@link playAdversaryRound} therefore always reports `close: null`. The
 * legacy {@link endAdversaryRound} band-cadence helper remains for direct unit
 * tests only.
 *
 * The module is deliberately renderer-free and pure. It sits on top of:
 * - {@link ./TheRisingState} — the shared-board `adversary-play`/draw helpers;
 * - {@link ./TheRisingRules.resolveBoardFaceOffs} — the end-of-board face-off
 *   resolution (the only place conflicts are scored);
 * - {@link ./TheRisingClock} — the death-date clock, advanced only when a
 *   board resolves.
 *
 * Every function is deterministic: the same state and seed yield the same
 * turns.
 *
 * @module TheRisingAdversary
 */

import { illegalAction, legalAction, type LegalityResult } from '@rule-engine';
import {
  ADVERSARIES,
  ROSTER,
  type AdversaryDeck,
  type Roster,
} from './TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  HAND_CAP,
  canDraw,
  drawCard,
  isValidSlotIndex,
  transition,
  type AdversaryPlacement,
  type RisingState,
} from './TheRisingState';
import {
  advanceClock,
  type ClockAdvanceResult,
  type ClockOptions,
} from './TheRisingClock';
import {
  boardCardAt,
  evaluateChronologicalBonus,
  figureToBoardCard,
  type FaceOffResolution,
  type BoardCard,
  type LoopBoard,
} from './TheRisingRules';
/** Options accepted by the adversary-turn helpers. */
export interface AdversaryTurnOptions extends ClockOptions {
  /** Deck to resolve adversary strengths from (defaults to {@link ADVERSARIES}). */
  readonly deck?: AdversaryDeck;
  /** Roster to resolve the paired-spirit strength from (defaults to {@link ROSTER}). */
  readonly roster?: Roster;
}

/**
 * The deterministic slot the adversary plays to this round.
 *
 * The confirmed loop has no canonical layout; the adversary plays to the
 * lowest-index free slot for fallback placements (face-off-aware choices by
 * {@link adversaryChoosePlacement} may target higher slots that win).
 */
export function adversarySlot(
  state: RisingState,
): number | null {
  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    if ((state.board[slot]?.adversary ?? null) === null) {
      return slot;
    }
  }
  return null;
}

/**
 * The deterministic action the adversary takes on its turn (F8, RISE-0MVBEJ3S8006YFHK).
 *
 * The policy is win-aware: whenever a placement in a free slot would win its
 * face-off (the adversary's resolved total, with the confirmed +1
 * chronological bonus applied on both sides, is strictly greater than the
 * player's), the adversary **places** — it never draws past a winning play.
 * Otherwise it draws while a draw is legal (deck non-empty, hand below
 * {@link HAND_CAP}), and only when it cannot draw does it place (into the
 * least-bad free slot). Losing placements happen only as a last resort when
 * every free slot loses. This forces the capped draw-or-play cadence without
 * any randomness: the same state always yields the same decision, and the
 * seeded deck (F4) drives the hand the draw produces.
 */
export type AdversaryDecision = 'draw' | 'place';

/** What would happen if the adversary placed `adversaryId` at `slotIndex` now. */
export interface AdversaryPlacementEvaluation {
  /** The board slot evaluated. */
  readonly slotIndex: number;
  /** The adversary card hypothetically placed. */
  readonly adversaryId: string;
  /** The player's resolved total at the slot (`null` when no player card sits
   * there yet — no face-off exists to win or lose). */
  readonly playerTotal: number | null;
  /** The adversary's resolved total (strength + the +1 chronological bonus). */
  readonly adversaryTotal: number;
  /** Whether the adversary would win the slot's face-off (strictly greater;
   * a tie is a player win). False when no player card sits at the slot. */
  readonly winning: boolean;
  /** Whether the adversary would lose the slot's face-off (tie included, since
   * a tie is a player win). False when no player card sits at the slot. */
  readonly losing: boolean;
}

/**
 * Evaluate a hypothetical adversary placement at a free slot, exactly as the
 * confirmed end-of-board resolution would: the +1 chronological bonus is
 * applied on both sides, and a tie is a player win. Evaluated against the
 * board **as it stands** with the candidate card inserted — the player's card
 * is the one currently sitting at the slot, so a slot with no player card has
 * no face-off (`playerTotal: null`, neither `winning` nor `losing`).
 *
 * Pure and deterministic: the same state and placement always yield the same
 * evaluation. Returns `null` when the slot is not a free adversary slot or the
 * card is unknown to the deck.
 */
export function evaluateAdversaryPlacement(
  state: RisingState,
  slotIndex: number,
  adversaryId: string,
  options: AdversaryTurnOptions = {},
): AdversaryPlacementEvaluation | null {
  if (!isValidSlotIndex(slotIndex)) {
    return null;
  }
  if ((state.board[slotIndex]?.adversary ?? null) !== null) {
    return null;
  }
  const deck = options.deck ?? ADVERSARIES;
  const roster = options.roster ?? ROSTER;
  const adversary = deck.find((candidate) => candidate.id === adversaryId);
  if (!adversary) {
    return null;
  }

  const board = loopBoardWithPlacement(state, slotIndex, adversaryId, deck, roster);
  const playerCard = boardCardAt(board, 'player', slotIndex);
  const playerTotal = playerCard
    ? playerCard.strength + evaluateChronologicalBonus(board, 'player', slotIndex)
    : null;
  const adversaryTotal =
    adversary.strength + evaluateChronologicalBonus(board, 'adversary', slotIndex);
  const winning = playerTotal !== null && adversaryTotal > playerTotal;
  const losing = playerTotal !== null && adversaryTotal <= playerTotal;
  return { slotIndex, adversaryId, playerTotal, adversaryTotal, winning, losing };
}

/**
 * The board as it would be with `adversaryId` placed at `slotIndex` — the
 * current cards plus the hypothetical placement (the candidate replaces any
 * card that would sit in the slot).
 */
function loopBoardWithPlacement(
  state: RisingState,
  slotIndex: number,
  adversaryId: string,
  deck: AdversaryDeck,
  roster: Roster,
): LoopBoard {
  const cards: BoardCard[] = [];
  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    const boardSlot = state.board[slot];
    if (!boardSlot) {
      continue;
    }
    if (boardSlot.player) {
      const spirit = roster.spirits.find(
        (candidate) => candidate.id === boardSlot.player?.spiritId,
      );
      if (spirit) {
        cards.push(figureToBoardCard(spirit, 'player', slot));
      }
    }
    if (boardSlot.adversary && slot !== slotIndex) {
      const adversary = deck.find(
        (candidate) => candidate.id === boardSlot.adversary?.adversaryId,
      );
      if (adversary) {
        cards.push(figureToBoardCard(adversary, 'adversary', slot));
      }
    }
  }
  const candidate = deck.find((candidate) => candidate.id === adversaryId);
  if (candidate) {
    cards.push(figureToBoardCard(candidate, 'adversary', slotIndex));
  }
  return { cards };
}

/**
 * The deterministic draw-or-play decision for the adversary's next turn.
 *
 * Pure: decides from the state alone (the seeded deck order is what makes
 * the resulting hand deterministic).
 *
 * - **Place** when a placement in a free slot would win its face-off
 *   (AC2) — a winning play is never passed over for a draw.
 * - **Draw** when no placement can win and a draw is legal (AC3) — a draw
 *   only ever happens while there is no winning play and no likely winning
 *   play, hunting for a card that can.
 * - **Place** when it cannot draw (deck empty or hand at the cap): the
 *   fallback below still avoids Losing slots whenever a non-losing one
 *   exists (AC4).
 * - **Place** during the `grace` phase (RISE-0MVCG55LR0095AJJ AC2): the
 *   single final grace turn is placement-only, so `draw` is never chosen
 *   there even when a draw would otherwise be legal.
 */
export function adversaryDecision(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryDecision {
  // The grace turn is placement-only (RISE-0MVCG55LR0095AJJ AC2): the single
  // final grace placement is forced, so `draw` is never chosen during the
  // `grace` phase — even when the hand is below the cap and the deck holds a
  // card. An empty hand never reaches grace (the state machine resolves the
  // round immediately instead), so a grace state always has a placement.
  if (state.phase === 'grace') {
    return 'place';
  }
  if (freeAdversarySlots(state).length === 0) {
    return 'place';
  }
  if (winningPlacements(state, options).length > 0) {
    return 'place';
  }
  if (state.adversaryDeck.length > 0 && state.adversaryHand.length < HAND_CAP) {
    return 'draw';
  }
  return 'place';
}

/** The slots the adversary could still play into (no adversary card yet). */
function freeAdversarySlots(state: RisingState): readonly number[] {
  return Array.from({ length: BOARD_SLOT_COUNT }, (_, slot) => slot).filter(
    (slot) => (state.board[slot]?.adversary ?? null) === null,
  );
}

/**
 * Every (free slot, hand card) placement that would win its face-off, in
 * deterministic order (slot ascending, then hand order).
 *
 * Only cards actually held in the hand are considered — a placement must be
 * played from the hand, and an empty hand can never produce a winning play
 * (drawing is preferred then, matching the pre-policy cadence).
 */
function winningPlacements(
  state: RisingState,
  options: AdversaryTurnOptions,
): AdversaryPlacementEvaluation[] {
  const winners: AdversaryPlacementEvaluation[] = [];
  for (const slotIndex of freeAdversarySlots(state)) {
    for (const adversaryId of state.adversaryHand) {
      const evaluation = evaluateAdversaryPlacement(state, slotIndex, adversaryId, options);
      if (evaluation?.winning) {
        winners.push(evaluation);
      }
    }
  }
  return winners;
}

/** The outcome of the adversary drawing a card (F8 AC1). */
export interface AdversaryDrawResult {
  /** The next state (the original state when the draw was rejected). */
  readonly state: RisingState;
  /** Whether the draw was accepted. */
  readonly result: LegalityResult;
  /** The adversary id drawn into hand, or `null` when rejected. */
  readonly drawn: string | null;
}

/**
 * Draw the front card of the adversary's own seeded deck into its hand.
 *
 * Pure and free (no Memory/Insight economy — the confirmed loop draws for
 * nothing): a draw is legal while the deck holds a card and the hand is
 * below {@link HAND_CAP}. A rejected draw returns the original state with a
 * structured {@link LegalityResult}.
 */
export function adversaryDraw(state: RisingState): AdversaryDrawResult {
  const legality = canDraw(state.adversaryHand, state.adversaryDeck);
  if (!legality.legal) {
    return { state, result: legality, drawn: null };
  }
  const { hand, deck, drawn } = drawCard(state.adversaryHand, state.adversaryDeck);
  if (drawn === null) {
    return { state, result: legality, drawn: null };
  }
  return {
    state: {
      ...state,
      phase: 'draw',
      adversaryHand: hand,
      adversaryDeck: deck,
    },
    result: legality,
    drawn,
  };
}

/** A deterministic adversary placement choice: which card, which slot. */
export interface AdversaryChoice {
  /** The adversary id to play from hand. */
  readonly adversaryId: string;
  /** The board slot to play (a winning slot when one exists, otherwise the
   * least-bad free slot). */
  readonly slotIndex: number;
}

/**
 * The deterministic placement policy (RISE-0MVBEJ3S8006YFHK AC1/AC2/AC4).
 *
 * The adversary plays the **most decisive winning placement** — among every
 * (card, free slot) pair whose face-off it would win, it commits the one with
 * the greatest resolved margin (`adversaryTotal − playerTotal`); ties resolve
 * to the lowest slot index, then hand order, so the choice is fully
 * deterministic for a given state (and therefore for a given seed). A winning
 * placement is preferred over the old strongest-card convention: strength only
 * breaks ties between winning candidates.
 *
 * When **no placement can win**, the adversary avoids Losing slots: it plays
 * its strongest hand card into the lowest free slot with no player card yet
 * (no face-off to lose); only when **every** free slot holds a player card it
 * cannot beat does it commit into a losing slot — the AC4 "no other option"
 * escape hatch. Returns `null` when the adversary side is already full or no
 * hand card can be matched to the deck.
 */
export function adversaryChoosePlacement(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryChoice | null {
  const freeSlots = freeAdversarySlots(state);
  if (freeSlots.length === 0) {
    return null;
  }
  const deck = options.deck ?? ADVERSARIES;
  const hand = state.adversaryHand.length > 0 ? state.adversaryHand : state.adversaryDeck;

  // AC2: a placement wins somewhere — play the most decisive one.
  const winners = winningPlacements(state, options);
  let bestWin: AdversaryPlacementEvaluation | null = null;
  for (const candidate of winners) {
    if (bestWin === null) {
      bestWin = candidate;
      continue;
    }
    const candidateMargin = candidate.adversaryTotal - (candidate.playerTotal ?? 0);
    const bestMargin = bestWin.adversaryTotal - (bestWin.playerTotal ?? 0);
    const moreDecisive =
      candidateMargin > bestMargin ||
      (candidateMargin === bestMargin && candidate.slotIndex < bestWin.slotIndex);
    if (moreDecisive) {
      bestWin = candidate;
    }
  }
  if (bestWin !== null) {
    return { adversaryId: bestWin.adversaryId, slotIndex: bestWin.slotIndex };
  }

  // AC1/AC4: no winning placement. Prefer a free slot with no player card
  // (nothing to lose there); only when every free slot faces a player card it
  // cannot beat does the old strongest-card-into-lowest-free-slot escape apply.
  const safeSlots = freeSlots.filter(
    (slot) => (state.board[slot]?.player ?? null) === null,
  );
  const pool = safeSlots.length > 0 ? safeSlots : freeSlots;
  const slotIndex = pool[0]!;
  let bestId: string | null = null;
  let bestStrength = -1;
  for (const adversaryId of hand) {
    const strength = deck.find((adversary) => adversary.id === adversaryId)?.strength ?? 0;
    if (strength > bestStrength) {
      bestStrength = strength;
      bestId = adversaryId;
    }
  }
  return bestId === null ? null : { adversaryId: bestId, slotIndex };
}

/** The outcome of the adversary playing its next card. */
export interface AdversaryPlayResult {
  /** The next state (the original state when the play was rejected). */
  readonly state: RisingState;
  /** Whether the play was accepted. */
  readonly result: LegalityResult;
  /** The adversary that was played, or `null` when rejected. */
  readonly adversaryId: string | null;
  /** The slot the adversary played to, or `null` when rejected. */
  readonly slotIndex: number | null;
  /** Adversary victory points gained by the play itself (always `0` — the own-play rule is retired). */
  readonly adversaryVpGained: number;
  /** The face-off the play triggered, or `null` when no player card sat at the slot. */
  readonly faceOff: FaceOffResolution | null;
  /** Adversary victory points gained from a won face-off. */
  readonly faceOffVpGained: number;
}

/**
 * Begin an adversary turn: play the next adversary card to a free board slot.
 *
 * Commits the strongest hand card ({@link adversaryChoosePlacement}) to the
 * lowest free board slot via the shared-board `adversary-play` transition.
 * **No face-off resolves here** — the confirmed loop awards conflicts only
 * at the end of the board ({@link ./TheRisingRules.resolveBoardFaceOffs}), so
 * `faceOff` is always `null` and a placement never scores on its own. The
 * turn leaves the state in the shared-board phase, closed by the caller once
 * the board resolves.
 *
 * Pure: a rejected play (wrong phase, no cards) returns the original state
 * untouched with a structured {@link LegalityResult}.
 */
export function beginAdversaryTurn(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryPlayResult {
  const choice = adversaryChoosePlacement(state, options);
  if (choice === null) {
    return {
      state,
      result: illegalAction('The board already holds an adversary card in every slot.'),
      adversaryId: null,
      slotIndex: null,
      adversaryVpGained: 0,
      faceOff: null,
      faceOffVpGained: 0,
    };
  }

  const { adversaryId, slotIndex } = choice;
  const deck = options.deck ?? ADVERSARIES;

  const placement: AdversaryPlacement = {
    adversaryId,
    eraId: adversaryEraId(adversaryId, deck),
  };
  const played = transition(state, { type: 'adversary-play', slotIndex, placement });
  if (!played.result.legal) {
    return {
      state,
      result: played.result,
      adversaryId: null,
      slotIndex,
      adversaryVpGained: 0,
      faceOff: null,
      faceOffVpGained: 0,
    };
  }

  // The adversary's own-play VP rule is retired (F8 AC4), and face-offs are
  // reserved for the end-of-board resolution — a placement never scores here.
  return {
    state: played.state,
    result: legalAction(),
    adversaryId,
    slotIndex,
    adversaryVpGained: 0,
    faceOff: null,
    faceOffVpGained: 0,
  };
}

function adversaryEraId(adversaryId: string, deck: AdversaryDeck): string {
  return deck.find((adversary) => adversary.id === adversaryId)?.eraId ?? '';
}

/** The outcome of closing the adversary turn. */
export interface AdversaryRoundClose {
  /** The next state (the original state when the round could not close). */
  readonly state: RisingState;
  /** Whether the round closed. */
  readonly result: LegalityResult;
  /** The clock advance for the completed round, or `null` when rejected. */
  readonly clock: ClockAdvanceResult | null;
}

/**
 * Close the adversary turn with the legacy band cadence.
 *
 * The confirmed loop advances the death-date clock only when the board
 * resolves; {@link playAdversaryRound} never moves the clock. This helper
 * remains a pure, reusable band-cadence step (one fixed band per completed
 * round) for legacy callers and direct unit tests, not the live loop.
 */
export function endAdversaryRound(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryRoundClose {
  const clock = advanceClock(state, options);
  return { state: clock.state, result: legalAction(), clock };
}

/**
 * The outcome of a whole headless adversary turn under the F8 policy.
 *
 * The turn takes exactly one deterministic action: it either **draws** a card
 * from the adversary's own seeded deck into its hand (free, capped) or
 * **places** the strongest hand card at the lowest free board slot (face-offs
 * stay reserved for the end-of-board resolution). The clock never moves here.
 */
export interface AdversaryRoundResult {
  /** The state after the turn (the original state when it could not start). */
  readonly state: RisingState;
  /** Whether the whole turn succeeded. */
  readonly result: LegalityResult;
  /** Which deterministic action the policy chose. */
  readonly decision: AdversaryDecision;
  /** The draw, or `null` when the turn placed instead. */
  readonly draw: AdversaryDrawResult | null;
  /** The adversary play that opened the turn (`adversaryId: null` on a draw). */
  readonly play: AdversaryPlayResult;
  /** The turn's close, or `null` when the turn drew instead of placing. */
  readonly close: AdversaryRoundClose | null;
}

/** A play-shaped result for a draw turn (no card was placed). */
function noAdversaryPlay(state: RisingState): AdversaryPlayResult {
  return {
    state,
    result: legalAction(),
    adversaryId: null,
    slotIndex: null,
    adversaryVpGained: 0,
    faceOff: null,
    faceOffVpGained: 0,
  };
}

/**
 * Run one whole headless adversary turn with the win-aware draw-or-play
 * policy (RISE-0MVBEJ3S8006YFHK).
 *
 * When {@link adversaryDecision} says **draw**, the turn draws the front card
 * of the adversary's seeded deck into its hand. When it says **place**, the
 * adversary commits its winning (or least-bad) placement via
 * {@link beginAdversaryTurn} (face-offs stay reserved for the end-of-board
 * resolution, so a placement never scores on its own). During the `grace`
 * phase the policy never draws (RISE-0MVCG55LR0095AJJ AC2), so the forced
 * placement resolves the round. **The clock never moves here** — the
 * confirmed death-date clock advances only when a board resolves
 * ({@link ./TheRisingClock.advanceClockToLatestWinning}), so
 * `close` is always `null`.
 */
export function playAdversaryRound(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryRoundResult {
  if (adversaryDecision(state, options) === 'draw') {
    const draw = adversaryDraw(state);
    return {
      state: draw.state,
      result: draw.result,
      decision: 'draw',
      draw,
      play: noAdversaryPlay(draw.state),
      close: null,
    };
  }
  const play = beginAdversaryTurn(state, options);
  if (!play.result.legal) {
    return { state, result: play.result, decision: 'place', draw: null, play, close: null };
  }
  return { state: play.state, result: play.result, decision: 'place', draw: null, play, close: null };
}
