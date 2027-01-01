/**
 * 1916: The Rising — key-moments fixtures (RISE-0MWJH7ZT00007RLY).
 *
 * The moment-plumbing contract tests need a small, parameterised set of moment
 * cards whose counts and values the deck plumbing and the play-moment transition
 * accept as input. The shipped {@link MOMENT_CARDS} deck is real content, but a
 * contract test must state its own cards so the arithmetic it pins does not
 * depend on any particular content value. These fixtures are deliberately tiny —
 * two spirit-side moments and one adversary-side moment — and are passed to the
 * plumbing as parameters (moments stay scarcer than the 67 figures per side, the
 * recommended default in `docs/key-moments-design.md`).
 *
 * The fixture figures are real shipped ids so the play-moment tests can place
 * them on a board through {@link buildAttritionState} (a state slot holds ids
 * only) and so `stateBoardToLoopBoard` resolves their authored strengths:
 *
 * - `cathal-crobhdearg` (spirit, strength 2, 1153–1224) — the boosted champion.
 * - `john-de-courcy` (spirit, strength 3, 1150–1219) — the supporting helper.
 * - `king-john` (adversary, strength 3, 1166–1216) — the facing champion.
 * - `william-marshal` (adversary, strength 2, 1146–1219) — the reduced figure.
 * - `william-de-burgh` (adversary, strength 3, 1160–1206) — the adversary helper.
 *
 * @module tests/the-rising/momentFixtures
 */

import { MOMENT_ID_PREFIX, isMomentId, type MomentCard } from '../../src/TheRisingContent';

/**
 * A fixture moment carrying the `year` the slot-bound contract
 * (RISE-0MX0J5QPK006FPCE) requires. Once `MomentCard.year` ships this
 * intersection is simply the card type; until then it keeps the fixtures
 * type-checking while the new specs stay red-pinned with `it.fails`.
 */
export type ContractMomentCard = MomentCard & { readonly year: number };

// The canonical moment id namespace (`moment-`) and its predicate live in
// `src/TheRisingContent.ts`; re-exported here so the moment plumbing specs
// reach them through this fixture module.
export { MOMENT_ID_PREFIX, isMomentId };

/**
 * A single-person `+1` spirit-side moment played onto the boosted champion
 * {@link BOOST_TARGET}. Positive-only: it adds its value and never reduces.
 */
export const BOOST_MOMENT: ContractMomentCard = {
  id: 'moment-fixture-boost',
  title: 'Fixture Boost',
  text: 'A fixture single-person moment that adds +1 to its figure.',
  figures: ['cathal-crobhdearg'],
  year: 1200,
  value: 1,
  polarity: 'single',
  side: 'spirit',
  primaryReference: { id: 'dib' },
};

/**
 * A second single-person `+1` spirit-side moment onto the **same** figure as
 * {@link BOOST_MOMENT}, so a cap test can try to play two moments on one figure.
 */
export const SECOND_BOOST_MOMENT: ContractMomentCard = {
  id: 'moment-fixture-second-boost',
  title: 'Fixture Second Boost',
  text: 'A second fixture single-person moment onto the same figure.',
  figures: ['cathal-crobhdearg'],
  year: 1200,
  value: 1,
  polarity: 'single',
  side: 'spirit',
  primaryReference: { id: 'dib' },
};

/**
 * A two-person `+1 spirit / −1 adversary` spirit-side moment. Played on the
 * spirit participant (`cathal-crobhdearg`) it adds `+1`; played on the adversary
 * participant (`william-marshal`) it reduces that figure by `1`.
 */
export const REDUCE_MOMENT: ContractMomentCard = {
  id: 'moment-fixture-reduce',
  title: 'Fixture Reduction',
  text: 'A fixture two-person moment: +1 on the spirit, −1 on the adversary.',
  figures: ['cathal-crobhdearg', 'william-marshal'],
  year: 1200,
  value: 1,
  polarity: 'two-person',
  side: 'spirit',
  primaryReference: { id: 'dib' },
};

/** A single-person `+1` adversary-side moment played onto an adversary figure. */
export const ADVERSARY_BOOST_MOMENT: ContractMomentCard = {
  id: 'moment-fixture-adversary-boost',
  title: 'Fixture Adversary Boost',
  text: 'A fixture single-person adversary moment that adds +1 to its figure.',
  figures: ['king-john'],
  year: 1200,
  value: 1,
  polarity: 'single',
  side: 'adversary',
  primaryReference: { id: 'dib' },
};

/**
 * A single-person `+2` adversary-side moment played onto the adversary
 * champion (authored strength 3, so the moment-inclusive base is 5). Used to
 * pin the effective-strength model `max(0, authored + momentValue - reduction)`
 * (RISE-0MWS1745E00585IX): a `+2` moment lets a persisted reduction sit between
 * the authored and the moment-inclusive base, where the old floor-before-moment
 * order and the correct moment-before-reduction order disagree.
 */
export const ADVERSARY_BOOST2_MOMENT: ContractMomentCard = {
  id: 'moment-fixture-adversary-boost2',
  title: 'Fixture Adversary Boost 2',
  text: 'A fixture single-person adversary moment that adds +2 to its figure.',
  figures: ['king-john'],
  year: 1200,
  value: 2,
  polarity: 'single',
  side: 'adversary',
  primaryReference: { id: 'dib' },
};

/**
 * A two-person `+2 spirit / −2 adversary` spirit-side moment. Played on the
 * adversary participant (`william-marshal`, strength 2) it reduces that figure
 * to zero, which leaves the board — the "reduced to zero" rule the play-moment
 * slice mirrors from loser attenuation (RISE-0MWJH85S0002N6J3).
 */
export const REDUCE_TO_ZERO_MOMENT: ContractMomentCard = {
  id: 'moment-fixture-reduce-to-zero',
  title: 'Fixture Reduce to Zero',
  text: 'A fixture two-person moment that reduces the adversary participant by 2.',
  figures: ['cathal-crobhdearg', 'william-marshal'],
  year: 1200,
  value: 2,
  polarity: 'two-person',
  side: 'spirit',
  primaryReference: { id: 'dib' },
};

/**
 * A single-person `+1` spirit-side moment onto the supporting helper
 * {@link HELPER_ID}, so the key-figure doubling can be read on a helper stack.
 */
export const HELPER_BOOST_MOMENT: ContractMomentCard = {
  id: 'moment-fixture-helper-boost',
  title: 'Fixture Helper Boost',
  text: 'A fixture single-person moment onto the helper, adding +1.',
  figures: ['john-de-courcy'],
  year: 1200,
  value: 1,
  polarity: 'single',
  side: 'spirit',
  primaryReference: { id: 'dib' },
};

/** A spirit-side moment dated early enough to be outside a later slot's window. */
export const EARLY_MOMENT: ContractMomentCard = {
  id: 'moment-fixture-early',
  title: 'Fixture Early Moment',
  text: 'A fixture moment dated 1150, before the champion reaches adulthood.',
  figures: ['cathal-crobhdearg'],
  year: 1150,
  value: 1,
  polarity: 'single',
  side: 'spirit',
  primaryReference: { id: 'dib' },
};

/** A spirit-side moment dated late enough to break a slot's timeline order. */
export const LATE_MOMENT: ContractMomentCard = {
  id: 'moment-fixture-late',
  title: 'Fixture Late Moment',
  text: 'A fixture moment dated 1250, after the champion dies.',
  figures: ['cathal-crobhdearg'],
  year: 1250,
  value: 1,
  polarity: 'single',
  side: 'spirit',
  primaryReference: { id: 'dib' },
};

/**
 * A two-person `+1` **adversary-side** moment: `+1` on its key figure
 * ({@link ADVERSARY_REDUCE_KEY_FIGURE}) and `−1` on its named enemy
 * ({@link ADVERSARY_REDUCE_NAMED_ENEMY}).
 */
export const ADVERSARY_REDUCE_MOMENT: ContractMomentCard = {
  id: 'moment-fixture-adversary-reduce',
  title: 'Fixture Adversary Reduction',
  text: 'A fixture adversary two-person moment: +1 on the adversary key figure, −1 on the spirit.',
  figures: ['cathal-crobhdearg', 'king-john'],
  year: 1200,
  value: 1,
  polarity: 'two-person',
  side: 'adversary',
  primaryReference: { id: 'dib' },
};

/** The spirit side's fixture moments (scarcer than its figures). */
export const FIXTURE_SPIRIT_MOMENTS: readonly MomentCard[] = [
  BOOST_MOMENT,
  SECOND_BOOST_MOMENT,
  REDUCE_MOMENT,
];

/** The adversary side's fixture moments (scarcer than its figures). */
export const FIXTURE_ADVERSARY_MOMENTS: readonly MomentCard[] = [ADVERSARY_BOOST_MOMENT];

/** The spirit side's fixture moment ids, in deck order. */
export const FIXTURE_SPIRIT_MOMENT_IDS: readonly string[] = FIXTURE_SPIRIT_MOMENTS.map(
  (moment) => moment.id,
);

/** The adversary side's fixture moment ids, in deck order. */
export const FIXTURE_ADVERSARY_MOMENT_IDS: readonly string[] = FIXTURE_ADVERSARY_MOMENTS.map(
  (moment) => moment.id,
);

/** The boosted champion's shipped figure id (strength 2). */
export const CHAMPION_ID = 'cathal-crobhdearg';

/** The supporting helper's shipped figure id (strength 3). */
export const HELPER_ID = 'john-de-courcy';

/** The facing adversary champion's shipped id (strength 3). */
export const ADVERSARY_CHAMPION_ID = 'king-john';

/** The reduced adversary figure's shipped id (strength 2). */
export const REDUCED_ADVERSARY_ID = 'william-marshal';

/** The adversary helper's shipped id (strength 3). */
export const ADVERSARY_HELPER_ID = 'william-de-burgh';

/** The two-person spirit fixture's key figure (its spirit participant). */
export const REDUCE_MOMENT_KEY_FIGURE = CHAMPION_ID;

/** The two-person spirit fixture's named enemy (its adversary participant). */
export const REDUCE_MOMENT_NAMED_ENEMY = REDUCED_ADVERSARY_ID;

/** The two-person adversary fixture's key figure (its adversary participant). */
export const ADVERSARY_REDUCE_KEY_FIGURE = ADVERSARY_CHAMPION_ID;

/** The two-person adversary fixture's named enemy (its spirit participant). */
export const ADVERSARY_REDUCE_NAMED_ENEMY = CHAMPION_ID;

/** A second spirit ally alive at the fixture year 1200 (`hugh-de-lacy`, strength 2). */
export const SECOND_ALLY_ID = 'hugh-de-lacy';

/**
 * A spirit-side **concession** `+1` moment naming the adversary actor
 * {@link CONCESSION_ACTOR_ID} (`william-marshal`, authored strength 2): every
 * allied spirit on the slot gains `+1` (no key figure doubles) and **every**
 * adversary on the slot — the named actor and any other adversary there —
 * loses `1` (RISE-0MY9CVSG3001I9Y5).
 */
export const CONCESSION_MOMENT: ContractMomentCard = {
  id: 'moment-fixture-concession',
  title: 'Fixture Concession',
  text: 'A fixture spirit-side concession moment naming an adversary actor.',
  figures: ['william-marshal'],
  year: 1200,
  value: 1,
  polarity: 'concession',
  side: 'spirit',
  primaryReference: { id: 'dib' },
};

/** The adversary actor a concession fixture names (`william-marshal`, strength 2). */
export const CONCESSION_ACTOR_ID = 'william-marshal';
