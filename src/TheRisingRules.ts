/**
 * 1916: The Rising — free placement, placement bonuses, face-offs and
 * win/loss.
 *
 * The rules layer is pure and renderer-free. It composes the timeline helpers
 * from {@link ./TheRisingState} with the content roster to answer:
 *
 * 1. **Legality** — may a spirit be played from hand to a timeline slot?
 *    Placement is **free**: any slot in the canonical layout is legal as long
 *    as a player card does not already occupy it (the chronological-order
 *    constraint is retired, RISE-0MV75X0CS0059QL1).
 * 2. **Placement bonus** — how correct is a placement against the canonical
 *    timeline layout? Exact canonical slot **+2**, correct era but wrong slot
 *    **+1**, wrong era **+0**.
 * 3. **Face-offs** — when a card is placed at a position the opposing side
 *    occupies (in either direction), the two cards battle by total strength
 *    (strength plus the placement bonus for the player). The higher total
 *    wins; the loser is removed from the timeline; the winner's side scores
 *    the loser's strength in victory points; a tie is a player win.
 * 4. **Outcome** — who has won the victory-point race once the Rising clock
 *    reaches 1916? (`evaluateVpOutcome`, unchanged.)
 *
 * Every function is deterministic: the same state and the same placement
 * always produce the same result and the same score change.
 *
 * @module TheRisingRules
 */

import { illegalAction, legalAction, type LegalityResult } from '@rule-engine';
import {
  ADVERSARIES,
  ROSTER,
  buildCanonicalLayout,
  type Adversary,
  type AdversaryDeck,
  type Roster,
  type Spirit,
} from './TheRisingContent';
import {
  RISING_FINAL_YEAR,
  isValidSlotIndex,
  transition,
  type AdversaryPlacement,
  type RisingState,
  type SpiritPlacement,
} from './TheRisingState';

/** Insight awarded for any correct placement (the Insight economy is kept). */
export const BASE_PLACEMENT_INSIGHT = 2;

/** Bonus Insight awarded when a placement completes an era sub-sequence. */
export const ERA_COMPLETION_BONUS = 5;

/** Placement bonus for a card in its exact canonical slot. */
export const PLACEMENT_BONUS_EXACT = 2;

/** Placement bonus for a card in the correct era but a wrong slot. */
export const PLACEMENT_BONUS_ERA = 1;

/** Placement bonus for a card in the wrong era. */
export const PLACEMENT_BONUS_NONE = 0;

/** Victory points the winning side scores per point of the loser's strength. */
export const FACE_OFF_VP_PER_STRENGTH = 1;

// ── Pure timeline helpers (informational) ──────────────────

/**
 * Informational: whether a timeline is ordered by slot.
 *
 * Free placement (RISE-0MV75X0CS0059QL1) never constrains the player to
 * chronological order, so this predicate no longer gates legality — it is
 * retained as an informational helper describing the slot-sorted display
 * order the renderer keeps the timeline in.
 */
export function isTimelineOrdered(timeline: readonly SpiritPlacement[]): boolean {
  for (let index = 1; index < timeline.length; index += 1) {
    if (timeline[index - 1].slotIndex > timeline[index].slotIndex) {
      return false;
    }
  }
  return true;
}

/**
 * Informational: the chronological insertion position for a spirit's year.
 *
 * Retained as an informational helper for the canonical layout (the era
 * `spiritIds` order) and for tools that compare against a chronologically
 * sorted display. Free placement never constrains the player to this value.
 */
export function resolvePlacementSlot(
  timeline: readonly SpiritPlacement[],
  year: number,
): number {
  let index = 0;
  while (index < timeline.length && timeline[index].year <= year) {
    index += 1;
  }
  return index;
}

// ── Free-placement legality ─────────────────────────────────

/**
 * Whether `spirit` may be played from hand to `slotIndex`.
 *
 * Free placement: the slot must be a valid canonical slot, the player must
 * hold the spirit, and no player card may already occupy it. The
 * chronological-order constraint is retired, and adversary cards never block a
 * player placement — an adversary-occupied slot is where face-offs happen.
 */
export function canPlaceFromHand(
  state: RisingState,
  spiritOrId: Spirit | string,
  slotIndex: number,
  roster: Roster = ROSTER,
): LegalityResult {
  const spirit =
    typeof spiritOrId === 'string'
      ? roster.spirits.find((candidate) => candidate.id === spiritOrId)
      : spiritOrId;
  if (!spirit) {
    return illegalAction(`Unknown spirit "${String(spiritOrId)}".`);
  }
  if (state.phase !== 'idle' && state.phase !== 'placing') {
    return illegalAction(`Cannot play a spirit while in phase "${state.phase}".`);
  }
  if (!state.hand.includes(spirit.id)) {
    return illegalAction(`${spirit.name} is not in hand.`);
  }
  if (state.timeline.some((entry) => entry.spiritId === spirit.id)) {
    return illegalAction(`${spirit.name} is already on the timeline.`);
  }
  if (!isValidSlotIndex(slotIndex, roster)) {
    return illegalAction(`Slot ${slotIndex} is not a valid timeline slot.`);
  }
  if (!isSlotFreeForPlayer(state.timeline, slotIndex)) {
    return illegalAction(`Slot ${slotIndex} is already occupied by a placed card.`);
  }
  return legalAction();
}

/** Whether a slot is free of player cards (adversary cards do not block). */
export function isSlotFreeForPlayer(
  timeline: readonly SpiritPlacement[],
  slotIndex: number,
): boolean {
  return !timeline.some((entry) => entry.slotIndex === slotIndex);
}

// ── Placement bonus ─────────────────────────────────────────

/**
 * The placement bonus tier for a spirit at a timeline slot.
 *
 * Exact canonical slot → {@link PLACEMENT_BONUS_EXACT}; correct era but wrong
 * position within the era → {@link PLACEMENT_BONUS_ERA}; wrong era →
 * {@link PLACEMENT_BONUS_NONE}. The canonical layout is derived from the era
 * chapters' `spiritIds` order via {@link buildCanonicalLayout}.
 *
 * Pure and deterministic.
 */
export function evaluatePlacementBonus(
  spiritOrId: Spirit | string,
  slotIndex: number,
  roster: Roster = ROSTER,
): 0 | 1 | 2 {
  const spirit =
    typeof spiritOrId === 'string'
      ? roster.spirits.find((candidate) => candidate.id === spiritOrId)
      : spiritOrId;
  if (!spirit) {
    return PLACEMENT_BONUS_NONE;
  }
  const layout = buildCanonicalLayout(roster);
  const canonical = layout[spirit.id];
  if (!canonical) {
    return PLACEMENT_BONUS_NONE;
  }
  if (canonical.index === slotIndex) {
    return PLACEMENT_BONUS_EXACT;
  }
  const slotEra = eraOfSlot(slotIndex, roster);
  if (slotEra !== null && slotEra === spirit.eraId) {
    return PLACEMENT_BONUS_ERA;
  }
  return PLACEMENT_BONUS_NONE;
}

/** The era chapter that owns a canonical slot, or `null` for an out-of-range slot. */
function eraOfSlot(
  slotIndex: number,
  roster: Roster,
): string | null {
  if (!Number.isInteger(slotIndex) || slotIndex < 0) {
    return null;
  }
  // Walk the era spiritIds in order; the era that contains the slot index owns
  // it. The layout map is fastest for known spirits; this walk handles slots
  // with no spirit assigned yet.
  let cursor = 0;
  for (const era of roster.eras) {
    const next = cursor + era.spiritIds.length;
    if (slotIndex >= cursor && slotIndex < next) {
      return era.id;
    }
    cursor = next;
  }
  return null;
}

// ── Face-offs ───────────────────────────────────────────────

/** The outcome of a single timeline face-off. */
export interface FaceOffResolution {
  /** The timeline slot the battle took place at. */
  readonly slotIndex: number;
  /** The player's spirit id. */
  readonly spiritId: string;
  /** The adversary id. */
  readonly adversaryId: string;
  /** The player's base strength. */
  readonly spiritStrength: number;
  /** The placement bonus applied to the player's strength. */
  readonly placementBonus: number;
  /** The player's total strength (strength + bonus). */
  readonly playerTotal: number;
  /** The adversary's total strength. */
  readonly adversaryTotal: number;
  /** Whether the player won (a tie is a player win). */
  readonly playerWon: boolean;
  /** Which side's card is removed from the timeline. */
  readonly loserRemoved: 'player' | 'adversary';
  /** Victory points the player gains (loser's strength when the player wins). */
  readonly playerVp: number;
  /** Victory points the adversary gains (loser's strength when the adversary wins). */
  readonly adversaryVp: number;
}

/**
 * Resolve a face-off between a player spirit (with its placement bonus) and an
 * adversary at the same timeline slot.
 *
 * Pure and deterministic: the higher total strength wins (`strength + bonus`
 * vs the adversary's strength); the loser is removed from the timeline; the
 * winner's side scores the loser's strength in victory points
 * (`strength × {@link FACE_OFF_VP_PER_STRENGTH}`); a tie is a player win.
 */
export function resolveFaceOff(
  spiritOrId: Spirit | string,
  adversaryOrId: Adversary | string,
  slotIndex: number,
  options: { roster?: Roster; deck?: AdversaryDeck } = {},
): FaceOffResolution {
  const roster = options.roster ?? ROSTER;
  const deck = options.deck ?? ADVERSARIES;
  const spirit =
    typeof spiritOrId === 'string'
      ? roster.spirits.find((candidate) => candidate.id === spiritOrId)
      : spiritOrId;
  const adversary =
    typeof adversaryOrId === 'string'
      ? deck.find((candidate) => candidate.id === adversaryOrId)
      : adversaryOrId;

  const spiritId = spirit?.id ?? String(spiritOrId);
  const adversaryId = adversary?.id ?? String(adversaryOrId);
  const spiritStrength = spirit?.strength ?? 0;
  const adversaryStrength = adversary?.strength ?? 0;
  const placementBonus = spirit ? evaluatePlacementBonus(spirit, slotIndex, roster) : 0;
  const playerTotal = spiritStrength + placementBonus;
  const adversaryTotal = adversaryStrength;

  // A tie is a player win (mirroring the VP-race rule).
  const playerWon = playerTotal >= adversaryTotal;
  const loserRemoved: 'player' | 'adversary' = playerWon ? 'adversary' : 'player';

  return {
    slotIndex,
    spiritId,
    adversaryId,
    spiritStrength,
    placementBonus,
    playerTotal,
    adversaryTotal,
    playerWon,
    loserRemoved,
    playerVp: playerWon ? adversaryStrength * FACE_OFF_VP_PER_STRENGTH : 0,
    adversaryVp: playerWon ? 0 : spiritStrength * FACE_OFF_VP_PER_STRENGTH,
  };
}

// ── Placement application ───────────────────────────────────

/** The result of attempting to play a hand card. */
export interface PlayResult {
  /** The next state (unchanged when the play is illegal). */
  readonly state: RisingState;
  /** Whether the play was legal. */
  readonly result: LegalityResult;
  /** The placement bonus tier applied (+2/+1/+0), or `null` when rejected. */
  readonly placementBonus: number | null;
  /** The committed placement, or `null` when rejected. */
  readonly placement: SpiritPlacement | null;
  /** The face-off the play triggered, or `null` when no adversary sat at the slot. */
  readonly faceOff: FaceOffResolution | null;
  /** The Insight breakdown for the placement, or `null` when rejected. */
  readonly score: PlacementScore | null;
}

/**
 * Validate and commit a play of a hand card to a free slot.
 *
 * Free placement at any free slot. The placement awards Insight
 * ({@link scorePlacement}) and, when an adversary card occupies the slot,
 * resolves the face-off: the loser is removed from its side's timeline and
 * the winner's side scores the loser's strength in victory points. A legal
 * play leaves the state in the `resolved` phase.
 */
export function applyPlay(
  state: RisingState,
  spiritOrId: Spirit | string,
  slotIndex: number,
  roster: Roster = ROSTER,
  deck: AdversaryDeck = ADVERSARIES,
): PlayResult {
  const legality = canPlaceFromHand(state, spiritOrId, slotIndex, roster);
  if (!legality.legal) {
    return { state, result: legality, placementBonus: null, placement: null, faceOff: null, score: null };
  }
  const spirit =
    typeof spiritOrId === 'string'
      ? roster.spirits.find((candidate) => candidate.id === spiritOrId)
      : spiritOrId;
  if (!spirit) {
    return {
      state,
      result: illegalAction(`Unknown spirit "${String(spiritOrId)}".`),
      placementBonus: null,
      placement: null,
      faceOff: null,
      score: null,
    };
  }

  const placement: SpiritPlacement = {
    spiritId: spirit.id,
    eraId: spirit.eraId,
    year: spirit.dateRange.from,
    slotIndex,
  };
  const placed = transition(state, { type: 'place-spirit', placement });
  if (!placed.result.legal) {
    return { state, result: placed.result, placementBonus: null, placement: null, faceOff: null, score: null };
  }

  // Resolve a face-off when an adversary card sits at the same slot.
  const adversary = state.adversaryTimeline.find((entry) => entry.slotIndex === slotIndex);
  let next = placed.state;
  let faceOff: FaceOffResolution | null = null;
  if (adversary) {
    faceOff = resolveFaceOff(spirit, adversary.adversaryId, slotIndex, { roster, deck });
    next = applyFaceOffOutcome(next, faceOff, adversary, 'player-play');
  }

  const score = scorePlacement(placed.state, spirit, roster);
  const insightState = { ...next, insight: next.insight + score.total };
  return {
    state: insightState,
    result: legalAction(),
    placementBonus: evaluatePlacementBonus(spirit, slotIndex, roster),
    placement,
    faceOff,
    score,
  };
}

/**
 * Fold a face-off outcome into a state: remove the loser from its side's
 * timeline, accrue the winner's victory points and record {@link RisingState.lastFaceOff}.
 *
 * Shared by both directions — the player playing onto an adversary slot
 * (`player-play`) and the adversary playing onto a player slot
 * (`adversary-play`, RISE-0MV7AA54F004ZX3T).
 */
export function applyFaceOffOutcome(
  state: RisingState,
  resolution: FaceOffResolution,
  opponentPlacement: AdversaryPlacement | undefined,
  direction: 'player-play' | 'adversary-play',
): RisingState {
  const next = { ...state };

  if (resolution.loserRemoved === 'adversary') {
    next.adversaryTimeline = state.adversaryTimeline.filter(
      (entry) => entry.adversaryId !== resolution.adversaryId,
    );
  } else if (resolution.loserRemoved === 'player') {
    // Remove the player's card from the timeline (it was the one just placed
    // or the one already sitting at the slot).
    next.timeline = state.timeline.filter((entry) => entry.spiritId !== resolution.spiritId);
    next.placedSpiritIds = state.placedSpiritIds.filter((id) => id !== resolution.spiritId);
  }

  next.playerVp = state.playerVp + resolution.playerVp;
  next.adversaryVp = state.adversaryVp + resolution.adversaryVp;

  next.lastFaceOff = {
    slotIndex: resolution.slotIndex,
    spiritId: resolution.spiritId,
    adversaryId: resolution.adversaryId,
    spiritStrength: resolution.spiritStrength,
    placementBonus: resolution.placementBonus,
    playerTotal: resolution.playerTotal,
    adversaryTotal: resolution.adversaryTotal,
    playerWon: resolution.playerWon,
    loserRemoved: resolution.loserRemoved,
    playerVp: resolution.playerVp,
    adversaryVp: resolution.adversaryVp,
    direction,
  };
  void opponentPlacement;
  return next;
}

// ── Scoring ─────────────────────────────────────────────────

/** The Insight breakdown for a single placement. */
export interface PlacementScore {
  /** Insight for the correct placement itself. */
  readonly base: number;
  /** Bonus Insight for completing an era sub-sequence (`0` when none). */
  readonly eraBonus: number;
  /** Total Insight awarded (`base + eraBonus`). */
  readonly total: number;
  /** The era completed by this placement, or `null`. */
  readonly completedEraId: string | null;
}

/**
 * Score a placement's Insight.
 *
 * Era bonus: when every spirit in the placement's era has now been placed
 * (counting the spirit being placed), the placement completes the era's
 * sub-sequence and awards {@link ERA_COMPLETION_BONUS}.
 *
 * Pure and deterministic — this function does not mutate any state and is safe
 * to call speculatively before committing a placement.
 */
export function scorePlacement(
  state: RisingState,
  spirit: Spirit,
  roster: Roster = ROSTER,
): PlacementScore {
  const placed = new Set(state.placedSpiritIds);
  placed.add(spirit.id);
  const era = roster.eras.find((candidate) => candidate.id === spirit.eraId);
  const completesEra =
    era !== undefined && era.spiritIds.every((spiritId) => placed.has(spiritId));
  const eraBonus = completesEra ? ERA_COMPLETION_BONUS : 0;
  return {
    base: BASE_PLACEMENT_INSIGHT,
    eraBonus,
    total: BASE_PLACEMENT_INSIGHT + eraBonus,
    completedEraId: completesEra && era ? era.id : null,
  };
}

// ── Victory-point race (unchanged) ──────────────────────────

/** The player and adversary victory-point totals at a point in time. */
export interface RisingVpTotals {
  /** The player's accumulated victory points. */
  readonly playerVp: number;
  /** The adversary's accumulated victory points. */
  readonly adversaryVp: number;
}

/** The outcome of the victory-point race. */
export type RisingRaceOutcome = 'in-progress' | 'won' | 'lost' | 'tie';

/** A full, inspectable victory-point race evaluation. */
export interface VpOutcomeEvaluation {
  /** The race outcome. */
  readonly outcome: RisingRaceOutcome;
  /** The winner, or `null` while the race is in progress. A tie is a player win. */
  readonly winner: 'player' | 'adversary' | null;
  /** The player's victory points. */
  readonly playerVp: number;
  /** The adversary's victory points. */
  readonly adversaryVp: number;
  /** The Rising clock (a year). */
  readonly clock: number;
  /** Whether the clock has reached {@link RISING_FINAL_YEAR}. */
  readonly expired: boolean;
}

/**
 * Evaluate the victory-point race.
 *
 * The race stays `in-progress` until the Rising clock reaches 1916. Once it
 * does, the side with the most victory points wins; a tie is a player win
 * (`winner: 'player'`), reported as the `tie` outcome so callers can surface
 * the draw explicitly.
 */
export function evaluateVpOutcome(
  totals: RisingVpTotals,
  clock: number,
  finalYear: number = RISING_FINAL_YEAR,
): VpOutcomeEvaluation {
  const expired = clock >= finalYear;
  const base = {
    playerVp: totals.playerVp,
    adversaryVp: totals.adversaryVp,
    clock,
    expired,
  } as const;

  if (!expired) {
    return { ...base, outcome: 'in-progress', winner: null };
  }
  if (totals.playerVp > totals.adversaryVp) {
    return { ...base, outcome: 'won', winner: 'player' };
  }
  if (totals.playerVp < totals.adversaryVp) {
    return { ...base, outcome: 'lost', winner: 'adversary' };
  }
  return { ...base, outcome: 'tie', winner: 'player' };
}

// ── Timeline completion (retained) ──────────────────────────

/**
 * Whether every target spirit has been placed.
 *
 * Retained as a pure timeline predicate: the target defaults to the full
 * roster (set at session creation), so it answers "is the full seven-era
 * timeline complete?". Placement order no longer matters (free placement), so
 * chronological ordering is not checked. It no longer decides the session
 * outcome — that is the victory-point race ({@link evaluateVpOutcome}).
 */
export function isTimelineComplete(state: RisingState): boolean {
  const placed = new Set(state.placedSpiritIds);
  return state.targetSpiritIds.every((spiritId) => placed.has(spiritId));
}
