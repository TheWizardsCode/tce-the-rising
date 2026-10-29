/**
 * 1916: The Rising — headless seeded match harness.
 *
 * A renderer-free driver that plays a whole confirmed-loop match from
 * {@link createInitialState} to a terminal game over, composing the same
 * public primitives the interactive turn controller uses
 * (`src/scenes/TheRisingTurnController.ts`):
 *
 *   player draw/place → adversary round ({@link playAdversaryRound}) →
 *   end-of-board resolution ({@link resolveBoardFaceOffs} +
 *   {@link advanceClockToLatestWinning} + {@link sweepBoardByClock} +
 *   {@link isConfirmedGameOver}).
 *
 * It exists so the end-to-end verification sweep (RISE-0MV9MDU8N006HC93, AC2)
 * can exercise full matches across many seeds at unit speed — asserting that a
 * seeded match always reaches a terminal end with no deadlock and no illegal
 * state transition — and so the balance question in AC3 (deck-exhaustion
 * cadence vs 1916 reachability) can be measured, not guessed.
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
 * @module risingMatchHarness
 */

import {
  BOARD_SLOT_COUNT,
  HAND_CAP,
  RISING_FINAL_YEAR,
  canDraw,
  createAdversaryDeck,
  createInitialState,
  createSpiritDrawDeck,
  stackMembers,
  topOfStack,
  transition,
  type RisingState,
  type SpiritPlacement,
  type TransitionResult,
} from '../../src/TheRisingState';
import { drawCard } from '../../src/TheRisingEconomy';
import {
  adversaryDiscardCard,
  adversaryDraw,
  evaluateAdversaryPlacement,
  playAdversaryRound,
  scoreSacrificePlacement,
} from '../../src/TheRisingAdversary';
import {
  canPlaceInOrder,
  evaluatePlacementGate,
  evaluateProgressiveEndCondition,
  foldImmediateResolution,
  loopBoardToStateBoard,
  resolveBoardFaceOffs,
  resolveImmediateFaceOffs,
  stateBoardToLoopBoard,
  type BoardFaceOffResolution,
  type BoardCard,
  type BoardSide,
  type CardDisposal,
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
  advanceClockToLatestWinning,
  evaluateConfirmedMatchOutcome,
  isConfirmedGameOver,
  sweepBoardByClock,
  type ConfirmedMatchOutcome,
} from '../../src/TheRisingClock';
import { ADVERSARIES, ROSTER, deathYear } from '../../src/TheRisingContent';
import type { Seed } from '../../src/TheRisingContent';
import type { StackFixture } from './stackFixtures';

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

/**
 * Why a headless match stopped.
 *
 * The taxonomy distinguishes the **rule-driven ends** (`clock-1916`,
 * `last-slot`, `deck-exhausted`, i.e. the `game-over` outcomes) from the two
 * **no-legal-end** reports (`masked-stall`, `turn-cap`) and from the internal
 * hard-fail (`stuck`). Only the rule-driven ends are a legitimate way for a
 * match to stop.
 */
export type HeadlessEndReason =
  | 'clock-1916'    /** The clock reached {@link RISING_FINAL_YEAR} after a board resolved
                    (`latestDeath` only). */
  | 'last-slot'     /** One side occupies the last slot while the opposing side is at
                    the hand cap with no legal placement — the
                    `progressiveFaceOff` end condition (`evaluateProgressiveEndCondition`). */
  | 'deck-exhausted' /** A draw deck ran out: the match ends by the confirmed
                    "deck runs out" rule (a side has cards left to place but no
                    deck left to draw from). */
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
  /** The Rising clock when the stall was hit. */
  readonly clock: number;
}

/**
 * One adversary placement made during a headless match, with the coexistence
 * verdict for the slot it was played into (RISE-0MVLFQGU7002K8KY).
 */
export interface AdversaryPlacementRecord {
  /** The board slot the adversary played into. */
  readonly slotIndex: number;
  /** The adversary card played. */
  readonly adversaryId: string;
  /** The player card the slot held at the time, or `null` when uncontested. */
  readonly spiritId: string | null;
  /** Whether the player already occupied the slot (a contest existed). */
  readonly contested: boolean;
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
   * Whether this placement was a **deliberate strategic sacrifice**
   * (RISE-0MVPXOELJ0039KAL, parent AC7): a losing, coexisting contest whose
   * sacrifice net exceeded the documented threshold under `instantFaceOff`
   * ({@link scoreSacrificePlacement}). Always `false` under the two shipped
   * mechanics, which have no sacrifice objective — the flag is how a seeded
   * whole-match test proves the adversary chose a deliberate loss rather than
   * inferring intent from a last-resort fallback.
   */
  readonly sacrifice: boolean;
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
  /** The player champion's base strength (before modifiers). */
  readonly playerStrength: number;
  /** The adversary champion's base strength (before modifiers). */
  readonly adversaryStrength: number;
  /** The player champion's chronological bonus (+1 / 0). */
  readonly playerBonus: 0 | 1;
  /** The adversary champion's chronological bonus (+1 / 0). */
  readonly adversaryBonus: 0 | 1;
  /** The player champion's support read-out (helper ids, base strengths, bonus). */
  readonly playerSupport: SupportBonus;
  /** The adversary champion's support read-out (helper ids, base strengths, bonus). */
  readonly adversarySupport: SupportBonus;
  /** `base + chronological bonus + support bonus` for the player. */
  readonly playerTotal: number;
  /** `base + chronological bonus + support bonus` for the adversary. */
  readonly adversaryTotal: number;
  /** Whether the two totals tie (a tie is a player win). */
  readonly tie: boolean;
  /** The winning side. */
  readonly winner: BoardSide;
  /** The losing side. */
  readonly loser: BoardSide;
  /** The removed (losing) champion's card id. */
  readonly loserCardId: string;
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
  /** How many full boards resolved (each is one face-off + clock + sweep). */
  readonly boardsResolved: number;
  /**
   * Every card the adversary played during the match, in play order, with the
   * coexistence verdict for its slot (RISE-0MVLFQGU7002K8KY). Empty for a
   * match the adversary never placed in.
   */
  readonly adversaryPlacements: readonly AdversaryPlacementRecord[];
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
   * `SlotFaceOff` under `latestDeath` and from `ImmediateFaceOffStep` under
   * `progressiveFaceOff`, so both mechanics report the same shape.
   */
  readonly faceOffs: readonly HarnessFaceOffRecord[];
  /** Player turns taken (the state machine's `turn` counter). */
  readonly turns: number;
  /** The Rising clock at the end. */
  readonly clock: number;
  /** The player's accumulated victory points. */
  readonly playerVp: number;
  /** The adversary's accumulated victory points. */
  readonly adversaryVp: number;
  /** Total board cards removed by face-off losers + the death sweep. */
  readonly cardsRemoved: number;
  /**
   * How many immediate face-off steps resolved during the match — the
   * `progressiveFaceOff` cadence. Zero under `latestDeath`, whose face-offs run
   * inside the end-of-board resolution instead.
   */
  readonly immediateFaceOffs: number;
  /**
   * How many slot-0 conveyor shifts ran (one per slot-0 cascade step). Zero
   * under `latestDeath`, which has no timeline shift.
   */
  readonly timelineShifts: number;
  /** The confirmed match outcome (most VP wins; a tie is a player win). */
  readonly outcome: ConfirmedMatchOutcome;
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
   * How many times each side took the **discard** escape (the action that
   * replaced the harness's `pass` fudge, RISE-0MVLJDZ3H008G5VY AC1): the final
   * state's face-up discard piles, which never shrink (discards are never
   * reshuffled into a deck). A non-zero player count on a former stall seed is
   * the proof that the full-side dead-end now resolves through the discard
   * rather than a pass.
   */
  readonly discards: Readonly<{ player: number; adversary: number }>;
  /**
   * The **highest winning-card death year** seen at any board resolution, taken
   * *before* the `CONFIRMED_CLOCK_MAX_STEP_YEARS` cap and the 1916 clamp
   * (the clock's start year when no board ever resolved). This is the **raw
   * cadence input** the confirmed clock is derived from
   * (RISE-0MVJZB2HT00239HH, AC1). It is reported for traceability only: the
   * balance target is measured on the **stored end clock** ({@link clock}),
   * which is what the cap and the clamp govern (AC3).
   */
  readonly latestWinningDeathYear: number;
  /** The clock advance of every board resolution, in resolution order. */
  readonly clockSteps: readonly number[];
}

/**
 * Whether every adversary slot holds a card — the case where the adversary has
 * no placement available (it then draws while a draw is legal and discards at
 * the hand cap, RISE-0MVLJDZ3H008G5VY AC1).
 */
function adversarySideFull(state: RisingState): boolean {
  return state.board.every((slot) => slot.adversary.length > 0);
}

/** Options accepted by {@link runHeadlessMatch}. */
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
   * The progression mechanic to play (RISE-0MVM8CU5F00909WK).
   *
   * Defaults to the build-resolved mechanic (`getProgressionMechanic()`), so a
   * sweep measures the mechanic the build actually plays unless a caller asks
   * for the other one. An explicit value is how a test pins the legacy
   * `latestDeath` cadence regardless of the build default.
   */
  readonly mechanic?: ProgressionMechanic;
  /**
   * An optional transcript recorder the harness drives exactly as the turn
   * controller does (RISE-0MVPWP59I0039SCW, parent AC5): a `latestDeath` board
   * resolution records its face-offs, death sweep and clock advance, a
   * `progressiveFaceOff` cascade records its `immediate-face-off` steps (which
   * carry the support read-out), and a match-ending resolution records the
   * game end. Left undefined the harness records no transcript, exactly as
   * before.
   */
  readonly transcript?: TheRisingTranscriptRecorder;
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
 * - otherwise **place** the strongest hand card at the lowest free player slot.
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
): 'draw' | 'place' | 'discard' | 'stuck' {
  const unfilled = state.board.filter((slot) => slot.player.length === 0).length;
  const canDraw = state.drawDeck.length > 0 && state.hand.length < HAND_CAP;

  if (state.phase === 'grace') {
    // The grace turn is a single final action and drawing is illegal there
    // (placement-only): place when an ordered-legal slot exists, otherwise
    // discard — which resolves the round instead of stalling
    // (RISE-0MVLFNI8I004PK1B AC4).
    return hasOrderedLegalPlayerPlacement(state) ? 'place' : 'discard';
  }
  if (unfilled === 0) {
    // The side is full: drawing is a legal action that hands the round to the
    // adversary; at the hand cap the discard escape replaces the old pass
    // (RISE-0MVLJDZ3H008G5VY AC1). An empty hand with an empty deck is the
    // confirmed "draw deck runs out" end.
    if (canDraw) {
      return 'draw';
    }
    return state.hand.length > 0 ? 'discard' : 'stuck';
  }
  if (state.hand.length === 0) {
    return canDraw ? 'draw' : 'stuck';
  }
  // Ordered placement (RISE-0MVLJDVY600636W9 AC4): the harness only plays an
  // ordered-legal slot — an out-of-order placement is never used as a
  // workaround, so a blocked hand draws while a draw is legal...
  if (hasOrderedLegalPlayerPlacement(state)) {
    if (canDraw && state.hand.length < unfilled) {
      return 'draw';
    }
    return 'place';
  }
  if (canDraw) {
    return 'draw';
  }
  // ...and otherwise takes the game's own discard escape (the turn is
  // draw-or-play-or-discard, RISE-0MVLFNI8I004PK1B AC3): discarding frees a
  // hand slot so the next turn may draw again instead of wedging the match.
  // A hand that is somehow empty here (no cards to play, draw or discard) can
  // only mean the deck ran out — the confirmed "draw deck runs out" end.
  return state.hand.length > 0 ? 'discard' : 'stuck';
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

/**
 * Settle a `draw`/`place`/`discard` phase back to `idle` — the turn
 * controller's settle step (the v4 state machine keeps the phase until an
 * `end-turn`). Returns the settled state, or `null` when the settle was
 * rejected (recorded as an illegal transition through `illegalTransitions`).
 * A state already in the `idle` phase is returned unchanged.
 */
function settleTurn(
  state: RisingState,
  illegalTransitions: string[],
): RisingState | null {
  if (state.phase !== 'draw' && state.phase !== 'place' && state.phase !== 'discard') {
    return state;
  }
  const ended = transition(state, { type: 'end-turn' });
  if (!ended.result.legal) {
    illegalTransitions.push(`end-turn rejected: ${ended.result.reason ?? 'unknown'}`);
    return null;
  }
  return ended.state;
}

/** The result of resolving a full board through the confirmed-loop primitives. */
interface BoardResolutionStep {
  readonly state: RisingState;
  readonly gameOver: boolean;
  /** The full per-slot resolution (the transcript and the E2E record read it). */
  readonly resolution: BoardFaceOffResolution;
  /** The ids the **death sweep** removed (face-off losers are excluded). */
  readonly deathSweptIds: readonly string[];
  /** Cards removed from the board by this resolution (losers + death sweep). */
  readonly cardsRemoved: number;
  /** The raw latest winning-card death year (before the 1916 clamp). */
  readonly latestWinningDeathYear: number;
  /** The clock advance this resolution applied (never negative). */
  readonly clockStep: number;
}

/** Copy one end-of-board `SlotFaceOff` into the harness's shared record shape. */
function recordEndOfBoardFaceOff(battle: SlotFaceOff): HarnessFaceOffRecord {
  return {
    slotIndex: battle.slotIndex,
    playerId: battle.playerId,
    adversaryId: battle.adversaryId,
    playerStrength: battle.playerStrength,
    adversaryStrength: battle.adversaryStrength,
    playerBonus: battle.playerBonus,
    adversaryBonus: battle.adversaryBonus,
    playerSupport: battle.playerSupport,
    adversarySupport: battle.adversarySupport,
    playerTotal: battle.playerTotal,
    adversaryTotal: battle.adversaryTotal,
    tie: battle.tie,
    winner: battle.winner,
    loser: battle.loser,
    loserCardId: battle.loserCardId,
    playerVp: battle.playerVp,
    adversaryVp: battle.adversaryVp,
    // An end-of-board battle removes its own losing champion; there is no
    // slot-0 both-card rule on this path.
    removedCardIds: [battle.loserCardId],
    ownStrengthVp: 0,
    bothCardVp: false,
    // The end-of-board path never disposes to a zone (only `instantFaceOff`'s
    // immediate path does), so this is always empty.
    disposals: [],
  };
}

/** Copy one immediate `ImmediateFaceOffStep` into the harness's shared record shape. */
function recordImmediateFaceOff(step: ImmediateFaceOffStep): HarnessFaceOffRecord {
  return {
    slotIndex: step.slotIndex,
    playerId: step.playerId,
    adversaryId: step.adversaryId,
    playerStrength: step.playerStrength,
    adversaryStrength: step.adversaryStrength,
    playerBonus: step.playerBonus,
    adversaryBonus: step.adversaryBonus,
    playerSupport: step.playerSupport,
    adversarySupport: step.adversarySupport,
    playerTotal: step.playerTotal,
    adversaryTotal: step.adversaryTotal,
    tie: step.tie,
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
 * Resolve a full board exactly as `TheRisingTurnController.computeBoardResolution`
 * does: per-slot face-offs, VP accrual, the monotonic death-date clock advance,
 * the death sweep and the game-over check. Pure.
 */
function resolveBoard(state: RisingState): BoardResolutionStep {
  const loopBoard = stateBoardToLoopBoard(state);
  const resolution = resolveBoardFaceOffs(loopBoard);
  const latestWinningDeathYear =
    resolution.winningDeathYears.length > 0
      ? Math.max(...resolution.winningDeathYears)
      : state.clock;
  const clock = advanceClockToLatestWinning(state.clock, resolution.winningDeathYears);
  const swept = sweepBoardByClock(resolution.swept, clock);
  const gameOver = isConfirmedGameOver(clock, state.drawDeck.length, state.adversaryDeck.length);
  const cardsRemoved = loopBoard.cards.length - swept.cards.length;
  // The death sweep's removals only: the face-off losers left `resolution.swept`
  // already, so anything missing from `swept` now was dead before the clock.
  // Key on side + id so a census can never confuse the two decks' entries.
  const survivors = new Set(swept.cards.map((card) => `${card.side}:${card.cardId}`));
  const deathSweptIds = resolution.swept.cards
    .filter((card) => !survivors.has(`${card.side}:${card.cardId}`))
    .map((card) => card.cardId);
  return {
    state: {
      ...state,
      phase: gameOver ? 'game-over' : 'idle',
      board: loopBoardToStateBoard(swept, state.board),
      playerVp: state.playerVp + resolution.playerVpGained,
      adversaryVp: state.adversaryVp + resolution.adversaryVpGained,
      clock,
      gameOver,
    },
    gameOver,
    resolution,
    deathSweptIds,
    cardsRemoved,
    latestWinningDeathYear,
    clockStep: clock - state.clock,
  };
}

/** Derive the terminal end reason from a finished state. */
function endReasonOf(state: RisingState): HeadlessEndReason {
  return state.clock >= RISING_FINAL_YEAR ? 'clock-1916' : 'deck-exhausted';
}

/**
 * Play one complete `latestDeath` headless match for `seed`.
 *
 * The loop mirrors the interactive round: one player action followed by one
 * adversary round; whichever fills the shared board triggers the end-of-board
 * resolution immediately, ending the match when the clock reaches 1916 or a
 * draw deck is exhausted. Every transition is checked for legality and the
 * loop is bounded by `maxTurns`, so a genuine deadlock is reported as
 * `'stuck'`/`'turn-cap'` rather than hanging.
 */
function runLatestDeathMatch(
  seed: Seed,
  options: HeadlessMatchOptions = {},
): HeadlessMatchSummary {
  const maxTurns = options.maxTurns ?? 2000;
  let state = createInitialState({
    seed,
    ...(options.drawDeck !== undefined ? { drawDeck: options.drawDeck } : {}),
    ...(options.startingHand !== undefined ? { startingHand: options.startingHand } : {}),
    ...(options.adversaryDeck !== undefined ? { adversaryDeck: options.adversaryDeck } : {}),
    ...(options.adversaryHand !== undefined ? { adversaryHand: options.adversaryHand } : {}),
  });
  const illegalTransitions: string[] = [];
  const clockSteps: number[] = [];
  const maskedStalls: MaskedStallRecord[] = [];
  const adversaryPlacements: AdversaryPlacementRecord[] = [];
  const faceOffs: HarnessFaceOffRecord[] = [];
  let latestWinningDeathYear = state.clock;
  let boardsResolved = 0;
  let cardsRemoved = 0;
  let endReason: HeadlessEndReason = 'turn-cap';
  let guard = 0;

  /**
   * Resolve a full board, folding the step into the match's counters and
   * records. When a transcript recorder is attached, the same face-off /
   * death-sweep / clock-advance events the turn controller records are
   * emitted (RISE-0MVPWP59I0039SCW, parent AC5).
   */
  const settleBoard = (
    previous: RisingState,
    direction: 'player-play' | 'adversary-play',
  ): void => {
    const step = resolveBoard(previous);
    state = step.state;
    boardsResolved += 1;
    cardsRemoved += step.cardsRemoved;
    clockSteps.push(step.clockStep);
    latestWinningDeathYear = Math.max(latestWinningDeathYear, step.latestWinningDeathYear);
    for (const battle of step.resolution.faceOffs) {
      faceOffs.push(recordEndOfBoardFaceOff(battle));
    }
    if (options.transcript) {
      options.transcript.recordBoardResolution(
        previous.turn,
        step.resolution,
        state.clock,
        step.deathSweptIds,
        direction,
      );
      options.transcript.recordClockAdvanced(
        previous.turn,
        previous.clock,
        state.clock,
        step.clockStep,
      );
    }
  };

  while (guard < maxTurns) {
    guard += 1;

    // ── Player action: draw or place (one action) ──
    if ((process.env.TRACE_FULL)) {
      const unfilled = state.board.filter((slot) => slot.player.length === 0).length;
      const advUnfilled = state.board.filter((slot) => slot.adversary.length === 0).length;
      console.error(`TOP guard=${guard} turn=${state.turn} phase=${state.phase} plUnfilled=${unfilled} advUnfilled=${advUnfilled} hand=${state.hand.length} deck=${state.drawDeck.length} advHand=${state.adversaryHand.length} advDeck=${state.adversaryDeck.length} clock=${state.clock}`);
    }
    const decision = playerDecision(state);
    if (decision === 'stuck') {
      if ((process.env.TRACE_STUCK)) {
        const unfilled = state.board.filter((slot) => slot.player.length === 0).length;
        console.error(`STUCK seed=${seed} phase=${state.phase} turn=${state.turn} unfilled=${unfilled} hand=${state.hand.length} deck=${state.drawDeck.length} adversaryHand=${state.adversaryHand.length} adversaryDeck=${state.adversaryDeck.length} clock=${state.clock} pvp=${state.playerVp} avp=${state.adversaryVp}`);
      }
      // The hand and the draw deck are both exhausted (whether or not the
      // player still has an unfilled slot): the confirmed loop ends the match
      // "when a draw deck runs out", so this is a legitimate deck-exhaustion
      // end decided by the current victory-point totals — NOT an internal
      // hard-fail (kept distinct from a rejected-transition deadlock) and not a
      // dead-end (there is genuinely no card left to play, draw or discard).
      endReason = 'deck-exhausted';
      break;
    }
    if (decision === 'draw') {
      const drawn = drawCard(state);
      if (!drawn.result.legal) {
        illegalTransitions.push(`player draw rejected: ${drawn.result.reason ?? 'unknown'}`);
        endReason = 'stuck';
        break;
      }
      state = drawn.state;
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
      // A discard leaves the state in the `discard` phase until the turn is
      // ended (the controller's own settle step). Settle it here so the
      // adversary round starts from a phase it accepts — the discard was this
      // turn's player action.
      const settledPlayer = settleTurn(state, illegalTransitions);
      if (settledPlayer === null) {
        endReason = 'stuck';
        break;
      }
      state = settledPlayer;
    } else if (decision === 'place') {
      const choice = playerOrderedChoice(state);
      if (choice === null) {
        // The decision promised an ordered-legal placement but the choice came
        // back empty — a genuine dead-end the ordering/discard rules did not
        // remove (both predicates share `canPlaceInOrder`, so this is a bug the
        // sweep must surface, not a case to fudge).
        maskedStalls.push({ side: 'player', turn: state.turn, clock: state.clock });
        if ((process.env.TRACE_PASS)) {
          console.error(`PASS seed=${seed} turn=${state.turn} clock=${state.clock} hand=${state.hand.length} deck=${state.drawDeck.length} (decision=place but no ordered-legal placement)`);
        }
        endReason = 'masked-stall';
        break;
      }
      const spiritId = choice.spiritId;
      const slotIndex = choice.slotIndex;
      const placed = transition(state, {
        type: 'place-spirit',
        slotIndex,
        placement: placementFor(spiritId),
      });
      if (!placed.result.legal) {
        illegalTransitions.push(`player place rejected: ${placed.result.reason ?? 'unknown'}`);
        endReason = 'stuck';
        break;
      }
      state = placed.state;
    }

    // A player play may fill the board and resolve immediately.
    if (state.phase === 'board-resolution') {
      settleBoard(state, 'player-play');
    }
    if (state.gameOver) {
      endReason = endReasonOf(state);
      break;
    }

    // ── Adversary round: one deterministic draw, place or discard ──
    const adversaryTurnState = state;
    const round = playAdversaryRound(state);
    if (!round.result.legal) {
      if (adversarySideFull(round.state)) {
        // The adversary's side is full, so no placement exists. The side is
        // **not** dead-ended though: drawing is a legal action while one is
        // legal, and the discard is the escape at the hand cap — the same
        // policy `adversaryDecision` uses when it cannot place
        // (RISE-0MVLJDZ3H008G5VY AC1/AC2, replacing the pre-change pass that
        // merely handed the turn back). The player's action phase is settled
        // to `idle` first, exactly as the turn controller settles a turn
        // before the adversary acts, because the discard transition accepts
        // only idle/place/grace.
        const settled = settleTurn(state, illegalTransitions);
        if (settled === null) {
          endReason = 'stuck';
          break;
        }
        state = settled;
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
          const discard = adversaryDiscardCard(state);
          if (!discard.result.legal) {
            illegalTransitions.push(
              `adversary discard rejected: ${discard.result.reason ?? 'unknown'}`,
            );
            endReason = 'stuck';
            break;
          }
          state = discard.state;
        } else {
          // No draw and no discard: the adversary's hand and deck are both
          // spent, so the confirmed "draw deck runs out" end applies.
          endReason = 'deck-exhausted';
          break;
        }
        // The draw/discard was the adversary's own action: settle it so the
        // player may act again from the idle phase.
        const settledRound = settleTurn(state, illegalTransitions);
        if (settledRound === null) {
          endReason = 'stuck';
          break;
        }
        state = settledRound;
        continue;
      }
      if (process.env.DUMP_STATE) {
        console.error('DUMP_STATE_BEGIN');
        console.error(JSON.stringify(state));
        console.error('DUMP_STATE_END');
      }
      if (
        state.adversaryHand.length === 0 &&
        state.adversaryDeck.length === 0
      ) {
        // The adversary has exhausted hand and deck with no legal action left:
        // the confirmed loop ends the match "when a draw deck runs out" (a
        // legitimate end, mirroring the player branch) — not an internal
        // hard-fail.
        if ((process.env.TRACE_STUCK)) {
          console.error(`ADV-EMPTY seed=${seed} phase=${state.phase} turn=${state.turn} clock=${state.clock} pvp=${state.playerVp} avp=${state.adversaryVp}`);
        }
        endReason = 'deck-exhausted';
        break;
      }
      illegalTransitions.push(`adversary round rejected: ${round.result.reason ?? 'unknown'}`);
      endReason = 'stuck';
      break;
    }
    state = round.state;

    // Record the placement (and its coexistence verdict) for the seeded
    // whole-match invariant tests (RISE-0MVLFQGU7002K8KY).
    if (round.play.adversaryId !== null && round.play.slotIndex !== null) {
      const slotIndex = round.play.slotIndex;
      const adversaryId = round.play.adversaryId;
      const spiritId = topOfStack(adversaryTurnState.board, slotIndex, 'player')?.spiritId ?? null;
      const evaluation = evaluateAdversaryPlacement(
        adversaryTurnState,
        slotIndex,
        adversaryId,
      );
      const placedAdversary = ADVERSARIES.find(
        (candidate) => candidate.id === adversaryId,
      );
      adversaryPlacements.push({
        slotIndex,
        adversaryId,
        spiritId,
        contested: spiritId !== null,
        coexisting: evaluation?.coexisting ?? false,
        ordered:
          placedAdversary === undefined
          || canPlaceInOrder(
            stateBoardToLoopBoard(adversaryTurnState),
            slotIndex,
            deathYear(placedAdversary),
          ),
        sacrifice:
          scoreSacrificePlacement(adversaryTurnState, slotIndex, adversaryId)?.worthIt ?? false,
      });
    }

    if (state.phase === 'board-resolution') {
      settleBoard(state, 'adversary-play');
    }
    if (state.gameOver) {
      endReason = endReasonOf(state);
      break;
    }

    // ── Settle the round back to idle so the player may act again ──
    // The `discard` phase is included: the adversary may now take the discard
    // escape (RISE-0MVLJDY46000S9I7 AC5), and a lingering `discard` phase
    // would reject the player's next placement (`place-spirit` accepts only
    // idle/place/grace), exactly as the turn controller settles it.
    const settled = settleTurn(state, illegalTransitions);
    if (settled === null) {
      endReason = 'stuck';
      break;
    }
    state = settled;
  }

  // Mirror the turn controller: a match-ending resolution stamps the game end
  // and finalizes the transcript (the deck-exhaustion ends that never set
  // `gameOver` are rule ends, not board resolutions, and record no game-end).
  if (options.transcript && state.gameOver) {
    options.transcript.recordGameEnd(state);
    options.transcript.finalize(options.transcript.buildResult(state));
  }

  return {
    seed,
    mechanic: 'latestDeath',
    finalState: state,
    gameOver: state.gameOver || endReason === 'clock-1916' || endReason === 'deck-exhausted',
    endReason,
    boardsResolved,
    turns: state.turn,
    clock: state.clock,
    playerVp: state.playerVp,
    adversaryVp: state.adversaryVp,
    cardsRemoved,
    outcome: evaluateConfirmedMatchOutcome(state.playerVp, state.adversaryVp),
    illegalTransitions,
    maskedStalls,
    adversaryPlacements,
    // The end-of-board cadence keeps its winner on the board and disposes
    // nothing, so no card can return from a deck bottom here.
    winnerReentries: [],
    faceOffs,
    discards: {
      player: state.playerDiscard.length,
      adversary: state.adversaryDiscard.length,
    },
    latestWinningDeathYear,
    clockSteps,
    immediateFaceOffs: 0,
    timelineShifts: 0,
  };
}

/**
 * Settle the legacy round phases out of the `progressiveFaceOff` loop.
 *
 * Mirrors `TheRisingTurnController.settleProgressivePhase`: the v4 machine still
 * models the retired end-of-board cadence, so a placement or discard can leave
 * the shell in `grace` / `board-resolution` / `draw` / `place` / `discard`. The
 * conveyor mechanic has no grace turn and no board-resolution round, so those
 * phases are normalised back to `idle` and the clock is never touched.
 *
 * Returns `null` when an `end-turn` is rejected (recorded as an illegal
 * transition), so a caller can fail the match loudly instead of hanging.
 */
function settleProgressivePhase(
  state: RisingState,
  illegalTransitions: string[],
): RisingState | null {
  let next = state;
  if (next.phase === 'grace' || next.phase === 'board-resolution') {
    next = { ...next, phase: 'idle' };
  }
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
 * conveyor mechanic ends: one side occupies the last slot and the opposing side
 * is at {@link HAND_CAP} with no legal placement. The draw deck is deliberately
 * ignored, as the rule requires.
 */
function checkProgressiveEnd(state: RisingState): {
  readonly state: RisingState;
  readonly over: boolean;
} {
  const evaluation = evaluateProgressiveEndCondition(state);
  if (evaluation.over) {
    return { state: { ...state, phase: 'game-over', gameOver: true }, over: true };
  }
  return { state, over: false };
}

/**
 * Play one complete `progressiveFaceOff` / `instantFaceOff` headless match
 * for `seed`.
 *
 * The loop mirrors `TheRisingTurnController`'s conveyor cadence: one player
 * action (draw / place / discard) followed by one adversary round. A placement
 * that forms a contested slot resolves **immediately** through the production
 * {@link resolveImmediateFaceOffs} and {@link foldImmediateResolution}, and the
 * end condition is evaluated after every action. The death-date clock, the
 * grace turn, the end-of-board resolution and the sweep are never entered — the
 * clock stays on its start year and `boardsResolved` / `clockSteps` stay empty,
 * which is exactly what makes the two immediate mechanics comparable on turn
 * count and face-off/shift cadence instead of on clock pacing. Under
 * `instantFaceOff` every resolved card also leaves the board (winner to the
 * bottom of its owner's deck, loser to its owner's discard pile), so the
 * {@link HeadlessMatchSummary.winnerReentries} record is populated when a
 * winner is drawn again and replayed (RISE-0MVPXOHUW0084KDL AC1).
 */
function runProgressiveMatch(
  seed: Seed,
  options: HeadlessMatchOptions = {},
  mechanic: ProgressionMechanic = 'progressiveFaceOff',
): HeadlessMatchSummary {
  const maxTurns = options.maxTurns ?? 2000;
  let state = createInitialState({
    seed,
    ...(options.drawDeck !== undefined ? { drawDeck: options.drawDeck } : {}),
    ...(options.startingHand !== undefined ? { startingHand: options.startingHand } : {}),
    ...(options.adversaryDeck !== undefined ? { adversaryDeck: options.adversaryDeck } : {}),
    ...(options.adversaryHand !== undefined ? { adversaryHand: options.adversaryHand } : {}),
  });
  const illegalTransitions: string[] = [];
  const maskedStalls: MaskedStallRecord[] = [];
  const adversaryPlacements: AdversaryPlacementRecord[] = [];
  const faceOffs: HarnessFaceOffRecord[] = [];
  const winnerReentries: WinnerReentryRecord[] = [];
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
    const resolution = resolveImmediateFaceOffs(stateBoardToLoopBoard(placedState), {
      side,
      slotIndex,
    });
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
          clock: placedState.clock,
        },
      );
    }
    return fold.state;
  };

  while (guard < maxTurns) {
    guard += 1;

    // ── Player action: draw, place or discard (one action) ──
    const decision = playerDecision(state);
    if (decision === 'stuck') {
      // The hand and the deck are both spent: no card is left to draw, place or
      // discard. The clock never ends this mechanic, so the only honest report
      // is deck exhaustion — the same rule-end the interactive loop reaches.
      endReason = 'deck-exhausted';
      break;
    }
    if (decision === 'draw') {
      const drawn = drawCard(state);
      if (!drawn.result.legal) {
        illegalTransitions.push(`player draw rejected: ${drawn.result.reason ?? 'unknown'}`);
        endReason = 'stuck';
        break;
      }
      state = drawn.state;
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
    } else {
      const choice = playerOrderedChoice(state);
      if (choice === null) {
        maskedStalls.push({ side: 'player', turn: state.turn, clock: state.clock });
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
      state = cascaded;
    }

    // The end condition is evaluated after **every** action (parent AC5).
    const checked = checkProgressiveEnd(state);
    state = checked.state;
    if (checked.over) {
      endReason = 'last-slot';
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
    const round = playAdversaryRound(state);
    if (!round.result.legal) {
      if (adversarySideFull(round.state)) {
        // A full adversary side has no placement; drawing or discarding is the
        // legal action (the same escape the latestDeath path uses).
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
          const discard = adversaryDiscardCard(state);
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
        state = roundEnd.state;
        if (roundEnd.over) {
          endReason = 'last-slot';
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

    // Record the placement (and its coexistence verdict) exactly as the
    // latestDeath path does, so the whole-match invariant tests can read it.
    if (round.play.adversaryId !== null && round.play.slotIndex !== null) {
      const slotIndex = round.play.slotIndex;
      const adversaryId = round.play.adversaryId;
      const spiritId = topOfStack(adversaryTurnState.board, slotIndex, 'player')?.spiritId ?? null;
      const evaluation = evaluateAdversaryPlacement(
        adversaryTurnState,
        slotIndex,
        adversaryId,
      );
      const placedAdversary = ADVERSARIES.find(
        (candidate) => candidate.id === adversaryId,
      );
      adversaryPlacements.push({
        slotIndex,
        adversaryId,
        spiritId,
        contested: spiritId !== null,
        coexisting: evaluation?.coexisting ?? false,
        ordered:
          placedAdversary === undefined
          || canPlaceInOrder(
            stateBoardToLoopBoard(adversaryTurnState),
            slotIndex,
            deathYear(placedAdversary),
          ),
        sacrifice:
          scoreSacrificePlacement(adversaryTurnState, slotIndex, adversaryId)?.worthIt ?? false,
      });
      const cascaded = applyCascade(state, 'adversary', slotIndex);
      if (cascaded === null) {
        endReason = 'stuck';
        break;
      }
      state = cascaded;
    }

    const roundEnd = checkProgressiveEnd(state);
    state = roundEnd.state;
    if (roundEnd.over) {
      endReason = 'last-slot';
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
      || endReason === 'last-slot'
      || endReason === 'deck-exhausted',
    endReason,
    boardsResolved: 0,
    turns: state.turn,
    clock: state.clock,
    playerVp: state.playerVp,
    adversaryVp: state.adversaryVp,
    cardsRemoved,
    outcome: evaluateConfirmedMatchOutcome(state.playerVp, state.adversaryVp),
    illegalTransitions,
    maskedStalls,
    adversaryPlacements,
    winnerReentries,
    faceOffs,
    discards: {
      player: state.playerDiscard.length,
      adversary: state.adversaryDiscard.length,
    },
    latestWinningDeathYear: state.clock,
    clockSteps: [],
    immediateFaceOffs,
    timelineShifts,
  };
}

/**
 * Play one complete headless match for `seed` under either progression
 * mechanic (RISE-0MVM8CU5F00909WK).
 *
 * The switch is explicit and defaults to the build-resolved mechanic
 * ({@link getProgressionMechanic}), so a sweep measures what the build ships
 * unless the caller asks for the other mechanic. `latestDeath` keeps the
 * documented clock cadence; `progressiveFaceOff` / `instantFaceOff` drive the
 * immediate cascade and the last-slot end condition, differing only in the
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
  // resolver for the duration of the match — otherwise a `latestDeath` match
  // would be played by a `progressiveFaceOff` policy on an unfixed build.
  // Restore whatever the caller had pinned (a suite may pin the legacy mechanic
  // for its fixtures), never unconditionally clear it.
  const previous = getProgressionMechanic();
  setProgressionMechanicOverride(requested);
  try {
    return requested === 'latestDeath'
      ? runLatestDeathMatch(seed, options)
      : runProgressiveMatch(seed, options, requested);
  } finally {
    setProgressionMechanicOverride(previous);
  }
}

/**
 * Cadence statistics for a batch of headless matches
 * (RISE-0MVJZB2HT00239HH, AC1).
 *
 * Pure aggregation over {@link HeadlessMatchSummary} values — it measures the
 * confirmed loop's cadence, it does not change it.
 *
 * **Overshoot semantics (RISE-0MVKU0XAY0082QO6, AC3).** `overshootMatches` /
 * `overshootRate` count matches whose **stored end clock** is after
 * {@link RISING_FINAL_YEAR} — the accepted decision's definition
 * (`docs/balance/confirmed-clock-cadence-decision.md`, finding 4) and the
 * retune target (0% after the 1916 clamp). `rawOvershootMatches` /
 * `rawOvershootRate` count the **raw cadence input** — matches whose latest
 * winning-card death year is after 1916 — which neither the 300-year step cap
 * nor the clamp can change; they are reported for traceability, not as a
 * balance target.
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
  /** Matches that ended at the 1916 clock cap. */
  readonly clockCapMatches: number;
  /** Matches that ended by the `progressiveFaceOff` last-slot condition. */
  readonly lastSlotMatches: number;
  /** Matches that ended by deck exhaustion. */
  readonly deckExhaustedMatches: number;
  /** Mean immediate face-off steps per match (the `progressiveFaceOff` cadence; 0 under `latestDeath`). */
  readonly averageImmediateFaceOffs: number;
  /** Mean slot-0 timeline shifts per match (the `progressiveFaceOff` cadence; 0 under `latestDeath`). */
  readonly averageTimelineShifts: number;
  /**
   * Frequency of the +1 chronological bonus across the batch's resolved
   * face-offs (RISE-0MVPXOHUW0084KDL AC2). The balance risk the parent epic
   * flagged is that a sparse board can leave a card "spent" before it holds a
   * slot long enough to earn the bonus, so the sweep records how often the
   * bonus actually fires rather than assuming it is reachable.
   */
  readonly chronologicalBonus: Readonly<{
    /** How many face-offs were resolved across the batch. */
    readonly faceOffs: number;
    /** Face-offs in which at least one side received the +1 chronological bonus. */
    readonly bonusFaceOffs: number;
    /** Share of face-offs with at least one chronological bonus, in `[0, 1]`. */
    readonly bonusRate: number;
    /** Mean bonuses per face-off (`0..2`, since both sides may each fire +1). */
    readonly averageBonuses: number;
  }>;
  /** Matches whose **stored end clock** is after 1916 (the balance target). */
  readonly overshootMatches: number;
  /** Share of matches whose stored end clock is after 1916, in `[0, 1]`. */
  readonly overshootRate: number;
  /** Matches whose **raw** latest winning death year is after 1916 (the input). */
  readonly rawOvershootMatches: number;
  /** Share of matches whose raw latest winning death year is after 1916. */
  readonly rawOvershootRate: number;
  /** Mean per-board clock advance across every board resolved. */
  readonly averageClockStep: number;
  /** Largest single-board clock advance. */
  readonly maxClockStep: number;
  /** 95th-percentile single-board clock advance. */
  readonly p95ClockStep: number;
}

/** Round to `places` decimals (avoids float noise in reported figures). */
function round(value: number, places = 4): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

/** A percentile (`p` in `[0, 1]`) of an ascending-sorted numeric sample. */
function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) {
    return 0;
  }
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index] ?? 0;
}

/** Aggregate cadence statistics across a batch of headless matches. */
export function summariseCadence(
  summaries: readonly HeadlessMatchSummary[],
): CadenceSummary {
  const matches = summaries.length;
  const boards = summaries.map((summary) => summary.boardsResolved).sort((a, b) => a - b);
  const steps = summaries.flatMap((summary) => [...summary.clockSteps]).sort((a, b) => a - b);
  const endReasons: Record<HeadlessEndReason, number> = {
    'clock-1916': 0,
    'last-slot': 0,
    'deck-exhausted': 0,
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
  const overshootMatches = summaries.filter(
    (summary) => summary.clock > RISING_FINAL_YEAR,
  ).length;
  const rawOvershootMatches = summaries.filter(
    (summary) => summary.latestWinningDeathYear > RISING_FINAL_YEAR,
  ).length;
  const totalSteps = steps.reduce((total, step) => total + step, 0);
  const medianBoards =
    matches === 0
      ? 0
      : matches % 2 === 1
        ? (boards[(matches - 1) / 2] ?? 0)
        : ((boards[matches / 2 - 1] ?? 0) + (boards[matches / 2] ?? 0)) / 2;
  const faceOffs = summaries.flatMap((summary) => summary.faceOffs);
  const bonusFaceOffs = faceOffs.filter(
    (faceOff) => faceOff.playerBonus > 0 || faceOff.adversaryBonus > 0,
  ).length;
  const bonuses = faceOffs.reduce(
    (total, faceOff) => total + faceOff.playerBonus + faceOff.adversaryBonus,
    0,
  );

  return {
    matches,
    mechanic,
    averageBoards: matches === 0 ? 0 : round(boards.reduce((total, count) => total + count, 0) / matches),
    medianBoards: round(medianBoards),
    endReasons,
    clockCapMatches: endReasons['clock-1916'],
    lastSlotMatches: endReasons['last-slot'],
    deckExhaustedMatches: endReasons['deck-exhausted'],
    averageImmediateFaceOffs: meanOf(summaries.map((summary) => summary.immediateFaceOffs)),
    averageTimelineShifts: meanOf(summaries.map((summary) => summary.timelineShifts)),
    chronologicalBonus: {
      faceOffs: faceOffs.length,
      bonusFaceOffs,
      bonusRate: faceOffs.length === 0 ? 0 : round(bonusFaceOffs / faceOffs.length),
      averageBonuses: faceOffs.length === 0 ? 0 : round(bonuses / faceOffs.length, 2),
    },
    overshootMatches,
    overshootRate: matches === 0 ? 0 : round(overshootMatches / matches),
    rawOvershootMatches,
    rawOvershootRate: matches === 0 ? 0 : round(rawOvershootMatches / matches),
    averageClockStep: steps.length === 0 ? 0 : round(totalSteps / steps.length, 2),
    maxClockStep: steps.length === 0 ? 0 : (steps[steps.length - 1] ?? 0),
    p95ClockStep: percentile(steps, 0.95),
  };
}

/** The seed prefix the committed sweeps use (`rising-sweep-0`, `rising-sweep-1`, …). */
export const DEFAULT_SWEEP_SEED_PREFIX = 'rising-sweep';

/**
 * Generate a deterministic sweep seed batch: `${prefix}-0` … `${prefix}-${count - 1}`.
 *
 * The same naming the committed 250-seed test
 * (`tests/the-rising/the-rising-match.test.ts`) and
 * `scripts/rising-cadence-report.ts` have always used, exposed here so the
 * sweep entry points cannot drift apart (RISE-0MVLJDRFV009EQO7, AC3).
 */
export function sweepSeeds(
  count: number,
  prefix: string = DEFAULT_SWEEP_SEED_PREFIX,
): Seed[] {
  return Array.from({ length: Math.max(0, Math.trunc(count)) }, (_, index) => `${prefix}-${index}`);
}

/** A median of an ascending-sorted numeric sample (`0` when empty). */
function medianOf(sorted: readonly number[]): number {
  const count = sorted.length;
  if (count === 0) {
    return 0;
  }
  const middle = Math.floor(count / 2);
  return count % 2 === 1
    ? (sorted[middle] ?? 0)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

/**
 * A dead-end-aware summary of a batch of headless matches
 * (RISE-0MVLJDRFV009EQO7, AC2/AC3; elimination proved by RISE-0MVLJDZ3H008G5VY).
 *
 * Extends the cadence measurement with the **masked stalls** — the seeds on
 * which a side had no legal action at all — so a sweep can report a genuine
 * dead-end *separately* from the rule-driven `clock-1916`/`deck-exhausted`
 * ends. The first slice measured the pre-change dead-ends with this; after the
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
  /** The unchanged cadence aggregate (boards, end reasons, clock steps, …). */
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
  /** Seeds that reported an illegal transition (empty on a clean sweep). */
  readonly illegalTransitionSeeds: readonly Seed[];
  /** End-clock distribution (the clock the match ended on). */
  readonly endClock: Readonly<{
    readonly min: number;
    readonly median: number;
    readonly max: number;
    readonly average: number;
  }>;
  /** Victory-point cadence and match outcomes (ties count as player wins). */
  readonly victoryPoints: Readonly<{
    readonly playerAverage: number;
    readonly adversaryAverage: number;
    readonly playerWins: number;
    readonly ties: number;
  }>;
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
  const maskedStallSeeds: Seed[] = [];
  const maskedStallBySide: Record<MaskedStallSide, number> = { player: 0, adversary: 0 };
  const illegalTransitionSeeds: Seed[] = [];
  const discardSeeds: Seed[] = [];
  let maskedStallTurns = 0;
  let playerDiscards = 0;
  let adversaryDiscards = 0;

  for (const summary of summaries) {
    if (summary.illegalTransitions.length > 0) {
      illegalTransitionSeeds.push(summary.seed);
    }
    if (summary.discards.player > 0 || summary.discards.adversary > 0) {
      discardSeeds.push(summary.seed);
    }
    playerDiscards += summary.discards.player;
    adversaryDiscards += summary.discards.adversary;
    if (summary.maskedStalls.length === 0) {
      continue;
    }
    maskedStallSeeds.push(summary.seed);
    maskedStallTurns += summary.maskedStalls.length;
    for (const stall of summary.maskedStalls) {
      maskedStallBySide[stall.side] += 1;
    }
  }

  const endClocks = summaries.map((summary) => summary.clock).sort((a, b) => a - b);
  const totalEndClock = endClocks.reduce((total, clock) => total + clock, 0);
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
    endClock: {
      min: endClocks[0] ?? 0,
      median: round(medianOf(endClocks), 2),
      max: endClocks[endClocks.length - 1] ?? 0,
      average: summaries.length === 0 ? 0 : round(totalEndClock / summaries.length, 2),
    },
    victoryPoints: {
      playerAverage: average(summaries.map((summary) => summary.playerVp)),
      adversaryAverage: average(summaries.map((summary) => summary.adversaryVp)),
      playerWins: summaries.filter((summary) => summary.outcome.winner === 'player').length,
      ties: summaries.filter((summary) => summary.outcome.tie).length,
    },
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
