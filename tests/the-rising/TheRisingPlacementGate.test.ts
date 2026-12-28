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
 * (`the-rising-interaction.browser.test.ts`, `TheRisingLegacyPlayer.test.ts`
 * and the harness-driven cadence specs — including the restored
 * `TheRisingCadenceBands.test.ts`, RISE-0MWX1XQJH001NUUY).
 */

import { describe, expect, it } from 'vitest';
import * as contentModule from '../../src/TheRisingContent';
import { ADVERSARIES, MOMENT_CARDS, ROSTER, deathYear } from '../../src/TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  createInitialState,
  stackDepth,
  stackMembers,
  transition,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import { hasLegalOrderedAdversaryPlacement } from '../../src/TheRisingAdversary';
import {
  applyPlay,
  canPlaceFromHand,
  evaluatePlacementGate,
  evaluateProgressiveEndCondition,
  findPlayCoexistenceConflict,
  mayContestFigures,
  orderSpiritPlay,
  stateBoardToLoopBoard,
} from '../../src/TheRisingRules';
import {
  ADVERSARY_CHAMPION_ID,
  BOOST_MOMENT,
  CHAMPION_ID,
  EARLY_MOMENT,
  LATE_MOMENT,
  REDUCE_MOMENT,
  REDUCED_ADVERSARY_ID,
  type ContractMomentCard,
} from './momentFixtures';

/** Anna Parnell (1852–1911, adult window 1872–1911). */
const ANNA = 'anna-parnell';
/** Edward Carson (1854–1916, adult window 1874–1916). */
const CARSON = 'edward-carson';
/** Michael Davitt (1846–1906, adult window 1864–1906). */
const DAVITT = 'michael-davitt';
/** George Wyndham (1863–1913, adult window 1883–1913) — the mirrored contest. */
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
  const opposingMembers = stackMembers(state.board, slotIndex, 'adversary')
    .map((member) => adversary(member.adversaryId));
  return evaluatePlacementGate({
    board: stateBoardToLoopBoard(state),
    slotIndex,
    candidate: spirit(spiritId),
    contested: stackDepth(state.board, slotIndex, 'adversary') > 0,
    ownOccupied: stackDepth(state.board, slotIndex, 'player') > 0,
    opposingMembers,
  });
}

/** The gate verdict the adversary transition must reproduce for `adversaryId`@`slotIndex`. */
function adversaryGate(state: RisingState, adversaryId: string, slotIndex: number) {
  const opposingMembers = stackMembers(state.board, slotIndex, 'player')
    .map((member) => spirit(member.spiritId));
  return evaluatePlacementGate({
    board: stateBoardToLoopBoard(state),
    slotIndex,
    candidate: adversary(adversaryId),
    contested: stackDepth(state.board, slotIndex, 'player') > 0,
    ownOccupied: stackDepth(state.board, slotIndex, 'adversary') > 0,
    opposingMembers,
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

  it('the immobility end condition does not read the placement gate (RISE-0MW7V58ZP0058NMI)', () => {
    // The player fills slot 4 with a late card and the adversary holds a card:
    // even with no legal placement a non-empty hand can always be discarded, so
    // the adversary is mobile and the match does not end. The retired last-slot
    // trigger no longer consults the placement gate at all.
    const state = boardState({
      cards: {
        0: { player: ANNA },
        2: { player: DAVITT },
        4: { player: 'roger-casement' },
      },
      // Both sides hold a card, so neither is immobile and the match is live.
      hand: [ANNA],
      adversaryHand: [WYNDHAM],
    });
    expect(hasLegalOrderedAdversaryPlacement(state)).toBe(true);
    const end = evaluateProgressiveEndCondition(state);
    expect(end.adversaryImmobile).toBe(false);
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
      ownOccupied: false,
      opposingMembers: [],
      playmates: [spirit('maud-gonne')],
      ownMembers: [],
    });
    expect(gate.legal).toBe(true);
    expect(canPlaceFromHand(state, [DAVITT, 'maud-gonne'], 1)).toEqual(gate);
  });

  it('agrees with the player gate when a play card cannot join the target stack', () => {
    // Slot 0 holds Anna Parnell (window 1872–1911); Thomas Francis Meagher
    // (window 1843–1867) can never have been her contemporary, so the whole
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
      ownOccupied: true,
      opposingMembers: [],
      playmates: [spirit('thomas-francis-meagher')],
      ownMembers: [spirit(ANNA)],
    });
    expect(gate.legal).toBe(false);
    expect(gate.legal ? '' : gate.reason).toContain('Thomas Francis Meagher');
    expect(gate.legal ? '' : gate.reason).toContain('Anna Parnell');
    expect(canPlaceFromHand(state, [DAVITT, 'thomas-francis-meagher'], 0)).toEqual(gate);
  });
});

describe('TheRisingPlacementGate — contested-slot stacking (RISE-0MVXY2465002GQP8)', () => {
  /**
   * Deliberate rule change (RISE-0MVXY2465002GQP8; parent producer decision
   * "Option A"): in a **contested** slot the cards of one play no longer need
   * to coexist with each other — each must coexist with the opposing card and
   * with the placing side's existing stack members only. An **uncontested**
   * slot keeps the play-internal rule unchanged.
   *
   * Thomas Francis Meagher (1823–1867, adult window 1843–1867) and Anna
   * Parnell (1852–1911, window 1872–1911) share no adult year, so they cannot
   * form an uncontested stack; both overlap the two adversary windows below,
   * so each could contest them alone.
   */
  const MEAGHER = 'thomas-francis-meagher';
  const contestedOccupants = ['william-monsell-emly', 'sir-george-grey'] as const;

  for (const occupantId of contestedOccupants) {
    it(`lays Meagher + Anna together into a slot held by ${occupantId} (AC1)`, () => {
      const state = boardState({
        cards: { 2: { adversary: occupantId } },
        hand: [MEAGHER, ANNA],
      });
      const gate = evaluatePlacementGate({
        board: stateBoardToLoopBoard(state),
        slotIndex: 2,
        candidate: spirit(MEAGHER),
        contested: true,
        ownOccupied: false,
        opposingMembers: [adversary(occupantId)],
        playmates: [spirit(ANNA)],
      });
      expect(gate.legal).toBe(true);
      // Each card alone is legal too, so the exception smuggles nothing past
      // the gate: the play is exactly the one-card verdicts combined.
      expect(playerGate(state, MEAGHER, 2).legal).toBe(true);
      expect(playerGate(state, ANNA, 2).legal).toBe(true);
      // The player gate is the helper: same verdict, and `applyPlay` commits
      // the whole play in one action, in the deterministic play order.
      expect(canPlaceFromHand(state, [MEAGHER, ANNA], 2)).toEqual(gate);
      const played = applyPlay(state, [MEAGHER, ANNA], 2);
      expect(played.result).toEqual(gate);
      expect(played.state.hand).toEqual([]);
      expect(played.state.board[2].player.map((member) => member.spiritId)).toEqual(
        orderSpiritPlay([MEAGHER, ANNA]),
      );
      // One placement action keeps the single-card turn cadence.
      expect(played.state.turn).toBe(state.turn);
    });
  }

  it('applies the exception when the occupant id is outside the rosters (resolved-occupant edge)', () => {
    // `contested` is raw occupancy, never inferred from a resolvable
    // `opposing`: an occupant whose id is outside the shipped rosters makes
    // the slot a face-off. A one-card play is already legal there (an unknown
    // figure is contestable), so the multi-card play must be judged the same
    // way rather than refused on a play-internal pair.
    const multi = evaluatePlacementGate({
      board: { cards: [] },
      slotIndex: 1,
      candidate: spirit(MEAGHER),
      contested: true,
      ownOccupied: false,
      opposingMembers: [],
      playmates: [spirit(ANNA)],
    });
    expect(multi.legal).toBe(true);
    for (const id of [MEAGHER, ANNA]) {
      expect(
        evaluatePlacementGate({
          board: { cards: [] },
          slotIndex: 1,
          candidate: spirit(id),
          contested: true,
          ownOccupied: false,
          opposingMembers: [],
        }).legal,
        id,
      ).toBe(true);
    }
  });

  it('scopes the exception to the play: stack and contest conflicts still reject (AC1/AC6)', () => {
    // A contested slot skips the play-internal pair only. A card that cannot
    // join the opposing figure still reports the contest scope, with the
    // shipped contest copy naming both figures.
    const contest = findPlayCoexistenceConflict({
      play: [spirit(MEAGHER), spirit(ANNA)],
      opposingMembers: [adversary(CARSON)],
      contested: true,
    });
    expect(contest).toEqual({
      card: spirit(MEAGHER),
      other: adversary(CARSON),
      scope: 'contest',
    });
    // A card that cannot join the placing side's own stack member still
    // reports the stack scope, even in a face-off.
    const stack = findPlayCoexistenceConflict({
      play: [spirit('james-butler-ormond')],
      members: [spirit(ANNA)],
      opposingMembers: [adversary(CARSON)],
      contested: true,
    });
    expect(stack?.scope).toBe('stack');
    // Without the contested flag the play-internal pair binds exactly as it
    // did before this item.
    const play = findPlayCoexistenceConflict({
      play: [spirit(MEAGHER), spirit(ANNA)],
    });
    expect(play?.scope).toBe('play');
  });

  it('leaves every single-card contention verdict unchanged (one-card regression guard)', () => {
    // A one-card play has no playmate, so the new flag can only ever be a
    // no-op for it: every shipped spirit keeps exactly the coexistence verdict
    // it had against an adversary-held slot.
    const state = boardState({ cards: { 2: { adversary: CARSON } } });
    const carson = adversary(CARSON);
    for (const figure of ROSTER.spirits) {
      const gate = evaluatePlacementGate({
        board: stateBoardToLoopBoard(state),
        slotIndex: 2,
        candidate: figure,
        contested: true,
        ownOccupied: false,
        opposingMembers: [carson],
      });
      expect(gate.legal, figure.id).toBe(mayContestFigures(figure, carson));
    }
    // Mirrored: every shipped adversary keeps its verdict against a
    // spirit-held slot.
    const anna = spirit(ANNA);
    const mirrored = boardState({ cards: { 2: { player: ANNA } } });
    for (const figure of ADVERSARIES) {
      const gate = evaluatePlacementGate({
        board: stateBoardToLoopBoard(mirrored),
        slotIndex: 2,
        candidate: figure,
        contested: true,
        ownOccupied: false,
        opposingMembers: [anna],
      });
      expect(gate.legal, figure.id).toBe(mayContestFigures(figure, anna));
    }
  });
});

describe('own-stack additions are gated by coexistence alone (RISE-0MW6M3LBD001PDSW)', () => {
  /** Robert Emmet (1778–1803, adult window 1798–1803, death 1803). */
  const EMMET = 'robert-emmet';
  /** Dónall Ó Conaill (1775–1847, adult window 1795–1847, death 1847). */
  const OCONAILL = 'daniel-oconnell';
  /** Sir Robert Peel (1788–1850, adult window 1808–1850, death 1850), adversary. */
  const PEEL = 'sir-robert-peel';
  /** Anne Devlin (1778–1851, adult window 1798–1851, death 1851). */
  const DEVLIN = 'anne-devlin';
  /** Thomas Francis Meagher (1823–1867, adult window 1843–1867) — cannot join Emmet. */
  const MEAGHER = 'thomas-francis-meagher';

  /** A board slot carrying a multi-member player and/or adversary stack. */
  function slotWithStacks(
    slot: BoardSlot,
    playerIds: readonly string[],
    adversaryIds: readonly string[],
  ): BoardSlot {
    return {
      ...slot,
      player: playerIds.map((id) => {
        const figure = spirit(id);
        return { spiritId: figure.id, eraId: figure.eraId, year: figure.dateRange.from };
      }),
      adversary: adversaryIds.map((id) => {
        const figure = adversary(id);
        return { adversaryId: figure.id, eraId: figure.eraId };
      }),
    };
  }

  /** Build a state with per-slot player/adversary stacks plus the supplied hands. */
  function stackedBoardState(options: {
    readonly cards: Readonly<Record<number, { player?: readonly string[]; adversary?: readonly string[] }>>;
    readonly hand?: readonly string[];
    readonly adversaryHand?: readonly string[];
  }): RisingState {
    const base = createInitialState({
      drawDeck: [],
      adversaryDeck: [],
      startingHand: [...(options.hand ?? [])],
      adversaryHand: [...(options.adversaryHand ?? [])],
    });
    const board = Array.from({ length: BOARD_SLOT_COUNT }, (_, index) => {
      const spec = options.cards[index];
      return spec
        ? slotWithStacks(base.board[index], spec.player ?? [], spec.adversary ?? [])
        : base.board[index];
    });
    return { ...base, board, phase: 'place' };
  }

  /** The representative death year of each side's slot, read from the final board. */
  function rowYears(state: RisingState): readonly number[] {
    const board = stateBoardToLoopBoard(state);
    return Array.from({ length: BOARD_SLOT_COUNT }, (_, slot) => {
      const member = board.cards
        .filter((card) => card.slotIndex === slot)
        .reduce<number | null>(
          (latest, card) => (latest === null || card.deathYear > latest ? card.deathYear : latest),
          null,
        );
      return member ?? Number.NaN;
    });
  }

  /**
   * The reported reproduction: Emmet and Ó Conaill already share the player's
   * slot 3, Peel holds slot 4, and Anne Devlin is in hand. Her adult window
   * (1798–1851) overlaps both stack members, so she may join the stack — the
   * row then reads 1851 → 1850 left to right, which the accepted trade-off
   * allows.
   */
  function reproductionState(): RisingState {
    return stackedBoardState({
      cards: {
        3: { player: [EMMET, OCONAILL] },
        4: { adversary: [PEEL] },
      },
      hand: [DEVLIN, MEAGHER],
    });
  }

  it('lands Devlin on the player stack in slot 3 and leaves 1851 -> 1850', () => {
    const state = reproductionState();
    // The gate accepts the addition on coexistence alone.
    expect(canPlaceFromHand(state, DEVLIN, 3).legal).toBe(true);
    const played = applyPlay(state, DEVLIN, 3);
    expect(played.result.legal).toBe(true);
    // She lands on the stack (stack order is the deterministic play order).
    expect(played.state.board[3].player.map((member) => member.spiritId)).toContain(DEVLIN);
    expect(stackDepth(played.state.board, 3, 'player')).toBe(3);
    // The row reads 1851 (Devlin's latest member) then 1850 (Peel) left to right.
    const years = rowYears(played.state);
    expect(years[3]).toBe(deathYear(spirit(DEVLIN)));
    expect(years[4]).toBe(deathYear(adversary(PEEL)));
    expect(years.slice(3, 5)).toEqual([1851, 1850]);
  });

  it('still refuses a card that cannot join the stack (coexistence unchanged)', () => {
    // Meagher's adult window (1843–1867) never meets Emmet's (1798–1803), so the
    // addition is refused by the coexistence rule — not by a neighbour's date.
    const state = reproductionState();
    const result = canPlaceFromHand(state, MEAGHER, 3);
    expect(result.legal).toBe(false);
    const reason = result.legal ? '' : result.reason;
    expect(reason).toContain('Thomas Francis Meagher');
    expect(reason).toContain('Robert Emmet');
    expect(reason).toContain('could not have been alive at the same time');
  });

  it('extends the adversary own stack by the same shape (symmetric exemption)', () => {
    // Wickham (d. 1840) and Peel (d. 1850) hold the adversary's slot 3; Smith
    // O'Brien (d. 1864) sits in slot 4, so the row is in order (1850 -> 1864).
    // Trevelyan (d. 1886, adult 1827–1886) overlaps both members but dies
    // after the right neighbour — refused under the old rule, legal now.
    const state = stackedBoardState({
      cards: {
        3: { adversary: ['william-wickham', PEEL] },
        4: { player: ['william-smith-obrien'] },
      },
      adversaryHand: ['charles-trevelyan'],
    });
    expect(rangeYearsSubset(rowYears(state), [3, 4])).toEqual([1850, 1864]);
    const played = transition(state, {
      type: 'adversary-play',
      slotIndex: 3,
      placement: {
        adversaryId: 'charles-trevelyan',
        eraId: adversary('charles-trevelyan').eraId,
      },
    });
    expect(played.result.legal).toBe(true);
    expect(played.state.board[3].adversary.map((member) => member.adversaryId)).toContain(
      'charles-trevelyan',
    );
    const years = rowYears(played.state);
    expect(years.slice(3, 5)).toEqual([1886, 1864]);
  });

  it('counts an unresolved own card as occupying the slot (raw occupancy, no ordering check)', () => {
    // The player's slot 1 holds a card whose id is outside the roster, so it
    // resolves to no `ownMembers` entry — but it still occupies the slot. Devlin
    // (d. 1851) would pass Emmet (d. 1803) in slot 2, so an inferred empty slot
    // would refuse her; the raw occupancy flag skips the ordering check and she
    // is legal.
    const base = createInitialState({ drawDeck: [], startingHand: [DEVLIN] });
    const board = base.board.map((slot, index) => {
      if (index === 1) {
        return {
          ...slot,
          player: [{ spiritId: 'ghost-spirit', eraId: 'era-1', year: 1400 }],
        };
      }
      if (index === 2) {
        const emmet = spirit(EMMET);
        return {
          ...slot,
          player: [{ spiritId: emmet.id, eraId: emmet.eraId, year: emmet.dateRange.from }],
        };
      }
      return slot;
    });
    const state: RisingState = { ...base, board, phase: 'place' };
    expect(canPlaceFromHand(state, DEVLIN, 1).legal).toBe(true);
  });
});

/** The subset of a row in the given slot order (helper for the adversary mirror). */
function rangeYearsSubset(years: readonly number[], slots: readonly number[]): readonly number[] {
  return slots.map((slot) => years[slot]);
}

// ── Moment candidates through the single placement gate ────────────────────
//
// Red-pinned with `it.fails` for the slot-bound moment contract
// (RISE-0MX0J5QPK006FPCE). A moment is presented to the one gate through
// `momentGateFigure` with the single-year window `[year, year]`; the gate
// refuses it in an enemy-held slot (a moment cannot contest), allows it to open
// an empty slot in timeline order or join its owner's slot, and reads the
// moment's year in the combined ordering.

interface MomentGateFigureShape {
  readonly name: string;
  readonly dateRange: { readonly from: number; readonly to: number };
}

function momentGateFigure(moment: ContractMomentCard): MomentGateFigureShape {
  const helper = (
    contentModule as unknown as {
      readonly momentGateFigure?: (card: unknown) => MomentGateFigureShape;
    }
  ).momentGateFigure;
  if (typeof helper !== 'function') {
    throw new Error('momentGateFigure is not exported from TheRisingContent yet.');
  }
  return helper(moment);
}

function momentYear(card: (typeof MOMENT_CARDS)[number]): number {
  const year = (card as unknown as { readonly year?: unknown }).year;
  if (typeof year !== 'number') {
    throw new Error(`Moment "${card.id}" does not carry a numeric year yet.`);
  }
  return year;
}

describe('TheRisingPlacementGate — moment candidates (AC2)', () => {
  it('refuses a moment in an enemy-held slot and allows its owner’s slot', () => {
    const enemyHeld = boardState({ cards: { 2: { adversary: ADVERSARY_CHAMPION_ID } } });
    const enemyBoard = stateBoardToLoopBoard(enemyHeld);
    expect(
      evaluatePlacementGate({
        board: enemyBoard,
        slotIndex: 2,
        candidate: momentGateFigure(BOOST_MOMENT) as never,
        contested: true,
        ownOccupied: false,
        opposingMembers: [adversary(ADVERSARY_CHAMPION_ID)],
      }).legal,
    ).toBe(false);

    const ownSlot = boardState({ cards: { 2: { player: CHAMPION_ID } } });
    const ownBoard = stateBoardToLoopBoard(ownSlot);
    expect(
      evaluatePlacementGate({
        board: ownBoard,
        slotIndex: 2,
        candidate: momentGateFigure(BOOST_MOMENT) as never,
        contested: false,
        ownOccupied: true,
        opposingMembers: [],
        ownMembers: [spirit(CHAMPION_ID)],
      }).legal,
    ).toBe(true);

    // A contested slot the owner already holds may be joined (the named-enemy
    // debuff applies there).
    const contestedOwner = boardState({
      cards: { 2: { player: CHAMPION_ID, adversary: REDUCED_ADVERSARY_ID } },
    });
    const contestedBoard = stateBoardToLoopBoard(contestedOwner);
    expect(
      evaluatePlacementGate({
        board: contestedBoard,
        slotIndex: 2,
        candidate: momentGateFigure(REDUCE_MOMENT) as never,
        contested: true,
        ownOccupied: true,
        opposingMembers: [adversary(REDUCED_ADVERSARY_ID)],
        ownMembers: [spirit(CHAMPION_ID)],
      }).legal,
    ).toBe(true);
  });

  it('gates a moment’s own-slot join on its single-year window', () => {
    const state = boardState({ cards: { 2: { player: CHAMPION_ID } } });
    const board = stateBoardToLoopBoard(state);
    // Champion's adult window is [1173, 1224]; a 1150 moment cannot join.
    expect(
      evaluatePlacementGate({
        board,
        slotIndex: 2,
        candidate: momentGateFigure(EARLY_MOMENT) as never,
        contested: false,
        ownOccupied: true,
        opposingMembers: [],
        ownMembers: [spirit(CHAMPION_ID)],
      }).legal,
    ).toBe(false);
  });

  it('reads the moment’s year in the combined timeline ordering', () => {
    // Champion dies 1224 in slot 3: a 1250 moment in slot 1 is out of order,
    // a 1150 moment in slot 1 is in order.
    const rightBoard = stateBoardToLoopBoard(
      boardState({ cards: { 3: { player: CHAMPION_ID } } }),
    );
    expect(
      evaluatePlacementGate({
        board: rightBoard,
        slotIndex: 1,
        candidate: momentGateFigure(LATE_MOMENT) as never,
        contested: false,
        ownOccupied: false,
        opposingMembers: [],
      }).legal,
    ).toBe(false);
    expect(
      evaluatePlacementGate({
        board: rightBoard,
        slotIndex: 1,
        candidate: momentGateFigure(EARLY_MOMENT) as never,
        contested: false,
        ownOccupied: false,
        opposingMembers: [],
      }).legal,
    ).toBe(true);

    // A 1150 moment right of the 1224 champion breaks left → right order.
    const leftBoard = stateBoardToLoopBoard(
      boardState({ cards: { 0: { player: CHAMPION_ID } } }),
    );
    expect(
      evaluatePlacementGate({
        board: leftBoard,
        slotIndex: 2,
        candidate: momentGateFigure(EARLY_MOMENT) as never,
        contested: false,
        ownOccupied: false,
        opposingMembers: [],
      }).legal,
    ).toBe(false);
  });

  it('routes canPlaceFromHand for a moment to the same gate verdicts', () => {
    const moment = MOMENT_CARDS.find((card) => card.id === 'moment-strongbow-waterford')!;
    const year = momentYear(moment);
    const ally = ROSTER.spirits.find(
      (figure) => figure.dateRange.from + 20 <= year && year <= figure.dateRange.to,
    );
    const enemy = ADVERSARIES.find(
      (figure) => figure.dateRange.from + 20 <= year && year <= figure.dateRange.to,
    );
    expect(ally, `no spirit is alive at the moment year ${year}`).toBeDefined();
    expect(enemy, `no adversary is alive at the moment year ${year}`).toBeDefined();

    const ownState = boardState({
      cards: { 2: { player: ally!.id } },
      hand: [moment.id],
    });
    expect(canPlaceFromHand(ownState, moment.id, 2).legal).toBe(true);

    const enemyState = boardState({
      cards: { 2: { adversary: enemy!.id } },
      hand: [moment.id],
    });
    expect(canPlaceFromHand(enemyState, moment.id, 2).legal).toBe(false);
  });
});

// ── The contested gate reads the whole opposing stack (RISE-0MY67343I006PUSX) ──
//
// A contested slot is a face-off against the opposing **stack**, so a play must
// coexist with every resolvable member of it — not just the top card. A card
// that meets only the top of a stacked opposing slot could never form a face-off
// the resolver accepts (`stacksCannotCoexist` voids it), which is the reported
// "Face-Off failed" defect (parent RISE-0MVWXDQ16003427T's follow-up,
// RISE-0MY64VLOY006PHWN AC1/AC4).

describe('TheRisingPlacementGate — the contested gate reads the whole opposing stack (RISE-0MY67343I006PUSX)', () => {
  /** Henry II of England (adult 1153–1189) — the **buried** adversary member. */
  const HENRY_II = 'henry-ii';
  /** John, King of England (adult 1186–1216) — the adversary **top** card. */
  const KING_JOHN = 'king-john';
  /** Hugh de Lacy (adult 1196–1243) — meets King John but not the buried Henry II. */
  const HUGH_DE_LACY = 'hugh-de-lacy';

  /** A state whose slot 2 carries the named stacks, in bottom → top order. */
  function stateWithStacks(options: {
    readonly adversaryIds?: readonly string[];
    readonly playerIds?: readonly string[];
    readonly hand?: readonly string[];
  }): RisingState {
    const base = createInitialState({
      drawDeck: [],
      adversaryDeck: [],
      startingHand: [...(options.hand ?? [])],
    });
    const board = base.board.map((slot, index) =>
      index === 2
        ? {
            ...slot,
            player: (options.playerIds ?? []).map((id) => {
              const figure = spirit(id);
              return { spiritId: figure.id, eraId: figure.eraId, year: figure.dateRange.from };
            }),
            adversary: (options.adversaryIds ?? []).map((id) => {
              const figure = adversary(id);
              return { adversaryId: figure.id, eraId: figure.eraId };
            }),
          }
        : slot,
    );
    return { ...base, board, phase: 'place' };
  }

  it('names the buried opposing member through findPlayCoexistenceConflict', () => {
    const conflict = findPlayCoexistenceConflict({
      play: [spirit(HUGH_DE_LACY)],
      opposingMembers: [adversary(HENRY_II), adversary(KING_JOHN)],
      contested: true,
    });
    expect(conflict).toEqual({
      card: spirit(HUGH_DE_LACY),
      other: adversary(HENRY_II),
      scope: 'contest',
    });
  });

  it('scans the opposing stack bottom → top, so the blocking member is deterministic', () => {
    // Máire Rua O'Brien (adult 1635–1686) meets neither Robert Devereux
    // (1585–1601) nor Edward Carson (1874–1916); the first member in the
    // supplied bottom → top order is the one named.
    const bottomFirst = findPlayCoexistenceConflict({
      play: [spirit('maire-rua-obrien')],
      opposingMembers: [adversary('robert-devereux-essex'), adversary(CARSON)],
      contested: true,
    });
    expect(bottomFirst?.other).toEqual(adversary('robert-devereux-essex'));
    const reversed = findPlayCoexistenceConflict({
      play: [spirit('maire-rua-obrien')],
      opposingMembers: [adversary(CARSON), adversary('robert-devereux-essex')],
      contested: true,
    });
    expect(reversed?.other).toEqual(adversary(CARSON));
  });

  it('refuses a card that meets the top card but not a buried opposing member', () => {
    const state = stateWithStacks({
      adversaryIds: [HENRY_II, KING_JOHN],
      hand: [HUGH_DE_LACY],
    });
    // The top card alone admits the play — the buried member is the blocker.
    const topOnly = evaluatePlacementGate({
      board: stateBoardToLoopBoard(state),
      slotIndex: 2,
      candidate: spirit(HUGH_DE_LACY),
      contested: true,
      ownOccupied: false,
      opposingMembers: [adversary(KING_JOHN)],
    });
    expect(topOnly.legal).toBe(true);

    const played = applyPlay(state, HUGH_DE_LACY, 2);
    expect(played.result.legal).toBe(false);
    if (played.result.legal) throw new Error('expected the widened gate to refuse the play');
    expect(played.result.reason).toContain('Henry II');
    expect(played.result.reason).toContain('Hugh de Lacy');
    expect(canPlaceFromHand(state, HUGH_DE_LACY, 2)).toEqual(played.result);
    // Nothing is placed.
    expect(played.state).toBe(state);
    expect(stackMembers(played.state.board, 2, 'player')).toEqual([]);
  });

  it('refuses a play whose playmate meets only the top card of the opposing stack', () => {
    // Aodh Mór Ó Néill (adult 1570–1616) and Máire Rua O'Brien (1635–1686)
    // need not coexist with each other in a face-off (RISE-0MVXY2465002GQP8),
    // but each must coexist with every opposing member. The buried Robert
    // Devereux (1585–1601) blocks Máire while the top James Ussher admits both.
    const state = stateWithStacks({
      adversaryIds: ['robert-devereux-essex', 'james-ussher'],
      hand: ['hugh-oneill', 'maire-rua-obrien'],
    });
    const result = canPlaceFromHand(state, ['hugh-oneill', 'maire-rua-obrien'], 2);
    expect(result.legal).toBe(false);
    if (result.legal) throw new Error('expected the buried member to refuse the play');
    expect(result.reason).toContain('Robert Devereux');
  });

  it('reads every resolvable member while an unresolvable opposing id stays contestable', () => {
    // A legacy unresolvable top over a resolvable buried non-contemporary: the
    // buried member still refuses the play, and the unknown occupant adds no
    // conflict of its own.
    const mixed = stateWithStacks({ hand: [HUGH_DE_LACY] });
    const withLegacyTop: RisingState = {
      ...mixed,
      board: mixed.board.map((slot, index) =>
        index === 2
          ? {
              ...slot,
              adversary: [
                { adversaryId: HENRY_II, eraId: 'norman-lordship' },
                { adversaryId: 'legacy-unknown-foe', eraId: 'norman-lordship' },
              ],
            }
          : slot,
      ),
    };
    const refused = canPlaceFromHand(withLegacyTop, HUGH_DE_LACY, 2);
    expect(refused.legal).toBe(false);
    if (refused.legal) throw new Error('expected the resolvable buried member to refuse');
    expect(refused.reason).toContain('Henry II');

    // Only unresolvable opposing ids: nothing can be proven impossible, so the
    // slot stays contestable (the defensive convention).
    const unknownOnly: RisingState = {
      ...mixed,
      board: mixed.board.map((slot, index) =>
        index === 2
          ? {
              ...slot,
              adversary: [
                { adversaryId: 'legacy-unknown-a', eraId: 'norman-lordship' },
                { adversaryId: 'legacy-unknown-b', eraId: 'norman-lordship' },
              ],
            }
          : slot,
      ),
    };
    expect(canPlaceFromHand(unknownOnly, HUGH_DE_LACY, 2).legal).toBe(true);
  });
});
