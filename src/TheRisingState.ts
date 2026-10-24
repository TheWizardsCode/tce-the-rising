/**
 * 1916: The Rising — pure game state and phase state machine.
 *
 * This module is deliberately renderer-free. It defines the serialisable
 * {@link RisingState} record, the deterministic {@link RisingPhase} state
 * machine, and the pure helpers the rules layer composes.
 *
 * Core loop (confirmed, RISE-0MV75X0CS0059QL1; side-full end-of-round
 * trigger RISE-0MVCG55LR0095AJJ):
 *
 *   A **shared board of 5 slots** — at most one card per side per slot.
 *   Each side starts with a 3-card hand (cap 5). Each turn a side either
 *   **draws** (free, no resources), **places** a card onto the board or
 *   **discards** one hand card to its face-up discard pile (the escape hatch
 *   when ordered placement leaves no legal slot). Placement is **ordered**:
 *   a card may only be played where its death year keeps that side's occupied
 *   slots in non-decreasing order left → right ({@link ./TheRisingOrdering};
 *   the `adversary-play` transition below rejects an out-of-order play with a
 *   readable `LegalityResult`, exactly like an occupied slot). A round ends as
 *   soon as **one side fills all five of its slots**: the
 *   opponent takes one final placement-only `grace` turn, then the board
 *   resolves (contested slots face off, unopposed cards auto-win); when a
 *   placement fills **both** sides the board resolves directly with no grace
 *   turn. Face-offs pair the cards in each slot (higher strength wins,
 *   tie = player), the loser's strength becomes the winner's VP, and losing
 *   cards are removed. The clock advances to the latest winning death date;
 *   cards whose death date precedes the clock are swept away. The game ends
 *   when the clock reaches 1916 or a draw deck is exhausted; most VP wins.
 *
 * Transitions are driven by {@link RisingEvent}s through the pure
 * {@link transition} reducer. Invalid transitions are rejected with a
 * structured {@link LegalityResult} and leave the state untouched.
 *
 * @module TheRisingState
 */

import { shuffleArray } from '@card-system';
import { createSeededRng } from '@core-engine/SeededRng';
import {
  ADVERSARIES,
  ROSTER,
  deathYear,
  seedToNumber,
  type AdversaryDeck,
  type Roster,
  type Seed,
} from './TheRisingContent';
import type { LegalityResult } from '@rule-engine';
import { illegalAction, legalAction } from '@rule-engine';
import {
  describeOrderingViolations,
  figureToBoardCard,
  findOrderingViolations,
  type BoardCard,
  type LoopBoard,
} from './TheRisingOrdering';

/**
 * Version tag persisted alongside a serialised state.
 *
 * Bumped from `3` to `4` by the confirmed-core-loop redesign (RISE-0MV75X0CS0059QL1):
 * the game shifts to a shared 5-slot board, free draw (no Memory/conversation/
 * Insight), place-or-draw phases, and end-of-board face-off resolution, and the
 * difficulty preset is dropped (RISE-0MV9MDUKS005BRMH) — the Memory/Insight
 * economy it tuned no longer exists. Legacy v3 payloads are a clean break —
 * there is no migration hook — and fail the structural guard rather than
 * loading silently.
 *
 * The `grace` phase added by the side-full end-of-round trigger
 * (RISE-0MVCG55LR0095AJJ) is an **additive** union extension — no version
 * bump (`4` stays): the structural guard accepts each phase member
 * independently, so existing v4 payloads without `grace` still load
 * unchanged. A v5 clean break is only a fallback if the guard could not
 * express the additive extension.
 *
 * The discard action (RISE-0MVLJDX0J0070QXV) is another **additive** extension
 * — no bump (`4` stays): the `discard` phase joins the union, and the two
 * face-up discard piles (`playerDiscard` / `adversaryDiscard`) are optional
 * payload fields that {@link deserializeRisingState} defaults to empty
 * arrays, so a v4 save written before the discard piles still loads and
 * round-trips unchanged. The structure guard accepts them; the loader
 * normalises their absence.
 */
export const RISING_STATE_VERSION = 4;

/** The phase of a game session. */
export type RisingPhase =
  | 'idle'            /** Session start / between rounds. */
  | 'draw'            /** A card was drawn from the deck into a hand. */
  | 'place'           /** A card was placed on the shared board. */
  | 'discard'         /** A hand card was discarded to its side's face-up discard pile (escape hatch when no legal placement exists, RISE-0MVLJDX0J0070QXV). */
  | 'grace'           /** One side filled all five slots; the opponent takes a single final placement before the round resolves (side-full end-of-round trigger, RISE-0MVCG55LR0095AJJ). */
  | 'board-resolution' /** Board is full; face-offs resolve before the next round. */
  | 'game-over';      /** Clock reached 1916 or a draw deck was exhausted. */

/** All phases. */
export const RISING_PHASES: readonly RisingPhase[] = [
  'idle',
  'draw',
  'place',
  'discard',
  'grace',
  'board-resolution',
  'game-over',
];

/** Type guard for {@link RisingPhase}. */
export function isRisingPhase(value: unknown): value is RisingPhase {
  return typeof value === 'string' && (RISING_PHASES as readonly string[]).includes(value);
}

/** The year the Rising clock starts at. */
export const RISING_START_YEAR = 1169;

/** The year the Rising clock reaches its final chapter (the Easter Rising). */
export const RISING_FINAL_YEAR = 1916;

/** The number of cards dealt into the starting hand at session creation. */
export const STARTING_HAND_SIZE = 3;

/**
 * The number of slots on the **confirmed** shared board
 * (RISE-0MV75X0CS0059QL1): each slot holds at most one card per side, so a full
 * board carries ten cards.
 */
export const BOARD_SLOT_COUNT = 5;

/**
 * The maximum number of cards a side may hold in the confirmed core loop; a
 * side at the cap must **place** a card before it may draw again.
 */
export const HAND_CAP = 5;

/** A spirit card committed to a board slot. */
export interface SpiritPlacement {
  /** The spirit's stable id. */
  readonly spiritId: string;
  /** The spirit's era chapter id. */
  readonly eraId: string;
  /** The spirit's `dateRange.from` (informational). */
  readonly year: number;
}

/** An adversary card committed to a board slot. */
export interface AdversaryPlacement {
  /** The adversary's stable id. */
  readonly adversaryId: string;
  /** The adversary's era chapter id. */
  readonly eraId: string;
}

/**
 * One slot of the shared board: at most one player card and at most one
 * adversary card per slot (a full board carries ten cards).
 */
export interface BoardSlot {
  /** The player's spirit in this slot, or `null` when the side is empty. */
  readonly player: SpiritPlacement | null;
  /** The adversary's card in this slot, or `null` when the side is empty. */
  readonly adversary: AdversaryPlacement | null;
}

/**
 * A resolved board face-off: the two battling cards and their outcome.
 *
 * Written to {@link RisingState.lastFaceOff} whenever a face-off resolves so
 * the scene can animate the winner/loser and the VP pop, and so checkpoints
 * restore the most recent battle exactly.
 */
export interface FaceOffRecord {
  /** The board slot the battle took place at. */
  readonly slotIndex: number;
  /** The player's spirit id. */
  readonly spiritId: string;
  /** The adversary id. */
  readonly adversaryId: string;
  /** The player's base strength (before the placement bonus). */
  readonly spiritStrength: number;
  /** The placement bonus applied to the player's strength (+1/+0). */
  readonly placementBonus: number;
  /** The player's total strength (strength + bonus). */
  readonly playerTotal: number;
  /** The adversary's total strength. */
  readonly adversaryTotal: number;
  /** Whether the player won the battle (a tie is a player win). */
  readonly playerWon: boolean;
  /** Which side's card was removed from the board (`null` on a tie). */
  readonly loserRemoved: 'player' | 'adversary' | null;
  /** The victory points the player gained from the winner's scoring rule. */
  readonly playerVp: number;
  /** The victory points the adversary gained from the winner's scoring rule. */
  readonly adversaryVp: number;
  /** Which play triggered the face-off. */
  readonly direction: 'player-play' | 'adversary-play';
}

/** The complete, serialisable game state. */
export interface RisingState {
  /** Serialisation version. */
  readonly version: number;
  /** The current phase. */
  readonly phase: RisingPhase;
  /** Deterministic seed the session was created with (as an integer). */
  readonly seed: number;
  /** The Rising clock, as a year. */
  readonly clock: number;
  /** Completed rounds so far. */
  readonly turn: number;
  /** Player spirit ids still in the draw deck (front is drawn next). */
  readonly drawDeck: readonly string[];
  /** Player spirit ids currently held in hand (starting hand plus draws). */
  readonly hand: readonly string[];
  /** Player spirit ids discarded from hand to the face-up discard pile (never reshuffled, never counted as deck exhaustion, RISE-0MVLJDX0J0070QXV). */
  readonly playerDiscard: readonly string[];
  /** The shared board: exactly {@link BOARD_SLOT_COUNT} slots. */
  readonly board: readonly BoardSlot[];
  /** Player spirit ids sent to the Clouded recovery area. */
  readonly cloudedSpiritIds: readonly string[];
  /** The spirit placed most recently (for settled-phase feedback), if any. */
  readonly lastPlacedSpiritId: string | null;
  /** The most recently resolved board face-off, if any. */
  readonly lastFaceOff: FaceOffRecord | null;
  /** Adversary ids still to be drawn, in deterministic gameplay order (front is next). */
  readonly adversaryDeck: readonly string[];
  /** Adversary ids currently held in hand. */
  readonly adversaryHand: readonly string[];
  /** Adversary ids discarded from hand to the adversary's face-up discard pile (never reshuffled, never counted as deck exhaustion, RISE-0MVLJDX0J0070QXV). */
  readonly adversaryDiscard: readonly string[];
  /** The adversary that played this round (front of the deck at play time). */
  readonly activeAdversaryId: string | null;
  /** Player victory points accrued from winning face-offs. */
  readonly playerVp: number;
  /** Adversary victory points accrued from won face-offs. */
  readonly adversaryVp: number;
  /** Whether the match has ended (clock reached 1916 or a deck was exhausted). */
  readonly gameOver: boolean;
}

/** Options for {@link createInitialState}. */
export interface CreateInitialStateOptions {
  /** Session seed (integer or string). Defaults to `0`. */
  readonly seed?: Seed;
  /** Override the starting clock year (defaults to {@link RISING_START_YEAR}). */
  readonly clock?: number;
  /** Explicit spirit draw deck order (defaults to the seeded roster shuffle). */
  readonly drawDeck?: readonly string[];
  /** Explicit starting hand (defaults to the first {@link STARTING_HAND_SIZE} of the deck). */
  readonly startingHand?: readonly string[];
  /** The roster to derive defaults from (defaults to {@link ROSTER}). */
  readonly roster?: Roster;
  /** Adversary deck to shuffle into gameplay order (defaults to {@link ADVERSARIES}). */
  readonly adversaries?: AdversaryDeck;
  /** Explicit adversary gameplay order, overriding the seeded shuffle (for tests). */
  readonly adversaryDeck?: readonly string[];
  /** Explicit adversary starting hand (defaults to the first {@link STARTING_HAND_SIZE} of the deck). */
  readonly adversaryHand?: readonly string[];
}

/**
 * Create a fresh, serialisable game state.
 *
 * The returned state is always in the `idle` phase with a **starting hand of
 * three** dealt from a freshly shuffled spirit draw deck, on an empty shared
 * board of {@link BOARD_SLOT_COUNT} slots. An explicit
 * `drawDeck`/`startingHand` override the seeded shuffle for deterministic
 * tests.
 */
export function createInitialState(options: CreateInitialStateOptions = {}): RisingState {
  const roster = options.roster ?? ROSTER;
  const deck =
    options.drawDeck !== undefined ? [...options.drawDeck] : createSpiritDrawDeck(options.seed ?? 0, roster);
  // An explicit draw deck is authoritative: the starting hand is dealt from it
  // only when no explicit hand is supplied and the deck itself was derived
  // from the roster shuffle (so tests can supply a bare deck for drawing).
  const startingHand =
    options.startingHand !== undefined
      ? [...options.startingHand]
      : options.drawDeck !== undefined
        ? []
        : deck.slice(0, STARTING_HAND_SIZE);
  const remainingDeck = deck.slice(startingHand.length);

  const adversaryDeck =
    options.adversaryDeck !== undefined
      ? [...options.adversaryDeck]
      : createAdversaryDeck(options.seed ?? 0, options.adversaries ?? ADVERSARIES);
  const adversaryHand =
    options.adversaryHand !== undefined
      ? [...options.adversaryHand]
      : adversaryDeck.slice(0, STARTING_HAND_SIZE);
  const remainingAdversaryDeck = adversaryDeck.slice(adversaryHand.length);

  return {
    version: RISING_STATE_VERSION,
    phase: 'idle',
    seed: seedToNumber(options.seed ?? 0),
    clock: options.clock ?? RISING_START_YEAR,
    turn: 0,
    drawDeck: remainingDeck,
    hand: [...startingHand],
    playerDiscard: [],
    board: Array.from({ length: BOARD_SLOT_COUNT }, () => ({ player: null, adversary: null })),
    cloudedSpiritIds: [],
    lastPlacedSpiritId: null,
    lastFaceOff: null,
    adversaryDeck: remainingAdversaryDeck,
    adversaryHand,
    adversaryDiscard: [],
    activeAdversaryId: null,
    playerVp: 0,
    adversaryVp: 0,
    gameOver: false,
  };
}

/**
 * Build the deterministic spirit draw deck for a session.
 *
 * The roster's spirit ids are shuffled with the session's seeded RNG, so the
 * same seed always yields the same draw order (and therefore the same starting
 * hand). The roster is never mutated.
 */
export function createSpiritDrawDeck(seed: Seed = 0, roster: Roster = ROSTER): string[] {
  const ids = roster.spirits.map((spirit) => spirit.id);
  shuffleArray(ids, createSeededRng(seedToNumber(seed)));
  return ids;
}

/**
 * Build the deterministic adversary gameplay order for a session.
 *
 * The source deck's ids are copied and shuffled with the session's seeded RNG,
 * so the same seed always yields the same adversary order. The source deck is
 * never mutated.
 */
export function createAdversaryDeck(
  seed: Seed = 0,
  deck: AdversaryDeck = ADVERSARIES,
): string[] {
  const ids = deck.map((adversary) => adversary.id);
  shuffleArray(ids, createSeededRng(seedToNumber(seed)));
  return ids;
}

// ── Pure shared-board helpers (RISE-0MV9MDRH00005PUB) ─────

/**
 * Whether a board slot is within the shared board's bounds.
 *
 * The board has exactly {@link BOARD_SLOT_COUNT} slots (`0`…4).
 */
export function isValidSlotIndex(slotIndex: number): boolean {
  return Number.isInteger(slotIndex) && slotIndex >= 0 && slotIndex < BOARD_SLOT_COUNT;
}

/** The player's placement at a board slot, or `null` when empty. */
export function playerAtSlot(
  board: readonly BoardSlot[],
  slotIndex: number,
): SpiritPlacement | null {
  return isValidSlotIndex(slotIndex) ? (board[slotIndex]?.player ?? null) : null;
}

/** The adversary's placement at a board slot, or `null` when empty. */
export function adversaryAtSlot(
  board: readonly BoardSlot[],
  slotIndex: number,
): AdversaryPlacement | null {
  return isValidSlotIndex(slotIndex) ? (board[slotIndex]?.adversary ?? null) : null;
}

/**
 * Whether a board slot is free **for a player placement**: no player card may
 * already occupy it (two player cards can never share a position). An
 * adversary card in the slot does not block a player placement — adversary
 * cards resolve at board resolution, not placement.
 */
export function isSlotFree(board: readonly BoardSlot[], slotIndex: number): boolean {
  return isValidSlotIndex(slotIndex) && (board[slotIndex]?.player ?? null) === null;
}

/**
 * Whether a board slot is free **for an adversary placement**: no adversary
 * card may already occupy it.
 */
export function isAdversarySlotFree(board: readonly BoardSlot[], slotIndex: number): boolean {
  return isValidSlotIndex(slotIndex) && (board[slotIndex]?.adversary ?? null) === null;
}

/**
 * The adversary-side cards of a board, as the flat {@link LoopBoard} the
 * ordering predicate consumes (RISE-0MVLJDVY600636W9).
 *
 * Death years are resolved through the shipped adversary deck. A card whose id
 * is outside the deck cannot contribute a death year, so it is skipped — the
 * same tolerance the rules layer applies to unknown roster ids.
 */
function adversaryOrderingBoard(board: readonly BoardSlot[]): LoopBoard {
  const cards: BoardCard[] = [];
  board.forEach((slot, slotIndex) => {
    const adversaryId = slot.adversary?.adversaryId;
    if (!adversaryId) return;
    const adversary = ADVERSARIES.find((candidate) => candidate.id === adversaryId);
    if (adversary) cards.push(figureToBoardCard(adversary, 'adversary', slotIndex));
  });
  return { cards };
}

/**
 * The readable rejection reason when an adversary placement would break the
 * adversary's own left → right chronology, or `null` when it is ordered-legal.
 *
 * Used by the `adversary-play` transition so a direct (AI, harness or UI) play
 * can never commit an out-of-order card; the candidate's death year comes from
 * the shipped deck (an unknown id is treated as unconstrained).
 */
function adversaryOrderingRejection(
  board: readonly BoardSlot[],
  slotIndex: number,
  adversaryId: string,
): string | null {
  const adversary = ADVERSARIES.find((candidate) => candidate.id === adversaryId);
  if (!adversary) {
    return null;
  }
  const violations = findOrderingViolations(
    adversaryOrderingBoard(board),
    'adversary',
    slotIndex,
    deathYear(adversary),
  );
  if (violations.length === 0) {
    return null;
  }
  return describeOrderingViolations(
    violations,
    adversary.name,
    deathYear(adversary),
    slotIndex,
  );
}

// ── Confirmed core loop: free draw (RISE-0MV75X0CS0059QL1) ──

/**
 * The result of drawing a card from a side's deck in the confirmed loop.
 *
 * Both arrays are fresh: the inputs are never mutated. `drawn` is the id of
 * the card moved into hand, or `null` when the draw was rejected.
 */
export interface FreeDrawResult {
  /** The next hand (the input hand plus the drawn card, or unchanged). */
  readonly hand: readonly string[];
  /** The next deck (the input deck without its front card, or unchanged). */
  readonly deck: readonly string[];
  /** The id of the drawn card, or `null` when the draw was rejected. */
  readonly drawn: string | null;
  /** Whether the draw was legal. */
  readonly result: LegalityResult;
}

/**
 * Whether a side may draw in the confirmed core loop.
 *
 * Drawing is **free** — it spends no Memory, conversation or Insight — and is
 * legal only while the deck holds a card and the hand is below the
 * {@link HAND_CAP}-card cap (a side at the cap must place before drawing).
 */
export function canDraw(hand: readonly string[], deck: readonly string[]): LegalityResult {
  if (deck.length === 0) {
    return illegalAction('The draw deck is empty.');
  }
  if (hand.length >= HAND_CAP) {
    return illegalAction(`Hand is at its cap of ${HAND_CAP}; place a card before drawing.`);
  }
  return legalAction();
}

/**
 * Draw the front card of `deck` into `hand` for free.
 *
 * Pure: returns the next hand and deck (both fresh arrays) plus the drawn card
 * id. An illegal draw (empty deck or a hand at {@link HAND_CAP}) returns the
 * inputs untouched with a structured {@link LegalityResult}.
 */
export function drawCard(hand: readonly string[], deck: readonly string[]): FreeDrawResult {
  const result = canDraw(hand, deck);
  if (!result.legal) {
    return { hand, deck, drawn: null, result };
  }
  const [drawn, ...rest] = deck;
  return { hand: [...hand, drawn], deck: rest, drawn, result };
}

// ── State machine ───────────────────────────────────────────

/** Events that drive the phase state machine. */
export type RisingEvent =
  | { readonly type: 'draw' }
  | { readonly type: 'place-spirit'; readonly slotIndex: number; readonly placement: SpiritPlacement }
  | { readonly type: 'discard-spirit'; readonly spiritId: string }
  | { readonly type: 'adversary-play'; readonly slotIndex: number; readonly placement: AdversaryPlacement }
  | { readonly type: 'adversary-discard'; readonly adversaryId: string }
  | { readonly type: 'end-turn' }
  | { readonly type: 'resolve-board' }
  | { readonly type: 'end-game' };

/** The outcome of applying a {@link RisingEvent}. */
export interface TransitionResult {
  /** The next state (unchanged when the event is rejected). */
  readonly state: RisingState;
  /** Whether the event was accepted. */
  readonly result: LegalityResult;
}

function reject(state: RisingState, reason: string): TransitionResult {
  return { state, result: illegalAction(reason) };
}

function accept(state: RisingState): TransitionResult {
  return { state, result: legalAction() };
}

/**
 * Whether every slot of the shared board holds **both** a player and an
 * adversary card — the moment face-offs resolve.
 */
export function isBoardFull(board: readonly BoardSlot[]): boolean {
  return (
    board.length === BOARD_SLOT_COUNT &&
    board.every((slot) => slot.player !== null && slot.adversary !== null)
  );
}

/**
 * Whether **one side** holds a card in all five shared-board slots.
 *
 * The pure per-side fullness predicate behind the side-full end-of-round
 * trigger (RISE-0MVCG55LR0095AJJ, AC1): when a placement fills the
 * placement side's last slot while the other side still has a free slot, the
 * round stops normal draw-or-play and enters the placement-only `grace`
 * phase. A side is full independently of the other side's occupancy.
 */
export function isSideFull(board: readonly BoardSlot[], side: 'player' | 'adversary'): boolean {
  return board.every((slot) => (side === 'player' ? slot.player : slot.adversary) !== null);
}

/**
 * Apply a game event to the state machine.
 *
 * Pure: never mutates `state`; returns the next state and a structured
 * {@link LegalityResult}. A rejected event returns the original state with an
 * illegal result and a human-readable reason.
 *
 * Turn flow: `idle` → `draw` (card into hand) or `place` (card onto the board,
 * player or adversary). A side takes one action per turn; `end-turn` settles
 * the phase back to `idle`. A side may also **discard** one hand card at any
 * time (`idle`, `place` or the `grace` turn) via `discard-spirit` /
 * `adversary-discard` (RISE-0MVLJDX0J0070QXV): the turn becomes
 * draw-or-play-or-discard, the card moves to that side's face-up discard pile
 * (never reshuffled, never counted as deck exhaustion) and the phase becomes
 * `discard` until `end-turn` settles it — or `board-resolution` when the
 * discard was the single grace-turn action. When the last slot fills, the
 * state enters `board-resolution`; `resolve-board` settles the round back to
 * `idle`. `end-game` transitions to the terminal `game-over` phase.
 *
 * Side-full end-of-round trigger (RISE-0MVCG55LR0095AJJ): when a placement
 * fills all five slots of one side while the other side still has a free
 * slot, the state enters the placement-only `grace` phase — the opponent
 * takes one final placement, then the round resolves. A placement that fills
 * both sides keeps the existing `board-resolution` path with no grace turn;
 * when the opponent has nothing to place (empty hand) the round resolves
 * immediately with no grace action.
 */
export function transition(state: RisingState, event: RisingEvent): TransitionResult {
  switch (event.type) {
    case 'draw': {
      if (state.phase === 'game-over') {
        return reject(state, 'The game is over.');
      }
      if (state.phase === 'grace') {
        return reject(state, 'The grace turn is placement-only: drawing is not allowed during it.');
      }
      if (state.phase !== 'idle' && state.phase !== 'place') {
        return reject(state, `Cannot draw while in phase "${state.phase}".`);
      }
      const [nextSpiritId, ...remaining] = state.drawDeck;
      if (nextSpiritId === undefined) {
        return reject(state, 'The draw deck is empty.');
      }
      if (state.hand.includes(nextSpiritId)) {
        return reject(state, `Spirit "${nextSpiritId}" has already been drawn.`);
      }
      const legality = canDraw(state.hand, state.drawDeck);
      if (!legality.legal) {
        return reject(state, legality.reason ?? 'Cannot draw.');
      }
      return accept({
        ...state,
        phase: 'draw',
        hand: [...state.hand, nextSpiritId],
        drawDeck: remaining,
      });
    }

    case 'place-spirit': {
      if (state.phase === 'game-over') {
        return reject(state, 'The game is over.');
      }
      if (state.phase !== 'idle' && state.phase !== 'place' && state.phase !== 'grace') {
        return reject(state, `Cannot place while in phase "${state.phase}".`);
      }
      if (!isValidSlotIndex(event.slotIndex)) {
        return reject(state, `Slot ${event.slotIndex} is not a valid board slot.`);
      }
      const { placement } = event;
      if (!state.hand.includes(placement.spiritId)) {
        return reject(state, `Spirit "${placement.spiritId}" is not in hand.`);
      }
      if (state.board.some((slot) => slot.player?.spiritId === placement.spiritId)) {
        return reject(state, `Spirit "${placement.spiritId}" is already on the board.`);
      }
      if (!isSlotFree(state.board, event.slotIndex)) {
        return reject(state, `Board slot ${event.slotIndex} already holds a player card.`);
      }
      const board = state.board.map((slot, index) =>
        index === event.slotIndex ? { ...slot, player: placement } : slot,
      );
      const playerSideFull = isSideFull(board, 'player');
      const adversarySideFull = isSideFull(board, 'adversary');
      let phase: RisingPhase;
      if (state.phase === 'grace') {
        // The grace turn's single final placement always ends the round.
        phase = 'board-resolution';
      } else if (playerSideFull && adversarySideFull) {
        // A placement that fills both sides runs the existing end-of-board
        // resolution directly — no grace turn.
        phase = 'board-resolution';
      } else if (playerSideFull) {
        // The player filled its own side first: the adversary takes one
        // final placement — unless it has nothing to place, in which case
        // the round resolves immediately with no grace action.
        phase = state.adversaryHand.length === 0 ? 'board-resolution' : 'grace';
      } else {
        phase = 'place';
      }
      const next: RisingState = {
        ...state,
        phase,
        board,
        hand: state.hand.filter((id) => id !== placement.spiritId),
        lastPlacedSpiritId: placement.spiritId,
      };
      return accept(next);
    }

    case 'discard-spirit': {
      if (state.phase === 'game-over') {
        return reject(state, 'The game is over.');
      }
      if (state.phase !== 'idle' && state.phase !== 'place' && state.phase !== 'grace') {
        return reject(state, `Cannot discard while in phase "${state.phase}".`);
      }
      if (!state.hand.includes(event.spiritId)) {
        return reject(state, `Spirit "${event.spiritId}" is not in hand.`);
      }
      return accept({
        ...state,
        // The grace turn's single final action always ends the round.
        phase: state.phase === 'grace' ? 'board-resolution' : 'discard',
        hand: state.hand.filter((id) => id !== event.spiritId),
        playerDiscard: [...state.playerDiscard, event.spiritId],
      });
    }

    case 'adversary-discard': {
      if (state.phase === 'game-over') {
        return reject(state, 'The game is over.');
      }
      if (state.phase !== 'idle' && state.phase !== 'place' && state.phase !== 'grace') {
        return reject(state, `Cannot discard while in phase "${state.phase}".`);
      }
      if (!state.adversaryHand.includes(event.adversaryId)) {
        return reject(state, `Adversary "${event.adversaryId}" is not in hand.`);
      }
      return accept({
        ...state,
        // The grace turn's single final action always ends the round.
        phase: state.phase === 'grace' ? 'board-resolution' : 'discard',
        adversaryHand: state.adversaryHand.filter((id) => id !== event.adversaryId),
        adversaryDiscard: [...state.adversaryDiscard, event.adversaryId],
      });
    }

    case 'adversary-play': {
      if (state.phase === 'game-over') {
        return reject(state, 'The game is over.');
      }
      if (state.phase === 'board-resolution') {
        return reject(state, `Cannot place while in phase "${state.phase}".`);
      }
      if (state.phase !== 'idle' && state.phase !== 'draw' && state.phase !== 'place' && state.phase !== 'grace') {
        return reject(state, `Cannot play an adversary while in phase "${state.phase}".`);
      }
      if (!isValidSlotIndex(event.slotIndex)) {
        return reject(state, `Slot ${event.slotIndex} is not a valid board slot.`);
      }
      const { placement } = event;
      if (!state.adversaryHand.includes(placement.adversaryId)) {
        return reject(state, `Adversary "${placement.adversaryId}" is not in hand.`);
      }
      if (state.board.some((slot) => slot.adversary?.adversaryId === placement.adversaryId)) {
        return reject(state, `Adversary "${placement.adversaryId}" is already on the board.`);
      }
      if (!isAdversarySlotFree(state.board, event.slotIndex)) {
        return reject(state, `Board slot ${event.slotIndex} already holds an adversary card.`);
      }
      // Ordered placement (RISE-0MVLJDVY600636W9, AC1): the adversary obeys
      // the same per-side non-decreasing death-year rule as the player. The
      // predicate is the shared one from {@link ./TheRisingOrdering}, so the
      // pure transition, canPlaceFromHand and the AI policy cannot drift.
      const orderingRejection = adversaryOrderingRejection(state.board, event.slotIndex, placement.adversaryId);
      if (orderingRejection !== null) {
        return reject(state, orderingRejection);
      }
      const board = state.board.map((slot, index) =>
        index === event.slotIndex ? { ...slot, adversary: placement } : slot,
      );
      const playerSideFull = isSideFull(board, 'player');
      const adversarySideFull = isSideFull(board, 'adversary');
      let phase: RisingPhase;
      if (state.phase === 'grace') {
        // The grace turn's single final placement always ends the round.
        phase = 'board-resolution';
      } else if (playerSideFull && adversarySideFull) {
        // A placement that fills both sides runs the existing end-of-board
        // resolution directly — no grace turn.
        phase = 'board-resolution';
      } else if (adversarySideFull) {
        // The adversary filled its own side first: the player takes one
        // final placement — unless it has nothing to place, in which case
        // the round resolves immediately with no grace action.
        phase = state.hand.length === 0 ? 'board-resolution' : 'grace';
      } else {
        phase = 'place';
      }
      const next: RisingState = {
        ...state,
        phase,
        board,
        adversaryHand: state.adversaryHand.filter((id) => id !== placement.adversaryId),
        activeAdversaryId: placement.adversaryId,
        turn: state.turn + 1,
      };
      return accept(next);
    }

    case 'end-turn': {
      if (state.phase !== 'draw' && state.phase !== 'place' && state.phase !== 'discard') {
        return reject(state, `Cannot end a turn while in phase "${state.phase}".`);
      }
      return accept({ ...state, phase: 'idle', turn: state.turn + 1 });
    }

    case 'resolve-board': {
      if (state.phase !== 'board-resolution') {
        return reject(state, `Cannot resolve the board while in phase "${state.phase}".`);
      }
      return accept({ ...state, phase: 'idle', turn: state.turn + 1 });
    }

    case 'end-game': {
      if (state.phase === 'game-over') {
        return reject(state, 'The game is already over.');
      }
      if (state.phase !== 'board-resolution') {
        // The confirmed loop ends the match after a board resolves (clock
        // reaches 1916 or a deck runs out — F7 wires that evaluation in).
        return reject(state, `The game can only end when the board resolves (phase "${state.phase}").`);
      }
      return accept({ ...state, phase: 'game-over', gameOver: true });
    }

    default:
      return reject(state, 'Unknown event.');
  }
}

// ── Serialisation ───────────────────────────────────────────

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

function isSpiritPlacement(value: unknown): value is SpiritPlacement {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const placement = value as Record<string, unknown>;
  return (
    typeof placement.spiritId === 'string' &&
    typeof placement.eraId === 'string' &&
    typeof placement.year === 'number' &&
    !('slotIndex' in placement)
  );
}

function isAdversaryPlacement(value: unknown): value is AdversaryPlacement {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const placement = value as Record<string, unknown>;
  return (
    typeof placement.adversaryId === 'string' &&
    typeof placement.eraId === 'string' &&
    !('slotIndex' in placement)
  );
}

function isBoardSlot(value: unknown): value is BoardSlot {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const slot = value as Record<string, unknown>;
  return (
    (slot.player === null || isSpiritPlacement(slot.player)) &&
    (slot.adversary === null || isAdversaryPlacement(slot.adversary))
  );
}

function isFaceOffRecord(value: unknown): value is FaceOffRecord {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.slotIndex === 'number' &&
    typeof record.spiritId === 'string' &&
    typeof record.adversaryId === 'string' &&
    typeof record.spiritStrength === 'number' &&
    typeof record.placementBonus === 'number' &&
    typeof record.playerTotal === 'number' &&
    typeof record.adversaryTotal === 'number' &&
    typeof record.playerWon === 'boolean' &&
    (record.loserRemoved === null ||
      record.loserRemoved === 'player' ||
      record.loserRemoved === 'adversary') &&
    typeof record.playerVp === 'number' &&
    typeof record.adversaryVp === 'number' &&
    (record.direction === 'player-play' || record.direction === 'adversary-play')
  );
}

/**
 * A deserialised payload's shape: every {@link RisingState} field, except that
 * the two additive discard piles may be absent (a v4 save written before the
 * discard action, RISE-0MVLJDX0J0070QXV).
 */
type RisingStatePayload = Omit<RisingState, 'playerDiscard' | 'adversaryDiscard'> &
  Partial<Pick<RisingState, 'playerDiscard' | 'adversaryDiscard'>>;

/**
 * Structural guard for a {@link RisingStatePayload}.
 *
 * The two discard piles are additive v4 fields: they must be string arrays
 * when present, and may be absent in a payload written before the discard
 * action landed. {@link isRisingState} additionally requires them.
 */
function isRisingStatePayload(value: unknown): value is RisingStatePayload {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const state = value as Record<string, unknown>;
  if (
    'spiritRow' in state ||
    'adversaryRow' in state ||
    'timeline' in state ||
    'adversaryTimeline' in state ||
    'placedSpiritIds' in state ||
    'targetSpiritIds' in state ||
    'memory' in state ||
    'maxMemory' in state ||
    'insight' in state ||
    'insightTarget' in state ||
    'difficulty' in state ||
    'activeSpiritId' in state ||
    'activeTestimonyIndex' in state
  ) {
    return false;
  }
  return (
    state.version === RISING_STATE_VERSION &&
    isRisingPhase(state.phase) &&
    typeof state.seed === 'number' &&
    typeof state.clock === 'number' &&
    typeof state.turn === 'number' &&
    isStringArray(state.drawDeck) &&
    isStringArray(state.hand) &&
    (state.playerDiscard === undefined || isStringArray(state.playerDiscard)) &&
    Array.isArray(state.board) &&
    state.board.length === BOARD_SLOT_COUNT &&
    state.board.every(isBoardSlot) &&
    isStringArray(state.cloudedSpiritIds) &&
    (state.lastPlacedSpiritId === null || typeof state.lastPlacedSpiritId === 'string') &&
    (state.lastFaceOff === null || isFaceOffRecord(state.lastFaceOff)) &&
    isStringArray(state.adversaryDeck) &&
    isStringArray(state.adversaryHand) &&
    (state.adversaryDiscard === undefined || isStringArray(state.adversaryDiscard)) &&
    (state.activeAdversaryId === null || typeof state.activeAdversaryId === 'string') &&
    typeof state.playerVp === 'number' &&
    typeof state.adversaryVp === 'number' &&
    typeof state.gameOver === 'boolean'
  );
}

/**
 * Structural type guard for a deserialised {@link RisingState}.
 *
 * The retired v3 fields are a structural break: any payload carrying the v2
 * Spirit Row market, the v3 per-side timelines, the removed Memory/Insight/
 * conversation fields, or the dropped difficulty preset (RISE-0MV9MDUKS005BRMH)
 * must not load silently (AC2/AC4).
 *
 * Both discard piles are required here: an additive v4 payload written before
 * the discard action omits them and is normalised by
 * {@link deserializeRisingState} instead of satisfying this guard.
 */
export function isRisingState(value: unknown): value is RisingState {
  return (
    isRisingStatePayload(value) &&
    value.playerDiscard !== undefined &&
    value.adversaryDiscard !== undefined
  );
}

/** Serialise a state to a JSON string. */
export function serializeRisingState(state: RisingState): string {
  return JSON.stringify(state);
}

/**
 * Parse a serialised state.
 *
 * A v4 payload written before the discard piles were introduced (the additive
 * extension above) omits them; it loads with empty-array defaults and then
 * round-trips unchanged. Any other structural mismatch is rejected.
 *
 * @throws {Error} When the payload is not valid JSON or fails the structural
 *   {@link isRisingState} shape guard.
 */
export function deserializeRisingState(serialized: string): RisingState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    throw new Error('Invalid Rising state: not valid JSON.');
  }
  if (!isRisingStatePayload(parsed)) {
    throw new Error('Invalid Rising state: structure does not match RisingState.');
  }
  return {
    ...parsed,
    playerDiscard: [...(parsed.playerDiscard ?? [])],
    adversaryDiscard: [...(parsed.adversaryDiscard ?? [])],
  };
}
