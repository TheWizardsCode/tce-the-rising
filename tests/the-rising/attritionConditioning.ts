/**
 * Legacy-ruleset conditioning for the face-off suites
 * (RISE-0MW6MIT3K006ODLN).
 *
 * The attrition ruleset (`src/TheRisingAttrition.ts`) now defaults to **on**:
 * a won face-off damages the winning stack unless the build explicitly sets
 * `VITE_RISING_FACE_OFF_ATTRITION=false`. That default changes the aftermath of
 * every contested slot, so a suite whose specs pin the *legacy* ruleset — "the
 * winning stack keeps every point of strength", "a slot-0 win clears both
 * stacks and shifts", "the winner is never damaged" — must say so explicitly
 * through the resolver's test override instead of relying on whatever the
 * ambient build plays. Otherwise the new default silently rewrites what those
 * specs check.
 *
 * Specs that deliberately exercise attrition already pass an explicit
 * `attrition: true` to the resolver, which wins over this default; the pin only
 * restores the pre-flip default so a legacy spec keeps meaning what it says.
 *
 * @module tests/the-rising/attritionConditioning
 */

import { afterEach, beforeEach } from 'vitest';
import {
  resetFaceOffAttritionOverride,
  setFaceOffAttritionOverride,
} from '../../src/TheRisingAttrition';

/**
 * Condition the enclosing suite — or the whole file when called at module body
 * — on the **legacy** face-off ruleset (attrition off).
 *
 * Installs `setFaceOffAttritionOverride(false)` before every spec and drops it
 * after every spec, so the pin is re-established per test and never leaks: a
 * leaked override would change the meaning of every later suite in the same
 * worker, which is the cross-suite hazard this helper exists to prevent.
 *
 * Idempotent by construction: both calls are total, so installing the pin twice
 * in one block merely repeats two idempotent operations — the override can only
 * ever be `false` for the duration of a spec — and no override is left behind
 * once the suite finishes.
 */
export function pinLegacyAttrition(): void {
  beforeEach(() => {
    setFaceOffAttritionOverride(false);
  });
  afterEach(() => {
    resetFaceOffAttritionOverride();
  });
}
