/**
 * 1916: The Rising — the face-off presentation capture helper itself
 * (RISE-0MX0HVOMS0079JFA, child RISE-0MX0ONWEH002F399).
 *
 * The helper is only useful if its facts are trustworthy: it must report the
 * depth of every staged display object, the targets and duration of every tween,
 * leave the scene exactly as it found it, and stay inert when a scene exposes no
 * factory (a headless harness). These specs pin that contract without any game
 * code, so a future change to the helper cannot silently stop measuring.
 *
 * @module tests/the-rising/faceOffPresentationCapture.test
 */
import { describe, expect, it } from 'vitest';
import {
  capturedDepths,
  captureFaceOffPresentation,
  countPaintedAt,
  faceOffMarkerDepths,
} from './faceOffPresentationCapture';

/** A display-object double: it records the depth it is given, like a Phaser object. */
function stagedDouble(): { readonly depths: number[]; setDepth: (value: number) => void } {
  const depths: number[] = [];
  return {
    depths,
    setDepth: (value: number): void => {
      depths.push(value);
    },
  };
}

/** A display-object double, as the factories return it. */
type StagedDouble = ReturnType<typeof stagedDouble>;

/** A scene double shaped like the ones the animator/controller specs build. */
function fakeScene(strokes: StagedDouble[] = []) {
  let next = 0;
  return {
    add: {
      graphics: (..._args: unknown[]): StagedDouble => strokes[next++] ?? stagedDouble(),
      container: (..._args: unknown[]): StagedDouble => stagedDouble(),
    },
    tweens: {
      add: (_config: unknown): void => undefined,
    },
  };
}

describe('face-off presentation capture', () => {
  it('reports the depth of every staged display object, graphics and container alike', () => {
    const scene = fakeScene([stagedDouble(), stagedDouble()]);
    const capture = captureFaceOffPresentation(scene);

    const first = scene.add.graphics() as ReturnType<typeof stagedDouble>;
    first.setDepth(50);
    const second = scene.add.graphics() as ReturnType<typeof stagedDouble>;
    second.setDepth(50);
    const panel = scene.add.container(0, 0) as ReturnType<typeof stagedDouble>;
    panel.setDepth(50);

    capture.restore();

    expect(capturedDepths(capture)).toEqual([50, 50, 50]);
    expect(capture.depths.map((fact) => fact.kind)).toEqual([
      'graphics',
      'graphics',
      'container',
    ]);
    expect(countPaintedAt(capture, 50)).toBe(3);
  });

  it('reports every tween\'s targets and duration, and only the numeric durations', () => {
    const scene = fakeScene();
    const capture = captureFaceOffPresentation(scene);
    const stroke = stagedDouble();

    scene.tweens.add({ targets: stroke, alpha: 0, duration: 210 });
    scene.tweens.add({ targets: 'defender', duration: 210, y: -40 });
    // A tween with no duration (a delayed call shape) reports none.
    scene.tweens.add({ targets: stroke, alpha: 1 });

    capture.restore();

    expect(capture.tweens).toHaveLength(3);
    expect(capture.tweens[0]).toMatchObject({ targets: stroke, duration: 210 });
    expect(capture.tweens[1]).toMatchObject({ targets: 'defender', duration: 210 });
    expect(capture.tweens[2]).toMatchObject({ targets: stroke, duration: null });
    // The whole config is kept, so a spec can drive the beat it scheduled.
    expect(capture.tweens[0]!.config).toMatchObject({ duration: 210 });
    expect(capture.tweenDurations).toEqual([210, 210]);
  });

  it('leaves the scene exactly as it found it, and restoring twice is harmless', () => {
    const scene = fakeScene();
    const graphics = scene.add.graphics;
    const container = scene.add.container;
    const tweenAdd = scene.tweens.add;

    const capture = captureFaceOffPresentation(scene);
    expect(scene.add.graphics).not.toBe(graphics);
    capture.restore();
    capture.restore();

    expect(scene.add.graphics).toBe(graphics);
    expect(scene.add.container).toBe(container);
    expect(scene.tweens.add).toBe(tweenAdd);
  });

  it('stays inert when the scene exposes no graphics/container/tween factories', () => {
    const capture = captureFaceOffPresentation({});
    expect(capture.depths).toEqual([]);
    expect(capture.tweens).toEqual([]);
    expect(() => capture.restore()).not.toThrow();
  });

  it('reads a real display object\'s depth (a browser scene stores it, a double spies on it)', () => {
    // A real Phaser-like object stores the depth it is given rather than
    // recording a spy call; the capture must still report it.
    const real = {
      depth: 0,
      setDepth(this: { depth: number }, value: number) {
        this.depth = value;
        return this;
      },
    };
    const scene = {
      add: { graphics: (..._args: unknown[]) => real },
    };
    const capture = captureFaceOffPresentation(scene);

    const staged = scene.add.graphics() as unknown as typeof real;
    staged.setDepth(50);
    capture.restore();

    expect(capturedDepths(capture)).toEqual([50]);
  });

  it('reports the result-marker depths from the shared constants, not a local copy', () => {
    const depths = faceOffMarkerDepths();

    // The two result markers share the arena result layer, which sits above the
    // backdrop (30) and the row cards (40) — the ordering the visible draw needs.
    expect(depths.slash).toBe(depths.indication);
    expect(depths.slash).toBeGreaterThan(depths.backdrop);
    expect(depths.slash).toBeGreaterThan(depths.row);
  });
});
