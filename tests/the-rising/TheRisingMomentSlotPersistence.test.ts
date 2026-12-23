/**
 * 1916: The Rising — slot-bound moment persistence and migration contract
 * (RISE-0MX0J5QPK006FPCE, parent RISE-0MX0HMVWT002YPMC).
 *
 * Pins the save/load half of the slot-bound moment mechanic **before** the
 * implementation slices land — every spec is red-pinned with `it.fails` per the
 * repo's test-first convention (RISE-0MV5QQZDD00112QN).
 *
 * Version note: `RISING_STATE_VERSION` is already `8` (the final-chance grant,
 * RISE-0MX1TBYQ4005NWI3), not `7` as the parent brief assumed. The slot-bound
 * moment state shape therefore takes the next version, `9`: a v8 save with
 * figure-attached `momentId` fields migrates to the slot-bound shape, and the
 * v7→v8→v9 chain is covered too.
 *
 * The contract pinned here (assumption P2, migration risk):
 *
 * - a v8 payload whose placements carry figure-attached moments migrates to
 *   v9, converting each slot's first moment to `playerMomentId` /
 *   `adversaryMomentId` (scanning the player stack bottom → top, then the
 *   adversary stack bottom → top) and stripping `momentId` from the placements;
 * - only **one** moment may occupy a slot across both sides, so every surplus
 *   moment goes face-up to its owner's discard pile (`playerDiscard` /
 *   `adversaryDiscard`);
 * - the migration is idempotent and forward-only, and a v7 payload migrates
 *   through the chain (adding `finalChance: null` as v7→v8 already does);
 * - the new slot-bound state round-trips through serialize/deserialise, and a
 *   malformed slot-bound moment id is rejected by the structural guard.
 *
 * @module tests/the-rising/TheRisingMomentSlotPersistence.test
 */

import { describe, expect, it } from 'vitest';

import { ADVERSARIES, ROSTER } from '../../src/TheRisingContent';
import {
  RISING_STATE_VERSION,
  createInitialState,
  isRisingState,
  type RisingState,
} from '../../src/TheRisingState';
import {
  deserializeRisingStateVersioned,
  migrateRisingSerializedState,
  serializeRisingStateVersioned,
} from '../../src/TheRisingSaveLoad';
import {
  ADVERSARY_BOOST2_MOMENT,
  ADVERSARY_BOOST_MOMENT,
  ADVERSARY_CHAMPION_ID,
  BOOST_MOMENT,
  CHAMPION_ID,
  HELPER_ID,
  REDUCE_MOMENT,
  REDUCED_ADVERSARY_ID,
  SECOND_BOOST_MOMENT,
} from './momentFixtures';

const OTHER_SPIRIT_ID = 'ruaidri-ua-conchobair';

function spiritPlacement(spiritId: string, momentId?: string): Record<string, unknown> {
  const figure = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
  if (!figure) throw new Error(`Unknown spirit: ${spiritId}`);
  return {
    spiritId: figure.id,
    eraId: figure.eraId,
    year: figure.dateRange.from,
    ...(momentId === undefined ? {} : { momentId }),
  };
}

function adversaryPlacement(adversaryId: string, momentId?: string): Record<string, unknown> {
  const figure = ADVERSARIES.find((candidate) => candidate.id === adversaryId);
  if (!figure) throw new Error(`Unknown adversary: ${adversaryId}`);
  return {
    adversaryId: figure.id,
    eraId: figure.eraId,
    ...(momentId === undefined ? {} : { momentId }),
  };
}

/**
 * A v8 wire payload whose placements carry figure-attached moments:
 *
 * - slot 1 player stack: two moments → the first stays, the second is surplus;
 * - slot 2: both sides carry a moment → only the player's stays (one per slot);
 * - slot 3 adversary stack: one moment → kept on the adversary side.
 */
function v8Payload(): Record<string, unknown> {
  const base = createInitialState({
    seed: 'slot-moment-migration',
    drawDeck: [],
    startingHand: [],
    adversaryDeck: [],
    adversaryHand: [],
    spiritMoments: [],
    adversaryMoments: [],
  });
  const board = base.board.map((_slot, index) => {
    if (index === 1) {
      return {
        player: [
          spiritPlacement(CHAMPION_ID, BOOST_MOMENT.id),
          spiritPlacement(HELPER_ID, SECOND_BOOST_MOMENT.id),
        ],
        adversary: [],
      };
    }
    if (index === 2) {
      return {
        player: [spiritPlacement(OTHER_SPIRIT_ID, REDUCE_MOMENT.id)],
        adversary: [adversaryPlacement(REDUCED_ADVERSARY_ID, ADVERSARY_BOOST_MOMENT.id)],
      };
    }
    if (index === 3) {
      return {
        player: [],
        adversary: [adversaryPlacement(ADVERSARY_CHAMPION_ID, ADVERSARY_BOOST2_MOMENT.id)],
      };
    }
    return { player: [], adversary: [] };
  });
  return {
    ...base,
    version: 8,
    playerDiscard: [],
    adversaryDiscard: [],
    board,
    finalChance: null,
  };
}

function v7Payload(): Record<string, unknown> {
  const { finalChance: _finalChance, ...rest } = v8Payload();
  return { ...rest, version: 7 };
}

interface MigratedSlot {
  readonly player: ReadonlyArray<Record<string, unknown>>;
  readonly adversary: ReadonlyArray<Record<string, unknown>>;
  readonly playerMomentId?: string;
  readonly adversaryMomentId?: string;
}

interface MigratedPayload {
  readonly version: number;
  readonly board: readonly MigratedSlot[];
  readonly playerDiscard: readonly string[];
  readonly adversaryDiscard: readonly string[];
  readonly finalChance?: unknown;
}

function parsePayload(serialized: string): MigratedPayload {
  return JSON.parse(serialized) as MigratedPayload;
}

describe('moment slot persistence — v8→v9 migration (AC5)', () => {
  it.fails('bumps RISING_STATE_VERSION to 9 for the slot-bound moment shape', () => {
    expect(RISING_STATE_VERSION).toBe(9);
    expect(createInitialState().version).toBe(RISING_STATE_VERSION);
  });

  it.fails('converts figure-attached moments to one slot-bound moment and discards the surplus', () => {
    const migrated = parsePayload(
      migrateRisingSerializedState(JSON.stringify(v8Payload()), 8),
    );
    expect(migrated.version).toBe(9);

    // Slot 1: the first player moment stays; the second is surplus.
    expect(migrated.board[1]!.playerMomentId).toBe(BOOST_MOMENT.id);
    expect(migrated.board[1]!.adversaryMomentId).toBeUndefined();
    expect(migrated.board[1]!.player.every((member) => member.momentId === undefined)).toBe(true);
    expect(migrated.playerDiscard).toContain(SECOND_BOOST_MOMENT.id);
    expect(migrated.playerDiscard).not.toContain(BOOST_MOMENT.id);

    // Slot 2: one moment per slot across both sides — the player's stays, the
    // adversary's goes to the adversary's discard pile.
    expect(migrated.board[2]!.playerMomentId).toBe(REDUCE_MOMENT.id);
    expect(migrated.board[2]!.adversaryMomentId).toBeUndefined();
    expect(migrated.board[2]!.adversary.every((member) => member.momentId === undefined)).toBe(
      true,
    );
    expect(migrated.adversaryDiscard).toContain(ADVERSARY_BOOST_MOMENT.id);
    expect(migrated.playerDiscard).not.toContain(REDUCE_MOMENT.id);

    // Slot 3: the adversary's own slot-bound moment.
    expect(migrated.board[3]!.adversaryMomentId).toBe(ADVERSARY_BOOST2_MOMENT.id);
    expect(migrated.adversaryDiscard).not.toContain(ADVERSARY_BOOST2_MOMENT.id);
  });

  it.fails('loads a v8 save as a v9 state and is idempotent', () => {
    const restored = deserializeRisingStateVersioned({
      schemaVersion: 8,
      data: JSON.stringify(v8Payload()),
    });
    expect(restored.version).toBe(9);
    expect(isRisingState(restored)).toBe(true);
    const slot1 = restored.board[1] as unknown as MigratedSlot;
    expect(slot1.playerMomentId).toBe(BOOST_MOMENT.id);
    expect(restored.playerDiscard).toContain(SECOND_BOOST_MOMENT.id);

    const once = migrateRisingSerializedState(JSON.stringify(v8Payload()), 8);
    const twice = migrateRisingSerializedState(once, 9);
    expect(parsePayload(twice)).toEqual(parsePayload(once));
  });

  it.fails('migrates a v7 payload through the chain to the slot-bound v9 shape', () => {
    const migrated = parsePayload(
      migrateRisingSerializedState(JSON.stringify(v7Payload()), 7),
    );
    expect(migrated.version).toBe(9);
    expect(migrated.finalChance).toBeNull();
    expect(migrated.board[1]!.playerMomentId).toBe(BOOST_MOMENT.id);
    expect(migrated.playerDiscard).toContain(SECOND_BOOST_MOMENT.id);

    const restored = deserializeRisingStateVersioned({
      schemaVersion: 7,
      data: JSON.stringify(v7Payload()),
    });
    expect(restored.version).toBe(9);
    expect(isRisingState(restored)).toBe(true);
  });
});

describe('moment slot persistence — the slot-bound state round-trips (AC5)', () => {
  it.fails('round-trips player and adversary slot-bound moments through serialize/deserialise', () => {
    const base = createInitialState({
      seed: 'slot-moment-round-trip',
      drawDeck: [],
      startingHand: [],
      adversaryDeck: [],
      adversaryHand: [],
      spiritMoments: [],
      adversaryMoments: [],
    });
    const state = {
      ...base,
      board: base.board.map((slot, index) => {
        if (index === 1) return { ...slot, playerMomentId: BOOST_MOMENT.id };
        if (index === 3) return { ...slot, adversaryMomentId: ADVERSARY_BOOST_MOMENT.id };
        return slot;
      }),
    } as unknown as RisingState;

    const restored = deserializeRisingStateVersioned(serializeRisingStateVersioned(state));
    expect(restored).toEqual(state);
    expect(isRisingState(restored)).toBe(true);
    expect((restored.board[1] as unknown as MigratedSlot).playerMomentId).toBe(BOOST_MOMENT.id);
    expect((restored.board[3] as unknown as MigratedSlot).adversaryMomentId).toBe(
      ADVERSARY_BOOST_MOMENT.id,
    );
  });

  it.fails('rejects a malformed slot-bound moment id in the structural guard', () => {
    const base = createInitialState({
      seed: 'slot-moment-guard',
      drawDeck: [],
      startingHand: [],
      adversaryDeck: [],
      adversaryHand: [],
      spiritMoments: [],
      adversaryMoments: [],
    });
    const malformed = {
      ...base,
      board: base.board.map((slot, index) =>
        index === 2 ? { ...slot, playerMomentId: 42 } : slot,
      ),
    } as unknown as RisingState;
    expect(isRisingState(malformed)).toBe(false);

    const wellFormed = {
      ...base,
      board: base.board.map((slot, index) =>
        index === 2 ? { ...slot, playerMomentId: BOOST_MOMENT.id } : slot,
      ),
    } as unknown as RisingState;
    expect(isRisingState(wellFormed)).toBe(true);
  });
});
