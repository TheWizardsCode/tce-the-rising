/**
 * 1916: The Rising — the moment + persisted-reduction strength model
 * (RISE-0MWRZNCMQ004V5C8, child test RISE-0MWS14P1U00693G6).
 *
 * A moment adds its signed value to a figure's **base strength**, and every
 * reduction reads the raised total, so the one effective-strength read the
 * whole game shares is
 *
 * ```
 * effective = max(0, authored + momentValue − totalReduction)
 * ```
 *
 * (RISE-0MWS1745E00585IX). The earlier `max(0, authored − reduction) +
 * momentValue` order floored the reduction **before** adding the moment, so a
 * moment-boosted figure whose persisted reduction had passed its authored
 * strength kept a phantom moment value: the resolver fought it at the wrong
 * strength, the `resolve-slot` fold counted the next reduction against the
 * moment-inclusive ceiling and rejected the step as an illegal transition, and
 * the match ended `stuck` instead of resolving the face-off.
 *
 * These specs pin the corrected model end-to-end:
 *
 * - the folded strength read by `stateBoardToLoopBoard` — a `+N` moment raises
 *   the removal threshold by `N` and a `−N` moment lowers it by `N`
 *   (`TheRisingMomentDeckWiring.test.ts` already pins the moment-only removal,
 *   so the interaction with a persisted reduction is what is new here);
 * - a moment-boosted figure the exchange takes to zero is reported as a
 *   **removal** (never a `strengthReductions` entry), so the fold has no
 *   reduction to validate against the moment-inclusive ceiling and accepts the
 *   step;
 * - the rules-board round trip (`stateBoardToLoopBoard` →
 *   `loopBoardToStateBoard`) keeps an over-reduced, moment-carrying survivor's
 *   persisted reduction rather than clamping it back to the authored strength.
 *
 * @module tests/the-rising/TheRisingMomentReduction.test
 */

import { describe, expect, it } from 'vitest';

import {
  foldImmediateResolution,
  loopBoardToStateBoard,
  resolveImmediateFaceOffs,
  stateBoardToLoopBoard,
  type BoardSide,
  type ImmediateFaceOffStep,
} from '../../src/TheRisingRules';
import { stackStrength, type RisingState } from '../../src/TheRisingState';
import type { MomentCard } from '../../src/TheRisingContent';
import { buildAttritionState } from './attritionFixtures';
import {
  ADVERSARY_BOOST2_MOMENT,
  ADVERSARY_CHAMPION_ID,
  BOOST_MOMENT,
  CHAMPION_ID,
  FIXTURE_SPIRIT_MOMENTS,
  REDUCED_ADVERSARY_ID,
} from './momentFixtures';

/** The contested slot of every fixture (a non-zero slot: no slot-0 shift). */
const CONTESTED_SLOT = 2;

/**
 * The fixture moment deck every board read resolves moment ids against. The
 * ship-adjacent fixtures are enough to state the `+N` boost, the `−N` reduction
 * and the over-reduced survivor this suite pins.
 */
const MOMENT_DECK: readonly MomentCard[] = [...FIXTURE_SPIRIT_MOMENTS, ADVERSARY_BOOST2_MOMENT];

/** The boosted champion: authored strength 2 (1153–1224). */
const CHAMPION = {
  cardId: CHAMPION_ID,
  strength: 2,
  birthYear: 1153,
  deathYear: 1224,
} as const;

/** The facing adversary champion: authored strength 3 (1166–1216). */
const ADVERSARY_CHAMPION = {
  cardId: ADVERSARY_CHAMPION_ID,
  strength: 3,
  birthYear: 1166,
  deathYear: 1216,
} as const;

/** The reduced adversary figure: authored strength 2 (1146–1219). */
const REDUCED_ADVERSARY = {
  cardId: REDUCED_ADVERSARY_ID,
  strength: 2,
  birthYear: 1146,
  deathYear: 1219,
} as const;

/**
 * Play a moment onto a member and give it a persisted reduction, writing both
 * straight onto the placement — the shape `applyMomentPlay` and the
 * `resolve-slot` fold leave behind. The moment card and the reduction are a
 * board fact, so a state built at authored numbers is the only place they can
 * be stated.
 */
function withMomentAndReduction(
  state: RisingState,
  side: BoardSide,
  cardId: string,
  momentId: string,
  strengthReduction: number,
): RisingState {
  const board = state.board.map((slot, index) => {
    if (index !== CONTESTED_SLOT) {
      return slot;
    }
    if (side === 'player') {
      return {
        ...slot,
        playerMomentId: momentId,
        player: slot.player.map((member) =>
          member.spiritId === cardId ? { ...member, strengthReduction } : member,
        ),
      };
    }
    return {
      ...slot,
      adversaryMomentId: momentId,
      adversary: slot.adversary.map((member) =>
        member.adversaryId === cardId ? { ...member, strengthReduction } : member,
      ),
    };
  });
  return { ...state, board };
}

/** A state holding one player champion and one facing adversary champion. */
function contestedState(
  playerMember: typeof CHAMPION,
  adversaryMember: typeof ADVERSARY_CHAMPION | typeof REDUCED_ADVERSARY,
): RisingState {
  return buildAttritionState([
    { side: 'player', slotIndex: CONTESTED_SLOT, members: [playerMember] },
    { side: 'adversary', slotIndex: CONTESTED_SLOT, members: [adversaryMember] },
  ]);
}

/** The folded strength `stateBoardToLoopBoard` reads for one card. */
function foldedStrength(state: RisingState, cardId: string): number {
  const card = stateBoardToLoopBoard(state, undefined, undefined, MOMENT_DECK).cards.find(
    (candidate) => candidate.cardId === cardId,
  );
  if (card === undefined) {
    throw new Error(`fixture must place "${cardId}" on the board`);
  }
  return card.strength;
}

/** The folded moment strength `stateBoardToLoopBoard` reports for one card. */
function foldedMomentStrength(state: RisingState, cardId: string): number | undefined {
  return stateBoardToLoopBoard(state, undefined, undefined, MOMENT_DECK).cards.find(
    (candidate) => candidate.cardId === cardId,
  )?.momentStrength;
}

/**
 * Resolve the contested slot from the state's rules board and fold it back into
 * the state the way the game does — the pure rules step and the state-machine
 * fold composed by `foldImmediateResolution`.
 */
function resolveAndFold(state: RisingState): {
  step: ImmediateFaceOffStep;
  applied: number;
  rejected: { index: number; reason: string } | null;
} {
  const board = stateBoardToLoopBoard(state, undefined, undefined, MOMENT_DECK);
  const resolution = resolveImmediateFaceOffs(
    board,
    { side: 'player', slotIndex: CONTESTED_SLOT },
    { mechanic: 'progressiveFaceOff', supportSweep: false },
  );
  const step = resolution.steps.find((candidate) => candidate.slotIndex === CONTESTED_SLOT);
  if (step === undefined) {
    throw new Error('fixture must contest its slot so the immediate path resolves it');
  }
  const folded = foldImmediateResolution(state, resolution, 'player-play');
  return { step, applied: folded.applied, rejected: folded.rejected };
}

describe('moment + reduction — the effective-strength model', () => {
  it('a key-figure moment doubles the base before removal', () => {
    // The champion's authored strength is 2; the key-figure moment doubles it
    // to 4, so each point of reduction takes one off that doubled total.
    const strengths = [0, 1, 2, 3].map((reduction) =>
      foldedStrength(
        withMomentAndReduction(
          contestedState(CHAMPION, ADVERSARY_CHAMPION),
          'player',
          CHAMPION_ID,
          BOOST_MOMENT.id,
          reduction,
        ),
        CHAMPION_ID,
      ),
    );
    // authored 2 doubled to 4 − reduction, floored at 0.
    expect(strengths).toEqual([4, 3, 2, 1]);
  });

  it('an adversary’s own moment doubles its key figure before reduction', () => {
    // The adversary champion's authored strength is 3; its own moment doubles
    // the base to 6, so each point of reduction takes one off that total.
    const strengths = [0, 1, 2, 3, 4, 5].map((reduction) =>
      foldedStrength(
        withMomentAndReduction(
          contestedState(CHAMPION, ADVERSARY_CHAMPION),
          'adversary',
          ADVERSARY_CHAMPION_ID,
          ADVERSARY_BOOST2_MOMENT.id,
          reduction,
        ),
        ADVERSARY_CHAMPION_ID,
      ),
    );
    // authored 3 doubled to 6 − reduction, floored at 0.
    expect(strengths).toEqual([6, 5, 4, 3, 2, 1]);
  });

  it('reports the moment separately so the support bonus can recover the authored value', () => {
    const state = withMomentAndReduction(
      contestedState(CHAMPION, ADVERSARY_CHAMPION),
      'player',
      CHAMPION_ID,
      BOOST_MOMENT.id,
      0,
    );
    expect(foldedMomentStrength(state, CHAMPION_ID)).toBe(2);
    // The support bonus never reads the moment: `strength − momentStrength` is
    // the authored effective value the bonus recovers.
    expect(foldedStrength(state, CHAMPION_ID) - (foldedMomentStrength(state, CHAMPION_ID) ?? 0)).toBe(2);
  });

  it('keeps an over-reduced moment-carrying survivor standing at the moment-inclusive value', () => {
    // Authored 3 doubled to 6, persisted reduction 4: the reduction alone would
    // floor the authored figure at zero, but the doubled base leaves it at 2.
    const state = withMomentAndReduction(
      contestedState(CHAMPION, ADVERSARY_CHAMPION),
      'adversary',
      ADVERSARY_CHAMPION_ID,
      ADVERSARY_BOOST2_MOMENT.id,
      4,
    );
    expect(foldedStrength(state, ADVERSARY_CHAMPION_ID)).toBe(2);
  });
});

describe('moment + reduction — reaching zero is a removal the fold accepts', () => {
  it('reports a +N moment-boosted figure reduced to zero as a removal, and the fold accepts the step', () => {
    // Authored 3 doubled to 6, reduction 4: the figure stands at 2, so the
    // opponent's 2 damage takes it to exactly zero. At zero it is **removed**,
    // not reduced — the fold therefore has no reduction to weigh against the
    // moment-inclusive ceiling.
    const state = withMomentAndReduction(
      contestedState(CHAMPION, ADVERSARY_CHAMPION),
      'adversary',
      ADVERSARY_CHAMPION_ID,
      ADVERSARY_BOOST2_MOMENT.id,
      4,
    );

    const { step, applied, rejected } = resolveAndFold(state);

    expect(step.removedCardIds).toContain(ADVERSARY_CHAMPION_ID);
    // A member at zero is removed, never also reported as a reduction.
    const reducedIds = (step.strengthReductions ?? []).map((reduction) => reduction.cardId);
    expect(reducedIds).not.toContain(ADVERSARY_CHAMPION_ID);

    expect(rejected).toBeNull();
    expect(applied).toBeGreaterThan(0);
  });

  it('reports a moment-boosted figure reduced to zero as a removal, and the fold accepts the step', () => {
    // Authored 2 doubled to 4, persisted reduction 2: the champion stands at 2,
    // so the opposing strength-3 champion takes it to zero and removes it
    // rather than reporting a reduction.
    const state = withMomentAndReduction(
      contestedState(CHAMPION, ADVERSARY_CHAMPION),
      'player',
      CHAMPION_ID,
      BOOST_MOMENT.id,
      2,
    );

    const { step, applied, rejected } = resolveAndFold(state);

    expect(step.removedCardIds).toContain(CHAMPION_ID);
    const reducedIds = (step.strengthReductions ?? []).map((reduction) => reduction.cardId);
    expect(reducedIds).not.toContain(CHAMPION_ID);

    expect(rejected).toBeNull();
    expect(applied).toBeGreaterThan(0);
  });
});

describe('moment + reduction — rules-board round trip', () => {
  it('keeps an over-reduced, moment-carrying survivor’s persisted reduction', () => {
    // Authored 3 doubled to 6, reduction 4 (past the authored strength). A
    // round trip that clamped the reduction back to the authored strength would
    // turn 4 into 3 and the next rules read would advertise the wrong strength.
    const state = withMomentAndReduction(
      contestedState(CHAMPION, ADVERSARY_CHAMPION),
      'adversary',
      ADVERSARY_CHAMPION_ID,
      ADVERSARY_BOOST2_MOMENT.id,
      4,
    );
    const board = stateBoardToLoopBoard(state, undefined, undefined, MOMENT_DECK);

    const rebuilt = loopBoardToStateBoard(board, state.board);
    const rebuiltMember = rebuilt[CONTESTED_SLOT]!.adversary.find(
      (member) => member.adversaryId === ADVERSARY_CHAMPION_ID,
    );
    expect(rebuiltMember).toBeDefined();
    expect(rebuilt[CONTESTED_SLOT]!.adversaryMomentId).toBe(ADVERSARY_BOOST2_MOMENT.id);
    expect(rebuiltMember!.strengthReduction).toBe(4);

    // Re-boarding the rebuilt state reads the same effective strength, so the
    // immediate path and the round trip agree about the persisted reduction.
    const reboarded = stateBoardToLoopBoard(
      { ...state, board: rebuilt },
      undefined,
      undefined,
      MOMENT_DECK,
    );
    expect(
      reboarded.cards.find((card) => card.cardId === ADVERSARY_CHAMPION_ID)?.strength,
    ).toBe(2);
  });
});

/**
 * The **state-layer** stack total (the number the board face, the context menu
 * and the turn controller print) reads the same model the rules fold does: a
 * moment raises the base strength **before** the persisted reduction applies,
 * so the stack total is `max(0, authored + momentValue − reduction)`
 * (RISE-0MX87YVT1002C4ZJ). Before this fix `stackStrength` ignored
 * `member.momentId`, so a stack carrying a moment under-stated (or over-stated)
 * its strength against every other read of the same figure.
 */
describe('stackStrength — the state layer reads the member\u2019s moment', () => {
  /** The state-layer total for the fixture board, resolved against the fixture moments. */
  function totalStrength(state: RisingState, side: BoardSide): number {
    return stackStrength(
      state.board,
      CONTESTED_SLOT,
      side,
      undefined,
      undefined,
      MOMENT_DECK,
    );
  }

  it('adds the key figure’s doubled moment to the stack total', () => {
    // The champion's authored strength is 2; the key-figure moment doubles it to 4.
    const state = withMomentAndReduction(
      contestedState(CHAMPION, ADVERSARY_CHAMPION),
      'player',
      CHAMPION_ID,
      BOOST_MOMENT.id,
      0,
    );
    expect(totalStrength(state, 'player')).toBe(4);
  });

  it('applies the persisted reduction to the moment-inclusive total', () => {
    // authored 2 doubled to 4 − reduction 1 = 3, not `authored 2 − reduction 1`.
    const state = withMomentAndReduction(
      contestedState(CHAMPION, ADVERSARY_CHAMPION),
      'player',
      CHAMPION_ID,
      BOOST_MOMENT.id,
      1,
    );
    expect(totalStrength(state, 'player')).toBe(3);
  });

  it('adds the adversary’s own moment to its stack total', () => {
    // The adversary champion's authored strength is 3; its moment doubles it to 6.
    const state = withMomentAndReduction(
      contestedState(CHAMPION, ADVERSARY_CHAMPION),
      'adversary',
      ADVERSARY_CHAMPION_ID,
      ADVERSARY_BOOST2_MOMENT.id,
      0,
    );
    expect(totalStrength(state, 'adversary')).toBe(6);
  });

  it('floors the moment-inclusive total at zero', () => {
    // authored 2 doubled to 4 − reduction 4 floors at 0, never a negative total.
    const state = withMomentAndReduction(
      contestedState(CHAMPION, ADVERSARY_CHAMPION),
      'player',
      CHAMPION_ID,
      BOOST_MOMENT.id,
      4,
    );
    expect(totalStrength(state, 'player')).toBe(0);
  });

  it('ignores an unknown moment id, the tolerance every read applies', () => {
    const state = withMomentAndReduction(
      contestedState(CHAMPION, ADVERSARY_CHAMPION),
      'player',
      CHAMPION_ID,
      'moment-fixture-not-in-deck',
      0,
    );
    expect(totalStrength(state, 'player')).toBe(2);
  });
});
