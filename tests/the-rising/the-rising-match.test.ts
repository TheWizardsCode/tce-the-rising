/**
 * 1916: The Rising — end-to-end match verification sweep
 * (F12, RISE-0MV9MDU8N006HC93).
 *
 * Drives the {@link runHeadlessMatch} harness across a batch of seeded matches
 * and asserts the confirmed loop reaches a terminal state with no deadlock and
 * no illegal transition (AC2), that victory points accumulate across face-offs
 * and the death sweep (AC2), and that the two end conditions — the clock
 * reaching 1916 and a draw deck running out — are both reachable (AC2/AC3).
 *
 * The harness contains no rules of its own: it sequences the same public
 * primitives the interactive turn controller uses, so a green sweep is real
 * end-to-end evidence for the confirmed loop.
 */
import { describe, expect, it } from 'vitest';
import { RISING_FINAL_YEAR } from '../../src/TheRisingState';
import { runHeadlessMatch, type HeadlessMatchSummary } from './risingMatchHarness';

/** A deterministic batch of seeds for the sweep. */
const SWEEP_SEEDS = Array.from({ length: 250 }, (_, index) => `rising-sweep-${index}`);

/** Every end reason a clean match may report. */
const CLEAN_END_REASONS = ['clock-1916', 'deck-exhausted'] as const;

function runSweep(): HeadlessMatchSummary[] {
  return SWEEP_SEEDS.map((seed) => runHeadlessMatch(seed));
}

describe('The Rising — end-to-end match sweep (F12, AC2)', () => {
  it('every seeded match reaches a terminal end with no deadlock and no illegal transition', () => {
    for (const summary of runSweep()) {
      // A rejected transition ("stuck") or the safety turn cap is never a clean
      // end — both would fail the no-deadlock requirement.
      expect(summary.illegalTransitions, `seed ${summary.seed} reported illegal transitions`).toEqual([]);
      expect(CLEAN_END_REASONS, `seed ${summary.seed} ended as "${summary.endReason}"`).toContain(summary.endReason);
      expect(summary.gameOver, `seed ${summary.seed} did not reach a terminal end`).toBe(true);
      expect(summary.endReason).not.toBe('stuck');
      expect(summary.endReason).not.toBe('turn-cap');
    }
  });

  it('accumulates victory points and removes cards through face-offs and the death sweep', () => {
    const summaries = runSweep();
    // The sweep must actually exercise multi-board matches, not a single bounce:
    // every resolution accrues at least one board and removes at least one card.
    const multiBoard = summaries.filter((summary) => summary.boardsResolved >= 2);
    expect(multiBoard.length).toBeGreaterThan(0);
    for (const summary of multiBoard) {
      expect(summary.cardsRemoved, `seed ${summary.seed} removed no cards`).toBeGreaterThan(0);
      // VP comes only from resolved boards, so a resolved board leaves a total.
      const totalVp = summary.playerVp + summary.adversaryVp;
      expect(totalVp, `seed ${summary.seed} scored no victory points`).toBeGreaterThan(0);
      expect(summary.playerVp).toBeGreaterThanOrEqual(0);
      expect(summary.adversaryVp).toBeGreaterThanOrEqual(0);
    }
  });

  it('is fully deterministic: the same seed yields the same match', () => {
    for (const seed of SWEEP_SEEDS.slice(0, 40)) {
      expect(runHeadlessMatch(seed)).toEqual(runHeadlessMatch(seed));
    }
  });

  it('reaches the 1916 clock end and the deck-exhaustion end within a broad sweep', () => {
    const summaries = runSweep();
    const clockEnds = summaries.filter((summary) => summary.endReason === 'clock-1916');
    expect(clockEnds.length, 'no match reached the 1916 clock end').toBeGreaterThan(0);
    for (const summary of clockEnds) {
      expect(summary.clock).toBeGreaterThanOrEqual(RISING_FINAL_YEAR);
    }

    // Deck exhaustion is the rarer, balance-sensitive end. Widen the sweep so
    // the path is provably reachable rather than asserted by chance. The
    // placement-only grace turn (RISE-0MVCG55LR0095AJJ) made it rarer still:
    // an adversary grace turn now places and resolves the round instead of
    // drawing into the stall that previously drove deck exhaustion, and the
    // timeline-aware placement policy (RISE-0MVEWCLVV006WN8L) resolves boards
    // more decisively, advancing the clock to 1916 in almost every match. The
    // deterministic search therefore spans two ranges to include a
    // deck-exhausting seed (e.g. `timeline-deck-680`).
    const wider = [
      ...Array.from({ length: 1500 }, (_, index) => runHeadlessMatch(`rising-wide-${index}`)),
      ...Array.from({ length: 1000 }, (_, index) => runHeadlessMatch(`timeline-deck-${index}`)),
    ];
    const deckEnds = wider.filter((summary) => summary.endReason === 'deck-exhausted');
    expect(deckEnds.length, 'no match reached the deck-exhaustion end').toBeGreaterThan(0);
    for (const summary of deckEnds) {
      expect(summary.clock).toBeLessThan(RISING_FINAL_YEAR);
    }
  });
});
