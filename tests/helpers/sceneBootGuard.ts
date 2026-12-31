/**
 * Timer-based guard for the frame-driven scene boot wait
 * (RISE-0MXM676ZB005RKO5).
 *
 * `waitForScene` (`core/tests/helpers/waitForScene.ts`) settles on
 * `requestAnimationFrame`; a starved frame loop leaves it pending forever. This
 * guard races the boot promise against a wall-clock timer (which fires even
 * when the frame loop is starved) and fails loudly with a diagnostic instead of
 * letting the spec hang until the browser-stage wall-clock abort (exit 124).
 *
 * The guard is deliberately longer than the helper's own timeout so the
 * helper's `did not become active within` rejection — the retry runner's
 * scene-boot signature (CG-0MXJ3IC3600338FK) — still wins on a genuinely slow
 * boot; the guard only fires when the helper itself cannot make progress.
 *
 * Kept free of Phaser imports so the bound is unit-testable in the node `unit`
 * project; the browser-only `waitForSceneBounded` wrapper lives in
 * `./sceneBoot`.
 *
 * @module tests/helpers/sceneBootGuard
 */

import { waitForBounded } from './waitForBounded';

/**
 * Margin (ms) the outer guard allows `waitForScene`'s own timeout to win.
 *
 * Keeps the helper's retryable rejection (`did not become active within ...`)
 * as the primary failure for a slow boot while still bounding a starved frame
 * loop that prevents the helper from ever settling.
 */
export const SCENE_BOOT_GUARD_MARGIN_MS = 5_000;

/** The timer-based guard ceiling (ms) for a boot wait bounded at `timeoutMs`. */
export function sceneBootGuardMs(timeoutMs: number): number {
  return timeoutMs + SCENE_BOOT_GUARD_MARGIN_MS;
}

/**
 * Await a scene boot promise under the timer guard.
 *
 * Propagates the boot promise's own rejection unchanged (so the retryable
 * `did not become active within` signature is preserved) and rejects with a
 * `BoundedWaitTimeoutError` naming the scene's active state when the guard
 * elapses first.
 */
export async function guardSceneBoot(
  boot: Promise<void>,
  label: string,
  timeoutMs: number,
  describeState?: () => string,
): Promise<void> {
  await waitForBounded(boot, {
    timeoutMs: sceneBootGuardMs(timeoutMs),
    label,
    describeState,
  });
}
