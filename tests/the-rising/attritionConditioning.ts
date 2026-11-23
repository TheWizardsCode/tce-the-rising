/**
 * Legacy face-off conditioning — **retired** with the attrition ruleset
 * (RISE-0MWKP0SOS003607R, parent RISE-0MWJO7YPR008DITC).
 *
 * The build-time `VITE_RISING_FACE_OFF_ATTRITION` flag is gone: every build now
 * plays the symmetric damage exchange, so there is no legacy aftermath a suite
 * could pin. The helper is kept as a **no-op** so the suites that conditioned
 * themselves on the old flag still compile; those suites are reshaped to the
 * new model (or removed) by the parity/regression work item.
 *
 * @module tests/the-rising/attritionConditioning
 */

/** No-op: the attrition flag no longer exists. */
export function pinLegacyAttrition(): void {
  // Intentionally empty — see the module comment.
}
