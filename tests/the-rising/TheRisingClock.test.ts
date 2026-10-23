import { describe, expect, it } from 'vitest';
import * as risingClock from '../../src/TheRisingClock';
import {
  CONFIRMED_CLOCK_START_YEAR,
  DEFAULT_CLOCK_BAND_YEARS,
  RISING_CLOCK_SPAN_YEARS,
  advanceClock,
  advanceClockToLatestWinning,
  clockBandIndex,
  clockBandYears,
  clockBandsTotal,
  clockProgress,
  completeTurn,
  evaluateConfirmedMatchOutcome,
  isConfirmedGameOver,
  sweepBoardByClock,
  turnsUntilClockExpiry,
} from '../../src/TheRisingClock';
import {
  BOARD_SLOT_COUNT,
  RISING_FINAL_YEAR,
  RISING_START_YEAR,
  createInitialState,
  transition,
  type RisingState,
} from '../../src/TheRisingState';
import type {
  BoardCard,
  BoardSide,
  LoopBoard,
} from '../../src/TheRisingRules';
import { resolveFillTriggeredBoard } from '../../src/TheRisingRules';
import { drawCard } from '../../src/TheRisingEconomy';

/** A state whose board is full and ready to resolve. */
function boardResolutionState(overrides: Partial<RisingState> = {}): RisingState {
  const base = createInitialState({
    startingHand: ['p0', 'p1', 'p2', 'p3', 'p4'],
    adversaryHand: ['a0', 'a1', 'a2', 'a3', 'a4'],
    drawDeck: [],
    adversaryDeck: [],
  });
  let state = base;
  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    state = transition(state, {
      type: 'place-spirit',
      slotIndex: slot,
      placement: { spiritId: `p${slot}`, eraId: 'era', year: 1100 + slot },
    }).state;
    state = transition(state, {
      type: 'adversary-play',
      slotIndex: slot,
      placement: { adversaryId: `a${slot}`, eraId: 'era' },
    }).state;
  }
  expect(state.phase).toBe('board-resolution');
  return { ...state, ...overrides };
}

describe('TheRisingClock — band (AC3)', () => {
  it('is a single fixed band (difficulty presets are removed)', () => {
    expect(DEFAULT_CLOCK_BAND_YEARS).toBe(75);
    expect(clockBandYears()).toBe(DEFAULT_CLOCK_BAND_YEARS);
  });

  it('honours an explicit step override', () => {
    expect(clockBandYears({ step: 10 })).toBe(10);
  });
});

describe('TheRisingClock — advancement (AC3)', () => {
  it('starts at 1169 and advances one band per call', () => {
    const state = createInitialState();
    expect(state.clock).toBe(RISING_START_YEAR);

    const advanced = advanceClock(state);
    expect(advanced.previousYear).toBe(RISING_START_YEAR);
    expect(advanced.newYear).toBe(1169 + DEFAULT_CLOCK_BAND_YEARS);
    expect(advanced.state.clock).toBe(1169 + DEFAULT_CLOCK_BAND_YEARS);
    expect(advanced.advanced).toBe(true);
    expect(advanced.expired).toBe(false);
    // The source state is not mutated.
    expect(state.clock).toBe(RISING_START_YEAR);
  });

  it('advances by an explicit step override', () => {
    const advanced = advanceClock(createInitialState(), { step: 100 });
    expect(advanced.state.clock).toBe(1269);
  });

  it('clamps at 1916 and becomes a no-op once expired', () => {
    const nearFinal = createInitialState({ clock: RISING_FINAL_YEAR - 5 });
    const clamped = advanceClock(nearFinal);
    expect(clamped.newYear).toBe(RISING_FINAL_YEAR);
    expect(clamped.expired).toBe(true);

    const atFinal = createInitialState({ clock: RISING_FINAL_YEAR });
    const stopped = advanceClock(atFinal);
    expect(stopped.advanced).toBe(false);
    expect(stopped.newYear).toBe(RISING_FINAL_YEAR);
    expect(stopped.state).toBe(atFinal);
  });

  it('never advances by less than one year', () => {
    const advanced = advanceClock(createInitialState(), { step: 0 });
    expect(advanced.state.clock).toBe(RISING_START_YEAR + 1);
  });
});

describe('TheRisingClock — completing a board-resolution turn (AC3)', () => {
  it('settles the board and advances the clock in one step', () => {
    const state = boardResolutionState({ turn: 2, clock: 1169 });
    const completed = completeTurn(state);

    expect(completed.result.legal).toBe(true);
    expect(completed.clock).not.toBeNull();
    expect(completed.state.phase).toBe('idle');
    expect(completed.state.turn).toBe(3);
    expect(completed.state.clock).toBe(1169 + DEFAULT_CLOCK_BAND_YEARS);
  });

  it('does not advance the clock when the board is not resolving', () => {
    const idle = createInitialState();
    const completed = completeTurn(idle);

    expect(completed.result.legal).toBe(false);
    expect(completed.clock).toBeNull();
    expect(completed.state).toBe(idle);
    expect(completed.state.clock).toBe(RISING_START_YEAR);
    expect(completed.state.turn).toBe(0);
  });
});

describe('TheRisingClock — progress accessors (AC3)', () => {
  it('reports progress as a fraction of the 1169–1916 span', () => {
    expect(clockProgress(createInitialState())).toBe(0);
    expect(clockProgress(createInitialState({ clock: RISING_FINAL_YEAR }))).toBe(1);
    expect(RISING_CLOCK_SPAN_YEARS).toBe(RISING_FINAL_YEAR - RISING_START_YEAR);

    const mid = createInitialState({ clock: RISING_START_YEAR + Math.floor(RISING_CLOCK_SPAN_YEARS / 2) });
    expect(clockProgress(mid)).toBeGreaterThan(0.49);
    expect(clockProgress(mid)).toBeLessThan(0.51);
  });

  it('tracks the current band index and the total number of bands', () => {
    const state = createInitialState();
    expect(clockBandIndex(state)).toBe(0);
    expect(clockBandsTotal()).toBe(Math.ceil(RISING_CLOCK_SPAN_YEARS / DEFAULT_CLOCK_BAND_YEARS));

    const advanced = advanceClock(state);
    expect(clockBandIndex(advanced.state)).toBe(1);
  });

  it('counts the turns remaining before the clock expires', () => {
    const state = createInitialState({ clock: 1916 - 100 });
    expect(turnsUntilClockExpiry(state)).toBe(Math.ceil(100 / DEFAULT_CLOCK_BAND_YEARS));
    expect(turnsUntilClockExpiry(createInitialState({ clock: RISING_FINAL_YEAR }))).toBe(0);
  });
});

// ── Confirmed shape: fixed-band cadence and free-draw deck exhaustion ──────

describe('TheRisingClock — confirmed cadence and free draw (F8 AC4/AC6)', () => {
  it('gives a positive number of full rounds before 1916', () => {
    const state = createInitialState();
    const rounds = turnsUntilClockExpiry(state);
    expect(rounds).toBeGreaterThan(0);
  });

  it('keeps a free draw from advancing the clock (only board resolution does)', () => {
    const state = createInitialState({
      drawDeck: ['diarmait-mac-murchada'],
    });
    const drawn = drawCard(state);
    expect(drawn.result.legal).toBe(true);
    expect(drawn.state.clock).toBe(RISING_START_YEAR); // no advance on a draw
    expect(drawn.state.hand).toContain('diarmait-mac-murchada');
  });

  it('rejects a free draw when the deck is exhausted', () => {
    const state = createInitialState({ drawDeck: ['diarmait-mac-murchada'] });
    const drawn = drawCard(state);
    expect(drawn.result.legal).toBe(true);
    expect(drawn.state.drawDeck).toEqual([]);
    const again = drawCard(drawn.state);
    expect(again.result.legal).toBe(false);
    expect(again.state).toBe(drawn.state);
  });
});

// ── Confirmed death-date clock, sweep, game end and match outcome ──
//
// The canonical home of the confirmed loop's clock and termination logic
// (RISE-0MV9MDSIY005AE92): after a board resolves the clock is set to the
// latest winning-card death date (monotonic), cards with death < clock are
// swept, the game ends at 1916 or on deck exhaustion, and the side with most
// VP wins (tie = player). Adopted from the rules acceptance tests; the rules
// module re-exports these same functions for API continuity.

function boardCard(
  cardId: string,
  side: BoardSide,
  slotIndex: number,
  strength: number,
  deathYear: number,
): BoardCard {
  return { cardId, side, slotIndex, strength, deathYear };
}

function board(cards: BoardCard[]): LoopBoard {
  return { cards };
}

// ── AC1: monotonic death-date advance, step cap and 1916 clamp ──
//
// Parent RISE-0MVK049JA002FAIX (AC1, AC2, AC6): the confirmed clock advances
// by at most one step cap per board resolution and is clamped at
// RISING_FINAL_YEAR — `next = min(prev + cap, RISING_FINAL_YEAR)`, and never
// less than `prev` (monotonic).

/**
 * The per-board step cap applied by the confirmed death-date clock.
 *
 * **Red-state shim (RISE-0MVKU0RPE0072VAT).** This child is test-first: the
 * constant is *not* exported by `src/TheRisingClock.ts` yet. The implementation
 * child (RISE-0MVKU0ULC004MH6X) lands
 * `export const CONFIRMED_CLOCK_MAX_STEP_YEARS = 300;` and applies it as
 * `min(prev + cap, RISING_FINAL_YEAR)` inside {@link advanceClockToLatestWinning}.
 * Reading the named export through a typed lookup keeps `tsc --noEmit` green
 * here with **no production source change**, and is a no-op once the export
 * exists. Until then the value is `undefined`, so the cap/clamp tests below fail
 * for exactly the right reason: the cap and clamp are absent.
 */
const CONFIRMED_CLOCK_MAX_STEP_YEARS: number = (
  risingClock as unknown as { CONFIRMED_CLOCK_MAX_STEP_YEARS: number }
).CONFIRMED_CLOCK_MAX_STEP_YEARS;

describe('TheRisingClock — monotonic death-date advance (AC1)', () => {
  it('advances the clock to the latest winning-card death date', () => {
    expect(advanceClockToLatestWinning(1169, [1212, 1345, 1457])).toBe(1457);
    expect(advanceClockToLatestWinning(1169, [1457, 1345, 1212])).toBe(1457);
  });

  it('is monotonic — an older board can never move the clock backwards', () => {
    expect(advanceClockToLatestWinning(1500, [1212, 1345])).toBe(1500);
    expect(advanceClockToLatestWinning(1457, [1457])).toBe(1457);
    // Monotonicity survives the cap: a clock already past the cap stays put.
    expect(advanceClockToLatestWinning(1800, [1212, 1345])).toBe(1800);
  });

  it('keeps the clock unchanged when nothing was won', () => {
    expect(advanceClockToLatestWinning(1200, [])).toBe(1200);
    // No winner means no step at all — the cap and clamp never engage.
    expect(advanceClockToLatestWinning(RISING_FINAL_YEAR, [])).toBe(RISING_FINAL_YEAR);
  });

  it('starts the confirmed clock at 1169', () => {
    expect(CONFIRMED_CLOCK_START_YEAR).toBe(RISING_START_YEAR);
  });
});

describe('TheRisingClock — per-board step cap (parent AC1, AC6)', () => {
  // **Expected failures until the implementation lands.** These tests encode the
  // retuned rule from RISE-0MVJZB2HT00239HH; the production change is the next
  // child (RISE-0MVKU0ULC004MH6X). `it.fails` keeps the shared branch green
  // while the red state is pinned, and it is self-verifying: the moment the cap
  // is implemented these tests pass, so `it.fails` then fails loudly and the
  // implementation child must flip each `it.fails` back to `it`.
  it.fails('exports the step-cap constant, tuned to 300 years', () => {
    // Retuning the cap is a one-constant change plus this single assertion.
    expect(CONFIRMED_CLOCK_MAX_STEP_YEARS).toBe(300);
  });

  it.fails('caps a single board advance at the step cap (a leap well past the cap advances by exactly the cap)', () => {
    const clock = RISING_START_YEAR; // 1169
    const winner = 1700; // 531 years beyond the clock — well past the cap
    // `min(prev + cap, RISING_FINAL_YEAR)`: 1169 + 300 = 1469, below the clamp.
    expect(
      advanceClockToLatestWinning(clock, [winner]),
      `the advance must be capped at CONFIRMED_CLOCK_MAX_STEP_YEARS (${CONFIRMED_CLOCK_MAX_STEP_YEARS} years)`,
    ).toBe(clock + CONFIRMED_CLOCK_MAX_STEP_YEARS);
  });

  it.fails('applies the cap from a mid-match clock too', () => {
    const clock = 1400;
    const winner = 1900; // 500 years beyond the clock
    expect(
      advanceClockToLatestWinning(clock, [winner]),
      `the advance must be capped at CONFIRMED_CLOCK_MAX_STEP_YEARS (${CONFIRMED_CLOCK_MAX_STEP_YEARS} years)`,
    ).toBe(clock + CONFIRMED_CLOCK_MAX_STEP_YEARS);
  });

  it('leaves an advance below the cap untouched', () => {
    // The cap only binds on large leaps: a 288-year advance is unchanged.
    expect(advanceClockToLatestWinning(RISING_START_YEAR, [1457])).toBe(1457);
  });
});

describe('TheRisingClock — 1916 clamp (parent AC2, AC6)', () => {
  // Expected failures until RISE-0MVKU0ULC004MH6X lands the clamp — see the note
  // on the step-cap block above.
  it.fails('clamps a winner dated after 1916 to RISING_FINAL_YEAR (1953 → 1916)', () => {
    expect(
      advanceClockToLatestWinning(1700, [1953]),
      'a winning death year after 1916 must be clamped to RISING_FINAL_YEAR',
    ).toBe(RISING_FINAL_YEAR);
  });

  it.fails('caps before clamping — a post-1916 winner from the start year advances only by the cap', () => {
    // 1916 is reached from the start year by cap-sized steps only, never by a
    // single 784-year leap to the winner's own year.
    expect(
      advanceClockToLatestWinning(RISING_START_YEAR, [1953]),
      `the advance must be capped at CONFIRMED_CLOCK_MAX_STEP_YEARS (${CONFIRMED_CLOCK_MAX_STEP_YEARS} years)`,
    ).toBe(RISING_START_YEAR + CONFIRMED_CLOCK_MAX_STEP_YEARS);
  });

  it.fails('saturates — once at 1916 any winner leaves the clock at 1916', () => {
    expect(
      advanceClockToLatestWinning(RISING_FINAL_YEAR, [1953]),
      'the clock must saturate at RISING_FINAL_YEAR',
    ).toBe(RISING_FINAL_YEAR);
    expect(advanceClockToLatestWinning(RISING_FINAL_YEAR, [1200])).toBe(RISING_FINAL_YEAR);
    expect(advanceClockToLatestWinning(RISING_FINAL_YEAR, [])).toBe(RISING_FINAL_YEAR);
  });
});

// ── AC2: death sweep boundaries ────────────────────────────

describe('TheRisingClock — death sweep (AC2)', () => {
  it('removes cards whose death date is strictly earlier than the clock and keeps those at the clock year', () => {
    const state = board([
      boardCard('p0', 'player', 0, 2, 1168),
      boardCard('p1', 'player', 1, 2, 1169),
      boardCard('p2', 'player', 2, 2, 1200),
    ]);
    const swept = sweepBoardByClock(state, 1169);
    // 1168 < 1169 removed; the card at the clock year (1169) stays.
    expect(swept.cards.map((card) => card.slotIndex)).toEqual([1, 2]);
  });

  it('sweeps both sides equally', () => {
    const state = board([
      boardCard('p0', 'player', 0, 2, 1160),
      boardCard('a0', 'adversary', 0, 3, 1169),
      boardCard('p1', 'player', 1, 2, 1170),
      boardCard('a2', 'adversary', 2, 3, 1171),
    ]);
    const swept = sweepBoardByClock(state, 1170);
    const remaining = swept.cards.map((card) => card.cardId);
    expect(remaining).toEqual(['p1', 'a2']);
  });
});

// ── AC3: game end — 1916 after a board resolves, or deck exhaustion ──

describe('TheRisingClock — game end (AC3)', () => {
  it('ends the match once the clock reaches 1916 after a board resolves', () => {
    expect(isConfirmedGameOver(1916, 5, 5)).toBe(true);
    expect(isConfirmedGameOver(1915, 5, 5)).toBe(false);
    expect(isConfirmedGameOver(2000, 5, 5)).toBe(true);
  });

  it('ends the match when a draw deck runs out (no re-shuffle)', () => {
    expect(isConfirmedGameOver(1500, 0, 5)).toBe(true);
    expect(isConfirmedGameOver(1500, 5, 0)).toBe(true);
    expect(isConfirmedGameOver(1500, 0, 0)).toBe(true);
    expect(isConfirmedGameOver(1500, 1, 1)).toBe(false);
  });
});

// ── AC4: match outcome — most VP wins, tie = player ────────

describe('TheRisingClock — match outcome (AC4)', () => {
  it('declares the side with the most VP the winner', () => {
    expect(evaluateConfirmedMatchOutcome(9, 4)).toMatchObject({ winner: 'player', tie: false });
    expect(evaluateConfirmedMatchOutcome(4, 9)).toMatchObject({ winner: 'adversary', tie: false });
  });

  it('counts a tie as a player win', () => {
    const outcome = evaluateConfirmedMatchOutcome(5, 5);
    expect(outcome.tie).toBe(true);
    expect(outcome.winner).toBe('player');
  });

  it('reports the totals on the outcome', () => {
    expect(evaluateConfirmedMatchOutcome(7, 3)).toEqual({
      winner: 'player',
      tie: false,
      playerVp: 7,
      adversaryVp: 3,
    });
  });
});

// ── Side-full fill-triggered clock advance & sweep ──
//
// Parent RISE-0MVCG55LR0095AJJ (AC3): at a fill-triggered resolution the
// unopposed card counts as a winning card, so the death-date clock advances
// to its (latest, monotonic) death year and the normal death sweep then
// applies — one clock step, one sweep, exactly as after a full-board
// resolution.

describe('TheRisingClock — fill-triggered clock advance & sweep (parent AC3)', () => {
  it('advances to the latest unopposed winning death year and applies the normal sweep', () => {
    const playerFull = board([
      boardCard('p0', 'player', 0, 2, 1212),
      boardCard('p1', 'player', 1, 2, 1345),
      boardCard('p2', 'player', 2, 2, 1457),
      boardCard('p3', 'player', 3, 3, 1500),
      boardCard('p4', 'player', 4, 2, 1550),
    ]);
    const resolution = resolveFillTriggeredBoard(playerFull);
    // The unopposed cards count as winning cards: the clock advances to the
    // latest (monotonic) death year among the winning cards.
    const clock = advanceClockToLatestWinning(1169, resolution.winningDeathYears);
    expect(clock).toBe(1550);
    // …and never backwards from an older clock (monotonic).
    expect(advanceClockToLatestWinning(1600, resolution.winningDeathYears)).toBe(1600);
    // The normal death sweep then applies to every card dead before the clock.
    const swept = sweepBoardByClock(resolution.swept, clock);
    expect(swept.cards.map((card) => card.cardId)).toEqual(['p4']);
  });

  it('takes the latest winning death year across contested and unopposed winners', () => {
    // Contested slot 0 (p0 beats a0) contributes its winning death year 1300
    // alongside the unopposed p1–p4: the clock takes the latest of them all.
    const mixed = board([
      boardCard('p0', 'player', 0, 3, 1300),
      boardCard('p1', 'player', 1, 2, 1400),
      boardCard('p2', 'player', 2, 2, 1500),
      boardCard('p3', 'player', 3, 2, 1550),
      boardCard('p4', 'player', 4, 2, 1600),
      boardCard('a0', 'adversary', 0, 2, 1350),
    ]);
    const resolution = resolveFillTriggeredBoard(mixed);
    expect(resolution.winningDeathYears).toEqual([1300, 1400, 1500, 1550, 1600]);
    expect(advanceClockToLatestWinning(1169, resolution.winningDeathYears)).toBe(1600);
    const swept = sweepBoardByClock(resolution.swept, 1600);
    // Every card except the death-1600 winner is dead before the clock.
    expect(swept.cards.map((card) => card.cardId)).toEqual(['p4']);
  });
});
