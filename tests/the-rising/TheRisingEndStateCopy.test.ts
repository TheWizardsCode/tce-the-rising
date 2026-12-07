/**
 * 1916: The Rising — the end-of-match dialog copy (RISE-0MW7V58ZP0058NMI AC5/AC8).
 *
 * The match now ends two ways — full immobility (no card to place, draw or
 * discard) and a completed whole-timeline wall (producer decision D2, Q2=A,
 * reversed 2026-11-12) — and the end-state dialog must word exactly those two
 * ends. `risingEndStateTitle` / `risingEndStateCopy`
 * (`src/scenes/TheRisingRenderer.ts`) read the composed match outcome, so a
 * wall win is a decisive `Victory` whatever the VP totals, an immobility end
 * names the deciding victory-point rule, and no copy ever words the retired
 * last-slot race (AC1).
 *
 * These specs assert the copy directly. Before this file the only reference to
 * `risingEndStateCopy` in `tests/` was an unused import, so the wording was
 * unpinned (parent AC8 gap).
 *
 * @module tests/the-rising/TheRisingEndStateCopy.test
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

// The renderer module imports Phaser and the shared `@ui` primitives at load
// time, which cannot run in the Node unit project. Mock them exactly as the
// other renderer-importing specs do; the helpers under test are pure.
vi.mock('phaser', () => ({ default: {} }));
vi.mock('@ui', () => ({
  FONT_FAMILY: 'mock-font',
  HandView: class {},
  PileView: class {},
  createDragDropManager: vi.fn(() => ({
    registerDraggable: vi.fn(),
    registerDropZone: vi.fn(),
    unregisterDraggable: vi.fn(),
    unregisterDropZone: vi.fn(),
    destroy: vi.fn(),
  })),
}));

import {
  BOARD_SLOT_COUNT,
  createInitialState,
  type AdversaryPlacement,
  type BoardSlot,
  type RisingState,
  type SpiritPlacement,
} from '../../src/TheRisingState';
import {
  risingEndStateCopy,
  risingEndStateTitle,
  risingFinalChanceCopy,
} from '../../src/scenes/TheRisingRenderer';
import {
  resetTimelineVictoryOverride,
  setTimelineVictoryOverride,
} from '../../src/TheRisingTimelineVictory';

afterEach(() => {
  resetTimelineVictoryOverride();
});

/** Every board slot index, in timeline order. */
const ALL_SLOTS: readonly number[] = Array.from(
  { length: BOARD_SLOT_COUNT },
  (_unused, slot) => slot,
);

/** One player placement for a synthetic card id. */
function spiritPlacement(spiritId: string): SpiritPlacement {
  return { spiritId, eraId: 'fixture-era', year: 1400 };
}

/** One adversary placement for a synthetic card id. */
function adversaryPlacement(adversaryId: string): AdversaryPlacement {
  return { adversaryId, eraId: 'fixture-era' };
}

/** The documented copy strings, restated so a wording change fails loudly. */
const PLAYER_WALL_COPY = 'You hold every slot of the timeline — the match is yours.';
const ADVERSARY_WALL_COPY =
  'The adversary holds every slot of the timeline — the match is theirs.';
const BOTH_IMMOBILE_COPY =
  'Both sides have no cards left to draw, place or discard — victory points decide the match.';
const PLAYER_IMMOBILE_COPY =
  'You have no cards left to draw, place or discard — victory points decide the match.';
const ADVERSARY_IMMOBILE_COPY =
  'The adversary has no cards left to draw, place or discard — victory points decide the match.';

/**
 * A state with the given board occupancy, VP totals and — when asked — both
 * sides mobile (a card in hand and one in the deck, so neither is immobile and
 * only the wall can be the end that fired).
 */
function stateWith(options: {
  readonly playerSlots?: readonly number[];
  readonly adversarySlots?: readonly number[];
  readonly playerVp?: number;
  readonly adversaryVp?: number;
  readonly mobile?: boolean;
}): RisingState {
  const board: BoardSlot[] = Array.from({ length: BOARD_SLOT_COUNT }, () => ({
    player: [],
    adversary: [],
  }));
  for (const slot of options.playerSlots ?? []) {
    board[slot] = { ...board[slot]!, player: [spiritPlacement(`player-${slot}`)] };
  }
  for (const slot of options.adversarySlots ?? []) {
    board[slot] = {
      ...board[slot]!,
      adversary: [adversaryPlacement(`adversary-${slot}`)],
    };
  }
  const mobile = options.mobile ?? false;
  return {
    ...createInitialState({
      startingHand: mobile ? ['player-hand-card'] : [],
      drawDeck: mobile ? ['player-deck-card'] : [],
      adversaryHand: mobile ? ['adversary-hand-card'] : [],
      adversaryDeck: mobile ? ['adversary-deck-card'] : [],
    }),
    board,
    playerVp: options.playerVp ?? 0,
    adversaryVp: options.adversaryVp ?? 0,
  };
}

describe('risingEndStateTitle — the wall is a decisive win (AC5)', () => {
  it('reports Victory when the player completes the wall even with fewer VP', () => {
    setTimelineVictoryOverride(true);
    const state = stateWith({
      playerSlots: ALL_SLOTS,
      playerVp: 1,
      adversaryVp: 7,
      mobile: true,
    });

    expect(risingEndStateTitle(state)).toBe('Victory');
  });

  it('reports Defeat when the adversary completes the wall even with fewer VP', () => {
    setTimelineVictoryOverride(true);
    const state = stateWith({
      adversarySlots: ALL_SLOTS,
      playerVp: 7,
      adversaryVp: 1,
      mobile: true,
    });

    expect(risingEndStateTitle(state)).toBe('Defeat');
  });

  it('reports Victory on a level VP standing (decision D2: level is a player win)', () => {
    setTimelineVictoryOverride(true);
    const state = stateWith({ playerVp: 4, adversaryVp: 4 });

    expect(risingEndStateTitle(state)).toBe('Victory');
  });
});

describe('risingEndStateCopy — the wall wording (AC5)', () => {
  it('names the player wall and ignores the VP balance', () => {
    setTimelineVictoryOverride(true);
    const state = stateWith({
      playerSlots: ALL_SLOTS,
      playerVp: 1,
      adversaryVp: 7,
      mobile: true,
    });

    expect(risingEndStateCopy(state)).toBe(PLAYER_WALL_COPY);
  });

  it('names the adversary wall and ignores the VP balance', () => {
    setTimelineVictoryOverride(true);
    const state = stateWith({
      adversarySlots: ALL_SLOTS,
      playerVp: 7,
      adversaryVp: 1,
      mobile: true,
    });

    expect(risingEndStateCopy(state)).toBe(ADVERSARY_WALL_COPY);
  });
});

describe('risingEndStateCopy — the immobility wording (AC2, Q1=B)', () => {
  it('names the player’s immobility and the deciding victory-point rule', () => {
    setTimelineVictoryOverride(true);
    // The adversary keeps a card, so only the player is immobile.
    const state: RisingState = {
      ...stateWith({ playerVp: 1, adversaryVp: 7, mobile: false }),
      adversaryHand: ['adversary-hand-card'],
      adversaryDeck: ['adversary-deck-card'],
    };

    expect(risingEndStateCopy(state)).toBe(PLAYER_IMMOBILE_COPY);
  });

  it('names the adversary’s immobility and the deciding victory-point rule', () => {
    setTimelineVictoryOverride(true);
    // The player keeps a card, so only the adversary is immobile.
    const state: RisingState = {
      ...stateWith({ playerVp: 7, adversaryVp: 1, mobile: false }),
      hand: ['player-hand-card'],
      drawDeck: ['player-deck-card'],
    };

    expect(risingEndStateCopy(state)).toBe(ADVERSARY_IMMOBILE_COPY);
  });

  it('names a simultaneous immobility on both sides', () => {
    setTimelineVictoryOverride(true);
    const state = stateWith({ playerVp: 2, adversaryVp: 2, mobile: false });

    expect(risingEndStateCopy(state)).toBe(BOTH_IMMOBILE_COPY);
  });
});

describe('risingEndStateCopy — the build flag and the retired last-slot race (AC1, Q3=A)', () => {
  it('falls back to the victory-point wording when the flag is off', () => {
    setTimelineVictoryOverride(false);
    const state: RisingState = {
      ...stateWith({
        playerSlots: ALL_SLOTS,
        playerVp: 1,
        adversaryVp: 7,
        mobile: false,
      }),
      // Only the player is immobile, so the VP-rule wording is what the
      // flag-off build must reach.
      adversaryHand: ['adversary-hand-card'],
      adversaryDeck: ['adversary-deck-card'],
    };

    const copy = risingEndStateCopy(state);

    // Flag off: every slot held is not a win, so the VP rule decides and the
    // copy never claims the wall decided it.
    expect(copy).toBe(PLAYER_IMMOBILE_COPY);
    expect(copy).not.toContain('every slot of the timeline');
  });

  it('never words a last-slot end or a last-slot win in any end state', () => {
    setTimelineVictoryOverride(true);
    const states: readonly RisingState[] = [
      stateWith({ playerSlots: ALL_SLOTS, mobile: true }),
      stateWith({ adversarySlots: ALL_SLOTS, mobile: true }),
      stateWith({ playerSlots: [BOARD_SLOT_COUNT - 1], mobile: true }),
      stateWith({ mobile: false }),
      stateWith({ playerVp: 3, adversaryVp: 1 }),
    ];

    for (const state of states) {
      const copy = risingEndStateCopy(state).toLowerCase();
      expect(copy).not.toContain('last slot');
      expect(copy).not.toContain('rightmost');
    }
  });

  it('does not claim the wall decided a match the wall does not control (both walls, Q3=A)', () => {
    setTimelineVictoryOverride(true);
    const state: RisingState = {
      ...stateWith({ playerVp: 5, adversaryVp: 2, mobile: false }),
      board: Array.from({ length: BOARD_SLOT_COUNT }, (_unused, slot) => ({
        player: [spiritPlacement(`player-${slot}`)],
        adversary: [adversaryPlacement(`adversary-${slot}`)],
      })),
    };

    expect(risingEndStateCopy(state)).toBe(BOTH_IMMOBILE_COPY);
  });
});

// ── The final chance (RISE-0MX1TBYQ4005NWI3 AC6) ────────────────────────
//
// A completed wall no longer ends the match on the action that completes it:
// the opponent gets one final turn. The end copy names a wall that **survived**
// that chance, and `risingFinalChanceCopy` surfaces whose turn it is while the
// grant is pending (the scene shows it on the dedicated banner).
describe('the final chance — end copy and live notice (AC6)', () => {
  /** A wall state with a pending final-chance grant. */
  function withChance(
    wallSide: 'player' | 'adversary',
  ): RisingState {
    const state = stateWith({
      playerSlots: wallSide === 'player' ? ALL_SLOTS : undefined,
      adversarySlots: wallSide === 'adversary' ? ALL_SLOTS : undefined,
      mobile: true,
    });
    return {
      ...state,
      finalChance: {
        wallSide,
        side: wallSide === 'player' ? 'adversary' : 'player',
        turn: state.turn,
      },
    };
  }

  it('names a survived player wall in the end copy', () => {
    setTimelineVictoryOverride(true);
    expect(risingEndStateCopy(withChance('player'))).toBe(
      'Your whole-timeline wall survived the adversary’s final chance — the match is yours.',
    );
  });

  it('names a survived adversary wall in the end copy', () => {
    setTimelineVictoryOverride(true);
    expect(risingEndStateCopy(withChance('adversary'))).toBe(
      'The adversary’s whole-timeline wall survived your final chance — the match is theirs.',
    );
  });

  it('keeps the plain wall wording when no final chance was granted', () => {
    setTimelineVictoryOverride(true);
    const state = stateWith({ playerSlots: ALL_SLOTS, mobile: true });
    expect(risingEndStateCopy(state)).toBe(PLAYER_WALL_COPY);
  });

  it('risingFinalChanceCopy is null without a grant', () => {
    expect(risingFinalChanceCopy(stateWith({ playerSlots: ALL_SLOTS }))).toBeNull();
  });

  it('risingFinalChanceCopy names the player final turn and the consequence', () => {
    expect(risingFinalChanceCopy(withChance('adversary'))).toContain(
      'Final chance: break the adversary’s wall',
    );
  });

  it('risingFinalChanceCopy names the adversary final turn', () => {
    expect(risingFinalChanceCopy(withChance('player'))).toContain(
      'The adversary has one final chance to break your wall',
    );
  });
});
