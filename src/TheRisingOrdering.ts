/**
 * The Rising — placement legality: the contested, own-stack and empty-slot split
 * (RISE-0MVLFNI8I004PK1B; shared-timeline scope RISE-0MVNZXRMZ001EZTC;
 * split RISE-0MVPAAGM3008OJAB).
 *
 * The single source of truth for whether a card may be placed into a slot. The
 * slot's occupancy picks the rule and **exactly one** of them applies
 * ({@link evaluatePlacementGate} is the one place that branch lives):
 *
 * - **Contested slot** — the other side already holds a card there, so the
 *   placement is a **face-off** (the operator's rule: "Cards can be placed to
 *   face-off if there are overlapping adult years"). It is gated by the
 *   coexistence rule **alone** ({@link mayContestFigures}): the two figures may
 *   contest the slot whenever their adult windows overlap, **regardless** of the
 *   death years of cards in other slots. A multi-card play into a contested slot
 *   is one decisive action: its cards need to coexist with every member of the
 *   opposing stack and the placing side's own stack members, but not with each
 *   other (RISE-0MVXY2465002GQP8, RISE-0MY67343I006PUSX).
 * - **Own stack** — the placing side already holds a card there, so the
 *   placement **extends** that stack. It is gated by the coexistence rule
 *   **alone**, exactly like a face-off: the candidate must share an adult year
 *   with every existing member of the placing side's own stack, but the death
 *   years of cards in neighbouring slots never veto the addition
 *   (RISE-0MW6M3LBD001PDSW). A stack target is therefore **not** an ordered
 *   placement — the timeline order rule below does not apply to it.
 * - **Empty slot** — free on both sides, so the placement **opens** it. The
 *   chronological rule binds: the candidate must keep the **combined** shared
 *   five-slot timeline — player **and** adversary cards — in **non-decreasing
 *   order left → right** ({@link findOrderingViolations}). The candidate must be
 *   ≥ every card in the slots to its left and ≤ every card in the slots to its
 *   right. Gaps and equal death years are legal; an invalid slot index is
 *   illegal.
 *
 * Occupancy is **raw**: a slot holding a card whose figure does not resolve from
 * the roster still counts as occupied, so the ordering rule is skipped for it
 * exactly as it is for a resolvable own-stack member. Only a slot empty on
 * **both** sides is an ordered opening.
 *
 * **Accepted trade-off (operator, RISE-0MVPAAGM3008OJAB; extended to own-stack
 * additions RISE-0MW6M3LBD001PDSW).** A legal contest — and now a legal own-stack
 * addition — may leave the combined timeline non-monotonic: Anna Parnell
 * (d. 1911) in slot 0, Michael Davitt (d. 1906) contesting slot 1 and Edward
 * Carson (d. 1916) in slot 2 reads 1911 → 1906 → 1916; likewise a stack whose
 * new member dies later than a card in a slot to its right. The "no mid-game
 * board can become anachronistic" invariant of RISE-0MVNZXRMZ001EZTC therefore
 * holds for **empty-slot openings** only. This is deliberate: do not "fix" it
 * back into a combined-always rule, or legal contemporary face-offs and legal
 * stack additions become unplayable again.
 *
 * The predicates are pure and renderer-free, and none takes a `side` argument:
 * the board it is handed **is** the timeline, so every caller must decide which
 * projection it feeds. Contention is decided by the caller-shared gate helper,
 * which knows which side is placing — a `side` parameter on the ordering
 * predicate would let a one-sided projection slip through again
 * (RISE-0MVO0UADU000R9HX). The rules layer ({@link ./TheRisingRules})
 * re-exports everything for its public API; the state machine
 * ({@link ./TheRisingState}) enforces the same gate in the `adversary-play`
 * transition; the adversary policy ({@link ./TheRisingAdversary}), the
 * progressive end-condition and the headless harness route through it — so UI
 * highlights, drag-drop validation, the AI and the tests share exactly one
 * implementation.
 *
 * @module TheRisingOrdering
 */

import { illegalAction, legalAction, type LegalityResult } from '@rule-engine';
import {
  BOARD_SLOT_COUNT,
  isValidSlotIndex,
} from './TheRisingState';
import {
  adultWindowFromYears,
  adultWindowsOverlap,
  deathYear,
  type Adversary,
  type Spirit,
} from './TheRisingContent';

/** Which side of the shared board a card sits on. */
export type BoardSide = 'player' | 'adversary';

/**
 * A card committed to a slot of the confirmed shared board.
 *
 * `deathYear` is the card's death date (`dateRange.to`), the key the
 * chronological ordering rule operates on.
 * `stackIndex` is the card's position within its stack — `0` is the bottom
 * (first stacked) member, the highest index the top (most recent) — so a
 * multi-member stack round-trips through the rules layer without losing
 * order (RISE-0MVSRU8Y3001CZGD). A one-card stack's member always carries
 * `stackIndex: 0`.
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
  /** The card's position within its stack: `0` = bottom, ascending to the top. */
  readonly stackIndex: number;
  /**
   * The figure's birth year (`dateRange.from`) — the lower bound of the adult
   * window the coexistence rule reads alongside {@link deathYear}.
   *
   * Optional only for hand-built legacy/fixture cards that predate birth-year
   * semantics: a card without a birth year cannot be proven impossible, so the
   * defensive void guard in the rules layer treats its pair as contestable.
   * {@link figureToBoardCard} always populates it.
   */
  readonly birthYear?: number;
  /**
   * The slot-bound moment card id whose aura reaches this card, if any (see
   * `docs/key-moments-design.md`). Resolved through
   * {@link ./TheRisingContent.findMomentById}; the signed value it contributes
   * is carried by {@link momentStrength}.
   */
  readonly momentId?: string;
  /**
   * The signed base-strength adjustment the slot's moment(s) contribute to this
   * card (the allied `+value` or key-figure doubling, or the two-person named
   * enemy's `−value`). Absent when no slot moment reaches the card. Kept
   * separate from {@link strength} so the support bonus — which never reads a
   * moment — can read the moment-exclusive strength alone.
   */
  readonly momentStrength?: number;
}

/**
 * The confirmed shared board: a flat set of {@link BoardCard}s, one per card of
 * every per-side **stack** (a side's stack at a slot is the set of cards
 * sharing its `slotIndex`, ordered by `stackIndex`).
 */
export interface LoopBoard {
  readonly cards: readonly BoardCard[];
}

/**
 * Produce a {@link BoardCard} for a roster figure (spirit or adversary) at a
 * board slot.
 *
 * The card's death year is the figure's `dateRange.to` via
 * {@link deathYear} — the value the chronological ordering rule operates on
 * (RISE-0MV75X0CS0059QL1; F3 AC1) — and
 * its birth year is the figure's `dateRange.from`, the lower bound of the
 * adult window the coexistence rule reads (RISE-0MVLFQGU7002K8KY).
 *
 * @param figure    The spirit or adversary to commit to the board.
 * @param side      Which side of the board the card sits on.
 * @param slotIndex The board slot the card occupies.
 * @param stackIndex The card's position within its stack — `0` (bottom) for a
 *   single card; the member index for a stack member (RISE-0MVSRU8Y3001CZGD).
 */
export function figureToBoardCard(
  figure: Spirit | Adversary,
  side: BoardSide,
  slotIndex: number,
  stackIndex = 0,
): BoardCard {
  return {
    cardId: figure.id,
    side,
    slotIndex,
    stackIndex,
    strength: figure.strength,
    deathYear: deathYear(figure),
    birthYear: figure.dateRange.from,
  };
}

/**
 * Whether two board cards could have contested the same slot.
 *
 * Two figures coexist iff their **adult windows** — `[birth + 20, death]`,
 * the shared {@link adultWindowFromYears} convention — intersect, a shared
 * boundary year counting as an overlap
 * (RISE-0MVLFQGU7002K8KY). The overlap itself is decided by the one shared
 * helper {@link adultWindowsOverlap} (RISE-0MVSRU9I8005A4PU), so the stacking
 * gate, this predicate and the figure-level {@link mayContestFigures} cannot
 * drift apart.
 *
 * Defensive by design: a card without a `birthYear` (a hand-built legacy card
 * that predates birth-year semantics) cannot be proven impossible, so the pair
 * is treated as contestable. Pure, deterministic and renderer-free.
 */
export function boardCardsCoexist(a: BoardCard, b: BoardCard): boolean {
  if (a.birthYear === undefined || b.birthYear === undefined) {
    return true;
  }
  return adultWindowsOverlap(
    adultWindowFromYears(a.birthYear, a.deathYear),
    adultWindowFromYears(b.birthYear, b.deathYear),
  );
}

/** A figure carrying the date range the coexistence rule reads. */
type DatedFigure = Pick<Spirit | Adversary, 'dateRange'>;

/**
 * Whether two dated figures could have been alive at the same time.
 *
 * The figure-level adapter onto the one shared overlap helper
 * ({@link adultWindowsOverlap}): it turns each figure's `dateRange` into the
 * `[birth + 20, death]` window and asks the helper. Reached by
 * both the contested-slot rule ({@link mayContestFigures}) and the stacking
 * eligibility rule ({@link findPlayCoexistenceConflict}, which asks
 * {@link mayContestFigures} per pair), so "same-side stack mates" and
 * "opposing contestants" share one definition of "contemporary"
 * (RISE-0MVSRU9I8005A4PU).
 */
function figuresCoexist(a: DatedFigure, b: DatedFigure): boolean {
  return adultWindowsOverlap(
    adultWindowFromYears(a.dateRange.from, a.dateRange.to),
    adultWindowFromYears(b.dateRange.from, b.dateRange.to),
  );
}

/**
 * Whether two figures may contest a slot.
 *
 * The placement gates ({@link ./TheRisingRules.canPlaceFromHand} for the
 * player and the `adversary-play` transition for the adversary) resolve each
 * side's figure first and hand the **figures** here, so the rule reads each
 * figure's own date range rather than an id index. An id lookup would be
 * ambiguous if a spirit and an adversary ever shared an id: the decks are one
 * id namespace and `validateAdversaries` rejects such a collision as content
 * (`id-collides-with-spirit`), while this figure-based signature keeps the
 * gate correct for any supplied figures, colliding ids included
 * (RISE-0MVMX6BP8003JFMG).
 *
 * Unknown figures (a legacy or synthetic fixture id) are treated as
 * **contestable**: the gate cannot invent a lifespan, so it must keep such
 * fixtures playable. The overlap itself is decided by the one shared helper
 * {@link adultWindowsOverlap}, so a contested face-off and a same-side stack
 * read the same "contemporary" definition (RISE-0MVSRU9I8005A4PU). Pure,
 * deterministic and renderer-free.
 */
export function mayContestFigures(
  figure: DatedFigure | null | undefined,
  opponent: DatedFigure | null | undefined,
): boolean {
  if (!figure || !opponent) {
    return true;
  }
  return figuresCoexist(figure, opponent);
}

/**
 * The reader-facing rejection message for an impossible contest.
 *
 * Shared by the rules layer ({@link ./TheRisingRules.canPlaceFromHand}) and the
 * pure state machine's `adversary-play` transition so both sides refuse a
 * non-coexisting placement with identical, actionable copy naming the figure
 * that could never have met the candidate.
 */
export function describeCoexistenceRejection(
  card: string,
  opponent: string,
  slotIndex: number,
): string {
  return (
    `Cannot play ${card} into slot ${slotIndex}: ${card} and ${opponent} `
    + 'could not have been alive at the same time, so the slot cannot be contested.'
  );
}

/**
 * Which figures in a play could not have been alive at the same time, and why
 * (RISE-0MVSRU9I8005A4PU).
 *
 * `card` is always a card **in the play** — the offending card the rejection
 * copy names — and `other` is the figure it cannot join: a member of the
 * side's existing stack (`stack`), another card of the same play (`play`), or
 * a member of the opposing stack in a contested slot (`contest`). The `play`
 * scope only
 * arises for an **uncontested** play: a contested slot skips the play-internal
 * pair rule (RISE-0MVXY2465002GQP8).
 */
export interface PlayCoexistenceConflict {
  /** The card in the play whose adult window does not overlap. */
  readonly card: GateFigure;
  /** The existing member, playmate or opposing member it cannot join. */
  readonly other: GateFigure;
  /** Where the constraining figure sits: the target stack, the play, or the contest. */
  readonly scope: 'stack' | 'play' | 'contest';
}

/**
 * The first pair in a play that could not have been alive at the same time, or
 * `null` when every pair coexists.
 *
 * A play is **atomic** (RISE-0MVSRU9I8005A4PU): every card must share an adult
 * year with every card already in the target stack, with every **other** card
 * of the same play, and — when the slot is contested — with **every** member of
 * the opposing stack (RISE-0MY67343I006PUSX). Because the adult windows are
 * contiguous, satisfying every pair is the same as finding one year in which
 * **all** of them were adults, which is
 * what a stack means. The overlap itself is decided by the one shared helper
 * {@link adultWindowsOverlap} (via {@link mayContestFigures}), so the rules
 * layer carries no inline window comparison of its own.
 *
 * **Contested-slot exception** (RISE-0MVXY2465002GQP8; documented in
 * RISE-0MVXY28NQ007JTYV for parent RISE-0MVWXDQ16003427T under the producer's
 * "Option A" decision). A contested slot is a **face-off**, and combining force
 * there is one decisive action: with {@link contested} set, each card of the
 * play is judged only against the **opposing stack** and the placing side's
 * existing stack members — the **play-internal** pair rule is skipped, so two
 * figures that never shared an adult year can still be laid together to face an
 * opponent each of them could meet. The exception is symmetric (either side
 * placing) and scoped to contested slots: an **uncontested** play (empty slot,
 * or only the placing side's own stack) keeps the play-internal pair rule
 * unchanged. `contested` is raw occupancy — never inferred from
 * `opposingMembers`, which omits any occupant whose id is outside the shipped
 * rosters even though such a slot is still a face-off.
 *
 * The scan is deterministic and reports the **first** conflict, so a rejection
 * always names the same offending card and blocking figure: the placing side's
 * existing stack members bottom → top, then — for an uncontested play only —
 * the play's other cards in play order, and finally the opposing stack members
 * bottom → top, with the play's cards scanned in play order. A **buried**
 * member of the opposing stack therefore blocks a contest exactly as its top
 * card does (RISE-0MY67343I006PUSX).
 *
 * @param input.play            The play's figures, in play order.
 * @param input.members         The side's stack already in the target slot, bottom → top.
 * @param input.opposingMembers The opposing stack in a contested slot, bottom →
 *   top. Only the members that resolve to a figure are listed; an unresolvable
 *   id is omitted and stays contestable (the defensive convention).
 * @param input.contested       Whether the target slot is contested (raw occupancy).
 *   When `true`, the play-internal pair rule is skipped
 *   (RISE-0MVXY2465002GQP8).
 */
export function findPlayCoexistenceConflict(input: {
  readonly play: readonly GateFigure[];
  readonly members?: readonly GateFigure[];
  readonly opposingMembers?: readonly GateFigure[];
  readonly contested?: boolean;
}): PlayCoexistenceConflict | null {
  const members = input.members ?? [];
  const opposingMembers = input.opposingMembers ?? [];
  const contested = input.contested ?? false;
  for (const card of input.play) {
    for (const member of members) {
      if (!mayContestFigures(card, member)) {
        return { card, other: member, scope: 'stack' };
      }
    }
  }
  // A contested slot is a face-off: the play doesn't have to form one
  // contemporary stack with itself, only with the opponent and the placing
  // side's existing members (RISE-0MVXY2465002GQP8).
  if (!contested) {
    for (let index = 0; index < input.play.length; index += 1) {
      for (let other = index + 1; other < input.play.length; other += 1) {
        if (!mayContestFigures(input.play[index], input.play[other])) {
          return { card: input.play[index], other: input.play[other], scope: 'play' };
        }
      }
    }
  }
  // Every member of the opposing stack is consulted, not just the top card
  // (RISE-0MY67343I006PUSX): a card that cannot coexist with a buried member
  // could never form a face-off the resolver would accept.
  for (const card of input.play) {
    for (const opposingMember of opposingMembers) {
      if (!mayContestFigures(card, opposingMember)) {
        return { card, other: opposingMember, scope: 'contest' };
      }
    }
  }
  return null;
}

/**
 * The reader-facing rejection message for a play that cannot form one stack.
 *
 * The contested case keeps the shipped copy verbatim
 * ({@link describeCoexistenceRejection}) — a one-card contest reads exactly as
 * it always has. A same-side clash (with an existing stack member or with
 * another card of the play) says instead that the figures cannot share a
 * stack, and always names the offending card and the figure it cannot join.
 * The `play` scope is therefore only reachable for an **uncontested** play:
 * the contested-slot exception skips the play-internal pairs
 * (RISE-0MVXY28NQ007JTYV, parent RISE-0MVWXDQ16003427T), so a face-off never
 * rejects a card because of another card of its own play.
 */
export function describePlayCoexistenceRejection(
  conflict: PlayCoexistenceConflict,
  slotIndex: number,
): string {
  if (conflict.scope === 'contest') {
    return describeCoexistenceRejection(conflict.card.name, conflict.other.name, slotIndex);
  }
  return (
    `Cannot play ${conflict.card.name} into slot ${slotIndex}: ${conflict.card.name} and `
    + `${conflict.other.name} could not have been alive at the same time, so they `
    + 'cannot share a stack.'
  );
}

/** The play's latest-dying card — the one carrying the stack's timeline year. */
function latestDyingCard(play: readonly GateFigure[]): GateFigure {
  return play.reduce((latest, card) => (deathYear(card) > deathYear(latest) ? card : latest));
}

/**
 * The members of a side's stack at a slot, bottom to top, or `[]` when the
 * side is empty (RISE-0MVSRU8Y3001CZGD).
 */
export function boardCardsAt(
  board: LoopBoard,
  side: BoardSide,
  slotIndex: number,
): readonly BoardCard[] {
  return board.cards
    .filter((card) => card.side === side && card.slotIndex === slotIndex)
    .sort((left, right) => left.stackIndex - right.stackIndex);
}

/**
 * The stack at `(side, slotIndex)` as a **single card** — its representative
 * member — or `undefined` when the side's stack is empty.
 *
 * The representative is the member with the **latest death year** (`max`
 * deathYear, deterministic on ties: the lowest stack index). It carries the
 * death year the ordering rule reads — those
 * consumers must never read an arbitrary member's `deathYear` (parent AC2,
 * RISE-0MVSRU8Y3001CZGD). A one-card stack's representative is that card.
 */
export function boardCardAt(
  board: LoopBoard,
  side: BoardSide,
  slotIndex: number,
): BoardCard | undefined {
  return boardCardsAt(board, side, slotIndex).reduce<BoardCard | undefined>(
    (representative, member) =>
      representative === undefined || member.deathYear > representative.deathYear
        ? member
        : representative,
    undefined,
  );
}

/** Whether a side has placed a card at `slotIndex` (a stack counts as one). */
export function boardSideAt(
  board: LoopBoard,
  side: BoardSide,
  slotIndex: number,
): boolean {
  return boardCardAt(board, side, slotIndex) !== undefined;
}

/**
 * A card that blocks a candidate placement.
 *
 * `side` tells which side of the candidate slot the constraining card sits
 * on: a **left** card that died **later** than the candidate, or a **right**
 * card that died **earlier** than the candidate, would break the shared
 * timeline's non-decreasing left → right order. The card may belong to either
 * side of the board.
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
 * Every card — either side — that the candidate placement would put out of
 * order.
 *
 * The resulting occupied timeline (existing cards plus the candidate at
 * `slotIndex`) must be **non-decreasing** left → right across the whole
 * board; gaps and equal death years are legal, and a card in the candidate's
 * own slot is ignored. A **stack** binds by its representative death year
 * (`max(member.deathYear)`, the stack's timeline year — parent AC2,
 * RISE-0MVSRU8Y3001CZGD), so each `(side, slotIndex)` contributes at most one
 * comparison. Every violating stack is reported, in slot order, so the
 * caller can name the constraining neighbour(s) and year(s). An invalid slot
 * index reports no violations ({@link canPlaceInOrder} then rejects it).
 *
 * This is the **empty-slot opening** rule (RISE-0MVPAAGM3008OJAB, scope
 * RISE-0MW6M3LBD001PDSW): callers reach it through {@link evaluatePlacementGate},
 * which only consults it when the candidate slot is empty on **both** sides — a
 * contested slot and a slot the placing side already occupies are gated by
 * coexistence alone, so their neighbours' dates never constrain them.
 */
export function findOrderingViolations(
  board: LoopBoard,
  slotIndex: number,
  candidateDeathYear: number,
): readonly OrderingViolation[] {
  if (!isValidSlotIndex(slotIndex)) {
    return [];
  }
  const violations: OrderingViolation[] = [];
  for (const side of ['player', 'adversary'] as const) {
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      if (slot === slotIndex) {
        continue;
      }
      const representative = boardCardAt(board, side, slot);
      if (!representative) {
        continue;
      }
      if (slot < slotIndex && representative.deathYear > candidateDeathYear) {
        violations.push({
          slotIndex: slot,
          deathYear: representative.deathYear,
          side: 'left',
        });
      } else if (slot > slotIndex && representative.deathYear < candidateDeathYear) {
        violations.push({
          slotIndex: slot,
          deathYear: representative.deathYear,
          side: 'right',
        });
      }
    }
  }
  return violations.sort((a, b) => a.slotIndex - b.slotIndex);
}

/**
 * Whether placing a card with `candidateDeathYear` at an **empty-on-both-sides**
 * `slotIndex` keeps the **shared timeline** — player and adversary cards
 * together — in **non-decreasing** death-year order left → right.
 *
 * Pure, deterministic and renderer-free. Gaps (empty slots), equal death
 * years, an empty board and a single placed card are all legal; an invalid
 * slot index is illegal; a card in the candidate's own slot never constrains
 * the placement.
 *
 * This predicate answers the empty-slot opening only: a **contested** slot is a
 * face-off gated by coexistence alone, and a slot the placing side already
 * holds is a stack target gated by coexistence alone too
 * (RISE-0MVPAAGM3008OJAB, RISE-0MW6M3LBD001PDSW). Use
 * {@link evaluatePlacementGate} to decide a placement — it applies this rule
 * exactly when the slot is empty on both sides.
 *
 * The function takes no side: the board handed in **is** the timeline the
 * player reads, so a caller passing a one-sided projection gets a one-sided
 * rule by construction rather than by a flag it might forget.
 *
 * @param board               The combined board to check against.
 * @param slotIndex           The candidate slot.
 * @param candidateDeathYear  The death year of the candidate card.
 */
export function canPlaceInOrder(
  board: LoopBoard,
  slotIndex: number,
  candidateDeathYear: number,
): boolean {
  if (!isValidSlotIndex(slotIndex)) {
    return false;
  }
  return findOrderingViolations(board, slotIndex, candidateDeathYear).length === 0;
}

/**
 * The reader-facing rejection message for an out-of-order placement.
 *
 * Shared by the rules layer ({@link ./TheRisingRules.canPlaceFromHand}) and
 * the pure state machine's `adversary-play` transition so both sides refuse an
 * out-of-order play with identical, actionable copy that names the
 * constraining neighbour slot(s) and death year(s) — whichever side of the
 * board the constraining card belongs to.
 *
 * @param violations The blocking cards from {@link findOrderingViolations}.
 * @param card       The candidate card's display name.
 * @param deathYear  The candidate card's death year.
 * @param slotIndex  The candidate slot.
 */
export function describeOrderingViolations(
  violations: readonly OrderingViolation[],
  card: string,
  deathYear: number,
  slotIndex: number,
): string {
  const parts = violations.map((violation) =>
    violation.side === 'left'
      ? `the card in slot ${violation.slotIndex} died ${violation.deathYear}, `
        + `later than ${card}'s ${deathYear}`
      : `the card in slot ${violation.slotIndex} died ${violation.deathYear}, `
        + `earlier than ${card}'s ${deathYear}`,
  );
  return (
    `Cannot place ${card} in slot ${slotIndex}: the timeline must stay in `
    + `order left to right — ${parts.join('; ')}.`
  );
}

// ── The single placement gate (RISE-0MVPAAGM3008OJAB) ──

/** A figure the placement gate can judge: a name for its copy and the dates the rules read. */
export type GateFigure = Pick<Spirit | Adversary, 'name' | 'dateRange'> & {
  /**
   * Marks a moment candidate (see `momentGateFigure`). A moment may open an
   * empty slot or join its owner's slot, but may never be placed into a slot
   * held by the enemy — a moment cannot contest.
   */
  readonly isMoment?: boolean;
};

/**
 * The inputs of {@link evaluatePlacementGate}.
 */
export interface PlacementGateInput {
  /** The combined board — player **and** adversary cards — the ordering rule reads. */
  readonly board: LoopBoard;
  /** The candidate slot. */
  readonly slotIndex: number;
  /** The card being placed. */
  readonly candidate: GateFigure;
  /**
   * Whether the **other side** already holds a card in the slot (raw
   * occupancy: `board[slotIndex]?.adversary` for a player placement,
   * `board[slotIndex]?.player` for an adversary placement). Occupancy — not
   * the resolvability of the occupant — is what makes the slot a face-off.
   * A contested slot also relaxes the play-internal coexistence rule: the
   * cards of one play need only coexist with every member of the opposing
   * stack and the placing side's own stack members (RISE-0MVXY2465002GQP8).
   */
  readonly contested: boolean;
  /**
   * Whether the **placing side** already holds a card in the slot (raw
   * occupancy: `stackDepth(board, slotIndex, 'player') > 0` for a player
   * placement, `stackDepth(board, slotIndex, 'adversary') > 0` for an
   * adversary placement). Occupancy — not the resolvability of the occupant —
   * is what makes the slot a **stack target**: a stack addition is gated by
   * coexistence alone, and the death years of neighbouring slots never
   * constrain it (RISE-0MW6M3LBD001PDSW). Only a slot free on **both** sides is
   * an ordered opening.
   *
   * Never infer this from {@link PlacementGateInput.ownMembers}.length: that
   * array holds only the members whose figures resolve from the roster, so an
   * unresolvable own card would otherwise look like an empty slot and the
   * ordering rule would wrongly bind.
   */
  readonly ownOccupied: boolean;
  /**
   * The other side's **stack** in the slot, bottom → top, limited to the
   * members whose figures resolve from the roster/deck (the mirror of
   * {@link PlacementGateInput.ownMembers}). A contested play must coexist with
   * **every** member — a card that coexists only with the top of a stacked
   * opposing slot could never form a face-off the resolver accepts
   * (RISE-0MY67343I006PUSX). An unresolvable opposing id is omitted rather
   * than guessed: it cannot be proven impossible, so it stays contestable (the
   * defensive convention {@link mayContestFigures} applies).
   */
  readonly opposingMembers?: readonly GateFigure[];
  /**
   * The **other cards of the same play** (the candidate excluded), in play
   * order. A multi-card play is validated as one atomic action
   * (RISE-0MVSRU9I8005A4PU): every card must coexist with every other card of
   * the play, with every existing stack member and with every member of the
   * opposing stack. In
   * a **contested** slot the play-internal requirement is relaxed — see
   * {@link PlacementGateInput.contested} (RISE-0MVXY2465002GQP8). Omitted for
   * a one-card play, which is the ordinary placement.
   */
  readonly playmates?: readonly GateFigure[];
  /**
   * The placing side's **own stack already in the target slot**, bottom → top.
   * Stacking (RISE-0MVSRU9I8005A4PU) lets a play extend an existing own stack,
   * so the candidate and its playmates must coexist with every member here.
   * Omitted (empty) when the side's stack is empty.
   */
  readonly ownMembers?: readonly GateFigure[];
}

/**
 * The **single** placement gate. The slot's occupancy picks the rule and it is
 * the only place that branch lives:
 *
 * - a **contested** slot (the other side already holds a card there) is a
 *   **face-off** gated by the coexistence rule alone — legal whenever the two
 *   adult windows overlap, whatever the death years of cards in other slots;
 * - a slot the **placing side already occupies** is a **stack target** gated by
 *   the coexistence rule alone — legal whenever the candidate shares an adult
 *   year with every existing member, whatever the death years of cards in other
 *   slots (RISE-0MW6M3LBD001PDSW);
 * - an **empty** slot (free on both sides) keeps the combined non-decreasing
 *   death-year order ({@link findOrderingViolations}).
 *
 * This is the one place the occupancy branch lives. Every
 * consumer routes through it — {@link ./TheRisingRules.canPlaceFromHand}, the
 * `adversary-play` transition, the adversary policy's candidate filter and
 * discard gate, the progressive end-condition's placement probe, the headless
 * match harness and the UI valid-drop highlights — so a contemporary face-off or
 * a legal own-stack addition held in a non-monotonic neighbourhood can never be
 * withheld by a neighbour's date, and an opening placement can never break the
 * timeline (RISE-0MVPAAGM3008OJAB, RISE-0MW6M3LBD001PDSW).
 *
 * Precedence (unchanged, RISE-0MVLFQGU7002K8KY): when a contested slot's pair
 * cannot coexist, only the coexistence reason is reported — the ordering rule
 * is never consulted for a face-off. Likewise an own-stack addition reports a
 * coexistence conflict (against a stack member) and never an ordering one.
 *
 * Pure, deterministic and renderer-free: the same inputs always yield the same
 * {@link LegalityResult}, with the copy built by
 * {@link describePlayCoexistenceRejection} / {@link describeOrderingViolations}
 * so the player gate, the state machine and the toast surface cannot diverge.
 *
 * **One play, one action** (RISE-0MVSRU9I8005A4PU). The gate validates a
 * **play** — the candidate plus its {@link PlacementGateInput.playmates} — as
 * one atomic action against the target slot's own stack
 * ({@link PlacementGateInput.ownMembers}):
 *
 * - **Eligibility** — every card of the play must share an adult year with
 *   every existing stack member, every other card of the play, and every
 *   member of the opposing stack when the slot is contested
 *   ({@link findPlayCoexistenceConflict}, one shared overlap helper). The
 *   first conflict rejects the whole play, naming the offending card. In a
 *   **contested** slot the play's cards need only coexist with the opposing
 *   stack and the own stack members — they need not coexist with each other
 *   (RISE-0MVXY2465002GQP8; documentation RISE-0MVXY28NQ007JTYV, parent
 *   RISE-0MVWXDQ16003427T); an **uncontested** play keeps the play-internal
 *   rule. An **own-stack** addition is a coexistence-only play too: every card
 *   must share an adult year with every existing member and every playmate, but
 *   a neighbour's death year never vetoes it (RISE-0MW6M3LBD001PDSW).
 * - **Ordering** — checked **once**, on the final stack shape, and **only when
 *   the target slot is empty on both sides**: the candidate's death year must
 *   keep the combined timeline non-decreasing left → right
 *   ({@link findOrderingViolations}). A contested slot or a stack target skips
 *   this check entirely: coexistence alone gates the play. An invalid slot
 *   index is always illegal.
 */
export function evaluatePlacementGate(input: PlacementGateInput): LegalityResult {
  const {
    board,
    slotIndex,
    candidate,
    contested,
    ownOccupied,
    opposingMembers = [],
    playmates = [],
    ownMembers = [],
  } = input;
  if (!isValidSlotIndex(slotIndex)) {
    return illegalAction(`Slot ${slotIndex} is not a valid board slot.`);
  }
  // A moment cannot contest: an enemy-held slot (the enemy occupies it and the
  // moment's owner does not) is refused before the coexistence/ordering rules.
  // A contested slot the owner already holds is still the owner's slot.
  if (candidate.isMoment === true && contested && !ownOccupied) {
    return illegalAction(
      `Cannot play ${candidate.name} into slot ${slotIndex}: a moment cannot contest an enemy-held slot.`,
    );
  }
  const play: readonly GateFigure[] = [candidate, ...playmates];
  // Eligibility, as one atomic check over the final stack shape. The opposing
  // stack is only consulted for a contested slot — an unresolvable occupant is
  // omitted by the caller and stays contestable, exactly as
  // `mayContestFigures` treats an unknown figure.
  const conflict = findPlayCoexistenceConflict({
    play,
    members: ownMembers,
    opposingMembers: contested ? opposingMembers : [],
    // Raw occupancy, passed explicitly (RISE-0MVXY2465002GQP8): a contested
    // slot skips the play-internal pair rule even when every occupant has no
    // resolvable figure (`opposingMembers` is empty), where inferring from
    // `opposingMembers` would keep the pair refused though each card alone is
    // legal.
    contested,
  });
  if (conflict) {
    return illegalAction(describePlayCoexistenceRejection(conflict, slotIndex));
  }
  if (contested || ownOccupied) {
    // A face-off is gated by coexistence alone (RISE-0MVPAAGM3008OJAB), and so
    // is a stack addition into a slot the placing side already holds
    // (RISE-0MW6M3LBD001PDSW): the neighbours' death years never constrain
    // either play. The ordering rule below is therefore the **empty-slot
    // opening** rule only.
    return legalAction();
  }
  // Empty-slot opening: the combined death-year order binds. With the slot
  // empty on both sides there are no existing members to raise the timeline
  // year, so the play's latest-dying card is the year the result would carry.
  const offending = latestDyingCard(play);
  const playYear = deathYear(offending);
  const violations = findOrderingViolations(board, slotIndex, playYear);
  if (violations.length === 0) {
    return legalAction();
  }
  return illegalAction(
    describeOrderingViolations(violations, offending.name, playYear, slotIndex),
  );
}
