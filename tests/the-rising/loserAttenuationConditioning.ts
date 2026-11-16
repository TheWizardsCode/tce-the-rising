/**
 * Legacy-ruleset conditioning for the face-off suites
 * (RISE-0MW7VGD1X0024R2X).
 *
 * The loser-attenuation ruleset (`src/TheRisingLoserAttenuation.ts`) now
 * defaults to **on**: a lost face-off reduces the losing side's participating
 * cards instead of removing them unless the build explicitly sets
 * `VITE_RISING_FACE_OFF_LOSER_ATTENUATION=false`. That default changes the
 * aftermath of every lost contest, so a suite whose specs pin the *legacy*
 * ruleset — "the whole losing stack leaves", "a supporting neighbour is never
 * reduced" — must say so explicitly through the resolver's test override
 * instead of relying on whatever the ambient build plays. Otherwise the new
 * default silently rewrites what those specs check.
 *
 * Specs that deliberately exercise loser attenuation already pass an explicit
 * `loserAttenuation: true` to the resolver, which wins over this default; the
 * pin only restores the pre-flip default so a legacy spec keeps meaning what it
 * says.
 *
 * @module tests/the-rising/loserAttenuationConditioning
 */

import { afterEach, beforeEach } from 'vitest';
import {
  resetFaceOffLoserAttenuationOverride,
  setFaceOffLoserAttenuationOverride,
} from '../../src/TheRisingLoserAttenuation';

/**
 * Condition the enclosing suite — or the whole file when called at module body
 * — on the **legacy** face-off ruleset (loser attenuation off).
 *
 * Installs `setFaceOffLoserAttenuationOverride(false)` before every spec and
 * drops it after every spec, so the pin is re-established per test and never
 * leaks: a leaked override would change the meaning of every later suite in the
 * same worker, which is the cross-suite hazard this helper exists to prevent.
 *
 * Idempotent by construction: both calls are total, so installing the pin twice
 * in one block merely repeats two idempotent operations — the override can only
 * ever be `false` for the duration of a spec — and no override is left behind
 * once the suite finishes.
 */
export function pinLegacyLoserAttenuation(): void {
  beforeEach(() => {
    setFaceOffLoserAttenuationOverride(false);
  });
  afterEach(() => {
    resetFaceOffLoserAttenuationOverride();
  });
}
