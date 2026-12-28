/**
 * 1916: The Rising — play-moment arithmetic (parent RISE-0MWJ74HWP002J54C).
 *
 * These specs pin the three **worked arithmetic examples** in
 * `docs/key-moments-design.md` § *Worked arithmetic examples*, end-to-end
 * through the model-level `play-moment` transition and the shared board
 * resolver. The design page cites this module as their evidence, so the three
 * examples and these specs must always agree.
 *
 * The contract pinned here:
 *
 * - A moment's signed value joins the target figure's **base strength**, so
 *   every face-off total, VP award and damage-exchange absorption reads the
 *   folded value (example 1: a `+1` boost creating an exact tie).
 * - A two-person moment's `−N` on the adversary participant is a **base
 *   strength** reduction, so the VP its loss concedes is the **reduced**
 *   strength (example 2).
 * - The moment never enters the **support bonus**: a supporter lends its
 *   authored strength regardless of the moment on its neighbour (example 3a),
 *   and the shipped support rules are full-strength with no cap
 *   (RISE-0MWKP0SOS003607R).
 * - A boosted champion that **loses** concedes its **moment-boosted** base
 *   strength, not the authored value (example 3b), and the shipped symmetric
 *   damage exchange — whose VP award is damage-based and scores **nothing** on
 *   a mutual wipe (RISE-0MWKP0U1U008KN6T) — decides whether the award lands.
 *
 * The moment-attachment, legality, polarity, one-moment-cap and draw-path
 * contracts live beside this module (`TheRisingMomentDeckWiring.test.ts`,
 * `TheRisingMomentPlumbing.test.ts`, `TheRisingMomentPersistence.test.ts`); this
 * module is deliberately limited to the arithmetic the design page states.
 *
 * @module tests/the-rising/TheRisingPlayMoment.test
 */

import { describe, expect, it } from 'vitest';

import { transition, type RisingEvent, type RisingState } from '../../src/TheRisingState';
import {
  evaluateSupportBonus,
  resolveBoardFaceOffs,
  stateBoardToLoopBoard,
  type LoopBoard,
} from '../../src/TheRisingRules';
import { buildAttritionBoard, buildAttritionState } from './attritionFixtures';
import {
  ADVERSARY_CHAMPION_ID,
  ADVERSARY_HELPER_ID,
  BOOST_MOMENT,
  CHAMPION_ID,
  FIXTURE_SPIRIT_MOMENTS,
  HELPER_ID,
  REDUCE_MOMENT,
  REDUCED_ADVERSARY_ID,
  SECOND_BOOST_MOMENT,
} from './momentFixtures';

/**
 * Resolve with the support sweep off so the arithmetic shows on its own: the
 * sweep widens **which cards** a defeat removes (RISE-0MW3FPLAN003MJ3P); it
 * never changes a total, a base strength or the damage exchange these examples
 * pin.
 */
const PURE_ARITHMETIC = { supportSweep: false } as const;

/** The fixture moment deck the transition and the resolver resolve ids against. */
const FIXTURE_MOMENT_DECK = FIXTURE_SPIRIT_MOMENTS;

/** The folded base strength `stateBoardToLoopBoard` reads for a card. */
function foldedStrength(state: RisingState, cardId: string): number | undefined {
  return stateBoardToLoopBoard(state, undefined, undefined, FIXTURE_MOMENT_DECK).cards.find(
    (card) => card.cardId === cardId,
  )?.strength;
}

/** Play a fixture moment from the player's hand onto a board slot. */
function playMoment(state: RisingState, momentId: string, slotIndex: number): RisingState {
  const result = transition(state, { type: 'play-moment', momentId, slotIndex }, FIXTURE_MOMENT_DECK);
  expect(result.result.legal).toBe(true);
  return result.state;
}

/** Resolve the played-onto board and return its one contested slot's record. */
function resolveSlot(state: RisingState) {
  const resolution = resolveBoardFaceOffs(
    stateBoardToLoopBoard(state, undefined, undefined, FIXTURE_MOMENT_DECK),
    PURE_ARITHMETIC,
  );
  expect(resolution.voidedSlots).toEqual([]);
  expect(resolution.faceOffs).toHaveLength(1);
  return { resolution, faceOff: resolution.faceOffs[0]! };
}

describe('worked example 1 — a moment boost into an exact tie', () => {
  it('folds +1 into base strength so 2 vs 3 becomes a 3 v 3 mutual destruction', () => {
    // A strength-2 champion (cathal-crobhdearg) in the middle slot, facing a
    // strength-3 adversary champion (king-john) with no support either side.
    const base = buildAttritionState([
      {
        side: 'player',
        slotIndex: 2,
        members: [{ cardId: CHAMPION_ID, strength: 2, birthYear: 1153, deathYear: 1224 }],
      },
      {
        side: 'adversary',
        slotIndex: 2,
        members: [{ cardId: ADVERSARY_CHAMPION_ID, strength: 3, birthYear: 1166, deathYear: 1216 }],
      },
    ]);
    const played = playMoment({ ...base, hand: [BOOST_MOMENT.id] }, BOOST_MOMENT.id, 2);

    // 2 + 1 = 3: the moment is a base-strength change the rules layer reads.
    expect(foldedStrength(played, CHAMPION_ID)).toBe(3);
    // The boost is the player's alone: the adversary's authored strength stands.
    expect(foldedStrength(played, ADVERSARY_CHAMPION_ID)).toBe(3);

    const { resolution, faceOff } = resolveSlot(played);
    expect(faceOff.playerStrength).toBe(3);
    expect(faceOff.adversaryStrength).toBe(3);
    expect(faceOff.playerTotal).toBe(3);
    expect(faceOff.adversaryTotal).toBe(3);
    expect(faceOff.outcome).toBe('tie');
    // The exact-tie rule, not the moment, decides the aftermath: mutual
    // destruction and neither side scores.
    expect(faceOff.removedCardIds).toEqual(
      expect.arrayContaining([CHAMPION_ID, ADVERSARY_CHAMPION_ID]),
    );
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.adversaryVpGained).toBe(0);
  });
});

describe('worked example 2 — a two-person moment lifts the allied stack', () => {
  it('lifts the allied champion and scores the opposing base strength as VP', () => {
    // A strength-2 champion and a strength-2 adversary (william-marshal) contest
    // slot 2. The two-person moment is placed on the player's own (contested)
    // slot: it lifts the allied champion 2 → 3 while the adversary's authored 2
    // stands (the named-enemy debuff is a following slice).
    const base = buildAttritionState([
      {
        side: 'player',
        slotIndex: 2,
        members: [{ cardId: CHAMPION_ID, strength: 2, birthYear: 1153, deathYear: 1224 }],
      },
      {
        side: 'adversary',
        slotIndex: 2,
        members: [{ cardId: REDUCED_ADVERSARY_ID, strength: 2, birthYear: 1146, deathYear: 1219 }],
      },
    ]);
    const played = playMoment(
      { ...base, hand: [REDUCE_MOMENT.id] },
      REDUCE_MOMENT.id,
      2,
    );

    // 2 + 1 = 3 on the allied champion; the adversary's authored strength holds.
    expect(foldedStrength(played, CHAMPION_ID)).toBe(3);
    expect(foldedStrength(played, REDUCED_ADVERSARY_ID)).toBe(2);

    const { resolution, faceOff } = resolveSlot(played);
    expect(faceOff.playerStrength).toBe(3);
    expect(faceOff.adversaryStrength).toBe(2);
    expect(faceOff.playerTotal).toBe(3);
    expect(faceOff.adversaryTotal).toBe(2);
    expect(faceOff.outcome).toBe('player');
    // The VP award reads the opposing base strength the exchange removed: 2 VP.
    expect(faceOff.vpBasisCardIds).toEqual([REDUCED_ADVERSARY_ID]);
    expect(resolution.playerVpGained).toBe(2);
    expect(resolution.adversaryVpGained).toBe(0);
  });
});

describe('worked example 3a — the boost and the support bonus', () => {
  it('lends the helper’s full authored strength and never the moment’s +1', () => {
    // A strength-2 champion with a strength-3 helper adjacent, facing a
    // strength-3 adversary champion.
    const base = buildAttritionState([
      {
        side: 'player',
        slotIndex: 1,
        members: [{ cardId: HELPER_ID, strength: 3, birthYear: 1150, deathYear: 1219 }],
      },
      {
        side: 'player',
        slotIndex: 2,
        members: [{ cardId: CHAMPION_ID, strength: 2, birthYear: 1153, deathYear: 1224 }],
      },
      {
        side: 'adversary',
        slotIndex: 2,
        members: [{ cardId: ADVERSARY_CHAMPION_ID, strength: 3, birthYear: 1166, deathYear: 1216 }],
      },
    ]);
    const played = playMoment({ ...base, hand: [BOOST_MOMENT.id] }, BOOST_MOMENT.id, 2);
    const board = stateBoardToLoopBoard(played, undefined, undefined, FIXTURE_MOMENT_DECK);

    // Support is read moment-exclusive: the helper lends its full 3 (no cap, no
    // halving) — the boost lives in the base-strength column, so the bonus is 3
    // and never 4.
    const support = evaluateSupportBonus(board, 'player', 2);
    expect(support.bonus).toBe(3);
    expect(support.totalStrength).toBe(3);

    const { resolution, faceOff } = resolveSlot(played);
    expect(faceOff.playerStrength).toBe(3); // 2 + 1
    expect(faceOff.playerSupport.bonus).toBe(3); // the helper's authored 3
    expect(faceOff.playerTotal).toBe(6); // 3 + 3
    expect(faceOff.adversaryTotal).toBe(3);
    // The boosted champion wins the comparison …
    expect(faceOff.outcome).toBe('player');
    // … but the shipped symmetric damage exchange deals the adversary's 3 back
    // onto the boosted base of 3, so both contested stacks leave: a mutual wipe
    // scores nothing (RISE-0MWKP0U1U008KN6T).
    expect(faceOff.removedCardIds).toEqual(
      expect.arrayContaining([CHAMPION_ID, ADVERSARY_CHAMPION_ID]),
    );
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.adversaryVpGained).toBe(0);
  });
});

describe('worked example 3b — a boost-then-loss VP award', () => {
  it('concedes the moment-boosted base strength, not the authored strength', () => {
    // Stage 1 — the moment is really played: the champion's base strength is
    // folded from the authored 2 to 3 through the transition.
    const base = buildAttritionState([
      {
        side: 'player',
        slotIndex: 2,
        members: [{ cardId: CHAMPION_ID, strength: 2, birthYear: 1153, deathYear: 1224 }],
      },
      {
        side: 'adversary',
        slotIndex: 2,
        members: [{ cardId: ADVERSARY_CHAMPION_ID, strength: 3, birthYear: 1166, deathYear: 1216 }],
      },
    ]);
    const played = playMoment({ ...base, hand: [BOOST_MOMENT.id] }, BOOST_MOMENT.id, 2);
    expect(foldedStrength(played, CHAMPION_ID)).toBe(3);

    // Stage 2 — the design page's hypothetical opponent: a strength-4 adversary
    // champion backed by a strength-3 helper, totalling 4 + 3 = 7. No shipped
    // adversary exceeds base strength 3, so the 4 is exactly the
    // roster-cannot-express case `buildAttritionBoard` exists for; the boosted
    // champion enters at its post-moment base of 3.
    const designPageBoard: LoopBoard = buildAttritionBoard([
      {
        side: 'player',
        slotIndex: 2,
        members: [{ cardId: CHAMPION_ID, strength: 3, birthYear: 1153, deathYear: 1224 }],
      },
      {
        side: 'adversary',
        slotIndex: 2,
        members: [{ cardId: ADVERSARY_CHAMPION_ID, strength: 4, birthYear: 1166, deathYear: 1216 }],
      },
      {
        side: 'adversary',
        slotIndex: 1,
        members: [{ cardId: ADVERSARY_HELPER_ID, strength: 3, birthYear: 1160, deathYear: 1206 }],
      },
    ]);
    const resolution = resolveBoardFaceOffs(designPageBoard, PURE_ARITHMETIC);
    expect(resolution.voidedSlots).toEqual([]);
    const faceOff = resolution.faceOffs[0]!;

    expect(faceOff.playerStrength).toBe(3);
    expect(faceOff.playerTotal).toBe(3);
    expect(faceOff.adversaryTotal).toBe(7); // 4 + 3
    expect(faceOff.outcome).toBe('adversary');
    // The adversary survives the returning 3 damage (4 − 3 = 1), so the award
    // lands: the player's **moment-boosted** base strength is what the loss
    // concedes — 3 VP, not the authored 2.
    expect(faceOff.adversaryStrength).toBe(4);
    expect(faceOff.vpBasisCardIds).toEqual([CHAMPION_ID]);
    expect(faceOff.playerRemovedStrength).toBe(3);
    expect(resolution.adversaryVpGained).toBe(3);
    expect(resolution.playerVpGained).toBe(0);
  });
});

// ── Slot-bound moments (RISE-0MX0J5QPK006FPCE contract slice) ──────────────
//
// Red-pinned with `it.fails` until the slot-bound implementation slices land
// (RISE-0MV5QQZDD00112QN). A moment now plays onto a **slot**, lifts every
// allied character there, and doubles the key figure's printed strength.

/** Play a moment onto a board slot through the slot-targeted event. */
function playMomentToSlot(
  state: RisingState,
  momentId: string,
  slotIndex: number,
): RisingState {
  const result = transition(
    state,
    { type: 'play-moment', momentId, slotIndex } as unknown as RisingEvent,
    FIXTURE_MOMENT_DECK,
  );
  expect(result.result.legal).toBe(true);
  return result.state;
}

describe('slot-bound moment — worked arithmetic through the resolver (AC1/AC3)', () => {
  it.fails('lifts the whole allied stack and doubles the key figure into the face-off total', () => {
    const base = buildAttritionState([
      {
        side: 'player',
        slotIndex: 2,
        members: [
          { cardId: CHAMPION_ID, strength: 2, birthYear: 1153, deathYear: 1224 },
          { cardId: HELPER_ID, strength: 3, birthYear: 1150, deathYear: 1219 },
        ],
      },
      {
        side: 'adversary',
        slotIndex: 2,
        members: [{ cardId: ADVERSARY_CHAMPION_ID, strength: 3, birthYear: 1166, deathYear: 1216 }],
      },
    ]);
    const played = playMomentToSlot(
      { ...base, hand: [BOOST_MOMENT.id] },
      BOOST_MOMENT.id,
      2,
    );

    // Champion (key figure) doubles 2 → 4; helper takes the +1 aura 3 → 4.
    expect(foldedStrength(played, CHAMPION_ID)).toBe(4);
    expect(foldedStrength(played, HELPER_ID)).toBe(4);

    const { resolution, faceOff } = resolveSlot(played);
    expect(faceOff.playerStrength).toBe(8);
    expect(faceOff.adversaryStrength).toBe(3);
    expect(faceOff.playerTotal).toBe(8);
    expect(faceOff.adversaryTotal).toBe(3);
    expect(faceOff.outcome).toBe('player');
    expect(faceOff.vpBasisCardIds).toEqual([ADVERSARY_CHAMPION_ID]);
    expect(resolution.playerVpGained).toBe(3);
    expect(resolution.adversaryVpGained).toBe(0);
  });

  it('enforces the one-moment-per-slot cap through the play-moment transition', () => {
    const base = buildAttritionState([
      {
        side: 'player',
        slotIndex: 2,
        members: [{ cardId: CHAMPION_ID, strength: 2, birthYear: 1153, deathYear: 1224 }],
      },
    ]);
    const first = playMomentToSlot(
      { ...base, hand: [BOOST_MOMENT.id, SECOND_BOOST_MOMENT.id] },
      BOOST_MOMENT.id,
      2,
    );
    expect(
      (first.board[2] as unknown as { readonly playerMomentId?: string }).playerMomentId,
    ).toBe(BOOST_MOMENT.id);

    const second = transition(
      first,
      {
        type: 'play-moment',
        momentId: SECOND_BOOST_MOMENT.id,
        slotIndex: 2,
      } as unknown as RisingEvent,
      FIXTURE_MOMENT_DECK,
    );
    expect(second.result.legal).toBe(false);
    expect(second.state.hand).toContain(SECOND_BOOST_MOMENT.id);
  });
});
