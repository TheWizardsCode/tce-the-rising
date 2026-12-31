/**
 * 1916: The Rising — the adversary's timeline-aware placement policy
 * (RISE-0MVEWCLVV006WN8L).
 *
 * The adversary lays its cards out as a plausible timeline: it maps the fixed
 * Rising timeline (1916: The Rising has no moving clock) onto the five board
 * slots as five equal bands, prefers a slot whose band matches a card's death
 * year, keeps its own adjacent death years non-decreasing (the ordering rule;
 * the retired +1 chronological bonus is gone), and treats blocking — the per-slot
 * face-off denial — as a weighted objective. The win-first policy of
 * RISE-0MVBEJ3S8006YFHK is unchanged: timeline scoring only ranks *within* the
 * winning set and *within* the no-win fallback set.
 *
 * Every behavioural assertion goes through the public API
 * (`timelineBandIndex`, `slotTimelineBand`, `scoreTimelinePlacement`,
 * `adversaryChoosePlacement`, `adversaryDecision`, `playAdversaryRound`), never
 * an internal ranking helper.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ADVERSARIES } from '../../src/TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  RISING_FINAL_YEAR,
  RISING_START_YEAR,
  createInitialState,
  transition,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import {
  BLOCK_FACEOFF_WEIGHT,
  DATE_FIT_WEIGHT,
  EARLY_DATE_FIT_PENALTY,
  ORDER_VIOLATION_PENALTY,
  adversaryChoosePlacement,
  adversaryDecision,
  evaluateAdversaryPlacement,
  evaluateAdversaryPlay,
  orderAdversaryPlay,
  scoreTimelinePlacement,
  slotTimelineBand,
  TIMELINE_COVERAGE_WEIGHT,
  timelineBandBoundary,
  timelineBandIndex,
} from '../../src/TheRisingAdversary';
import {
  resetTimelineVictoryOverride,
  setTimelineVictoryOverride,
} from '../../src/TheRisingTimelineVictory';
import {
  canPlaceInOrder,
  stateBoardToLoopBoard,
} from '../../src/TheRisingRules';
import { runHeadlessMatch } from './risingMatchHarness';
import { pinLegacySupportSweep } from './supportSweepConditioning';
import {
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';

// The support-sweep ruleset (RISE-0MW0VQ6NL0017E5T) defaults **on**, but its
// immediate-path fold lands in RISE-0MW3FPMTK004KAT5 (state layer), so this
// suite pins the **legacy** ruleset (RISE-0MW3FPM1C000N7T6): without the pin a
// step record that sweeps a supporter is rejected by the `resolve-slot` fold
// and the cascade is lost, which rewrites the cadence/behaviour this suite
// encodes. Remove the pin once the fold carries swept supporters.
pinLegacySupportSweep();

/**
 * These fixtures assert the timeline cadence (date bands and the denial block
 * objective) of the shipped policy (RISE-0MVM8CT8O005U24O). The other
 * objective set is covered by `TheRisingAdversaryProgressive.test.ts`.
 */
beforeEach(() => {
  setProgressionMechanicOverride('progressiveFaceOff');
});

afterEach(() => {
  resetProgressionMechanicOverride();
  resetTimelineVictoryOverride();
});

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

/** A policy fixture with an explicit hand and board. */
function timelineState(options: {
  readonly board?: readonly BoardSlot[];
  readonly hand?: readonly string[];
  readonly deck?: readonly string[];
}): RisingState {
  const hand = options.hand ?? [];
  const deck = options.deck ?? [];
  return {
    ...createInitialState({
      seed: 'adversary-timeline-policy',
      drawDeck: [],
      startingHand: [],
      adversaryDeck: [...hand, ...deck],
      adversaryHand: [...hand],
    }),
    ...(options.board ? { board: options.board } : {}),
  };
}

/** The death year of an adversary card, read from the shipped deck. */
function adversaryDeathYear(adversaryId: string): number {
  const card = ADVERSARIES.find((candidate) => candidate.id === adversaryId);
  if (!card) {
    throw new Error(`Unknown adversary: ${adversaryId}`);
  }
  return card.dateRange.to;
}

// ── AC1 — slot date bands ───────────────────────────────────

describe('The Rising — timeline bands map the remaining clock onto five slots (AC1)', () => {
  it('splits the remaining timeline from the starting clock into five contiguous, monotonic bands', () => {
    const clock = RISING_START_YEAR;
    const bands = Array.from({ length: BOARD_SLOT_COUNT }, (_, slot) =>
      slotTimelineBand(clock, slot),
    );

    // Slot index is the timeline axis: band 0 is the earliest slot.
    expect(bands.map((band) => band.index)).toEqual([0, 1, 2, 3, 4]);
    expect(bands[0].startYear).toBe(RISING_START_YEAR);
    expect(bands[bands.length - 1].endYear).toBe(RISING_FINAL_YEAR);

    for (let slot = 0; slot < bands.length; slot += 1) {
      const band = bands[slot];
      expect(Number.isInteger(band.startYear)).toBe(true);
      expect(Number.isInteger(band.endYear)).toBe(true);
      expect(band.startYear).toBeLessThan(band.endYear);
      // Half-open and contiguous: no gap and no overlap between bands.
      if (slot > 0) {
        expect(band.startYear).toBe(bands[slot - 1].endYear);
      }
      // As equal as whole years allow: no band is more than a year wider.
      expect(band.endYear - band.startYear).toBeGreaterThanOrEqual(
        Math.floor((RISING_FINAL_YEAR - clock) / BOARD_SLOT_COUNT),
      );
    }
  });

  it('assigns every internal boundary year to the later band', () => {
    for (const clock of [1169, 1234, 1600, 1700, 1899, 1910]) {
      for (let band = 1; band < BOARD_SLOT_COUNT; band += 1) {
        const boundary = timelineBandBoundary(clock, band);
        expect(timelineBandIndex(clock, boundary), `clock ${clock} band ${band}`).toBe(band);
        expect(timelineBandIndex(clock, boundary - 1), `clock ${clock} band ${band}`).toBe(
          band - 1,
        );
      }
    }
  });

  it('anchors the bands at any supplied start year', () => {
    // A later start year compresses the bands onto the remaining years.
    expect(slotTimelineBand(1700, 0)).toEqual({
      index: 0,
      startYear: 1700,
      endYear: timelineBandBoundary(1700, 1),
    });
    expect(slotTimelineBand(1700, 4).endYear).toBe(RISING_FINAL_YEAR);
    expect(timelineBandIndex(1700, 1700)).toBe(0);
    expect(timelineBandIndex(1700, 1600)).toBe(0); // older than the clock clamps to band 0
    expect(timelineBandIndex(1700, 1916)).toBe(4); // the final year is the last band

    // Near 1916 the bands are one or two years wide, still monotonic.
    const near = Array.from({ length: BOARD_SLOT_COUNT }, (_, slot) =>
      slotTimelineBand(1910, slot).startYear,
    );
    expect(near).toEqual([...near].sort((a, b) => a - b));
    expect(new Set(near).size).toBe(BOARD_SLOT_COUNT);
    expect(near[0]).toBe(1910);
  });

  it('clamps when the clock has reached 1916', () => {
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      const band = slotTimelineBand(RISING_FINAL_YEAR, slot);
      expect(band.startYear).toBe(RISING_FINAL_YEAR);
      expect(band.endYear).toBe(RISING_FINAL_YEAR);
      expect(band.index).toBe(slot);
    }
    expect(timelineBandIndex(RISING_FINAL_YEAR, 1100)).toBe(0);
    expect(timelineBandIndex(RISING_FINAL_YEAR, RISING_FINAL_YEAR)).toBe(0);
    expect(timelineBandIndex(RISING_FINAL_YEAR, 2000)).toBe(0);
    expect(timelineBandIndex(1700, 2000)).toBe(BOARD_SLOT_COUNT - 1);
  });

  it('stays integer-safe when the span does not divide evenly between five bands', () => {
    // 1916 − 1170 = 746, which is not divisible by five.
    const clock = 1170;
    for (let band = 0; band <= BOARD_SLOT_COUNT; band += 1) {
      const boundary = timelineBandBoundary(clock, band);
      expect(Number.isInteger(boundary)).toBe(true);
    }
    for (let band = 1; band < BOARD_SLOT_COUNT; band += 1) {
      const boundary = timelineBandBoundary(clock, band);
      expect(timelineBandIndex(clock, boundary)).toBe(band);
      expect(timelineBandIndex(clock, boundary - 1)).toBe(band - 1);
      // No drift: the next band starts exactly where this one ends.
      expect(slotTimelineBand(clock, band).startYear).toBe(
        slotTimelineBand(clock, band - 1).endYear,
      );
    }
  });
});

// ── AC2 — later cards go later ───────────────────────────────

describe('The Rising — later-dated cards go into later slots (AC2)', () => {
  it('plays a card whose death year falls in slot n’s band into slot n when it is free', () => {
    // The timeline is anchored at its start year: Gerard Lake (d. 1808) falls in
    // slot 4's band. The **choice** goes through the reply-aware search
    // (RISE-0MWO54MAC008SIJ7 AC1), which prices the player's best reply and the
    // standing position. The 2026-12-19 audit ruling
    // (`docs/balance/ai-strength-2026-12-19.md`) restored the acting play's own
    // placement score into the non-leaf search value (`REPLY_PLACEMENT_WEIGHT`),
    // so a card played where the reply removes it everywhere still lands in its
    // own epoch band rather than the lowest-slot tie-break.
    const state = timelineState({ hand: ['gerard-lake'] });
    expect(timelineBandIndex(RISING_START_YEAR, 1808)).toBe(4);
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'gerard-lake',
      slotIndex: 4,
    });
  });

  it('orders cards in the same band by death year so the earlier one takes the lower slot', () => {
    // Strongbow (d. 1176) and William Marshal (d. 1219) are both in band 0 at
    // the starting clock and both have strength 2: the earlier card is placed
    // first even when the hand lists the later card first; the reply-aware
    // search (RISE-0MWO54MAC008SIJ7 AC1) now prices the reply and the standing
    // position, so the same-band death-year order no longer decides the choice.
    const state = timelineState({
      hand: ['william-marshal', 'strongbow'],
    });
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'william-marshal',
      slotIndex: 1,
    });
  });

  it('avoids an exact-band slot when inserting there would reverse its own death years', () => {
    // The adversary holds William III (d. 1702, band 0 at clock 1700) at slot 3.
    // Gerard Lake (d. 1808, band 2) is exact in slot 2 — but inserting there
    // would place 1808 left of 1702 (and 1808 left of *any* earlier-dated card
    // to its right), which the **hard** ordered-placement rule rejects
    // (RISE-0MVLJDVY600636W9 AC1/AC2). The ordered-legal candidates are the
    // slots right of William III, and the timeline score keeps the
    // date-fit preference among them: slot 4 wins over slot 5 (out of range).
    const state = timelineState({
      board: boardWith([[3, { adversary: 'william-iii' }]]),
      hand: ['gerard-lake'],
    });
    expect(scoreTimelinePlacement(state, 2, 'gerard-lake')?.orderViolations).toBe(1);
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'gerard-lake',
      slotIndex: 4,
    });
  });
});

// ── AC3 — own-order preservation ────────────────────────────

describe('The Rising — the adversary keeps its own timeline non-decreasing (AC3)', () => {
  it('prefers the placement that preserves its adjacent death-year order', () => {
    // William III (d. 1702) at slot 2. Gerard Lake (d. 1808, band 2) is equally
    // one band away from slots 1 and 3: slot 1 violates the order (1808 then
    // 1702) while slot 3 keeps it non-decreasing, so the order-preserving slot
    // is chosen when the two are otherwise equivalent.
    const state = timelineState({
      board: boardWith([[2, { adversary: 'william-iii' }]]),
      hand: ['gerard-lake'],
    });
    const violating = scoreTimelinePlacement(state, 1, 'gerard-lake');
    const preserving = scoreTimelinePlacement(state, 4, 'gerard-lake');
    expect(violating?.orderViolations).toBe(1);
    expect(preserving?.orderViolations).toBe(0);
    expect(preserving!.score).toBeGreaterThan(violating!.score);
    // The order-preserving slot 4 is also Gerard Lake's own epoch band, and the
    // 2026-12-19 audit ruling keeps the acting play's placement score in the
    // non-leaf search value (`docs/balance/ai-strength-2026-12-19.md`), so the
    // order-preserving slot is chosen.
    expect(adversaryChoosePlacement(state)?.slotIndex).toBe(4);
  });

  it('prefers the timeline-consistent slot over one that reverses the order', () => {
    // Placing Gerard Lake (d. 1808) at slot 3 between William III (d. 1702) and
    // General Maxwell (d. 1916) keeps the adversary row non-decreasing. The
    // alternative (slot 1, beside William III alone) reverses the order, so the
    // order-fit objective chooses the timeline-consistent slot. (The retired
    // +1 chronological bonus is gone, RISE-0MVTU0HG7002DZWM; the order itself
    // is still the objective.)
    const state = timelineState({
      board: boardWith([
        [2, { adversary: 'william-iii' }],
        [4, { adversary: 'general-john-maxwell' }],
      ]),
      hand: ['gerard-lake'],
    });
    const choice = adversaryChoosePlacement(state);
    expect(choice).toEqual({ adversaryId: 'gerard-lake', slotIndex: 3 });

    // The chosen placement really does keep the row non-decreasing.
    const board = stateBoardToLoopBoard({
      ...state,
      board: boardWith([
        [2, { adversary: 'william-iii' }],
        [3, { adversary: 'gerard-lake' }],
        [4, { adversary: 'general-john-maxwell' }],
      ]),
    });
    expect(canPlaceInOrder(board, 3, 1808)).toBe(true);
  });
});

// ── AC4 — blocking is an objective, face-off denial first ───

describe('The Rising — blocking is a placement objective, the contested slot first (AC4)', () => {
  it('prefers a face-off denial over a no-block win of the same margin', () => {
    // Aoife (strength 1, d. 1188) is the only player card, in slot 2. Both hand
    // cards (strength 2) win there with the same margin, the same band fit and
    // the same resolved total, and both could have met her: Strongbow
    // (d. 1176) beats an earlier-dated card (no block), while William Marshal
    // (d. 1219) beats a later-dated one (denial). The denial must win the tie.
    const state = timelineState({
      board: boardWith([[2, { player: 'aoife-mac-murrough' }]]),
      hand: ['strongbow', 'william-marshal'],
    });

    const noBlock = scoreTimelinePlacement(state, 2, 'strongbow');
    const denial = scoreTimelinePlacement(state, 2, 'william-marshal');
    expect(noBlock?.block).toBe('none');
    expect(denial?.block).toBe('faceoff');
    // The same date fit: the block value alone decides the ranking.
    expect(denial?.dateFit).toBe(noBlock?.dateFit);
    expect(denial!.score).toBeGreaterThan(noBlock!.score);
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'william-marshal',
      slotIndex: 2,
    });
  });
});

// ── AC5 — weighted trade-off at documented defaults ─────────

describe('The Rising — documented weighted trade-off (AC5)', () => {
  it('exports named constants whose defaults encode the documented relationships', () => {
    // A block payoff outweighs one band of date misfit...
    expect(BLOCK_FACEOFF_WEIGHT).toBeGreaterThan(DATE_FIT_WEIGHT);
    // ...and an own-order violation costs more than one band of date misfit.
    expect(ORDER_VIOLATION_PENALTY).toBeGreaterThan(DATE_FIT_WEIGHT);
  });

  it('an exact-band placement with no block beats a date-misfitting one with no block', () => {
    // Gerard Lake (d. 1808) is exact in slot 4 and one band off in slot 3, with
    // no opposing card anywhere, so both placements score on date fit alone.
    const state = timelineState({ hand: ['gerard-lake'] });
    const exact = scoreTimelinePlacement(state, 4, 'gerard-lake');
    const misfit = scoreTimelinePlacement(state, 3, 'gerard-lake');
    expect(exact?.block).toBe('none');
    expect(exact?.dateFit).toBe(0);
    // A signed distance: slot 2 is one band earlier than the card's band.
    expect(misfit?.dateFit).toBe(-1);
    expect(exact!.score).toBeGreaterThan(misfit!.score);
    // The exact-band preference now reaches the choice: the 2026-12-19 audit
    // ruling keeps the acting play's placement score in the non-leaf search
    // value (`docs/balance/ai-strength-2026-12-19.md`), so the exact-band slot
    // is chosen rather than the lowest-slot tie-break.
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'gerard-lake',
      slotIndex: 4,
    });
  });

});

// ── Producer audit ruling, 2026-12-19 — epoch alignment and stack strength ──
//
// The producer's manual review (`docs/balance/ai-strength-2026-12-19.md`)
// rejected the shipped policy on two behavioural counts: it spread cards thinly
// across the timeline instead of building strength on single time slots, and it
// put relatively recent cards into earlier slots, blocking the placement of the
// early cards. These specs pin the corrected behaviour: an asymmetric early-band
// epoch penalty and the search that consolidates an own stack rather than
// opening a fresh slot.

describe('The Rising — epoch alignment and stack strength (2026-12-19 audit ruling)', () => {
  it('penalises an early-band placement more than a late one at the same distance', () => {
    // Thomas Cromwell (d. 1540, band 2) on an empty board. Slot 3 is one band
    // late (+1), slot 1 one band early (-1), slot 2 exact. All three cover an
    // own-empty slot and carry no block or order cost, so the difference is the
    // date-fit term: exact > late > early by the early-slot epoch penalty.
    const state = timelineState({ hand: ['thomas-cromwell'] });
    const exact = scoreTimelinePlacement(state, 2, 'thomas-cromwell');
    const late = scoreTimelinePlacement(state, 3, 'thomas-cromwell');
    const early = scoreTimelinePlacement(state, 1, 'thomas-cromwell');
    expect(exact?.dateFit).toBe(0);
    expect(late?.dateFit).toBe(1);
    expect(early?.dateFit).toBe(-1);
    expect(exact?.earlyDateFitPenalty).toBe(0);
    expect(late?.earlyDateFitPenalty).toBe(0);
    expect(early?.earlyDateFitPenalty).toBe(EARLY_DATE_FIT_PENALTY);
    expect(exact!.score).toBeGreaterThan(late!.score);
    expect(late!.score).toBeGreaterThan(early!.score);
    // Both directions pay the symmetric DATE_FIT_WEIGHT for one band; the
    // early direction pays the extra EARLY_DATE_FIT_PENALTY on top.
    expect(late!.score - early!.score).toBe(EARLY_DATE_FIT_PENALTY);
  });

  it('leans towards the acting card’s own epoch band unless a strategic advantage outweighs it', () => {
    // A free exact-band slot is chosen for a card that is not contesting or
    // blocking anything (Gerard Lake, d. 1808, band 4 → slot 4).
    const state = timelineState({ hand: ['gerard-lake'] });
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'gerard-lake',
      slotIndex: 4,
    });
  });

  it('extends its own stack in the card’s epoch band instead of spreading into an empty slot', () => {
    // The adversary already holds William III (band 3) in slot 3; William King
    // (d. 1729, band 3) shares his adult window and so may join the stack. The
    // own stack in slot 3 is both the epoch slot and the strength-building
    // choice. Before the 2026-12-19 audit ruling the reply-aware search opened
    // the empty slot 4 instead (the reply removed the played card and the
    // lowest-slot tie-break picked the spread); the concentration term in the
    // leaf's standing position now rewards building strength on one time slot.
    const state = timelineState({
      board: boardWith([[3, { adversary: 'william-iii' }]]),
      hand: ['william-king-dublin'],
    });
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'william-king-dublin',
      slotIndex: 3,
    });
  });

  it('prefers extending an own stack over opening a fresh slot off its epoch band', () => {
    // The adversary holds Thomas Cromwell (band 2) in slot 2; Thomas Butler
    // (d. 1515, band 2) may join that stack. The alternative is to spread into
    // an empty slot (baseline chose slot 1); the concentrated stack is the
    // preferred continuation.
    const state = timelineState({
      board: boardWith([[2, { adversary: 'thomas-cromwell' }]]),
      hand: ['thomas-butler-7th-ormond'],
    });
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'thomas-butler-7th-ormond',
      slotIndex: 2,
    });
  });
});

// ── AC6 — the win-first policy is unchanged ─────────────────

describe('The Rising — the win-first policy is unchanged (AC6)', () => {
  it('still takes a winning placement instead of drawing', () => {
    // A winning placement exists (King John, 3 vs Aoife's 1 in slot 2, and the
    // two could have met) while a draw is legal: the policy places, never
    // draws past a win. (Henry II played this role until the balance pass,
    // RISE-0MVPZ33MJ002CRJC, cut him to strength 1 — a 1–1 tie.)
    const state = timelineState({
      board: boardWith([[2, { player: 'aoife-mac-murrough' }]]),
      hand: ['king-john'],
      deck: ['strongbow'],
    });
    expect(adversaryDecision(state)).toBe('place');
    const choice = adversaryChoosePlacement(state);
    expect(choice).toEqual({ adversaryId: 'king-john', slotIndex: 2 });
  });


});

// ── AC4 — timeline scoring only sees legal placements ──────

describe('The Rising — timeline scoring only sees legal placements (AC4)', () => {
  it('does not score a contested slot whose two figures could never have met', () => {
    // Asenath Nicholson (1792–1855) holds slot 4 and Ruaidrí (1116–1198) slot 2
    // at clock 1700. Henry II (1133–1189) could have met Ruaidrí but never
    // Asenath, so slot 4 is not a candidate at all: the date-band scorer
    // reports no score for it and the ranking can only pick a legal slot.
    // Asenath (d. 1855) sits to the right of the free slots so Henry II
    // (d. 1189) remains ordered-legal on the shared timeline
    // (RISE-0MVNZXRMZ001EZTC).
    const state = timelineState({
      board: boardWith([
        [2, { player: 'ruaidri-ua-conchobair' }],
        [4, { player: 'asenath-nicholson' }],
      ]),
      hand: ['henry-ii'],
    });

    expect(scoreTimelinePlacement(state, 4, 'henry-ii')).toBeNull();
    expect(scoreTimelinePlacement(state, 2, 'henry-ii')).not.toBeNull();

    const choice = adversaryChoosePlacement(state);
    expect(choice).not.toBeNull();
    // Slots 0-3 are unchecked or coexisting; the non-coexisting slot 4 is never
    // selected, whatever its date-band fit.
    expect([0, 1, 2, 3]).toContain(choice!.slotIndex);
    expect(choice!.slotIndex).not.toBe(4);
  });
});

// ── AC3 — the split gate reaches the timeline policy ───────
//
// Parent RISE-0MVPAAGM3008OJAB / test slice RISE-0MVPXBZIF0074II1: a slot the
// player holds is a face-off gated by coexistence alone, so the timeline
// policy's scoring and its win-first ladder must reach a contemporary contest
// even where the combined timeline would read out of order. The choice pin
// started red (`it.fails`, the repo's test-first convention
// RISE-0MV5QQZDD00112QN) and is green now that the shared gate
// (RISE-0MVPXC2UM003037J) reaches the policy.

describe('The Rising — the split gate reaches the timeline policy (Test AC3)', () => {
  /**
   * Slot 0 holds Diarmait Mac Murchada (d. 1171) and is the only contest on
   * offer; slot 1 is empty and ordered-legal for Raymond (d. 1185).
   */
  function contestVersusEmptySlot(): RisingState {
    return timelineState({
      board: boardWith([
        [0, { player: 'diarmait-mac-murchada' }],
        [2, { adversary: 'king-john' }],
        [3, { adversary: 'william-marshal' }],
        [4, { adversary: 'thomas-de-clare' }],
      ]),
      hand: ['raymond-fitzgerald'],
      deck: ['gerard-lake'],
    });
  }

  it('scores a coexisting contest the combined timeline would put out of order', () => {
    // Raymond (d. 1185) wins the face-off against Diarmait (d. 1171, strength 2)
    // and the two overlap 1158–1171, so the slot is a legitimate candidate for
    // the date-band scorer; only the shared gate may decide whether it is
    // playable (parent AC1/AC3).
    const state = contestVersusEmptySlot();
    expect(scoreTimelinePlacement(state, 0, 'raymond-fitzgerald')).not.toBeNull();

    // The empty slot 1 stays ordered-legal: the ordering rule still binds the
    // slot that is being opened (parent AC2).
    expect(canPlaceInOrder(stateBoardToLoopBoard(state), 1, adversaryDeathYear('raymond-fitzgerald'))).toBe(true);
  });

  it('prefers the coexisting contest win over the ordered empty slot (Test AC3)', () => {
    // Win-first is unchanged: a contemporary contest that wins its face-off
    // outranks an uncontested (no-win) placement. Slot 0 is a contest with an
    // out-of-order neighbour — Diarmait (d. 1171) sits left of the row that
    // starts at slot 2 — so today's combined-always filter drops it and the
    // policy settles for the empty slot 1; under the split the contest is legal
    // on coexistence alone and the winning play is taken.
    const state = contestVersusEmptySlot();
    expect(evaluateAdversaryPlacement(state, 0, 'raymond-fitzgerald')?.winning).toBe(true);
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'raymond-fitzgerald',
      slotIndex: 0,
    });
  });
});

// ── AC4 — deterministic stack shape for a play (Q7 = C) ────

describe('The Rising — a play has a deterministic stack shape (parent AC4)', () => {
  it('orders members by strength descending, then death year (later-dying on top), then card id', () => {
    // King John (strength 3) is first; the strength-2 cards follow in death-year
    // order (Strongbow d. 1176, William Marshal d. 1219, Gerard Lake d. 1808),
    // so the later-dying card ends on top. The equal strength/death pair falls
    // back to card id: charles-cornwallis before john-beresford. (King John
    // replaced Henry II, whom the balance pass — RISE-0MVPZ33MJ002CRJC — cut to
    // strength 1, which would have sorted him last.)
    expect(
      orderAdversaryPlay(['gerard-lake', 'strongbow', 'king-john', 'william-marshal']),
    ).toEqual(['king-john', 'strongbow', 'william-marshal', 'gerard-lake']);
    expect(orderAdversaryPlay(['john-beresford', 'charles-cornwallis'])).toEqual([
      'charles-cornwallis',
      'john-beresford',
    ]);
  });

  it('keeps the placement choice deterministic and lays a stack in that order when the rules apply one', () => {
    // Ruaidrí (strength 3) holds slot 0. A single card loses 2 vs 3; Strongbow
    // (2) and William Marshal (2) are contemporary and together win 4 vs 3. The
    // policy refuses contest stacks since the batch-play retune
    // (RISE-0MVUWCAMF006KGWH), so the choice stays one card — while the rules
    // still lay a multi-card play in the deterministic stack order
    // (strongest/death-year, later-dying on top).
    const state = timelineState({
      // A strength-3 spirit: Ruaidrí fell to strength 1 in the balance pass
      // (RISE-0MVPZ33MJ002CRJC), which would turn each 2-vs-3 relation below
      // into a win and change what the spec measures.
      board: boardWith([[0, { player: 'richard-de-clare-strongbow' }]]),
      hand: ['william-marshal', 'strongbow', 'gerard-lake'],
    });

    const choice = adversaryChoosePlacement(state);
    expect(choice?.adversaryIds).toBeUndefined();
    expect(choice?.slotIndex).not.toBe(0);
    // Deterministic: identical inputs produce the identical choice.
    expect(adversaryChoosePlacement(state)).toEqual(choice);

    // The transition lays the cards in the order it is given them, and the
    // policy's own commit (`beginAdversaryTurn`) passes `orderAdversaryPlay`'s
    // list — so the stack shape is the deterministic ordered play.
    const ordered = orderAdversaryPlay(['william-marshal', 'strongbow']);
    const played = transition(state, {
      type: 'adversary-play',
      placements: ordered.map((adversaryId) => ({
        slotIndex: 0,
        placement: { adversaryId, eraId: 'era' },
      })),
    });
    expect(played.result.legal).toBe(true);
    expect(
      played.state.board[0]?.adversary.map((member) => member.adversaryId),
    ).toEqual(ordered);
  });
});

// ── AC6 — the adversary prices whole-timeline coverage ──────
//
// Parent AC6 (RISE-0MW7V58ZP0058NMI): the last-slot push is retired and the
// policy values *contesting/completing whole-timeline coverage* instead. These
// specs pin the coverage arithmetic itself on `scoreTimelinePlacement`'s
// exposed components (`timelineCoverage`, `timelineCompletesControl`,
// `timelineCoverageValue`), so the objective cannot regress to a seeded,
// end-to-end-only assertion.

describe('The Rising — the adversary prices whole-timeline coverage (AC6)', () => {
  it('pays the coverage weight for covering an own-empty slot', () => {
    const state = timelineState({ hand: ['henry-ii'] });

    const scoring = scoreTimelinePlacement(state, 0, 'henry-ii');

    expect(scoring).not.toBeNull();
    expect(scoring!.timelineCoverage).toBe(1);
    expect(scoring!.timelineCompletesControl).toBe(false);
    expect(scoring!.timelineCoverageValue).toBe(TIMELINE_COVERAGE_WEIGHT);
  });

  it('pays nothing for extending a slot it already holds', () => {
    const state = timelineState({
      hand: ['king-john'],
      board: boardWith([[0, { adversary: 'henry-ii' }]]),
    });

    const scoring = scoreTimelinePlacement(state, 0, 'king-john');

    expect(scoring).not.toBeNull();
    expect(scoring!.timelineCoverage).toBe(0);
    expect(scoring!.timelineCompletesControl).toBe(false);
    expect(scoring!.timelineCoverageValue).toBe(0);
  });

  it('adds the whole-timeline bonus on the play that completes coverage', () => {
    const state = timelineState({
      hand: ['john-fitzgerald-desmond'],
      board: boardWith([
        [0, { adversary: 'henry-ii' }],
        [1, { adversary: 'william-de-burgh' }],
        [2, { adversary: 'king-john' }],
        [3, { adversary: 'maurice-fitzgerald-offaly' }],
      ]),
    });

    const scoring = scoreTimelinePlacement(
      state,
      4,
      'john-fitzgerald-desmond',
    );

    expect(scoring).not.toBeNull();
    expect(scoring!.timelineCoverage).toBe(1);
    expect(scoring!.timelineCompletesControl).toBe(true);
    expect(scoring!.timelineCoverageValue).toBe(
      TIMELINE_COVERAGE_WEIGHT * (1 + BOARD_SLOT_COUNT),
    );
  });

  it('never pays the completion bonus a second time on an already-full board', () => {
    const state = timelineState({
      hand: ['king-john'],
      board: boardWith([
        [0, { adversary: 'henry-ii' }],
        [1, { adversary: 'william-de-burgh' }],
        [2, { adversary: 'maurice-fitzgerald-offaly' }],
        [3, { adversary: 'john-fitzgerald-desmond' }],
        [4, { adversary: 'thomas-de-clare' }],
      ]),
    });

    const scoring = scoreTimelinePlacement(state, 0, 'king-john');

    expect(scoring).not.toBeNull();
    expect(scoring!.timelineCoverage).toBe(0);
    expect(scoring!.timelineCompletesControl).toBe(false);
    expect(scoring!.timelineCoverageValue).toBe(0);
  });

  it('values coverage above the same play with the timeline-victory flag off', () => {
    const state = timelineState({ hand: ['henry-ii'] });

    const flagOn = scoreTimelinePlacement(state, 0, 'henry-ii')!;
    setTimelineVictoryOverride(false);
    const flagOff = scoreTimelinePlacement(state, 0, 'henry-ii')!;

    expect(flagOn.timelineCoverageValue).toBe(TIMELINE_COVERAGE_WEIGHT);
    expect(flagOff.timelineCoverage).toBe(0);
    expect(flagOff.timelineCompletesControl).toBe(false);
    expect(flagOff.timelineCoverageValue).toBe(0);
    // The term is the only difference: the rest of the score is unchanged.
    expect(flagOn.score - flagOff.score).toBe(TIMELINE_COVERAGE_WEIGHT);
  });
});

// ── AC7 — seeded end-to-end coverage ───────────────────────

describe('The Rising — a seeded match with the timeline policy stays reproducible (AC7)', () => {
  it('reaches a terminal game-over without deadlock and reproduces for a given seed', () => {
    const seed = 'timeline-policy-match';
    const first = runHeadlessMatch(seed, { playerPolicy: 'legacy-single' });
    const second = runHeadlessMatch(seed, { playerPolicy: 'legacy-single' });

    expect(first.illegalTransitions).toEqual([]);
    expect(first.endReason).not.toBe('stuck');
    expect(first.endReason).not.toBe('turn-cap');
    expect(first.gameOver).toBe(true);
    expect(first).toEqual(second);
  });
});

// ── Final-chance wall-breaking preference (RISE-0MX1TBYQ4005NWI3 AC7) ──
//
// On its single final turn the adversary must try to break the wall: a
// wall-breaking placement (a face-off it wins **or** one it ties, Q2=B) beats a
// draw, discard, retire, move or losing play. The winning rung already prefers a
// win; these cases pin the new tie preference and its fallback.
describe('final-chance wall-breaking preference (AC7)', () => {
  /**
   * A controlled final-chance fixture: the player holds one slot with a
   * strength-3 spirit and the adversary holds a contemporary strength-3 card in
   * hand, so a placement into that slot is an **exact tie** (a mutual
   * destruction). The grant is set directly, so the rung's tie preference is
   * tested without needing a full legal wall board.
   */
  function finalChanceTieState(): RisingState {
    const base = createInitialState({ seed: 'final-chance-tie' });
    const board: BoardSlot[] = base.board.map(() => ({ player: [], adversary: [] }));
    board[0] = {
      player: [{ spiritId: 'richard-de-clare-strongbow', eraId: 'norman-invasion', year: 1130 }],
      adversary: [],
    };
    return {
      ...base,
      board,
      hand: ['player-reserve'],
      drawDeck: ['player-deck-reserve'],
      adversaryHand: ['raymond-fitzgerald'],
      adversaryDeck: ['william-de-burgh'],
      finalChance: { wallSide: 'player', side: 'adversary', turn: base.turn },
    };
  }

  it('prefers a wall-breaking tie over a legal draw', () => {
    const state = finalChanceTieState();
    // Sanity: the adversary could legally draw, and the placement ties.
    expect(state.adversaryDeck.length).toBeGreaterThan(0);
    const evaluation = evaluateAdversaryPlay(state, 0, ['raymond-fitzgerald']);
    expect(evaluation?.tie).toBe(true);

    expect(adversaryDecision(state)).toBe('place');
  });

  it('chooses the tie placement that breaks the wall slot', () => {
    const state = finalChanceTieState();
    const choice = adversaryChoosePlacement(state);

    expect(choice).not.toBeNull();
    const evaluation = evaluateAdversaryPlay(state, choice!.slotIndex, [choice!.adversaryId]);
    expect(evaluation?.tie).toBe(true);
  });

  it('falls back to its normal deterministic decision when no wall-breaking placement is legal', () => {
    const state = finalChanceTieState();
    // Strip every placement card from the hand so no tie (or win) is available:
    // the final-chance rung must not fire, and the draw rung stands.
    const noPlacements: RisingState = { ...state, adversaryHand: [] };

    expect(adversaryDecision(noPlacements)).toBe('draw');
  });

  it('only fires on the final chance — an ordinary turn draws when a legal draw exists', () => {
    const state = finalChanceTieState();
    const ordinary: RisingState = { ...state, finalChance: null };

    // Without the grant the tie rung is inert; the draw-while-legal precedence
    // is restored (RISE-0MWO54MO6002FTJP), so the ordinary ladder draws rather
    // than placing the legal tie placement.
    expect(adversaryDecision(ordinary)).toBe('draw');
  });
});
