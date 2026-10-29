import { describe, expect, it } from 'vitest';
import { ADVERSARIES } from '../../src/TheRisingContent';
import {
  resolveBoardFaceOffs,
} from '../../src/TheRisingRules';
import {
  BOARD_SLOT_COUNT,
  HAND_CAP,
  RISING_FINAL_YEAR,
  STARTING_HAND_SIZE,
  createInitialState,
  isBoardFull,
  topOfStack,
  transition,
  type RisingState,
} from '../../src/TheRisingState';
import { evaluateConfirmedMatchOutcome, isConfirmedGameOver } from '../../src/TheRisingClock';
import {
  adversaryDecision,
  adversaryDraw,
  adversaryChoosePlacement,
  evaluateAdversaryPlacement,
  playAdversaryRound,
  type AdversaryRoundResult,
} from '../../src/TheRisingAdversary';

/**
 * A controlled adventure-session fixture: a fixed adversary deck order and no
 * player cards, so the adversary policy is the only moving part.
 */
function adversarySession(
  adversaryDeck: readonly string[],
  overrides: Partial<RisingState> & { adversaryHand?: readonly string[] } = {},
): RisingState {
  const { adversaryHand, ...stateOverrides } = overrides;
  return {
    ...createInitialState({
      seed: 'adversary-policy',
      drawDeck: [],
      startingHand: [],
      adversaryDeck,
      ...(adversaryHand !== undefined ? { adversaryHand } : {}),
    }),
    ...stateOverrides,
  };
}

describe('The Rising — adversary hand and cap (F8 AC1)', () => {
  it('deals a starting hand of three under the cap of five', () => {
    const state = createInitialState({ seed: 'adversary-hand-deal' });
    expect(state.adversaryHand).toHaveLength(STARTING_HAND_SIZE);
    expect(state.adversaryHand.length).toBeLessThanOrEqual(HAND_CAP);
    expect(state.adversaryDeck.length + state.adversaryHand.length).toBe(ADVERSARIES.length);
  });

  it('draws a card from its own seeded deck for free', () => {
    const state = adversarySession(['henry-ii', 'strongbow', 'robert-fitzstephen'], {
      adversaryHand: [],
    });
    const draw = adversaryDraw(state);
    expect(draw.result.legal).toBe(true);
    expect(draw.drawn).toBe('henry-ii');
    expect(draw.state.adversaryHand).toEqual(['henry-ii']);
    expect(draw.state.adversaryDeck).toEqual(['strongbow', 'robert-fitzstephen']);
  });

  it('refuses to draw at the cap of five even while the deck still holds cards', () => {
    const state = adversarySession(['robert-fitzstephen', 'diarmait-mac-murchada'], {
      adversaryHand: ['a0', 'a1', 'a2', 'a3', 'a4'],
    });
    const draw = adversaryDraw(state);
    expect(draw.result.legal).toBe(false);
    expect(draw.drawn).toBeNull();
    expect(draw.state).toBe(state);
    // The policy therefore chooses to place rather than draw.
    expect(adversaryDecision(state)).toBe('place');
  });

  it('refuses to draw from an empty deck', () => {
    const state = adversarySession([], { adversaryHand: ['henry-ii'] });
    const draw = adversaryDraw(state);
    expect(draw.result.legal).toBe(false);
    expect(draw.drawn).toBeNull();
  });
});

describe('The Rising — deterministic draw-or-play policy (F8 AC2)', () => {
  it('draws while the hand cannot fill every unfilled adversary slot', () => {
    // Five slots to fill, a hand of two and a deck of three: draw.
    const state = adversarySession(
      ['a-card', 'b-card', 'c-card', 'd-card', 'e-card'],
      { adversaryHand: ['a-card', 'b-card'] },
    );
    expect(state.adversaryDeck).toEqual(['c-card', 'd-card', 'e-card']);
    expect(adversaryDecision(state)).toBe('draw');

    // A hand at the cap cannot draw any further: place.
    const enough = adversarySession(
      ['a-card', 'b-card', 'c-card', 'd-card', 'e-card'],
      { adversaryHand: ['a-card', 'b-card', 'c-card', 'd-card', 'e-card'] },
    );
    expect(adversaryDecision(enough)).toBe('place');
  });

  it('places when the deck is empty even if the hand is short', () => {
    const state = adversarySession([], { adversaryHand: ['henry-ii'] });
    expect(adversaryDecision(state)).toBe('place');
  });

  it('places the strongest hand card into the lowest free slot', () => {
    // henry-ii (3) beats strongbow (2); both are in hand, slot 0 is free.
    const state = adversarySession([], {
      adversaryHand: ['strongbow', 'henry-ii'],
    });
    const choice = adversaryChoosePlacement(state);
    expect(choice).toEqual({ adversaryId: 'henry-ii', slotIndex: 0 });
  });

  it('skips occupied slots and fills the lowest free one', () => {
    const base = adversarySession([], { adversaryHand: ['strongbow', 'henry-ii'] });
    const occupied = {
      ...base,
      board: base.board.map((slot, index) =>
        index === 0 && slot.adversary.length === 0
          ? { ...slot, adversary: [{ adversaryId: 'robert-fitzstephen', eraId: 'era' }] }
          : slot,
      ),
    };
    const choice = adversaryChoosePlacement(occupied);
    expect(choice?.slotIndex).toBe(1);
  });

  it('is deterministic under the same seed across a whole match', () => {
    const runMatch = (seed: string) => {
      let state = createInitialState({ seed });
      const actions: string[] = [];
      while (!isConfirmedGameOver(state.clock, state.drawDeck.length, state.adversaryDeck.length)) {
        const round: AdversaryRoundResult = playAdversaryRound(state);
        if (!round.result.legal) break;
        actions.push(
          round.decision === 'draw'
            ? `draw:${round.draw?.drawn}`
            : `place:${round.play.adversaryId ?? ''}@${round.play.slotIndex ?? -1}`,
        );
        state = round.state;
      }
      return { actions, state };
    };

    const first = runMatch('adversary-policy-seed');
    const second = runMatch('adversary-policy-seed');
    expect(first.actions.length).toBeGreaterThan(0);
    expect(first.actions).toEqual(second.actions);
    expect(first.state).toEqual(second.state);
  });
});

describe('The Rising — end-of-board face-offs and adversary win (F8 AC3)', () => {
  it('fills the adversary side and resolves end-of-board face-offs in the adversary’s favour', () => {
    const playerIds = ['p0', 'p1', 'p2', 'p3', 'p4'];
    const adversaryIds = ['a0', 'a1', 'a2', 'a3', 'a4'];
    let state = createInitialState({
      seed: 'adversary-board',
      drawDeck: [],
      adversaryDeck: [],
      startingHand: playerIds,
      adversaryHand: adversaryIds,
    });
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      state = transition(state, {
        type: 'place-spirit',
        slotIndex: slot,
        placement: { spiritId: playerIds[slot], eraId: 'era', year: 1100 + slot },
      }).state;
      state = transition(state, {
        type: 'adversary-play',
        slotIndex: slot,
        placement: { adversaryId: adversaryIds[slot], eraId: 'era' },
      }).state;
    }
    expect(state.phase).toBe('board-resolution');
    expect(isBoardFull(state.board)).toBe(true);

    // Every adversary card (strength 3) beats the player card (strength 1):
    // the pure end-of-board resolution awards the adversary every slot and
    // scores the loser's strength, making an adversary match victory reachable.
    const resolution = resolveBoardFaceOffs({
      cards: state.board.flatMap((_slot, index) => {
        const player = topOfStack(state.board, index, 'player');
        const adversary = topOfStack(state.board, index, 'adversary');
        if (player === null || adversary === null) {
          return [];
        }
        return [{
          cardId: player.spiritId,
          side: 'player' as const,
          slotIndex: index,
          stackIndex: 0,
          strength: 1,
          deathYear: 1100 + index,
        }, {
          cardId: adversary.adversaryId,
          side: 'adversary' as const,
          slotIndex: index,
          stackIndex: 0,
          strength: 3,
          deathYear: 1200 + index,
        }];
      }),
    });
    expect(resolution.faceOffs).toHaveLength(BOARD_SLOT_COUNT);
    expect(resolution.faceOffs.every((battle) => battle.winner === 'adversary')).toBe(true);
    // Each won slot scores the loser's strength (1), so the adversary accrues 5.
    expect(resolution.adversaryVpGained).toBe(BOARD_SLOT_COUNT);
    expect(evaluateConfirmedMatchOutcome(0, resolution.adversaryVpGained).winner).toBe('adversary');
  });

  it('makes an adversary match victory reachable (most VP wins, tie = player)', () => {
    // Adversary leads 7–2 when the clock expires: the adversary wins.
    const outcome = evaluateConfirmedMatchOutcome(2, 7);
    expect(outcome.winner).toBe('adversary');
    expect(outcome.tie).toBe(false);

    // A tie is a player win.
    expect(evaluateConfirmedMatchOutcome(3, 3).winner).toBe('player');

    // The clock expiring at 1916 is a game-over condition.
    expect(isConfirmedGameOver(RISING_FINAL_YEAR, 5, 5)).toBe(true);
  });

  it('never awards own-play VP (the ADVERSARY_TURN_VP_PER_STRENGTH rule is retired)', () => {
    const state = adversarySession([], {
      adversaryHand: ['henry-ii', 'strongbow', 'a2', 'a3', 'a4'],
    });
    const round = playAdversaryRound(state);
    expect(round.decision).toBe('place');
    expect(round.result.legal).toBe(true);
    expect(round.play.adversaryVpGained).toBe(0);
    // VP comes only from won slots, never from merely playing.
    expect(round.state.adversaryVp).toBe(0);
  });
});

describe('The Rising — whole adversary rounds (F8 AC5)', () => {
  it('draws a card on the turn instead of placing when the policy says so', () => {
    // Hand of one, five slots to fill, deck of two: the first round draws.
    const state = adversarySession(
      ['a-card', 'c-card', 'd-card'],
      { adversaryHand: ['a-card'] },
    );
    const round = playAdversaryRound(state);
    expect(round.decision).toBe('draw');
    expect(round.draw?.drawn).toBe('c-card');
    expect(round.state.adversaryHand).toEqual(['a-card', 'c-card']);
    expect(round.play.adversaryId).toBeNull();
    expect(round.close).toBeNull();
  });

  it('places the strongest hand card when the hand can fill the board', () => {
    // Hand of five already fills the five slots: the round places immediately.
    const state = adversarySession([], {
      adversaryHand: ['strongbow', 'henry-ii', 'a2', 'a3', 'a4'],
    });
    const round = playAdversaryRound(state);
    expect(round.decision).toBe('place');
    expect(round.play.adversaryId).toBe('henry-ii');
    expect(round.play.slotIndex).toBe(0);
    // The placement never scores on its own; the clock stays put until the
    // board resolves (confirmed loop: no on-play face-off, no band advance).
    expect(round.play.faceOff).toBeNull();
    expect(round.close).toBeNull();
    expect(round.state.clock).toBe(state.clock);
  });

  it('rejects a round when the adversary has no cards left at all', () => {
    const state = adversarySession([], { adversaryHand: [] });
    const round = playAdversaryRound(state);
    expect(round.result.legal).toBe(false);
    expect(round.state).toBe(state);
  });
});

// ── Coexistence gate in the placement policy ────────────────
//
// Parent RISE-0MVLFQGU7002K8KY: the adversary may only contest a slot when the
// two figures could have been alive at the same time, so its win evaluation
// exposes `coexisting` and the policy never selects an impossible contest.

describe('The Rising — adversary coexistence policy', () => {
  /** A session with a chosen adversary hand and a player card already placed. */
  function contestedSession(
    hand: readonly string[],
    spiritId: string,
    slotIndex: number,
  ): RisingState {
    const base = adversarySession([], { adversaryHand: hand });
    return {
      ...base,
      board: base.board.map((slot, index) =>
        index === slotIndex
          ? { ...slot, player: [{ spiritId, eraId: 'era', year: 1200 }] }
          : slot,
      ),
    };
  }

  it('reports a non-coexisting contested slot as not coexisting and not winnable', () => {
    // Henry II (strength 3, d. 1189) against Asenath Nicholson (1792–1855).
    const state = contestedSession(['henry-ii'], 'asenath-nicholson', 0);
    const evaluation = evaluateAdversaryPlacement(state, 0, 'henry-ii');
    expect(evaluation?.coexisting).toBe(false);
    expect(evaluation?.winning).toBe(false);
    expect(evaluation?.losing).toBe(false);
  });

  it('reports a coexisting contested slot as winnable when the total is greater', () => {
    // Henry II (3) against Aoife Mac Murrough (1); their adult windows overlap.
    const state = contestedSession(['henry-ii'], 'aoife-mac-murrough', 0);
    const evaluation = evaluateAdversaryPlacement(state, 0, 'henry-ii');
    expect(evaluation?.coexisting).toBe(true);
    expect(evaluation?.winning).toBe(true);
  });

  it('treats an uncontested slot as coexisting (nothing to contest)', () => {
    const state = adversarySession([], { adversaryHand: ['henry-ii'] });
    const evaluation = evaluateAdversaryPlacement(state, 0, 'henry-ii');
    expect(evaluation?.coexisting).toBe(true);
    expect(evaluation?.winning).toBe(false);
  });

  it('never selects a non-coexisting contested slot when an uncontested slot exists', () => {
    // Slot 4 holds a figure Henry II could never have met; slot 0 is free. The
    // non-coexisting occupant sits to the right of the free slot so Henry II
    // (d. 1189) stays ordered-legal on the shared timeline
    // (RISE-0MVNZXRMZ001EZTC): a later-dated adversary slot to its left would
    // leave it with no legal slot at all.
    const state = contestedSession(['henry-ii'], 'asenath-nicholson', 4);
    const choice = adversaryChoosePlacement(state);
    expect(choice).toEqual({ adversaryId: 'henry-ii', slotIndex: 0 });
  });

  it('does not let a stronger placement win a slot the two figures could never have shared', () => {
    // Henry II (strength 3) would out-total Asenath Nicholson (strength 1), but
    // their adult windows (1151–1189 and 1810–1855) never overlap, so the slot
    // is not contestable: the strength advantage is irrelevant and the gate —
    // not the totals — decides it. The non-coexisting occupant sits at slot 4
    // (right of the free slots) so the adversary still has an ordered-legal
    // placement on the shared timeline (RISE-0MVNZXRMZ001EZTC).
    const state = contestedSession(['henry-ii'], 'asenath-nicholson', 4);
    const evaluation = evaluateAdversaryPlacement(state, 4, 'henry-ii')!;
    expect(evaluation.adversaryTotal).toBeGreaterThan(evaluation.playerTotal!);
    expect(evaluation).toMatchObject({ coexisting: false, winning: false, losing: false });

    // The deck is empty, so the policy must place — but never into that slot.
    expect(adversaryDecision(state)).toBe('place');
    expect(adversaryChoosePlacement(state)?.slotIndex).not.toBe(4);
    expect(playAdversaryRound(state).play.slotIndex).not.toBe(4);
  });
});

describe('The Rising — the adversary policy is renderer-free (AC5)', () => {
  it('evaluates and chooses a placement without a DOM', () => {
    // The policy is pure: it reads the state and the shipped content only, so it
    // answers in a DOM-free environment (the unit project) with no renderer
    // involvement (RISE-0MVLKAMKJ0014Y8R AC5).
    expect(typeof document).toBe('undefined');
    expect(typeof window).toBe('undefined');

    const base = adversarySession([], { adversaryHand: ['henry-ii'] });
    const state: RisingState = {
      ...base,
      board: base.board.map((slot, index) =>
        index === 0
          ? { ...slot, player: [{ spiritId: 'aoife-mac-murrough', eraId: 'era', year: 1145 }] }
          : slot,
      ),
    };

    expect(evaluateAdversaryPlacement(state, 0, 'henry-ii')?.winning).toBe(true);
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'henry-ii',
      slotIndex: 0,
    });
  });
});
