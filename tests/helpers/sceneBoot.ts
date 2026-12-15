/**
 * Bounded wrapper around the core `waitForScene` boot helper
 * (RISE-0MXM676ZB005RKO5).
 *
 * `waitForScene` polls the scene's active state via `requestAnimationFrame`
 * and, once active, awaits three nested animation frames. A loaded host can
 * starve that frame loop, leaving the promise pending forever. The timer guard
 * in `./sceneBootGuard` bounds the wait while preserving the helper's
 * retryable `did not become active within` rejection.
 *
 * @module tests/helpers/sceneBoot
 */

import type Phaser from 'phaser';
import { waitForScene } from '@core-tests/helpers/waitForScene';
import { guardSceneBoot } from './sceneBootGuard';

export {
  SCENE_BOOT_GUARD_MARGIN_MS,
  sceneBootGuardMs,
  guardSceneBoot,
} from './sceneBootGuard';

/**
 * Wait for a Phaser scene to boot, bounded by a timer guard that fires even
 * when the frame loop is starved.
 */
export async function waitForSceneBounded(
  game: Phaser.Game,
  sceneKey: string,
  timeoutMs = 20_000,
): Promise<void> {
  await guardSceneBoot(
    waitForScene(game, sceneKey, timeoutMs),
    `scene "${sceneKey}" boot`,
    timeoutMs,
    () => {
      const scene = game.scene.getScene(sceneKey) as
        | (Phaser.Scene & { sys: Phaser.Scenes.Systems })
        | null;
      return `active=${scene ? scene.sys.isActive() : false}`;
    },
  );
}
