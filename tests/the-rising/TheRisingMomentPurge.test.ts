/**
 * 1916: The Rising — moment purge on an emptied timeline slot
 * (RISE-0MYABD51S003S8O4, parent RISE-0MYA5NI2A005X6E1).
 *
 * Pins the purge half of the parent change **before** the implementation slices
 * land — every spec is red-pinned with `it.fails` per the repo's test-first
 * convention (RISE-0MV5QQZDD00112QN).
 *
 * The contract pinned here:
 *
 * - A slot that loses its last character (on either side) clears any moment
 *   bound to it and appends that moment to its owner's face-up discard pile in
 *   the **same** transition — no `playerMomentId` / `adversaryMomentId`
 *   survives on a slot emptied of people.
 * - Every emptying transition delegates to the one rule: the `resolve-slot`
 *   immediate face-off fold (decided removal, tie and the support sweep),
 *   `retire-spirit` / `adversary-retire`, `move-timeline-card` and
 *   `shift-timeline` (the purge fires **before** the row compacts, so a moment
 *   on a character-empty leading slot is purged rather than dropped).
 * - A moment legally played onto an empty slot stays bound — the purge is an
 *   emptying event, never a "no characters ⇒ delete" sweep — and a moment-only
 *   slot elsewhere on the board is untouched by another slot's emptying.
 * - The purge and the discard append are one undoable state transition, so one
 *   whole-state undo restores both the slot moment and the discard pile.
 *
 * Boards are built through the shared attrition fixture builder
 * (`buildAttritionState`), and the immediate face-off specs drive the public
 * compose path (`stateBoardToLoopBoard` → `resolveImmediateFaceOffs` →
 * `foldImmediateResolution`) rather than hand-assembling a `SlotResolution`.
 *
 * @module tests/the-rising/TheRisingMomentPurge.test
 */

import { describe, expect, it } from 'vitest';

import {
  foldImmediateResolution,
  resolveImmediateFaceOffs,
  stateBoardToLoopBoard,
} from '../../src/TheRisingRules';
import type { MomentCard } from '../../src/TheRisingContent';
import {
  createInitialState,
  transition,
  type RisingState,
} from '../../src/TheRisingState';
import {
  RetireSpiritCommand,
  type RisingCommandHost,
} from '../../src/scenes/TheRisingCommands';
import { buildAttritionState, type AttritionMember } from './attritionFixtures';
import {
  ADVERSARY_BOOST_MOMENT,
  ADVERSARY_CHAMPION_ID,
  BOOST_MOMENT,
  CHAMPION_ID,
  FIXTURE_ADVERSARY_MOMENTS,
  FIXTURE_SPIRIT_MOMENTS,
  HELPER_BOOST_MOMENT,
  HELPER_ID,
  SECOND_ALLY_ID,
  SECOND_BOOST_MOMENT,
} from './momentFixtures';

/** The contested slot of every fixture (non-zero, so no slot-0 shift applies). */
const CONTESTED_SLOT = 2;

/** The moment deck the fixture moments resolve against. */
const MOMENT_DECK: readonly MomentCard[] = [
  ...FIXTURE_SPIRIT_MOMENTS,
  ...FIXTURE_ADVERSARY_MOMENTS,
];

/** The boosted champion: authored strength 2 (1153–1224). */
const CHAMPION: AttritionMember = {
  cardId: CHAMPION_ID,
  strength: 2,
  birthYear: 1153,
  deathYear: 1224,
};

/** The supporting helper: authored strength 3 (1150–1219). */
const HELPER: AttritionMember = {
  cardId: HELPER_ID,
  strength: 3,
  birthYear: 1150,
  deathYear: 1219,
};

/** The second spirit ally: authored strength 2 (1176–1243). */
const SECOND_ALLY: AttritionMember = {
  cardId: SECOND_ALLY_ID,
  strength: 2,
  birthYear: 1176,
  deathYear: 1243,
};

/** The facing adversary champion: authored strength 3 (1166–1216). */
const ADVERSARY_CHAMPION: AttritionMember = {
  cardId: ADVERSARY_CHAMPION_ID,
  strength: 3,
  birthYear: 1166,
  deathYear: 1216,
};

/** The adversary helper: authored strength 3 (1160–1206). */
const ADVERSARY_HELPER: AttritionMember = {
  cardId: 'william-de-burgh',
  strength: 3,
  birthYear: 1160,
  deathYear: 1206,
};

/** The adversary supporter: authored strength 2 (1146–1219). */
const ADVERSARY_SUPPORTER: AttritionMember = {
  cardId: 'william-marshal',
  strength: 2,
  birthYear: 1146,
  deathYear: 1219,
};

/** The strength-1 adversary: authored strength 1 (1133–1189). */
const HENRY: AttritionMember = {
  cardId: 'henry-ii',
  strength: 1,
  birthYear: 1133,
  deathYear: 1189,
};

/** Bind a slot-bound moment to one slot in a fixture state. */
function withSlotMoment(
  state: RisingState,
  slotIndex: number,
  side: 'player' | 'adversary',
  momentId: string,
): RisingState {
  return {
    ...state,
    board: state.board.map((slot, index) => {
      if (index !== slotIndex) {
        return slot;
      }
      return side === 'player'
        ? { ...slot, playerMomentId: momentId }
        : { ...slot, adversaryMomentId: momentId };
    }),
  };
}

/**
 * Resolve the contested slot from the state's rules board and fold it back into
 * the state the way the game does — the pure rules step and the state-machine
 * fold composed by `foldImmediateResolution`.
 */
function resolveAndFold(
  state: RisingState,
  supportSweep = false,
): RisingState {
  const board = stateBoardToLoopBoard(state, undefined, undefined, MOMENT_DECK);
  const resolution = resolveImmediateFaceOffs(
    board,
    { side: 'player', slotIndex: CONTESTED_SLOT },
    { mechanic: 'progressiveFaceOff', supportSweep },
  );
  const folded = foldImmediateResolution(state, resolution, 'player-play');
  expect(folded.rejected).toBeNull();
  return folded.state;
}

// ── AC1: every emptying transition purges the slot's moment ──

describe('moment purge — resolve-slot immediate face-off (AC1)', () => {
  it.fails('purges a player moment to the player discard on a tie that empties the slot, leaving a moment-only slot untouched', () => {
    const momentOnlySlot = 4;
    const state = withSlotMoment(
      withSlotMoment(
        buildAttritionState([
          { side: 'player', slotIndex: CONTESTED_SLOT, members: [CHAMPION] },
          {
            side: 'adversary',
            slotIndex: CONTESTED_SLOT,
            members: [ADVERSARY_CHAMPION, HENRY],
          },
        ]),
        CONTESTED_SLOT,
        'player',
        BOOST_MOMENT.id,
      ),
      momentOnlySlot,
      'player',
      SECOND_BOOST_MOMENT.id,
    );

    const next = resolveAndFold(state);

    // The tied slot is emptied of both stacks, and its moment goes — in the
    // same transition — to the owner's face-up discard pile.
    expect(next.board[CONTESTED_SLOT]!.player).toEqual([]);
    expect(next.board[CONTESTED_SLOT]!.adversary).toEqual([]);
    expect(next.board[CONTESTED_SLOT]!.playerMomentId).toBeUndefined();
    expect(next.board[CONTESTED_SLOT]!.adversaryMomentId).toBeUndefined();
    expect(next.playerDiscard).toContain(BOOST_MOMENT.id);

    // A moment legally played on its own empty slot elsewhere is not an
    // emptying event: it stays bound and never reaches the discard pile.
    expect(next.board[momentOnlySlot]!.playerMomentId).toBe(SECOND_BOOST_MOMENT.id);
    expect(next.playerDiscard).not.toContain(SECOND_BOOST_MOMENT.id);
  });

  it.fails('purges an adversary moment to the adversary discard when a decided exchange empties the slot', () => {
    const state = withSlotMoment(
      buildAttritionState([
        { side: 'player', slotIndex: 1, members: [HELPER, SECOND_ALLY] },
        { side: 'player', slotIndex: CONTESTED_SLOT, members: [CHAMPION] },
        { side: 'adversary', slotIndex: CONTESTED_SLOT, members: [ADVERSARY_CHAMPION] },
        { side: 'adversary', slotIndex: 3, members: [ADVERSARY_SUPPORTER] },
      ]),
      CONTESTED_SLOT,
      'adversary',
      ADVERSARY_BOOST_MOMENT.id,
    );

    const next = resolveAndFold(state);

    // The adversary won the totals (8:7) yet its own contested stack was wiped
    // by the exchange: the slot is empty of people, so its moment is purged.
    expect(next.board[CONTESTED_SLOT]!.player).toEqual([]);
    expect(next.board[CONTESTED_SLOT]!.adversary).toEqual([]);
    expect(next.board[CONTESTED_SLOT]!.adversaryMomentId).toBeUndefined();
    expect(next.playerDiscard).not.toContain(ADVERSARY_BOOST_MOMENT.id);
    expect(next.adversaryDiscard).toContain(ADVERSARY_BOOST_MOMENT.id);
  });

  it.fails('purges the moment on a swept supporter slot to its owner’s discard', () => {
    const state = withSlotMoment(
      buildAttritionState([
        { side: 'player', slotIndex: 1, members: [HELPER] },
        { side: 'player', slotIndex: CONTESTED_SLOT, members: [CHAMPION] },
        { side: 'adversary', slotIndex: CONTESTED_SLOT, members: [ADVERSARY_CHAMPION] },
        { side: 'adversary', slotIndex: 3, members: [ADVERSARY_HELPER] },
      ]),
      1,
      'player',
      HELPER_BOOST_MOMENT.id,
    );

    const next = resolveAndFold(state, true);

    // The player lost the contest; its contributing supporter stack at slot 1
    // was swept whole, emptying that slot and purging the moment bound to it.
    expect(next.board[1]!.player).toEqual([]);
    expect(next.board[1]!.adversary).toEqual([]);
    expect(next.board[1]!.playerMomentId).toBeUndefined();
    expect(next.playerDiscard).toContain(HELPER_BOOST_MOMENT.id);
  });
});

describe('moment purge — retire and timeline transitions (AC1)', () => {
  it.fails('purges a player moment to the player discard when retire-spirit clears the slot', () => {
    const state = withSlotMoment(
      buildAttritionState([
        { side: 'player', slotIndex: CONTESTED_SLOT, members: [CHAMPION] },
      ]),
      CONTESTED_SLOT,
      'player',
      BOOST_MOMENT.id,
    );

    const retired = transition(state, {
      type: 'retire-spirit',
      slotIndex: CONTESTED_SLOT,
    });

    expect(retired.result.legal).toBe(true);
    expect(retired.state.board[CONTESTED_SLOT]!.player).toEqual([]);
    expect(retired.state.board[CONTESTED_SLOT]!.playerMomentId).toBeUndefined();
    expect(retired.state.playerDiscard).toContain(CHAMPION_ID);
    expect(retired.state.playerDiscard).toContain(BOOST_MOMENT.id);
  });

  it.fails('purges an adversary moment to the adversary discard when adversary-retire clears the slot', () => {
    const state = withSlotMoment(
      buildAttritionState([
        { side: 'adversary', slotIndex: CONTESTED_SLOT, members: [ADVERSARY_CHAMPION] },
      ]),
      CONTESTED_SLOT,
      'adversary',
      ADVERSARY_BOOST_MOMENT.id,
    );

    const retired = transition(state, {
      type: 'adversary-retire',
      slotIndex: CONTESTED_SLOT,
    });

    expect(retired.result.legal).toBe(true);
    expect(retired.state.board[CONTESTED_SLOT]!.adversary).toEqual([]);
    expect(retired.state.board[CONTESTED_SLOT]!.adversaryMomentId).toBeUndefined();
    expect(retired.state.adversaryDiscard).toContain(ADVERSARY_BOOST_MOMENT.id);
  });

  it.fails('purges a player moment when move-timeline-card moves the last stack out of its slot', () => {
    const targetSlot = CONTESTED_SLOT + 1;
    const state = withSlotMoment(
      buildAttritionState([
        { side: 'player', slotIndex: CONTESTED_SLOT, members: [CHAMPION] },
      ]),
      CONTESTED_SLOT,
      'player',
      BOOST_MOMENT.id,
    );

    const moved = transition(state, {
      type: 'move-timeline-card',
      sourceSlot: CONTESTED_SLOT,
      targetSlot,
    });

    expect(moved.result.legal).toBe(true);
    expect(moved.state.board[CONTESTED_SLOT]!.player).toEqual([]);
    expect(moved.state.board[CONTESTED_SLOT]!.playerMomentId).toBeUndefined();
    // The moment is purged, not carried with the moving stack.
    expect(moved.state.board[targetSlot]!.playerMomentId).toBeUndefined();
    expect(moved.state.playerDiscard).toContain(BOOST_MOMENT.id);
  });

  it.fails('purges a moment on a character-empty leading slot before the timeline shift drops it', () => {
    const state = withSlotMoment(
      buildAttritionState([{ side: 'player', slotIndex: 2, members: [CHAMPION] }]),
      0,
      'player',
      BOOST_MOMENT.id,
    );

    const shifted = transition(state, { type: 'shift-timeline' });

    expect(shifted.result.legal).toBe(true);
    // The moment was purged (to its owner's discard) rather than silently
    // dropped with the compacted leading slot.
    expect(shifted.state.playerDiscard).toContain(BOOST_MOMENT.id);
    expect(
      shifted.state.board.every(
        (slot) => slot.playerMomentId === undefined && slot.adversaryMomentId === undefined,
      ),
    ).toBe(true);
    // The compaction itself is unchanged: the occupied stack closes to slot 0.
    expect(shifted.state.board[0]!.player.map((member) => member.spiritId)).toEqual([
      CHAMPION_ID,
    ]);
  });
});

// ── AC1: the purge and the discard append are one undoable step ──

describe('moment purge — undo parity (AC1)', () => {
  it.fails('restores the slot moment and the discard pile together in one whole-state undo', () => {
    const before = withSlotMoment(
      buildAttritionState([
        { side: 'player', slotIndex: CONTESTED_SLOT, members: [CHAMPION] },
      ]),
      CONTESTED_SLOT,
      'player',
      BOOST_MOMENT.id,
    );
    const retired = transition(before, {
      type: 'retire-spirit',
      slotIndex: CONTESTED_SLOT,
    });
    expect(retired.result.legal).toBe(true);

    // The purge lands in the same transition as the retire: the slot is clear
    // of people and of its moment, and the moment sits in the discard pile.
    expect(retired.state.board[CONTESTED_SLOT]!.playerMomentId).toBeUndefined();
    expect(retired.state.playerDiscard).toContain(BOOST_MOMENT.id);

    const applied: RisingState[] = [];
    const host: RisingCommandHost = {
      applyState(state) {
        applied.push(state);
      },
      animatePlacement() {
        return false;
      },
      animateMomentPlacement() {
        return false;
      },
    };
    const command = new RetireSpiritCommand(
      host,
      before,
      retired.state,
      [CHAMPION_ID],
      CONTESTED_SLOT,
    );

    command.execute();
    command.undo();

    // One undo step reverses the retire and the purge together: the moment is
    // back on its slot and gone from the discard pile.
    expect(applied).toHaveLength(2);
    expect(applied[1]).toEqual(before);
    expect(applied[1]!.board[CONTESTED_SLOT]!.playerMomentId).toBe(BOOST_MOMENT.id);
    expect(applied[1]!.playerDiscard).not.toContain(BOOST_MOMENT.id);
  });
});

// ── AC2: a moment-only slot is not an emptying event ──

describe('moment purge — moment-only slot non-trigger (AC2)', () => {
  it.fails('keeps a moment played onto an empty slot bound, and purges it only once a character has occupied and left the slot', () => {
    const base = createInitialState({
      seed: 'moment-only-purge',
      drawDeck: [],
      startingHand: [BOOST_MOMENT.id],
      adversaryDeck: [],
      adversaryHand: [],
    });
    const played = transition(
      base,
      { type: 'play-moment', momentId: BOOST_MOMENT.id, slotIndex: CONTESTED_SLOT },
      MOMENT_DECK,
    );

    // The moment play itself is not an emptying event: the moment stays bound
    // to the empty slot and never reaches the discard pile.
    expect(played.result.legal).toBe(true);
    expect(played.state.board[CONTESTED_SLOT]!.player).toEqual([]);
    expect(played.state.board[CONTESTED_SLOT]!.playerMomentId).toBe(BOOST_MOMENT.id);
    expect(played.state.playerDiscard).not.toContain(BOOST_MOMENT.id);

    // A character later occupies the slot and leaves it: now the slot loses its
    // last character and the moment is purged to the owner's discard pile.
    const occupied: RisingState = {
      ...played.state,
      phase: 'idle',
      board: played.state.board.map((slot, index) =>
        index === CONTESTED_SLOT
          ? {
              ...slot,
              player: [
                {
                  spiritId: CHAMPION_ID,
                  eraId: 'norman-lordship',
                  year: 1153,
                },
              ],
            }
          : slot,
      ),
    };
    const retired = transition(occupied, {
      type: 'retire-spirit',
      slotIndex: CONTESTED_SLOT,
    });

    expect(retired.result.legal).toBe(true);
    expect(retired.state.board[CONTESTED_SLOT]!.playerMomentId).toBeUndefined();
    expect(retired.state.playerDiscard).toContain(BOOST_MOMENT.id);
  });
});
