/**
 * The **single placement gate** (RISE-0MVPAAGM3008OJAB, AC5).
 *
 * Placement legality splits on slot occupancy: a slot the other side already
 * holds is a **face-off** gated by the coexistence rule alone (a legal
 * contemporary contest may leave the combined timeline non-monotonic — the
 * accepted trade-off); an **empty** slot keeps the combined non-decreasing
 * death-year order. That branch lives in exactly one helper,
 * `evaluatePlacementGate`.
 *
 * These tests assert the *sharing*: for every pinned board shape, each consumer
 * — the player gate (`canPlaceFromHand`), the `adversary-play` transition, the
 * adversary policy's candidate-and-discard filter
 * (`hasLegalOrderedAdversaryPlacement`) and the progressive end-condition's
 * placement probe — returns the same verdict the shared helper returns. A
 * consumer that grew its own branch again would disagree here, which is the
 * divergence this item exists to remove.
 *
 * The UI valid-drop highlights and the headless match harness are covered by
 * delegation rather than duplication: the controller's drop test calls
 * `applyPlay` (→ `canPlaceFromHand`) and the harness calls
 * `evaluatePlacementGate` directly, both exercised by their own suites
 * (`the-rising-interaction.browser.test.ts`, `the-rising-match.test.ts`).
 */

import { describe, expect, it } from 'vitest';
import { ADVERSARIES, ROSTER, deathYear } from '../../src/TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  createInitialState,
  topOfStack,
  transition,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import { hasLegalOrderedAdversaryPlacement } from '../../src/TheRisingAdversary';
import {
  canPlaceFromHand,
  evaluatePlacementGate,
  evaluateProgressiveEndCondition,
  stateBoardToLoopBoard,
} from '../../src/TheRisingRules';

/** Anna Parnell (1852–1911, adult window 1870–1911). */
const ANNA = 'anna-parnell';
/** Edward Carson (1854–1916, adult window 1872–1916). */
const CARSON = 'edward-carson';
/** Michael Davitt (1846–1906, adult window 1864–1906). */
const DAVITT = 'michael-davitt';
/** George Wyndham (1863–1913, adult window 1881–1913) — the mirrored contest. */
const WYNDHAM = 'george-wyndham';

function spirit(id: string) {
  const found = ROSTER.spirits.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`Unknown spirit: ${id}`);
  return found;
}

function adversary(id: string) {
  const found = ADVERSARIES.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`Unknown adversary: ${id}`);
  return found;
}

/** A board slot carrying the given player spirit and/or adversary card. */
function slotWith(
  slot: BoardSlot,
  playerId: string | null,
  adversaryId: string | null,
): BoardSlot {
  const player = playerId
    ? (() => {
        const figure = spirit(playerId);
        return [{ spiritId: figure.id, eraId: figure.eraId, year: figure.dateRange.from }];
      })()
    : [];
  const opposing = adversaryId
    ? (() => {
        const figure = adversary(adversaryId);
        return [{ adversaryId: figure.id, eraId: figure.eraId }];
      })()
    : [];
  return { ...slot, player, adversary: opposing };
}

/**
 * Build a state with one card pair per slot index (both sides as named) plus
 * the supplied hands. The board is assembled directly so a *pinned* shape —
 * including one that is deliberately non-monotonic — does not have to be
 * reachable through the gates under test.
 */
function boardState(options: {
  readonly cards: Readonly<Record<number, { player?: string; adversary?: string }>>;
  readonly hand?: readonly string[];
  readonly adversaryHand?: readonly string[];
  readonly phase?: RisingState['phase'];
}): RisingState {
  const base = createInitialState({
    drawDeck: [],
    adversaryDeck: [],
    startingHand: [...(options.hand ?? [])],
    adversaryHand: [...(options.adversaryHand ?? [])],
  });
  const board = Array.from({ length: BOARD_SLOT_COUNT }, (_, index) =>
    slotWith(
      base.board[index],
      options.cards[index]?.player ?? null,
      options.cards[index]?.adversary ?? null,
    ),
  );
  return { ...base, board, phase: options.phase ?? 'place' };
}

/** The gate verdict the player gate must reproduce for `spiritId`@`slotIndex`. */
function playerGate(state: RisingState, spiritId: string, slotIndex: number) {
  const opposingId = topOfStack(state.board, slotIndex, 'adversary')?.adversaryId;
  return evaluatePlacementGate({
    board: stateBoardToLoopBoard(state),
    slotIndex,
    candidate: spirit(spiritId),
    contested: opposingId !== undefined,
    opposing: opposingId ? adversary(opposingId) : null,
  });
}

/** The gate verdict the adversary transition must reproduce for `adversaryId`@`slotIndex`. */
function adversaryGate(state: RisingState, adversaryId: string, slotIndex: number) {
  const opposingId = topOfStack(state.board, slotIndex, 'player')?.spiritId;
  return evaluatePlacementGate({
    board: stateBoardToLoopBoard(state),
    slotIndex,
    candidate: adversary(adversaryId),
    contested: opposingId !== undefined,
    opposing: opposingId ? spirit(opposingId) : null,
  });
}

/** The pinned Anna / (empty) / Carson board — the operator's live-session shape. */
function pinnedPlayerBoard(): RisingState {
  return boardState({
    cards: { 0: { player: ANNA }, 2: { adversary: CARSON } },
    hand: [DAVITT],
  });
}

/** The mirrored board: Carson at slot 0 (adversary), Davitt at slot 2 (player). */
function pinnedAdversaryBoard(): RisingState {
  return boardState({
    cards: { 0: { adversary: CARSON }, 2: { player: DAVITT } },
    adversaryHand: [WYNDHAM],
  });
}

describe('TheRisingPlacementGate — every consumer agrees with the one helper (AC5)', () => {
  const playerCases = [
    { name: 'contested slot with a later-dying left neighbour', slotIndex: 2, expected: true },
    { name: 'empty slot between a later-dying left card and a right card', slotIndex: 1, expected: false },
  ] as const;

  for (const testCase of playerCases) {
    it(`player gate: ${testCase.name}`, () => {
      const state = pinnedPlayerBoard();
      const gate = playerGate(state, DAVITT, testCase.slotIndex);
      expect(gate.legal).toBe(testCase.expected);
      // The player gate is the helper: same verdict, same copy.
      expect(canPlaceFromHand(state, DAVITT, testCase.slotIndex)).toEqual(gate);
    });
  }

  const adversaryCases = [
    { name: 'contested slot with a later-dying left neighbour', slotIndex: 2, expected: true },
    { name: 'empty slot between a later-dying left card and a right card', slotIndex: 1, expected: false },
  ] as const;

  for (const testCase of adversaryCases) {
    it(`adversary transition: ${testCase.name}`, () => {
      const state = pinnedAdversaryBoard();
      const gate = adversaryGate(state, WYNDHAM, testCase.slotIndex);
      expect(gate.legal).toBe(testCase.expected);
      const played = transition(state, {
        type: 'adversary-play',
        slotIndex: testCase.slotIndex,
        placement: { adversaryId: WYNDHAM, eraId: adversary(WYNDHAM).eraId },
      });
      expect(played.result).toEqual(gate);
    });
  }

  it('adversary filter and discard gate: same verdicts as the helper over every free slot', () => {
    const state = pinnedAdversaryBoard();
    const gateLegalSomewhere = [0, 1, 2, 3, 4].some(
      (slotIndex) =>
        (state.board[slotIndex]?.adversary.length ?? 0) === 0
        && adversaryGate(state, WYNDHAM, slotIndex).legal,
    );
    // Slot 2 is the only face-off and it is legal, so the policy must place —
    // never discard — exactly as the helper says.
    expect(gateLegalSomewhere).toBe(true);
    expect(hasLegalOrderedAdversaryPlacement(state)).toBe(gateLegalSomewhere);
  });

  it('the progressive end-condition reads the same gate for the unable side', () => {
    // The player fills slot 4 (the last slot) with a late card and holds nothing
    // placeable; the adversary's single free slot is a legal contest.
    const state = boardState({
      cards: {
        0: { player: ANNA },
        2: { player: DAVITT },
        4: { player: 'roger-casement' },
      },
      adversaryHand: [WYNDHAM],
    });
    expect(hasLegalOrderedAdversaryPlacement(state)).toBe(true);
    const end = evaluateProgressiveEndCondition(state);
    expect(end.occupyingSide).toBe('player');
    expect(end.unableSide).toBe('adversary');
    expect(end.hasLegalPlacement).toBe(true);
    expect(end.over).toBe(false);
  });

  it('every consumer refuses a non-coexisting contest with the coexistence copy', () => {
    // The 3rd Earl spirit (window 1377–1405) against the 1st Duke adversary
    // (window 1628–1680): the pair could never have met, so the contest is
    // refused by the coexistence rule — never by a neighbour's date.
    const earlOrmond = 'james-butler-ormond';
    const dukeOrmond = 'james-butler-1st-duke-ormond';
    const state = boardState({
      cards: { 0: { adversary: CARSON }, 2: { player: earlOrmond } },
      adversaryHand: [dukeOrmond],
    });
    const gate = adversaryGate(state, dukeOrmond, 2);
    expect(gate.legal).toBe(false);
    expect(gate.legal ? '' : gate.reason).toContain('could not have been alive at the same time');
    const played = transition(state, {
      type: 'adversary-play',
      slotIndex: 2,
      placement: { adversaryId: dukeOrmond, eraId: 'plantation-cromwell' },
    });
    expect(played.result.legal).toBe(false);
    expect(played.result.legal ? '' : played.result.reason).toBe(
      gate.legal ? '' : gate.reason,
    );
  });

  it('the ordering half still reads the combined timeline for an empty slot', () => {
    // Sanity on the helper itself: with one candidate and one board, the
    // verdict flips with the slot's occupancy — legal in the contest, illegal
    // when the same card would open the empty slot beside Anna.
    const state = pinnedPlayerBoard();
    expect(playerGate(state, DAVITT, 2).legal).toBe(true);
    const empty = playerGate(state, DAVITT, 1);
    expect(empty.legal).toBe(false);
    // The neighbour that blocks an opening placement is named by slot and
    // death year — the reader is told which card to look at and why.
    const reason = empty.legal ? '' : empty.reason;
    expect(reason).toContain('slot 0');
    expect(reason).toContain(`died ${deathYear(spirit(ANNA))}, later than`);
    expect(reason).toContain('timeline must stay in order');
  });
});

describe('TheRisingPlacementGate — the helper validates a whole play (RISE-0MVSRU9I8005A4PU)', () => {
  it('agrees with the player gate for a multi-card play into an empty slot', () => {
    const state = boardState({ cards: {}, hand: [DAVITT, 'maud-gonne'] });
    const gate = evaluatePlacementGate({
      board: stateBoardToLoopBoard(state),
      slotIndex: 1,
      candidate: spirit(DAVITT),
      contested: false,
      opposing: null,
      playmates: [spirit('maud-gonne')],
      ownMembers: [],
    });
    expect(gate.legal).toBe(true);
    expect(canPlaceFromHand(state, [DAVITT, 'maud-gonne'], 1)).toEqual(gate);
  });

  it('agrees with the player gate when a play card cannot join the target stack', () => {
    // Slot 0 holds Anna Parnell (window 1870–1911); Thomas Francis Meagher
    // (window 1841–1867) can never have been her contemporary, so the whole
    // play is refused and the copy names Meagher and Anna.
    const state = boardState({
      cards: { 0: { player: ANNA } },
      hand: [DAVITT, 'thomas-francis-meagher'],
    });
    const gate = evaluatePlacementGate({
      board: stateBoardToLoopBoard(state),
      slotIndex: 0,
      candidate: spirit(DAVITT),
      contested: false,
      opposing: null,
      playmates: [spirit('thomas-francis-meagher')],
      ownMembers: [spirit(ANNA)],
    });
    expect(gate.legal).toBe(false);
    expect(gate.legal ? '' : gate.reason).toContain('Thomas Francis Meagher');
    expect(gate.legal ? '' : gate.reason).toContain('Anna Parnell');
    expect(canPlaceFromHand(state, [DAVITT, 'thomas-francis-meagher'], 0)).toEqual(gate);
  });
});
