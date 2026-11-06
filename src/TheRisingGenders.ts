/**
 * 1916: The Rising — authored card gender classification
 * (RISE-0MVPZ30W4001TUDL).
 *
 * The re-assignment rule needs one authored fact the roster does not carry:
 * whether a card depicts a woman or a man. Core interfaces stay untouched
 * (Q2 option a), so the classification lives here as a data table,
 * `src/data/genders.json`, mirrored verbatim as {@link GENDERS} and keyed by
 * card id across **both** decks.
 *
 * Only two values are admissible — `female` and `male`. There is deliberately
 * no `unknown`/`other` value in this pass: a card whose author could not
 * classify it with confidence is raised as an open question on the work item
 * rather than being given a third state, so the tilt rule can rely on every
 * card having exactly one of the two.
 *
 * **Coverage is the guard.** {@link validateGenders} compares a candidate
 * table against the shipped card ids and reports, by id, every missing card,
 * every id that is not a shipped card, and every value outside
 * {@link CARD_GENDERS}. `tests/the-rising/TheRisingGenders.test.ts` runs it
 * over the shipped roster and deck, so a card added without a classification
 * fails the suite instead of silently reaching the tilt rule.
 *
 * **One id per figure.** The decks form one id namespace and
 * `validateAdversaries` rejects a cross-deck collision
 * (`id-collides-with-spirit`), so every shipped card resolves through its own
 * distinct id — each with its own classification, at whichever size the decks
 * currently hold. The two Ormond figures are
 * the worked example: the 3rd Earl spirit keeps `james-butler-ormond` and the
 * 1st Duke adversary is `james-butler-1st-duke-ormond`
 * (RISE-0MVMX6BP8003JFMG). The decks are still keyed by side everywhere they
 * are combined.
 *
 * @module TheRisingGenders
 */

import gendersJson from './data/genders.json';

/** The authored gender of a card, as required by the tilt rule. */
export type CardGender = 'female' | 'male';

/** Every admissible {@link CardGender}, in a stable order. */
export const CARD_GENDERS: readonly CardGender[] = ['female', 'male'];

/**
 * The shipped gender table, keyed by card id, mirrored verbatim from
 * `src/data/genders.json`. One entry per shipped card id; ids are unique
 * across both decks (see the module comment).
 */
export const GENDERS: Readonly<Record<string, CardGender>> =
  gendersJson as unknown as Readonly<Record<string, CardGender>>;

/** Why a candidate gender table was rejected. */
export type GenderErrorCode = 'missing-gender' | 'unknown-card-id' | 'invalid-gender';

/** One rejection, always naming the offending card id where one exists. */
export interface GenderValidationError {
  /** Stable machine-readable reason. */
  readonly code: GenderErrorCode;
  /** Human-readable explanation naming the offending id. */
  readonly message: string;
  /** The offending card id, when the error concerns an id. */
  readonly cardId?: string;
}

/** The full verdict on a candidate gender table. */
export interface GenderValidationResult {
  /** `true` only when no error was reported. */
  readonly ok: boolean;
  /** One entry per rejection, in a deterministic order. */
  readonly errors: readonly GenderValidationError[];
}

/**
 * Narrow an arbitrary value to a {@link CardGender}.
 *
 * @param value The value to test.
 * @returns `true` when `value` is `female` or `male`.
 */
export function isCardGender(value: unknown): value is CardGender {
  return value === 'female' || value === 'male';
}

/**
 * Look up the authored gender of a card.
 *
 * @param cardId The card id (spirit or adversary).
 * @param genders The table to read; defaults to the shipped {@link GENDERS}.
 * @returns The card's gender, or `undefined` for an id that is not a shipped
 *   card. The coverage test proves every shipped card id resolves, so the
 *   `undefined` branch is unreachable for shipped content.
 */
export function genderOf(
  cardId: string,
  genders: Readonly<Record<string, CardGender>> = GENDERS,
): CardGender | undefined {
  return Object.prototype.hasOwnProperty.call(genders, cardId) ? genders[cardId] : undefined;
}

/**
 * Validate a candidate gender table against the shipped card ids.
 *
 * Reports, in this order and deterministically:
 *
 * 1. `missing-gender` — a card id in `cardIds` with no entry, in the order the
 *    ids are supplied;
 * 2. `unknown-card-id` — an entry for an id that is not in `cardIds`, sorted by
 *    id;
 * 3. `invalid-gender` — an entry whose value is not `female` or `male`, sorted
 *    by id.
 *
 * Repeated ids in `cardIds` are collapsed, so a duplicated input cannot produce
 * a duplicated error.
 *
 * @param genders The candidate table (values are unchecked, hence `unknown`).
 * @param cardIds The shipped card ids the table must cover exactly.
 * @returns The verdict, with every offending card id named.
 */
export function validateGenders(
  genders: Readonly<Record<string, unknown>>,
  cardIds: Iterable<string>,
): GenderValidationResult {
  const errors: GenderValidationError[] = [];
  const expected = new Set<string>();
  for (const cardId of cardIds) {
    if (expected.has(cardId)) {
      continue;
    }
    expected.add(cardId);
    if (!Object.prototype.hasOwnProperty.call(genders, cardId)) {
      errors.push({
        code: 'missing-gender',
        message: `No gender classification for card "${cardId}".`,
        cardId,
      });
    }
  }

  const strayIds = Object.keys(genders)
    .filter((cardId) => !expected.has(cardId))
    .sort();
  for (const cardId of strayIds) {
    errors.push({
      code: 'unknown-card-id',
      message: `Gender classified for unknown card id "${cardId}".`,
      cardId,
    });
  }

  const invalidIds = Object.keys(genders)
    .filter((cardId) => !isCardGender(genders[cardId]))
    .sort();
  for (const cardId of invalidIds) {
    errors.push({
      code: 'invalid-gender',
      message: `Invalid gender ${JSON.stringify(genders[cardId])} for card "${cardId}"; expected "female" or "male".`,
      cardId,
    });
  }

  return { ok: errors.length === 0, errors };
}
