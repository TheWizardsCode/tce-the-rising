/**
 * 1916: The Rising — batch-discard fixture validation (RISE-0MW3UHJEE009IKCN).
 *
 * The multi-card-discard slices (RISE-0MW0VJGYW006N3LQ) read their hand, their
 * carried set and their expected post-discard state from
 * {@link ./discardBatchFixtures} instead of re-declaring them. That only holds
 * if the fixtures themselves are honest: a hand-order typo or an
 * expected-outcome helper that echoes any order back would quietly weaken every
 * later pile-order and selection assertion instead of failing it.
 *
 * These assertions therefore pin what the fixture *promises*:
 *
 * - construction is **deterministic** — the same ids in the same hand order on
 *   every call, with no shared mutable arrays between calls;
 * - the selection helper names the expected discard set in **hand order**,
 *   whatever order the hand positions arrived in;
 * - the expected-outcome helper returns the hand, `playerDiscard` and phase the
 *   rule produces, appending in hand order;
 * - and the helper **fails** for a reversed hand order (this item's AC3) — a
 *   fixture that cannot fail pins nothing.
 *
 * No production code is touched by this item (its AC4); the module under test
 * is test tooling and this suite is its only consumer so far.
 */
import { describe, expect, it } from 'vitest';
import { RISING_PHASES } from '../../src/TheRisingState';
import {
  BATCH_DISCARD_HAND_INDEXES,
  BATCH_DISCARD_SELECTION,
  BATCH_DRAW_DECK,
  BATCH_HAND,
  BATCH_HAND_DEATH_YEARS,
  BATCH_SINGLE_CARD_SELECTION,
  DiscardBatchOrderError,
  assertDiscardSetInHandOrder,
  buildDiscardBatchState,
  expectedBatchDiscardOutcome,
  expectedDiscardOutcome,
  isInHandOrder,
  selectionFromHandIndexes,
} from './discardBatchFixtures';

/** The fixture hand sorted by death year — deliberately *not* the hand order. */
function handSortedByDeathYear(): readonly string[] {
  return [...BATCH_HAND].sort(
    (left, right) => BATCH_HAND_DEATH_YEARS[left]! - BATCH_HAND_DEATH_YEARS[right]!,
  );
}

describe('discardBatchFixtures — the shared batch-discard fixtures (RISE-0MW3UHJEE009IKCN)', () => {
  it('builds the same hand of at least three distinct cards on every construction', () => {
    const first = buildDiscardBatchState();
    const second = buildDiscardBatchState();

    expect(first.hand.length).toBeGreaterThanOrEqual(3);
    expect(new Set(first.hand).size).toBe(first.hand.length);
    expect(first.hand).toEqual(BATCH_HAND);
    expect(first.phase).toBe('idle');
    expect(first.playerDiscard).toEqual([]);
    expect(first.drawDeck).toEqual(BATCH_DRAW_DECK);

    // Repeated construction is deterministic: ids and order are identical.
    expect(second.hand).toEqual(first.hand);
    expect(second.drawDeck).toEqual(first.drawDeck);
    expect(second.seed).toBe(first.seed);
    expect(second.adversaryHand).toEqual(first.adversaryHand);

    // ...and the two states share no arrays, so one suite cannot leak into the
    // next through a mutated fixture.
    expect(second.hand).not.toBe(first.hand);
    expect(second.drawDeck).not.toBe(first.drawDeck);
  });

  it('declares distinct death years, and a hand order that death-year order would not produce', () => {
    const deathYears = BATCH_HAND.map((cardId) => BATCH_HAND_DEATH_YEARS[cardId]);

    expect(deathYears.every((year) => Number.isInteger(year))).toBe(true);
    expect(new Set(deathYears).size).toBe(deathYears.length);

    // Hand order is the fixture's own fact, not a sort of the death years: a
    // discard that followed the year order would order the pile differently.
    expect(handSortedByDeathYear()).not.toEqual(BATCH_HAND);
  });

  it('names the selected cards in hand order regardless of the order they were clicked', () => {
    const selection = selectionFromHandIndexes(BATCH_HAND, BATCH_DISCARD_HAND_INDEXES);

    // The click order was deliberately not ascending...
    expect(BATCH_DISCARD_HAND_INDEXES).not.toEqual(
      [...BATCH_DISCARD_HAND_INDEXES].sort((left, right) => left - right),
    );
    // ...but the selection is reported ascending, with the matching ids.
    expect(selection.handIndexes).toEqual([0, 2, 3]);
    expect(selection.cardIds).toEqual(['maud-gonne', 'james-stephens', 'tom-clarke']);
    expect(BATCH_DISCARD_SELECTION).toEqual(selection);

    // A selection is a proper subset here, so batch and remaining-hand
    // assertions are both meaningful.
    expect(selection.cardIds.length).toBeLessThan(BATCH_HAND.length);
  });

  it('expects the hand, pile and phase a batch discard produces, appending in hand order', () => {
    const state = buildDiscardBatchState();
    const expected = expectedDiscardOutcome(state, BATCH_DISCARD_SELECTION.cardIds);

    expect(expected.hand).toEqual(['anna-parnell']);
    expect(expected.playerDiscard).toEqual(BATCH_DISCARD_SELECTION.cardIds);
    expect(expected.phase).toBe('discard');
    expect(RISING_PHASES).toContain(expected.phase);

    // The pile order is the hand order, never the death-year-sorted one.
    const byYear = [...BATCH_DISCARD_SELECTION.cardIds].sort(
      (left, right) => BATCH_HAND_DEATH_YEARS[left]! - BATCH_HAND_DEATH_YEARS[right]!,
    );
    expect(expected.playerDiscard).not.toEqual(byYear);

    // The shorthand helper describes the same outcome for the canonical
    // fixture, so a suite can assert without building its own state.
    expect(expectedBatchDiscardOutcome()).toEqual(expected);

    // The expected post-discard hand length is the truthful `handSize` every
    // per-card record of the batch reports (parent AC3).
    expect(expected.hand.length).toBe(BATCH_HAND.length - BATCH_DISCARD_SELECTION.cardIds.length);
  });

  it('fails the expected-set helper when the hand order is reversed', () => {
    const state = buildDiscardBatchState();
    const reversed = [...BATCH_DISCARD_SELECTION.cardIds].reverse();

    expect(isInHandOrder(state.hand, reversed)).toBe(false);
    expect(() => expectedDiscardOutcome(state, reversed)).toThrow(DiscardBatchOrderError);
    expect(() => assertDiscardSetInHandOrder(state.hand, reversed)).toThrow(/hand order/);

    // Even a two-card selection is refused in reverse: the rule is about the
    // hand order the pile follows, not about the size of the batch.
    expect(() =>
      expectedDiscardOutcome(state, ['james-stephens', 'maud-gonne']),
    ).toThrow(DiscardBatchOrderError);

    // The forward order is the one the helper accepts.
    expect(isInHandOrder(state.hand, BATCH_DISCARD_SELECTION.cardIds)).toBe(true);
    expect(() =>
      assertDiscardSetInHandOrder(state.hand, BATCH_DISCARD_SELECTION.cardIds),
    ).not.toThrow();
  });

  it('refuses an empty set, a repeated card and a card the hand does not hold', () => {
    const state = buildDiscardBatchState();

    expect(() => expectedDiscardOutcome(state, [])).toThrow(DiscardBatchOrderError);
    expect(() =>
      expectedDiscardOutcome(state, ['maud-gonne', 'maud-gonne']),
    ).toThrow(/more than once/);
    expect(() =>
      expectedDiscardOutcome(state, ['fanny-parnell']),
    ).toThrow(/not in the hand/);

    expect(() => selectionFromHandIndexes(state.hand, [])).toThrow(DiscardBatchOrderError);
    expect(() => selectionFromHandIndexes(state.hand, [0, 0])).toThrow(/more than once/);
    expect(() => selectionFromHandIndexes(state.hand, [BATCH_HAND.length])).toThrow(/off the/);
  });

  it('treats a one-card discard as the one-element case of the same path', () => {
    const state = buildDiscardBatchState();
    const expected = expectedDiscardOutcome(state, BATCH_SINGLE_CARD_SELECTION.cardIds);

    expect(BATCH_SINGLE_CARD_SELECTION.handIndexes).toEqual([1]);
    expect(BATCH_SINGLE_CARD_SELECTION.cardIds).toEqual(['anna-parnell']);
    expect(expected.playerDiscard).toEqual(['anna-parnell']);
    expect(expected.hand).toEqual(['maud-gonne', 'james-stephens', 'tom-clarke']);
    expect(expected.phase).toBe('discard');
  });

  it('appends a batch behind an existing pile without reordering either', () => {
    const state = buildDiscardBatchState();
    const withPile = {
      ...state,
      playerDiscard: ['fanny-parnell', 'john-devoy'],
    };
    const expected = expectedDiscardOutcome(withPile, BATCH_DISCARD_SELECTION.cardIds);

    // The old pile is untouched and stays in front; the batch arrives in hand
    // order behind it — the pile is never reshuffled or re-sorted (parent AC2).
    expect(expected.playerDiscard).toEqual([
      'fanny-parnell',
      'john-devoy',
      ...BATCH_DISCARD_SELECTION.cardIds,
    ]);
  });
});
