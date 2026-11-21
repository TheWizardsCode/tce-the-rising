/**
 * The card tooltip's hover-intent rule (RISE-0MWNEACUU009KOTH).
 *
 * A card tooltip appears only after the pointer has rested on the **same**
 * card face for a configured dwell — 1.5 s with a mouse, 0.5 s for a touch
 * press-and-hold — instead of flashing up the instant the pointer crosses a
 * face. The dwell itself is scheduled and cancelled by the shared engine
 * `TooltipManager` (`delayMs` / `touchDelayMs`, CG-0MWNGS2F90049LIG); this
 * module is the router's half of the rule, kept free of Phaser so it can be
 * unit-tested against an injected clock reading:
 *
 * - a **new** face starts a fresh dwell ({@link CardTooltipDwellDecision}
 *   `'show'` — the router calls `TooltipManager.show()`);
 * - a **move within** the same face while the dwell is still pending only
 *   refreshes the pending show's anchor (`'refresh'`), because the engine
 *   keeps a pending show's timer running across `show()` calls — so
 *   continuous movement inside one face can never postpone the tooltip;
 * - once the dwell has elapsed the tooltip is up; every further move within
 *   the face is a `'hold'` — the router hands the live pointer to the engine's
 *   `reanchor()`, which moves the visible overlay in place. Re-issuing
 *   `show()` there would schedule a **second** dwell and leave the overlay
 *   frozen at its old anchor (the delay gates appearance, not following);
 * - {@link CardTooltipDwell.reset} clears the state for every dismissal path
 *   (leaving the face, `GAME_OUT`, `BLUR`, `HIDDEN`, a repaint, a
 *   pointer-owning overlay, a touch release), so a cancelled dwell can never
 *   surface a tooltip later.
 *
 * @module src/scenes/TheRisingCardTooltipDwell
 */

import {
  RISING_CARD_TOOLTIP_HOVER_DELAY_MS,
  RISING_CARD_TOOLTIP_TOUCH_DELAY_MS,
} from './TheRisingConstants';

/** What the router must do for the current pointer position. */
export type CardTooltipDwellDecision =
  /** A new face owns the tooltip: cancel any previous show and `show()`. */
  | 'show'
  /** Same face, dwell still pending: re-issue `show()` to move the anchor. */
  | 'refresh'
  /** Same face, dwell elapsed: the tooltip is up — re-anchor it, never re-show. */
  | 'hold';

/**
 * The configured hover-intent dwell for an input source.
 *
 * A finger held on a card has no "pointer sweep" problem, so it earns a
 * shorter dwell than a mouse hover (producer answer Q2, 2026-11-19). Both
 * values are host configuration passed to the engine manager — never a
 * user-facing setting.
 */
export function cardTooltipDelayMs(inputType: 'hover' | 'touch'): number {
  return inputType === 'touch'
    ? RISING_CARD_TOOLTIP_TOUCH_DELAY_MS
    : RISING_CARD_TOOLTIP_HOVER_DELAY_MS;
}

/**
 * The single card-tooltip dwell rule.
 *
 * Callers own the tooltip itself (the engine's `TooltipManager`) and the
 * raise; this object owns only *which face the tooltip belongs to* and *when
 * that face's dwell completes*, so the router never has to guess whether the
 * engine is still waiting or has already painted the overlay.
 */
export class CardTooltipDwell {
  private owner: object | undefined;
  private dueAtMs = 0;

  /** The face whose tooltip is pending or shown, or `undefined`. */
  get face(): object | undefined {
    return this.owner;
  }

  /**
   * Apply the rule to a pointer position over `face`.
   *
   * @param face    The card face under the pointer (identity only).
   * @param delayMs The configured dwell for this input source.
   * @param nowMs   The scene clock's current reading.
   */
  decide(face: object, delayMs: number, nowMs: number): CardTooltipDwellDecision {
    if (this.owner !== face) {
      this.owner = face;
      this.dueAtMs = nowMs + Math.max(0, delayMs);
      return 'show';
    }
    return nowMs >= this.dueAtMs ? 'hold' : 'refresh';
  }

  /** Forget the current face and dwell — every dismissal path calls this. */
  reset(): void {
    this.owner = undefined;
    this.dueAtMs = 0;
  }
}
