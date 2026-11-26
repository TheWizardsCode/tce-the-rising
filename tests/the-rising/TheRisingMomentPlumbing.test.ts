/**
 * 1916: The Rising — moment deck-plumbing contract
 * (RISE-0MWJH7ZT00007RLY, parent RISE-0MWJ74HWP002J54C).
 *
 * These specs pin the composed draw-stream contract the deck-plumbing slice
 * (RISE-0MWJH83S10088RXN) implements, **before** the implementation exists —
 * the repo's test-first convention (every spec is marked `it.fails` and flips
 * to `it` when the slice lands, RISE-0MV5QQZDD00112QN).
 *
 * The contract pinned here, from the parent ACs and `docs/key-moments-design.md`:
 *
 * - Each side's draw deck is an **ordered stream of figure ids and moment ids**,
 *   built deterministically from the session seed: figure cards keep their
 *   current seeded order fragment-by-fragment and moment cards are inserted at
 *   deterministic seeded positions, with moments scarcer than figures. The
 *   composing function is pinned as `composeDrawStream(figureIds, momentIds,
 *   seed)` in `src/TheRisingState.ts` (reached through a local type shim until
 *   the slice ships it).
 * - The player's `transition('draw')` and the adversary's `adversaryDraw` pop
 *   the composed front card into the owning hand under the existing
 *   `HAND_CAP`, returning a figure **or** a moment.
 * - `TheRisingEconomy.drawCard` reports which kind was drawn through a
 *   `kind: 'figure' | 'moment'` field (reached through a local type shim).
 *
 * @module tests/the-rising/TheRisingMomentPlumbing.test
 */

import { describe, expect, it } from 'vitest';

import * as stateModule from '../../src/TheRisingState';
import { createInitialState, transition } from '../../src/TheRisingState';
import { drawCard as economyDrawCard } from '../../src/TheRisingEconomy';
import { adversaryDraw } from '../../src/TheRisingAdversary';
import {
  FIXTURE_ADVERSARY_MOMENT_IDS,
  FIXTURE_SPIRIT_MOMENT_IDS,
  MOMENT_ID_PREFIX,
  isMomentId,
} from './momentFixtures';

/**
 * The composed-stream entry point the deck-plumbing slice adds to the state
 * module. Reached through this loose shape so the spec stays a plain call and
 * fails on the missing function (rather than a missing import) until the slice
 * ships `composeDrawStream`.
 */
interface ComposedStreamApi {
  composeDrawStream(
    figureIds: readonly string[],
    momentIds: readonly string[],
    seed: number,
  ): readonly string[];
}

/** The state module as the `composeDrawStream`-bearing type it will become. */
function composedStreamModule(): ComposedStreamApi {
  return stateModule as unknown as ComposedStreamApi;
}

/**
 * A fixed small figure order for the plumbing specs (scarcer than real decks).
 * Four figures keeps the three spirit fixture moments scarcer than figures
 * (three < four), the recommended-default property the AC1 spec pins.
 */
const FIGURE_ORDER: readonly string[] = ['fig-a', 'fig-b', 'fig-c', 'fig-d'];

describe('moment deck plumbing — composed stream determinism (AC1)', () => {
  it('reproduces the same composed stream for the same seed', () => {
    const compose = composedStreamModule().composeDrawStream;
    const first = compose(FIGURE_ORDER, FIXTURE_SPIRIT_MOMENT_IDS, 101);
    const second = compose(FIGURE_ORDER, FIXTURE_SPIRIT_MOMENT_IDS, 101);

    expect(first).toEqual(second);
    // A stream carries every figure and every moment exactly once.
    expect(first).toHaveLength(FIGURE_ORDER.length + FIXTURE_SPIRIT_MOMENT_IDS.length);
    expect(new Set(first).size).toBe(first.length);
  });

  it('keeps the seeded figure order fragment-by-fragment', () => {
    const compose = composedStreamModule().composeDrawStream;
    const stream = compose(FIGURE_ORDER, FIXTURE_SPIRIT_MOMENT_IDS, 202);

    // Filtering moments out of the composed stream restores the figure order
    // unchanged: a moment never reorders a figure.
    expect(stream.filter((id) => !isMomentId(id))).toEqual(FIGURE_ORDER);
  });

  it('inserts moments at seeded positions, scarcer than figures', () => {
    const compose = composedStreamModule().composeDrawStream;
    const stream = compose(FIGURE_ORDER, FIXTURE_SPIRIT_MOMENT_IDS, 303);

    const moments = stream.filter((id) => isMomentId(id));
    // Every fixture moment is inserted exactly once …
    expect(moments).toEqual(FIXTURE_SPIRIT_MOMENT_IDS);
    // … and moments stay scarcer than figures under the recommended default.
    expect(moments.length).toBeLessThan(FIGURE_ORDER.length);
    // Moment ids live in the dedicated moment namespace, never the figure one.
    expect(moments.every((id) => id.startsWith(MOMENT_ID_PREFIX))).toBe(true);
  });
});

describe('moment deck plumbing — both draw paths yield a moment (AC2)', () => {
  it('transition("draw") pops each composed front card into the hand', () => {
    const compose = composedStreamModule().composeDrawStream;
    // A stream that fits exactly under HAND_CAP (three figures, two moments),
    // so the whole composed stream is consumed in order and a moment reaches
    // the hand through the same path as a figure.
    const stream = compose(
      FIGURE_ORDER.slice(0, 3),
      FIXTURE_SPIRIT_MOMENT_IDS.slice(0, 2),
      404,
    );

    let state = createInitialState({ drawDeck: [...stream] });
    const drawn: string[] = [];
    while (state.drawDeck.length > 0) {
      const front = state.drawDeck[0]!;
      const result = transition(state, { type: 'draw' });
      expect(result.result.legal).toBe(true);
      drawn.push(front);
      // The draw transition settles in the `draw` phase; return to an idle
      // phase between draws so the next draw is legal (the phase guard is not
      // the subject of this spec).
      state = { ...result.state, phase: 'idle' };
    }

    // The whole composed stream was consumed in order into the hand.
    expect(drawn).toEqual(stream);
    expect(state.hand).toEqual(stream);
    // Moments are drawn through the same path as figures.
    expect(drawn.filter((id) => isMomentId(id))).toEqual(
      FIXTURE_SPIRIT_MOMENT_IDS.slice(0, 2),
    );
  });

  it('adversaryDraw pops each composed front card into the adversary hand', () => {
    const compose = composedStreamModule().composeDrawStream;
    const stream = compose(FIGURE_ORDER, FIXTURE_ADVERSARY_MOMENT_IDS, 505);

    let state = createInitialState({ adversaryDeck: [...stream], adversaryHand: [] });
    const drawn: string[] = [];
    while (state.adversaryDeck.length > 0) {
      const result = adversaryDraw(state);
      expect(result.result.legal).toBe(true);
      expect(result.drawn).toBe(state.adversaryDeck[0]);
      drawn.push(result.drawn!);
      state = result.state;
    }

    expect(drawn).toEqual(stream);
    expect(drawn.filter((id) => isMomentId(id))).toEqual(FIXTURE_ADVERSARY_MOMENT_IDS);
  });
});

describe('moment deck plumbing — the economy reports the drawn kind (AC2)', () => {
  it('drawCard reports a figure draw as kind "figure"', () => {
    const result = economyDrawCard(createInitialState({ drawDeck: ['fig-x'] }));
    // The kind report the economy slice adds distinguishes figure from moment.
    const kind = (result as unknown as { readonly kind?: unknown }).kind;
    expect(kind).toBe('figure');
  });

  it('drawCard reports a moment draw as kind "moment"', () => {
    const result = economyDrawCard(createInitialState({ drawDeck: ['moment-fixture-boost'] }));
    const kind = (result as unknown as { readonly kind?: unknown }).kind;
    expect(kind).toBe('moment');
  });
});
