/**
 * 1916: The Rising — shared batch-discard fixtures (RISE-0MW3UHJEE009IKCN).
 *
 * Parent item: **Allow discarding multiple cards at once (RISE-0MW0VJGYW006N3LQ)**.
 *
 * That feature turns the discard escape hatch from one card into "the whole
 * selection, as the turn's single action": every selected hand card leaves the
 * hand together and appends to the player's face-up discard pile **in hand
 * order**. Every slice of it — the state transition, the reversible command,
 * the pile-click path, the drag path, the transcript/event burst and the docs
 * pins — has to state the same hand, the same carried set and the same
 * post-discard state, so they read them from **this** module instead of
 * re-declaring them. Pile order and selection state can then never drift
 * between the rules, the gestures and the records.
 *
 * The acceptance criteria the fixtures serve (parent RISE-0MW0VJGYW006N3LQ):
 *
 * - **AC1 — the selection is what gets discarded** (click and drag): the
 *   selection is named in **hand order** here ({@link BATCH_DISCARD_SELECTION}),
 *   so a click path and a drag path that carry the selection produce the same
 *   expected pile; a drag of an unselected card is the one-element case
 *   ({@link BATCH_SINGLE_CARD_SELECTION}).
 * - **AC2 — one action, one undo step, deterministic pile order**: the expected
 *   pile is the hand-order append, independent of the order the cards were
 *   clicked or pressed; the fixture never offers a death-year-sorted or
 *   click-sorted alternative.
 * - **AC3 — recording stays per card and additive**: the expected post-discard
 *   hand length is the one `handSize` every per-card `discard` record of the
 *   batch must report.
 * - **This item's AC4 — no production change**: nothing here is production
 *   logic; the fixture supplies *input* (a deterministic `RisingState`) and
 *   *expectations* (hand, `playerDiscard`, phase) only.
 * - **This item's AC5 — documented**: this header names the parent item and the
 *   acceptance criteria above, and the module carries the same section
 *   documentation convention as `stackFixtures.ts` / `attritionFixtures.ts`.
 *
 * The hand is deliberately **not** sorted by death year ({@link BATCH_HAND}
 * reads 1953, 1911, 1901, 1916), and the canonical selection is deliberately
 * **not** a contiguous click order ({@link BATCH_DISCARD_HAND_INDEXES} reads
 * `2, 0, 3`): hand order is the only order the fixture pins, so a later slice
 * cannot accidentally pass by sorting.
 *
 * The fixture builds its state through the production constructor
 * ({@link createInitialState}) with explicit hands and decks — the same
 * deterministic-state convention `stackFixtures.ts` and `risingMatchHarness.ts`
 * use. It is a **state** fixture: ids only, no roster arithmetic.
 *
 * @module discardBatchFixtures
 */

import {
  createInitialState,
  type RisingPhase,
  type RisingState,
} from '../../src/TheRisingState';

/**
 * The fixture hand, in **hand order** (left → right).
 *
 * Four shipped spirits with distinct ids and distinct death years
 * ({@link BATCH_HAND_DEATH_YEARS}), deliberately not sorted by death year: the
 * last card to die (`maud-gonne`, 1953) sits leftmost while the earliest
 * (`james-stephens`, 1901) sits third, so a discard that followed death-year
 * order would produce a visibly different pile than the one
 * {@link expectedDiscardOutcome} declares.
 */
export const BATCH_HAND: readonly string[] = [
  'maud-gonne',
  'anna-parnell',
  'james-stephens',
  'tom-clarke',
];

/**
 * The fixture hand's death years, keyed by card id.
 *
 * Only a fixture fact: no expectation in this module derives pile order from it
 * (hand order does), but a suite can state the "distinct death years" property
 * of the hand from here instead of re-reading the roster.
 */
export const BATCH_HAND_DEATH_YEARS: Readonly<Record<string, number>> = {
  'maud-gonne': 1953,
  'anna-parnell': 1911,
  'james-stephens': 1901,
  'tom-clarke': 1916,
};

/**
 * The cards left in the player's draw deck once {@link BATCH_HAND} is dealt.
 *
 * Explicit and short so a later slice can draw deterministically without
 * touching the roster shuffle; the state builder passes
 * `[...BATCH_HAND, ...BATCH_DRAW_DECK]` as the draw order, because
 * {@link createInitialState} deals the explicit starting hand **from** the
 * explicit draw deck.
 */
export const BATCH_DRAW_DECK: readonly string[] = [
  'fanny-parnell',
  'john-devoy',
  'thomas-francis-meagher',
];

/** The seed the fixture state is created with (deterministic, never shuffled). */
export const BATCH_SEED = 'rising-discard-batch';

/**
 * The hand indexes of the canonical multi-card selection, in **click order**
 * (deliberately not ascending: the fixture proves the pile follows hand order,
 * not click order).
 */
export const BATCH_DISCARD_HAND_INDEXES: readonly number[] = [2, 0, 3];

/**
 * A hand selection named in hand order.
 *
 * `handIndexes` is always ascending (hand order) and `cardIds` is the matching
 * id list, so a later slice can assert a pile against `cardIds` without
 * re-deriving positions.
 */
export interface DiscardBatchSelection {
  /** The selected hand positions, ascending (hand order). */
  readonly handIndexes: readonly number[];
  /** The selected card ids, in hand order. */
  readonly cardIds: readonly string[];
}

/**
 * The hand, `playerDiscard` and phase a discard of a given set must produce —
 * the one expected outcome every batch-discard suite asserts against.
 */
export interface DiscardBatchOutcome {
  /** The remaining hand, in its original hand order. */
  readonly hand: readonly string[];
  /** The face-up discard pile, with the batch appended in hand order. */
  readonly playerDiscard: readonly string[];
  /** The phase a committed discard leaves the state in. */
  readonly phase: 'discard';
}

/**
 * Raised when a discard set cannot be the fixture's expected set: it is empty,
 * repeats a card, names a card the hand does not hold, or is not in **hand
 * order**.
 *
 * A reversed selection is the case the batch rule must not silently accept —
 * "the hand order is the discard order" (parent AC1/AC2) — so the expected-set
 * helper refuses it loudly instead of echoing an arbitrary order back as the
 * expectation.
 */
export class DiscardBatchOrderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DiscardBatchOrderError';
  }
}

/**
 * Resolve hand positions to a selection **in hand order**.
 *
 * The indexes may arrive in any order (a click sequence, a drag's start plus
 * the selection); the returned `handIndexes` and `cardIds` are both ascending /
 * hand-ordered. A hand makes no promise that a click order was ascending, and
 * the discard rule does not read one, so the helper sorts them once here rather
 * than in every suite.
 *
 * @param hand        The hand, in hand order.
 * @param handIndexes The selected positions, in any order.
 * @throws {DiscardBatchOrderError} when a position is off the hand, repeats, or
 *                                  the selection is empty.
 */
export function selectionFromHandIndexes(
  hand: readonly string[],
  handIndexes: readonly number[],
): DiscardBatchSelection {
  if (handIndexes.length === 0) {
    throw new DiscardBatchOrderError(
      'Cannot name a discard selection: the selection is empty.',
    );
  }
  const seen = new Set<number>();
  for (const index of handIndexes) {
    if (!Number.isInteger(index) || index < 0 || index >= hand.length) {
      throw new DiscardBatchOrderError(
        `Cannot name a discard selection: hand position ${index} is off the ${hand.length}-card hand.`,
      );
    }
    if (seen.has(index)) {
      throw new DiscardBatchOrderError(
        `Cannot name a discard selection: hand position ${index} appears more than once.`,
      );
    }
    seen.add(index);
  }
  const orderedIndexes = [...handIndexes].sort((left, right) => left - right);
  return {
    handIndexes: orderedIndexes,
    cardIds: orderedIndexes.map((index) => hand[index]!),
  };
}

/**
 * The canonical multi-card selection: three of the four fixture cards, in hand
 * order (`maud-gonne`, `james-stephens`, `tom-clarke`) even though it was
 * clicked `2, 0, 3`.
 */
export const BATCH_DISCARD_SELECTION: DiscardBatchSelection = selectionFromHandIndexes(
  BATCH_HAND,
  BATCH_DISCARD_HAND_INDEXES,
);

/**
 * The one-card selection — the one-element case of the same path, so a
 * single-card discard keeps its current meaning (parent AC1).
 */
export const BATCH_SINGLE_CARD_SELECTION: DiscardBatchSelection = selectionFromHandIndexes(
  BATCH_HAND,
  [1],
);

/** Options accepted by {@link buildDiscardBatchState}. */
export interface BuildDiscardBatchStateOptions {
  /**
   * The phase the state starts in. Defaults to `'idle'`; `'place'` is the other
   * phase the discard rule accepts, so a suite can build either.
   */
  readonly phase?: RisingPhase;
}

/**
 * Build the deterministic `RisingState` the batch-discard suites start from.
 *
 * The hand is exactly {@link BATCH_HAND} in hand order, the draw deck is
 * exactly {@link BATCH_DRAW_DECK}, the discard pile starts empty and the
 * adversary side is dealt nothing (batch discarding is a **player** gesture;
 * the adversary policy is out of scope, parent Constraints). Every call returns
 * a fresh state with its own arrays, so a suite may mutate nothing and still
 * see the same fixture twice.
 *
 * @param options Optional phase override (defaults to `'idle'`).
 */
export function buildDiscardBatchState(
  options: BuildDiscardBatchStateOptions = {},
): RisingState {
  return {
    ...createInitialState({
      seed: BATCH_SEED,
      drawDeck: [...BATCH_HAND, ...BATCH_DRAW_DECK],
      startingHand: [...BATCH_HAND],
      adversaryDeck: [],
      adversaryHand: [],
    }),
    phase: options.phase ?? 'idle',
  };
}

/** Whether `cardIds` names hand cards in hand order (no repeats, none missing). */
export function isInHandOrder(
  hand: readonly string[],
  cardIds: readonly string[],
): boolean {
  const positions: number[] = [];
  for (const cardId of cardIds) {
    const position = hand.indexOf(cardId);
    if (position === -1) {
      return false;
    }
    positions.push(position);
  }
  return positions.every((position, index) => index === 0 || positions[index - 1]! < position);
}

/**
 * Throw unless `cardIds` is a legal expected discard set for `hand`.
 *
 * Legal means: at least one card, every card in hand, no card repeated, and the
 * cards listed in **hand order**. That last rule is what makes the helper
 * honest — a reversed hand (`[c, b, a]`) is refused rather than reported as "a
 * discard set" whose pile order the fixture cannot pin.
 *
 * @throws {DiscardBatchOrderError} when the set is not a hand-ordered subset of
 *                                  the hand.
 */
export function assertDiscardSetInHandOrder(
  hand: readonly string[],
  cardIds: readonly string[],
): void {
  if (cardIds.length === 0) {
    throw new DiscardBatchOrderError(
      'Cannot expect a discard outcome: the discard set is empty.',
    );
  }
  const seen = new Set<string>();
  for (const cardId of cardIds) {
    if (!hand.includes(cardId)) {
      throw new DiscardBatchOrderError(
        `Cannot expect a discard outcome: "${cardId}" is not in the hand.`,
      );
    }
    if (seen.has(cardId)) {
      throw new DiscardBatchOrderError(
        `Cannot expect a discard outcome: "${cardId}" appears more than once in the discard set.`,
      );
    }
    seen.add(cardId);
  }
  if (!isInHandOrder(hand, cardIds)) {
    throw new DiscardBatchOrderError(
      `Cannot expect a discard outcome: the discard set [${cardIds.join(', ')}] is not in hand order `
      + `([${hand.join(', ')}]); the pile appends in hand order, never click order.`,
    );
  }
}

/**
 * The hand, `playerDiscard` and phase expected after discarding `cardIds`.
 *
 * Reads the hand order from `state.hand`: the batch appends to the existing
 * pile in hand order, the discarded cards leave the hand, and the committed
 * discard leaves the state in the `discard` phase. This is the **only**
 * expected-outcome description batch-discard suites use, so a pile-order
 * assertion in the rules suite, the controller suite and the interaction suite
 * cannot drift apart.
 *
 * Throws {@link DiscardBatchOrderError} when `cardIds` is empty, names a card
 * the hand does not hold, repeats a card, or is not in hand order — a fixture
 * that accepted a reversed order would pin nothing (this item's AC3).
 *
 * @param state   The state being discarded from (`hand` and the existing pile
 *                are the only fields read).
 * @param cardIds The carried discard set.
 */
export function expectedDiscardOutcome(
  state: Pick<RisingState, 'hand' | 'playerDiscard'>,
  cardIds: readonly string[],
): DiscardBatchOutcome {
  assertDiscardSetInHandOrder(state.hand, cardIds);
  const discarded = new Set(cardIds);
  return {
    hand: state.hand.filter((cardId) => !discarded.has(cardId)),
    playerDiscard: [...state.playerDiscard, ...cardIds],
    phase: 'discard',
  };
}

/**
 * The expected outcome of the canonical selection, applied to a freshly built
 * fixture state — the shorthand a suite uses when it has not built its own
 * state yet.
 */
export function expectedBatchDiscardOutcome(): DiscardBatchOutcome {
  return expectedDiscardOutcome(
    buildDiscardBatchState(),
    BATCH_DISCARD_SELECTION.cardIds,
  );
}
