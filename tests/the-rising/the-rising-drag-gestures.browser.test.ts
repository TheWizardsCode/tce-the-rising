/**
 * `dragGestures` support module — failure-path browser spec.
 *
 * The completion-driven drag helper is only safe if a gesture that never
 * starts fails **loudly**: on a starved frame loop a coalesced press + move
 * used to leave a spec asserting on a board that never saw a drag, passing
 * vacuously. This spec pins the opposite — the helper throws a diagnostic that
 * names the starvation failure mode instead of resolving.
 *
 * The positive path (a real drag starts and settles) is exercised by every
 * migrated drag in `the-rising-interaction.browser.test.ts`, so it is not
 * duplicated here; this file only owns the helper's failure contract
 * (RISE-0MXHG3T32005V1FY).
 */
import { afterEach, describe, expect, it } from 'vitest';
import Phaser from 'phaser';
import { TheRisingScene, THERISING_SCENE_KEY } from '../../src/scenes/TheRisingScene';
import { waitForSceneBounded } from '../helpers/sceneBoot';
import { destroyPhaserGame } from '@core-tests/helpers/phaserCanvasPool';
import { dragGesture } from './dragGestures';

describe('dragGestures — failure path', () => {
  let game: Phaser.Game | null = null;

  afterEach(() => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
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
    return game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
  }

  it('a gesture that never starts a drag fails loudly instead of passing vacuously', async () => {
    const scene = await bootScene();

    // Press on the empty arena corner — no draggable object is under it — so
    // the drag manager never reports a drag in flight.
    await expect(
      dragGesture(
        scene,
        { x: 8, y: 8 },
        { x: 200, y: 120 },
        { limitMs: 400 },
      ),
    ).rejects.toThrow(/never started[\s\S]*starved frame loop/);

    // The failed gesture is not left pressed: the helper released the pointer.
    expect(scene.turnController.isCardDragInFlight).toBe(false);
  });
});
