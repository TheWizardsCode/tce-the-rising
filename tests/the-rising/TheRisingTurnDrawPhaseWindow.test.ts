/**
 * 1916: The Rising — the turn-draw parked action window
 * (RISE-0MXN027SG002QVJ9, audit-rejection fix).
 *
 * The producer's rejected audit reported that with auto-draw a player cannot
 * move cards in the timeline — the game refuses with *"Cannot move a timeline
 * stack while in phase `draw`"*. The automatic turn-start draw parks the turn
 * in the `draw` phase for the player's **whole action window** (a turn is
 * "draw, then act or skip"), so every action that was legal from `idle` at the
 * turn start — move, retire, moment play — must be legal in the parked phase
 * too. A second draw is the one exception: the `draw` transition keeps its
 * `idle`/`place` gate (parent A4/A7).
 *
 * The legacy rulesets keep their phase rejections untouched: with turn-draw
 * **off**, the `draw` phase remains the draw-and-play follow-up window (a play
 * or a discard only) and move/retire/moment stay refused there.
 *
 * @module tests/the-rising/TheRisingTurnDrawPhaseWindow
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ROSTER } from '../../src/TheRisingContent';
import {
  createInitialState,
  transition,
  type RisingState,
  type SpiritPlacement,
} from '../../src/TheRisingState';
import { canPlaceFromHand } from '../../src/TheRisingRules';
import {
  resetDrawAndPlayOverride,
  setDrawAndPlayOverride,
} from '../../src/TheRisingDrawAndPlay';
import {
  resetTurnDrawOverride,
  setTurnDrawOverride,
} from '../../src/TheRisingTurnDraw';
import { BOOST_MOMENT, FIXTURE_SPIRIT_MOMENTS } from './momentFixtures';

const SPIRIT_ID = 'diarmait-mac-murchada';
const OTHER_SPIRIT_ID = 'ruaidri-ua-conchobair';
const ADVERSARY_ID = 'henry-ii';
/** The fixture moment's target figure (a real shipped spirit, see momentFixtures). */
const CHAMPION_ID = 'cathal-crobhdearg';

function placement(spiritId: string, year: number): SpiritPlacement {
  const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
  return { spiritId, eraId: spirit?.eraId ?? 'unknown', year };
}

/** A resource-free state holding exactly `hand`, with the given decks. */
function windowState(
  overrides: {
    readonly hand?: readonly string[];
    readonly drawDeck?: readonly string[];
    readonly adversaryHand?: readonly string[];
    readonly phase?: RisingState['phase'];
  } = {},
): RisingState {
  const state = createInitialState({
    seed: 'turn-draw-window',
    startingHand: overrides.hand ?? [],
    drawDeck: overrides.drawDeck ?? [],
    adversaryHand: overrides.adversaryHand ?? [],
    adversaryDeck: [],
  });
  return {
    ...state,
    drawDeck: overrides.drawDeck ?? state.drawDeck,
    ...(overrides.phase !== undefined ? { phase: overrides.phase } : {}),
  };
}

/** A state whose board slot holds the given whole player/adversary stacks. */
function boardWith(
  state: RisingState,
  stacks: ReadonlyArray<{
    readonly side: 'player' | 'adversary';
    readonly slotIndex: number;
    readonly cardIds: readonly string[];
  }>,
): RisingState {
  const board = state.board.map((slot, slotIndex) => {
    const next = { player: [...slot.player], adversary: [...slot.adversary] };
    for (const stack of stacks.filter((entry) => entry.slotIndex === slotIndex)) {
      if (stack.side === 'player') {
        next.player = stack.cardIds.map((spiritId) => placement(spiritId, 1110));
      } else {
        next.adversary = stack.cardIds.map((adversaryId) => ({
          adversaryId,
          eraId: 'test-era',
        }));
      }
    }
    return next;
  });
  return { ...state, board };
}

/** A parked turn: `draw` phase, a two-card player stack at slot 2. */
function parkedWithStack(): RisingState {
  return boardWith(windowState({ hand: [OTHER_SPIRIT_ID], phase: 'draw' }), [
    { side: 'player', slotIndex: 2, cardIds: [SPIRIT_ID, OTHER_SPIRIT_ID] },
  ]);
}

beforeEach(() => {
  // The shipped combination: both flags on (the rejected-audit build).
  setTurnDrawOverride(true);
  setDrawAndPlayOverride(true);
});

afterEach(() => {
  resetTurnDrawOverride();
  resetDrawAndPlayOverride();
});

describe('the parked turn-draw `draw` phase is a full action window', () => {
  it('moves a timeline stack from the parked phase (the rejected-audit repro)', () => {
    const state = parkedWithStack();

    const result = transition(state, {
      type: 'move-timeline-card',
      sourceSlot: 2,
      targetSlot: 3,
    });

    expect(result.result.legal).toBe(true);
    // The move consumes the turn action exactly as it does from `idle`.
    expect(result.state.phase).toBe('place');
    expect(result.state.board[2].player).toEqual([]);
    expect(result.state.board[3].player).toHaveLength(2);
    // The hand is untouched: a move never draws or discards (AC5 invariant).
    expect(result.state.hand).toEqual(state.hand);
    expect(result.state.drawDeck).toEqual(state.drawDeck);
  });

  it('retires an uncontested stack from the parked phase (either side)', () => {
    const state = boardWith(windowState({ hand: [OTHER_SPIRIT_ID], phase: 'draw' }), [
      { side: 'player', slotIndex: 0, cardIds: [SPIRIT_ID] },
      { side: 'adversary', slotIndex: 3, cardIds: [ADVERSARY_ID] },
    ]);

    const retired = transition(state, { type: 'retire-spirit', slotIndex: 0 });
    expect(retired.result.legal).toBe(true);
    expect(retired.state.phase).toBe('discard');
    expect(retired.state.board[0].player).toEqual([]);
    expect(retired.state.playerDiscard).toEqual([SPIRIT_ID]);

    const adversaryRetired = transition(state, { type: 'adversary-retire', slotIndex: 3 });
    expect(adversaryRetired.result.legal).toBe(true);
    expect(adversaryRetired.state.adversaryDiscard).toEqual([ADVERSARY_ID]);
  });

  it('plays a moment from the parked phase', () => {
    const state = boardWith(windowState({ hand: [BOOST_MOMENT.id], phase: 'draw' }), [
      { side: 'player', slotIndex: 2, cardIds: [CHAMPION_ID] },
    ]);

    const played = transition(
      state,
      { type: 'play-moment', momentId: BOOST_MOMENT.id, targetFigureId: CHAMPION_ID },
      FIXTURE_SPIRIT_MOMENTS,
    );

    expect(played.result.legal).toBe(true);
    expect(played.state.hand).toEqual([]);
    expect(played.state.phase).toBe('place');
  });

  it('still refuses a second draw from the parked phase (the one exception)', () => {
    const state = boardWith(windowState({ drawDeck: [SPIRIT_ID], hand: [OTHER_SPIRIT_ID] }), []);
    const parked: RisingState = { ...state, phase: 'draw' };

    const drawn = transition(parked, { type: 'draw' });

    expect(drawn.result.legal).toBe(false);
    if (!drawn.result.legal) {
      expect(drawn.result.reason).toMatch(/Cannot draw while in phase "draw"/);
    }
    expect(drawn.state).toBe(parked);
  });

  it('keeps the end-turn general pass from the parked phase', () => {
    const state: RisingState = { ...windowState({ hand: [OTHER_SPIRIT_ID] }), phase: 'draw' };
    const turn = state.turn;

    const ended = transition(state, { type: 'end-turn' });

    expect(ended.result.legal).toBe(true);
    expect(ended.state.phase).toBe('idle');
    expect(ended.state.turn).toBe(turn + 1);
    // A pass never draws: the hand and deck are untouched (AC5).
    expect(ended.state.hand).toEqual(state.hand);
    expect(ended.state.drawDeck).toEqual(state.drawDeck);
  });
});

describe('the parked window with draw-and-play off (the corner combination)', () => {
  it('places and discards from the parked phase (turn-draw parks act-or-pass either way)', () => {
    setDrawAndPlayOverride(false);
    const state: RisingState = {
      ...windowState({ hand: [SPIRIT_ID], drawDeck: [OTHER_SPIRIT_ID] }),
      phase: 'draw',
    };

    // The rules-layer pre-gate the controller consults agrees with the
    // transition: a placement is legal in the parked phase.
    expect(canPlaceFromHand(state, SPIRIT_ID, 0).legal).toBe(true);

    const placed = transition(state, {
      type: 'place-spirit',
      slotIndex: 0,
      placement: placement(SPIRIT_ID, 1110),
    });
    expect(placed.result.legal).toBe(true);
    expect(placed.state.phase).toBe('place');
    expect(placed.state.board[0].player.map((member) => member.spiritId)).toEqual([SPIRIT_ID]);

    const discarded = transition(
      { ...state, phase: 'draw' },
      { type: 'discard-spirit', spiritIds: [SPIRIT_ID] },
    );
    expect(discarded.result.legal).toBe(true);
    expect(discarded.state.playerDiscard).toEqual([SPIRIT_ID]);
  });
});

describe('the legacy rulesets keep their phase rejections', () => {
  it('turn-draw off refuses move, retire and moment from the draw phase', () => {
    setTurnDrawOverride(false);
    // Draw-and-play stays on: the `draw` phase is the follow-up window for a
    // play or a discard only — the pre-turn-draw semantics are untouched.
    const moveState = parkedWithStack();
    const moved = transition(moveState, {
      type: 'move-timeline-card',
      sourceSlot: 2,
      targetSlot: 3,
    });
    expect(moved.result.legal).toBe(false);
    if (!moved.result.legal) {
      expect(moved.result.reason).toMatch(/Cannot move a timeline stack while in phase "draw"/);
    }

    const retireState = boardWith(windowState({ hand: [OTHER_SPIRIT_ID], phase: 'draw' }), [
      { side: 'player', slotIndex: 0, cardIds: [SPIRIT_ID] },
    ]);
    const retired = transition(retireState, { type: 'retire-spirit', slotIndex: 0 });
    expect(retired.result.legal).toBe(false);
    if (!retired.result.legal) {
      expect(retired.result.reason).toMatch(/Cannot retire while in phase "draw"/);
    }

    const momentState = boardWith(windowState({ hand: [BOOST_MOMENT.id], phase: 'draw' }), [
      { side: 'player', slotIndex: 2, cardIds: [CHAMPION_ID] },
    ]);
    const played = transition(
      momentState,
      { type: 'play-moment', momentId: BOOST_MOMENT.id, targetFigureId: CHAMPION_ID },
      FIXTURE_SPIRIT_MOMENTS,
    );
    expect(played.result.legal).toBe(false);
    if (!played.result.legal) {
      expect(played.result.reason).toMatch(/Cannot play a moment while in phase "draw"/);
    }
  });
});