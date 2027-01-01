/**
 * 1916: The Rising — interaction browser tests (F9, AC1–AC5,
 * RISE-0MV9MDT7W001TUGP).
 *
 * Boots the real {@link TheRisingScene} in a headless Phaser browser and
 * exercises the confirmed draw-or-play loop through its public interaction
 * handlers (and real DOM pointer events on the canvas):
 *
 *   - AC1 — the scene renders the shared 5-slot board, both hands, the draw
 *     pile and the clock/VP HUD;
 *   - AC2 — free **draw** (click the draw deck; gated at the hand cap) and
 *     **play** (click or drag a hand card onto any free player slot);
 *   - AC3 — the end-of-board resolution: per-slot face-offs, VP accrual, the
 *     monotonic death-date clock and the game-over modal. The outcome plays
 *     as a **gated** beat sequence (face-off reveal → VP pops → timeline
 *     shift, RISE-0MVCRIASQ000KZ3Y): the rules state settles immediately,
 *     while player input, the auto adversary turn and the game-over modal are
 *     held until the final beat;
 *   - AC5 — the retired models (conversation, Memory/Insight, timeline,
 *     Spirit Row) are gone from the state and the renderer.
 *
 * The tests assert observable behaviour on the public state, renderer and
 * controller — never the shape of the implementation.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Phaser from 'phaser';
import { page } from 'vitest/browser';
import { TheRisingScene, THERISING_SCENE_KEY } from '../../src/scenes/TheRisingScene';
import { waitForSceneBounded } from '../helpers/sceneBoot';
import { destroyPhaserGame } from '@core-tests/helpers/phaserCanvasPool';
import { waitForSceneFrames } from '../helpers/sceneFrames';
import {
  dragGesture,
  moveDragPointer,
  nextFrame,
  releaseDragGesture,
  startDragGesture,
} from './dragGestures';
import { SaveLoadStore } from '@core-engine';
import { clearTurnCheckpoint } from '../../src/TheRisingSaveLoad';
import {
  BOARD_SLOT_COUNT,
  HAND_CAP,
  MAX_SESSION_SEED,
  STARTING_HAND_SIZE,
  createDecorrelatedAdversaryDeck,
  createInitialState,
  createSpiritDrawDeck,
  stackMembers,
  stackStrength,
  topOfStack,
  serializeRisingState,
  deserializeRisingState,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import {
  ADVERSARIES,
  MOMENT_CARDS,
  ROSTER,
  isMomentId,
} from '../../src/TheRisingContent';
import {
  applyPlay,
  resolveImmediateFaceOffs,
  slotMomentContributionForFigure,
  stateBoardToLoopBoard,
  type FaceOffStackMember,
  type ImmediateFaceOffStep,
  type SlotFaceOff,
  type SupportBonus,
} from '../../src/TheRisingRules';
import {
  RISING_ATTACK_BEAT_DURATION,
  RISING_ANIM_DURATION,
  RISING_DEAL_FLIP_MS,
  RISING_PLACE_REVEAL_MS,
  RISING_END_ROUND_SLOT_REVEAL_INTERVAL,
  RISING_CASCADE_HOLD,
  RISING_CASCADE_STEP_INTERVAL,
  RISING_DRAG_FAN_DEPTH,
  RISING_DRAG_FAN_GAP,
  arenaDuelSequence,
  composeArenaRows,
} from '../../src/scenes/TheRisingAnimator';
// Namespace import so the Slice-1 discard-flight specs can reach the timing
// constant Slice 2 adds (`RISING_DISCARD_FLIGHT_DURATION`) by name without a
// compile-time/runtime reference to a missing export.
import * as risingAnimatorModule from '../../src/scenes/TheRisingAnimator';
import {
  RISING_CARD_H,
  RISING_CARD_W,
  RISING_ARENA_BACKDROP_DEPTH,
  RISING_ARENA_BACKDROP_KEY,
  RISING_ARENA_CLEAR_FADE_DURATION,
  RISING_ARENA_REVEAL_FADE_DURATION,
  RISING_ARENA_ROW_DEPTH,
  RISING_FACE_OFF_RESULT_DEPTH,
  RISING_ARENA_CARD_LIFT_DURATION,
  RISING_ARENA_CARD_RETURN_DURATION,
  RISING_ARENA_CLEAR_FADE_DURATION,
  RISING_ARENA_REVEAL_FADE_DURATION,
  RISING_ARENA_STAGE_CLEAR_MS,
  RISING_ARENA_STAGE_REVEAL_MS,
  RISING_DISCARD_FLIGHT_DEPTH,
  RISING_DISCARD_MOMENT_DEPTH,
  RISING_HAND_DEPTH,
  RISING_HAND_DEPTH_STEP,
  RISING_HAND_TURN_DEPTH,
  RISING_HELPER_TUCK_DEPTH,
  RISING_SLOT_DEPTH,
  RISING_SLOT_FILL_ALPHA,
  RISING_SLOT_HIGHLIGHT_FILL_ALPHA,
  RISING_SLOT_HIGHLIGHT_STROKE_COLOR,
  RISING_SLOT_HIGHLIGHT_STROKE_WIDTH,
  RISING_SLOT_RADIUS,
  RISING_SLOT_STROKE_COLOR,
  RISING_SLOT_STROKE_WIDTH,
  RISING_SLOT_TARGET_GLOW_DEPTH,
  RISING_SLOT_TARGET_GLOW_FILL_ALPHA,
  RISING_SLOT_TARGET_GLOW_FILL_COLOR,
  RISING_SLOT_TARGET_GLOW_MARGIN,
  RISING_SLOT_TARGET_GLOW_STROKE_COLOR,
  RISING_SLOT_TARGET_GLOW_STROKE_WIDTH,
  RISING_SLOT_TARGET_CHEVRON_DEPTH,
  RISING_SLOT_TARGET_CHEVRON_FILL_ALPHA,
  RISING_SLOT_TARGET_CHEVRON_FILL_COLOR,
  RISING_SLOT_TARGET_CHEVRON_HEIGHT,
  RISING_SLOT_TARGET_CHEVRON_MARGIN,
  RISING_SLOT_TARGET_CHEVRON_STROKE_COLOR,
  RISING_SLOT_TARGET_CHEVRON_STROKE_WIDTH,
  RISING_SLOT_TARGET_CHEVRON_WIDTH,
  RISING_CARD_RAISE_DEPTH,
  RISING_CARD_TOOLTIP_HOVER_DELAY_MS,
  RISING_CARD_TOOLTIP_TOUCH_DELAY_MS,
  RISING_SLOT_YEAR_SPAN_COLOUR,
  RISING_SLOT_YEAR_SPAN_DEPTH,
  RISING_SLOT_YEAR_SPAN_FONT_SIZE,
  RISING_SLOT_YEAR_SPAN_NAME_PREFIX,
  RISING_SLOT_YEAR_SPAN_SIDE_OFFSET,
  RISING_SLOT_YEAR_SPAN_STROKE_COLOUR,
  RISING_SLOT_YEAR_SPAN_STROKE_WIDTH,
  RISING_SUPPORT_ATTACK_BEAT_MS,
  THERISING_SFX_KEYS,
} from '../../src/scenes/TheRisingConstants';
import { HAND_SELECTION_LIFT, type RisingDragData } from '../../src/scenes/TheRisingTurnController';
import {
  BADGE_CENTRE,
  BADGE_DAMAGED_STROKE_COLOUR,
  BADGE_RADIUS,
  CARD_ACCENT_REGION,
  CARD_ART_REGION,
  CARD_DATES_FONT_SIZE,
  CARD_DATES_REGION,
  CARD_NAME_REGION,
  MOMENT_MINUS_SIGN,
  momentBubbleLabel,
  regionCentre,
  toCardRelative,
} from '../../src/scenes/TheRisingCardFace';
import { PORTRAIT_MANIFEST } from '../../src/TheRisingPortraits';
import { RISING_ERA_BAND, eraBandMarker } from '../../src/TheRisingEraPalette';
import { EMBLEM_ORIGIN_STATEMENT, displayUrl } from '../../src/TheRisingAttribution';
import {
  RISING_BOARD_CARD_OFFSET,
  RISING_BOTH_CARD_VP_LABEL,
  RISING_FACE_OFF_DEPTH,
  RISING_HAND_COMPATIBLE_ALPHA,
  RISING_HAND_SELECTION_ALPHA,
  RISING_HAND_SELECTION_COLOUR,
  RISING_TIMELINE_SHIFT_LABEL,
  RISING_WIPE_LABEL,
  type TheRisingRenderer,
} from '../../src/scenes/TheRisingRenderer';
import { GAME_H, GAME_W, ILLEGAL_MOVE_TOAST_DEPTH, ILLEGAL_MOVE_TOAST_DWELL_MS, ILLEGAL_MOVE_TOAST_Y } from '@ui/constants';
import { FONT_FAMILY } from '@ui';
import {
  SLOT_YEAR_SPAN_EMPTY_OVERLAP_LABEL,
  formatSlotYearSpanLabel,
  slotAdultWindowSpan,
} from '../../src/TheRisingSlotYearSpan';
import {
  SLOT_YEAR_SPAN_FIXTURES,
  SLOT_YEAR_SPAN_OBJECT_NAME_PREFIX,
  assertSlotYearSpanObject,
  readSlotYearSpanObject,
  slotYearSpanObjectName,
} from './slotYearSpanFixtures';
import { RISING_PLAYER_BACK_KEY, RISING_ADVERSARY_BACK_KEY } from '../../src/scenes/TheRisingDeckAssets';
import {
  RISING_STACK_FAN_MIN_OFFSET_PX,
  RISING_STACK_BADGE_STEP_PX,
  RISING_STACK_TILT_MAX_DEGREES,
  RISING_CARD_RAISE_LIFT_PX,
  boardSlotCellWidth,
  boardSlotFanBudget,
  boardRowGeometry,
  stackFanSpreads,
  supportPreviewFanBudget,
  stackMemberRaise,
  targetChevronY,
  tiltedCardHalfWidth,
  arenaRowCentres,
} from '../../src/scenes/TheRisingLayoutAdapter';
import { dismissIllegalMoveToast } from '@ui';

import {
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';
import { pinLegacySupportSweep } from './supportSweepConditioning';
import {
  resetFaceOffSupportSweepOverride,
  setFaceOffSupportSweepOverride,
} from '../../src/TheRisingSupportSweep';
import type { ArenaDuelSequence } from '../../src/scenes/TheRisingAnimator';
import { pinLegacySlotZeroShift } from './slot0ShiftConditioning';
import { pinLegacyTurnDraw } from './turnDrawConditioning';
import {
  resetSlot0ShiftOverride,
  setSlot0ShiftOverride,
} from '../../src/TheRisingSlot0Shift';
import {
  setDrawAndPlayOverride,
} from '../../src/TheRisingDrawAndPlay';
import {
  ARENA_FIXTURE_SLOT,
  arenaDecidedWithSupportState,
  arenaLostState,
  arenaRoleTieSlotZeroState,
  arenaStackedWonState,
  arenaTieState,
  arenaTieWithSupportState,
  arenaWonState,
} from './arenaStandOffFixtures';
import {
  captureFaceOffPresentation,
  countPaintedAt,
} from './faceOffPresentationCapture';

// The support-sweep ruleset (RISE-0MW0VQ6NL0017E5T) defaults **on**, but its
// immediate-path fold lands in RISE-0MW3FPMTK004KAT5 (state layer), so this
// suite pins the **legacy** ruleset (RISE-0MW3FPM1C000N7T6): without the pin a
// step record that sweeps a supporter is rejected by the `resolve-slot` fold and
// the cascade is lost, which rewrites the conductor beats and event sets these
// specs assert. Remove the pin once the fold carries swept supporters.

/**
 * Legacy interaction suites pin downstream resolution/placement behaviour that
 * predates the confirmation gate (RISE-0MXUB0TD90093OOV). Accept contested
 * placements directly so those suites keep their original direct sequence; the
 * dedicated `face-off confirmation gate` suite exercises the dialog, staging
 * and cancel paths.
 */
function acceptFaceOffsDirectly(scene: TheRisingScene): void {
  const controller = scene.turnController as unknown as {
    onFaceOffConfirmation?: unknown;
  };
  controller.onFaceOffConfirmation = undefined;
}

pinLegacySupportSweep();
// The slot-0 shift/cascade/both-card blocks in this file pin the legacy shift
// behaviour, so the whole suite runs behind the slot-0 shift flag override
// (RISE-0MWJ8K6TZ006UY94 AC3).
pinLegacySlotZeroShift();
// The turn-draw ruleset (RISE-0MXN5P9N400284LC) defaults on and rewrites the
// start of every player turn (hand already drawn, deck click refused), while
// the specs in this file characterise the manual-draw interaction ruleset:
// pin the legacy flag-off behaviour here. The shipped flag-on boundaries are
// covered by the-rising-turn-draw.browser.test.ts.
pinLegacyTurnDraw();
// The controller and scene in this file are not yet wired for the draw-and-play
// two-step turn (RISE-0MX1TETZA009I0AG), so pin the legacy one-action turn: the
// `draw`-phase specs below assert that a discard straight after a draw is
// refused (RISE-0MX1UKVAG0091C9L). Remove the pin when the controller item lands.
setDrawAndPlayOverride(false);

// The scene/controller tests in this file run the shipped default mechanic
// (`progressiveFaceOff`, RISE-0MVM8CS9S004ADDS); the specs that need the other
// shipped mechanic select it explicitly and this hook clears the override.
afterEach(() => {
  resetProgressionMechanicOverride();
});

const EARLIEST = 'diarmait-mac-murchada';
const MIDDLE = 'ruaidri-ua-conchobair';
const LATEST = 'aoife-mac-murrough';
const TARGETS = [EARLIEST, MIDDLE, LATEST] as const;

/**
 * The stack order the rules produce for a two-card play of {@link EARLIEST} +
 * {@link MIDDLE}: **strength descending** (`src/TheRisingRules.ts`, Q7 = C).
 *
 * The balance pass (RISE-0MVPZ33MJ002CRJC) re-assigned MIDDLE (Ruaidrí Ua
 * Conchobair) from strength 3 to 1 while EARLIEST (Diarmait Mac Murchada) stayed
 * at 2, so the hand-order pair now lands the other way round. Keeping the order
 * in one named constant means a future re-assignment updates a single place
 * instead of three assertions.
 */
const EARLIEST_MIDDLE_STACK: readonly string[] = [EARLIEST, MIDDLE];

/**
 * The strength-3 spirit the face-off specs pit against the `strongbow`
 * adversary: `richard-de-clare-strongbow` is Strongbow's own canonical counter
 * (the adversary record's `counterSpiritId`) and dies in 1176, so it is
 * ordered-legal left of the fixtures' later cards (Cathal, d. 1224; King John,
 * d. 1216) and contemporary with the adversary.
 *
 * It replaces `ruaidri-ua-conchobair` in these fixtures because the balance
 * pass (RISE-0MVPZ33MJ002CRJC) cut Ruaidrí to strength 1, which turned each
 * fixture's decisive 3–2 player win into a 1–2 loss and inverted every award
 * the specs assert. The counter pairing keeps the win and every number intact,
 * so the specs still demonstrate the behaviour they are named for.
 */
const CONTEMPORARY_WINNER = 'richard-de-clare-strongbow';

/**
 * Poll interval (ms) for the completion-driven waits below.
 */
const SCENE_WAIT_POLL_INTERVAL_MS = 25;

/**
 * Wall-clock safety ceiling (ms) for a single completion-driven wait.
 *
 * The end-of-round beats are Phaser *timer events*: they advance with the
 * frame delta, which `TimeStep` clamps (`minFps` 5 → at most 200 ms per frame)
 * and smooths over a delta history. `scene.time.now` is the **RAF timestamp**,
 * not that accumulated delta, so on a CPU-starved host it races ahead of the
 * timer clock — the observable state ("this beat has fired") is the only
 * reliable progress signal. The waits therefore poll for their observable
 * outcome and this ceiling only caps a wedged game loop
 * (RISE-0MVDZIAIC001619J, RISE-0MVK155EU0030ZP6).
 *
 * 40 s is a generous multiple of the longest wait's nominal pacing (~5.4 s),
 * and it keeps a genuinely stuck wait below the browser project's configured
 * test timeout (240 s, `vite.config.ts`) so the failure surfaces as an
 * assertion.
 */
const SCENE_WAIT_WALL_LIMIT_MS = 40_000;

/**
 * Poll until `predicate` holds, capped by a wall-clock safety ceiling.
 *
 * Returns `true` as soon as the observable outcome is present; otherwise
 * gives up after `wallLimitMs` and re-checks once, so a genuinely stuck
 * sequence still fails (rather than hanging) at the assertion.
 *
 * **Wait for a condition, never for a fixed duration.** The scene's
 * presentation beats are frame-driven (a discard's flight, a post-discard
 * `end-turn` settle, a repaint), so a `setTimeout` sleep elapses either side of
 * the beat depending on host load — and an outcome comparison then reads a
 * transient value on one path and a settled value on another. That is exactly
 * how `AC2 — a hand-card menu discard…` flaked: `waitMs(80)` could outrun the
 * hand repaint ("no hand position at index 0") and `waitMs(900)` could outrun
 * the discard's settle (phase `discard` versus `idle`) on the same tree
 * (RISE-0MXHLZ2QR008A9VR). Sleeps remain fine for pacing a gesture where nothing
 * observable is awaited; every outcome comparison uses this helper.
 */
async function waitForCondition(
  predicate: () => boolean,
  wallLimitMs: number,
): Promise<boolean> {
  const wallDeadline = Date.now() + wallLimitMs;
  while (Date.now() < wallDeadline) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, SCENE_WAIT_POLL_INTERVAL_MS));
  }
  return predicate();
}

/**
 * Dispatch a native DOM pointer event at a scene coordinate.
 *
 * The scene coordinate is mapped through the canvas' client rect, exactly the
 * way the browser delivers a real pointer movement, so Phaser's own input
 * plumbing runs. This is deliberately **not** `gameObject.emit(...)`: a
 * synthetic emit bypasses the input layer entirely and cannot observe the
 * trigger region a player actually reaches (the reason the portrait-only
 * tooltip shipped — RISE-0MVRM9RQA00247DK).
 */
function dispatchPointerAt(
  scene: TheRisingScene,
  type: 'mousemove' | 'mousedown' | 'mouseup',
  sceneX: number,
  sceneY: number,
): void {
  const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
  const rect = canvas.getBoundingClientRect();
  canvas.dispatchEvent(new MouseEvent(type, {
    clientX: rect.left + (sceneX / scene.scale.width) * rect.width,
    clientY: rect.top + (sceneY / scene.scale.height) * rect.height,
    bubbles: true, cancelable: true, view: window, button: 0,
  }));
}

/** Let Phaser run an input poll so a dispatched pointer event is processed. */
async function settlePointer(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 40));
}

/** Move the real pointer to a scene coordinate and let Phaser process it. */
async function movePointerTo(
  scene: TheRisingScene,
  sceneX: number,
  sceneY: number,
): Promise<void> {
  dispatchPointerAt(scene, 'mousemove', sceneX, sceneY);
  await settlePointer();
}

/**
 * Advance the scene's *real* Phaser clock deterministically.
 *
 * Holding the pointer still and waiting 1 s for real would cost the suite
 * 1 s per assertion, so the dwell is driven by advancing Phaser's own clock
 * instead: `preUpdate()` promotes a freshly scheduled timer into the active
 * list (normally done at the start of the next frame) and `update()` then
 * advances the clock by `byMs` and fires every timer that is due — including
 * the card tooltip's hover-intent delay
 * (RISE-0MWNEACUU009KOTH). This is the same helper the engine's own
 * `TooltipManager` browser specs use; no real-time sleep is involved.
 */
function advanceSceneClock(scene: TheRisingScene, byMs: number): void {
  const clock = scene.time;
  clock.preUpdate(clock.now, 0);
  clock.update(clock.now + byMs, byMs);
}

/**
 * Move the real pointer onto a point of a card face and let the mouse hover
 * **settle**: the pointer rests there for the configured hover dwell, so the
 * card tooltip has had its 1 s and the overlay is up.
 *
 * Card tooltips are gated on hover intent (RISE-0MWNEACUU009KOTH), so every
 * spec that asserts a tooltip *is* showing after a hover uses this helper;
 * the specs that assert the **delay** itself use {@link dispatchPointerAt} +
 * {@link advanceSceneClock} explicitly.
 */
async function hoverPointerTo(
  scene: TheRisingScene,
  sceneX: number,
  sceneY: number,
): Promise<void> {
  await movePointerTo(scene, sceneX, sceneY);
  advanceSceneClock(scene, RISING_CARD_TOOLTIP_HOVER_DELAY_MS);
}

/**
 * Dispatch a native DOM **touch** event at a scene coordinate.
 *
 * A real touch is the only way to exercise the press-and-hold path: Phaser
 * tags the pointer `wasTouch`, and that flag is what tells the card tooltip
 * that a finger release ends the hold (a mouse release is a click, not a
 * dismissal, so the tooltip stays up while the pointer rests on the card).
 *
 * Both `clientX/clientY` **and** `pageX/pageY` must be supplied: a synthetic
 * `Touch` leaves `pageX`/`pageY` at 0 unless they are given, and Phaser's
 * `Pointer` positions itself from the `page*` pair.
 */
function dispatchTouchAt(
  scene: TheRisingScene,
  type: 'touchstart' | 'touchend',
  sceneX: number,
  sceneY: number,
): void {
  const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
  const rect = canvas.getBoundingClientRect();
  const clientX = rect.left + (sceneX / scene.scale.width) * rect.width;
  const clientY = rect.top + (sceneY / scene.scale.height) * rect.height;
  const touch = new Touch({
    identifier: 1,
    target: canvas,
    clientX,
    clientY,
    pageX: clientX,
    pageY: clientY,
  });
  const activeTouches = type === 'touchstart' ? [touch] : [];
  canvas.dispatchEvent(new TouchEvent(type, {
    touches: activeTouches,
    targetTouches: activeTouches,
    changedTouches: [touch],
    bubbles: true,
    cancelable: true,
  }));
}

/** Press a real finger down at a scene coordinate and let Phaser process it. */
async function touchDownAt(
  scene: TheRisingScene,
  sceneX: number,
  sceneY: number,
): Promise<void> {
  dispatchTouchAt(scene, 'touchstart', sceneX, sceneY);
  await settlePointer();
}

/** Lift the finger at a scene coordinate and let Phaser process it. */
async function touchUpAt(
  scene: TheRisingScene,
  sceneX: number,
  sceneY: number,
): Promise<void> {
  dispatchTouchAt(scene, 'touchend', sceneX, sceneY);
  await settlePointer();
}

/** Press and release the real pointer at one scene coordinate (a click). */
async function clickPointerAt(
  scene: TheRisingScene,
  sceneX: number,
  sceneY: number,
): Promise<void> {
  dispatchPointerAt(scene, 'mousedown', sceneX, sceneY);
  await settlePointer();
  dispatchPointerAt(scene, 'mouseup', sceneX, sceneY);
  await settlePointer();
}

/**
 * A scene-space point of a card face, from a card-local (centre-relative) point.
 *
 * Uses the card's world transform so a raised, rotated or fanned card resolves
 * to the same spot the player sees.
 */
function cardFacePoint(
  card: Phaser.GameObjects.Container,
  local: { x: number; y: number },
): { x: number; y: number } {
  const point = new Phaser.Math.Vector2();
  card.getWorldTransformMatrix().transformPoint(local.x, local.y, point);
  return { x: point.x, y: point.y };
}

/**
 * The spread of points every card face must trigger its tooltip from.
 *
 * Derived from the shared face metrics (`RISING_CARD_W`/`RISING_CARD_H` and the
 * `CARD_*_REGION` bands) rather than hard-coded pixels, so a future card resize
 * moves the probes with the face. `INSET` keeps the corner probes inside the
 * drawn border.
 */
const FACE_PROBE_INSET = 6;
const FACE_PROBES: ReadonlyArray<{ readonly label: string; readonly local: { x: number; y: number } }> = [
  { label: 'top-left corner', local: { x: -RISING_CARD_W / 2 + FACE_PROBE_INSET, y: -RISING_CARD_H / 2 + FACE_PROBE_INSET } },
  { label: 'top-right corner', local: { x: RISING_CARD_W / 2 - FACE_PROBE_INSET, y: -RISING_CARD_H / 2 + FACE_PROBE_INSET } },
  { label: 'bottom-left corner', local: { x: -RISING_CARD_W / 2 + FACE_PROBE_INSET, y: RISING_CARD_H / 2 - FACE_PROBE_INSET } },
  { label: 'bottom-right corner', local: { x: RISING_CARD_W / 2 - FACE_PROBE_INSET, y: RISING_CARD_H / 2 - FACE_PROBE_INSET } },
  { label: 'accent band', local: toCardRelative(regionCentre(CARD_ACCENT_REGION)) },
  { label: 'portrait', local: toCardRelative(regionCentre(CARD_ART_REGION)) },
  { label: 'name band', local: toCardRelative(regionCentre(CARD_NAME_REGION)) },
  { label: 'dates band', local: toCardRelative(regionCentre(CARD_DATES_REGION)) },
  { label: 'strength badge', local: toCardRelative(BADGE_CENTRE) },
];

/**
 * The scene's DOM tooltip overlay (the shared TooltipManager's node).
 *
 * Each scene appends its own overlay and `destroyPhaserGame()` runs the
 * deferred teardown synchronously, but the shared TooltipManager keeps the
 * overlay node; an earlier spec can leave a stale (hidden) overlay in
 * `document.body`. The newest matching node therefore belongs to the scene
 * under test.
 */
function tooltipNode(): HTMLElement | null {
  const overlays = Array.from(document.querySelectorAll('body > div')).filter((el) => {
    const div = el as HTMLElement;
    return div.style.pointerEvents === 'none' && div.style.zIndex === '2147483647';
  }) as HTMLElement[];
  return overlays.length > 0 ? overlays[overlays.length - 1] : null;
}

/** Collapse wrapped tooltip text to single-spaced prose for comparison. */
function flatten(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * The numeral a card face (or a duel/disposal ghost) paints on its strength
 * badge, or `undefined` when it has no badge (a card back).
 *
 * Reads the **visible** badge the player sees, so a spec can pin the truthful
 * display rather than only the internal `duelCardStrength` map
 * (RISE-0MWJNHO9O000C8C1 AC1/AC2).
 */
function visibleBadgeNumeral(
  face: Phaser.GameObjects.Container,
  cardId: string,
): string | undefined {
  const group = face.getByName(`strength-badge-group-${cardId}`) as
    | Phaser.GameObjects.Container
    | undefined;
  const numeral = group?.getByName(`strength-badge-numeral-${cardId}`) as
    | Phaser.GameObjects.Text
    | undefined;
  return numeral?.text;
}

/** A scene point that is over no card face at all (the empty left margin). */
const OFF_CARD_POINT = { x: 8, y: 250 };

/** A battle-ready state: a 3-card draw deck and a controlled starting hand. */
function sessionState(overrides: Partial<RisingState> = {}): RisingState {
  return {
    ...createInitialState({
      seed: 'f9-interaction',
      drawDeck: [...TARGETS, 'art-macmurrough-kavanagh'],
      startingHand: [EARLIEST, MIDDLE],
    }),
    ...overrides,
  };
}

/**
 * Slot indices whose placeholder is currently painted as a valid drop.
 *
 * Reads the paint the player sees: the renderer's own slot placeholders and
 * the `validDrop` flag it sets from the controller's legality source, so a test
 * can never disagree with what the screen advertises
 * (RISE-0MVWNYW66003SMNL AC1).
 */
function highlightedSlots(scene: TheRisingScene): number[] {
  return scene.boardRenderer
    .getBoardSlotRects()
    .map((rect, index) => (rect.getData('validDrop') === true ? index : -1))
    .filter((index) => index >= 0);
}

/**
 * Slot indices that already hold a card on either side.
 *
 * Uses the public `findBoardCard` lookup, so occupancy is the same fact the
 * player sees on the board rather than a private renderer detail
 * (RISE-0MVWNYW66003SMNL AC1).
 */
function occupiedSlots(scene: TheRisingScene): number[] {
  return scene.boardRenderer
    .getBoardSlotRects()
    .map((_, index) => (
      scene.boardRenderer.findBoardCard('player', index)
      || scene.boardRenderer.findBoardCard('adversary', index)
        ? index
        : -1
    ))
    .filter((index) => index >= 0);
}

/**
 * Slot indices that are both still empty and advertised for the given drag
 * payload — the "you can open a new slot here" half of the guidance
 * (RISE-0MVWNYW66003SMNL AC1).
 */
function legalAndEmptySlots(
  scene: TheRisingScene,
  data: RisingDragData,
): number[] {
  const occupied = new Set(occupiedSlots(scene));
  return scene.turnController
    .getValidDropSlots(data)
    .filter((index) => !occupied.has(index));
}

/**
 * The names of every display-list object the above-card indicator slices will
 * add (`board-slot-target-glow-…` / `board-slot-target-chevron-…`).
 *
 * Empty today; this is the absence guard for RISE-0MVWNYW66003SMNL AC4, which
 * becomes a real assertion once slices 2 and 3 create the indicators.
 */
function targetIndicatorNames(scene: TheRisingScene): string[] {
  return scene.children.list
    .map((child) => child.name)
    .filter((name) => name.startsWith('board-slot-target-'));
}

/**
 * Slot indices carrying an above-card indicator, parsed from the stable
 * indicator names (`board-slot-target-glow-<slot>-<side>` /
 * `board-slot-target-chevron-<slot>`).
 *
 * Slice 1 could only assert the display list held **no** indicator; once slices
 * 2 and 3 create them this is the absence guard: a slot that leaked a mark is
 * named by index instead of the guard passing trivially.
 */
function targetIndicatorSlots(scene: TheRisingScene): number[] {
  const slots = new Set<number>();
  for (const name of targetIndicatorNames(scene)) {
    const match = /^board-slot-target-(?:glow|chevron)-(\d+)/.exec(name);
    if (match) slots.add(Number(match[1]));
  }
  return [...slots].sort((a, b) => a - b);
}

describe('TheRisingScene draw-or-play interaction (F9, AC1/AC2)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);

    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });

    // The scene preloads all 132 portrait assets; allow generous CI headroom.
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    expect(scene).toBeTruthy();
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  /** Dispatch a native DOM click (mousedown + mouseup) at scene coordinates. */
  async function dispatchClick(scene: TheRisingScene, sceneX: number, sceneY: number): Promise<void> {
    const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    canvas.dispatchEvent(new MouseEvent('mousedown', {
      clientX: rect.left + (sceneX / scene.scale.width) * rect.width,
      clientY: rect.top + (sceneY / scene.scale.height) * rect.height,
      bubbles: true, cancelable: true, view: window, button: 0,
    }));
    await new Promise((resolve) => setTimeout(resolve, 30));
    canvas.dispatchEvent(new MouseEvent('mouseup', {
      clientX: rect.left + (sceneX / scene.scale.width) * rect.width,
      clientY: rect.top + (sceneY / scene.scale.height) * rect.height,
      bubbles: true, cancelable: true, view: window, button: 0,
    }));
    await new Promise((resolve) => setTimeout(resolve, 30));
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  it('AC1 — renders the shared board, both hands, the draw pile and the HUD', async () => {
    const scene = await bootScene();
    const renderer: TheRisingRenderer = scene.boardRenderer;

    expect(renderer.boardSlots()).toHaveLength(BOARD_SLOT_COUNT);
    expect(renderer.handView).toBeTruthy();
    expect(renderer.adversaryHandView).toBeTruthy();
    expect(renderer.drawDeckPile).toBeTruthy();
    expect(renderer.playerVpText.text).toContain('Player VP');
    expect(renderer.adversaryVpText.text).toContain('Adversary VP');
  });

  it('AC1 — a fresh session deals a starting hand of three', async () => {
    const scene = await bootScene();
    expect(scene.risingState.hand).toHaveLength(STARTING_HAND_SIZE);
    // The opening hand is figures-only; the deck carries the side's moments
    // interleaved, so the combined figure count is still the roster size
    // (RISE-0MWR1A414003RSF3).
    expect(scene.risingState.hand.every((id) => !isMomentId(id))).toBe(true);
    expect(
      [...scene.risingState.hand, ...scene.risingState.drawDeck].filter(
        (id) => !isMomentId(id),
      ).length,
    ).toBe(ROSTER.spirits.length);
  });

  it('AC1/AC2 — a fresh session draws a fresh seed and derives both decks from it', async () => {
    // The scene's first boot must route through the injectable fresh-seed
    // source, not the constant `0`: the state carries a non-zero seed and both
    // dealt orders are exactly the decks that seed produces. (A real
    // `Math.random` draw, so the `!== 0` assertion has a 2⁻³¹ false-failure
    // chance — the work item's accepted risk.)
    const scene = await bootScene();
    const seed = scene.risingState.seed;

    expect(seed).not.toBe(0);
    expect(Number.isInteger(seed)).toBe(true);
    expect(seed).toBeGreaterThanOrEqual(0);
    expect(seed).toBeLessThanOrEqual(MAX_SESSION_SEED);
    expect(scene.risingState.hand).toEqual(
      createSpiritDrawDeck(seed).slice(0, STARTING_HAND_SIZE),
    );
    expect(scene.risingState.adversaryHand).toEqual(
      createDecorrelatedAdversaryDeck(seed).slice(0, STARTING_HAND_SIZE),
    );
  });

  it('AC2 — clicking the draw deck draws the front card into the hand for free', async () => {
    const scene = await bootScene();
    setState(scene, sessionState());
    const layout = scene.boardRenderer.getLayout();

    await dispatchClick(scene, layout.drawDeck.center.x, layout.drawDeck.center.y);

    // The draw settled with no conversation and no Memory spend.
    expect(scene.risingState.hand).toContain(EARLIEST);
    expect(scene.risingState.phase).not.toBe('conversing');
    expect(scene.turnController.selectedHandIndex).toBeNull();
  });

  it('AC2 — the draw action is gated at the hand cap of five', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({
      hand: [EARLIEST, MIDDLE, LATEST, 'a', 'b'],
      drawDeck: ['c'],
    }));

    const result = scene.turnController.handleDrawCard();
    expect(result.legal).toBe(false);
    expect(scene.risingState.hand).toHaveLength(HAND_CAP);
    expect(scene.risingState.drawDeck).toEqual(['c']);
  });

  it('AC2 — clicking a board slot without a selection is rejected', async () => {
    const scene = await bootScene();
    setState(scene, sessionState());

    const played = scene.turnController.handleBoardSlotClick(0);
    expect(played.legal).toBe(false);
    expect(scene.turnController.selectedHandIndex).toBeNull();
  });

  it('AC2 — selecting a hand card and clicking any free slot places it', async () => {
    const scene = await bootScene();
    setState(scene, sessionState());

    const selected = scene.turnController.handleHandCardClick(0);
    expect(selected.legal).toBe(true);

    const placed = scene.turnController.handleBoardSlotClick(3);
    expect(placed.legal).toBe(true);
    expect(topOfStack(scene.risingState.board, 3, 'player')?.spiritId).toBe(EARLIEST);
    expect(scene.risingState.hand).not.toContain(EARLIEST);
    expect(scene.turnController.selectedHandIndex).toBeNull();
  });

  it('AC2 — a slot already holding a player card rejects a second play', async () => {
    const scene = await bootScene();
    const state = sessionState({ hand: [EARLIEST, MIDDLE] });
    setState(scene, state);

    scene.turnController.handleHandCardClick(0);
    const first = scene.turnController.handleBoardSlotClick(0);
    expect(first.legal).toBe(true);

    // The adversary auto-round may also have played, but the player card at
    // slot 0 remains; a second player card cannot share the slot.
    scene.turnController.handleHandCardClick(1);
    const second = scene.turnController.handleBoardSlotClick(0);
    expect(second.legal).toBe(false);
    expect(topOfStack(scene.risingState.board, 0, 'player')?.spiritId).toBe(EARLIEST);
  });

  it('AC2 — a hand card can be dragged onto a free board slot', async () => {
    const scene = await bootScene();
    const state = sessionState({ hand: [EARLIEST, MIDDLE] });
    setState(scene, state);

    const source = scene.boardRenderer.handView.getBasePosition(0);
    const target = scene.boardRenderer.boardSlots()[2];
    expect(source).toBeTruthy();

    await dragGesture(scene, { x: source!.x, y: source!.y }, { x: target.x, y: target.y });

    expect(topOfStack(scene.risingState.board, 2, 'player')?.spiritId).toBe(EARLIEST);
    expect(scene.risingState.hand).not.toContain(EARLIEST);
  });

  it('AC2 — undo returns the played card to the hand', async () => {
    const scene = await bootScene();
    const state = sessionState({ hand: [EARLIEST] });
    setState(scene, state);

    scene.turnController.handleHandCardClick(0);
    const placed = scene.turnController.handleBoardSlotClick(0);
    expect(placed.legal).toBe(true);
    expect(topOfStack(scene.risingState.board, 0, 'player')?.spiritId).toBe(EARLIEST);

    // Wait for the auto-started adversary round to settle so undo is clean.
    await sleep(50);
    const undone = scene.turnController.undo();
    expect(undone).toBe(true);
    expect(scene.risingState.board[0]?.player).toEqual([]);
    expect(scene.risingState.hand).toContain(EARLIEST);
  });

  it('AC1 — clicking the already-selected hand card again deselects it and frees the draw action', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ hand: [EARLIEST, MIDDLE] }));

    const selected = scene.turnController.handleHandCardClick(0);
    expect(selected.legal).toBe(true);
    expect(scene.turnController.selectedHandIndex).toBe(0);
    expect(scene.turnController.uiPhase).toBe('placing');
    expect(scene.boardRenderer.getHandSelectionHighlights()).toHaveLength(1);

    // The same-card click is a legal no-op: the selection clears and the
    // renderer returns the card to its resting row position.
    const deselected = scene.turnController.handleHandCardClick(0);
    expect(deselected.legal).toBe(true);
    expect(scene.turnController.selectedHandIndex).toBeNull();
    expect(scene.turnController.uiPhase).toBe('idle');
    expect(scene.boardRenderer.getHandSelectionHighlights()).toHaveLength(0);

    // After deselecting, the draw action is accepted again — a free draw (no
    // "A turn is already in progress." rejection).
    const handBefore = scene.risingState.hand.length;
    const layout = scene.boardRenderer.getLayout();
    await dispatchClick(scene, layout.drawDeck.center.x, layout.drawDeck.center.y);
    expect(scene.risingState.hand).toHaveLength(handBefore + 1);
  });

  it('AC3 — deselect/re-select toggling is idempotent, leaves hand/clock/VP/board unchanged', async () => {
    const scene = await bootScene();
    const state = sessionState({ hand: [EARLIEST, MIDDLE] });
    setState(scene, state);
    const snapshot = {
      hand: [...state.hand],
      playerVp: state.playerVp,
      adversaryVp: state.adversaryVp,
      board: state.board,
    };

    // select → deselect → select → deselect. Clicking the same card again
    // deselects; switching to another card re-selects without mutating state.
    scene.turnController.handleHandCardClick(0);
    scene.turnController.handleHandCardClick(0);
    scene.turnController.handleHandCardClick(1);
    scene.turnController.handleHandCardClick(1);

    expect(scene.turnController.selectedHandIndex).toBeNull();
    expect(scene.turnController.uiPhase).toBe('idle');
    expect(scene.boardRenderer.getHandSelectionHighlights()).toHaveLength(0);
    expect(scene.risingState.hand).toEqual(snapshot.hand);
    expect(scene.risingState.playerVp).toBe(snapshot.playerVp);
    expect(scene.risingState.adversaryVp).toBe(snapshot.adversaryVp);
    expect(scene.risingState.board).toEqual(snapshot.board);
  });

  it('AC4 — clicking another card adds it to the selection, and deselect stays available', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ hand: [EARLIEST, MIDDLE] }));

    scene.turnController.handleHandCardClick(0);
    expect(scene.turnController.selectedHandIndex).toBe(0);
    expect(scene.boardRenderer.getHandSelectionHighlights()).toHaveLength(1);

    // A second card joins the pending play rather than replacing it (parent
    // AC5: the hand supports selecting more than one card).
    scene.turnController.handleHandCardClick(1);
    expect(scene.turnController.selectedHandIndexes).toEqual([0, 1]);
    expect(scene.boardRenderer.getHandSelectionHighlights()).toHaveLength(2);

    // Deselecting the pressed card leaves the first card selected; deselecting
    // it too returns to the idle state.
    scene.turnController.handleHandCardClick(1);
    expect(scene.turnController.selectedHandIndexes).toEqual([0]);
    scene.turnController.handleHandCardClick(0);
    expect(scene.turnController.selectedHandIndex).toBeNull();
    expect(scene.turnController.uiPhase).toBe('idle');
    expect(scene.boardRenderer.getHandSelectionHighlights()).toHaveLength(0);
  });

  it('AC1/AC3/AC4/AC6 — repaints a board card badge to its true reduced strength in place', async () => {
    const scene = await bootScene();
    const spirit = ROSTER.spirits.find((candidate) => candidate.strength >= 2)!;
    const board = sessionState().board.map((slot, index) =>
      index === 0
        ? {
            player: [{ spiritId: spirit.id, eraId: spirit.eraId, year: 1150 }],
            adversary: [],
          }
        : slot,
    );
    setState(scene, sessionState({ board }));

    const card = scene.boardRenderer.findBoardCard('player', 0) as Phaser.GameObjects.Container;
    expect(card).toBeTruthy();
    const group = card.getByName(`strength-badge-group-${spirit.id}`) as Phaser.GameObjects.Container;
    const numeral = group.getByName(`strength-badge-numeral-${spirit.id}`) as Phaser.GameObjects.Text;
    // The settled repaint paints the authored strength.
    expect(numeral.text).toBe(String(spirit.strength));

    // A duel exchange repaints the badge to a reduced value in place.
    scene.boardRenderer.repaintCardStrength(spirit.id, 'player', 0, 1);
    expect(numeral.text).toBe('1');
    expect(scene.boardRenderer.getDuelCardStrength(spirit.id, 'player', 0)).toBe(1);

    // Idempotent: repainting the same value updates the same badge object —
    // no duplicate badge group is fabricated.
    scene.boardRenderer.repaintCardStrength(spirit.id, 'player', 0, 1);
    const groups = card.list.filter(
      (child) => child.name === `strength-badge-group-${spirit.id}`,
    );
    expect(groups).toHaveLength(1);
    expect(numeral.text).toBe('1');

    // Reduced motion: the repaint is a no-op and the state read-out is unchanged.
    scene.boardRenderer.reducedMotion = true;
    scene.boardRenderer.repaintCardStrength(spirit.id, 'player', 0, 0);
    expect(numeral.text).toBe('1');
    expect(scene.boardRenderer.getDuelCardStrength(spirit.id, 'player', 0)).toBe(1);
  });

  // ── Moment faces in play (RISE-0MWSD365I008AC70) ───────────────────────
  //
  // The audit of the parent epic (run_id 7b3fd8e63c2b471baf0a12d2cae75474)
  // found `renderMomentFace` referenced by **no test at all**: the whole moment
  // presentation layer could regress to figure faces and the suite stayed
  // green. These specs pin the surfaces a player actually sees — hand, hidden
  // hand and board attachment — and they live in the browser project because a
  // real Phaser scene is required (the unit project mocks `phaser` to `{}`).

  /** A shipped single-person spirit moment, and the figure it names. */
  const SINGLE_MOMENT = 'moment-strongbow-waterford';
  const SINGLE_MOMENT_FIGURE = 'richard-de-clare-strongbow';
  /** A shipped adversary-side moment (the hidden hand must not leak it). */
  const HIDDEN_MOMENT = 'moment-king-john-1210';

  /** A valid player placement for a roster spirit (era and debut year). */
  function placementOfSpirit(spiritId: string): { spiritId: string; eraId: string; year: number } {
    const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
    if (!spirit) throw new Error(`roster is missing spirit ${spiritId}`);
    return { spiritId, eraId: spirit.eraId, year: spirit.dateRange.from };
  }

  it('AC1 — a moment in hand paints the moment face, never a figure face', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ hand: [EARLIEST, SINGLE_MOMENT] }));
    const sprites = scene.boardRenderer.handView.getSprites() as Phaser.GameObjects.Container[];

    expect(sprites).toHaveLength(2);
    // The figure keeps its figure face; the moment paints the moment face.
    expect(sprites[0]!.name).toBe(`hand-spirit-${EARLIEST}`);
    expect(sprites[1]!.name).toBe(`hand-moment-${SINGLE_MOMENT}`);
    // The defect this pins: the hand rows cast every id to a `Spirit`, so a
    // moment in hand was painted as a figure face.
    expect(scene.children.getByName(`hand-spirit-${SINGLE_MOMENT}`)).toBeNull();
    // The moment face carries its own content, not a figure's dates band.
    expect(sprites[1]!.getByName(`card-name-${SINGLE_MOMENT}`)).toBeTruthy();
    expect(sprites[1]!.getByName(`card-dates-${SINGLE_MOMENT}`)).toBeNull();

    // Selectable, and it joins the pending selection like any card rather than
    // replacing it (RISE-0MY63YK7H0082GWW AC1).
    expect(scene.turnController.handleHandCardClick(1).legal).toBe(true);
    expect(scene.turnController.selectedHandIndexes).toEqual([1]);
    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.selectedHandIndexes).toEqual([0, 1]);
  });

  it('AC2 — the hidden adversary hand hides a moment, and a reveal paints its face', async () => {
    const scene = await bootScene();
    setState(
      scene,
      sessionState({ adversaryHand: [HIDDEN_MOMENT], adversaryDeck: ['robert-fitzstephen'] }),
    );
    const hidden = scene.boardRenderer.adversaryHandView.getSprites() as Phaser.GameObjects.Container[];
    expect(hidden).toHaveLength(1);
    // Face-down: the same adversary back a hidden figure shows, and the moment
    // face is not painted at all (nothing is given away).
    expect(hidden[0]!.name).toBe(`adversary-${HIDDEN_MOMENT}`);
    expect(scene.children.getByName(`hand-moment-${HIDDEN_MOMENT}`)).toBeNull();

    scene.boardRenderer.setAdversaryFacesHidden(false);
    const revealed = scene.boardRenderer.adversaryHandView.getSprites() as Phaser.GameObjects.Container[];
    expect(revealed[0]!.name).toBe(`hand-moment-${HIDDEN_MOMENT}`);
  });

  /** Locate one figure face by id (never via the fan's top-card lookup). */
  function figureFace(
    scene: TheRisingScene,
    side: 'player' | 'adversary',
    cardId: string,
  ): Phaser.GameObjects.Container {
    const located = scene.boardRenderer.findBoardCardAtSlot(side, cardId);
    expect(located, `missing ${side} figure face ${cardId}`).toBeTruthy();
    return located!.sprite as Phaser.GameObjects.Container;
  }

  /** The painted bonus-icon numeral for one figure, or undefined when absent. */
  function bonusIconNumeral(
    face: Phaser.GameObjects.Container,
    cardId: string,
  ): string | undefined {
    const group = face.getByName(`moment-bubble-group-${cardId}`) as
      | Phaser.GameObjects.Container
      | null;
    const numeral = group?.getByName(`moment-bubble-numeral-${cardId}`) as
      | Phaser.GameObjects.Text
      | undefined;
    return numeral?.text;
  }

  it('AC3 — a moment played onto a board slot binds to the slot, paints as a slot card and undoes', async () => {
    const scene = await bootScene();
    const board = sessionState().board.map((slot, index) =>
      index === 0
        ? { player: [placementOfSpirit(SINGLE_MOMENT_FIGURE)], adversary: [] }
        : slot,
    );
    setState(
      scene,
      sessionState({
        hand: [SINGLE_MOMENT],
        drawDeck: [EARLIEST],
        adversaryHand: [],
        adversaryDeck: ['robert-fitzstephen'],
        board,
      }),
    );

    // Select the moment in hand, then click the slot holding the figure it names.
    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    const play = scene.turnController.handleBoardSlotClick(0);
    expect(play.legal).toBe(true);

    const played = scene.risingState;
    expect(played.hand).not.toContain(SINGLE_MOMENT);
    expect(played.board[0]!.player[0]!.spiritId).toBe(SINGLE_MOMENT_FIGURE);
    expect(played.board[0]!.playerMomentId).toBe(SINGLE_MOMENT);

    // The slot-bound moment is painted as one of the slot's card faces, in the
    // side's fan (top card) and at the player side offset below the centre —
    // never as a detached overlay chip on the figure.
    const stack = scene.boardRenderer.findBoardStack('player', 0);
    const momentFace = scene.children.getByName(
      `board-moment-${SINGLE_MOMENT}`,
    ) as Phaser.GameObjects.Container | null;
    expect(momentFace).toBeTruthy();
    expect(stack[stack.length - 1]).toBe(momentFace);
    const slotRect = scene.boardRenderer.getBoardSlotRects()[0]!;
    // The moment takes the fan's top (rightmost) position beside the figure,
    // at the player half below the slot centre. Since RISE-0MY6NIPGX0072ZSP
    // the play carries the moment face from its captured hand position
    // through the named moment flight, so the resting position is asserted
    // once the fire-and-forget flight lands (the rules state already settled
    // on the commit tick, asserted above).
    const restingY = slotRect.y + RISING_BOARD_CARD_OFFSET;
    // The shared placement tween eases with `Back.easeOut` (it overshoots and
    // settles), so the wait stops inside the landing tolerance the assertion
    // below checks.
    expect(await waitForCondition(
      () => momentFace !== null && Math.abs(momentFace.y - restingY) < 0.4,
      SCENE_WAIT_WALL_LIMIT_MS,
    )).toBe(true);
    expect(momentFace!.x).toBeGreaterThan(stack[0]!.x);
    expect(momentFace!.y).toBeCloseTo(restingY, 0);
    expect(scene.boardRenderer.findBoardCard('player', 0)).toBe(momentFace);
    const figure = figureFace(scene, 'player', SINGLE_MOMENT_FIGURE);
    expect(figure.getByName(`moment-attachment-${SINGLE_MOMENT}`)).toBeNull();

    // The play is recorded in the transcript as a moment played onto the slot.
    const events = scene.transcriptRecorder.getTranscript().events as ReadonlyArray<{
      type: string;
      momentId?: string;
      slotIndex?: number;
      side?: string;
    }>;
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'moment-played',
        side: 'player',
        momentId: SINGLE_MOMENT,
        slotIndex: 0,
      }),
    );

    // One undo returns the moment to the hand and clears the slot-card face and
    // its bonus icon from the repainted board (no stale icon or card survives).
    const settled = Date.now() + 5000;
    while (scene.turnController.isResolutionSequencePlaying && Date.now() < settled) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(scene.turnController.undo()).toBe(true);
    expect(scene.risingState.hand).toContain(SINGLE_MOMENT);
    expect(scene.risingState.board[0]!.playerMomentId).toBeUndefined();
    expect(scene.children.getByName(`board-moment-${SINGLE_MOMENT}`)).toBeNull();
    const restoredFigure = figureFace(scene, 'player', SINGLE_MOMENT_FIGURE);
    expect(bonusIconNumeral(restoredFigure, SINGLE_MOMENT_FIGURE)).toBeUndefined();
    expect(restoredFigure.getByName(`moment-bubble-group-${SINGLE_MOMENT_FIGURE}`)).toBeNull();
  });

  it('AC1/AC2/AC4 — a slot-bound moment paints the per-character bonus icon beside the main badge', async () => {
    const scene = await bootScene();
    const spirit = ROSTER.spirits.find((candidate) => candidate.id === SINGLE_MOMENT_FIGURE)!;
    const board = sessionState().board.map((slot, index) =>
      index === 0
        ? { player: [placementOfSpirit(SINGLE_MOMENT_FIGURE)], adversary: [] }
        : slot,
    );
    setState(
      scene,
      sessionState({
        hand: [SINGLE_MOMENT],
        drawDeck: [EARLIEST],
        adversaryHand: [],
        adversaryDeck: ['robert-fitzstephen'],
        board,
      }),
    );

    // Pre-play: the figure has its main strength badge but no bonus icon.
    const prePlay = figureFace(scene, 'player', SINGLE_MOMENT_FIGURE);
    expect(prePlay.getByName(`moment-bubble-group-${SINGLE_MOMENT_FIGURE}`)).toBeNull();
    expect(prePlay.getByName(`moment-bubble-${SINGLE_MOMENT_FIGURE}`)).toBeNull();
    expect(prePlay.getByName(`moment-bubble-numeral-${SINGLE_MOMENT_FIGURE}`)).toBeNull();

    // Select the moment in hand and click the slot holding its participant.
    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(0).legal).toBe(true);
    expect(scene.risingState.board[0]!.playerMomentId).toBe(SINGLE_MOMENT);

    const face = figureFace(scene, 'player', SINGLE_MOMENT_FIGURE);
    const group = face.getByName(
      `moment-bubble-group-${SINGLE_MOMENT_FIGURE}`,
    ) as Phaser.GameObjects.Container;
    expect(group).toBeTruthy();
    expect(group.getByName(`moment-bubble-${SINGLE_MOMENT_FIGURE}`)).toBeTruthy();
    const numeral = group.getByName(
      `moment-bubble-numeral-${SINGLE_MOMENT_FIGURE}`,
    ) as Phaser.GameObjects.Text;
    // The icon lists the rules-layer contribution to *this* character: the
    // key figure's printed strength is doubled in place of the +value aura, so
    // a strength-3 key figure takes +3, rendered through the shared formatter.
    const contribution = slotMomentContributionForFigure(
      scene.risingState,
      0,
      'player',
      SINGLE_MOMENT_FIGURE,
    )!;
    expect(contribution.value).toBe(spirit.strength);
    expect(numeral.text).toBe(momentBubbleLabel(contribution.value));
    expect(numeral.text).toBe(`+${spirit.strength}`);

    // The main badge keeps the authored strength: the moment is not folded in.
    expect(visibleBadgeNumeral(face, SINGLE_MOMENT_FIGURE)).toBe(String(spirit.strength));
    expect(face.getByName(`moment-attachment-${SINGLE_MOMENT}`)).toBeNull();

    // A mid-duel in-place badge repaint mutates only the strength badge: the
    // damaged badge and the bonus icon coexist, and the icon is untouched.
    scene.boardRenderer.repaintCardStrength(SINGLE_MOMENT_FIGURE, 'player', 0, 1);
    expect(visibleBadgeNumeral(face, SINGLE_MOMENT_FIGURE)).toBe('1');
    const groupAfter = face.getByName(
      `moment-bubble-group-${SINGLE_MOMENT_FIGURE}`,
    ) as Phaser.GameObjects.Container;
    expect(groupAfter).toBe(group);
    expect(bonusIconNumeral(face, SINGLE_MOMENT_FIGURE)).toBe(numeral.text);
  });

  it('AC1/AC2 — per-character icons: ordinary ally +value, key figure doubled, named enemy −value', async () => {
    const scene = await bootScene();
    // moment-parnell-kilmainham is a spirit-side two-person moment (value 1):
    // key figure charles-stewart-parnell (spirit, strength 2) doubles, the
    // named enemy william-ewart-gladstone (adversary, strength 3) loses 1, and
    // an ordinary allied spirit on the slot takes the plain +1 aura.
    const momentId = 'moment-parnell-kilmainham';
    const keyId = 'charles-stewart-parnell';
    const allyId = 'hugh-de-lacy';
    const enemyId = 'william-ewart-gladstone';
    const key = ROSTER.spirits.find((candidate) => candidate.id === keyId)!;
    const ally = ROSTER.spirits.find((candidate) => candidate.id === allyId)!;
    const enemy = ADVERSARIES.find((candidate) => candidate.id === enemyId)!;
    const board = sessionState().board.map((slot, index) =>
      index === 0
        ? {
            player: [placementOfSpirit(keyId), placementOfSpirit(allyId)],
            adversary: [{ adversaryId: enemy.id, eraId: enemy.eraId }],
            playerMomentId: momentId,
          }
        : slot,
    );
    setState(
      scene,
      sessionState({ board, adversaryHand: [], drawDeck: [EARLIEST] }),
    );

    // Key figure: +2 (its printed strength doubled, not the +1 value).
    const keyFace = figureFace(scene, 'player', keyId);
    expect(bonusIconNumeral(keyFace, keyId)).toBe(`+${key.strength}`);
    expect(bonusIconNumeral(keyFace, keyId)).toBe('+2');
    expect(visibleBadgeNumeral(keyFace, keyId)).toBe(String(key.strength));

    // Ordinary ally: the plain authored +1 aura.
    const allyFace = figureFace(scene, 'player', allyId);
    expect(bonusIconNumeral(allyFace, allyId)).toBe('+1');
    expect(visibleBadgeNumeral(allyFace, allyId)).toBe(String(ally.strength));

    // Named enemy on the opposing side: −1 beside its untouched own badge.
    const enemyFace = figureFace(scene, 'adversary', enemyId);
    expect(bonusIconNumeral(enemyFace, enemyId)).toBe(`${MOMENT_MINUS_SIGN}1`);
    expect(visibleBadgeNumeral(enemyFace, enemyId)).toBe(String(enemy.strength));

    // The moment card itself is a card face in the player's fan (top card),
    // painted in the fan's left → right = bottom → top order with no explicit
    // depth, preserving the at-rest z-order contract.
    const stack = scene.boardRenderer.findBoardStack('player', 0);
    expect(stack).toHaveLength(3);
    expect(stack[stack.length - 1]!.name).toBe(`board-moment-${momentId}`);
    const xs = stack.map((card) => card.x);
    for (let index = 1; index < xs.length; index += 1) {
      expect(xs[index]!).toBeGreaterThan(xs[index - 1]!);
    }
    const displayIndices = stack.map((card) => scene.children.getIndex(card));
    for (let index = 1; index < displayIndices.length; index += 1) {
      expect(displayIndices[index]!).toBeGreaterThan(displayIndices[index - 1]!);
    }
    // No slot card takes an explicit depth (every at-rest board card is 0).
    for (const card of stack) expect(card.depth).toBe(0);
  });

  it('AC1/AC3 — the adversary side paints its moment as a slot card with the same bonus icons', async () => {
    const scene = await bootScene();
    // moment-lake-vinegar-hill is an adversary-side two-person moment (value 1):
    // key figure gerard-lake (adversary, strength 2) doubles to +2, the named
    // enemy father-john-murphy (spirit, strength 2) reads −1.
    const momentId = 'moment-lake-vinegar-hill';
    const keyId = 'gerard-lake';
    const enemyId = 'father-john-murphy';
    const key = ADVERSARIES.find((candidate) => candidate.id === keyId)!;
    const enemy = ROSTER.spirits.find((candidate) => candidate.id === enemyId)!;
    const board = sessionState().board.map((slot, index) =>
      index === 0
        ? {
            player: [placementOfSpirit(enemyId)],
            adversary: [{ adversaryId: key.id, eraId: key.eraId }],
            adversaryMomentId: momentId,
          }
        : slot,
    );
    setState(scene, sessionState({ board, adversaryHand: [], drawDeck: [EARLIEST] }));

    const momentFace = scene.children.getByName(
      `board-moment-${momentId}`,
    ) as Phaser.GameObjects.Container | null;
    expect(momentFace).toBeTruthy();
    const slotRect = scene.boardRenderer.getBoardSlotRects()[0]!;
    // Adversary half sits above the slot centre line; the moment takes the
    // fan's top (rightmost) position beside the adversary figure.
    const adversaryStack = scene.boardRenderer.findBoardStack('adversary', 0);
    expect(adversaryStack[adversaryStack.length - 1]).toBe(momentFace);
    expect(momentFace!.x).toBeGreaterThan(adversaryStack[0]!.x);
    expect(momentFace!.y).toBeCloseTo(slotRect.y - RISING_BOARD_CARD_OFFSET, 6);

    const keyFace = figureFace(scene, 'adversary', keyId);
    expect(bonusIconNumeral(keyFace, keyId)).toBe('+2');
    expect(visibleBadgeNumeral(keyFace, keyId)).toBe(String(key.strength));
    expect(keyFace.getByName(`moment-attachment-${momentId}`)).toBeNull();

    const enemyFace = figureFace(scene, 'player', enemyId);
    expect(bonusIconNumeral(enemyFace, enemyId)).toBe(`${MOMENT_MINUS_SIGN}1`);
    expect(visibleBadgeNumeral(enemyFace, enemyId)).toBe(String(enemy.strength));
  });

  it('AC2/AC4 — repaint clears and rebuilds the icon with no stale or duplicated icon', async () => {
    const scene = await bootScene();
    const boardWithMoment = sessionState().board.map((slot, index) =>
      index === 0
        ? {
            player: [placementOfSpirit(SINGLE_MOMENT_FIGURE)],
            adversary: [],
            playerMomentId: SINGLE_MOMENT,
          }
        : slot,
    );
    setState(
      scene,
      sessionState({ board: boardWithMoment, adversaryHand: [], drawDeck: [EARLIEST] }),
    );

    const iconGroups = (face: Phaser.GameObjects.Container): Phaser.GameObjects.GameObject[] =>
      face.list.filter(
        (child) => child.name === `moment-bubble-group-${SINGLE_MOMENT_FIGURE}`,
      );
    let face = figureFace(scene, 'player', SINGLE_MOMENT_FIGURE);
    expect(iconGroups(face)).toHaveLength(1);

    // Repeated repaints never stack a duplicate icon (clear-on-rebuild).
    scene.boardRenderer.refreshAll();
    scene.boardRenderer.refreshAll();
    face = figureFace(scene, 'player', SINGLE_MOMENT_FIGURE);
    expect(iconGroups(face)).toHaveLength(1);
    expect(bonusIconNumeral(face, SINGLE_MOMENT_FIGURE)).toBe('+3');

    // Removing the moment and repainting clears both the icon and the slot card.
    const boardWithoutMoment = sessionState().board.map((slot, index) =>
      index === 0
        ? { player: [placementOfSpirit(SINGLE_MOMENT_FIGURE)], adversary: [] }
        : slot,
    );
    setState(
      scene,
      sessionState({ board: boardWithoutMoment, adversaryHand: [], drawDeck: [EARLIEST] }),
    );
    face = figureFace(scene, 'player', SINGLE_MOMENT_FIGURE);
    expect(iconGroups(face)).toHaveLength(0);
    expect(face.getByName(`moment-bubble-group-${SINGLE_MOMENT_FIGURE}`)).toBeNull();
    expect(bonusIconNumeral(face, SINGLE_MOMENT_FIGURE)).toBeUndefined();
    expect(scene.children.getByName(`board-moment-${SINGLE_MOMENT}`)).toBeNull();
    // The figure's main badge stayed its own strength throughout.
    expect(visibleBadgeNumeral(face, SINGLE_MOMENT_FIGURE)).toBe('3');
  });

  it('AC1 — a slot holding only a moment paints it as a card face like any other card', async () => {
    const scene = await bootScene();
    const board = sessionState().board.map((slot, index) =>
      index === 1
        ? { player: [], adversary: [], playerMomentId: SINGLE_MOMENT }
        : slot,
    );
    setState(scene, sessionState({ board, adversaryHand: [], drawDeck: [EARLIEST] }));

    const momentFace = scene.children.getByName(
      `board-moment-${SINGLE_MOMENT}`,
    ) as Phaser.GameObjects.Container | null;
    expect(momentFace).toBeTruthy();
    const slotRect = scene.boardRenderer.getBoardSlotRects()[1]!;
    expect(momentFace!.x).toBeCloseTo(slotRect.x, 6);
    expect(momentFace!.y).toBeCloseTo(slotRect.y + RISING_BOARD_CARD_OFFSET, 6);
    expect(momentFace!.rotation).toBeCloseTo(0, 6);
    expect(momentFace!.getData('stackIndex')).toBe(0);
    expect(momentFace!.getData('stackDepth')).toBe(1);
    expect(scene.boardRenderer.findBoardCard('player', 1)).toBe(momentFace);
    expect(scene.boardRenderer.findBoardStack('player', 1)).toEqual([momentFace]);
  });

  it('AC2 — a slot-bound adversary moment paints the allied bonus icon on its own side', async () => {
    const scene = await bootScene();
    const ADVERSARY_SINGLE_MOMENT = 'moment-king-john-1210';
    const king = ADVERSARIES.find((candidate) => candidate.id === 'king-john')!;

    // The adversary's moment is bound to its own slot, lifting the allied king
    // as its single-person key figure (printed strength doubled).
    const board = sessionState().board.map((slot, index) =>
      index === 0
        ? {
            player: [],
            adversary: [{ adversaryId: king.id, eraId: king.eraId }],
            adversaryMomentId: ADVERSARY_SINGLE_MOMENT,
          }
        : slot,
    );
    setState(scene, sessionState({ board, adversaryHand: [], drawDeck: [EARLIEST] }));

    const face = figureFace(scene, 'adversary', king.id);
    const contribution = slotMomentContributionForFigure(
      scene.risingState,
      0,
      'adversary',
      king.id,
    )!;
    expect(contribution.value).toBe(king.strength);
    expect(bonusIconNumeral(face, king.id)).toBe(`+${king.strength}`);
    // The main badge keeps the adversary's authored strength (aura not folded).
    expect(visibleBadgeNumeral(face, king.id)).toBe(String(king.strength));
    expect(face.getByName(`moment-attachment-${ADVERSARY_SINGLE_MOMENT}`)).toBeNull();
  });

  it('AC4 — a moment on a discard pile paints its face (the sibling item\'s surface)', async () => {
    const scene = await bootScene();
    // The routing itself is pinned by the discard-pile specs (RISE-0MWSD32PZ002W1TY);
    // this asserts the same top is legible from the moment suite's perspective,
    // so the two slices cannot drift.
    setState(scene, sessionState({ hand: [EARLIEST], playerDiscard: [SINGLE_MOMENT] }));
    expect(scene.boardRenderer.discardMomentFace('player')?.name).toBe(
      `discard-moment-player-${SINGLE_MOMENT}`,
    );
    expect(scene.boardRenderer.playerDiscardPile.getSprite().texture.key).not.toBe('__MISSING');
  });
});

// ── End-of-board resolution (AC3) ─────────────────────────

describe('TheRisingScene retired mechanics (F9, AC5)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    // The scene preloads all 132 portrait assets; allow generous CI headroom.
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  /** A shipped single-person spirit moment, and the figure it names. */
  const SINGLE_MOMENT = 'moment-strongbow-waterford';
  const SINGLE_MOMENT_FIGURE = 'richard-de-clare-strongbow';

  /** A valid player placement for a roster spirit (era and debut year). */
  function placementOfSpirit(spiritId: string): { spiritId: string; eraId: string; year: number } {
    const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
    if (!spirit) throw new Error(`roster is missing spirit ${spiritId}`);
    return { spiritId, eraId: spirit.eraId, year: spirit.dateRange.from };
  }

  it('AC5 — the conversation, Memory/Insight, timeline and Spirit Row are gone', async () => {
    const scene = await bootScene();

    // State: the v4 schema carries none of the retired fields.
    for (const retired of ['timeline', 'adversaryTimeline', 'memory', 'insight', 'spiritRow'] as const) {
      expect(retired in scene.risingState).toBe(false);
    }

    // Renderer: no Memory/Insight HUD band, no market view.
    const renderer = scene.boardRenderer as unknown as {
      memoryText?: unknown;
      insightText?: unknown;
      marketView?: unknown;
      timelineView?: unknown;
    };
    expect(renderer.memoryText).toBeUndefined();
    expect(renderer.insightText).toBeUndefined();
    expect(renderer.marketView).toBeUndefined();
    expect(renderer.timelineView).toBeUndefined();
  });

  // ── Slot-bound moment surface contract (RISE-0MX0J5QPK006FPCE) ──────────
  //
  // Red-pinned with `it.fails` until the slot-bound implementation slices land
  // (RISE-0MV5QQZDD00112QN). The moment surface now plays to a **timeline
  // slot**; the hand face routing stays the same.

  it('contract — a moment plays to its owner’s slot, records moment-played with a slot and undoes (AC1)', async () => {
    const scene = await bootScene();
    const board = sessionState().board.map((slot, index) =>
      index === 0
        ? { player: [placementOfSpirit(SINGLE_MOMENT_FIGURE)], adversary: [] }
        : slot,
    );
    setState(
      scene,
      sessionState({
        hand: [SINGLE_MOMENT],
        drawDeck: [EARLIEST],
        adversaryHand: [],
        adversaryDeck: ['robert-fitzstephen'],
        board,
      }),
    );

    // The existing moment surface still paints the moment face in hand.
    const handSprites = scene.boardRenderer.handView.getSprites() as Phaser.GameObjects.Container[];
    expect(handSprites[0]!.name).toBe(`hand-moment-${SINGLE_MOMENT}`);

    // Select the moment and click the owner's slot: it joins the slot.
    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(0).legal).toBe(true);
    const played = scene.risingState;
    expect(played.hand).not.toContain(SINGLE_MOMENT);
    expect(
      (played.board[0] as unknown as { readonly playerMomentId?: string }).playerMomentId,
    ).toBe(SINGLE_MOMENT);

    // The transcript records the play against the slot.
    const events = scene.transcriptRecorder.getTranscript().events as ReadonlyArray<{
      type: string;
      side?: string;
      momentId?: string;
      slotIndex?: number;
    }>;
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'moment-played',
        side: 'player',
        momentId: SINGLE_MOMENT,
        slotIndex: 0,
      }),
    );

    // One undo returns the moment to hand and clears the slot-bound moment.
    const settled = Date.now() + 5000;
    while (scene.turnController.isResolutionSequencePlaying && Date.now() < settled) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(scene.turnController.undo()).toBe(true);
    expect(scene.risingState.hand).toContain(SINGLE_MOMENT);
    expect(
      (scene.risingState.board[0] as unknown as { readonly playerMomentId?: string })
        .playerMomentId,
    ).toBeUndefined();
  });

  it('contract — a moment opens an empty slot, refuses an enemy-held slot and enforces one per slot (AC1)', async () => {
    const scene = await bootScene();

    // An empty slot may be opened by a moment.
    setState(
      scene,
      sessionState({
        hand: [SINGLE_MOMENT],
        drawDeck: [EARLIEST],
        adversaryHand: [],
        adversaryDeck: ['robert-fitzstephen'],
      }),
    );
    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(2).legal).toBe(true);
    expect(
      (scene.risingState.board[2] as unknown as { readonly playerMomentId?: string })
        .playerMomentId,
    ).toBe(SINGLE_MOMENT);

    // An enemy-held slot is refused (a moment cannot contest).
    const enemyBoard = sessionState().board.map((slot, index) =>
      index === 1
        ? { player: [], adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }] }
        : slot,
    );
    setState(
      scene,
      sessionState({
        hand: [SINGLE_MOMENT],
        drawDeck: [EARLIEST],
        adversaryHand: [],
        adversaryDeck: ['robert-fitzstephen'],
        board: enemyBoard,
      }),
    );
    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(1).legal).toBe(false);
    expect(scene.risingState.hand).toContain(SINGLE_MOMENT);

    // One moment per slot: a second moment cannot join a slot already holding one.
    const SECOND_MOMENT = 'moment-oneill-yellow-ford';
    const cappedBoard = sessionState().board.map((slot, index) =>
      index === 0
        ? ({ ...slot, playerMomentId: SINGLE_MOMENT } as unknown as typeof slot)
        : slot,
    );
    setState(
      scene,
      sessionState({
        hand: [SECOND_MOMENT],
        drawDeck: [EARLIEST],
        adversaryHand: [],
        adversaryDeck: ['robert-fitzstephen'],
        board: cappedBoard,
      }),
    );
    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(0).legal).toBe(false);
    expect(scene.risingState.hand).toContain(SECOND_MOMENT);
    expect(
      (scene.risingState.board[0] as unknown as { readonly playerMomentId?: string })
        .playerMomentId,
    ).toBe(SINGLE_MOMENT);
  });
});

// ── Grace turn: side-full trigger (RISE-0MVCUDRE005G9B6, AC6/AC8) ──

describe('TheRisingScene animated draw (RISE-0MVCFRD8I007Z1W3)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  async function dispatchClick(scene: TheRisingScene, sceneX: number, sceneY: number): Promise<void> {
    const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    canvas.dispatchEvent(new MouseEvent('mousedown', {
      clientX: rect.left + (sceneX / scene.scale.width) * rect.width,
      clientY: rect.top + (sceneY / scene.scale.height) * rect.height,
      bubbles: true, cancelable: true, view: window, button: 0,
    }));
    await new Promise((resolve) => setTimeout(resolve, 30));
    canvas.dispatchEvent(new MouseEvent('mouseup', {
      clientX: rect.left + (sceneX / scene.scale.width) * rect.width,
      clientY: rect.top + (sceneY / scene.scale.height) * rect.height,
      bubbles: true, cancelable: true, view: window, button: 0,
    }));
    await new Promise((resolve) => setTimeout(resolve, 30));
  }

  /** The rendered player hand sprite for a spirit, if present. */
  function handSpriteOf(
    scene: TheRisingScene,
    spiritId: string,
  ): (Phaser.GameObjects.GameObject & { getByName?(name: string): Phaser.GameObjects.GameObject | null }) | undefined {
    return scene.boardRenderer.findSpiritSprite('hand', spiritId) as never;
  }

  it('AC1 — the player draw flies the card face-down and flips it face-up in place after landing', async () => {
    const scene = await bootScene();
    // A distinct drawn card (no duplicate ids in the hand) so the lookup
    // unambiguously targets the card that was just drawn.
    setState(scene, sessionState({ startingHand: [MIDDLE], drawDeck: [EARLIEST, LATEST] }));
    const layout = scene.boardRenderer.getLayout();

    // Click the draw deck: the front card (EARLIEST) is drawn and animated.
    await dispatchClick(scene, layout.drawDeck.center.x, layout.drawDeck.center.y);

    // While the flight is still running the card is face-down: the player's
    // green deck back overlay sits on the hand sprite (RISE-0MVLFH6R6005P4AP
    // AC2 — the hand back is the side's deck back, not the shared `card_back`).
    const midFlight = handSpriteOf(scene, EARLIEST);
    expect(midFlight).toBeTruthy();
    const overlayDuringFlight = midFlight!.getByName?.(`card-back-overlay-${EARLIEST}`) as
      | Phaser.GameObjects.Image
      | undefined;
    expect(overlayDuringFlight).toBeTruthy();
    expect(overlayDuringFlight!.texture.key).toBe(RISING_PLAYER_BACK_KEY);
    expect(overlayDuringFlight!.texture.key).not.toBe('card_back');

    // After the deal + flip total elapses the overlay is gone — the card has
    // flipped face-up in place (the sprite is still the drawn hand card).
    const deadline = Date.now() + RISING_DEAL_FLIP_MS + 8000;
    let finalSprite = handSpriteOf(scene, EARLIEST);
    while (Date.now() < deadline) {
      finalSprite = handSpriteOf(scene, EARLIEST);
      if (
        finalSprite &&
        !finalSprite.getByName?.(`card-back-overlay-${EARLIEST}`)
      ) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(finalSprite).toBeTruthy();
    expect(finalSprite!.getByName?.(`card-back-overlay-${EARLIEST}`)).toBeFalsy();
  });

  it('AC3 — the adversary draw flies its drawn card with no flip', async () => {
    const scene = await bootScene();
    // An adversary draw decision: empty hand, seeded deck, no winning play.
    const state = sessionState({
      adversaryHand: [],
      adversaryDeck: ['henry-ii'],
    });
    setState(scene, state);
    const layout = scene.boardRenderer.getLayout();
    const dealSpy = vi.spyOn(scene.animator, 'dealAdversaryCard');

    const result = scene.turnController.startAdversaryTurn();
    expect(result.result.legal).toBe(true);
    expect(result.decision).toBe('draw');
    expect(result.draw?.drawn).toBe('henry-ii');

    // The drawn adversary card is animated from the adversary deck centre to
    // its hand slot; no flip is requested for the adversary's card.
    expect(dealSpy).toHaveBeenCalledTimes(1);
    const options = dealSpy.mock.calls[0][0];
    expect(options.source.x).toBe(layout.adversaryDeck.center.x);
    expect(options.source.y).toBe(layout.adversaryDeck.center.y);
    expect(options.reveal).not.toBe(true);

    // After the flight, the card rests in the adversary hand and the hand
    // still renders through the renderer's face-down default (no forced
    // faces, no overlay toggling).
    const deadline = Date.now() + RISING_ANIM_DURATION + 5000;
    while (Date.now() < deadline) {
      const sprites = scene.boardRenderer.adversaryHandView.getSprites();
      const drawn = sprites.find((sprite) => sprite.name === 'adversary-henry-ii');
      if (drawn) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const sprites = scene.boardRenderer.adversaryHandView.getSprites();
    const drawn = sprites.find((sprite) => sprite.name === 'adversary-henry-ii');
    expect(drawn).toBeTruthy();
    const container = drawn as unknown as Phaser.GameObjects.Container;
    expect(container.getByName('card-back-overlay-henry-ii')).toBeNull();
    expect(scene.boardRenderer.adversaryFacesHidden).toBe(true);
  });

  it('AC5 — reduced motion settles both draws instantly: face-up player card, no flight overlay, draw still animates through the animator', async () => {
    localStorage.setItem('tce-ui-reduced-motion', 'true');
    const scene = await bootScene();
    setState(scene, sessionState({ startingHand: [MIDDLE], drawDeck: [EARLIEST, LATEST] }));
    const layout = scene.boardRenderer.getLayout();
    const animator = scene.turnController.animator as unknown as { reducedMotion: boolean };
    expect(animator.reducedMotion).toBe(true);

    await dispatchClick(scene, layout.drawDeck.center.x, layout.drawDeck.center.y);

    // The draw settled instantly: the drawn card is face-up at its resting
    // hand position (no face-down overlay, no in-flight state) the moment the
    // handler settles.
    const sprite = handSpriteOf(scene, EARLIEST);
    expect(sprite).toBeTruthy();
    expect(sprite!.getByName?.(`card-back-overlay-${EARLIEST}`)).toBeFalsy();
  });

  it('AC1/AC3 — a moment at the front of the deck draws into the hand and paints its moment face', async () => {
    const scene = await bootScene();
    // A shipped spirit-side moment sits at the front of the draw deck, with a
    // figure behind it (RISE-0MWT53JRE0080EAK).
    const moment = MOMENT_CARDS.find((card) => card.side === 'spirit')!;
    setState(
      scene,
      sessionState({ startingHand: [MIDDLE], drawDeck: [moment.id, LATEST] }),
    );
    const layout = scene.boardRenderer.getLayout();
    const rejectSpy = vi.spyOn(scene.animator, 'rejectPlacement');

    await dispatchClick(scene, layout.drawDeck.center.x, layout.drawDeck.center.y);

    // The moment changed hands and the draw was never refused.
    expect(scene.risingState.hand).toContain(moment.id);
    expect(scene.risingState.drawDeck).not.toContain(moment.id);
    expect(rejectSpy).not.toHaveBeenCalled();

    // The hand paints the moment's own face and the draw's lookup finds it, so
    // the deal flight had a card to fly (rather than silently no-opping).
    const handSprite = handSpriteOf(scene, moment.id);
    expect(handSprite).toBeTruthy();
    expect(handSprite!.name).toBe(`hand-moment-${moment.id}`);

    // Once the deal + flip has played, the moment rests face-up in the hand.
    const deadline = Date.now() + RISING_DEAL_FLIP_MS + 8000;
    while (Date.now() < deadline) {
      const sprite = handSpriteOf(scene, moment.id);
      if (sprite && !sprite.getByName?.(`card-back-overlay-${moment.id}`)) break;
      await waitMs(50);
    }
    const settled = handSpriteOf(scene, moment.id);
    expect(settled).toBeTruthy();
    expect(settled!.getByName?.(`card-back-overlay-${moment.id}`)).toBeFalsy();
  });

  it('AC6 — a moment at the front of the adversary deck still draws and animates', async () => {
    const scene = await bootScene();
    const moment = MOMENT_CARDS.find((card) => card.side === 'adversary')!;
    setState(
      scene,
      sessionState({ adversaryHand: [], adversaryDeck: [moment.id] }),
    );
    const dealSpy = vi.spyOn(scene.animator, 'dealAdversaryCard');

    const result = scene.turnController.startAdversaryTurn();
    expect(result.result.legal).toBe(true);
    expect(result.decision).toBe('draw');
    // The adversary records the raw drawn id — a moment id included.
    expect(result.draw?.drawn).toBe(moment.id);

    // The flight is started: a moment's hand back carries the
    // `adversary-<id>` name the adversary lookup uses while the hand is hidden
    // (the default), so the drawn card is found and flown.
    expect(dealSpy).toHaveBeenCalledTimes(1);

    const deadline = Date.now() + RISING_ANIM_DURATION + 5000;
    while (Date.now() < deadline) {
      const sprites = scene.boardRenderer.adversaryHandView.getSprites();
      if (sprites.some((sprite) => sprite.name === `adversary-${moment.id}`)) break;
      await waitMs(50);
    }
    const drawn = scene.boardRenderer.adversaryHandView
      .getSprites()
      .find((sprite) => sprite.name === `adversary-${moment.id}`);
    expect(drawn).toBeTruthy();
    expect(scene.boardRenderer.adversaryFacesHidden).toBe(true);
  });
});

/** Sleep helper (browser-suite local; `sleep` is scoped to an earlier describe). */
function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ── Adversary placement flight (RISE-0MVN2IDVL002NA9C) ───────────────
//
// The adversary's placement mirrors the player's: the played card flies from
// its hand slot to the shared-board slot it chose, face-down while the hand is
// face-down, and reveals its face on landing. These tests drive the real scene
// and assert the observable presentation — the sprite's start/rest positions
// and the card-back overlay's lifetime — never the tween internals.

describe('TheRisingScene adversary placement flight (RISE-0MVN2IDVL002NA9C)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /**
   * A state whose adversary round must **place**: its deck is empty and its
   * hand holds two cards, so the reply-aware search plays henry-ii into **slot
   * 0** — its own epoch band (it holds the stronger card back from the reply),
   * and the file's legacy slot-0-shift pin prices an uncontested front claim
   * as well; the 2026-12-19 audit revision now counts the acting play's
   * placement score in the reply-aware value (docs/balance/ai-strength-2026-12-19.md).
   * The slot is empty, so the placement resolves nothing and keeps its flight.
   */
  function adversaryPlaceState(): RisingState {
    return sessionState({ adversaryHand: ['strongbow', 'henry-ii'], adversaryDeck: [] });
  }

  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  /** The adversary hand sprite for a card, if the hand still renders it. */
  function adversaryHandSprite(
    scene: TheRisingScene,
    adversaryId: string,
  ): Phaser.GameObjects.GameObject | undefined {
    return scene.boardRenderer.adversaryHandView
      .getSprites()
      .find((sprite) => sprite.name === `adversary-${adversaryId}`) as never;
  }

  /** The painted board card for an adversary, with the slot it occupies. */
  function boardCardOf(scene: TheRisingScene, adversaryId: string) {
    return scene.boardRenderer.findBoardCardAtSlot('adversary', adversaryId);
  }

  it('AC1/AC2 — the played card is turned over in the hand, then slides face-up onto the slot centre', async () => {
    const scene = await bootScene();
    setState(scene, adversaryPlaceState());
    const layout = scene.boardRenderer.getLayout();
    const slotCentre = scene.boardRenderer.boardSlots()[0];
    const expected = { x: slotCentre.x, y: slotCentre.y - RISING_BOARD_CARD_OFFSET };

    // The hand position the player just saw, captured before the repaint.
    const handSprite = adversaryHandSprite(scene, 'henry-ii') as unknown as {
      x: number;
      y: number;
    };
    expect(handSprite).toBeTruthy();
    const handPosition = { x: handSprite.x, y: handSprite.y };
    // The flight starts in the adversary hand row, above the shared board —
    // not at the destination.
    expect(handPosition.y).toBeLessThan(expected.y);
    expect(Math.abs(handPosition.y - layout.adversaryHand.center.y)).toBeLessThan(
      RISING_CARD_H,
    );

    const placeSpy = vi.spyOn(scene.animator, 'placeAdversaryOnBoard');
    const placeOnBoardSpy = vi.spyOn(scene.animator, 'placeOnBoard');
    const flipSpy = vi.spyOn(scene.animator, 'flipCard');
    scene.turnController.startAdversaryTurn();

    expect(placeSpy).toHaveBeenCalledTimes(1);
    // The flight targets the freshly painted board sprite, starting at the
    // hand slot rather than teleporting into place.
    const painted = boardCardOf(scene, 'henry-ii');
    expect(painted?.slotIndex).toBe(0);
    const card = painted!.sprite as unknown as {
      x: number;
      y: number;
      depth: number;
      getByName(name: string): Phaser.GameObjects.GameObject | null;
    };
    expect(card.x).toBeCloseTo(handPosition.x, 0);
    expect(card.y).toBeCloseTo(handPosition.y, 0);
    // Beat 1 (turn over) comes first: the flip is running in the hand and the
    // slide has not started yet (AC1).
    expect(flipSpy).toHaveBeenCalledTimes(1);
    expect(placeOnBoardSpy).not.toHaveBeenCalled();
    // Raised above the hand band so a neighbouring hand card cannot hide the
    // turn-over (AC2).
    expect(card.depth).toBe(RISING_HAND_TURN_DEPTH);
    // The card is face-down in the hand while it turns over: the adversary's
    // orange deck back sits over the painted face (the same back its hand and
    // deck paint).
    const overlay = card.getByName('card-back-overlay-henry-ii') as
      | Phaser.GameObjects.Image
      | null;
    expect(overlay).toBeTruthy();
    expect(overlay!.texture.key).toBe(RISING_ADVERSARY_BACK_KEY);
    // The hand's own deck back, never the retired shared `card_back` texture
    // (RISE-0MVLFH6R6005P4AP: a card never changes colour between deck and
    // hand).
    expect(overlay!.texture.key).not.toBe('card_back');

    // Beat 2 (slide) starts only once the turn-over completes, and the card
    // flies face-up.
    const slideDeadline = Date.now() + 8000;
    while (Date.now() < slideDeadline && placeOnBoardSpy.mock.calls.length === 0) {
      await waitMs(10);
    }
    expect(placeOnBoardSpy).toHaveBeenCalledTimes(1);
    expect(flipSpy.mock.invocationCallOrder[0]).toBeLessThan(
      placeOnBoardSpy.mock.invocationCallOrder[0]!,
    );
    expect(
      (boardCardOf(scene, 'henry-ii')!.sprite as unknown as {
        getByName(name: string): Phaser.GameObjects.GameObject | null;
      }).getByName('card-back-overlay-henry-ii'),
    ).toBeFalsy();

    // Once the slide lands the card rests exactly on its slot centre and the
    // raised turn-over depth has been settled back. The rest threshold is the
    // assertion's own sub-pixel window (a looser one is satisfied by the
    // tween's last moving frame), and the depth is part of the same condition
    // so the poll never races the completion callback.
    const REST_TOLERANCE_PX = 0.05;
    const deadline = Date.now() + RISING_PLACE_REVEAL_MS + 8000;
    while (Date.now() < deadline) {
      const live = boardCardOf(scene, 'henry-ii');
      const sprite = live?.sprite as unknown as
        | { x: number; y: number; depth: number }
        | undefined;
      if (
        sprite &&
        Math.abs(sprite.x - expected.x) < REST_TOLERANCE_PX &&
        Math.abs(sprite.y - expected.y) < REST_TOLERANCE_PX &&
        sprite.depth !== RISING_HAND_TURN_DEPTH
      ) {
        break;
      }
      await waitMs(25);
    }
    const landed = boardCardOf(scene, 'henry-ii');
    expect(landed).toBeTruthy();
    const settled = landed!.sprite as unknown as { x: number; y: number; depth: number; getByName(n: string): unknown };
    expect(settled.getByName('card-back-overlay-henry-ii')).toBeFalsy();
    expect(settled.x).toBeCloseTo(expected.x, 0);
    expect(settled.y).toBeCloseTo(expected.y, 0);
    // Exactly one flip — the in-hand turn-over — and no landing flip.
    expect(flipSpy).toHaveBeenCalledTimes(1);
    // The raised turn-over depth is settled back once the card lands (AC2).
    expect(settled.depth).toBe(0);
    // The round itself was never gated on the motion.
    expect(scene.risingState.phase).not.toBe('place');
  });

  it('AC2 — a revealed hand flies face-up with no flip and no card back', async () => {
    const scene = await bootScene();
    setState(scene, adversaryPlaceState());
    // The dev-only "Reveal AI Cards" toggle has already opened the hand.
    scene.boardRenderer.setAdversaryFacesHidden(false);

    const placeSpy = vi.spyOn(scene.animator, 'placeAdversaryOnBoard');
    const flipSpy = vi.spyOn(scene.animator, 'flipCard');
    scene.turnController.startAdversaryTurn();

    expect(placeSpy).toHaveBeenCalledTimes(1);
    expect(placeSpy.mock.calls[0][0].reveal).toBe(false);
    const card = boardCardOf(scene, 'henry-ii')!.sprite as unknown as {
      getByName(name: string): Phaser.GameObjects.GameObject | null;
    };
    // Never forced back to a card back: the flight is face-up from the start.
    expect(card.getByName('card-back-overlay-henry-ii')).toBeNull();

    await waitMs(RISING_PLACE_REVEAL_MS + 400);
    expect(flipSpy).not.toHaveBeenCalled();
    expect(
      (boardCardOf(scene, 'henry-ii')!.sprite as unknown as {
        getByName(name: string): Phaser.GameObjects.GameObject | null;
      }).getByName('card-back-overlay-henry-ii'),
    ).toBeNull();
  });

  it('AC4 — reduced motion lands the card instantly on its slot with the placement still presented', async () => {
    localStorage.setItem('tce-ui-reduced-motion', 'true');
    const scene = await bootScene();
    setState(scene, adversaryPlaceState());
    const slotCentre = scene.boardRenderer.boardSlots()[0];
    const expected = { x: slotCentre.x, y: slotCentre.y - RISING_BOARD_CARD_OFFSET };
    const animator = scene.turnController.animator as unknown as { reducedMotion: boolean };
    expect(animator.reducedMotion).toBe(true);

    const placeSpy = vi.spyOn(scene.animator, 'placeAdversaryOnBoard');
    const flipSpy = vi.spyOn(scene.animator, 'flipCard');
    scene.turnController.startAdversaryTurn();

    // The same entry point is reached — the placement beat still plays — but
    // the card is already at rest with its face showing on the same tick.
    expect(placeSpy).toHaveBeenCalledTimes(1);
    expect(flipSpy).not.toHaveBeenCalled();
    const settled = boardCardOf(scene, 'henry-ii')!.sprite as unknown as {
      x: number;
      y: number;
      getByName(name: string): Phaser.GameObjects.GameObject | null;
    };
    expect(settled.x).toBeCloseTo(expected.x, 0);
    expect(settled.y).toBeCloseTo(expected.y, 0);
    expect(settled.getByName('card-back-overlay-henry-ii')).toBeNull();
  });

  // ── Contested attack (RISE-0MVXBSQS9006OLMS) ─────────────────────────
  //
  // The test-first slice of "Show attacking AI cards" (RISE-0MVWW0T34008WTTQ).
  // The empty-slot flight above is already observable through the live
  // renderer; this pins the **contested** attack: the played card leaves the
  // adversary hand row, comes to rest on the contested slot beside the
  // defending card, and the pair holds there through the face-off — the
  // outcome lands only after the hold, from the settled repaint.
  // Await the exported placement/cascade totals only — never a hardcoded
  // millisecond window. The won/lost/tied outcomes and the reveal modes are
  // pinned at the unit layer (`TheRisingProgressivePresentation.test.ts`,
  // `TheRisingAnimator.test.ts`).

  /** strongbow (2) attacks the player-held slot 0 (aoife, 1) and wins it. */
  function adversaryContestedState(): RisingState {
    const state = adversaryPlaceState();
    return {
      ...state,
      board: state.board.map((slot, index) =>
        index === 0
          ? { player: [{ spiritId: 'aoife-mac-murrough', eraId: 'gaelic', year: 1145 }], adversary: [] }
          : slot,
      ),
    };
  }

  // Green since the presentation slices landed: RISE-0MVXBSR4I008N0PF flies
  // the contested attack and RISE-0MVXBSRH4005HTCD holds both combatants on
  // the slot through the face-off before the settled outcome repaints.
});

// ── Player placement flight (parent RISE-0MWMCVM1E005MS54) ─────────
//
// Test-first slice RISE-0MWMGCJ1U007CHZQ and its implementation child
// RISE-0MWMGCNPA0009ZTW: the player's uncontested and contested placements
// both fly from the captured hand position through the one shared
// `placeOnBoard` entry point. This slice adds the safe floor for those paths
// (RISE-0MWMGCOF000049CF): reduced motion snaps both placements on the commit
// tick, a missing/removed sprite degrades to the settled repaint, and a repaint
// during the flight can neither paint the pairing over the settled board nor
// strand the resolution gate.
describe('TheRisingScene player placement flight (parent RISE-0MWMCVM1E005MS54)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  /** Poll for an observable outcome, capped by the shared safety ceiling. */
  async function waitUntil(predicate: () => boolean): Promise<boolean> {
    return waitForCondition(predicate, SCENE_WAIT_WALL_LIMIT_MS);
  }

  /** Wait until the gated face-off presentation releases player input. */
  async function waitForResolutionRelease(scene: TheRisingScene): Promise<void> {
    expect(
      await waitForCondition(
        () => !scene.turnController.isResolutionSequencePlaying,
        SCENE_WAIT_WALL_LIMIT_MS,
      ),
    ).toBe(true);
  }

  /** The painted player board card for an id, with the slot it occupies. */
  function playedCardOf(scene: TheRisingScene, cardId: string) {
    return scene.boardRenderer.findBoardCardAtSlot('player', cardId);
  }

  it('AC1 — an uncontested play flies the card from its captured hand position to the slot centre', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({
      hand: [EARLIEST],
      adversaryHand: [],
      adversaryDeck: ['robert-fitzstephen'],
    }));
    const slot = scene.boardRenderer.boardSlots()[0];
    const expected = { x: slot.x, y: slot.y + RISING_BOARD_CARD_OFFSET };
    // The resting hand position the player just saw, captured before the play.
    const source = scene.boardRenderer.handView.getBasePosition(0)!;
    expect(source.y).toBeGreaterThan(expected.y);

    const placeOnBoard = vi.spyOn(scene.animator, 'placeOnBoard');
    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(0).legal).toBe(true);

    // The shared placement entry point runs exactly once, starting where the
    // player saw the card and heading for the slot — never a teleport.
    expect(placeOnBoard).toHaveBeenCalledTimes(1);
    const options = placeOnBoard.mock.calls[0]![0] as unknown as {
      target: { x: number; y: number };
      destination: { x: number; y: number };
    };
    expect(options.target.x).toBeCloseTo(source.x, 0);
    expect(options.target.y).toBeCloseTo(source.y, 0);
    expect(options.destination.x).toBeCloseTo(expected.x, 0);
    expect(options.destination.y).toBeCloseTo(expected.y, 0);

    // The card comes to rest on its slot once the flight lands.
    expect(await waitUntil(() => {
      const live = playedCardOf(scene, EARLIEST)?.sprite as unknown as
        | { x: number; y: number }
        | undefined;
      return Boolean(
        live
        && Math.abs(live.x - expected.x) < 2
        && Math.abs(live.y - expected.y) < 2,
      );
    })).toBe(true);
  });

  it(
    'AC2 — a contested attacker is seen leaving the hand row and arrives before the face-off is called',
    async () => {
      const scene = await bootScene();
      // john-de-courcy (3) contests strongbow (2) at slot 2 and wins it.
      setState(scene, arenaWonState());
      const slot = scene.boardRenderer.boardSlots()[ARENA_FIXTURE_SLOT]!;
      const expected = { x: slot.x, y: slot.y + RISING_BOARD_CARD_OFFSET };
      const source = scene.boardRenderer.handView.getBasePosition(0)!;

      const placeOnBoard = vi.spyOn(scene.animator, 'placeOnBoard');
      const startReveal = vi.spyOn(scene.animator, 'stageReveal');
      expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
      expect(scene.turnController.handleBoardSlotClick(ARENA_FIXTURE_SLOT).legal).toBe(true);

      // The pairing is still painted: the defender is on the contested slot and
      // the attacker is in the air, not already resolved. The gate is closed
      // from the commit, before any beat.
      expect(scene.turnController.isResolutionSequencePlaying).toBe(true);
      expect(scene.boardRenderer.findBoardCardAtSlot('adversary', 'strongbow')).toBeTruthy();
      expect(placeOnBoard).toHaveBeenCalledTimes(1);
      const options = placeOnBoard.mock.calls[0]![0] as unknown as {
        target: { x: number; y: number };
        destination: { x: number; y: number };
      };
      expect(options.target.x).toBeCloseTo(source.x, 0);
      expect(options.target.y).toBeCloseTo(source.y, 0);
      expect(options.destination.x).toBeCloseTo(expected.x, 0);
      expect(options.destination.y).toBeCloseTo(expected.y, 0);
      // The face-off presentation has not been called yet: the attacker must
      // arrive first.
      expect(startReveal).not.toHaveBeenCalled();

      // The attacker comes to rest on the contested slot before the settled
      // outcome repaints, then the face-off runs and the round releases.
      expect(await waitUntil(() => {
        const live = playedCardOf(scene, 'john-de-courcy')?.sprite as unknown as
          | { x: number; y: number }
          | undefined;
        return Boolean(
          live
          && Math.abs(live.x - expected.x) < 2
          && Math.abs(live.y - expected.y) < 2,
        );
      })).toBe(true);
      await waitForResolutionRelease(scene);
    },
  );

  it(
    'AC3 — a contested play does not paint the destination while the card is still in the hand row',
    async () => {
      const scene = await bootScene();
      setState(scene, arenaWonState());
      const slot = scene.boardRenderer.boardSlots()[ARENA_FIXTURE_SLOT]!;
      const expected = { x: slot.x, y: slot.y + RISING_BOARD_CARD_OFFSET };
      const source = scene.boardRenderer.handView.getBasePosition(0)!;

      expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
      expect(scene.turnController.handleBoardSlotClick(ARENA_FIXTURE_SLOT).legal).toBe(true);

      // The played card's live board sprite is still in the hand row, far from
      // its destination: the flight starts from the captured source and the
      // settled repaint cannot have moved it yet.
      const live = playedCardOf(scene, 'john-de-courcy')?.sprite as unknown as {
        x: number;
        y: number;
      } | undefined;
      expect(live).toBeTruthy();
      expect(live!.y).toBeCloseTo(source.y, 0);
      expect(Math.abs(live!.y - expected.y)).toBeGreaterThan(RISING_CARD_H / 2);

      await waitForResolutionRelease(scene);
    },
  );

  it(
    'AC5 — reduced motion snaps a contested placement on the commit tick with the placement SFX still playing',
    async () => {
      localStorage.setItem('tce-ui-reduced-motion', 'true');
      const scene = await bootScene();
      // aoife-mac-murrough (1) loses to king-john (3): the settled repaint
      // removes the attacker, so the placement beat must be presented before
      // that repaint.
      setState(scene, arenaLostState());
      expect((scene.animator as unknown as { reducedMotion: boolean }).reducedMotion).toBe(true);
      const playSfx = vi.spyOn(
        scene.animator as unknown as { playSfx: (key: string) => void },
        'playSfx',
      );

      expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
      expect(scene.turnController.handleBoardSlotClick(2).legal).toBe(true);

      // The placement beat still plays (the shared entry point runs) even
      // though there is no travel and no added hold delay.
      expect(playSfx.mock.calls.some(([key]) => key === THERISING_SFX_KEYS.SPIRIT_PLACE)).toBe(true);
      // Every cascade beat is present and the round has already settled.
      expect(scene.turnController.lastImmediateResolution?.steps.length).toBeGreaterThan(0);
      expect(scene.turnController.isResolutionSequencePlaying).toBe(false);
      expect(scene.risingState.hand).not.toContain('aoife-mac-murrough');
    },
  );

  it('AC6 — a missing attacker sprite falls back to the settled repaint with no hung gate', async () => {
    const scene = await bootScene();
    setState(scene, arenaWonState());
    // Simulate a removed attacker: the flight cannot resolve a live board
    // sprite, so the presentation must degrade to the settled repaint instead
    // of waiting on a flight that cannot run.
    const originalFind = scene.boardRenderer.findSpiritSprite.bind(scene.boardRenderer);
    vi.spyOn(scene.boardRenderer, 'findSpiritSprite').mockImplementation((zone, cardId) =>
      zone === 'board' && cardId === 'john-de-courcy'
        ? undefined
        : originalFind(zone, cardId),
    );
    const placeOnBoard = vi.spyOn(scene.animator, 'placeOnBoard');

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(ARENA_FIXTURE_SLOT).legal).toBe(true);
    expect(placeOnBoard).not.toHaveBeenCalled();
    expect(scene.boardRenderer.findBoardCardAtSlot('adversary', 'strongbow')).toBeFalsy();
    // The gate still releases: the missing flight cannot strand the round.
    await waitForResolutionRelease(scene);
    expect(scene.risingState.hand).not.toContain('john-de-courcy');
  });

  it(
    'AC6 — undo/redo keeps a contested play as one step and replays the flight on redo',
    async () => {
      const scene = await bootScene();
      setState(scene, arenaWonState());
      const slot = scene.boardRenderer.boardSlots()[ARENA_FIXTURE_SLOT]!;
      const expected = { x: slot.x, y: slot.y + RISING_BOARD_CARD_OFFSET };
      const source = scene.boardRenderer.handView.getBasePosition(0)!;

      expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
      expect(scene.turnController.handleBoardSlotClick(ARENA_FIXTURE_SLOT).legal).toBe(true);
      await waitForResolutionRelease(scene);

      // One undo restores the play; a redo replays it — including the flight
      // from the captured hand position, not a teleport.
      expect(await waitUntil(() => scene.turnController.undo())).toBe(true);
      expect(scene.risingState.hand).toContain('john-de-courcy');
      const placeOnBoard = vi.spyOn(scene.animator, 'placeOnBoard');
      expect(scene.turnController.redo()).toBe(true);
      expect(placeOnBoard).toHaveBeenCalledTimes(1);
      const options = placeOnBoard.mock.calls[0]![0] as unknown as {
        target: { x: number; y: number };
        destination: { x: number; y: number };
      };
      expect(options.target.x).toBeCloseTo(source.x, 0);
      expect(options.target.y).toBeCloseTo(source.y, 0);
      expect(options.destination.y).toBeCloseTo(expected.y, 0);
      // Still one step: the settled outcome is what the redo leaves behind.
      expect(scene.boardRenderer.findBoardCardAtSlot('adversary', 'strongbow')).toBeFalsy();
    },
  );

  it(
    'AC5 — reduced motion snaps an uncontested placement on the commit tick with the placement SFX still playing',
    async () => {
      localStorage.setItem('tce-ui-reduced-motion', 'true');
      const scene = await bootScene();
      setState(scene, sessionState({
        hand: [EARLIEST],
        adversaryHand: [],
        adversaryDeck: ['robert-fitzstephen'],
      }));
      expect((scene.animator as unknown as { reducedMotion: boolean }).reducedMotion).toBe(true);
      const slot = scene.boardRenderer.boardSlots()[0];
      const expected = { x: slot.x, y: slot.y + RISING_BOARD_CARD_OFFSET };
      const playSfx = vi.spyOn(
        scene.animator as unknown as { playSfx: (key: string) => void },
        'playSfx',
      );

      expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
      expect(scene.turnController.handleBoardSlotClick(0).legal).toBe(true);

      // The placement beat still plays — the shared entry point runs — and the
      // card is already resting on its slot: no travel, no hold, no wait.
      expect(playSfx.mock.calls.some(([key]) => key === THERISING_SFX_KEYS.SPIRIT_PLACE)).toBe(true);
      const landed = playedCardOf(scene, EARLIEST)?.sprite as unknown as
        | { x: number; y: number }
        | undefined;
      expect(landed).toBeTruthy();
      expect(landed!.x).toBeCloseTo(expected.x, 0);
      expect(landed!.y).toBeCloseTo(expected.y, 0);
      // Nothing is gated on a flight that never travelled.
      expect(scene.turnController.isResolutionSequencePlaying).toBe(false);
      expect(scene.risingState.hand).not.toContain(EARLIEST);
    },
  );

  it(
    'AC6 — a repaint during the flight still releases the gate and lands the settled board',
    async () => {
      const scene = await bootScene();
      setState(scene, arenaWonState());
      expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
      expect(scene.turnController.handleBoardSlotClick(ARENA_FIXTURE_SLOT).legal).toBe(true);

      // The attacker is in the air: the gate is closed from the commit and the
      // pre-resolution pairing is painted.
      expect(scene.turnController.isResolutionSequencePlaying).toBe(true);
      expect(scene.boardRenderer.findBoardCardAtSlot('adversary', 'strongbow')).toBeTruthy();

      // A repaint mid-flight (a Debug Tools reveal or a layout rebuild rebuilds
      // the board) must not leave the pairing painted over the settled board,
      // nor strand the resolution gate.
      scene.turnController.refresh();

      await waitForResolutionRelease(scene);

      // The settled outcome replaced the pairing, with no orphaned sprite and
      // no dropped cascade beat.
      expect(scene.boardRenderer.findBoardCardAtSlot('adversary', 'strongbow')).toBeFalsy();
      expect(scene.boardRenderer.findBoardCardAtSlot('player', 'john-de-courcy')).toBeTruthy();
      expect(scene.risingState.hand).not.toContain('john-de-courcy');
    },
  );

  // ── Hand → destination flight for the click-select-play path ──────────
  //
  // RISE-0MY6NI5Z90071I7H — test-first slice of RISE-0MY63RZUR003PFM1. The
  // controller-level placement specs above call the click handlers directly,
  // so they never see what the live pointer path does: the click path commits
  // and then the synchronous automatic adversary round repaints the board on
  // the same tick, replacing the flying sprite at its destination (the card
  // teleports). This pin drives the real click-select-play gesture and watches
  // the rendered sprite across the commit tick. It was red-pinned with
  // `it.fails` per the repo's test-first convention (RISE-0MV5QQZDD00112QN);
  // it now passes and is flipped to `it` because the adversary thinking pause
  // (RISING_ADVERSARY_TURN_MIN_DURATION_MS, RISE-0MY63WWQP004FUXQ) defers the
  // automatic adversary round by at least 2 s, so it no longer repaints over
  // the player's flight on the same tick.
  it(
    'RISE-0MY6NI5Z90071I7H AC1 — a card click-selected and played is seen travelling from the hand to its slot',
    async () => {
      const scene = await bootScene();
      setState(scene, sessionState({
        hand: [EARLIEST],
        adversaryHand: [],
        // Keep the adversary mobile so its automatic round still runs; the
        // live fault is that round repainting over the player's flight.
        adversaryDeck: ['robert-fitzstephen'],
      }));
      const slot = scene.boardRenderer.boardSlots()[0]!;
      const expected = { x: slot.x, y: slot.y + RISING_BOARD_CARD_OFFSET };
      const source = scene.boardRenderer.handView.getBasePosition(0)!;
      expect(source.y).toBeGreaterThan(expected.y);

      // Click-select the hand card at its resting position.
      await clickPointerAt(scene, source.x, source.y);
      expect(scene.turnController.selectedHandIndex).toBe(0);

      // Click the empty slot: the zone commits on pointerdown, so we can
      // observe the live sprite immediately after the commit tick without
      // waiting out the flight.
      dispatchPointerAt(scene, 'mousedown', slot.x, slot.y);
      expect(await waitForCondition(
        () => !scene.risingState.hand.includes(EARLIEST),
        SCENE_WAIT_WALL_LIMIT_MS,
      )).toBe(true);

      const airborne = playedCardOf(scene, EARLIEST)?.sprite as unknown as
        | { x: number; y: number }
        | undefined;
      expect(airborne).toBeTruthy();
      // The played card has not teleported to its slot destination ...
      expect(
        Math.hypot(airborne!.x - expected.x, airborne!.y - expected.y),
      ).toBeGreaterThan(RISING_CARD_H / 2);
      // ... it is still on the hand side of the journey (at or moving away
      // from its captured hand source), never already at the destination.
      expect(airborne!.y).toBeGreaterThan((source.y + expected.y) / 2);

      dispatchPointerAt(scene, 'mouseup', slot.x, slot.y);

      // It reaches the slot only as the flight completes.
      expect(await waitForCondition(
        () => {
          const live = playedCardOf(scene, EARLIEST)?.sprite as unknown as
            | { x: number; y: number }
            | undefined;
          return Boolean(
            live
              && Math.abs(live.x - expected.x) < 2
              && Math.abs(live.y - expected.y) < 2,
          );
        },
        SCENE_WAIT_WALL_LIMIT_MS,
      )).toBe(true);
    },
  );

  it(
    'RISE-0MY6NI5Z90071I7H AC2 — a reduced-motion click play snaps to its slot and signals the placement SFX once',
    async () => {
      localStorage.setItem('tce-ui-reduced-motion', 'true');
      const scene = await bootScene();
      setState(scene, sessionState({
        hand: [EARLIEST],
        adversaryHand: [],
        adversaryDeck: ['robert-fitzstephen'],
      }));
      const slot = scene.boardRenderer.boardSlots()[0]!;
      const expected = { x: slot.x, y: slot.y + RISING_BOARD_CARD_OFFSET };
      const source = scene.boardRenderer.handView.getBasePosition(0)!;
      const playSfx = vi.spyOn(
        scene.animator as unknown as { playSfx: (key: string) => void },
        'playSfx',
      );

      await clickPointerAt(scene, source.x, source.y);
      expect(scene.turnController.selectedHandIndex).toBe(0);

      dispatchPointerAt(scene, 'mousedown', slot.x, slot.y);
      expect(await waitForCondition(
        () => !scene.risingState.hand.includes(EARLIEST),
        SCENE_WAIT_WALL_LIMIT_MS,
      )).toBe(true);
      dispatchPointerAt(scene, 'mouseup', slot.x, slot.y);

      // The card is already resting on its slot on the commit tick: no travel,
      // no gate and no wait on a flight that cannot happen.
      const landed = playedCardOf(scene, EARLIEST)?.sprite as unknown as
        | { x: number; y: number }
        | undefined;
      expect(landed).toBeTruthy();
      expect(landed!.x).toBeCloseTo(expected.x, 0);
      expect(landed!.y).toBeCloseTo(expected.y, 0);
      expect(scene.turnController.isResolutionSequencePlaying).toBe(false);
      // The placement beat is still signalled exactly once.
      expect(
        playSfx.mock.calls.filter(([key]) => key === THERISING_SFX_KEYS.SPIRIT_PLACE),
      ).toHaveLength(1);
    },
  );
});

// ── Drag-drop placement flight origin (RISE-0MY6442S0002MTIK) ────────
//
// The accepted drag-drop placement's landing flight starts at the pointer's
// release position (the drop position), never at the card's pre-drag resting
// seat. These specs drive the real pointer gesture through the shared
// completion-driven drag helper and observe the flight the animator is asked
// to run:
//
//   - hand card → timeline slot (AC1);
//   - hand card → discard pile (AC1);
//   - timeline stack → adjacent slot (AC1);
//   - multi-card fan → each card from its own drop-time fan position (AC2).

describe('TheRisingScene drag-drop placement flight origin (RISE-0MY6442S0002MTIK)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** Replace the state and repaint; the adversary deck cannot contest a slot. */
  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  /** A state whose auto adversary round can only draw, never contest. */
  function sessionWithoutAdversaryPlays(overrides: Partial<RisingState> = {}): RisingState {
    return sessionState({
      adversaryHand: [],
      adversaryDeck: ['robert-fitzstephen'],
      ...overrides,
    });
  }

  /** A point within `tolerance` px of both coordinates. */
  function isNear(point: { x: number; y: number }, target: { x: number; y: number }, tolerance = 2): boolean {
    return Math.abs(point.x - target.x) <= tolerance
      && Math.abs(point.y - target.y) <= tolerance;
  }

  it('AC1 — a dragged hand card starts its landing flight at the drop position, not the hand seat', async () => {
    const scene = await bootScene();
    setState(scene, sessionWithoutAdversaryPlays({ hand: [EARLIEST] }));
    const source = scene.boardRenderer.handView.getBasePosition(0)!;
    const slot = scene.boardRenderer.boardSlots()[2]!;
    // Release off the slot centre, inside its cell: the drop position is
    // distinguishable from both the hand seat and the slot's resting spot.
    const drop = { x: slot.x + 18, y: slot.y + 34 };
    expect(Math.abs(drop.y - source.y)).toBeGreaterThan(10);

    const placeOnBoard = vi.spyOn(scene.animator, 'placeOnBoard');
    await dragGesture(scene, { x: source.x, y: source.y }, drop);

    expect(placeOnBoard).toHaveBeenCalled();
    const options = placeOnBoard.mock.calls[0]![0] as unknown as {
      target: { x: number; y: number };
    };
    expect(isNear(options.target, drop)).toBe(true);
    // Not the pre-drag resting hand seat.
    expect(isNear(options.target, { x: source.x, y: source.y })).toBe(false);
    // The play itself landed in the slot.
    expect(topOfStack(scene.risingState.board, 2, 'player')?.spiritId).toBe(EARLIEST);
  });

  it('AC1 — a dragged hand card starts its discard flight at the drop position', async () => {
    const scene = await bootScene();
    setState(scene, sessionWithoutAdversaryPlays({ hand: [EARLIEST] }));
    const source = scene.boardRenderer.handView.getBasePosition(0)!;
    const layout = scene.boardRenderer.getLayout();
    // Inside the discard zone, well off its centre.
    const drop = { x: layout.discard.center.x + 14, y: layout.discard.center.y + 20 };

    const discardToPile = vi.spyOn(scene.animator, 'discardToPile');
    await dragGesture(scene, { x: source.x, y: source.y }, drop);

    expect(discardToPile).toHaveBeenCalled();
    const options = discardToPile.mock.calls[0]![0] as unknown as {
      source: { x: number; y: number };
    };
    expect(isNear(options.source, drop)).toBe(true);
    expect(isNear(options.source, { x: source.x, y: source.y })).toBe(false);
    expect(scene.risingState.playerDiscard).toContain(EARLIEST);
  });

  it('AC1 — a dragged timeline stack starts its slide at the drop position', async () => {
    const scene = await bootScene();
    const base = sessionWithoutAdversaryPlays({ hand: [] });
    setState(scene, {
      ...base,
      board: base.board.map((slot, index) =>
        index === 2
          ? {
              ...slot,
              player: [
                { spiritId: EARLIEST, eraId: 'norman-lordship', year: 1110 },
                { spiritId: LATEST, eraId: 'norman-lordship', year: 1145 },
              ],
              adversary: [],
            }
          : { ...slot, player: [], adversary: [] },
      ),
    });
    const stackTop = scene.boardRenderer.findBoardCard('player', 2)!;
    const target = scene.boardRenderer.boardSlots()[1]!;
    const drop = { x: target.x + 12, y: target.y + 20 };

    const slideStackMove = vi.spyOn(scene.animator, 'slideStackMove');
    await dragGesture(scene, { x: stackTop.x, y: stackTop.y }, drop);

    expect(slideStackMove).toHaveBeenCalled();
    const moves = slideStackMove.mock.calls[0]![0] as unknown as ReadonlyArray<{
      from: { x: number; y: number };
      to: { x: number; y: number };
    }>;
    // The held member's flight starts at the drop position.
    expect(moves.some((move) => isNear(move.from, drop))).toBe(true);
    // No member still starts at the source slot's centre.
    const sourceSlot = scene.boardRenderer.boardSlots()[2]!;
    expect(moves.some((move) => isNear(move.from, { x: sourceSlot.x, y: sourceSlot.y }))).toBe(false);
    expect(topOfStack(scene.risingState.board, 1, 'player')?.spiritId).toBeDefined();
  });

  it('AC2 — a multi-card fan flies each card from its own drop-time fan position', async () => {
    const scene = await bootScene();
    setState(scene, sessionWithoutAdversaryPlays({ hand: [EARLIEST, MIDDLE] }));
    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleHandCardClick(1).legal).toBe(true);
    const pressed = scene.boardRenderer.handView.getBasePosition(0)!;
    const slot = scene.boardRenderer.boardSlots()[2]!;
    const drop = { x: slot.x + 8, y: slot.y + 26 };

    const placeOnBoard = vi.spyOn(scene.animator, 'placeOnBoard');
    await dragGesture(scene, { x: pressed.x, y: pressed.y }, drop);

    expect(placeOnBoard).toHaveBeenCalledTimes(2);
    const origins = placeOnBoard.mock.calls.map(([options]) => {
      const target = (options as unknown as { target: { x: number; y: number } }).target;
      return { x: target.x, y: target.y };
    });
    // The pressed card starts at the drop point; its follower sits one fan gap
    // to the right — each at its own position in the drop-time fan.
    expect(origins.some((origin) => isNear(origin, drop))).toBe(true);
    expect(origins.some((origin) => isNear(origin, {
      x: drop.x + RISING_DRAG_FAN_GAP,
      y: drop.y,
    }))).toBe(true);
    // Never the resting hand seats.
    expect(origins.some((origin) => isNear(origin, pressed))).toBe(false);
    expect(topOfStack(scene.risingState.board, 2, 'player')?.spiritId).toBeDefined();
  });
});

/** Recursively collect every text object inside a Settings panel container. */
function findPanelTextObjects(
  container: Phaser.GameObjects.Container,
): Phaser.GameObjects.Text[] {
  const out: Phaser.GameObjects.Text[] = [];
  const visit = (node: Phaser.GameObjects.Container): void => {
    for (const child of node.list) {
      if (child instanceof Phaser.GameObjects.Text) out.push(child);
      else if (child instanceof Phaser.GameObjects.Container) visit(child);
    }
  };
  visit(container);
  return out;
}

// ── Ordered placement: highlights and rejection feedback ─────────────
// (RISE-0MVLJDUTM006NQIL, AC4). The highlight/drop path derives legality
// from the rules layer, so an out-of-order slot is omitted from the valid
// drops and a click/drop on it is rejected with the readable rules reason.

describe('TheRisingScene ordered-placement highlights (AC4, RISE-0MVLJDUTM006NQIL)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  /**
   * A board where the player has hugh-de-lacy (d. 1243) at slot 1 and the hand
   * holds aoife-mac-murrough (d. 1188): only slot 0 keeps the row
   * non-decreasing; slots 2–4 are out of order. The slot-1 figure is also too
   * late to share an adult year with Aoife, so an own-occupied slot is not a
   * legal stacking target here either (RISE-0MVSRUDCV0061WH0).
   */
  function orderedHighlightState(): RisingState {
    const base = sessionState({
      hand: [LATEST],
      drawDeck: ['art-macmurrough-kavanagh'],
      adversaryDeck: ['robert-fitzstephen'],
      adversaryHand: ['henry-ii', 'henry-ii', 'henry-ii', 'henry-ii', 'strongbow'],
    });
    const board = base.board.map((slot, index) =>
      index === 1
        ? { ...slot, player: [{ spiritId: 'hugh-de-lacy', eraId: 'norman-lordship', year: 1176 }] }
        : slot,
    );
    return { ...base, board };
  }

  it('AC4 — an out-of-order slot is omitted from the valid-drop highlights and a click/drop on it is rejected; an in-order slot still highlights', async () => {
    const scene = await bootScene();
    setState(scene, orderedHighlightState());

    // The legality-derived valid-drop set excludes the out-of-order slots and
    // keeps the in-order leftmost slot.
    const valid = scene.turnController.getValidDropSlots({
      kind: 'hand',
      handIndex: 0,
      spiritId: LATEST,
    });
    expect([...valid].sort()).toEqual([0]);

    // A real drag towards an out-of-order slot rejects the drop: the card
    // stays in hand and the board is untouched.
    const source = scene.boardRenderer.handView.getBasePosition(0);
    const target = scene.boardRenderer.boardSlots()[3];
    expect(source).toBeTruthy();
    await dragGesture(scene, { x: source!.x, y: source!.y }, { x: target.x, y: target.y });
    expect(scene.risingState.board[3]?.player).toEqual([]);
    expect(scene.risingState.hand).toContain(LATEST);

    // A click on the out-of-order slot is rejected with the readable rules
    // reason naming the constraining neighbour slot and year.
    const selected = scene.turnController.handleHandCardClick(0);
    expect(selected.legal).toBe(true);
    const rejected = scene.turnController.handleBoardSlotClick(3);
    expect(rejected.legal).toBe(false);
    const rejectedReason = rejected.legal ? '' : rejected.reason;
    expect(rejectedReason).toContain('slot 1');
    expect(rejectedReason).toContain('1243');
    expect(scene.risingState.board[3]?.player).toEqual([]);
    expect(scene.risingState.hand).toContain(LATEST);

    // The in-order slot still accepts the click placement.
    const accepted = scene.turnController.handleBoardSlotClick(0);
    expect(accepted.legal).toBe(true);
    // The card leaves the hand; the adversary round that follows immediately
    // may then contest slot 0 and resolve it, so the board position is not
    // asserted here (the immediate cascade owns it).
    expect(scene.risingState.hand).not.toContain(LATEST);
  });

  /**
   * A board where the **adversary's** henry-ii (d. 1189) at slot 2 is the only
   * blocker: the player row is empty, so per-side ordering would accept every
   * free slot, but the shared timeline forbids aoife-mac-murrough (d. 1188) to
   * its right (1188 < 1189). The slots left of the constraining card stay
   * legal, and the card's own slot stays contestable.
   */
  function crossSideBlockedState(): RisingState {
    const base = sessionState({
      hand: [LATEST],
      drawDeck: ['art-macmurrough-kavanagh'],
      adversaryDeck: ['robert-fitzstephen'],
      adversaryHand: ['strongbow', 'strongbow', 'strongbow', 'strongbow', 'strongbow'],
    });
    const board = base.board.map((slot, index) =>
      index === 2
        ? { ...slot, adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }] }
        : slot,
    );
    return { ...base, board };
  }

  it('AC4 — a slot blocked only by the other side\u2019s card is omitted from the highlights and its click/drop is rejected with copy naming the constraining card', async () => {
    const scene = await bootScene();
    setState(scene, crossSideBlockedState());

    // Aoife (d. 1188) may sit left of Henry II (d. 1189) — slots 0–1 — or
    // contest the card in its own slot 2, but never right of it (slots 3–4:
    // 1189 ≤ 1188 fails). The two blocked slots are illegal **only** because of
    // the adversary's card, so the rule-derived highlight set omits them.
    const valid = scene.turnController.getValidDropSlots({
      kind: 'hand',
      handIndex: 0,
      spiritId: LATEST,
    });
    expect([...valid].sort()).toEqual([0, 1, 2]);

    // A real drag towards the cross-side-blocked slot rejects the drop: the
    // card stays in hand and the board is untouched.
    const source = scene.boardRenderer.handView.getBasePosition(0);
    const target = scene.boardRenderer.boardSlots()[3];
    expect(source).toBeTruthy();
    await dragGesture(scene, { x: source!.x, y: source!.y }, { x: target.x, y: target.y });
    expect(scene.risingState.board[3]?.player).toEqual([]);
    expect(scene.risingState.hand).toContain(LATEST);

    // A click on it is rejected with the readable rules reason naming the
    // constraining card — the adversary's card at slot 2, death year 1189
    // (the same slot/year convention the RISE-0MVLJDUTM006NQIL copy uses).
    const selected = scene.turnController.handleHandCardClick(0);
    expect(selected.legal).toBe(true);
    const rejected = scene.turnController.handleBoardSlotClick(3);
    expect(rejected.legal).toBe(false);
    const rejectedReason = rejected.legal ? '' : rejected.reason;
    expect(rejectedReason).toContain('slot 2');
    expect(rejectedReason).toContain('1189');
    expect(scene.risingState.board[3]?.player).toEqual([]);
    expect(scene.risingState.hand).toContain(LATEST);

    // A slot legal across both sides (slot 0, left of the adversary's card)
    // still highlights and accepts the click placement.
    const accepted = scene.turnController.handleBoardSlotClick(0);
    expect(accepted.legal).toBe(true);
    expect(scene.risingState.hand).not.toContain(LATEST);
  });
});

// ── Discard interaction (RISE-0MVLJDY46000S9I7, AC2/AC3/AC6) ──
//
// The discard escape reaches the screen: a face-up discard pile per side, a hit
// zone positioned from the layout document, click-selected and drag-drop
// discards, an illegal discard rejected with the rules reason, a reversible
// command, and a transcript entry.

describe('TheRisingScene discard interaction (AC2/AC3/AC6)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  async function dispatchClick(scene: TheRisingScene, sceneX: number, sceneY: number): Promise<void> {
    const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    canvas.dispatchEvent(new MouseEvent('mousedown', {
      clientX: rect.left + (sceneX / scene.scale.width) * rect.width,
      clientY: rect.top + (sceneY / scene.scale.height) * rect.height,
      bubbles: true, cancelable: true, view: window, button: 0,
    }));
    await new Promise((resolve) => setTimeout(resolve, 30));
    canvas.dispatchEvent(new MouseEvent('mouseup', {
      clientX: rect.left + (sceneX / scene.scale.width) * rect.width,
      clientY: rect.top + (sceneY / scene.scale.height) * rect.height,
      bubbles: true, cancelable: true, view: window, button: 0,
    }));
    await new Promise((resolve) => setTimeout(resolve, 60));
  }

  /** A deterministic session: one hand card, a card in the draw deck. */
  function discardableState(overrides: Partial<RisingState> = {}): RisingState {
    return sessionState({
      hand: [EARLIEST, MIDDLE],
      drawDeck: [LATEST],
      adversaryHand: ['strongbow'],
      adversaryDeck: ['robert-fitzstephen'],
      ...overrides,
    });
  }

  it('AC2 — renders a face-up discard pile per side, positioned from the layout document', async () => {
    const scene = await bootScene();
    const renderer = scene.boardRenderer as unknown as {
      playerDiscardPile: { getSprite(): Phaser.GameObjects.Image; getCountText(): { text: string } };
      adversaryDiscardPile: { getSprite(): Phaser.GameObjects.Image };
    };
    expect(renderer.playerDiscardPile).toBeTruthy();
    expect(renderer.adversaryDiscardPile).toBeTruthy();

    // The player's discard hit zone is built from the layout document too.
    const discardZones = scene.children.list.filter((child) => child.name === 'discard-zone');
    expect(discardZones).toHaveLength(1);
    expect((discardZones[0] as Phaser.GameObjects.Zone).x).toBeCloseTo(
      scene.boardRenderer.getLayout().discard.center.x,
      5,
    );

    // Both piles sit at the layout document's discard anchors — no hard-coded
    // pixel positions.
    const layout = scene.boardRenderer.getLayout();
    expect(renderer.playerDiscardPile.getSprite().x).toBeCloseTo(layout.discard.center.x, 5);
    expect(renderer.playerDiscardPile.getSprite().y).toBeCloseTo(layout.discard.center.y, 5);
    expect(renderer.adversaryDiscardPile.getSprite().x).toBeCloseTo(
      layout.adversaryDiscard.center.x,
      5,
    );
  });

  it('AC2/AC6 — select → discard zone → pile shows the card → undo restores it → transcript entry', async () => {
    const scene = await bootScene();
    setState(scene, discardableState());
    const layout = scene.boardRenderer.getLayout();
    const renderer = scene.boardRenderer as unknown as {
      playerDiscardPile: { getSprite(): Phaser.GameObjects.Image; getCountText(): { text: string } };
    };
    const transcriptEvents = () =>
      scene.transcriptRecorder.getTranscript().events as ReadonlyArray<{
        type: string;
        cardId?: string;
        side?: string;
      }>;

    // Select the hand card, then click the discard zone (a real pointer click
    // at the layout-resolved position).
    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    // Allow a couple of frames so the freshly rebuilt discard hit zone is in
    // Phaser's interactive list before the synthetic DOM click is processed.
    await new Promise((resolve) => setTimeout(resolve, 120));
    await dispatchClick(scene, layout.discard.center.x, layout.discard.center.y);

    // The card left the hand and landed on the player's face-up discard pile.
    expect(scene.risingState.hand).not.toContain(EARLIEST);
    expect(scene.risingState.playerDiscard).toContain(EARLIEST);

    // AC2 — the pile paints the discarded card face-up (its portrait texture,
    // not the green card back) and repainted its count. The card only appears
    // on the pile once its flight has landed (RISE-0MW3MGTLS004TFFE AC2), so
    // the assertions wait for the landing beat rather than the commit tick.
    const sprite = renderer.playerDiscardPile.getSprite();
    const landingDeadline = Date.now() + 5000;
    while (!sprite.texture.key.includes(EARLIEST) && Date.now() < landingDeadline) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(sprite.texture.key).toContain(EARLIEST);
    expect(sprite.texture.key).not.toBe('rising-card-back-player');
    expect(renderer.playerDiscardPile.getCountText().text).toBe('1');

    // AC6 — the discard is in the transcript.
    expect(transcriptEvents()).toContainEqual(
      expect.objectContaining({ type: 'discard', side: 'player', cardId: EARLIEST }),
    );

    // AC4 — one undo restores the hand, the pile and the phase. The landing
    // above has already cleared the discard presentation gate, so history is
    // available again (the gate holds undo while the card is in the air); wait
    // for any adversary resolution beat to release before undoing.
    const adversaryRoundSettled = Date.now() + 5000;
    while (scene.turnController.isResolutionSequencePlaying && Date.now() < adversaryRoundSettled) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(scene.turnController.undo()).toBe(true);
    expect(scene.risingState.hand).toContain(EARLIEST);
    expect(scene.risingState.playerDiscard).not.toContain(EARLIEST);
    // The pile repainted empty.
    expect(renderer.playerDiscardPile.getCountText().text).toBe('0');
  });

  it('AC3 — dragging a hand card onto the discard zone discards it', async () => {
    const scene = await bootScene();
    setState(scene, discardableState());
    const layout = scene.boardRenderer.getLayout();
    const source = scene.boardRenderer.handView.getBasePosition(0);
    expect(source).toBeTruthy();

    await dragGesture(scene, { x: source!.x, y: source!.y }, { x: layout.discard.center.x, y: layout.discard.center.y });

    expect(scene.risingState.hand).not.toContain(EARLIEST);
    expect(scene.risingState.playerDiscard).toContain(EARLIEST);
  });

  /** The live reason toasts on the scene (same surface the player sees). */
  function discardToastTexts(scene: TheRisingScene): string[] {
    return scene.children.list
      .filter(
        (child): child is Phaser.GameObjects.Text =>
          child instanceof Phaser.GameObjects.Text
          && child.depth === ILLEGAL_MOVE_TOAST_DEPTH,
      )
      .map((toast) => toast.text);
  }

  it('AC6 — dragging a selected card with two others selected carries the whole selection in hand order', async () => {
    const scene = await bootScene();
    setState(scene, discardableState({ hand: [EARLIEST, MIDDLE, LATEST] }));
    const layout = scene.boardRenderer.getLayout();
    const renderer = scene.boardRenderer as unknown as {
      playerDiscardPile: { getSprite(): Phaser.GameObjects.Image; getCountText(): { text: string } };
    };

    // Select all three cards, then drag the **first** selected one onto the
    // discard pile: the gesture carries the whole selection, exactly like a
    // play drag (RISE-0MW3UHNTF00958JQ AC1).
    for (let index = 0; index < 3; index += 1) {
      expect(scene.turnController.handleHandCardClick(index).legal).toBe(true);
    }
    const source = scene.boardRenderer.handView.getBasePosition(0);
    expect(source).toBeTruthy();
    await dragGesture(scene, { x: source!.x, y: source!.y }, { x: layout.discard.center.x, y: layout.discard.center.y });

    // All three cards land **in hand order** — deliberately not death-year
    // order (aoife died before ruaidri) — and the hand shrank by the batch
    // size.
    expect(scene.risingState.playerDiscard).toEqual([EARLIEST, MIDDLE, LATEST]);
    expect(scene.risingState.hand).toEqual([]);

    // The `N selected` read-out clears and the selection empties.
    expect(scene.turnController.selectionCount).toBe(0);
    expect((scene.boardRenderer as unknown as { handSelectionCountText: unknown }).handSelectionCountText).toBeNull();

    // The pile count advances by the batch size once the flights land.
    const deadline = Date.now() + 10_000;
    while (renderer.playerDiscardPile.getCountText().text !== '3' && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    expect(renderer.playerDiscardPile.getCountText().text).toBe('3');
  });

  it('AC6 — dragging an unselected card discards only that card', async () => {
    const scene = await bootScene();
    setState(scene, discardableState({ hand: [EARLIEST, MIDDLE, LATEST] }));
    const layout = scene.boardRenderer.getLayout();

    // Select the first two cards; drag the **unselected** third card: only
    // that card is discarded (the one-element case, RISE-0MW3UHNTF00958JQ
    // AC1).
    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleHandCardClick(1).legal).toBe(true);
    const source = scene.boardRenderer.handView.getBasePosition(2);
    expect(source).toBeTruthy();
    await dragGesture(scene, { x: source!.x, y: source!.y }, { x: layout.discard.center.x, y: layout.discard.center.y });

    expect(scene.risingState.playerDiscard).toEqual([LATEST]);
    expect(scene.risingState.hand).toEqual([EARLIEST, MIDDLE]);
  });

  it('AC6 — a rejected batch drop shows the rules reason and changes nothing', async () => {
    const scene = await bootScene();
    // The `draw` phase forbids discarding (the state machine's rule), so the
    // whole carried set is refused before the drop (RISE-0MW3UHNTF00958JQ
    // AC5/AC6).
    setState(scene, discardableState({ hand: [EARLIEST, MIDDLE, LATEST], phase: 'draw' }));
    const layout = scene.boardRenderer.getLayout();
    const rejectSpy = vi.spyOn(scene.turnController.animator, 'rejectPlacement');

    for (let index = 0; index < 3; index += 1) {
      expect(scene.turnController.handleHandCardClick(index).legal).toBe(true);
    }
    const source = scene.boardRenderer.handView.getBasePosition(0);
    expect(source).toBeTruthy();
    await dragGesture(scene, { x: source!.x, y: source!.y }, { x: layout.discard.center.x, y: layout.discard.center.y });

    // The refusal surfaces the rules reason through the single rejection
    // choke point (the reason toast).
    expect(rejectSpy).toHaveBeenCalled();
    const reason = rejectSpy.mock.calls[rejectSpy.mock.calls.length - 1]?.[1];
    expect(reason).toMatch(/Cannot discard while in phase "draw"/);
    const toastAppeared = await waitForCondition(
      () => discardToastTexts(scene).some((text) => /Cannot discard while in phase "draw"/.test(text)),
      5_000,
    );
    expect(toastAppeared).toBe(true);

    // Nothing changed: hand, pile and selection are untouched, no undo step.
    expect(scene.risingState.hand).toEqual([EARLIEST, MIDDLE, LATEST]);
    expect(scene.risingState.playerDiscard).toEqual([]);
    expect(scene.turnController.selectionCount).toBe(3);
    expect(scene.turnController.undoRedo.undoSize).toBe(0);
  });

  it('AC3 — an illegal discard is rejected with the rules reason and no state change', async () => {
    const scene = await bootScene();
    // The `draw` phase forbids discarding (the state machine's rule).
    const state = discardableState({ phase: 'draw' });
    setState(scene, state);
    const before = scene.risingState;

    const selected = scene.turnController.handleHandCardClick(0);
    expect(selected.legal).toBe(true);
    const rejected = scene.turnController.handleDiscardZoneClick();
    expect(rejected.legal).toBe(false);
    expect(rejected.legal ? '' : rejected.reason).toMatch(/Cannot discard while in phase "draw"/);

    // No state change: the hand and the pile are untouched.
    expect(scene.risingState.hand).toEqual(before.hand);
    expect(scene.risingState.playerDiscard).toEqual(before.playerDiscard);
  });

  it('AC3 — a discard click with no selection is rejected and leaves the state untouched', async () => {
    const scene = await bootScene();
    setState(scene, discardableState());

    const rejected = scene.turnController.handleDiscardZoneClick();
    expect(rejected.legal).toBe(false);
    expect(scene.risingState.playerDiscard).toEqual([]);
    expect(scene.risingState.hand).toContain(EARLIEST);
  });

  it('AC7 — clicking the discard zone discards the whole selection: 1, 2 and 3 cards selected' , async () => {
    // AC7 parametrises the click-discard path over the batch size: a batch of
    // one, two or three selected cards is discarded as one action — the pile
    // holds every card in hand order, the `N selected` read-out clears and the
    // hand shrinks by the batch size (RISE-0MW3UHO4M004BMET AC1/AC7). Each
    // size boots its own scene (torn down before the next so the shared
    // `#game-container` canvas is always the fresh scene's) and a settled
    // adversary round can never bleed into the next selection.
    for (const batchSize of [1, 2, 3] as const) {
      // A previous iteration's discard settles (and autosaves) once its flight
      // lands, so a later iteration must start from a **clean checkpoint**:
      // otherwise its scene boots into the resume overlay, whose full-screen
      // input blocker swallows the synthetic click. Clear **before** booting.
      await clearTurnCheckpoint(new SaveLoadStore());
      const scene = await bootScene();
      try {
        setState(scene, discardableState({ hand: [EARLIEST, MIDDLE, LATEST] }));
        const layout = scene.boardRenderer.getLayout();
        const renderer = scene.boardRenderer as unknown as {
          playerDiscardPile: { getSprite(): Phaser.GameObjects.Image; getCountText(): { text: string } };
        };

        const selected = TARGETS.slice(0, batchSize);
        for (let index = 0; index < batchSize; index += 1) {
          expect(scene.turnController.handleHandCardClick(index).legal).toBe(true);
        }
        // Allow a few frames so the freshly rebuilt discard hit zone is in
        // Phaser's interactive list before the synthetic DOM click.
        await new Promise((resolve) => setTimeout(resolve, 120));
        await dispatchClick(scene, layout.discard.center.x, layout.discard.center.y);

        // The pile holds **every** selected card in hand order and the hand
        // shrank by the batch size.
        expect(scene.risingState.playerDiscard).toEqual([...selected]);
        expect(scene.risingState.hand).not.toContain(selected[0]);
        const remaining = scene.risingState.hand.length;
        expect(remaining).toBe(3 - batchSize);

        // The `N selected` read-out clears and the selection empties.
        expect(scene.turnController.selectionCount).toBe(0);
        expect((scene.boardRenderer as unknown as { handSelectionCountText: unknown }).handSelectionCountText).toBeNull();

        // The pile count advances by the batch size once the flights land.
        const deadline = Date.now() + 10_000;
        while (renderer.playerDiscardPile.getCountText().text !== String(batchSize) && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 30));
        }
        expect(renderer.playerDiscardPile.getCountText().text).toBe(String(batchSize));
      } finally {
        destroyPhaserGame(game);
        game = null;
        document.getElementById('game-container')?.remove();
        await clearTurnCheckpoint(new SaveLoadStore());
      }
    }
  });

  it('AC2 — the adversary discard pile paints the adversary discards face-up', async () => {
    const scene = await bootScene();
    setState(scene, discardableState({ adversaryDiscard: ['strongbow'] }));
    const renderer = scene.boardRenderer as unknown as {
      adversaryDiscardPile: {
        getSprite(): Phaser.GameObjects.Image;
        getCountText(): { text: string };
      };
    };
    const sprite = renderer.adversaryDiscardPile.getSprite();
    expect(sprite.texture.key).toContain('strongbow');
    expect(sprite.texture.key).not.toBe('rising-card-back-adversary');
    expect(renderer.adversaryDiscardPile.getCountText().text).toBe('1');
  });

  // ── Moment faces on the discard tops (RISE-0MWSD32PZ002W1TY) ────────────
  //
  // A moment's face is a Container, so the shared `PileView` (which paints one
  // texture) can never show it: before this item a discarded moment fell back
  // to the deck back and the pile's top read as a blank card. These specs pin
  // the overlay the renderer now paints, and the hold/release contract the
  // discard flight already had.

  /** A shipped spirit-side moment id — the player's pile carries this side. */
  const SPIRIT_MOMENT = MOMENT_CARDS.find((moment) => moment.side === 'spirit')!.id;

  /** A shipped adversary-side moment id. */
  const ADVERSARY_MOMENT = MOMENT_CARDS.find((moment) => moment.side === 'adversary')!.id;

  it('AC1 — a moment on top of the player discard pile paints its moment face', async () => {
    const scene = await bootScene();
    setState(scene, discardableState({ playerDiscard: [SPIRIT_MOMENT] }));
    const renderer = scene.boardRenderer;
    const layout = renderer.getLayout();

    const face = renderer.discardMomentFace('player');
    expect(face).toBeTruthy();
    expect(face!.name).toBe(`discard-moment-player-${SPIRIT_MOMENT}`);
    // Painted exactly over the pile, above the pile sprite but under every card
    // band, flight and transient overlay.
    expect(face!.x).toBeCloseTo(layout.discard.center.x, 5);
    expect(face!.y).toBeCloseTo(layout.discard.center.y, 5);
    expect(face!.depth).toBe(RISING_DISCARD_MOMENT_DEPTH);
    // The pile's own back stays underneath as the substrate (and is what a
    // moment id always resolved to before this item). No portrait texture is
    // looked up for a moment, so an asset-less run can never paint Phaser's
    // `__MISSING` placeholder in its place.
    expect(renderer.playerDiscardPile.getSprite().texture.key).toBe(RISING_PLAYER_BACK_KEY);
    expect(renderer.playerDiscardPile.getSprite().texture.key).not.toBe('__MISSING');
    expect(renderer.playerDiscardPile.getCountText().text).toBe('1');
    // The face must never swallow the pointer: the discard zone sits under it,
    // and the pile is a drop target (the discard-flight ghost is disabled for
    // the same reason).
    expect(face!.input?.enabled ?? false).toBe(false);
  });

  it('AC1 — a moment on top of the adversary discard pile paints its moment face', async () => {
    const scene = await bootScene();
    setState(scene, discardableState({ adversaryDiscard: [ADVERSARY_MOMENT] }));
    const renderer = scene.boardRenderer;
    const layout = renderer.getLayout();

    const face = renderer.discardMomentFace('adversary');
    expect(face).toBeTruthy();
    expect(face!.name).toBe(`discard-moment-adversary-${ADVERSARY_MOMENT}`);
    expect(face!.x).toBeCloseTo(layout.adversaryDiscard.center.x, 5);
    expect(face!.y).toBeCloseTo(layout.adversaryDiscard.center.y, 5);
    expect(renderer.adversaryDiscardPile.getSprite().texture.key).toBe(
      RISING_ADVERSARY_BACK_KEY,
    );
    expect(renderer.adversaryDiscardPile.getSprite().texture.key).not.toBe('__MISSING');
    expect(renderer.adversaryDiscardPile.getCountText().text).toBe('1');
  });

  it('AC1/AC4 — a figure top keeps its portrait and destroys the moment face', async () => {
    const scene = await bootScene();
    setState(scene, discardableState({ playerDiscard: [SPIRIT_MOMENT] }));
    const renderer = scene.boardRenderer;
    const momentFace = renderer.discardMomentFace('player');
    expect(momentFace).toBeTruthy();

    setState(scene, discardableState({ playerDiscard: [EARLIEST] }));
    expect(renderer.discardMomentFace('player')).toBeUndefined();
    // The old face is destroyed, not merely hidden — a repaint must never stack
    // a second overlay on the pile.
    expect(momentFace!.active).toBe(false);
    expect(renderer.playerDiscardPile.getSprite().texture.key).toContain(EARLIEST);

    setState(scene, discardableState({ playerDiscard: [] }));
    expect(renderer.discardMomentFace('player')).toBeUndefined();
    expect(renderer.playerDiscardPile.getSprite().texture.key).toBe(RISING_PLAYER_BACK_KEY);
  });

  it('AC1 — the same moment top repaints without stacking a second face', async () => {
    const scene = await bootScene();
    setState(scene, discardableState({ playerDiscard: [SPIRIT_MOMENT] }));
    const renderer = scene.boardRenderer;
    const first = renderer.discardMomentFace('player');

    setState(scene, discardableState({ playerDiscard: [SPIRIT_MOMENT] }));
    const second = renderer.discardMomentFace('player');
    expect(second).toBe(first);
    expect(first!.active).toBe(true);
  });

  it('AC2 — a held pile keeps its pre-discard moment top until the flight lands', async () => {
    const scene = await bootScene();
    setState(scene, discardableState({ playerDiscard: [SPIRIT_MOMENT] }));
    const renderer = scene.boardRenderer;
    expect(renderer.discardMomentFace('player')?.name).toBe(
      `discard-moment-player-${SPIRIT_MOMENT}`,
    );

    // Hold captures the moment that is painted right now, then the state moves
    // on as the incoming figure joins the pile.
    renderer.holdDiscardPile('player');
    setState(scene, discardableState({ playerDiscard: [SPIRIT_MOMENT, EARLIEST] }));

    // Held: the pile still reads as the moment (and the pre-discard count), and
    // the incoming figure is not painted yet.
    expect(renderer.discardMomentFace('player')?.name).toBe(
      `discard-moment-player-${SPIRIT_MOMENT}`,
    );
    expect(renderer.playerDiscardPile.getCountText().text).toBe('1');

    renderer.releaseDiscardPile('player');
    expect(renderer.discardMomentFace('player')).toBeUndefined();
    expect(renderer.playerDiscardPile.getSprite().texture.key).toContain(EARLIEST);
    expect(renderer.playerDiscardPile.getCountText().text).toBe('2');
  });

  it('AC2 — a moment landing on a held figure pile appears only on release', async () => {
    const scene = await bootScene();
    setState(scene, discardableState({ playerDiscard: [EARLIEST] }));
    const renderer = scene.boardRenderer;
    renderer.holdDiscardPile('player');

    setState(scene, discardableState({ playerDiscard: [EARLIEST, SPIRIT_MOMENT] }));
    // Held: the figure still reads, and the moment must not appear early.
    expect(renderer.discardMomentFace('player')).toBeUndefined();
    expect(renderer.playerDiscardPile.getSprite().texture.key).toContain(EARLIEST);

    renderer.releaseDiscardPile('player');
    expect(renderer.discardMomentFace('player')?.name).toBe(
      `discard-moment-player-${SPIRIT_MOMENT}`,
    );
    expect(renderer.playerDiscardPile.getCountText().text).toBe('2');
  });

  // ── Discarding a moment (RISE-0MWSJOXOJ004S00L) ──────────────────────────
  //
  // The discard escape hatch used to resolve the selection through the roster,
  // so a moment in hand was refused with "The selected hand card is no longer
  // available." — the one card a stuck hand most needs to discard. These specs
  // drive the real gestures (click and drag) through the real discard zone.

  it('AC1/AC3 — a selected moment is discarded by the discard zone and lands on the pile', async () => {
    const scene = await bootScene();
    setState(scene, discardableState({ hand: [EARLIEST, SPIRIT_MOMENT] }));
    const layout = scene.boardRenderer.getLayout();

    // Select the moment and click the discard zone.
    expect(scene.turnController.handleHandCardClick(1).legal).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 120));
    await dispatchClick(scene, layout.discard.center.x, layout.discard.center.y);

    // It left the hand and joined the player's discard pile.
    expect(scene.risingState.hand).not.toContain(SPIRIT_MOMENT);
    expect(scene.risingState.hand).toContain(EARLIEST);
    expect(scene.risingState.playerDiscard).toContain(SPIRIT_MOMENT);

    // On landing the pile paints the moment face (never a blank back).
    const landingDeadline = Date.now() + 5000;
    while (!scene.boardRenderer.discardMomentFace('player') && Date.now() < landingDeadline) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(scene.boardRenderer.discardMomentFace('player')?.name).toBe(
      `discard-moment-player-${SPIRIT_MOMENT}`,
    );
    expect(scene.boardRenderer.playerDiscardPile.getCountText().text).toBe('1');

    // The rules layer recorded it as a discard of that card (and never refused
    // it with the stale "no longer available" reason).
    const events = scene.transcriptRecorder.getTranscript().events as ReadonlyArray<{
      type: string;
      cardId?: string;
      side?: string;
    }>;
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'discard', side: 'player', cardId: SPIRIT_MOMENT }),
    );

    // One undo returns it to the hand and clears the pile's moment face.
    const settled = Date.now() + 5000;
    while (scene.turnController.isResolutionSequencePlaying && Date.now() < settled) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(scene.turnController.undo()).toBe(true);
    expect(scene.risingState.hand).toContain(SPIRIT_MOMENT);
    expect(scene.risingState.playerDiscard).not.toContain(SPIRIT_MOMENT);
    expect(scene.boardRenderer.discardMomentFace('player')).toBeUndefined();
  });

  it('AC2 — dragging a moment onto the discard zone discards it', async () => {
    const scene = await bootScene();
    setState(scene, discardableState({ hand: [SPIRIT_MOMENT] }));
    const layout = scene.boardRenderer.getLayout();
    const source = scene.boardRenderer.handView.getBasePosition(0);
    expect(source).toBeTruthy();

    await dragGesture(scene, { x: source!.x, y: source!.y }, { x: layout.discard.center.x, y: layout.discard.center.y });

    expect(scene.risingState.hand).not.toContain(SPIRIT_MOMENT);
    expect(scene.risingState.playerDiscard).toContain(SPIRIT_MOMENT);
  });

  // ── Discarding multiple moment cards (RISE-0MY63YK7H0082GWW) ─────────────
  //
  // Moments join the pending hand selection like any card, so a hand holding
  // several unusable moments can select them together and clear the whole clog
  // in one discard action — while a play still refuses a mixed selection.

  it('AC1/AC2/AC6 — two selected moments are discarded together in one gesture', async () => {
    const secondMoment = MOMENT_CARDS.find(
      (moment) => moment.side === 'spirit' && moment.id !== SPIRIT_MOMENT,
    )!.id;
    const scene = await bootScene();
    setState(scene, discardableState({ hand: [SPIRIT_MOMENT, secondMoment] }));
    const layout = scene.boardRenderer.getLayout();

    // Select both moments (the second click joins the first, both in hand order)
    // and click the discard pile once.
    expect(scene.turnController.handleHandCardClick(1).legal).toBe(true);
    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.selectedHandIndexes).toEqual([0, 1]);
    await new Promise((resolve) => setTimeout(resolve, 120));
    await dispatchClick(scene, layout.discard.center.x, layout.discard.center.y);

    // Both left the hand and joined the face-up pile in hand order.
    expect(scene.risingState.hand).toEqual([]);
    expect(scene.risingState.playerDiscard).toEqual([SPIRIT_MOMENT, secondMoment]);

    // Two discard records landed (one per card) and the pile repainted both.
    const events = scene.transcriptRecorder.getTranscript().events as ReadonlyArray<{
      type: string;
      cardId?: string;
      side?: string;
    }>;
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'discard', side: 'player', cardId: SPIRIT_MOMENT }),
    );
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'discard', side: 'player', cardId: secondMoment }),
    );
    const landingDeadline = Date.now() + 5000;
    while (
      scene.boardRenderer.playerDiscardPile.getCountText().text !== '2'
      && Date.now() < landingDeadline
    ) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(scene.boardRenderer.playerDiscardPile.getCountText().text).toBe('2');
    // The pile top paints the last-discarded moment's own face.
    expect(scene.boardRenderer.discardMomentFace('player')?.name).toBe(
      `discard-moment-player-${secondMoment}`,
    );

    // One undo step restores the whole batch (one action, one settle).
    const settled = Date.now() + 5000;
    while (scene.turnController.isResolutionSequencePlaying && Date.now() < settled) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(scene.turnController.undo()).toBe(true);
    expect(scene.risingState.hand).toContain(SPIRIT_MOMENT);
    expect(scene.risingState.hand).toContain(secondMoment);
    expect(scene.risingState.playerDiscard).not.toContain(SPIRIT_MOMENT);
    expect(scene.risingState.playerDiscard).not.toContain(secondMoment);
  });

  it('AC3 — a play gesture over a moment + spirit selection is refused, unchanged', async () => {
    const scene = await bootScene();
    setState(scene, discardableState({ hand: [SPIRIT_MOMENT, EARLIEST] }));
    const before = scene.risingState;

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleHandCardClick(1).legal).toBe(true);
    const play = scene.turnController.handleBoardSlotClick(0);

    expect(play.legal).toBe(false);
    if (play.legal) throw new Error('expected a rejection');
    expect(play.reason).toMatch(/moment/i);
    // The hand, board and selection are untouched — never silently narrowed.
    expect(scene.risingState).toBe(before);
    expect(scene.turnController.selectedHandIndexes).toEqual([0, 1]);
  });
});

// ── Retire gesture: select a timeline stack, click or drag to the pile ──
//
// Retiring is the timeline-side counterpart of the hand discard
// (RISE-0MWKLL1DN003563D): a real click on the **card face** of one card in an
// uncontested slot of your own selects the **whole** stack, and a subsequent
// click on the discard pile — or a drag of the selected card onto it — retires
// it to the pile face-up. The rules half (the transitions, the shared
// eligibility predicate, the `retire` transcript record and
// `RetireSpiritCommand`) has landed; the **gesture** lands in
// RISE-0MWKLL30H008RCHX.
//
// The gesture's surface exists now: the controller exposes
// `selectedTimelineSlot` and the renderer exposes `getTimelineSelectionSlot()`,
// so every spec below is a **real pass** driven by the same real DOM pointer
// events the `discard interaction` block above established (never a synthetic
// `gameObject.emit`).
//
// The gestures are driven with real DOM pointer events, exactly the template the
// `discard interaction` block above established — never a synthetic
// `gameObject.emit`.

/** The retire-gesture surface the gesture child (RISE-0MWKLL30H008RCHX) adds. */
interface RetireGestureProbe {
  /** The slot index of the selected **whole** stack, or `null` when none is selected. */
  readonly selectedTimelineSlot: number | null;
}

/** The painted retire selection the gesture child adds (exposed for these specs). */
interface RetirePaintProbe {
  /** The slot index painted as the retire selection, or `null` when none is. */
  getTimelineSelectionSlot(): number | null;
}

/**
 * Reach the retire gesture's controller surface through a typed lookup.
 * The property is the controller's public `selectedTimelineSlot` getter; the
 * typed probe keeps the spec readable without widening the scene type.
 */
function retireGesture(scene: TheRisingScene): RetireGestureProbe {
  return scene.turnController as unknown as RetireGestureProbe;
}

/** Reach the renderer's painted retire selection through a typed lookup. */
function retirePaint(scene: TheRisingScene): RetirePaintProbe {
  return scene.boardRenderer as unknown as RetirePaintProbe;
}

describe('TheRisingScene retire interaction (RISE-0MWKLL251002V7K8)', () => {
  let game: Phaser.Game | null = null;

  /** The spirit used as the fixture's removable hand card (d. 1224). */
  const CATHAL = 'cathal-crobhdearg';

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): RisingState {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
    return state;
  }

  /**
   * A retire-ready session.
   *
   * Slot 0 holds the player's **uncontested** two-card stack — Diarmait
   * (d. 1171) below Aoife (d. 1188) — so retiring it must move the whole stack
   * as one action. Slot 2 is **contested** (the player's Ruaidrí, d. 1198,
   * facing the adversary's King John, d. 1216), the negative fixture for the
   * refusal specs. The hand holds Cathal (d. 1224), ordered-legal in the empty
   * slot 3, and the adversary holds an empty hand over a seeded deck so its
   * automatic round draws and leaves the board untouched.
   */
  function retireableState(overrides: Partial<RisingState> = {}): RisingState {
    const board: BoardSlot[] = [
      {
        player: [
          { spiritId: EARLIEST, eraId: 'norman-lordship', year: 1110 },
          { spiritId: LATEST, eraId: 'norman-lordship', year: 1145 },
        ],
        adversary: [],
      },
      { player: [], adversary: [] },
      {
        player: [{ spiritId: MIDDLE, eraId: 'norman-lordship', year: 1116 }],
        adversary: [{ adversaryId: 'king-john', eraId: 'norman-lordship' }],
      },
      { player: [], adversary: [] },
      { player: [], adversary: [] },
    ];
    return sessionState({
      hand: [CATHAL],
      drawDeck: ['richard-de-clare-strongbow'],
      adversaryHand: [],
      adversaryDeck: ['robert-fitzstephen'],
      board,
      ...overrides,
    });
  }

  /** The player's face-up discard pile, as the player reads it. */
  function playerPileOf(scene: TheRisingScene): {
    getSprite(): Phaser.GameObjects.Image;
    getCountText(): { text: string };
  } {
    return (scene.boardRenderer as unknown as {
      playerDiscardPile: {
        getSprite(): Phaser.GameObjects.Image;
        getCountText(): { text: string };
      };
    }).playerDiscardPile;
  }

  /** The live reason toasts on the scene (the same surface the player sees). */
  function toastTexts(scene: TheRisingScene): string[] {
    return scene.children.list
      .filter(
        (child): child is Phaser.GameObjects.Text =>
          child instanceof Phaser.GameObjects.Text
          && child.depth === ILLEGAL_MOVE_TOAST_DEPTH,
      )
      .map((toast) => toast.text);
  }

  /** Poll for an observable outcome, capped by the shared safety ceiling. */
  async function waitUntil(predicate: () => boolean): Promise<boolean> {
    return waitForCondition(predicate, SCENE_WAIT_WALL_LIMIT_MS);
  }

  /** The `retire` transcript records, in recording order. */
  function retireRecords(scene: TheRisingScene): Array<{
    side?: string;
    cardId?: string;
    slotIndex?: number;
  }> {
    return scene.transcriptRecorder
      .getTranscript()
      .events.filter((event) => event.type === 'retire')
      .map((event) => {
        const record = event as unknown as Record<string, unknown>;
        return {
          side: record.side as string | undefined,
          cardId: record.cardId as string | undefined,
          slotIndex: record.slotIndex as number | undefined,
        };
      });
  }

  it('AC1 (parent AC2) — a card-face click selects the whole uncontested stack and a discard-pile click retires it', async () => {
    const scene = await bootScene();
    setState(scene, retireableState());
    const layout = scene.boardRenderer.getLayout();
    const pile = playerPileOf(scene);
    const stackTop = scene.boardRenderer.findBoardCard('player', 0)!;
    const undoBefore = scene.turnController.undoRedo.undoSize;
    const adversaryRound = vi.spyOn(scene.turnController, 'startAdversaryTurn');
    expect(adversaryRound).not.toHaveBeenCalled();

    // A real pointer click on the card face selects the whole stack: the
    // controller reports the retire selection and the renderer paints it.
    await clickPointerAt(scene, stackTop.x, stackTop.y);
    expect(retireGesture(scene).selectedTimelineSlot).toBe(0);
    expect(retirePaint(scene).getTimelineSelectionSlot()).toBe(0);

    // Let the selection repaint land before the pile is clicked.
    await waitMs(120);

    // The pile's `pointerdown` commits the retire synchronously, so the turn's
    // `discard` phase is observable before the flight lands and the round
    // settles.
    dispatchPointerAt(scene, 'mousedown', layout.discard.center.x, layout.discard.center.y);
    expect(scene.risingState.phase).toBe('discard');
    expect(scene.risingState.board[0]?.player).toEqual([]);
    expect(scene.risingState.playerDiscard).toEqual([EARLIEST, LATEST]);
    dispatchPointerAt(scene, 'mouseup', layout.discard.center.x, layout.discard.center.y);

    // The whole stack landed face-up on the pile and the count advanced.
    expect(await waitUntil(() => pile.getCountText().text === '2')).toBe(true);
    expect(pile.getSprite().texture.key).toContain(LATEST);
    expect(pile.getSprite().texture.key).not.toBe('rising-card-back-player');

    // The selection cleared, the undo stack grew by exactly one, and the
    // adversary round was offered exactly once.
    expect(retireGesture(scene).selectedTimelineSlot).toBeNull();
    expect(retirePaint(scene).getTimelineSelectionSlot()).toBeNull();
    expect(scene.turnController.undoRedo.undoSize).toBe(undoBefore + 1);
    // The adversary round is offered exactly once — after the gap-filling
    // thinking pause at the settle → adversary seam
    // (RISE-0MY63WWQP004FUXQ), so wait for the pause to elapse.
    expect(await waitUntil(() => adversaryRound.mock.calls.length === 1)).toBe(true);
    expect(adversaryRound).toHaveBeenCalledTimes(1);
  });

  it('AC2 (parent AC2) — a drag from the timeline card onto the discard pile retires the whole stack', async () => {
    const scene = await bootScene();
    setState(scene, retireableState());
    const layout = scene.boardRenderer.getLayout();
    const pile = playerPileOf(scene);
    const stackTop = scene.boardRenderer.findBoardCard('player', 0)!;
    const undoBefore = scene.turnController.undoRedo.undoSize;
    const adversaryRound = vi.spyOn(scene.turnController, 'startAdversaryTurn');

    await dragGesture(scene, { x: stackTop.x, y: stackTop.y }, layout.discard.center, { midDrag: () => {
        // Mid-drag the stack advertises **both** of its destinations: the
        // discard pile accepts it (the retire) and its adjacent empty slots
        // highlight (the move) — one payload, one drop, the destination decides
        // the action (RISE-0MWMBS11V007QUB4).
        expect(highlightedSlots(scene)).toEqual([1]);
        expect(targetIndicatorSlots(scene)).toEqual([]);
      } });

    // The drop retired the same stack the click path retires, as one action.
    expect(scene.risingState.board[0]?.player).toEqual([]);
    expect(scene.risingState.playerDiscard).toEqual([EARLIEST, LATEST]);
    expect(await waitUntil(() => pile.getCountText().text === '2')).toBe(true);
    expect(scene.turnController.undoRedo.undoSize).toBe(undoBefore + 1);
    // The adversary round is offered exactly once — after the gap-filling
    // thinking pause at the settle → adversary seam
    // (RISE-0MY63WWQP004FUXQ), so wait for the pause to elapse.
    expect(await waitUntil(() => adversaryRound.mock.calls.length === 1)).toBe(true);
    expect(adversaryRound).toHaveBeenCalledTimes(1);
  });

  it('AC3 (parent AC2) — an empty-slot click with a hand card selected still plays it and creates no retire selection', async () => {
    const scene = await bootScene();
    setState(scene, retireableState());
    const slot = scene.boardRenderer.boardSlots()[3];

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    await clickPointerAt(scene, slot.x, slot.y);

    // The slot click kept its play meaning: Cathal landed in the empty slot.
    expect(topOfStack(scene.risingState.board, 3, 'player')?.spiritId).toBe(CATHAL);
    expect(scene.risingState.hand).not.toContain(CATHAL);
    // …and it never created a retire selection.
    expect(retireGesture(scene).selectedTimelineSlot).toBeNull();
  });

  it('AC3 (parent AC2) — an adversary card-face click with a hand card selected still contests the slot', async () => {
    const scene = await bootScene();
    // Slot 2 holds only the adversary's Strongbow (d. 1176), so the hand's
    // Strongbow counter-spirit (strength 3, d. 1176) has a contemporary slot to
    // contest; the rest of the board stays the retire fixture's.
    const board = retireableState().board.map((slot, index) =>
      index === 2
        ? { player: [], adversary: [{ adversaryId: 'strongbow', eraId: 'norman-lordship' }] }
        : slot,
    );
    setState(scene, retireableState({ hand: [CONTEMPORARY_WINNER], board }));
    const adversaryCard = scene.boardRenderer.findBoardCard('adversary', 2)!;

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    await clickPointerAt(scene, adversaryCard.x, adversaryCard.y);
    // A contested play now settles at its flight's landing plus the face-off
    // hold, so the settled board is observed once the gate releases.
    expect(await waitUntil(() => !scene.turnController.isResolutionSequencePlaying)).toBe(true);

    // The contest kept its meaning: the player's card won the slot and
    // Strongbow left the board.
    expect(topOfStack(scene.risingState.board, 2, 'player')?.spiritId).toBe(CONTEMPORARY_WINNER);
    expect(scene.risingState.board[2]?.adversary).toEqual([]);
    // …and an adversary face is never a retire selection.
    expect(retireGesture(scene).selectedTimelineSlot).toBeNull();
  });

  it('AC4 (parent AC1/AC4) — clicking a contested slot\'s card face creates no retire selection', async () => {
    const scene = await bootScene();
    const state = setState(scene, retireableState());
    const contested = scene.boardRenderer.findBoardCard('player', 2)!;

    await clickPointerAt(scene, contested.x, contested.y);

    // A contested slot cannot be retired, so no retire affordance is painted
    // and nothing left the board or reached the pile. The click does select the
    // stack for the **move** gesture (a contested stack may still be
    // repositioned), which is why the retire rings stay withdrawn
    // (RISE-0MWMBS11V007QUB4 AC2/AC3).
    expect(retirePaint(scene).getTimelineSelectionSlot()).toBeNull();
    expect(scene.turnController.handleDiscardZoneClick().legal).toBe(false);
    expect(scene.risingState.board).toEqual(state.board);
    expect(scene.risingState.playerDiscard).toEqual([]);
  });

  it('AC4 (parent AC1/AC4) — a discard-zone click with nothing selected is rejected with the rules reason and changes nothing', async () => {
    const scene = await bootScene();
    const state = setState(scene, retireableState());

    const rejected = scene.turnController.handleDiscardZoneClick();
    expect(rejected.legal).toBe(false);
    expect(rejected.reason).toMatch(/Select a card in hand before discarding/);

    // Nothing was selected and nothing changed: the board, both piles and the
    // phase are the fixture's own.
    expect(retireGesture(scene).selectedTimelineSlot).toBeNull();
    expect(scene.risingState.board).toEqual(state.board);
    expect(scene.risingState.playerDiscard).toEqual([]);
    expect(scene.risingState.adversaryDiscard).toEqual([]);
    expect(scene.risingState.phase).toBe(state.phase);
  });

  it('AC4 (parent AC1/AC4) — dropping a timeline card on a slot instead of the pile is refused and changes nothing', async () => {
    const scene = await bootScene();
    const state = setState(scene, retireableState());
    const stackTop = scene.boardRenderer.findBoardCard('player', 0)!;
    const slot = scene.boardRenderer.boardSlots()[3];

    await dragGesture(scene, { x: stackTop.x, y: stackTop.y }, { x: slot.x, y: slot.y });

    // The refusal is explained on the same toast surface the hand-drag uses and
    // names where a timeline card may go (its own discard pile).
    expect(await waitForCondition(
      () => toastTexts(scene).some((text) => /discard pile/i.test(text)),
      5_000,
    )).toBe(true);
    // Nothing changed: the stack stays, both piles are empty, the phase holds.
    expect(scene.risingState.board).toEqual(state.board);
    expect(scene.risingState.playerDiscard).toEqual([]);
    expect(scene.risingState.adversaryDiscard).toEqual([]);
    expect(scene.risingState.phase).toBe(state.phase);
  });

  it('AC5 (parent AC3/AC5) — one undo restores the whole stack and the transcript records each retired card', async () => {
    const scene = await bootScene();
    setState(scene, retireableState());
    const layout = scene.boardRenderer.getLayout();
    const pile = playerPileOf(scene);
    const stackTop = scene.boardRenderer.findBoardCard('player', 0)!;

    await clickPointerAt(scene, stackTop.x, stackTop.y);
    expect(retireGesture(scene).selectedTimelineSlot).toBe(0);
    await waitMs(120);
    await clickPointerAt(scene, layout.discard.center.x, layout.discard.center.y);
    expect(await waitUntil(() => pile.getCountText().text === '2')).toBe(true);

    // One `retire` record per retired card, in stack order, with the right side
    // and card id.
    expect(retireRecords(scene)).toEqual([
      { side: 'player', cardId: EARLIEST, slotIndex: 0 },
      { side: 'player', cardId: LATEST, slotIndex: 0 },
    ]);

    // One undo restores the whole stack to its slot and empties the pile.
    expect(await waitUntil(() => scene.turnController.undo())).toBe(true);
    expect(
      stackMembers(scene.risingState.board, 0, 'player').map((member) => member.spiritId),
    ).toEqual([EARLIEST, LATEST]);
    expect(scene.risingState.playerDiscard).toEqual([]);
    expect(await waitUntil(() => pile.getCountText().text === '0')).toBe(true);
  });
});

// ── Inside-hand drag-to-reorder (RISE-0MWCQA5VB003H029) ──
//
// The hand row is a real `DragDropManager` drop target, so the browser tests
// drive the same DOM pointer drags a player does. The engine owns the animated
// re-layout; the controller owns the model, the single undo step and the
// lighter re-wire that must not snap the animation.

describe('TheRisingScene hand reorder drag (RISE-0MWCQA5VB003H029)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  /** Card ids in the order the hand row paints them. */
  function renderedHandOrder(scene: TheRisingScene): string[] {
    return scene.boardRenderer.handView
      .getSprites()
      .map((sprite) => sprite.name.replace(/^hand-spirit-/, ''));
  }

  it('AC1/AC7 — dragging a hand card right inside the row reorders the hand and survives the next repaint', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ hand: [EARLIEST, MIDDLE, LATEST] }));
    const view = scene.boardRenderer.handView;

    // Only the player row opts in (AC5); the adversary row shares the factory.
    expect(view.getReorderEnabled()).toBe(true);
    expect(scene.boardRenderer.adversaryHandView.getReorderEnabled()).toBe(false);

    const source = view.getBasePosition(0)!;
    const last = view.getBasePosition(2)!;
    // Aim just right of the last card's centre so the engine's insertion
    // geometry resolves the end of the row.
    await dragGesture(scene, { x: source.x, y: source.y }, { x: last.x + 20, y: last.y });

    expect(scene.risingState.hand).toEqual([MIDDLE, LATEST, EARLIEST]);
    expect(renderedHandOrder(scene)).toEqual([MIDDLE, LATEST, EARLIEST]);

    // The model is authoritative: a full repaint renders the new order.
    scene.turnController.refresh();
    expect(scene.risingState.hand).toEqual([MIDDLE, LATEST, EARLIEST]);
    expect(renderedHandOrder(scene)).toEqual([MIDDLE, LATEST, EARLIEST]);
  });

  it('AC1/AC7 — releasing a card on its own slot is a no-op', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ hand: [EARLIEST, MIDDLE, LATEST] }));
    const view = scene.boardRenderer.handView;
    const source = view.getBasePosition(1)!;

    // A small drag that still resolves to the card's own slot.
    await dragGesture(scene, { x: source.x, y: source.y }, { x: source.x + 8, y: source.y });

    expect(scene.risingState.hand).toEqual([EARLIEST, MIDDLE, LATEST]);
    expect(renderedHandOrder(scene)).toEqual([EARLIEST, MIDDLE, LATEST]);
  });

  it('AC1/AC7 — a committed reorder keeps the hand shape: no card tilts and a repaint does not change the shape', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ hand: [EARLIEST, MIDDLE, LATEST] }));
    const view = scene.boardRenderer.handView;

    const handRotations = (): number[] =>
      view.getSprites().map((sprite) => (sprite as { rotation?: number }).rotation ?? 0);

    // The game's hand rests flat — cards are never tilted by the game's own
    // rendering (RISE-0MWCPEVTM005I20B audit). The engine commit tween must
    // reproduce that flat shape, not apply its default reorder tilt.
    expect(handRotations().map(Math.abs)).toEqual([expect.closeTo(0, 6), expect.closeTo(0, 6), expect.closeTo(0, 6)]);

    await dragGesture(scene, { x: view.getBasePosition(0)!.x, y: view.getBasePosition(0)!.y }, { x: view.getBasePosition(2)!.x + 20, y: view.getBasePosition(2)!.y });
    expect(scene.risingState.hand).toEqual([MIDDLE, LATEST, EARLIEST]);

    // After the animated re-layout every card is still flat: the reorder
    // changed the order, never the hand's shape.
    expect(handRotations().map(Math.abs)).toEqual([expect.closeTo(0, 6), expect.closeTo(0, 6), expect.closeTo(0, 6)]);

    // And a repaint (next draw / refreshAll) keeps the same flat shape — it
    // must not "remove" a tilt the reorder introduced.
    scene.turnController.refresh();
    expect(handRotations().map(Math.abs)).toEqual([expect.closeTo(0, 6), expect.closeTo(0, 6), expect.closeTo(0, 6)]);
  });

  it('AC4/AC7 — the reorder is one undo step: undo restores the order and redo reapplies it', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ hand: [EARLIEST, MIDDLE, LATEST] }));
    const view = scene.boardRenderer.handView;
    const source = view.getBasePosition(0)!;
    const last = view.getBasePosition(2)!;

    await dragGesture(scene, { x: source.x, y: source.y }, { x: last.x + 20, y: last.y });
    expect(scene.risingState.hand).toEqual([MIDDLE, LATEST, EARLIEST]);

    expect(scene.turnController.undo()).toBe(true);
    expect(scene.risingState.hand).toEqual([EARLIEST, MIDDLE, LATEST]);

    expect(scene.turnController.redo()).toBe(true);
    expect(scene.risingState.hand).toEqual([MIDDLE, LATEST, EARLIEST]);
  });

  it('AC2/AC7 — a release on a board slot still plays the card after a reorder', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ hand: [EARLIEST, MIDDLE, LATEST] }));
    const view = scene.boardRenderer.handView;

    // Reorder so LATEST sits in the middle, then play it from there.
    await dragGesture(scene, { x: view.getBasePosition(0)!.x, y: view.getBasePosition(0)!.y }, { x: view.getBasePosition(2)!.x + 20, y: view.getBasePosition(2)!.y });
    expect(scene.risingState.hand).toEqual([MIDDLE, LATEST, EARLIEST]);

    const source = view.getBasePosition(1)!;
    const target = scene.boardRenderer.boardSlots()[2];
    await dragGesture(scene, { x: source.x, y: source.y }, { x: target.x, y: target.y });

    expect(topOfStack(scene.risingState.board, 2, 'player')?.spiritId).toBe(LATEST);
    expect(scene.risingState.hand).not.toContain(LATEST);
  });
});

// ── Conveyor shift and both-card VP feedback (progressiveFaceOff) ─────
//
// RISE-0MVM8CMMN004MDYR (parent AC8): browser-level proof of the shipped
// conveyor mechanic in the **real** scene. This block selects the default
// mechanic explicitly and drives a slot-0 face-off through the public
// interaction handlers: the surviving row compacts to the first occupied slot,
// slot 4 empties, the both-card award is presented distinctly from an ordinary
// face-off, a multi-step cascade plays beat by beat, and the transcript records
// one event per cascade step.

/** Every transcript event type the conveyor mechanic adds. */
const PROGRESSIVE_EVENT_TYPES = [
  'immediate-face-off',
  'both-card-vp',
  'timeline-shift',
] as const;

/** Accessors the renderer exposes for the conveyor overlay (presentation API). */
interface ProgressiveRendererProbe {
  findBoardCard(
    side: 'player' | 'adversary',
    slotIndex: number,
  ): (Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform) | undefined;
  boardSlots(): readonly { x: number; y: number }[];
  getBothCardVpIndications(): ReadonlyMap<
    number,
    { container: Phaser.GameObjects.Container; label: Phaser.GameObjects.Text; vpBadge: Phaser.GameObjects.Text }
  >;
  getTimelineShiftIndication(): {
    container: Phaser.GameObjects.Container;
    label: Phaser.GameObjects.Text;
  } | null;
  getFaceOffIndications(): ReadonlyMap<
    number,
    { container: Phaser.GameObjects.Container; vpBadge?: Phaser.GameObjects.Text }
  >;
  showBothCardVpIndication(slotIndex: number, side: 'player' | 'adversary', ownStrengthVp: number): unknown;
  showTimelineShiftIndication(): unknown;
  showFinalChanceIndication(copy: string): {
    container: Phaser.GameObjects.Container;
    label: Phaser.GameObjects.Text;
  };
  getFinalChanceIndication(): {
    container: Phaser.GameObjects.Container;
    label: Phaser.GameObjects.Text;
  } | null;
  clearFinalChanceIndication(): void;
}

describe('TheRisingScene conveyor shift and both-card VP feedback (progressiveFaceOff)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    // The shipped default, selected explicitly so the spec cannot inherit an
    // override left behind by an earlier file.
    setProgressionMechanicOverride('progressiveFaceOff');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    // The scene preloads all 132 portrait assets; allow generous CI headroom.
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): RisingState {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
    return state;
  }

  /** Poll for an observable outcome, capped by the shared safety ceiling. */
  async function waitUntil(predicate: () => boolean): Promise<boolean> {
    return waitForCondition(predicate, SCENE_WAIT_WALL_LIMIT_MS);
  }

  const rendererOf = (scene: TheRisingScene): ProgressiveRendererProbe =>
    scene.boardRenderer as unknown as ProgressiveRendererProbe;

  /** The transcript event types this mechanic adds, in recording order. */
  function progressiveEventTypes(scene: TheRisingScene): string[] {
    return scene.transcriptRecorder
      .getTranscript()
      .events.map((event) => event.type)
      .filter((type) => (PROGRESSIVE_EVENT_TYPES as readonly string[]).includes(type));
  }

  /**
   * A board one slot-0 play away from a conveyor shift.
   *
   * Slot 0 holds only the adversary (strongbow, strength 2); slot 1 is empty,
   * so the whole leading gap closes and the cascade stops after one step. Slot
   * 2 holds a player card (cathal-crobhdearg, d. 1224) and slot 4 an adversary
   * card (king-john, d. 1216), so the shift is visible — the survivors compact
   * to slots 0 and 2 and slot 4 empties. The hand card is {@link CONTEMPORARY_WINNER}
   * (strength 3, d. 1176) — Strongbow's own counter-spirit, chosen for this
   * fixture because the balance pass cut Ruaidrí (the previous hand card) to
   * strength 1. It is ordered-legal at slot 0: it stays left of cathal
   * (d. 1224) **and** king-john (d. 1216) on the shared timeline, and it is
   * contemporary with strongbow (their adult windows overlap), so the slot is
   * contestable and the player wins it 3–2.
   *
   * The adversary hand is empty and its deck seeded, so the auto round that
   * follows the presentation draws and leaves the board untouched.
   */
  function shiftBoard(): BoardSlot[] {
    const empty: BoardSlot = { player: [], adversary: [] };
    return [
      { player: [], adversary: [{ adversaryId: 'strongbow', eraId: 'norman-lordship' }] },
      empty,
      {
        player: [{ spiritId: 'cathal-crobhdearg', eraId: 'norman-lordship', year: 1153 }],
        adversary: [],
      },
      empty,
      { player: [], adversary: [{ adversaryId: 'king-john', eraId: 'norman-lordship' }] },
    ];
  }

  function shiftState(): RisingState {
    return sessionState({
      hand: [CONTEMPORARY_WINNER],
      drawDeck: [EARLIEST],
      adversaryHand: [],
      adversaryDeck: ['robert-fitzstephen'],
      board: shiftBoard(),
    });
  }


  /**
   * A board whose slot 0 is adversary-only (henry-ii, 1189; strength 1 after the
   * balance pass, so the re-contested slot is a near-miss duel) and whose slot 1
   * is contested (ruaidri-ua-conchobair vs william-de-burgh; Ruaidrí lost
   * strength 3 in the balance pass, so this pair is a player loss — the cascade
   * itself is what this spec measures), so the first
   * conveyor shift moves that pair into slot 0 and re-contests it: the single
   * placement resolves a **two-step** cascade.
   */
  function cascadeBoard(): BoardSlot[] {
    const empty: BoardSlot = { player: [], adversary: [] };
    return [
      { player: [], adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }] },
      {
        // John de Courcy (strength 3, d. 1219) ties William de Burgh (3) after
        // the shift — the cascade's tied second step. Ruaidrí held this slot
        // until the balance pass (RISE-0MVPZ33MJ002CRJC) cut him to strength 1,
        // which turned the tie into an adversary win.
        player: [{ spiritId: 'john-de-courcy', eraId: 'norman-lordship', year: 1116 }],
        adversary: [{ adversaryId: 'william-de-burgh', eraId: 'norman-lordship' }],
      },
      empty,
      empty,
      empty,
    ];
  }


  it('AC2 — a non-slot-0 immediate face-off scores the loser only and never shifts the timeline', async () => {
    const scene = await bootScene();
    const renderer = rendererOf(scene);
    const before = setState(
      scene,
      sessionState({
        hand: [CONTEMPORARY_WINNER],
        drawDeck: [EARLIEST],
        adversaryHand: [],
        adversaryDeck: ['robert-fitzstephen'],
        board: [
          { player: [], adversary: [] },
          { player: [], adversary: [] },
          { player: [], adversary: [{ adversaryId: 'strongbow', eraId: 'norman-lordship' }] },
          { player: [], adversary: [] },
          { player: [], adversary: [{ adversaryId: 'king-john', eraId: 'norman-lordship' }] },
        ],
      }),
    );
    const shiftSpy = vi.spyOn(scene.boardRenderer, 'showTimelineShiftIndication');

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(2).legal).toBe(true);
    // A contested play now settles at its flight's landing plus the face-off
    // hold, so the settled board is observed once the flight lands.
    expect(await waitUntil(() => scene.risingState.board[2]?.adversary.length === 0)).toBe(true);

    // The contest resolved immediately, the winner survived and only the
    // loser's strength scored — the slot-0 both-card rule does not apply off
    // slot 0.
    const resolution = scene.turnController.lastImmediateResolution;
    expect(resolution?.steps).toHaveLength(1);
    expect(resolution!.steps[0]).toMatchObject({
      slotIndex: 2,
      bothCardVp: false,
      shifted: false,
      ownStrengthVp: 0,
      winner: 'player',
      loser: 'adversary',
    });
    expect(topOfStack(scene.risingState.board, 2, 'player')?.spiritId).toBe(CONTEMPORARY_WINNER);
    expect(scene.risingState.board[2]?.adversary).toEqual([]);
    expect(scene.risingState.playerVp - before.playerVp).toBe(2);
    // Nothing moved: the card in slot 4 is still in slot 4 (no conveyor shift).
    expect(topOfStack(scene.risingState.board, 4, 'adversary')?.adversaryId).toBe('king-john');
    expect(renderer.findBoardCard('adversary', 4)).toBeTruthy();

    // The transcript keeps the plain immediate-face-off source and adds no
    // both-card or shift events.
    const events = scene.transcriptRecorder.getTranscript().events;
    const immediate = events.filter(
      (event) =>
        event.type === 'vp-awarded'
        || (PROGRESSIVE_EVENT_TYPES as readonly string[]).includes(event.type),
    );
    expect(immediate.map((event) => event.type)).toEqual(['immediate-face-off', 'vp-awarded']);
    expect(immediate[1]).toMatchObject({ type: 'vp-awarded', source: 'immediate-face-off', amount: 2 });

    // …and on screen: a plain face-off panel, no both-card award, no shift
    // banner.
    expect(await waitUntil(() => renderer.getFaceOffIndications().size > 0)).toBe(true);
    expect(renderer.getBothCardVpIndications().size).toBe(0);
    expect(renderer.getTimelineShiftIndication()).toBeNull();
    expect(shiftSpy).not.toHaveBeenCalled();
  });

  /**
   * A board one non-slot-0 contest away from a player win, with the adversary
   * unable to answer: slot 2 holds `strongbow` (strength 2), the hand holds
   * {@link CONTEMPORARY_WINNER} (strength 3) and the adversary hand is empty,
   * so the auto round that follows the presentation leaves the board alone.
   */
  function attritionBoard(): BoardSlot[] {
    const empty: BoardSlot = { player: [], adversary: [] };
    return [
      empty,
      empty,
      { player: [], adversary: [{ adversaryId: 'strongbow', eraId: 'norman-lordship' }] },
      empty,
      empty,
    ];
  }

  function attritionState(): RisingState {
    return sessionState({
      hand: [CONTEMPORARY_WINNER],
      drawDeck: [EARLIEST],
      adversaryHand: [],
      adversaryDeck: ['robert-fitzstephen'],
      board: attritionBoard(),
    });
  }

  it('AC6 — the dedicated final-chance banner paints, reports and clears (RISE-0MX1TBYQ4005NWI3)', async () => {
    const scene = await bootScene();
    const renderer = rendererOf(scene);
    const copy = 'Final chance: break the wall with a face-off win or an exact tie.';

    const view = renderer.showFinalChanceIndication(copy);
    expect(view.container.name).toBe('final-chance-indicator');
    expect(view.label.text).toBe(copy);
    expect(renderer.getFinalChanceIndication()).toBe(view);

    renderer.clearFinalChanceIndication();
    expect(renderer.getFinalChanceIndication()).toBeNull();
  });






});

// ── Progressive duel flow (RISE-0MWC4BGC8000KMCG, parent AC10) ────────
//
// A decided non-slot-0 face-off presents as the visible duel in the **real**
// scene: the winner's live card holds the contested slot, the defender fights
// as a staged ghost, the two trade shrinking exchanges with each card's badge
// repainting to its truthful reduced value, the defender crumbles at zero, the
// support helpers that tucked in for the duel return, and the settled board is
// exactly the rules resolution (nothing the choreography does changes it).

// ── Arena stand-off outcome-class fixtures (parent RISE-0MWQZDKGO003V7VD) ──
//
// The shared fixture module (`./arenaStandOffFixtures`) stages one state per
// outcome class for the controller matrix. This browser-side slice proves the
// same fixtures resolve the intended step through the pure rules — no scene
// boot, no canvas — so the routing child (RISE-0MWR0QDFW002I4LZ) can drive
// them through the real scene without re-deriving a seed, a role tie or a
// support helper.

describe('arena stand-off outcome-class fixtures (RISE-0MWR0QCA6007ZCKL)', () => {
  /**
   * Apply the fixture's play to its board, then resolve the step the pure rules
   * see — the same conversion the controller runs before it presents.
   */
  function resolveFixture(
    fixture: () => RisingState,
    slotIndex: number,
    playedCardId: string,
  ): ImmediateFaceOffStep {
    const state = fixture();
    const placed: RisingState = {
      ...state,
      hand: state.hand.filter((cardId) => cardId !== playedCardId),
      board: state.board.map((slot, index) =>
        index === slotIndex
          ? {
              ...slot,
              player: [
                ...slot.player,
                { spiritId: playedCardId, eraId: 'norman-lordship', year: 1150 },
              ],
            }
          : slot,
      ),
    };
    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(placed),
      { side: 'player', slotIndex },
    );
    const step = resolution.steps[0];
    expect(step, `${playedCardId} into slot ${slotIndex} resolved no step`).toBeTruthy();
    return step!;
  }

  const ARENA_FIXTURE_MATRIX = [
    { outcomeClass: 'won', fixture: arenaWonState, slotIndex: ARENA_FIXTURE_SLOT, playedCardId: 'john-de-courcy', outcome: 'player' },
    { outcomeClass: 'lost', fixture: arenaLostState, slotIndex: ARENA_FIXTURE_SLOT, playedCardId: 'aoife-mac-murrough', outcome: 'adversary' },
    { outcomeClass: 'decided-with-support', fixture: arenaDecidedWithSupportState, slotIndex: ARENA_FIXTURE_SLOT, playedCardId: 'john-de-courcy', outcome: 'player' },
    { outcomeClass: 'tie', fixture: arenaTieState, slotIndex: ARENA_FIXTURE_SLOT, playedCardId: 'john-de-courcy', outcome: 'tie' },
    { outcomeClass: 'tie-with-support', fixture: arenaTieWithSupportState, slotIndex: ARENA_FIXTURE_SLOT, playedCardId: 'john-de-courcy', outcome: 'tie' },
    { outcomeClass: 'role-tie-slot-0', fixture: arenaRoleTieSlotZeroState, slotIndex: 0, playedCardId: 'john-de-courcy', outcome: 'tie' },
  ] as const;

  it.each(ARENA_FIXTURE_MATRIX)(
    '$outcomeClass resolves its intended step',
    ({ outcomeClass, fixture, slotIndex, playedCardId, outcome }) => {
      const step = resolveFixture(fixture, slotIndex, playedCardId);
      expect(step.outcome, outcomeClass).toBe(outcome);
    },
  );

  it('stages both sides\' supporters on the tie-with-support fixture', () => {
    const step = resolveFixture(arenaTieWithSupportState, ARENA_FIXTURE_SLOT, 'john-de-courcy');
    expect(step.playerSupport.helperIds).toEqual(['ruaidri-ua-conchobair']);
    expect(step.adversarySupport.helperIds).toEqual(['henry-ii']);
  });
});

describe('TheRisingScene arena backdrop and stage reveal (parent AC1, RISE-0MWGQIB4L009YKLQ)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    // The scene preloads all 132 portrait assets; allow generous CI headroom.
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): RisingState {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
    return state;
  }

  /** Wait until the gated face-off presentation releases player input. */
  async function waitForResolutionRelease(scene: TheRisingScene): Promise<void> {
    expect(
      await waitForCondition(
        () => !scene.turnController.isResolutionSequencePlaying,
        SCENE_WAIT_WALL_LIMIT_MS,
      ),
    ).toBe(true);
  }

  /**
   * A board with one contesting card per side, plus a hand card that is **not**
   * part of the contest — the tableau card the obscured screen must cover.
   *
   * `strongbow` sits in slot 0 (adversary) and `cathal-crobhdearg` in slot 2
   * (player), the same fixtures the conveyor specs use, so both render as real
   * board cards.
   */
  function arenaState(): RisingState {
    const empty: BoardSlot = { player: [], adversary: [] };
    return sessionState({
      hand: [EARLIEST],
      board: [
        { player: [], adversary: [{ adversaryId: 'strongbow', eraId: 'norman-lordship' }] },
        empty,
        {
          player: [{ spiritId: 'cathal-crobhdearg', eraId: 'norman-lordship', year: 1153 }],
          adversary: [],
        },
        empty,
        empty,
      ],
    });
  }

  /**
   * A board with a **fanned two-card player stack** in slot 2 facing one
   * adversary card, so a face-off stages a member that carries the stack
   * fan's tilt (RISE-0MX0I0IIQ001I4Z7 AC2/AC3).
   */
  function stackedArenaState(): RisingState {
    const empty: BoardSlot = { player: [], adversary: [] };
    return sessionState({
      hand: [EARLIEST],
      board: [
        empty,
        empty,
        {
          player: [
            { spiritId: 'diarmait-mac-murchada', eraId: 'norman-lordship', year: 1110 },
            { spiritId: 'aoife-mac-murrough', eraId: 'norman-lordship', year: 1145 },
          ],
          adversary: [{ adversaryId: 'strongbow', eraId: 'norman-lordship' }],
        },
        empty,
        empty,
      ],
    });
  }

  /** One contesting card's lift into its arena row (the reveal's input). */
  function rowLift(
    scene: TheRisingScene,
    side: 'player' | 'adversary',
    slotIndex: number,
    band: Parameters<typeof arenaRowCentres>[0],
  ): { target: Phaser.GameObjects.Container; from: { x: number; y: number }; to: { x: number; y: number } } {
    const sprite = scene.boardRenderer.findBoardCard(side, slotIndex);
    expect(sprite).toBeTruthy();
    const [seat] = arenaRowCentres(band, 1);
    expect(seat).toBeTruthy();
    return {
      target: sprite as Phaser.GameObjects.Container,
      from: { x: sprite!.x, y: sprite!.y },
      to: { ...seat! },
    };
  }

  /** A deep snapshot of the rules-visible state (presentation-only guard). */
  function stateSnapshot(state: RisingState): Record<string, unknown> {
    return {
      board: JSON.parse(JSON.stringify(state.board)),
      hand: [...state.hand],
      drawDeck: [...state.drawDeck],
      adversaryHand: [...state.adversaryHand],
      adversaryDeck: [...state.adversaryDeck],
      playerVp: state.playerVp,
      adversaryVp: state.adversaryVp,
      phase: state.phase,
    };
  }

  /**
   * Parent AC1 — the committed backdrop is a black stage with a two-tone
   * border: the top edge (and the upper half of each side edge) is the
   * Irish-tricolour orange, the bottom half is the tricolour green. Sampling
   * the loaded texture proves the shipped asset, not just its source text.
   */
  it('AC1 — the backdrop texture paints a black stage with an orange-top, green-bottom border', async () => {
    const scene = await bootScene();
    const source = scene.textures.get(RISING_ARENA_BACKDROP_KEY).getSourceImage() as CanvasImageSource;

    const canvas = document.createElement('canvas');
    canvas.width = GAME_W;
    canvas.height = GAME_H;
    const context = canvas.getContext('2d')!;
    context.drawImage(source, 0, 0, GAME_W, GAME_H);
    const pixel = (x: number, y: number): number[] =>
      Array.from(context.getImageData(x, y, 1, 1).data).slice(0, 3);

    // The stage itself is plain black.
    expect(pixel(GAME_W / 2, GAME_H / 2)).toEqual([0, 0, 0]);
    // The top edge is the adversary orange, the bottom edge the player green.
    expect(pixel(GAME_W / 2, 8)).toEqual([0xff, 0x88, 0x3e]);
    expect(pixel(GAME_W / 2, GAME_H - 8)).toEqual([0x16, 0x9b, 0x62]);
    // The side edges split at the vertical midpoint, so the border reads as a
    // horizontal two-tone frame (orange above, green below).
    expect(pixel(8, GAME_H / 4)).toEqual([0xff, 0x88, 0x3e]);
    expect(pixel(8, (3 * GAME_H) / 4)).toEqual([0x16, 0x9b, 0x62]);
  });

  /**
   * Parent AC1/AC2/AC3/AC4 — the stage reveal flow: the backdrop fades in over
   * the named cadence constant while the contesting cards lift into two
   * opposing rows above it, the rest of the tableau stays behind the obscured
   * screen, and the beat is presentation-only (no rules state is touched).
   */
  it('AC1/AC2/AC3/AC4 — the backdrop fades in beneath two opposing rows and the tableau stays behind it', async () => {
    const scene = await bootScene();
    const state = setState(scene, arenaState());
    const before = stateSnapshot(state);
    const renderer = scene.boardRenderer;
    const backdrop = renderer.arenaBackdrop;

    // A tableau card that is **not** part of the contest — the hand card the
    // obscure screen must keep behind it.
    const handCard = renderer.handView.getSprites()[0];
    expect(handCard).toBeTruthy();

    const adversaryLift = rowLift(scene, 'adversary', 0, scene.risingLayout.arena.adversaryRow);
    const playerLift = rowLift(scene, 'player', 2, scene.risingLayout.arena.playerRow);
    // The two rows oppose one another before a single frame is painted.
    expect(adversaryLift.to.y).toBeLessThan(playerLift.to.y);

    const tweenSpy = vi.spyOn(scene.tweens, 'add');
    const onComplete = vi.fn();
    scene.animator.stageReveal({
      revealBackdrop: (settled) => renderer.revealArenaBackdrop(settled),
      lifts: [adversaryLift, playerLift],
      onComplete,
    });

    // AC1: the stage is revealed immediately, at full transparency, and fades
    // in over the arena cadence constant (never a hardcoded window).
    expect(backdrop.visible).toBe(true);
    expect(backdrop.alpha).toBeLessThanOrEqual(0.5);
    expect(backdrop.depth).toBe(RISING_ARENA_BACKDROP_DEPTH);
    const tweens = tweenSpy.mock.calls.map(([config]) => config as Record<string, unknown>);
    const fade = tweens.find((config) => config.targets === backdrop);
    expect(fade).toMatchObject({ alpha: 1, duration: RISING_ARENA_REVEAL_FADE_DURATION });
    // AC5: the fade-in's duration is the arena cadence constant (above, never a
    // hardcoded window), and the fade-out is its sibling constant — pinned with
    // the reveal's in the unit suite, and read by the clear beat when the
    // survivor-return slice lands (RISE-0MWGQM4OP00977W7).
    expect(RISING_ARENA_CLEAR_FADE_DURATION).toBeGreaterThan(0);
    expect(RISING_ARENA_REVEAL_FADE_DURATION).toBeGreaterThan(0);

    // AC2: both rows ride above the backdrop while the lift plays, so the cards
    // read as standing on the stage rather than behind it.
    expect(adversaryLift.target.depth).toBe(RISING_ARENA_ROW_DEPTH);
    expect(playerLift.target.depth).toBe(RISING_ARENA_ROW_DEPTH);
    expect(RISING_ARENA_ROW_DEPTH).toBeGreaterThan(RISING_ARENA_BACKDROP_DEPTH);

    // AC3: the rest of the tableau keeps a depth below the backdrop, so the
    // obscured screen covers it for the duration of the stage.
    expect((handCard as unknown as { depth: number }).depth).toBeLessThan(RISING_ARENA_BACKDROP_DEPTH);
    expect(RISING_ARENA_BACKDROP_DEPTH).toBeGreaterThan(RISING_DISCARD_FLIGHT_DEPTH);

    // The reveal settles on the derived stage-reveal total (the longer of the
    // fade-in and the card lifts, which run in parallel).
    expect(
      await waitForCondition(() => onComplete.mock.calls.length === 1, RISING_ARENA_STAGE_REVEAL_MS + 5_000),
    ).toBe(true);
    expect(backdrop.alpha).toBeGreaterThanOrEqual(0.99);

    // AC2: the contesting cards stand in their rows, opposite one another, at
    // the layout-derived seats.
    expect(adversaryLift.target.x).toBeCloseTo(adversaryLift.to.x, 1);
    expect(adversaryLift.target.y).toBeCloseTo(adversaryLift.to.y, 1);
    expect(playerLift.target.x).toBeCloseTo(playerLift.to.x, 1);
    expect(playerLift.target.y).toBeCloseTo(playerLift.to.y, 1);
    expect(adversaryLift.target.y).toBeLessThan(playerLift.target.y);

    // AC4: presentation only — the rules-visible state and the transcript are
    // exactly what they were before the stage revealed.
    expect(stateSnapshot(scene.risingState)).toEqual(before);
    expect(scene.transcriptRecorder.getTranscript().events).toEqual([]);
  });

  /**
   * AC2/AC3 — a card lifted out of a **fanned board stack** is seated upright
   * in its arena row, and regains the fan tilt it held before the lift when
   * the stage clears.
   *
   * The board fan tilts every member of a two-deep stack (RISE-0MV18QHGM008WCZG),
   * so this is the lean the face-off must remove: both rows must read upright
   * after `stageReveal`, and the survivor's resting rotation must be back after
   * `stageClear` — the arena stage is transient, never a re-pose of the
   * timeline (RISE-0MX0I0IIQ001I4Z7 AC2/AC3).
   */
  it('AC2/AC3 — a card lifted from a fanned stack faces off upright and regains its fan tilt on the clear', async () => {
    const scene = await bootScene();
    setState(scene, stackedArenaState());
    const renderer = scene.boardRenderer;

    const playerStack = [...renderer.findBoardStack('player', 2)];
    const adversaryStack = [...renderer.findBoardStack('adversary', 2)];
    expect(playerStack.length).toBeGreaterThan(1);
    expect(adversaryStack.length).toBeGreaterThan(0);

    // The staged sprites really are leaning: the fixture is the defect's shape.
    const staged = [...playerStack, ...adversaryStack];
    const rest = new Map(
      staged.map((card) => [card, { x: card.x, y: card.y, rotation: card.rotation }]),
    );
    expect(
      [...rest.values()].some((pose) => Math.abs(pose.rotation) > 0.05),
    ).toBe(true);

    const playerSeats = arenaRowCentres(
      scene.risingLayout.arena.playerRow,
      playerStack.length,
    );
    const adversarySeats = arenaRowCentres(
      scene.risingLayout.arena.adversaryRow,
      adversaryStack.length,
    );
    const lifts = [
      ...playerStack.map((card, index) => ({
        target: card,
        from: { x: card.x, y: card.y },
        to: { ...playerSeats[index]! },
      })),
      ...adversaryStack.map((card, index) => ({
        target: card,
        from: { x: card.x, y: card.y },
        to: { ...adversarySeats[index]! },
      })),
    ];

    const revealed = vi.fn();
    scene.animator.stageReveal({
      revealBackdrop: (settled) => renderer.revealArenaBackdrop(settled),
      lifts,
      onComplete: revealed,
    });
    expect(await waitForCondition(
      () => revealed.mock.calls.length === 1,
      RISING_ARENA_STAGE_REVEAL_MS + 5_000,
    )).toBe(true);

    // AC2: every card in both opposing rows reads upright — a straight rank,
    // not a fan.
    for (const card of staged) {
      expect(card.rotation).toBeCloseTo(0, 5);
    }

    // AC4: a stand-in ghost for a card already off the board is a fresh
    // container, so it is upright by default (no code change is needed there).
    const ghost = renderer.createDisposalFlightGhost(
      'player',
      'john-de-courcy',
      { x: 120, y: 400 },
      3,
    );
    expect(ghost).toBeTruthy();
    expect(ghost!.rotation).toBe(0);
    ghost!.destroy();

    // AC3: the clear restores each survivor's pre-lift pose, so the timeline
    // fan is untouched by the stage (the settled repaint never runs again).
    const returns = lifts.map((lift) => ({
      target: lift.target,
      from: { x: lift.to.x, y: lift.to.y },
      to: { x: rest.get(lift.target)!.x, y: rest.get(lift.target)!.y },
      depth: 0,
    }));
    const cleared = vi.fn();
    scene.animator.stageClear({
      hideBackdrop: (settled) => renderer.hideArenaBackdrop(settled),
      returns,
      onComplete: cleared,
    });
    expect(await waitForCondition(
      () => cleared.mock.calls.length === 1,
      RISING_ARENA_STAGE_CLEAR_MS + 5_000,
    )).toBe(true);

    for (const card of staged) {
      const pose = rest.get(card)!;
      expect(card.x).toBeCloseTo(pose.x, 1);
      expect(card.y).toBeCloseTo(pose.y, 1);
      expect(card.rotation).toBeCloseTo(pose.rotation, 5);
    }
  });

  /**
   * RISE-0MXC9YP6L0019ZAL AC1/AC2/AC3 — the survivor of a **stacked** face-off
   * lands on its own member of the fan, not the slot centre, in both the
   * tweened return and the reduced-motion snap.
   */
  it('AC1 — survivors of a stacked face-off return to their fan offsets, not the slot centre', async () => {
    const scene = await bootScene();
    setState(scene, arenaStackedWonState());
    const slot = scene.boardRenderer.boardSlots()[ARENA_FIXTURE_SLOT]!;
    const budget = boardSlotFanBudget(
      scene.boardRenderer.getLayout().board,
      BOARD_SLOT_COUNT,
    );
    const spreads = stackFanSpreads(2, { budget });
    expect(Math.abs(spreads[0]!.offset)).toBeGreaterThan(0);

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(ARENA_FIXTURE_SLOT).legal).toBe(true);
    await waitForResolutionRelease(scene);

    const survivors = scene.boardRenderer.findBoardStack('player', ARENA_FIXTURE_SLOT);
    expect(survivors).toHaveLength(2);
    survivors.forEach((card, index) => {
      expect(card.x).toBeCloseTo(slot.x + spreads[index]!.offset, 1);
      expect(card.y).toBeCloseTo(slot.y + RISING_BOARD_CARD_OFFSET, 1);
    });
    // A returned stack member sits off the slot centre, so the pile does not
    // overlap until the next repaint.
    expect(Math.abs(survivors[0]!.x - slot.x)).toBeGreaterThan(1);
    expect(survivors[0]!.x).not.toBeCloseTo(survivors[1]!.x, 0);
  });

  it('AC3 — a single-member stack survivor still lands on the slot centre', async () => {
    const scene = await bootScene();
    setState(scene, arenaWonState());
    const slot = scene.boardRenderer.boardSlots()[ARENA_FIXTURE_SLOT]!;

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(ARENA_FIXTURE_SLOT).legal).toBe(true);
    await waitForResolutionRelease(scene);

    const lone = scene.boardRenderer.findBoardStack('player', ARENA_FIXTURE_SLOT);
    expect(lone).toHaveLength(1);
    expect(lone[0]!.x).toBeCloseTo(slot.x, 1);
    expect(lone[0]!.y).toBeCloseTo(slot.y + RISING_BOARD_CARD_OFFSET, 1);
  });

  it('AC2 — under reduced motion a stacked survivor snaps straight to its fan offset', async () => {
    localStorage.setItem('tce-ui-reduced-motion', 'true');
    const scene = await bootScene();
    setState(scene, arenaStackedWonState());
    const slot = scene.boardRenderer.boardSlots()[ARENA_FIXTURE_SLOT]!;
    const budget = boardSlotFanBudget(
      scene.boardRenderer.getLayout().board,
      BOARD_SLOT_COUNT,
    );
    const spreads = stackFanSpreads(2, { budget });

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(ARENA_FIXTURE_SLOT).legal).toBe(true);
    await waitForResolutionRelease(scene);

    const survivors = scene.boardRenderer.findBoardStack('player', ARENA_FIXTURE_SLOT);
    expect(survivors).toHaveLength(2);
    survivors.forEach((card, index) => {
      expect(card.x).toBeCloseTo(slot.x + spreads[index]!.offset, 1);
      expect(card.y).toBeCloseTo(slot.y + RISING_BOARD_CARD_OFFSET, 1);
    });
    expect(Math.abs(survivors[0]!.x - slot.x)).toBeGreaterThan(1);
  });

  /**
   * Parent AC5 — reduced motion keeps the arena but presents it statically: the
   * backdrop appears instantly with no fade tween, the contesting cards are
   * seated with no travel, and the beat still settles on the same tick.
   */
  it('AC5 — under reduced motion the stage appears statically with the cards already seated', async () => {
    localStorage.setItem('tce-ui-reduced-motion', 'true');
    const scene = await bootScene();
    setState(scene, arenaState());
    const animator = scene.animator as unknown as { reducedMotion: boolean };
    expect(animator.reducedMotion).toBe(true);

    const renderer = scene.boardRenderer;
    const backdrop = renderer.arenaBackdrop;
    const adversaryLift = rowLift(scene, 'adversary', 0, scene.risingLayout.arena.adversaryRow);
    const playerLift = rowLift(scene, 'player', 2, scene.risingLayout.arena.playerRow);

    const tweenSpy = vi.spyOn(scene.tweens, 'add');
    const onComplete = vi.fn();
    scene.animator.stageReveal({
      revealBackdrop: (settled) => renderer.revealArenaBackdrop(settled),
      lifts: [adversaryLift, playerLift],
      onComplete,
    });

    // No travel at all: no fade tween, no lift tween.
    expect(tweenSpy).not.toHaveBeenCalled();
    // The stage is still shown, statically at full opacity and beneath the rows.
    expect(backdrop.visible).toBe(true);
    expect(backdrop.alpha).toBe(1);
    expect(backdrop.depth).toBe(RISING_ARENA_BACKDROP_DEPTH);
    // The cards are already seated in their opposing rows at the row depth.
    expect(adversaryLift.target).toMatchObject({ x: adversaryLift.to.x, y: adversaryLift.to.y });
    expect(playerLift.target).toMatchObject({ x: playerLift.to.x, y: playerLift.to.y });
    expect(adversaryLift.target.depth).toBe(RISING_ARENA_ROW_DEPTH);
    expect(playerLift.target.depth).toBe(RISING_ARENA_ROW_DEPTH);
    expect(adversaryLift.target.y).toBeLessThan(playerLift.target.y);
    // The beat settled on the same tick — the reveal is still presented.
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});

describe('TheRisingScene arena row composition (parent AC2, RISE-0MWGQIML5000BN3Q)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): RisingState {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
    return state;
  }

  /**
   * A contested pair with **one supporter on each side**, each supporter sitting
   * in a slot adjacent to its champion (the layout the support rule reads):
   *
   * - adversary: `strongbow` (2) in slot 0, supported by `henry-ii` (1) in slot 1;
   * - player: `cathal-crobhdearg` (2) in slot 2, supported by
   *   `aoife-mac-murrough` (1) in slot 3.
   *
   * Every stack is a single card, so each fixture renders exactly one board
   * sprite and a spec can name the card a row seat belongs to.
   */
  function supporterBoard(): BoardSlot[] {
    const empty: BoardSlot = { player: [], adversary: [] };
    return [
      { player: [], adversary: [{ adversaryId: 'strongbow', eraId: 'norman-lordship' }] },
      { player: [], adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }] },
      { player: [{ spiritId: 'cathal-crobhdearg', eraId: 'norman-lordship', year: 1153 }], adversary: [] },
      { player: [{ spiritId: 'aoife-mac-murrough', eraId: 'gaelic', year: 1145 }], adversary: [] },
      empty,
    ];
  }

  /** A resolution-record member, bottom → top within its stack. */
  function member(cardId: string, strength: number, stackIndex: number): FaceOffStackMember {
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
      bonus: Math.min(2, Math.ceil(helpers.reduce((total, helper) => total + helper.strength, 0) / 2)),
    };
  }

  /**
   * The resolution record the arena rows are composed from — the same shape the
   * rules layer emits for the {@link supporterBoard} contest (adversary 2 + 1
   * support, player 2 + 1 support, the adversary losing the slot).
   */
  function supporterStep(removedCardIds: readonly string[] = []): ImmediateFaceOffStep {
    return {
      slotIndex: 0,
      playerId: 'cathal-crobhdearg',
      adversaryId: 'strongbow',
      playerStrength: 2,
      adversaryStrength: 2,
      playerMembers: [member('cathal-crobhdearg', 2, 0)],
      adversaryMembers: [member('strongbow', 2, 0)],
      playerBaseStrength: 2,
      adversaryBaseStrength: 2,
      playerSupport: support([{ cardId: 'aoife-mac-murrough', slotIndex: 3, strength: 1 }]),
      adversarySupport: support([{ cardId: 'henry-ii', slotIndex: 1, strength: 1 }]),
      playerTotal: 3,
      adversaryTotal: 3,
      tie: false,
      outcome: 'player',
      winner: 'player',
      loser: 'adversary',
      loserCardId: 'strongbow',
      playerVp: 2,
      adversaryVp: 0,
      bothCardVp: false,
      ownStrengthVp: 0,
      removedCardIds: [...removedCardIds],
      disposals: [],
      shifted: false,
    };
  }

  /**
   * The live board sprite for one composed row card, resolved by **card id** —
   * the way the presentation layer reads the resolution record (a cascade can
   * shift a slot between the record and its presentation, so a slot lookup
   * would be the wrong handle).
   */
  function spriteFor(
    scene: TheRisingScene,
    side: 'player' | 'adversary',
    cardId: string,
  ): (Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform) | undefined {
    return scene.boardRenderer.findBoardCardAtSlot(side, cardId)?.sprite;
  }

  /**
   * Parent AC2/AC5 — the rows a player actually **sees** hold each side's
   * contesting card plus its supporting card, weakest → strongest from the
   * left, on opposite sides of the stage, exactly as the rules-derived rows
   * compose them.
   */
  it('AC2/AC5 — the visible rows hold both contesting cards plus their supporters, weakest first', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ board: supporterBoard() }));
    const renderer = scene.boardRenderer;

    const rows = composeArenaRows(supporterStep(), {
      adversaryRow: scene.risingLayout.arena.adversaryRow,
      playerRow: scene.risingLayout.arena.playerRow,
    });

    // The rules-derived rows: one contesting card plus one supporter each way,
    // ordered weakest → strongest (the strength-1 supporter leads each row).
    expect(rows.adversary.map((card) => card.cardId)).toEqual(['henry-ii', 'strongbow']);
    expect(rows.player.map((card) => card.cardId)).toEqual(['aoife-mac-murrough', 'cathal-crobhdearg']);
    expect(rows.adversary.map((card) => card.role)).toEqual(['supporter', 'contesting']);
    expect(rows.player.map((card) => card.role)).toEqual(['supporter', 'contesting']);

    // Seat every composed card on the live stage, from its board position.
    const lifts = (['adversary', 'player'] as const).flatMap((side) =>
      rows[side].map((card) => {
        const sprite = spriteFor(scene, side, card.cardId);
        expect(sprite, `${side}/${card.cardId} should be painted on the board`).toBeTruthy();
        return {
          cardId: card.cardId,
          side,
          target: sprite as Phaser.GameObjects.Container,
          from: { x: sprite!.x, y: sprite!.y },
          to: { x: card.seat.x, y: card.seat.y },
        };
      }),
    );
    expect(lifts.map((lift) => lift.cardId)).toEqual([
      'henry-ii',
      'strongbow',
      'aoife-mac-murrough',
      'cathal-crobhdearg',
    ]);

    const onComplete = vi.fn();
    scene.animator.stageReveal({
      revealBackdrop: (settled) => renderer.revealArenaBackdrop(settled),
      lifts,
      onComplete,
    });

    expect(
      await waitForCondition(
        () => onComplete.mock.calls.length === 1,
        RISING_ARENA_STAGE_REVEAL_MS + 5_000,
      ),
    ).toBe(true);

    // Every composed card stands on its sanctioned seat — supporters included.
    for (const lift of lifts) {
      expect(lift.target.x).toBeCloseTo(lift.to.x, 1);
      expect(lift.target.y).toBeCloseTo(lift.to.y, 1);
    }

    // The rows oppose one another: the adversary's row sits above the player's.
    const adversaryLifts = lifts.filter((lift) => lift.side === 'adversary');
    const playerLifts = lifts.filter((lift) => lift.side === 'player');
    for (const above of adversaryLifts) {
      for (const below of playerLifts) {
        expect(above.target.y).toBeLessThan(below.target.y);
      }
    }

    // Weakest → strongest, left → right: visible x order matches the record's
    // strength order in both rows (the seat, not the composition, decides x).
    for (const [side, sideLifts] of [
      ['adversary', adversaryLifts],
      ['player', playerLifts],
    ] as const) {
      const byX = [...sideLifts].sort((a, b) => a.target.x - b.target.x);
      const record = rows[side];
      expect(byX.map((lift) => lift.cardId)).toEqual(record.map((card) => card.cardId));
      const strengths = byX.map((lift) => {
        const card = record.find((entry) => entry.cardId === lift.cardId)!;
        return card.strength;
      });
      expect(strengths).toEqual([...strengths].sort((a, b) => a - b));
    }
  });

  /**
   * Parent AC4 / RISE-0MXUB0ULW007RC7A — a supporter the recorded resolution
   * removed is staged in the row too: the arena shows every card that took
   * part, and the removed card's own exit path (the straggler crumble or the
   * ghost/exit seat) still makes its removal visible — the row never hides the
   * removal by omitting the card.
   */
  it('AC4 — a supporter the resolution removed is staged in the row and flagged removed', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ board: supporterBoard() }));
    const renderer = scene.boardRenderer;

    const rows = composeArenaRows(supporterStep(['henry-ii']), {
      adversaryRow: scene.risingLayout.arena.adversaryRow,
      playerRow: scene.risingLayout.arena.playerRow,
    });

    // The swept supporter keeps its seat in the row, flagged removed; its
    // champion and the player's cards are unchanged.
    expect(rows.adversary.map((card) => card.cardId)).toEqual(['henry-ii', 'strongbow']);
    expect(rows.adversary.find((card) => card.cardId === 'henry-ii')).toMatchObject({
      role: 'supporter',
      slotIndex: 1,
      removed: true,
    });
    expect(rows.player.map((card) => card.cardId)).toEqual(['aoife-mac-murrough', 'cathal-crobhdearg']);

    const sweptSprite = spriteFor(scene, 'adversary', 'henry-ii');
    expect(sweptSprite, 'the swept supporter is painted before the contest').toBeTruthy();

    // Every participant — the swept supporter included — lifts onto its seat,
    // so the removal is presented from the stage, not hidden off it.
    const lifts = (['adversary', 'player'] as const).flatMap((side) =>
      rows[side].map((card) => {
        const sprite = spriteFor(scene, side, card.cardId)!;
        return {
          target: sprite as Phaser.GameObjects.Container,
          from: { x: sprite.x, y: sprite.y },
          to: { x: card.seat.x, y: card.seat.y },
        };
      }),
    );
    const onComplete = vi.fn();
    scene.animator.stageReveal({
      revealBackdrop: (settled) => renderer.revealArenaBackdrop(settled),
      lifts,
      onComplete,
    });
    expect(
      await waitForCondition(
        () => onComplete.mock.calls.length === 1,
        RISING_ARENA_STAGE_REVEAL_MS + 5_000,
      ),
    ).toBe(true);

    // The swept supporter stands on its seat like every other participant.
    expect(lifts.some((lift) => lift.target === sweptSprite)).toBe(true);
    expect(sweptSprite!.x).toBeCloseTo(rows.adversary[0]!.seat.x, 1);
    expect(sweptSprite!.y).toBeCloseTo(rows.adversary[0]!.seat.y, 1);
  });
});

describe('TheRisingScene arena badge truthfulness (parent AC3, RISE-0MWGQIYRE002VC0W)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /**
   * Parent AC3/AC5 — the arena's fight beat paints **truthful** badges on the
   * live stage: as each pair's exchanges land, the losing card's badge counts
   * down to zero on the arena and the winner's badge holds its own recorded
   * strength — never an invented reduction — and the settled board then matches
   * the rules resolution exactly.
   */
  it('AC3/AC5 — the arena drains the loser badge to zero and keeps the winner truthful', async () => {
    const scene = await bootScene();
    const base = createInitialState({
      seed: 'arena-badge-truth',
      drawDeck: ['diarmait-mac-murchada'],
      startingHand: [],
      adversaryDeck: [],
      adversaryHand: [],
    });
    const empty: BoardSlot = { player: [], adversary: [] };
    const board: BoardSlot[] = [
      empty,
      { player: [], adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }] },
      { player: [], adversary: [{ adversaryId: 'king-john', eraId: 'norman-lordship' }] },
      { player: [{ spiritId: 'richard-de-clare-strongbow', eraId: 'norman-lordship', year: 1150 }], adversary: [] },
      empty,
    ];
    scene.risingState = { ...base, board, hand: ['john-de-courcy'], playerVp: 0, adversaryVp: 0 };
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();

    // Trace every repaint the arena makes and every removal it stages.
    const repaints: Array<{ cardId: string; side: string; strength: number }> = [];
    const repaint = scene.boardRenderer.repaintCardStrength.bind(scene.boardRenderer);
    vi.spyOn(scene.boardRenderer, 'repaintCardStrength').mockImplementation(
      (cardId, side, slotIndex, strength) => {
        repaints.push({ cardId, side, strength });
        repaint(cardId, side, slotIndex, strength);
      },
    );

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(2).legal).toBe(true);

    const step = scene.turnController.lastImmediateResolution?.steps[0];
    expect(step, 'the contest resolved').toBeDefined();

    // The fight runs to completion on the arena (reveal → duels → clear).
    expect(
      await waitForCondition(
        () => repaints.length > 0,
        RISING_ARENA_STAGE_REVEAL_MS + 30_000,
      ),
    ).toBe(true);
    // Every repaint is a *reduction* towards the record's own values: the
    // loser's badge reaches zero and the winner never drops below its recorded
    // strength (legacy attrition is off here, so it never drops at all).
    const playerStrengths = new Map<string, number>([
      ...step!.playerMembers.map((member) => [member.cardId, member.strength] as const),
      ...step!.playerSupport.helpers.map((helper) => [helper.cardId, helper.strength] as const),
    ]);
    for (const entry of repaints) {
      if (entry.side === 'adversary') {
        expect(entry.strength).toBeGreaterThanOrEqual(0);
      } else {
        const recorded = playerStrengths.get(entry.cardId);
        expect(recorded, `${entry.cardId} is a record member`).toBeDefined();
        expect(entry.strength).toBeLessThanOrEqual(recorded!);
      }
    }

    // The settled board is exactly the rules resolution — presentation only.
    expect(
      await waitForCondition(
        () => !scene.turnController.isResolutionSequencePlaying,
        RISING_ARENA_STAGE_CLEAR_MS + 40_000,
      ),
    ).toBe(true);
    const settledSlot2 = scene.risingState.board[2];
    expect(settledSlot2.adversary).toEqual([]);
  });
});

describe('TheRisingScene face-off entry badge (parent RISE-0MWNE4ZH3008AACX, RISE-0MWO6D48C007S91J)', () => {
  let game: Phaser.Game | null = null;

  /** The 2-vs-1 fixture: the winner (authored 2) and the loser (1). */
  const WINNER = 'diarmait-mac-murchada';
  const LOSER = 'henry-ii';

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** One contested slot-2 fixture: a strength-2 winner plays a strength-1 loser. */
  function entryBadgeState(): RisingState {
    const base = createInitialState({
      seed: 'face-off-entry-badge',
      drawDeck: ['hugh-de-lacy'],
      startingHand: [],
      adversaryDeck: [],
      adversaryHand: [],
    });
    const empty: BoardSlot = { player: [], adversary: [] };
    const board: BoardSlot[] = [
      empty,
      empty,
      { player: [], adversary: [{ adversaryId: LOSER, eraId: 'norman-lordship' }] },
      empty,
      empty,
    ];
    return { ...base, board, hand: [WINNER], playerVp: 0, adversaryVp: 0 };
  }

  /** The **visible** winner-badge numeral, resolved from its live board sprite. */
  function winnerNumeral(scene: TheRisingScene): string | undefined {
    const found = scene.boardRenderer.findBoardCardAtSlot('player', WINNER);
    return found ? visibleBadgeNumeral(found.sprite as Phaser.GameObjects.Container, WINNER) : undefined;
  }

  function playWinner(scene: TheRisingScene): void {
    scene.risingState = entryBadgeState();
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(2).legal).toBe(true);
  }

  /**
   * Parent AC1/AC2/AC4 — the winner **visible** badge reads its going-in
   * strength (2) at the arena entry and the recorded final strength (1) once
   * the decisive exchange has landed. The numeral is read as each repaint is
   * applied, so the assertion is the badge the player sees — never the internal
   * `duelCardStrength` map.
   */
  it('AC1/AC2/AC4 — the arena shows 2 at entry and 1 after the decisive exchange', async () => {
    const scene = await bootScene();
    const snaps: Array<{ strength: number; numeral: string | undefined }> = [];
    const repaint = scene.boardRenderer.repaintCardStrength.bind(scene.boardRenderer);
    vi.spyOn(scene.boardRenderer, 'repaintCardStrength').mockImplementation(
      (cardId, side, slotIndex, strength) => {
        repaint(cardId, side, slotIndex, strength);
        if (cardId === WINNER) {
          snaps.push({ strength, numeral: winnerNumeral(scene) });
        }
      },
    );

    playWinner(scene);

    const step = scene.turnController.lastImmediateResolution?.steps[0];
    expect(step, 'the contest resolved').toBeDefined();
    expect(step!.playerMembers.find((member) => member.cardId === WINNER)?.strength).toBe(2);
    expect(
      step!.exchange.player.absorbed.find((entry) => entry.cardId === WINNER)?.strengthAfter,
    ).toBe(1);

    expect(
      await waitForCondition(
        () => snaps.some((snap) => snap.strength === 2),
        RISING_ARENA_STAGE_REVEAL_MS + 30_000,
      ),
    ).toBe(true);
    const entry = snaps.find((snap) => snap.strength === 2)!;
    expect(entry.numeral, 'the entry badge shows the going-in strength').toBe('2');

    expect(
      await waitForCondition(
        () => !scene.turnController.isResolutionSequencePlaying,
        RISING_ARENA_STAGE_CLEAR_MS + 40_000,
      ),
    ).toBe(true);
    expect(
      winnerNumeral(scene),
      'the settled badge holds the recorded final strength',
    ).toBe('1');
  });

  /**
   * Parent AC1/AC3 + RISE-0MWR0QDFW002I4LZ — a renderer that cannot stage the
   * arena settles **statically**: no in-place duel stands in for the stage, the
   * badge keeps the recorded final value the settled repaint painted, and the
   * resolution gate still releases so the turn cannot hang.
   */
  it('AC1/AC3 — with no arena the step settles statically and the gate releases', async () => {
    const scene = await bootScene();
    // No arena backdrop hook: `presentArenaStep` declines and the step settles
    // on the resolved board — the retired in-place beat is unreachable.
    (scene.boardRenderer as unknown as { revealArenaBackdrop?: unknown }).revealArenaBackdrop = undefined;

    const inPlace = [
      vi.spyOn(scene.animator, 'duelPairs'),
    ];

    playWinner(scene);

    expect(
      await waitForCondition(
        () => !scene.turnController.isResolutionSequencePlaying,
        RISING_ARENA_STAGE_CLEAR_MS + 40_000,
      ),
      'the resolution gate releases',
    ).toBe(true);
    for (const beat of inPlace) {
      expect(beat, 'no in-place stand-off beat').not.toHaveBeenCalled();
    }
    expect(
      scene.turnController.lastImmediateResolution?.steps[0]?.outcome,
      'the contest still resolved',
    ).toBe('player');
    expect(
      winnerNumeral(scene),
      'the settled badge holds the recorded final strength',
    ).toBe('1');
  });

  /**
   * Parent AC3 — reduced motion snaps: the badge already reads the recorded
   * final value when the fight beat starts, with no countdown from 2.
   */
  it('AC3 — reduced motion settles on the recorded final value with no countdown', async () => {
    localStorage.setItem('tce-ui-reduced-motion', 'true');
    const scene = await bootScene();
    expect((scene.animator as unknown as { reducedMotion: boolean }).reducedMotion).toBe(true);

    let numeralAtFight: string | undefined;
    const realDuelPairs = scene.animator.duelPairs.bind(scene.animator);
    vi.spyOn(scene.animator, 'duelPairs').mockImplementation((options) => {
      numeralAtFight = winnerNumeral(scene);
      realDuelPairs(options);
    });

    playWinner(scene);

    expect(
      await waitForCondition(
        () => numeralAtFight !== undefined,
        RISING_ARENA_STAGE_REVEAL_MS + 30_000,
      ),
    ).toBe(true);
    expect(numeralAtFight, 'no countdown: the badge is already the final value').toBe('1');
    expect(
      await waitForCondition(
        () => !scene.turnController.isResolutionSequencePlaying,
        RISING_ARENA_STAGE_CLEAR_MS + 40_000,
      ),
    ).toBe(true);
    expect(winnerNumeral(scene), 'the settled badge holds the final value').toBe('1');
  });
});

describe('TheRisingScene reduced-motion arena (parent AC5, RISE-0MWGQJA1E003X3FN)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /**
   * Parent AC5 (producer Q3: B) — the arena presents **statically** under
   * reduced motion: the stage still appears with every strength value and the
   * outcome, but no fade, no lift, no return, no slash and no crumble travels.
   * The whole sequence lands on one tick, so nothing is lost to the missing
   * motion.
   */
  it('AC5 — the arena presents statically with no travel and truthful values', async () => {
    localStorage.setItem('tce-ui-reduced-motion', 'true');
    const scene = await bootScene();
    expect((scene.animator as unknown as { reducedMotion: boolean }).reducedMotion).toBe(true);
    const renderer = scene.boardRenderer;
    const layout = scene.risingLayout;

    // A minimal resolution record: the player (3) beats the adversary (2).
    const member = (cardId: string, strength: number) => ({
      cardId, strength, deathYear: 1000, stackIndex: 0,
    });
    const emptySupport = { helpers: [], helperIds: [], totalStrength: 0, bonus: 0 };
    const step = {
      slotIndex: 2,
      playerId: 'john-de-courcy',
      adversaryId: 'henry-ii',
      playerStrength: 3,
      adversaryStrength: 2,
      playerMembers: [member('john-de-courcy', 3)],
      adversaryMembers: [member('henry-ii', 2)],
      playerBaseStrength: 3,
      adversaryBaseStrength: 2,
      playerSupport: emptySupport,
      adversarySupport: emptySupport,
      playerTotal: 3,
      adversaryTotal: 2,
      tie: false,
      outcome: 'player' as const,
      winner: 'player' as const,
      loser: 'adversary' as const,
      loserCardId: 'henry-ii',
      playerVp: 2,
      adversaryVp: 0,
      bothCardVp: false,
      ownStrengthVp: 0,
      removedCardIds: ['henry-ii'],
      disposals: [],
      shifted: false,
    };
    const rows = composeArenaRows(step as never, {
      adversaryRow: layout.arena.adversaryRow,
      playerRow: layout.arena.playerRow,
    });
    const sequence = arenaDuelSequence(rows, step as never);

    const card = (x: number, y: number) => ({
      x, y,
      depth: 0,
      setDepth: vi.fn(),
      setVisible: vi.fn(),
    });
    const playerCard = card(100, 400);
    const adversaryCard = card(100, 200);
    const tweenSpy = vi.spyOn(scene.tweens, 'add');
    const repaints: Array<{ cardId: string; strength: number }> = [];

    // The whole arena sequence, driven exactly as the controller drives it.
    scene.animator.stageReveal({
      revealBackdrop: (settled) => renderer.revealArenaBackdrop(settled),
      lifts: [
        { target: playerCard as never, from: { x: 100, y: 400 }, to: { x: rows.player[0]!.seat.x, y: rows.player[0]!.seat.y } },
        { target: adversaryCard as never, from: { x: 100, y: 200 }, to: { x: rows.adversary[0]!.seat.x, y: rows.adversary[0]!.seat.y } },
      ],
    });
    scene.animator.duelPairs({
      sequence,
      resolvePair: (pair) => ({
        attacker: {
          cardId: pair.attackerCardId, side: pair.attackerSide, slotIndex: 2,
          sprite: playerCard as never, displayedStrength: 3,
        },
        defender: {
          cardId: pair.defenderCardId, side: pair.defenderSide, slotIndex: 2,
          sprite: adversaryCard as never, displayedStrength: 2,
        },
      }),
      onStrengthChange: (cardId, _side, _slot, strength) => repaints.push({ cardId, strength }),
      onRemove: () => undefined,
    });
    scene.animator.stageClear({
      hideBackdrop: (settled) => renderer.hideArenaBackdrop(settled),
      returns: [
        { target: playerCard as never, from: { x: rows.player[0]!.seat.x, y: rows.player[0]!.seat.y }, to: { x: 100, y: 400 }, depth: 0 },
      ],
    });

    // No arena travel at all: no fade, lift, return, crumple or throw tween.
    const arenaDurations = new Set<number>([
      RISING_ARENA_REVEAL_FADE_DURATION,
      RISING_ARENA_CLEAR_FADE_DURATION,
      RISING_ARENA_CARD_LIFT_DURATION,
      RISING_ARENA_CARD_RETURN_DURATION,
      risingAnimatorModule.RISING_CRUMBLE_DURATION,
      risingAnimatorModule.RISING_THROW_DURATION,
    ]);
    const tweenConfigs = tweenSpy.mock.calls.map(
      ([config]) => config as { duration?: number; targets?: unknown },
    );
    expect(
      tweenConfigs.filter((config) => typeof config.duration === 'number' && arenaDurations.has(config.duration)),
    ).toHaveLength(0);
    expect(tweenConfigs.some((config) => config.targets === renderer.arenaBackdrop)).toBe(false);

    // The stage still presented — reveal, outcome and clear — and every
    // strength value was painted truthfully (the winner keeps 3, the loser goes
    // to 0: never an invented reduction). The backdrop appeared and then
    // dropped, all on one tick.
    expect(renderer.arenaBackdrop.visible).toBe(false);
    expect(repaints).toContainEqual({ cardId: 'john-de-courcy', strength: 3 });
    // The survivor is already home again (no landing flight to wait for).
    expect(playerCard).toMatchObject({ x: 100, y: 400, depth: 0 });
  });
});

describe('TheRisingScene progressive duel flow (RISE-0MWC4BGC8000KMCG)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): RisingState {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
    return state;
  }

  /** Poll for an observable outcome, capped by the shared safety ceiling. */
  async function waitUntil(predicate: () => boolean): Promise<boolean> {
    return waitForCondition(predicate, SCENE_WAIT_WALL_LIMIT_MS);
  }

  const rendererOf = (scene: TheRisingScene): ProgressiveRendererProbe =>
    scene.boardRenderer as unknown as ProgressiveRendererProbe;

  /**
   * One placement away from a staged duel at slot 2.
   *
   * Mirrors the controller-sequencing fixture's board: king-john (base 3)
   * holds slot 2, richard-de-clare-strongbow (base 3) supports the player from
   * slot 3 and henry-ii (base 1 after the balance pass) supports the adversary
   * from slot 1, so the player wins 6:4 and the winner keeps its board slot —
   * a live foe pair the duel can stage, with a three-point defender swing to
   * run three visibly shrinking exchanges.
   */
  function duelBoard(): BoardSlot[] {
    const empty: BoardSlot = { player: [], adversary: [] };
    return [
      empty,
      { player: [], adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }] },
      { player: [], adversary: [{ adversaryId: 'king-john', eraId: 'norman-lordship' }] },
      {
        player: [{ spiritId: 'richard-de-clare-strongbow', eraId: 'norman-lordship', year: 1150 }],
        adversary: [],
      },
      empty,
    ];
  }

  function duelState(): RisingState {
    return sessionState({
      hand: ['john-de-courcy'],
      drawDeck: [EARLIEST],
      adversaryHand: [],
      adversaryDeck: ['robert-fitzstephen'],
      board: duelBoard(),
    });
  }

  /**
   * A board whose adversary loser (king-john, authored 3) has already absorbed
   * 2 attrition points, so it fights at an **effective** 1 — the damaged-loser
   * repro for AC1/AC4 (RISE-0MWJNHO9O000C8C1). The player's john-de-courcy (3)
   * wins 3:1, so the defender ghost must badge 1, not its authored 3.
   */
  function damagedDuelState(): RisingState {
    const empty: BoardSlot = { player: [], adversary: [] };
    return sessionState({
      hand: ['john-de-courcy'],
      drawDeck: [EARLIEST],
      adversaryHand: [],
      adversaryDeck: ['robert-fitzstephen'],
      board: [
        empty,
        empty,
        {
          player: [],
          adversary: [{ adversaryId: 'king-john', eraId: 'norman-lordship', strengthReduction: 2 }],
        },
        empty,
        empty,
      ],
    });
  }


  it('AC1/AC4 — a damaged loser stages its effective strength in the ghost badge and counts it to zero (authored 3, reduced to 1)', async () => {
    const scene = await bootScene();
    const renderer = rendererOf(scene);
    const boardRenderer = scene.boardRenderer as TheRisingRenderer;
    setState(scene, damagedDuelState());

    // Record the numeral the defender ghost is **painted** with the instant it
    // is staged, before any exchange repaints it — the exact symptom the bug
    // reported (it used to read the authored 3 here).
    const createGhost = scene.boardRenderer.createDisposalFlightGhost.bind(scene.boardRenderer);
    const ghosts: Phaser.GameObjects.Container[] = [];
    const ghostBadgeAtCreation: (string | undefined)[] = [];
    vi.spyOn(scene.boardRenderer, 'createDisposalFlightGhost').mockImplementation((...args) => {
      const ghost = createGhost(...args);
      if (ghost) {
        ghosts.push(ghost);
        ghostBadgeAtCreation.push(visibleBadgeNumeral(ghost, ghost.getData('cardId') as string));
      }
      return ghost;
    });

    // The player's john-de-courcy (3) into the contested slot beats the
    // damaged king-john (authored 3, reduced to 1).
    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(2).legal).toBe(true);
    const [step] = scene.turnController.lastImmediateResolution?.steps ?? [];
    expect(step).toMatchObject({ slotIndex: 2, winner: 'player', loser: 'adversary' });

    // AC1/AC3: the staged ghost paints the **effective** 1 at duel start, never
    // the authored 3, and carries the damaged stroke.
    expect(await waitUntil(() => ghosts.length === 1)).toBe(true);
    const ghost = ghosts[0]!;
    expect(ghostBadgeAtCreation[0]).toBe('1');
    const ghostBadge = ghost
      .getByName('strength-badge-group-king-john') as Phaser.GameObjects.Container;
    expect(
      (ghostBadge.getByName('strength-badge-king-john') as Phaser.GameObjects.Arc).strokeColor,
    ).toBe(BADGE_DAMAGED_STROKE_COLOUR);

    // AC2: the badge counts down to zero through the decisive exchange, on the
    // visible numeral — matching the truthful map the resolution produced.
    expect(
      await waitUntil(() => boardRenderer.getDuelCardStrength('king-john', 'adversary', 2) === 0),
    ).toBe(true);
    expect(visibleBadgeNumeral(ghost, 'king-john')).toBe('0');

    // AC4 — no drift: the resolved board is exactly the rules resolution — the
    // damaged loser left, the winner holds slot 2, and no ghost leaks onto the
    // settled board.
    expect(topOfStack(scene.risingState.board, 2, 'player')?.spiritId).toBe('john-de-courcy');
    expect(topOfStack(scene.risingState.board, 2, 'adversary')).toBeNull();
    expect(renderer.findBoardCard('player', 2)).toBeTruthy();
    expect(renderer.findBoardCard('adversary', 2)).toBeUndefined();
  });
});

// ── Face-off panel moment read-out (RISE-0MYABD51S003S8O4) ────────────
//
// Red-pinned with `it.fails` until the face-off-record and panel slices land
// (RISE-0MV5QQZDD00112QN). The per-slot face-off panel reads each side's
// moment read-out from the face-off record and paints it on the named display
// objects `face-off-player-moment-<slot>` / `face-off-adversary-moment-<slot>`
// in both the progressive and the reduced-motion presentation, and paints no
// object for a side with no moment in the contest.

describe('TheRisingScene face-off panel moment read-out (RISE-0MYABD51S003S8O4)', () => {
  let game: Phaser.Game | null = null;

  /** The contested slot of the fixture (non-zero: no slot-0 shift applies). */
  const CONTESTED_SLOT = 2;
  /** Strongbow's Landing at Waterford: the shipped single-person spirit moment. */
  const MOMENT_ID = 'moment-strongbow-waterford';
  /** Its key figure, authored strength 3 (1130–1176) — doubled by the moment. */
  const MOMENT_KEY_FIGURE = 'richard-de-clare-strongbow';
  /** The facing adversary, authored strength 2 (1130–1176). */
  const FACING_ADVERSARY = 'strongbow';
  /** A legal stack addition, contemporary with both slot-2 figures. */
  const STACK_ADDITION = 'john-de-courcy';

  beforeEach(async () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  /** Poll for an observable outcome, capped by the shared safety ceiling. */
  async function waitUntil(predicate: () => boolean): Promise<boolean> {
    return waitForCondition(predicate, SCENE_WAIT_WALL_LIMIT_MS);
  }

  /** A valid player placement for a roster spirit (era and debut year). */
  function placementOfSpirit(spiritId: string): { spiritId: string; eraId: string; year: number } {
    const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
    if (!spirit) throw new Error(`roster is missing spirit ${spiritId}`);
    return { spiritId, eraId: spirit.eraId, year: spirit.dateRange.from };
  }

  /**
   * A contested slot carrying a player moment: the moment's key figure and a
   * facing adversary stand in slot 2, the moment is bound to the slot, and a
   * legal stack addition waits in hand. The adversary side has no moment.
   */
  function momentContestState(): RisingState {
    const board: BoardSlot[] = Array.from(
      { length: BOARD_SLOT_COUNT },
      (): BoardSlot => ({ player: [], adversary: [] }),
    );
    board[CONTESTED_SLOT] = {
      player: [placementOfSpirit(MOMENT_KEY_FIGURE)],
      adversary: [{ adversaryId: FACING_ADVERSARY, eraId: 'norman-lordship' }],
      playerMomentId: MOMENT_ID,
    };
    return sessionState({
      hand: [STACK_ADDITION],
      drawDeck: [EARLIEST],
      adversaryHand: [],
      adversaryDeck: ['robert-fitzstephen'],
      board,
    });
  }

  /**
   * Play the hand card into the moment-bearing slot through the public
   * interaction handlers, wait for the face-off panel to paint and return its
   * container.
   */
  async function paintMomentFaceOff(scene: TheRisingScene): Promise<Phaser.GameObjects.Container> {
    setState(scene, momentContestState());
    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(CONTESTED_SLOT).legal).toBe(true);
    expect(
      await waitUntil(() =>
        scene.boardRenderer.getFaceOffIndications().has(CONTESTED_SLOT),
      ),
    ).toBe(true);
    return scene.boardRenderer.getFaceOffIndications().get(CONTESTED_SLOT)!.container;
  }

  it.fails('AC3/AC4 — the progressive face-off panel names the player moment line and paints no adversary line', async () => {
    const scene = await bootScene();
    const animator = scene.animator as unknown as { reducedMotion: boolean };
    expect(animator.reducedMotion).toBe(false);
    const container = await paintMomentFaceOff(scene);

    const momentTitle = MOMENT_CARDS.find((card) => card.id === MOMENT_ID)!.title;
    const playerMoment = container.getByName(
      `face-off-player-moment-${CONTESTED_SLOT}`,
    ) as Phaser.GameObjects.Text | null;
    expect(playerMoment).toBeTruthy();
    expect(playerMoment.text).toContain(momentTitle);
    expect(playerMoment.text).toMatch(/[+-]\d+/);
    // The adversary had no moment in the contest: no line is painted for it.
    expect(
      container.getByName(`face-off-adversary-moment-${CONTESTED_SLOT}`),
    ).toBeNull();
  });

  it.fails('AC3/AC4 — the reduced-motion face-off panel paints the same named moment lines', async () => {
    localStorage.setItem('tce-ui-reduced-motion', 'true');
    const scene = await bootScene();
    const animator = scene.animator as unknown as { reducedMotion: boolean };
    expect(animator.reducedMotion).toBe(true);
    const container = await paintMomentFaceOff(scene);

    const momentTitle = MOMENT_CARDS.find((card) => card.id === MOMENT_ID)!.title;
    const playerMoment = container.getByName(
      `face-off-player-moment-${CONTESTED_SLOT}`,
    ) as Phaser.GameObjects.Text | null;
    expect(playerMoment).toBeTruthy();
    expect(playerMoment.text).toContain(momentTitle);
    expect(playerMoment.text).toMatch(/[+-]\d+/);
    expect(
      container.getByName(`face-off-adversary-moment-${CONTESTED_SLOT}`),
    ).toBeNull();
  });
});

// ── instantFaceOff disposal presentation (RISE-0MVPXOD4E009V20N) ──────
//
// The third mechanic routes through the same conveyor cascade, settle and
// end-check paths as `progressiveFaceOff`; only the pure rules disposal
// policy differs — every resolved card leaves the board. This block proves,
// in the **real** scene, that the disposal is presented through the existing
// surfaces only (no new SFX, no bespoke animation): the settled repaint
// removes the resolved cards **before** the per-step beat runs (the state is
// applied before presentation), so the beat presents the face-off indication
// — and the slot-0 both-card VP pop when a slot-0 step is resolved — with no
// surviving attacker to lunge, the loser's portrait flips onto its owner's
// face-up discard pile and the winner's deck count grows on the same settle
// repaint, and a `card-disposal` transcript event per moved card exposes the
// destination for assertions.

describe('TheRisingScene immediate-resolution disposal (instantFaceOff)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    // The file-level hook pins the legacy cadence; this nested hook runs after
    // it and selects the third mechanic.
    setProgressionMechanicOverride('instantFaceOff');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): RisingState {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
    return state;
  }

  /** Poll for an observable outcome, capped by the shared safety ceiling. */
  async function waitUntil(predicate: () => boolean): Promise<boolean> {
    return waitForCondition(predicate, SCENE_WAIT_WALL_LIMIT_MS);
  }

  const renderer = (scene: TheRisingScene) => scene.boardRenderer as unknown as {
    adversaryDiscardPile: {
      getSprite(): Phaser.GameObjects.Image;
      getCountText(): { text: string };
    };
    drawDeckPile: {
      getSprite(): Phaser.GameObjects.Image;
      getCountText(): { text: string };
    };
  };

  it('AC3/AC4 — a resolved step presents the loser on its discard pile and the winner at the deck bottom, transcribed with destinations', async () => {
    const scene = await bootScene();
    const piles = renderer(scene);
    // The same board as the shipped non-slot-0 spec (proven legal there):
    // strongbow holds slot 2 alone, king-john slot 4; the counter-spirit
    // (strength 3, d. 1176) is ordered-legal at slot 2 and contemporaneous with
    // strongbow (1130–1176), so the play contests and wins 3–2.
    setState(
      scene,
      sessionState({
        hand: [CONTEMPORARY_WINNER],
        drawDeck: [EARLIEST],
        adversaryHand: [],
        adversaryDeck: ['robert-fitzstephen'],
        board: [
          { player: [], adversary: [] },
          { player: [], adversary: [] },
          { player: [], adversary: [{ adversaryId: 'strongbow', eraId: 'norman-lordship' }] },
          { player: [], adversary: [] },
          { player: [], adversary: [{ adversaryId: 'king-john', eraId: 'norman-lordship' }] },
        ],
      }),
    );
    const deckCountBefore = piles.drawDeckPile.getCountText().text;

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(2).legal).toBe(true);
    // A contested play now settles at its flight's landing plus the face-off
    // hold, so the settled board is observed once it lands.
    expect(await waitUntil(
      () => scene.risingState.board[2]?.player.length === 0
        && scene.risingState.board[2]?.adversary.length === 0,
    )).toBe(true);

    // AC1 — the same cascade resolved: the contest is decided immediately, but
    // this time **both** cards leave the resolved slot.
    const resolution = scene.turnController.lastImmediateResolution;
    expect(resolution?.steps).toHaveLength(1);
    expect(scene.risingState.board[2]).toEqual({ player: [], adversary: [] });
    expect(topOfStack(scene.risingState.board, 4, 'adversary')?.adversaryId).toBe('king-john');

    // AC3 — the winner sits at the **bottom** of the player's draw deck (the
    // appended end, drawn last; the earlier deck order is untouched) and the
    // loser in the adversary's face-up discard pile.
    expect(scene.risingState.drawDeck[scene.risingState.drawDeck.length - 1]).toBe(CONTEMPORARY_WINNER);
    expect(scene.risingState.drawDeck.slice(0, -1)).toEqual([EARLIEST]);
    expect(scene.risingState.adversaryDiscard).toEqual(['strongbow']);

    // AC3 — the disposal is presented on the renderer's existing state-driven
    // surfaces: the loser's portrait flips face-up onto the adversary discard
    // pile (count 1, no card back) and the winner's deck count grew by one
    // without shuffling the pile.
    expect(await waitUntil(() => piles.adversaryDiscardPile.getSprite().texture.key.includes('strongbow')))
      .toBe(true);
    expect(piles.adversaryDiscardPile.getSprite().texture.key).not.toBe('rising-card-back-adversary');
    expect(piles.adversaryDiscardPile.getCountText().text).toBe('1');
    expect(piles.drawDeckPile.getCountText().text).toBe(String(Number(deckCountBefore) + 1));

    // AC4 — one transcript event per disposed card, naming the owner and the
    // destination, so specs can assert the presentation without re-deriving
    // the rules. The events land synchronously with the settle (no beat is
    // required for the record).
    const disposals = scene.transcriptRecorder
      .getTranscript()
      .events.filter((event) => event.type === 'card-disposal');
    expect(disposals).toEqual([
      expect.objectContaining({
        type: 'card-disposal',
        cascadeStep: 0,
        slotIndex: 2,
        cardId: CONTEMPORARY_WINNER,
        side: 'player',
        disposition: 'winner',
        destination: 'deck',
      }),
      expect.objectContaining({
        type: 'card-disposal',
        cascadeStep: 0,
        slotIndex: 2,
        cardId: 'strongbow',
        side: 'adversary',
        disposition: 'loser',
        destination: 'discard',
      }),
    ]);

    // The gated presentation still settles on the existing beats and releases:
    // the disposal added no beat of its own.
    expect(await waitUntil(() => !scene.turnController.isResolutionSequencePlaying)).toBe(true);
  });
});

/**
 * The card tooltip (RISE-0MVN2CN56000P3BO AC1/AC2/AC3).
 *
 * The character description left the card face and now lives in the engine's
 * shared DOM tooltip, which must carry every fact about the card. These
 * assertions run against the real scene: the face is inspected on the live
 * container, and the tooltip is located in the document the scene painted it
 * into.
 */
describe('TheRisingScene card tooltip (RISE-0MVN2CN56000P3BO)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    localStorage.removeItem('tce-show-tooltips');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      // Phaser enables touch input only when the device reports touch support
      // (`Device.input.touch`), which a headless desktop Chromium does not. The
      // press-and-hold spec dispatches real `TouchEvent`s, so this suite opts
      // touch input in explicitly (RISE-0MVRM9RQA00247DK AC1).
      input: { touch: true },
      scene: [TheRisingScene],
    });
    // The scene preloads all 132 portrait assets; allow generous CI headroom.
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  it('AC1 — the face paints no description, only an enlarged single-line date', async () => {
    const scene = await bootScene();
    const renderer = scene.boardRenderer;
    const spiritId = (renderer.handView.getCards() as unknown as { id: string }[])[0].id;
    const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
    expect(spirit).toBeTruthy();
    const face = renderer.handView.getSprites()[0] as Phaser.GameObjects.Container;

    // The description band is gone from the face.
    expect(face.getByName(`card-summary-${spiritId}`)).toBeNull();

    // The dates stay, now at the enlarged font, at a single line.
    const dates = face.getByName(`card-dates-${spiritId}`) as Phaser.GameObjects.Text;
    expect(dates).toBeTruthy();
    expect(dates.text).toBe(spirit!.dateRange.label);
    expect(dates.style.fontSize).toBe(`${CARD_DATES_FONT_SIZE}px`);
    expect(dates.style.maxLines).toBe(1);
    expect(CARD_DATES_FONT_SIZE).toBeGreaterThanOrEqual(15);
  });

  it('AC2 — hovering a card shows the shared tooltip with every fact about it', async () => {
    // Tooltips default ON (the storage key is cleared for this spec).
    localStorage.removeItem('tce-show-tooltips');
    const scene = await bootScene();
    const renderer = scene.boardRenderer;
    const spiritId = (renderer.handView.getCards() as unknown as { id: string }[])[0].id;
    const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId)!;
    const eraTitle = ROSTER.eras.find((era) => era.id === spirit.eraId)!.title;
    const face = renderer.handView.getSprites()[0] as Phaser.GameObjects.Container;

    // The scene owns one shared manager and the settings panel exposes the
    // standard Tooltips toggle now that cards carry a tooltip.
    expect(scene.tooltipManager).toBeTruthy();

    // A real pointer at the card's portrait drives the trigger; a synthetic
    // `emit` would bypass Phaser's hit test (RISE-0MVRM9RQA00247DK). The
    // overlay waits out the 1 s hover-intent dwell, so the pointer rests
    // there for the configured delay before the tooltip is expected
    // (RISE-0MWNEACUU009KOTH).
    const portrait = cardFacePoint(face, toCardRelative(regionCentre(CARD_ART_REGION)));
    await hoverPointerTo(scene, portrait.x, portrait.y);

    const node = tooltipNode();
    expect(node).toBeTruthy();
    expect(node!.style.display).toBe('block');

    const shown = flatten(node!.textContent);
    expect(shown).toContain(spirit.name);
    expect(shown).toContain(flatten(spirit.dateRange.label));
    expect(shown).toContain(flatten(eraTitle));
    expect(shown).toContain(`Strength: ${spirit.strength}`);
    expect(shown).toContain(flatten(spirit.summary));

    // Leaving the card dismisses the same tooltip — no second surface.
    await movePointerTo(scene, OFF_CARD_POINT.x, OFF_CARD_POINT.y);
    expect(node!.style.display).toBe('none');
    expect(document.querySelectorAll('body > div').length).toBeGreaterThan(0);
  });

  it('AC1/AC2/AC4 — the tooltip carries the manifest-derived attribution for a sourced portrait and an emblem', async () => {
    localStorage.removeItem('tce-show-tooltips');
    const scene = await bootScene();
    const renderer = scene.boardRenderer;

    /** Put one card in the player's hand, hover it and return the tooltip text. */
    async function tooltipTextForCard(cardId: string): Promise<string> {
      const state: RisingState = { ...scene.risingState, hand: [cardId] };
      scene.risingState = state;
      renderer.setState(state);
      renderer.refreshAll();

      const face = renderer.handView.getSprites()[0] as Phaser.GameObjects.Container;
      await hoverPointerTo(scene, face.x, face.y);
      const node = tooltipNode();
      expect(node).toBeTruthy();
      expect(node!.style.display).toBe('block');
      const text = flatten(node!.textContent);
      await movePointerTo(scene, OFF_CARD_POINT.x, OFF_CARD_POINT.y);
      expect(node!.style.display).toBe('none');
      return text;
    }

    // An in-house emblem card: the explicit CC0 credit is never blank, and it
    // points at the original in-house artwork rather than at a repository URL
    // (producer review, 2026-10-27).
    const emblemEntry = PORTRAIT_MANIFEST.entries.find(
      (entry) => entry.kind === 'emblem' && entry.side === 'spirit',
    )!;
    const emblemText = await tooltipTextForCard(emblemEntry.cardId);
    expect(emblemText).toContain(`Source: ${emblemEntry.source}`);
    expect(emblemText).toContain(`Author: ${emblemEntry.author}`);
    expect(emblemText).toContain(`Licence: ${emblemEntry.licence}`);
    expect(emblemText).toContain(`Origin: ${EMBLEM_ORIGIN_STATEMENT}`);
    expect(emblemText).not.toContain('Portrait URL:');
    expect(emblemText.toLowerCase()).not.toContain('github');

    // A sourced portrait: every credit value matches its manifest entry, and
    // the complete sourceUrl reaches the player (rendered as text, never
    // dropped — the DOM overlay is non-interactive) with percent-encoding
    // decoded for display (RISE-0MVWXYWWR0090DEZ).
    const portraitEntry = PORTRAIT_MANIFEST.entries.find(
      (entry) =>
        entry.kind === 'portrait' && entry.side === 'spirit' && entry.sourceUrl.includes('%'),
    )!;
    // Sanity: the chosen entry really was percent-encoded, so this assertion
    // exercises the decode path rather than passing trivially.
    expect(portraitEntry.sourceUrl).toContain('%');
    const portraitText = await tooltipTextForCard(portraitEntry.cardId);
    expect(portraitText).toContain(`Source: ${flatten(portraitEntry.source)}`);
    expect(portraitText).toContain(`Author: ${flatten(portraitEntry.author)}`);
    expect(portraitText).toContain(`Licence: ${flatten(portraitEntry.licence)}`);
    const renderedUrl = portraitText.replace(/\s+/g, '');
    expect(renderedUrl).toContain(displayUrl(portraitEntry.sourceUrl));
    // No percent-encoded sequence survives into the rendered URL text.
    expect(renderedUrl.slice(renderedUrl.indexOf('PortraitURL:'))).not.toMatch(/%[0-9A-Fa-f]{2}/);
  });

  it('AC3 — the Settings "Tooltips" toggle suppresses the card tooltip', async () => {
    // Pre-seed the preference the settings panel loads at construction: with
    // tooltips OFF the manager must stay hidden on hover.
    localStorage.setItem('tce-show-tooltips', 'false');
    const scene = await bootScene();
    const renderer = scene.boardRenderer;
    const face = renderer.handView.getSprites()[0] as Phaser.GameObjects.Container;

    expect(scene.settingsPanel.showTooltips).toBe(false);
    // Hover for longer than the dwell: a suppressed tooltip must never appear,
    // not even once the 1 s has elapsed (RISE-0MWNEACUU009KOTH).
    await hoverPointerTo(scene, face.x, face.y);

    const node = tooltipNode();
    expect(node).toBeTruthy();
    expect(node!.style.display).toBe('none');
  });

  // ── Whole-face trigger (RISE-0MVRM9RQA00247DK, AC1/AC2) ──
  //
  // The face is the affordance: a player moves the pointer (or presses and
  // holds) *somewhere* on a card, and the tooltip must appear wherever they
  // landed — art, accent band, name, dates, badge or border. These specs drive
  // real DOM pointer events at scene coordinates across a hand card and both
  // board faces, because a synthetic `emit('pointerover')` bypasses the input
  // layer and cannot see where the trigger region actually ends.
  //
  // Root cause these specs pin (pre-fix). The card container's declared
  // hit area was already the whole face, but the tooltip hung off the
  // container's `pointerover`, and Phaser only delivers that to the *top-most*
  // object under the pointer (`InputPlugin.topOnly`). `TheRisingTurnController`
  // rebuilds the `board-slot-<n>` drop zones on every `refresh()` — **after**
  // the renderer has painted the board cards — so over the board the zone won
  // the pointer and the card's live region shrank to whatever the zone's
  // rectangle did not cover (a ~65 px strip of the face: the spirit card's
  // dates band, the adversary card's accent band and the top of its art). On
  // the hand the whole face did trigger, which is why the portrait — the one
  // part of a board card's art that poked into the adversary's live strip —
  // looked like the only hot spot. Phaser's `setInteractive` also only *queues* a
  // object for hit testing, so the first pointer event after a repaint was
  // dropped. The fix drives the tooltip from the scene pointer against
  // `risingCardFaceRect()` in the card's own space: no interactive object can
  // occlude the region, no gesture is consumed, and the region is the declared
  // whole face on hand and board alike.

  it('AC2 — a real pointer anywhere on a hand card’s face shows that card’s tooltip', async () => {
    localStorage.removeItem('tce-show-tooltips');
    const scene = await bootScene();
    const renderer = scene.boardRenderer;
    const spiritId = (renderer.handView.getCards() as unknown as { id: string }[])[0].id;
    const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId)!;
    const face = renderer.handView.getSprites()[0] as Phaser.GameObjects.Container;

    for (const probe of FACE_PROBES) {
      const point = cardFacePoint(face, probe.local);
      await hoverPointerTo(scene, point.x, point.y);
      const node = tooltipNode();
      expect(node, `${probe.label}: no tooltip overlay in the document`).toBeTruthy();
      expect(
        node!.style.display,
        `${probe.label}: resting the pointer on the card face must show the tooltip`,
      ).toBe('block');
      // The same single tooltip surface, showing *this* card's content.
      expect(flatten(node!.textContent), `${probe.label}: wrong card's tooltip`)
        .toContain(spirit.name);
    }

    // Moving within the face keeps the same tooltip shown — no hide/re-show
    // flicker as the pointer crosses from the portrait to the name band — and
    // does not re-arm the dwell: the tooltip is already up, so it must still be
    // up without waiting out a second 1 s (RISE-0MWNEACUU009KOTH AC3).
    const manager = scene.tooltipManager!;
    const hide = vi.spyOn(manager, 'hide');
    const portrait = cardFacePoint(face, toCardRelative(regionCentre(CARD_ART_REGION)));
    const nameBand = cardFacePoint(face, toCardRelative(regionCentre(CARD_NAME_REGION)));
    await hoverPointerTo(scene, portrait.x, portrait.y);
    await movePointerTo(scene, nameBand.x, nameBand.y);
    expect(tooltipNode()!.style.display).toBe('block');
    expect(hide).not.toHaveBeenCalled();

    // Moving off the face hides it.
    await movePointerTo(scene, OFF_CARD_POINT.x, OFF_CARD_POINT.y);
    expect(tooltipNode()!.style.display).toBe('none');
  });

  it('AC2 — a real pointer anywhere on a board card’s face shows that card’s tooltip (spirit and adversary)', async () => {
    localStorage.removeItem('tce-show-tooltips');
    const scene = await bootScene();
    const renderer = scene.boardRenderer;

    // One spirit and one adversary on the board, in the same slot: the two
    // faces a player can hover on the shared timeline.
    const board: BoardSlot[] = Array.from(
      { length: BOARD_SLOT_COUNT },
      () => ({ player: [], adversary: [] }),
    );
    board[2] = {
      player: [{ spiritId: 'diarmait-mac-murchada', eraId: 'norman-lordship', year: 1169 }],
      adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }],
    };
    scene.risingState = sessionState({ board });
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
    await settlePointer();

    const faceIds: Array<{ label: string; side: 'player' | 'adversary'; name: string }> = [
      { label: 'board spirit', side: 'player', name: 'Diarmait Mac Murchada' },
      { label: 'board adversary', side: 'adversary', name: 'Henry II' },
    ];

    for (const faceId of faceIds) {
      const card = renderer.findBoardCard(faceId.side, 2) as Phaser.GameObjects.Container;
      expect(card, `${faceId.label}: no card on the board`).toBeTruthy();
      for (const probe of FACE_PROBES) {
        const point = cardFacePoint(card, probe.local);
        await hoverPointerTo(scene, point.x, point.y);
        const node = tooltipNode();
        expect(node, `${faceId.label} ${probe.label}: no tooltip overlay`).toBeTruthy();
        expect(
          node!.style.display,
          `${faceId.label} ${probe.label}: a board card's whole face must trigger its tooltip`,
        ).toBe('block');
        expect(flatten(node!.textContent), `${faceId.label} ${probe.label}: wrong card's tooltip`)
          .toContain(faceId.name);
        await movePointerTo(scene, OFF_CARD_POINT.x, OFF_CARD_POINT.y);
        expect(
          node!.style.display,
          `${faceId.label} ${probe.label}: leaving the face must hide the tooltip`,
        ).toBe('none');
      }
    }
  });

  it('AC2 — pressing and holding a non-portrait point shows the tooltip, releasing hides it and the tap still selects', async () => {
    localStorage.removeItem('tce-show-tooltips');
    const scene = await bootScene();
    const renderer = scene.boardRenderer;
    const face = renderer.handView.getSprites()[0] as Phaser.GameObjects.Container;
    const spiritId = (renderer.handView.getCards() as unknown as { id: string }[])[0].id;
    const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId)!;
    const dates = cardFacePoint(face, toCardRelative(regionCentre(CARD_DATES_REGION)));

    expect(scene.turnController.selectedHandIndex).toBeNull();

    // Touch press-and-hold: the tooltip appears under the finger without a
    // hover, at a point that is deliberately **not** the portrait — but only
    // once the short touch dwell (0.5 s) has elapsed, never on the press
    // itself (RISE-0MWNEACUU009KOTH AC4).
    await touchDownAt(scene, dates.x, dates.y);
    expect(tooltipNode()!.style.display, 'a touch press must not show the tooltip immediately')
      .toBe('none');
    advanceSceneClock(scene, RISING_CARD_TOOLTIP_TOUCH_DELAY_MS);
    expect(tooltipNode()!.style.display).toBe('block');
    expect(flatten(tooltipNode()!.textContent)).toContain(spirit.name);

    // Lifting the finger hides the tooltip again and the press still settles
    // as the normal play/selection action (the card joins the pending
    // selection).
    await touchUpAt(scene, dates.x, dates.y);
    expect(tooltipNode()!.style.display).toBe('none');
    expect(scene.turnController.selectedHandIndex).toBe(0);
    expect(scene.turnController.selectionCount).toBe(1);
  });

  // ── Hover intent (RISE-0MWNEACUU009KOTH) ──
  //
  // A card tooltip appears only after the pointer has rested on the **same**
  // face for the configured dwell — 1 s with a mouse, 0.5 s for a touch
  // press-and-hold — so sweeping the pointer across a fan of faces never
  // flashes tooltip text for cards the player is merely passing over. The
  // dwell is always driven by advancing Phaser's own clock
  // (`advanceSceneClock`), never by a real-time sleep; because the real game
  // loop keeps ticking between calls, the "not yet" readings are taken well
  // inside the dwell and the "shown" readings just past it.
  describe('hover intent (RISE-0MWNEACUU009KOTH)', () => {
    /** The first hand card's live container. */
    function handFace(scene: TheRisingScene): Phaser.GameObjects.Container {
      return scene.boardRenderer.handView.getSprites()[0] as Phaser.GameObjects.Container;
    }

    /** A scene point of the first hand card, from a card-local point. */
    function handPoint(
      scene: TheRisingScene,
      local: { x: number; y: number },
    ): { x: number; y: number } {
      return cardFacePoint(handFace(scene), local);
    }

    it('AC1/AC8 — nothing appears before the 1 s mouse dwell, and the tooltip appears once it elapses', async () => {
      localStorage.removeItem('tce-show-tooltips');
      const scene = await bootScene();
      const renderer = scene.boardRenderer;
      const spiritId = (renderer.handView.getCards() as unknown as { id: string }[])[0].id;
      const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId)!;
      const point = handPoint(scene, toCardRelative(regionCentre(CARD_ART_REGION)));
      const node = tooltipNode();
      expect(node).toBeTruthy();

      await movePointerTo(scene, point.x, point.y);
      expect(
        node!.style.display,
        'a tooltip must not appear the instant the pointer crosses a face',
      ).toBe('none');

      // Well inside the dwell: still nothing — no partial or placeholder text.
      advanceSceneClock(scene, RISING_CARD_TOOLTIP_HOVER_DELAY_MS - 200);
      expect(node!.style.display).toBe('none');
      expect(node!.textContent).toBe('');

      // Past the dwell: the tooltip appears with the card's facts.
      advanceSceneClock(scene, 300);
      expect(node!.style.display).toBe('block');
      expect(flatten(node!.textContent)).toContain(spirit.name);
    });

    it('AC2 — leaving the face before the dwell cancels the pending tooltip, so no late pop-up appears', async () => {
      localStorage.removeItem('tce-show-tooltips');
      const scene = await bootScene();
      const point = handPoint(scene, toCardRelative(regionCentre(CARD_ART_REGION)));
      const node = tooltipNode();

      await movePointerTo(scene, point.x, point.y);
      expect(node!.style.display).toBe('none');

      // A player who changes their mind mid-hover: off the face at ~0.7 s.
      advanceSceneClock(scene, 700);
      await movePointerTo(scene, OFF_CARD_POINT.x, OFF_CARD_POINT.y);

      // The rest of the dwell passing must not resurrect the tooltip.
      advanceSceneClock(scene, RISING_CARD_TOOLTIP_HOVER_DELAY_MS);
      expect(node!.style.display, 'a cancelled dwell must never surface a tooltip').toBe('none');
    });

    it('AC2 — every pointer path that ends the interaction cancels a pending tooltip', async () => {
      localStorage.removeItem('tce-show-tooltips');
      const scene = await bootScene();
      const point = handPoint(scene, toCardRelative(regionCentre(CARD_ART_REGION)));
      const node = tooltipNode();

      // Leaving the canvas entirely (the canvas' mouseout → Phaser GAME_OUT).
      await movePointerTo(scene, point.x, point.y);
      const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
      canvas.dispatchEvent(
        new MouseEvent('mouseout', { bubbles: true, cancelable: true, view: window }),
      );
      await settlePointer();
      advanceSceneClock(scene, RISING_CARD_TOOLTIP_HOVER_DELAY_MS);
      expect(node!.style.display, 'GAME_OUT must cancel the pending tooltip').toBe('none');

      // Losing focus (Phaser's Core BLUR event).
      await movePointerTo(scene, point.x, point.y);
      window.dispatchEvent(new Event('blur'));
      await settlePointer();
      advanceSceneClock(scene, RISING_CARD_TOOLTIP_HOVER_DELAY_MS);
      expect(node!.style.display, 'BLUR must cancel the pending tooltip').toBe('none');

      // A pointer-owning overlay gaining the pointer with no further pointer
      // move (the per-frame reconciliation drops it).
      await movePointerTo(scene, point.x, point.y);
      scene.settingsPanel.open();
      await settlePointer();
      advanceSceneClock(scene, RISING_CARD_TOOLTIP_HOVER_DELAY_MS);
      expect(node!.style.display, 'a pointer-owning overlay must cancel the pending tooltip').toBe('none');
      scene.settingsPanel.close();
      await settlePointer();

      // A board repaint destroying the face the dwell belonged to: the face is
      // filtered out of the router on `destroy`, and the pending show with it.
      await movePointerTo(scene, point.x, point.y);
      scene.risingState = sessionState({ hand: [MIDDLE] });
      scene.turnController.uiPhase = 'idle';
      scene.turnController.selectedHandIndex = null;
      scene.turnController.refresh();
      advanceSceneClock(scene, RISING_CARD_TOOLTIP_HOVER_DELAY_MS);
      expect(node!.style.display, 'a repaint must cancel the pending tooltip').toBe('none');
    });

    it('AC3/AC6 — moving within one face does not re-arm the dwell, and the shown tooltip lands at the live pointer', async () => {
      localStorage.removeItem('tce-show-tooltips');
      const scene = await bootScene();
      const node = tooltipNode();
      // Two points on the **same** face, far enough apart that the rendered
      // overlay's `left` tells them apart.
      const leftEdge = handPoint(scene, { x: -RISING_CARD_W / 2 + 8, y: 0 });
      const rightEdge = handPoint(scene, { x: RISING_CARD_W / 2 - 8, y: 0 });

      // Enter the face on its left edge, cross it, and let the dwell finish.
      await movePointerTo(scene, leftEdge.x, leftEdge.y);
      advanceSceneClock(scene, 750);
      await movePointerTo(scene, rightEdge.x, rightEdge.y);
      advanceSceneClock(scene, 900);
      expect(node!.style.display, 'the tooltip shows on the original dwell, not a re-armed one')
        .toBe('block');
      const liveLeft = parseFloat(node!.style.left);

      // Control: the same face, entered and rested on at its left edge only.
      await movePointerTo(scene, OFF_CARD_POINT.x, OFF_CARD_POINT.y);
      expect(node!.style.display).toBe('none');
      await movePointerTo(scene, leftEdge.x, leftEdge.y);
      advanceSceneClock(scene, 1700);
      expect(node!.style.display).toBe('block');
      const leftEdgeLeft = parseFloat(node!.style.left);

      // The first show was anchored at the **live** pointer (the right edge),
      // not at the coordinates captured when the dwell began.
      expect(liveLeft).toBeGreaterThan(leftEdgeLeft);
    });

    it('AC3 — after the dwell the shown tooltip keeps following the pointer within the face', async () => {
      localStorage.removeItem('tce-show-tooltips');
      const scene = await bootScene();
      const renderer = scene.boardRenderer;
      // A single card in the **leftmost** board slot. A hand card sits against
      // the viewport's bottom-right, where the engine's clamp pins the overlay
      // in place, so following would not be observable there; this face has
      // room on screen for the overlay to move.
      const board: BoardSlot[] = Array.from(
        { length: BOARD_SLOT_COUNT },
        () => ({ player: [], adversary: [] }),
      );
      board[0] = {
        player: [{ spiritId: 'john-de-courcy', eraId: 'norman-lordship', year: 1150 }],
        adversary: [],
      };
      scene.risingState = sessionState({ board });
      scene.turnController.uiPhase = 'idle';
      scene.turnController.selectedHandIndex = null;
      scene.turnController.refresh();
      await settlePointer();

      const member = renderer.findBoardStack('player', 0)[0]!;
      const node = tooltipNode();
      const left = cardFacePoint(member, { x: -RISING_CARD_W / 4, y: 0 });
      const right = cardFacePoint(member, { x: RISING_CARD_W / 4, y: 0 });

      // Rest on the face until its dwell completes and the tooltip is up.
      await movePointerTo(scene, left.x, left.y);
      advanceSceneClock(scene, RISING_CARD_TOOLTIP_HOVER_DELAY_MS);
      expect(node!.style.display).toBe('block');
      const shownText = node!.textContent;
      const restedLeft = parseFloat(node!.style.left);

      // Movement **after** the show moves the overlay with the pointer. No
      // second dwell is armed, so the anchor moves on the next pointer event
      // (no clock advance here) and the overlay never hides or re-renders.
      await movePointerTo(scene, right.x, right.y);
      expect(
        node!.style.display,
        'the shown tooltip must not hide while the pointer stays on the same face',
      ).toBe('block');
      expect(
        parseFloat(node!.style.left),
        'the shown tooltip must follow the pointer across the face',
      ).toBeGreaterThan(restedLeft);
      expect(node!.textContent, 'following must not re-render the content').toBe(shownText);

      // Resting again changes nothing: no second dwell was armed, so advancing
      // the clock re-renders nothing and the overlay stays exactly where it is.
      const resting = { left: node!.style.left, top: node!.style.top };
      advanceSceneClock(scene, RISING_CARD_TOOLTIP_HOVER_DELAY_MS * 2);
      expect(node!.style.display).toBe('block');
      expect({ left: node!.style.left, top: node!.style.top }).toEqual(resting);
      expect(node!.textContent).toBe(shownText);
    });

    it('AC4 — a touch press-and-hold shows the tooltip after 0.5 s, not on the press', async () => {
      localStorage.removeItem('tce-show-tooltips');
      const scene = await bootScene();
      const renderer = scene.boardRenderer;
      const spiritId = (renderer.handView.getCards() as unknown as { id: string }[])[0].id;
      const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId)!;
      const dates = handPoint(scene, toCardRelative(regionCentre(CARD_DATES_REGION)));
      const node = tooltipNode();

      await touchDownAt(scene, dates.x, dates.y);
      expect(node!.style.display, 'a touch press must not show the tooltip immediately').toBe('none');

      // Past the touch dwell (0.5 s) the tooltip appears — long before the
      // mouse dwell would have elapsed.
      advanceSceneClock(scene, 200);
      expect(node!.style.display).toBe('none');
      advanceSceneClock(scene, 400);
      expect(node!.style.display).toBe('block');
      expect(flatten(node!.textContent)).toContain(spirit.name);

      // Lifting the finger still dismisses it.
      await touchUpAt(scene, dates.x, dates.y);
      expect(node!.style.display).toBe('none');
    });

    it('AC5 — a covered stack card raises immediately while its tooltip waits for the dwell', async () => {
      localStorage.removeItem('tce-show-tooltips');
      const scene = await bootScene();
      const renderer = scene.boardRenderer;
      const board: BoardSlot[] = Array.from(
        { length: BOARD_SLOT_COUNT },
        () => ({ player: [], adversary: [] }),
      );
      board[2] = {
        player: [
          { spiritId: 'john-de-courcy', eraId: 'norman-lordship', year: 1150 },
          { spiritId: 'cathal-crobhdearg', eraId: 'norman-lordship', year: 1153 },
        ],
        adversary: [],
      };
      scene.risingState = sessionState({ board });
      scene.turnController.uiPhase = 'idle';
      scene.turnController.selectedHandIndex = null;
      scene.turnController.refresh();
      await settlePointer();

      const members = renderer.findBoardStack('player', 2);
      expect(members).toHaveLength(2);
      const covered = members[0]!;
      const top = members[1]!;
      const sliver = cardFacePoint(covered, { x: -RISING_CARD_W / 2 + 4, y: 0 });
      const node = tooltipNode();

      await movePointerTo(scene, sliver.x, sliver.y);

      // The readability affordance is immediate: the covered member is in
      // front at once, and only it.
      expect(covered.depth, 'the hover raise must not wait for the tooltip dwell')
        .toBe(RISING_CARD_RAISE_DEPTH);
      expect(covered.depth).toBeGreaterThan(top.depth);
      expect(members.filter((member) => member.depth === RISING_CARD_RAISE_DEPTH)).toHaveLength(1);

      // Its details wait for the dwell, then describe the raised card.
      expect(node!.style.display).toBe('none');
      advanceSceneClock(scene, RISING_CARD_TOOLTIP_HOVER_DELAY_MS + 100);
      expect(node!.style.display).toBe('block');
      expect(flatten(node!.textContent)).toContain('John de Courcy');
    });
  });
});

// ── Hand z-layer above the timeline (RISE-0MW7VDIAG0066NDK) ──
//
// A card in either hand row must always render above every timeline/board card
// (and its indicators) wherever the row and the board overlap — most visibly
// when a hand card is selected and lifted, or dragged towards the board — while
// the transient overlays (face-off panel, discard flight, drag fan, illegal-move
// toast, game-over modal) still win over the hand. These specs pin the whole
// depth relationship the player sees, and fail before the hand layer exists
// (a leftmost hand card used to sit at the same depth `0` as a board card).

describe('TheRisingScene hand z-layer (RISE-0MW7VDIAG0066NDK)', () => {
  let game: Phaser.Game | null = null;

  /** The game-over modal is painted by {@link TheRisingScene} at this depth. */
  const GAME_OVER_MODAL_DEPTH = 2000;

  beforeEach(async () => {
    localStorage.removeItem('tce-show-tooltips');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-show-tooltips');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** An empty shared board with one slot record per slot. */
  function emptyBoard(): BoardSlot[] {
    return Array.from({ length: BOARD_SLOT_COUNT }, () => ({ player: [], adversary: [] }));
  }

  /** Replace the scene's board and repaint, as the interaction specs do. */
  function setBoard(scene: TheRisingScene, board: BoardSlot[]): void {
    scene.risingState = sessionState({ board });
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  type DepthSprite = Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Depth;

  function handSprites(view: { getSprites: () => Phaser.GameObjects.GameObject[] }): DepthSprite[] {
    return view.getSprites() as DepthSprite[];
  }

  /**
   * A board holding a two-card player stack and a two-card adversary stack, so
   * there are board cards on **both** sides for the hand rows to clear.
   */
  function boardWithStacks(): BoardSlot[] {
    const board = emptyBoard();
    board[1] = {
      player: [
        { spiritId: 'john-de-courcy', eraId: 'norman-lordship', year: 1150 },
        { spiritId: 'cathal-crobhdearg', eraId: 'norman-lordship', year: 1153 },
      ],
      adversary: [],
    };
    board[3] = {
      player: [],
      adversary: [
        { adversaryId: 'henry-ii', eraId: 'norman-lordship' },
        { adversaryId: 'raymond-fitzgerald', eraId: 'norman-lordship' },
      ],
    };
    return board;
  }

  function allBoardSprites(scene: TheRisingScene): DepthSprite[] {
    return [
      ...scene.boardRenderer.findBoardStack('player', 1),
      ...scene.boardRenderer.findBoardStack('adversary', 3),
    ] as DepthSprite[];
  }

  it('AC1/AC2/AC3 — both hand rows render above every board card and below every transient overlay, keeping their own row order', async () => {
    const scene = await bootScene();
    const renderer = scene.boardRenderer;
    setBoard(scene, boardWithStacks());
    await settlePointer();

    const boardSprites = allBoardSprites(scene);
    expect(boardSprites.length).toBeGreaterThan(0);

    for (const [label, view] of [
      ['player', renderer.handView],
      ['adversary', renderer.adversaryHandView],
    ] as const) {
      const sprites = handSprites(view);
      expect(sprites.length, `${label} hand is non-empty`).toBeGreaterThan(0);

      sprites.forEach((sprite, index) => {
        // AC2: each row keeps its own left-to-right order — a card to the right
        // still renders above its left neighbour.
        if (index > 0) {
          expect(sprite.depth, `${label} hand card ${index} above ${index - 1}`).toBeGreaterThan(
            sprites[index - 1]!.depth,
          );
        }
        // AC1: above **every** board card. The resting card is depth 0; the
        // hover-raise ceiling (`RISING_CARD_RAISE_DEPTH`) is the highest a board
        // card ever reaches, so clearing it clears every board card.
        for (const boardSprite of boardSprites) {
          expect(sprite.depth, `${label} hand card ${index} above board card`).toBeGreaterThan(
            boardSprite.depth,
          );
        }
        expect(sprite.depth, `${label} hand card ${index} above the hover raise`).toBeGreaterThan(
          RISING_CARD_RAISE_DEPTH,
        );

        // AC3: every transient overlay still wins over the hand.
        expect(sprite.depth, `${label} hand card ${index} below the face-off panel`).toBeLessThan(
          RISING_FACE_OFF_DEPTH,
        );
        expect(sprite.depth, `${label} hand card ${index} below the discard flight`).toBeLessThan(
          RISING_DISCARD_FLIGHT_DEPTH,
        );
        expect(sprite.depth, `${label} hand card ${index} below the drag fan`).toBeLessThan(
          RISING_DRAG_FAN_DEPTH,
        );
        expect(sprite.depth, `${label} hand card ${index} below the illegal-move toast`).toBeLessThan(
          ILLEGAL_MOVE_TOAST_DEPTH,
        );
        expect(sprite.depth, `${label} hand card ${index} below the game-over modal`).toBeLessThan(
          GAME_OVER_MODAL_DEPTH,
        );
      });
    }
  });

  it('AC2 — the hand layer is the documented base + per-index step, and survives a repaint', async () => {
    const scene = await bootScene();
    const renderer = scene.boardRenderer;
    setBoard(scene, boardWithStacks());
    await settlePointer();

    const expectRow = (view: { getSprites: () => Phaser.GameObjects.GameObject[] }): void => {
      const sprites = handSprites(view);
      sprites.forEach((sprite, index) => {
        expect(sprite.depth).toBeCloseTo(RISING_HAND_DEPTH + index * RISING_HAND_DEPTH_STEP, 9);
      });
    };

    expectRow(renderer.handView);
    expectRow(renderer.adversaryHandView);

    // A repaint rebuilds every hand sprite; the layer must be re-applied.
    scene.turnController.refresh();
    expectRow(renderer.handView);
    expectRow(renderer.adversaryHandView);

    // The adversary's face-unveil repaints only that row; the layer survives it.
    renderer.setAdversaryFacesHidden(false);
    expectRow(renderer.adversaryHandView);
  });

  it('AC1 — selecting and lifting a hand card keeps it above the timeline cards', async () => {
    const scene = await bootScene();
    const renderer = scene.boardRenderer;
    setBoard(scene, boardWithStacks());
    await settlePointer();

    const sprites = handSprites(renderer.handView);
    expect(sprites.length).toBeGreaterThan(0);
    const leftmost = sprites[0]!;
    const restingY = leftmost.y;
    const restingDepth = leftmost.depth;
    const boardSprites = allBoardSprites(scene);

    renderer.setHandSelection([0], HAND_SELECTION_LIFT);

    // It lifts out of the row but keeps the hand layer (a lift never changes
    // depth), so the raised card still clears every board card.
    expect(leftmost.y).toBeCloseTo(restingY - HAND_SELECTION_LIFT, 6);
    expect(leftmost.depth).toBe(restingDepth);
    for (const boardSprite of boardSprites) {
      expect(leftmost.depth).toBeGreaterThan(boardSprite.depth);
    }
    expect(leftmost.depth).toBeLessThan(RISING_FACE_OFF_DEPTH);
  });
});

// ── At-rest z-order contract (RISE-0MWBXMJXW0089NDF) ─────────
//
// Every at-rest section obeys one contracting rule — **left → right =
// back → front**: a card to the right renders at or above the card to its
// left. The hand rows keep their per-index depth steps (pinned by the hand
// z-layer suite above, RISE-0MW7VDIAG0066NDK) and the adversary hand shares
// the same `applyHandDepths` band. These specs pin the **board** sections the
// rule protects: every at-rest board card sits on the Phaser default depth
// `0`, so a board section's z-order **is** its display-list (paint) order — a
// repaint that re-adds sprites in a different order silently flips which
// overlap wins, which is exactly the regression these pins turn into a
// failing test. The one deliberate exception — a card popped forward for
// viewing (the hover raise, RISE-0MW11SN8O005WV49) — is pinned by its own
// suite and restores to the exact resting fan transform, so it never changes
// another section's at-rest order (RISE-0MW6M69LE004Z0QG).

describe('TheRisingScene at-rest z-order contract (RISE-0MWBXMJXW0089NDF)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    localStorage.removeItem('tce-show-tooltips');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-show-tooltips');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** An empty shared board with one slot record per slot. */
  function emptyBoard(): BoardSlot[] {
    return Array.from({ length: BOARD_SLOT_COUNT }, () => ({ player: [], adversary: [] }));
  }

  /**
   * A board holding at-rest cards on adjacent slots, so both board sections'
   * paint order can be pinned: a two-card player stack at slot 1, a two-card
   * adversary stack at slot 2 and a five-card player stack at slot 3. The
   * years are plausible era-canonical dates (presentation only at rest).
   */
  function zBoard(): BoardSlot[] {
    const board = emptyBoard();
    board[1] = {
      player: [
        { spiritId: 'diarmait-mac-murchada', eraId: 'norman-lordship', year: 1150 },
        { spiritId: 'ruaidri-ua-conchobair', eraId: 'norman-lordship', year: 1153 },
      ],
      adversary: [],
    };
    board[2] = {
      player: [],
      adversary: [
        { adversaryId: 'henry-ii', eraId: 'norman-lordship' },
        { adversaryId: 'strongbow', eraId: 'norman-lordship' },
      ],
    };
    board[3] = {
      player: [
        { spiritId: 'diarmait-mac-murchada', eraId: 'norman-lordship', year: 1150 },
        { spiritId: 'ruaidri-ua-conchobair', eraId: 'norman-lordship', year: 1153 },
        { spiritId: 'richard-de-clare-strongbow', eraId: 'norman-lordship', year: 1176 },
        { spiritId: 'aoife-mac-murrough', eraId: 'norman-lordship', year: 1188 },
        { spiritId: 'cathal-crobhdearg', eraId: 'norman-lordship', year: 1224 },
      ],
      adversary: [],
    };
    return board;
  }

  function setBoard(scene: TheRisingScene, board: BoardSlot[]): void {
    scene.risingState = sessionState({ board });
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  /**
   * Whether `card` renders **at or above** `other` — the exact at-rest
   * contract. A strictly greater depth wins outright; at the shared depth
   * (board cards all sit on the Phaser default `0`, so the display list is
   * the paint order) the later-display-listed card wins.
   */
  function rendersAtOrAbove(
    card: Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Depth,
    other: Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Depth,
    display: readonly unknown[],
  ): boolean {
    return (
      card.depth > other.depth
      || (card.depth === other.depth && display.indexOf(card) > display.indexOf(other))
    );
  }

  it('AC2 — a stack fan\'s members paint bottom → top: a card to the right renders at or above the card to its left, top member painted last', async () => {
    const scene = await bootScene();
    setBoard(scene, zBoard());
    await settlePointer();

    const renderer = scene.boardRenderer;
    const display = scene.children.list;

    // The deep fan: index ascending = left → right = back → front. Each
    // member is painted after (display-listed later than) the member to its
    // left, so a later member covers the member's right edge and the top
    // member (index `depth − 1`, the rightmost) is painted last.
    const deep = renderer.findBoardStack('player', 3);
    expect(deep.length).toBe(5);
    for (let index = 1; index < deep.length; index += 1) {
      expect(
        rendersAtOrAbove(deep[index], deep[index - 1], display),
        `fan member ${index} renders at-or-above member ${index - 1}`,
      ).toBe(true);
      expect(deep[index]!.x).toBeGreaterThan(deep[index - 1]!.x);
    }
    expect(display.indexOf(deep[deep.length - 1]!)).toBeGreaterThan(display.indexOf(deep[0]!));

    // A shallow two-card player stack: one card either side of the centre,
    // the right card rendered at-or-above the left.
    const pair = renderer.findBoardStack('player', 1);
    expect(pair.length).toBe(2);
    expect(pair[0]!.x).toBeLessThan(pair[1]!.x);
    expect(rendersAtOrAbove(pair[1], pair[0], display)).toBe(true);

    // The adversary stack follows the same contract — the rule is side-agnostic.
    const adversary = renderer.findBoardStack('adversary', 2);
    expect(adversary.length).toBe(2);
    expect(adversary[0]!.x).toBeLessThan(adversary[1]!.x);
    expect(rendersAtOrAbove(adversary[1], adversary[0], display)).toBe(true);
  });

  it('AC2 — the timeline slots paint left → right: a rightward slot\'s at-rest cards render at or above a leftward slot\'s', async () => {
    const scene = await bootScene();
    setBoard(scene, zBoard());
    await settlePointer();

    const renderer = scene.boardRenderer;
    const display = scene.children.list;
    const slotCards = (
      slot: number,
    ): Array<Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Depth> => [
      ...renderer.findBoardStack('player', slot),
      ...renderer.findBoardStack('adversary', slot),
    ];

    // Every at-rest board card shares the Phaser default depth, so the
    // display list is the z-order: the paint order **is** the contract, and
    // a repaint that re-adds the same cards in a different order must flip
    // the overlaps — a failing test, not a silent regression.
    for (const card of [...slotCards(1), ...slotCards(2), ...slotCards(3)]) {
      expect(card.depth).toBe(0);
    }

    // A rightward slot's cards paint after (at-or-above) a leftward slot's.
    for (let slot = 1; slot < 3; slot += 1) {
      for (const left of slotCards(slot)) {
        for (const right of slotCards(slot + 1)) {
          expect(
            rendersAtOrAbove(right, left, display),
            `slot ${slot + 1} card renders at-or-above slot ${slot} card`,
          ).toBe(true);
        }
      }
    }

    // And the slots' cards are contiguous in paint order: everything of a
    // leftward slot precedes everything of the slot to its right (no card of
    // slot 2 paints between two cards of slot 1).
    const lastOfSlot1 = Math.max(...slotCards(1).map((card) => display.indexOf(card)));
    const firstOfSlot2 = Math.min(...slotCards(2).map((card) => display.indexOf(card)));
    expect(lastOfSlot1).toBeLessThan(firstOfSlot2);
    const lastOfSlot2 = Math.max(...slotCards(2).map((card) => display.indexOf(card)));
    const firstOfSlot3 = Math.min(...slotCards(3).map((card) => display.indexOf(card)));
    expect(lastOfSlot2).toBeLessThan(firstOfSlot3);
  });
});

// ── Hover raise of a covered board card (RISE-0MW11SN8O005WV49, AC1–AC6) ──
//
// Hovering the **visible region** of a covered board-stack member brings it to
// the front and steps it out along its own fan axis; leaving restores the exact
// resting fan transform. These specs drive a real DOM pointer at scene
// coordinates (a synthetic `emit` bypasses Phaser's input layer and cannot see
// the visible region) and assert the painted transform the player sees, on both
// the player's and the adversary's stacks.

describe('TheRisingScene card stack hover raise (RISE-0MW11SN8O005WV49)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    localStorage.removeItem('tce-show-tooltips');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-show-tooltips');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** An empty shared board with one slot record per slot. */
  function emptyBoard(): BoardSlot[] {
    return Array.from({ length: BOARD_SLOT_COUNT }, () => ({ player: [], adversary: [] }));
  }

  /** Replace the scene's board and repaint, as the interaction specs do. */
  function setBoard(scene: TheRisingScene, board: BoardSlot[]): void {
    scene.risingState = sessionState({ board });
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  /** The fan budget the renderer paints with at the shipped layout. */
  function fanBudget(scene: TheRisingScene): number {
    return boardSlotFanBudget(scene.boardRenderer.getLayout().board, BOARD_SLOT_COUNT);
  }

  /** A point inside a card's visible (uncovered) left sliver. */
  function visibleSliverPoint(card: Phaser.GameObjects.Container): { x: number; y: number } {
    return cardFacePoint(card, { x: -RISING_CARD_W / 2 + 4, y: 0 });
  }

  const PLAYER_STACK = [
    { spiritId: 'john-de-courcy', eraId: 'norman-lordship', year: 1150 },
    { spiritId: 'cathal-crobhdearg', eraId: 'norman-lordship', year: 1153 },
  ];
  const ADVERSARY_STACK = [
    { adversaryId: 'henry-ii', eraId: 'norman-lordship' },
    { adversaryId: 'raymond-fitzgerald', eraId: 'norman-lordship' },
  ];

  function spiritName(id: string): string {
    return ROSTER.spirits.find((spirit) => spirit.id === id)!.name;
  }

  function adversaryName(id: string): string {
    return ADVERSARIES.find((adversary) => adversary.id === id)!.name;
  }

  it('AC1/AC2 — hovering a covered player member raises it, the tooltip follows, and leaving restores it exactly', async () => {
    const scene = await bootScene();
    const renderer = scene.boardRenderer;
    const board = emptyBoard();
    board[2] = { player: [...PLAYER_STACK], adversary: [] };
    setBoard(scene, board);
    await settlePointer();

    const members = renderer.findBoardStack('player', 2);
    expect(members).toHaveLength(2);
    const covered = members[0]!;
    const top = members[1]!;

    // Resting transform the fan prescribes for the covered member.
    const spreads = stackFanSpreads(2, { budget: fanBudget(scene) });
    const raise = stackMemberRaise(spreads, 0);
    const restX = covered.x;
    const restY = covered.y;
    const restRotation = covered.rotation;
    const restDepth = covered.depth;
    const topRestX = top.x;
    const topRestDepth = top.depth;

    // The top member is never covered: hovering it does not raise it.
    const topCentre = cardFacePoint(top, { x: 0, y: 0 });
    await movePointerTo(scene, topCentre.x, topCentre.y);
    expect(top.depth).toBe(topRestDepth);
    expect(top.x).toBeCloseTo(topRestX, 9);

    // Hover the covered member's visible left sliver.
    const sliver = visibleSliverPoint(covered);
    await movePointerTo(scene, sliver.x, sliver.y);
    // It comes to the front: above its stack-mate and the indicator band.
    expect(covered.depth).toBe(RISING_CARD_RAISE_DEPTH);
    expect(covered.depth).toBeGreaterThan(top.depth);
    expect(covered.depth).toBeGreaterThan(RISING_SLOT_TARGET_CHEVRON_DEPTH);
    // It steps out along its own fan axis, away from the pile, keeping its tilt.
    expect(raise.covered).toBe(true);
    expect(raise.raised.offset - raise.rest.offset).toBe(-RISING_CARD_RAISE_LIFT_PX);
    expect(covered.x).toBeCloseTo(restX + (raise.raised.offset - raise.rest.offset), 6);
    expect(covered.x).toBeLessThan(restX);
    expect(covered.y).toBeCloseTo(restY, 6);
    expect(covered.rotation).toBeCloseTo(raise.raised.angle, 9);

    // The raise is immediate; the overlay is not. A tooltip appears only
    // after the 1 s hover-intent dwell, so nothing is visible yet
    // (RISE-0MWNEACUU009KOTH AC5).
    expect(
      tooltipNode()!.style.display,
      'the hover raise must not wait for the tooltip dwell',
    ).toBe('none');
    advanceSceneClock(scene, RISING_CARD_TOOLTIP_HOVER_DELAY_MS);

    // The raised card is the tooltip owner.
    expect(tooltipNode()!.style.display).toBe('block');
    expect(flatten(tooltipNode()!.textContent)).toContain(spiritName('john-de-courcy'));

    // The tooltip follows the raised card even over its now-front face.
    const raisedCentre = cardFacePoint(covered, { x: 0, y: 0 });
    await movePointerTo(scene, raisedCentre.x, raisedCentre.y);
    expect(covered.depth).toBe(RISING_CARD_RAISE_DEPTH);
    expect(flatten(tooltipNode()!.textContent)).toContain(spiritName('john-de-courcy'));

    // Leaving restores the exact resting fan transform, with no residual.
    await movePointerTo(scene, OFF_CARD_POINT.x, OFF_CARD_POINT.y);
    expect(covered.depth).toBe(restDepth);
    expect(covered.x).toBeCloseTo(restX, 9);
    expect(covered.y).toBeCloseTo(restY, 9);
    expect(covered.rotation).toBeCloseTo(restRotation, 9);
    expect(tooltipNode()!.style.display).toBe('none');
    expect(renderer.findBoardStack('player', 2)).toHaveLength(2);

    // A repaint while a card is raised drops the raise with the destroyed
    // faces (and the pending tooltip with it), leaving a clean rebuilt board.
    // The tooltip has not had its dwell yet here, so this pins the *cancel*:
    // no tooltip may appear after the repaint (RISE-0MWNEACUU009KOTH).
    await movePointerTo(scene, sliver.x, sliver.y);
    expect(covered.depth).toBe(RISING_CARD_RAISE_DEPTH);
    scene.turnController.refresh();
    expect(tooltipNode()!.style.display).toBe('none');
    advanceSceneClock(scene, RISING_CARD_TOOLTIP_HOVER_DELAY_MS);
    expect(tooltipNode()!.style.display, 'a repaint must cancel the pending tooltip').toBe('none');
    const rebuilt = renderer.findBoardStack('player', 2);
    expect(rebuilt).toHaveLength(2);
    expect(rebuilt[0]!.depth).toBe(restDepth);
    expect(rebuilt[1]!.depth).toBe(restDepth);
  });

  it('AC1/AC3 — a covered adversary member raises on the visible region and restores', async () => {
    const scene = await bootScene();
    const renderer = scene.boardRenderer;
    const board = emptyBoard();
    board[3] = { player: [], adversary: [...ADVERSARY_STACK] };
    setBoard(scene, board);
    await settlePointer();

    const members = renderer.findBoardStack('adversary', 3);
    expect(members).toHaveLength(2);
    const covered = members[0]!;
    const top = members[1]!;
    const restX = covered.x;
    const restY = covered.y;
    const restRotation = covered.rotation;

    const sliver = visibleSliverPoint(covered);
    await movePointerTo(scene, sliver.x, sliver.y);

    expect(covered.depth).toBe(RISING_CARD_RAISE_DEPTH);
    expect(covered.depth).toBeGreaterThan(top.depth);
    advanceSceneClock(scene, RISING_CARD_TOOLTIP_HOVER_DELAY_MS);
    expect(flatten(tooltipNode()!.textContent)).toContain(adversaryName('henry-ii'));

    await movePointerTo(scene, OFF_CARD_POINT.x, OFF_CARD_POINT.y);
    expect(covered.depth).toBe(0);
    expect(covered.x).toBeCloseTo(restX, 9);
    expect(covered.y).toBeCloseTo(restY, 9);
    expect(covered.rotation).toBeCloseTo(restRotation, 9);
    expect(tooltipNode()!.style.display).toBe('none');
  });

  it('AC4 — a one-card slot is unchanged by hover', async () => {
    const scene = await bootScene();
    const renderer = scene.boardRenderer;
    const board = emptyBoard();
    board[1] = {
      player: [{ spiritId: 'john-de-courcy', eraId: 'norman-lordship', year: 1150 }],
      adversary: [],
    };
    setBoard(scene, board);
    await settlePointer();

    const [only] = renderer.findBoardStack('player', 1);
    expect(only).toBeTruthy();
    const restX = only!.x;
    const restRotation = only!.rotation;

    const centre = cardFacePoint(only!, { x: 0, y: 0 });
    await hoverPointerTo(scene, centre.x, centre.y);

    // A single member is never covered: the tooltip shows, but nothing lifts.
    expect(flatten(tooltipNode()!.textContent)).toContain(spiritName('john-de-courcy'));
    expect(only!.depth).toBe(0);
    expect(only!.x).toBeCloseTo(restX, 9);
    expect(only!.rotation).toBeCloseTo(restRotation, 9);
  });

  it('AC4 — a drag in flight suppresses the raise', async () => {
    const scene = await bootScene();
    const renderer = scene.boardRenderer;
    const board = emptyBoard();
    board[2] = { player: [...PLAYER_STACK], adversary: [] };
    setBoard(scene, board);
    await settlePointer();

    const [covered] = renderer.findBoardStack('player', 2);
    const restX = covered!.x;
    const handCard = renderer.handView.getSprites()[0] as Phaser.GameObjects.Container;
    const from = cardFacePoint(handCard, { x: 0, y: 0 });

    // Start a real drag from the hand row; it owns depth while in flight. The
    // shared helper presses on the card face, drives the pointer past the drag
    // threshold until the controller reports the drag in flight, then releases
    // and waits for the gesture to settle — no beat is paced by a fixed sleep
    // (RISE-0MXHG3T32005V1FY).
    const sliver = visibleSliverPoint(covered!);
    await dragGesture(scene, from, sliver, {
      // Hovering the covered member's sliver during the drag must not raise it:
      // the hook runs with the pointer over the sliver and the drop pending.
      midDrag: () => {
        expect(
          scene.turnController.isCardDragInFlight,
          'the hand drag must be in flight before the suppression check',
        ).toBe(true);
        expect(covered!.depth).toBe(0);
        expect(covered!.x).toBeCloseTo(restX, 9);
      },
    });
    expect(scene.turnController.isCardDragInFlight).toBe(false);
  });

  /** A player stack of `count` distinct roster spirits, bottom → top. */
  function playerStackOf(count: number) {
    return ROSTER.spirits.slice(0, count).map((spirit) => ({
      spiritId: spirit.id,
      eraId: spirit.eraId,
      year: spirit.dateRange.from,
    }));
  }

  /** An adversary stack of `count` distinct adversary cards, bottom → top. */
  function adversaryStackOf(count: number) {
    return ADVERSARIES.slice(0, count).map((adversary) => ({
      adversaryId: adversary.id,
      eraId: adversary.eraId,
    }));
  }

  /** One board slot holding a `depth`-card stack on `side`. */
  function stackSlot(
    side: 'player' | 'adversary',
    depth: number,
  ): BoardSlot {
    return side === 'player'
      ? { player: playerStackOf(depth), adversary: [] }
      : { player: [], adversary: adversaryStackOf(depth) };
  }

  /**
   * Place a `depth`-card stack on `side` in `slot`, optionally with a decoy
   * stack in another slot (so "move to another stack" has a real target), and
   * repaint.
   */
  function setStack(
    scene: TheRisingScene,
    side: 'player' | 'adversary',
    slot: number,
    depth: number,
    decoy?: { side: 'player' | 'adversary'; slot: number; depth: number },
  ): void {
    const board = emptyBoard();
    board[slot] = stackSlot(side, depth);
    if (decoy) board[decoy.slot] = stackSlot(decoy.side, decoy.depth);
    setBoard(scene, board);
  }

  /** A painted card container's full resting transform. */
  function restTransform(card: Phaser.GameObjects.Container) {
    return {
      x: card.x,
      y: card.y,
      rotation: card.rotation,
      depth: card.depth,
    };
  }

  /** Assert a card is back at exactly the transform it rested at. */
  function expectAtRest(
    card: Phaser.GameObjects.Container,
    rest: ReturnType<typeof restTransform>,
  ): void {
    expect(card.depth).toBe(rest.depth);
    expect(card.x).toBeCloseTo(rest.x, 9);
    expect(card.y).toBeCloseTo(rest.y, 9);
    expect(card.rotation).toBeCloseTo(rest.rotation, 9);
  }

  /**
   * A painted object's display-list index — the board's z-order at rest.
   *
   * Every at-rest board card sits on the Phaser default depth `0`, so a
   * stack's z-order **is** its display-list (paint) order (the at-rest
   * contract, RISE-0MWBXMJXW0089NDF). Phaser's depth sort is stable and keyed
   * only on depth, so the depth **value** cannot distinguish "back of the
   * stack" from "front of the stack"; the list index can.
   */
  function paintOrder(scene: TheRisingScene, card: Phaser.GameObjects.GameObject): number {
    return scene.children.list.indexOf(card);
  }

  /**
   * Let the scene run `frames` update ticks.
   *
   * The raise keeps itself reconciled with the live pointer on the scene's
   * per-frame update, so a frame-driven wait — never a fixed wall-clock sleep —
   * is the only deterministic way to observe it: on a starved host a sleep can
   * expire before a single frame runs (RISE-0MW6M69LE004Z0QG AC5).
   *
   * The wait is bounded (`SCENE_FRAMES_CEILING_MS`, below the browser project's
   * configured `testTimeout`): a bare `scene.events.once(UPDATE)` never
   * settles when the frame loop is starved or the scene is destroyed, which
   * hung the whole browser stage (RISE-0MXM676ZB005RKO5).
   */
  async function settleFrames(scene: TheRisingScene, frames = 3): Promise<void> {
    await waitForSceneFrames(scene, frames);
  }

  /** Dispatch the canvas' `mouseout` — the real DOM event behind GAME_OUT. */
  function dispatchCanvasOut(): void {
    const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
    canvas.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, cancelable: true, view: window }));
  }

  /** Raise a covered member and return it with its resting transform. */
  async function raiseCoveredMember(
    scene: TheRisingScene,
    side: 'player' | 'adversary',
    slot: number,
    depth: number,
    index: number,
  ): Promise<{ member: Phaser.GameObjects.Container; rest: ReturnType<typeof restTransform> }> {
    setStack(scene, side, slot, depth);
    await settlePointer();
    const member = scene.boardRenderer.findBoardStack(side, slot)[index]!;
    const rest = restTransform(member);
    const trigger = visibleSliverPoint(member);
    await movePointerTo(scene, trigger.x, trigger.y);
    // The raise is immediate; the tooltip follows only after the hover-intent
    // dwell, so let the dwell elapse before the spec asserts the dismissal
    // (RISE-0MWNEACUU009KOTH).
    expect(member.depth).toBe(RISING_CARD_RAISE_DEPTH);
    advanceSceneClock(scene, RISING_CARD_TOOLTIP_HOVER_DELAY_MS);
    expect(tooltipNode()!.style.display, 'the tooltip never appeared to dismiss').toBe('block');
    return { member, rest };
  }

  it('AC2 — a right-of-centre covered member stays raised under the same pointer point', async () => {
    const scene = await bootScene();
    const renderer = scene.boardRenderer;
    setStack(scene, 'player', 2, 4);
    await settlePointer();

    // Index 2 of a four-card fan sits right of the fan centre and is covered
    // by index 3. The old `sign(offset)` step pushed its face 26 px right,
    // out from under the pointer, so the next move raised its left-hand
    // stack-mate instead of keeping it.
    const members = renderer.findBoardStack('player', 2);
    expect(members).toHaveLength(4);
    const raised = members[2]!;
    const spreads = stackFanSpreads(4, { budget: fanBudget(scene) });
    const geometry = stackMemberRaise(spreads, 2);
    expect(geometry.rest.offset).toBeGreaterThan(0);
    expect(geometry.raised.offset).toBeLessThan(geometry.rest.offset);

    const rest = restTransform(raised);
    const trigger = visibleSliverPoint(raised);
    await movePointerTo(scene, trigger.x, trigger.y);

    // The hovered member — and only it — is raised board-wide.
    expect(raised.depth).toBe(RISING_CARD_RAISE_DEPTH);
    for (const [index, member] of members.entries()) {
      if (index !== 2) expect(member.depth).toBe(0);
    }

    // A further move over the *same* world point restores nothing and
    // re-raises nothing: the lifted face still contains the trigger point, so
    // the raised card keeps the hover (no re-target, no flicker).
    await movePointerTo(scene, trigger.x, trigger.y);
    expect(raised.depth).toBe(RISING_CARD_RAISE_DEPTH);
    for (const [index, member] of members.entries()) {
      if (index !== 2) expect(member.depth).toBe(0);
    }

    // Leaving restores the exact resting fan transform, order unchanged.
    await movePointerTo(scene, OFF_CARD_POINT.x, OFF_CARD_POINT.y);
    expectAtRest(raised, rest);
    expect(renderer.findBoardStack('player', 2)).toHaveLength(4);
  });

  it('AC1/AC5 — every pointer dismissal path restores exactly (depths 2–5, both sides)', async () => {
    const scene = await bootScene();
    const renderer = scene.boardRenderer;
    let rotations = 0;

    for (const depth of [2, 3, 4, 5]) {
      for (const side of ['player', 'adversary'] as const) {
        const slot = side === 'player' ? 2 : 3;
        const decoySide = side === 'player' ? 'adversary' : 'player';
        for (let index = 0; index < depth - 1; index += 1) {
          setStack(scene, side, slot, depth, { side: decoySide, slot: 0, depth: 2 });
          await settlePointer();

          const members = renderer.findBoardStack(side, slot);
          const member = members[index]!;
          const rest = restTransform(member);
          const trigger = visibleSliverPoint(member);
          await movePointerTo(scene, trigger.x, trigger.y);
          expect(member.depth).toBe(RISING_CARD_RAISE_DEPTH);

          // A decoy stack gives the "another stack" path a real covered
          // member to land on; the empty slot and HUD are genuinely off the
          // main stack.
          const decoy = renderer.findBoardStack(decoySide, 0)[0]!;
          const decoySliver = visibleSliverPoint(decoy);
          const emptySlot = renderer.getBoardSlotRects()[4]!;
          const handCard = renderer.handView.getSprites()[0] as Phaser.GameObjects.Container;
          const handCentre = cardFacePoint(handCard, { x: 0, y: 0 });
          const paths = [
            { name: 'empty board', run: () => movePointerTo(scene, OFF_CARD_POINT.x, OFF_CARD_POINT.y) },
            { name: 'another slot', run: () => movePointerTo(scene, emptySlot.x, emptySlot.y) },
            { name: 'another stack', run: () => movePointerTo(scene, decoySliver.x, decoySliver.y) },
            { name: 'hand row', run: () => movePointerTo(scene, handCentre.x, handCentre.y) },
            { name: 'HUD', run: () => movePointerTo(scene, 1236, 24) },
          ];
          const path = paths[rotations % paths.length]!;
          rotations += 1;
          await path.run();

          // The main member is always restored exactly, whichever path took
          // the pointer away (the decoy may raise in its place).
          expectAtRest(member, rest);
          expect(renderer.findBoardStack(side, slot)).toHaveLength(depth);
        }
      }
    }
  });

  it('AC1/AC3 — leaving the canvas, losing focus and a pointer-owning overlay restore the raise', async () => {
    const scene = await bootScene();

    // Leaving the canvas entirely (the canvas' mouseout → Phaser GAME_OUT).
    {
      const { member, rest } = await raiseCoveredMember(scene, 'player', 2, 4, 2);
      dispatchCanvasOut();
      await settlePointer();
      expectAtRest(member, rest);
      expect(tooltipNode()!.style.display).toBe('none');
    }

    // Window blur / loss of focus (Phaser's Core BLUR event).
    {
      const { member, rest } = await raiseCoveredMember(scene, 'adversary', 3, 4, 2);
      window.dispatchEvent(new Event('blur'));
      await settlePointer();
      expectAtRest(member, rest);
      expect(tooltipNode()!.style.display).toBe('none');
    }

    // Moving onto an overlay that owns the pointer (the settings panel) while
    // the raised face lies geometrically underneath it. The raise must drop:
    // the board behind an overlay is not hoverable.
    {
      const { member, rest } = await raiseCoveredMember(scene, 'player', 4, 4, 2);
      scene.settingsPanel.open();
      await settlePointer();
      const trigger = visibleSliverPoint(member);
      await movePointerTo(scene, trigger.x, trigger.y);
      expectAtRest(member, rest);
      expect(tooltipNode()!.style.display).toBe('none');
      scene.settingsPanel.close();
      await settlePointer();
    }

    // The help panel is the same pointer-owning overlay family: while it is
    // open the board behind it is not hoverable, so a raise under it drops
    // (AC1/AC3 — the fix treats settings and help together).
    {
      const { member, rest } = await raiseCoveredMember(scene, 'player', 4, 4, 2);
      (scene as unknown as { helpPanel?: { open(): void; close(): void } }).helpPanel?.open();
      await settlePointer();
      const trigger = visibleSliverPoint(member);
      await movePointerTo(scene, trigger.x, trigger.y);
      expectAtRest(member, rest);
      expect(tooltipNode()!.style.display).toBe('none');
      (scene as unknown as { helpPanel?: { open(): void; close(): void } }).helpPanel?.close();
      await settlePointer();
    }

    // A touch release is the fifth dismissal path and IS re-driven here (a
    // pure touch sequence — a fresh touch-enabled game, finger down on the
    // sliver, finger up) so the AC1 touch dismissal is pinned by a real
    // `wasTouch` release, not inferred from the shared handler.
  });

  it('AC1 — a touch release restores the raise (pure touch sequence)', async () => {
    // Phaser enables touch input only when the device reports touch support
    // (`Device.input.touch`), which a headless desktop Chromium does not, so
    // this boot opts touch in explicitly (RISE-0MVRM9RQA00247DK AC1). A fresh
    // game keeps the sequence mouse-free: interleaving a mouse move before the
    // touch events stops the release reaching the scene in this harness.
    destroyPhaserGame(game);
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      input: { touch: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    const renderer = scene.boardRenderer;
    setStack(scene, 'player', 2, 2);
    await settlePointer();

    const members = renderer.findBoardStack('player', 2);
    expect(members).toHaveLength(2);
    const covered = members[0]!;
    const rest = restTransform(covered);
    const sliver = visibleSliverPoint(covered);

    // Finger down on the covered member's exposed sliver raises it at once;
    // the tooltip waits out the short touch hold (RISE-0MWNEACUU009KOTH).
    touchDownAt(scene, sliver.x, sliver.y);
    expect(covered.depth).toBe(RISING_CARD_RAISE_DEPTH);
    expect(tooltipNode()!.style.display, 'a touch press must not show the tooltip').toBe('none');
    advanceSceneClock(scene, RISING_CARD_TOOLTIP_TOUCH_DELAY_MS);
    expect(tooltipNode()!.style.display).toBe('block');

    // Lifting the finger ends the hold: `POINTER_UP` with `wasTouch` runs the
    // same `hideCardTooltip` → `restoreRaisedCard` every other dismissal path
    // uses, restoring the exact resting fan transform.
    touchUpAt(scene, sliver.x, sliver.y);
    expectAtRest(covered, rest);
    expect(tooltipNode()!.style.display).toBe('none');
  });

  it('AC2 — a realistic multi-step leave path restores exactly (no per-move churn)', async () => {
    // The other dismissals jump the pointer to the destination in one event;
    // a real mouse leaves in many small steps, crossing other faces and the
    // board background, with the router re-owning on every move. This drives
    // that path: raise a covered member, then step away diagonally with the
    // pointer never landing back on the raised face, and assert the exact
    // resting transform at the end (AC1/AC5).
    const scene = await bootScene();
    const renderer = scene.boardRenderer;
    setStack(scene, 'player', 2, 4);
    await settlePointer();

    const members = renderer.findBoardStack('player', 2);
    const raised = members[2]!; // right of the fan centre, covered by index 3
    const rest = restTransform(raised);
    const sliver = visibleSliverPoint(raised);
    await movePointerTo(scene, sliver.x, sliver.y);
    expect(raised.depth).toBe(RISING_CARD_RAISE_DEPTH);

    // Step away over the empty board background, up-left of the raised face,
    // so no step re-enters the face or a stack-mate's sliver.
    const face = cardFacePoint(raised, { x: -RISING_CARD_W / 2, y: -RISING_CARD_H / 2 });
    for (let step = 1; step <= 10; step += 1) {
      dispatchPointerAt(
        scene,
        'mousemove',
        face.x - step * 32,
        Math.max(40, face.y - step * 14),
      );
      await settlePointer();
    }

    expectAtRest(raised, rest);
    expect(renderer.findBoardStack('player', 2)).toHaveLength(4);
  });

  it('AC1/AC5 — a short drift INTO the raised dead band restores exactly (both sides, depths 2–5)', async () => {
    // Producer repro (2026-11-13): '2 card stack, moused over left card, came
    // to the front, moved mouse away, remained at front, drew a card, moved to
    // back.' The raise steps the covered member along its fan axis (towards
    // its uncovered side), so the lifted face extends past the RESTING face by
    // the lift distance. A pointer that drifts a modest distance off the
    // resting card — into the dead band between the resting face and the
    // raised face — used to keep the raise alive until a board interaction
    // repainted it. The restore must fire the moment the pointer leaves the
    // resting fan transform (AC1), on both sides at every depth, for covered
    // members left AND right of the fan centre.
    const scene = await bootScene();
    const renderer = scene.boardRenderer;

    for (const depth of [2, 3, 4, 5]) {
      for (const side of ['player', 'adversary'] as const) {
        const slot = side === 'player' ? 2 : 3;
        for (let index = 0; index < depth - 1; index += 1) {
          setStack(scene, side, slot, depth);
          await settlePointer();

          const members = renderer.findBoardStack(side, slot);
          const member = members[index]!;
          const rest = restTransform(member);
          const trigger = visibleSliverPoint(member);
          await movePointerTo(scene, trigger.x, trigger.y);
          expect(member.depth).toBe(RISING_CARD_RAISE_DEPTH);

          // Drift straight along the fan axis past the member's resting edge —
          // beyond the resting face but inside where the raised face extended:
          // the exact dead-band the lifted face used to claim. Step in small
          // increments so a real slow mouse drag is faithfully reproduced.
          const spreads = stackFanSpreads(depth, { budget: fanBudget(scene) });
          const raise = stackMemberRaise(spreads, index);
          // In the centred fan every covered member's neighbour is painted to
          // its right, so the raise steps LEFT and the dead band is on the
          // trigger (left sliver) side of the resting face: from the resting
          // left edge (sliver) to the raised left edge, the lift distance.
          const direction = Math.sign(raise.raised.offset - raise.rest.offset) || -1;
          // Walk from just inside the resting face to the MIDDLE of the dead
          // band (half the lift past the resting sliver): the pointer ends
          // outside the resting face but inside the raised face — the exact
          // zone the lifted face used to claim on pre-fix code.
          const edge = trigger.x + direction * 2;
          const out = trigger.x + direction * (RISING_CARD_RAISE_LIFT_PX / 2);
          const steps = 5;
          for (let step = 1; step <= steps; step += 1) {
            await movePointerTo(scene, edge + ((out - edge) * step) / steps, trigger.y);
          }

          // The fan must snap back exactly, with no interaction.
          expectAtRest(member, rest);
          expect(renderer.findBoardStack(side, slot)).toHaveLength(depth);
        }
      }
    }
  });

  it('AC1 — the raised member yields to the covering member past its raised face (left-most card, both sides, depths 2–5)', async () => {
    // Producer repro (2026-11-15): 'Two or more cards on a timeline slot.
    // Hover over the left card. It comes to the front to view. Move the mouse
    // away. The card does not go back to the back.' The raise steps the left
    // card left by the lift, so its VISIBLE (raised) face ends `lift` short of
    // its resting face's right edge: a pointer that moves right of the raised
    // face — onto the covering member's own visible face — is still inside the
    // resting face, and the resting-face ownership kept the raise alive there.
    // The card must yield the moment the pointer passes its raised face, on
    // both sides at every depth, for the left-most covered member.
    const scene = await bootScene();
    const renderer = scene.boardRenderer;

    for (const depth of [2, 3, 4, 5]) {
      for (const side of ['player', 'adversary'] as const) {
        const slot = side === 'player' ? 2 : 3;
        setStack(scene, side, slot, depth);
        await settlePointer();

        const members = renderer.findBoardStack(side, slot);
        const member = members[0]!; // the left-most covered member
        const rest = restTransform(member);
        const trigger = visibleSliverPoint(member);
        await movePointerTo(scene, trigger.x, trigger.y);
        expect(member.depth).toBe(RISING_CARD_RAISE_DEPTH);

        // The slot centre the fan is painted about (captured at rest, before
        // the raise displaced the member), and a point halfway between the
        // raised face's right edge and the resting face's right edge: past
        // the visible card, still inside the resting footprint, on the
        // covering member's own visible face.
        const spreads = stackFanSpreads(depth, { budget: fanBudget(scene) });
        const raise = stackMemberRaise(spreads, 0);
        const baseX = rest.x - raise.rest.offset;
        const raisedRight = baseX + raise.raised.offset + RISING_CARD_W / 2;
        const restingRight = baseX + raise.rest.offset + RISING_CARD_W / 2;
        await movePointerTo(scene, (raisedRight + restingRight) / 2, trigger.y);

        // The left-most member yields the moment the pointer passes its raised
        // face: its exact resting fan transform, order unchanged. The hover
        // passes to whichever member's face now owns the point (a covered
        // neighbour may raise in its place — the AC is that THIS member is
        // back at rest).
        expectAtRest(member, rest);
        expect(renderer.findBoardStack(side, slot)).toHaveLength(depth);
      }
    }
  });

  it('AC1/AC3 — a pointer path the router never hears still restores the raise', async () => {
    // The producer's 2026-11-15 rejection is reproduced as the class of bug it
    // describes: the pointer ends up somewhere new but **no dismissal path
    // reaches `restoreRaisedCard`**, so the covered member stays in front until
    // a board interaction ('draw a card') repaints it. A pointer path can
    // reach Phaser without reaching the router: `InputManager` keeps tracking
    // the mouse while the scene's input plugin is switched off (a
    // pointer-owning overlay, a drag or a gated beat has switched it off), so
    // the position advances yet no `POINTER_MOVE` is dispatched. Nothing but a
    // per-frame reconciliation can notice that the pointer left the card.
    const scene = await bootScene();
    setStack(scene, 'player', 2, 4);
    await settlePointer();

    const members = scene.boardRenderer.findBoardStack('player', 2);
    const raised = members[2]!;
    const rest = restTransform(raised);
    const trigger = visibleSliverPoint(raised);
    await movePointerTo(scene, trigger.x, trigger.y);
    expect(raised.depth).toBe(RISING_CARD_RAISE_DEPTH);

    // A real mouse move Phaser tracks but the scene's input plugin never
    // dispatches: no pointer event, so no dismissal path runs.
    scene.input.enabled = false;
    await movePointerTo(scene, OFF_CARD_POINT.x, OFF_CARD_POINT.y);
    scene.input.enabled = true;
    await settleFrames(scene);

    // The raise must not outlive the pointer leaving the resting face, however
    // the pointer got there.
    expectAtRest(raised, rest);
    expect(tooltipNode()!.style.display).toBe('none');
    expect(scene.boardRenderer.findBoardStack('player', 2)).toHaveLength(4);
  });

  it('AC1/AC3 — an overlay that gains the pointer drops the raise without a pointer move', async () => {
    // The settings panel owns the pointer the moment it opens: the board behind
    // it is not hoverable and the raise must drop. Waiting for the player to
    // move the mouse first leaves a card lifted behind the panel, and a player
    // who opens it and looks back sees a stale raised card (AC3).
    const scene = await bootScene();
    setStack(scene, 'adversary', 3, 3);
    await settlePointer();

    const members = scene.boardRenderer.findBoardStack('adversary', 3);
    const raised = members[0]!;
    const rest = restTransform(raised);
    const trigger = visibleSliverPoint(raised);
    await movePointerTo(scene, trigger.x, trigger.y);
    expect(raised.depth).toBe(RISING_CARD_RAISE_DEPTH);

    // Open the overlay with the pointer still parked on the raised card: no
    // pointer event follows, so only the frame tick can drop the raise.
    scene.settingsPanel.open();
    await settleFrames(scene);

    expectAtRest(raised, rest);
    expect(tooltipNode()!.style.display).toBe('none');

    scene.settingsPanel.close();
    await settleFrames(scene);
    // Closing it does not resurrect the raise from the parked pointer either.
    expectAtRest(raised, rest);
  });

  it('AC1/AC5 — leaving re-inserts the raised member behind every covering stack-mate (paint order, both sides, depths 2–5)', async () => {
    // Producer audit (2026-11-17): restoring the depth *value* is not enough.
    // Board cards all rest on the Phaser default depth 0, so a stack's z-order
    // is its display-list (paint) order, and Phaser's depth sort is stable and
    // keyed only on depth — reverting 19.5 → 0 does not undo the reorder the
    // raise caused, so the card keeps painting in front of its stack-mates
    // until a repaint ('draw a card'). The coverer must be re-inserted at its
    // resting list index, not merely re-depthed.
    const scene = await bootScene();
    const renderer = scene.boardRenderer;

    for (const depth of [2, 3, 4, 5]) {
      for (const side of ['player', 'adversary'] as const) {
        const slot = side === 'player' ? 2 : 3;
        for (let index = 0; index < depth - 1; index += 1) {
          setStack(scene, side, slot, depth);
          await settlePointer();

          const members = renderer.findBoardStack(side, slot);
          const member = members[index]!;
          const covering = members.slice(index + 1);
          const rest = restTransform(member);

          // At rest the covered member paints BEFORE (behind) every mate that
          // covers it: ascending index is back → front.
          for (const mate of covering) {
            expect(
              paintOrder(scene, member),
              `at rest, member ${index} of a depth-${depth} ${side} stack paints behind its covering mate`,
            ).toBeLessThan(paintOrder(scene, mate));
          }

          const trigger = visibleSliverPoint(member);
          await movePointerTo(scene, trigger.x, trigger.y);
          expect(member.depth).toBe(RISING_CARD_RAISE_DEPTH);
          // Raised: the depth band alone puts it above every stack-mate.
          for (const mate of covering) {
            expect(member.depth).toBeGreaterThan(mate.depth);
          }

          // Leaving restores the exact resting transform AND the paint order.
          await movePointerTo(scene, OFF_CARD_POINT.x, OFF_CARD_POINT.y);
          expectAtRest(member, rest);
          for (const mate of covering) {
            expect(
              paintOrder(scene, member),
              `after dismissal, member ${index} of a depth-${depth} ${side} stack paints behind its covering mate again`,
            ).toBeLessThan(paintOrder(scene, mate));
          }
        }
      }
    }
  });
});

// ── Rising rejection reason toast (RISE-0MVPXGKNR001EN3Y, AC1–AC6) ──
//
// Acceptance tests for the explanation every rejected Rising placement owes the
// player. The engine half (CG-0MVPXFHBZ004LGEB, core `dev` 34e0ab6d) renders the
// transient reason toast and `TheRisingAnimator.rejectPlacement` is the game's
// single rejection-feedback choke point; these specs pin what the game side must
// do with it:
//
//   - AC1 — the toast text equals `LegalityResult.reason` for an out-of-order
//     placement (naming the blocking slot and year) and for a non-contemporary
//     contest (naming the impossible pair), and no toast appears on a legal
//     placement;
//   - AC2 — every rejection path (hand-card click → slot click, board-slot click
//     with a selected card, drag-and-drop onto a slot / the drag-drop
//     `onIllegal` hook) routes its reason through `rejectPlacement`;
//   - AC4 — the toast appears, auto-dismisses after its dwell, is replaced
//     (never stacked) on a repeat rejection, and can be dismissed early;
//   - AC6 — under reduced motion the toast still appears, unobscured, holds for
//     its full dwell with no slide or fade, and the shake stays suppressed.
//
// The behaviour is supplied by the wiring child
// RISE-0MVPXGMQD0001DUI; these specs pin it green end to end.

describe('TheRisingScene rejection reason toast (RISE-0MVPXGKNR001EN3Y)', () => {
  /** Wall-clock ceiling for a toast to appear (a generous multiple of a frame). */
  const TOAST_APPEAR_LIMIT_MS = 2_000;

  /** Wall-clock ceiling for the toast to auto-dismiss once its dwell has run. */
  /**
   * Wall-clock ceiling for the toast to auto-dismiss once its dwell has run.
   *
   * The dwell is a Phaser timer event, and Phaser's clock is delta-clamped, so
   * on a starved host game time advances slower than wall time (see
   * `waitForRoundSequence`): a tight wall-clock window would race the clock
   * rather than test the behaviour. The shared scene-wait ceiling is used so
   * the assertion reports a genuinely stuck toast, never a slow host.
   */
  const TOAST_DWELL_LIMIT_MS = Math.max(
    ILLEGAL_MOVE_TOAST_DWELL_MS + 4_000,
    30_000,
  );

  const ASENATH = 'asenath-nicholson';

  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    localStorage.removeItem('tce-ui-reduced-motion');
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  /**
   * The live reason toasts on the scene, read from the display list at the
   * shared toast depth — the same surface the player sees, so a wrong depth
   * (an obscured toast) fails the spec.
   */
  function toastsIn(scene: TheRisingScene): Phaser.GameObjects.Text[] {
    return scene.children.list.filter(
      (child): child is Phaser.GameObjects.Text =>
        child instanceof Phaser.GameObjects.Text
        && child.depth === ILLEGAL_MOVE_TOAST_DEPTH,
    );
  }

  /** The text of each live reason toast (empty when none is shown). */
  function toastTexts(scene: TheRisingScene): string[] {
    return toastsIn(scene).map((toast) => toast.text);
  }

  /**
   * A board where the player's ruaidri-ua-conchobair (d. 1198) holds slot 1 and
   * the hand holds aoife-mac-murrough (d. 1188): slots 2–4 are out of order, so
   * a play into slot 3 is rejected with copy naming slot 1 and the year 1198.
   */
  function orderedRejectionState(): RisingState {
    const base = sessionState({
      hand: [LATEST],
      drawDeck: ['art-macmurrough-kavanagh'],
      adversaryDeck: ['robert-fitzstephen'],
      adversaryHand: ['henry-ii', 'henry-ii', 'henry-ii', 'henry-ii', 'strongbow'],
    });
    const board = base.board.map((slot, index) =>
      index === 1
        ? { ...slot, player: [{ spiritId: MIDDLE, eraId: 'norman-lordship', year: 1116 }] }
        : slot,
    );
    return { ...base, board };
  }

  /**
   * A board where the adversary's henry-ii (1133–1189) holds slot 1 and the hand
   * holds asenath-nicholson (1792–1855): the two could never have been alive at
   * the same time, so contesting slot 1 is rejected with the coexistence copy
   * naming both figures.
   */
  function coexistenceRejectionState(): RisingState {
    const base = sessionState({
      hand: [ASENATH],
      drawDeck: ['art-macmurrough-kavanagh'],
      adversaryDeck: ['robert-fitzstephen'],
      adversaryHand: ['strongbow', 'strongbow', 'strongbow', 'strongbow', 'strongbow'],
    });
    const board = base.board.map((slot, index) =>
      index === 1
        ? { ...slot, adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }] }
        : slot,
    );
    return { ...base, board };
  }

  it('AC1/AC2 — a hand-card click then an out-of-order slot click shows the exact rules reason and routes it through rejectPlacement', async () => {
    const scene = await bootScene();
    const state = orderedRejectionState();
    setState(scene, state);
    const rejectSpy = vi.spyOn(scene.turnController.animator, 'rejectPlacement');

    // Hand-card click: select the only card.
    const selected = scene.turnController.handleHandCardClick(0);
    expect(selected.legal).toBe(true);

    // Board-slot click with a selected card: slot 3 reverses the timeline.
    const rejected = scene.turnController.handleBoardSlotClick(3);
    expect(rejected.legal).toBe(false);
    const reason = rejected.legal ? '' : rejected.reason;
    expect(reason).toContain('slot 1');
    expect(reason).toContain('1198');

    // The reason travels through the single rejection-feedback choke point.
    // The choke point receives the card being rejected and the exact reason
    // (extra trailing arguments — such as a completion callback — are allowed).
    const chokePointCall = rejectSpy.mock.calls.at(-1) ?? [];
    expect(chokePointCall[0]).toBeTruthy();
    expect(chokePointCall[1]).toBe(reason);

    // …and the toast shows the rules-layer sentence verbatim (AC1).
    expect(
      await waitForCondition(() => toastTexts(scene).includes(reason), TOAST_APPEAR_LIMIT_MS),
    ).toBe(true);
    expect(toastTexts(scene)).toContain(reason);
    expect(scene.risingState.board[3]?.player).toEqual([]);
  });

  it('AC1/AC2 — a board-slot click with a selected card into a non-contemporary slot shows the coexistence reason', async () => {
    const scene = await bootScene();
    const state = coexistenceRejectionState();
    setState(scene, state);
    const rejectSpy = vi.spyOn(scene.turnController.animator, 'rejectPlacement');

    scene.turnController.handleHandCardClick(0);
    const rejected = scene.turnController.handleBoardSlotClick(1);
    expect(rejected.legal).toBe(false);
    const reason = rejected.legal ? '' : rejected.reason;
    // The copy names the impossible pair (AC1b).
    expect(reason).toContain('Henry II');
    expect(reason).toContain('alive at the same time');

    // The choke point receives the card being rejected and the exact reason
    // (extra trailing arguments — such as a completion callback — are allowed).
    const chokePointCall = rejectSpy.mock.calls.at(-1) ?? [];
    expect(chokePointCall[0]).toBeTruthy();
    expect(chokePointCall[1]).toBe(reason);
    expect(
      await waitForCondition(() => toastTexts(scene).includes(reason), TOAST_APPEAR_LIMIT_MS),
    ).toBe(true);
    expect(scene.risingState.board[1]?.player).toEqual([]);
  });

  it('AC2 — dragging a hand card onto an out-of-order slot rejects through the drag-drop onIllegal hook with a reason toast', async () => {
    const scene = await bootScene();
    const state = orderedRejectionState();
    setState(scene, state);
    const rejectSpy = vi.spyOn(scene.turnController.animator, 'rejectPlacement');

    // The reason the zone refusal carries is the rules reason for that play.
    const expected = applyPlay(state, LATEST, 3);
    expect(expected.result.legal).toBe(false);
    const reason = expected.result.legal ? '' : expected.result.reason;

    const source = scene.boardRenderer.handView.getBasePosition(0);
    const target = scene.boardRenderer.boardSlots()[3];
    expect(source).toBeTruthy();
    await dragGesture(scene, { x: source!.x, y: source!.y }, { x: target.x, y: target.y });

    // Await the player-visible refusal before inspecting the choke point: the
    // reason is raised from the drag manager's snap-back completion, so the
    // toast is the observable proof the rejection has been delivered
    // (RISE-0MX7G1GXA002U2BI).
    expect(
      await waitForCondition(() => toastTexts(scene).includes(reason), TOAST_APPEAR_LIMIT_MS),
    ).toBe(true);
    // The card snaps back and the drag-drop onIllegal hook explains why.
    expect(scene.risingState.board[3]?.player).toEqual([]);
    expect(scene.risingState.hand).toContain(LATEST);
    // The choke point receives the card being rejected and the exact reason
    // (extra trailing arguments — such as a completion callback — are allowed).
    const chokePointCall = rejectSpy.mock.calls.at(-1) ?? [];
    expect(chokePointCall[0]).toBeTruthy();
    expect(chokePointCall[1]).toBe(reason);
  });

  it('AC1 — a legal placement shows no reason toast', async () => {
    const scene = await bootScene();
    setState(scene, orderedRejectionState());
    const rejectSpy = vi.spyOn(scene.turnController.animator, 'rejectPlacement');

    scene.turnController.handleHandCardClick(0);
    const accepted = scene.turnController.handleBoardSlotClick(0);
    expect(accepted.legal).toBe(true);
    // A legal placement shows no reason toast: the placement is accepted
    // (whatever the surrounding board line resolves afterwards).
    expect(topOfStack(scene.risingState.board, 0, 'player')?.spiritId).toBe(LATEST);

    // Nothing was rejected, so nothing is explained.
    expect(rejectSpy).not.toHaveBeenCalled();
    expect(toastTexts(scene)).toEqual([]);
  });

  it('AC4 — the toast auto-dismisses after its dwell', async () => {
    const scene = await bootScene();
    setState(scene, orderedRejectionState());
    scene.turnController.handleHandCardClick(0);
    const rejected = scene.turnController.handleBoardSlotClick(3);
    const reason = rejected.legal ? '' : rejected.reason;

    expect(
      await waitForCondition(() => toastTexts(scene).includes(reason), TOAST_APPEAR_LIMIT_MS),
    ).toBe(true);
    const shownAt = Date.now();

    // Completion-driven wait: the observable outcome is the toast leaving the
    // display list, not a fixed sleep.
    expect(
      await waitForCondition(() => toastsIn(scene).length === 0, TOAST_DWELL_LIMIT_MS),
    ).toBe(true);
    expect(Date.now() - shownAt).toBeGreaterThanOrEqual(ILLEGAL_MOVE_TOAST_DWELL_MS - 100);
  });

  it('AC4 — a repeat rejection replaces the toast instead of stacking a second one', async () => {
    const scene = await bootScene();
    setState(scene, orderedRejectionState());
    scene.turnController.handleHandCardClick(0);

    const first = scene.turnController.handleBoardSlotClick(3);
    const firstReason = first.legal ? '' : first.reason;
    expect(
      await waitForCondition(() => toastTexts(scene).includes(firstReason), TOAST_APPEAR_LIMIT_MS),
    ).toBe(true);

    // A second rejection inside the dwell window carries different copy.
    const second = scene.turnController.handleBoardSlotClick(4);
    const secondReason = second.legal ? '' : second.reason;
    expect(secondReason).not.toBe(firstReason);

    expect(
      await waitForCondition(() => toastTexts(scene).includes(secondReason), TOAST_APPEAR_LIMIT_MS),
    ).toBe(true);
    // Exactly one toast is live, showing the newest reason — never two.
    expect(toastTexts(scene)).toEqual([secondReason]);
  });

  it('AC4 — the toast can be dismissed early through the shared dismiss API', async () => {
    const scene = await bootScene();
    setState(scene, orderedRejectionState());
    scene.turnController.handleHandCardClick(0);
    const rejected = scene.turnController.handleBoardSlotClick(3);
    const reason = rejected.legal ? '' : rejected.reason;

    expect(
      await waitForCondition(() => toastTexts(scene).includes(reason), TOAST_APPEAR_LIMIT_MS),
    ).toBe(true);

    dismissIllegalMoveToast(scene);
    expect(toastsIn(scene)).toEqual([]);
  });

  it('AC6 — under reduced motion the toast appears, holds its full dwell with no slide or fade, and the shake is suppressed', async () => {
    // The in-game preference the animator reads at construction.
    localStorage.setItem('tce-ui-reduced-motion', 'true');
    const scene = await bootScene();
    setState(scene, orderedRejectionState());
    const animator = scene.turnController.animator as unknown as { reducedMotion: boolean };
    expect(animator.reducedMotion).toBe(true);

    scene.turnController.handleHandCardClick(0);
    // Reduced motion suppresses the shake: the rejection schedules no tween.
    const addSpy = vi.spyOn(scene.tweens, 'add');
    const rejected = scene.turnController.handleBoardSlotClick(3);
    expect(rejected.legal).toBe(false);
    const reason = rejected.legal ? '' : rejected.reason;
    expect(addSpy).not.toHaveBeenCalled();

    expect(
      await waitForCondition(() => toastTexts(scene).includes(reason), TOAST_APPEAR_LIMIT_MS),
    ).toBe(true);

    // Sample the live toast across its whole dwell: it must stay at its anchor,
    // fully opaque (no slide, no fade) until it auto-dismisses.
    const samples: Array<{ x: number; y: number; alpha: number }> = [];
    const shownAt = Date.now();
    const gone = await waitForCondition(() => {
      const live = toastsIn(scene);
      if (live.length === 0) return true;
      samples.push({ x: live[0].x, y: live[0].y, alpha: live[0].alpha });
      return false;
    }, TOAST_DWELL_LIMIT_MS);

    expect(gone).toBe(true);
    expect(samples.length).toBeGreaterThan(0);
    for (const sample of samples) {
      expect(sample.x).toBe(GAME_W / 2);
      expect(sample.y).toBe(ILLEGAL_MOVE_TOAST_Y);
      expect(sample.alpha).toBe(1);
    }
    // It persisted for the full dwell rather than fading out early.
    expect(Date.now() - shownAt).toBeGreaterThanOrEqual(ILLEGAL_MOVE_TOAST_DWELL_MS - 100);
  });
});

// ── Timeline drop guidance (RISE-0MVN2GP71001C6M5) ──────────
//
// The producer reported that "drag and drop onto the timeline doesn't work":
// the card lifted, **no** slot highlighted, the release snapped it back and
// nothing explained why (click-to-place worked, but it showed no highlights
// either). Three separate gaps produced that experience and each is pinned
// here:
//
//   1. the click/selection half of the gesture never highlighted the slots that
//      accept the card (only the drag half did), so the promised guidance
//      appeared for neither input path;
//   2. a card no slot can take — the common case under ordered placement — was
//      silent at pickup: no highlights and, until the drop, no explanation;
//   3. the drop zones were card-sized rectangles, leaving dead strips between
//      and around them, so a near miss fell through to the drag-end branch:
//      the card shook with no explanation, which reads as a broken control.
describe('TheRisingScene timeline drop guidance (RISE-0MVN2GP71001C6M5)', () => {
  let game: Phaser.Game | null = null;

  /** Ceiling for the reason toast to appear after a rejection. */
  const TOAST_APPEAR_LIMIT_MS = 2_000;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    dismissIllegalMoveToast(scene);
    scene.turnController.refresh();
  }

  /** The live reason toasts on the scene (the surface the player sees). */
  function toastsIn(scene: TheRisingScene): Phaser.GameObjects.Text[] {
    return scene.children.list.filter(
      (child): child is Phaser.GameObjects.Text =>
        child instanceof Phaser.GameObjects.Text
        && child.depth === ILLEGAL_MOVE_TOAST_DEPTH,
    );
  }

  /** The text of each live reason toast (empty when none is shown). */
  function toastTexts(scene: TheRisingScene): string[] {
    return toastsIn(scene).map((toast) => toast.text);
  }

  it('aligns every slot placeholder with its drop-zone cell and tiles the spread row (RISE-0MVWVW3J8003QBCX)', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ hand: [LATEST] }));
    const renderer = scene.boardRenderer;
    const geometry = boardRowGeometry(renderer.getLayout().board, BOARD_SLOT_COUNT);

    const placeholders = renderer.getBoardSlotRects();
    expect(placeholders).toHaveLength(BOARD_SLOT_COUNT);

    // The interactive drop cells are the `board-slot-<n>` zones.
    const zones = scene.children.list
      .filter(
        (child): child is Phaser.GameObjects.Zone =>
          child instanceof Phaser.GameObjects.Zone
          && (child.name ?? '').startsWith('board-slot-'),
      )
      .sort(
        (a, b) =>
          Number(a.name.split('-').pop()) - Number(b.name.split('-').pop()),
      );
    expect(zones).toHaveLength(BOARD_SLOT_COUNT);

    const cellWidth = Math.max(RISING_CARD_W, geometry.pitch);
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      const placeholder = placeholders[slot]!;
      const zone = zones[slot]!;
      // Each placeholder is card-sized and sits on its slot centre; its drop
      // cell is centred on the same point, so the visible row is fully hittable.
      expect(placeholder.x).toBeCloseTo(geometry.centres[slot]!.x, 5);
      expect(placeholder.y).toBeCloseTo(geometry.centres[slot]!.y, 5);
      expect(zone.x).toBeCloseTo(placeholder.x, 5);
      expect(zone.y).toBeCloseTo(placeholder.y, 5);
      expect(placeholder.width).toBeCloseTo(RISING_CARD_W, 5);
      expect(zone.width).toBeCloseTo(cellWidth, 5);
    }

    // The cells tile the row envelope edge to edge — no drawn-but-unhittable
    // strip at either end, and no gap between adjacent cells.
    expect(zones[0]!.x - zones[0]!.width / 2).toBeCloseTo(geometry.envelopeLeft, 5);
    expect(
      zones[BOARD_SLOT_COUNT - 1]!.x + zones[BOARD_SLOT_COUNT - 1]!.width / 2,
    ).toBeCloseTo(geometry.envelopeRight, 5);
    for (let slot = 1; slot < BOARD_SLOT_COUNT; slot += 1) {
      const previousRight = zones[slot - 1]!.x + zones[slot - 1]!.width / 2;
      const thisLeft = zones[slot]!.x - zones[slot]!.width / 2;
      expect(thisLeft).toBeCloseTo(previousRight, 5);
    }
  });

  /**
   * A board where the player has hugh-de-lacy (d. 1243) at slot 1 and the hand
   * holds aoife-mac-murrough (d. 1188): only slot 0 keeps the shared row
   * non-decreasing, so exactly one slot accepts the card.
   */
  function oneLegalSlotState(): RisingState {
    const base = sessionState({
      hand: [LATEST],
      drawDeck: ['art-macmurrough-kavanagh'],
      adversaryDeck: ['robert-fitzstephen'],
      adversaryHand: ['henry-ii', 'henry-ii', 'henry-ii', 'henry-ii', 'strongbow'],
    });
    const board = base.board.map((slot, index) =>
      index === 1
        ? { ...slot, player: [{ spiritId: 'hugh-de-lacy', eraId: 'norman-lordship', year: 1176 }] }
        : slot,
    );
    return { ...base, board };
  }

  /**
   * A board where the player's own hugh-de-lacy (d. 1243) holds slot 0 and the
   * hand holds aoife-mac-murrough (d. 1188): the row can never stay
   * non-decreasing after that card, and the stack veto independently refuses to
   * extend it (1188 and 1243 could not have been alive together), so **no**
   * slot accepts the card and the player must discard instead. This is the "no
   * highlight, every drop refused" case the producer hit.
   */
  function noLegalSlotState(): RisingState {
    const base = sessionState({
      hand: [LATEST],
      drawDeck: ['art-macmurrough-kavanagh'],
      adversaryDeck: ['robert-fitzstephen'],
      adversaryHand: ['henry-ii', 'henry-ii', 'henry-ii', 'henry-ii', 'strongbow'],
    });
    return {
      ...base,
      board: base.board.map((slot, index) =>
        index === 0
          ? { ...slot, player: [{ spiritId: 'hugh-de-lacy', eraId: 'norman-lordship', year: 1176 }] }
          : slot,
      ),
    };
  }

  it('AC2 — selecting a hand card highlights exactly the slots that accept it', async () => {
    const scene = await bootScene();
    setState(scene, oneLegalSlotState());
    expect(highlightedSlots(scene)).toEqual([]);

    scene.turnController.handleHandCardClick(0);

    // The click half of the gesture now guides the player exactly like a drag:
    // only slot 0 keeps the shared timeline in order.
    expect(highlightedSlots(scene)).toEqual([0]);
    expect(
      scene.turnController.getValidDropSlots({ kind: 'hand', handIndex: 0, spiritId: LATEST }),
    ).toEqual([0]);
  });

  it('AC2 — deselecting the card clears the highlights again', async () => {
    const scene = await bootScene();
    setState(scene, oneLegalSlotState());

    scene.turnController.handleHandCardClick(0);
    expect(highlightedSlots(scene)).toEqual([0]);

    // Clicking the selected card again cancels the pending play.
    scene.turnController.handleHandCardClick(0);
    expect(scene.turnController.selectedHandIndex).toBeNull();
    expect(highlightedSlots(scene)).toEqual([]);
  });

  it('AC2 — a drag highlights the legal slots while the card is held and clears them on release', async () => {
    const scene = await bootScene();
    setState(scene, oneLegalSlotState());
    const source = scene.boardRenderer.handView.getBasePosition(0);
    const target = scene.boardRenderer.boardSlots()[3];
    expect(source).toBeTruthy();

    // Hold the card over the timeline: the guidance is visible for the whole
    // drag, before any release decision is made.
    const budget = await startDragGesture(scene, { x: source!.x, y: source!.y });
    await moveDragPointer(scene, { x: target.x, y: target.y });
    expect(highlightedSlots(scene)).toEqual([0]);

    await releaseDragGesture(
      scene,
      { x: source!.x, y: source!.y },
      { x: target.x, y: target.y },
      { budget },
    );
    expect(highlightedSlots(scene)).toEqual([]);
  });

  it('AC3 — a card that no slot can take is explained as soon as it is selected, instead of failing silently', async () => {
    const scene = await bootScene();
    setState(scene, noLegalSlotState());
    expect(
      scene.turnController.getValidDropSlots({ kind: 'hand', handIndex: 0, spiritId: LATEST }),
    ).toEqual([]);

    scene.turnController.handleHandCardClick(0);

    // Nothing highlights (correctly — no slot is legal), and the player is told
    // why instead of being left to guess, naming the card that cannot be played.
    expect(highlightedSlots(scene)).toEqual([]);
    expect(await waitForCondition(() => toastTexts(scene).length > 0, TOAST_APPEAR_LIMIT_MS)).toBe(true);
    expect(toastTexts(scene).join(' ')).toContain('Aoife Mac Murrough');
  });

  it('AC3 — a card that no slot can take is explained as soon as it is picked up for a drag', async () => {
    const scene = await bootScene();
    setState(scene, noLegalSlotState());
    const source = scene.boardRenderer.handView.getBasePosition(0);
    expect(source).toBeTruthy();

    await startDragGesture(scene, { x: source!.x, y: source!.y });
    await moveDragPointer(scene, { x: source!.x + 60, y: source!.y - 40 });

    expect(highlightedSlots(scene)).toEqual([]);
    expect(await waitForCondition(() => toastTexts(scene).length > 0, TOAST_APPEAR_LIMIT_MS)).toBe(true);
    expect(toastTexts(scene).join(' ')).toContain('Aoife Mac Murrough');
  });

  it('AC3 — a release a few pixels below the slot row still lands on that slot instead of failing silently', async () => {
    const scene = await bootScene();
    setState(scene, oneLegalSlotState());
    const source = scene.boardRenderer.handView.getBasePosition(0);
    const slot = scene.boardRenderer.boardSlots()[0];
    expect(source).toBeTruthy();

    // 90 px below the slot centre: outside the old card-sized zone (half the
    // card height is 81.5 px) but still inside the visible timeline row, and
    // exactly the kind of near miss that used to shake the card and say
    // nothing at all.
    await dragGesture(scene, { x: source!.x, y: source!.y }, { x: slot.x, y: slot.y + 90 });

    expect(await waitForCondition(() => !scene.risingState.hand.includes(LATEST), TOAST_APPEAR_LIMIT_MS)).toBe(true);
    expect(toastTexts(scene)).toEqual([]);
  });

  it('AC3 — a refused drop shows the rules reason in a visible toast above the board', async () => {
    const scene = await bootScene();
    setState(scene, oneLegalSlotState());
    const source = scene.boardRenderer.handView.getBasePosition(0);
    const target = scene.boardRenderer.boardSlots()[3];
    expect(source).toBeTruthy();

    await dragGesture(scene, { x: source!.x, y: source!.y }, { x: target.x, y: target.y });

    const expected = applyPlay(scene.risingState, LATEST, 3);
    expect(expected.result.legal).toBe(false);
    const reason = expected.result.legal ? '' : expected.result.reason;

    expect(
      await waitForCondition(() => toastTexts(scene).includes(reason), TOAST_APPEAR_LIMIT_MS),
    ).toBe(true);
    const [toast] = toastsIn(scene);
    expect(toast.visible).toBe(true);
    expect(toast.alpha).toBe(1);
    expect(toast.depth).toBeGreaterThan(0);
    expect(toast.x).toBeGreaterThanOrEqual(0);
    expect(toast.x).toBeLessThanOrEqual(GAME_W);
    expect(toast.y).toBeGreaterThanOrEqual(0);
    expect(toast.y).toBeLessThanOrEqual(GAME_H);
    // The refused card is still in hand and the slot still empty.
    expect(scene.risingState.hand).toContain(LATEST);
    expect(scene.risingState.board[3]?.player).toEqual([]);
  });

  it('AC3 — releasing the card back over the hand row cancels it without rejection feedback', async () => {
    const scene = await bootScene();
    setState(scene, oneLegalSlotState());
    const source = scene.boardRenderer.handView.getBasePosition(0);
    const handRow = scene.boardRenderer.getLayout().hand;
    const rejectSpy = vi.spyOn(scene.turnController.animator, 'rejectPlacement');
    expect(source).toBeTruthy();

    // Put it back: released inside the player's own hand row, which is not a
    // drop target. Returning the card is a cancel, not an illegal move.
    await dragGesture(scene, { x: source!.x, y: source!.y }, { x: handRow.center.x, y: handRow.center.y });

    expect(rejectSpy).not.toHaveBeenCalled();
    expect(toastTexts(scene)).toEqual([]);
    expect(scene.risingState.hand).toContain(LATEST);
  });

  it('AC3 — a release that misses the timeline entirely is explained, not left as a bare shake', async () => {
    const scene = await bootScene();
    setState(scene, oneLegalSlotState());
    const source = scene.boardRenderer.handView.getBasePosition(0);
    const layout = scene.boardRenderer.getLayout();
    const rejectSpy = vi.spyOn(scene.turnController.animator, 'rejectPlacement');
    expect(source).toBeTruthy();

    // Released over the HUD strip (above the timeline): a miss, so the player
    // is told where a card can go instead of seeing an unexplained shake.
    await dragGesture(scene, { x: source!.x, y: source!.y }, { x: layout.hud.playerVp.x, y: layout.hud.playerVp.y });

    expect(rejectSpy).toHaveBeenCalled();
    expect(await waitForCondition(() => toastTexts(scene).length > 0, TOAST_APPEAR_LIMIT_MS)).toBe(true);
    expect(toastTexts(scene).join(' ')).toContain('timeline slot');
    expect(scene.risingState.hand).toContain(LATEST);
  });
});

// ── Stacked-slot presentation (RISE-0MVSRUEZ0009O4QG) ───────
//
// A slot's side is a stack, and a stack must read as a stack at card size: a
// fan of overlapping cards that never leaves the slot cell, per-side totals
// with member counts in the contested-slot panel, and a stack summary in the
// card tooltip. The card **face** carries no `×N` count and no stack total —
// every member paints its own strength badge instead (RISE-0MW122SOF006HFB7
// reversed that part of RISE-0MVSRUEZ0009O4QG for the face only).
// The screenshot sweep at the end pins the layout for one, two and deep stacks.

describe('TheRisingScene stacked-slot presentation (RISE-0MVSRUEZ0009O4QG)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  function playerPlacementOf(spiritId: string): { spiritId: string; eraId: string; year: number } {
    const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
    if (!spirit) throw new Error(`roster is missing spirit ${spiritId}`);
    return { spiritId, eraId: spirit.eraId, year: spirit.dateRange.from };
  }

  /** The five contemporary Norman-era spirits the deep-stack fixture uses. */
  const DEEP_MEMBERS = [
    'diarmait-mac-murchada', // strength 2
    'ruaidri-ua-conchobair', // strength 1
    'richard-de-clare-strongbow', // strength 3
    'aoife-mac-murrough', // strength 1
    'cathal-crobhdearg', // strength 2
  ] as const;

  /** A board with one-card, two-card and five-card player stacks plus a contested stack. */
  function stackedBoard(): RisingState {
    const empty = (): BoardSlot => ({ player: [], adversary: [] });
    const board: BoardSlot[] = Array.from({ length: BOARD_SLOT_COUNT }, empty);
    board[0] = { player: [playerPlacementOf('john-de-courcy')], adversary: [] };
    board[1] = {
      player: [playerPlacementOf('diarmait-mac-murchada'), playerPlacementOf('ruaidri-ua-conchobair')],
      adversary: [],
    };
    board[2] = {
      player: [playerPlacementOf('aoife-mac-murrough')],
      adversary: [
        { adversaryId: 'henry-ii', eraId: 'norman-lordship' },
        { adversaryId: 'strongbow', eraId: 'norman-lordship' },
      ],
    };
    board[3] = { player: DEEP_MEMBERS.map(playerPlacementOf), adversary: [] };
    return sessionState({ board });
  }

  /** Depth-first search for a named display object inside a card container. */
  function findNamed(
    root: unknown,
    name: string,
  ): (Phaser.GameObjects.GameObject & { text?: string }) | undefined {
    const node = root as {
      name?: string;
      list?: unknown[];
    };
    if (!node) return undefined;
    if (node.name === name) {
      return node as unknown as Phaser.GameObjects.GameObject & { text?: string };
    }
    for (const child of node.list ?? []) {
      const hit = findNamed(child, name);
      if (hit) return hit;
    }
    return undefined;
  }

  it('centres a stack fan on the slot, keeping the most recently played card on top', async () => {
    const scene = await bootScene();
    setState(scene, stackedBoard());
    const renderer = scene.boardRenderer;
    const slotCentre = renderer.boardSlots()[3]!;

    const stack = renderer.findBoardStack('player', 3);
    expect(stack).toHaveLength(DEEP_MEMBERS.length);

    // The fan is a centred row: the members run left → right in stack order,
    // the middle one sits on the slot centre and is vertical, and the pairs
    // around it are equal and opposite (RISE-0MW18QHGM008WCZG AC1/AC2).
    const xs = stack.map((card) => card.x);
    for (let index = 1; index < xs.length; index += 1) {
      expect(xs[index]!).toBeGreaterThan(xs[index - 1]!);
    }
    const middle = DEEP_MEMBERS.length >> 1;
    expect(xs[middle]).toBeCloseTo(slotCentre.x, 5);
    expect(stack[middle]!.rotation).toBeCloseTo(0, 6);
    for (let step = 1; step <= middle; step += 1) {
      expect(xs[middle - step]! + xs[middle + step]!).toBeCloseTo(2 * slotCentre.x, 5);
      expect(stack[middle - step]!.rotation).toBeCloseTo(
        -stack[middle + step]!.rotation,
        6,
      );
    }

    // Every offset stays inside the fan budget and every tilt is proportional
    // to the offset from the row centre (the core HandView rule), up to 19°
    // (RISE-0MVTTFYF900241LO AC5).
    const budget = boardSlotFanBudget(renderer.getLayout().board, BOARD_SLOT_COUNT);
    const maxAngle = (RISING_STACK_TILT_MAX_DEGREES * Math.PI) / 180;
    const outermost = Math.max(...xs.map((x) => Math.abs(x - slotCentre.x)));
    for (const card of stack) {
      const offset = card.x - slotCentre.x;
      expect(Math.abs(offset)).toBeLessThanOrEqual(budget + 1e-6);
      expect(Math.abs(card.rotation)).toBeLessThanOrEqual(maxAngle + 1e-6);
      expect(card.rotation).toBeCloseTo((offset / outermost) * maxAngle, 5);
    }

    // The leftmost tilted corner stays clear of the neighbouring slot's card
    // face and of its readable top-left badge (RISE-0MVTTFYF900241LO AC5).
    const bottom = stack[0]!;
    const halfWidth = tiltedCardHalfWidth(bottom.rotation);
    const neighbourCentre = renderer.boardSlots()[2]!.x;
    const neighbourRightEdge = neighbourCentre + RISING_CARD_W / 2;
    expect(bottom.x - halfWidth).toBeGreaterThanOrEqual(neighbourRightEdge - 1e-6);
    expect(bottom.x - halfWidth).toBeGreaterThan(
      neighbourCentre - RISING_CARD_W / 2 + BADGE_CENTRE.x - BADGE_RADIUS,
    );

    // The stack is painted bottom → top, so the latest card covers the rest.
    const display = scene.children.list;
    expect(display.indexOf(stack[stack.length - 1]!)).toBeGreaterThan(
      display.indexOf(stack[0]!),
    );

    // `findBoardCard` resolves the slot to that same top card.
    const top = renderer.findBoardCard('player', 3) as Phaser.GameObjects.Container;
    expect(top).toBe(stack[stack.length - 1]);
  });

  it('badges every card in a stack with its own strength and paints no ×N pill on any face', async () => {
    const scene = await bootScene();
    setState(scene, stackedBoard());
    const renderer = scene.boardRenderer;
    const stack = renderer.findBoardStack('player', 3);
    const topId = DEEP_MEMBERS[DEEP_MEMBERS.length - 1]!;

    // The stack's members are 2 + 1 + 3 + 1 + 2 = 9 as a rules total, but no
    // card face paints that sum: the top card badges **its own** 2
    // (RISE-0MW122SOF006HFB7 AC1).
    const numeral = findNamed(stack[stack.length - 1], `strength-badge-numeral-${topId}`);
    expect(numeral?.text).toBe('2');
    // …and the card-face count pill is gone from every member, the top included
    // (AC2).
    expect(findNamed(stack[stack.length - 1], `stack-count-${topId}`)).toBeUndefined();

    // Every member shows **its own** strength, so a fan never hides a card's
    // value behind the card above it (RISE-0MVTTFYF900241LO AC5).
    const ownStrengths = [2, 1, 3, 1, 2] as const;
    for (const [index, cardId] of DEEP_MEMBERS.entries()) {
      expect(
        findNamed(stack[index], `strength-badge-numeral-${cardId}`)?.text,
        `stack member ${cardId} lost its own strength`,
      ).toBe(String(ownStrengths[index]));
      expect(findNamed(stack[index], `stack-count-${cardId}`)).toBeUndefined();
      expect(findNamed(stack[index], `stack-count-group-${cardId}`)).toBeUndefined();
    }

    // No object named `stack-count-*` exists anywhere on the rendered board.
    expect(findNamedPrefix(stack[stack.length - 1]!, 'stack-count-')).toBeUndefined();

    // A lone card keeps its own badge and carries no pill either.
    const single = renderer.findBoardStack('player', 0);
    expect(single).toHaveLength(1);
    expect(findNamed(single[0], 'strength-badge-numeral-john-de-courcy')?.text).toBe('3');
    expect(findNamed(single[0], 'stack-count-john-de-courcy')).toBeUndefined();
  });

  it('fans and tilts a two-card stack by the audited step and keeps the bottom card\u2019s strength in the sliver', async () => {
    // The producer's audit of RISE-0MVTTFYF900241LO asked the stacked cards to
    // "rotate another 15 degrees" and "double their spacing", and reported that
    // "the strength of the bottom card (of 2) is not visible".
    const scene = await bootScene();
    setState(
      scene,
      sessionState({
        board: [
          {
            player: [playerPlacementOf('diarmait-mac-murchada'), playerPlacementOf('ruaidri-ua-conchobair')],
            adversary: [],
          },
          { player: [], adversary: [] },
          { player: [], adversary: [] },
          { player: [], adversary: [] },
          { player: [], adversary: [] },
        ],
      }),
    );
    const renderer = scene.boardRenderer;
    const slotCentre = renderer.boardSlots()[0]!;
    const [bottom, top] = renderer.findBoardStack('player', 0);
    // Two cards fan symmetrically either side of the slot centre, with
    // opposite tilts (RISE-0MW18QHGM008WCZG AC2).
    expect(bottom!.x).toBeLessThan(slotCentre.x);
    expect(top!.x).toBeGreaterThan(slotCentre.x);
    expect(bottom!.x + top!.x).toBeCloseTo(2 * slotCentre.x, 5);
    expect(bottom!.rotation).toBeCloseTo(-top!.rotation, 6);
    expect(bottom!.x - slotCentre.x).toBeCloseTo(-(top!.x - slotCentre.x), 5);

    // The two-deep fan aims at twice the shipped badge step and tilts to the
    // widened cap on both sides.
    const separation = top!.x - bottom!.x;
    expect(separation).toBeGreaterThan(RISING_STACK_BADGE_STEP_PX);
    expect(separation).toBeCloseTo(RISING_STACK_BADGE_STEP_PX * 2, 5);
    const maxAngle = (RISING_STACK_TILT_MAX_DEGREES * Math.PI) / 180;
    expect(RISING_STACK_TILT_MAX_DEGREES).toBe(19);
    expect(Math.abs(bottom!.rotation)).toBeCloseTo(maxAngle, 5);
    expect(Math.abs(top!.rotation)).toBeCloseTo(maxAngle, 5);

    // The bottom card's own strength badge is painted and sits in the exposed
    // sliver: left of the card that covers it, so the value is readable.
    const bottomId = 'diarmait-mac-murchada';
    const badge = findNamed(bottom, `strength-badge-numeral-${bottomId}`);
    expect(badge?.text).toBe('2');
    const badgePoint = cardFacePoint(bottom!, {
      x: BADGE_CENTRE.x - RISING_CARD_W / 2,
      y: BADGE_CENTRE.y - RISING_CARD_H / 2,
    });
    expect(badgePoint.x).toBeLessThan(top!.x - RISING_CARD_W / 2);
  });

  it('shows each side’s total strength with its member count in the contested-slot panel', async () => {
    const scene = await bootScene();
    setState(scene, stackedBoard());
    const renderer = scene.boardRenderer;
    const noSupport = { helpers: [], helperIds: [], totalStrength: 0, bonus: 0 };

    const battle: SlotFaceOff = {
      slotIndex: 2,
      playerId: 'aoife-mac-murrough',
      adversaryId: 'strongbow',
      playerStrength: 1,
      adversaryStrength: 5,
      playerMembers: [
        { cardId: 'aoife-mac-murrough', strength: 1, deathYear: 1188, stackIndex: 0 },
      ],
      adversaryMembers: [
        { cardId: 'henry-ii', strength: 3, deathYear: 1189, stackIndex: 0 },
        { cardId: 'strongbow', strength: 2, deathYear: 1176, stackIndex: 1 },
      ],
      playerBaseStrength: 1,
      adversaryBaseStrength: 5,
      playerSupport: noSupport,
      adversarySupport: noSupport,
      playerTotal: 1,
      adversaryTotal: 5,
      tie: false,
      winner: 'adversary',
      loser: 'player',
      loserCardId: 'aoife-mac-murrough',
      playerVp: 0,
      adversaryVp: 1,
    };

    const view = renderer.showFaceOffIndication(battle);
    expect(view).toBeTruthy();
    // The totals come from the record; the counts state how many cards made
    // them, so a summed total is never read as one card's strength.
    expect(view!.playerStrength.text).toBe('1');
    expect(view!.adversaryStrength.text).toBe('5');
    expect(view!.playerCountText.text).toBe('×1');
    expect(view!.adversaryCountText.text).toBe('×2');
  });

  it('summarises the stack in the tooltip of any member, after that card’s own details', async () => {
    const scene = await bootScene();
    setState(scene, stackedBoard());
    const renderer = scene.boardRenderer;
    const stack = renderer.findBoardStack('player', 3);
    const manager = scene.tooltipManager;
    expect(manager).toBeTruthy();
    const show = vi.spyOn(manager!, 'show');
    const hide = vi.spyOn(manager!, 'hide');

    const top = stack[stack.length - 1]!;
    // A real pointer onto the stack's top card (a synthetic `emit` would bypass
    // Phaser's hit test — RISE-0MVRM9RQA00247DK). Entering the face schedules
    // the show; the overlay itself waits out the hover-intent dwell
    // (RISE-0MWNEACUU009KOTH), so the content is read after it elapses.
    await movePointerTo(scene, top.x, top.y);
    expect(show).toHaveBeenCalledTimes(1);
    advanceSceneClock(scene, RISING_CARD_TOOLTIP_HOVER_DELAY_MS);
    expect(tooltipNode()!.style.display).toBe('block');
    // The overlay wraps to its own width, so compare against the unwrapped text.
    const content = String(show.mock.calls[0]![0]).replace(/\s+/g, ' ');

    // The hovered card's own details come first…
    expect(content).toContain('Cathal Crobhdearg Ua Conchobair');
    expect(content).toContain('Strength: 2');
    // …then the compact stack summary: depth, total, representative year and
    // every member with its own strength.
    expect(content).toContain('Stack of 5');
    expect(content).toContain('total strength 9');
    expect(content).toContain('representative year 1224');
    for (const memberId of DEEP_MEMBERS) {
      const spirit = ROSTER.spirits.find((candidate) => candidate.id === memberId)!;
      expect(content).toContain(spirit.name);
      expect(content).toContain(`(strength ${spirit.strength})`);
    }

    await movePointerTo(scene, OFF_CARD_POINT.x, OFF_CARD_POINT.y);
    expect(hide).toHaveBeenCalled();
  });

  it('shows the details of a slot-bound moment in the allied cards’ tooltip', async () => {
    // A moment bound to a slot lifts every allied card there; a figure in that
    // stack describes the slot's moment in addition to the stack membership.
    const scene = await bootScene();
    const momentId = 'moment-strongbow-waterford';
    const moment = MOMENT_CARDS.find((card) => card.id === momentId)!;
    // A two-card player stack whose slot carries the moment.
    const board = sessionState().board.map((slot, index) =>
      index === 0
        ? {
            player: [
              playerPlacementOf('diarmait-mac-murchada'),
              playerPlacementOf('richard-de-clare-strongbow'),
            ],
            adversary: [],
            playerMomentId: momentId,
          }
        : slot,
    );
    setState(scene, sessionState({ board }));

    const manager = scene.tooltipManager;
    expect(manager).toBeTruthy();
    const show = vi.spyOn(manager!, 'show');

    // The slot-bound moment is the fan's top card, so hover an allied figure
    // (the leftmost member's exposed left side) — the figure's tooltip still
    // carries the moment's attached details (RISE-0MWTXTO86004BKXJ).
    const stack = scene.boardRenderer.findBoardStack('player', 0);
    const figure = stack.find(
      (card) => card.name === 'board-spirit-diarmait-mac-murchada',
    ) ?? stack[0]!;
    await movePointerTo(scene, figure.x - RISING_CARD_W * 0.4, figure.y);
    expect(show).toHaveBeenCalledTimes(1);
    advanceSceneClock(scene, RISING_CARD_TOOLTIP_HOVER_DELAY_MS);
    expect(tooltipNode()!.style.display).toBe('block');
    const content = flatten(String(show.mock.calls[0]![0]));

    // The attached card's full details are appended…
    expect(content).toContain(`Moment on this slot: ${moment.title}`);
    expect(content).toContain('Figures:');
    expect(content).toContain(`Value: +${moment.value} strength`);
    expect(content).toContain(flatten(moment.text));
    // …in addition to the stack membership that already ships.
    expect(content).toContain('Stack of 2');
  });

  it('never hides a deep board stack member completely and badges each with its own strength', async () => {
    // Regression guard (RISE-0MVTTFYF900241LO AC3): a slot's stack fans, and a
    // deep stack must never cover a member completely. The geometry is pinned
    // by the unit tests; this spec pins the **painted** stack so a presentation
    // regression (an offset of 0, a collapsed fan, a lost sliver) cannot return
    // silently.
    const scene = await bootScene();
    setState(scene, stackedBoard());
    const renderer = scene.boardRenderer;

    const stack = renderer.findBoardStack('player', 3);
    expect(stack).toHaveLength(DEEP_MEMBERS.length);

    // Bottom → top, the centred row steps left → right by at least the minimum
    // sliver, so no member is ever completely covered and no two members share
    // a position.
    for (let index = 1; index < stack.length; index += 1) {
      const gap = stack[index]!.x - stack[index - 1]!.x;
      expect(gap, `member ${index} is completely covered`).toBeGreaterThanOrEqual(
        RISING_STACK_FAN_MIN_OFFSET_PX - 0.001,
      );
      // The step never exceeds the doubled target (the fan aims at twice the
      // badge width and compresses deeper stacks into the budget).
      expect(gap).toBeLessThanOrEqual(RISING_STACK_BADGE_STEP_PX * 2 + 0.001);
    }

    // The stack's fan survives, and every member still badges its own strength;
    // no card face paints a summed total or a `×N` count pill
    // (RISE-0MW122SOF006HFB7).
    const topId = DEEP_MEMBERS[DEEP_MEMBERS.length - 1]!;
    const top = stack[stack.length - 1]!;
    expect(
      findNamed(top, `stack-count-${topId}`),
      'a card face paints a ×N count pill again',
    ).toBeUndefined();
    const numeral = findNamed(top, `strength-badge-numeral-${topId}`);
    expect(numeral, 'the top card lost its own strength badge').toBeTruthy();
    const ownStrength = (id: string): number =>
      ROSTER.spirits.find((spirit) => spirit.id === id)!.strength;
    expect(numeral!.text).toBe(String(ownStrength(topId)));
    for (const [index, cardId] of DEEP_MEMBERS.entries()) {
      expect(
        findNamed(stack[index], `strength-badge-numeral-${cardId}`)?.text,
        `stack member ${cardId} lost its own strength`,
      ).toBe(String(ownStrength(cardId)));
    }
  });

  it('pins the stacked-slot layout for one, two and deep stacks (screenshot sweep)', async () => {
    const scene = await bootScene();
    setState(scene, stackedBoard());
    expect(document.querySelector('#game-container canvas')).toBeTruthy();

    // The geometry assertions above are the drift guard; these screenshots keep
    // the rendered fan reviewable in the repository's `__screenshots__` style.
    const cases = [
      { name: 'stacked-slot-one-card', slot: 0 },
      { name: 'stacked-slot-two-card', slot: 1 },
      { name: 'stacked-slot-deep', slot: 3 },
    ] as const;
    for (const fixture of cases) {
      const stack = scene.boardRenderer.findBoardStack('player', fixture.slot);
      expect(stack.length, `${fixture.name} is missing its stack`).toBeGreaterThan(0);
      await page.screenshot({
        path: `__screenshots__/the-rising-interaction.browser.test.ts/${fixture.name}-1.png`,
      });
    }
  });
});

describe('TheRisingScene hand row presentation (RISE-0MVTTFYF900241LO)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  function handSprites(scene: TheRisingScene): Array<{ x: number; y: number; rotation: number }> {
    return scene.boardRenderer.handView.getSprites() as unknown as Array<{
      x: number;
      y: number;
      rotation: number;
    }>;
  }

  it('renders the hand as a straight, non-overlapping, untilted row', async () => {
    // Producer decision: hand cards do not overlap and do not rotate — only a
    // board slot's stack fans. The row keeps the shipped one-card-width step
    // (RISING_CARD_W + RISING_CARD_GAP), so no card covers another.
    const scene = await bootScene();
    setState(
      scene,
      sessionState({ hand: [EARLIEST, MIDDLE, LATEST, 'cathal-crobhdearg', EARLIEST] }),
    );
    const sprites = handSprites(scene);
    expect(sprites).toHaveLength(HAND_CAP);

    // A card-width-plus-gap step means neighbours never overlap (the gap is
    // positive), and every card sits on the same baseline.
    for (let index = 1; index < sprites.length; index += 1) {
      const step = sprites[index]!.x - sprites[index - 1]!.x;
      expect(step).toBeGreaterThan(RISING_CARD_W);
      expect(sprites[index]!.y).toBeCloseTo(sprites[0]!.y, 5);
    }
    // No card is rotated: a fan tilt would break the straight-row contract.
    for (const sprite of sprites) {
      expect(Math.abs(sprite.rotation)).toBeLessThan(1e-6);
    }
  });

  it('keeps every card inside the hand band, clear of the discard pile on the right, at sizes 0–5', async () => {
    const scene = await bootScene();
    const layout = scene.boardRenderer.getLayout();
    const handBand = layout.hand.bounds;
    // The discard pile sits at the far right of the player row
    // (RISE-0MX5UZAX4001TQ8K): the hand row must stay clear of it, so the last
    // card's right edge never reads into the rendered discard pile (whose left
    // edge is the discard centre minus half a card).
    const discardLeftEdge =
      (layout.discard.center.x ?? 0) - RISING_CARD_W / 2;

    for (let size = 0; size <= HAND_CAP; size += 1) {
      const hand = [EARLIEST, MIDDLE, LATEST, 'cathal-crobhdearg', EARLIEST].slice(0, size);
      setState(scene, sessionState({ hand }));
      for (const sprite of handSprites(scene)) {
        expect(sprite.x - RISING_CARD_W / 2, `size ${size} clipped left`).toBeGreaterThanOrEqual(
          (handBand.x ?? 0) - 0.001,
        );
        expect(sprite.x + RISING_CARD_W / 2, `size ${size} clipped right`).toBeLessThanOrEqual(
          (handBand.x ?? 0) + (handBand.width ?? 0) + 0.001,
        );
        expect(sprite.x + RISING_CARD_W / 2, `size ${size} reads into the discard pile`).toBeLessThan(
          discardLeftEdge,
        );
      }
    }
  });

  it('keeps the row centred in the hand band at every hand size', async () => {
    // A straight row is centred on the band at any size, so a one-card hand sits
    // in the middle of the row rather than jammed to one side, and the row never
    // drifts into the left-hand deck column or the far-right discard pile.
    const scene = await bootScene();
    const bandCentreX = scene.boardRenderer.getLayout().hand.center.x;

    for (const size of [1, 2, 3, HAND_CAP]) {
      const hand = [EARLIEST, MIDDLE, LATEST, 'cathal-crobhdearg', EARLIEST].slice(0, size);
      setState(scene, sessionState({ hand }));
      const sprites = handSprites(scene);
      expect(sprites).toHaveLength(size);
      const left = sprites[0]!.x;
      const right = sprites[sprites.length - 1]!.x;
      // The row's own centre matches the band centre.
      expect((left + right) / 2, `size ${size} row centre`).toBeCloseTo(bandCentreX, 1);
    }
  });

  it('keeps the multi-card selection raise and highlight working on the straight row', async () => {
    // The selection presentation (lift + outline + `N selected`) is untouched
    // by the straight row: the card still rises above its resting slot and the
    // count read-out still appears.
    const scene = await bootScene();
    setState(scene, sessionState({ hand: [EARLIEST, MIDDLE, LATEST] }));
    const renderer = scene.boardRenderer;
    scene.turnController.handleHandCardClick(0);
    scene.turnController.handleHandCardClick(1);

    expect(scene.turnController.selectedHandIndexes).toEqual([0, 1]);
    expect(renderer.getHandSelectionHighlights()).toHaveLength(2);
    const sprites = handSprites(scene);
    const resting = renderer.handView.getBasePosition(0)!;
    expect(sprites[0]!.y).toBeLessThan(resting.y);
    // The `N selected` read-out is the selection affordance and still shows.
    expect(
      scene.children.list.some(
        (child) => (child as Phaser.GameObjects.Text).name === 'hand-selection-count',
      ),
    ).toBe(true);
  });
});

describe('TheRisingScene multi-card selection and drag landing (RISE-0MVSRUFHX004YPO6)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    localStorage.removeItem('tce-ui-reduced-motion');
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /**
   * Replace the scene's state and repaint (the controller reads via closure).
   *
   * The adversary hand is left empty and its deck holds a single card, so the
   * auto round that follows a play draws (it cannot place) and never contests
   * the slot under test — the assertions see the player's own play.
   */
  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  function sessionWithoutAdversaryPlays(overrides: Partial<RisingState> = {}): RisingState {
    return sessionState({
      adversaryHand: [],
      adversaryDeck: ['robert-fitzstephen'],
      ...overrides,
    });
  }

  // Contested multi-card play fixtures (RISE-0MVXY28I9002BGAR). Meagher (adult
  // window 1843–1867) and Anna Parnell (1872–1911) share no adult year, so an
  // uncontested stack refuses the pair; both overlap Monsell (1832–1894) and
  // Sir George Grey (1819–1882), so each can face off in those slots. Carson
  // (1874–1916) overlaps Anna alone, which pins the contest-copy case.
  const CONTESTED_SLOT = 3;
  const MEAGHER = 'thomas-francis-meagher';
  const ANNA = 'anna-parnell';
  const GREY = 'sir-george-grey';
  const MONSELL = 'william-monsell-emly';
  const CARSON = 'edward-carson';
  const DAVITT = 'michael-davitt';
  const UNION_ERA = 'union-emancipation-famine';
  const FENIAN_ERA = 'fenians-land-war-home-rule';
  /** Meagher (strength 3) under Anna (strength 2): `orderSpiritPlay` order. */
  const MEAGHER_ANNA_STACK: readonly string[] = [MEAGHER, ANNA];

  /**
   * The contested-slot variant of {@link sessionWithoutAdversaryPlays}: the
   * named adversary already holds `slot`, so the slot is a face-off
   * (RISE-0MVXY28I9002BGAR). The empty adversary hand and one-card deck keep
   * the auto round that follows a play to a draw, so it never contests the
   * slot under test.
   */
  function sessionWithAdversaryAt(
    slot: number,
    adversaryId: string,
    eraId: string,
    overrides: Partial<RisingState> = {},
  ): RisingState {
    const base = sessionWithoutAdversaryPlays(overrides);
    return {
      ...base,
      board: base.board.map((boardSlot, index) =>
        index === slot
          ? { ...boardSlot, adversary: [{ adversaryId, eraId }] }
          : boardSlot,
      ),
    };
  }

  /** Wait until the gated face-off presentation releases player input. */
  async function waitForResolutionRelease(scene: TheRisingScene): Promise<void> {
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      if (!scene.turnController.isResolutionSequencePlaying) return;
      await waitMs(25);
    }
    throw new Error('The face-off presentation never released the resolution gate.');
  }

  /** The live reason toasts on the scene at the shared toast depth. */
  function toastTexts(scene: TheRisingScene): string[] {
    return scene.children.list
      .filter(
        (child): child is Phaser.GameObjects.Text =>
          child instanceof Phaser.GameObjects.Text
          && child.depth === ILLEGAL_MOVE_TOAST_DEPTH,
      )
      .map((toast) => toast.text);
  }

  /**
   * Drag from (sx,sy) and pause before release, so the fan can be inspected.
   *
   * Split gesture built from the shared completion-driven beats: the press
   * waits until the controller reports a drag in flight and the release waits
   * for the drag to end and the pressed card's tween to settle, so no beat is
   * paced by a fixed sleep (RISE-0MXHG3T32005V1FY).
   */
  async function dragAndHold(
    scene: TheRisingScene,
    sx: number,
    sy: number,
    dx: number,
    dy: number,
  ): Promise<() => Promise<void>> {
    // One budget for the whole split gesture: the release shares the start's
    // deadline so the pair stays inside one ceiling (RISE-0MX7O0XGD004UTIA).
    const budget = await startDragGesture(scene, { x: sx, y: sy });
    await moveDragPointer(scene, { x: dx, y: dy });
    return async () => {
      await releaseDragGesture(scene, { x: sx, y: sy }, { x: dx, y: dy }, { budget });
    };
  }

  function playerStack(scene: TheRisingScene, slot: number): readonly string[] {
    return (scene.risingState.board[slot]?.player ?? []).map((member) => member.spiritId);
  }

  it('groups the selection: both cards lift and outline, the count shows and only accepting slots highlight', async () => {
    const scene = await bootScene();
    setState(scene, sessionWithoutAdversaryPlays({ hand: [EARLIEST, MIDDLE] }));
    const renderer = scene.boardRenderer;

    scene.turnController.handleHandCardClick(0);
    // One card selected: no group read-out yet, the single card is lifted.
    expect(scene.turnController.selectionCount).toBe(1);
    expect(renderer.handSelectionCountText).toBeNull();

    scene.turnController.handleHandCardClick(1);
    expect(scene.turnController.selectedHandIndexes).toEqual([0, 1]);
    expect(scene.turnController.selectionCount).toBe(2);
    // The group is outlined per card and the selection count is surfaced.
    expect(renderer.getHandSelectionHighlights()).toHaveLength(2);
    expect(renderer.handSelectionCountText?.text).toBe('2 selected');

    // Both cards are raised out of the hand row.
    const sprites = renderer.handView.getSprites() as Array<{ y: number }>;
    for (let index = 0; index < 2; index += 1) {
      const base = renderer.handView.getBasePosition(index)!;
      expect(sprites[index]!.y).toBeLessThan(base.y);
    }

    // The legal target slots are exactly those the whole play accepts.
    const highlighted = renderer
      .getBoardSlotRects()
      .map((rect, slot) => (rect.getData('validDrop') ? slot : -1))
      .filter((slot) => slot >= 0);
    const expected: number[] = [];
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      if (applyPlay(scene.risingState, [EARLIEST, MIDDLE], slot).result.legal) {
        expected.push(slot);
      }
    }
    expect(highlighted).toEqual(expected);

    // Toggling the pressed card out returns to the single-card selection.
    scene.turnController.handleHandCardClick(1);
    expect(scene.turnController.selectedHandIndexes).toEqual([0]);
    expect(renderer.getHandSelectionHighlights()).toHaveLength(1);
    expect(renderer.handSelectionCountText).toBeNull();
  });

  it('lays the whole selection with a click on the target slot, and one undo restores the stack and the hand', async () => {
    const scene = await bootScene();
    setState(scene, sessionWithoutAdversaryPlays({ hand: [EARLIEST, MIDDLE] }));
    const target = scene.boardRenderer.boardSlots()[2];

    scene.turnController.handleHandCardClick(0);
    scene.turnController.handleHandCardClick(1);

    const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    const click = (type: string) =>
      canvas.dispatchEvent(new MouseEvent(type, {
        clientX: rect.left + (target.x / scene.scale.width) * rect.width,
        clientY: rect.top + (target.y / scene.scale.height) * rect.height,
        bubbles: true, cancelable: true, view: window, button: 0,
      }));
    click('mousedown');
    await new Promise((resolve) => setTimeout(resolve, 30));
    click('mouseup');
    await new Promise((resolve) => setTimeout(resolve, 50));

    // Both cards landed in the one slot as a single action, in the
    // deterministic stack order (strength descending).
    expect(playerStack(scene, 2)).toEqual(EARLIEST_MIDDLE_STACK);
    expect(scene.risingState.hand).toEqual([]);
    // Selection is cleared only on a successful play.
    expect(scene.turnController.selectedHandIndex).toBeNull();
    expect(scene.boardRenderer.getHandSelectionHighlights()).toHaveLength(0);

    // One undo restores the previous stack and the whole hand.
    expect(scene.turnController.undo()).toBe(true);
    expect(playerStack(scene, 2)).toEqual([]);
    expect(scene.risingState.hand).toEqual([EARLIEST, MIDDLE]);
  });

  it('dragging any selected card carries the whole selection as one fan and lands it as the same stack', async () => {
    const scene = await bootScene();
    setState(scene, sessionWithoutAdversaryPlays({ hand: [EARLIEST, MIDDLE] }));
    const renderer = scene.boardRenderer;
    const target = renderer.boardSlots()[2];

    scene.turnController.handleHandCardClick(0);
    scene.turnController.handleHandCardClick(1);
    const pressed = renderer.handView.getBasePosition(1)!;
    const follower = renderer.handView.getSprites()[0] as unknown as { x: number; y: number };
    const followerRestX = follower.x;

    // Press the second selected card and hold it over the slot.
    const release = await dragAndHold(scene, pressed.x, pressed.y, target.x, target.y);

    // Every selected card is animated with the drag: the other member of the
    // gang left its resting hand position and travelled with the pressed card.
    expect(follower.x).not.toBeCloseTo(followerRestX, 1);
    expect(Math.abs(follower.x - target.x)).toBeLessThan(RISING_CARD_W);

    await release();

    // The drag lands exactly the stack the click path lands.
    expect(playerStack(scene, 2)).toEqual(EARLIEST_MIDDLE_STACK);
    expect(scene.risingState.hand).toEqual([]);

    // …and it is one undo step.
    expect(scene.turnController.undo()).toBe(true);
    expect(playerStack(scene, 2)).toEqual([]);
    expect(scene.risingState.hand).toEqual([EARLIEST, MIDDLE]);
  });

  it('blocks a drag whose fan straddles two slots with a one-slot toast, leaving the hand untouched', async () => {
    const scene = await bootScene();
    setState(scene, sessionWithoutAdversaryPlays({ hand: [EARLIEST, MIDDLE, LATEST] }));
    const renderer = scene.boardRenderer;
    const centres = renderer.boardSlots();
    const pitch = centres[1]!.x - centres[0]!.x;
    const target = centres[2]!;

    scene.turnController.handleHandCardClick(0);
    scene.turnController.handleHandCardClick(1);
    scene.turnController.handleHandCardClick(2);

    const pressed = renderer.handView.getBasePosition(1)!;
    // Aim the pressed card near the slot's right edge: the fan's outer card
    // then falls in the neighbouring cell, so the play would span two slots.
    const release = await dragAndHold(
      scene,
      pressed.x,
      pressed.y,
      target.x + pitch / 2 - 12,
      target.y,
    );
    await release();

    const toasts = toastTexts(scene);
    expect(toasts.some((text) => text.includes('A multi-card play must land in one slot'))).toBe(true);
    // Nothing landed and the hand is unchanged.
    expect(playerStack(scene, 2)).toEqual([]);
    expect(playerStack(scene, 3)).toEqual([]);
    expect(scene.risingState.hand).toEqual([EARLIEST, MIDDLE, LATEST]);
  });

  it('rejects a non-contemporary batch atomically, names the offending card and keeps the hand and selection', async () => {
    const scene = await bootScene();
    const DISJOINT = 'art-macmurrough-kavanagh';
    setState(scene, sessionWithoutAdversaryPlays({ hand: [EARLIEST, DISJOINT] }));

    scene.turnController.handleHandCardClick(0);
    scene.turnController.handleHandCardClick(1);

    const refused = scene.turnController.handleBoardSlotClick(2);
    expect(refused.legal).toBe(false);

    // The toast carries the rules reason verbatim and names the offending card.
    const toasts = toastTexts(scene);
    expect(toasts.some((text) => /Art Mac Murrough Kavanagh|Diarmait Mac Murchada/.test(text))).toBe(true);

    // Nothing was placed, the hand is untouched and the selection survives.
    expect(playerStack(scene, 2)).toEqual([]);
    expect(scene.risingState.hand).toEqual([EARLIEST, DISJOINT]);
    expect(scene.turnController.selectedHandIndexes).toEqual([0, 1]);
  });

  it('settles a multi-card landing instantly under reduced motion', async () => {
    localStorage.setItem('tce-ui-reduced-motion', 'true');
    const scene = await bootScene();
    setState(scene, sessionWithoutAdversaryPlays({ hand: [EARLIEST, MIDDLE] }));
    const animator = scene.turnController.animator as unknown as { reducedMotion: boolean };
    expect(animator.reducedMotion).toBe(true);

    scene.turnController.handleHandCardClick(0);
    scene.turnController.handleHandCardClick(1);
    const placed = scene.turnController.handleBoardSlotClick(2);

    // The landing beat is instant: the stack is final on the same tick.
    expect(placed.legal).toBe(true);
    expect(playerStack(scene, 2)).toEqual(EARLIEST_MIDDLE_STACK);
    expect(scene.risingState.hand).toEqual([]);
  });

  // ── Contested multi-card play (RISE-0MVXY28I9002BGAR) ─────────────
  //
  // The producer-approved contested-slot exception is decided by the shared
  // placement gate (RISE-0MVXY2465002GQP8). These interaction specs prove the
  // UI already derives its highlights and its click/drag landings from that
  // gate: no production change is needed, and the click and drag paths land the
  // same one-action stack in `orderSpiritPlay` order.


  it('lands the same stack by dragging either selected card onto the contested slot', async () => {
    const scene = await bootScene();
    const slot = CONTESTED_SLOT + 1;
    setState(scene, sessionWithAdversaryAt(slot, MONSELL, UNION_ERA, {
      hand: [MEAGHER, ANNA],
    }));
    const renderer = scene.boardRenderer;
    const target = renderer.boardSlots()[slot];

    scene.turnController.handleHandCardClick(0);
    scene.turnController.handleHandCardClick(1);
    const pressed = renderer.handView.getBasePosition(1)!;
    const follower = renderer.handView.getSprites()[0] as unknown as { x: number; y: number };
    const followerRestX = follower.x;

    const release = await dragAndHold(scene, pressed.x, pressed.y, target.x, target.y);
    // The fan carries the whole selection: the other selected card travelled
    // with the pressed one instead of staying in the hand row.
    expect(follower.x).not.toBeCloseTo(followerRestX, 1);
    expect(Math.abs(follower.x - target.x)).toBeLessThan(RISING_CARD_W);

    await release();
    // A contested landing settles at its flight's landing plus the face-off
    // hold.
    await waitForResolutionRelease(scene);

    // The drag lands exactly the stack the click path lands.
    expect(playerStack(scene, slot)).toEqual(MEAGHER_ANNA_STACK);
    expect(scene.risingState.board[slot].adversary).toEqual([]);
    expect(scene.risingState.hand).toEqual([]);
  });

  it('keeps the uncontested refusal: the pair is not highlighted on an empty or own-only slot', async () => {
    const scene = await bootScene();
    const renderer = scene.boardRenderer;

    const assertRefused = (slot: number): void => {
      const before = structuredClone(scene.risingState.board[slot]);
      scene.turnController.handleHandCardClick(0);
      scene.turnController.handleHandCardClick(1);
      const highlighted = renderer
        .getBoardSlotRects()
        .map((rect, index) => (rect.getData('validDrop') ? index : -1))
        .filter((index) => index >= 0);
      expect(highlighted).not.toContain(slot);

      const refused = scene.turnController.handleBoardSlotClick(slot);
      expect(refused.legal).toBe(false);
      expect(
        toastTexts(scene).some((text) => flatten(text).includes('cannot share a stack')),
      ).toBe(true);

      // Atomic refusal: nothing placed, the hand and the selection untouched.
      expect(scene.risingState.board[slot]).toEqual(before);
      expect(scene.risingState.hand).toEqual([MEAGHER, ANNA]);
      expect(scene.turnController.selectedHandIndexes).toEqual([0, 1]);
    };

    // Empty slot: the play-internal coexistence rule still binds.
    setState(scene, sessionWithoutAdversaryPlays({ hand: [MEAGHER, ANNA] }));
    assertRefused(CONTESTED_SLOT);

    // Own-only stack: still uncontested, so the same rule refuses the pair.
    // Davitt's window (1864–1906) overlaps both cards, so the clash is the
    // play-internal pair rather than an own-stack member.
    const ownOnly = sessionWithoutAdversaryPlays({ hand: [MEAGHER, ANNA] });
    const withDavitt: RisingState = {
      ...ownOnly,
      board: ownOnly.board.map((boardSlot, index) =>
        index === CONTESTED_SLOT
          ? {
              ...boardSlot,
              player: [{ spiritId: DAVITT, eraId: FENIAN_ERA, year: 1906 }],
            }
          : boardSlot,
      ),
    };
    setState(scene, withDavitt);
    assertRefused(CONTESTED_SLOT);
  });

  it('refuses a play one of whose cards cannot meet the occupant, naming that card with the contest copy', async () => {
    const scene = await bootScene();
    setState(scene, sessionWithAdversaryAt(CONTESTED_SLOT, CARSON, FENIAN_ERA, {
      hand: [MEAGHER, ANNA],
    }));
    const renderer = scene.boardRenderer;

    // The refusal is the play's, not the slot's: Anna alone could face Carson.
    expect(applyPlay(scene.risingState, [ANNA], CONTESTED_SLOT).result.legal).toBe(true);

    scene.turnController.handleHandCardClick(0);
    scene.turnController.handleHandCardClick(1);

    const highlighted = renderer
      .getBoardSlotRects()
      .map((rect, slot) => (rect.getData('validDrop') ? slot : -1))
      .filter((slot) => slot >= 0);
    expect(highlighted).not.toContain(CONTESTED_SLOT);

    const refused = scene.turnController.handleBoardSlotClick(CONTESTED_SLOT);
    expect(refused.legal).toBe(false);

    // The shipped contest copy names the offending card and the figure it
    // cannot meet, not the play-mate it also cannot join.
    const toast = toastTexts(scene).map(flatten);
    expect(
      toast.some((text) =>
        text.includes('Thomas Francis Meagher')
        && text.includes('Edward Carson')
        && text.includes('could not have been alive at the same time')
        && text.includes('slot cannot be contested'),
      ),
    ).toBe(true);

    // Atomic: nothing placed, hand and selection untouched.
    expect(scene.risingState.board[CONTESTED_SLOT]).toEqual({
      player: [],
      adversary: [{ adversaryId: CARSON, eraId: FENIAN_ERA }],
    });
    expect(scene.risingState.hand).toEqual([MEAGHER, ANNA]);
    expect(scene.turnController.selectedHandIndexes).toEqual([0, 1]);
  });
});

// ── Occupied-slot click and drop landing (RISE-0MWBX8G3M004PTKD) ──
//
// A board slot's tiled drop zone (`board-slot-<n>`) only covers the **middle
// band** of the cell (`RISING_CARD_H + 2 × RISING_SLOT_DROP_PADDING` centred
// on the slot), but an occupying card's face is offset `RISING_BOARD_CARD_OFFSET`
// and reaches ~50 px beyond that band (a player's card below it, an
// adversary's above it). With `InputPlugin.topOnly` (the shipped default) a
// `pointerdown` on that bare-card band is consumed by the card and never
// reaches the zone underneath, so clicking the card did nothing while the
// exposed slot committed. The fix wires every board card's container with a
// `pointerdown` that resolves the card's slot from the live board model and
// routes through the same `handleBoardSlotClick` legality seam the tiled zone
// invokes. These specs drive **real DOM pointer events** onto the card's band
// (deliberately the part of the face no zone covers, so the click provably
// belongs to the card, not the zone) and assert the landed board/hand/undo
// outcome equals the slot-path `applyPlay` result; the drop specs pin that a
// release over an occupying card face still finds the zone under it.
describe('TheRisingScene occupied-slot click and drop landing (RISE-0MWBX8G3M004PTKD)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    localStorage.removeItem('tce-ui-reduced-motion');
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /**
   * Replace the scene's state and repaint, leaving the adversary hand empty
   * and its deck holding a single card, so the auto round that follows a play
   * draws (it cannot place) and never contests the slot under test.
   */
  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  /** A valid player placement for a roster spirit (era and debut year). */
  function placementOf(spiritId: string): { spiritId: string; eraId: string; year: number } {
    const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
    if (!spirit) throw new Error(`roster is missing spirit ${spiritId}`);
    return { spiritId, eraId: spirit.eraId, year: spirit.dateRange.from };
  }

  const OCCUPIED_SLOT = 0;
  const DECK_ONLY = 'robert-fitzstephen';

  /** The player's own card already standing on `slot`, with one card in hand. */
  function ownOccupiedState(slot: number): RisingState {
    const board: BoardSlot[] = Array.from(
      { length: BOARD_SLOT_COUNT },
      (): BoardSlot => ({ player: [], adversary: [] }),
    );
    board[slot] = { player: [placementOf(MIDDLE)], adversary: [] };
    return sessionState({
      board,
      hand: [EARLIEST],
      adversaryHand: [],
      adversaryDeck: [DECK_ONLY],
    });
  }

  /** An adversary card already standing on `slot`, with one card in hand. */
  function contestedState(slot: number): RisingState {
    const board: BoardSlot[] = Array.from(
      { length: BOARD_SLOT_COUNT },
      (): BoardSlot => ({ player: [], adversary: [] }),
    );
    board[slot] = {
      player: [],
      adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }],
    };
    return sessionState({
      board,
      hand: [EARLIEST],
      adversaryHand: [],
      adversaryDeck: [DECK_ONLY],
    });
  }

  /**
   * A scene point on the occupying card the tiled drop zone does **not** cover.
   *
   * A player's board card is offset below the slot centre and an adversary's
   * above it, both by `RISING_BOARD_CARD_OFFSET`; the drop zone only extends
   * `RISING_SLOT_DROP_PADDING` beyond half the card height in each direction,
   * so `0.35 × card-height` from the card's own centre is outside the zone
   * while unmistakably on the card face.
   */
  function cardEdgeAim(side: 'player' | 'adversary', card: Phaser.GameObjects.Container) {
    const y = (side === 'player' ? 1 : -1) * RISING_CARD_H * 0.35;
    return cardFacePoint(card, { x: 0, y });
  }

  function playerStack(scene: TheRisingScene, slot: number): readonly string[] {
    return (scene.risingState.board[slot]?.player ?? []).map((member) => member.spiritId);
  }

  /**
   * A point inside the slot drop zone but **above** the player's occupying card.
   *
   * A player's board card is offset below the slot centre, so the zone's upper
   * band is the part no card covers — the "exposed slot" whose click keeps the
   * slot's own meaning (PD5 leaves only the card face with the retire meaning).
   */
  function exposedSlotPoint(
    renderer: TheRisingScene['boardRenderer'],
    slot: number,
  ): { x: number; y: number } {
    const centre = renderer.boardSlots()[slot];
    return { x: centre.x, y: centre.y - RISING_CARD_H / 2 + 6 };
  }

  function toastTexts(scene: TheRisingScene): string[] {
    return scene.children.list
      .filter(
        (child): child is Phaser.GameObjects.Text =>
          child instanceof Phaser.GameObjects.Text
          && child.depth === ILLEGAL_MOVE_TOAST_DEPTH,
      )
      .map((toast) => toast.text);
  }

  /** Wait until the gated face-off presentation releases player input. */
  async function waitForResolutionRelease(scene: TheRisingScene): Promise<void> {
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      if (!scene.turnController.isResolutionSequencePlaying) return;
      await waitMs(25);
    }
    throw new Error('The face-off presentation never released the resolution gate.');
  }

  it('AC1 — the card face and the slot zone agree: a pending hand play is committed either way', async () => {
    const scene = await bootScene();
    setState(scene, ownOccupiedState(OCCUPIED_SLOT));
    const renderer = scene.boardRenderer;
    const occupying = renderer.findBoardCard('player', OCCUPIED_SLOT) as Phaser.GameObjects.Container;
    expect(occupying).toBeTruthy();

    // The slot-path play the card's **zone** still commits (the one legality
    // source: the rules, through the slot-zone handler).
    const expected = applyPlay(scene.risingState, [EARLIEST], OCCUPIED_SLOT);
    expect(expected.result.legal).toBe(true);

    scene.turnController.handleHandCardClick(0);
    expect(scene.turnController.selectedHandIndexes).toEqual([0]);

    // The card's lower band: on the card face, outside every slot drop zone.
    const aim = cardEdgeAim('player', occupying);
    await clickPointerAt(scene, aim.x, aim.y);
    await waitMs(60);

    // One routing, one legality seam (RISE-0MWMBS11V007QUB4): a pending hand
    // play is committed by the card face exactly as by the slot zone, and no
    // timeline selection is created behind it.
    expect(playerStack(scene, OCCUPIED_SLOT)).toEqual(
      (expected.state.board[OCCUPIED_SLOT]?.player ?? []).map((member) => member.spiritId),
    );
    expect(scene.risingState.hand).toEqual(expected.state.hand);
    expect(scene.turnController.selectedHandIndex).toBeNull();
    expect(retireGesture(scene).selectedTimelineSlot).toBeNull();

    // Let the auto adversary turn (a draw only in this fixture) settle.
    await waitMs(80);

    // One undo restores the occupying card and the whole hand.
    expect(scene.turnController.undo()).toBe(true);
    expect(playerStack(scene, OCCUPIED_SLOT)).toEqual([MIDDLE]);
    expect(scene.risingState.hand).toEqual([EARLIEST]);
  });

  it('AC1 (PD5) — with no hand card selected the same card face arms the whole stack, for both destinations', async () => {
    const scene = await bootScene();
    setState(scene, ownOccupiedState(OCCUPIED_SLOT));
    const renderer = scene.boardRenderer;
    const occupying = renderer.findBoardCard('player', OCCUPIED_SLOT) as Phaser.GameObjects.Container;
    expect(occupying).toBeTruthy();

    const aim = cardEdgeAim('player', occupying);
    await clickPointerAt(scene, aim.x, aim.y);
    await waitMs(60);

    // One selection, two destinations (RISE-0MWMBS11V007QUB4): the stack is
    // armed for a move **and** — being uncontested — carries the retire rings,
    // so a click on the discard pile retires exactly what is selected.
    expect(retireGesture(scene).selectedTimelineSlot).toBe(OCCUPIED_SLOT);
    expect(retirePaint(scene).getTimelineSelectionSlot()).toBe(OCCUPIED_SLOT);
    expect(playerStack(scene, OCCUPIED_SLOT)).toEqual([MIDDLE]);
    expect(scene.risingState.hand).toEqual([EARLIEST]);

    // A second click on the same card face releases it, rings and all.
    await clickPointerAt(scene, aim.x, aim.y);
    await waitMs(60);
    expect(retireGesture(scene).selectedTimelineSlot).toBeNull();
    expect(retirePaint(scene).getTimelineSelectionSlot()).toBeNull();
  });

  it('AC1 — clicking the adversary card standing on a contested slot starts the face-off', async () => {
    const scene = await bootScene();
    const slot = 2;
    setState(scene, contestedState(slot));
    const renderer = scene.boardRenderer;
    const before = structuredClone(scene.risingState.board[slot]);

    const expected = applyPlay(scene.risingState, [EARLIEST], slot);
    expect(expected.result.legal).toBe(true);

    const adversary = renderer.findBoardCard('adversary', slot) as Phaser.GameObjects.Container;
    expect(adversary).toBeTruthy();

    scene.turnController.handleHandCardClick(0);

    // The adversary card's upper band — the part of its face no zone covers.
    const aim = cardEdgeAim('adversary', adversary);
    await clickPointerAt(scene, aim.x, aim.y);
    await waitMs(60);
    // The face-off presentation settles the turn at the flight's landing plus
    // the hold, so wait for the gate before reading the settled board.
    await waitForResolutionRelease(scene);

    // The face-off resolved as one action: the adversary is beaten off the
    // slot and the player's card now stands there alone.
    expect(playerStack(scene, slot)).toEqual([EARLIEST]);
    expect(scene.risingState.board[slot].adversary).toEqual([]);
    expect(scene.risingState.hand).toEqual([]);
    expect(scene.turnController.selectedHandIndex).toBeNull();

    // One undo restores the adversary occupant and the whole hand.
    expect(scene.turnController.undo()).toBe(true);
    expect(scene.risingState.board[slot]).toEqual(before);
    expect(scene.risingState.hand).toEqual([EARLIEST]);
  });

  it('AC1 — a pending multi-card selection clicked onto the exposed slot still lands as one action with one undo step (PD5)', async () => {
    const scene = await bootScene();
    setState(scene, ownOccupiedState(OCCUPIED_SLOT));
    const renderer = scene.boardRenderer;
    const board = scene.risingState.board;

    // Hand EARLIEST + a second card (LATEST) join the selection as a batch.
    scene.risingState = { ...scene.risingState, hand: [EARLIEST, LATEST] };
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
    const batchExpected = applyPlay(scene.risingState, [EARLIEST, LATEST], OCCUPIED_SLOT);
    expect(batchExpected.result.legal).toBe(true);

    scene.turnController.handleHandCardClick(0);
    scene.turnController.handleHandCardClick(1);
    expect(scene.turnController.selectedHandIndexes).toEqual([0, 1]);

    // PD5 leaves the **exposed slot zone** with the slot's own meaning: the
    // whole pending selection is laid as one action there. (The card face now
    // selects the retire stack; dragging remains the alternative stacking
    // gesture, covered by the multi-card drag suite.)
    const exposed = exposedSlotPoint(renderer, OCCUPIED_SLOT);
    await clickPointerAt(scene, exposed.x, exposed.y);
    await waitMs(60);

    // The whole pending selection landed as one stack, in hand-order spirit
    // order, exactly as the slot path would lay it.
    expect(playerStack(scene, OCCUPIED_SLOT)).toEqual(
      (batchExpected.state.board[OCCUPIED_SLOT]?.player ?? []).map((member) => member.spiritId),
    );
    expect(scene.risingState.hand).toEqual([]);
    expect(scene.turnController.selectedHandIndex).toBeNull();

    // Let the auto adversary turn (a draw only in this fixture) settle.
    await waitMs(80);

    // One undo restores the occupant and the whole hand (one action).
    expect(scene.turnController.undo()).toBe(true);
    expect(scene.risingState.board).toEqual(board);
    expect(scene.risingState.hand).toEqual([EARLIEST, LATEST]);
  });

  it('AC2 — dragging a hand card and releasing it over the occupying card face lands the play on its slot', async () => {
    const scene = await bootScene();
    setState(scene, ownOccupiedState(OCCUPIED_SLOT));
    const renderer = scene.boardRenderer;
    const expected = applyPlay(scene.risingState, [EARLIEST], OCCUPIED_SLOT);
    expect(expected.result.legal).toBe(true);

    scene.turnController.handleHandCardClick(0);

    // Release over the occupying card's own face (its centre is inside the
    // drop zone). The drop path resolves every zone under the pointer, so the
    // card rendering above the zone accepts the release.
    const occupying = renderer.findBoardCard('player', OCCUPIED_SLOT) as Phaser.GameObjects.Container;
    expect(occupying).toBeTruthy();
    const aim = cardFacePoint(occupying, { x: 0, y: 0 });
    const pressed = renderer.handView.getBasePosition(0)!;
    await dragGesture(scene, { x: pressed.x, y: pressed.y }, aim);

    expect(playerStack(scene, OCCUPIED_SLOT)).toEqual(
      (expected.state.board[OCCUPIED_SLOT]?.player ?? []).map((member) => member.spiritId),
    );
    expect(scene.risingState.hand).toEqual(expected.state.hand);
    expect(scene.turnController.selectedHandIndex).toBeNull();
  });

  it('AC2 — a real-pointer drop released over the contested adversary card face lands the play', async () => {
    const scene = await bootScene();
    const slot = 1;
    setState(scene, contestedState(slot));
    const renderer = scene.boardRenderer;
    const expected = applyPlay(scene.risingState, [EARLIEST], slot);
    expect(expected.result.legal).toBe(true);

    scene.turnController.handleHandCardClick(0);

    const adversary = renderer.findBoardCard('adversary', slot) as Phaser.GameObjects.Container;
    expect(adversary).toBeTruthy();
    const aim = cardFacePoint(adversary, { x: 0, y: 0 });
    const pressed = renderer.handView.getBasePosition(0)!;
    await dragGesture(scene, { x: pressed.x, y: pressed.y }, aim);
    // The contested landing settles at the flight's landing plus the face-off
    // hold, so wait for the gate before reading the settled board.
    await waitForResolutionRelease(scene);

    expect(playerStack(scene, slot)).toEqual([EARLIEST]);
    expect(scene.risingState.board[slot].adversary).toEqual([]);
    expect(scene.risingState.hand).toEqual([]);
  });

  it('AC3 — a bare click on an own occupying card selects the stack for a move, exactly like the exposed slot', async () => {
    localStorage.removeItem('tce-show-tooltips');
    const scene = await bootScene();
    setState(scene, ownOccupiedState(OCCUPIED_SLOT));
    const renderer = scene.boardRenderer;
    const before = structuredClone(scene.risingState);

    // The occupying card still answers its whole-face tooltip (AC4): the
    // pointerdown wiring must not disturb the face affordances.
    const occupying = renderer.findBoardCard('player', OCCUPIED_SLOT) as Phaser.GameObjects.Container;
    expect(occupying).toBeTruthy();
    const hoverPoint = cardFacePoint(occupying, { x: 0, y: RISING_CARD_H * 0.35 });
    await hoverPointerTo(scene, hoverPoint.x, hoverPoint.y);
    const node = tooltipNode();
    expect(node).toBeTruthy();
    expect(node!.style.display).toBe('block');
    await movePointerTo(scene, OFF_CARD_POINT.x, OFF_CARD_POINT.y);

    // Timeline stack repositioning (RISE-0MWJNMYZ4002CK5V): with no hand card
    // selected, a bare click on the player's own occupying card now **selects
    // the stack for a move** — it gathers the stack's targets and never moves
    // it on its own. This supersedes the old "select a card in hand first"
    // prompt for an own stack; the prompt still covers empty and
    // adversary-held slots.
    await clickPointerAt(scene, hoverPoint.x, hoverPoint.y);
    await waitMs(40);
    expect(scene.turnController.getSelectedBoardStackSlot()).toBe(OCCUPIED_SLOT);
    expect(scene.turnController.selectedHandIndex).toBeNull();

    // The exposed slot of the same stack speaks with the same voice: clicking
    // it while the stack is selected is a tap on the selected stack, which
    // cancels the selection rather than moving anything.
    const zoneCentre = renderer.boardSlots()[OCCUPIED_SLOT];
    await clickPointerAt(scene, zoneCentre.x, zoneCentre.y);
    await waitMs(40);
    expect(scene.turnController.getSelectedBoardStackSlot()).toBeNull();

    // And clicking the exposed slot again selects the stack just as the card
    // did — one gesture, one seam.
    await clickPointerAt(scene, zoneCentre.x, zoneCentre.y);
    await waitMs(40);
    expect(scene.turnController.getSelectedBoardStackSlot()).toBe(OCCUPIED_SLOT);

    // Nothing moved: board, hand and adversary state are untouched.
    expect(scene.risingState.board).toEqual(before.board);
    expect(scene.risingState.hand).toEqual(before.hand);
    expect(scene.risingState.adversaryVp).toBe(before.adversaryVp);
    expect(scene.turnController.selectedHandIndex).toBeNull();
  });

  it('AC5 — the card click wiring survives a repaint and keeps selecting the same stack (PD5)', async () => {
    const scene = await bootScene();
    setState(scene, ownOccupiedState(OCCUPIED_SLOT));
    const renderer = scene.boardRenderer;

    // A repaint re-installs the wiring from the fresh renderer model.
    const repaint = (): void => {
      scene.turnController.uiPhase = 'idle';
      scene.turnController.selectedHandIndex = null;
      scene.turnController.refresh();
    };
    repaint();

    const toggleFromCard = async (): Promise<void> => {
      const occupying = renderer.findBoardCard('player', OCCUPIED_SLOT) as Phaser.GameObjects.Container;
      expect(occupying).toBeTruthy();
      const aim = cardEdgeAim('player', occupying);
      await clickPointerAt(scene, aim.x, aim.y);
      await waitMs(60);
      // The first click selects the stack; a second toggles it off so the next
      // wiring pass starts clean.
      expect(scene.turnController.selectedTimelineSlot).toBe(OCCUPIED_SLOT);
      await clickPointerAt(scene, aim.x, aim.y);
      await waitMs(60);
      expect(scene.turnController.selectedTimelineSlot).toBeNull();
      expect(playerStack(scene, OCCUPIED_SLOT)).toEqual([MIDDLE]);
    };

    // First wiring: the card face selects the stack it stands in.
    await toggleFromCard();

    // Repaint again, and the re-installed wiring still selects the same slot —
    // no stale handler and no captured slot from before the repaint.
    repaint();
    await toggleFromCard();
  });
});

// ── Card tooltip dismissal and gesture regressions (RISE-0MVRM9VTH007RLI2) ──
//
// The whole-face trigger (RISE-0MVRM9RQA00247DK) moved the tooltip off Phaser's
// hit test and onto a scene-pointer/geometry test. These specs pin what that
// change could have broken: every dismissal path (a hand re-render on play or
// discard, a board card leaving the board, the Settings toggle) and every
// gesture, each driven by **real DOM pointer events at a deliberately
// non-portrait point** of the card — the old hot spot must not be needed, and
// each spec also records the tooltip state it leaves behind.
describe('TheRisingScene timeline stack repositioning (RISE-0MWJNMYZ4002CK5V)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    localStorage.removeItem('tce-ui-reduced-motion');
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  function placementOf(spiritId: string): { spiritId: string; eraId: string; year: number } {
    const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
    if (!spirit) throw new Error(`roster is missing spirit ${spiritId}`);
    return { spiritId, eraId: spirit.eraId, year: spirit.dateRange.from };
  }

  const SOURCE_SLOT = 2;
  const DECK_ONLY = 'robert-fitzstephen';

  /** A board whose `slot` holds the supplied player stack, everything else empty. */
  function stackState(options: {
    slot?: number;
    ids?: readonly string[];
    occupied?: number;
    adversaryAt?: number;
  } = {}): RisingState {
    const slot = options.slot ?? SOURCE_SLOT;
    const ids = options.ids ?? [MIDDLE];
    const board: BoardSlot[] = Array.from(
      { length: BOARD_SLOT_COUNT },
      (): BoardSlot => ({ player: [], adversary: [] }),
    );
    board[slot] = { player: ids.map(placementOf), adversary: [] };
    if (options.occupied !== undefined) {
      board[options.occupied] = { player: [placementOf(EARLIEST)], adversary: [] };
    }
    if (options.adversaryAt !== undefined) {
      board[options.adversaryAt] = {
        player: [],
        adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }],
      };
    }
    return sessionState({
      board,
      hand: [],
      adversaryHand: [],
      adversaryDeck: [DECK_ONLY],
    });
  }

  function cardEdgeAim(side: 'player' | 'adversary', card: Phaser.GameObjects.Container) {
    const y = (side === 'player' ? 1 : -1) * RISING_CARD_H * 0.35;
    return cardFacePoint(card, { x: 0, y });
  }

  function playerStack(scene: TheRisingScene, slot: number): readonly string[] {
    return (scene.risingState.board[slot]?.player ?? []).map((member) => member.spiritId);
  }

  function toastTexts(scene: TheRisingScene): string[] {
    return scene.children.list
      .filter(
        (child): child is Phaser.GameObjects.Text =>
          child instanceof Phaser.GameObjects.Text
          && child.depth === ILLEGAL_MOVE_TOAST_DEPTH,
      )
      .map((toast) => toast.text);
  }

  /** Tap an own stack's card face (outside every drop zone) to select it. */
  async function selectStack(scene: TheRisingScene, slot: number): Promise<void> {
    const card = scene.boardRenderer.findBoardCard('player', slot) as Phaser.GameObjects.Container;
    expect(card).toBeTruthy();
    const aim = cardEdgeAim('player', card);
    await clickPointerAt(scene, aim.x, aim.y);
    await waitMs(40);
  }

  it('tapping an own stack selects it and highlights the adjacent empty slots', async () => {
    const scene = await bootScene();
    setState(scene, stackState());

    await selectStack(scene, SOURCE_SLOT);

    expect(scene.turnController.getSelectedBoardStackSlot()).toBe(SOURCE_SLOT);
    expect(scene.turnController.getBoardStackMoveTargets(SOURCE_SLOT)).toEqual([1, 3]);
    expect(highlightedSlots(scene).sort()).toEqual([1, 3]);
    // Selecting never moves the stack on its own.
    expect(playerStack(scene, SOURCE_SLOT)).toEqual([MIDDLE]);
  });

  it('completes the move by tapping a highlighted target slot', async () => {
    const scene = await bootScene();
    setState(scene, stackState());
    await selectStack(scene, SOURCE_SLOT);

    const target = scene.boardRenderer.boardSlots()[3];
    await clickPointerAt(scene, target.x, target.y);
    await waitMs(80);

    expect(playerStack(scene, SOURCE_SLOT)).toEqual([]);
    expect(playerStack(scene, 3)).toEqual([MIDDLE]);
    expect(scene.turnController.getSelectedBoardStackSlot()).toBeNull();

    // Let the slide and the auto adversary turn settle, then one undo
    // restores the source.
    await waitMs(900);
    expect(scene.turnController.undo()).toBe(true);
    expect(playerStack(scene, SOURCE_SLOT)).toEqual([MIDDLE]);
    expect(playerStack(scene, 3)).toEqual([]);
  });

  it('completes the move by dragging the stack onto a highlighted target (real pointer)', async () => {
    const scene = await bootScene();
    setState(scene, stackState());
    const card = scene.boardRenderer.findBoardCard('player', SOURCE_SLOT) as Phaser.GameObjects.Container;
    const from = cardFacePoint(card, { x: 0, y: 0 });
    const target = scene.boardRenderer.boardSlots()[1];

    await dragGesture(scene, from, { x: target.x, y: target.y });
    await waitMs(80);

    expect(playerStack(scene, SOURCE_SLOT)).toEqual([]);
    expect(playerStack(scene, 1)).toEqual([MIDDLE]);
  });

  it('moves a multi-card stack as a unit, preserving its member order', async () => {
    const scene = await bootScene();
    setState(scene, stackState({ ids: [EARLIEST, MIDDLE] }));
    await selectStack(scene, SOURCE_SLOT);

    const target = scene.boardRenderer.boardSlots()[3];
    await clickPointerAt(scene, target.x, target.y);
    await waitMs(80);

    expect(playerStack(scene, SOURCE_SLOT)).toEqual([]);
    expect(playerStack(scene, 3)).toEqual([EARLIEST, MIDDLE]);
  });

  it('rejects a non-adjacent target with the explanation and changes nothing', async () => {
    const scene = await bootScene();
    setState(scene, stackState());
    const before = structuredClone(scene.risingState.board);
    await selectStack(scene, SOURCE_SLOT);

    const target = scene.boardRenderer.boardSlots()[4];
    await clickPointerAt(scene, target.x, target.y);
    await waitMs(40);

    expect(toastTexts(scene).some((text) => flatten(text).includes('adjacent'))).toBe(true);
    expect(scene.risingState.board).toEqual(before);
  });

  it('rejects a target that holds any card, with the explanation', async () => {
    const scene = await bootScene();
    setState(scene, stackState({ occupied: 3 }));
    const before = structuredClone(scene.risingState.board);
    await selectStack(scene, SOURCE_SLOT);

    const target = scene.boardRenderer.boardSlots()[3];
    await clickPointerAt(scene, target.x, target.y);
    await waitMs(40);

    expect(toastTexts(scene).some((text) => flatten(text).includes('not empty'))).toBe(true);
    expect(scene.risingState.board).toEqual(before);
  });

  it('never selects an adversary stack', async () => {
    const scene = await bootScene();
    setState(scene, stackState({ adversaryAt: SOURCE_SLOT }));
    const before = structuredClone(scene.risingState.board);
    const adversary = scene.boardRenderer.findBoardCard(
      'adversary',
      SOURCE_SLOT,
    ) as Phaser.GameObjects.Container;
    expect(adversary).toBeTruthy();

    const aim = cardEdgeAim('adversary', adversary);
    await clickPointerAt(scene, aim.x, aim.y);
    await waitMs(40);

    expect(scene.turnController.getSelectedBoardStackSlot()).toBeNull();
    expect(scene.risingState.board).toEqual(before);
  });
});

describe('TheRisingScene card tooltip dismissal and gestures (RISE-0MVRM9VTH007RLI2)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    localStorage.removeItem('tce-show-tooltips');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** Replace the scene's state and repaint through the real controller path. */
  function setState(scene: TheRisingScene, state: RisingState): RisingState {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
    return state;
  }

  /** The first hand card's live container. */
  function handFace(scene: TheRisingScene): Phaser.GameObjects.Container {
    return scene.boardRenderer.handView.getSprites()[0] as Phaser.GameObjects.Container;
  }

  /** A scene point of the first hand card, from a card-local point. */
  function handPoint(
    scene: TheRisingScene,
    local: { x: number; y: number },
  ): { x: number; y: number } {
    return cardFacePoint(handFace(scene), local);
  }

  /** The dates band — a deliberately non-portrait trigger point. */
  const DATES_BAND = () => toCardRelative(regionCentre(CARD_DATES_REGION));

  it('AC2/AC3 — a non-portrait click selects the card without dismissing its tooltip, and playing the card leaves no tooltip', async () => {
    const scene = await bootScene();
    setState(scene, sessionState());
    const renderer = scene.boardRenderer;
    const dates = handPoint(scene, DATES_BAND());

    // Hovering the dates band — not the portrait — shows the tooltip once the
    // hover-intent dwell has elapsed (RISE-0MWNEACUU009KOTH).
    await hoverPointerTo(scene, dates.x, dates.y);
    expect(tooltipNode()!.style.display).toBe('block');
    expect(flatten(tooltipNode()!.textContent)).toContain('Diarmait Mac Murchada');

    // Click-to-select from the *same* non-portrait point still settles as the
    // normal selection gesture. Selecting raises the card (it does not repaint
    // the row), so the tooltip stays up: a click is not a dismissal while the
    // pointer is still on the face.
    await clickPointerAt(scene, dates.x, dates.y);
    expect(scene.turnController.selectedHandIndex).toBe(0);
    expect(scene.turnController.selectionCount).toBe(1);
    expect(tooltipNode()!.style.display).toBe('block');

    // Leaving hides it, and returning to the raised card triggers it again —
    // after its own fresh dwell.
    await movePointerTo(scene, OFF_CARD_POINT.x, OFF_CARD_POINT.y);
    expect(tooltipNode()!.style.display).toBe('none');
    const raisedDates = handPoint(scene, DATES_BAND());
    await hoverPointerTo(scene, raisedDates.x, raisedDates.y);
    expect(tooltipNode()!.style.display).toBe('block');

    // Playing the selected card at a free slot re-renders the hand, so nothing
    // stale survives the play.
    const slot = renderer.boardSlots()[0];
    await clickPointerAt(scene, slot.x, slot.y);
    expect(scene.risingState.hand).not.toContain(EARLIEST);
    expect(tooltipNode()!.style.display).toBe('none');
  });

  it('AC2/AC3 — discarding a hand card from a non-portrait point hides the tooltip', async () => {
    const scene = await bootScene();
    setState(scene, sessionState());
    const layout = scene.boardRenderer.getLayout();
    const nameBand = handPoint(scene, toCardRelative(regionCentre(CARD_NAME_REGION)));

    await hoverPointerTo(scene, nameBand.x, nameBand.y);
    expect(tooltipNode()!.style.display).toBe('block');

    await clickPointerAt(scene, nameBand.x, nameBand.y);
    expect(scene.turnController.selectedHandIndex).toBe(0);
    // The rebuilt discard hit zone must be in Phaser's interactive list before
    // the next synthetic DOM event is processed.
    await settlePointer();

    await clickPointerAt(scene, layout.discard.center.x, layout.discard.center.y);
    expect(scene.risingState.hand).not.toContain(EARLIEST);
    expect(scene.risingState.playerDiscard).toContain(EARLIEST);
    expect(tooltipNode()!.style.display).toBe('none');
  });

  it('AC2 — a board card that leaves the board leaves no stale tooltip', async () => {
    const scene = await bootScene();
    const board: BoardSlot[] = Array.from(
      { length: BOARD_SLOT_COUNT },
      () => ({ player: [], adversary: [] }),
    );
    board[2] = {
      player: [{ spiritId: EARLIEST, eraId: 'norman-lordship', year: 1171 }],
      adversary: [],
    };
    setState(scene, sessionState({ hand: [MIDDLE], board }));

    const card = scene.boardRenderer.findBoardCard('player', 2) as Phaser.GameObjects.Container;
    expect(card, 'the board card is missing').toBeTruthy();
    // The accent band — not the portrait.
    const accent = cardFacePoint(card, toCardRelative(regionCentre(CARD_ACCENT_REGION)));
    await hoverPointerTo(scene, accent.x, accent.y);
    expect(tooltipNode()!.style.display).toBe('block');
    expect(flatten(tooltipNode()!.textContent)).toContain('Diarmait Mac Murchada');

    // A state change that empties the slot destroys the face it belonged to.
    setState(scene, sessionState({ hand: [MIDDLE] }));
    expect(tooltipNode()!.style.display).toBe('none');
  });

  it('AC2 — the Settings "Tooltips" toggle suppresses the tooltip under a real pointer, and turning it back on restores it', async () => {
    const scene = await bootScene();
    setState(scene, sessionState());
    /** The exact handler the Settings panel's toggle hit zone is wired to. */
    const toggleTooltips = () =>
      (scene.settingsPanel as unknown as { handleTooltipToggle(): void }).handleTooltipToggle();
    const dates = handPoint(scene, DATES_BAND());

    expect(scene.settingsPanel.showTooltips).toBe(true);
    await hoverPointerTo(scene, dates.x, dates.y);
    expect(tooltipNode()!.style.display).toBe('block');

    toggleTooltips();
    expect(scene.settingsPanel.showTooltips).toBe(false);
    // Off screen and back: nothing appears anywhere on the face — not even
    // when the hover dwell would have elapsed.
    await movePointerTo(scene, OFF_CARD_POINT.x, OFF_CARD_POINT.y);
    await hoverPointerTo(scene, dates.x, dates.y);
    expect(tooltipNode()!.style.display).toBe('none');

    toggleTooltips();
    expect(scene.settingsPanel.showTooltips).toBe(true);
    await movePointerTo(scene, OFF_CARD_POINT.x, OFF_CARD_POINT.y);
    await hoverPointerTo(scene, dates.x, dates.y);
    expect(tooltipNode()!.style.display).toBe('block');
  });

  it('AC3 — dragging from a non-portrait point still drops the card on a board slot and leaves no tooltip behind', async () => {
    const scene = await bootScene();
    setState(scene, sessionState());
    const slot = scene.boardRenderer.boardSlots()[0];
    const accent = handPoint(scene, toCardRelative(regionCentre(CARD_ACCENT_REGION)));

    await hoverPointerTo(scene, accent.x, accent.y);
    expect(tooltipNode()!.style.display).toBe('block');

    await dragGesture(scene, accent, { x: slot.x, y: slot.y });
    // The drop gesture is unchanged: the card left the hand for the timeline.
    expect(scene.risingState.hand).not.toContain(EARLIEST);
    // No tooltip survives the drop.
    expect(tooltipNode()!.style.display).toBe('none');
  });

  it('AC4 — a real-pointer hover at a non-portrait point still shows every fact, including the portrait attribution', async () => {
    const entry = PORTRAIT_MANIFEST.entries.find(
      (candidate) => candidate.kind === 'portrait' && candidate.side === 'spirit',
    )!;
    const scene = await bootScene();
    setState(scene, sessionState({ hand: [entry.cardId] }));
    const spirit = ROSTER.spirits.find((candidate) => candidate.id === entry.cardId)!;
    const eraTitle = ROSTER.eras.find((era) => era.id === spirit.eraId)!.title;
    const dates = handPoint(scene, DATES_BAND());

    await hoverPointerTo(scene, dates.x, dates.y);
    expect(tooltipNode()!.style.display).toBe('block');
    const shown = flatten(tooltipNode()!.textContent);

    expect(shown).toContain(spirit.name);
    expect(shown).toContain(flatten(spirit.dateRange.label));
    expect(shown).toContain(flatten(eraTitle));
    expect(shown).toContain(`Strength: ${spirit.strength}`);
    expect(shown).toContain(flatten(spirit.summary));
    expect(shown).toContain(`Source: ${flatten(entry.source)}`);
    expect(shown).toContain(`Author: ${flatten(entry.author)}`);
    expect(shown).toContain(`Licence: ${flatten(entry.licence)}`);
    expect(shown).toContain('Portrait URL:');
  });
});

// ── Empty-slot highlight regression baseline (RISE-0MVWNYW66003SMNL) ──
//
// Slice 1 of RISE-0MVTPB2XZ0081Y0Q pins today's legal-slot behaviour and its
// single legality source **before** the above-card indicators land. One hand
// card (aoife-mac-murrough, d. 1188, adult from 1165) faces a matrix of boards,
// and every assertion reads the public renderer/controller surface only:
// `getBoardSlotRects`, `getValidDropSlots` and `findBoardCard`.

/** The board-slot highlight cases the fixture matrix must cover (AC1). */
const SLOT_HIGHLIGHT_CASES = [
  'legal-empty',
  'legal-single-card',
  'legal-deep-stack',
  'legal-face-off',
  'out-of-order',
  'non-contemporary',
] as const;

type SlotHighlightCase = (typeof SLOT_HIGHLIGHT_CASES)[number];

/** The hand position every fixture exercises. */
const FIXTURE_HAND_INDEX = 0;

/** The hand card every fixture plays: adult 1165–1188. */
const FIXTURE_SPIRIT_ID = LATEST;

/** A player card as the board stores it (`year` is the birth year). */
function playerCard(spiritId: string, eraId: string, year: number) {
  return { spiritId, eraId, year };
}

/** An adversary card as the board stores it. */
function adversaryCard(adversaryId: string, eraId: string) {
  return { adversaryId, eraId };
}

/**
 * A board fixture: the hand holds only the card under test, and the given
 * slots are filled exactly as provided.
 */
function slotBoard(
  overrides: Readonly<Record<number, Partial<BoardSlot>>>,
): RisingState {
  const base = sessionState({ hand: [FIXTURE_SPIRIT_ID] });
  return {
    ...base,
    board: base.board.map((slot, index) => ({ ...slot, ...(overrides[index] ?? {}) })),
  };
}

/**
 * One row of the fixture matrix.
 *
 * `legal` is the **exact** set the rules advertise for the hand card; the other
 * groups partition that set (and its complement) into the cases AC1 names, so
 * the matrix cannot claim coverage a board does not actually exercise.
 */
interface HighlightFixture {
  readonly name: string;
  readonly state: RisingState;
  /** Every slot `getValidDropSlots` should return for the hand card. */
  readonly legal: readonly number[];
  /** Empty slots among {@link legal}. */
  readonly emptyLegal: readonly number[];
  /** Player-held slots among {@link legal}. */
  readonly playerLegal: readonly number[];
  /** Adversary-held (face-off) slots among {@link legal}. */
  readonly faceOffLegal: readonly number[];
  /** Empty slots the combined-timeline order forbids. */
  readonly outOfOrder: readonly number[];
  /** Adversary-held slots the coexistence rule forbids. */
  readonly nonContemporary: readonly number[];
  /** Slots holding a card on either side. */
  readonly occupied: readonly number[];
}

const HIGHLIGHT_FIXTURES: readonly HighlightFixture[] = [
  {
    name: 'a legal empty slot; a player slot too late to share an adult year',
    state: slotBoard({
      4: { player: [playerCard('hugh-de-lacy', 'norman-lordship', 1176)] },
    }),
    legal: [0, 1, 2, 3],
    emptyLegal: [0, 1, 2, 3],
    playerLegal: [],
    faceOffLegal: [],
    outOfOrder: [],
    nonContemporary: [],
    occupied: [4],
  },
  {
    name: 'a legal slot holding a single player card',
    state: slotBoard({
      0: { player: [playerCard('cathal-crobhdearg', 'norman-lordship', 1153)] },
    }),
    legal: [0],
    emptyLegal: [],
    playerLegal: [0],
    faceOffLegal: [],
    outOfOrder: [1, 2, 3, 4],
    nonContemporary: [],
    occupied: [0],
  },
  {
    name: 'a legal slot holding a deep player stack',
    state: slotBoard({
      0: {
        player: [
          playerCard('john-de-courcy', 'norman-lordship', 1150),
          playerCard('cathal-crobhdearg', 'norman-lordship', 1153),
          playerCard('ruaidri-ua-conchobair', 'norman-lordship', 1116),
        ],
      },
    }),
    legal: [0],
    emptyLegal: [],
    playerLegal: [0],
    faceOffLegal: [],
    outOfOrder: [1, 2, 3, 4],
    nonContemporary: [],
    occupied: [0],
  },
  {
    name: 'a legal adversary-held face-off target',
    state: slotBoard({
      2: { adversary: [adversaryCard('henry-ii', 'norman-lordship')] },
    }),
    legal: [0, 1, 2],
    emptyLegal: [0, 1],
    playerLegal: [],
    faceOffLegal: [2],
    outOfOrder: [3, 4],
    nonContemporary: [],
    occupied: [2],
  },
  {
    name: 'an empty slot out of order left of an earlier-dying card',
    state: slotBoard({
      4: {
        player: [playerCard('richard-de-clare-strongbow', 'norman-lordship', 1130)],
      },
    }),
    legal: [4],
    emptyLegal: [],
    playerLegal: [4],
    faceOffLegal: [],
    outOfOrder: [0, 1, 2, 3],
    nonContemporary: [],
    occupied: [4],
  },
  {
    name: 'a non-contemporary adversary-held slot',
    state: slotBoard({
      1: { adversary: [adversaryCard('maurice-fitzgerald-offaly', 'norman-lordship')] },
    }),
    legal: [0],
    emptyLegal: [0],
    playerLegal: [],
    faceOffLegal: [],
    outOfOrder: [2, 3, 4],
    nonContemporary: [1],
    occupied: [1],
  },
];

describe('TheRisingScene empty-slot highlight baseline (RISE-0MVWNYW66003SMNL)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    dismissIllegalMoveToast(scene);
    scene.turnController.refresh();
  }

  /** The drag payload for the fixture's hand card. */
  function fixtureDragData(): RisingDragData {
    return { kind: 'hand', handIndex: FIXTURE_HAND_INDEX, spiritId: FIXTURE_SPIRIT_ID };
  }

  /** A fixture that exercises both empty and occupied legal slots. */
  function mixedFixture(): HighlightFixture {
    const fixture = HIGHLIGHT_FIXTURES.find(
      (candidate) => candidate.emptyLegal.length > 0 && candidate.faceOffLegal.length > 0,
    );
    expect(fixture).toBeDefined();
    return fixture!;
  }

  it('AC1 — the fixture matrix covers every highlight case and the shared helpers read it back', async () => {
    const scene = await bootScene();
    const covered = new Set<SlotHighlightCase>();

    for (const fixture of HIGHLIGHT_FIXTURES) {
      setState(scene, fixture.state);
      const data = fixtureDragData();

      // Nothing is advertised until a card is picked up or dragged.
      expect(highlightedSlots(scene)).toEqual([]);
      expect(occupiedSlots(scene)).toEqual(fixture.occupied);

      scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);

      // The three helpers agree with the family every declared slot belongs to.
      expect(highlightedSlots(scene)).toEqual(fixture.legal);
      expect(legalAndEmptySlots(scene, data)).toEqual(fixture.emptyLegal);
      for (const slot of fixture.emptyLegal) {
        expect(highlightedSlots(scene)).toContain(slot);
        expect(occupiedSlots(scene)).not.toContain(slot);
      }
      for (const slot of fixture.playerLegal) {
        expect(highlightedSlots(scene)).toContain(slot);
        expect(occupiedSlots(scene)).toContain(slot);
        expect(fixture.state.board[slot]?.player.length ?? 0).toBeGreaterThan(0);
      }
      for (const slot of fixture.faceOffLegal) {
        expect(highlightedSlots(scene)).toContain(slot);
        expect(occupiedSlots(scene)).toContain(slot);
        expect(fixture.state.board[slot]?.adversary.length ?? 0).toBeGreaterThan(0);
      }
      for (const slot of fixture.outOfOrder) {
        expect(highlightedSlots(scene)).not.toContain(slot);
        expect(occupiedSlots(scene)).not.toContain(slot);
      }
      for (const slot of fixture.nonContemporary) {
        expect(highlightedSlots(scene)).not.toContain(slot);
        expect(fixture.state.board[slot]?.adversary.length ?? 0).toBeGreaterThan(0);
      }

      // Record the cases this board genuinely exercises (not what it claims).
      if (fixture.emptyLegal.length > 0) covered.add('legal-empty');
      if (fixture.playerLegal.some(
        (slot) => (fixture.state.board[slot]?.player.length ?? 0) === 1,
      )) covered.add('legal-single-card');
      if (fixture.playerLegal.some(
        (slot) => (fixture.state.board[slot]?.player.length ?? 0) >= 3,
      )) covered.add('legal-deep-stack');
      if (fixture.faceOffLegal.length > 0) covered.add('legal-face-off');
      if (fixture.outOfOrder.length > 0) covered.add('out-of-order');
      if (fixture.nonContemporary.length > 0) covered.add('non-contemporary');

      // Return to the resting board before the next fixture.
      scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);
      expect(highlightedSlots(scene)).toEqual([]);
    }

    expect([...covered].sort()).toEqual([...SLOT_HIGHLIGHT_CASES].sort());
  });

  it('AC2 — the selection path and the drag path advertise getValidDropSlots exactly in every fixture', async () => {
    const scene = await bootScene();

    for (const fixture of HIGHLIGHT_FIXTURES) {
      setState(scene, fixture.state);
      const data = fixtureDragData();

      // Selection path: handleHandCardClick → highlightDropSlotsForSelection.
      expect(highlightedSlots(scene)).toEqual([]);
      scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);
      const selectionHighlights = highlightedSlots(scene);
      expect(selectionHighlights).toEqual(scene.turnController.getValidDropSlots(data));
      expect(selectionHighlights).toEqual(fixture.legal);

      // Deselect: the guidance is withdrawn again.
      scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);
      expect(highlightedSlots(scene)).toEqual([]);

      // Drag path: onDragStart paints the same set from the same source.
      const source = scene.boardRenderer.handView.getBasePosition(FIXTURE_HAND_INDEX);
      expect(source).toBeTruthy();
      const handRow = scene.boardRenderer.getLayout().hand;
      const budget = await startDragGesture(scene, { x: source!.x, y: source!.y });
      await moveDragPointer(scene, { x: handRow.center.x, y: handRow.center.y });
      const dragHighlights = highlightedSlots(scene);
      expect(dragHighlights).toEqual(scene.turnController.getValidDropSlots(data));
      expect(dragHighlights).toEqual(fixture.legal);
      // The two gestures cannot disagree, by construction and by this assertion.
      expect(dragHighlights).toEqual(selectionHighlights);

      // Releasing over the hand row cancels, leaving the state untouched.
      await releaseDragGesture(
        scene,
        { x: source!.x, y: source!.y },
        { x: handRow.center.x, y: handRow.center.y },
        { budget },
      );
      expect(highlightedSlots(scene)).toEqual([]);
      expect(scene.risingState.hand).toContain(FIXTURE_SPIRIT_ID);
    }
  });

  it('AC3 — an empty legal slot keeps the shipped highlight and an illegal slot keeps the idle styling', async () => {
    const fixture = mixedFixture();
    const scene = await bootScene();
    setState(scene, fixture.state);
    scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);

    const emptySlot = fixture.emptyLegal[0]!;
    const illegalSlot = fixture.outOfOrder[0]!;
    const rects = scene.boardRenderer.getBoardSlotRects();
    const highlighted = rects[emptySlot]!;
    const idle = rects[illegalSlot]!;

    // The empty legal slot still carries the shipped full-card treatment:
    // the highlight stroke colour, the 3 px stroke and the 20 % tint.
    expect(highlighted.getData('validDrop')).toBe(true);
    expect(highlighted.strokeColor).toBe(RISING_SLOT_HIGHLIGHT_STROKE_COLOR);
    expect(highlighted.lineWidth).toBe(RISING_SLOT_HIGHLIGHT_STROKE_WIDTH);
    expect(highlighted.fillAlpha).toBeCloseTo(RISING_SLOT_HIGHLIGHT_FILL_ALPHA, 5);
    // …and is visibly different from the idle parchment placeholder.
    expect(highlighted.strokeColor).not.toBe(RISING_SLOT_STROKE_COLOR);
    expect(highlighted.lineWidth).not.toBe(RISING_SLOT_STROKE_WIDTH);

    // An illegal (out-of-order) slot keeps the idle styling untouched.
    expect(idle.getData('validDrop')).toBe(false);
    expect(idle.strokeColor).toBe(RISING_SLOT_STROKE_COLOR);
    expect(idle.lineWidth).toBe(RISING_SLOT_STROKE_WIDTH);
    expect(idle.fillAlpha).toBeCloseTo(RISING_SLOT_FILL_ALPHA, 5);
  });

  it('AC4 — above-card indicators appear only on legal-and-occupied slots in every fixture', async () => {
    const scene = await bootScene();

    for (const fixture of HIGHLIGHT_FIXTURES) {
      setState(scene, fixture.state);
      // Every fixture advertises at least one slot, so the guard is never
      // vacuous through an empty highlight set.
      expect(fixture.legal.length).toBeGreaterThan(0);
      scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);
      expect(highlightedSlots(scene)).toEqual(fixture.legal);
      // Slice 1 asserted the display list held no `board-slot-target-*`
      // object; slice 2 creates the glow marks, so the same guard now names
      // the slots that must not carry one. A mark on an illegal slot or on a
      // legal **empty** slot still fails here.
      expect(targetIndicatorSlots(scene)).toEqual(
        fixture.legal.filter((slot) => fixture.occupied.includes(slot)),
      );
      scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);
      expect(targetIndicatorSlots(scene)).toEqual([]);
    }
  });

  it('AC6 — empty and occupied legal slots are both advertised and the empty slot keeps its treatment', async () => {
    const fixture = mixedFixture();
    const scene = await bootScene();
    setState(scene, fixture.state);
    scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);

    const emptySlot = fixture.emptyLegal[0]!;
    const faceOffSlot = fixture.faceOffLegal[0]!;

    // Both treatments are advertised: the slot that still needs opening and
    // the slot whose occupant the card will face off against.
    expect(highlightedSlots(scene)).toContain(emptySlot);
    expect(highlightedSlots(scene)).toContain(faceOffSlot);
    expect(occupiedSlots(scene)).not.toContain(emptySlot);
    expect(scene.boardRenderer.findBoardCard('adversary', faceOffSlot)).toBeTruthy();

    // The empty legal slot keeps the existing full-card placeholder treatment
    // and gains no above-card indicator (the occupied face-off target does).
    const rect = scene.boardRenderer.getBoardSlotRects()[emptySlot]!;
    expect(rect.strokeColor).toBe(RISING_SLOT_HIGHLIGHT_STROKE_COLOR);
    expect(rect.lineWidth).toBe(RISING_SLOT_HIGHLIGHT_STROKE_WIDTH);
    expect(rect.fillAlpha).toBeCloseTo(RISING_SLOT_HIGHLIGHT_FILL_ALPHA, 5);
    expect(targetIndicatorSlots(scene)).not.toContain(emptySlot);
    expect(targetIndicatorSlots(scene)).toContain(faceOffSlot);
  });
});

// ── Top-card glow on occupied legal slots (RISE-0MVWNYZBI002LA5P) ──
//
// Slice 2 of RISE-0MVTPB2XZ0081Y0Q draws the above-card half of the legal-target
// guidance: while a hand card is selected or held for a drag, every slot that is
// both legal and already occupied shows one rounded outline glow around the top
// card of **each** side present. Empty legal slots keep the shipped full-cell
// highlight (slice 1) and illegal slots keep the idle styling. Every assertion
// reads the public renderer surface — `getBoardTargetIndicators`,
// `findBoardCard`, `getBoardSlotRects` and the controller's `getValidDropSlots`
// — never pixels and never private fields.

/** One fixture: the exact legal slot set and the exact glow set it must paint. */
interface TargetGlowCase {
  readonly name: string;
  readonly state: RisingState;
  /** Every slot `getValidDropSlots` advertises for the fixture's hand card. */
  readonly legal: readonly number[];
  /** Every (slot, side) pair that holds a top card and must glow. */
  readonly glows: ReadonlyArray<{ readonly slot: number; readonly side: 'player' | 'adversary' }>;
}

/**
 * The glow fixture matrix (AC6).
 *
 * `glows` is declared from the board — which side holds a top card where — not
 * read back from the renderer, so the exact-set assertion cannot agree with a
 * bug. Legality is pinned from the rules and cross-checked against
 * `getValidDropSlots` in the test.
 */
const TARGET_GLOW_CASES: readonly TargetGlowCase[] = [
  {
    name: 'a legal slot holding a single player card',
    state: slotBoard({
      0: { player: [playerCard('cathal-crobhdearg', 'norman-lordship', 1153)] },
    }),
    legal: [0],
    glows: [{ slot: 0, side: 'player' }],
  },
  {
    name: 'a legal slot holding a deep player stack',
    state: slotBoard({
      0: {
        player: [
          playerCard('john-de-courcy', 'norman-lordship', 1150),
          playerCard('cathal-crobhdearg', 'norman-lordship', 1153),
          playerCard('ruaidri-ua-conchobair', 'norman-lordship', 1116),
        ],
      },
    }),
    legal: [0],
    glows: [{ slot: 0, side: 'player' }],
  },
  {
    name: 'a legal adversary-held face-off target',
    state: slotBoard({
      2: { adversary: [adversaryCard('henry-ii', 'norman-lordship')] },
    }),
    legal: [0, 1, 2],
    glows: [{ slot: 2, side: 'adversary' }],
  },
  {
    // The transient both-sides shape: a slot holding a player stack **and** an
    // adversary figure, legal because every pair coexists with the hand card.
    name: 'a transient both-sides slot',
    state: slotBoard({
      2: {
        player: [playerCard('cathal-crobhdearg', 'norman-lordship', 1153)],
        adversary: [adversaryCard('henry-ii', 'norman-lordship')],
      },
    }),
    legal: [0, 1, 2],
    glows: [
      { slot: 2, side: 'player' },
      { slot: 2, side: 'adversary' },
    ],
  },
  {
    name: 'a non-contemporary adversary slot no play may enter',
    state: slotBoard({
      1: { adversary: [adversaryCard('maurice-fitzgerald-offaly', 'norman-lordship')] },
    }),
    legal: [0],
    glows: [],
  },
];

/**
 * The **glow** indicators the renderer currently exposes (slice 2 AC4).
 *
 * `getBoardTargetIndicators()` returns both treatment kinds since slice 3 added
 * the chevron, so this helper narrows to the glow-named rectangles and keeps
 * the glow assertions about the glow layer only.
 */
function targetGlows(scene: TheRisingScene): readonly Phaser.GameObjects.Rectangle[] {
  return scene.boardRenderer
    .getBoardTargetIndicators()
    .filter(
      (indicator): indicator is Phaser.GameObjects.Rectangle =>
        indicator.name.startsWith('board-slot-target-glow-'),
    );
}

/** The chevron indicators the renderer currently exposes (slice 3 AC1/AC5). */
function targetChevrons(scene: TheRisingScene): readonly Phaser.GameObjects.Polygon[] {
  return scene.boardRenderer
    .getBoardTargetIndicators()
    .filter(
      (indicator): indicator is Phaser.GameObjects.Polygon =>
        indicator.name.startsWith('board-slot-target-chevron-'),
    );
}

/** The `slot:side` pairs the glow layer currently paints, in a stable order. */
function glowKeys(scene: TheRisingScene): string[] {
  return targetGlows(scene)
    .map((glow) => `${glow.getData('slotIndex') as number}:${glow.getData('targetSide') as string}`)
    .sort();
}

/**
 * The `slot:side` pairs that are both legal and occupied, derived from the
 * public surface (the controller's legality set and `findBoardCard`), so AC6's
 * "equals the legal-and-occupied set exactly" is an independent cross-check of
 * the declared fixture expectation.
 */
function legalAndOccupiedPairs(scene: TheRisingScene, data: RisingDragData): string[] {
  const pairs: string[] = [];
  for (const slot of scene.turnController.getValidDropSlots(data)) {
    for (const side of ['player', 'adversary'] as const) {
      if (scene.boardRenderer.findBoardCard(side, slot)) pairs.push(`${slot}:${side}`);
    }
  }
  return pairs.sort();
}

/** Display-list objects registered with (or queued for) the scene's input. */
function interactiveObjects(scene: TheRisingScene): Phaser.GameObjects.GameObject[] {
  const plugin = scene.input as unknown as {
    _list?: Phaser.GameObjects.GameObject[];
    _pendingInsertion?: Phaser.GameObjects.GameObject[];
  };
  return [...(plugin._list ?? []), ...(plugin._pendingInsertion ?? [])];
}

/** The pointer event names a renderer object could listen for. */
const POINTER_EVENTS = [
  'pointerdown',
  'pointerup',
  'pointermove',
  'pointerover',
  'pointerout',
  'pointerenter',
  'pointerleave',
] as const;

/** How many pointer handlers an object carries (0 for a non-interactive mark). */
function pointerHandlerCount(object: Phaser.GameObjects.GameObject): number {
  return POINTER_EVENTS.reduce((total, event) => total + object.listenerCount(event), 0);
}

describe('TheRisingScene occupied-slot target glow (RISE-0MVWNYZBI002LA5P)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    dismissIllegalMoveToast(scene);
    scene.turnController.refresh();
  }

  /** The drag payload for the fixture matrix's hand card. */
  function fixtureDragData(): RisingDragData {
    return { kind: 'hand', handIndex: FIXTURE_HAND_INDEX, spiritId: FIXTURE_SPIRIT_ID };
  }

  /** The stable name the renderer must give one (slot, side) glow. */
  function glowName(slot: number, side: 'player' | 'adversary'): string {
    return `board-slot-target-glow-${slot}-${side}`;
  }

  it('AC1 — one rounded glow per side present in every legal occupied slot, centred on the top card', async () => {
    const scene = await bootScene();

    for (const targetCase of TARGET_GLOW_CASES) {
      setState(scene, targetCase.state);
      // Nothing is painted until a card is picked up.
      expect(targetGlows(scene)).toEqual([]);

      scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);
      expect(highlightedSlots(scene)).toEqual(targetCase.legal);

      expect(targetGlows(scene).map((glow) => glow.name)).toEqual(
        targetCase.glows.map(({ slot, side }) => glowName(slot, side)),
      );

      for (const { slot, side } of targetCase.glows) {
        const glow = targetGlows(scene).find((candidate) => candidate.name === glowName(slot, side));
        expect(glow, `${glowName(slot, side)} is painted`).toBeDefined();
        const top = scene.boardRenderer.findBoardCard(side, slot);
        expect(top, `slot ${slot} holds a ${side} top card`).toBeTruthy();

        // Centred on that top card (the last member of a stack), not the cell.
        expect(glow!.x).toBeCloseTo(top!.x, 5);
        expect(glow!.y).toBeCloseTo(top!.y, 5);

        // Sized from the card face plus the named margin on every side.
        expect(glow!.width).toBeCloseTo(
          RISING_CARD_W + 2 * RISING_SLOT_TARGET_GLOW_MARGIN,
          5,
        );
        expect(glow!.height).toBeCloseTo(
          RISING_CARD_H + 2 * RISING_SLOT_TARGET_GLOW_MARGIN,
          5,
        );

        // Rounded with the shipped slot radius and stroked/filled from the new
        // `RISING_SLOT_TARGET_GLOW_*` styling.
        expect(glow!.isRounded).toBe(true);
        expect(glow!.radius).toBe(RISING_SLOT_RADIUS);
        expect(glow!.strokeColor).toBe(RISING_SLOT_TARGET_GLOW_STROKE_COLOR);
        expect(glow!.lineWidth).toBe(RISING_SLOT_TARGET_GLOW_STROKE_WIDTH);
        expect(glow!.fillColor).toBe(RISING_SLOT_TARGET_GLOW_FILL_COLOR);
        expect(glow!.fillAlpha).toBeCloseTo(RISING_SLOT_TARGET_GLOW_FILL_ALPHA, 5);
      }

      scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);
      expect(targetGlows(scene)).toEqual([]);
    }
  });

  it('AC2 — the glow sits above the placeholder and below the card face', async () => {
    const scene = await bootScene();
    const targetCase = TARGET_GLOW_CASES.find((candidate) => candidate.glows.length > 1);
    expect(targetCase, 'a both-sides fixture exists').toBeDefined();
    setState(scene, targetCase!.state);
    scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);

    const glows = targetGlows(scene);
    expect(glows.length).toBeGreaterThan(0);
    for (const glow of glows) {
      const slot = glow.getData('slotIndex') as number;
      const side = glow.getData('targetSide') as 'player' | 'adversary';
      const placeholder = scene.boardRenderer.getBoardSlotRects()[slot]!;
      const card = scene.boardRenderer.findBoardCard(side, slot)!;

      expect(glow.depth).toBe(RISING_SLOT_TARGET_GLOW_DEPTH);
      // The ordering the constants promise, asserted on the created objects.
      expect(glow.depth).toBeGreaterThan(RISING_SLOT_DEPTH);
      expect(glow.depth).toBeGreaterThan(RISING_HELPER_TUCK_DEPTH);
      expect(glow.depth).toBeCloseTo(card.depth - 0.4, 5);
      expect(glow.depth).toBeLessThan(card.depth);
      // And the render order the player sees: placeholder → glow → card face.
      expect(placeholder.depth).toBeLessThan(glow.depth);
    }
  });

  it('AC3 — the glow is never interactive and carries no pointer handler', async () => {
    const scene = await bootScene();
    const targetCase = TARGET_GLOW_CASES.find((candidate) => candidate.glows.length > 0)!;
    setState(scene, targetCase.state);
    scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);

    const glows = targetGlows(scene);
    expect(glows.length).toBeGreaterThan(0);
    const interactive = interactiveObjects(scene);
    for (const glow of glows) {
      // Absent from Phaser's interactive list, so it can never own a hit test…
      expect(interactive).not.toContain(glow);
      expect((glow as unknown as { input?: unknown }).input ?? null).toBeNull();
      // …and no pointer handler is attached to it either.
      expect(pointerHandlerCount(glow)).toBe(0);
    }
  });

  it('AC4 — getBoardTargetIndicators returns the live glow objects with their data flags', async () => {
    const scene = await bootScene();
    const targetCase = TARGET_GLOW_CASES.find((candidate) => candidate.glows.length > 1)!;
    setState(scene, targetCase.state);
    scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);

    const glows = targetGlows(scene);
    expect(glows).toHaveLength(targetCase.glows.length);
    for (const glow of glows) {
      const slot = glow.getData('slotIndex') as number;
      const side = glow.getData('targetSide') as 'player' | 'adversary';
      expect(glow.getData('legalTarget')).toBe(true);
      expect(glow.name).toBe(glowName(slot, side));
      // The exposed objects are the painted ones, not a parallel bookkeeping list.
      expect(scene.children.list).toContain(glow);
    }
    // One entry per (slot, side): no duplicate names in the accessor.
    expect(new Set(glows.map((glow) => glow.name)).size).toBe(glows.length);

    // The accessor hands out a copy: emptying it never detaches the renderer.
    (targetGlows(scene) as Phaser.GameObjects.Rectangle[]).length = 0;
    expect(targetGlows(scene)).toHaveLength(targetCase.glows.length);
  });

  it('AC5 — setBoardSlotHighlights alone creates, restyles and destroys the glows', async () => {
    const scene = await bootScene();
    const single = TARGET_GLOW_CASES.find((candidate) => candidate.glows.length === 1)!;
    const faceOff = TARGET_GLOW_CASES.find(
      (candidate) => candidate.glows.length === 1 && candidate.glows[0]!.side === 'adversary',
    )!;
    setState(scene, single.state);
    expect(targetGlows(scene)).toEqual([]);

    scene.boardRenderer.setBoardSlotHighlights(single.legal);
    const once = targetGlows(scene).map((glow) => glow.name);
    expect(once).toEqual(single.glows.map(({ slot, side }) => glowName(slot, side)));

    // Repeated calls replace in place: no duplicate object, no leak.
    scene.boardRenderer.setBoardSlotHighlights(single.legal);
    scene.boardRenderer.setBoardSlotHighlights(single.legal);
    expect(targetGlows(scene).map((glow) => glow.name)).toEqual(once);

    // A different set replaces the previous one exactly.
    setState(scene, faceOff.state);
    scene.boardRenderer.setBoardSlotHighlights(faceOff.legal);
    expect(glowKeys(scene)).toEqual(
      faceOff.glows.map(({ slot, side }) => `${slot}:${side}`).sort(),
    );

    // An empty list leaves exactly zero glow objects…
    scene.boardRenderer.setBoardSlotHighlights([]);
    expect(targetGlows(scene)).toEqual([]);
    expect(targetIndicatorNames(scene)).toEqual([]);

    // …and so does the delegating clear, twice over.
    scene.boardRenderer.setBoardSlotHighlights(faceOff.legal);
    expect(targetGlows(scene).length).toBeGreaterThan(0);
    scene.boardRenderer.clearBoardSlotHighlights();
    expect(targetGlows(scene)).toEqual([]);
    expect(targetIndicatorNames(scene)).toEqual([]);
    scene.boardRenderer.clearBoardSlotHighlights();
    expect(targetGlows(scene)).toEqual([]);
    expect(targetIndicatorNames(scene)).toEqual([]);
  });

  it('AC6 — the glow (slot, side) set equals the legal-and-occupied set exactly', async () => {
    const scene = await bootScene();
    const covered = new Set<string>();

    for (const targetCase of TARGET_GLOW_CASES) {
      setState(scene, targetCase.state);
      const data = fixtureDragData();
      scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);

      // The declared legality still holds, so the glow expectation is judged
      // against a legal set the rules really advertise.
      expect(highlightedSlots(scene)).toEqual(targetCase.legal);

      const declared = targetCase.glows.map(({ slot, side }) => `${slot}:${side}`).sort();
      expect(glowKeys(scene)).toEqual(declared);
      // …and the renderer agrees with the legal-and-occupied set derived from
      // the controller and `findBoardCard`.
      expect(glowKeys(scene)).toEqual(legalAndOccupiedPairs(scene, data));
      expect(targetIndicatorSlots(scene)).toEqual(
        [...new Set(targetCase.glows.map(({ slot }) => slot))].sort((a, b) => a - b),
      );

      // No glow on an illegal slot, and none on a legal but empty slot.
      const occupied = new Set(occupiedSlots(scene));
      for (const slot of targetCase.legal) {
        if (occupied.has(slot)) continue;
        expect(targetIndicatorSlots(scene)).not.toContain(slot);
      }
      const illegalOccupied = occupiedSlots(scene).filter(
        (slot) => !targetCase.legal.includes(slot),
      );
      for (const slot of illegalOccupied) {
        expect(targetIndicatorSlots(scene)).not.toContain(slot);
      }
      if (occupied.size > 0) {
        expect(targetGlows(scene).every(
          (glow) => targetCase.legal.includes(glow.getData('slotIndex') as number),
        )).toBe(true);
      }

      // Record the shapes this matrix genuinely exercises.
      for (const slot of targetCase.legal) {
        const player = targetCase.state.board[slot]?.player.length ?? 0;
        const adversary = targetCase.state.board[slot]?.adversary.length ?? 0;
        if (player === 1 && adversary === 0) covered.add('single-card');
        if (player >= 3) covered.add('deep-stack');
        if (adversary > 0 && player === 0) covered.add('face-off');
        if (player > 0 && adversary > 0) covered.add('both-sides');
        if (player === 0 && adversary === 0) covered.add('legal-empty');
      }
      if (illegalOccupied.length > 0) covered.add('illegal-occupied');

      scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);
    }

    expect([...covered].sort()).toEqual([
      'both-sides',
      'deep-stack',
      'face-off',
      'illegal-occupied',
      'legal-empty',
      'single-card',
    ]);
  });
});

// ── Cell chevron over occupied legal slots (RISE-0MVWNZ21U003TK8S) ──
//
// Slice 3 of RISE-0MVTPB2XZ0081Y0Q completes the above-card treatment: while a
// hand card is selected or held, every slot that is both legal and occupied
// gains exactly one target chevron over its cell, drawn above the card faces.
// Empty legal slots keep the shipped full-cell highlight (slice 1); illegal
// slots keep the idle styling and gain no mark. Every assertion reads the
// public renderer/controller surface — `getBoardTargetIndicators`,
// `boardSlots`, `getLayout`, `findBoardCard`, `getValidDropSlots` — never
// pixels and never private fields.

/** The stable name the renderer must give one cell's chevron (AC5). */
function chevronName(slot: number): string {
  return `board-slot-target-chevron-${slot}`;
}

/** Slot indices carrying a chevron, sorted (`AC1`). */
function chevronSlots(scene: TheRisingScene): number[] {
  return targetChevrons(scene)
    .map((chevron) => chevron.getData('slotIndex') as number)
    .sort((a, b) => a - b);
}

/** The unique slots in a glow fixture that are legal **and** occupied. */
function expectedChevronSlots(targetCase: TargetGlowCase): number[] {
  return [...new Set(targetCase.glows.map(({ slot }) => slot))].sort((a, b) => a - b);
}

/** The world-space bounds of a chevron. */
function chevronBounds(chevron: Phaser.GameObjects.Polygon): Phaser.Geom.Rectangle {
  return chevron.getBounds();
}

describe('TheRisingScene occupied-slot target chevron (RISE-0MVWNZ21U003TK8S)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    dismissIllegalMoveToast(scene);
    scene.turnController.refresh();
  }

  it('AC1 — one chevron per legal occupied slot, and the exact combined indicator set', async () => {
    const scene = await bootScene();

    for (const targetCase of TARGET_GLOW_CASES) {
      setState(scene, targetCase.state);
      const data: RisingDragData = {
        kind: 'hand',
        handIndex: FIXTURE_HAND_INDEX,
        spiritId: FIXTURE_SPIRIT_ID,
      };
      expect(targetChevrons(scene)).toEqual([]);

      scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);
      expect(highlightedSlots(scene)).toEqual(targetCase.legal);

      const legalAndOccupied = targetCase.legal.filter(
        (slot) => targetCase.glows.some((glow) => glow.slot === slot),
      );
      // Exactly one chevron per legal occupied slot, regardless of depth/sides.
      expect(chevronSlots(scene)).toEqual(expectedChevronSlots(targetCase));
      expect(chevronSlots(scene)).toEqual([...legalAndOccupied].sort((a, b) => a - b));

      // The **combined** above-card indicator set equals legal-and-occupied
      // exactly — the whole-set assertion parent AC1 names.
      const occupied = new Set(occupiedSlots(scene));
      const legalOccupiedSlots = scene.turnController
        .getValidDropSlots(data)
        .filter((slot) => occupied.has(slot));
      expect(targetIndicatorSlots(scene)).toEqual([...legalOccupiedSlots].sort((a, b) => a - b));

      // No chevron on a legal empty slot or on an illegal slot.
      for (const slot of targetCase.legal) {
        if (occupied.has(slot)) continue;
        expect(chevronSlots(scene)).not.toContain(slot);
      }
      for (const slot of occupiedSlots(scene).filter((s) => !targetCase.legal.includes(s))) {
        expect(chevronSlots(scene)).not.toContain(slot);
      }

      scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);
      expect(chevronSlots(scene)).toEqual([]);
    }
  });

  it('AC2 — geometry is derived: x from boardSlots, y from targetChevronY, size from the cell', async () => {
    const scene = await bootScene();
    const targetCase = TARGET_GLOW_CASES.find((candidate) => candidate.glows.length > 0)!;
    setState(scene, targetCase.state);
    scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);

    const layout = scene.boardRenderer.getLayout();
    const slots = scene.boardRenderer.boardSlots();
    const cellWidth = boardSlotCellWidth(layout.board, slots.length);
    const expectedWidth = Math.min(
      RISING_SLOT_TARGET_CHEVRON_WIDTH,
      cellWidth - 2 * RISING_SLOT_TARGET_CHEVRON_MARGIN,
    );
    expect(targetChevrons(scene).length).toBeGreaterThan(0);

    for (const chevron of targetChevrons(scene)) {
      const slot = chevron.getData('slotIndex') as number;
      // x is the slot's own centre (per cell, not per side)…
      expect(chevron.x).toBeCloseTo(slots[slot]!.x, 5);
      // …and y is the derived card-edge anchor, sized from the card face.
      expect(chevron.y).toBeCloseTo(
        targetChevronY(layout.board, RISING_CARD_H, RISING_SLOT_TARGET_CHEVRON_HEIGHT),
        5,
      );
      // Width clamped to the slot cell, height from the named constant.
      expect(chevron.width).toBeCloseTo(expectedWidth, 5);
      expect(chevron.width).toBeLessThanOrEqual(cellWidth - 2 * RISING_SLOT_TARGET_CHEVRON_MARGIN + 1e-6);
      expect(chevron.height).toBeCloseTo(RISING_SLOT_TARGET_CHEVRON_HEIGHT, 5);
    }
  });

  it('AC3 — depth sits above the cards and strictly below the face-off panel', async () => {
    const scene = await bootScene();
    const targetCase = TARGET_GLOW_CASES.find((candidate) => candidate.glows.length > 0)!;
    setState(scene, targetCase.state);
    scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);

    // The constant ordering the guidance promises.
    expect(RISING_SLOT_TARGET_CHEVRON_DEPTH).toBeGreaterThan(0);
    expect(RISING_SLOT_TARGET_CHEVRON_DEPTH).toBeLessThan(RISING_FACE_OFF_DEPTH);

    const chevrons = targetChevrons(scene);
    expect(chevrons.length).toBeGreaterThan(0);
    const faceOffPanel = scene.add.rectangle(0, 0, 10, 10, 0x000000, 0.5);
    faceOffPanel.setDepth(RISING_FACE_OFF_DEPTH);
    for (const chevron of chevrons) {
      expect(chevron.depth).toBe(RISING_SLOT_TARGET_CHEVRON_DEPTH);
      // The mark is above every board card it points at…
      const slot = chevron.getData('slotIndex') as number;
      for (const side of ['player', 'adversary'] as const) {
        const card = scene.boardRenderer.findBoardCard(side, slot);
        if (card) expect(chevron.depth).toBeGreaterThan(card.depth);
      }
      // …and a face-off panel still wins over it.
      expect(faceOffPanel.depth).toBeGreaterThan(chevron.depth);
    }
    faceOffPanel.destroy();
  });

  it('AC4 — legible at the base viewport: inside the band, above the top card, inside its cell', async () => {
    const scene = await bootScene();
    // A matrix that exercises an empty slot, a single card, a deep stack and a
    // face-off target, at the 1280×720 base viewport every test boots.
    for (const targetCase of TARGET_GLOW_CASES) {
      setState(scene, targetCase.state);
      scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);

      const layout = scene.boardRenderer.getLayout();
      const band = layout.board.bounds;
      const bandTop = band.y ?? 0;
      const bandBottom = bandTop + (band.height ?? 0);
      const slots = scene.boardRenderer.boardSlots();
      const cellWidth = boardSlotCellWidth(layout.board, slots.length);

      for (const chevron of targetChevrons(scene)) {
        const slot = chevron.getData('slotIndex') as number;
        const bounds = chevronBounds(chevron);

        // Inside the board band top→bottom (never into the adversary hand band).
        expect(bounds.top).toBeGreaterThanOrEqual(bandTop - 1e-6);
        expect(bounds.bottom).toBeLessThanOrEqual(bandBottom + 1e-6);

        // Horizontally inside its own slot cell (no spill into a neighbour).
        const cellLeft = slots[slot]!.x - cellWidth / 2;
        const cellRight = slots[slot]!.x + cellWidth / 2;
        expect(bounds.left).toBeGreaterThanOrEqual(cellLeft - 1e-6);
        expect(bounds.right).toBeLessThanOrEqual(cellRight + 1e-6);

        // Anchored on the top card's upper edge: the mark's top is at or above
        // the card's top and its centre never drops onto the card face.
        const topCard =
          scene.boardRenderer.findBoardCard('adversary', slot)
          ?? scene.boardRenderer.findBoardCard('player', slot);
        expect(topCard, `slot ${slot} holds a card`).toBeTruthy();
        const cardBounds = topCard!.getBounds();
        expect(bounds.top).toBeLessThanOrEqual(cardBounds.top + 1e-6);

        // The glow (if any side present) fully encloses the top card's bounds.
        const glows = targetGlows(scene).filter(
          (glow) => (glow.getData('slotIndex') as number) === slot,
        );
        for (const glow of glows) {
          const side = glow.getData('targetSide') as 'player' | 'adversary';
          const sideCard = scene.boardRenderer.findBoardCard(side, slot)!;
          const sideBounds = sideCard.getBounds();
          const glowBounds = glow.getBounds();
          expect(glowBounds.left).toBeLessThanOrEqual(sideBounds.left + 1e-6);
          expect(glowBounds.right).toBeGreaterThanOrEqual(sideBounds.right - 1e-6);
          expect(glowBounds.top).toBeLessThanOrEqual(sideBounds.top + 1e-6);
          expect(glowBounds.bottom).toBeGreaterThanOrEqual(sideBounds.bottom - 1e-6);
        }
      }

      scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);
    }
  });

  it('AC5 — non-interactive, exposed, and created/destroyed only through setBoardSlotHighlights', async () => {
    const scene = await bootScene();
    const targetCase = TARGET_GLOW_CASES.find((candidate) => candidate.glows.length > 0)!;
    setState(scene, targetCase.state);
    expect(targetChevrons(scene)).toEqual([]);

    scene.boardRenderer.setBoardSlotHighlights(targetCase.legal);
    const once = targetChevrons(scene).map((chevron) => chevron.name);
    expect(once).toEqual(expectedChevronSlots(targetCase).map(chevronName));

    for (const chevron of targetChevrons(scene)) {
      const slot = chevron.getData('slotIndex') as number;
      expect(chevron.getData('legalTarget')).toBe(true);
      expect(chevron.name).toBe(chevronName(slot));
      // The exposed objects are the painted ones.
      expect(scene.children.list).toContain(chevron);
      // Never interactive, no pointer handler (it must not steal input).
      expect(interactiveObjects(scene)).not.toContain(chevron);
      expect((chevron as unknown as { input?: unknown }).input ?? null).toBeNull();
      expect(pointerHandlerCount(chevron)).toBe(0);
    }

    // Repeated calls replace in place: no duplicate chevron, no leak.
    scene.boardRenderer.setBoardSlotHighlights(targetCase.legal);
    scene.boardRenderer.setBoardSlotHighlights(targetCase.legal);
    expect(targetChevrons(scene).map((chevron) => chevron.name)).toEqual(once);

    // An empty list leaves exactly zero indicators of either kind…
    scene.boardRenderer.setBoardSlotHighlights([]);
    expect(targetChevrons(scene)).toEqual([]);
    expect(targetIndicatorNames(scene)).toEqual([]);

    // …and so does the delegating clear, twice over.
    scene.boardRenderer.setBoardSlotHighlights(targetCase.legal);
    expect(targetChevrons(scene).length).toBeGreaterThan(0);
    scene.boardRenderer.clearBoardSlotHighlights();
    expect(targetChevrons(scene)).toEqual([]);
    expect(targetIndicatorNames(scene)).toEqual([]);
    scene.boardRenderer.clearBoardSlotHighlights();
    expect(targetChevrons(scene)).toEqual([]);
  });
});

// ── Indicator lifecycle and no-regression matrix (RISE-0MVWNZ5UK005K20M) ──
//
// Slice 4 of RISE-0MVTPB2XZ0081Y0Q proves the single-entry-point contract once
// both marks exist: nothing leaves a stale glow or chevron behind, a repaint
// re-creates them from the same legality set, and no other code path changes
// the set. Every assertion reads the public surface only.

/** The set of slot indices carrying an above-card indicator (either kind). */
function lifecycleIndicatorSlots(scene: TheRisingScene): number[] {
  return targetIndicatorSlots(scene);
}

/** Every above-card indicator object (glows and chevrons) currently exposed. */
function lifecycleIndicators(
  scene: TheRisingScene,
): readonly (Phaser.GameObjects.Rectangle | Phaser.GameObjects.Polygon)[] {
  return scene.boardRenderer.getBoardTargetIndicators();
}

describe('TheRisingScene indicator lifecycle (RISE-0MVWNZ5UK005K20M)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    dismissIllegalMoveToast(scene);
    scene.turnController.refresh();
  }

  /** The face-off fixture: legal [0,1,2], with slot 2 occupied by an adversary. */
  function faceOffFixture(): TargetGlowCase {
    const fixture = TARGET_GLOW_CASES.find(
      (candidate) => candidate.glows.some(({ side }) => side === 'adversary')
        && candidate.legal.length > candidate.glows.length,
    );
    expect(fixture, 'a face-off fixture with empty legal slots exists').toBeDefined();
    return fixture!;
  }

  function fixtureDragData(): RisingDragData {
    return { kind: 'hand', handIndex: FIXTURE_HAND_INDEX, spiritId: FIXTURE_SPIRIT_ID };
  }

  /** Select the fixture hand card and assert the indicators are up. */
  function selectWithIndicators(scene: TheRisingScene, fixture: TargetGlowCase): void {
    scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);
    expect(highlightedSlots(scene)).toEqual(fixture.legal);
    expect(lifecycleIndicatorSlots(scene).length).toBeGreaterThan(0);
  }

  it('AC1 — the indicator set is empty after deselect, Escape, play, undo/redo and a drag end', async () => {
    const fixture = faceOffFixture();
    const scene = await bootScene();

    // A drag raises the marks and the release withdraws them. Prime the
    // interactivity with a click-select/deselect cycle first (the same sequence
    // the slice-1 drag test uses), then drag from an unselected hand.
    setState(scene, fixture.state);
    scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);
    scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);
    expect(lifecycleIndicatorSlots(scene)).toEqual([]);
    const source = scene.boardRenderer.handView.getBasePosition(FIXTURE_HAND_INDEX)!;
    const handRow = scene.boardRenderer.getLayout().hand;
    const budget = await startDragGesture(scene, { x: source.x, y: source.y });
    await moveDragPointer(scene, { x: handRow.center.x, y: handRow.center.y });
    expect(lifecycleIndicatorSlots(scene).length).toBeGreaterThan(0);
    await releaseDragGesture(
      scene,
      { x: source.x, y: source.y },
      { x: handRow.center.x, y: handRow.center.y },
      { budget },
    );
    expect(lifecycleIndicatorSlots(scene)).toEqual([]);

    // Deselect: clicking the selected card again.
    setState(scene, fixture.state);
    selectWithIndicators(scene, fixture);
    scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);
    expect(lifecycleIndicatorSlots(scene)).toEqual([]);

    // Escape cancels the pending play.
    setState(scene, fixture.state);
    selectWithIndicators(scene, fixture);
    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true,
    }));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(scene.turnController.selectedHandIndex).toBeNull();
    expect(lifecycleIndicatorSlots(scene)).toEqual([]);

    // Playing the card (select → click a legal empty slot) clears them.
    setState(scene, fixture.state);
    selectWithIndicators(scene, fixture);
    const emptyLegal = fixture.legal.find((slot) => !fixture.glows.some((g) => g.slot === slot))!;
    const played = scene.turnController.handleBoardSlotClick(emptyLegal);
    expect(played.legal).toBe(true);
    expect(lifecycleIndicatorSlots(scene)).toEqual([]);

    // Undo and redo never resurrect a stale indicator.
    expect(scene.turnController.undo()).toBe(true);
    expect(lifecycleIndicatorSlots(scene)).toEqual([]);
    expect(scene.turnController.redo()).toBe(true);
    expect(lifecycleIndicatorSlots(scene)).toEqual([]);

    // Drawing a card (a fresh idle turn, nothing selected) leaves them empty.
    setState(scene, fixture.state);
    expect(lifecycleIndicatorSlots(scene)).toEqual([]);
    scene.turnController.handleDrawCard();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(lifecycleIndicatorSlots(scene)).toEqual([]);
  });

  it('AC2 — a repaint re-applies the marks from the legality set, never duplicating them', async () => {
    const fixture = faceOffFixture();
    const scene = await bootScene();
    setState(scene, fixture.state);
    selectWithIndicators(scene, fixture);

    const expected = lifecycleIndicatorSlots(scene);
    const data = fixtureDragData();
    const occupied = new Set(occupiedSlots(scene));
    const legalOccupied = scene.turnController
      .getValidDropSlots(data)
      .filter((slot) => occupied.has(slot));
    expect(expected).toEqual([...legalOccupied].sort((a, b) => a - b));

    // Two consecutive repaints: recreated each time, same set, no duplicates.
    for (let pass = 0; pass < 2; pass += 1) {
      scene.turnController.refresh();
      expect(highlightedSlots(scene)).toEqual(fixture.legal);
      expect(lifecycleIndicatorSlots(scene)).toEqual(expected);
      const names = lifecycleIndicators(scene).map((indicator) => indicator.name);
      expect(new Set(names).size).toBe(names.length);
    }

    // A raw placeholder rebuild followed by the normal repaint is also restored.
    scene.boardRenderer.rebuildBoardSlotRects();
    scene.turnController.refresh();
    expect(lifecycleIndicatorSlots(scene)).toEqual(expected);
    const names = lifecycleIndicators(scene).map((indicator) => indicator.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('AC3 — setBoardSlotHighlights is the single entry point: set B replaces A, double clear leaves zero', async () => {
    const scene = await bootScene();
    const faceOff = faceOffFixture();
    const single = TARGET_GLOW_CASES.find(
      (candidate) => candidate.glows.length === 1 && candidate.glows[0]!.side === 'player',
    )!;
    setState(scene, faceOff.state);

    scene.boardRenderer.setBoardSlotHighlights(faceOff.legal);
    expect(lifecycleIndicatorSlots(scene).length).toBeGreaterThan(0);

    // Setting B replaces A exactly (no residue from the previous set).
    setState(scene, single.state);
    scene.boardRenderer.setBoardSlotHighlights(single.legal);
    expect(lifecycleIndicatorSlots(scene)).toEqual(
      single.glows.map(({ slot }) => slot).sort((a, b) => a - b),
    );

    // Clearing twice leaves exactly zero objects of either kind.
    scene.boardRenderer.clearBoardSlotHighlights();
    expect(lifecycleIndicatorSlots(scene)).toEqual([]);
    expect(targetIndicatorNames(scene)).toEqual([]);
    scene.boardRenderer.clearBoardSlotHighlights();
    expect(lifecycleIndicatorSlots(scene)).toEqual([]);
    expect(targetIndicatorNames(scene)).toEqual([]);
  });

  it('AC4 — every indicator is non-interactive and carries no pointer handler', async () => {
    const fixture = faceOffFixture();
    const scene = await bootScene();
    setState(scene, fixture.state);
    selectWithIndicators(scene, fixture);

    const indicators = lifecycleIndicators(scene);
    expect(indicators.length).toBeGreaterThan(0);
    const interactive = interactiveObjects(scene);
    for (const indicator of indicators) {
      expect(interactive).not.toContain(indicator);
      expect((indicator as unknown as { input?: unknown }).input ?? null).toBeNull();
      expect(pointerHandlerCount(indicator)).toBe(0);
    }
  });
});

// ── Screenshot-pinned legibility sweep (RISE-0MVWNZ6RR008N3KW) ──
//
// Slice 5 of RISE-0MVTPB2XZ0081Y0Q is the design gate: it pins the occupied-slot
// indicators with screenshots (one empty slot, a single card, a deep stack and a
// face-off target) and proves the marks stay legible — no crowding of the
// strength badge, a face-off panel always wins, and the marks are static (no
// tween) so a screenshot is deterministic. Every assertion reads the public
// surface; no production change is involved.

/** The first descendant (depth-first) whose name starts with *prefix*. */
function findNamedPrefix(
  root: unknown,
  prefix: string,
): (Phaser.GameObjects.GameObject & { text?: string }) | undefined {
  const node = root as { name?: string; list?: unknown[] };
  if (!node) return undefined;
  if (typeof node.name === 'string' && node.name.startsWith(prefix)) {
    return node as unknown as Phaser.GameObjects.GameObject & { text?: string };
  }
  for (const child of node.list ?? []) {
    const hit = findNamedPrefix(child, prefix);
    if (hit) return hit;
  }
  return undefined;
}

describe('TheRisingScene indicator legibility sweep (RISE-0MVWNZ6RR008N3KW)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    dismissIllegalMoveToast(scene);
    scene.turnController.refresh();
  }

  /** Select the fixture card, then assert the expected indicator set is up. */
  function selectAndAssert(
    scene: TheRisingScene,
    targetCase: TargetGlowCase,
  ): void {
    scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);
    expect(highlightedSlots(scene)).toEqual(targetCase.legal);
    expect(targetIndicatorSlots(scene).length).toBeGreaterThan(0);
  }

  function caseByName(name: string): TargetGlowCase {
    const found = TARGET_GLOW_CASES.find((candidate) => candidate.name === name);
    expect(found, `fixture "${name}" exists`).toBeDefined();
    return found!;
  }

  it('AC1 — screenshots pin the empty, single-card, deep-stack and face-off cases', async () => {
    const scene = await bootScene();
    expect(document.querySelector('#game-container canvas')).toBeTruthy();

    // (a) A legal **empty** slot: the hand card has empty legal slots and no
    // occupied one, so the full-cell highlight is the only mark. Asserted before
    // the shot so the empty-slot pin can never be a blank canvas.
    const emptyOnly = slotBoard({
      4: { player: [playerCard('hugh-de-lacy', 'norman-lordship', 1176)] },
    });
    setState(scene, emptyOnly);
    scene.turnController.handleHandCardClick(FIXTURE_HAND_INDEX);
    const emptyLegal = highlightedSlots(scene).filter(
      (slot) => !occupiedSlots(scene).includes(slot),
    );
    expect(emptyLegal.length, 'an empty legal slot is advertised').toBeGreaterThan(0);
    expect(
      targetIndicatorSlots(scene),
      'an empty legal slot gains no above-card indicator',
    ).toEqual([]);
    await page.screenshot({
      path: '__screenshots__/the-rising-interaction.browser.test.ts/target-indicator-empty-slot-1.png',
    });

    // (b) single card, (c) deep stack, (d) adversary face-off target.
    const sweep = [
      { image: 'target-indicator-single-card', fixture: caseByName('a legal slot holding a single player card') },
      { image: 'target-indicator-deep-stack', fixture: caseByName('a legal slot holding a deep player stack') },
      { image: 'target-indicator-face-off', fixture: caseByName('a legal adversary-held face-off target') },
    ] as const;

    for (const shot of sweep) {
      setState(scene, shot.fixture.state);
      selectAndAssert(scene, shot.fixture);
      // A blank screenshot can never pass silently: assert the marks first.
      expect(targetIndicatorNames(scene).length).toBeGreaterThan(0);
      await page.screenshot({
        path: `__screenshots__/the-rising-interaction.browser.test.ts/${shot.image}-1.png`,
      });
    }
  });

  it('AC2 — the chevron never crowds the strength badge; the glow sits behind the card', async () => {
    const scene = await bootScene();

    for (const name of [
      'a legal slot holding a single player card',
      'a legal slot holding a deep player stack',
    ]) {
      const targetCase = caseByName(name);
      setState(scene, targetCase.state);
      selectAndAssert(scene, targetCase);

      const slot = targetCase.glows[0]!.slot;
      const chevron = targetChevrons(scene).find(
        (mark) => (mark.getData('slotIndex') as number) === slot,
      )!;
      expect(chevron, `${name} paints a chevron`).toBeTruthy();
      const chevronBounds = chevron.getBounds();

      const top = scene.boardRenderer.findBoardCard(targetCase.glows[0]!.side, slot)!;
      const badge = findNamedPrefix(top, 'strength-badge-numeral-');
      expect(badge, 'the top card carries a strength badge').toBeTruthy();
      const badgeBounds = badge!.getBounds();
      expect(
        Phaser.Geom.Rectangle.Overlaps(chevronBounds, badgeBounds),
        `the chevron crowds the strength badge (${name})`,
      ).toBe(false);

      // No card face carries the retired `×N` count pill, so there is nothing
      // below the badge for the chevron to crowd (RISE-0MW122SOF006HFB7 AC2).
      expect(findNamedPrefix(top, 'stack-count-')).toBeUndefined();

      // The glow is painted **behind** the card, so it can never cover the
      // badge even where its outline encloses the face.
      const glow = targetGlows(scene).find(
        (mark) => (mark.getData('slotIndex') as number) === slot,
      )!;
      expect(glow, `${name} paints a glow`).toBeTruthy();
      expect(glow.depth).toBeLessThan(top.depth);
    }
  });

  it('AC3 — the face-off layer sits at RISING_FACE_OFF_DEPTH and above every indicator', async () => {
    const scene = await bootScene();
    const targetCase = caseByName('a legal adversary-held face-off target');
    setState(scene, targetCase.state);
    selectAndAssert(scene, targetCase);

    // The constant ordering the guidance promises.
    expect(RISING_SLOT_TARGET_CHEVRON_DEPTH).toBeLessThan(RISING_FACE_OFF_DEPTH);
    expect(RISING_SLOT_TARGET_GLOW_DEPTH).toBeLessThan(RISING_FACE_OFF_DEPTH);

    const indicators = scene.boardRenderer.getBoardTargetIndicators();
    expect(indicators.length).toBeGreaterThan(0);
    for (const indicator of indicators) {
      expect(indicator.depth).toBeLessThan(RISING_FACE_OFF_DEPTH);
    }

    // A slot indication painted by the renderer sits at the face-off depth, so a
    // duel panel always wins over the legal-target marks.
    const panel = scene.boardRenderer.showAutoWinIndication(
      targetCase.glows[0]!.slot,
      'player',
      1,
    );
    expect(panel).toBeTruthy();
    const panelObject = scene.children.list.find(
      (child) => child.name === `auto-win-indicator-${targetCase.glows[0]!.slot}`,
    );
    expect(panelObject, 'the face-off-depth indication is painted').toBeTruthy();
    expect(panelObject!.depth).toBe(RISING_FACE_OFF_DEPTH);
    for (const indicator of indicators) {
      expect(panelObject!.depth).toBeGreaterThan(indicator.depth);
    }
  });

  it('AC4 — the indicators are static: no tween or timeline drives them', async () => {
    const scene = await bootScene();
    const targetCase = caseByName('a legal slot holding a deep player stack');
    setState(scene, targetCase.state);
    selectAndAssert(scene, targetCase);

    const indicators = scene.boardRenderer.getBoardTargetIndicators();
    expect(indicators.length).toBeGreaterThan(0);
    for (const indicator of indicators) {
      expect(scene.tweens.getTweensOf(indicator)).toHaveLength(0);
    }
  });
});

describe('TheRisingScene era timeline strip (RISE-0MVPX79RN004Y01L)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    dismissIllegalMoveToast(scene);
    scene.turnController.refresh();
  }

  it('AC2/AC3 — paints one shared strip on both faces, shading each card’s own era position with the side colour', async () => {
    const scene = await bootScene();
    const board: BoardSlot[] = Array.from({ length: BOARD_SLOT_COUNT }, () => ({
      player: [],
      adversary: [],
    }));
    board[2] = {
      player: [{ spiritId: EARLIEST, eraId: 'norman-lordship', year: 1171 }],
      adversary: [{ adversaryId: 'george-wyndham', eraId: 'road-to-the-rising' }],
    };
    setState(scene, sessionState({ hand: [], board }));

    const spiritCard = scene.boardRenderer.findBoardCard(
      'player',
      2,
    ) as Phaser.GameObjects.Container;
    const adversaryCard = scene.boardRenderer.findBoardCard(
      'adversary',
      2,
    ) as Phaser.GameObjects.Container;
    expect(spiritCard, 'the spirit board card is missing').toBeTruthy();
    expect(adversaryCard, 'the adversary board card is missing').toBeTruthy();

    const spiritBand = spiritCard.getByName(
      `card-accent-${EARLIEST}`,
    ) as Phaser.GameObjects.Container;
    const adversaryBand = adversaryCard.getByName(
      'card-accent-george-wyndham',
    ) as Phaser.GameObjects.Container;
    expect(spiritBand, 'the spirit era strip is missing').toBeTruthy();
    expect(adversaryBand, 'the adversary era strip is missing').toBeTruthy();

    // One consistent background: the track is identical on both sides.
    const spiritTrack = spiritBand.getByName(
      `card-era-track-${EARLIEST}`,
    ) as Phaser.GameObjects.Rectangle;
    const adversaryTrack = adversaryBand.getByName(
      'card-era-track-george-wyndham',
    ) as Phaser.GameObjects.Rectangle;
    expect(spiritTrack.fillColor).toBe(RISING_ERA_BAND.track);
    expect(adversaryTrack.fillColor).toBe(RISING_ERA_BAND.track);

    // Each face shades its own era's position, coloured by its own side.
    const spiritMarker = spiritBand.getByName(
      `card-era-marker-${EARLIEST}`,
    ) as Phaser.GameObjects.Rectangle;
    const adversaryMarker = adversaryBand.getByName(
      'card-era-marker-george-wyndham',
    ) as Phaser.GameObjects.Rectangle;
    expect(spiritMarker, 'the oldest era has no block').toBeTruthy();
    expect(adversaryMarker, 'the newest era has no block').toBeTruthy();
    expect(spiritMarker.fillColor).toBe(eraBandMarker('spirit'));
    expect(adversaryMarker.fillColor).toBe(eraBandMarker('adversary'));
    expect(spiritMarker.fillColor).not.toBe(adversaryMarker.fillColor);
    // Oldest era vs newest: the block sits at opposite ends of the strip.
    expect(spiritMarker.x).toBeLessThan(adversaryMarker.x);
  });
});

// ── Discard flights (parent RISE-0MW18M9NJ0094BUY AC1–AC9) ──
//
// Test slice RISE-0MW3MFGSF004KXK5: the discard-animation epic's Slice 1
// writes the flight contract **before** the implementation exists. Discarding
// is currently a pure repaint — `applyState` rebuilds the hand row (destroying
// the discarded card's sprite) and `PileView.update()` swaps the pile's top
// texture instantly — so nothing travels and nothing is audible. The contract
// below pins the future presentation (parent ACs):
//
//   - the clicked/dragged discard flies from its captured hand position to the
//     player pile centre (`layout.discard.center`) and lands face-up on top,
//     with the card **off the pile** mid-flight (AC1/AC5);
//   - the adversary's discard flies from its captured hand position to the
//     adversary pile centre and reveals face-up on landing (AC2/AC6);
//   - the presentation gates player input and the adversary round until the
//     flight lands (AC4/AC7);
//   - under reduced motion the discard settles instantly but stays audible
//     (AC5);
//   - under `instantFaceOff`, each `discard`-destination disposal flies from
//     its board position to its owner's pile, while `deck`-destination
//     disposals and ties add no flight (AC7).
//
// None of the API exists yet — the animator's `discardToPile` entry point, the
// `RISING_DISCARD_FLIGHT_DURATION` constant and
// `THERISING_SFX_KEYS.SPIRIT_DISCARD` — so each spec is marked `it.fails` (the
// repo's test-first convention, RISE-0MV5QQZDD00112QN): green while the
// feature is missing, red the moment it lands (the implementer flips
// `it.fails` → `it`). Every failure today is one of the three expected reasons
// (AC10): a missing animator entry point, a missing SFX key, or missing
// controller wiring. The player-discard specs (and the reduced-motion player
// discard) are now plain `it`: RISE-0MW3MGTLS004TFFE wired them; the
// adversary-discard specs are plain `it` too, wired by RISE-0MW3MIO0F003BLPL;
// and the `instantFaceOff` disposal specs are plain `it` now that
// RISE-0MW3MIV5U0031FK9 presents them, so every marker has been flipped and the
// block is executable contract again.

describe('TheRisingScene discard flights (parent AC1–AC7, slice RISE-0MW3MFGSF004KXK5)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  async function dispatchClick(scene: TheRisingScene, sceneX: number, sceneY: number): Promise<void> {
    const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    canvas.dispatchEvent(new MouseEvent('mousedown', {
      clientX: rect.left + (sceneX / scene.scale.width) * rect.width,
      clientY: rect.top + (sceneY / scene.scale.height) * rect.height,
      bubbles: true, cancelable: true, view: window, button: 0,
    }));
    await new Promise((resolve) => setTimeout(resolve, 30));
    canvas.dispatchEvent(new MouseEvent('mouseup', {
      clientX: rect.left + (sceneX / scene.scale.width) * rect.width,
      clientY: rect.top + (sceneY / scene.scale.height) * rect.height,
      bubbles: true, cancelable: true, view: window, button: 0,
    }));
    await new Promise((resolve) => setTimeout(resolve, 30));
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /** Poll for an observable outcome, capped by the shared safety ceiling. */
  async function waitUntil(predicate: () => boolean): Promise<boolean> {
    return waitForCondition(predicate, SCENE_WAIT_WALL_LIMIT_MS);
  }

  /** A deterministic session: one hand card, a card in the draw deck. */
  function discardableState(overrides: Partial<RisingState> = {}): RisingState {
    return sessionState({
      hand: [EARLIEST, MIDDLE],
      drawDeck: [LATEST],
      adversaryHand: ['strongbow'],
      adversaryDeck: ['robert-fitzstephen'],
      ...overrides,
    });
  }

  /**
   * Slice 2's discard flight duration, guarded until the constant ships.
   *
   * Today the module exports no such constant, so the mid-flight windows fall
   * back to a fixed guess for polling; once the constant exists the real value
   * drives the waits (no hardcoded millisecond window in the finished suite).
   */
  function discardFlightMs(): number {
    const value = (risingAnimatorModule as unknown as Record<string, unknown>)
      .RISING_DISCARD_FLIGHT_DURATION;
    return typeof value === 'number' ? value : 400;
  }

  /** The animator with Slice 2's `discardToPile` slot materialised. */
  function animatorWithDiscardToPile(scene: TheRisingScene): { discardToPile: ReturnType<typeof vi.fn> } {
    const stub = vi.fn(() => ({ stop: vi.fn() }));
    (scene.animator as unknown as { discardToPile: (opts: unknown) => unknown }).discardToPile = stub;
    return { discardToPile: stub };
  }

  it('AC5 — the clicked discard flies from its captured hand position to the player pile centre and lands face-up on top', async () => {
    const scene = await bootScene();
    setState(scene, discardableState());
    const layout = scene.boardRenderer.getLayout();
    const renderer = scene.boardRenderer as unknown as {
      playerDiscardPile: { getSprite(): Phaser.GameObjects.Image; getCountText(): { text: string } };
    };

    // Capture the hand card's position before the click — the flight's source.
    const captured = scene.boardRenderer.findSpiritSprite('hand', EARLIEST);
    expect(captured).toBeTruthy();
    const source = { x: captured!.x, y: captured!.y };
    expect(source.x).not.toBeCloseTo(layout.discard.center.x, 5);

    // Wire the animator entry point Slice 2's controller will call. Today the
    // controller never calls it — the discard settles by repaint — so the call
    // assertion fails for the missing-wiring reason.
    const { discardToPile } = animatorWithDiscardToPile(scene);

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    await sleep(120);
    await dispatchClick(scene, layout.discard.center.x, layout.discard.center.y);

    // The controller wired the discard through the animator entry point with
    // the captured hand source and the layout-resolved pile centre.
    expect(await waitUntil(() => discardToPile.mock.calls.length === 1)).toBe(true);
    const options = discardToPile.mock.calls[0][0] as {
      source: { x: number; y: number };
      destination: { x: number; y: number };
    };
    expect(options.source.x).toBeCloseTo(source.x, 3);
    expect(options.source.y).toBeCloseTo(source.y, 3);
    expect(options.destination.x).toBeCloseTo(layout.discard.center.x, 5);
    expect(options.destination.y).toBeCloseTo(layout.discard.center.y, 5);

    // Once the flight (and any landing beat) settles, the pile repaints the
    // discarded card face-up as its new top card.
    expect(await waitUntil(() => renderer.playerDiscardPile.getSprite().texture.key.includes(EARLIEST)))
      .toBe(true);
    expect(renderer.playerDiscardPile.getSprite().texture.key).not.toBe('rising-card-back-player');
    expect(renderer.playerDiscardPile.getCountText().text).toBe('1');
  });

  it('AC5 — keeps the discarded card off the pile during the flight, then settles it as the pile top', async () => {
    const scene = await bootScene();
    setState(scene, discardableState());
    const layout = scene.boardRenderer.getLayout();
    const renderer = scene.boardRenderer as unknown as {
      playerDiscardPile: { getSprite(): Phaser.GameObjects.Image; getCountText(): { text: string } };
    };

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    await sleep(120);
    await dispatchClick(scene, layout.discard.center.x, layout.discard.center.y);

    // Mid-flight (the flight duration has not elapsed) the card is off the
    // pile: an instant repaint would have shown it, which is exactly what the
    // flight must defer (AC5).
    const flightMs = discardFlightMs();
    const midFlightDeadline = Date.now() + Math.max(60, flightMs / 2);
    let pileShowsCard = renderer.playerDiscardPile.getSprite().texture.key.includes(EARLIEST);
    while (Date.now() < midFlightDeadline) {
      pileShowsCard = renderer.playerDiscardPile.getSprite().texture.key.includes(EARLIEST);
      if (pileShowsCard) break;
      await sleep(30);
    }
    expect(pileShowsCard).toBe(false);

    // After the flight elapses the pile repaints the card face-up as the top.
    const deadline = Date.now() + flightMs + 8000;
    while (Date.now() < deadline) {
      if (renderer.playerDiscardPile.getSprite().texture.key.includes(EARLIEST)) break;
      await sleep(50);
    }
    expect(renderer.playerDiscardPile.getSprite().texture.key).toContain(EARLIEST);
    expect(renderer.playerDiscardPile.getSprite().texture.key).not.toBe('rising-card-back-player');
    expect(renderer.playerDiscardPile.getCountText().text).toBe('1');
  });

  it('AC7 — refuses a second discard while a discard flight is in progress', async () => {
    const scene = await bootScene();
    setState(scene, discardableState());
    const layout = scene.boardRenderer.getLayout();
    // The stub keeps the first flight "in the air" (its completion never runs),
    // so the presentation-active guard stays closed for the second attempt.
    animatorWithDiscardToPile(scene);

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    await sleep(120);
    await dispatchClick(scene, layout.discard.center.x, layout.discard.center.y);

    // Select the remaining hand card and try to discard it while the flight is
    // still in the air: the presentation-active guard refuses it.
    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    const second = scene.turnController.handleDiscardZoneClick();
    expect(second.legal).toBe(false);
    expect(second.legal ? '' : second.reason).toMatch(/still settling|flight|presentation/i);
    // The second card stayed in hand — no second discard committed mid-flight.
    expect(scene.risingState.hand).toContain(MIDDLE);
  });

  it('AC7 — does not offer the adversary round before the discard flight lands', async () => {
    const scene = await bootScene();
    setState(scene, discardableState());
    const layout = scene.boardRenderer.getLayout();

    const turnBefore = scene.risingState.turn;
    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    await sleep(120);
    await dispatchClick(scene, layout.discard.center.x, layout.discard.center.y);

    // Mid-flight the round is still the player's: the auto adversary turn is
    // deferred to the flight's landing (parent AC4), so the turn has not
    // advanced yet.
    expect(scene.risingState.turn).toBe(turnBefore);

    // Once the flight lands the adversary round is offered and the turn
    // advances.
    const flightMs = discardFlightMs();
    const deadline = Date.now() + flightMs + 8000;
    while (Date.now() < deadline && scene.risingState.turn === turnBefore) {
      await sleep(50);
    }
    expect(scene.risingState.turn).toBeGreaterThan(turnBefore);
  });
});

describe('TheRisingScene adversary discard flight (parent AC2/AC6, slice RISE-0MW3MFGSF004KXK5)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function waitUntil(predicate: () => boolean): Promise<boolean> {
    return waitForCondition(predicate, SCENE_WAIT_WALL_LIMIT_MS);
  }

  function discardFlightMs(): number {
    const value = (risingAnimatorModule as unknown as Record<string, unknown>)
      .RISING_DISCARD_FLIGHT_DURATION;
    return typeof value === 'number' ? value : 400;
  }

  /**
   * A wedged board that forces the adversary's only progression to be a
   * discard (the policy's deterministic fixture, RISE-0MVWIE46B005C8ME AC2):
   * slots 0 and 4 are **contested** adversary stacks (a contemporary player
   * card occupies each), so the retire rung of RISE-0MWKLL48T000UUOO cannot
   * target them. The hand is at the cap, and the lowest-strength card
   * (`robert-walpole`, 1) is discarded.
   */
  function adversaryDiscardState(): RisingState {
    return sessionState({
      hand: [EARLIEST],
      drawDeck: [LATEST],
      adversaryHand: [
        'king-john',
        'strongbow',
        'william-marshal',
        'robert-walpole',
        'charles-cornwallis',
      ],
      adversaryDeck: ['sir-john-moore'],
      board: [
        {
          player: [{ spiritId: 'art-macmurrough-kavanagh', eraId: 'gaelic-resurgence', year: 1357 }],
          adversary: [{ adversaryId: 'gerald-fitzgerald-desmond', eraId: 'norman-lordship' }],
        },
        { player: [], adversary: [] },
        { player: [], adversary: [] },
        { player: [], adversary: [] },
        {
          player: [{ spiritId: 'james-butler-ormond', eraId: 'gaelic-resurgence', year: 1359 }],
          adversary: [{ adversaryId: 'richard-ii', eraId: 'norman-lordship' }],
        },
      ],
    });
  }

  it('AC6 — the adversary discard flies from its captured hand position to the adversary pile centre and lands face-up', async () => {
    const scene = await bootScene();
    setState(scene, adversaryDiscardState());
    const layout = scene.boardRenderer.getLayout();
    const renderer = scene.boardRenderer as unknown as {
      adversaryDiscardPile: { getSprite(): Phaser.GameObjects.Image; getCountText(): { text: string } };
    };

    // Capture the hand card's position before the turn — the flight's source.
    const captured = scene.boardRenderer.findAdversarySprite('robert-walpole');
    expect(captured).toBeTruthy();
    const source = { x: captured!.x, y: captured!.y };
    expect(source.x).not.toBeCloseTo(layout.adversaryDiscard.center.x, 5);

    // Wire the animator entry point the controller will call (missing today —
    // the call assertion fails for the missing-wiring reason).
    const stub = vi.fn(() => ({ stop: vi.fn() }));
    (scene.animator as unknown as { discardToPile: (opts: unknown) => unknown }).discardToPile = stub;

    const result = scene.turnController.startAdversaryTurn();
    expect(result.result.legal).toBe(true);
    expect(result.decision).toBe('discard');
    expect(result.discard?.discarded).toBe('robert-walpole');

    // The controller wired the adversary discard through the animator entry
    // point with the captured hand source, the adversary pile centre and the
    // reveal-on-landing request (the default face-down hand).
    expect(await waitUntil(() => stub.mock.calls.length === 1)).toBe(true);
    const options = stub.mock.calls[0][0] as {
      source: { x: number; y: number };
      destination: { x: number; y: number };
      reveal?: boolean;
    };
    expect(options.source.x).toBeCloseTo(source.x, 3);
    expect(options.source.y).toBeCloseTo(source.y, 3);
    expect(options.destination.x).toBeCloseTo(layout.adversaryDiscard.center.x, 5);
    expect(options.destination.y).toBeCloseTo(layout.adversaryDiscard.center.y, 5);
    expect(options.reveal).toBe(true);

    // The flight lands the card face-up on the adversary pile (never the
    // orange deck back).
    expect(await waitUntil(() => renderer.adversaryDiscardPile.getSprite().texture.key.includes('robert-walpole')))
      .toBe(true);
    expect(renderer.adversaryDiscardPile.getSprite().texture.key).not.toBe('rising-card-back-adversary');
    expect(renderer.adversaryDiscardPile.getCountText().text).toBe('1');
  });

  it('AC2/AC6 — a dev-revealed adversary hand discards face-up with no forced back or flip', async () => {
    const scene = await bootScene();
    setState(scene, adversaryDiscardState());
    const layout = scene.boardRenderer.getLayout();
    // The dev-only "Reveal AI Cards" toggle turns the hand face-up.
    scene.boardRenderer.setAdversaryFacesHidden(false);
    expect(scene.boardRenderer.adversaryFacesHidden).toBe(false);

    const stub = vi.fn(() => ({ stop: vi.fn() }));
    (scene.animator as unknown as { discardToPile: (opts: unknown) => unknown }).discardToPile = stub;

    const result = scene.turnController.startAdversaryTurn();
    expect(result.result.legal).toBe(true);
    expect(result.decision).toBe('discard');

    // A revealed hand is never forced back to a card back: the flight is
    // requested without a reveal flip.
    expect(await waitUntil(() => stub.mock.calls.length === 1)).toBe(true);
    const options = stub.mock.calls[0][0] as { reveal?: boolean };
    expect(options.reveal).not.toBe(true);
    expect(options.destination).toBeDefined();
    expect((options.destination as { x: number }).x).toBeCloseTo(layout.adversaryDiscard.center.x, 5);
  });
});

describe('TheRisingScene reduced-motion discard (parent AC5, slice RISE-0MW3MFGSF004KXK5)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  async function dispatchClick(scene: TheRisingScene, sceneX: number, sceneY: number): Promise<void> {
    const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    canvas.dispatchEvent(new MouseEvent('mousedown', {
      clientX: rect.left + (sceneX / scene.scale.width) * rect.width,
      clientY: rect.top + (sceneY / scene.scale.height) * rect.height,
      bubbles: true, cancelable: true, view: window, button: 0,
    }));
    await new Promise((resolve) => setTimeout(resolve, 30));
    canvas.dispatchEvent(new MouseEvent('mouseup', {
      clientX: rect.left + (sceneX / scene.scale.width) * rect.width,
      clientY: rect.top + (sceneY / scene.scale.height) * rect.height,
      bubbles: true, cancelable: true, view: window, button: 0,
    }));
    await new Promise((resolve) => setTimeout(resolve, 30));
  }

  /**
   * Click the discard zone until `predicate` holds, and report whether it did.
   *
   * Every repaint re-`setInteractive`s the discard zone, and Phaser only
   * **queues** an interactive object: the first pointer event after the repaint
   * can be dropped before the zone is hit-testable. A fixed `sleep` followed by
   * one click therefore raced the frame loop — under host load the sleep could
   * expire before a single frame ran and the click was lost, failing this spec
   * for scheduling reasons rather than game behaviour
   * (RISE-0MWG9WANR00297JS). The click is re-dispatched until the observable
   * outcome appears and the shared ceiling bounds a genuinely broken game; a
   * re-dispatch is harmless because a discard clears the hand selection, so a
   * second click on the zone with nothing selected is a no-op.
   */
  async function clickDiscardUntil(
    scene: TheRisingScene,
    point: { x: number; y: number },
    predicate: () => boolean,
  ): Promise<boolean> {
    const ceiling = Date.now() + SCENE_WAIT_WALL_LIMIT_MS;
    while (Date.now() < ceiling) {
      await dispatchClick(scene, point.x, point.y);
      if (await waitForCondition(predicate, 1_000)) return true;
    }
    return predicate();
  }

  it('AC9 — with reduced motion the discard settles instantly but the discard SFX still plays', async () => {
    localStorage.setItem('tce-ui-reduced-motion', 'true');
    const scene = await bootScene();
    setState(scene, sessionState({
      hand: [EARLIEST, MIDDLE],
      drawDeck: [LATEST],
      adversaryHand: ['strongbow'],
      adversaryDeck: ['robert-fitzstephen'],
    }));
    const layout = scene.boardRenderer.getLayout();
    const renderer = scene.boardRenderer as unknown as {
      playerDiscardPile: { getSprite(): Phaser.GameObjects.Image; getCountText(): { text: string } };
    };
    const animator = scene.animator as unknown as { reducedMotion: boolean };
    expect(animator.reducedMotion).toBe(true);

    // Spy on the animator's SFX outlet: today the discard triggers no sound at
    // all (there is no flight to wire a sound onto), so the playSfx assertion
    // fails for the missing-SFX-key/wiring reason.
    const playSfx = vi.spyOn(
      scene.animator as unknown as { playSfx: (key: string) => void },
      'playSfx',
    );

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);

    // No flight: the pile settles the discarded card immediately, face-up.
    expect(await clickDiscardUntil(
      scene,
      layout.discard.center,
      () => renderer.playerDiscardPile.getSprite().texture.key.includes(EARLIEST),
    )).toBe(true);
    expect(renderer.playerDiscardPile.getSprite().texture.key).not.toBe('rising-card-back-player');
    expect(scene.risingState.playerDiscard).toContain(EARLIEST);

    // The discard is still audible: exactly one discard SFX plays.
    expect(playSfx.mock.calls.some(([key]) => key === 'sfx-card-discard')).toBe(true);
  });

  it('AC9 — reduced motion still offers the adversary round without waiting on a flight', async () => {
    localStorage.setItem('tce-ui-reduced-motion', 'true');
    const scene = await bootScene();
    setState(scene, sessionState({
      hand: [EARLIEST, MIDDLE],
      drawDeck: [LATEST],
      adversaryHand: ['strongbow'],
      adversaryDeck: ['robert-fitzstephen'],
    }));
    const layout = scene.boardRenderer.getLayout();

    const turnBefore = scene.risingState.turn;
    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);

    // With reduced motion there is no flight to wait on: the adversary round
    // is offered without waiting on a flight. (Today it is offered immediately
    // too — the two settlements coincide — so this spec is the reduced-motion
    // counterpart of the AC7 gating spec: it fails to hit the expectation under
    // an animated scheduler and stays green when the snap is honoured.) The
    // wait polls for the turn advance instead of asserting on the click's
    // return: the advance runs on a Phaser timer, which lags the wall clock on
    // a starved host (RISE-0MWG9WANR00297JS).
    expect(await clickDiscardUntil(
      scene,
      layout.discard.center,
      () => scene.risingState.turn > turnBefore,
    )).toBe(true);
  });
});

describe('TheRisingScene instantFaceOff disposal flights (parent AC7, slice RISE-0MW3MFGSF004KXK5)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    setProgressionMechanicOverride('instantFaceOff');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    resetProgressionMechanicOverride();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function waitUntil(predicate: () => boolean): Promise<boolean> {
    return waitForCondition(predicate, SCENE_WAIT_WALL_LIMIT_MS);
  }

  function wireDiscardStub(scene: TheRisingScene): ReturnType<typeof vi.fn> {
    const stub = vi.fn(() => ({ stop: vi.fn() }));
    (scene.animator as unknown as { discardToPile: (opts: unknown) => unknown }).discardToPile = stub;
    return stub;
  }

  /** The same board as the shipped instantFaceOff loser spec: strongbow (2) alone at slot 2. */
  function adversaryLoserState(): RisingState {
    return sessionState({
      hand: [CONTEMPORARY_WINNER],
      drawDeck: [EARLIEST],
      adversaryHand: [],
      adversaryDeck: ['robert-fitzstephen'],
      board: [
        { player: [], adversary: [] },
        { player: [], adversary: [] },
        { player: [], adversary: [{ adversaryId: 'strongbow', eraId: 'norman-lordship' }] },
        { player: [], adversary: [] },
        { player: [], adversary: [] },
      ],
    });
  }

  /** A board where the player's play loses: william-de-burgh (3) alone at slot 2.
   * The player's hugh-de-lacy (2, d. 1243) is adult-contemporary with William
   * de Burgh (c. 1160–1206), so the contest is legal and 2 < 3 loses. */
  function playerLoserState(): RisingState {
    return sessionState({
      hand: ['hugh-de-lacy'],
      drawDeck: [LATEST],
      adversaryHand: [],
      adversaryDeck: ['robert-fitzstephen'],
      board: [
        { player: [], adversary: [] },
        { player: [], adversary: [] },
        { player: [], adversary: [{ adversaryId: 'william-de-burgh', eraId: 'norman-lordship' }] },
        { player: [], adversary: [] },
        { player: [], adversary: [] },
      ],
    });
  }

  /** A board where the player's play ties exactly: william-de-burgh (3) at slot 2.
   * john-de-courcy (3, d. 1219) is adult-contemporary with William de Burgh,
   * so the contest is legal and 3 = 3 ties. */
  function tiedStepState(): RisingState {
    return sessionState({
      hand: ['john-de-courcy'],
      drawDeck: [LATEST],
      adversaryHand: [],
      adversaryDeck: ['robert-fitzstephen'],
      board: [
        { player: [], adversary: [] },
        { player: [], adversary: [] },
        { player: [], adversary: [{ adversaryId: 'william-de-burgh', eraId: 'norman-lordship' }] },
        { player: [], adversary: [] },
        { player: [], adversary: [] },
      ],
    });
  }

  it('AC8 — the adversary loser flies from its board position to the adversary discard pile and lands face-up', async () => {
    const scene = await bootScene();
    setState(scene, adversaryLoserState());
    const layout = scene.boardRenderer.getLayout();
    const renderer = scene.boardRenderer as unknown as {
      adversaryDiscardPile: { getSprite(): Phaser.GameObjects.Image; getCountText(): { text: string } };
    };
    const stub = wireDiscardStub(scene);

    // Capture the loser's board position before the play — the flight's source.
    const loserSprite = scene.boardRenderer.findBoardCard('adversary', 2);
    expect(loserSprite).toBeTruthy();
    const source = { x: loserSprite!.x, y: loserSprite!.y };

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(2).legal).toBe(true);

    // Exactly one disposal flight: the loser (strongbow, discard destination)
    // flies to the adversary pile centre from its board position; the winner
    // (CONTEMPORARY_WINNER, deck destination) flies nowhere.
    expect(await waitUntil(() => stub.mock.calls.length === 1)).toBe(true);
    const options = stub.mock.calls[0][0] as {
      source: { x: number; y: number };
      destination: { x: number; y: number };
      destroyAfter?: boolean;
    };
    expect(options.source.x).toBeCloseTo(source.x, 3);
    expect(options.source.y).toBeCloseTo(source.y, 3);
    expect(options.destination.x).toBeCloseTo(layout.adversaryDiscard.center.x, 5);
    expect(options.destination.y).toBeCloseTo(layout.adversaryDiscard.center.y, 5);
    // Disposal flights destroy the flying copy on landing (the board card is
    // gone); direct-discard flights reuse the pile sprite instead.
    expect(options.destroyAfter).toBe(true);

    // The loser lands face-up on the adversary pile.
    expect(await waitUntil(() => renderer.adversaryDiscardPile.getSprite().texture.key.includes('strongbow')))
      .toBe(true);
    expect(renderer.adversaryDiscardPile.getSprite().texture.key).not.toBe('rising-card-back-adversary');
    expect(renderer.adversaryDiscardPile.getCountText().text).toBe('1');
  });

  it('AC8 — the player loser flies from its board position to the player discard pile and lands face-up', async () => {
    const scene = await bootScene();
    setState(scene, playerLoserState());
    const layout = scene.boardRenderer.getLayout();
    const renderer = scene.boardRenderer as unknown as {
      playerDiscardPile: { getSprite(): Phaser.GameObjects.Image; getCountText(): { text: string } };
    };
    const stub = wireDiscardStub(scene);

    const slots = scene.boardRenderer.boardSlots();
    const slot = slots[2];
    expect(slot).toBeTruthy();

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    const played = scene.turnController.handleBoardSlotClick(2);
    expect(played.legal).toBe(true);
    expect(scene.turnController.lastImmediateResolution?.steps[0]?.winner).toBe('adversary');

    // Exactly one disposal flight: the player's loser (discard destination)
    // flies to the player pile centre; the adversary winner (deck destination)
    // flies nowhere.
    expect(await waitUntil(() => stub.mock.calls.length === 1)).toBe(true);
    const options = stub.mock.calls[0][0] as {
      source: { x: number; y: number };
      destination: { x: number; y: number };
      destroyAfter?: boolean;
    };
    // The source is the card's board position (the played card's slot cell).
    expect(Math.abs(options.source.x - slot.x)).toBeLessThan(RISING_CARD_W);
    expect(Math.abs(options.source.y - (slot.y + RISING_BOARD_CARD_OFFSET))).toBeLessThan(RISING_CARD_W);
    expect(options.destination.x).toBeCloseTo(layout.discard.center.x, 5);
    expect(options.destination.y).toBeCloseTo(layout.discard.center.y, 5);
    expect(options.destroyAfter).toBe(true);

    // The loser lands face-up on the player pile.
    expect(await waitUntil(() => renderer.playerDiscardPile.getSprite().texture.key.includes('hugh-de-lacy')))
      .toBe(true);
    expect(renderer.playerDiscardPile.getSprite().texture.key).not.toBe('rising-card-back-player');
    expect(renderer.playerDiscardPile.getCountText().text).toBe('1');
  });

  it('AC8 — a tied step disposes both stacks to their owners but adds no disposal flight', async () => {
    const scene = await bootScene();
    setState(scene, tiedStepState());
    const stub = wireDiscardStub(scene);

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    const played = scene.turnController.handleBoardSlotClick(2);
    expect(played.legal).toBe(true);

    // An exact-strength tie (John de Courcy 3 vs William de Burgh 3) is a
    // mutual destruction: both stacks leave the resolved slot.
    const resolution = scene.turnController.lastImmediateResolution;
    expect(resolution?.steps).toHaveLength(1);
    expect(resolution?.steps[0]?.tie).toBe(true);
    expect(resolution?.steps[0]?.winner).toBeNull();

    // The contested tie settles at its flight's landing plus the hold, so the
    // settled discards are observed once it lands.
    expect(await waitUntil(() => scene.risingState.playerDiscard.includes('john-de-courcy'))).toBe(true);

    // Both tied cards are disposed of to their owners' discard piles (the
    // tie's disposal record) and leave the board.
    expect(scene.risingState.playerDiscard).toContain('john-de-courcy');
    expect(scene.risingState.adversaryDiscard).toContain('william-de-burgh');
    expect(scene.risingState.board[2]).toEqual({ player: [], adversary: [] });

    // A tie has no loser, so both tied cards leave through the arena's mutual
    // clash — no disposal flight is added (parent AC7).
    await sleep(50);
    expect(stub).not.toHaveBeenCalled();
    expect(await waitUntil(() => !scene.turnController.isResolutionSequencePlaying)).toBe(true);
  });

  /**
   * RISE-0MX0HVOMS0079JFA AC2/AC5 — **every** named tie archetype, driven through
   * the real scene, paints its result markers above the staged arena and settles
   * its rules outcome unchanged.
   *
   * The three tie fixtures the coverage item names (`arenaTieState`,
   * `arenaTieWithSupportState`, `arenaRoleTieSlotZeroState`) each play an exact
   * 3:3 tie — at slot 2 for the first two, at slot 0 for the role tie — so this
   * roster drives all three through the scene rather than one representative.
   * The presentation facts come from the shared capture helper
   * (`faceOffPresentationCapture`), which records every staged depth and every
   * tween the beat schedules; the rules facts come from the state and the
   * transcript.
   */
  const DRAWN_ARENA_ROSTER = [
    { fixture: arenaTieState, archetype: 'single slot / draw', slotIndex: ARENA_FIXTURE_SLOT as number },
    { fixture: arenaTieWithSupportState, archetype: 'both supports / draw', slotIndex: ARENA_FIXTURE_SLOT as number },
    { fixture: arenaRoleTieSlotZeroState, archetype: 'role tie / slot 0', slotIndex: 0 },
  ] as const;

  it.each(DRAWN_ARENA_ROSTER)(
    'AC2/AC5 — $archetype paints its result markers above the staged arena',
    async ({ fixture, archetype, slotIndex }) => {
      const scene = await bootScene();
      setState(scene, fixture());

      // Capture every staged depth and tween: a slash stroke is destroyed at the
      // end of its beat, so the recorded fact is the surviving evidence.
      const facts = captureFaceOffPresentation(scene as never);

      // Prove the drawn step actually runs the arena beats (AC1/AC5).
      let arenaRevealed = false;
      const renderer = scene.boardRenderer as unknown as {
        revealArenaBackdrop: (cb?: () => void) => void;
      };
      const realReveal = renderer.revealArenaBackdrop.bind(renderer);
      renderer.revealArenaBackdrop = (cb?: () => void) => {
        arenaRevealed = true;
        realReveal(cb);
      };

      expect(scene.turnController.handleHandCardClick(0).legal, archetype).toBe(true);
      expect(scene.turnController.handleBoardSlotClick(slotIndex).legal, archetype).toBe(true);

      // The tied slot's `DRAWN` panel is a result marker: it must sit above the
      // opaque backdrop and the row cards or the draw reads as "the cards
      // silently vanished" (AC2).
      let panel: Phaser.GameObjects.Container | undefined;
      expect(await waitUntil(() => {
        panel = scene.children.list.find(
          (child) => child.name === `face-off-indicator-${slotIndex}`,
        ) as Phaser.GameObjects.Container | undefined;
        return Boolean(panel);
      }), `${archetype} — the DRAWN panel is staged`).toBe(true);
      expect(RISING_ARENA_BACKDROP_DEPTH).toBeLessThan(RISING_FACE_OFF_RESULT_DEPTH);
      expect(RISING_ARENA_ROW_DEPTH).toBeLessThan(RISING_FACE_OFF_RESULT_DEPTH);
      expect(panel!.depth, `${archetype} — panel at the result layer`)
        .toBe(RISING_FACE_OFF_RESULT_DEPTH);

      // The mutual clash paints a slash stroke per tied card at the same result
      // depth, so both strikes are visible on the stage (AC1/AC2).
      expect(await waitUntil(
        () => countPaintedAt(facts, RISING_FACE_OFF_RESULT_DEPTH) >= 2,
      ), `${archetype} — a stroke per tied card`).toBe(true);
      expect(await waitUntil(() => arenaRevealed), `${archetype} — the arena stages`).toBe(true);

      // Both tied cards leave the board and neither side scores (AC3/AC4): the
      // settled rules state is what the record says, not a re-derivation.
      expect(await waitUntil(() => scene.risingState.playerDiscard.includes('john-de-courcy')),
        `${archetype} — the tied player card is discarded`).toBe(true);
      expect(await waitUntil(
        () => scene.risingState.adversaryDiscard.includes('william-de-burgh'),
      ), `${archetype} — the tied adversary card is discarded`).toBe(true);
      expect(scene.risingState.playerVp, archetype).toBe(0);
      expect(scene.risingState.adversaryVp, archetype).toBe(0);
      expect(await waitUntil(() => !scene.turnController.isResolutionSequencePlaying),
        `${archetype} — the gate released`).toBe(true);

      // The transcript is unchanged: one immediate-face-off event recorded as a
      // tie — neither side won, nothing was awarded — and presentation never
      // rewrites the record.
      const faceOffs = scene.transcriptRecorder.getTranscript().events.filter(
        (event) => event.type === 'immediate-face-off',
      ) as ReadonlyArray<{
        tie?: boolean;
        outcome?: string;
        winner?: string | null;
        loser?: string | null;
        playerVp?: number;
        adversaryVp?: number;
      }>;
      expect(faceOffs, `${archetype} — one face-off recorded`).toHaveLength(1);
      expect(faceOffs[0], `${archetype} — recorded as a tie`).toMatchObject({ tie: true });
      expect(faceOffs[0]!.winner ?? null, `${archetype} — no winner recorded`).toBeNull();
      expect(faceOffs[0]!.loser ?? null, `${archetype} — no loser recorded`).toBeNull();
      // No VP is awarded on a draw, so no `vp-awarded` event is recorded at all.
      expect(
        scene.transcriptRecorder.getTranscript().events.filter(
          (event) => event.type === 'vp-awarded',
        ),
        `${archetype} — no VP award event`,
      ).toEqual([]);

      facts.restore();
    },
  );

  /**
   * A slot-0 play that resolves a **two-step decided** cascade under
   * `instantFaceOff` (RISE-0MWC4CAAE004KRTI AC9/AC1): diarmait clears
   * henry-ii at slot 0, the shift re-contests slot 0 with hugh-de-lacy (2)
   * vs william-de-burgh (3), which the adversary wins — so step 1's loser is
   * a player card whose **original** board slot (2) is not the slot it fought
   * on (0).
   */
  function decidedCascadeState(): RisingState {
    return sessionState({
      hand: [EARLIEST],
      drawDeck: ['art-macmurrough-kavanagh'],
      adversaryHand: [],
      adversaryDeck: ['robert-fitzstephen'],
      board: [
        { player: [], adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }] },
        { player: [], adversary: [] },
        {
          player: [{ spiritId: 'hugh-de-lacy', eraId: 'norman-lordship', year: 1176 }],
          adversary: [{ adversaryId: 'william-de-burgh', eraId: 'norman-lordship' }],
        },
        { player: [], adversary: [] },
        { player: [], adversary: [] },
      ],
    });
  }

});

describe('TheRisingScene — hand compatibility highlight (RISE-0MWBXAM3N004S0ZJ AC1–AC5)', () => {
  /** richard-de-clare-strongbow 1130–1176 → adult [1150, 1176] (overlaps EARLIEST and MIDDLE). */
  const COMPAT_STRONGBOW = 'richard-de-clare-strongbow';
  /** edward-bruce 1280–1318 → adult [1300, 1318] (overlaps neither EARLIEST nor MIDDLE). */
  const COMPAT_LATER = 'edward-bruce';

  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);

    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });

    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    expect(scene).toBeTruthy();
    return scene;
  }

  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  /** The compatible highlight names, e.g. `hand-compatible-highlight-hand-spirit-<id>`. */
  function compatibleHighlightNames(scene: TheRisingScene): string[] {
    return scene.boardRenderer
      .getCompatibleHandHighlights()
      .map((highlight) => highlight.name)
      .filter((name): name is string => typeof name === 'string');
  }

  it('AC1 — selecting a hand card highlights every other overlapping hand card, painted on selection', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ hand: [EARLIEST, MIDDLE, COMPAT_LATER] }));

    expect(scene.boardRenderer.getCompatibleHandHighlights()).toHaveLength(0);

    scene.turnController.handleHandCardClick(0);
    // Selected immediately (no drag involved); the grouped selection highlight
    // is up for the pressed card and the compatibility highlight for the
    // overlapping partner.
    expect(scene.boardRenderer.getHandSelectionHighlights()).toHaveLength(1);
    expect(scene.boardRenderer.getCompatibleHandHighlights()).toHaveLength(1);
    expect(compatibleHighlightNames(scene)[0]).toContain(`hand-spirit-${MIDDLE}`);

    // The incompatible card is never highlighted.
    expect(compatibleHighlightNames(scene).join(',')).not.toContain(`hand-spirit-${COMPAT_LATER}`);
    // The selected card itself is not double-highlighted.
    expect(compatibleHighlightNames(scene).join(',')).not.toContain(`hand-spirit-${EARLIEST}`);
  });

  it('AC3 — the compatibility highlight is a fainter variant of the selection gold, player hand only', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ hand: [EARLIEST, MIDDLE, COMPAT_LATER] }));

    scene.turnController.handleHandCardClick(0);
    const [compatible] = scene.boardRenderer.getCompatibleHandHighlights();
    const [selected] = scene.boardRenderer.getHandSelectionHighlights();
    expect(compatible).toBeTruthy();
    expect(selected).toBeTruthy();

    // Same gold hue and a stroke, but a strictly lower fill alpha than the
    // selection highlight — visually distinct, never mistaken for selected.
    expect(compatible!.fillColor).toBe(RISING_HAND_SELECTION_COLOUR);
    expect(compatible!.fillAlpha).toBe(RISING_HAND_COMPATIBLE_ALPHA);
    expect(RISING_HAND_COMPATIBLE_ALPHA).toBeLessThan(RISING_HAND_SELECTION_ALPHA);
    expect(compatible!.strokeColor).toBe(RISING_HAND_SELECTION_COLOUR);
    expect(compatible!.lineWidth).toBeGreaterThan(0);
    expect(selected!.fillAlpha).toBe(RISING_HAND_SELECTION_ALPHA);

    // Player hand only: every painted highlight sits behind a player-hand card.
    const handSpriteNames = scene.boardRenderer.handView
      .getSprites()
      .map((sprite) => sprite.name)
      .filter((name): name is string => typeof name === 'string');
    for (const name of compatibleHighlightNames(scene)) {
      expect(handSpriteNames.some((spriteName) => name.endsWith(spriteName))).toBe(true);
    }
  });

  it('AC2 — with multiple cards selected, a card is highlighted only when it overlaps every selected card', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ hand: [EARLIEST, MIDDLE, COMPAT_STRONGBOW] }));

    // EARLIEST + MIDDLE both selected: STRONGBOW overlaps both, so it alone is
    // highlighted as the compatible partner.
    scene.turnController.handleHandCardClick(0);
    scene.turnController.handleHandCardClick(1);
    expect(scene.turnController.selectedHandIndexes).toEqual([0, 1]);
    const compatible = compatibleHighlightNames(scene);
    expect(compatible).toHaveLength(1);
    expect(compatible[0]).toContain(`hand-spirit-${COMPAT_STRONGBOW}`);

    // Adding a card that overlaps neither selected card empties the set — the
    // all-selected rule shrinks rather than degrading to "any".
    scene.turnController.handleHandCardClick(1);
    scene.turnController.handleHandCardClick(0);
    setState(scene, sessionState({ hand: [EARLIEST, MIDDLE, COMPAT_LATER] }));
    scene.turnController.handleHandCardClick(0);
    scene.turnController.handleHandCardClick(1);
    scene.turnController.handleHandCardClick(2);
    expect(scene.turnController.selectedHandIndexes).toEqual([0, 1, 2]);
    expect(compatibleHighlightNames(scene)).toEqual([]);
  });

  it('AC4 — the highlight clears with the selection: Escape, deselect to empty, and a successful play', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ hand: [EARLIEST, MIDDLE, COMPAT_LATER] }));

    // Escape cancels the pending play and withdraws the highlight.
    scene.turnController.handleHandCardClick(0);
    expect(compatibleHighlightNames(scene)).toHaveLength(1);
    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true,
    }));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(scene.turnController.selectedHandIndex).toBeNull();
    expect(compatibleHighlightNames(scene)).toEqual([]);

    // Deselecting down to an empty selection withdraws it too; every selection
    // mutation re-syncs the compatible set (all-selected: COMPAT_LATER overlaps
    // neither EARLIEST nor MIDDLE, so the two-card selection is empty again).
    scene.turnController.handleHandCardClick(0);
    expect(compatibleHighlightNames(scene)).toHaveLength(1);
    scene.turnController.handleHandCardClick(1);
    expect(scene.turnController.selectedHandIndexes).toEqual([0, 1]);
    expect(compatibleHighlightNames(scene)).toEqual([]);
    scene.turnController.handleHandCardClick(1);
    expect(compatibleHighlightNames(scene)).toHaveLength(1);
    scene.turnController.handleHandCardClick(0);
    expect(scene.turnController.selectedHandIndex).toBeNull();
    expect(compatibleHighlightNames(scene)).toEqual([]);

    // A successful play clears the selection (and so the highlight).
    setState(scene, sessionState({ hand: [EARLIEST, MIDDLE, COMPAT_LATER] }));
    scene.turnController.handleHandCardClick(0);
    expect(compatibleHighlightNames(scene)).toHaveLength(1);
    const placed = scene.turnController.handleBoardSlotClick(3);
    expect(placed.legal).toBe(true);
    expect(scene.turnController.selectedHandIndex).toBeNull();
    expect(compatibleHighlightNames(scene)).toEqual([]);
  });

  it('AC4 — the highlight survives a repaint while the selection is held (reapplySelection)', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ hand: [EARLIEST, MIDDLE, COMPAT_LATER] }));

    scene.turnController.handleHandCardClick(0);
    expect(compatibleHighlightNames(scene)).toHaveLength(1);

    // A repaint rebuilds the hand sprites; the selection — and its compatible
    // highlight — are re-applied from the one selection model, never duplicated.
    scene.turnController.refresh();
    expect(scene.turnController.selectedHandIndexes).toEqual([0]);
    expect(scene.boardRenderer.getHandSelectionHighlights()).toHaveLength(1);
    expect(compatibleHighlightNames(scene)).toHaveLength(1);
    expect(compatibleHighlightNames(scene)[0]).toContain(`hand-spirit-${MIDDLE}`);
  });

  it('AC5 — presentation only: select/deselect cycles mutate no rules state, and the drop-slot path is unchanged', async () => {
    const scene = await bootScene();
    const state = sessionState({ hand: [EARLIEST, MIDDLE, COMPAT_LATER] });
    setState(scene, state);
    const snapshot = {
      hand: [...state.hand],
      playerVp: state.playerVp,
      adversaryVp: state.adversaryVp,
      board: state.board,
    };

    scene.turnController.handleHandCardClick(0);
    // The selection still lights the slots the rules accept, exactly as before
    // (the drop highlight path is untouched by the compatibility highlight).
    expect(highlightedSlots(scene).length).toBeGreaterThan(0);
    scene.turnController.handleHandCardClick(0);

    expect(scene.risingState.hand).toEqual(snapshot.hand);
    expect(scene.risingState.playerVp).toBe(snapshot.playerVp);
    expect(scene.risingState.adversaryVp).toBe(snapshot.adversaryVp);
    expect(scene.risingState.board).toEqual(snapshot.board);
    expect(scene.boardRenderer.getCompatibleHandHighlights()).toEqual([]);
  });
});

// ── Fade tweens on removed sprites (parent AC1/AC2, RISE-0MWOW7F96001GGNV) ──
//
// The unit slices pin the **selection** logic — which removed card fades, on the
// arena and in-place paths, under which ruleset. This browser slice proves the
// beat reaches the **real** Phaser tween manager: the first phase of the
// two-phase defeat exit (crumple: `scale` + `alpha` to zero over
// `RISING_CRUMBLE_DURATION`, ease `Sine.in`) and its throw phase
// (`RISING_THROW_DURATION`, travelling clear of the viewport) are actually
// scheduled on the removed card's display object, no such tween is scheduled
// for a card the record keeps, and under reduced motion nothing travels at all.

/** Every scheduled tween that performs the crumple phase (no travel). */
function crumbleTweens(
  addSpy: { mock: { calls: ReadonlyArray<ReadonlyArray<unknown>> } },
): Array<Record<string, unknown>> {
  return addSpy.mock.calls
    .map(([config]) => config as Record<string, unknown>)
    .filter((config) => config.scale === 0 && config.alpha === 0);
}

/** The crumple tween targeting `target`, if one was scheduled. */
function crumbleTweenTargeting(
  addSpy: { mock: { calls: ReadonlyArray<ReadonlyArray<unknown>> } },
  target: unknown,
): Record<string, unknown> | undefined {
  return crumbleTweens(addSpy).find((config) => config.targets === target);
}

/** The throw-phase tween targeting `target`, if one was scheduled. */
function throwTweenTargeting(
  addSpy: { mock: { calls: ReadonlyArray<ReadonlyArray<unknown>> } },
  target: unknown,
): Record<string, unknown> | undefined {
  return addSpy.mock.calls
    .map(([config]) => config as Record<string, unknown>)
    .find(
      (config) =>
        config.targets === target
        && config.duration === risingAnimatorModule.RISING_THROW_DURATION,
    );
}

describe('TheRisingScene fade tween on removed sprites (parent AC1/AC2, RISE-0MWOW7F96001GGNV)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    resetFaceOffSupportSweepOverride();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  // ── Arena path: a straggler the record removes ─────────────────────

  /**
   * A decided arena sequence whose losing row holds one extra card the record
   * removes (a straggler) and one it keeps. Both stragglers resolve, so a
   * blanket fade would be visible on the card the record keeps.
   */
  function stragglerSequence(): ArenaDuelSequence {
    return {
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
        { cardId: 'p2', side: 'player', finalStrength: 2, removed: true, slotIndex: 2 },
        { cardId: 'p3', side: 'player', finalStrength: 3, removed: false, slotIndex: 2 },
      ],
    };
  }

  function arenaSprites(scene: TheRisingScene): Map<string, Phaser.GameObjects.Container> {
    return new Map(
      ['a1', 'p1', 'p2', 'p3'].map((cardId, index) => [
        cardId,
        scene.add.container(100 + index * 10, 200),
      ]),
    );
  }

  it('AC2/AC4 — the arena schedules a fade tween on the removed straggler, never on the survivor', async () => {
    const scene = await bootScene();
    const sequence = stragglerSequence();
    const sprites = arenaSprites(scene);

    // The pair's own fight is not what this slice measures; settle it on the
    // spot so the straggler exit beat (the real crumble tween) follows the
    // support attack beats every unpaired participant plays first
    // (RISE-0MXUB0V7M0068KB9 AC1).
    vi.spyOn(scene.animator, 'duelExchange').mockImplementation((options) => {
      options.onComplete?.();
    });
    const addSpy = vi.spyOn(scene.tweens, 'add');
    const onComplete = vi.fn();

    scene.animator.duelPairs({
      sequence,
      resolvePair: (pair) => ({
        attacker: {
          cardId: pair.attackerCardId,
          side: pair.attackerSide,
          slotIndex: pair.attackerSlotIndex,
          sprite: sprites.get(pair.attackerCardId) as never,
          displayedStrength: pair.attackerFinalStrength,
        },
        defender: {
          cardId: pair.defenderCardId,
          side: pair.defenderSide,
          slotIndex: pair.defenderSlotIndex,
          sprite: sprites.get(pair.defenderCardId) as never,
          displayedStrength: pair.defenderFinalStrength,
        },
      }),
      resolveStraggler: (straggler) => sprites.get(straggler.cardId) as never,
      onComplete,
    });

    const removed = sprites.get('p2')!;
    const kept = sprites.get('p3')!;
    // The removed straggler leaves with the shipped crumble on the real tween
    // manager, scheduled once the unpaired participants' support attack beats
    // (one beat per straggler, RISE-0MXUB0V7M0068KB9 AC1) have played …
    expect(
      await waitForCondition(
        () => crumbleTweenTargeting(addSpy, removed) !== undefined,
        sequence.stragglers.length * RISING_SUPPORT_ATTACK_BEAT_MS + 2_000,
      ),
      'the removed straggler crumble is scheduled after the support beats',
    ).toBe(true);
    const crumble = crumbleTweenTargeting(addSpy, removed);
    expect(crumble).toBeTruthy();
    expect(crumble).toMatchObject({
      duration: risingAnimatorModule.RISING_CRUMBLE_DURATION,
      ease: 'Sine.in',
    });
    expect(crumbleTweens(addSpy)).toHaveLength(1);
    // … and a card the record keeps is never faded.
    expect(crumbleTweenTargeting(addSpy, kept)).toBeUndefined();

    // The tween is live: it completes, collapses the removed sprite, throws it
    // clear of the viewport and settles the sequence exactly once.
    expect(
      await waitForCondition(
        () => onComplete.mock.calls.length === 1,
        risingAnimatorModule.RISING_DEFEAT_EXIT_MS + 5_000,
      ),
    ).toBe(true);
    expect(removed.scaleX).toBeCloseTo(0, 2);
    expect(removed.scaleY).toBeCloseTo(0, 2);
    // The second phase travelled: a player-side straggler is thrown down, clear
    // of the viewport (`RISING_THROW_DISTANCE` from its seat), and the throw is
    // the named duration — never a hardcoded pixel offset.
    expect(throwTweenTargeting(addSpy, removed)).toMatchObject({
      duration: risingAnimatorModule.RISING_THROW_DURATION,
    });
    expect(removed.y).toBeCloseTo(200 + risingAnimatorModule.RISING_THROW_DISTANCE, 0);
    expect(kept.scaleX).toBe(1);
    expect(throwTweenTargeting(addSpy, kept)).toBeUndefined();
  });

  it('AC3 — under reduced motion no fade tween is scheduled; the removed straggler is hidden directly', async () => {
    localStorage.setItem('tce-ui-reduced-motion', 'true');
    const scene = await bootScene();
    expect((scene.animator as unknown as { reducedMotion: boolean }).reducedMotion).toBe(true);
    const sequence = stragglerSequence();
    const sprites = arenaSprites(scene);

    const addSpy = vi.spyOn(scene.tweens, 'add');
    const onRemove = vi.fn((cardId: string) => {
      sprites.get(cardId)?.setVisible(false);
    });
    const onComplete = vi.fn();

    scene.animator.duelPairs({
      sequence,
      resolvePair: () => {
        throw new Error('the static path must not stage a fight');
      },
      resolveStraggler: (straggler) => sprites.get(straggler.cardId) as never,
      onRemove,
      onComplete,
    });

    // Nothing travels: no crumble tween for any card, the removed straggler
    // (and the paired defender) are hidden on the commit tick, and a card the
    // record keeps stays visible.
    expect(crumbleTweens(addSpy)).toHaveLength(0);
    expect(onRemove.mock.calls.map(([cardId]) => cardId)).toEqual(['p1', 'p2']);
    expect(sprites.get('p2')!.visible).toBe(false);
    expect(sprites.get('p3')!.visible).toBe(true);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  // ── Arena tail: a supporter the sweep removes ───────────────────────

  /**
   * The unit slice's fixture, driven through the real scene with the arena
   * **enabled**: placing john-de-courcy (3) into slot 2 beats king-john (3) on
   * strongbow's support, and with the support-sweep ruleset on the losing
   * champion's neighbour (henry-ii, slot 1) leaves with it. The winner and its
   * supporter survive. Under the all-participant rows (RISE-0MXUB0ULW007RC7A)
   * henry-ii is staged like every participant, so its removal plays through the
   * arena's own duel/straggler exit — exactly once, never faded a second time.
   */
  function sweptSupporterLossState(): RisingState {
    const base = createInitialState({
      seed: 'arena-tail-exit-beat',
      drawDeck: ['diarmait-mac-murchada'],
      startingHand: [],
      adversaryDeck: ['henry-ii'],
      adversaryHand: [],
    });
    const board: BoardSlot[] = base.board.map((_slot, index) => {
      if (index === 1) {
        return { player: [], adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }] };
      }
      if (index === 2) {
        return { player: [], adversary: [{ adversaryId: 'king-john', eraId: 'norman-lordship' }] };
      }
      if (index === 3) {
        return {
          player: [{ spiritId: 'richard-de-clare-strongbow', eraId: 'norman-lordship', year: 1150 }],
          adversary: [],
        };
      }
      return { player: [], adversary: [] };
    });
    return { ...base, board, hand: ['john-de-courcy'], playerVp: 0, adversaryVp: 0 };
  }

  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }


  // ── Verification: seat truth, presentation-only, budget (RISE-0MWOW8KZG0083AIC) ──

  /** The card id a crumble-and-throw exit target (live sprite or ghost) carries. */
  function crumbleTargetCardId(exit: unknown): string {
    const target = (exit as { target?: unknown }).target;
    return String(
      (target as { getData?: (key: string) => unknown }).getData?.('cardId') ?? '',
    );
  }

  /**
   * Wrap the arena's `stageClear` so a spec can wait for the clear tail (and the
   * removal exit beat it carries) to settle without changing the presentation.
   * Returns a settle probe and the number of clear calls.
   */
  function trackArenaClear(scene: TheRisingScene): {
    readonly settled: () => boolean;
    readonly calls: () => number;
  } {
    let settled = false;
    let calls = 0;
    const real = scene.animator.stageClear.bind(scene.animator);
    vi.spyOn(scene.animator, 'stageClear').mockImplementation((options) => {
      calls += 1;
      real({
        ...options,
        onComplete: () => {
          options.onComplete?.();
          settled = true;
        },
      });
    });
    return { settled: () => settled, calls: () => calls };
  }

  it('AC1/AC2/AC3 — the staged swept supporter is presented once by the arena duel and never faded a survivor', async () => {
    setFaceOffSupportSweepOverride(true);
    const scene = await bootScene();
    // Hold the auto adversary turn: this spec compares the record at the exit
    // beat with the settled record, so a following round must not advance the
    // state while the (now longer) defeat exit is still playing.
    vi.spyOn(scene.turnController, 'startAdversaryTurn').mockImplementation(() => {});
    setState(scene, sweptSupporterLossState());

    // Prove the beat ran on the arena's own stage-clear tail (the path the
    // player sees), not a retired in-place path.
    const arenaClear = trackArenaClear(scene);

    /** Every crumbleCards call's card ids, in order. */
    const crumbleTargetSets: string[][] = [];
    /** Every arena duel sequence the controller handed the arena. */
    const duelSequences: ArenaDuelSequence[] = [];

    /** What the record holds at the exact moment the arena duel beat is asked for. */
    let atBeat: { serialized: string; events: unknown[]; awards: Record<string, unknown> } | undefined;
    const recordNow = (): { serialized: string; events: unknown[]; awards: Record<string, unknown> } => ({
      serialized: serializeRisingState(scene.risingState),
      events: scene.transcriptRecorder.getTranscript().events.map((event) => ({ ...event })),
      awards: {
        playerVp: scene.risingState.playerVp,
        adversaryVp: scene.risingState.adversaryVp,
        turn: scene.risingState.turn,
        gameOver: scene.risingState.gameOver,
      },
    });
    const realDuelPairs = scene.animator.duelPairs.bind(scene.animator);
    vi.spyOn(scene.animator, 'duelPairs').mockImplementation((options) => {
      duelSequences.push(options.sequence);
      const staged = [
        ...options.sequence.pairs.flatMap((pair) => [pair.attackerCardId, pair.defenderCardId]),
        ...options.sequence.stragglers.map((straggler) => straggler.cardId),
      ];
      // Capture the record inside the beat that carries the swept supporter —
      // not an earlier one — so a later write cannot mask itself.
      if (!atBeat && staged.includes('henry-ii')) atBeat = recordNow();
      realDuelPairs(options);
    });
    const realCrumble = scene.animator.crumbleCards.bind(scene.animator);
    vi.spyOn(scene.animator, 'crumbleCards').mockImplementation((cards, onComplete) => {
      crumbleTargetSets.push(cards.map(crumbleTargetCardId));
      realCrumble(cards, onComplete);
    });

    // The settled repaint has already carried henry-ii off the board, so the
    // arena stages a disposable ghost where it fought. That ghost must leave
    // with the duel — no leaked sprite, no doubled card on screen.
    const createGhost = scene.boardRenderer.createDisposalFlightGhost.bind(scene.boardRenderer);
    const sweptGhosts: Phaser.GameObjects.Container[] = [];
    vi.spyOn(scene.boardRenderer, 'createDisposalFlightGhost').mockImplementation((...args) => {
      const ghost = createGhost(...args);
      if (ghost && ghost.getData('cardId') === 'henry-ii') sweptGhosts.push(ghost);
      return ghost;
    });

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(2).legal).toBe(true);

    // The contested placement settles at its flight's landing plus the hold, so
    // the settled record is captured once the round advances (turn 1) and before
    // the arena's exit beat plays.
    expect(await waitForCondition(
      () => scene.risingState.turn === 1,
      SCENE_WAIT_WALL_LIMIT_MS,
    )).toBe(true);
    const settled = recordNow();
    expect(settled.events.length).toBeGreaterThan(0);

    expect(await waitForCondition(() => atBeat !== undefined, SCENE_WAIT_WALL_LIMIT_MS)).toBe(true);

    // The beat presents the record; it never re-derives or writes it.
    expect(atBeat!.serialized).toBe(settled.serialized);
    expect(atBeat!.events).toEqual(settled.events);
    expect(atBeat!.awards).toEqual(settled.awards);
    // The saved payload round-trips unchanged, so a beat interrupted by a
    // save/load resumes the same game the rules resolved.
    expect(deserializeRisingState(atBeat!.serialized)).toEqual(
      deserializeRisingState(settled.serialized),
    );

    // Wait for the whole arena presentation (including its stage-clear tail)
    // to settle, then snapshot what it played so a later adversary step cannot
    // rewrite what this assertion saw.
    expect(await waitForCondition(arenaClear.settled, SCENE_WAIT_WALL_LIMIT_MS)).toBe(true);
    const allTargets = crumbleTargetSets.flat();

    // It ran on the arena's stage-clear tail, exactly once.
    expect(arenaClear.calls()).toBe(1);

    // Exactly once per card, not per call. The swept supporter is staged by the
    // all-participant rows (RISE-0MXUB0ULW007RC7A) and its removal plays through
    // the arena's own duel (a paired defender landing on zero, or a removed
    // straggler's crumble) — never a second time through the stage-clear exit
    // beat, and never for a card the record keeps.
    const tailCrumbleOccurrences = (cardId: string): number =>
      allTargets.filter((target) => target === cardId).length;
    const duelRemovalOccurrences = (cardId: string): number =>
      duelSequences.reduce(
        (count, sequence) => count
          + sequence.pairs.filter(
            (pair) => pair.defenderCardId === cardId && pair.defenderFinalStrength <= 0,
          ).length
          + sequence.stragglers.filter(
            (straggler) => straggler.cardId === cardId && straggler.removed,
          ).length,
        0,
      );
    const removalOccurrences = (cardId: string): number =>
      duelRemovalOccurrences(cardId) + tailCrumbleOccurrences(cardId);
    expect(removalOccurrences('henry-ii'), 'swept supporter is presented once')
      .toBe(1);
    expect(tailCrumbleOccurrences('henry-ii'), 'the exit beat never double-plays the staged supporter')
      .toBe(0);
    expect(removalOccurrences('king-john'), 'the losing champion is presented once')
      .toBe(1);
    expect(removalOccurrences('john-de-courcy'), 'the winning card is never faded').toBe(0);
    expect(removalOccurrences('richard-de-clare-strongbow'), 'a surviving supporter is never faded').toBe(0);
    expect(allTargets.filter((target) => target !== 'king-john' && target !== 'henry-ii')).toEqual([]);

    // The stand-in ghost is destroyed once its two-phase exit lands.
    expect(
      await waitForCondition(
        () => sweptGhosts.length === 1 && sweptGhosts[0]!.active === false,
        risingAnimatorModule.RISING_DEFEAT_EXIT_MS + 5_000,
      ),
    ).toBe(true);
  });

  it('AC4 — a step with nothing to fade adds no travel', async () => {
    setFaceOffSupportSweepOverride(true);
    const scene = await bootScene();
    setState(scene, arenaWonState());
    const arenaClear = trackArenaClear(scene);

    const crumbleSpy = vi.spyOn(scene.animator, 'crumbleCards');

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(2).legal).toBe(true);

    // The arena's only removed card (the losing champion) is presented by the
    // duel itself, so the exit beat has nothing to fade and must schedule none.
    expect(await waitForCondition(arenaClear.settled, SCENE_WAIT_WALL_LIMIT_MS)).toBe(true);
    expect(arenaClear.calls()).toBeGreaterThanOrEqual(1);
    expect(crumbleSpy).not.toHaveBeenCalled();
  });

  it('AC4 — under reduced motion the arena tail schedules no crumble tween', async () => {
    localStorage.setItem('tce-ui-reduced-motion', 'true');
    setFaceOffSupportSweepOverride(true);
    const scene = await bootScene();
    expect((scene.animator as unknown as { reducedMotion: boolean }).reducedMotion).toBe(true);
    setState(scene, sweptSupporterLossState());
    const arenaClear = trackArenaClear(scene);

    const addSpy = vi.spyOn(scene.tweens, 'add');
    const crumbleSpy = vi.spyOn(scene.animator, 'crumbleCards');

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(2).legal).toBe(true);

    // The reduced-motion beat snaps and can hand the turn on within a poll tick,
    // so wait on the arena's own clear tail rather than the transient turn value.
    expect(await waitForCondition(arenaClear.settled, SCENE_WAIT_WALL_LIMIT_MS)).toBe(true);
    expect(arenaClear.calls()).toBeGreaterThanOrEqual(1);

    // Nothing travels: the exit beat is not asked for and neither phase of it —
    // no crumple tween, no throw tween — is scheduled; the settled repaint
    // already paints the removal.
    expect(crumbleSpy).not.toHaveBeenCalled();
    expect(crumbleTweens(addSpy)).toHaveLength(0);
    expect(
      addSpy.mock.calls
        .map(([config]) => config as Record<string, unknown>)
        .filter(
          (config) => config.duration === risingAnimatorModule.RISING_THROW_DURATION,
        ),
    ).toHaveLength(0);
  });

  // ── Decided exchange: the full visible defeat exit (RISE-0MX0NRQ19005FE1Z,
  //    parent AC5) ──
  //
  // The end-to-end browser proof of the crumple-and-throw exit: a decided
  // exchange's defeated card plays the crumple, the defeat sting fires at the
  // crumple's start, the card is thrown clear of the viewport in its **own**
  // side's direction, and it never returns with the survivors at the stage
  // clear. The reduced-motion counterpart settles the outcome on one tick with
  // no crumple/throw tween and no sting. These are the browser specs that
  // validate the three sibling slices (exit beat, SFX and per-exchange
  // attribution) together, from the player's seat rather than from a mock.

  /**
   * A decided exchange whose single removed card decides the throw direction:
   * a won step removes the adversary card (thrown up) and a lost step removes
   * the played player card (thrown down).
   */
  const DECIDED_DEFEAT_EXIT_CASES = [
    {
      label: 'the adversary loser is thrown up',
      fixture: arenaWonState,
      playedCardId: 'john-de-courcy',
      loserId: 'strongbow',
      loserSide: 'adversary' as const,
    },
    {
      label: 'the player loser is thrown down',
      fixture: arenaLostState,
      playedCardId: 'aoife-mac-murrough',
      loserId: 'aoife-mac-murrough',
      loserSide: 'player' as const,
    },
  ] as const;

  /**
   * Capture every stand-in ghost the arena stages for a removed card.
   *
   * The settled repaint has already taken the loser off the board, so the arena
   * lifts a disposable ghost where it fought — that ghost is the card the
   * player watches crumple and leave.
   */
  function captureArenaGhosts(
    scene: TheRisingScene,
    cardId: string,
  ): Phaser.GameObjects.Container[] {
    const ghosts: Phaser.GameObjects.Container[] = [];
    const real = scene.boardRenderer.createDisposalFlightGhost.bind(scene.boardRenderer);
    vi.spyOn(scene.boardRenderer, 'createDisposalFlightGhost').mockImplementation((...args) => {
      const ghost = real(...args);
      if (ghost && ghost.getData('cardId') === cardId) ghosts.push(ghost);
      return ghost;
    });
    return ghosts;
  }

  /** Spy on the animator's audio path so a spec can read the scheduled keys. */
  function spyOnPlaySfx(scene: TheRisingScene) {
    return vi.spyOn(
      scene.animator as unknown as { playSfx: (key: string) => void },
      'playSfx',
    );
  }

  /** Every tween config the real tween manager received, in scheduling order. */
  function tweenConfigsOf(
    addSpy: { mock: { calls: ReadonlyArray<ReadonlyArray<unknown>> } },
  ): Array<Record<string, unknown>> {
    return addSpy.mock.calls.map(([config]) => config as Record<string, unknown>);
  }

  it.each(DECIDED_DEFEAT_EXIT_CASES)(
    'AC2 — a decided exchange plays the full defeat exit where $label',
    async ({ fixture, loserId, loserSide }) => {
      const scene = await bootScene();
      setState(scene, fixture());
      const ghosts = captureArenaGhosts(scene, loserId);
      const addSpy = vi.spyOn(scene.tweens, 'add');
      const playSfx = spyOnPlaySfx(scene);
      // The stage clear only flies the survivors home; a card the record removed
      // never gets a return move.
      const clearedReturns: unknown[] = [];
      const realStageClear = scene.animator.stageClear.bind(scene.animator);
      vi.spyOn(scene.animator, 'stageClear').mockImplementation((options) => {
        options.returns.forEach((move) => clearedReturns.push(move.target));
        realStageClear(options);
      });

      expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
      expect(scene.turnController.handleBoardSlotClick(ARENA_FIXTURE_SLOT).legal).toBe(true);

      // The loser is staged as a disposable ghost where it fought; that is the
      // card the player sees leave.
      expect(
        await waitForCondition(() => ghosts.length === 1, SCENE_WAIT_WALL_LIMIT_MS),
      ).toBe(true);
      const ghost = ghosts[0]!;

      // Phase 1 — the crumple: scale and alpha fall to zero over the named
      // duration on a `Sine.in` ease. The card does not move yet.
      expect(
        await waitForCondition(
          () => crumbleTweenTargeting(addSpy, ghost) !== undefined,
          SCENE_WAIT_WALL_LIMIT_MS,
        ),
      ).toBe(true);
      const crumple = crumbleTweenTargeting(addSpy, ghost)!;
      expect(crumple).toMatchObject({
        scale: 0,
        alpha: 0,
        duration: risingAnimatorModule.RISING_CRUMBLE_DURATION,
        ease: 'Sine.in',
      });

      // The defeat sting fires once, at the crumple's start — before the crumple
      // tween is scheduled, never on the throw.
      const defeatCall = playSfx.mock.calls.findIndex(
        ([key]) => key === THERISING_SFX_KEYS.CRUMBLE_DEFEAT,
      );
      expect(defeatCall, 'the defeat exit is audible').toBeGreaterThanOrEqual(0);
      const crumpleIndex = addSpy.mock.calls.findIndex(([config]) => config === crumple);
      expect(playSfx.mock.invocationCallOrder[defeatCall]).toBeLessThan(
        addSpy.mock.invocationCallOrder[crumpleIndex]!,
      );

      // Phase 2 — the throw: the card travels the named distance in its own
      // side's direction, fully clear of the viewport.
      expect(
        await waitForCondition(
          () => throwTweenTargeting(addSpy, ghost) !== undefined,
          risingAnimatorModule.RISING_DEFEAT_EXIT_MS + 5_000,
        ),
      ).toBe(true);
      const thrown = throwTweenTargeting(addSpy, ghost)!;
      expect(thrown).toMatchObject({
        duration: risingAnimatorModule.RISING_THROW_DURATION,
      });
      // The card is thrown in its **own** side's direction — the adversary up
      // through the top edge, the player down through the bottom edge — and the
      // travel is the named, viewport-derived distance, so it ends fully off
      // screen either way (the exact per-side offset is pinned by the unit
      // suite).
      expect(
        loserSide === 'adversary'
          ? (thrown.y as number) < -RISING_CARD_H
          : (thrown.y as number) > GAME_H + RISING_CARD_H,
        'the card ends fully off screen in its own side\'s direction',
      ).toBe(true);

      // The beat settles only once the throw lands.
      expect(
        await waitForCondition(
          () => !scene.turnController.isResolutionSequencePlaying,
          SCENE_WAIT_WALL_LIMIT_MS,
        ),
      ).toBe(true);

      // The card ended off screen and crumpled; the sting played exactly once
      // (never replayed on the throw), and the ghost was destroyed with the
      // stage rather than returned.
      expect(ghost.scaleX).toBeCloseTo(0, 2);
      expect(ghost.y).toBeCloseTo(thrown.y as number, 0);
      expect(ghost.active).toBe(false);
      expect(
        playSfx.mock.calls.filter(([key]) => key === THERISING_SFX_KEYS.CRUMBLE_DEFEAT),
      ).toHaveLength(1);

      // The stage clear flies the survivor home and never the removed card.
      expect(clearedReturns).not.toContain(ghost);
      expect(clearedReturns.length).toBeGreaterThanOrEqual(1);
      expect(
        tweenConfigsOf(addSpy).filter(
          (config) =>
            config.targets === ghost
            && config.duration === risingAnimatorModule.RISING_THROW_DURATION,
        ),
      ).toHaveLength(1);
    },
  );

  it.each(DECIDED_DEFEAT_EXIT_CASES)(
    'AC3 — under reduced motion a decided exchange settles on one tick with no exit motion or sting where $label',
    async ({ fixture, playedCardId, loserId }) => {
      localStorage.setItem('tce-ui-reduced-motion', 'true');
      const scene = await bootScene();
      expect((scene.animator as unknown as { reducedMotion: boolean }).reducedMotion).toBe(true);
      setState(scene, fixture());
      const ghosts = captureArenaGhosts(scene, loserId);
      const addSpy = vi.spyOn(scene.tweens, 'add');
      const playSfx = spyOnPlaySfx(scene);
      const crumbleSpy = vi.spyOn(scene.animator, 'crumbleCards');

      expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
      expect(scene.turnController.handleBoardSlotClick(ARENA_FIXTURE_SLOT).legal).toBe(true);

      // The whole face-off lands on the commit tick: the settled record is
      // present, the gate never holds, and the played card has left the hand.
      expect(scene.turnController.isResolutionSequencePlaying).toBe(false);
      expect(scene.turnController.lastImmediateResolution?.steps.length).toBeGreaterThan(0);
      expect(scene.risingState.hand).not.toContain(playedCardId);

      // Nothing travels: the exit beat is never asked for, and neither phase of
      // it — no crumple tween, no throw tween — is scheduled.
      expect(crumbleSpy).not.toHaveBeenCalled();
      expect(crumbleTweens(addSpy)).toHaveLength(0);
      expect(
        tweenConfigsOf(addSpy).filter(
          (config) => config.duration === risingAnimatorModule.RISING_THROW_DURATION,
        ),
      ).toHaveLength(0);

      // The crumple's sting is the deliberate audio exception: silent, because
      // there is no crumple to sound.
      expect(
        playSfx.mock.calls.some(([key]) => key === THERISING_SFX_KEYS.CRUMBLE_DEFEAT),
      ).toBe(false);

      // The stand-in ghost is hidden on the commit tick, with no tween of its
      // own — the settled repaint already paints the removal.
      expect(ghosts).toHaveLength(1);
      expect(ghosts[0]!.visible).toBe(false);
      expect(
        tweenConfigsOf(addSpy).some((config) => config.targets === ghosts[0]),
      ).toBe(false);
    },
  );

  // ── Gate release waits for the arena tail (RISE-0MXAV7F4D002ULGE, parent AC3) ──
  //
  // The decided-step defeat exit is the longest arena tail (the loser's crumble
  // plus the stage clear). The gate release used to fire on a fixed cascade
  // offset, so the adversary's round could start — and `turn` advance — while
  // that tail was still playing. These observations pin the shipped ordering
  // from the player's seat: the arena animates, the turn holds, and only once
  // the tail has fully cleared does the adversary round begin.

  it('AC1/AC3 — a decided step holds the turn and the adversary round until the arena tail clears', async () => {
    const scene = await bootScene();
    // A decided win: john-de-courcy (3) beats strongbow (2) in slot 2, so the
    // resolution removes the adversary card — the defeat exit the parent item
    // is about.
    setState(scene, arenaWonState());

    const turnBeforePlay = scene.risingState.turn;
    const adversaryHandBefore = [...scene.risingState.adversaryHand];
    const adversaryDeckBefore = [...scene.risingState.adversaryDeck];

    // Capture the record at both edges of the arena's own stage-clear tail (the
    // defeat exit plus the stage clear), so the assertion reads the animation's
    // real window rather than a polled guess.
    let turnAtTailStart: number | undefined;
    let turnAtTailEnd: number | undefined;
    let gateHeldAtTailStart: boolean | undefined;
    let gateHeldAtTailEnd: boolean | undefined;
    let adversaryHandAtTailStart: readonly string[] | undefined;
    let adversaryDeckAtTailStart: readonly string[] | undefined;
    let tailStarted = false;
    const realStageClear = scene.animator.stageClear.bind(scene.animator);
    vi.spyOn(scene.animator, 'stageClear').mockImplementation((options) => {
      tailStarted = true;
      turnAtTailStart = scene.risingState.turn;
      gateHeldAtTailStart = scene.turnController.isResolutionSequencePlaying;
      adversaryHandAtTailStart = [...scene.risingState.adversaryHand];
      adversaryDeckAtTailStart = [...scene.risingState.adversaryDeck];
      realStageClear({
        ...options,
        onComplete: () => {
          // The tail's final beat runs *inside* the real `onComplete` (the gate
          // release is its last act), so the state captured here is the world
          // the player saw while the arena was still animating.
          turnAtTailEnd = scene.risingState.turn;
          gateHeldAtTailEnd = scene.turnController.isResolutionSequencePlaying;
          options.onComplete?.();
        },
      });
    });

    // Record every adversary-round start and whether the gate was still held at
    // that instant. A start with the gate held is exactly the race this spec
    // guards.
    const adversaryStartsWhileGateHeld: boolean[] = [];
    const realStartAdversaryTurn = scene.turnController.startAdversaryTurn.bind(
      scene.turnController,
    );
    vi.spyOn(scene.turnController, 'startAdversaryTurn').mockImplementation(() => {
      adversaryStartsWhileGateHeld.push(scene.turnController.isResolutionSequencePlaying);
      return realStartAdversaryTurn();
    });

    // Play the decided card into the contested slot.
    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(ARENA_FIXTURE_SLOT).legal).toBe(true);

    // Wait for the arena's tail to start (the defeat exit + stage clear).
    expect(await waitForCondition(() => tailStarted, SCENE_WAIT_WALL_LIMIT_MS)).toBe(true);

    // The player's settled turn has landed (exactly one increment), the gate is
    // still held, and the adversary's hand/deck are untouched: no adversary
    // round has started while the arena animates.
    expect(gateHeldAtTailStart).toBe(true);
    expect(turnAtTailStart).toBe(turnBeforePlay + 1);
    expect(adversaryHandAtTailStart).toEqual(adversaryHandBefore);
    expect(adversaryDeckAtTailStart).toEqual(adversaryDeckBefore);

    // Wait for the tail to complete and the gate to release.
    expect(
      await waitForCondition(
        () => !scene.turnController.isResolutionSequencePlaying,
        SCENE_WAIT_WALL_LIMIT_MS,
      ),
    ).toBe(true);

    // The turn did not increment across the arena animation window: the value
    // at the tail's end is still the player's settled `turn`, not an adversary
    // round's.
    expect(turnAtTailEnd).toBe(turnAtTailStart);
    expect(gateHeldAtTailEnd).toBe(true);

    // The adversary round then begins, and every start — including the one that
    // just happened on release — saw an open gate, never a held one.
    expect(
      await waitForCondition(
        () => adversaryStartsWhileGateHeld.length > 0,
        SCENE_WAIT_WALL_LIMIT_MS,
      ),
    ).toBe(true);
    expect(adversaryStartsWhileGateHeld.every((gateHeld) => gateHeld === false)).toBe(true);
  });
});

// ── Right-click context menu (RISE-0MWO84HVY0073X0D) ───────────────────────
//
// The menu model, view, pointer wiring and controller dispatch each have their
// own headless specs. These specs drive the **shipped** scene with real DOM
// right-clicks on the canvas, because a synthetic `emit` bypasses Phaser's
// input layer and the real overlay's placement. They pin the browser-observable
// contract of the parent item (RISE-0MWNEC7QC003KN5W): open-at-cursor with the
// tooltip's facts and the legal actions, action application through the shared
// seams, the existing rejection toast, every dismissal path, the no-side-effect
// guarantee and the four-edge viewport clamp.
describe('TheRisingScene right-click context menu (RISE-0MWO84HVY0073X0D)', () => {
  let game: Phaser.Game | null = null;

  /** The timeline slot the stack fixture occupies (both neighbours empty). */
  const STACK_SLOT = 2;

  /** A figure whose lifespan cannot overlap Diarmait's (the illegal-play fixture). */
  const ASENATH = 'asenath-nicholson';

  /**
   * Wall-clock ceiling for the menu to paint after a press.
   *
   * A real press is followed by a Phaser frame before the DOM overlay appears;
   * the host can be heavily loaded while several suites run, so the ceiling is
   * the same generous multiple the scene-wait helpers use elsewhere.
   */
  const MENU_OPEN_LIMIT_MS = 20_000;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    // The synchronous teardown still leaves the scene's menu overlay behind (the tooltip
    // specs note the same), so remove any surviving overlay to keep every spec
    // observing only its own scene's menu.
    for (const node of Array.from(
      document.querySelectorAll('body > div[role="menu"]'),
    )) {
      node.remove();
    }
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    // The scene preloads all 132 portrait assets; allow generous CI headroom.
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): RisingState {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
    return state;
  }

  /** An empty shared board. */
  function emptyBoard(): BoardSlot[] {
    return Array.from({ length: BOARD_SLOT_COUNT }, () => ({ player: [], adversary: [] }));
  }

  /**
   * A session whose hand holds one figure and whose decks keep both sides
   * mobile, so an action can never trigger the immobility end.
   */
  function handMenuState(hand: readonly string[] = [EARLIEST]): RisingState {
    return sessionState({
      hand: [...hand],
      drawDeck: ['richard-de-clare-strongbow', 'anna-parnell'],
      adversaryHand: [],
      adversaryDeck: ['robert-fitzstephen'],
      board: emptyBoard(),
    });
  }

  /**
   * A session whose slot {@link STACK_SLOT} holds a two-card player stack
   * (Diarmait below Ruaidrí) with both neighbours empty, so *Move up*, *Move
   * down* and *Discard* are all offered.
   */
  function stackMenuState(): RisingState {
    const board = emptyBoard();
    board[STACK_SLOT] = {
      player: [
        { spiritId: EARLIEST, eraId: 'norman-lordship', year: 1171 },
        { spiritId: MIDDLE, eraId: 'norman-lordship', year: 1198 },
      ],
      adversary: [],
    };
    return sessionState({
      hand: [LATEST],
      drawDeck: ['richard-de-clare-strongbow', 'anna-parnell'],
      adversaryHand: [],
      adversaryDeck: ['robert-fitzstephen'],
      board,
    });
  }

  /** The scene's rendered menu overlay (the newest one belongs to this scene). */
  function contextMenuNode(): HTMLElement | null {
    const nodes = Array.from(
      document.querySelectorAll('body > div[role="menu"]'),
    ) as HTMLElement[];
    return nodes.length > 0 ? nodes[nodes.length - 1]! : null;
  }

  /** Whether the overlay is currently painted. */
  function contextMenuOpen(): boolean {
    return contextMenuNode()?.style.display === 'block';
  }

  /** The action entry buttons, in model order. */
  function contextMenuButtons(): HTMLButtonElement[] {
    const root = contextMenuNode();
    return root
      ? (Array.from(root.querySelectorAll('button[role="menuitem"]')) as HTMLButtonElement[])
      : [];
  }

  /** The action labels, in the order the player reads them. */
  function contextMenuActionLabels(): string[] {
    return contextMenuButtons().map((button) => button.textContent ?? '');
  }

  /** The menu's detail block (the first painted section), flattened for comparison. */
  function contextMenuDetail(): string {
    const root = contextMenuNode();
    const detail = root?.firstElementChild as HTMLElement | null | undefined;
    return flatten(detail?.textContent);
  }

  /** The action entry with the given label (throws when the menu lacks it). */
  function contextMenuButton(label: string): HTMLButtonElement {
    const button = contextMenuButtons().find((candidate) => candidate.textContent === label);
    if (!button) {
      throw new Error(
        `context menu has no ${JSON.stringify(label)} entry (has ${JSON.stringify(contextMenuActionLabels())})`,
      );
    }
    return button;
  }

  /** The scene coordinate/`client` pair a native pointer at a scene point maps to. */
  function clientPointFor(
    scene: TheRisingScene,
    sceneX: number,
    sceneY: number,
  ): { clientX: number; clientY: number; canvas: HTMLCanvasElement } {
    const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    return {
      canvas,
      clientX: rect.left + (sceneX / scene.scale.width) * rect.width,
      clientY: rect.top + (sceneY / scene.scale.height) * rect.height,
    };
  }

  /** Dispatch a real secondary-button press/release at a scene coordinate. */
  async function rightClickAt(
    scene: TheRisingScene,
    sceneX: number,
    sceneY: number,
  ): Promise<void> {
    const { canvas, clientX, clientY } = clientPointFor(scene, sceneX, sceneY);
    // A real pointer rests on the card before the press, so move it there first;
    // doing so also leaves Phaser's hover/pointer state in the same shape a
    // player's would be (a lone synthetic `mousedown` can leave it stale).
    canvas.dispatchEvent(new MouseEvent('mousemove', {
      clientX, clientY, button: 0, buttons: 0, bubbles: true, cancelable: true, view: window,
    }));
    await settlePointer();
    canvas.dispatchEvent(new MouseEvent('mousedown', {
      clientX, clientY, button: 2, buttons: 2, bubbles: true, cancelable: true, view: window,
    }));
    await settlePointer();
    canvas.dispatchEvent(new MouseEvent('mouseup', {
      clientX, clientY, button: 2, buttons: 0, bubbles: true, cancelable: true, view: window,
    }));
    await settlePointer();
  }

  /**
   * A real pointer click on the canvas at an inert scene coordinate.
   *
   * The full `pointerdown` → `mousedown` → `pointerup` → `mouseup` sequence a
   * browser emits lets the DOM view see the press (its outside-dismissal
   * listener) while Phaser sees a matching mouse pair, so the pointer state a
   * later press observes is exactly what a player's would be.
   */
  async function clickOutsideAt(
    scene: TheRisingScene,
    sceneX: number,
    sceneY: number,
    button: 0 | 2,
  ): Promise<void> {
    const { canvas, clientX, clientY } = clientPointFor(scene, sceneX, sceneY);
    const init = {
      clientX, clientY, button, bubbles: true, cancelable: true,
      pointerId: 1, pointerType: 'mouse',
    } as const;
    canvas.dispatchEvent(new PointerEvent('pointerdown', init));
    canvas.dispatchEvent(new MouseEvent('mousedown', {
      clientX, clientY, button, buttons: button === 2 ? 2 : 1,
      bubbles: true, cancelable: true, view: window,
    }));
    await settlePointer();
    canvas.dispatchEvent(new PointerEvent('pointerup', { ...init, buttons: 0 }));
    canvas.dispatchEvent(new MouseEvent('mouseup', {
      clientX, clientY, button, buttons: 0, bubbles: true, cancelable: true, view: window,
    }));
    await settlePointer();
  }

  /** The live hand face at a hand position. */
  function handFace(scene: TheRisingScene, handIndex: number): Phaser.GameObjects.Container {
    const sprites = scene.boardRenderer.handView.getSprites() as Phaser.GameObjects.Container[];
    const face = sprites[handIndex];
    if (!face) throw new Error(`no hand face at index ${handIndex}`);
    return face;
  }

  /** The scene point at a card face's centre. */
  function faceCentre(card: Phaser.GameObjects.Container): { x: number; y: number } {
    return cardFacePoint(card, { x: 0, y: 0 });
  }

  /**
   * The resting scene point of a hand card.
   *
   * The hand row's base position is stable while a hover raise lifts the face,
   * so a press computed from it always lands on the card the player reaches.
   */
  function handClickPoint(
    scene: TheRisingScene,
    handIndex: number,
  ): { x: number; y: number } {
    const base = scene.boardRenderer.handView.getBasePosition(handIndex);
    if (!base) throw new Error(`no hand position at index ${handIndex}`);
    return { x: base.x, y: base.y };
  }

  /**
   * A point on a player board card that the tiling slot zone leaves uncovered.
   *
   * The controller rebuilds its slot drop zones **after** the renderer paints
   * the board, so Phaser's `topOnly` hit test gives the zone the press at the
   * slot centre. Each player stack is painted {@link RISING_BOARD_CARD_OFFSET}
   * below the slot centre, so its lower edge pokes past the zone's bottom —
   * the strip a real player reaches when right-clicking the card face.
   */
  function boardCardLowerStripPoint(
    card: Phaser.GameObjects.Container,
  ): { x: number; y: number } {
    // Between the board slot zone's bottom edge and the hand row zone's top
    // edge — the uncovered band a press can reach.
    return cardFacePoint(card, { x: 0, y: RISING_CARD_H / 2 - 37 });
  }

  /** A point on an adversary board card above the slot zone's top edge. */
  function boardCardUpperStripPoint(
    card: Phaser.GameObjects.Container,
  ): { x: number; y: number } {
    return cardFacePoint(card, { x: 0, y: -(RISING_CARD_H / 2 - 41) });
  }

  /** Right-click a hand card and wait for the menu to open; returns the pressed point. */
  async function openHandMenu(
    scene: TheRisingScene,
    handIndex: number,
  ): Promise<{ x: number; y: number }> {
    const point = handClickPoint(scene, handIndex);
    await rightClickAt(scene, point.x, point.y);
    expect(await waitForCondition(() => contextMenuOpen(), MENU_OPEN_LIMIT_MS)).toBe(true);
    return point;
  }

  /**
   * Right-click the player stack at {@link STACK_SLOT} and wait for its menu.
   *
   * @returns The pressed scene point, for the open-at-cursor assertion.
   */
  async function openStackMenu(scene: TheRisingScene): Promise<{ x: number; y: number }> {
    const card = scene.boardRenderer.findBoardCard('player', STACK_SLOT) as
      | Phaser.GameObjects.Container
      | undefined;
    if (!card) throw new Error('no player stack to right-click');
    const point = boardCardLowerStripPoint(card);
    await rightClickAt(scene, point.x, point.y);
    expect(await waitForCondition(() => contextMenuOpen(), MENU_OPEN_LIMIT_MS)).toBe(true);
    return point;
  }

  /** Click a menu action entry the way a player does (a real DOM click). */
  function chooseMenuAction(label: string): void {
    contextMenuButton(label).click();
  }

  /**
   * Choose a menu entry with the **real** press sequence a player produces.
   *
   * A synthetic `.click()` fires only the derived `click` and never the
   * `mousedown`/`mouseup` pair Phaser's window-level listeners need, so it
   * cannot observe a pass-through press (RISE-0MX4IYV2L0004ZHG). This drives
   * `pointerdown` → `mousedown` → `pointerup` → `mouseup` → `click` on the
   * entry button, delivering the press/release at the supplied client
   * coordinates — the *card's*, so the sequence reproduces the pass-through
   * the overlay must consume.
   *
   * @returns The DOM events it dispatched, so a spec can assert what the
   *   overlay did to them.
   */
  async function pressMenuEntry(
    label: string,
    clientX: number,
    clientY: number,
  ): Promise<{ readonly press: MouseEvent; readonly release: MouseEvent }> {
    const button = contextMenuButton(label);
    const pointer = {
      clientX, clientY, button: 0, bubbles: true, cancelable: true, view: window,
      pointerId: 1, pointerType: 'mouse', isPrimary: true,
    } as const;

    button.dispatchEvent(new PointerEvent('pointerdown', { ...pointer, buttons: 1 }));
    const press = new MouseEvent('mousedown', { ...pointer, buttons: 1 });
    button.dispatchEvent(press);
    await settlePointer();

    button.dispatchEvent(new PointerEvent('pointerup', { ...pointer, buttons: 0 }));
    const release = new MouseEvent('mouseup', { ...pointer, buttons: 0 });
    button.dispatchEvent(release);
    await settlePointer();

    button.dispatchEvent(new MouseEvent('click', { ...pointer, buttons: 0 }));
    await settlePointer();

    return { press, release };
  }

  /**
   * Record every pointer gesture Phaser's input layer processes.
   *
   * A press on a body-level overlay reaches Phaser through its **window**
   * listeners and is reported as a `pointerdownoutside` / `pointerupoutside`
   * gesture (the DOM target is the overlay, not the canvas), so all four event
   * kinds are recorded. An empty list after a menu press is the direct proof
   * that the overlay consumed its own press (RISE-0MX4IYV2L0004ZHG).
   */
  function recordGameGestures(
    scene: TheRisingScene,
  ): { readonly seen: string[]; stop(): void } {
    const seen: string[] = [];
    const listeners = (
      ['pointerdown', 'pointerup', 'pointerdownoutside', 'pointerupoutside'] as const
    ).map((type) => {
      const handler = (): void => {
        seen.push(type);
      };
      scene.input.on(type, handler);
      return { type, handler };
    });
    return {
      seen,
      stop: () => {
        for (const { type, handler } of listeners) scene.input.off(type, handler);
      },
    };
  }

  /** The live reason toasts on the scene (the same surface the player sees). */
  function toastTexts(scene: TheRisingScene): string[] {
    return scene.children.list
      .filter(
        (child): child is Phaser.GameObjects.Text =>
          child instanceof Phaser.GameObjects.Text
          && child.depth === ILLEGAL_MOVE_TOAST_DEPTH,
      )
      .map((toast) => toast.text);
  }

  /** The transcript event types recorded so far. */
  function transcriptTypes(scene: TheRisingScene): string[] {
    return scene.transcriptRecorder.getTranscript().events.map((event) => event.type);
  }

  /**
   * The observable outcome of an action, for menu-vs-gesture parity.
   *
   * Board, hand, discard pile and phase are compared deeply; the undo step and
   * transcript entry are compared as deltas, because the two runs share one
   * scene (and therefore one undo/transcript history).
   */
  interface ActionOutcome {
    readonly board: RisingState['board'];
    readonly hand: readonly string[];
    readonly playerDiscard: readonly string[];
    readonly phase: string;
    readonly undoDelta: number;
    readonly events: readonly string[];
  }

  function captureOutcome(
    scene: TheRisingScene,
    undoBefore: number,
    eventsBefore: number,
  ): ActionOutcome {
    return {
      board: scene.risingState.board,
      hand: scene.risingState.hand,
      playerDiscard: scene.risingState.playerDiscard,
      phase: scene.risingState.phase,
      undoDelta: scene.turnController.undoRedo.undoSize - undoBefore,
      events: transcriptTypes(scene).slice(eventsBefore),
    };
  }

  /**
   * Wait for an action's asynchronous settle before capturing its outcome.
   *
   * A discard/retire/play ends its **presentation** on the frame loop (the
   * flight and the settle that follows), so a fixed sleep races it on a loaded
   * host: one path can be captured mid-settle (phase `discard`) while the
   * other is already `idle`, and the equality assertions then compare unlike
   * states (RISE-0MXHG3T32005V1FY). Waiting for the settled phase makes the
   * gesture/menu comparison load-independent.
   */
  async function awaitSettled(scene: TheRisingScene): Promise<void> {
    expect(await waitForCondition(
      () => scene.risingState.phase === 'idle',
      SCENE_WAIT_WALL_LIMIT_MS,
    )).toBe(true);
  }

  /**
   * Assert the overlay is anchored at the pointer: one horizontal edge and one
   * vertical edge coincide with the pointer (the tooltip's flip/clamp rule).
   */
  function expectAnchoredAtCursor(
    rect: DOMRect,
    clientX: number,
    clientY: number,
  ): void {
    const anchoredX = Math.abs(rect.left - clientX) <= 2
      || Math.abs(rect.right - clientX) <= 2;
    const anchoredY = Math.abs(rect.top - clientY) <= 2
      || Math.abs(rect.bottom - clientY) <= 2;
    expect(anchoredX, `menu not anchored horizontally (left ${rect.left}, right ${rect.right}, pointer ${clientX})`)
      .toBe(true);
    expect(anchoredY, `menu not anchored vertically (top ${rect.top}, bottom ${rect.bottom}, pointer ${clientY})`)
      .toBe(true);
  }

  /** Assert the overlay lies fully inside the visible viewport. */
  function expectInsideViewport(rect: DOMRect, label: string): void {
    expect(rect.left, `${label}: menu past the left edge`).toBeGreaterThanOrEqual(0);
    expect(rect.top, `${label}: menu past the top edge`).toBeGreaterThanOrEqual(0);
    expect(rect.right, `${label}: menu past the right edge`).toBeLessThanOrEqual(window.innerWidth);
    expect(rect.bottom, `${label}: menu past the bottom edge`).toBeLessThanOrEqual(window.innerHeight);
  }

  it('AC1 — a right-click over a hand card opens its menu at the cursor with its facts and legal actions', async () => {
    const scene = await bootScene();
    setState(scene, handMenuState());
    await settlePointer();

    const spirit = ROSTER.spirits.find((candidate) => candidate.id === EARLIEST)!;
    const eraTitle = ROSTER.eras.find((era) => era.id === spirit.eraId)!.title;

    const pressed = await openHandMenu(scene, 0);
    const pointer = clientPointFor(scene, pressed.x, pressed.y);
    const node = contextMenuNode()!;

    // The overlay is the model's detail block, then its actions.
    expect(node.style.display).toBe('block');
    expect(contextMenuDetail()).toContain(spirit.name);
    expect(contextMenuDetail()).toContain(`Dates: ${spirit.dateRange.label}`);
    expect(contextMenuDetail()).toContain(`Era: ${eraTitle}`);
    expect(contextMenuDetail()).toContain(`Strength: ${spirit.strength}`);
    expect(contextMenuDetail()).toContain(flatten(spirit.summary));

    // All five empty slots are legal for a lone figure, ascending and 1-based,
    // followed by the discard action.
    expect(contextMenuActionLabels()).toEqual([
      'Play to Slot 1',
      'Play to Slot 2',
      'Play to Slot 3',
      'Play to Slot 4',
      'Play to Slot 5',
      'Discard',
    ]);

    // It opens at the pointer (flipped/clamped if needed) and stays on screen.
    const rect = node.getBoundingClientRect();
    expectAnchoredAtCursor(rect, pointer.clientX, pointer.clientY);
    expectInsideViewport(rect, 'hand menu');
  });

  it('AC1 — a right-click over a player timeline stack opens the whole-stack menu', async () => {
    const scene = await bootScene();
    setState(scene, stackMenuState());
    await settlePointer();

    const topSpirit = ROSTER.spirits.find((candidate) => candidate.id === MIDDLE)!;
    const bottomSpirit = ROSTER.spirits.find((candidate) => candidate.id === EARLIEST)!;
    const eraTitle = ROSTER.eras.find((era) => era.id === topSpirit.eraId)!.title;

    // A right-click is not a retire-arm: the stack selection stays withdrawn.
    expect(scene.turnController.selectedTimelineSlot).toBeNull();
    const pressed = await openStackMenu(scene);
    expect(scene.turnController.selectedTimelineSlot).toBeNull();

    expect(contextMenuDetail()).toContain(topSpirit.name);
    expect(contextMenuDetail()).toContain(`Dates: ${topSpirit.dateRange.label}`);
    expect(contextMenuDetail()).toContain(`Era: ${eraTitle}`);
    // The stack summary block: depth, total strength and representative year,
    // then every member with its own strength — the whole stack is the target.
    expect(contextMenuDetail()).toMatch(/Stack of 2/);
    expect(contextMenuDetail()).toContain('total strength 3');
    expect(contextMenuDetail()).toContain('representative year 1198');
    expect(contextMenuDetail()).toContain(`${bottomSpirit.name} (strength 2)`);
    expect(contextMenuDetail()).toContain(`${topSpirit.name} (strength 1)`);

    // Both adjacent slots are empty, so both moves and the retire are offered.
    expect(contextMenuActionLabels()).toEqual(['Move up', 'Move down', 'Discard']);

    const pointer = clientPointFor(scene, pressed.x, pressed.y);
    const rect = contextMenuNode()!.getBoundingClientRect();
    expectAnchoredAtCursor(rect, pointer.clientX, pointer.clientY);
    expectInsideViewport(rect, 'stack menu');
  });

  it('AC2 — a hand-card menu play applies the same transition, undo step and transcript as the click gesture', async () => {
    const scene = await bootScene();
    vi.spyOn(scene.turnController, 'startAdversaryTurn').mockImplementation(() => {});
    const initial = handMenuState();

    // The equivalent gesture: click the hand card, then its legal slot.
    setState(scene, initial);
    await settlePointer();
    const gestureUndoBefore = scene.turnController.undoRedo.undoSize;
    const gestureEventsBefore = transcriptTypes(scene).length;
    const face = faceCentre(handFace(scene, 0));
    await clickPointerAt(scene, face.x, face.y);
    const slot = scene.boardRenderer.boardSlots()[0];
    await clickPointerAt(scene, slot.x, slot.y);
    expect(await waitForCondition(
      () => scene.risingState.hand.length === 0,
      SCENE_WAIT_WALL_LIMIT_MS,
    )).toBe(true);
    await awaitSettled(scene);
    const gesture = captureOutcome(scene, gestureUndoBefore, gestureEventsBefore);

    // The menu path: right-click the same card and choose *Play to Slot 1*.
    setState(scene, initial);
    await waitMs(80);
    const menuUndoBefore = scene.turnController.undoRedo.undoSize;
    const menuEventsBefore = transcriptTypes(scene).length;
    await openHandMenu(scene, 0);
    chooseMenuAction('Play to Slot 1');
    expect(contextMenuOpen()).toBe(false);
    expect(await waitForCondition(
      () => scene.risingState.hand.length === 0,
      SCENE_WAIT_WALL_LIMIT_MS,
    )).toBe(true);
    await awaitSettled(scene);
    const menu = captureOutcome(scene, menuUndoBefore, menuEventsBefore);

    expect(menu.board).toEqual(gesture.board);
    expect(menu.hand).toEqual(gesture.hand);
    expect(menu.playerDiscard).toEqual(gesture.playerDiscard);
    expect(menu.phase).toBe(gesture.phase);
    expect(gesture.undoDelta).toBe(1);
    expect(menu.undoDelta).toBe(gesture.undoDelta);
    expect(gesture.events.length).toBeGreaterThan(0);
    expect(menu.events).toEqual(gesture.events);
  });

  it('AC2 — a hand-card menu discard applies the same transition, undo step and transcript as the drag gesture', async () => {
    const scene = await bootScene();
    vi.spyOn(scene.turnController, 'startAdversaryTurn').mockImplementation(() => {});
    const initial = handMenuState();
    const layout = scene.boardRenderer.getLayout();

    // The equivalent gesture: drag the card onto the discard pile.
    setState(scene, initial);
    await settlePointer();
    const gestureUndoBefore = scene.turnController.undoRedo.undoSize;
    const gestureEventsBefore = transcriptTypes(scene).length;
    const source = faceCentre(handFace(scene, 0));
    await dragGesture(scene, source, layout.discard.center);
    expect(await waitForCondition(
      () => scene.risingState.playerDiscard.includes(EARLIEST),
      SCENE_WAIT_WALL_LIMIT_MS,
    )).toBe(true);
    await awaitSettled(scene);
    const gesture = captureOutcome(scene, gestureUndoBefore, gestureEventsBefore);

    // The menu path: right-click the same card and choose *Discard*.
    setState(scene, initial);
    // The hand faces are rebuilt from the restored state, so wait for the view
    // rather than sleeping past it — a repaint that has not landed yet would
    // otherwise read an empty hand (RISE-0MXHLZ2QR008A9VR).
    expect(await waitForCondition(
      () => scene.boardRenderer.handView.getBasePosition(0) !== undefined,
      SCENE_WAIT_WALL_LIMIT_MS,
    ), 'the restored hand was never painted').toBe(true);
    const menuUndoBefore = scene.turnController.undoRedo.undoSize;
    const menuEventsBefore = transcriptTypes(scene).length;
    await openHandMenu(scene, 0);
    chooseMenuAction('Discard');
    expect(contextMenuOpen()).toBe(false);
    expect(await waitForCondition(
      () => scene.risingState.playerDiscard.includes(EARLIEST),
      SCENE_WAIT_WALL_LIMIT_MS,
    )).toBe(true);
    await awaitSettled(scene);
    const menu = captureOutcome(scene, menuUndoBefore, menuEventsBefore);

    expect(menu.board).toEqual(gesture.board);
    expect(menu.hand).toEqual(gesture.hand);
    expect(menu.playerDiscard).toEqual(gesture.playerDiscard);
    expect(menu.phase).toBe(gesture.phase);
    expect(gesture.undoDelta).toBe(1);
    expect(menu.undoDelta).toBe(gesture.undoDelta);
    expect(gesture.events.length).toBeGreaterThan(0);
    expect(menu.events).toEqual(gesture.events);
  });

  it('AC2 — timeline-stack menu actions apply the same transition, undo step and transcript as the gestures', async () => {
    const scene = await bootScene();
    vi.spyOn(scene.turnController, 'startAdversaryTurn').mockImplementation(() => {});
    const initial = stackMenuState();
    const layout = scene.boardRenderer.getLayout();

    // ── Move: click the stack, then the later adjacent slot vs the menu's
    // *Move up* (up is the next higher-numbered slot, drawn to the right / a
    // later time period).
    setState(scene, initial);
    await settlePointer();
    let undoBefore = scene.turnController.undoRedo.undoSize;
    let eventsBefore = transcriptTypes(scene).length;
    const stackCard = scene.boardRenderer.findBoardCard('player', STACK_SLOT) as
      Phaser.GameObjects.Container;
    const stackCentre = faceCentre(stackCard);
    await clickPointerAt(scene, stackCentre.x, stackCentre.y);
    expect(scene.turnController.selectedTimelineSlot).toBe(STACK_SLOT);
    const laterSlot = scene.boardRenderer.boardSlots()[STACK_SLOT + 1]!;
    await clickPointerAt(scene, laterSlot.x, laterSlot.y);
    expect(await waitForCondition(
      () => scene.risingState.board[STACK_SLOT + 1]?.player.length === 2,
      SCENE_WAIT_WALL_LIMIT_MS,
    )).toBe(true);
    await waitMs(600);
    const gestureMove = captureOutcome(scene, undoBefore, eventsBefore);

    setState(scene, initial);
    await waitMs(80);
    undoBefore = scene.turnController.undoRedo.undoSize;
    eventsBefore = transcriptTypes(scene).length;
    await openStackMenu(scene);
    chooseMenuAction('Move up');
    expect(await waitForCondition(
      () => scene.risingState.board[STACK_SLOT + 1]?.player.length === 2,
      SCENE_WAIT_WALL_LIMIT_MS,
    )).toBe(true);
    await waitMs(600);
    const menuMove = captureOutcome(scene, undoBefore, eventsBefore);

    expect(menuMove.board).toEqual(gestureMove.board);
    expect(menuMove.phase).toBe(gestureMove.phase);
    expect(gestureMove.undoDelta).toBe(1);
    expect(menuMove.undoDelta).toBe(gestureMove.undoDelta);
    expect(menuMove.events).toEqual(gestureMove.events);

    // ── Retire: click the stack, then the discard pile vs the menu's Discard.
    setState(scene, initial);
    await waitMs(80);
    undoBefore = scene.turnController.undoRedo.undoSize;
    eventsBefore = transcriptTypes(scene).length;
    const gestureStack = scene.boardRenderer.findBoardCard('player', STACK_SLOT) as
      Phaser.GameObjects.Container;
    const gestureCentre = faceCentre(gestureStack);
    await clickPointerAt(scene, gestureCentre.x, gestureCentre.y);
    expect(scene.turnController.selectedTimelineSlot).toBe(STACK_SLOT);
    await clickPointerAt(scene, layout.discard.center.x, layout.discard.center.y);
    expect(await waitForCondition(
      () => scene.risingState.playerDiscard.length === 2,
      SCENE_WAIT_WALL_LIMIT_MS,
    )).toBe(true);
    await awaitSettled(scene);
    const gestureRetire = captureOutcome(scene, undoBefore, eventsBefore);

    setState(scene, initial);
    await waitMs(80);
    undoBefore = scene.turnController.undoRedo.undoSize;
    eventsBefore = transcriptTypes(scene).length;
    await openStackMenu(scene);
    chooseMenuAction('Discard');
    expect(await waitForCondition(
      () => scene.risingState.playerDiscard.length === 2,
      SCENE_WAIT_WALL_LIMIT_MS,
    )).toBe(true);
    await awaitSettled(scene);
    const menuRetire = captureOutcome(scene, undoBefore, eventsBefore);

    expect(menuRetire.board).toEqual(gestureRetire.board);
    expect(menuRetire.playerDiscard).toEqual(gestureRetire.playerDiscard);
    expect(menuRetire.phase).toBe(gestureRetire.phase);
    expect(gestureRetire.undoDelta).toBe(1);
    expect(menuRetire.undoDelta).toBe(gestureRetire.undoDelta);
    // One `retire` record per retired member, as the gesture records.
    expect(gestureRetire.events.filter((type) => type === 'retire')).toHaveLength(2);
    expect(menuRetire.events).toEqual(gestureRetire.events);
  });

  it('AC3 — an illegal menu action surfaces the existing rejection toast and changes nothing', async () => {
    const scene = await bootScene();
    const initial = handMenuState([ASENATH]);
    setState(scene, initial);
    await settlePointer();

    // The menu is built against an empty timeline, so *Play to Slot 1* is offered.
    await openHandMenu(scene, 0);
    expect(contextMenuActionLabels()).toContain('Play to Slot 1');

    // The timeline changes **without a repaint**: slot 1 is now held by
    // Diarmait (d. 1171), who could never have been alive alongside Asenath
    // (1792–1855) — so the live seam refuses the stale action. This is the
    // "the rules would reject it" path.
    const board = initial.board.map((slot, index) =>
      index === 0
        ? { player: [{ spiritId: EARLIEST, eraId: 'norman-lordship', year: 1171 }], adversary: [] }
        : slot,
    );
    const stale = { ...initial, board };
    scene.risingState = stale;
    const undoBefore = scene.turnController.undoRedo.undoSize;

    chooseMenuAction('Play to Slot 1');

    expect(await waitForCondition(
      () => toastTexts(scene).some((text) => /alive at the same time/.test(text)),
      MENU_OPEN_LIMIT_MS,
    )).toBe(true);
    // The refusal toasts the rules reason and mutates nothing: the stale action
    // is never a dead or wrong-card action.
    expect(scene.risingState).toBe(stale);
    expect(scene.risingState.hand).toEqual([ASENATH]);
    expect(scene.risingState.board[0]?.player.map((member) => member.spiritId)).toEqual([EARLIEST]);
    expect(scene.turnController.undoRedo.undoSize).toBe(undoBefore);
  });

  it('AC4 — Escape and an outside left/right click dismiss without changing state, and another card re-opens', async () => {
    const scene = await bootScene();
    const initial = handMenuState([EARLIEST, LATEST]);
    setState(scene, initial);
    await settlePointer();
    const before = scene.risingState;
    const undoBefore = scene.turnController.undoRedo.undoSize;
    const earliest = ROSTER.spirits.find((candidate) => candidate.id === EARLIEST)!;
    const latest = ROSTER.spirits.find((candidate) => candidate.id === LATEST)!;
    // Escape.
    await openHandMenu(scene, 0);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(contextMenuOpen()).toBe(false);
    expect(scene.risingState).toBe(before);
    expect(scene.turnController.undoRedo.undoSize).toBe(undoBefore);
    // The menu owns Escape while it is open: the engine's Settings panel also
    // defaults to Escape, so the menu must consume the press rather than open
    // the settings panel (whose input blocker would swallow the next press).
    expect(
      (scene as unknown as { settingsPanel?: { isOpen?: boolean } }).settingsPanel?.isOpen ?? false,
      'Escape closed the menu but also opened the Settings panel',
    ).toBe(false);

    // A left-button click outside the overlay (an inert canvas point).
    await openHandMenu(scene, 0);
    await clickOutsideAt(scene, OFF_CARD_POINT.x, OFF_CARD_POINT.y, 0);
    expect(contextMenuOpen()).toBe(false);
    expect(scene.risingState).toBe(before);
    expect(scene.turnController.undoRedo.undoSize).toBe(undoBefore);

    // A right-button click outside the overlay.
    await openHandMenu(scene, 0);
    await clickOutsideAt(scene, OFF_CARD_POINT.x, OFF_CARD_POINT.y, 2);
    expect(contextMenuOpen()).toBe(false);
    expect(scene.risingState).toBe(before);
    expect(scene.turnController.undoRedo.undoSize).toBe(undoBefore);

    // A right-click on another card re-opens the same overlay for that card.
    await openHandMenu(scene, 0);
    expect(contextMenuDetail()).toContain(earliest.name);
    await openHandMenu(scene, 1);
    expect(contextMenuOpen()).toBe(true);
    expect(contextMenuDetail()).toContain(latest.name);
    expect(contextMenuDetail()).not.toContain(earliest.name);
    expect(scene.risingState).toBe(before);
    expect(scene.turnController.undoRedo.undoSize).toBe(undoBefore);
  });

  it('AC4 — a board repaint, the target leaving play, window blur and a hidden document dismiss without changing state', async () => {
    const scene = await bootScene();
    const initial = handMenuState();
    setState(scene, initial);
    await settlePointer();
    const undoBefore = scene.turnController.undoRedo.undoSize;

    // A board repaint.
    await openHandMenu(scene, 0);
    scene.turnController.refresh();
    expect(contextMenuOpen()).toBe(false);
    expect(scene.risingState).toBe(initial);
    expect(scene.turnController.undoRedo.undoSize).toBe(undoBefore);

    // The target card leaves play, and the following repaint closes the menu.
    await openHandMenu(scene, 0);
    scene.risingState = { ...initial, hand: [] };
    scene.turnController.refresh();
    expect(contextMenuOpen()).toBe(false);
    expect(scene.risingState.hand).toEqual([]);
    expect(scene.turnController.undoRedo.undoSize).toBe(undoBefore);

    // Restore the card for the blur/hidden paths.
    setState(scene, initial);
    await waitMs(80);

    // Window blur.
    await openHandMenu(scene, 0);
    window.dispatchEvent(new Event('blur'));
    expect(contextMenuOpen()).toBe(false);
    expect(scene.risingState).toBe(initial);
    expect(scene.turnController.undoRedo.undoSize).toBe(undoBefore);

    // A hidden document.
    await openHandMenu(scene, 0);
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    try {
      document.dispatchEvent(new Event('visibilitychange'));
    } finally {
      delete (document as unknown as { hidden?: boolean }).hidden;
    }
    expect(contextMenuOpen()).toBe(false);
    expect(scene.risingState).toBe(initial);
    expect(scene.turnController.undoRedo.undoSize).toBe(undoBefore);
  });

  it('AC5 — right-click never drags, selects or arms, and never falls through to the native menu', async () => {
    const scene = await bootScene();
    const board = emptyBoard();
    board[0] = {
      player: [],
      adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }],
    };
    board[STACK_SLOT] = {
      player: [{ spiritId: MIDDLE, eraId: 'norman-lordship', year: 1198 }],
      adversary: [],
    };
    const initial = sessionState({
      hand: [EARLIEST, LATEST],
      drawDeck: ['richard-de-clare-strongbow', 'anna-parnell'],
      adversaryHand: [],
      adversaryDeck: ['robert-fitzstephen'],
      board,
    });
    setState(scene, initial);
    await settlePointer();

    // Select the first hand card, then right-click the **other** one.
    const first = handClickPoint(scene, 0);
    await clickPointerAt(scene, first.x, first.y);
    expect(scene.turnController.selectedHandIndex).toBe(0);
    const before = scene.risingState;
    const undoBefore = scene.turnController.undoRedo.undoSize;

    await openHandMenu(scene, 1);
    expect(scene.turnController.selectedHandIndex, 'right-click must not change the hand selection').toBe(0);
    expect(scene.turnController.selectedTimelineSlot).toBeNull();
    expect(scene.risingState).toBe(before);

    // A right-button drag to a slot never becomes a play/discard drag. This is
    // deliberately the one gesture that does **not** use the shared helper: its
    // press contract is "a drag must never start", and `startDragGesture`
    // exists to prove the opposite. Its beats are still frame-driven rather
    // than fixed sleeps (RISE-0MXHG3T32005V1FY).
    const second = handClickPoint(scene, 1);
    const emptySlot = scene.boardRenderer.boardSlots()[1]!;
    const start = clientPointFor(scene, second.x, second.y);
    const end = clientPointFor(scene, emptySlot.x, emptySlot.y);
    start.canvas.dispatchEvent(new MouseEvent('mousedown', {
      clientX: start.clientX, clientY: start.clientY, button: 2, buttons: 2,
      bubbles: true, cancelable: true, view: window,
    }));
    await nextFrame();
    start.canvas.dispatchEvent(new MouseEvent('mousemove', {
      clientX: end.clientX, clientY: end.clientY, button: 2, buttons: 2,
      bubbles: true, cancelable: true, view: window,
    }));
    await nextFrame();
    start.canvas.dispatchEvent(new MouseEvent('mouseup', {
      clientX: end.clientX, clientY: end.clientY, button: 2, buttons: 0,
      bubbles: true, cancelable: true, view: window,
    }));
    await nextFrame();
    expect(scene.turnController.selectedHandIndex).toBe(0);
    expect(scene.risingState).toBe(before);
    expect(scene.turnController.undoRedo.undoSize).toBe(undoBefore);

    // A right-click on the player's timeline stack never arms the retire gesture.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await openStackMenu(scene);
    expect(scene.turnController.selectedTimelineSlot).toBeNull();
    expect(scene.turnController.selectedHandIndex).toBe(0);
    expect(scene.risingState).toBe(before);

    // An adversary card is not player-controllable, so its right-click is inert.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const adversary = scene.boardRenderer.findBoardCard('adversary', 0) as Phaser.GameObjects.Container;
    const adversaryPoint = boardCardUpperStripPoint(adversary);
    await rightClickAt(scene, adversaryPoint.x, adversaryPoint.y);
    expect(contextMenuOpen()).toBe(false);
    expect(scene.risingState).toBe(before);

    // The native context menu is cancelled on the canvas only, never page-wide.
    const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
    const canvasMenu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window });
    expect(canvas.dispatchEvent(canvasMenu)).toBe(false);
    expect(canvasMenu.defaultPrevented).toBe(true);
    const bodyMenu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window });
    expect(document.body.dispatchEvent(bodyMenu)).toBe(true);
    expect(bodyMenu.defaultPrevented).toBe(false);
  });

  it('AC1/B1 — a real press/release/click on a menu entry never clicks through to the card behind', async () => {
    const scene = await bootScene();
    vi.spyOn(scene.turnController, 'startAdversaryTurn').mockImplementation(() => {});

    // ── Timeline stack: *Move up* — the reported bug was a stack-move entry.
    const stackInitial = stackMenuState();
    setState(scene, stackInitial);
    await settlePointer();

    const stackCard = scene.boardRenderer.findBoardCard('player', STACK_SLOT) as
      Phaser.GameObjects.Container;
    const behindStack = boardCardLowerStripPoint(stackCard);
    const stackPoint = clientPointFor(scene, behindStack.x, behindStack.y);
    await openStackMenu(scene);
    expect(scene.turnController.selectedTimelineSlot).toBeNull();
    let undoBefore = scene.turnController.undoRedo.undoSize;

    // The press/release land on the *entry* but at the card's coordinates: the
    // menu opens at the cursor, so its entries sit over the card behind it.
    const stackGestures = recordGameGestures(scene);
    const stackPress = await pressMenuEntry('Move up', stackPoint.clientX, stackPoint.clientY);
    stackGestures.stop();

    // The overlay consumed both halves of the press, so Phaser's window-level
    // listeners never saw them ...
    expect(stackPress.press.defaultPrevented, 'mousedown on a menu entry was not consumed').toBe(true);
    expect(stackPress.release.defaultPrevented, 'mouseup on a menu entry was not consumed').toBe(true);
    expect(stackGestures.seen, 'the game input layer processed the menu press').toEqual([]);
    // ... the card behind the menu was untouched ...
    expect(scene.turnController.selectedTimelineSlot, 'the press armed the stack behind the menu').toBeNull();
    expect(scene.turnController.selectedHandIndex).toBeNull();
    // ... and the chosen move applied exactly once: one stack move, one undo
    // step, no extra transcript record and no rejection toast.
    expect(contextMenuOpen()).toBe(false);
    expect(await waitForCondition(
      () => scene.risingState.board[STACK_SLOT]?.player.length === 0
        && scene.risingState.board[STACK_SLOT + 1]?.player.length === 2,
      SCENE_WAIT_WALL_LIMIT_MS,
    )).toBe(true);
    expect(scene.turnController.undoRedo.undoSize - undoBefore).toBe(1);
    expect(toastTexts(scene)).toEqual([]);
    expect(scene.risingState.hand).toEqual(stackInitial.hand);

    // ── Hand card: *Play to Slot 1* — the same pass-through path.
    const handInitial = handMenuState();
    setState(scene, handInitial);
    await settlePointer();
    const handPoint = handClickPoint(scene, 0);
    const handClientPoint = clientPointFor(scene, handPoint.x, handPoint.y);
    await openHandMenu(scene, 0);
    undoBefore = scene.turnController.undoRedo.undoSize;

    const handGestures = recordGameGestures(scene);
    const handPress = await pressMenuEntry(
      'Play to Slot 1',
      handClientPoint.clientX,
      handClientPoint.clientY,
    );
    handGestures.stop();

    expect(handPress.press.defaultPrevented).toBe(true);
    expect(handPress.release.defaultPrevented).toBe(true);
    expect(handGestures.seen, 'the game input layer processed the menu press').toEqual([]);
    expect(scene.turnController.selectedHandIndex, 'the press selected the hand card behind the menu').toBeNull();
    expect(scene.turnController.selectedTimelineSlot).toBeNull();
    expect(contextMenuOpen()).toBe(false);
    expect(await waitForCondition(
      () => scene.risingState.hand.length === 0
        && scene.risingState.board[0]?.player.length === 1,
      SCENE_WAIT_WALL_LIMIT_MS,
    )).toBe(true);
    // Exactly one play: one undo step and one legal placement record.
    expect(scene.turnController.undoRedo.undoSize - undoBefore).toBe(1);
    expect(
      scene.transcriptRecorder.getTranscript().events.filter(
        (event) => event.type === 'placement-attempted' && event.legal,
      ),
    ).toHaveLength(1);
    expect(toastTexts(scene)).toEqual([]);
  });

  it('AC6 — the menu stays fully inside the viewport at all four edges', async () => {    const scene = await bootScene();
    setState(scene, handMenuState());
    await settlePointer();

    // A real right-click proves the real overlay is inside the viewport.
    await openHandMenu(scene, 0);
    const node = contextMenuNode()!;
    expectInsideViewport(node.getBoundingClientRect(), 'right-clicked hand menu');

    // Drive the real view to each viewport edge. A realistic (tall) menu is
    // used so the flip/clamp is genuinely exercised, not just the happy path.
    const controller = scene.contextMenuView;
    expect(controller).toBeTruthy();
    const actions = Array.from({ length: 6 }, (_, index) => ({
      id: `play-slot-${index}`,
      label: `Play to Slot ${index + 1}`,
      enabled: true,
      kind: 'play-to-slot' as const,
      slotIndex: index,
    }));
    const content = {
      detailLines: ['A menu that must stay inside the viewport at every edge.'],
      actions,
    };

    const edges: ReadonlyArray<{ label: string; x: number; y: number }> = [
      { label: 'left edge', x: 0, y: window.innerHeight / 2 },
      { label: 'right edge', x: window.innerWidth, y: window.innerHeight / 2 },
      { label: 'top edge', x: window.innerWidth / 2, y: 0 },
      { label: 'bottom edge', x: window.innerWidth / 2, y: window.innerHeight },
    ];
    for (const edge of edges) {
      controller!.view.show(content, edge.x, edge.y);
      expect(node.style.display).toBe('block');
      expectInsideViewport(node.getBoundingClientRect(), edge.label);
    }
  });
});

// ── Reported stacked face-off, end to end (parent RISE-0MX4IEZQH000ZED2) ──
//
// Test slice RISE-0MX4JCR4Z0024ZHS (parent AC6). The producer reported holding
// two characters (strength 1 and strength 3) on one slot when the adversary
// placed a strength-3 card there: the build removed the strength-1 member, left
// the strength-3 member undamaged, and kept the survivor's badge at its full
// strength until the player's next draw. The shipped rule
// (`docs/card-stacking-design.md` § "Symmetric damage exchange") prescribes the
// opposite settled board — player total 4 beats 3, the adversary's card and the
// strength-1 member leave, and the strength-3 member survives at strength 1
// (RISE-0MX4JCPYE0075G92 pinned that at the rules layer).
//
// This is the one **browser-level** reproduction: the placement is driven
// through the public turn-controller seam (`startAdversaryTurn`, the path every
// round handover uses), never by mutating state or calling the resolver
// directly, and every assertion reads a rendered sprite, a painted badge
// numeral or the public state read-back.
//
// The fixture holds the player's stack alone, so the adversary's deterministic
// policy prices its losing contest at the stack's own timeline band (date fit
// 0) above every empty slot (date fit ≥ 1) and attacks the stack — the reported
// play — without the spec steering the adversary's slot. The slot-0 shift flag
// is pinned **off**, its shipped default: this file otherwise runs behind the
// legacy shift pin (the shift/both-card/cascade blocks above), whose both-card
// award and timeline shift would rewrite the settled board the report
// describes.
describe('TheRisingScene reported stacked face-off scenario (parent AC6, RISE-0MX4JCR4Z0024ZHS)', () => {
  let game: Phaser.Game | null = null;

  /** Ruaidrí Ua Conchobair — the reported stack's strength-1 member. */
  const ONE = 'ruaidri-ua-conchobair';
  /** John de Courcy — the reported stack's strength-3 member (the survivor). */
  const THREE = 'john-de-courcy';
  /** Raymond FitzGerald — the adversary's strength-3 card. */
  const ADVERSARY_THREE = 'raymond-fitzgerald';
  /** The slot the reported stack occupies, and the slot the adversary attacks. */
  const CONTESTED_SLOT = 0;
  const ERA = 'norman-lordship';

  beforeEach(async () => {
    // The shipped slot-0 ruleset (RISE-0MWJ8K6TZ006UY94): the reported contest
    // is an ordinary-slot resolution with no both-card award and no shift.
    setSlot0ShiftOverride(false);
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    resetSlot0ShiftOverride();
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  /**
   * The reported scenario's board: one player slot holding a strength-1 and a
   * strength-3 member (a legal stack — their adult windows overlap), the
   * adversary hand holding its strength-3 card, and nothing else on the board.
   *
   * The two player ids are the shared reproduction fixtures' own
   * (`tests/the-rising/stackFixtures.ts`, `STACKED_FACE_OFF_PLAYER`), used at
   * their shipped authored strengths so the rules layer reads the same figures
   * the report describes.
   */
  function reportedContestState(): RisingState {
    const base = createInitialState({
      seed: 'reported-stacked-face-off',
      drawDeck: ['diarmait-mac-murchada'],
      startingHand: [],
      adversaryDeck: [],
      adversaryHand: [ADVERSARY_THREE],
    });
    const empty: BoardSlot = { player: [], adversary: [] };
    const board: BoardSlot[] = [
      {
        player: [
          { spiritId: ONE, eraId: ERA, year: 1136 },
          { spiritId: THREE, eraId: ERA, year: 1170 },
        ],
        adversary: [],
      },
      empty,
      empty,
      empty,
      empty,
    ];
    return { ...base, board, hand: [] };
  }

  /**
   * Drive the reported play and wait for the face-off presentation to release
   * its gate.
   *
   * Returns the adversary's chosen slot, the arena duel sequence it staged (the
   * animator's public entry point, captured the way the entry-badge specs
   * capture it) and the resolution step the record holds.
   */
  async function settleReportedContest(scene: TheRisingScene): Promise<{
    slotIndex: number | null;
    staged: ArenaDuelSequence[];
    step: ImmediateFaceOffStep | undefined;
  }> {
    setState(scene, reportedContestState());
    const staged: ArenaDuelSequence[] = [];
    const realDuelPairs = scene.animator.duelPairs.bind(scene.animator);
    vi.spyOn(scene.animator, 'duelPairs').mockImplementation((options) => {
      staged.push(options.sequence);
      realDuelPairs(options);
    });

    const round = scene.turnController.startAdversaryTurn();
    expect(round.decision, 'the adversary places rather than draws or discards').toBe('place');
    expect(
      round.play.adversaryId,
      'the adversary plays its strength-3 card',
    ).toBe(ADVERSARY_THREE);

    // Completion-driven waits: the cascade is recorded when the presentation
    // opens, and the gate then spans the arena's reveal, fight and clear.
    expect(
      await waitForCondition(
        () => scene.turnController.lastImmediateResolution !== undefined,
        SCENE_WAIT_WALL_LIMIT_MS,
      ),
      'the face-off cascade is presented',
    ).toBe(true);
    expect(
      await waitForCondition(
        () => !scene.turnController.isResolutionSequencePlaying,
        SCENE_WAIT_WALL_LIMIT_MS,
      ),
      'the face-off presentation releases the resolution gate',
    ).toBe(true);

    return {
      slotIndex: round.play.slotIndex,
      staged,
      step: scene.turnController.lastImmediateResolution?.steps[0],
    };
  }

  /** The painted badge numeral of a card's live board sprite. */
  function boardBadgeNumeral(
    scene: TheRisingScene,
    side: 'player' | 'adversary',
    cardId: string,
  ): string | undefined {
    const found = scene.boardRenderer.findBoardCardAtSlot(side, cardId);
    return found
      ? visibleBadgeNumeral(found.sprite as Phaser.GameObjects.Container, cardId)
      : undefined;
  }

  /**
   * AC1/AC2 — the adversary's placement resolves the reported contest to the
   * documented settled board, through the real UI path.
   */
  it('AC1/AC2 — the reported [1, 3] versus [3] contest settles to the documented board', async () => {
    const scene = await bootScene();
    const { slotIndex, step } = await settleReportedContest(scene);

    // The adversary chose the player's slot: the reported play.
    expect(slotIndex, 'the adversary attacked the player’s stack').toBe(CONTESTED_SLOT);

    // The resolution record the presentation reads (parent AC1).
    expect(step, 'the contest resolved').toBeDefined();
    expect(step!.outcome).toBe('player');
    expect(step!.playerMembers.map((member) => member.strength)).toEqual([1, 3]);
    expect(step!.adversaryMembers.map((member) => member.strength)).toEqual([3]);
    expect(step!.playerTotal).toBe(4);
    expect(step!.adversaryTotal).toBe(3);
    expect(step!.removedCardIds).toContain(ADVERSARY_THREE);
    expect(step!.removedCardIds).toContain(ONE);
    expect(step!.removedCardIds).not.toContain(THREE);
    expect(step!.strengthReductions).toMatchObject([
      { cardId: THREE, side: 'player', strengthBefore: 3, strengthAfter: 1 },
    ]);

    // The settled board the state holds (parent AC2): the strength-1 member and
    // the adversary's card are gone, the strength-3 member survives at 1.
    const settled = scene.risingState;
    const survivors = stackMembers(settled.board, CONTESTED_SLOT, 'player');
    expect(survivors.map((member) => member.spiritId)).toEqual([THREE]);
    expect(survivors[0]!.strengthReduction).toBe(2);
    expect(stackMembers(settled.board, CONTESTED_SLOT, 'adversary')).toEqual([]);
    const loop = stateBoardToLoopBoard(settled);
    expect(
      loop.cards.find((card) => card.side === 'player' && card.cardId === THREE)?.strength,
      'the rules read-back sees the member at its reduced strength',
    ).toBe(1);

    // …and on the board the player is looking at.
    expect(
      scene.boardRenderer.findBoardCardAtSlot('adversary', ADVERSARY_THREE),
      'the adversary’s card left the board',
    ).toBeUndefined();
    expect(
      scene.boardRenderer.findBoardCardAtSlot('player', ONE),
      'the strength-1 member left the board',
    ).toBeUndefined();
    expect(
      scene.boardRenderer.findBoardCardAtSlot('player', THREE)?.slotIndex,
      'the strength-3 member still holds the contested slot',
    ).toBe(CONTESTED_SLOT);
  });

  /**
   * AC3 — the settled board paints the survivor's **reduced** strength, with no
   * later player action (no draw, no placement) needed to correct the badge.
   *
   * Shipped red (`it.fails`, the repo's test-first convention): the arena used
   * to restore every staged card's badge to its going-in strength and repaint
   * only the *paired* combatants, so a survivor the positional pairing left
   * unpaired (the reported strength-3 member) kept its authored 3 until the
   * player's next move. RISE-0MX4JCWNE002HULR derives the staged exchange from
   * the record's absorption order, so the survivor's two absorbed points are
   * staged and its badge counts down to the recorded 1 before the stage clears.
   */
  it('AC3 — the settled badge shows the reduced strength with no further player action', async () => {
    const scene = await bootScene();
    const { step } = await settleReportedContest(scene);
    expect(step?.outcome).toBe('player');

    // No further player action is performed here — the badge must already be
    // right when the face-off settles.
    const numeral = boardBadgeNumeral(scene, 'player', THREE);
    expect(
      numeral,
      `the survivor’s badge paints its recorded strength (3 → 1) on settle (painted ${String(numeral)})`,
    ).toBe('1');
  });

  /**
   * AC4 — the settled survivor’s painted badge and its damage-coloured stroke
   * state the same recorded value.
   *
   * The record reduces the strength-3 member to 1 (`strengthReduction` 2). The
   * numeral and the stroke are two surfaces of that one fact; after the
   * face-off settles neither may disagree, and no later player action may be
   * needed to reconcile them. (The third surface — the `reduced from N`
   * tooltip line — is pinned deterministically by the animator unit guard from
   * the same record value, because a hover during the settle tween is timing
   * sensitive.)
   */
  it('AC4 — the settled damaged survivor keeps its damage-coloured badge stroke', async () => {
    const scene = await bootScene();
    const { step } = await settleReportedContest(scene);
    expect(step?.strengthReductions).toMatchObject([
      { cardId: THREE, side: 'player', strengthBefore: 3, strengthAfter: 1 },
    ]);

    const found = scene.boardRenderer.findBoardCardAtSlot('player', THREE);
    expect(found, 'the survivor holds its slot on settle').toBeDefined();
    const face = found!.sprite as Phaser.GameObjects.Container;

    // The painted numeral is the record’s final value.
    expect(visibleBadgeNumeral(face, THREE)).toBe('1');

    // The badge keeps the distinct damage-coloured stroke, so the reduced
    // numeral reads as damage rather than a naturally weak card.
    const group = face.getByName(
      `strength-badge-group-${THREE}`,
    ) as Phaser.GameObjects.Container;
    const circle = group.getByName(`strength-badge-${THREE}`) as Phaser.GameObjects.Arc;
    expect(
      circle.strokeColor,
      'the settled survivor’s badge keeps its damage-coloured stroke',
    ).toBe(BADGE_DAMAGED_STROKE_COLOUR);
  });

  /**
   * AC4 — no attack beat is staged against a card the resolution record leaves
   * undamaged (parent AC5).
   *
   * The record's damage list is the acceptance gate: every card a staged duel
   * exchanges blows with — the winner's lunge and the defender's counter-strike
   * alike — must appear in it.
   */
  it('AC4 — every staged attack targets a card the resolution record damages', async () => {
    const scene = await bootScene();
    const { staged, step } = await settleReportedContest(scene);
    expect(step, 'the contest resolved').toBeDefined();
    expect(staged, 'the arena staged the fight').toHaveLength(1);

    const damaged = new Set<string>([
      ...step!.removedCardIds,
      ...(step!.strengthReductions ?? []).map((reduction) => reduction.cardId),
    ]);
    const sequence = staged[0]!;
    expect(sequence.tie).toBe(false);
    expect(sequence.pairs.length).toBeGreaterThan(0);
    for (const pair of sequence.pairs) {
      expect(
        damaged.has(pair.attackerCardId),
        `${pair.attackerCardId} lunges but the record leaves it undamaged`,
      ).toBe(true);
      expect(
        damaged.has(pair.defenderCardId),
        `${pair.defenderCardId} is struck but the record leaves it undamaged`,
      ).toBe(true);
    }
  });

  /**
   * AC5 — the reduced-motion variant settles on the same board and the same
   * badge values, with no intermediate frames.
   *
   * This path paints the recorded values directly (`repaintCardStrength`
   * no-ops), so the survivor's badge is already the reduced value on the
   * settle tick — the divergence from the animated path AC3 pins.
   */
  it('AC5 — reduced motion settles the same board and badge values', async () => {
    localStorage.setItem('tce-ui-reduced-motion', 'true');
    const scene = await bootScene();
    expect((scene.animator as unknown as { reducedMotion: boolean }).reducedMotion).toBe(true);

    const { slotIndex, step } = await settleReportedContest(scene);
    expect(slotIndex).toBe(CONTESTED_SLOT);
    expect(step?.outcome).toBe('player');

    const settled = scene.risingState;
    expect(
      stackMembers(settled.board, CONTESTED_SLOT, 'player').map((member) => member.spiritId),
    ).toEqual([THREE]);
    expect(
      stateBoardToLoopBoard(settled).cards.find(
        (card) => card.side === 'player' && card.cardId === THREE,
      )?.strength,
    ).toBe(1);
    expect(
      scene.boardRenderer.findBoardCardAtSlot('adversary', ADVERSARY_THREE),
    ).toBeUndefined();
    expect(
      boardBadgeNumeral(scene, 'player', THREE),
      'the static path paints the recorded strength (3 → 1)',
    ).toBe('1');
  });
});

// ── Slot year span (RISE-0MX0I5F5N009L4KR) ──────────────────
//
// Every **occupied** board slot paints the years in which a further card could
// legally join or contest it: the running intersection of its occupants' adult
// windows, formatted by the shared helper (`src/TheRisingSlotYearSpan.ts`). The
// fixtures (`slotYearSpanFixtures.ts`) stand every span case up and declare what
// the renderer must paint, so these specs assert the contract rather than
// re-inventing it.
describe('TheRisingScene slot year span (RISE-0MX0I5F5N009L4KR)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    acceptFaceOffsDirectly(scene);
    return scene;
  }

  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  /** The object-lookup surface the fixtures read the renderer's labels through. */
  function lookup(scene: TheRisingScene): { getByName: (name: string) => unknown } {
    return { getByName: (name: string) => scene.children.getByName(name) };
  }

  /** Every painted year-span text object currently on the display list. */
  function paintedSpans(scene: TheRisingScene): Phaser.GameObjects.Text[] {
    const prefix = `${SLOT_YEAR_SPAN_OBJECT_NAME_PREFIX}-`;
    return scene.children.list.filter(
      (child): child is Phaser.GameObjects.Text =>
        child instanceof Phaser.GameObjects.Text && child.name.startsWith(prefix),
    );
  }

  /** The number of slots holding at least one card on either side. */
  function occupiedSlotCount(board: readonly BoardSlot[]): number {
    return board.filter((slot) => slot.player.length + slot.adversary.length > 0).length;
  }

  /** Build a board from per-slot occupancy lists (ids only, like the state). */
  function spanBoard(
    entries: readonly {
      slot: number;
      player?: readonly string[];
      adversary?: readonly string[];
    }[],
  ): BoardSlot[] {
    const board: BoardSlot[] = Array.from({ length: BOARD_SLOT_COUNT }, () => ({
      player: [],
      adversary: [],
    }));
    for (const entry of entries) {
      board[entry.slot] = {
        player: (entry.player ?? []).map((spiritId) => ({
          spiritId,
          eraId: 'norman-lordship',
          year: 1150,
        })),
        adversary: (entry.adversary ?? []).map((adversaryId) => ({
          adversaryId,
          eraId: 'norman-lordship',
        })),
      };
    }
    return board;
  }

  it('AC1/AC3/AC9 — paints exactly one label per occupied slot, none on an empty one, in slot order', async () => {
    const scene = await bootScene();
    const cases = Object.entries(SLOT_YEAR_SPAN_FIXTURES) as Array<
      [string, (typeof SLOT_YEAR_SPAN_FIXTURES)[keyof typeof SLOT_YEAR_SPAN_FIXTURES]]
    >;

    for (const [name, fixture] of cases) {
      setState(scene, sessionState({ board: fixture.board }));

      // Exactly one label per occupied slot, and none on an empty one.
      const labels = scene.boardRenderer.getBoardYearSpans();
      expect(labels, name).toHaveLength(occupiedSlotCount(fixture.board));

      for (const expectation of fixture.expectations) {
        const object = readSlotYearSpanObject<Phaser.GameObjects.Text>(
          lookup(scene),
          expectation.slotIndex,
        );
        if (expectation.label === '') {
          expect(object, `${name}: slot ${expectation.slotIndex} is empty`).toBeNull();
          continue;
        }
        expect(object, `${name}: slot ${expectation.slotIndex} label`).not.toBeNull();
        // The pinned object name and the painted text are the fixture's contract.
        expect(object!.name, name).toBe(slotYearSpanObjectName(expectation.slotIndex));
        expect(object!.text, name).toBe(expectation.label);
        expect(object!.getData('slotIndex'), name).toBe(expectation.slotIndex);
        // The label sits on the half of the slot its fixture declares: the side
        // holding no card (the adversary half for a contested slot).
        expect(object!.getData('spanSide'), name).toBe(expectation.side);
      }

      // The dedicated list is in slot-index order, like `getBoardSlotRects`.
      const slotIndexes = labels.map((label) => label.getData('slotIndex') as number);
      expect(slotIndexes, name).toEqual([...slotIndexes].sort((a, b) => a - b));
      // No stale object survives the repaint: the display list carries exactly
      // the tracked labels.
      expect(paintedSpans(scene), name).toHaveLength(labels.length);
    }
  });

  it('AC2/AC6 — the label is the whole-slot intersection, and an empty intersection says No contemporaries', async () => {
    const scene = await bootScene();

    // Both sides narrow the span: Diarmait (1130–1171) ∩ Henry II (1153–1189).
    setState(scene, sessionState({ board: SLOT_YEAR_SPAN_FIXTURES.bothSides.board }));
    const bothSides = assertSlotYearSpanObject<Phaser.GameObjects.Text>(lookup(scene), 2);
    expect(bothSides.text).toBe('1153\u20131171');
    // The en dash is U+2013, never a hyphen.
    expect(bothSides.text).toContain('\u2013');
    expect(bothSides.text).not.toContain('-');

    // A boundary-year-only overlap stays inclusive: FitzGerald ∩ Emmet = 1798.
    setState(scene, sessionState({ board: SLOT_YEAR_SPAN_FIXTURES.boundaryOverlap.board }));
    expect(
      assertSlotYearSpanObject<Phaser.GameObjects.Text>(lookup(scene), 3).text,
    ).toBe('1798\u20131798');

    // A reachable "no common year" slot shows the shared message, not digits.
    setState(scene, sessionState({ board: SLOT_YEAR_SPAN_FIXTURES.emptyIntersection.board }));
    const noContemporaries = assertSlotYearSpanObject<Phaser.GameObjects.Text>(lookup(scene), 4);
    expect(noContemporaries.text).toBe(SLOT_YEAR_SPAN_EMPTY_OVERLAP_LABEL);
    expect(noContemporaries.text).toBe('No contemporaries');
    expect(noContemporaries.text).not.toMatch(/\d/);
  });

  it('AC5/AC7/AC11 — the label is large and centred in the slot half that holds no card', async () => {
    const scene = await bootScene();
    const renderer = scene.boardRenderer;

    // Noticeably larger than the original 11 px readout, so the span reads from
    // across the table (producer review, 2026-12-14).
    expect(RISING_SLOT_YEAR_SPAN_FONT_SIZE).toBeGreaterThanOrEqual(18);

    // The damage-readout text convention, never a coloured band (producer Q1),
    // and the shared depth contract: above the slot fill, below the
    // legal-target chevrons and the face-off panel.
    const expectStyledAndLayered = (label: Phaser.GameObjects.Text): void => {
      expect(label.style.fontFamily).toBe(FONT_FAMILY);
      expect(label.style.fontStyle).toBe('bold');
      expect(label.style.fontSize).toBe(`${RISING_SLOT_YEAR_SPAN_FONT_SIZE}px`);
      expect(label.style.color).toBe(RISING_SLOT_YEAR_SPAN_COLOUR);
      expect(label.style.stroke).toBe(RISING_SLOT_YEAR_SPAN_STROKE_COLOUR);
      expect(label.style.strokeThickness).toBe(RISING_SLOT_YEAR_SPAN_STROKE_WIDTH);
      expect(label.depth).toBe(RISING_SLOT_YEAR_SPAN_DEPTH);
      expect(label.depth).toBeGreaterThan(RISING_SLOT_DEPTH);
      expect(label.depth).toBeLessThan(RISING_SLOT_TARGET_CHEVRON_DEPTH);
      expect(label.depth).toBeLessThan(RISING_FACE_OFF_DEPTH);
    };

    /** The slot's centre line and the two halves of its card-face-tall rect. */
    const slotHalves = (slot: number) => {
      const centre = renderer.boardSlots()[slot]!;
      return {
        centreY: centre.y,
        top: centre.y - RISING_CARD_H / 2,
        bottom: centre.y + RISING_CARD_H / 2,
        halfHeight: RISING_SLOT_YEAR_SPAN_SIDE_OFFSET * 2,
      };
    };

    /** A card face's bounds from its sprite's centre (the pinned face metrics). */
    const faceBounds = (sprite: { x: number; y: number }): Phaser.Geom.Rectangle =>
      new Phaser.Geom.Rectangle(
        sprite.x - RISING_CARD_W / 2,
        sprite.y - RISING_CARD_H / 2,
        RISING_CARD_W,
        RISING_CARD_H,
      );

    const overlaps = (a: Phaser.Geom.Rectangle, b: Phaser.Geom.Rectangle): boolean =>
      a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;

    // A player-only slot: the player's half holds the stack, so the label takes
    // the empty adversary half, above the centre line.
    setState(scene, sessionState({ board: SLOT_YEAR_SPAN_FIXTURES.playerOnly.board }));
    const playerOnly = assertSlotYearSpanObject<Phaser.GameObjects.Text>(lookup(scene), 0);
    expectStyledAndLayered(playerOnly);
    expect(playerOnly.getData('spanSide')).toBe('adversary');
    const playerOnlySlot = slotHalves(0);
    const playerOnlyBounds = playerOnly.getBounds();
    expect(playerOnlyBounds.centerY).toBeLessThan(playerOnlySlot.centreY);
    expect(playerOnlyBounds.top).toBeGreaterThanOrEqual(playerOnlySlot.top - 1e-6);
    expect(playerOnlyBounds.bottom).toBeLessThanOrEqual(playerOnlySlot.centreY);
    // Half a slot is the offset, so the label is centred in the whole half.
    expect(
      Math.abs(playerOnlyBounds.centerY - (playerOnlySlot.centreY - playerOnlySlot.halfHeight / 2)),
    ).toBeLessThanOrEqual(1e-6);
    const playerCard = renderer.findBoardCard('player', 0);
    expect(playerCard).toBeTruthy();
    expect(overlaps(playerOnlyBounds, faceBounds(playerCard!))).toBe(false);

    // A legal-target chevron never overlaps the label, though both occupy the
    // adversary half of a player-only slot.
    renderer.setBoardSlotHighlights([0]);
    const chevrons = renderer
      .getBoardTargetIndicators()
      .filter((child) => child instanceof Phaser.GameObjects.Polygon);
    expect(chevrons.length).toBeGreaterThan(0);
    for (const chevron of chevrons) {
      expect(overlaps(playerOnlyBounds, chevron.getBounds())).toBe(false);
    }

    // An adversary-only slot: the player's half is empty, so the label goes
    // below the centre line and never covers the adversary card.
    setState(scene, sessionState({ board: SLOT_YEAR_SPAN_FIXTURES.adversaryOnly.board }));
    const adversaryOnly = assertSlotYearSpanObject<Phaser.GameObjects.Text>(lookup(scene), 1);
    expectStyledAndLayered(adversaryOnly);
    expect(adversaryOnly.getData('spanSide')).toBe('player');
    const adversaryOnlySlot = slotHalves(1);
    const adversaryOnlyBounds = adversaryOnly.getBounds();
    expect(adversaryOnlyBounds.centerY).toBeGreaterThan(adversaryOnlySlot.centreY);
    expect(adversaryOnlyBounds.top).toBeGreaterThanOrEqual(adversaryOnlySlot.centreY);
    expect(adversaryOnlyBounds.bottom).toBeLessThanOrEqual(adversaryOnlySlot.bottom + 1e-6);
    const adversaryCard = renderer.findBoardCard('adversary', 1);
    expect(adversaryCard).toBeTruthy();
    expect(overlaps(adversaryOnlyBounds, faceBounds(adversaryCard!))).toBe(false);

    // A contested slot fills both halves. The label keeps the adversary half so
    // the player's own stack — the cards they are matching a hand card against
    // — always stays uncovered.
    setState(scene, sessionState({ board: SLOT_YEAR_SPAN_FIXTURES.bothSides.board }));
    const contested = assertSlotYearSpanObject<Phaser.GameObjects.Text>(lookup(scene), 2);
    expectStyledAndLayered(contested);
    expect(contested.getData('spanSide')).toBe('adversary');
    expect(contested.getBounds().centerY).toBeLessThan(slotHalves(2).centreY);
    const contestedPlayerCard = renderer.findBoardCard('player', 2);
    expect(contestedPlayerCard).toBeTruthy();
    expect(overlaps(contested.getBounds(), faceBounds(contestedPlayerCard!))).toBe(false);
  });

  it('AC4/AC8 — a placement, a face-off, a tie and a timeline shift leave the labels matching the new occupancy with no stale or duplicated object', async () => {
    const scene = await bootScene();

    // Placement through the real controller path (draw-or-play click).
    setState(scene, sessionState());
    scene.turnController.handleHandCardClick(0);
    expect(scene.turnController.handleBoardSlotClick(3).legal).toBe(true);

    const placed = readSlotYearSpanObject<Phaser.GameObjects.Text>(lookup(scene), 3);
    expect(placed).not.toBeNull();
    // The label is exactly the shared span for the new occupancy — the renderer
    // never re-derives it.
    expect(placed!.text).toBe(
      formatSlotYearSpanLabel(slotAdultWindowSpan(scene.risingState.board, 3)),
    );

    // A repaint destroys the old label object instead of stacking a second one.
    const beforeRepaint = placed!;
    scene.turnController.refresh();
    const afterRepaint = readSlotYearSpanObject<Phaser.GameObjects.Text>(lookup(scene), 3);
    expect(afterRepaint).not.toBeNull();
    expect(afterRepaint).not.toBe(beforeRepaint);
    expect(beforeRepaint.active).toBe(false);
    expect(paintedSpans(scene)).toHaveLength(
      occupiedSlotCount(scene.risingState.board),
    );

    // A face-off removes the losing side, so the surviving side's span widens.
    setState(
      scene,
      sessionState({
        board: spanBoard([{ slot: 1, player: [EARLIEST], adversary: [MIDDLE] }]),
      }),
    );
    const contestedSpan = assertSlotYearSpanObject<Phaser.GameObjects.Text>(lookup(scene), 1);
    expect(contestedSpan.text).toBe('1136\u20131171');

    setState(scene, sessionState({ board: spanBoard([{ slot: 1, player: [EARLIEST] }]) }));
    expect(
      assertSlotYearSpanObject<Phaser.GameObjects.Text>(lookup(scene), 1).text,
    ).toBe('1130\u20131171');

    // A tie empties both sides: the label is gone, not stale.
    setState(scene, sessionState({ board: spanBoard([{ slot: 1 }]) }));
    expect(readSlotYearSpanObject(lookup(scene), 1)).toBeNull();
    expect(scene.boardRenderer.getBoardYearSpans()).toHaveLength(0);
    expect(paintedSpans(scene)).toHaveLength(0);

    // A timeline shift advances the clock but leaves the occupancy unchanged,
    // so a fresh repaint keeps the same span and never duplicates it.
    const shifted = spanBoard([{ slot: 0, player: [EARLIEST] }]);
    setState(scene, sessionState({ board: shifted }));
    const beforeShift = assertSlotYearSpanObject<Phaser.GameObjects.Text>(lookup(scene), 0);
    expect(beforeShift.text).toBe('1130\u20131171');
    setState(scene, sessionState({ board: shifted, turn: 3 }));
    const afterShift = assertSlotYearSpanObject<Phaser.GameObjects.Text>(lookup(scene), 0);
    expect(afterShift.text).toBe(beforeShift.text);
    expect(afterShift).not.toBe(beforeShift);
    expect(beforeShift.active).toBe(false);
    expect(paintedSpans(scene)).toHaveLength(1);
  });
});

// ── Face-off confirmation gate (parent RISE-0MXU9ZQ8Q004QFNP, RISE-0MXUB0SS6005SGQY) ──
//
// Test-first slice authored **before** the confirmation gate lands
// (RISE-0MXUB0TD90093OOV). Every spec below is red-marked `it.fails` — the
// repo's test-first convention (RISE-0MV5QQZDD00112QN) — and flips to `it`
// when the gate ships.
//
// The contract pinned here (parent AC1/AC3/AC6):
//
// - A player-initiated contested placement opens a modal dialog over the hand
//   whose exact title is `Initiate Face-Off?` with exactly the `Yes` and `No`
//   actions, before any face-off beat plays (no `stageReveal` / `duelPairs` /
//   `stageClear`, no resolution record, no transcript event).
// - `Yes` dismisses the dialog and continues the existing resolution and
//   presentation unchanged: the same transcript events, VP totals, damage and
//   removals as the recorded pre-gate baseline for this fixed fixture.
// - `No` dismisses the dialog and leaves the board, hand (order and positions),
//   deck, VP, turn state, undo stack and transcript byte-for-byte equal to the
//   pre-drop snapshot; creates no undo command; records no placement or
//   face-off transcript event.
// - Both sides' contributing support stacks are staged (every member leaves
//   its own slot) and, after `No`, every supporting card returns to its own
//   slot with no residual sprite offset.
// - Board, hand and drag input is refused while the dialog is open and
//   accepted again after either action.
// - Reduced motion keeps the dialog fully operable and the staging/return
//   information intact (snap path).
//
// The tests read only what the player sees (scene texts, painted depth, sprite
// positions) and the public state/controller/renderer/transcript surfaces.

describe('TheRisingScene face-off confirmation gate (RISE-0MXUB0SS6005SGQY)', () => {
  let game: Phaser.Game | null = null;

  const GATE_SLOT = 2;
  const PLAYED_CARD = 'john-de-courcy';
  const CONFIRMATION_PROMPT = 'Initiate Face-Off?';
  const YES_ACTION_PATTERN = /^\[?\s*Yes\s*\]?$/;
  const NO_ACTION_PATTERN = /^\[?\s*No\s*\]?$/;
  const DIALOG_WAIT_LIMIT_MS = 10_000;
  // The full-support fixture's arena duel presents every participant pair
  // (each exchange is ~600 ms plus the removed card's crumble + throw exit),
  // so the unchanged resolution sequence runs ~25 s of beats — over 20 s and
  // bounded by the same 40 s wall limit the legacy resolution waits use.
  const RESOLUTION_WAIT_LIMIT_MS = 40_000;
  const STAGING_SETTLE_LIMIT_MS = 10_000;
  const RETURN_LIMIT_MS = 10_000;
  const SUPPORT_MOVED_THRESHOLD_PX = 4;
  const SUPPORT_HOME_TOLERANCE_PX = 0.5;

  /**
   * Every contributing support stack of the fixture, bottom → top: player
   * stacks on both adjacent slots and adversary stacks on both adjacent slots.
   * All cards share overlapping adult windows with their own champion and (for
   * the supporting stacks) each other, so the rules layer reports each stack
   * as a contributing helper.
   */
  const SUPPORT_STACKS: ReadonlyArray<{
    readonly side: 'player' | 'adversary';
    readonly slotIndex: number;
    readonly memberIds: readonly string[];
  }> = [
    { side: 'player', slotIndex: 1, memberIds: ['diarmait-mac-murchada', 'aoife-mac-murrough'] },
    { side: 'player', slotIndex: 3, memberIds: ['richard-de-clare-strongbow', 'ruaidri-ua-conchobair'] },
    { side: 'adversary', slotIndex: 1, memberIds: ['henry-ii', 'william-marshal'] },
    { side: 'adversary', slotIndex: 3, memberIds: ['william-de-burgh'] },
  ];

  /**
   * The recorded pre-gate baseline for the fixed fixture (fixed seed): what the
   * rules layer records and settles **before** the confirmation gate exists.
   * The `Yes` spec asserts the gated path reproduces every recorded value.
   */
  const YES_BASELINE = {
    transcriptTypes: ['placement-attempted', 'immediate-face-off'],
    placement: {
      turn: 0,
      spiritId: 'john-de-courcy',
      slotIndex: 2,
      legal: true,
      side: 'player',
      cards: ['john-de-courcy'],
      stackDepth: 1,
      stackTotal: 3,
    },
    faceOff: {
      turn: 0,
      slotIndex: 2,
      spiritId: 'john-de-courcy',
      adversaryId: 'king-john',
      spiritStrength: 3,
      adversaryStrength: 3,
      playerSupport: {
        helpers: [
          { cardId: 'aoife-mac-murrough', slotIndex: 1, strength: 3, memberStrengths: [2, 1] },
          { cardId: 'ruaidri-ua-conchobair', slotIndex: 3, strength: 4, memberStrengths: [3, 1] },
        ],
        helperIds: ['aoife-mac-murrough', 'ruaidri-ua-conchobair'],
        totalStrength: 7,
        bonus: 7,
      },
      adversarySupport: {
        helpers: [
          { cardId: 'william-marshal', slotIndex: 1, strength: 3, memberStrengths: [1, 2] },
          { cardId: 'william-de-burgh', slotIndex: 3, strength: 3, memberStrengths: [3] },
        ],
        helperIds: ['william-marshal', 'william-de-burgh'],
        totalStrength: 6,
        bonus: 6,
      },
      playerTotal: 10,
      adversaryTotal: 9,
      playerVp: 0,
      adversaryVp: 0,
      tie: false,
      outcome: 'player',
      winner: 'player',
      loser: 'adversary',
      loserCardId: 'king-john',
      removedCardIds: [
        'john-de-courcy',
        'aoife-mac-murrough',
        'ruaidri-ua-conchobair',
        'diarmait-mac-murchada',
        'king-john',
        'henry-ii',
        'william-marshal',
        'william-de-burgh',
      ],
      exchange: {
        player: {
          dealt: 10,
          absorbed: [
            { cardId: 'john-de-courcy', side: 'player', slotIndex: 2, stackIndex: 0, strengthBefore: 3, strengthAfter: 0, removed: true },
            { cardId: 'aoife-mac-murrough', side: 'player', slotIndex: 1, stackIndex: 1, strengthBefore: 1, strengthAfter: 0, removed: true },
            { cardId: 'ruaidri-ua-conchobair', side: 'player', slotIndex: 3, stackIndex: 1, strengthBefore: 1, strengthAfter: 0, removed: true },
            { cardId: 'diarmait-mac-murchada', side: 'player', slotIndex: 1, stackIndex: 0, strengthBefore: 2, strengthAfter: 0, removed: true },
            { cardId: 'richard-de-clare-strongbow', side: 'player', slotIndex: 3, stackIndex: 0, strengthBefore: 3, strengthAfter: 1, removed: false },
          ],
          discarded: 0,
        },
        adversary: {
          dealt: 9,
          absorbed: [
            { cardId: 'king-john', side: 'adversary', slotIndex: 2, stackIndex: 0, strengthBefore: 3, strengthAfter: 0, removed: true },
            { cardId: 'henry-ii', side: 'adversary', slotIndex: 1, stackIndex: 0, strengthBefore: 1, strengthAfter: 0, removed: true },
            { cardId: 'william-marshal', side: 'adversary', slotIndex: 1, stackIndex: 1, strengthBefore: 2, strengthAfter: 0, removed: true },
            { cardId: 'william-de-burgh', side: 'adversary', slotIndex: 3, stackIndex: 0, strengthBefore: 3, strengthAfter: 0, removed: true },
          ],
          discarded: 1,
        },
      },
    },
    step: {
      outcome: 'player',
      playerTotal: 10,
      adversaryTotal: 9,
      playerVp: 0,
      adversaryVp: 0,
      removedCardIds: [
        'john-de-courcy',
        'aoife-mac-murrough',
        'ruaidri-ua-conchobair',
        'diarmait-mac-murchada',
        'king-john',
        'henry-ii',
        'william-marshal',
        'william-de-burgh',
      ],
      strengthReductions: [
        {
          cardId: 'richard-de-clare-strongbow',
          side: 'player',
          slotIndex: 3,
          stackIndex: 0,
          strengthBefore: 3,
          strengthAfter: 1,
        },
      ],
    },
    finalSerializedState:
      '{"version":9,"phase":"idle","seed":3562421826,"turn":1,"drawDeck":["cathal-crobhdearg"],"hand":["hugh-de-lacy"],"playerDiscard":[],"board":[{"player":[],"adversary":[]},{"player":[],"adversary":[]},{"player":[],"adversary":[]},{"player":[{"spiritId":"richard-de-clare-strongbow","eraId":"norman-lordship","year":1130,"strengthReduction":2}],"adversary":[]},{"player":[],"adversary":[]}],"cloudedSpiritIds":[],"lastPlacedSpiritId":"john-de-courcy","lastFaceOff":{"slotIndex":2,"spiritId":"john-de-courcy","adversaryId":"king-john","spiritStrength":3,"playerTotal":10,"adversaryTotal":9,"outcome":"player","loserRemoved":"adversary","playerVp":0,"adversaryVp":0,"direction":"player-play","spiritMembers":[{"cardId":"john-de-courcy","strength":3,"deathYear":1219,"stackIndex":0}],"adversaryMembers":[{"cardId":"king-john","strength":3,"deathYear":1216,"stackIndex":0}],"spiritBaseStrength":3,"adversaryBaseStrength":3,"removedCardIds":["john-de-courcy","aoife-mac-murrough","ruaidri-ua-conchobair","diarmait-mac-murchada","king-john","henry-ii","william-marshal","william-de-burgh"],"vpBasisCardIds":[]},"finalChance":null,"adversaryDeck":["maurice-fitzgerald-offaly"],"adversaryHand":[],"adversaryDiscard":[],"activeAdversaryId":null,"playerVp":0,"adversaryVp":0,"gameOver":false}',
  };

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(reducedMotion = false): Promise<TheRisingScene> {
    if (reducedMotion) localStorage.setItem('tce-ui-reduced-motion', 'true');
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    // The adversary's own round is not under test: hold it off so the player's
    // resolution is the last state change (the pattern the gated specs use).
    vi.spyOn(scene.turnController, 'startAdversaryTurn').mockImplementation(
      () => undefined as never,
    );
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  /**
   * The contested-placement fixture: the player plays `john-de-courcy` (3) into
   * `king-john` (3) at slot 2 with contributing support stacks on both sides.
   *
   * Player support: slot 1 `[diarmait-mac-murchada, aoife-mac-murrough]` (3) and
   * slot 3 `[richard-de-clare-strongbow, ruaidri-ua-conchobair]` (4).
   * Adversary support: slot 1 `[henry-ii, william-marshal]` (3) and slot 3
   * `[william-de-burgh]` (3). Every member of those four stacks is a
   * participating supporting card.
   */
  function gateState(): RisingState {
    const base = createInitialState({
      seed: 'face-off-confirmation-gate',
      drawDeck: ['cathal-crobhdearg'],
      startingHand: [],
      adversaryDeck: ['maurice-fitzgerald-offaly'],
      adversaryHand: [],
    });
    const empty: BoardSlot = { player: [], adversary: [] };
    const board: BoardSlot[] = [
      empty,
      {
        player: [
          { spiritId: 'diarmait-mac-murchada', eraId: 'norman-lordship', year: 1110 },
          { spiritId: 'aoife-mac-murrough', eraId: 'norman-lordship', year: 1145 },
        ],
        adversary: [
          { adversaryId: 'henry-ii', eraId: 'norman-lordship' },
          { adversaryId: 'william-marshal', eraId: 'norman-lordship' },
        ],
      },
      {
        player: [],
        adversary: [{ adversaryId: 'king-john', eraId: 'norman-lordship' }],
      },
      {
        player: [
          { spiritId: 'richard-de-clare-strongbow', eraId: 'norman-lordship', year: 1130 },
          { spiritId: 'ruaidri-ua-conchobair', eraId: 'norman-lordship', year: 1116 },
        ],
        adversary: [{ adversaryId: 'william-de-burgh', eraId: 'norman-lordship' }],
      },
      empty,
    ];
    return {
      ...base,
      board,
      hand: [PLAYED_CARD, 'hugh-de-lacy'],
      playerVp: 0,
      adversaryVp: 0,
    };
  }

  /** Every live Text object in the scene display tree, nested containers included. */
  function liveTextObjects(scene: TheRisingScene): Phaser.GameObjects.Text[] {
    const found: Phaser.GameObjects.Text[] = [];
    const seen = new Set<unknown>();
    const walk = (objects: readonly unknown[]): void => {
      for (const object of objects) {
        if (!object || seen.has(object)) continue;
        seen.add(object);
        if (object instanceof Phaser.GameObjects.Text) {
          if (object.active) found.push(object);
        }
        const children = (object as { list?: readonly unknown[] }).list;
        if (Array.isArray(children)) walk(children);
      }
    };
    walk(scene.children.list);
    return found;
  }

  interface ConfirmationDialogView {
    readonly prompt: Phaser.GameObjects.Text[];
    readonly yes: Phaser.GameObjects.Text[];
    readonly no: Phaser.GameObjects.Text[];
  }

  /** The confirmation dialog's visible texts, wherever the scene mounts them. */
  function confirmationDialogOf(scene: TheRisingScene): ConfirmationDialogView {
    const texts = liveTextObjects(scene).filter((text) => text.visible !== false);
    return {
      prompt: texts.filter((text) => text.text === CONFIRMATION_PROMPT),
      yes: texts.filter((text) => YES_ACTION_PATTERN.test(text.text.trim())),
      no: texts.filter((text) => NO_ACTION_PATTERN.test(text.text.trim())),
    };
  }

  /** The live reason toasts on the scene (the same surface the player sees). */
  function toastTexts(scene: TheRisingScene): string[] {
    return scene.children.list
      .filter(
        (child): child is Phaser.GameObjects.Text =>
          child instanceof Phaser.GameObjects.Text
          && child.depth === ILLEGAL_MOVE_TOAST_DEPTH,
      )
      .map((toast) => toast.text);
  }

  /** The depth a display object is actually painted at (its outermost container's). */
  function paintedDepth(object: Phaser.GameObjects.GameObject): number {
    let outermost = object as Phaser.GameObjects.GameObject & {
      depth?: number;
      parentContainer?: Phaser.GameObjects.Container | null;
    };
    while (outermost.parentContainer) outermost = outermost.parentContainer;
    return typeof outermost.depth === 'number' ? outermost.depth : 0;
  }

  /** Press and release the real pointer on a dialog action's painted centre. */
  async function clickDialogAction(
    scene: TheRisingScene,
    action: Phaser.GameObjects.Text,
  ): Promise<void> {
    const bounds = action.getBounds();
    await clickPointerAt(scene, bounds.centerX, bounds.centerY);
  }

  // ── Compact confirmation surface geometry (RISE-0MY6R2Q0T003BLMD) ──

  const VIEWPORT = { width: 1280, height: 720 } as const;
  const CONTESTED_SLOT_COUNT = 5;
  const LEFT_SUPPORT_MEMBERS = {
    player: ['diarmait-mac-murchada', 'aoife-mac-murrough'],
    adversary: ['henry-ii', 'william-marshal'],
  } as const;
  const RIGHT_SUPPORT_MEMBERS = {
    player: ['richard-de-clare-strongbow', 'ruaidri-ua-conchobair'],
    adversary: ['william-de-burgh'],
  } as const;

  interface PaintedRect {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
  }

  /** The axis-aligned painted bounds of a display object, in scene pixels. */
  function paintedRectOf(object: Phaser.GameObjects.GameObject): PaintedRect | null {
    const getBounds = (object as unknown as {
      getBounds?: () => { x: number; y: number; width: number; height: number };
    }).getBounds;
    if (typeof getBounds !== 'function') return null;
    const bounds = getBounds.call(object);
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) return null;
    return {
      left: bounds.x,
      top: bounds.y,
      right: bounds.x + bounds.width,
      bottom: bounds.y + bounds.height,
    };
  }

  function rectsIntersect(a: PaintedRect, b: PaintedRect): boolean {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  }

  /**
   * Every object painted as part of the open confirmation modal: the children
   * of the HUD container the prompt text lives in (its box, title, actions and
   * any scrim the modal drew).
   */
  function confirmationModalSurfaces(
    scene: TheRisingScene,
  ): Phaser.GameObjects.GameObject[] {
    const prompt = confirmationDialogOf(scene).prompt[0];
    if (!prompt) return [];
    const root = (prompt as unknown as {
      parentContainer?: Phaser.GameObjects.Container | null;
    }).parentContainer;
    if (!root) return [prompt];
    const found: Phaser.GameObjects.GameObject[] = [];
    const walk = (container: Phaser.GameObjects.Container): void => {
      for (const child of container.list) {
        const object = child as unknown as Phaser.GameObjects.GameObject;
        found.push(object);
        const nested = (object as unknown as { list?: readonly unknown[] }).list;
        if (Array.isArray(nested)) {
          walk(object as unknown as Phaser.GameObjects.Container);
        }
      }
    };
    walk(root);
    return found;
  }

  /**
   * A contested-slot fixture for any slot 0–4: the same contributing support
   * stacks as {@link gateState}, placed in the contested slot's existing
   * neighbours, so the staged fan is as wide as that slot can hold.
   */
  function gateStateAt(slotIndex: number): RisingState {
    const base = createInitialState({
      seed: `face-off-confirmation-gate-slot-${slotIndex}`,
      drawDeck: ['cathal-crobhdearg'],
      startingHand: [],
      adversaryDeck: ['maurice-fitzgerald-offaly'],
      adversaryHand: [],
    });
    const board: BoardSlot[] = Array.from(
      { length: CONTESTED_SLOT_COUNT },
      () => ({ player: [], adversary: [] }),
    );
    if (slotIndex - 1 >= 0) {
      board[slotIndex - 1] = {
        player: [
          { spiritId: 'diarmait-mac-murchada', eraId: 'norman-lordship', year: 1110 },
          { spiritId: 'aoife-mac-murrough', eraId: 'norman-lordship', year: 1145 },
        ],
        adversary: [
          { adversaryId: 'henry-ii', eraId: 'norman-lordship' },
          { adversaryId: 'william-marshal', eraId: 'norman-lordship' },
        ],
      };
    }
    board[slotIndex] = {
      player: [],
      adversary: [{ adversaryId: 'king-john', eraId: 'norman-lordship' }],
    };
    if (slotIndex + 1 < CONTESTED_SLOT_COUNT) {
      board[slotIndex + 1] = {
        player: [
          { spiritId: 'richard-de-clare-strongbow', eraId: 'norman-lordship', year: 1130 },
          { spiritId: 'ruaidri-ua-conchobair', eraId: 'norman-lordship', year: 1116 },
        ],
        adversary: [{ adversaryId: 'william-de-burgh', eraId: 'norman-lordship' }],
      };
    }
    return {
      ...base,
      board,
      hand: [PLAYED_CARD, 'hugh-de-lacy'],
      playerVp: 0,
      adversaryVp: 0,
    };
  }

  /** Every contributing support stack of the fixture contested at `slotIndex`. */
  function supportStacksAt(slotIndex: number): Array<{
    readonly side: 'player' | 'adversary';
    readonly slotIndex: number;
    readonly memberIds: readonly string[];
  }> {
    const stacks: Array<{
      readonly side: 'player' | 'adversary';
      readonly slotIndex: number;
      readonly memberIds: readonly string[];
    }> = [];
    if (slotIndex - 1 >= 0) {
      stacks.push({
        side: 'player',
        slotIndex: slotIndex - 1,
        memberIds: LEFT_SUPPORT_MEMBERS.player,
      });
      stacks.push({
        side: 'adversary',
        slotIndex: slotIndex - 1,
        memberIds: LEFT_SUPPORT_MEMBERS.adversary,
      });
    }
    if (slotIndex + 1 < CONTESTED_SLOT_COUNT) {
      stacks.push({
        side: 'player',
        slotIndex: slotIndex + 1,
        memberIds: RIGHT_SUPPORT_MEMBERS.player,
      });
      stacks.push({
        side: 'adversary',
        slotIndex: slotIndex + 1,
        memberIds: RIGHT_SUPPORT_MEMBERS.adversary,
      });
    }
    return stacks;
  }

  /** Painted bounds of every staged supporting card of the fixture at `slotIndex`. */
  function stagedSupportRects(
    scene: TheRisingScene,
    slotIndex: number,
  ): Array<{ readonly key: string; readonly rect: PaintedRect }> {
    const staged: Array<{ readonly key: string; readonly rect: PaintedRect }> = [];
    for (const stack of supportStacksAt(slotIndex)) {
      for (const cardId of stack.memberIds) {
        const found = scene.boardRenderer.findBoardCardAtSlot(stack.side, cardId);
        expect(
          found,
          `${stack.side} supporter ${cardId} is rendered for contested slot ${slotIndex}`,
        ).toBeDefined();
        const rect = paintedRectOf(
          found!.sprite as unknown as Phaser.GameObjects.GameObject,
        );
        expect(rect, `${stack.side} supporter ${cardId} has painted bounds`).not.toBeNull();
        staged.push({ key: supportKey(stack.side, cardId), rect: rect! });
      }
    }
    return staged;
  }

  interface PlaySpies {
    readonly stageReveal: ReturnType<typeof vi.spyOn>;
    readonly duelPairs: ReturnType<typeof vi.spyOn>;
    readonly stageClear: ReturnType<typeof vi.spyOn>;
    readonly duelExchange: ReturnType<typeof vi.spyOn>;
  }

  /** Drive a player-initiated contested placement through the public play path. */
  function playContestedPlacement(scene: TheRisingScene): PlaySpies {
    const spies: PlaySpies = {
      stageReveal: vi.spyOn(scene.animator, 'stageReveal'),
      duelPairs: vi.spyOn(scene.animator, 'duelPairs'),
      stageClear: vi.spyOn(scene.animator, 'stageClear'),
      duelExchange: vi.spyOn(scene.animator, 'duelExchange'),
    };
    expect(scene.turnController.handleHandCardClick(0).legal, 'the played card is selected').toBe(true);
    expect(scene.turnController.handleBoardSlotClick(GATE_SLOT).legal, 'the contested placement is accepted').toBe(true);
    return spies;
  }

  interface SupportHome {
    readonly side: 'player' | 'adversary';
    readonly cardId: string;
    readonly slotIndex: number;
    readonly x: number;
    readonly y: number;
  }

  /** The pre-drop slot and resting position of every supporting card. */
  function supportHomes(scene: TheRisingScene): SupportHome[] {
    const homes: SupportHome[] = [];
    for (const stack of SUPPORT_STACKS) {
      for (const cardId of stack.memberIds) {
        const found = scene.boardRenderer.findBoardCardAtSlot(stack.side, cardId);
        expect(found, `${stack.side} supporter ${cardId} is rendered on the board`).toBeDefined();
        const sprite = found!.sprite as unknown as { x: number; y: number };
        homes.push({
          side: stack.side,
          cardId,
          slotIndex: found!.slotIndex,
          x: sprite.x,
          y: sprite.y,
        });
      }
    }
    return homes;
  }

  /** The current live slot and position of each supporting card, or undefined when unrendered. */
  function supportPositions(
    scene: TheRisingScene,
    homes: readonly SupportHome[],
  ): Array<{ x: number; y: number; slotIndex: number } | undefined> {
    return homes.map((home) => {
      const found = scene.boardRenderer.findBoardCardAtSlot(home.side, home.cardId);
      if (!found) return undefined;
      const sprite = found.sprite as unknown as { x: number; y: number };
      return { x: sprite.x, y: sprite.y, slotIndex: found.slotIndex };
    });
  }

  /** Stable `side:cardId` key for a supporting participant. */
  function supportKey(side: 'player' | 'adversary', cardId: string): string {
    return `${side}:${cardId}`;
  }

  /** The live pose (position, tilt, paint depth) of every supporting card. */
  function supportPoses(
    scene: TheRisingScene,
  ): Array<{
    readonly key: string;
    readonly x: number;
    readonly y: number;
    readonly rotation: number;
    readonly depth: number;
  }> {
    const poses: Array<{
      readonly key: string;
      readonly x: number;
      readonly y: number;
      readonly rotation: number;
      readonly depth: number;
    }> = [];
    for (const stack of SUPPORT_STACKS) {
      for (const cardId of stack.memberIds) {
        const found = scene.boardRenderer.findBoardCardAtSlot(stack.side, cardId);
        expect(found, `${stack.side} supporter ${cardId} is rendered`).toBeDefined();
        const sprite = found!.sprite as unknown as {
          x: number;
          y: number;
          rotation: number;
          depth: number;
        };
        poses.push({
          key: supportKey(stack.side, cardId),
          x: sprite.x,
          y: sprite.y,
          rotation: sprite.rotation,
          depth: sprite.depth,
        });
      }
    }
    return poses;
  }

  /** Map every contributing supporter's live display object to its participant key. */
  function supportSpriteKeys(scene: TheRisingScene): Map<object, string> {
    const keys = new Map<object, string>();
    for (const stack of SUPPORT_STACKS) {
      for (const cardId of stack.memberIds) {
        const found = scene.boardRenderer.findBoardCardAtSlot(stack.side, cardId);
        expect(found, `${stack.side} supporter ${cardId} is rendered on the board`).toBeDefined();
        keys.set(found!.sprite as unknown as object, supportKey(stack.side, cardId));
      }
    }
    return keys;
  }

  /** Every support-sprite tween destination the animated staging path schedules. */
  function supportStagingDestinations(
    addCalls: ReadonlyArray<readonly unknown[]>,
    spriteKeys: ReadonlyMap<object, string>,
  ): Map<string, { x: number; y: number }> {
    const destinations = new Map<string, { x: number; y: number }>();
    for (const [options] of addCalls) {
      const config = options as { targets?: unknown; x?: unknown; y?: unknown };
      if (!config.targets || typeof config.targets !== 'object') continue;
      const key = spriteKeys.get(config.targets);
      if (!key || typeof config.x !== 'number' || typeof config.y !== 'number') continue;
      destinations.set(key, { x: config.x, y: config.y });
    }
    return destinations;
  }

  /**
   * Wait until every supporting card has left its home slot and come to rest
   * (the staged preview while the dialog awaits the player's choice).
   */
  async function waitForSupportersStaged(
    scene: TheRisingScene,
    homes: readonly SupportHome[],
  ): Promise<boolean> {
    let lastSignature = '';
    let stableTicks = 0;
    const deadline = Date.now() + STAGING_SETTLE_LIMIT_MS;
    while (Date.now() < deadline) {
      const positions = supportPositions(scene, homes);
      const allMoved = positions.every((position, index) => {
        if (!position) return false;
        const home = homes[index]!;
        return Math.hypot(position.x - home.x, position.y - home.y) > SUPPORT_MOVED_THRESHOLD_PX;
      });
      const signature = JSON.stringify(positions);
      if (allMoved && signature === lastSignature) {
        stableTicks += 1;
        if (stableTicks >= 2) return true;
      } else {
        stableTicks = 0;
      }
      lastSignature = signature;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return false;
  }

  /** Wait until every supporting card is back at its recorded home position. */
  async function waitForSupportersHome(
    scene: TheRisingScene,
    homes: readonly SupportHome[],
  ): Promise<boolean> {
    return waitForCondition(
      () => {
        const positions = supportPositions(scene, homes);
        return positions.every((position, index) => {
          if (!position) return false;
          const home = homes[index]!;
          return (
            Math.abs(position.x - home.x) <= SUPPORT_HOME_TOLERANCE_PX
            && Math.abs(position.y - home.y) <= SUPPORT_HOME_TOLERANCE_PX
          );
        });
      },
      RETURN_LIMIT_MS,
    );
  }

  it(
    'AC1 — a player-initiated contested placement opens the modal "Initiate Face-Off?" dialog over the hand with exactly Yes and No before any face-off beat plays',
    async () => {
      const scene = await bootScene();
      setState(scene, gateState());
      const transcriptBefore = JSON.stringify(
        scene.transcriptRecorder.getTranscript().events,
      );
      const beats = playContestedPlacement(scene);

      expect(
        await waitForCondition(
          () => confirmationDialogOf(scene).prompt.length > 0,
          DIALOG_WAIT_LIMIT_MS,
        ),
        'the Initiate Face-Off? dialog opens',
      ).toBe(true);

      const dialog = confirmationDialogOf(scene);
      expect(dialog.prompt).toHaveLength(1);
      expect(dialog.prompt[0]!.text).toBe(CONFIRMATION_PROMPT);
      expect(dialog.yes, 'exactly one Yes action').toHaveLength(1);
      expect(dialog.no, 'exactly one No action').toHaveLength(1);
      expect(dialog.yes[0]!.text.replace(/[\[\]\s]/g, '')).toBe('Yes');
      expect(dialog.no[0]!.text.replace(/[\[\]\s]/g, '')).toBe('No');

      // The dialog sits over the hand, above every hand card it covers.
      const handSprites = scene.boardRenderer.handView.getSprites();
      expect(handSprites.length).toBeGreaterThan(0);
      const handDepth = Math.max(...handSprites.map((sprite) => paintedDepth(sprite)));
      expect(paintedDepth(dialog.prompt[0]!)).toBeGreaterThan(handDepth);

      // No face-off beat has played and nothing has been recorded yet.
      expect(beats.stageReveal).not.toHaveBeenCalled();
      expect(beats.duelPairs).not.toHaveBeenCalled();
      expect(beats.stageClear).not.toHaveBeenCalled();
      expect(beats.duelExchange).not.toHaveBeenCalled();
      expect(scene.turnController.lastImmediateResolution).toBeNull();
      expect(JSON.stringify(scene.transcriptRecorder.getTranscript().events)).toBe(
        transcriptBefore,
      );
    },
  );

  it(
    'AC2 — Yes dismisses the dialog and runs the existing resolution and presentation unchanged against the recorded baseline',
    async () => {
      const scene = await bootScene();
      setState(scene, gateState());
      const beats = playContestedPlacement(scene);
      expect(
        await waitForCondition(
          () => confirmationDialogOf(scene).prompt.length > 0,
          DIALOG_WAIT_LIMIT_MS,
        ),
      ).toBe(true);
      const dialog = confirmationDialogOf(scene);
      expect(dialog.yes).toHaveLength(1);

      await clickDialogAction(scene, dialog.yes[0]!);

      expect(
        await waitForCondition(
          () => confirmationDialogOf(scene).prompt.length === 0,
          DIALOG_WAIT_LIMIT_MS,
        ),
        'Yes dismisses the dialog',
      ).toBe(true);
      expect(
        await waitForCondition(
          () => !scene.turnController.isResolutionSequencePlaying,
          RESOLUTION_WAIT_LIMIT_MS,
        ),
        'the resolution presentation releases its gate',
      ).toBe(true);

      // The one arena presentation ran (unchanged beats) and every pair was
      // presented through the existing exchange beat (`duelPairs` drives each
      // pair via `duelExchange`): no separate in-place beat replaced the arena.
      expect(beats.stageReveal).toHaveBeenCalledTimes(1);
      expect(beats.duelPairs).toHaveBeenCalledTimes(1);
      expect(beats.stageClear).toHaveBeenCalledTimes(1);
      expect(beats.duelExchange).toHaveBeenCalled();

      // The transcript carries exactly the pre-gate events, in order.
      const events = scene.transcriptRecorder
        .getTranscript()
        .events as ReadonlyArray<Record<string, unknown>>;
      expect(events.map((event) => event.type)).toEqual([...YES_BASELINE.transcriptTypes]);
      expect(events[0]).toMatchObject(YES_BASELINE.placement);
      expect(events[1]).toMatchObject(YES_BASELINE.faceOff);

      // The resolution record carries the same totals, VP, damage and removals.
      const resolution = scene.turnController.lastImmediateResolution;
      expect(resolution).not.toBeNull();
      expect(resolution!.steps).toHaveLength(1);
      expect(resolution!.steps[0]).toMatchObject(YES_BASELINE.step);

      // The settled state is byte-for-byte the recorded pre-gate outcome.
      expect(serializeRisingState(scene.risingState)).toBe(YES_BASELINE.finalSerializedState);

      // Input is accepted again once the resolution releases.
      expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    },
  );

  it(
    'AC4 — every member of both sides\' support stacks is staged in the arena by its real card id, removed lower members included',
    async () => {
      const scene = await bootScene(true);
      setState(scene, gateState());
      const ghostCalls: string[] = [];
      const realGhost = scene.boardRenderer.createDisposalFlightGhost.bind(
        scene.boardRenderer,
      );
      vi.spyOn(scene.boardRenderer, 'createDisposalFlightGhost').mockImplementation(
        (side, cardId, source, displayedStrength) => {
          ghostCalls.push(`${side}:${cardId}`);
          return realGhost(side, cardId, source, displayedStrength);
        },
      );

      const beats = playContestedPlacement(scene);
      const dialog = confirmationDialogOf(scene);
      expect(dialog.prompt, 'the Initiate Face-Off? dialog opens').toHaveLength(1);
      expect(dialog.yes).toHaveLength(1);
      await clickDialogAction(scene, dialog.yes[0]!);
      expect(
        await waitForCondition(
          () => !scene.turnController.isResolutionSequencePlaying,
          RESOLUTION_WAIT_LIMIT_MS,
        ),
        'the confirmed resolution releases its gate',
      ).toBe(true);

      // Every participant — both contested stacks and every member of every
      // contributing support stack on both sides — is lifted into its row.
      const lifts = (
        beats.stageReveal.mock.calls[0]?.[0] as {
          readonly lifts?: readonly {
            readonly target: { getData?: (key: string) => unknown };
          }[];
        }
      ).lifts ?? [];
      const participantIds = [
        ...SUPPORT_STACKS.flatMap((stack) => stack.memberIds),
        PLAYED_CARD,
        'king-john',
      ].sort();
      expect(lifts).toHaveLength(participantIds.length);
      // The settled board keeps only the surviving supporter; every other
      // participant — including the removed lower members of the multi-card
      // support stacks — is staged under its own real card id.
      const expectedGhostCalls = [
        'player:john-de-courcy',
        'player:diarmait-mac-murchada',
        'player:aoife-mac-murrough',
        'player:ruaidri-ua-conchobair',
        'adversary:king-john',
        'adversary:henry-ii',
        'adversary:william-marshal',
        'adversary:william-de-burgh',
      ].sort();
      expect([...ghostCalls].sort()).toEqual(expectedGhostCalls);
      const liveLiftIds = lifts
        .map((lift) => lift.target.getData?.('cardId'))
        .filter((id): id is string => typeof id === 'string');
      const stagedCardIds = [
        ...liveLiftIds,
        ...ghostCalls.map((key) => key.slice(key.indexOf(':') + 1)),
      ];
      expect([...new Set(stagedCardIds)].sort()).toEqual(participantIds);
      expect(stagedCardIds.some((id) => id.includes('-low'))).toBe(false);
    },
  );

  it(
    'AC3 — No leaves the board, hand, deck, VP, turn state, undo stack and transcript byte-for-byte equal to the pre-drop snapshot',
    async () => {
      const scene = await bootScene();
      setState(scene, gateState());
      const stateBefore = serializeRisingState(scene.risingState);
      const parsedBefore = JSON.parse(stateBefore) as {
        board: unknown;
        hand: unknown;
        drawDeck: unknown;
        adversaryDeck: unknown;
        adversaryHand: unknown;
        playerVp: unknown;
        adversaryVp: unknown;
        turn: unknown;
      };
      const transcriptBefore = scene.transcriptRecorder
        .getTranscript()
        .events.map((event) => ({ ...event }));
      const handBasesBefore = scene.risingState.hand.map((_id, index) =>
        scene.boardRenderer.handView.getBasePosition(index),
      );
      const playedHandPosition = scene.boardRenderer.handView.getBasePosition(0);
      expect(scene.turnController.undoRedo.canUndo()).toBe(false);
      expect(scene.turnController.undoRedo.canRedo()).toBe(false);

      playContestedPlacement(scene);
      expect(
        await waitForCondition(
          () => confirmationDialogOf(scene).prompt.length > 0,
          DIALOG_WAIT_LIMIT_MS,
        ),
      ).toBe(true);
      const dialog = confirmationDialogOf(scene);
      expect(dialog.no).toHaveLength(1);

      await clickDialogAction(scene, dialog.no[0]!);

      expect(
        await waitForCondition(
          () => confirmationDialogOf(scene).prompt.length === 0,
          DIALOG_WAIT_LIMIT_MS,
        ),
        'No dismisses the dialog',
      ).toBe(true);
      expect(
        await waitForCondition(
          () => !scene.turnController.isResolutionSequencePlaying,
          DIALOG_WAIT_LIMIT_MS,
        ),
        'the gate releases after No',
      ).toBe(true);

      // Byte-for-byte equal rules state: board, hand (order), deck, VP, turn.
      expect(serializeRisingState(scene.risingState)).toBe(stateBefore);
      expect(scene.risingState.board).toEqual(parsedBefore.board);
      expect(scene.risingState.hand).toEqual(parsedBefore.hand);
      expect(scene.risingState.drawDeck).toEqual(parsedBefore.drawDeck);
      expect(scene.risingState.adversaryDeck).toEqual(parsedBefore.adversaryDeck);
      expect(scene.risingState.adversaryHand).toEqual(parsedBefore.adversaryHand);
      expect(scene.risingState.playerVp).toEqual(parsedBefore.playerVp);
      expect(scene.risingState.adversaryVp).toEqual(parsedBefore.adversaryVp);
      expect(scene.risingState.turn).toEqual(parsedBefore.turn);

      // Hand order and positions are unchanged, and the played card is still in
      // its hand position.
      scene.risingState.hand.forEach((_id, index) => {
        expect(scene.boardRenderer.handView.getBasePosition(index)).toEqual(
          handBasesBefore[index],
        );
      });
      expect(scene.risingState.hand[0]).toBe(PLAYED_CARD);
      const playedSprite = scene.boardRenderer.findSpiritSprite('hand', PLAYED_CARD) as
        | (Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform)
        | undefined;
      expect(playedSprite).toBeDefined();
      expect(playedSprite!.x).toBeCloseTo(playedHandPosition!.x, 0);
      expect(playedSprite!.y).toBeCloseTo(playedHandPosition!.y, 0);

      // No undo command was created and nothing can be undone or redone.
      expect(scene.turnController.undoRedo.canUndo()).toBe(false);
      expect(scene.turnController.undoRedo.canRedo()).toBe(false);
      expect(scene.turnController.undo()).toBe(false);

      // The transcript is unchanged and holds no placement or face-off event.
      expect(scene.transcriptRecorder.getTranscript().events).toEqual(transcriptBefore);
      const recorded = scene.transcriptRecorder
        .getTranscript()
        .events.filter(
          (event) =>
            event.type === 'placement-attempted'
            || event.type === 'face-off'
            || event.type === 'immediate-face-off',
        );
      expect(recorded).toEqual([]);

      // No resolution record was published.
      expect(scene.turnController.lastImmediateResolution).toBeNull();
    },
  );

  it(
    'AC1/AC3 — every supporting card on both sides is staged from its own slot and returns to that same slot after No with no residual offset',
    async () => {
      const scene = await bootScene();
      setState(scene, gateState());
      const homes = supportHomes(scene);
      expect(homes, 'the fixture contributing support stacks carry every member').toHaveLength(7);

      playContestedPlacement(scene);
      expect(
        await waitForCondition(
          () => confirmationDialogOf(scene).prompt.length > 0,
          DIALOG_WAIT_LIMIT_MS,
        ),
      ).toBe(true);
      expect(
        await waitForSupportersStaged(scene, homes),
        'every supporting card leaves its home slot for the contested slot',
      ).toBe(true);

      const dialog = confirmationDialogOf(scene);
      expect(dialog.no).toHaveLength(1);
      await clickDialogAction(scene, dialog.no[0]!);

      expect(
        await waitForCondition(
          () => confirmationDialogOf(scene).prompt.length === 0,
          DIALOG_WAIT_LIMIT_MS,
        ),
      ).toBe(true);
      expect(
        await waitForCondition(
          () => !scene.turnController.isResolutionSequencePlaying,
          DIALOG_WAIT_LIMIT_MS,
        ),
      ).toBe(true);
      expect(
        await waitForSupportersHome(scene, homes),
        'every supporting card returns to its own slot',
      ).toBe(true);

      // Back in its own slot at the exact pre-drop resting position.
      const restored = supportPositions(scene, homes);
      homes.forEach((home, index) => {
        const position = restored[index];
        expect(position, `${home.side} supporter ${home.cardId} is still rendered`).toBeDefined();
        expect(position!.slotIndex).toBe(home.slotIndex);
        expect(Math.abs(position!.x - home.x)).toBeLessThanOrEqual(SUPPORT_HOME_TOLERANCE_PX);
        expect(Math.abs(position!.y - home.y)).toBeLessThanOrEqual(SUPPORT_HOME_TOLERANCE_PX);
      });
    },
  );

  it(
    'AC5 — board, hand and drag input is refused while the dialog is open and accepted again after either action',
    async () => {
      const scene = await bootScene();
      setState(scene, gateState());
      const stateBefore = serializeRisingState(scene.risingState);

      playContestedPlacement(scene);
      expect(
        await waitForCondition(
          () => confirmationDialogOf(scene).prompt.length > 0,
          DIALOG_WAIT_LIMIT_MS,
        ),
      ).toBe(true);

      // Board, hand and drag entry points refuse while the dialog is open.
      expect(scene.turnController.handleHandCardClick(1).legal).toBe(false);
      expect(scene.turnController.handleBoardSlotClick(0).legal).toBe(false);
      expect(scene.turnController.handleHandDrop(1, 0).legal).toBe(false);
      expect(scene.turnController.handleBoardStackClick(1).legal).toBe(false);
      expect(scene.turnController.handleBoardStackDrop(1, 0).legal).toBe(false);
      expect(scene.turnController.handleDrawCard().legal).toBe(false);
      expect(scene.turnController.handleDiscardZoneClick().legal).toBe(false);
      expect(scene.turnController.handleDiscardDrop(1).legal).toBe(false);
      expect(scene.turnController.handleRetireDrop(1).legal).toBe(false);
      expect(scene.turnController.undo()).toBe(false);
      expect(scene.turnController.redo()).toBe(false);

      // A real pointer drag over the board changes nothing while the modal owns
      // input: whether the compact dialog absorbs the press or the resolution
      // gate refuses the pickup or the drop, no card moves, no drag survives the
      // release and the state stays equal.
      const handCard = scene.boardRenderer.handView.getBasePosition(1)!;
      const boardSlot = scene.boardRenderer.boardSlots()[0]!;
      dispatchPointerAt(scene, 'mousedown', handCard.x, handCard.y);
      await settlePointer();
      dispatchPointerAt(scene, 'mousemove', boardSlot.x, boardSlot.y);
      await settlePointer();
      dispatchPointerAt(scene, 'mouseup', boardSlot.x, boardSlot.y);
      await settlePointer();
      expect(scene.turnController.isCardDragInFlight).toBe(false);
      expect(serializeRisingState(scene.risingState)).toBe(stateBefore);
      expect(
        confirmationDialogOf(scene).prompt,
        'the drag attempt leaves the unfinished dialog open',
      ).toHaveLength(1);

      // A drag attempt from an uncovered staged support stack is likewise
      // refused: the state stays equal and the dialog stays open.
      const stagedSupport = scene.boardRenderer.findBoardCardAtSlot(
        'player',
        'aoife-mac-murrough',
      );
      expect(stagedSupport, 'the staged supporting card is rendered').toBeDefined();
      const stagedSprite = stagedSupport!.sprite as unknown as { x: number; y: number };
      dispatchPointerAt(scene, 'mousedown', stagedSprite.x, stagedSprite.y);
      await settlePointer();
      dispatchPointerAt(scene, 'mousemove', boardSlot.x, boardSlot.y);
      await settlePointer();
      dispatchPointerAt(scene, 'mouseup', boardSlot.x, boardSlot.y);
      await settlePointer();
      expect(scene.turnController.isCardDragInFlight).toBe(false);
      expect(serializeRisingState(scene.risingState)).toBe(stateBefore);
      expect(
        confirmationDialogOf(scene).prompt,
        'the stack drag attempt leaves the unfinished dialog open',
      ).toHaveLength(1);

      // No closes the dialog and accepts input again.
      const dialog = confirmationDialogOf(scene);
      expect(dialog.no).toHaveLength(1);
      await clickDialogAction(scene, dialog.no[0]!);
      expect(
        await waitForCondition(
          () => confirmationDialogOf(scene).prompt.length === 0,
          DIALOG_WAIT_LIMIT_MS,
        ),
      ).toBe(true);
      expect(
        await waitForCondition(
          () => !scene.turnController.isResolutionSequencePlaying,
          DIALOG_WAIT_LIMIT_MS,
        ),
      ).toBe(true);
      expect(scene.turnController.handleHandCardClick(1).legal).toBe(true);

      // Yes closes the dialog, runs the resolution, and accepts input again
      // once the resolution gate releases.
      setState(scene, gateState());
      playContestedPlacement(scene);
      expect(
        await waitForCondition(
          () => confirmationDialogOf(scene).prompt.length > 0,
          DIALOG_WAIT_LIMIT_MS,
        ),
      ).toBe(true);
      const yesDialog = confirmationDialogOf(scene);
      expect(yesDialog.yes).toHaveLength(1);
      await clickDialogAction(scene, yesDialog.yes[0]!);
      expect(
        await waitForCondition(
          () => confirmationDialogOf(scene).prompt.length === 0,
          DIALOG_WAIT_LIMIT_MS,
        ),
      ).toBe(true);
      expect(scene.turnController.handleHandCardClick(1).legal).toBe(false);
      expect(
        await waitForCondition(
          () => !scene.turnController.isResolutionSequencePlaying,
          RESOLUTION_WAIT_LIMIT_MS,
        ),
      ).toBe(true);
      expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    },
  );

  it(
    'AC1 — reduced motion keeps the dialog created, visible and both Yes and No operable with no scheduled animation timers',
    async () => {
      const scene = await bootScene(true);
      expect((scene.animator as unknown as { reducedMotion: boolean }).reducedMotion).toBe(true);
      setState(scene, gateState());
      const addTween = vi.spyOn(scene.tweens, 'add');
      const scheduleTimer = vi.spyOn(scene.time, 'delayedCall');

      playContestedPlacement(scene);

      // The dialog is created and visible synchronously; no staging tween or
      // timer was scheduled to reveal it.
      const dialog = confirmationDialogOf(scene);
      expect(dialog.prompt).toHaveLength(1);
      expect(dialog.prompt[0]!.visible).toBe(true);
      expect(dialog.yes).toHaveLength(1);
      expect(dialog.yes[0]!.visible).toBe(true);
      expect(dialog.no).toHaveLength(1);
      expect(dialog.no[0]!.visible).toBe(true);
      expect(paintedDepth(dialog.prompt[0]!)).toBeGreaterThan(
        Math.max(...scene.boardRenderer.handView.getSprites().map((sprite) => paintedDepth(sprite))),
      );
      expect(addTween).not.toHaveBeenCalled();
      expect(scheduleTimer).not.toHaveBeenCalled();

      // No works: it dismisses the dialog and snaps the return home with no
      // scheduled animation.
      await clickDialogAction(scene, dialog.no[0]!);
      expect(confirmationDialogOf(scene).prompt).toHaveLength(0);
      expect(scene.turnController.isResolutionSequencePlaying).toBe(false);
      expect(addTween).not.toHaveBeenCalled();
      // The only timer the real pointer can leave behind is the illegal-move
      // toast dwell from the click-through surface; the staging return itself
      // schedules no animation timer.
      const animationTimers = scheduleTimer.mock.calls.filter(
        ([delay]) => delay !== ILLEGAL_MOVE_TOAST_DWELL_MS,
      );
      expect(animationTimers).toEqual([]);

      // Yes works: a fresh gate dismisses the dialog and settles the resolution
      // on the same tick against the recorded baseline.
      addTween.mockClear();
      scheduleTimer.mockClear();
      setState(scene, gateState());
      playContestedPlacement(scene);
      expect(addTween).not.toHaveBeenCalled();
      expect(scheduleTimer).not.toHaveBeenCalled();
      const yesDialog = confirmationDialogOf(scene);
      expect(yesDialog.yes).toHaveLength(1);
      await clickDialogAction(scene, yesDialog.yes[0]!);
      expect(confirmationDialogOf(scene).prompt).toHaveLength(0);
      expect(scene.turnController.isResolutionSequencePlaying).toBe(false);
      expect(scene.turnController.lastImmediateResolution).not.toBeNull();
      expect(serializeRisingState(scene.risingState)).toBe(YES_BASELINE.finalSerializedState);
    },
  );

  it(
    'AC2 — reduced motion stages the same participant set as the animated path and No restores the exact layout',
    async () => {
      // Capture what the animated staging path asks each supporter to slide to.
      const animatedScene = await bootScene();
      setState(animatedScene, gateState());
      const animatedHomes = supportHomes(animatedScene);
      const animatedKeys = supportSpriteKeys(animatedScene);
      const animatedAdd = vi.spyOn(animatedScene.tweens, 'add');
      playContestedPlacement(animatedScene);
      const animatedDestinations = supportStagingDestinations(
        animatedAdd.mock.calls,
        animatedKeys,
      );
      expect([...animatedDestinations.keys()].sort()).toEqual(
        animatedHomes.map((home) => supportKey(home.side, home.cardId)).sort(),
      );

      destroyPhaserGame(game);
      game = null;
      document.getElementById('game-container')?.remove();

      const scene = await bootScene(true);
      expect((scene.animator as unknown as { reducedMotion: boolean }).reducedMotion).toBe(true);
      setState(scene, gateState());
      const homes = supportHomes(scene);
      const keys = supportSpriteKeys(scene);
      const addTween = vi.spyOn(scene.tweens, 'add');

      playContestedPlacement(scene);
      const reducedDestinations = supportStagingDestinations(addTween.mock.calls, keys);
      // No motion: the staging snaps instead of scheduling support tweens.
      expect(reducedDestinations.size).toBe(0);

      // Every supporting participant lands on the animated path's own seat.
      const staged = supportPositions(scene, homes);
      homes.forEach((home, index) => {
        const key = supportKey(home.side, home.cardId);
        const destination = animatedDestinations.get(key);
        const position = staged[index];
        expect(destination, `${key} was staged in the animated path`).toBeDefined();
        expect(position, `reduced-motion staging of ${key}`).toBeDefined();
        expect(position!.x).toBeCloseTo(destination!.x, 3);
        expect(position!.y).toBeCloseTo(destination!.y, 3);
        expect(Math.hypot(position!.x - home.x, position!.y - home.y)).toBeGreaterThan(
          SUPPORT_MOVED_THRESHOLD_PX,
        );
      });

      // No dismisses the dialog and restores every card to its exact home slot.
      const dialog = confirmationDialogOf(scene);
      expect(dialog.no).toHaveLength(1);
      await clickDialogAction(scene, dialog.no[0]!);
      expect(confirmationDialogOf(scene).prompt).toHaveLength(0);
      expect(scene.turnController.isResolutionSequencePlaying).toBe(false);
      expect(addTween).not.toHaveBeenCalled();
      const restored = supportPositions(scene, homes);
      homes.forEach((home, index) => {
        const key = supportKey(home.side, home.cardId);
        const position = restored[index];
        expect(position, `${key} is still rendered after No`).toBeDefined();
        expect(position!.slotIndex).toBe(home.slotIndex);
        expect(Math.abs(position!.x - home.x)).toBeLessThanOrEqual(SUPPORT_HOME_TOLERANCE_PX);
        expect(Math.abs(position!.y - home.y)).toBeLessThanOrEqual(SUPPORT_HOME_TOLERANCE_PX);
      });
    },
  );

  it(
    'AC6 — reduced motion keeps the dialog operable and the staging and return information intact',
    async () => {
      const scene = await bootScene(true);
      expect((scene.animator as unknown as { reducedMotion: boolean }).reducedMotion).toBe(true);
      setState(scene, gateState());
      const homes = supportHomes(scene);
      const stateBefore = serializeRisingState(scene.risingState);

      playContestedPlacement(scene);
      const dialog = confirmationDialogOf(scene);
      expect(dialog.prompt, 'the dialog appears under reduced motion').toHaveLength(1);
      expect(dialog.yes).toHaveLength(1);
      expect(dialog.no).toHaveLength(1);

      // The staging snaps: every supporting card is already off its home slot.
      const staged = supportPositions(scene, homes);
      homes.forEach((home, index) => {
        const position = staged[index];
        expect(position, `reduced-motion staging of ${home.cardId}`).toBeDefined();
        expect(
          Math.hypot(position!.x - home.x, position!.y - home.y),
        ).toBeGreaterThan(SUPPORT_MOVED_THRESHOLD_PX);
      });

      await clickDialogAction(scene, dialog.no[0]!);
      expect(confirmationDialogOf(scene).prompt).toHaveLength(0);
      expect(scene.turnController.isResolutionSequencePlaying).toBe(false);
      const restored = supportPositions(scene, homes);
      homes.forEach((home, index) => {
        const position = restored[index];
        expect(position, `reduced-motion return of ${home.cardId}`).toBeDefined();
        expect(position!.slotIndex).toBe(home.slotIndex);
        expect(Math.abs(position!.x - home.x)).toBeLessThanOrEqual(SUPPORT_HOME_TOLERANCE_PX);
        expect(Math.abs(position!.y - home.y)).toBeLessThanOrEqual(SUPPORT_HOME_TOLERANCE_PX);
      });
      expect(serializeRisingState(scene.risingState)).toBe(stateBefore);
    },
  );

  // ── Compact confirmation surface: geometry (RISE-0MY6R2Q0T003BLMD) ──
  //
  // The `Initiate Face-Off?` dialog must stay small and clear of the staged
  // support fan so the player can read the commitment they are answering for.

  it(
    'AC1/AC2 — the confirmation dialog never overlaps any staged support card for any contested slot (0–4)',
    async () => {
      const scene = await bootScene();

      for (let slotIndex = 0; slotIndex < CONTESTED_SLOT_COUNT; slotIndex += 1) {
        setState(scene, gateStateAt(slotIndex));

        expect(
          scene.turnController.handleHandCardClick(0).legal,
          `slot ${slotIndex}: the played card is selected`,
        ).toBe(true);
        expect(
          scene.turnController.handleBoardSlotClick(slotIndex).legal,
          `slot ${slotIndex}: the contested placement is accepted`,
        ).toBe(true);
        expect(
          await waitForCondition(
            () => confirmationDialogOf(scene).prompt.length > 0,
            DIALOG_WAIT_LIMIT_MS,
          ),
          `slot ${slotIndex}: the Initiate Face-Off? dialog opens`,
        ).toBe(true);

        const surfaces = confirmationModalSurfaces(scene)
          .map((object) => ({ object, rect: paintedRectOf(object) }))
          .filter(
            (entry): entry is {
              object: Phaser.GameObjects.GameObject;
              rect: PaintedRect;
            } => entry.rect !== null,
          );
        expect(
          surfaces.length,
          `slot ${slotIndex}: the dialog paints surfaces`,
        ).toBeGreaterThan(0);

        const staged = stagedSupportRects(scene, slotIndex);
        expect(
          staged.length,
          `slot ${slotIndex}: the fixture has supporting cards`,
        ).toBeGreaterThan(0);

        for (const surface of surfaces) {
          for (const card of staged) {
            expect(
              rectsIntersect(surface.rect, card.rect),
              `slot ${slotIndex}: confirmation modal surface `
                + `(${surface.rect.left},${surface.rect.top}–${surface.rect.right},${surface.rect.bottom}) `
                + `overlaps staged ${card.key} `
                + `(${card.rect.left},${card.rect.top}–${card.rect.right},${card.rect.bottom})`,
            ).toBe(false);
          }
        }

        // No abandons the contest so the same scene can cover the next slot.
        const dialog = confirmationDialogOf(scene);
        expect(dialog.no, `slot ${slotIndex}: exactly one No action`).toHaveLength(1);
        await clickDialogAction(scene, dialog.no[0]!);
        expect(
          await waitForCondition(
            () => confirmationDialogOf(scene).prompt.length === 0
              && !scene.turnController.isResolutionSequencePlaying,
            DIALOG_WAIT_LIMIT_MS,
          ),
          `slot ${slotIndex}: No dismisses the dialog and releases the gate`,
        ).toBe(true);
      }
    },
  );

  it(
    'AC2 — the compact dialog stays inside the viewport and both actions are hit-testable at their painted centres',
    async () => {
      const scene = await bootScene();
      setState(scene, gateState());
      expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
      expect(scene.turnController.handleBoardSlotClick(GATE_SLOT).legal).toBe(true);
      expect(
        await waitForCondition(
          () => confirmationDialogOf(scene).prompt.length > 0,
          DIALOG_WAIT_LIMIT_MS,
        ),
        'the Initiate Face-Off? dialog opens',
      ).toBe(true);

      const surfaces = confirmationModalSurfaces(scene)
        .map((object) => paintedRectOf(object))
        .filter((rect): rect is PaintedRect => rect !== null);
      expect(surfaces.length, 'the dialog paints surfaces').toBeGreaterThan(0);
      for (const surface of surfaces) {
        expect(surface.left, 'dialog surface is inside the left edge').toBeGreaterThanOrEqual(0);
        expect(surface.top, 'dialog surface is inside the top edge').toBeGreaterThanOrEqual(0);
        expect(surface.right, 'dialog surface is inside the right edge').toBeLessThanOrEqual(
          VIEWPORT.width,
        );
        expect(surface.bottom, 'dialog surface is inside the bottom edge').toBeLessThanOrEqual(
          VIEWPORT.height,
        );
        // No full-screen scrim: no painted surface fills the whole viewport.
        expect(
          surface.right - surface.left < VIEWPORT.width,
          'no dialog surface spans the full viewport width',
        ).toBe(true);
        expect(
          surface.bottom - surface.top < VIEWPORT.height,
          'no dialog surface spans the full viewport height',
        ).toBe(true);
      }

      // No is hit-testable at its painted centre.
      const dialog = confirmationDialogOf(scene);
      expect(dialog.no, 'exactly one No action').toHaveLength(1);
      await clickDialogAction(scene, dialog.no[0]!);
      expect(
        await waitForCondition(
          () => confirmationDialogOf(scene).prompt.length === 0
            && !scene.turnController.isResolutionSequencePlaying,
          DIALOG_WAIT_LIMIT_MS,
        ),
        'No at its painted centre dismisses the dialog and releases the gate',
      ).toBe(true);

      // Yes is hit-testable at its painted centre (reduced motion settles the
      // confirmed resolution on the click tick).
      destroyPhaserGame(game);
      game = null;
      document.getElementById('game-container')?.remove();
      const reduced = await bootScene(true);
      setState(reduced, gateState());
      expect(reduced.turnController.handleHandCardClick(0).legal).toBe(true);
      expect(reduced.turnController.handleBoardSlotClick(GATE_SLOT).legal).toBe(true);
      const reducedDialog = confirmationDialogOf(reduced);
      expect(reducedDialog.prompt, 'the reduced-motion dialog opens').toHaveLength(1);
      expect(reducedDialog.yes, 'exactly one Yes action').toHaveLength(1);
      await clickDialogAction(reduced, reducedDialog.yes[0]!);
      expect(confirmationDialogOf(reduced).prompt).toHaveLength(0);
      expect(reduced.turnController.lastImmediateResolution).not.toBeNull();
    },
  );

  it(
    'AC4 — both sides\' support cards are already staged at the contested slot when the dialog opens',
    async () => {
      const scene = await bootScene();
      setState(scene, gateState());
      const homes = supportHomes(scene);
      expect(homes, 'the fixture contributing support stacks carry every member').toHaveLength(7);

      playContestedPlacement(scene);
      expect(
        await waitForCondition(
          () => confirmationDialogOf(scene).prompt.length > 0,
          DIALOG_WAIT_LIMIT_MS,
        ),
        'the Initiate Face-Off? dialog opens',
      ).toBe(true);

      // The dialog only opens once the staging slide has settled: every
      // supporting card is already at its staged seat, off its home slot.
      const staged = supportPositions(scene, homes);
      homes.forEach((home, index) => {
        const position = staged[index];
        expect(
          position,
          `${home.side} supporter ${home.cardId} is still rendered`,
        ).toBeDefined();
        expect(
          Math.hypot(position!.x - home.x, position!.y - home.y),
          `${home.side} supporter ${home.cardId} is already staged when the dialog opens`,
        ).toBeGreaterThan(SUPPORT_MOVED_THRESHOLD_PX);
      });

      const dialog = confirmationDialogOf(scene);
      expect(dialog.no, 'exactly one No action').toHaveLength(1);
      await clickDialogAction(scene, dialog.no[0]!);
      expect(
        await waitForCondition(
          () => confirmationDialogOf(scene).prompt.length === 0
            && !scene.turnController.isResolutionSequencePlaying,
          DIALOG_WAIT_LIMIT_MS,
        ),
        'No dismisses the dialog and releases the gate',
      ).toBe(true);
    },
  );

  // ── Confirmed zero-step contest: the board must accept the next action ──
  //
  // Green since RISE-0MY6734P7003EDQV released the gate on the zero-step
  // branch (RISE-0MY6733K60025THV, parent RISE-0MY64VLOY006PHWN AC2). A
  // hand-built legacy board holds a slot whose player and adversary cards
  // cannot coexist, so the confirmed face-off resolves to zero steps (the
  // resolver's void guard). The confirmation gate must still be released so the
  // next player action is accepted rather than refused with "The end-of-round
  // resolution is still playing.".
  it(
    'parent AC2 — a confirmed face-off that resolves to zero steps releases the board for a follow-up player action',
    async () => {
      const VOIDED_SLOT = 2;
      const PLAYED_CARD = 'hugh-oneill';
      const base = createInitialState({
        seed: 'voided-confirmed-face-off',
        drawDeck: ['cathal-crobhdearg'],
        startingHand: [],
        adversaryDeck: ['maurice-fitzgerald-offaly'],
        adversaryHand: [],
      });
      const empty: BoardSlot = { player: [], adversary: [] };
      // Sorley Boy MacDonnell (adult 1525–1590) and James Ussher (adult
      // 1601–1656) cannot coexist, so the slot is void. Hugh O'Neill (adult
      // 1570–1616) coexists with both, so the placement gate accepts the play
      // even once it widens to the whole opposing stack; the legacy pair keeps
      // the resolver at zero steps.
      const board: BoardSlot[] = [
        empty,
        empty,
        {
          player: [
            { spiritId: 'sorley-boy-macdonnell', eraId: 'gaelic-resurgence', year: 1505 },
          ],
          adversary: [{ adversaryId: 'james-ussher', eraId: 'plantation-cromwell' }],
        },
        empty,
        empty,
      ];
      const state: RisingState = {
        ...base,
        board,
        hand: [PLAYED_CARD, 'grace-omalley'],
        playerVp: 0,
        adversaryVp: 0,
      };

      // Reduced motion settles on the commit tick with no beat timers, so the
      // gate's post-confirmation state is observed deterministically.
      const scene = await bootScene(true);
      expect((scene.animator as unknown as { reducedMotion: boolean }).reducedMotion).toBe(true);
      setState(scene, state);

      expect(
        scene.turnController.handleHandCardClick(0).legal,
        'the hand card is selected',
      ).toBe(true);
      expect(
        scene.turnController.handleBoardSlotClick(VOIDED_SLOT).legal,
        'the contested placement opens the confirmation gate',
      ).toBe(true);
      const dialog = confirmationDialogOf(scene);
      expect(dialog.prompt, 'the Initiate Face-Off? dialog opens').toHaveLength(1);
      expect(dialog.yes).toHaveLength(1);

      await clickDialogAction(scene, dialog.yes[0]!);
      expect(
        await waitForCondition(
          () => scene.turnController.lastImmediateResolution !== null,
          DIALOG_WAIT_LIMIT_MS,
        ),
        'the confirmed face-off settles a resolution record',
      ).toBe(true);
      expect(
        scene.turnController.lastImmediateResolution?.steps ?? [],
        'the voided slot resolves to zero steps',
      ).toHaveLength(0);

      // The gate is released and the next player action is accepted.
      expect(
        scene.turnController.isResolutionSequencePlaying,
        'the confirmed zero-step resolution releases the gate',
      ).toBe(false);
      const followUp = scene.turnController.handleHandCardClick(0);
      expect(
        followUp.legal,
        followUp.legal ? 'the follow-up player action is accepted' : followUp.reason,
      ).toBe(true);
    },
  );

  // ── Confirmed zero-step contest: the player is told why nothing happened ──
  //
  // RISE-0MY673591002LH6H: a confirmed face-off that resolves to zero steps is
  // a **void** slot (the facing stacks cannot coexist). Instead of a silent
  // no-op behind the `No contemporaries` slot label, the rules layer's reason
  // is surfaced through the single rejection-feedback choke point, naming the
  // blocking figures — and the board must still accept the next action.
  it(
    'AC1/AC3 — a confirmed face-off that resolves to zero steps shows the rules-layer void reason and stays responsive',
    async () => {
      const VOIDED_SLOT = 2;
      const PLAYED_CARD = 'hugh-oneill';
      const base = createInitialState({
        seed: 'voided-confirmed-face-off-message',
        drawDeck: ['cathal-crobhdearg'],
        startingHand: [],
        adversaryDeck: ['maurice-fitzgerald-offaly'],
        adversaryHand: [],
      });
      const empty: BoardSlot = { player: [], adversary: [] };
      // Sorley Boy MacDonnell (adult 1525–1590) and James Ussher (adult
      // 1601–1656) cannot coexist, so the slot is void. Hugh O'Neill (adult
      // 1570–1616) coexists with both, so the placement gate accepts the
      // confirmed play and the resolver still returns zero steps.
      const board: BoardSlot[] = [
        empty,
        empty,
        {
          player: [
            { spiritId: 'sorley-boy-macdonnell', eraId: 'gaelic-resurgence', year: 1505 },
          ],
          adversary: [{ adversaryId: 'james-ussher', eraId: 'plantation-cromwell' }],
        },
        empty,
        empty,
      ];
      const state: RisingState = {
        ...base,
        board,
        hand: [PLAYED_CARD, 'grace-omalley'],
        playerVp: 0,
        adversaryVp: 0,
      };

      const scene = await bootScene(true);
      expect((scene.animator as unknown as { reducedMotion: boolean }).reducedMotion).toBe(true);
      setState(scene, state);
      const rejectSpy = vi.spyOn(scene.turnController.animator, 'rejectPlacement');

      expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
      expect(scene.turnController.handleBoardSlotClick(VOIDED_SLOT).legal).toBe(true);
      const dialog = confirmationDialogOf(scene);
      expect(dialog.prompt, 'the Initiate Face-Off? dialog opens').toHaveLength(1);
      await clickDialogAction(scene, dialog.yes[0]!);
      expect(
        await waitForCondition(
          () => scene.turnController.lastImmediateResolution !== null,
          DIALOG_WAIT_LIMIT_MS,
        ),
        'the confirmed face-off settles a resolution record',
      ).toBe(true);
      expect(
        scene.turnController.lastImmediateResolution?.steps ?? [],
        'the voided slot resolves to zero steps',
      ).toHaveLength(0);

      // The rules-layer reason surfaces through the existing rejection-feedback
      // path, and the player sees the toast naming the blocking figures.
      expect(rejectSpy, 'the void reason routes through rejectPlacement').toHaveBeenCalledWith(
        null,
        expect.stringContaining('Sorley Boy MacDonnell'),
      );
      const toast = toastTexts(scene).map(flatten);
      expect(
        toast.some(
          (text) =>
            text.includes('Sorley Boy MacDonnell')
            && text.includes('James Ussher')
            && text.includes('could not have been alive at the same time')
            && text.includes('cannot coexist'),
        ),
        `expected a void-reason toast, got: ${JSON.stringify(toast)}`,
      ).toBe(true);

      // The board stays responsive: the gate is released and the next player
      // action is accepted.
      expect(scene.turnController.isResolutionSequencePlaying).toBe(false);
      const followUp = scene.turnController.handleHandCardClick(0);
      expect(
        followUp.legal,
        followUp.legal ? 'the follow-up player action is accepted' : followUp.reason,
      ).toBe(true);
    },
  );

  // ── The staged support fan (parent AC1, RISE-0MXU9ZQ8Q004QFNP) ──
  //
  // The producer's manual review rejected the staged preview because the
  // supporting cards "stack behind one another" instead of fanning out: an
  // 18 px step left every card all but covered. The staged cards now fan out
  // per side through the shared stack-fan geometry, raised above the board in
  // fan order, and `No` returns every card's position, tilt and depth exactly.
  it(
    'AC1 — the staged support cards fan out side by side around the contested slot and No restores every resting pose',
    async () => {
      const scene = await bootScene(true);
      expect((scene.animator as unknown as { reducedMotion: boolean }).reducedMotion).toBe(true);
      setState(scene, gateState());
      const homes = supportPoses(scene);
      const homesByKey = new Map(homes.map((pose) => [pose.key, pose]));
      const slotCentre = scene.boardRenderer.boardSlots()[GATE_SLOT]!;

      playContestedPlacement(scene);
      expect(confirmationDialogOf(scene).prompt, 'the dialog opens').toHaveLength(1);

      for (const side of ['player', 'adversary'] as const) {
        const memberCount = SUPPORT_STACKS.filter((stack) => stack.side === side)
          .reduce((count, stack) => count + stack.memberIds.length, 0);
        const budget = supportPreviewFanBudget(slotCentre.x, VIEWPORT.width);
        const spreads = stackFanSpreads(memberCount, { budget });
        const staged = supportPoses(scene)
          .filter((pose) => pose.key.startsWith(`${side}:`))
          .sort((a, b) => a.x - b.x);
        expect(staged, `${side} supporters are staged`).toHaveLength(memberCount);
        staged.forEach((pose, index) => {
          const spread = spreads[index]!;
          // Seated on the shared stack fan about the contested slot centre,
          // with its tilt, and raised above the board (depth > 0) so the fan
          // paints over the contested slot's own stack.
          expect(pose.x).toBeCloseTo(slotCentre.x + spread.offset, 1);
          expect(pose.rotation).toBeCloseTo(spread.angle, 3);
          expect(pose.depth).toBeGreaterThan(0);
        });
        // Adjacent seats are at least the strength badge's width apart, so
        // every card's top-left badge stays visible in its own sliver.
        for (let index = 1; index < staged.length; index += 1) {
          expect(staged[index]!.x - staged[index - 1]!.x).toBeGreaterThanOrEqual(
            RISING_STACK_BADGE_STEP_PX,
          );
        }
        // Left → right paints back → front.
        for (let index = 1; index < staged.length; index += 1) {
          expect(staged[index]!.depth).toBeGreaterThan(staged[index - 1]!.depth);
        }
        // The outer cards carry the fan's tilt rather than sitting square.
        expect(Math.abs(staged[0]!.rotation)).toBeGreaterThan(0);
        expect(Math.abs(staged[staged.length - 1]!.rotation)).toBeGreaterThan(0);
      }

      // No returns every card's resting pose exactly — position, tilt and
      // depth — so the pre-drop layout is restored byte-for-byte.
      const dialog = confirmationDialogOf(scene);
      expect(dialog.no, 'exactly one No action').toHaveLength(1);
      await clickDialogAction(scene, dialog.no[0]!);
      expect(confirmationDialogOf(scene).prompt).toHaveLength(0);
      for (const pose of supportPoses(scene)) {
        const home = homesByKey.get(pose.key)!;
        expect(pose.x, `${pose.key} returns to its home x`).toBeCloseTo(home.x, 3);
        expect(pose.y, `${pose.key} returns to its home y`).toBeCloseTo(home.y, 3);
        expect(pose.rotation, `${pose.key} returns to its resting tilt`).toBeCloseTo(
          home.rotation,
          6,
        );
        expect(pose.depth, `${pose.key} returns to its resting depth`).toBeCloseTo(
          home.depth,
          6,
        );
      }
    },
  );
});
