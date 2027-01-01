/**
 * 1916: The Rising — moment state v7 migration and round-trip contract
 * (RISE-0MWJH7ZT00007RLY, parent RISE-0MWJ74HWP002J54C).
 *
 * These specs pin the save/load contract the v7 migration slice
 * (RISE-0MWJH87PK004ZINY) implements, following the repo's test-first
 * convention (every spec was red-pinned as `it.fails` and flipped to `it`
 * when the slice landed, RISE-0MV5QQZDD00112QN). They extend the
 * existing persistence slice (the v4→v5→v6 migration suites in
 * `TheRisingState.test.ts`) rather than duplicating its helpers: the same
 * `serializeRisingStateVersioned` / `deserializeRisingStateVersioned` /
 * `migrateRisingSerializedState` seam is exercised for the new moment fields.
 *
 * The contract pinned here, from the parent ACs:
 *
 * - `RISING_STATE_VERSION` moves `6 → 7` with the structural guard updated for
 *   the new state shape (composed draw streams, moments in hand, played moments).
 * - `migrateRisingSerializedState` forward-migrates a v6 payload to v7 without
 *   data loss.
 * - The new moment-bearing state round-trips through serialize/deserialise:
 *   composed moment streams, moments in hand and played moments survive.
 *
 * @module tests/the-rising/TheRisingMomentPersistence.test
 */

import { describe, expect, it } from 'vitest';

import {
  RISING_STATE_VERSION,
  createInitialState,
  deserializeRisingState,
  isRisingState,
  transition,
  type RisingEvent,
  type RisingState,
} from '../../src/TheRisingState';
import {
  deserializeRisingStateVersioned,
  migrateRisingSerializedState,
  serializeRisingStateVersioned,
} from '../../src/TheRisingSaveLoad';
import { buildAttritionState } from './attritionFixtures';
import {
  ADVERSARY_BOOST_MOMENT,
  ADVERSARY_CHAMPION_ID,
  BOOST_MOMENT,
  CHAMPION_ID,
  FIXTURE_SPIRIT_MOMENTS,
} from './momentFixtures';

/** The slot-targeted `play-moment` event (schema v9). */
function playMoment(momentId: string, slotIndex: number): RisingEvent {
  return { type: 'play-moment', momentId, slotIndex } as unknown as RisingEvent;
}

/** A v6 wire payload in the current shape, stamped with the v6 version tag. */
function v6WirePayload(overrides: Partial<RisingState> = {}): string {
  return JSON.stringify({ ...createInitialState({ seed: 'v6-moment-fixture' }), version: 6, ...overrides });
}

describe('moment state v7 — version and migration (AC1/AC2)', () => {
  it('bumps RISING_STATE_VERSION to 7 for the moment state shape', () => {
    expect(RISING_STATE_VERSION).toBe(9);
    expect(createInitialState().version).toBe(RISING_STATE_VERSION);
  });

  it('migrateRisingSerializedState stamps a v6 payload as v7', () => {
    const migrated = JSON.parse(migrateRisingSerializedState(v6WirePayload(), 6)) as {
      version: number;
    };
    expect(migrated.version).toBe(9);
  });

  it('loads a v6 save as a v7 state without data loss', () => {
    const restored = deserializeRisingStateVersioned({
      schemaVersion: 6,
      data: v6WirePayload({ phase: 'place', turn: 4, playerVp: 7, adversaryVp: 3 }),
    });

    expect(restored.version).toBe(9);
    expect(isRisingState(restored)).toBe(true);
    // The mid-match fields survive the migration unchanged.
    expect(restored.phase).toBe('place');
    expect(restored.turn).toBe(4);
    expect(restored.playerVp).toBe(7);
    expect(restored.adversaryVp).toBe(3);
  });
});

describe('moment state v7 — the moment-bearing state round-trips (AC3)', () => {
  it('round-trips a played moment through serialize/deserialise', () => {
    const state: RisingState = {
      ...buildAttritionState([
        { side: 'player', slotIndex: 2, members: [{ cardId: CHAMPION_ID, strength: 2, birthYear: 1153, deathYear: 1224 }] },
      ]),
      hand: [BOOST_MOMENT.id],
    };
    const folded = transition(state, playMoment(BOOST_MOMENT.id, 2), FIXTURE_SPIRIT_MOMENTS);
    expect(folded.result.legal).toBe(true);

    // The played moment (and the hand it left) survive a save/load cycle.
    const restored = deserializeRisingStateVersioned(serializeRisingStateVersioned(folded.state));
    expect(restored).toEqual(folded.state);
    expect(isRisingState(restored)).toBe(true);
    expect(restored.hand).not.toContain(BOOST_MOMENT.id);
  });

  it('rejects a malformed momentId on a placement but accepts a well-formed one (structural guard)', () => {
    const base = createInitialState({ seed: 'moment-guard' });
    const placement = { spiritId: CHAMPION_ID, eraId: 'era', year: 1153 };

    // A non-string momentId (or a figure id) is structural corruption and must
    // not load silently as a moment-less board.
    const malformed = {
      ...base,
      board: base.board.map((slot, index) =>
        index === 0 ? { ...slot, player: [{ ...placement, momentId: 42 }] } : slot,
      ),
    };
    expect(isRisingState(malformed)).toBe(false);
    expect(() => deserializeRisingState(JSON.stringify(malformed))).toThrow(
      /structure does not match/,
    );

    // A moment id in the moment namespace is accepted by the guard.
    const wellFormed = {
      ...base,
      board: base.board.map((slot, index) =>
        index === 0 ? { ...slot, player: [{ ...placement, momentId: BOOST_MOMENT.id }] } : slot,
      ),
    };
    expect(isRisingState(wellFormed)).toBe(true);
  });
});

// ── Slot-bound moment persistence (RISE-0MX0J5QPK006FPCE contract slice) ───
//
// Red-pinned with `it.fails` until the slot-bound implementation slice lands
// (RISE-0MV5QQZDD00112QN). The slot-bound state stores the moment on the slot
// (`playerMomentId` / `adversaryMomentId`) rather than on a placement.

describe('moment state — slot-bound round-trip and structural guard (AC5)', () => {
  it('round-trips slot-bound moments through serialize/deserialise', () => {
    const base = createInitialState({ seed: 'slot-moment-round-trip' });
    // A moment bound to a slot that still holds its character round-trips
    // unchanged; a moment on a character-empty slot is a legacy orphan the load
    // normaliser resolves to the owner's discard pile, so both slots are
    // occupied here to pin the invariant-satisfying save (RISE-0MYABD6SI005CLLV).
    const state = {
      ...base,
      board: base.board.map((slot, index) => {
        if (index === 1)
          return {
            ...slot,
            player: [{ spiritId: CHAMPION_ID, eraId: 'norman-lordship', year: 1153 }],
            playerMomentId: BOOST_MOMENT.id,
          };
        if (index === 3)
          return {
            ...slot,
            adversary: [{ adversaryId: ADVERSARY_CHAMPION_ID, eraId: 'norman-lordship' }],
            adversaryMomentId: ADVERSARY_BOOST_MOMENT.id,
          };
        return slot;
      }),
    } as unknown as RisingState;

    const restored = deserializeRisingStateVersioned(serializeRisingStateVersioned(state));
    expect(restored).toEqual(state);
    expect(isRisingState(restored)).toBe(true);
    expect(
      (restored.board[1] as unknown as { readonly playerMomentId?: string }).playerMomentId,
    ).toBe(BOOST_MOMENT.id);
  });

  it('rejects a malformed slot-bound moment id (structural guard)', () => {
    const base = createInitialState({ seed: 'slot-moment-guard' });
    const malformed = {
      ...base,
      board: base.board.map((slot, index) =>
        index === 2 ? { ...slot, playerMomentId: 42 } : slot,
      ),
    } as unknown as RisingState;
    expect(isRisingState(malformed)).toBe(false);
  });
});
