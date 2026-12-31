/**
 * Bounded waits for Phaser scene update ticks.
 *
 * Phaser's scene `UPDATE` event is emitted from the game loop, which is driven
 * by `requestAnimationFrame`. A loaded host can starve that loop (or the scene
 * may already have been destroyed), so a bare
 * `scene.events.once('update', ...)` never settles — the spec hangs until the
 * browser-stage wall-clock abort (exit 124) instead of failing
 * (RISE-0MXM676ZB005RKO5).
 *
 * Every wait here therefore races the `UPDATE` event against a wall-clock
 * ceiling and fails loudly with a `[scene-frames]` diagnostic naming the
 * starvation failure mode when it elapses. The ceiling is far above a healthy
 * frame cadence and below the browser project's configured `testTimeout`
 * (240 s, `vite.config.ts`), so a stuck frame loop surfaces as this
 * diagnostic rather than an opaque timeout or a hang.
 *
 * The scene surface is structurally typed (no Phaser import) so the bound is
 * unit-testable in the node `unit` project against a fake event source.
 *
 * @module tests/helpers/sceneFrames
 */

/**
 * The event Phaser emits on a scene's `events` emitter for each update tick
 * (`Phaser.Scenes.Events.UPDATE`).
 */
export const SCENE_UPDATE_EVENT = 'update';

/**
 * Wall-clock ceiling (ms) for the whole requested sequence of `UPDATE` ticks.
 *
 * Three ticks at a healthy 60 fps cadence take ~50 ms; 30 s is ~600x that and
 * stays below the browser project's configured `testTimeout` (240 s,
 * `vite.config.ts`), so a starved frame loop fails with this diagnostic
 * instead of hanging.
 */
export const SCENE_FRAMES_CEILING_MS = 30_000;

/** The minimal Phaser event-emitter surface the bounded wait needs. */
export interface SceneUpdateEvents {
  once(event: string, listener: () => void): unknown;
  off(event: string, listener: () => void): unknown;
}

/** The minimal scene shape the bounded wait needs. */
export interface SceneUpdateSource {
  readonly events: SceneUpdateEvents;
}

/** Options for {@link waitForSceneFrames}. */
export interface SceneFramesOptions {
  /** Wall-clock ceiling (ms) for the whole sequence (default {@link SCENE_FRAMES_CEILING_MS}). */
  readonly ceilingMs?: number;
  /** Event name carrying an update tick (default {@link SCENE_UPDATE_EVENT}). */
  readonly updateEvent?: string;
}

function frameStarvationError(
  completed: number,
  frames: number,
  ceilingMs: number,
  eventName: string,
): Error {
  return new Error(
    `[scene-frames] the scene emitted ${completed} of ${frames} '${eventName}' `
    + `ticks within ${ceilingMs} ms — the frame loop is starved or the scene `
    + 'was destroyed. A spec must fail loudly here instead of hanging.',
  );
}

/** Wait for one `UPDATE` tick, bounded by `remainingMs`. */
function waitForOneUpdate(
  scene: SceneUpdateSource,
  eventName: string,
  remainingMs: number,
  timeoutError: () => Error,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const cleanup = (): void => {
      clearTimeout(timer);
      scene.events.off(eventName, onUpdate);
    };
    const onUpdate = (): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(timeoutError());
    }, remainingMs);
    scene.events.once(eventName, onUpdate);
  });
}

/**
 * Wait for `frames` Phaser scene update ticks, bounded by a wall-clock ceiling.
 *
 * Resolves as soon as the ticks have been emitted. Rejects with a
 * `[scene-frames]` diagnostic if the ceiling elapses first — the frame loop is
 * starved or the scene was destroyed — and removes its listener so a wedged
 * scene is not left wired to a dead wait.
 */
export async function waitForSceneFrames(
  scene: SceneUpdateSource,
  frames = 1,
  options: SceneFramesOptions = {},
): Promise<void> {
  const ceilingMs = options.ceilingMs ?? SCENE_FRAMES_CEILING_MS;
  const eventName = options.updateEvent ?? SCENE_UPDATE_EVENT;
  if (!Number.isInteger(frames) || frames < 0) {
    throw new RangeError(
      `waitForSceneFrames: frames must be a non-negative integer, got ${String(frames)}`,
    );
  }
  if (!Number.isFinite(ceilingMs) || ceilingMs <= 0) {
    throw new RangeError(
      `waitForSceneFrames: ceilingMs must be a positive finite number, got ${String(ceilingMs)}`,
    );
  }

  const deadline = Date.now() + ceilingMs;
  for (let tick = 0; tick < frames; tick += 1) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw frameStarvationError(tick, frames, ceilingMs, eventName);
    }
    await waitForOneUpdate(scene, eventName, remainingMs, () =>
      frameStarvationError(tick, frames, ceilingMs, eventName));
  }
}
