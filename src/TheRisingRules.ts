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
 *      adult windows `[birth + 20, death]` intersecting,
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
 * 2. **Face-offs** — a contested slot resolves **immediately** when it forms
 *    ({@link resolveImmediateFaceOffs} / {@link foldImmediateResolution}),
 *    profiling the same arithmetic as the shared board resolver
 *    {@link resolveBoardFaceOffs}; this module also keeps the pure single-slot
 *    {@link resolveFaceOff} for legacy callers. An **exact-strength tie** is a
 *    mutual destruction on **every** resolution path: both cards leave the
 *    board and neither side scores (RISE-0MVRMI9F0007HXBW). Victory points are
 *    **damage-based** (RISE-0MWKP0U1U008KN6T): the winner scores the summed
 *    base strength of the opposing cards the exchange actually removed, and a
 *    mutual wipe scores nothing. A contested pair
 *    that could not have coexisted (a legacy save or hand-built board
 *    predating the coexistence gate) resolves **void** — no battle, no victory
 *    points and no removal — as the defensive guard.
 * 3. **Outcome** — at the end of the match the side with the most VP wins
 *    ({@link evaluateConfirmedMatchOutcome}; a level VP **standing** is still a
 *    player win — that match-level rule is distinct from a drawn duel's
 *    mutual destruction, RISE-0MVPAGZP0003EKZU D2). Under the build-time
 *    timeline-victory flag a side that holds **at least one of its own
 *    characters in every slot** wins regardless of the VP balance
 *    ({@link evaluateMatchOutcome}, RISE-0MW2AYVZJ0065D2U); that wall is
 *    itself an end trigger — a single side completing it ends the match
 *    there and then (Q2=A, RISE-0MW7V58ZP0058NMI, superseding the earlier
 *    Q2=B "never ends a match early").
 *
 * Every function is deterministic: the same state and the same placement
 * always produce the same result and the same score change.
 *
 * @module TheRisingRules
 */

import { illegalAction, legalAction, type LegalityResult } from '@rule-engine';
import {
  ADVERSARIES,
  MOMENT_CARDS,
  ROSTER,
  deathYear,
  findMomentById,
  isMomentId,
  momentGateFigure,
  momentSlotAdjustment,
  type Adversary,
  type AdversaryDeck,
  type MomentCard,
  type MomentDeck,
  type Roster,
  type Spirit,
} from './TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  effectiveStrength,
  isValidSlotIndex,
  slotMomentId,
  stackMembers,
  stackDepth,
  transition,
  timelineShiftDistance,
  isDrawFollowUpPhase,
  type AdversaryPlacement,
  type BoardSlot,
  type FaceOffDirection,
  type RisingState,
  type SlotPlacement,
  type SpiritPlacement,
} from './TheRisingState';
import {
  getProgressionMechanic,
  type ProgressionMechanic,
} from './TheRisingProgression';
import { createFaceOffRng } from './TheRisingFaceOffRng';
import { getSlot0Shift } from './TheRisingSlot0Shift';
import { getFaceOffSupportSweep } from './TheRisingSupportSweep';
import { getTimelineVictory } from './TheRisingTimelineVictory';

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

/** Victory points the winning side scores per point of removed opposing base strength. */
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
 * RISE-0MVPAAGM3008OJAB) requires: a place-legal phase (`idle` or `place` — one
 * action per turn), a valid board slot, every card in hand, none already on the
 * board, no duplicate card in the play, and the whole play passing the single
 * placement gate ({@link evaluatePlacementGate}) **once, atomically**:
 *
 * - **Eligibility** — every card of the play must share an adult year with
 *   every card already in the target stack, with every other card of the play,
 *   and — when the slot is contested — with **every** member of the opposing
 *   stack. In a
 *   **contested** slot the play-internal requirement is relaxed: the cards need
 *   only coexist with the opposing figure and the player's existing stack
 *   members, so combining force in a face-off is one decisive action even when
 *   the play-mates never shared an adult year (RISE-0MVXY2465002GQP8). The
 *   overlap is the one shared helper (`adultWindowsOverlap`), reached through
 *   {@link mayContestFigures} / {@link evaluatePlacementGate}, so the rules
 *   layer carries no inline window comparison and no second "adult age".
 * - **Ordering** — a contested slot is a **face-off** gated by coexistence
 *   alone, and a slot the player already occupies is a **stack target** likewise
 *   gated by coexistence alone (RISE-0MW6M3LBD001PDSW): neither is constrained
 *   by the death years of cards in other slots. Only an **empty slot (free on
 *   both sides)** keeps the **combined** timeline — player and adversary cards
 *   together — in **non-decreasing death-year order left → right**
 *   ({@link canPlaceInOrder}, fed the combined board from
 *   {@link stateBoardToLoopBoard}). The check runs once per play on the final
 *   stack shape, so a batch cannot sneak an out-of-order card past the rule.
 *   Occupancy is read from the **raw** board, so a slot holding an
 *   unresolvable own card still counts as occupied and skips the ordering
 *   check.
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
  if (state.phase !== 'idle' && state.phase !== 'place') {
    // Under the draw-and-play flag a placement is a legal follow-up to a draw
    // (RISE-0MX1TETZA009I0AG / RISE-0MX1UL05E002TVSJ), so the pre-gate the
    // controller and context menu consult must agree with the `place-spirit`
    // transition rather than refuse the turn it just opened.
    if (!isDrawFollowUpPhase(state)) {
      return illegalAction(`Cannot place a spirit while in phase "${state.phase}".`);
    }
  }
  const play = Array.isArray(cards) ? cards : [cards];
  if (play.length === 0) {
    return illegalAction('A play must contain at least one card.');
  }
  // A moment is placed onto a slot through the same single placement gate as a
  // figure, using its single-year window `[year, year]` (`momentGateFigure`).
  if (play.length === 1 && typeof play[0] === 'string' && isMomentId(play[0])) {
    const momentId = play[0];
    const moment = findMomentById(momentId, MOMENT_CARDS);
    if (!moment) {
      return illegalAction(`Unknown moment "${momentId}".`);
    }
    if (!state.hand.includes(momentId)) {
      return illegalAction(`Moment "${momentId}" is not in hand.`);
    }
    if (!isValidSlotIndex(slotIndex)) {
      return illegalAction(`Slot ${slotIndex} is not a valid board slot.`);
    }
    const targetSlot = state.board[slotIndex]!;
    if (targetSlot.playerMomentId !== undefined || targetSlot.adversaryMomentId !== undefined) {
      return illegalAction(`Slot ${slotIndex} already holds a moment.`);
    }
    const opposingMembers = stackMembers(state.board, slotIndex, 'adversary')
      .map((member) => ADVERSARIES.find((figure) => figure.id === member.adversaryId))
      .filter((member): member is Adversary => member !== undefined);
    const ownMembers = stackMembers(state.board, slotIndex, 'player')
      .map((member) => roster.spirits.find((candidate) => candidate.id === member.spiritId))
      .filter((member): member is Spirit => member !== undefined);
    return evaluatePlacementGate({
      board: stateBoardToLoopBoard(state, roster),
      slotIndex,
      candidate: momentGateFigure(moment),
      contested: stackDepth(state.board, slotIndex, 'adversary') > 0,
      ownOccupied: stackDepth(state.board, slotIndex, 'player') > 0,
      opposingMembers,
      ownMembers,
    });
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
  // Every resolvable member of the opposing stack in the slot, bottom → top:
  // a contest is legal only when the play could have met **all** of them, not
  // just the top card (RISE-0MY67343I006PUSX). Unresolvable members (legacy
  // fixtures) are skipped — the gate treats an unknown figure as contestable
  // rather than inventing a lifespan.
  const opposingMembers = stackMembers(state.board, slotIndex, 'adversary')
    .map((member) => ADVERSARIES.find((figure) => figure.id === member.adversaryId))
    .filter((member): member is Adversary => member !== undefined);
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
    contested: stackDepth(state.board, slotIndex, 'adversary') > 0,
    // Raw own-side occupancy: a slot the player already holds is a stack
    // target, not an ordered opening (RISE-0MW6M3LBD001PDSW). `ownMembers`
    // (the resolvable subset) cannot stand in for this — an unresolvable own
    // card still occupies the slot.
    ownOccupied: stackDepth(state.board, slotIndex, 'player') > 0,
    opposingMembers,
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

// ── Timeline stack repositioning (RISE-0MWJNMYZ4002CK5V) ────
//
// The single legality seam for repositioning a stack to an adjacent,
// completely empty slot lives in its own module ({@link ./TheRisingTimelineMove})
// so the pure state machine can share the exact same implementation the rules
// layer and the renderer use — without an import cycle. Re-exported here so
// every caller that already reaches the rules layer keeps one surface.
export {
  canMoveStackOnTimeline,
  evaluateMoveStackOnTimeline,
  moveStackOnTimeline,
  type StackMoveResult,
} from './TheRisingTimelineMove';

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
   * canonical and confirmed chronological bonuses are retired; this legacy
   * path carries no modifier). */
  readonly placementBonus: number;
  /** The player's total strength (strength + bonus). */
  readonly playerTotal: number;
  /** The adversary's total strength. */
  readonly adversaryTotal: number;
  /**
   * The three-state result: the winning side, or `'tie'` when both totals are
   * exactly equal (RISE-0MVRMI9F0007HXBW).
   */
  readonly outcome: 'player' | 'adversary' | 'tie';
  /**
   * Which side's card leaves the board — or `null` on a **tie**, where **both**
   * cards leave (a tie is a mutual destruction, never a player win).
   */
  readonly loserRemoved: 'player' | 'adversary' | null;
  /** Victory points the player gains (the removed opposing base strength when the player wins, `0` on a tie). */
  readonly playerVp: number;
  /** Victory points the adversary gains (the removed opposing base strength when the adversary wins, `0` on a tie). */
  readonly adversaryVp: number;
}

/**
 * Resolve a single slot face-off between a player spirit and an adversary.
 *
 * Pure and deterministic: the higher total strength wins (`spirit.strength`
 * vs the adversary's strength); the loser is removed; the winner's side scores
 * the removed opposing card's base strength in victory points. An **exact-strength tie** is a mutual
 * destruction — `outcome: 'tie'`, `loserRemoved: null` and **zero** victory
 * points to either side, with {@link applyFaceOffOutcome} removing **both**
 * cards (RISE-0MVRMI9F0007HXBW).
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
  // chronological bonus is also gone (RISE-0MVTU0HG7002DZWM), so this legacy
  // path carries no modifier.
  const placementBonus = 0;
  const playerTotal = spiritStrength + placementBonus;
  const adversaryTotal = adversaryStrength;

  // Three-state outcome (RISE-0MVRMI9F0007HXBW): an exact tie is a mutual
  // destruction, not a player win. The match-level VP race keeps its own
  // (unchanged) tie rule — see `evaluateConfirmedMatchOutcome`.
  const outcome: 'player' | 'adversary' | 'tie' =
    playerTotal === adversaryTotal ? 'tie' : playerTotal > adversaryTotal ? 'player' : 'adversary';
  const loserRemoved: 'player' | 'adversary' | null =
    outcome === 'tie' ? null : outcome === 'player' ? 'adversary' : 'player';

  return {
    slotIndex,
    spiritId,
    adversaryId,
    spiritStrength,
    placementBonus,
    playerTotal,
    adversaryTotal,
    outcome,
    loserRemoved,
    playerVp: outcome === 'player' ? adversaryStrength * FACE_OFF_VP_PER_STRENGTH : 0,
    adversaryVp: outcome === 'adversary' ? spiritStrength * FACE_OFF_VP_PER_STRENGTH : 0,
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
 * Order a **play**'s cards into the deterministic stack shape (Appendix
 * Q7 = C): **strength descending**, ties broken by **death year** with the
 * later-dying card on top, then by card id.
 *
 * The array is the order the cards are laid (bottom → top): the `place-spirit`
 * transition appends a play in this order, so the resulting stack is exactly
 * this list. Equal-strength cards are laid earlier-dying first, which leaves
 * the later-dying card on top; card id breaks any remaining tie. Unknown ids
 * (a synthetic card outside the supplied roster) sort after known cards, by
 * id, so the order stays total and deterministic.
 *
 * This is the player-side counterpart of `orderAdversaryPlay`: the selection
 * UI, the drag fan and the landed stack all read the same order, so a batch
 * lands (and a one-step undo replays) identically no matter which card the
 * player pressed or in which order the cards were selected.
 */
export function orderSpiritPlay(
  cardIds: readonly string[],
  roster: Roster = ROSTER,
): readonly string[] {
  const byId = new Map(roster.spirits.map((card) => [card.id, card] as const));
  return [...cardIds].sort((leftId, rightId) => {
    const left = byId.get(leftId);
    const right = byId.get(rightId);
    if (left && !right) {
      return -1;
    }
    if (!left && right) {
      return 1;
    }
    if (left && right) {
      if (left.strength !== right.strength) {
        return right.strength - left.strength;
      }
      const leftDeath = deathYear(left);
      const rightDeath = deathYear(right);
      if (leftDeath !== rightDeath) {
        // Earlier-dying first, so the later-dying card ends **on top**.
        return leftDeath - rightDeath;
      }
    }
    return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
  });
}

/**
 * Validate and commit a **play** of one or more hand cards to a slot.
 *
 * Ordered placement (RISE-0MVLFNI8I004PK1B; shared-timeline scope
 * RISE-0MVNZXRMZ001EZTC; stacking RISE-0MVSRUDCV0061WH0): the play must keep
 * the **combined** timeline — player and adversary cards together — in
 * non-decreasing representative-death-year order left → right (via
 * {@link canPlaceFromHand}) and may extend the player's own stack in the
 * target slot; an illegal play is rejected and the state is returned
 * untouched. A bare spirit/id is the same thing as a one-element play, so
 * single-card callers need no branch.
 *
 * The play is laid in the deterministic {@link orderSpiritPlay} order
 * (strength descending, death year, then id), so the stack shape — and the
 * one-step undo that replays it — is reproducible. The state machine applies
 * the whole play in **one** `place-spirit` transition (the turn's single
 * action), and, when an adversary card occupies the slot, the face-off
 * resolves outside this helper through the `resolve-slot` cadence. A legal
 * play leaves the state in the `place` phase.
 */
export function applyPlay(
  state: RisingState,
  spiritOrIds: readonly (Spirit | string)[] | Spirit | string,
  slotIndex: number,
  roster: Roster = ROSTER,
  _deck: AdversaryDeck = ADVERSARIES,
): PlayResult {
  const legality = canPlaceFromHand(state, spiritOrIds, slotIndex, roster);
  if (!legality.legal) {
    return { state, result: legality, placementBonus: null, placement: null, faceOff: null, score: null };
  }
  const play = Array.isArray(spiritOrIds) ? spiritOrIds : [spiritOrIds];
  const spirits: Spirit[] = [];
  for (const entry of play) {
    const spirit =
      typeof entry === 'string'
        ? roster.spirits.find((candidate) => candidate.id === entry)
        : entry;
    if (!spirit) {
      return {
        state,
        result: illegalAction(`Unknown spirit "${String(entry)}".`),
        placementBonus: null,
        placement: null,
        faceOff: null,
        score: null,
      };
    }
    spirits.push(spirit);
  }

  const byId = new Map(spirits.map((spirit) => [spirit.id, spirit] as const));
  const orderedIds = orderSpiritPlay(
    spirits.map((spirit) => spirit.id),
    roster,
  );
  const placements = orderedIds.map((spiritId): SlotPlacement<SpiritPlacement> => {
    const spirit = byId.get(spiritId)!;
    return {
      slotIndex,
      placement: {
        spiritId,
        eraId: spirit.eraId,
        year: spirit.dateRange.from,
      },
    };
  });
  const placed = transition(state, { type: 'place-spirit', placements });
  if (!placed.result.legal) {
    return { state, result: placed.result, placementBonus: null, placement: null, faceOff: null, score: null };
  }

  // A contested slot resolves immediately through the `resolve-slot` cadence
  // (`resolveImmediateFaceOffs`), not in this placement helper. The Insight
  // economy is retired.
  const score = { base: 0, eraBonus: 0, total: 0, completedEraId: null };
  const next = placed.state;
  return {
    state: next,
    result: legalAction(),
    // The canonical placement bonus is retired; the confirmed +1 chronological
    // bonus is gone too (RISE-0MVTU0HG7002DZWM).
    placementBonus: 0,
    // The play's **top** card — the last member of the laid stack.
    placement: placements[placements.length - 1]?.placement ?? null,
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
 *
 * A **draw** (`outcome: 'tie'`, `loserRemoved: null`) is a mutual destruction:
 * **both** sides of the slot are emptied and neither side scores. The previous
 * "`null` means no removal" behaviour is deliberately gone — leaving it in
 * place would strand a tied pair on the board (RISE-0MVRMI9F0007HXBW).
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
    // never left half-removed (RISE-0MVSRU8Y3001CZGD). A tie removes both
    // sides: there is no winner to keep.
    if (resolution.loserRemoved === 'adversary') {
      return { ...slot, adversary: [] };
    }
    if (resolution.loserRemoved === 'player') {
      return { ...slot, player: [] };
    }
    return { ...slot, player: [], adversary: [] };
  });
  // The cards this face-off removed: the losing card, or both tied cards.
  const removedCardIds =
    resolution.loserRemoved === 'adversary'
      ? [resolution.adversaryId]
      : resolution.loserRemoved === 'player'
        ? [resolution.spiritId]
        : [resolution.spiritId, resolution.adversaryId];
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
    playerTotal: resolution.playerTotal,
    adversaryTotal: resolution.adversaryTotal,
    // The three-state outcome rides on the record verbatim, so a draw is
    // persisted as a tie rather than as "not a player win"
    // (RISE-0MVRMIB7Z008P1HB).
    outcome: resolution.outcome,
    loserRemoved: resolution.loserRemoved,
    playerVp: resolution.playerVp,
    adversaryVp: resolution.adversaryVp,
    direction,
    // The removal set and the VP basis ride on the record so a consumer can
    // re-derive the award (RISE-0MWKP0U1U008KN6T AC5). A tie removes both
    // cards but scores nothing, so it carries no basis.
    removedCardIds: removedCardIds,
    vpBasisCardIds:
      resolution.outcome === 'tie'
        ? []
        : [resolution.outcome === 'player' ? resolution.adversaryId : resolution.spiritId],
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

// ── Confirmed core loop: shared 5-slot board (RISE-0MV75X0CS0059QL1) ──
//
// The producer confirmed a leaner core loop on 2026-10-15: a **shared board of
// five slots** (per-side **stacks** of any depth since the card-stacking epic,
// RISE-0MVOHRK1Z008MEN2), **place-or-draw turns**
// with a three-card starting hand and a cap of five, a **free draw** (no
// Memory/conversation/Insight), **immediate face-offs** (higher total strength
// wins, each side deals its participating strength as damage, an exact tie is a
// mutual destruction — both contested stacks removed, no VP — and the winner's
// side scores the summed base strength of the opposing cards the resolution
// removed) and the two end conditions — the match ends when a side can make no
// legal action at all, or the moment a single side completes the whole-timeline
// wall; the side with the most VP wins, a level standing
// being a player win (that match-level VP tie rule is unchanged, decision D2,
// and distinct from a drawn duel's mutual destruction, RISE-0MVRMI9F0007HXBW).
//
// The confirmed **+1 chronological placement bonus** was retired
// (RISE-0MVTU0HG7002DZWM): a face-off total is now exactly
// `summed base strength + the supporting-actors bonus`, so stacking and support
// are the only modifiers.
//
// This section is a pure, renderer-free reference implementation of those
// confirmed rules, written in terms of plain board fixtures; the immediate
// cascade below and the match outcome ({@link evaluateConfirmedMatchOutcome})
// are the live mechanics.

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
 *
 * **Moment before reduction.** The persisted reduction is applied to the
 * **moment-inclusive** base strength, not the authored strength alone: the
 * effective strength is `max(0, authored + momentValue - reduction)`
 * (RISE-0MWS1745E00585IX). A moment adds its signed value to the base strength,
 * so the symmetric damage exchange reduces the raised total; the
 * earlier `withMoment(withPersistedReduction(...))` order evaluated
 * `max(0, authored - reduction) + momentValue`, which left a phantom moment
 * value on a figure whose reduction had already exhausted its authored strength
 * and made the `resolve-slot` fold reject the resulting reduction.
 */
export function stateBoardToLoopBoard(
  state: RisingState,
  roster: Roster = ROSTER,
  adversaryDeck: AdversaryDeck = ADVERSARIES,
  momentDeck: MomentDeck = MOMENT_CARDS,
): LoopBoard {
  const cards: BoardCard[] = [];
  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    const boardSlot = state.board[slot];
    if (!boardSlot) continue;
    const playerMoment = slotMomentAura(boardSlot.playerMomentId, momentDeck);
    const adversaryMoment = slotMomentAura(boardSlot.adversaryMomentId, momentDeck);
    stackMembers(state.board, slot, 'player').forEach((member, stackIndex) => {
      const spirit = roster.spirits.find(
        (candidate) => candidate.id === member.spiritId,
      );
      if (spirit) {
        const card = figureToBoardCard(spirit, 'player', slot, stackIndex);
        cards.push(
          withPersistedReduction(
            withSlotMoment(
              card,
              slotMomentAdjustment(
                card,
                'player',
                playerMoment,
                adversaryMoment,
                roster,
                adversaryDeck,
              ),
            ),
            member.strengthReduction,
          ),
        );
      }
    });
    stackMembers(state.board, slot, 'adversary').forEach((member, stackIndex) => {
      const adversary = adversaryDeck.find(
        (candidate) => candidate.id === member.adversaryId,
      );
      if (adversary) {
        const card = figureToBoardCard(adversary, 'adversary', slot, stackIndex);
        cards.push(
          withPersistedReduction(
            withSlotMoment(
              card,
              slotMomentAdjustment(
                card,
                'adversary',
                adversaryMoment,
                playerMoment,
                roster,
                adversaryDeck,
              ),
            ),
            member.strengthReduction,
          ),
        );
      }
    });
  }
  return { cards };
}

/**
 * Resolve one slot's bound moment for its owning side: the moment id, the
 * authored value of its slot aura, and the two participant roles
 * ({@link momentParticipants}) the strength model reads. An absent or unknown
 * id yields `null` (no aura).
 */
interface SlotMomentAura {
  readonly momentId: string;
  readonly moment: MomentCard;
}

function slotMomentAura(
  momentId: string | undefined,
  momentDeck: MomentDeck,
): SlotMomentAura | null {
  if (momentId === undefined) {
    return null;
  }
  const moment = findMomentById(momentId, momentDeck);
  if (moment === undefined) {
    return null;
  }
  return { momentId, moment };
}

/**
 * The base-strength change a slot's moments apply to one `BoardCard`.
 *
 * Every allied character on the owning side's slot gains the authored
 * `+value` aura, except the moment's **key figure**, whose own printed base
 * strength is **doubled** in place of the bonus. A two-person moment's
 * **named enemy** on the opposing side loses the authored `value`; a
 * **concession** moment has no key figure and shaves `value` from **every**
 * adversary on the slot's opposing side. A card that is neither an ally on a
 * moment-bearing slot nor a debuffed adversary gets `null`, leaving it
 * byte-identical.
 */
interface SlotMomentAdjustment {
  readonly momentId: string;
  readonly adjustment: number;
}

function slotMomentAdjustment(
  card: BoardCard,
  cardSide: BoardSide,
  ownMoment: SlotMomentAura | null,
  opposingMoment: SlotMomentAura | null,
  roster: Roster,
  adversaryDeck: AdversaryDeck,
): SlotMomentAdjustment | null {
  return slotMomentAdjustmentForCharacter(
    card.cardId,
    cardSide,
    card.strength,
    ownMoment,
    opposingMoment,
    roster,
    adversaryDeck,
  );
}

/**
 * The one rules read that folds a slot's two possible moments (own-side aura
 * and opposing-side named-enemy debuff) into a single per-character
 * contribution.
 *
 * `stateBoardToLoopBoard` (base-strength folding) and
 * {@link slotMomentContributionForFigure} (the presentation-facing aura read)
 * both route through this helper, so the strength the resolver fights at and
 * the bonus icon a character face paints can never disagree. A character the
 * slot's moments do not change — including an opposing figure that is not a
 * two-person moment's named enemy — yields `null`.
 */
function slotMomentAdjustmentForCharacter(
  figureId: string,
  cardSide: BoardSide,
  authoredStrength: number,
  ownMoment: SlotMomentAura | null,
  opposingMoment: SlotMomentAura | null,
  roster: Roster,
  adversaryDeck: AdversaryDeck,
): SlotMomentAdjustment | null {
  const figureSide = cardSide === 'player' ? 'spirit' : 'adversary';
  let adjustment = 0;
  let momentId: string | undefined;
  if (ownMoment !== null) {
    adjustment += momentSlotAdjustment(
      ownMoment.moment,
      figureId,
      figureSide,
      authoredStrength,
      roster,
      adversaryDeck,
    );
    momentId = ownMoment.momentId;
  }
  if (opposingMoment !== null) {
    const opposing = momentSlotAdjustment(
      opposingMoment.moment,
      figureId,
      figureSide,
      authoredStrength,
      roster,
      adversaryDeck,
    );
    if (opposing !== 0) {
      adjustment += opposing;
      momentId ??= opposingMoment.momentId;
    }
  }
  if (momentId === undefined) {
    return null;
  }
  return { momentId, adjustment };
}

/** A slot-bound moment's contribution to one board character. */
export interface SlotMomentContribution {
  /** The moment card whose aura (or named-enemy debuff) contributes the value. */
  readonly momentId: string;
  /** The signed base-strength change the moment applies to this figure. */
  readonly value: number;
}

/**
 * The signed base-strength contribution one slot-bound moment makes to a
 * specific board character (RISE-0MX2DW63R0026YEP AC1/AC2).
 *
 * This is the **rules-layer aura read** the renderer consumes for a character
 * face's adjacent bonus icon: the renderer never re-derives the arithmetic. It
 * folds the slot's own-side moment aura (plain `+value` for an allied figure;
 * the key figure's authored strength in place of the bonus, i.e. its printed
 * strength doubled) and an opposing moment's debuff (`-value` for a two-person
 * moment's named enemy, or for **every** adversary facing a concession moment),
 * through the same helper `stateBoardToLoopBoard` uses for the resolved
 * strength. A figure the slot's moments do not affect — or an unknown
 * slot/figure id — yields `null`, so no icon is painted.
 *
 * @param state The live state whose slot holds the moment(s).
 * @param slotIndex The board slot the figure stands in.
 * @param side Which side's stack the figure belongs to.
 * @param figureId The figure's content id.
 * @param roster Spirit roster to resolve authored strength (defaults to {@link ROSTER}).
 * @param adversaryDeck Adversary deck to resolve authored strength (defaults to {@link ADVERSARIES}).
 * @param momentDeck Moment deck the bound moment ids resolve against (defaults to {@link MOMENT_CARDS}).
 */
export function slotMomentContributionForFigure(
  state: RisingState,
  slotIndex: number,
  side: BoardSide,
  figureId: string,
  roster: Roster = ROSTER,
  adversaryDeck: AdversaryDeck = ADVERSARIES,
  momentDeck: MomentDeck = MOMENT_CARDS,
): SlotMomentContribution | null {
  if (!isValidSlotIndex(slotIndex)) {
    return null;
  }
  const slot = state.board[slotIndex];
  if (!slot) {
    return null;
  }
  const authoredStrength =
    side === 'player'
      ? roster.spirits.find((candidate) => candidate.id === figureId)?.strength
      : adversaryDeck.find((candidate) => candidate.id === figureId)?.strength;
  if (authoredStrength === undefined) {
    return null;
  }
  const ownMoment = slotMomentAura(slotMomentId(slot, side), momentDeck);
  const opposingSide: BoardSide = side === 'player' ? 'adversary' : 'player';
  const opposingMoment = slotMomentAura(slotMomentId(slot, opposingSide), momentDeck);
  const adjustment = slotMomentAdjustmentForCharacter(
    figureId,
    side,
    authoredStrength,
    ownMoment,
    opposingMoment,
    roster,
    adversaryDeck,
  );
  if (adjustment === null || adjustment.adjustment === 0) {
    return null;
  }
  return { momentId: adjustment.momentId, value: adjustment.adjustment };
}

/**
 * Attach a slot-bound moment's base-strength adjustment to a `BoardCard`.
 *
 * The card's {@link BoardCard.strength} becomes the **moment-inclusive** base
 * strength the face-off and damage arithmetic read, while
 * {@link BoardCard.momentStrength} carries the adjustment alone so the support
 * bonus — which never reads a moment — can recover the authored effective value
 * (`strength − momentStrength`). A card with no adjustment is returned
 * byte-identical.
 *
 * **Ordering matters (RISE-0MWS1745E00585IX).** This helper applies the
 * adjustment to the base strength **before** {@link withPersistedReduction}
 * applies the persisted reduction, so the effective value is
 * `max(0, authored + momentAdjustment − reduction)`.
 */
function withSlotMoment(
  card: BoardCard,
  adjustment: SlotMomentAdjustment | null,
): BoardCard {
  if (adjustment === null) {
    return card;
  }
  return {
    ...card,
    momentId: adjustment.momentId,
    momentStrength: adjustment.adjustment,
    strength: card.strength + adjustment.adjustment,
  };
}

/**
 * Apply a card's persisted damage reduction to the `BoardCard` a rules read
 * sees (RISE-0MVXY8I670004VOV).
 *
 * A placement stores how many strength points it has absorbed
 * (`strengthReduction`); the rules layer reads the **effective** strength
 * `authored − reduction`, floored at `0`, so comparison, VP, damage and the
 * support bonus all use the reduced value without any consumer re-deriving it.
 * An undamaged card (absent/zero reduction) is returned as-is, so the
 * pre-damage board is byte-identical.
 */
/**
 * Apply a persisted face-off damage reduction to a `BoardCard`.
 *
 * In `stateBoardToLoopBoard` this is the **outer** of the moment/reduction
 * pair, so it reduces the moment-inclusive base strength `withMoment` already
 * added: `strength = max(0, (authored + momentValue) - reduction)`. A moment
 * raises the base total and every reduction reads the raised value
 * (RISE-0MWS1745E00585IX); applying the reduction to the authored strength and
 * then adding the moment would leave a phantom moment value on a figure the
 * reduction had taken to zero. No reduction leaves the card byte-identical (the
 * flag-off / undamaged baseline pin).
 */
function withPersistedReduction(card: BoardCard, strengthReduction: number | undefined): BoardCard {
  if (strengthReduction === undefined || strengthReduction <= 0) {
    return card;
  }
  // The **same** helper the state's stack accessors and the presentation layer
  // use (RISE-0MVXY8JUX004RBAK), so a damaged card reads one value everywhere.
  return { ...card, strength: effectiveStrength(card.strength, strengthReduction) };
}

/**
 * The reduction a resolved card's effective strength stands for: the points
 * between its authored strength and the strength the rules just fought at, or
 * `undefined` when it fought at (or above) its authored strength.
 *
 * Only a positive **whole** number of points is a persisted board fact, so a
 * hand-built fixture that fights at an arbitrary strength carries no reduction
 * when reconstructed (`loopBoardToStateBoard`).
 */
function persistedReduction(
  authoredStrength: number,
  effectiveStrength: number,
): number | undefined {
  const reduction = authoredStrength - effectiveStrength;
  return Number.isInteger(reduction) && reduction > 0 ? reduction : undefined;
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
 *
 * **Persisted damage (RISE-0MVXY8I670004VOV).** A surviving card that fought
 * at a reduced strength keeps that damage on the rebuilt placement as its
 * `strengthReduction` (`authored − effective`), so a reduced board round-trips
 * `stateBoardToLoopBoard` → `loopBoardToStateBoard` without losing the damage.
 * A card at (or above) its authored strength carries no field, so an undamaged
 * board rebuilds byte-identically.
 */
export function loopBoardToStateBoard(
  board: LoopBoard,
  current: readonly BoardSlot[],
): readonly BoardSlot[] {
  const slots: BoardSlot[] = current.map((slot) => ({
    ...slot,
    player: [],
    adversary: [],
  }));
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
      const strengthReduction = persistedReduction(
        spirit.strength,
        card.strength - (card.momentStrength ?? 0),
      );
      members.push({
        stackIndex: card.stackIndex,
        placement: {
          spiritId: spirit.id,
          eraId: spirit.eraId,
          year: spirit.dateRange.from,
          // Only a damaged card carries the field, so an undamaged board keeps
          // the exact persisted shape it had before the field existed.
          ...(strengthReduction === undefined ? {} : { strengthReduction }),
        },
      });
      playerMembers.set(card.slotIndex, members);
    } else {
      const adversary = ADVERSARIES.find((candidate) => candidate.id === card.cardId);
      if (!adversary) continue;
      const members = adversaryMembers.get(card.slotIndex) ?? [];
      const strengthReduction = persistedReduction(
        adversary.strength,
        card.strength - (card.momentStrength ?? 0),
      );
      members.push({
        stackIndex: card.stackIndex,
        placement: {
          adversaryId: adversary.id,
          eraId: adversary.eraId,
          ...(strengthReduction === undefined ? {} : { strengthReduction }),
        },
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
 *
 * A member's `strength` is its **moment-inclusive** base strength: the
 * {@link BoardCard.strength} already folds in the slot-bound moment's
 * adjustment (`stateBoardToLoopBoard` applies it), so the face-off total, VP
 * award and the damage exchange read a moment exactly like authored base
 * strength. The support bonus reads the moment-exclusive strength separately,
 * never through this record.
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
 * `Σ card.strength − card.momentStrength` — a stack's **moment-exclusive**
 * summed strength.
 *
 * The support contribution reads a helper stack through this helper (never
 * through {@link faceOffStackMembers}), so a slot-bound moment that lifts a
 * helper never enters the support contribution.
 *
 * Each member's moment-exclusive strength is clamped at zero
 * (RISE-0MWS1745E00585IX): a moment raises the recorded `strength` above the
 * authored value, so a reduction that has exhausted — or over-consumed — the
 * authored strength leaves `strength − momentStrength` at or below zero. The
 * member has no intrinsic strength left to lend, so it contributes `0`, never a
 * negative support figure.
 */
function stackedMomentExclusiveStrength(members: readonly BoardCard[]): number {
  return members.reduce(
    (total, member) =>
      total + Math.max(0, member.strength - (member.momentStrength ?? 0)),
    0,
  );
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

/**
 * The display name of a board card's figure, resolved through the roster the
 * rest of the rules layer reads (a spirit from the roster; an adversary from
 * {@link ADVERSARIES}). An id outside both decks falls back to the raw id, so
 * a hand-built legacy card still yields readable copy.
 */
function blockingFigureName(card: BoardCard, roster: Roster): string {
  if (card.side === 'player') {
    return roster.spirits.find((spirit) => spirit.id === card.cardId)?.name ?? card.cardId;
  }
  return ADVERSARIES.find((adversary) => adversary.id === card.cardId)?.name ?? card.cardId;
}

/** `A`, `A and B`, `A, B and C` — the reader-facing list of blocking names. */
function joinBlockingNames(names: readonly string[]): string {
  if (names.length <= 1) {
    return names[0] ?? '';
  }
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * The player-facing reason a contested slot resolved **void**, or `null` when
 * the slot's facing stacks coexist (or the slot is not contested).
 *
 * Reuses the same coexistence predicate the void guard reads
 * ({@link boardCardsCoexist}, via the same cross-stack pair scan as
 * {@link stacksCannotCoexist}), so the message can never disagree with the
 * resolver about **whether** a contest is void — and it names every blocking
 * figure from the rules layer (the roster's display names) so the player is
 * told **why** nothing happened instead of a silent no-op
 * (RISE-0MY673591002LH6H). Deterministic and renderer-free.
 *
 * @param board     The flat board whose contested slot emptied the resolution.
 * @param slotIndex The slot the voided contest sat in.
 * @param roster    The roster to resolve spirit names against (defaults to
 *   {@link ROSTER}).
 */
export function describeVoidedContestReason(
  board: LoopBoard,
  slotIndex: number,
  roster: Roster = ROSTER,
): string | null {
  if (!isValidSlotIndex(slotIndex)) {
    return null;
  }
  const playerStack = boardCardsAt(board, 'player', slotIndex);
  const adversaryStack = boardCardsAt(board, 'adversary', slotIndex);
  if (playerStack.length === 0 || adversaryStack.length === 0) {
    return null;
  }
  // Collect the blocking figures in a stable order (player stack bottom → top,
  // then the adversary card it cannot meet), each named once.
  const seen = new Set<string>();
  const blockingNames: string[] = [];
  const note = (card: BoardCard): void => {
    const name = blockingFigureName(card, roster);
    if (seen.has(name)) {
      return;
    }
    seen.add(name);
    blockingNames.push(name);
  };
  let voided = false;
  for (const playerCard of playerStack) {
    for (const adversaryCard of adversaryStack) {
      if (boardCardsCoexist(playerCard, adversaryCard)) {
        continue;
      }
      voided = true;
      note(playerCard);
      note(adversaryCard);
    }
  }
  if (!voided) {
    return null;
  }
  return (
    `The contest in slot ${slotIndex} is void: ${joinBlockingNames(blockingNames)} `
    + 'could not have been alive at the same time, so the stacks cannot coexist '
    + 'and the face-off resolved to nothing.'
  );
}

// ── Supporting actors (RISE-0MVPWOYCN002TC0M) ────────────────

/**
 * One eligible **supporting card** for a slot's champion.
 *
 * Support reads the helper's **base** strength only: no other modifier is
 * folded in, so the full summed base strength is stable.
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
  /**
   * The per-member **moment-exclusive** strengths of the helper stack, in stack
   * order (bottom → top), which summed equal {@link strength}.
   *
   * This is the read-out detail the presentation layer names (`+5 (3+1+1)` for
   * a 3/1/1 stack) so a multi-card neighbour visibly explains its summed
   * contribution (parent RISE-0MWJNF5L10009M29, producer decision Q5/Q6). It is
   * **optional** for backwards compatibility: a record without it (or a
   * hand-built fixture) falls back to {@link strength} as the single figure, so
   * a one-member stack still reads exactly its own strength.
   *
   * Contract pinned test-first by RISE-0MWNDXM4E004XS3G; populated by
   * {@link evaluateSupportBonus} in RISE-0MWJPCUQY001WV1G.
   */
  readonly memberStrengths?: readonly number[];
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
  /**
   * The support the face-off actually applies: the **full summed base
   * strength** of the eligible helpers (parent RISE-0MWKP0SOS003607R AC1).
   *
   * The retired `+2` per-slot cap is gone, so this is exactly
   * {@link totalStrength}. It contributes that many points to the side's total
   * **and** that many points of damage to the opposing side — supporting cards
   * are active participants, not passive modifiers.
   *
   * Invariants (parent AC2): the value is **symmetric** (both sides use this
   * identical arithmetic), **never scores VP by itself** (the winner scores the
   * opposing cards its exchange removed), it removes no card itself (the removal
   * scope is the damage exchange and the flag-gated support sweep,
   * {@link ResolveBoardFaceOffsOptions.supportSweep}), and it never gates a
   * placement.
   */
  readonly bonus: number;
}

/**
 * The **support strength** for a champion at `(side, slotIndex)`: the full sum
 * of the eligible helpers' base strengths (no cap).
 *
 * **Eligibility (parent AC2).** A helper is an **immediately adjacent**
 * (`slotIndex ± 1`) card on the **same side** whose adult window (birth + 20 →
 * death, RISE-0MVXW2HRT000GO5E) overlaps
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
 * **Magnitude (RISE-0MWKP0SOS003607R AC1).** Every contributing helper adds its
 * **full base strength**, so a `3 + 1 + 1` side totals 5 (not the retired 4).
 * The retired `+2` cap and the `ceil(sum / 2)` rounding are gone;
 * {@link SupportBonus.totalStrength} and {@link SupportBonus.bonus} carry the
 * same real sum.
 *
 * **Additive (A2).** The value is reported on its own; it is the only
 * face-off modifier (the retired +1 chronological bonus is gone).
 *
 * **Invariants (parent AC2).** Symmetric (both sides use this identical
 * arithmetic), never scores VP by itself (the winner scores the opposing cards
 * the exchange removed), removes no card itself (the damage exchange and the
 * support sweep decide removals, not the bonus), and never gates a placement.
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
    // strength (a one-member stack contributes exactly its own strength). The
    // read is **moment-exclusive**: a moment never enters the support
    // contribution (RISE-0MWJH85S0002N6J3, invariant RISE-0MVTU0HG7002DZWM),
    // so it sums the authored effective `strength` alone, never through
    // {@link faceOffStackMembers}.
    const neighbourMembers = boardCardsAt(board, side, neighbourIndex);
    helpers.push({
      cardId: neighbour.cardId,
      slotIndex: neighbourIndex,
      strength: stackedMomentExclusiveStrength(neighbourMembers),
      // The same moment-exclusive read, member by member, in stack order
      // (bottom → top), so the read-out and the events log can name each
      // contributing card instead of one summed figure
      // (RISE-0MWJPCUQY001WV1G). The summed `strength` above stays
      // authoritative for the bonus and the totals.
      memberStrengths: neighbourMembers.map(
        (member) =>
          Math.max(0, member.strength - (member.momentStrength ?? 0)),
      ),
    });
  }
  const totalStrength = helpers.reduce((sum, helper) => sum + helper.strength, 0);
  return {
    helpers,
    helperIds: helpers.map((helper) => helper.cardId),
    totalStrength,
    // Every contributing supporter adds its full base strength — no cap, no
    // rounding (RISE-0MWKP0SOS003607R AC1).
    bonus: totalStrength,
  };
}

// ── Support sweep (RISE-0MW0VQ6NL0017E5T) ────────────────────

/**
 * One adjacent-slot supporter stack a face-off **defeat** sweeps.
 *
 * The slot is the supporter's **own** slot (immediately beside the contest), so
 * a consumer removes the stack where it stands rather than at the resolving
 * slot.
 */
export interface SweptSupporterStack {
  /** The side that owns the supporter stack. */
  readonly side: BoardSide;
  /** The slot the swept supporter stack occupies. */
  readonly slotIndex: number;
}

/**
 * The contributing adjacent-slot supporter stacks a face-off **defeat** removes
 * (RISE-0MW3FPLAN003MJ3P, extended to the immediate path by
 * RISE-0MW3FPM1C000N7T6).
 *
 * The rule lives here, once, so the end-of-board resolver
 * ({@link resolveBoardFaceOffs}) and the immediate one
 * ({@link resolveImmediateFaceOffs}) can never disagree about **which**
 * supporters a defeat costs (parent AC5):
 *
 * - a **win** sweeps the **losing** side's supporters;
 * - a **tie** —
 *   sweeps **both** sides' supporters.
 *
 * Only the helpers that actually contributed are named
 * ({@link SupportBonus.helpers}), so an ineligible neighbour, an opponent-side
 * neighbour and an empty slot contribute nothing and stay; the **winner's**
 * supporters always survive because the winning side is never swept. The
 * returned stacks are in support-read-out order (player before adversary on a
 * tie, helpers left → right within a side); each is swept **whole**, because
 * the support read-out sums the stack.
 */
export function sweptSupporterStacks(
  tieEquivalent: boolean,
  loser: BoardSide | null,
  playerSupport: SupportBonus,
  adversarySupport: SupportBonus,
): readonly SweptSupporterStack[] {
  const sweptSides: readonly BoardSide[] = tieEquivalent
    ? ['player', 'adversary']
    : loser === null
      ? []
      : [loser];
  const stacks: SweptSupporterStack[] = [];
  for (const side of sweptSides) {
    const support = side === 'player' ? playerSupport : adversarySupport;
    for (const helper of support.helpers) {
      stacks.push({ side, slotIndex: helper.slotIndex });
    }
  }
  return stacks;
}

// ── Symmetric damage exchange (RISE-0MWKP0SOS003607R) ───────
//
// Parent RISE-0MWJO7YPR008DITC. A contested slot is one **simultaneous**
// exchange: each side deals damage equal to its participating strength — its
// contested champion stack plus its contributing support — to the other, on a
// win and on a loss alike. Incoming damage is absorbed by the opposing
// contested **champion stack first** (weakest member first); only once that
// stack is spent does the remainder spill to the opposing **contributing
// supporters** (weakest first). A member reduced to zero leaves play; a
// survivor keeps the strength the damage left it with, so every later face-off
// reads the reduced figure.
//
// Equal-strength members are chosen with an injected seeded RNG (never
// `Math.random()`), so the same board replays identically (parent AC5). The
// absorption loop lives here, once, so the immediate path, the slot-0 cascade
// and every legacy full-board caller read identical arithmetic (parent AC8).

/**
 * One member that must absorb incoming face-off damage.
 *
 * Both sides absorb now, so every member names its owning {@link BoardSide};
 * {@link FaceOffStackMember} has no side (its slot implies it), so the resolver
 * adds it before calling {@link absorbFaceOffDamage}.
 */
export interface DamageTargetMember {
  /** The member's spirit or adversary id. */
  readonly cardId: string;
  /** The side that owns the member — the side absorbing the damage. */
  readonly side: BoardSide;
  /** The member's effective strength before the damage. */
  readonly strength: number;
  /** The member's position within its stack (`0` = bottom, ascending). */
  readonly stackIndex: number;
}

/**
 * One member the damage touched, in absorption order.
 *
 * `strengthBefore` is the member's effective strength when the damage reached
 * it and `strengthAfter` the remainder (`0` exactly when `removed`). Unlike the
 * retired winner-pays attrition record it carries the member's **slot**,
 * because the spill can reach a contributing supporter in an adjacent slot.
 */
export interface DamageAbsorption {
  /** The absorbed member's spirit or adversary id. */
  readonly cardId: string;
  /** The side that owns the member (the absorbing side). */
  readonly side: BoardSide;
  /** The slot the member occupies — the contested slot or a supporter slot. */
  readonly slotIndex: number;
  /** The member's position within its stack (`0` = bottom, ascending). */
  readonly stackIndex: number;
  /** The member's effective strength as the damage reached it. */
  readonly strengthBefore: number;
  /** The strength left after absorption (`0` when removed). */
  readonly strengthAfter: number;
  /** Whether the member was removed from play (`strengthAfter === 0`). */
  readonly removed: boolean;
}

/**
 * One side's half of a contested slot's simultaneous damage exchange.
 *
 * `dealt` is the side's **participating strength** (its contested champion
 * stack's summed base strength plus every contributing supporter's strength),
 * which is exactly the damage it deals to the opponent. `absorbed` names every
 * member the opposing damage touched, in absorption order, and `discarded` is
 * the damage left once an exhausted side had nothing more to absorb.
 */
export interface SlotSideDamage {
  /** The side's participating strength, dealt as damage to the opponent. */
  readonly dealt: number;
  /** The opposing damage this side absorbed, in absorption order. */
  readonly absorbed: readonly DamageAbsorption[];
  /** Damage left once every participating card was exhausted (discarded). */
  readonly discarded: number;
}

/**
 * The full simultaneous exchange of one contested slot, one entry per side.
 *
 * Both halves are computed **before** either side's removals are applied, so
 * neither side's damage depends on what the other lost — the exchange really
 * is simultaneous. A consumer reads each side's dealt damage and absorbed
 * entries here rather than re-deriving them.
 */
export interface SlotDamageExchange {
  /** The player's exchange: what it dealt and what it absorbed. */
  readonly player: SlotSideDamage;
  /** The adversary's exchange: what it dealt and what it absorbed. */
  readonly adversary: SlotSideDamage;
}

/** A supporter stack a side's damage absorption can spill into. */
export interface DamageSupporterStack {
  /** The side that owns the supporter stack (the absorbing side). */
  readonly side: BoardSide;
  /** The slot the supporter stack occupies (immediately beside the contest). */
  readonly slotIndex: number;
  /** The stack's members, bottom to top, each naming the absorbing side. */
  readonly members: readonly DamageTargetMember[];
}

/**
 * The absorbing side's participating cards: the contested champion stack first,
 * then its contributing supporters.
 */
export interface DamageAbsorptionTarget {
  /** The contested slot's stack, bottom to top. */
  readonly contested: readonly DamageTargetMember[];
  /** The contributing supporter stacks, in support read-out order. */
  readonly supporters: readonly DamageSupporterStack[];
}

/**
 * Apply incoming face-off `damage` to one side's participating cards.
 *
 * The **single** absorption loop of the symmetric exchange: the contested
 * champion stack absorbs first, weakest member first; only if it is reduced to
 * zero does the remainder spill to the contributing supporters, weakest first
 * across every contributing stack. Weakest members that share a strength are
 * chosen in a **random-but-seeded** order from `rng` (never `Math.random()`),
 * so the same seed replays the same choice.
 *
 * Pure and total: the input members are never mutated, and a
 * non-positive/`NaN`/infinite `damage` (or an empty/zero-strength target)
 * absorbs nothing. The returned entries are in the order the damage reached the
 * members, each with its before/after strength and its own slot.
 *
 * @param target        The absorbing side's contested stack and supporters.
 * @param damage        The total damage to absorb (the opposing side's dealt
 *   participating strength in the resolver's own call).
 * @param contestedSlot The slot the contested champion stack occupies.
 * @param rng           The seeded RNG for equal-strength choices (defaults to a
 *   deterministic stream, so the helper is total).
 * @returns The absorbed members in absorption order plus any discarded damage.
 */
export function absorbFaceOffDamage(
  target: DamageAbsorptionTarget,
  damage: number,
  contestedSlot: number,
  rng: () => number = createFaceOffRng(0, 0),
): { absorbed: readonly DamageAbsorption[]; discarded: number } {
  const absorbed: DamageAbsorption[] = [];
  if (!Number.isFinite(damage) || damage <= 0) {
    return { absorbed, discarded: 0 };
  }
  let remaining = Math.trunc(damage);

  // 1. The contested champion stack absorbs first, weakest member first.
  remaining = absorbMembers(
    target.contested.map((member) => ({ member, slotIndex: contestedSlot })),
    remaining,
    rng,
    absorbed,
  );

  // 2. Only an exhausted champion stack lets the remainder spill to the
  //    contributing supporters, weakest first across every contributing stack.
  if (remaining > 0) {
    remaining = absorbMembers(
      target.supporters.flatMap((stack) =>
        stack.members.map((member) => ({ member, slotIndex: stack.slotIndex })),
      ),
      remaining,
      rng,
      absorbed,
    );
  }

  return { absorbed, discarded: Math.max(0, remaining) };
}

/**
 * Absorb `remaining` damage across one ordered list of members, weakest first.
 *
 * One private pass shared by the champion-stack and the supporter-spill steps,
 * so both read identical weakest-first, seeded tie-break semantics. Returns the
 * damage left after the list is exhausted; appends each touched member to
 * `absorbed` in the order the damage reached it.
 */
function absorbMembers(
  entries: readonly { readonly member: DamageTargetMember; readonly slotIndex: number }[],
  remaining: number,
  rng: () => number,
  absorbed: DamageAbsorption[],
): number {
  // The loop works on a private copy: the helper never mutates its input.
  const pending = entries
    .map((entry) => ({
      entry,
      strengthAfter: Math.max(0, Math.trunc(entry.member.strength)),
    }))
    .filter(({ strengthAfter }) => strengthAfter > 0);
  let left = remaining;

  while (left > 0) {
    // Only members with strength left can absorb: a member already at zero has
    // been removed, so the loop stops when the damage outlasts the force
    // instead of consuming the same removed member forever.
    const candidates = pending.filter(({ strengthAfter }) => strengthAfter > 0);
    if (candidates.length === 0) {
      break;
    }
    const weakest = Math.min(...candidates.map(({ strengthAfter }) => strengthAfter));
    const tied = candidates.filter(({ strengthAfter }) => strengthAfter === weakest);
    const chosen = tied[randomIndex(rng, tied.length)]!;
    const strengthBefore = chosen.strengthAfter;
    const taken = Math.min(strengthBefore, left);
    chosen.strengthAfter = strengthBefore - taken;
    left -= taken;
    absorbed.push({
      cardId: chosen.entry.member.cardId,
      side: chosen.entry.member.side,
      slotIndex: chosen.entry.slotIndex,
      stackIndex: chosen.entry.member.stackIndex,
      strengthBefore,
      strengthAfter: chosen.strengthAfter,
      removed: chosen.strengthAfter === 0,
    });
  }

  return left;
}

/**
 * Pick one index in `[0, count)` from an injected RNG, never out of range.
 *
 * A caller-supplied RNG is trusted to honour the `[0, 1)` contract, but a
 * hand-built one may return `1` or `NaN`: clamping keeps the choice total
 * rather than indexing off the end of the candidate list.
 */
function randomIndex(rng: () => number, count: number): number {
  if (count <= 1) {
    return 0;
  }
  const value = rng();
  const scaled = Number.isFinite(value) ? Math.floor(value * count) : 0;
  return Math.min(count - 1, Math.max(0, scaled));
}

/**
 * Build the static absorbing target for one side of a contested slot.
 *
 * The contested stack first, then the side's contributing supporter stacks, so
 * {@link absorbFaceOffDamage} reads the champion-first order (parent AC3).
 */
function damageTargetFor(
  board: LoopBoard,
  side: BoardSide,
  slotIndex: number,
  support: SupportBonus,
): DamageAbsorptionTarget {
  const contested = faceOffStackMembers(board, side, slotIndex).map((member) => ({
    ...member,
    side,
  }));
  const supporters = support.helpers.map((helper) => ({
    side,
    slotIndex: helper.slotIndex,
    members: faceOffStackMembers(board, side, helper.slotIndex).map((member) => ({
      ...member,
      side,
    })),
  }));
  return { contested, supporters };
}

/**
 * Options for {@link resolveBoardFaceOffs}.
 *
 * Every field is optional so existing callers keep their behaviour: the
 * support-sweep flag defaults to its build-time resolver
 * ({@link getFaceOffSupportSweep}) and the RNG to a slot-derived deterministic
 * stream. A caller that wants a session-seeded replay passes
 * `rng: createFaceOffRng(state.seed, slotIndex, step)`.
 */
export interface ResolveBoardFaceOffsOptions {
  /**
   * Override for {@link FACE_OFF_VP_PER_STRENGTH} — **measurement-only**
   * scaffolding (RISE-0MWXFK94X0035KEA child 2). The shipped game always awards
   * the constant; a balance sweep may probe another rate to search the retune
   * frontier without editing the constant. Omitted means the shipped constant,
   * so an ordinary caller is byte-identical.
   */
  readonly faceOffVpPerStrength?: number;
  /**
   * Whether the **support-sweep** ruleset applies: when a side loses or ties a
   * slot, the adjacent-slot supporters that contributed its support bonus leave
   * with the champion's stack (RISE-0MW3FPLAN003MJ3P). Defaults to the
   * build-time flag ({@link getFaceOffSupportSweep}), so an ordinary caller
   * inherits the build's ruleset; an explicit `false` is the test/tool override
   * that pins the legacy removal scope (a face-off removes only the contested
   * slot's cards, so a supporting neighbour is never removed).
   *
   * The sweep widens **which cards** leave on a defeat; the symmetric damage
   * exchange decides what the damage itself removes. Both may remove a
   * contributing supporter, and the resolver records it exactly once.
   */
  readonly supportSweep?: boolean;
  /**
   * The seeded RNG used for equal-strength tie-breaks. Defaults to
   * `createFaceOffRng(0, slotIndex)` — deterministic from the slot, so the same
   * board always resolves identically. Consulted when two members share the
   * weakest strength during the damage exchange.
   */
  readonly rng?: () => number;
}

// ── Ordered placement (RISE-0MVLFNI8I004PK1B) ────────────────────
// The predicate itself lives in {@link ./TheRisingOrdering} and is
// re-exported above; `canPlaceFromHand` is its rules-layer entry point.

/**
 * A single resolved slot battle: totals, the winner and the VP delta.
 *
 * `winner` is the side whose **stack** survives the slot; `loserCardId` names
 * the losing stack's representative member (its latest-dying card). On an
 * **exact-strength tie** there is **no winner and no loser**: both stacks leave
 * the slot (a mutual destruction), neither side scores, and the slot feeds no
 * winning death year (RISE-0MVRMI7GR006QH44).
 *
 * **Stacks (RISE-0MVSRUDWZ001OST1).** Each side exposes its **stack
 * membership** ({@link playerMembers} / {@link adversaryMembers}) and its
 * **summed base strength** ({@link playerBaseStrength} /
 * {@link adversaryBaseStrength}) as well as the resulting totals, so the
 * renderer, transcript and tests read one authoritative source instead of
 * re-summing the board. Support is read **once per adjacent stack**.
 *
 * Each side's {@link SupportBonus} is the authoritative per-slot support
 * read-out (parent AC5): helper card ids, each helper stack's summed base
 * strength and the resulting full-strength contribution — so the renderer, the
 * transcript, the adversary policy and tests all read the same ids, strengths
 * and bonus.
 *
 * The totals are `summed base strength + support bonus` (parent AC1/AC3); the
 * retired +1 chronological bonus is gone, so support is the only modifier.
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
  /** The player's support: eligible helpers, their base strengths and the bonus. */
  readonly playerSupport: SupportBonus;
  /** The adversary's support: eligible helpers, their base strengths and the bonus. */
  readonly adversarySupport: SupportBonus;
  readonly playerTotal: number;
  readonly adversaryTotal: number;
  readonly tie: boolean;
  /** The three-state result: the winning side, or `'tie'` when both totals are equal. */
  readonly outcome: 'player' | 'adversary' | 'tie';
  /**
   * The winning side, or `null` on a **tie** — a tied slot has no winner and
   * removes both stacks (RISE-0MVRMI7GR006QH44).
   */
  readonly winner: BoardSide | null;
  /**
   * The losing side, or `null` on a **tie** — a tied slot has no loser (both
   * sides' stacks leave).
   */
  readonly loser: BoardSide | null;
  /** The losing **stack**'s representative member id, or `null` on a tie. */
  readonly loserCardId: string | null;
  /**
   * Every card id **this slot** removed.
   *
   * Under the symmetric damage exchange a card leaves play exactly when the
   * damage took it to zero: the contested stacks and the contributing supporter
   * stacks of **either** side can lose members, and a supporter leaves
   * individually rather than as a whole stack. An exact-strength **tie** is a
   * mutual destruction, so it removes both contested stacks wholesale.
   *
   * **Support sweep (RISE-0MW3FPLAN003MJ3P).** With the ruleset on, the swept
   * side's contributing supporters also leave — every member of each helper
   * **stack** — so the record names the whole force the contest cost. A card is
   * listed **exactly once** across the resolution: a helper stack that is itself
   * a resolved losing stack stays where it was first recorded (see
   * {@link BoardFaceOffResolution.removedCardIds}).
   */
  readonly removedCardIds: readonly string[];
  /**
   * The winning side's victory points from **this slot** (0 on a tie, and 0 on
   * a **mutual wipe**) — {@link SlotFaceOff.vpBasisCardIds} ×
   * {@link FACE_OFF_VP_PER_STRENGTH}.
   *
   * Damage-based (RISE-0MWKP0U1U008KN6T AC1/AC2): the winner scores what the
   * exchange actually destroyed. Only the side that won the total comparison
   * scores — the losing side always scores nothing — and when the exchange also
   * destroyed the winning side's own contested stack (a **mutual wipe**, Q8)
   * neither side scores. Slot 0 scores exactly like every other slot: the
   * legacy own-stack both-card award is retired (Q9/AC4).
   */
  readonly playerVp: number;
  /** The adversary's victory points from **this slot** (see {@link playerVp}). */
  readonly adversaryVp: number;
  /**
   * The ids of the opposing cards whose **base strengths** produced this slot's
   * VP award (RISE-0MWKP0U1U008KN6T AC5): the losing side's champion/support
   * members the exchange removed, plus its contributing supporters the support
   * sweep removed. Empty when the slot scores nothing (a tie, a mutual wipe or
   * a loss), so the record never implies a basis for a zero award. A subset of
   * {@link removedCardIds} — the removals on the losing side only. Always
   * populated by the resolver; optional so a record written before the
   * damage-based award still type-checks.
   */
  readonly vpBasisCardIds?: readonly string[];
  /**
   * The summed **base strength** of the player's cards this slot's exchange
   * removed — its contested members the damage took to zero, every contributing
   * supporter the damage removed, and any swept supporter stack on a defeat or
   * a tie (RISE-0MWKP0VFI00569W9 AC3).
   *
   * Exposed so a consumer that prices a contest's removals (the adversary
   * policy's denial/vp terms) reads the same figures the resolver already
   * recorded instead of re-summing card strengths itself. The value is the
   * counterpart of {@link playerVp}'s basis on the other side of the exchange.
   */
  readonly playerRemovedStrength: number;
  /**
   * The summed **base strength** of the adversary's cards this slot's exchange
   * removed (see {@link playerRemovedStrength}).
   */
  readonly adversaryRemovedStrength: number;
  /**
   * The slot's **simultaneous damage exchange** (parent AC2/AC4): each side's
   * participating strength (dealt damage) and every member the opposing damage
   * touched, in absorption order, plus any discarded remainder.
   *
   * Both halves are computed before either side's removals are applied, so a
   * consumer reads the exchange here instead of re-deriving it. An exact tie is
   * a mutual destruction with no exchange, so both halves report `dealt: 0`
   * and no absorptions.
   */
  readonly exchange: SlotDamageExchange;
}

/**
 * Resolve one slot of a shared board with the shared face-off arithmetic.
 *
 * Historically this resolved a **full** board at once for the retired
 * board-end pipeline; it is now the arithmetic the immediate path composes for
 * the slot a placement just contested ({@link resolveImmediateSlot}), so the
 * two can never drift. A caller may still pass a full board — every contested
 * slot resolves.
 */
export interface BoardFaceOffResolution {
  /** Every slot's battle, in slot order. */
  readonly faceOffs: readonly SlotFaceOff[];
  /**
   * The winning side of each **resolved** slot, positionally: every contesting
   * slot pushes exactly one entry, so a **tied** slot holds `null` at its own
   * index and never shifts a later winner off its position. A void slot
   * resolves no battle and contributes no entry, exactly as before.
   */
  readonly winners: readonly (BoardSide | null)[];
  /**
   * The death year of each resolved slot's winning card, in slot order. A
   * **tied** slot contributes nothing — a tie has no winning card (D1), so it
   * neither advances the clock nor gives the sweep a basis.
   */
  readonly winningDeathYears: readonly number[];
  /**
   * The ids of every card removed after the resolution.
   *
   * Under the symmetric damage exchange a card leaves play exactly when the
   * damage took it to zero — on **either** side and in a contributing supporter
   * stack as well as the contested slot — and an exact-strength tie removes both
   * contested stacks wholesale.
   *
   * **Support sweep (RISE-0MW3FPLAN003MJ3P).** With the ruleset on, the swept
   * side's contributing supporters (every member of each helper stack) are
   * included too: the loser's helpers on a win, and **both** sides' helpers on
   * a tie. Every id appears **exactly once**: a card recorded as its own slot's
   * removal is never re-added when an adjacent slot also reads it as a helper,
   * and slots are visited left → right, so the earlier slot owns the entry.
   */
  readonly removedCardIds: readonly string[];
  /** The player's total VP delta from all slots. */
  readonly playerVpGained: number;
  /** The adversary's total VP delta from all slots. */
  readonly adversaryVpGained: number;
  /**
   * The slots left **void** because some member pair of the two facing stacks
   * could never have coexisted (`BoardCard.birthYear` adult windows disjoint).
   *
   * A void slot has no battle, awards no victory points to either side and
   * removes neither **stack** — a defensive net for a legacy save or
   * hand-built board that predates the symmetric coexistence rule
   * (RISE-0MVLFQGU7002K8KY, widened across stacks by RISE-0MVSRUDWZ001OST1).
   * The slots still feed neither the winners nor the winning death years.
   */
  readonly voidedSlots: readonly number[];
  /**
   * The slots whose battle ended in an exact-strength **tie**: both stacks
   * removed, no winner, no VP and no winning death year (symmetric with
   * {@link BoardFaceOffResolution.voidedSlots} — neither feeds the winners nor
   * the death years).
   */
  readonly tiedSlots: readonly number[];
  /**
   * The board after removal of every card the exchange took to zero (and — with
   * the support-sweep ruleset on — the swept side's contributing supporter
   * stacks), carrying each survivor at its **reduced** effective strength.
   */
  readonly swept: LoopBoard;
}

/**
 * Resolve the contested slots of a shared board.
 *
 * The immediate path ({@link resolveImmediateSlot}) calls this for the single
 * contested slot a placement formed; passing a **full** board resolves every
 * slot, which is what the retired board-end pipeline used to do.
 *
 * Per slot: total strength = the side's **summed base strength** + the **full**
 * summed support strength ({@link evaluateSupportBonus}, RISE-0MWKP0SOS003607R
 * AC1); the **higher total wins**; the winner's side scores the **summed base
 * strength of the opposing cards the exchange actually removed** (champion +
 * support), at {@link FACE_OFF_VP_PER_STRENGTH} per point
 * (RISE-0MWKP0U1U008KN6T AC1). An **exact-strength tie** is a mutual
 * destruction: **both** stacks are removed, neither side scores and the slot
 * contributes no winning death year ({@link BoardFaceOffResolution.tiedSlots},
 * RISE-0MVRMI7GR006QH44). A **mutual wipe** — the exchange destroyed the
 * winning side's own contested stack too — scores nothing either (AC2/Q8); slot
 * 0 scores exactly like every other slot, with no own-stack award (AC4/Q9).
 * Produces an inspectable per-slot record carrying each side's stack membership,
 * summed base strength, {@link SupportBonus} and damage exchange.
 *
 * **Symmetric damage exchange (RISE-0MWKP0SOS003607R AC2/AC3/AC4).** A contested
 * slot is one simultaneous exchange: each side deals damage equal to its
 * participating strength (contested champion stack + contributing support) to
 * the opponent, **whether it won or lost** the total comparison. The opposing
 * damage is absorbed by the contested champion stack first (weakest member
 * first), then — only once that stack is spent — by the contributing supporters
 * (weakest first). A member the damage takes to zero leaves play (a supporter
 * individually, not as a whole stack); a survivor keeps the strength the damage
 * left it with, so `swept` carries the reduced figure. The loop above is the
 * one {@link absorbFaceOffDamage}. Equal-strength choices draw from
 * `options.rng`, so the same board replays identically (AC5).
 *
 * **Ties.** An exact-strength tie stays a mutual destruction rather than an
 * exchange: both contested stacks leave, no exchange is reported and neither
 * side scores.
 *
 * The immediate path ({@link resolveImmediateSlot}) reuses this function for
 * the contested slot, so the arithmetic is identical across the resolution
 * paths (parent A3).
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
 *
 * **Support sweep (RISE-0MW3FPLAN003MJ3P).** When the support-sweep ruleset
 * applies (`options.supportSweep`, defaulting to the build-time flag) a defeat
 * costs the side its whole involvement: the contributing adjacent-slot
 * supporters of every **swept** side — the loser on a win, both sides on a tie
 * — are added to the removal record and to `swept`, a helper **stack** whole.
 * Only the supporters that actually contributed ({@link SupportBonus.helpers})
 * are swept: an ineligible neighbour, an opponent-side neighbour and an empty
 * slot contribute nothing and stay. The winner's supporters are only removed by
 * damage. A card is recorded exactly once, so a supporter the exchange already
 * removed is never swept twice.
 */
export function resolveBoardFaceOffs(
  board: LoopBoard,
  options: ResolveBoardFaceOffsOptions = {},
): BoardFaceOffResolution {
  const supportSweepEnabled = options.supportSweep ?? getFaceOffSupportSweep();
  // The VP rate is the shipped constant unless a sweep asks for a candidate
  // rate (RISE-0MWXFK94X0035KEA child 2). The state machine's VP amounts are
  // integers (`isVpAmount`), so an overridden rate is rounded to the nearest
  // whole VP per award; the shipped rate (1) is already integral, so an
  // ordinary call is unchanged. Without the rounding a fractional candidate
  // rate would make the fold reject the transition and the match would measure
  // nothing (RISE-0MWXFK94X0035KEA child 3).
  const vpAward = (strength: number): number =>
    options.faceOffVpPerStrength === undefined
      ? strength * FACE_OFF_VP_PER_STRENGTH
      : Math.round(strength * options.faceOffVpPerStrength);
  const faceOffs: SlotFaceOff[] = [];
  const winners: (BoardSide | null)[] = [];
  const winningDeathYears: number[] = [];
  const removedCardKeys = new Set<string>();
  const removedCardIds: string[] = [];
  const voidedSlots: number[] = [];
  const tiedSlots: number[] = [];
  // Surviving members whose effective strength the exchange lowered, keyed the
  // same way as `removedCardKeys` so a same-id card elsewhere is never touched.
  const damagedStrength = new Map<string, number>();
  /**
   * One slot's removal accumulator: the ids it removed (in absorption order)
   * and, **per side**, the summed base strength those removals were worth and
   * the ids that produced it — the damage-based VP basis
   * (RISE-0MWKP0U1U008KN6T AC1/AC5).
   */
  const emptySlotRemovals = (): {
    ids: string[];
    strength: Record<BoardSide, number>;
    basis: Record<BoardSide, string[]>;
  } => ({
    ids: [],
    strength: { player: 0, adversary: 0 },
    basis: { player: [], adversary: [] },
  });
  /**
   * Record one card's removal **exactly once** across the whole resolution.
   *
   * The key is `side:slot:cardId:stackIndex`, so a same-id card on the other
   * side (or elsewhere on the board) is never touched. The guard is what makes
   * the support sweep and the damage removal compose: a helper stack that is
   * itself a resolved slot has already been recorded by its own slot, and a
   * stack swept as a supporter must not be recorded again when its own slot
   * resolves later (slots are visited left → right, so the earlier slot owns
   * the entry).
   *
   * `cardStrength` is the member's **base strength** at this face-off — the
   * figure the damage-based VP award sums (AC1). A member may be reached only
   * once, so its strength is never counted twice.
   */
  const recordRemoval = (
    side: BoardSide,
    cardSlot: number,
    cardId: string,
    stackIndex: number,
    cardStrength: number,
    slotRecord: { ids: string[]; strength: Record<BoardSide, number>; basis: Record<BoardSide, string[]> } | null,
  ): void => {
    const key = `${side}:${cardSlot}:${cardId}:${stackIndex}`;
    if (removedCardKeys.has(key)) {
      return;
    }
    removedCardKeys.add(key);
    removedCardIds.push(cardId);
    if (slotRecord !== null) {
      slotRecord.ids.push(cardId);
      slotRecord.strength[side] += cardStrength;
      slotRecord.basis[side].push(cardId);
    }
  };
  /** `side:slot:cardId:stackIndex` — the identity of one board member. */
  const memberKey = (
    side: BoardSide,
    slot: number,
    cardId: string,
    stackIndex: number,
  ): string => `${side}:${slot}:${cardId}:${stackIndex}`;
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
    // latest member death year a stack reports as its timeline year.
    const player = boardCardAt(board, 'player', slot);
    const adversary = boardCardAt(board, 'adversary', slot);
    if (!player || !adversary) {
      continue;
    }
    const playerMembers = faceOffStackMembers(board, 'player', slot);
    const adversaryMembers = faceOffStackMembers(board, 'adversary', slot);
    const playerBaseStrength = stackedBaseStrength(playerMembers);
    const adversaryBaseStrength = stackedBaseStrength(adversaryMembers);
    // One support read-out **per stack**, never per member — every contributing
    // supporter now adds its **full** base strength (AC1).
    const playerSupport = evaluateSupportBonus(board, 'player', slot);
    const adversarySupport = evaluateSupportBonus(board, 'adversary', slot);
    const playerTotal = playerBaseStrength + playerSupport.bonus;
    const adversaryTotal = adversaryBaseStrength + adversarySupport.bonus;
    const tie = playerTotal === adversaryTotal;
    // Three-way outcome (RISE-0MVRMI7GR006QH44): the higher total wins, and an
    // exact tie has **no winner** — both stacks leave and nobody scores.
    const successor: BoardSide | null = tie
      ? null
      : playerTotal > adversaryTotal
        ? 'player'
        : 'adversary';
    const loser: BoardSide | null = tie
      ? null
      : successor === 'player'
        ? 'adversary'
        : 'player';

    // The slot's own removals, in absorption order (a tie removes the stacks in
    // member order instead).
    const slotRemovals = emptySlotRemovals();
    // The simultaneous exchange: both halves are computed from the **pre-damage**
    // totals before either side's removals are applied (AC2/AC4).
    let playerDamage: SlotSideDamage = { dealt: 0, absorbed: [], discarded: 0 };
    let adversaryDamage: SlotSideDamage = { dealt: 0, absorbed: [], discarded: 0 };

    if (tie) {
      tiedSlots.push(slot);
      // An exact tie is a mutual destruction: both contested stacks leave
      // wholesale (RISE-0MVRMI7GR006QH44). No exchange is reported.
      for (const [side, members] of [
        ['player', playerMembers],
        ['adversary', adversaryMembers],
      ] as const) {
        for (const member of members) {
          recordRemoval(side, slot, member.cardId, member.stackIndex, member.strength, slotRemovals);
        }
      }
    } else {
      // The defeated side's contested stack still leaves play whole (the
      // defeat rule), so it is recorded first, exactly as the pre-exchange
      // record did. The symmetric exchange then decides which **winning**
      // members — and which supporters — the damage also removes (parent
      // RISE-0MWKP0SOS003607R AC2/AC3).
      const losingMembers = loser === 'player' ? playerMembers : adversaryMembers;
      const losingSide: BoardSide = loser === 'player' ? 'player' : 'adversary';
      for (const member of losingMembers) {
        recordRemoval(
          losingSide,
          slot,
          member.cardId,
          member.stackIndex,
          member.strength,
          slotRemovals,
        );
      }
      // Each side absorbs the opposing side's **dealt** damage — the opposing
      // participating strength — champion stack first, then supporters. One RNG
      // stream per slot keeps the seeded equal-strength choice deterministic.
      const rng = options.rng ?? createFaceOffRng(0, slot);
      const playerAbsorption = absorbFaceOffDamage(
        damageTargetFor(board, 'player', slot, playerSupport),
        adversaryTotal,
        slot,
        rng,
      );
      const adversaryAbsorption = absorbFaceOffDamage(
        damageTargetFor(board, 'adversary', slot, adversarySupport),
        playerTotal,
        slot,
        rng,
      );
      playerDamage = {
        dealt: playerTotal,
        absorbed: playerAbsorption.absorbed,
        discarded: playerAbsorption.discarded,
      };
      adversaryDamage = {
        dealt: adversaryTotal,
        absorbed: adversaryAbsorption.absorbed,
        discarded: adversaryAbsorption.discarded,
      };
      for (const entry of [...playerAbsorption.absorbed, ...adversaryAbsorption.absorbed]) {
        if (entry.removed) {
          recordRemoval(
            entry.side,
            entry.slotIndex,
            entry.cardId,
            entry.stackIndex,
            entry.strengthBefore,
            slotRemovals,
          );
        } else if (!(entry.side === losingSide && entry.slotIndex === slot)) {
          // A defeated contested member leaves whole above; only the winning
          // survivors (and any supporter survivor) keep a reduced strength.
          damagedStrength.set(
            memberKey(entry.side, entry.slotIndex, entry.cardId, entry.stackIndex),
            entry.strengthAfter,
          );
        }
      }
    }

    // Support sweep (RISE-0MW3FPLAN003MJ3P): the contributing adjacent-slot
    // supporters of every **swept** side leave with their champion — the
    // loser's on a win, both sides' on a tie. Only the helpers that actually
    // contributed are read, so an ineligible neighbour, an opponent-side
    // neighbour and an empty slot contribute nothing and stay; the winner's
    // helpers are only removed by damage. Each helper **stack** is swept whole,
    // because the support read-out sums the stack. `recordRemoval` de-duplicates,
    // so a supporter the exchange already removed is never removed twice.
    if (supportSweepEnabled) {
      for (const {
        side: sweptSide,
        slotIndex: helperSlot,
      } of sweptSupporterStacks(tie, loser, playerSupport, adversarySupport)) {
        for (const member of faceOffStackMembers(board, sweptSide, helperSlot)) {
          recordRemoval(
            sweptSide,
            helperSlot,
            member.cardId,
            member.stackIndex,
            member.strength,
            slotRemovals,
          );
        }
      }
    }

    // Damage-based victory points (RISE-0MWKP0U1U008KN6T AC1/AC2): the winning
    // side scores what the exchange **actually removed** on the opposing side —
    // the whole losing stack plus any supporter the damage or the sweep took —
    // at FACE_OFF_VP_PER_STRENGTH. A tie scores nothing, and a **mutual wipe**
    // (the exchange destroyed the winning side's own contested stack too, Q8)
    // scores nothing either. The loser never scores: only the total-comparison
    // winner has a VP award at all. Slot 0 is identical — no own-stack award
    // (Q9/AC4).
    const winnerMembers =
      successor === 'player'
        ? playerMembers
        : successor === 'adversary'
          ? adversaryMembers
          : [];
    let winnerStackWiped = false;
    if (successor !== null) {
      winnerStackWiped = winnerMembers.every((member) =>
        removedCardKeys.has(memberKey(successor, slot, member.cardId, member.stackIndex)));
    }
    const vpBasisCardIds: readonly string[] =
      successor === null || winnerStackWiped
        ? []
        : slotRemovals.basis[successor === 'player' ? 'adversary' : 'player'];
    const playerVp =
      successor === 'player' && !winnerStackWiped
        ? vpAward(slotRemovals.strength.adversary)
        : 0;
    const adversaryVp =
      successor === 'adversary' && !winnerStackWiped
        ? vpAward(slotRemovals.strength.player)
        : 0;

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
      playerSupport,
      adversarySupport,
      playerTotal,
      adversaryTotal,
      tie,
      outcome: successor ?? 'tie',
      winner: successor,
      loser,
      loserCardId:
        successor === 'player' ? adversary.cardId : successor === 'adversary' ? player.cardId : null,
      removedCardIds: slotRemovals.ids,
      playerVp,
      adversaryVp,
      vpBasisCardIds,
      playerRemovedStrength: slotRemovals.strength.player,
      adversaryRemovedStrength: slotRemovals.strength.adversary,
      exchange: { player: playerDamage, adversary: adversaryDamage },
    });
    // Positional: a tied slot pushes `null` at its own index.
    winners.push(successor);
    // A tie has no winning card, so it contributes no death year (D1).
    if (successor !== null) {
      winningDeathYears.push(successor === 'player' ? player.deathYear : adversary.deathYear);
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
    tiedSlots,
    swept: {
      cards: board.cards
        .filter(
          (card) =>
            !removedCardKeys.has(
              `${card.side}:${card.slotIndex}:${card.cardId}:${card.stackIndex}`,
            ),
        )
        .map((card) => {
          const strengthAfter = damagedStrength.get(
            `${card.side}:${card.slotIndex}:${card.cardId}:${card.stackIndex}`,
          );
          return strengthAfter === undefined ? card : { ...card, strength: strengthAfter };
        }),
    },
  };
}

// ── Immediate face-off + slot-0 conveyor shift (progressiveFaceOff) ──
//
// Parent RISE-0MVLFZZDM006YXPI AC2/AC3. Under the **`progressiveFaceOff`**
// progression mechanic a contested slot resolves the **moment** both sides
// occupy it — there is no end-of-board resolution and no grace turn. This
// section is the pure, renderer-free resolver the turn controller drives;
// `resolveBoardFaceOffs` supplies its arithmetic, so the two never drift.
//
// Two rules compose here:
//
// 1. **Immediate face-off** — the just-completed placement's contested slot
//    resolves with the existing arithmetic (summed base strength + the
//    supporting-actors bonus, higher total wins, the losing **stack** leaves
//    whole, the winner scores the summed base strength of the opposing cards
//    the exchange actually removed). An **exact-strength tie** removes **both**
//    stacks and scores nothing (RISE-0MVRMI9F0007HXBW); a **mutual wipe** also
//    scores nothing (RISE-0MWKP0U1U008KN6T AC2).
// 2. **Slot-0 conveyor shift** — when the resolving slot is **slot 0** and
//    neither contested side survives the exchange, **both** slot-0 stacks are
//    removed and the remaining cards shift towards the present by the whole
//    leading gap (the lowest occupied slot becomes slot 0, so slot 4 empties).
//    The legacy own-stack (both-card) VP award is **retired** (Q9/AC4): slot 0
//    scores the identical damage-based award as every other slot. A slot-0
//    winner the exchange leaves **alive** holds slot 0 at its (possibly
//    reduced) strength, nothing shifts, and the cascade terminates because slot
//    0 stays occupied (RISE-0MW6MIT3K006ODLN).
//    If the shift re-contests slot 0 the resolution cascades in the same call
//    (intake Q9 A) until slot 0 is uncontested or empty.

/** A just-completed placement that triggers immediate resolution. */
export interface ImmediatePlacement {
  /**
   * The side that made the placement.
   *
   * **Decision: declared but deliberately never read**
   * (RISE-0MWMRBQCM008VZC6). The immediate resolution is **side-agnostic**: it
   * reads only {@link slotIndex}, because the board it is given already carries
   * the placement and which side struck first cannot change the arithmetic. The
   * only side-dependent fact is the **recorded** `direction`
   * (`'player-play'` / `'adversary-play'`), which the caller supplies to the
   * transcript/fold rather than this helper deriving it. The initiator parity
   * matrix in `tests/the-rising/TheRisingImmediateResolution.test.ts` pins
   * that, so no branch may start reading this field by accident.
   */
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
 * How resolved cards leave the board under an immediate mechanic
 * (RISE-0MWXFK94X0035KEA child 2).
 *
 * - `winner-deck` — the retired `instantFaceOff` policy, retained for the
 *   measurement-only disposal path: the loser goes to its owner's discard pile
 *   and the winner to the bottom of its owner's draw deck (so it can be drawn
 *   and replayed);
 * - `winner-stays` — the shipped `progressiveFaceOff` policy: only the losing
 *   card leaves, the winner keeps the slot;
 * - `both-discard` — a measurement-only candidate: every resolved card goes to
 *   its owner's discard pile, so a winner cannot return from the deck bottom.
 *
 * The shipped mechanics keep their own policy; the sweep override exists so a
 * retune can measure a candidate disposal rule before it ships.
 */
export type FaceOffDisposalPolicy = 'winner-deck' | 'winner-stays' | 'both-discard';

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
 * `instantFaceOff` every member of both stacks is disposed of per card. A
 * slot-0 winner the damage exchange leaves **alive** is the exception: only the
 * losing stack leaves and the winner stays at slot 0 (RISE-0MW6MIT3K006ODLN).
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
  /** The player's support: eligible helpers, their base strengths and the bonus (parent AC5). */
  readonly playerSupport: SupportBonus;
  /** The adversary's support: eligible helpers, their base strengths and the bonus (parent AC5). */
  readonly adversarySupport: SupportBonus;
  /** The player's total strength (summed base + support). */
  readonly playerTotal: number;
  /** The adversary's total strength (summed base + support). */
  readonly adversaryTotal: number;
  /** Whether the battle was a tie — both stacks leave and nobody scores. */
  readonly tie: boolean;
  /**
   * The three-state result: the winning side, or `'tie'` when both totals are
   * exactly equal (RISE-0MVRMI9F0007HXBW).
   */
  readonly outcome: 'player' | 'adversary' | 'tie';
  /** The winning side, or `null` on a **tie** (there is no winner to animate). */
  readonly winner: BoardSide | null;
  /** The losing side, or `null` on a **tie** (both sides' stacks leave). */
  readonly loser: BoardSide | null;
  /** The losing **stack**'s representative member id, or `null` on a tie. */
  readonly loserCardId: string | null;
  /**
   * Victory points the player gains this step — the shared resolver's
   * damage-based award, verbatim (RISE-0MWKP0U1U008KN6T AC1). `0` when the
   * player did not win the total comparison, on a tie, and on a **mutual
   * wipe** (the step also destroyed the player's own contested stack, Q8).
   */
  readonly playerVp: number;
  /** Victory points the adversary gains this step (see {@link playerVp}). */
  readonly adversaryVp: number;
  /**
   * The ids of the opposing cards whose base strengths produced this step's VP
   * award (RISE-0MWKP0U1U008KN6T AC5) — copied from the shared resolver, empty
   * when the step scores nothing. A subset of {@link removedCardIds} (the
   * losing side's removals). Always populated by the resolver.
   */
  readonly vpBasisCardIds?: readonly string[];
  /**
   * The summed **base strength** of the player's cards this step's exchange
   * removed, copied from the shared resolver's slot record
   * (RISE-0MWKP0VFI00569W9 AC3). Exposed so a consumer pricing the exchange's
   * removals reads the same figures the resolver recorded. Optional so a step
   * fixture written before the field still type-checks.
   */
  readonly playerRemovedStrength?: number;
  /** The summed **base strength** of the adversary's cards this step's exchange
   * removed (see {@link playerRemovedStrength}). */
  readonly adversaryRemovedStrength?: number;
  /**
   * **Retired** (Q9/AC4): the legacy slot-0 both-card own-stack award no longer
   * exists, so this is always `false`. Kept so a consumer written against the
   * old record shape reads a falsy flag rather than a missing field; no
   * `both-card-vp` event is ever emitted.
   */
  readonly bothCardVp: boolean;
  /**
   * **Retired** (Q9/AC4): the own-stack award this guided is gone, so this is
   * always `0`. Slot 0 uses the identical damage-based VP rule as every other
   * slot.
   */
  readonly ownStrengthVp: number;
  /** Every card id removed from the board this step: every member the damage
   * took to zero (on **either** side, in the contested slot or a contributing
   * supporter slot), both contested stacks on a tie or a slot-0 shift, and —
   * with the support-sweep ruleset on — every member of the swept side(s)'
   * contributing adjacent-slot supporter stacks. Exactly once per card, and the
   * step's `next` board no longer holds any of them. */
  readonly removedCardIds: readonly string[];
  /** The per-card disposal destinations this step records under the disposing
   * mechanic (`instantFaceOff`): each removed card carries the destination its
   * side would have had (winning side → deck, losing side and a tie → discard),
   * so a supporter the damage removed leaves exactly as its champion would.
   * Empty under the shipped mechanics. */
  readonly disposals: readonly CardDisposal[];
  /**
   * The members whose strength this step's damage exchange lowered but did not
   * remove, on **either** side, in the contested slot or a contributing
   * supporter slot.
   *
   * Absent when no surviving member lost strength, so a damage-free step folds
   * exactly as before. Members the damage removed are **not** listed:
   * `removedCardIds` already names them. Each entry is what the `resolve-slot`
   * fold persists on the board placement (as `strengthReduction`), which is what
   * makes the reduced strength survive into every later face-off.
   */
  readonly strengthReductions?: readonly StackStrengthReduction[];
  /**
   * The step's **simultaneous damage exchange**, copied verbatim from the shared
   * resolver's {@link SlotFaceOff.exchange}, so the immediate per-slot path, the
   * slot-0 both-card/shift cascade and any legacy full-board caller report the
   * **same** damage for the same stacks (parent AC6) — the step never re-derives
   * it. Both halves report `dealt: 0` and no absorptions on an exact tie.
   */
  readonly exchange: SlotDamageExchange;
  /** Whether the timeline shifted towards the present after this step — always
   * by the whole leading gap, so the surviving row re-opens at slot 0
   * (RISE-0MW0VSK2Z0082YMF). */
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

/**
 * One surviving member's strength reduction from this step's damage
 * (RISE-0MVXY8I670004VOV).
 *
 * A structural mirror of the state layer's `StackMemberReduction`: the state
 * module cannot import the rules layer (a cycle), so the shape is declared
 * there too and this record satisfies it structurally. It is the
 * **persistence-facing** view of a {@link DamageAbsorption}: the members the
 * damage did **not** remove, with the effective strength they fought at
 * (`strengthBefore`) and the strength they keep (`strengthAfter`), so the
 * `resolve-slot` fold can store `strengthBefore − strengthAfter` on the board
 * placement and every later face-off reads the reduced strength. A member
 * reduced to zero is removed from play instead and never appears here — the
 * removal fields already express it.
 */
export interface StackStrengthReduction {
  /** The absorbed member's spirit or adversary id. */
  readonly cardId: string;
  /** The side that owns the member (the absorbing side). */
  readonly side: BoardSide;
  /**
   * The slot the reduced member occupies. Omitted for a reduction at the
   * resolving slot (the legacy shape); present for a reduction in an adjacent
   * supporter slot. The `resolve-slot` fold defaults an absent value to the
   * resolving slot.
   */
  readonly slotIndex?: number;
  /** The member's position within its stack (`0` = bottom, ascending). */
  readonly stackIndex: number;
  /** The member's effective strength as the damage reached it. */
  readonly strengthBefore: number;
  /** The strength left after absorption (`> 0`; a removed member is not reported). */
  readonly strengthAfter: number;
}

/**
 * Write the exchange's partial absorbances onto a board's surviving members.
 *
 * The shared resolver already removes every member reduced to zero, so this only
 * lowers the strength of survivors that absorbed a **partial** amount. Members
 * are matched by side, slot, card id and stack position, so a same-id card
 * elsewhere on the board (or on the other side) is never touched, and a
 * supporter in an adjacent slot is reduced where it stands.
 *
 * Pure: returns the input array itself when nothing was absorbed, otherwise a
 * fresh array with the damaged members copied.
 */
function withDamageAbsorption(
  cards: readonly BoardCard[],
  absorbed: readonly DamageAbsorption[],
): readonly BoardCard[] {
  const reduced = new Map<string, number>();
  for (const entry of absorbed) {
    if (entry.removed) {
      continue;
    }
    reduced.set(
      `${entry.side}:${entry.slotIndex}:${entry.cardId}:${entry.stackIndex}`,
      entry.strengthAfter,
    );
  }
  if (reduced.size === 0) {
    return cards;
  }
  return cards.map((card) => {
    const strengthAfter = reduced.get(
      `${card.side}:${card.slotIndex}:${card.cardId}:${card.stackIndex}`,
    );
    return strengthAfter === undefined ? card : { ...card, strength: strengthAfter };
  });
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
 * Reuses {@link resolveBoardFaceOffs} for the arithmetic — the same full-strength
 * totals, tie rule, winner, loser, symmetric damage exchange and damage-based VP
 * as the shared board resolver — so the immediate path cannot drift from it. The
 * contested **champion stack** leaves whole and its supporters are swept on a
 * defeat; a slot-0 resolution (`shiftTimeline`, the build-time slot-0 shift flag
 * {@link getSlot0Shift}, RISE-0MWJ8K6TZ006UY94) adds **no** own-stack award
 * (Q9/AC4), clears **both** slot-0 stacks and compacts the remaining timeline to
 * the front (the whole leading gap closes, not a fixed one slot) — which only
 * happens after the exchange destroyed both contested stacks, so the step's
 * shared award is already a mutual wipe's `0` (Q8). Neither stack shifting while
 * a side still occupies slot 0 is the containment rule the presentation item
 * documents. With the flag **off** — the shipped default — slot 0 resolves
 * exactly like a non-zero slot: a win leaves whatever the exchange left standing
 * and nothing shifts, and a tie still removes **both** stacks (the shared tie
 * rule) but nothing shifts.
 *
 * **Symmetric exchange (RISE-0MWKP0SOS003607R).** The shared resolver reports
 * every card the exchange took to zero and every survivor it left reduced; this
 * step copies both verbatim, so the returned board carries the reduced
 * strengths and no longer holds a removed card. Under the disposing mechanic
 * (`disposeWinner`, `instantFaceOff`) every removed card carries the
 * destination its side would have had — the winning side to the bottom of its
 * owner's draw deck, the losing side (and a tie) to its owner's discards — so a
 * supporter the damage removed leaves exactly as its champion would.
 *
 * **Support sweep (RISE-0MW3FPM1C000N7T6).** When the support-sweep ruleset
 * applies (`options.supportSweep`, defaulting to the build-time flag) the same
 * defeat rule the end-of-board resolver applies widens this step's removal
 * scope (parent AC5). The contributing adjacent-slot supporters of every
 * **swept** side leave with their champion — the loser's on a win, **both**
 * sides' on a tie — each helper **stack** whole and from its **own** slot,
 * recorded in {@link ImmediateFaceOffStep.removedCardIds} exactly once. The
 * sweep runs **before** the slot-0 shift, so a swept slot-1 supporter is gone
 * before the timeline slides left.
 */
function resolveImmediateSlot(
  board: LoopBoard,
  slotIndex: number,
  shiftTimeline: boolean,
  disposeWinner: boolean,
  disposalPolicy: FaceOffDisposalPolicy,
  options: ResolveBoardFaceOffsOptions,
): { step: ImmediateFaceOffStep; next: LoopBoard } | null {
  const faceOff = resolveBoardFaceOffs(board, options).faceOffs.find(
    (candidate) => candidate.slotIndex === slotIndex,
  );
  if (!faceOff) {
    return null;
  }

  // The shared resolver already reports the three-state outcome; the immediate
  // path reads it verbatim so a tie is never mapped to a player win
  // (RISE-0MVRMI9F0007HXBW).
  const { outcome, winner, loser } = faceOff;
  const isTie = outcome === 'tie';

  /**
   * One removal's identity: `side:slot:cardId:stackIndex`.
   *
   * Keying on the side and the **slot** as well as the id is what keeps the
   * removal side-scoped and slot-scoped (RISE-0MVNABLJG000FLRQ): a card id that
   * names both a spirit and an adversary (a hand-built board) must never sweep
   * the other side's copy, and a removed supporter must leave **its own** slot
   * rather than the resolving one.
   */
  const removalKey = (
    side: BoardSide,
    slot: number,
    cardId: string,
    stackIndex: number,
  ): string => `${side}:${slot}:${cardId}:${stackIndex}`;
  /** Every card this step removes, keyed so each is recorded exactly once. */
  const removedKeys = new Set<string>();
  const removedCardIds: string[] = [];
  /** The removed cards' disposal plan, keyed by `side:slot:cardId:stackIndex`. */
  const removals: {
    side: BoardSide;
    slotIndex: number;
    cardId: string;
    stackIndex: number;
  }[] = [];
  const recordRemoval = (
    side: BoardSide,
    slot: number,
    cardId: string,
    stackIndex: number,
  ): void => {
    const key = removalKey(side, slot, cardId, stackIndex);
    if (removedKeys.has(key)) {
      return;
    }
    removedKeys.add(key);
    removedCardIds.push(cardId);
    removals.push({ side, slotIndex: slot, cardId, stackIndex });
  };

  // A winner "survives" when any member of its contested stack is still
  // standing after the exchange, and likewise for the losing side.
  const contestedMemberRemoved = (side: BoardSide, stackIndex: number): boolean =>
    removedKeys.has(
      removalKey(
        side,
        slotIndex,
        (side === 'player' ? faceOff.playerMembers : faceOff.adversaryMembers)[stackIndex]!
          .cardId,
        stackIndex,
      ),
    );

  // 1. The exchange's own removals, in absorption order (contested and
  //    supporter slots alike). On a tie there is no exchange, so both contested
  //    stacks are the mutual destruction the shared record reports.
  for (const entry of [
    ...faceOff.exchange.player.absorbed,
    ...faceOff.exchange.adversary.absorbed,
  ]) {
    if (entry.removed) {
      recordRemoval(entry.side, entry.slotIndex, entry.cardId, entry.stackIndex);
    }
  }
  const stackRemoval = (side: BoardSide, slot: number): void => {
    const members = side === 'player' ? faceOff.playerMembers : faceOff.adversaryMembers;
    for (const member of members) {
      recordRemoval(side, slot, member.cardId, member.stackIndex);
    }
  };
  if (isTie) {
    stackRemoval('player', slotIndex);
    stackRemoval('adversary', slotIndex);
  } else if (loser !== null) {
    // A defeat clears the losing contested stack whole; the exchange may also
    // have removed winning members (recorded above).
    stackRemoval(loser, slotIndex);
  }

  // 2. The support sweep, before any shift so a swept supporter leaves from its
  //    own (pre-shift) slot.
  const supportSweepEnabled = options.supportSweep ?? getFaceOffSupportSweep();
  const sweptSupporters = supportSweepEnabled
    ? sweptSupporterStacks(isTie, loser, faceOff.playerSupport, faceOff.adversarySupport)
    : [];
  for (const { side, slotIndex: helperSlot } of sweptSupporters) {
    for (const member of faceOffStackMembers(board, side, helperSlot)) {
      recordRemoval(side, helperSlot, member.cardId, member.stackIndex);
    }
  }

  const winnerSurvives =
    !isTie
    && faceOff.winner !== null
    && faceOff[faceOff.winner === 'player' ? 'playerMembers' : 'adversaryMembers']
      .some((_member, stackIndex) => !contestedMemberRemoved(faceOff.winner!, stackIndex));
  const loserSurvives =
    !isTie
    && loser !== null
    && faceOff[loser === 'player' ? 'playerMembers' : 'adversaryMembers']
      .some((_member, stackIndex) => !contestedMemberRemoved(loser!, stackIndex));
  // A slot-0 both-card resolution clears whatever the exchange left standing:
  // it shifts only when neither side still occupies the contested slot, and
  // the disposing mechanic always clears the contested slot.
  const shifts = shiftTimeline && !winnerSurvives && !loserSurvives;
  const removeBoth =
    isTie || disposeWinner || (shiftTimeline && !winnerSurvives && !loserSurvives);
  if (removeBoth) {
    stackRemoval('player', slotIndex);
    stackRemoval('adversary', slotIndex);
  }

  // 3. The surviving members the damage lowered, written back to the board and
  //    reported for the fold to persist. A member this step removes cannot also
  //    be reduced, so the removal set filters it out.
  const strengthReductions: StackStrengthReduction[] = [
    ...faceOff.exchange.player.absorbed,
    ...faceOff.exchange.adversary.absorbed,
  ]
    .filter((entry) => !entry.removed && !removedKeys.has(
      removalKey(entry.side, entry.slotIndex, entry.cardId, entry.stackIndex),
    ))
    .map((entry) => ({
      cardId: entry.cardId,
      side: entry.side,
      slotIndex: entry.slotIndex,
      stackIndex: entry.stackIndex,
      strengthBefore: entry.strengthBefore,
      strengthAfter: entry.strengthAfter,
    }));

  // 4. Disposal destinations under the disposing mechanic: every resolved card
  //    leaves with the zone its side would have used — winning side → deck,
  //    losing side and a tie → discard. A supporter follows its side's champion,
  //    so a removed winning supporter goes to the deck like the champion.
  const disposals: CardDisposal[] = [];
  if (disposeWinner) {
    const destinationFor = (side: BoardSide): 'deck' | 'discard' => {
      if (disposalPolicy === 'both-discard') {
        return 'discard';
      }
      return !isTie && side === winner ? 'deck' : 'discard';
    };
    const disposed = new Set<string>();
    const dispose = (
      side: BoardSide,
      slot: number,
      cardId: string,
      stackIndex: number,
    ): void => {
      const key = removalKey(side, slot, cardId, stackIndex);
      if (disposed.has(key)) {
        return;
      }
      disposed.add(key);
      disposals.push({ cardId, side, destination: destinationFor(side) });
    };
    // Every contested member leaves under the disposing mechanic.
    for (const member of faceOff.playerMembers) {
      dispose('player', slotIndex, member.cardId, member.stackIndex);
    }
    for (const member of faceOff.adversaryMembers) {
      dispose('adversary', slotIndex, member.cardId, member.stackIndex);
    }
    // Every removed member outside the contested slot (a damaged supporter or a
    // swept supporter) leaves too, with its side's destination.
    for (const removal of removals) {
      dispose(removal.side, removal.slotIndex, removal.cardId, removal.stackIndex);
    }
  }

  // Victory points are the shared resolver's **damage-based** award, verbatim
  // (RISE-0MWKP0U1U008KN6T AC1/AC2). Slot 0 adds **no** own-stack award: the
  // legacy both-card VP is retired (Q9/AC4), so `ownStrengthVp` stays `0` and
  // `bothCardVp` is never set. A slot-0 shift only happens when the exchange
  // destroyed **both** contested stacks, which the shared resolver already
  // scored as a mutual wipe (Q8) — so a shifting step awards nothing.
  const ownStrengthVp = 0;
  const playerVp = faceOff.playerVp;
  const adversaryVp = faceOff.adversaryVp;

  const survivors = board.cards.filter(
    (card) => !removedKeys.has(removalKey(card.side, card.slotIndex, card.cardId, card.stackIndex)),
  );
  // The conveyor compacts the surviving row to slot 0 by closing the **whole**
  // leading gap, not a fixed one slot (RISE-0MW0VSK2Z0082YMF).
  const shiftDistance = shifts ? timelineShiftDistance({ cards: survivors }) : 0;
  const shiftedCards = shifts
    ? survivors.map((card) => ({ ...card, slotIndex: card.slotIndex - shiftDistance }))
    : survivors;
  const next: LoopBoard = {
    cards: withDamageAbsorption(shiftedCards, [
      ...faceOff.exchange.player.absorbed,
      ...faceOff.exchange.adversary.absorbed,
    ].map((entry) =>
      // The shift moved slot indices, so remap a contested-slot survivor's slot
      // with the shift distance; an adjacent supporter never shifts.
      shifts && entry.slotIndex === slotIndex
        ? { ...entry, slotIndex: entry.slotIndex - shiftDistance }
        : entry,
    )),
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
      playerSupport: faceOff.playerSupport,
      adversarySupport: faceOff.adversarySupport,
      playerTotal: faceOff.playerTotal,
      adversaryTotal: faceOff.adversaryTotal,
      tie: isTie,
      outcome,
      winner,
      loser,
      loserCardId: faceOff.loserCardId,
      playerVp,
      adversaryVp,
      vpBasisCardIds: faceOff.vpBasisCardIds,
      playerRemovedStrength: faceOff.playerRemovedStrength,
      adversaryRemovedStrength: faceOff.adversaryRemovedStrength,
      bothCardVp: false,
      ownStrengthVp,
      removedCardIds,
      disposals,
      // Only a step that actually left a survivor damaged carries the field, so
      // an undamaged step record is unchanged.
      ...(strengthReductions.length === 0 ? {} : { strengthReductions }),
      // The shared exchange, reported verbatim (AC6): the immediate path never
      // re-derives the damage, so both paths always agree.
      exchange: faceOff.exchange,
      shifted: shifts,
    },
    next,
  };
}

/** Options for {@link resolveImmediateFaceOffs}. */
export interface ResolveImmediateFaceOffsOptions extends ResolveBoardFaceOffsOptions {
  /**
   * An override for the mechanic's **disposal policy** — **measurement-only**
   * scaffolding (RISE-0MWXFK94X0035KEA child 2).
   *
   * Omitted means the mechanic's own policy (`instantFaceOff`, retained for
   * measurement-only coverage, disposes the loser to discard and the winner to
   * its deck bottom; every other mechanic leaves the winner on the board). A
   * sweep may probe an alternative policy without editing the shipped rule.
   */
  readonly disposalPolicy?: FaceOffDisposalPolicy;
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
  /**
   * The session seed for this resolution's equal-strength damage tie-breaks
   * (RISE-0MVXY8J160004XZC).
   *
   * One call resolves a whole **cascade**, and every step is its own contest, so
   * a single stream would let one step's draws shift the next step's. When a
   * seed is supplied the entry point derives a stream **per step** —
   * `createFaceOffRng(seed, slotIndex, stepIndex)` — so each step's tie-break
   * depends only on its own context and the same match seed replays the same
   * cascade. Ignored when {@link ResolveBoardFaceOffsOptions.rng} is supplied
   * (an explicit stream is the more specific contract); with neither, the shared
   * resolver's own deterministic default applies.
   */
  readonly seed?: number;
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
 * - A contested **non-zero** slot resolves immediately with the shared
 *   arithmetic; both sides exchange full-strength damage, the cards it took to
 *   zero leave play (supporters individually) and survivors keep their reduced
 *   strength. The winner scores the summed base strength of the opposing cards
 *   the exchange actually removed (champion + support) — and **nothing** on a
 *   mutual wipe (RISE-0MWKP0U1U008KN6T AC1/AC2). There is no shift. An
 *   **exact-strength tie** is a mutual destruction: **both** stacks leave,
 *   `winner`/`loser` are `null`, `outcome` is `'tie'`, `shifted` and
 *   `bothCardVp` are `false`, and neither side scores (RISE-0MVRMI9F0007HXBW).
 * - A contested **slot 0** plays as an ordinary slot unless the build-time
 *   slot-0 shift flag ({@link getSlot0Shift}) is on. Flag **off** (the shipped
 *   default): a slot-0 win scores the identical damage-based award and leaves
 *   the winner holding slot 0, and a slot-0 tie still removes both stacks but
 *   shifts nothing. Flag **on**: a slot-0 resolution still adds **no** own-stack
 *   award — the legacy both-card VP is retired (Q9/AC4), so `ownStrengthVp` and
 *   `bothCardVp` are always `0`/`false` — but it removes **both** slot-0 stacks
 *   (every member) and compacts every remaining card to the front by the whole
 *   leading gap (the lowest occupied slot becomes slot 0, so slot 4 empties). A
 *   slot-0 **tie** still removes both stacks and still shifts, awarding `0` to
 *   both sides. A slot-0 **win the winner survives** keeps slot 0 at the
 *   winner's (possibly reduced) strength, shifts nothing, and still scores the
 *   damage-based award (RISE-0MW6MIT3K006ODLN). Because a shift requires that
 *   the exchange destroyed **both** contested stacks, a shifting step's shared
 *   award is already the mutual wipe's `0` (Q8). The shift can re-contest slot
 *   0, which resolves again in the same call — a **cascade** — and a cascaded
 *   contest that ties follows the same mutual-destruction rule.
 * - The cascade is bounded by {@link BOARD_SLOT_COUNT}: every step strictly
 *   drains two cards from slot 0, so at most five steps can run on a ten-card
 *   board. It only exists when the slot-0 shift flag is on — a flag-off
 *   step never shifts, so it can never re-contest slot 0. `cascadeTerminated`
 *   reports whether slot 0 ended the call
 *   uncontested or empty within that bound (it always does for a well-formed
 *   board; the bound is the explicit termination guard).
 *
 * **Disposal (`instantFaceOff`).** The arithmetic is shared, but the disposal
 * policy is selected by the mechanic: under `instantFaceOff` every resolved
 * card leaves the board with a recorded destination (the loser to its owner's
 * discard pile, the winner to the bottom of its owner's draw deck), so a
 * resolved non-zero slot is left empty. A **tie** has no winner to redeploy, so
 * both tied stacks go to their owners' discard piles. Each step carries those
 * destinations in `disposals`; the shipped mechanics record none.
 *
 * Deterministic: the same board, placement and mechanic always give an
 * identical result.
 *
 * **Symmetric exchange (RISE-0MWKP0SOS003607R).** `options.rng` is handed to
 * the shared resolver, so both sides deal and absorb damage and the returned
 * board carries the surviving members at their **reduced** strength; a member
 * reduced to zero leaves the board. Each step's
 * {@link ImmediateFaceOffStep.exchange} reports the exchange verbatim, and a
 * step that left a survivor damaged also reports its `strengthReductions` for
 * the fold to persist.
 *
 * **Seeded cascade.** `options.seed` (or an explicit `options.rng`) makes each
 * step's equal-strength tie-break reproducible; with a seed the stream is
 * derived per step from `(seed, slotIndex, stepIndex)`, so the second step of a
 * cascade never inherits the first step's draws.
 *
 * **Support sweep (RISE-0MW3FPM1C000N7T6).** With the support-sweep ruleset on
 * (`options.supportSweep`, defaulting to the build-time flag) a defeat on this
 * path costs the side its whole involvement exactly as it does at the end of
 * the board: the champion's stack **and** the contributing adjacent-slot
 * supporters of every swept side leave the board (parent AC5). The winning
 * side's supporters stay — and under `instantFaceOff` the winning **stack** is
 * disposed to the bottom of its owner's deck while its supporters remain, since
 * the disposal policy never disposes a supporter (parent AC3). With the flag off
 * the resolution is byte-identical to the legacy one.
 */
export function resolveImmediateFaceOffs(
  board: LoopBoard,
  placement: ImmediatePlacement,
  options: ResolveImmediateFaceOffsOptions = {},
): ImmediateFaceOffResolution {
  const mechanic = options.mechanic ?? getProgressionMechanic();
  // The shipped mechanics keep their own disposal policy; a sweep may override
  // it to measure a candidate rule (RISE-0MWXFK94X0035KEA child 2).
  const disposalPolicy: FaceOffDisposalPolicy =
    options.disposalPolicy
    ?? (mechanic === 'instantFaceOff' ? 'winner-deck' : 'winner-stays');
  const disposeWinner = disposalPolicy !== 'winner-stays';
  const steps: ImmediateFaceOffStep[] = [];
  let playerVpGained = 0;
  let adversaryVpGained = 0;
  let current = board;

  /**
   * The options for the step about to resolve, with its damage tie-break
   * stream derived from the session seed and the step's own context. An
   * explicit `rng` is passed through untouched, and without a seed the shared
   * resolver's deterministic default applies.
   */
  const stepOptions = (slotIndex: number): ResolveBoardFaceOffsOptions => {
    if (options.rng !== undefined || options.seed === undefined) {
      return options;
    }
    return {
      ...options,
      rng: createFaceOffRng(options.seed, slotIndex, steps.length),
    };
  };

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
    const resolved = resolveImmediateSlot(
      current,
      placement.slotIndex,
      false,
      disposeWinner,
      disposalPolicy,
      stepOptions(placement.slotIndex),
    );
    if (resolved) {
      record(resolved.step, resolved.next);
    }
  }

  // Slot 0 (formed by the placement or by a shift) resolves per the build-time
  // slot-0 shift flag (RISE-0MWJ8K6TZ006UY94): with the flag **on** it keeps
  // the legacy behaviour — both-card removal/VP, the left shift and the
  // cascade until slot 0 is uncontested or empty. With the flag **off** (the
  // shipped default) slot 0 resolves exactly like a non-zero slot: a win
  // leaves only the losing stack and the winner keeps slot 0, and a tie still
  // removes both stacks but nothing shifts, so no cascade can ever start. The
  // bound is the explicit termination guard: each step removes two cards, so
  // it can never be exceeded on a well-formed board.
  const slot0Shift = getSlot0Shift();
  let cascadeSteps = 0;
  while (cascadeSteps < BOARD_SLOT_COUNT && isContestedSlot(current, 0)) {
    const resolved = resolveImmediateSlot(current, 0, slot0Shift, disposeWinner, disposalPolicy, stepOptions(0));
    if (!resolved) {
      break;
    }
    record(resolved.step, resolved.next);
    cascadeSteps += 1;
    if (!resolved.step.shifted) {
      // A step that did **not** shift moved no new card into slot 0: a surviving
      // loser (RISE-0MW7VGD1X0024R2X) or a surviving winner keeps the contested
      // slot occupied, so re-resolving would repeat the same contest. Terminate
      // the cascade and leave the slot contested, as the ruleset intends.
      break;
    }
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

// ── Match outcome ───────────────────────────────────────────

/** The result of the match: the side with the most VP wins. */
export interface ConfirmedMatchOutcome {
  /**
   * The winner. On a level standing it is `'player'` — the match-level rule
   * (decision D2, {@link evaluateConfirmedMatchOutcome}); a drawn **face-off**
   * is a different rule and destroys both cards ({@link resolveBoardFaceOffs}).
   */
  readonly winner: BoardSide;
  /** Whether the VP totals were exactly equal. */
  readonly tie: boolean;
  readonly playerVp: number;
  readonly adversaryVp: number;
}

/**
 * The **match outcome**: most VP wins; on a level standing **the player wins**
 * (decision D2 — a match-level VP tie is a player win).
 *
 * This is the **match-level VP race** rule, deliberately unchanged by the
 * drawn-duel rule (RISE-0MVPAGZP0003EKZU D2): a contested **slot** that ends in
 * an exact-strength tie is a mutual destruction (both cards removed, no VP —
 * {@link resolveBoardFaceOffs}), while a level **victory-point standing** at the
 * end of the match is still a player win. The two rules are distinct and must
 * never be conflated.
 *
 * Pure and total: it reads only the two VP totals.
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

// ── Timeline control and the composed match outcome ─────────
//
// Parent RISE-0MW12YSRB007979Y AC2–AC3. The timeline-victory ruleset adds a
// second way to win behind a build-time flag (default on): a side holding **at
// least one of its own characters in each of the five slots** controls the
// whole timeline and wins regardless of the VP balance. The producer's three
// decisions are fixed: control is *own* occupancy, so an opposing character may
// share a slot (Q1=A); the wall **ends** the match the moment a single side
// completes it (Q2=A, reversed on 2026-11-12 — the earlier Q2=B "never ends
// early" answer is superseded by the manual-review rejection) and, at the
// immobility end, decides who won; and a simultaneous double control falls back
// to the unchanged VP rule (Q3=A).

/**
 * Per-side coverage of the timeline, and who — if anyone — controls all of it.
 *
 * **Coverage** is the number of slots holding at least one of a side's **own**
 * characters; it is deliberately blind to the opposing side (Q1=A), so a
 * contested slot counts towards both sides' coverage. The predicate is pure,
 * total and deterministic: the same board always yields the same evaluation,
 * and an empty or partial board simply reports no controlling side.
 */
export interface TimelineControlEvaluation {
  /**
   * The side holding at least one of its own characters in **every** slot, or
   * `null` when neither side does — or when **both** do: a simultaneous double
   * control is decided by the victory-point rule (Q3=A), so no single side owns
   * the timeline.
   */
  readonly controllingSide: BoardSide | null;
  /** How many slots hold at least one of the player's own characters. */
  readonly playerCoverage: number;
  /** How many slots hold at least one of the adversary's own characters. */
  readonly adversaryCoverage: number;
}

/** Options for {@link evaluateTimelineControl}. */
export interface TimelineControlOptions {
  /**
   * Evaluate this board instead of {@link RisingState.board}.
   *
   * Lets a caller score a **prospective** board — the adversary policy asking
   * whether one more placement would complete its coverage, or a test stating a
   * board directly — without building a whole state around it.
   */
  readonly board?: readonly BoardSlot[];
}

/** How many slots hold at least one of `side`'s own characters. */
function sideCoverage(board: readonly BoardSlot[], side: BoardSide): number {
  let coverage = 0;
  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    if (stackDepth(board, slot, side) > 0) {
      coverage += 1;
    }
  }
  return coverage;
}

/**
 * Which side (if any) controls the **entire timeline**, plus each side's
 * coverage (parent AC2).
 *
 * A side controls the timeline when it holds at least one of its **own**
 * characters in **each** of the {@link BOARD_SLOT_COUNT} slots. An opposing
 * character in a slot does not break that control (Q1=A), and a stack of any
 * depth counts once per slot. When neither side controls the timeline, or both
 * do, {@link TimelineControlEvaluation.controllingSide} is `null` and the
 * outcome falls back to the victory-point rule (Q3=A).
 *
 * Pure and total: the predicate reads only own occupancy, so it needs no roster
 * and can never disagree with the board it is given.
 */
export function evaluateTimelineControl(
  state: RisingState,
  options: TimelineControlOptions = {},
): TimelineControlEvaluation {
  const board = options.board ?? state.board;
  const playerCoverage = sideCoverage(board, 'player');
  const adversaryCoverage = sideCoverage(board, 'adversary');
  const playerControls = playerCoverage >= BOARD_SLOT_COUNT;
  const adversaryControls = adversaryCoverage >= BOARD_SLOT_COUNT;
  const controllingSide =
    playerControls === adversaryControls
      ? null
      : playerControls
        ? 'player'
        : 'adversary';
  return { controllingSide, playerCoverage, adversaryCoverage };
}

/** The rule that settled a match. */
export type MatchDecisionReason = 'timeline-control' | 'victory-points';

/**
 * A settled match's outcome, including **why** it was decided.
 *
 * Extends {@link ConfirmedMatchOutcome}, so every existing field keeps its
 * meaning: `tie` stays **factual** (the VP totals are exactly equal) even when a
 * timeline-control win overrode a level standing. Every consumer keys its
 * grade off {@link decidedBy} and {@link ConfirmedMatchOutcome.winner}, never off
 * `tie` alone.
 */
export interface MatchOutcome extends ConfirmedMatchOutcome {
  /** The rule that decided the winner. */
  readonly decidedBy: MatchDecisionReason;
  /**
   * The single side that controlled the whole timeline, or `null` when neither
   * side did or both did. Reported even when the flag is off — only the
   * **decision** depends on the flag, never the observable board fact.
   */
  readonly controllingSide: BoardSide | null;
}

/** Options for {@link evaluateMatchOutcome}. */
export interface MatchOutcomeOptions extends TimelineControlOptions {
  /**
   * Whether the timeline-victory ruleset applies. Defaults to the build-time
   * flag ({@link getTimelineVictory}), so a build configured without it plays —
   * and reports — exactly the victory-point-only match.
   */
  readonly timelineVictory?: boolean;
}

/**
 * Settle a finished match's outcome: timeline control first (when the flag is
 * on), then the unchanged victory-point rule (parent AC2).
 *
 * With the timeline-victory ruleset on, a side that controls the entire
 * timeline ({@link evaluateTimelineControl}) **is the winner regardless of the
 * VP balance**. When both sides control it, or neither does, the canonical
 * rule decides ({@link evaluateConfirmedMatchOutcome}: most VP wins, and a
 * level standing is a player win — decision D2); the result then reports
 * `decidedBy: 'victory-points'`.
 *
 * This function decides **who won**, never **whether the match is over**: the
 * end triggers are the immobility end condition and the completed whole-timeline
 * wall ({@link evaluateProgressiveEndCondition}), so the wall can now end a
 * match as well as decide it (Q2=A, RISE-0MW7V58ZP0058NMI).
 *
 * Pure and total: it reads the board and the two VP totals, and no new RNG or
 * persisted state is involved.
 */
export function evaluateMatchOutcome(
  state: RisingState,
  options: MatchOutcomeOptions = {},
): MatchOutcome {
  const vpOutcome = evaluateConfirmedMatchOutcome(state.playerVp, state.adversaryVp);
  const control = evaluateTimelineControl(state, options);
  const timelineVictory = options.timelineVictory ?? getTimelineVictory();
  if (timelineVictory && control.controllingSide !== null) {
    return {
      ...vpOutcome,
      winner: control.controllingSide,
      decidedBy: 'timeline-control',
      controllingSide: control.controllingSide,
    };
  }
  return {
    ...vpOutcome,
    decidedBy: 'victory-points',
    controllingSide: control.controllingSide,
  };
}

// ── End condition (progressiveFaceOff / instantFaceOff, AC5) ────────────
//
// RISE-0MW7V58ZP0058NMI decisions Q1=B / Q2=A / Q3=A. A match ends when **either**
// end holds:
//
// 1. **Full immobility** — a side can make no legal action at all (empty hand
//    and empty deck; it cannot place, draw or discard).
// 2. **The whole-timeline wall is complete** (Q2=A, reversed on 2026-11-12) — a
//    side holds at least one of its **own** characters in **every** timeline
//    slot, so the wall it built wins the match then and there. The wall is an
//    end trigger exactly like immobility; it no longer waits for deck
//    exhaustion (the earlier Q2=B "never ends a match early" answer is
//    superseded). When **both** sides hold every slot, no single side owns the
//    timeline and the wall does NOT end the match (Q3=A: the unchanged
//    victory-point rule decides at the immobility trigger, AC4).
//
// The winner of a match that ends this way is decided by the unchanged
// whole-timeline "wall" rule when the build-time flag is on
// ({@link evaluateMatchOutcome} → {@link evaluateTimelineControl}), otherwise
// by the victory-point rule (most VP wins, a level standing is a player win —
// decision D2). This predicate is pure and renderer-free; it reports
// **whether** the match is over and **which** end (immobility or wall) fired;
// the winner is always graded by {@link evaluateMatchOutcome}.

/**
 * Options for {@link evaluateProgressiveEndCondition}.
 *
 * The immobility clause reads only each side's hand and deck sizes, and the
 * wall clause reads only the board; the roster and adversary deck are no longer
 * consulted. They are retained on the options type (and ignored) so existing
 * callers keep compiling; new callers may omit them.
 */
export interface ProgressiveEndConditionOptions extends TimelineControlOptions {
  /** Retained for compatibility; the end condition does not read it. */
  readonly roster?: Roster;
  /** Retained for compatibility; the end condition does not read it. */
  readonly adversaryDeck?: AdversaryDeck;
  /**
   * Whether the timeline-victory ruleset applies — and therefore whether a
   * completed whole-timeline wall ends the match (Q2=A). Defaults to the
   * build-time flag ({@link getTimelineVictory}).
   */
  readonly timelineVictory?: boolean;
}

/**
 * The evaluation of the match end condition (RISE-0MW7V58ZP0058NMI).
 *
 * `over` is the match-ending signal; the remaining fields expose **why** so the
 * turn controller can report the trigger and the tests can pin each clause.
 */
export interface ProgressiveEndConditionEvaluation {
  /** Whether the end condition holds — the match should end. */
  readonly over: boolean;
  /**
   * The sides that can make **no legal action at all** (empty hand and empty
   * deck), in the fixed order player then adversary. Empty while the match is
   * still live.
   */
  readonly immobileSides: readonly BoardSide[];
  /** Whether the player can make no legal action at all. */
  readonly playerImmobile: boolean;
  /** Whether the adversary can make no legal action at all. */
  readonly adversaryImmobile: boolean;
  /**
   * The side that holds at least one of its **own** characters in **every**
   * timeline slot, or `null` when neither side does — or when **both** do
   * (simultaneous double control is not a wall end; Q3=A). The board fact is
   * reported regardless of the build-time flag, exactly like
   * {@link evaluateTimelineControl}.
   */
  readonly controllingSide: BoardSide | null;
  /**
   * Whether the whole-timeline wall **ended** the match immediately: a single
   * side holds every slot, the timeline-victory ruleset is on, **and** the
   * opponent can make no legal action at all (no ghost turn). A completed wall
   * whose opponent can still act does **not** end the match here — it grants a
   * final chance ({@link finalChanceDue}) instead.
   */
  readonly wallEnded: boolean;
  /**
   * Whether a completed whole-timeline wall has just granted the opponent its
   * single final turn (RISE-0MX1TBYQ4005NWI3): a wall stands, no grant is
   * pending yet, and the opponent can still act. The live caller records the
   * grant ({@link RisingEvent} `grant-final-chance`) instead of ending the
   * match.
   */
  readonly finalChanceDue: boolean;
  /**
   * The current final-chance facts: whether a grant is pending, who owes the
   * turn, whether the wall still stands and whether a pending chance has been
   * broken ({@link evaluateFinalChance}).
   */
  readonly finalChance: FinalChanceEvaluation;
  /**
   * The **victory-point** outcome if the match ended now: most VP wins and a
   * level standing is a player win (decision D2 — the match-level rule,
   * distinct from a drawn face-off's mutual destruction). This is deliberately
   * the raw VP rule: the whole-timeline wall that decides a finished match is
   * composed on top of it by {@link evaluateMatchOutcome} (the function the
   * turn controller, the game-over dialog and the transcript actually grade
   * with), so the wall is never double-applied here.
   */
  readonly outcome: ConfirmedMatchOutcome;
}

/** Whether `side` can make no legal action at all (empty hand and empty deck). */
function sideIsImmobile(state: RisingState, side: BoardSide): boolean {
  return side === 'player'
    ? state.hand.length === 0 && state.drawDeck.length === 0
    : state.adversaryHand.length === 0 && state.adversaryDeck.length === 0;
}

/**
 * The current **final-chance** facts (RISE-0MX1TBYQ4005NWI3).
 *
 * A completed whole-timeline wall no longer ends the match on the action that
 * completes it: the opponent is granted exactly one final turn to break it. A
 * face-off **win or an exact tie** breaks the wall (Q2=B); a loss, or any turn
 * that leaves the wall standing, forfeits and the match settles at the turn's
 * end (Q3=B). This predicate reports the facts only — the live caller owns the
 * grant and the settle timing.
 */
export interface FinalChanceEvaluation {
  /** Whether a {@link FinalChanceGrant} is pending. */
  readonly pending: boolean;
  /** The side owed the single final turn (the opponent), or `null`. */
  readonly side: BoardSide | null;
  /** The side that completed the wall, or the current controller when no grant is pending. */
  readonly wallSide: BoardSide | null;
  /** Whether {@link wallSide} still controls every slot (the wall stands). */
  readonly wallStands: boolean;
  /** Whether a pending chance has been broken (the wall no longer stands). */
  readonly broken: boolean;
  /** The side that currently controls the whole timeline, or `null`. */
  readonly controllingSide: BoardSide | null;
}

/**
 * Evaluate the final-chance facts of a state (RISE-0MX1TBYQ4005NWI3).
 *
 * Pure and total: it reads the persisted grant, the board control and the
 * build-time timeline-victory flag, so the same state always reports the same
 * facts. With the flag **off** there is no wall end and therefore no final
 * chance — {@link wallStands} is `false` and no grant is ever due.
 *
 * @param state The rules state (its persisted grant is read).
 * @param options The board override and the timeline-victory flag.
 */
export function evaluateFinalChance(
  state: RisingState,
  options: MatchOutcomeOptions = {},
): FinalChanceEvaluation {
  const control = evaluateTimelineControl(state, options);
  const timelineVictory = options.timelineVictory ?? getTimelineVictory();
  const controllingSide = timelineVictory ? control.controllingSide : null;
  const grant = state.finalChance;
  if (grant === null) {
    return {
      pending: false,
      side: null,
      wallSide: controllingSide,
      wallStands: controllingSide !== null,
      broken: false,
      controllingSide,
    };
  }
  const wallStands = controllingSide === grant.wallSide;
  return {
    pending: true,
    side: grant.side,
    wallSide: grant.wallSide,
    wallStands,
    broken: !wallStands,
    controllingSide,
  };
}

/**
 * The settle decision for a **pending** final chance, taken at the end of the
 * opponent's final turn (RISE-0MX1TBYQ4005NWI3 AC3).
 */
export interface FinalChanceSettlement {
  /** Whether the match should end now (the wall survived the final turn). */
  readonly settle: boolean;
  /** Whether the wall was broken — clear the grant and continue normal play. */
  readonly broken: boolean;
  /** Whether the wall still stands after the final turn. */
  readonly wallStands: boolean;
  /** The composed match outcome, graded exactly as the finished match always is. */
  readonly outcome: MatchOutcome;
}

/**
 * Decide how a pending final chance settles at the **end** of the opponent's
 * final turn (AC2/AC3).
 *
 * A face-off win or an exact tie breaks the wall ({@link FinalChanceSettlement.broken}):
 * the grant is cleared and normal alternation resumes. A turn that leaves the
 * wall standing settles the match through the existing composed outcome
 * ({@link evaluateMatchOutcome}) — the wall-builder wins on timeline control
 * while the wall stands, otherwise the victory-point rule decides exactly as
 * today.
 *
 * Pure and total: the same state always yields the same decision.
 */
export function evaluateFinalChanceSettlement(
  state: RisingState,
  options: MatchOutcomeOptions = {},
): FinalChanceSettlement {
  const evaluation = evaluateFinalChance(state, options);
  const wallStands = evaluation.pending && evaluation.wallStands;
  const broken = evaluation.pending && evaluation.broken;
  return {
    settle: wallStands,
    broken,
    wallStands,
    outcome: evaluateMatchOutcome(state, options),
  };
}

/**
 * Whether a match has ended, and which end fired (AC2/Q2=A).
 *
 * The match ends when a side can make **no legal action at all**: no card to
 * place, no card to draw and no card to discard. Because discarding is always
 * legal while a side holds a card, that is exactly an **empty hand and an empty
 * deck** — the headless harness's `deck-exhausted` end. Last-slot occupancy is
 * deliberately **not** an end trigger (AC1).
 *
 * The match also ends when the **whole-timeline wall is complete** *and the
 * opponent cannot answer it*. A completed wall whose opponent can still act
 * does **not** end the match immediately: it grants the opponent exactly one
 * final turn to break the wall (RISE-0MX1TBYQ4005NWI3 — supersedes the
 * immediate-wall decision Q2=A of RISE-0MW7V58ZP0058NMI). The wall ends the
 * match here only when the opponent can make no legal action at all (no ghost
 * turn, {@link finalChanceDue}). The settle at the end of the final turn is
 * decided by {@link evaluateFinalChanceSettlement}, not this predicate.
 *
 * When **both** sides hold every slot, no single side controls the timeline, so
 * the wall does not end the match and the unchanged victory-point rule decides
 * at the immobility trigger (Q3=A / AC4).
 *
 * Pure and total: the same state always gives the same evaluation.
 */
export function evaluateProgressiveEndCondition(
  state: RisingState,
  options: ProgressiveEndConditionOptions = {},
): ProgressiveEndConditionEvaluation {
  const playerImmobile = sideIsImmobile(state, 'player');
  const adversaryImmobile = sideIsImmobile(state, 'adversary');
  const immobileSides: BoardSide[] = [];
  if (playerImmobile) {
    immobileSides.push('player');
  }
  if (adversaryImmobile) {
    immobileSides.push('adversary');
  }
  const control = evaluateTimelineControl(state, options);
  const timelineVictory = options.timelineVictory ?? getTimelineVictory();
  const controllingSide = timelineVictory ? control.controllingSide : null;
  const finalChance = evaluateFinalChance(state, options);
  // The opponent owed the chance is the side that does not control the wall.
  const opponentImmobile =
    controllingSide === 'player'
      ? adversaryImmobile
      : controllingSide === 'adversary'
        ? playerImmobile
        : playerImmobile || adversaryImmobile;
  // A wall with no pending grant and an opponent who can still act grants the
  // final chance instead of ending the match. A wall whose opponent cannot act
  // ends it immediately (no ghost turn).
  const finalChanceDue = controllingSide !== null && state.finalChance === null && !opponentImmobile;
  const wallEnded = controllingSide !== null && state.finalChance === null && opponentImmobile;
  return {
    over: playerImmobile || adversaryImmobile || wallEnded,
    immobileSides,
    playerImmobile,
    adversaryImmobile,
    controllingSide: control.controllingSide,
    wallEnded,
    finalChanceDue,
    finalChance,
    outcome: evaluateConfirmedMatchOutcome(state.playerVp, state.adversaryVp),
  };
}
