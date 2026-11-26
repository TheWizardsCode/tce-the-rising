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

import type { SlotSideDamage, SupportBonus } from './TheRisingRules';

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
  // The survivor's strength is the contest total less the damage this side
  // **actually absorbed** — never a sum of only the touched members, because a
  // member the damage never reached (a stronger stack member behind a removed
  // weakest one, or an untouched supporter) still holds its strength. The
  // absorbed entries report exactly the points they took off, so the remainder
  // is the truthful "what the damage left it with".
  const taken = side.absorbed.reduce(
    (total, entry) => total + (entry.strengthBefore - entry.strengthAfter),
    0,
  );
  const after = Math.max(0, before - taken);
  if (after >= before) {
    return `${before}`;
  }
  return `${before} → ${after}`;
}

/**
 * The side's support contribution on the face-off panel, or `''` when it had
 * none.
 *
 * A compact `+<contribution> (<strength>+<strength>…)` string built **only**
 * from the record's own fields — the helper strengths in left→right slot order
 * and the already-computed contribution — so the renderer re-derives nothing.
 * Under the symmetric model the contribution is the **full summed base
 * strength** of the eligible helpers (no cap, no halving), so the summed figure
 * and the per-member list always agree.
 *
 * **Per-member detail.** A helper that carries
 * {@link SupportBonus.helpers}[].memberStrengths names each of its stack's
 * cards in stack order (`+5 (3+1+1)` for a 3/1/1 stack) instead of one summed
 * figure, so the read-out matches the single representative card the
 * helper-tuck beat animates. The summed `strength` stays the fallback for a
 * record without per-member detail (a one-member stack still reads exactly its
 * own strength).
 */
export function formatSupportReadOut(support: SupportBonus): string {
  if (support.bonus <= 0 || support.helpers.length === 0) {
    return '';
  }
  const strengths = support.helpers
    .flatMap((helper) =>
      helper.memberStrengths && helper.memberStrengths.length > 0
        ? helper.memberStrengths
        : [helper.strength],
    )
    .join('+');
  return `+${support.bonus} (${strengths})`;
}
