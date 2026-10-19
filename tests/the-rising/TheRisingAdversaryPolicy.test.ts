/**
 * 1916: The Rising — the adversary's face-off-aware placement policy
 * (RISE-0MVBEJ3S8006YFHK).
 *
 * The adversary only plays where it has a chance of winning a face-off: it
 * plays a winning placement the moment one exists, otherwise keeps drawing
 * while a draw is legal, and only commits to a losing slot when every free
 * slot loses and no draw is available. Face-offs are scored exactly as the
 * confirmed end-of-board resolution scores them (higher total wins, a tie is
 * a **player** win, and the +1 chronological bonus applies to both sides), so
 * these tests construct real roster cards rather than synthetic ids.
 *
 * Every assertion goes through the module's public API —
 * `evaluateAdversaryPlacement`, `adversaryDecision`, `adversaryChoosePlacement`
 * and `playAdversaryRound` — never the internal ranking helpers.
 */
import { describe, expect, it } from 'vitest';
import { ROSTER } from '../../src/TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  HAND_CAP,
  canDraw,
  createInitialState,
  transition,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import {
  adversaryChoosePlacement,
  adversaryDecision,
  evaluateAdversaryPlacement,
  playAdversaryRound,
} from '../../src/TheRisingAdversary';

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
    player: null,
    adversary: null,
  }));
  for (const [slotIndex, entry] of spec) {
    slots[slotIndex] = {
      player: entry.player
        ? { spiritId: entry.player, eraId: 'test-era', year: 0 }
        : null,
      adversary: entry.adversary
        ? { adversaryId: entry.adversary, eraId: 'test-era' }
        : null,
    };
  }
  return slots;
}

/**
 * A policy fixture: the adversary holds `hand` (dealt from the top of the
 * combined deck) and `deck` holds the cards remaining to be drawn.
 */
function policyState(options: {
  readonly board?: readonly BoardSlot[];
  readonly hand?: readonly string[];
  readonly deck?: readonly string[];
}): RisingState {
  const hand = options.hand ?? [];
  const deck = options.deck ?? [];
  return {
    ...createInitialState({
      seed: 'adversary-face-off-policy',
      drawDeck: [],
      startingHand: [],
      adversaryDeck: [...hand, ...deck],
      adversaryHand: [...hand],
    }),
    ...(options.board ? { board: options.board } : {}),
  };
}

/** The ids the adversary is holding (empty when it must play from the deck). */
function heldCards(state: RisingState): readonly string[] {
  return state.adversaryHand;
}

/** Free adversary slots: slots where the adversary holds no card yet. */
function freeSlots(state: RisingState): readonly number[] {
  return Array.from({ length: BOARD_SLOT_COUNT }, (_, slot) => slot).filter(
    (slot) => state.board[slot]?.adversary === null,
  );
}

/**
 * Every placement the adversary could make, scored through the public
 * evaluation helper — the oracle the policy tests compare against.
 */
function allPlacements(state: RisingState) {
  return freeSlots(state).flatMap((slotIndex) =>
    heldCards(state).flatMap((adversaryId) => {
      const evaluation = evaluateAdversaryPlacement(state, slotIndex, adversaryId);
      return evaluation ? [evaluation] : [];
    }),
  );
}

const hasWinningPlacement = (state: RisingState): boolean =>
  allPlacements(state).some((evaluation) => evaluation.winning);

const hasNonLosingPlacement = (state: RisingState): boolean =>
  allPlacements(state).some((evaluation) => !evaluation.losing);

// ── AC1/AC4: never commit to a losing slot when a better option exists ──

describe('The Rising — adversary never plays a losing face-off by choice', () => {
  it('prefers a slot with no opposing card over a slot the face-off would lose', () => {
    // Slot 0 holds Ruaidrí (strength 3); Henry II (strength 3) only ties, and a
    // tie is a player win, so slot 0 loses. Every other slot is empty of a
    // player card — no face-off, nothing to lose. The deck is empty, so the
    // adversary cannot draw and must place.
    const state = policyState({
      board: boardWith([[0, { player: 'ruaidri-ua-conchobair' }]]),
      hand: ['henry-ii'],
    });

    expect(adversaryDecision(state)).toBe('place');
    const choice = adversaryChoosePlacement(state);
    expect(choice).toEqual({ adversaryId: 'henry-ii', slotIndex: 1 });
    // ... and the slot it refused is indeed a losing one.
    expect(evaluateAdversaryPlacement(state, 0, 'henry-ii')?.losing).toBe(true);
  });

  it('plays into a losing slot only when every free slot loses', () => {
    // All five slots hold a strength-3 spirit and the adversary has no
    // strength-3 card left, so every free slot loses. The hand is at the cap,
    // so no draw is legal either: placing is the only option (AC4).
    const state = policyState({
      board: boardWith([
        [0, { player: 'patrick-pearse' }],
        [1, { player: 'grace-omalley' }],
        [2, { player: 'hugh-oneill' }],
        [3, { player: 'owen-roe-oneill' }],
        [4, { player: 'wolfe-tone' }],
      ]),
      hand: [
        'strongbow',
        'william-marshal',
        'gerard-lake',
        'charles-trevelyan',
        'charles-cornwallis',
      ],
      deck: ['john-redmond'],
    });

    expect(canDraw(state.adversaryHand, state.adversaryDeck).legal).toBe(false);
    expect(hasNonLosingPlacement(state)).toBe(false);
    expect(adversaryDecision(state)).toBe('place');
    const choice = adversaryChoosePlacement(state);
    expect(choice).not.toBeNull();
    expect(evaluateAdversaryPlacement(state, choice!.slotIndex, choice!.adversaryId)?.losing).toBe(true);
  });
});

// ── AC2: play a winning placement immediately, never draw instead ──

describe('The Rising — adversary plays a winning placement instead of drawing', () => {
  it('plays the winnable slot immediately even though drawing is legal', () => {
    // Slot 0: Ruaidrí (3) ties Henry II (3) → a player win, so it is a losing
    // placement. Slot 1 is empty of player cards. Slot 2: Asenath (1) loses to
    // Henry II (3) → a winning placement. A draw is legal, but AC2 says the
    // winning play is taken at once.
    const state = policyState({
      board: boardWith([
        [0, { player: 'ruaidri-ua-conchobair' }],
        [2, { player: 'asenath-nicholson' }],
      ]),
      hand: ['henry-ii'],
      deck: ['strongbow'],
    });

    expect(canDraw(state.adversaryHand, state.adversaryDeck).legal).toBe(true);
    expect(hasWinningPlacement(state)).toBe(true);
    expect(adversaryDecision(state)).toBe('place');
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'henry-ii',
      slotIndex: 2,
    });

    // The whole round takes the winning placement: no draw, no VP, no clock.
    const round = playAdversaryRound(state);
    expect(round.decision).toBe('place');
    expect(round.draw).toBeNull();
    expect(round.play.slotIndex).toBe(2);
    expect(round.play.adversaryVpGained).toBe(0);
    expect(round.state.clock).toBe(state.clock);
    expect(round.close).toBeNull();
  });

  it('treats a tied face-off as a loss, so it keeps drawing when only a tie is available', () => {
    // Henry II (3) against Ruaidrí (3) ties: a tie is a player win, so the
    // placement cannot win and the adversary draws while the draw is legal.
    const state = policyState({
      board: boardWith([[0, { player: 'ruaidri-ua-conchobair' }]]),
      hand: ['henry-ii'],
      deck: ['strongbow'],
    });

    expect(evaluateAdversaryPlacement(state, 0, 'henry-ii')?.winning).toBe(false);
    expect(adversaryDecision(state)).toBe('draw');
    const round = playAdversaryRound(state);
    expect(round.decision).toBe('draw');
    expect(round.draw?.drawn).toBe('strongbow');
    expect(round.play.adversaryId).toBeNull();
  });
});

// ── AC3: draw only when no placement can win ────────────────

describe('The Rising — adversary draws only when no placement can win', () => {
  it('draws rather than committing a losing placement while a draw is legal', () => {
    // Strongbow (2) cannot beat Ruaidrí (3); the other slots have no opposing
    // card (no win either). The deck holds a card, so the adversary draws.
    const state = policyState({
      board: boardWith([[0, { player: 'ruaidri-ua-conchobair' }]]),
      hand: ['strongbow'],
      deck: ['william-marshal'],
    });

    expect(hasWinningPlacement(state)).toBe(false);
    expect(canDraw(state.adversaryHand, state.adversaryDeck).legal).toBe(true);
    expect(adversaryDecision(state)).toBe('draw');
    expect(playAdversaryRound(state).decision).toBe('draw');
  });

  it('places when the hand is at the cap even though the deck still holds cards', () => {
    const state = policyState({
      board: boardWith([[0, { player: 'ruaidri-ua-conchobair' }]]),
      hand: [
        'strongbow',
        'william-marshal',
        'gerard-lake',
        'charles-trevelyan',
        'charles-cornwallis',
      ],
      deck: ['henry-ii'],
    });

    expect(state.adversaryHand).toHaveLength(HAND_CAP);
    expect(canDraw(state.adversaryHand, state.adversaryDeck).legal).toBe(false);
    expect(adversaryDecision(state)).toBe('place');
    // No win is available, but slots 1–4 have no opposing card: play there.
    // The timeline-aware policy (RISE-0MVEWCLVV006WN8L) sends the late-dated
    // cards to the late slot whose date band contains them (slot 4), and the
    // earliest death year wins the tie: Charles Cornwallis (d. 1805).
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'charles-cornwallis',
      slotIndex: 4,
    });
  });
});

// ── AC1: the confirmed +1 chronological bonus applies on both sides ──

describe('The Rising — winning is decided with the chronological bonus', () => {
  it('counts its own +1 bonus, which turns a tie into a win', () => {
    // The adversary already holds Strongbow (d. 1176) at slot 0 and Gerard Lake
    // (d. 1808) at slot 2. William Marshal (d. 1219) at slot 1 completes a
    // non-decreasing adversary sequence (1176 ≤ 1219 ≤ 1808): +1 makes its
    // total 3 against Michael Davitt's 2 — a win. Without the bonus it would
    // be a 2–2 tie (a player win).
    const state = policyState({
      board: boardWith([
        [0, { adversary: 'strongbow' }],
        [1, { player: 'michael-davitt' }],
        [2, { adversary: 'gerard-lake' }],
      ]),
      hand: ['william-marshal'],
      deck: ['henry-ii'],
    });

    const evaluation = evaluateAdversaryPlacement(state, 1, 'william-marshal');
    expect(evaluation).toMatchObject({
      adversaryTotal: 3,
      playerTotal: 2,
      winning: true,
      losing: false,
    });
    expect(adversaryDecision(state)).toBe('place');
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'william-marshal',
      slotIndex: 1,
    });
  });

  it('counts the player’s +1 bonus, which turns a win into a losing placement', () => {
    // The player's Asenath (d. 1855), Michael Davitt (d. 1906) and Constance
    // Markievicz (d. 1927) surround slot 1 in non-decreasing order: +1 makes
    // the player's total 3 at slot 1, so Henry II (3) only ties — a player win.
    const state = policyState({
      board: boardWith([
        [0, { player: 'asenath-nicholson' }],
        [1, { player: 'michael-davitt' }],
        [2, { player: 'constance-markievicz' }],
      ]),
      hand: ['henry-ii'],
    });

    const evaluation = evaluateAdversaryPlacement(state, 1, 'henry-ii');
    expect(evaluation).toMatchObject({
      adversaryTotal: 3,
      playerTotal: 3,
      winning: false,
      losing: true,
    });
    // The same card still wins slot 0 (2 vs 3), so the policy plays there
    // rather than into the bonus-boosted slot.
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'henry-ii',
      slotIndex: 0,
    });
  });
});

// ── AC5: the confirmed invariants survive the new policy ────

describe('The Rising — confirmed invariants under the face-off policy', () => {
  it('is deterministic: the same state yields the same decision and placement', () => {
    const state = policyState({
      board: boardWith([
        [0, { player: 'ruaidri-ua-conchobair' }],
        [2, { player: 'asenath-nicholson' }],
      ]),
      hand: ['henry-ii', 'strongbow'],
      deck: ['william-marshal', 'gerard-lake'],
    });

    expect(adversaryDecision(state)).toBe(adversaryDecision(state));
    expect(adversaryChoosePlacement(state)).toEqual(adversaryChoosePlacement(state));
    const first = playAdversaryRound(state);
    const second = playAdversaryRound(state);
    expect(first.state).toEqual(second.state);
    expect(first.decision).toBe(second.decision);
  });

  it('never loses a face-off across successive rounds unless every free slot loses', () => {
    // The player side is fully occupied by weak cards; the adversary fills its
    // side over five rounds from a seeded deck. Every placement must win its
    // face-off, or — when it cannot — the board must offer no non-losing
    // option at all (AC1/AC4), which the real roster cannot produce against
    // strength-1 spirits for a strength-3 card, so a win is required here.
    for (const seed of ['policy-seed-a', 'policy-seed-b', 'policy-seed-c']) {
      const base = createInitialState({ seed });
      let state: RisingState = {
        ...base,
        board: boardWith([
          [0, { player: 'asenath-nicholson' }],
          [1, { player: 'thomas-davis' }],
          [2, { player: 'rory-odonnell' }],
          [3, { player: 'asenath-nicholson' }],
          [4, { player: 'thomas-davis' }],
        ]),
      };

      const placed: string[] = [];
      // Each placement fills one adversary slot; draws only refill the hand, so
      // the loop runs until the adversary side is full (bounded below).
      for (let guard = 0; guard < 100 && placed.length < BOARD_SLOT_COUNT; guard += 1) {
        const before = state;
        const result = playAdversaryRound(before);
        expect(result.result.legal).toBe(true);
        if (result.decision !== 'place' || result.play.adversaryId === null) {
          state = result.state;
          continue;
        }
        const evaluation = evaluateAdversaryPlacement(
          before,
          result.play.slotIndex!,
          result.play.adversaryId,
        );
        expect(evaluation, 'every placement must be scored').not.toBeNull();
        if (evaluation!.losing) {
          // A losing placement is only legal when nothing better exists — no
          // winning placement, no draw, and no slot free of an opposing card.
          expect(hasWinningPlacement(before)).toBe(false);
          expect(hasNonLosingPlacement(before)).toBe(false);
          expect(canDraw(before.adversaryHand, before.adversaryDeck).legal).toBe(false);
        }
        placed.push(`${result.play.adversaryId}@${result.play.slotIndex}`);
        state = result.state;
      }
      // The adversary side is eventually full; each placement came from its hand.
      expect(placed).toHaveLength(BOARD_SLOT_COUNT);
      expect(placed.every((entry) => entry.includes('@'))).toBe(true);
      expect(state.board.every((slot) => slot.adversary !== null)).toBe(true);
    }
  });

  it('keeps the seeded draw order and the hand cap unchanged while it draws', () => {
    // The new policy draws more eagerly, but the draw mechanics are untouched
    // (AC5): each draw takes the deck's front card and the hand never exceeds
    // {@link HAND_CAP}.
    let state = createInitialState({ seed: 'policy-deck-invariant' });
    for (let turn = 0; turn < 20; turn += 1) {
      const before = state;
      state = playAdversaryRound(state).state;
      // A draw consumes the front card of the previous deck.
      if (state.adversaryHand.length > before.adversaryHand.length) {
        expect(state.adversaryHand[state.adversaryHand.length - 1]).toBe(
          before.adversaryDeck[0],
        );
        expect(state.adversaryDeck).toEqual(before.adversaryDeck.slice(1));
      }
      // The combined deck shrinks only when a card is placed, never more than
      // one per round.
      const combined = state.adversaryHand.length + state.adversaryDeck.length;
      expect(combined).toBeLessThanOrEqual(
        before.adversaryHand.length + before.adversaryDeck.length,
      );
      expect(state.adversaryHand.length).toBeLessThanOrEqual(HAND_CAP);
    }
  });

  it('scores victory points only through won slots, never on placement', () => {
    const state = policyState({
      board: boardWith([],),
      hand: ['henry-ii'],
    });
    const round = playAdversaryRound(state);
    expect(round.decision).toBe('place');
    expect(round.play.adversaryVpGained).toBe(0);
    expect(round.state.adversaryVp).toBe(0);
    expect(round.play.faceOff).toBeNull();
    expect(round.state.clock).toBe(state.clock);
    // The roster is imported so the fixture's strength assumptions stay honest.
    expect(ROSTER.spirits.length).toBeGreaterThan(0);
  });
});

// ── AC2/AC5: the adversary's placement-only grace turn ─────

describe('The Rising — the adversary grace turn is placement-only (AC2/AC5)', () => {
  it('forces a placement on the grace turn even though a draw would be legal', () => {
    // The player filled its side first (five strength-3 spirits); the
    // adversary still holds a free slot. A draw is legal — the hand is below
    // the cap and the deck holds a card — but grace is placement-only: the
    // policy never chooses `draw`, and the single final placement resolves
    // the round.
    const state: RisingState = {
      ...policyState({
        board: boardWith([
          [0, { player: 'patrick-pearse' }],
          [1, { player: 'grace-omalley' }],
          [2, { player: 'hugh-oneill' }],
          [3, { player: 'owen-roe-oneill' }],
          [4, { player: 'wolfe-tone' }],
        ]),
        hand: ['henry-ii'],
        deck: ['strongbow'],
      }),
      phase: 'grace',
    };

    expect(canDraw(state.adversaryHand, state.adversaryDeck).legal).toBe(true);
    expect(adversaryDecision(state)).toBe('place');

    const round = playAdversaryRound(state);
    expect(round.decision).toBe('place');
    expect(round.draw).toBeNull();
    expect(round.result.legal).toBe(true);
    // The grace turn's single final placement ends the round.
    expect(round.state.phase).toBe('board-resolution');
  });

  it('places the strongest hand card into the lowest free slot when nothing can win', () => {
    // The player side is full and the adversary has no cards on the board, so
    // no hypothetical placement earns the +1 bonus: every free slot is a
    // losing face-off. The existing placement rule — strongest hand card into
    // the lowest free slot (AC4 escape, kept intact for grace) — applies.
    const state: RisingState = {
      ...policyState({
        board: boardWith([
          [0, { player: 'patrick-pearse' }],
          [1, { player: 'grace-omalley' }],
          [2, { player: 'hugh-oneill' }],
          [3, { player: 'owen-roe-oneill' }],
          [4, { player: 'wolfe-tone' }],
        ]),
        hand: ['charles-trevelyan', 'henry-ii', 'john-redmond'],
      }),
      phase: 'grace',
    };

    expect(hasWinningPlacement(state)).toBe(false);
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'henry-ii',
      slotIndex: 0,
    });
  });

  it('keeps the deterministic winning placement during grace (AC5)', () => {
    // Asenath (strength 1, d. 1855) sits at slot 2 between two strength-3
    // spirits (d. 1198), so the player's +1 bonus does not apply there;
    // Henry II (strength 3, no adversary neighbour → no +1 bonus) wins slot 2
    // outright. The same win-aware choice the policy makes everywhere is kept
    // under grace, and the same state yields the same decision and placement.
    const state: RisingState = {
      ...policyState({
        board: boardWith([
          [0, { player: 'ruaidri-ua-conchobair' }],
          [1, { player: 'ruaidri-ua-conchobair' }],
          [2, { player: 'asenath-nicholson' }],
          [3, { player: 'ruaidri-ua-conchobair' }],
          [4, { player: 'ruaidri-ua-conchobair' }],
        ]),
        hand: ['henry-ii', 'robert-walpole'],
      }),
      phase: 'grace',
    };

    expect(evaluateAdversaryPlacement(state, 2, 'henry-ii')).toMatchObject({
      adversaryTotal: 3,
      playerTotal: 1,
      winning: true,
    });
    expect(adversaryDecision(state)).toBe(adversaryDecision(state));
    expect(adversaryChoosePlacement(state)).toEqual(adversaryChoosePlacement(state));
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'henry-ii',
      slotIndex: 2,
    });

    const round = playAdversaryRound(state);
    expect(round.decision).toBe('place');
    expect(round.play.adversaryId).toBe('henry-ii');
    expect(round.play.slotIndex).toBe(2);
    expect(round.state.phase).toBe('board-resolution');
  });

  it('resolves immediately with no grace action when the adversary hand is empty (AC2)', () => {
    // The player's fill-triggering placement finds the adversary with nothing
    // to place: the state machine skips the grace phase entirely and goes
    // straight to the fill-triggered resolution — no grace turn is taken.
    let state = policyState({
      board: boardWith([
        [0, { player: 'patrick-pearse' }],
        [1, { player: 'grace-omalley' }],
        [2, { player: 'hugh-oneill' }],
        [3, { player: 'owen-roe-oneill' }],
      ]),
    });
    state = {
      ...state,
      hand: ['wolfe-tone'],
      adversaryHand: [],
      adversaryDeck: [],
      phase: 'place',
    };
    const triggered = transition(state, {
      type: 'place-spirit',
      slotIndex: 4,
      placement: { spiritId: 'wolfe-tone', eraId: 'test-era', year: 0 },
    });
    expect(triggered.result.legal).toBe(true);
    expect(triggered.state.phase).toBe('board-resolution');
    expect(triggered.state.phase).not.toBe('grace');
  });
});
