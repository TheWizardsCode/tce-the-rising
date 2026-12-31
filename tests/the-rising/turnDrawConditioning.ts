/**
 * Legacy turn-draw conditioning for the interaction browser suite
 * (RISE-0MXN5P9N400284LC).
 *
 * The turn-draw ruleset (`src/TheRisingTurnDraw.ts`,
 * `VITE_RISING_TURN_DRAW`) defaults to **on**: every player turn opens with
 * the automatic draw already done, the turn parks in the `draw` phase and the
 * manual deck click is refused. The interaction browser specs
 * (`the-rising-interaction.browser.test.ts`) characterise the **manual-draw**
 * interaction ruleset — the fresh hand of three, the deck click that draws the
 * first card, the deal flight that click triggers — so the suite must say
 * explicitly which ruleset it pins instead of relying on the ambient default.
 *
 * The shipped (flag-on) session and round boundaries are covered by
 * `the-rising-turn-draw.browser.test.ts` and `TheRisingTurnDrawFlow.test.ts`.
 *
 * @module tests/the-rising/turnDrawConditioning
 */

import { afterEach, beforeEach } from 'vitest';
import {
  resetTurnDrawOverride,
  setTurnDrawOverride,
} from '../../src/TheRisingTurnDraw';

/**
 * Condition the enclosing suite — or the whole file when called at module body
 * — on the **legacy** manual-draw ruleset.
 *
 * Installs `setTurnDrawOverride(false)` before every spec and drops it after
 * every spec, so the pin is re-established per test and never leaks: a leaked
 * override would change the meaning of every later suite in the same worker,
 * which is the cross-suite hazard this helper exists to prevent.
 *
 * Idempotent by construction: both calls are total, so installing the pin twice
 * in one block merely repeats two idempotent operations — the override can only
 * ever be `false` for the duration of a spec — and no override is left behind
 * once the suite finishes.
 */
export function pinLegacyTurnDraw(): void {
  beforeEach(() => {
    setTurnDrawOverride(false);
  });
  afterEach(() => {
    resetTurnDrawOverride();
  });
}
