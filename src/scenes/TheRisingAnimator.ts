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
 * (both the player's and the adversary's — the adversary turns its card over
 * **in its hand** and then slides it face-up onto the slot,
 * RISE-0MWBX68GF0066W77), discarding a card onto its owner's discard
 * pile (the adversary's flying its back and revealing on landing,
 * RISE-0MW3MG6H30017F24), per-slot face-off VP pops, the per-pair
 * attack beat that accompanies an immediate face-off, the mutual-destruction
 * beat of a **tied** face-off (both tied cards struck down, no winner
 * flourish), the cascade that follows a slot-0 resolution, the timeline shift,
 * and the final game-result sting.
 * The old end-of-round presentation — death sweep, per-slot reveal timeline,
 * winning-card VP fly-in and split/dissolve — is **gone** with the retired
 * progression mechanic (RISE-0MVPY83CA00335W3), because nothing produces an
 * end-of-round resolution any more. The retired Insight pop is gone too (the
 * Memory/Insight economy is removed, AC4).
 *
 * A placement always goes through {@link TheRisingAnimator.placeOnBoard}: the
 * adversary's flight is that same entry point preceded by an in-hand turn-over,
 * so the two sides' placement pacing and audio cannot diverge. A discard
 * travels through the shared core `discardCard` helper's **destination** path on
 * the beat {@link RISING_DISCARD_FLIGHT_DURATION} declares (the derived total
 * {@link RISING_DISCARD_REVEAL_MS} adds the landing flip for the adversary's
 * reveal), asserted to fit the per-slot cascade beat budget. The beat plays the
 * single `SPIRIT_DISCARD` SFX itself on both the animated and the reduced-motion
 * path — the helper's destination path is silent, so a discard stays audible
 * even when reduced motion snaps it to the pile with no travel and no flip.
 *
 * @module src/scenes/TheRisingAnimator
 */

import Phaser from 'phaser';
import { dealCard, discardCard, placeCard, popTextOrIcon, shakeIllegalMove } from '@ui';
import type { DiscardCardOptions } from '@ui';
import { FONT_FAMILY } from '@ui/constants';
import { safePlaySound, type SoundManager } from '@core-engine';
import { THERISING_SFX_KEYS, RISING_CARD_H, RISING_CARD_W, RISING_FACE_OFF_DEPTH, RISING_HAND_TURN_DEPTH, RISING_HELPER_TUCK_BADGE_DEPTH, RISING_HELPER_TUCK_BEAT_DURATION, RISING_HELPER_TUCK_DEPTH, RISING_HELPER_TUCK_HOLD_DURATION, RISING_HELPER_TUCK_RETURN_DURATION, RISING_HELPER_TUCK_SLIDE_DURATION, RISING_ARENA_CARD_LIFT_DURATION, RISING_ARENA_CARD_RETURN_DURATION, RISING_ARENA_ROW_DEPTH } from './TheRisingConstants';
import { risingSfxAssetKey } from './TheRisingSfx';
import type { BoardSide } from '../TheRisingOrdering';
import { getProgressionMechanic, isImmediateFaceOffMechanic } from '../TheRisingProgression';
import type { FaceOffStackMember, ImmediateFaceOffStep, SupportBonus } from '../TheRisingRules';
import { arenaRowCentres } from './TheRisingLayoutAdapter';
import type { RisingBandLayout } from './TheRisingLayoutAdapter';

/** Duration (ms) of the deal/place animations. */
export const RISING_ANIM_DURATION = 380;

/**
 * Duration (ms) of a container-safe card flip.
 *
 * The player's drawn card flies face-down from the deck and flips face-up in
 * place once the flight lands (RISE-0MVCFRD8I007Z1W3 AC1). An adversary card
 * played from a face-down hand instead flips **in the hand**, before it slides
 * to its slot (RISE-0MWBX68GF0066W77 AC1). The flip is a container-safe
 * `scaleX` close/open tween ({@link TheRisingAnimator.flipCard}) that takes
 * this long end-to-end (two half-duration tweens).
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
 * Total (ms) of an animated adversary placement: the in-hand turn-over flip
 * plus the face-up hand → slot flight (RISE-0MWBX68GF0066W77 AC1/AC4).
 *
 * The two beats run in that order — turn the card over in the hand, then slide
 * it face-up — so the total is {@link RISING_FLIP_DURATION} +
 * {@link RISING_ANIM_DURATION}, the same 640 ms the old landing-reveal order
 * cost. Browser tests await this one derived constant instead of a hardcoded
 * window, so re-pacing the placement is a one-constant change.
 */
export const RISING_PLACE_REVEAL_MS = RISING_ANIM_DURATION + RISING_FLIP_DURATION;

// ── Discard flight (RISE-0MW18M9NJ0094BUY, AC1/AC3/AC4) ──
//
// A discarded card travels from its captured hand/board position to its
// owner's discard pile centre through the shared core `discardCard` helper's
// **destination** path (never the shrink path), so the pile's top card is
// visibly replaced by the card that left — and the discard is audible, because
// that path plays no SFX of its own.

/**
 * Duration (ms) of a discarded card's flight to its owner's discard pile.
 *
 * The pile sits inside the same presentation region as the hand and the board,
 * so the flight is no longer than the deal/place lead-in (a discard reads as
 * the same gesture as a play). It is deliberately **its own** constant rather
 * than {@link RISING_ANIM_DURATION}: an `instantFaceOff` disposal flight runs
 * inside that step's fixed cascade beat window, so re-pacing draws and plays
 * must never silently re-pace the cascade (parent AC7). It must also fit the
 * per-slot beat budget {@link pairBeatFits} asserts, the way the attack beat
 * does, so growing it fails loudly instead of stretching the cadence.
 */
export const RISING_DISCARD_FLIGHT_DURATION = 380;

/**
 * Total (ms) of an adversary discard: the flight plus the landing reveal flip.
 *
 * The adversary's hand is face-down, so its discarded card flies showing the
 * deck back and flips face-up once it lands on the public pile. Tests (and the
 * controllers that defer a settle to the landing) await this one derived
 * constant instead of a hardcoded window, so re-pacing the beat is a
 * one-constant change (AC2/AC9).
 */
export const RISING_DISCARD_REVEAL_MS =
  RISING_DISCARD_FLIGHT_DURATION + RISING_FLIP_DURATION;

// ── Attack beat (RISE-0MVFSARH7009U5P9, AC2; re-paced RISE-0MVOHUSQB000BVD6) ──
//
// Every contested pair gets one fight beat: the winning card lunges at the
// losing card, a slash stroke crosses it, and the winner withdraws to its
// rest position — all before that slot's face-off indication panel reveals
// (producer answer Q2-A). The beat shares the per-slot cadence with the
// panel, so its durations are fixed and small enough to fit
// `RISING_END_ROUND_PAIR_BEAT_BUDGET` ({@link pairBeatFits} asserts it); no
// cadence step is ever grown to make room for the fight (Q3-A).
//
// The sub-stages are separated by {@link RISING_ATTACK_STAGE_GAP} so each one
// reads on its own instead of blurring into the next (RISE-0MVOHUSQB000BVD6
// AC3).

/** Duration (ms) of the winning card's lunge toward the losing card. */
export const RISING_ATTACK_LUNGE_DURATION = 320;

/**
 * Pause (ms) between consecutive fight sub-stages (lunge→slash, slash→withdraw).
 *
 * A visible but short hold so the player can follow each stage of the fight
 * (RISE-0MVOHUSQB000BVD6 AC3, producer answer Q3-B: ~250 ms).
 */
export const RISING_ATTACK_STAGE_GAP = 250;

/** Duration (ms) the slash stroke stays visible across the losing card. */
export const RISING_ATTACK_SLASH_DURATION = 320;

/** Duration (ms) of the winning card's withdrawal back to its rest position. */
export const RISING_ATTACK_RETURN_DURATION = 320;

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
 * Total (ms) of one contested pair's attack beat: lunge → pause → slash →
 * pause → withdraw.
 *
 * The five segments run in sequence, so their sum is the beat's fixed
 * duration: 320 + 250 + 320 + 250 + 320 = 1,460 ms
 * (RISE-0MVOHUSQB000BVD6 AC3). It must stay inside
 * {@link RISING_END_ROUND_PAIR_BEAT_BUDGET} — the same per-slot interval the
 * face-off panel already owns (AC4).
 */
export const RISING_ATTACK_BEAT_DURATION =
  RISING_ATTACK_LUNGE_DURATION +
  RISING_ATTACK_STAGE_GAP +
  RISING_ATTACK_SLASH_DURATION +
  RISING_ATTACK_STAGE_GAP +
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

// ── Face-off cadence (F1, RISE-0MVCRFJ34004EHKC; re-paced RISE-0MVCFXSLO003GV6K,
//    slowed to ~2× by RISE-0MVOHUSQB000BVD6)
//
// One contested pair is presented beat-by-beat: the placement lands, the pair's
// attack beat plays, the face-off indication panel reveals, and the VP pops
// settle. The per-slot interval below is the read time between successive
// beats — the cascade after a slot-0 resolution is sequenced through the very
// same interval (see {@link RISING_CASCADE_STEP_INTERVAL}), so a multi-step
// cascade plays out beat by beat instead of as a single jump-cut.
//
// The end-of-round timeline that also used these constants — death sweep,
// per-slot reveal sweep, winning-card VP fly-in and the awaitable sequence
// total — is deleted with the retired progression mechanic
// (RISE-0MVPY83CA00335W3): immediate resolution has no board-end step to pace.
// What survives is re-paced here so a player can follow each face-off.

/**
 * Pause (ms) between successive per-slot face-off beats — the read time for
 * each resolved battle before the next slot lights up.
 *
 * Doubled from the previous 800 ms cadence (RISE-0MVOHUSQB000BVD6 AC1/AC2,
 * producer answer Q2-A: keep the 1,800 ms value).
 */
export const RISING_END_ROUND_SLOT_REVEAL_INTERVAL = 1800;

/**
 * Duration (ms) of each slot's face-off reveal pulse (the reveal beat).
 *
 * The reveal panel scales in over this fixed window so the resolved slot reads
 * as a distinct beat.
 */
export const RISING_END_ROUND_REVEAL_DURATION = 600;

/**
 * Hold (ms) after the last beat before the queued continuation releases.
 *
 * Gives the player a beat to read the settled face-off before the caller's
 * continuations run; the cascade reuses it as {@link RISING_CASCADE_HOLD}.
 */
export const RISING_END_ROUND_REVEAL_HOLD = 1400;

/**
 * Duration (ms) of the cascade's timeline-shift slide.
 *
 * The shift is part of the face-off presentation, so it is re-paced with the
 * rest of it (RISE-0MVOHUSQB000BVD6 AC2). It is deliberately **its own**
 * constant rather than {@link RISING_ANIM_DURATION}: the shared lead-in also
 * paces draws and plays, which must keep their timing.
 */
export const RISING_TIMELINE_SHIFT_DURATION = 760;

/**
 * Beat budget (ms) for one contested pair's fight on a non-final slot.
 *
 * The pair's attack beat shares this slot's cadence interval with the face-off
 * indication, so its combined duration must not exceed it (AC5). This is the
 * value later slices assert against through {@link pairBeatFits}; growing a
 * beat past it fails loudly instead of silently lengthening the presentation.
 */
export const RISING_END_ROUND_PAIR_BEAT_BUDGET = RISING_END_ROUND_SLOT_REVEAL_INTERVAL;

/**
 * Beat budget (ms) for the final contested pair's fight.
 *
 * The final pair may also borrow the trailing read hold, so its budget is the
 * per-slot interval plus {@link RISING_END_ROUND_REVEAL_HOLD} (AC5).
 */
export const RISING_END_ROUND_FINAL_PAIR_BEAT_BUDGET =
  RISING_END_ROUND_SLOT_REVEAL_INTERVAL + RISING_END_ROUND_REVEAL_HOLD;

/**
 * Whether a pair's fight beats fit inside that pair's beat budget (AC5).
 *
 * `durations` is the ordered list of beat durations (ms) composing one
 * contested pair's presentation. The sum must not exceed
 * {@link RISING_END_ROUND_PAIR_BEAT_BUDGET}, or — for the final pair —
 * {@link RISING_END_ROUND_FINAL_PAIR_BEAT_BUDGET}, which also allows the
 * trailing read hold. Exact-boundary sums fit (the budget is inclusive); an
 * over-budget sum is rejected so a future re-tune cannot stretch the
 * presentation unnoticed.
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

// ── Immediate face-off cascade (RISE-0MVM8CS9S004ADDS, AC2) ──
//
// Under every immediate face-off mechanic (`progressiveFaceOff` and
// `instantFaceOff`, resolved through the shared
// {@link isImmediateFaceOffMechanic} predicate) each contested slot resolves
// the moment it forms, and a slot-0 resolution clears both cards and shifts
// the timeline — possibly cascading. Each cascade step is sequenced through
// the shared per-slot cadence (`RISING_END_ROUND_SLOT_REVEAL_INTERVAL`), so a
// multi-step cascade plays out beat by beat instead of as a single jump-cut,
// and the sequence total is a derived constant browser and unit tests can
// await. A **tied** step has no winner to lunge, so it is presented as a
// mutual destruction instead ({@link TheRisingAnimator.playTieRemoval}).
// Under a mechanic that is not an immediate face-off (a future non-immediate
// build — none ships today),
// {@link TheRisingAnimator.playCascadeStep},
// {@link TheRisingAnimator.playTieRemoval} and
// {@link TheRisingAnimator.shiftTimelineCards} are no-ops (they still invoke
// their completion callbacks so a caller that skips animation never drops a
// transcript event).

/** Interval (ms) between successive cascade step presentations. */
export const RISING_CASCADE_STEP_INTERVAL = RISING_END_ROUND_SLOT_REVEAL_INTERVAL;

/**
 * Hold (ms) on the shared contested-placement timeline.
 *
 * Opened from the placement flight's **landing**, before the settled repaint and
 * the cascade beats play, on **both** sides: interim paint → flight → hold →
 * settled repaint (RISE-0MWMCVM1E005MS54). {@link cascadeReleaseOffset} also
 * counts it as the trailing read hold after the last step's shift, so a
 * re-paced cascade keeps its measured release beat.
 */
export const RISING_CASCADE_HOLD = RISING_END_ROUND_REVEAL_HOLD;

/**
 * Offset (ms) from the cascade commit to `stepIndex`'s presentation beat.
 *
 * The first step is presented immediately once the settled repaint has landed;
 * each following step waits one per-slot interval so the cascade reads as
 * successive beats. The offset is measured from the settled repaint — which the
 * shared sequencer applies at the placement flight's landing plus
 * {@link RISING_CASCADE_HOLD} — so a contested placement's total landing offset
 * is derived from `RISING_ANIM_DURATION` + `RISING_CASCADE_HOLD` + this cadence,
 * never a hardcoded millisecond window (RISE-0MWMCVM1E005MS54).
 */
export function cascadeStepOffset(stepIndex: number): number {
  return Math.max(0, stepIndex) * RISING_CASCADE_STEP_INTERVAL;
}

/**
 * Offset (ms) the gate-release calculation counts for the timeline shift.
 *
 * The shift slide is scheduled on the cascade commit tick (the controller
 * calls `shiftTimelineCards` before the step beats), so this offset exists
 * only to size {@link cascadeReleaseOffset}, not to delay the slide itself.
 */
export function cascadeShiftOffset(stepCount: number): number {
  return cascadeStepOffset(Math.max(1, stepCount));
}

/**
 * Total (ms) of a cascade presentation — the controller's gate-release offset.
 *
 * Measured from the settled repaint, so together with the placement flight
 * (`RISING_ANIM_DURATION`) and the pre-repaint hold (`RISING_CASCADE_HOLD`) it
 * is the derived whole-beat offset the presentation tests await, never a
 * hardcoded window (RISE-0MWMCVM1E005MS54).
 */
export function cascadeReleaseOffset(stepCount: number): number {
  return (
    cascadeShiftOffset(stepCount)
    + RISING_TIMELINE_SHIFT_DURATION
    + RISING_CASCADE_HOLD
  );
}

/** Duration (ms) of a tied pair's removal beat (each stroke's fade). */
export const RISING_TIE_REMOVAL_DURATION = RISING_ATTACK_SLASH_DURATION;

// ── Face-off duel cadence (RISE-0MWBX02H2005S77V, AC4) ──────────────
//
// A contested face-off step is choreographed as a sequence of visible duel
// exchanges: the attacker lunges and slashes, the defender counter-strikes,
// each card's strength badge repaints to its true reduced value, and then —
// while both sides still hold cards in the contest — the next exchange begins.
// Later exchanges are shorter than their predecessor (a shrinking, accelerating
// cadence), floored so a long duel does not drag, and the total is asserted
// against a named beat budget.
//
// This section is presentation only: the rules layer already resolved the
// contest and recorded disposals, the damage exchange, VP awards and the settled
// outcome. The duel choreography derives from that record and must land on
// exactly the same board state, transcript and end-condition evaluation.

/**
 * Duration (ms) of the first duel exchange.
 *
 * The first exchange is the longest and most deliberate, giving the player a
 * clear read on what is happening — the attacker lunges, the slash lands,
 * the defender counter-strikes, and both badges repaint to their true
 * reduced values.
 *
 * Each subsequent exchange is shorter by {@link RISING_EXCHANGE_SHRINK_FACTOR},
 * so a long duel accelerates rather than dragging. The floor
 * ({@link RISING_EXCHANGE_DURATION_MIN}) prevents any exchange from shrinking
 * below a readable minimum.
 */
export const RISING_EXCHANGE_DURATION_FIRST = 600;

/**
 * Per-exchange shrink factor for the face-off duel cadence.
 *
 * Each exchange after the first is `previousDuration × RISING_EXCHANGE_SHRINK_FACTOR`
 * — a value between 0 and 1 — so later exchanges are shorter than their
 * predecessor. For example, with 0.7: 600 → 420 → 294 → 200 (floor).
 *
 * The floor ({@link RISING_EXCHANGE_DURATION_MIN}) caps the acceleration so
 * a long duel does not become a blur.
 */
export const RISING_EXCHANGE_SHRINK_FACTOR = 0.7;

/**
 * Minimum (ms) duration for any duel exchange.
 *
 * Even after repeated shrinkage, no exchange falls below this floor. It keeps
 * the tail of a long duel readable and prevents a rapid-fire blur of exchanges.
 */
export const RISING_EXCHANGE_DURATION_MIN = 200;

/**
 * Pause (ms) between consecutive duel exchanges.
 *
 * A readable gap after each exchange so the player can process what happened —
 * the badge repaint, any strength change — before the next blow lands.
 */
export const RISING_EXCHANGE_PAUSE = 150;

/**
 * Duration (ms) of a card's crumble animation.
 *
 * When a card's displayed strength reaches zero, it crumbles — scales/shrinks
 * and fades — over this window, then exits the duel entirely. The crumble
 * plays after the exchange that took it to zero and before the next exchange
 * (if any) begins.
 */
export const RISING_CRUMBLE_DURATION = 500;

/**
 * Computed duration of a duel exchange at index `i` (zero-based).
 *
 * The first exchange is {@link RISING_EXCHANGE_DURATION_FIRST}; each subsequent
 * exchange shrinks by {@link RISING_EXCHANGE_SHRINK_FACTOR}, floored at
 * {@link RISING_EXCHANGE_DURATION_MIN}.
 *
 * This is a pure function of constants — no scene, no animation state — so it
 * is directly testable.
 *
 * @param i - zero-based exchange index.
 */
export function duelExchangeDuration(i: number): number {
  const raw = RISING_EXCHANGE_DURATION_FIRST * Math.pow(RISING_EXCHANGE_SHRINK_FACTOR, i);
  return Math.max(raw, RISING_EXCHANGE_DURATION_MIN);
}

/**
 * Total (ms) of a duel step: all exchanges, inter-exchange pauses, and crumble.
 *
 * The step comprises:
 * - N exchanges, each with its own {@link duelExchangeDuration},
 * - (N - 1) inter-exchange pauses of {@link RISING_EXCHANGE_PAUSE} ms,
 * - One crumble animation of {@link RISING_CRUMBLE_DURATION} ms (played after
 *   whichever exchange reduced a card to zero, if any).
 *
 * The budget assertion ({@link duelStepFitsBudget}) fires if the total exceeds
 * {@link RISING_FACEOFF_STEP_BUDGET}. This is the single named budget that
 * the scheduler checks before advancing to the next cascade step.
 *
 * @param exchangeCount - number of exchanges in the duel (≥ 1).
 * @param crumbleCount - number of cards that crumble during the step (≥ 0).
 */
export function duelStepTotal(exchangeCount: number, crumbleCount: number): number {
  let total = 0;
  for (let i = 0; i < exchangeCount; i++) {
    total += duelExchangeDuration(i);
  }
  // Inter-exchange pauses: one less than the number of exchanges.
  if (exchangeCount > 1) {
    total += (exchangeCount - 1) * RISING_EXCHANGE_PAUSE;
  }
  // Crumble: each card that reaches zero crumbles.
  total += crumbleCount * RISING_CRUMBLE_DURATION;
  return total;
}

/**
 * Contested-step beat budget (ms) for a single face-off duel step.
 *
 * This is the maximum total time a single face-off duel step may consume
 * (exchanges + pauses + crumble) before the scheduler advances to the next
 * cascade step or the settled repaint. It is deliberately larger than
 * the old per-slot interval ({@link RISING_CASCADE_STEP_INTERVAL}) because a
 * multi-exchange duel must accommodate multiple blows with readable pacing.
 *
 * The budget is asserted by {@link duelStepFitsBudget} — if a computed step
 * total exceeds this value, the assertion fires with a message naming the
 * constants involved, so a future re-tune cannot silently break the cadence.
 *
 * Default: 3,500 ms. A three-exchange duel with crumble totals
 * 600 + 420 + 294 + 150 + 150 + 500 = 2,114 ms, well within budget.
 * Even a four-exchange duel (600 + 420 + 294 + 200 + 150×3 + 500 = 2,664 ms)
 * fits comfortably.
 */
export const RISING_FACEOFF_STEP_BUDGET = 3500;

/**
 * Whether a duel step's total fits within the step budget.
 *
 * `exchangeCount` is the number of exchanges; `crumbleCount` is the number of
 * cards that crumble during the step. If the computed total exceeds
 * {@link RISING_FACEOFF_STEP_BUDGET}, the assertion fires with a clear message
 * naming the constants and the offending total.
 *
 * Presentation only: this function reads constants and performs no animation.
 */
export function duelStepFitsBudget(exchangeCount: number, crumbleCount: number): boolean {
  const total = duelStepTotal(exchangeCount, crumbleCount);
  if (total > RISING_FACEOFF_STEP_BUDGET) {
    throw new Error(
      `Duel step exceeds budget: ${total}ms > ${RISING_FACEOFF_STEP_BUDGET}ms ` +
      `(exchanges=${exchangeCount}, crumbleCount=${crumbleCount}, ` +
      `first=${RISING_EXCHANGE_DURATION_FIRST}ms, ` +
      `shrink=${RISING_EXCHANGE_SHRINK_FACTOR}, min=${RISING_EXCHANGE_DURATION_MIN}ms, ` +
      `pause=${RISING_EXCHANGE_PAUSE}ms, crumble=${RISING_CRUMBLE_DURATION}ms)`,
    );
  }
  return total <= RISING_FACEOFF_STEP_BUDGET;
}

/** A transformable card display object (a sprite or container). */
export type RisingCardTarget = Phaser.GameObjects.Components.Transform &
  Phaser.GameObjects.GameObject;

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
 * shared-board slot (RISE-0MVN2IDVL002NA9C, re-ordered by
 * RISE-0MWBX68GF0066W77).
 *
 * The flight itself is {@link PlaceOnBoardOptions} — the player's placement
 * entry point — preceded by an optional in-hand turn-over, so both sides share
 * one motion and one audio beat.
 */
export interface PlaceAdversaryOnBoardOptions extends PlaceOnBoardOptions {
  /**
   * When true the card is first turned over **in the hand** (showing the
   * adversary's own orange deck back, `deckBackKey('adversary')`, at the
   * flip's midpoint) and then slides face-up onto the slot (the default
   * face-down adversary hand). When false/absent the card flies face-up with
   * no flip — a revealed hand is never forced back to a card back
   * (RISE-0MVCFSM9B0019M8L).
   */
  readonly reveal?: boolean;
  /**
   * Called at the in-hand turn-over's midpoint (edge-on) so the caller can
   * swap the visible face from face-down to face-up, while the card is still
   * at its hand position. Ignored when {@link reveal} is false/absent.
   */
  readonly onReveal?: () => void;
}

/**
 * Options for flying a discarded card onto its owner's discard pile
 * (RISE-0MW18M9NJ0094BUY AC1/AC3/AC4).
 *
 * Presentation only: the discard has already been applied to the state by the
 * time this is called, so nothing here reads or writes the rules. The caller
 * supplies the captured source, the pile centre from the layout document and
 * the flight depth, so no position or millisecond window is hardcoded.
 */
export interface DiscardToPileOptions {
  /** The card display object to animate (the flying hand/board sprite). */
  readonly target: RisingCardTarget;
  /**
   * The card's captured start position.
   *
   * The shared helper's destination path animates from wherever the sprite
   * already is, so the animator never teleports the card; the captured source
   * is carried so the caller and the digest of a discard agree on where the
   * beat started (a repaint may have moved a *new* sprite to the pile since).
   */
  readonly source: { x: number; y: number };
  /**
   * Where the flight lands — `layout.discard.center` /
   * `layout.adversaryDiscard.center`, never a hardcoded pixel position.
   */
  readonly destination: { x: number; y: number };
  /**
   * Flight depth, above the hand row and the board cards, so the travelling
   * card is never hidden behind a pile or a neighbour on its way.
   */
  readonly depth: number;
  /**
   * When false/absent the flying sprite survives the landing so the pile view
   * reuses it (the pile paints its top card); when true the sprite is
   * destroyed on landing (`instantFaceOff` disposals, parent AC7).
   */
  readonly destroyAfter?: boolean;
  /**
   * When true the card flies showing its back and flips face-up on landing
   * (the adversary's public discard). When false/absent no flip is forced —
   * the player's pile is face-up public information, and a dev-revealed
   * adversary hand must never be forced back to a card back (AC5).
   */
  readonly reveal?: boolean;
  /**
   * Called at the landing flip's midpoint (edge-on) so the caller can swap the
   * visible face from face-down to face-up — the existing `card-back-overlay` +
   * reveal idiom, shared with the adversary placement and the draw. Ignored
   * when {@link reveal} is false/absent.
   */
  readonly onReveal?: () => void;
  /** Called once the flight (and any landing reveal) completes. */
  readonly onComplete?: () => void;
}

/**
 * The handle a discard flight returns (AC1).
 *
 * `tween` is the shared helper's tween, kept for symmetry with the other
 * animator entry points (a caller may stop it); `landing` settles once the
 * beat — the flight alone, or the flight plus the landing reveal — has
 * finished, so a controller can defer its end-check/turn settle to the landing
 * without re-deriving any timing (parent AC4).
 */
export interface DiscardFlight {
  /** The shared `discardCard` tween driving the flight. */
  readonly tween: Phaser.Tweens.Tween;
  /** Resolves when the flight (and any landing reveal) has landed. */
  readonly landing: Promise<void>;
}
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
 * presented by {@link TheRisingAnimator.shiftTimelineCards} on the commit
 * tick — before the per-step beats the controller schedules — so the whole
 * timeline lurches left once, as a unit (not per step).
 *
 * There is **no winner** on a tied step, so a tie is never presented through
 * this shape: it takes {@link TheRisingAnimator.playTieRemoval} with its own
 * {@link TieRemovalOptions} instead (RISE-0MVRMID1B0098HAY). `winnerSide` is
 * therefore non-nullable — a caller holding a nullable `step.winner` has to
 * branch on `step.outcome` first, which is exactly what the turn controller
 * does.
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

/**
 * One tied cascade step's presentation (RISE-0MVRMID1B0098HAY).
 *
 * A drawn duel has **no winner**: both tied cards are struck down where they
 * stand, so the beat is one slash per card and nothing else — no lunge, no
 * winner VP pop and no attack sound. The caller supplies the two strike points
 * from the slot geometry (the animator derives no position) and, when a tied
 * card's sprite is still on stage, the card itself so it fades out with its
 * stroke.
 */
export interface TieRemovalOptions {
  /** 0-based index of the step in the cascade (for the beat cadence). */
  readonly stepIndex: number;
  /**
   * One strike point per tied card, in board coordinates — the caller derives
   * them from the slot centre and the shared card geometry.
   */
  readonly strikes: readonly { readonly x: number; readonly y: number }[];
  /**
   * The tied cards' display objects, when their sprites are still on stage.
   * Each fades out with its stroke; a card already gone contributes no tween.
   */
  readonly removed?: readonly RisingCardTarget[];
  /** Called once the last stroke/card has faded (or immediately when snapped). */
  readonly onComplete?: () => void;
}

/**
 * One contesting card's lift into an arena row (parent AC1/AC2).
 *
 * The caller delivers the card's display object and two captured positions:
 * its board slot (`from`) and its arena row target (`to`, derived from the
 * layout anchors via {@link arenaRowCentres}), so the animator re-derives
 * neither the card nor the geometry (RISE-0MWGQKRP9001R7PW AC2).
 */
export interface ArenaRowLift {
  /** The contesting card's display object (a board card container). */
  readonly target: RisingCardTarget;
  /** The card's board position when the reveal starts. */
  readonly from: { x: number; y: number };
  /** The card's arena row position (from the layout anchors). */
  readonly to: { x: number; y: number };
}

/**
 * The arena stage reveal (parent AC1, RISE-0MWGQKRP9001R7PW AC1–AC5):
 * present the full-screen backdrop fading in while the contesting cards lift
 * into their opposing rows.
 *
 * The reveal is the arena's opening beat: the backdrop fades in
 * ({@link TheRisingRenderer.revealArenaBackdrop}) while every contesting card
 * lifts from its board slot to its row target, so the two run **in parallel**
 * and the beat settles on the longer of the two
 * ({@link RISING_ARENA_STAGE_REVEAL_MS}). The rest of the tableau stays
 * behind the obscured screen for the duration of the stage (AC3) because the
 * backdrop container (at {@link RISING_ARENA_BACKDROP_DEPTH}) covers it once
 * visible, and the lifted cards ride above it at
 * {@link RISING_ARENA_ROW_DEPTH}.
 *
 * Presentation only (parent Q1: A): the rules layer has already resolved the
 * contest, so nothing here reads or writes state — the reveal lands exactly
 * on the settled outcome and stays undo/redo-safe like the other presentation
 * beats (AC4/AC5).
 */
export interface StageRevealOptions {
  /**
   * Fades the full-screen backdrop in beneath the rows. The renderer owns the
   * backdrop, so the controller wires this to
   * {@link TheRisingRenderer.revealArenaBackdrop}'s completion.
   */
  readonly revealBackdrop: (onRevealed: () => void) => void;
  /** One lift per contesting card, from its board slot into its arena row. */
  readonly lifts: readonly ArenaRowLift[];
  /** Called once the fade and every lift have settled. */
  readonly onComplete?: () => void;
}

// ── Arena row composition (RISE-0MWGQLV5R009KMA3, parent AC2) ──
//
// The two rows hold each side's **entire** contesting stack plus the supporting
// cards that contributed to it, ordered weakest → strongest with the weakest
// card at the left. Every card is derived from the resolution record (the
// {@link ImmediateFaceOffStep}) — never from visual state — so a staged row can
// never disagree with the outcome the rules layer already settled: a supporter
// the contest removed (swept by the support-sweep ruleset) is not staged, and a
// contesting member the record removes is flagged so the survivor return leaves
// it behind.

/** Whether an arena-row card contests the face-off or supports it (parent AC2). */
export type ArenaRowRole = 'contesting' | 'supporter';

/** One card seated in an arena row, ordered weakest → strongest (parent AC2). */
export interface ArenaRowCard {
  /** The card's spirit or adversary id. */
  readonly cardId: string;
  /** The card's base strength — the weakest-first ordering key. */
  readonly strength: number;
  /** The side whose row the card sits in. */
  readonly side: BoardSide;
  /** Whether the card fights in the contest or supports it. */
  readonly role: ArenaRowRole;
  /** The board slot the card left (the contested slot for a contesting member,
   * the supporter's own slot for a supporting card). */
  readonly slotIndex: number;
  /**
   * Whether the recorded resolution removes the card, so it never returns.
   *
   * A removed card still leaves visibly: it plays the shared crumble exit beat
   * where it stood, never a silent drop (RISE-0MWOW7KL1003UFAW AC2/AC3).
   */
  readonly removed: boolean;
  /** The arena row seat the card lifts to (from the layout anchors). */
  readonly seat: { readonly x: number; readonly y: number };
}

/** The two opposing rows composed for one face-off resolution step (parent AC2). */
export interface ArenaRows {
  /** The adversary's row (the upper row), weakest → strongest, left → right. */
  readonly adversary: readonly ArenaRowCard[];
  /** The player's row (the lower row), weakest → strongest, left → right. */
  readonly player: readonly ArenaRowCard[];
}

/** One candidate card before it is ordered and seated (internal). */
interface ArenaRowCandidate {
  readonly cardId: string;
  readonly strength: number;
  readonly role: ArenaRowRole;
  readonly slotIndex: number;
}

/**
 * Compose one side's arena row from the resolution record (parent AC1/AC2/AC3/AC4).
 *
 * The row holds the side's **entire** contesting stack (both the winning and the
 * losing stack — the row *is* the contest) plus the supporting cards that
 * contributed, minus any supporter the contest removed (parent AC4: a swept
 * supporter does not return, so it is not staged — the in-place exit beat
 * fades it where it stood instead, RISE-0MWOW7KL1003UFAW AC2/AC3). The cards
 * are ordered
 * weakest → strongest, weakest at the left; the record's own order (contest
 * stack bottom → top, then supporters left → right) breaks equal-strength ties,
 * keeping the row deterministic. Seats come from the row band's anchors
 * ({@link arenaRowCentres}), so each row is centred on the band and unequal-width
 * rows still line up on the same centre line (parent AC5).
 */
function composeArenaSideRow(
  side: BoardSide,
  members: readonly FaceOffStackMember[],
  support: SupportBonus,
  contestedSlotIndex: number,
  removed: ReadonlySet<string>,
  band: RisingBandLayout,
): readonly ArenaRowCard[] {
  const candidates: ArenaRowCandidate[] = [];
  // The entire contesting stack is staged — both stacks, every member, because
  // the row is the contest the rules already resolved (parent AC1).
  for (const member of members) {
    candidates.push({
      cardId: member.cardId,
      strength: member.strength,
      role: 'contesting',
      slotIndex: contestedSlotIndex,
    });
  }
  // Supporting cards: only the survivors are staged. A supporter the record
  // removed (a support-sweep sweep, or a reduction to zero) is presented by the
  // in-place exit beat instead, so it neither appears in the row nor returns
  // (parent AC4, RISE-0MWOW7KL1003UFAW AC2/AC3).
  for (const helper of support.helpers) {
    if (removed.has(helper.cardId)) {
      continue;
    }
    candidates.push({
      cardId: helper.cardId,
      strength: helper.strength,
      role: 'supporter',
      slotIndex: helper.slotIndex,
    });
  }
  // Weakest → strongest, weakest at the left. The candidate's collected order
  // breaks equal-strength ties, so the row is deterministic for any record.
  const ordered = candidates
    .map((candidate, order) => ({ candidate, order }))
    .sort(
      (a, b) =>
        a.candidate.strength - b.candidate.strength || a.order - b.order,
    )
    .map((entry) => entry.candidate);
  const seats = arenaRowCentres(band, ordered.length);
  return ordered.map((candidate, index) => ({
    ...candidate,
    side,
    removed: removed.has(candidate.cardId),
    seat: seats[index]!,
  }));
}

/**
 * Compose the two arena rows for one face-off resolution step (parent AC2,
 * RISE-0MWGQLV5R009KMA3).
 *
 * Pure and presentation-only, so a unit test can pin the composition, the
 * weakest-first ordering and the supporter filtering without a live scene. The
 * caller maps each row card's `cardId` to its live display object and lifts it to
 * its {@link ArenaRowCard.seat}.
 *
 * @param step  The resolution record whose stacks, supporters and removals the
 *              rows are composed from.
 * @param rows  The two resolved arena row bands (adversary above, player below),
 *              from the layout anchors the backdrop item ships.
 */
export function composeArenaRows(
  step: ImmediateFaceOffStep,
  rows: {
    readonly adversaryRow: RisingBandLayout;
    readonly playerRow: RisingBandLayout;
  },
): ArenaRows {
  const removed = new Set(step.removedCardIds);
  return {
    adversary: composeArenaSideRow(
      'adversary',
      step.adversaryMembers,
      step.adversarySupport,
      step.slotIndex,
      removed,
      rows.adversaryRow,
    ),
    player: composeArenaSideRow(
      'player',
      step.playerMembers,
      step.playerSupport,
      step.slotIndex,
      removed,
      rows.playerRow,
    ),
  };
}

// ── Weakest-first arena duels (RISE-0MWGQM0BY0029RK1, parent AC3) ──
//
// The staged fight walks the two composed rows from the left: the weakest pair
// (each row's left-most card) duels first, then the next pair, until the rows
// run out of opponents. Every number the fight paints comes from the resolution
// record — the victor's truthful reduced strength (never a reduction invented
// here) and the defender's recorded removal — so the staged arena can never
// disagree with the outcome the rules layer already settled.

/**
 * One pair of the weakest-first arena duel (parent AC3, RISE-0MWGQM0BY0029RK1).
 *
 * The pair is ordered by **row position**, not by strength: both rows are
 * composed weakest → strongest, so pairing their left-most unpaired cards pairs
 * the weakest pair first. The attacking side is the side the record names as the
 * contest's winner; the defender is a card the record removes, so its truthful
 * final strength is `0`.
 */
export interface ArenaDuelPair {
  /** The winner-side card that lunges and slashes. */
  readonly attackerCardId: string;
  /** The loser-side card that counter-strikes and crumbles. */
  readonly defenderCardId: string;
  /** The side that owns {@link attackerCardId} (the contest's recorded winner). */
  readonly attackerSide: BoardSide;
  /** The side that owns {@link defenderCardId} (the recorded loser). */
  readonly defenderSide: BoardSide;
  /** The attacker's **true** strength after this step's recorded reductions. */
  readonly attackerFinalStrength: number;
  /** The defender's recorded final strength (`0` — the step removes it). */
  readonly defenderFinalStrength: number;
  /** The slot the attacker stood in when the contest was recorded. */
  readonly attackerSlotIndex: number;
  /** The slot the defender stood in when the contest was recorded. */
  readonly defenderSlotIndex: number;
}

/**
 * A composed row card with no opponent left to face it (parent AC3).
 *
 * When one row is longer than the other, the extra cards still settle: they
 * keep their truthful final strength and are never given an invented duel. A
 * removed straggler leaves with the shared crumble exit beat where it stood, so
 * it never vanishes from the stage (RISE-0MWOW7KL1003UFAW AC2/AC3).
 */
export interface ArenaDuelStraggler {
  /** The unpaired card. */
  readonly cardId: string;
  /** The side whose row the card stands in. */
  readonly side: BoardSide;
  /** Its **true** strength after this step's recorded reductions. */
  readonly finalStrength: number;
  /** Whether the record removes it (so the arena drops it rather than returning it). */
  readonly removed: boolean;
  /**
   * The slot the card stood in when the contest was recorded.
   *
   * The unpaired card keeps its own truth: the exit play must be able to name
   * where the card fought (the arena seat it stood in), exactly as a paired
   * defender reports {@link ArenaDuelPair.defenderSlotIndex}. Optional so a
   * hand-built sequence can omit it; `duelPairs` falls back to slot `0` only
   * for the static removal hook, which identifies the card by id and side.
   */
  readonly slotIndex?: number;
}

/**
 * The weakest-first duel the composed arena rows imply for one resolution step
 * (parent AC3, RISE-0MWGQM0BY0029RK1 AC1/AC3/AC5).
 *
 * Pure and presentation-only: it pairs the rows left-to-right (weakest first),
 * reads every strength from the record and reports a **tie** for a tied step so
 * the caller keeps the existing mutual-destruction beat (AC4) rather than a
 * lopsided pair sequence.
 */
export interface ArenaDuelSequence {
  /** Whether the record is a tie (no attack beats — both rows crumble together). */
  readonly tie: boolean;
  /** The pairs to play, weakest-first. Empty on a tie. */
  readonly pairs: readonly ArenaDuelPair[];
  /** Cards with no opponent on their row; they settle without a duel. */
  readonly stragglers: readonly ArenaDuelStraggler[];
}

/**
 * A row card's **true** strength after the step's recorded reductions.
 *
 * A member the record lowered (the symmetric damage exchange)
 * reports its recorded `strengthAfter`; every other card reports the strength
 * the row was composed from. Nothing is recomputed, so no reduction can be
 * invented (parent AC3).
 *
 * @param card The composed row card.
 * @param step The resolution record the row was composed from.
 */
export function arenaRowFinalStrength(
  card: ArenaRowCard,
  step: ImmediateFaceOffStep,
): number {
  const reduction = step.strengthReductions?.find(
    (entry) => entry.cardId === card.cardId && entry.side === card.side,
  );
  return reduction ? reduction.strengthAfter : card.strength;
}

/**
 * Derive the weakest-first duel from the composed rows and the record
 * (parent AC1/AC3/AC4/AC5, RISE-0MWGQM0BY0029RK1).
 *
 * The rows are already ordered weakest → strongest, so pairing their left-most
 * unpaired cards pairs the weakest pair first and walks stronger as the fight
 * goes on (AC1). A decided step pairs the **recorded winner's** row against the
 * loser's (AC5), each attacker carrying its true reduced strength and each
 * defender its recorded removal to zero (AC3). A tied step reports
 * `tie: true` and no pairs, so the caller plays the existing mutual-destruction
 * beat (AC4).
 *
 * @param rows The composed arena rows for the step.
 * @param step The resolution record the rows and every strength derive from.
 */
export function arenaDuelSequence(
  rows: ArenaRows,
  step: ImmediateFaceOffStep,
): ArenaDuelSequence {
  if (step.outcome === 'tie') {
    return { tie: true, pairs: [], stragglers: [] };
  }
  const winnerSide: BoardSide = step.outcome;
  const loserSide: BoardSide = winnerSide === 'player' ? 'adversary' : 'player';
  const winnerRow = rows[winnerSide];
  const loserRow = rows[loserSide];
  const pairs: ArenaDuelPair[] = [];
  const pairCount = Math.min(winnerRow.length, loserRow.length);
  for (let index = 0; index < pairCount; index += 1) {
    const attacker = winnerRow[index]!;
    const defender = loserRow[index]!;
    pairs.push({
      attackerCardId: attacker.cardId,
      defenderCardId: defender.cardId,
      attackerSide: winnerSide,
      defenderSide: loserSide,
      attackerFinalStrength: arenaRowFinalStrength(attacker, step),
      defenderFinalStrength: 0,
      attackerSlotIndex: attacker.slotIndex,
      defenderSlotIndex: defender.slotIndex,
    });
  }
  const stragglers: ArenaDuelStraggler[] = [
    ...winnerRow.slice(pairCount).map((card) => ({
      cardId: card.cardId,
      side: card.side,
      finalStrength: arenaRowFinalStrength(card, step),
      removed: card.removed,
      slotIndex: card.slotIndex,
    })),
    ...loserRow.slice(pairCount).map((card) => ({
      cardId: card.cardId,
      side: card.side,
      finalStrength: arenaRowFinalStrength(card, step),
      removed: card.removed,
      slotIndex: card.slotIndex,
    })),
  ];
  return { tie: false, pairs, stragglers };
}

/**
 * The weakest-first duel sequence over the live arena (parent AC3,
 * RISE-0MWGQM0BY0029RK1 AC1–AC5).
 *
 * Each pair plays with the existing {@link TheRisingAnimator.duelExchange}
 * beat — the winner lunges and draws its slash, the loser counter-strikes and
 * crumbles — one pair at a time, left to right, so the arena fights weakest
 * first and repeats until the recorded resolution is complete (AC1/AC2/AC5).
 * Every repaint value is the pair's recorded truth (AC3). A tied step keeps the
 * existing mutual-destruction beat: {@link TheRisingAnimator.playTieRemoval}
 * strikes both tied cards together (AC4).
 *
 * The caller supplies {@link ArenaDuelPairsOptions.resolvePair} to map a planned
 * pair onto its live combatants (its own sprite lookup); a pair with no live
 * sprites is skipped rather than invented, so a card the board no longer holds
 * cannot produce motion.
 */
export interface ArenaDuelPairsOptions {
  /** The planned sequence (from {@link arenaDuelSequence}). */
  readonly sequence: ArenaDuelSequence;
  /**
   * Resolve one planned pair onto its live combatants, or `undefined` when the
   * pair cannot be staged (its sprites are gone).
   */
  readonly resolvePair: (
    pair: ArenaDuelPair,
  ) => { readonly attacker: DuelCombatant; readonly defender: DuelCombatant } | undefined;
  /**
   * Resolve one planned straggler onto its live arena sprite, or `undefined`
   * when its sprite is gone.
   *
   * Optional: a caller that cannot stage stragglers (or holds none) skips them
   * gracefully. A resolved removed straggler plays the paired defender's exit
   * beat — the shipped {@link TheRisingAnimator.crumbleCard} crumble — where it
   * stands, while a straggler the record keeps is never faded (parent AC1/AC2).
   */
  readonly resolveStraggler?: (
    straggler: ArenaDuelStraggler,
  ) => RisingCardTarget | undefined;
  /**
   * The tied cards' strike points and sprites for the tie beat (AC4). Derived by
   * the caller from the row seats, like the board tie beat derives its strikes.
   */
  readonly tieRemoval?: Pick<TieRemovalOptions, 'strikes'> & {
    readonly removed?: TieRemovalOptions['removed'];
  };
  /** Repaint hook, forwarded to every pair's {@link DuelExchangeOptions}. */
  readonly onStrengthChange?: DuelExchangeOptions['onStrengthChange'];
  /**
   * Static-path removal hook: drop a defender's display object **without a
   * flight** under reduced motion (parent AC5/Q3: B). The live path lets the
   * defender crumble through {@link DuelExchangeOptions}; the static path has
   * no crumble, so the caller removes the sprite outright.
   */
  readonly onRemove?: (cardId: string, side: BoardSide, slotIndex: number) => void;
  /** Called once the last pair has resolved (or the tie beat has faded). */
  readonly onComplete?: () => void;
}

/**
 * One surviving card's flight home from its arena row seat (parent AC4,
 * RISE-0MWGQM4OP00977W7).
 *
 * The caller delivers the card's display object and both positions — the arena
 * seat it stands on and the timeline slot it returns to — plus the board depth
 * it regains, so the animator re-derives neither the card nor the geometry.
 * Cards the resolution removed never get one: they do not return (AC3).
 */
export interface ArenaReturnMove {
  /** The surviving card's display object. */
  readonly target: RisingCardTarget;
  /** The arena seat the card stands on when the clear starts. */
  readonly from: { readonly x: number; readonly y: number };
  /** The timeline slot the card returns to. */
  readonly to: { readonly x: number; readonly y: number };
  /** The board depth the card regains on landing (it rode the row depth). */
  readonly depth: number;
}

/**
 * The arena stage clear (parent AC4, RISE-0MWGQM4OP00977W7 AC1–AC4): fade the
 * full-screen backdrop out while the surviving cards fly home to their timeline
 * slots.
 *
 * This is the arena's closing beat, played once the weakest-first duels have
 * repeated until the recorded resolution is complete: the backdrop fades out
 * (<FileRef file='src/scenes/TheRisingRenderer.ts' />'s `hideArenaBackdrop`)
 * while every surviving card returns from its row seat to its slot and depth,
 * so the two run **in parallel** and the beat settles on the longer of the two
 * ({@link RISING_ARENA_STAGE_CLEAR_MS}). The tableau is revealed as the backdrop
 * leaves, and only the survivors fly — a card the record removed never gets an
 * {@link ArenaReturnMove} (AC3).
 *
 * Presentation only (AC4): the rules layer has already settled the contest, so
 * nothing here reads or writes state, and the clear stays undo/redo-safe like
 * the other presentation beats.
 */
export interface StageClearOptions {
  /**
   * Fades the full-screen backdrop out and hides it. The renderer owns the
   * backdrop, so the controller wires this to the renderer's
   * `hideArenaBackdrop` completion.
   */
  readonly hideBackdrop: (onCleared: () => void) => void;
  /** One flight home per surviving card, from its row seat to its slot. */
  readonly returns: readonly ArenaReturnMove[];
  /** Called once the fade and every return have settled. */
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
  /**
   * Deferred-return mode (RISE-0MWC4C49S0019AZK, parent AC7): the helpers
   * slide in behind the champion and **stay** — {@link onTucked} fires once
   * they are all in place, and {@link TheRisingAnimator.tuckHelpers} returns
   * a handle that triggers their return. The duel choreography interposes
   * between tuck and return, so the supporters remain visible for it.
   *
   * Callers that omit it keep the existing auto-return behaviour unchanged.
   */
  readonly deferReturn?: boolean;
  /** In deferred-return mode: fires once every move is tucked in (badges
   * painted), before any return. */
  readonly onTucked?: () => void;
}

/**
 * One helper's tuck-in state, held for the deferred return
 * (RISE-0MWC4C49S0019AZK, parent AC7).
 *
 * Built by {@link tuckInAndDeferReturn}; the same object records every side's
 * helper so {@link returnTuckedHelpers} can slide them all back and destroy
 * the badges with no display object outliving the beat (parent AC5/AC7).
 */
interface TuckedHelper {
  readonly card: {
    x: number;
    y: number;
    depth?: number;
    setDepth?: (depth: number) => void;
  };
  /** The helper's resting position (its board slot) to return to. */
  readonly x: number;
  readonly y: number;
  /** The depth to restore on the return. */
  readonly restDepth: number;
  /** The tuck badge to destroy on the return. */
  readonly badge: Phaser.GameObjects.Text;
}

/**
 * One combatant in a face-off duel (RISE-0MWBX02H2005S77V, parent AC3/AC5).
 *
 * A duel is fought between the two **primary** cards of a contested slot — the
 * winner (attacker) and the loser (defender). The controller resolves every
 * field from the resolution record and the board geometry; the animator only
 * tweens and paints.
 */
export interface DuelCombatant {
  /** The card's spirit/adversary id. */
  readonly cardId: string;
  /** Which side the card belongs to (colours the repaint lookup). */
  readonly side: BoardSide;
  /** The contested slot the card fights in. */
  readonly slotIndex: number;
  /** The card's live board sprite (lunges, counter-strikes and crumbles). */
  readonly sprite: RisingCardTarget;
  /** The card's displayed strength at the duel's start. */
  readonly displayedStrength: number;
}

/**
 * One step of a duel's exchange plan (RISE-0MWBX02H2005S77V, parent AC4).
 *
 * A step is one exchange: its duration (shrinking per {@link duelExchangeDuration})
 * and both cards' truthful displayed strength **after** that exchange.
 */
export interface DuelExchangeStep {
  /** Zero-based exchange index. */
  readonly index: number;
  /** Duration (ms) of this exchange, from the shrinking cadence. */
  readonly duration: number;
  /** The attacker's displayed strength after this exchange. */
  readonly attackerStrength: number;
  /** The defender's displayed strength after this exchange. */
  readonly defenderStrength: number;
}

/**
 * Derive a duel's exchange plan from the start and final truthful strengths.
 *
 * The defender (the loser) falls from its displayed strength to its final value
 * (zero on a decided step) **one point per exchange**; the attacker (the
 * winner) falls only by the damage it actually absorbed, spread evenly across
 * the same exchanges. The number of exchanges is the defender's point swing
 * (at least one), and each exchange's duration comes from the named shrinking
 * cadence ({@link duelExchangeDuration}).
 *
 * This is pure and presentation only, so a unit test can pin the sequencing,
 * the truthful strength path and the shrinking cadence without a live scene.
 *
 * @param attackerStart - the attacker's displayed strength now.
 * @param attackerFinal - the attacker's truthful final strength.
 * @param defenderStart - the defender's displayed strength now.
 * @param defenderFinal - the defender's truthful final strength (0 on a win).
 */
export function duelExchangePlan(
  attackerStart: number,
  attackerFinal: number,
  defenderStart: number,
  defenderFinal: number,
): readonly DuelExchangeStep[] {
  const attackerFrom = Math.round(attackerStart);
  const attackerTo = Math.round(attackerFinal);
  const defenderFrom = Math.round(defenderStart);
  const defenderTo = Math.round(defenderFinal);
  const exchanges = Math.max(1, Math.max(0, defenderFrom - defenderTo));
  const plan: DuelExchangeStep[] = [];
  for (let index = 0; index < exchanges; index += 1) {
    const progress = (index + 1) / exchanges;
    const isLast = index === exchanges - 1;
    const defenderStrength = isLast
      ? defenderTo
      : Math.round(defenderFrom + (defenderTo - defenderFrom) * progress);
    const attackerStrength = isLast
      ? attackerTo
      : Math.round(attackerFrom + (attackerTo - attackerFrom) * progress);
    plan.push({
      index,
      duration: duelExchangeDuration(index),
      attackerStrength,
      defenderStrength,
    });
  }
  return plan;
}

/**
 * The face-off duel beat for one contested slot
 * (RISE-0MWBX02H2005S77V, parent AC3/AC5/AC6).
 *
 * A decided face-off is presented as a paced duel between the two primary
 * cards: each exchange has the attacker lunge and draw a slash across the
 * defender while the defender visibly counter-strikes, then both badges
 * repaint to their truthful reduced strengths. The exchanges repeat while the
 * defender still holds strength; the exchange that takes it to zero crumbles
 * the defender out, and the completion callback fires. A **tie** or an
 * mutual **wipe** is never presented through this shape (the controller
 * keeps `playTieRemoval` for it).
 */
export interface DuelExchangeOptions {
  /** The winner (lunges and slashes). */
  readonly attacker: DuelCombatant;
  /** The loser (counter-strikes, then crumbles at zero). */
  readonly defender: DuelCombatant;
  /** The attacker's truthful final displayed strength (exchange-reduced). */
  readonly attackerFinalStrength: number;
  /** The defender's truthful final displayed strength (0 on a decided step). */
  readonly defenderFinalStrength: number;
  /**
   * Repaint hook fired after each exchange with a card's new displayed value.
   * The controller forwards this to `renderer.repaintCardStrength`.
   */
  readonly onStrengthChange?: (
    cardId: string,
    side: BoardSide,
    slotIndex: number,
    strength: number,
  ) => void;
  /** Called once the duel resolves (and any crumble has finished). */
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
  ): Phaser.Tweens.Tween | undefined {
    if (this.reducedMotion) {
      onMidpoint?.();
      onComplete?.();
      return undefined;
    }
    const restingScaleX = (target as unknown as { scaleX?: number }).scaleX ?? 1;
    const half = RISING_FLIP_DURATION / 2;
    return this.scene.tweens.add({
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
   * **single** placement entry point for both sides: the adversary's flight
   * ({@link placeAdversaryOnBoard}) delegates to it, and the player's
   * uncontested and contested flights (the contested one through
   * `animatePlacement`) both use it too, so no side can pace or sound its
   * placement differently (RISE-0MWMCVM1E005MS54). A contested flight's
   * `onComplete` landing hook opens `RISING_CASCADE_HOLD`, keeping the order
   * interim paint → flight → hold → settled repaint on both sides.
   *
   * Under reduced motion `placeCard` plays no SFX (it snaps instantly), so the
   * animator plays `SPIRIT_PLACE` itself to keep the "a card was played" signal
   * audible (RISE-0MVTOOUZC006MT9X). Full-motion placement is unchanged: the
   * beat stays sourced from `placeCard`'s `start` SFX to avoid a double-play.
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
    if (this.reducedMotion) {
      // placeCard plays no SFX in its reduced-motion branch, so the animator
      // plays the placement beat itself to keep the "a card was played" signal
      // audible (RISE-0MVTOOUZC006MT9X).
      this.playSfx(THERISING_SFX_KEYS.SPIRIT_PLACE);
    }
    this.scheduleCompletion(options.onComplete, RISING_ANIM_DURATION);
    return tween;
  }

  /**
   * Present an adversary's played card: turn it over **in its hand**, then
   * slide it face-up onto the chosen shared-board slot
   * (RISE-0MWBX68GF0066W77 AC1/AC2/AC3/AC4).
   *
   * The two beats are deliberately ordered so a play reads as one gesture —
   * the adversary shows its card, then lays it down:
   *
   * 1. **Turn over in the hand.** A container-safe {@link flipCard} over
   *    {@link RISING_FLIP_DURATION} runs at the card's captured hand position;
   *    its midpoint lets the caller drop the card-back overlay and show the
   *    face while the card is still in the hand region. The card is raised to
   *    {@link RISING_HAND_TURN_DEPTH} for the whole presentation so a
   *    neighbouring hand card cannot hide the turn-over (AC2).
   * 2. **Slide face-up.** Once the flip completes, the slide **is**
   *    {@link placeOnBoard}: same `placeCard` snap, same
   *    {@link RISING_ANIM_DURATION} and the same `sfx-card-swap` beat, so the
   *    player's and the adversary's placements cannot diverge in pace or
   *    audio. There is **no** landing flip — the card arrives face-up — and
   *    the caller's `onComplete` (the landing hook) fires only once it has
   *    landed, so the contested hold and the settled repaint keep their order
   *    (AC4). The raised depth is settled back to the card's resting value on
   *    landing.
   *
   * The player's contested placement is not a separate beat: it uses the same
   * {@link placeOnBoard} slide from its captured hand position, and its landing
   * hook opens the same `RISING_CASCADE_HOLD` before the settled repaint, so the
   * two sides share one pace, one entry point and one audio policy
   * (RISE-0MWMCVM1E005MS54). This method adds only the hidden-hand turn-over
   * prelude the adversary needs.
   *
   * Under reduced motion the card lands instantly: no travel, no flip and no
   * added delay (the reveal is applied on the same tick), while the placement
   * beat is unchanged from the player's placement (AC5).
   *
   * Fire-and-forget: nothing waits on this flight, so a caller can hand the
   * round on immediately. A missing/destroyed target is Phaser's concern, not
   * this method's — the controller never calls it without a live sprite.
   */
  placeAdversaryOnBoard(options: PlaceAdversaryOnBoardOptions): Phaser.Tweens.Tween {
    const reveal = options.reveal ?? false;
    if (!reveal) {
      // A revealed hand flies face-up: the player's placement, unchanged — no
      // card back is forced on, no flip is created and the reveal never fires
      // (AC3).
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

    // Raise the card above the hand band for the turn-over (AC2). The resting
    // depth is captured now and settled back once the card lands on the slot.
    const depthTarget = options.target as unknown as {
      depth?: number;
      setDepth?: (depth: number) => void;
    };
    const restingDepth = depthTarget.depth ?? 0;
    depthTarget.setDepth?.(RISING_HAND_TURN_DEPTH);

    // Beat 1: turn the card over in the hand (face swapped at the midpoint).
    // A full-motion flip always creates its leading close tween, so the
    // optional return only widens for the reduced-motion snap handled above.
    return this.flipCard(options.target, options.onReveal, () => {
      // Beat 2: now slide the face-up card onto the slot. The caller's
      // `onComplete` (the landing hook) runs at the slide's completion, never
      // at the flip's end, so the settled repaint cannot paint over a card
      // still in flight.
      this.placeOnBoard({
        target: options.target,
        destination: options.destination,
        onComplete: () => {
          depthTarget.setDepth?.(restingDepth);
          options.onComplete?.();
        },
      });
    }) as Phaser.Tweens.Tween;
  }

  /**
   * Fly a discarded card to its owner's discard pile centre
   * (RISE-0MW18M9NJ0094BUY AC1/AC3/AC4, shipped by RISE-0MW3MG6H30017F24).
   *
   * The travel is the shared core `discardCard` helper's **destination** path:
   * `destX`/`destY` from the layout document, a flight {@link depth} above the
   * hand row and the board, and the pile sprite reused after landing
   * (`destroyAfter: false`) unless the caller is disposing of a board card
   * under `instantFaceOff`. The helper is handed `soundManager` + `sfx` for
   * policy parity, but its destination path plays **no** SFX and its
   * reduced-motion branch returns before any `onStart` — so this method plays
   * the single `SPIRIT_DISCARD` beat itself, on both paths (AC6/AC10: exactly
   * one discard sound per discard, animated or not).
   *
   * With {@link DiscardToPileOptions.reveal} the card flies showing its back
   * and hands over to the container-safe {@link flipCard} only once the flight
   * has landed, so the caller swaps the visible face at the flip's midpoint —
   * the existing `card-back-overlay` + reveal idiom, never a forced back for a
   * dev-revealed adversary hand (AC5). Without it the card lands face-up as it
   * flew (the player's face-up pile).
   *
   * Under reduced motion nothing travels and nothing flips: the helper snaps
   * the card to the pile on the same tick, the reveal is applied immediately
   * and the completion settles on the instant window, while the discard SFX
   * still plays (AC10).
   */
  discardToPile(options: DiscardToPileOptions): DiscardFlight {
    const reveal = options.reveal ?? false;
    const tween = discardCard({
      scene: this.scene,
      // Spirit/adversary cards are `Container`s: they carry the alpha/scale
      // components the helper animates, but not its (optional) texture path —
      // the landing reveal therefore reuses this animator's `flipCard`.
      target: options.target as unknown as DiscardCardOptions['target'],
      destX: options.destination.x,
      destY: options.destination.y,
      duration: RISING_DISCARD_FLIGHT_DURATION,
      depth: options.depth,
      destroyAfter: options.destroyAfter ?? false,
      reducedMotion: this.reducedMotion,
      soundManager: this.soundManager,
      sfx: { start: THERISING_SFX_KEYS.SPIRIT_DISCARD },
    });

    this.playSfx(THERISING_SFX_KEYS.SPIRIT_DISCARD);

    // The landing settles on its own timer rather than wrapping the caller's
    // `onComplete`, so the completion callback keeps its identity (tests and
    // callers compare it) and a caller that supplies no callback can still
    // await the beat.
    const landing = new Promise<void>((resolve) => {
      if (this.reducedMotion) {
        if (reveal) options.onReveal?.();
        this.scheduleCompletion(options.onComplete, RISING_DISCARD_FLIGHT_DURATION);
        this.scheduleCompletion(resolve, RISING_DISCARD_FLIGHT_DURATION);
        return;
      }
      if (reveal) {
        // Flight then flip, mirroring the draw and the adversary placement.
        this.scheduleCompletion(() => {
          this.flipCard(options.target, options.onReveal, options.onComplete);
        }, RISING_DISCARD_FLIGHT_DURATION);
        this.scheduleCompletion(resolve, RISING_DISCARD_REVEAL_MS);
        return;
      }
      this.scheduleCompletion(options.onComplete, RISING_DISCARD_FLIGHT_DURATION);
      this.scheduleCompletion(resolve, RISING_DISCARD_FLIGHT_DURATION);
    });

    return { tween, landing };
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
   * Run one contested pair's attack beat (AC2 RISE-0MVFSARH7009U5P9).
   *
   * The winning card lunges toward the losing card's centre (stopping short
   * of it), holds for {@link RISING_ATTACK_STAGE_GAP}, and only then is a
   * bright slash stroke drawn across the loser at the face-off depth; after a
   * second {@link RISING_ATTACK_STAGE_GAP} the winner withdraws to its rest
   * position before the beat completes. The two named pauses keep each
   * sub-stage separately readable (RISE-0MVOHUSQB000BVD6 AC3). The
   * slash/impact SFX fires on the hit through {@link playSfx}
   * (`SoundManager`/`safePlaySound`) and plays under reduced motion too (AC11)
   * — but under reduced motion there is no lunge, no stroke and no pause: the
   * winner does not move and the beat settles immediately (AC8), so the same
   * information arrives without the travel.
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
        // The lunge lands and the beat *holds* for the first inter-stage
        // pause, so the lunge reads as its own stage before the hit.
        this.scene.time.delayedCall(RISING_ATTACK_STAGE_GAP, () => {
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
          // Withdraw: after the stroke fades *and* the second inter-stage
          // pause, the winner returns to rest.
          this.scene.tweens.add({
            targets: attacker as unknown as object,
            x: rest.x,
            y: rest.y,
            delay: RISING_ATTACK_SLASH_DURATION + RISING_ATTACK_STAGE_GAP,
            duration: RISING_ATTACK_RETURN_DURATION,
            ease: 'Sine.out',
            onComplete: () => {
              options.onComplete?.();
            },
          });
        });
      },
    });
  }

  /**
   * Present one step of an immediate face-off cascade (AC2).
   *
   * Reuses the existing fight beat ({@link TheRisingAnimator.attackCard}) so a
   * cascade step reads exactly like an end-of-round pair and — on a slot-0
   * both-card resolution — pops the winner's own-card VP alongside it. The
   * controller schedules one call per step at {@link cascadeStepOffset}, so a
   * multi-step cascade plays out beat by beat instead of as a jump-cut.
   *
   * The cascade is owned by every **immediate** face-off mechanic
   * (`progressiveFaceOff` and `instantFaceOff`, resolved through the shared
   * {@link isImmediateFaceOffMechanic} predicate so a fourth mechanic can
   * never silently skip the beat); only a non-immediate mechanic plays no
   * cascade beat, so nothing is tweened for it (AC2). Its completion callback
   * is still invoked so a caller never stalls its own sequencing. Under
   * reduced motion the beat snaps and the impact SFX still plays (the outcome
   * is audible, only travel is skipped — the existing reduced-motion
   * contract).
   *
   * **Retired from the controller** (RISE-0MWR0QDFW002I4LZ): every face-off
   * step now takes the arena, and a renderer that cannot stage it settles
   * statically, so no production call site reaches this beat. The surface is
   * kept (and still unit-tested) until RISE-0MWR0QDZU0034ZSI deletes it with
   * the rest of the retired in-place choreography.
   */
  playCascadeStep(options: CascadeStepOptions): void {
    if (isImmediateFaceOffMechanic(getProgressionMechanic())) {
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
   * Present the removal beat of a **tied** cascade step (RISE-0MVRMID1B0098HAY).
   *
   * A drawn duel has no winner to lunge and no VP to pop, so the beat is a
   * mutual destruction: one slash stroke per tied card, drawn where the cards
   * stood, fading with the cards themselves. Nothing about it is a winner's
   * flourish — no attack lunge, no `+N VP` pop and no attack sound — so the
   * presentation can never read a tie as a win for either side.
   *
   * Owned by every **immediate** face-off mechanic (`progressiveFaceOff` and
   * `instantFaceOff`, via the shared {@link isImmediateFaceOffMechanic}
   * predicate) like the rest of the cascade: a non-immediate mechanic plays
   * no cascade beat and the callback still fires so a caller never stalls.
   * Under reduced motion there is no travel and the panels carry the same
   * information on the commit tick (the existing reduced-motion contract).
   *
   * Since RISE-0MWR0QDFW002I4LZ the controller reaches this beat only through
   * {@link TheRisingAnimator.duelPairs}'s `tieRemoval` — an arena draw — never
   * as an in-place stand-in for a stage that could not be painted.
   */
  playTieRemoval(options: TieRemovalOptions): void {
    if (isImmediateFaceOffMechanic(getProgressionMechanic())) {
      this.presentTieRemoval(options);
      return;
    }
    options.onComplete?.();
  }

  /**
   * Present the tied pair's removal itself, for the mechanic that owns it.
   *
   * Split out of {@link TheRisingAnimator.playTieRemoval} so the owning
   * mechanic is named positively at the fork, matching
   * {@link TheRisingAnimator.presentCascadeStep}.
   */
  private presentTieRemoval(options: TieRemovalOptions): void {
    const leaving = options.removed ?? [];
    const beats = options.strikes.length + leaving.length;
    if (this.reducedMotion || beats === 0) {
      // Reduced motion: the face-off indication already reads "both cards
      // gone, nobody scored", so the beat snaps instead of travelling.
      options.onComplete?.();
      return;
    }
    let remaining = beats;
    const settled = (): void => {
      remaining -= 1;
      if (remaining === 0) options.onComplete?.();
    };
    for (const strike of options.strikes) {
      const stroke = this.drawSlashStroke(strike);
      this.scene.tweens.add({
        targets: stroke as unknown as object,
        alpha: 0,
        duration: RISING_TIE_REMOVAL_DURATION,
        ease: 'Sine.out',
        onComplete: () => {
          stroke.destroy();
          settled();
        },
      });
    }
    for (const card of leaving) {
      this.scene.tweens.add({
        targets: card as unknown as object,
        alpha: 0,
        duration: RISING_TIE_REMOVAL_DURATION,
        ease: 'Sine.in',
        onComplete: settled,
      });
    }
  }

  /**
   * Play a decided face-off as a paced duel of shrinking exchanges
   * (RISE-0MWBX02H2005S77V, parent AC3/AC4/AC5/AC6).
   *
   * The duel is derived from the resolution record's truthful strengths: the
   * defender (loser) falls to zero and crumbles, while the attacker (winner)
   * falls only by the damage it actually absorbed. The exchange plan comes from
   * {@link duelExchangePlan} and its total is asserted against
   * {@link RISING_FACEOFF_STEP_BUDGET} before a single tween runs, so a future
   * re-tune fails loudly instead of silently lengthening the face-off (AC6).
   *
   * Each exchange has the attacker lunge and slash the defender while the
   * defender counter-strikes, then both badges repaint to their truthful
   * reduced values (AC1). A readable pause separates exchanges (AC2), and the
   * sequence repeats while the defender still holds strength; the exchange
   * that takes it to zero crumbles it out (AC3/AC4) and completes the beat.
   *
   * Under reduced motion there is no travel, slash or crumble: the beat snaps
   * and the completion callback fires immediately (AC7) — the face-off panel
   * and settled repaint carry the same information.
   */
  duelExchange(options: DuelExchangeOptions): void {
    const { attacker, defender } = options;
    const plan = duelExchangePlan(
      attacker.displayedStrength,
      options.attackerFinalStrength,
      defender.displayedStrength,
      options.defenderFinalStrength,
    );

    // Bound and assert the cadence before animating: the schedule is a named,
    // tested constant, not ad-hoc arithmetic buried in the beat (AC6).
    const crumbleCount =
      (Math.round(options.defenderFinalStrength) <= 0 ? 1 : 0)
      + (Math.round(options.attackerFinalStrength) <= 0 ? 1 : 0);
    duelStepFitsBudget(plan.length, crumbleCount);

    if (this.reducedMotion) {
      options.onComplete?.();
      return;
    }

    const attackerRest = { x: attacker.sprite.x, y: attacker.sprite.y };
    const defenderRest = { x: defender.sprite.x, y: defender.sprite.y };

    const runStep = (stepIndex: number): void => {
      if (stepIndex >= plan.length) {
        options.onComplete?.();
        return;
      }
      const step = plan[stepIndex]!;
      const attackerLunge = {
        x: attackerRest.x + (defenderRest.x - attackerRest.x) * RISING_ATTACK_LUNGE_FRACTION,
        y: attackerRest.y + (defenderRest.y - attackerRest.y) * RISING_ATTACK_LUNGE_FRACTION,
      };
      const defenderLunge = {
        x: defenderRest.x + (attackerRest.x - defenderRest.x) * RISING_ATTACK_LUNGE_FRACTION,
        y: defenderRest.y + (attackerRest.y - defenderRest.y) * RISING_ATTACK_LUNGE_FRACTION,
      };
      const lungeDuration = Math.max(1, Math.round(step.duration * 0.35));
      const slashDuration = Math.max(1, Math.round(step.duration * 0.35));
      const returnDuration = Math.max(1, step.duration - lungeDuration - slashDuration);

      // The attacker's blow: lunge in, then a slash across the defender.
      this.scene.tweens.add({
        targets: attacker.sprite as unknown as object,
        x: attackerLunge.x,
        y: attackerLunge.y,
        duration: lungeDuration,
        ease: 'Sine.in',
        onComplete: () => {
          this.playSfx(THERISING_SFX_KEYS.ATTACK_SLASH);
          const blow = this.drawSlashStroke(defenderRest);
          // The defender's counter-strike: lunge toward the attacker with its
          // own stroke, so each side visibly strikes (AC1).
          this.scene.tweens.add({
            targets: defender.sprite as unknown as object,
            x: defenderLunge.x,
            y: defenderLunge.y,
            duration: slashDuration,
            ease: 'Sine.inOut',
          });
          const counter = this.drawSlashStroke(
            { x: attackerLunge.x, y: attackerLunge.y },
          );
          this.scene.tweens.add({
            targets: blow as unknown as object,
            alpha: 0,
            duration: slashDuration,
            ease: 'Sine.out',
            onComplete: () => blow.destroy(),
          });
          this.scene.tweens.add({
            targets: counter as unknown as object,
            alpha: 0,
            duration: slashDuration,
            ease: 'Sine.out',
            onComplete: () => counter.destroy(),
          });

          // Repaint both badges to their truthful values for this exchange.
          options.onStrengthChange?.(
            attacker.cardId,
            attacker.side,
            attacker.slotIndex,
            step.attackerStrength,
          );
          options.onStrengthChange?.(
            defender.cardId,
            defender.side,
            defender.slotIndex,
            step.defenderStrength,
          );

          // Withdraw both cards to rest before the next exchange (or crumble).
          this.scene.tweens.add({
            targets: attacker.sprite as unknown as object,
            x: attackerRest.x,
            y: attackerRest.y,
            duration: returnDuration,
            ease: 'Sine.out',
          });
          this.scene.tweens.add({
            targets: defender.sprite as unknown as object,
            x: defenderRest.x,
            y: defenderRest.y,
            duration: returnDuration,
            ease: 'Sine.out',
            onComplete: () => {
              const defenderDone = step.defenderStrength <= 0;
              const attackerDone = step.attackerStrength <= 0;
              if (defenderDone) {
                this.crumbleCard(defender.sprite, () => options.onComplete?.());
                return;
              }
              if (attackerDone) {
                this.crumbleCard(attacker.sprite, () => options.onComplete?.());
                return;
              }
              // A readable pause, then the next (shorter) exchange (AC2/AC4).
              this.scene.time.delayedCall(RISING_EXCHANGE_PAUSE, () => {
                runStep(stepIndex + 1);
              });
            },
          });
        },
      });
    };

    runStep(0);
  }

  /**
   * Crumble a batch of cards the record removed **without** a disposal flight,
   * where they stand (RISE-0MWOW79BQ009FSCQ, parent AC1/AC2).
   *
   * Every card plays the **shipped** {@link TheRisingAnimator.crumbleCard}
   * beat — the same scale + alpha fall over {@link RISING_CRUMBLE_DURATION} with
   * the same ease a paired duel defender already plays — so a card removed by
   * the in-place cascade leaves with exactly the exit a duelled defender has.
   * The beat settles once after the last card has landed (never per card), which
   * lets the caller run its own tail on the same cadence as the existing
   * disposal flights; the cascade's per-step budget is untouched because no new
   * beat is scheduled.
   *
   * Under reduced motion nothing travels: each card is hidden outright on the
   * commit tick (the settled repaint already paints the removal), with no tween
   * (parent AC4). An empty set settles immediately rather than stalling the
   * caller, so a missing sprite can never hang the cascade.
   *
   * Presentation only: the rules layer already removed every card; this method
   * re-derives nothing and writes no state.
   */
  crumbleCards(cards: readonly RisingCardTarget[], onComplete?: () => void): void {
    if (cards.length === 0) {
      onComplete?.();
      return;
    }
    if (this.reducedMotion) {
      for (const card of cards) {
        const target = card as unknown as {
          alpha?: number;
          setVisible?: (value: boolean) => void;
        };
        target.alpha = 0;
        target.setVisible?.(false);
      }
      onComplete?.();
      return;
    }
    let remaining = cards.length;
    const settled = (): void => {
      remaining -= 1;
      if (remaining === 0) onComplete?.();
    };
    for (const card of cards) {
      this.crumbleCard(card, settled);
    }
  }

  /**
   * Crumble a card out of the duel: scale it down and fade it out over
   * {@link RISING_CRUMBLE_DURATION}, then run the completion callback
   * (RISE-0MWBX02H2005S77V, parent AC5).
   *
   * Presentation only: the rules layer already removed the loser; the crumble
   * is the visible exit. It is a no-op beyond an immediate callback under
   * reduced motion, where the settled repaint already paints the removal.
   */
  private crumbleCard(card: RisingCardTarget, onComplete?: () => void): void {
    if (this.reducedMotion) {
      onComplete?.();
      return;
    }
    const target = card as unknown as {
      scale?: number;
      alpha?: number;
      setScale?: (value: number) => void;
    };
    this.scene.tweens.add({
      targets: card as unknown as object,
      scale: 0,
      alpha: 0,
      duration: RISING_CRUMBLE_DURATION,
      ease: 'Sine.in',
      onComplete: () => {
        target.setScale?.(0);
        onComplete?.();
      },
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
   * In deferred-return mode (`deferReturn`, RISE-0MWC4C49S0019AZK) the return
   * half is held back: the helpers slide in, {@link HelperTuckOptions.onTucked}
   * fires once they are all in place, and the method returns a handle that
   * triggers their return (so the duel can interpose, AC7). The handle fires
   * the call's {@link HelperTuckOptions.onComplete} once every returned helper
   * lands; on the reduced-motion or empty-move paths the call completes
   * immediately and the handle is a no-op.
   *
   * Under reduced motion there is no travel: the same information (each
   * helper's strength and the side's support bonus) is carried by the face-off
   * panel's support read-out, which paints on the same tick — the beat
   * collapses and the callback fires immediately (AC6, the existing
   * reduced-motion contract).
   *
   * Presentation only: rules state is never touched.
   */
  tuckHelpers(options: HelperTuckOptions): (() => void) | undefined {
    const { moves } = options;
    if (moves.length === 0) {
      options.onTucked?.();
      options.onComplete?.();
      return undefined;
    }
    if (this.reducedMotion) {
      // No travel and no badge: the read-out on the panel paints the same
      // strengths and bonus on this tick (AC6 reduced-motion contract).
      options.onTucked?.();
      options.onComplete?.();
      return undefined;
    }
    if (options.deferReturn) {
      return this.tuckInAndDeferReturn(options);
    }
    this.tuckAndReturn(options);
    return undefined;
  }

  /**
   * The existing tuck → hold → return beat, byte-for-byte (the auto-return
   * mode of {@link TheRisingAnimator.tuckHelpers}).
   */
  private tuckAndReturn(options: HelperTuckOptions): void {
    const { moves } = options;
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
   * One helper's tuck-in state, held for the deferred return
   * (RISE-0MWC4C49S0019AZK, parent AC7).
   */
  private tuckInAndDeferReturn(options: HelperTuckOptions): () => void {
    const pending: TuckedHelper[] = [];
    let tucked = 0;
    for (const move of options.moves) {
      const card = move.target as unknown as {
        x: number;
        y: number;
        depth?: number;
        setDepth?: (depth: number) => void;
      };
      // Restart from the helper's resting position, as the auto-return beat
      // does (the caller captured it from the live sprite).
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
          pending.push({
            card,
            x: move.from.x,
            y: move.from.y,
            restDepth,
            badge: this.paintHelperStrengthBadge(options.slotIndex, move),
          });
          tucked += 1;
          if (tucked < options.moves.length) return;
          options.onTucked?.();
        },
      });
    }
    return () => this.returnTuckedHelpers(pending, options.onComplete);
  }

  /**
   * Slide every deferred helper back to its slot and depth, then fire the
   * call's completion callback once the last return lands (parent AC7: "the
   * surviving supporters that tucked in animate back to their original board
   * slot and depth after the duel completes").
   */
  private returnTuckedHelpers(
    pending: readonly TuckedHelper[],
    onComplete?: () => void,
  ): void {
    let remaining = pending.length;
    if (remaining === 0) {
      onComplete?.();
      return;
    }
    for (const move of pending) {
      this.scene.tweens.add({
        targets: move.card as object,
        x: move.x,
        y: move.y,
        delay: RISING_HELPER_TUCK_HOLD_DURATION,
        duration: RISING_HELPER_TUCK_RETURN_DURATION,
        ease: 'Sine.inOut',
        onComplete: () => {
          // The helper returns to its slot and its depth: the board is
          // exactly as it was before the beat (AC6).
          move.card.setDepth?.(move.restDepth);
          move.badge.destroy();
          remaining -= 1;
          if (remaining === 0) {
            onComplete?.();
          }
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
   * Slide every surviving board card towards the present after a slot-0
   * conveyor shift (AC1/AC2).
   *
   * The travel is distance-agnostic: the caller passes each card's pre-shift and
   * compacted post-shift resting positions, so a card may slide across more than
   * one slot when the leading gap is wider than one.
   *
   * The caller captures each card's pre-shift and post-shift resting positions
   * (the renderer repaints the shifted board before this runs), so the move is
   * presentation only: the card is placed back at {@link TimelineShiftCardMove.from}
   * and tweened to {@link TimelineShiftCardMove.to} over the existing placement
   * duration. Under reduced motion every card snaps to its destination with no
   * travel. Every **immediate** face-off mechanic (`progressiveFaceOff` and
   * `instantFaceOff`, via the shared {@link isImmediateFaceOffMechanic}
   * predicate) shifts the timeline; a non-immediate mechanic moves no
   * surviving card and completes at once. The completion callback fires on
   * every path.
   */
  shiftTimelineCards(
    moves: readonly TimelineShiftCardMove[],
    onComplete?: () => void,
  ): void {
    if (isImmediateFaceOffMechanic(getProgressionMechanic()) && moves.length > 0) {
      this.slideTimelineCards(moves, onComplete);
      return;
    }
    onComplete?.();
  }

  /**
   * Slide a player stack from its source slot to its adjacent target slot after
   * a `move-timeline-card` action (RISE-0MWKKHOJD006J5JW).
   *
   * Reuses the conveyor's slot-to-slot slide ({@link slideTimelineCards}) so a
   * reposition reads exactly like a timeline shift: the caller passes each
   * member's pre-move and post-move resting positions (captured after the
   * settled repaint), and the whole fan travels together as one unit. Unlike
   * {@link shiftTimelineCards} the move is a **player action**, not a
   * mechanic-gated conveyor shift, so it animates under every progression
   * mechanic. Under reduced motion the cards snap to their destination; the
   * completion callback fires on every path.
   */
  slideStackMove(
    moves: readonly TimelineShiftCardMove[],
    onComplete?: () => void,
  ): void {
    if (moves.length === 0) {
      onComplete?.();
      return;
    }
    this.slideTimelineCards(moves, onComplete);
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
        duration: RISING_TIMELINE_SHIFT_DURATION,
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
   * Present the arena stage reveal (parent AC1, RISE-0MWGQKRP9001R7PW
   * AC1–AC5).
   *
   * The reveal runs the backdrop fade-in and every card lift **in parallel**:
   * the renderer's `revealBackdrop` hook starts the fade, each contesting card
   * lifts from its board slot to its row target over
   * {@link RISING_ARENA_CARD_LIFT_DURATION}, and the beat settles once the
   * last of the two motions lands ({@link RISING_ARENA_STAGE_REVEAL_MS}). The
   * lifted cards are raised to {@link RISING_ARENA_ROW_DEPTH} for the lift so
   * they ride above the backdrop — which itself sits above the rest of the
   * tableau at {@link RISING_ARENA_BACKDROP_DEPTH}, obscuring it for the
   * duration of the stage (AC3).
   *
   * Under reduced motion there is no travel: every card snaps to its row
   * target, the backdrop hook still fires (its reduced-motion branch shows the
   * stage statically), and the beat settles on the same tick (parent AC5).
   *
   * Presentation only (parent Q1: A): no rules state is read or written, so
   * the reveal — like the other presentation beats — is undo/redo-safe (AC5).
   *
   * Fire-and-forget: nothing waits on this sequence; a caller that needs the
   * reveal as a gate awaits {@link StageRevealOptions.onComplete} (or the
   * derived {@link RISING_ARENA_STAGE_REVEAL_MS}).
   */
  stageReveal(options: StageRevealOptions): void {
    const { lifts, onComplete } = options;
    if (this.reducedMotion) {
      for (const lift of lifts) {
        this.raiseToArenaRow(lift.target, lift.to);
      }
      options.revealBackdrop(() => undefined);
      onComplete?.();
      return;
    }
    let remaining = lifts.length + 1;
    const settled = (): void => {
      remaining -= 1;
      if (remaining === 0) {
        onComplete?.();
      }
    };
    options.revealBackdrop(settled);
    for (const lift of lifts) {
      this.liftToArenaRow(lift.target, lift.from, lift.to, settled);
    }
  }

  /**
   * Set a contesting card into its arena row: teleport it to `to` at the row
   * depth (the reduced-motion reveal, and the card's resting stage pose).
   */
  private raiseToArenaRow(
    target: RisingCardTarget,
    to: { x: number; y: number },
  ): void {
    const card = target as unknown as {
      x: number;
      y: number;
      setDepth?: (depth: number) => void;
    };
    card.x = to.x;
    card.y = to.y;
    card.setDepth?.(RISING_ARENA_ROW_DEPTH);
  }

  /**
   * Lift one contesting card from its board slot into its arena row over the
   * named lift duration, raising it to the row depth for the travel.
   */
  private liftToArenaRow(
    target: RisingCardTarget,
    from: { x: number; y: number },
    to: { x: number; y: number },
    onComplete?: () => void,
  ): void {
    const card = target as unknown as {
      x: number;
      y: number;
      setDepth?: (depth: number) => void;
    };
    card.x = from.x;
    card.y = from.y;
    card.setDepth?.(RISING_ARENA_ROW_DEPTH);
    this.scene.tweens.add({
      targets: card as object,
      x: to.x,
      y: to.y,
      duration: RISING_ARENA_CARD_LIFT_DURATION,
      ease: 'Sine.inOut',
      onComplete,
    });
  }

  /**
   * Present the weakest-first arena duel (parent AC3, RISE-0MWGQM0BY0029RK1).
   *
   * Pairs play one at a time from the weakest (each row's left-most card) using
   * the existing {@link TheRisingAnimator.duelExchange} beat, each repainting the
   * winner's badge to its recorded true strength and crumbling the recorded
   * loser, then handing over to the next pair — so the fight repeats until the
   * recorded resolution is complete (AC1/AC2/AC3/AC5). Once the last pair has
   * resolved, every straggler the record **removes** is consumed with the same
   * crumble beat where it stands (parent AC1/AC2): the losing row's unpaired
   * cards end their presentation exactly like a paired defender, while a
   * straggler the record keeps is never faded or dropped (AC4). A straggler
   * whose sprite cannot be resolved is skipped without stalling the sequence
   * (AC5). A tied step keeps the existing mutual-destruction beat:
   * {@link TheRisingAnimator.playTieRemoval} strikes both tied cards together
   * when the caller supplies their strike points (AC4).
   *
   * The straggler exit beat is documented here and on the in-place tail
   * (`TheRisingTurnController.finishStepPresentation`) under
   * RISE-0MWOW7KL1003UFAW AC2/AC3, so every removed card — a duelled defender, a
   * straggler or a swept supporter — has a named exit and no comment claims one
   * simply vanishes.
   *
   * Presentation only: nothing here reads or writes rules state, so the sequence
   * is undo/redo-safe like every other presentation beat.
   */
  duelPairs(options: ArenaDuelPairsOptions): void {
    const { sequence } = options;
    if (this.reducedMotion) {
      // Static arena (parent AC5, producer Q3: B): no strokes, no lunge, no
      // counter-strike, no flights. The outcome is painted straight onto the
      // stage — every winning card repainted to its true recorded strength and
      // every loser removed outright — so nothing the fight would have shown is
      // lost, and the audio beats belong to the caller's presentation. Removed
      // stragglers are hidden the same way, on the commit tick and with no
      // crumble/fade tween (parent AC3): nothing new travels under reduced
      // motion.
      if (sequence.tie) {
        this.playTieRemoval({
          stepIndex: 0,
          strikes: [],
          ...(options.onComplete ? { onComplete: options.onComplete } : {}),
        });
        return;
      }
      for (const pair of sequence.pairs) {
        options.onStrengthChange?.(
          pair.attackerCardId,
          pair.attackerSide,
          pair.attackerSlotIndex,
          pair.attackerFinalStrength,
        );
        options.onRemove?.(pair.defenderCardId, pair.defenderSide, pair.defenderSlotIndex);
      }
      for (const straggler of sequence.stragglers) {
        if (!straggler.removed) continue;
        options.onRemove?.(straggler.cardId, straggler.side, straggler.slotIndex ?? 0);
      }
      options.onComplete?.();
      return;
    }
    if (sequence.tie) {
      this.playTieRemoval({
        stepIndex: 0,
        strikes: options.tieRemoval?.strikes ?? [],
        ...(options.tieRemoval?.removed ? { removed: options.tieRemoval.removed } : {}),
        ...(options.onComplete ? { onComplete: options.onComplete } : {}),
      });
      return;
    }
    // The stragglers settle after the last pair: only a removed straggler is
    // consumed, and each plays the same crumble a paired defender already plays
    // where it stands. A straggler with no resolvable sprite is skipped (no
    // tween, no error) and the sequence still settles once every staged crumble
    // has landed.
    const fadeStragglers = (): void => {
      const resolveStraggler = options.resolveStraggler;
      if (!resolveStraggler) {
        options.onComplete?.();
        return;
      }
      const targets: RisingCardTarget[] = [];
      for (const straggler of sequence.stragglers) {
        if (!straggler.removed) continue;
        const target = resolveStraggler(straggler);
        if (target) targets.push(target);
      }
      if (targets.length === 0) {
        options.onComplete?.();
        return;
      }
      let remaining = targets.length;
      const settled = (): void => {
        remaining -= 1;
        if (remaining === 0) options.onComplete?.();
      };
      for (const target of targets) {
        this.crumbleCard(target, settled);
      }
    };
    const pairs = sequence.pairs;
    const playPair = (index: number): void => {
      if (index >= pairs.length) {
        fadeStragglers();
        return;
      }
      const pair = pairs[index]!;
      const combatants = options.resolvePair(pair);
      if (!combatants) {
        // No live foe pair for this planned pair (its sprites are gone): skip
        // it rather than inventing motion the record does not support.
        playPair(index + 1);
        return;
      }
      this.duelExchange({
        attacker: combatants.attacker,
        defender: combatants.defender,
        attackerFinalStrength: pair.attackerFinalStrength,
        defenderFinalStrength: pair.defenderFinalStrength,
        ...(options.onStrengthChange ? { onStrengthChange: options.onStrengthChange } : {}),
        onComplete: () => playPair(index + 1),
      });
    };
    playPair(0);
  }

  /**
   * Clear the arena stage (parent AC4, RISE-0MWGQM4OP00977W7 AC1–AC4).
   *
   * The clear runs the backdrop fade-out and every survivor's flight home **in
   * parallel**: the renderer's `hideBackdrop` hook starts the fade, each
   * surviving card returns from its row seat to its timeline slot over
   * {@link RISING_ARENA_CARD_RETURN_DURATION} and regains its board depth on
   * landing, and the beat settles once the last of the two motions lands
   * ({@link RISING_ARENA_STAGE_CLEAR_MS}) — revealing the tableau (AC1/AC2).
   *
   * Only survivors are passed in a `returns` entry, so a card the record
   * removed never flies home (AC3). Under reduced motion there is no travel:
   * every card snaps to its slot and depth while the backdrop hook still fires
   * (its reduced-motion branch hides the stage instantly), so the clear lands on
   * the same tick.
   *
   * Presentation only: no rules state is read or written, so the clear — like
   * the reveal — is undo/redo-safe (AC4).
   */
  stageClear(options: StageClearOptions): void {
    const { returns, onComplete } = options;
    if (this.reducedMotion) {
      for (const move of returns) {
        this.returnFromArenaRow(move);
      }
      options.hideBackdrop(() => undefined);
      onComplete?.();
      return;
    }
    let remaining = returns.length + 1;
    const settled = (): void => {
      remaining -= 1;
      if (remaining === 0) {
        onComplete?.();
      }
    };
    options.hideBackdrop(settled);
    for (const move of returns) {
      this.flyFromArenaRow(move, settled);
    }
  }

  /**
   * Put a surviving card straight back on its timeline slot: the
   * reduced-motion clear and the card's resting pose after the stage.
   */
  private returnFromArenaRow(move: ArenaReturnMove): void {
    const card = move.target as unknown as {
      x: number;
      y: number;
      setDepth?: (depth: number) => void;
    };
    card.x = move.to.x;
    card.y = move.to.y;
    card.setDepth?.(move.depth);
  }

  /**
   * Fly one surviving card from its arena seat back to its timeline slot over
   * the named return duration, restoring its board depth on landing.
   */
  private flyFromArenaRow(move: ArenaReturnMove, onComplete?: () => void): void {
    const card = move.target as unknown as {
      x: number;
      y: number;
      setDepth?: (depth: number) => void;
    };
    card.x = move.from.x;
    card.y = move.from.y;
    this.scene.tweens.add({
      targets: card as object,
      x: move.to.x,
      y: move.to.y,
      duration: RISING_ARENA_CARD_RETURN_DURATION,
      ease: 'Sine.inOut',
      onComplete: () => {
        card.setDepth?.(move.depth);
        onComplete?.();
      },
    });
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

  /** Play the win or loss sting for a finished session. */
  playGameResult(outcome: 'won' | 'lost' | 'in-progress'): void {
    if (outcome === 'won') {
      this.playSfx(THERISING_SFX_KEYS.GAME_WIN);
    } else if (outcome === 'lost') {
      this.playSfx(THERISING_SFX_KEYS.GAME_LOST);
    }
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

  /**
   * Play an SFX through the shared SoundManager, falling back to scene audio.
   *
   * The fallback addresses the **namespace-scoped** cache key the scene
   * preloads ({@link risingSfxAssetKey}), so a scene whose sound system was
   * never initialised (a replay render, or a harness) still resolves the same
   * asset instead of reaching for a bare key the cache does not hold
   * (RISE-0MWMQAPZO004JMH6).
   */
  private playSfx(key: string): void {
    if (this.soundManager) {
      this.soundManager.play(key);
      return;
    }
    safePlaySound(this.scene, risingSfxAssetKey(key));
  }
}
