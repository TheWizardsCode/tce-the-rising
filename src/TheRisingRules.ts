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
  BOARD_SLOT_COUNT,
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

// ── Confirmed core loop: shared 5-slot board (RISE-0MV75X0CS0059QL1) ──
//
// The producer confirmed a leaner core loop on 2026-10-15: a **shared board of
// five slots** (at most one card per side per slot), **place-or-draw turns**
// with a three-card starting hand and a cap of five, a **free draw** (no
// Memory/conversation/Insight), a **+1 chronological placement bonus** (a card
// in order with every existing same-side neighbour gets +1 at face-off),
// **end-of-board face-offs** (higher total strength wins, tie = player win, the
// winner's side scores the loser's strength in VP, the losing card is removed),
// a **monotonic death-date clock**, a **sweep of cards whose death date
// precedes the clock**, and a game end when the clock reaches **1916** (after a
// board resolves) or a **draw deck runs out** — the side with the most VP wins,
// a tie being a player win.
//
// This additive section is a pure, renderer-free reference implementation of
// those confirmed rules. It is deliberately written in terms of plain board
// fixtures (it does not depend on the retired v3 `RisingState` timeline
// machinery), so the acceptance tests (F1) and the follow-up schema/rules
// children (F4–F7) can adopt it without a flag day.

/** The +1 magnitude of the confirmed chronological placement bonus. */
export const CHRONOLOGICAL_BONUS = 1;

/** Which side of the shared board a card belongs to. */
export type BoardSide = 'player' | 'adversary';

/**
 * A card committed to a slot of the confirmed shared board.
 *
 * `deathYear` is the card's death date (`dateRange.to`), the key the
 * chronological bonus and the clock operate on.
 */
export interface BoardCard {
  /** The spirit or adversary id. */
  readonly cardId: string;
  /** Which side the card sits on. */
  readonly side: BoardSide;
  /** The board slot the card occupies (`0`…{@link BOARD_SLOT_COUNT}−1). */
  readonly slotIndex: number;
  /** Base strength in a face-off (`1`–`3`). */
  readonly strength: number;
  /** The card's death year. */
  readonly deathYear: number;
}

/**
 * The confirmed shared board: a flat set of {@link BoardCard}s, at most one
 * card per side per slot.
 */
export interface LoopBoard {
  readonly cards: readonly BoardCard[];
}

/** The card at `(side, slotIndex)`, or `undefined` when the slot is empty on that side. */
export function boardCardAt(
  board: LoopBoard,
  side: BoardSide,
  slotIndex: number,
): BoardCard | undefined {
  return board.cards.find(
    (card) => card.side === side && card.slotIndex === slotIndex,
  );
}

/** Whether a side has placed a card at `slotIndex`. */
export function boardSideAt(
  board: LoopBoard,
  side: BoardSide,
  slotIndex: number,
): boolean {
  return boardCardAt(board, side, slotIndex) !== undefined;
}

/**
 * Whether the shared board is **full**: every slot holds one card on each side
 * (both players have filled all five slots).
 */
export function isBoardFull(board: LoopBoard): boolean {
  if (board.cards.length !== BOARD_SLOT_COUNT * 2) {
    return false;
  }
  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    if (!boardSideAt(board, 'player', slot) || !boardSideAt(board, 'adversary', slot)) {
      return false;
    }
  }
  return true;
}

/**
 * The confirmed **+1 chronological placement bonus** for a card at a slot.
 *
 * A card gains {@link CHRONOLOGICAL_BONUS} at face-off when **every adjacent
 * slot that exists** is occupied by a **same-side** card (an end slot needs its
 * single neighbour, a middle slot needs both) **and** the death dates across the
 * sequence left → centre → right are **non-decreasing**.
 *
 * Pure and deterministic; the adversary earns the bonus symmetrically.
 */
export function evaluateChronologicalBonus(
  board: LoopBoard,
  side: BoardSide,
  slotIndex: number,
): 0 | 1 {
  const centre = boardCardAt(board, side, slotIndex);
  if (!centre) {
    return 0;
  }
  const left = slotIndex - 1 >= 0 ? boardCardAt(board, side, slotIndex - 1) : undefined;
  const right = slotIndex + 1 < BOARD_SLOT_COUNT ? boardCardAt(board, side, slotIndex + 1) : undefined;
  // Every adjacent slot that exists must hold a same-side card.
  if (slotIndex - 1 >= 0 && !left) {
    return 0;
  }
  if (slotIndex + 1 < BOARD_SLOT_COUNT && !right) {
    return 0;
  }
  // Death dates across the sequence (left → centre → right) must be
  // non-decreasing.
  const sequence = [left, centre, right].filter(
    (card): card is BoardCard => card !== undefined,
  );
  for (let i = 1; i < sequence.length; i += 1) {
    if (sequence[i - 1].deathYear > sequence[i].deathYear) {
      return 0;
    }
  }
  return CHRONOLOGICAL_BONUS;
}

/**
 * A single resolved slot battle: totals, the winner and the VP delta.
 *
 * `winner` is the side whose card survives the slot; `loserCardId` names the
 * removed card. A **tie is a player win** with **no VP delta** (there is no
 * loser strength to score — F6 AC2 records the same rule).
 */
export interface SlotFaceOff {
  readonly slotIndex: number;
  readonly playerId: string;
  readonly adversaryId: string;
  readonly playerStrength: number;
  readonly adversaryStrength: number;
  readonly playerBonus: 0 | 1;
  readonly adversaryBonus: 0 | 1;
  readonly playerTotal: number;
  readonly adversaryTotal: number;
  readonly tie: boolean;
  readonly winner: BoardSide;
  readonly loser: BoardSide;
  readonly loserCardId: string;
  /** The winner's side gains the loser's **base** strength in VP (0 on a tie). */
  readonly playerVp: number;
  /** The loser's **base** strength in VP for the adversary (0 on a tie). */
  readonly adversaryVp: number;
}

/**
 * The end-of-board face-off resolution: one battle per slot, both directions.
 *
 * Only meaningful when the board is full ({@link isBoardFull}); the caller is
 * responsible for checking `full` first.
 */
export interface BoardFaceOffResolution {
  /** Every slot's battle, in slot order. */
  readonly faceOffs: readonly SlotFaceOff[];
  /** The winner's side of each slot. */
  readonly winners: readonly BoardSide[];
  /** The death year of each slot's winning card, in slot order. */
  readonly winningDeathYears: readonly number[];
  /** The ids of every losing card (removed after the resolution). */
  readonly removedCardIds: readonly string[];
  /** The player's total VP delta from all slots. */
  readonly playerVpGained: number;
  /** The adversary's total VP delta from all slots. */
  readonly adversaryVpGained: number;
  /** The board after removal of the losing cards. */
  readonly swept: LoopBoard;
}

/**
 * Resolve every slot of a **full** shared board (AC3).
 *
 * Per slot: total strength = base strength + {@link evaluateChronologicalBonus};
 * the **higher total wins**, a **tie is a player win**; the winner's side
 * **scores the loser's base strength** in VP, and the **losing card is
 * removed** from the board (`swept`). Produces an inspectable per-slot record
 * for both directions.
 *
 * Pure and deterministic; throws no assumptions about the caller's phase.
 */
export function resolveBoardFaceOffs(board: LoopBoard): BoardFaceOffResolution {
  const faceOffs: SlotFaceOff[] = [];
  const winners: BoardSide[] = [];
  const winningDeathYears: number[] = [];
  const removed: BoardCard[] = [];
  let playerVpGained = 0;
  let adversaryVpGained = 0;

  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    const player = boardCardAt(board, 'player', slot);
    const adversary = boardCardAt(board, 'adversary', slot);
    if (!player || !adversary) {
      // Not a full board: leave this slot unresolved and move on (the caller
      // gates on isBoardFull in practice; this keeps the loop total).
      continue;
    }
    const playerBonus = evaluateChronologicalBonus(board, 'player', slot);
    const adversaryBonus = evaluateChronologicalBonus(board, 'adversary', slot);
    const playerTotal = player.strength + playerBonus;
    const adversaryTotal = adversary.strength + adversaryBonus;
    const tie = playerTotal === adversaryTotal;
    const playerWon = playerTotal >= adversaryTotal; // a tie is a player win
    const winner: BoardSide = playerWon ? 'player' : 'adversary';
    const loser: BoardSide = playerWon ? 'adversary' : 'player';
    const winnerCard = playerWon ? player : adversary;
    const loserCard = playerWon ? adversary : player;
    const playerVp = playerWon && !tie ? loserCard.strength * FACE_OFF_VP_PER_STRENGTH : 0;
    const adversaryVp = !playerWon ? loserCard.strength * FACE_OFF_VP_PER_STRENGTH : 0;

    faceOffs.push({
      slotIndex: slot,
      playerId: player.cardId,
      adversaryId: adversary.cardId,
      playerStrength: player.strength,
      adversaryStrength: adversary.strength,
      playerBonus,
      adversaryBonus,
      playerTotal,
      adversaryTotal,
      tie,
      winner,
      loser,
      loserCardId: loserCard.cardId,
      playerVp,
      adversaryVp,
    });
    winners.push(winner);
    winningDeathYears.push(winnerCard.deathYear);
    removed.push(loserCard);
    playerVpGained += playerVp;
    adversaryVpGained += adversaryVp;
  }

  const removedIds = new Set(removed.map((card) => card.cardId));
  return {
    faceOffs,
    winners,
    winningDeathYears,
    removedCardIds: removed.map((card) => card.cardId),
    playerVpGained,
    adversaryVpGained,
    swept: {
      cards: board.cards.filter((card) => !removedIds.has(card.cardId)),
    },
  };
}

/** The confirmed clock's start year. */
export const CONFIRMED_CLOCK_START_YEAR = 1169;

/**
 * Advance the confirmed clock to the **latest winning-card death date**,
 * monotonically (never decreases).
 */
export function advanceClockToLatestWinning(
  currentClock: number,
  winningDeathYears: readonly number[],
): number {
  const latest = winningDeathYears.length > 0 ? Math.max(...winningDeathYears) : currentClock;
  return Math.max(currentClock, latest);
}

/**
 * The **death sweep**: remove every board card whose death date is **strictly
 * earlier than** the clock; cards whose death year **equals** the clock stay.
 */
export function sweepBoardByClock(board: LoopBoard, clock: number): LoopBoard {
  return {
    cards: board.cards.filter((card) => card.deathYear >= clock),
  };
}

/**
 * Whether the match is over **after a board resolves**: the clock has reached
 * the final year (1916), or either side's draw deck has run out (no re-shuffle).
 */
export function isConfirmedGameOver(
  clock: number,
  playerDeckRemaining: number,
  adversaryDeckRemaining: number,
): boolean {
  return clock >= RISING_FINAL_YEAR || playerDeckRemaining <= 0 || adversaryDeckRemaining <= 0;
}

/** The result of the confirmed match: the side with the most VP wins. */
export interface ConfirmedMatchOutcome {
  /** The winner ('player' on a tie — a tie is a player win). */
  readonly winner: BoardSide;
  /** Whether the VP totals were exactly equal. */
  readonly tie: boolean;
  readonly playerVp: number;
  readonly adversaryVp: number;
}

/**
 * The confirmed **match outcome**: most VP wins; **a tie is a player win**
 * (mirrors the retired VP-race tie rule).
 */
export function evaluateConfirmedMatchOutcome(
  playerVp: number,
  adversaryVp: number,
): ConfirmedMatchOutcome {
  const tie = playerVp === adversaryVp;
  return {
    winner: tie || playerVp > adversaryVp ? 'player' : 'adversary',
    tie,
    playerVp,
    adversaryVp,
  };
}
