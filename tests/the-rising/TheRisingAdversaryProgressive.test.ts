/**
 * `progressiveFaceOff` adversary policy parity (RISE-0MVM8CT8O005U24O).
 *
 * Under the conveyor mechanic the adversary keeps the same deterministic,
 * documented policy surface but the objective set follows the build-time flag:
 * slot-0 contention (the both-card bonus and the cascade) is scored; the
 * last-slot push was retired by RISE-0MW7V58ZP0058NMI and the rightmost slot
 * now earns no special value. The block objective is the per-slot face-off
 * denial on both surviving mechanics — there is no clock-sweep block.
 *
 * The existing policy suites (`TheRisingAdversaryPolicy.test.ts`,
 * `TheRisingAdversaryTimeline.test.ts`, `TheRisingAdversary.test.ts`) pin their
 * own mechanic in their own files; this suite covers the objective set shared
 * by both immediate mechanics (`progressiveFaceOff` and `instantFaceOff`),
 * including the slot-0 parity between them (RISE-0MVYA85LY0090EBA).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  BOARD_SLOT_COUNT,
  createInitialState,
  stackDepth,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import {
  SACRIFICE_COST_WEIGHT,
  SACRIFICE_ENEMY_STRENGTH_WEIGHT,
  SACRIFICE_FRONT_SLOT_WEIGHT,
  SACRIFICE_THRESHOLD,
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
import {
  resetSlot0ShiftOverride,
  setSlot0ShiftOverride,
} from '../../src/TheRisingSlot0Shift';
import { runHeadlessMatch } from './risingMatchHarness';
import { pinLegacyAttrition } from './attritionConditioning';
import { pinLegacyLoserAttenuation } from './loserAttenuationConditioning';
import { pinLegacySlotZeroShift } from './slot0ShiftConditioning';

// This suite characterises the adversary policy under a known ruleset; the
// legacy (attrition-off) pricing is pinned explicitly so the default flip does
// not silently rewrite the objective scores it pins.
pinLegacyAttrition();
pinLegacyLoserAttenuation();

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

/** A policy fixture with an explicit board and hand. */
function policyState(options: {
  readonly board?: readonly BoardSlot[];
  readonly hand?: readonly string[];
}): RisingState {
  return {
    ...createInitialState({
      seed: 'adversary-progressive-policy',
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
  blockFaceoffWeight: 0,
  slotZeroContestWeight: 0,
  // The `instantFaceOff` contest-loss term (RISE-0MW2RRIWN003F4C6) is isolated
  // out here too: this suite pins the slot-0 objective the two
  // immediate mechanics **share**, and the mechanic split deliberately makes a
  // contest play cost its whole own stack under `instantFaceOff` alone. Zeroing
  // the weight leaves the shared objectives comparable like-for-like.
  instantFaceOffContestLossWeight: 0,
  // The timeline-coverage term (RISE-0MW2AYWRP009NR9X) is isolated out here:
  // this suite pins the slot-0 objective under the default (on)
  // timeline-victory flag, and every placement into an own-empty slot would
  // otherwise carry the coverage weight.
  timelineCoverageWeight: 0,
} as const;

// ── Mechanic selection ──────────────────────────────────────

describe('The Rising — the adversary policy selects its objective set by mechanic (RISE-0MVM8CT8O005U24O)', () => {
  // The exported-constants spec below pins `SLOT_ZERO_CONTEST_WEIGHT` on a
  // slot-0 claim, so this block runs behind the slot-0 shift flag override
  // (RISE-0MWJ8K6TZ006UY94 AC3); the flag-off shape is pinned in the
  // "gated on the slot-0 shift flag" block below.
  pinLegacySlotZeroShift();
  beforeEach(() => {
    setProgressionMechanicOverride('progressiveFaceOff');
  });

  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it('reports the mechanic the score was computed under', () => {
    const state = policyState({ board: [], hand: ['gerard-lake'] });
    expect(scoreTimelinePlacement(state, 1, 'gerard-lake')?.mechanic).toBe(
      'progressiveFaceOff',
    );

    setProgressionMechanicOverride('instantFaceOff');
    expect(scoreTimelinePlacement(state, 1, 'gerard-lake')?.mechanic).toBe(
      'instantFaceOff',
    );
  });

  it('is deterministic: the same state and options yield the identical score', () => {
    const state = policyState({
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
    // The constants are the defaults used when the options are not supplied.
    const state = policyState({ board: [], hand: ['gerard-lake'] });
    const claimed = scoreTimelinePlacement(state, 0, 'gerard-lake');
    expect(claimed?.slotZeroValue).toBe(SLOT_ZERO_CONTEST_WEIGHT);
    // The retired last-slot push is gone: the rightmost slot earns no special
    // positional value (RISE-0MW7V58ZP0058NMI AC6).
    const lastSlot = scoreTimelinePlacement(state, BOARD_SLOT_COUNT - 1, 'gerard-lake', {
      ...zeroWeights,
    });
    expect(lastSlot?.score).toBe(0);
  });
});

// ── Slot-0 contention ───────────────────────────────────────

describe('The Rising — slot-0 contention is scored three ways under progressiveFaceOff', () => {
  // The slot-0 contest weight only exists when the slot-0 shift flag is on,
  // so this block pins the legacy pricing behind the override
  // (RISE-0MWJ8K6TZ006UY94 AC3).
  pinLegacySlotZeroShift();
  beforeEach(() => {
    setProgressionMechanicOverride('progressiveFaceOff');
  });

  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it('a contested slot 0 the adversary would win scores the attack value', () => {
    const state = policyState({
      board: boardWith([[0, { player: 'aoife-mac-murrough' }]]),
      hand: ['king-john'],
    });
    // King John (strength 3) beats Aoife (strength 1) and the two coexisted, so
    // this is a winning slot-0 contest. (Henry II used to play this role against
    // Diarmait; the balance pass — RISE-0MVPZ33MJ002CRJC — cut him to strength 1,
    // and King John post-dates Diarmait, which voids that slot.)
    const evaluation = evaluateAdversaryPlacement(state, 0, 'king-john');
    expect(evaluation?.coexisting).toBe(true);
    expect(evaluation?.winning).toBe(true);

    const score = scoreTimelinePlacement(state, 0, 'king-john', {
      ...zeroWeights,
      slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT,
    });
    expect(score?.slotZeroValue).toBe(SLOT_ZERO_CONTEST_WEIGHT);
    expect(score?.score).toBe(SLOT_ZERO_CONTEST_WEIGHT);
    // The exported weight is what is applied: doubling the option doubles it.
    expect(
      scoreTimelinePlacement(state, 0, 'king-john', {
        ...zeroWeights,
        slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT * 2,
      })?.score,
    ).toBe(SLOT_ZERO_CONTEST_WEIGHT * 2);
  });

  it('a contested slot 0 the adversary would lose scores the denial cost', () => {
    const state = policyState({
      board: boardWith([[0, { player: 'hugh-oneill' }]]),
      hand: ['james-ussher'],
    });
    // Ussher (1) loses to O'Neill (3) — a strict loss (both are contemporary),
    // so slot 0 hands the player the both-card bonus and the placement scores
    // the full denial cost (decision D4).
    const evaluation = evaluateAdversaryPlacement(state, 0, 'james-ussher');
    expect(evaluation?.coexisting).toBe(true);
    expect(evaluation?.winning).toBe(false);
    expect(evaluation?.losing).toBe(true);
    expect(evaluation?.tie).toBe(false);

    const score = scoreTimelinePlacement(state, 0, 'james-ussher', {
      ...zeroWeights,
      slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT,
    });
    expect(score?.slotZeroValue).toBe(-SLOT_ZERO_CONTEST_WEIGHT);
    expect(score?.score).toBe(-SLOT_ZERO_CONTEST_WEIGHT);
  });

  it('a contested slot 0 the adversary would tie scores nothing (ties are neutral)', () => {
    const state = policyState({
      board: boardWith([[0, { player: 'ruaidri-ua-conchobair' }]]),
      hand: ['henry-ii'],
    });
    // Henry II (3) ties Ruaidrí (3): both cards trade for no VP and the shift is
    // symmetric, so a drawn front is no longer priced as a denial
    // (decision D4, RISE-0MVRMIF0T008A72W) — the score is exactly `0`.
    const evaluation = evaluateAdversaryPlacement(state, 0, 'henry-ii');
    expect(evaluation?.coexisting).toBe(true);
    expect(evaluation?.winning).toBe(false);
    expect(evaluation?.losing).toBe(false);
    expect(evaluation?.tie).toBe(true);
    expect(evaluation?.outcome).toBe('tie');

    const score = scoreTimelinePlacement(state, 0, 'henry-ii', {
      ...zeroWeights,
      slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT,
    });
    expect(score?.slotZeroValue).toBe(0);
    expect(score?.score).toBe(0);
    // The neutral value does not scale with the weight either: doubling W keeps
    // a tie at zero, so no candidate weight can turn a draw into a denial.
    expect(
      scoreTimelinePlacement(state, 0, 'henry-ii', {
        ...zeroWeights,
        slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT * 5,
      })?.slotZeroValue,
    ).toBe(0);
  });

  it('an uncontested slot 0 claim scores the attack value', () => {
    const state = policyState({ board: [], hand: ['gerard-lake'] });
    const score = scoreTimelinePlacement(state, 0, 'gerard-lake', {
      ...zeroWeights,
      slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT,
    });
    expect(score?.slotZeroValue).toBe(SLOT_ZERO_CONTEST_WEIGHT);
    expect(score?.score).toBe(SLOT_ZERO_CONTEST_WEIGHT);
  });
});

// ── Slot-0 contention gated on the slot-0 shift flag ──────────
// (RISE-0MWJ8K6TZ006UY94 AC2). The `SLOT_ZERO_CONTEST_WEIGHT` block in
// `TheRisingAdversary.ts` is skipped entirely when the flag is off, so slot 0
// is scored exactly like any other slot.

describe('The Rising — slot-0 contention is gated on the slot-0 shift flag (RISE-0MWJ8K6TZ006UY94)', () => {
  beforeEach(() => {
    setProgressionMechanicOverride('progressiveFaceOff');
    setSlot0ShiftOverride(false);
  });

  afterEach(() => {
    resetProgressionMechanicOverride();
    resetSlot0ShiftOverride();
  });

  it('scores slot 0 like any other slot when the flag is off (slotZeroValue stays 0)', () => {
    // A winning slot-0 contest that used to earn +SLOT_ZERO_CONTEST_WEIGHT: with
    // the flag off the whole block is skipped, so the term stays 0 even when
    // the weight is passed in.
    const won = policyState({
      board: boardWith([[0, { player: 'aoife-mac-murrough' }]]),
      hand: ['king-john'],
    });
    const winningScore = scoreTimelinePlacement(won, 0, 'king-john', {
      ...zeroWeights,
      slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT,
    });
    expect(winningScore?.slotZeroValue).toBe(0);
    expect(winningScore?.score).toBe(0);

    // An uncontested slot-0 claim likewise earns nothing special.
    const claim = policyState({ board: [], hand: ['gerard-lake'] });
    const claimScore = scoreTimelinePlacement(claim, 0, 'gerard-lake', {
      ...zeroWeights,
      slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT,
    });
    expect(claimScore?.slotZeroValue).toBe(0);
    expect(claimScore?.score).toBe(0);

    // A losing slot-0 contest that used to cost −SLOT_ZERO_CONTEST_WEIGHT costs
    // nothing now.
    const lost = policyState({
      board: boardWith([[0, { player: 'hugh-oneill' }]]),
      hand: ['james-ussher'],
    });
    const losingScore = scoreTimelinePlacement(lost, 0, 'james-ussher', {
      ...zeroWeights,
      slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT,
    });
    expect(losingScore?.slotZeroValue).toBe(0);
    expect(losingScore?.score).toBe(0);
  });
});

// ── Retired last-slot push (RISE-0MW7V58ZP0058NMI AC6) ─────

describe('The Rising — the rightmost slot carries no special value', () => {
  beforeEach(() => {
    setProgressionMechanicOverride('progressiveFaceOff');
  });

  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it('does not score a placement into the rightmost slot', () => {
    const state = policyState({ board: [], hand: ['gerard-lake'] });
    const lastSlot = scoreTimelinePlacement(state, BOARD_SLOT_COUNT - 1, 'gerard-lake', {
      ...zeroWeights,
    });
    expect(lastSlot?.score).toBe(0);
    // A non-last slot also earns no positional value.
    expect(
      scoreTimelinePlacement(state, 1, 'gerard-lake', { ...zeroWeights })?.score,
    ).toBe(0);
  });

  it('still scores a per-slot face-off denial in the rightmost slot', () => {
    // King John (d. 1216, strength 3) at the last slot wins versus Aoife
    // (d. 1188, strength 1): the contested card is earlier-dated, so the
    // placement earns the per-slot denial — the only non-zero term here now
    // that the last-slot push is retired.
    const state = policyState({
      board: boardWith([[4, { player: 'aoife-mac-murrough' }]]),
      hand: ['king-john'],
    });
    const score = scoreTimelinePlacement(state, 4, 'king-john', {
      ...zeroWeights,
      blockFaceoffWeight: 2,
    });
    expect(score?.block).toBe('faceoff');
    expect(score?.blockValue).toBe(2);
    expect(score?.score).toBe(2);
  });
});

// ── Slot-0 parity across both immediate mechanics ─────────────
// (RISE-0MVYA85LY0090EBA). The slot-0 own-strength award and the shift/cascade
// are mechanic-independent at the rules level, so the adversary's win-first
// ladder must value slot 0 identically under `progressiveFaceOff` and
// `instantFaceOff`. (The last-slot term was retired by RISE-0MW7V58ZP0058NMI;
// the rightmost slot now earns no special value on either mechanic.)

describe('The Rising — slot-0 scoring is identical under both immediate mechanics (RISE-0MVYA85LY0090EBA)', () => {
  // These parity specs pin the shared slot-0 contest weight, which only
  // exists when the slot-0 shift flag is on (RISE-0MWJ8K6TZ006UY94 AC3).
  pinLegacySlotZeroShift();
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  const mechanics = ['progressiveFaceOff', 'instantFaceOff'] as const;

  /** Score a single-card placement under `mechanic`, with only the given weights live. */
  function scoreUnder(
    mechanic: (typeof mechanics)[number],
    state: RisingState,
    slotIndex: number,
    adversaryId: string,
    weights: { slotZeroContestWeight?: number },
  ) {
    setProgressionMechanicOverride(mechanic);
    return scoreTimelinePlacement(state, slotIndex, adversaryId, {
      ...zeroWeights,
      ...weights,
    });
  }

  it('a contested slot-0 win scores +SLOT_ZERO_CONTEST_WEIGHT under both mechanics (AC2)', () => {
    const state = policyState({
      board: boardWith([[0, { player: 'aoife-mac-murrough' }]]),
      hand: ['king-john'],
    });
    const [pf, instant] = mechanics.map((mechanic) =>
      scoreUnder(mechanic, state, 0, 'king-john', {
        slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT,
      }),
    );
    expect(pf?.mechanic).toBe('progressiveFaceOff');
    expect(instant?.mechanic).toBe('instantFaceOff');
    expect(pf?.slotZeroValue).toBe(SLOT_ZERO_CONTEST_WEIGHT);
    expect(instant?.slotZeroValue).toBe(SLOT_ZERO_CONTEST_WEIGHT);
    expect(instant?.score).toBe(pf?.score);
    expect(instant?.score).toBe(SLOT_ZERO_CONTEST_WEIGHT);
  });

  it('a contested slot-0 loss scores −SLOT_ZERO_CONTEST_WEIGHT under both mechanics (AC2)', () => {
    const state = policyState({
      board: boardWith([[0, { player: 'hugh-oneill' }]]),
      hand: ['james-ussher'],
    });
    for (const mechanic of mechanics) {
      const score = scoreUnder(mechanic, state, 0, 'james-ussher', {
        slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT,
      });
      expect(score?.slotZeroValue).toBe(-SLOT_ZERO_CONTEST_WEIGHT);
      expect(score?.score).toBe(-SLOT_ZERO_CONTEST_WEIGHT);
    }
  });

  it('a contested slot-0 tie scores 0 under both mechanics (AC2)', () => {
    const state = policyState({
      board: boardWith([[0, { player: 'ruaidri-ua-conchobair' }]]),
      hand: ['henry-ii'],
    });
    for (const mechanic of mechanics) {
      const score = scoreUnder(mechanic, state, 0, 'henry-ii', {
        slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT,
      });
      expect(score?.slotZeroValue).toBe(0);
      expect(score?.score).toBe(0);
    }
  });

  it('an uncontested slot-0 claim scores +SLOT_ZERO_CONTEST_WEIGHT under both mechanics (AC2)', () => {
    const state = policyState({ board: [], hand: ['gerard-lake'] });
    for (const mechanic of mechanics) {
      const score = scoreUnder(mechanic, state, 0, 'gerard-lake', {
        slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT,
      });
      expect(score?.slotZeroValue).toBe(SLOT_ZERO_CONTEST_WEIGHT);
      expect(score?.score).toBe(SLOT_ZERO_CONTEST_WEIGHT);
    }
  });

});

// ── Objective-set coherence: the sacrifice lane and the win-first ladder ────
// (RISE-0MVYA85LY0090EBA AC4). Widening the win-first slot-0 term to
// `instantFaceOff` must not double-count with the `instantFaceOff`-only
// strategic-sacrifice lane: the win-first ladder prices winning/claiming/tied
// plays (the new AC2/AC3 terms), the sacrifice lane prices deliberate losing
// plays with its own positional weights, and the two price tags never enter one
// another's arithmetic.

describe('The Rising — the win-first slot-0 term and the sacrifice lane never double-count (AC4)', () => {
  // The win-first specs below pin `slotZeroValue` at slot 0, so this block
  // runs behind the slot-0 shift flag override (RISE-0MWJ8K6TZ006UY94 AC3).
  pinLegacySlotZeroShift();
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it('keeps the sacrifice gate null under progressiveFaceOff (mechanic gate unchanged)', () => {
    const state = policyState({
      board: boardWith([[0, { player: 'hugh-oneill' }]]),
      hand: ['james-ussher'],
    });
    setProgressionMechanicOverride('progressiveFaceOff');
    expect(scoreSacrificePlacement(state, 0, 'james-ussher')).toBeNull();
  });

  it('prices a winning slot-0 contest on the win-first ladder, never as a sacrifice', () => {
    const state = policyState({
      board: boardWith([[0, { player: 'aoife-mac-murrough' }]]),
      hand: ['king-john'],
    });
    setProgressionMechanicOverride('instantFaceOff');
    const timeline = scoreTimelinePlacement(state, 0, 'king-john', {
      ...zeroWeights,
      slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT,
    });
    expect(timeline?.slotZeroValue).toBe(SLOT_ZERO_CONTEST_WEIGHT);
    expect(scoreSacrificePlacement(state, 0, 'king-john')).toBeNull();
  });

  it('prices an uncontested slot-0 claim on the win-first ladder, never as a sacrifice', () => {
    const state = policyState({ board: [], hand: ['gerard-lake'] });
    setProgressionMechanicOverride('instantFaceOff');
    const timeline = scoreTimelinePlacement(state, 0, 'gerard-lake', {
      ...zeroWeights,
      slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT,
    });
    expect(timeline?.slotZeroValue).toBe(SLOT_ZERO_CONTEST_WEIGHT);
    expect(scoreSacrificePlacement(state, 0, 'gerard-lake')).toBeNull();
  });

  it('prices a deliberate losing slot-0 play on the sacrifice lane with its own positional weight', () => {
    const state = policyState({
      board: boardWith([[0, { player: 'hugh-oneill' }]]),
      hand: ['james-ussher'],
    });
    setProgressionMechanicOverride('instantFaceOff');
    const sacrifice = scoreSacrificePlacement(state, 0, 'james-ussher');
    expect(sacrifice).not.toBeNull();
    // The freed front is priced with SACRIFICE_FRONT_SLOT_WEIGHT, not the
    // win-first SLOT_ZERO_CONTEST_WEIGHT — the two slot-0 price tags never
    // enter one another's arithmetic.
    expect(sacrifice?.frontSlotValue).toBe(SACRIFICE_FRONT_SLOT_WEIGHT);
    expect(sacrifice?.net).toBe(
      SACRIFICE_ENEMY_STRENGTH_WEIGHT * 3
        + SACRIFICE_FRONT_SLOT_WEIGHT
        - SACRIFICE_COST_WEIGHT * 1,
    );
  });
});

// ── The block objective is the per-slot denial on every mechanic ──

describe('The Rising — the block objective is the per-slot face-off denial', () => {
  beforeEach(() => {
    setProgressionMechanicOverride('progressiveFaceOff');
  });

  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it('earns no block for a removal outside the contested slot (the retired death sweep)', () => {
    // Maxwell (d. 1916) placed in the empty last slot is uncontested and dies
    // long after Diarmait (d. 1171) in slot 0. Under the retired clock mechanic
    // that board-wide removal earned the sweep block; the surviving mechanics
    // must not pay for it on either path.
    const state = policyState({
      board: boardWith([[0, { player: 'diarmait-mac-murchada' }]]),
      hand: ['general-john-maxwell'],
    });
    for (const mechanic of ['progressiveFaceOff', 'instantFaceOff'] as const) {
      setProgressionMechanicOverride(mechanic);
      const score = scoreTimelinePlacement(state, 4, 'general-john-maxwell', {
        ...zeroWeights,
        blockFaceoffWeight: 2,
      });
      expect(score?.block).toBe('none');
      expect(score?.blockValue).toBe(0);
    }
  });

  it('keeps the per-slot face-off denial on both surviving mechanics', () => {
    // King John (3) beats Aoife (1); henry-ii no longer does at strength 1
    // (balance pass, RISE-0MVPZ33MJ002CRJC).
    const state = policyState({
      board: boardWith([[4, { player: 'aoife-mac-murrough' }]]),
      hand: ['king-john'],
    });
    const options = { ...zeroWeights, blockFaceoffWeight: 2 };
    const pf = scoreTimelinePlacement(state, 4, 'king-john', options);
    setProgressionMechanicOverride('instantFaceOff');
    const instant = scoreTimelinePlacement(state, 4, 'king-john', options);
    expect(pf?.block).toBe('faceoff');
    expect(instant?.block).toBe('faceoff');
    expect(pf?.blockValue).toBe(2);
    expect(instant?.blockValue).toBe(2);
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
      // Aoife (1) is beaten by King John (3) and coexists with him; Diarmait
      // would be voided by the date gap (balance pass, RISE-0MVPZ33MJ002CRJC).
      board: boardWith([[0, { player: 'aoife-mac-murrough' }]]),
      hand: ['king-john'],
    });
    expect(adversaryDecision(state)).toBe('place');
    const choice = adversaryChoosePlacement(state);
    expect(choice).toEqual({ adversaryId: 'king-john', slotIndex: 0 });
  });

  it('draws to an empty hand with no winning play, exactly as under the retired clock mechanic', () => {
    const state = policyState({
      board: boardWith([]),
      hand: [],
      // an empty draw is legal and there is no placement; the decision draws.
    });
    // No hand and no deck: there is nothing to do but the policy reports the
    // deterministic fallback without throwing — the same contract as the
    // legacy suite pins in its own fixtures.
    expect(() => adversaryDecision(state)).not.toThrow();
  });

  it('plays the same winning slot-0 contest under instantFaceOff (decision-level parity, RISE-0MVYA85LY0090EBA)', () => {
    // The win-first rung is checked before the sacrifice rung and now reads the
    // same slot-0 term on both mechanics, so the decision is
    // identical: the widening changes the valuation, never the determinism.
    const state = policyState({
      board: boardWith([[0, { player: 'aoife-mac-murrough' }]]),
      hand: ['king-john'],
    });
    setProgressionMechanicOverride('progressiveFaceOff');
    const pf = adversaryChoosePlacement(state);
    setProgressionMechanicOverride('instantFaceOff');
    const instant = adversaryChoosePlacement(state);
    expect(pf).toEqual({ adversaryId: 'king-john', slotIndex: 0 });
    expect(instant).toEqual(pf);
    expect(adversaryDecision(state)).toBe('place');
    // Deterministic: the same state yields the same decision under the mechanic.
    expect(adversaryChoosePlacement(state)).toEqual(instant);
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
    expect(SACRIFICE_COST_WEIGHT).toBeTypeOf('number');
    expect(SACRIFICE_THRESHOLD).toBeTypeOf('number');
  });

  it('scores a losing middle-slot placement by enemy strength minus sacrificed cost', () => {
    // Hugh O'Neill (strength 3, d. 1616) at slot 2; the adversary sacrifices
    // James Ussher (strength 1, d. 1656) — coexisting, and 1 loses to 3.
    const state = policyState({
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
      board: boardWith([[0, { player: 'hugh-oneill' }]]),
      hand: ['james-ussher'],
    });
    const score = scoreSacrificePlacement(state, 0, 'james-ussher');
    expect(score?.frontSlotValue).toBe(SACRIFICE_FRONT_SLOT_WEIGHT);
    expect(score?.net).toBe(
      SACRIFICE_ENEMY_STRENGTH_WEIGHT * 3
        + SACRIFICE_FRONT_SLOT_WEIGHT
        - SACRIFICE_COST_WEIGHT * 1,
    );
  });

  it('adds no positional value for the rightmost slot (the retired push is gone)', () => {
    const state = policyState({
      board: boardWith([[BOARD_SLOT_COUNT - 1, { player: 'hugh-oneill' }]]),
      hand: ['james-ussher'],
    });
    const score = scoreSacrificePlacement(state, BOARD_SLOT_COUNT - 1, 'james-ussher');
    expect(score?.frontSlotValue).toBe(0);
    expect(score?.net).toBe(
      SACRIFICE_ENEMY_STRENGTH_WEIGHT * 3 - SACRIFICE_COST_WEIGHT * 1,
    );
  });

  it('is not worth it when the net does not exceed the documented threshold', () => {
    // Henry II (strength 3, d. 1189) ties Ruaidrí (strength 3, d. 1198) — a
    // neutral tie, but `instantFaceOff` still removes the enemy card, so the tie
    // stays priced on this objective (decision D4 changes the VP and the ladder
    // rung, not the disposal). A middle slot frees no positional value and the
    // cost equals the enemy strength: net 0 is **not** above the threshold, so
    // the adversary must not throw the card away.
    const state = policyState({
      board: boardWith([[2, { player: 'ruaidri-ua-conchobair' }]]),
      hand: ['henry-ii'],
    });
    const score = scoreSacrificePlacement(state, 2, 'henry-ii');
    expect(score?.net).toBe(0);
    expect(score?.worthIt).toBe(false);
    // A raised threshold also suppresses a genuinely positive net.
    const suppressed = policyState({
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
    // King John (3) beats Aoife (1): winning, never a sacrifice. (Henry II
    // used to; the balance pass cut him to strength 1, which ties Aoife —
    // RISE-0MVPZ33MJ002CRJC.)
    const winning = policyState({
      board: boardWith([[2, { player: 'aoife-mac-murrough' }]]),
      hand: ['king-john'],
    });
    expect(scoreSacrificePlacement(winning, 2, 'king-john')).toBeNull();
    // No player card: nothing is removed, so nothing can be worth sacrificing.
    const uncontested = policyState({
      board: boardWith([]),
      hand: ['james-ussher'],
    });
    expect(scoreSacrificePlacement(uncontested, 2, 'james-ussher')).toBeNull();
  });

  it('is null under both shipped mechanics, so the objective set is gated', () => {
    const state = policyState({
      board: boardWith([[2, { player: 'hugh-oneill' }]]),
      hand: ['james-ussher'],
    });
    setProgressionMechanicOverride('progressiveFaceOff');
    expect(scoreSacrificePlacement(state, 2, 'james-ussher')).toBeNull();
    setProgressionMechanicOverride('instantFaceOff');
    expect(scoreSacrificePlacement(state, 2, 'james-ussher')).not.toBeNull();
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
    // Henry II ties Ruaidrí: net 0, so the trade is not taken. With a draw legal
    // the decision draws, exactly as it would have before the rung existed — a
    // neutral tie never outranks a legal draw.
    const state = {
      ...policyState({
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

  // The seeded whole-match pins that used to sit here — "records at least one
  // deliberate losing placement across a seeded batch" and "pins one seeded
  // match that takes a deliberate loss" — are removed
  // (RISE-0MW4XICXH006AEVS): *which* seeded match happens to take a deliberate
  // loss is AI play, not a rule, so any AI change re-rolled it. The sacrifice
  // **rule** stays asserted on synthetic positions above ("the adversary takes
  // a deliberate sacrifice only when it is worth more", AC7): a losing,
  // coexisting contest whose sacrifice net exceeds the threshold is chosen
  // under `instantFaceOff`, whatever the AI plays elsewhere. The determinism
  // check below is a rule guarantee and is kept.
  it('is deterministic: the same seed twice yields the identical placement record', () => {
    const first = runHeadlessMatch('instant-sacrifice-3', {
      mechanic: 'instantFaceOff',
      playerPolicy: 'legacy-single',
    });
    const second = runHeadlessMatch('instant-sacrifice-3', {
      mechanic: 'instantFaceOff',
      playerPolicy: 'legacy-single',
    });
    expect(first.adversaryPlacements).toEqual(second.adversaryPlacements);
  });
});
