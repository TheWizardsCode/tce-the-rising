/**
 * 1916: The Rising — face-off presentation fact capture
 * (RISE-0MX0HVOMS0079JFA, child RISE-0MX0ONWEH002F399).
 *
 * A face-off's result is only *visible* if the display objects it stages paint
 * above the opaque arena stage and the beat it plays lasts long enough to read.
 * Both facts are observable from outside the presentation: every staged display
 * object reports the depth it was given through `setDepth`, and every tween
 * reports its `targets` and `duration` when it is scheduled.
 *
 * This module is that measuring apparatus. One helper wraps a scene's
 * `add.graphics`, `add.container` and `tweens.add` factories for the duration of
 * one animated step and reports
 *
 * - the depth of **every** staged display object it observed, and
 * - the `targets` and `duration` of **every** tween it observed,
 *
 * then puts the factories back. It is deliberately free of any Phaser import (it
 * only needs the shapes it wraps), so the same helper serves the Node animator
 * specs (whose scene is a set of `vi.fn` doubles) and the browser specs (whose
 * scene is a real Phaser scene) without a second implementation.
 *
 * The helper is deterministic and side-effect free beyond the wrap/restore pair:
 * it never boots a scene, never plays a beat and never infers a fact the
 * presentation did not actually stage.
 *
 * **Reusability notes.**
 *
 * - The animator specs' doubles (`scene.add.graphics`/`add.container` returning
 *   objects with a `setDepth` spy, `scene.tweens.add` a spy) are satisfied
 *   directly: the returned doubles' depths are read back from their spy calls.
 * - The browser spec wraps the **real** Phaser factories, so the helper records
 *   a live object's depth as it is painted (a stroke is destroyed at the end of
 *   its beat, so the recorded value is the only surviving evidence).
 * - In the per-archetype path chart the animator is a double that never stages a
 *   display object, so a chart cell captures no depths; there the helper's
 *   {@link faceOffMarkerDepths} gives the chart the depths it must record
 *   (documented fallback: read the shared constants rather than invent facts).
 *
 * @module tests/the-rising/faceOffPresentationCapture
 */
import {
  RISING_ARENA_BACKDROP_DEPTH,
  RISING_ARENA_ROW_DEPTH,
  RISING_FACE_OFF_RESULT_DEPTH,
} from '../../src/scenes/TheRisingConstants';

/** One observed `setDepth` value, in the order the presentation painted it. */
export interface FaceOffDepthFact {
  /** The depth the display object was given. */
  readonly depth: number;
  /** Which factory staged the object (`graphics` for a stroke, `container` for a panel). */
  readonly kind: 'graphics' | 'container';
}

/** One observed tween, in the shape a presentation assertion reads. */
export interface FaceOffTweenFact {
  /** The tween's `targets` exactly as the presentation passed them. */
  readonly targets: unknown;
  /** The tween's `duration` in ms, or `null` when it scheduled none. */
  readonly duration: number | null;
  /**
   * The whole config the presentation passed, so a spec can drive the beat (fire
   * its `onComplete`) without reaching into a replaced tween factory.
   */
  readonly config: unknown;
}

/** Everything one captured step staged, plus the callback that puts the scene back. */
export interface FaceOffPresentationFacts {
  /** Every `setDepth` the step painted, in paint order. */
  readonly depths: readonly FaceOffDepthFact[];
  /** Every tween the step scheduled, in scheduling order. */
  readonly tweens: readonly FaceOffTweenFact[];
  /** Every tween duration in ms (the numeric durations only), in scheduling order. */
  readonly tweenDurations: readonly number[];
  /** Put every wrapped factory back the way it was. Idempotent. */
  restore(): void;
}

/**
 * The depths a face-off's result markers must occupy, read from the shared
 * constants (never re-declared here).
 *
 * `slash` and `indication` are the two result markers — the stroke per struck
 * card and the `WON` / `LOST` / `DRAWN` panel. Both paint at the arena result
 * layer, so both must sit above the arena backdrop and the row cards for a
 * staged draw to be visible.
 */
export function faceOffMarkerDepths(): {
  readonly slash: number;
  readonly indication: number;
  readonly backdrop: number;
  readonly row: number;
} {
  return {
    slash: RISING_FACE_OFF_RESULT_DEPTH,
    indication: RISING_FACE_OFF_RESULT_DEPTH,
    backdrop: RISING_ARENA_BACKDROP_DEPTH,
    row: RISING_ARENA_ROW_DEPTH,
  };
}

/** The minimal scene surface the capture wraps (a Phaser scene or a spec double). */
export interface CaptureableScene {
  readonly add?: {
    graphics?: (...args: unknown[]) => unknown;
    container?: (...args: unknown[]) => unknown;
  };
  readonly tweens?: {
    add?: (config: unknown) => unknown;
  };
}

/** A display object that may expose a recording or real `setDepth`. */
interface DepthSetting {
  setDepth?: unknown;
}

/** A `vi.fn`-style spy, as much of it as the capture needs. */
interface SpyCalls {
  mock?: { calls: readonly unknown[][] };
}

const DEPTH_SPY = Symbol('faceOffCapture.depthSpy');

/**
 * Read a display object's painted depth.
 *
 * A spec double records through a `setDepth` spy; a real display object stores
 * the value it was given (and its `setDepth` is wrapped, so the argument is in
 * the spy list). Both are covered, so a caller never has to know which it holds.
 */
function paintedDepth(target: DepthSetting, recorded: number[]): number | undefined {
  const spy = (target.setDepth as unknown as SpyCalls | undefined)?.mock;
  const last = spy?.calls[spy.calls.length - 1]?.[0];
  if (typeof last === 'number') return last;
  const stored = (target as { depth?: unknown }).depth;
  if (typeof stored === 'number') return stored;
  return recorded[recorded.length - 1];
}

/**
 * Capture one animated face-off step's presentation facts.
 *
 * Wraps `scene.add.graphics`, `scene.add.container` and `scene.tweens.add`; each
 * wrapped factory behaves exactly as the original (same arguments, same return
 * value), it only observes. Call {@link FaceOffPresentationFacts.restore} when
 * the step is over.
 *
 * @param scene - the scene (or scene double) the presentation paints through.
 */
export function captureFaceOffPresentation(
  scene: CaptureableScene,
): FaceOffPresentationFacts {
  const depths: FaceOffDepthFact[] = [];
  const tweens: FaceOffTweenFact[] = [];
  const restores: Array<() => void> = [];

  const wrapFactory = (kind: 'graphics' | 'container'): void => {
    const add = scene.add as Record<string, unknown> | undefined;
    const original = add?.[kind];
    if (typeof original !== 'function') return;
    const factory = original as (...args: unknown[]) => unknown;
    add![kind] = (...args: unknown[]): unknown => {
      // Apply on the factory itself: a Phaser factory resolves its scene and
      // display list from `this`, so a bare call would detach it.
      const staged = factory.apply(add, args);
      observeDepth(staged, kind);
      return staged;
    };
    restores.push(() => {
      add![kind] = factory;
    });
  };

  const observeDepth = (staged: unknown, kind: 'graphics' | 'container'): void => {
    if (!staged || typeof staged !== 'object') return;
    const target = staged as DepthSetting;
    const originalSetDepth = target.setDepth;
    if (typeof originalSetDepth !== 'function') return;
    // Guard against a double-wrap of the same object (the presentation may
    // stage an object once; a second wrap would double-count every depth).
    if ((target as Record<symbol, unknown>)[DEPTH_SPY] === true) return;
    (target as Record<symbol, unknown>)[DEPTH_SPY] = true;
    const recorded: number[] = [];
    const setDepth = originalSetDepth as (value: number) => unknown;
    target.setDepth = (value: number): unknown => {
      recorded.push(value);
      const result = setDepth.call(target, value);
      const depth = paintedDepth(target, recorded);
      if (typeof depth === 'number') depths.push({ depth, kind });
      return result;
    };
  };

  wrapFactory('graphics');
  wrapFactory('container');

  const tweensOwner = scene.tweens as Record<string, unknown> | undefined;
  const originalAdd = tweensOwner?.add;
  if (typeof originalAdd === 'function') {
    const add = originalAdd as (config: unknown) => unknown;
    tweensOwner!.add = (config: unknown): unknown => {
      if (config && typeof config === 'object') {
        const record = config as { targets?: unknown; duration?: unknown };
        const duration = typeof record.duration === 'number' ? record.duration : null;
        tweens.push({ targets: record.targets, duration, config });
      }
      // Same receiver rule as the add factories: Phaser's tween manager writes
      // through `this`.
      return add.apply(tweensOwner, [config]);
    };
    restores.push(() => {
      tweensOwner!.add = add;
    });
  }

  return {
    depths,
    tweens,
    // A getter, not a snapshot: the capture is created before the step plays, so
    // the duration list must reflect the tweens scheduled since.
    get tweenDurations(): readonly number[] {
      return tweens
        .map((tween) => tween.duration)
        .filter((duration): duration is number => typeof duration === 'number');
    },
    restore: (): void => {
      while (restores.length > 0) restores.pop()!();
    },
  };
}

/** The depths a capture recorded, in paint order (a convenience for assertions). */
export function capturedDepths(facts: FaceOffPresentationFacts): readonly number[] {
  return facts.depths.map((fact) => fact.depth);
}

/** How many staged objects were painted at `depth`. */
export function countPaintedAt(facts: FaceOffPresentationFacts, depth: number): number {
  return facts.depths.filter((fact) => fact.depth === depth).length;
}
