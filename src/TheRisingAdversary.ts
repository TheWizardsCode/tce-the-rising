/**
 * 1916: The Rising — the active adversary turn.
 *
 * Composes the pure pieces of the adversary loop into one deterministic round
 * (RISE-0MV75X0CS0059QL1). Each round the adversary plays its next card from
 * its deck to a **deterministic (canonical) slot** on its own timeline — its
 * canonical position derived from the spirit it is paired with — and, when a
 * player card sits at that slot, the two **face off** by strength. The
 * counter/decline response is retired: conflict happens only via face-offs,
 * which fire in both directions. The adversary's VP-from-its-own-play rule
 * survives. The round closes and the Rising clock advances one decade-band
 * once per completed round.
 *
 * The module is deliberately renderer-free and pure. It sits on top of:
 * - {@link ./TheRisingState} — the `adversary-turn` phase and its transitions;
 * - {@link ./TheRisingRules} — `resolveFaceOff`/`applyFaceOffOutcome` for the
 *   strength battle and the victory-point deltas;
 * - {@link ./TheRisingClock} — the one-band-per-round clock advance.
 *
 * The entry points are:
 * - {@link beginAdversaryTurn} — draws the next adversary card, plays it to
 *   its canonical slot, resolves the face-off (if any) and accrues the
 *   adversary's victory points.
 * - {@link endAdversaryRound} — closes the round (ends the adversary turn) and
 *   advances the clock one decade-band.
 * - {@link playAdversaryRound} — runs a whole headless round (play + close).
 *
 * Every balance value is a named constant so the battle model can be tuned
 * without touching the rules logic, and every function is deterministic: the
 * same state and seed yield the same rounds.
 *
 * @module TheRisingAdversary
 */

import { illegalAction, legalAction, type LegalityResult } from '@rule-engine';
import {
  ADVERSARIES,
  ROSTER,
  type Adversary,
  type AdversaryDeck,
  type Roster,
} from './TheRisingContent';
import {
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

/**
 * Adversary victory points awarded per point of strength when the adversary
 * plays its card on its own turn. Named so the battle model can be tuned in one
 * place; a stronger adversary is therefore a larger standing threat.
 */
export const ADVERSARY_TURN_VP_PER_STRENGTH = 1;

/** Options accepted by the adversary-turn helpers. */
export interface AdversaryTurnOptions extends ClockOptions {
  /** Deck to resolve adversary strengths from (defaults to {@link ADVERSARIES}). */
  readonly deck?: AdversaryDeck;
  /** Roster to resolve the paired-spirit slot from (defaults to {@link ROSTER}). */
  readonly roster?: Roster;
}

/**
 * The deterministic canonical slot an adversary plays to.
 *
 * The adversary pairs 1:1 with a spirit (`counterSpiritId`); its paired slot
 * is that spirit's position in the roster order (the era `spiritIds` flattened
 * in era order). The canonical-layout map is retired, so the position is
 * derived directly from the roster (RISE-0MV75X0CS0059QL1).
 *
 * @returns The paired slot index, or `null` for an unknown adversary/counter spirit.
 */
export function adversaryCanonicalSlot(
  adversaryOrId: Adversary | string,
  options: AdversaryTurnOptions = {},
): number | null {
  const deck = options.deck ?? ADVERSARIES;
  const roster = options.roster ?? ROSTER;
  const adversary =
    typeof adversaryOrId === 'string'
      ? deck.find((candidate) => candidate.id === adversaryOrId)
      : adversaryOrId;
  if (!adversary) {
    return null;
  }
  // The roster's flat spirit order equals the era-flattened canonical order,
  // so the counter spirit's roster index is its canonical slot.
  const slot = roster.spirits.findIndex((spirit) => spirit.id === adversary.counterSpiritId);
  return slot >= 0 ? slot : null;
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
  /** Adversary victory points gained by the play itself (own-play rule). */
  readonly adversaryVpGained: number;
  /** The face-off the play triggered, or `null` when no player card sat at the slot. */
  readonly faceOff: FaceOffResolution | null;
  /** Adversary victory points gained from a won face-off. */
  readonly faceOffVpGained: number;
}

/**
 * Begin an adversary turn: play the next adversary card to its canonical slot.
 *
 * Draws the front card from `state.adversaryDeck`, places it at its
 * deterministic canonical slot, accrues `strength ×
 * {@link ADVERSARY_TURN_VP_PER_STRENGTH}` adversary victory points (the
 * own-play rule survives) and, when a player card occupies that slot, resolves
 * the face-off in the adversary's favour (the loser is removed and the
 * adversary scores the player card's strength in VP). The turn enters the
 * `adversary-turn` phase, closed by {@link endAdversaryRound}.
 *
 * Pure: a rejected play (wrong phase, or no cards left) returns the original
 * state untouched with a structured {@link LegalityResult}.
 */
export function beginAdversaryTurn(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryPlayResult {
  const [nextAdversaryId] = state.adversaryDeck;
  const slotIndex =
    nextAdversaryId === undefined
      ? null
      : adversaryCanonicalSlot(nextAdversaryId, options);
  if (slotIndex === null || nextAdversaryId === undefined) {
    return {
      state,
      result: illegalAction(
        nextAdversaryId === undefined
          ? 'No adversaries remain in the deck.'
          : `No canonical slot for adversary "${nextAdversaryId}".`,
      ),
      adversaryId: nextAdversaryId ?? null,
      slotIndex: null,
      adversaryVpGained: 0,
      faceOff: null,
      faceOffVpGained: 0,
    };
  }

  const placement: AdversaryPlacement = {
    adversaryId: nextAdversaryId,
    eraId: adversaryEraId(nextAdversaryId, options.deck ?? ADVERSARIES),
    slotIndex,
  };
  const played = transition(state, { type: 'adversary-play', placement });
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

  const deck = options.deck ?? ADVERSARIES;
  const strength =
    deck.find((adversary) => adversary.id === nextAdversaryId)?.strength ?? 0;
  const ownVp = strength * ADVERSARY_TURN_VP_PER_STRENGTH;

  // Face-off: when a player card sits at the adversary's canonical slot, the
  // two battle; the adversary wins on its own play with no placement bonus.
  const playerCard = played.state.timeline.find((entry) => entry.slotIndex === slotIndex);
  let next = { ...played.state, adversaryVp: played.state.adversaryVp + ownVp };
  let faceOff: FaceOffResolution | null = null;
  if (playerCard) {
    const roster = options.roster ?? ROSTER;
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
    adversaryVpGained: ownVp,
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
 * Ends the `adversary-turn` phase (the round is over — there is no player
 * counter/decline response anymore) and advances the Rising clock one
 * decade-band, exactly once per completed round.
 *
 * Pure: an illegal close (wrong phase) returns the original state untouched.
 */
export function endAdversaryRound(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryRoundClose {
  const ended = transition(state, { type: 'end-adversary-turn' });
  if (!ended.result.legal) {
    return { state, result: ended.result, clock: null };
  }
  const clock = advanceClock(ended.state, options);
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
 * Run one whole headless adversary round: the adversary plays to its canonical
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
