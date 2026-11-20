/**
 * The Rising — the card tooltip's hover-intent rule
 * (RISE-0MWNEACUU009KOTH).
 *
 * A card tooltip appears only after the pointer has rested on the **same**
 * card face for a configured dwell: 1.5 s with a mouse, 0.5 s for a touch
 * press-and-hold. The engine's `TooltipManager` owns the timer; the router's
 * half of the rule — when a dwell starts, when it is only refreshed and when
 * an already-shown tooltip must be left alone — is the pure
 * {@link CardTooltipDwell} module tested here.
 *
 * Every assertion drives an **injected** clock reading (`nowMs`), so the
 * 1.5 s and 0.5 s dwells are exercised with no real-time sleep:
 *
 *   - no show before the delay, a show once it elapses;
 *   - a move within one face refreshes the pending anchor instead of
 *     re-arming the dwell;
 *   - an already-shown tooltip is held (never re-armed, never re-rendered);
 *   - a dismissal resets the rule, so the next hover starts a fresh dwell;
 *   - a new face always starts its own dwell.
 *
 * The Phaser wiring (real pointer events, the overlay actually appearing, the
 * immediate hover-raise) is asserted in
 * `the-rising-interaction.browser.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import {
  CardTooltipDwell,
  cardTooltipDelayMs,
} from '../../src/scenes/TheRisingCardTooltipDwell';
import {
  RISING_CARD_TOOLTIP_HOVER_DELAY_MS,
  RISING_CARD_TOOLTIP_TOUCH_DELAY_MS,
} from '../../src/scenes/TheRisingConstants';

/** Two distinct card faces (identity is all the rule needs). */
const CARD_A = {};
const CARD_B = {};

const HOVER = RISING_CARD_TOOLTIP_HOVER_DELAY_MS;
const TOUCH = RISING_CARD_TOOLTIP_TOUCH_DELAY_MS;

describe('CardTooltipDwell — hover intent (RISE-0MWNEACUU009KOTH)', () => {
  it('AC1 — schedules the show on a new face and holds it back until the dwell elapses', () => {
    const dwell = new CardTooltipDwell();

    // Entering a face schedules the show (the router calls `show()` once).
    expect(dwell.decide(CARD_A, HOVER, 0)).toBe('show');
    expect(dwell.face).toBe(CARD_A);

    // Nothing is rendered before 1.5 s: every pointer move in the meantime
    // only refreshes the pending show's anchor.
    expect(dwell.decide(CARD_A, HOVER, 1)).toBe('refresh');
    expect(dwell.decide(CARD_A, HOVER, 750)).toBe('refresh');
    expect(dwell.decide(CARD_A, HOVER, HOVER - 1)).toBe('refresh');

    // The dwell completes at exactly 1.5 s and the tooltip is up.
    expect(dwell.decide(CARD_A, HOVER, HOVER)).toBe('hold');
    expect(dwell.decide(CARD_A, HOVER, HOVER + 5000)).toBe('hold');
  });

  it('AC3 — a move within one face never re-arms or resets the dwell', () => {
    const dwell = new CardTooltipDwell();
    dwell.decide(CARD_A, HOVER, 0);

    // Continuous movement for longer than the dwell must not postpone it: the
    // timer started when the pointer entered the face, not on the last move.
    let decision = dwell.decide(CARD_A, HOVER, 0);
    for (let now = 100; now < HOVER; now += 100) {
      decision = dwell.decide(CARD_A, HOVER, now);
      expect(decision).toBe('refresh');
    }
    // The very next reading of the clock after 1.5 s shows it, proving the
    // 100 ms moves never restarted the countdown.
    expect(dwell.decide(CARD_A, HOVER, HOVER)).toBe('hold');
  });

  it('AC1/AC6 — every dismissal resets the rule so the next hover starts a fresh dwell', () => {
    const dwell = new CardTooltipDwell();
    expect(dwell.decide(CARD_A, HOVER, 0)).toBe('show');

    // A dismissal (leaving the face, GAME_OUT, BLUR, HIDDEN, a repaint, a
    // pointer-owning overlay, a touch release) cancels the pending show.
    dwell.reset();
    expect(dwell.face).toBeUndefined();

    // Re-entering the same face later starts a brand-new dwell: the tooltip
    // must not appear on the strength of the cancelled one.
    expect(dwell.decide(CARD_A, HOVER, HOVER - 1)).toBe('show');
    expect(dwell.decide(CARD_A, HOVER, HOVER - 1)).toBe('refresh');
    expect(dwell.decide(CARD_A, HOVER, HOVER - 1 + HOVER)).toBe('hold');
  });

  it('AC5 — a new face starts its own dwell even mid-flight on another face', () => {
    const dwell = new CardTooltipDwell();
    dwell.decide(CARD_A, HOVER, 0);

    // Sweeping onto a second face restarts the countdown from that moment.
    expect(dwell.decide(CARD_B, HOVER, HOVER - 1)).toBe('show');
    expect(dwell.face).toBe(CARD_B);
    expect(dwell.decide(CARD_B, HOVER, HOVER)).toBe('refresh');
    expect(dwell.decide(CARD_B, HOVER, HOVER - 1 + HOVER)).toBe('hold');
  });

  it('AC4 — the touch press-and-hold uses the shorter dwell', () => {
    const dwell = new CardTooltipDwell();

    expect(dwell.decide(CARD_A, TOUCH, 0)).toBe('show');
    expect(dwell.decide(CARD_A, TOUCH, TOUCH - 1)).toBe('refresh');
    expect(dwell.decide(CARD_A, TOUCH, TOUCH)).toBe('hold');
    // 500 ms is genuinely shorter than the mouse dwell: the same reading that
    // shows a touch tooltip is still pending for a mouse hover.
    const hover = new CardTooltipDwell();
    hover.decide(CARD_A, HOVER, 0);
    expect(hover.decide(CARD_A, HOVER, TOUCH)).toBe('refresh');
  });

  it('treats a zero delay as an immediate show (the pre-delay engine behaviour)', () => {
    const dwell = new CardTooltipDwell();
    expect(dwell.decide(CARD_A, 0, 42)).toBe('show');
    expect(dwell.decide(CARD_A, 0, 42)).toBe('hold');
  });

  it('AC8 — selects the configured host delay for each input type', () => {
    expect(cardTooltipDelayMs('hover')).toBe(1500);
    expect(cardTooltipDelayMs('touch')).toBe(500);
  });
});
