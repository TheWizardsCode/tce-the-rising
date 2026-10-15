/**
 * 1916: The Rising — the active adversary turn.
 *
 * Composes the pure pieces of the adversary loop into one deterministic round
 * under the confirmed core loop (RISE-0MV75X0CS0059QL1). Each round the
 * adversary plays its next card **from its hand** to the **shared 5-slot
 * board** — the confirmed model has no per-side adversary timeline and no
 * canonical slot (F8 refines the full hand/draw policy later). When a player
 * card sits at the chosen slot the two **face off** by strength, scoring the
 * loser's strength in VP; the adversary has no own-play VP rule anymore
 * (retired with the confirmed design). The clock advances once per completed
 * round via {@link ./TheRisingClock}.
 *
 * The module is deliberately renderer-free and pure. It sits on top of:
 * - {@link ./TheRisingState} — the shared-board `adversary-play` transition;
 * - {@link ./TheRisingRules} — `resolveFaceOff`/`applyFaceOffOutcome`;
 * - {@link ./TheRisingClock} — the band-based clock advance.
 *
 * Every function is deterministic: the same state and seed yield the same
 * rounds.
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
  applyFaceOffOutcome,
  resolveFaceOff,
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
 * lowest-index board slot it does not yet occupy (`0`…{@link BOARD_SLOT_COUNT}−1),
 * which is deterministic and leaves room for the later hand/draw policy (F8).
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
 * Draws the front card from `state.adversaryHand` (or the deck when empty),
 * places it at the deterministic lowest free slot, and — when a player card
 * occupies that slot — resolves the face-off (the loser is removed and its
 * strength scored in VP). The turn leaves the state in the shared-board phase,
 * closed by {@link endAdversaryRound}.
 *
 * Pure: a rejected play (wrong phase, no cards) returns the original state
 * untouched with a structured {@link LegalityResult}.
 */
export function beginAdversaryTurn(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryPlayResult {
  const slotIndex = adversarySlot(state);
  if (slotIndex === null) {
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

  const deck = options.deck ?? ADVERSARIES;
  const roster = options.roster ?? ROSTER;
  const hand = state.adversaryHand.length > 0 ? state.adversaryHand : state.adversaryDeck;
  const nextAdversaryId = hand[0];
  if (nextAdversaryId === undefined) {
    return {
      state,
      result: illegalAction('No adversaries remain in the deck.'),
      adversaryId: null,
      slotIndex: null,
      adversaryVpGained: 0,
      faceOff: null,
      faceOffVpGained: 0,
    };
  }

  const placement: AdversaryPlacement = {
    adversaryId: nextAdversaryId,
    eraId: adversaryEraId(nextAdversaryId, deck),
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

  // Face-off: when a player card sits at the adversary's slot, the two battle;
  // the adversary's own-play VP rule is retired, so VP comes only from the
  // face-off.
  let next = played.state;
  let faceOff: FaceOffResolution | null = null;
  const playerCard = played.state.board[slotIndex]?.player;
  if (playerCard) {
    const spirit = roster.spirits.find((candidate) => candidate.id === playerCard.spiritId);
    if (spirit) {
      faceOff = resolveFaceOff(spirit, nextAdversaryId, slotIndex, { roster, deck });
      next = applyFaceOffOutcome(next, faceOff, placement, 'adversary-play');
    }
  }

  return {
    state: next,
    result: legalAction(),
    adversaryId: nextAdversaryId,
    slotIndex,
    adversaryVpGained: 0,
    faceOff,
    faceOffVpGained: faceOff ? faceOff.adversaryVp : 0,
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
 * Close the adversary turn and advance the clock.
 *
 * Under the confirmed loop the round's turn counter is handled by the board
 * transitions; this helper advances the Rising clock one decade-band exactly
 * once per completed round. Pure: returns the original state untouched when
 * the play was rejected.
 */
export function endAdversaryRound(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryRoundClose {
  const clock = advanceClock(state, options);
  return { state: clock.state, result: legalAction(), clock };
}

/** The outcome of a whole headless adversary round. */
export interface AdversaryRoundResult {
  /** The state after the round (the original state when it could not start). */
  readonly state: RisingState;
  /** Whether the whole round succeeded. */
  readonly result: LegalityResult;
  /** The adversary play that opened the round. */
  readonly play: AdversaryPlayResult;
  /** The round's close, or `null` when the play was rejected. */
  readonly close: AdversaryRoundClose | null;
}

/**
 * Run one whole headless adversary round: the adversary plays to a free board
 * slot (resolving any face-off), the round closes and the clock advances.
 * Convenience wrapper around {@link beginAdversaryTurn} and
 * {@link endAdversaryRound}.
 */
export function playAdversaryRound(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryRoundResult {
  const play = beginAdversaryTurn(state, options);
  if (!play.result.legal) {
    return { state, result: play.result, play, close: null };
  }
  const close = endAdversaryRound(play.state, options);
  return { state: close.state, result: close.result, play, close };
}
