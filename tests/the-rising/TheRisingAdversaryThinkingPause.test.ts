/**
 * 1916: The Rising — the adversary's visible thinking time
 * (RISE-0MY63WWQP004FUXQ).
 *
 * Every adversary turn is paced to last at least two seconds end-to-end: a
 * "thinking" pause fills the gap between the player's action settling and the
 * adversary's move, so the AI reads as an opponent considering its reply
 * instead of an instant board diff.
 *
 * These specs pin:
 *
 *   - **AC1** — the floor is one exported, documented constant
 *     (`RISING_ADVERSARY_TURN_MIN_DURATION_MS = 2000`) declared beside the
 *     other pacing constants, and the seam never starts the adversary round
 *     before the gap-filling pause elapses;
 *   - **AC2** — the pause is gap-filling (`max(0, floor − elapsed)`): motion
 *     that already reaches the floor adds no extra wait, and the pause never
 *     feeds the pinned end-of-round / cascade cadence budgets;
 *   - **AC4** — reduced motion collapses the pause to zero, so a
 *     reduced-motion turn is never artificially delayed;
 *   - **AC5/AC7** — the scene wires the pause into the
 *     `onSpiritTurnSettled` → `startAdversaryTurn` seam and stamps the
 *     settle time the gap is measured from.
 *
 * The seam logic is pure (injected clock/timer), so the round-start deferral
 * is asserted headlessly; the scene wiring itself is pinned by source
 * inspection because the Phaser scene is exercised by the browser suite.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it, vi } from 'vitest';

vi.mock('@ui', () => ({
  dealCard: vi.fn((_opts: Record<string, unknown>) => ({ stop: vi.fn() })),
  placeCard: vi.fn((_opts: Record<string, unknown>) => ({ stop: vi.fn() })),
  discardCard: vi.fn((_opts: Record<string, unknown>) => ({ stop: vi.fn() })),
  shakeIllegalMove: vi.fn((_opts: Record<string, unknown>) => undefined),
  popTextOrIcon: vi.fn((_opts: Record<string, unknown>) => Promise.resolve()),
}));

vi.mock('@core-engine', () => ({
  safePlaySound: vi.fn(),
}));

// The animator module's own imports stay real; only the shared movement and
// audio helpers are mocked (the same pattern the animator suite uses).
import {
  RISING_ADVERSARY_TURN_MIN_DURATION_MS,
  RISING_ANIM_DURATION,
  RISING_CASCADE_HOLD,
  RISING_CASCADE_STEP_INTERVAL,
  RISING_END_ROUND_FINAL_PAIR_BEAT_BUDGET,
  RISING_END_ROUND_REVEAL_HOLD,
  RISING_END_ROUND_SLOT_REVEAL_INTERVAL,
  adversaryThinkingPauseMs,
  scheduleAdversaryTurnStart,
} from '../../src/scenes/TheRisingAnimator';

const FLOOR = RISING_ADVERSARY_TURN_MIN_DURATION_MS;

// ── AC1: the floor is one exported constant ────────────────

describe('adversary turn minimum-duration floor (AC1)', () => {
  it('exports a single 2 s floor constant', () => {
    expect(FLOOR).toBe(2000);
  });

  it('outlasts a single movement beat, so the floor always spans a card flight', () => {
    expect(FLOOR).toBeGreaterThan(RISING_ANIM_DURATION);
  });

  it('is documented beside the pacing constants in the animator', () => {
    const source = readSceneSource('src/scenes/TheRisingAnimator.ts');
    expect(source).toContain('RISING_ADVERSARY_TURN_MIN_DURATION_MS = 2000');
    // The declaration carries a doc comment (the file's constant convention).
    expect(source).toMatch(/\/\*\*[\s\S]{0,600}?RISING_ADVERSARY_TURN_MIN_DURATION_MS = 2000/);
  });
});

// ── AC2: the pause fills the gap, never stacks ─────────────

describe('gap-filling pause sizing (AC2)', () => {
  it('fills the whole gap when the player action has just settled', () => {
    expect(adversaryThinkingPauseMs(0, false)).toBe(FLOOR);
  });

  it('fills only the remaining gap after existing motion', () => {
    expect(adversaryThinkingPauseMs(450, false)).toBe(FLOOR - 450);
    expect(adversaryThinkingPauseMs(1999, false)).toBe(1);
  });

  it('adds nothing once existing motion already reaches the floor', () => {
    expect(adversaryThinkingPauseMs(FLOOR, false)).toBe(0);
    expect(adversaryThinkingPauseMs(FLOOR + 1200, false)).toBe(0);
  });

  it('never returns a negative pause on clock skew', () => {
    expect(adversaryThinkingPauseMs(-500, false)).toBe(FLOOR);
  });

  it('fails safe to the full floor when the settle time is unknown', () => {
    expect(adversaryThinkingPauseMs(null, false)).toBe(FLOOR);
  });
});

// ── AC2: the pinned cadence budgets stay untouched ─────────

describe('cadence budgets are unaffected (AC2)', () => {
  it('leaves the end-of-round / cascade pacing constants unchanged', () => {
    // The floor is additive at the settle → adversary seam only; it is never
    // folded into the per-slot cadence or the cascade hold (the pause must
    // not stretch these pinned budgets).
    expect(RISING_END_ROUND_SLOT_REVEAL_INTERVAL).toBe(1800);
    expect(RISING_END_ROUND_REVEAL_HOLD).toBe(1400);
    expect(RISING_CASCADE_STEP_INTERVAL).toBe(RISING_END_ROUND_SLOT_REVEAL_INTERVAL);
    expect(RISING_CASCADE_HOLD).toBe(RISING_END_ROUND_REVEAL_HOLD);
    expect(RISING_END_ROUND_FINAL_PAIR_BEAT_BUDGET).toBe(1800 + 1400);
  });
});

// ── AC4: reduced motion collapses the pause ────────────────

describe('reduced motion (AC4)', () => {
  it('collapses the pause to zero whatever has elapsed', () => {
    expect(adversaryThinkingPauseMs(0, true)).toBe(0);
    expect(adversaryThinkingPauseMs(null, true)).toBe(0);
    expect(adversaryThinkingPauseMs(FLOOR + 500, true)).toBe(0);
  });
});

// ── AC1/AC5: the seam never starts the round early ─────────

describe('settle → adversary seam scheduling (AC1/AC5)', () => {
  it('holds the adversary round until the pause elapses', () => {
    const start = vi.fn();
    const delayedCall = vi.fn();
    scheduleAdversaryTurnStart({
      elapsedMs: 0,
      reducedMotion: false,
      delayedCall,
      startAdversaryTurn: start,
    });
    // The round has not started: only the pause is on the clock.
    expect(start).not.toHaveBeenCalled();
    expect(delayedCall).toHaveBeenCalledTimes(1);
    const [delay, fire] = delayedCall.mock.calls[0] as unknown as [
      number,
      () => void,
    ];
    expect(delay).toBe(FLOOR);
    // The round starts exactly when the pause elapses — once.
    fire();
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('starts immediately when existing motion already reaches the floor', () => {
    const start = vi.fn();
    const delayedCall = vi.fn();
    scheduleAdversaryTurnStart({
      elapsedMs: FLOOR + 1200,
      reducedMotion: false,
      delayedCall,
      startAdversaryTurn: start,
    });
    expect(start).toHaveBeenCalledTimes(1);
    expect(delayedCall).not.toHaveBeenCalled();
  });

  it('starts immediately under reduced motion — no artificial delay', () => {
    const start = vi.fn();
    const delayedCall = vi.fn();
    scheduleAdversaryTurnStart({
      elapsedMs: 0,
      reducedMotion: true,
      delayedCall,
      startAdversaryTurn: start,
    });
    expect(start).toHaveBeenCalledTimes(1);
    expect(delayedCall).not.toHaveBeenCalled();
  });
});

// ── AC5/AC7: the scene wires the pause at the seam ─────────

describe('scene seam wiring (AC5/AC7)', () => {
  const source = readSceneSource('src/scenes/TheRisingScene.ts');

  it('routes the settle → adversary seam through the pause scheduler', () => {
    expect(source).toContain('scheduleAdversaryTurnStart');
  });

  it('stamps the player-action settle time the gap is measured from', () => {
    expect(source).toContain('playerActionSettledAtMs');
  });
});

// ── Helpers ────────────────────────────────────────────────

function readSceneSource(relativePath: string): string {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  return readFileSync(path.join(root, relativePath), 'utf8');
}