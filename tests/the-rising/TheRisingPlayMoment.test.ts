/**
 * 1916: The Rising — play-moment contract
 * (RISE-0MWJH7ZT00007RLY, parent RISE-0MWJ74HWP002J54C).
 *
 * These specs pin the model-level `play-moment` transition and the base-strength
 * arithmetic the play-moment slice (RISE-0MWJH85S0002N6J3) implements, **before**
 * the implementation exists — the repo's test-first convention (every spec is
 * marked `it.fails` and flips to `it` when the slice lands,
 * RISE-0MV5QQZDD00112QN).
 *
 * The contract pinned here, from the parent ACs and `docs/key-moments-design.md`:
 *
 * - `transition(state, { type: 'play-moment', momentId, targetFigureId })` plays
 *   a moment from hand onto a figure **already on the board**, on **either
 *   side**, as the turn's single action. The target figure must be one of the
 *   moment's own participants (a single-person moment names one figure, a
 *   two-person moment names a spirit and an adversary participant).
 * - Polarity: a single-person moment is positive-only (`+N`); a two-person
 *   moment adds `+N` on the spirit participant or `−N` on the adversary
 *   participant at the player's choice (the choice is the `targetFigureId`).
 * - A figure carries **at most one** moment (the recommended one-per-figure cap);
 *   a second moment on the same figure is rejected with a structured reason.
 * - The moment's value joins the figure's **base strength** (so
 *   `stateBoardToLoopBoard` and every face-off total / VP award read the folded
 *   value), never the support bonus or its `+2` per-side-per-slot cap.
 * - The three worked arithmetic examples in `docs/key-moments-design.md` are
 *   pinned end-to-end through the transition and the shared resolver.
 *
 * @module tests/the-rising/TheRisingPlayMoment.test
 */

import { describe, expect, it } from 'vitest';

import { transition, type RisingEvent, type RisingState } from '../../src/TheRisingState';
import {
  evaluateSupportBonus,
  loopBoardToStateBoard,
  resolveBoardFaceOffs,
  stateBoardToLoopBoard,
} from '../../src/TheRisingRules';
import { runHeadlessMatch } from './risingMatchHarness';
import { composeAdversaryMomentDeck } from '../../scripts/rising-moment-adversary-report';
import { buildAttritionState } from './attritionFixtures';
import {
  ADVERSARY_BOOST2_MOMENT,
  ADVERSARY_CHAMPION_ID,
  ADVERSARY_HELPER_ID,
  BOOST_MOMENT,
  CHAMPION_ID,
  FIXTURE_SPIRIT_MOMENTS,
  HELPER_ID,
  REDUCE_MOMENT,
  REDUCE_TO_ZERO_MOMENT,
  REDUCED_ADVERSARY_ID,
  SECOND_BOOST_MOMENT,
} from './momentFixtures';

/** The fixture moment deck the play-moment transition and resolver resolve ids against. */
const FIXTURE_MOMENT_DECK = FIXTURE_SPIRIT_MOMENTS;

/** The `play-moment` event the slice adds to {@link RisingEvent}. */
interface PlayMomentEvent {
  readonly type: 'play-moment';
  /** The moment card id, currently in the player's hand. */
  readonly momentId: string;
  /** The figure the moment is played onto (one of the moment's figures), already on the board. */
  readonly targetFigureId: string;
}

/** Build a `play-moment` event; cast so the not-yet-existing event compiles. */
function playMoment(momentId: string, targetFigureId: string): RisingEvent {
  const event: PlayMomentEvent = { type: 'play-moment', momentId, targetFigureId };
  return event as unknown as RisingEvent;
}

/** Resolve a board with every aftermath ruleset off, so the pure arithmetic shows. */
const PURE_ARITHMETIC = { attrition: false, supportSweep: false, loserAttenuation: false } as const;

/** The folded base strength `stateBoardToLoopBoard` reads for a card, or `undefined`. */
function foldedStrength(state: RisingState, cardId: string): number | undefined {
  return stateBoardToLoopBoard(state, undefined, undefined, FIXTURE_MOMENT_DECK).cards.find(
    (card) => card.cardId === cardId,
  )?.strength;
}

/** The persisted `momentId` a board placement carries, or `undefined`. */
function attachedMoment(state: RisingState, side: 'player' | 'adversary', slotIndex: number, cardId: string): string | undefined {
  const members = state.board[slotIndex]?.[side] ?? [];
  const member = members.find((candidate) =>
    'spiritId' in candidate ? candidate.spiritId === cardId : candidate.adversaryId === cardId,
  );
  return (member as unknown as { readonly momentId?: string } | undefined)?.momentId;
}

/** A strength-2 spirit champion (`cathal-crobhdearg`) on the board alone. */
function championOnly(): RisingState {
  return buildAttritionState([
    { side: 'player', slotIndex: 2, members: [{ cardId: CHAMPION_ID, strength: 2, birthYear: 1153, deathYear: 1224 }] },
  ]);
}

/** A strength-2 adversary (`william-marshal`) on the board alone. */
function reducedAdversaryOnly(): RisingState {
  return buildAttritionState([
    { side: 'adversary', slotIndex: 2, members: [{ cardId: REDUCED_ADVERSARY_ID, strength: 2, birthYear: 1146, deathYear: 1219 }] },
  ]);
}

/** Champion (strength 2) facing an adversary champion (strength 3) at slot 2. */
function championVersusAdversary(): RisingState {
  return buildAttritionState([
    { side: 'player', slotIndex: 2, members: [{ cardId: CHAMPION_ID, strength: 2, birthYear: 1153, deathYear: 1224 }] },
    { side: 'adversary', slotIndex: 2, members: [{ cardId: ADVERSARY_CHAMPION_ID, strength: 3, birthYear: 1166, deathYear: 1216 }] },
  ]);
}

/** Champion (strength 2) facing a reduced-able adversary (strength 2) at slot 2. */
function championVersusReducedAdversary(): RisingState {
  return buildAttritionState([
    { side: 'player', slotIndex: 2, members: [{ cardId: CHAMPION_ID, strength: 2, birthYear: 1153, deathYear: 1224 }] },
    { side: 'adversary', slotIndex: 2, members: [{ cardId: REDUCED_ADVERSARY_ID, strength: 2, birthYear: 1146, deathYear: 1219 }] },
  ]);
}

/** Champion with a strength-3 helper adjacent, facing a strength-3 adversary. */
function championWithHelperVersusAdversary(): RisingState {
  return buildAttritionState([
    { side: 'player', slotIndex: 1, members: [{ cardId: HELPER_ID, strength: 3, birthYear: 1150, deathYear: 1219 }] },
    { side: 'player', slotIndex: 2, members: [{ cardId: CHAMPION_ID, strength: 2, birthYear: 1153, deathYear: 1224 }] },
    { side: 'adversary', slotIndex: 2, members: [{ cardId: ADVERSARY_CHAMPION_ID, strength: 3, birthYear: 1166, deathYear: 1216 }] },
  ]);
}

/** Champion facing a strength-3 adversary backed by a strength-3 helper. */
function boostedChampionVersusSupportedAdversary(): RisingState {
  return buildAttritionState([
    { side: 'player', slotIndex: 2, members: [{ cardId: CHAMPION_ID, strength: 2, birthYear: 1153, deathYear: 1224 }] },
    { side: 'adversary', slotIndex: 1, members: [{ cardId: ADVERSARY_HELPER_ID, strength: 3, birthYear: 1160, deathYear: 1206 }] },
    { side: 'adversary', slotIndex: 2, members: [{ cardId: ADVERSARY_CHAMPION_ID, strength: 3, birthYear: 1166, deathYear: 1216 }] },
  ]);
}

describe('play-moment — legality and structured rejections (AC3)', () => {
  it('plays a moment in hand as the turn\'s single action onto a board figure', () => {
    const state = { ...championOnly(), hand: [BOOST_MOMENT.id] };
    const result = transition(state, playMoment(BOOST_MOMENT.id, CHAMPION_ID), FIXTURE_MOMENT_DECK);

    expect(result.result.legal).toBe(true);
    // The action consumes the moment from hand and attaches it to the figure.
    expect(result.state.hand).not.toContain(BOOST_MOMENT.id);
    expect(attachedMoment(result.state, 'player', 2, CHAMPION_ID)).toBe(BOOST_MOMENT.id);
  });

  it('rejects a moment not held in hand', () => {
    const state = championOnly();
    const result = transition(state, playMoment(BOOST_MOMENT.id, CHAMPION_ID), FIXTURE_MOMENT_DECK);

    expect(result.result.legal).toBe(false);
    if (!result.result.legal) {
      expect(result.result.reason).toMatch(/hand/i);
    }
    expect(result.state).toBe(state);
  });

  it('rejects a target figure that is not on the board', () => {
    const state = { ...championOnly(), hand: [BOOST_MOMENT.id] };
    const result = transition(state, playMoment(BOOST_MOMENT.id, 'ruaidri-ua-conchobair'), FIXTURE_MOMENT_DECK);

    expect(result.result.legal).toBe(false);
    if (!result.result.legal) {
      expect(result.result.reason).toMatch(/board/i);
    }
    expect(result.state).toBe(state);
  });

  it('rejects a target figure that is not one of the moment\'s participants', () => {
    // The boost moment only names `cathal-crobhdearg`; targeting another on-board
    // figure is refused with a structured reason.
    const state = {
      ...buildAttritionState([
        { side: 'player', slotIndex: 2, members: [{ cardId: CHAMPION_ID, strength: 2, birthYear: 1153, deathYear: 1224 }] },
        { side: 'player', slotIndex: 1, members: [{ cardId: HELPER_ID, strength: 3, birthYear: 1150, deathYear: 1219 }] },
      ]),
      hand: [BOOST_MOMENT.id],
    };
    const result = transition(state, playMoment(BOOST_MOMENT.id, HELPER_ID), FIXTURE_MOMENT_DECK);

    expect(result.result.legal).toBe(false);
    if (!result.result.legal) {
      expect(result.result.reason).toMatch(/moment|participant|figure/i);
    }
    expect(result.state).toBe(state);
  });

  it('rejects a moment played outside the actionable phases', () => {
    const state = { ...championOnly(), phase: 'draw' as const, hand: [BOOST_MOMENT.id] };
    const result = transition(state, playMoment(BOOST_MOMENT.id, CHAMPION_ID), FIXTURE_MOMENT_DECK);

    expect(result.result.legal).toBe(false);
    if (!result.result.legal) {
      expect(result.result.reason).toMatch(/phase/i);
    }
    expect(result.state).toBe(state);
  });
});

describe('play-moment — polarity (AC3)', () => {
  it('folds a single-person +1 moment into the target\'s base strength (positive-only)', () => {
    const state = { ...championOnly(), hand: [BOOST_MOMENT.id] };
    const result = transition(state, playMoment(BOOST_MOMENT.id, CHAMPION_ID), FIXTURE_MOMENT_DECK);

    expect(result.result.legal).toBe(true);
    // 2 + 1 = 3: the moment is a base-strength change, read back by the rules layer.
    expect(foldedStrength(result.state, CHAMPION_ID)).toBe(3);
  });

  it('plays a two-person moment +N on the spirit participant', () => {
    const state = { ...championOnly(), hand: [REDUCE_MOMENT.id] };
    const result = transition(state, playMoment(REDUCE_MOMENT.id, CHAMPION_ID), FIXTURE_MOMENT_DECK);

    expect(result.result.legal).toBe(true);
    expect(foldedStrength(result.state, CHAMPION_ID)).toBe(3); // 2 + 1
  });

  it('plays a two-person moment −N on the adversary participant', () => {
    const state = { ...reducedAdversaryOnly(), hand: [REDUCE_MOMENT.id] };
    const result = transition(state, playMoment(REDUCE_MOMENT.id, REDUCED_ADVERSARY_ID), FIXTURE_MOMENT_DECK);

    expect(result.result.legal).toBe(true);
    expect(foldedStrength(result.state, REDUCED_ADVERSARY_ID)).toBe(1); // 2 − 1
  });
});

describe('play-moment — one-moment-per-figure cap (AC3)', () => {
  it('refuses a second moment on a figure that already carries one', () => {
    const state = { ...championOnly(), hand: [BOOST_MOMENT.id, SECOND_BOOST_MOMENT.id] };
    const first = transition(state, playMoment(BOOST_MOMENT.id, CHAMPION_ID), FIXTURE_MOMENT_DECK);
    expect(first.result.legal).toBe(true);

    const second = transition(first.state, playMoment(SECOND_BOOST_MOMENT.id, CHAMPION_ID), FIXTURE_MOMENT_DECK);
    expect(second.result.legal).toBe(false);
    if (!second.result.legal) {
      expect(second.result.reason).toMatch(/moment/i);
    }
    // The first moment stays attached; nothing was overwritten.
    expect(attachedMoment(second.state, 'player', 2, CHAMPION_ID)).toBe(BOOST_MOMENT.id);
    expect(foldedStrength(second.state, CHAMPION_ID)).toBe(3);
  });
});

describe('play-moment — reduced to zero leaves the board (AC3)', () => {
  it('removes a figure a moment reduced to zero, mirroring loser attenuation', () => {
    const state = { ...reducedAdversaryOnly(), hand: [REDUCE_TO_ZERO_MOMENT.id] };
    const result = transition(
      state,
      playMoment(REDUCE_TO_ZERO_MOMENT.id, REDUCED_ADVERSARY_ID),
      [...FIXTURE_MOMENT_DECK, REDUCE_TO_ZERO_MOMENT],
    );

    expect(result.result.legal).toBe(true);
    // The moment was played — it left the hand.
    expect(result.state.hand).not.toContain(REDUCE_TO_ZERO_MOMENT.id);
    // The reduced-to-zero figure left the board (its slot's stack is empty).
    expect(result.state.board[2]!.adversary).toEqual([]);
  });
});

describe('play-moment — the three worked arithmetic examples (AC4)', () => {
  it('worked example 1 — a +1 champion boost turns a loss into an exact tie', () => {
    const state = { ...championVersusAdversary(), hand: [BOOST_MOMENT.id] };
    const folded = transition(state, playMoment(BOOST_MOMENT.id, CHAMPION_ID), FIXTURE_MOMENT_DECK);
    expect(folded.result.legal).toBe(true);

    const resolution = resolveBoardFaceOffs(stateBoardToLoopBoard(folded.state, undefined, undefined, FIXTURE_MOMENT_DECK), PURE_ARITHMETIC);
    expect(resolution.voidedSlots).toEqual([]);
    const faceOff = resolution.faceOffs[0]!;
    // 2 + 1 = 3 vs 3: an exact tie, mutual destruction, no VP either side.
    expect(faceOff.playerStrength).toBe(3);
    expect(faceOff.adversaryStrength).toBe(3);
    expect(faceOff.playerTotal).toBe(3);
    expect(faceOff.adversaryTotal).toBe(3);
    expect(faceOff.outcome).toBe('tie');
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.adversaryVpGained).toBe(0);
  });

  it('worked example 2 — a two-person −1 reduction scores the reduced base strength', () => {
    const state = { ...championVersusReducedAdversary(), hand: [REDUCE_MOMENT.id] };
    const folded = transition(state, playMoment(REDUCE_MOMENT.id, REDUCED_ADVERSARY_ID), FIXTURE_MOMENT_DECK);
    expect(folded.result.legal).toBe(true);

    const resolution = resolveBoardFaceOffs(stateBoardToLoopBoard(folded.state, undefined, undefined, FIXTURE_MOMENT_DECK), PURE_ARITHMETIC);
    const faceOff = resolution.faceOffs[0]!;
    // 2 − 1 = 1: the spirit wins and scores the **reduced** base strength (1 VP).
    expect(faceOff.adversaryStrength).toBe(1);
    expect(faceOff.playerStrength).toBe(2);
    expect(faceOff.outcome).toBe('player');
    expect(resolution.playerVpGained).toBe(1);
    expect(resolution.adversaryVpGained).toBe(0);
  });

  it('worked example 3a — a +1 boost never enters the +2 support cap', () => {
    const state = { ...championWithHelperVersusAdversary(), hand: [BOOST_MOMENT.id] };
    const folded = transition(state, playMoment(BOOST_MOMENT.id, CHAMPION_ID), FIXTURE_MOMENT_DECK);
    expect(folded.result.legal).toBe(true);

    const resolution = resolveBoardFaceOffs(stateBoardToLoopBoard(folded.state, undefined, undefined, FIXTURE_MOMENT_DECK), PURE_ARITHMETIC);
    const faceOff = resolution.faceOffs[0]!;
    // 2 + 1 = 3 boosted base; support stays ceil(3/2) = 2 (the cap, unchanged by
    // the moment); totals 3 + 2 = 5 vs 3, so the player wins and scores 3 VP.
    expect(faceOff.playerStrength).toBe(3);
    expect(faceOff.playerSupport.bonus).toBe(2);
    expect(faceOff.playerTotal).toBe(5);
    expect(faceOff.adversaryTotal).toBe(3);
    expect(faceOff.outcome).toBe('player');
    expect(resolution.playerVpGained).toBe(3);
  });

  it('worked example 3b — a boosted champion that loses concedes its boosted base strength', () => {
    const state = { ...boostedChampionVersusSupportedAdversary(), hand: [BOOST_MOMENT.id] };
    const folded = transition(state, playMoment(BOOST_MOMENT.id, CHAMPION_ID), FIXTURE_MOMENT_DECK);
    expect(folded.result.legal).toBe(true);

    const resolution = resolveBoardFaceOffs(stateBoardToLoopBoard(folded.state, undefined, undefined, FIXTURE_MOMENT_DECK), PURE_ARITHMETIC);
    const faceOff = resolution.faceOffs[0]!;
    // The boosted champion (3) loses to the supported adversary (3 + 2 = 5) and
    // concedes its **moment-boosted** base strength (3 VP), not the authored 2.
    expect(faceOff.playerStrength).toBe(3);
    expect(faceOff.playerTotal).toBe(3);
    expect(faceOff.adversaryTotal).toBe(5);
    expect(faceOff.outcome).toBe('adversary');
    expect(resolution.adversaryVpGained).toBe(3);
    expect(resolution.playerVpGained).toBe(0);
  });
});


describe('moment + accumulated reduction — effective strength (RISE-0MWS1745E00585IX)', () => {
  /**
   * `king-john` (authored 3) carrying a `+2` single-person moment and a persisted
   * loser-attenuation reduction of 4 — a legal survivor at effective 1 once the
   * reduction is applied to the moment-inclusive base (5).
   */
  function momentBoostedReducedAdversary(): RisingState {
    const base = buildAttritionState([
      {
        side: 'adversary',
        slotIndex: 2,
        members: [{ cardId: ADVERSARY_CHAMPION_ID, strength: 3, birthYear: 1166, deathYear: 1216 }],
      },
    ]);
    return {
      ...base,
      board: base.board.map((slot, index) =>
        index === 2
          ? {
              ...slot,
              adversary: slot.adversary.map((member) => ({
                ...member,
                momentId: ADVERSARY_BOOST2_MOMENT.id,
                strengthReduction: 4,
              })),
            }
          : slot,
      ),
    };
  }

  it('applies the persisted reduction to the moment-inclusive base strength', () => {
    // authored 3 + moment +2 = 5, minus reduction 4 = effective 1. The previous
    // floor-before-moment order read max(0, 3 - 4) + 2 = 2, leaving a phantom
    // moment value on a figure the reduction had already taken to zero.
    const card = stateBoardToLoopBoard(
      momentBoostedReducedAdversary(),
      undefined,
      undefined,
      [ADVERSARY_BOOST2_MOMENT],
    ).cards.find((candidate) => candidate.cardId === ADVERSARY_CHAMPION_ID);
    expect(card?.strength).toBe(1);
  });

  it('round-trips the persisted reduction through loopBoardToStateBoard', () => {
    const state = momentBoostedReducedAdversary();
    const board = stateBoardToLoopBoard(state, undefined, undefined, [ADVERSARY_BOOST2_MOMENT]);
    const restored = loopBoardToStateBoard(board, state.board);
    const member = restored[2]?.adversary[0] as unknown as
      | { readonly momentId?: string; readonly strengthReduction?: number }
      | undefined;
    expect(member?.momentId).toBe(ADVERSARY_BOOST2_MOMENT.id);
    expect(member?.strengthReduction).toBe(4);
  });
});


describe('moment + accumulated reduction — effective-strength model (RISE-0MWS1745E00585IX, RISE-0MWS14P1U00693G6)', () => {
  /** A single adversary figure on the board carrying an optional moment + reduction. */
  function adversaryFigure(options: {
    readonly cardId: string;
    readonly authoredStrength: number;
    readonly birthYear: number;
    readonly deathYear: number;
    readonly momentId?: string;
    readonly strengthReduction?: number;
  }): RisingState {
    const base = buildAttritionState([
      {
        side: 'adversary',
        slotIndex: 2,
        members: [
          {
            cardId: options.cardId,
            strength: options.authoredStrength,
            birthYear: options.birthYear,
            deathYear: options.deathYear,
          },
        ],
      },
    ]);
    return {
      ...base,
      board: base.board.map((slot, index) =>
        index === 2
          ? {
              ...slot,
              adversary: slot.adversary.map((member) => ({
                ...member,
                ...(options.momentId === undefined ? {} : { momentId: options.momentId }),
                ...(options.strengthReduction === undefined
                  ? {}
                  : { strengthReduction: options.strengthReduction }),
              })),
            }
          : slot,
      ),
    };
  }

  /** The effective strength `stateBoardToLoopBoard` reads for the figure. */
  function effectiveOf(state: RisingState, deck: readonly (typeof ADVERSARY_BOOST2_MOMENT)[]): number {
    return stateBoardToLoopBoard(state, undefined, undefined, deck).cards.find(
      (card) => card.cardId === ADVERSARY_CHAMPION_ID,
    )!.strength;
  }

  it('a +N moment raises the removal threshold by N', () => {
    // king-john authored 3. Without a moment a persisted reduction of 2 leaves 1,
    // the most it can absorb before removal. A +2 moment raises the base to 5, so
    // the same figure absorbs 4 (S + N - 1) and still reads 1.
    const unboosted = adversaryFigure({
      cardId: ADVERSARY_CHAMPION_ID,
      authoredStrength: 3,
      birthYear: 1166,
      deathYear: 1216,
      strengthReduction: 2,
    });
    expect(effectiveOf(unboosted, [ADVERSARY_BOOST2_MOMENT])).toBe(1);

    const boosted = adversaryFigure({
      cardId: ADVERSARY_CHAMPION_ID,
      authoredStrength: 3,
      birthYear: 1166,
      deathYear: 1216,
      momentId: ADVERSARY_BOOST2_MOMENT.id,
      strengthReduction: 4,
    });
    // max(0, 3 + 2 - 4) = 1. The previous floor-before-moment order read 2,
    // leaving a phantom +1 of moment on a figure the reduction had taken to zero.
    expect(effectiveOf(boosted, [ADVERSARY_BOOST2_MOMENT])).toBe(1);
  });

  it('a −N moment lowers the effective strength (one point from removal)', () => {
    // william-marshal authored 2 under a −1 two-person moment reads 1 with no
    // persisted reduction — the moment alone moved it to the removal edge.
    const reduced = adversaryFigure({
      cardId: REDUCED_ADVERSARY_ID,
      authoredStrength: 2,
      birthYear: 1146,
      deathYear: 1219,
      momentId: REDUCE_MOMENT.id,
    });
    expect(
      stateBoardToLoopBoard(reduced, undefined, undefined, FIXTURE_MOMENT_DECK).cards.find(
        (card) => card.cardId === REDUCED_ADVERSARY_ID,
      )!.strength,
    ).toBe(1);
  });

  it('round-trips an over-reduced, moment-carrying survivor (reduction + moment survive)', () => {
    const state = adversaryFigure({
      cardId: ADVERSARY_CHAMPION_ID,
      authoredStrength: 3,
      birthYear: 1166,
      deathYear: 1216,
      momentId: ADVERSARY_BOOST2_MOMENT.id,
      strengthReduction: 4,
    });
    const board = stateBoardToLoopBoard(state, undefined, undefined, [ADVERSARY_BOOST2_MOMENT]);
    const restored = loopBoardToStateBoard(board, state.board);
    const member = restored[2]?.adversary[0] as unknown as
      | { readonly momentId?: string; readonly strengthReduction?: number }
      | undefined;
    expect(member?.momentId).toBe(ADVERSARY_BOOST2_MOMENT.id);
    expect(member?.strengthReduction).toBe(4);
  });

  it('a moment-exclusive over-reduced helper contributes zero support, never negative', () => {
    // A +2 moment on king-john (authored 3) reduced by 4 leaves effective 1, so
    // strength - momentStrength = -1. The support read clamps it to 0: the
    // helper has no intrinsic strength left to lend, and never lends negative.
    // The champion sits at slot 0; the over-reduced, moment-carrying helper at
    // slot 1 is what slot 0's support read sums.
    const base = buildAttritionState([
      { side: 'adversary', slotIndex: 0, members: [{ cardId: ADVERSARY_HELPER_ID, strength: 3, birthYear: 1160, deathYear: 1206 }] },
      { side: 'adversary', slotIndex: 1, members: [{ cardId: ADVERSARY_CHAMPION_ID, strength: 3, birthYear: 1166, deathYear: 1216 }] },
    ]);
    const state: RisingState = {
      ...base,
      board: base.board.map((slot, index) =>
        index === 1
          ? {
              ...slot,
              adversary: slot.adversary.map((member) => ({
                ...member,
                momentId: ADVERSARY_BOOST2_MOMENT.id,
                strengthReduction: 4,
              })),
            }
          : slot,
      ),
    };
    const board = stateBoardToLoopBoard(state, undefined, undefined, [ADVERSARY_BOOST2_MOMENT]);
    const support = evaluateSupportBonus(board, 'adversary', 0);
    const helper = support.helpers.find((candidate) => candidate.cardId === ADVERSARY_CHAMPION_ID);
    expect(helper?.strength).toBe(0);
    expect(support.bonus).toBeGreaterThanOrEqual(0);
  });

  it('resolves the reproduce seed rising-sweep-9 with no illegal transition (end-to-end)', () => {
    const summary = runHeadlessMatch('rising-sweep-9', {
      playerPolicy: 'strategic',
      adversaryDeck: composeAdversaryMomentDeck('rising-sweep-9'),
    });
    expect(summary.illegalTransitions).toEqual([]);
    expect(summary.endReason).not.toBe('stuck');
  });
});


describe('play-moment — post-play strength model (RISE-0MWS1A1IJ0045391)', () => {
  it('removes a heavily reduced figure when a -N moment takes it to zero', () => {
    // william-marshal (authored 2) has already absorbed 1 point of attenuation,
    // so its effective strength is 1. A -1 two-person moment moves it to
    // max(0, 2 - 1 - 1) = 0, so it leaves the board with the moment.
    const base = buildAttritionState([
      {
        side: 'adversary',
        slotIndex: 2,
        members: [{ cardId: REDUCED_ADVERSARY_ID, strength: 2, birthYear: 1146, deathYear: 1219 }],
      },
    ]);
    const state: RisingState = {
      ...base,
      hand: [REDUCE_MOMENT.id],
      board: base.board.map((slot, index) =>
        index === 2
          ? {
              ...slot,
              adversary: slot.adversary.map((member) => ({
                ...member,
                strengthReduction: 1,
              })),
            }
          : slot,
      ),
    };
    const folded = transition(state, playMoment(REDUCE_MOMENT.id, REDUCED_ADVERSARY_ID), FIXTURE_MOMENT_DECK);
    expect(folded.result.legal).toBe(true);
    expect(folded.state.board[2]?.adversary ?? []).toEqual([]);
  });
});
