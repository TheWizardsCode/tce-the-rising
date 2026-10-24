/**
 * 1916: The Rising — free placement, placement bonuses, face-offs and
 * win/loss.
 *
 * The rules layer is pure and renderer-free. It composes the pure board
 * helpers from {@link ./TheRisingState} with the content roster to answer:
 *
 * 1. **Legality** — may a spirit be played from hand to a shared-board slot?
 *    Placement is **ordered** (RISE-0MVLFNI8I004PK1B): a card may be
 *    played to any slot whose death year keeps the side's occupied row in
 *    **non-decreasing order left → right** (gaps and equal death years are
 *    legal; the adversary row never constrains a placement). The per-side
 *    timelines and the Memory/Insight/conversation economy are retired by
 *    the confirmed core loop (RISE-0MV75X0CS0059QL1, AC2); the ordering
 *    rule gates new placements only — existing boards are never re-sorted.
 * 2. **Face-offs** — battles are resolved at the **end of a round** via
 *    {@link resolveBoardFaceOffs} (a fully full board) or, when one side
 *    filled all five slots first, the fill-triggered
 *    {@link resolveFillTriggeredBoard} (contested slots face off, unopposed
 *    cards auto-win their own strength); this module keeps the pure
 *    single-slot {@link resolveFaceOff} for legacy callers.
 * 3. **Outcome** — at the end of the match the side with the most VP wins
 *    ({@link evaluateConfirmedMatchOutcome}; tie = player).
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
  deathYear,
  type Adversary,
  type AdversaryDeck,
  type Roster,
  type Spirit,
} from './TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  RISING_FINAL_YEAR,
  isSideFull as isStateSideFull,
  isValidSlotIndex,
  transition,
  type BoardSlot,
  type RisingState,
  type SpiritPlacement,
} from './TheRisingState';

/**
 * Insight awarded for any correct placement.
 *
 * Retired by the confirmed core loop (AC2): the Memory/Insight/conversation
 * economy no longer exists. Retained as a constant only for callers that
 * interpolate legacy copy; the confirmed loop never spends it.
 */
export const BASE_PLACEMENT_INSIGHT = 0;

/**
 * Bonus Insight awarded when a placement completes an era sub-sequence.
 *
 * Retired with the Insight economy (AC2): era-completion bonuses no longer
 * exist in the confirmed core loop.
 */
export const ERA_COMPLETION_BONUS = 0;

/** Victory points the winning side scores per point of the loser's strength. */
export const FACE_OFF_VP_PER_STRENGTH = 1;

// ── Free-placement legality (confirmed core loop, AC2) ─────

/**
 * Whether `spirit` may be played from hand to board `slotIndex`.
 *
 * Ordered placement on the confirmed shared board
 * (RISE-0MVLFNI8I004PK1B): a play is legal only while the state is in a
 * place-legal phase (`idle`, `place` or the placement-only `grace` phase —
 * one action per turn, mirroring the v4 state machine), the slot must be one
 * of the five board slots, the player must hold the spirit, the spirit must
 * not already sit on the board, no player card may already occupy the slot,
 * **and** the placement must keep the player's occupied row in
 * **non-decreasing death-year order left → right** ({@link canPlaceInOrder}).
 * An adversary card never blocks or constrains a player placement — battles
 * resolve at the end of the round (when a side fills its five slots or the
 * board is fully full), and the ordering rule never re-sorts existing cards.
 */
export function canPlaceFromHand(
  state: RisingState,
  spiritOrId: Spirit | string,
  slotIndex: number,
  roster: Roster = ROSTER,
): LegalityResult {
  if (state.phase !== 'idle' && state.phase !== 'place' && state.phase !== 'grace') {
    return illegalAction(`Cannot place a spirit while in phase "${state.phase}".`);
  }
  const spirit =
    typeof spiritOrId === 'string'
      ? roster.spirits.find((candidate) => candidate.id === spiritOrId)
      : spiritOrId;
  if (!spirit) {
    return illegalAction(`Unknown spirit "${String(spiritOrId)}".`);
  }
  if (!state.hand.includes(spirit.id)) {
    return illegalAction(`${spirit.name} is not in hand.`);
  }
  if (state.board.some((slot) => slot.player?.spiritId === spirit.id)) {
    return illegalAction(`${spirit.name} is already on the board.`);
  }
  if (!isValidSlotIndex(slotIndex)) {
    return illegalAction(`Slot ${slotIndex} is not a valid board slot.`);
  }
  if (!isSlotFreeForPlayer(state.board, slotIndex)) {
    return illegalAction(`Slot ${slotIndex} is already occupied by a placed card.`);
  }
  // Ordered placement: the death year must keep the player's occupied row
  // non-decreasing left → right (RISE-0MVLFNI8I004PK1B). Gaps and equal
  // death years are legal; the adversary row is ignored; existing cards are
  // never re-sorted — the constraint gates new placements only.
  const violations = findOrderingViolations(
    { cards: playerOrderingCards(state, roster) },
    'player',
    slotIndex,
    deathYear(spirit),
  );
  if (violations.length > 0) {
    const parts = violations.map((violation) =>
      violation.side === 'left'
        ? `the card in slot ${violation.slotIndex} died ${violation.deathYear}, `
          + `later than ${spirit.name}'s ${deathYear}`
        : `the card in slot ${violation.slotIndex} died ${violation.deathYear}, `
          + `earlier than ${spirit.name}'s ${deathYear}`,
    );
    return illegalAction(
      `Cannot place ${spirit.name} in slot ${slotIndex}: the timeline must stay `
      + `in order left to right — ${parts.join('; ')}.`,
    );
  }
  return legalAction();
}

/**
 * The player-side cards of a state's board, resolved through `roster`.
 *
 * Mirrors {@link stateBoardToLoopBoard} but honours the caller-supplied
 * roster (so custom-roster tests exercise the ordering predicate with the
 * same figures they place). Unknown ids are skipped: a card outside the
 * roster cannot contribute a death year, so it is left out of the ordering
 * check.
 */
function playerOrderingCards(
  state: RisingState,
  roster: Roster,
): readonly BoardCard[] {
  const cards: BoardCard[] = [];
  state.board.forEach((slot, slotIndex) => {
    const spiritId = slot.player?.spiritId;
    if (!spiritId) return;
    const spirit = roster.spirits.find((candidate) => candidate.id === spiritId);
    if (spirit) cards.push(figureToBoardCard(spirit, 'player', slotIndex));
  });
  return cards;
}

/** Whether a board slot is free of player cards (adversary cards do not block). */
export function isSlotFreeForPlayer(
  board: readonly BoardSlot[],
  slotIndex: number,
): boolean {
  return isValidSlotIndex(slotIndex) && (board[slotIndex]?.player ?? null) === null;
}

// ── Face-offs (confirmed board resolution) ────────────────

/** The outcome of a single board-slot face-off. */
export interface FaceOffResolution {
  /** The board slot the battle took place at. */
  readonly slotIndex: number;
  /** The player's spirit id. */
  readonly spiritId: string;
  /** The adversary id. */
  readonly adversaryId: string;
  /** The player's base strength. */
  readonly spiritStrength: number;
  /** The placement bonus applied to the player's strength (always 0 — the
   * canonical bonus is retired; the confirmed +1 chronological bonus is
   * evaluated per-board via {@link evaluateChronologicalBonus}). */
  readonly placementBonus: number;
  /** The player's total strength (strength + bonus). */
  readonly playerTotal: number;
  /** The adversary's total strength. */
  readonly adversaryTotal: number;
  /** Whether the player won (a tie is a player win). */
  readonly playerWon: boolean;
  /** Which side's card is removed from the board. */
  readonly loserRemoved: 'player' | 'adversary';
  /** Victory points the player gains (loser's strength when the player wins). */
  readonly playerVp: number;
  /** Victory points the adversary gains (loser's strength when the adversary wins). */
  readonly adversaryVp: number;
}

/**
 * Resolve a single slot face-off between a player spirit and an adversary.
 *
 * Pure and deterministic: the higher total strength wins (`spirit.strength`
 * vs the adversary's strength); the loser is removed; the winner's side scores
 * the loser's strength in victory points; a tie is a player win.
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
  // Raw strength: the canonical placement bonus is retired; the confirmed +1
  // chronological bonus is evaluated per-board via evaluateChronologicalBonus.
  const placementBonus = 0;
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
  /** The placement bonus tier applied (always `0` — the canonical +2/+1/+0
   * tiers are retired), or `null` when rejected. */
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
 * Ordered placement (RISE-0MVLFNI8I004PK1B): the play must keep the
 * player's occupied row in non-decreasing death-year order left → right
 * (via {@link canPlaceFromHand}); an out-of-order play is rejected and the
 * state is returned untouched. The placement awards Insight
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
  _deck: AdversaryDeck = ADVERSARIES,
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
  };
  const placed = transition(state, { type: 'place-spirit', slotIndex, placement });
  if (!placed.result.legal) {
    return { state, result: placed.result, placementBonus: null, placement: null, faceOff: null, score: null };
  }

  // Face-offs are resolved at the end of the round (resolveBoardFaceOffs on a
  // full board, resolveFillTriggeredBoard when a side fills first) — not on
  // placement. The Insight economy is retired.
  const score = { base: 0, eraBonus: 0, total: 0, completedEraId: null };
  const next = placed.state;
  return {
    state: next,
    result: legalAction(),
    // The canonical placement bonus is retired; the confirmed +1 chronological
    // bonus is board-level (RISE-0MV75X0CS0059QL1).
    placementBonus: 0,
    placement,
    faceOff: null,
    score,
  };
}

/**
 * Fold a face-off outcome into a state: remove the loser from its side of the
 * board slot, accrue the winner's victory points and record {@link RisingState.lastFaceOff}.
 *
 * Shared by both directions — the player facing an adversary slot
 * (`player-play`) and the adversary facing a player slot
 * (`adversary-play`).
 */
export function applyFaceOffOutcome(
  state: RisingState,
  resolution: FaceOffResolution,
  opponentPlacement: { adversaryId: string } | undefined,
  direction: 'player-play' | 'adversary-play',
): RisingState {
  const board = state.board.map((slot, index) => {
    if (index !== resolution.slotIndex) {
      return slot;
    }
    if (resolution.loserRemoved === 'adversary') {
      return { ...slot, adversary: null };
    }
    if (resolution.loserRemoved === 'player') {
      return { ...slot, player: null };
    }
    return slot;
  });
  const next = {
    ...state,
    board,
    playerVp: state.playerVp + resolution.playerVp,
    adversaryVp: state.adversaryVp + resolution.adversaryVp,
  };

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
 * The Insight economy is retired by the confirmed core loop (AC2): placements
 * score no Insight and award no era-completion bonus. Kept as a zero-valued
 * compat shim for legacy callers.
 */
export function scorePlacement(
  state: RisingState,
  spirit: Spirit,
  roster: Roster = ROSTER,
): PlacementScore {
  void state;
  void spirit;
  void roster;
  return {
    base: BASE_PLACEMENT_INSIGHT,
    eraBonus: ERA_COMPLETION_BONUS,
    total: BASE_PLACEMENT_INSIGHT + ERA_COMPLETION_BONUS,
    completedEraId: null,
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

// ── Board completion (the confirmed loop's win clock) ──────

/**
 * Whether the timeline is **complete** — the per-side fill concept
 * (RISE-0MVCG55LR0095AJJ, AC5).
 *
 * The confirmed loop's completion predicate: the round stops normal play as
 * soon as **one** side holds a card in every one of its five board slots (the
 * side-full end-of-round trigger), not only once both sides are full. A fully
 * full board is complete too. This mirrors {@link boardFillStatus}'s
 * `side-full` and `full` states, expressed over a {@link RisingState}.
 *
 * Pure and deterministic: derived only from the state's board occupancy.
 */
export function isTimelineComplete(state: RisingState): boolean {
  return isStateSideFull(state.board, 'player') || isStateSideFull(state.board, 'adversary');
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
// those confirmed rules, written in terms of plain board fixtures. The bonus
// and face-off rules remain here; the **clock, sweep, game-end and match
// outcome** were adopted into their canonical home in
// {@link ./TheRisingClock} (RISE-0MV9MDSIY005AE92) — see the re-exports at
// the end of this module.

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

/**
 * Produce a {@link BoardCard} for a roster figure (spirit or adversary) at a
 * board slot.
 *
 * The card's death year is the figure's `dateRange.to` via
 * {@link deathYear} — the value the chronological +1 bonus and the
 * death-date clock operate on (RISE-0MV75X0CS0059QL1; F3 AC1).
 *
 * @param figure    The spirit or adversary to commit to the board.
 * @param side      Which side of the board the card sits on.
 * @param slotIndex The board slot the card occupies.
 */
export function figureToBoardCard(
  figure: Spirit | Adversary,
  side: BoardSide,
  slotIndex: number,
): BoardCard {
  return {
    cardId: figure.id,
    side,
    slotIndex,
    strength: figure.strength,
    deathYear: deathYear(figure),
  };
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
 * Convert a {@link RisingState}'s per-slot board into the confirmed loop's
 * flat {@link LoopBoard} shape, looking figures up in the canonical rosters.
 *
 * Unknown ids are skipped: a card outside the roster cannot contribute a
 * strength or death date, so it is left out of face-off resolution. Pure — the
 * input state is never mutated.
 */
export function stateBoardToLoopBoard(state: RisingState): LoopBoard {
  const cards: BoardCard[] = [];
  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    const boardSlot = state.board[slot];
    if (!boardSlot) continue;
    if (boardSlot.player) {
      const spirit = ROSTER.spirits.find(
        (candidate) => candidate.id === boardSlot.player?.spiritId,
      );
      if (spirit) cards.push(figureToBoardCard(spirit, 'player', slot));
    }
    if (boardSlot.adversary) {
      const adversary = ADVERSARIES.find(
        (candidate) => candidate.id === boardSlot.adversary?.adversaryId,
      );
      if (adversary) cards.push(figureToBoardCard(adversary, 'adversary', slot));
    }
  }
  return { cards };
}

/**
 * Rebuild per-slot occupancy from a resolved/swept {@link LoopBoard}.
 *
 * Borrows the current board's length; every slot starts empty on both sides,
 * then the surviving cards repopulate it (swept/losing cards never come back).
 * Immutable: each slot is replaced, never mutated.
 */
export function loopBoardToStateBoard(
  board: LoopBoard,
  current: readonly BoardSlot[],
): readonly BoardSlot[] {
  const slots: BoardSlot[] = current.map(() => ({ player: null, adversary: null }));
  for (const card of board.cards) {
    const base = slots[card.slotIndex];
    if (!base) continue;
    if (card.side === 'player') {
      const spirit = ROSTER.spirits.find((candidate) => candidate.id === card.cardId);
      if (spirit) {
        slots[card.slotIndex] = {
          ...base,
          player: {
            spiritId: spirit.id,
            eraId: spirit.eraId,
            year: spirit.dateRange.from,
          },
        };
      }
    } else {
      const adversary = ADVERSARIES.find((candidate) => candidate.id === card.cardId);
      if (adversary) {
        slots[card.slotIndex] = {
          ...base,
          adversary: { adversaryId: adversary.id, eraId: adversary.eraId },
        };
      }
    }
  }
  return slots;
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

// ── Ordered placement (RISE-0MVLFNI8I004PK1B) ────────────────────

/**
 * A same-side card that blocks a candidate placement.
 *
 * `side` tells which side of the candidate slot the constraining card sits
 * on: a **left** card that died **later** than the candidate, or a **right**
 * card that died **earlier** than the candidate, would break the row's
 * non-decreasing left → right order.
 */
export interface OrderingViolation {
  /** The board slot of the constraining card. */
  readonly slotIndex: number;
  /** The constraining card's death year. */
  readonly deathYear: number;
  /** Whether the constraining card sits left or right of the candidate slot. */
  readonly side: 'left' | 'right';
}

/**
 * Every same-side card that the candidate placement would put out of order.
 *
 * The resulting same-side occupied row (existing cards plus the candidate at
 * `slotIndex`) must be **non-decreasing** left → right; gaps and equal death
 * years are legal. Every violating card is reported, in slot order, so the
 * caller can name the constraining neighbour(s) and year(s). An invalid slot
 * index reports no violations ({@link canPlaceInOrder} then rejects it).
 */
export function findOrderingViolations(
  board: LoopBoard,
  side: BoardSide,
  slotIndex: number,
  candidateDeathYear: number,
): readonly OrderingViolation[] {
  if (!isValidSlotIndex(slotIndex)) {
    return [];
  }
  const violations: OrderingViolation[] = [];
  for (const card of board.cards) {
    if (card.side !== side || card.slotIndex === slotIndex) {
      continue;
    }
    if (card.slotIndex < slotIndex && card.deathYear > candidateDeathYear) {
      violations.push({ slotIndex: card.slotIndex, deathYear: card.deathYear, side: 'left' });
    } else if (card.slotIndex > slotIndex && card.deathYear < candidateDeathYear) {
      violations.push({ slotIndex: card.slotIndex, deathYear: card.deathYear, side: 'right' });
    }
  }
  return violations.sort((a, b) => a.slotIndex - b.slotIndex);
}

/**
 * Whether placing a card with `candidateDeathYear` at `slotIndex` keeps the
 * side's occupied row in **non-decreasing** death-year order left → right.
 *
 * Pure, deterministic and renderer-free. Gaps (empty slots), equal death
 * years, an empty side and a single placed card are all legal; an invalid
 * slot index is illegal; the other side's cards never constrain the result.
 *
 * @param board               The flat board to check against.
 * @param side                The side whose row must stay ordered.
 * @param slotIndex           The candidate slot.
 * @param candidateDeathYear  The death year of the candidate card.
 */
export function canPlaceInOrder(
  board: LoopBoard,
  side: BoardSide,
  slotIndex: number,
  candidateDeathYear: number,
): boolean {
  if (!isValidSlotIndex(slotIndex)) {
    return false;
  }
  return findOrderingViolations(board, side, slotIndex, candidateDeathYear).length === 0;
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

// ── Confirmed clock, sweep and game end (RISE-0MV9MDSIY005AE92) ──
//
// The canonical death-date clock ({@link advanceClockToLatestWinning}), death
// sweep ({@link sweepBoardByClock}), game-end predicate
// ({@link isConfirmedGameOver}) and match outcome
// ({@link evaluateConfirmedMatchOutcome}) live in {@link ./TheRisingClock};
// re-exported here so callers that resolve the confirmed loop through the
// rules layer keep a stable public surface.
export {
  CONFIRMED_CLOCK_MAX_STEP_YEARS,
  CONFIRMED_CLOCK_START_YEAR,
  advanceClockToLatestWinning,
  evaluateConfirmedMatchOutcome,
  isConfirmedGameOver,
  sweepBoardByClock,
  type ConfirmedMatchOutcome,
} from './TheRisingClock';

// ── Side-full end-of-round trigger + fill-triggered resolution ──
//
// Side-full end-of-round change (RISE-0MVCG55LR0095AJJ, AC1/AC3/AC4): once a
// placement fills all five slots of one side while the other side still has a
// free slot, the round enters a placement-only grace turn and then resolves —
// even though the other side is not full. This pure section provides the
// per-side fill trigger ({@link boardFillStatus}) and the fill-triggered
// resolution ({@link resolveFillTriggeredBoard}) in which unopposed slots
// auto-win: they score the winning card's own strength in VP and count as
// winning cards for the death-date clock; contested slots reuse the existing
// end-of-board face-off pipeline exactly (RISE-0MV9MDS6J0039JNH).

/**
 * The shared board's fill state — which end-of-round path applies.
 *
 * - `open` — neither side fills all five slots; play continues normally.
 * - `side-full` — exactly one side holds a card in every slot; the round
 *   enters the placement-only grace phase (the opponent takes one final
 *   placement), then resolves via {@link resolveFillTriggeredBoard}.
 * - `full` — both sides hold a card in every slot; the existing end-of-board
 *   resolution runs directly, with no grace turn.
 */
export type BoardFillStatus = 'open' | 'side-full' | 'full';

/**
 * The shared board's fill state (see {@link BoardFillStatus}).
 *
 * Pure and deterministic: the same board always yields the same status.
 */
export function boardFillStatus(board: LoopBoard): BoardFillStatus {
  const sideFull = (side: BoardSide): boolean =>
    Array.from({ length: BOARD_SLOT_COUNT }, (_, slot) => slot).every((slot) =>
      boardSideAt(board, side, slot),
    );
  const playerFull = sideFull('player');
  const adversaryFull = sideFull('adversary');
  if (playerFull && adversaryFull) {
    return 'full';
  }
  if (playerFull || adversaryFull) {
    return 'side-full';
  }
  return 'open';
}

/**
 * The outcome of one slot under a fill-triggered resolution.
 *
 * A slot is either **contested** (both sides hold a card — resolved exactly
 * as the end-of-board pipeline today), **unopposed** (a card on only one side
 * — an automatic win for that side), or **empty** (`winner: null`).
 */
export interface FillTriggeredSlotOutcome {
  /** The board slot. */
  readonly slotIndex: number;
  /** Whether both sides occupied the slot (a real battle). */
  readonly contested: boolean;
  /** The winning side, or `null` when the slot is empty on both sides. */
  readonly winner: BoardSide | null;
  /** The losing side, or `null` when the slot was unopposed or empty. */
  readonly loser: BoardSide | null;
  /** The removed (losing) card id, or `null` when nothing was removed. */
  readonly loserCardId: string | null;
  /** The player's total strength (base + chronological +1) in a contested
   * battle, or `null` when the slot was unopposed. */
  readonly playerTotal: number | null;
  /** The adversary's total strength in a contested battle, or `null` when the
   * slot was unopposed. */
  readonly adversaryTotal: number | null;
  /** Whether the contested battle was a tie (a tie is a player win). Always
   * `false` for unopposed slots. */
  readonly tie: boolean;
  /** Victory points the player gains from this slot (the loser's strength on
   * a contested win, the winning card's own strength on a player auto-win). */
  readonly playerVp: number;
  /** Victory points the adversary gains from this slot. */
  readonly adversaryVp: number;
  /** The winning card's death year (drives the death-date clock), or `null`
   * when the slot is empty. */
  readonly winningDeathYear: number | null;
}

/**
 * The fill-triggered resolution of a side-full board.
 *
 * Contested slots reuse {@link resolveBoardFaceOffs} unchanged; each
 * unopposed slot auto-wins for its occupying side. The winning death years
 * feed {@link advanceClockToLatestWinning} and the swept board feeds
 * {@link sweepBoardByClock} — the normal death sweep applies afterwards.
 */
export interface FillTriggeredResolution {
  /** Every slot's outcome, in slot order. */
  readonly slots: readonly FillTriggeredSlotOutcome[];
  /** The player's total VP delta (contested wins + player auto-wins). */
  readonly playerVpGained: number;
  /** The adversary's total VP delta (contested wins + adversary auto-wins). */
  readonly adversaryVpGained: number;
  /** Every winning card's death year, in slot order — the winning cards whose
   * latest (monotonic) death year the death-date clock advances to. */
  readonly winningDeathYears: readonly number[];
  /** The ids of every removed card (contested losers only — auto-wins stay). */
  readonly removedCardIds: readonly string[];
  /** The board after contested losers are removed (unopposed winners stay). */
  readonly swept: LoopBoard;
}

/**
 * Resolve the board at the end of the round — the **fill-triggered
 * resolution** (RISE-0MVCG55LR0095AJJ, AC3/AC4).
 *
 * Called when one side has filled all five slots (see {@link boardFillStatus}
 * `side-full`). Per slot:
 *
 * - **Contested** (both sides hold a card): resolved exactly as today via the
 *   existing end-of-board pipeline — total strength (base + the +1
 *   chronological bonus), the higher total wins, a tie is a player win, the
 *   loser is removed, and the winner's side scores the loser's strength in VP
 *   ({@link resolveBoardFaceOffs}).
 * - **Unopposed** (a card on only one side): an automatic win for that side —
 *   it scores the winning card's **own** strength in VP at
 *   {@link FACE_OFF_VP_PER_STRENGTH}, and the card counts as a winning card so
 *   the death-date clock can advance to its death year.
 * - **Empty**: no outcome.
 *
 * Pure and deterministic; composes {@link resolveBoardFaceOffs} for the
 * contested slots rather than forking it.
 */
export function resolveFillTriggeredBoard(board: LoopBoard): FillTriggeredResolution {
  // Contested slots resolve via the existing end-of-board pipeline; unopposed
  // and empty slots are skipped there (the caller is responsible for calling
  // this route only when a side has filled — a fill-triggered resolution).
  const contested = resolveBoardFaceOffs(board);
  const faceOffsBySlot = new Map(
    contested.faceOffs.map((faceOff) => [faceOff.slotIndex, faceOff] as const),
  );
  const slots: FillTriggeredSlotOutcome[] = [];
  const winningDeathYears: number[] = [];
  let playerVpGained = contested.playerVpGained;
  let adversaryVpGained = contested.adversaryVpGained;

  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    const player = boardCardAt(board, 'player', slot);
    const adversary = boardCardAt(board, 'adversary', slot);
    const faceOff = faceOffsBySlot.get(slot);
    if (faceOff) {
      // Contested — the existing face-off pipeline resolved this slot.
      const winningDeathYear =
        faceOff.winner === 'player' ? player?.deathYear : adversary?.deathYear;
      slots.push({
        slotIndex: slot,
        contested: true,
        winner: faceOff.winner,
        loser: faceOff.loser,
        loserCardId: faceOff.loserCardId,
        playerTotal: faceOff.playerTotal,
        adversaryTotal: faceOff.adversaryTotal,
        tie: faceOff.tie,
        playerVp: faceOff.playerVp,
        adversaryVp: faceOff.adversaryVp,
        winningDeathYear: winningDeathYear ?? null,
      });
      if (winningDeathYear !== undefined) {
        winningDeathYears.push(winningDeathYear);
      }
      continue;
    }
    if (player) {
      // Player unopposed: an automatic win for the player scoring the card's
      // own strength.
      const vp = player.strength * FACE_OFF_VP_PER_STRENGTH;
      playerVpGained += vp;
      winningDeathYears.push(player.deathYear);
      slots.push({
        slotIndex: slot,
        contested: false,
        winner: 'player',
        loser: null,
        loserCardId: null,
        playerTotal: null,
        adversaryTotal: null,
        tie: false,
        playerVp: vp,
        adversaryVp: 0,
        winningDeathYear: player.deathYear,
      });
    } else if (adversary) {
      // Adversary unopposed: an automatic win for the adversary scoring the
      // card's own strength.
      const vp = adversary.strength * FACE_OFF_VP_PER_STRENGTH;
      adversaryVpGained += vp;
      winningDeathYears.push(adversary.deathYear);
      slots.push({
        slotIndex: slot,
        contested: false,
        winner: 'adversary',
        loser: null,
        loserCardId: null,
        playerTotal: null,
        adversaryTotal: null,
        tie: false,
        playerVp: 0,
        adversaryVp: vp,
        winningDeathYear: adversary.deathYear,
      });
    } else {
      slots.push({
        slotIndex: slot,
        contested: false,
        winner: null,
        loser: null,
        loserCardId: null,
        playerTotal: null,
        adversaryTotal: null,
        tie: false,
        playerVp: 0,
        adversaryVp: 0,
        winningDeathYear: null,
      });
    }
  }

  return {
    slots,
    playerVpGained,
    adversaryVpGained,
    winningDeathYears,
    removedCardIds: [...contested.removedCardIds],
    swept: contested.swept,
  };
}
