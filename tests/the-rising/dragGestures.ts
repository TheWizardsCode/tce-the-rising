/**
 * Completion-driven pointer drags for The Rising's browser specs.
 *
 * A drag is a **frame-loop** event, not a wall-clock one: `dragstart` fires
 * only once a move passes the drag manager's 5 px threshold
 * (`HandView.DRAG_THRESHOLD`), and a refused drop is explained from the
 * snap-back tween's completion (`DEFAULT_SNAP_BACK_DURATION`, 200 ms of *tween*
 * time), while a hand reorder settles over `REORDER_ANIMATION_MS` (240 ms).
 * Those beats advance with the frame loop, so on a CPU-starved host a fixed
 * `setTimeout` per beat races the loop: press + move can coalesce into one
 * frame (no drag at all) and a 250 ms sleep can outlive a 200 ms tween, making
 * the same spec pass on an idle machine and fail — or stall — on a loaded one
 * (RISE-0MX7G1GXA002U2BI, RISE-0MX7O0XGD004UTIA, RISE-0MXHG3T32005V1FY).
 *
 * Every gesture here therefore waits for the gesture's own observable
 * progress instead of sleeping:
 *
 *   1. press, then repeat a move past the 5 px threshold until the controller
 *      reports a drag in flight (`TheRisingTurnController.isCardDragInFlight`,
 *      set for every payload kind — hand card and board stack);
 *   2. move to the target, then release;
 *   3. wait for the drag to end (`onDragEnd`) and, when the pressed object was
 *      a hand card, for that card's snap-back / reorder tween to finish before
 *      the assertions run.
 *
 * `setTimeout` is used only as the poll interval inside a bounded wait. One
 * gesture owns **one** wall-clock budget (`DRAG_SETTLE_LIMIT_MS`, 30 s) shared
 * by all of its beats — the deadline is absolute, so a wedged frame loop fails
 * the gesture once, well below the browser project's configured `testTimeout`
 * (240 s, `vite.config.ts`), instead of spending a fresh ceiling per beat and
 * running past the test timeout. A stuck wait therefore surfaces as a loud assertion
 * failure rather than hanging the run.
 *
 * @module dragGestures
 */

import type { TheRisingScene } from '../../src/scenes/TheRisingScene';

/** A point in scene coordinates. */
export interface DragPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * Wall-clock ceiling (ms) for a **whole** completion-driven drag gesture.
 *
 * One gesture owns one budget, not one per beat: the deadline is absolute, so
 * a wedged frame loop fails the gesture once inside this ceiling. That keeps
 * the worst case (a start, a drag end and a tween settle that never arrive)
 * below the browser project's configured `testTimeout` (240 s,
 * `vite.config.ts`), so a stuck gesture fails as an assertion instead of
 * hanging the run. The value is a generous multiple of
 * the slowest beat (the 240 ms reorder tween).
 */
export const DRAG_SETTLE_LIMIT_MS = 30_000;

/** Poll interval (ms) for the completion-driven waits. */
const DRAG_POLL_INTERVAL_MS = 25;

/**
 * Ceiling (ms) for one `requestAnimationFrame` beat.
 *
 * `requestAnimationFrame` is itself driven by the starved frame loop, so a
 * never-firing frame must not block the gesture forever; the timer arm keeps
 * the poll moving and the outer bound reports the failure.
 */
const FRAME_WAIT_CEILING_MS = 250;

/** Tolerance (px) when matching a press point to a hand card's resting slot. */
const HAND_REST_MATCH_TOLERANCE_PX = 3;

/** Dispatched pointer event type. */
type PointerType = 'mousedown' | 'mousemove' | 'mouseup';

/**
 * An absolute wall-clock deadline shared by every beat of one gesture.
 *
 * A split gesture (`startDragGesture` … `releaseDragGesture`) passes the same
 * budget to both so the *gesture* — not each call — is bounded.
 */
export interface DragBudget {
  /** Absolute `Date.now()` deadline (ms). Every beat fails once it is passed. */
  readonly deadline: number;
}

/**
 * Create a budget for one gesture, `limitMs` from now (default
 * `DRAG_SETTLE_LIMIT_MS`).
 */
export function dragBudget(limitMs: number = DRAG_SETTLE_LIMIT_MS): DragBudget {
  return { deadline: Date.now() + limitMs };
}

/** Options shared by the gesture helpers below. */
export interface DragGestureOptions {
  /**
   * Runs with the pointer over the target and the drop still pending, for
   * specs that inspect highlights mid-gesture.
   */
  readonly midDrag?: () => void | Promise<void>;
  /** Overrides `DRAG_SETTLE_LIMIT_MS` (used by the failure-path spec). */
  readonly limitMs?: number;
  /**
   * Shared deadline for a gesture split across several calls; a fresh budget
   * (`limitMs`, else `DRAG_SETTLE_LIMIT_MS`) is used when omitted.
   */
  readonly budget?: DragBudget;
}

/**
 * Dispatch a native DOM pointer event at a scene coordinate.
 *
 * Mapped through the canvas' client rect exactly as the browser delivers a real
 * pointer event, so Phaser's own input plumbing runs (a synthetic
 * `gameObject.emit` would bypass it).
 */
export function dispatchDragPointer(
  scene: TheRisingScene,
  type: PointerType,
  point: DragPoint,
): void {
  const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
  const rect = canvas.getBoundingClientRect();
  canvas.dispatchEvent(new MouseEvent(type, {
    clientX: rect.left + (point.x / scene.scale.width) * rect.width,
    clientY: rect.top + (point.y / scene.scale.height) * rect.height,
    bubbles: true,
    cancelable: true,
    view: window,
    button: 0,
  }));
}

/** Wait for one animation frame, with a timer arm for a starved frame loop. */
export function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      resolve();
    };
    timer = setTimeout(finish, FRAME_WAIT_CEILING_MS);
    requestAnimationFrame(finish);
  });
}

/** Poll `predicate` until `budget` runs out; returns the final predicate value. */
async function waitForGestureCondition(
  predicate: () => boolean,
  budget: DragBudget,
): Promise<boolean> {
  while (Date.now() < budget.deadline) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, DRAG_POLL_INTERVAL_MS));
  }
  return predicate();
}

/** The budget a call runs under: the caller's, else a fresh one. */
function gestureBudget(options: DragGestureOptions): DragBudget {
  return options.budget ?? dragBudget(options.limitMs ?? DRAG_SETTLE_LIMIT_MS);
}

/** The configured ceiling a call reports in its failure message (ms). */
function gestureLimitMs(options: DragGestureOptions): number {
  return options.limitMs ?? DRAG_SETTLE_LIMIT_MS;
}

/**
 * The hand index whose resting slot sits under `from`, or `-1`.
 *
 * Used only to find the pressed card's settle tween; board-stack and
 * discard-pile drags have no hand card and settle on `isCardDragInFlight`.
 */
function pressedHandIndex(scene: TheRisingScene, from: DragPoint): number {
  const view = scene.boardRenderer.handView;
  for (let index = 0; index < view.getSprites().length; index += 1) {
    const base = view.getBasePosition(index);
    if (!base) continue;
    if (
      Math.abs(base.x - from.x) <= HAND_REST_MATCH_TOLERANCE_PX
      && Math.abs(base.y - from.y) <= HAND_REST_MATCH_TOLERANCE_PX
    ) {
      return index;
    }
  }
  return -1;
}

/** The hand sprite under a press point (the card a gesture picked up), if any. */
function pressedHandSprite(
  scene: TheRisingScene,
  from: DragPoint,
): Phaser.GameObjects.GameObject | undefined {
  const view = scene.boardRenderer.handView;
  const index = pressedHandIndex(scene, from);
  return index >= 0 ? view.getSprites()[index] : undefined;
}

/** The "a drag is in flight" observable — payload-agnostic (hand and stack). */
function dragInFlight(scene: TheRisingScene): () => boolean {
  return () => scene.turnController.isCardDragInFlight;
}

/**
 * Press at `from` and drive the pointer past the drag threshold until the
 * gesture is provably in flight.
 *
 * Throws when the gesture never starts: a coalesced press + move must not be
 * left asserting on a board that never saw a drag.
 *
 * Returns the budget the gesture ran under so a split gesture
 * (`startDragGesture` … `releaseDragGesture`) can pass it to the release and
 * keep the *whole* gesture inside one ceiling.
 */
export async function startDragGesture(
  scene: TheRisingScene,
  from: DragPoint,
  options: DragGestureOptions = {},
): Promise<DragBudget> {
  const budget = gestureBudget(options);
  const started = dragInFlight(scene);

  dispatchDragPointer(scene, 'mousedown', from);
  await nextFrame();

  // Nudge past the manager's 5 px threshold and repeat the move (a real
  // gesture is a stream of moves) until the drag actually follows the pointer.
  while (!started()) {
    if (Date.now() >= budget.deadline) {
      // Release so a stuck press does not leak into the next spec.
      dispatchDragPointer(scene, 'mouseup', from);
      throw new Error(
        `[drag-gesture] the synthetic drag from (${from.x}, ${from.y}) never started `
        + `within ${gestureLimitMs(options)} ms: no drag reached in-flight state. A starved frame `
        + 'loop can coalesce the press and the move into one frame; the spec must '
        + 'fail loudly rather than assert on a board that never saw a drag.',
      );
    }
    dispatchDragPointer(scene, 'mousemove', { x: from.x + 12, y: from.y });
    await nextFrame();
  }

  return budget;
}

/** Move the in-flight pointer to `to` and let the scene process it. */
export async function moveDragPointer(
  scene: TheRisingScene,
  to: DragPoint,
): Promise<void> {
  dispatchDragPointer(scene, 'mousemove', to);
  await nextFrame();
}

/**
 * Release at `to` and wait for the gesture's outcome.
 *
 * `from` is the original press point (used to detect a hand-card source so the
 * snap-back / reorder tween is awaited). Both waits share the gesture's one
 * budget, so a wedged loop fails inside `DRAG_SETTLE_LIMIT_MS` rather than
 * paying a fresh ceiling per wait.
 */
export async function releaseDragGesture(
  scene: TheRisingScene,
  from: DragPoint,
  to: DragPoint,
  options: DragGestureOptions = {},
): Promise<void> {
  const budget = gestureBudget(options);
  const started = dragInFlight(scene);

  dispatchDragPointer(scene, 'mouseup', to);

  if (!(await waitForGestureCondition(() => !started(), budget))) {
    throw new Error(
      `[drag-gesture] the drag released at (${to.x}, ${to.y}) never ended within `
      + `${gestureLimitMs(options)} ms: the drag manager kept it in flight.`,
    );
  }

  // The gesture is not over when the drag ends: a refused drop reports its
  // reason from the snap-back tween's completion (`DEFAULT_SNAP_BACK_DURATION`,
  // 200 ms of *tween* time) and a hand reorder settles over
  // `REORDER_ANIMATION_MS` (240 ms). Those tweens only advance with the frame
  // loop, so wait for the pressed card's tweens to finish instead of assuming
  // a fixed 250 ms is enough. Position polling cannot do this: `onDragEnd`
  // restores the fan to its resting slots synchronously, before the tween
  // (and its `onIllegal` callback) has run.
  const pressed = pressedHandSprite(scene, from);
  if (pressed) {
    const settled = await waitForGestureCondition(
      () => scene.tweens.getTweensOf(pressed).every((tween) => !tween.isPlaying()),
      budget,
    );
    if (!settled) {
      throw new Error(
        `[drag-gesture] the pressed card's settle tween (snap-back/reorder) never `
        + `finished within ${gestureLimitMs(options)} ms after release.`,
      );
    }
  }

}

/**
 * Drive a complete press → move → release drag from `from` to `to`.
 *
 * Completion-driven: the press waits for a real drag to start, the release
 * waits for the drag to end and the pressed hand card (if any) to settle. The
 * whole gesture shares one budget, so its worst case stays inside
 * `DRAG_SETTLE_LIMIT_MS` and below the browser project's `testTimeout`.
 */
export async function dragGesture(
  scene: TheRisingScene,
  from: DragPoint,
  to: DragPoint,
  options: DragGestureOptions = {},
): Promise<void> {
  // One deadline for every beat: a wedged loop fails once, inside the ceiling.
  const budget = gestureBudget(options);
  const shared: DragGestureOptions = { ...options, budget };
  await startDragGesture(scene, from, shared);
  await moveDragPointer(scene, to);
  // The mid-gesture hook runs with the pointer over the target and the drop
  // still pending, matching the split press/move/assert/release sequences it
  // replaces.
  if (options.midDrag) await options.midDrag();
  await releaseDragGesture(scene, from, to, shared);
}
