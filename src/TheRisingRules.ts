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
 *    board and neither side scores (RISE-0MVRMI9F0007HXBW). A contested pair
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
  momentSignedValueForCard,
  type Adversary,
  type AdversaryDeck,
  type MomentDeck,
  type Roster,
  type Spirit,
} from './TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  effectiveStrength,
  isValidSlotIndex,
  stackMembers,
  stackDepth,
  topOfStack,
  transition,
  timelineShiftDistance,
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
import { createAttritionRng, getFaceOffAttrition } from './TheRisingAttrition';
import { getFaceOffLoserAttenuation } from './TheRisingLoserAttenuation';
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
 * RISE-0MVPAAGM3008OJAB) requires: a place-legal phase (`idle` or `place` — one
 * action per turn), a valid board slot, every card in hand, none already on the
 * board, no duplicate card in the play, and the whole play passing the single
 * placement gate ({@link evaluatePlacementGate}) **once, atomically**:
 *
 * - **Eligibility** — every card of the play must share an adult year with
 *   every card already in the target stack, with every other card of the play,
 *   and — when the slot is contested — with the opposing card. In a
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
    // Raw own-side occupancy: a slot the player already holds is a stack
    // target, not an ordered opening (RISE-0MW6M3LBD001PDSW). `ownMembers`
    // (the resolvable subset) cannot stand in for this — an unresolvable own
    // card still occupies the slot.
    ownOccupied: stackDepth(state.board, slotIndex, 'player') > 0,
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
  /** Victory points the player gains (loser's strength when the player wins, `0` on a tie). */
  readonly playerVp: number;
  /** Victory points the adversary gains (loser's strength when the adversary wins, `0` on a tie). */
  readonly adversaryVp: number;
}

/**
 * Resolve a single slot face-off between a player spirit and an adversary.
 *
 * Pure and deterministic: the higher total strength wins (`spirit.strength`
 * vs the adversary's strength); the loser is removed; the winner's side scores
 * the loser's strength in victory points. An **exact-strength tie** is a mutual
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
// wins, an exact tie is a mutual destruction — both cards removed, no VP — the
// winner's side scores the loser's strength in VP, the losing card is removed)
// and an immobility end condition — the match ends when a side can make no
// legal action at all, and the side with the most VP wins, a level standing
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
 * so loser attenuation and winner-pays attrition reduce the raised total; the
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
    stackMembers(state.board, slot, 'player').forEach((member, stackIndex) => {
      const spirit = roster.spirits.find(
        (candidate) => candidate.id === member.spiritId,
      );
      if (spirit) {
        cards.push(
          withPersistedReduction(
            withMoment(
              figureToBoardCard(spirit, 'player', slot, stackIndex),
              member.momentId,
              'player',
              momentDeck,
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
        cards.push(
          withPersistedReduction(
            withMoment(
              figureToBoardCard(adversary, 'adversary', slot, stackIndex),
              member.momentId,
              'adversary',
              momentDeck,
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
 * Attach a played moment's signed value to a `BoardCard`
 * (RISE-0MWJH85S0002N6J3).
 *
 * The placement's `momentId` is resolved through {@link findMomentById}; the
 * card's {@link BoardCard.strength} becomes the **moment-inclusive** base
 * strength the face-off/VP/attrition/attenuation arithmetic reads, while
 * {@link BoardCard.momentStrength} carries the signed change alone so the
 * support bonus — which never reads a moment — can recover the authored
 * effective value (`strength − momentStrength`). An absent or unknown moment
 * id contributes nothing, the same tolerance `stateBoardToLoopBoard` applies
 * to unknown figures.
 *
 * **Ordering matters (RISE-0MWS1745E00585IX).** This helper adds the moment to
 * the base strength **before** {@link withPersistedReduction} applies the
 * persisted reduction in `stateBoardToLoopBoard`, so the effective value is
 * `max(0, authored + signed - reduction)`. A moment adds base strength and every
 * reduction reads the raised total, so the reduction must run against the
 * moment-inclusive base, never the authored strength alone.
 */
function withMoment(
  card: BoardCard,
  momentId: string | undefined,
  side: BoardSide,
  momentDeck: MomentDeck,
): BoardCard {
  if (momentId === undefined) {
    return card;
  }
  const moment = findMomentById(momentId, momentDeck);
  if (moment === undefined) {
    return card;
  }
  const signed = momentSignedValueForCard(moment, side === 'player' ? 'spirit' : 'adversary');
  return {
    ...card,
    momentId,
    momentStrength: signed,
    strength: card.strength + signed,
  };
}

/**
 * Apply a card's persisted attrition reduction to the `BoardCard` a rules read
 * sees (RISE-0MVXY8I670004VOV).
 *
 * A placement stores how many strength points it has absorbed
 * (`strengthReduction`); the rules layer reads the **effective** strength
 * `authored − reduction`, floored at `0`, so comparison, VP, damage and the
 * support bonus all use the reduced value without any consumer re-deriving it.
 * An undamaged card (absent/zero reduction) is returned as-is, so the flag-off
 * board is byte-identical to the pre-attrition one.
 */
/**
 * Apply a persisted attrition / loser-attenuation reduction to a `BoardCard`.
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
 * **Persisted attrition (RISE-0MVXY8I670004VOV).** A surviving card that fought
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
          // A surviving figure keeps its played moment (a moment leaves the
          // board only with the figure it was played on).
          ...(card.momentId === undefined ? {} : { momentId: card.momentId }),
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
          ...(card.momentId === undefined ? {} : { momentId: card.momentId }),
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
 * {@link BoardCard.strength} already folds in the attached moment's signed
 * value (`stateBoardToLoopBoard` applies it), so the face-off total, VP award,
 * attrition and loser attenuation all read a moment exactly like authored base
 * strength (RISE-0MWJH85S0002N6J3). The support bonus reads the
 * moment-exclusive strength separately, never through this record.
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
 * The support bonus reads a helper stack through this helper (never through
 * {@link faceOffStackMembers}), so a moment played onto a helper never enters
 * the support bonus or its `+2` per-side-per-slot cap
 * (RISE-0MWJH85S0002N6J3).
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

// ── Supporting actors (RISE-0MVPWOYCN002TC0M) ────────────────

/**
 * One eligible **supporting card** for a slot's champion.
 *
 * Support reads the helper's **base** strength only: no other modifier is
 * folded in, so the clamped `ceil(sum / 2)` is stable.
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
   * This is the read-out detail the presentation layer names (`+2 (3+3+1)` for
   * a 3/3/1 stack) so a multi-card neighbour visibly explains its summed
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
 * The **maximum support bonus** a champion can receive per slot, per side.
 *
 * The supporting-actors magnitude was retuned (parent RISE-0MVR5OPTK006V05H,
 * producer answer Q3=A) after the end-to-end balance observation: an uncapped
 * `ceil(sum / 2)` reached `+3` for a heavy helper pair, which rigged face-off
 * outcomes. The bonus is therefore clamped to this cap, so a strength-3 helper
 * pair rewards adjacency without deciding the match on its own. Only the
 * **ceiling** moved — eligibility, the summed-strength read-out, the VP basis
 * (the loser's **base** strength) and the removal scope (the flag-gated support
 * sweep's decision, {@link ResolveBoardFaceOffsOptions.supportSweep}) are all
 * unchanged.
 *
 * The documented worked table: helper totals 1–2 give `+1`, totals 3–6 give
 * `+2` (the cap), and no combination of two strength-1–3 helpers can exceed it.
 */
export const SUPPORT_BONUS_PER_SLOT_CAP = 2;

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
   * `min(SUPPORT_BONUS_PER_SLOT_CAP, ceil(totalStrength / 2))` — the bonus the
   * face-off actually applies, capped at {@link SUPPORT_BONUS_PER_SLOT_CAP}
   * (`+2`): two strength-1 helpers give `+1`, not `+2` (A4), and a `3 + 3` pair
   * gives `+2`, not the retired `+3`. The cap never changes
   * {@link totalStrength}, which keeps reporting the real summed strength.
   *
   * Invariants (parent AC2): the value is **symmetric** (both sides use this
   * identical arithmetic), **never scores VP** (VP is the loser's base
   * strength), it removes no card itself (the removal scope is the flag-gated
   * support sweep's decision, {@link ResolveBoardFaceOffsOptions.supportSweep}),
   * and it never gates a placement.
   */
  readonly bonus: number;
}

/**
 * The **support bonus** for a champion at `(side, slotIndex)`:
 * `min(SUPPORT_BONUS_PER_SLOT_CAP, ceil(sum of the eligible helpers' base
 * strengths / 2))` — at most `+2` per side per slot.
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
 * **Magnitude (RISE-0MVRN69VD006HXYF).** The summed helper strength is rounded
 * up once (`ceil(total / 2)`, never per helper) and then clamped to
 * {@link SUPPORT_BONUS_PER_SLOT_CAP}: totals 1–2 give `+1`, totals 3–6 give
 * `+2`. A `3 + 3` helper pair therefore scores `+2`, not the retired `+3`.
 * {@link SupportBonus.totalStrength} stays unclamped so the read-out keeps
 * reporting the real sum.
 *
 * **Additive (A2).** The value is reported on its own; it is the only
 * face-off modifier (the retired +1 chronological bonus is gone).
 *
 * **Invariants (parent AC2).** Symmetric (both sides use this identical
 * arithmetic), never scores VP (the winner scores the loser's **base**
 * strength), removes no card itself (the flag-gated support sweep decides
 * removals, not the bonus), and never gates a placement.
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
    // read is **moment-exclusive**: a moment never enters the support bonus or
    // its `+2` cap (RISE-0MWJH85S0002N6J3, invariant RISE-0MVTU0HG7002DZWM),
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
    // Round the **sum** (A4), then clamp to the per-slot cap
    // (RISE-0MVRN69VD006HXYF). `totalStrength` stays the real sum.
    bonus: Math.min(SUPPORT_BONUS_PER_SLOT_CAP, Math.ceil(totalStrength / 2)),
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
 * - a **tie** — and, because it is tie-equivalent, an attrition **wipe** —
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

// ── Attrition aftermath (RISE-0MVXY8HA1006M5P8) ──────────────
//
// Parent RISE-0MVWWBT8Y009FMZ6. Under its build-time flag a **won** face-off
// costs the victor: its stack absorbs damage equal to the losing stack's
// **summed base strength**, weakest member first, a member reduced to zero
// leaving play, and equal-strength members chosen with an injected seeded RNG.
// A winner that cannot absorb the damage is **wiped out** — a mutual
// destruction with the tie's removal/VP semantics. The absorption loop lives
// here, once, so the immediate path, the slot-0 cascade and every legacy
// full-board caller read identical arithmetic (parent AC6).

/**
 * One member of the stack that must absorb attrition damage.
 *
 * The damaged stack is always the **winning** side's stack, so every member
 * carries that side; {@link FaceOffStackMember} has no side (its slot implies
 * it), so the resolver adds it before calling {@link applyAttritionDamage}.
 */
export interface AttritionTargetMember {
  /** The member's spirit or adversary id. */
  readonly cardId: string;
  /** The side that owns the member — the side that won the contest. */
  readonly side: BoardSide;
  /** The member's effective strength before the damage. */
  readonly strength: number;
  /** The member's position within its stack (`0` = bottom, ascending). */
  readonly stackIndex: number;
}

/**
 * One member the attrition damage touched, in absorption order.
 *
 * `strengthBefore` is the member's effective strength when the damage reached
 * it and `strengthAfter` the remainder (`0` exactly when `removed`). A member
 * at zero is removed from play, so a consumer can read the whole aftermath
 * without re-running the loop.
 */
export interface AttritionAbsorption {
  /** The absorbed member's spirit or adversary id. */
  readonly cardId: string;
  /** The side that owns the member (the winning side). */
  readonly side: BoardSide;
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
 * One surviving member's strength reduction from this step's attrition damage
 * (RISE-0MVXY8I670004VOV).
 *
 * A structural mirror of the state layer's `StackMemberReduction`: the state
 * module cannot import the rules layer (a cycle), so the shape is declared
 * there too and this record satisfies it structurally. It is the
 * **persistence-facing** view of an {@link AttritionAbsorption}: the members
 * the damage did **not** remove, with the effective strength they fought at
 * (`strengthBefore`) and the strength they keep (`strengthAfter`), so the
 * `resolve-slot` fold can store `strengthBefore − strengthAfter` on the board
 * placement and every later face-off reads the reduced strength. A member
 * reduced to zero is removed from play instead and never appears here — the
 * removal fields already express it.
 */
export interface StackStrengthReduction {
  /** The absorbed member's spirit or adversary id. */
  readonly cardId: string;
  /**
   * The side that owns the member. It is the **winning** side for a
   * winner-pays attrition reduction and the **losing** side for a
   * loser-attenuation reduction (RISE-0MW7VGD1X0024R2X).
   */
  readonly side: BoardSide;
  /**
   * The slot the reduced member occupies. Omitted for a winner-pays reduction at
   * the resolving slot (the legacy shape); present for a loser-attenuation
   * reduction, whose survivor can sit in a supporter slot beside the contest.
   * The `resolve-slot` fold defaults an absent value to the resolving slot.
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
 * The attrition aftermath of one **won** face-off.
 *
 * Absent when the attrition ruleset is off (the shipped record is unchanged) and
 * on an **exact-strength tie** (no winner, so no damage to pay). Present on a
 * win and on an attrition **wipe**, where `wiped` is `true` and the slot is
 * reported tie-equivalently (both stacks removed, nobody scores) while
 * `winner` still names the side that won the totals before being destroyed.
 */
export interface SlotAttrition {
  /**
   * The damage absorbed: the **losing** stack's summed base strength. Support
   * bonuses never add to it (parent decision D1).
   */
  readonly damage: number;
  /**
   * The side that won the contest on totals and paid the damage. It is also the
   * wiped side when {@link wiped} is `true` — a wiped slot's public `winner` is
   * `null` (tie-equivalent), so this is where the destroyed victor is named.
   */
  readonly winner: BoardSide;
  /**
   * Whether the damage was at least the winning stack's whole strength, so the
   * victor was destroyed too (parent decision D2: a mutual destruction).
   */
  readonly wiped: boolean;
  /**
   * Every member the damage touched, in absorption order (weakest first, the
   * equal-strength choice seeded by {@link createAttritionRng}).
   */
  readonly absorbed: readonly AttritionAbsorption[];
}

/**
 * Apply attrition `damage` to a stack, weakest member first.
 *
 * The **single** absorption loop of the attrition ruleset (parent AC6): every
 * resolution path reaches it through {@link resolveBoardFaceOffs}, so the
 * arithmetic cannot be duplicated or drift. Damage eats the weakest member's
 * strength first; a member reduced to zero is marked `removed` and the next
 * weakest absorbs the remainder. Members that share the weakest strength are
 * chosen in a **random-but-seeded** order from `rng` (never `Math.random()`), so
 * the same seed replays the same choice (parent A4).
 *
 * Pure and total: the input members are never mutated, and a non-positive, `NaN`
 * or infinite `damage` (or an empty/zero-strength stack) absorbs nothing. The
 * returned entries are in the order the damage reached the members, each with
 * its before/after strength, so a consumer can describe the whole aftermath.
 *
 * @param members The winning stack's members, each naming its owning side.
 * @param damage  The total damage to absorb (the losing stack's summed base
 *   strength in the resolver's own call).
 * @param rng     The seeded RNG for equal-strength choices (defaults to a
 *   deterministic RNG derived from the slot-0 context, so the helper is total).
 * @returns The absorbed members in absorption order (`[]` when no damage lands).
 */
export function applyAttritionDamage(
  members: readonly AttritionTargetMember[],
  damage: number,
  rng: () => number = createAttritionRng(0, 0),
): readonly AttritionAbsorption[] {
  if (!Number.isFinite(damage) || damage <= 0 || members.length === 0) {
    return [];
  }

  // The loop works on a private copy: the helper never mutates its input.
  const pending = members
    .map((member) => ({ member, strengthAfter: Math.max(0, Math.trunc(member.strength)) }))
    .filter((entry) => entry.strengthAfter > 0);
  const absorbed: AttritionAbsorption[] = [];
  let remaining = Math.trunc(damage);

  while (remaining > 0) {
    // Only members with strength left can absorb: a member already at zero has
    // been removed, so the loop stops when the damage outlasts the stack (a
    // wipe) instead of consuming the same removed member forever.
    const candidates = pending.filter((entry) => entry.strengthAfter > 0);
    if (candidates.length === 0) {
      break;
    }
    const weakest = Math.min(...candidates.map((entry) => entry.strengthAfter));
    const tied = candidates.filter((entry) => entry.strengthAfter === weakest);
    const chosen = tied[randomIndex(rng, tied.length)]!;
    const strengthBefore = chosen.strengthAfter;
    const taken = Math.min(strengthBefore, remaining);
    chosen.strengthAfter = strengthBefore - taken;
    remaining -= taken;
    absorbed.push({
      cardId: chosen.member.cardId,
      side: chosen.member.side,
      stackIndex: chosen.member.stackIndex,
      strengthBefore,
      strengthAfter: chosen.strengthAfter,
      removed: chosen.strengthAfter === 0,
    });
  }

  return absorbed;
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

// ── Loser attenuation (RISE-0MW7VGD1X0024R2X) ────────────────
//
// The loser-attenuation ruleset replaces the all-or-nothing defeat of a
// **lost** face-off: instead of every participating card leaving play, the
// losing side absorbs a strength reduction equal to the **winning side's
// summed base strength**. The reduction is applied to the contested-slot stack
// first (weakest member first, the attrition absorption semantics), then spills
// to the losing side's contributing supporters in seeded-random order; only a
// card reduced to zero leaves play, and damage left once every participating
// card is exhausted is discarded. It is the mirror of the winner-pays attrition
// rule and composes with it (the winner still pays the loser's summed base
// strength).

/**
 * One participating member the losing side's attenuation touched, in absorption
 * order.
 *
 * Unlike {@link AttritionAbsorption} it carries the member's **slot**, because
 * the reduction can spill from the contested slot into an adjacent supporter
 * stack: a consumer persisting the survivor's `strengthReduction` must know
 * which placement to write. `strengthAfter` is `0` exactly when `removed`.
 */
export interface LoserAttenuationAbsorption {
  /** The affected member's spirit or adversary id. */
  readonly cardId: string;
  /** The side that owns the member (the losing side). */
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
 * The loser-attenuation aftermath of one **lost** face-off.
 *
 * Present only when the ruleset is on and the slot was a genuine loss (not a
 * tie and not an attrition wipe, which keep the mutual-destruction removal).
 * It names every participating member the reduction touched, in absorption
 * order (contested stack weakest-first, then supporters in seeded-random
 * order), so the record fully describes the graduated defeat.
 */
export interface SlotLoserAttenuation {
  /**
   * The total strength the losing side absorbed: the **winning** side's summed
   * base strength. Support bonuses never add to it (the mirror of the winner's
   * attrition basis).
   */
  readonly damage: number;
  /** The side that lost the contest and absorbed the reduction. */
  readonly loser: BoardSide;
  /**
   * Every participating member the reduction touched, in absorption order. A
   * member listed with `removed: false` **survives** at its reduced strength; a
   * `removed: true` member was reduced to zero and leaves play.
   */
  readonly absorbed: readonly LoserAttenuationAbsorption[];
  /**
   * Damage left once every participating card was exhausted. It is discarded —
   * it never spills to a non-contributing card.
   */
  readonly discarded: number;
}

/** A supporter stack a loser's reduction can spill into. */
export interface LoserSupporterStack {
  /** The side that owns the supporter stack (the losing side). */
  readonly side: BoardSide;
  /** The slot the supporter stack occupies (immediately beside the contest). */
  readonly slotIndex: number;
  /** The stack's members, bottom to top. */
  readonly members: readonly AttritionTargetMember[];
}

/**
 * Pick a seeded-random permutation of `0…count−1` from an injected RNG.
 *
 * Used to choose the order in which a loser's contributing supporters absorb
 * the remaining reduction. Deterministic from the caller's RNG (never
 * `Math.random()`), so the same seed replays the same supporter order.
 */
function seededIndices(count: number, rng: () => number): number[] {
  const indices = Array.from({ length: count }, (_, index) => index);
  for (let i = count - 1; i > 0; i -= 1) {
    const j = randomIndex(rng, i + 1);
    const swap = indices[i]!;
    indices[i] = indices[j]!;
    indices[j] = swap;
  }
  return indices;
}

/**
 * Apply the loser-attenuation `damage` to a losing side's participating cards.
 *
 * The **single** loser-attenuation loop (the mirror of
 * {@link applyAttritionDamage}): the contested-slot stack absorbs first
 * (weakest member first, seeded tie-break), then the remaining damage spills to
 * the contributing supporter stacks in **seeded-random** order, each absorbing
 * weakest-first the same way. A member reduced to zero is marked `removed`; the
 * survivors keep the strength they were left with. Damage left after every
 * participating card is exhausted is reported as `discarded` rather than
 * spilling to a non-contributing card.
 *
 * Pure and total: inputs are never mutated, a non-positive/`NaN`/infinite
 * `damage` or an empty participating set absorbs nothing, and the returned
 * entries are in the order the damage reached the members.
 *
 * @param contestedMembers The losing stack in the contested slot, each naming
 *   its owning side.
 * @param contestedSlot    The slot the contested stack occupies.
 * @param supporters       The losing side's contributing supporter stacks.
 * @param damage           The total reduction (the winning side's summed base
 *   strength in the resolver's own call).
 * @param rng              The seeded RNG for supporter order and equal-strength
 *   choices.
 * @returns The absorbed members in absorption order plus any discarded damage.
 */
export function applyLoserAttenuation(
  contestedMembers: readonly AttritionTargetMember[],
  contestedSlot: number,
  supporters: readonly LoserSupporterStack[],
  damage: number,
  rng: () => number = createAttritionRng(0, 0),
): { absorbed: readonly LoserAttenuationAbsorption[]; discarded: number } {
  if (!Number.isFinite(damage) || damage <= 0) {
    return { absorbed: [], discarded: 0 };
  }

  const absorbed: LoserAttenuationAbsorption[] = [];
  let remaining = Math.trunc(damage);
  const record = (entry: AttritionAbsorption, slotIndex: number): void => {
    absorbed.push({
      cardId: entry.cardId,
      side: entry.side,
      slotIndex,
      stackIndex: entry.stackIndex,
      strengthBefore: entry.strengthBefore,
      strengthAfter: entry.strengthAfter,
      removed: entry.removed,
    });
    remaining -= entry.strengthBefore - entry.strengthAfter;
  };

  // 1. The contested stack absorbs first, weakest member first.
  for (const entry of applyAttritionDamage(contestedMembers, remaining, rng)) {
    record(entry, contestedSlot);
  }

  // 2. Remaining damage spills to the contributing supporters in
  //    seeded-random order, each absorbing weakest-first the same way.
  if (remaining > 0) {
    for (const index of seededIndices(supporters.length, rng)) {
      if (remaining <= 0) {
        break;
      }
      const supporter = supporters[index]!;
      for (const entry of applyAttritionDamage(supporter.members, remaining, rng)) {
        record(entry, supporter.slotIndex);
      }
    }
  }

  return { absorbed, discarded: Math.max(0, remaining) };
}

/**
 * Options for {@link resolveBoardFaceOffs}.
 *
 * Every field is optional so existing callers keep their behaviour: each flag
 * defaults to its build-time resolver ({@link getFaceOffAttrition} /
 * {@link getFaceOffSupportSweep}) and the RNG to a slot-derived deterministic
 * stream. A caller that wants a session-seeded replay passes
 * `rng: createAttritionRng(state.seed, slotIndex, step)`.
 */
export interface ResolveBoardFaceOffsOptions {
  /**
   * Whether the attrition ruleset applies. Defaults to the build-time flag, so
   * an ordinary caller inherits the build's ruleset without threading it; an
   * explicit `false` is the test/tool override that keeps the shipped
   * arithmetic (the flag-off regression pin).
   */
  readonly attrition?: boolean;
  /**
   * Whether the **support-sweep** ruleset applies: when a side loses or ties a
   * slot, the adjacent-slot supporters that contributed its support bonus leave
   * with the champion's stack (RISE-0MW3FPLAN003MJ3P). Defaults to the
   * build-time flag ({@link getFaceOffSupportSweep}), so an ordinary caller
   * inherits the build's ruleset; an explicit `false` is the test/tool override
   * that pins the legacy removal scope (a face-off removes only the contested
   * slot's cards, so a supporting neighbour is never removed).
   *
   * Orthogonal to {@link attrition}: the sweep widens **which cards** leave,
   * attrition decides whether the **winner** pays. A wiped winner is
   * tie-equivalent, so it sweeps both sides' supporters.
   */
  readonly supportSweep?: boolean;
  /**
   * Whether the **loser-attenuation** ruleset applies: a lost face-off reduces
   * the losing side's participating cards (contested stack first, then its
   * contributing supporters in seeded-random order) by the winning side's
   * summed base strength instead of removing them, with only cards reduced to
   * zero leaving play. Defaults to the build-time flag
   * ({@link getFaceOffLoserAttenuation}), so an ordinary caller inherits the
   * build's ruleset; an explicit `false` is the test/tool override that pins the
   * shipped aftermath (wholesale losing removal + support sweep).
   *
   * Orthogonal to {@link attrition} and {@link supportSweep}: the winner still
   * pays attrition and a tie/wipe still sweeps both sides. It only replaces the
   * **loss** aftermath, so an exact tie (and an attrition wipe) keep today's
   * mutual-destruction removal.
   */
  readonly loserAttenuation?: boolean;
  /**
   * The seeded RNG used for equal-strength tie-breaks. Defaults to
   * `createAttritionRng(0, slotIndex)` — deterministic from the slot, so the
   * same board always resolves identically. Consulted when attrition applies
   * and two members share the weakest strength, and when loser attenuation
   * picks the supporter absorption order.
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
 * strength and the resulting
 * `min(SUPPORT_BONUS_PER_SLOT_CAP, ceil(sum / 2))` bonus (at most `+2`) — so
 * the renderer, the transcript, the adversary policy and tests all read the
 * same ids, strengths and bonus.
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
   * Every card id **this slot** removed: the losing stack's members on a win
   * (plus any winning member attrition reduced to zero), both stacks' members
   * on a **tie** or an attrition **wipe** (one entry per member either way).
   *
   * **Support sweep (RISE-0MW3FPLAN003MJ3P).** With the ruleset on, the swept
   * side's contributing supporters follow the champions in this list — every
   * member of each helper **stack** — so the record names the whole force the
   * contest cost. A card is listed **exactly once** across the resolution: a
   * helper stack that is itself a resolved losing stack stays where it was
   * first recorded (see {@link BoardFaceOffResolution.removedCardIds}).
   */
  readonly removedCardIds: readonly string[];
  /** The winner's side gains the losing stack's **summed base strength** in VP (0 on a tie). */
  readonly playerVp: number;
  /** The losing stack's **summed base strength** in VP for the adversary (0 on a tie). */
  readonly adversaryVp: number;
  /**
   * The attrition aftermath of a **won** contest (RISE-0MVXY8HA1006M5P8):
   * the damage, the paying side, whether it was wiped out and every member the
   * damage touched.
   *
   * **Absent** when the attrition ruleset is off — the shipped record is
   * unchanged — and on an exact-strength tie, which has no winner to pay. Present
   * on a win and on an attrition wipe; a wiped slot reports tie-equivalent
   * removal/VP fields (`winner`/`loser` `null`, no VP, no winning death year)
   * and is listed in {@link BoardFaceOffResolution.wipedSlots}, so a consumer can
   * tell a wipe from an exact tie.
   */
  readonly attrition?: SlotAttrition;
  /**
   * The loser-attenuation aftermath of a **lost** contest
   * (RISE-0MW7VGD1X0024R2X): the reduction, the losing side and every member
   * the reduction touched, in absorption order.
   *
   * **Absent** when the ruleset is off, on an exact-strength tie and on an
   * attrition wipe (all of which keep the mutual-destruction removal). Present
   * on a genuine loss; a member listed with `removed: false` survives at its
   * reduced strength, and a `removed: true` member leaves play.
   */
  readonly loserAttenuation?: SlotLoserAttenuation;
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
   * The ids of every card removed after the resolution: each losing stack's
   * members on a win (plus any winning member attrition reduced to zero), and
   * **both** tied or attrition-wiped stacks' members on a tie-equivalent slot.
   *
   * **Support sweep (RISE-0MW3FPLAN003MJ3P).** With the ruleset on, the swept
   * side's contributing supporters (every member of each helper stack) are
   * included too: the loser's helpers on a win, and **both** sides' helpers on
   * a tie or a wipe. Every id appears **exactly once**: a card recorded as its
   * own slot's removal is never re-added when an adjacent slot also reads it as
   * a helper, and slots are visited left → right, so the earlier slot owns the
   * entry.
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
   * The slots whose **victor was wiped out** by attrition (RISE-0MVXY8HA1006M5P8):
   * the damage was at least the winning stack's whole strength, so both stacks
   * left, nobody scored and the slot contributes no winning death year.
   *
   * Behaviourally tie-equivalent (the slot's `tie`/`outcome` read as a tie, and
   * the slot-0 shift / disposal rules follow the tie rule), but listed
   * **separately** from {@link tiedSlots}: an exact tie is a level contest and a
   * wipe is a won contest whose winner could not survive the aftermath. Always
   * empty when the attrition ruleset is off.
   */
  readonly wipedSlots: readonly number[];
  /**
   * The board after removal of the losing **stacks** (whole), plus — with the
   * support-sweep ruleset on — the swept side's contributing supporter stacks.
   */
  readonly swept: LoopBoard;
}

/**
 * Resolve the contested slots of a shared board (AC3).
 *
 * The immediate path ({@link resolveImmediateSlot}) calls this for the single
 * contested slot a placement formed; passing a **full** board resolves every
 * slot, which is what the retired board-end pipeline used to do.
 *
 * Per slot: total strength = the side's **summed base strength** +
 * {@link evaluateSupportBonus} (the supporting-actors bonus, parent AC1);
 * the **higher total wins**; the winner's side **scores the losing stack's
 * summed base strength** in VP (support never scores VP, parent AC4), and the
 * **entire losing stack is removed** from the board (`swept`) while the
 * winning stack is untouched. An **exact-strength tie** is a mutual
 * destruction: **both** stacks are removed, neither side scores, the slot
 * contributes no winning death year and is listed in
 * {@link BoardFaceOffResolution.tiedSlots} (RISE-0MVRMI7GR006QH44). Produces
 * an inspectable per-slot record carrying each side's stack membership, summed
 * base strength and {@link SupportBonus}.
 *
 * The immediate path ({@link resolveImmediateSlot}) reuses this function for
 * the contested slot, so the stack arithmetic is identical across the
 * resolution paths (parent A3).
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
 * costs the side its whole involvement: after the slot's own removal scope is
 * decided, the contributing adjacent-slot supporters of every **swept** side —
 * the loser on a win, both sides on a tie or an attrition wipe — are added to
 * the removal record and to `swept`, a helper **stack** whole. Only the
 * supporters that actually contributed ({@link SupportBonus.helpers}) are
 * swept: an ineligible neighbour, an opponent-side neighbour and an empty slot
 * contribute nothing and stay. The winner's supporters always survive. The
 * arithmetic — the bonus, the totals, the tie rule and the VP basis — is
 * untouched; only the removal scope widens.
 *
 * **Attrition (RISE-0MVXY8HA1006M5P8).** When the attrition ruleset applies
 * (`options.attrition`, defaulting to the build-time flag) a **won** slot costs
 * the victor: its stack absorbs the losing stack's **summed base strength** as
 * damage, weakest member first, with equal-strength members chosen from
 * `options.rng`. A member reduced to zero leaves play, so `swept` carries the
 * surviving members at their **reduced** effective strength. When the damage is
 * at least the winning stack's whole strength the victor is **wiped out**: both
 * stacks leave, nobody scores, the slot feeds no winning death year, and it is
 * listed in {@link BoardFaceOffResolution.wipedSlots} (tie-equivalent
 * behaviour, distinguished from an exact tie). With attrition off the record is
 * unchanged.
 */
export function resolveBoardFaceOffs(
  board: LoopBoard,
  options: ResolveBoardFaceOffsOptions = {},
): BoardFaceOffResolution {
  const attritionEnabled = options.attrition ?? getFaceOffAttrition();
  const supportSweepEnabled = options.supportSweep ?? getFaceOffSupportSweep();
  const loserAttenuationEnabled =
    options.loserAttenuation ?? getFaceOffLoserAttenuation();
  const faceOffs: SlotFaceOff[] = [];
  const winners: (BoardSide | null)[] = [];
  const winningDeathYears: number[] = [];
  const removedCardKeys = new Set<string>();
  const removedCardIds: string[] = [];
  const voidedSlots: number[] = [];
  const tiedSlots: number[] = [];
  const wipedSlots: number[] = [];
  // Surviving members whose effective strength attrition reduced, keyed like
  // `removedCardKeys` so a same-id card elsewhere is never touched.
  const damagedStrength = new Map<string, number>();
  /**
   * Record one card's removal **exactly once** across the whole resolution.
   *
   * The key is `side:slot:cardId:stackIndex`, so a same-id card on the other
   * side (or elsewhere on the board) is never touched. The guard is what makes
   * the support sweep and the slot's own removal scope compose: a helper stack
   * that is itself a resolved losing stack has already been recorded by its own
   * slot, and a stack swept as a supporter must not be recorded again when its
   * own slot resolves later (slots are visited left → right, so the earlier
   * slot owns the entry). With the sweep off the keys are disjoint by
   * construction, so the guard changes nothing.
   *
   * @param side      The side that owns the card.
   * @param cardSlot  The slot the card occupies (its own, never the contested one).
   * @param cardId    The card's spirit/adversary id.
   * @param stackIndex The member's position in its stack.
   * @param slotRecord The contested slot's own record to append to, or `null`
   *   when the removal belongs to an earlier slot (already recorded).
   */
  const recordRemoval = (
    side: BoardSide,
    cardSlot: number,
    cardId: string,
    stackIndex: number,
    slotRecord: string[] | null,
  ): void => {
    const key = `${side}:${cardSlot}:${cardId}:${stackIndex}`;
    if (removedCardKeys.has(key)) {
      return;
    }
    removedCardKeys.add(key);
    removedCardIds.push(cardId);
    slotRecord?.push(cardId);
  };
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
    // One support read-out **per stack**, never per member — the retired +1
    // chronological bonus is no longer part of the totals.
    const playerSupport = evaluateSupportBonus(board, 'player', slot);
    const adversarySupport = evaluateSupportBonus(board, 'adversary', slot);
    const playerTotal = playerBaseStrength + playerSupport.bonus;
    const adversaryTotal = adversaryBaseStrength + adversarySupport.bonus;
    const tie = playerTotal === adversaryTotal;
    // Three-way outcome (RISE-0MVRMI7GR006QH44): the higher total wins, and an
    // exact tie has **no winner** — both cards leave and nobody scores.
    const successor: BoardSide | null = tie
      ? null
      : playerTotal > adversaryTotal
        ? 'player'
        : 'adversary';

    // Attrition aftermath (parent AC2–AC5): a won contest damages the victor's
    // stack by the losing stack's **summed base strength**. The loop itself
    // lives once, in `applyAttritionDamage`, so no path can drift (AC6).
    let attrition: SlotAttrition | undefined;
    let wiped = false;
    if (attritionEnabled && successor !== null) {
      const winnerMembers = successor === 'player' ? playerMembers : adversaryMembers;
      const loserBaseStrength = successor === 'player' ? adversaryBaseStrength : playerBaseStrength;
      const absorbed = applyAttritionDamage(
        winnerMembers.map((member) => ({ ...member, side: successor })),
        loserBaseStrength,
        // A missing RNG still resolves deterministically: the slot is the
        // stream's context, so the same board always picks the same member.
        options.rng ?? createAttritionRng(0, slot),
      );
      // A support bonus can win a contest but can never absorb damage, so the
      // wipe test is the loser's damage against the winner's **summed stack
      // strength**.
      wiped = loserBaseStrength >= stackedBaseStrength(winnerMembers);
      attrition = { damage: loserBaseStrength, winner: successor, wiped, absorbed };
      if (!wiped) {
        for (const entry of absorbed) {
          damagedStrength.set(
            `${entry.side}:${slot}:${entry.cardId}:${entry.stackIndex}`,
            entry.strengthAfter,
          );
        }
      }
    }

    // A wipe is a **mutual destruction** only when the loser-attenuation
    // ruleset is off (the legacy baseline pins it byte-identical). With the
    // flag on (the shipped default) the wipe keeps its tie-shaped public
    // record — nobody scores, no winning death year, `wipedSlots` recorded,
    // the WIPED presentation intact — but the **losing** side is attenuated
    // instead of being swept: its contested stack absorbs the winner's base
    // strength (weakest-first) and then its contributing supporters in
    // seeded-random order, removal at zero only. The winner still pays the
    // full price: its whole stack leaves (it was wiped by the damage it
    // absorbed, AC4 unchanged).
    const tieEquivalent = tie || wiped;
    const outcome: 'player' | 'adversary' | 'tie' = tieEquivalent ? 'tie' : successor!;
    const winner: BoardSide | null = tieEquivalent ? null : successor;
    const loser: BoardSide | null = tieEquivalent
      ? null
      : successor === 'player'
        ? 'adversary'
        : 'player';
    // The slot's own removals, in member order. A **tie** removes both stacks
    // (a mutual destruction) and a flag-off **wipe** does too; a win removes
    // the whole losing stack while the winner's stack stays (at its reduced
    // strength under attrition). An attenuated wipe removes the winner's whole
    // stack (wiped by the price it paid) plus the loser's zero-reduced
    // members.
    const slotRemovedCardIds: string[] = [];
    // The loser-attenuation aftermath of a genuine loss **or an attenuated
    // wipe** (absent on an exact tie, a flag-off wipe and with the flag off).
    // Declared here so the sweep gate below reads it.
    let loserAttenuation: SlotLoserAttenuation | undefined;
    if (tieEquivalent) {
      if (wiped) {
        wipedSlots.push(slot);
      } else {
        tiedSlots.push(slot);
      }
      if (wiped && loserAttenuationEnabled) {
        // Graduated wipe (parent AC1/AC4): the losing side (the lower-total
        // side) absorbs the winner's base strength instead of leaving whole,
        // contested stack first (weakest-first) then its contributing
        // supporters in seeded-random order. Only zero-reduced members leave;
        // the survivors keep their reduced strength. The winner's own stack
        // leaves below via the attrition record (every member was wiped).
        const losingSide: BoardSide = successor === 'player' ? 'adversary' : 'player';
        const losingMembers = losingSide === 'player' ? playerMembers : adversaryMembers;
        const winnerBaseStrength =
          successor === 'player' ? playerBaseStrength : adversaryBaseStrength;
        const losingSupport = losingSide === 'player' ? playerSupport : adversarySupport;
        const supporterStacks = losingSupport.helpers.map((helper) => ({
          side: losingSide,
          slotIndex: helper.slotIndex,
          members: faceOffStackMembers(board, losingSide, helper.slotIndex).map((member) => ({
            ...member,
            side: losingSide,
          })),
        }));
        const attenuation = applyLoserAttenuation(
          losingMembers.map((member) => ({ ...member, side: losingSide })),
          slot,
          supporterStacks,
          winnerBaseStrength,
          options.rng ?? createAttritionRng(0, slot),
        );
        for (const entry of attenuation.absorbed) {
          if (entry.removed) {
            recordRemoval(
              entry.side,
              entry.slotIndex,
              entry.cardId,
              entry.stackIndex,
              slotRemovedCardIds,
            );
          } else {
            damagedStrength.set(
              `${entry.side}:${entry.slotIndex}:${entry.cardId}:${entry.stackIndex}`,
              entry.strengthAfter,
            );
          }
        }
        loserAttenuation = {
          damage: winnerBaseStrength,
          loser: losingSide,
          absorbed: attenuation.absorbed,
          discarded: attenuation.discarded,
        };
        // Record the winner's whole stack: it was wiped by the damage it paid.
        for (const entry of attrition?.absorbed ?? []) {
          if (entry.removed) {
            recordRemoval(
              entry.side,
              slot,
              entry.cardId,
              entry.stackIndex,
              slotRemovedCardIds,
            );
          }
        }
      } else {
        // Exact tie, and flag-off wipe: both stacks removed wholesale (the
        // mutual destruction the sweep gate below widens to both sides).
        // Keyed by the member's **own** side and slot as well as id: a card
        // id that names both a spirit and an adversary (a hand-built board)
        // must never sweep the other side's copy elsewhere on the board.
        for (const [side, members] of [
          ['player', playerMembers],
          ['adversary', adversaryMembers],
        ] as const) {
          for (const member of members) {
            recordRemoval(side, slot, member.cardId, member.stackIndex, slotRemovedCardIds);
          }
        }
      }
    } else {
      const losingMembers = outcome === 'player' ? adversaryMembers : playerMembers;
      const losingSide = loser!;
      if (loserAttenuationEnabled) {
        // Graduated defeat (RISE-0MW7VGD1X0024R2X): the losing side absorbs the
        // **winning** side's summed base strength, contested stack first
        // (weakest-first) then its contributing supporters in seeded-random
        // order. Only members reduced to zero leave play; survivors keep their
        // reduced strength on the swept board.
        const winnerBaseStrength =
          successor === 'player' ? playerBaseStrength : adversaryBaseStrength;
        const losingSupport = losingSide === 'player' ? playerSupport : adversarySupport;
        const supporterStacks = losingSupport.helpers.map((helper) => ({
          side: losingSide,
          slotIndex: helper.slotIndex,
          members: faceOffStackMembers(board, losingSide, helper.slotIndex).map((member) => ({
            ...member,
            side: losingSide,
          })),
        }));
        const attenuation = applyLoserAttenuation(
          losingMembers.map((member) => ({ ...member, side: losingSide })),
          slot,
          supporterStacks,
          winnerBaseStrength,
          options.rng ?? createAttritionRng(0, slot),
        );
        for (const entry of attenuation.absorbed) {
          if (entry.removed) {
            recordRemoval(
              entry.side,
              entry.slotIndex,
              entry.cardId,
              entry.stackIndex,
              slotRemovedCardIds,
            );
          } else {
            damagedStrength.set(
              `${entry.side}:${entry.slotIndex}:${entry.cardId}:${entry.stackIndex}`,
              entry.strengthAfter,
            );
          }
        }
        loserAttenuation = {
          damage: winnerBaseStrength,
          loser: losingSide,
          absorbed: attenuation.absorbed,
          discarded: attenuation.discarded,
        };
      } else {
        for (const member of losingMembers) {
          // Keyed by side and slot as well as id: a card id that names both a
          // spirit and an adversary (a hand-built board) must never sweep the
          // other side's copy elsewhere on the board.
          recordRemoval(losingSide, slot, member.cardId, member.stackIndex, slotRemovedCardIds);
        }
      }
      // Attrition removes a **winning** member whose strength the damage took
      // to zero (AC3). The losing stack keeps its place in the removal list
      // first; the absorbed members follow in absorption order.
      for (const entry of attrition?.absorbed ?? []) {
        if (!entry.removed) {
          continue;
        }
        recordRemoval(entry.side, slot, entry.cardId, entry.stackIndex, slotRemovedCardIds);
      }
    }
    // Support sweep (RISE-0MW3FPLAN003MJ3P): the contributing adjacent-slot
    // supporters of every **swept** side leave with their champion — the
    // loser's on a win, both sides' on a tie or an attrition wipe. Only the
    // helpers that actually contributed are read, so an ineligible neighbour,
    // an opponent-side neighbour and an empty slot contribute nothing and stay;
    // the winner's helpers are never touched. Each helper **stack** is swept
    // whole, because the support read-out sums the stack. `recordRemoval`
    // de-duplicates, so a helper stack that is also a resolved losing stack is
    // never counted twice.
    //
    // Loser attenuation replaces the loss sweep: when a genuine loss was
    // attenuated, the losing side's supporters are **reduced** (above) rather
    // than swept, so the sweep is skipped for that slot. A tie or an attrition
    // wipe still sweeps both sides (the mutual destruction is unchanged).
    if (supportSweepEnabled && loserAttenuation === undefined) {
      // The rule itself lives in `sweptSupporterStacks`, so the immediate path
      // applies the identical sweep scope.
      for (const {
        side: sweptSide,
        slotIndex: helperSlot,
      } of sweptSupporterStacks(tieEquivalent, loser, playerSupport, adversarySupport)) {
        for (const member of faceOffStackMembers(board, sweptSide, helperSlot)) {
          recordRemoval(
            sweptSide,
            helperSlot,
            member.cardId,
            member.stackIndex,
            slotRemovedCardIds,
          );
        }
      }
    }
    const playerVp = outcome === 'player' ? adversaryBaseStrength * FACE_OFF_VP_PER_STRENGTH : 0;
    const adversaryVp =
      outcome === 'adversary' ? playerBaseStrength * FACE_OFF_VP_PER_STRENGTH : 0;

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
      tie: tieEquivalent,
      outcome,
      winner,
      loser,
      loserCardId:
        outcome === 'player' ? adversary.cardId : outcome === 'adversary' ? player.cardId : null,
      removedCardIds: slotRemovedCardIds,
      playerVp,
      adversaryVp,
      ...(attrition ? { attrition } : {}),
      ...(loserAttenuation ? { loserAttenuation } : {}),
    });
    // Positional: a tied slot pushes `null` at its own index.
    winners.push(winner);
    // A tie has no winning card, so it contributes no death year (D1).
    if (outcome !== 'tie') {
      winningDeathYears.push(outcome === 'player' ? player.deathYear : adversary.deathYear);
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
    wipedSlots,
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
//    whole, the winner scores the losing stack's summed base strength in VP).
//    An **exact-strength tie** removes **both** stacks and scores nothing
//    (RISE-0MVRMI9F0007HXBW).
// 2. **Slot-0 conveyor shift** — when the resolving slot is **slot 0** the
//    winner additionally scores its **own** stack's summed base strength (VP
//    for both sides, intake Q6 A), **both** slot-0 stacks are removed (intake
//    Q7 A), and the remaining cards shift towards the present by the whole
//    leading gap (the lowest occupied slot becomes slot 0, so slot 4 empties).
//    A slot-0 winner that attrition leaves **alive** is exempt: only the losing
//    stack leaves, the winner holds slot 0 at its reduced strength, neither the
//    both-card VP nor the shift applies, and the cascade terminates because
//    slot 0 stays occupied (RISE-0MW6MIT3K006ODLN).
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
 * slot-0 winner that attrition leaves **alive** is the exception: only the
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
   * slot-0 stacks on a slot-0 resolution whose winner leaves, every member of
   * the losing stack otherwise — including a slot-0 winner that survives
   * attrition and therefore stays — plus — under attrition — any winning member
   * the damage took to zero, plus — with the support-sweep ruleset on — every
   * member of the swept side(s)' contributing adjacent-slot supporter stacks).
   * Exactly once per card, and the step's `next` board no longer holds any of
   * them. */
  readonly removedCardIds: readonly string[];
  /** The per-card disposal destinations this step records: each member of the
   * losing stack to its owner's face-up discard pile, each swept supporter stack
   * to its owner's discard pile as well (a swept card never leaves play without
   * a zone), and, under `instantFaceOff`, each member of the winning stack to the
   * bottom of its owner's draw deck. Empty under the shipped mechanics. */
  readonly disposals: readonly CardDisposal[];
  /**
   * The surviving members of the **winning** stack whose strength this step's
   * attrition damage lowered (RISE-0MVXY8I670004VOV).
   *
   * Absent when the attrition ruleset is off, on an exact tie or an attrition
   * wipe (no winner survives) and whenever no surviving member lost strength —
   * so a flag-off step is byte-identical to the pre-attrition record and the
   * state fold adds nothing. Members the damage removed are **not** listed:
   * `removedCardIds` already names them. Each entry is what the `resolve-slot`
   * fold persists on the board placement (as `strengthReduction`), which is what
   * makes the reduced strength survive into every later face-off.
   */
  readonly strengthReductions?: readonly StackStrengthReduction[];
  /**
   * The attrition aftermath of this step's **won** contest
   * (RISE-0MVXY8J160004XZC): the damage the winner paid, the paying side,
   * whether it was wiped out and every member the damage touched, in
   * absorption order.
   *
   * Copied verbatim from the shared resolver's {@link SlotFaceOff.attrition}, so
   * the immediate per-slot path, the slot-0 both-card/shift cascade and any
   * legacy full-board caller report the **same** damage for the same stacks
   * (parent AC6) — the step never re-derives it.
   *
   * Absent when the attrition ruleset is off (a flag-off step is byte-identical
   * to the pre-attrition record), on an **exact-strength tie** (no winner to
   * pay) and on a **voided** slot (no battle). Present on a win and on an
   * attrition **wipe**, where `wiped` is `true` — which is what distinguishes a
   * wipe from an exact tie even though every other field of the step behaves
   * like a tie.
   */
  readonly attrition?: SlotAttrition;
  /**
   * The loser-attenuation aftermath of this step's **lost** contest
   * (RISE-0MW7VGD1X0024R2X): the reduction the losing side absorbed, its side
   * and every participating member the reduction touched, in absorption order.
   *
   * Copied verbatim from the shared resolver's {@link SlotFaceOff.loserAttenuation},
   * so the immediate and end-of-board paths report the same aftermath (parent
   * AC6). Absent on a tie, an attrition wipe, with the flag off and on a
   * **voided** slot.
   */
  readonly loserAttenuation?: SlotLoserAttenuation;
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
 * Write attrition absorbances onto a board's surviving members.
 *
 * The shared resolver already removes every member reduced to zero, so this only
 * lowers the strength of survivors that absorbed a **partial** amount. Members
 * are matched by side, card id, stack position **and** slot, so a same-id card
 * elsewhere on the board (or on the other side) is never touched.
 *
 * Pure: returns the input array itself when nothing was absorbed, otherwise a
 * fresh array with the damaged members copied.
 */
function withAttritionDamage(
  cards: readonly BoardCard[],
  absorbed: readonly AttritionAbsorption[],
  slotIndex: number,
): readonly BoardCard[] {
  if (absorbed.length === 0) {
    return cards;
  }
  const damaged = new Map<string, number>();
  for (const entry of absorbed) {
    damaged.set(`${entry.side}:${entry.cardId}:${entry.stackIndex}`, entry.strengthAfter);
  }
  return cards.map((card) => {
    if (card.slotIndex !== slotIndex) {
      return card;
    }
    const strengthAfter = damaged.get(`${card.side}:${card.cardId}:${card.stackIndex}`);
    return strengthAfter === undefined ? card : { ...card, strength: strengthAfter };
  });
}

/**
 * Apply a loser-attenuation aftermath to the board's surviving members.
 *
 * Unlike {@link withAttritionDamage} (which damages only the resolving slot's
 * winning stack), a loser-attenuation spill can lower a supporter in an
 * **adjacent** slot, so the reduction is applied by the exact identity
 * `side:slotIndex:cardId:stackIndex`. Removed members are already absent from
 * the board, and a non-finite/absent list leaves the board byte-identical.
 */
function withLoserAttenuationDamage(
  cards: readonly BoardCard[],
  absorbed: readonly LoserAttenuationAbsorption[],
): readonly BoardCard[] {
  if (absorbed.length === 0) {
    return cards;
  }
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
 * Reuses {@link resolveBoardFaceOffs} for the arithmetic — the same summed
 * totals, tie rule, winner, loser and losing-stack summed-base VP as the shared
 * board resolver — so the immediate path cannot drift from it. A losing
 * **stack** leaves whole (every member). A slot-0
 * resolution (`shiftTimeline`, the build-time slot-0 shift flag
 * {@link getSlot0Shift}, RISE-0MWJ8K6TZ006UY94) normally adds the both-card
 * own-strength VP,
 * removes **both** slot-0 stacks and compacts the remaining timeline to the
 * front (the whole leading gap closes, not a fixed one slot). A slot-0 winner
 * that attrition leaves **alive** is exempt: only the losing stack leaves, the
 * winner holds slot 0 at its reduced strength and the timeline does not shift
 * (RISE-0MW6MIT3K006ODLN). With the flag **off** — the shipped default — slot 0
 * resolves exactly like a non-zero slot: on a win only the losing stack leaves
 * (the winner keeps slot 0), and a tie still removes **both** stacks (the
 * shared tie rule) but nothing shifts. Under
 * a disposing mechanic (`disposeWinner`, `instantFaceOff`) both stacks also
 * leave a **non-slot-0** resolution, each member with a recorded destination:
 * the winning stack's members to the bottom of their owner's draw deck, the
 * losing stack's members to their owner's discard pile (Appendix Q6 = A).
 *
 * **Attrition (RISE-0MVXY8HA1006M5P8).** The options are handed to
 * {@link resolveBoardFaceOffs}, so a won contest's damaged winner is read from
 * the shared record and the surviving members are written back to the board at
 * their **reduced** strength. The removal policy is unchanged: a wipe arrives
 * here as a tie-equivalent outcome, so it removes both stacks, shifts at slot 0
 * and disposes both stacks to discard exactly as an exact tie does.
 *
 * The aftermath is also copied onto the step as
 * {@link ImmediateFaceOffStep.attrition} (RISE-0MVXY8J160004XZC), so the
 * transcript, the renderer and the tests read the damage off the resolution
 * record instead of re-deriving it.
 *
 * **Support sweep (RISE-0MW3FPM1C000N7T6).** When the support-sweep ruleset
 * applies (`options.supportSweep`, defaulting to the build-time flag) the same
 * defeat rule the end-of-board resolver applies widens this step's removal
 * scope (parent AC5). The contributing adjacent-slot supporters of every
 * **swept** side leave with their champion — the loser's on a win, **both**
 * sides' on a tie or an attrition wipe — each helper **stack** whole and from
 * its **own** slot, recorded in
 * {@link ImmediateFaceOffStep.removedCardIds} exactly once. The **winner's**
 * supporters always survive. The sweep runs **before** the slot-0 shift, so a
 * swept slot-1 supporter is gone before the timeline slides left. Under the
 * disposing mechanic every swept supporter also carries a `discard`
 * destination, so no swept card leaves play without a zone. The arithmetic —
 * the bonus, the totals, the tie rule and the VP basis — is untouched; only the
 * removal scope widens.
 */
function resolveImmediateSlot(
  board: LoopBoard,
  slotIndex: number,
  shiftTimeline: boolean,
  disposeWinner: boolean,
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

  const winnerMembers =
    winner === 'player'
      ? faceOff.playerMembers
      : winner === 'adversary'
        ? faceOff.adversaryMembers
        : [];
  const loserMembers =
    loser === 'player'
      ? faceOff.playerMembers
      : loser === 'adversary'
        ? faceOff.adversaryMembers
        : [];

  // Disposal policy: every member of the losing stack leaves to its owner's
  // discard pile; under `instantFaceOff` every member of the winning stack
  // leaves too, appended to the bottom of its owner's draw deck (so it can be
  // drawn and replayed later). A tie has no winner to redeploy, so both tied
  // stacks go to their owners' discard piles. The shipped mechanics record no
  // destinations and keep the winning stack on the board.
  const bothMembers = [
    ...faceOff.playerMembers.map((member) => ({ member, side: 'player' as const })),
    ...faceOff.adversaryMembers.map((member) => ({ member, side: 'adversary' as const })),
  ];
  /**
   * The supporter stacks this defeat sweeps (RISE-0MW3FPM1C000N7T6).
   *
   * The rule itself is shared with the end-of-board resolver
   * ({@link sweptSupporterStacks}), so the two resolution paths can never
   * disagree: the loser's contributing helpers leave on a win, **both** sides'
   * on a tie or an attrition wipe, and the winner's supporters always survive
   * (parent AC5). Only the helpers that actually contributed are named — an
   * ineligible, opponent-side or empty neighbour contributes nothing and stays
   * — and each is swept as a whole **stack**, because the support read-out sums
   * the stack.
   */
  const supportSweepEnabled = options.supportSweep ?? getFaceOffSupportSweep();
  // Loser attenuation (RISE-0MW7VGD1X0024R2X) replaces the loss sweep: a losing
  // side's supporters are **reduced** rather than swept, so the sweep stands
  // down when the shared resolver reported an attenuated loss. A tie or an
  // attrition wipe keeps the mutual-destruction sweep (it has no loser).
  const attenuatedLoss = faceOff.loserAttenuation !== undefined;
  const sweptSupporters =
    supportSweepEnabled && !attenuatedLoss
      ? sweptSupporterStacks(isTie, loser, faceOff.playerSupport, faceOff.adversarySupport)
      : [];
  const disposals: CardDisposal[] = disposeWinner
    ? isTie
      ? bothMembers.map(({ member, side }) => ({
          cardId: member.cardId,
          side,
          destination: 'discard' as const,
        }))
      : winner !== null && loser !== null
        ? [
            ...winnerMembers.map((member) => ({
              cardId: member.cardId,
              side: winner,
              destination: 'deck' as const,
            })),
            ...loserMembers.map((member) => ({
              cardId: member.cardId,
              side: loser,
              destination: 'discard' as const,
            })),
          ]
        : []
    : [];
  // A swept supporter leaves play too, so under the disposing mechanic it must
  // carry a destination or a card would leave the board without a zone
  // (parent AC6, producer decision D4). It follows its side's **losing**
  // destination — its owner's face-up discard pile — and is appended after the
  // stacks' own entries, so the existing winner-deck / loser-discard ordering is
  // unchanged. A **winning** helper is never swept, so it is never disposed of.
  if (disposeWinner) {
    const disposed = new Set(disposals.map((entry) => `${entry.side}:${entry.cardId}`));
    for (const { side, slotIndex: helperSlot } of sweptSupporters) {
      for (const member of faceOffStackMembers(board, side, helperSlot)) {
        const key = `${side}:${member.cardId}`;
        if (disposed.has(key)) {
          continue;
        }
        disposed.add(key);
        disposals.push({ cardId: member.cardId, side, destination: 'discard' });
      }
    }
  }
  // A slot-0 resolution normally clears **both** stacks and shifts the
  // timeline, but with the attrition ruleset on a winner that survives the
  // aftermath stays at slot 0 at its reduced strength: only the losing stack
  // leaves and the timeline does not shift (RISE-0MW6MIT3K006ODLN). A winner
  // "survives" only on a won contest where attrition actually applied (a tie
  // and a wipe both leave `isTie` true) and the disposing mechanic is not
  // removing it (`disposeWinner` drains the winner to its deck).
  const winnerSurvives =
    !isTie && faceOff.attrition !== undefined && !disposeWinner;
  // A losing stack the attenuation did **not** remove keeps the contested slot
  // contested and stops the timeline shifting (RISE-0MW7VGD1X0024R2X): the
  // losing side stays at reduced strength beside the winner. The plan models
  // this on the shipped slot-0 winner-survives exception (RISE-0MW6MIT3K006ODLN).
  const loserSurvives =
    attenuatedLoss
    && !disposeWinner
    && faceOff.loserAttenuation!.absorbed.some((entry) => !entry.removed);
  // Remove both stacks on a tie (mutual destruction), under the disposing
  // mechanic (the winner leaves too), and on a slot-0 resolution whose winner
  // does **not** survive attrition and whose losing stack the attenuation did
  // not keep (the legacy both-card/shift rule). A tie-shaped **attenuated
  // wipe** is not a mutual destruction: the wiped winner's whole stack leaves
  // (recorded via the shared attrition record below) while the losing side's
  // survivors keep the contested slot, exactly like an attenuated loss
  // (RISE-0MW7VGD1X0024R2X).
  const removeBoth =
    (isTie && !attenuatedLoss)
    || disposeWinner
    || (shiftTimeline && !winnerSurvives && !loserSurvives);
  // The timeline shifts only when the slot-0 winner actually leaves play, so a
  // surviving winner (or a surviving attenuated loser) keeps slot 0 occupied and
  // the cascade terminates.
  const shifts = shiftTimeline && !winnerSurvives && !loserSurvives;
  /**
   * One removal's identity: `side:slot:cardId:stackIndex`.
   *
   * Keying on the side and the **slot** as well as the id is what keeps the
   * removal side-scoped and slot-scoped (RISE-0MVNABLJG000FLRQ): a card id that
   * names both a spirit and an adversary (a hand-built board) must never sweep
   * the other side's copy, and a swept supporter must leave **its own** slot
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
  const recordRemovalNow = (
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
  };
  if (removeBoth) {
    for (const member of faceOff.playerMembers) {
      recordRemovalNow('player', slotIndex, member.cardId, member.stackIndex);
    }
    for (const member of faceOff.adversaryMembers) {
      recordRemovalNow('adversary', slotIndex, member.cardId, member.stackIndex);
    }
  } else if (attenuatedLoss) {
    // The contested survivors stay; the members the reduction took to zero are
    // recorded by the shared loser-attenuation loop below (including a reduced
    // supporter in an adjacent slot).
  } else if (loser !== null) {
    for (const member of loserMembers) {
      recordRemovalNow(loser, slotIndex, member.cardId, member.stackIndex);
    }
  }
  // Loser attenuation removes a participating member the reduction took to zero
  // — in the contested stack **or** a contributing supporter in an adjacent
  // slot. Recorded unconditionally (deduped) so a supporter that leaves under
  // the disposing mechanic is still named, even when the slot's own stacks are
  // removed wholesale.
  for (const entry of faceOff.loserAttenuation?.absorbed ?? []) {
    if (!entry.removed) {
      continue;
    }
    recordRemovalNow(entry.side, entry.slotIndex, entry.cardId, entry.stackIndex);
  }
  // Attrition also removes a **winning** member whose strength the damage took
  // to zero, so the immediate board must drop it too even though the losing
  // stack is the only one a plain win removes. When the whole slot is removed
  // anyway (a slot-0 shift, a tie-equivalent wipe, `instantFaceOff`) every
  // member is already recorded, so the keyed de-duplication keeps it once.
  for (const entry of faceOff.attrition?.absorbed ?? []) {
    if (!entry.removed) {
      continue;
    }
    recordRemovalNow(entry.side, slotIndex, entry.cardId, entry.stackIndex);
  }
  // The sweep widens the removal scope beyond the resolving slot: each swept
  // supporter stack leaves from its **own** slot (so a swept slot-1 supporter is
  // gone before the slot-0 shift slides the timeline left), every member of the
  // stack is named, and the keyed de-duplication keeps an id in the record
  // exactly once even if that stack were also a resolved stack.
  for (const { side, slotIndex: helperSlot } of sweptSupporters) {
    for (const member of faceOffStackMembers(board, side, helperSlot)) {
      recordRemovalNow(side, helperSlot, member.cardId, member.stackIndex);
    }
  }
  // The **surviving** damaged members, for the state fold to persist
  // (RISE-0MVXY8I670004VOV): `strengthBefore − strengthAfter` becomes the
  // member's `strengthReduction` on the board, so every later rules read sees
  // the reduced strength. Only present when the ruleset damaged a survivor that
  // **stays on the board** — a slot-0 shift whose winner leaves, a wipe and
  // `instantFaceOff` all remove the winning stack, so a member of it has
  // nothing to persist — and a flag-off step keeps the pre-attrition record
  // shape. A slot-0 winner that survives attrition is exactly such a survivor:
  // it keeps slot 0 and its reductions must be reported (RISE-0MW6MIT3K006ODLN).
  const strengthReductions: StackStrengthReduction[] = removeBoth
    ? []
    : [
        // The winner-pays attrition survivors (the legacy shape: no slot, so the
        // fold defaults it to the resolving slot).
        ...(faceOff.attrition?.absorbed ?? [])
          .filter((entry) => !entry.removed)
          .map((entry) => ({
            cardId: entry.cardId,
            side: entry.side,
            stackIndex: entry.stackIndex,
            strengthBefore: entry.strengthBefore,
            strengthAfter: entry.strengthAfter,
          })),
        // The loser-attenuation survivors, each carrying its own slot because the
        // spill can leave a reduced supporter in an adjacent slot
        // (RISE-0MW7VGD1X0024R2X).
        ...(faceOff.loserAttenuation?.absorbed ?? [])
          .filter((entry) => !entry.removed)
          .map((entry) => ({
            cardId: entry.cardId,
            side: entry.side,
            slotIndex: entry.slotIndex,
            stackIndex: entry.stackIndex,
            strengthBefore: entry.strengthBefore,
            strengthAfter: entry.strengthAfter,
          })),
      ];

  // Slot 0 scores the winner its **own** stack's summed base strength (base
  // strengths, not the bonus-inflated total) in addition to the losing stack's
  // summed base strength. A **tie** scores nobody: the both-card award is the
  // winner's, and a tie has no winner (RISE-0MVRMI9F0007HXBW). A slot-0 winner
  // that **survives** attrition does not take the both-card award and scores
  // only the losing stack's base strength (RISE-0MW6MIT3K006ODLN).
  const winnerBaseStrength =
    winner === 'player'
      ? faceOff.playerBaseStrength
      : winner === 'adversary'
        ? faceOff.adversaryBaseStrength
        : 0;
  const ownStrengthVp = shifts && !isTie
    ? winnerBaseStrength * FACE_OFF_VP_PER_STRENGTH
    : 0;
  const playerVp = faceOff.playerVp + (winner === 'player' ? ownStrengthVp : 0);
  const adversaryVp =
    faceOff.adversaryVp + (winner === 'adversary' ? ownStrengthVp : 0);

  const survivors = board.cards.filter((card) => {
    // Every removal is keyed by side, **slot** and stack position, so a swept
    // supporter leaves from its own slot and a same-id card elsewhere on the
    // board (or on the other side) is never touched (RISE-0MVNABLJG000FLRQ).
    if (removedKeys.has(removalKey(card.side, card.slotIndex, card.cardId, card.stackIndex))) {
      return false;
    }
    if (card.slotIndex !== slotIndex) {
      return true;
    }
    // Anything else still standing at the resolving slot leaves only when the
    // slot's whole content is removed. On an attenuated loss the reduced
    // survivors of the losing stack **stay** in the contested slot.
    if (attenuatedLoss && !removeBoth) {
      return true;
    }
    return !removeBoth && card.side !== loser;
  });
  // The conveyor compacts the surviving row to slot 0 by closing the **whole**
  // leading gap, not a fixed one slot (RISE-0MW0VSK2Z0082YMF). The distance is
  // the lowest occupied slot among the survivors — read through the same helper
  // the `shift-timeline` transition uses — so the rules board and the folded
  // state can never disagree.
  const shiftDistance = shifts ? timelineShiftDistance({ cards: survivors }) : 0;
  const next: LoopBoard = {
    cards: withLoserAttenuationDamage(
      withAttritionDamage(
        shifts
          ? survivors.map((card) => ({ ...card, slotIndex: card.slotIndex - shiftDistance }))
          : survivors,
        // The shift already moved the slot indices, so apply the damage to the
        // surviving members by identity (side + stack position) rather than by
        // the pre-shift slot number.
        faceOff.attrition?.absorbed ?? [],
        shifts ? slotIndex - shiftDistance : slotIndex,
      ),
      // The loser-attenuation survivors keep their reduced strength, including
      // a reduced supporter in an adjacent slot (its own slot number is used, so
      // no shift remap is needed — a surviving loser never shifts).
      faceOff.loserAttenuation?.absorbed ?? [],
    ),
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
      tie: faceOff.tie,
      outcome,
      winner,
      loser,
      loserCardId: faceOff.loserCardId,
      playerVp,
      adversaryVp,
      bothCardVp: shifts && !isTie,
      ownStrengthVp,
      removedCardIds,
      disposals,
      // Only a step that actually damaged a survivor carries the field, so an
      // undamaged (or flag-off) step record is unchanged.
      ...(strengthReductions.length === 0 ? {} : { strengthReductions }),
      // The shared resolver's aftermath, reported verbatim (AC6): the immediate
      // path never re-derives the damage, so a wipe here is exactly the wipe a
      // legacy full-board call reports for the same stacks.
      ...(faceOff.attrition ? { attrition: faceOff.attrition } : {}),
      ...(faceOff.loserAttenuation ? { loserAttenuation: faceOff.loserAttenuation } : {}),
      shifted: shifts,
    },
    next,
  };
}

/** Options for {@link resolveImmediateFaceOffs}. */
export interface ResolveImmediateFaceOffsOptions extends ResolveBoardFaceOffsOptions {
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
   * The session seed for this resolution's equal-strength attrition
   * tie-breaks (RISE-0MVXY8J160004XZC).
   *
   * One call resolves a whole **cascade**, and every step is its own contest, so
   * a single stream would let one step's draws shift the next step's. When a
   * seed is supplied the entry point derives a stream **per step** —
   * `createAttritionRng(seed, slotIndex, stepIndex)` — so each step's tie-break
   * depends only on its own context and the same match seed replays the same
   * cascade. Ignored when {@link ResolveBoardFaceOffsOptions.rng} is supplied
   * (an explicit stream is the more specific contract); with neither, the shared
   * resolver's own deterministic default applies and the flag-off path is never
   * consulted.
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
 * - A contested **non-zero** slot resolves immediately with the existing
 *   face-off arithmetic; the losing **stack** leaves whole and the winner
 *   scores the losing stack's **summed base strength**. There is no shift. An
 *   **exact-strength tie** is a mutual destruction: **both** stacks leave,
 *   `winner`/`loser` are `null`, `outcome` is `'tie'`, `shifted` and
 *   `bothCardVp` are `false`, and neither side scores
 *   (RISE-0MVRMI9F0007HXBW).
 * - A contested **slot 0** plays as an ordinary slot unless the build-time
 *   slot-0 shift flag ({@link getSlot0Shift}) is on. Flag **off** (the shipped
 *   default): a slot-0 win scores only the losing stack's summed base strength
 *   and leaves the winner holding slot 0, and a slot-0 tie still removes both
 *   stacks but shifts nothing. Flag **on**: a slot-0 resolution additionally
 *   scores the winner its own stack's
 *   summed base strength, removes **both** slot-0 stacks (every member) and
 *   compacts every remaining card to the front by the whole leading gap (the
 *   lowest occupied slot becomes slot 0, so slot 4 empties). A slot-0
 *   **tie** still removes both stacks and still shifts, but awards `0` to both
 *   sides (`ownStrengthVp: 0`, `bothCardVp: false`). A slot-0 **win the winner
 *   survives** (attrition on) is the exception: only the losing stack leaves,
 *   the winner holds slot 0 at its reduced strength, `shifted` and
 *   `bothCardVp` are `false`, `ownStrengthVp` is `0`, and the winner still
 *   scores the losing stack's summed base strength (RISE-0MW6MIT3K006ODLN). The
 *   shift can re-contest slot 0, which resolves again in the same call — a
 *   **cascade** — and a cascaded contest that ties follows the same
 *   mutual-destruction rule.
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
 * **Attrition (RISE-0MVXY8HA1006M5P8).** `options.attrition` / `options.rng`
 * are handed to the shared resolver, so a won contest damages the winning stack
 * and the returned board carries the surviving members at their **reduced**
 * strength; a member reduced to zero leaves the board. Each step's
 * {@link ImmediateFaceOffStep.attrition} reports that aftermath verbatim, and a
 * surviving winner also reports its `strengthReductions` for the fold to
 * persist. A **wiped** winner comes back as a tie-equivalent outcome, so it
 * removes both stacks, awards nothing (no losing-strength and no own-strength
 * VP), shifts at slot 0 and disposes both stacks to discard under
 * `instantFaceOff` exactly as an exact tie does — the `wiped` marker is the only
 * difference between the two.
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
  const disposeWinner = mechanic === 'instantFaceOff';
  const steps: ImmediateFaceOffStep[] = [];
  let playerVpGained = 0;
  let adversaryVpGained = 0;
  let current = board;

  /**
   * The options for the step about to resolve, with its attrition tie-break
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
      rng: createAttritionRng(options.seed, slotIndex, steps.length),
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
    const resolved = resolveImmediateSlot(current, 0, slot0Shift, disposeWinner, stepOptions(0));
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
   * Whether the whole-timeline wall **ended** the match: a single side holds
   * every slot and the timeline-victory ruleset is on (Q2=A / Q3=A).
   */
  readonly wallEnded: boolean;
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
 * Whether a match has ended, and which end fired (AC2/Q2=A).
 *
 * The match ends when a side can make **no legal action at all**: no card to
 * place, no card to draw and no card to discard. Because discarding is always
 * legal while a side holds a card, that is exactly an **empty hand and an empty
 * deck** — the headless harness's `deck-exhausted` end. Last-slot occupancy is
 * deliberately **not** an end trigger (AC1).
 *
 * The match also ends when the **whole-timeline wall is complete** (Q2=A,
 * reversed 2026-11-12): a single side holds at least one of its **own**
 * characters in **every** timeline slot, so it has built the wall that wins the
 * match. The wall is an end trigger evaluated after every action, exactly like
 * the immobility clause; it no longer waits for deck exhaustion. When **both**
 * sides hold every slot, no single side controls the timeline, so the wall does
 * not end the match and the unchanged victory-point rule decides at the
 * immobility trigger (Q3=A / AC4).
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
  const wallEnded = timelineVictory && control.controllingSide !== null;
  return {
    over: playerImmobile || adversaryImmobile || wallEnded,
    immobileSides,
    playerImmobile,
    adversaryImmobile,
    controllingSide: control.controllingSide,
    wallEnded,
    outcome: evaluateConfirmedMatchOutcome(state.playerVp, state.adversaryVp),
  };
}
