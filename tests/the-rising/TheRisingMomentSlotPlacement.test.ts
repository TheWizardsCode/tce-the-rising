/**
 * 1916: The Rising — slot-bound moment placement contract
 * (RISE-0MX0J5QPK006FPCE, parent RISE-0MX0HMVWT002YPMC).
 *
 * These specs pin the placement half of the slot-bound moment mechanic
 * **before** its implementation slices land — every spec is red-pinned with
 * `it.fails` per the repo's test-first convention (RISE-0MV5QQZDD00112QN) and
 * flips to `it` when the slice ships.
 *
 * The contract pinned here:
 *
 * - every one of the 24 shipped moment cards carries a positive integer
 *   `year`, and `validateMomentCards` rejects a missing (`missing-year`) or
 *   malformed (`invalid-year`) year;
 * - a moment's placement window is the single year `[year, year]` with no
 *   +20 adult offset (`momentGateFigure`), and its timeline death year is that
 *   same year;
 * - the placement-gate outcomes: an empty slot may be opened, the owner's slot
 *   may be joined (including a contested slot the owner already holds), and an
 *   enemy-held slot is refused (a moment cannot contest);
 * - the combined timeline ordering reads the moment's year on an empty-slot
 *   opening;
 * - the one-moment-per-slot cap (across both sides) holds;
 * - the player and adversary `play-moment` / `adversary-play-moment` events
 *   target a `slotIndex` and store the moment on the slot's owning side as
 *   `playerMomentId` / `adversaryMomentId`;
 * - the hand context menu offers "Play to slot N" for a moment's gate-legal
 *   slots (the existing placement surface routing).
 *
 * @module tests/the-rising/TheRisingMomentSlotPlacement.test
 */

import { describe, expect, it } from 'vitest';

import * as contentModule from '../../src/TheRisingContent';
import {
  ADVERSARIES,
  MOMENT_CARDS,
  ROSTER,
  SOURCES,
  SPIRITS,
  adultWindowFromYears,
  deathYear,
  validateMomentCards,
  type MomentCard,
} from '../../src/TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  createInitialState,
  transition,
  type BoardSlot,
  type RisingEvent,
  type RisingState,
} from '../../src/TheRisingState';
import type { GateFigure } from '../../src/TheRisingRules';
import {
  buildHandCardMenu,
  type ContextMenuRendererFacts,
} from '../../src/TheRisingContextMenu';
import {
  ADVERSARY_BOOST_MOMENT,
  ADVERSARY_CHAMPION_ID,
  BOOST_MOMENT,
  CHAMPION_ID,
  EARLY_MOMENT,
  LATE_MOMENT,
  REDUCE_MOMENT,
  REDUCED_ADVERSARY_ID,
  SECOND_BOOST_MOMENT,
  type ContractMomentCard,
} from './momentFixtures';

/** The slot-bound moment fields the new state shape adds to a board slot. */
interface MomentSlotFields {
  readonly playerMomentId?: string;
  readonly adversaryMomentId?: string;
}

type MomentSlot = BoardSlot & MomentSlotFields;

/** Read a slot's slot-bound moment fields through the contract shape. */
function momentSlot(state: RisingState, slotIndex: number): MomentSlot {
  return state.board[slotIndex] as MomentSlot;
}

/** The `play-moment` / `adversary-play-moment` slot-targeted event shape. */
function playMomentEvent(
  type: 'play-moment' | 'adversary-play-moment',
  momentId: string,
  slotIndex: number,
): RisingEvent {
  return { type, momentId, slotIndex } as unknown as RisingEvent;
}

function spiritPlacement(id: string): { spiritId: string; eraId: string; year: number } {
  const figure = ROSTER.spirits.find((candidate) => candidate.id === id);
  if (!figure) throw new Error(`Unknown spirit: ${id}`);
  return { spiritId: figure.id, eraId: figure.eraId, year: figure.dateRange.from };
}

function adversaryPlacement(id: string): { adversaryId: string; eraId: string } {
  const figure = ADVERSARIES.find((candidate) => candidate.id === id);
  if (!figure) throw new Error(`Unknown adversary: ${id}`);
  return { adversaryId: figure.id, eraId: figure.eraId };
}

/** A state pinned to an exact board shape and hands (placement fixtures). */
function stateWith(options: {
  readonly cards?: Readonly<Record<number, { player?: string; adversary?: string }>>;
  readonly hand?: readonly string[];
  readonly adversaryHand?: readonly string[];
}): RisingState {
  const base = createInitialState({
    seed: 'moment-slot-placement',
    drawDeck: [],
    adversaryDeck: [],
    startingHand: [...(options.hand ?? [])],
    adversaryHand: [...(options.adversaryHand ?? [])],
    spiritMoments: [],
    adversaryMoments: [],
  });
  const board = Array.from({ length: BOARD_SLOT_COUNT }, (_, index) => {
    const pinned = options.cards?.[index];
    return {
      ...base.board[index]!,
      player: pinned?.player ? [spiritPlacement(pinned.player)] : [],
      adversary: pinned?.adversary ? [adversaryPlacement(pinned.adversary)] : [],
    };
  });
  return { ...base, board, phase: 'place' };
}

/** The `momentGateFigure` helper the content slice adds (loose shim). */
function momentGateFigure(moment: ContractMomentCard): GateFigure {
  const helper = (
    contentModule as unknown as {
      readonly momentGateFigure?: (card: MomentCard) => GateFigure;
    }
  ).momentGateFigure;
  if (typeof helper !== 'function') {
    throw new Error('momentGateFigure is not exported from TheRisingContent yet.');
  }
  return helper(moment);
}

/** The curated year of a shipped moment card. */
function momentYear(card: MomentCard): number {
  const year = (card as unknown as { readonly year?: unknown }).year;
  if (typeof year !== 'number') {
    throw new Error(`Moment "${card.id}" does not carry a numeric year yet.`);
  }
  return year;
}

describe('moment slot placement — content year contract (AC2)', () => {
  it.fails('gives every one of the 24 shipped moment cards a positive integer year', () => {
    expect(MOMENT_CARDS).toHaveLength(24);
    for (const card of MOMENT_CARDS) {
      const year = momentYear(card);
      expect(Number.isInteger(year), `moment "${card.id}" year is not an integer`).toBe(true);
      expect(year, `moment "${card.id}" year is not positive`).toBeGreaterThan(0);
    }
  });

  it.fails('validateMomentCards rejects a moment card with a missing year (missing-year)', () => {
    const deck = MOMENT_CARDS.map((card) => ({ ...card }));
    const first = deck[0]!;
    delete (first as unknown as { year?: number }).year;

    const result = validateMomentCards(deck, SPIRITS, ADVERSARIES, SOURCES);
    expect(result.ok).toBe(false);
    expect(
      result.errors.some(
        (error) => (error.code as string) === 'missing-year' && error.momentId === first.id,
      ),
    ).toBe(true);
  });

  it.fails('validateMomentCards rejects a malformed year (invalid-year)', () => {
    for (const malformed of [1170.5, Number.NaN, '1170']) {
      const deck = MOMENT_CARDS.map((card) => ({ ...card }));
      const first = deck[0]!;
      (first as unknown as { year: unknown }).year = malformed;

      const result = validateMomentCards(deck, SPIRITS, ADVERSARIES, SOURCES);
      expect(result.ok, `malformed year ${String(malformed)} was accepted`).toBe(false);
      expect(
        result.errors.some(
          (error) => (error.code as string) === 'invalid-year' && error.momentId === first.id,
        ),
        `malformed year ${String(malformed)} did not report invalid-year`,
      ).toBe(true);
    }
  });
});

describe('moment slot placement — the single-year window [year, year] (AC2)', () => {
  it.fails('presents a moment to the placement gate with no +20 adult offset', () => {
    const gateFigure = momentGateFigure(BOOST_MOMENT);
    const window = adultWindowFromYears(gateFigure.dateRange.from, gateFigure.dateRange.to);
    expect(window).toEqual({ from: BOOST_MOMENT.year, to: BOOST_MOMENT.year });
    // The timeline ordering key reads the same year.
    expect(deathYear(gateFigure)).toBe(BOOST_MOMENT.year);
  });
});

describe('moment slot placement — gate outcomes (AC2)', () => {
  it.fails('opens an empty slot when the moment is in hand (no figure required)', () => {
    const state = stateWith({ hand: [BOOST_MOMENT.id] });
    const played = transition(state, playMomentEvent('play-moment', BOOST_MOMENT.id, 2), [
      BOOST_MOMENT,
    ]);
    expect(played.result.legal).toBe(true);
    expect(momentSlot(played.state, 2).playerMomentId).toBe(BOOST_MOMENT.id);
    expect(played.state.hand).not.toContain(BOOST_MOMENT.id);
  });

  it.fails('joins the owner’s slot, including a contested slot the owner already holds', () => {
    const ownOnly = stateWith({ cards: { 2: { player: CHAMPION_ID } }, hand: [BOOST_MOMENT.id] });
    const joined = transition(ownOnly, playMomentEvent('play-moment', BOOST_MOMENT.id, 2), [
      BOOST_MOMENT,
    ]);
    expect(joined.result.legal).toBe(true);
    expect(momentSlot(joined.state, 2).playerMomentId).toBe(BOOST_MOMENT.id);

    // A contested slot the player already holds is still the owner's slot.
    const contested = stateWith({
      cards: { 2: { player: CHAMPION_ID, adversary: REDUCED_ADVERSARY_ID } },
      hand: [REDUCE_MOMENT.id],
    });
    const contestedPlay = transition(
      contested,
      playMomentEvent('play-moment', REDUCE_MOMENT.id, 2),
      [REDUCE_MOMENT],
    );
    expect(contestedPlay.result.legal).toBe(true);
    expect(momentSlot(contestedPlay.state, 2).playerMomentId).toBe(REDUCE_MOMENT.id);
  });

  it.fails('refuses an enemy-held slot (a moment cannot contest)', () => {
    // Control: the same moment opens an empty slot (so the refusal below is
    // the enemy-held rule, not a blanket rejection of the event).
    const open = transition(
      stateWith({ hand: [BOOST_MOMENT.id] }),
      playMomentEvent('play-moment', BOOST_MOMENT.id, 2),
      [BOOST_MOMENT],
    );
    expect(open.result.legal).toBe(true);

    const state = stateWith({
      cards: { 2: { adversary: ADVERSARY_CHAMPION_ID } },
      hand: [BOOST_MOMENT.id],
    });
    const refused = transition(state, playMomentEvent('play-moment', BOOST_MOMENT.id, 2), [
      BOOST_MOMENT,
    ]);
    expect(refused.result.legal).toBe(false);
    expect(momentSlot(refused.state, 2).playerMomentId).toBeUndefined();
    expect(refused.state.hand).toContain(BOOST_MOMENT.id);
  });

  it.fails('refuses a moment whose year does not coexist with the owner’s stack', () => {
    // Control: a 1200 moment does join the champion's slot (adult window
    // [1173, 1224]); the 1150 moment below does not.
    const joined = transition(
      stateWith({ cards: { 2: { player: CHAMPION_ID } }, hand: [BOOST_MOMENT.id] }),
      playMomentEvent('play-moment', BOOST_MOMENT.id, 2),
      [BOOST_MOMENT],
    );
    expect(joined.result.legal).toBe(true);

    const state = stateWith({ cards: { 2: { player: CHAMPION_ID } }, hand: [EARLY_MOMENT.id] });
    const refused = transition(state, playMomentEvent('play-moment', EARLY_MOMENT.id, 2), [
      EARLY_MOMENT,
    ]);
    expect(refused.result.legal).toBe(false);
  });

  it.fails('reads the moment’s year in the combined timeline ordering for an empty slot', () => {
    // Champion dies 1224. A 1250 moment in slot 1 would sit left of it out of
    // order; a 1150 moment in slot 1 is in order.
    const board = { 3: { player: CHAMPION_ID } };
    const late = transition(
      stateWith({ cards: board, hand: [LATE_MOMENT.id] }),
      playMomentEvent('play-moment', LATE_MOMENT.id, 1),
      [LATE_MOMENT],
    );
    expect(late.result.legal).toBe(false);

    const early = transition(
      stateWith({ cards: board, hand: [EARLY_MOMENT.id] }),
      playMomentEvent('play-moment', EARLY_MOMENT.id, 1),
      [EARLY_MOMENT],
    );
    expect(early.result.legal).toBe(true);

    // A 1150 moment right of the 1224 champion breaks the left → right order.
    const leftViolation = transition(
      stateWith({ cards: { 0: { player: CHAMPION_ID } }, hand: [EARLY_MOMENT.id] }),
      playMomentEvent('play-moment', EARLY_MOMENT.id, 2),
      [EARLY_MOMENT],
    );
    expect(leftViolation.result.legal).toBe(false);
  });
});

describe('moment slot placement — one-per-slot cap and both sides (AC1)', () => {
  it.fails('allows only one moment per slot, across both sides', () => {
    const state = stateWith({
      hand: [BOOST_MOMENT.id, SECOND_BOOST_MOMENT.id],
      adversaryHand: [ADVERSARY_BOOST_MOMENT.id],
    });
    const first = transition(state, playMomentEvent('play-moment', BOOST_MOMENT.id, 2), [
      BOOST_MOMENT,
      SECOND_BOOST_MOMENT,
    ]);
    expect(first.result.legal).toBe(true);

    const second = transition(
      first.state,
      playMomentEvent('play-moment', SECOND_BOOST_MOMENT.id, 2),
      [BOOST_MOMENT, SECOND_BOOST_MOMENT],
    );
    expect(second.result.legal).toBe(false);
    expect(momentSlot(second.state, 2).playerMomentId).toBe(BOOST_MOMENT.id);

    // The enemy may not put a second moment on the same slot either.
    const enemy = transition(
      first.state,
      playMomentEvent('adversary-play-moment', ADVERSARY_BOOST_MOMENT.id, 2),
      [ADVERSARY_BOOST_MOMENT],
    );
    expect(enemy.result.legal).toBe(false);
  });

  it.fails('places the adversary’s moment on its own side of the slot', () => {
    const state = stateWith({ adversaryHand: [ADVERSARY_BOOST_MOMENT.id] });
    const played = transition(
      state,
      playMomentEvent('adversary-play-moment', ADVERSARY_BOOST_MOMENT.id, 2),
      [ADVERSARY_BOOST_MOMENT],
    );
    expect(played.result.legal).toBe(true);
    expect(momentSlot(played.state, 2).adversaryMomentId).toBe(ADVERSARY_BOOST_MOMENT.id);
    expect(played.state.adversaryHand).not.toContain(ADVERSARY_BOOST_MOMENT.id);
  });
});

describe('moment slot placement — context-menu play-to-slot routing (AC1)', () => {
  it.fails('offers Play to slot N for a moment’s gate-legal slots only', () => {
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

    const renderer: ContextMenuRendererFacts = {
      eraTitleFor: (eraId) => ROSTER.eras.find((era) => era.id === eraId)?.title ?? eraId,
    };
    const state = stateWith({
      cards: {
        2: { player: ally!.id },
        3: { adversary: enemy!.id },
      },
      hand: [moment.id],
    });

    const menu = buildHandCardMenu(0, state, renderer);
    expect(menu).not.toBeNull();
    const playSlots = (menu?.actions ?? [])
      .filter((action) => action.kind === 'play-to-slot')
      .map((action) => action.slotIndex);
    expect(playSlots).toContain(2);
    expect(playSlots).not.toContain(3);
  });
});
