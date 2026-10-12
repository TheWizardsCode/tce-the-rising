/**
 * 1916: The Rising — the active adversary turn.
 *
 * Composes the pure pieces of the adversary loop into one deterministic round.
 * Each round the adversary plays its next card from its deck to its own
 * timeline — before the player responds — then the player either counters with
 * a spirit or declines, and the Rising clock advances one decade-band (AC2).
 *
 * The module is deliberately renderer-free and pure. It sits on top of:
 * - {@link ./TheRisingState} — the `adversary-turn` phase and its transitions;
 * - {@link ./TheRisingRules} — `applyCounter`/`resolveCounter` for the counter
 *   match and the player/adversary victory-point deltas;
 * - {@link ./TheRisingClock} — the one-band-per-round clock advance.
 *
 * The entry points are:
 * - {@link beginAdversaryTurn} — draws the next adversary card, adds it to the
 *   adversary timeline/row, accrues the adversary's turn victory points and
 *   enters the `adversary-turn` phase.
 * - {@link respondToAdversary} — resolves the player's response (a spirit
 *   counter or a decline), accrues the victory points on both sides, ends the
 *   turn and advances the clock.
 * - {@link playAdversaryRound} — runs a whole round headlessly.
 *
 * Every balance value is a named constant so the battle model can be tuned
 * without touching the rules logic, and every function is deterministic: the
 * same state and seed yield the same rounds.
 *
 * @module TheRisingAdversary
 */

import { illegalAction, legalAction, type LegalityResult } from '@rule-engine';
import { ADVERSARIES, type AdversaryDeck } from './TheRisingContent';
import { transition, type RisingState } from './TheRisingState';
import { advanceClock, type ClockAdvanceResult, type ClockOptions } from './TheRisingClock';
import {
  applyCounter,
  type CounterResolution,
  type CounterResolutionOptions,
} from './TheRisingRules';

/**
 * Adversary victory points awarded per point of strength when the adversary
 * plays its card on its own turn. Named so the battle model can be tuned in one
 * place; a stronger adversary is therefore a larger standing threat.
 */
export const ADVERSARY_TURN_VP_PER_STRENGTH = 1;

/** Options accepted by the adversary-turn helpers. */
export interface AdversaryTurnOptions extends CounterResolutionOptions, ClockOptions {}

function strengthOf(adversaryId: string | null, deck: AdversaryDeck): number {
  if (adversaryId === null) {
    return 0;
  }
  return deck.find((adversary) => adversary.id === adversaryId)?.strength ?? 0;
}

/** The outcome of the adversary playing its next card. */
export interface AdversaryPlayResult {
  /** The next state (the original state when the play was rejected). */
  readonly state: RisingState;
  /** Whether the play was accepted. */
  readonly result: LegalityResult;
  /** The adversary that was played, or `null` when rejected. */
  readonly adversaryId: string | null;
  /** Adversary victory points gained by the play itself. */
  readonly adversaryVpGained: number;
}

/**
 * Begin an adversary turn: play the next adversary card to its own timeline.
 *
 * Draws the front card from `state.adversaryDeck`, adds it to the adversary row
 * and timeline, accrues `strength × {@link ADVERSARY_TURN_VP_PER_STRENGTH}`
 * adversary victory points and enters the `adversary-turn` phase. The player
 * responds afterwards via {@link respondToAdversary}.
 *
 * Pure: a rejected play (wrong phase, or no cards left) returns the original
 * state untouched with a structured {@link LegalityResult}.
 */
export function beginAdversaryTurn(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryPlayResult {
  const played = transition(state, { type: 'adversary-play' });
  if (!played.result.legal) {
    return { state, result: played.result, adversaryId: null, adversaryVpGained: 0 };
  }
  const adversaryId = played.state.activeAdversaryId;
  const adversaryVpGained =
    strengthOf(adversaryId, options.deck ?? ADVERSARIES) * ADVERSARY_TURN_VP_PER_STRENGTH;
  return {
    state: { ...played.state, adversaryVp: played.state.adversaryVp + adversaryVpGained },
    result: legalAction(),
    adversaryId,
    adversaryVpGained,
  };
}

/** The outcome of the player responding to the active adversary. */
export interface AdversaryResponseResult {
  /** The next state (the original state when the response was rejected). */
  readonly state: RisingState;
  /** Whether the response was accepted. */
  readonly result: LegalityResult;
  /** Whether the player declined to counter. */
  readonly declined: boolean;
  /** The resolved counter match and deltas, or `null` when the player declined. */
  readonly resolution: CounterResolution | null;
  /** Player victory points awarded by this response. */
  readonly playerVpAwarded: number;
  /** Adversary victory points awarded by this response. */
  readonly adversaryVpAwarded: number;
  /** The clock advance for the completed round, or `null` when rejected. */
  readonly clock: ClockAdvanceResult | null;
}

function rejectedResponse(
  state: RisingState,
  result: LegalityResult,
  resolution: CounterResolution | null = null,
): AdversaryResponseResult {
  return {
    state,
    result,
    declined: false,
    resolution,
    playerVpAwarded: 0,
    adversaryVpAwarded: 0,
    clock: null,
  };
}

/**
 * Resolve the player's response to the active adversary and close the round.
 *
 * With a spirit id, the play is resolved through {@link ./TheRisingRules}'s
 * `applyCounter`: a correct counter consumes the spirit and awards the player
 * victory points, while a wrong play discards it to the Clouded pile and awards
 * the adversary victory points. A `null` spirit id is a decline (no victory
 * points, no spirit spent). Either way the `adversary-turn` phase ends and the
 * Rising clock advances one decade-band.
 *
 * Pure: an illegal response (wrong phase, or a spirit the player does not hold)
 * returns the original state untouched.
 */
export function respondToAdversary(
  state: RisingState,
  spiritId: string | null,
  options: AdversaryTurnOptions = {},
): AdversaryResponseResult {
  if (state.phase !== 'adversary-turn') {
    return rejectedResponse(
      state,
      illegalAction(`Cannot respond to an adversary while in phase "${state.phase}".`),
    );
  }
  const activeAdversaryId = state.activeAdversaryId;
  if (activeAdversaryId === null) {
    return rejectedResponse(state, illegalAction('No active adversary to respond to.'));
  }

  const declined = spiritId === null;
  let next = state;
  let resolution: CounterResolution | null = null;
  let playerVpAwarded = 0;
  let adversaryVpAwarded = 0;

  if (spiritId !== null) {
    const applied = applyCounter(state, spiritId, activeAdversaryId, options);
    if (!applied.result.legal) {
      return rejectedResponse(state, applied.result, applied.resolution);
    }
    resolution = applied.resolution;
    playerVpAwarded = applied.resolution.playerVp;
    adversaryVpAwarded = applied.resolution.adversaryVp;
    next = {
      ...applied.state,
      playerVp: applied.state.playerVp + playerVpAwarded,
      adversaryVp: applied.state.adversaryVp + adversaryVpAwarded,
    };
  }

  const ended = transition(next, { type: 'end-adversary-turn' });
  if (!ended.result.legal) {
    return rejectedResponse(state, ended.result, resolution);
  }
  const clock = advanceClock(ended.state, options);
  return {
    state: clock.state,
    result: legalAction(),
    declined,
    resolution,
    playerVpAwarded,
    adversaryVpAwarded,
    clock,
  };
}

/** The outcome of a whole headless adversary round. */
export interface AdversaryRoundResult {
  /** The state after the round (the original state when it could not start). */
  readonly state: RisingState;
  /** Whether the whole round succeeded. */
  readonly result: LegalityResult;
  /** The adversary play that opened the round. */
  readonly play: AdversaryPlayResult;
  /** The player's response, or `null` when the play was rejected. */
  readonly response: AdversaryResponseResult | null;
}

/**
 * Run one whole headless adversary round: the adversary plays, the player
 * responds (counter or decline), and the clock advances. Convenience wrapper
 * around {@link beginAdversaryTurn} and {@link respondToAdversary}.
 */
export function playAdversaryRound(
  state: RisingState,
  spiritId: string | null,
  options: AdversaryTurnOptions = {},
): AdversaryRoundResult {
  const play = beginAdversaryTurn(state, options);
  if (!play.result.legal) {
    return { state, result: play.result, play, response: null };
  }
  const response = respondToAdversary(play.state, spiritId, options);
  return { state: response.state, result: response.result, play, response };
}
