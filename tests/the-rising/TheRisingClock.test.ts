import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CLOCK_BAND_YEARS,
  RISING_CLOCK_SPAN_YEARS,
  advanceClock,
  clockBandIndex,
  clockBandYears,
  clockBandYearsForDifficulty,
  clockBandsTotal,
  clockProgress,
  completeTurn,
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
  it('uses the fixed confirmed band for every difficulty', () => {
    expect(DEFAULT_CLOCK_BAND_YEARS).toBe(75);
    expect(clockBandYearsForDifficulty('easy')).toBe(DEFAULT_CLOCK_BAND_YEARS);
    expect(clockBandYearsForDifficulty('normal')).toBe(DEFAULT_CLOCK_BAND_YEARS);
    expect(clockBandYearsForDifficulty('hard')).toBe(DEFAULT_CLOCK_BAND_YEARS);
  });

  it('falls back to the fixed band and honours an explicit step', () => {
    const state = createInitialState({ difficulty: 'normal' });
    expect(clockBandYears(state)).toBe(75);
    expect(clockBandYears(state, { step: 10 })).toBe(10);
  });
});

describe('TheRisingClock — advancement (AC3)', () => {
  it('starts at 1169 and advances one band per call', () => {
    const state = createInitialState({ difficulty: 'normal' });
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
    const state = createInitialState({ difficulty: 'normal' });
    expect(clockBandIndex(state)).toBe(0);
    expect(clockBandsTotal(state)).toBe(Math.ceil(RISING_CLOCK_SPAN_YEARS / DEFAULT_CLOCK_BAND_YEARS));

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
  it('gives a positive number of full rounds before 1916 for every difficulty', () => {
    for (const difficulty of ['easy', 'normal', 'hard'] as const) {
      const state = createInitialState({ difficulty });
      const rounds = turnsUntilClockExpiry(state);
      expect(rounds).toBeGreaterThan(0);
    }
  });

  it('keeps a free draw from advancing the clock (only board resolution does)', () => {
    const state = createInitialState({
      difficulty: 'normal',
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
