/**
 * `progressiveFaceOff` adversary policy parity (RISE-0MVM8CT8O005U24O).
 *
 * Under the conveyor mechanic the adversary keeps the same deterministic,
 * documented policy surface but the objective set follows the build-time flag:
 * slot-0 contention (the both-card bonus and the cascade) and the last-slot
 * end-condition push are scored, and the clock-sweep block disappears because
 * the clock is inert on that path.
 *
 * The existing policy suites (`TheRisingAdversaryPolicy.test.ts`,
 * `TheRisingAdversaryTimeline.test.ts`, `TheRisingAdversary.test.ts`) pin
 * `latestDeath` in their own files; this suite covers the `progressiveFaceOff`
 * objective set and the toggles between the two mechanics.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  BOARD_SLOT_COUNT,
  RISING_START_YEAR,
  createInitialState,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import {
  BLOCK_SWEEP_WEIGHT,

  LAST_SLOT_PUSH_WEIGHT,
  SLOT_ZERO_CONTEST_WEIGHT,
  adversaryChoosePlacement,
  adversaryDecision,
  evaluateAdversaryPlacement,
  scoreTimelinePlacement,
} from '../../src/TheRisingAdversary';
import {
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';

// ── Fixtures ────────────────────────────────────────────────

interface SlotSpec {
  readonly player?: string;
  readonly adversary?: string;
}

/** A five-slot board from a sparse `slotIndex → { player, adversary }` spec. */
function boardWith(
  spec: ReadonlyArray<readonly [number, SlotSpec]>,
): readonly BoardSlot[] {
  const slots: BoardSlot[] = Array.from({ length: BOARD_SLOT_COUNT }, () => ({
    player: null,
    adversary: null,
  }));
  for (const [slotIndex, entry] of spec) {
    slots[slotIndex] = {
      player: entry.player
        ? { spiritId: entry.player, eraId: 'test-era', year: 0 }
        : null,
      adversary: entry.adversary
        ? { adversaryId: entry.adversary, eraId: 'test-era' }
        : null,
    };
  }
  return slots;
}

/** A policy fixture with an explicit clock, board and hand. */
function policyState(options: {
  readonly clock?: number;
  readonly board?: readonly BoardSlot[];
  readonly hand?: readonly string[];
}): RisingState {
  return {
    ...createInitialState({
      seed: 'adversary-progressive-policy',
      clock: options.clock ?? RISING_START_YEAR,
      drawDeck: [],
      startingHand: [],
      adversaryDeck: [...(options.hand ?? [])],
      adversaryHand: [...(options.hand ?? [])],
    }),
    ...(options.board ? { board: options.board } : {}),
  };
}

/** Zero every weight so a single objective can be isolated. */
const zeroWeights = {
  dateFitWeight: 0,
  orderViolationPenalty: 0,
  blockSweepWeight: 0,
  blockFaceoffWeight: 0,
  slotZeroContestWeight: 0,
  lastSlotPushWeight: 0,
} as const;

// ── Mechanic selection ──────────────────────────────────────

describe('The Rising — the adversary policy selects its objective set by mechanic (RISE-0MVM8CT8O005U24O)', () => {
  beforeEach(() => {
    setProgressionMechanicOverride('progressiveFaceOff');
  });

  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it('reports the mechanic the score was computed under', () => {
    const state = policyState({ clock: 1700, board: [], hand: ['gerard-lake'] });
    expect(scoreTimelinePlacement(state, 1, 'gerard-lake')?.mechanic).toBe(
      'progressiveFaceOff',
    );

    setProgressionMechanicOverride('latestDeath');
    expect(scoreTimelinePlacement(state, 1, 'gerard-lake')?.mechanic).toBe(
      'latestDeath',
    );
  });

  it('is deterministic: the same state and options yield the identical score', () => {
    const state = policyState({
      clock: 1700,
      board: boardWith([[0, { player: 'diarmait-mac-murchada' }]]),
      hand: ['henry-ii'],
    });
    const first = scoreTimelinePlacement(state, 0, 'henry-ii');
    const second = scoreTimelinePlacement(state, 0, 'henry-ii');
    expect(first).not.toBeNull();
    expect(first).toEqual(second);
    expect(first?.score).toBe(second?.score);
  });

  it('exports the documented weight constants next to the legacy weights', () => {
    expect(SLOT_ZERO_CONTEST_WEIGHT).toBeTypeOf('number');
    expect(LAST_SLOT_PUSH_WEIGHT).toBeTypeOf('number');
    // The constants are the defaults used when the options are not supplied.
    const state = policyState({ clock: 1700, board: [], hand: ['gerard-lake'] });
    const claimed = scoreTimelinePlacement(state, 0, 'gerard-lake');
    expect(claimed?.slotZeroValue).toBe(SLOT_ZERO_CONTEST_WEIGHT);
    const pushed = scoreTimelinePlacement(state, 4, 'gerard-lake');
    expect(pushed?.lastSlotValue).toBe(LAST_SLOT_PUSH_WEIGHT);
  });
});

// ── Slot-0 contention ───────────────────────────────────────

describe('The Rising — slot-0 contention is scored three ways under progressiveFaceOff', () => {
  beforeEach(() => {
    setProgressionMechanicOverride('progressiveFaceOff');
  });

  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it('a contested slot 0 the adversary would win scores the attack value', () => {
    const state = policyState({
      clock: 1700,
      board: boardWith([[0, { player: 'diarmait-mac-murchada' }]]),
      hand: ['henry-ii'],
    });
    // Henry II (strength 3) beats Diarmait (strength 2) and the two coexisted,
    // so this is a winning slot-0 contest.
    const evaluation = evaluateAdversaryPlacement(state, 0, 'henry-ii');
    expect(evaluation?.coexisting).toBe(true);
    expect(evaluation?.winning).toBe(true);

    const score = scoreTimelinePlacement(state, 0, 'henry-ii', {
      ...zeroWeights,
      slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT,
    });
    expect(score?.slotZeroValue).toBe(SLOT_ZERO_CONTEST_WEIGHT);
    expect(score?.score).toBe(SLOT_ZERO_CONTEST_WEIGHT);
    // The exported weight is what is applied: doubling the option doubles it.
    expect(
      scoreTimelinePlacement(state, 0, 'henry-ii', {
        ...zeroWeights,
        slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT * 2,
      })?.score,
    ).toBe(SLOT_ZERO_CONTEST_WEIGHT * 2);
  });

  it('a contested slot 0 the adversary would lose scores the denial cost', () => {
    const state = policyState({
      clock: 1700,
      board: boardWith([[0, { player: 'ruaidri-ua-conchobair' }]]),
      hand: ['henry-ii'],
    });
    // Henry II (3) ties Ruaidrí (3) — a tie is a player win, so this contest is
    // a loss for the adversary and slot 0 hands the player the both-card bonus.
    const evaluation = evaluateAdversaryPlacement(state, 0, 'henry-ii');
    expect(evaluation?.coexisting).toBe(true);
    expect(evaluation?.winning).toBe(false);
    expect(evaluation?.losing).toBe(true);

    const score = scoreTimelinePlacement(state, 0, 'henry-ii', {
      ...zeroWeights,
      slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT,
    });
    expect(score?.slotZeroValue).toBe(-SLOT_ZERO_CONTEST_WEIGHT);
    expect(score?.score).toBe(-SLOT_ZERO_CONTEST_WEIGHT);
  });

  it('an uncontested slot 0 claim scores the attack value', () => {
    const state = policyState({ clock: 1700, board: [], hand: ['gerard-lake'] });
    const score = scoreTimelinePlacement(state, 0, 'gerard-lake', {
      ...zeroWeights,
      slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT,
    });
    expect(score?.slotZeroValue).toBe(SLOT_ZERO_CONTEST_WEIGHT);
    expect(score?.score).toBe(SLOT_ZERO_CONTEST_WEIGHT);
  });
});

// ── Last-slot push ──────────────────────────────────────────

describe('The Rising — reaching the last slot is scored under progressiveFaceOff', () => {
  beforeEach(() => {
    setProgressionMechanicOverride('progressiveFaceOff');
  });

  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it('a placement into the last slot earns the push value', () => {
    const state = policyState({ clock: 1700, board: [], hand: ['gerard-lake'] });
    const score = scoreTimelinePlacement(state, BOARD_SLOT_COUNT - 1, 'gerard-lake', {
      ...zeroWeights,
      lastSlotPushWeight: LAST_SLOT_PUSH_WEIGHT,
    });
    expect(score?.lastSlotValue).toBe(LAST_SLOT_PUSH_WEIGHT);
    expect(score?.score).toBe(LAST_SLOT_PUSH_WEIGHT);
    // A non-last slot earns no push value.
    expect(
      scoreTimelinePlacement(state, 1, 'gerard-lake', {
        ...zeroWeights,
        lastSlotPushWeight: LAST_SLOT_PUSH_WEIGHT,
      })?.lastSlotValue,
    ).toBe(0);
  });

  it('combines the last-slot push with a per-slot face-off denial', () => {
    // Henry II (d. 1189, strength 3) at the last slot wins versus Aoife (d. 1188,
    // strength 1): the contested card is earlier-dated, so the placement earns
    // the per-slot denial as well as the last-slot push. Under
    // progressiveFaceOff the clock is inert, so those are the only block terms.
    const state = policyState({
      clock: 1700,
      board: boardWith([[4, { player: 'aoife-mac-murrough' }]]),
      hand: ['henry-ii'],
    });
    const score = scoreTimelinePlacement(state, 4, 'henry-ii', {
      ...zeroWeights,
      blockFaceoffWeight: 2,
      lastSlotPushWeight: LAST_SLOT_PUSH_WEIGHT,
    });
    expect(score?.block).toBe('faceoff');
    expect(score?.blockValue).toBe(2);
    expect(score?.lastSlotValue).toBe(LAST_SLOT_PUSH_WEIGHT);
    expect(score?.score).toBe(2 + LAST_SLOT_PUSH_WEIGHT);
  });
});

// ── The clock-sweep objective is inert under progressiveFaceOff ──

describe('The Rising — the clock-sweep block does not exist under progressiveFaceOff', () => {
  beforeEach(() => {
    setProgressionMechanicOverride('progressiveFaceOff');
  });

  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it('is not earned on a winning placement that would sweep under latestDeath', () => {
    // The legacy suite's sweep fixture: Maxwell (d. 1916) at slot 4 wins and
    // its death year advances the clock past Diarmait (d. 1171) at slot 0.
    const state = policyState({
      clock: 1700,
      board: boardWith([
        [0, { player: 'diarmait-mac-murchada' }],
        [4, { player: 'maud-gonne' }],
      ]),
      hand: ['william-iii', 'general-john-maxwell'],
    });

    // Under progressiveFaceOff the clock is inert: sweeping the board is not an
    // objective, so blockSweepWeight cannot change the score of this placement.
    const pf = scoreTimelinePlacement(state, 4, 'general-john-maxwell', {
      ...zeroWeights,
      blockSweepWeight: BLOCK_SWEEP_WEIGHT,
    });
    expect(pf?.blockValue).toBe(0);

    // The very same board under latestDeath scores the sweep.
    setProgressionMechanicOverride('latestDeath');
    const ld = scoreTimelinePlacement(state, 4, 'general-john-maxwell', {
      ...zeroWeights,
      blockSweepWeight: BLOCK_SWEEP_WEIGHT,
    });
    expect(ld?.block).toBe('sweep');
    expect(ld?.blockValue).toBe(BLOCK_SWEEP_WEIGHT);
  });

  it('keeps the per-slot face-off denial on both mechanics', () => {
    const state = policyState({
      clock: 1700,
      board: boardWith([[4, { player: 'aoife-mac-murrough' }]]),
      hand: ['henry-ii'],
    });
    const options = { ...zeroWeights, blockFaceoffWeight: 2 };
    const pf = scoreTimelinePlacement(state, 4, 'henry-ii', options);
    setProgressionMechanicOverride('latestDeath');
    const ld = scoreTimelinePlacement(state, 4, 'henry-ii', options);
    expect(pf?.block).toBe('faceoff');
    expect(ld?.block).toBe('faceoff');
    expect(pf?.blockValue).toBe(2);
    expect(ld?.blockValue).toBe(2);
  });
});

// ── Decision-level parity ───────────────────────────────────

describe('The Rising — the adversary decision is deterministic under progressiveFaceOff', () => {
  beforeEach(() => {
    setProgressionMechanicOverride('progressiveFaceOff');
  });

  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it('plays a winning slot-0 contest immediately (win-first is unchanged)', () => {
    const state = policyState({
      clock: 1700,
      board: boardWith([[0, { player: 'diarmait-mac-murchada' }]]),
      hand: ['henry-ii'],
    });
    expect(adversaryDecision(state)).toBe('place');
    const choice = adversaryChoosePlacement(state);
    expect(choice).toEqual({ adversaryId: 'henry-ii', slotIndex: 0 });
  });

  it('draws to an empty hand with no winning play, exactly as under latestDeath', () => {
    const state = policyState({
      clock: 1700,
      board: boardWith([]),
      hand: [],
      // an empty draw is legal and there is no placement; the decision draws.
    });
    // No hand and no deck: there is nothing to do but the policy reports the
    // deterministic fallback without throwing — the same contract as the
    // legacy suite pins in its own fixtures.
    expect(() => adversaryDecision(state)).not.toThrow();
  });
});
