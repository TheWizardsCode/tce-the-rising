import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ADVERSARIES, SPIRITS, deathYear } from '../../src/TheRisingContent';
import {
  resetDrawAndPlayOverride,
  setDrawAndPlayOverride,
} from '../../src/TheRisingDrawAndPlay';
import { canPlaceInOrder, evaluateConfirmedMatchOutcome, stateBoardToLoopBoard } from '../../src/TheRisingRules';
import {
  STUCK_WALL_CARDS,
  STUCK_WALL_DECK,
  buildIntactWallState,
  buildLaterTurnWallState,
} from './adversaryRetireFixtures';
import {
  HAND_CAP,
  STARTING_HAND_SIZE,
  createInitialState,
  transition,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import {
  RETAKE_ADVANTAGE_THRESHOLD,
  RETAKE_HORIZON_DRAWS,
  adversaryDecision,
  adversaryDraw,
  adversaryChoosePlacement,
  adversaryChooseRetire,
  evaluateAdversaryPlacement,
  evaluateAdversaryPlay,
  evaluateSlotRetakeExpectation,
  hasLegalOrderedAdversaryPlacement,
  isPlayGateLegal,
  playAdversaryRound,
  orderAdversaryPlay,
  type AdversaryRoundResult,
} from '../../src/TheRisingAdversary';

// The legacy one-action ladder assertions in this file are the flag-off
// behaviour; pin the legacy turn so they keep testing it, while the
// draw-and-play describe at the end re-enables the flag for its own specs
// (RISE-0MX1TETZA009I0AG).
beforeAll(() => setDrawAndPlayOverride(false));
afterAll(() => resetDrawAndPlayOverride());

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
    // Figures-only deck-size pin (composition is covered by
    // TheRisingMomentDeckWiring, RISE-0MWR1A414003RSF3).
    const state = createInitialState({ seed: 'adversary-hand-deal', adversaryMoments: [] });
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
  it('draws while a legal draw exists and no winning play forces a placement (draw-while-legal restored)', () => {
    // Five slots to fill, a hand of two and a deck of three. The draw-while-legal
    // precedence is restored (RISE-0MWO54MO6002FTJP): a legal draw outranks a
    // fallback placement, so the adversary draws to build its hand instead of
    // committing a card it could still play later.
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

  it('draws only when no legal placement exists (the draw rung is a fallback)', () => {
    // An empty hand has no card to place, so the draw rung survives as the
    // fallback: the deck is non-empty and the hand is below the cap.
    const state = adversarySession(['a-card', 'c-card'], { adversaryHand: [] });
    expect(adversaryDecision(state)).toBe('draw');
  });

  it('places when the deck is empty even if the hand is short', () => {
    const state = adversarySession([], { adversaryHand: ['henry-ii'] });
    expect(adversaryDecision(state)).toBe('place');
  });

  it('chooses the reply-aware placement rather than exposing the strongest card', () => {
    // strongbow (2) beats henry-ii (1 since the balance pass,
    // RISE-0MVPZ33MJ002CRJC); both are in hand. The reply-aware search
    // (RISE-0MWO54MAC008SIJ7 AC1) no longer plays the strongest card into the
    // lowest free slot: it prices the player's best reply and holds strongbow
    // back, playing henry-ii first.
    const state = adversarySession([], {
      adversaryHand: ['strongbow', 'henry-ii'],
    });
    const choice = adversaryChoosePlacement(state);
    expect(choice).toEqual({ adversaryId: 'henry-ii', slotIndex: 1 });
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
      while (!state.gameOver && actions.length < 200) {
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

describe('The Rising — face-off resolution and adversary win (F8 AC3)', () => {
  it('makes an adversary match victory reachable (most VP wins, tie = player)', () => {
    // Adversary leads 7–2 at the final tally: the adversary wins.
    const outcome = evaluateConfirmedMatchOutcome(2, 7);
    expect(outcome.winner).toBe('adversary');
    expect(outcome.tie).toBe(false);

    // A **level VP standing** is still a player win. This is the match-level
    // outcome rule (decision D2), deliberately distinct from a drawn **duel**:
    // the face-off tie rule (decision D4, RISE-0MVRMIF0T008A72W) destroys both
    // cards and scores nothing, while the end-of-match VP race is unchanged.
    expect(evaluateConfirmedMatchOutcome(3, 3).winner).toBe('player');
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
  it('draws while a legal draw exists (draw-while-legal restored)', () => {
    // Hand of one, five slots to fill, deck of two: the draw-while-legal
    // precedence is restored (RISE-0MWO54MO6002FTJP), so the round draws to
    // grow the hand instead of placing the lone card first.
    const state = adversarySession(
      ['a-card', 'c-card', 'd-card'],
      { adversaryHand: ['a-card'] },
    );
    const round = playAdversaryRound(state);
    expect(round.decision).toBe('draw');
    expect(round.draw).not.toBeNull();
    expect(round.play.adversaryId).toBeNull();
    expect(round.play.slotIndex).toBeNull();
  });

  it('chooses the reply-aware placement when the hand can fill the board', () => {
    // Hand of five already fills the five slots: the round places immediately.
    const state = adversarySession([], {
      adversaryHand: ['strongbow', 'henry-ii', 'a2', 'a3', 'a4'],
    });
    const round = playAdversaryRound(state);
    expect(round.decision).toBe('place');
    // The reply-aware search holds the strongest card back from the player's
    // reply and plays henry-ii first (RISE-0MWO54MAC008SIJ7 AC1), instead of
    // the retired strongest-into-lowest-slot fallback.
    expect(round.play.adversaryId).toBe('henry-ii');
    expect(round.play.slotIndex).toBe(1);
    // The placement never scores on its own; scores are settled by the
    // immediate face-off the placement forms (confirmed loop: no on-play
    // face-off for an uncontested play, no band advance).
    expect(round.play.faceOff).toBeNull();
  });

  it('rejects a round when the adversary has no cards left at all', () => {
    const state = adversarySession([], { adversaryHand: [] });
    const round = playAdversaryRound(state);
    expect(round.result.legal).toBe(false);
    expect(round.state).toBe(state);
  });
});

describe('The Rising — adversary retire turn (RISE-0MWKLL48T000UUOO)', () => {
  /** The wedged board: own uncontested stacks at both ends block every opening. */
  function wedgedBoard(): RisingState['board'] {
    const base = createInitialState({
      seed: 'adversary-retire',
      drawDeck: [],
      startingHand: [],
    }).board;
    return base.map((slot, index) => {
      if (index === 0) {
        return { ...slot, adversary: [{ adversaryId: 'gerald-fitzgerald-desmond', eraId: 'test-era' }] };
      }
      if (index === 4) {
        return { ...slot, adversary: [{ adversaryId: 'richard-ii', eraId: 'test-era' }] };
      }
      return slot;
    });
  }

  it('retires the unblocking own stack as the round’s single action', () => {
    // Hand at the cap (no draw) with no legal ordered placement: retiring the
    // front stack lets King John (d. 1216) open slot 0, so the round retires it.
    // The retire **advantage gate** (RISE-0MX0IGODG009WP74) is pinned off here
    // (`retireAdvantageThreshold: 0`) so this mechanics test isolates the retire
    // turn action; the gate’s policy is covered by the retire-advantage suite.
    const gateOff = { retireAdvantageThreshold: 0 };
    const state = adversarySession([], {
      board: wedgedBoard(),
      adversaryHand: [
        'king-john',
        'strongbow',
        'william-marshal',
        'robert-walpole',
        'charles-cornwallis',
      ],
    });
    expect(adversaryChooseRetire(state, gateOff)).toEqual({ slotIndex: 0 });
    expect(adversaryDecision(state, gateOff)).toBe('retire');

    const round = playAdversaryRound(state, gateOff);
    expect(round.result.legal).toBe(true);
    expect(round.decision).toBe('retire');
    expect(round.retire).not.toBeNull();
    expect(round.retire?.slotIndex).toBe(0);
    expect(round.retire?.retired).toEqual(['gerald-fitzgerald-desmond']);
    expect(round.draw).toBeNull();
    expect(round.discard).toBeNull();
    expect(round.play.adversaryId).toBeNull();
    expect(round.state.phase).toBe('discard');
    expect(round.state.adversaryDiscard).toEqual(['gerald-fitzgerald-desmond']);
  });

  it('leaves the retire field empty on draw, place and discard rounds', () => {
    const drawRound = playAdversaryRound(
      adversarySession(['henry-ii'], { adversaryHand: [] }),
    );
    expect(drawRound.decision).toBe('draw');
    expect(drawRound.retire).toBeNull();

    const placeRound = playAdversaryRound(
      adversarySession([], {
        adversaryHand: ['strongbow', 'henry-ii', 'a2', 'a3', 'a4'],
      }),
    );
    expect(placeRound.decision).toBe('place');
    expect(placeRound.retire).toBeNull();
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
    // King John (3) against Aoife Mac Murrough (1); their adult windows
    // overlap. (Henry II used to play this role until the balance pass,
    // RISE-0MVPZ33MJ002CRJC, cut him to strength 1 — a 1–1 tie is a player win.)
    const state = contestedSession(['king-john'], 'aoife-mac-murrough', 0);
    const evaluation = evaluateAdversaryPlacement(state, 0, 'king-john');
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
    // King John (strength 3) would out-total Maud Gonne (strength 2), but their
    // adult windows (1166–1216 and 1866–1953) never overlap, so the slot is not
    // contestable: the strength advantage is irrelevant and the gate — not the
    // totals — decides it. (The pair used to be Henry II vs Asenath Nicholson;
    // the balance pass, RISE-0MVPZ33MJ002CRJC, moved both their strengths, so
    // the spec names a pair that still has the strength gap it needs.) The
    // non-coexisting occupant sits at slot 4 (right of the free slots) so the
    // adversary still has an ordered-legal placement on the shared timeline
    // (RISE-0MVNZXRMZ001EZTC).
    const state = contestedSession(['king-john'], 'maud-gonne', 4);
    const evaluation = evaluateAdversaryPlacement(state, 4, 'king-john')!;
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

    const base = adversarySession([], { adversaryHand: ['king-john'] });
    const state: RisingState = {
      ...base,
      board: base.board.map((slot, index) =>
        index === 0
          ? { ...slot, player: [{ spiritId: 'aoife-mac-murrough', eraId: 'era', year: 1145 }] }
          : slot,
      ),
    };

    // King John (3) beats Aoife (1) and coexists with her; henry-ii no longer
    // supplies a win at strength 1 (balance pass, RISE-0MVPZ33MJ002CRJC).
    expect(evaluateAdversaryPlacement(state, 0, 'king-john')?.winning).toBe(true);
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'king-john',
      slotIndex: 0,
    });
  });
});

// ── Batch plays and no-op suppression (card-stacking epic) ──
//
// The policy may lay several hand cards together into one slot as the turn's
// single action (RISE-0MVOHRK1Z008MEN2, parent AC4). It stacks only when
// stacking changes the outcome: a batch that adds cards to an already-winning,
// already-uncontested or already-losing slot never outranks the smaller play.

describe('The Rising — the adversary plays batches only when they change the outcome', () => {
  /** A board with an optional player and adversary card at slot 0. */
  function slotZeroBoard(player?: string, adversary?: readonly string[]): RisingState {
    const base = adversarySession([], {});
    return {
      ...base,
      board: base.board.map((slot, index) =>
        index === 0
          ? {
              player: player
                ? [{ spiritId: player, eraId: 'era', year: 1100 }]
                : [],
              adversary: (adversary ?? []).map((adversaryId) => ({
                adversaryId,
                eraId: 'era',
              })),
            }
          : slot,
      ),
    };
  }

  it('applies a multi-card play as one action, and the retuned policy never opts into a contest stack', () => {
    // Ruaidrí (strength 3) holds slot 0. Strongbow (2) and William Marshal (2)
    // each lose 2–3, but together they are a contemporary stack that wins 4–3.
    // The rules still accept that play as one action; the **policy** no longer
    // chooses it (RISE-0MVUWCAMF006KGWH): stacking into a face-off took the
    // committed 250-seed sweep to a 0.308 win rate, so the AI now brings one
    // champion per duel and keeps a multi-card play for its own position.
    // A strength-3 spirit holds the slot (Ruaidrí used to; the balance pass,
    // RISE-0MVPZ33MJ002CRJC, cut him to 1, which would flip every relation
    // below).
    const base = slotZeroBoard('richard-de-clare-strongbow');
    const state: RisingState = {
      ...adversarySession([], { adversaryHand: ['strongbow', 'william-marshal'] }),
      board: base.board,
    };

    expect(evaluateAdversaryPlay(state, 0, ['strongbow'])?.winning).toBe(false);
    expect(evaluateAdversaryPlay(state, 0, ['william-marshal'])?.winning).toBe(false);
    expect(evaluateAdversaryPlay(state, 0, ['strongbow', 'william-marshal'])).toMatchObject({
      adversaryTotal: 4,
      playerTotal: 3,
      winning: true,
      losing: false,
    });

    // The policy refuses the winning stack: a one-card play (no `adversaryIds`)
    // somewhere else — the empty, ordered-legal slot.
    expect(adversaryDecision(state)).toBe('place');
    const choice = adversaryChoosePlacement(state);
    expect(choice?.adversaryIds).toBeUndefined();
    expect(choice?.slotIndex).not.toBe(0);

    // The rules still apply a multi-card play atomically as the turn's single
    // action: the whole batch leaves the hand and the stack is the ordered play.
    const played = transition(state, {
      type: 'adversary-play',
      placements: ['strongbow', 'william-marshal'].map((adversaryId) => ({
        slotIndex: 0,
        placement: { adversaryId, eraId: 'era' },
      })),
    });
    expect(played.result.legal).toBe(true);
    expect(played.state.adversaryHand).toEqual([]);
    expect(played.state.turn).toBe(state.turn + 1);
    expect(
      played.state.board[0]?.adversary.map((member) => member.adversaryId),
    ).toEqual(orderAdversaryPlay(['strongbow', 'william-marshal']));
  });

  it('does not stack when one card already wins the slot (the batch is a no-op)', () => {
    // Aoife (strength 1) is beaten by either card alone, so the two-card stack
    // could not change the outcome — the policy plays the single best card
    // (William Marshal, whose later death year denies an earlier-dated card).
    const base = slotZeroBoard('aoife-mac-murrough');
    const state: RisingState = {
      ...adversarySession([], { adversaryHand: ['strongbow', 'william-marshal'] }),
      board: base.board,
    };

    expect(evaluateAdversaryPlay(state, 0, ['strongbow'])?.winning).toBe(true);
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'william-marshal',
      slotIndex: 0,
    });
    const round = playAdversaryRound(state);
    expect(round.play.adversaryIds).toBeUndefined();
    expect(round.state.board[0]?.adversary.map((member) => member.adversaryId)).toEqual([
      'william-marshal',
    ]);
  });

  it('extends its own losing stack with one card when that flips the slot to a win', () => {
    // The adversary already holds Strongbow (2) in slot 0 against Ruaidrí (3):
    // the stack loses. Adding William Marshal (2) makes it 4–3 — the single
    // card changes the outcome, so it is stacked onto the own stack.
    const base = slotZeroBoard('ruaidri-ua-conchobair', ['strongbow']);
    const state: RisingState = {
      ...adversarySession([], { adversaryHand: ['william-marshal'] }),
      board: base.board,
    };

    expect(evaluateAdversaryPlacement(state, 0, 'william-marshal')?.losing).toBe(false);
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'william-marshal',
      slotIndex: 0,
    });
    const round = playAdversaryRound(state);
    expect(round.result.legal).toBe(true);
    expect(
      round.state.board[0]?.adversary.map((member) => member.adversaryId),
    ).toEqual(['strongbow', 'william-marshal']);
  });

  it('does not extend an already-winning own stack — it advances the board instead', () => {
    // Strongbow + William Marshal already win slot 4 (4 vs Ruaidrí's 3). Henry
    // II could join them (the stack would still win), so the extension changes
    // no outcome: the policy claims an **empty** ordered-legal slot (left of the
    // stack's d. 1219 representative and of Ruaidrí's d. 1198) instead of
    // stacking for nothing.
    const base = adversarySession([], {});
    const state: RisingState = {
      ...adversarySession([], { adversaryHand: ['henry-ii'] }),
      board: base.board.map((slot, index) =>
        index === 4
          ? {
              player: [{ spiritId: 'ruaidri-ua-conchobair', eraId: 'era', year: 1100 }],
              adversary: [
                { adversaryId: 'strongbow', eraId: 'era' },
                { adversaryId: 'william-marshal', eraId: 'era' },
              ],
            }
          : slot,
      ),
    };

    expect(evaluateAdversaryPlay(state, 4, ['henry-ii'])?.winning).toBe(true);
    const choice = adversaryChoosePlacement(state);
    expect(choice).not.toBeNull();
    expect(choice?.slotIndex).not.toBe(4);
    expect(choice?.adversaryIds).toBeUndefined();
    // The winning own stack keeps its shape: the card went elsewhere.
    const round = playAdversaryRound(state);
    expect(
      round.state.board[4]?.adversary.map((member) => member.adversaryId),
    ).toEqual(['strongbow', 'william-marshal']);
  });
});

// ── A stuck adversary stops dismantling its own wall ────────
//
// RISE-0MX0NW0610026A4Q (parent AC1, RISE-0MX0IGODG009WP74). The producer saw
// the adversary retire its card from slot 3 and then, with slot 3 still empty,
// retire slot 4 — dismantling its own timeline wall one stuck turn at a time.
// The handed fixture (`adversaryRetireFixtures`) pins that board, hand and deck
// composition exactly; these specs assert the **corrected** policy. The
// slot-4 refusal was written first as `it.fails` against the shipped chooser
// (repo test-first convention, RISE-0MV5QQZDD00112QN) and is now a live `it` —
// the advantage gate (RISE-0MX0NW2GL000PRW1) makes it pass.

describe('The Rising — a stuck adversary stops dismantling its own wall (RISE-0MX0NW0610026A4Q)', () => {
  it('retires slot 3 on the first turn, because a hand card can retake it (the legitimate retire)', () => {
    const intact = buildIntactWallState();
    // The refill card (d. 1878) fits the freed slot-3 window [1803, 1878], so
    // this retire has a clear advantage: the freed slot can be refilled from
    // the hand. The corrected policy keeps it (the estimate reports 1), which is
    // the “where the fixture reaches it” caveat in the parent AC1.
    expect(adversaryChooseRetire(intact)).toEqual({ slotIndex: 3 });
  });

  it('builds the later turn with slot 3 empty, slot 4 held and no gate-legal placement', () => {
    const later = buildLaterTurnWallState();
    expect(later.board[3]?.adversary).toEqual([]);
    expect(later.board[4]?.adversary.map((member) => member.adversaryId)).toEqual([
      STUCK_WALL_CARDS.slot4Wall,
    ]);
    // The shipped chooser’s reachability guard: with no useful play the retire
    // rung owns the turn, so the choice below is genuinely the retire decision.
    expect(hasLegalOrderedAdversaryPlacement(later)).toBe(false);
  });

  it('closes the freed windows to the remaining deck composition', () => {
    // The left neighbour (robert-emmet, d. 1803) sets the lower bound of every
    // freed-slot window; every remaining deck card died before it, so no draw
    // can ever refill slot 3 or slot 4. This is the “no clear advantage” premise
    // the estimate slice (RISE-0MX0NW1EV003E0L7) reports as 0.
    const leftNeighbour = SPIRITS.find(
      (spirit) => spirit.id === STUCK_WALL_CARDS.leftNeighbour,
    );
    expect(leftNeighbour).toBeDefined();
    const leftYear = deathYear(leftNeighbour!);
    expect(leftYear).toBe(1803);
    expect(STUCK_WALL_DECK.length).toBeGreaterThan(0);
    for (const adversaryId of STUCK_WALL_DECK) {
      const card = ADVERSARIES.find((adversary) => adversary.id === adversaryId);
      expect(card, `${adversaryId} must be a shipped adversary`).toBeDefined();
      expect(deathYear(card!)).toBeLessThan(leftYear);
    }
  });

  // The advantage gate (RISE-0MX0NW2GL000PRW1) lands: the shipped chooser’s
  // `{ slotIndex: 4 }` is now refused because the freed slot cannot be refilled.
  it('refuses the slot-4 retire while slot 3 is still empty (parent AC1)', () => {
    const later = buildLaterTurnWallState();
    // Shipped chooser before the gate: `{ slotIndex: 4 }` — the second
    // self-defeating retire. Corrected policy: `null`, falling through to the
    // discard rung instead of giving up a wall card that cannot be replaced.
    expect(adversaryChooseRetire(later)).toBeNull();
  });
});

// ── The deterministic retake estimate for a freed slot ──────
//
// RISE-0MX0NW1EV003E0L7 (parent AC2, RISE-0MX0IGODG009WP74). A retire is only
// worth taking when the freed slot is likely to be refilled, so this pure
// estimate answers "would a card I can still play fit there?". Everything is
// read from the shared ordering gate and the shared deck model, so the estimate
// cannot drift from the rules; the gate that consumes it lands in
// RISE-0MX0NW2GL000PRW1.

describe('The Rising — the deterministic retake estimate for a freed slot (RISE-0MX0NW1EV003E0L7)', () => {
  const emptyBoard = (): BoardSlot[] =>
    Array.from({ length: 5 }, () => ({ player: [], adversary: [] }));

  function ownAt(board: BoardSlot[], slot: number, adversaryId: string): void {
    board[slot] = { player: [], adversary: [{ adversaryId, eraId: 'fixture-era' }] };
  }

  function playerAt(board: BoardSlot[], slot: number, spiritId: string): void {
    board[slot] = {
      player: [{ spiritId, eraId: 'fixture-era', year: 0 }],
      adversary: [],
    };
  }

  function retakeState(input: {
    board?: BoardSlot[];
    deck: readonly string[];
    hand?: readonly string[];
  }): RisingState {
    const base = createInitialState({
      seed: 'retake-estimate',
      drawDeck: [],
      startingHand: [],
      adversaryDeck: input.deck,
      adversaryHand: input.hand ?? [],
    });
    // `createInitialState` slices the hand off the deck's front, so pin the
    // remaining deck explicitly: the fixture's composition is the estimate's
    // input, never the state builder's guess.
    return {
      ...base,
      adversaryDeck: [...input.deck],
      ...(input.board ? { board: input.board } : {}),
    };
  }

  it('reports 0 for a permanently closed window (no draw can ever fit)', () => {
    // Own lord-john-russell (d. 1878) left of slot 2 and the player's
    // robert-emmet (d. 1803) right of it force the window [1878, 1803]: no card
    // satisfies both neighbours, so no draw can ever retake the slot.
    const board = emptyBoard();
    ownAt(board, 1, 'lord-john-russell');
    playerAt(board, 3, 'robert-emmet');
    const state = retakeState({ board, deck: ['henry-ii', 'king-john'] });

    const expectation = evaluateSlotRetakeExpectation(state, 2);

    expect(expectation.windowStartYear).toBe(1878);
    expect(expectation.windowEndYear).toBe(1803);
    expect(expectation.fittingDeckCards).toBe(0);
    expect(expectation.estimate).toBe(0);
  });

  it('reports 1 for a wide-open window holding the whole remaining deck', () => {
    // The player's robert-emmet (d. 1803) left and own matthew-nathan (d. 1916)
    // right: every remaining deck card sits inside [1803, 1916].
    const board = emptyBoard();
    playerAt(board, 1, 'robert-emmet');
    ownAt(board, 4, 'matthew-nathan');
    const deck = ['earl-clarendon-4th', 'lord-john-russell', 'archbishop-cullen'];
    const state = retakeState({ board, deck });

    const expectation = evaluateSlotRetakeExpectation(state, 2);

    expect(expectation.windowStartYear).toBe(1803);
    expect(expectation.windowEndYear).toBe(1916);
    expect(expectation.fittingDeckCards).toBe(deck.length);
    expect(expectation.remainingDeck).toBe(deck.length);
    expect(expectation.drawsConsidered).toBe(Math.min(RETAKE_HORIZON_DRAWS, deck.length));
    expect(expectation.estimate).toBe(1);
  });

  it('reports 0 when the remaining deck is empty', () => {
    const board = emptyBoard();
    ownAt(board, 1, 'lord-john-russell');
    const state = retakeState({ board, deck: [] });

    const expectation = evaluateSlotRetakeExpectation(state, 2);

    expect(expectation.remainingDeck).toBe(0);
    expect(expectation.drawsConsidered).toBe(0);
    expect(expectation.fittingDeckCards).toBe(0);
    expect(expectation.estimate).toBe(0);
  });

  it('reports 1 when the hand already holds a card placeable into the slot as it stands', () => {
    // The intact stuck-wall fixture: the hand's archbishop-cullen (adult window
    // 1823–1878) coexists with the slot-3 stack (earl-clarendon-4th, adult
    // window 1820–1870), so the refill is certain and no luck is needed.
    const expectation = evaluateSlotRetakeExpectation(buildIntactWallState(), 3);

    expect(expectation.heldFitting).toBe(true);
    expect(expectation.estimate).toBe(1);
  });

  it('reports 0 when the only fitting hand card becomes placeable only because the wall is retired', () => {
    // The later-turn fixture: matthew-nathan (adult window 1882–1916) does not
    // coexist with lord-john-russell (adult window 1812–1878), so the hand
    // cannot retake slot 4 as it stands; the deck holds nothing in the freed
    // window either.
    const expectation = evaluateSlotRetakeExpectation(buildLaterTurnWallState(), 4);

    expect(expectation.heldFitting).toBe(false);
    expect(expectation.fittingDeckCards).toBe(0);
    expect(expectation.estimate).toBe(0);
  });

  it('is invariant to the remaining deck order (reads the multiset only)', () => {
    const board = emptyBoard();
    playerAt(board, 1, 'robert-emmet');
    ownAt(board, 4, 'matthew-nathan');
    const deck = [
      'earl-clarendon-4th',
      'lord-john-russell',
      'archbishop-cullen',
      'henry-ii',
    ];

    const forward = evaluateSlotRetakeExpectation(retakeState({ board, deck }), 2);
    const reversed = evaluateSlotRetakeExpectation(
      retakeState({ board, deck: [...deck].reverse() }),
      2,
    );

    expect(reversed).toEqual(forward);
  });

  it('agrees with the shared ordering gate card by card', () => {
    // Own archbishop-cullen (d. 1878) left and own matthew-nathan (d. 1916)
    // right give the window [1878, 1916]; the deck mixes fitting and un-fitting
    // cards so the agreement is not the trivial all-zero case.
    const board = emptyBoard();
    ownAt(board, 1, 'archbishop-cullen');
    ownAt(board, 4, 'matthew-nathan');
    const deck = [
      'henry-ii',
      'king-john',
      'earl-clarendon-4th',
      'lord-john-russell',
      'matthew-nathan',
      'archbishop-cullen',
    ];
    const state = retakeState({ board, deck });

    const freedBoard = stateBoardToLoopBoard({
      ...state,
      board: state.board.map((slot, index) =>
        index === 2 ? { ...slot, adversary: [] } : slot,
      ),
    });
    const gateFitting = deck.filter((adversaryId) => {
      const card = ADVERSARIES.find((candidate) => candidate.id === adversaryId);
      return card ? canPlaceInOrder(freedBoard, 2, deathYear(card)) : false;
    }).length;

    const expectation = evaluateSlotRetakeExpectation(state, 2);

    expect(expectation.fittingDeckCards).toBe(gateFitting);
    expect(expectation.fittingDeckCards).toBeGreaterThan(0);
    expect(expectation.fittingDeckCards).toBeLessThan(deck.length);
  });
});

// ── Draw-and-play two-step turn (RISE-0MX1TETZA009I0AG) ──────
//
// The legacy ladder assertions above pin the one-action turn (flag off). These
// specs cover the shipped default (flag on): the adversary draws first when the
// draw is legal and then acts, so a draw is never a standalone turn; when the
// draw is illegal it acts without drawing.
describe('The Rising — draw-and-play two-step adversary turn', () => {
  beforeEach(() => setDrawAndPlayOverride(true));
  afterEach(() => setDrawAndPlayOverride(false));

  it('draws first, then takes its action in the same turn', () => {
    // Hand of one and a deck of three: the draw is legal, so the round draws
    // and then acts against the enlarged hand rather than ending on the draw.
    const state = adversarySession(
      ['a-card', 'c-card', 'd-card'],
      { adversaryHand: ['a-card'] },
    );
    const round = playAdversaryRound(state);
    expect(round.result.legal).toBe(true);
    expect(round.draw?.drawn).toBe('c-card');
    // A draw is never a standalone turn under the flag.
    expect(round.decision).not.toBe('draw');
    expect(['place', 'moment', 'retire', 'discard']).toContain(round.decision);
  });

  it('acts without drawing when the hand is at the cap', () => {
    const state = adversarySession(['extra-card'], {
      adversaryHand: ['strongbow', 'henry-ii', 'a2', 'a3', 'a4'],
    });
    const round = playAdversaryRound(state);
    expect(round.result.legal).toBe(true);
    expect(round.draw).toBeNull();
    expect(round.decision).not.toBe('draw');
  });

  it('acts without drawing when the deck is empty', () => {
    const state = adversarySession([], {
      adversaryHand: ['strongbow', 'henry-ii', 'a2', 'a3', 'a4'],
    });
    const round = playAdversaryRound(state);
    expect(round.result.legal).toBe(true);
    expect(round.draw).toBeNull();
    expect(round.decision).not.toBe('draw');
  });

  it('leaves the shell in the follow-up phase, not the raw draw phase', () => {
    // The caller settles with `end-turn`, which the rules refuse in the `draw`
    // phase under the flag; the two-step round must therefore land the action
    // phase so the settle succeeds.
    const state = adversarySession(
      ['a-card', 'c-card', 'd-card'],
      { adversaryHand: ['a-card'] },
    );
    const round = playAdversaryRound(state);
    expect(round.state.phase).not.toBe('draw');
    expect(transition(round.state, { type: 'end-turn' }).result.legal).toBe(true);
  });
});

// ── The retire rung requires a clear advantage ──────────────
//
// RISE-0MX0NW2GL000PRW1 (parent AC3, RISE-0MX0IGODG009WP74). A retire now needs
// both an unblocked hand card **and** a freed slot the AI can plausibly refill;
// otherwise the turn falls through to the existing ladder. The retire rung is
// reached through the decision ladder only when the draw rung is illegal, so
// the decision-level fixtures empty the deck to force that branch (the
// chooser-level fixture keeps it to show the draw rung still outranks retire).

describe('The Rising — the retire rung requires a clear advantage (RISE-0MX0NW2GL000PRW1)', () => {
  // Draw-illegal versions of the parent AC1 fixtures: `draw` would otherwise
  // return before retire in `adversaryDecision`.
  const stuckReachable = (): RisingState => ({
    ...buildIntactWallState(),
    adversaryDeck: [],
  });
  const laterReachable = (): RisingState => ({
    ...buildLaterTurnWallState(),
    adversaryDeck: [],
  });

  it('keeps a wall card the deck can never refill (the observed fault is refused)', () => {
    const later = laterReachable();
    // The freed slot-4 window holds none of the remaining deck and the hand’s
    // only card does not fit as it stands, so the estimate is 0.
    expect(evaluateSlotRetakeExpectation(later, 4).estimate).toBe(0);
    expect(adversaryChooseRetire(later)).toBeNull();
    // Falls through to the shipped ladder; with the deck empty, draw is illegal,
    // so the discard escape is next — never an illegal action.
    expect(adversaryDecision(later)).toBe('discard');
  });

  it('still retires when a hand card can definitely retake the freed slot', () => {
    const stuck = stuckReachable();
    // archbishop-cullen fits the slot-3 stack as it stands, so the estimate is 1.
    expect(evaluateSlotRetakeExpectation(stuck, 3).estimate).toBe(1);
    expect(adversaryChooseRetire(stuck)).toEqual({ slotIndex: 3 });
    expect(adversaryDecision(stuck)).toBe('retire');
  });

  it('keeps decision/chooser parity in the retire-reachable branch', () => {
    for (const state of [stuckReachable(), laterReachable()]) {
      const choice = adversaryChooseRetire(state);
      expect(adversaryDecision(state) === 'retire').toBe(choice !== null);
    }
  });

  it('draws before retiring when a legal draw exists (draw-while-legal restored)', () => {
    const intact = buildIntactWallState();
    // Deck non-empty and hand below the cap, but the board has no legal ordered
    // placement: the draw-while-legal precedence is restored
    // (RISE-0MWO54MO6002FTJP), so a legal draw outranks the retire rung. The
    // retire chooser still names the unblocking slot, but the draw fires first.
    expect(adversaryChooseRetire(intact)).toEqual({ slotIndex: 3 });
    expect(adversaryDecision(intact)).toBe('draw');
  });

  it('keeps the placement rungs above retire (no legal placement is displaced)', () => {
    const state = createInitialState({ seed: 'retire-precedence' });
    // An empty board gives the hand legal placements, so the retire chooser is
    // out of reach and the ladder never returns retire.
    expect(hasLegalOrderedAdversaryPlacement(state)).toBe(true);
    expect(adversaryChooseRetire(state)).toBeNull();
    expect(adversaryDecision(state)).not.toBe('retire');
  });

  it('is deterministic: the same state always yields the same decision', () => {
    for (const state of [stuckReachable(), laterReachable()]) {
      expect(adversaryChooseRetire(state)).toEqual(adversaryChooseRetire(state));
      expect(adversaryDecision(state)).toBe(adversaryDecision(state));
    }
  });

  it('exposes the threshold as an overridable lever (0 restores the old eagerness)', () => {
    const later = laterReachable();
    // Threshold 0 admits any candidate the old unblocking rule admitted, so the
    // pre-gate slot-4 retire is reproduced — the gate is the only behaviour
    // change, and `RETAKE_ADVANTAGE_THRESHOLD` is the lever that tunes it.
    expect(RETAKE_ADVANTAGE_THRESHOLD).toBeGreaterThan(0);
    expect(adversaryChooseRetire(later, { retireAdvantageThreshold: 0 })).toEqual({
      slotIndex: 4,
    });
  });
});

// ── The contest gate reads the whole opposing stack (RISE-0MY67343I006PUSX) ──
//
// The policy's candidate gate (`isPlayGateLegal`) delegates to the shared
// placement gate, so the adversary search never admits a play that meets the
// player's top card but not a buried member of that stack
// (parent RISE-0MY64VLOY006PHWN AC1/AC4).

describe('TheRisingAdversary — the policy gate reads the whole opposing stack (RISE-0MY67343I006PUSX)', () => {
  it('refuses a candidate play that meets the player top card but not a buried member', () => {
    // Diarmait Mac Murchada (adult 1130–1171) is buried under Ruaidrí Ua
    // Conchobair (adult 1136–1198). William de Burgh (adult 1180–1206) meets
    // Ruaidrí but not Diarmait.
    const base = createInitialState({
      seed: 'stacked-contest-gate',
      drawDeck: [],
      startingHand: [],
      adversaryDeck: [],
      adversaryHand: ['william-de-burgh'],
    });
    const playerStack: BoardSlot['player'] = [
      { spiritId: 'diarmait-mac-murchada', eraId: 'norman-lordship', year: 1110 },
      { spiritId: 'ruaidri-ua-conchobair', eraId: 'norman-lordship', year: 1116 },
    ];
    const board = base.board.map((slot, index) =>
      index === 2 ? { ...slot, player: playerStack } : slot,
    );
    const state: RisingState = { ...base, board, phase: 'place' };
    expect(isPlayGateLegal(state, 2, ['william-de-burgh'], {})).toBe(false);
    // The same stack cut to its top card alone admits the play — the buried
    // member is the blocker.
    const topOnly: RisingState = {
      ...state,
      board: state.board.map((slot, index) =>
        index === 2 ? { ...slot, player: [playerStack[1]!] } : slot,
      ),
    };
    expect(isPlayGateLegal(topOnly, 2, ['william-de-burgh'], {})).toBe(true);
  });
});
