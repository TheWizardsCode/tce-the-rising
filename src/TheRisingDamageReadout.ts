/**
 * 1916: The Rising — battle-panel damage read-outs for the symmetric face-off
 * exchange (RISE-0MWKP0SOS003607R, parent RISE-0MWJO7YPR008DITC).
 *
 * The face-off panel is the **only** surface that can report the exchange at
 * the moment it happens: under `progressiveFaceOff` a surviving card stays on
 * the board and shows its reduced strength badge, but under `instantFaceOff`
 * every resolved card leaves the board before the player can read a badge, so
 * without this read-out the ruleset would silently change the score with
 * nothing on screen to explain it.
 *
 * Both helpers read the resolution record — they never re-derive the
 * arithmetic — so the panel and the rules can never disagree.
 *
 * Purely presentational and total: absent or zero damage yields the empty/bare
 * string, so a damage-free panel paints no extra object.
 *
 * @module TheRisingDamageReadout
 */

import type { SlotSideDamage } from './TheRisingRules';

/**
 * The damage a side absorbed this contest, as the panel states it, or `''`
 * when the contest cost that side nothing.
 *
 * @param absorbed The side's half of the slot exchange, if it had one.
 * @returns `-N STR` for a side that absorbed damage, otherwise `''`.
 */
export function formatDamageReadout(absorbed: SlotSideDamage | undefined): string {
  if (!absorbed) {
    return '';
  }
  const taken = absorbed.absorbed.reduce(
    (total, entry) => total + (entry.strengthBefore - entry.strengthAfter),
    0,
  );
  if (!Number.isFinite(taken) || taken <= 0) {
    return '';
  }
  return `-${Math.trunc(taken)} STR`;
}

/**
 * The side's strength on the face-off panel: its **contest total** before the
 * damage, or `"<before> → <after>"` when the exchange left it reduced.
 *
 * A side that lost a member reads the summed strength it still holds after the
 * exchange; a side wiped to nothing reads `→ 0`.
 *
 * @param totalBefore The side's contest total (summed base strength + support).
 * @param side        The side's half of the slot exchange, if it had one.
 * @returns `"N"` when nothing was absorbed, otherwise `"N → M"`.
 */
export function formatExchangeStrength(
  totalBefore: number,
  side: SlotSideDamage | undefined,
): string {
  const before = Number.isFinite(totalBefore) ? Math.trunc(totalBefore) : 0;
  if (!side || side.absorbed.length === 0) {
    return `${before}`;
  }
  const after = side.absorbed.reduce(
    (total, entry) => total + (entry.removed ? 0 : entry.strengthAfter),
    0,
  );
  if (after >= before) {
    return `${before}`;
  }
  return `${before} → ${after}`;
}
