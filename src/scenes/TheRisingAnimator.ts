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
 * attack beat that accompanies an immediate face-off, the two-phase
 * crumple-and-throw exit of a card the face-off defeats or removes (the one
 * exit contract: 1.5 s crumple then a 1 s throw clear of the viewport, thrown
 * away from the card's own row — RISE-0MX0NRL240020YQF), the
 * mutual-destruction beat of a **tied** face-off (both tied cards struck down,
 * no winner flourish), the cascade that follows a slot-0 resolution, the
 * timeline shift,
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
import { safePlaySound, type SoundManager } from '@core-engine';
import { THERISING_SFX_KEYS, RISING_CARD_H, RISING_CARD_W, RISING_FACE_OFF_RESULT_DEPTH, RISING_HAND_TURN_DEPTH, RISING_ARENA_CARD_LIFT_DURATION, RISING_ARENA_CARD_RETURN_DURATION, RISING_ARENA_ROW_DEPTH, RISING_ARENA_ADVERSARY_ROW_Y, RISING_ARENA_PLAYER_ROW_Y, RISING_SUPPORT_ATTACK_BEAT_MS, RISING_SUPPORT_ATTACK_LUNGE_DURATION, RISING_SUPPORT_ATTACK_HOLD_DURATION, RISING_SUPPORT_ATTACK_SLASH_DURATION, RISING_SUPPORT_ATTACK_RETURN_DURATION, supportAttackBeatsFitBudget } from './TheRisingConstants';
import { risingSfxAssetKey } from './TheRisingSfx';
import type { BoardSide } from '../TheRisingOrdering';
import { getProgressionMechanic, isImmediateFaceOffMechanic } from '../TheRisingProgression';
import type { DamageAbsorption, FaceOffStackMember, ImmediateFaceOffStep, SupportBonus, SupportHelper } from '../TheRisingRules';
import { arenaRowCentres, THE_RISING_VIEWPORT } from './TheRisingLayoutAdapter';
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
 * Speed factor of the player's draw animation relative to the shared
 * placement lead-in: **0.5x** = half speed, so every draw phase takes twice as
 * long (producer review 2026-12-19, RISE-0MXN027SG002QVJ9).
 *
 * One constant: a different draw pace is re-tuned here without touching the
 * placement, discard or adversary timings.
 */
export const RISING_DRAW_SPEED_FACTOR = 0.5;

/**
 * Duration (ms) of the player's draw deal flight at the slowed draw speed:
 * the shared deal lead-in halved in speed (`380 / 0.5 = 760` ms).
 *
 * Only the player's draw uses this; placements, discards and the adversary's
 * deal keep {@link RISING_ANIM_DURATION}.
 */
export const RISING_DRAW_DEAL_DURATION =
  RISING_ANIM_DURATION / RISING_DRAW_SPEED_FACTOR;

/**
 * Duration (ms) of the player draw's in-place reveal flip at the slowed draw
 * speed: the shared flip halved in speed (`260 / 0.5 = 520` ms).
 */
export const RISING_DRAW_FLIP_DURATION =
  RISING_FLIP_DURATION / RISING_DRAW_SPEED_FACTOR;

/**
 * Total (ms) of the animated player draw: the deal flight plus the in-place
 * reveal flip (AC4), both at the 0.5x draw speed (1280 ms).
 *
 * Browser and unit tests await this one derived constant instead of a
 * hardcoded window, so re-pacing the draw is a one-constant change.
 */
export const RISING_DEAL_FLIP_MS =
  RISING_DRAW_DEAL_DURATION + RISING_DRAW_FLIP_DURATION;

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

// ── Adversary thinking pause (RISE-0MY63WWQP004FUXQ, AC1–AC4) ──
//
// Every adversary turn is visibly paced to last at least two seconds
// end-to-end: a "thinking" pause fills the gap between the player's action
// settling and the adversary's move, so the AI reads as an opponent
// considering its reply rather than an instant board diff. The pause is
// additive at the settle → adversary seam only — it never feeds the pinned
// end-of-round / cascade cadence budgets declared below.

/**
 * Minimum visible duration (ms) of an adversary turn: from the player's
 * action settling to the adversary's card movement becoming visible.
 *
 * The gap-filling thinking pause ({@link adversaryThinkingPauseMs}) is sized
 * to bring the total visible turn duration up to this floor, so existing
 * animation time that already reaches the floor adds no extra wait. It is a
 * single documented constant, so re-pacing the turn is a one-constant
 * change.
 */
export const RISING_ADVERSARY_TURN_MIN_DURATION_MS = 2000;

/**
 * The gap-filling thinking pause (ms) for the settle → adversary seam
 * (RISE-0MY63WWQP004FUXQ AC2/AC4).
 *
 * `max(0, floor − elapsed)`: motion that already reaches
 * {@link RISING_ADVERSARY_TURN_MIN_DURATION_MS} adds no extra wait, and the
 * pause never goes negative. Under reduced motion the pause collapses to
 * zero, so a reduced-motion turn is never artificially delayed. An unknown
 * settle time (`elapsedMs: null`) fails safe to the full floor.
 */
export function adversaryThinkingPauseMs(
  elapsedMs: number | null,
  reducedMotion: boolean,
): number {
  if (reducedMotion) return 0;
  const elapsed = elapsedMs === null ? 0 : Math.max(0, elapsedMs);
  return Math.max(0, RISING_ADVERSARY_TURN_MIN_DURATION_MS - elapsed);
}

/**
 * Start the adversary round at the settle → adversary seam, after the
 * gap-filling thinking pause (RISE-0MY63WWQP004FUXQ AC1/AC2).
 *
 * The round never starts before the pause elapses: with a positive pause the
 * start rides the injected scene clock, and with a zero pause (the floor is
 * already met, or reduced motion) it starts immediately and stacks no wait.
 * The seam is decision-agnostic — every adversary decision (draw, play,
 * discard, retire, moment) gets the same pacing — and no rules outcome is
 * gated: the rules state has already settled when the seam fires.
 */
export function scheduleAdversaryTurnStart(options: {
  /** Elapsed ms since the player's action settled, or `null` when unknown. */
  readonly elapsedMs: number | null;
  /** The scene's reduced-motion flag. */
  readonly reducedMotion: boolean;
  /** The scene clock's delayed-call surface. */
  readonly delayedCall: (delayMs: number, fn: () => void) => void;
  /** Starts the adversary round once the pause elapses. */
  readonly startAdversaryTurn: () => void;
}): void {
  const pauseMs = adversaryThinkingPauseMs(
    options.elapsedMs,
    options.reducedMotion,
  );
  if (pauseMs <= 0) {
    options.startAdversaryTurn();
    return;
  }
  options.delayedCall(pauseMs, options.startAdversaryTurn);
}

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
// await. A **tied** step is a mutual destruction — both tied cards leave — so it
// plays the same
// {@link TheRisingAnimator.duelExchange} attack beat as a decided step, as one
// clash that lands both sides on zero and crumbles both.
// Under a mechanic that is not an immediate face-off (a future non-immediate
// build — none ships today),
// {@link TheRisingAnimator.shiftTimelineCards} is a no-op (it still invokes its
// completion callback so a caller that skips animation never drops a transcript
// event).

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
 * Total (ms) of a cascade presentation — the **static-settlement** gate-release
 * offset.
 *
 * An arena renderer releases the gate on the last step's stage clear instead
 * (RISE-0MXAV59A5008X14P); a renderer that cannot stage the arena has no tail
 * to wait for, so it releases on this derived offset. Measured from the settled
 * repaint, so together with the placement flight (`RISING_ANIM_DURATION`) and
 * the pre-repaint hold (`RISING_CASCADE_HOLD`) it is the derived whole-beat
 * offset the presentation tests await, never a hardcoded window
 * (RISE-0MWMCVM1E005MS54).
 */
export function cascadeReleaseOffset(stepCount: number): number {
  return (
    cascadeShiftOffset(stepCount)
    + RISING_TIMELINE_SHIFT_DURATION
    + RISING_CASCADE_HOLD
  );
}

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
 * Duration (ms) of the arena draw's mutual clash — the one exchange a tie plays
 * (see {@link TheRisingAnimator.duelExchange}).
 *
 * Deliberately the same length as the **first decided duel exchange**
 * ({@link RISING_EXCHANGE_DURATION_FIRST}): a draw is a mutual destruction of
 * two matched cards, so its clash must read with the same weight as the opening
 * exchange of a decided duel rather than as a sub-second flicker
 * (RISE-0MX0HVOMS0079JFA AC1/AC3). It also matches the per-exchange proxy the
 * beat budget ({@link duelStepFitsBudget}) reserves for the tie's single
 * exchange, so the stated budget is never under-estimated.
 */
export const RISING_TIE_CLASH_DURATION = RISING_EXCHANGE_DURATION_FIRST;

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
 * Duration (ms) of a defeated card's crumple phase.
 *
 * When a card's displayed strength reaches zero it is defeated: it first
 * crumples — scales/shrinks and fades — over this window, then is thrown clear
 * of the viewport over {@link RISING_THROW_DURATION}. The two phases are the
 * recorded two-phase defeat exit ({@link RISING_DEFEAT_EXIT_MS}), which the
 * contested-step budget charges in full for every removed card.
 *
 * The crumple plays after the exchange that took the card to zero and before
 * the next exchange (if any) begins.
 */
export const RISING_CRUMBLE_DURATION = 1500;

/**
 * Duration (ms) of a defeated card's throw phase.
 *
 * After the crumple ({@link RISING_CRUMBLE_DURATION}) the defeated card travels
 * {@link RISING_THROW_DISTANCE} off screen in its own side's direction, so the
 * removal reads as a decisive exit rather than a fade in place.
 */
export const RISING_THROW_DURATION = 1000;

/**
 * Total (ms) of the two-phase defeat exit: crumple plus throw.
 *
 * The single named contract for how long a defeated card takes to leave the
 * screen (2,500 ms), derived from its two phases so a re-tune of either keeps
 * the total honest. The contested-step budget charges this whole exit per
 * removed card, never the crumple phase alone.
 */
export const RISING_DEFEAT_EXIT_MS =
  RISING_CRUMBLE_DURATION + RISING_THROW_DURATION;

/**
 * Distance (logical px) a defeated card is thrown — always clears the viewport.
 *
 * The throw phase ({@link RISING_THROW_DURATION}) carries the card this far
 * away from its arena seat, in its own side's direction (player → down,
 * adversary → up), so the card leaves the screen entirely.
 *
 * The distance is **derived from named values rather than a magic pixel
 * count**: the canonical viewport height plus one card height
 * ({@link THE_RISING_VIEWPORT} + {@link RISING_CARD_H}). An arena row is
 * anchored at `0.3 × height` (adversary) or `0.7 × height` (player), so the
 * farthest a seated card can be from the edge it is thrown towards is
 * `0.7 × height` plus its own half-height — comfortably less than the viewport
 * height alone. Adding a card height therefore guarantees the card always
 * clears the viewport from every row on both sides, at any supported layout.
 */
export const RISING_THROW_DISTANCE = THE_RISING_VIEWPORT.height + RISING_CARD_H;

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
 * Total (ms) of a duel step: all exchanges, inter-exchange pauses, and exits.
 *
 * The step comprises:
 * - N exchanges, each with its own {@link duelExchangeDuration},
 * - (N - 1) inter-exchange pauses of {@link RISING_EXCHANGE_PAUSE} ms,
 * - The **full two-phase defeat exit** ({@link RISING_DEFEAT_EXIT_MS}) for
 *   every card the step removes — never just its crumple phase.
 *
 * The budget assertion ({@link duelStepFitsBudget}) fires if the total exceeds
 * {@link RISING_FACEOFF_STEP_BUDGET}. This is the single named budget that
 * the scheduler checks before advancing to the next cascade step.
 *
 * @param exchangeCount - number of exchanges in the duel (≥ 1).
 * @param crumbleCount - number of cards removed (and so crumpled and thrown)
 *        during the step (≥ 0).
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
  // Each removed card plays the whole defeat exit: crumple, then throw.
  total += crumbleCount * RISING_DEFEAT_EXIT_MS;
  return total;
}

/**
 * Contested-step beat budget (ms) for a single face-off duel step.
 *
 * This is the maximum total time a single face-off duel step may consume
 * (exchanges + pauses + the full two-phase defeat exit per removed card)
 * before the scheduler advances to the next cascade step or the settled
 * repaint. It is deliberately larger than the old per-slot interval
 * ({@link RISING_CASCADE_STEP_INTERVAL}) because a multi-exchange duel must
 * accommodate multiple blows with readable pacing, and each removed card now
 * leaves through a 2.5-second crumple-and-throw exit.
 *
 * The budget is asserted by {@link duelStepFitsBudget} — if a computed step
 * total exceeds this value, the assertion fires with a message naming the
 * constants involved, so a future re-tune cannot silently break the cadence.
 *
 * **Derivation.** The shrinking exchange cadence is 600 → 420 → 294 → 205.8 ms;
 * from the fifth exchange onward every exchange sits at its
 * {@link RISING_EXCHANGE_DURATION_MIN} floor, so four exchanges is the longest
 * schedule the cadence actually shrinks over. The recorded worst-case reachable
 * step is therefore that schedule with **two** cards removed (a mutual wipe):
 *
 * - 4 exchanges: 600 + 420 + 294 + 205.8 = 1,519.8 ms
 * - 3 inter-exchange pauses: 3 × 150 = 450 ms
 * - 2 defeat exits: 2 × 2,500 = 5,000 ms
 * - total 6,969.8 ms, recorded as **7,000 ms** (rounded up for headroom).
 *
 * Every reachable duel shape fits: the shipped arena stages one absorbed damage
 * point per pair, and a row card carries an authored strength of at most 3, so
 * a staged pair runs at most three exchanges. A step that grows past the
 * recorded shape (for example five exchanges with two exits, 7,319.8 ms) fails
 * loudly rather than silently stretching the face-off.
 */
export const RISING_FACEOFF_STEP_BUDGET = 7000;

/**
 * Whether a duel step's total fits within the step budget.
 *
 * `exchangeCount` is the number of exchanges; `crumbleCount` is the number of
 * cards removed (and so crumpled and thrown) during the step. If the computed
 * total exceeds {@link RISING_FACEOFF_STEP_BUDGET}, the assertion fires with a
 * clear message naming the constants and the offending total.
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
      `pause=${RISING_EXCHANGE_PAUSE}ms, crumble=${RISING_CRUMBLE_DURATION}ms, ` +
      `throw=${RISING_THROW_DURATION}ms, exit=${RISING_DEFEAT_EXIT_MS}ms)`,
    );
  }
  return total <= RISING_FACEOFF_STEP_BUDGET;
}

/** A transformable card display object (a sprite or container). */
export type RisingCardTarget = Phaser.GameObjects.Components.Transform &
  Phaser.GameObjects.GameObject;

/**
 * A card leaving the board, paired with the side it fought on.
 *
 * The side decides the throw direction — away from the board for the card's own
 * row: player → down, adversary → up. The caller supplies it because it already
 * holds each card's owner (the duel's combatant record, the step record's
 * seat); the animator never re-derives ownership from a sprite.
 */
export interface CardExitTarget {
  /** The card display object to crumple and throw. */
  readonly target: RisingCardTarget;
  /** The side whose row the card leaves; sets the throw direction. */
  readonly side: BoardSide;
}

/**
 * Vertical travel (logical px) a defeated card's throw phase applies.
 *
 * Negative for the adversary (thrown **up**, away from the board) and positive
 * for the player (thrown **down**). The magnitude is
 * {@link RISING_THROW_DISTANCE}, which is derived from the viewport and card
 * heights so the card always clears the screen — never a hardcoded offset.
 */
export function throwOffsetForSide(side: BoardSide): number {
  return side === 'player' ? RISING_THROW_DISTANCE : -RISING_THROW_DISTANCE;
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
 * Options for the named moment-flight entry point
 * ({@link TheRisingAnimator.placeMomentOnBoard}, RISE-0MY6NIPGX0072ZSP).
 *
 * The caller moves the moment's board sprite to the **captured hand
 * position** before calling, so the flight starts where the card was seen in
 * the hand; the flight itself is the shared placement slide.
 */
export interface PlaceMomentOnBoardOptions {
  /** The moment's board sprite to animate. */
  readonly target: RisingCardTarget;
  /** Destination position (the target figure's slot). */
  readonly destination: { x: number; y: number };
  /** Called once the flight completes. */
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
 * Options for the no-battle moment sweep beat (RISE-0MX0J5U5Y001ZI8G AC2).
 *
 * A swept moment leaves its slot face-up for its owner's discard pile. The
 * beat is the discard flight idiom — no reveal flip — so the sweep reads as
 * the card leaving play rather than vanishing.
 */
export interface SweepMomentOptions {
  /** The moment display object to animate (the flight ghost at the slot). */
  readonly target: RisingCardTarget;
  /** Where the moment left the board (the slot's card position). */
  readonly source: { x: number; y: number };
  /** The owner's discard pile centre from the layout document. */
  readonly destination: { x: number; y: number };
  /** Flight depth, above the board and hand. */
  readonly depth: number;
  /** Destroy the flight ghost on landing (defaults to `true`). */
  readonly destroyAfter?: boolean;
  /** Called once the sweep flight has landed. */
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
 * One contesting card's lift into an arena row (parent AC1/AC2).
 *
 * The caller delivers the card's display object and two captured positions:
 * its board slot (`from`) and its arena row target (`to`, derived from the
 * layout anchors via {@link arenaRowCentres}), so the animator re-derives
 * neither the card nor the geometry (RISE-0MWGQKRP9001R7PW AC2).
 *
 * Only the position is supplied: the animator reads the card's current
 * rotation off the display object as the lift starts, zeroes it so the card is
 * seated upright in its row, and keeps it to restore on the clear
 * (RISE-0MX0I0IIQ001I4Z7 AC1/AC3). A board card carries its stack fan's tilt,
 * so a face-off staged from a multi-member stack would otherwise lean.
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
 * lifts from its board slot to its row target **and straightens upright**
 * (`rotation` tweened to 0; snapped under reduced motion), so the two run **in
 * parallel** and the beat settles on the longer of the two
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

// ── Arena row composition (RISE-0MWGQLV5R009KMA3, parent AC2;
//    all-participant rows, RISE-0MXUB0ULW007RC7A, parent AC4) ──
//
// The two rows hold **every participant** of the face-off: each side's entire
// contesting stack plus **every member** of each contributing support stack on
// both sides — including supporters the resolution removes — ordered weakest →
// strongest with the weakest card at the left. Every card is derived from the
// resolution record (the {@link ImmediateFaceOffStep}) — never from visual
// state — so a staged row can never disagree with the outcome the rules layer
// already settled: a removed card (contesting member or supporter) is staged
// too, flagged so its removal still plays visibly (the ghost/exit path seats a
// card the settled board no longer holds), and the survivor return leaves it
// behind.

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
   * A removed card is staged like any participant and still leaves visibly: it
   * plays the shared two-phase crumple-and-throw exit beat where it stood,
   * never a silent drop (RISE-0MWOW7KL1003UFAW AC2/AC3). A supporter the
   * settled board no longer holds is seated through the controller's
   * ghost/exit path, so the arena shows the card that took part
   * (RISE-0MXUB0ULW007RC7A AC4).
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
 * One member of a supporting helper's stack, expanded for the arena row.
 *
 * The card id is the helper's representative for its **top** member; a lower
 * member of a multi-card stack carries the derived id described in
 * {@link supporterStackMembers} — the record sums the stack but names no ids
 * beyond the representative, so the derivation is the row's only way to seat
 * every participant.
 */
interface SupportStackMember {
  readonly cardId: string;
  readonly strength: number;
}

/**
 * Expand one supporting helper into the members of its stack (bottom → top),
 * each with the strength the record gives it (RISE-0MXUB0ULW007RC7A AC4).
 *
 * A one-member helper (or a record without {@link SupportHelper.memberStrengths})
 * expands to exactly what it did before stacks existed: the representative at
 * the summed strength. A multi-member stack expands to **every** member, so a
 * band helper seats each card that took part rather than one representative:
 * the top member is the representative itself (the helper's latest-dying card),
 * and the members below take ids derived from it — the bottom member the
 * `-low` form of a `-top` representative id, deeper members indexed `-low-<n>`
 * — so every seat keeps a distinct, deterministic handle. The derived ids are
 * a presentation-only naming fallback: the record's strengths stay
 * authoritative, and the ids never feed the rules layer.
 */
function supporterStackMembers(
  helper: SupportHelper,
  resolveCardId?: (index: number, fallbackId: string) => string,
): readonly SupportStackMember[] {
  const strengths = helper.memberStrengths && helper.memberStrengths.length > 0
    ? helper.memberStrengths
    : [helper.strength];
  if (strengths.length === 1) {
    return [{
      cardId: resolveCardId ? resolveCardId(0, helper.cardId) : helper.cardId,
      strength: strengths[0]!,
    }];
  }
  const base = helper.cardId.replace(/-top$/, '');
  return strengths.map((strength, index) => {
    // Stack order is bottom → top; the top member is the representative.
    const fallback = index === strengths.length - 1
      ? helper.cardId
      : index === 0
        ? `${base}-low`
        : `${base}-low-${index}`;
    return {
      cardId: resolveCardId ? resolveCardId(index, fallback) : fallback,
      strength,
    };
  });
}

/**
 * Compose one side's arena row from the resolution record (parent AC1/AC2/AC3;
 * RISE-0MXUB0ULW007RC7A AC4).
 *
 * The row holds the side's **entire** contesting stack (both the winning and the
 * losing stack — the row *is* the contest) plus **every member** of each
 * contributing support stack, supporters the resolution removes included: the
 * arena shows the cards that took part, and a removed supporter's exit still
 * plays visibly (the controller seats a card the settled board no longer holds
 * through its ghost/exit path). The cards are ordered
 * weakest → strongest, weakest at the left; the record's own order (contest
 * stack bottom → top, then supporters left → right and within each support
 * stack bottom → top) breaks equal-strength ties, keeping the row deterministic.
 * Seats come from the row band's anchors ({@link arenaRowCentres}), so each row
 * is centred on the band and unequal-width rows still line up on the same
 * centre line (parent AC5); a deeper row simply divides the same envelope
 * tighter — every seat stays inside the band's anchors, so a deep stack never
 * overlaps the contested slot or the hand.
 */
function composeArenaSideRow(
  side: BoardSide,
  members: readonly FaceOffStackMember[],
  support: SupportBonus,
  contestedSlotIndex: number,
  removed: ReadonlySet<string>,
  band: RisingBandLayout,
  resolveSupporterCardId?: (
    helper: SupportHelper,
    index: number,
    fallbackId: string,
  ) => string,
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
  // Supporting cards: **every member** of every contributing stack is staged —
  // including the members the record removes (a support sweep, or a reduction
  // to zero): the arena shows the card that took part, and its removal still
  // plays through the removed flag's exit path (RISE-0MXUB0ULW007RC7A AC4).
  // The record's removal filter is deliberately gone; the `removed` flag
  // carries the removal from here, never an omission from the row.
  for (const helper of support.helpers) {
    const members = resolveSupporterCardId
      ? supporterStackMembers(helper, (index, fallback) =>
          resolveSupporterCardId(helper, index, fallback))
      : supporterStackMembers(helper);
    for (const member of members) {
      candidates.push({
        cardId: member.cardId,
        strength: member.strength,
        role: 'supporter',
        slotIndex: helper.slotIndex,
      });
    }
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
 * Optional rules-state context for {@link composeArenaRows}: resolves a
 * supporting stack member's real card id when the record itself carries no id
 * for it (an undamaged lower member, which has no exchange absorption entry).
 *
 * The callback reads the caller's pre-resolution mechanics state (the stack at
 * that side/slot/index) — never the visual display list — so a composed row
 * always names the real card the board holds.
 */
export interface ArenaRowCompositionContext {
  readonly supporterCardId?: (
    side: BoardSide,
    slotIndex: number,
    stackIndex: number,
  ) => string | undefined;
}

/**
 * Compose the two arena rows for one face-off resolution step (parent AC2,
 * RISE-0MWGQLV5R009KMA3; all-participant rows, RISE-0MXUB0ULW007RC7A).
 *
 * Pure and presentation-only, so a unit test can pin the composition, the
 * weakest-first ordering and the full-participant staging (contested members
 * and every supporting-stack member, removals flagged, never omitted) without a
 * live scene. The caller maps each row card's `cardId` to its live display
 * object — or a ghost where the card has already left the board — and lifts it
 * to its {@link ArenaRowCard.seat}.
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
  context?: ArenaRowCompositionContext,
): ArenaRows {
  const removed = new Set(step.removedCardIds);
  // The absorption record names every card the exchange damaged, by its real
  // card id, side, slot and stack index — the authoritative source for a
  // multi-member supporting stack's lower member ids. The context fills the
  // remaining undamaged members from the pre-resolution mechanics state; only
  // a record with neither falls back to the presentation-only derived id.
  const exchangeMemberIds = new Map<string, string>();
  for (const side of ['player', 'adversary'] as const) {
    for (const entry of step.exchange?.[side]?.absorbed ?? []) {
      exchangeMemberIds.set(
        `${side}:${entry.slotIndex}:${entry.stackIndex}`,
        entry.cardId,
      );
    }
  }
  const resolveSupporterCardId = (
    side: BoardSide,
    helper: SupportHelper,
    index: number,
    fallbackId: string,
  ): string =>
    exchangeMemberIds.get(`${side}:${helper.slotIndex}:${index}`)
    ?? context?.supporterCardId?.(side, helper.slotIndex, index)
    ?? fallbackId;
  return {
    adversary: composeArenaSideRow(
      'adversary',
      step.adversaryMembers,
      step.adversarySupport,
      step.slotIndex,
      removed,
      rows.adversaryRow,
      (helper, index, fallback) =>
        resolveSupporterCardId('adversary', helper, index, fallback),
    ),
    player: composeArenaSideRow(
      'player',
      step.playerMembers,
      step.playerSupport,
      step.slotIndex,
      removed,
      rows.playerRow,
      (helper, index, fallback) =>
        resolveSupporterCardId('player', helper, index, fallback),
    ),
  };
}

// ── Weakest-first arena duels (RISE-0MWGQM0BY0029RK1, parent AC3) ──
//
// The staged fight follows the resolution record's **absorption order**: one
// exchange per absorbed damage point, each staged against the card the record
// damages at that point (parent AC5 of RISE-0MX4IEZQH000ZED2). A member that
// absorbs several points is struck several times; a card the record leaves
// undamaged is never paired. Every number the fight paints comes from the
// record — the point's `strengthBefore` → `strengthAfter` — so the staged arena
// can never disagree with the outcome the rules layer already settled.

/**
 * One exchange of the arena duel (parent AC3, RISE-0MWGQM0BY0029RK1).
 *
 * A decided step derives one pair per absorbed damage point, walking each
 * side's `absorbed` list in the record's absorption order: the winner-side card
 * at that point is the attacker (it lunges and slashes) and the loser-side card
 * is the defender (it counter-strikes). Both cards are therefore cards the
 * record really damages, and both report the strength the record gives them for
 * that point.
 *
 * A record without an absorption list (a tie, which reports no exchange, or a
 * fixture built before the exchange existed) falls back to pairing the two
 * composed rows left to right, weakest first — the pre-record choreography.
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
  /** The attacker's **true** strength after this exchange. */
  readonly attackerFinalStrength: number;
  /** The defender's recorded strength after this exchange (`0` when removed). */
  readonly defenderFinalStrength: number;
  /** The slot the attacker stood in when the contest was recorded. */
  readonly attackerSlotIndex: number;
  /** The slot the defender stood in when the contest was recorded. */
  readonly defenderSlotIndex: number;
  /**
   * The attacker's recorded strength **before** this exchange, when the pair is
   * derived from the exchange's absorption record.
   *
   * Absent on a row-paired fallback pair, whose exchange starts from the live
   * combatant's displayed strength. Present so the duel counts each recorded
   * point down from the value the record held at that point instead of
   * re-deriving a spread from the card's composed strength.
   */
  readonly attackerStrengthBefore?: number;
  /** The defender's recorded strength before this exchange (see
   * {@link attackerStrengthBefore}). */
  readonly defenderStrengthBefore?: number;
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
 * The arena duel the composed rows and the resolution record imply for one
 * step (parent AC3, RISE-0MWGQM0BY0029RK1 AC1/AC3/AC5).
 *
 * Pure and presentation-only: a decided step is planned from the exchange's
 * absorption record (one pair per absorbed point, in absorption order), a step
 * that reports no exchange falls back to pairing the rows left-to-right
 * (weakest first), every strength is read from the record, and a **tie** is
 * flagged so the caller knows it must present a mutual destruction (AC4) rather
 * than a lopsided pair sequence.
 */
export interface ArenaDuelSequence {
  /**
   * Whether the record is a tie (a mutual destruction).
   *
   * The tie still carries **pairs** — both tied cards leave the board, so they
   * fight the shared attack exchange and both land on zero — and this flag only
   * marks the draw for the caller's draw semantics (no VP pop, `DRAWN` panel)
   * and the animator's single mutual clash.
   */
  readonly tie: boolean;
  /**
   * The pairs to play, in the record's absorption order on a decided step (and
   * weakest-first on a row-paired fallback or a tie).
   */
  readonly pairs: readonly ArenaDuelPair[];
  /**
   * Cards the pairs never stage — the participants the absorption record
   * leaves unpaired (supporting members, cards it absorbs no damage on).
   *
   * Each still performs **one support attack beat**, ordered after the
   * absorbed exchanges (RISE-0MXUB0V7M0068KB9 AC1): every staged participant
   * shows an attack, while the record-driven pairs stay untouched. A removed
   * straggler plays its beat before its exit beat.
   */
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

/** One absorbed damage point, in the record's absorption order. */
interface ArenaAbsorptionPoint {
  /** The card the damage reached. */
  readonly cardId: string;
  /** The side that owns the card (it is the side that absorbed the damage). */
  readonly side: BoardSide;
  /** The slot the member occupied when the damage reached it. */
  readonly slotIndex: number;
  /** The strength the member held before this point landed. */
  readonly strengthBefore: number;
  /** The strength the point leaves it at (`strengthBefore - 1`). */
  readonly strengthAfter: number;
}

/**
 * Expand one side's `absorbed` record into one point per absorbed damage unit.
 *
 * The symmetric exchange records a member that absorbed several points as one
 * entry (`strengthBefore` → `strengthAfter`); the arena stages every point as
 * its own exchange, so the badge counts down exactly as the record did. Entries
 * are emitted in the record's absorption order, so repeated points keep their
 * recorded sequence.
 */
function absorptionPoints(
  absorbed: readonly DamageAbsorption[] | undefined,
): ArenaAbsorptionPoint[] {
  const points: ArenaAbsorptionPoint[] = [];
  for (const entry of absorbed ?? []) {
    for (
      let strength = Math.trunc(entry.strengthBefore) - 1;
      strength >= Math.trunc(entry.strengthAfter);
      strength -= 1
    ) {
      points.push({
        cardId: entry.cardId,
        side: entry.side,
        slotIndex: entry.slotIndex,
        strengthBefore: strength + 1,
        strengthAfter: strength,
      });
    }
  }
  return points;
}

/**
 * Derive the arena duel from the composed rows and the record
 * (parent AC1/AC3/AC4/AC5, RISE-0MWGQM0BY0029RK1).
 *
 * A **decided** step is driven by the exchange's absorption record, not by row
 * position (parent AC5 of RISE-0MX4IEZQH000ZED2): one pair per absorbed damage
 * point, in absorption order. The winner side's point is the attacker and the
 * loser side's point is the defender, so every pair is fought between cards the
 * record really damages — a member that absorbed several points is struck
 * several times, a supporter the spill reached is struck where it stands, and no
 * card is ever staged as a stand-in for another. Each pair carries the point's
 * own `strengthBefore` → `strengthAfter`, so the badges count down exactly as
 * the record did.
 *
 * A record with no absorption list falls back to pairing the rows left to right
 * (the pre-record choreography): a **tied** step reports no exchange, and older
 * fixtures carry none either. There the rows are already ordered weakest →
 * strongest, so pairing their left-most unpaired cards walks stronger as the
 * fight goes on (AC1), the recorded winner's row is the attacker (AC5), and each
 * defender ends on the recorded removal to zero (AC3).
 *
 * A **tied** step is a mutual destruction — both tied stacks leave the board —
 * so it is planned as a fight too: the player's row is paired against the
 * adversary's, one card at a time from the weakest, and every removed card ends
 * on **zero** because a draw destroys both sides. A tied card has no winner to
 * orient the pair, so the player's row is the attacker by convention; both
 * sides lunge and strike in the exchange beat regardless. Anything left unpaired
 * is a removed straggler, so no tied card ever leaves without its exit beat.
 *
 * @param rows The composed arena rows for the step.
 * @param step The resolution record the rows and every strength derive from.
 */
export function arenaDuelSequence(
  rows: ArenaRows,
  step: ImmediateFaceOffStep,
): ArenaDuelSequence {
  if (step.outcome === 'tie') {
    const tiedPairs: ArenaDuelPair[] = [];
    const tiedPairCount = Math.min(rows.player.length, rows.adversary.length);
    for (let index = 0; index < tiedPairCount; index += 1) {
      const attacker = rows.player[index]!;
      const defender = rows.adversary[index]!;
      tiedPairs.push({
        attackerCardId: attacker.cardId,
        defenderCardId: defender.cardId,
        attackerSide: 'player',
        defenderSide: 'adversary',
        // Both sides of a draw are destroyed, so each removed card ends at
        // zero; a card the record somehow keeps keeps its own truth.
        attackerFinalStrength: attacker.removed ? 0 : arenaRowFinalStrength(attacker, step),
        defenderFinalStrength: defender.removed ? 0 : arenaRowFinalStrength(defender, step),
        attackerSlotIndex: attacker.slotIndex,
        defenderSlotIndex: defender.slotIndex,
      });
    }
    const tiedStragglers: ArenaDuelStraggler[] = [
      ...rows.player.slice(tiedPairCount).map((card) => ({
        cardId: card.cardId,
        side: card.side,
        finalStrength: card.removed ? 0 : arenaRowFinalStrength(card, step),
        removed: card.removed,
        slotIndex: card.slotIndex,
      })),
      ...rows.adversary.slice(tiedPairCount).map((card) => ({
        cardId: card.cardId,
        side: card.side,
        finalStrength: card.removed ? 0 : arenaRowFinalStrength(card, step),
        removed: card.removed,
        slotIndex: card.slotIndex,
      })),
    ];
    return { tie: true, pairs: tiedPairs, stragglers: tiedStragglers };
  }
  const winnerSide: BoardSide = step.outcome;
  const loserSide: BoardSide = winnerSide === 'player' ? 'adversary' : 'player';
  const winnerRow = rows[winnerSide];
  const loserRow = rows[loserSide];

  // The record's absorption lists are the authority for a decided step: they
  // name every card the exchange damages, in the order the damage reached it.
  // A step that reports no exchange (a tie) or a fixture built before the
  // exchange existed falls back to the row pairing below.
  const winnerPoints = absorptionPoints(step.exchange?.[winnerSide]?.absorbed);
  const loserPoints = absorptionPoints(step.exchange?.[loserSide]?.absorbed);
  // A point the arena cannot stage cannot be shown. Since the
  // all-participant rows (RISE-0MXUB0ULW007RC7A) every participant is staged,
  // so this only guards a record whose damage names a card the rows have no
  // seat for; filtering it out — rather than pairing the rows by raw index —
  // keeps every **staged** point landing on its own recorded card, so no
  // recorded removal is lost to an unstageable neighbour.
  const isStaged = (row: readonly ArenaRowCard[], cardId: string): boolean =>
    row.some((card) => card.cardId === cardId);
  const stagedWinnerPoints = winnerPoints.filter((point) =>
    isStaged(winnerRow, point.cardId),
  );
  const stagedLoserPoints = loserPoints.filter((point) =>
    isStaged(loserRow, point.cardId),
  );
  if (stagedWinnerPoints.length > 0 && stagedLoserPoints.length > 0) {
    const recordPairs: ArenaDuelPair[] = [];
    for (let index = 0; index < stagedLoserPoints.length; index += 1) {
      // Every staged loser point is played, because the loser side is the one
      // the record removes: a skipped beat there could leave a removed card
      // standing. When the winner side has fewer staged points, its last
      // staged card keeps the beat at its recorded final value (a repaint that
      // is already idempotent) rather than inventing a different attacker.
      const attacker = stagedWinnerPoints[Math.min(index, stagedWinnerPoints.length - 1)]!;
      const defender = stagedLoserPoints[index]!;
      recordPairs.push({
        attackerCardId: attacker.cardId,
        defenderCardId: defender.cardId,
        attackerSide: winnerSide,
        defenderSide: loserSide,
        attackerFinalStrength: attacker.strengthAfter,
        defenderFinalStrength: defender.strengthAfter,
        attackerStrengthBefore: attacker.strengthBefore,
        defenderStrengthBefore: defender.strengthBefore,
        attackerSlotIndex: attacker.slotIndex,
        defenderSlotIndex: defender.slotIndex,
      });
    }
    return {
      tie: false,
      pairs: recordPairs,
      stragglers: arenaRowStragglers(rows, recordPairs, step),
    };
  }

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
      // A removed winner is destroyed as surely as the loser: the record wiped
      // its own contested stack out (a mutual wipe), so its final strength is
      // zero and it crumbles out beside the loser — never its composed
      // pre-resolution strength (RISE-0MX4X34EN009SCCL). A surviving winner
      // keeps its recorded reduced strength.
      attackerFinalStrength: attacker.removed
        ? 0
        : arenaRowFinalStrength(attacker, step),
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
 * Every composed row card the planned pairs do not stage (parent AC3).
 *
 * A record-derived decided step pairs every card the exchange damages, so the
 * only unpaired cards are undamaged survivors — they settle at the strength the
 * record leaves them, never inside an invented duel. A removed unpaired card
 * still carries its recorded removal so the caller can play its exit beat.
 */
function arenaRowStragglers(
  rows: ArenaRows,
  pairs: readonly ArenaDuelPair[],
  step: ImmediateFaceOffStep,
): ArenaDuelStraggler[] {
  const paired = new Set<string>();
  for (const pair of pairs) {
    paired.add(`${pair.attackerSide}:${pair.attackerCardId}`);
    paired.add(`${pair.defenderSide}:${pair.defenderCardId}`);
  }
  return (['player', 'adversary'] as const).flatMap((side) =>
    rows[side]
      .filter((card) => !paired.has(`${card.side}:${card.cardId}`))
      .map((card) => ({
        cardId: card.cardId,
        side: card.side,
        finalStrength: arenaRowFinalStrength(card, step),
        removed: card.removed,
        slotIndex: card.slotIndex,
      })),
  );
}

/**
 * Whether an arena duel sequence fits its derived step budget
 * (RISE-0MXUB0V7M0068KB9 AC2).
 *
 * The sequence is **two** independently budgeted parts, and neither may drift
 * silently:
 *
 * - **The recorded duel.** Each pair plays its own contested exchange and
 *   pays the full two-phase defeat exit for every card it removes (a tie
 *   pays its single clash and two exits). Pairs play one after another, so
 *   the pinned contested-step cadence ({@link RISING_FACEOFF_STEP_BUDGET}) is
 *   charged **per pair** — the same budget {@link duelStepFitsBudget} asserts
 *   when the pair's beat plays, never summed across the sequence, which
 *   would reject the shipped multi-removal shapes.
 * - **The support attack beats.** Every straggler (a participant the
 *   absorption record never paired) plays one beat of
 *   {@link RISING_SUPPORT_ATTACK_BEAT_MS}, asserted against its own
 *   participant-derived budget ({@link supportAttackBeatsFitBudget}), so an
 *   all-participant face-off carries its beats inside an explicit, documented
 *   budget and an over-budget beat count fails loudly instead of stretching
 *   the cadence.
 *
 * Presentation only: this function reads constants and performs no animation.
 */
export function arenaSequenceFitsBudget(sequence: ArenaDuelSequence): boolean {
  // The support beats are asserted against their own participant-derived
  // budget first, so an over-budget beat count names the support constants.
  supportAttackBeatsFitBudget(sequence.stragglers.length);

  // Each recorded pair must fit the existing contested-step cadence on its
  // own: one exchange at the pair's opening cadence (a tie's single clash)
  // plus the full defeat exit for each card the pair removes.
  for (const pair of sequence.pairs) {
    const removed =
      (pair.attackerFinalStrength <= 0 ? 1 : 0) + (pair.defenderFinalStrength <= 0 ? 1 : 0);
    const exchangeMs = sequence.tie
      ? RISING_TIE_CLASH_DURATION
      : RISING_EXCHANGE_DURATION_FIRST;
    const pairMs = exchangeMs + removed * RISING_DEFEAT_EXIT_MS;
    if (pairMs > RISING_FACEOFF_STEP_BUDGET) {
      throw new Error(
        `Arena duel sequence exceeds budget: pair ${pair.attackerCardId}/` +
        `${pair.defenderCardId} costs ${pairMs}ms > ${RISING_FACEOFF_STEP_BUDGET}ms ` +
        `(removed=${removed}, exchange=${exchangeMs}ms, exit=${RISING_DEFEAT_EXIT_MS}ms)`,
      );
    }
  }
  return true;
}

/**
 * The arena duel sequence over the live arena (parent AC3,
 * RISE-0MWGQM0BY0029RK1 AC1–AC5).
 *
 * Each pair plays with the existing {@link TheRisingAnimator.duelExchange}
 * beat — the winner lunges and draws its slash, the loser counter-strikes and
 * crumbles — one pair at a time, so the arena follows the recorded exchange
 * until the resolution is complete (AC1/AC2/AC5). Every repaint value is the
 * pair's recorded truth (AC3): a decided step's pairs come from the exchange's
 * absorption record, so each exchange strikes the card the record damages at
 * that point and counts it down from its recorded `strengthBefore` to its
 * `strengthAfter`. A **tied** step is a mutual destruction and plays the same
 * exchange: one clash per pair, both sides striking and both cards crumbling
 * out together (AC4, RISE-0MX4UV16W0088AC6 — a draw must show its attack
 * animations, never a silent fade).
 *
 * The caller supplies {@link ArenaDuelPairsOptions.resolvePair} to map a planned
 * pair onto its live combatants (its own sprite lookup); a pair with no live
 * sprites is skipped rather than invented, so a card the board no longer holds
 * cannot produce motion.
 *
 * **All-participant choreography** (RISE-0MXUB0V7M0068KB9): after the last
 * pair resolves, every straggler — every staged participant the absorption
 * record never paired — plays one support attack beat
 * ({@link TheRisingAnimator.playSupportAttackBeat}), ordered after the
 * absorbed exchanges and before the removed stragglers' exit beats. The
 * record-driven pairs are untouched, and the whole sequence is asserted
 * against its derived budget by {@link arenaSequenceFitsBudget} before a
 * single tween runs.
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
   * beat — the two-phase crumple-and-throw exit
   * ({@link TheRisingAnimator.crumbleAndThrowCard}) — where it stands, thrown
   * away from its own side's row, while a straggler the record keeps is never
   * faded (parent AC1/AC2).
   */
  readonly resolveStraggler?: (
    straggler: ArenaDuelStraggler,
  ) => RisingCardTarget | undefined;
  /**
   * Resolve the point a support attack beat strikes, or `undefined` when no
   * opposing card stands (RISE-0MXUB0V7M0068KB9 AC1).
   *
   * The controller resolves a standing card on the opposite row — its card
   * centre — so the beat strikes where the record left the foe. When no point
   * resolves (a degenerate total wipe), the beat still plays: the attacker
   * lunges towards the opposite row's anchor and returns, so every staged
   * participant performs a visible attack beat.
   */
  readonly resolveSupportTarget?: (
    straggler: ArenaDuelStraggler,
  ) => { readonly x: number; readonly y: number } | undefined;
  /**
   * Repaint hook, forwarded to every pair's {@link DuelExchangeOptions}.
   */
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
 * seat it stands on and the timeline resting position it returns to (the slot
 * centre, or the member's fanned offset within a stack) — plus the board depth
 * it regains, so the animator re-derives neither the card nor the geometry.
 * Cards the resolution removed never get one: they do not return (AC3).
 *
 * The resting **rotation** is not supplied: the animator captured it when this
 * card was lifted and restores it here (tweened in full motion, snapped under
 * reduced motion), so the timeline fan's tilt survives the stage
 * (RISE-0MX0I0IIQ001I4Z7 AC3).
 */
export interface ArenaReturnMove {
  /** The surviving card's display object. */
  readonly target: RisingCardTarget;
  /** The arena seat the card stands on when the clear starts. */
  readonly from: { readonly x: number; readonly y: number };
  /**
   * The timeline resting position the card returns to: the slot centre, or the
   * stack member's fanned resting offset the caller captured before the lift
   * (RISE-0MXC9YP6L0019ZAL).
   */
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
 * while every surviving card returns from its row seat to its slot and depth
 * **and regains the rotation it held before the lift**, so the two run **in
 * parallel** and the beat settles on the longer of the two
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
  /** One flight home per surviving card, from its row seat to its resting position. */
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
  /**
   * Optional rotation (radians) the card rests at before the slide. Omitted
   * when the slide leaves the rotation alone (the slot-0 shift does).
   */
  readonly fromRotation?: number;
  /**
   * Optional rotation (radians) the card settles at. The support staging
   * preview fans its cards with the shared stack-fan tilt; the return beat
   * swaps `from`/`to` so the resting tilt comes back exactly.
   */
  readonly toRotation?: number;
  /** Optional resting paint depth before the slide. */
  readonly fromDepth?: number;
  /**
   * Optional paint depth the card sits at while it moves (applied at the start
   * of the slide and snapped under reduced motion). The support staging preview
   * raises its cards above the board in fan order so the fan is visible.
   */
  readonly toDepth?: number;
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
 * the same exchanges and landing on its final value on the last exchange (a
 * wiped-out winner lands on zero with the defender, never early). The number
 * of exchanges is the defender's point swing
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
    // A non-final exchange never lands the attacker on its final value: the
    // defender falls one point per exchange, and a pair that destroys both
    // cards (a mutual wipe) must land both on zero on the last exchange
    // together rather than stranding the defender when the attacker arrives at
    // zero early (RISE-0MX4X34EN009SCCL).
    const attackerStrength = isLast
      ? attackerTo
      : attackerFrom > attackerTo
        ? Math.max(
            attackerTo + 1,
            Math.round(attackerFrom + (attackerTo - attackerFrom) * progress),
          )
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
 * the defender out, and the completion callback fires.
 *
 * A **draw** uses the same beat with {@link DuelExchangeOptions.mutualDestruction}
 * set: one clash in which both sides strike and both cards crumble, because a
 * tie destroys both stacks (RISE-0MX4UV16W0088AC6 — the attack animations
 * always play, and a one-clash draw can never outgrow the step budget however
 * strong the tied cards are).
 */
export interface DuelExchangeOptions {
  /** The attacker-side card (lunges and slashes; also counters in a draw). */
  readonly attacker: DuelCombatant;
  /** The defender (counter-strikes, then crumbles at zero). */
  readonly defender: DuelCombatant;
  /** The attacker's truthful final displayed strength (exchange-reduced). */
  readonly attackerFinalStrength: number;
  /** The defender's truthful final displayed strength (0 on a decided step). */
  readonly defenderFinalStrength: number;
  /**
   * Present the duel as a **mutual destruction** — a draw's single clash.
   *
   * When true the beat plans exactly one exchange that lands both cards on
   * their final strengths and crumbles **both** of them, instead of a
   * strength-long series that ends by crumbling only the defender. The one-clash
   * plan is what keeps a draw inside {@link RISING_FACEOFF_STEP_BUDGET}: a
   * strength-driven series would break the budget (and throw) from strength 5.
   */
  readonly mutualDestruction?: boolean;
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
   * @param duration total flip duration in ms (defaults to the shared
   *        {@link RISING_FLIP_DURATION}; the draw passes its slowed draw flip
   *        duration).
   */
  flipCard(
    target: RisingCardTarget,
    onMidpoint?: () => void,
    onComplete?: () => void,
    duration: number = RISING_FLIP_DURATION,
  ): Phaser.Tweens.Tween | undefined {
    if (this.reducedMotion) {
      onMidpoint?.();
      onComplete?.();
      return undefined;
    }
    const restingScaleX = (target as unknown as { scaleX?: number }).scaleX ?? 1;
    const half = duration / 2;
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
    // The player's draw (`reveal`) is the one slowed draw animation (0.5x
    // speed, producer review 2026-12-19); a non-reveal deal keeps the shared
    // deal lead-in.
    const dealDuration = reveal ? RISING_DRAW_DEAL_DURATION : RISING_ANIM_DURATION;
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
      duration: dealDuration,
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
      this.scheduleCompletion(options.onComplete, dealDuration);
      return tween;
    }

    if (reveal) {
      // Flight then flip: the flip (and its reveal beat) starts only after
      // the draw's deal duration has elapsed, and the flip runs at the same
      // slowed draw pace.
      this.scheduleCompletion(() => {
        this.playSfx(THERISING_SFX_KEYS.SPIRIT_REVEAL);
        this.flipCard(
          options.target,
          options.onReveal,
          options.onComplete,
          RISING_DRAW_FLIP_DURATION,
        );
      }, dealDuration);
      return tween;
    }

    this.scheduleCompletion(options.onComplete, dealDuration);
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
   * own landing flight starts from its drop-time fan position (the pointer's
   * release position, fan-offset per member, RISE-0MY6442S0002MTIK) — and on a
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
   * Fly a played moment from its captured hand position onto its target
   * figure — the **one** named moment-flight entry point for both sides
   * (RISE-0MY6NIPGX0072ZSP).
   *
   * The flight **is** {@link placeOnBoard} underneath: the same `placeCard`
   * slide, the same {@link RISING_ANIM_DURATION} pace and the same
   * `SPIRIT_PLACE` beat, so a moment play lands with one rhythm and one sound
   * on both sides and the placement SFX plays exactly once — no inline tween,
   * no new pacing constant, no new audio key. The caller moves the board
   * sprite to the captured hand source **before** calling (the repaint that
   * paints the board sprite has already removed the moment from the hand), so
   * the flight starts where the card was seen.
   *
   * Reduced motion needs no branch of its own: {@link placeOnBoard} snaps the
   * card and plays the placement beat itself. Fire-and-forget — the rules
   * state settles independently of the tween, and a missing or destroyed
   * sprite degrades to the settled repaint instead of hanging (the existing
   * placement pattern).
   */
  placeMomentOnBoard(options: PlaceMomentOnBoardOptions): Phaser.Tweens.Tween {
    return this.placeOnBoard({
      target: options.target,
      destination: options.destination,
      onComplete: options.onComplete,
    });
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
   * under the retained measurement-only `instantFaceOff` path. The helper is
   * handed `soundManager` + `sfx` for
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
   * Present the no-battle moment sweep: a moment leaving its slot face-up for
   * its owner's discard pile (RISE-0MX0J5U5Y001ZI8G AC2).
   *
   * Reuses the shared discard flight idiom (`discardToPile`) so pacing, audio
   * and reduced-motion handling match every other card-to-pile move; the
   * moment's face is public, so no landing reveal flip is forced.
   */
  sweepMomentFromSlot(options: SweepMomentOptions): DiscardFlight {
    return this.discardToPile({
      target: options.target,
      source: options.source,
      destination: options.destination,
      depth: options.depth,
      destroyAfter: options.destroyAfter ?? true,
      onComplete: options.onComplete,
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
   * that takes it to zero plays the card's two-phase defeat exit — crumple,
   * then a throw clear of the viewport in its own side's direction
   * ({@link TheRisingAnimator.crumbleAndThrowCard}) — and only then does the
   * beat settle (AC3/AC4).
   *
   * A **draw** passes {@link DuelExchangeOptions.mutualDestruction}: the beat is
   * then one clash — both sides lunge, strike and sound, both badges land on
   * zero and **both** cards crumple and are thrown — because a tie destroys
   * both stacks (RISE-0MX4UV16W0088AC6). One clash also keeps a strong draw
   * inside the step budget that a strength-long series would exceed.
   *
   * Whenever a single exchange leaves **both** combatants at zero, both leave
   * together: a mutual wipe removes both cards, never just the defender.
   *
   * Under reduced motion there is no travel, slash, crumple or throw: the beat
   * snaps and the completion callback fires immediately (AC7) — the face-off
   * panel and settled repaint carry the same information.
   */
  duelExchange(options: DuelExchangeOptions): void {
    const { attacker, defender } = options;
    const plan = options.mutualDestruction
      ? ([
          {
            index: 0,
            duration: RISING_TIE_CLASH_DURATION,
            attackerStrength: Math.round(options.attackerFinalStrength),
            defenderStrength: Math.round(options.defenderFinalStrength),
          },
        ] satisfies readonly DuelExchangeStep[])
      : duelExchangePlan(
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
              if (defenderDone && attackerDone) {
                // A mutual destruction (a draw): both cards leave together, so
                // the beat settles once the last of the two throws lands.
                let remaining = 2;
                const bothSettled = (): void => {
                  remaining -= 1;
                  if (remaining === 0) options.onComplete?.();
                };
                this.crumbleAndThrowCard(
                  { target: defender.sprite, side: defender.side },
                  bothSettled,
                );
                this.crumbleAndThrowCard(
                  { target: attacker.sprite, side: attacker.side },
                  bothSettled,
                );
                return;
              }
              if (defenderDone) {
                this.crumbleAndThrowCard(
                  { target: defender.sprite, side: defender.side },
                  () => options.onComplete?.(),
                );
                return;
              }
              if (attackerDone) {
                this.crumbleAndThrowCard(
                  { target: attacker.sprite, side: attacker.side },
                  () => options.onComplete?.(),
                );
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
   * Play the two-phase defeat exit for every card a batch removal takes, in
   * parallel, where each card stands (RISE-0MWOW79BQ009FSCQ, parent AC1/AC2;
   * two-phase beat RISE-0MX0NRL240020YQF, parent AC1/AC5).
   *
   * Every card plays the same {@link TheRisingAnimator.crumbleAndThrowCard} beat
   * a duelled defender plays — crumple, then a throw clear of the viewport — so
   * a card removed by the face-off's exit beat leaves with exactly the exit a
   * duelled defender has. Each entry carries its own side, so the cards of two
   * rows are thrown in opposite directions. The beat settles once after the
   * **last** card's throw lands (never per card), which lets the caller run its
   * own tail on the same cadence as the existing disposal flights.
   *
   * Under reduced motion nothing travels: each card is hidden outright on the
   * commit tick (the settled repaint already paints the removal), with no tween
   * (parent AC4). An empty set settles immediately rather than stalling the
   * caller, so a missing sprite can never hang the cascade.
   *
   * Presentation only: the rules layer already removed every card; this method
   * re-derives nothing and writes no state.
   */
  crumbleCards(cards: readonly CardExitTarget[], onComplete?: () => void): void {
    if (cards.length === 0) {
      onComplete?.();
      return;
    }
    if (this.reducedMotion) {
      for (const card of cards) {
        this.hideExitTarget(card.target);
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
      this.crumbleAndThrowCard(card, settled);
    }
  }

  /**
   * The one exit entry point for a card the board has lost: crumple, then throw
   * it clear of the viewport (RISE-0MX0NRL240020YQF, parent AC1/AC2/AC3/AC4/AC6).
   *
   * Phase 1 — **crumple** (RISE-0MWBX02H2005S77V, parent AC5): scale and alpha
   * fall to zero over {@link RISING_CRUMBLE_DURATION} on a `Sine.in` ease, the
   * card pinned at zero scale when the tween lands so a re-render cannot flicker
   * it back.
   *
   * Phase 2 — **throw**: the (now crumpled) card travels
   * {@link RISING_THROW_DISTANCE} away from the board over
   * {@link RISING_THROW_DURATION}. The direction comes from the exit target's
   * own side — player → down, adversary → up
   * ({@link throwOffsetForSide}) — so a card always leaves its own row, never
   * through the board. The distance is derived from the viewport and card
   * heights, so the card ends fully off screen at any supported layout.
   *
   * The defeat SFX ({@link THERISING_SFX_KEYS.CRUMBLE_DEFEAT}) plays **once per
   * defeated card at the start of the crumple phase** — not on the throw —
   * through {@link playSfx} (`SoundManager`/`safePlaySound`), so the shared
   * mute/failure handling is honoured (AC3). Under reduced motion it does
   * **not** play at all, even though the other beats keep their audio: the exit
   * is instantaneous there, so a crumple sound would announce a motion that
   * never happens (parent AC4). That deliberate exception is recorded with the
   * animator docs and the README reduced-motion section.
   *
   * The completion callback fires **exactly once**, after the throw lands. Under
   * reduced motion the card is hidden on the commit tick — no crumple tween, no
   * throw tween, no added delay — and the callback still fires (parent AC6): the
   * settled repaint already carries the same information.
   *
   * Presentation only: the rules layer already removed the card; this method
   * writes no state.
   */
  crumbleAndThrowCard(exit: CardExitTarget, onComplete?: () => void): void {
    if (this.reducedMotion) {
      this.hideExitTarget(exit.target);
      onComplete?.();
      return;
    }
    // The crumple's start is the card's defeat moment: sound it once per card,
    // before any tween runs (reduced motion returned above and stays silent).
    this.playSfx(THERISING_SFX_KEYS.CRUMBLE_DEFEAT);
    const target = exit.target as unknown as {
      scale?: number;
      alpha?: number;
      setScale?: (value: number) => void;
    };
    this.scene.tweens.add({
      targets: exit.target as unknown as object,
      scale: 0,
      alpha: 0,
      duration: RISING_CRUMBLE_DURATION,
      ease: 'Sine.in',
      onComplete: () => {
        target.setScale?.(0);
        this.scene.tweens.add({
          targets: exit.target as unknown as object,
          y: exit.target.y + throwOffsetForSide(exit.side),
          duration: RISING_THROW_DURATION,
          ease: 'Sine.in',
          onComplete: () => onComplete?.(),
        });
      },
    });
  }

  /**
   * Hide a card outright on the commit tick (the reduced-motion exit).
   *
   * The settled repaint has already painted the removal, so nothing may travel:
   * alpha drops to zero and the display object is made invisible, with no tween
   * and no delay.
   */
  private hideExitTarget(card: RisingCardTarget): void {
    const target = card as unknown as {
      alpha?: number;
      setVisible?: (value: boolean) => void;
    };
    target.alpha = 0;
    target.setVisible?.(false);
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
   * Stage the contributing supporting cards at the contested slot for the
   * face-off confirmation preview (RISE-0MXUB0TD90093OOV).
   *
   * Presentation only: the caller supplies each card's captured home and
   * contested-slot target; this is the existing slot-to-slot slide beat, which
   * snaps under reduced motion so the staged information never depends on
   * motion.
   *
   * @param onComplete fired once every staged card has landed (synchronously
   *        under reduced motion or for an empty move list), so the caller can
   *        open the confirmation only after the preview is fully in place
   *        (RISE-0MY6R2TXW000ALCD AC4).
   */
  stageSupportPreview(
    moves: readonly TimelineShiftCardMove[],
    onComplete?: () => void,
  ): void {
    this.slideTimelineCards(moves, onComplete);
  }

  /**
   * Return every staged supporting card to its captured home slot after the
   * player chooses `No` (or the confirmation is cancelled).
   *
   * Stops any in-flight preview tween on the same target first, so a quick
   * cancel cannot leave two tweens fighting over one sprite. The completion
   * callback runs once every card is home (synchronously under reduced
   * motion).
   */
  returnSupportPreview(
    moves: readonly TimelineShiftCardMove[],
    onComplete?: () => void,
  ): void {
    this.cancelSupportPreview(moves);
    this.slideTimelineCards(moves, onComplete);
  }

  /**
   * Stop any in-flight staged-preview tweens for these targets (the player
   * confirmed `Yes`, so the upcoming repaint destroys the staged sprites; a
   * tween left running would update a destroyed target).
   */
  cancelSupportPreview(moves: readonly TimelineShiftCardMove[]): void {
    const tweens = (this.scene as unknown as {
      tweens?: { killTweensOf?: (target: object) => void };
    }).tweens;
    if (!tweens?.killTweensOf) return;
    for (const move of moves) {
      tweens.killTweensOf(move.target as unknown as object);
    }
  }

  /**
   * Slide the surviving cards, for the mechanic that owns the shift.
   *
   * Split out of {@link TheRisingAnimator.shiftTimelineCards} so the owning
   * mechanic is named positively at the fork: the caller decides whether the
   * shift plays, this method plays it. A move that carries `toRotation` /
   * `fromRotation` tweens the rotation alongside the position and a `toDepth`
   * raises the card into its seat's paint band at the start (the support
   * staging preview fans its cards above the board); both snap under reduced
   * motion so the settled pose loses no information.
   */
  private slideTimelineCards(
    moves: readonly TimelineShiftCardMove[],
    onComplete?: () => void,
  ): void {
    if (moves.length === 0) {
      onComplete?.();
      return;
    }
    if (this.reducedMotion) {
      for (const move of moves) {
        move.target.x = move.to.x;
        move.target.y = move.to.y;
        if (move.toRotation !== undefined) move.target.rotation = move.toRotation;
        if (move.toDepth !== undefined) {
          (move.target as unknown as { setDepth?: (depth: number) => void })
            .setDepth?.(move.toDepth);
        }
      }
      onComplete?.();
      return;
    }
    let remaining = moves.length;
    for (const move of moves) {
      move.target.x = move.from.x;
      move.target.y = move.from.y;
      if (move.fromRotation !== undefined) move.target.rotation = move.fromRotation;
      if (move.toDepth !== undefined) {
        (move.target as unknown as { setDepth?: (depth: number) => void })
          .setDepth?.(move.toDepth);
      }
      this.scene.tweens.add({
        targets: move.target as unknown as object,
        x: move.to.x,
        y: move.to.y,
        ...(move.toRotation === undefined ? {} : { rotation: move.toRotation }),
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
   * Resting rotations captured when a card was lifted into an arena row, keyed
   * by the card's display object (RISE-0MX0I0IIQ001I4Z7 AC3).
   *
   * The lift seats a card upright (rotation 0) for the face-off, but the pose
   * it must regain on the clear is the one it held before the lift — the stack
   * fan's tilt (`TheRisingRenderer.rebuildBoard` paints it from
   * `stackFanSpreads`). The animator captures it per target because it cannot
   * re-derive the fan geometry, and removes the entry once the card flies home
   * so a later stage captures the pose the card holds then rather than a stale
   * tilt (a repaint between lift and clear would invalidate what is stored; no
   * repaint happens inside the arena window, and the clear always consumes the
   * entry). Transient presentation state — never read by a rule.
   */
  private readonly arenaRestRotations = new WeakMap<object, number>();

  /**
   * Present the arena stage reveal (parent AC1, RISE-0MWGQKRP9001R7PW
   * AC1–AC5).
   *
   * The reveal runs the backdrop fade-in and every card lift **in parallel**:
   * the renderer's `revealBackdrop` hook starts the fade, each contesting card
   * lifts from its board slot to its row target over
   * {@link RISING_ARENA_CARD_LIFT_DURATION}, **straightening the card upright**
   * (`rotation` tweened to 0) so a stack member never faces off at a lean
   * (RISE-0MX0I0IIQ001I4Z7 AC1), and the beat settles once the last of the two
   * motions lands ({@link RISING_ARENA_STAGE_REVEAL_MS}). The lifted cards are
   * raised to {@link RISING_ARENA_ROW_DEPTH} for the lift so they ride above
   * the backdrop — which itself sits above the rest of the tableau at
   * {@link RISING_ARENA_BACKDROP_DEPTH}, obscuring it for the duration of the
   * stage (AC3).
   *
   * Under reduced motion there is no travel: every card snaps to its row
   * target upright (rotation 0), the backdrop hook still fires (its
   * reduced-motion branch shows the stage statically), and the beat settles on
   * the same tick (parent AC5).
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
   * depth, seated **upright** (the reduced-motion reveal, and the card's resting
   * stage pose). Its pre-lift rotation is captured first so the clear can
   * restore the board fan's tilt (RISE-0MX0I0IIQ001I4Z7 AC1/AC3).
   */
  private raiseToArenaRow(
    target: RisingCardTarget,
    to: { x: number; y: number },
  ): void {
    const card = target as unknown as {
      x: number;
      y: number;
      rotation: number;
      setDepth?: (depth: number) => void;
    };
    this.arenaRestRotations.set(target, card.rotation);
    card.x = to.x;
    card.y = to.y;
    card.rotation = 0;
    card.setDepth?.(RISING_ARENA_ROW_DEPTH);
  }

  /**
   * Lift one contesting card from its board slot into its arena row over the
   * named lift duration, raising it to the row depth for the travel.
   *
   * The same tween straightens the card: a stack member arrives with its fan's
   * tilt, and the face-off rows read as two clean ranks only if the lift zeroes
   * the rotation as it rises (RISE-0MX0I0IIQ001I4Z7 AC1). The pre-lift tilt is
   * captured first so the clear can restore the resting pose (AC3).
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
      rotation: number;
      setDepth?: (depth: number) => void;
    };
    card.x = from.x;
    card.y = from.y;
    this.arenaRestRotations.set(target, card.rotation);
    card.setDepth?.(RISING_ARENA_ROW_DEPTH);
    this.scene.tweens.add({
      targets: card as object,
      x: to.x,
      y: to.y,
      rotation: 0,
      duration: RISING_ARENA_CARD_LIFT_DURATION,
      ease: 'Sine.inOut',
      onComplete,
    });
  }

  /**
   * Present the arena duel (parent AC3, RISE-0MWGQM0BY0029RK1).
   *
   * Pairs play one at a time using the existing
   * {@link TheRisingAnimator.duelExchange} beat, each repainting both cards to the
   * strength the resolution record gives them for that exchange and crumbling
   * the cards it removes, then handing over to the next pair — so the fight
   * follows the recorded exchange until it is complete (AC1/AC2/AC3/AC5). A
   * decided step's pairs are derived from the exchange's absorption record, so
   * every exchange is fought against the card the record really damages; a pair
   * carrying its recorded `strengthBefore` counts down from that value rather
   * than from a strength re-derived by the presentation. Once the last pair has
   * resolved, every straggler the record **removes** is consumed with the same
   * crumble beat where it stands (parent AC1/AC2), while a straggler the record
   * keeps is never faded or dropped (AC4). A straggler whose sprite cannot be
   * resolved is skipped without stalling the sequence (AC5). A **tied** step is
   * a mutual destruction and takes the same path: its pairs fight one mutual
   * clash each, both sides striking, and both tied cards crumble out together
   * (AC4, RISE-0MX4UV16W0088AC6 — the attack animations always play, a draw
   * included).
   *
   * The straggler exit beat is documented here and on the arena tail
   * (`TheRisingTurnController.presentArenaStep`'s stage clear) under
   * RISE-0MWOW7KL1003UFAW AC2/AC3, so every removed card — a duelled defender, a
   * straggler or a swept supporter — has a named exit and no comment claims one
   * simply vanishes.
   *
   * Presentation only: nothing here reads or writes rules state, so the sequence
   * is undo/redo-safe like every other presentation beat.
   */
  duelPairs(options: ArenaDuelPairsOptions): void {
    const { sequence } = options;
    // Bound the whole sequence before a single tween runs — the recorded
    // exchanges and the support attack beats together (RISE-0MXUB0V7M0068KB9
    // AC2). A sequence that exceeds its derived budget fails loudly here,
    // on every path, rather than stretching the face-off silently.
    arenaSequenceFitsBudget(sequence);
    if (this.reducedMotion) {
      // Static arena (parent AC5, producer Q3: B): no strokes, no lunge, no
      // counter-strike, no flights. The outcome is painted straight onto the
      // stage, on the commit tick — so nothing the fight would have shown is
      // lost, and the audio beats belong to the caller's presentation. The
      // support attack beats snap with it (RISE-0MXUB0V7M0068KB9 AC4): they
      // repaint nothing and remove nothing, so the settled paint already
      // carries the same information. Removed
      // stragglers are hidden the same way, with no crumble/fade tween
      // (parent AC3): nothing new travels under reduced motion.
      if (sequence.tie) {
        // A draw's player-side card is painted on zero and only its opponent is
        // removed outright (the tied player card leaves with the settled
        // repaint, not an arena removal), exactly as the static tie beat has
        // always presented it.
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
      // A decided step is a countdown of recorded points, but the static path
      // settles in one tick: paint each card **once** at the last value the
      // record gives it (its final strength) and remove the cards the record
      // removes, rather than replaying intermediate frames. The map keeps the
      // pair order for the first paint, so the stage reads in record order.
      const settlement = new Map<
        string,
        {
          readonly cardId: string;
          readonly side: BoardSide;
          readonly slotIndex: number;
          readonly strength: number;
          readonly removed: boolean;
        }
      >();
      const settle = (
        cardId: string,
        side: BoardSide,
        slotIndex: number,
        strength: number,
      ): void => {
        settlement.set(`${side}:${cardId}`, {
          cardId,
          side,
          slotIndex,
          strength,
          removed: strength <= 0,
        });
      };
      for (const pair of sequence.pairs) {
        settle(
          pair.attackerCardId,
          pair.attackerSide,
          pair.attackerSlotIndex,
          pair.attackerFinalStrength,
        );
        settle(
          pair.defenderCardId,
          pair.defenderSide,
          pair.defenderSlotIndex,
          pair.defenderFinalStrength,
        );
      }
      // An unpaired survivor settles at its recorded final strength too: it
      // performs its support attack beat statically on the same tick, so its
      // badge must show the record's value rather than an earlier composition.
      for (const straggler of sequence.stragglers) {
        if (straggler.removed) continue;
        settle(
          straggler.cardId,
          straggler.side,
          straggler.slotIndex ?? 0,
          straggler.finalStrength,
        );
      }
      for (const entry of settlement.values()) {
        if (entry.removed) {
          options.onRemove?.(entry.cardId, entry.side, entry.slotIndex);
          continue;
        }
        options.onStrengthChange?.(entry.cardId, entry.side, entry.slotIndex, entry.strength);
      }
      for (const straggler of sequence.stragglers) {
        if (!straggler.removed) continue;
        options.onRemove?.(straggler.cardId, straggler.side, straggler.slotIndex ?? 0);
      }
      options.onComplete?.();
      return;
    }
    // The stragglers settle after the last pair: only a removed straggler is
    // consumed, and each plays the same two-phase crumple-and-throw exit a
    // paired defender already plays where it stands, thrown away from its own
    // row. A straggler with no resolvable sprite is skipped (no tween, no error)
    // and the sequence still settles once every staged throw has landed.
    const fadeStragglers = (): void => {
      const resolveStraggler = options.resolveStraggler;
      if (!resolveStraggler) {
        options.onComplete?.();
        return;
      }
      const exits: CardExitTarget[] = [];
      for (const straggler of sequence.stragglers) {
        if (!straggler.removed) continue;
        const target = resolveStraggler(straggler);
        if (target) exits.push({ target, side: straggler.side });
      }
      if (exits.length === 0) {
        options.onComplete?.();
        return;
      }
      this.crumbleCards(exits, options.onComplete);
    };
    // Every straggler — every staged participant the absorption record never
    // paired — plays one support attack beat, ordered after the absorbed
    // exchanges and before the removed stragglers' exit beats
    // (RISE-0MXUB0V7M0068KB9 AC1). A straggler whose sprite cannot be
    // resolved is skipped without stalling the sequence, exactly as an
    // unstageable pair is.
    const playSupport = (index: number): void => {
      if (index >= sequence.stragglers.length) {
        fadeStragglers();
        return;
      }
      const straggler = sequence.stragglers[index]!;
      const attacker = options.resolveStraggler?.(straggler);
      if (!attacker) {
        playSupport(index + 1);
        return;
      }
      // The beat strikes where the record left the foe; with no standing
      // target it still plays, lunging towards the opposite row's anchor so
      // every staged participant performs a visible attack beat.
      const target = options.resolveSupportTarget?.(straggler)
        ?? (straggler.side === 'player'
          ? { x: attacker.x, y: RISING_ARENA_ADVERSARY_ROW_Y * THE_RISING_VIEWPORT.height }
          : { x: attacker.x, y: RISING_ARENA_PLAYER_ROW_Y * THE_RISING_VIEWPORT.height });
      this.playSupportAttackBeat(attacker, target, () => playSupport(index + 1));
    };
    const pairs = sequence.pairs;
    const playPair = (index: number): void => {
      if (index >= pairs.length) {
        playSupport(0);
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
      // A record-derived pair carries the point's recorded `strengthBefore`, so
      // the exchange counts down from the value the record held at that point
      // instead of spreading a reduction across the card's composed strength.
      const attacker = pair.attackerStrengthBefore === undefined
        ? combatants.attacker
        : { ...combatants.attacker, displayedStrength: pair.attackerStrengthBefore };
      const defender = pair.defenderStrengthBefore === undefined
        ? combatants.defender
        : { ...combatants.defender, displayedStrength: pair.defenderStrengthBefore };
      this.duelExchange({
        attacker,
        defender,
        attackerFinalStrength: pair.attackerFinalStrength,
        defenderFinalStrength: pair.defenderFinalStrength,
        // A tie destroys **both** combatants, so its pair plays one mutual
        // clash and crumbles both (RISE-0MX4UV16W0088AC6).
        ...(sequence.tie ? { mutualDestruction: true } : {}),
        ...(options.onStrengthChange ? { onStrengthChange: options.onStrengthChange } : {}),
        onComplete: () => playPair(index + 1),
      });
    };
    playPair(0);
  }

  /**
   * Play one support attack beat (RISE-0MXUB0V7M0068KB9 AC1).
   *
   * A staged participant the absorption record never paired still shows an
   * attack: the card lunges towards its target, holds for the beat's readable
   * stage, draws its slash stroke across the target with the impact SFX, and
   * withdraws to rest while the stroke fades. The sub-stages are the named
   * support constants ({@link RISING_SUPPORT_ATTACK_LUNGE_DURATION},
   * {@link RISING_SUPPORT_ATTACK_HOLD_DURATION},
   * {@link RISING_SUPPORT_ATTACK_SLASH_DURATION},
   * {@link RISING_SUPPORT_ATTACK_RETURN_DURATION}) so the choreography and
   * the derived budget cannot drift.
   *
   * No strength is repainted and nothing is removed: the beat is a show of
   * force ordered after the recorded exchanges, and the resolution record
   * stays the only authority on damage, strengths and outcomes.
   *
   * Presentation only: no rules state is read or written.
   */
  private playSupportAttackBeat(
    attacker: RisingCardTarget,
    target: { readonly x: number; readonly y: number },
    onComplete?: () => void,
  ): void {
    const rest = { x: attacker.x, y: attacker.y };
    const lunge = {
      x: rest.x + (target.x - rest.x) * RISING_ATTACK_LUNGE_FRACTION,
      y: rest.y + (target.y - rest.y) * RISING_ATTACK_LUNGE_FRACTION,
    };
    this.scene.tweens.add({
      targets: attacker as unknown as object,
      x: lunge.x,
      y: lunge.y,
      duration: RISING_SUPPORT_ATTACK_LUNGE_DURATION,
      ease: 'Sine.in',
      onComplete: () => {
        // The lunge lands and the beat *holds*, so it reads as its own stage
        // before the hit.
        this.scene.time.delayedCall(RISING_SUPPORT_ATTACK_HOLD_DURATION, () => {
          this.playSfx(THERISING_SFX_KEYS.ATTACK_SLASH);
          const stroke = this.drawSlashStroke(target);
          this.scene.tweens.add({
            targets: stroke as unknown as object,
            alpha: 0,
            duration: RISING_SUPPORT_ATTACK_SLASH_DURATION,
            ease: 'Sine.out',
            onComplete: () => {
              stroke.destroy();
            },
          });
          // Withdraw while the stroke fades; the beat settles once the card
          // is back at rest.
          this.scene.tweens.add({
            targets: attacker as unknown as object,
            x: rest.x,
            y: rest.y,
            delay: RISING_SUPPORT_ATTACK_SLASH_DURATION,
            duration: RISING_SUPPORT_ATTACK_RETURN_DURATION,
            ease: 'Sine.out',
            onComplete: () => {
              onComplete?.();
            },
          });
        });
      },
    });
  }

  /**
   * Clear the arena stage (parent AC4, RISE-0MWGQM4OP00977W7 AC1–AC4).
   *
   * The clear runs the backdrop fade-out and every survivor's flight home **in
   * parallel**: the renderer's `hideBackdrop` hook starts the fade, each
   * surviving card returns from its row seat to its timeline slot over
   * {@link RISING_ARENA_CARD_RETURN_DURATION}, regaining its board depth on
   * landing **and the rotation it held before the lift** (a fanned stack
   * member must not stay upright), and the beat settles once the last of the
   * two motions lands ({@link RISING_ARENA_STAGE_CLEAR_MS}) — revealing the
   * tableau (AC1/AC2; RISE-0MX0I0IIQ001I4Z7 AC3).
   *
   * Only survivors are passed in a `returns` entry, so a card the record
   * removed never flies home (AC3). Under reduced motion there is no travel:
   * every card snaps to its slot, depth and resting rotation while the backdrop
   * hook still fires (its reduced-motion branch hides the stage instantly), so
   * the clear lands on the same tick.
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
   *
   * The pose includes the rotation the card held before the lift, restored from
   * the captured resting rotation, so the arena never leaves the timeline fan
   * flattened (RISE-0MX0I0IIQ001I4Z7 AC3).
   */
  private returnFromArenaRow(move: ArenaReturnMove): void {
    const card = move.target as unknown as {
      x: number;
      y: number;
      rotation: number;
      setDepth?: (depth: number) => void;
    };
    card.x = move.to.x;
    card.y = move.to.y;
    card.rotation = this.takeArenaRestRotation(move.target, card.rotation);
    card.setDepth?.(move.depth);
  }

  /**
   * Fly one surviving card from its arena seat back to its timeline slot over
   * the named return duration, restoring its board depth and its pre-lift
   * rotation on landing (RISE-0MX0I0IIQ001I4Z7 AC3).
   */
  private flyFromArenaRow(move: ArenaReturnMove, onComplete?: () => void): void {
    const card = move.target as unknown as {
      x: number;
      y: number;
      rotation: number;
      setDepth?: (depth: number) => void;
    };
    card.x = move.from.x;
    card.y = move.from.y;
    const rotation = this.takeArenaRestRotation(move.target, card.rotation);
    this.scene.tweens.add({
      targets: card as object,
      x: move.to.x,
      y: move.to.y,
      rotation,
      duration: RISING_ARENA_CARD_RETURN_DURATION,
      ease: 'Sine.inOut',
      onComplete: () => {
        card.setDepth?.(move.depth);
        onComplete?.();
      },
    });
  }

  /**
   * Consume the resting rotation captured for a card's lift, falling back to
   * the rotation it holds now when it was never lifted (defensive: a caller's
   * return without a matching lift must not invent a pose).
   *
   * Removing the entry on return is what lets a second stage re-capture the
   * pose the card holds then, rather than restoring a stale tilt from the
   * earlier face-off (RISE-0MX0I0IIQ001I4Z7 AC3).
   */
  private takeArenaRestRotation(target: RisingCardTarget, fallback: number): number {
    const rotation = this.arenaRestRotations.get(target);
    this.arenaRestRotations.delete(target);
    return rotation === undefined ? fallback : rotation;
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
    // Above the arena backdrop and row cards so a strike stays visible on the
    // stage — a draw's mutual clash is no longer hidden behind the opaque
    // backdrop (RISE-0MX0HVOMS0079JFA AC2).
    graphics.setDepth(RISING_FACE_OFF_RESULT_DEPTH);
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
