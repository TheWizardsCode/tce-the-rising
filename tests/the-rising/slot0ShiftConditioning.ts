/**
 * Legacy slot-0 shift conditioning for the face-off suites
 * (RISE-0MWJ8K6TZ006UY94).
 *
 * The slot-0 "shift left" mechanic (a resolved slot 0 scores both cards,
 * removes both stacks, shifts the timeline left and cascades) is gated on the
 * build-time flag `VITE_RISING_SLOT0_SHIFT` (`src/TheRisingSlot0Shift.ts`),
 * which defaults to **off**. A suite whose specs pin the *legacy* shift
 * behaviour — "slot-0 both-card VP", "both slot-0 stacks leave", "the timeline
 * shifts", "the cascade" — must say so explicitly through the resolver's test
 * override instead of relying on whatever the ambient build plays: otherwise
 * the new off default silently rewrites what those specs check. Suites that
 * characterise the **shipped** (flag-off) ruleset pin nothing and leave the
 * resolver on its default.
 *
 * @module tests/the-rising/slot0ShiftConditioning
 */

import { afterEach, beforeEach } from 'vitest';
import {
  resetSlot0ShiftOverride,
  setSlot0ShiftOverride,
} from '../../src/TheRisingSlot0Shift';

/**
 * Condition the enclosing suite — or the whole file when called at module body
 * — on the **legacy** slot-0 shift behaviour.
 *
 * Installs `setSlot0ShiftOverride(true)` before every spec and drops it
 * after every spec, so the pin is re-established per test and never leaks:
 * a leaked override would change the meaning of every later suite in the same
 * worker, which is the cross-suite hazard this helper exists to prevent.
 *
 * Idempotent by construction: both calls are total, so installing the pin twice
 * in one block merely repeats two idempotent operations — the override can only
 * ever be `true` for the duration of a spec — and no override is left behind
 * once the suite finishes.
 */
export function pinLegacySlotZeroShift(): void {
  beforeEach(() => {
    setSlot0ShiftOverride(true);
  });
  afterEach(() => {
    resetSlot0ShiftOverride();
  });
}
