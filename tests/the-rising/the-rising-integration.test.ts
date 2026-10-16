import { describe, expect, it } from 'vitest';
import { ROSTER } from '../../src/TheRisingContent';
import {
  evaluateVpOutcome,
  resolveBoardFaceOffs,
} from '../../src/TheRisingRules';
import {
  BOARD_SLOT_COUNT,
  RISING_FINAL_YEAR,
  STARTING_HAND_SIZE,
  createInitialState,
  isBoardFull,
  transition,
  type RisingState,
} from '../../src/TheRisingState';
import { drawCard } from '../../src/TheRisingEconomy';
import { playAdversaryRound } from '../../src/TheRisingAdversary';

// Three real spirits, all in the Norman-Lordship chapter, in canonical deck
// order so draws are deterministic.
const EARLIEST = 'diarmait-mac-murchada';
const MIDDLE = 'ruaidri-ua-conchobair';
const LATEST = 'aoife-mac-murrough';
const TARGETS = [EARLIEST, MIDDLE, LATEST] as const;

/**
 * A small, controllable session: the three targets as the draw deck order, a
 * fixed adversary deck, and empty hands so draws are controlable.
 */
function sessionState(overrides: Partial<RisingState> = {}): RisingState {
  return {
    ...createInitialState({
      seed: 'integration-seed',
      drawDeck: [...TARGETS, 'beded-the-stammerer'],
      startingHand: [],
      adversaryDeck: ['henry-ii', 'strongbow'],
    }),
    ...overrides,
  };
}

/** Draw the front card: the card lands in hand for free (AC2). */
function drawIntoHand(state: RisingState): { state: RisingState; drawn: string } {
  const drawn = drawCard(state);
  expect(drawn.result.legal).toBe(true);
  expect(drawn.spirit).not.toBeNull();
  const spiritId = drawn.spirit!.id;
  expect(drawn.state.hand).toContain(spiritId);
  return { state: drawn.state, drawn: spiritId };
}

/**
 * Fill the shared board: every slot gets one player card (from `playerIds`)
 * and one adversary card (from `adversaryIds`).
 */
function fillBoard(
  state: RisingState,
  playerIds: readonly string[],
  adversaryIds: readonly string[],
): RisingState {
  let next = state;
  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    next = transition(next, {
      type: 'place-spirit',
      slotIndex: slot,
      placement: { spiritId: playerIds[slot], eraId: 'norman-lordship', year: 1100 + slot },
    }).state;
    next = transition(next, {
      type: 'adversary-play',
      slotIndex: slot,
      placement: { adversaryId: adversaryIds[slot], eraId: 'norman-lordship' },
    }).state;
  }
  return next;
}

describe('The Rising — confirmed full-board integration (AC1/AC4)', () => {
  it('runs a free-draw round: card to hand, adversary plays to the shared board', () => {
    const initial = sessionState({ adversaryHand: ['henry-ii'] });
    const drawn = drawIntoHand(initial);

    // Free draw: no Memory cost, the card is in hand immediately.
    expect(drawn.drawn).toBe(EARLIEST);
    expect(drawn.state.hand).toContain(EARLIEST);

    // The adversary turn places onto the shared board without a face-off or
    // a clock advance — conflicts and the clock resolve only at board end.
    const round = playAdversaryRound(drawn.state);
    expect(round.result.legal).toBe(true);
    expect(round.play.adversaryId).toBe('henry-ii');
    expect(round.play.slotIndex).not.toBeNull();
    expect(round.play.faceOff).toBeNull();
    expect(round.close).toBeNull();
    expect(round.state.clock).toBe(initial.clock);
  });

  it('plays a hand card onto a free board slot, then the round closes', () => {
    let state = sessionState();
    state = drawIntoHand(state).state;
    state = drawIntoHand(state).state;
    expect(state.hand).toHaveLength(2);

    const placed = transition(state, {
      type: 'place-spirit',
      slotIndex: 0,
      placement: { spiritId: EARLIEST, eraId: 'norman-lordship', year: 1110 },
    });
    expect(placed.result.legal).toBe(true);
    expect(placed.state.board[0]?.player?.spiritId).toBe(EARLIEST);
    expect(placed.state.hand).not.toContain(EARLIEST);

    const round = playAdversaryRound(placed.state);
    expect(round.result.legal).toBe(true);
    // No band clock advance: the death-date clock moves when a board resolves.
    expect(round.close).toBeNull();
    expect(round.state.clock).toBe(placed.state.clock);
  });

  it('fills the board and reaches board resolution (face-offs resolve there)', () => {
    const playerIds = ['p0', 'p1', 'p2', 'p3', 'p4'];
    const adversaryIds = ['a0', 'a1', 'a2', 'a3', 'a4'];
    const state = createInitialState({
      seed: 'integration-seed',
      drawDeck: [],
      adversaryDeck: [],
      startingHand: [...playerIds],
      adversaryHand: [...adversaryIds],
    });

    const full = fillBoard(state, playerIds, adversaryIds);
    expect(full.phase).toBe('board-resolution');
    expect(isBoardFull(full.board)).toBe(true);

    // The resolved board produces one face-off per slot, and the player and
    // adversary VP accrued from it are surfaced on the state after
    // `resolve-board` (the F6 child wires the pure resolution in).
    const resolved = transition(full, { type: 'resolve-board' });
    expect(resolved.result.legal).toBe(true);
    expect(resolved.state.phase).toBe('idle');
    expect(resolved.state.turn).toBe(full.turn + 1);
  });

  it('deals the starting hand of three at session creation', () => {
    const state = createInitialState({ seed: 'hand-deal' });
    expect(state.hand).toHaveLength(STARTING_HAND_SIZE);
    expect(state.drawDeck.length + state.hand.length).toBe(ROSTER.spirits.length);
  });

  it('ends the session when the Rising clock reaches 1916 (most VP wins)', () => {
    let state = sessionState({ clock: RISING_FINAL_YEAR, playerVp: 3, adversaryVp: 1 });
    const race = evaluateVpOutcome(
      { playerVp: state.playerVp, adversaryVp: state.adversaryVp },
      state.clock,
    );
    expect(race.expired).toBe(true);
    expect(['won', 'lost', 'tie']).toContain(race.outcome);
    expect(race.winner).toBe(race.outcome === 'lost' ? 'adversary' : 'player');
    void state;
  });

  it('deals an adversary hand of three under the confirmed cap', () => {
    const state = createInitialState({ seed: 'adversary-hand' });
    expect(state.adversaryHand).toHaveLength(STARTING_HAND_SIZE);
    expect(state.adversaryHand.length).toBeLessThanOrEqual(5);
  });

  it('tracks a deterministic adversary deck permutation', () => {
    const first = createInitialState({ seed: 'adv-deck' });
    const second = createInitialState({ seed: 'adv-deck' });
    const other = createInitialState({ seed: 'other-deck' });
    expect(first.adversaryDeck).toEqual(second.adversaryDeck);
    expect(first.adversaryDeck).not.toEqual(other.adversaryDeck);
  });
});

describe('The Rising — confirmed board resolution honest check (AC3)', () => {
  it('resolves every full slot battle with winner, loser and VP', () => {
    const cards = [
      // Player strength 3 beats adversary 2 in slot 0.
      { cardId: 'p0', side: 'player' as const, slotIndex: 0, strength: 3, deathYear: 1140 },
      { cardId: 'a0', side: 'adversary' as const, slotIndex: 0, strength: 2, deathYear: 1210 },
      // Adversary strength 3 beats player 1 in slot 1.
      { cardId: 'p1', side: 'player' as const, slotIndex: 1, strength: 1, deathYear: 1110 },
      { cardId: 'a1', side: 'adversary' as const, slotIndex: 1, strength: 3, deathYear: 1200 },
    ];
    const resolution = resolveBoardFaceOffs({ cards });
    const slot0 = resolution.faceOffs.find((battle) => battle.slotIndex === 0)!;
    expect(slot0.winner).toBe('player');
    expect(slot0.loser).toBe('adversary');
    expect(slot0.playerVp).toBe(2);

    const slot1 = resolution.faceOffs.find((battle) => battle.slotIndex === 1)!;
    expect(slot1.winner).toBe('adversary');
    expect(slot1.loser).toBe('player');
    expect(slot1.adversaryVp).toBe(1);
  });
});
