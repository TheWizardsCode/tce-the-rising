/**
 * 1916: The Rising — ordered placement, placement bonuses, face-offs and
 * win/loss.
 *
 * The rules layer is pure and renderer-free. It composes the pure board
 * helpers from {@link ./TheRisingState} with the content roster to answer:
 *
 * 1. **Legality** — may a spirit be played from hand to a shared-board slot?
 *    Placement follows the **contested-vs-empty split**
 *    (RISE-0MVPAAGM3008OJAB), decided in **one** helper
 *    ({@link evaluatePlacementGate}):
 *    - a slot the **other side already holds** is a **face-off**, legal only
 *      when the two figures could have been alive at the same time — their
 *      adult windows `[birth + 18, min(birth + 70, death)]` intersecting,
 *      boundary years inclusive, via {@link mayContestFigures}
 *      (RISE-0MVLFQGU7002K8KY). A legal contest may leave the **combined**
 *      board out of date order: that non-monotonic row is an accepted
 *      trade-off of the operator's rule, recorded in
 *      {@link ./TheRisingOrdering};
 *    - an **empty** slot is an ordered placement on the **shared timeline**
 *      (RISE-0MVLFNI8I004PK1B, RISE-0MVNZXRMZ001EZTC): the candidate's death
 *      year keeps the **combined** board — player *and* adversary cards — in
 *      **non-decreasing order left → right** (gaps and equal death years are
 *      legal; a card in the candidate slot itself never constrains).
 *    The gate is symmetric — the player's `canPlaceFromHand`, the state
 *    machine's `adversary-play` transition, the adversary policy, the
 *    progressive end-condition and the headless harness all route through it —
 *    and it is the **only** place the branch lives, so the AI's win-first rule
 *    is never part of legality. The per-side timelines and the
 *    Memory/Insight/conversation economy are retired by the confirmed core
 *    loop (RISE-0MV75X0CS0059QL1, AC2); the gate applies to new placements
 *    only — existing boards are never re-sorted.
 *    When the gate leaves no legal slot the **discard** action is the escape
 *    hatch (RISE-0MVLJDX0J0070QXV): it consumes the turn and the side draws
 *    again on its next turn.
 * 2. **Face-offs** — battles are resolved at the **end of a round** via
 *    {@link resolveBoardFaceOffs} (a fully full board) or, when one side
 *    filled all five slots first, the fill-triggered
 *    {@link resolveFillTriggeredBoard} (contested slots face off, unopposed
 *    cards auto-win their own strength); this module keeps the pure
 *    single-slot {@link resolveFaceOff} for legacy callers. A contested pair
 *    that could not have coexisted (a legacy save or hand-built board
 *    predating the coexistence gate) resolves **void** — no battle, no
 *    victory points and no removal — as the defensive legacy guard.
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
  type Adversary,
  type AdversaryDeck,
  type Roster,
  type Spirit,
} from './TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  HAND_CAP,
  RISING_FINAL_YEAR,
  isAdversarySlotFree,
  isSideFull as isStateSideFull,
  isSlotFree,
  isValidSlotIndex,
  stackMembers,
  stackDepth,
  topOfStack,
  transition,
  type AdversaryPlacement,
  type BoardSlot,
  type FaceOffDirection,
  type RisingState,
  type SpiritPlacement,
} from './TheRisingState';
import { evaluateConfirmedMatchOutcome, type ConfirmedMatchOutcome } from './TheRisingClock';
import {
  getProgressionMechanic,
  type ProgressionMechanic,
} from './TheRisingProgression';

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

// ── Play enumeration (RISE-0MVSRU8FA008O1W4) ───────────────
//
// A play is a non-empty subset of the hand laid into **one** slot
// (RISE-0MVOHRK1Z008MEN2, card stacking). The enumeration lives in its own
// pure module ({@link ./TheRisingPlays}) and is re-exported here so the
// placement gate, the adversary policy and the selection UI can reach the one
// source of truth through the same rules-layer surface they already use.

export {
  MAX_PLAY_CANDIDATES,
  MAX_PLAYS_PER_SLOT,
  enumerateHandPlays,
  type HandPlay,
} from './TheRisingPlays';

// ── Ordered-placement legality (RISE-0MVLFNI8I004PK1B) ─────

/**
 * Whether a **play** may be laid from hand into board `slotIndex`.
 *
 * A play is the turn's single action (RISE-0MVSRU9I8005A4PU): a one-card
 * placement, or a set of two or more hand cards laid **together into the same
 * slot** (an existing own stack, an empty slot, or a contested one). Passing a
 * bare {@link Spirit}/id is the same thing as a one-element play, so existing
 * single-card callers need no branch.
 *
 * Placement on the confirmed shared board (RISE-0MVLFNI8I004PK1B;
 * shared-timeline scope RISE-0MVNZXRMZ001EZTC; contested-vs-empty split
 * RISE-0MVPAAGM3008OJAB) requires: a place-legal phase (`idle`, `place` or the
 * placement-only `grace` phase — one action per turn, mirroring the v4 state
 * machine), a valid board slot, every card in hand, none already on the board,
 * no duplicate card in the play, and the whole play passing the single
 * placement gate ({@link evaluatePlacementGate}) **once, atomically**:
 *
 * - **Eligibility** — every card of the play must share an adult year with
 *   every card already in the target stack, with every other card of the play,
 *   and — when the slot is contested — with the opposing card. The overlap is
 *   the one shared helper (`adultWindowsOverlap`), reached through
 *   {@link mayContestFigures} / {@link evaluatePlacementGate}, so the rules
 *   layer carries no inline window comparison and no second "adult age".
 * - **Ordering** — a contested slot is a **face-off** gated by coexistence
 *   alone, regardless of the death years of cards in other slots; an
 *   **uncontested** slot (empty, or holding only the same side's stack) keeps
 *   the **combined** timeline — player and adversary cards together — in
 *   **non-decreasing representative-death-year order left → right**
 *   ({@link canPlaceInOrder}, fed the combined board from
 *   {@link stateBoardToLoopBoard}). The representative year is
 *   `max(deathYear)` over the existing members and every card of the play, and
 *   the check runs once per play on the final stack shape, so a batch cannot
 *   sneak an out-of-order card past the rule.
 *
 * If **any** card fails any gate the whole play is illegal and nothing is
 * placed; the rejection names the offending card (an existing stack member, a
 * card in the play, or the opposing card) whose window did not overlap or which
 * broke the order.
 *
 * The gate never re-sorts or retroactively rejects an existing card: it gates
 * new placements only. An uncontested slot stays legal for either side; the
 * AI's win rule is **not** applied to the player.
 *
 * @param state       The state the play would be made in.
 * @param cards       The play: one card (a bare spirit/id) or several laid into
 *                    the same slot.
 * @param slotIndex   The single slot every card of the play lands in.
 * @param roster      The roster the ids resolve against (defaults to {@link ROSTER}).
 */
export function canPlaceFromHand(
  state: RisingState,
  cards: readonly (Spirit | string)[] | Spirit | string,
  slotIndex: number,
  roster: Roster = ROSTER,
): LegalityResult {
  if (state.phase !== 'idle' && state.phase !== 'place' && state.phase !== 'grace') {
    return illegalAction(`Cannot place a spirit while in phase "${state.phase}".`);
  }
  const play = Array.isArray(cards) ? cards : [cards];
  if (play.length === 0) {
    return illegalAction('A play must contain at least one card.');
  }
  const figures: Spirit[] = [];
  for (const entry of play) {
    const spirit =
      typeof entry === 'string'
        ? roster.spirits.find((candidate) => candidate.id === entry)
        : entry;
    if (!spirit) {
      return illegalAction(`Unknown spirit "${String(entry)}".`);
    }
    if (!state.hand.includes(spirit.id)) {
      return illegalAction(`${spirit.name} is not in hand.`);
    }
    if (
      state.board.some((_slot, index) =>
        stackMembers(state.board, index, 'player').some(
          (member) => member.spiritId === spirit.id,
        ),
      )
    ) {
      return illegalAction(`${spirit.name} is already on the board.`);
    }
    if (figures.some((figure) => figure.id === spirit.id)) {
      return illegalAction(`${spirit.name} appears more than once in the play.`);
    }
    figures.push(spirit);
  }
  if (!isValidSlotIndex(slotIndex)) {
    return illegalAction(`Slot ${slotIndex} is not a valid board slot.`);
  }
  const opposing = topOfStack(state.board, slotIndex, 'adversary');
  // The side's own stack already in the slot: stacking lets a play extend it,
  // so every card of the play must coexist with every member. Unresolvable
  // members (legacy fixtures) are skipped — the gate treats an unknown figure
  // as contestable rather than inventing a lifespan.
  const ownMembers = stackMembers(state.board, slotIndex, 'player')
    .map((member) => roster.spirits.find((candidate) => candidate.id === member.spiritId))
    .filter((member): member is Spirit => member !== undefined);
  // The single placement gate (RISE-0MVPAAGM3008OJAB): the slot's occupancy
  // decides which rule binds. A slot the adversary already holds is a
  // **face-off** gated by coexistence alone; an **uncontested** slot keeps the
  // combined non-decreasing death-year rule. Existing cards are never
  // re-sorted — the constraint gates new placements only. The play is passed as
  // one atomic action (RISE-0MVSRU9I8005A4PU).
  return evaluatePlacementGate({
    board: stateBoardToLoopBoard(state, roster),
    slotIndex,
    candidate: figures[0],
    contested: opposing !== null,
    opposing: opposing
      ? ADVERSARIES.find((figure) => figure.id === opposing.adversaryId) ?? null
      : null,
    playmates: figures.slice(1),
    ownMembers,
  });
}

/**
 * Whether a board slot holds **no player card** (adversary cards do not
 * block).
 *
 * Raw occupancy, not legality: since stacking (RISE-0MVSRU9I8005A4PU) an
 * own-occupied slot is a **legal** target for a play that extends the stack,
 * so this predicate is no longer part of the placement gate. It answers "is
 * the player's side of this slot empty?" for callers that need that fact on its
 * own (the stacking slices' presentation and occupancy reporting).
 */
export function isSlotFreeForPlayer(
  board: readonly BoardSlot[],
  slotIndex: number,
): boolean {
  return isValidSlotIndex(slotIndex) && stackDepth(board, slotIndex, 'player') === 0;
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
 * Validate and commit a play of one hand card to a slot.
 *
 * Ordered placement (RISE-0MVLFNI8I004PK1B; shared-timeline scope
 * RISE-0MVNZXRMZ001EZTC; stacking RISE-0MVSRUDCV0061WH0): the play must keep
 * the **combined** timeline — player and adversary cards together — in
 * non-decreasing representative-death-year order left → right (via
 * {@link canPlaceFromHand}) and may extend the player's own stack in the
 * target slot; an illegal play is rejected and the state is returned
 * untouched. The single-card event it emits is normalised to a one-element
 * play by the state machine, so this wrapper shares the one apply path with a
 * multi-card play. The placement awards Insight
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
    // A resolved side's **whole stack** leaves the board — a losing stack is
    // never left half-removed (RISE-0MVSRU8Y3001CZGD).
    if (resolution.loserRemoved === 'adversary') {
      return { ...slot, adversary: [] };
    }
    if (resolution.loserRemoved === 'player') {
      return { ...slot, player: [] };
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
// five slots** (per-side **stacks** of any depth since the card-stacking epic,
// RISE-0MVOHRK1Z008MEN2), **place-or-draw turns**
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

/**
 * Re-export the shared board vocabulary and the chronological ordering
 * predicate from {@link ./TheRisingOrdering}.
 *
 * The predicate lives in its own module so the pure state machine
 * (`adversary-play`) and the adversary policy can share exactly the same
 * implementation as `canPlaceFromHand` without an import cycle
 * (RISE-0MVLJDVY600636W9).
 */
import {
  boardCardAt,
  boardCardsAt,
  boardCardsCoexist,
  boardSideAt,
  canPlaceInOrder,
  evaluatePlacementGate,
  figureToBoardCard,
  mayContestFigures,
  type BoardCard,
  type BoardSide,
  type LoopBoard,
} from './TheRisingOrdering';

export {
  boardCardAt,
  boardCardsAt,
  boardCardsCoexist,
  boardSideAt,
  canPlaceInOrder,
  describeCoexistenceRejection,
  describeOrderingViolations,
  describePlayCoexistenceRejection,
  evaluatePlacementGate,
  figureToBoardCard,
  findOrderingViolations,
  findPlayCoexistenceConflict,
  mayContestFigures,
  type BoardCard,
  type BoardSide,
  type GateFigure,
  type LoopBoard,
  type OrderingViolation,
  type PlacementGateInput,
  type PlayCoexistenceConflict,
} from './TheRisingOrdering';

/**
 * Convert a {@link RisingState}'s per-slot board into the confirmed loop's
 * flat {@link LoopBoard} shape, looking figures up in the canonical rosters.
 *
 * Each stack member becomes **one** {@link BoardCard} carrying its
 * `stackIndex` (bottom to top), so a multi-member stack round-trips through
 * {@link loopBoardToStateBoard} without losing order
 * (RISE-0MVSRU8Y3001CZGD). Unknown ids are skipped: a card outside the roster
 * cannot contribute a strength or death date, so it is left out of face-off
 * resolution. Pure — the input state is never mutated.
 */
export function stateBoardToLoopBoard(
  state: RisingState,
  roster: Roster = ROSTER,
  adversaryDeck: AdversaryDeck = ADVERSARIES,
): LoopBoard {
  const cards: BoardCard[] = [];
  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    const boardSlot = state.board[slot];
    if (!boardSlot) continue;
    stackMembers(state.board, slot, 'player').forEach((member, stackIndex) => {
      const spirit = roster.spirits.find(
        (candidate) => candidate.id === member.spiritId,
      );
      if (spirit) cards.push(figureToBoardCard(spirit, 'player', slot, stackIndex));
    });
    stackMembers(state.board, slot, 'adversary').forEach((member, stackIndex) => {
      const adversary = adversaryDeck.find(
        (candidate) => candidate.id === member.adversaryId,
      );
      if (adversary) cards.push(figureToBoardCard(adversary, 'adversary', slot, stackIndex));
    });
  }
  return { cards };
}

/**
 * Rebuild per-slot occupancy — per-side **stacks** — from a resolved/swept
 * {@link LoopBoard}.
 *
 * Borrows the current board's length; every slot starts with empty stacks on
 * both sides, then the surviving cards repopulate them, reordered by their
 * `stackIndex` so a multi-member stack keeps its bottom-to-top order
 * (swept/losing stacks never come back). Immutable: each slot is replaced,
 * never mutated.
 */
export function loopBoardToStateBoard(
  board: LoopBoard,
  current: readonly BoardSlot[],
): readonly BoardSlot[] {
  const slots: BoardSlot[] = current.map(() => ({ player: [], adversary: [] }));
  const playerMembers = new Map<number, Array<{ stackIndex: number; placement: SpiritPlacement }>>();
  const adversaryMembers = new Map<
    number,
    Array<{ stackIndex: number; placement: AdversaryPlacement }>
  >();
  for (const card of board.cards) {
    if (card.side === 'player') {
      const spirit = ROSTER.spirits.find((candidate) => candidate.id === card.cardId);
      if (!spirit) continue;
      const members = playerMembers.get(card.slotIndex) ?? [];
      members.push({
        stackIndex: card.stackIndex,
        placement: {
          spiritId: spirit.id,
          eraId: spirit.eraId,
          year: spirit.dateRange.from,
        },
      });
      playerMembers.set(card.slotIndex, members);
    } else {
      const adversary = ADVERSARIES.find((candidate) => candidate.id === card.cardId);
      if (!adversary) continue;
      const members = adversaryMembers.get(card.slotIndex) ?? [];
      members.push({
        stackIndex: card.stackIndex,
        placement: { adversaryId: adversary.id, eraId: adversary.eraId },
      });
      adversaryMembers.set(card.slotIndex, members);
    }
  }
  for (const [slotIndex, members] of playerMembers) {
    slots[slotIndex] = {
      ...slots[slotIndex],
      player: members
        .sort((left, right) => left.stackIndex - right.stackIndex)
        .map((member) => member.placement),
    };
  }
  for (const [slotIndex, members] of adversaryMembers) {
    slots[slotIndex] = {
      ...slots[slotIndex],
      adversary: members
        .sort((left, right) => left.stackIndex - right.stackIndex)
        .map((member) => member.placement),
    };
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

// ── Stack arithmetic (RISE-0MVSRUDWZ001OST1) ────────────────
//
// A side's slot holds a **stack** of same-side cards (the card-stacking epic,
// RISE-0MVOHRK1Z008MEN2). Every resolution path reads the stack through the
// three helpers below, so the renderer, transcript and tests never re-derive a
// total:
//
// - {@link faceOffStackMembers} — the stack's members, bottom to top;
// - {@link stackedBaseStrength} — `Σ member base strengths`;
// - {@link stacksCannotCoexist} — the widened void guard.

/**
 * One member of a side's stack as a resolution record exposes it.
 *
 * Carrying the id, base strength, death year and stack position lets a
 * consumer (renderer, transcript, test) describe a stacked side without
 * re-reading the board.
 */
export interface FaceOffStackMember {
  /** The member's spirit or adversary id. */
  readonly cardId: string;
  /** The member's **base** strength (`1`–`3`). */
  readonly strength: number;
  /** The member's death year. */
  readonly deathYear: number;
  /** The member's position within its stack (`0` = bottom, ascending). */
  readonly stackIndex: number;
}

/**
 * The members of a side's stack at a slot, bottom to top, as
 * {@link FaceOffStackMember} records; `[]` when the side is empty.
 */
function faceOffStackMembers(
  board: LoopBoard,
  side: BoardSide,
  slotIndex: number,
): readonly FaceOffStackMember[] {
  return boardCardsAt(board, side, slotIndex).map((card) => ({
    cardId: card.cardId,
    strength: card.strength,
    deathYear: card.deathYear,
    stackIndex: card.stackIndex,
  }));
}

/** `Σ member base strengths` — the stack's base strength at a face-off. */
function stackedBaseStrength(members: readonly FaceOffStackMember[]): number {
  return members.reduce((total, member) => total + member.strength, 0);
}

/**
 * Whether two facing stacks must resolve **void**: at least one member of one
 * stack could never have been alive alongside some member of the other
 * ({@link boardCardsCoexist} across every cross-stack pair).
 *
 * Widening the single-card guard to stacks is the stack-aware form of
 * RISE-0MVLFQGU7002K8KY: a stack fights as one body, so one impossible pair
 * makes the whole contest impossible. Legacy synthetic cards without a birth
 * year stay contestable, exactly as {@link boardCardsCoexist} decides.
 */
function stacksCannotCoexist(
  playerStack: readonly BoardCard[],
  adversaryStack: readonly BoardCard[],
): boolean {
  return playerStack.some((playerCard) =>
    adversaryStack.some((adversaryCard) => !boardCardsCoexist(playerCard, adversaryCard)),
  );
}

// ── Supporting actors (RISE-0MVPWOYCN002TC0M) ────────────────

/**
 * One eligible **supporting card** for a slot's champion.
 *
 * Support reads the helper's **base** strength only: no chronological bonus or
 * other modifier is folded in, so `ceil(sum / 2)` is stable regardless of
 * where else bonuses apply.
 */
export interface SupportHelper {
  /**
   * The helper stack's representative spirit or adversary id (its member with
   * the latest death year — {@link boardCardAt}).
   */
  readonly cardId: string;
  /** The board slot the helper occupies (immediately left or right of the champion). */
  readonly slotIndex: number;
  /**
   * The helper stack's **summed base strength** (`Σ member strengths`). A
   * one-member stack reports its own strength, so the single-card read-out is
   * unchanged (`1`–`3`); a deeper stack reports its sum.
   */
  readonly strength: number;
}

/**
 * The support a slot's champion receives from its adjacent allies.
 *
 * The record is the single authoritative description of a side's support, so
 * the resolver, the adversary policy, the renderer and the transcript can all
 * read the same ids, strengths and bonus (parent AC1/AC5).
 */
export interface SupportBonus {
  /** Every eligible helper, in left → right slot order (at most two). */
  readonly helpers: readonly SupportHelper[];
  /** The helper card ids, in the same order as {@link helpers}. */
  readonly helperIds: readonly string[];
  /** The sum of the helpers' base strengths. */
  readonly totalStrength: number;
  /** `ceil(totalStrength / 2)`: two strength-1 helpers give +1, not +2 (A4). */
  readonly bonus: number;
}

/**
 * The **support bonus** for a champion at `(side, slotIndex)`: `ceil(sum of the
 * eligible helpers' base strengths / 2)`.
 *
 * **Eligibility (parent AC2).** A helper is an **immediately adjacent**
 * (`slotIndex ± 1`) card on the **same side** whose 18–70 adult window overlaps
 * its own champion's window (assumption A1 — overlap with the opponent's
 * champion is not required). The shared window predicate {@link boardCardsCoexist}
 * is reused verbatim, so support and the coexistence rule can never drift.
 * Empty neighbours and opponent-side neighbours never contribute, so at most
 * two helpers can support a middle slot and one an end slot.
 *
 * **Stacks (RISE-0MVSRUDWZ001OST1).** Under stacking a neighbour is an adjacent
 * **stack**: it contributes **once**, with its **summed base strength**, and its
 * eligibility is decided from its representative card (its latest-dying member,
 * {@link boardCardAt}). A one-member neighbour therefore contributes exactly what
 * it did before stacks existed, so the shipped single-card balance is unchanged.
 *
 * **Additive (A2).** The value is reported on its own and stacks with
 * {@link evaluateChronologicalBonus}; it never replaces that +1.
 *
 * Pure and deterministic (no time, random or renderer input): the same board
 * always yields the same support for both sides.
 */
export function evaluateSupportBonus(
  board: LoopBoard,
  side: BoardSide,
  slotIndex: number,
): SupportBonus {
  const champion = boardCardAt(board, side, slotIndex);
  if (!champion) {
    // No champion, no support — even when both neighbours are occupied.
    return { helpers: [], helperIds: [], totalStrength: 0, bonus: 0 };
  }
  const helpers: SupportHelper[] = [];
  for (const neighbourIndex of [slotIndex - 1, slotIndex + 1]) {
    if (neighbourIndex < 0 || neighbourIndex >= BOARD_SLOT_COUNT) {
      continue; // end slots have a single existing neighbour
    }
    // `boardCardAt` is side-scoped: an opponent stack in the slot is invisible.
    const neighbour = boardCardAt(board, side, neighbourIndex);
    if (!neighbour) {
      continue;
    }
    if (!boardCardsCoexist(neighbour, champion)) {
      continue; // adult windows disjoint: the two could never have met
    }
    // A neighbouring **stack** is one helper contributing its summed base
    // strength (a one-member stack contributes exactly its own strength).
    helpers.push({
      cardId: neighbour.cardId,
      slotIndex: neighbourIndex,
      strength: stackedBaseStrength(faceOffStackMembers(board, side, neighbourIndex)),
    });
  }
  const totalStrength = helpers.reduce((sum, helper) => sum + helper.strength, 0);
  return {
    helpers,
    helperIds: helpers.map((helper) => helper.cardId),
    totalStrength,
    // Round the **sum**, not each helper (A4).
    bonus: Math.ceil(totalStrength / 2),
  };
}

// ── Ordered placement (RISE-0MVLFNI8I004PK1B) ────────────────────
// The predicate itself lives in {@link ./TheRisingOrdering} and is
// re-exported above; `canPlaceFromHand` is its rules-layer entry point.

/**
 * A single resolved slot battle: totals, the winner and the VP delta.
 *
 * `winner` is the side whose **stack** survives the slot; `loserCardId` names
 * the losing stack's representative member (its latest-dying card). A **tie is
 * a player win** with **no VP delta** (there is no loser strength to score —
 * F6 AC2 records the same rule).
 *
 * **Stacks (RISE-0MVSRUDWZ001OST1).** Each side exposes its **stack
 * membership** ({@link playerMembers} / {@link adversaryMembers}) and its
 * **summed base strength** ({@link playerBaseStrength} /
 * {@link adversaryBaseStrength}) as well as the resulting totals, so the
 * renderer, transcript and tests read one authoritative source instead of
 * re-summing the board. A `+1` chronological bonus is still awarded **once per
 * stack**, and support is still read **once per adjacent stack**.
 *
 * Each side's {@link SupportBonus} is the authoritative per-slot support
 * read-out (parent AC5): helper card ids, each helper stack's summed base
 * strength and the resulting `ceil(sum / 2)` bonus — so the renderer, the
 * transcript, the adversary policy and tests all read the same ids, strengths
 * and bonus.
 *
 * The totals are `summed base strength + chronological bonus (0/+1) + support
 * bonus` (parent AC1/AC3); support is additive and never replaces the +1 bonus.
 */
export interface SlotFaceOff {
  readonly slotIndex: number;
  /** The player stack's representative member id (its latest-dying card). */
  readonly playerId: string;
  /** The adversary stack's representative member id (its latest-dying card). */
  readonly adversaryId: string;
  /**
   * The player's **summed base strength** (`Σ member strengths`). Retained
   * under its historical name so existing consumers keep reading the base
   * strength of the side; equal to {@link playerBaseStrength}.
   */
  readonly playerStrength: number;
  /** The adversary's **summed base strength**; equal to {@link adversaryBaseStrength}. */
  readonly adversaryStrength: number;
  /** The player's stack, bottom to top — its membership read-out. */
  readonly playerMembers: readonly FaceOffStackMember[];
  /** The adversary's stack, bottom to top — its membership read-out. */
  readonly adversaryMembers: readonly FaceOffStackMember[];
  /** The player stack's summed base strength (`Σ playerMembers[].strength`). */
  readonly playerBaseStrength: number;
  /** The adversary stack's summed base strength (`Σ adversaryMembers[].strength`). */
  readonly adversaryBaseStrength: number;
  /** The player's chronological bonus (+1 / 0), evaluated once per stack. */
  readonly playerBonus: 0 | 1;
  /** The adversary's chronological bonus (+1 / 0), evaluated once per stack. */
  readonly adversaryBonus: 0 | 1;
  /** The player's support: eligible helpers, their base strengths and the bonus. */
  readonly playerSupport: SupportBonus;
  /** The adversary's support: eligible helpers, their base strengths and the bonus. */
  readonly adversarySupport: SupportBonus;
  readonly playerTotal: number;
  readonly adversaryTotal: number;
  readonly tie: boolean;
  readonly winner: BoardSide;
  readonly loser: BoardSide;
  /** The losing **stack**'s representative member id. */
  readonly loserCardId: string;
  /** The winner's side gains the losing stack's **summed base strength** in VP (0 on a tie). */
  readonly playerVp: number;
  /** The losing stack's **summed base strength** in VP for the adversary (0 on a tie). */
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
  /** The ids of every card of the losing stacks (removed after the resolution). */
  readonly removedCardIds: readonly string[];
  /** The player's total VP delta from all slots. */
  readonly playerVpGained: number;
  /** The adversary's total VP delta from all slots. */
  readonly adversaryVpGained: number;
  /**
   * The slots left **void** because the two cards could never have been alive
   * at the same time (`BoardCard.birthYear` adult windows disjoint).
   *
   * A void slot has no battle, awards no victory points to either side and
   * removes neither card — a defensive net for a legacy save or hand-built
   * board that predates the symmetric coexistence rule
   * (RISE-0MVLFQGU7002K8KY). The slots still feed neither the winners nor the
   * death-date clock's winning death years.
   */
  readonly voidedSlots: readonly number[];
  /** The board after removal of the losing cards. */
  readonly swept: LoopBoard;
}

/**
 * Resolve every slot of a **full** shared board (AC3).
 *
 * Per slot: total strength = the side's **summed base strength** +
 * {@link evaluateChronologicalBonus} (once per stack)
 * + {@link evaluateSupportBonus} (the supporting-actors bonus, parent AC1);
 * the **higher total wins**, a **tie is a player win**; the winner's side
 * **scores the losing stack's summed base strength** in VP (support never
 * scores VP, parent AC4), and the **entire losing stack is removed** from the
 * board (`swept`) while the winning stack is untouched. Produces an
 * inspectable per-slot record carrying each side's stack membership, summed
 * base strength and {@link SupportBonus}.
 *
 * The fill-triggered path ({@link resolveFillTriggeredBoard}) composes this
 * function for contested slots, and the immediate path
 * ({@link resolveImmediateSlot}) reuses it — so the stack arithmetic is
 * identical in every resolution path (parent A3).
 *
 * **Void slots (RISE-0MVLFQGU7002K8KY, widened by RISE-0MVSRUDWZ001OST1).** A
 * contested slot is left unresolved when **any** member of one stack could not
 * have been alive at the same time as **any** member of the other: no battle,
 * no victory points either side, neither stack removed (recorded in
 * {@link BoardFaceOffResolution.voidedSlots}). This is a defensive net for a
 * legacy save or hand-built board — the placement gates make such a pair
 * unplayable in normal play.
 *
 * Pure and deterministic; throws no assumptions about the caller's phase.
 */
export function resolveBoardFaceOffs(board: LoopBoard): BoardFaceOffResolution {
  const faceOffs: SlotFaceOff[] = [];
  const winners: BoardSide[] = [];
  const winningDeathYears: number[] = [];
  const removedCardKeys = new Set<string>();
  const removedCardIds: string[] = [];
  const voidedSlots: number[] = [];
  let playerVpGained = 0;
  let adversaryVpGained = 0;

  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    // Read the **stacks**: a side's slot holds one or more members.
    const playerStack = boardCardsAt(board, 'player', slot);
    const adversaryStack = boardCardsAt(board, 'adversary', slot);
    if (playerStack.length === 0 || adversaryStack.length === 0) {
      // Not a full board: leave this slot unresolved and move on (the caller
      // gates on isBoardFull in practice; this keeps the loop total).
      continue;
    }
    if (stacksCannotCoexist(playerStack, adversaryStack)) {
      // An impossible contest: void the slot — no battle, no VP, no removal.
      voidedSlots.push(slot);
      continue;
    }
    // The representative members carry the ids the record exposes and the
    // death year the clock reads (latest member death year).
    const player = boardCardAt(board, 'player', slot);
    const adversary = boardCardAt(board, 'adversary', slot);
    if (!player || !adversary) {
      continue;
    }
    const playerMembers = faceOffStackMembers(board, 'player', slot);
    const adversaryMembers = faceOffStackMembers(board, 'adversary', slot);
    const playerBaseStrength = stackedBaseStrength(playerMembers);
    const adversaryBaseStrength = stackedBaseStrength(adversaryMembers);
    // One bonus and one support read-out **per stack**, never per member.
    const playerBonus = evaluateChronologicalBonus(board, 'player', slot);
    const adversaryBonus = evaluateChronologicalBonus(board, 'adversary', slot);
    const playerSupport = evaluateSupportBonus(board, 'player', slot);
    const adversarySupport = evaluateSupportBonus(board, 'adversary', slot);
    const playerTotal = playerBaseStrength + playerBonus + playerSupport.bonus;
    const adversaryTotal = adversaryBaseStrength + adversaryBonus + adversarySupport.bonus;
    const tie = playerTotal === adversaryTotal;
    const playerWon = playerTotal >= adversaryTotal; // a tie is a player win
    const winner: BoardSide = playerWon ? 'player' : 'adversary';
    const loser: BoardSide = playerWon ? 'adversary' : 'player';
    // The **whole** losing stack leaves; the winner's stack is untouched.
    const losingMembers = playerWon ? adversaryMembers : playerMembers;
    const playerVp = playerWon && !tie ? adversaryBaseStrength * FACE_OFF_VP_PER_STRENGTH : 0;
    const adversaryVp = !playerWon ? playerBaseStrength * FACE_OFF_VP_PER_STRENGTH : 0;

    faceOffs.push({
      slotIndex: slot,
      playerId: player.cardId,
      adversaryId: adversary.cardId,
      playerStrength: playerBaseStrength,
      adversaryStrength: adversaryBaseStrength,
      playerMembers,
      adversaryMembers,
      playerBaseStrength,
      adversaryBaseStrength,
      playerBonus,
      adversaryBonus,
      playerSupport,
      adversarySupport,
      playerTotal,
      adversaryTotal,
      tie,
      winner,
      loser,
      loserCardId: playerWon ? adversary.cardId : player.cardId,
      playerVp,
      adversaryVp,
    });
    winners.push(winner);
    winningDeathYears.push(playerWon ? player.deathYear : adversary.deathYear);
    for (const member of losingMembers) {
      removedCardIds.push(member.cardId);
      // Keyed by side and slot as well as id: a card id that names both a
      // spirit and an adversary (a hand-built board) must never sweep the
      // other side's copy elsewhere on the board.
      removedCardKeys.add(`${loser}:${slot}:${member.cardId}:${member.stackIndex}`);
    }
    playerVpGained += playerVp;
    adversaryVpGained += adversaryVp;
  }

  return {
    faceOffs,
    winners,
    winningDeathYears,
    removedCardIds,
    playerVpGained,
    adversaryVpGained,
    voidedSlots,
    swept: {
      cards: board.cards.filter(
        (card) =>
          !removedCardKeys.has(
            `${card.side}:${card.slotIndex}:${card.cardId}:${card.stackIndex}`,
          ),
      ),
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
 * A slot is either **contested** (both sides hold a stack — resolved exactly
 * as the end-of-board pipeline today), **unopposed** (a stack on only one side
 * — an automatic win for that side), or **empty** (`winner: null`).
 *
 * Each side's **stack membership** and **summed base strength** ride on the
 * record (RISE-0MVSRUDWZ001OST1) so the renderer, transcript and tests read one
 * authoritative source. A side with no stack reports `[]` members and `0` base
 * strength.
 */
export interface FillTriggeredSlotOutcome {
  /** The board slot. */
  readonly slotIndex: number;
  /** Whether both sides occupied the slot (a real battle). */
  readonly contested: boolean;
  /**
   * Whether the slot is **void**: both sides hold a stack, but some member of
   * one stack could never have been alive at the same time as some member of
   * the other, so the slot is not fought (`winner`, `loser` and both totals are
   * `null`, and no VP is awarded).
   */
  readonly void: boolean;
  /** The winning side, or `null` when the slot is empty on both sides or void. */
  readonly winner: BoardSide | null;
  /** The losing side, or `null` when the slot was unopposed, empty or void. */
  readonly loser: BoardSide | null;
  /** The losing **stack**'s representative member id, or `null` when nothing
   * was removed. */
  readonly loserCardId: string | null;
  /** The player's stack, bottom to top (`[]` when the player is empty here). */
  readonly playerMembers: readonly FaceOffStackMember[];
  /** The adversary's stack, bottom to top (`[]` when the adversary is empty here). */
  readonly adversaryMembers: readonly FaceOffStackMember[];
  /** The player stack's summed base strength (`0` when the player is empty). */
  readonly playerBaseStrength: number;
  /** The adversary stack's summed base strength (`0` when the adversary is empty). */
  readonly adversaryBaseStrength: number;
  /** The player's total strength (summed base + chronological +1 + support) in
   * a contested battle, or `null` when the slot was unopposed or void. */
  readonly playerTotal: number | null;
  /** The adversary's total strength in a contested battle, or `null` when the
   * slot was unopposed or void. */
  readonly adversaryTotal: number | null;
  /** Whether the contested battle was a tie (a tie is a player win). Always
   * `false` for unopposed slots. */
  readonly tie: boolean;
  /** Victory points the player gains from this slot (the losing stack's summed
   * base strength on a contested win, the player stack's summed base strength
   * on a player auto-win). */
  readonly playerVp: number;
  /** Victory points the adversary gains from this slot. */
  readonly adversaryVp: number;
  /** The winning stack's representative death year (drives the death-date
   * clock), or `null` when the slot is empty or void. */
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
  /**
   * The slots left void because the two cards could never have been alive at
   * the same time — no battle, no VP, no removal (see
   * {@link resolveBoardFaceOffs}).
   */
  readonly voidedSlots: readonly number[];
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
 * - **Contested** (both sides hold a stack): resolved exactly as today via the
 *   existing end-of-board pipeline — summed base strength + the +1
 *   chronological bonus + support, the higher total wins, a tie is a player
 *   win, the **whole losing stack** is removed, and the winner's side scores the
 *   losing stack's summed base strength in VP ({@link resolveBoardFaceOffs}). A
 *   slot where any member of one stack could not have coexisted with any member
 *   of the other is **void** instead (no battle, no VP, no removal).
 * - **Unopposed** (a stack on only one side): an automatic win for that side —
 *   it scores the stack's **summed base strength** in VP at
 *   {@link FACE_OFF_VP_PER_STRENGTH}, the stack **stays in play**, and its
 *   representative death year counts as a winning year so the death-date clock
 *   can advance to it.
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
  const voidedSlots = new Set(contested.voidedSlots);
  let playerVpGained = contested.playerVpGained;
  let adversaryVpGained = contested.adversaryVpGained;

  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    const player = boardCardAt(board, 'player', slot);
    const adversary = boardCardAt(board, 'adversary', slot);
    // Each side's stack membership and summed base strength, whether or not
    // the slot ends up contested, so the record always describes the board.
    const playerMembers = faceOffStackMembers(board, 'player', slot);
    const adversaryMembers = faceOffStackMembers(board, 'adversary', slot);
    const playerBaseStrength = stackedBaseStrength(playerMembers);
    const adversaryBaseStrength = stackedBaseStrength(adversaryMembers);
    const faceOff = faceOffsBySlot.get(slot);
    if (faceOff) {
      // Contested — the existing face-off pipeline resolved this slot.
      const winningDeathYear =
        faceOff.winner === 'player' ? player?.deathYear : adversary?.deathYear;
      slots.push({
        slotIndex: slot,
        contested: true,
        void: false,
        winner: faceOff.winner,
        loser: faceOff.loser,
        loserCardId: faceOff.loserCardId,
        playerMembers,
        adversaryMembers,
        playerBaseStrength,
        adversaryBaseStrength,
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
    if (player && adversary) {
      // Contested but void (some member pair could not have coexisted): no
      // battle, no VP either side, neither stack removed.
      voidedSlots.add(slot);
      slots.push({
        slotIndex: slot,
        contested: true,
        void: true,
        winner: null,
        loser: null,
        loserCardId: null,
        playerMembers,
        adversaryMembers,
        playerBaseStrength,
        adversaryBaseStrength,
        playerTotal: null,
        adversaryTotal: null,
        tie: false,
        playerVp: 0,
        adversaryVp: 0,
        winningDeathYear: null,
      });
      continue;
    }
    if (player) {
      // Player unopposed: an automatic win for the player scoring the stack's
      // summed base strength. The stack stays in play.
      const vp = playerBaseStrength * FACE_OFF_VP_PER_STRENGTH;
      playerVpGained += vp;
      winningDeathYears.push(player.deathYear);
      slots.push({
        slotIndex: slot,
        contested: false,
        void: false,
        winner: 'player',
        loser: null,
        loserCardId: null,
        playerMembers,
        adversaryMembers,
        playerBaseStrength,
        adversaryBaseStrength,
        playerTotal: null,
        adversaryTotal: null,
        tie: false,
        playerVp: vp,
        adversaryVp: 0,
        winningDeathYear: player.deathYear,
      });
    } else if (adversary) {
      // Adversary unopposed: an automatic win for the adversary scoring the
      // stack's summed base strength. The stack stays in play.
      const vp = adversaryBaseStrength * FACE_OFF_VP_PER_STRENGTH;
      adversaryVpGained += vp;
      winningDeathYears.push(adversary.deathYear);
      slots.push({
        slotIndex: slot,
        contested: false,
        void: false,
        winner: 'adversary',
        loser: null,
        loserCardId: null,
        playerMembers,
        adversaryMembers,
        playerBaseStrength,
        adversaryBaseStrength,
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
        void: false,
        winner: null,
        loser: null,
        loserCardId: null,
        playerMembers,
        adversaryMembers,
        playerBaseStrength,
        adversaryBaseStrength,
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
    voidedSlots: [...voidedSlots].sort((a, b) => a - b),
    swept: contested.swept,
  };
}

// ── Immediate face-off + slot-0 conveyor shift (progressiveFaceOff) ──
//
// Parent RISE-0MVLFZZDM006YXPI AC2/AC3. Under the **`progressiveFaceOff`**
// progression mechanic a contested slot resolves the **moment** both sides
// occupy it — there is no end-of-board resolution and no grace turn. This
// additive section is the pure, renderer-free resolver the turn controller
// drives; the incumbent `latestDeath` helpers above (`resolveFaceOff`,
// `resolveBoardFaceOffs`, `resolveFillTriggeredBoard`) are untouched, so their
// behaviour and tests are unchanged.
//
// Two rules compose here:
//
// 1. **Immediate face-off** — the just-completed placement's contested slot
//    resolves with the existing arithmetic (summed base strength + the
//    {@link evaluateChronologicalBonus} +1, higher total wins, a tie is a
//    player win, the losing **stack** leaves whole, the winner scores the
//    losing stack's summed base strength in VP).
// 2. **Slot-0 conveyor shift** — when the resolving slot is **slot 0** the
//    winner additionally scores its **own** stack's summed base strength (VP
//    for both sides, intake Q6 A), **both** slot-0 stacks are removed (intake
//    Q7 A), and the remaining cards shift one slot towards the present (slot
//    *n* → *n*−1, slot 4 empties). If the shift re-contests slot 0 the
//    resolution cascades in the same call (intake Q9 A) until slot 0 is
//    uncontested or empty.

/** A just-completed placement that triggers immediate resolution. */
export interface ImmediatePlacement {
  /** The side that made the placement. */
  readonly side: BoardSide;
  /** The slot the card was placed into. */
  readonly slotIndex: number;
}

/**
 * One resolved card's disposal destination (`instantFaceOff`).
 *
 * A resolved slot always loses its losing card; under `instantFaceOff` the
 * winning card also leaves the board. Each destination names the card's owner
 * (`side`) so the fold can place it without re-deriving anything, and the zone
 * it moves to: `deck` appends to the **bottom** of the owner's draw deck,
 * `discard` pushes to the owner's face-up discard pile. Structurally satisfies
 * the state layer's `SlotDisposal`.
 */
export interface CardDisposal {
  /** The card id leaving the board. */
  readonly cardId: string;
  /** The side that owns the card (its owner's zone receives it). */
  readonly side: BoardSide;
  /** `deck` appends to the bottom of the owner's draw deck; `discard` pushes
   * to the owner's face-up discard pile. */
  readonly destination: 'deck' | 'discard';
}

/**
 * One resolved step of an immediate resolution.
 *
 * Carries the face-off arithmetic (winner, totals, tie) plus the VP awarded,
 * the cards removed and whether the timeline shifted — the ordered per-step
 * record the turn controller animates and the transcript logs.
 *
 * **Stacks (RISE-0MVSRUDWZ001OST1).** A step resolves a **stack** per side, so
 * it exposes each side's stack membership and summed base strength alongside
 * the totals. A losing stack leaves the board **whole** (`removedCardIds` names
 * every member), a slot-0 shift removes **both** slot-0 stacks whole, and under
 * `instantFaceOff` every member of both stacks is disposed of per card.
 */
export interface ImmediateFaceOffStep {
  /** The slot that resolved this step. */
  readonly slotIndex: number;
  /** The player stack's representative member id (its latest-dying card). */
  readonly playerId: string;
  /** The adversary stack's representative member id (its latest-dying card). */
  readonly adversaryId: string;
  /** The player's **summed base strength** (before any bonus). */
  readonly playerStrength: number;
  /** The adversary's **summed base strength** (before any bonus). */
  readonly adversaryStrength: number;
  /** The player's stack, bottom to top — its membership read-out. */
  readonly playerMembers: readonly FaceOffStackMember[];
  /** The adversary's stack, bottom to top — its membership read-out. */
  readonly adversaryMembers: readonly FaceOffStackMember[];
  /** The player stack's summed base strength (`Σ playerMembers[].strength`). */
  readonly playerBaseStrength: number;
  /** The adversary stack's summed base strength (`Σ adversaryMembers[].strength`). */
  readonly adversaryBaseStrength: number;
  /** The player's chronological bonus (+1 / 0), evaluated once per stack. */
  readonly playerBonus: 0 | 1;
  /** The adversary's chronological bonus (+1 / 0), evaluated once per stack. */
  readonly adversaryBonus: 0 | 1;
  /** The player's support: eligible helpers, their base strengths and the bonus (parent AC5). */
  readonly playerSupport: SupportBonus;
  /** The adversary's support: eligible helpers, their base strengths and the bonus (parent AC5). */
  readonly adversarySupport: SupportBonus;
  /** The player's total strength (summed base + bonuses). */
  readonly playerTotal: number;
  /** The adversary's total strength (summed base + bonuses). */
  readonly adversaryTotal: number;
  /** Whether the battle was a tie (a tie is a player win). */
  readonly tie: boolean;
  /** The winning side. */
  readonly winner: BoardSide;
  /** The losing side. */
  readonly loser: BoardSide;
  /** The losing **stack**'s representative member id. */
  readonly loserCardId: string;
  /** Victory points the player gains this step (includes both-card VP at slot 0). */
  readonly playerVp: number;
  /** Victory points the adversary gains this step (includes both-card VP at slot 0). */
  readonly adversaryVp: number;
  /** Whether the slot-0 both-card scoring rule applied (the winner scored its
   * own stack's summed base strength as well). */
  readonly bothCardVp: boolean;
  /** Victory points the winner gained for **its own** stack on a slot-0
   * both-card resolution (`0` on every non-slot-0 step). Exposed so the
   * transcript and the renderer can present the both-card award without
   * re-deriving the scoring rule. */
  readonly ownStrengthVp: number;
  /** Every card id removed from the board this step (every member of both
   * slot-0 stacks on a slot-0 resolution, every member of the losing stack
   * otherwise). */
  readonly removedCardIds: readonly string[];
  /** The per-card disposal destinations this step records: each member of the
   * losing stack to its owner's face-up discard pile and, under
   * `instantFaceOff`, each member of the winning stack to the bottom of its
   * owner's draw deck. Empty under the shipped mechanics. */
  readonly disposals: readonly CardDisposal[];
  /** Whether the timeline shifted one slot left after this step. */
  readonly shifted: boolean;
}

/**
 * The outcome of resolving the immediate contests a placement formed.
 *
 * `board` is the resolved board (the input board itself when nothing
 * resolved), `playerVpGained` / `adversaryVpGained` are the per-side VP deltas
 * to add to the totals, and `steps` is the ordered list of per-step records —
 * one per resolved face-off, in resolution order.
 */
export interface ImmediateFaceOffResolution {
  /** The board after every step's removals and shifts. */
  readonly board: LoopBoard;
  /** The player's total VP delta from all steps. */
  readonly playerVpGained: number;
  /** The adversary's total VP delta from all steps. */
  readonly adversaryVpGained: number;
  /** The ordered per-step records (face-off, VP, removed cards, shift). */
  readonly steps: readonly ImmediateFaceOffStep[];
  /** How many slot-0 cascade steps ran (0 when the placement formed no
   * slot-0 contest). */
  readonly cascadeSteps: number;
  /** Whether slot 0 ended the call uncontested or empty — i.e. the cascade
   * terminated naturally within its {@link BOARD_SLOT_COUNT} bound. */
  readonly cascadeTerminated: boolean;
}

/** Whether both sides hold a card in `slotIndex`. */
function isContestedSlot(board: LoopBoard, slotIndex: number): boolean {
  return (
    boardCardAt(board, 'player', slotIndex) !== undefined
    && boardCardAt(board, 'adversary', slotIndex) !== undefined
  );
}

/**
 * Resolve one contested slot and produce the step record plus the next board.
 *
 * Reuses {@link resolveBoardFaceOffs} for the arithmetic — the same summed
 * totals, tie rule, winner, loser and loser-stack summed-base VP as the
 * end-of-board pipeline — so the immediate path cannot drift from the
 * `latestDeath` path. A losing **stack** leaves whole (every member). A slot-0
 * resolution (`shiftTimeline`) adds the both-card own-strength VP, removes
 * **both** slot-0 stacks and shifts the remaining timeline one slot left. Under
 * a disposing mechanic (`disposeWinner`, `instantFaceOff`) both stacks also
 * leave a **non-slot-0** resolution, each member with a recorded destination:
 * the winning stack's members to the bottom of their owner's draw deck, the
 * losing stack's members to their owner's discard pile (Appendix Q6 = A).
 */
function resolveImmediateSlot(
  board: LoopBoard,
  slotIndex: number,
  shiftTimeline: boolean,
  disposeWinner: boolean,
): { step: ImmediateFaceOffStep; next: LoopBoard } | null {
  const faceOff = resolveBoardFaceOffs(board).faceOffs.find(
    (candidate) => candidate.slotIndex === slotIndex,
  );
  if (!faceOff) {
    return null;
  }

  const winnerMembers =
    faceOff.winner === 'player' ? faceOff.playerMembers : faceOff.adversaryMembers;
  const loserMembers =
    faceOff.winner === 'player' ? faceOff.adversaryMembers : faceOff.playerMembers;

  // Disposal policy: every member of the losing stack leaves to its owner's
  // discard pile; under `instantFaceOff` every member of the winning stack
  // leaves too, appended to the bottom of its owner's draw deck (so it can be
  // drawn and replayed later). The shipped mechanics record no destinations and
  // keep the winning stack on the board.
  const disposals: CardDisposal[] = disposeWinner
    ? [
        ...winnerMembers.map((member) => ({
          cardId: member.cardId,
          side: faceOff.winner,
          destination: 'deck' as const,
        })),
        ...loserMembers.map((member) => ({
          cardId: member.cardId,
          side: faceOff.loser,
          destination: 'discard' as const,
        })),
      ]
    : [];
  // A slot-0 shift removes both stacks; a disposing non-zero resolution
  // removes both stacks too, so the resolved non-zero slot is left empty (no
  // shift). Otherwise only the losing stack leaves.
  const removeBoth = shiftTimeline || disposeWinner;
  const removedMembers = removeBoth
    ? [...faceOff.playerMembers, ...faceOff.adversaryMembers]
    : loserMembers;
  const removedCardIds = removedMembers.map((member) => member.cardId);
  const removedIds = new Set(removedCardIds);

  // Slot 0 scores the winner its **own** stack's summed base strength (base
  // strengths, not the bonus-inflated total) in addition to the losing stack's
  // summed base strength.
  const winnerBaseStrength =
    faceOff.winner === 'player' ? faceOff.playerBaseStrength : faceOff.adversaryBaseStrength;
  const ownStrengthVp = shiftTimeline
    ? winnerBaseStrength * FACE_OFF_VP_PER_STRENGTH
    : 0;
  const playerVp = faceOff.playerVp + (faceOff.winner === 'player' ? ownStrengthVp : 0);
  const adversaryVp =
    faceOff.adversaryVp + (faceOff.winner === 'adversary' ? ownStrengthVp : 0);

  const survivors = board.cards.filter((card) => {
    // Side-scoped removal (RISE-0MVNABLJG000FLRQ): a `spiritId` only clears
    // player-side cards, an `adversaryId` only adversary-side cards. Filtering
    // on the raw id alone would be a latent hazard — a card id that names both
    // a spirit and an adversary could wipe the other side's card elsewhere — so
    // the removal stays side-scoped even though `validateAdversaries` now
    // rejects a cross-deck id collision (RISE-0MVMX6BP8003JFMG).
    const stackIsRemoved = removeBoth
      ? true
      : card.side === faceOff.loser;
    if (!stackIsRemoved || card.slotIndex !== slotIndex) {
      return true;
    }
    return !removedIds.has(card.cardId);
  });
  const next: LoopBoard = {
    cards: shiftTimeline
      ? survivors.map((card) => ({ ...card, slotIndex: card.slotIndex - 1 }))
      : survivors,
  };

  return {
    step: {
      slotIndex,
      playerId: faceOff.playerId,
      adversaryId: faceOff.adversaryId,
      playerStrength: faceOff.playerBaseStrength,
      adversaryStrength: faceOff.adversaryBaseStrength,
      playerMembers: faceOff.playerMembers,
      adversaryMembers: faceOff.adversaryMembers,
      playerBaseStrength: faceOff.playerBaseStrength,
      adversaryBaseStrength: faceOff.adversaryBaseStrength,
      playerBonus: faceOff.playerBonus,
      adversaryBonus: faceOff.adversaryBonus,
      playerSupport: faceOff.playerSupport,
      adversarySupport: faceOff.adversarySupport,
      playerTotal: faceOff.playerTotal,
      adversaryTotal: faceOff.adversaryTotal,
      tie: faceOff.tie,
      winner: faceOff.winner,
      loser: faceOff.loser,
      loserCardId: faceOff.loserCardId,
      playerVp,
      adversaryVp,
      bothCardVp: shiftTimeline,
      ownStrengthVp: shiftTimeline ? ownStrengthVp : 0,
      removedCardIds,
      disposals,
      shifted: shiftTimeline,
    },
    next,
  };
}

/** Options for {@link resolveImmediateFaceOffs}. */
export interface ResolveImmediateFaceOffsOptions {
  /**
   * The progression mechanic whose **disposal policy** applies.
   *
   * Defaults to the build-resolved mechanic ({@link getProgressionMechanic}), so
   * a caller (the turn controller, the headless harness) need not thread it
   * through by hand. Only `instantFaceOff` disposes of the winning card to the
   * bottom of its deck; the shipped mechanics leave it on the board. The
   * arithmetic is identical under either mechanic.
   */
  readonly mechanic?: ProgressionMechanic;
}

/**
 * Resolve the immediate contests a just-completed placement formed
 * (`progressiveFaceOff`, AC2/AC3/AC4).
 *
 * The `board` is the board **after** the placement was committed; `placement`
 * names the side and slot it landed in. The function is pure and total:
 *
 * - A placement that forms no contest (the slot is not occupied by both sides)
 *   resolves nothing and returns the input board unchanged.
 * - A contested **non-zero** slot resolves immediately with the existing
 *   face-off arithmetic; the losing **stack** leaves whole and the winner
 *   scores the losing stack's **summed base strength**. There is no shift. As
 *   in the end-of-board pipeline (F6 AC2) a **tie** is a player win that removes
 *   the losing stack's members but scores no loser-strength VP.
 * - A contested **slot 0** additionally scores the winner its own stack's
 *   summed base strength, removes **both** slot-0 stacks (every member) and
 *   shifts every remaining card one slot left (slot 4 empties). On a slot-0 tie
 *   the player wins and scores only its own stack's summed base strength (no
 *   loser-strength VP, as above). The shift can re-contest slot 0, which
 *   resolves again in the same call — a **cascade**.
 * - The cascade is bounded by {@link BOARD_SLOT_COUNT}: every step strictly
 *   drains two cards from slot 0, so at most five steps can run on a ten-card
 *   board. `cascadeTerminated` reports whether slot 0 ended the call
 *   uncontested or empty within that bound (it always does for a well-formed
 *   board; the bound is the explicit termination guard).
 *
 * **Disposal (`instantFaceOff`).** The arithmetic is shared, but the disposal
 * policy is selected by the mechanic: under `instantFaceOff` every resolved
 * card leaves the board with a recorded destination (the loser to its owner's
 * discard pile, the winner to the bottom of its owner's draw deck), so a
 * resolved non-zero slot is left empty. Each step carries those destinations in
 * `disposals`; the shipped mechanics record none.
 *
 * Deterministic: the same board, placement and mechanic always give an
 * identical result.
 */
export function resolveImmediateFaceOffs(
  board: LoopBoard,
  placement: ImmediatePlacement,
  options: ResolveImmediateFaceOffsOptions = {},
): ImmediateFaceOffResolution {
  const mechanic = options.mechanic ?? getProgressionMechanic();
  const disposeWinner = mechanic === 'instantFaceOff';
  const steps: ImmediateFaceOffStep[] = [];
  let playerVpGained = 0;
  let adversaryVpGained = 0;
  let current = board;

  const record = (step: ImmediateFaceOffStep, next: LoopBoard): void => {
    steps.push(step);
    playerVpGained += step.playerVp;
    adversaryVpGained += step.adversaryVp;
    current = next;
  };

  // A placement only ever forms the contest at its own slot. A contested
  // **non-zero** slot resolves once: no both-card VP and no shift.
  if (
    isValidSlotIndex(placement.slotIndex)
    && placement.slotIndex !== 0
    && isContestedSlot(current, placement.slotIndex)
  ) {
    const resolved = resolveImmediateSlot(current, placement.slotIndex, false, disposeWinner);
    if (resolved) {
      record(resolved.step, resolved.next);
    }
  }

  // Slot 0 (formed by the placement or by a shift) resolves, shifts, and
  // cascades until slot 0 is uncontested or empty. The bound is the explicit
  // termination guard: each step removes two cards, so it can never be
  // exceeded on a well-formed board.
  let cascadeSteps = 0;
  while (cascadeSteps < BOARD_SLOT_COUNT && isContestedSlot(current, 0)) {
    const resolved = resolveImmediateSlot(current, 0, true, disposeWinner);
    if (!resolved) {
      break;
    }
    record(resolved.step, resolved.next);
    cascadeSteps += 1;
  }

  return {
    board: current,
    playerVpGained,
    adversaryVpGained,
    steps,
    cascadeSteps,
    cascadeTerminated: !isContestedSlot(current, 0),
  };
}

/**
 * The outcome of folding a decided immediate resolution into a state.
 *
 * `applied` is the number of per-step records folded into the state (an
 * unsigned integer); `rejected` is `null` when every step folded and otherwise
 * the first step the state machine refused. A fold is **all-or-nothing**: when
 * a step is rejected the input state is returned untouched, so a caller can
 * never leave the board half-resolved (the exact failure mode that made
 * removed cards come back — RISE-0MVNABLJG000FLRQ).
 */
export interface ImmediateResolutionFold {
  /** The folded state (the input state itself when nothing was applied). */
  readonly state: RisingState;
  /** How many steps the state machine accepted (`0` when none could fold). */
  readonly applied: number;
  /** The first rejected step's structured reason, or `null` when all folded. */
  readonly rejected: {
    readonly index: number;
    readonly reason: string;
  } | null;
}

/**
 * Fold a decided immediate resolution into the state, one event per step.
 *
 * This is the **single composition** of the two halves of the immediate
 * cadence: the pure rules resolution ({@link resolveImmediateFaceOffs}) decides
 * the ordered steps from a `LoopBoard`, and the state machine's additive
 * `resolve-slot` / `shift-timeline` events apply them to a `RisingState`
 * (removals, VP, the slot-0 left shift and — under `instantFaceOff` — the
 * recorded disposal destinations). A caller drives the game with one
 * call instead of replaying the step records by hand, so the fold cannot
 * silently drop a step or leave a removed card on the board — the state is
 * either fully resolved or untouched (RISE-0MVNABLJG000FLRQ).
 *
 * The state's phase is deliberately left unchanged: the cadence is an event
 * inside an existing phase, and normalising the legacy round phases is the
 * caller's (turn-controller) concern.
 */
export function foldImmediateResolution(
  state: RisingState,
  resolution: ImmediateFaceOffResolution,
  direction: FaceOffDirection,
): ImmediateResolutionFold {
  let next = state;
  let applied = 0;

  for (const [index, step] of resolution.steps.entries()) {
    const resolved = transition(next, {
      type: 'resolve-slot',
      direction,
      resolution: step,
    });
    if (!resolved.result.legal) {
      return {
        state,
        applied,
        rejected: { index, reason: resolved.result.reason ?? 'rejected' },
      };
    }
    next = resolved.state;
    applied += 1;

    if (step.shifted) {
      const shifted = transition(next, { type: 'shift-timeline' });
      if (!shifted.result.legal) {
        return {
          state,
          applied,
          rejected: { index, reason: shifted.result.reason ?? 'rejected' },
        };
      }
      next = shifted.state;
    }
  }

  return { state: next, applied, rejected: null };
}

// ── Progressive-face-off end condition (progressiveFaceOff, AC5) ──────────
//
// Parent RISE-0MVLFZZDM006YXPI AC5. Under **`progressiveFaceOff`** there is no
// death-date clock and no end-of-board resolution, so the match ends on a
// different trigger: one side **occupies the last (rightmost) slot** and the
// opposing side **cannot draw or play** — its hand is at {@link HAND_CAP} (so
// it cannot draw) and it has **no legal placement** (every hand card is
// blocked, either by the chronological ordering rule or by the coexistence
// rule). The draw deck need not be empty. Most victory points win, and a tie
// is a player win (the unchanged outcome rule).
//
// This is the pure, renderer-free predicate the `progressiveFaceOff` turn
// controller evaluates after each action. It is deliberately additive: it
// touches no `latestDeath` path and reuses the same ordering/coexistence
// helpers the placement gates use, so the model cannot drift from the legal
// actions the player and the adversary can actually take.

/** Options for {@link evaluateProgressiveEndCondition}. */
export interface ProgressiveEndConditionOptions {
  /** Roster used to resolve player cards' birth/death years (defaults to {@link ROSTER}). */
  readonly roster?: Roster;
  /** Adversary deck used to resolve adversary cards' birth/death years (defaults to {@link ADVERSARIES}). */
  readonly adversaryDeck?: AdversaryDeck;
}

/**
 * The evaluation of the progressive-face-off end condition.
 *
 * `over` is the match-ending signal; the remaining fields expose **why** so the
 * turn controller can report the trigger and the tests can pin each clause.
 */
export interface ProgressiveEndConditionEvaluation {
  /** Whether the end condition holds — the match should end. */
  readonly over: boolean;
  /** The side occupying the last (rightmost) slot, or `null` when neither does. */
  readonly occupyingSide: BoardSide | null;
  /** The opposing side unable to draw or play, or `null` when no side occupies the last slot. */
  readonly unableSide: BoardSide | null;
  /** Whether the unable side's hand is at {@link HAND_CAP} (it cannot draw). */
  readonly handAtCap: boolean;
  /** Whether the unable side has any legal placement for any hand card. */
  readonly hasLegalPlacement: boolean;
  /** The match outcome if it were to end now (most VP wins; a tie is a player win). */
  readonly outcome: ConfirmedMatchOutcome;
}

/** The side occupying the last (rightmost) slot, player-first on a contested slot 4. */
function lastSlotOccupant(state: RisingState): BoardSide | null {
  const slotIndex = BOARD_SLOT_COUNT - 1;
  if (topOfStack(state.board, slotIndex, 'player') !== null) {
    return 'player';
  }
  if (topOfStack(state.board, slotIndex, 'adversary') !== null) {
    return 'adversary';
  }
  return null;
}

/** The hand of one side. */
function sideHand(state: RisingState, side: BoardSide): readonly string[] {
  return side === 'player' ? state.hand : state.adversaryHand;
}

/** The free slots of one side (the side's own occupancy only). */
function sideFreeSlots(state: RisingState, side: BoardSide): readonly number[] {
  const slots: number[] = [];
  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    const free = side === 'player'
      ? isSlotFree(state.board, slot)
      : isAdversarySlotFree(state.board, slot);
    if (free) {
      slots.push(slot);
    }
  }
  return slots;
}

/**
 * Whether `side` has any legal placement for any card in its hand.
 *
 * Mirrors the single placement gate exactly
 * ({@link evaluatePlacementGate}, RISE-0MVPAAGM3008OJAB): a slot the other side
 * already holds is a face-off gated by coexistence alone, an empty slot keeps
 * the combined timeline order. The progressive end-condition therefore agrees
 * with both sides' gates — the grace turn and the progressive ending can never
 * disagree with a play the gate would accept. A hand card outside the supplied
 * roster/deck has no resolvable lifespan, so it is treated as placeable (the
 * same defensive convention the placement gates and
 * {@link ./TheRisingAdversary.hasLegalOrderedAdversaryPlacement} use).
 */
function sideHasLegalPlacement(
  state: RisingState,
  side: BoardSide,
  board: LoopBoard,
  roster: Roster,
  adversaryDeck: AdversaryDeck,
): boolean {
  const hand = sideHand(state, side);
  for (const slotIndex of sideFreeSlots(state, side)) {
    const opposingId =
      side === 'player'
        ? topOfStack(state.board, slotIndex, 'adversary')?.adversaryId
        : topOfStack(state.board, slotIndex, 'player')?.spiritId;
    // Occupancy — not resolvability — makes the slot a face-off. An occupant
    // whose id is outside the roster cannot be proven impossible, so the gate
    // treats the pair as contestable.
    const contested = opposingId !== undefined;
    const opposing = opposingId
      ? side === 'player'
        ? adversaryDeck.find((candidate) => candidate.id === opposingId) ?? null
        : roster.spirits.find((candidate) => candidate.id === opposingId) ?? null
      : null;
    for (const cardId of hand) {
      const figure = side === 'player'
        ? roster.spirits.find((candidate) => candidate.id === cardId)
        : adversaryDeck.find((candidate) => candidate.id === cardId);
      if (!figure) {
        return true;
      }
      if (evaluatePlacementGate({ board, slotIndex, candidate: figure, contested, opposing }).legal) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Whether the `progressiveFaceOff` match has ended, and why (parent AC5).
 *
 * The match ends when one side **occupies the last (rightmost) slot** and the
 * opposing side cannot draw or play — its hand is at {@link HAND_CAP} and it
 * has no legal placement. The draw deck is deliberately ignored, so a match
 * with cards still in the deck can end this way. The outcome is evaluated with
 * the unchanged rule: most victory points win, a tie is a player win.
 *
 * Pure and total: the same state and roster always give the same evaluation,
 * and an empty/partial board simply reports `over: false`.
 */
export function evaluateProgressiveEndCondition(
  state: RisingState,
  options: ProgressiveEndConditionOptions = {},
): ProgressiveEndConditionEvaluation {
  const roster = options.roster ?? ROSTER;
  const adversaryDeck = options.adversaryDeck ?? ADVERSARIES;
  const board = stateBoardToLoopBoard(state, roster, adversaryDeck);
  const outcome = evaluateConfirmedMatchOutcome(state.playerVp, state.adversaryVp);
  const occupyingSide = lastSlotOccupant(state);
  if (occupyingSide === null) {
    return {
      over: false,
      occupyingSide: null,
      unableSide: null,
      handAtCap: false,
      hasLegalPlacement: true,
      outcome,
    };
  }
  const unableSide: BoardSide = occupyingSide === 'player' ? 'adversary' : 'player';
  const handAtCap = sideHand(state, unableSide).length >= HAND_CAP;
  const hasLegalPlacement = sideHasLegalPlacement(
    state,
    unableSide,
    board,
    roster,
    adversaryDeck,
  );
  return {
    over: handAtCap && !hasLegalPlacement,
    occupyingSide,
    unableSide,
    handAtCap,
    hasLegalPlacement,
    outcome,
  };
}
