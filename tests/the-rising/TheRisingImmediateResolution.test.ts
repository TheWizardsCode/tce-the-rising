/**
 * 1916: The Rising — the **initiator parity matrix** for immediate face-offs
 * (RISE-0MWMPAW9P002DGZF, parent AC1/AC5; child RISE-0MWMRBQCM008VZC6).
 *
 * A face-off the adversary starts must resolve **identically** to one the
 * player starts: the same arithmetic, the same per-side totals and supports,
 * the same removals and disposals, the same VP deltas and the same resulting
 * board — so every later evaluation (the end condition included) reads the
 * same state. The **only** permitted difference is the recorded `direction`
 * (`'player-play'` / `'adversary-play'`), which the caller supplies to the
 * transcript rather than the resolver deriving it.
 *
 * That is a property of construction, not a happy accident: the resolver
 * ({@link resolveImmediateFaceOffs}) reads only {@link ImmediatePlacement}'s
 * `slotIndex`, and `ImmediatePlacement.side` is **declared but deliberately
 * never read** (documented at its declaration in `src/TheRisingRules.ts`).
 * This suite is the harness that keeps it that way — the comment there names
 * this file as the place where the guarantee is pinned, so a future branch
 * that starts reading `placement.side` turns the matrix red.
 *
 * ## The matrix
 *
 * Every row is resolved twice — once declared as a player placement, once as
 * an adversary placement — over the same board, and the two runs must be
 * byte-identical. Rows cross:
 *
 * - **outcome**: a player win, an adversary win and a draw;
 * - **slot**: a non-zero slot (1) and slot 0 (including the slot-0 shift, on
 *   and off, which is the only row dimension that can cascade);
 * - **mechanic**: `progressiveFaceOff` and the retained measurement-only
 *   `instantFaceOff` resolution policy (the latter also disposes of the winner,
 *   so its record carries disposal entries). `instantFaceOff` is **retired** as
 *   a shipped ruleset (RISE-0MWZC2BGA003NWKR) — the parent acceptance criterion
 *   names both, so the matrix keeps the policy exercised as coverage of the one
 *   shared resolver rather than presenting the value as selectable;
 * - **support sweep**: on and off, with a supporter staged on each side so the
 *   dimension is not vacuous.
 *
 * The ledger's own history is why the matrix stops there: the **attrition** and
 * **loser-attenuation** rulesets named by the parent acceptance criterion were
 * retired with the symmetric damage exchange (RISE-0MWKP0NNW002A0J1), so the
 * surviving ruleset axes above are the ones a build can actually select.
 *
 * ## What "identical" is asserted against
 *
 * 1. the two {@link ImmediateFaceOffResolution} records are deep-equal (board,
 *    both VP deltas, per-step records, cascade counters);
 * 2. each row really resolved its declared outcome class, so the equality is
 *    never the equality of two empty runs;
 * 3. both runs recorded through {@link TheRisingTranscriptRecorder} produce the
 *    same events apart from `direction` — the one intended asymmetry.
 *
 * @module tests/the-rising/TheRisingImmediateResolution.test
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  resolveImmediateFaceOffs,
  type ImmediateFaceOffResolution,
  type ImmediatePlacement,
  type BoardSide,
} from '../../src/TheRisingRules';
import {
  resetFaceOffSupportSweepOverride,
  setFaceOffSupportSweepOverride,
} from '../../src/TheRisingSupportSweep';
import {
  resetSlot0ShiftOverride,
  setSlot0ShiftOverride,
} from '../../src/TheRisingSlot0Shift';
import {
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
  type ProgressionMechanic,
} from '../../src/TheRisingProgression';
import { createInitialState } from '../../src/TheRisingState';
import { TheRisingTranscriptRecorder } from '../../src/TheRisingTranscript';
import {
  buildAttritionBoard,
  type AttritionMember,
  type AttritionStack,
} from './attritionFixtures';

/** The progression mechanics the shipped build selects between. */
const MECHANICS: readonly ProgressionMechanic[] = [
  'progressiveFaceOff',
  'instantFaceOff',
];

/** The support-sweep ruleset states every row is resolved under. */
const SWEEP_STATES: readonly boolean[] = [true, false];

/** One adult window shared by every fixture card, so neighbours are eligible. */
const ADULT_YEARS = { birthYear: 1100, deathYear: 1200 } as const;

function member(cardId: string, strength: number): AttritionMember {
  return { cardId, strength, ...ADULT_YEARS };
}

function stack(
  side: BoardSide,
  slotIndex: number,
  members: readonly AttritionMember[],
): AttritionStack {
  return { side, slotIndex, members };
}

/** The outcome class a row declares — asserted so the parity is never vacuous. */
type DeclaredOutcome = 'player' | 'adversary' | 'tie';

interface ParityRow {
  readonly name: string;
  readonly slotIndex: number;
  readonly outcome: DeclaredOutcome;
  readonly stacks: () => readonly AttritionStack[];
}

/**
 * The archetype roster: every outcome class at a non-zero slot and at slot 0.
 *
 * Each row stages a supporter on **each** side, one slot along from the
 * contested slot, so the sweep dimension removes real cards rather than
 * promising a sweep over an empty board.
 */
const PARITY_ROWS: readonly ParityRow[] = [
  {
    name: 'player win at a non-zero slot',
    slotIndex: 1,
    outcome: 'player',
    stacks: () => [
      stack('player', 1, [member('p-champ', 6)]),
      stack('adversary', 1, [member('a-champ', 1)]),
      stack('player', 2, [member('p-sup', 1)]),
      stack('adversary', 2, [member('a-sup', 1)]),
    ],
  },
  {
    name: 'adversary win at a non-zero slot',
    slotIndex: 1,
    outcome: 'adversary',
    stacks: () => [
      stack('player', 1, [member('p-champ', 1)]),
      stack('adversary', 1, [member('a-champ', 6)]),
      stack('player', 2, [member('p-sup', 1)]),
      stack('adversary', 2, [member('a-sup', 1)]),
    ],
  },
  {
    name: 'draw at a non-zero slot',
    slotIndex: 1,
    outcome: 'tie',
    stacks: () => [
      stack('player', 1, [member('p-champ', 2)]),
      stack('adversary', 1, [member('a-champ', 2)]),
      stack('player', 2, [member('p-sup', 1)]),
      stack('adversary', 2, [member('a-sup', 1)]),
    ],
  },
  {
    name: 'player win at slot 0',
    slotIndex: 0,
    outcome: 'player',
    stacks: () => [
      stack('player', 0, [member('p-champ', 6)]),
      stack('adversary', 0, [member('a-champ', 1)]),
      stack('player', 1, [member('p-sup', 1)]),
      stack('adversary', 1, [member('a-sup', 1)]),
    ],
  },
  {
    name: 'adversary win at slot 0',
    slotIndex: 0,
    outcome: 'adversary',
    stacks: () => [
      stack('player', 0, [member('p-champ', 1)]),
      stack('adversary', 0, [member('a-champ', 6)]),
      stack('player', 1, [member('p-sup', 1)]),
      stack('adversary', 1, [member('a-sup', 1)]),
    ],
  },
  {
    name: 'draw at slot 0',
    slotIndex: 0,
    outcome: 'tie',
    stacks: () => [
      stack('player', 0, [member('p-champ', 2)]),
      stack('adversary', 0, [member('a-champ', 2)]),
      stack('player', 1, [member('p-sup', 1)]),
      stack('adversary', 1, [member('a-sup', 1)]),
    ],
  },
];

interface ParityCase {
  readonly name: string;
  readonly row: ParityRow;
  readonly mechanic: ProgressionMechanic;
  readonly sweep: boolean;
  /** Slot-0 shift state; only slot-0 rows vary it (a non-zero slot never shifts). */
  readonly slot0Shift: boolean;
}

/**
 * The full cartesian product the acceptance criterion names — row × mechanic ×
 * sweep, with the slot-0 shift varied (on and off) for the slot-0 rows.
 */
const PARITY_CASES: readonly ParityCase[] = PARITY_ROWS.flatMap((row) => {
  const shifts: readonly boolean[] = row.slotIndex === 0 ? [false, true] : [false];
  return MECHANICS.flatMap((mechanic) =>
    SWEEP_STATES.flatMap((sweep) =>
      shifts.map((slot0Shift) => ({
        name:
          `${row.name} / ${mechanic} / sweep ${sweep ? 'on' : 'off'}` +
          (row.slotIndex === 0 ? ` / shift ${slot0Shift ? 'on' : 'off'}` : ''),
        row,
        mechanic,
        sweep,
        slot0Shift,
      })),
    ),
  );
});

/** Resolve one row as the initiator declares, on a fresh copy of the board. */
function resolveAs(
  row: ParityRow,
  side: BoardSide,
  mechanic: ProgressionMechanic,
): ImmediateFaceOffResolution {
  const placement: ImmediatePlacement = { side, slotIndex: row.slotIndex };
  return resolveImmediateFaceOffs(buildAttritionBoard(row.stacks()), placement, {
    mechanic,
  });
}

/** Strip the one intended asymmetry so the rest of the record can be compared. */
function withoutDirection(events: readonly unknown[]): Record<string, unknown>[] {
  return events.map((event) => {
    const { direction: _direction, ...rest } = event as Record<string, unknown>;
    return rest;
  });
}

describe('initiator parity matrix — immediate face-off records (parent AC1)', () => {
  beforeEach(() => {
    resetProgressionMechanicOverride();
    resetFaceOffSupportSweepOverride();
    resetSlot0ShiftOverride();
  });
  afterEach(() => {
    resetProgressionMechanicOverride();
    resetFaceOffSupportSweepOverride();
    resetSlot0ShiftOverride();
  });

  it.each(PARITY_CASES)('$name — both initiators resolve the same record', (parityCase) => {
    const { row, mechanic, sweep, slot0Shift } = parityCase;
    setFaceOffSupportSweepOverride(sweep);
    setSlot0ShiftOverride(slot0Shift);
    setProgressionMechanicOverride(mechanic);

    const playerRun = resolveAs(row, 'player', mechanic);
    const adversaryRun = resolveAs(row, 'adversary', mechanic);

    // The row really formed the stand-off it declares — the equality below is
    // never the equality of two silent placements.
    expect(playerRun.steps.length, `${row.name} — resolved a step`).toBeGreaterThan(0);
    expect(
      playerRun.steps[0]!.outcome,
      `${row.name} — the declared outcome class`,
    ).toBe(row.outcome);

    // **The plate**: identical board, identical VP deltas, identical per-step
    // records (outcome, totals, support, removals, disposals, exchange,
    // cascade counters) — differing in nothing at all, because `side` is never
    // read.
    expect(adversaryRun).toEqual(playerRun);
  });

  it.each(PARITY_CASES)('$name — the declared side never reaches the arithmetic', (parityCase) => {
    const { row, mechanic, sweep, slot0Shift } = parityCase;
    setFaceOffSupportSweepOverride(sweep);
    setSlot0ShiftOverride(slot0Shift);
    setProgressionMechanicOverride(mechanic);

    // The same board resolved under the two declarations, field by field: this
    // pins the *shape* of the guarantee rather than only the whole-record
    // equality above, so a regression names the field that drifted.
    const playerRun = resolveAs(row, 'player', mechanic);
    const adversaryRun = resolveAs(row, 'adversary', mechanic);

    expect(adversaryRun.playerVpGained).toBe(playerRun.playerVpGained);
    expect(adversaryRun.adversaryVpGained).toBe(playerRun.adversaryVpGained);
    expect(adversaryRun.cascadeSteps).toBe(playerRun.cascadeSteps);
    expect(adversaryRun.cascadeTerminated).toBe(playerRun.cascadeTerminated);
    expect(adversaryRun.board).toEqual(playerRun.board);
    expect(adversaryRun.steps.length).toBe(playerRun.steps.length);

    for (const [index, playerStep] of playerRun.steps.entries()) {
      const adversaryStep = adversaryRun.steps[index]!;
      expect(adversaryStep.outcome, `step ${index} outcome`).toBe(playerStep.outcome);
      expect(adversaryStep.playerTotal, `step ${index} player total`).toBe(playerStep.playerTotal);
      expect(adversaryStep.adversaryTotal, `step ${index} adversary total`)
        .toBe(playerStep.adversaryTotal);
      expect([...adversaryStep.removedCardIds], `step ${index} removals`)
        .toEqual([...playerStep.removedCardIds]);
      expect([...adversaryStep.disposals], `step ${index} disposals`)
        .toEqual([...playerStep.disposals]);
      expect(adversaryStep.playerVp, `step ${index} player VP`).toBe(playerStep.playerVp);
      expect(adversaryStep.adversaryVp, `step ${index} adversary VP`).toBe(playerStep.adversaryVp);
    }
  });

  it('records the same transcript apart from the direction', () => {
    // The one intended asymmetry (RISE-0MWMRBQCM008VZC6): the caller tells the
    // transcript who struck first; nothing else about the entry may move.
    const row = PARITY_ROWS[0]!;
    const playerRun = resolveAs(row, 'player', 'progressiveFaceOff');
    const adversaryRun = resolveAs(row, 'adversary', 'progressiveFaceOff');

    const initialState = createInitialState({
      seed: 'initiator-parity-matrix',
      drawDeck: [],
      startingHand: [],
      adversaryDeck: [],
      adversaryHand: [],
    });
    const playerRecorder = new TheRisingTranscriptRecorder(initialState);
    const adversaryRecorder = new TheRisingTranscriptRecorder(initialState);

    for (const [index, step] of playerRun.steps.entries()) {
      playerRecorder.recordImmediateFaceOff(1, step, index, 'player-play');
    }
    for (const [index, step] of adversaryRun.steps.entries()) {
      adversaryRecorder.recordImmediateFaceOff(1, step, index, 'adversary-play');
    }

    const playerEvents = playerRecorder.getTranscript().events;
    const adversaryEvents = adversaryRecorder.getTranscript().events;

    expect(playerEvents).toHaveLength(playerRun.steps.length);
    expect(adversaryEvents).toHaveLength(adversaryRun.steps.length);

    // Same entries, same order, same fields — only `direction` differs.
    expect(withoutDirection(adversaryEvents)).toEqual(withoutDirection(playerEvents));

    const directions = adversaryEvents.map(
      (event) => (event as unknown as { direction?: string }).direction,
    );
    expect(directions).toEqual(adversaryRun.steps.map(() => 'adversary-play'));
    const playerDirections = playerEvents.map(
      (event) => (event as unknown as { direction?: string }).direction,
    );
    expect(playerDirections).toEqual(playerRun.steps.map(() => 'player-play'));
  });

  it('leaves the end-condition inputs identical, so no side can end the match differently', () => {
    // The end condition is evaluated over the state the resolution leaves
    // behind: the returned board and the VP deltas. Both are byte-identical
    // between initiators (asserted above), so the evaluation — a pure function
    // of that state — cannot differ; this asserts the inputs explicitly rather
    // than leaning on the whole-record equality.
    const row = PARITY_ROWS[2]!; // the draw row: no VP moves either way
    const playerRun = resolveAs(row, 'player', 'instantFaceOff');
    const adversaryRun = resolveAs(row, 'adversary', 'instantFaceOff');

    expect(playerRun.playerVpGained).toBe(0);
    expect(playerRun.adversaryVpGained).toBe(0);
    expect([...adversaryRun.board.cards]).toEqual([...playerRun.board.cards]);
  });
});
