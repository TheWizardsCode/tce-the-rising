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
 * dealing a drawn card into hand, placing a card onto a shared-board slot,
 * per-slot face-off VP pops, the Rising clock advance, the death sweep of
 * swept/losing cards, and the final game-result sting. The retired Insight
 * pop is gone (the Memory/Insight economy is removed, AC4).
 *
 * @module src/scenes/TheRisingAnimator
 */

import Phaser from 'phaser';
import { dealCard, placeCard, popTextOrIcon, shakeIllegalMove } from '@ui';
import { safePlaySound, type SoundManager } from '@core-engine';
import { THERISING_SFX_KEYS } from './TheRisingConstants';

/** Duration (ms) of the deal/place animations. */
export const RISING_ANIM_DURATION = 380;

/** Duration (ms) of the death-sweep fade animation (confirmed loop AC4). */
export const RISING_SWEEP_DURATION = 420;

/** Duration (ms) of the winning-card fly-in to its VP counter (AC2). */
export const RISING_FLY_IN_DURATION = 460;

/** Pause (ms) between the face-off reveal and the VP fly-in (AC5). */
export const RISING_REVEAL_LANDING_GAP = 260;

// ── End-of-round pacing (F1, RISE-0MVCRFJ34004EHKC; re-paced RISE-0MVCFXSLO003GV6K)
//
// The gated end-of-round presentation plays beat-by-beat: the final placement
// that fills the shared board → death sweep → one face-off reveal per slot
// (each held long enough to read) → winning-card VP fly-in → clock/VP pops,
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

/** Pause (ms) between the winning-card fly-in landing and the clock/VP pops. */
export const RISING_END_ROUND_STEP_GAP_FLY_IN_TO_TOTALS = 800;

/** Hold (ms) after the clock/VP pops before the gated continuations release. */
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

/** Offset (ms) from the resolution trigger to the clock/VP pops. */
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

/** Options for dealing a drawn spirit into the hand. */
export interface DealFromMarketOptions {
  /** The card display object to animate. */
  readonly target: RisingCardTarget;
  /** Source position (usually the draw deck). */
  readonly source: { x: number; y: number };
  /** Destination position (usually the hand). */
  readonly destination: { x: number; y: number };
  /** Called once the deal animation completes. */
  readonly onComplete?: () => void;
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
   * Animate a drawn spirit being dealt from the draw deck into the hand.
   *
   * Plays `sfx-card-draw` at the start; the reveal sound plays at the end so a
   * card entering the hand is both seen and heard.
   */
  dealFromMarket(options: DealFromMarketOptions): Phaser.Tweens.Tween {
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
      sfx: { start: THERISING_SFX_KEYS.SPIRIT_DEAL, end: THERISING_SFX_KEYS.SPIRIT_REVEAL },
    });
    this.scheduleCompletion(options.onComplete, RISING_ANIM_DURATION);
    return tween;
  }

  /**
   * Animate a hand card snapping onto its shared-board slot.
   *
   * Plays `sfx-card-swap` at the start of the placement motion.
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
   * Fade and shrink a card away — the death sweep of swept/losing cards and
   * the end-of-board resolution.
   *
   * Plays no SFX (the phase's VP/clock pops are the audio); under reduced
   * motion the card is hidden instantly.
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
   */
  rejectPlacement(
    target: RisingCardTarget | null | undefined,
    onComplete?: () => void,
  ): void {
    if (this.reducedMotion) {
      this.playIllegalMoveSound();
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
        onComplete,
      });
      return;
    }

    if (!target) {
      this.playIllegalMoveSound();
      onComplete?.();
      return;
    }

    // Container-safe shake: no tint component, so shake the x position and
    // play the illegal-move SFX ourselves (never double-played — this branch
    // does not call `shakeIllegalMove`).
    this.playIllegalMoveSound();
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
   * Pop the advanced Rising Clock year and play the shared turn-change SFX.
   *
   * The SFX plays once regardless of reduced motion so the turn transition is
   * always audible.
   */
  popClockAdvance(year: number, at?: { x: number; y: number }): void {
    this.playSfx(THERISING_SFX_KEYS.TURN_CHANGE);
    if (!at) return;
    void popTextOrIcon({
      scene: this.scene,
      x: at.x,
      y: at.y,
      label: `Rising Clock ${year}`,
      reducedMotion: this.reducedMotion,
      style: { color: '#e8e2d0' },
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
   * Play the face-off resolution SFX in presentation order (AC5).
   *
   * The reveal/impact sting fires immediately, the fly-in whoosh at the
   * reveal→flight gap, and the landing tick once the flight would land. All
   * three beats fire through {@link playSfx} (`SoundManager`/`safePlaySound`)
   * and play **regardless of reduced motion** — the outcome is always
   * audible, only the travel is skipped (AC6). Deterministic fixed offsets
   * keep the sequence syncable by tests (AC5/AC2).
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
