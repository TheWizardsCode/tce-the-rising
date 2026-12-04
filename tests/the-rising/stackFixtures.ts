/**
 * 1916: The Rising — shared stacked-slot fixtures (RISE-0MVSRU8FA008O1W4).
 *
 * The card-stacking epic (RISE-0MVOHRK1Z008MEN2) lets a slot hold a **stack**
 * of same-side cards whose adult windows all overlap. Every later child — the
 * stack-aware board shape, the eligibility gate, the summed face-off
 * arithmetic, the adversary policy, the renderer and the sweep — validates its
 * slice against **these** fixtures instead of re-declaring figures, so the
 * expected strengths, birth years and death years cannot drift between the
 * rules, the AI and the UI.
 *
 * The fixtures are synthetic (`fixture-` ids, not roster ids): they declare
 * their own strength/birth/death data so a stack's arithmetic is readable in
 * the fixture itself and independent of roster edits. They are consumed at the
 * {@link ../src/TheRisingOrdering.LoopBoard} level; the match harness's
 * `buildStackedBoard` turns any list of them into a board in one call.
 *
 * The one exception is the **stacked face-off reproduction** at the end of the
 * module (RISE-0MX4JCPYE0075G92): it uses shipped roster ids at their authored
 * numbers so the same fixture can stand up both a `LoopBoard` (for the rules
 * record) and a `RisingState` (for the `resolve-slot` fold, whose authored-
 * strength ceiling is read from the shipped roster).
 *
 * What they cover:
 *
 * - {@link ONE_CARD_STACK} — the ordinary one-card placement (a one-member
 *   stack);
 * - {@link TWO_CARD_STACK} — the parent epic's `[2, 2]` example (sum 4);
 * - {@link DEEP_STACK} — the parent epic's three-member `[1, 1, 1]` example
 *   (sum 3, no depth cap anywhere in the model);
 * - {@link BOUNDARY_OVERLAP_STACK} — two members whose adult windows share
 *   exactly **one** boundary year, the inclusivity edge of the stacking rule;
 * - {@link DISJOINT_PAIR} — two members whose adult windows never meet, the
 *   rejection fixture.
 *
 * Each fixture states what the rules must read from it: the summed base
 * strength (`expectedStrength`), the representative death year
 * (`expectedRepresentativeDeathYear`, `max(deathYear)`) and whether the
 * members form a legal stack at all (`expectedEligible`, every pair's adult
 * windows overlapping).
 *
 * @module stackFixtures
 */

import type { BoardSide } from '../../src/TheRisingRules';

/**
 * One card of a fixture stack: its identity plus the numbers the stacking,
 * ordering, clock and face-off rules read.
 */
export interface StackFixtureMember {
  /** Stable synthetic card id (never a roster id). */
  readonly cardId: string;
  /** Base strength in a face-off. */
  readonly strength: number;
  /** Birth year — the lower bound of the adult window (`birth + 20`). */
  readonly birthYear: number;
  /** Death year — the upper bound of the adult window and the ordering key. */
  readonly deathYear: number;
}

/**
 * A candidate stack: the same-side cards one slot would hold together.
 *
 * `expectedEligible` is `false` only for the rejection fixture
 * ({@link DISJOINT_PAIR}), whose members' adult windows never overlap — the
 * remaining expected values still describe the candidate so a rejection test
 * can name what was refused.
 */
export interface StackFixture {
  /** Human-readable fixture name, used in test failure output. */
  readonly name: string;
  /** Which side owns the stack. */
  readonly side: BoardSide;
  /** The board slot the stack occupies. */
  readonly slotIndex: number;
  /** The stack's members, bottom to top (order is preserved by the harness). */
  readonly members: readonly StackFixtureMember[];
  /** `Σ member.strength` — the stack's base strength at a face-off. */
  readonly expectedStrength: number;
  /** `max(member.deathYear)` — the stack's timeline year. */
  readonly expectedRepresentativeDeathYear: number;
  /** Whether every pair of members' adult windows overlap. */
  readonly expectedEligible: boolean;
}

/**
 * The ordinary one-card placement: a one-member stack.
 *
 * Adult window: `[1420, 1452]`.
 */
export const ONE_CARD_STACK: StackFixture = {
  name: 'one-card stack',
  side: 'player',
  slotIndex: 0,
  members: [
    { cardId: 'fixture-one-2', strength: 2, birthYear: 1400, deathYear: 1452 },
  ],
  expectedStrength: 2,
  expectedRepresentativeDeathYear: 1452,
  expectedEligible: true,
};

/**
 * The parent epic's `[2, 2]` example: two contemporary members adding to 4.
 *
 * Adult windows: `[1420, 1452]` and `[1436, 1470]` — they overlap across
 * `1436`–`1452`, so the pair is a legal stack.
 */
export const TWO_CARD_STACK: StackFixture = {
  name: 'two-card stack (2 + 2)',
  side: 'player',
  slotIndex: 1,
  members: [
    { cardId: 'fixture-two-2a', strength: 2, birthYear: 1400, deathYear: 1452 },
    { cardId: 'fixture-two-2b', strength: 2, birthYear: 1416, deathYear: 1470 },
  ],
  expectedStrength: 4,
  expectedRepresentativeDeathYear: 1470,
  expectedEligible: true,
};

/**
 * The parent epic's three-member `[1, 1, 1]` example: a deep stack, no cap.
 *
 * Adult windows: `[1420, 1452]`, `[1430, 1470]` and `[1440, 1480]` — all three
 * share `1440`–`1452`, so the stack is legal and its representative year is
 * `1480`, not any member's own year by accident.
 */
export const DEEP_STACK: StackFixture = {
  name: 'deep stack (1 + 1 + 1)',
  side: 'player',
  slotIndex: 2,
  members: [
    { cardId: 'fixture-deep-1a', strength: 1, birthYear: 1400, deathYear: 1452 },
    { cardId: 'fixture-deep-1b', strength: 1, birthYear: 1410, deathYear: 1470 },
    { cardId: 'fixture-deep-1c', strength: 1, birthYear: 1420, deathYear: 1480 },
  ],
  expectedStrength: 3,
  expectedRepresentativeDeathYear: 1480,
  expectedEligible: true,
};

/**
 * The inclusivity edge: two members whose adult windows meet in **exactly one**
 * year.
 *
 * Adult windows: `[1420, 1452]` and `[1452, 1500]` — `1452` is both the first
 * member's last adult year and the second member's first (`1432 + 20`), so the
 * pair counts as overlapping (boundary years inclusive) and forms a legal
 * stack. The second member's birth year is derived from the window start, so
 * the fixture keeps pinning the boundary rule at `birth + 20`.
 */
export const BOUNDARY_OVERLAP_STACK: StackFixture = {
  name: 'boundary-year overlap stack',
  side: 'adversary',
  slotIndex: 3,
  members: [
    { cardId: 'fixture-boundary-a', strength: 2, birthYear: 1400, deathYear: 1452 },
    { cardId: 'fixture-boundary-b', strength: 3, birthYear: 1432, deathYear: 1500 },
  ],
  expectedStrength: 5,
  expectedRepresentativeDeathYear: 1500,
  expectedEligible: true,
};

/**
 * The rejection fixture: two members whose adult windows never meet.
 *
 * Adult windows: `[1420, 1440]` and `[1480, 1500]` — `1440 < 1480`, so there
 * is no year in which both were adults and the pair can never be one stack.
 */
export const DISJOINT_PAIR: StackFixture = {
  name: 'disjoint pair (never a stack)',
  side: 'adversary',
  slotIndex: 4,
  members: [
    { cardId: 'fixture-disjoint-a', strength: 2, birthYear: 1400, deathYear: 1440 },
    { cardId: 'fixture-disjoint-b', strength: 2, birthYear: 1460, deathYear: 1500 },
  ],
  expectedStrength: 4,
  expectedRepresentativeDeathYear: 1500,
  expectedEligible: false,
};

/**
 * Every fixture above, in one list — the default layout the match harness's
 * `buildStackedBoard` can turn into a stacked board in one call.
 *
 * The five fixtures occupy five distinct (side, slot) pairs, so they can be
 * built together without collision.
 */
export const ALL_STACK_FIXTURES: readonly StackFixture[] = [
  ONE_CARD_STACK,
  TWO_CARD_STACK,
  DEEP_STACK,
  BOUNDARY_OVERLAP_STACK,
  DISJOINT_PAIR,
];

/**
 * The **denial target** — the player stack a denial attack is priced against
 * (RISE-0MW18TL9N000NHS2, spec slice RISE-0MW2RRI6X001NW1Q).
 *
 * The policy’s denial price reads the stack it removes: its summed base
 * strength (its VP source and its attrition sponge) plus the support bonus it
 * lends its neighbouring stacks. This fixture states those numbers once, so the
 * policy suite’s roster fixture (sorley-boy-macdonnell + fiach-mchugh-obyrne)
 * and the expected price cannot drift apart: the two members’ adult windows are
 * the roster cards’ windows (`[1525, 1590]` and `[1554, 1597]`), summing to
 * **4** with `1597` as the representative (latest-dying) year.
 *
 * It is deliberately **not** part of {@link ALL_STACK_FIXTURES}: it is a
 * target for a priced attack, not a default board layout.
 */
export const DENIAL_TARGET_STACK: StackFixture = {
  name: 'denial target stack (2 + 2)',
  side: 'player',
  slotIndex: 3,
  members: [
    { cardId: 'fixture-denial-2a', strength: 2, birthYear: 1505, deathYear: 1590 },
    { cardId: 'fixture-denial-2b', strength: 2, birthYear: 1534, deathYear: 1597 },
  ],
  expectedStrength: 4,
  expectedRepresentativeDeathYear: 1597,
  expectedEligible: true,
};

// ── Stacked face-off damage regressions (RISE-0MX4JCPYE0075G92) ──
//
// The producer's reported contest and the cases the symmetric damage exchange
// (docs/card-stacking-design.md § "Symmetric damage exchange") must keep
// working. These fixtures are deliberately **not** part of
// {@link ALL_STACK_FIXTURES}: several share the same `(side, slot)` pair on
// purpose (a contest is one slot on each side), and the reproduction uses the
// shipped roster so the state fold can read it.

/**
 * The reported contest's player slot: strengths `1` and `3` (total 4).
 *
 * Uses shipped cards at their authored numbers — Ruaidrí Ua Conchobair
 * (strength 1, adult 1136–1198) and John de Courcy (strength 3, adult
 * 1170–1219) — because the `resolve-slot` fold validates a reduction against
 * the **shipped** authored strength. Their adult windows overlap (1170–1198),
 * so the pair is a legal stack.
 */
export const STACKED_FACE_OFF_PLAYER: StackFixture = {
  name: 'reported stacked face-off player (1 + 3)',
  side: 'player',
  slotIndex: 1,
  members: [
    { cardId: 'ruaidri-ua-conchobair', strength: 1, birthYear: 1116, deathYear: 1198 },
    { cardId: 'john-de-courcy', strength: 3, birthYear: 1150, deathYear: 1219 },
  ],
  expectedStrength: 4,
  expectedRepresentativeDeathYear: 1219,
  expectedEligible: true,
};

/**
 * The reported contest's adversary slot: a single strength-3 card.
 *
 * Raymond FitzGerald (strength 3, adult 1160–1185) coexists with both player
 * members, so the contest is not void.
 */
export const STACKED_FACE_OFF_ADVERSARY: StackFixture = {
  name: 'reported stacked face-off adversary (3)',
  side: 'adversary',
  slotIndex: 1,
  members: [
    { cardId: 'raymond-fitzgerald', strength: 3, birthYear: 1140, deathYear: 1185 },
  ],
  expectedStrength: 3,
  expectedRepresentativeDeathYear: 1185,
  expectedEligible: true,
};

/**
 * The two fixture stacks of the reported contest, in board order.
 *
 * Together they stand up one board (through `buildStackedBoard`) or one state
 * (through `buildAttritionState`), so the rules record and the `resolve-slot`
 * fold read the very same figures.
 */
export const STACKED_FACE_OFF_REPRODUCTION: readonly StackFixture[] = [
  STACKED_FACE_OFF_PLAYER,
  STACKED_FACE_OFF_ADVERSARY,
];

/**
 * Regression pin: one member absorbing several points in a single exchange.
 *
 * A strength-3 player against a strength-2 adversary wins 2 VP and survives at
 * strength 1 — the exchange's weakest-first absorption takes two points off the
 * only member.
 */
export const SINGLE_MEMBER_ABSORPTION_PLAYER: StackFixture = {
  name: 'single-member absorption player (3)',
  side: 'player',
  slotIndex: 1,
  members: [{ cardId: 'fixture-absorb-3', strength: 3, birthYear: 1140, deathYear: 1210 }],
  expectedStrength: 3,
  expectedRepresentativeDeathYear: 1210,
  expectedEligible: true,
};

export const SINGLE_MEMBER_ABSORPTION_ADVERSARY: StackFixture = {
  name: 'single-member absorption adversary (2)',
  side: 'adversary',
  slotIndex: 1,
  members: [{ cardId: 'fixture-absorb-2', strength: 2, birthYear: 1140, deathYear: 1210 }],
  expectedStrength: 2,
  expectedRepresentativeDeathYear: 1210,
  expectedEligible: true,
};

/**
 * Regression pin: a **two-member adversary stack reduced in the same
 * exchange**.
 *
 * The player brings strength 2; the adversary stack is `[1, 3]` (total 4) and
 * wins. The player's 2 points are absorbed weakest-first: the strength-1 member
 * leaves and the strength-3 member survives at 2.
 */
export const TWO_MEMBER_REDUCED_PLAYER: StackFixture = {
  name: 'two-member reduction player (2)',
  side: 'player',
  slotIndex: 1,
  members: [{ cardId: 'fixture-2member-p', strength: 2, birthYear: 1140, deathYear: 1210 }],
  expectedStrength: 2,
  expectedRepresentativeDeathYear: 1210,
  expectedEligible: true,
};

export const TWO_MEMBER_REDUCED_ADVERSARY: StackFixture = {
  name: 'two-member reduction adversary (1 + 3)',
  side: 'adversary',
  slotIndex: 1,
  members: [
    { cardId: 'fixture-2member-a1', strength: 1, birthYear: 1140, deathYear: 1210 },
    { cardId: 'fixture-2member-a3', strength: 3, birthYear: 1140, deathYear: 1210 },
  ],
  expectedStrength: 4,
  expectedRepresentativeDeathYear: 1210,
  expectedEligible: true,
};

/**
 * Regression pin: **a supporter spill**.
 *
 * The player champion (strength 1) keeps a strength-3 supporter beside it
 * (total 4) and beats the strength-3 adversary. The loser's 3 points remove the
 * champion and spill 2 onto the supporter, which survives at strength 1 in its
 * own slot.
 */
export const SUPPORTER_SPILL_PLAYER_CHAMPION: StackFixture = {
  name: 'supporter spill player champion (1)',
  side: 'player',
  slotIndex: 1,
  members: [{ cardId: 'fixture-spill-champ', strength: 1, birthYear: 1140, deathYear: 1210 }],
  expectedStrength: 1,
  expectedRepresentativeDeathYear: 1210,
  expectedEligible: true,
};

export const SUPPORTER_SPILL_PLAYER_SUPPORTER: StackFixture = {
  name: 'supporter spill player supporter (3)',
  side: 'player',
  slotIndex: 2,
  members: [{ cardId: 'fixture-spill-sup', strength: 3, birthYear: 1140, deathYear: 1210 }],
  expectedStrength: 3,
  expectedRepresentativeDeathYear: 1210,
  expectedEligible: true,
};

export const SUPPORTER_SPILL_ADVERSARY: StackFixture = {
  name: 'supporter spill adversary (3)',
  side: 'adversary',
  slotIndex: 1,
  members: [{ cardId: 'fixture-spill-adv', strength: 3, birthYear: 1140, deathYear: 1210 }],
  expectedStrength: 3,
  expectedRepresentativeDeathYear: 1210,
  expectedEligible: true,
};

/**
 * Regression pin: **an exact tie** — both stacks leave, nobody is reduced and
 * neither side scores (the mutual-destruction rule).
 */
export const EXACT_TIE_PLAYER: StackFixture = {
  name: 'exact tie player (2)',
  side: 'player',
  slotIndex: 1,
  members: [{ cardId: 'fixture-tie-p', strength: 2, birthYear: 1140, deathYear: 1210 }],
  expectedStrength: 2,
  expectedRepresentativeDeathYear: 1210,
  expectedEligible: true,
};

export const EXACT_TIE_ADVERSARY: StackFixture = {
  name: 'exact tie adversary (2)',
  side: 'adversary',
  slotIndex: 1,
  members: [{ cardId: 'fixture-tie-a', strength: 2, birthYear: 1140, deathYear: 1210 }],
  expectedStrength: 2,
  expectedRepresentativeDeathYear: 1210,
  expectedEligible: true,
};
