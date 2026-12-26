/**
 * Pins the bounded scene-frame wait used by the browser specs
 * (RISE-0MXM676ZB005RKO5).
 *
 * The failure mode this excludes is a starved frame loop: a bare
 * `scene.events.once('update', ...)` never settles while the RAF-driven game
 * loop is starved, hanging the browser stage until its wall-clock abort. The
 * wait must therefore resolve on real ticks and *fail loudly within its
 * ceiling* when no tick arrives (if the bound were ever removed, the
 * never-emitting case would hang and time the test out).
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SCENE_FRAMES_CEILING_MS,
  SCENE_UPDATE_EVENT,
  waitForSceneFrames,
  type SceneUpdateSource,
} from './sceneFrames';

const CONFIG = path.join(__dirname, '../../vite.config.ts');

/**
 * The browser project's `testTimeout` (ms), parsed from the vite config text
 * (same shape as `tests/the-rising/drag-gestures-budget.test.ts`). The pin
 * asserts against the configured budget, not a hard-coded figure, so raising
 * the budget (RISE-0MY3ZVNVW0073CWU: 60 000 -> 240 000) never silently
 * invalidates this contract.
 */
function browserProjectTestTimeoutMs(config: string): number {
  const start = config.indexOf("name: 'browser'");
  expect(
    start,
    "vite.config.ts must declare a project named 'browser'",
  ).toBeGreaterThanOrEqual(0);
  const match = /testTimeout:\s*([\d_]+)/.exec(config.slice(start));
  expect(match, "the browser project's testTimeout must be readable").toBeTruthy();
  return Number(match![1]!.replace(/_/g, ''));
}

/** A minimal fake Phaser scene events emitter with `once`/`off` semantics. */
function fakeScene(): {
  scene: SceneUpdateSource;
  emit: (event: string) => void;
  listenerCount: (event: string) => number;
} {
  const listeners = new Map<string, Set<() => void>>();
  const scene: SceneUpdateSource = {
    events: {
      once(event, listener) {
        let bucket = listeners.get(event);
        if (!bucket) {
          bucket = new Set();
          listeners.set(event, bucket);
        }
        bucket.add(listener);
      },
      off(event, listener) {
        listeners.get(event)?.delete(listener);
      },
    },
  };
  const emit = (event: string): void => {
    const bucket = listeners.get(event);
    if (!bucket) return;
    for (const listener of [...bucket]) {
      // `once` semantics: the listener is removed as it fires.
      bucket.delete(listener);
      listener();
    }
  };
  return {
    scene,
    emit,
    listenerCount: (event) => listeners.get(event)?.size ?? 0,
  };
}

describe('waitForSceneFrames', () => {
  it('resolves as soon as the requested UPDATE ticks arrive, not at the ceiling', async () => {
    const { scene, emit } = fakeScene();
    const startedAt = Date.now();

    const wait = waitForSceneFrames(scene, 3, { ceilingMs: 30_000 });
    const interval = setInterval(() => emit(SCENE_UPDATE_EVENT), 2);
    try {
      await wait;
    } finally {
      clearInterval(interval);
    }

    expect(Date.now() - startedAt).toBeLessThan(5_000);
    expect(scene.events).toBeDefined();
  });

  it('fails loudly with a scene-frames diagnostic when the frame loop never ticks', async () => {
    const { scene, listenerCount } = fakeScene();
    const startedAt = Date.now();

    await expect(
      waitForSceneFrames(scene, 3, { ceilingMs: 30 }),
    ).rejects.toThrow(
      /\[scene-frames\] the scene emitted 0 of 3 'update' ticks within 30 ms/,
    );
    // Bounded: the rejection lands at the ceiling rather than hanging.
    expect(Date.now() - startedAt).toBeLessThan(5_000);
    // A wedged scene is not left wired to a dead wait.
    expect(listenerCount(SCENE_UPDATE_EVENT)).toBe(0);
  });

  it('names how many ticks arrived before the frame loop starved', async () => {
    const { scene, emit } = fakeScene();

    const wait = waitForSceneFrames(scene, 3, { ceilingMs: 80 });
    setTimeout(() => emit(SCENE_UPDATE_EVENT), 2);
    setTimeout(() => emit(SCENE_UPDATE_EVENT), 8);

    await expect(wait).rejects.toThrow(
      /\[scene-frames\] the scene emitted 2 of 3 'update' ticks within 80 ms/,
    );
  });

  it('keeps the default ceiling below the browser project testTimeout', () => {
    expect(SCENE_FRAMES_CEILING_MS).toBeGreaterThan(0);
    expect(SCENE_FRAMES_CEILING_MS).toBeLessThan(
      browserProjectTestTimeoutMs(fs.readFileSync(CONFIG, 'utf8')),
    );
  });

  it('rejects an invalid frame count or ceiling instead of waiting unbounded', async () => {
    const { scene } = fakeScene();

    await expect(waitForSceneFrames(scene, -1)).rejects.toBeInstanceOf(RangeError);
    await expect(
      waitForSceneFrames(scene, 1, { ceilingMs: 0 }),
    ).rejects.toBeInstanceOf(RangeError);
    await expect(
      waitForSceneFrames(scene, 1, { ceilingMs: Number.POSITIVE_INFINITY }),
    ).rejects.toBeInstanceOf(RangeError);
  });
});
