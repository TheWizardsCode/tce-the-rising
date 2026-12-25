/**
 * Arena stand-off outcome-class fixtures and assertion helpers
 * (parent RISE-0MWQZDKGO003V7VD, child RISE-0MWR0QCA6007ZCKL).
 *
 * The parent item makes **every** stand-off — won, lost, drawn, slot-0
 * both-card, with or without support helpers — present through the arena
 * sequence (`stageReveal → duelPairs → stageClear`). This module stages one
 * named fixture per outcome class so the controller matrix here, the browser
 * roster and the routing/deletion items
 * (`RISE-0MWR0QDFW002I4LZ`, `RISE-0MWR0QDZU0034ZSI`) can all pick an outcome
 * without re-deriving a seed, a role tie or a support helper.
 *
 * Only the classes the arena routes today (won, lost, decided-with-support) were
 * asserted by the original matrix; the tie and support-roster fixtures are
 * staged and validated for their **rules** outcome, and the routing item
 * (`RISE-0MWR0QDFW002I4LZ`) joins them to the presentation matrix. The
 * face-off path chart (`TheRisingFaceOffPathChart.test.ts`, RISE-0MWMPAW9P002DGZF)
 * drives every fixture through both initiators and pins one path for all of
 * them.
 *
 * Card facts used below (authored strength, adult window `birth + 20 → death`):
 *
 * - john-de-courcy — 3, 1150–1219
 * - william-de-burgh — 3, 1160–1206
 * - king-john — 3, 1166–1216
 * - henry-ii — 1, 1133–1189
 * - strongbow (adversary) — 2, 1130–1176
 * - richard-de-clare-strongbow — 3, 1130–1176
 * - diarmait-mac-murchada — 2, 1110–1171
 * - aoife-mac-murrough — 1, 1145–1188
 *
 * Support contributes its **full** summed base strength (the `+2` cap and the
 * `ceil(sum / 2)` rounding were retired by RISE-0MWKP0SOS003607R), so a
 * strength-1 supporter adds `1` and a strength-3 supporter adds `3`. Every
 * fixture total in this module is declared from those full-strength sums.
 *
 * @module tests/the-rising/arenaStandOffFixtures
 */
import { expect, vi } from 'vitest';
import {
  createInitialState,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';

/** The card every slot-2 fixture plays from hand index 0. */
export const ARENA_FIXTURE_PLAYED_CARD = 'john-de-courcy';

/** The contested slot every non-slot-0 fixture plays into. */
export const ARENA_FIXTURE_SLOT = 2;

type PlayerCard = { readonly spiritId: string; readonly year: number };

/** One board slot from player spirit ids (with a display year) and adversary ids. */
function slot(
  player: readonly PlayerCard[] = [],
  adversary: readonly string[] = [],
): BoardSlot {
  return {
    player: player.map((card) => ({ ...card, eraId: 'norman-lordship' })),
    adversary: adversary.map((adversaryId) => ({ adversaryId, eraId: 'norman-lordship' })),
  };
}

/**
 * Build a fixture state: an empty board with only the named slots occupied, the
 * named hand, and spare decks so neither side is immobile (the end condition
 * never fires mid-presentation). The played card is *not* on the board — the
 * spec places it, exactly as a real play does.
 */
function fixtureState(options: {
  readonly seed: string;
  readonly hand: readonly string[];
  readonly board: Readonly<Record<number, BoardSlot>>;
  readonly adversaryDeck?: readonly string[];
}): RisingState {
  const base = createInitialState({
    seed: options.seed,
    drawDeck: ['hugh-de-lacy'],
    startingHand: [],
    adversaryDeck: [...(options.adversaryDeck ?? ['thomas-de-clare'])],
    adversaryHand: [],
  });
  return {
    ...base,
    board: base.board.map(
      (_empty, index) => options.board[index] ?? { player: [], adversary: [] },
    ),
    hand: [...options.hand],
    playerVp: 0,
    adversaryVp: 0,
  };
}

/**
 * **Won** — john-de-courcy (3) beats strongbow (2) in slot 2 with no helpers.
 * The decided class the arena routes today.
 */
export function arenaWonState(): RisingState {
  return fixtureState({
    seed: 'arena-outcome-won',
    hand: [ARENA_FIXTURE_PLAYED_CARD],
    board: { [ARENA_FIXTURE_SLOT]: slot([], ['strongbow']) },
  });
}

/**
 * **Stacked won** — john-de-courcy (3) joins richard-de-clare-strongbow (3) in a
 * two-member player stack in slot 2 and beats strongbow (2), 6:2. Both player
 * members survive the 2-point absorption (one keeps a reduced strength), so the
 * arena returns two members of one fanned stack (RISE-0MXC9YP6L0019ZAL).
 */
export function arenaStackedWonState(): RisingState {
  return fixtureState({
    seed: 'arena-outcome-stacked-won',
    hand: [ARENA_FIXTURE_PLAYED_CARD],
    board: {
      [ARENA_FIXTURE_SLOT]: slot(
        [{ spiritId: 'richard-de-clare-strongbow', year: 1130 }],
        ['strongbow'],
      ),
    },
  });
}

/**
 * **Lost** — aoife-mac-murrough (1) loses to king-john (3) in slot 2 with no
 * helpers. The decided class the arena routes today.
 */
export function arenaLostState(): RisingState {
  return fixtureState({
    seed: 'arena-outcome-lost',
    hand: ['aoife-mac-murrough'],
    board: { [ARENA_FIXTURE_SLOT]: slot([], ['king-john']) },
  });
}

/**
 * **Decided-with-support** — john-de-courcy (3) plus richard-de-clare-strongbow
 * (3, `+2`) beats king-john (3) plus henry-ii (1, `+1`) at slot 2, 5:4. Both
 * sides stage a support helper in the rows. The decided class the arena routes
 * today.
 */
export function arenaDecidedWithSupportState(): RisingState {
  return fixtureState({
    seed: 'arena-outcome-decided-with-support',
    hand: [ARENA_FIXTURE_PLAYED_CARD],
    board: {
      1: slot([], ['henry-ii']),
      [ARENA_FIXTURE_SLOT]: slot([], ['king-john']),
      3: slot([{ spiritId: 'richard-de-clare-strongbow', year: 1150 }]),
    },
  });
}

/**
 * **Exact tie** — john-de-courcy (3) ties william-de-burgh (3) in slot 2 with
 * no helpers, so the step draws and neither card scores.
 */
export function arenaTieState(): RisingState {
  return fixtureState({
    seed: 'arena-outcome-tie',
    hand: [ARENA_FIXTURE_PLAYED_CARD],
    board: { [ARENA_FIXTURE_SLOT]: slot([], ['william-de-burgh']) },
  });
}

/**
 * **Tie-with-support** — john-de-courcy (3) plus ruaidri-ua-conchobair (1,
 * adjacent slot 1) ties william-de-burgh (3) plus henry-ii (1, adjacent slot 1)
 * at 4:4 under the full-strength support arithmetic. Both sides' supporters are
 * swept by the tie; under the all-participant rows (RISE-0MXUB0ULW007RC7A)
 * every participant is staged, so both swept supporters are seated and leave
 * through the arena's own duel/exit path.
 */
export function arenaTieWithSupportState(): RisingState {
  return fixtureState({
    seed: 'arena-outcome-tie-with-support',
    hand: [ARENA_FIXTURE_PLAYED_CARD],
    board: {
      1: slot([{ spiritId: 'ruaidri-ua-conchobair', year: 1116 }], ['henry-ii']),
      [ARENA_FIXTURE_SLOT]: slot([], ['william-de-burgh']),
    },
  });
}

/**
 * **Attacker support, decided** — john-de-courcy (3) plus aoife-mac-murrough
 * (1, adjacent slot 1) beats strongbow (2) at slot 2, 4:2. The attacker's
 * supporter survives, so it is staged in the player row.
 */
export function arenaAttackerSupportState(): RisingState {
  return fixtureState({
    seed: 'arena-outcome-attacker-support',
    hand: [ARENA_FIXTURE_PLAYED_CARD],
    board: {
      1: slot([{ spiritId: 'aoife-mac-murrough', year: 1145 }]),
      [ARENA_FIXTURE_SLOT]: slot([], ['strongbow']),
    },
  });
}

/**
 * **Defender support, decided** — john-de-courcy (3) loses to henry-ii (1) plus
 * william-de-burgh (3, adjacent slot 3) at slot 2, 3:4. The defender's supporter
 * survives, so the adversary row stages two cards and the player row one.
 */
export function arenaDefenderSupportState(): RisingState {
  return fixtureState({
    seed: 'arena-outcome-defender-support',
    hand: [ARENA_FIXTURE_PLAYED_CARD],
    board: {
      [ARENA_FIXTURE_SLOT]: slot([], ['henry-ii']),
      3: slot([], ['william-de-burgh']),
    },
  });
}

/**
 * **Attacker support, swept** — aoife-mac-murrough (1) plus ruaidri-ua-
 * conchobair (1, adjacent slot 3) loses to king-john (3) at slot 2, 2:3. The
 * attacker's supporter is swept by the defeat; under the all-participant rows
 * (RISE-0MXUB0ULW007RC7A) it is staged like every participant, flagged so its
 * removal still plays visibly.
 */
export function arenaAttackerSupportSweptState(): RisingState {
  return fixtureState({
    seed: 'arena-outcome-attacker-support-swept',
    hand: ['aoife-mac-murrough'],
    board: {
      3: slot([{ spiritId: 'ruaidri-ua-conchobair', year: 1116 }]),
      [ARENA_FIXTURE_SLOT]: slot([], ['king-john']),
    },
  });
}

/**
 * **Role tie, slot 0, shifting** — john-de-courcy (3) ties william-de-burgh
 * (3) in slot 0. Neither contesting card wins the attacker role, both leave,
 * and the timeline shifts left — the slot-0 tie that must keep its draw
 * semantics while still presenting the arena.
 */
export function arenaRoleTieSlotZeroState(): RisingState {
  return fixtureState({
    seed: 'arena-outcome-role-tie-slot-zero',
    hand: [ARENA_FIXTURE_PLAYED_CARD],
    board: { 0: slot([], ['william-de-burgh']) },
  });
}

/** The animator surface the in-place-vs-arena assertion reads (harness spies). */
type AnimatorSpy = ReturnType<typeof vi.fn>;

function animatorSpy(
  harness: { readonly animator: object },
  method: string,
): AnimatorSpy {
  const animator = harness.animator as Record<string, AnimatorSpy>;
  return animator[method]!;
}

/**
 * Assert no step reached the retired in-place choreography (parent AC2/AC6).
 *
 * The arena's `duelPairs` owns every fight — a draw included, which plays the
 * shared `duelExchange` attack beat since RISE-0MX4UV16W0088AC6 — so an in-place
 * `duelExchange` must stay silent: one beat per step, never both presentations.
 */
export function expectNoInPlaceBeat(
  harness: { readonly animator: object },
  outcomeClass: string,
): void {
  expect(animatorSpy(harness, 'duelExchange'), `${outcomeClass}: in-place duel`)
    .not.toHaveBeenCalled();
}

/**
 * Assert one full-motion immediate face-off step issued exactly one arena
 * sequence (`stageReveal → duelPairs → stageClear`) and no in-place beat
 * outside `duelPairs` (parent AC2/AC6).
 *
 * Shared by the outcome matrix and (from `RISE-0MWR0QDFW002I4LZ`) the tie and
 * supported rosters, so the routing item never clones the assertion.
 */
export function expectArenaStep(
  harness: { readonly animator: object },
  outcomeClass: string,
): void {
  expect(animatorSpy(harness, 'stageReveal'), `${outcomeClass}: reveal`)
    .toHaveBeenCalledTimes(1);
  expect(animatorSpy(harness, 'duelPairs'), `${outcomeClass}: duels`)
    .toHaveBeenCalledTimes(1);
  expect(animatorSpy(harness, 'stageClear'), `${outcomeClass}: clear`)
    .toHaveBeenCalledTimes(1);
  expectNoInPlaceBeat(harness, outcomeClass);
}
