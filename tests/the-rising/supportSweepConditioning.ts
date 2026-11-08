/**
 * Legacy-ruleset conditioning for the face-off suites
 * (RISE-0MW3FPKKY004YDPM).
 *
 * The support-sweep ruleset (RISE-0MW0VQ6NL0017E5T) widens a face-off defeat:
 * the losing (or tieing) side's adjacent supporting characters leave with their
 * champion. The build-time flag `VITE_RISING_FACE_OFF_SUPPORT_SWEEP`
 * (`src/TheRisingSupportSweep.ts`) defaults to **on**, so a suite whose specs
 * pin the *legacy* ruleset — "a face-off removes only the contested slot's
 * cards", "a helper is never removed" — must say so explicitly through the
 * resolver's test override instead of relying on whatever the ambient build
 * plays: otherwise the new default silently rewrites what those specs check.
 *
 * @module tests/the-rising/supportSweepConditioning
 */

import { afterEach, beforeEach } from 'vitest';
import {
  resetFaceOffSupportSweepOverride,
  setFaceOffSupportSweepOverride,
} from '../../src/TheRisingSupportSweep';

/**
 * Condition the enclosing suite — or the whole file when called at module body
 * — on the **legacy** face-off ruleset.
 *
 * Installs `setFaceOffSupportSweepOverride(false)` before every spec and drops
 * it after every spec, so the pin is re-established per test and never leaks:
 * a leaked override would change the meaning of every later suite in the same
 * worker, which is the cross-suite hazard this helper exists to prevent.
 *
 * Idempotent by construction: both calls are total, so installing the pin twice
 * in one block merely repeats two idempotent operations — the override can only
 * ever be `false` for the duration of a spec — and no override is left behind
 * once the suite finishes.
 */
export function pinLegacySupportSweep(): void {
  beforeEach(() => {
    setFaceOffSupportSweepOverride(false);
  });
  afterEach(() => {
    resetFaceOffSupportSweepOverride();
  });
}
