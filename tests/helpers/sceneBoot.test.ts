/**
 * Pins the timer guard around the frame-driven scene boot wait
 * (RISE-0MXM676ZB005RKO5).
 *
 * `waitForScene` settles on animation frames; a starved frame loop would leave
 * it pending forever. The guard is a wall-clock timer, so it must fire even
 * when the wrapped promise never settles, and it must stay longer than the
 * helper's own timeout so the helper's retryable `did not become active within`
 * rejection remains the primary slow-boot failure.
 */
import { describe, expect, it } from 'vitest';
import {
  guardSceneBoot,
  sceneBootGuardMs,
  SCENE_BOOT_GUARD_MARGIN_MS,
} from './sceneBootGuard';

describe('scene boot guard', () => {
  it('sits above the waitForScene timeout so the retryable rejection still wins', () => {
    expect(sceneBootGuardMs(90_000)).toBe(90_000 + SCENE_BOOT_GUARD_MARGIN_MS);
    expect(sceneBootGuardMs(20_000)).toBeGreaterThan(20_000);
  });

  it('bounds a boot promise that never settles, on a timer rather than a frame', async () => {
    const startedAt = Date.now();
    // Simulates waitForScene left pending by a starved requestAnimationFrame
    // loop: never resolves, never rejects.
    const starvedBoot = new Promise<void>(() => {});

    await expect(
      guardSceneBoot(
        starvedBoot,
        'scene "TheRisingScene" boot',
        30,
        () => 'active=false',
      ),
    ).rejects.toThrow(
      /scene "TheRisingScene" boot did not complete within \d+ms \(observed active=false\)/,
    );
    // The guard is the boot timeout plus its margin (5 s): it rejects there
    // rather than leaving the never-settling promise to hang the run.
    expect(Date.now() - startedAt).toBeLessThan(8_000);
  });

  it('propagates the helper rejection (the retryable scene-boot signature) unchanged', async () => {
    const slowBoot = new Promise<void>((_resolve, reject) => {
      setTimeout(
        () =>
          reject(
            new Error(
              'Scene "TheRisingScene" did not become active within 20000ms — ' +
                'this is usually host contention',
            ),
          ),
        2,
      );
    });

    await expect(
      guardSceneBoot(slowBoot, 'scene "TheRisingScene" boot', 20_000),
    ).rejects.toThrow(/did not become active within 20000ms/);
  });
});
