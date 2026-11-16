import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameEventEmitter } from '@core-engine/GameEventEmitter';
import {
  DEFAULT_SLOT0_SHIFT,
  SLOT0_SHIFT_ENV_VAR,
  getSlot0Shift,
  parseSlot0Shift,
  resetSlot0ShiftOverride,
  setSlot0ShiftOverride,
} from '../../src/TheRisingSlot0Shift';
import {
  getProgressionMechanic,
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
  type ProgressionMechanic,
} from '../../src/TheRisingProgression';
import {
  SLOT_ZERO_CONTEST_WEIGHT,
  scoreTimelinePlacement,
} from '../../src/TheRisingAdversary';
import { TheRisingEventLog } from '../../src/TheRisingEvents';
import {
  BOARD_SLOT_COUNT,
  createInitialState,
  stackMembers,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import {
  FACE_OFF_VP_PER_STRENGTH,
  foldImmediateResolution,
  resolveImmediateFaceOffs,
  stateBoardToLoopBoard,
  type BoardCard,
  type BoardSide,
  type LoopBoard,
} from '../../src/TheRisingRules';
import { pinLegacyAttrition } from './attritionConditioning';
import { pinLegacyLoserAttenuation } from './loserAttenuationConditioning';
import { pinLegacySupportSweep } from './supportSweepConditioning';
import { captureEvents } from './risingEventsHarness';

afterEach(() => {
  resetSlot0ShiftOverride();
  resetProgressionMechanicOverride();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.resetModules();
});

/**
 * Re-import the module after `vi.resetModules()`, so a test observes a fresh
 * build-configuration read instead of the memoised value.
 */
async function freshModule(): Promise<typeof import('../../src/TheRisingSlot0Shift')> {
  vi.resetModules();
  return import('../../src/TheRisingSlot0Shift');
}

/** Raw values that explicitly enable the flag, each resolving to on. */
const configuredOn: ReadonlyArray<string> = ['true', 'TRUE', ' true ', 'TrUe'];

/**
 * Raw values that are *not* an accepted boolean. Each resolves **off** with a
 * diagnostic; the offending value is named in the message.
 */
const unacceptedRawInputs: ReadonlyArray<unknown> = [
  '0',
  '1',
  'on',
  'off',
  'yes',
  'no',
  'shift',
  'enabled',
  0,
  1,
  false,
  true,
  {},
  [],
];

describe('TheRisingSlot0Shift — exposed contract (AC1)', () => {
  it('defaults to off and honours the documented env var name', () => {
    expect(DEFAULT_SLOT0_SHIFT).toBe(false);
    expect(SLOT0_SHIFT_ENV_VAR).toBe('VITE_RISING_SLOT0_SHIFT');
  });

  it('reads off when the variable is unset (the shipped default)', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(SLOT0_SHIFT_ENV_VAR, undefined);

    expect(mod.getSlot0Shift()).toBe(false);
    expect(mod.getSlot0ShiftResolution().source).toBe('unset');
    expect(warn).toHaveBeenCalledTimes(1);
    // The fallback diagnostic must state the build now defaults to **off**.
    expect(warn.mock.calls[0][0]).toMatch(/defaulting to off/);
  });
});

describe('parseSlot0Shift — accepted booleans', () => {
  it.each(configuredOn)('resolves %j to on as configured', (raw) => {
    const resolution = parseSlot0Shift(raw);

    expect(resolution.enabled).toBe(true);
    expect(resolution.source).toBe('configured');
    expect(resolution.raw).toBe(raw);
    expect(resolution.diagnostic).toBeNull();
  });

  it.each(['false', 'FALSE', ' false ', 'FaLsE'])(
    'resolves %j to off as configured, without a fallback diagnostic',
    (raw) => {
      // 'false' is an *accepted* value (trimmed, case-insensitive), not a
      // fallback: diagnostics are reserved for unset/blank/unaccepted input so
      // a deliberately disabled build never logs a warning.
      const resolution = parseSlot0Shift(raw);

      expect(resolution.enabled).toBe(false);
      expect(resolution.source).toBe('configured');
      expect(resolution.raw).toBe(raw);
      expect(resolution.diagnostic).toBeNull();
    },
  );
});

describe('parseSlot0Shift — fallbacks and diagnostics', () => {
  it('resolves blank input to off with a diagnostic that states the default', () => {
    for (const raw of ['', '   ', '\t\n']) {
      const resolution = parseSlot0Shift(raw);

      expect(resolution.enabled).toBe(false);
      expect(resolution.source).toBe('empty');
      expect(resolution.diagnostic).toContain(SLOT0_SHIFT_ENV_VAR);
      expect(resolution.diagnostic).toMatch(/defaulting to off/);
    }
  });

  it.each(unacceptedRawInputs)(
    'resolves unaccepted input %j to off, naming the offending value',
    (raw) => {
      const offending = typeof raw === 'string' ? raw.trim() : String(raw);

      const resolution = parseSlot0Shift(raw);

      expect(resolution.enabled).toBe(false);
      expect(resolution.source).toBe('invalid');
      expect(resolution.raw).toBe(raw);
      expect(resolution.diagnostic).not.toBeNull();
      expect(resolution.diagnostic).toContain(SLOT0_SHIFT_ENV_VAR);
      expect(resolution.diagnostic).toContain(offending);
      expect(resolution.diagnostic).toContain('"true"');
      expect(resolution.diagnostic).toContain('"false"');
      expect(resolution.diagnostic).toMatch(/defaulting to off/);
    },
  );

  it('never throws on hostile input and always reports off with a diagnostic', () => {
    const hostile = {
      toString() {
        throw new Error('nope');
      },
    };

    const inputs: ReadonlyArray<unknown> = [
      undefined,
      null,
      0n,
      123n,
      Symbol('slot-0-shift'),
      () => 'true',
      hostile,
      { nested: hostile },
    ];

    for (const raw of inputs) {
      let resolution: ReturnType<typeof parseSlot0Shift> | undefined;
      expect(() => {
        resolution = parseSlot0Shift(raw);
      }).not.toThrow();

      expect(resolution!.enabled).toBe(false);
      expect(resolution!.diagnostic).not.toBeNull();
      expect(resolution!.diagnostic).toContain(SLOT0_SHIFT_ENV_VAR);
    }
  });

  it('is pure: repeated calls with the same input give the same result', () => {
    expect(parseSlot0Shift('yes')).toEqual(parseSlot0Shift('yes'));
    expect(parseSlot0Shift(' true ')).toEqual(parseSlot0Shift(' true '));
  });
});

describe('getSlot0Shift — build configuration (AC1)', () => {
  it('reads a configured "true" as on', async () => {
    const mod = await freshModule();
    vi.stubEnv(SLOT0_SHIFT_ENV_VAR, 'true');

    expect(mod.getSlot0Shift()).toBe(true);
    expect(mod.getSlot0ShiftResolution().source).toBe('configured');
  });

  it('reads a configured "false" as off', async () => {
    const mod = await freshModule();
    vi.stubEnv(SLOT0_SHIFT_ENV_VAR, 'false');

    expect(mod.getSlot0Shift()).toBe(false);
    expect(mod.getSlot0ShiftResolution().source).toBe('configured');
  });

  it('caches the build-config read: later env changes are not re-read', async () => {
    const mod = await freshModule();
    vi.stubEnv(SLOT0_SHIFT_ENV_VAR, 'true');

    expect(mod.getSlot0Shift()).toBe(true);
    vi.stubEnv(SLOT0_SHIFT_ENV_VAR, 'false');
    expect(mod.getSlot0Shift()).toBe(true);
  });

  it('emits no diagnostic for a valid configured value', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(SLOT0_SHIFT_ENV_VAR, 'true');

    mod.getSlot0Shift();

    expect(warn).not.toHaveBeenCalled();
  });
});

describe('slot-0 shift diagnostics — reported once (AC1)', () => {
  it('warns exactly once for an unaccepted build value, naming it', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(SLOT0_SHIFT_ENV_VAR, 'yes');

    expect(mod.getSlot0Shift()).toBe(false);
    mod.getSlot0ShiftResolution();
    mod.getSlot0Shift();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain(SLOT0_SHIFT_ENV_VAR);
    expect(warn.mock.calls[0][0]).toContain('yes');
    expect(warn.mock.calls[0][0]).toMatch(/defaulting to off/);
  });

  it('warns exactly once for an unset build value', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(SLOT0_SHIFT_ENV_VAR, undefined);

    mod.getSlot0Shift();
    mod.getSlot0Shift();
    mod.getSlot0ShiftResolution();

    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('setSlot0ShiftOverride / resetSlot0ShiftOverride', () => {
  it('injects a value without touching the build config', () => {
    setSlot0ShiftOverride(true);

    expect(getSlot0Shift()).toBe(true);
  });

  it('lets the override win over the configured env value', async () => {
    const mod = await freshModule();
    vi.stubEnv(SLOT0_SHIFT_ENV_VAR, 'false');

    mod.setSlot0ShiftOverride(true);
    expect(mod.getSlot0Shift()).toBe(true);

    mod.resetSlot0ShiftOverride();
    expect(mod.getSlot0Shift()).toBe(false);
  });

  it('reset returns to the build-config value', () => {
    setSlot0ShiftOverride(true);
    expect(getSlot0Shift()).toBe(true);

    resetSlot0ShiftOverride();
    expect(getSlot0Shift()).toBe(DEFAULT_SLOT0_SHIFT);
  });

  it('passing null clears the override (alias of reset)', () => {
    setSlot0ShiftOverride(true);
    setSlot0ShiftOverride(null);

    expect(getSlot0Shift()).toBe(DEFAULT_SLOT0_SHIFT);
  });

  it('clears the override for a non-boolean value instead of corrupting the resolver', () => {
    setSlot0ShiftOverride(true);
    expect(getSlot0Shift()).toBe(true);

    // Cast through unknown to simulate an untyped runtime caller passing garbage.
    setSlot0ShiftOverride('sneaky' as unknown as boolean);

    expect(getSlot0Shift()).toBe(DEFAULT_SLOT0_SHIFT);
  });
});

describe('orthogonality — slot-0 shift composes with both progression mechanics (AC1)', () => {
  const matrix: ReadonlyArray<{
    mechanic: ProgressionMechanic;
    shiftRaw: string;
    shiftExpected: boolean;
  }> = [
    { mechanic: 'progressiveFaceOff', shiftRaw: 'true', shiftExpected: true },
    { mechanic: 'progressiveFaceOff', shiftRaw: 'false', shiftExpected: false },
    { mechanic: 'instantFaceOff', shiftRaw: 'true', shiftExpected: true },
    { mechanic: 'instantFaceOff', shiftRaw: 'false', shiftExpected: false },
  ];

  it.each(matrix)(
    'resolves slot-0 shift=$shiftExpected independently of mechanic=$mechanic',
    async ({ mechanic, shiftRaw, shiftExpected }) => {
      vi.resetModules();
      vi.stubEnv(SLOT0_SHIFT_ENV_VAR, shiftRaw);
      vi.stubEnv('VITE_RISING_PROGRESSION_MECHANIC', mechanic);

      const slot0 = await import('../../src/TheRisingSlot0Shift');
      const progression = await import('../../src/TheRisingProgression');

      expect(slot0.getSlot0Shift()).toBe(shiftExpected);
      expect(progression.getProgressionMechanic()).toBe(mechanic);
    },
  );

  it('keeps the flag stable while the mechanic changes underneath it', async () => {
    const slot0 = await freshModule();
    vi.stubEnv(SLOT0_SHIFT_ENV_VAR, 'true');

    expect(slot0.getSlot0Shift()).toBe(true);
    expect(getProgressionMechanic()).toBe('progressiveFaceOff');

    setProgressionMechanicOverride('instantFaceOff');

    expect(getProgressionMechanic()).toBe('instantFaceOff');
    expect(slot0.getSlot0Shift()).toBe(true);
  });
});

// ── Integration: slot 0 through the real rules + events (AC2/AC3) ──
//
// The resolver unit tests above pin the flag contract in isolation. These
// integration tests drive the flag out over the real assembly
// (`resolveImmediateFaceOffs` / `foldImmediateResolution` and the live event
// feed via `TheRisingEventLog`), so the flag state is the only variable: the
// flag-off fixtures below are the same boards the flag-on fixtures use, and
// the flag-on expectations mirror the pinned (legacy) blocks byte-for-byte.
// The legacy face-off ruleset is pinned exactly as `TheRisingRules.test.ts`
// does, so a fixture's totals and removals cannot drift from the pinned ones.

/** A hand-built board card (mirrors `TheRisingRules.test.ts` fixtures). */
function boardCard(
  cardId: string,
  side: BoardSide,
  slotIndex: number,
  strength: number,
  deathYear: number,
  birthYear?: number,
): BoardCard {
  return { cardId, side, slotIndex, stackIndex: 0, strength, deathYear, birthYear };
}

/** A hand-built loop board from cards. */
function board(cards: readonly BoardCard[]): LoopBoard {
  return { cards: [...cards] };
}

/** The slot a card occupies on a state board, or `-1`. */
function slotOf(state: RisingState, cardId: string): number {
  return state.board.findIndex(
    (_slot, index) =>
      stackMembers(state.board, index, 'player').some(
        (member) => member.spiritId === cardId,
      ) ||
      stackMembers(state.board, index, 'adversary').some(
        (member) => member.adversaryId === cardId,
      ),
  );
}

/** A state with empty decks and the given board/phase, ready to fold into. */
function stateWith(overrides: Partial<RisingState> = {}): RisingState {
  return {
    ...createInitialState({ startingHand: [], adversaryHand: [], drawDeck: [], adversaryDeck: [] }),
    ...overrides,
  };
}

/** Place a player card directly on the board (test fixture only). */
function withPlayer(
  state: RisingState,
  slotIndex: number,
  spiritId: string,
  year: number,
): RisingState {
  const boardSlots = state.board.map((slot, index) =>
    index === slotIndex
      ? { ...slot, player: [{ spiritId, eraId: 'norman-lordship', year }] }
      : slot,
  );
  return { ...state, board: boardSlots };
}

/** Place an adversary card directly on the board (test fixture only). */
function withAdversary(
  state: RisingState,
  slotIndex: number,
  adversaryId: string,
): RisingState {
  const boardSlots = state.board.map((slot, index) =>
    index === slotIndex
      ? { ...slot, adversary: [{ adversaryId, eraId: 'norman-lordship' }] }
      : slot,
  );
  return { ...state, board: boardSlots };
}

// The slot-0 win fixture from the pinned `TheRisingRules.test.ts` AC3/AC4
// blocks: the winner (strength 3) beats the adversary (strength 1) at slot 0,
// with survivors at slots 1-3 that compact left when the shift runs.
const SLOT_ZERO_WIN_BOARD: LoopBoard = board([
  boardCard('p0', 'player', 0, 3, 1100),
  boardCard('a0', 'adversary', 0, 1, 1200),
  boardCard('p1', 'player', 1, 2, 1000), // no player bonus for slot 0 (1000 < 1100)
  boardCard('a2', 'adversary', 2, 2, 1400),
  boardCard('p3', 'player', 3, 2, 1000),
]);

// The two-pair cascade fixture from the pinned `TheRisingRules.test.ts` AC4
// block: resolving slot 0 shifts the slot-1 pair onto slot 0, which resolves
// in the same call.
const SLOT_ZERO_CASCADE_BOARD: LoopBoard = board([
  boardCard('p0', 'player', 0, 3, 1100),
  boardCard('a0', 'adversary', 0, 1, 1200),
  boardCard('p1', 'player', 1, 2, 1000),
  boardCard('a1', 'adversary', 1, 1, 1300),
]);

describe('integration — flag off: slot 0 resolves as an ordinary slot (AC2)', () => {
  // The same legacy face-off ruleset the pinned fixtures run under, so the
  // flag is the only variable between the off/on fixtures below.
  pinLegacySupportSweep();
  pinLegacyAttrition();
  pinLegacyLoserAttenuation();

  beforeEach(() => {
    setSlot0ShiftOverride(false);
  });
  afterEach(() => {
    resetSlot0ShiftOverride();
  });

  it('a slot-0 win keeps slot 0: only the losing stack leaves, no shift, no both-card VP, no cascade', () => {
    const resolution = resolveImmediateFaceOffs(SLOT_ZERO_WIN_BOARD, {
      side: 'player',
      slotIndex: 0,
    });

    expect(resolution.steps).toHaveLength(1);
    const step = resolution.steps[0]!;
    expect(step.slotIndex).toBe(0);
    expect(step.winner).toBe('player');
    expect(step.loser).toBe('adversary');
    expect(step.bothCardVp).toBe(false);
    expect(step.ownStrengthVp).toBe(0);
    expect(step.shifted).toBe(false);
    // Loser strength only: no both-card own-strength award with the flag off.
    expect(step.playerVp).toBe(1 * FACE_OFF_VP_PER_STRENGTH);
    expect([...step.removedCardIds]).toEqual(['a0']);
    expect(resolution.playerVpGained).toBe(1 * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.adversaryVpGained).toBe(0);
    // One slot-0 resolution step runs (itself); it never shifts, so no
    // cascade can follow.
    expect(resolution.cascadeSteps).toBe(1);
    // The winner keeps slot 0 and nothing else moves.
    const byCardId = new Map(resolution.board.cards.map((card) => [card.cardId, card]));
    expect(byCardId.get('p0')?.slotIndex).toBe(0);
    expect(byCardId.get('p1')?.slotIndex).toBe(1);
    expect(byCardId.get('a2')?.slotIndex).toBe(2);
    expect(byCardId.get('p3')?.slotIndex).toBe(3);
  });

  it('a slot-0 tie removes both stacks with nothing shifting and no VP', () => {
    const fixture = board([
      boardCard('p0', 'player', 0, 2, 1100),
      boardCard('a0', 'adversary', 0, 2, 1300),
      boardCard('p1', 'player', 2, 2, 1000),
    ]);
    const resolution = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 0 });

    const step = resolution.steps[0]!;
    expect(step.tie).toBe(true);
    expect(step.outcome).toBe('tie');
    expect(step.winner).toBeNull();
    expect(step.loser).toBeNull();
    expect(step.bothCardVp).toBe(false);
    expect(step.ownStrengthVp).toBe(0);
    expect(step.shifted).toBe(false);
    expect(step.playerVp).toBe(0);
    expect(step.adversaryVp).toBe(0);
    expect([...step.removedCardIds].sort()).toEqual(['a0', 'p0']);
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.adversaryVpGained).toBe(0);
    // The shared tie rule removes both stacks, but the timeline stays put and
    // the survivor keeps its slot.
    expect(resolution.board.cards.map((card) => [card.cardId, card.slotIndex])).toEqual([
      ['p1', 2],
    ]);
    expect(resolution.cascadeSteps).toBe(1);
  });

  it('folds with only resolve-slot events: no shift-timeline transition runs', () => {
    // The state fold applies `resolve-slot` per step and `shift-timeline` only
    // when a step actually shifted — with the flag off no step did, so the
    // cadence never emits a shift-timeline event.
    const before = withAdversary(
      withPlayer(stateWith({ phase: 'idle' }), 0, 'richard-de-clare-strongbow', 1116),
      0,
      'strongbow',
    );
    const resolution = resolveImmediateFaceOffs(stateBoardToLoopBoard(before), {
      side: 'player',
      slotIndex: 0,
    });
    expect(resolution.steps[0]!.shifted).toBe(false);

    const folded = foldImmediateResolution(before, resolution, 'player-play');

    expect(folded.rejected).toBeNull();
    expect(folded.applied).toBe(resolution.steps.length);
    // The winner keeps slot 0; no surviving card moved.
    expect(slotOf(folded.state, 'richard-de-clare-strongbow')).toBe(0);
    expect(slotOf(folded.state, 'strongbow')).toBe(-1);
  });

  it('emits no both-card-vp and no timeline-shift events for a slot-0 win', () => {
    // The live feed is driven by the same resolution records the rules
    // produced, so a flag-off slot-0 win can never surface the flag-only
    // event names.
    const resolution = resolveImmediateFaceOffs(SLOT_ZERO_WIN_BOARD, {
      side: 'player',
      slotIndex: 0,
    });
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const log = new TheRisingEventLog({ emitter });

    log.progressiveResolution(2, resolution, {
      direction: 'player-play',
      startingPlayerVp: 0,
      startingAdversaryVp: 0,
    });

    const names = capture.names();
    expect(names).toContain('immediate-face-off');
    expect(names).toContain('vp-awarded');
    expect(names).not.toContain('both-card-vp');
    expect(names).not.toContain('timeline-shift');
  });

  it('resolves a non-zero slot byte-identically with the flag on or off', () => {
    // At a non-zero slot the flag is never consulted, so both flag states must
    // produce the same steps, VP and resulting board.
    const fixture = board([
      boardCard('p2', 'player', 2, 3, 1100),
      boardCard('a2', 'adversary', 2, 1, 1200),
      boardCard('p4', 'player', 4, 2, 1000),
    ]);

    setSlot0ShiftOverride(false);
    const off = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 2 });
    setSlot0ShiftOverride(true);
    const on = resolveImmediateFaceOffs(fixture, { side: 'player', slotIndex: 2 });

    expect(on).toEqual(off);
    expect(on.steps[0]!.bothCardVp).toBe(false);
    expect(on.steps[0]!.shifted).toBe(false);
  });
});

describe('integration — flag on: slot 0 matches the pinned fixtures byte-for-byte (AC3)', () => {
  // The pinned `TheRisingRules.test.ts` blocks characterise the flag-on
  // behaviour (both-card removal/VP, the left shift and the cascade); these
  // tests drive the same fixtures through the override and expect the same
  // numbers byte-for-byte, so the legacy path stays pinned, not deleted.
  pinLegacySupportSweep();
  pinLegacyAttrition();
  pinLegacyLoserAttenuation();

  beforeEach(() => {
    setSlot0ShiftOverride(true);
  });
  afterEach(() => {
    resetSlot0ShiftOverride();
  });

  it('scores the winner its own strength as well, and both slot-0 cards leave', () => {
    const resolution = resolveImmediateFaceOffs(SLOT_ZERO_WIN_BOARD, {
      side: 'player',
      slotIndex: 0,
    });

    expect(resolution.steps).toHaveLength(1);
    const step = resolution.steps[0]!;
    expect(step.slotIndex).toBe(0);
    expect(step.bothCardVp).toBe(true);
    // Winner (player) scores the loser strength (1) plus its own strength (3).
    expect(step.playerVp).toBe((1 + 3) * FACE_OFF_VP_PER_STRENGTH);
    expect([...step.removedCardIds].sort()).toEqual(['a0', 'p0']);
    expect(resolution.playerVpGained).toBe(4 * FACE_OFF_VP_PER_STRENGTH);
    expect(step.shifted).toBe(true);
    expect(resolution.cascadeSteps).toBe(1);

    // Both slot-0 cards leave; remaining cards shift n -> n-1; slot 4 empties.
    const byCardId = new Map(resolution.board.cards.map((card) => [card.cardId, card]));
    expect(byCardId.get('p1')?.slotIndex).toBe(0);
    expect(byCardId.get('a2')?.slotIndex).toBe(1);
    expect(byCardId.get('p3')?.slotIndex).toBe(2);
    expect(resolution.board.cards.some((card) => card.slotIndex === 4)).toBe(false);
  });

  it('folds a slot-0 both-card win with the shift-timeline transition', () => {
    const before = withPlayer(
      withAdversary(
        withPlayer(stateWith({ phase: 'idle' }), 2, 'diarmait-mac-murchada', 1135),
        0,
        'strongbow',
      ),
      0,
      'richard-de-clare-strongbow',
      1116,
    );
    const resolution = resolveImmediateFaceOffs(stateBoardToLoopBoard(before), {
      side: 'player',
      slotIndex: 0,
    });
    expect(resolution.steps[0]!.shifted).toBe(true);

    const folded = foldImmediateResolution(before, resolution, 'player-play');

    expect(folded.rejected).toBeNull();
    expect(folded.applied).toBe(resolution.steps.length);
    // Both slot-0 cards leave; the lone survivor compacts from slot 2 to 0
    // (the shift-timeline transition ran inside the fold).
    expect(slotOf(folded.state, 'richard-de-clare-strongbow')).toBe(-1);
    expect(slotOf(folded.state, 'strongbow')).toBe(-1);
    expect(slotOf(folded.state, 'diarmait-mac-murchada')).toBe(0);
    expect(folded.state.board[BOARD_SLOT_COUNT - 1]).toEqual({ player: [], adversary: [] });
  });

  it('resolves a newly contested slot 0 formed by the shift within the same call (cascade)', () => {
    const resolution = resolveImmediateFaceOffs(SLOT_ZERO_CASCADE_BOARD, {
      side: 'player',
      slotIndex: 0,
    });

    // Step 1: p0 (3) beats a0 (1) with both-card VP (1 + 3).
    // Step 2: the shift brings the slot-1 pair onto slot 0; p1 (2) beats
    // a1 (1) with both-card VP (1 + 2) — the pinned cascade numbers.
    expect(resolution.steps.map((step) => step.slotIndex)).toEqual([0, 0]);
    expect(resolution.steps).toHaveLength(2);
    expect(resolution.steps[0]!.playerVp).toBe(4 * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.steps[1]!.playerVp).toBe(3 * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.playerVpGained).toBe(7 * FACE_OFF_VP_PER_STRENGTH);
    expect(resolution.cascadeSteps).toBe(2);
    expect(resolution.board.cards).toEqual([]);
  });

  it('emits both-card-vp and timeline-shift events for a slot-0 win', () => {
    const resolution = resolveImmediateFaceOffs(SLOT_ZERO_WIN_BOARD, {
      side: 'player',
      slotIndex: 0,
    });
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const log = new TheRisingEventLog({ emitter });

    log.progressiveResolution(3, resolution, {
      direction: 'player-play',
      startingPlayerVp: 1,
      startingAdversaryVp: 0,
    });

    const names = capture.names();
    expect(names).toContain('both-card-vp');
    expect(names).toContain('timeline-shift');

    const bothCard = capture.ofName('both-card-vp')[0]!;
    expect(bothCard).toMatchObject({
      slotIndex: 0,
      side: 'player',
      winnerCardId: 'p0',
      loserCardId: 'a0',
      ownStrengthVp: 3 * FACE_OFF_VP_PER_STRENGTH,
    });

    const timelineShift = capture.ofName('timeline-shift')[0]!;
    expect(timelineShift).toMatchObject({
      cascadeStep: 0,
      clearedCardIds: ['p0', 'a0'],
      cascaded: false,
    });
  });
});

// ── Integration: the adversary scores slot 0 as ordinary when off (AC4) ──
//
// The `SLOT_ZERO_CONTEST_WEIGHT` block in `TheRisingAdversary.ts` is gated on
// the flag, so with the flag off a slot-0 placement is priced exactly like any
// other slot (`slotZeroValue` stays 0 even when the weight is offered), and
// with the flag on via the override the legacy contest weight applies.

interface SlotSpec {
  readonly player?: string;
  readonly adversary?: string;
}

/** A five-slot board from a sparse `slotIndex → { player, adversary }` spec. */
function boardWith(
  spec: ReadonlyArray<readonly [number, SlotSpec]>,
): readonly BoardSlot[] {
  const slots: BoardSlot[] = Array.from({ length: BOARD_SLOT_COUNT }, () => ({
    player: [],
    adversary: [],
  }));
  for (const [slotIndex, entry] of spec) {
    slots[slotIndex] = {
      player: entry.player
        ? [{ spiritId: entry.player, eraId: 'test-era', year: 0 }]
        : [],
      adversary: entry.adversary
        ? [{ adversaryId: entry.adversary, eraId: 'test-era' }]
        : [],
    };
  }
  return slots;
}

/** A policy fixture with an explicit board and adversary hand. */
function policyState(options: {
  readonly board?: readonly BoardSlot[];
  readonly hand?: readonly string[];
}): RisingState {
  return {
    ...createInitialState({
      seed: 'slot-0-adversary-policy',
      drawDeck: [],
      startingHand: [],
      adversaryDeck: [...(options.hand ?? [])],
      adversaryHand: [...(options.hand ?? [])],
    }),
    ...(options.board ? { board: options.board } : {}),
  };
}

/** Zero every weight so the slot-0 objective can be isolated. */
const zeroWeights = {
  dateFitWeight: 0,
  orderViolationPenalty: 0,
  blockFaceoffWeight: 0,
  slotZeroContestWeight: 0,
  instantFaceOffContestLossWeight: 0,
  timelineCoverageWeight: 0,
} as const;

describe('integration — the adversary prices slot 0 as ordinary when the flag is off (AC4)', () => {
  // The reference policy suite (TheRisingAdversaryProgressive.test.ts) pins
  // the legacy ruleset at file scope so a zero-weight score is exactly zero;
  // with the shipped attrition default ON a winning contest would pay the
  // attrition loss and obscure the slot-0 isolation being asserted here.
  pinLegacyAttrition();
  pinLegacyLoserAttenuation();

  beforeEach(() => {
    setProgressionMechanicOverride('progressiveFaceOff');
    setSlot0ShiftOverride(false);
  });
  afterEach(() => {
    resetProgressionMechanicOverride();
    resetSlot0ShiftOverride();
  });

  it('keeps slotZeroValue 0 for a slot-0 win even when the weight is offered', () => {
    // King John (3) beats Aoife (1) and the two coexisted: the flag-on pricing
    // would award +SLOT_ZERO_CONTEST_WEIGHT (the winning slot-0 attack value).
    const state = policyState({
      board: boardWith([[0, { player: 'aoife-mac-murrough' }]]),
      hand: ['king-john'],
    });
    const score = scoreTimelinePlacement(state, 0, 'king-john', {
      ...zeroWeights,
      slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT,
    });

    // The whole block is skipped: even an explicitly offered weight cannot
    // turn the term on while the flag is off.
    expect(score?.slotZeroValue).toBe(0);
    expect(score?.score).toBe(0);
  });

  it('keeps slotZeroValue 0 for an uncontested slot-0 claim and a slot-0 loss', () => {
    // An uncontested claim used to earn +SLOT_ZERO_CONTEST_WEIGHT with the flag
    // on; now it earns nothing special.
    const claim = policyState({ board: [], hand: ['gerard-lake'] });
    const claimScore = scoreTimelinePlacement(claim, 0, 'gerard-lake', {
      ...zeroWeights,
      slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT,
    });
    expect(claimScore?.slotZeroValue).toBe(0);
    expect(claimScore?.score).toBe(0);

    // A losing slot-0 contest used to cost −SLOT_ZERO_CONTEST_WEIGHT.
    const lost = policyState({
      board: boardWith([[0, { player: 'hugh-oneill' }]]),
      hand: ['james-ussher'],
    });
    const losingScore = scoreTimelinePlacement(lost, 0, 'james-ussher', {
      ...zeroWeights,
      slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT,
    });
    expect(losingScore?.slotZeroValue).toBe(0);
    expect(losingScore?.score).toBe(0);
  });

  it('applies the slot-0 contest weight exactly as today when the flag is on via the override', () => {
    setSlot0ShiftOverride(true);

    // King John (3) beats Aoife (1): a winning slot-0 contest scores +W.
    const won = policyState({
      board: boardWith([[0, { player: 'aoife-mac-murrough' }]]),
      hand: ['king-john'],
    });
    const wonScore = scoreTimelinePlacement(won, 0, 'king-john', {
      ...zeroWeights,
      slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT,
    });
    expect(wonScore?.slotZeroValue).toBe(SLOT_ZERO_CONTEST_WEIGHT);

    // An uncontested slot-0 claim scores +W too.
    const claim = policyState({ board: [], hand: ['gerard-lake'] });
    expect(
      scoreTimelinePlacement(claim, 0, 'gerard-lake', {
        ...zeroWeights,
        slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT,
      })?.slotZeroValue,
    ).toBe(SLOT_ZERO_CONTEST_WEIGHT);

    // Ussher (1) loses to O'Neill (3): the losing front hands the player the
    // both-card bonus, so the placement scores −W (decision D4).
    const lost = policyState({
      board: boardWith([[0, { player: 'hugh-oneill' }]]),
      hand: ['james-ussher'],
    });
    expect(
      scoreTimelinePlacement(lost, 0, 'james-ussher', {
        ...zeroWeights,
        slotZeroContestWeight: SLOT_ZERO_CONTEST_WEIGHT,
      })?.slotZeroValue,
    ).toBe(-SLOT_ZERO_CONTEST_WEIGHT);
  });
});
