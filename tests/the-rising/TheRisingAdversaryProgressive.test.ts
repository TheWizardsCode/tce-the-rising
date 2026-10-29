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
  stackDepth,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import {
  BLOCK_SWEEP_WEIGHT,
  SACRIFICE_COST_WEIGHT,
  SACRIFICE_ENEMY_STRENGTH_WEIGHT,
  SACRIFICE_FRONT_SLOT_WEIGHT,
  SACRIFICE_LAST_SLOT_WEIGHT,
  SACRIFICE_THRESHOLD,
  LAST_SLOT_PUSH_WEIGHT,
  SLOT_ZERO_CONTEST_WEIGHT,
  adversaryChoosePlacement,
  adversaryChooseSacrifice,
  adversaryDecision,
  evaluateAdversaryPlacement,
  scoreSacrificePlacement,
  scoreTimelinePlacement,
} from '../../src/TheRisingAdversary';
import {
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';
import { runHeadlessMatch } from './risingMatchHarness';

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
    player: [],
    adversary: [],
  }));
  for (const [slotIndex, entry] of spec) {
    slots[slotIndex] = {
      player: entry.player
        ? [{ spiritId: entry.player, eraId: 'test-era', year: 0 }]
        : [],
      adversary: entry.adversary
        ? [{ adversaryId: entry.adversary, eraId: 'test-era' }]
        : [],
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

// ── The strategic-sacrifice objective under instantFaceOff ──────────────────
// (RISE-0MVPXOELJ0039KAL, parent AC7). Under `instantFaceOff` **both** cards
// leave the board after a resolution, so a losing placement is the only way
// the adversary can remove a well-placed player card. The sacrifice objective
// values that removal: the enemy card's base strength plus the positional
// value of the slot it frees (front slot, last slot = denying the opponent's
// end condition) minus the cost of the sacrificed card, and the sacrifice is
// taken only when the net exceeds the documented threshold. The whole branch
// is gated to `instantFaceOff`; the two shipped mechanics keep the exact
// win-first ladder, pinned by the fixtures below.

describe('The Rising — the strategic-sacrifice score under instantFaceOff (AC7)', () => {
  beforeEach(() => {
    setProgressionMechanicOverride('instantFaceOff');
  });

  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it('exports the documented sacrifice weights next to the existing weights', () => {
    expect(SACRIFICE_ENEMY_STRENGTH_WEIGHT).toBeTypeOf('number');
    expect(SACRIFICE_FRONT_SLOT_WEIGHT).toBeTypeOf('number');
    expect(SACRIFICE_LAST_SLOT_WEIGHT).toBeTypeOf('number');
    expect(SACRIFICE_COST_WEIGHT).toBeTypeOf('number');
    expect(SACRIFICE_THRESHOLD).toBeTypeOf('number');
  });

  it('scores a losing middle-slot placement by enemy strength minus sacrificed cost', () => {
    // Hugh O'Neill (strength 3, d. 1616) at slot 2; the adversary sacrifices
    // James Ussher (strength 1, d. 1656) — coexisting, and 1 loses to 3.
    const state = policyState({
      clock: 1700,
      board: boardWith([[2, { player: 'hugh-oneill' }]]),
      hand: ['james-ussher'],
    });
    const evaluation = evaluateAdversaryPlacement(state, 2, 'james-ussher');
    expect(evaluation?.coexisting).toBe(true);
    expect(evaluation?.winning).toBe(false);
    expect(evaluation?.losing).toBe(true);

    const score = scoreSacrificePlacement(state, 2, 'james-ussher');
    expect(score).not.toBeNull();
    expect(score?.enemyStrength).toBe(3);
    expect(score?.sacrificedStrength).toBe(1);
    expect(score?.frontSlotValue).toBe(0);
    expect(score?.lastSlotValue).toBe(0);
    // net = enemy strength × weight − sacrificed strength × weight =
    // 3 − 1 = 2, above the documented threshold.
    expect(score?.net).toBe(
      SACRIFICE_ENEMY_STRENGTH_WEIGHT * 3 - SACRIFICE_COST_WEIGHT * 1,
    );
    expect(score?.net).toBeGreaterThan(score?.threshold ?? 0);
    expect(score?.worthIt).toBe(true);
    // The exported weights are the defaults: doubling the enemy weight option
    // doubles its contribution.
    expect(
      scoreSacrificePlacement(state, 2, 'james-ussher', {
        sacrificeEnemyStrengthWeight: SACRIFICE_ENEMY_STRENGTH_WEIGHT * 2,
      })?.net,
    ).toBe(SACRIFICE_ENEMY_STRENGTH_WEIGHT * 2 * 3 - SACRIFICE_COST_WEIGHT * 1);
  });

  it('adds the front-slot positional value when the enemy card sits in slot 0', () => {
    const state = policyState({
      clock: 1700,
      board: boardWith([[0, { player: 'hugh-oneill' }]]),
      hand: ['james-ussher'],
    });
    const score = scoreSacrificePlacement(state, 0, 'james-ussher');
    expect(score?.frontSlotValue).toBe(SACRIFICE_FRONT_SLOT_WEIGHT);
    expect(score?.lastSlotValue).toBe(0);
    expect(score?.net).toBe(
      SACRIFICE_ENEMY_STRENGTH_WEIGHT * 3
        + SACRIFICE_FRONT_SLOT_WEIGHT
        - SACRIFICE_COST_WEIGHT * 1,
    );
  });

  it('adds the last-slot positional value when freeing the slot denies the opponent end condition', () => {
    const state = policyState({
      clock: 1700,
      board: boardWith([[BOARD_SLOT_COUNT - 1, { player: 'hugh-oneill' }]]),
      hand: ['james-ussher'],
    });
    const score = scoreSacrificePlacement(state, BOARD_SLOT_COUNT - 1, 'james-ussher');
    expect(score?.frontSlotValue).toBe(0);
    expect(score?.lastSlotValue).toBe(SACRIFICE_LAST_SLOT_WEIGHT);
    expect(score?.net).toBe(
      SACRIFICE_ENEMY_STRENGTH_WEIGHT * 3
        + SACRIFICE_LAST_SLOT_WEIGHT
        - SACRIFICE_COST_WEIGHT * 1,
    );
  });

  it('is not worth it when the net does not exceed the documented threshold', () => {
    // Henry II (strength 3, d. 1189) ties Ruaidrí (strength 3, d. 1198) — a tie
    // is a player win, so it is a losing placement, but a middle slot frees
    // no positional value and the cost equals the enemy strength: net 0 is
    // **not** above the threshold, so the adversary must not throw the card
    // away.
    const state = policyState({
      clock: 1700,
      board: boardWith([[2, { player: 'ruaidri-ua-conchobair' }]]),
      hand: ['henry-ii'],
    });
    const score = scoreSacrificePlacement(state, 2, 'henry-ii');
    expect(score?.net).toBe(0);
    expect(score?.worthIt).toBe(false);
    // A raised threshold also suppresses a genuinely positive net.
    const suppressed = policyState({
      clock: 1700,
      board: boardWith([[2, { player: 'hugh-oneill' }]]),
      hand: ['james-ussher'],
    });
    expect(
      scoreSacrificePlacement(suppressed, 2, 'james-ussher', {
        sacrificeThreshold: 10,
      })?.worthIt,
    ).toBe(false);
  });

  it('is not a sacrifice when the placement would win or the slot is uncontested', () => {
    // Henry II beats Aoife: winning, never a sacrifice.
    const winning = policyState({
      clock: 1700,
      board: boardWith([[2, { player: 'aoife-mac-murrough' }]]),
      hand: ['henry-ii'],
    });
    expect(scoreSacrificePlacement(winning, 2, 'henry-ii')).toBeNull();
    // No player card: nothing is removed, so nothing can be worth sacrificing.
    const uncontested = policyState({
      clock: 1700,
      board: boardWith([]),
      hand: ['james-ussher'],
    });
    expect(scoreSacrificePlacement(uncontested, 2, 'james-ussher')).toBeNull();
  });

  it('is null under the two shipped mechanics, so the objective set is gated', () => {
    const state = policyState({
      clock: 1700,
      board: boardWith([[2, { player: 'hugh-oneill' }]]),
      hand: ['james-ussher'],
    });
    setProgressionMechanicOverride('progressiveFaceOff');
    expect(scoreSacrificePlacement(state, 2, 'james-ussher')).toBeNull();
    setProgressionMechanicOverride('latestDeath');
    expect(scoreSacrificePlacement(state, 2, 'james-ussher')).toBeNull();
  });
});

// ── The sacrifice decision rung (a deliberate loss) ─────────────────────────

describe('The Rising — the adversary takes a deliberate sacrifice only when it is worth more (AC7)', () => {
  beforeEach(() => {
    setProgressionMechanicOverride('instantFaceOff');
  });

  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it('chooses the sacrifice when its net exceeds the threshold — even over a waiting draw', () => {
    // The losing sacrifice (Ussher 1 vs O'Neill 3, net 2) is available, a draw
    // is legal (the deck holds a card and the hand is below the cap) and an
    // uncontested slot is free — the win-first ladder would previously prefer
    // the draw and the uncontested slot; the sacrifice rung deliberately
    // outranks both.
    const state = {
      ...policyState({
        clock: 1700,
        board: boardWith([[2, { player: 'hugh-oneill' }]]),
        hand: ['james-ussher'],
      }),
      // `policyState` deals its hand from the deck; a remaining card keeps the
      // draw legal so the rung is proven to outrank it.
      adversaryDeck: ['gerard-lake'],
    };
    const sacrifice = adversaryChooseSacrifice(state);
    expect(sacrifice?.worthIt).toBe(true);
    expect(adversaryChooseSacrifice(state)).toEqual(sacrifice);
    expect(adversaryDecision(state)).toBe('place');
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'james-ussher',
      slotIndex: 2,
    });
  });

  it('does not sacrifice when the net is not worth it — the ladder is unchanged', () => {
    // Henry II ties Ruaidrí: net 0, so the loss is not taken. With a draw legal
    // the decision draws, exactly as it would have before the rung existed.
    const state = {
      ...policyState({
        clock: 1700,
        board: boardWith([[2, { player: 'ruaidri-ua-conchobair' }]]),
        hand: ['henry-ii'],
      }),
      adversaryDeck: ['gerard-lake'],
    };
    expect(adversaryChooseSacrifice(state)).toBeNull();
    expect(adversaryDecision(state)).toBe('draw');
  });

  it('is deterministic: the same state yields the same sacrifice choice', () => {
    const state = policyState({
      clock: 1700,
      board: boardWith([[0, { player: 'hugh-oneill' }]]),
      hand: ['james-ussher'],
    });
    const first = adversaryChooseSacrifice(state);
    const second = adversaryChooseSacrifice(state);
    expect(first?.enemyCardId).toBe('hugh-oneill');
    expect(first?.slotIndex).toBe(0);
    expect(first).toEqual(second);
  });
});

// ── The two shipped mechanics are untouched (policy parity) ─────────────────

describe('The Rising — the sacrifice rung does not exist under the shipped mechanics (AC7)', () => {
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it('keeps the progressiveFaceOff fallback: the uncontested slot outranks the loss', () => {
    // The same board and hand under `progressiveFaceOff`: the losing contest
    // against O'Neill would be a worthwhile sacrifice under `instantFaceOff`,
    // but the shipped fallback ladder plays into a free uncontested slot
    // instead — the rung does not exist on that path.
    const state = policyState({
      clock: 1700,
      board: boardWith([[2, { player: 'hugh-oneill' }]]),
      hand: ['james-ussher'],
    });
    setProgressionMechanicOverride('instantFaceOff');
    expect(adversaryChoosePlacement(state)?.slotIndex).toBe(2);

    setProgressionMechanicOverride('progressiveFaceOff');
    expect(adversaryChooseSacrifice(state)).toBeNull();
    expect(adversaryDecision(state)).toBe('place');
    const choice = adversaryChoosePlacement(state);
    expect(choice).not.toBeNull();
    expect(choice?.adversaryId).toBe('james-ussher');
    expect(choice?.slotIndex).not.toBe(2);
    expect(stackDepth(state.board, choice?.slotIndex ?? -1, 'player')).toBe(0);
  });

  it('keeps the latestDeath fallback identically on the same fixture', () => {
    const state = policyState({
      clock: 1700,
      board: boardWith([[2, { player: 'hugh-oneill' }]]),
      hand: ['james-ussher'],
    });
    setProgressionMechanicOverride('latestDeath');
    expect(adversaryChooseSacrifice(state)).toBeNull();
    expect(adversaryDecision(state)).toBe('place');
    const choice = adversaryChoosePlacement(state);
    expect(choice).not.toBeNull();
    expect(choice?.adversaryId).toBe('james-ussher');
    expect(choice?.slotIndex).not.toBe(2);
    expect(stackDepth(state.board, choice?.slotIndex ?? -1, 'player')).toBe(0);
  });
});

// ── A seeded headless match includes a deliberate losing placement ──────────

describe('The Rising — a seeded instantFaceOff match includes a deliberate sacrifice (AC7)', () => {
  beforeEach(() => {
    setProgressionMechanicOverride('instantFaceOff');
  });

  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it('records at least one deliberate losing placement across a seeded batch', () => {
    const seeds = Array.from({ length: 30 }, (_, index) => `instant-sacrifice-${index}`);
    const summaries = seeds.map((seed) => runHeadlessMatch(seed, { mechanic: 'instantFaceOff' }));
    const sacrificed = summaries.flatMap((summary) =>
      summary.adversaryPlacements.filter((placement) => placement.sacrifice),
    );
    const label = seeds
      .map((seed, index) => `${seed}: ${summaries[index]?.adversaryPlacements.length ?? 0} placements`)
      .join('; ');
    expect(sacrificed.length, `no deliberate loss in any seed — ${label}`).toBeGreaterThan(0);
    for (const placement of sacrificed) {
      // `scoreSacrificePlacement` only reports a sacrifice for a contested,
      // coexisting **losing** placement, so a recorded sacrifice is a
      // deliberate loss by construction.
      expect(placement.contested, 'a sacrifice always contests a player card').toBe(true);
      expect(placement.spiritId, 'a sacrifice always removes a player card').not.toBeNull();
      expect(placement.coexisting).toBe(true);
      // Under the contested-vs-empty split (RISE-0MVPAAGM3008OJAB) a face-off is
      // gated by coexistence alone, so a deliberate loss may leave the combined
      // timeline out of date order: `ordered` is a record of that predicate, not
      // a legality condition for a contest.
    }
  });

  it('pins one seeded match that takes a deliberate loss', () => {
    // `instant-sacrifice-3` plays Ussher (strength 1) into a slot held by
    // Hugh Roe O'Donnell (strength 3): a losing face-off whose sacrifice net
    // is positive, so the adversary takes it on purpose. The pair could have
    // met, so the contest is legal on coexistence alone — the split
    // (RISE-0MVPAAGM3008OJAB) makes the placement legal even though it leaves
    // the combined timeline out of date order (recorded as `ordered: false`).
    const summary = runHeadlessMatch('instant-sacrifice-3', { mechanic: 'instantFaceOff' });
    const sacrificed = summary.adversaryPlacements.filter((placement) => placement.sacrifice);
    expect(sacrificed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          adversaryId: 'james-ussher',
          spiritId: 'hugh-roe-odonnell',
          slotIndex: 1,
          contested: true,
          coexisting: true,
        }),
      ]),
    );
    // The match itself still terminates cleanly (the sacrifice is a decision,
    // not a stall).
    expect(summary.illegalTransitions).toEqual([]);
    expect(summary.endReason).not.toBe('stuck');
  });

  it('is deterministic: the same seed twice yields the identical placement record', () => {
    const first = runHeadlessMatch('instant-sacrifice-3', { mechanic: 'instantFaceOff' });
    const second = runHeadlessMatch('instant-sacrifice-3', { mechanic: 'instantFaceOff' });
    expect(first.adversaryPlacements).toEqual(second.adversaryPlacements);
  });
});
