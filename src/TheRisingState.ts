/**
 * 1916: The Rising — pure game state and phase state machine.
 *
 * This module is deliberately renderer-free. It defines the serialisable
 * {@link RisingState} record, the deterministic {@link RisingPhase} state
 * machine, and the pure helpers the rules layer composes.
 *
 * Core loop (confirmed, RISE-0MV75X0CS0059QL1; immediate face-off
 * progression, RISE-0MVPY83CA00335W3):
 *
 *   A **shared board of 5 slots** — at most one **stack** per side per slot,
 *   where a stack holds any number of same-side cards (card stacking,
 *   RISE-0MVOHRK1Z008MEN2). Each side starts with a 3-card hand (cap 5). Each
 *   turn a side either **draws** (free, no resources), **places** a card onto
 *   the board or **discards** hand card(s) to its face-up discard pile (the
 *   escape hatch when the placement gate leaves no legal slot). Under the
 *   shipped **draw-and-play** flag (`VITE_RISING_DRAW_AND_PLAY`, on,
 *   RISE-0MX1TETZA009I0AG) the turn may also be a **draw followed by a play or
 *   a discard**: the draw is optional, but a drawn turn must be followed by a
 *   play or a discard (a draw is never a standalone turn) and a side cannot
 *   draw twice. With the flag off the legacy single-action turn is kept — a
 *   draw ends the turn and the drawn card stays inert until the next turn. A placement
 *   may lay **several hand cards together into one slot** as the turn's single
 *   action (RISE-0MVSRUDCV0061WH0); it is atomic — a play that fails any gate
 *   places nothing. A discard may likewise carry the **whole selection** in
 *   one transition (RISE-0MW3UHJLT002YGCX), atomic in the same way. A side may
 *   instead **retire** a whole stack it owns from an **uncontested** timeline
 *   slot to that side's face-up discard pile (RISE-0MWKLL1DN003563D), which
 *   likewise spends the turn. Placement
 *   follows the
 *   **contested-vs-empty split** ({@link ./TheRisingOrdering},
 *   RISE-0MVPAAGM3008OJAB): a slot the opponent already holds is a
 *   **face-off** gated by the coexistence rule alone — legal whenever the two
 *   figures could have been alive at the same time, even if that leaves the
 *   combined timeline non-monotonic — while an **empty** slot keeps the
 *   **combined** occupied timeline — player *and* adversary cards — in
 *   non-decreasing order left → right. The `adversary-play` transition below
 *   rejects an illegal play with a readable `LegalityResult`, exactly like an
 *   occupied slot. A contested slot resolves **immediately** through the
 *   `resolve-slot` cadence below (higher summed base strength + support wins,
 *   the loser leaves, the winner scores the loser's strength; an exact-strength
 *   **tie** removes both stacks and scores nothing);
 *   when the build-time slot-0 shift flag (`getSlot0Shift`, off by default) is
 *   **on**, a resolved slot 0 also scores its winner's own strength and shifts
 *   the timeline towards the present, compacting the surviving row to slot 0; with
 *   the flag off slot 0 resolves like any other slot. The
 *   match ends when a side can make no legal action at all — an empty hand
 *   and an empty deck — or, under the timeline-victory ruleset, the moment a
 *   single side completes the whole-timeline wall; most VP wins (or the wall
 *   rule decides).
 *
 * **Symmetric coexistence gate (RISE-0MVLFQGU7002K8KY).** A slot may only be
 * contested by two figures who could have been alive at the same time: their
 * adult windows `[birth + 20, death]` must intersect, with a
 * shared boundary year counting as an overlap ({@link mayContestFigures}).
 * Since the split (RISE-0MVPAAGM3008OJAB) this is the **only** rule a
 * contested placement answers to — ordering binds empty-slot openings — and a
 * slot the placing side already occupies is a **stack target** gated by the same
 * coexistence rule alone (RISE-0MW6M3LBD001PDSW). The
 * `adversary-play` transition and the player's placement share it through the
 * one helper ({@link ./TheRisingOrdering.evaluatePlacementGate}), so neither
 * side can contest an impossible pair nor be blocked from its own stack by a
 * neighbour's death year, and the gate never applies the AI's win
 * rule. The defensive void guard in
 * {@link ./TheRisingRules.resolveBoardFaceOffs} covers a legacy save or
 * hand-built board that predates the rule.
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
  MOMENT_CARDS,
  ROSTER,
  deathYear,
  findMomentById,
  isMomentId,
  momentGateFigure,
  momentIdsForSide,
  momentSlotAdjustment,
  seedToNumber,
  type Adversary,
  type AdversaryDeck,
  type MomentDeck,
  type Roster,
  type Seed,
  type Spirit,
} from './TheRisingContent';
import type { LegalityResult } from '@rule-engine';
import { illegalAction, legalAction } from '@rule-engine';
import {
  evaluatePlacementGate,
  figureToBoardCard,
  type BoardCard,
  type BoardSide,
  type LoopBoard,
} from './TheRisingOrdering';
import {
  evaluateMoveStackOnTimeline,
  moveStackOnTimeline,
} from './TheRisingTimelineMove';
import { getDrawAndPlay } from './TheRisingDrawAndPlay';
import { getTurnDraw } from './TheRisingTurnDraw';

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
 * The retired `grace` and `board-resolution` phases (side-full end-of-round
 * trigger, RISE-0MVCG55LR0095AJJ) are gone with the legacy mechanic
 * (RISE-0MVRZKAKN002SFWM): the v5 payload no longer names them.
 *
 * The discard action (RISE-0MVLJDX0J0070QXV) is another **additive** extension
 * — no bump (`4` stays): the `discard` phase joins the union, and the two
 * face-up discard piles (`playerDiscard` / `adversaryDiscard`) are optional
 * payload fields that {@link deserializeRisingState} defaults to empty
 * arrays, so a v4 save written before the discard piles still loads and
 * round-trips unchanged. The structure guard accepts them; the loader
 * normalises their absence.
 *
 * Carrying **several** cards in one discard (RISE-0MW3UHJLT002YGCX) is an
 * event-shape change only — still **no bump**: `discard-spirit` takes an
 * ordered `spiritIds` set (the legacy single `spiritId` remains a one-element
 * set), events are not part of the wire format, and the pile stays a plain id
 * list, so no save shape moved.
 *
 * Retiring a timeline stack (RISE-0MWKLL1DN003563D) is likewise **additive** —
 * **no bump (`6` stays)**: it adds the `retire-spirit` / `adversary-retire`
 * events and reuses the existing `discard` phase, the `board` field and both
 * face-up discard piles, so no persisted field is added, an older save keeps
 * loading and the state round-trips byte-identically.
 *
 * The immediate-resolution cadence (under `progressiveFaceOff`,
 * RISE-0MVM8CQ6B002KMAZ) is another **additive** extension — **no bump (`4`
 * stays)**. It adds two events to {@link RisingEvent} (`resolve-slot`,
 * `shift-timeline`) and **no new persisted field and no new phase**: events
 * are not part of the wire format, the resolved board/VP/`lastFaceOff` are
 * expressed entirely with existing fields, and the cadence runs inside the
 * existing phases (`place`, `draw`, …) rather than needing a phase of its own
 * (adding one would have changed the documented phase list). The structural
 * guard therefore accepted every payload it accepted before, so no clean break
 * was due at that point. A clean break is only due when a mechanic can no
 * longer be expressed additively — which is exactly what the clock removal
 * below turned out to be.
 *
 * The stack-aware board shape (RISE-0MVSRU8Y3001CZGD) is another **additive**
 * extension — **no bump (`4` stays)**: the wire form of a board slot side may
 * be the legacy single placement (or `null`) **or** the new ordered-array
 * stack shape, and {@link deserializeRisingState} normalises the legacy form
 * to a one-card stack exactly as it defaults the discarded piles. An older
 * build reading a new stacked save fails the structural guard loudly rather
 * than loading silently — accepted, as forward compatibility is not offered
 * (recorded as a risky assumption on the item).
 *
 * The three-state face-off outcome (RISE-0MVRMIB7Z008P1HB) is another
 * **additive** extension — **no bump (`5` stays)**: {@link FaceOffRecord} gains
 * an explicit `outcome` (`'player'`/`'adversary'`/`'tie'`) in place of the
 * retired `playerWon` boolean, and {@link deserializeRisingState} normalises a
 * record written in the old shape (deriving the outcome from its stored
 * totals, so a legacy draw — which the old rule scored as a player win — loads
 * as the tie the current rule reads it as). The structural guard accepts both
 * shapes, exactly as it accepts both board slot shapes.
 *
 * **Bumped from `4` to `5`: `clock` leaves the state
 * (RISE-0MVRZKAKN002SFWM).** The death-date clock belonged to the retired
 * legacy progression mechanic and dies with it (parent RISE-0MVPY83CA00335W3),
 * so `clock` is removed from {@link RisingState}, from the serialised payload
 * and from the structural guard, and {@link RISING_STATE_VERSION} becomes `5`.
 * Unlike every
 * extension since v4 this **is** a clean break, so `risingStateSerializer` in
 * `src/TheRisingSaveLoad` gains a `migrate` hook: a v4 payload — with or
 * without the field — still loads, with `clock` dropped. Migration stays
 * **forward-only**: a payload from a newer schema is still rejected.
 *
 * {@link RISING_START_YEAR} and {@link RISING_FINAL_YEAR} remain: they are the
 * chronology's bounds, still quoted by the help copy. The immediate-resolution
 * timeline shift does **not** read them (the shift is a pure board move), so
 * they stay as content constants rather than state machinery.
 *
 * **Bumped from `5` to `6`: the retired +1 chronological bonus leaves the
 * persisted face-off record (RISE-0MVTU0HG7002DZWM).** `lastFaceOff` carried a
 * `placementBonus` field folded from the resolution's chronological bonus. With
 * the bonus retired, the field is removed from {@link FaceOffRecord} and from
 * the structural guard, and {@link RISING_STATE_VERSION} becomes `6`. The save
 * layer gains a v5 → v6 `migrate` step that drops `lastFaceOff.placementBonus`,
 * so a v5 checkpoint still loads; a newer-than-current payload still fails.
 *
 * The **persisted damage reduction** (RISE-0MVXY8I670004VOV) is another
 * **additive** extension — **no bump (`6` stays)**: a board placement may carry
 * an optional `strengthReduction` recording how many strength points the
 * symmetric face-off exchange has taken off **that card on the board**. An absent field (the default) means
 * undamaged, so an undamaged board serialises exactly as before and a v5
 * checkpoint loads as a reduction-free board, while a damaged board
 * round-trips byte-identically. `stateBoardToLoopBoard` applies the reduction
 * to the `BoardCard` every rules read consumes and the `resolve-slot` fold
 * stores it, so the damage persists without touching the authored roster data.
 *
 * **Bumped from `6` to `7`: the key-moments deck plumbing
 * (RISE-0MWJ74HWP002J54C).** Each side's draw deck and hand become a
 * **composed draw stream** — figure ids and moment ids interleaved in one
 * string array — and a board placement gains an optional `momentId` recording
 * the moment played onto that figure. Both are **additive** at the wire level
 * (the streams are still plain string arrays, and an absent `momentId` means no
 * moment), so a v6 save still loads through the v6→v7 migration — a version
 * stamp rather than a data transform — and the structural guard is extended to
 * accept the new shape and reject a malformed `momentId`.
 * **Bumped from `7` to `8`: the final-chance grant (RISE-0MX1TBYQ4005NWI3).**
 * A completed whole-timeline wall no longer ends the match on the action that
 * completes it: the opponent is granted **exactly one** final turn to break it
 * (a face-off win or an exact tie breaks the wall, Q2=B). The grant is a real,
 * persisted part of the rules state — {@link RisingState.finalChance}, a
 * {@link FinalChanceGrant} naming the wall-builder, the opponent owed the turn
 * and the turn it belongs to — so a save taken mid-chance resumes in the
 * chance, and the command-layer whole-state undo/redo restores it exactly.
 * {@link RISING_STATE_VERSION} becomes `8`; the v7→v8 `migrate` step adds
 * `finalChance: null` (a v7 save was written before the grant existed, so it
 * resumes with no pending chance), and the structural guard validates the new
 * field. The stamp is a **data transform** (the field is added), unlike the
 * v6→v7 re-stamp.
 */
export const RISING_STATE_VERSION = 9;

/** The phase of a game session. */
export type RisingPhase =
  | 'idle'            /** Session start / between rounds. */
  | 'draw'            /** A card was drawn from the deck into a hand. */
  | 'place'           /** A card was placed on the shared board. */
  | 'discard'         /** A hand card was discarded to its side's face-up discard pile (escape hatch when no legal placement exists, RISE-0MVLJDX0J0070QXV). */
  | 'game-over';      /** The match has ended: a side can make no legal action at all (immobility), or a side completed the whole-timeline wall (RISE-0MW7V58ZP0058NMI). */

/** All phases. */
export const RISING_PHASES: readonly RisingPhase[] = [
  'idle',
  'draw',
  'place',
  'discard',
  'game-over',
];

/** Type guard for {@link RisingPhase}. */
export function isRisingPhase(value: unknown): value is RisingPhase {
  return typeof value === 'string' && (RISING_PHASES as readonly string[]).includes(value);
}

/** The year the Rising timeline starts at. */
export const RISING_START_YEAR = 1169;

/** The year the Rising timeline reaches its final chapter (the Easter Rising). */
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
  /**
   * How many strength points the face-off damage exchange has taken off this
   * card **on the board** (RISE-0MVXY8I670004VOV): `0`/absent means undamaged.
   *
   * Additive and optional, so an undamaged board serialises exactly as it did
   * before the field existed and a checkpoint written without it loads as a
   * reduction-free board (no {@link RISING_STATE_VERSION} bump — the stacking
   * and three-way-outcome precedent). It is a **board** fact and never a
   * roster edit: `ROSTER`/`ADVERSARIES` keep the authored strength, every rules
   * read sees `authored − strengthReduction` through the rules layer's
   * `stateBoardToLoopBoard`, and a card that leaves the board for a zone leaves
   * its reduction behind, so it returns to play at authored strength (A2).
   */
  readonly strengthReduction?: number;
  /**
   * Legacy figure-attached key-moment id that v7–v8 saves carried on a figure
   * (RISE-0MWJH85S0002N6J3). A slot-bound moment now lives on
   * {@link BoardSlot.playerMomentId} / {@link BoardSlot.adversaryMomentId}
   * (schema v9), and the v8→v9 migration strips this field from every
   * placement; the structural guard still accepts a well-formed value so an
   * older payload parses cleanly.
   */
  readonly momentId?: string;
}

/** An adversary card committed to a board slot. */
export interface AdversaryPlacement {
  /** The adversary's stable id. */
  readonly adversaryId: string;
  /** The adversary's era chapter id. */
  readonly eraId: string;
  /**
   * How many strength points the face-off damage exchange has taken off this
   * card **on the board** (RISE-0MVXY8I670004VOV): `0`/absent means undamaged. See
   * {@link SpiritPlacement.strengthReduction} for the full contract.
   */
  readonly strengthReduction?: number;
  /**
   * Legacy figure-attached key-moment id (schema v7–v8); see
   * {@link SpiritPlacement.momentId}.
   */
  readonly momentId?: string;
}

/**
 * One placement of a **play**, tagged with the board slot it targets.
 *
 * A play (RISE-0MVSRUDCV0061WH0) is the turn's **single action**: one card, or
 * several hand cards laid **together into one slot**. Tagging each entry with
 * its slot lets the reducer refuse a play that spans two slots in one event —
 * `[slot 0, slot 1]` is never one action — instead of silently picking one.
 */
export interface SlotPlacement<TPlacement> {
  /** The board slot this placement targets. */
  readonly slotIndex: number;
  /** The card data committed to that slot. */
  readonly placement: TPlacement;
}

/**
 * The shape of the `place-spirit` and `adversary-play` events
 * (RISE-0MVSRUDCV0061WH0): one slot's **play**.
 *
 * The canonical form is a `placements` list tagged with the slots it targets;
 * every entry must target the **same** slot, and the whole list applies or
 * none of it does (atomic). A single placement (`slotIndex` + `placement`) is
 * accepted as a one-element play so the turn controller, the headless harness
 * and existing single-card callers need no branch — both forms are normalised
 * to the same list before validation, so there is one apply path rather than a
 * parallel one.
 */
export type PlayEvent<TPlacement> =
  | {
      readonly placements: readonly SlotPlacement<TPlacement>[];
      readonly slotIndex?: undefined;
      readonly placement?: undefined;
    }
  | {
      readonly placements?: undefined;
      readonly slotIndex: number;
      readonly placement: TPlacement;
    };

/**
 * One slot of the shared board: an ordered **stack** of same-side cards.
 *
 * The card-stacking epic (RISE-0MVOHRK1Z008MEN2) turns a slot into a per-side
 * ordered list — a slot holds at most one **stack** per side, bottom to top,
 * and a stack holds any number of same-side cards (no depth cap; the hand
 * cap, deck size and board size limit it only indirectly). An empty side is
 * the empty array.
 *
 * The stack-aware accessors ({@link stackMembers}, {@link stackDepth},
 * {@link topOfStack}, {@link stackStrength},
 * {@link stackRepresentativeDeathYear}) are the **single way** to read a
 * side's stack (RISE-0MVSRU8Y3001CZGD): the rest of the codebase never
 * indexes these arrays directly.
 */
export interface BoardSlot {
  /** The player's stack in this slot, bottom to top (empty when the side is empty). */
  readonly player: readonly SpiritPlacement[];
  /** The adversary's stack in this slot, bottom to top (empty when the side is empty). */
  readonly adversary: readonly AdversaryPlacement[];
  /**
   * The player-owned moment bound to this slot, if any (schema v9). A moment
   * occupies a slot (at most one moment per slot across both sides) and lifts
   * every allied character standing there. Optional so an empty slot
   * serialises without the field.
   */
  readonly playerMomentId?: string;
  /**
   * The adversary-owned moment bound to this slot, if any (schema v9). See
   * {@link BoardSlot.playerMomentId}.
   */
  readonly adversaryMomentId?: string;
}

/** Which play triggered a face-off. */
export type FaceOffDirection = 'player-play' | 'adversary-play';

/**
 * The three-state result of a face-off.
 *
 * A decided battle names its winning side; an **exact-strength tie** has no
 * winner at all — both stacks leave the board and neither side scores
 * (RISE-0MVRMIB7Z008P1HB). The old `playerWon: boolean` could not express
 * that third state (it read a draw as a player win).
 */
export type FaceOffOutcome = 'player' | 'adversary' | 'tie';

/**
 * A resolved board face-off: the two battling stacks and their outcome.
 *
 * Written to {@link RisingState.lastFaceOff} whenever a face-off resolves so
 * the scene can animate the winner/loser and the VP pop, and so checkpoints
 * restore the most recent battle exactly.
 *
 * Under the immediate-resolution cadence (`progressiveFaceOff`) a slot-0
 * resolution removes **both** slot-0 stacks — the winning stack leaves because
 * of the conveyor shift, not because it lost — but `loserRemoved` still names
 * the battle loser; the winner's departure is expressed by the
 * {@link SlotResolution} record the `shift-timeline` event follows.
 *
 * A **tie** is a mutual destruction (RISE-0MVRMIB7Z008P1HB): the record's
 * `outcome` is `'tie'`, `loserRemoved` is `null` (both stacks left, so no side
 * is left to name) and both VP figures are `0`.
 *
 * **Stacks (RISE-0MVSRUDWZ001OST1).** The record exposes each side's stack
 * membership and summed base strength (optional so a record written before
 * stacking folds unchanged); `spiritStrength` is the player stack's summed base
 * strength.
 */
export interface FaceOffRecord {
  /** The board slot the battle took place at. */
  readonly slotIndex: number;
  /** The player stack's representative member id. */
  readonly spiritId: string;
  /** The adversary stack's representative member id. */
  readonly adversaryId: string;
  /** The player stack's **summed base strength** (before the support bonus). */
  readonly spiritStrength: number;
  /** The player's total strength (summed base + support). */
  readonly playerTotal: number;
  /** The adversary's total strength. */
  readonly adversaryTotal: number;
  /**
   * The three-state result: the winning side, or `'tie'` when the two totals
   * were exactly equal (RISE-0MVRMIB7Z008P1HB). A tie is a mutual
   * destruction — both stacks leave and neither side scores — so the retired
   * `playerWon: boolean` could not express it.
   */
  readonly outcome: FaceOffOutcome;
  /**
   * Which side's stack was removed from the board — `null` on a **tie**, where
   * **both** stacks leave and nothing is left to name.
   */
  readonly loserRemoved: 'player' | 'adversary' | null;
  /** The victory points the player gained from the winner's scoring rule. */
  readonly playerVp: number;
  /** The victory points the adversary gained from the winner's scoring rule. */
  readonly adversaryVp: number;
  /** Which play triggered the face-off. */
  readonly direction: FaceOffDirection;
  /** The player's stack, bottom to top (absent on a record written before stacking). */
  readonly spiritMembers?: readonly ResolvedStackMember[];
  /** The adversary's stack, bottom to top (absent on a record written before stacking). */
  readonly adversaryMembers?: readonly ResolvedStackMember[];
  /** The player stack's summed base strength (`Σ spiritMembers[].strength`). */
  readonly spiritBaseStrength?: number;
  /** The adversary stack's summed base strength (`Σ adversaryMembers[].strength`). */
  readonly adversaryBaseStrength?: number;
  /**
   * Every card id this face-off removed from the board (RISE-0MWKP0U1U008KN6T
   * AC5). Optional so a record written before the damage-based award loads
   * unchanged; the current rules layer always populates it.
   */
  readonly removedCardIds?: readonly string[];
  /**
   * The opposing cards whose base strengths produced
   * {@link FaceOffRecord.playerVp} / {@link FaceOffRecord.adversaryVp}
   * (RISE-0MWKP0U1U008KN6T AC5) — empty when the record scores nothing.
   */
  readonly vpBasisCardIds?: readonly string[];
}

/**
 * The outcome of one immediate slot resolution (`progressiveFaceOff`).
 *
 * Carried by the `resolve-slot` event and produced by the rules layer
 * (`ImmediateFaceOffStep` in {@link ./TheRisingRules}), which satisfies this
 * interface structurally — the state module cannot import the rules layer
 * (that would be a cycle), so the fold input is declared here and the
 * resolution arithmetic stays with the rules. The reducer applies the removals and VP
 * deltas verbatim (validating them structurally: every removed card must be on
 * the contested slot or a swept supporter stack the record's support read-out
 * names, the loser must be the losing side's card, a **tied** step removes every
 * member of both stacks and scores nothing, a shift is only ever a slot-0
 * both-card resolution **or a slot-0 tie** — both of which only the build-time
 * slot-0 shift flag (`getSlot0Shift`, off by default) produces) and `shift-timeline`
 * performs the left shift the record calls for. The per-side support read-out
 * (parent AC5) rides along on the record and is accepted unchanged.
 */

/**
 * One side's support read-out as the state fold accepts it (parent AC5).
 *
 * A structural mirror of the rules layer's `SupportBonus` — the state module
 * cannot import the rules layer (cycle), so the shape is declared here and the
 * rules' record satisfies it structurally. Carries the helper card ids, each
 * helper's base strength and the resulting support bonus so the fold input is
 * self-describing to consumers that re-read the resolved step.
 */
export interface PerSideSupport {
  /** Every eligible helper, in left → right slot order (at most two). */
  readonly helpers: readonly {
    /** The helper's spirit or adversary id. */
    readonly cardId: string;
    /** The board slot the helper occupies (immediately left or right of the champion). */
    readonly slotIndex: number;
    /** The helper's **base** strength (`1`–`3`). */
    readonly strength: number;
  }[];
  /** The helper card ids, in the same order as {@link PerSideSupport.helpers}. */
  readonly helperIds: readonly string[];
  /** The sum of the helpers' base strengths. */
  readonly totalStrength: number;
  /** `ceil(totalStrength / 2)`. */
  readonly bonus: number;
}

export interface SlotResolution {
  /** The board slot that resolved. */
  readonly slotIndex: number;
  /** The player stack's representative member id. */
  readonly playerId: string;
  /** The adversary stack's representative member id. */
  readonly adversaryId: string;
  /** The player stack's **summed base strength** (before the support bonus). */
  readonly playerStrength: number;
  /** The player's support: helper ids, base strengths and the support bonus (parent AC5). */
  readonly playerSupport: PerSideSupport;
  /** The adversary's support: helper ids, base strengths and the support bonus (parent AC5). */
  readonly adversarySupport: PerSideSupport;
  /** The player's total strength (summed base + bonuses). */
  readonly playerTotal: number;
  /** The adversary's total strength. */
  readonly adversaryTotal: number;
  /**
   * The three-state result: the winning side, or `'tie'` when both totals are
   * exactly equal (RISE-0MVRMI9F0007HXBW).
   */
  readonly outcome: FaceOffOutcome;
  /**
   * The winning side, or `null` on a **tie** — a tied slot has no winner and
   * removes both stacks (RISE-0MVRMI9F0007HXBW).
   */
  readonly winner: BoardSide | null;
  /** The losing **stack**'s representative member id, or `null` on a tie. */
  readonly loserCardId: string | null;
  /** Victory points the player gains this step — the damage-based award (RISE-0MWKP0U1U008KN6T AC1; `0` on a tie, on a loss and on a mutual wipe). */
  readonly playerVp: number;
  /** Victory points the adversary gains this step (see {@link SlotResolution.playerVp}). */
  readonly adversaryVp: number;
  /**
   * The opposing cards whose base strengths produced this step's VP award
   * (RISE-0MWKP0U1U008KN6T AC5), empty when the step scores nothing.
   *
   * Optional so a persisted record written before the damage-based award folds
   * unchanged; the rules layer always populates it.
   */
  readonly vpBasisCardIds?: readonly string[];
  /**
   * **Retired** (Q9/AC4): the legacy slot-0 both-card own-stack award no longer
   * exists, so the rules layer always reports `false`. Kept in the fold input
   * so an older record still parses; a `true` value is still validated against
   * the shift it used to require.
   */
  readonly bothCardVp: boolean;
  /** Every card id this step removes from the board (every member of both
   * slot-0 stacks on a shift, **both** stacks on a tie, every member of the
   * losing stack otherwise, plus any member the damage exchange reduced to
   * zero on either side, which {@link SlotResolution.exchange} must name)
   * **and**, when the support-sweep ruleset is on, every member of the
   * contributing adjacent-slot supporter stacks of the swept side(s)
   * (RISE-0MW3FPMTK004KAT5). A swept supporter is removed from **its own** slot,
   * not the resolving one. */
  readonly removedCardIds: readonly string[];
  /** Whether the timeline shifts towards the present after this step (only a
   * slot-0 resolution, and only when the build-time slot-0 shift flag is on —
   * with the flag off no step ever shifts). The shift closes the whole leading gap, so the
   * surviving row always re-opens at slot 0 (RISE-0MW0VSK2Z0082YMF). */
  readonly shifted: boolean;
  /**
   * The player's stack, bottom to top (`RISE-0MVSRUDWZ001OST1`).
   *
   * Optional so a v4 record written before stacking still folds unchanged
   * (purely additive — no new persisted field and no
   * {@link RISING_STATE_VERSION} bump); the rules layer always populates it.
   */
  readonly playerMembers?: readonly ResolvedStackMember[];
  /** The adversary's stack, bottom to top (optional for a pre-stacking record). */
  readonly adversaryMembers?: readonly ResolvedStackMember[];
  /** The player stack's summed base strength (`Σ playerMembers[].strength`). */
  readonly playerBaseStrength?: number;
  /** The adversary stack's summed base strength (`Σ adversaryMembers[].strength`). */
  readonly adversaryBaseStrength?: number;
  /**
   * The per-card disposal destinations this step records.
   *
   * Empty or absent under the shipped mechanics (a resolved card simply leaves
   * play with no zone bookkeeping). Under `instantFaceOff` **every** resolved
   * card leaves the board with a destination: each member of the losing stack
   * is pushed to its owner's face-up discard pile (`discard`) and each member of
   * the winning stack is appended to the bottom of its owner's draw deck
   * (`deck`). A swept supporter stack also carries a `discard` destination, so no
   * card leaves play without a zone (RISE-0MW3FPMTK004KAT5). Optional so a v4
   * record written before the third mechanic still
   * folds unchanged (purely additive — no new persisted field and no
   * {@link RISING_STATE_VERSION} bump).
   */
  readonly disposals?: readonly SlotDisposal[];
  /**
   * The surviving members that absorbed face-off damage this step
   * (RISE-0MVXY8I670004VOV), on either side.
   *
   * Absent on an exact tie and whenever no surviving member lost strength, so
   * a resolution written before the field existed folds exactly as before. Each entry names the member by side,
   * id and stack position, and the fold adds
   * `strengthBefore − strengthAfter` to that member's persisted
   * {@link SpiritPlacement.strengthReduction} /
   * {@link AdversaryPlacement.strengthReduction}, so every later rules read
   * sees the reduced strength. A member the damage took to zero is **removed**
   * (already in {@link SlotResolution.removedCardIds}) and is never listed here.
   */
  readonly strengthReductions?: readonly StackMemberReduction[];
  /**
   * The step's **simultaneous damage exchange**, as the `resolve-slot` fold
   * accepts it ({@link SlotExchangeAftermath}).
   *
   * A structural mirror of the rules layer's `SlotDamageExchange` (the state
   * module cannot import the rules layer — a cycle), so an
   * `ImmediateFaceOffStep` satisfies it as-is. The fold reads it to account for
   * every card the damage took to zero on **either** side (contested slot or a
   * contributing supporter slot) and every survivor it left reduced.
   */
  readonly exchange?: SlotExchangeAftermath;
}

/**
 * One member the face-off damage touched, as the `resolve-slot` fold accepts it
 * ({@link SlotSideExchangeAftermath.absorbed}).
 *
 * A structural mirror of the rules layer's `DamageAbsorption`: the member's
 * slot, stack position and effective strength before and after the damage, plus
 * the `removed` marker (`true` exactly when the damage took the member to zero,
 * so it leaves play).
 */
export interface SlotDamageAbsorption {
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
  /** The strength left after absorption (`0` exactly when removed). */
  readonly strengthAfter: number;
  /** Whether the member was removed from play (`strengthAfter === 0`). */
  readonly removed: boolean;
}

/**
 * One side's half of a contested slot's exchange, as the `resolve-slot` fold
 * accepts it.
 *
 * A structural mirror of the rules layer's `SlotSideDamage`: the side's
 * participating strength (`dealt`), every member the opposing damage touched in
 * absorption order, and any discarded remainder.
 */
export interface SlotSideExchangeAftermath {
  /** The side's participating strength, dealt as damage to the opponent. */
  readonly dealt: number;
  /** The opposing damage this side absorbed, in absorption order. */
  readonly absorbed: readonly SlotDamageAbsorption[];
  /** Damage left once every participating card was exhausted (discarded). */
  readonly discarded: number;
}

/**
 * The full simultaneous exchange of one contested slot, as the `resolve-slot`
 * fold accepts it.
 *
 * A structural mirror of the rules layer's `SlotDamageExchange`: both halves are
 * reported, so the fold can validate removals and reductions on either side.
 */
export interface SlotExchangeAftermath {
  /** The player's exchange: what it dealt and what it absorbed. */
  readonly player: SlotSideExchangeAftermath;
  /** The adversary's exchange: what it dealt and what it absorbed. */
  readonly adversary: SlotSideExchangeAftermath;
}

/**
 * One member of a side's stack as a fold input exposes it
 * (`RISE-0MVSRUDWZ001OST1`).
 *
 * A structural mirror of the rules layer's `FaceOffStackMember` — the state
 * module cannot import the rules layer (cycle), so the shape is declared here
 * and the rules' record satisfies it structurally. Carries the member's id,
 * base strength, death year and stack position so a consumer re-reading the
 * record describes the stack without the board.
 */
export interface ResolvedStackMember {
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
 * One surviving member's face-off damage, as the `resolve-slot` fold accepts
 * it (RISE-0MVXY8I670004VOV).
 *
 * A structural mirror of the rules layer's `StackStrengthReduction` — the state
 * module cannot import the rules layer (a cycle), so the shape is declared here
 * and the rules' `ImmediateFaceOffStep.strengthReductions` satisfies it
 * structurally. `strengthBefore` is the member's effective strength as the
 * damage reached it and `strengthAfter` the remainder; the **difference** is
 * the reduction the fold adds to the member's persisted
 * {@link SpiritPlacement.strengthReduction} / {@link AdversaryPlacement.strengthReduction}.
 * Removed members (`strengthAfter === 0`) are never reported here — they are
 * removed from play, which the existing removal fields already express.
 */
export interface StackMemberReduction {
  /** The absorbed member's spirit or adversary id. */
  readonly cardId: string;
  /**
   * The side that owns the member — either side can absorb face-off damage, so
   * the record names it explicitly.
   */
  readonly side: BoardSide;
  /**
   * The slot the reduced member occupies. Omitted for a reduction at the
   * resolving slot; present for a reduction in a supporter slot beside the
   * contest. The fold defaults an absent value to the resolving slot.
   */
  readonly slotIndex?: number;
  /** The member's position within its stack (`0` = bottom, ascending). */
  readonly stackIndex: number;
  /** The member's effective strength as the damage reached it. */
  readonly strengthBefore: number;
  /** The strength left after absorption (`> 0`, since a removed member is not reported). */
  readonly strengthAfter: number;
}

/**
 * One resolved card's disposal destination (`instantFaceOff`).
 *
 * A structural mirror of the rules layer's `CardDisposal` — the state module
 * cannot import the rules layer (that would be a cycle), so the fold input is
 * declared here and the rules' record satisfies it structurally. `side` names
 * the card's owner, so disposal stays side-scoped and never depends on an id
 * being unique to one deck (RISE-0MVNABLJG000FLRQ).
 */
export interface SlotDisposal {
  /** The card id leaving the board. */
  readonly cardId: string;
  /** The side that owns the card (its owner's zone receives it). */
  readonly side: BoardSide;
  /** `deck` appends to the bottom of the owner's draw deck; `discard` pushes
   * to the owner's face-up discard pile. */
  readonly destination: 'deck' | 'discard';
}

/** The complete, serialisable game state. */
export interface RisingState {
  /** Serialisation version. */
  readonly version: number;
  /** The current phase. */
  readonly phase: RisingPhase;
  /** Deterministic seed the session was created with (as an integer). */
  readonly seed: number;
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
  /** Whether the match has ended (a draw deck was exhausted; under the legacy
   * clock mechanic, the clock also ended it at 1916). */
  readonly gameOver: boolean;
  /**
   * The pending **final-chance grant**, or `null` when none is owed
   * (RISE-0MX1TBYQ4005NWI3).
   *
   * When a side completes its whole-timeline wall the match does **not** end
   * immediately: the opponent is granted exactly one final turn to break the
   * wall. While the grant is set the rules are still live; a wall-breaking
   * placement (a face-off win or an exact tie) clears it and play continues,
   * while a turn that leaves the wall standing settles the match at its end.
   *
   * Persisted (schema v8) and carried by the whole-state undo/redo commands, so
   * a save/undo during the final chance restores the same grant and turn.
   */
  readonly finalChance: FinalChanceGrant | null;
}

/**
 * A pending **final-chance grant** (RISE-0MX1TBYQ4005NWI3).
 *
 * When a side completes its whole-timeline wall, the opponent is owed exactly
 * one turn to break it. The grant is a real part of the rules state — not a
 * presentation pause — so it is evaluated after the wall completes and before
 * the match settles, persisted in a save, and restored exactly by undo/redo.
 *
 * The rules are **symmetric**: {@link wallSide} is the side that completed the
 * wall and {@link side} the opponent owed the single final turn. The grant does
 * not itself decide the match — the rules layer computes whether the wall still
 * stands at the end of the final turn and settles through
 * `evaluateMatchOutcome` only then.
 */
export interface FinalChanceGrant {
  /** The side that completed the whole-timeline wall. */
  readonly wallSide: BoardSide;
  /** The opponent owed the single final turn to break the wall. */
  readonly side: BoardSide;
  /** The {@link RisingState.turn} the final turn belongs to. */
  readonly turn: number;
}

/** Options for {@link createInitialState}. */
export interface CreateInitialStateOptions {
  /** Session seed (integer or string). Defaults to `0`. */
  readonly seed?: Seed;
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
  /**
   * Pre-shuffled player **figure** deck to compose the spirit moments into.
   * Defaults to {@link createSpiritDrawDeck}. Only consulted when the final
   * `drawDeck` is not supplied; lets a caller pin a figure order while still
   * composing moments through {@link composeDrawStream}.
   */
  readonly spiritFigureDeck?: readonly string[];
  /**
   * Pre-shuffled adversary **figure** deck to compose the adversary moments
   * into. Defaults to {@link createAdversaryDeck}. Only consulted when the
   * final `adversaryDeck` is not supplied — this is the seam
   * {@link createFreshSessionState} uses to compose moments into its
   * decorrelated adversary order.
   */
  readonly adversaryFigureDeck?: readonly string[];
  /**
   * The moments composed into the player deck (defaults to the spirit side of
   * {@link MOMENT_CARDS}). Pass `[]` for a figures-only player deck.
   */
  readonly spiritMoments?: readonly string[];
  /**
   * The moments composed into the adversary deck (defaults to the adversary
   * side of {@link MOMENT_CARDS}). Pass `[]` for a figures-only adversary deck.
   */
  readonly adversaryMoments?: readonly string[];
  /**
   * The moment deck both default moment selections read (defaults to
   * {@link MOMENT_CARDS}). Ignored when an explicit `spiritMoments` /
   * `adversaryMoments` is supplied.
   */
  readonly momentDeck?: MomentDeck;
}

/**
 * Deal the opening hand from the **figure front** of a composed draw stream.
 *
 * Moments keep their deterministic positions in the deck but are skipped while
 * the opening hand is filled, so a fresh match always opens with a playable
 * placement hand: a moment is inert until a figure is on the board, so a
 * moment-heavy opening would offer fewer placement choices
 * (RISE-0MWR1A414003RSF3; the moment cadence risk). The figure order is
 * unchanged — the hand is simply the first `size` figures of the stream.
 *
 * @param deck The composed draw stream (figures and moments interleaved).
 * @param size The number of figure cards to deal.
 * @returns The figure ids to place in the opening hand, in stream order.
 */
function dealFigureOpeningHand(deck: readonly string[], size: number): string[] {
  const hand: string[] = [];
  for (const id of deck) {
    if (hand.length >= size) break;
    if (!isMomentId(id)) hand.push(id);
  }
  return hand;
}

/**
 * Create a fresh, serialisable game state.
 *
 * The returned state is always in the `idle` phase with a **starting hand of
 * three** dealt from a freshly shuffled spirit draw deck, on an empty shared
 * board of {@link BOARD_SLOT_COUNT} slots. An explicit
 * `drawDeck`/`startingHand` override the seeded shuffle for deterministic
 * tests.
 *
 * The seed **defaults to `0`** on purpose: the headless harness, the balance
 * and cadence seed sweeps and the transcript/replay tooling all rely on a
 * defaulted deterministic seed. Interactive callers (the scene's first boot,
 * `[ Play Again ]` and `New Game`) must supply a fresh seed through
 * {@link createFreshSessionState} / {@link newSessionSeed} so a new match gets
 * a genuinely fresh deal; {@link RisingState.seed} records whichever seed was
 * used, so an explicit seed always reproduces a match.
 */
export function createInitialState(options: CreateInitialStateOptions = {}): RisingState {
  const roster = options.roster ?? ROSTER;
  const seed = options.seed ?? 0;
  const momentDeck = options.momentDeck ?? MOMENT_CARDS;
  // Compose each side's moments into its figure stream through the single
  // `composeDrawStream` definition (RISE-0MWR1A414003RSF3 AC1). An explicit
  // `drawDeck` / `adversaryDeck` stays authoritative and bypasses composition
  // exactly as before, so a figures-only test fixture keeps its bare deck.
  const deck =
    options.drawDeck !== undefined
      ? [...options.drawDeck]
      : composeDrawStream(
          options.spiritFigureDeck ?? createSpiritDrawDeck(seed, roster),
          options.spiritMoments ?? momentIdsForSide('spirit', momentDeck),
          seed,
        );
  // An explicit draw deck is authoritative: the starting hand is dealt from it
  // only when no explicit hand is supplied and the deck itself was derived
  // from the roster shuffle (so tests can supply a bare deck for drawing).
  //
  // The **default** opening hand is dealt from the figure front of the composed
  // stream (moments skipped, keeping their deck positions): a moment is
  // unplayable until a figure is on the board, so a figures-only opening hand
  // gives every match a playable first turn, and moments reach the hand through
  // the normal draw. An explicit `startingHand` still bypasses this and may
  // contain moments (RISE-0MWR1A414003RSF3).
  const startingHand =
    options.startingHand !== undefined
      ? [...options.startingHand]
      : options.drawDeck !== undefined
        ? []
        : dealFigureOpeningHand(deck, STARTING_HAND_SIZE);
  const remainingDeck =
    options.startingHand !== undefined || options.drawDeck !== undefined
      ? deck.slice(startingHand.length)
      : deck.filter((id) => !startingHand.includes(id));

  const adversaryDeck =
    options.adversaryDeck !== undefined
      ? [...options.adversaryDeck]
      : composeDrawStream(
          options.adversaryFigureDeck ??
            createAdversaryDeck(seed, options.adversaries ?? ADVERSARIES),
          options.adversaryMoments ?? momentIdsForSide('adversary', momentDeck),
          seed,
        );
  const adversaryHand =
    options.adversaryHand !== undefined
      ? [...options.adversaryHand]
      : options.adversaryDeck !== undefined
        ? adversaryDeck.slice(0, STARTING_HAND_SIZE)
        : dealFigureOpeningHand(adversaryDeck, STARTING_HAND_SIZE);
  const remainingAdversaryDeck =
    options.adversaryHand !== undefined || options.adversaryDeck !== undefined
      ? adversaryDeck.slice(adversaryHand.length)
      : adversaryDeck.filter((id) => !adversaryHand.includes(id));

  return {
    version: RISING_STATE_VERSION,
    phase: 'idle',
    seed: seedToNumber(options.seed ?? 0),
    turn: 0,
    drawDeck: remainingDeck,
    hand: [...startingHand],
    playerDiscard: [],
    board: Array.from({ length: BOARD_SLOT_COUNT }, () => ({ player: [], adversary: [] })),
    cloudedSpiritIds: [],
    lastPlacedSpiritId: null,
    lastFaceOff: null,
    finalChance: null,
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
 * The largest seed {@link newSessionSeed} may draw (`2^31 − 1`).
 *
 * The draw is deliberately confined to the **non-negative** half of the 32-bit
 * space: {@link createInitialState} normalises a numeric seed through
 * {@link seedToNumber} (`Math.trunc(seed) | 0`), which turns a value above
 * `2^31 − 1` negative. Capping at `0x7fffffff` keeps the drawn value
 * non-negative **and** verbatim in {@link RisingState.seed}, while still leaving
 * over two billion distinct session seeds.
 */
export const MAX_SESSION_SEED = 0x7fffffff;

/**
 * Draw a fresh session seed for an **interactive** session.
 *
 * The scene's first boot, `[ Play Again ]` and `New Game` call this so each new
 * match opens on a genuinely fresh shuffle instead of the constant `0`
 * (RISE-0MWJNYT28006UZFK). The result is a non-negative 32-bit integer in the
 * {@link seedToNumber} domain, so it round-trips through {@link RisingState.seed}
 * and the transcript exactly.
 *
 * `random` is injectable so a test can pin the draw to a deterministic source:
 * a stub returning `0.5` always yields `1073741824`, and a stub returning `0`
 * yields `0`. The default is `Math.random`, the **only** source of fresh
 * randomness the game allows — the rules layer stays seeded and deterministic.
 *
 * @param random A `() => number` source returning values in `[0, 1)`.
 * @returns A non-negative 32-bit integer seed.
 */
export function newSessionSeed(random: () => number = Math.random): number {
  const value = random();
  // Defensive: a well-behaved source returns `[0, 1)`, but an injected stub (or
  // a hostile `Math.random` replacement) may return non-finite or out-of-range
  // values. Clamp rather than propagate `NaN`/overflow into the seed domain.
  const unit = Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0;
  return Math.min(Math.floor(unit * (MAX_SESSION_SEED + 1)), MAX_SESSION_SEED) >>> 0;
}

/**
 * Create a fresh **interactive** session state with a freshly drawn seed.
 *
 * This is the entry point the scene uses for the first boot, `[ Play Again ]`
 * and `New Game`: it draws a seed through {@link newSessionSeed} and builds the
 * state with {@link createInitialState}, so the spirit draw deck, starting
 * hand and adversary deck all derive from that fresh seed. The adversary deck
 * is built with {@link createDecorrelatedAdversaryDeck}, so a fresh session's
 * two decks do not share one index permutation (RISE-0MWJNYT28006UZFK).
 *
 * `random` is forwarded to {@link newSessionSeed}, so a test can inject a stub
 * and see its value appear verbatim in `state.seed` and the dealt orders. The
 * plain {@link createInitialState} default stays deterministic (`seed: 0`) for
 * the headless harness and the seed sweeps.
 *
 * @param random A `() => number` source returning values in `[0, 1)`.
 */
export function createFreshSessionState(random: () => number = Math.random): RisingState {
  const seed = newSessionSeed(random);
  return createInitialState({
    seed,
    // The decorrelated figure order is composed with the adversary's moments by
    // `createInitialState` itself (RISE-0MWR1A414003RSF3 AC1): pass the
    // pre-shuffled figures through `adversaryFigureDeck`, not the final deck.
    adversaryFigureDeck: createDecorrelatedAdversaryDeck(seed),
  });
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
 * The golden-ratio 32-bit constant mixed into the session seed to derive the
 * interactive session's adversary-deck shuffle sub-seed.
 *
 * Mirrors the seed-mixing precedent in `src/TheRisingFaceOffRng.ts`
 * (`0x9e3779b9`): XORing a distinct constant gives the adversary deck its own
 * RNG stream, so a fresh session no longer reuses the spirit deck's index
 * permutation.
 */
const ADVERSARY_DECK_SEED_MIX = 0x9e3779b9;

/**
 * Derive the adversary deck's shuffle seed from the session seed.
 *
 * Both decks are 68 cards, so shuffling them from the **same** seed applies the
 * same index permutation to each. At the authored indices where an adversary's
 * `counterSpiritId` is the spirit at the same index, that put each spirit and
 * its canonical counter at the *same* deck position by construction — and every
 * fresh session dealt those pairs into the same slots (RISE-0MWJNYT28006UZFK).
 *
 * Mixing a distinct constant into the session seed gives an interactive
 * session's adversary deck its own deterministic stream. The mapping stays a
 * pure function of the session seed, so the same session seed still reproduces
 * the same adversary order (and the same match).
 *
 * @param seed The session seed (integer or string).
 * @returns A 32-bit integer sub-seed for the adversary deck's seeded RNG.
 */
export function deriveAdversaryDeckSeed(seed: Seed = 0): number {
  return (seedToNumber(seed) ^ ADVERSARY_DECK_SEED_MIX) >>> 0;
}

/**
 * Build an **interactive session's** deterministic adversary order.
 *
 * Same contract as {@link createAdversaryDeck} (a seeded permutation of the
 * source deck), but shuffled from {@link deriveAdversaryDeckSeed} so it does
 * not reuse the spirit deck's index permutation (RISE-0MWJNYT28006UZFK). This
 * is the constructor the interactive fresh-session path uses; the shared
 * {@link createAdversaryDeck} keeps its historical mapping so the headless
 * harness, the seed sweeps and the replay tooling are unchanged (AC3).
 */
export function createDecorrelatedAdversaryDeck(
  seed: Seed = 0,
  deck: AdversaryDeck = ADVERSARIES,
): string[] {
  const ids = deck.map((adversary) => adversary.id);
  shuffleArray(ids, createSeededRng(deriveAdversaryDeckSeed(seed)));
  return ids;
}

/**
 * Build the deterministic adversary gameplay order for a session.
 *
 * The source deck's ids are copied and shuffled with the session's seeded RNG,
 * so the same seed always yields the same adversary order. The source deck is
 * never mutated.
 *
 * This is the historical deterministic mapping the headless harness, the
 * balance/cadence sweeps and the replay tooling rely on; an **interactive**
 * session instead uses {@link createDecorrelatedAdversaryDeck} so its two decks
 * do not share one index permutation.
 */
export function createAdversaryDeck(
  seed: Seed = 0,
  deck: AdversaryDeck = ADVERSARIES,
): string[] {
  const ids = deck.map((adversary) => adversary.id);
  shuffleArray(ids, createSeededRng(seedToNumber(seed)));
  return ids;
}

// ── Composed draw stream (key moments, RISE-0MWJH83S10088RXN) ──

/**
 * Compose a side's draw stream from its figure ids and moment ids.
 *
 * Each side's draw deck is an **ordered stream of figure ids and moment ids**
 * built deterministically from the session seed: the figure ids keep their
 * input (seeded) order fragment-by-fragment and the moment ids keep their own
 * input order, while the moments are inserted at **deterministic seeded
 * positions**. The same seed therefore always reproduces the same composed
 * stream, and filtering either namespace restores the input order unchanged —
 * a moment never reorders a figure and vice versa.
 *
 * Moments are expected to be scarcer than figures (see
 * `docs/key-moments-design.md`): the caller supplies fewer moment ids than
 * figure ids. This helper only distributes the moments it is given — it never
 * manufactures new cards or reorders either list.
 *
 * Pure: neither input is mutated, and the returned stream is a fresh array.
 *
 * @param figureIds The side's figure ids in their seeded draw order.
 * @param momentIds The side's moment ids in their deck order.
 * @param seed       The session seed that fixes the insertion positions.
 * @returns The composed draw stream (figures and moments interleaved).
 */
export function composeDrawStream(
  figureIds: readonly string[],
  momentIds: readonly string[],
  seed: Seed = 0,
): readonly string[] {
  const figures = [...figureIds];
  const moments = [...momentIds];
  const total = figures.length + moments.length;
  if (total === 0) {
    return [];
  }
  const rng = createSeededRng(seedToNumber(seed));
  const momentPositions = chooseSeededPositions(moments.length, total, rng);
  const stream = new Array<string>(total);
  let figureIndex = 0;
  let momentIndex = 0;
  for (let position = 0; position < total; position += 1) {
    if (momentPositions.has(position)) {
      stream[position] = moments[momentIndex];
      momentIndex += 1;
    } else {
      stream[position] = figures[figureIndex];
      figureIndex += 1;
    }
  }
  return stream;
}

/**
 * Choose `count` distinct positions from `[0, total)` with a seeded RNG.
 *
 * Shuffling the index range and taking the first `count` entries yields a
 * deterministic, non-repeating set of positions. The composed-stream builder
 * reads them in **ascending** order, which is what keeps the moment ids in
 * their input order regardless of which positions were drawn.
 */
function chooseSeededPositions(
  count: number,
  total: number,
  rng: () => number,
): Set<number> {
  const indices = Array.from({ length: total }, (_unused, index) => index);
  shuffleArray(indices, rng);
  return new Set(indices.slice(0, count));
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

/** The player's placement at a board slot — the **top of the stack** (the
 * most recently stacked member), or `null` when the side is empty. */
export function playerAtSlot(
  board: readonly BoardSlot[],
  slotIndex: number,
): SpiritPlacement | null {
  return topOfStack(board, slotIndex, 'player');
}

/** The adversary's card at a board slot — the **top of the stack**, or
 * `null` when the side is empty. */
export function adversaryAtSlot(
  board: readonly BoardSlot[],
  slotIndex: number,
): AdversaryPlacement | null {
  return topOfStack(board, slotIndex, 'adversary');
}

// ── Stack-aware accessors (RISE-0MVSRU8Y3001CZGD) ──
//
// These five accessors are the **single way** to read a side's stack. No
// caller indexes the per-side arrays directly outside them and the rules
// layer's board conversions (`stateBoardToLoopBoard` /
// `loopBoardToStateBoard`).

/** Which side of a board slot a stack belongs to. */
export type StackSide = 'player' | 'adversary';

/**
 * The members of a side's stack at a slot, bottom to top, or `[]` when the
 * side is empty. The returned array is the stored one (read-only).
 *
 * The overloads narrow the member type by side so a caller reads
 * `spiritId`/`adversaryId` without a cast.
 */
export function stackMembers(
  board: readonly BoardSlot[],
  slotIndex: number,
  side: 'player',
): readonly SpiritPlacement[];
export function stackMembers(
  board: readonly BoardSlot[],
  slotIndex: number,
  side: 'adversary',
): readonly AdversaryPlacement[];
export function stackMembers(
  board: readonly BoardSlot[],
  slotIndex: number,
  side: StackSide,
): readonly (SpiritPlacement | AdversaryPlacement)[];
export function stackMembers(
  board: readonly BoardSlot[],
  slotIndex: number,
  side: StackSide,
): readonly (SpiritPlacement | AdversaryPlacement)[] {
  if (!isValidSlotIndex(slotIndex)) {
    return [];
  }
  return side === 'player' ? (board[slotIndex]?.player ?? []) : (board[slotIndex]?.adversary ?? []);
}

/** The depth of a side's stack at a slot (`0` when the side is empty). */
export function stackDepth(
  board: readonly BoardSlot[],
  slotIndex: number,
  side: StackSide,
): number {
  return stackMembers(board, slotIndex, side).length;
}

/**
 * How far a timeline shift closes the row: the index of the **lowest occupied
 * slot**, or `0` when the board holds no cards (a shift is then a no-op).
 *
 * This is the single source of the conveyor's compaction rule
 * (RISE-0MW0VSK2Z0082YMF): a resolved slot-0 face-off removes both slot-0
 * stacks, which routinely leaves the surviving cards further along the row
 * (the placement gate allows gaps, and `instantFaceOff` empties every resolved
 * non-zero slot). Shifting by exactly one slot would then land an empty slot in
 * slot 0, so the survivors are instead compacted by this distance — every card
 * moves `oldSlot − k`, so the row always re-opens at slot 0 whenever any card
 * remains.
 *
 * Both the pure rules resolution (`resolveImmediateFaceOffs`) and the
 * `shift-timeline` state transition read this one helper, so they cannot
 * disagree about how far the timeline slides. The overloads accept either
 * board shape: the state machine's per-slot board ({@link BoardSlot}) or the
 * rules layer's flat {@link LoopBoard}.
 *
 * @param board The board whose occupancy decides the distance.
 */
export function timelineShiftDistance(board: readonly BoardSlot[]): number;
export function timelineShiftDistance(board: LoopBoard): number;
export function timelineShiftDistance(board: readonly BoardSlot[] | LoopBoard): number {
  if (Array.isArray(board)) {
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      if (
        stackDepth(board as readonly BoardSlot[], slot, 'player') > 0 ||
        stackDepth(board as readonly BoardSlot[], slot, 'adversary') > 0
      ) {
        return slot;
      }
    }
    return 0;
  }
  let lowest = BOARD_SLOT_COUNT;
  for (const card of (board as LoopBoard).cards) {
    if (card.slotIndex >= 0 && card.slotIndex < lowest) {
      lowest = card.slotIndex;
    }
  }
  // No card anywhere: nothing to compact, so the shift is a no-op.
  return lowest === BOARD_SLOT_COUNT ? 0 : lowest;
}

/**
 * The top of a side's stack at a slot — the most recently stacked member — or
 * `null` when the side is empty.
 *
 * The overloads narrow the returned placement type by side, so no caller needs
 * a cast to read its id.
 */
export function topOfStack(
  board: readonly BoardSlot[],
  slotIndex: number,
  side: 'player',
): SpiritPlacement | null;
export function topOfStack(
  board: readonly BoardSlot[],
  slotIndex: number,
  side: 'adversary',
): AdversaryPlacement | null;
export function topOfStack(
  board: readonly BoardSlot[],
  slotIndex: number,
  side: StackSide,
): SpiritPlacement | AdversaryPlacement | null;
export function topOfStack(
  board: readonly BoardSlot[],
  slotIndex: number,
  side: StackSide,
): SpiritPlacement | AdversaryPlacement | null {
  const members: readonly (SpiritPlacement | AdversaryPlacement)[] = stackMembers(
    board,
    slotIndex,
    side,
  );
  return members.length === 0 ? null : (members[members.length - 1] ?? null);
}

/**
 * The **effective strength** of a side's stack at a slot: the sum of the
 * members' effective strengths
 * (`max(0, authored + momentValue − strengthReduction)`, floored at 0), resolved
 * through the shipped rosters. An unknown member id is skipped — the same
 * tolerance `stateBoardToLoopBoard` applies. An empty stack is `0`.
 *
 * A member carrying a key moment contributes its **moment-inclusive** raised
 * base strength, exactly as the rules fold reads it (`withMoment` before
 * `withPersistedReduction` in `stateBoardToLoopBoard`): the moment adds base
 * strength and the persisted reduction applies to the raised total
 * (RISE-0MX87YVT1002C4ZJ). No state-layer read therefore disagrees with the
 * strength the resolver fought at.
 *
 * An **undamaged** board reads exactly as it always did, so the shipped
 * balance is unchanged. Once the exchange has damaged a card
 * (RISE-0MVXY8I670004VOV) this is the strength the board shows and the strength
 * every later face-off reads (the rules layer's `stateBoardToLoopBoard` applies
 * the same reduction to the `BoardCard` it hands the resolver), so no consumer
 * re-derives a damaged total.
 */
export function stackStrength(
  board: readonly BoardSlot[],
  slotIndex: number,
  side: StackSide,
  roster: Roster = ROSTER,
  adversaryDeck: AdversaryDeck = ADVERSARIES,
  momentDeck: MomentDeck = MOMENT_CARDS,
): number {
  let total = 0;
  const slot = board[slotIndex];
  if (side === 'player') {
    for (const member of stackMembers(board, slotIndex, 'player')) {
      const spirit = roster.spirits.find((candidate) => candidate.id === member.spiritId);
      const authored = spirit?.strength;
      const adjustment =
        slot === undefined || authored === undefined
          ? 0
          : slotMomentAdjustmentForFigure(
              slot,
              'player',
              member.spiritId,
              authored,
              roster,
              adversaryDeck,
              momentDeck,
            );
      total += effectiveStrength(
        authored === undefined ? undefined : authored + adjustment,
        member.strengthReduction,
      );
    }
  } else {
    for (const member of stackMembers(board, slotIndex, 'adversary')) {
      const adversary = adversaryDeck.find((candidate) => candidate.id === member.adversaryId);
      const authored = adversary?.strength;
      const adjustment =
        slot === undefined || authored === undefined
          ? 0
          : slotMomentAdjustmentForFigure(
              slot,
              'adversary',
              member.adversaryId,
              authored,
              roster,
              adversaryDeck,
              momentDeck,
            );
      total += effectiveStrength(
        authored === undefined ? undefined : authored + adjustment,
        member.strengthReduction,
      );
    }
  }
  return total;
}

/**
 * The summed base-strength adjustment both slot-bound moments apply to one
 * figure: the side's own moment aura (including key-figure doubling) plus an
 * opposing moment's named-enemy debuff, read through the shared
 * {@link momentSlotAdjustment} helper.
 */
function slotMomentAdjustmentForFigure(
  slot: BoardSlot,
  side: BoardSide,
  figureId: string,
  authoredStrength: number,
  roster: Roster,
  adversaryDeck: AdversaryDeck,
  momentDeck: MomentDeck,
): number {
  const figureSide = side === 'player' ? 'spirit' : 'adversary';
  const allowance = (momentSide: BoardSide): number => {
    const momentId = slotMomentId(slot, momentSide);
    if (momentId === undefined) {
      return 0;
    }
    const moment = findMomentById(momentId, momentDeck);
    if (moment === undefined) {
      return 0;
    }
    return momentSlotAdjustment(
      moment,
      figureId,
      figureSide,
      authoredStrength,
      roster,
      adversaryDeck,
    );
  };
  const opposingSide: BoardSide = side === 'player' ? 'adversary' : 'player';
  return allowance(side) + allowance(opposingSide);
}

/**
 * The slot-bound moment id owned by one side of a slot, if any.
 *
 * The single state read feeding the rules-layer aura
 * (`slotMomentContributionForFigure`) and the renderer's slot-card placement
 * and bonus icons (RISE-0MX2DW63R0026YEP).
 */
export function slotMomentId(slot: BoardSlot, side: BoardSide): string | undefined {
  return side === 'player' ? slot.playerMomentId : slot.adversaryMomentId;
}

/**
 * The moment a character placement sweeps off the board, if any
 * (RISE-0MX0J5U5Y001ZI8G).
 *
 * A moment is bound to a slot and lifted by its allied characters. When the
 * **enemy** places any character onto that slot while it holds **no allied
 * characters** — the moment's owner has no stack there — the undefended moment
 * is swept from play to its owner's face-up discard pile and no face-off is
 * resolved for that placement. An allied placement (the moment's owner placing
 * onto the moment-only slot) and an enemy placement onto a slot with an allied
 * character present leave the moment in place, so a moment whose last ally
 * leaves through a face-off stays on the slot (inert) until the next placement.
 *
 * Reads the **pre-placement** state; the transition and the presentation layer
 * both call this predicate so the sweep can never be applied and recorded
 * differently.
 */
export interface MomentSweepInfo {
  /** The side that owns the swept moment (and whose discard receives it). */
  readonly side: BoardSide;
  /** The swept moment card id. */
  readonly momentId: string;
  /** The slot the moment was bound to. */
  readonly slotIndex: number;
}

export function momentSweptByPlacement(
  state: RisingState,
  slotIndex: number,
  placingSide: BoardSide,
): MomentSweepInfo | null {
  if (!isValidSlotIndex(slotIndex)) {
    return null;
  }
  const slot = state.board[slotIndex]!;
  const ownerSide: BoardSide = placingSide === 'player' ? 'adversary' : 'player';
  const momentId = slotMomentId(slot, ownerSide);
  if (momentId === undefined) {
    return null;
  }
  // The moment is swept only when the slot holds **no allied characters** for
  // the moment's owner. Any allied stack defends the moment and the placement
  // resolves as a normal face-off instead.
  if (stackDepth(state.board, slotIndex, ownerSide) > 0) {
    return null;
  }
  return { side: ownerSide, momentId, slotIndex };
}

/**
 * The board after a placement sweeps its opponent's undefended moment: the
 * moment's owning-side field is cleared and every other part of the slot —
 * including the placing side's fresh stack — is preserved.
 */
function boardWithSweptMoment(
  board: readonly BoardSlot[],
  slotIndex: number,
  side: BoardSide,
): readonly BoardSlot[] {
  return board.map((slot, index) => {
    if (index !== slotIndex) {
      return slot;
    }
    const { playerMomentId, adversaryMomentId } = slot;
    return {
      player: slot.player,
      adversary: slot.adversary,
      ...(side === 'player'
        ? adversaryMomentId === undefined
          ? {}
          : { adversaryMomentId }
        : {}),
      ...(side === 'adversary'
        ? playerMomentId === undefined
          ? {}
          : { playerMomentId }
        : {}),
    };
  });
}

/**
 * A moment purged from a slot an emptying transition just cleared, bound for
 * its owner's face-up discard pile.
 *
 * Mirrors {@link MomentSweepInfo}: the owner side names the discard pile that
 * receives the purged moment, so the state and the presentation can never
 * route the same purge to different destinations.
 */
export interface PurgedMoment {
  /** The side that owns the purged moment (and whose discard receives it). */
  readonly side: BoardSide;
  /** The purged moment card id. */
  readonly momentId: string;
  /** The slot the moment was bound to. */
  readonly slotIndex: number;
}

/**
 * Purge the moments bound to the slots an emptying transition just cleared
 * (RISE-0MYABD5X4008O9P0).
 *
 * A moment is bound to a slot, not to a character, so a slot that loses its
 * last character on **either** side would otherwise leave an inert orphan
 * moment behind. This helper is the one shared rule every emptying transition
 * (`resolve-slot`, `retire-spirit` / `adversary-retire`,
 * `move-timeline-card` and `shift-timeline`) delegates to: for each candidate
 * slot the transition emptied, a slot with **no characters on either side**
 * has any bound moment cleared, and the purged moment id is returned with its
 * owner so the caller can append it to the owner's face-up discard pile in the
 * same undoable step.
 *
 * The purge is an **emptying event**, never a "no characters ⇒ delete" sweep:
 * a moment legally played onto a slot that was already empty stays bound,
 * because the caller names only the slots its own transition actually emptied
 * (a moment-only slot elsewhere on the board is never a candidate).
 *
 * @param board      The board after the emptying transition has applied its
 *                   removals (pre-shift for `shift-timeline`).
 * @param candidates The slots the transition just emptied. A slot outside this
 *                   set is returned untouched, whether or not it is empty.
 * @returns The board with any bound moment cleared from the candidate slots
 *          that now hold no characters, plus the purged moment(s) with their
 *          owner for the discard append.
 */
export function purgeEmptySlotMoments(
  board: readonly BoardSlot[],
  candidates: readonly number[],
): {
  readonly board: readonly BoardSlot[];
  readonly purged: readonly PurgedMoment[];
} {
  const candidateSet = new Set(candidates);
  const purged: PurgedMoment[] = [];
  const nextBoard = board.map((slot, index) => {
    if (!candidateSet.has(index)) {
      return slot;
    }
    const { playerMomentId, adversaryMomentId } = slot;
    // An emptying event only: a slot that still holds a character on either
    // side keeps its bound moment.
    if (
      stackDepth(board, index, 'player') > 0 ||
      stackDepth(board, index, 'adversary') > 0
    ) {
      return slot;
    }
    if (playerMomentId !== undefined) {
      purged.push({ side: 'player', momentId: playerMomentId, slotIndex: index });
    }
    if (adversaryMomentId !== undefined) {
      purged.push({ side: 'adversary', momentId: adversaryMomentId, slotIndex: index });
    }
    if (playerMomentId === undefined && adversaryMomentId === undefined) {
      return slot;
    }
    return { player: slot.player, adversary: slot.adversary };
  });
  return { board: nextBoard, purged };
}

/**
 * The authored value a slot-bound moment adds to **every allied character**
 * on that slot, read from the slot's owning-side field. `0` when the slot
 * carries no moment for that side or the id is unknown — the same tolerance
 * every rules read applies.
 */
export function slotMomentValue(
  slot: BoardSlot,
  side: BoardSide,
  momentDeck: MomentDeck = MOMENT_CARDS,
): number {
  const momentId = slotMomentId(slot, side);
  if (momentId === undefined) {
    return 0;
  }
  const moment = findMomentById(momentId, momentDeck);
  return moment?.value ?? 0;
}

/**
 * One card's effective strength: its authored strength minus the face-off
 * damage it has absorbed, floored at `0` and never negative.
 *
 * This is the **single** strength read the whole game shares
 * (RISE-0MVXY8JUX004RBAK): the rules layer (through
 * `stateBoardToLoopBoard`), the stack accessors here and the presentation
 * layer (card badge, tooltip) all resolve a damaged card through it, so no
 * surface can advertise an authored value the board no longer holds. An
 * undamaged card (absent or non-positive reduction) is returned unchanged, so
 * an undamaged board, badge and tooltip are byte-identical to the pre-exchange
 * build.
 *
 * An unknown authored strength (`undefined`) contributes nothing, the tolerance
 * every other roster-resolving accessor in this module applies.
 */
export function effectiveStrength(
  authoredStrength: number | undefined,
  strengthReduction: number | undefined,
): number {
  if (authoredStrength === undefined) {
    return 0;
  }
  if (strengthReduction === undefined || strengthReduction <= 0) {
    return authoredStrength;
  }
  return Math.max(0, authoredStrength - strengthReduction);
}

/**
 * The shipped **authored** strength of one card, or `undefined` when the id is
 * not a figure on that side.
 *
 * Used by the `resolve-slot` fold to refuse a reduction that would take a
 * member past its authored strength (RISE-0MVXY8I670004VOV). The reduction is
 * always stored **on the placement**, never applied to roster data, so the
 * shipped figures stay immutable.
 */
function authoredStrength(side: BoardSide, cardId: string): number | undefined {
  return side === 'player'
    ? ROSTER.spirits.find((candidate) => candidate.id === cardId)?.strength
    : ADVERSARIES.find((candidate) => candidate.id === cardId)?.strength;
}

/** One placement's stable card id, whichever side's placement it is. */
function memberId(member: SpiritPlacement | AdversaryPlacement): string {
  return 'spiritId' in member ? member.spiritId : member.adversaryId;
}

/**
 * Add one step's absorbed face-off damage to a stack's surviving members.
 *
 * Members are matched by id (the fold has already pinned the id to its stack
 * position), and each member's existing reduction is **accumulated**, so a card
 * damaged twice carries both points. Undamaged members are returned untouched
 * (the same object), so an undamaged board stays byte-identical through a
 * serialize/deserialize round trip. Pure: the input placements are never
 * mutated.
 */
function withStrengthReductions<T extends SpiritPlacement | AdversaryPlacement>(
  members: readonly T[],
  side: BoardSide,
  reductions: readonly StackMemberReduction[],
): readonly T[] {
  const deltas = new Map<string, number>();
  for (const reduction of reductions) {
    if (reduction.side === side) {
      deltas.set(reduction.cardId, reduction.strengthBefore - reduction.strengthAfter);
    }
  }
  if (deltas.size === 0) {
    return members;
  }
  return members.map((member) => {
    const delta = deltas.get(memberId(member));
    if (delta === undefined) {
      return member;
    }
    return { ...member, strengthReduction: (member.strengthReduction ?? 0) + delta };
  });
}

/**
 * A stack's **timeline year**: the latest member death year
 * (`max(deathYear)`), resolved through the shipped rosters — the one accessor
 * the ordering rule and the face-off resolution read
 * (parent AC2, RISE-0MVSRU8Y3001CZGD). `null` when the side is empty; an
 * unknown member contributes no year.
 */
export function stackRepresentativeDeathYear(
  board: readonly BoardSlot[],
  slotIndex: number,
  side: StackSide,
  roster: Roster = ROSTER,
  adversaryDeck: AdversaryDeck = ADVERSARIES,
): number | null {
  let representative: number | null = null;
  if (side === 'player') {
    for (const member of stackMembers(board, slotIndex, 'player')) {
      const spirit = roster.spirits.find((candidate) => candidate.id === member.spiritId);
      if (!spirit) continue;
      representative = Math.max(representative ?? 0, deathYear(spirit));
    }
  } else {
    for (const member of stackMembers(board, slotIndex, 'adversary')) {
      const adversary = adversaryDeck.find((candidate) => candidate.id === member.adversaryId);
      if (!adversary) continue;
      representative = Math.max(representative ?? 0, deathYear(adversary));
    }
  }
  return representative;
}

/**
 * Whether a board slot is free **for a player placement**: no player stack may
 * already occupy it (two player stacks can never share a position). An
 * adversary stack in the slot does not block a player placement — adversary
 * cards resolve at board resolution, not placement.
 */
export function isSlotFree(board: readonly BoardSlot[], slotIndex: number): boolean {
  return isValidSlotIndex(slotIndex) && stackDepth(board, slotIndex, 'player') === 0;
}

/**
 * Whether a board slot is free **for an adversary placement**: no adversary
 * stack may already occupy it.
 */
export function isAdversarySlotFree(board: readonly BoardSlot[], slotIndex: number): boolean {
  return isValidSlotIndex(slotIndex) && stackDepth(board, slotIndex, 'adversary') === 0;
}

/**
 * The state's board as the flat {@link LoopBoard} the shared ordering predicate
 * consumes — **both sides**, so the predicate sees the timeline the player
 * reads (RISE-0MVNZXRMZ001EZTC).
 *
 * Player spirits are resolved through the shipped {@link ROSTER} and adversary
 * cards through the shipped {@link ADVERSARIES}; the rules layer's
 * `stateBoardToLoopBoard` is deliberately **not** imported here (it would be a
 * rules → state → rules cycle), so this mirrors its semantics locally. A card
 * whose id is outside its roster/deck cannot contribute a death year, so it is
 * skipped — the same tolerance the rules layer applies.
 */
function orderingBoard(board: readonly BoardSlot[]): LoopBoard {
  const cards: BoardCard[] = [];
  board.forEach((_slot, slotIndex) => {
    stackMembers(board, slotIndex, 'player').forEach((member, stackIndex) => {
      const spirit = ROSTER.spirits.find((candidate) => candidate.id === member.spiritId);
      if (spirit) cards.push(figureToBoardCard(spirit, 'player', slotIndex, stackIndex));
    });
    stackMembers(board, slotIndex, 'adversary').forEach((member, stackIndex) => {
      const adversary = ADVERSARIES.find((candidate) => candidate.id === member.adversaryId);
      if (adversary) cards.push(figureToBoardCard(adversary, 'adversary', slotIndex, stackIndex));
    });
  });
  return { cards };
}

/**
 * The readable rejection reason when a **player play** must be refused, or
 * `null` when it is legal.
 *
 * Validates the play as **one atomic action** through the single placement
 * gate ({@link ./TheRisingOrdering.evaluatePlacementGate},
 * RISE-0MVPAAGM3008OJAB, play signature RISE-0MVSRUDCV0061WH0): a slot the
 * adversary already holds is a **face-off** gated by coexistence alone — legal
 * whenever every card of the play could have been alive alongside every member
 * of the opposing stack and the player's own stack members, whatever the death
 * years of cards
 * in other slots; the play's cards need not coexist with each other in a
 * face-off (RISE-0MVXY2465002GQP8) — a slot the player already holds is a
 * **stack target** likewise gated by coexistence alone (RISE-0MW6M3LBD001PDSW),
 * and an **empty slot (free on both sides)** keeps the **combined** shared
 * timeline in non-decreasing death-year order (RISE-0MVNZXRMZ001EZTC). The
 * gate runs **once** over the play's final stack shape, so a batch cannot sneak
 * an out-of-order or non-coexisting card past the rule: one offending card
 * refuses the whole play. Occupancy is read from the **raw** board, so an
 * own-occupied slot whose figure does not resolve still counts as a stack
 * target.
 *
 * Precedence is the gate's: a contested pair that could never coexist is
 * reported with the coexistence copy only — a neighbour's date is never
 * surfaced as the reason a face-off was refused (RISE-0MVLFQGU7002K8KY).
 *
 * A spirit id outside the shipped roster has no resolvable lifespan and is
 * treated as unconstrained, matching the adversary path and the legacy
 * synthetic fixtures. The roster-aware player gate is
 * `canPlaceFromHand` in {@link ./TheRisingRules}.
 */
function playerPlayRejection(
  board: readonly BoardSlot[],
  slotIndex: number,
  placements: readonly SpiritPlacement[],
): string | null {
  const play: Spirit[] = [];
  for (const placement of placements) {
    const spirit = ROSTER.spirits.find((candidate) => candidate.id === placement.spiritId);
    if (!spirit) {
      return null;
    }
    play.push(spirit);
  }
  const ownMembers = stackMembers(board, slotIndex, 'player')
    .map((member) => ROSTER.spirits.find((candidate) => candidate.id === member.spiritId))
    .filter((member): member is Spirit => member !== undefined);
  // Every resolvable member of the opposing stack, bottom → top: a face-off
  // must be possible against all of them, not just the top card
  // (RISE-0MY67343I006PUSX).
  const opposingMembers = stackMembers(board, slotIndex, 'adversary')
    .map((member) => ADVERSARIES.find((candidate) => candidate.id === member.adversaryId))
    .filter((member): member is Adversary => member !== undefined);
  const gate = evaluatePlacementGate({
    board: orderingBoard(board),
    slotIndex,
    candidate: play[0],
    contested: stackDepth(board, slotIndex, 'adversary') > 0,
    // Raw own-side occupancy: a slot the player already holds is a stack
    // target gated by coexistence alone (RISE-0MW6M3LBD001PDSW).
    ownOccupied: stackDepth(board, slotIndex, 'player') > 0,
    opposingMembers,
    playmates: play.slice(1),
    ownMembers,
  });
  return gate.legal ? null : gate.reason;
}

/**
 * The readable rejection reason when the `adversary-play` transition must
 * refuse a **play**, or `null` when it is legal.
 *
 * Delegates to the **single** placement gate
 * ({@link ./TheRisingOrdering.evaluatePlacementGate},
 * RISE-0MVPAAGM3008OJAB, play signature RISE-0MVSRUDCV0061WH0): a slot the
 * player already holds is a **face-off** gated by coexistence alone — every card
 * of the play must overlap every member of the opposing stack and the
 * adversary's own stack
 * members, but not each other (RISE-0MVXY2465002GQP8) — a slot the adversary
 * already holds is a **stack target** likewise gated by coexistence alone
 * (RISE-0MW6M3LBD001PDSW), while an **empty slot (free on both sides)** keeps the
 * **combined** shared timeline in non-decreasing death-year order
 * (RISE-0MVNZXRMZ001EZTC). Because the transition, `canPlaceFromHand` and the AI
 * policy's candidate filter share the helper, a direct (AI, harness or UI) play
 * can never be accepted where the player gate would refuse it, or refused where
 * the AI believes it legal.
 *
 * Precedence is the gate's: a contested pair that could never coexist is
 * reported with the coexistence copy only — a neighbour's date is never
 * surfaced as the reason a face-off was refused (RISE-0MVLFQGU7002K8KY).
 *
 * An adversary id outside the shipped deck has no resolvable lifespan and is
 * treated as unconstrained, matching the legacy strongest-into-lowest-free-slot
 * escape.
 */
function adversaryPlayRejection(
  board: readonly BoardSlot[],
  slotIndex: number,
  placements: readonly AdversaryPlacement[],
): string | null {
  const play: Adversary[] = [];
  for (const placement of placements) {
    const adversary = ADVERSARIES.find((candidate) => candidate.id === placement.adversaryId);
    if (!adversary) {
      return null;
    }
    play.push(adversary);
  }
  const ownMembers = stackMembers(board, slotIndex, 'adversary')
    .map((member) => ADVERSARIES.find((candidate) => candidate.id === member.adversaryId))
    .filter((member): member is Adversary => member !== undefined);
  // Every resolvable member of the opposing stack, bottom → top: a face-off
  // must be possible against all of them, not just the top card
  // (RISE-0MY67343I006PUSX).
  const opposingMembers = stackMembers(board, slotIndex, 'player')
    .map((member) => ROSTER.spirits.find((candidate) => candidate.id === member.spiritId))
    .filter((member): member is Spirit => member !== undefined);
  const gate = evaluatePlacementGate({
    board: orderingBoard(board),
    slotIndex,
    candidate: play[0],
    contested: stackDepth(board, slotIndex, 'player') > 0,
    // Raw own-side occupancy: a slot the adversary already holds is a stack
    // target gated by coexistence alone (RISE-0MW6M3LBD001PDSW).
    ownOccupied: stackDepth(board, slotIndex, 'adversary') > 0,
    opposingMembers,
    playmates: play.slice(1),
    ownMembers,
  });
  return gate.legal ? null : gate.reason;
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

/**
 * The result of an inside-hand reorder ({@link reorderHand}).
 *
 * Both the hand and the report are renderer-free, so the drag interaction's
 * model half is unit-testable in Node exactly like the rest of this module.
 */
export interface ReorderHandResult {
  /**
   * The hand in its new order — always a **fresh** array, never the input
   * (even for a no-op), so a caller can hand it straight to
   * {@link RisingState.hand} without sharing the caller's array.
   */
  readonly hand: readonly string[];
  /** Whether the card actually changed position (`false` for a no-op). */
  readonly moved: boolean;
  /**
   * The moved card's id, or `null` when {@link ReorderHandResult.moved} is
   * `false` (nothing moved, so there is no moved card to report).
   */
  readonly movedCardId: string | null;
}

/** Clamp a hand index onto the hand's bounds (`0 … length - 1`). */
function clampHandIndex(index: number, length: number): number {
  // `NaN` names no position; treat it as the front. `±Infinity` clamps to the
  // corresponding bound through the same `min`/`max`. Fractions truncate.
  if (Number.isNaN(index)) {
    return 0;
  }
  return Math.min(length - 1, Math.max(0, Math.trunc(index)));
}

/**
 * Move the hand card at `from` to `to`, returning the new hand order.
 *
 * Hand order is **presentation only** — legality still comes from
 * {@link ./TheRisingRules.applyPlay}, never from a card's position — but the
 * order the player arranges must be the order the model holds, so the move is
 * applied to {@link RisingState.hand} (the array `resolveSpirits` /
 * `refreshAll` read) rather than only to the view. That is what lets the new
 * order survive the next repaint, autosave and reload.
 *
 * Pure: returns a fresh hand array (the input is never mutated) plus the moved
 * card id, so the caller can build the undoable
 * {@link ./scenes/TheRisingCommands.ReorderHandCommand}. `from` and `to` are
 * **clamped** onto the hand's bounds, `from === to` (including after clamping)
 * is a no-op that reports `moved: false`, and an empty hand is a no-op too.
 *
 * @param hand - The current hand, in order.
 * @param from - The index of the card to move.
 * @param to   - The index the card should end up at in the returned hand.
 */
export function reorderHand(
  hand: readonly string[],
  from: number,
  to: number,
): ReorderHandResult {
  if (hand.length === 0) {
    return { hand: [], moved: false, movedCardId: null };
  }
  const fromIndex = clampHandIndex(from, hand.length);
  const toIndex = clampHandIndex(to, hand.length);
  if (fromIndex === toIndex) {
    return { hand: [...hand], moved: false, movedCardId: null };
  }
  const next = [...hand];
  const [movedCardId] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, movedCardId);
  return { hand: next, moved: true, movedCardId };
}

// ── State machine ───────────────────────────────────────────

/**
 * The discard payload: an **ordered set** of hand cards for one discard
 * action.
 *
 * The canonical shape is `spiritIds`, the whole carried set (the selected hand
 * cards in hand order), applied in one transition as the turn's single action
 * (RISE-0MW3UHJLT002YGCX). It mirrors {@link PlayEvent}'s `placements` list: a
 * discard may carry several cards, and an illegal card refuses the **whole**
 * set. The legacy single `spiritId` remains a valid shape and means exactly a
 * one-element set, so a single-card caller needs no branch.
 */
export type DiscardEvent =
  | {
      readonly spiritIds: readonly string[];
      readonly spiritId?: undefined;
    }
  | {
      readonly spiritIds?: undefined;
      readonly spiritId: string;
    };

/**
 * Events that drive the phase state machine.
 *
 * {@link `resolve-slot`} and {@link `shift-timeline`} are the additive
 * `progressiveFaceOff` cadence (RISE-0MVM8CQ6B002KMAZ): a contested slot
 * resolves the moment it is formed, and a resolved slot 0 clears both cards
 * and compacts the timeline to the front (the lowest occupied slot becomes slot
 * 0). `resolve-slot` folds
 * the rules-computed {@link SlotResolution} into the state (removals, VP,
 * `lastFaceOff`); `shift-timeline` performs the left shift the record called
 * for. A cascade is the pair repeated until slot 0 is uncontested or empty.
 * `place-spirit` and `adversary-play` carry one slot's **play**
 * ({@link PlayEvent}, RISE-0MVSRUDCV0061WH0): one card, or several hand cards
 * laid together into the same slot, applied in one transition as the turn's
 * single action. A play that spans two slots, repeats a card, names a card
 * outside the hand or on the board, or fails the shared placement gate is
 * refused **atomically** — the input state is returned untouched.
 *
 * `move-timeline-card` (RISE-0MWJNMYZ4002CK5V) repositions the **player's**
 * own **whole** stack to a directly adjacent, completely empty slot as that
 * turn's action. The event is deliberately player-only — an adversary stack is
 * never movable by the player — so it carries no side switch. It routes
 * through the shared timeline-move legality seam, fails fast without mutation
 * on an illegal request (non-adjacent, empty source, occupied or
 * adversary-held target) and, on success, settles the phase to `place`
 * exactly as a placement does — the action is consumed and no cascade is
 * triggered (the target is empty, so no face-off can form).
 *
 * A discard likewise carries an ordered **set** of hand cards
 * ({@link DiscardEvent}, RISE-0MW3UHJLT002YGCX): the cards leave the hand
 * together and append to the face-up pile in the supplied (hand) order, in one
 * transition, so the turn settles from a single post-batch state and the pile
 * is never re-sorted or reshuffled. A set naming a card outside the hand,
 * repeating a card, or carrying no card at all is refused **atomically** — the
 * input state is returned untouched and the reason names the offending card.
 *
 * Retiring (`retire-spirit` / `adversary-retire`, RISE-0MWKLL1DN003563D)
 * carries a **slot index, never card ids** (plan decision PD2): the transition
 * derives the whole stack from `board[slotIndex]`, so every caller agrees on
 * what "the selection" is, and the whole stack leaves as one action. A retire
 * is legal only from an uncontested slot in the `idle` or `place` phase, and
 * is refused **atomically** otherwise ({@link retireRejection}).
 */
export type RisingEvent =
  | { readonly type: 'draw' }
  | ({ readonly type: 'place-spirit' } & PlayEvent<SpiritPlacement>)
  | ({ readonly type: 'discard-spirit' } & DiscardEvent)
  | ({ readonly type: 'adversary-play' } & PlayEvent<AdversaryPlacement>)
  | { readonly type: 'adversary-discard'; readonly adversaryId: string }
  | { readonly type: 'retire-spirit'; readonly slotIndex: number }
  | { readonly type: 'adversary-retire'; readonly slotIndex: number }
  | {
      /**
       * Play a key-moment card from hand onto a **board slot** as the turn's
       * single action (schema v9). A moment may open an empty slot or join the
       * player's own slot, but never an enemy-held slot (a moment cannot
       * contest). At most one moment occupies a slot.
       */
      readonly type: 'play-moment';
      /** The moment card id, currently in the player's hand. */
      readonly momentId: string;
      /** The board slot the moment is bound to. */
      readonly slotIndex: number;
    }
  | {
      /**
       * Play a key-moment card from the **adversary's** hand onto a board slot,
       * as the adversary turn's single action. Mirrors the player's
       * `play-moment`: the adversary's moment joins its own slot or opens an
       * empty one and may not be placed into a player-held slot.
       */
      readonly type: 'adversary-play-moment';
      /** The moment card id, currently in the adversary's hand. */
      readonly momentId: string;
      /** The board slot the moment is bound to. */
      readonly slotIndex: number;
    }
  | { readonly type: 'end-turn' }
  | { readonly type: 'resolve-slot'; readonly direction: FaceOffDirection; readonly resolution: SlotResolution }
  | { readonly type: 'shift-timeline' }
  | {
      readonly type: 'move-timeline-card';
      /** The slot holding the stack that would move. */
      readonly sourceSlot: number;
      /** The adjacent, completely empty slot the stack would move into. */
      readonly targetSlot: number;
    }
  | { readonly type: 'end-game' }
  | {
      /**
       * Grant the opponent its single **final chance** after a side completes
       * its whole-timeline wall (RISE-0MX1TBYQ4005NWI3). The grant records the
       * wall-builder ({@link wallSide}) and stores the opponent as the side owed
       * the turn, stamped with the current {@link RisingState.turn}. The rules
       * layer evaluates the wall, not the state machine; this event is how the
       * live caller records the grant (persisted and undoable).
       */
      readonly type: 'grant-final-chance';
      /** The side that completed the whole-timeline wall. */
      readonly wallSide: BoardSide;
    }
  | {
      /**
       * Clear a pending final-chance grant (RISE-0MX1TBYQ4005NWI3): the wall
       * was broken by a win or an exact tie, so normal play resumes.
       */
      readonly type: 'clear-final-chance';
    };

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
 * Normalise a play event to its canonical one-slot placement list.
 *
 * Both accepted shapes (the canonical `placements` list and the legacy
 * single `slotIndex` + `placement` pair) become the same list here, so the
 * reducer below has exactly one apply path (RISE-0MVSRUDCV0061WH0).
 */
function playPlacements<TPlacement>(
  play: PlayEvent<TPlacement>,
): readonly SlotPlacement<TPlacement>[] {
  if (play.placements !== undefined) {
    return play.placements;
  }
  if (play.placement !== undefined) {
    return [{ slotIndex: play.slotIndex, placement: play.placement }];
  }
  return [];
}

/**
 * Normalise a discard event to its canonical ordered id list.
 *
 * The canonical `spiritIds` set and the legacy single `spiritId` become the
 * same list here, so the reducer has exactly one apply path and a one-element
 * set behaves exactly like a single-card discard (RISE-0MW3UHJLT002YGCX).
 */
function discardSpiritIds(event: DiscardEvent): readonly string[] {
  if (event.spiritIds !== undefined) {
    return event.spiritIds;
  }
  if (event.spiritId !== undefined) {
    return [event.spiritId];
  }
  return [];
}

/**
 * The single slot a play targets, or `null` when its cards span two slots —
 * a play is one action into one slot, never several (RISE-0MVSRUDCV0061WH0).
 */
function singleSlotIndex<TPlacement>(
  play: readonly SlotPlacement<TPlacement>[],
): number | null {
  const [first, ...rest] = play;
  if (first === undefined) {
    return null;
  }
  return rest.every((entry) => entry.slotIndex === first.slotIndex) ? first.slotIndex : null;
}

/**
 * Whether every slot of the shared board holds **both** a player and an
 * adversary card — the moment face-offs resolve.
 *
 * A slot counts as one occupant per side **regardless of stack depth**: five
 * occupied slots per side, not five cards (RISE-0MVSRU8Y3001CZGD, parent AC4).
 */
export function isBoardFull(board: readonly BoardSlot[]): boolean {
  return (
    board.length === BOARD_SLOT_COUNT &&
    board.every((_slot, index) =>
      stackDepth(board, index, 'player') > 0 && stackDepth(board, index, 'adversary') > 0,
    )
  );
}

/**
 * Whether a value is a non-negative whole-number of victory points.
 */
function isVpAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/**
 * The **single legality seam** for retiring a timeline stack
 * (RISE-0MWKLL1DN003563D, parent AC1/AC2).
 *
 * Returns `null` when `side` may retire the stack in `slotIndex`, or a
 * human-readable reason when it may not. The transition and the interaction
 * layer (the drop highlight, the drop acceptance and the click rejection) both
 * call this predicate, so the two can never disagree.
 *
 * The rule is the rules layer's existing **uncontested** term: a slot may be
 * retired from only when it holds the retiring side's own stack and **no**
 * opposing stack. Selecting a slot selects the **whole** stack, so a contested
 * slot (both sides present) is refused, and a slot with nothing of the side's
 * own is refused as nothing to retire. The phase rule is the transition's
 * alone — it is turn state, not board state — but every board refusal is
 * reported here.
 *
 * @param board     - The shared board to test.
 * @param slotIndex - The slot whose stack would be retired.
 * @param side      - The side that would retire it.
 */
export function retireRejection(
  board: readonly BoardSlot[],
  slotIndex: number,
  side: StackSide,
): string | null {
  if (!isValidSlotIndex(slotIndex)) {
    return `Board slot ${slotIndex} is not a valid board slot (0…${BOARD_SLOT_COUNT - 1}).`;
  }
  if (stackDepth(board, slotIndex, side) === 0) {
    return `Board slot ${slotIndex} holds nothing to retire for the ${side}.`;
  }
  const opposing: StackSide = side === 'player' ? 'adversary' : 'player';
  if (stackDepth(board, slotIndex, opposing) > 0) {
    return `Board slot ${slotIndex} is contested: only an uncontested stack may be retired.`;
  }
  return null;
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
 * the phase back to `idle`. A side may also **discard** hand card(s) at any
 * time (`idle` or `place`) via `discard-spirit` / `adversary-discard`
 * (RISE-0MVLJDX0J0070QXV): the turn becomes draw-or-play-or-discard, the card
 * — or the **whole carried set** (RISE-0MW3UHJLT002YGCX) — moves to that
 * side's face-up discard pile in the supplied order (never reshuffled, never
 * counted as deck exhaustion) and the phase becomes `discard` until `end-turn`
 * settles it. A side may instead **retire** a timeline stack it owns
 * (`retire-spirit` / `adversary-retire`, RISE-0MWKLL1DN003563D): an
 * **uncontested** slot's whole stack moves to that side's face-up discard pile
 * in stack order, the slot empties, and the phase becomes `discard` — the same
 * turn cost and the same settle as a hand discard, but a distinct action.
 * `end-game` transitions to the terminal `game-over` phase.
 *
 * Draw-and-play (`getDrawAndPlay`, on by default,
 * RISE-0MX1UKVAG0091C9L): while the flag is on a draw is never a standalone
 * turn — `end-turn` in the `draw` phase is refused and the `draw` phase accepts
 * `place-spirit` / `discard-spirit` as the follow-up action, so a side may draw
 * and then play or discard in the same turn. With the flag off the legacy
 * one-action turn is kept: a draw settles straight with `end-turn` and a
 * play/discard after a draw is refused. Draw legality (hand cap, empty deck)
 * is unchanged either way.
 *
 * Turn-draw pass (`getTurnDraw`, on by default, RISE-0MXN5P2Q100756OO;
 * parent RISE-0MXN027SG002QVJ9 AC4/AC5, Q1=A general pass): while the flag is
 * on `end-turn` is a **general pass** — it is legal from every live phase
 * (`idle`, `draw`, `place`, `discard`), including the `draw` phase that
 * draw-and-play parks a drawn turn in, so a side can always settle a turn
 * without a play or a discard. The pass never draws: only `phase` and `turn`
 * change. `game-over` (and any other non-live phase) keeps the existing
 * refusal and wording. With the flag off the draw-and-play matrix above is
 * untouched.
 *
 * Turn-draw parked action window (`isTurnDrawActionWindow`,
 * RISE-0MXN027SG002QVJ9 audit-rejection fix): while the turn-draw flag is on,
 * the `draw` phase a drawn turn is parked in is the **whole** action window —
 * every action that was legal from `idle` at turn start (`move-timeline-card`,
 * `retire-spirit`/`adversary-retire`, `play-moment`/`adversary-play-moment`)
 * is legal there too, alongside the draw-and-play follow-up place/discard.
 * A second draw is the one exception: the `draw` transition keeps its
 * `idle`/`place` gate. With the flag off the parked window does not exist and
 * the legacy draw-and-play phase matrix is untouched.
 *
 * Immediate-resolution cadence (`progressiveFaceOff`, RISE-0MVM8CQ6B002KMAZ):
 * `resolve-slot` folds one rules-computed {@link SlotResolution} (removals,
 * VP, `lastFaceOff`) into the state, and `shift-timeline` compacts the
 * timeline to the front after a slot-0 resolution cleared both slot-0 cards
 * (closing the whole leading gap). Both events are legal in every non-terminal phase and
 * leave the phase unchanged, so the caller continues with the other side.
 */

/**
 * Apply one played moment onto a board slot, shared by the player's
 * `play-moment` and the adversary's `adversary-play-moment` transitions.
 *
 * The two transitions differ only in **which hand** holds the moment (the
 * player's `hand` or the adversary's `adversaryHand`) and the **phase** check
 * each caller runs; the board arithmetic — bind the moment to its owner's side
 * of the target slot, enforce the one-moment-per-slot cap, and run the shared
 * placement gate with the moment's single-year window (`momentGateFigure`) —
 * is one shared path, so the two sides can never drift apart. The moment's
 * aura (the allied `+value`, the key-figure doubling and the two-person
 * named-enemy debuff) is read from the slot when the rules layer builds the
 * board, not folded into any placement here.
 *
 * Pure: never mutates `state`; a rejected play returns the original state.
 */
function applyMomentPlay(
  state: RisingState,
  momentId: string,
  slotIndex: number,
  handKey: 'hand' | 'adversaryHand',
  momentDeck: MomentDeck,
): TransitionResult {
  const hand = state[handKey];
  if (!isMomentId(momentId)) {
    return reject(state, `"${momentId}" is not a moment card id.`);
  }
  if (!hand.includes(momentId)) {
    return reject(
      state,
      handKey === 'hand'
        ? `Moment "${momentId}" is not in hand.`
        : `Moment "${momentId}" is not in the adversary hand.`,
    );
  }
  const moment = findMomentById(momentId, momentDeck);
  if (moment === undefined) {
    return reject(state, `Moment "${momentId}" is not a known moment card.`);
  }
  if (!isValidSlotIndex(slotIndex)) {
    return reject(state, `Slot ${slotIndex} is not a valid board slot.`);
  }
  const targetSlot = state.board[slotIndex]!;
  if (targetSlot.playerMomentId !== undefined || targetSlot.adversaryMomentId !== undefined) {
    return reject(state, `Slot ${slotIndex} already holds a moment.`);
  }
  const ownSide: BoardSide = handKey === 'hand' ? 'player' : 'adversary';
  const enemySide: BoardSide = ownSide === 'player' ? 'adversary' : 'player';
  const enemyOccupied = stackDepth(state.board, slotIndex, enemySide) > 0;
  const ownOccupied = stackDepth(state.board, slotIndex, ownSide) > 0;
  const ownMembers = stackMembers(state.board, slotIndex, ownSide)
    .map((member) =>
      ownSide === 'player'
        ? ROSTER.spirits.find(
            (candidate) => candidate.id === (member as SpiritPlacement).spiritId,
          )
        : ADVERSARIES.find(
            (candidate) => candidate.id === (member as AdversaryPlacement).adversaryId,
          ),
    )
    .filter((member): member is Spirit | Adversary => member !== undefined);
  // Every resolvable member of the opposing stack, bottom → top: a moment may
  // only contest figures it coexists with **all** of (RISE-0MY67343I006PUSX).
  const opposingMembers = stackMembers(state.board, slotIndex, enemySide)
    .map((member) =>
      enemySide === 'player'
        ? ROSTER.spirits.find(
            (candidate) => candidate.id === (member as SpiritPlacement).spiritId,
          )
        : ADVERSARIES.find(
            (candidate) => candidate.id === (member as AdversaryPlacement).adversaryId,
          ),
    )
    .filter((member): member is Spirit | Adversary => member !== undefined);
  // The single placement gate: the moment's single-year window `[year, year]`
  // is the only year comparison, and it also refuses an enemy-held contest.
  const gate = evaluatePlacementGate({
    board: orderingBoard(state.board),
    slotIndex,
    candidate: momentGateFigure(moment),
    contested: enemyOccupied,
    ownOccupied,
    opposingMembers,
    ownMembers,
  });
  if (!gate.legal) {
    return reject(state, gate.reason ?? `Moment "${momentId}" cannot be placed in slot ${slotIndex}.`);
  }
  const nextHand = hand.filter((id) => id !== momentId);
  const board = state.board.map((existing, index) =>
    index !== slotIndex
      ? existing
      : ownSide === 'player'
        ? { ...existing, playerMomentId: momentId }
        : { ...existing, adversaryMomentId: momentId },
  );
  return accept(
    handKey === 'hand'
      ? { ...state, phase: 'place', hand: nextHand, board }
      : { ...state, phase: 'place', adversaryHand: nextHand, board },
  );
}

/**
 * Whether the state's `draw` phase is the **follow-up** window: with
 * draw-and-play or turn-draw a draw parks the turn in `draw` awaiting a place
 * or a discard (RISE-0MX1UKVAG0091C9L, RISE-0MXN027SG002QVJ9).
 */
export function isDrawFollowUpPhase(state: RisingState): boolean {
  return state.phase === 'draw' && (getDrawAndPlay() || getTurnDraw());
}

/**
 * Whether the state's `draw` phase is the **turn-draw parked action window**
 * (RISE-0MXN027SG002QVJ9, audit-rejection fix). The automatic turn-start draw
 * parks the turn in `draw` for the player's whole action window (a turn is
 * "draw, then act or skip"), so every action that was legal from `idle` at
 * turn start — move a timeline stack, retire, play a moment — is legal there
 * too. A second draw is the one exception: the `draw` transition keeps its
 * `idle`/`place` gate (parent A4/A7). With the turn-draw flag off the phase
 * keeps its legacy draw-and-play meaning (a follow-up place or discard only).
 */
export function isTurnDrawActionWindow(state: RisingState): boolean {
  return state.phase === 'draw' && getTurnDraw();
}

export function transition(
  state: RisingState,
  event: RisingEvent,
  momentDeck: MomentDeck = MOMENT_CARDS,
): TransitionResult {
  switch (event.type) {
    case 'play-moment': {
      if (state.phase === 'game-over') {
        return reject(state, 'The game is over.');
      }
      // The turn-draw parked window admits a moment exactly as `idle` does
      // (RISE-0MXN027SG002QVJ9 rejection fix).
      if (
        state.phase !== 'idle' &&
        state.phase !== 'place' &&
        !isTurnDrawActionWindow(state)
      ) {
        return reject(
          state,
          `Cannot play a moment while in phase "${state.phase}".`,
        );
      }
      return applyMomentPlay(state, event.momentId, event.slotIndex, 'hand', momentDeck);
    }

    case 'adversary-play-moment': {
      if (state.phase === 'game-over') {
        return reject(state, 'The game is over.');
      }
      // Under the draw-and-play flag a moment is a legal follow-up to a draw
      // (RISE-0MX1TETZA009I0AG), so the adversary may draw and then play it.
      const drawFollowUp = isDrawFollowUpPhase(state);
      if (state.phase !== 'idle' && state.phase !== 'place' && !drawFollowUp) {
        return reject(
          state,
          `Cannot play an adversary moment while in phase "${state.phase}".`,
        );
      }
      return applyMomentPlay(
        state,
        event.momentId,
        event.slotIndex,
        'adversaryHand',
        momentDeck,
      );
    }

    case 'draw': {
      if (state.phase === 'game-over') {
        return reject(state, 'The game is over.');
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
      // Under the draw-and-play flag a play is the follow-up action to a draw
      // (RISE-0MX1UKVAG0091C9L), so the `draw` phase is a legal place phase.
      // With the flag off, a draw still ends the turn and cannot be followed
      // by a play.
      const drawFollowUp = isDrawFollowUpPhase(state);
      if (state.phase !== 'idle' && state.phase !== 'place' && !drawFollowUp) {
        return reject(state, `Cannot place while in phase "${state.phase}".`);
      }
      const entries = playPlacements<SpiritPlacement>(event);
      if (entries.length === 0) {
        return reject(state, 'A play must contain at least one card.');
      }
      const slotIndex = singleSlotIndex(entries);
      if (slotIndex === null) {
        return reject(
          state,
          'A play must land in a single board slot; one action never spreads across slots.',
        );
      }
      if (!isValidSlotIndex(slotIndex)) {
        return reject(state, `Slot ${slotIndex} is not a valid board slot.`);
      }
      const play = entries.map((entry) => entry.placement);
      const playedIds = new Set<string>();
      for (const placement of play) {
        if (!state.hand.includes(placement.spiritId)) {
          return reject(state, `Spirit "${placement.spiritId}" is not in hand.`);
        }
        // A card already on the board — in **any** stack — cannot be played
        // again (parent AC4: the economy is unchanged by stacking).
        if (
          state.board.some((_slot, index) =>
            stackMembers(state.board, index, 'player').some(
              (member) => member.spiritId === placement.spiritId,
            ),
          )
        ) {
          return reject(state, `Spirit "${placement.spiritId}" is already on the board.`);
        }
        if (playedIds.has(placement.spiritId)) {
          return reject(
            state,
            `Spirit "${placement.spiritId}" appears more than once in the play.`,
          );
        }
        playedIds.add(placement.spiritId);
      }
      // The whole play passes the shared placement gate once, on the final
      // stack shape; any failure refuses the entire play (atomic).
      const playRejection = playerPlayRejection(state.board, slotIndex, play);
      if (playRejection !== null) {
        return reject(state, playRejection);
      }
      const sweep = momentSweptByPlacement(state, slotIndex, 'player');
      const placedBoard = state.board.map((slot, index) =>
        index === slotIndex
          ? { ...slot, player: [...stackMembers(state.board, index, 'player'), ...play] }
          : slot,
      );
      const board = sweep
        ? boardWithSweptMoment(placedBoard, slotIndex, sweep.side)
        : placedBoard;
      const next: RisingState = {
        ...state,
        phase: 'place',
        board,
        // The whole play leaves the hand in **one** transition: the play is
        // the turn's single action.
        hand: state.hand.filter((id) => !playedIds.has(id)),
        // A swept moment moves face-up to its owner's discard pile, exactly
        // like a discard or retire, so deck recycling stays consistent.
        ...(sweep === null
          ? {}
          : sweep.side === 'player'
            ? { playerDiscard: [...state.playerDiscard, sweep.momentId] }
            : { adversaryDiscard: [...state.adversaryDiscard, sweep.momentId] }),
        lastPlacedSpiritId: play[play.length - 1].spiritId,
      };
      return accept(next);
    }

    case 'discard-spirit': {
      if (state.phase === 'game-over') {
        return reject(state, 'The game is over.');
      }
      // Allow multiple discard actions in a single turn — the phase stays
      // `discard` after the first batch so the player (or adversary) may
      // discard again without ending the turn (RISE-0MX0HTUAO0023VIJ). Under
      // the draw-and-play flag a discard is also a legal follow-up to a draw
      // (RISE-0MX1UKVAG0091C9L); with the flag off a draw ends the turn.
      const drawFollowUp = isDrawFollowUpPhase(state);
      if (
        state.phase !== 'idle' &&
        state.phase !== 'place' &&
        state.phase !== 'discard' &&
        !drawFollowUp
      ) {
        return reject(state, `Cannot discard while in phase "${state.phase}".`);
      }
      const spiritIds = discardSpiritIds(event);
      if (spiritIds.length === 0) {
        return reject(state, 'A discard must name at least one card.');
      }
      // Validate the **whole** set before any mutation, so one bad card refuses
      // the entire discard and the input state is returned untouched (atomic).
      const discarded = new Set<string>();
      for (const spiritId of spiritIds) {
        if (!state.hand.includes(spiritId)) {
          return reject(state, `Spirit "${spiritId}" is not in hand.`);
        }
        if (discarded.has(spiritId)) {
          return reject(
            state,
            `Spirit "${spiritId}" appears more than once in the discard.`,
          );
        }
        discarded.add(spiritId);
      }
      // One transition: the whole set leaves the hand and appends to the pile
      // in the supplied (hand) order — never re-sorted, never reshuffled.
      return accept({
        ...state,
        phase: 'discard',
        hand: state.hand.filter((id) => !discarded.has(id)),
        playerDiscard: [...state.playerDiscard, ...spiritIds],
      });
    }

    case 'adversary-discard': {
      if (state.phase === 'game-over') {
        return reject(state, 'The game is over.');
      }
      // Symmetric to discard-spirit: the adversary may also discard multiple
      // times in a single turn (RISE-0MX0HTUAO0023VIJ). Under the draw-and-play
      // flag a discard is a legal follow-up to a draw (RISE-0MX1TETZA009I0AG).
      const drawFollowUp = isDrawFollowUpPhase(state);
      if (
        state.phase !== 'idle' &&
        state.phase !== 'place' &&
        state.phase !== 'discard' &&
        !drawFollowUp
      ) {
        return reject(state, `Cannot discard while in phase "${state.phase}".`);
      }
      if (!state.adversaryHand.includes(event.adversaryId)) {
        return reject(state, `Adversary "${event.adversaryId}" is not in hand.`);
      }
      return accept({
        ...state,
        phase: 'discard',
        adversaryHand: state.adversaryHand.filter((id) => id !== event.adversaryId),
        adversaryDiscard: [...state.adversaryDiscard, event.adversaryId],
      });
    }

    case 'retire-spirit':
    case 'adversary-retire': {
      const side: StackSide = event.type === 'retire-spirit' ? 'player' : 'adversary';
      if (state.phase === 'game-over') {
        return reject(state, 'The game is over.');
      }
      // The turn-draw parked window admits a retire exactly as `idle` does
      // (RISE-0MXN027SG002QVJ9 rejection fix).
      if (
        state.phase !== 'idle' &&
        state.phase !== 'place' &&
        !isTurnDrawActionWindow(state)
      ) {
        return reject(state, `Cannot retire while in phase "${state.phase}".`);
      }
      // Board eligibility comes from the one shared predicate, so a direct
      // caller and the interaction layer can never disagree about what may be
      // retired (RISE-0MWKLL1DN003563D, parent AC1/AC2).
      const reason = retireRejection(state.board, event.slotIndex, side);
      if (reason !== null) {
        return reject(state, reason);
      }
      // The whole stack leaves, bottom to top, in stack order, and the slot's
      // own side empties. One transition, so the board and the pile can never
      // disagree about what was retired (plan decision PD2).
      const cardIds =
        side === 'player'
          ? stackMembers(state.board, event.slotIndex, 'player').map(
              (member) => member.spiritId,
            )
          : stackMembers(state.board, event.slotIndex, 'adversary').map(
              (member) => member.adversaryId,
            );
      const board = state.board.map((slot, index) => {
        if (index !== event.slotIndex) {
          return slot;
        }
        return side === 'player'
          ? { ...slot, player: [] }
          : { ...slot, adversary: [] };
      });
      // The purge rule (RISE-0MYABD5X4008O9P0): a retire only ever applies to
      // an uncontested slot, so the slot is now empty on both sides and any
      // moment bound to it leaves to its owner's discard in the same
      // transition. The purged moment is appended after the retired cards.
      const purge = purgeEmptySlotMoments(board, [event.slotIndex]);
      const purgedPlayerMoments = purge.purged
        .filter((purgeInfo) => purgeInfo.side === 'player')
        .map((purgeInfo) => purgeInfo.momentId);
      const purgedAdversaryMoments = purge.purged
        .filter((purgeInfo) => purgeInfo.side === 'adversary')
        .map((purgeInfo) => purgeInfo.momentId);
      // A retire reuses the `discard` phase and its settle (plan decision
      // PD1) but never emits a `shift-timeline`: a retire leaves a gap, and the
      // shift is a slot-0 *resolution* mechanic (PD3).
      return accept({
        ...state,
        phase: 'discard',
        board: purge.board,
        playerDiscard: [
          ...state.playerDiscard,
          ...(side === 'player' ? cardIds : []),
          ...purgedPlayerMoments,
        ],
        adversaryDiscard: [
          ...state.adversaryDiscard,
          ...(side === 'adversary' ? cardIds : []),
          ...purgedAdversaryMoments,
        ],
      });
    }

    case 'adversary-play': {
      if (state.phase === 'game-over') {
        return reject(state, 'The game is over.');
      }
      if (
        state.phase !== 'idle' &&
        state.phase !== 'draw' &&
        state.phase !== 'place'
      ) {
        return reject(state, `Cannot play an adversary while in phase "${state.phase}".`);
      }
      const entries = playPlacements<AdversaryPlacement>(event);
      if (entries.length === 0) {
        return reject(state, 'A play must contain at least one card.');
      }
      const slotIndex = singleSlotIndex(entries);
      if (slotIndex === null) {
        return reject(
          state,
          'A play must land in a single board slot; one action never spreads across slots.',
        );
      }
      if (!isValidSlotIndex(slotIndex)) {
        return reject(state, `Slot ${slotIndex} is not a valid board slot.`);
      }
      const play = entries.map((entry) => entry.placement);
      const playedIds = new Set<string>();
      for (const placement of play) {
        if (!state.adversaryHand.includes(placement.adversaryId)) {
          return reject(state, `Adversary "${placement.adversaryId}" is not in hand.`);
        }
        // A card already on the board — in **any** stack — cannot be played
        // again (parent AC4: the economy is unchanged by stacking).
        if (
          state.board.some((_slot, index) =>
            stackMembers(state.board, index, 'adversary').some(
              (member) => member.adversaryId === placement.adversaryId,
            ),
          )
        ) {
          return reject(state, `Adversary "${placement.adversaryId}" is already on the board.`);
        }
        if (playedIds.has(placement.adversaryId)) {
          return reject(
            state,
            `Adversary "${placement.adversaryId}" appears more than once in the play.`,
          );
        }
        playedIds.add(placement.adversaryId);
      }
      // The single placement gate (RISE-0MVPAAGM3008OJAB, play signature
      // RISE-0MVSRUDCV0061WH0): a slot the player already holds is a face-off
      // gated by coexistence alone; a slot the adversary already holds is a
      // stack target likewise gated by coexistence alone (RISE-0MW6M3LBD001PDSW);
      // only an empty slot keeps the combined non-decreasing death-year rule.
      // The gate is the shared one from
      // {@link ./TheRisingOrdering}, so the pure transition, canPlaceFromHand
      // and the AI policy cannot drift. It runs once over the whole play, so
      // one offending card refuses the batch atomically.
      const playRejection = adversaryPlayRejection(state.board, slotIndex, play);
      if (playRejection !== null) {
        return reject(state, playRejection);
      }
      const sweep = momentSweptByPlacement(state, slotIndex, 'adversary');
      const placedBoard = state.board.map((slot, index) =>
        index === slotIndex
          ? { ...slot, adversary: [...stackMembers(state.board, index, 'adversary'), ...play] }
          : slot,
      );
      const board = sweep
        ? boardWithSweptMoment(placedBoard, slotIndex, sweep.side)
        : placedBoard;
      const next: RisingState = {
        ...state,
        phase: 'place',
        board,
        // The whole play leaves the hand and lands in one transition: the
        // play is the turn's single action (one `turn` increment, as before).
        adversaryHand: state.adversaryHand.filter((id) => !playedIds.has(id)),
        // A swept moment moves face-up to its owner's discard pile, exactly
        // like a discard or retire, so deck recycling stays consistent.
        ...(sweep === null
          ? {}
          : sweep.side === 'player'
            ? { playerDiscard: [...state.playerDiscard, sweep.momentId] }
            : { adversaryDiscard: [...state.adversaryDiscard, sweep.momentId] }),
        activeAdversaryId: play[play.length - 1].adversaryId,
        turn: state.turn + 1,
      };
      return accept(next);
    }

    case 'end-turn': {
      // Turn-draw ruleset (RISE-0MXN5P2Q100756OO, parent
      // RISE-0MXN027SG002QVJ9 AC4/AC5, Q1=A general pass): with the flag on,
      // `end-turn` is a **general pass** from every live phase — including the
      // `draw` phase draw-and-play parks a drawn turn in — so a side can always
      // settle without a play or a discard. The state spread below changes
      // only `phase` and `turn`, so the pass never draws. `game-over` and any
      // other non-live phase keep the existing refusal and wording. With the
      // flag off the draw-and-play matrix below is untouched.
      if (getTurnDraw()) {
        if (
          state.phase === 'idle' ||
          state.phase === 'draw' ||
          state.phase === 'place' ||
          state.phase === 'discard'
        ) {
          return accept({ ...state, phase: 'idle', turn: state.turn + 1 });
        }
        return reject(state, `Cannot end a turn while in phase "${state.phase}".`);
      }
      // Under the draw-and-play flag a draw is never a standalone turn: the
      // side must follow it with a play or a discard before settling
      // (RISE-0MX1UKVAG0091C9L). With the flag off a draw still ends the turn.
      if (getDrawAndPlay() && state.phase === 'draw') {
        return reject(
          state,
          'A draw must be followed by a play or a discard while draw-and-play is enabled.',
        );
      }
      if (state.phase !== 'draw' && state.phase !== 'place' && state.phase !== 'discard') {
        return reject(state, `Cannot end a turn while in phase "${state.phase}".`);
      }
      return accept({ ...state, phase: 'idle', turn: state.turn + 1 });
    }

    case 'resolve-slot': {
      if (state.phase === 'game-over') {
        return reject(state, 'The game is over.');
      }
      const { resolution } = event;
      if (!isValidSlotIndex(resolution.slotIndex)) {
        return reject(state, `Slot ${resolution.slotIndex} is not a valid board slot.`);
      }
      const playerCard = playerAtSlot(state.board, resolution.slotIndex);
      const adversaryCard = adversaryAtSlot(state.board, resolution.slotIndex);
      if (playerCard === null || adversaryCard === null) {
        return reject(
          state,
          `Board slot ${resolution.slotIndex} is not contested: an immediate face-off needs a card from both sides.`,
        );
      }
      // A resolution resolves the whole **stack** per side
      // (RISE-0MVSRUDWZ001OST1), so its ids and removals are validated against
      // the stack's members, not just the top card.
      const playerStackIds = stackMembers(state.board, resolution.slotIndex, 'player').map(
        (member) => member.spiritId,
      );
      const adversaryStackIds = stackMembers(state.board, resolution.slotIndex, 'adversary').map(
        (member) => member.adversaryId,
      );
      // Three-state outcome (RISE-0MVRMI9F0007HXBW): a decided step names a
      // winner and a losing side; a **tied** step (`outcome: 'tie'`) has
      // neither and records no losing card. A contradiction between the
      // fields is rejected with the rule it breaks.
      const isTie = resolution.outcome === 'tie';
      if (isTie) {
        if (resolution.winner !== null) {
          return reject(state, 'A tied immediate face-off records no winning side.');
        }
        if (resolution.loserCardId !== null) {
          return reject(state, 'A tied immediate face-off records no losing card — both cards leave.');
        }
      } else if (resolution.winner !== 'player' && resolution.winner !== 'adversary') {
        return reject(state, `Immediate face-off winner "${String(resolution.winner)}" is not one of the two sides.`);
      }
      if (!playerStackIds.includes(resolution.playerId)) {
        return reject(
          state,
          `Immediate face-off player card "${resolution.playerId}" is not a member of the player's stack at slot ${resolution.slotIndex}.`,
        );
      }
      if (!adversaryStackIds.includes(resolution.adversaryId)) {
        return reject(
          state,
          `Immediate face-off adversary card "${resolution.adversaryId}" is not a member of the adversary's stack at slot ${resolution.slotIndex}.`,
        );
      }
      const loserSide: BoardSide | null = isTie
        ? null
        : resolution.winner === 'player'
          ? 'adversary'
          : 'player';
      const losingStackIds = loserSide === 'player'
        ? playerStackIds
        : loserSide === 'adversary'
          ? adversaryStackIds
          : [];
      const disposals = resolution.disposals ?? [];
      // ── Support sweep (RISE-0MW3FPMTK004KAT5) ────────────────────────────
      // A defeat does not only cost the contested slot: it also sweeps the
      // contributing adjacent-slot supporter stacks of the **swept** side(s) —
      // the loser's on a win, **both** sides' on a tie — and a swept stack
      // leaves from **its own** slot, never the resolving one (parent
      // AC1/AC2/AC3). The damage exchange can also remove a supporter on
      // **either** side individually, so the fold reads both sides' contributing
      // helpers from the per-side support read-out and accounts for a removal
      // exactly when it is a member of one of those stacks. A removal the record
      // does not account for is still refused (parent AC6).
      const sweptSides: readonly BoardSide[] = ['player', 'adversary'];
      /** The swept supporter members, keyed `side:cardId`, each with its own slot. */
      const sweptSupporters = new Map<
        string,
        { readonly side: BoardSide; readonly slotIndex: number; readonly cardId: string }
      >();
      for (const side of sweptSides) {
        const support = side === 'player' ? resolution.playerSupport : resolution.adversarySupport;
        for (const helper of support.helpers) {
          // Only the immediately adjacent slots can carry support, so a read-out
          // naming any other slot accounts for no removal.
          if (
            !isValidSlotIndex(helper.slotIndex)
            || Math.abs(helper.slotIndex - resolution.slotIndex) !== 1
          ) {
            continue;
          }
          for (const member of stackMembers(state.board, helper.slotIndex, side)) {
            const cardId = memberId(member);
            sweptSupporters.set(`${side}:${cardId}`, {
              side,
              slotIndex: helper.slotIndex,
              cardId,
            });
          }
        }
      }
      // Validate the disposal destinations structurally before folding them:
      // each must name a card on the side it claims, use a known zone and
      // appear at most once per step (so a step can never move a card twice).
      // A swept supporter is disposed of from its own slot, so it is a valid
      // destination card even though it is not a member of the resolving slot.
      const disposed = new Set<string>();
      for (const disposal of disposals) {
        const onItsSide =
          (disposal.side === 'player'
            ? playerStackIds.includes(disposal.cardId)
            : adversaryStackIds.includes(disposal.cardId))
          || sweptSupporters.has(`${disposal.side}:${disposal.cardId}`);
        if (!onItsSide) {
          return reject(
            state,
            `Disposed card "${disposal.cardId}" is neither on the ${disposal.side} side of slot ${resolution.slotIndex} nor a swept ${disposal.side} supporter.`,
          );
        }
        if (disposal.destination !== 'deck' && disposal.destination !== 'discard') {
          return reject(
            state,
            `Disposal destination "${String(disposal.destination)}" is not "deck" or "discard".`,
          );
        }
        const key = `${disposal.side}:${disposal.cardId}`;
        if (disposed.has(key)) {
          return reject(
            state,
            `Card "${disposal.cardId}" is disposed of more than once in one step.`,
          );
        }
        disposed.add(key);
      }
      if (
        !isVpAmount(resolution.playerVp) ||
        !isVpAmount(resolution.adversaryVp) ||
        !Number.isFinite(resolution.playerStrength) ||
        !Number.isFinite(resolution.playerTotal) ||
        !Number.isFinite(resolution.adversaryTotal)
      ) {
        return reject(state, 'Immediate face-off VP must be a non-negative whole number and strengths must be finite.');
      }
      if (resolution.bothCardVp && !resolution.shifted) {
        return reject(state, 'Both-card VP is only scored by a slot-0 shift resolution.');
      }
      if (resolution.bothCardVp && isTie) {
        return reject(state, 'A tied immediate face-off scores no both-card victory points.');
      }
      if (resolution.shifted && resolution.slotIndex !== 0) {
        return reject(state, 'Only a slot-0 resolution shifts the timeline.');
      }
      // The own-stack (both-card) award is retired (Q9/AC4): a slot-0 win that
      // clears both contested stacks still shifts the timeline, it simply scores
      // the ordinary damage-based award (a mutual wipe's `0`, Q8).
      if (isTie && (resolution.playerVp !== 0 || resolution.adversaryVp !== 0)) {
        return reject(state, 'A tied immediate face-off awards no victory points to either side.');
      }
      if (!isTie && resolution.loserCardId === null) {
        return reject(state, 'A decided immediate face-off records the losing card.');
      }
      // The removals are checked structurally so a persisted resolution can
      // never clear a card the rules did not actually remove: the loser's
      // representative must belong to the losing stack, a **tie** and a slot-0
      // shift clear every member of both stacks, and every other step clears
      // only cards the damage exchange or the support sweep accounts for.
      if (resolution.loserCardId !== null && !losingStackIds.includes(resolution.loserCardId)) {
        return reject(
          state,
          `The losing card "${resolution.loserCardId}" is not on the losing side of slot ${resolution.slotIndex}.`,
        );
      }
      const removed = new Set(resolution.removedCardIds);
      // Every removal the record names must be a card the step can actually
      // clear: a member of either contested stack, a contributing supporter of
      // either side (the damage exchange can spill into an adjacent supporter
      // slot), or a card this step disposes of. Nothing else may leave play.
      const removableCardIds = new Set<string>([
        ...playerStackIds,
        ...adversaryStackIds,
        ...[...sweptSupporters.values()].map((supporter) => supporter.cardId),
      ]);
      for (const disposal of disposals) {
        removableCardIds.add(disposal.cardId);
      }
      const unaccountedRemovals = [...removed].filter((cardId) => !removableCardIds.has(cardId));
      if (unaccountedRemovals.length > 0) {
        return reject(
          state,
          `An immediate face-off may only remove cards in slot ${resolution.slotIndex}, its contributing supporter stacks and the cards it disposes of; "${unaccountedRemovals[0]}" is none of those.`,
        );
      }
      // A **tie** and a slot-0 **shift** both remove every member of both
      // contested stacks (mutual destruction / the both-card rule); the
      // damage exchange may also remove supporters individually, which the
      // per-card accounting above already permits.
      if (isTie || resolution.shifted) {
        const bothStacks = [...playerStackIds, ...adversaryStackIds];
        const missing = bothStacks.filter((cardId) => !removed.has(cardId));
        if (missing.length > 0) {
          return reject(
            state,
            `${isTie ? 'A tied' : 'A slot-0 shift'} face-off removes both cards in slot ${resolution.slotIndex} — every member of both stacks; "${missing[0]}" is missing.`,
          );
        }
      } else {
        // A defeat clears the losing stack whole; the symmetric exchange may
        // additionally remove winning members and supporters it took to zero.
        const missing = losingStackIds.filter((cardId) => !removed.has(cardId));
        if (missing.length > 0) {
          return reject(
            state,
            `A decided immediate face-off removes every member of the losing stack in slot ${resolution.slotIndex}; "${missing[0]}" is missing.`,
          );
        }
      }
      // Damage reductions (RISE-0MVXY8I670004VOV). A step may report the
      // surviving members either side that the exchange lowered; the fold
      // persists each reduction on the board placement so every later rules
      // read (`stateBoardToLoopBoard`) sees the reduced strength. The re-checks
      // are deliberately structural: a reduction must name a member of the
      // resolving slot or a contributing supporter slot, at its own stack
      // position, take at least one whole point and leave at least one point (a
      // member at zero is *removed*, which the removal fields already express),
      // and never carry a member past its authored strength. A reduction that
      // survives validation is added to the member's existing reduction, so a
      // card damaged twice accumulates both points.
      const reductions = resolution.strengthReductions ?? [];
      const reducedMembers = new Set<string>();
      for (const reduction of reductions) {
        if (reduction.side !== 'player' && reduction.side !== 'adversary') {
          return reject(
            state,
            `Reduced card "${reduction.cardId}" names an unknown side "${String(reduction.side)}".`,
          );
        }
        // The reduction's slot defaults to the resolving slot; a survivor in a
        // contributing supporter stack carries its own adjacent slot.
        const reductionSlot = reduction.slotIndex ?? resolution.slotIndex;
        // Either side can absorb damage, at the contested slot or a contributing
        // supporter slot beside it.
        if (Math.abs(reductionSlot - resolution.slotIndex) > 1) {
          return reject(
            state,
            `A reduced card "${reduction.cardId}" must sit in the contested slot or a contributing supporter slot beside it.`,
          );
        }
        if (!isValidSlotIndex(reductionSlot)) {
          return reject(
            state,
            `Reduced card "${reduction.cardId}" names an invalid slot ${reductionSlot}.`,
          );
        }
        const reducedStack = stackMembers(state.board, reductionSlot, reduction.side);
        const reducedStackIds = reducedStack.map((member) => memberId(member));
        if (!reducedStackIds.includes(reduction.cardId)) {
          return reject(
            state,
            `Reduced card "${reduction.cardId}" is not a member of the ${reduction.side}'s stack at slot ${reductionSlot}.`,
          );
        }
        if (
          !Number.isInteger(reduction.stackIndex)
          || reduction.stackIndex < 0
          || reduction.stackIndex >= reducedStackIds.length
          || reducedStackIds[reduction.stackIndex] !== reduction.cardId
        ) {
          return reject(
            state,
            `Reduced card "${reduction.cardId}" is not at stack position ${reduction.stackIndex} of the ${reduction.side}'s stack at slot ${reductionSlot}.`,
          );
        }
        if (
          !Number.isInteger(reduction.strengthBefore)
          || !Number.isInteger(reduction.strengthAfter)
        ) {
          return reject(
            state,
            `A reduced card's strengths must be whole numbers ("${reduction.cardId}": ${reduction.strengthBefore} → ${reduction.strengthAfter}).`,
          );
        }
        if (reduction.strengthAfter >= reduction.strengthBefore) {
          return reject(
            state,
            `A reduction must take at least one point off "${reduction.cardId}" (${reduction.strengthBefore} → ${reduction.strengthAfter}).`,
          );
        }
        if (reduction.strengthAfter <= 0) {
          return reject(
            state,
            `"${reduction.cardId}" is reduced to ${reduction.strengthAfter}: a member at zero is removed from play, not reduced.`,
          );
        }
        const reductionKey = `${reduction.side}:${reduction.cardId}`;
        if (removed.has(reduction.cardId)) {
          return reject(
            state,
            `"${reduction.cardId}" is removed by this step and cannot also be reduced: a member at zero leaves play.`,
          );
        }
        if (reducedMembers.has(reductionKey)) {
          return reject(
            state,
            `Card "${reduction.cardId}" is reduced more than once in one step.`,
          );
        }
        reducedMembers.add(reductionKey);
        const alreadyReduced = reducedStack[reduction.stackIndex].strengthReduction ?? 0;
        const cumulativeReduction =
          alreadyReduced + (reduction.strengthBefore - reduction.strengthAfter);
        const authored = authoredStrength(reduction.side, reduction.cardId);
        // A moment changes the figure's base strength (allied aura, doubled key
        // figure, or named-enemy debuff), so the reduction ceiling is that
        // moment-inclusive base strength rather than the roster's authored
        // strength alone (RISE-0MWJHR520002TK0S).
        const reductionSlotBoard = state.board[reductionSlot]!;
        const momentAdjustment =
          authored === undefined
            ? 0
            : slotMomentAdjustmentForFigure(
                reductionSlotBoard,
                reduction.side,
                reduction.cardId,
                authored,
                ROSTER,
                ADVERSARIES,
                momentDeck,
              );
        const ceiling = (authored ?? 0) + momentAdjustment;
        if (authored !== undefined && cumulativeReduction >= ceiling) {
          return reject(
            state,
            momentAdjustment === 0
              ? `"${reduction.cardId}" would be reduced by ${cumulativeReduction}, at or past its authored strength of ${ceiling}: a member that loses its whole strength is removed from play.`
              : `"${reduction.cardId}" would be reduced by ${cumulativeReduction}, at or past its moment-inclusive base strength of ${ceiling}: a member that loses its whole strength is removed from play.`,
          );
        }
      }
      // The removal is **side-scoped** and **slot-scoped**: a removed member
      // leaves only from the stack it occupies — the resolving slot's own stacks
      // or a swept supporter's own adjacent slot — and a side's stack is only
      // emptied at a slot when the resolution removes **every** member of it
      // (parent AC2/AC3, RISE-0MVSRU8Y3001CZGD): the losing stack, both stacks on
      // a tie / slot-0 shift / `instantFaceOff`, a swept supporter stack whole,
      // or a member the damage took to zero while its
      // stack-mates survive (RISE-0MVWWBT8Y009FMZ6). Keying the side on the
      // **representative** id alone would empty a whole winning stack when the
      // damage happened to remove the top member. A removal keyed on the raw id
      // alone would also wipe the other side's card of the same id on an
      // unrelated slot (the failure mode RISE-0MVNABLJG000FLRQ fixed), so the
      // slot scope stays.
      const removalsBySideSlot = new Map<string, Set<string>>();
      const recordRemoval = (side: BoardSide, slotIndex: number, cardId: string): void => {
        const key = `${side}:${slotIndex}`;
        const ids = removalsBySideSlot.get(key);
        if (ids === undefined) {
          removalsBySideSlot.set(key, new Set([cardId]));
          return;
        }
        ids.add(cardId);
      };
      // The resolving slot's own stacks: every member the step removes leaves
      // from here (a swept supporter is never in this slot, and a same-id card
      // elsewhere on the board is never touched).
      for (const member of stackMembers(state.board, resolution.slotIndex, 'player')) {
        const cardId = memberId(member);
        if (removed.has(cardId)) {
          recordRemoval('player', resolution.slotIndex, cardId);
        }
      }
      for (const member of stackMembers(state.board, resolution.slotIndex, 'adversary')) {
        const cardId = memberId(member);
        if (removed.has(cardId)) {
          recordRemoval('adversary', resolution.slotIndex, cardId);
        }
      }
      // A swept supporter leaves from **its own** slot, so an adjacent slot can
      // lose one side's stack while the other side's stack there survives.
      for (const supporter of sweptSupporters.values()) {
        if (removed.has(supporter.cardId)) {
          recordRemoval(supporter.side, supporter.slotIndex, supporter.cardId);
        }
      }

      // Fold the disposal destinations into the existing arrays: the loser is
      // pushed to its owner's face-up discard pile and the winner appended to
      // the bottom of its owner's draw deck. Purely additive — no new persisted
      // field — and nothing is shuffled (append only).
      let drawDeck: readonly string[] = state.drawDeck;
      let playerDiscard: readonly string[] = state.playerDiscard;
      let adversaryDeck: readonly string[] = state.adversaryDeck;
      let adversaryDiscard: readonly string[] = state.adversaryDiscard;
      if (disposals.length > 0) {
        const nextDrawDeck = [...state.drawDeck];
        const nextPlayerDiscard = [...state.playerDiscard];
        const nextAdversaryDeck = [...state.adversaryDeck];
        const nextAdversaryDiscard = [...state.adversaryDiscard];
        for (const disposal of disposals) {
          if (disposal.side === 'player') {
            if (disposal.destination === 'deck') nextDrawDeck.push(disposal.cardId);
            else nextPlayerDiscard.push(disposal.cardId);
          } else if (disposal.destination === 'deck') {
            nextAdversaryDeck.push(disposal.cardId);
          } else {
            nextAdversaryDiscard.push(disposal.cardId);
          }
        }
        drawDeck = nextDrawDeck;
        playerDiscard = nextPlayerDiscard;
        adversaryDeck = nextAdversaryDeck;
        adversaryDiscard = nextAdversaryDiscard;
      }
      const foldedBoard = state.board.map((slot, index) => {
        const playerRemovals = removalsBySideSlot.get(`player:${index}`);
        const adversaryRemovals = removalsBySideSlot.get(`adversary:${index}`);
        // A reduction names the slot its member occupies: the resolving
        // contested slot **or** an adjacent supporter slot (the damage spill),
        // so apply the reductions whose effective slot is this one.
        const slotReductions = reductions.filter(
          (reduction) => (reduction.slotIndex ?? resolution.slotIndex) === index,
        );
        if (
          playerRemovals === undefined
          && adversaryRemovals === undefined
          && slotReductions.length === 0
        ) {
          return slot;
        }
        // A side is emptied at a slot only when **every** member there was
        // removed; a partially removed stack keeps its survivors in order.
        const player = playerRemovals === undefined
          ? slot.player
          : slot.player.filter((member) => !playerRemovals.has(memberId(member)));
        const adversary = adversaryRemovals === undefined
          ? slot.adversary
          : slot.adversary.filter((member) => !adversaryRemovals.has(memberId(member)));
        return {
          ...slot,
          // Reductions are persisted on the surviving members of their own
          // slot: the damage at the resolving slot, and a survivor (contested
          // or supporter) at its slot.
          player: slotReductions.length === 0
            ? player
            : withStrengthReductions(player, 'player', slotReductions),
          adversary: slotReductions.length === 0
            ? adversary
            : withStrengthReductions(adversary, 'adversary', slotReductions),
        };
      });
      // The purge rule (RISE-0MYABD5X4008O9P0): a slot the fold emptied of
      // characters on both sides loses its bound moment to its owner's face-up
      // discard pile in the same transition. Only slots this step removed a
      // card from are candidates, so a moment-only slot elsewhere is never
      // touched.
      const emptiedSlots = [
        ...new Set(
          [...removalsBySideSlot.keys()].map((key) => Number(key.split(':')[1])),
        ),
      ];
      const purge = purgeEmptySlotMoments(foldedBoard, emptiedSlots);
      if (purge.purged.length > 0) {
        playerDiscard = [
          ...playerDiscard,
          ...purge.purged
            .filter((purgeInfo) => purgeInfo.side === 'player')
            .map((purgeInfo) => purgeInfo.momentId),
        ];
        adversaryDiscard = [
          ...adversaryDiscard,
          ...purge.purged
            .filter((purgeInfo) => purgeInfo.side === 'adversary')
            .map((purgeInfo) => purgeInfo.momentId),
        ];
      }
      return accept({
        ...state,
        board: purge.board,
        playerVp: state.playerVp + resolution.playerVp,
        adversaryVp: state.adversaryVp + resolution.adversaryVp,
        drawDeck,
        playerDiscard,
        adversaryDeck,
        adversaryDiscard,
        lastFaceOff: {
          slotIndex: resolution.slotIndex,
          spiritId: resolution.playerId,
          adversaryId: resolution.adversaryId,
          spiritStrength: resolution.playerStrength,
          playerTotal: resolution.playerTotal,
          adversaryTotal: resolution.adversaryTotal,
          // The three-state outcome rides on the record verbatim, so a tied
          // step is persisted as a tie rather than as "not a player win"
          // (RISE-0MVRMIB7Z008P1HB).
          outcome: resolution.outcome,
          loserRemoved: isTie ? null : loserSide,
          playerVp: resolution.playerVp,
          adversaryVp: resolution.adversaryVp,
          direction: event.direction,
          // Stack membership and summed base strength ride on the record so a
          // consumer never re-derives a total (RISE-0MVSRUDWZ001OST1).
          spiritMembers: resolution.playerMembers,
          adversaryMembers: resolution.adversaryMembers,
          spiritBaseStrength: resolution.playerBaseStrength,
          adversaryBaseStrength: resolution.adversaryBaseStrength,
          // The removals and the VP basis ride on the record so a consumer never
          // re-derives why a side scored (RISE-0MWKP0U1U008KN6T AC5).
          removedCardIds: [...resolution.removedCardIds],
          vpBasisCardIds: [...(resolution.vpBasisCardIds ?? [])],
        },
        // The cadence is an event inside an existing phase: the phase is
        // deliberately left unchanged so the outer loop continues with the
        // other side's action.
      });
    }

    case 'shift-timeline': {
      if (state.phase === 'game-over') {
        return reject(state, 'The game is over.');
      }
      if (playerAtSlot(state.board, 0) !== null || adversaryAtSlot(state.board, 0) !== null) {
        return reject(
          state,
          'The timeline only shifts into an empty slot 0; resolve the slot-0 face-off first.',
        );
      }
      // Compact by the **leading** gap: the lowest occupied slot becomes the new
      // slot 0, so the surviving row never shows an empty front slot
      // (RISE-0MW0VSK2Z0082YMF). An empty board has no leading gap, so the
      // shift is a no-op (distance 0).
      const distance = timelineShiftDistance(state.board);
      if (distance === 0) {
        return accept(state);
      }
      // The purge rule (RISE-0MYABD5X4008O9P0): the leading `distance` slots are
      // empty of characters and about to be dropped by the compaction. A moment
      // bound to one of them is purged to its owner's discard **before** the
      // shift, so it is never silently dropped with the compacted slot.
      const leadingSlots = Array.from({ length: distance }, (_unused, index) => index);
      const purge = purgeEmptySlotMoments(state.board, leadingSlots);
      const purgedPlayerMoments = purge.purged
        .filter((purgeInfo) => purgeInfo.side === 'player')
        .map((purgeInfo) => purgeInfo.momentId);
      const purgedAdversaryMoments = purge.purged
        .filter((purgeInfo) => purgeInfo.side === 'adversary')
        .map((purgeInfo) => purgeInfo.momentId);
      const emptySlots = Array.from({ length: distance }, () => ({
        player: [],
        adversary: [],
      }));
      return accept({
        ...state,
        board: [...purge.board.slice(distance), ...emptySlots],
        playerDiscard: [...state.playerDiscard, ...purgedPlayerMoments],
        adversaryDiscard: [...state.adversaryDiscard, ...purgedAdversaryMoments],
      });
    }

    case 'move-timeline-card': {
      if (state.phase === 'game-over') {
        return reject(state, 'The game is over.');
      }
      // The move is an **action**, so it is legal only in the player's action
      // phases (the same `idle`/`place` window a placement uses
      // RISE-0MVSRU9I8005A4PU). A draw or discard turn has already spent the
      // action, and a resolution sequence runs inside the caller's cascade —
      // neither may be interrupted by a reposition. The turn-draw parked
      // window is the exception: the automatic turn-start draw parks the whole
      // action window in `draw`, so a move stays legal there
      // (RISE-0MXN027SG002QVJ9 rejection fix).
      if (
        state.phase !== 'idle' &&
        state.phase !== 'place' &&
        !isTurnDrawActionWindow(state)
      ) {
        return reject(
          state,
          `Cannot move a timeline stack while in phase "${state.phase}".`,
        );
      }
      // One legality seam: the same predicate the rules layer and the
      // interaction layer use (RISE-0MWJNMYZ4002CK5V). An illegal move fails
      // fast with the rejection reason and never mutates the state.
      const legality = evaluateMoveStackOnTimeline(
        state,
        event.sourceSlot,
        event.targetSlot,
      );
      if (!legality.legal) {
        return { state, result: legality };
      }
      const moved = moveStackOnTimeline(
        state,
        event.sourceSlot,
        event.targetSlot,
      );
      // The purge rule (RISE-0MYABD5X4008O9P0): the moving stack leaves its
      // source slot behind, so a source slot now empty of characters on both
      // sides loses its bound moment to its owner's discard in the same
      // transition. The moment is purged, never carried with the stack.
      const purge = purgeEmptySlotMoments(moved.state.board, [event.sourceSlot]);
      const purgedPlayerMoments = purge.purged
        .filter((purgeInfo) => purgeInfo.side === 'player')
        .map((purgeInfo) => purgeInfo.momentId);
      const purgedAdversaryMoments = purge.purged
        .filter((purgeInfo) => purgeInfo.side === 'adversary')
        .map((purgeInfo) => purgeInfo.momentId);
      // Committing the move **consumes the turn action**: the phase settles to
      // `place` exactly as a placement does, and no cascade/resolution is
      // triggered — repositioning is a pure board rewrite, so a face-off
      // cannot form from it (the target is completely empty by definition).
      return accept({
        ...moved.state,
        phase: 'place',
        board: purge.board,
        playerDiscard: [...moved.state.playerDiscard, ...purgedPlayerMoments],
        adversaryDiscard: [...moved.state.adversaryDiscard, ...purgedAdversaryMoments],
      });
    }

    case 'end-game': {
      if (state.phase === 'game-over') {
        return reject(state, 'The game is already over.');
      }
      // The end condition is evaluated by the live caller — immobility (a side
      // with no legal action) or a completed whole-timeline wall; the state
      // machine only records the terminal phase.
      return accept({ ...state, phase: 'game-over', gameOver: true });
    }

    case 'grant-final-chance': {
      // The final chance is a rules-state grant, set once when a wall completes
      // (RISE-0MX1TBYQ4005NWI3). It never fires on a finished match, and a
      // second grant before the first is settled is a programming error the
      // reducer refuses rather than overwriting the pending turn.
      if (state.phase === 'game-over' || state.gameOver) {
        return reject(state, 'The game is over.');
      }
      const wallSide = event.wallSide;
      if (wallSide !== 'player' && wallSide !== 'adversary') {
        return reject(state, `Final-chance wall side "${String(wallSide)}" is not one of the two sides.`);
      }
      if (state.finalChance !== null) {
        return reject(state, 'A final chance is already pending.');
      }
      return accept({
        ...state,
        finalChance: {
          wallSide,
          side: wallSide === 'player' ? 'adversary' : 'player',
          turn: state.turn,
        },
      });
    }

    case 'clear-final-chance': {
      if (state.finalChance === null) {
        return reject(state, 'No final chance is pending to clear.');
      }
      return accept({ ...state, finalChance: null });
    }

    default:
      return reject(state, 'Unknown event.');
  }
}

// ── Serialisation ───────────────────────────────────────────

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

/**
 * Whether a placement's optional `momentId` is well-formed when present.
 *
 * `momentId` is the v7 additive field (RISE-0MWJ74HWP002J54C): absent means
 * the figure carries no moment, and a present value must be a string in the
 * moment id namespace ({@link isMomentId}) — a moment id never collides with a
 * figure id. A malformed value (non-string, or a figure id) is **rejected** by
 * the structural guard rather than dropped, so a corrupted save never loads as
 * a moment-less board.
 */
function isOptionalMomentId(value: unknown): boolean {
  return value === undefined || (typeof value === 'string' && isMomentId(value));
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
    isOptionalMomentId(placement.momentId) &&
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
    isOptionalMomentId(placement.momentId) &&
    !('slotIndex' in placement)
  );
}

/** A stack of spirit placements — every member must be a valid placement. */
function isSpiritPlacementArray(value: unknown): value is readonly SpiritPlacement[] {
  return Array.isArray(value) && value.every(isSpiritPlacement);
}

/** A stack of adversary placements — every member must be a valid placement. */
function isAdversaryPlacementArray(value: unknown): value is readonly AdversaryPlacement[] {
  return Array.isArray(value) && value.every(isAdversaryPlacement);
}

/**
 * Structural guard for one payload board slot.
 *
 * Stacking (RISE-0MVSRU8Y3001CZGD) makes the wire form per-side **either** the
 * legacy object/null shape **or** the new array shape. All are accepted here
 * (and the loader normalises to arrays); malformed entries — an array holding
 * a non-placement, or an array mixed with an object — are rejected.
 */
function isBoardSlot(value: unknown): value is BoardSlot {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const slot = value as Record<string, unknown>;
  return (
    (slot.player === null ||
      isSpiritPlacement(slot.player) ||
      isSpiritPlacementArray(slot.player)) &&
    (slot.adversary === null ||
      isAdversaryPlacement(slot.adversary) ||
      isAdversaryPlacementArray(slot.adversary)) &&
    isOptionalMomentId(slot.playerMomentId) &&
    isOptionalMomentId(slot.adversaryMomentId)
  );
}

/**
 * Normalise one payload side into the canonical array form.
 *
 * `null` / `undefined` (an empty legacy side) becomes `[]`; a single legacy
 * placement becomes a one-card stack; an array passes through.
 */
function normaliseSide<T>(value: T | readonly T[] | null | undefined): readonly T[] {
  if (value === null || value === undefined) {
    return [];
  }
  return Array.isArray(value) ? (value as readonly T[]) : [value as T];
}

/**
 * Normalise one loaded placement's damage reduction
 * (RISE-0MVXY8I670004VOV).
 *
 * `strengthReduction` is an **additive optional** field, so a checkpoint
 * written without it loads unchanged and needs no default (an absent field and
 * `0` both mean "undamaged"). A malformed value — negative, fractional, `NaN`,
 * `Infinity`, `null` or a non-number — is **dropped** rather than failing the
 * whole save: the board the player sees is then simply undamaged, exactly the
 * tolerance the loader already applies to an absent field. A well-formed
 * positive whole number passes through untouched, so a damaged board
 * round-trips byte-identically (no {@link RISING_STATE_VERSION} bump).
 */
function normaliseStrengthReduction<T extends SpiritPlacement | AdversaryPlacement>(
  placement: T,
): T {
  const reduction = (placement as { readonly strengthReduction?: unknown }).strengthReduction;
  if (reduction === undefined) {
    return placement;
  }
  if (typeof reduction === 'number' && Number.isInteger(reduction) && reduction > 0) {
    return placement;
  }
  const { strengthReduction: _dropped, ...rest } = placement as T & {
    readonly strengthReduction?: number;
  };
  void _dropped;
  return rest as T;
}

/**
 * A face-off record in the **pre-tie** persisted shape: the retired
 * `playerWon` boolean stands in for the three-state `outcome`
 * (RISE-0MVRMIB7Z008P1HB). A checkpoint written before the tie rule carries
 * this shape and is normalised on load.
 */
export type LegacyFaceOffRecord = Omit<FaceOffRecord, 'outcome'> & {
  readonly playerWon: boolean;
};

/** A persisted face-off record in either the current or the pre-tie shape. */
export type PersistedFaceOffRecord = FaceOffRecord | LegacyFaceOffRecord;

/**
 * Structural guard for one persisted face-off record.
 *
 * The **current** shape carries an explicit three-state `outcome` and is only
 * accepted when `loserRemoved` agrees with it: a tie names no loser (both
 * stacks left), a decided battle names the side that lost. The **legacy**
 * shape (a checkpoint written before RISE-0MVRMIB7Z008P1HB) carries the
 * retired `playerWon` boolean and is accepted here so that
 * {@link deserializeRisingState} can normalise it — the same additive
 * extension the board's dual slot shape and the discard piles use, with no
 * `version` bump.
 */
export function isFaceOffRecord(value: unknown): value is PersistedFaceOffRecord {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  if (
    !(
      typeof record.slotIndex === 'number' &&
      typeof record.spiritId === 'string' &&
      typeof record.adversaryId === 'string' &&
      typeof record.spiritStrength === 'number' &&
      typeof record.playerTotal === 'number' &&
      typeof record.adversaryTotal === 'number' &&
      (record.loserRemoved === null ||
        record.loserRemoved === 'player' ||
        record.loserRemoved === 'adversary') &&
      typeof record.playerVp === 'number' &&
      typeof record.adversaryVp === 'number' &&
      (record.direction === 'player-play' || record.direction === 'adversary-play')
    )
  ) {
    return false;
  }
  // Current shape: an explicit three-state `outcome` whose `loserRemoved`
  // agrees with it — a tie names no loser (both stacks left), a decided battle
  // names the side that lost. A contradiction is rejected rather than
  // normalised, so a corrupted record never loads as a plausible-looking one.
  if ('outcome' in record) {
    if (!isFaceOffOutcome(record.outcome)) {
      return false;
    }
    const expectedLoserRemoved =
      record.outcome === 'tie' ? null : record.outcome === 'player' ? 'adversary' : 'player';
    return record.loserRemoved === expectedLoserRemoved;
  }
  // Legacy shape (a checkpoint written before RISE-0MVRMIB7Z008P1HB): the
  // retired `playerWon` boolean instead of an `outcome`. Accepted here and
  // normalised by `normaliseFaceOffRecord` on load — the same additive
  // normalisation the board's dual slot shape and the discard piles use, so no
  // schema bump is due.
  return typeof record.playerWon === 'boolean';
}

/** Whether a value is one of the three {@link FaceOffOutcome} values. */
function isFaceOffOutcome(value: unknown): value is FaceOffOutcome {
  return value === 'player' || value === 'adversary' || value === 'tie';
}

/**
 * Normalise a loaded face-off record to the current {@link FaceOffRecord} shape.
 *
 * A checkpoint written before RISE-0MVRMIB7Z008P1HB carries the retired
 * `playerWon` boolean instead of an `outcome`. The outcome is re-derived from
 * the stored `playerTotal`/`adversaryTotal` — the arithmetic the battle
 * actually resolved under — and `loserRemoved` is re-derived from it, so a
 * legacy record whose totals are equal (which the old rule scored as a player
 * win) loads as the `'tie'` the current rule reads it as. The retired field is
 * dropped and a current-shape record passes through untouched; nothing else on
 * the record is rewritten.
 */
function normaliseFaceOffRecord(record: PersistedFaceOffRecord): FaceOffRecord {
  const { playerWon: legacyPlayerWon, ...fields } = record as unknown as Omit<
    FaceOffRecord,
    'outcome'
  > & { readonly outcome?: FaceOffOutcome; readonly playerWon?: boolean };
  void legacyPlayerWon;
  // A current-shape record already names its outcome: pass it through.
  if (fields.outcome !== undefined) {
    return { ...fields, outcome: fields.outcome };
  }
  const outcome: FaceOffOutcome =
    fields.playerTotal === fields.adversaryTotal
      ? 'tie'
      : fields.playerTotal > fields.adversaryTotal
        ? 'player'
        : 'adversary';
  return {
    ...fields,
    outcome,
    loserRemoved: outcome === 'tie' ? null : outcome === 'player' ? 'adversary' : 'player',
  };
}

/**
 * A deserialised payload's shape: every {@link RisingState} field, except that
 * the two additive discard piles may be absent (a v4 save written before the
 * discard action, RISE-0MVLJDX0J0070QXV) and the persisted face-off record may
 * still carry the pre-tie shape (a checkpoint written before
 * RISE-0MVRMIB7Z008P1HB), which {@link deserializeRisingState} normalises.
 */
type RisingStatePayload = Omit<
  RisingState,
  'playerDiscard' | 'adversaryDiscard' | 'lastFaceOff' | 'finalChance'
> &
  Partial<Pick<RisingState, 'playerDiscard' | 'adversaryDiscard' | 'finalChance'>> & {
    readonly lastFaceOff: PersistedFaceOffRecord | null;
  };

/** Whether both sides are a valid {@link BoardSide}. */
function isBoardSide(value: unknown): value is BoardSide {
  return value === 'player' || value === 'adversary';
}

/**
 * Whether `value` is a well-formed {@link FinalChanceGrant} (schema v8).
 *
 * A malformed grant (an unknown side, a non-integer or negative turn) is
 * rejected by the structural guard rather than dropped, so a corrupted save
 * never loads as a match silently missing its pending final chance.
 */
function isFinalChanceGrant(value: unknown): value is FinalChanceGrant {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const grant = value as Record<string, unknown>;
  return (
    isBoardSide(grant.wallSide) &&
    isBoardSide(grant.side) &&
    typeof grant.turn === 'number' &&
    Number.isInteger(grant.turn) &&
    grant.turn >= 0
  );
}

/**
 * Structural guard for a {@link RisingStatePayload}.
 *
 * The two discard piles are additive v4 fields: they must be string arrays
 * when present, and may be absent in a payload written before the discard
 * action landed. {@link isRisingState} additionally requires them.
 *
 * The retired `clock` field (v5, RISE-0MVRZKAKN002SFWM) is rejected like the
 * other retired fields: a payload that claims the current schema but still
 * carries it must not load silently. A **v4** payload carrying `clock` is
 * migrated first — `risingStateSerializer.migrate` in
 * `src/TheRisingSaveLoad` drops the field — so it never reaches this guard.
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
    'activeTestimonyIndex' in state ||
    'clock' in state
  ) {
    return false;
  }
  return (
    state.version === RISING_STATE_VERSION &&
    isRisingPhase(state.phase) &&
    typeof state.seed === 'number' &&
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
    (state.finalChance === undefined ||
      state.finalChance === null ||
      isFinalChanceGrant(state.finalChance)) &&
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
 * conversation fields, the dropped difficulty preset (RISE-0MV9MDUKS005BRMH)
 * or the retired death-date `clock` (v5, RISE-0MVRZKAKN002SFWM) must not load
 * silently (AC2/AC4).
 *
 * Both discard piles are required here: an additive v4 payload written before
 * the discard action omits them and is normalised by
 * {@link deserializeRisingState} instead of satisfying this guard.
 */
export function isRisingState(value: unknown): value is RisingState {
  return (
    isRisingStatePayload(value) &&
    value.playerDiscard !== undefined &&
    value.adversaryDiscard !== undefined &&
    value.finalChance !== undefined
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
 * This is the **current-schema** parser: a v4 payload (which carries
 * `clock`) is migrated by `risingStateSerializer.migrate` in
 * `src/TheRisingSaveLoad` before it arrives here, so `clock` never reaches
 * this function from the save layer.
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
  // Normalise each side of each slot into the canonical array form: a legacy
  // v4 save written before stacking carries a single placement (or `null`) per
  // side and must load as a one-card stack (the additive-extension precedent
  // already used for the discard piles — no version bump). Each placement's
  // optional damage reduction is normalised too, so a v5 checkpoint written
  // before the field existed loads as a reduction-free board and a malformed
  // value never fails the load (RISE-0MVXY8I670004VOV).
  const board = parsed.board.map((slot) => ({
    ...slot,
    player: normaliseSide(
      slot.player as SpiritPlacement | null | readonly SpiritPlacement[],
    ).map(normaliseStrengthReduction),
    adversary: normaliseSide(
      slot.adversary as AdversaryPlacement | null | readonly AdversaryPlacement[],
    ).map(normaliseStrengthReduction),
  }));
  // A v9 save written before the purge slice landed may hold an orphaned
  // moment on a slot that no longer has any characters (either side). Resolve
  // each orphan to its owner's face-up discard pile through the shared purge
  // helper — the same "no characters on either side ⇒ clear the bound moment"
  // rule every emptying transition delegates to (RISE-0MYABD5X4008O9P0), so the
  // loaded board never reintroduces a `playerMomentId` / `adversaryMomentId` on
  // a slot emptied of people. Additive and non-destructive to every other v9
  // field, with no schema bump (RISE-0MYABD6SI005CLLV).
  const purge = purgeEmptySlotMoments(
    board,
    board.map((_, index) => index),
  );
  const playerDiscard = [...(parsed.playerDiscard ?? [])];
  const adversaryDiscard = [...(parsed.adversaryDiscard ?? [])];
  for (const purged of purge.purged) {
    (purged.side === 'player' ? playerDiscard : adversaryDiscard).push(purged.momentId);
  }
  // A checkpoint written before the tie rule carries `playerWon` instead of
  // `outcome`; normalise it to the current record shape (again additive — no
  // version bump) so the persisted record always expresses the three-state
  // outcome.
  const lastFaceOff =
    parsed.lastFaceOff === null ? null : normaliseFaceOffRecord(parsed.lastFaceOff);
  return {
    ...parsed,
    playerDiscard,
    adversaryDiscard,
    finalChance: parsed.finalChance ?? null,
    board: purge.board,
    lastFaceOff,
  };
}
