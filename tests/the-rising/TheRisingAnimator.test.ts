/**
 * Unit tests for TheRisingAnimator (F4, AC5, confirmed loop).
 *
 * The core movement helpers and the audio helpers are mocked so the animator's
 * own contract can be asserted in Node: it forwards reduced-motion, wires the
 * shared SFX keys, and provides a graceful reduced-motion reject path. These
 * are behavioural assertions on the public API, not source greps. The animator
 * carries only the live presentation beats: the deal/placement flights, the
 * face-off reveal pulse, the per-pair attack beat, the progressiveFaceOff
 * cascade and the timeline shift. The legacy end-of-round presentation (death
 * sweep, reveal timeline, VP fly-in, split/dissolve) was deleted with the
 * retired progression mechanic (RISE-0MVPY83CA00335W3).
 *
 * The trailing `discardToPile` block is the discard-animation epic's Slice 1
 * (RISE-0MW3MFGSF004KXK5) contract, flipped from `it.fails` to `it` by Slice 2
 * (RISE-0MW3MG6H30017F24) when the animator beat and the SFX key shipped.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const mocks = vi.hoisted(() => ({
  dealCard: vi.fn((_opts: Record<string, unknown>) => ({ stop: vi.fn() })),
  placeCard: vi.fn((_opts: Record<string, unknown>) => ({ stop: vi.fn() })),
  discardCard: vi.fn((_opts: Record<string, unknown>) => ({ stop: vi.fn() })),
  shakeIllegalMove: vi.fn((_opts: Record<string, unknown>) => undefined),
  popTextOrIcon: vi.fn((_opts: Record<string, unknown>) => Promise.resolve()),
  safePlaySound: vi.fn(),
}));

vi.mock('@ui', () => ({
  dealCard: mocks.dealCard,
  placeCard: mocks.placeCard,
  discardCard: mocks.discardCard,
  shakeIllegalMove: mocks.shakeIllegalMove,
  popTextOrIcon: mocks.popTextOrIcon,
}));

vi.mock('@core-engine', () => ({
  safePlaySound: mocks.safePlaySound,
}));

import {
  RISING_ANIM_DURATION,
  RISING_ATTACK_BEAT_DURATION,
  RISING_ATTACK_LUNGE_FRACTION,
  RISING_ATTACK_LUNGE_DURATION,
  RISING_ATTACK_RETURN_DURATION,
  RISING_ATTACK_SLASH_DURATION,
  RISING_ATTACK_STAGE_GAP,
  RISING_TIMELINE_SHIFT_DURATION,
  RISING_END_ROUND_FINAL_PAIR_BEAT_BUDGET,
  RISING_END_ROUND_PAIR_BEAT_BUDGET,
  RISING_END_ROUND_REVEAL_DURATION,
  RISING_END_ROUND_REVEAL_HOLD,
  RISING_END_ROUND_SLOT_REVEAL_INTERVAL,
  RISING_FLIP_DURATION,
  RISING_DEAL_FLIP_MS,
  RISING_DRAW_DEAL_DURATION,
  RISING_DRAW_FLIP_DURATION,
  RISING_DRAW_SPEED_FACTOR,
  RISING_PLACE_REVEAL_MS,
  TheRisingAnimator,
  RISING_CASCADE_HOLD,
  RISING_CASCADE_STEP_INTERVAL,
  RISING_DRAG_FAN_GAP,
  cascadeReleaseOffset,
  cascadeShiftOffset,
  cascadeStepOffset,
  dragFanOffsets,
  pairBeatFits,
  // ── Face-off duel cadence (RISE-0MWBX02H2005S77V, AC4) ──
  RISING_EXCHANGE_DURATION_FIRST,
  RISING_EXCHANGE_SHRINK_FACTOR,
  RISING_EXCHANGE_DURATION_MIN,
  RISING_EXCHANGE_PAUSE,
  RISING_CRUMBLE_DURATION,
  RISING_THROW_DURATION,
  RISING_DEFEAT_EXIT_MS,
  RISING_THROW_DISTANCE,
  RISING_FACEOFF_STEP_BUDGET,
  RISING_TIE_CLASH_DURATION,
  arenaSequenceFitsBudget,
  RISING_DRAG_FAN_DEPTH,
  duelExchangeDuration,
  duelStepTotal,
  duelStepFitsBudget,
  duelExchangePlan,
  throwOffsetForSide,
  composeArenaRows,
  arenaDuelSequence,
  arenaRowFinalStrength,
} from '../../src/scenes/TheRisingAnimator';
import type {
  ArenaDuelPairsOptions,
  ArenaDuelSequence,
  ArenaDuelStraggler,
  CardExitTarget,
  RisingCardTarget,
} from '../../src/scenes/TheRisingAnimator';
// Namespace import so the Slice-1 discard tests can reach the timing constants
// Slice 2 adds (`RISING_DISCARD_FLIGHT_DURATION` / `RISING_DISCARD_REVEAL_MS`)
// by name without a compile-time reference to symbols that do not exist yet.
import * as discardAnimatorModule from '../../src/scenes/TheRisingAnimator';
import {
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';
// Namespace import so AC4 can pin the animator's no-op branch by injecting a
// non-immediate mechanic at the single read point the gate actually consumes.
import * as progressionModule from '../../src/TheRisingProgression';
import { RISING_CARD_H, RISING_CARD_W, RISING_FACE_OFF_DEPTH, RISING_FACE_OFF_RESULT_DEPTH, RISING_HAND_TURN_DEPTH, THERISING_AUDIO_NAMESPACE, THERISING_SFX_KEYS, THERISING_AUDIO_FILES } from '../../src/scenes/TheRisingConstants';
import {
  captureFaceOffPresentation,
  countPaintedAt,
  faceOffMarkerDepths,
} from './faceOffPresentationCapture';
import { preloadRisingSfx, risingSfxAssetKey } from '../../src/scenes/TheRisingSfx';
import {
  RISING_ARENA_BACKDROP_DEPTH,
  RISING_ARENA_CARD_LIFT_DURATION,
  RISING_ARENA_CARD_RETURN_DURATION,
  RISING_ARENA_CLEAR_FADE_DURATION,
  RISING_ARENA_MAX_FADE_DURATION,
  RISING_ARENA_REVEAL_FADE_DURATION,
  RISING_ARENA_ROW_DEPTH,
  RISING_ARENA_REDUCED_MOTION_TRAVEL_MS,
  RISING_ARENA_STAGE_CLEAR_MS,
  RISING_ARENA_STAGE_REVEAL_MS,
  stageClearFitsBudget,
  stageRevealFitsBudget,
  // ── All-participant attack choreography (RISE-0MXUB0V7M0068KB9) ──
  RISING_ARENA_ADVERSARY_ROW_Y,
  RISING_ARENA_PLAYER_ROW_Y,
  RISING_SUPPORT_ATTACK_LUNGE_DURATION,
  RISING_SUPPORT_ATTACK_HOLD_DURATION,
  RISING_SUPPORT_ATTACK_SLASH_DURATION,
  RISING_SUPPORT_ATTACK_RETURN_DURATION,
  RISING_MAX_ARENA_PARTICIPANTS,
  supportAttackBeatsFitBudget,
} from '../../src/scenes/TheRisingConstants';
import { SoundManager } from '@core-engine/SoundManager';
import {
  THE_RISING_LAYOUT,
  THE_RISING_VIEWPORT,
  createTheRisingLayout,
} from '../../src/scenes/TheRisingLayoutAdapter';
import type {
  FaceOffStackMember,
  ImmediateFaceOffStep,
  SupportBonus,
} from '../../src/TheRisingRules';
import {
  badgeStrengthValue,
  cardBadgeStrength,
  formatStrengthLabel,
  strengthBadgeRepaint,
} from '../../src/scenes/TheRisingCardFace';
import { describeStrength } from '../../src/TheRisingCardTooltip';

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
 * Scoring pop-ups and other painted text expose their content, stable name,
 * depth and destruction as part of the observable contract.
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
    mocks.discardCard.mockClear();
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

  it('addresses the namespace-scoped cache key when no sound manager is wired', () => {
    // A scene whose sound system was never initialised (replay render, or a
    // harness) falls back to the raw Phaser sound API. That fallback must use
    // the key the preload actually cached — the namespace-scoped one — or the
    // fallback goes silent while every other beat plays (RISE-0MWMQAPZO004JMH6).
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;

    animator.rejectPlacement(null, undefined, vi.fn());

    expect(mocks.safePlaySound).toHaveBeenCalledWith(
      scene,
      risingSfxAssetKey(THERISING_SFX_KEYS.ILLEGAL_MOVE),
    );
    expect(mocks.safePlaySound).not.toHaveBeenCalledWith(
      scene,
      THERISING_SFX_KEYS.ILLEGAL_MOVE,
    );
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

    // The lunge lands, then the beat **holds** for the named inter-stage pause
    // before the hit: the two stages read as separate beats instead of one
    // blur (RISE-0MVOHUSQB000BVD6 AC3).
    expect(soundManager.play).not.toHaveBeenCalled();
    expect(scene.add.graphics).not.toHaveBeenCalled();
    expect(scene.time.delayedCall).toHaveBeenCalledWith(
      RISING_ATTACK_STAGE_GAP,
      expect.any(Function),
    );
    const strike = scene.time.delayedCall.mock.calls[0][1] as () => void;
    strike();

    // The hit: the slash/impact plays through the shared SoundManager (never a
    // direct sound play — the no-direct-sound-play lint rule)…
    expect(soundManager.play).toHaveBeenCalledTimes(1);
    expect(soundManager.play).toHaveBeenCalledWith(THERISING_SFX_KEYS.ATTACK_SLASH);

    // …and a stroke is painted across the losing card at the face-off depth,
    // running corner to corner over the shared card geometry.
    expect(scene.add.graphics).toHaveBeenCalledTimes(1);
    const stroke = scene.add.graphics.mock.results[0].value;
    // Above the arena backdrop (30) and row cards (40) so a strike stays
    // visible on the stage (RISE-0MX0HVOMS0079JFA AC2).
    expect(RISING_FACE_OFF_RESULT_DEPTH).toBeGreaterThan(RISING_ARENA_ROW_DEPTH);
    expect(stroke.setDepth).toHaveBeenCalledWith(RISING_FACE_OFF_RESULT_DEPTH);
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

    // The winner withdraws to its rest position after the stroke fades **and**
    // the second inter-stage pause, so slash → withdraw is separately readable.
    const withdraw = scene.tweens.add.mock.calls[2][0] as Record<string, unknown> & {
      onComplete?: () => void;
    };
    expect(withdraw).toMatchObject({
      x: attacker.x,
      y: attacker.y,
      delay: RISING_ATTACK_SLASH_DURATION + RISING_ATTACK_STAGE_GAP,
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
    // The three sub-beats plus their two inter-stage pauses compose the attack
    // beat, which the pacing contract must accept: it shares the per-slot
    // interval with the panel reveal.
    expect(RISING_ATTACK_BEAT_DURATION).toBe(
      RISING_ATTACK_LUNGE_DURATION +
        RISING_ATTACK_STAGE_GAP +
        RISING_ATTACK_SLASH_DURATION +
        RISING_ATTACK_STAGE_GAP +
        RISING_ATTACK_RETURN_DURATION,
    );
    expect(pairBeatFits([RISING_ATTACK_BEAT_DURATION])).toBe(true);
  });
});

// ── Attack beat scheduling (AC1) ────────────────────────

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
    expect(RISING_DEAL_FLIP_MS).toBe(
      RISING_DRAW_DEAL_DURATION + RISING_DRAW_FLIP_DURATION,
    );
  });

  it('runs the player draw animation at 0.5x the previous speed (producer review 2026-12-19)', () => {
    // 0.5x speed is half speed: every player-draw phase takes twice as long,
    // while the shared placement/discard/adversary durations stay put.
    expect(RISING_DRAW_SPEED_FACTOR).toBe(0.5);
    expect(RISING_DRAW_DEAL_DURATION).toBe(RISING_ANIM_DURATION / 0.5);
    expect(RISING_DRAW_FLIP_DURATION).toBe(RISING_FLIP_DURATION / 0.5);
    expect(RISING_DEAL_FLIP_MS).toBe(1280);
    // The previous draw total was 380 + 260 = 640 ms; half speed doubles it.
    expect(RISING_DEAL_FLIP_MS).toBe(
      (RISING_ANIM_DURATION + RISING_FLIP_DURATION) * 2,
    );
    // Shared pacing is untouched (placements, discards, adversary draws).
    expect(RISING_ANIM_DURATION).toBe(380);
    expect(RISING_FLIP_DURATION).toBe(260);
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
    // The player draw animation flies at the half-speed draw duration
    // (producer review 2026-12-19), never the shared placement lead-in.
    expect(opts.duration).toBe(RISING_DRAW_DEAL_DURATION);

    // No flip tween is created until the draw deal duration has elapsed.
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(scene.time.delayedCall).toHaveBeenCalledWith(
      RISING_DRAW_DEAL_DURATION,
      expect.any(Function),
    );
    const startFlip = scene.time.delayedCall.mock.calls[0][1] as () => void;
    startFlip();

    // The reveal beat plays once, at the flip's start (not doubled).
    expect(soundManager.play).toHaveBeenCalledWith(THERISING_SFX_KEYS.SPIRIT_REVEAL);
    // The flip's close tween runs at the half-speed flip duration; its
    // midpoint swaps the face.
    const close = scene.tweens.add.mock.calls[0][0] as {
      duration?: number;
      onComplete?: () => void;
    };
    expect(close.duration).toBe(RISING_DRAW_FLIP_DURATION / 2);
    close.onComplete?.();
    expect(onReveal).toHaveBeenCalledTimes(1);
  });

  it('leaves the non-reveal and adversary deal duration on the shared pacing (AC6)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();

    animator.dealFromMarket({
      target: { x: 0, y: 0 } as never,
      source: { x: 0, y: 0 },
      destination: { x: 100, y: 200 },
      onComplete,
    });
    expect(mocks.dealCard.mock.calls[0][0].duration).toBe(RISING_ANIM_DURATION);
    expect(scene.time.delayedCall).toHaveBeenCalledWith(
      RISING_ANIM_DURATION,
      onComplete,
    );

    scene.time.delayedCall.mockClear();
    animator.dealAdversaryCard({
      target: { x: 0, y: 0 } as never,
      source: { x: 0, y: 0 },
      destination: { x: 100, y: 200 },
    });
    expect(mocks.dealCard.mock.calls[1][0].duration).toBe(RISING_ANIM_DURATION);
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

  it('turns the card over in the hand before any slide, then slides face-up with no landing flip (AC1)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onReveal = vi.fn();
    const onComplete = vi.fn();
    const target = { x: 10, y: 20, scaleX: 1 } as { x: number; y: number; scaleX: number };

    animator.placeAdversaryOnBoard({
      target: target as never,
      destination: { x: 300, y: 400 },
      reveal: true,
      onReveal,
      onComplete,
    });

    // Beat 1 is the in-place turn-over: the close tween exists **before** any
    // placement call, the card has not moved, and the face is still hidden.
    expect(scene.tweens.add).toHaveBeenCalledTimes(1);
    expect(mocks.placeCard).not.toHaveBeenCalled();
    expect(onReveal).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();
    expect(target).toMatchObject({ x: 10, y: 20 });

    // The flip's midpoint swaps the face while the card is still at its
    // captured hand coordinates; the slide has not started yet.
    const close = scene.tweens.add.mock.calls[0][0] as { onComplete?: () => void };
    close.onComplete?.();
    expect(onReveal).toHaveBeenCalledTimes(1);
    expect(target).toMatchObject({ x: 10, y: 20 });
    expect(mocks.placeCard).not.toHaveBeenCalled();
    expect(scene.tweens.add).toHaveBeenCalledTimes(2);

    // Only once the flip completes does the shared placement flight start —
    // the one entry point, at the shared duration and SFX beat.
    const open = scene.tweens.add.mock.calls[1][0] as { onComplete?: () => void };
    open.onComplete?.();
    expect(mocks.placeCard).toHaveBeenCalledTimes(1);
    const opts = mocks.placeCard.mock.calls[0][0] as Record<string, unknown>;
    expect(opts.destX).toBe(300);
    expect(opts.destY).toBe(400);
    expect(opts.duration).toBe(RISING_ANIM_DURATION);
    expect((opts.sfx as Record<string, string>).start).toBe(THERISING_SFX_KEYS.SPIRIT_PLACE);
    // No landing flip: the card arrived face-up, so the flip tween count stays
    // at the two halves of the in-hand turn-over.
    expect(scene.tweens.add).toHaveBeenCalledTimes(2);
    expect(onComplete).not.toHaveBeenCalled();

    // The landing hook fires from the slide's completion.
    expect(scene.time.delayedCall).toHaveBeenCalledWith(
      RISING_ANIM_DURATION,
      expect.any(Function),
    );
    (scene.time.delayedCall.mock.calls[0][1] as () => void)();
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(scene.tweens.add).toHaveBeenCalledTimes(2);
  });

  it('raises the flipping card above the hand band for the presentation and restores it on landing (AC2)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const setDepth = vi.fn();
    const target = { x: 10, y: 20, scaleX: 1, depth: 0, setDepth };

    animator.placeAdversaryOnBoard({
      target: target as never,
      destination: { x: 300, y: 400 },
      reveal: true,
    });

    // Above every hand card (the row band tops out below this) and below the
    // face-off panel — the named band constant, never a bare number.
    expect(RISING_HAND_TURN_DEPTH).toBeGreaterThan(RISING_FACE_OFF_DEPTH - 1);
    expect(RISING_HAND_TURN_DEPTH).toBeLessThan(RISING_FACE_OFF_DEPTH);
    expect(setDepth).toHaveBeenNthCalledWith(1, RISING_HAND_TURN_DEPTH);

    // The flight starts only after the flip; its landing settles the depth back
    // to the card's captured resting value.
    const close = scene.tweens.add.mock.calls[0][0] as { onComplete?: () => void };
    close.onComplete?.();
    const open = scene.tweens.add.mock.calls[1][0] as { onComplete?: () => void };
    open.onComplete?.();
    expect(setDepth).toHaveBeenCalledTimes(1);
    (scene.time.delayedCall.mock.calls[0][1] as () => void)();
    expect(setDepth).toHaveBeenNthCalledWith(2, 0);
  });

  it('never flips a revealed hand (AC3)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const flipSpy = vi.spyOn(animator, 'flipCard');
    const onReveal = vi.fn();

    animator.placeAdversaryOnBoard({
      target: { x: 10, y: 20, scaleX: 1 } as never,
      destination: { x: 300, y: 400 },
      reveal: false,
      onReveal,
    });

    // Plain placement flight only: no card back is forced on, no flip tween is
    // created and the reveal callback never fires.
    expect(flipSpy).toHaveBeenCalledTimes(0);
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(mocks.placeCard).toHaveBeenCalledTimes(1);
    expect(onReveal).not.toHaveBeenCalled();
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

  // ── Contested placement hold anchors (RISE-0MVXBSQS9006OLMS) ──────────
  //
  // The test-first slice of "Show attacking AI cards" (RISE-0MVWW0T34008WTTQ)
  // reuses this entry point for a contested attack, so the later slices need
  // a pinned answer to "when can the settled repaint land?". The placement
  // completion (`onComplete`) is the hold anchor the controller sequences
  // from: a face-down attack lands **and** flips before it settles
  // (`RISING_PLACE_REVEAL_MS`), a revealed attack settles at the shared flight
  // duration (`RISING_ANIM_DURATION`), and neither invents a timing of its own.
  // These are green today: they pin the machinery the contested flight reuses,
  // so the implementation cannot diverge from the player's placement pace.

  it('anchors a face-down contested landing on RISING_PLACE_REVEAL_MS after the turn-over and slide, a revealed one on RISING_ANIM_DURATION (AC4/AC6)', () => {
    // Face-down: the turn-over (flip) and the slide are both required before
    // the placement settles, so the anchor is the flip plus the flight — never
    // the flight alone, and never the flip's end.
    const hiddenScene = makeScene();
    const hiddenAnimator = new TheRisingAnimator(hiddenScene as never, null);
    const hiddenSettled = vi.fn();
    hiddenAnimator.placeAdversaryOnBoard({
      target: { x: 10, y: 20, scaleX: 1 } as never,
      destination: { x: 300, y: 400 },
      reveal: true,
      onComplete: hiddenSettled,
    });
    // The flip runs first: the slide (and its completion timer) has not begun.
    expect(hiddenScene.time.delayedCall).not.toHaveBeenCalled();
    expect(hiddenSettled).not.toHaveBeenCalled();
    const close = hiddenScene.tweens.add.mock.calls[0][0] as { onComplete?: () => void };
    close.onComplete?.();
    expect(hiddenSettled).not.toHaveBeenCalled();
    const open = hiddenScene.tweens.add.mock.calls[1][0] as { onComplete?: () => void };
    open.onComplete?.();
    // The flip is done and the slide has started; the settle still waits for
    // the slide to land.
    expect(hiddenScene.time.delayedCall).toHaveBeenCalledWith(
      RISING_ANIM_DURATION,
      expect.any(Function),
    );
    expect(hiddenSettled).not.toHaveBeenCalled();
    (hiddenScene.time.delayedCall.mock.calls[0][1] as () => void)();
    expect(hiddenSettled).toHaveBeenCalledTimes(1);
    // Both beats are the project's own totals — a contested hold adds no
    // hardcoded millisecond window of its own.
    expect(RISING_PLACE_REVEAL_MS).toBe(RISING_FLIP_DURATION + RISING_ANIM_DURATION);

    // Revealed: the same anchor is the flight itself; there is no flip beat.
    const openScene = makeScene();
    const openAnimator = new TheRisingAnimator(openScene as never, null);
    const openSettled = vi.fn();
    openAnimator.placeAdversaryOnBoard({
      target: { x: 10, y: 20, scaleX: 1 } as never,
      destination: { x: 300, y: 400 },
      reveal: false,
      onComplete: openSettled,
    });
    expect(openScene.time.delayedCall).toHaveBeenCalledWith(
      RISING_ANIM_DURATION,
      expect.any(Function),
    );
    expect(openScene.tweens.add).not.toHaveBeenCalled();
    (openScene.time.delayedCall.mock.calls[0][1] as () => void)();
    expect(openSettled).toHaveBeenCalledTimes(1);
  });

  it('snaps a face-down contested landing reveal-then-settle on the same tick, with no added hold delay (AC4)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const sequence: string[] = [];

    animator.placeAdversaryOnBoard({
      target: { x: 10, y: 20, scaleX: 1 } as never,
      destination: { x: 300, y: 400 },
      reveal: true,
      onReveal: () => sequence.push('reveal'),
      onComplete: () => sequence.push('settle'),
    });

    // No travel, no flip and no delayed beat: a reduced-motion attack adds no
    // hold delay to the round hand-off.
    expect(scene.time.delayedCall).not.toHaveBeenCalled();
    expect(scene.tweens.add).not.toHaveBeenCalled();
    // The face is swapped before the settled board lands, on the same tick.
    expect(sequence).toEqual(['reveal', 'settle']);
  });
});

// ── Placement SFX under reduced motion (RISE-0MVTOOUZC006MT9X)

// The core `placeCard` helper plays no SFX in its reduced-motion branch
// (it snaps instantly). Under reduced motion the animator must play
// the placement beat itself so the "a card was played" signal is never
// lost. Under full motion the beat stays sourced from `placeCard`'n `start`
// SFX so the animator does not double-play it.

describe('placement SFX under reduced motion (RISE-0MVTOOUZC006MT9X)', () => {
  beforeEach(() => {
    mocks.dealCard.mockClear();
    mocks.placeCard.mockClear();
    mocks.shakeIllegalMove.mockClear();
    mocks.popTextOrIcon.mockClear();
    mocks.safePlaySound.mockClear();
  });

  it('plays the placement beat under reduced motion (AC1)', () => {
    const scene = makeScene();
    const soundManager = makeSoundManager();
    const animator = new TheRisingAnimator(scene as never, soundManager);
    animator.reducedMotion = true;
    const onComplete = vi.fn();

    animator.placeOnBoard({
      target: { x: 0, y: 0 } as never,
      destination: { x: 100, y: 200 },
      onComplete,
    });

    // placeCard is called with reduced motion and the placement SFX key.
    expect(mocks.placeCard).toHaveBeenCalledTimes(1);
    expect((mocks.placeCard.mock.calls[0][0] as Record<string, unknown>).reducedMotion).toBe(true);
    expect((mocks.placeCard.mock.calls[0][0] as Record<string, unknown>).sfx).toEqual({
      start: THERISING_SFX_KEYS.SPIRIT_PLACE,
    });
    // The animator plays the placement beat itself.
    expect(soundManager.play).toHaveBeenCalledTimes(1);
    expect(soundManager.play).toHaveBeenCalledWith(THERISING_SFX_KEYS.SPIRIT_PLACE);
    // snap preserved: completion settles on the instant window (50 ms under
    // reduced motion), with no travel or flip tween.
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(scene.time.delayedCall).toHaveBeenCalledWith(50, onComplete);
  });

  it('does not double-play the placement beat under full motion (AC3)', () => {
    const scene = makeScene();
    const soundManager = makeSoundManager();
    const animator = new TheRisingAnimator(scene as never, soundManager);

    animator.placeOnBoard({
      target: { x: 0, y: 0 } as never,
      destination: { x: 100, y: 200 },
    });

    // placeCard is called with full motion and the placement SFX key.
    expect(mocks.placeCard).toHaveBeenCalledTimes(1);
    expect((mocks.placeCard.mock.calls[0][0] as Record<string, unknown>).reducedMotion).toBe(false);
    // The animator does not play any SFX — the beat stays sourced from
    // placeCard's `start` SFX, so there is no double-play.
    expect(soundManager.play).not.toHaveBeenCalled();
  });
});

describe('moment flight (RISE-0MY6NIPGX0072ZSP)', () => {
  beforeEach(() => {
    mocks.placeCard.mockClear();
    mocks.safePlaySound.mockClear();
  });

  it('flies a moment through placeOnBoard at the shared placement pace (full motion)', () => {
    const scene = makeScene();
    const soundManager = makeSoundManager();
    const animator = new TheRisingAnimator(scene as never, soundManager);
    const onComplete = vi.fn();

    animator.placeMomentOnBoard({
      target: { x: 0, y: 0 } as never,
      destination: { x: 100, y: 200 },
      onComplete,
    });

    // The flight is the shared placement helper underneath: one `placeCard`
    // call at the destination, the shared `RISING_ANIM_DURATION` pace and the
    // existing `SPIRIT_PLACE` beat — no new pacing constant, no new audio key.
    expect(mocks.placeCard).toHaveBeenCalledTimes(1);
    const options = mocks.placeCard.mock.calls[0][0] as Record<string, unknown>;
    expect(options.destX).toBe(100);
    expect(options.destY).toBe(200);
    expect(options.duration).toBe(RISING_ANIM_DURATION);
    expect(options.reducedMotion).toBe(false);
    expect(options.sfx).toEqual({ start: THERISING_SFX_KEYS.SPIRIT_PLACE });
    // The animator plays no SFX itself under full motion — the beat stays
    // sourced from placeCard's `start`, so the placement sound plays exactly
    // once.
    expect(soundManager.play).not.toHaveBeenCalled();
    // The landing hook is scheduled from the shared duration (a derived
    // window, never a hardcoded millisecond literal).
    expect(scene.time.delayedCall).toHaveBeenCalledWith(RISING_ANIM_DURATION, onComplete);
  });

  it('delegates to placeOnBoard so both sides share one entry point', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const placeOnBoard = vi.spyOn(animator, 'placeOnBoard');
    const onComplete = vi.fn();

    animator.placeMomentOnBoard({
      target: { x: 5, y: 6 } as never,
      destination: { x: 70, y: 80 },
      onComplete,
    });

    expect(placeOnBoard).toHaveBeenCalledTimes(1);
    expect(placeOnBoard.mock.calls[0][0]).toEqual({
      target: expect.objectContaining({ x: 5, y: 6 }),
      destination: { x: 70, y: 80 },
      onComplete,
    });
  });

  it('snaps under reduced motion with the placement beat played exactly once', () => {
    const scene = makeScene();
    const soundManager = makeSoundManager();
    const animator = new TheRisingAnimator(scene as never, soundManager);
    animator.reducedMotion = true;
    const onComplete = vi.fn();

    animator.placeMomentOnBoard({
      target: { x: 0, y: 0 } as never,
      destination: { x: 100, y: 200 },
      onComplete,
    });

    // Snap first: placeCard runs its reduced-motion branch (no travel tween).
    expect(mocks.placeCard).toHaveBeenCalledTimes(1);
    expect((mocks.placeCard.mock.calls[0][0] as Record<string, unknown>).reducedMotion).toBe(
      true,
    );
    expect(scene.tweens.add).not.toHaveBeenCalled();
    // The placement SFX still plays exactly once (the animator plays it
    // itself because placeCard's reduced-motion branch is silent).
    expect(soundManager.play).toHaveBeenCalledTimes(1);
    expect(soundManager.play).toHaveBeenCalledWith(THERISING_SFX_KEYS.SPIRIT_PLACE);
    // And the rules state still settles: the completion hook fires on the
    // instant snap window, never hanging on a flight.
    expect(scene.time.delayedCall).toHaveBeenCalledWith(50, onComplete);
  });
});


// ── F1: end-of-round pacing constants (RISE-0MVCRFJ34004EHKC, re-paced RISE-0MVCFXSLO003GV6K)

// ── Slowed face-off cadence (RISE-0MVOHUSQB000BVD6, AC1–AC4)

describe('slowed face-off cadence (AC1–AC4)', () => {
  it('separates the fight sub-stages with a ~250 ms pause (AC3)', () => {
    // 250 ms ±50 ms: long enough to read each stage, short enough that the
    // pair does not stall.
    expect(RISING_ATTACK_STAGE_GAP).toBeGreaterThanOrEqual(200);
    expect(RISING_ATTACK_STAGE_GAP).toBeLessThanOrEqual(300);
  });

  it('composes the attack beat from three sub-beats and two pauses (AC3)', () => {
    expect(RISING_ATTACK_BEAT_DURATION).toBe(
      RISING_ATTACK_LUNGE_DURATION +
        RISING_ATTACK_STAGE_GAP +
        RISING_ATTACK_SLASH_DURATION +
        RISING_ATTACK_STAGE_GAP +
        RISING_ATTACK_RETURN_DURATION,
    );
    // Every sub-stage lasts longer than the value it replaced (180/220/220).
    expect(RISING_ATTACK_LUNGE_DURATION).toBeGreaterThan(180);
    expect(RISING_ATTACK_SLASH_DURATION).toBeGreaterThan(220);
    expect(RISING_ATTACK_RETURN_DURATION).toBeGreaterThan(220);
  });

  it('still fits the fight inside its slot budget so pairs never overlap (AC4)', () => {
    expect(pairBeatFits([RISING_ATTACK_BEAT_DURATION])).toBe(true);
    expect(RISING_ATTACK_BEAT_DURATION).toBeLessThanOrEqual(
      RISING_END_ROUND_SLOT_REVEAL_INTERVAL,
    );
  });

  it('extends every surviving macro beat by at least 1.5× and leaves the shared lead-in alone (AC1/AC2)', () => {
    // The pre-re-pace cadence this item doubles: interval 800, reveal 300,
    // hold 700, cascade shift 380.
    expect(RISING_END_ROUND_SLOT_REVEAL_INTERVAL).toBeGreaterThanOrEqual(800 * 1.5);
    expect(RISING_END_ROUND_REVEAL_DURATION).toBeGreaterThanOrEqual(300 * 1.5);
    expect(RISING_END_ROUND_REVEAL_HOLD).toBeGreaterThanOrEqual(700 * 1.5);
    expect(RISING_TIMELINE_SHIFT_DURATION).toBeGreaterThanOrEqual(380 * 1.5);
    // The shared deal/place lead-in is untouched: draws and plays keep their
    // pacing exactly as before.
    expect(RISING_ANIM_DURATION).toBe(380);
  });

  it('roughly doubles the full face-off presentation total (AC1)', () => {
    // The five-slot board is the full presentation: every cascade step plus
    // the shift slide and the read hold, asserted through the derived helper
    // rather than a pinned total constant.
    const fullMotion = cascadeReleaseOffset(5);
    const previous = 5 * 800 + 380 + 700; // 5,080 ms before the re-pace
    expect(fullMotion).toBeGreaterThanOrEqual(9_000);
    expect(fullMotion).toBeLessThanOrEqual(11_500);
    expect(fullMotion / previous).toBeGreaterThan(1.9);
    expect(fullMotion / previous).toBeLessThan(2.4);
  });
});

describe('end-of-round pair beat budget (AC5)', () => {
  it('shares the non-final pair budget with the per-slot reveal interval', () => {
    // The fight must fit inside the same 1,800 ms slot the reveal already owns.
    expect(RISING_END_ROUND_PAIR_BEAT_BUDGET).toBe(RISING_END_ROUND_SLOT_REVEAL_INTERVAL);
  });

  it('lets only the final pair borrow the trailing reveal hold', () => {
    // The final pair may also borrow the read hold that ends the cascade.
    expect(RISING_END_ROUND_FINAL_PAIR_BEAT_BUDGET).toBe(
      RISING_END_ROUND_SLOT_REVEAL_INTERVAL + RISING_END_ROUND_REVEAL_HOLD,
    );
    expect(RISING_END_ROUND_FINAL_PAIR_BEAT_BUDGET).toBeGreaterThan(
      RISING_END_ROUND_PAIR_BEAT_BUDGET,
    );
  });

  it('accepts a pair whose combined beats fit the per-slot budget', () => {
    // A short lunge-plus-slash (with any parallel beat) is comfortably inside
    // the interval; the predicate sums every beat it is given.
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
    expect(
      pairBeatFits([
        RISING_END_ROUND_PAIR_BEAT_BUDGET / 2,
        RISING_END_ROUND_PAIR_BEAT_BUDGET / 2 + 1,
      ]),
    ).toBe(false);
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

// ── Face-off duel cadence (RISE-0MWBX02H2005S77V, AC4) ──────────────
//
// The duel cadence is a named, tested constant: first-exchange duration,
// per-exchange shrink factor with a floor, inter-exchange pause, crumble
// duration, and the contested-step beat budget with an assertion.

describe('face-off duel cadence constants (AC4)', () => {
  it('exports RISING_EXCHANGE_DURATION_FIRST with a documented default (AC1)', () => {
    expect(RISING_EXCHANGE_DURATION_FIRST).toBe(600);
  });

  it('exports RISING_EXCHANGE_SHRINK_FACTOR between 0 and 1 (AC2)', () => {
    expect(RISING_EXCHANGE_SHRINK_FACTOR).toBeGreaterThan(0);
    expect(RISING_EXCHANGE_SHRINK_FACTOR).toBeLessThan(1);
    expect(RISING_EXCHANGE_SHRINK_FACTOR).toBe(0.7);
  });

  it('exports RISING_EXCHANGE_DURATION_MIN as the floor (AC3)', () => {
    expect(RISING_EXCHANGE_DURATION_MIN).toBe(200);
  });

  it('exports RISING_EXCHANGE_PAUSE (AC4)', () => {
    expect(RISING_EXCHANGE_PAUSE).toBe(150);
  });

  it('exports RISING_CRUMBLE_DURATION as the 1.5-second crumple phase (AC5)', () => {
    expect(RISING_CRUMBLE_DURATION).toBe(1500);
  });

  it('exports RISING_THROW_DURATION as the 1-second throw phase (AC1)', () => {
    expect(RISING_THROW_DURATION).toBe(1000);
  });

  it('derives RISING_DEFEAT_EXIT_MS as the two-phase defeat exit total (AC1)', () => {
    expect(RISING_DEFEAT_EXIT_MS).toBe(
      RISING_CRUMBLE_DURATION + RISING_THROW_DURATION,
    );
    expect(RISING_DEFEAT_EXIT_MS).toBe(2500);
  });

  it('derives RISING_THROW_DISTANCE from named values so it always clears the viewport (AC2)', () => {
    // Derived from the canonical viewport height plus one card height — no
    // magic pixel count.
    expect(RISING_THROW_DISTANCE).toBe(THE_RISING_VIEWPORT.height + RISING_CARD_H);
    // The farthest a seated card can be from the edge it is thrown towards is a
    // row anchored at 0.7 × viewport height plus its own half-height, so the
    // throw clears the viewport from every row on both sides.
    const worstCaseTravel = 0.7 * THE_RISING_VIEWPORT.height + RISING_CARD_H / 2;
    expect(RISING_THROW_DISTANCE).toBeGreaterThan(worstCaseTravel);
  });

  it('throws each card away from its own row — player down, adversary up (AC4)', () => {
    // The direction is a pure function of the card's side, so no caller can
    // invent a throw through the board.
    expect(throwOffsetForSide('player')).toBe(RISING_THROW_DISTANCE);
    expect(throwOffsetForSide('adversary')).toBe(-RISING_THROW_DISTANCE);
  });

  it('exports RISING_FACEOFF_STEP_BUDGET as the re-recorded contested-step budget (AC6)', () => {
    expect(RISING_FACEOFF_STEP_BUDGET).toBe(7000);
  });

  describe('duelExchangeDuration', () => {
    it('returns the first exchange duration for index 0', () => {
      expect(duelExchangeDuration(0)).toBe(RISING_EXCHANGE_DURATION_FIRST);
    });

    it('shrinks each subsequent exchange by the shrink factor', () => {
      const first = duelExchangeDuration(0);
      const second = duelExchangeDuration(1);
      // second = first × shrink_factor, floored
      const expected = Math.max(first * RISING_EXCHANGE_SHRINK_FACTOR, RISING_EXCHANGE_DURATION_MIN);
      expect(second).toBe(expected);
      expect(second).toBeLessThan(first);
    });

    it('floors at RISING_EXCHANGE_DURATION_MIN regardless of index', () => {
      const min = RISING_EXCHANGE_DURATION_MIN;
      // At a high enough index, the shrink would bring us below the floor.
      const deep = duelExchangeDuration(20);
      expect(deep).toBe(min);
      // And any index beyond that stays at the floor.
      expect(duelExchangeDuration(30)).toBe(min);
    });

    it('each later exchange is strictly shorter than its predecessor (until floor)', () => {
      // Walk exchanges until we hit the floor.
      let prev = duelExchangeDuration(0);
      for (let i = 1; i < 50; i++) {
        const cur = duelExchangeDuration(i);
        if (cur === RISING_EXCHANGE_DURATION_MIN) {
          // Once at floor, all subsequent stay equal.
          const rest = duelExchangeDuration(i + 1);
          expect(rest).toBe(RISING_EXCHANGE_DURATION_MIN);
          break;
        }
        expect(cur).toBeLessThan(prev);
        prev = cur;
      }
    });
  });

  describe('duelStepTotal', () => {
    it('sums exchanges + pauses + the full defeat exit per removed card', () => {
      // 2 exchanges: 600 + 420 = 1020
      // 1 pause: 150
      // 1 defeat exit: 2,500 (1,500 crumple + 1,000 throw)
      const total = duelStepTotal(2, 1);
      expect(total).toBe(600 + 420 + 150 + RISING_DEFEAT_EXIT_MS);
      expect(total).toBe(600 + 420 + 150 + 2500);
    });

    it('single exchange with no defeat exit', () => {
      expect(duelStepTotal(1, 0)).toBe(600);
    });

    it('single exchange with one defeat exit', () => {
      expect(duelStepTotal(1, 1)).toBe(600 + RISING_DEFEAT_EXIT_MS);
    });

    it('charges the full defeat exit for each removed card', () => {
      expect(duelStepTotal(1, 2)).toBe(600 + 2 * RISING_DEFEAT_EXIT_MS);
      expect(duelStepTotal(1, 2) - duelStepTotal(1, 1)).toBe(RISING_DEFEAT_EXIT_MS);
    });

    it('three exchanges: 600 + 420 + 294 + 2×150 + 2,500', () => {
      const total = duelStepTotal(3, 1);
      // 600 + (600×0.7) + (600×0.49) + 300 + 2,500
      expect(total).toBe(600 + 420 + 294 + 300 + 2500);
    });

    it('four exchanges: none hit the floor yet', () => {
      // 600 + (600×0.7=420) + (600×0.49=294) + (600×0.343=205.8) + 3×150
      // = 600 + 420 + 294 + 205.8 + 450 = 1969.8
      const total = duelStepTotal(4, 0);
      expect(total).toBeCloseTo(1969.8);
    });

    it('zero exchanges returns zero', () => {
      expect(duelStepTotal(0, 0)).toBe(0);
    });
  });

  describe('duelStepFitsBudget (AC7)', () => {
    it('accepts a 2-exchange duel with one defeat exit', () => {
      // 600 + 420 + 150 + 2,500 = 3,670 ≤ 7,000
      expect(duelStepFitsBudget(2, 1)).toBe(true);
    });

    it('accepts a 3-exchange duel with one defeat exit', () => {
      // 600 + 420 + 294 + 300 + 2,500 = 4,114 ≤ 7,000
      expect(duelStepFitsBudget(3, 1)).toBe(true);
    });

    it('accepts a 4-exchange duel with one defeat exit', () => {
      // 600 + 420 + 294 + 205.8 + 450 + 2,500 = 4,469.8 ≤ 7,000
      expect(duelStepFitsBudget(4, 1)).toBe(true);
    });

    it('accepts the representative 1-exchange + 1-exit shape', () => {
      // 600 + 2,500 = 3,100 ≤ 7,000
      expect(duelStepTotal(1, 1)).toBe(600 + 2500);
      expect(duelStepFitsBudget(1, 1)).toBe(true);
    });

    it('accepts the longest shrinking schedule with two defeat exits', () => {
      // The shrinking segment of the cadence is four exchanges (600, 420, 294,
      // 205.8); from the fifth every exchange sits at the 200 ms floor. Four
      // exchanges + three pauses + two 2,500 ms exits = 6,969.8 ≤ 7,000.
      expect(duelStepTotal(4, 2)).toBeCloseTo(6969.8);
      expect(duelStepFitsBudget(4, 2)).toBe(true);
    });

    it('throws when the total exceeds the budget', () => {
      // A very large exchange count will exceed the budget.
      expect(() => duelStepFitsBudget(20, 5)).toThrow(
        /Duel step exceeds budget: \d+(\.\d+)?ms > 7000ms/,
      );
    });

    it('throws for an over-budget shape — one exchange past the shrinking segment with two exits', () => {
      // Five exchanges + four pauses + two 2,500 ms exits = 7,319.8 > 7,000.
      expect(duelStepTotal(5, 2)).toBeCloseTo(7319.8);
      expect(() => duelStepFitsBudget(5, 2)).toThrow(
        /Duel step exceeds budget: 7319\.\d+ms > 7000ms/,
      );
    });

    it('includes constant names in the error message', () => {
      expect(() => duelStepFitsBudget(20, 5)).toThrow(
        /exchanges=20.*crumbleCount=5.*first=600.*shrink=0\.7.*min=200.*pause=150.*crumble=1500.*throw=1000.*exit=2500/,
      );
    });

    it('does not throw for a 5-exchange duel with one exit', () => {
      // 600 + 420 + 294 + 205.8 + 200 + 4×150 + 2,500 = ~4,819.8 ≤ 7,000
      expect(duelStepFitsBudget(5, 1)).toBe(true);
    });

    it('does not throw for a 6-exchange duel with one exit', () => {
      // All after index 3 are floored at 200: 600 + 420 + 294 + 205.8 + 200 + 200 + 5×150 + 2,500 = ~5,019.8
      expect(duelStepFitsBudget(6, 1)).toBe(true);
    });

    it('is idempotent — calling with same params always passes or always throws', () => {
      // Pass case: call twice.
      expect(duelStepFitsBudget(3, 1)).toBe(true);
      expect(duelStepFitsBudget(3, 1)).toBe(true);

      // Fail case: throw each time.
      expect(() => duelStepFitsBudget(20, 5)).toThrow();
      expect(() => duelStepFitsBudget(20, 5)).toThrow();
    });

    it('charges the full two-phase defeat exit per removed card inside the step budget (AC3)', () => {
      // The removed-card exit beat is the named two-phase defeat exit
      // (1,500 ms crumple + 1,000 ms throw), charged in full per removed card.
      expect(RISING_DEFEAT_EXIT_MS).toBeLessThan(RISING_FACEOFF_STEP_BUDGET);
      expect(duelStepTotal(1, 1)).toBeLessThanOrEqual(RISING_FACEOFF_STEP_BUDGET);
      expect(duelStepFitsBudget(1, 1)).toBe(true);
      // Even when both contestants crumble in the same step, the budget holds
      // (600 + 420 + 294 + 2×150 + 2×2,500 = 6,614 ms).
      expect(duelStepTotal(3, 2)).toBe(600 + 420 + 294 + 300 + 2 * 2500);
      expect(duelStepTotal(3, 2)).toBeLessThanOrEqual(RISING_FACEOFF_STEP_BUDGET);
      expect(duelStepFitsBudget(3, 2)).toBe(true);
    });
  });
});

// ── Face-off duel choreography (RISE-0MWBX02H2005S77V, AC3/AC4/AC5/AC6) ──
//
// A decided face-off is presented as a paced duel of shrinking exchanges: the
// attacker lunges and slashes, the defender counter-strikes, both badges
// repaint to their truthful reduced values, a card at zero crumbles, and the
// completion callback fires once the duel resolves. The schedule never exceeds
// the recorded step budget.

describe('duelExchangePlan (AC4/AC5)', () => {
  it('steps the defender down one point per exchange to zero', () => {
    const plan = duelExchangePlan(3, 3, 3, 0);
    expect(plan.map((step) => step.defenderStrength)).toEqual([2, 1, 0]);
  });

  it('leaves the attacker unchanged when no attrition was paid (truthful)', () => {
    const plan = duelExchangePlan(3, 3, 3, 0);
    expect(plan.every((step) => step.attackerStrength === 3)).toBe(true);
  });

  it('spreads the attacker attrition evenly across the exchanges', () => {
    // Attacker starts at 3 and pays 1 attrition across 3 exchanges.
    const plan = duelExchangePlan(3, 2, 3, 0);
    expect(plan).toHaveLength(3);
    expect(plan[plan.length - 1]!.attackerStrength).toBe(2);
    // The attacker never drops below its truthful final value.
    expect(plan.every((step) => step.attackerStrength >= 2)).toBe(true);
  });

  it('makes each later exchange shorter, floored (shrinking cadence)', () => {
    const plan = duelExchangePlan(3, 3, 3, 0);
    expect(plan[0]!.duration).toBe(RISING_EXCHANGE_DURATION_FIRST);
    for (let i = 1; i < plan.length; i += 1) {
      expect(plan[i]!.duration).toBeLessThanOrEqual(plan[i - 1]!.duration);
      expect(plan[i]!.duration).toBeGreaterThanOrEqual(RISING_EXCHANGE_DURATION_MIN);
    }
    expect(plan[0]!.duration).toBeGreaterThan(plan[1]!.duration);
  });

  it('always produces at least one exchange', () => {
    const plan = duelExchangePlan(1, 1, 1, 1);
    expect(plan).toHaveLength(1);
    expect(plan[0]!.attackerStrength).toBe(1);
    expect(plan[0]!.defenderStrength).toBe(1);
  });

  it('lands on exactly the requested final strengths', () => {
    const plan = duelExchangePlan(2, 1, 4, 0);
    const last = plan[plan.length - 1]!;
    expect(last.attackerStrength).toBe(1);
    expect(last.defenderStrength).toBe(0);
  });

  it('never lands a combatant on its final strength before the last exchange (RISE-0MX4X34EN009SCCL)', () => {
    // A mutual wipe's pair (the winner's strength-1 champion wiped by a
    // strength-3 blow) ends both cards on zero. The attacker's attrition must
    // reach zero on the last exchange, so the last clash lands both cards on
    // their recorded final together — never finishing the beat early with the
    // defender still standing at 1.
    const plan = duelExchangePlan(1, 0, 3, 0);
    expect(plan.map((step) => step.defenderStrength)).toEqual([2, 1, 0]);
    expect(plan.map((step) => step.attackerStrength)).toEqual([1, 1, 0]);
  });

  it('stays within the recorded step budget for a decided step', () => {
    const plan = duelExchangePlan(3, 2, 3, 0);
    // One crumble (the defender) and plan.length exchanges must fit.
    expect(() => duelStepFitsBudget(plan.length, 1)).not.toThrow();
  });

  it('plans a 5+ exchange duel with a strictly shrinking cadence floored at the minimum (AC4)', () => {
    // A five-point defender swing (5 → 0) runs five exchanges — the AC4
    // "5+" exchange count alongside the 1- and 3-exchange cases pinned above.
    const plan = duelExchangePlan(5, 5, 5, 0);
    expect(plan).toHaveLength(5);
    expect(plan.map((step) => step.defenderStrength)).toEqual([4, 3, 2, 1, 0]);
    // The attacker paid no attrition: its displayed strength never moves.
    expect(plan.every((step) => step.attackerStrength === 5)).toBe(true);
    // The first exchange is the longest and every later one is strictly
    // shorter until the floor pins the tail: 600 → 420 → 294 → 205.8 → 200.
    expect(plan[0]!.duration).toBe(RISING_EXCHANGE_DURATION_FIRST);
    for (let i = 1; i < plan.length; i += 1) {
      expect(plan[i]!.duration).toBeLessThan(plan[i - 1]!.duration);
    }
    expect(plan[plan.length - 1]!.duration).toBe(RISING_EXCHANGE_DURATION_MIN);
    // The whole five-exchange step plus the defender's crumble still fits the
    // recorded beat budget.
    expect(duelStepFitsBudget(plan.length, 1)).toBe(true);
  });
});

describe('duelExchange (AC3/AC5/AC6)', () => {
  /** Build a duel combatant with a mock sprite. */
  function combatant(
    cardId: string,
    side: 'player' | 'adversary',
    x: number,
    y: number,
    displayedStrength: number,
  ): {
    cardId: string;
    side: 'player' | 'adversary';
    slotIndex: number;
    sprite: { x: number; y: number; setScale: ReturnType<typeof vi.fn> };
    displayedStrength: number;
  } {
    return {
      cardId,
      side,
      slotIndex: 2,
      sprite: { x, y, setScale: vi.fn() },
      displayedStrength,
    };
  }

  it('plays the whole duel and completes after the defender crumbles (AC3/AC6)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, makeSoundManager());
    const onComplete = vi.fn();
    const onStrengthChange = vi.fn();
    const attacker = combatant('winner', 'player', 200, 360, 3);
    const defender = combatant('loser', 'adversary', 200, 230, 3);

    animator.duelExchange({
      attacker: attacker as never,
      defender: defender as never,
      attackerFinalStrength: 3,
      defenderFinalStrength: 0,
      onStrengthChange,
      onComplete,
    });

    // The first exchange's lunge is the first tween; nothing has struck yet.
    expect(scene.tweens.add).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();

    // Drive every scheduled tween/callback to completion by repeatedly firing
    // the most-recent onComplete and delayed calls until the duel completes.
    let guard = 0;
    while (!onComplete.mock.calls.length && guard < 200) {
      guard += 1;
      const calls = scene.tweens.add.mock.calls;
      let fired = false;
      for (let i = calls.length - 1; i >= 0; i -= 1) {
        const candidate = calls[i]?.[0] as
          | { onComplete?: () => void; _fired?: boolean }
          | undefined;
        if (candidate && typeof candidate.onComplete === 'function' && !candidate._fired) {
          candidate._fired = true;
          candidate.onComplete();
          fired = true;
          break;
        }
      }
      if (!fired) {
        // No tween to fire: drain a delayed call (inter-exchange pause).
        const delayed = scene.time.delayedCall.mock.calls;
        const next = delayed.find((call) => !(call as unknown as { _fired?: boolean })._fired);
        if (next) {
          (next as unknown as { _fired?: boolean })._fired = true;
          (next[1] as () => void)();
        } else if (!onComplete.mock.calls.length) {
          // Nothing left to drive but not complete — fail loudly.
          break;
        }
      }
    }

    expect(guard).toBeLessThan(200);
    expect(onComplete).toHaveBeenCalledTimes(1);
    // The defender's badge repainted down to zero on the final exchange.
    expect(onStrengthChange).toHaveBeenCalledWith('loser', 'adversary', 2, 0);
    // The attacker stayed truthful (no attrition): always 3.
    const attackerStrengths = onStrengthChange.mock.calls
      .filter((call) => call[0] === 'winner')
      .map((call) => call[3]);
    expect(attackerStrengths.every((value) => value === 3)).toBe(true);
    // The defender (an adversary card) crumpled, then was thrown **up** clear
    // of the viewport — never through the board — and only then did the beat
    // settle (the completion mock was waited on above).
    expect(defender.sprite.setScale).toHaveBeenCalledWith(0);
    const exitConfigs = scene.tweens.add.mock.calls.map(
      (call) => call[0] as Record<string, unknown>,
    );
    const crumple = exitConfigs.find(
      (config) => config.targets === defender.sprite
        && config.scale === 0
        && config.alpha === 0,
    );
    expect(crumple).toMatchObject({
      duration: RISING_CRUMBLE_DURATION,
      ease: 'Sine.in',
    });
    const throwPhase = exitConfigs.find(
      (config) => config.targets === defender.sprite
        && config.duration === RISING_THROW_DURATION,
    );
    expect(throwPhase).toMatchObject({
      y: defender.sprite.y - RISING_THROW_DISTANCE,
      ease: 'Sine.in',
    });
  });

  it('crumbles both combatants when the exchange destroys them both (a draw)', () => {
    const scene = makeScene();
    const soundManager = makeSoundManager();
    const animator = new TheRisingAnimator(scene as never, soundManager);
    const onComplete = vi.fn();
    const onStrengthChange = vi.fn();
    const attacker = combatant('tied-player', 'player', 200, 360, 3);
    const defender = combatant('tied-adversary', 'adversary', 200, 230, 3);

    animator.duelExchange({
      attacker: attacker as never,
      defender: defender as never,
      attackerFinalStrength: 0,
      defenderFinalStrength: 0,
      mutualDestruction: true,
      onStrengthChange,
      onComplete,
    });

    // A draw is one mutual clash — the attacker's lunge is the first tween and
    // nothing has struck yet.
    expect(scene.tweens.add).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();

    let guard = 0;
    while (!onComplete.mock.calls.length && guard < 200) {
      guard += 1;
      const calls = scene.tweens.add.mock.calls;
      let fired = false;
      for (let i = calls.length - 1; i >= 0; i -= 1) {
        const candidate = calls[i]?.[0] as
          | { onComplete?: () => void; _fired?: boolean }
          | undefined;
        if (candidate && typeof candidate.onComplete === 'function' && !candidate._fired) {
          candidate._fired = true;
          candidate.onComplete();
          fired = true;
          break;
        }
      }
      if (!fired) {
        const delayed = scene.time.delayedCall.mock.calls;
        const next = delayed.find((call) => !(call as unknown as { _fired?: boolean })._fired);
        if (next) {
          (next as unknown as { _fired?: boolean })._fired = true;
          (next[1] as () => void)();
        } else if (!onComplete.mock.calls.length) {
          break;
        }
      }
    }

    expect(guard).toBeLessThan(200);
    expect(onComplete).toHaveBeenCalledTimes(1);
    // Both cards leave: a draw destroys both tied stacks, never just the
    // defender the decided beat would crumble.
    expect(defender.sprite.setScale).toHaveBeenCalledWith(0);
    expect(attacker.sprite.setScale).toHaveBeenCalledWith(0);
    // Each card is thrown away from its **own** row: the player card down, the
    // adversary card up. Directions differ per side even in one clash.
    const throwTweens = scene.tweens.add.mock.calls
      .map((call) => call[0] as Record<string, unknown>)
      .filter((config) => config.duration === RISING_THROW_DURATION);
    const throwFor = (sprite: object): Record<string, unknown> | undefined =>
      throwTweens.find((config) => config.targets === sprite);
    expect(throwFor(attacker.sprite)).toMatchObject({
      y: attacker.sprite.y + RISING_THROW_DISTANCE,
    });
    expect(throwFor(defender.sprite)).toMatchObject({
      y: defender.sprite.y - RISING_THROW_DISTANCE,
    });
    expect(throwTweens).toHaveLength(2);
    // Both badges repaint to their truthful final zero.
    expect(onStrengthChange).toHaveBeenCalledWith('tied-player', 'player', 2, 0);
    expect(onStrengthChange).toHaveBeenCalledWith('tied-adversary', 'adversary', 2, 0);
    // The attack still sounds: a draw is a clash, not a silent fade.
    expect(soundManager.play).toHaveBeenCalledWith(THERISING_SFX_KEYS.ATTACK_SLASH);
  });

  it('paces a draw\'s mutual clash with a decided first exchange and paints it above the stage', () => {
    // AC1/AC3: the tie's one clash is the same length as the first decided
    // exchange, so a draw reads with the same weight rather than as a
    // sub-second flicker.
    expect(RISING_TIE_CLASH_DURATION).toBe(RISING_EXCHANGE_DURATION_FIRST);

    const scene = makeScene();
    // AC2: the shared capture helper measures every staged depth and every
    // tween the step schedules (RISE-0MX0HVOMS0079JFA child RISE-0MX0ONWEH002F399).
    const facts = captureFaceOffPresentation(scene as never);
    const animator = new TheRisingAnimator(scene as never, makeSoundManager());
    const onComplete = vi.fn();
    animator.duelExchange({
      attacker: combatant('tied-player', 'player', 200, 360, 3) as never,
      defender: combatant('tied-adversary', 'adversary', 200, 230, 3) as never,
      attackerFinalStrength: 0,
      defenderFinalStrength: 0,
      mutualDestruction: true,
      onComplete,
    });

    // Drive the mutual clash so the slash strokes (drawn after the lunge) paint.
    let guard = 0;
    while (!onComplete.mock.calls.length && guard < 200) {
      guard += 1;
      const calls = facts.tweens;
      let fired = false;
      for (let i = calls.length - 1; i >= 0; i -= 1) {
        const candidate = calls[i]?.config as
          | { onComplete?: () => void; _fired?: boolean }
          | undefined;
        if (candidate && typeof candidate.onComplete === 'function' && !candidate._fired) {
          candidate._fired = true;
          candidate.onComplete();
          fired = true;
          break;
        }
      }
      if (!fired) break;
    }
    facts.restore();

    // A draw strikes with two visible strokes (the attacker's blow and the
    // defender's counter), each drawn above the arena backdrop and the row
    // cards so the clash is never hidden behind the opaque stage (AC2).
    expect(countPaintedAt(facts, RISING_FACE_OFF_RESULT_DEPTH)).toBeGreaterThanOrEqual(2);
    expect(faceOffMarkerDepths().slash).toBeGreaterThan(faceOffMarkerDepths().backdrop);
    expect(faceOffMarkerDepths().slash).toBeGreaterThan(faceOffMarkerDepths().row);

    // The clash is a real motion beat, not a bare alpha fade: lunge, slash,
    // return and the two card exits are all scheduled inside the beat (AC1).
    expect(facts.tweens.length).toBeGreaterThanOrEqual(5);
    const clashSegment = Math.round(RISING_TIE_CLASH_DURATION * 0.35);
    expect(facts.tweenDurations).toContain(clashSegment);
    expect(facts.tweens.some((tween) => tween.duration === null)).toBe(false);
  });

  it('keeps a strong draw inside the step budget — one mutual clash, not a series', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, makeSoundManager());
    // A 40-strength tie would need 40 shrinking exchanges through
    // `duelExchangePlan` and throw against `RISING_FACEOFF_STEP_BUDGET`; a
    // draw is presented as one mutual clash, so it always fits.
    expect(() =>
      animator.duelExchange({
        attacker: combatant('tied-player', 'player', 200, 360, 40) as never,
        defender: combatant('tied-adversary', 'adversary', 200, 230, 40) as never,
        attackerFinalStrength: 0,
        defenderFinalStrength: 0,
        mutualDestruction: true,
        onComplete: vi.fn(),
      }),
    ).not.toThrow();
  });

  it('snaps the whole duel under reduced motion (AC7)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, makeSoundManager());
    animator.reducedMotion = true;
    const onComplete = vi.fn();
    const onStrengthChange = vi.fn();

    animator.duelExchange({
      attacker: combatant('winner', 'player', 200, 360, 3) as never,
      defender: combatant('loser', 'adversary', 200, 230, 3) as never,
      attackerFinalStrength: 3,
      defenderFinalStrength: 0,
      onStrengthChange,
      onComplete,
    });

    // No travel, no strokes, no crumble: the beat collapses to one tick.
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(scene.add.graphics).not.toHaveBeenCalled();
    expect(onStrengthChange).not.toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('asserts the budget before animating and throws when it cannot fit', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, makeSoundManager());
    // A defender swinging from a huge strength to zero would need many
    // exchanges, exceeding the recorded step budget.
    expect(() =>
      animator.duelExchange({
        attacker: combatant('winner', 'player', 200, 360, 3) as never,
        defender: combatant('loser', 'adversary', 200, 230, 40) as never,
        attackerFinalStrength: 3,
        defenderFinalStrength: 0,
        onComplete: vi.fn(),
      }),
    ).toThrow(/Duel step exceeds budget/);
    // Nothing animated: the assertion fires before any tween.
    expect(scene.tweens.add).not.toHaveBeenCalled();
  });

  /**
   * Drive a duel's scheduled tweens/delays to completion, recording the
   * observable events in the order the choreography fires them.
   *
   * Tweens are fired newest-first (each exchange's return tween completes
   * before its predecessor's), and an inter-exchange pause is drained as the
   * `pause` event. The two-phase defeat exit is identified by its own named
   * durations: `RISING_CRUMBLE_DURATION` records `crumble`, and
   * `RISING_THROW_DURATION` records `throw`; the caller's completion mock
   * swings only after the throw lands. The throw tween is scheduled when the
   * crumple completes, so the driver picks it up on the next pass.
   */
  function driveDuel(
    scene: FakeScene,
    onSettle: ReturnType<typeof vi.fn>,
    onStrengthChange: ReturnType<typeof vi.fn>,
  ): string[] {
    const trace: string[] = [];
    onStrengthChange.mockImplementation(
      (cardId: string, _side: string, _slot: number, strength: number) => {
        trace.push(`repaint:${cardId}:${strength}`);
      },
    );
    let guard = 0;
    while (!onSettle.mock.calls.length && guard < 200) {
      guard += 1;
      const calls = scene.tweens.add.mock.calls;
      let fired = false;
      for (let i = calls.length - 1; i >= 0; i -= 1) {
        const candidate = calls[i]?.[0] as
          | { onComplete?: () => void; _fired?: boolean; duration?: number }
          | undefined;
        if (candidate && typeof candidate.onComplete === 'function' && !candidate._fired) {
          candidate._fired = true;
          if (candidate.duration === RISING_CRUMBLE_DURATION) trace.push('crumble');
          if (candidate.duration === RISING_THROW_DURATION) trace.push('throw');
          candidate.onComplete();
          fired = true;
          break;
        }
      }
      if (!fired) {
        const delayed = scene.time.delayedCall.mock.calls;
        const next = delayed.find((call) => !(call as unknown as { _fired?: boolean })._fired);
        if (next) {
          (next as unknown as { _fired?: boolean })._fired = true;
          trace.push('pause');
          (next[1] as () => void)();
        } else if (!onSettle.mock.calls.length) {
          // Nothing left to drive but not complete — fail loudly.
          break;
        }
      }
    }
    expect(guard).toBeLessThan(200);
    expect(onSettle).toHaveBeenCalledTimes(1);
    trace.push('settle');
    return trace;
  }

  it('fires exchange → badge repaint → pause → next exchange → crumble → settle in order (AC1)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, makeSoundManager());
    const onSettle = vi.fn();
    const onStrengthChange = vi.fn();
    const attacker = combatant('winner', 'player', 200, 360, 3);
    const defender = combatant('loser', 'adversary', 200, 230, 3);

    animator.duelExchange({
      attacker: attacker as never,
      defender: defender as never,
      attackerFinalStrength: 3,
      defenderFinalStrength: 0,
      onStrengthChange,
      onComplete: () => onSettle(),
    });

    const trace = driveDuel(scene, onSettle, onStrengthChange);

    // The defender (3 → 0) trades three exchanges: each repaints both badges
    // truthfully (attacker steady at 3, defender 2 → 1 → 0), a readable pause
    // leads into the next exchange, the zero exchange crumples the defender out
    // and then throws it clear of the viewport, and only then does the beat
    // settle.
    expect(trace).toEqual([
      'repaint:winner:3', 'repaint:loser:2', 'pause',
      'repaint:winner:3', 'repaint:loser:1', 'pause',
      'repaint:winner:3', 'repaint:loser:0',
      'crumble',
      'throw',
      'settle',
    ]);

    // The choreography derives each exchange's motion from the shrinking
    // cadence: the first lunge is 35% of the longest exchange duration, the
    // inter-exchange pauses use the named pause constant, and the two-phase
    // exit uses the named crumple and throw durations.
    const tweenConfigs = scene.tweens.add.mock.calls.map(
      (call) => call[0] as Record<string, unknown>,
    );
    const firstLunge = tweenConfigs[0];
    expect(firstLunge?.duration).toBe(Math.round(duelExchangeDuration(0) * 0.35));
    expect(scene.time.delayedCall.mock.calls.map((call) => call[0])).toEqual([
      RISING_EXCHANGE_PAUSE,
      RISING_EXCHANGE_PAUSE,
    ]);
    const crumble = tweenConfigs.find((config) => config.duration === RISING_CRUMBLE_DURATION);
    expect(crumble).toBeTruthy();
    const throwPhase = tweenConfigs.find((config) => config.duration === RISING_THROW_DURATION);
    expect(throwPhase).toBeTruthy();
    // The defeated defender is an adversary card: it is thrown up, clear of the
    // viewport, from the seat it fought on.
    expect(throwPhase).toMatchObject({
      targets: defender.sprite,
      y: defender.sprite.y - RISING_THROW_DISTANCE,
    });
  });

  it('runs a single exchange straight to crumble and settle with no pause (AC1/AC4)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, makeSoundManager());
    const onSettle = vi.fn();
    const onStrengthChange = vi.fn();
    const attacker = combatant('winner', 'player', 200, 360, 1);
    const defender = combatant('loser', 'adversary', 200, 230, 1);

    animator.duelExchange({
      attacker: attacker as never,
      defender: defender as never,
      attackerFinalStrength: 1,
      defenderFinalStrength: 0,
      onStrengthChange,
      onComplete: () => onSettle(),
    });

    const trace = driveDuel(scene, onSettle, onStrengthChange);
    // One exchange: the truthful repaints, then the defender at zero crumples,
    // is thrown clear, and only then does the beat settle — no pause (there is
    // no next exchange to separate).
    expect(trace).toEqual([
      'repaint:winner:1', 'repaint:loser:0',
      'crumble',
      'throw',
      'settle',
    ]);
    expect(scene.time.delayedCall).not.toHaveBeenCalled();
    const tweenConfigs = scene.tweens.add.mock.calls.map(
      (call) => call[0] as Record<string, unknown>,
    );
    // The single exchange uses the longest (first) cadence duration.
    expect(tweenConfigs[0]?.duration).toBe(Math.round(duelExchangeDuration(0) * 0.35));
  });
});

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

    // The shift slide itself is scheduled on the commit tick (the controller
    // calls `shiftTimelineCards` when it settles the cascade, before the step
    // beats), so `cascadeShiftOffset` only sizes the gate release: it lands
    // after the last step's beat plus the slide duration and the read hold.
    expect(cascadeShiftOffset(1)).toBe(RISING_CASCADE_STEP_INTERVAL);
    expect(cascadeShiftOffset(2)).toBe(2 * RISING_CASCADE_STEP_INTERVAL);
    expect(cascadeReleaseOffset(2)).toBe(
      cascadeShiftOffset(2) + RISING_TIMELINE_SHIFT_DURATION + RISING_CASCADE_HOLD,
    );
    expect(cascadeReleaseOffset(0)).toBe(
      cascadeShiftOffset(1) + RISING_TIMELINE_SHIFT_DURATION + RISING_CASCADE_HOLD,
    );
  });


  it('slides every surviving card from its pre-shift to its post-shift spot (single-slot case)', () => {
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
    // post-shift spot over the cascade's own (slower) shift beat.
    expect(first).toMatchObject({ x: 0, y: 300 });
    expect(second).toMatchObject({ x: 100, y: 300 });
    expect(scene.tweens.add).toHaveBeenCalledTimes(2);
    const move = scene.tweens.add.mock.calls[0][0] as Record<string, unknown> & {
      onComplete?: () => void;
    };
    expect(move).toMatchObject({ x: 100, y: 300, duration: RISING_TIMELINE_SHIFT_DURATION });
    // A slot-0 shift carries no fan rotation, so the tween leaves the card's
    // rotation alone (the staging preview's rotation support is opt-in).
    expect(move).not.toHaveProperty('rotation');
    // The completion fires once every card has landed.
    [...scene.tweens.add.mock.calls].forEach(([options]) => {
      (options as { onComplete?: () => void }).onComplete?.();
    });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('slides a card across a multi-slot leading gap in one movement (RISE-0MW0VSK2Z0082YMF)', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();
    // The card already rests at slot 0 (x = 0); its pre-shift slot was slot 3.
    const card = { x: 0, y: 300 };

    animator.shiftTimelineCards(
      [{ target: card as never, from: { x: 300, y: 300 }, to: { x: 0, y: 300 } }],
      onComplete,
    );

    // The animator is distance-agnostic: it applies the whole travel the caller
    // gives it, so a three-slot compaction is one movement, not three.
    expect(card).toMatchObject({ x: 300, y: 300 });
    expect(scene.tweens.add).toHaveBeenCalledTimes(1);
    const move = scene.tweens.add.mock.calls[0][0] as Record<string, unknown> & {
      onComplete?: () => void;
    };
    expect(move).toMatchObject({ x: 0, y: 300, duration: RISING_TIMELINE_SHIFT_DURATION });
    move.onComplete?.();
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

  it('slides every surviving card under instantFaceOff as under progressiveFaceOff (AC3 parity)', () => {
    setProgressionMechanicOverride('instantFaceOff');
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
    // post-shift spot over the shift beat — the identical slide the shipped
    // mechanic gets.
    expect(first).toMatchObject({ x: 0, y: 300 });
    expect(second).toMatchObject({ x: 100, y: 300 });
    expect(scene.tweens.add).toHaveBeenCalledTimes(2);
    const move = scene.tweens.add.mock.calls[0][0] as Record<string, unknown> & {
      onComplete?: () => void;
    };
    expect(move).toMatchObject({ x: 100, y: 300, duration: RISING_TIMELINE_SHIFT_DURATION });
    // The completion fires once every card has landed.
    [...scene.tweens.add.mock.calls].forEach(([options]) => {
      (options as { onComplete?: () => void }).onComplete?.();
    });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('snaps the shift under reduced motion under instantFaceOff with no travel (AC3)', () => {
    setProgressionMechanicOverride('instantFaceOff');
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

  it('completes immediately for an empty move list under instantFaceOff (AC3)', () => {
    setProgressionMechanicOverride('instantFaceOff');
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();

    animator.shiftTimelineCards([], onComplete);

    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});

// ── Reduced-motion support staging preview (RISE-0MXUB0VTY000H4T8) ──
//
// The confirmation gate stages every contributing supporter at the contested
// slot through `stageSupportPreview` / `returnSupportPreview`. Under reduced
// motion the shared `slideTimelineCards` helper snaps the same participant set
// to the same seats with no tween, and the return path snaps every card back to
// its captured home layout — so no staging or cancellation information depends
// on motion.
describe('reduced-motion support staging preview (RISE-0MXUB0VTY000H4T8)', () => {
  const PARTICIPANTS: ReadonlyArray<{ key: string; x: number; y: number }> = [
    { key: 'player:diarmait-mac-murchada', x: 110, y: 430 },
    { key: 'player:aoife-mac-murrough', x: 130, y: 430 },
    { key: 'player:richard-de-clare-strongbow', x: 310, y: 430 },
    { key: 'player:ruaidri-ua-conchobair', x: 330, y: 430 },
    { key: 'adversary:henry-ii', x: 110, y: 250 },
    { key: 'adversary:william-marshal', x: 130, y: 250 },
    { key: 'adversary:william-de-burgh', x: 310, y: 250 },
  ];
  const DESTINATIONS = PARTICIPANTS.map((_participant, index) => ({
    x: 500 + (index - (PARTICIPANTS.length - 1) / 2) * 18,
    y: index < 4 ? 470 : 210,
  }));

  it('AC2 — snaps the same staged participant set as the animated path and returns every card to its home layout', () => {
    // The animated path schedules one slide per supporting participant to its
    // contested-slot fan seat.
    const animatedScene = makeScene();
    const animated = new TheRisingAnimator(animatedScene as never, null);
    const animatedTargets = PARTICIPANTS.map((participant) => ({
      x: participant.x,
      y: participant.y,
    }));
    const animatedMoves = PARTICIPANTS.map((participant, index) => ({
      target: animatedTargets[index] as never,
      from: { x: participant.x, y: participant.y },
      to: DESTINATIONS[index]!,
    }));
    animated.stageSupportPreview(animatedMoves);

    expect(animatedScene.tweens.add).toHaveBeenCalledTimes(PARTICIPANTS.length);
    const animatedDestinations = new Map<string, { x: number; y: number }>();
    for (const [options] of animatedScene.tweens.add.mock.calls) {
      const config = options as { targets?: unknown; x?: number; y?: number };
      const index = animatedTargets.indexOf(
        config.targets as { x: number; y: number },
      );
      expect(index).toBeGreaterThanOrEqual(0);
      animatedDestinations.set(PARTICIPANTS[index]!.key, {
        x: config.x!,
        y: config.y!,
      });
    }
    expect([...animatedDestinations.keys()].sort()).toEqual(
      PARTICIPANTS.map((participant) => participant.key).sort(),
    );
    PARTICIPANTS.forEach((participant, index) => {
      expect(animatedDestinations.get(participant.key)).toEqual(DESTINATIONS[index]!);
    });

    // Under reduced motion the same participant set snaps to those same seats
    // with no tween and no timer.
    const reducedScene = makeScene();
    const reduced = new TheRisingAnimator(reducedScene as never, null);
    reduced.reducedMotion = true;
    const reducedTargets = PARTICIPANTS.map((participant) => ({
      x: participant.x,
      y: participant.y,
    }));
    const reducedMoves = PARTICIPANTS.map((participant, index) => ({
      target: reducedTargets[index] as never,
      from: { x: participant.x, y: participant.y },
      to: DESTINATIONS[index]!,
    }));
    reduced.stageSupportPreview(reducedMoves);

    expect(reducedScene.tweens.add).not.toHaveBeenCalled();
    expect(reducedScene.time.delayedCall).not.toHaveBeenCalled();
    const reducedStaged = new Map<string, { x: number; y: number }>();
    PARTICIPANTS.forEach((participant, index) => {
      const target = reducedTargets[index]!;
      reducedStaged.set(participant.key, { x: target.x, y: target.y });
      expect(target).toMatchObject(DESTINATIONS[index]!);
    });
    expect(reducedStaged).toEqual(animatedDestinations);

    // The return path (the controller passes the reverse moves) restores the
    // exact home layout synchronously, with no tween.
    const returnMoves = reducedMoves.map((move) => ({
      target: move.target,
      from: move.to,
      to: move.from,
    }));
    const onComplete = vi.fn();
    reduced.returnSupportPreview(returnMoves, onComplete);

    expect(reducedScene.tweens.add).not.toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledTimes(1);
    PARTICIPANTS.forEach((participant, index) => {
      expect(reducedTargets[index]!).toMatchObject({
        x: participant.x,
        y: participant.y,
      });
    });

    // The animated return targets the same home layout, so neither path loses
    // a participant or returns one to a different seat.
    const animatedReturnScene = makeScene();
    const animatedReturn = new TheRisingAnimator(animatedReturnScene as never, null);
    const animatedReturnTargets = DESTINATIONS.map((destination) => ({
      x: destination.x,
      y: destination.y,
    }));
    const animatedReturnMoves = PARTICIPANTS.map((participant, index) => ({
      target: animatedReturnTargets[index] as never,
      from: DESTINATIONS[index]!,
      to: { x: participant.x, y: participant.y },
    }));
    animatedReturn.returnSupportPreview(animatedReturnMoves);
    expect(animatedReturnScene.tweens.add).toHaveBeenCalledTimes(PARTICIPANTS.length);
    for (const [options] of animatedReturnScene.tweens.add.mock.calls) {
      const config = options as { targets?: unknown; x?: number; y?: number };
      const index = animatedReturnTargets.indexOf(
        config.targets as { x: number; y: number },
      );
      expect(index).toBeGreaterThanOrEqual(0);
      expect({ x: config.x, y: config.y }).toEqual({
        x: PARTICIPANTS[index]!.x,
        y: PARTICIPANTS[index]!.y,
      });
    }
  });

  it('AC3 — returnSupportPreview with no staged cards still completes in full motion, releasing the gate', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();
    animator.returnSupportPreview([], onComplete);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(scene.tweens.add).not.toHaveBeenCalled();
  });

  it('AC4 — stageSupportPreview reports completion once every staged card has landed (RISE-0MY6R2TXW000ALCD)', () => {
    // Animated path: completion waits until every slide tween has completed.
    const animatedScene = makeScene();
    const animated = new TheRisingAnimator(animatedScene as never, null);
    const animatedTargets = PARTICIPANTS.map((participant) => ({
      x: participant.x,
      y: participant.y,
    }));
    const animatedMoves = PARTICIPANTS.map((participant, index) => ({
      target: animatedTargets[index] as never,
      from: { x: participant.x, y: participant.y },
      to: DESTINATIONS[index]!,
    }));
    const animatedComplete = vi.fn();
    animated.stageSupportPreview(animatedMoves, animatedComplete);

    expect(animatedComplete).not.toHaveBeenCalled();
    const tweenConfigs = animatedScene.tweens.add.mock.calls.map(
      ([options]) => options as { onComplete?: () => void },
    );
    expect(tweenConfigs).toHaveLength(PARTICIPANTS.length);
    tweenConfigs.forEach((config) => config.onComplete?.());
    expect(animatedComplete).toHaveBeenCalledTimes(1);

    // Reduced motion: the snap is synchronous, so completion fires at once.
    const reducedScene = makeScene();
    const reduced = new TheRisingAnimator(reducedScene as never, null);
    reduced.reducedMotion = true;
    const reducedTargets = PARTICIPANTS.map((participant) => ({
      x: participant.x,
      y: participant.y,
    }));
    const reducedMoves = PARTICIPANTS.map((participant, index) => ({
      target: reducedTargets[index] as never,
      from: { x: participant.x, y: participant.y },
      to: DESTINATIONS[index]!,
    }));
    const reducedComplete = vi.fn();
    reduced.stageSupportPreview(reducedMoves, reducedComplete);
    expect(reducedScene.tweens.add).not.toHaveBeenCalled();
    expect(reducedComplete).toHaveBeenCalledTimes(1);

    // Empty move list: completes immediately so the gate can never hang.
    const emptyComplete = vi.fn();
    reduced.stageSupportPreview([], emptyComplete);
    expect(emptyComplete).toHaveBeenCalledTimes(1);
  });

  it('AC1 — a staged card carries the fan rotation and raised depth, and the return restores the resting pose', () => {
    type StagedTarget = {
      x: number;
      y: number;
      rotation: number;
      depth: number;
      setDepth: (value: number) => void;
    };
    const makeTarget = (x: number, y: number, rotation: number): StagedTarget => ({
      x,
      y,
      rotation,
      depth: 0,
      setDepth(value: number) {
        this.depth = value;
      },
    });

    // Animated staging: the card is raised above the board (depth applied at
    // the start) and its rotation tweens to the fan's tilt.
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const target = makeTarget(110, 430, 0.3);
    animator.stageSupportPreview([
      {
        target: target as never,
        from: { x: 110, y: 430 },
        to: { x: 600, y: 465 },
        fromRotation: 0.3,
        toRotation: 0.12,
        fromDepth: 0,
        toDepth: 2.02,
      },
    ]);
    expect(target.depth).toBe(2.02);
    const [options] = scene.tweens.add.mock.calls[0]!;
    expect(options).toMatchObject({ x: 600, y: 465, rotation: 0.12 });

    // Reduced motion: the same staged pose snaps on the same tick with no tween.
    const reducedScene = makeScene();
    const reduced = new TheRisingAnimator(reducedScene as never, null);
    reduced.reducedMotion = true;
    const snapped = makeTarget(110, 430, 0.3);
    reduced.stageSupportPreview([
      {
        target: snapped as never,
        from: { x: 110, y: 430 },
        to: { x: 600, y: 465 },
        fromRotation: 0.3,
        toRotation: 0.12,
        fromDepth: 0,
        toDepth: 2.02,
      },
    ]);
    expect(reducedScene.tweens.add).not.toHaveBeenCalled();
    expect(snapped).toMatchObject({
      x: 600,
      y: 465,
      rotation: 0.12,
      depth: 2.02,
    });

    // The return move swaps the ends, so the resting rotation and depth return
    // exactly and the tween retraces them.
    const returnScene = makeScene();
    const returning = new TheRisingAnimator(returnScene as never, null);
    const home = makeTarget(110, 430, 0.3);
    home.depth = 2.02;
    returning.returnSupportPreview([
      {
        target: home as never,
        from: { x: 600, y: 465 },
        to: { x: 110, y: 430 },
        fromRotation: 0.12,
        toRotation: 0.3,
        fromDepth: 2.02,
        toDepth: 0,
      },
    ]);
    expect(home.depth).toBe(0);
    const [returnOptions] = returnScene.tweens.add.mock.calls[0]!;
    expect(returnOptions).toMatchObject({ x: 110, y: 430, rotation: 0.3 });
  });
});

// ── Non-immediate mechanic gates (RISE-0MVS96P6U005WXSM AC4) ──
//
// The clock mechanic is retired (RISE-0MVPY83CA00335W3), so no shipped value
// can reach the animator's no-op branch through the build resolver — the
// predicate unit tests pin that membership structurally. AC4 additionally
// pins the animator-level contract for a future or legacy non-immediate
// value: both cascade methods must stay no-ops, receive no new behaviour, and
// never stall a caller's sequencing. The stand-in is injected at
// `getProgressionMechanic` (the single read point the gate consumes), with
// the same generic name the predicate tests use so no literal of the retired
// mechanic appears.

describe('non-immediate mechanic gates stay no-ops (RISE-0MVS96P6U005WXSM AC4)', () => {
  const legacyMechanic = 'legacyMechanic';

  afterEach(() => {
    vi.restoreAllMocks();
    resetProgressionMechanicOverride();
  });


  it('shiftTimelineCards is a no-op under a non-immediate mechanic and still completes synchronously', () => {
    vi.spyOn(progressionModule, 'getProgressionMechanic').mockReturnValue(
      legacyMechanic as never,
    );
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();
    const card = { x: 100, y: 300 };

    animator.shiftTimelineCards(
      [{ target: card as never, from: { x: 0, y: 300 }, to: { x: 200, y: 300 } }],
      onComplete,
    );

    // No slide: the card is neither placed back at its pre-shift spot nor
    // tweened to its post-shift spot — the board is untouched...
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(card).toMatchObject({ x: 100, y: 300 });
    // ...and the completion fires synchronously.
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});

// ── Multi-card drag fan (RISE-0MVSRUFHX004YPO6, parent AC5) ──

describe('multi-card drag fan (RISE-0MVSRUFHX004YPO6, parent AC5)', () => {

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

// ── No-battle moment sweep beat (RISE-0MX0J5U5Y001ZI8G AC2) ──
//
// The sweep presents a moment leaving its slot for its owner's discard pile.
// It reuses the discard flight idiom (face-up, no reveal flip) through the
// animator's own sweep entry point, snapping under reduced motion.

interface SweepMomentOptions {
  readonly target: object;
  readonly source: { x: number; y: number };
  readonly destination: { x: number; y: number };
  readonly depth: number;
  readonly destroyAfter?: boolean;
  readonly onComplete?: () => void;
}

interface SweepMomentAnimatorApi {
  sweepMomentFromSlot(options: SweepMomentOptions): unknown;
}

describe('sweepMomentFromSlot (no-battle moment sweep RISE-0MX0J5U5Y001ZI8G AC2)', () => {
  beforeEach(() => {
    mocks.discardCard.mockClear();
    mocks.safePlaySound.mockClear();
  });

  it('flies the swept moment face-up to its owner’s discard pile with no reveal flip', () => {
    const scene = makeScene();
    const soundManager = makeSoundManager();
    const animator = new TheRisingAnimator(scene as never, soundManager);
    const onComplete = vi.fn();

    (animator as unknown as SweepMomentAnimatorApi).sweepMomentFromSlot({
      target: {} as never,
      source: { x: 10, y: 20 },
      destination: { x: 100, y: 200 },
      depth: 60,
      onComplete,
    });

    expect(mocks.discardCard).toHaveBeenCalledTimes(1);
    const options = mocks.discardCard.mock.calls[0][0] as Record<string, unknown>;
    expect(options.destX).toBe(100);
    expect(options.destY).toBe(200);
    expect(options.destroyAfter).toBe(true);
    expect(options.reveal).toBeUndefined();
    expect(scene.time.delayedCall).toHaveBeenCalledWith(
      DISCARD_CONSTANTS.RISING_DISCARD_FLIGHT_DURATION,
      onComplete,
    );
  });

  it('snaps the sweep under reduced motion and still settles', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const onComplete = vi.fn();

    (animator as unknown as SweepMomentAnimatorApi).sweepMomentFromSlot({
      target: {} as never,
      source: { x: 10, y: 20 },
      destination: { x: 100, y: 200 },
      depth: 60,
      onComplete,
    });

    expect(mocks.discardCard.mock.calls[0][0].reducedMotion).toBe(true);
    expect(scene.time.delayedCall).toHaveBeenCalledWith(50, onComplete);
  });
});

// ── Discard flight contract (parent RISE-0MW18M9NJ0094BUY AC1–AC4) ──
//
// Test slice RISE-0MW3MFGSF004KXK5: the discard-animation epic's Slice 1 wrote
// this contract **before** the implementation existed (every spec marked
// `it.fails` — the repo's test-first convention, RISE-0MV5QQZDD00112QN). Slice 2
// (RISE-0MW3MG6H30017F24) shipped the `discardToPile` entry point, the
// `RISING_DISCARD_FLIGHT_DURATION` / `RISING_DISCARD_REVEAL_MS` timing constants
// and `THERISING_SFX_KEYS.SPIRIT_DISCARD`, so the specs below are now plain `it`
// and pin the shipped behaviour. The remaining `it.fails` specs in the browser
// suite belong to the still-open controller wiring slices (RISE-0MW3MGTLS004TFFE,
// RISE-0MW3MIO0F003BLPL, RISE-0MW3MIV5U0031FK9).
//
// The contract pinned here, from the parent ACs:
//
// - `discardToPile` performs the flight with the shared core `discardCard`
//   helper (`destX`/`destY` destination path, a flight depth above the hand
//   and board, `destroyAfter: false` — the pile sprite is reused), passing
//   `soundManager` + `sfx` so the discard is audible (AC1/AC3);
// - the adversary discard requests a reveal-on-landing flip (face-down →
//   face-up) while the player discard forces no flip; a revealed adversary
//   hand (dev toggle) is never given a back overlay (AC2);
// - under reduced motion no tween is created but the SFX still plays, and
//   both paths play exactly one discard SFX per discard (AC3);
// - the flight duration constant and its derived total are exported for
//   tests, and the flight fits the per-slot beat budget the way
//   `pairBeatFits` asserts today (AC4).

/** The `discardToPile` entry point Slice 2 adds to `TheRisingAnimator` (parent AC1/AC3/AC7). */
interface DiscardToPileOptions {
  /** The card display object to animate (the flying hand/board sprite). */
  readonly target: object;
  /** Where the flight starts: the card's captured hand/board position. */
  readonly source: { x: number; y: number };
  /** Where the flight lands: `layout.discard.center` / `layout.adversaryDiscard.center`. */
  readonly destination: { x: number; y: number };
  /** Flight depth, above the hand row and the board cards. */
  readonly depth: number;
  /**
   * When false/absent the flying sprite survives the landing so the pile view
   * reuses it (the direct-discard flight); when true the sprite is destroyed
   * on landing (`instantFaceOff` disposals, parent AC7).
   */
  readonly destroyAfter?: boolean;
  /**
   * When true the card flies face-down and flips face-up on landing (the
   * adversary's public discard). When false/absent no flip is forced (the
   * player's face-up pile, or a dev-revealed adversary hand).
   */
  readonly reveal?: boolean;
  /** Called at the landing flip's midpoint so the caller can swap the visible face. */
  readonly onReveal?: () => void;
  /** Called once the flight (and any landing reveal) completes. */
  readonly onComplete?: () => void;
}

interface DiscardAnimatorApi {
  discardToPile(options: DiscardToPileOptions): unknown;
}

/** The animator as Slice 2's `discardToPile`-bearing type (the method does not exist yet). */
function asDiscardAnimator(animator: TheRisingAnimator): DiscardAnimatorApi {
  return animator as unknown as DiscardAnimatorApi;
}

/**
 * `THERISING_SFX_KEYS.SPIRIT_DISCARD`, reached through the loose record shape so
 * the key-pin stays a plain value assertion (Slice 2 shipped `sfx-card-discard`).
 */
const SPIRIT_DISCARD_REF = (THERISING_SFX_KEYS as unknown as Readonly<Record<string, string>>).SPIRIT_DISCARD;

/** The timing constants Slice 2 exports from the animator module (parent AC4). */
const DISCARD_CONSTANTS = discardAnimatorModule as unknown as {
  RISING_DISCARD_FLIGHT_DURATION: number;
  RISING_DISCARD_REVEAL_MS: number;
};

describe('discardToPile (parent AC1–AC4, test slice RISE-0MW3MFGSF004KXK5)', () => {
  // The helper mocks are module-scoped and this describe has no shared
  // `beforeEach`, so each spec clears the mocks it counts — a sibling's flight
  // must never leak into these per-spec call counts.
  beforeEach(() => {
    mocks.discardCard.mockClear();
    mocks.safePlaySound.mockClear();
  });

  it('flies the player discard to the player pile centre with the discard SFX and no forced flip (AC1/AC2)', () => {
    const scene = makeScene();
    const soundManager = makeSoundManager();
    const animator = new TheRisingAnimator(scene as never, soundManager);
    const flipSpy = vi.spyOn(animator, 'flipCard');
    const onComplete = vi.fn();

    asDiscardAnimator(animator).discardToPile({
      target: {} as never,
      source: { x: 10, y: 20 },
      destination: { x: 100, y: 200 }, // layout.discard.center
      depth: 60,
      destroyAfter: false,
      onComplete,
    });

    // The flight goes through the shared core helper: the destination is the
    // player pile centre, the depth is above the hand/board overlays, the pile
    // sprite survives the landing, and the sound manager + discard SFX are
    // wired so the discard is audible (AC1/AC3).
    expect(mocks.discardCard).toHaveBeenCalledTimes(1);
    const options = mocks.discardCard.mock.calls[0][0] as Record<string, unknown>;
    expect(options.destX).toBe(100);
    expect(options.destY).toBe(200);
    expect(options.depth).toBeGreaterThan(RISING_FACE_OFF_DEPTH);
    expect(options.destroyAfter).toBe(false);
    expect(options.soundManager).toBe(soundManager);
    expect((options.sfx as Record<string, string>).start).toBe(SPIRIT_DISCARD_REF);

    // The player's pile is face-up public information: no landing flip is
    // forced, not even after the flight completes (AC2).
    expect(flipSpy).not.toHaveBeenCalled();
    // The completion waits for the flight (the settled repaint never snaps the
    // card onto the pile mid-flight).
    expect(scene.time.delayedCall).toHaveBeenCalledWith(
      DISCARD_CONSTANTS.RISING_DISCARD_FLIGHT_DURATION,
      onComplete,
    );
    (scene.time.delayedCall.mock.calls[0][1] as () => void)();
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(flipSpy).not.toHaveBeenCalled();
  });

  it('flies the adversary discard to the adversary pile centre and flips it face-up on landing (AC1/AC2)', () => {
    const scene = makeScene();
    const soundManager = makeSoundManager();
    const animator = new TheRisingAnimator(scene as never, soundManager);
    const flipSpy = vi.spyOn(animator, 'flipCard');
    const onReveal = vi.fn();
    const onComplete = vi.fn();
    const target = {} as never;

    asDiscardAnimator(animator).discardToPile({
      target,
      source: { x: 30, y: 40 },
      destination: { x: 300, y: 400 }, // layout.adversaryDiscard.center
      depth: 60,
      reveal: true,
      onReveal,
      onComplete,
    });

    // The destination is the adversary pile centre with the same audible
    // wiring (AC1).
    expect(mocks.discardCard).toHaveBeenCalledTimes(1);
    const options = mocks.discardCard.mock.calls[0][0] as Record<string, unknown>;
    expect(options.destX).toBe(300);
    expect(options.destY).toBe(400);
    expect((options.sfx as Record<string, string>).start).toBe(SPIRIT_DISCARD_REF);

    // The reveal-on-landing flip starts only once the flight has landed —
    // never during it, mirroring the draw's flight-then-flip beat.
    expect(flipSpy).not.toHaveBeenCalled();
    const [, flightDone] = scene.time.delayedCall.mock.calls[0];
    (flightDone as () => void)();
    expect(flipSpy).toHaveBeenCalledTimes(1);
    // The existing container-safe flip idiom: the midpoint swaps the visible
    // face (face-down → face-up) and the flip's completion settles the caller.
    const flipCall = flipSpy.mock.calls[0];
    expect(flipCall[0]).toBe(target);
    (flipCall[1] as () => void)();
    expect(onReveal).toHaveBeenCalledTimes(1);
    (flipCall[2] as () => void)();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('never back-overlays or flips a dev-revealed adversary discard (AC2)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const flipSpy = vi.spyOn(animator, 'flipCard');
    const onReveal = vi.fn();
    const onComplete = vi.fn();

    // reveal: false — the dev-only "Reveal AI Cards" toggle already shows the
    // hand face-up, so the discard must fly face-up with no back and no flip.
    asDiscardAnimator(animator).discardToPile({
      target: {} as never,
      source: { x: 1, y: 2 },
      destination: { x: 3, y: 4 },
      depth: 60,
      reveal: false,
      onReveal,
      onComplete,
    });

    expect(flipSpy).not.toHaveBeenCalled();
    expect(onReveal).not.toHaveBeenCalled();
    // Not even after the flight lands.
    (scene.time.delayedCall.mock.calls[0][1] as () => void)();
    expect(flipSpy).not.toHaveBeenCalled();
    expect(onReveal).not.toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('under reduced motion creates no tween but still plays the discard SFX (AC3)', () => {
    const scene = makeScene();
    const soundManager = makeSoundManager();
    const animator = new TheRisingAnimator(scene as never, soundManager);
    animator.reducedMotion = true;
    const onComplete = vi.fn();

    asDiscardAnimator(animator).discardToPile({
      target: {} as never,
      source: { x: 0, y: 0 },
      destination: { x: 1, y: 1 },
      depth: 60,
      onComplete,
    });

    // The snap is the shared helper's business (the flag is forwarded); the
    // animator itself creates no tween.
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(mocks.discardCard).toHaveBeenCalledTimes(1);
    expect((mocks.discardCard.mock.calls[0][0] as Record<string, unknown>).reducedMotion).toBe(true);
    // The discard stays audible: the shared helper's snapshot branch plays no
    // SFX, so the animator plays the beat itself (parent AC5).
    expect(soundManager.play).toHaveBeenCalledTimes(1);
    expect(soundManager.play).toHaveBeenCalledWith(SPIRIT_DISCARD_REF);
    // The settle is instant: the completion is scheduled on the reduced-motion
    // snap, never the flight window.
    expect(scene.time.delayedCall).toHaveBeenCalledWith(50, onComplete);
    (scene.time.delayedCall.mock.calls[0][1] as () => void)();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('plays exactly one discard SFX on both the animated and reduced-motion paths (AC3)', () => {
    // Animated path.
    const animatedScene = makeScene();
    const animatedSound = makeSoundManager();
    asDiscardAnimator(new TheRisingAnimator(animatedScene as never, animatedSound)).discardToPile({
      target: {} as never,
      source: { x: 0, y: 0 },
      destination: { x: 1, y: 1 },
      depth: 60,
    });
    expect(animatedSound.play).toHaveBeenCalledTimes(1);
    expect(animatedSound.play).toHaveBeenCalledWith(SPIRIT_DISCARD_REF);

    // Reduced-motion path.
    const reducedScene = makeScene();
    const reducedSound = makeSoundManager();
    const animator = new TheRisingAnimator(reducedScene as never, reducedSound);
    animator.reducedMotion = true;
    asDiscardAnimator(animator).discardToPile({
      target: {} as never,
      source: { x: 0, y: 0 },
      destination: { x: 1, y: 1 },
      depth: 60,
    });
    expect(reducedSound.play).toHaveBeenCalledTimes(1);
    expect(reducedSound.play).toHaveBeenCalledWith(SPIRIT_DISCARD_REF);
  });

  it('defines the SPIRIT_DISCARD SFX key and its audio file mapping (AC1)', () => {
    // A dedicated key-pin so the "missing SFX key" failure is observed on its
    // own, independently of the animator entry point.
    const keys = THERISING_SFX_KEYS as unknown as Readonly<Record<string, string>>;
    const files = THERISING_AUDIO_FILES as unknown as Readonly<Record<string, string>>;
    expect(keys.SPIRIT_DISCARD).toBe('sfx-card-discard');
    expect(files.SPIRIT_DISCARD).toBe('card-discard.wav');
  });

  it('ships a game audio file for every SFX key, so no scene boot loads a 404 (AC3)', () => {
    // The scene loads `assets/audio/<game>/<file>` through
    // `audioPathWithFallback`; Phaser's URL array is per-format, not a runtime
    // fallback, so a key whose game-dir file is missing surfaces as an
    // `EncodingError: Unable to decode audio data` on every scene boot (the
    // dev server answers the 404 with the HTML shell). Every catalogued key
    // therefore needs its file in the game's audio directory — the baseline
    // set is a copy of the shared default.
    const audioDir = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../../public/assets/audio/the-rising',
    );
    const files = THERISING_AUDIO_FILES as unknown as Readonly<Record<string, string>>;
    const missing = Object.entries(files)
      .filter(([, file]) => !existsSync(path.join(audioDir, file)))
      .map(([key, file]) => `${key} → ${file}`);
    expect(missing).toEqual([]);
  });

  it('exports a discard flight duration and derived total that fit the per-slot beat budget (AC4)', () => {
    // Exported, finite, positive numbers — no hardcoded millisecond windows.
    expect(Number.isFinite(DISCARD_CONSTANTS.RISING_DISCARD_FLIGHT_DURATION)).toBe(true);
    expect(DISCARD_CONSTANTS.RISING_DISCARD_FLIGHT_DURATION).toBeGreaterThan(0);
    expect(Number.isFinite(DISCARD_CONSTANTS.RISING_DISCARD_REVEAL_MS)).toBe(true);
    expect(DISCARD_CONSTANTS.RISING_DISCARD_REVEAL_MS).toBeGreaterThan(
      DISCARD_CONSTANTS.RISING_DISCARD_FLIGHT_DURATION,
    );
    // The derived total is the flight plus the landing reveal flip, so a
    // re-pace is a one-constant change.
    expect(DISCARD_CONSTANTS.RISING_DISCARD_REVEAL_MS).toBe(
      DISCARD_CONSTANTS.RISING_DISCARD_FLIGHT_DURATION + RISING_FLIP_DURATION,
    );
    // A disposal flight runs inside a cascade step's beat window: the flight
    // duration must fit the per-slot budget the way the attack beat does.
    expect(pairBeatFits([DISCARD_CONSTANTS.RISING_DISCARD_FLIGHT_DURATION])).toBe(true);
  });

  it('resolves the flight landing promise on the flight window when nothing is revealed (AC1/AC4)', async () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, makeSoundManager());

    // No `onComplete`: the landing promise is the only settlement signal.
    const flight = animator.discardToPile({
      target: {} as never,
      source: { x: 10, y: 20 },
      destination: { x: 100, y: 200 },
      depth: 60,
    });

    let landed = false;
    void flight.landing.then(() => { landed = true; });
    expect(landed).toBe(false);

    // The flight's own window settles the landing — a caller that defers its
    // end-check/settle can await it instead of re-deriving the timing.
    expect(scene.time.delayedCall).toHaveBeenCalledWith(
      DISCARD_CONSTANTS.RISING_DISCARD_FLIGHT_DURATION,
      expect.any(Function),
    );
    (scene.time.delayedCall.mock.calls[0][1] as () => void)();
    await flight.landing;
    expect(landed).toBe(true);
  });

  it('resolves the landing promise only after the landing reveal, not on the flight alone (AC1/AC4)', async () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, makeSoundManager());

    const flight = animator.discardToPile({
      target: {} as never,
      source: { x: 30, y: 40 },
      destination: { x: 300, y: 400 },
      depth: 60,
      reveal: true,
    });

    let landed = false;
    void flight.landing.then(() => { landed = true; });

    // A revealed discard settles on the derived total (flight + flip), so the
    // reveal is part of the beat the caller waits for.
    expect(scene.time.delayedCall).toHaveBeenCalledWith(
      DISCARD_CONSTANTS.RISING_DISCARD_REVEAL_MS,
      expect.any(Function),
    );
    const landingCall = scene.time.delayedCall.mock.calls.find(
      ([duration]) => duration === DISCARD_CONSTANTS.RISING_DISCARD_REVEAL_MS,
    ) as [number, () => void];
    landingCall[1]();
    await flight.landing;
    expect(landed).toBe(true);
  });
});

// ── Stage reveal (parent AC1, RISE-0MWGQKRP9001R7PW AC1–AC5) ──
//
// When a face-off resolves, the arena stage reveals: the full-screen backdrop
// fades in while the contesting cards lift into the two opposing rows, and the
// reveal settles on the longer of the two motions
// ({@link RISING_ARENA_STAGE_REVEAL_MS}). These are behavioural assertions on
// the public sequence — the backdrop hook is fired, the lifts are tweened to
// their row targets at the row depth, reduced motion snaps with no travel, and
// the completion fires on every path (parent AC1, parent AC5).
//
// A card lifted out of a fanned board stack carries the stack's tilt, so the
// lift also seats it upright (rotation 0) — tweened in full motion, snapped
// under reduced motion (RISE-0MX0I0IIQ001I4Z7 AC1).

describe('stage reveal (parent AC1, RISE-0MWGQKRP9001R7PW)', () => {
  /** A contesting board card that can be lifted. */
  function makeArenaCard(x: number, y: number, rotation = 0): {
    x: number;
    y: number;
    depth: number;
    rotation: number;
    setDepth: ReturnType<typeof vi.fn>;
  } {
    const card = {
      x,
      y,
      depth: 0,
      rotation,
      setDepth: vi.fn((value: number) => {
        card.depth = value;
        return card;
      }),
    };
    return card;
  }

  it('fades the backdrop in and lifts every card to its row target, then settles once both land (AC1/AC2/AC4)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();
    const revealBackdrop = vi.fn();
    const playerCard = makeArenaCard(100, 360);
    const adversaryCard = makeArenaCard(240, 360);

    animator.stageReveal({
      revealBackdrop,
      lifts: [
        { target: playerCard as never, from: { x: 100, y: 360 }, to: { x: 300, y: 504 } },
        { target: adversaryCard as never, from: { x: 240, y: 360 }, to: { x: 300, y: 216 } },
      ],
      onComplete,
    });

    // The backdrop reveal hook fires once, so the renderer's fade-in starts
    // with the lifts (the two run in parallel, parent AC1).
    expect(revealBackdrop).toHaveBeenCalledTimes(1);

    // Both cards are placed at their board spots and tweened to their row
    // targets over the named lift duration (AC2).
    expect(scene.tweens.add).toHaveBeenCalledTimes(2);
    const tweened = scene.tweens.add.mock.calls.map(
      ([options]) => options as Record<string, unknown>,
    );
    expect(tweened[0]).toMatchObject({
      targets: playerCard,
      x: 300,
      y: 504,
      duration: RISING_ARENA_CARD_LIFT_DURATION,
    });
    expect(tweened[1]).toMatchObject({
      targets: adversaryCard,
      x: 300,
      y: 216,
      duration: RISING_ARENA_CARD_LIFT_DURATION,
    });

    // The lifted cards ride above the backdrop at the arena row depth (AC3).
    expect(playerCard.depth).toBe(RISING_ARENA_ROW_DEPTH);
    expect(adversaryCard.depth).toBe(RISING_ARENA_ROW_DEPTH);

    // The backdrop fade and both lifts must all land before the reveal settles
    // (one hook + two tweens = three settlements).
    expect(onComplete).not.toHaveBeenCalled();
    (tweened[0].onComplete as () => void)();
    (tweened[1].onComplete as () => void)();
    expect(onComplete).not.toHaveBeenCalled();
    const revealSettled = (revealBackdrop.mock.calls[0][0] as () => void);
    revealSettled();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('sends every card to its row target and fires the completion when the fade lands and every tween lands (order-independent)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();
    const revealBackdrop = vi.fn();
    const card = makeArenaCard(120, 400);

    animator.stageReveal({
      revealBackdrop,
      lifts: [{ target: card as never, from: { x: 120, y: 400 }, to: { x: 640, y: 216 } }],
      onComplete,
    });

    const tweened = scene.tweens.add.mock.calls.map(
      ([options]) => options as Record<string, unknown>,
    );
    expect(tweened).toHaveLength(1);

    // The reveal settles only when **all** settlements have landed, in any
    // order — the fade and the lift run in parallel, so the last one wins.
    const fadeSettled = revealBackdrop.mock.calls[0][0] as () => void;
    const liftSettled = tweened[0].onComplete as () => void;
    liftSettled();
    expect(onComplete).not.toHaveBeenCalled();
    fadeSettled();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('AC1 — the full-motion lift tweens every card\u2019s rotation to 0, straightening a fanned stack member as it rises', () => {
    // A board card carries its stack fan's tilt (up to 19\u00b0 at the ends of a
    // fan), so staging it into the row must zero the rotation on the same tween
    // that moves it: the face-off reads as two straight ranks, not a lean
    // (RISE-0MX0I0IIQ001I4Z7 AC1).
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const tilt = (19 * Math.PI) / 180;
    const playerCard = makeArenaCard(100, 360, tilt);
    const adversaryCard = makeArenaCard(240, 360, -tilt);

    animator.stageReveal({
      revealBackdrop: () => undefined,
      lifts: [
        { target: playerCard as never, from: { x: 100, y: 360 }, to: { x: 300, y: 504 } },
        { target: adversaryCard as never, from: { x: 240, y: 360 }, to: { x: 300, y: 216 } },
      ],
    });

    const tweened = scene.tweens.add.mock.calls.map(
      ([options]) => options as Record<string, unknown>,
    );
    expect(tweened).toHaveLength(2);
    for (const config of tweened) {
      expect(config.rotation).toBe(0);
      expect(config.duration).toBe(RISING_ARENA_CARD_LIFT_DURATION);
    }
  });

  it('AC1 — the reduced-motion snap seats every card upright with no tween (parent AC5)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const tilt = (19 * Math.PI) / 180;
    const playerCard = makeArenaCard(100, 360, tilt);
    const adversaryCard = makeArenaCard(240, 360, -tilt);

    animator.stageReveal({
      revealBackdrop: () => undefined,
      lifts: [
        { target: playerCard as never, from: { x: 100, y: 360 }, to: { x: 300, y: 504 } },
        { target: adversaryCard as never, from: { x: 240, y: 360 }, to: { x: 300, y: 216 } },
      ],
    });

    // No travel is no excuse for a lean: the static stage presents upright cards
    // too (RISE-0MX0I0IIQ001I4Z7 AC1/AC2).
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(playerCard.rotation).toBe(0);
    expect(adversaryCard.rotation).toBe(0);
  });

  it('snaps every card to its row target and settles immediately under reduced motion (parent AC5)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const onComplete = vi.fn();
    const revealBackdrop = vi.fn();
    const playerCard = makeArenaCard(100, 360);
    const adversaryCard = makeArenaCard(240, 360);

    animator.stageReveal({
      revealBackdrop,
      lifts: [
        { target: playerCard as never, from: { x: 100, y: 360 }, to: { x: 300, y: 504 } },
        { target: adversaryCard as never, from: { x: 240, y: 360 }, to: { x: 300, y: 216 } },
      ],
      onComplete,
    });

    // No travel: no tweens are created, the cards snap to their row targets
    // at the row depth (upright, RISE-0MX0I0IIQ001I4Z7 AC1), the backdrop hook
    // still fires (its reduced-motion branch shows the stage statically), and
    // the beat settles on the same tick.
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(revealBackdrop).toHaveBeenCalledTimes(1);
    expect(playerCard).toMatchObject({ x: 300, y: 504, depth: RISING_ARENA_ROW_DEPTH });
    expect(adversaryCard).toMatchObject({ x: 300, y: 216, depth: RISING_ARENA_ROW_DEPTH });
    expect(playerCard.rotation).toBe(0);
    expect(adversaryCard.rotation).toBe(0);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('starts the backdrop fade before the first lift, so the stage is beneath the cards as they rise (AC1)', () => {
    // The backdrop fades in **beneath** the contesting cards: the renderer's
    // reveal hook runs first, and only then are the cards lifted, so no card is
    // ever seen rising over a stage that has not appeared yet.
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const revealBackdrop = vi.fn();
    const card = makeArenaCard(100, 360);

    animator.stageReveal({
      revealBackdrop,
      lifts: [{ target: card as never, from: { x: 100, y: 360 }, to: { x: 640, y: 216 } }],
    });

    const revealOrder = revealBackdrop.mock.invocationCallOrder[0]!;
    const firstLiftOrder = scene.tweens.add.mock.invocationCallOrder[0]!;
    expect(revealOrder).toBeLessThan(firstLiftOrder);
  });

  it('keeps the reveal within the recorded stage budget (AC5)', () => {
    // The revealed total (the longer of fade and lift) stays inside the stage
    // budget, mirroring the load-time fail-loud gate in the constants module.
    expect(RISING_ARENA_STAGE_REVEAL_MS).toBeGreaterThanOrEqual(
      RISING_ARENA_REVEAL_FADE_DURATION,
    );
    expect(RISING_ARENA_STAGE_REVEAL_MS).toBeGreaterThanOrEqual(
      RISING_ARENA_CARD_LIFT_DURATION,
    );
    expect(stageRevealFitsBudget(
      RISING_ARENA_REVEAL_FADE_DURATION,
      RISING_ARENA_CARD_LIFT_DURATION,
    )).toBe(true);
    // And the backdrop sits below the rows so the tableau obeys the depth
    // contract while the cards ride above (AC3).
    expect(RISING_ARENA_BACKDROP_DEPTH).toBeLessThan(RISING_ARENA_ROW_DEPTH);
    // The face-off result markers (slash stroke + indication panel) sit above
    // both the opaque backdrop and the row cards, so a drawn clash and its
    // `DRAWN` read-out stay visible while the stage is up — and still below the
    // drag fan and the game-over modal so the stage never covers an overlay it
    // must not (RISE-0MX0HVOMS0079JFA AC2).
    expect(RISING_FACE_OFF_RESULT_DEPTH).toBeGreaterThan(RISING_ARENA_BACKDROP_DEPTH);
    expect(RISING_FACE_OFF_RESULT_DEPTH).toBeGreaterThan(RISING_ARENA_ROW_DEPTH);
    expect(RISING_FACE_OFF_RESULT_DEPTH).toBeLessThan(RISING_DRAG_FAN_DEPTH);
    expect(RISING_FACE_OFF_RESULT_DEPTH).toBeLessThan(2000);
  });
});

describe('stage clear (parent AC4, RISE-0MWGQM4OP00977W7)', () => {
  /** A surviving board card that can fly home. */
  function makeReturningCard(x: number, y: number, rotation = 0): {
    x: number;
    y: number;
    depth: number;
    rotation: number;
    setDepth: ReturnType<typeof vi.fn>;
  } {
    const card = {
      x,
      y,
      depth: RISING_ARENA_ROW_DEPTH,
      rotation,
      setDepth: vi.fn((value: number) => {
        card.depth = value;
        return card;
      }),
    };
    return card;
  }

  it('AC3 — the flight home restores the rotation the card held before the lift, never the arena\u2019s upright pose', () => {
    // The settled repaint runs before the arena beats and nothing repaints after
    // the clear, so an unrestored 0 would leave a stacked card upright in its
    // fan until the next repaint. The clear must tween the **captured** pre-lift
    // rotation back (RISE-0MX0I0IIQ001I4Z7 AC3).
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const tilt = (19 * Math.PI) / 180;
    const survivor = makeReturningCard(300, 216, -tilt);

    animator.stageReveal({
      revealBackdrop: () => undefined,
      lifts: [{ target: survivor as never, from: { x: 300, y: 216 }, to: { x: 640, y: 216 } }],
    });
    animator.stageClear({
      hideBackdrop: () => undefined,
      returns: [
        { target: survivor as never, from: { x: 640, y: 216 }, to: { x: 300, y: 216 }, depth: 0 },
      ],
    });

    const clearTween = scene.tweens.add.mock.calls[1]![0] as Record<string, unknown>;
    // The tween's rotation target is the card's resting fan tilt — a regression
    // that left it at 0 (the arena pose) fails here.
    expect(clearTween.rotation).toBeCloseTo(-tilt, 10);
    expect(clearTween.duration).toBe(RISING_ARENA_CARD_RETURN_DURATION);
  });

  it('AC3 — the reduced-motion clear snaps each survivor back to its resting rotation with no tween', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const tilt = (19 * Math.PI) / 180;
    const survivor = makeReturningCard(300, 216, tilt);

    animator.stageReveal({
      revealBackdrop: () => undefined,
      lifts: [{ target: survivor as never, from: { x: 300, y: 216 }, to: { x: 640, y: 216 } }],
    });
    // The static reveal already seated it upright.
    expect(survivor.rotation).toBe(0);

    animator.stageClear({
      hideBackdrop: () => undefined,
      returns: [
        { target: survivor as never, from: { x: 640, y: 216 }, to: { x: 300, y: 216 }, depth: 0 },
      ],
    });

    // A lean is not an excuse either: the snapped clear restores the pose.
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(survivor.rotation).toBeCloseTo(tilt, 10);
  });

  it('AC3 — the capture is cleared on return, so a second stage re-captures the current pose', () => {
    // The animator remembers one pre-lift rotation per target only until that
    // card flies home; a later face-off must capture the pose the card holds
    // then, never a stale tilt from the earlier stage.
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const first = (19 * Math.PI) / 180;
    const second = (-7 * Math.PI) / 180;
    const card = makeReturningCard(300, 216, first);

    animator.stageReveal({
      revealBackdrop: () => undefined,
      lifts: [{ target: card as never, from: { x: 300, y: 216 }, to: { x: 640, y: 216 } }],
    });
    animator.stageClear({
      hideBackdrop: () => undefined,
      returns: [
        { target: card as never, from: { x: 640, y: 216 }, to: { x: 300, y: 216 }, depth: 0 },
      ],
    });
    expect(card.rotation).toBeCloseTo(first, 10);

    // The next settled repaint leaves the card at a different fan tilt; the
    // second stage must restore **that** pose.
    card.rotation = second;
    animator.stageReveal({
      revealBackdrop: () => undefined,
      lifts: [{ target: card as never, from: { x: 300, y: 216 }, to: { x: 640, y: 216 } }],
    });
    animator.stageClear({
      hideBackdrop: () => undefined,
      returns: [
        { target: card as never, from: { x: 640, y: 216 }, to: { x: 300, y: 216 }, depth: 0 },
      ],
    });
    expect(card.rotation).toBeCloseTo(second, 10);
  });

  it('AC3 — a return for a card that was never lifted leaves its rotation untouched', () => {
    // Defensive: a caller that supplies a return without a matching lift must
    // not have its card snapped to some invented pose.
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const tilt = (-11 * Math.PI) / 180;
    const card = makeReturningCard(300, 216, tilt);

    animator.stageClear({
      hideBackdrop: () => undefined,
      returns: [
        { target: card as never, from: { x: 300, y: 216 }, to: { x: 120, y: 400 }, depth: 0 },
      ],
    });

    const clearTween = scene.tweens.add.mock.calls[0]![0] as Record<string, unknown>;
    expect(clearTween.rotation).toBeCloseTo(tilt, 10);
  });

  it('fades the backdrop out and flies every survivor home, settling once both land (AC1/AC2)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();
    const hideBackdrop = vi.fn();
    const survivor = makeReturningCard(300, 216);
    const other = makeReturningCard(300, 504);

    animator.stageClear({
      hideBackdrop,
      returns: [
        { target: survivor as never, from: { x: 300, y: 216 }, to: { x: 120, y: 400 }, depth: 0 },
        { target: other as never, from: { x: 300, y: 504 }, to: { x: 640, y: 400 }, depth: 0 },
      ],
      onComplete,
    });

    // The backdrop fade-out starts with the returns (the two run in parallel).
    expect(hideBackdrop).toHaveBeenCalledTimes(1);
    // Each survivor is tweened from its row seat to its timeline slot over the
    // named return duration.
    expect(scene.tweens.add).toHaveBeenCalledTimes(2);
    const tweened = scene.tweens.add.mock.calls.map(
      ([options]) => options as Record<string, unknown>,
    );
    expect(tweened[0]).toMatchObject({
      targets: survivor,
      x: 120,
      y: 400,
      duration: RISING_ARENA_CARD_RETURN_DURATION,
    });
    expect(tweened[1]).toMatchObject({
      targets: other,
      x: 640,
      y: 400,
      duration: RISING_ARENA_CARD_RETURN_DURATION,
    });
    // The card rides the row depth for the travel and regains the board depth
    // only once it lands (AC2).
    expect(survivor.depth).toBe(RISING_ARENA_ROW_DEPTH);
    expect(onComplete).not.toHaveBeenCalled();
    (tweened[0].onComplete as () => void)();
    expect(survivor.depth).toBe(0);
    (tweened[1].onComplete as () => void)();
    expect(onComplete).not.toHaveBeenCalled();
    (hideBackdrop.mock.calls[0][0] as () => void)();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('flies a lone survivor home and settles when the fade lands, in either order (AC1/AC2)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();
    let clearSettled: (() => void) | undefined;
    const survivor = makeReturningCard(300, 216);

    animator.stageClear({
      hideBackdrop: (settled) => {
        clearSettled = settled;
      },
      returns: [
        { target: survivor as never, from: { x: 300, y: 216 }, to: { x: 120, y: 400 }, depth: 0 },
      ],
      onComplete,
    });

    const tweened = scene.tweens.add.mock.calls[0]![0] as Record<string, unknown>;
    // The fade lands first; the clear is still held by the return.
    clearSettled!();
    expect(onComplete).not.toHaveBeenCalled();
    (tweened.onComplete as () => void)();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('clears statically under reduced motion — no tweens, cards already home (AC1/AC2)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const onComplete = vi.fn();
    const hideBackdrop = vi.fn();
    const survivor = makeReturningCard(300, 216);

    animator.stageClear({
      hideBackdrop,
      returns: [
        { target: survivor as never, from: { x: 300, y: 216 }, to: { x: 120, y: 400 }, depth: 0 },
      ],
      onComplete,
    });

    expect(scene.tweens.add).not.toHaveBeenCalled();
    // The stage still clears (the hook fires) and the survivor is already home.
    expect(hideBackdrop).toHaveBeenCalledTimes(1);
    expect(survivor).toMatchObject({ x: 120, y: 400, depth: 0 });
    expect(survivor.rotation).toBe(0);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('keeps the clear within the recorded stage budget (AC5)', () => {
    // The clear's total (the longer of fade and return) stays inside the stage
    // budget, mirroring the load-time fail-loud gate in the constants module.
    expect(RISING_ARENA_STAGE_CLEAR_MS).toBeGreaterThanOrEqual(
      RISING_ARENA_CLEAR_FADE_DURATION,
    );
    expect(RISING_ARENA_STAGE_CLEAR_MS).toBeGreaterThanOrEqual(
      RISING_ARENA_CARD_RETURN_DURATION,
    );
    expect(stageClearFitsBudget(
      RISING_ARENA_CLEAR_FADE_DURATION,
      RISING_ARENA_CARD_RETURN_DURATION,
    )).toBe(true);
    // An over-budget re-tune is rejected rather than silently stretched.
    expect(() => stageClearFitsBudget(
      RISING_ARENA_MAX_FADE_DURATION + 1,
      RISING_ARENA_CARD_RETURN_DURATION,
    )).toThrow();
  });

  it('never returns a removed card — only the survivors get a return move (AC3)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    // The record removed the loser, so it is neither staged nor returned: the
    // caller passes only the surviving cards, and the clear flies exactly them.
    const survivor = makeReturningCard(300, 216);
    animator.stageClear({
      hideBackdrop: () => undefined,
      returns: [
        { target: survivor as never, from: { x: 300, y: 216 }, to: { x: 120, y: 400 }, depth: 0 },
      ],
    });
    const tweened = scene.tweens.add.mock.calls.map(
      ([options]) => options as Record<string, unknown>,
    );
    expect(tweened).toHaveLength(1);
    expect(tweened[0]!.targets).toBe(survivor);
  });
});

// ── Arena row composition (parent AC2, RISE-0MWGQLV5R009KMA3) ──
//
// The two arena rows hold each side's entire contesting stack plus every member
// of each contributing support stack, ordered weakest → strongest with the
// weakest at the left. Composition is derived from the resolution record (the
// `ImmediateFaceOffStep`), never from visual state: a card the contest removes —
// contesting member or supporter — is staged and flagged so the survivor return
// leaves it behind (RISE-0MXUB0ULW007RC7A), and unequal-width rows still centre
// on the row band. These are pure assertions on `composeArenaRows` — no Phaser
// scene.

describe('arena row composition (parent AC2, RISE-0MWGQLV5R009KMA3)', () => {
  const layout = createTheRisingLayout(THE_RISING_LAYOUT, THE_RISING_VIEWPORT);
  const bands = {
    adversaryRow: layout.arena.adversaryRow,
    playerRow: layout.arena.playerRow,
  };

  /** A resolution-record member, bottom → top within its stack. */
  function member(
    cardId: string,
    strength: number,
    stackIndex: number,
  ): FaceOffStackMember {
    return { cardId, strength, deathYear: 1000 + stackIndex, stackIndex };
  }

  /** A support read-out from the resolution record's contributing helpers. */
  function support(
    helpers: readonly { cardId: string; slotIndex: number; strength: number }[],
  ): SupportBonus {
    return {
      helpers: helpers.map((helper) => ({ ...helper })),
      helperIds: helpers.map((helper) => helper.cardId),
      totalStrength: helpers.reduce((total, helper) => total + helper.strength, 0),
      bonus: 0,
    };
  }

  const emptySupport: SupportBonus = support([]);

  /** A minimal resolution step; every composed field comes from the overrides. */
  function step(overrides: Partial<ImmediateFaceOffStep> = {}): ImmediateFaceOffStep {
    const playerMembers = overrides.playerMembers ?? [];
    const adversaryMembers = overrides.adversaryMembers ?? [];
    return {
      slotIndex: 2,
      playerId: playerMembers[playerMembers.length - 1]?.cardId ?? 'player-top',
      adversaryId: adversaryMembers[adversaryMembers.length - 1]?.cardId ?? 'adversary-top',
      playerStrength: 2,
      adversaryStrength: 2,
      playerMembers,
      adversaryMembers,
      playerBaseStrength: 2,
      adversaryBaseStrength: 2,
      playerSupport: emptySupport,
      adversarySupport: emptySupport,
      playerTotal: 2,
      adversaryTotal: 2,
      tie: false,
      outcome: 'player',
      winner: 'player',
      loser: 'adversary',
      loserCardId: adversaryMembers[adversaryMembers.length - 1]?.cardId ?? null,
      playerVp: 2,
      adversaryVp: 0,
      bothCardVp: false,
      ownStrengthVp: 0,
      removedCardIds: [],
      disposals: [],
      exchange: {
        player: { dealt: 0, absorbed: [], discarded: 0 },
        adversary: { dealt: 0, absorbed: [], discarded: 0 },
      },
      shifted: false,
      ...overrides,
    };
  }

  it('AC1 — both rows hold each side’s entire contesting stack', () => {
    const rows = composeArenaRows(
      step({
        playerMembers: [member('p1', 1, 0), member('p2', 2, 1), member('p3', 3, 2)],
        adversaryMembers: [member('a1', 2, 0), member('a2', 3, 1)],
      }),
      bands,
    );

    expect(rows.player).toHaveLength(3);
    expect(rows.adversary).toHaveLength(2);
    expect(rows.player.map((card) => card.cardId)).toEqual(['p1', 'p2', 'p3']);
    expect(rows.adversary.map((card) => card.cardId)).toEqual(['a1', 'a2']);
    // Every staged card is a contesting stack member.
    expect(rows.player.every((card) => card.role === 'contesting')).toBe(true);
    expect(rows.adversary.every((card) => card.side === 'adversary')).toBe(true);
  });

  it('AC2 — the rows additionally hold the contributing supporting cards', () => {
    const rows = composeArenaRows(
      step({
        playerMembers: [member('p1', 2, 0)],
        playerSupport: support([
          { cardId: 'help-left', slotIndex: 1, strength: 1 },
          { cardId: 'help-right', slotIndex: 3, strength: 3 },
        ]),
      }),
      bands,
    );

    const supporters = rows.player.filter((card) => card.role === 'supporter');
    expect(supporters.map((card) => card.cardId).sort()).toEqual(['help-left', 'help-right']);
    // The supporter keeps its **own** slot so the caller can locate its sprite,
    // while the contesting member keeps the contested slot.
    expect(supporters.find((card) => card.cardId === 'help-left')?.slotIndex).toBe(1);
    expect(supporters.find((card) => card.cardId === 'help-right')?.slotIndex).toBe(3);
    expect(rows.player.find((card) => card.role === 'contesting')?.slotIndex).toBe(2);
    expect(rows.player).toHaveLength(3);
  });

  it('AC3 — orders each row weakest → strongest, weakest at the left', () => {
    const rows = composeArenaRows(
      step({
        // Deliberately unsorted stacks: the composer must order them.
        playerMembers: [member('strongest', 3, 0), member('weakest', 1, 1), member('middle', 2, 2)],
        adversaryMembers: [member('a-mid', 2, 0), member('a-low', 1, 1)],
      }),
      bands,
    );

    for (const row of [rows.player, rows.adversary]) {
      const strengths = row.map((card) => card.strength);
      expect(strengths).toEqual([...strengths].sort((a, b) => a - b));
      // The weakest card is the leftmost seat, the strongest the rightmost.
      expect(row[0]!.seat.x).toBeLessThan(row[row.length - 1]!.seat.x);
    }
    expect(rows.player.map((card) => card.cardId)).toEqual(['weakest', 'middle', 'strongest']);
  });

  it('AC3 — breaks equal-strength ties deterministically, the stack before its supporters', () => {
    const rows = composeArenaRows(
      step({
        playerMembers: [member('m1', 2, 0), member('m2', 1, 1)],
        playerSupport: support([{ cardId: 'supporter', slotIndex: 3, strength: 2 }]),
      }),
      bands,
    );

    // m2 (1) < m1 (2) = supporter (2); the collected order puts the contesting
    // stack member before the supporter of equal strength.
    expect(rows.player.map((card) => card.cardId)).toEqual(['m2', 'm1', 'supporter']);
    // Stable: composing twice from the same record yields the same row.
    const again = composeArenaRows(
      step({
        playerMembers: [member('m1', 2, 0), member('m2', 1, 1)],
        playerSupport: support([{ cardId: 'supporter', slotIndex: 3, strength: 2 }]),
      }),
      bands,
    );
    expect(again.player.map((card) => card.cardId)).toEqual(rows.player.map((card) => card.cardId));
  });

  it('AC4 — a supporter the contest removed is staged too and flagged removed (RISE-0MXUB0ULW007RC7A)', () => {
    const rows = composeArenaRows(
      step({
        playerMembers: [member('winner', 3, 0), member('fallen', 1, 1)],
        adversaryMembers: [member('loser', 2, 0)],
        playerSupport: support([
          { cardId: 'kept-helper', slotIndex: 1, strength: 1 },
          { cardId: 'swept-helper', slotIndex: 3, strength: 2 },
        ]),
        // The record removed the losing stack and the swept supporter.
        removedCardIds: ['loser', 'fallen', 'swept-helper'],
      }),
      bands,
    );

    // Every participant is staged — the swept supporter included — so the
    // arena shows the card that took part and its removal still plays through
    // the removed flag's exit path (parent AC4).
    expect(rows.player.map((card) => card.cardId)).toContain('swept-helper');
    expect(rows.player.map((card) => card.cardId)).toContain('kept-helper');
    expect(rows.player.find((card) => card.cardId === 'swept-helper')).toMatchObject({
      role: 'supporter',
      slotIndex: 3,
      removed: true,
    });
    expect(rows.player.find((card) => card.cardId === 'kept-helper')?.removed).toBe(false);
    // A removed **contesting** member still fights in the row but is flagged so
    // the survivor return leaves it behind (AC4).
    expect(rows.player.find((card) => card.cardId === 'fallen')?.removed).toBe(true);
    expect(rows.player.find((card) => card.cardId === 'winner')?.removed).toBe(false);
    expect(rows.adversary.find((card) => card.cardId === 'loser')?.removed).toBe(true);
  });

  it('AC5 — several adjacent slots can contribute supporters to one face-off', () => {
    const rows = composeArenaRows(
      step({
        playerMembers: [member('champion', 2, 0)],
        playerSupport: support([
          { cardId: 'left-a', slotIndex: 0, strength: 1 },
          { cardId: 'right-b', slotIndex: 4, strength: 1 },
        ]),
      }),
      bands,
    );

    expect(rows.player.filter((card) => card.role === 'supporter')).toHaveLength(2);
    // All three players' seats are distinct and left → right.
    const xs = rows.player.map((card) => card.seat.x);
    expect(new Set(xs).size).toBe(xs.length);
    expect(xs[0]).toBeLessThan(xs[1]!);
    expect(xs[1]).toBeLessThan(xs[2]!);
  });

  it('AC5 — unequal-width rows render centred on their row band', () => {
    const rows = composeArenaRows(
      step({
        playerMembers: [member('p1', 1, 0), member('p2', 2, 1), member('p3', 3, 2)],
        adversaryMembers: [member('a1', 1, 0), member('a2', 2, 1)],
      }),
      bands,
    );

    // Each row's seats share the row's centre line and its group is centred on
    // the band's centre, whatever its width.
    for (const [row, band] of [
      [rows.player, bands.playerRow] as const,
      [rows.adversary, bands.adversaryRow] as const,
    ]) {
      expect(new Set(row.map((card) => card.seat.y)).size).toBe(1);
      const rowMidpoint = (row[0]!.seat.x + row[row.length - 1]!.seat.x) / 2;
      expect(rowMidpoint).toBeCloseTo(band.center.x, 5);
    }
    expect(rows.player).toHaveLength(3);
    expect(rows.adversary).toHaveLength(2);
  });

  it('places every scene on the layout anchors, the adversary row above the player row', () => {
    const rows = composeArenaRows(
      step({
        playerMembers: [member('p1', 1, 0)],
        adversaryMembers: [member('a1', 1, 0)],
      }),
      bands,
    );

    expect(rows.adversary[0]!.seat.y).toBeCloseTo(bands.adversaryRow.center.y, 5);
    expect(rows.player[0]!.seat.y).toBeCloseTo(bands.playerRow.center.y, 5);
    expect(rows.adversary[0]!.seat.y).toBeLessThan(rows.player[0]!.seat.y);
  });
});

describe('weakest-first arena duel sequencing (parent AC3, RISE-0MWGQM0BY0029RK1)', () => {
  const layout = createTheRisingLayout(THE_RISING_LAYOUT, THE_RISING_VIEWPORT);
  const bands = {
    adversaryRow: layout.arena.adversaryRow,
    playerRow: layout.arena.playerRow,
  };

  /** A resolution-record member, bottom → top within its stack. */
  function member(cardId: string, strength: number, stackIndex: number): FaceOffStackMember {
    return { cardId, strength, deathYear: 1000 + stackIndex, stackIndex };
  }

  function support(
    helpers: readonly { cardId: string; slotIndex: number; strength: number }[],
  ): SupportBonus {
    return {
      helpers: helpers.map((helper) => ({ ...helper })),
      helperIds: helpers.map((helper) => helper.cardId),
      totalStrength: helpers.reduce((total, helper) => total + helper.strength, 0),
      bonus: 0,
    };
  }

  const emptySupport: SupportBonus = support([]);

  /** A minimal resolution step; every composed field comes from the overrides. */
  function step(overrides: Partial<ImmediateFaceOffStep> = {}): ImmediateFaceOffStep {
    return {
      slotIndex: 2,
      playerId: 'p-top',
      adversaryId: 'a-top',
      playerStrength: 2,
      adversaryStrength: 2,
      playerMembers: [],
      adversaryMembers: [],
      playerBaseStrength: 2,
      adversaryBaseStrength: 2,
      playerSupport: emptySupport,
      adversarySupport: emptySupport,
      playerTotal: 2,
      adversaryTotal: 2,
      tie: false,
      outcome: 'player',
      winner: 'player',
      loser: 'adversary',
      loserCardId: null,
      playerVp: 2,
      adversaryVp: 0,
      bothCardVp: false,
      ownStrengthVp: 0,
      removedCardIds: [],
      disposals: [],
      exchange: {
        player: { dealt: 0, absorbed: [], discarded: 0 },
        adversary: { dealt: 0, absorbed: [], discarded: 0 },
      },
      shifted: false,
      ...overrides,
    };
  }

  /** Two contesting cards per side, with the weakest pair at the left. */
  const twoEach = step({
    playerMembers: [member('p-weak', 1, 0), member('p-strong', 3, 1)],
    adversaryMembers: [member('a-weak', 2, 0), member('a-strong', 4, 1)],
    playerTotal: 5,
    adversaryTotal: 7,
  });

  it('pairs the two rows weakest-first, walking left to right (AC1/AC5)', () => {
    const rows = composeArenaRows(twoEach, bands);
    // Each row is ordered weakest → strongest before it is paired.
    expect(rows.player.map((card) => card.cardId)).toEqual(['p-weak', 'p-strong']);
    expect(rows.adversary.map((card) => card.cardId)).toEqual(['a-weak', 'a-strong']);

    const sequence = arenaDuelSequence(rows, twoEach);

    expect(sequence.tie).toBe(false);
    // The weakest pair (each row's left card) duels first; the stronger pair
    // follows — one pair at a time, never a batch.
    expect(sequence.pairs.map((pair) => [pair.attackerCardId, pair.defenderCardId])).toEqual([
      ['p-weak', 'a-weak'],
      ['p-strong', 'a-strong'],
    ]);
    // The attacking side is the side the record names as the winner.
    expect(sequence.pairs.every((pair) => pair.attackerSide === 'player')).toBe(true);
    expect(sequence.pairs.every((pair) => pair.defenderSide === 'adversary')).toBe(true);
    expect(sequence.stragglers).toEqual([]);
  });

  it('paints the victor at its true reduced strength and the loser at zero (AC3)', () => {
    const reduced = step({
      ...twoEach,
      strengthReductions: [
        { cardId: 'p-strong', side: 'player', stackIndex: 1, strengthBefore: 3, strengthAfter: 1 },
      ],
    });
    const rows = composeArenaRows(reduced, bands);
    const sequence = arenaDuelSequence(rows, reduced);

    // The champion's pair carries the record's post-attrition value, not an
    // invented reduction; an unreduced card keeps its composed strength.
    expect(sequence.pairs.map((pair) => pair.attackerFinalStrength)).toEqual([1, 1]);
    // Every defender is a card the record removes, so it ends at zero.
    expect(sequence.pairs.map((pair) => pair.defenderFinalStrength)).toEqual([0, 0]);

    // The helper reads the recorded value and never derives one.
    const champion = rows.player.find((card) => card.cardId === 'p-strong')!;
    expect(arenaRowFinalStrength(champion, reduced)).toBe(1);
    const unreduced = rows.player.find((card) => card.cardId === 'p-weak')!;
    expect(arenaRowFinalStrength(unreduced, reduced)).toBe(1);
  });

  it('plans a tie as attack pairs whose two sides both land on zero (AC4)', () => {
    // A draw is a mutual destruction: both tied cards leave. The sequence must
    // therefore carry a **fight**, not an empty pair list — the producer's
    // rejection (2026-12-01) requires the attack animations to always play.
    const tieStep = step({
      playerMembers: [member('p1', 2, 0)],
      adversaryMembers: [member('a1', 2, 0)],
      tie: true,
      outcome: 'tie',
      winner: null,
      loser: null,
      loserCardId: null,
      playerVp: 0,
      adversaryVp: 0,
      removedCardIds: ['p1', 'a1'],
    });
    const rows = composeArenaRows(tieStep, bands);
    const sequence = arenaDuelSequence(rows, tieStep);

    expect(sequence.tie).toBe(true);
    expect(sequence.pairs).toHaveLength(1);
    expect(sequence.pairs[0]).toMatchObject({
      attackerCardId: 'p1',
      defenderCardId: 'a1',
      attackerSide: 'player',
      defenderSide: 'adversary',
      // Both sides of a draw end at zero: neither survives the exchange.
      attackerFinalStrength: 0,
      defenderFinalStrength: 0,
    });
    expect(sequence.stragglers).toEqual([]);
  });

  it('carries an unpaired tied stack member as a removed straggler (AC4)', () => {
    // A two-card tied stack against a one-card stack: the extra member has no
    // opponent, so it leaves through the straggler exit rather than a duel.
    const tieStep = step({
      playerMembers: [member('p1', 1, 0), member('p2', 2, 1)],
      adversaryMembers: [member('a1', 2, 0)],
      tie: true,
      outcome: 'tie',
      winner: null,
      loser: null,
      loserCardId: null,
      playerVp: 0,
      adversaryVp: 0,
      removedCardIds: ['p1', 'p2', 'a1'],
    });
    const rows = composeArenaRows(tieStep, bands);
    const sequence = arenaDuelSequence(rows, tieStep);

    expect(sequence.pairs).toHaveLength(1);
    expect(sequence.stragglers.map((straggler) => straggler.cardId)).toEqual(['p2']);
    expect(sequence.stragglers.every((straggler) => straggler.removed)).toBe(true);
    expect(sequence.stragglers.every((straggler) => straggler.finalStrength === 0)).toBe(true);
  });

  it('settles cards with no opponent as stragglers, never as an invented duel (AC5)', () => {
    const lopsided = step({
      playerMembers: [member('p1', 1, 0), member('p2', 2, 1), member('p3', 3, 2)],
      adversaryMembers: [member('a1', 2, 0)],
      playerTotal: 6,
      adversaryTotal: 2,
    });
    const rows = composeArenaRows(lopsided, bands);
    const sequence = arenaDuelSequence(rows, lopsided);

    expect(sequence.pairs).toHaveLength(1);
    expect(sequence.pairs[0]).toMatchObject({
      attackerCardId: 'p1',
      defenderCardId: 'a1',
    });
    // The extra winning cards still settle truthfully — no invented opponent.
    expect(sequence.stragglers.map((card) => card.cardId)).toEqual(['p2', 'p3']);
    expect(sequence.stragglers.every((card) => card.side === 'player')).toBe(true);
    expect(sequence.stragglers.map((card) => card.finalStrength)).toEqual([2, 3]);
  });

  it('plays the pairs one at a time in the planned order and completes after the last (AC1/AC2/AC5)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const rows = composeArenaRows(twoEach, bands);
    const sequence = arenaDuelSequence(rows, twoEach);
    const played: Array<Record<string, unknown>> = [];
    const onComplete = vi.fn();
    vi.spyOn(animator, 'duelExchange').mockImplementation((options) => {
      played.push(options as unknown as Record<string, unknown>);
    });

    const combatant = (cardId: string) => ({
      cardId,
      side: 'player' as const,
      slotIndex: 2,
      sprite: { x: 0, y: 0, setScale: vi.fn() },
      displayedStrength: 1,
    });

    animator.duelPairs({
      sequence,
      resolvePair: (pair) => ({
        attacker: combatant(pair.attackerCardId) as never,
        defender: combatant(pair.defenderCardId) as never,
      }),
      onComplete,
    });

    // Only the first pair has struck: the arena fights pair by pair.
    expect(played).toHaveLength(1);
    expect(played[0]).toMatchObject({ attackerFinalStrength: 1, defenderFinalStrength: 0 });
    expect(onComplete).not.toHaveBeenCalled();

    // The first pair completing hands over to the second.
    (played[0]!.onComplete as () => void)();
    expect(played).toHaveLength(2);
    // The second pair completes the recorded resolution.
    (played[1]!.onComplete as () => void)();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('skips a pair with no live sprites rather than inventing motion (AC5)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const sequence = arenaDuelSequence(composeArenaRows(twoEach, bands), twoEach);
    const played: unknown[] = [];
    vi.spyOn(animator, 'duelExchange').mockImplementation((options) => {
      played.push(options);
    });
    animator.duelPairs({
      sequence,
      // The first pair's sprites are gone; the second pair is still staged.
      resolvePair: (pair) => (pair.defenderCardId === 'a-weak' ? undefined : ({
        attacker: { cardId: pair.attackerCardId, side: 'player', slotIndex: 2, sprite: { x: 0, y: 0, setScale: vi.fn() }, displayedStrength: 1 } as never,
        defender: { cardId: pair.defenderCardId, side: 'adversary', slotIndex: 2, sprite: { x: 0, y: 0, setScale: vi.fn() }, displayedStrength: 1 } as never,
      })),
    });
    expect(played).toHaveLength(1);
  });

  it('plays a tie as one mutual attack exchange and crumbles both ties (AC4)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, makeSoundManager());
    const tieStep = step({
      playerMembers: [member('p1', 3, 0)],
      adversaryMembers: [member('a1', 3, 0)],
      tie: true,
      outcome: 'tie',
      winner: null,
      loser: null,
      loserCardId: null,
      removedCardIds: ['p1', 'a1'],
    });
    const sequence = arenaDuelSequence(composeArenaRows(tieStep, bands), tieStep);
    const duelSpy = vi.spyOn(animator, 'duelExchange');
    const playerSprite = { x: 100, y: 500, setScale: vi.fn() };
    const adversarySprite = { x: 100, y: 200, setScale: vi.fn() };
    const onComplete = vi.fn();

    animator.duelPairs({
      sequence,
      resolvePair: (pair) => ({
        attacker: {
          cardId: pair.attackerCardId,
          side: pair.attackerSide,
          slotIndex: 2,
          sprite: playerSprite as never,
          displayedStrength: 3,
        },
        defender: {
          cardId: pair.defenderCardId,
          side: pair.defenderSide,
          slotIndex: 2,
          sprite: adversarySprite as never,
          displayedStrength: 3,
        },
      }),
      onComplete,
    });

    // A draw fights through the same exchange beat as a decided step — one
    // mutual clash that carries both cards to zero.
    expect(duelSpy).toHaveBeenCalledTimes(1);
    expect(duelSpy.mock.calls[0]![0]).toMatchObject({
      attackerFinalStrength: 0,
      defenderFinalStrength: 0,
      mutualDestruction: true,
    });
  });
});

// ── All-participant arena rows and attacks (parent AC4/AC5/AC6, RISE-0MXUB0U000093BZY) ──
//
// Test-first slice authored **before** the full-participant arena lands
// (RISE-0MXUB0ULW007RC7A row composition, RISE-0MXUB0V7M0068KB9 attack
// choreography). Specs that fail on today's build are red-marked `it.fails` —
// the repo's test-first convention (RISE-0MV5QQZDD00112QN) — and the
// implementation children flip them to `it` once the contract holds.
//
// The contract pinned here (parent AC4/AC5/AC6):
//
// - `composeArenaRows` stages every member of both contested stacks and every
//   member of each contributing support stack on both sides, including cards
//   the resolution removes and cards that absorb no damage. A multi-member
//   support stack is expanded from the rules record (its `memberStrengths` and
//   the member ids the exchange names), never collapsed to one representative.
// - The composed row is deterministic: weakest → strongest with record order
//   breaking ties, and a deep stack on both sides still seats every member
//   readably inside the existing layout anchors.
// - `arenaDuelSequence` gives every staged participant an attacker beat at
//   least once — after the record-driven absorption pairs and without
//   disturbing them — while every displayed strength and removal still comes
//   from the resolution record.
// - Under reduced motion the same information is presented statically: every
//   staged participant still attacks in the sequence and settles at its
//   recorded final value (or is removed), with no travel.

describe('all-participant arena rows and attacks (parent AC4/AC5/AC6, RISE-0MXUB0U000093BZY)', () => {
  const layout = createTheRisingLayout(THE_RISING_LAYOUT, THE_RISING_VIEWPORT);
  const bands = {
    adversaryRow: layout.arena.adversaryRow,
    playerRow: layout.arena.playerRow,
  };

  /** A resolution-record member, bottom → top within its stack. */
  function member(cardId: string, strength: number, stackIndex: number): FaceOffStackMember {
    return { cardId, strength, deathYear: 1000 + stackIndex, stackIndex };
  }

  interface SupportFixture {
    readonly cardId: string;
    readonly slotIndex: number;
    readonly memberStrengths: readonly number[];
  }

  /** A support read-out whose helpers are multi-member stacks (memberStrengths). */
  function support(helpers: readonly SupportFixture[]): SupportBonus {
    const totalStrength = helpers.reduce(
      (total, helper) =>
        total + helper.memberStrengths.reduce((sum, strength) => sum + strength, 0),
      0,
    );
    return {
      helpers: helpers.map((helper) => ({
        cardId: helper.cardId,
        slotIndex: helper.slotIndex,
        strength: helper.memberStrengths.reduce((sum, strength) => sum + strength, 0),
        memberStrengths: [...helper.memberStrengths],
      })),
      helperIds: helpers.map((helper) => helper.cardId),
      totalStrength,
      bonus: totalStrength,
    };
  }

  const emptySupport = support([]);

  /** A minimal resolution step; every composed field comes from the overrides. */
  function step(overrides: Partial<ImmediateFaceOffStep> = {}): ImmediateFaceOffStep {
    return {
      slotIndex: 2,
      playerId: 'player-top',
      adversaryId: 'adversary-top',
      playerStrength: 2,
      adversaryStrength: 2,
      playerMembers: [],
      adversaryMembers: [],
      playerBaseStrength: 2,
      adversaryBaseStrength: 2,
      playerSupport: emptySupport,
      adversarySupport: emptySupport,
      playerTotal: 2,
      adversaryTotal: 2,
      tie: false,
      outcome: 'player',
      winner: 'player',
      loser: 'adversary',
      loserCardId: null,
      playerVp: 0,
      adversaryVp: 0,
      bothCardVp: false,
      ownStrengthVp: 0,
      removedCardIds: [],
      disposals: [],
      exchange: {
        player: { dealt: 0, absorbed: [], discarded: 0 },
        adversary: { dealt: 0, absorbed: [], discarded: 0 },
      },
      shifted: false,
      ...overrides,
    };
  }

  interface RowCardFixture {
    readonly cardId: string;
    readonly side: 'player' | 'adversary';
    readonly strength: number;
    readonly role: 'contesting' | 'supporter';
    readonly slotIndex: number;
    readonly removed: boolean;
    readonly seat: { readonly x: number; readonly y: number };
  }

  /**
   * A decided player win at slot 2 with participants on both sides:
   *
   * - player contested `p-weak` (1) + `p-champ` (3); supporters `p-ally`
   *   (1, slot 1) and a two-member `p-band` stack [1, 3] (slot 3);
   * - adversary contested `a-weak` (1) + `a-champ` (2); a two-member `a-band`
   *   stack [1, 2] (slot 1).
   *
   * The adversary's 6 damage wipes the player's contested stack and spills to
   * `p-ally` (removed) and `p-band`'s weakest member (removed); `p-band`'s
   * 3-strength top card absorbs nothing and survives — the zero-damage
   * supporter. The player's 9 damage removes every adversary participant. No
   * `strengthReductions` remainder is needed: every survivor is untouched.
   */
  function allParticipantStep(): ImmediateFaceOffStep {
    return step({
      slotIndex: 2,
      playerId: 'p-champ',
      adversaryId: 'a-champ',
      playerStrength: 4,
      adversaryStrength: 3,
      playerMembers: [member('p-weak', 1, 0), member('p-champ', 3, 1)],
      adversaryMembers: [member('a-weak', 1, 0), member('a-champ', 2, 1)],
      playerBaseStrength: 4,
      adversaryBaseStrength: 3,
      playerSupport: support([
        { cardId: 'p-ally', slotIndex: 1, memberStrengths: [1] },
        { cardId: 'p-band-top', slotIndex: 3, memberStrengths: [1, 3] },
      ]),
      adversarySupport: support([
        { cardId: 'a-band-top', slotIndex: 1, memberStrengths: [1, 2] },
      ]),
      playerTotal: 9,
      adversaryTotal: 6,
      outcome: 'player',
      winner: 'player',
      loser: 'adversary',
      loserCardId: 'a-champ',
      playerVp: 0,
      adversaryVp: 0,
      // Every member both sides lose: all of the adversary's cards and the
      // player's contested pair, removed ally and weakest band member. The
      // surviving zero-damage supporter `p-band-top` is deliberately absent.
      removedCardIds: [
        'p-weak',
        'p-champ',
        'p-ally',
        'p-band-low',
        'a-weak',
        'a-champ',
        'a-band-low',
        'a-band-top',
      ],
      exchange: {
        player: {
          dealt: 9,
          absorbed: [
            {
              cardId: 'p-weak',
              side: 'player',
              slotIndex: 2,
              stackIndex: 0,
              strengthBefore: 1,
              strengthAfter: 0,
              removed: true,
            },
            {
              cardId: 'p-champ',
              side: 'player',
              slotIndex: 2,
              stackIndex: 1,
              strengthBefore: 3,
              strengthAfter: 0,
              removed: true,
            },
            {
              cardId: 'p-ally',
              side: 'player',
              slotIndex: 1,
              stackIndex: 0,
              strengthBefore: 1,
              strengthAfter: 0,
              removed: true,
            },
            {
              cardId: 'p-band-low',
              side: 'player',
              slotIndex: 3,
              stackIndex: 0,
              strengthBefore: 1,
              strengthAfter: 0,
              removed: true,
            },
          ],
          discarded: 0,
        },
        adversary: {
          dealt: 6,
          absorbed: [
            {
              cardId: 'a-weak',
              side: 'adversary',
              slotIndex: 2,
              stackIndex: 0,
              strengthBefore: 1,
              strengthAfter: 0,
              removed: true,
            },
            {
              cardId: 'a-champ',
              side: 'adversary',
              slotIndex: 2,
              stackIndex: 1,
              strengthBefore: 2,
              strengthAfter: 0,
              removed: true,
            },
            {
              cardId: 'a-band-low',
              side: 'adversary',
              slotIndex: 1,
              stackIndex: 0,
              strengthBefore: 1,
              strengthAfter: 0,
              removed: true,
            },
            {
              cardId: 'a-band-top',
              side: 'adversary',
              slotIndex: 1,
              stackIndex: 1,
              strengthBefore: 2,
              strengthAfter: 0,
              removed: true,
            },
          ],
          discarded: 3,
        },
      },
    });
  }

  /**
   * A deep stack on **both** sides: four contested members and two two-member
   * support stacks each (8 row cards per row), so the row must stay readable
   * (every seat inside the band, centred, distinct) where an even pitch would
   * be tight.
   */
  function deepStackStep(): ImmediateFaceOffStep {
    return step({
      slotIndex: 2,
      playerId: 'p-4',
      adversaryId: 'a-4',
      playerStrength: 8,
      adversaryStrength: 8,
      playerMembers: [
        member('p-1', 2, 0),
        member('p-2', 1, 1),
        member('p-3', 2, 2),
        member('p-4', 3, 3),
      ],
      adversaryMembers: [
        member('a-1', 1, 0),
        member('a-2', 2, 1),
        member('a-3', 2, 2),
        member('a-4', 3, 3),
      ],
      playerBaseStrength: 8,
      adversaryBaseStrength: 8,
      playerSupport: support([
        { cardId: 'p-left-top', slotIndex: 1, memberStrengths: [1, 2] },
        { cardId: 'p-right-top', slotIndex: 3, memberStrengths: [2, 3] },
      ]),
      adversarySupport: support([
        { cardId: 'a-left-top', slotIndex: 1, memberStrengths: [1, 1] },
        { cardId: 'a-right-top', slotIndex: 3, memberStrengths: [2, 3] },
      ]),
      playerTotal: 16,
      adversaryTotal: 15,
      outcome: 'player',
      winner: 'player',
      loser: 'adversary',
      loserCardId: 'a-4',
    });
  }

  /** The strength the resolution record leaves a staged card at. */
  function recordedFinal(
    record: ImmediateFaceOffStep,
    card: { readonly cardId: string; readonly side: 'player' | 'adversary'; readonly strength: number },
  ): number {
    if (record.removedCardIds.includes(card.cardId)) return 0;
    const reduction = record.strengthReductions?.find(
      (entry) => entry.cardId === card.cardId && entry.side === card.side,
    );
    return reduction ? reduction.strengthAfter : card.strength;
  }

  it('stages every contested and support member on both sides, removed cards included (parent AC4)', () => {
    const record = allParticipantStep();
    const rows = composeArenaRows(record, bands);
    const player = rows.player as readonly RowCardFixture[];
    const adversary = rows.adversary as readonly RowCardFixture[];

    // Player row: 2 contested + p-ally + the two p-band members = 5 seats.
    expect(player).toHaveLength(5);
    // Adversary row: 2 contested + the two a-band members = 4 seats.
    expect(adversary).toHaveLength(4);

    // Every contested member is seated, removed members flagged for the exit.
    for (const id of ['p-weak', 'p-champ']) {
      const card = player.find((entry) => entry.cardId === id);
      expect(card, `player contested ${id}`).toBeDefined();
      expect(card!.role).toBe('contesting');
      expect(card!.slotIndex).toBe(record.slotIndex);
      expect(card!.removed).toBe(true);
    }
    for (const id of ['a-weak', 'a-champ']) {
      const card = adversary.find((entry) => entry.cardId === id);
      expect(card, `adversary contested ${id}`).toBeDefined();
      expect(card!.role).toBe('contesting');
      expect(card!.slotIndex).toBe(record.slotIndex);
      expect(card!.removed).toBe(true);
    }

    // The single-member removed supporter is staged too, at its own slot.
    const ally = player.find((entry) => entry.cardId === 'p-ally');
    expect(ally, 'the removed p-ally supporter is staged').toBeDefined();
    expect(ally).toMatchObject({
      role: 'supporter',
      slotIndex: 1,
      strength: 1,
      removed: true,
    });

    // Both sides expand a multi-member supporting stack into every member, not
    // one representative: 2 cards per band helper with the record's strengths.
    for (const [row, slotIndex, expectedStrengths] of [
      [player, 3, [1, 3]] as const,
      [adversary, 1, [1, 2]] as const,
    ]) {
      const band = row.filter(
        (entry) => entry.role === 'supporter' && entry.slotIndex === slotIndex,
      );
      expect(band, `support stack at slot ${slotIndex} expands to both members`).toHaveLength(2);
      expect(band.map((entry) => entry.strength).sort((a, b) => a - b)).toEqual([...expectedStrengths]);
      expect(new Set(band.map((entry) => entry.cardId)).size).toBe(2);
    }

    // The representative and every member id the exchange names are staged.
    const playerIds = player.map((entry) => entry.cardId);
    const adversaryIds = adversary.map((entry) => entry.cardId);
    for (const id of ['p-band-top', 'p-band-low']) {
      expect(playerIds, `player band member ${id} is staged`).toContain(id);
    }
    for (const id of ['a-band-top', 'a-band-low']) {
      expect(adversaryIds, `adversary band member ${id} is staged`).toContain(id);
    }

    // Removing the record removes each card's flag: p-band-top is the
    // zero-damage supporter that survives, so it is staged and not removed.
    const survivor = player.find((entry) => entry.cardId === 'p-band-top');
    expect(survivor, 'the zero-damage supporter is staged').toBeDefined();
    expect(survivor).toMatchObject({ role: 'supporter', slotIndex: 3, strength: 3, removed: false });
    for (const removedId of ['p-band-low']) {
      expect(player.find((entry) => entry.cardId === removedId)?.removed).toBe(true);
    }
    for (const removedId of ['a-band-low', 'a-band-top']) {
      expect(adversary.find((entry) => entry.cardId === removedId)?.removed).toBe(true);
    }
  });

  it('orders every participant weakest-first with a deterministic record-order tie-break (parent AC4)', () => {
    const record = allParticipantStep();
    const rows = composeArenaRows(record, bands);
    const player = rows.player as readonly RowCardFixture[];
    const adversary = rows.adversary as readonly RowCardFixture[];

    // Weakest → strongest across the whole row, weakest at the left.
    expect(player.map((card) => card.strength)).toEqual([1, 1, 1, 3, 3]);
    expect(adversary.map((card) => card.strength)).toEqual([1, 1, 2, 2]);
    for (const row of [player, adversary]) {
      for (let index = 1; index < row.length; index += 1) {
        expect(row[index]!.seat.x).toBeGreaterThan(row[index - 1]!.seat.x);
      }
    }

    // Equal strengths keep the record's order: contested stack bottom → top
    // before supporters left → right, and within a support stack bottom → top.
    expect(player.map((card) => card.cardId).slice(0, 2)).toEqual(['p-weak', 'p-ally']);
    // p-champ (contested) precedes p-band-top (supporter) at equal strength 3.
    expect(player[3]).toMatchObject({ cardId: 'p-champ', strength: 3, role: 'contesting' });
    expect(player[4]).toMatchObject({ cardId: 'p-band-top', strength: 3, role: 'supporter' });
    // a-champ (contested, 2) precedes a-band-top (supporter, 2).
    expect(adversary[2]).toMatchObject({ cardId: 'a-champ', strength: 2, role: 'contesting' });
    expect(adversary[3]).toMatchObject({ cardId: 'a-band-top', strength: 2, role: 'supporter' });

    // Composing the same record twice yields the identical row.
    expect(composeArenaRows(record, bands)).toEqual(rows);
  });

  it('seats real lower support member ids from the exchange record and board context, never synthetic -low ids (parent AC4)', () => {
    // Gate fixture shape: the helper's representative is `aoife-mac-murrough`
    // (top, strength 1), while its bottom member is the real card
    // `diarmait-mac-murchada` (strength 2). The exchange names the real id; a
    // record without it can supply the id through the board context.
    const record = step({
      slotIndex: 2,
      playerId: 'p-champ',
      adversaryId: 'a-champ',
      playerStrength: 3,
      adversaryStrength: 2,
      playerMembers: [member('p-champ', 3, 0)],
      adversaryMembers: [member('a-champ', 2, 0)],
      playerSupport: support([
        { cardId: 'aoife-mac-murrough', slotIndex: 1, memberStrengths: [2, 1] },
      ]),
      adversarySupport: support([
        { cardId: 'henry-ii', slotIndex: 1, memberStrengths: [1, 1] },
      ]),
      removedCardIds: ['diarmait-mac-murchada', 'henry-ii'],
      exchange: {
        player: {
          dealt: 3,
          absorbed: [
            {
              cardId: 'diarmait-mac-murchada',
              side: 'player',
              slotIndex: 1,
              stackIndex: 0,
              strengthBefore: 2,
              strengthAfter: 0,
              removed: true,
            },
          ],
          discarded: 0,
        },
        adversary: {
          dealt: 2,
          absorbed: [],
          discarded: 0,
        },
      },
    });
    const fromExchange = composeArenaRows(record, bands);
    expect(fromExchange.player.map((card) => card.cardId).sort()).toEqual([
      'aoife-mac-murrough',
      'diarmait-mac-murchada',
      'p-champ',
    ].sort());
    expect(
      fromExchange.player.find((card) => card.cardId === 'diarmait-mac-murchada')?.removed,
    ).toBe(true);

    // An undamaged lower member is absent from the exchange, so the caller's
    // mechanics-state context resolves it — the same real id, still flagged
    // from the removal set and never a derived `-low` handle.
    const survivor = step({
      slotIndex: 2,
      playerId: 'p-champ',
      adversaryId: 'a-champ',
      playerStrength: 6,
      adversaryStrength: 2,
      playerMembers: [member('p-champ', 3, 0)],
      adversaryMembers: [member('a-champ', 2, 0)],
      playerSupport: support([
        { cardId: 'aoife-mac-murrough', slotIndex: 1, memberStrengths: [2, 1] },
      ]),
      adversarySupport: support([
        { cardId: 'henry-ii', slotIndex: 1, memberStrengths: [1, 1] },
      ]),
      removedCardIds: ['henry-ii'],
    });
    const fromContext = composeArenaRows(survivor, bands, {
      supporterCardId: (side, slotIndex, stackIndex) => {
        if (slotIndex !== 1) return undefined;
        if (side === 'player') {
          return ['diarmait-mac-murchada', 'aoife-mac-murrough'][stackIndex];
        }
        return ['henry-ii', 'william-marshal'][stackIndex];
      },
    });
    const playerIds = fromContext.player.map((card) => card.cardId);
    const adversaryIds = fromContext.adversary.map((card) => card.cardId);
    expect(playerIds).toContain('diarmait-mac-murchada');
    expect(playerIds).toContain('aoife-mac-murrough');
    expect(adversaryIds).toContain('henry-ii');
    expect(adversaryIds).toContain('william-marshal');
    expect([...playerIds, ...adversaryIds].some((id) => id.includes('-low'))).toBe(false);
    expect(
      fromContext.adversary.find((card) => card.cardId === 'henry-ii')?.removed,
    ).toBe(true);
    expect(
      fromContext.player.find((card) => card.cardId === 'diarmait-mac-murchada')?.removed,
    ).toBe(false);
  });

  it('seats a deep stack on both sides readably within the row bands (parent AC4)', () => {
    const record = deepStackStep();
    const rows = composeArenaRows(record, bands);
    const player = rows.player as readonly RowCardFixture[];
    const adversary = rows.adversary as readonly RowCardFixture[];

    expect(player).toHaveLength(8);
    expect(adversary).toHaveLength(8);
    // Every deep participant is seated: the full strength multiset per row.
    expect(player.map((card) => card.strength).sort((a, b) => a - b)).toEqual(
      [1, 1, 2, 2, 2, 2, 3, 3],
    );
    expect(adversary.map((card) => card.strength).sort((a, b) => a - b)).toEqual(
      [1, 1, 1, 2, 2, 2, 3, 3],
    );
    for (const id of ['p-1', 'p-2', 'p-3', 'p-4']) {
      expect(player.map((card) => card.cardId)).toContain(id);
    }
    for (const id of ['a-1', 'a-2', 'a-3', 'a-4']) {
      expect(adversary.map((card) => card.cardId)).toContain(id);
    }

    for (const [row, band] of [
      [player, bands.playerRow] as const,
      [adversary, bands.adversaryRow] as const,
    ]) {
      // Seated inside the band's existing layout anchors, on finite coords.
      for (const card of row) {
        expect(Number.isFinite(card.seat.x)).toBe(true);
        expect(Number.isFinite(card.seat.y)).toBe(true);
        expect(card.seat.x).toBeGreaterThanOrEqual(band.bounds.x);
        expect(card.seat.x).toBeLessThanOrEqual(band.bounds.x + (band.bounds.width ?? 0));
        expect(card.seat.y).toBeGreaterThanOrEqual(band.bounds.y);
        expect(card.seat.y).toBeLessThanOrEqual(band.bounds.y + (band.bounds.height ?? 0));
      }
      // Every seat is distinct (no two participants share a position) and the
      // row stays within the band's usable width, centred on it.
      expect(new Set(row.map((card) => `${card.seat.x}:${card.seat.y}`)).size).toBe(row.length);
      const xs = row.map((card) => card.seat.x);
      expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(band.maxWidth + 1e-6);
      expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(band.center.x, 5);
      // Weakest-first ordering holds all the way across the deep row.
      const strengths = row.map((card) => card.strength);
      expect(strengths).toEqual([...strengths].sort((a, b) => a - b));
    }

    // The two rows stay in their own bands: adversary above, player below.
    expect(Math.max(...adversary.map((card) => card.seat.y)))
      .toBeLessThan(Math.min(...player.map((card) => card.seat.y)));
    // Deterministic for the same record.
    expect(composeArenaRows(record, bands)).toEqual(rows);
  });

  it('gives every staged participant an attack beat without disturbing the record pairs (parent AC5)', () => {
    const record = allParticipantStep();
    const rows = composeArenaRows(record, bands);
    const player = rows.player as readonly RowCardFixture[];
    const adversary = rows.adversary as readonly RowCardFixture[];
    const sequence = arenaDuelSequence(rows, record);

    // The record's absorption exchange is the unchanged sequence: one pair per
    // absorbed damage point, in absorption order on both sides.
    expect(
      sequence.pairs.map((pair) => [pair.attackerCardId, pair.defenderCardId]),
    ).toEqual([
      ['p-weak', 'a-weak'],
      ['p-champ', 'a-champ'],
      ['p-champ', 'a-champ'],
      ['p-champ', 'a-band-low'],
      ['p-ally', 'a-band-top'],
      ['p-band-low', 'a-band-top'],
    ]);

    // Every staged participant — supporting cards and undamaged cards included
    // — attacks at least once: a paired attacker slashes, a paired defender
    // counter-strikes, and every unpaired straggler plays its support attack
    // beat (RISE-0MXUB0V7M0068KB9).
    const attackers = new Set(
      sequence.pairs.map((pair) => `${pair.attackerSide}:${pair.attackerCardId}`),
    );
    const combatants = new Set(
      sequence.pairs.flatMap((pair) => [
        `${pair.attackerSide}:${pair.attackerCardId}`,
        `${pair.defenderSide}:${pair.defenderCardId}`,
      ]),
    );
    const supportAttackers = new Set(
      sequence.stragglers.map((straggler) => `${straggler.side}:${straggler.cardId}`),
    );
    const attackCoverage = new Set([...combatants, ...supportAttackers]);
    for (const card of [...player, ...adversary]) {
      expect(
        attackCoverage.has(`${card.side}:${card.cardId}`),
        `${card.side}:${card.cardId} attacks at least once`,
      ).toBe(true);
    }
    // Named explicitly: the zero-damage surviving supporter plays a support
    // attack beat, the removed ally is a paired attacker, and the adversary
    // supporter counter-strikes as a paired defender.
    expect(supportAttackers.has('player:p-band-top')).toBe(true);
    expect(attackers.has('player:p-ally')).toBe(true);
    expect(combatants.has('adversary:a-band-top')).toBe(true);

    // Every value still comes from the resolution record: both combatants are
    // staged on their own side, from opposite sides, each exchange lands on a
    // recorded strength no higher than the card's composed value, and the last
    // exchange a card fights ends on its recorded final strength (0 when
    // removed); an unpaired survivor keeps its composed recorded strength.
    const staged = new Map(
      [...player, ...adversary].map((card) => [`${card.side}:${card.cardId}`, card] as const),
    );
    const lastPairStrength = new Map<string, number>();
    for (const pair of sequence.pairs) {
      const attacker = staged.get(`${pair.attackerSide}:${pair.attackerCardId}`);
      const defender = staged.get(`${pair.defenderSide}:${pair.defenderCardId}`);
      expect(attacker, `attacker ${pair.attackerCardId} is staged`).toBeDefined();
      expect(defender, `defender ${pair.defenderCardId} is staged`).toBeDefined();
      expect(pair.attackerSide).not.toBe(pair.defenderSide);
      expect(pair.attackerFinalStrength).toBeLessThanOrEqual(attacker!.strength);
      expect(pair.defenderFinalStrength).toBeLessThanOrEqual(defender!.strength);
      lastPairStrength.set(
        `${pair.attackerSide}:${pair.attackerCardId}`,
        pair.attackerFinalStrength,
      );
      lastPairStrength.set(
        `${pair.defenderSide}:${pair.defenderCardId}`,
        pair.defenderFinalStrength,
      );
    }
    for (const card of [...player, ...adversary]) {
      const key = `${card.side}:${card.cardId}`;
      const finalStrength = recordedFinal(record, card);
      if (lastPairStrength.has(key)) {
        expect(lastPairStrength.get(key), `${key} ends on its recorded final strength`)
          .toBe(finalStrength);
      } else {
        expect(card.strength, `${key} unpaired survivor keeps its recorded strength`)
          .toBe(finalStrength);
      }
    }

    // Deterministic from the same rows and record.
    expect(arenaDuelSequence(rows, record)).toEqual(sequence);
  });

  it('presents every participant statically and resolves every attack beat under reduced motion (parent AC6)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const record = allParticipantStep();
    const rows = composeArenaRows(record, bands);
    const player = rows.player as readonly RowCardFixture[];
    const adversary = rows.adversary as readonly RowCardFixture[];
    const sequence = arenaDuelSequence(rows, record);
    const duelSpy = vi.spyOn(animator, 'duelExchange');
    const onStrengthChange = vi.fn();
    const onRemove = vi.fn();
    const onComplete = vi.fn();

    animator.duelPairs({
      sequence,
      resolvePair: () => {
        throw new Error('the static path must not stage a fight');
      },
      onStrengthChange,
      onRemove,
      onComplete,
    });

    // No duel beat, no tween: nothing travels under reduced motion.
    expect(duelSpy).not.toHaveBeenCalled();
    expect(scene.tweens.add).not.toHaveBeenCalled();

    // The rows still seat every participant and each one still attacks in the
    // sequence the static path consumes: a paired attacker or counter-striking
    // defender, or an unpaired straggler's support attack beat.
    expect(player).toHaveLength(5);
    expect(adversary).toHaveLength(4);
    const staticCoverage = new Set([
      ...sequence.pairs.flatMap((pair) => [
        `${pair.attackerSide}:${pair.attackerCardId}`,
        `${pair.defenderSide}:${pair.defenderCardId}`,
      ]),
      ...sequence.stragglers.map((straggler) => `${straggler.side}:${straggler.cardId}`),
    ]);
    for (const card of [...player, ...adversary]) {
      expect(
        staticCoverage.has(`${card.side}:${card.cardId}`),
        `${card.side}:${card.cardId} still attacks statically`,
      ).toBe(true);
    }

    // The same information is painted without motion: every staged participant
    // is either removed or repainted once at its recorded final strength.
    const painted = new Map<string, { strength: number; slotIndex: number }>();
    for (const call of onStrengthChange.mock.calls) {
      painted.set(`${String(call[1])}:${String(call[0])}`, {
        strength: Number(call[3]),
        slotIndex: Number(call[2]),
      });
    }
    const removed = new Map<string, number>();
    for (const call of onRemove.mock.calls) {
      removed.set(`${String(call[1])}:${String(call[0])}`, Number(call[2]));
    }
    for (const card of [...player, ...adversary]) {
      const key = `${card.side}:${card.cardId}`;
      const finalStrength = recordedFinal(record, card);
      if (finalStrength === 0) {
        expect(removed.get(key), `${key} is removed on the static path`).toBe(card.slotIndex);
      } else {
        expect(painted.get(key), `${key} is painted at its recorded value`).toEqual({
          strength: finalStrength,
          slotIndex: card.slotIndex,
        });
      }
    }
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});

// ── Arena straggler exit beat (parent AC1/AC2, test slice RISE-0MWOW2JCL009K0WD) ──
//
// Test slice RISE-0MWOW2JCL009K0WD pinned this contract **before** the
// implementation existed (RISE-0MWOW3NGQ000NSOE consumes `ArenaDuelSequence`'s
// stragglers in `duelPairs`). It shipped red-marked `it.fails` — the repo's
// test-first convention (RISE-0MV5QQZDD00112QN) — keeping the suite green while
// the feature was missing; RISE-0MWOW3NGQ000NSOE landed the straggler exit and
// flipped every spec below to `it`, so they now pin the shipped behaviour.
//
// The contract pinned here, from the parent ACs:
//
// - every straggler the record **removes** leaves where it stands with the
//   two-phase crumple-and-throw exit (parent AC1/AC2) — the same visible exit a
//   paired duel defender already plays;
// - a straggler the record **keeps** is never faded or dropped (AC4);
// - under reduced motion nothing travels: the straggler is hidden on the
//   commit tick through `onRemove`, with no crumple/throw tween (AC3);
// - a straggler whose sprite is missing is skipped gracefully — no tween, no
//   error, and the sequence still settles (AC5).

/**
 * `duelPairs` with the straggler-exit seam RISE-0MWOW3NGQ000NSOE adds (parent
 * AC1/AC2): the caller resolves each planned straggler onto its live arena
 * sprite, exactly as `resolvePair` resolves a combatant pair. Optional, so a
 * caller that cannot stage a straggler (or an older stub) skips it gracefully.
 */
interface ArenaStragglerExitOptions extends ArenaDuelPairsOptions {
  readonly resolveStraggler?: (
    straggler: ArenaDuelStraggler,
  ) => RisingCardTarget | undefined;
}

interface StragglerExitAnimatorApi {
  duelPairs(options: ArenaStragglerExitOptions): void;
}

/** The animator as the straggler-exit-bearing type (the seam does not exist yet). */
function asStragglerExitAnimator(animator: TheRisingAnimator): StragglerExitAnimatorApi {
  return animator as unknown as StragglerExitAnimatorApi;
}

/** A minimal arena card sprite standing in for a staged row card. */
interface ArenaRowSprite {
  x: number;
  y: number;
  setScale: ReturnType<typeof vi.fn>;
}

/**
 * Every tween scheduled against `target` that paints the crumple phase
 * (scale and alpha to zero) — the first half of the shared exit beat a paired
 * defender already plays.
 */
function crumbleTweensFor(
  scene: FakeScene,
  target: ArenaRowSprite,
): Array<Record<string, unknown>> {
  return scene.tweens.add.mock.calls
    .map(([options]) => options as Record<string, unknown>)
    .filter(
      (options) =>
        options.targets === (target as unknown as object)
        && options.scale === 0
        && options.alpha === 0,
    );
}

/**
 * Stub the private support-attack beat so the straggler-exit specs keep
 * pinning the exit contract alone (RISE-0MXUB0V7M0068KB9 inserts one support
 * beat per unpaired participant between the exchanges and the exit beats; the
 * beat's own choreography is pinned by the support-beat specs below).
 */
function stubSupportBeats(animator: TheRisingAnimator): void {
  vi.spyOn(
    animator as unknown as {
      playSupportAttackBeat(attacker: unknown, target: unknown, onComplete?: () => void): void;
    },
    'playSupportAttackBeat',
  ).mockImplementation((_attacker, _target, onComplete) => {
    onComplete?.();
  });
}

describe('arena straggler exit beat (parent AC1/AC2, test slice RISE-0MWOW2JCL009K0WD)', () => {
  const layout = createTheRisingLayout(THE_RISING_LAYOUT, THE_RISING_VIEWPORT);
  const bands = {
    adversaryRow: layout.arena.adversaryRow,
    playerRow: layout.arena.playerRow,
  };

  function member(cardId: string, strength: number, stackIndex: number): FaceOffStackMember {
    return { cardId, strength, deathYear: 1000 + stackIndex, stackIndex };
  }

  const emptySupport: SupportBonus = {
    helpers: [],
    helperIds: [],
    totalStrength: 0,
    bonus: 0,
  };

  function step(overrides: Partial<ImmediateFaceOffStep> = {}): ImmediateFaceOffStep {
    return {
      slotIndex: 2,
      playerId: 'p1',
      adversaryId: 'a1',
      playerStrength: 6,
      adversaryStrength: 5,
      playerMembers: [],
      adversaryMembers: [],
      playerBaseStrength: 6,
      adversaryBaseStrength: 5,
      playerSupport: emptySupport,
      adversarySupport: emptySupport,
      playerTotal: 6,
      adversaryTotal: 5,
      tie: false,
      outcome: 'adversary',
      winner: 'adversary',
      loser: 'player',
      loserCardId: 'p3',
      playerVp: 0,
      adversaryVp: 3,
      bothCardVp: false,
      ownStrengthVp: 0,
      removedCardIds: [],
      disposals: [],
      exchange: {
        player: { dealt: 0, absorbed: [], discarded: 0 },
        adversary: { dealt: 0, absorbed: [], discarded: 0 },
      },
      shifted: false,
      ...overrides,
    };
  }

  /**
   * The losing player row holds three cards against the winner's one, so the
   * record removes the two unpaired losers (`p2`, `p3`) as stragglers.
   */
  const lopsidedLoss = step({
    playerMembers: [member('p1', 1, 0), member('p2', 2, 1), member('p3', 3, 2)],
    adversaryMembers: [member('a1', 5, 0)],
    removedCardIds: ['p1', 'p2', 'p3'],
  });

  function makeArenaSprites(cardIds: readonly string[]): Map<string, ArenaRowSprite> {
    return new Map(
      cardIds.map((cardId) => [
        cardId,
        { x: 0, y: 0, setScale: vi.fn() } satisfies ArenaRowSprite,
      ]),
    );
  }

  /** The live combatants for a planned pair, resolved from the sprite table. */
  function combatantFor(
    cardId: string,
    side: 'player' | 'adversary',
    sprites: Map<string, ArenaRowSprite>,
  ): never {
    return {
      cardId,
      side,
      slotIndex: 2,
      sprite: sprites.get(cardId) as never,
      displayedStrength: 1,
    } as never;
  }

  it('crumbles every removed straggler where it stands, after the pairs resolve (AC1/AC2)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    stubSupportBeats(animator);
    const sequence = arenaDuelSequence(composeArenaRows(lopsidedLoss, bands), lopsidedLoss);
    // Fixture guard: the record removes both unpaired losers, not the winner.
    expect(sequence.stragglers.map((card) => [card.cardId, card.removed])).toEqual([
      ['p2', true],
      ['p3', true],
    ]);
    const sprites = makeArenaSprites(['p1', 'p2', 'p3', 'a1']);
    const played: Array<Record<string, unknown>> = [];
    vi.spyOn(animator, 'duelExchange').mockImplementation((options) => {
      played.push(options as unknown as Record<string, unknown>);
    });
    const onComplete = vi.fn();

    asStragglerExitAnimator(animator).duelPairs({
      sequence,
      resolvePair: (pair) => ({
        attacker: combatantFor(pair.attackerCardId, pair.attackerSide, sprites),
        defender: combatantFor(pair.defenderCardId, pair.defenderSide, sprites),
      }),
      resolveStraggler: (straggler) => sprites.get(straggler.cardId) as never,
      onComplete,
    });

    // The pairs fight first: no straggler leaves before the duel is resolved.
    expect(played).toHaveLength(1);
    expect(crumbleTweensFor(scene, sprites.get('p2')!)).toHaveLength(0);
    (played[0]!.onComplete as () => void)();

    // Each removed straggler plays the paired defender's exit beat where it
    // stands: the crumple, over the named duration and ease.
    for (const cardId of ['p2', 'p3']) {
      const crumbles = crumbleTweensFor(scene, sprites.get(cardId)!);
      expect(crumbles).toHaveLength(1);
      expect(crumbles[0]).toMatchObject({
        duration: RISING_CRUMBLE_DURATION,
        ease: 'Sine.in',
      });
    }
    // A card the record keeps never gets an exit beat.
    expect(crumbleTweensFor(scene, sprites.get('a1')!)).toHaveLength(0);

    // The sequence still settles once the exit beats land; the stragglers are
    // player-side cards, so each is thrown **down** away from the board.
    for (const [options] of scene.tweens.add.mock.calls) {
      (options as { onComplete?: () => void }).onComplete?.();
    }
    const stragglerThrows = scene.tweens.add.mock.calls
      .map(([options]) => options as Record<string, unknown>)
      .filter((options) => options.duration === RISING_THROW_DURATION);
    expect(stragglerThrows).toHaveLength(2);
    for (const options of stragglerThrows) {
      expect(options.y).toBe(RISING_THROW_DISTANCE);
    }
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('never fades a straggler the record keeps (AC4)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    stubSupportBeats(animator);
    // One decided record can only unbalance one row, so this spec pins the
    // discriminating rule at the `duelPairs` seam: a removed straggler and a
    // kept one stand side by side, and only the removed one may fade.
    const sequence: ArenaDuelSequence = {
      tie: false,
      pairs: [
        {
          attackerCardId: 'a1',
          defenderCardId: 'p1',
          attackerSide: 'adversary',
          defenderSide: 'player',
          attackerFinalStrength: 5,
          defenderFinalStrength: 0,
          attackerSlotIndex: 2,
          defenderSlotIndex: 2,
        },
      ],
      stragglers: [
        { cardId: 'p2', side: 'player', finalStrength: 2, removed: true },
        { cardId: 'p3', side: 'player', finalStrength: 3, removed: false },
      ],
    };
    const sprites = makeArenaSprites(['p1', 'p2', 'p3', 'a1']);
    const played: Array<Record<string, unknown>> = [];
    vi.spyOn(animator, 'duelExchange').mockImplementation((options) => {
      played.push(options as unknown as Record<string, unknown>);
    });
    const onComplete = vi.fn();

    asStragglerExitAnimator(animator).duelPairs({
      sequence,
      resolvePair: (pair) => ({
        attacker: combatantFor(pair.attackerCardId, pair.attackerSide, sprites),
        defender: combatantFor(pair.defenderCardId, pair.defenderSide, sprites),
      }),
      // Both stragglers' sprites are resolvable, so a blanket fade would show.
      resolveStraggler: (straggler) => sprites.get(straggler.cardId) as never,
      onComplete,
    });
    (played[0]!.onComplete as () => void)();

    // The removed straggler leaves with the crumble; the kept one is never
    // faded or dropped, and the sequence still settles.
    expect(crumbleTweensFor(scene, sprites.get('p2')!)).toHaveLength(1);
    expect(crumbleTweensFor(scene, sprites.get('p3')!)).toHaveLength(0);
    expect(scene.tweens.add).toHaveBeenCalledTimes(1);
    for (const [options] of scene.tweens.add.mock.calls) {
      (options as { onComplete?: () => void }).onComplete?.();
    }
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('hides removed stragglers on the commit tick under reduced motion, with no tween (AC3)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const sequence = arenaDuelSequence(composeArenaRows(lopsidedLoss, bands), lopsidedLoss);
    const sprites = makeArenaSprites(['p1', 'p2', 'p3', 'a1']);
    const duelSpy = vi.spyOn(animator, 'duelExchange');
    const onRemove = vi.fn();
    const onComplete = vi.fn();

    asStragglerExitAnimator(animator).duelPairs({
      sequence,
      resolvePair: () => {
        throw new Error('the static path must not stage a fight');
      },
      resolveStraggler: (straggler) => sprites.get(straggler.cardId) as never,
      onRemove,
      onComplete,
    });

    // Nothing travels: no duel beat, no crumble tween, and each removed card —
    // paired defender first, then the stragglers — is hidden on the commit tick.
    expect(duelSpy).not.toHaveBeenCalled();
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(onRemove.mock.calls.map((call) => [call[0], call[1]])).toEqual([
      ['p1', 'player'],
      ['p2', 'player'],
      ['p3', 'player'],
    ]);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('skips a removed straggler whose sprite is gone, without stalling (AC5)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    stubSupportBeats(animator);
    const sequence = arenaDuelSequence(composeArenaRows(lopsidedLoss, bands), lopsidedLoss);
    // p2 is still staged; p3's sprite has already left the board.
    const sprites = makeArenaSprites(['p1', 'p2', 'a1']);
    const played: Array<Record<string, unknown>> = [];
    vi.spyOn(animator, 'duelExchange').mockImplementation((options) => {
      played.push(options as unknown as Record<string, unknown>);
    });
    const onComplete = vi.fn();

    asStragglerExitAnimator(animator).duelPairs({
      sequence,
      resolvePair: (pair) => ({
        attacker: combatantFor(pair.attackerCardId, pair.attackerSide, sprites),
        defender: combatantFor(pair.defenderCardId, pair.defenderSide, sprites),
      }),
      resolveStraggler: (straggler) =>
        straggler.cardId === 'p3' ? undefined : (sprites.get(straggler.cardId) as never),
      onComplete,
    });
    (played[0]!.onComplete as () => void)();

    // The staged straggler still crumbles; the missing one is skipped with no
    // tween and no error, and the sequence settles regardless.
    const p2Crumbles = crumbleTweensFor(scene, sprites.get('p2')!);
    expect(p2Crumbles).toHaveLength(1);
    expect(p2Crumbles[0]).toMatchObject({ duration: RISING_CRUMBLE_DURATION });
    expect(crumbleTweensFor(scene, sprites.get('p3')!)).toHaveLength(0);
    for (const [options] of scene.tweens.add.mock.calls) {
      (options as { onComplete?: () => void }).onComplete?.();
    }
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});

// ── All-participant support attack beats (RISE-0MXUB0V7M0068KB9, AC1–AC5) ──
//
// Every staged participant performs at least one visible attack beat per
// face-off: the absorption record pairs fight the recorded exchanges, and
// every unpaired participant — a supporting card, a card the record absorbs
// no damage on — plays one **support attack beat**, ordered after the
// recorded exchanges and before the removed stragglers' exit beats. These
// specs pin the beat's ordering, its target resolution and fallback anchor,
// the derived fail-loud budget and the reduced-motion snap. The beat's
// sub-stage timing lives in the named constants in TheRisingConstants — the
// single source for the choreography and its derived budget.
describe('all-participant support attack beats (RISE-0MXUB0V7M0068KB9)', () => {
  /** A one-pair sequence with one kept and one removed straggler per side. */
  const mixedSequence: ArenaDuelSequence = {
    tie: false,
    pairs: [
      {
        attackerCardId: 'a1',
        defenderCardId: 'p1',
        attackerSide: 'adversary',
        defenderSide: 'player',
        attackerFinalStrength: 5,
        defenderFinalStrength: 0,
        attackerSlotIndex: 2,
        defenderSlotIndex: 2,
      },
    ],
    stragglers: [
      { cardId: 'p2', side: 'player', finalStrength: 2, removed: false },
      { cardId: 'a2', side: 'adversary', finalStrength: 1, removed: true },
    ],
  };

  /** A sequence whose pair keeps both cards and whose only straggler survives. */
  const keeperSequence: ArenaDuelSequence = {
    tie: false,
    pairs: [
      {
        attackerCardId: 'a1',
        defenderCardId: 'p1',
        attackerSide: 'adversary',
        defenderSide: 'player',
        attackerFinalStrength: 5,
        defenderFinalStrength: 1,
        attackerSlotIndex: 2,
        defenderSlotIndex: 2,
      },
    ],
    stragglers: [{ cardId: 'p2', side: 'player', finalStrength: 2, removed: false }],
  };

  function spritesFor(cardIds: readonly string[]): Map<string, ArenaRowSprite> {
    return new Map(
      cardIds.map((cardId) => [
        cardId,
        { x: 0, y: 0, setScale: vi.fn() } satisfies ArenaRowSprite,
      ]),
    );
  }

  function combatantFor(
    cardId: string,
    side: 'player' | 'adversary',
    sprites: Map<string, ArenaRowSprite>,
  ): never {
    return {
      cardId,
      side,
      slotIndex: 2,
      sprite: sprites.get(cardId) as never,
      displayedStrength: 1,
    } as never;
  }

  it('plays one support beat per unpaired participant, after the exchanges and before the exit beats, on both sides (AC1/AC5)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const beats: Array<{ attacker: RisingCardTarget; target: unknown }> = [];
    vi.spyOn(
      animator as unknown as {
        playSupportAttackBeat(
          attacker: RisingCardTarget,
          target: unknown,
          onComplete?: () => void,
        ): void;
      },
      'playSupportAttackBeat',
    ).mockImplementation((attacker, target, onComplete) => {
      beats.push({ attacker, target });
      onComplete?.();
    });
    const sprites = spritesFor(['p1', 'p2', 'a1', 'a2']);
    const played: Array<Record<string, unknown>> = [];
    vi.spyOn(animator, 'duelExchange').mockImplementation((options) => {
      played.push(options as unknown as Record<string, unknown>);
    });
    const supportPoint = { x: 123, y: 456 };
    const onComplete = vi.fn();

    asStragglerExitAnimator(animator).duelPairs({
      sequence: mixedSequence,
      resolvePair: (pair) => ({
        attacker: combatantFor(pair.attackerCardId, pair.attackerSide, sprites),
        defender: combatantFor(pair.defenderCardId, pair.defenderSide, sprites),
      }),
      resolveStraggler: (straggler) => sprites.get(straggler.cardId) as never,
      resolveSupportTarget: () => supportPoint,
      onComplete,
    });

    // No beat before the recorded exchanges resolve.
    expect(beats).toHaveLength(0);
    (played[0]!.onComplete as () => void)();

    // One beat per straggler, in sequence order, striking the resolved point —
    // the player-side keeper and the adversary-side removed card alike, so the
    // choreography is side-symmetric (AC5: one seam serves both initiators).
    expect(beats.map((beat) => beat.attacker)).toEqual([
      sprites.get('p2'),
      sprites.get('a2'),
    ]);
    expect(beats.every((beat) => beat.target === supportPoint)).toBe(true);

    // The removed straggler's exit beat lands only after every support beat.
    for (const [options] of scene.tweens.add.mock.calls) {
      (options as { onComplete?: () => void }).onComplete?.();
    }
    expect(crumbleTweensFor(scene, sprites.get('a2')!)).toHaveLength(1);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('falls back to the opposite row anchor when no standing foe resolves (AC1)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const beats: Array<{ attacker: RisingCardTarget; target: { x: number; y: number } }> = [];
    vi.spyOn(
      animator as unknown as {
        playSupportAttackBeat(
          attacker: RisingCardTarget,
          target: { x: number; y: number },
          onComplete?: () => void,
        ): void;
      },
      'playSupportAttackBeat',
    ).mockImplementation((attacker, target, onComplete) => {
      beats.push({ attacker, target });
      onComplete?.();
    });
    const sprites = spritesFor(['p1', 'p2', 'a1', 'a2']);
    const played: Array<Record<string, unknown>> = [];
    vi.spyOn(animator, 'duelExchange').mockImplementation((options) => {
      played.push(options as unknown as Record<string, unknown>);
    });
    const onComplete = vi.fn();

    asStragglerExitAnimator(animator).duelPairs({
      sequence: mixedSequence,
      resolvePair: (pair) => ({
        attacker: combatantFor(pair.attackerCardId, pair.attackerSide, sprites),
        defender: combatantFor(pair.defenderCardId, pair.defenderSide, sprites),
      }),
      resolveStraggler: (straggler) => sprites.get(straggler.cardId) as never,
      // No resolveSupportTarget: the beat must still play, towards the
      // opposite row's anchor.
      onComplete,
    });
    (played[0]!.onComplete as () => void)();

    expect(beats).toHaveLength(2);
    // The player-side straggler lunges towards the adversary row's anchor…
    expect(beats[0]!.target).toEqual({
      x: beats[0]!.attacker.x,
      y: RISING_ARENA_ADVERSARY_ROW_Y * THE_RISING_VIEWPORT.height,
    });
    // …and the adversary-side straggler towards the player row's.
    expect(beats[1]!.target).toEqual({
      x: beats[1]!.attacker.x,
      y: RISING_ARENA_PLAYER_ROW_Y * THE_RISING_VIEWPORT.height,
    });
  });

  it('drives the beat as lunge → hold → slash → return on the named durations (AC1/AC2)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const sprites = spritesFor(['p1', 'p2', 'a1']);
    const played: Array<Record<string, unknown>> = [];
    vi.spyOn(animator, 'duelExchange').mockImplementation((options) => {
      played.push(options as unknown as Record<string, unknown>);
    });
    const onComplete = vi.fn();

    asStragglerExitAnimator(animator).duelPairs({
      sequence: keeperSequence,
      resolvePair: (pair) => ({
        attacker: combatantFor(pair.attackerCardId, pair.attackerSide, sprites),
        defender: combatantFor(pair.defenderCardId, pair.defenderSide, sprites),
      }),
      resolveStraggler: (straggler) => sprites.get(straggler.cardId) as never,
      resolveSupportTarget: () => ({ x: 50, y: 60 }),
      onComplete,
    });
    (played[0]!.onComplete as () => void)();

    const tweensOf = (duration: number): Array<Record<string, unknown>> =>
      scene.tweens.add.mock.calls
        .map(([options]) => options as Record<string, unknown>)
        .filter((options) => options.duration === duration);

    // The lunge lands on the named duration…
    const lunge = tweensOf(RISING_SUPPORT_ATTACK_LUNGE_DURATION);
    expect(lunge).toHaveLength(1);
    expect(lunge[0]).toMatchObject({ ease: 'Sine.in' });
    (lunge[0]!.onComplete as () => void)();
    // …and the beat holds for its readable stage before the slash.
    const hold = scene.time.delayedCall.mock.calls
      .map((call) => call as unknown[])
      .find((args) => args[0] === RISING_SUPPORT_ATTACK_HOLD_DURATION);
    expect(hold).toBeDefined();
    (hold![1] as () => void)();

    // The slash stroke and the withdraw run on the named durations.
    expect(tweensOf(RISING_SUPPORT_ATTACK_SLASH_DURATION)).toHaveLength(1);
    const returns = tweensOf(RISING_SUPPORT_ATTACK_RETURN_DURATION).filter(
      (options) => options.delay === RISING_SUPPORT_ATTACK_SLASH_DURATION,
    );
    expect(returns).toHaveLength(1);
    // The beat settles once the card is back at rest.
    (returns[0]!.onComplete as () => void)();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('asserts the derived support budget fail-loud and keeps an in-budget sequence (AC2)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    // The derived budget covers the worst-case participant count, and one beat
    // beyond it fails loudly, naming the constants.
    expect(supportAttackBeatsFitBudget(RISING_MAX_ARENA_PARTICIPANTS)).toBe(true);
    expect(() => supportAttackBeatsFitBudget(RISING_MAX_ARENA_PARTICIPANTS + 1)).toThrow(
      /Support attack beats exceed budget/,
    );
    // A legitimate mixed sequence fits its derived budget.
    expect(arenaSequenceFitsBudget(mixedSequence)).toBe(true);

    // Over-budget straggler count fails before a single tween runs.
    const overBudget: ArenaDuelSequence = {
      tie: false,
      pairs: [],
      stragglers: Array.from({ length: RISING_MAX_ARENA_PARTICIPANTS + 1 }, (_, index) => ({
        cardId: `s${index}`,
        side: 'player' as const,
        finalStrength: 1,
        removed: false,
      })),
    };
    expect(() =>
      asStragglerExitAnimator(animator).duelPairs({
        sequence: overBudget,
        resolvePair: () => {
          throw new Error('no pair may stage before the budget check');
        },
        resolveStraggler: () => undefined,
        onComplete: vi.fn(),
      }),
    ).toThrow(/exceed budget/);
    expect(scene.tweens.add).not.toHaveBeenCalled();
  });

  it('snaps the beats under reduced motion — no travel, nothing repainted (AC4)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const beats: unknown[] = [];
    vi.spyOn(
      animator as unknown as {
        playSupportAttackBeat(attacker: unknown, target: unknown, onComplete?: () => void): void;
      },
      'playSupportAttackBeat',
    ).mockImplementation((_attacker, _target, onComplete) => {
      beats.push(_attacker);
      onComplete?.();
    });
    const onRemove = vi.fn();
    const onComplete = vi.fn();

    asStragglerExitAnimator(animator).duelPairs({
      sequence: mixedSequence,
      resolvePair: () => {
        throw new Error('the static path must not stage a fight');
      },
      resolveStraggler: () => ({ x: 0, y: 0, setScale: vi.fn() }) as never,
      onRemove,
      onComplete,
    });

    // Nothing travels: the settled paint already carries the same information,
    // so no beat lunges and no tween is scheduled.
    expect(beats).toHaveLength(0);
    expect(scene.tweens.add).not.toHaveBeenCalled();
    // The paired defender and the removed straggler are hidden on the commit tick.
    expect(onRemove.mock.calls.map(([cardId]) => cardId)).toEqual(['p1', 'a2']);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});

describe('reduced-motion arena presentation (parent AC5, RISE-0MWGQM9KB008WA6P)', () => {
  const layout = createTheRisingLayout(THE_RISING_LAYOUT, THE_RISING_VIEWPORT);
  const bands = {
    adversaryRow: layout.arena.adversaryRow,
    playerRow: layout.arena.playerRow,
  };

  function member(cardId: string, strength: number, stackIndex: number): FaceOffStackMember {
    return { cardId, strength, deathYear: 1000 + stackIndex, stackIndex };
  }

  const emptySupport: SupportBonus = {
    helpers: [],
    helperIds: [],
    totalStrength: 0,
    bonus: 0,
  };

  function step(overrides: Partial<ImmediateFaceOffStep> = {}): ImmediateFaceOffStep {
    return {
      slotIndex: 2,
      playerId: 'p-weak',
      adversaryId: 'a-weak',
      playerStrength: 5,
      adversaryStrength: 6,
      playerMembers: [member('p-weak', 1, 0), member('p-strong', 3, 1)],
      adversaryMembers: [member('a-weak', 2, 0), member('a-strong', 4, 1)],
      playerBaseStrength: 5,
      adversaryBaseStrength: 6,
      playerSupport: emptySupport,
      adversarySupport: emptySupport,
      playerTotal: 5,
      adversaryTotal: 6,
      tie: false,
      outcome: 'adversary',
      winner: 'adversary',
      loser: 'player',
      loserCardId: 'p-strong',
      playerVp: 0,
      adversaryVp: 3,
      bothCardVp: false,
      ownStrengthVp: 0,
      removedCardIds: ['p-weak', 'p-strong'],
      disposals: [],
      exchange: {
        player: { dealt: 5, absorbed: [], discarded: 0 },
        adversary: { dealt: 6, absorbed: [], discarded: 0 },
      },
      shifted: false,
      ...overrides,
    };
  }

  it('presents the outcome statically: every winner repainted to its true strength and every loser removed, with no travel (AC1/AC2/AC3/AC4)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const duelSpy = vi.spyOn(animator, 'duelExchange');
    const onStrengthChange = vi.fn();
    const onRemove = vi.fn();
    const onComplete = vi.fn();

    const record = step();
    const sequence = arenaDuelSequence(composeArenaRows(record, bands), record);
    animator.duelPairs({
      sequence,
      resolvePair: () => {
        throw new Error('the static path must not stage a fight');
      },
      onStrengthChange,
      onRemove,
      onComplete,
    });

    // No duel beat, no tween, no slash: nothing travels under reduced motion.
    expect(duelSpy).not.toHaveBeenCalled();
    expect(scene.tweens.add).not.toHaveBeenCalled();
    // The outcome is painted straight on: the winner's recorded strength for
    // every pair, and every recorded loser removed outright.
    expect(onStrengthChange.mock.calls.map((call) => [call[0], call[1], call[3]])).toEqual([
      ['a-weak', 'adversary', 2],
      ['a-strong', 'adversary', 4],
    ]);
    expect(onRemove.mock.calls.map((call) => [call[0], call[1]])).toEqual([
      ['p-weak', 'player'],
      ['p-strong', 'player'],
    ]);
    // The stage still completes (the caller's reveal/clear/audio beats follow).
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('keeps a tie static — both tied cards are removed on the commit tick (AC2/AC4)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const tieStep = step({
      playerMembers: [member('p1', 2, 0)],
      adversaryMembers: [member('a1', 2, 0)],
      outcome: 'tie',
      winner: null,
      loser: null,
      loserCardId: null,
      tie: true,
      playerVp: 0,
      adversaryVp: 0,
      removedCardIds: ['p1', 'a1'],
    });
    const sequence = arenaDuelSequence(composeArenaRows(tieStep, bands), tieStep);
    const onRemove = vi.fn();
    const onStrengthChange = vi.fn();
    const onComplete = vi.fn();
    animator.duelPairs({
      sequence,
      resolvePair: (pair) => ({
        attacker: {
          cardId: pair.attackerCardId,
          side: pair.attackerSide,
          slotIndex: 2,
          sprite: { x: 0, y: 0, setScale: vi.fn() } as never,
          displayedStrength: 2,
        },
        defender: {
          cardId: pair.defenderCardId,
          side: pair.defenderSide,
          slotIndex: 2,
          sprite: { x: 0, y: 0, setScale: vi.fn() } as never,
          displayedStrength: 2,
        },
      }),
      onRemove,
      onStrengthChange,
      onComplete,
    });
    // Reduced motion snaps the draw: no strokes, no travel, both sides gone.
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(scene.add.graphics).not.toHaveBeenCalled();
    expect(onRemove.mock.calls.map((call) => [call[0], call[1]])).toEqual([
      ['a1', 'adversary'],
    ]);
    expect(onStrengthChange).toHaveBeenCalledWith('p1', 'player', 2, 0);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('shows the static stage and returns with no travel — reveal and clear snap (AC1/AC3)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const card = {
      x: 0,
      y: 0,
      depth: 0,
      setDepth: vi.fn((value: number) => {
        card.depth = value;
        return card;
      }),
    };
    const revealDone = vi.fn();
    animator.stageReveal({
      revealBackdrop: () => undefined,
      lifts: [{ target: card as never, from: { x: 0, y: 0 }, to: { x: 300, y: 216 } }],
      onComplete: revealDone,
    });
    const clearDone = vi.fn();
    animator.stageClear({
      hideBackdrop: () => undefined,
      returns: [{ target: card as never, from: { x: 300, y: 216 }, to: { x: 120, y: 400 }, depth: 0 }],
      onComplete: clearDone,
    });
    // The stage appears and clears statically: not one tween, both beats settle
    // on the same tick, so nothing is lost to the absence of travel.
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(revealDone).toHaveBeenCalledTimes(1);
    expect(clearDone).toHaveBeenCalledTimes(1);
    expect(card).toMatchObject({ x: 120, y: 400, depth: 0 });
  });

  it('names the no-travel guarantee so a re-tune cannot reintroduce motion (AC5)', () => {
    expect(RISING_ARENA_REDUCED_MOTION_TRAVEL_MS).toBe(0);
  });
});

// ── Timeline stack move slide (RISE-0MWKKHOJD006J5JW) ──

describe('TheRisingAnimator — slideStackMove', () => {
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it('slides the whole stack from source to target as one unit', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();
    const bottom = { x: 200, y: 300 };
    const top = { x: 210, y: 300 };

    animator.slideStackMove(
      [
        { target: bottom as never, from: { x: 100, y: 300 }, to: { x: 200, y: 300 } },
        { target: top as never, from: { x: 110, y: 300 }, to: { x: 210, y: 300 } },
      ],
      onComplete,
    );

    // Both members start at the source slot and tween to the target slot.
    expect(bottom).toMatchObject({ x: 100, y: 300 });
    expect(top).toMatchObject({ x: 110, y: 300 });
    expect(scene.tweens.add).toHaveBeenCalledTimes(2);
    [...scene.tweens.add.mock.calls].forEach(([options]) => {
      (options as { onComplete?: () => void }).onComplete?.();
    });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('snaps to the destination under reduced motion and still completes', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const onComplete = vi.fn();
    const card = { x: 0, y: 0 };

    animator.slideStackMove(
      [{ target: card as never, from: { x: 10, y: 20 }, to: { x: 30, y: 40 } }],
      onComplete,
    );

    expect(card).toMatchObject({ x: 30, y: 40 });
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('completes immediately when there is nothing to slide', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();
    animator.slideStackMove([], onComplete);
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});

// ── Face-off SFX key parity matrix (RISE-0MWMRBTHI007MRUS, parent AC3) ──
//
// Parent AC3: once the mute defect is fixed, the same SFX key sequence plays
// for both face-off initiators on the same outcome class — the placement, the
// attack (once per duel pair), the slot-0 both-card VP pop and the disposal
// beat — with reduced motion keeping the audio and dropping only the travel.
//
// The keys are read through the **real** `SoundManager` registry: the fake
// player's cache is built by the real `preloadRisingSfx`, so the registry's
// namespace-scoped asset key must be the cache key the preload actually loaded.
// A bare/namespaced mismatch (the RISE-0MWMQAPZO004JMH6 mute defect) makes the
// player's `exists()` guard fail and `play()` silently skip, so the expected
// sequence goes red instead of passing vacuously.
//
// Scope: the controller wiring that decides **when** each beat plays is pinned
// by the sibling beat parity matrix (RISE-0MWMRBRFR0094KR0). This block pins the
// **keys** those beats emit and the registry/cache contract that makes them
// audible, driving each initiator's own placement entry point before the shared
// face-off beats.
describe('face-off SFX key parity matrix (RISE-0MWMRBTHI007MRUS, parent AC3)', () => {
  // `placeCard` is mocked in this file, so the mock emulates the one part of
  // the real helper this matrix observes: under full motion it plays the
  // placement beat through the same `soundManager` the animator hands it (under
  // reduced motion the animator plays it itself). Without this the placement
  // key would never reach the registry on the full-motion path.
  const originalPlaceCard = mocks.placeCard.getMockImplementation();

  beforeEach(() => {
    resetProgressionMechanicOverride();
    setProgressionMechanicOverride('progressiveFaceOff');
    mocks.placeCard.mockImplementation(((options: Record<string, unknown>) => {
      const sfx = options.sfx as { start?: string } | undefined;
      const manager = options.soundManager as SoundManager | undefined;
      if (!options.reducedMotion && manager && sfx?.start) manager.play(sfx.start);
      return { stop: vi.fn() };
    }) as never);
  });

  afterEach(() => {
    resetProgressionMechanicOverride();
    mocks.placeCard.mockImplementation(
      (originalPlaceCard ?? (() => ({ stop: vi.fn() }))) as never,
    );
  });

  type SfxInitiator = 'player' | 'adversary';
  type SfxMotion = 'full' | 'reduced';

  /** The cache keys the scene's real `preload()` loads (the namespaced ones). */
  function preloadedRisingCache(): Set<string> {
    const keys = new Set<string>();
    preloadRisingSfx(
      { load: { audio: (key: string) => { keys.add(key); return undefined; } } },
      (_dir: string, file: string) => [`/assets/audio/${file}`],
    );
    return keys;
  }

  /**
   * A real `SoundManager` registered exactly as `TheRisingScene` registers it
   * (`initSoundSystem(Object.values(THERISING_SFX_KEYS), …, { namespace })`),
   * over a fake player whose cache is the real preload's. `played` is the
   * asset-key sequence that survived the `exists()` guard.
   */
  function makeRegisteredSoundManager(): { manager: SoundManager; played: string[] } {
    const cache = preloadedRisingCache();
    const played: string[] = [];
    const player = {
      play: vi.fn((key: string) => { played.push(key); }),
      stop: vi.fn(),
      setVolume: vi.fn(),
      setMute: vi.fn(),
      exists: vi.fn((key: string) => cache.has(key)),
    };
    const manager = new SoundManager(player as never, {
      namespace: THERISING_AUDIO_NAMESPACE,
    });
    for (const key of Object.values(THERISING_SFX_KEYS)) manager.register(key);
    return { manager, played };
  }

  /** A scene whose tween/timer callbacks can be drained deterministically. */
  function makeDrainableScene(): { scene: FakeScene; drain: () => void } {
    const pending: Array<() => void> = [];
    const scene = makeScene();
    scene.tweens.add = vi.fn((options: { onComplete?: () => void }) => {
      if (typeof options.onComplete === 'function') pending.push(options.onComplete);
      return { stop: vi.fn() };
    });
    scene.time.delayedCall = vi.fn((_ms: number, fn: () => void) => {
      pending.push(fn);
      return { remove: vi.fn() };
    });
    return {
      scene,
      drain: () => {
        for (let guard = 0; guard < 1000 && pending.length > 0; guard += 1) {
          pending.shift()!();
        }
      },
    };
  }

  /**
   * Drive one initiator's face-off audio beats in presentation order and return
   * the asset-key sequence that actually played:
   *   placement → attack (one duel pair) → slot-0 both-card VP pop → disposal.
   */
  function driveFaceOffSfx(initiator: SfxInitiator, motion: SfxMotion): string[] {
    const { scene, drain } = makeDrainableScene();
    const { manager, played } = makeRegisteredSoundManager();
    const animator = new TheRisingAnimator(scene as never, manager);
    animator.reducedMotion = motion === 'reduced';

    const target = { x: 0, y: 0, scaleX: 1, depth: 0, setDepth: vi.fn() };
    const destination = { x: 100, y: 200 };

    // 1. Placement: each initiator's own entry point.
    if (initiator === 'player') {
      animator.placeOnBoard({ target: target as never, destination });
    } else {
      animator.placeAdversaryOnBoard({ target: target as never, destination, reveal: true });
    }
    drain();

    // 2. Attack: one shared attack beat (one duel pair).
    animator.attackCard({
      attacker: { x: 100, y: 200 } as never,
      target: { x: 200, y: 200 },
    });
    drain();

    // 3. Slot-0 both-card VP pop.
    animator.popVp(2, 'player', { x: 100, y: 200 });

    // 4. Disposal beat.
    animator.discardToPile({
      target: { x: 0, y: 0 } as never,
      source: { x: 0, y: 0 },
      destination: { x: 0, y: 0 },
      depth: 0,
    });
    drain();

    return played;
  }

  /** The namespaced asset key a logical SFX key must play as. */
  function asset(logical: string): string {
    return risingSfxAssetKey(logical);
  }

  it('plays the same asset-key sequence from both initiators on the same outcome class (AC1)', () => {
    const expected = [
      asset(THERISING_SFX_KEYS.SPIRIT_PLACE),
      asset(THERISING_SFX_KEYS.ATTACK_SLASH),
      asset(THERISING_SFX_KEYS.INSIGHT_REVEAL),
      asset(THERISING_SFX_KEYS.SPIRIT_DISCARD),
    ];
    for (const motion of ['full', 'reduced'] as const) {
      const player = driveFaceOffSfx('player', motion);
      const adversary = driveFaceOffSfx('adversary', motion);
      expect(player, `${motion} motion (player)`).toEqual(expected);
      expect(adversary, `${motion} motion (adversary)`).toEqual(expected);
      expect(adversary, `${motion} motion`).toEqual(player);
    }
  });

  it('reads every key through the SoundManager registry, never a bare cache key (AC2)', () => {
    // The fake cache is the real preload's: a regression to the bare key (the
    // RISE-0MWMQAPZO004JMH6 mute defect) leaves `exists()` false and the beat
    // silent, so the exact sequence above would already be short. These two
    // assertions name the contract directly.
    const played = driveFaceOffSfx('player', 'full');
    const bare = new Set<string>(Object.values(THERISING_SFX_KEYS));
    // No played key is a bare logical key...
    expect(played.filter((key) => bare.has(key))).toEqual([]);
    // ...and every one is the namespace-scoped asset key the preload cached.
    expect(played.every((key) => key.startsWith(`${THERISING_AUDIO_NAMESPACE}:`))).toBe(true);
  });

  it('keeps reduced motion audio-only: same key sequence, travel dropped, on both paths (AC3)', () => {
    for (const initiator of ['player', 'adversary'] as const) {
      const full = driveFaceOffSfx(initiator, 'full');
      const reduced = driveFaceOffSfx(initiator, 'reduced');
      // Audio is retained and identical; only the travel is dropped.
      expect(reduced, `${initiator} reduced motion`).toEqual(full);
    }
  });

  it('plays the attack beat once per duel pair (AC1)', () => {
    const { scene, drain } = makeDrainableScene();
    const { manager, played } = makeRegisteredSoundManager();
    const animator = new TheRisingAnimator(scene as never, manager);
    animator.reducedMotion = true;

    for (let pair = 0; pair < 2; pair += 1) {
      animator.attackCard({
        attacker: { x: 100, y: 200 } as never,
        target: { x: 200, y: 200 },
      });
      drain();
    }

    const attack = asset(THERISING_SFX_KEYS.ATTACK_SLASH);
    expect(played.filter((key) => key === attack)).toHaveLength(2);
  });
});

// ── Removed-card exit beat (parent AC1/AC2, test slice RISE-0MWOW4QR5005JGXL) ──
//
// This test slice was written **before** the in-place exit beat existed
// (RISE-0MWOW79BQ009FSCQ adds `crumbleCards` and calls it from the in-place
// cascade path), so every spec below started as `it.fails` — the repo's
// test-first convention (RISE-0MV5QQZDD00112QN), exactly as the arena
// straggler slice (RISE-0MWOW2JCL009K0WD) did. RISE-0MWOW79BQ009FSCQ landed the
// beat, so the specs are plain `it` again. RISE-0MX0NRL240020YQF then extended
// the same entry point into the two-phase crumple-and-throw exit.
//
// The contract pinned here, from the parent ACs:
//
// - `crumbleCards` plays the two-phase defeat exit once per card — the same
//   visible exit a paired duel defender plays — and settles once the last
//   card's throw lands, so the in-place path can never invent a second style;
// - each card's entry carries its own side, so a batch spanning both rows
//   throws its cards in opposite directions;
// - under reduced motion nothing travels: each card is hidden on the commit
//   tick and no tween is created (the settled repaint already paints removal);
// - an empty set settles without scheduling anything, so a missing sprite can
//   never stall the cascade.

/**
 * `crumbleCards`/`crumbleAndThrowCard` as RISE-0MX0NRL240020YQF left them: the
 * one exit entry point for every removed card, which the in-place path calls
 * for each card that has no disposal flight. The cards are the live
 * sprites/ghosts the caller resolved, each paired with its own side; the
 * animator owns only the beat.
 */
interface CardExitAnimatorApi {
  crumbleCards(cards: readonly CardExitTarget[], onComplete?: () => void): void;
  crumbleAndThrowCard(exit: CardExitTarget, onComplete?: () => void): void;
}

/** The animator as the exit-beat-bearing type. */
function asCardExitAnimator(animator: TheRisingAnimator): CardExitAnimatorApi {
  return animator as unknown as CardExitAnimatorApi;
}

/** A minimal card target recording the pose writes the exit beat makes. */
function makeExitCard(x = 100, y = 200): {
  x: number;
  y: number;
  alpha: number;
  setScale: ReturnType<typeof vi.fn>;
  setVisible: ReturnType<typeof vi.fn>;
} {
  return { x, y, alpha: 1, setScale: vi.fn(), setVisible: vi.fn() };
}

/** The tween configs a fake scene recorded, in scheduling order. */
function exitTweenConfigs(scene: FakeScene): Array<Record<string, unknown>> {
  return scene.tweens.add.mock.calls.map(([entry]) => entry as Record<string, unknown>);
}

describe('removed-card exit beat (parent AC1/AC2, test slice RISE-0MWOW4QR5005JGXL)', () => {
  it('crumples then throws every card and settles after the last throw (AC1)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const playerCard = makeExitCard(100, 500);
    const adversaryCard = makeExitCard(100, 200);
    const onComplete = vi.fn();

    asCardExitAnimator(animator).crumbleCards(
      [
        { target: playerCard as never, side: 'player' },
        { target: adversaryCard as never, side: 'adversary' },
      ],
      onComplete,
    );

    // Phase 1 for every card: the paired defender's crumple — same duration and
    // ease — so no removed card exits differently from another.
    expect(scene.tweens.add).toHaveBeenCalledTimes(2);
    const crumples = exitTweenConfigs(scene);
    expect(crumples.map((entry) => entry.targets)).toEqual([playerCard, adversaryCard]);
    for (const entry of crumples) {
      expect(entry).toMatchObject({
        scale: 0,
        alpha: 0,
        duration: RISING_CRUMBLE_DURATION,
        ease: 'Sine.in',
      });
    }
    expect(onComplete).not.toHaveBeenCalled();

    // Phase 2 is scheduled only as each crumple lands: still nothing settled.
    (crumples[0]!.onComplete as () => void)();
    expect(playerCard.setScale).toHaveBeenCalledWith(0);
    expect(scene.tweens.add).toHaveBeenCalledTimes(3);
    expect(onComplete).not.toHaveBeenCalled();
    (crumples[1]!.onComplete as () => void)();
    expect(adversaryCard.setScale).toHaveBeenCalledWith(0);
    expect(scene.tweens.add).toHaveBeenCalledTimes(4);
    expect(onComplete).not.toHaveBeenCalled();

    // Each throw clears the viewport in its own card's direction — player down,
    // adversary up — never a hardcoded offset.
    const throws = exitTweenConfigs(scene).filter(
      (entry) => entry.duration === RISING_THROW_DURATION,
    );
    expect(throws).toEqual([
      expect.objectContaining({
        targets: playerCard,
        y: playerCard.y + RISING_THROW_DISTANCE,
        ease: 'Sine.in',
      }),
      expect.objectContaining({
        targets: adversaryCard,
        y: adversaryCard.y - RISING_THROW_DISTANCE,
      }),
    ]);
    // Derived, never a magic pixel count: the travel alone clears the viewport.
    expect(RISING_THROW_DISTANCE).toBeGreaterThan(THE_RISING_VIEWPORT.height);

    // The beat settles only once **every** throw has landed, exactly once.
    (throws[0]!.onComplete as () => void)();
    expect(onComplete).not.toHaveBeenCalled();
    (throws[1]!.onComplete as () => void)();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('plays one card\'s two phases in order and settles after the throw (AC3)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const card = makeExitCard(300, 600);
    const onComplete = vi.fn();

    asCardExitAnimator(animator).crumbleAndThrowCard(
      { target: card as never, side: 'player' },
      onComplete,
    );

    // Nothing but the crumple is scheduled: the throw waits for it to land.
    expect(exitTweenConfigs(scene)).toEqual([
      expect.objectContaining({
        targets: card,
        scale: 0,
        alpha: 0,
        duration: RISING_CRUMBLE_DURATION,
      }),
    ]);
    expect(onComplete).not.toHaveBeenCalled();

    (exitTweenConfigs(scene)[0]!.onComplete as () => void)();
    expect(card.setScale).toHaveBeenCalledWith(0);
    expect(onComplete).not.toHaveBeenCalled();

    const throwPhase = exitTweenConfigs(scene)[1]!;
    expect(throwPhase).toMatchObject({
      targets: card,
      y: card.y + RISING_THROW_DISTANCE,
      duration: RISING_THROW_DURATION,
    });
    // No scale/alpha on the throw: the card is already crumpled.
    expect(throwPhase.scale).toBeUndefined();
    expect(throwPhase.alpha).toBeUndefined();

    // Exactly once, after the throw lands — never at the crumple.
    (throwPhase.onComplete as () => void)();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('hides every card on the commit tick under reduced motion, with no tween (AC6)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = true;
    const card = makeExitCard();
    const onBatchComplete = vi.fn();
    const onSingleComplete = vi.fn();

    asCardExitAnimator(animator).crumbleCards(
      [{ target: card as never, side: 'adversary' }],
      onBatchComplete,
    );
    const second = makeExitCard();
    asCardExitAnimator(animator).crumbleAndThrowCard(
      { target: second as never, side: 'player' },
      onSingleComplete,
    );

    // Nothing travels and nothing is tweened — no crumple, no throw, no delay:
    // the cards are simply hidden, which is what the settled repaint would have
    // painted on this same tick. Both entry points still settle.
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(scene.time.delayedCall).not.toHaveBeenCalled();
    for (const target of [card, second]) {
      expect(target.setVisible).toHaveBeenCalledWith(false);
      expect(target.alpha).toBe(0);
    }
    expect(onBatchComplete).toHaveBeenCalledTimes(1);
    expect(onSingleComplete).toHaveBeenCalledTimes(1);
  });

  it('settles an empty set without scheduling a tween (AC5)', () => {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const onComplete = vi.fn();

    asCardExitAnimator(animator).crumbleCards([], onComplete);

    // No cards (every removed card flew, or none could be resolved): the beat
    // is a no-op that still settles the caller rather than stalling it.
    expect(scene.tweens.add).not.toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});

// ── Defeat SFX (RISE-0MX0NRLXB007DVJJ, parent AC3/AC4) ──
//
// A defeated card's crumple is audible: one committed `crumble-defeat.wav`,
// registered as `CRUMBLE_DEFEAT` and played once at the crumple's start. The
// sound rides the existing `playSfx` (`SoundManager`/`safePlaySound`) path, so
// mute/failure handling is unchanged, and it is deliberately **silent** under
// reduced motion even though the other beats keep their audio (parent AC4).

describe('defeat SFX (RISE-0MX0NRLXB007DVJJ)', () => {
  it('defines the CRUMBLE_DEFEAT SFX key and its audio file mapping (AC2)', () => {
    const keys = THERISING_SFX_KEYS as unknown as Readonly<Record<string, string>>;
    const files = THERISING_AUDIO_FILES as unknown as Readonly<Record<string, string>>;
    expect(keys.CRUMBLE_DEFEAT).toBe('sfx-crumble-defeat');
    expect(files.CRUMBLE_DEFEAT).toBe('crumble-defeat.wav');
  });

  it('commits the crumble-defeat audio file in the game audio directory (AC2/AC5)', () => {
    const audioDir = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../../public/assets/audio/the-rising',
    );
    const files = THERISING_AUDIO_FILES as unknown as Readonly<Record<string, string>>;
    expect(existsSync(path.join(audioDir, files.CRUMBLE_DEFEAT as string))).toBe(true);
  });

  it('plays the defeat SFX exactly once at the crumple start, before the throw (AC3)', () => {
    const scene = makeScene();
    const soundManager = makeSoundManager();
    const animator = new TheRisingAnimator(scene as never, soundManager);
    const card = makeExitCard(300, 600);

    asCardExitAnimator(animator).crumbleAndThrowCard(
      { target: card as never, side: 'player' },
      vi.fn(),
    );

    // One play of the dedicated defeat key, synchronously on the crumple's
    // start — before the crumple tween is even scheduled.
    expect(soundManager.play).toHaveBeenCalledTimes(1);
    expect(soundManager.play).toHaveBeenCalledWith(
      THERISING_SFX_KEYS.CRUMBLE_DEFEAT,
    );
    const playOrder = (
      soundManager.play as unknown as { mock: { invocationCallOrder: number[] } }
    ).mock.invocationCallOrder[0];
    const crumpleOrder = (
      scene.tweens.add as unknown as { mock: { invocationCallOrder: number[] } }
    ).mock.invocationCallOrder[0];
    expect(playOrder).toBeLessThan(crumpleOrder as number);

    // Only the crumple is scheduled so far; the throw landing never replays the
    // sound, so a defeated card is audible once, at the crumple's start.
    expect(scene.tweens.add).toHaveBeenCalledTimes(1);
    (exitTweenConfigs(scene)[0]!.onComplete as () => void)();
    expect(scene.tweens.add).toHaveBeenCalledTimes(2);
    expect(soundManager.play).toHaveBeenCalledTimes(1);
  });

  it('plays the defeat SFX once for every card a batch removal crumples (AC3)', () => {
    const scene = makeScene();
    const soundManager = makeSoundManager();
    const animator = new TheRisingAnimator(scene as never, soundManager);

    asCardExitAnimator(animator).crumbleCards(
      [
        { target: makeExitCard() as never, side: 'player' },
        { target: makeExitCard() as never, side: 'adversary' },
      ],
      vi.fn(),
    );

    // Two defeated cards crumple together, so the exit is audible twice — never
    // once for the batch and never a third time for a throw.
    expect(soundManager.play).toHaveBeenCalledTimes(2);
    for (const call of (
      soundManager.play as unknown as { mock: { calls: unknown[][] } }
    ).mock.calls) {
      expect(call[0]).toBe(THERISING_SFX_KEYS.CRUMBLE_DEFEAT);
    }
  });

  it('stays silent for the defeat exit under reduced motion while the slash still plays (AC4)', () => {
    const scene = makeScene();
    const soundManager = makeSoundManager();
    const animator = new TheRisingAnimator(scene as never, soundManager);
    animator.reducedMotion = true;

    asCardExitAnimator(animator).crumbleCards(
      [
        { target: makeExitCard() as never, side: 'player' },
        { target: makeExitCard() as never, side: 'adversary' },
      ],
      vi.fn(),
    );
    asCardExitAnimator(animator).crumbleAndThrowCard(
      { target: makeExitCard() as never, side: 'player' },
      vi.fn(),
    );

    // The exit is instantaneous under reduced motion, so its crumple sound is
    // not played at all — the deliberate exception the README/animator docs
    // record.
    expect(soundManager.play).not.toHaveBeenCalledWith(
      THERISING_SFX_KEYS.CRUMBLE_DEFEAT,
    );

    // Other beats keep their audio: the attack slash still fires so the outcome
    // is never lost.
    animator.attackCard({
      attacker: { x: 200, y: 360 } as never,
      target: { x: 200, y: 230 },
    });
    expect(soundManager.play).toHaveBeenCalledWith(THERISING_SFX_KEYS.ATTACK_SLASH);
  });
});

// ── Face-off badge and hit-attribution regressions (RISE-0MX4JCQJO0000ZM6) ──
//
// Parent RISE-0MX4IEZQH000ZED2 AC3/AC4/AC5. The producer reported two
// presentation symptoms alongside the resolution defect: a surviving damaged
// member's badge still painted its authored strength until a later draw
// repaired it, and the arena duel struck a card the exchange record did not
// damage (the adversary "attacking the strength 1 character 3 times").
//
// These specs derive every expected number from one resolution record — the
// reported contest's `ImmediateFaceOffStep` — so the arena path, the static
// settlement path and the settled badge can never disagree about what the
// rules already settled. They shipped red-marked `it.fails` (the repo's
// test-first convention, RISE-0MV5QQZDD00112QN); RISE-0MX4JCWNE002HULR derives
// the staged exchange from the record's absorption order, which stages the
// recorded strength-3 member the positional pairing never touched, so every
// spec below now pins the shipped behaviour as plain `it`.

/** The reported contest's contested slot (non-slot-0, so it never shifts). */
const REPORTED_FACE_OFF_SLOT = 2;

/** Every absorption point a resolution record names, in record order. */
interface RecordedHit {
  readonly cardId: string;
  readonly side: 'player' | 'adversary';
  readonly slotIndex: number;
  readonly stackIndex: number;
  /** The strength the record leaves the card at after this point. */
  readonly strengthAfter: number;
}

/**
 * Expand the record's per-side `absorbed` lists into one hit per absorbed
 * point.
 *
 * The symmetric damage exchange names, for each side, the members its opposing
 * damage reached (`strengthBefore` → `strengthAfter`, weakest first). A member
 * that absorbed several points is therefore struck several times, and a member
 * the record never lists is never struck. This is the contract parent AC5
 * pins: every staged hit's target is the card the record damages at that
 * point.
 */
function recordedHits(step: ImmediateFaceOffStep): RecordedHit[] {
  const hits: RecordedHit[] = [];
  for (const side of ['adversary', 'player'] as const) {
    for (const entry of step.exchange[side].absorbed) {
      for (
        let strength = entry.strengthBefore - 1;
        strength >= entry.strengthAfter;
        strength -= 1
      ) {
        hits.push({
          cardId: entry.cardId,
          side: entry.side,
          slotIndex: entry.slotIndex,
          stackIndex: entry.stackIndex,
          strengthAfter: strength,
        });
      }
    }
  }
  return hits;
}

/** The strength the record leaves every contested member at once it settles. */
function recordedFinalStrengths(
  step: ImmediateFaceOffStep,
): Map<string, number> {
  const removed = new Set(step.removedCardIds);
  const reduced = new Map(
    (step.strengthReductions ?? []).map((entry) => [entry.cardId, entry.strengthAfter]),
  );
  const final = new Map<string, number>();
  for (const member of [...step.playerMembers, ...step.adversaryMembers]) {
    final.set(
      member.cardId,
      removed.has(member.cardId) ? 0 : (reduced.get(member.cardId) ?? member.strength),
    );
  }
  return final;
}

/**
 * The reported contest: a player slot holding strength 1 and 3 (total 4)
 * against a strength-3 adversary (total 3).
 *
 * The record is the one the sibling damage pin
 * (RISE-0MX4JCPYE0075G92) proved the rules landscape produces: the player
 * wins, the adversary's card and the player's strength-1 member are removed,
 * and the strength-3 member survives at 1. Every expected value below is read
 * from this record, never re-derived.
 */
function reportedFaceOffStep(): ImmediateFaceOffStep {
  const member = (cardId: string, strength: number, stackIndex: number): FaceOffStackMember => ({
    cardId,
    strength,
    deathYear: 1000 + stackIndex,
    stackIndex,
  });
  const emptySupport: SupportBonus = {
    helpers: [],
    helperIds: [],
    totalStrength: 0,
    bonus: 0,
  };
  return {
    slotIndex: REPORTED_FACE_OFF_SLOT,
    playerId: 'p3',
    adversaryId: 'a3',
    playerStrength: 4,
    adversaryStrength: 3,
    playerMembers: [member('p1', 1, 0), member('p3', 3, 1)],
    adversaryMembers: [member('a3', 3, 0)],
    playerBaseStrength: 4,
    adversaryBaseStrength: 3,
    playerSupport: emptySupport,
    adversarySupport: emptySupport,
    playerTotal: 4,
    adversaryTotal: 3,
    tie: false,
    outcome: 'player',
    winner: 'player',
    loser: 'adversary',
    loserCardId: 'a3',
    playerVp: 3,
    adversaryVp: 0,
    bothCardVp: false,
    ownStrengthVp: 0,
    removedCardIds: ['p1', 'a3'],
    disposals: [],
    exchange: {
      player: {
        dealt: 4,
        // The adversary's 3 damage: the strength-1 member takes 1 and leaves,
        // the strength-3 member takes the remaining 2 and survives at 1.
        absorbed: [
          {
            cardId: 'p1',
            side: 'player',
            slotIndex: REPORTED_FACE_OFF_SLOT,
            stackIndex: 0,
            strengthBefore: 1,
            strengthAfter: 0,
            removed: true,
          },
          {
            cardId: 'p3',
            side: 'player',
            slotIndex: REPORTED_FACE_OFF_SLOT,
            stackIndex: 1,
            strengthBefore: 3,
            strengthAfter: 1,
            removed: false,
          },
        ],
        discarded: 0,
      },
      adversary: {
        dealt: 3,
        // The player's 4 damage: the adversary's only card takes 3 and leaves;
        // 1 is discarded against the empty row.
        absorbed: [
          {
            cardId: 'a3',
            side: 'adversary',
            slotIndex: REPORTED_FACE_OFF_SLOT,
            stackIndex: 0,
            strengthBefore: 3,
            strengthAfter: 0,
            removed: true,
          },
        ],
        discarded: 1,
      },
    },
    strengthReductions: [
      {
        cardId: 'p3',
        side: 'player',
        slotIndex: REPORTED_FACE_OFF_SLOT,
        stackIndex: 1,
        strengthBefore: 3,
        strengthAfter: 1,
      },
    ],
    shifted: false,
  };
}

/** One `onStrengthChange` repaint recorded while the arena staged the fight. */
interface StagedRepaint {
  readonly cardId: string;
  readonly side: 'player' | 'adversary';
  readonly slotIndex: number;
  readonly strength: number;
}

/**
 * Drive every scheduled tween/delay to completion, newest-first, until the
 * arena settles — the same deterministic drain the duel-choreography specs use.
 */
function drainArena(
  scene: FakeScene,
  settled: ReturnType<typeof vi.fn>,
): void {
  let guard = 0;
  while (settled.mock.calls.length === 0 && guard < 500) {
    guard += 1;
    const calls = scene.tweens.add.mock.calls;
    let fired = false;
    for (let index = calls.length - 1; index >= 0; index -= 1) {
      const options = calls[index]?.[0] as
        | { onComplete?: () => void; _fired?: boolean }
        | undefined;
      if (options && typeof options.onComplete === 'function' && !options._fired) {
        options._fired = true;
        options.onComplete();
        fired = true;
        break;
      }
    }
    if (!fired) {
      const pending = scene.time.delayedCall.mock.calls.find(
        (call) => !(call as unknown as { _fired?: boolean })._fired,
      );
      if (pending) {
        (pending as unknown as { _fired?: boolean })._fired = true;
        (pending[1] as () => void)();
      } else if (settled.mock.calls.length === 0) {
        break;
      }
    }
  }
  expect(guard).toBeLessThan(500);
}

/**
 * Stage one recorded step through the real arena duel chain and collect every
 * badge repaint and removal it emits.
 *
 * The combatants' sprites are inert fakes and `displayedStrength` is each row
 * card's pre-resolution strength (the entry value the controller restores), so
 * the trace is the presentation the record actually drives — no live scene and
 * no timers.
 */
function driveArenaDuels(
  step: ImmediateFaceOffStep,
  bands: {
    readonly adversaryRow: ReturnType<typeof createTheRisingLayout>['arena']['adversaryRow'];
    readonly playerRow: ReturnType<typeof createTheRisingLayout>['arena']['playerRow'];
  },
  reducedMotion = false,
): {
  readonly rows: ReturnType<typeof composeArenaRows>;
  readonly sequence: ArenaDuelSequence;
  readonly repaints: StagedRepaint[];
  readonly removed: Array<{ readonly cardId: string; readonly side: 'player' | 'adversary' }>;
} {
  const scene = makeScene();
  const animator = new TheRisingAnimator(scene as never, null);
  animator.reducedMotion = reducedMotion;
  const rows = composeArenaRows(step, bands);
  const sequence = arenaDuelSequence(rows, step);
  const repaints: StagedRepaint[] = [];
  const removed: Array<{ cardId: string; side: 'player' | 'adversary' }> = [];
  const settled = vi.fn();
  const rowCards = [...rows.player, ...rows.adversary];
  const rowCard = (side: 'player' | 'adversary', cardId: string) =>
    rowCards.find((card) => card.side === side && card.cardId === cardId);
  const combatant = (side: 'player' | 'adversary', cardId: string) => {
    const card = rowCard(side, cardId);
    return {
      cardId,
      side,
      slotIndex: card?.slotIndex ?? step.slotIndex,
      sprite: { x: 0, y: 0, setScale: vi.fn() },
      displayedStrength: card?.strength ?? 0,
    };
  };

  animator.duelPairs({
    sequence,
    resolvePair: (pair) => {
      if (
        !rowCard(pair.attackerSide, pair.attackerCardId)
        || !rowCard(pair.defenderSide, pair.defenderCardId)
      ) {
        return undefined;
      }
      return {
        attacker: combatant(pair.attackerSide, pair.attackerCardId) as never,
        defender: combatant(pair.defenderSide, pair.defenderCardId) as never,
      };
    },
    resolveStraggler: () => ({ x: 0, y: 0, setScale: vi.fn() }) as never,
    onStrengthChange: (cardId, side, slotIndex, strength) => {
      repaints.push({ cardId, side, slotIndex, strength });
    },
    onRemove: (cardId, side) => {
      removed.push({ cardId, side });
    },
    onComplete: settled,
  });
  drainArena(scene, settled);
  expect(settled).toHaveBeenCalledTimes(1);

  return { rows, sequence, repaints, removed };
}

/** The reported contest's two arena row bands, from the shipped layout. */
const REPORTED_ARENA_BANDS = (() => {
  const layout = createTheRisingLayout(THE_RISING_LAYOUT, THE_RISING_VIEWPORT);
  return {
    adversaryRow: layout.arena.adversaryRow,
    playerRow: layout.arena.playerRow,
  };
})();

describe('face-off badge and hit-attribution regressions (RISE-0MX4JCQJO0000ZM6)', () => {
  it('paints a settled survivor at its effective strength, never its authored strength (parent AC4 guard)', () => {
    // The settled board carries `strengthReduction` on the surviving placement
    // (proved by RISE-0MX4JCPYE0075G92), and the badge input derives the
    // numeral through the one shared helper. The reported survivor is authored
    // at 3 and reduced by 2, so the face must paint 1.
    const authored = 3;
    const strengthReduction = 2;
    const painted = cardBadgeStrength(authored, strengthReduction);

    expect(painted).toBe(1);
    expect(formatStrengthLabel(painted)).toBe('1');
    expect(badgeStrengthValue(painted)).toBe(1);
    expect(painted).not.toBe(authored);

    // The in-place repaint seam derives the same value from the record's
    // `strengthAfter`, so a settled repaint and a mid-exchange repaint agree.
    const repaint = strengthBadgeRepaint(authored, 1);
    expect(repaint.displayed).toBe(painted);
    expect(repaint.strengthReduction).toBe(strengthReduction);
    expect(repaint.damaged).toBe(true);

    // The tooltip's strength line derives from the same value, so the three
    // surfaces — numeral, damaged stroke and `reduced from N` — agree
    // (parent AC4). The browser spec pins the numeral and the stroke on the
    // real settled survivor; this pins the tooltip text from the same record.
    expect(describeStrength(painted, repaint.strengthReduction)).toBe(
      '1 (reduced from 3)',
    );
  });

  it('leaves a surviving damaged member at its reduced strength once the arena settles (parent AC4)', () => {
    // The live path paints the settled board at its effective strength, then
    // restores every staged card to its pre-resolution entry value before the
    // reveal; the record-driven duel then repaints **every** card the exchange
    // damages, so no survivor keeps its authored entry value until an unrelated
    // repaint (the producer's "until I draw a card").
    const step = reportedFaceOffStep();
    const { rows, repaints } = driveArenaDuels(step, REPORTED_ARENA_BANDS);

    // The badge map the renderer would hold: settled repaint → entry restore →
    // per-exchange repaint.
    const badge = new Map(recordedFinalStrengths(step));
    for (const card of [...rows.player, ...rows.adversary]) {
      badge.set(card.cardId, card.strength);
    }
    for (const repaint of repaints) {
      badge.set(repaint.cardId, repaint.strength);
    }

    // The record gives p3 1 (its last absorbed point), the removed p1 0 and the
    // removed a3 0 — the entry restore cannot leave any of them stale.
    expect(badge.get('p3')).toBe(1);
    expect(badge.get('p1')).toBe(0);
    expect(badge.get('a3')).toBe(0);
  });

  it('repaints every damaged card to its recorded strengthAfter for each hit (parent AC3)', () => {
    // The record names the strength each absorbed point leaves: a3 3→2→1→0,
    // p1 1→0, p3 3→2→1. A hit that lands must repaint the damaged card to
    // that value before the next hit is staged, so the countdown is visible.
    const step = reportedFaceOffStep();
    const { repaints } = driveArenaDuels(step, REPORTED_ARENA_BANDS);

    const paintedByCard = new Map<string, number[]>();
    for (const repaint of repaints) {
      const values = paintedByCard.get(repaint.cardId) ?? [];
      values.push(repaint.strength);
      paintedByCard.set(repaint.cardId, values);
    }
    const expectedByCard = new Map<string, number[]>();
    for (const hit of recordedHits(step)) {
      const values = expectedByCard.get(hit.cardId) ?? [];
      values.push(hit.strengthAfter);
      expectedByCard.set(hit.cardId, values);
    }

    // The positional pairing used to stage only p1 and a3: it treated the
    // winning p1 as a healthy attacker for all three exchanges (so p1 was never
    // struck) and left the recorded p3 reduction completely unstaged. The
    // record-driven sequence strikes a3 three times, p1 once and p3 twice.
    for (const [cardId, values] of expectedByCard) {
      expect({ cardId, painted: paintedByCard.get(cardId) ?? [] }).toEqual({
        cardId,
        painted: values,
      });
    }
  });

  it('stages every hit on the card the exchange record damages, by card and stack position (parent AC5)', () => {
    // A member that absorbs several points is struck several times; a member
    // the record never lists is never struck. The record's absorption entries
    // are therefore the only legal targets.
    const step = reportedFaceOffStep();
    const { sequence, repaints } = driveArenaDuels(step, REPORTED_ARENA_BANDS);
    const hits = recordedHits(step);

    const expectedPoints = new Map<string, number>();
    for (const hit of hits) {
      expectedPoints.set(hit.cardId, (expectedPoints.get(hit.cardId) ?? 0) + 1);
    }
    const stagedPoints = new Map<string, number>();
    for (const repaint of repaints) {
      stagedPoints.set(repaint.cardId, (stagedPoints.get(repaint.cardId) ?? 0) + 1);
    }

    // The positional pairing used to stage only p1 and a3, treating the winning
    // p1 as a healthy attacker for all three exchanges (so p1 was never struck
    // and never left) and leaving the recorded p3 reduction unstaged. The record
    // says a3 takes 3 points, p1 takes 1 and p3 takes 2, and every point is now
    // staged on its recorded target.
    expect([...stagedPoints.keys()].sort()).toEqual([...expectedPoints.keys()].sort());
    for (const [cardId, points] of expectedPoints) {
      expect({ cardId, staged: stagedPoints.get(cardId) ?? 0 }).toEqual({ cardId, staged: points });
    }

    // The planned pairs must not name a card the record leaves undamaged.
    const damaged = new Set(hits.map((hit) => hit.cardId));
    for (const pair of sequence.pairs) {
      expect({ cardId: pair.attackerCardId, damaged: damaged.has(pair.attackerCardId) }).toEqual({
        cardId: pair.attackerCardId,
        damaged: true,
      });
      expect({ cardId: pair.defenderCardId, damaged: damaged.has(pair.defenderCardId) }).toEqual({
        cardId: pair.defenderCardId,
        damaged: true,
      });
    }

    // Every hit keeps its recorded stack position (the absorption entry's
    // `stackIndex`) and slot, so a same-id card elsewhere can never be struck
    // instead. The record's stack position is the authority; the card id
    // identifies the member in this fixture.
    const absorptionByCard = new Map(hits.map((hit) => [hit.cardId, hit]));
    for (const repaint of repaints) {
      const hit = absorptionByCard.get(repaint.cardId);
      expect(hit).toBeDefined();
      expect({ cardId: repaint.cardId, slotIndex: repaint.slotIndex }).toEqual({
        cardId: hit!.cardId,
        slotIndex: hit!.slotIndex,
      });
    }

    for (const hit of hits) {
      expect(repaints.some((repaint) => repaint.cardId === hit.cardId)).toBe(true);
    }
  });

  it('derives the arena and static settlement paintings from the one resolution record (parent AC3/AC4)', () => {
    // Both presentation paths must end at the record's final strengths: the
    // live path after its repaint chain, the static path after its settled
    // repaint plus the single-tick repaints/removals. Neither may invent a
    // value the other cannot derive from the same record.
    const step = reportedFaceOffStep();
    const expected = recordedFinalStrengths(step);

    const live = driveArenaDuels(step, REPORTED_ARENA_BANDS, false);
    const liveBadge = new Map(expected);
    for (const card of [...live.rows.player, ...live.rows.adversary]) {
      liveBadge.set(card.cardId, card.strength);
    }
    for (const repaint of live.repaints) {
      liveBadge.set(repaint.cardId, repaint.strength);
    }

    const staticPath = driveArenaDuels(step, REPORTED_ARENA_BANDS, true);
    const staticBadge = new Map(expected);
    for (const repaint of staticPath.repaints) {
      staticBadge.set(repaint.cardId, repaint.strength);
    }
    for (const entry of staticPath.removed) {
      staticBadge.set(entry.cardId, 0);
    }

    for (const [cardId, finalStrength] of expected) {
      expect({ cardId, path: 'live', painted: liveBadge.get(cardId) ?? null }).toEqual({
        cardId,
        path: 'live',
        painted: finalStrength,
      });
      expect({ cardId, path: 'static', painted: staticBadge.get(cardId) ?? null }).toEqual({
        cardId,
        path: 'static',
        painted: finalStrength,
      });
    }
  });

  it('paints the static path at the recorded final values with no intermediate frames (parent AC3)', () => {
    // Under reduced motion the face-off settles in one tick. The static path
    // may not stage a duel or a crumble, and every value it paints must be the
    // record's final value — never an intermediate countdown.
    const step = reportedFaceOffStep();
    const { repaints } = driveArenaDuels(step, REPORTED_ARENA_BANDS, true);
    const expected = recordedFinalStrengths(step);

    // The positional pairing used to repaint the recorded-removed p1 at 1 (its
    // pre-resolution attacker value) instead of leaving it removed, so the
    // single painted frame disagreed with the record. The static path now
    // settles each card on the record's final value.
    for (const repaint of repaints) {
      expect({
        cardId: repaint.cardId,
        painted: repaint.strength,
        expected: expected.get(repaint.cardId) ?? null,
      }).toEqual({
        cardId: repaint.cardId,
        painted: expected.get(repaint.cardId) ?? null,
        expected: expected.get(repaint.cardId) ?? null,
      });
    }

    // No intermediate frames: a card is repainted at most once on the static
    // path, at its final value (a countdown would repaint it repeatedly).
    const paintsPerCard = new Map<string, number>();
    for (const repaint of repaints) {
      paintsPerCard.set(repaint.cardId, (paintsPerCard.get(repaint.cardId) ?? 0) + 1);
    }
    for (const [cardId, count] of paintsPerCard) {
      expect({ cardId, frames: count }).toEqual({ cardId, frames: 1 });
    }
  });

  /**
   * The supporter-spill contest: the player champion (1) is exhausted by the
   * adversary's strength-3 blow and the remaining 2 spill onto the player's
   * strength-3 supporter, which survives at 1. The player still wins on totals
   * (4 vs 3), so the supporter is a **winner-side** card that absorbed a spill.
   */
  function supporterSpillStep(): ImmediateFaceOffStep {
    const base = reportedFaceOffStep();
    const support: SupportBonus = {
      helpers: [{ cardId: 'sup', slotIndex: 1, strength: 3 }],
      helperIds: ['sup'],
      totalStrength: 3,
      bonus: 3,
    };
    return {
      ...base,
      playerMembers: [
        { cardId: 'p1', strength: 1, deathYear: 1000, stackIndex: 0 },
      ],
      playerSupport: support,
      playerBaseStrength: 1,
      playerStrength: 1,
      playerTotal: 4,
      adversaryMembers: [
        { cardId: 'a1', strength: 3, deathYear: 1000, stackIndex: 0 },
      ],
      adversaryId: 'a1',
      adversaryStrength: 3,
      adversaryBaseStrength: 3,
      adversaryTotal: 3,
      loserCardId: 'a1',
      removedCardIds: ['p1', 'a1'],
      exchange: {
        player: {
          dealt: 4,
          absorbed: [
            {
              cardId: 'p1',
              side: 'player',
              slotIndex: REPORTED_FACE_OFF_SLOT,
              stackIndex: 0,
              strengthBefore: 1,
              strengthAfter: 0,
              removed: true,
            },
            {
              cardId: 'sup',
              side: 'player',
              slotIndex: 1,
              stackIndex: 0,
              strengthBefore: 3,
              strengthAfter: 1,
              removed: false,
            },
          ],
          discarded: 0,
        },
        adversary: {
          dealt: 3,
          absorbed: [
            {
              cardId: 'a1',
              side: 'adversary',
              slotIndex: REPORTED_FACE_OFF_SLOT,
              stackIndex: 0,
              strengthBefore: 3,
              strengthAfter: 0,
              removed: true,
            },
          ],
          discarded: 1,
        },
      },
      strengthReductions: [
        {
          cardId: 'sup',
          side: 'player',
          slotIndex: 1,
          stackIndex: 0,
          strengthBefore: 3,
          strengthAfter: 1,
        },
      ],
    };
  }

  it('stages a spill on the contributing supporter that absorbed it (parent AC5)', () => {
    // The player wins, so its cards are the attackers; the supporter absorbed
    // the adversary's spill (3 → 1), so it must be counter-struck twice on the
    // stage and settle on its recorded reduced strength.
    const step = supporterSpillStep();
    const { sequence, repaints, removed } = driveArenaDuels(step, REPORTED_ARENA_BANDS);

    const supStrikes = sequence.pairs.filter(
      (pair) => pair.attackerCardId === 'sup' || pair.defenderCardId === 'sup',
    );
    expect(supStrikes).toHaveLength(2);
    expect(supStrikes.every((pair) => pair.attackerCardId === 'sup')).toBe(true);
    expect(supStrikes.map((pair) => pair.attackerStrengthBefore)).toEqual([3, 2]);
    expect(supStrikes.map((pair) => pair.attackerFinalStrength)).toEqual([2, 1]);
    // The recorded point's slot travels with the pair, so a same-id card in
    // another slot can never be struck instead.
    expect(supStrikes.every((pair) => pair.attackerSlotIndex === 1)).toBe(true);

    expect(repaints.filter((repaint) => repaint.cardId === 'sup')).toEqual([
      { cardId: 'sup', side: 'player', slotIndex: 1, strength: 2 },
      { cardId: 'sup', side: 'player', slotIndex: 1, strength: 1 },
    ]);
    // The supporter survives, so it takes no removal exit.
    expect(removed.some((entry) => entry.cardId === 'sup')).toBe(false);
    expect(sequence.stragglers).toEqual([]);
  });

  it('never stages an undamaged winner as a stand-in and settles it as a straggler (parent AC5)', () => {
    // Player [1, 1, 3] (5) beats adversary [2] (2). The adversary's 2 damage
    // removes the two strength-1 members; the strength-3 member is never
    // damaged, so no exchange may name it.
    const base = reportedFaceOffStep();
    const step: ImmediateFaceOffStep = {
      ...base,
      playerMembers: [
        { cardId: 'p1', strength: 1, deathYear: 1000, stackIndex: 0 },
        { cardId: 'p2', strength: 1, deathYear: 1001, stackIndex: 1 },
        { cardId: 'p3', strength: 3, deathYear: 1002, stackIndex: 2 },
      ],
      playerStrength: 5,
      playerBaseStrength: 5,
      playerTotal: 5,
      adversaryMembers: [
        { cardId: 'a1', strength: 2, deathYear: 1000, stackIndex: 0 },
      ],
      adversaryId: 'a1',
      adversaryStrength: 2,
      adversaryBaseStrength: 2,
      adversaryTotal: 2,
      loserCardId: 'a1',
      removedCardIds: ['p1', 'p2', 'a1'],
      exchange: {
        player: {
          dealt: 5,
          absorbed: [
            {
              cardId: 'p1',
              side: 'player',
              slotIndex: REPORTED_FACE_OFF_SLOT,
              stackIndex: 0,
              strengthBefore: 1,
              strengthAfter: 0,
              removed: true,
            },
            {
              cardId: 'p2',
              side: 'player',
              slotIndex: REPORTED_FACE_OFF_SLOT,
              stackIndex: 1,
              strengthBefore: 1,
              strengthAfter: 0,
              removed: true,
            },
          ],
          discarded: 0,
        },
        adversary: {
          dealt: 2,
          absorbed: [
            {
              cardId: 'a1',
              side: 'adversary',
              slotIndex: REPORTED_FACE_OFF_SLOT,
              stackIndex: 0,
              strengthBefore: 2,
              strengthAfter: 0,
              removed: true,
            },
          ],
          discarded: 3,
        },
      },
      strengthReductions: undefined,
    };

    const { sequence, repaints, removed } = driveArenaDuels(step, REPORTED_ARENA_BANDS);
    const stagedIds = new Set([
      ...sequence.pairs.flatMap((pair) => [pair.attackerCardId, pair.defenderCardId]),
    ]);

    expect(stagedIds.has('p3')).toBe(false);
    expect(repaints.some((repaint) => repaint.cardId === 'p3')).toBe(false);
    expect(removed.some((entry) => entry.cardId === 'p3')).toBe(false);
    expect(sequence.stragglers).toEqual([
      { cardId: 'p3', side: 'player', finalStrength: 3, removed: false, slotIndex: REPORTED_FACE_OFF_SLOT },
    ]);
    // Every staged card is one the record names, so no undamaged card is used
    // as a stand-in for another member.
    expect([...stagedIds].sort()).toEqual(['a1', 'p1', 'p2']);
  });

  it('keeps a recorded removal settled when the record damages a removed supporter (parent AC5)', () => {
    // Player champion 1 plus helpers 1 and 3 (total 5) beats an adversary of 2.
    // The adversary's 2 damage removes the champion and the strength-1 helper;
    // under the all-participant rows (RISE-0MXUB0ULW007RC7A) the removed helper
    // is staged, so its absorbed point is fought on its own card. The strength-2
    // adversary still counts down to zero and leaves — its recorded removal is
    // never lost.
    const base = reportedFaceOffStep();
    const step: ImmediateFaceOffStep = {
      ...base,
      playerMembers: [{ cardId: 'p1', strength: 1, deathYear: 1000, stackIndex: 0 }],
      playerSupport: {
        helpers: [
          { cardId: 'h1', slotIndex: 1, strength: 1 },
          { cardId: 'h3', slotIndex: 3, strength: 3 },
        ],
        helperIds: ['h1', 'h3'],
        totalStrength: 4,
        bonus: 4,
      },
      playerStrength: 1,
      playerBaseStrength: 1,
      playerTotal: 5,
      adversaryMembers: [{ cardId: 'a1', strength: 2, deathYear: 1000, stackIndex: 0 }],
      adversaryId: 'a1',
      adversaryStrength: 2,
      adversaryBaseStrength: 2,
      adversaryTotal: 2,
      loserCardId: 'a1',
      removedCardIds: ['p1', 'h1', 'a1'],
      exchange: {
        player: {
          dealt: 5,
          absorbed: [
            { cardId: 'p1', side: 'player', slotIndex: REPORTED_FACE_OFF_SLOT, stackIndex: 0, strengthBefore: 1, strengthAfter: 0, removed: true },
            { cardId: 'h1', side: 'player', slotIndex: 1, stackIndex: 0, strengthBefore: 1, strengthAfter: 0, removed: true },
          ],
          discarded: 0,
        },
        adversary: {
          dealt: 2,
          absorbed: [
            { cardId: 'a1', side: 'adversary', slotIndex: REPORTED_FACE_OFF_SLOT, stackIndex: 0, strengthBefore: 2, strengthAfter: 0, removed: true },
          ],
          discarded: 3,
        },
      },
      strengthReductions: undefined,
    };

    const { sequence, repaints } = driveArenaDuels(step, REPORTED_ARENA_BANDS);

    // Both staged attackers keep their own recorded beats — the champion and
    // the removed helper — and the adversary's two recorded points both land.
    expect(
      sequence.pairs.map((pair) => [
        pair.attackerCardId,
        pair.defenderCardId,
        pair.defenderFinalStrength,
      ]),
    ).toEqual([
      ['p1', 'a1', 1],
      ['h1', 'a1', 0],
    ]);
    expect(repaints.filter((repaint) => repaint.cardId === 'a1').map((r) => r.strength)).toEqual([
      1,
      0,
    ]);
    // The last beat lands the adversary on zero, so the live path crumbles it
    // out (a defender at zero is the paired crumble exit).
    expect(sequence.pairs[sequence.pairs.length - 1]!.defenderFinalStrength).toBe(0);
    // The removed helper is a staged row card and takes its own beat, so it is
    // never also listed as an unpaired straggler.
    expect(sequence.stragglers.some((straggler) => straggler.cardId === 'h1')).toBe(false);
    // The undamaged surviving helper is staged and settles as a straggler.
    expect(sequence.stragglers).toEqual([
      { cardId: 'h3', side: 'player', finalStrength: 3, removed: false, slotIndex: 3 },
    ]);
  });
});

/**
 * Per-exchange defeated-card attribution (RISE-0MX0NRP72008GKRR).
 *
 * The parent's intake note claimed the arena fought with "the same attacker
 * sprite in every exchange step" and showed a "generic attacker". This slice
 * verifies that claim against one decided step traced end to end
 * (`arenaDuelSequence` → `duelPairs` → `duelExchange` → `onStrengthChange`) and
 * pins the finding: there is no generic or placeholder attacker — every
 * exchange repaints and slashes the pair's **own** recorded cards, resolved by
 * card id, and each badge drops on the card the strike lands on.
 */
describe('per-exchange defeated-card attribution (RISE-0MX0NRP72008GKRR)', () => {
  /** One arena sprite, seated where its row stages it. */
  interface StagedSprite {
    x: number;
    y: number;
    setScale: ReturnType<typeof vi.fn>;
  }

  /** One `onStrengthChange` repaint joined to the sprite it painted. */
  interface AttributedRepaint {
    readonly cardId: string;
    readonly side: 'player' | 'adversary';
    readonly slotIndex: number;
    readonly strength: number;
    readonly sprite: StagedSprite;
  }

  /** The centre of one slash stroke, reconstructed from its painted line. */
  interface StrokeCentre {
    readonly x: number;
    readonly y: number;
  }

  interface AttributionTrace {
    readonly rows: ReturnType<typeof composeArenaRows>;
    readonly sequence: ArenaDuelSequence;
    readonly repaints: AttributedRepaint[];
    readonly removed: Array<{ readonly cardId: string; readonly side: 'player' | 'adversary' }>;
    readonly strokes: StrokeCentre[];
    readonly sprites: Map<string, StagedSprite>;
    readonly scene: FakeScene;
  }

  /**
   * Drive one decided step through the real arena duel chain, attributing every
   * repaint and every slash stroke to the exact sprite it touched.
   *
   * Each row card gets its own sprite at its arena seat, so a stroke's centre or
   * a repaint's sprite identifies a card unambiguously — a generic or stand-in
   * attacker would fail the identity assertions. The combatants report the row
   * card's going-in strength (the value the controller restores before the
   * reveal) and the record's own `strengthBefore` then drives each exchange.
   */
  function driveAttributedDuels(
    step: ImmediateFaceOffStep,
    bands: {
      readonly adversaryRow: ReturnType<typeof createTheRisingLayout>['arena']['adversaryRow'];
      readonly playerRow: ReturnType<typeof createTheRisingLayout>['arena']['playerRow'];
    },
    options: { readonly reducedMotion?: boolean; readonly skipFirstPair?: boolean } = {},
  ): AttributionTrace {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    animator.reducedMotion = options.reducedMotion ?? false;
    const rows = composeArenaRows(step, bands);
    const sequence = arenaDuelSequence(rows, step);
    const sprites = new Map<string, StagedSprite>();
    for (const card of [...rows.player, ...rows.adversary]) {
      sprites.set(`${card.side}:${card.cardId}`, {
        x: card.seat.x,
        y: card.seat.y,
        setScale: vi.fn(),
      });
    }
    const repaints: AttributedRepaint[] = [];
    const removed: Array<{ cardId: string; side: 'player' | 'adversary' }> = [];
    const settled = vi.fn();
    const combatant = (side: 'player' | 'adversary', cardId: string) => {
      const row = (side === 'player' ? rows.player : rows.adversary).find(
        (card) => card.cardId === cardId,
      )!;
      const sprite = sprites.get(`${side}:${cardId}`)!;
      return {
        cardId,
        side,
        slotIndex: row.slotIndex,
        sprite,
        displayedStrength: row.strength,
      };
    };
    animator.duelPairs({
      sequence,
      resolvePair: (pair) => {
        if (options.skipFirstPair && pair === sequence.pairs[0]) return undefined;
        if (
          !sprites.has(`${pair.attackerSide}:${pair.attackerCardId}`)
          || !sprites.has(`${pair.defenderSide}:${pair.defenderCardId}`)
        ) {
          return undefined;
        }
        return {
          attacker: combatant(pair.attackerSide, pair.attackerCardId) as never,
          defender: combatant(pair.defenderSide, pair.defenderCardId) as never,
        };
      },
      resolveStraggler: (straggler) =>
        sprites.get(`${straggler.side}:${straggler.cardId}`) as never,
      onStrengthChange: (cardId, side, slotIndex, strength) => {
        repaints.push({
          cardId,
          side,
          slotIndex,
          strength,
          sprite: sprites.get(`${side}:${cardId}`)!,
        });
      },
      onRemove: (cardId, side) => {
        removed.push({ cardId, side });
      },
      onComplete: settled,
    });
    drainArena(scene, settled);
    expect(settled).toHaveBeenCalledTimes(1);

    // `drawSlashStroke` paints from the centre's lower-left to its upper-right,
    // so the painted line's midpoint is the centre it was drawn across.
    const strokes = scene.add.graphics.mock.results.map((result) => {
      const graphics = result.value as ReturnType<typeof makeGraphics>;
      const from = graphics.moveTo.mock.calls[0] as [number, number];
      const to = graphics.lineTo.mock.calls[0] as [number, number];
      return { x: (from[0] + to[0]) / 2, y: (from[1] + to[1]) / 2 };
    });

    return { rows, sequence, repaints, removed, strokes, sprites, scene };
  }

  function expectStrokeCentre(stroke: StrokeCentre, point: { x: number; y: number }): void {
    expect(stroke.x).toBeCloseTo(point.x, 6);
    expect(stroke.y).toBeCloseTo(point.y, 6);
  }

  it('repaints and slashes the pair’s own recorded cards, never a generic attacker (AC0/AC1/AC2)', () => {
    const step = reportedFaceOffStep();
    const trace = driveAttributedDuels(step, REPORTED_ARENA_BANDS);

    // The record decides the fight: three absorbed points trade three
    // exchanges, each pair carrying its own recorded cards.
    expect(
      trace.sequence.pairs.map((pair) => [
        `${pair.attackerSide}:${pair.attackerCardId}`,
        `${pair.defenderSide}:${pair.defenderCardId}`,
      ]),
    ).toEqual([
      ['player:p1', 'adversary:a3'],
      ['player:p3', 'adversary:a3'],
      ['player:p3', 'adversary:a3'],
    ]);

    // Every repaint names a card, and that card resolves to its own staged
    // sprite — the stage holds one sprite per row card and no extra stand-in.
    expect(trace.sprites.size).toBe(trace.rows.player.length + trace.rows.adversary.length);
    expect(trace.repaints.map((repaint) => `${repaint.side}:${repaint.cardId}:${repaint.strength}`))
      .toEqual([
        'player:p1:0', 'adversary:a3:2',
        'player:p3:2', 'adversary:a3:1',
        'player:p3:1', 'adversary:a3:0',
      ]);

    // The record's absorption entries are the only cards any badge or stroke
    // may name: a role-generic sprite would carry a card the record never
    // damages, and there is none.
    const damaged = new Set<string>();
    for (const side of ['player', 'adversary'] as const) {
      for (const entry of step.exchange[side].absorbed) damaged.add(entry.cardId);
    }
    for (const repaint of trace.repaints) {
      expect(damaged.has(repaint.cardId), `${repaint.cardId} was repainted`).toBe(true);
    }

    // One exchange per recorded point: the blow is drawn across the
    // **defender's** own sprite and the counter-strike across the attacker's
    // lunge toward it. Each badge drops on the card its stroke landed on.
    let exchangeIndex = 0;
    for (const pair of trace.sequence.pairs) {
      const attackerSprite = trace.sprites.get(`${pair.attackerSide}:${pair.attackerCardId}`)!;
      const defenderSprite = trace.sprites.get(`${pair.defenderSide}:${pair.defenderCardId}`)!;
      const attackerLunge = {
        x: attackerSprite.x
          + (defenderSprite.x - attackerSprite.x) * RISING_ATTACK_LUNGE_FRACTION,
        y: attackerSprite.y
          + (defenderSprite.y - attackerSprite.y) * RISING_ATTACK_LUNGE_FRACTION,
      };
      const exchanges = duelExchangePlan(
        pair.attackerStrengthBefore ?? 0,
        pair.attackerFinalStrength,
        pair.defenderStrengthBefore ?? 0,
        pair.defenderFinalStrength,
      );
      for (const exchange of exchanges) {
        const blow = trace.strokes[exchangeIndex * 2]!;
        const counter = trace.strokes[exchangeIndex * 2 + 1]!;
        const attackerRepaint = trace.repaints[exchangeIndex * 2]!;
        const defenderRepaint = trace.repaints[exchangeIndex * 2 + 1]!;

        // Identity, not equality: each exchange uses the pair's own sprite.
        expect(attackerRepaint.sprite).toBe(attackerSprite);
        expect(defenderRepaint.sprite).toBe(defenderSprite);
        // The blow lands on the defender, whose badge drops with it…
        expectStrokeCentre(blow, defenderSprite);
        expect(defenderRepaint.strength).toBe(exchange.defenderStrength);
        // …and the counter-strike lands on the attacker, whose badge drops too.
        expectStrokeCentre(counter, attackerLunge);
        expect(attackerRepaint.strength).toBe(exchange.attackerStrength);
        exchangeIndex += 1;
      }
    }
    expect(exchangeIndex * 2).toBe(trace.strokes.length);
    expect(exchangeIndex * 2).toBe(trace.repaints.length);
  });

  it('keeps the recorded roles: the winner lunges and slashes, the loser counter-strikes (AC4)', () => {
    const step = reportedFaceOffStep();
    const trace = driveAttributedDuels(step, REPORTED_ARENA_BANDS);
    const pair = trace.sequence.pairs[0]!;
    // The record named the player the winner, so the player's card is the
    // attacker and the adversary's card the defender — no role swap.
    expect(pair.attackerSide).toBe(step.outcome);
    expect(pair.defenderSide).toBe('adversary');

    const attackerSprite = trace.sprites.get(`${pair.attackerSide}:${pair.attackerCardId}`)!;
    const defenderSprite = trace.sprites.get(`${pair.defenderSide}:${pair.defenderCardId}`)!;
    const attackerLunge = {
      x: attackerSprite.x
        + (defenderSprite.x - attackerSprite.x) * RISING_ATTACK_LUNGE_FRACTION,
      y: attackerSprite.y
        + (defenderSprite.y - attackerSprite.y) * RISING_ATTACK_LUNGE_FRACTION,
    };
    const defenderLunge = {
      x: defenderSprite.x
        + (attackerSprite.x - defenderSprite.x) * RISING_ATTACK_LUNGE_FRACTION,
      y: defenderSprite.y
        + (attackerSprite.y - defenderSprite.y) * RISING_ATTACK_LUNGE_FRACTION,
    };
    const configs = trace.scene.tweens.add.mock.calls.map(
      (call) => call[0] as Record<string, unknown>,
    );
    const movedTo = (sprite: StagedSprite, point: { x: number; y: number }): boolean =>
      configs.some(
        (config) =>
          config.targets === sprite
          && Math.abs(Number(config.x) - point.x) < 1e-6
          && Math.abs(Number(config.y) - point.y) < 1e-6,
      );
    // The winner moves first, lunging toward the loser…
    expect(configs[0]!.targets).toBe(attackerSprite);
    expect(movedTo(attackerSprite, attackerLunge)).toBe(true);
    // …and the loser answers with its own counter-strike, never the reverse.
    expect(movedTo(defenderSprite, defenderLunge)).toBe(true);
  });

  it('never repaints a card whose sprite the arena could not stage (AC2)', () => {
    const step = reportedFaceOffStep();
    const trace = driveAttributedDuels(step, REPORTED_ARENA_BANDS, { skipFirstPair: true });

    // The first pair cannot be staged, so it paints nothing and draws no
    // strokes: a repaint would name a card that is not on the stage.
    expect(trace.repaints.map((repaint) => `${repaint.cardId}:${repaint.strength}`)).toEqual([
      'p3:2', 'a3:1', 'p3:1', 'a3:0',
    ]);
    expect(trace.strokes).toHaveLength(4);
    for (const repaint of trace.repaints) {
      expect(trace.sprites.get(`${repaint.side}:${repaint.cardId}`)).toBe(repaint.sprite);
    }
  });

  it('settles in one static tick under reduced motion with no stroke (AC5)', () => {
    const step = reportedFaceOffStep();
    const trace = driveAttributedDuels(step, REPORTED_ARENA_BANDS, { reducedMotion: true });

    // No duel, no slash, no crumble: the stage is painted once at the record's
    // final values and the removed cards are hidden where they stood.
    expect(trace.scene.tweens.add).not.toHaveBeenCalled();
    expect(trace.strokes).toEqual([]);
    expect(trace.repaints.map((repaint) => `${repaint.side}:${repaint.cardId}:${repaint.strength}`))
      .toEqual(['player:p3:1']);
    expect(trace.removed.map((entry) => `${entry.side}:${entry.cardId}`)).toEqual([
      'player:p1', 'adversary:a3',
    ]);
  });

  it('presents the recorded exchange without touching the resolution record (AC5)', () => {
    const step = reportedFaceOffStep();
    const before = JSON.stringify(step);
    driveAttributedDuels(step, REPORTED_ARENA_BANDS);
    // Presentation only: the staged fight reads the record and never writes it.
    expect(JSON.stringify(step)).toBe(before);
  });

  it('AC3 — reduced motion keeps every participant’s attack beat coverage with the record’s strengths, damage and removals', () => {
    // The reported contest plus one surviving, never-damaged supporter per
    // side: the supporters are unpaired stragglers, so the face-off has both
    // recorded pair exchanges and support attack beats.
    const base = reportedFaceOffStep();
    const step: ImmediateFaceOffStep = {
      ...base,
      playerSupport: {
        helpers: [{ cardId: 'sup', slotIndex: 1, strength: 2 }],
        helperIds: ['sup'],
        totalStrength: 2,
        bonus: 2,
      },
      adversarySupport: {
        helpers: [{ cardId: 'guard', slotIndex: 3, strength: 1 }],
        helperIds: ['guard'],
        totalStrength: 1,
        bonus: 1,
      },
    };
    const rows = composeArenaRows(step, REPORTED_ARENA_BANDS);
    const participantKeys = [...rows.player, ...rows.adversary]
      .map((card) => `${card.side}:${card.cardId}`)
      .sort();
    expect(participantKeys).toEqual([
      'adversary:a3',
      'adversary:guard',
      'player:p1',
      'player:p3',
      'player:sup',
    ]);

    const live = driveAttributedDuels(step, REPORTED_ARENA_BANDS);
    const reduced = driveAttributedDuels(step, REPORTED_ARENA_BANDS, { reducedMotion: true });

    // Both paths plan the same attack coverage: every staged participant is
    // either a recorded pair combatant or a support-attack straggler.
    const attackCoverage = (sequence: ArenaDuelSequence): string[] =>
      [...new Set([
        ...sequence.pairs.flatMap((pair) => [
          `${pair.attackerSide}:${pair.attackerCardId}`,
          `${pair.defenderSide}:${pair.defenderCardId}`,
        ]),
        ...sequence.stragglers.map((straggler) => `${straggler.side}:${straggler.cardId}`),
      ])].sort();
    expect(attackCoverage(live.sequence)).toEqual(participantKeys);
    expect(attackCoverage(reduced.sequence)).toEqual(participantKeys);
    expect(reduced.sequence).toEqual(live.sequence);
    expect(reduced.rows).toEqual(live.rows);
    expect(live.sequence.stragglers.length).toBeGreaterThan(0);

    // Animated path: each unpaired participant plays its support attack beat,
    // and every paired participant fights its recorded exchanges, so every
    // participant attacks at least once.
    const supportAttackers = new Set<string>();
    for (const [options] of live.scene.tweens.add.mock.calls) {
      const config = options as { targets?: unknown; duration?: number };
      if (config.duration !== RISING_SUPPORT_ATTACK_LUNGE_DURATION) continue;
      for (const [key, sprite] of live.sprites) {
        if (sprite === config.targets) supportAttackers.add(key);
      }
    }
    expect([...supportAttackers].sort()).toEqual(
      live.sequence.stragglers
        .map((straggler) => `${straggler.side}:${straggler.cardId}`)
        .sort(),
    );
    const pairedAttackers = new Set(
      live.sequence.pairs.flatMap((pair) => [
        `${pair.attackerSide}:${pair.attackerCardId}`,
        `${pair.defenderSide}:${pair.defenderCardId}`,
      ]),
    );
    expect([...new Set([...pairedAttackers, ...supportAttackers])].sort()).toEqual(
      participantKeys,
    );

    // Reduced path: nothing travels and nothing is stroked, but the same
    // sequence carries every attack beat and settles the record’s final
    // strengths and removals for every participant.
    expect(reduced.scene.tweens.add).not.toHaveBeenCalled();
    expect(reduced.scene.time.delayedCall).not.toHaveBeenCalled();
    expect(reduced.strokes).toEqual([]);

    const expectedRemoved = [...rows.player, ...rows.adversary]
      .filter((card) => card.removed)
      .map((card) => `${card.side}:${card.cardId}`)
      .sort();
    expect(expectedRemoved).toEqual(['adversary:a3', 'player:p1']);
    expect(reduced.removed.map((entry) => `${entry.side}:${entry.cardId}`).sort()).toEqual(
      expectedRemoved,
    );

    const reducedById = new Map(
      (step.strengthReductions ?? []).map((entry) => [entry.cardId, entry.strengthAfter]),
    );
    const expectedFinal = new Map<string, number>();
    for (const card of [...rows.player, ...rows.adversary]) {
      expectedFinal.set(
        `${card.side}:${card.cardId}`,
        card.removed ? 0 : (reducedById.get(card.cardId) ?? card.strength),
      );
    }
    const painted = (trace: typeof live): Map<string, number> => {
      const badge = new Map<string, number>();
      for (const card of [...trace.rows.player, ...trace.rows.adversary]) {
        badge.set(`${card.side}:${card.cardId}`, card.strength);
      }
      for (const repaint of trace.repaints) {
        badge.set(`${repaint.side}:${repaint.cardId}`, repaint.strength);
      }
      for (const removal of trace.removed) {
        badge.set(`${removal.side}:${removal.cardId}`, 0);
      }
      return badge;
    };
    const livePainted = painted(live);
    const reducedPainted = painted(reduced);
    for (const [key, expected] of expectedFinal) {
      expect({ key, path: 'animated', painted: livePainted.get(key) }).toEqual({
        key,
        path: 'animated',
        painted: expected,
      });
      expect({ key, path: 'reduced', painted: reducedPainted.get(key) }).toEqual({
        key,
        path: 'reduced',
        painted: expected,
      });
    }
  });
});

// ── Mutual-wipe decided face-off exit beat (RISE-0MX4X34EN009SCCL) ───────────
//
// A **mutual wipe** is a decided step (one side still wins on totals) whose
// exchange destroys the winning side's own contested stack as well, so both
// combatants' cards leave the board. The losing champion already crumbles
// through the pair's defeat exit; the wiped-out winner must play the same
// shared crumble exit beat instead of blinking away when the arena stage
// clears (its card is removed, so the settled repaint leaves it out and the
// arena tail's `alreadyPresented` skips it).
describe('mutual-wipe decided face-off exit beat (RISE-0MX4X34EN009SCCL)', () => {
  const layout = createTheRisingLayout(THE_RISING_LAYOUT, THE_RISING_VIEWPORT);
  const bands = {
    adversaryRow: layout.arena.adversaryRow,
    playerRow: layout.arena.playerRow,
  };

  const emptySupport: SupportBonus = {
    helpers: [],
    helperIds: [],
    totalStrength: 0,
    bonus: 0,
  };

  function member(cardId: string, strength: number, stackIndex: number): FaceOffStackMember {
    return { cardId, strength, deathYear: 1000 + stackIndex, stackIndex };
  }

  /**
   * The rules layer's mutual-wipe record: the player wins on totals (4 vs 3)
   * while the adversary's strength-3 blow destroys the player's own contested
   * champion `p1` (1 → 0) and spills onto the strength-3 supporter `sup`
   * (3 → 1, survives). Both contested champions leave the board; a removed
   * card carries no `strengthReductions` entry, only its removal.
   */
  function mutualWipeStep(): ImmediateFaceOffStep {
    return {
      slotIndex: REPORTED_FACE_OFF_SLOT,
      playerId: 'p1',
      adversaryId: 'a3',
      playerStrength: 1,
      adversaryStrength: 3,
      playerMembers: [member('p1', 1, 0)],
      adversaryMembers: [member('a3', 3, 0)],
      playerBaseStrength: 1,
      adversaryBaseStrength: 3,
      playerSupport: {
        helpers: [{ cardId: 'sup', slotIndex: 1, strength: 3 }],
        helperIds: ['sup'],
        totalStrength: 3,
        bonus: 3,
      },
      adversarySupport: emptySupport,
      playerTotal: 4,
      adversaryTotal: 3,
      tie: false,
      outcome: 'player',
      winner: 'player',
      loser: 'adversary',
      loserCardId: 'a3',
      // A mutual wipe awards nothing to either side (Q8).
      playerVp: 0,
      adversaryVp: 0,
      bothCardVp: false,
      ownStrengthVp: 0,
      removedCardIds: ['p1', 'a3'],
      disposals: [],
      exchange: {
        player: {
          dealt: 4,
          absorbed: [
            {
              cardId: 'p1',
              side: 'player',
              slotIndex: REPORTED_FACE_OFF_SLOT,
              stackIndex: 0,
              strengthBefore: 1,
              strengthAfter: 0,
              removed: true,
            },
            {
              cardId: 'sup',
              side: 'player',
              slotIndex: 1,
              stackIndex: 0,
              strengthBefore: 3,
              strengthAfter: 1,
              removed: false,
            },
          ],
          discarded: 0,
        },
        adversary: {
          dealt: 3,
          absorbed: [
            {
              cardId: 'a3',
              side: 'adversary',
              slotIndex: REPORTED_FACE_OFF_SLOT,
              stackIndex: 0,
              strengthBefore: 3,
              strengthAfter: 0,
              removed: true,
            },
          ],
          discarded: 1,
        },
      },
      strengthReductions: [
        {
          cardId: 'sup',
          side: 'player',
          slotIndex: 1,
          stackIndex: 0,
          strengthBefore: 3,
          strengthAfter: 1,
        },
      ],
      shifted: false,
    };
  }

  /**
   * The same record as a pre-record fixture that reports no absorption exchange
   * (both `absorbed` lists empty), so the sequence falls back to row pairing.
   */
  function mutualWipeRowPairedStep(): ImmediateFaceOffStep {
    return {
      ...mutualWipeStep(),
      exchange: {
        player: { dealt: 0, absorbed: [], discarded: 0 },
        adversary: { dealt: 0, absorbed: [], discarded: 0 },
      },
    };
  }

  /** A decided step where the winner's own contested stack survives: 2 vs 1. */
  function winnerSurvivesStep(): ImmediateFaceOffStep {
    const base = mutualWipeStep();
    return {
      ...base,
      playerStrength: 2,
      playerBaseStrength: 2,
      playerMembers: [member('p1', 2, 0)],
      playerSupport: emptySupport,
      playerTotal: 2,
      adversaryStrength: 1,
      adversaryBaseStrength: 1,
      adversaryMembers: [member('a3', 1, 0)],
      adversaryTotal: 1,
      playerVp: 1,
      removedCardIds: ['a3'],
      exchange: {
        player: {
          dealt: 2,
          absorbed: [
            {
              cardId: 'p1',
              side: 'player',
              slotIndex: REPORTED_FACE_OFF_SLOT,
              stackIndex: 0,
              strengthBefore: 2,
              strengthAfter: 1,
              removed: false,
            },
          ],
          discarded: 0,
        },
        adversary: {
          dealt: 1,
          absorbed: [
            {
              cardId: 'a3',
              side: 'adversary',
              slotIndex: REPORTED_FACE_OFF_SLOT,
              stackIndex: 0,
              strengthBefore: 1,
              strengthAfter: 0,
              removed: true,
            },
          ],
          discarded: 1,
        },
      },
      strengthReductions: [
        {
          cardId: 'p1',
          side: 'player',
          slotIndex: REPORTED_FACE_OFF_SLOT,
          stackIndex: 0,
          strengthBefore: 2,
          strengthAfter: 1,
        },
      ],
    };
  }

  interface DrivenArena {
    readonly rows: ReturnType<typeof composeArenaRows>;
    readonly sequence: ArenaDuelSequence;
    readonly sprites: Map<string, ArenaRowSprite>;
    readonly repaints: Array<{ cardId: string; side: 'player' | 'adversary'; strength: number }>;
    readonly scene: FakeScene;
  }

  /** Drive one step through the real arena duel chain over inert row sprites. */
  function driveArena(step: ImmediateFaceOffStep): DrivenArena {
    const scene = makeScene();
    const animator = new TheRisingAnimator(scene as never, null);
    const rows = composeArenaRows(step, bands);
    const sequence = arenaDuelSequence(rows, step);
    const sprites = new Map<string, ArenaRowSprite>(
      [...rows.player, ...rows.adversary].map((card) => [
        `${card.side}:${card.cardId}`,
        { x: card.seat.x, y: card.seat.y, setScale: vi.fn() },
      ]),
    );
    const repaints: DrivenArena['repaints'] = [];
    const combatant = (side: 'player' | 'adversary', cardId: string): never => {
      const row = rows[side].find((card) => card.cardId === cardId)!;
      return {
        cardId,
        side,
        slotIndex: row.slotIndex,
        sprite: sprites.get(`${side}:${cardId}`)!,
        displayedStrength: row.strength,
      } as never;
    };
    const settled = vi.fn();
    animator.duelPairs({
      sequence,
      resolvePair: (pair) => ({
        attacker: combatant(pair.attackerSide, pair.attackerCardId),
        defender: combatant(pair.defenderSide, pair.defenderCardId),
      }),
      resolveStraggler: (straggler) =>
        sprites.get(`${straggler.side}:${straggler.cardId}`) as never,
      onStrengthChange: (cardId, side, _slotIndex, strength) => {
        repaints.push({ cardId, side, strength });
      },
      onComplete: settled,
    });
    drainArena(scene, settled);
    return { rows, sequence, sprites, repaints, scene };
  }

  it('pins the wiped winner\'s pair final strength to zero on the record-driven path (AC1/AC4)', () => {
    const step = mutualWipeStep();
    const sequence = arenaDuelSequence(composeArenaRows(step, bands), step);

    // The wiped-out winner's absorbed point is a pair of its own and lands on
    // zero — the record removed the card, so it is destroyed like a defender.
    const wipedWinnerPairs = sequence.pairs.filter((pair) => pair.attackerCardId === 'p1');
    expect(wipedWinnerPairs).toHaveLength(1);
    expect(wipedWinnerPairs[0]).toMatchObject({
      attackerSide: 'player',
      defenderSide: 'adversary',
      attackerFinalStrength: 0,
    });
    // The losing champion's own final point lands on zero too.
    expect(sequence.pairs[sequence.pairs.length - 1]!.defenderFinalStrength).toBe(0);
  });

  it('pins the wiped winner\'s pair final strength to zero on the row-paired fallback (AC4)', () => {
    const step = mutualWipeRowPairedStep();
    const sequence = arenaDuelSequence(composeArenaRows(step, bands), step);

    // No absorption exchange record: the decided fallback pairs the rows
    // weakest-first. The removed winner still reads zero — never its composed
    // pre-resolution strength.
    expect(sequence.tie).toBe(false);
    expect(sequence.pairs).toHaveLength(1);
    expect(sequence.pairs[0]).toMatchObject({
      attackerCardId: 'p1',
      defenderCardId: 'a3',
      attackerFinalStrength: 0,
      defenderFinalStrength: 0,
    });
    // The surviving supporter is unpaired and reports its recorded truth.
    expect(sequence.stragglers).toEqual([
      {
        cardId: 'sup',
        side: 'player',
        finalStrength: 1,
        removed: false,
        slotIndex: 1,
      },
    ]);
  });

  it('crumbles both the wiped winner and the loser in the animator (AC1)', () => {
    // Both the record-driven shape and the row-paired fallback must present
    // both exit beats; the fallback is the shape that used to crumble only
    // the defender.
    for (const [shape, step] of [
      ['record-driven', mutualWipeStep()],
      ['row-paired fallback', mutualWipeRowPairedStep()],
    ] as const) {
      const { sprites, scene } = driveArena(step);
      const p1 = sprites.get('player:p1')!;
      const a3 = sprites.get('adversary:a3')!;
      expect(
        { shape, crumbles: crumbleTweensFor(scene, p1).length },
      ).toEqual({ shape, crumbles: 1 });
      expect(
        { shape, crumbles: crumbleTweensFor(scene, a3).length },
      ).toEqual({ shape, crumbles: 1 });
      // The surviving supporter never leaves.
      expect(
        { shape, crumbles: crumbleTweensFor(scene, sprites.get('player:sup')!).length },
      ).toEqual({ shape, crumbles: 0 });
      // Each crumbled card is thrown clear of its own row: the player's card
      // down and away, the adversary's up and away.
      const throwFor = (target: ArenaRowSprite) =>
        scene.tweens.add.mock.calls
          .map(([options]) => options as Record<string, unknown>)
          .filter(
            (options) =>
              options.targets === target && options.duration === RISING_THROW_DURATION,
          );
      expect({ shape, throws: throwFor(p1).map((options) => options.y) }).toEqual({
        shape,
        throws: [p1.y + RISING_THROW_DISTANCE],
      });
      expect({ shape, throws: throwFor(a3).map((options) => options.y) }).toEqual({
        shape,
        throws: [a3.y - RISING_THROW_DISTANCE],
      });
    }
  });

  it('keeps a decided step where the winner survives unchanged: one crumble and the repainted survivor (AC3)', () => {
    const step = winnerSurvivesStep();
    const { sequence, sprites, scene, repaints } = driveArena(step);

    expect(sequence.pairs).toEqual([
      expect.objectContaining({
        attackerCardId: 'p1',
        defenderCardId: 'a3',
        attackerFinalStrength: 1,
        defenderFinalStrength: 0,
      }),
    ]);
    expect(crumbleTweensFor(scene, sprites.get('player:p1')!)).toHaveLength(0);
    expect(crumbleTweensFor(scene, sprites.get('adversary:a3')!)).toHaveLength(1);
    // The surviving winner is repainted to its truthful reduced strength.
    expect(repaints.filter((repaint) => repaint.cardId === 'p1')).toEqual([
      { cardId: 'p1', side: 'player', strength: 1 },
    ]);
  });

  it('never rewrites the resolution record: presentation only (AC5)', () => {
    for (const step of [mutualWipeStep(), mutualWipeRowPairedStep()]) {
      const before = JSON.stringify(step);
      driveArena(step);
      expect(JSON.stringify(step)).toBe(before);
    }
  });
});
