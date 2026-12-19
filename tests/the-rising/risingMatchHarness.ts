/**
 * 1916: The Rising — headless seeded match harness.
 *
 * A renderer-free driver that plays a whole confirmed-loop match from
 * {@link createInitialState} to a terminal game over, composing the same
 * public primitives the interactive turn controller uses
 * (`src/scenes/TheRisingTurnController.ts`):
 *
 *   player draw/place → adversary round ({@link playAdversaryRound}) →
 *   immediate resolution of any contest the placement formed
 *   ({@link resolveImmediateFaceOffs} + {@link foldImmediateResolution}) →
 *   timeline shift and cascade on slot 0 (the conveyor cadence).
 *
 * It exists so the end-to-end verification sweep (RISE-0MV9MDU8N006HC93, AC2)
 * can exercise full matches across many seeds at unit speed — asserting that a
 * seeded match always reaches a terminal end with no deadlock and no illegal
 * state transition — and so the balance question in AC3 (deck-exhaustion
 * cadence) can be measured, not guessed.
 *
 * **Dead-end elimination (RISE-0MVLJDZ3H008G5VY).** The ordered-placement
 * rules (RISE-0MVLJDVY600636W9) and the discard action (RISE-0MVLJDY46000S9I7)
 * together give every reachable state at least one legal action — draw, place
 * or discard — so the harness's original `pass` fudge (the masked stall,
 * RISE-0MVLJDRFV009EQO7) is **gone**: a full side at the hand cap now takes the
 * discard, and a full adversary side takes a draw-or-discard. The
 * instrumentation from the first slice remains (see
 * {@link HeadlessMatchSummary.maskedStalls}) precisely so a sweep can *prove*
 * the dead-ends are eliminated: {@link runHeadlessSweep} reports zero masked
 * stalls and zero `stuck` outcomes, and `scripts/rising-cadence-report.ts`
 * prints the recorded balance figures for a 1,000-seed sweep.
 *
 * This module deliberately contains **no game rules**: every decision and every
 * outcome is delegated to the production modules. It only sequences their
 * public entry points exactly as the interactive loop does.
 *
 * **The player is a policy seam** (RISE-0MW3N3JJL007L46P):
 * {@link HeadlessMatchOptions.playerPolicy} defaults to `'strategic'`, which
 * scores every gate-legal play (all hand subsets × all slots) with the declared
 * weights and commits the best; `'legacy-single'` keeps the pre-seam constructive
 * player so the historical committed batches stay reproducible, and
 * `'stack-max'` is the declared largest-legal-stack bracket. The scorer's
 * arithmetic is the rules' own (the shared gate, `resolveImmediateFaceOffs` and
 * `evaluateSupportBonus`); see `docs/card-stacking-design.md`.
 *
 * @module risingMatchHarness
 */

import {
  BOARD_SLOT_COUNT,
  HAND_CAP,
  canDraw,
  createAdversaryDeck,
  createInitialState,
  createSpiritDrawDeck,
  retireRejection,
  stackDepth,
  stackMembers,
  topOfStack,
  transition,
  type RisingState,
  type SpiritPlacement,
  type TransitionResult,
} from '../../src/TheRisingState';
import { drawCard } from '../../src/TheRisingEconomy';
import {
  DEEP_STACK_THRESHOLD,
  adversaryDiscardCard,
  adversaryDraw,
  evaluateAdversaryPlay,
  playAdversaryRound,
  scoreDenialAttack,
  scoreSacrificePlacement,
  scoreTimelinePlay,
  type AdversaryTurnOptions,
} from '../../src/TheRisingAdversary';
import { SEARCH_VISIT_BUDGET } from '../../src/TheRisingAdversarySearch';
import {
  FACE_OFF_VP_PER_STRENGTH,
  canPlaceInOrder,
  evaluatePlacementGate,
  evaluateFinalChanceSettlement,
  evaluateProgressiveEndCondition,
  evaluateSupportBonus,
  figureToBoardCard,
  foldImmediateResolution,
  loopBoardToStateBoard,
  resolveImmediateFaceOffs,
  stateBoardToLoopBoard,
  type BoardCard,
  type BoardFaceOffResolution,
  type BoardSide,
  type CardDisposal,
  type FaceOffDisposalPolicy,
  type FaceOffStackMember,
  type ImmediateFaceOffResolution,
  type LoopBoard,
  type ImmediateFaceOffStep,
  type SlotFaceOff,
  type SupportBonus,
} from '../../src/TheRisingRules';
import { TheRisingTranscriptRecorder } from '../../src/TheRisingTranscript';
import {
  getProgressionMechanic,
  setProgressionMechanicOverride,
  type ProgressionMechanic,
} from '../../src/TheRisingProgression';
import {
  getDrawAndPlay,
  setDrawAndPlayOverride,
} from '../../src/TheRisingDrawAndPlay';
import {
  getTurnDraw,
  setTurnDrawOverride,
} from '../../src/TheRisingTurnDraw';
import {
  evaluateConfirmedMatchOutcome,
  evaluateMatchOutcome,
  type ConfirmedMatchOutcome,
  type MatchOutcome,
} from '../../src/TheRisingRules';
import {
  ADVERSARIES,
  MAX_ADVERSARY_STRENGTH,
  ROSTER,
  deathYear,
} from '../../src/TheRisingContent';
import type { Adversary, MomentPolarity, MomentSide, Seed, Spirit } from '../../src/TheRisingContent';
import {
  MOMENT_CARDS,
  findMomentById,
  isMomentId,
  momentSignedValueForCard,
  type MomentDeck,
} from '../../src/TheRisingContent';
import { enumerateHandPlays, type HandPlay } from '../../src/TheRisingPlays';
import type { StackFixture } from './stackFixtures';

/**
 * The support allowance the strategic player's durability heuristic gives a
 * hypothetical single opponent card.
 *
 * This is a **modelling constant, not a rules value**: the symmetric damage
 * exchange removes the old per-slot support cap (a supporter now contributes
 * its full base strength), so there is no ruleset figure to read. The scorer
 * keeps a fixed allowance here so the committed balance corpus reproduces; it
 * is never asserted against the resolver.
 */
const OPPONENT_SUPPORT_ALLOWANCE = 2;

// ── Stacked-board builder (RISE-0MVSRU8FA008O1W4) ───────────
//
// The card-stacking epic (RISE-0MVOHRK1Z008MEN2) resolves a slot's stacks
// through the same {@link LoopBoard} primitives as a single card. Until the
// board shape itself grows per-side stacks (RISE-0MVSRU8Y3001CZGD), a stack is
// expressed the way the flat board always could: several `BoardCard`s sharing
// one `(side, slotIndex)` in fixture order. This builder is the one call later
// children use to stand a stacked board up from the shared
// {@link ./stackFixtures} module, so no child hand-assembles stack cards.

/**
 * Build a stacked shared board from fixture stacks in one call.
 *
 * Each fixture becomes one `(side, slotIndex)` stack: its members are emitted
 * bottom to top as {@link BoardCard}s sharing that side and slot, carrying the
 * fixture's own strength, birth year and death year. The fixture list is read
 * only; the returned board is fresh.
 *
 * Malformed layouts fail loudly rather than producing a silently wrong board:
 * two fixtures on the same `(side, slotIndex)` (one side can hold only one
 * stack per slot) and an out-of-range slot index both throw.
 *
 * @param stacks The fixture stacks to stand up, in board order.
 * @returns A {@link LoopBoard} whose `cards` hold every fixture member.
 * @throws Error when two fixtures share a `(side, slotIndex)`.
 * @throws RangeError when a fixture's slot index is off the board.
 */
export function buildStackedBoard(stacks: readonly StackFixture[]): LoopBoard {
  const occupied = new Set<string>();
  const cards: BoardCard[] = [];
  for (const stack of stacks) {
    const key = `${stack.side}:${stack.slotIndex}`;
    if (occupied.has(key)) {
      throw new Error(
        `Cannot build a stacked board: two fixtures share the ${stack.side} side of slot ${stack.slotIndex}.`,
      );
    }
    occupied.add(key);
    if (stack.slotIndex < 0 || stack.slotIndex >= BOARD_SLOT_COUNT) {
      throw new RangeError(
        `Cannot build a stacked board: "${stack.name}" targets slot ${stack.slotIndex}, outside the ${BOARD_SLOT_COUNT}-slot board.`,
      );
    }
    stack.members.forEach((member, stackIndex) => {
      cards.push({
        cardId: member.cardId,
        side: stack.side,
        slotIndex: stack.slotIndex,
        stackIndex,
        strength: member.strength,
        deathYear: member.deathYear,
        birthYear: member.birthYear,
      });
    });
  }
  return { cards };
}

// ── Tie-rule fixtures (RISE-0MVRMI5XD002EDKX) ───────────────
//
// The face-off tie rule (RISE-0MVPAGZP0003EKZU): a contested slot whose totals
// are exactly equal is a **mutual destruction** — both cards leave the board,
// neither side scores, no winning death year feeds the clock — never the retired
// "tie is a player win". A level **match-level** VP standing is a different rule
// and is still a player win (decision D2). The fixtures below are the shared,
// shipped-card boards every later slice's assertions were written against.
//
// Every fixture below is built from **shipped** roster and adversary cards, so
// the strengths, adult windows and the chronological/support bonuses are real
// values rather than synthetic ones the coexistence gate would void. The
// boards are hand-built (the placement gates are not replayed), but every
// contested slot is a genuine contemporary pair — `resolveBoardFaceOffs`
// reports **no** voided slot — and the fixture is deterministic across runs.

/**
 * Which side brings the higher **base** strength into the tied slot.
 *
 * - `'stronger-adversary'` — the player's total matches a stronger adversary
 *   (the underdog draws the duel level through bonuses).
 * - `'stronger-player'` — the mirror: the adversary's total matches a stronger
 *   player.
 */
export type TieDirection = 'stronger-adversary' | 'stronger-player';

/** The shipped cards of a tie fixture, slot 0 first (player and adversary ids). */
interface TieBoardLayout {
  readonly player: readonly string[];
  readonly adversary: readonly string[];
}

/**
 * The two full-board tie layouts.
 *
 * Both share slots 2–4 (a player-favoured contest apiece) and differ only in
 * the tied slot 0 and its neighbour slot 1, so a test can compare the two tie
 * directions without also changing the rest of the board. Slot 3 pairs
 * Meagher (window 1843–1867) with Carlisle (window 1822–1864), whose windows
 * overlap, so no slot is void.
 *
 * Slot 0 is a genuine tie in both boards; **no other slot** ties, so a test
 * that resolves the board sees exactly one tied slot and can attribute every
 * removal, VP and death year without ambiguity. The tied cards' death years
 * (1171/1189 and 1198/1176) appear on no other card of their board, so "the
 * tied slot fed no winning death year" is assertable directly: under the landed
 * rule the resolver reports the slot in `tiedSlots`, removes both tied cards
 * and pushes **neither** death year into `winningDeathYears` (D1 — a tie has no
 * winning card, so it never advances the clock input). The green pin lives in
 * `the-rising-integration.test.ts`.
 */
const TIED_SLOT_LAYOUTS: Readonly<Record<TieDirection, TieBoardLayout>> = {
  // Diarmait Mac Murchada (2, c. 1110–1171) vs Raymond FitzGerald (3,
  // c. 1140–1185): the player draws level 4–4 through **support only** — the
  // strength-2 champion gains +2 from Strongbow at slot 1, while the
  // adversary's higher base is offset by the same total (the retired +1
  // chronological bonus is no longer part of the arithmetic,
  // RISE-0MVTU0HG7002DZWM).
  'stronger-adversary': {
    player: [
      'diarmait-mac-murchada',
      'richard-de-clare-strongbow',
      'grace-omalley',
      'thomas-francis-meagher',
      'sorley-boy-macdonnell',
    ],
    adversary: [
      'raymond-fitzgerald',
      'henry-ii',
      'sir-henry-sidney',
      'earl-carlisle-7th',
      'thomas-cromwell',
    ],
  },
  // Richard de Clare Strongbow (3, c. 1130–1176) vs Henry II (1,
  // 1133–1189): the mirror — the player brings the higher base strength and
  // the adversary draws level by lending +2 support (from William de Burgh at
  // slot 1) while the player's Strongbow gains none.
  'stronger-player': {
    player: [
      'richard-de-clare-strongbow',
      'hugh-de-lacy',
      'grace-omalley',
      'thomas-francis-meagher',
      'sorley-boy-macdonnell',
    ],
    adversary: [
      'henry-ii',
      'william-de-burgh',
      'sir-henry-sidney',
      'earl-carlisle-7th',
      'thomas-cromwell',
    ],
  },
};

/** Resolve a shipped spirit id, failing loudly on an unknown fixture card. */
function shippedSpiritForTie(spiritId: string): Spirit {
  const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
  if (!spirit) {
    throw new Error(`Tie fixture names an unknown shipped spirit: "${spiritId}".`);
  }
  return spirit;
}

/** Resolve a shipped adversary id, failing loudly on an unknown fixture card. */
function shippedAdversaryForTie(adversaryId: string): Adversary {
  const adversary = ADVERSARIES.find((candidate) => candidate.id === adversaryId);
  if (!adversary) {
    throw new Error(`Tie fixture names an unknown shipped adversary: "${adversaryId}".`);
  }
  return adversary;
}

/** Stand one tie layout up as a {@link LoopBoard} from its shipped cards. */
function tieBoardFromLayout(layout: TieBoardLayout): LoopBoard {
  const cards: BoardCard[] = [];
  layout.player.forEach((spiritId, slotIndex) => {
    cards.push(figureToBoardCard(shippedSpiritForTie(spiritId), 'player', slotIndex));
  });
  layout.adversary.forEach((adversaryId, slotIndex) => {
    cards.push(figureToBoardCard(shippedAdversaryForTie(adversaryId), 'adversary', slotIndex));
  });
  return { cards };
}

/**
 * A **full** five-slot board whose slot 0 is an exact-strength tie, built from
 * shipped cards (RISE-0MVRMI5XD002EDKX AC1).
 *
 * Slot 0 is the only tied slot and no slot is void (every contested pair is a
 * contemporary pair), so the end-of-board resolver can be read slot by slot.
 * The two directions exercise both sides of the tie: the stronger side's base
 * strength is offset by the other side's chronological/support bonuses until
 * the **totals** are equal.
 *
 * Deterministic: the same direction always yields the same board, card for
 * card; the returned cards are fresh objects, so a caller may mutate them.
 *
 * @param direction Which side brings the higher base strength into the tie.
 * @returns A ten-card {@link LoopBoard} with slot 0 tied.
 */
export function tiedSlotBoard(direction: TieDirection): LoopBoard {
  return tieBoardFromLayout(TIED_SLOT_LAYOUTS[direction]);
}

/**
 * The `progressiveFaceOff` tie fixture: a three-slot board with **both** a
 * slot-0 tie and a non-zero (slot 2) tie, built from shipped cards
 * (RISE-0MVRMI5XD002EDKX AC1).
 *
 * - slot 0 — diarmait-mac-murchada (2, c. 1110–1171) vs henry-ii (1,
 *   1133–1189), tied 3–3 through support (the +1 chronological bonus is
 *   retired, RISE-0MVTU0HG7002DZWM);
 * - slot 1 — ruaidri-ua-conchobair (1, c. 1116–1198) vs william-de-burgh
 *   (3, c. 1160–1206), a clean adversary win, so a slot-0 resolution's shift
 *   leaves a **newly contested slot 0** and the cascade runs;
 * - slot 2 — richard-de-clare-strongbow (3, c. 1130–1176) vs william-marshal
 *   (2, c. 1150–1219), tied 4–4 through support, the mirror direction at a
 *   non-zero slot.
 *
 * Both tied pairs are contemporary and the board has no voided slot. Slots 3–4
 * are deliberately empty: slot 2 then has no right-hand neighbour, so its
 * totals are fixed by slot 1 alone and the fixture stays readable.
 *
 * @returns A six-card {@link LoopBoard} with ties at slots 0 and 2.
 */
export function tiedProgressiveBoard(): LoopBoard {
  return tieBoardFromLayout({
    player: ['diarmait-mac-murchada', 'ruaidri-ua-conchobair', 'richard-de-clare-strongbow'],
    adversary: ['henry-ii', 'william-de-burgh', 'william-marshal'],
  });
}

/**
 * One slot's battle read uniformly from either resolution path, with the
 * record-shape transition kept in one place (RISE-0MVRMI5XD002EDKX AC1).
 *
 * The tie rule changes the public records: `winner`/`loser` become nullable and
 * an explicit `outcome: 'player' | 'adversary' | 'tie'` names the result,
 * per-slot `removedCardIds` carry the battle's own removals and the board
 * resolution gains `tiedSlots`. A test that reads those fields directly would
 * have to be rewritten twice (once per shape) and would duplicate the read in
 * every suite. {@link readTieSlotRecord} reads them once:
 *
 * - `outcome` is **`undefined`** while the record still carries the old shape,
 *   so a tie pin written against it stays honestly red instead of being
 *   papered over with a derived guess;
 * - `removedCardIds` prefers the battle's own list and falls back to the
 *   board-wide list of the current shape (a caller reading the end-of-board
 *   path before the per-slot field lands);
 * - `tiedSlots`, `winningDeathYears` and `sweptCardIds` are the board-wide
 *   read-outs (`tiedSlots` is empty while the resolver does not report it).
 *
 * Nothing here re-implements a rule: every value is copied from the resolver's
 * record or, for the fallbacks, from another field of the same record.
 */
export interface TieSlotView {
  /** The slot that resolved. */
  readonly slotIndex: number;
  /** The explicit three-state outcome, or `undefined` on a pre-tie-rule record. */
  readonly outcome: 'player' | 'adversary' | 'tie' | undefined;
  /** Whether the two totals were exactly equal. */
  readonly tie: boolean;
  /** The winning side, `null` on a tie (nullish on a pre-tie-rule record only). */
  readonly winner: BoardSide | null;
  /** The losing side, `null` on a tie. */
  readonly loser: BoardSide | null;
  /** The player champion's card id. */
  readonly playerId: string;
  /** The adversary champion's card id. */
  readonly adversaryId: string;
  /** Victory points this battle awarded the player. */
  readonly playerVp: number;
  /** Victory points this battle awarded the adversary. */
  readonly adversaryVp: number;
  /** Every card this battle removed (both tied cards on a tie). */
  readonly removedCardIds: readonly string[];
  /** The board's tied slots (empty while the resolver does not report them). */
  readonly tiedSlots: readonly number[];
  /** The board's winning death years, in resolved-slot order. */
  readonly winningDeathYears: readonly number[];
  /** The card ids the board left on it after the removals (`swept`). */
  readonly sweptCardIds: readonly string[];
  /** The player's whole-resolution VP delta. */
  readonly playerVpGained: number;
  /** The adversary's whole-resolution VP delta. */
  readonly adversaryVpGained: number;
}

/** The structural subset {@link readTieSlotRecord} reads from a per-slot record. */
interface SlotRecordLike {
  readonly slotIndex: number;
  readonly playerId: string;
  readonly adversaryId: string;
  readonly tie?: boolean;
  readonly outcome?: 'player' | 'adversary' | 'tie';
  readonly winner?: BoardSide | null;
  readonly loser?: BoardSide | null;
  readonly playerVp: number;
  readonly adversaryVp: number;
  readonly removedCardIds?: readonly string[];
}

/** The structural subset {@link readTieSlotRecord} reads from the resolution. */
interface ResolutionLike {
  readonly playerVpGained: number;
  readonly adversaryVpGained: number;
  readonly tiedSlots?: readonly number[];
  readonly winningDeathYears?: readonly number[];
  readonly removedCardIds?: readonly string[];
  readonly swept?: { readonly cards: readonly { readonly cardId: string }[] };
}

/**
 * Read one slot's battle from a board (or immediate) resolution.
 *
 * @param resolution The resolver's whole-resolution record.
 * @param slotIndex The slot to read.
 * @returns The slot's {@link TieSlotView}.
 * @throws Error when the resolution holds no record for that slot.
 */
export function readTieSlotRecord(
  resolution: BoardFaceOffResolution,
  slotIndex: number,
): TieSlotView;
export function readTieSlotRecord(
  resolution: ImmediateFaceOffResolution,
  slotIndex: number,
): TieSlotView;
export function readTieSlotRecord(
  resolution: BoardFaceOffResolution | ImmediateFaceOffResolution,
  slotIndex: number,
): TieSlotView {
  const records: readonly SlotRecordLike[] =
    'faceOffs' in resolution ? resolution.faceOffs : resolution.steps;
  // The immediate path resolves slot 0 once per cascade step, so the first
  // record for a slot is its first resolution — the one a tie pin asserts.
  const record = records.find((candidate) => candidate.slotIndex === slotIndex);
  if (!record) {
    throw new Error(`Resolution holds no record for slot ${slotIndex}.`);
  }
  const source = resolution as ResolutionLike;
  return {
    slotIndex: record.slotIndex,
    outcome: record.outcome,
    tie: record.tie ?? record.outcome === 'tie',
    winner: record.winner ?? null,
    loser: record.loser ?? null,
    playerId: record.playerId,
    adversaryId: record.adversaryId,
    playerVp: record.playerVp,
    adversaryVp: record.adversaryVp,
    removedCardIds: record.removedCardIds ?? source.removedCardIds ?? [],
    tiedSlots: source.tiedSlots ?? [],
    winningDeathYears: source.winningDeathYears ?? [],
    sweptCardIds: (source.swept?.cards ?? []).map((card) => card.cardId),
    playerVpGained: source.playerVpGained,
    adversaryVpGained: source.adversaryVpGained,
  };
}

/**
 * Why a headless match stopped.
 *
 * The taxonomy distinguishes the two **rule-driven ends** from the two
 * **no-legal-end** reports (`masked-stall`, `turn-cap`) and from the internal
 * hard-fail (`stuck`). Only the rule-driven ends are legitimate ways for a
 * match to stop.
 *
 * The `last-slot` reason is retired (RISE-0MW7V58ZP0058NMI): occupying the
 * rightmost slot never ends a match. Every rule-driven end is now immobility
 * (`deck-exhausted` — a side with an empty hand and an empty deck) or the
 * completed whole-timeline wall (`timeline-control`, Q2=A — a single side
 * holding at least one of its own characters in every slot ends the match
 * immediately).
 */
export type HeadlessEndReason =
  | 'deck-exhausted' /** A side can make no legal action at all — an empty hand
                    and an empty deck (the immobility end). */
  | 'timeline-control' /** A single side completed the whole-timeline wall — at
                       least one of its own characters in every slot (Q2=A). */
  | 'masked-stall'  /** The loop found a side with **no legal action at all** — no
                    legal placement, no legal draw and no legal discard. After
                    the discard replaced the pass (RISE-0MVLJDZ3H008G5VY AC1)
                    this is a hard-fail: it reports a rule the ordering/discard
                    rules did not remove, so a sweep asserts it is always zero. */
  | 'stuck'         /** A transition was rejected — an internal hard-fail (never
                    expected on a clean match). */
  | 'turn-cap';     /** The safety iteration cap was reached while the match was
                    still making legal progress (never a legal end). */

/** The side that had no legal action during a masked stall. */
export type MaskedStallSide = 'player' | 'adversary';

/**
 * One turn on which a side had **no legal action** — no legal placement, no
 * legal draw and **no legal discard** — a genuine dead-end that no rule
 * removed.
 *
 * This is the measurement that proves the dead-end elimination slice worked
 * (RISE-0MVLJDZ3H008G5VY, AC1/AC7): the pre-change `pass` fudge recorded these
 * turns (the full-side-at-hand-cap case, RISE-0MVKYHNSM000NHQ9) and the sweep
 * named the seeds; the discard replaces the pass, so the sweep now asserts this
 * array is **always empty** — a seed that reaches one is a dead-end the
 * ordering/discard rules did not remove.
 */
export interface MaskedStallRecord {
  /** Which side had no legal action. */
  readonly side: MaskedStallSide;
  /** The state's completed-round counter when the stall was hit. */
  readonly turn: number;
}

/**
 * One adversary placement made during a headless match, with the coexistence
 * verdict for the slot it was played into (RISE-0MVLFQGU7002K8KY).
 */
export interface AdversaryPlacementRecord {
  /** The board slot the adversary played into. */
  readonly slotIndex: number;
  /** The adversary card played. For a multi-card play this is the play's
   * representative (latest-dying) member; {@link adversaryIds} carries every
   * card. */
  readonly adversaryId: string;
  /**
   * Every card of the play, in stack order (bottom → top,
   * {@link orderAdversaryPlay}). A one-card placement is a one-element list, so
   * a consumer reads the play's shape without branching on the mechanic.
   */
  readonly adversaryIds: readonly string[];
  /** The player card the slot held at the time, or `null` when uncontested. */
  readonly spiritId: string | null;
  /** Whether the player already occupied the slot (a contest existed). */
  readonly contested: boolean;
  /**
   * How many cards the **player's** stack held in the slot when the play was
   * chosen (`0` for an uncontested slot). The deep-stack contest trigger
   * (RISE-0MW18TL9N000NHS2) licenses a multi-card contest play only against a
   * stack of at least `DEEP_STACK_THRESHOLD` cards, so a seeded whole-match
   * suite needs the depth to assert the trigger's guard across a batch rather
   * than inferring it from the play's shape.
   */
  readonly playerStackDepth: number;
  /**
   * How many of the **adversary's** own cards already stood in the slot before
   * the play (`0` for an empty or player-held slot, `1`+ for an own-stack
   * extension). Recorded so the sweep can measure whether the policy builds up
   * strength on single time slots (the producer audit ruling of 2026-12-19) from
   * the harness's own record rather than inferring it from the final board.
   */
  readonly ownStackDepth: number;
  /**
   * Whether the two figures could have been alive at the same time, exactly as
   * {@link evaluateAdversaryPlacement} decides it (always `true` for an
   * uncontested slot — there is no opponent to meet).
   *
   * The coexistence invariant (RISE-0MVLFQGU7002K8KY) is that this is `true`
   * for **every** contested placement of a whole match; recording it here lets a
   * seeded whole-match test assert that, rather than inferring it.
   */
  readonly coexisting: boolean;
  /**
   * Whether the slot was **ordered-legal on the shared timeline** — the
   * combined player + adversary board ({@link canPlaceInOrder} on
   * {@link stateBoardToLoopBoard}) — at the moment the policy chose it, i.e.
   * exactly the predicate {@link adversaryChoosePlacement} filters candidates
   * with (RISE-0MVNZXRMZ001EZTC). Always `true` for a card outside the shipped
   * deck (no known death year — the policy treats it as unconstrained).
   *
   * The shared-timeline invariant is that this is `true` for **every** recorded
   * placement of a whole match: recording the verdict lets a ≥250-seed sweep
   * assert that every `adversaryChoosePlacement` slot would be accepted by the
   * `adversary-play` transition, rather than inferring it from the absence of
   * an illegal transition.
   */
  readonly ordered: boolean;
  /**
   * The policy's own timeline score for this play ({@link scoreTimelinePlay}),
   * read on the state the play was chosen from — the number the adversary
   * ranked its candidates by, never a re-derived figure.
   *
   * Exposed so a flag-off baseline can pin the **adversary placement scores**
   * of a whole match: with the timeline-victory ruleset off
   * `timelineCoverageValue` is exactly `0`, so every recorded score is
   * byte-identical to the pre-feature arithmetic. `null` when the play has no
   * coexisting evaluation (an unknown card the policy could not score).
   */
  readonly score: number | null;
  /**
   * Whether this placement was a **deliberate strategic sacrifice**
   * (RISE-0MVPXOELJ0039KAL, parent AC7): a losing, coexisting contest whose
   * sacrifice net exceeded the documented threshold under `instantFaceOff`
   * ({@link scoreSacrificePlacement}). Always `false` under the two shipped
   * mechanics, which have no sacrifice objective — the flag is how a seeded
   * whole-match test proves the adversary chose a deliberate loss rather than
   * inferring intent from a last-resort fallback.
   */
  readonly sacrifice: boolean;
  /**
   * Whether this placement was taken by the **denial rung** — a play whose
   * `scoreDenialAttack(...).admissible` was true on the state the policy chose
   * from (RISE-0MW3GUQKX004W74K). Read on the pre-play state, so the counter is
   * the policy's own price verdict, never inferred from the play's outcome. The
   * sweep report aggregates it as the denial-rung fire count.
   */
  readonly denial: boolean;
  /**
   * Whether this placement was a **multi-card non-winning contest** admitted by
   * the price-only batch gate (RISE-0MW3GUQKX004W74K): more than one card into a
   * player-held slot that the play does not win. This is the shape the denial
   * extension to `mayPlayBatchInto` makes reachable, so the sweep reports it
   * separately from single-card denials.
   */
  readonly multiCardNonWinningContest: boolean;
}

/**
 * One contested slot's resolution as recorded by a headless match — the shared
 * per-slot subset of {@link SlotFaceOff} (the end-of-board path) and
 * {@link ImmediateFaceOffStep} (the immediate `progressiveFaceOff` path).
 *
 * Both resolution paths carry the same `<base> + chronological bonus + support
 * bonus` arithmetic and the same `SlotFaceOff` support read-out
 * (RISE-0MVPWP59I0039SCW, parent AC5/AC9), so the harness records one shape
 * for a whole match whichever mechanic played it. `removedCardIds` is the
 * battle's own removal list (the losing champion, plus the other slot-0 card
 * on a conveyor shift); `ownStrengthVp` / `bothCardVp` are non-zero/false on
 * the end-of-board path, which has no slot-0 both-card rule.
 */
export interface HarnessFaceOffRecord {
  /** The board slot that resolved. */
  readonly slotIndex: number;
  /** The player champion's card id. */
  readonly playerId: string;
  /** The adversary champion's card id. */
  readonly adversaryId: string;
  /** The player champion's base strength (before support). */
  readonly playerStrength: number;
  /** The adversary champion's base strength (before support). */
  readonly adversaryStrength: number;
  /**
   * The player stack's members, bottom to top, at the strength the face-off
   * read for each (RISE-0MVXY8MJB002LFJ8). A member that attrition has already
   * damaged fights at its **reduced** strength, so this read-out is how a suite
   * proves a damaged stack was reused in a later face-off.
   */
  readonly playerMembers: readonly FaceOffStackMember[];
  /** The adversary stack's members, bottom to top (see {@link playerMembers}). */
  readonly adversaryMembers: readonly FaceOffStackMember[];
  /** The player champion's support read-out (helper ids, base strengths, bonus). */
  readonly playerSupport: SupportBonus;
  /** The adversary champion's support read-out (helper ids, base strengths, bonus). */
  readonly adversarySupport: SupportBonus;
  /** `base + support bonus` for the player. */
  readonly playerTotal: number;
  /** `base + support bonus` for the adversary. */
  readonly adversaryTotal: number;
  /**
   * Whether the two totals are exactly equal.
   *
   * A tied **face-off** is a mutual destruction — both cards leave the board
   * and neither side scores (the tie rule, RISE-0MVPAGZP0003EKZU) — not the
   * retired "tie is a player win". The **match-level** victory-point tie stays
   * a player win (decision D2, {@link ConfirmedMatchOutcome}); the two rules are
   * deliberately distinct.
   */
  readonly tie: boolean;
  /**
   * The explicit three-state outcome (RISE-0MVRMI9F0007HXBW): the winning
   * side, or `'tie'` on a mutual destruction.
   */
  readonly outcome: 'player' | 'adversary' | 'tie';
  /** The winning side, `null` on a tie. */
  readonly winner: BoardSide | null;
  /** The losing side, `null` on a tie (both sides' stacks leave). */
  readonly loser: BoardSide | null;
  /** The removed (losing) champion's card id, `null` on a tie. */
  readonly loserCardId: string | null;
  /** Victory points the player gained from this battle. */
  readonly playerVp: number;
  /** Victory points the adversary gained from this battle. */
  readonly adversaryVp: number;
  /** Every card this battle removed (the slot-0 both-card pair on a shift). */
  readonly removedCardIds: readonly string[];
  /** Victory points the winner gained for its **own** card (slot-0 both-card rule). */
  readonly ownStrengthVp: number;
  /** Whether the slot-0 both-card scoring rule applied. */
  readonly bothCardVp: boolean;
  /**
   * The per-card disposal destinations the step recorded (`instantFaceOff`):
   * the loser to its owner's face-up discard pile and the winner to the bottom
   * of its owner's draw deck. Empty under the two shipped mechanics, which keep
   * the winner on the board (RISE-0MVPXOHUW0084KDL AC1).
   */
  readonly disposals: readonly CardDisposal[];
}

/**
 * One `instantFaceOff` face-off winner that left the board for the **bottom of
 * its owner's draw deck** and was later drawn again and replayed into another
 * contested slot (RISE-0MVPXOHUW0084KDL AC1).
 *
 * The record is derived from the production disposal records
 * ({@link ImmediateFaceOffStep.disposals}): a step that disposed its winning
 * card to `deck` registers it, and the next step that fights the same card on
 * the same side is its replay. Because the disposal moves the card off the
 * board and the only route back to the board is a draw from that deck, a replay
 * *is* the "drawn again from the bottom of the deck" evidence the sweep needs
 * — no rule is re-derived here. Empty under the shipped mechanics, which leave
 * the winner on the board and dispose nothing.
 */
export interface WinnerReentryRecord {
  /** The side that owns the card (the side whose deck it returned to). */
  readonly side: BoardSide;
  /** The card that won and later returned. */
  readonly cardId: string;
  /** Index into {@link HeadlessMatchSummary.faceOffs} of the battle the card won. */
  readonly wonAt: number;
  /** Index into {@link HeadlessMatchSummary.faceOffs} of the battle it was replayed into. */
  readonly replayedAt: number;
}

/**
 * One **player** play made during a headless match — the player-side counterpart
 * of {@link AdversaryPlacementRecord}, recorded so the sweep can measure the
 * reference opponent's stacking behaviour from the harness's own records
 * (RISE-0MW3N3K65002K7EB AC4/AC6).
 *
 * The record is emitted on every committed placement, whatever the player
 * policy: `'legacy-single'` always commits one card, while the scoring and
 * bracket profiles may commit a batch.
 */
export interface PlayerPlacementRecord {
  /** The board slot the player played into. */
  readonly slotIndex: number;
  /**
   * Every card of the play, in play order. A one-card placement is a
   * one-element list, so a consumer reads the play's shape without branching on
   * the policy.
   */
  readonly cardIds: readonly string[];
  /**
   * The player stack **left behind** in the slot after the play and its immediate
   * resolution: the depth the adversary then faces (`0` when a losing contest
   * removed the player's stack, under `instantFaceOff` disposed entirely).
   *
   * This is the depth the deep-stack trigger reads, so the sweep's mean/max
   * depth figures and its hit counts are measured on the same quantity.
   */
  readonly stackDepth: number;
}

/**
 * One **retire** action taken during a headless match — a whole own stack moved
 * off the timeline to its side's face-up discard pile
 * (RISE-0MWKLL5IN007W3M1, PD7).
 *
 * Recorded on every retire, for **both** sides, so the summary's per-side retire
 * counters are read off the actions the harness actually took rather than
 * re-derived from a discard pile that also holds face-off losers and hand
 * discards. The card list is the whole stack in stack order (bottom → top) —
 * the same cards the rules transition moved (producer answer Q1 = A).
 */
export interface HarnessRetireRecord {
  /** Which side retired the stack. */
  readonly side: MaskedStallSide;
  /** The board slot the retired stack left. */
  readonly slotIndex: number;
  /**
   * Every retired card, in stack order (bottom → top) — the **whole** stack the
   * one transition moved to that side's face-up discard pile, or a single card
   * where the stack was one deep.
   */
  readonly cardIds: readonly string[];
}

/**
 * One **moment** the adversary played during a headless match
 * (RISE-0MWJHR520002TK0S).
 *
 * Recorded on every moment-rung fire, so the sweep can measure the moment-play
 * frequency — the total fire count and the split by polarity subtype
 * (`single` / `two-person`) — straight off the actions the harness took rather
 * than re-deriving intent from board state. The moment's signed value and
 * target side are the chooser's own price read-out (`MomentPlayScore`), so the
 * record matches what the policy decided.
 */
export interface MomentPlayRecord {
  /** The moment card played. */
  readonly momentId: string;
  /** The figure the moment landed on. */
  readonly targetFigureId: string;
  /** The card's polarity subtype (`single` or `two-person`). */
  readonly polarity: MomentPolarity;
  /** The base-strength change the card applied, as the adversary reads it. */
  readonly signedValue: number;
  /** The board slot the target occupied. */
  readonly slotIndex: number;
  /** Which side the target sat on. */
  readonly targetSide: MomentSide;
  /**
   * Whether the moment reduced the target figure to zero so it left the board
   * (RISE-0MWJ74OJI001RR53). Recorded on every fire so the sweep can measure the
   * removal rate of `-N` reductions without re-deriving it from board state.
   */
  readonly removedFigure: boolean;
}

/**
 * The search cost one match's adversary policy incurred
 * (RISE-0MWO54L3Z008CRAN AC1).
 *
 * The policy records one entry per **searched** decision, so a cadence report can
 * fold nodes-per-decision, the cap and a mean/max summary from the harness's own
 * records instead of timing the policy a second time. The record is **absent**
 * on a match in which the policy took no searched decision — today's one-ply
 * ladder records nothing, so the committed before baseline carries zeros and the
 * same instrument measures the search once it lands.
 */
export interface MatchSearchCostRecord {
  /**
   * The hard per-decision node cap the policy ran with — the design record's
   * `SEARCH_VISIT_BUDGET` (`docs/ai-adversary-design.md`).
   */
  readonly visitBudget: number;
  /** How many decisions on this match ran the search. */
  readonly decisions: number;
  /**
   * Nodes visited by each searched decision, in decision order. One node is one
   * fully scored candidate action at any ply, so the budget is a node count and
   * never a wall-clock deadline (determinism).
   */
  readonly visits: readonly number[];
}

/**
 * One side's per-turn draw accounting under the turn-draw ruleset
 * (RISE-0MXN5PCUM002CM9Y AC3).
 *
 * One entry per side turn: whether the shared draw gate (`canDraw`) was open
 * when the turn opened, and how many cards the side actually drew during the
 * turn, measured from the draw itself rather than assumed from the predicate.
 * The sweep asserts `draws === (canDraw ? 1 : 0)` for every entry — exactly one
 * automatic draw per player turn when the deck and hand allow it, zero at the
 * hand cap or with an empty deck, and the adversary's single draw per round
 * kept intact (parent AC6 parity).
 */
export interface TurnDrawAccount {
  /** The rules `turn` number the side's turn opened on. */
  readonly turn: number;
  /** Whether `canDraw` allowed a draw when the turn opened. */
  readonly canDraw: boolean;
  /** Cards the side drew during the turn (0 or 1). */
  readonly draws: number;
}

/** A complete, inspectable summary of one headless match. */
export interface HeadlessMatchSummary {
  /** The seed the match was created with. */
  readonly seed: Seed;
  /** The progression mechanic the match was played under. */
  readonly mechanic: ProgressionMechanic;
  /**
   * The settled state the match stopped in.
   *
   * Exposed so a suite can audit the **zones** (board, hand, deck, discard) of
   * a seeded match rather than only its counters — the zone invariant the
   * `instantFaceOff` disposal rule must keep (RISE-0MVPXOACP002W94Z, AC4).
   * Zone-aware readers use {@link zoneCensus} / {@link zoneViolations} /
   * {@link lostCards} instead of poking at the arrays themselves.
   */
  readonly finalState: RisingState;
  /** Whether the match reached a terminal end (the `game-over` phase, or a
   * rule end such as deck exhaustion where the player has no legal action). */
  readonly gameOver: boolean;
  /** Why the match stopped. */
  readonly endReason: HeadlessEndReason;
  /** How many full boards resolved (the retired end-of-board mechanic only; always 0). */
  readonly boardsResolved: number;
  /**
   * Every card the adversary played during the match, in play order, with the
   * coexistence verdict for its slot (RISE-0MVLFQGU7002K8KY). Empty for a
   * match the adversary never placed in.
   */
  readonly adversaryPlacements: readonly AdversaryPlacementRecord[];
  /**
   * Every card play the **player** committed during the match, in play order,
   * with the stack depth each play left behind (RISE-0MW3N3K65002K7EB AC4).
   * Empty for a match the player never placed in.
   *
   * Exposed so the sweep's stacking rate and mean/max stack depth are aggregated
   * from the harness's own records rather than re-derived from board state by a
   * report script (AC6).
   */
  readonly playerPlacements: readonly PlayerPlacementRecord[];
  /**
   * How many placements were taken by the **denial rung** (a play whose denial
   * price was admissible). Aggregated into the sweep report as the denial fire
   * count (RISE-0MW3GUQKX004W74K).
   */
  readonly denialRungFires: number;
  /**
   * How many placements were **multi-card non-winning contests** admitted by the
   * price-only batch gate (RISE-0MW3GUQKX004W74K). A zero here is expected when
   * the seeded reference player never forms a stack — recorded honestly rather
   * than inferred.
   */
  readonly multiCardNonWinningContestAdmissions: number;
  /**
   * Every `instantFaceOff` winner that was disposed to the bottom of its
   * owner's draw deck and later drawn again and replayed in another face-off
   * (RISE-0MVPXOHUW0084KDL AC1). Empty under the shipped mechanics.
   */
  readonly winnerReentries: readonly WinnerReentryRecord[];
  /**
   * Every contested slot resolved during the match, in resolution order, with
   * each side's support read-out (helper card ids, base strengths and the
   * bonus) and the recorded totals — the end-to-end support record the harness
   * exposes to tests (RISE-0MVPWP59I0039SCW, parent AC5/AC9). Populated from
   * `ImmediateFaceOffStep` under both shipped mechanics, so the record shape is
   * the same everywhere.
   */
  readonly faceOffs: readonly HarnessFaceOffRecord[];
  /** Player turns taken (the state machine's `turn` counter). */
  readonly turns: number;
  /**
   * Per-turn draw accounting under the turn-draw ruleset
   * (RISE-0MXN5PCUM002CM9Y AC3): one entry per player turn and one per
   * adversary round, in play order. Both lists are empty when the turn-draw
   * ruleset is off, so the historical flag-off sweep is unchanged.
   */
  readonly turnDraws: Readonly<{
    readonly player: readonly TurnDrawAccount[];
    readonly adversary: readonly TurnDrawAccount[];
  }>;
  /**
   * How many player turns the harness settled through its explicit **pass**
   * action — the `end-turn` transition (RISE-0MXN5PCUM002CM9Y AC1). Zero when
   * the turn-draw ruleset is off and whenever no turn needed a pass.
   */
  readonly playerPasses: number;
  /** The player's accumulated victory points. */
  readonly playerVp: number;
  /** The adversary's accumulated victory points. */
  readonly adversaryVp: number;
  /** Total board cards removed by face-off losers. */
  readonly cardsRemoved: number;
  /**
   * How many immediate face-off steps resolved during the match — the
   * `progressiveFaceOff` cadence.
   */
  readonly immediateFaceOffs: number;
  /**
   * How many slot-0 conveyor shifts ran (one per slot-0 cascade step).
   */
  readonly timelineShifts: number;
  /**
   * The confirmed match outcome (most VP wins; a **level VP standing** is a
   * player win — decision D2). This is the match-level victory-point rule,
   * deliberately unchanged by the face-off tie rule: a drawn *duel* destroys
   * both cards and scores nothing, a drawn *match standing* is still a player
   * win.
   *
   * This is the **victory-point standing alone**, the metric every committed
   * cadence and balance report was measured with, so those recorded figures
   * keep their meaning. The rule the game actually grades a finished match by —
   * which also awards a whole-timeline control win — is
   * {@link HeadlessMatchSummary.matchOutcome}.
   */
  readonly outcome: ConfirmedMatchOutcome;
  /**
   * The **composed match outcome** the game itself settles
   * ({@link evaluateMatchOutcome}), derived from the final board and the two VP
   * totals exactly as every consumer surface reads it: a side that controls the
   * whole timeline wins when the timeline-victory ruleset is on, otherwise the
   * confirmed victory-point rule decides.
   *
   * Because it is a {@link MatchOutcome}, the four VP-rule fields keep their
   * meaning (`tie` stays factual even when a timeline-control win overrode a
   * level standing) and the deciding rule is reported in `decidedBy`. It is what
   * an integration test asserts against, so the harness reports the same rule
   * the game plays instead of a harness-local re-derivation.
   */
  readonly matchOutcome: MatchOutcome;
  /** Every illegal transition encountered (empty on a clean match). */
  readonly illegalTransitions: readonly string[];
  /**
   * Every turn on which a side had **no legal action at all** — no placement,
   * no draw and no discard (a genuine dead-end). The discard replaced the old
   * `pass` fudge, so a clean sweep leaves this empty; it is retained as the
   * instrumentation that **proves** the dead-ends are gone
   * (RISE-0MVLJDZ3H008G5VY AC1).
   */
  readonly maskedStalls: readonly MaskedStallRecord[];
  /**
   * How many final chances were **granted** during the match
   * (RISE-0MX1TBYQ4005NWI3 AC2): one per completed whole-timeline wall whose
   * opponent could still act.
   */
  readonly finalChancesGranted: number;
  /** How many granted final chances the opponent **broke** (a win or a tie). */
  readonly finalChancesBroken: number;
  /** How many granted final chances the wall **survived** (the match ended on timeline control). */
  readonly finalChancesSurvived: number;
  /**
   * How many times each side took the **discard** escape (the action that
   * replaced the harness's `pass` fudge, RISE-0MVLJDZ3H008G5VY AC1): the final
   * state's face-up discard piles, which never shrink (discards are never
   * reshuffled into a deck). A non-zero player count on a former stall seed is
   * the proof that the full-side dead-end now resolves through the discard
   * rather than a pass.
   */
  readonly discards: Readonly<{ player: number; adversary: number }>;
  /**
   * Every **retire** action taken during the match, in play order, for both
   * sides (RISE-0MWKLL5IN007W3M1). Empty for a match the retire never fired in
   * — including every `'legacy-single'` match, whose historical batches predate
   * the action and stay byte-for-byte reproducible.
   */
  readonly retireRecords: readonly HarnessRetireRecord[];
  /**
   * How many times each side **retired** an own uncontested timeline stack —
   * one count per action, read off {@link HeadlessMatchSummary.retireRecords}.
   *
   * Deliberately separate from {@link HeadlessMatchSummary.discards}: the
   * discard piles the harness has always measured also hold hand discards and
   * face-off losers, so a pile length can never be re-read as a retire count
   * once the retire fires.
   */
  readonly retires: Readonly<{ player: number; adversary: number }>;
  /**
   * Every **moment** the adversary played, in play order
   * (RISE-0MWJHR520002TK0S). Empty for a match the moment rung never fired in.
   * The per-polarity fire split and the total fire count are folded off this
   * list, never re-derived from board state.
   */
  readonly momentPlays: readonly MomentPlayRecord[];
  /**
   * Every **moment** the player played, in play order (RISE-0MWJ74OJI001RR53).
   * Populated only when the harness is run with `playerMoments` on (the balance
   * sweep's moments arm); empty otherwise, so every committed figure-only batch
   * and the adversary-only moment measurement are unchanged.
   */
  readonly playerMomentPlays: readonly MomentPlayRecord[];
  /**
   * The search cost the adversary policy incurred on this match, or absent when
   * it took no searched decision (RISE-0MWO54L3Z008CRAN). The cadence report
   * folds this record into its payload's `searchCost` block, so the sweep's
   * nodes-per-decision, cap and mean/max are the harness's own counts.
   */
  readonly searchCost?: MatchSearchCostRecord;
}

/**
 * Whether every adversary slot holds a card — the case where the adversary has
 * no placement available (it then draws while a draw is legal and discards at
 * the hand cap, RISE-0MVLJDZ3H008G5VY AC1).
 */
function adversarySideFull(state: RisingState): boolean {
  return state.board.every((slot) => slot.adversary.length > 0);
}

// ── Player policy seam (RISE-0MW3N3JJL007L46P) ──────────────
//
// The harness's reference player used to be a single constructive policy. The
// policy is now a seam with three declared values, exactly as the card-stacking
// epic's Q1 decision records:
//
//   - `'strategic'` (default) — one per-turn choice over **every** legal play
//     (all hand subsets × all gate-legal slots, single- and multi-card), scored
//     with the declared term set below;
//   - `'legacy-single'` — today's constructive player, kept **only** so the
//     historical committed batches stay reproducible (the legacy-pin specs);
//   - `'stack-max'` — the largest legal play, deterministically — a declared
//     bracket, never a headline configuration.

/**
 * The reference player's placement policy.
 *
 * `'strategic'` is the default: a per-turn scoring choice over every legal play.
 * `'legacy-single'` is the pre-seam constructive player (earliest-dated card into
 * the lowest gate-legal player-free slot, one card per turn) retained for
 * historical reproduction. `'stack-max'` plays the largest legal stack and is a
 * declared bracket only.
 */
export type PlayerPolicy = 'strategic' | 'legacy-single' | 'stack-max';

/**
 * The declared weights of the strategic player's scorer — one named, documented,
 * individually overridable constant per term (RISE-0MW3N3JJL007L46P, parent
 * RISE-0MW3GUJUA000XKGB Q3).
 *
 * The weights live in the harness on purpose: the reference player is test
 * tooling, so **no weight is a shipped game rule** and nothing in `src/` reads
 * them. Every term adds with its own sign:
 *
 * `score = vpSwing + denial + claim + hold + supportDelta + tempo
 *          − ownLoss − handScarcity`
 *
 * where each term is multiplied by its weight here. Scale: one victory point is
 * the unit (`FACE_OFF_VP_PER_STRENGTH` — the rules' own VP-per-strength), so a
 * weight of `1` means "worth one VP".
 */
export interface StrategicPlayerWeights {
  /** VP won by the face-off the play triggers, minus VP conceded if it loses. */
  readonly vpSwing: number;
  /** Enemy stack value removed: base strength plus the support it lends its neighbours. */
  readonly denial: number;
  /** Own cards disposed by a modelled losing/tie resolution, at VP-per-strength. */
  readonly ownLoss: number;
  /** The play leaves the slot player-held where the player held nothing (progress). */
  readonly claim: number;
  /**
   * Durability of a held slot: a resulting stack the opponent cannot beat with a
   * single card. Published as `0` under `instantFaceOff` — a resolved contest
   * disposes of both sides, so nothing is held through it.
   */
  readonly hold: number;
  /** Change in the support the resulting stack lends its own neighbours. */
  readonly supportDelta: number;
  /** Cards placed per action: each extra card costs no extra action. */
  readonly tempo: number;
  /** Residual per-card cost: the hand refills only by spending an action to draw. */
  readonly handScarcity: number;
}

/**
 * The declared default weights of {@link StrategicPlayerWeights}.
 *
 * They are **declared, not tuned to produce hits**: no weight, branch or
 * tie-break references the AI's deep-stack threshold, the adversary's policy or
 * the sweep, so the player is trigger-agnostic (AC7). The sensitivity sweep is a
 * separate item (RISE-0MW3N3N95008SJ0O); every weight is overridable per match
 * through {@link HeadlessMatchOptions.playerWeights}.
 *
 * Rationale, one line each (the full prose lives in
 * `docs/card-stacking-design.md`):
 *
 * - `vpSwing: 1` — victory points are how a match is decided; the unit.
 * - `denial: 0.5` — removing enemy value is worth half its VP-equivalent: the
 *   stack's future source is gone, but no VP is banked.
 * - `ownLoss: 0.5` — the VP concession appears in `vpSwing` already; this is the
 *   half-weight residual cost of losing the cards themselves, charged only on a
 *   losing/tie outcome.
 * - `claim: 1` — taking an empty slot is one step towards wall coverage
 *   condition, worth a VP.
 * - `hold: 0.25` — a stack the opponent cannot beat with one card keeps its VP
 *   and support on the board, but a plausible human under-weights that
 *   forward-looking read, so it is a quarter of a VP (zero under
 *   `instantFaceOff`). Calibrated by RISE-0MW3GUBZA009EKRE (producer path B):
 *   the reference player is a plausible-human instrument, not a near-optimal
 *   solver. See `docs/balance/rising-sweep-250-label-decision.md`.
 * - `supportDelta: 0.5` — support never scores VP and caps at `+2`, so half a VP
 *   per point of support lent is the honest scale.
 * - `tempo: 0.5` — a play is one action however many cards it lays; each extra
 *   card is therefore action-cheap and worth half a VP of initiative.
 * - `handScarcity: 0.25` — cards are still finite and drawing costs an action, so
 *   each committed card carries a deliberately small (quarter-VP) residual cost,
 *   smaller than `tempo` so a batch play is never charged twice for the action.
 */
export const DEFAULT_STRATEGIC_PLAYER_WEIGHTS: Readonly<StrategicPlayerWeights> = {
  vpSwing: 1,
  denial: 0.5,
  ownLoss: 0.5,
  claim: 1,
  hold: 0.25,
  supportDelta: 0.5,
  tempo: 0.5,
  handScarcity: 0.25,
};

/** The scorer's per-term read-out for one candidate play. */
export interface StrategicPlayTerms {
  /** VP won by the face-off minus VP conceded (the rules' own step arithmetic). */
  readonly vpSwing: number;
  /** Enemy base strength removed plus the enemy support lost beside the slot. */
  readonly denial: number;
  /** Own base strength disposed by a modelled losing/tie resolution, at VP-per-strength. */
  readonly ownLoss: number;
  /** `1` when the play leaves the slot player-held where the player held nothing, else `0`. */
  readonly claim: number;
  /** `1` when the surviving stack cannot be beaten by one opponent card, else `0`. */
  readonly hold: number;
  /** Support the resulting stack lends its neighbours, after minus before. */
  readonly supportDelta: number;
  /** Cards committed beyond the first (`cardIds.length - 1`). */
  readonly tempo: number;
  /** Cards committed (`cardIds.length`). */
  readonly handScarcity: number;
}

/** One scored candidate play — the choice plus its term read-out. */
export interface ScoredPlayerPlay {
  /** The slot every card of the play lands in. */
  readonly slotIndex: number;
  /** The play's card ids, in hand order. */
  readonly cardIds: readonly string[];
  /** The play's hand positions, ascending (the final deterministic tie-break). */
  readonly handIndexes: readonly number[];
  /** The weighted score. */
  readonly score: number;
  /** The unweighted term values, so a caller can explain or re-weight a choice. */
  readonly terms: StrategicPlayTerms;
}

/**
 * Scores within this distance are treated as tied, so the documented
 * tie-breaks settle them rather than floating-point noise.
 */
const SCORE_TIE_EPSILON = 1e-9;

/**
 * Validate a caller-supplied policy and apply the default.
 *
 * An unknown value is rejected **loudly** (AC1): a typo must never silently
 * fall back to a different opponent, because the policy decides what every
 * measured figure describes.
 */
function resolvePlayerPolicy(policy: PlayerPolicy | undefined): PlayerPolicy {
  const value = policy ?? 'strategic';
  if (value !== 'strategic' && value !== 'legacy-single' && value !== 'stack-max') {
    throw new RangeError(
      `Unknown player policy "${String(value)}": expected 'strategic', 'legacy-single' or 'stack-max'.`,
    );
  }
  return value;
}

/** Merge a caller's partial weight override over the declared defaults. */
function resolvePlayerWeights(
  override: Partial<StrategicPlayerWeights> | undefined,
): Readonly<StrategicPlayerWeights> {
  return override === undefined
    ? DEFAULT_STRATEGIC_PLAYER_WEIGHTS
    : { ...DEFAULT_STRATEGIC_PLAYER_WEIGHTS, ...override };
}

/**
 * Options accepted by {@link runHeadlessMatch}.
 */
export interface HeadlessMatchOptions {
  /** Safety cap on loop iterations (guards a genuine deadlock). Default 2000. */
  readonly maxTurns?: number;
  /** Explicit spirit draw deck order (defaults to the seeded roster shuffle). */
  readonly drawDeck?: readonly string[];
  /** Explicit starting hand (defaults to the first hand of the deck). */
  readonly startingHand?: readonly string[];
  /** Explicit adversary gameplay order (defaults to the seeded shuffle). */
  readonly adversaryDeck?: readonly string[];
  /** Explicit adversary starting hand (defaults to the first hand of the deck). */
  readonly adversaryHand?: readonly string[];
  /**
   * Whether the harness composes the key-moment cards into both decks
   * (RISE-0MWR1A414003RSF3).
   *
   * Defaults to `false`: every committed headless baseline (cadence, evidence,
   * legacy, weight sensitivity) was measured on **figures-only** decks, so the
   * historical reproduction keeps those baselines byte-for-byte stable until the
   * balance sweep (RISE-0MWJ74OJI001RR53) re-baselines them **with** moments.
   * The interactive game composes the moments by default through
   * `createFreshSessionState`; a future moment-aware sweep opts in here.
   */
  readonly composeMoments?: boolean;
  /**
   * The progression mechanic to play (RISE-0MVM8CU5F00909WK).
   *
   * Defaults to the build-resolved mechanic (`getProgressionMechanic()`), so a
   * sweep measures the mechanic the build actually plays unless a caller asks
   * for the other one.
   */
  readonly mechanic?: ProgressionMechanic;
  /**
   * Overrides forwarded to every adversary-policy call the harness makes
   * (RISE-0MVRMIF0T008A72W, decision D4): the balance sweep retunes
   * {@link AdversaryTurnOptions.slotZeroContestWeight} to measure a candidate
   * slot-0 weight without touching the shipped constant. Left undefined the
   * policy's documented defaults apply, exactly as before.
   */
  readonly adversaryOptions?: AdversaryTurnOptions;
  /**
   * A measurement-only override for the VP the winner scores per point of
   * opposing base strength (RISE-0MWXFK94X0035KEA child 2). Omitted means the
   * shipped {@link FACE_OFF_VP_PER_STRENGTH}, so an ordinary match is
   * byte-identical.
   */
  readonly faceOffVpPerStrength?: number;
  /**
   * A measurement-only override for the mechanic's disposal policy
   * (RISE-0MWXFK94X0035KEA child 2). Omitted means the mechanic's shipped
   * policy; the retune sweep probes a candidate rule without shipping it.
   */
  readonly disposalPolicy?: FaceOffDisposalPolicy;
  /**
   * Whether the harness models the **retire** action for both sides
   * (RISE-0MWKLL5IN007W3M1, plan decision PD7). Defaults to on for the shipped
   * policies (`'strategic'` and the `'stack-max'` bracket) and off for
   * `'legacy-single'`, whose committed historical batches were measured before
   * the action existed and must stay byte-for-byte reproducible.
   *
   * `false` pins the rung off for **both** sides regardless of policy, which is
   * the documented reproduction pin for a committed payload recorded before
   * retire parity; `true` forces it on. The retire is only ever taken in the
   * branch where the side previously took the discard escape (no legal ordered
   * placement and no legal draw) and only when retiring an own uncontested stack
   * unblocks a hand card.
   */
  readonly retire?: boolean;
  /**
   * Whether the harness plays the draw-and-play two-step turn
   * (RISE-0MX1TETZA009I0AG). Defaults to `false`: every committed headless
   * baseline (cadence, evidence, legacy, weight sensitivity) was measured under
   * the legacy one-action turn, so the historical reproduction keeps those
   * baselines byte-for-byte stable until the two-step turn's cadence is
   * re-measured by the separate re-balancing item (the feature item leaves
   * match re-balancing out of scope). A future two-step sweep opts in here.
   */
  readonly drawAndPlay?: boolean;
  /**
   * Whether the harness models the turn-draw ruleset (RISE-0MXN5PCUM002CM9Y;
   * `VITE_RISING_TURN_DRAW`): every player turn opens with one automatic draw
   * when `canDraw` allows it, and the player may settle the turn through an
   * explicit **pass** (the pure `end-turn` transition).
   *
   * Defaults to `false`: every committed headless baseline (cadence, evidence,
   * legacy) was measured before the ruleset existed, so the historical
   * reproduction pins it off and keeps those figures byte-for-byte stable. The
   * turn-draw harness sweep opts in with `turnDraw: true`.
   */
  readonly turnDraw?: boolean;
  /**
   * An optional transcript recorder the harness drives exactly as the turn
   * controller does (RISE-0MVPWP59I0039SCW, parent AC5): a `progressiveFaceOff`
   * cascade records its `immediate-face-off` steps (which carry the support
   * read-out), and a match-ending resolution records the game end. Left
   * undefined the harness records no transcript, exactly as before.
   */
  readonly transcript?: TheRisingTranscriptRecorder;
  /**
   * An optional **save/load seam** applied to the settled state at the start of
   * every turn (RISE-0MVXY8MJB002LFJ8).
   *
   * The harness hands the state it is about to act on to the hook and continues
   * with whatever the hook returns, so a caller can round-trip a match through
   * the production persistence seam (`serializeRisingState` /
   * `deserializeRisingState`, or the versioned serializer) at a chosen turn —
   * the mid-match save/load check the attrition epic asks for — while the
   * harness keeps containing no persistence logic of its own. Left undefined
   * the state is used as-is, exactly as before.
   */
  readonly checkpoint?: (state: RisingState) => RisingState;
  /**
   * The reference player's placement policy (RISE-0MW3N3JJL007L46P).
   *
   * Defaults to `'strategic'`: on every placement turn the player scores every
   * legal play (all hand subsets × all gate-legal slots) and commits the best.
   * `'legacy-single'` is the pre-seam constructive player, retained so the
   * historical committed batches stay reproducible, and `'stack-max'` is the
   * declared largest-legal-stack bracket. Draw and discard stay on today's
   * resource rules under every policy — they are resource mechanics, not tactical
   * choices. An unknown value throws.
   */
  readonly playerPolicy?: PlayerPolicy;
  /**
   * Per-term overrides of the strategic player's weights
   * ({@link DEFAULT_STRATEGIC_PLAYER_WEIGHTS}). Omitted terms keep their declared
   * defaults; the override is ignored by the `'legacy-single'` and `'stack-max'`
   * policies, which do not score.
   */
  readonly playerWeights?: Partial<StrategicPlayerWeights>;
  /**
   * Whether the **reference player** plays key-moment cards (RISE-0MWJ74OJI001RR53).
   *
   * Defaults to `false`, so every committed cadence/balance batch and the
   * adversary-only moment measurement stay byte-for-byte reproducible and the
   * historical figure-only player is unchanged. When `true` — and the policy is
   * `'strategic'` — the player is dealt a composed moments stream by the caller
   * and, on its turn, plays the best strictly-improving moment as its single
   * action whenever it has no placement that wins its slot's VP (the same
   * win-first precedence the adversary's moment rung uses). The balance sweep
   * turns this on to measure what `-N` moments do to adversary figures.
   */
  readonly playerMoments?: boolean;
}

/**
 * The deterministic player decision for the next turn, mirroring the
 * adversary's `adversaryDecision`/`adversaryChoosePlacement`:
 *
 * - when the player's side of the board is **full**, the only progression is to
 *   **draw** — which hands the turn to the adversary (the real scene triggers
 *   the adversary round on every settled player action); at the hand cap even
 *   that is impossible, so the action is the **discard** escape
 *   (RISE-0MVLJDZ3H008G5VY AC1/AC2) — which frees a hand slot so the next turn
 *   can draw again — and only when the hand and the deck are both empty is the
 *   side genuinely out of cards;
 * - otherwise **draw** while the hand cannot yet fill the player's unfilled
 *   slots and a draw is legal (deck non-empty, hand below {@link HAND_CAP});
 * - otherwise **place**, when the active policy has at least one legal play.
 *
 * Draw and discard are **resource rules**, deliberately unchanged by the policy
 * seam: the strategic player chooses among placements, not between playing and
 * drawing (RISE-0MW3N3JJL007L46P / parent assumption). The placement probe is
 * therefore the policy's own: `'legacy-single'` asks
 * {@link hasOrderedLegalPlayerPlacement} (a gate-legal card in a player-free
 * slot), while the scoring and bracket policies pass their own candidate-existence
 * verdict in through `hasLegalPlacement`, because they may also reinforce a slot
 * the player already holds.
 *
 * Returns `'stuck'` only when the deck and the hand are both exhausted while
 * the player still has an unfilled slot, or the side is full with an empty hand
 * and an empty deck — a genuine "draw deck runs out" end (the confirmed rule),
 * not a stall.
 *
 * **Discard, never pass (RISE-0MVLJDZ3H008G5VY, AC1/AC2).** The pre-change
 * harness returned `'pass'` when the player's side was full (no legal
 * placement) *and* no draw was legal (hand at {@link HAND_CAP} with cards left
 * in the deck) — a genuine dead-end the pass masked. The discard action
 * replaces it: a full side at the cap always has the discard escape, so the
 * harness never fudges a turn and the masked-stall counter stays at zero.
 *
 * **Tableau carry-over (RISE-0MVKU0XAY0082QO6).** Since the 300-year step cap
 * (RISE-0MVKU0ULC004MH6X) matches last three or more boards, the death sweep
 * leaves surviving cards on the board, so a side can still be full when the
 * next round starts. The player then has no placement; drawing is the pass and
 * at the hand cap the discard is the escape. Without it the harness reported a
 * false "deck exhaustion" (8/1,000 matches, hand at cap with 56 cards left in
 * the deck).
 */
function playerDecision(
  state: RisingState,
  hasLegalPlacement: boolean = hasOrderedLegalPlayerPlacement(state),
  retireSlot: { readonly slotIndex: number } | null = null,
): 'draw' | 'place' | 'discard' | 'retire' | 'stuck' {
  const unfilled = state.board.filter((slot) => slot.player.length === 0).length;
  const canDraw = state.drawDeck.length > 0 && state.hand.length < HAND_CAP;

  if (unfilled === 0) {
    // The side is full: drawing is a legal action that hands the round to the
    // adversary; at the hand cap the discard escape replaces the old pass
    // (RISE-0MVLJDZ3H008G5VY AC1). An empty hand with an empty deck is the
    // confirmed "draw deck runs out" end. When the policy reports an
    // unblocking own-stack retire, it takes that instead of the discard
    // (RISE-0MWKLL5IN007W3M1, PD7).
    if (canDraw) {
      return 'draw';
    }
    if (state.hand.length === 0) {
      return 'stuck';
    }
    return retireSlot !== null ? 'retire' : 'discard';
  }
  if (state.hand.length === 0) {
    return canDraw ? 'draw' : 'stuck';
  }
  // Ordered placement (RISE-0MVLJDVY600636W9 AC4): the harness only plays an
  // ordered-legal slot — an out-of-order placement is never used as a
  // workaround, so a blocked hand draws while a draw is legal...
  if (hasLegalPlacement) {
    if (canDraw && state.hand.length < unfilled) {
      return 'draw';
    }
    return 'place';
  }
  if (canDraw) {
    return 'draw';
  }
  // ...and otherwise takes the game's own escape (the turn is
  // draw-or-play-or-discard, RISE-0MVLFNI8I004PK1B AC3): discarding frees a
  // hand slot so the next turn may draw again instead of wedging the match,
  // while retiring an own uncontested stack that **unblocks** the blocked hand
  // is the symmetric timeline escape the adversary already takes
  // (RISE-0MWKLL5IN007W3M1, PD7) — same branch, same unblocking rule, the
  // retire only where the discard used to be.
  // A hand that is somehow empty here (no cards to play, draw or discard) can
  // only mean the deck ran out — the confirmed "draw deck runs out" end.
  if (state.hand.length === 0) {
    return 'stuck';
  }
  return retireSlot !== null ? 'retire' : 'discard';
}

/**
 * The harness's explicit player **pass** action (RISE-0MXN5PCUM002CM9Y AC1):
 * settle the current turn through the pure `end-turn` transition.
 *
 * Under the turn-draw ruleset the player can decline to act; the pass changes
 * only `phase` (back to `idle`) and `turn` (plus one), so it is one undo step
 * — the same `end-turn` transition the controller's `EndTurnCommand` wraps.
 * A rejected pass returns the input state and the rules' own refusal, exactly
 * like {@link playHandCards}.
 */
export function passPlayerTurn(state: RisingState): TransitionResult {
  return transition(state, { type: 'end-turn' });
}

/**
 * The deterministic player decision under the turn-draw ruleset
 * (RISE-0MXN5PCUM002CM9Y; `VITE_RISING_TURN_DRAW`), called **after** the
 * automatic turn-start draw.
 *
 * The ruleset replaces the legacy "draw instead of acting" rung — the turn
 * already drew once when `canDraw` allowed it — with act-or-pass:
 *
 * - a gate-legal placement is played immediately (the placement probe is the
 *   policy's own, exactly as {@link playerDecision} receives it);
 * - an unblocking own-stack retire is taken when the policy models retire;
 * - otherwise the player **passes** while the next turn's automatic draw is
 *   still available (hand below the cap, deck non-empty), keeping the held
 *   cards instead of burning one to the discard pile;
 * - at the hand cap or with an empty deck a pass would leave the hand and deck
 *   unchanged, so the player takes the discard escape instead — the discard
 *   opens a hand slot for the next automatic draw, and with an empty deck it
 *   drains the hand to the immobility end;
 * - an empty hand with an empty deck has no action left: the pass is legal from
 *   `idle` under the flag (the general pass) and the progressive end check
 *   settles the match as a rule-driven `deck-exhausted` end — never a `stuck`
 *   outcome and never a masked stall.
 */
function turnDrawPlayerDecision(
  state: RisingState,
  hasLegalPlacement: boolean = hasOrderedLegalPlayerPlacement(state),
  retireSlot: { readonly slotIndex: number } | null = null,
): 'place' | 'discard' | 'retire' | 'pass' {
  if (hasLegalPlacement) {
    return 'place';
  }
  if (retireSlot !== null) {
    return 'retire';
  }
  if (canDraw(state.hand, state.drawDeck).legal) {
    return 'pass';
  }
  if (state.hand.length > 0) {
    return 'discard';
  }
  return 'pass';
}

/**
 * Whether a player hand spirit may legally be placed at `slotIndex`, decided by
 * the **same** placement gate the rules layer, the state machine and the AI use
 * ({@link evaluatePlacementGate}, RISE-0MVPAAGM3008OJAB).
 *
 * The harness must never play a placement the `adversary-play`/`play-spirit`
 * transitions would reject, and it must never withhold a legal one: a slot the
 * adversary already holds is a **face-off** gated by coexistence alone — so the
 * harness plays a contemporary contest even when the combined timeline would
 * read out of order (the accepted trade-off) — while an **empty** slot keeps
 * the shared non-decreasing death-year order.
 */
function playerPlacementLegal(
  state: RisingState,
  board: LoopBoard,
  spiritId: string,
  slotIndex: number,
): boolean {
  const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
  if (!spirit) {
    return true;
  }
  const adversaryId = topOfStack(state.board, slotIndex, 'adversary')?.adversaryId;
  const opposing = adversaryId
    ? ADVERSARIES.find((candidate) => candidate.id === adversaryId) ?? null
    : null;
  return evaluatePlacementGate({
    board,
    slotIndex,
    candidate: spirit,
    contested: adversaryId !== undefined,
    ownOccupied: stackDepth(state.board, slotIndex, 'player') > 0,
    opposing,
  }).legal;
}

/**
 * Whether any hand card has a gate-legal slot on the player's own row
 * (RISE-0MVLJDVY600636W9 AC4; contested-vs-empty split
 * RISE-0MVPAAGM3008OJAB). A card outside the roster cannot be gate-checked and
 * is treated as placeable.
 */
function hasOrderedLegalPlayerPlacement(state: RisingState): boolean {
  const board = stateBoardToLoopBoard(state);
  const freeSlots: number[] = [];
  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    if (state.board[slot]?.player.length === 0) {
      freeSlots.push(slot);
    }
  }
  for (const spiritId of state.hand) {
    // A moment is not a placement candidate: it plays onto an on-board figure,
    // never into a slot (RISE-0MWJ74OJI001RR53).
    if (isMomentId(spiritId)) {
      continue;
    }
    const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
    if (!spirit) {
      return true;
    }
    for (const slotIndex of freeSlots) {
      if (playerPlacementLegal(state, board, spiritId, slotIndex)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * The deterministic player retire chooser — the player-side mirror of the
 * adversary's `adversaryChooseRetire` (RISE-0MWKLL5IN007W3M1, plan decision
 * PD7).
 *
 * Answers “which of the player's own timeline stacks, when retired, makes a hand
 * card legally placeable?” with the **same unblocking rule** the adversary uses:
 * the walk is over the player's own **uncontested** stacks in ascending slot
 * order, the shared legality seam ({@link retireRejection}) refuses a contested
 * slot and an empty one, and each candidate is simulated with the **whole**
 * stack removed before the board is re-tested with
 * {@link hasOrderedLegalPlayerPlacement}.
 *
 * Returns `null` when the current board already has a legal ordered placement
 * (the placement branch owns the turn then), when the hand is empty, or when no
 * own uncontested stack would unblock one — so the proxy only ever retires where
 * it used to **discard** (no legal ordered placement and no legal draw). Never
 * consulted by `'legacy-single'`, whose historical batches must stay
 * byte-for-byte reproducible.
 */
export function playerChooseRetire(
  state: RisingState,
): { readonly slotIndex: number } | null {
  if (state.hand.length === 0) {
    return null;
  }
  if (hasOrderedLegalPlayerPlacement(state)) {
    return null;
  }
  for (let slotIndex = 0; slotIndex < BOARD_SLOT_COUNT; slotIndex += 1) {
    if (retireRejection(state.board, slotIndex, 'player') !== null) {
      continue;
    }
    const board = state.board.map((slot, index) =>
      index === slotIndex ? { ...slot, player: [] } : slot,
    );
    if (hasOrderedLegalPlayerPlacement({ ...state, board })) {
      return { slotIndex };
    }
  }
  return null;
}

/**
 * The highest-priority (card, free slot) player placement the shared placement
 * gate accepts, or `null` when no hand card has a legal slot
 * (RISE-0MVLJDVY600636W9 AC4 — the harness plays by the same gate the player
 * gate and the transition enforce, RISE-0MVPAAGM3008OJAB).
 *
 * The strategy is deliberately constructive: it plays the **earliest-dated**
 * card into the **lowest** gate-legal free slot (ties broken by strength, then
 * hand order), so the harness builds the player's row left → right instead of
 * jamming its strongest (and often latest-dated) card into slot 0. A contested
 * slot is gate-legal on coexistence alone, so the harness will contest one even
 * when that leaves the timeline non-monotonic; an empty slot keeps the ordered
 * rule. When nothing is legal the caller records a genuine dead-end.
 */
function playerOrderedChoice(state: RisingState): { spiritId: string; slotIndex: number } | null {
  const board = stateBoardToLoopBoard(state);
  const freeSlots: number[] = [];
  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    if (state.board[slot]?.player.length === 0) {
      freeSlots.push(slot);
    }
  }
  const hand = state.hand
    .filter((spiritId) => !isMomentId(spiritId))
    .map((spiritId, handIndex) => {
      const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
      return {
        spiritId,
        handIndex,
        strength: spirit?.strength ?? 0,
        year: spirit ? deathYear(spirit) : null,
      };
    })
    .sort(
      (a, b) =>
        (a.year ?? Number.POSITIVE_INFINITY) - (b.year ?? Number.POSITIVE_INFINITY)
        || b.strength - a.strength
        || a.handIndex - b.handIndex,
    );
  for (const card of hand) {
    for (const slotIndex of freeSlots) {
      if (playerPlacementLegal(state, board, card.spiritId, slotIndex)) {
        return { spiritId: card.spiritId, slotIndex };
      }
    }
  }
  return null;
}

/**
 * The deterministic player discard choice: the **lowest-strength** hand card,
 * ties broken by hand order — mirroring the adversary policy's discard choice
 * so both sides leave the same kind of state behind (RISE-0MVLJFNI8004PK1B).
 */
function playerDiscardChoice(state: RisingState): string {
  let bestId = state.hand[0]!;
  let bestStrength = Number.POSITIVE_INFINITY;
  for (const spiritId of state.hand) {
    const strength = ROSTER.spirits.find((spirit) => spirit.id === spiritId)?.strength ?? 0;
    if (strength < bestStrength) {
      bestId = spiritId;
      bestStrength = strength;
    }
  }
  return bestId;
}

/** Build a committed placement record for a hand spirit. */
function placementFor(spiritId: string): SpiritPlacement {
  const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
  return {
    spiritId,
    eraId: spirit?.eraId ?? '',
    year: spirit?.dateRange.from ?? 0,
  };
}

/**
 * Play a whole one-slot play through the public `place-spirit` transition.
 *
 * A play (RISE-0MVSRUDCV0061WH0) is one card or several hand cards laid into
 * the **same** slot; it costs the turn's single action and applies atomically,
 * so a batch either moves every card or leaves the board and hand untouched
 * (RISE-0MVSRUDCV0061WH0). The harness uses this one entry point for a player
 * play, exactly as the turn controller and later stacking slices do, so a
 * stacked board is exercised through the same path as an ordinary placement.
 *
 * @param state     The state the play is made in.
 * @param slotIndex The single slot every card of the play lands in.
 * @param spiritIds The play's card ids, in play order.
 * @returns The transition result (a rejection returns the input state).
 */
export function playHandCards(
  state: RisingState,
  slotIndex: number,
  spiritIds: readonly string[],
): TransitionResult {
  return transition(state, {
    type: 'place-spirit',
    placements: spiritIds.map((spiritId) => ({ slotIndex, placement: placementFor(spiritId) })),
  });
}

// ── Strategic reference player (RISE-0MW3N3JJL007L46P) ──────
//
// Candidates come from the rules' own enumeration (`enumerateHandPlays`) and
// are filtered by the same single placement gate every other consumer uses —
// the harness has no legality logic of its own. Each surviving candidate is
// committed through the public `place-spirit` batch transition (`playHandCards`)
// and resolved through `resolveImmediateFaceOffs`, so the score is built from the
// rules' arithmetic rather than a re-derivation.

/**
 * Whether a **play** (one or more hand cards into one slot) is accepted by the
 * shared placement gate on the player's side.
 *
 * The gate call mirrors the adversary's `isPlayGateLegal`: the slot's own player
 * stack is passed as `ownMembers` (stacking is gated by the same coexistence
 * rule), the adversary's top card is the opposing figure when the slot is
 * contested, and the play's remaining cards travel as `playmates` so the whole
 * play is validated as one atomic action. A hand card outside the roster has no
 * known dates and is treated as placeable, exactly as the legacy escape does.
 */
function playerPlayGateLegal(
  state: RisingState,
  board: LoopBoard,
  slotIndex: number,
  cardIds: readonly string[],
): boolean {
  const play: Spirit[] = [];
  for (const cardId of cardIds) {
    const spirit = ROSTER.spirits.find((candidate) => candidate.id === cardId);
    if (!spirit) {
      return true;
    }
    play.push(spirit);
  }
  if (play.length === 0) {
    return false;
  }
  const ownMembers = stackMembers(state.board, slotIndex, 'player')
    .map((member) => ROSTER.spirits.find((candidate) => candidate.id === member.spiritId))
    .filter((member): member is Spirit => member !== undefined);
  const adversaryId = topOfStack(state.board, slotIndex, 'adversary')?.adversaryId;
  const opposing = adversaryId
    ? ADVERSARIES.find((candidate) => candidate.id === adversaryId) ?? null
    : null;
  return evaluatePlacementGate({
    board,
    slotIndex,
    candidate: play[0]!,
    contested: adversaryId !== undefined,
    ownOccupied: stackDepth(state.board, slotIndex, 'player') > 0,
    opposing,
    playmates: play.slice(1),
    ownMembers,
  }).legal;
}

/**
 * Every gate-legal play the player may commit, in the enumeration's total order
 * (slot by slot, then increasing size, then hand order).
 *
 * A play is a non-empty hand subset into a single slot ({@link HandPlay}); the
 * candidate space is bounded by the hand cap, so a full hand offers at most
 * 31 subsets × 5 slots = 155 candidates before the gate filters them.
 */
function playerPlayCandidates(state: RisingState): readonly HandPlay[] {
  const board = stateBoardToLoopBoard(state);
  return enumerateHandPlays(state.hand)
    // A moment is never a placement: it plays onto an on-board figure as the
    // turn's single action, so exclude any play that would treat a moment id as
    // a figure (RISE-0MWJ74OJI001RR53).
    .filter((play) => play.cardIds.every((cardId) => !isMomentId(cardId)))
    .filter((play) =>
      playerPlayGateLegal(state, board, play.slotIndex, play.cardIds),
    );
}

/** `Σ` base strength of a side's stack at a slot, read off the rules' board. */
function boardStackStrength(board: LoopBoard, side: BoardSide, slotIndex: number): number {
  return board.cards
    .filter((card) => card.side === side && card.slotIndex === slotIndex)
    .reduce((total, card) => total + card.strength, 0);
}

/**
 * Whether `hand` still has **any** play the shared gate accepts on `board`.
 *
 * Used by the `claim` term: a claim that leaves the player with no legal follow
 * up does not progress towards wall coverage, it is the end condition (the
 * confirmed rule ends the match for the side that is at the hand cap with no
 * legal placement). Every free slot and every own stack is probed with a single
 * card through {@link playerPlayGateLegal}, so the answer comes from the same
 * gate a real play would have to pass.
 */
function handHasLegalPlay(
  state: RisingState,
  board: LoopBoard,
  hand: readonly string[],
): boolean {
  if (hand.length === 0) {
    return false;
  }
  for (let slotIndex = 0; slotIndex < BOARD_SLOT_COUNT; slotIndex += 1) {
    for (const cardId of hand) {
      if (playerPlayGateLegal(state, board, slotIndex, [cardId])) {
        return true;
      }
    }
  }
  return false;
}

/**
 * The support bonus the stack at `slotIndex` lends its own neighbours, before or
 * after, read through the rules' own support helper ({@link evaluateSupportBonus}).
 *
 * Both neighbouring champions are summed; the value is used **as a difference**,
 * so unrelated helpers cancel and the change is the marginal support the played
 * stack contributes (cap effects included, exactly as the face-off arithmetic
 * applies them).
 */
function lentSupport(board: LoopBoard, side: BoardSide, slotIndex: number): number {
  let total = 0;
  for (const neighbour of [slotIndex - 1, slotIndex + 1]) {
    if (neighbour < 0 || neighbour >= BOARD_SLOT_COUNT) {
      continue;
    }
    total += evaluateSupportBonus(board, side, neighbour).bonus;
  }
  return total;
}

/**
 * Score one gate-legal candidate play.
 *
 * The arithmetic is the rules' own wherever the rules have an answer:
 *
 * - the play is committed through {@link playHandCards} (the public batch
 *   transition), so an accepted candidate is exactly what the game will do;
 * - wins, losses and removals come from one {@link resolveImmediateFaceOffs}
 *   call on the post-play board (the same call the match loop makes), which is
 *   why `vpSwing`, `ownLoss`, `denial` and `claim` cannot disagree with the
 *   resolver;
 * - support (both the lost enemy support in `denial` and `supportDelta`) comes
 *   from {@link evaluateSupportBonus};
 * - VP-per-strength comes from {@link FACE_OFF_VP_PER_STRENGTH} and the
 *   opponent bound from the content's own declared maximum
 *   ({@link MAX_ADVERSARY_STRENGTH});
 * - `hold` is discounted to `0` under `instantFaceOff`, because a resolved
 *   contest disposes of **both** sides (the winner to the bottom of its deck), so
 *   no stack survives to be held.
 *
 * Returns `null` when the transition rejects the candidate — the gate should
 * have refused it, so the candidate is simply not offered (a gate-rejected play
 * is never chosen).
 */
export function scorePlayerPlay(
  state: RisingState,
  play: HandPlay,
  weights: Readonly<StrategicPlayerWeights> = DEFAULT_STRATEGIC_PLAYER_WEIGHTS,
  resolutionOptions: {
    readonly faceOffVpPerStrength?: number;
    readonly disposalPolicy?: FaceOffDisposalPolicy;
  } = {},
): ScoredPlayerPlay | null {
  const placed = playHandCards(state, play.slotIndex, play.cardIds);
  if (!placed.result.legal) {
    return null;
  }
  const boardBefore = stateBoardToLoopBoard(state);
  const boardPlaced = stateBoardToLoopBoard(placed.state);
  const resolution = resolveImmediateFaceOffs(
    boardPlaced,
    { side: 'player', slotIndex: play.slotIndex },
    { seed: state.seed, ...resolutionOptions },
  );
  const boardAfter = resolution.board;

  // VP won minus VP conceded, straight from the resolver's per-step awards.
  const vpSwing = resolution.playerVpGained - resolution.adversaryVpGained;

  // Own cards disposed by a modelled losing/tie resolution, at VP-per-strength —
  // conditional on that outcome, never a flat charge on every card.
  let ownLoss = 0;
  let denialStrength = 0;
  for (const step of resolution.steps) {
    const adversaryRemoved = step.adversaryMembers
      .filter((member) => step.removedCardIds.includes(member.cardId))
      .reduce((total, member) => total + member.strength, 0);
    denialStrength += adversaryRemoved;
    if (step.loser === 'player' || step.tie) {
      ownLoss += step.playerMembers
        .filter((member) => step.removedCardIds.includes(member.cardId))
        .reduce((total, member) => total + member.strength, 0);
    }
  }
  ownLoss *= resolutionOptions.faceOffVpPerStrength ?? FACE_OFF_VP_PER_STRENGTH;
  // Enemy stack value = its removed base strength plus the support it no longer
  // lends its neighbours (a marginal read-out, so the cap is honoured).
  const denial =
    (denialStrength + (lentSupport(boardBefore, 'adversary', play.slotIndex)
      - lentSupport(boardAfter, 'adversary', play.slotIndex))) *
    (resolutionOptions.faceOffVpPerStrength ?? FACE_OFF_VP_PER_STRENGTH);

  const playerHeldBefore = boardStackStrength(boardBefore, 'player', play.slotIndex) > 0;
  const playerHeldAfter = boardStackStrength(boardAfter, 'player', play.slotIndex) > 0;
  // Claim = the slot is newly player-held **and** the claim leaves the row
  // playable. Filling a slot with a card that lifts the stack's timeline year
  // above the rest of the hand is not progress towards wall coverage: it is
  // the end condition for the player (at the hand cap, with no legal placement),
  // so the term is withheld exactly then and the play ranks below one that keeps
  // the row extendable.
  const remainingHand = state.hand.filter((cardId) => !play.cardIds.includes(cardId));
  const claim =
    !playerHeldBefore
    && playerHeldAfter
    && (remainingHand.length === 0
      || handHasLegalPlay(
        {
          ...placed.state,
          board: loopBoardToStateBoard(boardAfter, placed.state.board),
        },
        boardAfter,
        remainingHand,
      ))
      ? 1
      : 0;

  // Durability: the surviving stack's face-off total (base + support) against a
  // roster-bounded single card (the strongest admissible adversary champion
  // plus a fixed opponent-support allowance). Zero under `instantFaceOff`,
  // where nothing holds.
  const playerTotalAfter =
    boardStackStrength(boardAfter, 'player', play.slotIndex)
    + evaluateSupportBonus(boardAfter, 'player', play.slotIndex).bonus;
  const unbeatableByOneCard =
    playerHeldAfter
    && playerTotalAfter > MAX_ADVERSARY_STRENGTH + OPPONENT_SUPPORT_ALLOWANCE;
  const disposalPolicy =
    resolutionOptions.disposalPolicy
    ?? (getProgressionMechanic() === 'instantFaceOff' ? 'winner-deck' : 'winner-stays');
  const hold = disposalPolicy !== 'winner-stays' || !unbeatableByOneCard ? 0 : 1;

  const supportDelta =
    lentSupport(boardAfter, 'player', play.slotIndex)
    - lentSupport(boardBefore, 'player', play.slotIndex);

  const tempo = play.cardIds.length - 1;
  const handScarcity = play.cardIds.length;

  const score =
    vpSwing * weights.vpSwing
    + denial * weights.denial
    + claim * weights.claim
    + hold * weights.hold
    + supportDelta * weights.supportDelta
    + tempo * weights.tempo
    - ownLoss * weights.ownLoss
    - handScarcity * weights.handScarcity;

  return {
    slotIndex: play.slotIndex,
    cardIds: play.cardIds,
    handIndexes: play.handIndexes,
    score,
    terms: { vpSwing, denial, ownLoss, claim, hold, supportDelta, tempo, handScarcity },
  };
}

/**
 * The documented deterministic tie-break between equal-scoring candidates:
 * **fewer cards committed**, then **lowest slot index**, then **hand order**
 * (lexicographic hand positions).
 */
function compareStrategicPlays(a: ScoredPlayerPlay, b: ScoredPlayerPlay): number {
  const difference = b.score - a.score;
  if (Math.abs(difference) > SCORE_TIE_EPSILON) {
    return difference;
  }
  if (a.cardIds.length !== b.cardIds.length) {
    return a.cardIds.length - b.cardIds.length;
  }
  if (a.slotIndex !== b.slotIndex) {
    return a.slotIndex - b.slotIndex;
  }
  for (let index = 0; index < a.handIndexes.length; index += 1) {
    const left = a.handIndexes[index] ?? Number.POSITIVE_INFINITY;
    const right = b.handIndexes[index] ?? Number.POSITIVE_INFINITY;
    if (left !== right) {
      return left - right;
    }
  }
  return 0;
}

/**
 * The strategic player's per-turn choice: the highest-scoring gate-legal play,
 * ties broken by fewer cards, lowest slot, then hand order.
 *
 * Exactly the candidate space {@link playerPlayCandidates} offers — every hand
 * subset × every gate-legal slot, single- and multi-card — scored by
 * {@link scorePlayerPlay}. Returns `null` when no legal play exists, which is
 * the caller's dead-end signal (the same one the legacy policy reports).
 *
 * The choice is **trigger-agnostic** (AC7): it reads the board, the hand, the
 * gate, the resolver and the declared weights, and never the AI's deep-stack
 * threshold, the adversary's policy options or the sweep.
 */
export function strategicPlayerChoice(
  state: RisingState,
  weights: Readonly<StrategicPlayerWeights> = DEFAULT_STRATEGIC_PLAYER_WEIGHTS,
  resolutionOptions: {
    readonly faceOffVpPerStrength?: number;
    readonly disposalPolicy?: FaceOffDisposalPolicy;
  } = {},
): ScoredPlayerPlay | null {
  let best: ScoredPlayerPlay | null = null;
  for (const play of playerPlayCandidates(state)) {
    const scored = scorePlayerPlay(state, play, weights, resolutionOptions);
    if (scored === null) {
      continue;
    }
    if (best === null || compareStrategicPlays(scored, best) < 0) {
      best = scored;
    }
  }
  return best;
}

/**
 * The declared `'stack-max'` bracket: the **largest** gate-legal play, ties
 * broken by lowest slot index then hand order.
 *
 * A bracket only — it exists so a report can bound what stacking could do when a
 * mechanic's strategic play forms no deep stack, never as a headline
 * configuration. Deterministic by construction.
 */
export function stackMaxPlayerChoice(state: RisingState): HandPlay | null {
  let best: HandPlay | null = null;
  for (const play of playerPlayCandidates(state)) {
    if (best === null || play.cardIds.length > best.cardIds.length) {
      best = play;
    }
  }
  return best;
}

// ── Reference player moment policy (RISE-0MWJ74OJI001RR53) ──

/** One moment the reference player can play, priced from the player's side. */
export interface PlayerMomentChoice {
  readonly momentId: string;
  readonly targetFigureId: string;
  readonly polarity: MomentPolarity;
  readonly signedValue: number;
  readonly slotIndex: number;
  readonly targetSide: MomentSide;
  readonly net: number;
}

/** Player-perspective verdict rank: a win `2`, a tie `1`, a loss / uncontested `0`. */
function playerVerdictRank(outcome: 'player' | 'adversary' | 'tie' | null): number {
  if (outcome === 'player') {
    return 2;
  }
  if (outcome === 'tie') {
    return 1;
  }
  return 0;
}

/** The resolved totals and verdict at one slot, read the way the resolver reads them. */
function playerMomentSlotTotals(
  board: LoopBoard,
  slotIndex: number,
): { playerTotal: number; adversaryTotal: number; outcome: 'player' | 'adversary' | 'tie' | null } {
  const playerCards = board.cards.filter(
    (card) => card.side === 'player' && card.slotIndex === slotIndex,
  );
  const adversaryCards = board.cards.filter(
    (card) => card.side === 'adversary' && card.slotIndex === slotIndex,
  );
  const playerTotal =
    playerCards.reduce((total, card) => total + card.strength, 0)
    + evaluateSupportBonus(board, 'player', slotIndex).bonus;
  const adversaryTotal =
    adversaryCards.reduce((total, card) => total + card.strength, 0)
    + evaluateSupportBonus(board, 'adversary', slotIndex).bonus;
  const outcome =
    playerCards.length === 0
      ? null
      : adversaryTotal > playerTotal
        ? 'adversary'
        : adversaryTotal < playerTotal
          ? 'player'
          : 'tie';
  return { playerTotal, adversaryTotal, outcome };
}

/**
 * Price one hypothetical **player** moment play — the player-perspective mirror
 * of the adversary's `scoreMomentPlay` (RISE-0MWJ74OJI001RR53).
 *
 * The score is `2 × verdictSteps + marginDelta + denial`, all read from the
 * player's side: a verdict flip toward the player, the movement in the player's
 * margin across the slot, and the adversary base strength a two-person `-N`
 * reduction shaves. The moment must be in the player's hand, resolve through
 * `momentDeck`, target one of its own participants already on the board (either
 * side) and carry no existing moment (the one-per-figure cap). Pure and
 * deterministic; returns `null` for an illegal candidate.
 */
export function scorePlayerMoment(
  state: RisingState,
  momentId: string,
  targetFigureId: string,
  momentDeck: MomentDeck = MOMENT_CARDS,
): PlayerMomentChoice | null {
  if (!state.hand.includes(momentId) || !isMomentId(momentId)) {
    return null;
  }
  const moment = findMomentById(momentId, momentDeck);
  if (moment === undefined) {
    return null;
  }
  let target:
    | { readonly slotIndex: number; readonly side: 'player' | 'adversary'; readonly momentId?: string }
    | null = null;
  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    const spirit = stackMembers(state.board, slot, 'player').find(
      (member) => member.spiritId === targetFigureId,
    );
    if (spirit) {
      target = { slotIndex: slot, side: 'player', momentId: spirit.momentId };
      break;
    }
    const adversary = stackMembers(state.board, slot, 'adversary').find(
      (member) => member.adversaryId === targetFigureId,
    );
    if (adversary) {
      target = { slotIndex: slot, side: 'adversary', momentId: adversary.momentId };
      break;
    }
  }
  if (target === null) {
    return null;
  }
  if (!moment.figures.includes(targetFigureId)) {
    return null;
  }
  if (target.momentId !== undefined) {
    return null;
  }
  const resolvedTarget = target;
  const targetSide: MomentSide = resolvedTarget.side === 'player' ? 'spirit' : 'adversary';
  const signedValue = momentSignedValueForCard(moment, targetSide);
  const board = stateBoardToLoopBoard(state, undefined, undefined, momentDeck);
  const targetCard = board.cards.find(
    (card) => card.cardId === targetFigureId && card.slotIndex === resolvedTarget.slotIndex,
  );
  if (targetCard === undefined) {
    return null;
  }
  const before = playerMomentSlotTotals(board, resolvedTarget.slotIndex);
  const removedFigure = targetCard.strength + signedValue <= 0;
  const delta = removedFigure ? -targetCard.strength : signedValue;
  const afterPlayerTotal = before.playerTotal + (resolvedTarget.side === 'player' ? delta : 0);
  const afterAdversaryTotal = before.adversaryTotal + (resolvedTarget.side === 'adversary' ? delta : 0);
  const playerCount =
    board.cards.filter((card) => card.side === 'player' && card.slotIndex === resolvedTarget.slotIndex).length
    - (removedFigure && resolvedTarget.side === 'player' ? 1 : 0);
  const adversaryCount =
    board.cards.filter((card) => card.side === 'adversary' && card.slotIndex === resolvedTarget.slotIndex).length
    - (removedFigure && resolvedTarget.side === 'adversary' ? 1 : 0);
  const afterOutcome: 'player' | 'adversary' | 'tie' | null =
    playerCount === 0
      ? (adversaryCount === 0 ? null : 'adversary')
      : adversaryCount === 0
        ? 'player'
        : afterAdversaryTotal > afterPlayerTotal
          ? 'adversary'
          : afterAdversaryTotal < afterPlayerTotal
            ? 'player'
            : 'tie';
  const verdictSteps = Math.max(
    0,
    playerVerdictRank(afterOutcome) - playerVerdictRank(before.outcome),
  );
  const marginDelta =
    afterPlayerTotal - afterAdversaryTotal - (before.playerTotal - before.adversaryTotal);
  const denial = Math.max(0, -signedValue);
  const net = 2 * verdictSteps + marginDelta + denial;
  return {
    momentId,
    targetFigureId,
    polarity: moment.polarity,
    signedValue,
    slotIndex: resolvedTarget.slotIndex,
    targetSide,
    net,
  };
}

/** `a` vs `b` for the player-moment tie-break key (descending net, then the rest). */
function comparePlayerMomentKey(a: readonly number[], b: readonly number[]): number {
  for (let index = 0; index < a.length; index += 1) {
    if (a[index]! !== b[index]!) {
      return a[index]! - b[index]!;
    }
  }
  return 0;
}

/**
 * The best strictly-improving moment the reference player can play, or `null`.
 *
 * Enumerates every held moment crossed with each of its own participant figures
 * already on the board that carries no moment, prices each with
 * {@link scorePlayerMoment}, and returns the best play with `net > 0` (a
 * strictly player-favouring moment). Deterministic: highest net, then earliest
 * hand position, then lowest slot, then the moment's own figure order. The
 * harness plays it only when no placement wins the slot's VP (win-first), so a
 * winning placement is never passed over for a moment.
 */
export function playerChooseMoment(
  state: RisingState,
  momentDeck: MomentDeck = MOMENT_CARDS,
): PlayerMomentChoice | null {
  const momentIds = state.hand.filter((id) => isMomentId(id));
  if (momentIds.length === 0) {
    return null;
  }
  let best: PlayerMomentChoice | null = null;
  let bestKey: readonly number[] | null = null;
  momentIds.forEach((momentId, handIndex) => {
    const moment = findMomentById(momentId, momentDeck);
    if (moment === undefined) {
      return;
    }
    moment.figures.forEach((figureId, figureIndex) => {
      const choice = scorePlayerMoment(state, momentId, figureId, momentDeck);
      if (choice === null || choice.net <= 0) {
        return;
      }
      const key = [choice.net, -handIndex, -choice.slotIndex, -figureIndex];
      if (best === null || bestKey === null || comparePlayerMomentKey(key, bestKey) > 0) {
        best = choice;
        bestKey = key;
      }
    });
  });
  return best;
}

/** Copy one immediate `ImmediateFaceOffStep` into the harness's shared record shape. */
function recordImmediateFaceOff(step: ImmediateFaceOffStep): HarnessFaceOffRecord {
  return {
    slotIndex: step.slotIndex,
    playerId: step.playerId,
    adversaryId: step.adversaryId,
    playerStrength: step.playerStrength,
    adversaryStrength: step.adversaryStrength,
    playerMembers: step.playerMembers,
    adversaryMembers: step.adversaryMembers,
    playerSupport: step.playerSupport,
    adversarySupport: step.adversarySupport,
    playerTotal: step.playerTotal,
    adversaryTotal: step.adversaryTotal,
    tie: step.tie,
    outcome: step.outcome,
    winner: step.winner,
    loser: step.loser,
    loserCardId: step.loserCardId,
    playerVp: step.playerVp,
    adversaryVp: step.adversaryVp,
    removedCardIds: step.removedCardIds,
    ownStrengthVp: step.ownStrengthVp,
    bothCardVp: step.bothCardVp,
    disposals: step.disposals,
  };
}

/**
 * Settle an action back to `idle` so the other side may act.
 *
 * Mirrors `TheRisingTurnController.settleProgressivePhase`: a placement or
 * discard leaves the shell in `draw` / `place` / `discard`, and an `end-turn`
 * transition normalises it.
 *
 * Returns `null` when an `end-turn` is rejected (recorded as an illegal
 * transition), so a caller can fail the match loudly instead of hanging.
 */
function settleProgressivePhase(
  state: RisingState,
  illegalTransitions: string[],
): RisingState | null {
  let next = state;
  if (next.phase === 'draw' || next.phase === 'place' || next.phase === 'discard') {
    const ended = transition(next, { type: 'end-turn' });
    if (!ended.result.legal) {
      illegalTransitions.push(`end-turn rejected: ${ended.result.reason ?? 'unknown'}`);
      return null;
    }
    next = ended.state;
  }
  return next;
}

/**
 * Apply the `progressiveFaceOff` end condition after an action.
 *
 * The predicate is the production one ({@link evaluateProgressiveEndCondition}),
 * so the harness cannot disagree with the turn controller about when the
 * conveyor mechanic ends: either a side can make no legal action at all (empty
 * hand and empty deck — the `deck-exhausted` end) or a single side has
 * completed the whole-timeline wall **and the opponent cannot answer it** (the
 * `timeline-control` end). A completed wall whose opponent can still act grants
 * the opponent its single final chance instead, and the chance settles at the
 * end of that turn (RISE-0MX1TBYQ4005NWI3). The retired last-slot trigger is
 * gone.
 *
 * Exported for the final-chance flow suite
 * (`TheRisingFinalChanceFlow.test.ts`, RISE-0MXM2152N007MH0G): this is the exact
 * settle / break / grant decision every headless match takes, so a test can pin
 * it on an explicit fixture instead of hunting a seed that reaches it.
 */
export function checkProgressiveEnd(state: RisingState): {
  readonly state: RisingState;
  readonly over: boolean;
  readonly endReason: HeadlessEndReason | null;
  readonly finalChanceEvent: 'granted' | 'broken' | 'survived' | null;
} {
  // A pending final chance settles at the **end** of the opponent's final turn
  // (RISE-0MX1TBYQ4005NWI3): a win or an exact tie broke the wall → clear the
  // grant and continue; the wall still stands → settle on timeline control.
  if (state.finalChance !== null) {
    const settlement = evaluateFinalChanceSettlement(state);
    if (settlement.broken) {
      const cleared = transition(state, { type: 'clear-final-chance' });
      const next = cleared.result.legal ? cleared.state : state;
      const after = evaluateProgressiveEndCondition(next);
      if (after.over) {
        return {
          state: { ...next, phase: 'game-over', gameOver: true },
          over: true,
          endReason: after.wallEnded ? 'timeline-control' : 'deck-exhausted',
          finalChanceEvent: 'broken',
        };
      }
      return { state: next, over: false, endReason: null, finalChanceEvent: 'broken' };
    }
    if (settlement.settle) {
      return {
        state: { ...state, phase: 'game-over', gameOver: true },
        over: true,
        endReason: 'timeline-control',
        finalChanceEvent: 'survived',
      };
    }
  }
  const evaluation = evaluateProgressiveEndCondition(state);
  if (evaluation.over) {
    const endReason: HeadlessEndReason = evaluation.wallEnded
      ? 'timeline-control'
      : 'deck-exhausted';
    return {
      state: { ...state, phase: 'game-over', gameOver: true },
      over: true,
      endReason,
      finalChanceEvent: null,
    };
  }
  // A completed wall with an opponent who can still act grants the single final
  // turn instead of ending the match.
  if (evaluation.finalChanceDue && evaluation.controllingSide !== null) {
    const granted = transition(state, {
      type: 'grant-final-chance',
      wallSide: evaluation.controllingSide,
    });
    const next = granted.result.legal ? granted.state : state;
    return { state: next, over: false, endReason: null, finalChanceEvent: 'granted' };
  }
  return { state, over: false, endReason: null, finalChanceEvent: null };
}

/**
 * Play one complete `progressiveFaceOff` / `instantFaceOff` headless match
 * for `seed`.
 *
 * The loop mirrors `TheRisingTurnController`'s conveyor cadence: one player
 * action (draw / place / discard) followed by one adversary round. A placement
 * that forms a contested slot resolves **immediately** through the production
 * {@link resolveImmediateFaceOffs} and {@link foldImmediateResolution}, and the
 * end condition is evaluated after every action. The retired end-of-board
 * resolution and death sweep are never entered, so `boardsResolved` stays 0 and
 * the two immediate mechanics are compared on turn count and face-off/shift
 * cadence. Under `instantFaceOff` every resolved card also leaves the board
 * (winner to the bottom of its owner's deck, loser to its owner's discard
 * pile), so the {@link HeadlessMatchSummary.winnerReentries} record is
 * populated when a winner is drawn again and replayed
 * (RISE-0MVPXOHUW0084KDL AC1).
 */
function runProgressiveMatch(
  seed: Seed,
  options: HeadlessMatchOptions = {},
  mechanic: ProgressionMechanic = 'progressiveFaceOff',
): HeadlessMatchSummary {
  const maxTurns = options.maxTurns ?? 2000;
  // The policy seam (RISE-0MW3N3JJL007L46P): validated once, before any turn, so
  // a typo can never silently measure a different opponent.
  const policy = resolvePlayerPolicy(options.playerPolicy);
  const weights = resolvePlayerWeights(options.playerWeights);
  // The turn-draw ruleset (RISE-0MXN5PCUM002CM9Y): `runHeadlessMatch` pins the
  // resolver to the caller's `turnDraw` option (off by default so the committed
  // baselines reproduce byte-for-byte), so this single read is the ruleset
  // switch for the whole match.
  const turnDraw = getTurnDraw();
  // Measurement-only retune overrides (RISE-0MWXFK94X0035KEA child 2). They
  // are threaded into every resolver call and every strategic-player
  // simulation, so the match and the chooser judge plays under the same rules.
  // Omitted fields are left out of the object rather than set to `undefined`,
  // so a default match's behaviour is unchanged.
  const resolutionOptions = {
    ...(options.faceOffVpPerStrength === undefined
      ? {}
      : { faceOffVpPerStrength: options.faceOffVpPerStrength }),
    ...(options.disposalPolicy === undefined
      ? {}
      : { disposalPolicy: options.disposalPolicy }),
  };
  // Retire parity for both sides (PD7): on for the shipped policies, off for the
  // historical-reproduction profile, and always overridable by the caller.
  const retireParity = options.retire ?? policy !== 'legacy-single';
  let state = createInitialState({
    seed,
    // Figures-only by default so the committed baselines stay reproducible; the
    // interactive game composes moments through `createFreshSessionState`
    // (RISE-0MWR1A414003RSF3).
    ...(options.composeMoments ? {} : { spiritMoments: [], adversaryMoments: [] }),
    ...(options.drawDeck !== undefined ? { drawDeck: options.drawDeck } : {}),
    ...(options.startingHand !== undefined ? { startingHand: options.startingHand } : {}),
    ...(options.adversaryDeck !== undefined ? { adversaryDeck: options.adversaryDeck } : {}),
    ...(options.adversaryHand !== undefined ? { adversaryHand: options.adversaryHand } : {}),
  });
  const illegalTransitions: string[] = [];
  const maskedStalls: MaskedStallRecord[] = [];
  // Turn-draw draw accounting (RISE-0MXN5PCUM002CM9Y AC3): one entry per player
  // turn and one per adversary round, in play order. Both stay empty under the
  // flag-off legacy policy so those figures are unchanged.
  const playerTurnDraws: TurnDrawAccount[] = [];
  const adversaryRoundDraws: TurnDrawAccount[] = [];
  let playerPasses = 0;
  // Final-chance outcome counters (RISE-0MX1TBYQ4005NWI3): how many chances were
  // granted, how many the opponent broke, and how many the wall survived.
  const finalChanceCounts = { granted: 0, broken: 0, survived: 0 };
  const noteFinalChance = (event: 'granted' | 'broken' | 'survived' | null): void => {
    if (event !== null) finalChanceCounts[event] += 1;
  };
  const adversaryPlacements: AdversaryPlacementRecord[] = [];
  const playerPlacements: PlayerPlacementRecord[] = [];
  const retireRecords: HarnessRetireRecord[] = [];
  const faceOffs: HarnessFaceOffRecord[] = [];
  const winnerReentries: WinnerReentryRecord[] = [];
  const momentPlays: MomentPlayRecord[] = [];
  /** The player's moment plays (RISE-0MWJ74OJI001RR53); empty unless `playerMoments` is on. */
  const playerMomentPlays: MomentPlayRecord[] = [];
  /**
   * The per-decision node counts the adversary's searched fallback placements
   * spent (RISE-0MWO54MO6002FTJP AC4). One entry per searched decision, in
   * decision order; folded into the summary's `searchCost` record.
   */
  const searchVisits: number[] = [];
  /**
   * The `instantFaceOff` winners currently sitting at the bottom of their
   * owner's draw deck, keyed `<side>:<cardId>` and mapped to the index of the
   * face-off they won (RISE-0MVPXOHUW0084KDL AC1). A replay deletes the entry,
   * so a card that wins, returns and wins again is recorded on every cycle.
   */
  const winnersOnDeckBottom = new Map<string, number>();
  let immediateFaceOffs = 0;
  let timelineShifts = 0;
  let cardsRemoved = 0;
  let endReason: HeadlessEndReason = 'turn-cap';
  let guard = 0;

  /**
   * Resolve the immediate contests a committed placement formed and fold every
   * step into the state. Returns `null` on a rejected fold, which is an
   * internal hard-fail — the fold is all-or-nothing, so the state is untouched.
   */
  const applyCascade = (
    placedState: RisingState,
    side: 'player' | 'adversary',
    slotIndex: number,
  ): RisingState | null => {
    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(placedState),
      { side, slotIndex },
      // The session seed, matching the turn controller: an attrition
      // equal-strength tie-break is reproducible per step of a cascade
      // (RISE-0MVXY8J160004XZC). Retune overrides ride along so the measured
      // rules are the resolver's own (RISE-0MWXFK94X0035KEA child 2).
      { seed: placedState.seed, ...resolutionOptions },
    );
    const fold = foldImmediateResolution(
      placedState,
      resolution,
      side === 'player' ? 'player-play' : 'adversary-play',
    );
    if (fold.rejected !== null) {
      illegalTransitions.push(
        `immediate fold rejected at step ${fold.rejected.index}: ${fold.rejected.reason}`,
      );
      return null;
    }
    immediateFaceOffs += resolution.steps.length;
    timelineShifts += resolution.steps.filter((step) => step.shifted).length;
    cardsRemoved += resolution.steps.reduce(
      (total, step) => total + step.removedCardIds.length,
      0,
    );
    for (const step of resolution.steps) {
      const faceOffIndex = faceOffs.length;
      // A card only ever reaches the board by being drawn from its owner's
      // deck, so a participant that won an earlier battle and was disposed to
      // the bottom of that deck is a genuine "drawn again and replayed"
      // (RISE-0MVPXOHUW0084KDL AC1).
      for (const [side, cardId] of [
        ['player', step.playerId],
        ['adversary', step.adversaryId],
      ] as const) {
        const wonAt = winnersOnDeckBottom.get(`${side}:${cardId}`);
        if (wonAt !== undefined) {
          winnerReentries.push({ side, cardId, wonAt, replayedAt: faceOffIndex });
          winnersOnDeckBottom.delete(`${side}:${cardId}`);
        }
      }
      faceOffs.push(recordImmediateFaceOff(step));
      for (const disposal of step.disposals) {
        if (disposal.destination === 'deck') {
          winnersOnDeckBottom.set(`${disposal.side}:${disposal.cardId}`, faceOffIndex);
        }
      }
    }
    // Mirror the controller: record the cascade (the support-carrying
    // `immediate-face-off` events) on the tick the rules settle, before any
    // presentation.
    if (options.transcript && resolution.steps.length > 0) {
      options.transcript.recordImmediateResolution(
        placedState.turn,
        resolution,
        {
          direction: side === 'player' ? 'player-play' : 'adversary-play',
          startingPlayerVp: placedState.playerVp,
          startingAdversaryVp: placedState.adversaryVp,
        },
      );
    }
    return fold.state;
  };

  while (guard < maxTurns) {
    guard += 1;

    // A caller-supplied save/load seam runs on the settled state before this
    // turn's action, so a mid-match persistence round-trip is exercised by the
    // same loop every sweep runs (RISE-0MVXY8MJB002LFJ8).
    if (options.checkpoint) {
      state = options.checkpoint(state);
    }

    // ── Turn-draw automatic draw (RISE-0MXN5PCUM002CM9Y AC1/AC3) ──
    // Under the turn-draw ruleset a player turn opens with the front card of the
    // deck already in hand when `canDraw` allows it — the controller's
    // `autoDrawForTurn` gate, once per turn and zero at the hand cap or with an
    // empty deck. The account records what actually moved (the draw's own
    // result), so the sweep audits an observation rather than the predicate.
    if (turnDraw && state.phase === 'idle') {
      const turnAtStart = state.turn;
      const canDrawAtStart = canDraw(state.hand, state.drawDeck).legal;
      let drew = 0;
      if (canDrawAtStart) {
        const drawn = drawCard(state);
        if (!drawn.result.legal || drawn.drawnId === null) {
          const reason = drawn.result.legal
            ? 'no card returned'
            : drawn.result.reason ?? 'unknown';
          illegalTransitions.push(`player turn-start draw rejected: ${reason}`);
          endReason = 'stuck';
          break;
        }
        state = drawn.state;
        drew = 1;
      }
      playerTurnDraws.push({ turn: turnAtStart, canDraw: canDrawAtStart, draws: drew });
    }

    // ── Player action: draw, place or discard (one action) ──
    // The placement probe is the active policy's own candidate space
    // (computed once per turn and reused by the placement branch), so the
    // decision to place and the play actually committed can never disagree.
    const candidates = policy === 'legacy-single' ? null : playerPlayCandidates(state);
    // The player retire mirror (PD7, RISE-0MWKLL5IN007W3M1) is the
    // historical-reproduction exemption: a pinned-off rung never asks the
    // question, so the committed batches stay byte-for-byte reproducible, while
    // the shipped policies take the symmetric escape exactly where they used to
    // discard.
    const retireChoice = retireParity ? playerChooseRetire(state) : null;
    const decision = turnDraw
      ? turnDrawPlayerDecision(
          state,
          candidates === null ? undefined : candidates.length > 0,
          retireChoice,
        )
      : playerDecision(
          state,
          candidates === null ? undefined : candidates.length > 0,
          retireChoice,
        );
    // Gated reference player moment play (RISE-0MWJ74OJI001RR53). Off by
    // default; only the strategic policy plays moments, and only when no
    // placement wins its slot's VP (win-first, mirroring the adversary rung).
    const strategicChoice =
      options.playerMoments === true && policy === 'strategic'
        ? strategicPlayerChoice(state, weights, resolutionOptions)
        : null;
    const candidateMoment =
      options.playerMoments === true && policy === 'strategic'
        ? playerChooseMoment(state)
        : null;
    const momentToPlay =
      candidateMoment !== null
      && (strategicChoice === null || strategicChoice.terms.vpSwing <= 0)
        ? candidateMoment
        : null;
    if (decision === 'stuck' && momentToPlay === null) {
      // The hand and the deck are both spent: no card is left to draw, place or
      // discard. The only honest report is deck exhaustion — the confirmed
      // "deck runs out" rule-end the interactive loop reaches.
      endReason = 'deck-exhausted';
      break;
    }
    if (momentToPlay !== null) {
      // The moment is the turn's single action: it leaves the hand and folds its
      // signed value into the target figure's base strength (RISE-0MWJ74OJI001RR53).
      const played = transition(state, {
        type: 'play-moment',
        momentId: momentToPlay.momentId,
        targetFigureId: momentToPlay.targetFigureId,
      });
      if (!played.result.legal) {
        illegalTransitions.push(
          `player moment rejected: ${played.result.reason ?? 'unknown'}`,
        );
        endReason = 'stuck';
        break;
      }
      const removedFigure = !played.state.board.some(
        (slot) =>
          slot.player.some((member) => member.spiritId === momentToPlay.targetFigureId)
          || slot.adversary.some(
            (member) => member.adversaryId === momentToPlay.targetFigureId,
          ),
      );
      playerMomentPlays.push({
        momentId: momentToPlay.momentId,
        targetFigureId: momentToPlay.targetFigureId,
        polarity: momentToPlay.polarity,
        signedValue: momentToPlay.signedValue,
        slotIndex: momentToPlay.slotIndex,
        targetSide: momentToPlay.targetSide,
        removedFigure,
      });
      state = played.state;
    } else if (decision === 'draw') {
      const drawn = drawCard(state);
      if (!drawn.result.legal) {
        illegalTransitions.push(`player draw rejected: ${drawn.result.reason ?? 'unknown'}`);
        endReason = 'stuck';
        break;
      }
      state = drawn.state;
    } else if (decision === 'retire') {
      // The chooser reported an unblocking own uncontested stack, so the retire
      // replaces the discard the proxy used to take here. A `-1` slot can only
      // come from a decision/chooser disagreement and the rules reject it
      // atomically as an illegal transition, which is the loud hard-fail.
      const slotIndex = retireChoice === null ? -1 : retireChoice.slotIndex;
      const cardIds = stackMembers(state.board, slotIndex, 'player').map(
        (member) => member.spiritId,
      );
      const retired = transition(state, { type: 'retire-spirit', slotIndex });
      if (!retired.result.legal) {
        illegalTransitions.push(
          `player retire rejected: ${retired.result.reason ?? 'unknown'}`,
        );
        endReason = 'stuck';
        break;
      }
      retireRecords.push({ side: 'player', slotIndex, cardIds });
      if (options.transcript) {
        for (const cardId of cardIds) {
          options.transcript.recordRetire(state.turn, 'player', cardId, slotIndex);
        }
      }
      state = retired.state;
    } else if (decision === 'discard') {
      const spiritId = playerDiscardChoice(state);
      const discarded = transition(state, { type: 'discard-spirit', spiritId });
      if (!discarded.result.legal) {
        illegalTransitions.push(
          `player discard rejected: ${discarded.result.reason ?? 'unknown'}`,
        );
        endReason = 'stuck';
        break;
      }
      state = discarded.state;
    } else if (decision === 'pass') {
      // The explicit turn-draw pass (RISE-0MXN5PCUM002CM9Y AC1): settle the turn
      // through `end-turn`. It never draws or moves a card, and the progressive
      // end check below still runs after every action, so an empty hand with an
      // empty deck settles as a rule-driven `deck-exhausted` end.
      const passed = passPlayerTurn(state);
      if (!passed.result.legal) {
        illegalTransitions.push(`player pass rejected: ${passed.result.reason ?? 'unknown'}`);
        endReason = 'stuck';
        break;
      }
      playerPasses += 1;
      state = passed.state;
    } else if (policy === 'legacy-single') {
      // Today's constructive player, byte for byte: earliest-dated card into the
      // lowest gate-legal player-free slot, one card through the single-card
      // `place-spirit` transition.
      const choice = playerOrderedChoice(state);
      if (choice === null) {
        maskedStalls.push({ side: 'player', turn: state.turn });
        endReason = 'masked-stall';
        break;
      }
      const placed = transition(state, {
        type: 'place-spirit',
        slotIndex: choice.slotIndex,
        placement: placementFor(choice.spiritId),
      });
      if (!placed.result.legal) {
        illegalTransitions.push(`player place rejected: ${placed.result.reason ?? 'unknown'}`);
        endReason = 'stuck';
        break;
      }
      const cascaded = applyCascade(placed.state, 'player', choice.slotIndex);
      if (cascaded === null) {
        endReason = 'stuck';
        break;
      }
      playerPlacements.push({
        slotIndex: choice.slotIndex,
        cardIds: [choice.spiritId],
        stackDepth: stackDepth(cascaded.board, choice.slotIndex, 'player'),
      });
      state = cascaded;
    } else {
      // The scoring and bracket profiles: the play chosen from the candidates
      // computed above, committed through the public batch entry point
      // (`play-spirit`), exactly as the turn controller does.
      const choice =
        policy === 'stack-max'
          ? stackMaxPlayerChoice(state)
          : (strategicChoice ?? strategicPlayerChoice(state, weights, resolutionOptions));
      if (choice === null) {
        maskedStalls.push({ side: 'player', turn: state.turn });
        endReason = 'masked-stall';
        break;
      }
      const placed = playHandCards(state, choice.slotIndex, choice.cardIds);
      if (!placed.result.legal) {
        illegalTransitions.push(`player place rejected: ${placed.result.reason ?? 'unknown'}`);
        endReason = 'stuck';
        break;
      }
      const cascaded = applyCascade(placed.state, 'player', choice.slotIndex);
      if (cascaded === null) {
        endReason = 'stuck';
        break;
      }
      playerPlacements.push({
        slotIndex: choice.slotIndex,
        cardIds: [...choice.cardIds],
        stackDepth: stackDepth(cascaded.board, choice.slotIndex, 'player'),
      });
      state = cascaded;
    }

    // The end condition is evaluated after **every** action (parent AC5).
    const checked = checkProgressiveEnd(state);
    noteFinalChance(checked.finalChanceEvent);
    state = checked.state;
    if (checked.over) {
      endReason = checked.endReason ?? 'deck-exhausted';
      break;
    }
    const settledPlayer = settleProgressivePhase(state, illegalTransitions);
    if (settledPlayer === null) {
      endReason = 'stuck';
      break;
    }
    state = settledPlayer;

    // ── Adversary round: one deterministic draw, place or discard ──
    const adversaryTurnState = state;
    const adversaryDeckAtStart = state.adversaryDeck.length;
    const adversaryCanDrawAtStart = canDraw(state.adversaryHand, state.adversaryDeck).legal;
    // Record the round's draw with the same observation discipline as the
    // player account: the deck shrinks by the cards the round actually drew
    // (at most one; nothing returns to the deck inside `playAdversaryRound`, so
    // this is measured before the caller's cascade runs).
    const recordAdversaryDraw = (after: RisingState): void => {
      if (!turnDraw) return;
      adversaryRoundDraws.push({
        turn: adversaryTurnState.turn,
        canDraw: adversaryCanDrawAtStart,
        draws: Math.max(0, adversaryDeckAtStart - after.adversaryDeck.length),
      });
    };
    // The retire rung is part of the harness's parity with the shipped adversary
    // (PD7, RISE-0MWKLL5IN007W3M1): both sides model the action, so the sweep's
    // statistics count it instead of hiding it inside a discard pile. The
    // historical-reproduction profile `'legacy-single'` pins the rung off so its
    // committed batches stay byte-for-byte reproducible. A caller may always
    // override either way through `adversaryOptions`.
    const round = playAdversaryRound(state, {
      retire: retireParity,
      ...options.adversaryOptions,
    });
    if (round.searchCost !== undefined) {
      searchVisits.push(round.searchCost.visits);
    }
    if (!round.result.legal) {
      if (adversarySideFull(round.state)) {
        // A full adversary side has no placement; drawing or discarding is the
        // legal action (the same escape the discard removed the pass for on the
        // player side).
        if (canDraw(state.adversaryHand, state.adversaryDeck).legal) {
          const draw = adversaryDraw(state);
          if (!draw.result.legal) {
            illegalTransitions.push(
              `adversary draw rejected: ${draw.result.reason ?? 'unknown'}`,
            );
            endReason = 'stuck';
            break;
          }
          state = draw.state;
        } else if (state.adversaryHand.length > 0) {
          const discard = adversaryDiscardCard(state, options.adversaryOptions);
          if (!discard.result.legal) {
            illegalTransitions.push(
              `adversary discard rejected: ${discard.result.reason ?? 'unknown'}`,
            );
            endReason = 'stuck';
            break;
          }
          state = discard.state;
        } else {
          endReason = 'deck-exhausted';
          break;
        }
        const roundEnd = checkProgressiveEnd(state);
        noteFinalChance(roundEnd.finalChanceEvent);
        state = roundEnd.state;
        recordAdversaryDraw(state);
        if (roundEnd.over) {
          endReason = roundEnd.endReason ?? 'deck-exhausted';
          break;
        }
        const settledRound = settleProgressivePhase(state, illegalTransitions);
        if (settledRound === null) {
          endReason = 'stuck';
          break;
        }
        state = settledRound;
        continue;
      }
      if (state.adversaryHand.length === 0 && state.adversaryDeck.length === 0) {
        endReason = 'deck-exhausted';
        break;
      }
      illegalTransitions.push(`adversary round rejected: ${round.result.reason ?? 'unknown'}`);
      endReason = 'stuck';
      break;
    }
    state = round.state;
    recordAdversaryDraw(state);

    // Record the retire — the whole stack it moved — for the adversary side, so
    // the summary's per-side retire counter is read off the action rather than a
    // discard pile that also holds hand discards and face-off losers
    // (RISE-0MWKLL5IN007W3M1 AC1).
    if (
      round.decision === 'retire' &&
      round.retire !== null &&
      round.retire.slotIndex !== null
    ) {
      const slotIndex = round.retire.slotIndex;
      const cardIds = [...round.retire.retired];
      retireRecords.push({ side: 'adversary', slotIndex, cardIds });
      if (options.transcript) {
        for (const cardId of cardIds) {
          options.transcript.recordRetire(adversaryTurnState.turn, 'adversary', cardId, slotIndex);
        }
      }
    }

    // Record the placement (and its coexistence verdict) exactly as every
    // other placement is recorded, so the whole-match invariant tests can read
    // it.
    if (round.play.adversaryId !== null && round.play.slotIndex !== null) {
      const slotIndex = round.play.slotIndex;
      const adversaryId = round.play.adversaryId;
      const adversaryIds = round.play.adversaryIds ?? [adversaryId];
      const spiritId = topOfStack(adversaryTurnState.board, slotIndex, 'player')?.spiritId ?? null;
      const evaluation = evaluateAdversaryPlay(
        adversaryTurnState,
        slotIndex,
        adversaryIds,
        options.adversaryOptions,
      );
      const placedAdversary = ADVERSARIES.find(
        (candidate) => candidate.id === adversaryId,
      );
      adversaryPlacements.push({
        slotIndex,
        adversaryId,
        adversaryIds,
        spiritId,
        contested: spiritId !== null,
        playerStackDepth: stackDepth(adversaryTurnState.board, slotIndex, 'player'),
        ownStackDepth: stackDepth(adversaryTurnState.board, slotIndex, 'adversary'),
        coexisting: evaluation?.coexisting ?? false,
        ordered:
          placedAdversary === undefined
          || canPlaceInOrder(
            stateBoardToLoopBoard(adversaryTurnState),
            slotIndex,
            deathYear(placedAdversary),
          ),
        sacrifice:
          adversaryIds.length === 1 &&
          (scoreSacrificePlacement(
            adversaryTurnState,
            slotIndex,
            adversaryId,
            options.adversaryOptions,
          )?.worthIt ?? false),
        score:
          scoreTimelinePlay(
            adversaryTurnState,
            slotIndex,
            adversaryIds,
            options.adversaryOptions,
          )?.score ?? null,
        // Read the denial price on the pre-play state: the policy's own verdict,
        // not an inference from the outcome (RISE-0MW3GUQKX004W74K).
        denial:
          scoreDenialAttack(
            adversaryTurnState,
            slotIndex,
            adversaryIds,
            options.adversaryOptions,
          )?.admissible === true,
        // The shape the price-only batch gate makes reachable: several cards into
        // a player-held slot the play does not win.
        multiCardNonWinningContest:
          adversaryIds.length > 1 && spiritId !== null && evaluation?.winning !== true,
      });
      const cascaded = applyCascade(state, 'adversary', slotIndex);
      if (cascaded === null) {
        endReason = 'stuck';
        break;
      }
      state = cascaded;
    }

    // Record and apply the moment play (RISE-0MWJHR520002TK0S): the moment rung
    // surfaced a play, so the harness applies the model's
    // `adversary-play-moment` transition and records the fire for the sweep. The
    // moment leaves the adversary's hand and folds its signed value into the
    // target figure's base strength — the same arithmetic the chooser priced.
    if (round.decision === 'moment' && round.moment !== null) {
      const played = transition(state, {
        type: 'adversary-play-moment',
        momentId: round.moment.momentId,
        targetFigureId: round.moment.targetFigureId,
      });
      if (!played.result.legal) {
        illegalTransitions.push(
          `adversary moment rejected: ${played.result.reason ?? 'unknown'}`,
        );
        endReason = 'stuck';
        break;
      }
      const removedFigure = !played.state.board.some(
        (slot) =>
          slot.player.some((member) => member.spiritId === round.moment!.targetFigureId)
          || slot.adversary.some(
            (member) => member.adversaryId === round.moment!.targetFigureId,
          ),
      );
      momentPlays.push({
        momentId: round.moment.momentId,
        targetFigureId: round.moment.targetFigureId,
        polarity: round.moment.polarity,
        signedValue: round.moment.signedValue,
        slotIndex: round.moment.slotIndex,
        targetSide: round.moment.targetSide,
        removedFigure,
      });
      state = played.state;
    }

    const roundEnd = checkProgressiveEnd(state);
    noteFinalChance(roundEnd.finalChanceEvent);
    state = roundEnd.state;
    if (roundEnd.over) {
      endReason = roundEnd.endReason ?? 'deck-exhausted';
      break;
    }
    const settled = settleProgressivePhase(state, illegalTransitions);
    if (settled === null) {
      endReason = 'stuck';
      break;
    }
    state = settled;
  }

  // Mirror the turn controller: a match-ending resolution stamps the game end
  // and finalizes the transcript (RISE-0MVPWP59I0039SCW, parent AC5).
  if (options.transcript && state.gameOver) {
    options.transcript.recordGameEnd(state);
    options.transcript.finalize(options.transcript.buildResult(state));
  }

  return {
    seed,
    mechanic,
    finalState: state,
    gameOver:
      state.gameOver
      || endReason === 'deck-exhausted',
    endReason,
    boardsResolved: 0,
    turns: state.turn,
    turnDraws: {
      player: playerTurnDraws,
      adversary: adversaryRoundDraws,
    },
    playerPasses,
    playerVp: state.playerVp,
    adversaryVp: state.adversaryVp,
    cardsRemoved,
    outcome: evaluateConfirmedMatchOutcome(state.playerVp, state.adversaryVp),
    matchOutcome: evaluateMatchOutcome(state),
    illegalTransitions,
    maskedStalls,
    finalChancesGranted: finalChanceCounts.granted,
    finalChancesBroken: finalChanceCounts.broken,
    finalChancesSurvived: finalChanceCounts.survived,
    adversaryPlacements,
    playerPlacements,
    denialRungFires: adversaryPlacements.filter((placement) => placement.denial).length,
    multiCardNonWinningContestAdmissions: adversaryPlacements.filter(
      (placement) => placement.multiCardNonWinningContest,
    ).length,
    winnerReentries,
    faceOffs,
    discards: {
      player: state.playerDiscard.length,
      adversary: state.adversaryDiscard.length,
    },
    retireRecords,
    retires: {
      player: retireRecords.filter((record) => record.side === 'player').length,
      adversary: retireRecords.filter((record) => record.side === 'adversary').length,
    },
    momentPlays,
    playerMomentPlays,
    immediateFaceOffs,
    timelineShifts,
    // The search cost record is present whenever the match ran at least one
    // searched fallback placement; absent (undefined) on a one-ply match, so
    // the report's `configured` folds stay honest (RISE-0MWO54MO6002FTJP AC4).
    ...(searchVisits.length > 0
      ? { searchCost: { visitBudget: SEARCH_VISIT_BUDGET, decisions: searchVisits.length, visits: searchVisits } }
      : {}),
  };
}

/**
 * Play one complete headless match for `seed` under either surviving
 * progression mechanic (RISE-0MVM8CU5F00909WK).
 *
 * The switch defaults to the build-resolved mechanic
 * ({@link getProgressionMechanic}), so a sweep measures what the build ships
 * unless the caller asks for the other mechanic. Both mechanics drive the
 * immediate cascade and the immobility end condition, differing only in the
 * disposal of resolved cards (`instantFaceOff` sends every resolved card to
 * its owner's deck bottom / discard pile).
 */
export function runHeadlessMatch(
  seed: Seed,
  options: HeadlessMatchOptions = {},
): HeadlessMatchSummary {
  const requested = options.mechanic ?? getProgressionMechanic();
  // The adversary policy reads the mechanic from the single build-time resolver
  // (RISE-0MVM8CT8O005U24O), so an explicit per-match switch must pin that
  // resolver for the duration of the match. Restore whatever the caller had
  // pinned, never unconditionally clear it.
  const previous = getProgressionMechanic();
  // The committed cadence/evidence batches in `docs/balance/` were measured
  // under the legacy one-action turn, so the headless measurement harness pins
  // that turn unless the caller explicitly asks for the two-step turn. The
  // shipped default stays flag-on (the interactive controller reads the
  // resolver directly); only this historical-reproduction harness opts out
  // (RISE-0MX1TETZA009I0AG; re-measuring the two-step cadence is the separate
  // re-balancing item recorded on that work item).
  const requestedDrawAndPlay = options.drawAndPlay ?? false;
  const previousDrawAndPlay = getDrawAndPlay();
  // The committed cadence/evidence/legacy baselines were measured before the
  // turn-draw ruleset existed, so this historical-reproduction harness pins the
  // turn-draw resolver off unless the caller opts in with `turnDraw: true`
  // (RISE-0MXN5PCUM002CM9Y). Restore whatever the caller had pinned, never
  // unconditionally clear it.
  const requestedTurnDraw = options.turnDraw ?? false;
  const previousTurnDraw = getTurnDraw();
  setProgressionMechanicOverride(requested);
  setDrawAndPlayOverride(requestedDrawAndPlay);
  setTurnDrawOverride(requestedTurnDraw);
  try {
    return runProgressiveMatch(seed, options, requested);
  } finally {
    setTurnDrawOverride(previousTurnDraw);
    setDrawAndPlayOverride(previousDrawAndPlay);
    setProgressionMechanicOverride(previous);
  }
}

/**
 * Cadence statistics for a batch of headless matches
 * (RISE-0MVJZB2HT00239HH, AC1).
 *
 * Pure aggregation over {@link HeadlessMatchSummary} values — it measures the
 * confirmed loop's cadence, it does not change it. The accepted bands these
 * figures are asserted against live in
 * `tests/the-rising/TheRisingCadenceBands.test.ts` (restored by
 * RISE-0MWX1XQJH001NUUY), the one live consumer that fails the suite when the
 * committed batch's cadence moves.
 */
export interface CadenceSummary {
  /** How many matches were aggregated. */
  readonly matches: number;
  /**
   * The mechanic the aggregated matches played, `'mixed'` when a batch spans
   * both mechanics and `'none'` for an empty batch. A sweep is normally one
   * mechanic, so this labels the cadence it reports.
   */
  readonly mechanic: ProgressionMechanic | 'mixed' | 'none';
  /** Mean boards resolved per match. */
  readonly averageBoards: number;
  /** Median boards resolved per match. */
  readonly medianBoards: number;
  /** How many matches ended per reason. */
  readonly endReasons: Readonly<Record<HeadlessEndReason, number>>;
  /** Matches that ended by immobility (an empty hand and an empty deck). */
  readonly deckExhaustedMatches: number;
  /** Mean immediate face-off steps per match (the `progressiveFaceOff` cadence). */
  readonly averageImmediateFaceOffs: number;
  /** Mean slot-0 timeline shifts per match (the `progressiveFaceOff` cadence). */
  readonly averageTimelineShifts: number;
  /**
   * The number of face-offs resolved across the batch — the reclaim-rate
   * denominator for the `instantFaceOff` disposal figures.
   */
  readonly faceOffs: number;
  /**
   * Total **denial-rung fires** across the batch — placements whose denial
   * price was admissible on the state the policy chose from
   * (RISE-0MW3GUQKX004W74K). The sweep report surfaces this as the persistent
   * fire count the epic's Q3 = A evidence needs.
   */
  readonly denialRungFires: number;
  /**
   * Total **multi-card non-winning contest admissions** across the batch — the
   * shape the price-only batch gate newly admits (RISE-0MW3GUQKX004W74K). A
   * zero is expected when the reference player never stacks; recorded honestly.
   */
  readonly multiCardNonWinningContestAdmissions: number;
}

/** Round to `places` decimals (avoids float noise in reported figures). */
function round(value: number, places = 4): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

/** Aggregate cadence statistics across a batch of headless matches. */
export function summariseCadence(
  summaries: readonly HeadlessMatchSummary[],
): CadenceSummary {
  const matches = summaries.length;
  const boards = summaries.map((summary) => summary.boardsResolved).sort((a, b) => a - b);
  const endReasons: Record<HeadlessEndReason, number> = {
    'deck-exhausted': 0,
    'timeline-control': 0,
    'masked-stall': 0,
    stuck: 0,
    'turn-cap': 0,
  };
  for (const summary of summaries) {
    endReasons[summary.endReason] += 1;
  }
  const mechanics = new Set(summaries.map((summary) => summary.mechanic));
  const mechanic: ProgressionMechanic | 'mixed' | 'none' =
    mechanics.size === 0 ? 'none' : mechanics.size === 1 ? [...mechanics][0]! : 'mixed';
  const meanOf = (values: readonly number[]): number =>
    values.length === 0
      ? 0
      : round(values.reduce((total, value) => total + value, 0) / values.length);
  const medianBoards =
    matches === 0
      ? 0
      : matches % 2 === 1
        ? (boards[(matches - 1) / 2] ?? 0)
        : ((boards[matches / 2 - 1] ?? 0) + (boards[matches / 2] ?? 0)) / 2;
  const faceOffs = summaries.flatMap((summary) => summary.faceOffs);

  return {
    matches,
    mechanic,
    averageBoards: matches === 0 ? 0 : round(boards.reduce((total, count) => total + count, 0) / matches),
    medianBoards: round(medianBoards),
    endReasons,
    deckExhaustedMatches: endReasons['deck-exhausted'],
    averageImmediateFaceOffs: meanOf(summaries.map((summary) => summary.immediateFaceOffs)),
    averageTimelineShifts: meanOf(summaries.map((summary) => summary.timelineShifts)),
    faceOffs: faceOffs.length,
    denialRungFires: summaries.reduce((total, summary) => total + summary.denialRungFires, 0),
    multiCardNonWinningContestAdmissions: summaries.reduce(
      (total, summary) => total + summary.multiCardNonWinningContestAdmissions,
      0,
    ),
  };
}

/**
 * The reference player's stacking behaviour plus the deep-stack trigger's hit
 * counts (RISE-0MW3N3K65002K7EB AC4/AC6).
 *
 * Every figure is a fold over the per-match records
 * ({@link HeadlessMatchSummary.playerPlacements} and
 * {@link HeadlessMatchSummary.adversaryPlacements}) — never a re-derivation from
 * board state — so the report can render the measurement without owning the
 * measurement. The definitions are the ones `ai-contest-stacking-decision.md`
 * documents:
 *
 * - a **contest stack** is an adversary play that commits more than one card
 *   into a player-held slot (the trigger's own play shape);
 * - a **deep-contest placement** is such a contest against a player stack at
 *   least `deepStackThreshold` deep (the trigger's hit).
 */
export interface StackingSummary {
  /** Player plays recorded across the batch (the stacking-rate denominator). */
  readonly playerPlays: number;
  /** Plays that committed more than one card. */
  readonly multiCardPlays: number;
  /** Share of the player's plays that were multi-card (`0` when it never played). */
  readonly stackingRate: number;
  /** Mean depth of the player stack each play left behind. */
  readonly meanStackDepth: number;
  /**
   * Deepest player stack any play left behind. A disarm threshold must exceed
   * this, so it is the figure the armed/disarmed comparison is bracketed with.
   */
  readonly maxStackDepth: number;
  /** Adversary multi-card plays into a player-held slot. */
  readonly contestStacks: number;
  /** Contest stacks against a player stack at least `deepStackThreshold` deep. */
  readonly deepContestPlacements: number;
  /** The deep-stack threshold the hit count was measured at. */
  readonly deepStackThreshold: number;
}

/**
 * Aggregate the player's stacking behaviour and the trigger's hits over a batch.
 *
 * Pure measurement over the harness's own records; `deepStackThreshold` is the
 * same lever the adversary policy is driven with, so an armed and a disarmed
 * sweep report comparable hit counts on one batch.
 *
 * @param summaries          The per-match summaries to aggregate.
 * @param deepStackThreshold The depth at which a contest stack counts as a hit.
 * @returns The folded stacking summary.
 */
export function summariseStacking(
  summaries: readonly HeadlessMatchSummary[],
  deepStackThreshold: number = DEEP_STACK_THRESHOLD,
): StackingSummary {
  const placements = summaries.flatMap((summary) => summary.playerPlacements);
  const playerPlays = placements.length;
  const multiCardPlays = placements.filter((placement) => placement.cardIds.length > 1).length;
  const depths = placements.map((placement) => placement.stackDepth);
  const contestStacks = summaries
    .flatMap((summary) => summary.adversaryPlacements)
    .filter((placement) => placement.adversaryIds.length > 1 && placement.contested);

  return {
    playerPlays,
    multiCardPlays,
    stackingRate: playerPlays === 0 ? 0 : round(multiCardPlays / playerPlays),
    meanStackDepth:
      playerPlays === 0
        ? 0
        : round(depths.reduce((total, depth) => total + depth, 0) / playerPlays),
    maxStackDepth: depths.length === 0 ? 0 : Math.max(...depths),
    contestStacks: contestStacks.length,
    deepContestPlacements: contestStacks.filter(
      (placement) => placement.playerStackDepth >= deepStackThreshold,
    ).length,
    deepStackThreshold,
  };
}

/**
 * A batch's final-chance outcome and the wall/break/rebuild loop evidence
 * (RISE-0MXDQLJRM005PFF3).
 *
 * A completed whole-timeline wall is no longer an instant match end
 * (RISE-0MX1TBYQ4005NWI3): the opponent gets one final turn, which either
 * **breaks** the wall (a win or a tie) or leaves it **survived**. These figures
 * fold the harness's own per-match counters — they are never re-derived from
 * board state or the end-reason split, and a surviving `timeline-control` end
 * need not be a survived final chance (an immobile opponent also ends there).
 */
export interface FinalChanceSummary {
  /** How many final chances were granted across the batch. */
  readonly granted: number;
  /** How many granted chances the opponent broke (a win or a tie). */
  readonly broken: number;
  /** How many granted chances the wall survived. */
  readonly survived: number;
  /** `broken / granted`, or `0` when nothing was granted (the wall-off arm). */
  readonly breakRate: number;
  /** `survived / granted`, or `0` when nothing was granted (the wall-off arm). */
  readonly survivalRate: number;
  /**
   * Matches by number of final chances granted, descending by count then
   * ascending by value (`[grants, matches]` entries) — the per-match
   * distribution, including the zero-grant matches.
   */
  readonly distribution: ReadonlyArray<readonly [number, number]>;
  /** The largest number of final chances granted in any one match. */
  readonly maxPerMatch: number;
  /** Matches granted **more than one** final chance. */
  readonly multiGrantMatches: number;
  /** The seeds of {@link multiGrantMatches}, in sweep order. */
  readonly multiGrantSeeds: readonly Seed[];
}

/**
 * Fold the per-match final-chance counters into a batch summary
 * (RISE-0MXDQLJRM005PFF3).
 *
 * Pure measurement over the harness's own `finalChancesGranted` / `Broken` /
 * `Survived` records: the rates are `broken/granted` and `survived/granted`, and
 * a batch that granted nothing (the timeline-victory flag off) reports `0`
 * rates rather than dividing by zero — the caller labels that arm.
 *
 * @param summaries The per-match summaries to aggregate.
 * @returns The folded final-chance summary.
 */
export function summariseFinalChances(
  summaries: readonly HeadlessMatchSummary[],
): FinalChanceSummary {
  let granted = 0;
  let broken = 0;
  let survived = 0;
  const grants: number[] = [];
  const multiGrantSeeds: Seed[] = [];
  for (const summary of summaries) {
    granted += summary.finalChancesGranted;
    broken += summary.finalChancesBroken;
    survived += summary.finalChancesSurvived;
    grants.push(summary.finalChancesGranted);
    if (summary.finalChancesGranted > 1) {
      multiGrantSeeds.push(summary.seed);
    }
  }
  const counts = new Map<number, number>();
  for (const value of grants) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return {
    granted,
    broken,
    survived,
    breakRate: granted === 0 ? 0 : round(broken / granted),
    survivalRate: granted === 0 ? 0 : round(survived / granted),
    distribution: [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]),
    maxPerMatch: grants.length === 0 ? 0 : Math.max(...grants),
    multiGrantMatches: multiGrantSeeds.length,
    multiGrantSeeds,
  };
}

/** The seed prefix the committed sweeps use (`rising-sweep-0`, `rising-sweep-1`, …). */
export const DEFAULT_SWEEP_SEED_PREFIX = 'rising-sweep';

/**
 * Generate a deterministic sweep seed batch: `${prefix}-0` … `${prefix}-${count - 1}`.
 *
 * The same naming the committed 250-seed batch and
 * `scripts/rising-cadence-report.ts` have always used, exposed here so the
 * sweep entry points cannot drift apart (RISE-0MVLJDRFV009EQO7, AC3).
 */
export function sweepSeeds(
  count: number,
  prefix: string = DEFAULT_SWEEP_SEED_PREFIX,
): Seed[] {
  return Array.from({ length: Math.max(0, Math.trunc(count)) }, (_, index) => `${prefix}-${index}`);
}

/**
 * A dead-end-aware summary of a batch of headless matches
 * (RISE-0MVLJDRFV009EQO7, AC2/AC3; elimination proved by RISE-0MVLJDZ3H008G5VY).
 *
 * Extends the cadence measurement with the **masked stalls** — the seeds on
 * which a side had no legal action at all — so a sweep can report a genuine
 * dead-end *separately* from the rule-driven `deck-exhausted` ends. The first
 * slice measured the pre-change dead-ends with this; after the
 * discard replaced the harness's `pass` the counts must be zero, and the
 * discard totals show the escape was taken instead.
 */
export interface HeadlessSweepSummary {
  /** How many matches the sweep ran. */
  readonly matches: number;
  /** The seeds the sweep ran, in order. */
  readonly seeds: readonly Seed[];
  /** Every match summary, in seed order (for per-seed detail). */
  readonly summaries: readonly HeadlessMatchSummary[];
  /** The unchanged cadence aggregate (boards, end reasons, …). */
  readonly cadence: CadenceSummary;
  /** Seeds that hit at least one masked stall, in sweep order (never deduplicated: one seed, one entry). */
  readonly maskedStallSeeds: readonly Seed[];
  /** Total masked-stall turns across the sweep (every side, every turn). */
  readonly maskedStallTurns: number;
  /** Masked-stall turns per side — how many dead-ends each side hit (zero after
   * the discard replaced the pass, RISE-0MVLJDZ3H008G5VY AC1). */
  readonly maskedStallBySide: Readonly<Record<MaskedStallSide, number>>;
  /** Seeds that took the **discard** escape at least once (the action that
   * replaced the pass — non-empty on the former stall seeds proves the escape
   * fired instead of a fudge, RISE-0MVLJDZ3H008G5VY AC1). */
  readonly discardSeeds: readonly Seed[];
  /** Total discard actions per side across the sweep. */
  readonly discards: Readonly<{ player: number; adversary: number }>;
  /**
   * Seeds on which at least one side **retired** an own uncontested timeline
   * stack, in sweep order (one seed, one entry). The action replaced part of the
   * discard escape on the shipped policies, so a non-empty list is the proof it
   * is modelled rather than masked (RISE-0MWKLL5IN007W3M1 AC3).
   */
  readonly retireSeeds: readonly Seed[];
  /** Total retire actions per side across the sweep. */
  readonly retires: Readonly<{ player: number; adversary: number }>;
  /** Seeds that reported an illegal transition (empty on a clean sweep). */
  readonly illegalTransitionSeeds: readonly Seed[];
  /**
   * Victory-point cadence and match outcomes (`ties` counts level **VP
   * standings**, which stay player wins — decision D2; face-off ties are a
   * different rule). `playerWins` counts the {@link HeadlessMatchSummary.outcome}
   * winner, i.e. the victory-point standing — the metric the committed cadence
   * and balance reports were measured with, so those recorded figures keep
   * their meaning; the composed grade is
   * {@link HeadlessMatchSummary.matchOutcome}.
   */
  readonly victoryPoints: Readonly<{
    readonly playerAverage: number;
    readonly adversaryAverage: number;
    readonly playerWins: number;
    readonly ties: number;
  }>;
  /**
   * The reference player's stacking behaviour and the deep-stack trigger's hit
   * counts, folded from the per-match records (RISE-0MW3N3K65002K7EB AC4/AC6).
   */
  readonly stacking: StackingSummary;
  /**
   * The final-chance outcome fold (RISE-0MXDQLJRM005PFF3): how many completed
   * walls were answered (`broken`) versus held (`survived`), the per-match grant
   * distribution and the matches granted more than one chance — the
   * wall/break/rebuild loop evidence. Folded from the per-match
   * `finalChancesGranted` / `Broken` / `Survived` counters
   * (RISE-0MX1TBYQ4005NWI3), never re-derived from board state or the end-reason
   * split. Zero grants with the timeline-victory flag off is structural.
   */
  readonly finalChances: FinalChanceSummary;
}

/**
 * Run a batch of headless matches and aggregate the cadence **and** the
 * dead-end (masked-stall) counts.
 *
 * Pure measurement: every match goes through {@link runHeadlessMatch}, so the
 * same seeds always yield the same summary. Seeds that took the masked-stall
 * path are named in {@link HeadlessSweepSummary.maskedStallSeeds}, which is what
 * makes the pre-ordered-placement baseline provable (AC2/AC3/AC4).
 */
export function runHeadlessSweep(
  seeds: readonly Seed[],
  options: HeadlessMatchOptions = {},
): HeadlessSweepSummary {
  const summaries = seeds.map((seed) => runHeadlessMatch(seed, options));
  const cadence = summariseCadence(summaries);
  const stacking = summariseStacking(
    summaries,
    options.adversaryOptions?.deepStackThreshold ?? DEEP_STACK_THRESHOLD,
  );
  const maskedStallSeeds: Seed[] = [];
  const maskedStallBySide: Record<MaskedStallSide, number> = { player: 0, adversary: 0 };
  const illegalTransitionSeeds: Seed[] = [];
  const discardSeeds: Seed[] = [];
  const retireSeeds: Seed[] = [];
  let maskedStallTurns = 0;
  let playerDiscards = 0;
  let adversaryDiscards = 0;
  let playerRetires = 0;
  let adversaryRetires = 0;

  for (const summary of summaries) {
    if (summary.illegalTransitions.length > 0) {
      illegalTransitionSeeds.push(summary.seed);
    }
    if (summary.discards.player > 0 || summary.discards.adversary > 0) {
      discardSeeds.push(summary.seed);
    }
    playerDiscards += summary.discards.player;
    adversaryDiscards += summary.discards.adversary;
    if (summary.retires.player > 0 || summary.retires.adversary > 0) {
      retireSeeds.push(summary.seed);
    }
    playerRetires += summary.retires.player;
    adversaryRetires += summary.retires.adversary;
    if (summary.maskedStalls.length === 0) {
      continue;
    }
    maskedStallSeeds.push(summary.seed);
    maskedStallTurns += summary.maskedStalls.length;
    for (const stall of summary.maskedStalls) {
      maskedStallBySide[stall.side] += 1;
    }
  }

  const average = (values: readonly number[]): number =>
    values.length === 0
      ? 0
      : round(values.reduce((total, value) => total + value, 0) / values.length, 2);

  return {
    matches: summaries.length,
    seeds: summaries.map((summary) => summary.seed),
    summaries,
    cadence,
    maskedStallSeeds,
    maskedStallTurns,
    maskedStallBySide,
    illegalTransitionSeeds,
    discardSeeds,
    discards: { player: playerDiscards, adversary: adversaryDiscards },
    retireSeeds,
    retires: { player: playerRetires, adversary: adversaryRetires },
    victoryPoints: {
      playerAverage: average(summaries.map((summary) => summary.playerVp)),
      adversaryAverage: average(summaries.map((summary) => summary.adversaryVp)),
      playerWins: summaries.filter((summary) => summary.outcome.winner === 'player').length,
      ties: summaries.filter((summary) => summary.outcome.tie).length,
    },
    stacking,
    finalChances: summariseFinalChances(summaries),
  };
}

// ── Zone audit (RISE-0MVPXOACP002W94Z, AC4) ─────────────────
//
// The `instantFaceOff` disposal rule keeps every resolved card in exactly one
// zone: the board, a hand, a draw deck or a face-up discard pile. A card that
// is on the board *and* in a deck, or that leaves the board with no recorded
// destination, is the failure mode these helpers make assertable. They are
// **test tooling only** — pure readers over a `RisingState`, no rules.
//
// Every card is keyed by **side as well as id** (`player:james-butler-ormond`
// vs `adversary:james-butler-1st-duke-ormond`): a card belongs to one owner's
// zones, so a side-blind census would hide exactly the side-scoping bug the
// invariant exists to catch (RISE-0MVNABLJG000FLRQ). The side key is retained
// even though the shipped ids are now unique across the decks.

/** The four zones a card can occupy. */
export type CardZone = 'board' | 'hand' | 'deck' | 'discard';

/** A side-scoped card key (`<side>:<cardId>`). */
export type CardZoneKey = `${BoardSide}:${string}`;

/** Every side-scoped card key of a state and the zones each one occupies. */
export function zoneCensus(state: RisingState): ReadonlyMap<CardZoneKey, readonly CardZone[]> {
  const census = new Map<CardZoneKey, CardZone[]>();
  const record = (side: BoardSide, cardId: string, zone: CardZone): void => {
    const key = `${side}:${cardId}` as CardZoneKey;
    const zones = census.get(key);
    if (zones === undefined) {
      census.set(key, [zone]);
    } else if (!zones.includes(zone)) {
      zones.push(zone);
    }
  };

  state.board.forEach((_slot, slotIndex) => {
    for (const member of stackMembers(state.board, slotIndex, 'player')) {
      record('player', member.spiritId, 'board');
    }
    for (const member of stackMembers(state.board, slotIndex, 'adversary')) {
      record('adversary', member.adversaryId, 'board');
    }
  });
  for (const cardId of state.hand) record('player', cardId, 'hand');
  for (const cardId of state.adversaryHand) record('adversary', cardId, 'hand');
  for (const cardId of state.drawDeck) record('player', cardId, 'deck');
  for (const cardId of state.adversaryDeck) record('adversary', cardId, 'deck');
  for (const cardId of state.playerDiscard) record('player', cardId, 'discard');
  for (const cardId of state.adversaryDiscard) record('adversary', cardId, 'discard');
  return census;
}

/**
 * Every card that is in **more than one** zone.
 *
 * A card in two zones at once has been copied rather than moved — the winner
 * that stays on the board while also being appended to its deck, or a discard
 * that never left the board.
 */
export function zoneViolations(
  state: RisingState,
): readonly { readonly key: CardZoneKey; readonly zones: readonly CardZone[] }[] {
  return [...zoneCensus(state)]
    .filter(([, zones]) => zones.length > 1)
    .map(([key, zones]) => ({ key, zones }));
}

/**
 * The complete side-scoped card universe a seed deals from — the spirit roster
 * plus the adversary deck, each in its side's namespace.
 *
 * `createSpiritDrawDeck` / `createAdversaryDeck` are the production constructors
 * the seeded state deals from, so this is exactly the card set a match starts
 * with, whatever order the seed shuffles it into.
 */
export function seededCardUniverse(seed: Seed): readonly CardZoneKey[] {
  return [
    ...createSpiritDrawDeck(seed).map((cardId) => `player:${cardId}` as CardZoneKey),
    ...createAdversaryDeck(seed).map((cardId) => `adversary:${cardId}` as CardZoneKey),
  ];
}

/**
 * The cards of `universe` that **no** zone holds — cards that vanished without a
 * recorded destination, which is precisely what the `instantFaceOff` disposal
 * rule (and AC4's invariant) exists to prevent.
 */
export function lostCards(
  state: RisingState,
  universe: readonly CardZoneKey[],
): readonly CardZoneKey[] {
  const census = zoneCensus(state);
  return universe.filter((key) => (census.get(key)?.length ?? 0) === 0);
}
