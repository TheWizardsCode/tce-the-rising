/**
 * TheRisingAnimator -- card animations for 1916: The Rising.
 *
 * Every animation is wired to the core-engine movement helpers (`dealCard`,
 * `placeCard`, `shakeIllegalMove`) so it is both animated and audible through
 * the shared `SoundManager` (AC5). When reduced motion is requested, movement
 * helpers snap to their destination and the reject feedback skips the shake —
 * but the illegal-move SFX still plays so feedback is never lost.
 *
 * Under the confirmed core loop (RISE-0MV75X0CS0059QL1) the animator covers:
 * dealing a drawn card into hand, placing a card onto a shared-board slot
 * (both the player's and the adversary's — the adversary flight adds a landing
 * reveal, RISE-0MVN2IDVL002NA9C),
 * per-slot face-off VP pops, the death sweep of removed cards, the per-pair
 * attack beat and split/dissolve of the
 * end-of-round resolution, and the final game-result sting. The retired
 * Insight pop is gone (the Memory/Insight economy is removed, AC4).
 *
 * A placement always goes through {@link TheRisingAnimator.placeOnBoard}: the
 * adversary's flight is that same entry point plus an optional landing reveal,
 * so the two sides' placement pacing and audio cannot diverge.
 *
 * @module src/scenes/TheRisingAnimator
 */

import Phaser from 'phaser';
import { dealCard, placeCard, popTextOrIcon, shakeIllegalMove } from '@ui';
import { FONT_FAMILY } from '@ui/constants';
import { safePlaySound, type SoundManager } from '@core-engine';
import { THERISING_SFX_KEYS, RISING_CARD_H, RISING_CARD_W, RISING_FACE_OFF_DEPTH, RISING_HELPER_TUCK_BADGE_DEPTH, RISING_HELPER_TUCK_BEAT_DURATION, RISING_HELPER_TUCK_DEPTH, RISING_HELPER_TUCK_HOLD_DURATION, RISING_HELPER_TUCK_RETURN_DURATION, RISING_HELPER_TUCK_SLIDE_DURATION } from './TheRisingConstants';
import type { BoardSide } from '../TheRisingOrdering';
import { getProgressionMechanic } from '../TheRisingProgression';

/** Duration (ms) of the deal/place animations. */
export const RISING_ANIM_DURATION = 380;

/**
 * Duration (ms) of the in-place reveal flip after a card lands.
 *
 * The player's drawn card flies face-down from the deck and flips face-up in
 * place once the flight lands (RISE-0MVCFRD8I007Z1W3 AC1); an adversary card
 * played from a face-down hand does the same on its board slot
 * (RISE-0MVN2IDVL002NA9C AC2). The flip is a
 * container-safe `scaleX` close/open tween ({@link TheRisingAnimator.flipCard})
 * that takes this long end-to-end (two half-duration tweens).
 */
export const RISING_FLIP_DURATION = 260;

/**
 * Total (ms) of the animated player draw: the deal flight plus the in-place
 * reveal flip (AC4).
 *
 * Browser and unit tests await this one derived constant instead of a
 * hardcoded window, so re-pacing the draw is a one-constant change.
 */
export const RISING_DEAL_FLIP_MS = RISING_ANIM_DURATION + RISING_FLIP_DURATION;

/**
 * Total (ms) of an animated adversary placement: the hand → slot flight plus
 * the in-place landing reveal flip (RISE-0MVN2IDVL002NA9C AC2).
 *
 * Browser tests await this one derived constant instead of a hardcoded
 * window, so re-pacing the placement is a one-constant change.
 */
export const RISING_PLACE_REVEAL_MS = RISING_ANIM_DURATION + RISING_FLIP_DURATION;

/** Duration (ms) of the death-sweep fade animation (confirmed loop AC4). */
export const RISING_SWEEP_DURATION = 420;

/** Duration (ms) of the winning-card fly-in to its VP counter (AC2). */
export const RISING_FLY_IN_DURATION = 460;

/** Pause (ms) between the face-off reveal and the VP fly-in (AC5). */
export const RISING_REVEAL_LANDING_GAP = 260;

// ── Attack beat (RISE-0MVFSARH7009U5P9, AC2) ───────────────
//
// Every contested pair gets one fight beat inside the existing gated
// end-of-round timeline: the winning card lunges at the losing card, a slash
// stroke crosses it, and the winner withdraws to its rest position — all
// before that slot's face-off indication panel reveals (producer answer Q2-A).
// The beat shares the existing per-slot reveal interval with the panel, so its
// durations are fixed and small enough to fit
// `RISING_END_ROUND_PAIR_BEAT_BUDGET` ({@link pairBeatFits} asserts it); the
// sequence total is never grown to make room for the fight (Q3-A).

/** Duration (ms) of the winning card's lunge toward the losing card. */
export const RISING_ATTACK_LUNGE_DURATION = 180;

/** Duration (ms) the slash stroke stays visible across the losing card. */
export const RISING_ATTACK_SLASH_DURATION = 220;

/** Duration (ms) of the winning card's withdrawal back to its rest position. */
export const RISING_ATTACK_RETURN_DURATION = 220;

// ── Split / dissolve (RISE-0MVFSAUCT004YMMO) ──────────────
//
// After the slash lands the losing card splits into two halves along the slash
// line, they separate, both fade out and are destroyed. The split runs in
// parallel with the winner's withdrawal, inside the same pair beat, so the
// gated timeline does not grow (AC3/AC5).

/** Duration (ms) of the split travel (the two halves separate apart). */
export const RISING_SPLIT_SEPARATE_DURATION = 80;

/** Duration (ms) of the dissolve fade after the halves separate. */
export const RISING_DISSOLVE_DURATION = 100;

/**
 * Total (ms) of the split-and-dissolve animation: separate, then fade.
 *
 * Runs after the pair's slash stroke (see {@link splitBeatOffset}) inside the
 * same 800 ms pair budget the attack beat already owns, so
 * `pairBeatFits([RISING_ATTACK_BEAT_DURATION, RISING_SPLIT_AND_DISSOLVE_DURATION])`
 * holds and the gated timeline never grows (AC5).
 */
export const RISING_SPLIT_AND_DISSOLVE_DURATION =
  RISING_SPLIT_SEPARATE_DURATION + RISING_DISSOLVE_DURATION;

/** Fraction of the card height each half drifts apart during the split. */
export const RISING_SPLIT_DRIFT_FRACTION = 0.18;

/** Fraction of the card width each half drifts apart during the split. */
export const RISING_SPLIT_DRIFT_FRACTION_W = 0.15;

/**
 * Width (px) of the slash stroke drawn across the losing card.
 *
 * The stroke is a bright angled cut, thick enough to read at the board's card
 * size without obscuring the losing card's face.
 */
export const RISING_SLASH_STROKE_WIDTH = 6;

/** Colour of the slash stroke (a pale steel highlight). */
export const RISING_SLASH_COLOUR = 0xf3e7c8;

/**
 * Fraction of the way to the loser the winner lunges.
 *
 * The winner stops short of the losing card — it reaches toward it without
 * covering it — so the slash stroke, not the mover, reads as the hit.
 */
export const RISING_ATTACK_LUNGE_FRACTION = 0.45;

/**
 * Total (ms) of one contested pair's attack beat: lunge → slash → withdraw.
 *
 * The three beats run in sequence, so their sum is the beat's fixed duration.
 * It must stay inside {@link RISING_END_ROUND_PAIR_BEAT_BUDGET} — the same
 * per-slot interval the face-off panel already owns (AC5).
 */
export const RISING_ATTACK_BEAT_DURATION =
  RISING_ATTACK_LUNGE_DURATION +
  RISING_ATTACK_SLASH_DURATION +
  RISING_ATTACK_RETURN_DURATION;

// ── Helper tuck beat (RISE-0MVPWP2LZ0094T7W, parent AC6) ──────────────
//
// The tuck runs **in parallel** with its pair's attack beat, so it must fit
// inside the attack beat's window to keep the gated per-pair timeline
// unchanged. A re-tune that stretches it past the attack would silently
// lengthen the pair, so this fails loudly at load time exactly like
// `pairBeatFits` does for the sequence-composed beats (AC9).
if (RISING_HELPER_TUCK_BEAT_DURATION > RISING_ATTACK_BEAT_DURATION) {
  throw new Error(
    'The helper tuck beat must fit inside the attack beat (RISE-0MVPWP2LZ0094T7W AC9).',
  );
}

// ── End-of-round pacing (F1, RISE-0MVCRFJ34004EHKC; re-paced RISE-0MVCFXSLO003GV6K)
//
// The gated end-of-round presentation plays beat-by-beat: the final placement
// that fills the shared board → death sweep → one face-off reveal per slot
// (each held long enough to read) → winning-card VP fly-in → VP pops,
// then the queued continuation callbacks release. The inter-beat pauses below
// are the step gaps; they sum with the existing per-step durations
// (RISING_ANIM_DURATION, RISING_SWEEP_DURATION, RISING_REVEAL_LANDING_GAP,
// RISING_FLY_IN_DURATION and RISING_END_ROUND_REVEAL_DURATION) to the
// full-motion total, which browser and unit tests await by constant instead of
// a hardcoded window.
//
// Provenance: the original ~3.5 s cadence was rejected on review as "still way
// too fast" — the five face-off panels appeared together in the space of a
// blink. The re-paced timeline reveals each slot in turn (0.8 s apart) and
// holds the final reveal before the VP flight, landing a little above 8 s
// under full motion.

/** Pause (ms) between the death-sweep landing and the first face-off reveal. */
export const RISING_END_ROUND_STEP_GAP_SWEEP_TO_REVEAL = 800;

/**
 * Pause (ms) between successive per-slot face-off reveals — the read time for
 * each resolved battle before the next slot lights up.
 */
export const RISING_END_ROUND_SLOT_REVEAL_INTERVAL = 800;

/**
 * Duration (ms) of each slot's face-off reveal pulse (the reveal beat).
 *
 * The reveal panel scales in over this fixed window so the resolved slot reads
 * as it joins the end-of-round presentation (F1).
 */
export const RISING_END_ROUND_REVEAL_DURATION = 300;

/**
 * Hold (ms) after the final slot's reveal pulse before the VP flight launches.
 *
 * Gives the player a beat to read the last face-off before the winning cards
 * leave the board.
 */
export const RISING_END_ROUND_REVEAL_HOLD = 700;

/**
 * Beat budget (ms) for one contested pair's fight on a non-final slot.
 *
 * The winning card's attack and the losing card's split/dissolve share this
 * slot's reveal interval with the face-off indication, so their combined
 * duration must not exceed it (AC5). This is the value later slices assert
 * against through {@link pairBeatFits}; growing a beat past it fails loudly
 * instead of silently lengthening the gated sequence.
 */
export const RISING_END_ROUND_PAIR_BEAT_BUDGET = RISING_END_ROUND_SLOT_REVEAL_INTERVAL;

/**
 * Beat budget (ms) for the final contested pair's fight.
 *
 * The final pair may also borrow the trailing read hold before the VP flight
 * launches, so its budget is the per-slot interval plus
 * {@link RISING_END_ROUND_REVEAL_HOLD} (AC5).
 */
export const RISING_END_ROUND_FINAL_PAIR_BEAT_BUDGET =
  RISING_END_ROUND_SLOT_REVEAL_INTERVAL + RISING_END_ROUND_REVEAL_HOLD;

/**
 * Whether a pair's fight beats fit inside that pair's beat budget (AC5).
 *
 * `durations` is the ordered list of beat durations (ms) composing one
 * contested pair's attack + split/dissolve. The sum must not exceed
 * {@link RISING_END_ROUND_PAIR_BEAT_BUDGET}, or — for the final pair —
 * {@link RISING_END_ROUND_FINAL_PAIR_BEAT_BUDGET}, which also allows the
 * trailing read hold. Exact-boundary sums fit (the budget is inclusive); an
 * over-budget sum is rejected so a future re-tune cannot stretch the gated
 * sequence unnoticed.
 *
 * Presentation only: this predicate reads constants and performs no tweening.
 */
export function pairBeatFits(
  durations: readonly number[],
  isFinalPair = false,
): boolean {
  const budget = isFinalPair
    ? RISING_END_ROUND_FINAL_PAIR_BEAT_BUDGET
    : RISING_END_ROUND_PAIR_BEAT_BUDGET;
  let total = 0;
  for (const duration of durations) {
    total += duration;
  }
  return total <= budget;
}

/**
 * Offset (ms) from the resolution trigger to `slotIndex`'s attack beat.
 *
 * The beat is scheduled to **end** exactly when that slot's face-off
 * indication reveals (`REVEAL_OFFSET + slot × interval`), so per pair the
 * slash lands first and the panel reveals last — the panel backdrop never
 * covers the hit (AC2, producer answer Q2-A). Composed purely from the pacing
 * constants: a re-paced interval moves the beat with the reveal. The first
 * slot's offset stays positive because the reveal offset (sweep + gap) is
 * larger than the attack beat.
 */
export function attackBeatOffset(slotIndex: number): number {
  return (
    RISING_END_ROUND_REVEAL_OFFSET +
    slotIndex * RISING_END_ROUND_SLOT_REVEAL_INTERVAL -
    RISING_ATTACK_BEAT_DURATION
  );
}

/**
 * Offset (ms) from the resolution trigger to `slotIndex`'s split/dissolve.
 *
 * The losing card only splits once its pair's slash stroke has landed — that
 * is, after the attack beat's lunge ({@link RISING_ATTACK_LUNGE_DURATION}) —
 * so the split reads as the consequence of the cut, not a parallel animation.
 * The split then completes inside the same pair beat, before that slot's
 * face-off panel reveals (AC3/AC5): the whole pair (attack + split/dissolve)
 * stays within the per-slot budget.
 */
export function splitBeatOffset(slotIndex: number): number {
  return attackBeatOffset(slotIndex) + RISING_ATTACK_LUNGE_DURATION;
}

/** Pause (ms) between the winning-card fly-in landing and the VP pops. */
export const RISING_END_ROUND_STEP_GAP_FLY_IN_TO_TOTALS = 800;

// ── progressiveFaceOff cascade (RISE-0MVM8CS9S004ADDS, AC2) ──
//
// Under `progressiveFaceOff` every contested slot resolves the moment it
// forms, and a slot-0 resolution clears both cards and shifts the timeline —
// possibly cascading. Each cascade step is sequenced through the **existing**
// per-slot cadence the gated end-of-round reveal already owns
// (`RISING_END_ROUND_SLOT_REVEAL_INTERVAL`), so a multi-step cascade plays
// out beat by beat instead of as a single jump-cut, and the sequence total is
// a derived constant browser and unit tests can await. Under a mechanic that
// does not use the cascade, {@link TheRisingAnimator.playCascadeStep} and
// {@link TheRisingAnimator.shiftTimelineCards} are no-ops (they still invoke
// their completion callbacks so a caller that skips animation never drops a
// transcript event).

/** Interval (ms) between successive cascade step presentations. */
export const RISING_CASCADE_STEP_INTERVAL = RISING_END_ROUND_SLOT_REVEAL_INTERVAL;

/** Hold (ms) after the last cascade step's shift before the gate releases. */
export const RISING_CASCADE_HOLD = RISING_END_ROUND_REVEAL_HOLD;

/**
 * Offset (ms) from the cascade commit to `stepIndex`'s presentation beat.
 *
 * The first step is presented immediately (the placement already landed);
 * each following step waits one per-slot interval so the cascade reads as
 * successive beats.
 */
export function cascadeStepOffset(stepIndex: number): number {
  return Math.max(0, stepIndex) * RISING_CASCADE_STEP_INTERVAL;
}

/** Offset (ms) from the cascade commit to the timeline shift slide. */
export function cascadeShiftOffset(stepCount: number): number {
  return cascadeStepOffset(Math.max(1, stepCount));
}

/** Total (ms) of a cascade presentation — the controller's gate-release offset. */
export function cascadeReleaseOffset(stepCount: number): number {
  return (
    cascadeShiftOffset(stepCount)
    + RISING_ANIM_DURATION
    + RISING_CASCADE_HOLD
  );
}

/**
 * Reduced-motion cascade total (ms).
 *
 * Every beat snaps instantly — no travel and no inter-beat pause — so, like
 * the end-of-round sequence, the visual total collapses to zero while the SFX
 * and completion callbacks still fire in order (AC5).
 */
export const RISING_CASCADE_REDUCED_MS = 0;

/** Hold (ms) after the VP pops before the gated continuations release. */
export const RISING_END_ROUND_TOTALS_HOLD = 800;

/** Number of board slots the reveal timeline is paced for (a full board). */
const RISING_END_ROUND_REVEAL_SLOTS = 5;

/**
 * Span (ms) of the per-slot reveal beat for a full board: the inter-slot
 * intervals plus the final slot's reveal pulse.
 */
export const RISING_END_ROUND_REVEAL_WINDOW =
  (RISING_END_ROUND_REVEAL_SLOTS - 1) * RISING_END_ROUND_SLOT_REVEAL_INTERVAL +
  RISING_END_ROUND_REVEAL_DURATION;

/** Offset (ms) from the resolution trigger to the first face-off reveal. */
export const RISING_END_ROUND_REVEAL_OFFSET =
  RISING_SWEEP_DURATION + RISING_END_ROUND_STEP_GAP_SWEEP_TO_REVEAL;

/**
 * Offset (ms) from the resolution trigger to the winning-card VP fly-in.
 *
 * The flight helper itself waits its reveal→flight gap
 * ({@link RISING_REVEAL_LANDING_GAP}) before moving the cards, so it launches
 * once every slot reveal has landed and held.
 */
export const RISING_END_ROUND_FLY_IN_OFFSET =
  RISING_END_ROUND_REVEAL_OFFSET + RISING_END_ROUND_REVEAL_WINDOW +
  RISING_END_ROUND_REVEAL_HOLD;

/** Offset (ms) from the resolution trigger to the VP pops. */
export const RISING_END_ROUND_TOTALS_OFFSET =
  RISING_END_ROUND_FLY_IN_OFFSET +
  RISING_REVEAL_LANDING_GAP +
  RISING_FLY_IN_DURATION +
  RISING_END_ROUND_STEP_GAP_FLY_IN_TO_TOTALS;

/**
 * Full-motion end-of-round sequence total (ms) — the single awaitable constant.
 *
 * The placement lead-in that triggers the resolution plus every beat and step
 * gap of the sequence sums to this fixed total. Deterministic and wall-clock
 * free: tests await the gated sequence by this constant, never a hardcoded
 * window (F1 AC3). Browser tests await this constant instead of a hardcoded
 * window, so re-pacing the sequence is a one-constant change.
 */
export const RISING_END_ROUND_TOTAL_MS =
  RISING_ANIM_DURATION + // placement that fills the board and triggers resolution
  RISING_END_ROUND_TOTALS_OFFSET + // sweep → per-slot reveals → fly-in → totals
  RISING_END_ROUND_TOTALS_HOLD; // final hold on the settled totals

/**
 * Time (ms) from the resolution trigger to the release of the gated
 * end-of-round continuation callbacks (AC2).
 *
 * The full-motion total counts the placement lead-in that triggers the
 * resolution ({@link RISING_ANIM_DURATION}); the gated timeline in the turn
 * controller starts when the resolution is committed, so its final beat —
 * and the queued `onRoundCompleted` / `onSpiritTurnSettled` / `onGameEnd`
 * release — lands this many ms later. Browser tests await
 * {@link RISING_END_ROUND_TOTAL_MS} from the triggering play; this offset is
 * the presentation-only remainder.
 */
export const RISING_END_ROUND_RELEASE_OFFSET =
  RISING_END_ROUND_TOTAL_MS - RISING_ANIM_DURATION;

/**
 * Reduced-motion end-of-round sequence total (ms).
 *
 * Under reduced motion every step snaps instantly — no travel and no
 * inter-beat pause — so the visual total collapses to zero (F1 AC2). The SFX
 * beats still play in order (see {@link playFaceOffSfxSequence}).
 */
export const RISING_END_ROUND_REDUCED_MS = 0;

/** A transformable card display object (a sprite or container). */
export type RisingCardTarget = Phaser.GameObjects.Components.Transform &
  Phaser.GameObjects.GameObject;

/**
 * One card of a losing **stack**: its container and the board point it sits at.
 *
 * A stack's members are fanned inside one slot, so each member splits about its
 * own centre — the beat then reads as the whole stack breaking apart at once
 * (RISE-0MVSRUEZ0009O4QG, parent AC5).
 */
export interface SplitAndDissolveMember {
  /** The member's card container, destroyed once both of its halves are gone. */
  readonly target: RisingCardTarget;
  /** The member's card centre in board coordinates. */
  readonly centre: { x: number; y: number };
}

/** Options for splitting and dissolving a losing card. */
export interface SplitAndDissolveOptions {
  /**
   * The losing card container that is being destroyed — the loser's
   * representative (top) card when {@link stackMembers} describes a stack, in
   * which case every member is destroyed as well.
   */
  readonly target: RisingCardTarget;
  /**
   * The point on the board where the loser sits — its card centre in board
   * coordinates. Used as the origin for the two half-card rectangles.
   */
  readonly centre: { x: number; y: number };
  /**
   * The loser's display label (its card name), painted onto each half so the
   * split card still reads as that spirit/adversary (AC3).
   */
  readonly label: string;
  /**
   * Fill colour of the two half-card rectangles, derived from the loser's
   * card face by the caller (shared spirit/adversary palette).
   */
  readonly halfColour: number;
  /**
   * Every card of the losing **stack**, bottom → top, when the loser is a stack
   * rather than a single card (RISE-0MVSRUEZ0009O4QG).
   *
   * A stack loses as **one unit**, so every member splits about its own centre
   * and the members dissolve together. The beat keeps its existing fixed length:
   * the per-member splits all run in parallel inside one
   * {@link RISING_SPLIT_AND_DISSOLVE_DURATION} sequence, never one after
   * another. Absent (or empty) splits the single {@link target} exactly as
   * before, so a one-card placement is byte-for-byte unchanged.
   */
  readonly stackMembers?: readonly SplitAndDissolveMember[];
  /**
   * Called once both halves have faded and the original target has been
   * destroyed.
   */
  readonly onComplete?: () => void;
}

/** Options for dealing a drawn spirit into the hand. */
export interface DealFromMarketOptions {
  /** The card display object to animate. */
  readonly target: RisingCardTarget;
  /** Source position (usually the draw deck). */
  readonly source: { x: number; y: number };
  /** Destination position (usually the hand). */
  readonly destination: { x: number; y: number };
  /**
   * When true, the drawn card flips face-up in place after the flight lands
   * (the player's draw). When false/absent the card lands in whatever mode
   * the renderer already paints it (the adversary's face-down draw).
   */
  readonly reveal?: boolean;
  /**
   * Called at the reveal flip's midpoint (edge-on) so the caller can swap the
   * visible face from face-down to face-up. Ignored when {@link reveal} is
   * false/absent.
   */
  readonly onReveal?: () => void;
  /** Called once the deal animation completes. */
  readonly onComplete?: () => void;
}

/**
 * Depth applied to every card of a multi-card drag fan.
 *
 * Just below {@link ../ui.DEFAULT_DRAG_DEPTH} (1000), which the drag-drop
 * manager gives the pressed card: the leader stays visibly on top of its
 * followers, while the whole gang still floats above the hand row and the
 * board cards.
 */
export const RISING_DRAG_FAN_DEPTH = 999;

/**
 * Centre-to-centre gap (px) between adjacent cards of a multi-card drag fan.
 *
 * Deliberately much tighter than the hand row's spacing ({@link RISING_CARD_W}
 * + gap): the whole gang has to stay inside one board-slot cell while it is
 * held over the timeline, so the player can read which single slot the play
 * would land in. It still reads as a fan rather than a single card.
 */
export const RISING_DRAG_FAN_GAP = 26;

/** One card carried by a multi-card drag fan. */
export interface DragFanMember {
  /** The card's display object (a hand-row container). */
  readonly target: RisingCardTarget;
  /** The card's resting hand position, restored when the drag ends. */
  readonly from: { x: number; y: number };
  /** Offset from the pressed card's centre while the fan is held. */
  readonly offset: { x: number; y: number };
  /** The card's resting depth, restored when the drag ends. */
  readonly depth: number;
}

/**
 * The per-card offsets of a multi-card drag fan, relative to the pressed card.
 *
 * The cards keep their **hand order**, so the gang reads as the selection the
 * player built: the pressed card sits at the anchor and its neighbours fan out
 * to the left and right by {@link RISING_DRAG_FAN_GAP}. A one-card play yields
 * one zero offset. Pure and deterministic, so the controller's drag wiring and
 * the animator's fan motion share one geometry instead of each deriving it.
 */
export function dragFanOffsets(
  handIndexes: readonly number[],
  leaderHandIndex: number,
  gap: number = RISING_DRAG_FAN_GAP,
): readonly { x: number; y: number }[] {
  return handIndexes.map((handIndex) => ({
    x: (handIndex - leaderHandIndex) * gap,
    y: 0,
  }));
}

/** Options for placing a spirit on a shared-board slot. */
export interface PlaceOnBoardOptions {
  /** The card display object to animate. */
  readonly target: RisingCardTarget;
  /** Destination position (the board slot). */
  readonly destination: { x: number; y: number };
  /** Called once the place animation completes. */
  readonly onComplete?: () => void;
}

/**
 * Options for flying an adversary's played card from its hand onto a
 * shared-board slot (RISE-0MVN2IDVL002NA9C).
 *
 * The flight itself is {@link PlaceOnBoardOptions} — the player's placement
 * entry point — plus an optional landing reveal, so both sides share one
 * motion and one audio beat.
 */
export interface PlaceAdversaryOnBoardOptions extends PlaceOnBoardOptions {
  /**
   * When true the card flies showing the adversary's own orange deck back
   * (`deckBackKey('adversary')`, the same back its hand and draw deck paint)
   * and flips face-up on landing (the default face-down adversary hand). When
   * false/absent the card flies face-up with no flip — a revealed hand is
   * never forced back to a card back (RISE-0MVCFSM9B0019M8L).
   */
  readonly reveal?: boolean;
  /**
   * Called at the landing flip's midpoint (edge-on) so the caller can swap the
   * visible face from face-down to face-up. Ignored when {@link reveal} is
   * false/absent.
   */
  readonly onReveal?: () => void;
}

/** Options for one contested pair's attack beat (AC2). */
export interface AttackCardOptions {
  /** The winning card that lunges and slashes. */
  readonly attacker: RisingCardTarget;
  /**
   * The point on the losing card to strike — its card centre in board
   * coordinates. The winner lunges toward it and the slash stroke is drawn
   * across it, so the caller derives it from the loser's slot centre and the
   * shared card geometry (no hardcoded positions).
   */
  readonly target: { x: number; y: number };
  /** Called once the winner is back at rest and the stroke is destroyed. */
  readonly onComplete?: () => void;
}

/**
 * One cascade step's presentation (RISE-0MVM8CS9S004ADDS AC2).
 *
 * A step is the winning card's attack beat plus, on a slot-0 both-card
 * resolution, the winner's own-card VP pop. The timeline shift itself is
 * presented by {@link TheRisingAnimator.shiftTimelineCards} after the last
 * step so the whole timeline lurches left once, as a unit (not per step).
 */
export interface CascadeStepOptions {
  /** 0-based index of the step in the cascade (for the beat cadence). */
  readonly stepIndex: number;
  /**
   * The winning card that lunges and slashes, when it still has a live board
   * sprite. A slot-0 winner leaves the board with the shift, so the attack
   * travel is skipped for it and only the VP award presents.
   */
  readonly attacker?: RisingCardTarget;
  /** The losing card's centre (the strike point), when available. */
  readonly target?: { x: number; y: number };
  /** The winning side (colours the both-card VP pop). */
  readonly winnerSide: BoardSide;
  /**
   * The extra victory points the winner scored for its **own** card (the
   * slot-0 both-card rule); `0` on a non-slot-0 step, which suppresses the
   * pop.
   */
  readonly bothCardVp: number;
  /** Where the both-card `+N VP` pop appears (defaults to no pop when absent). */
  readonly vpAt?: { x: number; y: number };
  /** Called once the step's beat completes (or immediately under reduced motion). */
  readonly onComplete?: () => void;
}

/** One surviving card's slide after a slot-0 conveyor shift. */
export interface TimelineShiftCardMove {
  /** The card display object to slide. */
  readonly target: RisingCardTarget;
  /** The card's pre-shift resting position. */
  readonly from: { x: number; y: number };
  /** The card's post-shift resting position. */
  readonly to: { x: number; y: number };
}

/**
 * One support helper's tuck-and-return move (parent AC6).
 *
 * The move is fully resolved by the caller (the turn controller) from the
 * resolution record and the board geometry: the helper's current resting
 * position (`from`), the point behind the contested card it slides to (`to`)
 * and its **base** strength for the read-out badge. The animator only tweens
 * it and paints the badge — it re-derives neither eligibility nor geometry.
 */
export interface HelperTuckMove {
  /** The helper's spirit/adversary card id. */
  readonly cardId: string;
  /** The helper's rendered board card (a sprite or container). */
  readonly target: RisingCardTarget;
  /** The helper's **base** strength (`1`–`3`), shown by the badge (AC6). */
  readonly strength: number;
  /** The helper's current resting position (its board slot). */
  readonly from: { x: number; y: number };
  /** The point behind the contested card the helper slides to. */
  readonly to: { x: number; y: number };
}

/**
 * The helper tuck-and-return beat for one contested slot (parent AC6).
 *
 * One call presents one side's eligible helpers (up to two, end slots one);
 * the controller invokes it once per side per resolved slot so each side's
 * helpers step in behind their own champion.
 */
export interface HelperTuckOptions {
  /** The contested slot whose face-off these helpers support. */
  readonly slotIndex: number;
  /** The helpers to tuck (one move each). */
  readonly moves: readonly HelperTuckMove[];
  /** Called once every move's tuck-and-return has completed. */
  readonly onComplete?: () => void;
}

/**
 * Drives card movement and feedback animations for The Rising.
 */
export class TheRisingAnimator {
  /** When true, movement snaps and the reject shake is skipped. */
  reducedMotion = false;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly soundManager: SoundManager | null,
  ) {}

  /**
   * Flip a container card in place with a container-safe `scaleX` close/open
   * tween (RISE-0MVCFRD8I007Z1W3 AC2).
   *
   * Spirit/adversary cards are custom `Container`s with no `setTexture()`
   * component, so the shared Image/Sprite-only `flipCard` helper cannot be
   * used. The card closes to edge-on (scaleX → 0), runs the `onMidpoint`
   * callback so the visible face can be swapped, then opens back to its
   * captured resting `scaleX` (HandView can compress rows, so the resting
   * value is restored, never forced to 1). Under reduced motion the card snaps
   * face-swapped instantly with no tween.
   *
   * @param target the card container to flip.
   * @param onMidpoint called at the edge-on moment (scaleX reaches 0), so the
   *        caller can swap the visible face.
   * @param onComplete called once the open tween restores the resting scaleX.
   */
  flipCard(
    target: RisingCardTarget,
    onMidpoint?: () => void,
    onComplete?: () => void,
  ): void {
    if (this.reducedMotion) {
      onMidpoint?.();
      onComplete?.();
      return;
    }
    const restingScaleX = (target as unknown as { scaleX?: number }).scaleX ?? 1;
    const half = RISING_FLIP_DURATION / 2;
    this.scene.tweens.add({
      targets: target as unknown as object,
      scaleX: 0,
      duration: half,
      ease: 'Sine.in',
      onComplete: () => {
        onMidpoint?.();
        this.scene.tweens.add({
          targets: target as unknown as object,
          scaleX: restingScaleX,
          duration: half,
          ease: 'Sine.out',
          onComplete: () => {
            onComplete?.();
          },
        });
      },
    });
  }

  /**
   * Animate a drawn spirit being dealt from the draw deck into the hand.
   *
   * Plays `sfx-card-draw` at the start; when {@link DealFromMarketOptions.reveal}
   * is set the card flies face-down and then flips face-up in place, with the
   * reveal sound (`sfx-card-flip`) played once at the flip's start — moved off
   * `dealCard`'s `end` so it is never doubled. Under reduced motion the card
   * snaps to its destination and the animator plays the deal + reveal beats
   * itself (the core helper plays no sfx in its reduced-motion branch).
   */
  dealFromMarket(options: DealFromMarketOptions): Phaser.Tweens.Tween {
    const reveal = options.reveal ?? false;
    // When revealing, the reveal sound moves to the flip; otherwise it stays
    // on the deal's `end` (the existing non-reveal contract).
    const sfx = reveal
      ? { start: THERISING_SFX_KEYS.SPIRIT_DEAL }
      : { start: THERISING_SFX_KEYS.SPIRIT_DEAL, end: THERISING_SFX_KEYS.SPIRIT_REVEAL };

    const tween = dealCard({
      scene: this.scene,
      target: options.target,
      sourceX: options.source.x,
      sourceY: options.source.y,
      destX: options.destination.x,
      destY: options.destination.y,
      duration: RISING_ANIM_DURATION,
      reducedMotion: this.reducedMotion,
      soundManager: this.soundManager,
      sfx,
    });

    if (reveal && this.reducedMotion) {
      // dealCard snaps with no sfx in its reduced-motion branch, so the
      // animator plays both beats itself (the `rejectPlacement` pattern).
      this.playSfx(THERISING_SFX_KEYS.SPIRIT_DEAL);
      options.onReveal?.();
      this.playSfx(THERISING_SFX_KEYS.SPIRIT_REVEAL);
      this.scheduleCompletion(options.onComplete, RISING_ANIM_DURATION);
      return tween;
    }

    if (reveal) {
      // Flight then flip: the flip (and its reveal beat) starts only after
      // the deal duration has elapsed.
      this.scheduleCompletion(() => {
        this.playSfx(THERISING_SFX_KEYS.SPIRIT_REVEAL);
        this.flipCard(options.target, options.onReveal, options.onComplete);
      }, RISING_ANIM_DURATION);
      return tween;
    }

    this.scheduleCompletion(options.onComplete, RISING_ANIM_DURATION);
    return tween;
  }

  /**
   * Animate a drawn adversary card being dealt from the adversary deck into
   * its hand (RISE-0MVCFRD8I007Z1W3 AC3).
   *
   * The card flies from the adversary deck centre to its hand slot and lands
   * **without** a flip — the adversary hand keeps whatever mode the renderer
   * currently paints (face-down by default), never forcing faces. Plays the
   * draw SFX at the start; no reveal beat (the reveal is player-only). Under
   * reduced motion the card snaps and the animator plays the draw beat
   * itself (the core helper plays no sfx in its reduced-motion branch).
   */
  dealAdversaryCard(options: DealFromMarketOptions): Phaser.Tweens.Tween {
    const tween = dealCard({
      scene: this.scene,
      target: options.target,
      sourceX: options.source.x,
      sourceY: options.source.y,
      destX: options.destination.x,
      destY: options.destination.y,
      duration: RISING_ANIM_DURATION,
      reducedMotion: this.reducedMotion,
      soundManager: this.soundManager,
      sfx: { start: THERISING_SFX_KEYS.SPIRIT_DEAL },
    });
    if (this.reducedMotion) {
      this.playSfx(THERISING_SFX_KEYS.SPIRIT_DEAL);
    }
    this.scheduleCompletion(options.onComplete, RISING_ANIM_DURATION);
    return tween;
  }

  /**
   * Begin carrying a multi-card drag fan
   * (RISE-0MVSRUFHX004YPO6, parent AC5).
   *
   * Every member of the selection — not just the pressed card — is moved to
   * the anchor plus its own fan offset and raised to
   * {@link RISING_DRAG_FAN_DEPTH}, so the player sees the **size and shape** of
   * the whole play before release. The drag-drop manager moves the pressed
   * card; {@link moveDragFan} keeps the rest of the gang with it.
   *
   * Position-only presentation: no rules state is read or written.
   */
  beginDragFan(members: readonly DragFanMember[], anchor: { x: number; y: number }): void {
    members.forEach((member, index) => {
      member.target.x = anchor.x + member.offset.x;
      member.target.y = anchor.y + member.offset.y;
      const target = member.target as unknown as {
        setDepth?: (depth: number) => void;
      };
      // Later members sit on top: the pressed card is passed last, so it stays
      // the card under the pointer's fingertip.
      target.setDepth?.(RISING_DRAG_FAN_DEPTH - (members.length - 1 - index));
    });
  }

  /**
   * Keep the whole drag fan under the pointer as it moves.
   *
   * Applied instantly (the pointer drives it frame by frame), so the gang
   * never lags behind the pressed card and the drop hover always matches the
   * cards the player is holding.
   */
  moveDragFan(members: readonly DragFanMember[], anchor: { x: number; y: number }): void {
    for (const member of members) {
      member.target.x = anchor.x + member.offset.x;
      member.target.y = anchor.y + member.offset.y;
    }
  }

  /**
   * End a multi-card drag fan: every member snaps back to its resting hand
   * position and depth.
   *
   * Deliberately instant rather than tweened: on a successful drop the state
   * swap repaints (and destroys) these sprites on the same tick — each card's
   * own landing flight starts from its captured hand position — and on a
   * refused drop the pressed card's snap-back tween would otherwise leave the
   * followers drifting separately. Reduced motion behaves identically because
   * there is no motion to suppress.
   */
  endDragFan(members: readonly DragFanMember[]): void {
    for (const member of members) {
      member.target.x = member.from.x;
      member.target.y = member.from.y;
      const target = member.target as unknown as {
        setDepth?: (depth: number) => void;
      };
      target.setDepth?.(member.depth);
    }
  }

  /**
   * Animate a hand card snapping onto its shared-board slot.
   *
   * Plays `sfx-card-swap` at the start of the placement motion. This is the
   * single placement entry point: the adversary's flight
   * ({@link placeAdversaryOnBoard}) delegates to it.
   */
  placeOnBoard(options: PlaceOnBoardOptions): Phaser.Tweens.Tween {
    const tween = placeCard({
      scene: this.scene,
      target: options.target,
      destX: options.destination.x,
      destY: options.destination.y,
      duration: RISING_ANIM_DURATION,
      reducedMotion: this.reducedMotion,
      soundManager: this.soundManager,
      sfx: { start: THERISING_SFX_KEYS.SPIRIT_PLACE },
    });
    this.scheduleCompletion(options.onComplete, RISING_ANIM_DURATION);
    return tween;
  }

  /**
   * Fly an adversary's played card from its hand slot onto the chosen
   * shared-board slot, revealing its face on landing
   * (RISE-0MVN2IDVL002NA9C AC1/AC2/AC4).
   *
   * The flight **is** {@link placeOnBoard}: same `placeCard` snap, same
   * {@link RISING_ANIM_DURATION} and the same `sfx-card-swap` beat, so the
   * player's and the adversary's placements cannot diverge in pace or audio.
   * All this entry point adds is the optional landing reveal — a
   * container-safe {@link flipCard} over {@link RISING_FLIP_DURATION} whose
   * midpoint lets the caller drop the card-back overlay and show the face.
   *
   * Under reduced motion the card lands instantly: no travel, no flip and no
   * added delay (the reveal is applied on the same tick), while the placement
   * beat is unchanged from the player's placement.
   *
   * Fire-and-forget: nothing waits on this flight, so a caller can hand the
   * round on immediately. A missing/destroyed target is Phaser's concern, not
   * this method's — the controller never calls it without a live sprite.
   */
  placeAdversaryOnBoard(options: PlaceAdversaryOnBoardOptions): Phaser.Tweens.Tween {
    const reveal = options.reveal ?? false;
    if (!reveal) {
      // A revealed hand flies face-up: the player's placement, unchanged.
      return this.placeOnBoard(options);
    }
    if (this.reducedMotion) {
      // Snap first (placeCard sets the destination position synchronously in
      // its reduced-motion branch), then swap the face on the same tick — no
      // travel, no flip, no added delay.
      const tween = this.placeOnBoard({
        target: options.target,
        destination: options.destination,
      });
      options.onReveal?.();
      options.onComplete?.();
      return tween;
    }
    return this.placeOnBoard({
      target: options.target,
      destination: options.destination,
      onComplete: () => {
        // The reveal starts only once the flight has landed, mirroring the
        // draw's flight-then-flip beat (RISE-0MVCFRD8I007Z1W3).
        this.flipCard(options.target, options.onReveal, options.onComplete);
      },
    });
  }

  /**
   * Fade and shrink a card away — a board removal that has no pair beat of its
   * own.
   *
   * Contested face-off losers are **not** swept here: they are detached from
   * the board sprite set before the repaint and destroyed by their own pair's
   * split/dissolve beat (RISE-0MVFSAUCT004YMMO).
   *
   * Plays no SFX (the phase's VP pops are the audio); under reduced motion the
   * card is hidden instantly.
   */
  sweepCard(
    target: RisingCardTarget,
    onComplete?: () => void,
  ): void {
    if (this.reducedMotion) {
      // Not every display object implements the Alpha component; cast narrows
      // to the optional alpha API so sprites/containers hide instantly under
      // reduced motion (non-alpha targets are no-ops).
      (target as unknown as { setAlpha?: (value: number) => void }).setAlpha?.(0);
      onComplete?.();
      return;
    }
    this.scene.tweens.add({
      targets: target as unknown as object,
      alpha: 0,
      scale: 0.4,
      duration: RISING_SWEEP_DURATION,
      ease: 'Sine.in',
      onComplete: () => {
        onComplete?.();
      },
    });
  }

  /**
   * Play rejection feedback for an illegal placement.
   *
   * Uses the shared `shakeIllegalMove` helper (which plays `sfx-illegal-move`
   * itself) for Image/Sprite targets. Spirit cards are custom-rendered
   * `Container`s with no tint component, so a container-safe position shake +
   * SFX is used instead. Under reduced motion the shake is skipped but the SFX
   * still plays, so the rejection is audible without motion.
   *
   * When `reason` (normally the rules layer's {@link LegalityResult.reason}) is
   * supplied the rejection is also **explained**: the shared core illegal-move
   * routine renders it as a transient toast, independently of the shake branch
   * (RISE-0MVPXGMQD0001DUI via CG-0MVPXFHBZ004LGEB). That covers the container
   * branch (spirit cards) and reduced motion too, where the shake never runs.
   */
  rejectPlacement(
    target: RisingCardTarget | null | undefined,
    reason?: string,
    onComplete?: () => void,
  ): void {
    if (this.reducedMotion) {
      this.playIllegalMoveSound();
      this.showRejectionReason(reason);
      onComplete?.();
      return;
    }

    const tintable = target as unknown as
      | (RisingCardTarget & { setTint?: (tint: number) => void })
      | null
      | undefined;

    if (tintable && typeof tintable.setTint === 'function') {
      shakeIllegalMove({
        scene: this.scene,
        target: tintable as Phaser.GameObjects.Image,
        soundKey: THERISING_SFX_KEYS.ILLEGAL_MOVE,
        reason,
        onComplete,
      });
      return;
    }

    if (!target) {
      this.playIllegalMoveSound();
      this.showRejectionReason(reason);
      onComplete?.();
      return;
    }

    // Container-safe shake: no tint component, so shake the x position and
    // play the illegal-move SFX ourselves (never double-played — this branch
    // does not call `shakeIllegalMove` for the animation). The explanation is
    // still routed through the shared routine as a toast-only call.
    this.playIllegalMoveSound();
    this.showRejectionReason(reason);
    const originalX = target.x;
    this.scene.tweens.add({
      targets: target as unknown as object,
      x: originalX - 5,
      duration: 50,
      yoyo: true,
      repeat: 2,
      ease: 'Sine.inOut',
      onComplete: () => {
        target.setX(originalX);
        onComplete?.();
      },
    });
  }

  /**
   * Render the rejection reason through the shared core routine, toast only.
   *
   * The container and reduced-motion branches deliberately bypass the shake
   * animation, so the reason is requested with `target: null` and `soundKey:
   * ''`: the core routine then renders just the toast (no shake, no second
   * `sfx-illegal-move` — those branches play the SFX themselves). Nothing
   * happens without a reason, so legacy callers keep their behaviour exactly.
   */
  private showRejectionReason(reason?: string): void {
    if (!reason) return;
    shakeIllegalMove({
      scene: this.scene,
      target: null,
      reason,
      soundKey: '',
    });
  }

  /**
   * Pop a `+N VP` notification for a victory-point award.
   *
   * Player awards are painted green, adversary awards crimson, so the two
   * sides are distinguishable at a glance. The shared score-reveal SFX plays
   * once regardless of reduced motion; a non-positive award is a no-op.
   */
  popVp(
    amount: number,
    side: 'player' | 'adversary',
    at?: { x: number; y: number },
  ): void {
    if (amount <= 0) return;
    this.playSfx(THERISING_SFX_KEYS.INSIGHT_REVEAL);
    if (!at) return;
    const label = side === 'player' ? `Player +${amount} VP` : `Adversary +${amount} VP`;
    void popTextOrIcon({
      scene: this.scene,
      x: at.x,
      y: at.y,
      label,
      reducedMotion: this.reducedMotion,
      style: { color: side === 'player' ? '#88ff88' : '#ff8888' },
    });
  }

  /**
   * Reveal the per-slot face-off indication with a brief scale-in pulse.
   *
   * The face-off indication is static information (strength totals, divider,
   * winner highlight and `+N VP` badge), so under reduced motion it appears
   * instantly at full scale — the outcome is never hidden, just unmoved
   * (AC4). Under full motion the panel scales in so the reveal reads as the
   * start of the resolved-slot presentation.
   */
  revealFaceOffIndication(
    target: Phaser.GameObjects.Components.Transform & Phaser.GameObjects.GameObject,
    onComplete?: () => void,
  ): void {
    if (this.reducedMotion) {
      (target as unknown as { setScale?: (value: number) => void }).setScale?.(1);
      onComplete?.();
      return;
    }
    const panel = target as unknown as {
      setScale?: (value: number) => void;
      scale?: number;
    };
    panel.setScale?.(0.6);
    this.scene.tweens.add({
      targets: target as unknown as object,
      scale: 1,
      duration: RISING_END_ROUND_REVEAL_DURATION,
      ease: 'Back.easeOut',
      onComplete: () => {
        onComplete?.();
      },
    });
  }

  /**
   * Fly a winning card from its board slot into the winning side's VP
   * counter, shrinking to nothing as it arrives (AC2).
   *
   * The card tweens to the counter coordinates and scales to zero, so the
   * spatial link between the resolved slot and its victory points reads
   * clearly. Under reduced motion there is no travel — the card snaps
   * invisible immediately (AC6, the reduced-motion feature).
   *
   * Presentation only: the rules state was already settled by the caller,
   * and the onComplete callback only tidies display objects.
   */
  flyToVpCounter(
    target: RisingCardTarget,
    destination: { x: number; y: number },
    onComplete?: () => void,
  ): void {
    if (this.reducedMotion) {
      (target as unknown as { setAlpha?: (value: number) => void }).setAlpha?.(0);
      onComplete?.();
      return;
    }
    this.scene.tweens.add({
      targets: target as unknown as object,
      x: destination.x,
      y: destination.y,
      scale: 0,
      duration: RISING_FLY_IN_DURATION,
      ease: 'Sine.in',
      onComplete: () => {
        onComplete?.();
      },
    });
  }

  /**
   * Run one contested pair's attack beat (AC2 RISE-0MVFSARH7009U5P9).
   *
   * The winning card lunges toward the losing card's centre (stopping short
   * of it), a bright slash stroke is drawn across the loser at the face-off
   * depth the moment the lunge lands, and the winner withdraws to its rest
   * position before the beat completes. The slash/impact SFX fires on the hit
   * through {@link playSfx} (`SoundManager`/`safePlaySound`) and plays under
   * reduced motion too (AC11) — but under reduced motion there is no lunge and
   * no stroke: the winner does not move and the beat settles immediately
   * (AC8), so the same information arrives without the travel.
   *
   * The beats compose to {@link RISING_ATTACK_BEAT_DURATION}, which fits the
   * per-slot beat budget ({@link pairBeatFits}); the caller schedules the beat
   * so it ends when this slot's face-off indication reveals.
   */
  attackCard(options: AttackCardOptions): void {
    const { attacker, target } = options;
    if (this.reducedMotion) {
      this.playSfx(THERISING_SFX_KEYS.ATTACK_SLASH);
      options.onComplete?.();
      return;
    }
    const rest = { x: attacker.x, y: attacker.y };
    const lunge = {
      x: rest.x + (target.x - rest.x) * RISING_ATTACK_LUNGE_FRACTION,
      y: rest.y + (target.y - rest.y) * RISING_ATTACK_LUNGE_FRACTION,
    };
    this.scene.tweens.add({
      targets: attacker as unknown as object,
      x: lunge.x,
      y: lunge.y,
      duration: RISING_ATTACK_LUNGE_DURATION,
      ease: 'Sine.in',
      onComplete: () => {
        // The hit: the slash appears across the loser and the impact plays.
        this.playSfx(THERISING_SFX_KEYS.ATTACK_SLASH);
        const stroke = this.drawSlashStroke(target);
        this.scene.tweens.add({
          targets: stroke as unknown as object,
          alpha: 0,
          duration: RISING_ATTACK_SLASH_DURATION,
          ease: 'Sine.out',
          onComplete: () => {
            stroke.destroy();
          },
        });
        // Withdraw: after the stroke fades, the winner returns to rest.
        this.scene.tweens.add({
          targets: attacker as unknown as object,
          x: rest.x,
          y: rest.y,
          delay: RISING_ATTACK_SLASH_DURATION,
          duration: RISING_ATTACK_RETURN_DURATION,
          ease: 'Sine.out',
          onComplete: () => {
            options.onComplete?.();
          },
        });
      },
    });
  }

  /**
   * Present one step of a `progressiveFaceOff` cascade (AC2).
   *
   * Reuses the existing fight beat ({@link TheRisingAnimator.attackCard}) so a
   * cascade step reads exactly like an end-of-round pair and — on a slot-0
   * both-card resolution — pops the winner's own-card VP alongside it. The
   * controller schedules one call per step at {@link cascadeStepOffset}, so a
   * multi-step cascade plays out beat by beat instead of as a jump-cut.
   *
   * The cascade is owned by `progressiveFaceOff`: the mechanic is read from
   * the single resolver and the other shipped mechanic plays no cascade beat,
   * so nothing is tweened for it (AC2). Its completion callback is still
   * invoked so a caller never stalls its own sequencing. Under reduced
   * motion the beat snaps and the impact SFX still plays (the outcome is
   * audible, only travel is skipped — the existing reduced-motion contract).
   */
  playCascadeStep(options: CascadeStepOptions): void {
    if (getProgressionMechanic() === 'progressiveFaceOff') {
      this.presentCascadeStep(options);
      return;
    }
    options.onComplete?.();
  }

  /**
   * Present the cascade step itself, for the mechanic that owns it.
   *
   * Split out of {@link TheRisingAnimator.playCascadeStep} so the owning
   * mechanic is named positively at the fork: the caller decides whether the
   * cascade plays, this method plays it.
   */
  private presentCascadeStep(options: CascadeStepOptions): void {
    if (options.bothCardVp > 0) {
      this.popVp(options.bothCardVp, options.winnerSide, options.vpAt);
    }
    if (!options.attacker || !options.target) {
      // A slot-0 winner leaves the board with the shift, so there is no card
      // left to lunge: the both-card indication and VP award carry the step.
      options.onComplete?.();
      return;
    }
    this.attackCard({
      attacker: options.attacker,
      target: options.target,
      ...(options.onComplete ? { onComplete: options.onComplete } : {}),
    });
  }

  /**
   * Slide a side's eligible helpers from their board slots to tuck **behind**
   * the contested card, hold them there with their base strength visible,
   * then slide them back to their own slots (parent AC6).
   *
   * The beat runs in parallel with the pair's attack beat: its fixed total
   * {@link RISING_HELPER_TUCK_BEAT_DURATION} fits inside
   * {@link RISING_ATTACK_BEAT_DURATION}, so the tuck adds no wall-clock time
   * to the pair and the per-slot beat budget holds (AC9 — asserted by
   * `pairBeatFits` in the unit tests). Each helper is lifted below the board
   * cards ({@link RISING_HELPER_TUCK_DEPTH}) so it reads as stepping in
   * **behind** the contested card, and a base-strength badge
   * (`helper-tuck-strength-<slot>-<cardId>`) is painted above the tuck at
   * {@link RISING_HELPER_TUCK_BADGE_DEPTH} for the hold, then destroyed on
   * the return — no display object lingers past the beat (AC5). The helper's
   * own card stays on the board the whole time: support never removes a
   * helper, win or lose (AC6).
   *
   * Under reduced motion there is no travel: the same information (each
   * helper's strength and the side's support bonus) is carried by the face-off
   * panel's support read-out, which paints on the same tick — the beat
   * collapses and the callback fires immediately (AC6, the existing
   * reduced-motion contract).
   *
   * Presentation only: rules state is never touched.
   */
  tuckHelpers(options: HelperTuckOptions): void {
    const { moves } = options;
    if (moves.length === 0) {
      options.onComplete?.();
      return;
    }
    if (this.reducedMotion) {
      // No travel and no badge: the read-out on the panel paints the same
      // strengths and bonus on this tick (AC6 reduced-motion contract).
      options.onComplete?.();
      return;
    }
    const target = (move: HelperTuckMove): {
      x: number;
      y: number;
      depth?: number;
      setDepth?: (depth: number) => void;
    } => move.target as unknown as {
      x: number;
      y: number;
      depth?: number;
      setDepth?: (depth: number) => void;
    };
    let remaining = moves.length;
    for (const move of moves) {
      const card = target(move);
      // Restart from the helper's resting position (the caller captured it
      // from the live sprite, so a mid-shift helper is never tuck from a
      // stale position).
      card.x = move.from.x;
      card.y = move.from.y;
      const restDepth = card.depth ?? 0;
      card.setDepth?.(RISING_HELPER_TUCK_DEPTH);
      this.scene.tweens.add({
        targets: card as object,
        x: move.to.x,
        y: move.to.y,
        duration: RISING_HELPER_TUCK_SLIDE_DURATION,
        ease: 'Sine.inOut',
        onComplete: () => {
          const badge = this.paintHelperStrengthBadge(options.slotIndex, move);
          this.scene.tweens.add({
            targets: card as object,
            x: move.from.x,
            y: move.from.y,
            delay: RISING_HELPER_TUCK_HOLD_DURATION,
            duration: RISING_HELPER_TUCK_RETURN_DURATION,
            ease: 'Sine.inOut',
            onComplete: () => {
              // The helper returns to its slot and its depth: the board is
              // exactly as it was before the beat (AC6).
              card.setDepth?.(restDepth);
              badge.destroy();
              remaining -= 1;
              if (remaining === 0) {
                options.onComplete?.();
              }
            },
          });
        },
      });
    }
  }

  /**
   * Paint the tucked helper's base-strength badge above its tuck position
   * (parent AC6: "with its base strength visible").
   *
   * The badge is a compact bold numeral carrying the helper's base strength
   * from the move, painted at the badge depth so the partly-covered helper
   * still reads. The caller destroys it when the helper returns; nothing
   * outlives the beat.
   */
  private paintHelperStrengthBadge(
    slotIndex: number,
    move: HelperTuckMove,
  ): Phaser.GameObjects.Text {
    const badge = this.scene.add.text(
      move.to.x,
      move.to.y - RISING_CARD_H / 2,
      `${move.strength}`,
      {
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#f2ecd9',
        fontFamily: FONT_FAMILY,
      },
    );
    badge.setOrigin(0.5);
    badge.setDepth(RISING_HELPER_TUCK_BADGE_DEPTH);
    badge.setName(`helper-tuck-strength-${slotIndex}-${move.cardId}`);
    return badge;
  }

  /**
   * Slide every surviving board card one slot towards the present after a
   * slot-0 conveyor shift (AC1/AC2).
   *
   * The caller captures each card's pre-shift and post-shift resting positions
   * (the renderer repaints the shifted board before this runs), so the move is
   * presentation only: the card is placed back at {@link TimelineShiftCardMove.from}
   * and tweened to {@link TimelineShiftCardMove.to} over the existing placement
   * duration. Under reduced motion every card snaps to its destination with no
   * travel. Only `progressiveFaceOff` shifts the timeline; the other shipped
   * mechanic moves no surviving card and completes at once. The completion
   * callback fires on every path.
   */
  shiftTimelineCards(
    moves: readonly TimelineShiftCardMove[],
    onComplete?: () => void,
  ): void {
    if (getProgressionMechanic() === 'progressiveFaceOff' && moves.length > 0) {
      this.slideTimelineCards(moves, onComplete);
      return;
    }
    onComplete?.();
  }

  /**
   * Slide the surviving cards, for the mechanic that owns the shift.
   *
   * Split out of {@link TheRisingAnimator.shiftTimelineCards} so the owning
   * mechanic is named positively at the fork: the caller decides whether the
   * shift plays, this method plays it.
   */
  private slideTimelineCards(
    moves: readonly TimelineShiftCardMove[],
    onComplete?: () => void,
  ): void {
    if (this.reducedMotion) {
      for (const move of moves) {
        move.target.x = move.to.x;
        move.target.y = move.to.y;
      }
      onComplete?.();
      return;
    }
    let remaining = moves.length;
    for (const move of moves) {
      move.target.x = move.from.x;
      move.target.y = move.from.y;
      this.scene.tweens.add({
        targets: move.target as unknown as object,
        x: move.to.x,
        y: move.to.y,
        duration: RISING_ANIM_DURATION,
        ease: 'Sine.inOut',
        onComplete: () => {
          remaining -= 1;
          if (remaining === 0) {
            onComplete?.();
          }
        },
      });
    }
  }

  /**
   * Draw the angled slash stroke across the losing card at the face-off depth.
   *
   * The cut runs from the losing card's lower-left to its upper-right corner
   * (a rising backhand slash), sized from the shared card geometry
   * (`RISING_CARD_W`/`RISING_CARD_H`) so no pixel positions are hardcoded.
   * The caller fades and destroys the returned graphics when the beat ends;
   * no display object lingers past its beat (AC5).
   */
  private drawSlashStroke(centre: { x: number; y: number }): Phaser.GameObjects.Graphics {
    const graphics = this.scene.add.graphics();
    graphics.setDepth(RISING_FACE_OFF_DEPTH);
    graphics.lineStyle(RISING_SLASH_STROKE_WIDTH, RISING_SLASH_COLOUR, 1);
    const halfWidth = RISING_CARD_W / 2;
    const halfHeight = RISING_CARD_H / 2;
    graphics.beginPath();
    graphics.moveTo(centre.x - halfWidth, centre.y + halfHeight);
    graphics.lineTo(centre.x + halfWidth, centre.y - halfHeight);
    graphics.strokePath();
    return graphics;
  }

  /**
   * Play the face-off resolution SFX in presentation order (AC5).
   *
   * The reveal/impact sting fires immediately, the fly-in whoosh at the
   * reveal→flight gap, and the landing tick once the flight would land. The
   * per-pair slash/impact stings fire earlier, one per attack beat (see
   * {@link attackCard}); together the four beats (slash per pair, then
   * reveal → whoosh → tick) follow the presentation order above. All beats
   * fire through {@link playSfx} (`SoundManager`/`safePlaySound`) and play
   * **regardless of reduced motion** — the outcome is always audible, only
   * the travel is skipped (AC6). Deterministic fixed offsets keep the
   * sequence syncable by tests (AC5/AC2).
   */
  playFaceOffSfxSequence(): void {
    this.playSfx(THERISING_SFX_KEYS.FACE_OFF_REVEAL);
    this.scene.time.delayedCall(RISING_REVEAL_LANDING_GAP, () => {
      this.playSfx(THERISING_SFX_KEYS.FLOAT_IN_WHOOSH);
    });
    this.scene.time.delayedCall(RISING_REVEAL_LANDING_GAP + RISING_FLY_IN_DURATION, () => {
      this.playSfx(THERISING_SFX_KEYS.LAND_TICK);
    });
  }

  /** Play the win or loss sting for a finished session. */
  playGameResult(outcome: 'won' | 'lost' | 'in-progress'): void {
    if (outcome === 'won') {
      this.playSfx(THERISING_SFX_KEYS.GAME_WIN);
    } else if (outcome === 'lost') {
      this.playSfx(THERISING_SFX_KEYS.GAME_LOST);
    }
  }

  /**
   * Split a losing card into two halves, separate them along the slash line,
   * fade both and destroy everything (RISE-0MVFSAUCT004YMMO AC3).
   *
   * Two half-height card-coloured rectangles are created at the loser's
   * centre, one for each side of the slash, each carrying the loser's label.
   * The original container is hidden immediately so the halves read as the
   * cut card, then the halves drift apart along the slash's diagonal over
   * {@link RISING_SPLIT_SEPARATE_DURATION}, both fade over
   * {@link RISING_DISSOLVE_DURATION} and are destroyed, and finally the
   * original container is destroyed — no display object lingers past the
   * beat (AC5).
   *
   * Under reduced motion everything snaps invisible instantly — no split
   * travel, no dissolve tween (AC8).
   *
   * A losing **stack** splits as one unit: with {@link
   * SplitAndDissolveOptions.stackMembers} every member splits about its own
   * centre, all members' halves drift and fade in parallel, and the whole
   * stack is destroyed together — the beat keeps its fixed length rather than
   * growing one split per member (RISE-0MVSRUEZ0009O4QG).
   *
   * Presentation only: the rules state is untouched.
   */
  splitAndDissolveCard(options: SplitAndDissolveOptions): void {
    const { target, centre, label, halfColour, onComplete } = options;
    // A stack loses as one unit: split every member and dissolve them together
    // (parent AC5). A single-card loss is the one-member case.
    const members: readonly SplitAndDissolveMember[] =
      options.stackMembers && options.stackMembers.length > 0
        ? options.stackMembers
        : [{ target, centre }];
    if (this.reducedMotion) {
      // No split travel and no dissolve tween: the whole loser (every member of
      // a stack) is simply gone, and each original container is destroyed
      // (AC8).
      for (const member of members) {
        (member.target as unknown as { setAlpha?: (value: number) => void }).setAlpha?.(0);
        member.target.destroy();
      }
      onComplete?.();
      return;
    }

    const halfHeight = RISING_CARD_H / 2;
    // The slash runs lower-left to upper-right. Two half-height rectangles
    // tile each card (upper half above the centre line, lower half below),
    // each carrying the loser's label, then drift apart along the slash's
    // perpendicular so the card reads as split rather than merely faded.
    const driftX = RISING_CARD_W * RISING_SPLIT_DRIFT_FRACTION_W;
    const driftY = RISING_CARD_H * RISING_SPLIT_DRIFT_FRACTION;

    // Every member's halves run in parallel, so the beat's length is the fixed
    // {@link RISING_SPLIT_AND_DISSOLVE_DURATION} however deep the losing stack
    // is — the sequence never grows with the stack.
    let remaining = members.length * 2;
    const settle = (): void => {
      remaining -= 1;
      if (remaining > 0) return;
      for (const member of members) member.target.destroy();
      onComplete?.();
    };

    for (const member of members) {
      // Hide the original card so only the two halves are visible while they
      // separate; each is destroyed once every half is gone.
      (member.target as unknown as { setAlpha?: (value: number) => void }).setAlpha?.(0);
      const upperHalf = this.createSplitHalf(
        member.centre.x,
        member.centre.y - halfHeight / 2,
        halfHeight,
        halfColour,
        label,
      );
      const lowerHalf = this.createSplitHalf(
        member.centre.x,
        member.centre.y + halfHeight / 2,
        halfHeight,
        halfColour,
        label,
      );

      // Two halves, two destinations along the split diagonal: the upper half
      // drifts up-left, the lower half down-right — a clean separation around
      // the slash line.
      this.separateAndDissolve(upperHalf, { x: -driftX, y: -driftY }, settle);
      this.separateAndDissolve(lowerHalf, { x: driftX, y: driftY }, settle);
    }
  }

  /**
   * Create one half of a split card: a half-height rectangle carrying the
   * loser's label, centred on its own half of the card face.
   */
  private createSplitHalf(
    x: number,
    y: number,
    height: number,
    colour: number,
    label: string,
  ): Phaser.GameObjects.Container {
    const container = this.scene.add.container(x, y);
    container.setDepth(RISING_FACE_OFF_DEPTH - 1);

    const bg = this.scene.add.rectangle(0, 0, RISING_CARD_W, height, colour);
    bg.setStrokeStyle(2, 0x3b455c);
    container.add(bg);

    const text = this.scene.add
      .text(0, 0, label, {
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#f2ecd9',
        fontFamily: FONT_FAMILY,
        align: 'center',
        wordWrap: { width: RISING_CARD_W - 12 },
        maxLines: 1,
      })
      .setOrigin(0.5);
    container.add(text);

    return container;
  }

  /**
   * Drift one split half to its offset, then fade it out and destroy it.
   *
   * Called once per half; the second (lower) half's fade completion runs the
   * supplied `settle` callback so the original card is destroyed only after
   * both halves are gone.
   */
  private separateAndDissolve(
    half: Phaser.GameObjects.Container,
    offset: { x: number; y: number },
    onDissolved?: () => void,
  ): void {
    this.scene.tweens.add({
      targets: half as unknown as object,
      x: half.x + offset.x,
      y: half.y + offset.y,
      duration: RISING_SPLIT_SEPARATE_DURATION,
      ease: 'Sine.inOut',
      onComplete: () => {
        this.scene.tweens.add({
          targets: half as unknown as object,
          alpha: 0,
          duration: RISING_DISSOLVE_DURATION,
          ease: 'Sine.in',
          onComplete: () => {
            half.destroy();
            onDissolved?.();
          },
        });
      },
    });
  }

  /**
   * Schedule an optional completion callback after an animation.
   *
   * The core movement helpers (`dealCard` / `placeCard`) chain their own
   * sub-tweens internally and expose no completion option, so the callback is
   * timed against the helper's known total duration (and snaps to the reduced-
   * motion duration when motion is off).
   */
  private scheduleCompletion(
    onComplete: (() => void) | undefined,
    duration: number,
  ): void {
    if (!onComplete) return;
    this.scene.time.delayedCall(this.reducedMotion ? 50 : duration, onComplete);
  }

  private playIllegalMoveSound(): void {
    this.playSfx(THERISING_SFX_KEYS.ILLEGAL_MOVE);
  }

  /** Play an SFX through the shared SoundManager, falling back to scene audio. */
  private playSfx(key: string): void {
    if (this.soundManager) {
      this.soundManager.play(key);
      return;
    }
    safePlaySound(this.scene, key);
  }
}
