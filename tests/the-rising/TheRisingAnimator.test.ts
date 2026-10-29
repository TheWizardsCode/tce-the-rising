/**
 * Unit tests for TheRisingAnimator (F4, AC5, confirmed loop).
 *
 * The core movement helpers and the audio helpers are mocked so the animator's
 * own contract can be asserted in Node: it forwards reduced-motion, wires the
 * shared SFX keys, and provides a graceful reduced-motion reject path. These
 * are behavioural assertions on the public API, not source greps. The confirmed
 * loop replaces the retired Insight pop with the death-sweep animation (AC4).
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  dealCard: vi.fn((_opts: Record<string, unknown>) => ({ stop: vi.fn() })),
  placeCard: vi.fn((_opts: Record<string, unknown>) => ({ stop: vi.fn() })),
  shakeIllegalMove: vi.fn((_opts: Record<string, unknown>) => undefined),
  popTextOrIcon: vi.fn((_opts: Record<string, unknown>) => Promise.resolve()),
  safePlaySound: vi.fn(),
}));

vi.mock('@ui', () => ({
  dealCard: mocks.dealCard,
  placeCard: mocks.placeCard,
  shakeIllegalMove: mocks.shakeIllegalMove,
  popTextOrIcon: mocks.popTextOrIcon,
}));

vi.mock('@core-engine', () => ({
  safePlaySound: mocks.safePlaySound,
}));

import {
  RISING_ANIM_DURATION,
  RISING_ATTACK_BEAT_DURATION,
  RISING_ATTACK_LUNGE_DURATION,
  RISING_ATTACK_RETURN_DURATION,
  RISING_ATTACK_SLASH_DURATION,
  RISING_DISSOLVE_DURATION,
  RISING_SPLIT_AND_DISSOLVE_DURATION,
  RISING_SPLIT_SEPARATE_DURATION,
  RISING_END_ROUND_FINAL_PAIR_BEAT_BUDGET,
  RISING_END_ROUND_FLY_IN_OFFSET,
  RISING_END_ROUND_PAIR_BEAT_BUDGET,
  RISING_END_ROUND_REDUCED_MS,
  RISING_END_ROUND_RELEASE_OFFSET,
  RISING_END_ROUND_REVEAL_DURATION,
  RISING_END_ROUND_REVEAL_HOLD,
  RISING_END_ROUND_REVEAL_OFFSET,
  RISING_END_ROUND_REVEAL_WINDOW,
  RISING_END_ROUND_SLOT_REVEAL_INTERVAL,
  RISING_END_ROUND_STEP_GAP_FLY_IN_TO_TOTALS,
  RISING_END_ROUND_STEP_GAP_SWEEP_TO_REVEAL,
  RISING_END_ROUND_TOTAL_MS,
  RISING_END_ROUND_TOTALS_HOLD,
  RISING_END_ROUND_TOTALS_OFFSET,
  RISING_FLY_IN_DURATION,
  RISING_REVEAL_LANDING_GAP,
  RISING_SWEEP_DURATION,
  RISING_FLIP_DURATION,
  RISING_DEAL_FLIP_MS,
  RISING_PLACE_REVEAL_MS,
  TheRisingAnimator,
  RISING_CASCADE_HOLD,
  RISING_CASCADE_STEP_INTERVAL,
  RISING_DRAG_FAN_GAP,
  attackBeatOffset,
  cascadeReleaseOffset,
  cascadeShiftOffset,
  cascadeStepOffset,
  dragFanOffsets,
  pairBeatFits,
  splitBeatOffset,
} from '../../src/scenes/TheRisingAnimator';
import {
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';
import { RISING_CARD_H, RISING_CARD_W, RISING_FACE_OFF_DEPTH, THERISING_SFX_KEYS } from '../../src/scenes/TheRisingConstants';
import {
  RISING_HELPER_TUCK_BADGE_DEPTH,
  RISING_HELPER_TUCK_BEAT_DURATION,
  RISING_HELPER_TUCK_DEPTH,
  RISING_HELPER_TUCK_HOLD_DURATION,
  RISING_HELPER_TUCK_RETURN_DURATION,
  RISING_HELPER_TUCK_SLIDE_DURATION,
} from '../../src/scenes/TheRisingConstants';
import type { SoundManager } from '@core-engine/SoundManager';

interface FakeScene {
  time: { delayedCall: ReturnType<typeof vi.fn> };
  tweens: { add: ReturnType<typeof vi.fn> };
  add: {
    graphics: ReturnType<typeof vi.fn>;
    container: ReturnType<typeof vi.fn>;
    rectangle: ReturnType<typeof vi.fn>;
    text: ReturnType<typeof vi.fn>;
  };
}

/** A fake Phaser `Graphics` recording the slash stroke it was asked to paint. */
function makeGraphics(): {
  setDepth: ReturnType<typeof vi.fn>;
  lineStyle: ReturnType<typeof vi.fn>;
  beginPath: ReturnType<typeof vi.fn>;
  moveTo: ReturnType<typeof vi.fn>;
  lineTo: ReturnType<typeof vi.fn>;
  strokePath: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
} {
  return {
    setDepth: vi.fn(),
    lineStyle: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    strokePath: vi.fn(),
    destroy: vi.fn(),
  };
}

/** A fake Phaser `Container` recording the half-card it was asked to hold. */
function makeContainer(x = 0, y = 0): {
  x: number;
  y: number;
  alpha: number;
  setDepth: ReturnType<typeof vi.fn>;
  add: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
} {
  return {
    x,
    y,
    alpha: 1,
    setDepth: vi.fn(),
    add: vi.fn(),
    destroy: vi.fn(),
  };
}

function makeScene(): FakeScene {
  return {
    time: { delayedCall: vi.fn() },
    tweens: { add: vi.fn() },
    add: {
      graphics: vi.fn(() => makeGraphics()),
      container: vi.fn((x?: number, y?: number) => makeContainer(x, y)),
      rectangle: vi.fn(() => ({ setStrokeStyle: vi.fn(), setOrigin: vi.fn() })),
      text: vi.fn((_x?: number, _y?: number, content?: string) => makeText(content)),
    },
  };
}

/**
 * A fake Phaser `Text` recording its content, name and depth.
 *
 * The helper tuck beat paints a base-strength badge, so its content, stable
 * name, depth and destruction are all part of the observable contract.
 */
function makeText(content?: string): {
  text: string;
  name: string;
  depth: number;
  setOrigin: ReturnType<typeof vi.fn>;
  setDepth: ReturnType<typeof vi.fn>;
  setName: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
} {
  const text = {
    text: content ?? '',
    name: '',
    depth: 0,
    setOrigin: vi.fn(),
    setDepth: vi.fn((value: number) => {
      text.depth = value;
      return text;
    }),
    setName: vi.fn((value: string) => {
      text.name = value;
      return text;
    }),
    destroy: vi.fn(),
  };
  return text;
}

/** A fake board card sprite that records depth writes and destruction. */
function makeHelperSprite(x: number, y: number): {
  x: number;
  y: number;
  depth: number;
  setDepth: ReturnType<typeof vi.fn>;
  setAlpha: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
} {
  const sprite = {
    x,
    y,
    depth: 0,
    setDepth: vi.fn((value: number) => {
      sprite.depth = value;
      return sprite;
    }),
    setAlpha: vi.fn(),
    destroy: vi.fn(),
  };
  return sprite;
}

function makeSoundManager(): SoundManager {
  return { play: vi.fn() } as unknown as SoundManager;
}

describe('TheRisingAnimator', () => {
  beforeEach(() => {
    mocks.dealCard.mockClear();
    mocks.placeCard.mockClear();
    mocks.shakeIllegalMove.mockClear();
    mocks.popTextOrIcon.mockClear();
    mocks.safePlaySound.mockClear();
  });

  it('deals from the market through dealCard with the shared SFX keys', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const target = { x: 0, y: 0 } as never;

    animator.dealFromMarket({
      target,
      source: { x: 10, y: 20 },
      destination: { x: 100, y: 200 },
    });

    expect(mocks.dealCard).toHaveBeenCalledTimes(1);
    const options = mocks.dealCard.mock.calls[0][0];
    expect(options.sourceX).toBe(10);
    expect(options.sourceY).toBe(20);
    expect(options.destX).toBe(100);
    expect(options.destY).toBe(200);
    expect((options.sfx as Record<string, string>).start).toBe(THERISING_SFX_KEYS.SPIRIT_DEAL);
    expect((options.sfx as Record<string, string>).end).toBe(THERISING_SFX_KEYS.SPIRIT_REVEAL);
    expect(options.reducedMotion).toBe(false);
  });

  it('forwards reduced motion to the movement helpers', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;

    animator.dealFromMarket({
      target: {} as never,
      source: { x: 0, y: 0 },
      destination: { x: 1, y: 1 },
    });
    animator.placeOnBoard({
      target: {} as never,
      destination: { x: 2, y: 2 },
    });

    expect(mocks.dealCard.mock.calls[0][0].reducedMotion).toBe(true);
    expect(mocks.placeCard.mock.calls[0][0].reducedMotion).toBe(true);
  });

  it('schedules a completion callback after the deal animation duration', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();

    animator.dealFromMarket({
      target: {} as never,
      source: { x: 0, y: 0 },
      destination: { x: 1, y: 1 },
      onComplete,
    });

    expect(scene.time.delayedCall).toHaveBeenCalledWith(RISING_ANIM_DURATION, onComplete);
  });

  it('plays the illegal-move SFX without shaking under reduced motion', () => {
    const scene = makeScene();
    const soundManager = makeSoundManager();
    const animator = new TheRisingAnimator(scene as never, soundManager);
    animator.reducedMotion = true;
    const onComplete = vi.fn();

    animator.rejectPlacement(null, undefined, onComplete);

    expect(soundManager.play).toHaveBeenCalledWith(THERISING_SFX_KEYS.ILLEGAL_MOVE);
    expect(mocks.shakeIllegalMove).not.toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('delegates rejection feedback to shakeIllegalMove for a tintable target', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();
    const target = { x: 0, y: 0, setTint: vi.fn(), clearTint: vi.fn(), setX: vi.fn() };

    animator.rejectPlacement(target as never, undefined, onComplete);

    expect(mocks.shakeIllegalMove).toHaveBeenCalledTimes(1);
    const options = mocks.shakeIllegalMove.mock.calls[0][0];
    expect(options.soundKey).toBe(THERISING_SFX_KEYS.ILLEGAL_MOVE);
    expect(options.onComplete).toBe(onComplete);
  });

  it('shakes a non-tintable Container target in place and plays the illegal-move SFX', () => {
    const scene = makeScene();
    const soundManager = makeSoundManager();
    const animator = new TheRisingAnimator(scene as never, soundManager);
    const onComplete = vi.fn();
    const target = { x: 40, y: 10, setX: vi.fn((x: number) => { target.x = x; }) };

    animator.rejectPlacement(target as never, undefined, onComplete);

    // Containers have no tint component, so the shared shake helper is skipped
    // and a position shake is used instead (with the same SFX).
    expect(mocks.shakeIllegalMove).not.toHaveBeenCalled();
    expect(scene.tweens.add).toHaveBeenCalledTimes(1);
    expect(soundManager.play).toHaveBeenCalledWith(THERISING_SFX_KEYS.ILLEGAL_MOVE);

    // The tween completion restores the original x and calls onComplete.
    const tweenOptions = scene.tweens.add.mock.calls[0][0] as { onComplete?: () => void };
    tweenOptions.onComplete?.();
    expect(target.setX).toHaveBeenCalledWith(40);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  // ── AC3: sweep / clock / result feedback ────────────────

  it('sweeps a card away with a fade tween (the death sweep)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();
    const target = { x: 0, y: 0, setAlpha: vi.fn(), setScale: vi.fn() } as never;

    animator.sweepCard(target, onComplete);

    expect(scene.tweens.add).toHaveBeenCalledTimes(1);
    const options = scene.tweens.add.mock.calls[0][0] as Record<string, unknown>;
    expect(options).toMatchObject({ alpha: 0, scale: 0.4 });
    const tweenOptions = scene.tweens.add.mock.calls[0][0] as { onComplete?: () => void };
    tweenOptions.onComplete?.();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('hides the swept card instantly under reduced motion', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const onComplete = vi.fn();
    const target = { x: 0, y: 0, setAlpha: vi.fn(), setScale: vi.fn() };

    animator.sweepCard(target as never, onComplete);

    expect(target.setAlpha).toHaveBeenCalledWith(0);
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('reveals a face-off indication with a scale-in pulse (the reveal, AC1)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();
    const target = { scale: 1, setScale: vi.fn() };

    animator.revealFaceOffIndication(target as never, onComplete);

    // The panel starts shrunk and tweens to full scale (the reveal pulse).
    expect(target.setScale).toHaveBeenCalledWith(0.6);
    expect(scene.tweens.add).toHaveBeenCalledTimes(1);
    const options = scene.tweens.add.mock.calls[0][0] as Record<string, unknown>;
    expect(options).toMatchObject({
      scale: 1,
      duration: RISING_END_ROUND_REVEAL_DURATION,
    });
    (options as { onComplete?: () => void }).onComplete?.();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('reveals a face-off indication instantly under reduced motion but still settles (AC4)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const onComplete = vi.fn();
    const target = { scale: 1, setScale: vi.fn() };

    animator.revealFaceOffIndication(target as never, onComplete);

    // The static indication appears at full scale (no movement) and the
    // settlement callback fires immediately — the outcome is never lost.
    expect(target.setScale).toHaveBeenCalledWith(1);
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('flies a winning card to the VP counter, shrinking to nothing as it arrives (AC2)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();
    const target = { x: 10, y: 20, scale: 1 };

    animator.flyToVpCounter(target as never, { x: 640, y: 60 }, onComplete);

    // The card travels to the counter and scales to zero (no lingering sprite).
    expect(scene.tweens.add).toHaveBeenCalledTimes(1);
    const options = scene.tweens.add.mock.calls[0][0] as Record<string, unknown>;
    expect(options).toMatchObject({
      x: 640,
      y: 60,
      scale: 0,
      duration: RISING_FLY_IN_DURATION,
    });
    (options as { onComplete?: () => void }).onComplete?.();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('snaps a winning card invisible under reduced motion instead of flying it (AC6)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const onComplete = vi.fn();
    const target = { x: 10, y: 20, setAlpha: vi.fn() };

    animator.flyToVpCounter(target as never, { x: 640, y: 60 }, onComplete);

    // No travel under reduced motion: snap hidden and settle immediately.
    expect(target.setAlpha).toHaveBeenCalledWith(0);
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('plays the win or loss sting for a finished session and nothing while in progress', () => {
    const scene = makeScene();
    const soundManager = makeSoundManager();
    const animator = new TheRisingAnimator(scene as never, soundManager);

    animator.playGameResult('won');
    expect(soundManager.play).toHaveBeenLastCalledWith(THERISING_SFX_KEYS.GAME_WIN);

    animator.playGameResult('lost');
    expect(soundManager.play).toHaveBeenLastCalledWith(THERISING_SFX_KEYS.GAME_LOST);

    animator.playGameResult('in-progress');
    // In-progress plays nothing, so the last sound is still the loss sting.
    expect(soundManager.play).toHaveBeenLastCalledWith(THERISING_SFX_KEYS.GAME_LOST);
    expect(soundManager.play).toHaveBeenCalledTimes(2);
  });

  it('plays the face-off SFX in sequence: reveal → whoosh → tick (AC5)', () => {
    const scene = makeScene();
    const soundManager = makeSoundManager();
    const animator = new TheRisingAnimator(scene as never, soundManager);

    animator.playFaceOffSfxSequence();

    // Reveal fires immediately; whoosh at the gap; tick after gap + flight.
    expect(soundManager.play).toHaveBeenNthCalledWith(
      1, THERISING_SFX_KEYS.FACE_OFF_REVEAL,
    );
    expect(scene.time.delayedCall).toHaveBeenNthCalledWith(
      1, RISING_REVEAL_LANDING_GAP, expect.any(Function),
    );
    expect(scene.time.delayedCall).toHaveBeenNthCalledWith(
      2, RISING_REVEAL_LANDING_GAP + RISING_FLY_IN_DURATION, expect.any(Function),
    );
    // The scheduled beats still play through SoundManager when they fire.
    const whoosh = scene.time.delayedCall.mock.calls[0][1] as () => void;
    const tick = scene.time.delayedCall.mock.calls[1][1] as () => void;
    whoosh();
    expect(soundManager.play).toHaveBeenLastCalledWith(THERISING_SFX_KEYS.FLOAT_IN_WHOOSH);
    tick();
    expect(soundManager.play).toHaveBeenLastCalledWith(THERISING_SFX_KEYS.LAND_TICK);
  });

  it('plays every face-off SFX beat under reduced motion too (AC6)', () => {
    const scene = makeScene();
    const soundManager = makeSoundManager();
    const animator = new TheRisingAnimator(scene as never, soundManager);
    animator.reducedMotion = true;

    animator.playFaceOffSfxSequence();

    // The full three-beat sequence is scheduled even with no travel.
    expect(soundManager.play).toHaveBeenCalledWith(THERISING_SFX_KEYS.FACE_OFF_REVEAL);
    expect(scene.time.delayedCall).toHaveBeenCalledTimes(2);
  });
});

// ── Rejection reason forwarding (RISE-0MVPXGKNR001EN3Y)
//
// Failing-first contract for the wiring item RISE-0MVPXGMQD0001DUI. Every
// rejection-feedback branch of `TheRisingAnimator.rejectPlacement` — the single
// choke point for rejection feedback — must carry the rules-layer
// `LegalityResult.reason` into the shared core illegal-move routine, which is
// where the transient reason toast is rendered (CG-0MVPXFHBZ004LGEB).
//
// The contract pinned here (implementation shipped by RISE-0MVPXGMQD0001DUI):
//
// - tintable `Image`/`Sprite`: `shakeIllegalMove({ ..., reason })` — the core
//   routine shakes **and** explains;
// - non-tintable `Container` spirit card: the game-side position shake and SFX
//   stay, and the reason is routed through a toast-only core call
//   (`shakeIllegalMove({ target: null, reason, soundKey: '' })`). The core
//   routine's `target: null` branch exists for exactly this;
// - reduced motion: the shake is still suppressed, the SFX still plays, and the
//   reason takes the same toast-only core route.
//
// The wiring (RISE-0MVPXGMQD0001DUI) ships the reason into every branch; these
// specs pin it green so a regression in any branch re-breaks the toast.

type RejectPlacementWithReason = (
  target: unknown,
  reason?: string,
  onComplete?: () => void,
) => void;

/** Call the reason-aware signature the wiring item adds to `rejectPlacement`. */
function rejectPlacementWithReason(
  animator: TheRisingAnimator,
): RejectPlacementWithReason {
  // Bind so the method keeps its instance context when called with the
  // reason-aware signature the wiring item adds.
  return animator.rejectPlacement.bind(animator) as unknown as RejectPlacementWithReason;
}

describe('rejection reason forwarding (RISE-0MVPXGKNR001EN3Y)', () => {
  /** The exact rules-layer copy for an out-of-order play (never re-worded). */
  const REASON =
    'Cannot place Aoife MacMurrough in slot 3: the timeline must stay in order '
    + "left to right — the card in slot 1 died 1198, later than Aoife "
    + "MacMurrough's 1188.";

  beforeEach(() => {
    mocks.shakeIllegalMove.mockClear();
    mocks.placeCard.mockClear();
    mocks.safePlaySound.mockClear();
  });

  it('forwards the reason to the core routine for a tintable target', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();
    const target = { x: 0, y: 0, setTint: vi.fn(), clearTint: vi.fn(), setX: vi.fn() };

    rejectPlacementWithReason(animator)(target, REASON, onComplete);

    expect(mocks.shakeIllegalMove).toHaveBeenCalledTimes(1);
    const options = mocks.shakeIllegalMove.mock.calls[0][0];
    // The toast text is the rules-layer sentence verbatim (AC1/AC3).
    expect(options.reason).toBe(REASON);
    expect(options.target).toBe(target);
    expect(options.onComplete).toBe(onComplete);
  });

  it('routes the reason to the toast on the non-tintable Container branch', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, makeSoundManager());
    const target = { x: 40, y: 10, setX: vi.fn((x: number) => { target.x = x; }) };

    rejectPlacementWithReason(animator)(target, REASON);

    // The container-safe position shake and the illegal-move SFX are kept …
    expect(scene.tweens.add).toHaveBeenCalledTimes(1);
    // … and the explanation takes the toast-only core route (a Container has no
    // tint and this branch deliberately bypasses the shake helper's animation).
    expect(mocks.shakeIllegalMove).toHaveBeenCalledWith(
      expect.objectContaining({ target: null, reason: REASON, soundKey: '' }),
    );
  });

  it('routes the reason to the toast under reduced motion without shaking', () => {
    const scene = makeScene();
    const soundManager = makeSoundManager();
    const animator = new TheRisingAnimator(scene as never, soundManager);
    animator.reducedMotion = true;
    const onComplete = vi.fn();
    const target = { x: 0, y: 0, setTint: vi.fn(), clearTint: vi.fn(), setX: vi.fn() };

    rejectPlacementWithReason(animator)(target, REASON, onComplete);

    // Reduced motion still explains the rejection (AC3/AC6 parent), through the
    // same toast-only route, while no shake tween is ever created.
    expect(mocks.shakeIllegalMove).toHaveBeenCalledWith(
      expect.objectContaining({ target: null, reason: REASON, soundKey: '' }),
    );
    expect(scene.tweens.add).not.toHaveBeenCalled();
    // The rejection stays audible, as it did before the toast existed.
    expect(soundManager.play).toHaveBeenCalledWith(THERISING_SFX_KEYS.ILLEGAL_MOVE);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('leaves the animation-only behaviour unchanged when no reason is supplied', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const target = { x: 0, y: 0, setTint: vi.fn(), clearTint: vi.fn(), setX: vi.fn() };

    // Legacy callers keep the historical signature: no reason means no toast.
    rejectPlacementWithReason(animator)(target);

    expect(mocks.shakeIllegalMove).toHaveBeenCalledTimes(1);
    expect(mocks.shakeIllegalMove.mock.calls[0][0].reason).toBeUndefined();
  });

  it('never forwards a reason when a placement is legal (nothing is rejected)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);

    animator.placeOnBoard({
      target: {} as never,
      destination: { x: 2, y: 2 },
    });

    // A legal placement is an ordinary card move: no rejection feedback (and
    // therefore no toast) is triggered at all.
    expect(mocks.placeCard).toHaveBeenCalledTimes(1);
    expect(mocks.shakeIllegalMove).not.toHaveBeenCalled();
    expect(mocks.placeCard.mock.calls[0][0].reason).toBeUndefined();
  });
});

// ── Attack beat (RISE-0MVFSARH7009U5P9, AC2/AC8/AC11)
//
// One contested pair's fight: the winning card lunges at the losing card, a
// slash stroke is drawn across it, and the winner withdraws to rest. The
// stroke and the impact are audible/visible only through the shared
// SoundManager and the scene's own tweens, and the whole beat fits the
// per-slot budget so the gated sequence never grows.

describe('attack beat (AC2)', () => {
  it('lunges the winner at the loser, slashes it, then returns the winner to rest', () => {
    const scene = makeScene();
    const soundManager = makeSoundManager();
    const animator = new TheRisingAnimator(scene as never, soundManager);
    const onComplete = vi.fn();
    // A player winner resting below its slot centre; the loser's card centre
    // is above it, so the lunge is upwards (towards the losing card).
    const attacker = { x: 200, y: 360 };
    const loserCentre = { x: 200, y: 230 };

    animator.attackCard({ attacker: attacker as never, target: loserCentre, onComplete });

    // The lunge is the first (and so far only) tween: part-way to the loser,
    // over the fixed lunge duration — never all the way, so the mover does
    // not cover the card it strikes.
    expect(scene.tweens.add).toHaveBeenCalledTimes(1);
    const lunge = scene.tweens.add.mock.calls[0][0] as Record<string, unknown> & {
      onComplete?: () => void;
    };
    expect(lunge).toMatchObject({ duration: RISING_ATTACK_LUNGE_DURATION });
    expect(lunge.y as number).toBeLessThan(360);
    expect(lunge.y as number).toBeGreaterThan(loserCentre.y);
    expect(lunge.x).toBe(200);

    // Nothing has been struck yet: the impact only lands on the lunge's end.
    expect(soundManager.play).not.toHaveBeenCalled();
    expect(scene.add.graphics).not.toHaveBeenCalled();

    lunge.onComplete?.();

    // The hit: the slash/impact plays through the shared SoundManager (never a
    // direct sound play — the no-direct-sound-play lint rule)…
    expect(soundManager.play).toHaveBeenCalledTimes(1);
    expect(soundManager.play).toHaveBeenCalledWith(THERISING_SFX_KEYS.ATTACK_SLASH);

    // …and a stroke is painted across the losing card at the face-off depth,
    // running corner to corner over the shared card geometry.
    expect(scene.add.graphics).toHaveBeenCalledTimes(1);
    const stroke = scene.add.graphics.mock.results[0].value;
    expect(stroke.setDepth).toHaveBeenCalledWith(RISING_FACE_OFF_DEPTH);
    expect(stroke.moveTo).toHaveBeenCalledWith(
      loserCentre.x - RISING_CARD_W / 2,
      loserCentre.y + RISING_CARD_H / 2,
    );
    expect(stroke.lineTo).toHaveBeenCalledWith(
      loserCentre.x + RISING_CARD_W / 2,
      loserCentre.y - RISING_CARD_H / 2,
    );
    expect(stroke.strokePath).toHaveBeenCalledTimes(1);

    // The stroke fades over the slash beat and is destroyed afterwards — no
    // display object lingers past the pair's beat.
    const fade = scene.tweens.add.mock.calls[1][0] as Record<string, unknown> & {
      onComplete?: () => void;
    };
    expect(fade).toMatchObject({
      targets: stroke,
      alpha: 0,
      duration: RISING_ATTACK_SLASH_DURATION,
    });
    fade.onComplete?.();
    expect(stroke.destroy).toHaveBeenCalledTimes(1);

    // The winner withdraws to its rest position after the stroke fades.
    const withdraw = scene.tweens.add.mock.calls[2][0] as Record<string, unknown> & {
      onComplete?: () => void;
    };
    expect(withdraw).toMatchObject({
      x: attacker.x,
      y: attacker.y,
      delay: RISING_ATTACK_SLASH_DURATION,
      duration: RISING_ATTACK_RETURN_DURATION,
    });
    expect(onComplete).not.toHaveBeenCalled();
    withdraw.onComplete?.();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('does not move the winner under reduced motion but still plays the impact (AC8/AC11)', () => {
    const scene = makeScene();
    const soundManager = makeSoundManager();
    const animator = new TheRisingAnimator(scene as never, soundManager);
    animator.reducedMotion = true;
    const onComplete = vi.fn();
    const attacker = { x: 200, y: 360 };

    animator.attackCard({
      attacker: attacker as never,
      target: { x: 200, y: 230 },
      onComplete,
    });

    // No lunge, no stroke: the beat collapses to one tick…
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(scene.add.graphics).not.toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledTimes(1);
    // …while the attack stays audible in order.
    expect(soundManager.play).toHaveBeenCalledWith(THERISING_SFX_KEYS.ATTACK_SLASH);
  });

  it('reports one attack beat as fitting the per-slot pair budget (AC5)', () => {
    // The three sub-beats compose to the attack beat, which the pacing
    // contract must accept: it shares the 800 ms slot with the panel reveal.
    expect(RISING_ATTACK_BEAT_DURATION).toBe(
      RISING_ATTACK_LUNGE_DURATION +
        RISING_ATTACK_SLASH_DURATION +
        RISING_ATTACK_RETURN_DURATION,
    );
    expect(pairBeatFits([RISING_ATTACK_BEAT_DURATION])).toBe(true);
  });
});

// ── Attack beat scheduling (AC1) ────────────────────────

describe('attack beat offset (AC1)', () => {
  it('ends each slot\'s attack beat exactly when that slot\'s panel reveals', () => {
    // Per pair: slash first, panel last (Q2-A). The offset is composed from
    // the pacing constants, so a re-paced interval moves both together.
    for (const slotIndex of [0, 1, 2, 3, 4]) {
      const revealOffset =
        RISING_END_ROUND_REVEAL_OFFSET +
        slotIndex * RISING_END_ROUND_SLOT_REVEAL_INTERVAL;
      expect(attackBeatOffset(slotIndex) + RISING_ATTACK_BEAT_DURATION).toBe(revealOffset);
    }
  });

  it('starts the first pair\'s beat after the resolution trigger and paces one interval apart', () => {
    // The first beat lands after the commit (a positive offset), and the beats
    // follow the same per-slot cadence as the reveals.
    expect(attackBeatOffset(0)).toBeGreaterThan(0);
    expect(attackBeatOffset(1) - attackBeatOffset(0)).toBe(
      RISING_END_ROUND_SLOT_REVEAL_INTERVAL,
    );
    expect(attackBeatOffset(0)).toBe(
      RISING_END_ROUND_REVEAL_OFFSET - RISING_ATTACK_BEAT_DURATION,
    );
  });
});

// ── Draw animation: face-down flight then in-place reveal (RISE-0MVCFRD8I007Z1W3)
//
// A drawn card is *seen* being drawn: it flies face-down from the deck to its
// hand slot and — for the player only — flips face-up in place once the flight
// lands. The adversary's draw flies without a reveal. The flip is a
// container-safe `scaleX` close/open tween (spirit/adversary cards are custom
// `Container`s with no `setTexture()` component), so the shared Image/Sprite
// `flipCard` helper cannot be used.

describe('draw animation (RISE-0MVCFRD8I007Z1W3)', () => {
  beforeEach(() => {
    mocks.dealCard.mockClear();
    mocks.placeCard.mockClear();
    mocks.shakeIllegalMove.mockClear();
    mocks.popTextOrIcon.mockClear();
    mocks.safePlaySound.mockClear();
  });

  it('exports a flip duration and a derived deal+flip total (AC4)', () => {
    // The pacing lives in named constants: no test or caller waits on a
    // hardcoded millisecond window, and the total is derived, so re-pacing is
    // a one-constant change.
    expect(RISING_FLIP_DURATION).toBeGreaterThan(0);
    expect(RISING_DEAL_FLIP_MS).toBe(RISING_ANIM_DURATION + RISING_FLIP_DURATION);
  });

  it('flips a container card with a scaleX close/open tween, swapping the face at the midpoint (AC2)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onMidpoint = vi.fn();
    const onComplete = vi.fn();
    // A custom Container exposes no `setTexture()`; the flip must not need it.
    const target: Record<string, unknown> = { x: 0, y: 0, scaleX: 0.9 };

    animator.flipCard(target as never, onMidpoint, onComplete);

    // The first tween closes the card to edge-on (scaleX → 0).
    expect(scene.tweens.add).toHaveBeenCalledTimes(1);
    const close = scene.tweens.add.mock.calls[0][0] as Record<string, unknown>;
    expect(close).toMatchObject({ scaleX: 0 });
    expect(close.duration).toBe(RISING_FLIP_DURATION / 2);

    // The midpoint callback swaps the visible face, then the second tween
    // opens the card back to its captured resting scaleX (0.9, not 1 —
    // HandView compression must be preserved).
    (close as { onComplete?: () => void }).onComplete?.();
    expect(onMidpoint).toHaveBeenCalledTimes(1);
    expect(scene.tweens.add).toHaveBeenCalledTimes(2);
    const open = scene.tweens.add.mock.calls[1][0] as Record<string, unknown>;
    expect(open).toMatchObject({ scaleX: 0.9 });
    (open as { onComplete?: () => void }).onComplete?.();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('deals then flips when reveal is requested, starting the flip only after the deal duration (AC1)', () => {
    const scene = makeScene();
    const soundManager = makeSoundManager();
    const animator = new TheRisingAnimator(scene as never, soundManager);
    const onReveal = vi.fn();
    const target = { x: 0, y: 0, scaleX: 1 };

    animator.dealFromMarket({
      target: target as never,
      source: { x: 10, y: 20 },
      destination: { x: 100, y: 200 },
      reveal: true,
      onReveal,
    });

    // The flight still uses the shared deal helper from source to destination.
    expect(mocks.dealCard).toHaveBeenCalledTimes(1);
    const opts = mocks.dealCard.mock.calls[0][0];
    expect(opts.sourceX).toBe(10);
    expect(opts.sourceY).toBe(20);
    expect(opts.destX).toBe(100);
    expect(opts.destY).toBe(200);
    // The reveal sound is moved off dealCard's `end` (the flip plays it once).
    expect((opts.sfx as Record<string, string>).start).toBe(THERISING_SFX_KEYS.SPIRIT_DEAL);
    expect((opts.sfx as Record<string, string>).end).toBeUndefined();

    // No flip tween is created until the deal duration has elapsed.
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(scene.time.delayedCall).toHaveBeenCalledWith(
      RISING_ANIM_DURATION,
      expect.any(Function),
    );
    const startFlip = scene.time.delayedCall.mock.calls[0][1] as () => void;
    startFlip();

    // The reveal beat plays once, at the flip's start (not doubled).
    expect(soundManager.play).toHaveBeenCalledWith(THERISING_SFX_KEYS.SPIRIT_REVEAL);
    // The flip's close tween then runs; its midpoint swaps the face.
    const close = scene.tweens.add.mock.calls[0][0] as { onComplete?: () => void };
    close.onComplete?.();
    expect(onReveal).toHaveBeenCalledTimes(1);
  });

  it('snaps the reveal instantly under reduced motion but still plays deal + reveal SFX in order (AC5)', () => {
    const scene = makeScene();
    const soundManager = makeSoundManager();
    const animator = new TheRisingAnimator(scene as never, soundManager);
    animator.reducedMotion = true;
    const onReveal = vi.fn();

    animator.dealFromMarket({
      target: { x: 0, y: 0, scaleX: 1 } as never,
      source: { x: 0, y: 0 },
      destination: { x: 100, y: 200 },
      reveal: true,
      onReveal,
    });

    // No flight or flip tweens are created by the animator; dealCard snaps.
    expect(scene.tweens.add).not.toHaveBeenCalled();
    // The face is installed instantly and both beats still play in order
    // (dealCard plays no sfx in its reduced-motion branch).
    expect(onReveal).toHaveBeenCalledTimes(1);
    expect(soundManager.play).toHaveBeenNthCalledWith(1, THERISING_SFX_KEYS.SPIRIT_DEAL);
    expect(soundManager.play).toHaveBeenNthCalledWith(2, THERISING_SFX_KEYS.SPIRIT_REVEAL);
    expect(mocks.dealCard.mock.calls[0][0].reducedMotion).toBe(true);
  });

  it('deals the adversary card without a flip (AC3)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);

    animator.dealAdversaryCard({
      target: { x: 0, y: 0, scaleX: 1 } as never,
      source: { x: 5, y: 6 },
      destination: { x: 50, y: 60 },
    });

    // The flight uses the shared deal helper from the adversary deck centre.
    expect(mocks.dealCard).toHaveBeenCalledTimes(1);
    const opts = mocks.dealCard.mock.calls[0][0];
    expect(opts.sourceX).toBe(5);
    expect(opts.sourceY).toBe(6);
    expect(opts.destX).toBe(50);
    expect(opts.destY).toBe(60);
    // No flip: no scaleX tween and no delayed flip callback.
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(scene.time.delayedCall).not.toHaveBeenCalled();
  });
});

// ── Adversary placement flight (RISE-0MVN2IDVL002NA9C) ─────

describe('adversary placement flight (RISE-0MVN2IDVL002NA9C)', () => {
  beforeEach(() => {
    mocks.dealCard.mockClear();
    mocks.placeCard.mockClear();
    mocks.shakeIllegalMove.mockClear();
    mocks.popTextOrIcon.mockClear();
    mocks.safePlaySound.mockClear();
  });

  it('exports one awaitable placement total derived from the shared durations (AC1/AC2)', () => {
    // The placement reveal reuses the existing constants — no new hardcoded
    // timings — and browser tests await this derived total.
    expect(RISING_PLACE_REVEAL_MS).toBe(RISING_ANIM_DURATION + RISING_FLIP_DURATION);
  });

  it('flies the played card through the player placement entry point (AC1/AC4)', () => {
    const scene = makeScene();
    const soundManager = makeSoundManager();
    const animator = new TheRisingAnimator(scene as never, soundManager);
    const placeOnBoard = vi.spyOn(animator, 'placeOnBoard');

    animator.placeAdversaryOnBoard({
      target: { x: 10, y: 20, scaleX: 1 } as never,
      destination: { x: 300, y: 400 },
    });

    // The adversary flight *is* the player's placement: one entry point, one
    // motion helper, one SFX beat, so the two sides cannot diverge.
    expect(placeOnBoard).toHaveBeenCalledTimes(1);
    expect(mocks.placeCard).toHaveBeenCalledTimes(1);
    const opts = mocks.placeCard.mock.calls[0][0] as Record<string, unknown>;
    expect(opts.destX).toBe(300);
    expect(opts.destY).toBe(400);
    expect(opts.duration).toBe(RISING_ANIM_DURATION);
    expect((opts.sfx as Record<string, string>).start).toBe(THERISING_SFX_KEYS.SPIRIT_PLACE);
    expect(soundManager.play).not.toHaveBeenCalled();
  });

  it('reveals the face only once the flight lands (AC2)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onReveal = vi.fn();
    const onComplete = vi.fn();

    animator.placeAdversaryOnBoard({
      target: { x: 10, y: 20, scaleX: 1 } as never,
      destination: { x: 300, y: 400 },
      reveal: true,
      onReveal,
      onComplete,
    });

    // Mid-flight the card is still face-down: no flip tween yet, and the
    // reveal fires only after the shared flight duration.
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(onReveal).not.toHaveBeenCalled();
    expect(scene.time.delayedCall).toHaveBeenCalledWith(
      RISING_ANIM_DURATION,
      expect.any(Function),
    );

    // The landing beat flips the card: its midpoint swaps the face and its
    // completion settles the placement.
    (scene.time.delayedCall.mock.calls[0][1] as () => void)();
    expect(scene.tweens.add).toHaveBeenCalledTimes(1);
    const close = scene.tweens.add.mock.calls[0][0] as { onComplete?: () => void };
    close.onComplete?.();
    expect(onReveal).toHaveBeenCalledTimes(1);
    const open = scene.tweens.add.mock.calls[1][0] as { onComplete?: () => void };
    open.onComplete?.();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('flies a revealed hand face-up with no flip (AC2)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onReveal = vi.fn();
    const onComplete = vi.fn();

    animator.placeAdversaryOnBoard({
      target: { x: 10, y: 20, scaleX: 1 } as never,
      destination: { x: 300, y: 400 },
      reveal: false,
      onReveal,
      onComplete,
    });

    // No back overlay swap and no flip: a revealed hand is never forced back
    // to a card back, and the flight is the plain player placement.
    expect(mocks.placeCard).toHaveBeenCalledTimes(1);
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(onReveal).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('snaps the placement and the reveal under reduced motion (AC4)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const onReveal = vi.fn();
    const onComplete = vi.fn();

    animator.placeAdversaryOnBoard({
      target: { x: 10, y: 20, scaleX: 1 } as never,
      destination: { x: 300, y: 400 },
      reveal: true,
      onReveal,
      onComplete,
    });

    // No travel tween, no flip tween and no delayed beat: the animator creates
    // nothing itself, and the core helper is told to snap.
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(scene.time.delayedCall).not.toHaveBeenCalled();
    expect((mocks.placeCard.mock.calls[0][0] as Record<string, unknown>).reducedMotion).toBe(true);
    // The face is swapped and the placement settled on the same tick — the
    // "a card was played" signal is never lost to the motion branch.
    expect(onReveal).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});


// ── F1: end-of-round pacing constants (RISE-0MVCRFJ34004EHKC, re-paced RISE-0MVCFXSLO003GV6K)

describe('end-of-round pacing constants', () => {
  it('lands the full-motion total in the >8 s legibility window (AC1, re-paced)', () => {
    // The whole beat sequence — placement → sweep → one reveal per slot →
    // fly-in → pops → release hold — reads slowly enough that a player can
    // follow each resolved face-off before the next round repaints (the
    // review found the earlier ~3.5 s cadence "still way too fast").
    expect(RISING_END_ROUND_TOTAL_MS).toBeGreaterThanOrEqual(7500);
    expect(RISING_END_ROUND_TOTAL_MS).toBeLessThanOrEqual(9000);
  });

  it('paces each per-slot reveal as a readable, fixed delay (AC1)', () => {
    // The sequential reveal cadence is what makes the results legible: the
    // per-slot interval, the final reveal hold and the totals hold are all
    // long enough to read, and deterministic (no wall-clock dependency).
    expect(RISING_END_ROUND_SLOT_REVEAL_INTERVAL).toBeGreaterThanOrEqual(600);
    expect(RISING_END_ROUND_REVEAL_HOLD).toBeGreaterThanOrEqual(300);
    expect(RISING_END_ROUND_TOTALS_HOLD).toBeGreaterThanOrEqual(300);
  });

  it('collapses the reduced-motion total to near zero (AC2)', () => {
    // Reduced motion snaps every step: no travel and no inter-beat pause,
    // so the visual total is (near) zero while the SFX beats stay ordered.
    expect(RISING_END_ROUND_REDUCED_MS).toBeGreaterThanOrEqual(0);
    expect(RISING_END_ROUND_REDUCED_MS).toBeLessThanOrEqual(100);
  });

  it('keeps every inter-beat pause a visible, fixed delay (AC1/AC4)', () => {
    // The pauses are deterministic constants (no wall-clock dependency) and
    // each is long enough to read a resolved slot before the next beat.
    expect(RISING_END_ROUND_STEP_GAP_SWEEP_TO_REVEAL).toBeGreaterThanOrEqual(200);
    expect(RISING_END_ROUND_STEP_GAP_FLY_IN_TO_TOTALS).toBeGreaterThanOrEqual(200);
    expect(RISING_REVEAL_LANDING_GAP).toBeGreaterThanOrEqual(200);
  });

  it('composes the reveal window from the per-slot cadence (AC1)', () => {
    // A full board reveals five slots: four intervals plus the final pulse.
    expect(RISING_END_ROUND_REVEAL_WINDOW).toBe(
      4 * RISING_END_ROUND_SLOT_REVEAL_INTERVAL + RISING_END_ROUND_REVEAL_DURATION,
    );
  });

  it('composes the beat offsets from the pacing constants (AC1)', () => {
    // The first reveal starts after the sweep plus its gap; the flight waits
    // for the whole reveal window and the read hold; the totals wait for the
    // flight and its gap; the total is the totals beat plus the final hold.
    expect(RISING_END_ROUND_REVEAL_OFFSET).toBe(
      RISING_END_ROUND_STEP_GAP_SWEEP_TO_REVEAL + RISING_SWEEP_DURATION,
    );
    expect(RISING_END_ROUND_FLY_IN_OFFSET).toBe(
      RISING_END_ROUND_REVEAL_OFFSET +
      RISING_END_ROUND_REVEAL_WINDOW +
      RISING_END_ROUND_REVEAL_HOLD,
    );
    expect(RISING_END_ROUND_TOTALS_OFFSET).toBe(
      RISING_END_ROUND_FLY_IN_OFFSET +
      RISING_REVEAL_LANDING_GAP +
      RISING_FLY_IN_DURATION +
      RISING_END_ROUND_STEP_GAP_FLY_IN_TO_TOTALS,
    );
    expect(RISING_END_ROUND_TOTAL_MS).toBe(
      RISING_ANIM_DURATION + RISING_END_ROUND_TOTALS_OFFSET + RISING_END_ROUND_TOTALS_HOLD,
    );
  });

  it('pins the shipped sequence total and every derived offset (AC5)', () => {
    // Regression guard: the end-of-round sequence must not silently grow.
    // These are the shipped full-motion values, so a re-tune that changes a
    // beat constant fails here loudly — the fight beats are composed *inside*
    // the existing timeline, never appended to it.
    expect(RISING_END_ROUND_TOTAL_MS).toBe(8120);
    expect(RISING_END_ROUND_REVEAL_OFFSET).toBe(1220);
    expect(RISING_END_ROUND_FLY_IN_OFFSET).toBe(5420);
    expect(RISING_END_ROUND_TOTALS_OFFSET).toBe(6940);
    expect(RISING_END_ROUND_RELEASE_OFFSET).toBe(7740);
  });

  it('exports a single awaitable full-motion total for browser tests (AC3)', () => {
    // AC3: browser tests await this one exported constant instead of
    // hardcoding a fixed window.
    expect(RISING_END_ROUND_TOTAL_MS).toBeGreaterThan(0);
  });

  it('releases the gated continuations on the final beat, after the placement lead-in (AC2)', () => {
    // The gated timeline starts when the resolution is committed — the
    // placement lead-in (RISING_ANIM_DURATION) already elapses inside the
    // total — so the continuation release offsets by exactly that remainder
    // and stays a positive, deterministic delay under full motion.
    expect(RISING_END_ROUND_RELEASE_OFFSET).toBe(RISING_END_ROUND_TOTAL_MS - RISING_ANIM_DURATION);
    expect(RISING_END_ROUND_RELEASE_OFFSET).toBeGreaterThan(0);
  });
});

// ── AC5: per-pair beat budget (RISE-0MVFSANQJ0037EW4)
//
// The card-pair fight beats (attack + split/dissolve) share the existing
// per-slot reveal interval with that slot's indication panel, so the sequence
// total must not grow. The budget helper is the contract later slices assert
// against: a pair's summed beat durations are measured against the interval
// (or, for the final pair, the interval plus the trailing read hold).

describe('end-of-round pair beat budget (AC5)', () => {
  it('shares the non-final pair budget with the per-slot reveal interval', () => {
    // The fight must fit inside the same 800 ms slot the reveal already owns.
    expect(RISING_END_ROUND_PAIR_BEAT_BUDGET).toBe(RISING_END_ROUND_SLOT_REVEAL_INTERVAL);
  });

  it('lets only the final pair borrow the trailing reveal hold', () => {
    // The final pair may use the read hold that precedes the VP flight.
    expect(RISING_END_ROUND_FINAL_PAIR_BEAT_BUDGET).toBe(
      RISING_END_ROUND_SLOT_REVEAL_INTERVAL + RISING_END_ROUND_REVEAL_HOLD,
    );
    expect(RISING_END_ROUND_FINAL_PAIR_BEAT_BUDGET).toBeGreaterThan(
      RISING_END_ROUND_PAIR_BEAT_BUDGET,
    );
  });

  it('accepts a pair whose attack and split/dissolve fit the per-slot budget', () => {
    // A short lunge-plus-slash followed by a split/dissolve is comfortably
    // inside the interval; the predicate sums every beat it is given.
    expect(pairBeatFits([300, 400])).toBe(true);
    expect(pairBeatFits([RISING_END_ROUND_PAIR_BEAT_BUDGET / 4, 250])).toBe(true);
  });

  it('accepts a pair landing exactly on the budget boundary (inclusive)', () => {
    // The budget is a maximum, not a strict inequality: the exact boundary
    // fits, and a pair with no beats trivially fits.
    expect(pairBeatFits([RISING_END_ROUND_PAIR_BEAT_BUDGET])).toBe(true);
    expect(
      pairBeatFits([
        RISING_END_ROUND_PAIR_BEAT_BUDGET / 2,
        RISING_END_ROUND_PAIR_BEAT_BUDGET / 2,
      ]),
    ).toBe(true);
    expect(pairBeatFits([])).toBe(true);
  });

  it('rejects a pair whose combined beats exceed the per-slot budget', () => {
    // Over-budget is a loud failure: a future re-tune cannot stretch the
    // gated sequence unnoticed.
    expect(pairBeatFits([RISING_END_ROUND_PAIR_BEAT_BUDGET + 1])).toBe(false);
    expect(
      pairBeatFits([RISING_END_ROUND_PAIR_BEAT_BUDGET - 100, 101]),
    ).toBe(false);
    expect(pairBeatFits([RISING_END_ROUND_PAIR_BEAT_BUDGET / 2, 500])).toBe(false);
  });

  it('applies the larger final-pair budget only when the pair is final', () => {
    // The same beats are rejected as a normal pair but accepted as the final
    // pair — the extra headroom is the trailing read hold, nothing more.
    const finalBeats = [RISING_END_ROUND_FINAL_PAIR_BEAT_BUDGET];
    expect(pairBeatFits(finalBeats, false)).toBe(false);
    expect(pairBeatFits(finalBeats, true)).toBe(true);
    expect(pairBeatFits([RISING_END_ROUND_FINAL_PAIR_BEAT_BUDGET + 1], true)).toBe(false);
  });
});

// ── Split / dissolve (RISE-0MVFSAUCT004YMMO, AC3/AC5/AC8)
//
// After the slash lands, the losing card splits into two halves along the
// slash line, the halves separate, both fade out and are destroyed — the
// contested loser's death animation, replacing its immediate pre-sequence
// sweep. The whole beat stays inside the per-slot pair budget, so the gated
// timeline never grows.

describe('split and dissolve beat (AC3)', () => {
  it('creates two half-card containers from the loser, separates, fades and destroys both halves then the original (AC3)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();
    const loser = {
      x: 120,
      y: 371.5,
      destroy: vi.fn(),
      setAlpha: vi.fn(),
    };

    animator.splitAndDissolveCard({
      target: loser as never,
      centre: { x: 120, y: 371.5 },
      label: 'Henry II',
      halfColour: 0x2a1b1b,
      onComplete,
    });

    // Two halves are created from the loser's centre — one for each side of
    // the slash — and both carry the loser's label on its own palette.
    expect(scene.add.container).toHaveBeenCalledTimes(2);
    const halves = scene.add.container.mock.results.map((result) => result.value);
    expect(halves[0].x).toBe(120);
    expect(halves[0].y).toBe(371.5 - RISING_CARD_H / 4);
    expect(halves[1].x).toBe(120);
    expect(halves[1].y).toBe(371.5 + RISING_CARD_H / 4);
    for (const half of halves) {
      expect(half.setDepth).toHaveBeenCalledWith(RISING_FACE_OFF_DEPTH - 1);
      // Backdrop rectangle + label text per half.
      expect(half.add).toHaveBeenCalledTimes(2);
    }
    expect(scene.add.rectangle).toHaveBeenCalledWith(
      0, 0, RISING_CARD_W, RISING_CARD_H / 2, 0x2a1b1b,
    );
    expect(scene.add.text).toHaveBeenCalledTimes(2);
    // `add.text(x, y, label, style)` — the style is the fourth argument.
    const labelStyle = scene.add.text.mock.calls[0][3];
    expect(labelStyle).toMatchObject({ color: '#f2ecd9', fontStyle: 'bold' });

    // The original loser is hidden immediately so the halves read as the cut
    // card, but it is destroyed only after both halves are gone.
    expect(loser.setAlpha).toHaveBeenCalledWith(0);
    expect(loser.destroy).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();

    // Both halves drift apart (split travel) over the fixed separate duration.
    expect(scene.tweens.add).toHaveBeenCalledTimes(2);
    const drift1 = scene.tweens.add.mock.calls[0][0] as Record<string, unknown> & {
      onComplete?: () => void;
    };
    const drift2 = scene.tweens.add.mock.calls[1][0] as Record<string, unknown> & {
      onComplete?: () => void;
    };
    expect(drift1).toMatchObject({
      targets: halves[0],
      duration: RISING_SPLIT_SEPARATE_DURATION,
    });
    expect(drift2).toMatchObject({
      targets: halves[1],
      duration: RISING_SPLIT_SEPARATE_DURATION,
    });
    // The halves separate away from each other along the slash diagonal.
    expect((drift1.x as number) - halves[0].x).toBeLessThan(0);
    expect((drift1.y as number) - halves[0].y).toBeLessThan(0);
    expect((drift2.x as number) - halves[1].x).toBeGreaterThan(0);
    expect((drift2.y as number) - halves[1].y).toBeGreaterThan(0);

    // Once both halves have drifted, each fades (dissolve) and is destroyed.
    drift1.onComplete?.();
    drift2.onComplete?.();
    expect(scene.tweens.add).toHaveBeenCalledTimes(4);
    const fade1 = scene.tweens.add.mock.calls[2][0] as Record<string, unknown> & {
      onComplete?: () => void;
    };
    const fade2 = scene.tweens.add.mock.calls[3][0] as Record<string, unknown> & {
      onComplete?: () => void;
    };
    expect(fade1).toMatchObject({
      targets: halves[0],
      alpha: 0,
      duration: RISING_DISSOLVE_DURATION,
    });
    expect(fade2).toMatchObject({
      targets: halves[1],
      alpha: 0,
      duration: RISING_DISSOLVE_DURATION,
    });

    // Fade completion destroys each half; no half lingers afterwards, and the
    // original loser is destroyed only once both halves are gone.
    expect(halves[0].destroy).not.toHaveBeenCalled();
    fade1.onComplete?.();
    expect(halves[1].destroy).not.toHaveBeenCalled();
    expect(loser.destroy).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();
    fade2.onComplete?.();
    expect(halves[0].destroy).toHaveBeenCalledTimes(1);
    expect(halves[1].destroy).toHaveBeenCalledTimes(1);
    expect(loser.destroy).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('hides and destroys the loser instantly under reduced motion (AC8)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const onComplete = vi.fn();
    const loser = { destroy: vi.fn(), setAlpha: vi.fn() };

    animator.splitAndDissolveCard({
      target: loser as never,
      centre: { x: 120, y: 371.5 },
      label: 'Henry II',
      halfColour: 0x2a1b1b,
      onComplete,
    });

    // No split travel and no dissolve tween: the loser is gone immediately
    // (AC8) and no half containers are created.
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(scene.add.container).not.toHaveBeenCalled();
    expect(loser.setAlpha).toHaveBeenCalledWith(0);
    expect(loser.destroy).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('splits and dissolves a whole losing stack as one unit, keeping the fixed sequence length', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();
    const members = [
      { target: { x: 100, y: 371.5, destroy: vi.fn(), setAlpha: vi.fn() }, centre: { x: 100, y: 371.5 } },
      { target: { x: 110, y: 371.5, destroy: vi.fn(), setAlpha: vi.fn() }, centre: { x: 110, y: 371.5 } },
      { target: { x: 120, y: 371.5, destroy: vi.fn(), setAlpha: vi.fn() }, centre: { x: 120, y: 371.5 } },
    ];

    animator.splitAndDissolveCard({
      target: members[2]!.target as never,
      centre: members[2]!.centre,
      label: 'Henry II',
      halfColour: 0x2a1b1b,
      stackMembers: members as never,
      onComplete,
    });

    // Every member of the stack is hidden and split about its own centre: two
    // halves each, all created on the same beat rather than one split per card
    // in sequence, so the stack dies as one unit.
    expect(scene.add.container).toHaveBeenCalledTimes(members.length * 2);
    for (const member of members) {
      expect(member.target.setAlpha).toHaveBeenCalledWith(0);
    }
    const halves = scene.add.container.mock.results.map((result) => result.value);
    expect(halves[0].y).toBe(371.5 - RISING_CARD_H / 4);
    expect(halves[1].y).toBe(371.5 + RISING_CARD_H / 4);
    expect(halves[4].x).toBe(120);

    // All the drifts start together and share the existing fixed duration, so
    // the beat never grows with the stack's depth.
    expect(scene.tweens.add).toHaveBeenCalledTimes(members.length * 2);
    for (const [index, call] of scene.tweens.add.mock.calls.entries()) {
      expect(call[0]).toMatchObject({
        targets: halves[index],
        duration: RISING_SPLIT_SEPARATE_DURATION,
      });
    }

    // Nothing is destroyed until every half of every member has faded.
    const drifts = scene.tweens.add.mock.calls.map(
      (call) => call[0] as { onComplete?: () => void },
    );
    for (const drift of drifts) drift.onComplete?.();
    const fades = scene.tweens.add.mock.calls
      .slice(drifts.length)
      .map((call) => call[0] as { onComplete?: () => void });
    expect(fades).toHaveLength(members.length * 2);
    for (const fade of fades) {
      expect(fade).toMatchObject({ alpha: 0, duration: RISING_DISSOLVE_DURATION });
    }
    fades[0]!.onComplete?.();
    expect(onComplete).not.toHaveBeenCalled();
    expect(members[0]!.target.destroy).not.toHaveBeenCalled();

    for (const fade of fades.slice(1)) fade.onComplete?.();
    for (const member of members) {
      expect(member.target.destroy).toHaveBeenCalledTimes(1);
    }
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('discards every member of a losing stack instantly under reduced motion', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const onComplete = vi.fn();
    const members = [
      { target: { destroy: vi.fn(), setAlpha: vi.fn() }, centre: { x: 100, y: 371.5 } },
      { target: { destroy: vi.fn(), setAlpha: vi.fn() }, centre: { x: 120, y: 371.5 } },
    ];

    animator.splitAndDissolveCard({
      target: members[1]!.target as never,
      centre: members[1]!.centre,
      label: 'Henry II',
      halfColour: 0x2a1b1b,
      stackMembers: members as never,
      onComplete,
    });

    // Reduced motion settles instantly — no halves, no tweens, every member
    // gone at once.
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(scene.add.container).not.toHaveBeenCalled();
    for (const member of members) {
      expect(member.target.setAlpha).toHaveBeenCalledWith(0);
      expect(member.target.destroy).toHaveBeenCalledTimes(1);
    }
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('composes attack + split/dissolve inside the per-slot pair budget (AC5)', () => {
    // The split runs in parallel with the winner's withdrawal, so the full
    // pair occupies the attack beat plus the split tail — still within the
    // same 800 ms slot the panel reveal owns (never a longer sequence).
    expect(RISING_SPLIT_AND_DISSOLVE_DURATION).toBe(
      RISING_SPLIT_SEPARATE_DURATION + RISING_DISSOLVE_DURATION,
    );
    expect(
      pairBeatFits([RISING_ATTACK_BEAT_DURATION, RISING_SPLIT_AND_DISSOLVE_DURATION], false),
    ).toBe(true);
    // The final pair may also borrow the trailing read hold.
    expect(
      pairBeatFits([RISING_ATTACK_BEAT_DURATION, RISING_SPLIT_AND_DISSOLVE_DURATION], true),
    ).toBe(true);
  });

  it('schedules the split/dissolve after the slash lands and before the panel reveals (AC3)', () => {
    // The loser splits only once its pair's slash has landed — that is, after
    // the attack beat's lunge — and the split completes before that slot's
    // face-off panel reveals (Q2-A), so per pair: slash → split → panel.
    for (const slotIndex of [0, 1, 2, 3, 4]) {
      const revealOffset =
        RISING_END_ROUND_REVEAL_OFFSET + slotIndex * RISING_END_ROUND_SLOT_REVEAL_INTERVAL;
      expect(splitBeatOffset(slotIndex)).toBe(
        attackBeatOffset(slotIndex) + RISING_ATTACK_LUNGE_DURATION,
      );
      // The whole pair (attack + split/dissolve) still ends no later than the
      // slot's reveal — the panel backdrop never covers the hit or the split.
      expect(splitBeatOffset(slotIndex) + RISING_SPLIT_AND_DISSOLVE_DURATION).toBeLessThanOrEqual(
        revealOffset,
      );
      expect(attackBeatOffset(slotIndex) + RISING_ATTACK_BEAT_DURATION).toBe(revealOffset);
    }
  });
});

// ── progressiveFaceOff cascade (RISE-0MVM8CS9S004ADDS AC2) ─────────────
//
// Under the conveyor mechanic a placement can resolve several face-offs in
// one action. Each step is presented through the existing fight beat and the
// existing per-slot cadence — never as a jump-cut — and the timeline shift
// slides the surviving cards one slot left. The disposal mechanic
// (`instantFaceOff`) owns no cascade, so both entry points are no-ops that
// still complete, and a caller can use them unconditionally without stalling
// its sequencing.

describe('progressiveFaceOff cascade presentation (AC2)', () => {
  beforeEach(() => {
    mocks.popTextOrIcon.mockClear();
    mocks.safePlaySound.mockClear();
  });

  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it('paces each cascade step through the existing per-slot cadence and releases after the shift', () => {
    // The step cadence reuses the end-of-round per-slot interval, so a
    // multi-step cascade cannot drift onto a new timeline.
    expect(RISING_CASCADE_STEP_INTERVAL).toBe(RISING_END_ROUND_SLOT_REVEAL_INTERVAL);
    expect(cascadeStepOffset(0)).toBe(0);
    expect(cascadeStepOffset(1)).toBe(RISING_CASCADE_STEP_INTERVAL);
    expect(cascadeStepOffset(3)).toBe(3 * RISING_CASCADE_STEP_INTERVAL);

    // The shift slide starts after the last step's beat, and the gate releases
    // after the slide has landed plus the read hold.
    expect(cascadeShiftOffset(1)).toBe(RISING_CASCADE_STEP_INTERVAL);
    expect(cascadeShiftOffset(2)).toBe(2 * RISING_CASCADE_STEP_INTERVAL);
    expect(cascadeReleaseOffset(2)).toBe(
      cascadeShiftOffset(2) + RISING_ANIM_DURATION + RISING_CASCADE_HOLD,
    );
    expect(cascadeReleaseOffset(0)).toBe(
      cascadeShiftOffset(1) + RISING_ANIM_DURATION + RISING_CASCADE_HOLD,
    );
  });

  it('plays a cascade step as a fight beat and pops the slot-0 both-card award', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, makeSoundManager());
    const onComplete = vi.fn();
    const attacker = { x: 200, y: 360 };

    animator.playCascadeStep({
      stepIndex: 0,
      attacker: attacker as never,
      target: { x: 200, y: 230 },
      winnerSide: 'player',
      bothCardVp: 3,
      vpAt: { x: 40, y: 500 },
      onComplete,
    });

    // The step reuses the existing lunge beat (one tween toward the loser)...
    expect(scene.tweens.add).toHaveBeenCalledTimes(1);
    const lunge = scene.tweens.add.mock.calls[0][0] as Record<string, unknown>;
    expect(lunge).toMatchObject({ duration: RISING_ATTACK_LUNGE_DURATION });
    // ...and the both-card own-strength award pops for the winning side.
    expect(mocks.popTextOrIcon).toHaveBeenCalledTimes(1);
    const pop = mocks.popTextOrIcon.mock.calls[0][0] as Record<string, unknown>;
    expect(pop.label).toBe('Player +3 VP');
    expect(pop.x).toBe(40);
    expect(pop.y).toBe(500);
  });

  it('presents only the both-card award for a slot-0 winner with no surviving sprite', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, makeSoundManager());
    const onComplete = vi.fn();

    // A slot-0 winner leaves the board with the shift, so the controller has
    // no attacker sprite to lunge; the award must still present and complete.
    animator.playCascadeStep({
      stepIndex: 1,
      winnerSide: 'adversary',
      bothCardVp: 2,
      vpAt: { x: 40, y: 500 },
      onComplete,
    });

    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(mocks.popTextOrIcon).toHaveBeenCalledTimes(1);
    expect((mocks.popTextOrIcon.mock.calls[0][0] as Record<string, unknown>).label)
      .toBe('Adversary +2 VP');
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('is a no-op for a mechanic without the cascade but still completes the beat', () => {
    setProgressionMechanicOverride('instantFaceOff');
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, makeSoundManager());
    const onComplete = vi.fn();

    animator.playCascadeStep({
      stepIndex: 0,
      attacker: { x: 0, y: 0 } as never,
      target: { x: 1, y: 1 },
      winnerSide: 'player',
      bothCardVp: 4,
      onComplete,
    });

    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(mocks.popTextOrIcon).not.toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('slides every surviving card one slot left after a shift', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();
    const first = { x: 100, y: 300 };
    const second = { x: 200, y: 300 };

    animator.shiftTimelineCards(
      [
        { target: first as never, from: { x: 0, y: 300 }, to: { x: 100, y: 300 } },
        { target: second as never, from: { x: 100, y: 300 }, to: { x: 200, y: 300 } },
      ],
      onComplete,
    );

    // Each card is placed at its pre-shift resting spot and tweened to its
    // post-shift spot over the existing placement duration.
    expect(first).toMatchObject({ x: 0, y: 300 });
    expect(second).toMatchObject({ x: 100, y: 300 });
    expect(scene.tweens.add).toHaveBeenCalledTimes(2);
    const move = scene.tweens.add.mock.calls[0][0] as Record<string, unknown> & {
      onComplete?: () => void;
    };
    expect(move).toMatchObject({ x: 100, y: 300, duration: RISING_ANIM_DURATION });
    // The completion fires once every card has landed.
    [...scene.tweens.add.mock.calls].forEach(([options]) => {
      (options as { onComplete?: () => void }).onComplete?.();
    });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('snaps the shift under reduced motion with no travel (AC5)', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const onComplete = vi.fn();
    const card = { x: 0, y: 0 };

    animator.shiftTimelineCards(
      [{ target: card as never, from: { x: 10, y: 20 }, to: { x: 30, y: 40 } }],
      onComplete,
    );

    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(card).toMatchObject({ x: 30, y: 40 });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('is a no-op for a mechanic without the cascade for the shift too', () => {
    setProgressionMechanicOverride('instantFaceOff');
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();
    const card = { x: 5, y: 5 };

    animator.shiftTimelineCards(
      [{ target: card as never, from: { x: 0, y: 0 }, to: { x: 10, y: 10 } }],
      onComplete,
    );

    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(card).toMatchObject({ x: 5, y: 5 });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});

// ── Helper tuck-and-return beat (RISE-0MVPWP2LZ0094T7W, parent AC6) ─────

describe('helper tuck beat (parent AC6)', () => {
  it('slides the helper from its board slot, holds it with its base strength visible, then returns it to its slot', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();
    const helper = makeHelperSprite(100, 400);
    const move = {
      cardId: 'john-de-courcy',
      target: helper as never,
      strength: 3,
      from: { x: 100, y: 400 },
      to: { x: 220, y: 330 },
    };

    animator.tuckHelpers({ slotIndex: 1, moves: [move], onComplete });

    // The slide is the first beat: toward the tuck point (behind the contested
    // card), never the helper's own slot — and the helper is dropped below the
    // board cards so it reads as stepping in behind the champion (AC6).
    expect(scene.tweens.add).toHaveBeenCalledTimes(1);
    const slide = scene.tweens.add.mock.calls[0][0] as Record<string, unknown> & {
      onComplete?: () => void;
    };
    expect(slide).toMatchObject({
      x: 220,
      y: 330,
      duration: RISING_HELPER_TUCK_SLIDE_DURATION,
    });
    expect(helper.setDepth).toHaveBeenCalledWith(RISING_HELPER_TUCK_DEPTH);

    // The badge appears only once the helper has arrived: it carries the
    // helper's **base** strength (never a bonus or the re-derived total) at
    // the badge depth, named for the slot + card so tests can locate it.
    expect(scene.add.text).not.toHaveBeenCalled();
    slide.onComplete?.();
    expect(scene.add.text).toHaveBeenCalledTimes(1);
    const badge = scene.add.text.mock.results[0].value as {
      text: string;
      name: string;
      depth: number;
      destroy: ReturnType<typeof vi.fn>;
    };
    expect(badge.text).toBe('3');
    expect(badge.name).toBe('helper-tuck-strength-1-john-de-courcy');
    expect(badge.depth).toBe(RISING_HELPER_TUCK_BADGE_DEPTH);

    // After the read-time hold the helper slides home, its depth is restored
    // and the badge is destroyed — nothing lingers past the beat (AC5).
    const back = scene.tweens.add.mock.calls[1][0] as Record<string, unknown> & {
      onComplete?: () => void;
    };
    expect(back).toMatchObject({
      x: 100,
      y: 400,
      delay: RISING_HELPER_TUCK_HOLD_DURATION,
      duration: RISING_HELPER_TUCK_RETURN_DURATION,
    });
    expect(onComplete).not.toHaveBeenCalled();
    back.onComplete?.();
    expect(helper.setDepth).toHaveBeenLastCalledWith(0);
    expect(badge.destroy).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('tucks every helper and completes only when all have returned (two helpers)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();
    const left = makeHelperSprite(0, 330);
    const right = makeHelperSprite(200, 330);

    animator.tuckHelpers({
      slotIndex: 2,
      moves: [
        { cardId: 'ruaidri-ua-conchobair', target: left as never, strength: 3, from: { x: 0, y: 330 }, to: { x: 90, y: 330 } },
        { cardId: 'cathal-crobhdearg', target: right as never, strength: 2, from: { x: 200, y: 330 }, to: { x: 230, y: 330 } },
      ],
      onComplete,
    });

    // One slide per move, in move order.
    expect(scene.tweens.add).toHaveBeenCalledTimes(2);
    const leftSlide = scene.tweens.add.mock.calls[0][0] as { onComplete?: () => void };
    const rightSlide = scene.tweens.add.mock.calls[1][0] as { onComplete?: () => void };
    leftSlide.onComplete?.();
    rightSlide.onComplete?.();

    // Both badges painted (one per helper) and both returns running.
    expect(scene.add.text).toHaveBeenCalledTimes(2);
    expect(scene.tweens.add).toHaveBeenCalledTimes(4);
    const badges = scene.add.text.mock.results.map((r) => r.value as { text: string });
    expect(badges.map((badge) => badge.text)).toEqual(['3', '2']);
    expect(onComplete).not.toHaveBeenCalled();

    const leftBack = scene.tweens.add.mock.calls[2][0] as { onComplete?: () => void };
    const rightBack = scene.tweens.add.mock.calls[3][0] as { onComplete?: () => void };
    leftBack.onComplete?.();
    // One helper still out: the beat is not complete yet.
    expect(onComplete).not.toHaveBeenCalled();
    rightBack.onComplete?.();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('never removes a helper during the beat (support never takes a card)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();
    const helper = makeHelperSprite(100, 400);

    animator.tuckHelpers({
      slotIndex: 0,
      moves: [
        { cardId: 'king-john', target: helper as never, strength: 3, from: { x: 100, y: 400 }, to: { x: 60, y: 400 } },
      ],
      onComplete,
    });

    // The helper survives the whole beat: it is never hidden, faded or
    // destroyed — it comes back to its own slot (parent AC6).
    const slide = scene.tweens.add.mock.calls[0][0] as { onComplete?: () => void };
    slide.onComplete?.();
    const back = scene.tweens.add.mock.calls[1][0] as { onComplete?: () => void };
    back.onComplete?.();
    expect(helper.destroy).not.toHaveBeenCalled();
    expect(helper.setAlpha).not.toHaveBeenCalled();
    expect(helper).toMatchObject({ x: 100, y: 400, depth: 0 });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('collapses under reduced motion with no travel and no badge (the read-out carries the same information)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const onComplete = vi.fn();
    const helper = makeHelperSprite(100, 400);

    animator.tuckHelpers({
      slotIndex: 1,
      moves: [
        { cardId: 'henry-ii', target: helper as never, strength: 3, from: { x: 100, y: 400 }, to: { x: 220, y: 330 } },
      ],
      onComplete,
    });

    // No travel, no badge: the strengths and the support bonus are shown by
    // the panel's read-out on the same tick (AC6 reduced-motion contract).
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(scene.add.text).not.toHaveBeenCalled();
    expect(helper).toMatchObject({ x: 100, y: 400 });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('completes immediately for a side with no helpers and for reduced motion with no helpers', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();

    animator.tuckHelpers({ slotIndex: 3, moves: [], onComplete });

    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(scene.add.text).not.toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledTimes(1);

    onComplete.mockClear();
    animator.reducedMotion = true;
    animator.tuckHelpers({ slotIndex: 3, moves: [], onComplete });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('keeps the composed tuck beat inside the attack beat, so the per-slot pair budget is untouched (AC9)', () => {
    // The tuck runs in parallel with the attack beat; its fixed total must
    // never stretch past the attack's window or the gated pair timeline grows.
    expect(RISING_HELPER_TUCK_BEAT_DURATION).toBe(
      RISING_HELPER_TUCK_SLIDE_DURATION +
        RISING_HELPER_TUCK_HOLD_DURATION +
        RISING_HELPER_TUCK_RETURN_DURATION,
    );
    expect(RISING_HELPER_TUCK_BEAT_DURATION).toBeLessThanOrEqual(RISING_ATTACK_BEAT_DURATION);
    // And the pair's existing composed beats still fit the budget unchanged.
    expect(pairBeatFits([RISING_ATTACK_BEAT_DURATION, RISING_SPLIT_AND_DISSOLVE_DURATION])).toBe(true);
    // The tuck's own slide → hold → return window fits the same per-slot beat
    // budget a non-final pair is allowed (an exact sum boundary is inclusive).
    expect(pairBeatFits([RISING_HELPER_TUCK_BEAT_DURATION])).toBe(true);
  });

  // ── Multi-card drag fan (RISE-0MVSRUFHX004YPO6, parent AC5) ──

  it('fans the selection out from the pressed card at the shared gap, in hand order', () => {
    // The leader sits at the anchor; its neighbours fan out symmetrically by
    // the gap, so the whole gang stays inside one board-slot cell.
    expect(dragFanOffsets([0, 1, 2], 1)).toEqual([
      { x: -RISING_DRAG_FAN_GAP, y: 0 },
      { x: 0, y: 0 },
      { x: RISING_DRAG_FAN_GAP, y: 0 },
    ]);
    // A gap that keeps the widest hand-cap fan inside a slot cell.
    expect(RISING_DRAG_FAN_GAP).toBeLessThan(RISING_CARD_W / 2);
    expect(dragFanOffsets([2], 2)).toEqual([{ x: 0, y: 0 }]);
  });

  it('carries every selected card with the pointer and returns them on release', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const pressed = makeHelperSprite(500, 620);
    const other = makeHelperSprite(400, 620);
    const members = [
      { target: other as never, from: { x: 400, y: 620 }, offset: { x: -RISING_DRAG_FAN_GAP, y: 0 }, depth: 1 },
      { target: pressed as never, from: { x: 500, y: 620 }, offset: { x: 0, y: 0 }, depth: 2 },
    ];

    animator.beginDragFan(members, { x: 520, y: 600 });
    // Both cards arrived with the gang, raised above the board…
    expect(other).toMatchObject({ x: 520 - RISING_DRAG_FAN_GAP, y: 600 });
    expect(pressed).toMatchObject({ x: 520, y: 600 });
    expect(other.depth).toBeGreaterThan(2);
    expect(pressed.depth).toBeGreaterThan(other.depth);

    // …they follow the pointer as one fan…
    animator.moveDragFan(members, { x: 700, y: 420 });
    expect(other).toMatchObject({ x: 700 - RISING_DRAG_FAN_GAP, y: 420 });
    expect(pressed).toMatchObject({ x: 700, y: 420 });

    // …and release returns each card to its own resting hand position.
    animator.endDragFan(members);
    expect(other).toMatchObject({ x: 400, y: 620, depth: 1 });
    expect(pressed).toMatchObject({ x: 500, y: 620, depth: 2 });
  });

  it('carries and returns a fan under reduced motion exactly as it does otherwise', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const card = makeHelperSprite(100, 620);
    const members = [
      { target: card as never, from: { x: 100, y: 620 }, offset: { x: RISING_DRAG_FAN_GAP, y: 0 }, depth: 0 },
    ];

    animator.beginDragFan(members, { x: 300, y: 400 });
    expect(card).toMatchObject({ x: 300 + RISING_DRAG_FAN_GAP, y: 400 });
    animator.moveDragFan(members, { x: 320, y: 410 });
    expect(card).toMatchObject({ x: 320 + RISING_DRAG_FAN_GAP, y: 410 });
    animator.endDragFan(members);
    expect(card).toMatchObject({ x: 100, y: 620 });
    // Position-only presentation: no tweens are scheduled for the fan.
    expect(scene.tweens.add).not.toHaveBeenCalled();
  });
});
