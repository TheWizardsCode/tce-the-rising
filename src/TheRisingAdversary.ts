/**
 * 1916: The Rising — the active adversary turn.
 *
 * Composes the pure pieces of the adversary loop into one deterministic turn
 * under the confirmed core loop (RISE-0MV75X0CS0059QL1). The adversary holds a
 * hand (start three, cap five), draws for free from its own seeded deck, and
 * each turn takes **one** action chosen by a fully deterministic policy
 * ({@link adversaryDecision}): **draw** while its hand cannot yet fill the
 * adversary side of the shared board, otherwise **place** its strongest hand
 * card at the lowest free slot ({@link adversaryChoosePlacement}). The
 * confirmed model has no per-side adversary timeline and no canonical slot.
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
  type AdversaryDeck,
  type Roster,
} from './TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  HAND_CAP,
  canDraw,
  drawCard,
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
  type FaceOffResolution,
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
 * lowest-index board slot it does not yet occupy (`0`…{@link BOARD_SLOT_COUNT}−1).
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
 * The deterministic action the adversary takes on its turn (F8).
 *
 * The policy is "draw while it cannot yet fill the board": whenever the
 * hand holds fewer cards than the unfilled adversary slots — and the deck
 * still has a card and the hand is below {@link HAND_CAP} — the adversary
 * draws; otherwise it places. This forces the capped draw-or-play cadence
 * described by the confirmed loop without any randomness: the same state
 * always yields the same decision, and the seeded deck (F4) drives the hand
 * the draw produces.
 */
export type AdversaryDecision = 'draw' | 'place';

/**
 * The deterministic draw-or-play decision for the adversary's next turn.
 *
 * Pure: decides from the state alone (the seeded deck order is what makes
 * the resulting hand deterministic). Draws only when the hand is below the
 * cap, the deck still holds a card and the hand cannot fill the adversary's
 * unfilled slots (F8 AC2).
 */
export function adversaryDecision(state: RisingState): AdversaryDecision {
  const unfilled = state.board.filter((slot) => slot.adversary === null).length;
  if (unfilled <= 0 || state.adversaryHand.length >= HAND_CAP || state.adversaryDeck.length === 0) {
    return 'place';
  }
  return state.adversaryHand.length < unfilled ? 'draw' : 'place';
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
  /** The lowest board slot not yet occupied by an adversary card. */
  readonly slotIndex: number;
}

/**
 * The deterministic placement policy (F8 AC2): **strongest-card-first into
 * the lowest free slot**.
 *
 * The adversary commits its highest-strength hand card to the lowest-index
 * board slot it does not yet occupy; equal strengths resolve by hand order,
 * so the choice is fully deterministic for a given state (and therefore for
 * a given seed). Returns `null` when the adversary side is already full or
 * no hand card can be matched to the deck.
 */
export function adversaryChoosePlacement(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryChoice | null {
  const slotIndex = adversarySlot(state);
  if (slotIndex === null) {
    return null;
  }
  const deck = options.deck ?? ADVERSARIES;
  const hand = state.adversaryHand.length > 0 ? state.adversaryHand : state.adversaryDeck;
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
 * Run one whole headless adversary turn with the F8 draw-or-play policy.
 *
 * When {@link adversaryDecision} says **draw**, the turn draws the front card
 * of the adversary's seeded deck into its hand. When it says **place**, the
 * adversary commits its strongest hand card to the lowest free board slot via
 * {@link beginAdversaryTurn} (face-offs stay reserved for the end-of-board
 * resolution, so a placement never scores on its own). **The clock never
 * moves here** — the confirmed death-date clock advances only when a board
 * resolves ({@link ./TheRisingClock.advanceClockToLatestWinning}), so
 * `close` is always `null`.
 */
export function playAdversaryRound(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryRoundResult {
  if (adversaryDecision(state) === 'draw') {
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
