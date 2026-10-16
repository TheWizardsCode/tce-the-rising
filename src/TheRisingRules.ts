/**
 * 1916: The Rising — free placement, placement bonuses, face-offs and
 * win/loss.
 *
 * The rules layer is pure and renderer-free. It composes the pure board
 * helpers from {@link ./TheRisingState} with the content roster to answer:
 *
 * 1. **Legality** — may a spirit be played from hand to a shared-board slot?
 *    Placement is **free**: any of the five board slots is legal as long
 *    as a player card does not already occupy it. The chronological-order
 *    constraint, the per-side timelines and the Memory/Insight/conversation
 *    economy are all retired by the confirmed core loop
 *    (RISE-0MV75X0CS0059QL1, AC2).
 * 2. **Face-offs** — battles are resolved at **board resolution** on a full
 *    board via {@link resolveBoardFaceOffs}; this module keeps the pure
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
  isBoardFull as isStateBoardFull,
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
 * Free placement on the confirmed shared board: a play is legal only while
 * the state is in a place-legal phase (`idle` or `place` — one action per
 * turn, mirroring the v4 state machine), the slot must be one of the five
 * board slots, the player must hold the spirit, the spirit must not already
 * sit on the board, and no player card may already occupy the slot. An
 * adversary card never blocks a player placement — battles resolve once the
 * board is full.
 */
export function canPlaceFromHand(
  state: RisingState,
  spiritOrId: Spirit | string,
  slotIndex: number,
  roster: Roster = ROSTER,
): LegalityResult {
  if (state.phase !== 'idle' && state.phase !== 'place') {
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
  return legalAction();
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

  // Face-offs are resolved at board resolution (resolveBoardFaceOffs) once the
  // shared board is full — not on placement. The Insight economy is retired.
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
 * Whether every slot of the shared board holds both a player and an adversary
 * card — the moment board resolution triggers (a confirmed-loop predicate).
 */
export function isTimelineComplete(state: RisingState): boolean {
  return isStateBoardFull(state.board);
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
  CONFIRMED_CLOCK_START_YEAR,
  advanceClockToLatestWinning,
  evaluateConfirmedMatchOutcome,
  isConfirmedGameOver,
  sweepBoardByClock,
  type ConfirmedMatchOutcome,
} from './TheRisingClock';
